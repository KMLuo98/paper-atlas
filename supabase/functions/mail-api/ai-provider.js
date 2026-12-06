// Membership and key selection are shared with Paper Atlas and enforced server-side.
import {isVipMember,selectModelProvider,modelRequestBody} from '../_shared/vip.js';
export {isVipMember};

export async function mailModel({service,user,env,HTTPError,system,input,json=false,maxTokens=5000,timeout=65000,request=fetch}){
 const provider=await selectModelProvider(service,user,env,HTTPError);
 const body=modelRequestBody(provider,[{role:'system',content:system},{role:'user',content:typeof input==='string'?input:JSON.stringify(input)}],{json,maxTokens});
 if(provider.openAI&&/^gpt-5/.test(provider.name))body.reasoning_effort='none';
 const response=await request(provider.base.replace(/\/$/,'')+'/chat/completions',{method:'POST',headers:{Authorization:'Bearer '+provider.key,'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(timeout)});
 if(!response.ok){await response.body?.cancel();throw new HTTPError(502,(provider.openAI?'ChatGPT':'DeepSeek')+' 请求失败（'+response.status+'），请稍后重试');}
 const result=await response.json(),choice=result.choices?.[0],content=choice?.message?.content;
 if(typeof content!=='string'||!content.trim()||choice.finish_reason==='length')throw new HTTPError(502,'模型未返回完整内容，请重试');
 if(json){try{return JSON.parse(content);}catch{throw new HTTPError(502,'模型返回的格式不完整，请重试');}}
 return content;
}

export async function mailAIStatus(service,user,env,HTTPError){
 const vip=await isVipMember(service,user,HTTPError);
 return {is_vip:vip,ai_provider:vip?'gpt':'deepseek',ai_model:vip?(env('OPENAI_MODEL')||'gpt-5.4-mini'):(env('LLM_MODEL')||'deepseek-flash')};
}
