import test from 'node:test';
import assert from 'node:assert/strict';
import {selectMailBackend,loadTrafficUsage,mailBackends,isAvailabilityFailure} from '../src/project-routing.js';
import {replicaPermission,publicReplicaState,publicUsageReport} from '../../supabase/functions/mail-status/policy.js';
import {responseBytes,recordResponse} from '../../supabase/functions/mail-status/meter.js';
import {readFileSync} from 'node:fs';
import {clean} from '../../supabase/functions/mail-api/core.js';
import {verifyMailboxConnection} from '../../supabase/functions/mail-api/connection-test.js';
const json=(value,status=200)=>new Response(JSON.stringify(value),{status,headers:{'Content-Type':'application/json'}});
const snapshot={mode:'snapshot',database_ready:true,files_ready:false,writes_ready:false,read_only:true};
test('the designated new organization is selected when it contains a verified snapshot',async()=>{
 const calls=[];const request=async url=>{calls.push(url);return url.includes('fubuik')?json({},402):json({replica:snapshot});};
 assert.equal((await selectMailBackend({request})).id,'standby');assert.equal(calls.length,1);
 assert.equal(isAvailabilityFailure(429),false);assert.equal(isAvailabilityFailure(403),false);
});
test('an unverified backup cannot become the active backend',async()=>{
 await assert.rejects(selectMailBackend({request:async url=>url.includes('fubuik')?json({},402):json({replica:{...snapshot,database_ready:false}})}),/邮箱服务暂时无法连接/);
});

test('a recovered original cannot take writes back from the new organization',async()=>{
 const urls=[];const active={...snapshot,mode:'primary',read_only:false,writes_ready:true};
 const selected=await selectMailBackend({request:async url=>{urls.push(url);return json({replica:active});}});
 assert.equal(selected.id,'standby');assert.equal(urls.length,1);
 const fallback=await selectMailBackend({request:async url=>url.includes('cyslrs')?json({},503):json({replica:{...snapshot,files_ready:true}})});
 assert.equal(fallback.id,'primary');
});
test('read-only snapshots prohibit both direct delivery and scheduled delivery even with partial promotion flags',()=>{
 for(const [name,actions] of [['mail-api',['send','sync','message_patch','contact_save','cron','register']],['scheduled-mail',['create','cancel','delete','cron']],['manuscripts-api',['refresh','update','archive']]])for(const action of actions)assert.ok(replicaPermission(snapshot,name,action));
 assert.equal(replicaPermission(snapshot,'mail-api','get'),'');assert.equal(replicaPermission(snapshot,'mail-api','list'),'');
 assert.equal(replicaPermission({...snapshot,files_ready:true},'mail-api','attachment'),'');
 assert.equal(replicaPermission({...snapshot,mode:'primary',read_only:false,writes_ready:true},'mail-api','send'),'');
 assert.ok(replicaPermission({...snapshot,writes_ready:true},'mail-api','send'));
 assert.equal(publicReplicaState({...snapshot,writes_ready:true}).read_only,true);
 assert.equal(publicReplicaState({...snapshot,mode:'standby',files_ready:true,writes_ready:true}).read_only,false);
 assert.equal('report'in publicReplicaState({...snapshot,report:{secret:'must not leak'}}),false);
});
test('usage merges the current project counter with the known restriction on the unavailable project',async()=>{
 const projects={primary:{source:'known_restriction',over_limit:true}};
 const result=await loadTrafficUsage(async url=>url.includes('fubuik')?json({},402):json({projects,replica:snapshot,usage:{source:'site_meter',used_bytes:1234,limit_bytes:5e9}}));
 assert.equal(result.projects.primary.over_limit,true);assert.equal(result.projects.standby.used_bytes,1234);assert.equal(result.replica.read_only,true);
});
test('traffic reports preserve unknown historical usage and drop arbitrary private fields',()=>{
 const report=publicUsageReport({primary:{source:'known_restriction',over_limit:true,limit_bytes:5e9,password:'private'},standby:{source:'site_meter',used_bytes:10,limit_bytes:5e9}});
 assert.equal(report.primary.used_bytes,null);assert.equal(report.primary.over_limit,true);assert.equal('password'in report.primary,false);assert.equal(report.standby.used_bytes,10);
});
test('response metering counts UTF-8 bytes and uses a unique server receipt',async()=>{
 const value={message:'邮件'},calls=[];assert.equal(responseBytes(value),Buffer.byteLength(JSON.stringify(value)));
 await recordResponse({rpc:async(name,b)=>{calls.push({name,b});return {error:null};}},mailBackends[1].ref,value);
 assert.equal(calls[0].name,'mail_record_egress');assert.equal(calls[0].b.p_bytes,responseBytes(value));assert.match(calls[0].b.p_receipt,/^[0-9a-f-]{36}$/);
});

test('snapshot sign-in retains rate limits, escapes username wildcards and preserves password whitespace',async()=>{
 const source=readFileSync(new URL('../../supabase/functions/mail-api/index.ts',import.meta.url),'utf8');
 const branch=source.slice(source.indexOf("if(action==='login')"),source.indexOf("if(action==='register')"));
 const calls=[];let pattern,credentials;
 const query={select(){return this;},ilike(_field,value){pattern=value;return this;},maybeSingle:async()=>({data:{email:'qa@example.edu'}})};
 const client={auth:{signInWithPassword:async value=>{credentials=value;return {data:{session:{access_token:'fixture'}}};}}};
 const AsyncFunction=Object.getPrototypeOf(async()=>{}).constructor;
 const run=new AsyncFunction('action','replica','b','req','rate','sha','clean','HTTPError','checked','service','createClient','env','json',branch);
 const result=await run('login',{read_only:true},{username:'QA_User',password:' secret pass '},new Request('https://example.test',{headers:{'x-forwarded-for':'203.0.113.1'}}),async(...args)=>calls.push(args),async()=> 'hash',clean,Error,async p=>(await p).data,{from:()=>query},()=>client,()=> 'public',value=>value);
 assert.equal(result.session.access_token,'fixture');assert.deepEqual(calls,[['auth:hash',12,300]]);assert.equal(pattern,'QA\\_User');assert.equal(credentials.password,' secret pass ');
});

test('connection validation checks IMAP and SMTP authorization without delivering mail and always closes SMTP',async()=>{
 const calls=[];const account={provider:'imap'};
 const io={credentials:async()=>({password:'fixture'}),imap:async()=>({logout:async()=>calls.push('imap logout')}),smtp:async()=>({verify:async()=>calls.push('smtp verify'),close:()=>calls.push('smtp close'),sendMail(){throw Error('Must not send');}})};
 assert.deepEqual(await verifyMailboxConnection(account,io),{ok:true,incoming:true,outgoing:true});assert.deepEqual(calls,['imap logout','smtp verify','smtp close']);
 io.smtp=async()=>({verify:async()=>{throw Error('Denied');},close:()=>calls.push('closed after error')});
 await assert.rejects(verifyMailboxConnection(account,io),/Denied/);assert.equal(calls.at(-1),'closed after error');
});
