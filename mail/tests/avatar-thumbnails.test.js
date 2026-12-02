import test from 'node:test';
import assert from 'node:assert/strict';
import {thumbnailBytes,storedThumbnail,restoreCachedThumbnail} from '../../supabase/functions/mail-api/avatar-thumbnails.js';
test('thumbnails retain aspect ratio, cap decoding and encode a small white-backed JPEG',async()=>{
 const operations=[];const image={width:1600,height:1200,resize(w,h){operations.push([w,h]);},async encodeJPEG(options){operations.push(options);return new Uint8Array(2000);}};
 const Image={async decode(bytes,options){assert.equal(options.maxPixels,6000000);return image;}};assert.equal((await thumbnailBytes(new Uint8Array([1]),Image)).length,2000);assert.deepEqual(operations[0],[96,72]);assert.equal(operations[1].quality,55);assert.equal(operations[1].background,0xffffffff);
});

test('restoring a cached thumbnail never overwrites a saved original or accepts another owner path',async()=>{
 const writes=[],service={storage:{from(bucket){return{download:async()=>({error:{statusCode:'404'}}),upload:async(path,bytes,options)=>{writes.push({bucket,path,options});return{};}};}}},Image={decode:async()=>({width:96,height:72})},bytes=new Uint8Array([255,216,255]);
 await restoreCachedThumbnail({service,user:'u',bucket:'mail-files',path:'u/avatars/chosen',bytes,Image});assert.equal(writes.length,1);assert.match(writes[0].path,/^u\/avatar-thumbnails\//);assert.equal(writes[0].options.upsert,false);
 await assert.rejects(restoreCachedThumbnail({service,user:'other',bucket:'mail-files',path:'u/avatars/chosen',bytes,Image}),/无权/);
 await assert.rejects(restoreCachedThumbnail({service,user:'u',bucket:'mail-files',path:'u/avatars/chosen',bytes:new Uint8Array([1,2]),Image}),/无效/);
});
test('a saved thumbnail is reused without opening the original and owners cannot cross paths',async()=>{
 const calls=[];const service={storage:{from(bucket){return{async download(path){calls.push([bucket,path]);return {data:new Blob([new Uint8Array([1,2,3])])};}};}}};
 const result=await storedThumbnail({service,user:'owner',bucket:'avatars',path:'owner/photo.jpg',Image:{decode(){throw Error('Original must not decode');}}});assert.equal(result.length,3);assert.equal(calls.length,1);assert.match(calls[0][1],/^owner\/avatar-thumbnails\/v1\/[a-f0-9]+\.jpg$/);
 await assert.rejects(storedThumbnail({service,user:'other',bucket:'avatars',path:'owner/photo.jpg'}),/无权访问/);
});
