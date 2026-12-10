const scope = new URL(self.registration.scope);
const prefix = scope.pathname === '/' ? 'focus-space-web-' : 'focus-space-web:' + scope.pathname + ':';
const cacheName = prefix + buildVersion;
const localPaths = new Set(buildFiles.map(file => new URL(file, scope).pathname));

self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache =>
    cache.addAll(Array.from(localPaths, pathname => new Request(new URL(pathname, scope), { cache: 'reload' })))
  ));
});

self.addEventListener('activate', event => {
  // Let the browser retire the previous worker when its tabs are closed.
  event.waitUntil(caches.keys().then(keys => Promise.all(
    keys.filter(key => key.startsWith(prefix) && key !== cacheName).map(key => caches.delete(key))
  )));
});

self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || !localPaths.has(url.pathname)) return;
  event.respondWith(caches.open(cacheName).then(async cache =>
    await cache.match(url.pathname) ?? fetch(request)
  ));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window' });
    const timer = windows.find(client => new URL(client.url).pathname === scope.pathname);
    if (timer) await timer.focus();
    else await self.clients.openWindow(scope.href);
  })());
});
