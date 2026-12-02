const reads={
 'mail-api':new Set(['health','login','bootstrap','list','get','contact_enrichment','contact_trash_list','admin_mail_users']),
 'manuscripts-api':new Set(['get','health']),
 'scheduled-mail':new Set(['list','health'])
};
export function replicaPermission(state,name,action){
 if(!state||!['primary','snapshot','standby'].includes(state.mode))return '备用状态暂时无法核实，请稍后重试';
 if(state.mode==='primary')return '';
 if(!state.database_ready)return '备用数据库尚未完成校验';
 if(state.writes_ready&&state.files_ready&&state.mode==='standby')return '';
 if(['avatar_thumbnail','avatar_original','attachment','raw'].includes(action))return state.files_ready?'':'附件和头像文件尚未复制，原项目恢复后可继续读取';
 return reads[name]?.has(action)?'':'当前连接的是只读备用快照，暂不执行发送、同步或修改';
}
export async function replicaPolicy(service,name,action){
 const {data,error}=await service.rpc('mail_replica_state');
 if(error||!data)return {read_only:true,error:'备用状态暂时无法核实，请稍后重试'};
 return {...data,read_only:publicReplicaState(data).read_only,error:replicaPermission(data,name,action)};
}
export function publicReplicaState(data){
 return {mode:data?.mode||'unknown',database_ready:data?.database_ready===true,
  files_ready:data?.files_ready===true,writes_ready:data?.writes_ready===true,
  read_only:!(data?.mode==='primary'||data?.mode==='standby'&&data?.database_ready===true&&data?.files_ready===true&&data?.writes_ready===true),copied_at:data?.copied_at||null};
}
export function publicUsageReport(raw){
 const result={};
 for(const id of ['primary','standby']){
  const data=raw?.[id];if(!data||typeof data!=='object')continue;
  const date=value=>typeof value==='string'&&Number.isFinite(Date.parse(value))?new Date(value).toISOString():null;
  result[id]={reported_at:date(data.reported_at),reset_at:date(data.reset_at),
   measured_since:date(data.measured_since),used_bytes:Number.isSafeInteger(data.used_bytes)&&data.used_bytes>=0?data.used_bytes:null,
   limit_bytes:Number.isSafeInteger(data.limit_bytes)&&data.limit_bytes>0?data.limit_bytes:null,
   source:['site_meter','known_restriction'].includes(data.source)?data.source:'unavailable',over_limit:data.over_limit===true};
 }
 return result;
}
