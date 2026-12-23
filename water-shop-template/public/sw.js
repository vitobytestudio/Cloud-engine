const CACHE_NAME = 'customer-shop-template-shell-v10';
const APP_FILES = ['/index.html', '/boot.js', '/modern-browser-check.js', '/app.js', '/app.legacy.js', '/styles.css', '/print.css'];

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
  const isAppFile = url.pathname === '/index.html' || url.pathname === '/boot.js' || url.pathname === '/modern-browser-check.js' || url.pathname === '/app.js' || url.pathname === '/app.legacy.js' || url.pathname === '/styles.css' || url.pathname.startsWith('/fonts/');
  // Let the browser own document navigations. Serving navigations from Cache Storage
  // triggers ERR_FAILED on the deployed Workers preview during warm reloads, while
  // static app resources remain cache-first for fast, low-bandwidth startup.
  if (request.mode === 'navigate' || request.method !== 'GET' || url.origin !== self.location.origin || !isAppFile) return;

  const cachePromise = caches.open(CACHE_NAME).catch(() => null);
  const refreshPromise = (async () => {
    try {
      const response = await fetch(request);
      if (response.ok && response.type !== 'opaque') {
        const cache = await cachePromise;
        if (cache) {
          try { await cache.put(request, response.clone()); } catch { /* Keep the network response usable if storage is unavailable. */ }
        }
      }
      return response;
    } catch {
      return null;
    }
  })();

  // Extend the fetch event lifetime synchronously before awaiting cache operations.
  event.waitUntil(refreshPromise.then(() => {}, () => {}));
  event.respondWith((async () => {
    try {
      const cache = await cachePromise;
      const cached = cache ? await cache.match(request).catch(() => null) : null;
      if (cached) return cached;

      const response = await refreshPromise;
      return response || new Response('', { status: 503, headers: { 'cache-control': 'no-store' } });
    } catch {
      return new Response('', { status: 503, headers: { 'cache-control': 'no-store' } });
    }
  })());
});
