export function installOfflineLibrary() {
  if (!import.meta.env.PROD || !navigator.serviceWorker) return;
  navigator.serviceWorker.register(new URL('./library-worker.js', document.baseURI)).catch(() => {});
}
