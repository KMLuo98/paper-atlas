import test from 'node:test';
import assert from 'node:assert/strict';
import {cachedAuthorPhotos,clearAuthorPhotoCache,restoreCachedAvatars} from '../src/author-photo-cache.js';

function fixture(){
  const stores=new Map(),requests=[],fetches=[];
  const storage={
    async has(name){return stores.has(name);},
    async open(name){
      if(!stores.has(name))stores.set(name,new Map());
      const rows=stores.get(name);
      return {async match(key){return rows.get(key)?.clone();},async put(key,response){rows.set(key,response.clone());}};
    },
    async delete(name){return stores.delete(name);}
  };
  const db={
    functions:{async invoke(name,{body:{paths}}){
      assert.equal(name,'avatar-thumbnails');
      requests.push(['thumbnail',paths]);
      return {data:{thumbnails:paths.map(path=>({path,url:'https://storage.example/thumb-v1/'+path}))}};
    }},
    storage:{from(bucket){
      assert.equal(bucket,'avatars');
      return {async createSignedUrls(paths){
        requests.push(['original',paths]);
        return {data:paths.map(path=>({path,signedUrl:'https://storage.example/'+path}))};
      }};
    }}
  };
  const fetcher=async url=>{
    fetches.push(url);
    return new Response(new Uint8Array(url.includes('/thumb-v1/')?700:70000),{headers:{'Content-Type':'image/jpeg'}});
  };
  return {db,storage,fetcher,requests,fetches};
}

test('a thumbnail is shared by concurrent views and survives recreating the in-memory cache', async()=>{
  const {db,storage,fetcher,requests,fetches}=fixture(),owner='cache-owner',path=owner+'/a.jpg',options={storage,fetcher};
  const [first,other]=await Promise.all([cachedAuthorPhotos(db,owner,[path],options),cachedAuthorPhotos(db,owner,[path],options)]);
  assert.match(first.get(path),/^blob:/);
  assert.equal(first.get(path),other.get(path));
  assert.deepEqual(requests,[['thumbnail',[path]]]);
  assert.equal(fetches.length,1);
  clearAuthorPhotoCache(owner);
  const reopened=await cachedAuthorPhotos(db,owner,[path],options);
  assert.match(reopened.get(path),/^blob:/);
  assert.equal(fetches.length,1);
  assert.equal(requests.length,1);
  assert.equal((await cachedAuthorPhotos(db,'other',[path],options)).size,0);
  clearAuthorPhotoCache(owner);clearAuthorPhotoCache('other');
});

test('full-size avatar data has its own cache and is only requested as an original', async()=>{
  const {db,storage,fetcher,requests,fetches}=fixture(),owner='size-owner',path=owner+'/a.webp',options={storage,fetcher};
  const small=await cachedAuthorPhotos(db,owner,[path],options);
  assert.match(small.get(path),/^blob:/);
  assert.deepEqual(requests,[['thumbnail',[path]]]);
  const full=await cachedAuthorPhotos(db,owner,[path],{...options,variant:'original'});
  assert.match(full.get(path),/^blob:/);
  assert.notEqual(small.get(path),full.get(path));
  assert.deepEqual(requests,[['thumbnail',[path]],['original',[path]]]);
  clearAuthorPhotoCache(owner);
  await cachedAuthorPhotos(db,owner,[path],{...options,variant:'original'});
  await cachedAuthorPhotos(db,owner,[path],options);
  assert.equal(fetches.length,2);
  clearAuthorPhotoCache(owner);
});

test('an unavailable thumbnail leaves the placeholder without requesting a full-size file', async()=>{
  const {db,storage,fetcher}=fixture(),owner='missing-thumb',path=owner+'/a.jpg';
  db.functions.invoke=async()=>({data:{thumbnails:[]}});
  db.storage.from=()=>assert.fail('A small avatar must not request the original');
  assert.equal((await cachedAuthorPhotos(db,owner,[path],{storage,fetcher})).size,0);
  clearAuthorPhotoCache(owner);
});

test('cached owned avatars can be restored without replacing an existing cloud object', async()=>{
  const {db,storage,fetcher}=fixture(),owner='migration-owner',path=owner+'/a.jpg';
  await cachedAuthorPhotos(db,owner,[path],{storage,fetcher,variant:'original'});
  await cachedAuthorPhotos(db,owner,[path],{storage,fetcher});
  const preferences = new Map();
  const settings = {getItem:key=>preferences.get(key),setItem:(key,value)=>preferences.set(key,value)};
  const uploads = new Map();
  db.storage.from = bucket => {
    assert.equal(bucket,'avatars');
    return {async upload(key,blob,options) {
      assert.equal(options.upsert,false);
      uploads.set(key,blob.size);
      return {error:key === path ? {statusCode:'409'} : null};
    }};
  };
  await restoreCachedAvatars(db,owner,[path,owner+'/missing.jpg','other/private.jpg'],{storage,preferences:settings});
  assert.deepEqual(uploads,new Map([[path,70000],[owner+'/thumb-v1/a.jpg.jpg',700]]));
  clearAuthorPhotoCache(owner);
  uploads.clear();
  await restoreCachedAvatars(db,owner,[path],{storage,preferences:settings});
  assert.equal(uploads.size,0);
  clearAuthorPhotoCache(owner);
});
