const VERSION = '1.3.3';
const CACHE = `vinylpod-${VERSION}`;
const SETTINGS_CACHE = 'vinylpod-settings';
const STRICT_KEY = new URL('./__strict_offline', self.registration.scope).href;

const ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './apple-touch-icon.png',
  './imresizer-resize-E11DC95C-D7A5-4A54-A9D0-C602B4D30D1F.jpg'
];

const getStrict = async () => {
  try {
    const c = await caches.open(SETTINGS_CACHE);
    const r = await c.match(STRICT_KEY);
    return r ? (await r.text()) === '1' : false;
  } catch { return false; }
};

const setStrict = async (enabled) => {
  try {
    const c = await caches.open(SETTINGS_CACHE);
    await c.put(STRICT_KEY, new Response(enabled ? '1' : '0'));
  } catch {}
};

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const c = await caches.open(CACHE);
    await Promise.all(ASSETS.map((u) => c.add(new Request(u, { cache: 'reload' })).catch(() => {})));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k !== CACHE && k !== SETTINGS_CACHE).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  const d = event.data || {};
  if (d.type === 'SET_STRICT_OFFLINE') event.waitUntil(setStrict(!!d.enabled));
  if (d.type === 'SKIP_WAITING') self.skipWaiting();
});

const offlineFallback = async (req) => {
  const c = await caches.open(CACHE);
  const hit = await c.match(req, { ignoreSearch: true });
  if (hit) return hit;
  if (req.mode === 'navigate') {
    const page = (await c.match('./index.html')) || (await c.match('./'));
    if (page) return page;
  }
  return new Response('Offline', { status: 504, statusText: 'Offline' });
};

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith((async () => {
    if (await getStrict()) return offlineFallback(req);
    try {
      const res = await fetch(req);
      if (res && res.ok && res.type === 'basic') {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
      }
      return res;
    } catch {
      return offlineFallback(req);
    }
  })());
});
