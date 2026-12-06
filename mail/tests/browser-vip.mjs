import fs from 'node:fs';
import assert from 'node:assert/strict';
const engine=process.env.MAIL_TEST_ENGINE||'chromium',pw=await import(process.env.MAIL_PLAYWRIGHT_MODULE||'playwright');
const browser=await pw[engine].launch({headless:true,...(engine==='chromium'&&process.env.MAIL_BROWSER_CHANNEL?{channel:process.env.MAIL_BROWSER_CHANNEL}:{})});
const mock=fs.readFileSync('mail/tests/browser-translation.mjs','utf8').split('const mock=`')[1].split('`;')[0];
const adminMock=`export const db={auth:{getSession:async()=>({data:{session:{user:{id:'admin',email:'admin@example.edu'}}}}),onAuthStateChange(){}}};export const login=async()=>{};export const register=async()=>{};export async function api(action,b={}){window.__calls.push({action,b});if(action==='bootstrap')return {is_admin:true};if(action==='admin_mail_users')return {users:[{id:'u',username:'test-user',created_at:'2026-11-01',email:'qa@example.edu',primary_email:'qa@example.edu',is_vip:window.__vip}],has_more:false,sender:null};if(action==='admin_mail_vip'){window.__vip=b.enabled;return {user_id:b.user_id,is_vip:b.enabled};}return {ok:true};}`;
try{
 for(const width of [390,800,1440])for(const vip of [true,false]){
  const context=await browser.newContext({viewport:{width,height:950},isMobile:width<700,hasTouch:width<700}),page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await context.addInitScript(({vip})=>{window.__calls=[];window.__translations={};window.__fixture={is_vip:vip,ai_provider:vip?'gpt':'deepseek',profile:{username:'QA',display_name:'Test User'},accounts:[],contacts:[],categories:[],settings:{},counts:[],drafts:[],messages:[]};},{vip});
  await context.route('**/src/cloud.js*',r=>r.fulfill({body:mock,contentType:'application/javascript'}));await page.goto('http://127.0.0.1:5174/');await page.locator('.app-shell').waitFor();await page.locator('#mail-launch').waitFor({state:'detached'});
  assert.equal(await page.locator('.vip-profile-avatar').count(),2);assert.equal(await page.locator('.vip-avatar-diamond').count(),vip?2:0);assert.equal(await page.locator('.vip-profile-avatar.is-vip').count(),vip?2:0);
  if(vip){const size=await page.locator('.topbar-profile .vip-avatar-diamond').boundingBox();assert.ok(size.width<=14&&size.height<=12);}
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  if(width<700){await page.locator('.mobile-menu').click();await page.waitForTimeout(250);}
  const sidebarAvatar=await page.locator('.profile-chip .vip-profile-avatar>.avatar').boundingBox();assert.ok(sidebarAvatar?.width>24&&sidebarAvatar.height>24,'The sidebar avatar must not collapse beneath its VIP badge');
  if(vip){await page.locator('.profile-chip').scrollIntoViewIfNeeded();await page.screenshot({path:'test-results/vip-'+engine+'-'+width+'.png',fullPage:true});}
  await page.locator('[data-action=nav][data-view=settings]').click();await page.locator('#preferences-form').waitFor();assert.match(await page.locator('.mini-pill').innerText(),vip?/ChatGPT/:/DEEPSEEK/);assert.deepEqual(errors,[]);
  await context.close();
 }
 // A fast status response while the startup list is still loading must override the old cached tier.
 {
  const context=await browser.newContext(),page=await context.newPage();
  await context.addInitScript(()=>{window.__calls=[];window.__translations={};window.__fixture={is_vip:true,ai_provider:'gpt',profile:{username:'QA'},accounts:[{id:'a',email:'qa@example.edu',label:'School',enabled:false}],contacts:[],categories:[],settings:{},counts:[],drafts:[],messages:[]};localStorage.setItem('mail-startup-v2:translation-fixture',JSON.stringify({user:'translation-fixture',at:Date.now(),data:{...window.__fixture,is_vip:false,ai_provider:'deepseek'}}));});
  const warm=mock.replace("if(action==='bootstrap')return structuredClone(d);","if(action==='bootstrap'){await new Promise(r=>setTimeout(r,80));return structuredClone(d);}").replace("if(action==='list')return", "if(action==='list')await new Promise(r=>setTimeout(r,600));if(action==='list')return");
  await context.route('**/src/cloud.js*',r=>r.fulfill({body:warm,contentType:'application/javascript'}));await page.goto('http://127.0.0.1:5174/');await page.locator('.app-shell').waitFor();await page.waitForFunction(()=>document.querySelectorAll('.vip-profile-avatar.is-vip').length===2);assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('mail-startup-v2:translation-fixture')).data.is_vip),true);await context.close();
 }
 for(const width of [390,1440]){
  const context=await browser.newContext({viewport:{width,height:950}}),page=await context.newPage();await context.addInitScript(()=>{window.__calls=[];window.__vip=false;});await context.route('**/src/cloud.js*',r=>r.fulfill({body:adminMock,contentType:'application/javascript'}));await page.goto('http://127.0.0.1:5174/');const button=page.locator('[data-admin-vip=u]');await button.waitFor();await button.click();await page.waitForFunction(()=>document.querySelector('[data-admin-vip]')?.getAttribute('aria-pressed')==='true');await page.locator('[data-admin-vip=u]').click();await page.waitForFunction(()=>document.querySelector('[data-admin-vip]')?.getAttribute('aria-pressed')==='false');assert.deepEqual(await page.evaluate(()=>window.__calls.filter(c=>c.action==='admin_mail_vip').map(c=>c.b.enabled)),[true,false]);assert.equal(await page.evaluate(()=>window.__calls.some(c=>['send','admin_mail_send','admin_mail_reset'].includes(c.action))),false);await context.close();
 }
 console.log(JSON.stringify({engine,widths:[390,800,1440],twoAvatarBadges:true,ordinaryUsersUnchanged:true,adminTogglePassed:true}));
}finally{await browser.close();}
