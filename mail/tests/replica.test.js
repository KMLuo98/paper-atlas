import test from 'node:test';
import assert from 'node:assert/strict';
import {selectMailBackend,loadTrafficUsage,mailBackends,isAvailabilityFailure} from '../src/project-routing.js';
import {replicaPermission,publicReplicaState,publicUsageReport} from '../../supabase/functions/mail-status/policy.js';
import {responseBytes,recordResponse} from '../../supabase/functions/mail-status/meter.js';
import {readFileSync} from 'node:fs';
import {clean} from '../../supabase/functions/mail-api/core.js';
const json=(value,status=200)=>new Response(JSON.stringify(value),{status,headers:{'Content-Type':'application/json'}});
const snapshot={mode:'snapshot',database_ready:true,files_ready:false,writes_ready:false,read_only:true};
test('quota failure selects the verified snapshot, while an authentication failure does not switch projects',async()=>{
 const calls=[];const request=async url=>{calls.push(url);return url.includes('fubuik')?json({},402):json({replica:snapshot});};
 assert.equal((await selectMailBackend({request})).id,'standby');assert.equal(calls.length,2);
 assert.equal((await selectMailBackend({request:async()=>json({},401)})).id,'primary');
 assert.equal(isAvailabilityFailure(429),false);assert.equal(isAvailabilityFailure(403),false);
});
test('an unverified backup cannot become the active backend',async()=>{
 const result=await selectMailBackend({request:async url=>url.includes('fubuik')?json({},402):json({replica:{...snapshot,database_ready:false}})});
 assert.equal(result.id,'primary');
});
test('read-only snapshots prohibit both direct delivery and scheduled delivery even with partial promotion flags',()=>{
 for(const [name,actions] of [['mail-api',['send','sync','message_patch','contact_save','cron','register']],['scheduled-mail',['create','cancel','delete','cron']],['manuscripts-api',['refresh','update','archive']]])for(const action of actions)assert.ok(replicaPermission(snapshot,name,action));
 assert.equal(replicaPermission(snapshot,'mail-api','get'),'');assert.equal(replicaPermission(snapshot,'mail-api','list'),'');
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
 const branch=source.slice(source.indexOf("if(action==='login'&&replica.read_only)"),source.indexOf("if(action==='login'||action==='register')"));
 const calls=[];let pattern,credentials;
 const query={select(){return this;},ilike(_field,value){pattern=value;return this;},maybeSingle:async()=>({data:{email:'qa@example.edu'}})};
 const client={auth:{signInWithPassword:async value=>{credentials=value;return {data:{session:{access_token:'fixture'}}};}}};
 const AsyncFunction=Object.getPrototypeOf(async()=>{}).constructor;
 const run=new AsyncFunction('action','replica','b','req','rate','sha','clean','HTTPError','checked','service','createClient','env','json',branch);
 const result=await run('login',{read_only:true},{username:'QA_User',password:' secret pass '},new Request('https://example.test',{headers:{'x-forwarded-for':'203.0.113.1'}}),async(...args)=>calls.push(args),async()=> 'hash',clean,Error,async p=>(await p).data,{from:()=>query},()=>client,()=> 'public',value=>value);
 assert.equal(result.session.access_token,'fixture');assert.deepEqual(calls,[['auth:hash',12,300]]);assert.equal(pattern,'QA\\_User');assert.equal(credentials.password,' secret pass ');
});
