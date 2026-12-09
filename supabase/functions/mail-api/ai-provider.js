// Membership and key selection are shared with Paper Atlas and enforced server-side.
import {isVipMember,selectModelProvider,deepSeekProvider,modelRequestBody} from '../_shared/vip.js';
export {isVipMember};

export async function mailModel({service,user,env,HTTPError,system,input,json=false,maxTokens=5000,timeout=65000,request=fetch}){
 const started=Date.now(),budget=Number.isFinite(timeout)?Math.max(1,Math.floor(timeout)):65000,remaining=()=>Math.max(0,budget-(Date.now()-started));
 const messages=[{role:'system',content:system},{role:'user',content:typeof input==='string'?input:JSON.stringify(input)}];
 async function run(provider,limit=remaining()){
  if(limit<1)throw new HTTPError(504,'模型请求超时，请稍后重试');
  const body=modelRequestBody(provider,messages,{json,maxTokens});
  if(provider.openAI&&/^gpt-5/.test(provider.name))body.reasoning_effort='none';
  const response=await request(provider.base.replace(/\/$/,'')+'/chat/completions',{method:'POST',headers:{Authorization:'Bearer '+provider.key,'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(Math.floor(limit))});
  if(!response.ok){await response.body?.cancel();throw new HTTPError(502,(provider.openAI?'ChatGPT':'DeepSeek')+' 请求失败（'+response.status+'），请稍后重试');}
  const result=await response.json(),choice=result.choices?.[0],content=choice?.message?.content;
  if(typeof content!=='string'||!content.trim()||choice.finish_reason==='length')throw new HTTPError(502,'模型未返回完整内容，请重试');
  if(json){try{const data=JSON.parse(content);if(!data||typeof data!=='object'||Array.isArray(data))throw Error('shape');return data;}catch{throw new HTTPError(502,'模型返回的格式不完整，请重试');}}
  return content;
 }
 async function fallback(){
  try{return await run(deepSeekProvider(env,HTTPError));}
  catch{throw new HTTPError(502,'ChatGPT 与 DeepSeek 均暂时无法完成请求，请稍后重试');}
 }
 // A membership lookup failure must not be confused with an upstream model outage.
 if(!await isVipMember(service,user,HTTPError))return run(deepSeekProvider(env,HTTPError));
 let provider;
 try{provider=await selectModelProvider(service,user,env,HTTPError);}catch{return fallback();}
 // An administrator may revoke VIP between the two permission reads.
 if(!provider.openAI)return run(provider);
 try{return await run(provider,Math.min(20000,Math.max(1,Math.floor(remaining()*.45))));}
 catch{return fallback();}
}

export async function mailAIStatus(service,user,env,HTTPError){
 const vip=await isVipMember(service,user,HTTPError);
 return {is_vip:vip,ai_provider:vip?'gpt':'deepseek',ai_model:vip?(env('OPENAI_MODEL')||'gpt-5.4-mini'):(env('LLM_MODEL')||'deepseek-flash')};
}
