import {ResponseCache,createCachedTransport} from './response-cache.js';
import {clearStartup} from './startup-cache.js';
import {selectMailBackend} from './project-routing.js';
import {createClient} from '@supabase/supabase-js';
import {apiFailure} from '../../src/auth-request.js';
const projectConfig=await selectMailBackend();
const storage={getItem:k=>(localStorage.getItem('ma-remember')==='false'?sessionStorage:localStorage).getItem(k),setItem:(k,v)=>{const remember=localStorage.getItem('ma-remember')!=='false';(remember?localStorage:sessionStorage).setItem(k,v);(remember?sessionStorage:localStorage).removeItem(k);},removeItem:k=>{localStorage.removeItem(k);sessionStorage.removeItem(k);}};
export const db=createClient(projectConfig.url,projectConfig.key,{auth:{storageKey:projectConfig.id==='primary'?'mail-atlas-session':'mail-atlas-session:'+projectConfig.ref,storage,persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});
async function sendRequest(name,action,payload={}){
  const {data:{session}}=await db.auth.getSession();
  const call=token=>fetch(projectConfig.url+'/functions/v1/'+name,{
    method:'POST',headers:{apikey:projectConfig.key,Authorization:'Bearer '+(token||projectConfig.key),'Content-Type':'application/json'},
    body:JSON.stringify({action,...payload}),signal:AbortSignal.timeout(115000)
  });
  let response=await call(session?.access_token);
  if(response.status===401&&session?.refresh_token){
    const {data,error}=await db.auth.refreshSession();
    if(!error&&data.session)response=await call(data.session.access_token);
  }
  if(!response.ok)throw await apiFailure({message:'云端请求失败（'+response.status+'）',context:response});
  const data=await response.json();
  if(data.error)throw Error(data.error);
  return data;
}
const responseCache=new ResponseCache({persistent:()=>localStorage.getItem('ma-remember')!=='false'});let responseOwner=null;
const cacheOwner=id=>id&&projectConfig.ref+':'+id;
db.auth.onAuthStateChange((event,session)=>{const previous=responseOwner;responseOwner=session?.user?.id||null;if(event==='SIGNED_OUT'&&previous){responseCache.clear(cacheOwner(previous));responseCache.clear(previous);clearStartup(previous);try{sessionStorage.removeItem('mail-list-v3-'+previous);sessionStorage.removeItem('mail-startup-v1:'+previous);}catch{}}});
const cachedRequest=createCachedTransport({store:responseCache,currentOwner:()=>cacheOwner(responseOwner),send:sendRequest});
export async function invoke(name,action,payload={}){const {data:{session}}=await db.auth.getSession();const owner=session?.user?.id;if(!owner)return sendRequest(name,action,payload);responseOwner=owner;return cachedRequest(cacheOwner(owner),name,action,payload);}
export const api=(action,payload)=>action.startsWith('manuscripts_')?invoke('manuscripts-api',action.slice(12),payload):action.startsWith('scheduled_')?invoke('scheduled-mail',action.slice(10),payload):invoke('mail-api',action,payload);
export async function login(identifier,password,remember){await db.auth.signOut({scope:'local'});localStorage.setItem('ma-remember',String(remember));if(identifier.includes('@')){const {error}=await db.auth.signInWithPassword({email:identifier,password});if(error)throw error;}else{const data=await invoke('mail-api','login',{username:identifier,password});const {error}=await db.auth.setSession(data.session);if(error)throw error;}}
export async function register(username,email,password,remember){localStorage.setItem('ma-remember',String(remember));const data=await invoke('mail-api','register',{username,email,password});if(data.session){const {error}=await db.auth.setSession(data.session);if(error)throw error;}else await login(username,password,remember);}
