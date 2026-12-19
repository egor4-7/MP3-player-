const CACHE_NAME = 'vinylpod-shell-v1.3.0-beta.2';
const CORE_ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './version.json',
  './apple-touch-icon.png',
  './imresizer-resize-E11DC95C-D7A5-4A54-A9D0-C602B4D30D1F.jpg'
];

let strictOffline = false;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(CORE_ASSETS).catch(() => {}))
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key.startsWith('vinylpod-shell-') && key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  const data = event.data || {};
  if (data.type === 'SET_STRICT_OFFLINE') {
    strictOffline = Boolean(data.enabled);
  } else if (data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  const isSameOrigin = url.origin === self.location.origin;

  // Манифест версий всегда пробуем брать свежим, с fallback в кэш
  if (isSameOrigin && url.pathname.endsWith('/version.json')) {
    event.respondWith(
      fetch(request, { cache: 'no-store' })
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(request, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => caches.match(request))
    );
    return;
  }

  // Строгий офлайн-режим: отдаём только из кэша
  if (strictOffline && isSameOrigin) {
    event.respondWith(
      caches.match(request).then((cached) => cached || new Response('Offline cache miss', { status: 503 }))
    );
    return;
  }

  // Стандартный режим: cache-first для оболочки с фоновым обновлением
  if (isSameOrigin) {
    event.respondWith(
      caches.match(request).then((cached) => {
        const networkFetch = fetch(request)
          .then((res) => {
            if (res && res.ok) {
              const copy = res.clone();
              caches.open(CACHE_NAME).then((c) => c.put(request, copy)).catch(() => {});
            }
            return res;
          })
          .catch(() => cached);
        return cached || networkFetch;
      })
    );
  }
});
