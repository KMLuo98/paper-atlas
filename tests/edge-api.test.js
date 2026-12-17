import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {stripTypeScriptTypes} from 'node:module';
import {analysisPrompt,keywordPrompt,validateAnalysis} from '../supabase/functions/_shared/analysis.js';
import {normalizeKeywordPairs,validKeywordHierarchy,keywordFields} from '../supabase/functions/_shared/paper-details.js';
import {ModelJSONError,requestModelJSON} from '../supabase/functions/_shared/model-json.js';
import {normalizePaperJournal} from '../supabase/functions/_shared/journals.js';
import {arxivID} from '../supabase/functions/_shared/publication.js';
import {chatAction} from '../supabase/functions/_shared/chat.js';
import {deepSeekProvider,modelRequestBody,selectModelProvider} from '../supabase/functions/_shared/vip.js';
import {archiveReferenceAction,isArchiveSignedURL,isMissingPaperObject,libraryProjectURL,paperArchiveURL} from '../supabase/functions/_shared/paper-archive.js';

const id='12345678-1234-1234-1234-123456789012';
const chat={action:'chat',conversation_id:id,request_id:'12345678-1234-1234-1234-123456789013',message:'Test'};
const source=stripTypeScriptTypes(fs.readFileSync(new URL('../supabase/functions/library-api/index.ts',import.meta.url),'utf8').replace(/^import .*;\r?\n/gm,''),{mode:'transform'});
function fixture({modelStatus=200, rateLimited=false, vip=false, openAIKey='', vaultKey='', vaultError=false, responses={}, hosted=false, fileMissing=false, fullText='Unpublished manuscript on complex networks. '.repeat(1500)}={}) {
  let handler, saved, vaultReads=0;
  const inputs=[], requests=[], messages=[], allowance=[], archiveRequests=[];
  const row={id,title:'Manuscript',full_text:fullText,file_path:'owner/'+id+'.pdf'};
  function chatMessages() {
    const filters=[];
    let insertion;
    return {
      select(){return this;},
      eq(key,value){filters.push([key,value]);return this;},
      order(){return this;},
      async maybeSingle(){return {data:messages.find(row=>filters.every(([key,value])=>row[key]===value))};},
      async limit(n){return {data:messages.filter(row=>filters.every(([key,value])=>row[key]===value)).slice(-n).reverse()};},
      async upsert(user){
        if(!messages.some(row=>row.role==='user'&&row.request_id===user.request_id))messages.push({id:crypto.randomUUID(),...user});
        return {};
      },
      insert(value){insertion=value;return this;},
      async single(){const reply={id:crypto.randomUUID(),...insertion};messages.push(reply);return {data:reply};}
    };
  }
  const service={
    async rpc(name,args){
      if(name==='paper_atlas_vip_openai_key'){
        vaultReads++;
        return {data:vaultKey,error:vaultError?Error('vault unavailable'):null};
      }
      if(name==='reserve_ai_question'){allowance.push(['reserve',args.request_uuid]);return {data:'reserved'};}
      if(name==='finish_ai_question'){allowance.push(['finish',args.succeeded]);return {data:true};}
      if(name==='consume_rate_limit'){
        return {data:!(rateLimited&&args.bucket_key?.startsWith('ai:'))};
      }
      throw Error('Unexpected RPC '+name);
    },
    auth:{getUser:async token=>token==='test-token'?{data:{user:{id:'owner'}}}:{data:{user:null},error:Error('denied')}},
    storage:{from(bucket){
      assert.equal(bucket,'papers');
      return {async createSignedUrl(path){
        assert.equal(path,row.file_path);
        return fileMissing?{error:{statusCode:'404',message:'Object not found'}}:{data:{signedUrl:libraryProjectURL+'/signed.pdf'}};
      }};
    }},
    from(table){
      if(table==='account_vip_memberships')return {select(){return this;},eq(key,value){assert.equal(key,'user_id');assert.equal(value,'owner');return this;},maybeSingle:async()=>({data:{enabled:vip}})};
      if(table==='chat_messages')return chatMessages();
      if(table==='conversations')return {
        select(){return this;},eq(){return this;},or(){return this;},update(){return this;},
        async maybeSingle(){return {data:{id,user_id:'owner',use_library:false,title:'Example'}};},
        then(resolve,reject){return Promise.resolve({data:[{id}]}).then(resolve,reject);}
      };
      assert.equal(table,'papers');return {select(){return this;},eq(key,value){if(key==='user_id')assert.equal(value,'owner');return this;},is(){return this;},maybeSingle:async()=>({data:row}),update(patch){saved=patch;return this;},single:async()=>({data:{...row,...saved}})};
    }
  };
  const pairs=[['domain','复杂网络'],['topic','同步'],['problem','结构重构'],['method','变分方法'],['method','数值模拟'],['phenomenon','稳定态'],['conclusion','稀疏恢复'],['conclusion','鲁棒性']].map(([kind,zh],n)=>({kind,zh,en:'term '+n,importance:100-n}));
  const settings={SUPABASE_URL:hosted?libraryProjectURL:'https://project.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'fake-service-key',LLM_API_KEY:'fake-llm-key',OPENAI_API_KEY:openAIKey};
  vm.runInNewContext(source,{Deno:{env:{get:key=>settings[key]},serve:fn=>{handler=fn;}},createClient:()=>service,system:analysisPrompt,keywordPrompt,validateAnalysis,normalizeKeywordPairs,validKeywordHierarchy,keywordFields,ModelJSONError,requestModelJSON,normalizePaperJournal,arxivID,selectModelProvider,deepSeekProvider,modelRequestBody,literatureSearch:async payload=>({source:'Crossref',query:payload.query,results:[]}),chatAction,archiveReferenceAction,isArchiveSignedURL,isMissingPaperObject,libraryProjectURL,paperArchiveURL,URL,Request,Response,AbortSignal,DOMException,TextEncoder,crypto,console,filename:paper=>paper.title+'.pdf',
    fetch:async(url,options)=>{
      if(url===paperArchiveURL+'/functions/v1/archive-paper-download'){
        archiveRequests.push({authorization:options.headers.Authorization,body:JSON.parse(options.body)});
        return Response.json({url:paperArchiveURL+'/storage/v1/object/sign/papers/'+row.file_path+'?token=fixture'});
      }
      if(url.endsWith('/models'))return Response.json({data:[{id:'deepseek-flash'}]});
      const body=JSON.parse(options.body);
      const isJSON=body.response_format?.type==='json_object';
      const budget=isJSON?16384:8192;
      const provider=new URL(url).hostname==='api.openai.com'?'openai':'deepseek';
      if(provider==='openai'){
        assert.equal(url,'https://api.openai.com/v1/chat/completions');
        assert.equal(options.headers.Authorization,'Bearer '+(openAIKey || vaultKey));
        assert.equal(body.model,'gpt-5.4-mini');
        assert.equal(body.max_completion_tokens,budget);
        assert.equal(body.store,false);
        for(const key of ['max_tokens','temperature','thinking'])assert(!Object.hasOwn(body,key));
      }else{
        assert.equal(url,'https://api.deepseek.com/chat/completions');
        assert.equal(options.headers.Authorization,'Bearer fake-llm-key');
        assert.equal(body.max_tokens,budget);
        assert.equal(body.temperature,isJSON?0:undefined);
        assert.equal(body.thinking.type,'disabled');
      }
      requests.push({provider,messages:body.messages});
      const next=responses[provider]?.shift()??modelStatus;
      if(next instanceof Error)throw next;
      if(typeof next==='number'&&next!==200)return new Response('{}',{status:next,headers:{'Retry-After':'17'}});
      if(next==='malformed')return new Response('Invalid response',{status:200});
      if(next==='empty')return Response.json({choices:[{message:{content:' '}}]});
      if(next==='refusal')return Response.json({choices:[{message:{refusal:'Request declined'}}]});
      if(!isJSON)return Response.json({choices:[{message:{content:'Test answer'}}]});
      inputs.push(JSON.parse(body.messages[1].content));
      const truncated=next==='truncated'||requests.length===1&&next===200;
      if(truncated)return Response.json({choices:[{finish_reason:'length',message:{content:'{"title":"paper","references":['}}]});
      return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify({title:'Unpublished research',publication_status:'unpublished',authors:[{name:'Researcher'}],keyword_pairs:pairs,summary:'研究问题：重构网络。方法：变分方法。主要结论/现象：恢复稳定态网络。局限与待核验：未发表稿件。'})}}]});
    }});
  return {request:(body,token='test-token')=>handler(new Request('https://project.supabase.co/functions/v1/library-api',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body)})),inputs,requests,allowance,messages,archiveRequests,get attempts(){return requests.length;},get saved(){return saved;},get vaultReads(){return vaultReads;}};
}

test('the hosted download uses the archive only for a missing owned PDF',async()=>{
  const action={action:'download',paper_id:id};
  const hosted=fixture({hosted:true,fileMissing:true});
  assert.equal((await hosted.request(action,'invalid')).status,401);
  const copy=await hosted.request(action);
  assert.equal(copy.status,200);
  assert.equal(new URL((await copy.json()).url).origin,paperArchiveURL);
  assert.deepEqual(hosted.archiveRequests,[{authorization:'Bearer test-token',body:{paper_id:id}}]);
  const reference=await hosted.request({action:archiveReferenceAction,paper_id:id});
  assert.equal((await reference.json()).owner_id,'owner');
  const available=fixture({hosted:true});
  assert.equal(new URL((await (await available.request(action)).json()).url).origin,libraryProjectURL);
  assert.deepEqual(available.archiveRequests,[]);
  const independent=fixture({fileMissing:true});
  assert.equal((await independent.request(action)).status,404);
  assert.deepEqual(independent.archiveRequests,[]);
});
test('long papers send only the first two pages to the model',async()=>{
 const sample='[Page 1]\nOpening page.\n[Page 2]\nSecond page.'+'乙'.repeat(18000)+'\n';
 const fullText=sample+'[Page 3]\nThird page '+ '甲'.repeat(600000);
 const f=fixture({fullText});
 assert.equal((await f.request({action:'analyze',paper_id:id})).status,200);
 assert(f.inputs.every(({text})=>text===sample));
 assert.match(f.saved.analysis_coverage,/其他页面未分析/);
});
test('complete Edge handler keeps model probe and rate limiting operational', async()=>{
  const f=fixture();const response=await f.request({action:'health',probe_model:true});assert.equal(response.status,200);assert.equal((await response.json()).model_probe.model_available,true);assert.equal(f.attempts,0);
});
test('complete authenticated analysis recovers long JSON and saves an unpublished paper',async()=>{
  const f=fixture();const response=await f.request({action:'analyze',paper_id:id});const result=await response.json();assert.equal(response.status,200,JSON.stringify(result));assert.equal(f.attempts,2);assert.equal(f.saved.status,'ready');assert.equal(f.saved.publication_status,'unpublished');assert.equal(f.saved.published_at,null);assert.equal(f.saved.keyword_pairs.length,8);assert.equal(f.saved.analysis_error,null);
});
test('onsite literature search requires a valid user session and does not call the language model',async()=>{const f=fixture(),denied=await f.request({action:'literature_search',query:'networks'},'invalid');assert.equal(denied.status,401);const allowed=await f.request({action:'literature_search',query:'networks',engine:'crossref'});assert.equal(allowed.status,200);assert.equal((await allowed.json()).query,'networks');assert.equal(f.attempts,0);});

test('analysis admission limit preserves 429 and gives the queue a cooldown without calling the model', async () => {
  const f=fixture({rateLimited:true});const r=await f.request({action:'analyze',paper_id:id});
  assert.equal(r.status,429);assert.equal(r.headers.get('Retry-After'),'61');assert.equal(f.attempts,0);
});
test('model rate limiting keeps 429 status and Retry-After instead of converting it to a format failure', async () => {
  const f=fixture({modelStatus:429});const r=await f.request({action:'analyze',paper_id:id});
  assert.equal(r.status,429);assert.equal(r.headers.get('Retry-After'),'17');assert.equal(f.attempts,1);
});

test('VIP paper analysis uses GPT from Vault and reuses its credentials for JSON retries', async () => {
  const f=fixture({vip:true,vaultKey:'synthetic-vault-key'});
  const response=await f.request({action:'analyze',paper_id:id});
  assert.equal(response.status,200);
  assert.equal(f.vaultReads,1);
  assert.equal(f.attempts,2);
  assert.equal(f.saved.status,'ready');
});

test('chat uses authenticated membership and cannot switch providers via the request body', async () => {
  for(const vip of [false,true]){
    const f=fixture({vip,openAIKey:'synthetic-environment-key'});
    const response=await f.request({...chat,is_vip:!vip,provider:vip?'deepseek':'openai'});
    assert.equal(response.status,200);
    const {message}=await response.json();
    assert.equal(message.content,'Test answer');
    assert.equal(message.model_provider,vip?'openai':'deepseek');
    assert.equal(f.requests[0].provider,message.model_provider);
    assert.equal(f.attempts,1);
    assert.equal(f.vaultReads,0);
  }
});

test('Paper Atlas uses DeepSeek when its VIP configuration is missing or unavailable',async()=>{
  for(const vaultError of [false,true]){
    const f=fixture({vip:true,vaultError});
    const response=await f.request(chat);
    assert.equal(response.status,200);
    assert.equal(f.vaultReads,1);
    assert.equal((await response.json()).message.model_provider,'deepseek');
    assert.deepEqual(f.requests.map(call=>call.provider),['deepseek']);
  }
});

test('VIP request failures reuse the same question on DeepSeek and settle one saved reply',async()=>{
  const failures=[401,429,502, new TypeError('network failed'),new DOMException('request timed out','TimeoutError'),'malformed','empty'];
  for(const failure of failures){
    const f=fixture({vip:true,openAIKey:'synthetic-openai-key',responses:{openai:[failure]}});
    const r=await f.request(chat);
    assert.equal(r.status,200);
    const reply=(await r.json()).message;
    assert.equal(reply.model_provider,'deepseek');
    assert.deepEqual(f.requests.map(call=>call.provider),['openai','deepseek']);
    assert.deepEqual(f.requests[0].messages,f.requests[1].messages);
    assert.deepEqual(f.allowance,[['reserve',chat.request_id],['finish',true]]);
    assert.equal(f.messages.filter(message=>message.role==='assistant').length,1);
    assert.equal((await (await f.request(chat)).json()).message.id,reply.id);
    assert.equal(f.attempts,2);
  }
});

test('new requests try ChatGPT again and valid refusals remain ChatGPT replies',async()=>{
  const f=fixture({vip:true,openAIKey:'synthetic-openai-key',responses:{openai:[503,'refusal']}});
  assert.equal((await (await f.request(chat)).json()).message.model_provider,'deepseek');
  const response=await f.request({...chat,request_id:'12345678-1234-1234-1234-123456789014'});
  assert.equal(response.status,200);
  const {message}=await response.json();
  assert.equal(message.content,'Request declined');
  assert.equal(message.model_provider,'openai');
  assert.deepEqual(f.requests.map(call=>call.provider),['openai','deepseek','openai']);
});

test('paper analysis switches to DeepSeek if ChatGPT cannot return usable structured analysis',async()=>{
  const f=fixture({vip:true,openAIKey:'synthetic-openai-key',responses:{openai:['truncated','truncated']}});
  const r=await f.request({action:'analyze',paper_id:id});
  assert.equal(r.status,200);
  assert.equal(f.saved.status,'ready');
  assert.deepEqual(f.requests.map(call=>call.provider),['openai','openai','deepseek']);
});

test('a failed backup preserves its cooldown and refunds the reserved question',async()=>{
  const f=fixture({vip:true,openAIKey:'synthetic-openai-key',responses:{openai:[503],deepseek:[429]}});
  const r=await f.request(chat);
  assert.equal(r.status,429);
  assert.equal(r.headers.get('Retry-After'),'17');
  assert.deepEqual(f.requests.map(call=>call.provider),['openai','deepseek']);
  assert.deepEqual(f.allowance,[['reserve',chat.request_id],['finish',false]]);
  assert(!f.messages.some(message=>message.role==='assistant'));
});
