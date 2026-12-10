const CACHE_NAME = 'customer-shop-template-shell-v7';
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

  const cacheKey = url.pathname === '/' ? new URL('/index.html', self.location.origin).href : request;
  const cachePromise = caches.open(CACHE_NAME).catch(() => null);
  const offlinePage = () => new Response('<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><title>المتجر دون اتصال</title><p>تعذّر الاتصال. أعد المحاولة عند عودة الإنترنت.</p></html>', {
    status: 503,
    headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }
  });

  const refresh = async () => {
    try {
      const response = await fetch(request);
      if (response.ok && response.type !== 'opaque') {
        const cache = await cachePromise;
        if (cache) {
          try { await cache.put(cacheKey, response.clone()); } catch { /* Keep the network response usable if storage is unavailable. */ }
        }
      }
      return response;
    } catch {
      return null;
    }
  };

  event.respondWith((async () => {
    try {
      const cache = await cachePromise;
      const cached = cache ? await cache.match(cacheKey).catch(() => null) : null;

      // A cached document is returned without a competing navigation fetch. This keeps
      // reloads independent of network races; the next uncached request can refresh it.
      if (cached) {
        if (request.mode !== 'navigate') {
          event.waitUntil(refresh().then(() => {}, () => {}));
        }
        return cached;
      }

      const response = await refresh();
      if (response) return response;

      if (request.mode === 'navigate') {
        const fallback = cache ? await cache.match(new URL('/index.html', self.location.origin).href).catch(() => null) : null;
        return fallback || offlinePage();
      }
      return new Response('', { status: 503, headers: { 'cache-control': 'no-store' } });
    } catch {
      if (request.mode === 'navigate') {
        try {
          const cache = await cachePromise;
          const fallback = cache ? await cache.match(new URL('/index.html', self.location.origin).href) : null;
          if (fallback) return fallback;
        } catch { /* Return the explicit offline document below. */ }
        return offlinePage();
      }
      return new Response('', { status: 503, headers: { 'cache-control': 'no-store' } });
    }
  })());
});
