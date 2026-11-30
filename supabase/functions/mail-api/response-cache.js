export const BOOTSTRAP_SECTIONS=['profile','accounts','contacts','categories','settings','drafts','counts'];
export function bootstrapPlan(versions,known,assetsUntil,now=Date.now()){
 return {sections:BOOTSTRAP_SECTIONS.filter(key=>!known||known[key]!==versions[key]),assetsDue:!Number.isFinite(assetsUntil)||assetsUntil<now+60000||assetsUntil>now+3600000};
}
async function contactPhotoURLs({service,user,checked,signContacts}){
 const rows=await checked(service.from('mail_contacts').select('id,photo_path').eq('user_id',user).is('deleted_at',null).neq('photo_path','').limit(5000));
 return (await signContacts(rows)).map(c=>({id:c.id,photo_url:c.photo_url}));
}
export async function contactCacheResponse(options){
 const {service,user,b,checked,loadContacts,signContacts}=options,versions=await checked(service.rpc('mail_cache_versions',{p_user:user}));
 const same=b.cache_version===versions.contacts,assetsDue=!b.compact_avatars&&bootstrapPlan(versions,versions,b.cache_assets_until).assetsDue;
 if(same&&!assetsDue)return {not_modified:true,cache_version:versions.contacts};
 if(same)return {cache_partial:true,cache_version:versions.contacts,cache_assets_until:Date.now()+45*60000,contact_photo_urls:await contactPhotoURLs(options)};
 return {cache_version:versions.contacts,cache_assets_until:Date.now()+45*60000,contacts:await signContacts(await loadContacts(user))};
}
export async function bootstrapResponse({service,user,b,checked,settings,queueEnrichment,loadContacts,signContacts}){
 const cfg=!b.cache_versions?await settings(user):null;
 const versions=await checked(service.rpc('mail_cache_versions',{p_user:user}));
 const plan=bootstrapPlan(versions,b.cache_versions,b.cache_assets_until),sections=plan.sections,assetsDue=!b.compact_avatars&&plan.assetsDue,need=new Set(sections);
 const result={is_admin:false,cache_versions:versions,cache_assets_until:assetsDue?Date.now()+45*60000:b.cache_assets_until};
 if(!sections.length&&!assetsDue)return {...result,not_modified:true};
 if(need.has('contacts'))queueEnrichment(user);
 const profile=async()=>{const p=await checked(service.from('profiles').select('id,username,email,display_name,avatar_path').eq('id',user).single());if(!b.compact_avatars&&p.avatar_path?.startsWith(user+'/')){const signed=await service.storage.from('avatars').createSignedUrl(p.avatar_path,3600);p.photo_url=signed.data?.signedUrl||'';}return p;};
 const loaders={
  profile,
  accounts:()=>checked(service.from('mail_accounts').select('id,email,label,color,provider,config,enabled,last_sync,sync_error,sync_state').eq('user_id',user).order('created_at')),
  categories:()=>checked(service.from('mail_categories').select('*').eq('user_id',user).order('sort_order').order('created_at').order('id')),
  contacts:async()=>signContacts(await loadContacts(user)),
  drafts:()=>checked(service.from('mail_drafts').select('*').eq('user_id',user).order('updated_at',{ascending:false}).limit(100)),
  settings:()=>cfg||settings(user),
  counts:()=>checked(service.rpc('mail_stats',{p_user:user}))
 };
 await Promise.all(sections.map(async key=>{result[key]=await loaders[key]();}));
 if(assetsDue){
  if(!need.has('contacts'))result.contact_photo_urls=await contactPhotoURLs({service,user,checked,signContacts});
  if(!need.has('profile'))result.profile_photo_url=(await profile()).photo_url||'';
 }
 return {...result,...(b.cache_versions?{cache_partial:true}:{})};
}
export function conditionalAcademic(result,version){
 if(Number.isSafeInteger(version)&&result.version===version)return {not_modified:true,version:result.version,...Object.fromEntries(['more','busy','error_notice'].filter(key=>Object.hasOwn(result,key)).map(key=>[key,result[key]]))};
 return result;
}
