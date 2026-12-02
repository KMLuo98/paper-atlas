export const MAX_RAW_BYTES=25000000;

function messageID(value){return String(value||'').trim();}
async function verified(raw,message,parse){
 if(!raw?.length||raw.length>MAX_RAW_BYTES)throw Error('原邮件为空或超过25MB');
 const parsed=await parse(raw);
 if(!messageID(message.message_id)||messageID(parsed.messageId)!==messageID(message.message_id))throw Error('原邮箱邮件身份不匹配，未恢复文件');
 return raw;
}

// Read-only mailbox locks also prevent fetching a source from marking it as read.
export async function readRemoteFile(account,message,{secret,connect,graph,parse,client:shared}){
 if(account.user_id!==message.user_id||account.id!==message.account_id)throw Error('无权恢复此邮件');
 if(!messageID(message.message_id))throw Error('邮件缺少Message-ID，无法安全匹配原件');
 if(account.provider==='outlook'){
  if(!message.remote_id||message.remote_id.startsWith('local:'))throw Error('尚未找到原邮箱中的邮件索引');
  const response=await graph(secret,'messages/'+encodeURIComponent(message.remote_id)+'/$value');
  if(Number(response.headers.get('content-length'))>MAX_RAW_BYTES){await response.body?.cancel();throw Error('原邮件超过25MB');}
  return verified(new Uint8Array(await response.arrayBuffer()),message,parse);
 }
 const client=shared||await connect(account,secret);
 try{
  const folders=[message.remote_folder||'INBOX',...(account.sync_state?.folders||[]).map(f=>f.path)].filter((p,i,a)=>p&&a.indexOf(p)===i).slice(0,12);
  for(const folder of folders){
   let lock;
   try{
    lock=await client.getMailboxLock(folder,{readOnly:true});
    const remote=String(message.remote_id||'').match(/(?:^|\|)(\d+):(\d+)$/),ids=[];
    if(folder===(message.remote_folder||'INBOX')&&remote&&String(client.mailbox.uidValidity)===remote[1])ids.push(Number(remote[2]));
    const matches=await client.search({header:{'Message-ID':messageID(message.message_id)}},{uid:true});
    if(Array.isArray(matches))for(const id of matches.slice(0,8))if(!ids.includes(Number(id)))ids.push(Number(id));
    for(const id of ids){
     if(!Number.isSafeInteger(id)||id<=0)continue;
     const meta=await client.fetchOne(id,{size:true},{uid:true});if(!meta||meta.size>MAX_RAW_BYTES)continue;
     const item=await client.fetchOne(id,{source:true},{uid:true});if(!item?.source)continue;
     const raw=new Uint8Array(item.source);
     try{return await verified(raw,message,parse);}catch(error){if(raw.length>MAX_RAW_BYTES)throw error;}
    }
   }finally{lock?.release();}
  }
  throw Error('原邮箱中未找到身份一致的邮件，保留待恢复');
 }finally{if(!shared)await client.logout().catch(()=>client.close());}
}

export function missingStorageObject(error){return String(error?.statusCode||error?.status)==='404'||/object not found|not_found|nosuchkey/i.test(String(error?.message||error?.error||''));}

export async function recoverStoredCopy({service,message,parse}){
 if(!message.message_id)return null;
 const {data:copies,error}=await service.from('mail_messages').select('id,user_id,message_id,raw_path,attachments').eq('user_id',message.user_id).eq('message_id',message.message_id).neq('id',message.id).limit(12);
 if(error)throw Error('邮件副本读取失败');
 const fingerprint=row=>JSON.stringify((row.attachments||[]).map(a=>[a.filename,a.mime_type,a.size,a.content_id||'']));
 for(const copy of copies||[]){
  if(copy.user_id!==message.user_id||copy.message_id!==message.message_id||!copy.raw_path?.startsWith(message.user_id+'/')||copy.raw_path===message.raw_path||fingerprint(copy)!==fingerprint(message))continue;
  const saved=await service.storage.from('mail-files').download(copy.raw_path);if(!saved.data||saved.data.size>MAX_RAW_BYTES)continue;
  try{return await verified(new Uint8Array(await saved.data.arrayBuffer()),message,parse);}catch{}
 }
 return null;
}

export async function restoreRawFile({service,message,readRemote}){
 if(!message.raw_path?.startsWith(message.user_id+'/'))throw Error('原始邮件路径无效');
 const bucket=service.storage.from('mail-files'),saved=await bucket.download(message.raw_path);
 if(saved.data)return {bytes:new Uint8Array(await saved.data.arrayBuffer()),restored:false};
 if(!missingStorageObject(saved.error))throw Error('邮件存储暂时无法读取，请稍后重试');
 const bytes=await readRemote(message);
 const uploaded=await bucket.upload(message.raw_path,bytes,{contentType:'message/rfc822',upsert:false});
 if(uploaded.error&&String(uploaded.error.statusCode)!=='409')throw Error('恢复后的原邮件保存失败');
 return {bytes,restored:true};
}
