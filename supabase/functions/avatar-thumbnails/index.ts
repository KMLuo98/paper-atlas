import {createClient} from 'npm:@supabase/supabase-js@2.117.3';
import {ownedAvatarPath, AVATAR_THUMBNAIL_BATCH} from '../_shared/avatar-files.js';
import {avatarThumbnailLinks} from '../_shared/avatar-thumbnails.js';

const env = (name: string) => Deno.env.get(name) || '';
const service = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), {auth:{persistSession:false, autoRefreshToken:false}});
const allowed = (env('ALLOWED_ORIGINS') || 'https://kmluo98.github.io,http://127.0.0.1:5173,http://localhost:5173').split(',').map(value => value.trim());

Deno.serve(async (request: Request) => {
  const origin = request.headers.get('Origin') || '';
  const headers: Record<string,string> = {
    'Content-Type':'application/json; charset=utf-8',
    'Cache-Control':'no-store',
    'Vary':'Origin',
    'Access-Control-Allow-Headers':'authorization, apikey, content-type, x-client-info',
    'Access-Control-Allow-Methods':'POST, OPTIONS'
  };
  if (origin && allowed.includes(origin)) headers['Access-Control-Allow-Origin'] = origin;
  const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), {headers, status});
  if (origin && !allowed.includes(origin)) return json({error:'此网页来源未获允许'}, 403);
  if (request.method === 'OPTIONS') return new Response(null, {headers, status:204});
  if (request.method !== 'POST') return json({error:'请使用 POST 请求'}, 405);

  const token = request.headers.get('Authorization')?.match(/^Bearer (\S+)$/i)?.[1];
  if (!token) return json({error:'请先登录'}, 401);
  try {
    const {data:{user}, error} = await service.auth.getUser(token);
    if (error || !user) return json({error:'请先登录'}, 401);
    const text = await request.text();
    if (text.length > 4096) return json({error:'请求正文过大'}, 413);
    let body;
    try { body = JSON.parse(text); } catch { return json({error:'请求必须为 JSON'}, 400); }
    if (!Array.isArray(body?.paths) || !body.paths.length || body.paths.length > AVATAR_THUMBNAIL_BATCH ||
      !body.paths.every((path: string) => ownedAvatarPath(user.id, path))) {
      return json({error:'头像路径无效'}, 400);
    }
    const {data:ready, error:limitError} = await service.rpc('consume_rate_limit', {bucket_key:'avatar-thumbnails:'+user.id, maximum:90, window_seconds:60});
    if (limitError) return json({error:'头像服务暂时不可用'}, 503);
    if (!ready) return json({error:'头像请求过于频繁'}, 429);
    const thumbnails = await avatarThumbnailLinks({
      bucket: service.storage.from('avatars'),
      paths: [...new Set<string>(body.paths)],
      availableBytes: async () => {
        const {data, error} = await service.rpc('account_storage_stats', {target_ids:[user.id]});
        const stats = data?.[0];
        return error || !stats ? 0 : Math.max(0, Number(stats.quota_bytes) - Number(stats.used_bytes));
      },
      encode: async (bytes: Uint8Array) => (await import('./codec.ts')).encodeAvatarThumbnail(bytes)
    });
    return json({thumbnails});
  } catch {
    return json({error:'头像缩略图暂时无法读取'}, 503);
  }
});
