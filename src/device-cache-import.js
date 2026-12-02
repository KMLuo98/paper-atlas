const manifestName = 'paper-atlas-cache.json';
const paperID = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const sha256 = /^[a-f0-9]{64}$/;

async function readManifest(file) {
  if (!file || file.size > 2_000_000) throw new Error('missing-manifest');
  let manifest;
  try {manifest = JSON.parse(await file.text());} catch {throw new Error('invalid-manifest');}
  if (manifest?.format !== 'paper-atlas-pdf-cache' || manifest.version !== 1 || !Array.isArray(manifest.files)) {
    throw new Error('invalid-manifest');
  }
  return manifest;
}

export async function importLocalPaperCache(files, {device, papers, owner, project, active = () => true, onProgress = () => {}}) {
  const byName = new Map();
  for (const file of files) {
    const path = file.webkitRelativePath || file.name;
    if (path.split('/').length > 2) continue;
    byName.set(file.name, byName.has(file.name) ? null : file);
  }
  const manifest = await readManifest(byName.get(manifestName));
  if (manifest.owner !== owner || manifest.project !== project.replace(/\/+$/, '')) throw new Error('wrong-library');

  const records = new Map(papers.filter(paper => !paper.deleted_at).map(paper => [paper.id, paper]));
  const tasks = new Map();
  const stats = {total:manifest.files.length, processed:0, saved:0, cached:0, skipped:0, failed:0};
  for (const entry of manifest.files) {
    const paper = records.get(entry?.id);
    const file = byName.get(entry?.id + '.pdf');
    if (!paperID.test(entry?.id || '') || !sha256.test(entry?.sha256 || '') || !paper?.file_path ||
        !Number.isSafeInteger(entry.size) || entry.size < 1 || Number(paper.file_size) !== entry.size ||
        file?.size !== entry.size || tasks.has(paper.file_path)) {
      stats.skipped++;
      continue;
    }
    tasks.set(paper.file_path, {file, entry});
  }

  const cached = await device.cachedFilePaths(new Map([...tasks].map(([path, {entry}]) => [path, entry.size])));
  stats.processed = stats.skipped;
  onProgress({...stats});
  for (const [path, {file, entry}] of tasks) {
    if (!active()) break;
    if (cached.has(path)) {
      stats.cached++;
    } else {
      try {
        const bytes = await file.arrayBuffer();
        const hash = await crypto.subtle.digest('SHA-256', bytes);
        const checksum = Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
        if (!active()) break;
        if (bytes.byteLength !== entry.size || checksum !== entry.sha256) stats.skipped++;
        else if (await device.saveFile(path, new Blob([bytes], {type:'application/pdf'}))) stats.saved++;
        else stats.failed++;
      } catch {stats.failed++;}
    }
    stats.processed++;
    onProgress({...stats});
  }
  return stats;
}
