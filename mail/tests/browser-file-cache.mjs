import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
const engine=process.env.MAIL_TEST_ENGINE||'chromium',playwright=await import(process.env.MAIL_PLAYWRIGHT_MODULE||'playwright');
const directory=await fs.mkdtemp(path.join(os.tmpdir(),'mail-files-cache-'));
let context,full=0,restores=0,bytes=0;
const html=`<!doctype html><script type="module">
import {ResponseCache,createCachedTransport} from '/src/response-cache.js';
window.cache=new ResponseCache();
window.call=createCachedTransport({store:cache,currentOwner:()=> 'new:u',legacyOwners:()=>['old:u'],send:async(name,action,b)=>{const response=await fetch('/file-fixture',{method:'POST',body:JSON.stringify({action,b})});return response.json();}});window.ready=true;
</script>`;
async function open(){
 context=await playwright[engine].launchPersistentContext(directory,{headless:true,...(engine==='chromium'&&process.env.MAIL_BROWSER_CHANNEL?{channel:process.env.MAIL_BROWSER_CHANNEL}:{})});
 await context.route('**/file-harness',r=>r.fulfill({body:html,contentType:'text/html'}));
 await context.route('**/file-fixture',async r=>{const {action,b}=r.request().postDataJSON();let result;
  if(action==='avatar_cache_restore'){restores++;result={ok:true};}
  else if(b.cache_version===1)result={not_modified:true,cache_version:1};
  else{full++;result={content:'A'.repeat(160000),mime_type:'image/jpeg',cache_version:1};}
  const body=JSON.stringify(result);bytes+=Buffer.byteLength(body);await r.fulfill({body,contentType:'application/json'});
 });
 const page=await context.newPage();await page.goto('http://127.0.0.1:5174/file-harness');await page.waitForFunction(()=>window.ready);return page;
}
try{
 let page=await open();
 await page.evaluate(()=>cache.write('old:u','avatar:'+JSON.stringify({id:'c',source:'u/selected-photo'}),{source:'u/selected-photo',content:'saved JPEG',expires_at:0}));
 const read=()=>page.evaluate(async()=>({thumb:await call('new:u','mail-api','avatar_thumbnail',{id:'c',source:'u/selected-photo'}),original:await call('new:u','mail-api','avatar_original',{id:'c'}),attachment:await call('new:u','mail-api','attachment',{id:'m',index:0})}));
 const initial=await read(),first=bytes;assert.equal(restores,1);assert.equal(full,2);await context.close();
 page=await open();assert.deepEqual(await read(),initial);assert.equal(restores,1);assert.equal(full,2);assert.ok(bytes-first<500);
 await page.evaluate(()=>cache.clear('new:u'));assert.equal(await page.evaluate(()=>cache.read('new:u','avatar_original:'+JSON.stringify({id:'c'}))),null);
 console.log(JSON.stringify({engine,persistedAcrossBrowserRestart:true,oldThumbnailRestored:true,originalAndAttachmentBytesReused:true,firstBytes:first,reopenBytes:bytes-first}));
}finally{await context?.close();const resolved=path.resolve(directory);assert.ok(resolved.startsWith(path.resolve(os.tmpdir())+path.sep));await fs.rm(resolved,{recursive:true,force:true});}
