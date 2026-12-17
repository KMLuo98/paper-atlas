export const libraryProjectURL = 'https://cyslrsdcnbgatjrxgppz.supabase.co';
export const paperArchiveURL = 'https://fubuikclgsgcxviymshr.supabase.co';
export const archiveReferenceAction = 'archive_file_reference';

export function isMissingPaperObject(error) {
  return [error?.status, error?.statusCode].some(status => String(status) === '404') ||
    /^object not found\.?$/i.test(error?.message?.trim() || '');
}

export function isOwnedPaperPath(path, owner) {
  return typeof owner === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(owner) &&
    typeof path === 'string' && path.startsWith(owner + '/') &&
    path.split('/').every(segment => segment && segment !== '.' && segment !== '..' && !segment.includes('\\'));
}

export function isArchiveSignedURL(value) {
  if (typeof value !== 'string') return false;
  try {
    const url = new URL(value);
    return url.origin === paperArchiveURL && url.pathname.startsWith('/storage/v1/object/sign/papers/');
  } catch {
    return false;
  }
}

export function createArchiveDownload({service, request = fetch}) {
  const headers = {'Content-Type': 'application/json', 'Cache-Control': 'no-store'};
  const json = (data, status, extra = {}) => new Response(JSON.stringify(data), {status, headers:{...headers, ...extra}});
  return async function archiveDownload(req) {
    if (req.method !== 'POST') return json({error:'请使用 POST 请求'},405);
    const authorization = req.headers.get('Authorization') || '';
    if (!/^Bearer \S+$/i.test(authorization)) return json({error:'请先登录'},401);
    let body;
    try { body = await req.json(); } catch { return json({error:'无效请求'},400); }
    const paperId = body?.paper_id;
    if (typeof paperId !== 'string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(paperId)) {
      return json({error:'无效文献 ID'},400);
    }
    try {
      // The current library must authorize this exact paper before the archive signs an object.
      const auth = await request(libraryProjectURL + '/functions/v1/library-api', {
        method:'POST', redirect:'error', signal:AbortSignal.timeout(10_000),
        headers:{Authorization:authorization, 'Content-Type':'application/json'},
        body:JSON.stringify({action:archiveReferenceAction,paper_id:paperId})
      });
      if (!auth.ok) {
        await auth.body?.cancel();
        if ([401,403,404].includes(auth.status)) return json({error:'文献不存在或无权访问'},auth.status);
        if (auth.status === 429) return json({error:'请求过于频繁，请稍后重试'},429,{'Retry-After':auth.headers.get('Retry-After')||'61'});
        return json({error:'暂时无法验证文献访问权限，请稍后重试'},503);
      }
      const reference = await auth.json();
      if (reference.paper_id !== paperId || !isOwnedPaperPath(reference.path,reference.owner_id)) {
        return json({error:'文献不存在或无权访问'},404);
      }
      const {data:stored,error:lookupError} = await service.from('papers').select('file_path')
        .eq('id',paperId).eq('user_id',reference.owner_id).eq('file_path',reference.path).maybeSingle();
      if (lookupError) return json({error:'暂时无法读取归档，请稍后重试'},503);
      if (!stored) return json({error:'归档中未找到对应的 PDF'},404);
      const {data,error} = await service.storage.from('papers').createSignedUrl(stored.file_path,300,{download:reference.filename});
      if (error) return isMissingPaperObject(error)
        ? json({error:'归档中未找到对应的 PDF'},404)
        : json({error:'暂时无法读取归档，请稍后重试'},503);
      return json({url:data.signedUrl,expires_in:300,filename:reference.filename},200);
    } catch {
      return json({error:'暂时无法读取归档，请稍后重试'},503);
    }
  };
}
