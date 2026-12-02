import {importLocalPaperCache} from './device-cache-import.js';
import {libraryFiles} from './device-library.js';
import {getLanguage} from './i18n.js';

const local = (zh, en) => getLanguage() === 'en' ? en : zh;
const displayMB = bytes => (bytes / 1_000_000).toFixed(1) + ' MB';

export function createDeviceFilesPanel({owner, project, papers, authors, profile, deviceFor, thumbnails}) {
  let job, feedback, repaint, importJob, importFeedback, paintImport;

  function update(id, message) {
    if (owner() !== id) return;
    feedback = {id, message};
    repaint?.();
  }

  async function sync() {
    const id = owner(), device = deviceFor(id);
    if (!device?.keepsAllFiles() || globalThis.navigator?.onLine === false || job?.id === id) return;
    const current = {id, stopped: false};
    job = current;
    const active = () => !current.stopped && owner() === id && device.keepsAllFiles();
    try {
      const files = libraryFiles(papers());
      const cached = await device.cachedFilePaths(files);
      let done = cached.size;
      for (const path of files.keys()) {
        if (!active()) return;
        if (cached.has(path)) continue;
        update(id, local(`正在缓存文件 ${done}/${files.size}`, `Saving files ${done}/${files.size}`));
        await device.saveForOffline(path);
        done++;
      }
      if (!active()) return;
      const paths = [...new Set([...authors().map(author => author.photo_path), profile()?.avatar_path].filter(Boolean))];
      if (paths.length) await thumbnails(id, paths);
      if (active()) update(id, local(`已缓存 ${done} 个论文文件`, `${done} paper files saved on this device`));
    } catch (error) {
      if (active()) update(id, local(`缓存已暂停。${error.message || error}`, `Caching paused. ${error.message || error}`));
    } finally {
      if (job === current) job = null;
    }
  }

  function updateImport(id, message) {
    if (owner() !== id) return;
    importFeedback = {id, message};
    paintImport?.();
  }

  async function importFolder(files, id, device) {
    if (!files.length || importJob?.id === id) return;
    const current = {id};
    importJob = current;
    const active = () => owner() === id && importJob === current;
    updateImport(id, local('正在核对本地 PDF…', 'Checking local PDFs…'));
    try {
      try {await navigator.storage?.persist?.();} catch {}
      const stats = await importLocalPaperCache(files, {
        device, papers:papers(), owner:id, project, active,
        onProgress({processed, total}) {
          if (processed % 5 === 0 || processed === total) {
            updateImport(id, local('正在导入本地 PDF '+processed+'/'+total, 'Importing local PDFs '+processed+'/'+total));
          }
        }
      });
      if (!active()) return;
      updateImport(id, local(
        '新增缓存 '+stats.saved+' 篇 · 已缓存 '+stats.cached+' 篇 · 跳过 '+stats.skipped+' 篇 · 保存失败 '+stats.failed+' 篇',
        stats.saved+' saved · '+stats.cached+' already cached · '+stats.skipped+' skipped · '+stats.failed+' could not be saved'
      ));
      repaint?.();
    } catch (error) {
      if (!active()) return;
      const message = error.message === 'wrong-library'
        ? local('这个缓存文件夹属于另一文献库。', 'This cache folder belongs to a different library.')
        : local('请选择准备好的 Paper Atlas 缓存导入文件夹。', 'Choose a prepared Paper Atlas cache import folder.');
      updateImport(id, message);
    } finally {
      if (importJob === current) importJob = null;
      paintImport?.();
    }
  }

  function mount(root) {
    const id = owner(), device = deviceFor(id);
    if (!root || !device) return;
    root.innerHTML = `<h3>${local('设备缓存', 'Device cache')}</h3>` +
      `<p>${local('此设备会保存论文信息、已打开的文件和头像。也可以下载整库 PDF 和补充材料供离线阅读。', 'This device keeps library information and the files and profile photos you open. You can also download every PDF and supplement for offline reading.')}</p>` +
      '<p data-cache-size></p><div class="actions"><button type="button" data-cache-toggle></button>' +
      '<button type="button" data-cache-import>'+local('导入本地 PDF 缓存', 'Import local PDF cache')+'</button>' +
      '<input type="file" data-cache-folder webkitdirectory multiple hidden>' +
      '<span class="muted" data-cache-progress role="status"></span></div>' +
      '<p class="muted" data-cache-import-progress role="status" hidden></p>';
    const button = root.querySelector('[data-cache-toggle]');
    const importButton = root.querySelector('[data-cache-import]');
    const input = root.querySelector('[data-cache-folder]');
    const importStatus = root.querySelector('[data-cache-import-progress]');
    paintImport = () => {
      if (!root.isConnected || owner() !== id) return;
      importButton.disabled = importJob?.id === id;
      const message = importFeedback?.id === id ? importFeedback.message : '';
      importStatus.hidden = !message;
      importStatus.textContent = message;
    };
    importButton.onclick = () => {input.value = ''; input.click();};
    input.onchange = () => {if (owner() === id) importFolder([...input.files], id, device);};
    paintImport();
    repaint = async () => {
      if (!root.isConnected || owner() !== id) return;
      const keep = device.keepsAllFiles();
      button.setAttribute('aria-pressed', String(keep));
      button.textContent = keep ? local('暂停自动缓存', 'Pause automatic caching') : local('在此设备缓存全部文件', 'Save all files on this device');
      root.querySelector('[data-cache-progress]').textContent = feedback?.id === id ? feedback.message : '';
      const files = libraryFiles(papers());
      const stored = await device.cachedFilePaths(files);
      if (!root.isConnected || owner() !== id) return;
      const remaining = [...files].reduce((bytes, [path, size]) => bytes + (stored.has(path) ? 0 : size), 0);
      root.querySelector('[data-cache-size]').textContent = local(
        `已缓存 ${stored.size}/${files.size} 个文件 · 剩余约 ${displayMB(remaining)}`,
        `${stored.size}/${files.size} files saved · About ${displayMB(remaining)} remaining`
      );
    };
    button.onclick = async () => {
      const keep = !device.keepsAllFiles();
      device.keepAllFiles(keep);
      if (!keep && job?.id === id) job.stopped = true;
      update(id, keep ? '' : local('已保存的文件仍可阅读。', 'Files already saved are still available.'));
      if (!keep) return;
      try {await navigator.storage?.persist?.();} catch { /* Browser controls persistent storage. */ }
      if (owner() === id) await sync();
    };
    repaint();
  }

  return {mount, sync};
}
