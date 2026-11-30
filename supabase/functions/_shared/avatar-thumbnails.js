import {avatarThumbnailPath, AVATAR_FILE_MAX_BYTES, AVATAR_THUMBNAIL_MAX_BYTES} from './avatar-files.js';

export async function avatarThumbnailLinks({bucket, paths, availableBytes, encode}) {
  const thumbnails = new Map(paths.map(path => [avatarThumbnailPath(path), path]));
  const signed = await bucket.createSignedUrls([...thumbnails.keys()], 3600);
  if (signed.error) throw signed.error;
  const ready = new Map((signed.data || []).filter(row => row.signedUrl && !row.error).map(row => [row.path, row.signedUrl]));
  const links = [];
  let remaining;
  for (const [derivative, path] of thumbnails) {
    const url = ready.get(derivative);
    if (url) {
      links.push({path, url});
      continue;
    }
    try {
      const {data: original, error} = await bucket.download(path);
      if (error || !original?.size || original.size > AVATAR_FILE_MAX_BYTES) continue;
      const thumbnail = await encode(new Uint8Array(await original.arrayBuffer()));
      if (!thumbnail?.byteLength || thumbnail.byteLength > AVATAR_THUMBNAIL_MAX_BYTES) continue;
      remaining ??= await availableBytes().catch(() => 0);
      if (remaining >= thumbnail.byteLength) {
        const saved = await bucket.upload(derivative, thumbnail, {contentType:'image/jpeg', cacheControl:'3600', upsert:false});
        if (!saved.error) remaining -= thumbnail.byteLength;
      }
      // Returning a new thumbnail directly also covers accounts at their storage limit.
      links.push({path, url:'data:image/jpeg;base64,' + btoa(String.fromCharCode(...thumbnail))});
    } catch {
      // An unreadable image does not block other avatars on the page.
    }
  }
  return links;
}
