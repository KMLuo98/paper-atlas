export const mailBackends=[
 {id:'primary',ref:'fubuikclgsgcxviymshr',organization:'pyuefjcsvkjpupoqvsys',name:"KMLuo98's Org",url:'https://fubuikclgsgcxviymshr.supabase.co',key:'sb_publishable_d-GkDh9oDIWWOUaJMdsXbA_7iaJQW72'},
 {id:'standby',ref:'cyslrsdcnbgatjrxgppz',organization:'nfjgbarozxabdmbomeen',name:"KMLuo98's 2nd Org",url:'https://cyslrsdcnbgatjrxgppz.supabase.co',key:'sb_publishable_z_Jg0x2jr9-hddMOadnQJA_aaSEqkqJ'}
];
export let activeMailBackend=mailBackends[0];
export let mailReplica=null;
export const isAvailabilityFailure=status=>status===402||status>=500&&status<=504;
export async function selectMailBackend({request=globalThis.fetch,timeout=4000}={}){
 const [primary,standby]=mailBackends;
 try{const response=await request(primary.url+'/auth/v1/health',{headers:{apikey:primary.key},signal:AbortSignal.timeout(timeout)});if(!isAvailabilityFailure(response.status)){activeMailBackend=primary;mailReplica=null;return primary;}}catch{}
 try{
  const response=await request(standby.url+'/functions/v1/mail-status',{headers:{apikey:standby.key},signal:AbortSignal.timeout(timeout)});
  const value=response.ok?await response.json():null;
  if(value?.replica?.database_ready===true&&['snapshot','standby'].includes(value.replica.mode)){
   activeMailBackend=standby;mailReplica=value.replica;return standby;
  }
 }catch{}
 activeMailBackend=primary;mailReplica=null;return primary;
}
export async function loadTrafficUsage(request=globalThis.fetch){
 const values=await Promise.allSettled(mailBackends.map(async backend=>{const r=await request(backend.url+'/functions/v1/mail-status',{headers:{apikey:backend.key},cache:'no-store',signal:AbortSignal.timeout(5000)});if(!r.ok)throw Error('Unavailable');return {backend,report:await r.json()};}));
 const reports=values.filter(value=>value.status==='fulfilled').map(value=>value.value);
 if(!reports.length)throw Error('暂时无法读取流量统计');
 const projects=Object.assign({},...reports.map(value=>value.report.projects||{}));let replica=mailReplica;
 for(const {backend,report} of reports){const previous=projects[backend.id],restricted=previous?.source==='known_restriction'&&previous.over_limit===true&&Date.parse(previous.reset_at)>Date.now();if(report.usage&&!restricted)projects[backend.id]=report.usage;if(backend.id==='standby')replica=report.replica;}
 return {projects,replica};
}
