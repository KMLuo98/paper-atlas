const TTL=7*86400000,ASSET_TTL=90*86400000,LIMIT=64*1024*1024,MAX_ITEMS=240;
const ttl=key=>key.includes(':avatar:')||key.includes(':avatar_original:')?ASSET_TTL:TTL;
const copy=value=>structuredClone(value);
export class ResponseCache {
 constructor({persistent=()=>true,tab=globalThis.sessionStorage,indexedDB=globalThis.indexedDB}={}){this.persistent=persistent;this.tab=tab;this.indexedDB=indexedDB;this.memory=new Map();this.epochs=new Map();}
 async database(){
  if(!this.indexedDB)return null;
  if(!this.opening)this.opening=new Promise(resolve=>{const request=this.indexedDB.open('mail-atlas-cache-v1',2);request.onupgradeneeded=()=>{for(const name of ['responses','metadata'])if(!request.result.objectStoreNames.contains(name)){const store=request.result.createObjectStore(name,{keyPath:'key'});store.createIndex('owner','owner');}};request.onsuccess=()=>resolve(request.result);request.onerror=()=>resolve(null);request.onblocked=()=>resolve(null);});
  return this.opening;
 }
 key(owner,key){return 'mail-response-v1:'+owner+':'+key;}
 async read(owner,key){
  const id=this.key(owner,key);let row=this.memory.get(id);
  try{
   if(!row&&this.persistent()){const db=await this.database();if(db)row=await new Promise(resolve=>{const req=db.transaction('responses').objectStore('responses').get(id);req.onsuccess=()=>resolve(req.result);req.onerror=()=>resolve(null);});}
   if(!row&&!this.persistent())row=JSON.parse(this.tab?.getItem(id)||'null');
  }catch{}
  return row?.owner===owner&&Date.now()-row.at<ttl(id)?copy(row.data):null;
 }
 async write(owner,key,data){
  const epoch=this.epochs.get(owner)||0,id=this.key(owner,key),row={key:id,owner,at:Date.now(),data:copy(data)};
  row.size=JSON.stringify(row.data).length*2;if(row.size>LIMIT/2)return;
  this.memory.delete(id);this.memory.set(id,row);
  let bytes=[...this.memory.values()].reduce((sum,row)=>sum+row.size,0);while(this.memory.size>MAX_ITEMS||bytes>LIMIT){const key=this.memory.keys().next().value;bytes-=this.memory.get(key).size;this.memory.delete(key);}
  try{
   if(!this.persistent()){this.tab?.setItem(id,JSON.stringify(row));return;}
   const db=await this.database();if(!db||(this.epochs.get(owner)||0)!==epoch)return;
   await new Promise(resolve=>{const tx=db.transaction(['responses','metadata'],'readwrite'),store=tx.objectStore('responses'),meta=tx.objectStore('metadata');store.put(row);meta.put({key:id,owner,at:row.at,size:row.size});const request=meta.index('owner').getAll(owner);request.onsuccess=()=>{let used=0,count=0;for(const item of request.result.sort((a,b)=>b.at-a.at)){used+=item.size||0;count++;if(used>LIMIT||count>MAX_ITEMS||Date.now()-item.at>ttl(item.key)){store.delete(item.key);meta.delete(item.key);}}};tx.oncomplete=tx.onabort=tx.onerror=()=>resolve();});
  }catch{}
 }
 async clear(owner){
  if(!owner)return;this.epochs.set(owner,(this.epochs.get(owner)||0)+1);
  for(const [key,row] of this.memory)if(row.owner===owner)this.memory.delete(key);
  try{const prefix=this.key(owner,'');for(let at=(this.tab?.length||0)-1;at>=0;at--){const key=this.tab.key(at);if(key?.startsWith(prefix))this.tab.removeItem(key);}}catch{}
  try{const db=await this.database();if(db)await new Promise(resolve=>{const tx=db.transaction(['responses','metadata'],'readwrite'),store=tx.objectStore('responses'),meta=tx.objectStore('metadata'),req=store.index('owner').openCursor(owner);req.onsuccess=()=>{const cursor=req.result;if(cursor){store.delete(cursor.primaryKey);meta.delete(cursor.primaryKey);cursor.continue();}};tx.oncomplete=tx.onabort=tx.onerror=()=>resolve();});}catch{}
 }
}
export function mergeCachedResponse(cached,response){
 const result={...(cached||{}),...response};delete result.not_modified;delete result.cache_partial;
 if(response.contact_photo_urls){const urls=new Map(response.contact_photo_urls.map(item=>[item.id,item.photo_url]));result.contacts=(result.contacts||[]).map(contact=>urls.has(contact.id)?{...contact,photo_url:urls.get(contact.id)}:contact);delete result.contact_photo_urls;}
 if(Object.hasOwn(response,'profile_photo_url')){result.profile={...result.profile,photo_url:response.profile_photo_url};delete result.profile_photo_url;}
 return result;
}
export function createCachedTransport({store,currentOwner,send,legacyOwners=()=>[]}){
 const inFlight=new Map(),epochs=new Map();
 const advance=owner=>{epochs.set(owner,(epochs.get(owner)||0)+1);for(const key of inFlight.keys())if(key.startsWith(owner+':'))inFlight.delete(key);};
 return async function request(owner,name,action,payload={}){
  let key='';
  if(name==='mail-api'&&action==='bootstrap')key='bootstrap';
  if(name==='mail-api'&&['list','get','attachment','contact_enrichment','avatar_original'].includes(action))key=action+':'+JSON.stringify(payload);
  if(name==='mail-api'&&action==='avatar_thumbnail')key='avatar:'+JSON.stringify(payload);
  if(name==='manuscripts-api'&&['get','refresh'].includes(action))key='academic';
  const flight=owner+':'+name+':'+action+':'+JSON.stringify(payload);
  if(key&&inFlight.has(flight))return copy(await inFlight.get(flight));
  const mutating=action==='refresh'||!key&&!['get','list','raw','avatar_original','health','resolve_link'].includes(action);if(mutating)advance(owner);
  const task=(async()=>{
   let cached=key?await store.read(owner,key):null,legacy=false;
   if(!cached&&(key.startsWith('avatar:')||name==='mail-api'&&['get','attachment'].includes(action))){for(const old of legacyOwners(owner)){cached=await store.read(old,key);if(cached){legacy=true;break;}}}
   const base={...payload,...(name==='mail-api'&&['bootstrap','contact_enrichment','contact_trash_list'].includes(action)?{compact_avatars:true}:{}),...(action==='avatar_original'?{inline:true}:{})},body={...base};
   if(currentOwner()!==owner)throw Error('账号已切换，请重新操作');
   if(key.startsWith('avatar:')&&cached?.source===payload.source&&cached.content){if(legacy){try{await send('mail-api','avatar_cache_restore',{...payload,content:cached.content});}catch{}if(currentOwner()!==owner)throw Error('账号已切换，请重新操作');await store.write(owner,key,cached);}return cached;}
   if(cached){if(key==='bootstrap'){body.cache_versions=cached.cache_versions;body.cache_assets_until=cached.cache_assets_until;}else{body.cache_version=key==='academic'?cached.version:cached.cache_version;if(action==='contact_enrichment')body.cache_assets_until=cached.cache_assets_until;if(key==='academic')body.cache_identity_version=cached.identity_version;}}
   let epoch=epochs.get(owner)||0,result=await send(name,action,body);
   if(mutating)advance(owner);
   else if(epoch!==(epochs.get(owner)||0)){epoch=epochs.get(owner)||0;result=await send(name,action,base);}
   if(currentOwner()!==owner)throw Error('账号已切换，请重新操作');
   const unchanged=result.not_modified===true;
   if(result.not_modified||result.cache_partial){if(!cached){result=await send(name,action,base);if(result.not_modified||result.cache_partial)throw Error('本机缓存已失效，请重试');}else result=mergeCachedResponse(cached,result);}
   if(currentOwner()!==owner)throw Error('账号已切换，请重新操作');
   if(!mutating&&epoch!==(epochs.get(owner)||0))throw Error('数据已更新，请重试');
   if(result.is_admin)await store.clear(owner);
   if(key&&!result.is_admin&&(!unchanged||legacy)){const document=copy(result);if(key==='academic')for(const field of ['more','busy','error_notice'])delete document[field];await store.write(owner,key,document);}
   if(key!=='academic'&&name==='manuscripts-api'&&Array.isArray(result.manuscripts)&&Number.isSafeInteger(result.version)){const document=copy(result);for(const field of ['more','busy','error_notice'])delete document[field];await store.write(owner,'academic',document);}
   if(currentOwner()!==owner){await store.clear(owner);throw Error('账号已切换，请重新操作');}
   return result;
  })();
  if(key)inFlight.set(flight,task);
  try{return copy(await task);}finally{if(inFlight.get(flight)===task)inFlight.delete(flight);}
 };
}
