const CACHE_NAME = 'customer-shop-template-shell-v1';
const APP_FILES = [
  '/index.html',
  '/app.js',
  '/styles.css',
  '/fonts/ibm-plex-arabic-400.woff2',
  '/fonts/ibm-plex-arabic-500.woff2',
  '/fonts/ibm-plex-arabic-600.woff2',
  '/fonts/ibm-plex-arabic-700.woff2',
  '/fonts/ibm-plex-latin-400.woff2',
  '/fonts/ibm-plex-latin-500.woff2',
  '/fonts/ibm-plex-latin-600.woff2',
  '/fonts/ibm-plex-latin-700.woff2'
];

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await cache.addAll(APP_FILES);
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
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  event.respondWith((async () => {
    try {
      const response = await fetch(request);
      if (response.ok && response.type !== 'opaque') {
        const cache = await caches.open(CACHE_NAME);
        await cache.put(request, response.clone());
      }
      return response;
    } catch {
      const cache = await caches.open(CACHE_NAME);
      return await cache.match(request) || (request.mode === 'navigate' ? await cache.match('/index.html') : Response.error());
    }
  })());
});
