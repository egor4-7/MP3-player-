const CACHE_VERSION = '1.2.2';
const CACHE_NAME = `vinylpod-${CACHE_VERSION}`;

const PRECACHE_ASSETS = [
  './',
  './index.html',
  './manifest.json'
];

let strictOfflineCacheMode = false;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE_ASSETS))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key.startsWith('vinylpod-') && key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener('message', (event) => {
  const data = event.data;
  if (!data || typeof data !== 'object') return;
  if (data.type === 'SET_STRICT_OFFLINE') {
    strictOfflineCacheMode = Boolean(data.enabled);
  }
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Навигация (HTML): в строгом режиме только кэш, иначе network-first с откатом в кэш
  if (req.mode === 'navigate') {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE_NAME);
        if (strictOfflineCacheMode) {
          return (
            (await cache.match(req)) ||
            (await cache.match('./index.html')) ||
            (await cache.match('./')) ||
            new Response('Офлайн-кэш пуст', { status: 503, statusText: 'Offline' })
          );
        }
        try {
          const fresh = await fetch(req);
          if (fresh && fresh.ok) {
            cache.put('./index.html', fresh.clone());
          }
          return fresh;
        } catch {
          return (
            (await cache.match(req)) ||
            (await cache.match('./index.html')) ||
            (await cache.match('./')) ||
            new Response('Офлайн', { status: 503, statusText: 'Offline' })
          );
        }
      })()
    );
    return;
  }

  // Статика: cache-first с фоновым обновлением (если не включён строгий офлайн)
  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      const cached = await cache.match(req);

      if (strictOfflineCacheMode) {
        return cached || new Response('Нет в кэше', { status: 504 });
      }

      if (cached) {
        fetch(req)
          .then((fresh) => {
            if (fresh && fresh.ok) cache.put(req, fresh.clone());
          })
          .catch(() => {});
        return cached;
      }

      try {
        const fresh = await fetch(req);
        if (fresh && fresh.ok) cache.put(req, fresh.clone());
        return fresh;
      } catch {
        return new Response('Офлайн', { status: 503 });
      }
    })()
  );
});
