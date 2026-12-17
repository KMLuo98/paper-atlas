import { createClient } from '@supabase/supabase-js';
import { archiveProjectURL, projectConfig } from './project-config.js';
import {databaseJSON} from '../supabase/functions/_shared/text.js';
import {normalizePaperJournal} from './core.js';
import {createAuthSessionStorage,invokeWithSessionRetry,apiFailure} from './auth-request.js';
import {normalizeDOI} from '../supabase/functions/_shared/publication.js';
import {createDeviceLibrary} from './device-library.js';
import {PAPER_LIST_COLUMNS} from './library-sync.js';
const saved = (() => {
  try {
    const config = JSON.parse(localStorage.getItem('pa-cloud') || '{}');
    const url = typeof config?.url === 'string' ? config.url.replace(/\/+$/, '') : '';
    return url && url !== archiveProjectURL ? config : {};
  } catch { return {}; }
})();
export const cloudConfig={url:import.meta.env.VITE_SUPABASE_URL||saved.url||projectConfig.url,key:import.meta.env.VITE_SUPABASE_ANON_KEY||saved.key||projectConfig.key};
export const configured=Boolean(cloudConfig.url&&cloudConfig.key);
export const usesHostedProject = cloudConfig.url.replace(/\/+$/, '') === projectConfig.url;
const sessionKey=configured?'sb-'+new URL(cloudConfig.url).hostname.split('.')[0]+'-auth-token':'';
const sessionStore=configured?createAuthSessionStorage(localStorage,sessionStorage,sessionKey):null;
export const db=configured?createClient(cloudConfig.url,cloudConfig.key,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true,storageKey:sessionKey,storage:sessionStore}}):null;
export const rememberSession=value=>sessionStore?.remember(value);
export function savedSessionUser() {
  try {
    const session = JSON.parse(sessionStore?.getItem(sessionKey) || 'null');
    return session?.access_token && session?.refresh_token && session?.user?.id ? session.user : null;
  } catch {return null;}
}
const deviceLibraries = new Map();
export function deviceLibrary(owner) {
  if (!owner || !db) return null;
  if (!deviceLibraries.has(owner)) deviceLibraries.set(owner, createDeviceLibrary({
    db, project:cloudConfig.url, owner,
    archiveProject:usesHostedProject ? archiveProjectURL : undefined,
    archiveDownload:usesHostedProject ? paperId => api('download',{paper_id:paperId}) : undefined
  }));
  return deviceLibraries.get(owner);
}
export function forgetDeviceLibrary(owner) {
  if (!owner || !db) return;
  const device = deviceLibrary(owner);
  deviceLibraries.delete(owner);
  return device.clear();
}
export function libraryChanged() {
  globalThis.document?.dispatchEvent(new Event('pa-library-write'));
}
export async function api(action,payload={}) {
  if(!db)throw new Error('请先在云端设置中连接 Supabase 项目');
  const {data,error}=await invokeWithSessionRetry(db,{body:{action,...payload}});
  if(error)throw await apiFailure(error);
  if(data?.error)throw new Error(data.error);
  if (data?.paper?.id || (action === 'refresh_publications' && data?.papers?.length) ||
      (action.startsWith('author_') && data?.profile?.id)) libraryChanged();
  return data;
}
export async function updatePaper(id,patch){if('doi' in patch)patch={...patch,doi:normalizeDOI(patch.doi),publication_lookup_at:null};const {data,error}=await db.from('papers').update(databaseJSON(('journal' in patch||'journal_abbr' in patch)?normalizePaperJournal(patch):patch)).eq('id',id).select(PAPER_LIST_COLUMNS).single();if(error)throw error;libraryChanged();if('doi' in patch&&patch.doi&&!data.published_at){try{const result=await api('refresh_publication',{paper_id:id});if(result.paper)return result.paper;}catch{/* The DOI remains saved even during a metadata outage. */}}return data;}
export async function ensureStorageSpace(bytes){const usage=await api('storage_status');if(!Number.isSafeInteger(bytes)||bytes<0)throw Error('文件大小无效');if(usage.quota_bytes===0||Number(usage.used_bytes)+bytes>Number(usage.quota_bytes))throw Error('配额不足，请联系管理员');return usage;}
