import test from 'node:test';
import assert from 'node:assert/strict';
import {ownedAvatarPath,avatarThumbnailPath,AVATAR_THUMBNAIL_MAX_BYTES} from '../supabase/functions/_shared/avatar-files.js';
import {avatarThumbnailLinks} from '../supabase/functions/_shared/avatar-thumbnails.js';

test('private avatar paths remain within the signed-in owner and exclude derivative paths', ()=>{
  assert(ownedAvatarPath('owner','owner/a.webp'));
  for(const path of ['other/a.webp','owner/../a.jpg','owner/thumb-v1/a.jpg','owner/a.svg','owner/a.jpg?x=4'])assert(!ownedAvatarPath('owner',path));
});

test('a legacy avatar is resized server-side once and only small data goes to the browser', async()=>{
  const original='owner/legacy.webp',ready='owner/ready.jpg',missing='owner/missing.png';
  const smallUrl='https://example.test/'+avatarThumbnailPath(ready),downloads=[],uploads=[];
  const bucket={
    async createSignedUrls(paths){
      assert(paths.every(path=>path.startsWith('owner/thumb-v1/')));
      return {data:[{path:avatarThumbnailPath(ready),signedUrl:smallUrl}]};
    },
    async download(path){
      downloads.push(path);
      if(path===missing)return {error:new Error('not found')};
      return {data:new Blob([new Uint8Array(130000)],{type:'image/webp'})};
    },
    async upload(path,data,options){uploads.push({path,size:data.byteLength,type:options.contentType});return {};}
  };
  const links=await avatarThumbnailLinks({bucket,paths:[original,ready,missing],availableBytes:async()=>10000,encode:bytes=>{
    assert.equal(bytes.byteLength,130000);
    return new Uint8Array(800);
  }});
  assert.deepEqual(downloads,[original,missing]);
  assert.deepEqual(uploads,[{path:avatarThumbnailPath(original),size:800,type:'image/jpeg'}]);
  assert.equal(links.find(entry=>entry.path===ready).url,smallUrl);
  const thumbnail=links.find(entry=>entry.path===original).url;
  assert(thumbnail.startsWith('data:image/jpeg;base64,'));
  assert.equal(atob(thumbnail.split(',')[1]).length,800);
  assert(!links.some(entry=>entry.path===missing));
});

test('a full storage quota can still return a small cached avatar without uploading another object', async()=>{
  const original='owner/fixed.png';
  const bucket={
    async createSignedUrls(){return {data:[]};},
    async download(){return {data:new Blob(['existing portrait'])};},
    async upload(){assert.fail('The storage quota is full');}
  };
  const tooLarge=await avatarThumbnailLinks({bucket,paths:[original],availableBytes:async()=>0,encode:()=>new Uint8Array(AVATAR_THUMBNAIL_MAX_BYTES+1)});
  assert.deepEqual(tooLarge,[]);
  const result=await avatarThumbnailLinks({bucket,paths:[original],availableBytes:async()=>0,encode:()=>new Uint8Array(150)});
  assert.equal(atob(result[0].url.split(',')[1]).length,150);
});
