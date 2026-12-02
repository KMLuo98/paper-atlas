const scope = new URL(self.registration.scope);
const urls = new Set(libraryAssets.map(path => new URL(path, scope).href));

self.addEventListener('install', event => {
  event.waitUntil(caches.open(libraryShell).then(cache => cache.addAll([...urls])));
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(
    keys.filter(key => key.startsWith(libraryShellPrefix) && key !== libraryShell).map(key => caches.delete(key))
  )));
});

self.addEventListener('fetch', event => {
  const {request} = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (request.mode === 'navigate' && (url.pathname === scope.pathname || url.pathname === scope.pathname + 'index.html')) {
    if (url.origin !== scope.origin) return;
    event.respondWith(fetch(request).catch(async () => (await caches.open(libraryShell)).match(new URL('index.html', scope))));
  } else if (urls.has(url.href)) {
    event.respondWith(caches.open(libraryShell).then(async cache => await cache.match(request) || fetch(request)));
  }
});
