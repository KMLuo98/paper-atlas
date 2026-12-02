import {createClient} from 'npm:@supabase/supabase-js@2.117.3';
import {publicReplicaState,publicUsageReport} from './policy.js';
const service=createClient(Deno.env.get('SUPABASE_URL')||'',Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')||'',{auth:{persistSession:false}});
const headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization,apikey,content-type','Content-Type':'application/json','Cache-Control':'public,max-age=30'};
const ref=new URL(Deno.env.get('SUPABASE_URL')||'https://invalid.local').hostname.split('.')[0];
Deno.serve(async(req:Request)=>{
 if(req.method==='OPTIONS')return new Response('ok',{headers});
 if(!['GET','POST'].includes(req.method))return new Response('{}',{status:405,headers});
 const {data,error}=await service.rpc('mail_replica_state');
 if(error||!data)return new Response(JSON.stringify({error:'服务状态暂不可用'}),{status:503,headers});
 const usage=await service.rpc('mail_egress_usage',{p_project:ref});
 return new Response(JSON.stringify({ok:true,project:ref==='fubuikclgsgcxviymshr'?'primary':'standby',replica:publicReplicaState(data),usage:usage.error?null:usage.data,projects:publicUsageReport(data.report?.projects)}),{headers});
});
