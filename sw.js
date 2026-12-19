const CACHE_VERSION = 'v1.3.3';
const SHELL_CACHE = `vinylpod-shell-${CACHE_VERSION}`;

const SHELL_ASSETS = [
  './',
  './index.html',
  './manifest.json?v=1.3.3',
  './apple-touch-icon.png?v=1.3.3',
  './imresizer-resize-E11DC95C-D7A5-4A54-A9D0-C602B4D30D1F.jpg?v=1.3.3'
];

let strictOffline = false;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then((cache) => cache.addAll(SHELL_ASSETS))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key.startsWith('vinylpod-shell-') && key !== SHELL_CACHE)
          .map((key) => caches.delete(key))
      )
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  const data = event.data;
  if (!data || typeof data !== 'object') return;

  if (data.type === 'SET_STRICT_OFFLINE') {
    strictOffline = Boolean(data.enabled);
  } else if (data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    caches.match(req).then((cached) => {
      if (cached) {
        if (!strictOffline) {
          fetch(req)
            .then((res) => {
              if (res && res.ok) {
                const copy = res.clone();
                caches.open(SHELL_CACHE).then((c) => c.put(req, copy)).catch(() => {});
              }
            })
            .catch(() => {});
        }
        return cached;
      }

      if (strictOffline) {
        return new Response('Offline cache miss', {
          status: 504,
          statusText: 'Gateway Timeout'
        });
      }

      return fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(SHELL_CACHE).then((c) => c.put(req, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => caches.match('./index.html'));
    })
  );
});
