import fs from 'node:fs';import assert from 'node:assert/strict';
const engine=process.env.MAIL_TEST_ENGINE||'chromium',pw=await import(process.env.MAIL_PLAYWRIGHT_MODULE||'playwright');
const browser=await pw[engine].launch({headless:true,...(engine==='chromium'&&process.env.MAIL_BROWSER_CHANNEL?{channel:process.env.MAIL_BROWSER_CHANNEL}:{})});
const replica={mode:'snapshot',database_ready:true,files_ready:false,writes_ready:false,read_only:true,copied_at:'2026-12-02T04:34:00Z'};
const report={replica,usage:{source:'site_meter',used_bytes:1250000000,limit_bytes:5000000000,measured_since:'2026-12-02T04:34:00Z',reported_at:'2026-12-02T04:34:00Z',reset_at:'2027-01-01T16:00:00Z'},projects:{primary:{source:'known_restriction',over_limit:true,used_bytes:null,limit_bytes:5000000000,reset_at:'2026-12-15T16:00:00Z'}}};
const baseMock=fs.readFileSync('mail/tests/browser-translation.mjs','utf8').split('const mock=`')[1].split('`;')[0].replace("if(action==='list')","if(action==='draft_save')return {id:'qa-draft'};if(action==='list')");
try{for(const mode of ['snapshot','primary'])for(const width of [390,1440]){
 const readOnly=mode==='snapshot',current={...report,replica:{...replica,mode,read_only:readOnly,writes_ready:!readOnly}};
 const mock="import {selectMailBackend} from '/src/project-routing.js';await selectMailBackend({request:async url=>new Response(JSON.stringify(url.includes('fubuik')?{}:"+JSON.stringify(current)+"),{status:url.includes('fubuik')?402:200})});\n"+baseMock;
 const context=await browser.newContext({viewport:{width,height:950},isMobile:width<700,hasTouch:width<700}),page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await context.addInitScript(()=>{window.__calls=[];window.__translations={};window.__fixture={profile:{username:'QA'},accounts:[{id:'a',email:'qa@example.edu',label:'Test',enabled:true}],contacts:[],categories:[],settings:{},counts:[],drafts:[],messages:[]};});
 await context.route('**/src/cloud.js*',r=>r.fulfill({body:mock,contentType:'application/javascript'}));
 // Keep injected fixture imports and Vite's HMR imports on the same live module instance.
 await context.route(/\/src\/project-routing\.js\?.+/,r=>r.fulfill({body:"export * from '/src/project-routing.js';",contentType:'application/javascript'}));
 await context.route('https://*.supabase.co/**',r=>r.fulfill({body:JSON.stringify(r.request().url().includes('fubuik')?{}:current),status:r.request().url().includes('fubuik')?402:200,contentType:'application/json'}));
 await page.goto('http://127.0.0.1:5174/');await page.locator('.app-shell').waitFor();
 if(readOnly)await page.locator('.mail-replica-banner').waitFor();else assert.equal(await page.locator('.mail-replica-banner').count(),0);
 assert.equal(await page.locator('.compose-btn').isDisabled(),readOnly);
 assert.equal(await page.evaluate(()=>window.__calls.some(call=>call.action==='sync')),!readOnly);
 assert.equal(await page.evaluate(()=>window.__calls.some(call=>['send','scheduled_create'].includes(call.action))),false);
 if(width<700)await page.locator('.mobile-menu').click();await page.locator('[data-action=nav][data-view=traffic]').click();
 await page.getByText('75% 剩余',{exact:true}).waitFor();assert.equal(await page.locator('.mail-traffic-card').count(),2);assert.ok((await page.locator('.mail-traffic-quota').first().innerText()).includes('已超额'));
 assert.match(await page.locator('.mail-traffic-quota').last().getAttribute('title'),/1月2日/);
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));assert.deepEqual(errors,[]);
 await page.screenshot({path:'test-results/mail-replica-'+mode+'-'+engine+'-'+width+'.png',fullPage:true});
 if(!readOnly){
  await page.getByText('发送与修改：已启用',{exact:true}).waitFor();
  if(width<700)await page.locator('.mobile-menu').click();await page.locator('.compose-btn').click();
  await page.locator('#recipient-to').fill('qa@example.invalid');await page.locator('.compose-fields [name=subject]').fill('QA draft');await page.locator('#compose-body').fill('Synthetic draft content');
  await page.locator('[data-action=save-draft]').click();await page.waitForFunction(()=>window.__calls.some(call=>call.action==='draft_save'&&call.b.data.body.includes('Synthetic draft content')));
 }
 assert.deepEqual(errors,[]);console.log(JSON.stringify({engine,width,mode,readOnly,trafficCards:2,usagePercent:75,editingEnabled:!readOnly,noAutomaticSending:true}));await context.close();
}}finally{await browser.close();}
