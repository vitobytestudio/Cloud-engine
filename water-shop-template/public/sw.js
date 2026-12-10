const CACHE_NAME = 'customer-shop-template-shell-v2';
const APP_FILES = ['/index.html', '/app.js', '/styles.css'];

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    // A transient failure on a slow connection must not prevent the worker installing.
    await Promise.all(APP_FILES.map(path => cache.add(path).catch(() => null)));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter(name => name.startsWith('customer-shop-template-shell-') && name !== CACHE_NAME).map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  const isAppFile = url.pathname === '/' || url.pathname === '/index.html' || url.pathname === '/app.js' || url.pathname === '/styles.css' || url.pathname.startsWith('/fonts/');
  if (request.method !== 'GET' || url.origin !== self.location.origin || !isAppFile) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cacheKey = url.pathname === '/' ? '/index.html' : request;
    const cached = await cache.match(cacheKey);
    const refresh = fetch(request).then(response => {
      if (response.ok && response.type !== 'opaque') {
        event.waitUntil(cache.put(cacheKey, response.clone()).catch(() => {}));
      }
      return response.ok ? response : cached || response;
    }).catch(() => cached || (request.mode === 'navigate' ? cache.match('/index.html') : Response.error()));

    // Render a previously cached shell immediately while refreshing it in the background.
    if (cached) {
      event.waitUntil(refresh.then(() => {}).catch(() => {}));
      return cached;
    }
    return refresh;
  })());
});
