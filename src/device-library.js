import {libraryRevision, syncLibrary} from './library-sync.js';
import {isMissingPaperObject} from '../supabase/functions/_shared/paper-archive.js';

export function libraryFiles(papers, {includeTrash = false} = {}) {
  const files = new Map();
  for (const paper of papers) {
    if (!includeTrash && paper.deleted_at) continue;
    if (paper.file_path) files.set(paper.file_path, Number(paper.file_size) || 0);
    for (const file of paper.supplementary_files || []) {
      if (file.path) files.set(file.path, Number(file.size) || 0);
    }
  }
  return files;
}

export function createDeviceLibrary({db, project, owner, archiveProject, archiveDownload, storage = globalThis.caches, preferences = globalThis.localStorage,
  origin = globalThis.location?.origin || 'https://paper-atlas.local', locks = globalThis.navigator?.locks, fetcher = fetch}) {
  const cacheName = url => `paper-atlas-device-v1:${url}:${owner}`;
  const name = cacheName(project);
  const archiveName = archiveProject && archiveProject !== project ? cacheName(archiveProject) : null;
  const base = new URL('/__paper_atlas_device__/', origin);
  const metadata = new URL('metadata', base).href;
  const fileURL = path => new URL('file/' + encodeURIComponent(path), base).href;
  const annotationURL = path => new URL('annotation/' + encodeURIComponent(path), base).href;
  const validPath = path => typeof path === 'string' && path.startsWith(owner + '/') &&
    path.split('/').every(part => part && part !== '.' && part !== '..');
  const inFlight = new Map();
  const unplug = new AbortController();
  let storeTask, archiveTask, syncTask, snapshot, closed = false;
  const store = () => storeTask ??= (storage?.open(name) ?? Promise.resolve(null)).catch(() => null);
  const archiveStore = () => archiveTask ??= (async () => {
    if (!archiveName || !await storage?.has?.(archiveName)) return null;
    return storage.open(archiveName);
  })().catch(() => null);
  const withLock = (key, task) => locks?.request(name + ':' + key, task) ?? task();

  async function read(url) {
    try {return await (await store())?.match(url);} catch {return undefined;}
  }
  async function write(url, body, type) {
    if (closed) return false;
    try {
      const cache = await store();
      if (!cache || closed) return false;
      await cache.put(url, new Response(body, {headers: {'Content-Type': type}}));
      return true;
    } catch {return false;}
  }
  async function readJSON(url) {
    try {return await (await read(url))?.json();} catch {return undefined;}
  }
  async function readSnapshot() {
    const saved = await readJSON(metadata);
    if (!saved || !Array.isArray(saved.papers) || !Array.isArray(saved.authors)) return snapshot;
    if (saved.revision !== null && !libraryRevision(saved.revision)) return snapshot;
    if (!snapshot || (saved.revision !== null && (snapshot.revision === null || BigInt(saved.revision) > BigInt(snapshot.revision)))) {
      snapshot = saved;
    }
    return snapshot;
  }
  async function prune(rows) {
    const valid = new Set([...libraryFiles(rows, {includeTrash:true}).keys()].flatMap(path => [fileURL(path), annotationURL(path)]));
    try {
      const cache = await store();
      if (!cache || closed) return;
      const keys = await cache.keys();
      await Promise.all(keys.filter(key => key.url !== metadata && !valid.has(key.url)).map(key => cache.delete(key)));
    } catch { /* Cache maintenance must never interrupt syncing. */ }
  }
  function sync() {
    if (closed) return Promise.resolve(undefined);
    if (!syncTask) {
      syncTask = withLock('metadata', async () => {
        if (closed) return undefined;
        const previous = await readSnapshot();
        const fresh = await syncLibrary(db, owner, previous);
        if (closed) return undefined;
        if (fresh !== previous) {
          snapshot = fresh;
          await write(metadata, JSON.stringify(fresh), 'application/json');
          if (previous && fresh.papers !== previous.papers) await prune(fresh.papers);
        }
        return fresh;
      }).finally(() => {syncTask = undefined;});
    }
    return syncTask;
  }

  async function saveFile(path, blob) {
    if (!validPath(path) || !blob?.size) return false;
    return write(fileURL(path), blob, blob.type || 'application/octet-stream');
  }

  async function cloudFileResponse(path) {
    const {data,error} = await db.storage.from('papers').createSignedUrl(path, 600);
    const direct = error ? null : await fetcher(data.signedUrl, {signal:unplug.signal});
    if (!archiveDownload || (error ? !isMissingPaperObject(error) : direct.status !== 404)) {
      if (error) throw error;
      return direct;
    }
    const paper = (snapshot || await readSnapshot())?.papers.find(p => p.file_path === path && !p.deleted_at);
    if (!paper) {
      if (error) throw error;
      return direct;
    }
    await direct?.body?.cancel();
    if (closed) throw new Error('Library session ended');
    const {url} = await archiveDownload(paper.id);
    return fetcher(url, {signal:unplug.signal});
  }
  async function fetchFile(path) {
    if (closed || !validPath(path)) throw new Error('Invalid library file');
    if (!inFlight.has(path)) {
      const task = withLock('file:' + path, async () => {
        if (closed) throw new Error('Library session ended');
        const url = fileURL(path);
        const cached = await read(url) || await (await archiveStore())?.match(url).catch(() => undefined);
        if (closed) throw new Error('Library session ended');
        if (cached) return {blob: await cached.blob(), saved: true};
        const response = await cloudFileResponse(path);
        if (!response.ok) throw Object.assign(new Error(`无法读取文件 / Unable to load file (${response.status})`), {status: response.status});
        const blob = await response.blob();
        if (!blob.size) throw new Error('文件为空 / Empty library file');
        return {blob, saved: await saveFile(path, blob)};
      }).finally(() => inFlight.delete(path));
      inFlight.set(path, task);
    }
    return inFlight.get(path);
  }
  async function cachedFilePaths(files) {
    try {
      const caches = await Promise.all([store(), archiveStore()]);
      const entries = await Promise.all(caches.filter(Boolean).map(cache => cache.keys()));
      const keys = new Set(entries.flat().map(key => key.url));
      return new Set([...files.keys()].filter(path => keys.has(fileURL(path))));
    } catch {return new Set();}
  }

  return {
    readSnapshot, sync, saveFile, cachedFilePaths,
    async file(path) {return (await fetchFile(path)).blob;},
    async saveForOffline(path) {
      const {saved} = await fetchFile(path);
      if (!saved) throw new Error('浏览器无法继续保存离线文件 / Browser could not store more offline files');
    },
    readAnnotation: path => validPath(path) ? readJSON(annotationURL(path)) : undefined,
    saveAnnotation: (path, value) => validPath(path) && write(annotationURL(path), JSON.stringify(value), 'application/json'),
    keepsAllFiles() {try {return preferences?.getItem(name + ':keep-all') === 'yes';} catch {return false;}},
    keepAllFiles(value) {try {preferences?.setItem(name + ':keep-all', value ? 'yes' : 'no');} catch {}},
    async clear() {
      closed = true;
      unplug.abort();
      const cache = await store();
      // Wait for in-progress puts/reads to settle before removing the account cache.
      await Promise.allSettled([syncTask, ...inFlight.values()]);
      if (cache) await storage.delete(name).catch(() => {});
    }
  };
}
