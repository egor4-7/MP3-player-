const CACHE_VERSION = '1.2.7';
const CACHE_NAME = `vinylpod-${CACHE_VERSION}`;
// Отдельный кэш для флага строгого офлайна (имя не начинается с "vinylpod-",
// чтобы activate не удалял его при смене версии)
const META_CACHE = 'vp-meta';
const FLAG_URL = new URL('./__strict_offline__', self.registration.scope).href;

const PRECACHE_ASSETS = [
  './',
  './index.html',
  './manifest.json'
];

const NAV_TIMEOUT_MS = 4000;

// Флаг хранится в Cache Storage: service worker выгружается из памяти,
// и обычная переменная сбрасывалась бы в false.
let strictOfflineCacheMode = false;
let strictLoaded = null;

const loadStrict = () => {
  if (!strictLoaded) {
    strictLoaded = caches
      .open(META_CACHE)
      .then((c) => c.match(FLAG_URL))
      .then((r) => (r ? r.text() : '0'))
      .then((t) => { strictOfflineCacheMode = t === '1'; })
      .catch(() => {});
  }
  return strictLoaded;
};

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      // addAll падает целиком, если хоть один файл недоступен (например, нет manifest.json),
      // поэтому кэшируем по одному и не прерываем установку.
      await Promise.allSettled(PRECACHE_ASSETS.map((u) => cache.add(u)));
      await self.skipWaiting();
    })()
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => key.startsWith('vinylpod-') && key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      );
      await self.clients.claim();
    })()
  );
});

self.addEventListener('message', (event) => {
  const data = event.data;
  if (!data || typeof data !== 'object') return;
  if (data.type === 'SET_STRICT_OFFLINE') {
    strictOfflineCacheMode = Boolean(data.enabled);
    strictLoaded = Promise.resolve();
    event.waitUntil(
      caches
        .open(META_CACHE)
        .then((c) => c.put(FLAG_URL, new Response(strictOfflineCacheMode ? '1' : '0')))
        .catch(() => {})
    );
  }
});

// Кэшируем только полные успешные ответы (206 Partial Content cache.put отвергает)
const putSafe = (cache, key, res) => {
  if (res && res.status === 200 && (res.type === 'basic' || res.type === 'default')) {
    return cache.put(key, res.clone()).catch(() => {});
  }
  return Promise.resolve();
};

const fetchWithTimeout = (req, ms) => {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  return fetch(req, { signal: ctrl.signal }).finally(() => clearTimeout(t));
};

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Навигация (HTML): в строгом режиме только кэш, иначе network-first с откатом в кэш
  if (req.mode === 'navigate') {
    event.respondWith(
      (async () => {
        await loadStrict();
        const cache = await caches.open(CACHE_NAME);
        const fromCache = async (fallbackText) =>
          (await cache.match(req, { ignoreSearch: true })) ||
          (await cache.match('./index.html')) ||
          (await cache.match('./')) ||
          new Response(fallbackText, { status: 503, statusText: 'Offline' });

        if (strictOfflineCacheMode) return fromCache('Офлайн-кэш пуст');

        try {
          const fresh = await fetchWithTimeout(req, NAV_TIMEOUT_MS);
          if (fresh && fresh.ok && !fresh.redirected) {
            event.waitUntil(putSafe(cache, './index.html', fresh));
          }
          return fresh;
        } catch {
          return fromCache('Офлайн');
        }
      })()
    );
    return;
  }

  // Статика: cache-first с фоновым обновлением (если не включён строгий офлайн)
  event.respondWith(
    (async () => {
      await loadStrict();
      const cache = await caches.open(CACHE_NAME);
      const cached = await cache.match(req);

      if (strictOfflineCacheMode) {
        return cached || new Response('Нет в кэше', { status: 504 });
      }

      if (cached) {
        event.waitUntil(
          fetch(req)
            .then((fresh) => putSafe(cache, req, fresh))
            .catch(() => {})
        );
        return cached;
      }

      try {
        const fresh = await fetch(req);
        event.waitUntil(putSafe(cache, req, fresh));
        return fresh;
      } catch {
        return new Response('Офлайн', { status: 503 });
      }
    })()
  );
});
