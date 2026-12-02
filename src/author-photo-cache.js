import {avatarThumbnailPath, ownedAvatarPath, AVATAR_FILE_MAX_BYTES, AVATAR_THUMBNAIL_BATCH, AVATAR_THUMBNAIL_MAX_BYTES} from '../supabase/functions/_shared/avatar-files.js';

const owners = new Map();
const restores = new Map();
const MAX_BYTES = 64 * 1024 * 1024;
const MAX_ITEMS = 2000;
const IMAGE_TYPES = new Set(['image/jpeg','image/png','image/webp']);
const storeName = owner => 'paper-atlas-avatars-v1:' + owner;
const keyFor = (path, variant) => variant + ':' + path;
const storedURL = key => new URL('/__paper_atlas_avatars__/' + encodeURIComponent(key), globalThis.location?.origin || 'https://paper-atlas.local').href;

function ownerCache(owner) {
  if (!owners.has(owner)) owners.set(owner, {entries:new Map(), pending:new Map(), bytes:0});
  return owners.get(owner);
}

function remember(cache, key, blob) {
  const previous = cache.entries.get(key);
  if (previous) return previous.url;
  const url = URL.createObjectURL(blob);
  cache.entries.set(key, {url, bytes:blob.size});
  cache.bytes += blob.size;
  while (cache.entries.size > MAX_ITEMS || cache.bytes > MAX_BYTES) {
    const oldest = cache.entries.keys().next().value;
    const row = cache.entries.get(oldest);
    URL.revokeObjectURL(row.url);
    cache.bytes -= row.bytes;
    cache.entries.delete(oldest);
  }
  return url;
}

async function openStore(storage, owner) {
  try {return await storage?.open(storeName(owner));} catch {return null;}
}

async function cacheBlob(store, key, blob) {
  try {await store?.put(storedURL(key), new Response(blob, {headers:{'Content-Type':blob.type}}));} catch {}
}

function validImage(blob, variant) {
  const max = variant === 'thumbnail' ? AVATAR_THUMBNAIL_MAX_BYTES : AVATAR_FILE_MAX_BYTES;
  return blob?.size > 0 && blob.size <= max && IMAGE_TYPES.has(blob.type);
}

async function localBlob(store, key, variant) {
  try {
    const response = await store?.match(storedURL(key));
    const blob = await response?.blob();
    return validImage(blob, variant) ? blob : undefined;
  } catch {return undefined;}
}

async function avatarLinks(db, paths, variant) {
  if (variant === 'thumbnail') {
    const {data, error} = await db.functions.invoke('avatar-thumbnails', {body:{paths}, signal:AbortSignal.timeout(25000)});
    if (error) throw error;
    return data?.thumbnails || [];
  }
  const {data, error} = await db.storage.from('avatars').createSignedUrls(paths, 3600);
  if (error) throw error;
  return (data || []).filter(row => !row.error && row.signedUrl).map(row => ({path:row.path, url:row.signedUrl}));
}

export function cacheUploadedAuthorPhoto(owner, path, blob) {
  if (!ownedAvatarPath(owner, path) || !validImage(blob, 'original')) return;
  const cache = ownerCache(owner), key = keyFor(path, 'original');
  remember(cache, key, blob);
  openStore(globalThis.caches, owner).then(store => {
    if (owners.get(owner) === cache) return cacheBlob(store, key, blob);
  });
}

export function clearAuthorPhotoCache(owner, {forget=false, storage=globalThis.caches}={}) {
  const cache = owners.get(owner);
  owners.delete(owner);
  restores.delete(owner);
  if (cache) for (const row of cache.entries.values()) URL.revokeObjectURL(row.url);
  if (owner && forget) return storage?.delete(storeName(owner)).catch(() => {});
}

export function restoreCachedAvatars(db, owner, paths, {storage=globalThis.caches, preferences=globalThis.localStorage, active=()=>true}={}) {
  if (restores.has(owner)) return restores.get(owner);
  const cache = ownerCache(owner);
  const current = () => owners.get(owner) === cache && active();
  const onceKey = 'paper-atlas-restore-avatar-cache-v1:' + owner;
  const wanted = [...new Set(paths.filter(path => ownedAvatarPath(owner, path)))];
  const restore = (async () => {
    if (!wanted.length || !current()) return;
    try {if (preferences?.getItem(onceKey) === 'done') return;} catch {}
    if (!await storage?.has?.(storeName(owner))) return;
    const store = await openStore(storage, owner);
    if (!store || !current()) return;
    const bucket = db.storage.from('avatars');
    let failed = false;
    async function copy(path, variant) {
      const blob = await localBlob(store, keyFor(path, variant), variant);
      if (!blob || !current()) return;
      const target = variant === 'thumbnail' ? avatarThumbnailPath(path) : path;
      const {error} = await bucket.upload(target, blob, {upsert:false, contentType:blob.type, cacheControl:'3600'});
      if (error && Number(error.statusCode ?? error.status) !== 409) failed = true;
    }
    for (let start = 0; start < wanted.length && current(); start += 4) {
      const batch = wanted.slice(start, start + 4);
      const results = await Promise.allSettled(batch.flatMap(path => [copy(path, 'original'), copy(path, 'thumbnail')]));
      if (results.some(result => result.status === 'rejected')) failed = true;
    }
    if (!failed && current()) {
      try {preferences?.setItem(onceKey, 'done');} catch {}
    }
  })();
  restores.set(owner, restore);
  return restore;
}

export async function cachedAuthorPhotos(db, owner, paths, {variant='thumbnail', fetcher=fetch, storage=globalThis.caches}={}) {
  if (!db || !owner || !['thumbnail','original'].includes(variant)) return new Map();
  const cache = ownerCache(owner);
  const wanted = [...new Set(paths.filter(path => ownedAvatarPath(owner, path)))];
  const active = () => owners.get(owner) === cache;
  const missing = wanted.filter(path => {
    const key = keyFor(path, variant);
    return !cache.entries.has(key) && !cache.pending.has(key);
  });

  async function loadBatch(batch) {
    if (!active()) return;
    const store = await openStore(storage, owner);
    const local = await Promise.all(batch.map(path => localBlob(store, keyFor(path, variant), variant)));
    if (!active()) return;
    const remote = [];
    batch.forEach((path, index) => {
      const blob = local[index];
      if (blob) remember(cache, keyFor(path, variant), blob);
      else if (!cache.entries.has(keyFor(path, variant))) remote.push(path);
    });
    if (!remote.length) return;
    const links = await avatarLinks(db, remote, variant);
    await Promise.allSettled(links.filter(row => remote.includes(row.path) && row.url).map(async row => {
      if (!active()) return;
      const response = await fetcher(row.url, {signal:AbortSignal.timeout(15000)});
      if (!response.ok) return;
      const blob = await response.blob();
      if (!active() || !validImage(blob, variant)) return;
      const key = keyFor(row.path, variant);
      remember(cache, key, blob);
      await cacheBlob(store, key, blob);
    }));
  }

  for (let start = 0; start < missing.length; start += AVATAR_THUMBNAIL_BATCH) {
    const batch = missing.slice(start, start + AVATAR_THUMBNAIL_BATCH);
    const locks = globalThis.navigator?.locks;
    const load = () => loadBatch(batch);
    const work = (storage && locks ? locks.request(storeName(owner) + ':' + variant, load) : load()).catch(() => {});
    for (const path of batch) {
      const key = keyFor(path, variant);
      cache.pending.set(key, work);
      work.then(() => {if (cache.pending.get(key) === work) cache.pending.delete(key);});
    }
  }
  const result = new Map();
  await Promise.all(wanted.map(async path => {
    const key = keyFor(path, variant);
    await cache.pending.get(key);
    const entry = cache.entries.get(key);
    if (!active() || !entry) return;
    cache.entries.delete(key);
    cache.entries.set(key, entry);
    result.set(path, entry.url);
  }));
  return result;
}
