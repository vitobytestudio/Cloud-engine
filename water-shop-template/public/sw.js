const CACHE_NAME = 'customer-shop-template-shell-v5';
const APP_FILES = ['/index.html', '/boot.js', '/modern-browser-check.js', '/app.js', '/app.legacy.js', '/styles.css'];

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
  const isAppFile = url.pathname === '/' || url.pathname === '/index.html' || url.pathname === '/boot.js' || url.pathname === '/modern-browser-check.js' || url.pathname === '/app.js' || url.pathname === '/app.legacy.js' || url.pathname === '/styles.css' || url.pathname.startsWith('/fonts/');
  if (request.method !== 'GET' || url.origin !== self.location.origin || !isAppFile) return;

  const cacheKey = url.pathname === '/' ? '/index.html' : request;
  const cachePromise = caches.open(CACHE_NAME);
  const cachedPromise = cachePromise.then(cache => cache.match(cacheKey));
  const refreshPromise = cachePromise.then(async cache => {
    try {
      const response = await fetch(request);
      if (response.ok && response.type !== 'opaque') await cache.put(cacheKey, response.clone());
      return response.ok ? response : (await cachedPromise) || response;
    } catch {
      return (await cachedPromise) || (request.mode === 'navigate' ? await cache.match('/index.html') : null) || Response.error();
    }
  });

  // Register background work synchronously; Chrome requires waitUntil before event dispatch ends.
  event.waitUntil(refreshPromise.then(() => {}, () => {}));
  event.respondWith(cachedPromise.then(cached => cached || refreshPromise));
});
