// Exercises real IndexedDB persistence and the conditional protocol with synthetic HTTP data.
import assert from 'node:assert/strict';
const engine=process.env.MAIL_TEST_ENGINE||'chromium';
const playwright=await import(process.env.MAIL_PLAYWRIGHT_MODULE||'playwright');
const browser=await playwright[engine].launch({headless:true,...(engine==='chromium'&&process.env.MAIL_BROWSER_CHANNEL?{channel:process.env.MAIL_BROWSER_CHANNEL}:{})});
const version={profile:1,accounts:1,contacts:1,categories:1,settings:1,drafts:1,counts:1};let bodyVersion=1,academicVersion=1;
const full={bootstrap:0,get:0,academic:0,attachment:0},requests=[];let bytes=0;
const html=`<!doctype html><html><body><script type="module">
import {ResponseCache,createCachedTransport} from '/src/response-cache.js';
window.owner='a';window.cache=new ResponseCache();
window.invoke=createCachedTransport({store:window.cache,currentOwner:()=>window.owner,send:async(name,action,payload)=>{const r=await fetch('/cache-fixture',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name,action,payload,owner:window.owner})});return r.json();}});
window.call=(name,action,payload={})=>window.invoke(window.owner,name,action,payload);window.ready=true;
</script></body></html>`;
try{
 const context=await browser.newContext();
 await context.route('**/cache-harness',r=>r.fulfill({body:html,contentType:'text/html'}));
 await context.route('**/cache-fixture',async route=>{
  const request=route.request().postDataJSON();requests.push(request);const {name,action,payload,owner}=request;let result;
  if(name==='mail-api'&&action==='bootstrap'){
   const known=payload.cache_versions,changed=Object.keys(version).filter(key=>known?.[key]!==version[key]);
   if(!known){full.bootstrap++;result={profile:{username:owner},contacts:[{id:'contact',name:'Person '+version.contacts,photo_url:'old'}],drafts:[{id:'draft',data:{body:'draft '.repeat(18000)}}],accounts:[],categories:[],counts:[],settings:{},cache_versions:version,cache_assets_until:Date.now()+1800000};}
   else if(changed.length)result={cache_partial:true,contacts:[{id:'contact',name:'Person '+version.contacts,photo_url:'old'}],cache_versions:version,cache_assets_until:Date.now()+1800000};
   else if(payload.cache_assets_until<Date.now())result={cache_partial:true,contact_photo_urls:[{id:'contact',photo_url:'renewed'}],profile_photo_url:'new-self',cache_versions:version,cache_assets_until:Date.now()+1800000};
   else result={not_modified:true,cache_versions:version,cache_assets_until:payload.cache_assets_until};
  }else if(name==='manuscripts-api'){
   if(payload.cache_version===academicVersion)result={not_modified:true,version:academicVersion};
   else{full.academic++;result={enabled:true,version:academicVersion,identity_version:1,manuscripts:[{title:'paper',events:['history '.repeat(18000)]}]};}
  }else if(action==='get'){
   if(payload.cache_version===bodyVersion)result={not_modified:true,cache_version:bodyVersion};
   else{full.get++;result={message:{id:payload.id,text_body:owner+' body '+bodyVersion+' '+('text '.repeat(20000))},cache_version:bodyVersion};}
  }else{
   if(payload.cache_version===bodyVersion)result={not_modified:true,cache_version:bodyVersion};
   else{full.attachment++;result={content:btoa('file '.repeat(10000)),filename:'fixture.txt',cache_version:bodyVersion};}
  }
  const body=JSON.stringify(result);bytes+=Buffer.byteLength(body);await route.fulfill({body,contentType:'application/json'});
 });
 const open=async()=>{const page=await context.newPage();await page.goto('http://127.0.0.1:5174/cache-harness');await page.waitForFunction(()=>window.ready);return page;};
 let page=await open();const readAll=()=>page.evaluate(async()=>({startup:await call('mail-api','bootstrap'),mail:await call('mail-api','get',{id:'mail'}),academic:await call('manuscripts-api','get'),file:await call('mail-api','attachment',{id:'mail',index:0})}));
 const first=await readAll(),initialBytes=bytes;assert.ok(initialBytes>300000);await page.close();page=await open();
 const reopened=await readAll(),unchangedBytes=bytes-initialBytes;assert.deepEqual(reopened,first);assert.ok(unchangedBytes<1500,unchangedBytes);assert.deepEqual(full,{bootstrap:1,get:1,academic:1,attachment:1});
 version.contacts++;const updated=await page.evaluate(()=>call('mail-api','bootstrap'));assert.equal(updated.contacts[0].name,'Person 2');assert.equal(updated.drafts[0].data.body,first.startup.drafts[0].data.body);
 await page.evaluate(async()=>{const value=await cache.read('a','bootstrap');value.cache_assets_until=0;await cache.write('a','bootstrap',value);});
 const renewed=await page.evaluate(()=>call('mail-api','bootstrap'));assert.equal(renewed.contacts[0].photo_url,'renewed');assert.equal(renewed.contacts[0].name,'Person 2');assert.equal(renewed.drafts[0].data.body,first.startup.drafts[0].data.body);
 bodyVersion++;const changed=await page.evaluate(()=>call('mail-api','get',{id:'mail'}));assert.match(changed.message.text_body,/a body 2/);assert.equal(full.get,2);
 await page.evaluate(()=>cache.clear('a'));assert.equal(await page.evaluate(()=>cache.read('a','bootstrap')),null);await page.close();page=await open();await readAll();assert.equal(full.bootstrap,2);
 await page.evaluate(()=>window.owner='b');assert.equal(await page.evaluate(()=>cache.read('b','bootstrap')),null);const other=await page.evaluate(()=>call('mail-api','get',{id:'mail'}));assert.match(other.message.text_body,/^b body/);
 console.log(JSON.stringify({engine,initialBytes,unchangedBytes,persistedAcrossReopen:true,sectionUpdatesPassed:true,logoutCleared:true,ownersIsolated:true,requests:requests.length}));await context.close();
}finally{await browser.close();}
