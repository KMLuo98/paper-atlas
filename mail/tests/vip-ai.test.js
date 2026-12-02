import test from 'node:test';
import assert from 'node:assert/strict';
import {mailModel,mailAIStatus} from '../../supabase/functions/mail-api/ai-provider.js';
import {vipAvatarHTML} from '../src/vip.js';

class HTTPError extends Error{constructor(status,message){super(message);this.status=status;}}
function fixture(){let enabled=true,key='private-openai-key';const calls=[];const service={from(table){assert.equal(table,'account_vip_memberships');return {select(){return this;},eq(field,value){assert.equal(field,'user_id');assert.equal(value,'owner');return this;},async maybeSingle(){return{data:{enabled}};}};},async rpc(name){assert.equal(name,'paper_atlas_vip_openai_key');return{data:key};}};
 const args={service,user:'owner',env:name=>({DEEPSEEK_API_KEY:'private-deepseek-key'}[name]||''),HTTPError,system:'Return JSON.',input:{mail:'Synthetic message'},json:true,request:async(url,options)=>{calls.push({url,...options,body:JSON.parse(options.body)});return new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{content:'{"ok":true}'}}]}));}};
 return{args,calls,set enabled(value){enabled=value;},set key(value){key=value;}};
}
test('VIP uses GPT only and re-checks membership when an administrator revokes it',async()=>{
 const f=fixture();assert.deepEqual(await mailModel(f.args),{ok:true});assert.equal(f.calls[0].url,'https://api.openai.com/v1/chat/completions');const body=f.calls[0].body;assert.equal(body.model,'gpt-5.4-mini');assert.equal(body.store,false);assert.equal(body.reasoning_effort,'none');assert.equal(body.max_completion_tokens,5000);assert.equal('max_tokens'in body,false);assert.equal('thinking'in body,false);
 f.enabled=false;await mailModel(f.args);assert.equal(f.calls[1].url,'https://api.deepseek.com/chat/completions');assert.equal(f.calls[1].body.max_tokens,5000);assert.deepEqual(f.calls[1].body.thinking,{type:'disabled'});
});
test('missing GPT configuration never silently falls back to DeepSeek or leaks a key',async()=>{
 const f=fixture();f.key='';await assert.rejects(mailModel(f.args),error=>error.status===503);assert.equal(f.calls.length,0);
 f.key='private-openai-key';await assert.rejects(mailModel({...f.args,request:async()=>new Response('private-openai-key',{status:429})}),error=>error.status===502&&!error.message.includes('private-openai-key'));
});
test('membership metadata exposes the selected provider but no credentials',async()=>{
 const f=fixture(),status=await mailAIStatus(f.args.service,'owner',f.args.env,HTTPError);assert.deepEqual(status,{is_vip:true,ai_provider:'gpt',ai_model:'gpt-5.4-mini'});assert.equal(JSON.stringify(status).includes('key'),false);
});
test('incomplete JSON or truncated output is never treated as a successful AI response',async()=>{
 const f=fixture();await assert.rejects(mailModel({...f.args,request:async()=>new Response(JSON.stringify({choices:[{finish_reason:'length',message:{content:'{"ok":'}}]}))}),/完整/);
});
test('the VIP portrait has one gold badge with a decorative diamond; normal users have neither',()=>{
 const vip=vipAvatarHTML('<span class="avatar">K</span>',true),ordinary=vipAvatarHTML('<span class="avatar">K</span>',false);assert.match(vip,/is-vip/);assert.match(vip,/vip-avatar-diamond/);assert.match(vip,/aria-hidden="true"/);assert.doesNotMatch(ordinary,/is-vip|diamond/);
});
