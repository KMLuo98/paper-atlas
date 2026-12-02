import {libraryFiles} from './device-library.js';
import {getLanguage} from './i18n.js';

const local = (zh, en) => getLanguage() === 'en' ? en : zh;
const displayMB = bytes => (bytes / 1_000_000).toFixed(1) + ' MB';

export function createDeviceFilesPanel({owner, papers, authors, profile, deviceFor, thumbnails}) {
  let job, feedback, repaint;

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

  function mount(root) {
    const id = owner(), device = deviceFor(id);
    if (!root || !device) return;
    root.innerHTML = `<h3>${local('设备缓存', 'Device cache')}</h3>` +
      `<p>${local('此设备会保存论文信息、已打开的文件和头像。也可以下载整库 PDF 和补充材料供离线阅读。', 'This device keeps library information and the files and profile photos you open. You can also download every PDF and supplement for offline reading.')}</p>` +
      '<p data-cache-size></p><div class="actions"><button type="button" data-cache-toggle></button><span class="muted" data-cache-progress role="status"></span></div>';
    const button = root.querySelector('[data-cache-toggle]');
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
