// Synthetic portraits only; original-image requests are counted and never leave localhost.
import fs from 'node:fs';import assert from 'node:assert/strict';
const engine=process.env.MAIL_TEST_ENGINE||'chromium',playwright=await import(process.env.MAIL_PLAYWRIGHT_MODULE||'playwright');
const browser=await playwright[engine].launch({headless:true,...(engine==='chromium'&&process.env.MAIL_BROWSER_CHANNEL?{channel:process.env.MAIL_BROWSER_CHANNEL}:{})});
let mock=fs.readFileSync('mail/tests/browser-translation.mjs','utf8').split('const mock=`')[1].split('`;')[0];
mock=mock.replace("if(action==='list')","if(action==='avatar_thumbnail'){window.__thumbnails.push(b.id);return {content:window.__thumbnail,source:b.source};}if(action==='avatar_original')return {url:'/original/'+b.id};if(action==='list')");
try{for(const width of [390,1440]){
 const context=await browser.newContext({viewport:{width,height:950},isMobile:width<700,hasTouch:width<700}),page=await context.newPage(),originals=[],errors=[];page.on('pageerror',e=>{errors.push(e.message);console.error(e.stack);});
 await context.addInitScript(()=>{if(window.top!==window)return;window.__calls=[];window.__translations={};window.__thumbnails=[];const canvas=document.createElement('canvas');canvas.width=canvas.height=96;const ctx=canvas.getContext('2d');ctx.fillStyle='#638b82';ctx.fillRect(0,0,96,96);window.__thumbnail=canvas.toDataURL('image/jpeg',.5).split(',')[1];window.__fixture={profile:{username:'QA'},accounts:[{id:'a',label:'School',email:'qa@example.edu',enabled:false}],settings:{},categories:[],counts:[],drafts:[],messages:[],contacts:Array.from({length:100},(_,i)=>({id:'c'+i,name:'Person '+String(i).padStart(3,'0'),email:'person'+i+'@example.edu',photo_path:'owner/photo'+i+'.jpg',photo_url:'/original/c'+i}))};});
 await context.route('**/src/cloud.js*',r=>r.fulfill({body:mock,contentType:'application/javascript'}));
 await context.route('**/original/**',async r=>{originals.push(r.request().url());const content=await page.evaluate(()=>window.__thumbnail);await r.fulfill({body:Buffer.from(content,'base64'),contentType:'image/jpeg'});});
 await page.goto('http://127.0.0.1:5174/');await page.locator('.app-shell').waitFor({timeout:5000}).catch(async e=>{console.error(await page.locator('body').innerText());throw e;});if(width<700)await page.locator('.mobile-menu').click();await page.locator('[data-action=nav][data-view=contacts]').click();
 const avatar=page.locator('[data-contact-card=c0] .avatar');await avatar.locator('img').waitFor();
 assert.equal(originals.length,0);assert.match(await avatar.locator('img').getAttribute('src'),/^data:image\/jpeg;base64,/);assert.equal(await avatar.locator('img').evaluate(img=>img.naturalWidth),96);
 assert.ok((await page.evaluate(()=>window.__thumbnails.length))<100,'Offscreen contacts should not load');
 await avatar.click();await page.locator('.avatar-lightbox img').waitFor();await page.waitForFunction(()=>document.querySelector('.avatar-lightbox img').complete);assert.equal(originals.length,1);assert.match(originals[0],/\/original\/c0$/);assert.deepEqual(errors,[]);console.log(JSON.stringify({engine,width,onlyThumbnailsBeforeClick:true,originalOnClick:true,lazyOffscreen:true}));await context.close();
}}finally{await browser.close();}
