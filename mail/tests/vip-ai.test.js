import test from 'node:test';
import assert from 'node:assert/strict';
import {mailModel,mailAIStatus,lowestCostMailGPT} from '../../supabase/functions/mail-api/ai-provider.js';
import {vipAvatarHTML} from '../src/vip.js';
import {translateLatestStep} from '../../supabase/functions/mail-api/translation.js';

class HTTPError extends Error{constructor(status,message){super(message);this.status=status;}}
function fixture(){let enabled=true,key='private-openai-key';const calls=[];const service={from(table){assert.equal(table,'account_vip_memberships');return {select(){return this;},eq(field,value){assert.equal(field,'user_id');assert.equal(value,'owner');return this;},async maybeSingle(){return{data:{enabled}};}};},async rpc(name){assert.equal(name,'paper_atlas_vip_openai_key');return{data:key};}};
 const args={service,user:'owner',env:name=>({DEEPSEEK_API_KEY:'private-deepseek-key'}[name]||''),HTTPError,system:'Return JSON.',input:{mail:'Synthetic message'},json:true,request:async(url,options)=>{calls.push({url,...options,body:JSON.parse(options.body)});return new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{content:'{"ok":true}'}}]}));}};
 return{args,calls,set enabled(value){enabled=value;},set key(value){key=value;}};
}
test('VIP prioritizes GPT and re-checks membership when an administrator revokes it',async()=>{
 const f=fixture();assert.deepEqual(await mailModel({...f.args,env:name=>name==='OPENAI_MODEL'?'gpt-5.4-mini':f.args.env(name)}),{ok:true});assert.equal(f.calls[0].url,'https://api.openai.com/v1/chat/completions');const body=f.calls[0].body;assert.equal(body.model,lowestCostMailGPT());assert.equal(body.store,false);assert.equal(body.reasoning_effort,body.model==='gpt-6-luna'?'none':undefined);assert.equal(body.max_completion_tokens,5000);assert.equal('max_tokens'in body,false);assert.equal('thinking'in body,false);
 f.enabled=false;await mailModel(f.args);assert.equal(f.calls[1].url,'https://api.deepseek.com/chat/completions');assert.equal(f.calls[1].body.max_tokens,5000);assert.deepEqual(f.calls[1].body.thinking,{type:'disabled'});
});
test('the lowest priced live text model switches to Luna at the announced retirement',()=>{
 const retirement=Date.UTC(2027,0,14);
 assert.equal(lowestCostMailGPT(retirement-1),'gpt-4o-mini');
 assert.equal(lowestCostMailGPT(retirement),'gpt-6-luna');
});
test('an unavailable low-cost model can use its successor within the same request',async()=>{
 if(lowestCostMailGPT()!=='gpt-4o-mini')return;
 const f=fixture(),models=[];
 const result=await mailModel({...f.args,request:async(url,options)=>{
  const body=JSON.parse(options.body);
  models.push(body.model);
  assert.match(url,/api.openai.com/);
  if(models.length===1)return new Response('',{status:404});
  assert.equal(body.reasoning_effort,'none');
  return new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{content:'{"ok":true}'}}]}));
 }});
 assert.deepEqual(result,{ok:true});
 assert.deepEqual(models,['gpt-4o-mini','gpt-6-luna']);
});
test('missing GPT configuration automatically uses DeepSeek for this request',async()=>{
 const f=fixture();f.key='';assert.deepEqual(await mailModel(f.args),{ok:true});assert.equal(f.calls.length,1);assert.equal(f.calls[0].url,'https://api.deepseek.com/chat/completions');
});
test('GPT HTTP failures switch once to DeepSeek with the same prompt and separate credentials',async()=>{
 for(const status of [401,429,503]){
  const f=fixture(),calls=[];const result=await mailModel({...f.args,request:async(url,options)=>{calls.push({url,...options,body:JSON.parse(options.body)});return calls.length===1?new Response('private-openai-key',{status}):new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{content:'{"source":"fallback"}'}}]}));}});
  assert.deepEqual(result,{source:'fallback'});assert.equal(calls.length,2);assert.equal(calls[0].headers.Authorization,'Bearer private-openai-key');assert.equal(calls[1].headers.Authorization,'Bearer private-deepseek-key');assert.deepEqual(calls[1].body.messages,calls[0].body.messages);assert.equal('max_completion_tokens'in calls[1].body,false);assert.equal('reasoning_effort'in calls[1].body,false);
 }
});
test('network errors, invalid JSON and incomplete GPT output use only the complete fallback result',async()=>{
 const broken=[()=>{throw new TypeError('Network failed');},()=>new Response('not-json'),()=>new Response(JSON.stringify({choices:[{finish_reason:'length',message:{content:'{"partial":'}}]})),()=>new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{content:'null'}}]}))];
 for(const first of broken){let calls=0;const f=fixture(),result=await mailModel({...f.args,request:async()=>++calls===1?first():new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{content:'{"complete":true}'}}]}))});assert.deepEqual(result,{complete:true});assert.equal(calls,2);}
});
test('a timed-out GPT attempt leaves time for the fallback within the original request budget',async()=>{
 const f=fixture(),started=Date.now();let calls=0;const keepAlive=setTimeout(()=>{},1000);
 try{const result=await mailModel({...f.args,timeout:500,request:async(url,options)=>{calls++;if(calls===1)return new Promise((resolve,reject)=>options.signal.addEventListener('abort',()=>reject(options.signal.reason),{once:true}));return new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{content:'{"ok":true}'}}]}));}});assert.deepEqual(result,{ok:true});assert.equal(calls,2);assert.ok(Date.now()-started<500);}finally{clearTimeout(keepAlive);}
});
test('both providers failing produces one safe error and never loops',async()=>{
 const f=fixture();let calls=0;await assert.rejects(mailModel({...f.args,request:async()=>{calls++;return new Response('private-openai-key private-deepseek-key',{status:503});}}),error=>error.status===502&&error.message.includes('DeepSeek')&&!error.message.includes('private-'));assert.equal(calls,2);
});
test('ordinary accounts do not try GPT or retry a failing DeepSeek request',async()=>{
 const f=fixture();f.enabled=false;let calls=0;await assert.rejects(mailModel({...f.args,request:async url=>{calls++;assert.match(url,/api.deepseek.com/);return new Response('',{status:429});}}),error=>error.message.includes('DeepSeek')&&!error.message.includes('ChatGPT'));assert.equal(calls,1);
});
test('membership database errors fail before either model is requested',async()=>{
 const f=fixture();f.args.service.from=()=>({select(){return this;},eq(){return this;},maybeSingle:async()=>({error:{message:'DB unavailable'}})});await assert.rejects(mailModel(f.args),error=>error.status===503);assert.equal(f.calls.length,0);
});

test('translation stores only the complete fallback once and subsequent opens use its saved cache',async()=>{
 const f=fixture();let stored=null,calls=0,writes=0;
 const options={message:{subject:'Synthetic mail',text_body:'Hello'},language:'Chinese',hash:async value=>value,read:async()=>stored,write:async value=>{stored=value;writes++;return true;},translate:async part=>mailModel({...f.args,json:false,input:part,request:async url=>{calls++;if(url.includes('openai.com'))throw new TypeError('Unavailable');return new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{content:'Translated fallback text'}}]}));}})};
 const first=await translateLatestStep(options);assert.equal(first.content,'Translated fallback text');assert.equal(first.done,true);assert.equal(writes,1);assert.equal(calls,2);
 const second=await translateLatestStep(options);assert.equal(second.cached,true);assert.equal(second.content,first.content);assert.equal(calls,2);assert.equal(writes,1);
});
test('membership metadata exposes the selected provider but no credentials',async()=>{
 const f=fixture(),status=await mailAIStatus(f.args.service,'owner',f.args.env,HTTPError);assert.deepEqual(status,{is_vip:true,ai_provider:'gpt',ai_model:lowestCostMailGPT()});assert.equal(JSON.stringify(status).includes('key'),false);
});
test('the VIP portrait has one gold badge with a decorative diamond; normal users have neither',()=>{
 const vip=vipAvatarHTML('<span class="avatar">K</span>',true),ordinary=vipAvatarHTML('<span class="avatar">K</span>',false);assert.match(vip,/is-vip/);assert.match(vip,/vip-avatar-diamond/);assert.match(vip,/aria-hidden="true"/);assert.doesNotMatch(ordinary,/is-vip|diamond/);
});
