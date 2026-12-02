import test from 'node:test';
import assert from 'node:assert/strict';
import {ResponseCache,createCachedTransport,mergeCachedResponse} from '../src/response-cache.js';
import {bootstrapPlan,bootstrapResponse,conditionalAcademic,contactCacheResponse} from '../../supabase/functions/mail-api/response-cache.js';
const versions={profile:1,accounts:1,contacts:1,categories:1,settings:1,drafts:1,counts:1};
const tab=()=>{const map=new Map();return{get length(){return map.size;},getItem:k=>map.get(k)||null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k),key:i=>[...map.keys()][i]};};
const memory=()=>new ResponseCache({persistent:()=>false,tab:tab(),indexedDB:null});

test('unchanged bootstrap checks only versions and never reloads contacts or draft bodies',async()=>{
 const calls=[];const result=await bootstrapResponse({service:{rpc(name){calls.push(name);return {data:versions};},from(){throw Error('Unexpected full data read');}},user:'owner',b:{cache_versions:versions,cache_assets_until:Date.now()+1800000},checked:async p=>(await p).data,settings(){throw Error('Unexpected settings read');}});
 assert.equal(result.not_modified,true);assert.deepEqual(calls,['mail_cache_versions']);
 assert.deepEqual(bootstrapPlan({...versions,counts:2},versions,Date.now()+1800000).sections,['counts']);
});
test('a changed counter downloads only counters while preserving cached contacts and drafts',async()=>{
 const result=await bootstrapResponse({service:{rpc(name){return {data:name==='mail_cache_versions'?{...versions,counts:2}:[{total:2}]};},from(){throw Error('Unexpected row query');}},user:'owner',b:{cache_versions:versions,cache_assets_until:Date.now()+1800000},checked:async p=>(await p).data});
 assert.equal(result.cache_partial,true);assert.deepEqual(result.counts,[{total:2}]);assert.equal('contacts'in result,false);assert.equal('drafts'in result,false);
 const merged=mergeCachedResponse({contacts:[{id:'c'}],drafts:[{id:'d',data:{body:'saved'}}]},result);assert.equal(merged.drafts[0].data.body,'saved');assert.equal(merged.contacts[0].id,'c');
});
test('renewing avatar links preserves editable contact information',()=>{
 const merged=mergeCachedResponse({profile:{username:'A'},contacts:[{id:'c',name:'Person',photo_url:'old'}]}, {cache_partial:true,profile_photo_url:'new-self',contact_photo_urls:[{id:'c',photo_url:'new'}]});
 assert.equal(merged.contacts[0].name,'Person');assert.equal(merged.contacts[0].photo_url,'new');assert.equal(merged.profile.photo_url,'new-self');assert.equal('cache_partial'in merged,false);
});
test('expired contact avatar URLs renew without reloading the contact library',async()=>{
 const selected=[];const service={rpc:()=>({data:versions}),from(){const q={select(fields){selected.push(fields);return q;},eq(){return q;},is(){return q;},neq(){return q;},limit:async()=>({data:[{id:'c',photo_path:'owner/avatar'}]})};return q;}};
 const result=await contactCacheResponse({service,user:'owner',b:{cache_version:versions.contacts,cache_assets_until:0},checked:async p=>(await p).data,signContacts:async rows=>rows.map(row=>({...row,photo_url:'renewed'})),loadContacts(){throw Error('Unnecessary full contact read');}});
 assert.equal(result.cache_partial,true);assert.deepEqual(selected,['id,photo_path']);assert.deepEqual(result.contact_photo_urls,[{id:'c',photo_url:'renewed'}]);assert.equal('contacts'in result,false);
});

test('compact avatars never renew unused original links or reload unchanged contacts',async()=>{
 const service={rpc:()=>({data:versions}),from(){throw Error('Unexpected contact or profile read');}},options={service,user:'owner',b:{compact_avatars:true,cache_versions:versions,cache_version:versions.contacts},checked:async p=>(await p).data};
 assert.equal((await bootstrapResponse(options)).not_modified,true);
 assert.equal((await contactCacheResponse(options)).not_modified,true);
});

test('immutable thumbnail sources reuse cached bytes and a replaced photo fetches new bytes',async()=>{
 const store=memory(),calls=[];const request=createCachedTransport({store,currentOwner:()=> 'a',send:async(name,action,b)=>{calls.push(b);return {source:b.source,content:'small JPEG',expires_at:Date.now()+86400000};}});
 await request('a','mail-api','avatar_thumbnail',{id:'c',source:'a/first'});
 await request('a','mail-api','avatar_thumbnail',{id:'c',source:'a/first'});
 assert.equal(calls.length,1);
 await request('a','mail-api','avatar_thumbnail',{id:'c',source:'a/replacement'});
 assert.equal(calls.length,2);
});

test('handover reuses the same owner and photo source from the former project and restores its thumbnail',async()=>{
 const store=memory(),calls=[],key='avatar:'+JSON.stringify({id:'c',source:'u/photo'});await store.write('old:u',key,{source:'u/photo',content:'JPEG',expires_at:0});
 const request=createCachedTransport({store,currentOwner:()=> 'new:u',legacyOwners:()=>['old:u'],send:async(name,action,b)=>{calls.push([action,b]);return {ok:true};}});
 assert.equal((await request('new:u','mail-api','avatar_thumbnail',{id:'c',source:'u/photo'})).content,'JPEG');assert.equal(calls[0][0],'avatar_cache_restore');assert.equal((await store.read('new:u',key)).content,'JPEG');
 await request('new:u','mail-api','avatar_thumbnail',{id:'c',source:'u/photo'});assert.equal(calls.length,1);
});
test('original avatar caches contain image bytes and validate a changed source',async()=>{
 const store=memory(),calls=[];let path='u/one';const request=createCachedTransport({store,currentOwner:()=> 'u',send:async(name,action,b)=>{calls.push(b);return b.cache_version===path?{not_modified:true,cache_version:path}:{content:'JPEG '+path,mime_type:'image/jpeg',source:path,cache_version:path};}});
 await request('u','mail-api','avatar_original',{id:'c'});assert.equal((await request('u','mail-api','avatar_original',{id:'c'})).content,'JPEG u/one');assert.equal(calls[1].inline,true);assert.equal(calls[1].cache_version,'u/one');path='u/two';assert.equal((await request('u','mail-api','avatar_original',{id:'c'})).content,'JPEG u/two');
});
test('body responses are reused after validation and query filters remain isolated',async()=>{
 const store=memory(),calls=[];let owner='a';const request=createCachedTransport({store,currentOwner:()=>owner,send:async(name,action,b)=>{calls.push(b);return b.cache_version===4?{not_modified:true,cache_version:4}:{message:{id:b.id,text_body:'Large content'},cache_version:4};}});
 const first=await request('a','mail-api','get',{id:'one'});first.message.text_body='UI edit';const second=await request('a','mail-api','get',{id:'one'});assert.equal(second.message.text_body,'Large content');assert.equal(calls[1].cache_version,4);
 await request('a','mail-api','get',{id:'two'});assert.equal(calls[2].cache_version,undefined);owner='b';await request('b','mail-api','get',{id:'one'});assert.equal(calls[3].cache_version,undefined);
});
test('tab-only cache survives reloads, separates owners and clears on logout',async()=>{
 const shared=tab(),a=new ResponseCache({persistent:()=>false,tab:shared,indexedDB:null});await a.write('a','get:one',{message:'private'});const reload=new ResponseCache({persistent:()=>false,tab:shared,indexedDB:null});assert.equal((await reload.read('a','get:one')).message,'private');assert.equal(await reload.read('b','get:one'),null);await reload.clear('a');assert.equal(await reload.read('a','get:one'),null);
});
test('a response arriving after logout cannot populate the next account cache',async()=>{
 const store=memory();let owner='a',release;const pending=new Promise(resolve=>release=resolve);const request=createCachedTransport({store,currentOwner:()=>owner,send:async()=>pending});const response=request('a','mail-api','get',{id:'mail'});await new Promise(resolve=>setTimeout(resolve,0));owner='b';release({message:{text_body:'private'},cache_version:1});await assert.rejects(response,/账号已切换/);assert.equal(await store.read('a','get:'+JSON.stringify({id:'mail'})),null);
});
test('a mutation during validation forces the overlapping read to fetch the new data',async()=>{
 const store=memory();let release,reads=0;const pending=new Promise(resolve=>release=resolve);const request=createCachedTransport({store,currentOwner:()=> 'a',send:async(name,action)=>{if(action==='get'){reads++;return reads===1?pending:{message:{text_body:'new'},cache_version:2};}return {ok:true};}});
 const read=request('a','mail-api','get',{id:'mail'});await new Promise(resolve=>setTimeout(resolve,0));await request('a','mail-api','message_patch',{id:'mail',starred:true});release({message:{text_body:'old'},cache_version:1});assert.equal((await read).message.text_body,'new');assert.equal(reads,2);
});
test('academic conditional replies keep refresh controls but omit unchanged histories',()=>{
 const result={version:4,manuscripts:[{events:['long history']}],more:false};assert.deepEqual(conditionalAcademic(result,4),{not_modified:true,version:4,more:false});assert.equal(conditionalAcademic(result,3),result);
});
