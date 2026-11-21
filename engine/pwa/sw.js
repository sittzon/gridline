// Service worker template. NAME, VERSION and ASSETS are injected by the server at request time,
// so every deploy produces a new worker and a fresh, consistent cache.
const NAME = '__NAME__';
const VERSION = '__VERSION__';
const ASSETS = __ASSETS__;
const CACHE = `${NAME}-${VERSION}`;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS.filter((path) => !path.startsWith('/models/')))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin) return;
  if (url.pathname.startsWith('/ws') || url.pathname.startsWith('/api') || url.pathname === '/healthz') return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const key = req.mode === 'navigate' ? '/index.html' : url.pathname;
    const hit = await cache.match(key);
    if (hit) return hit;
    try {
      const res = await fetch(req);
      if (res.ok && ASSETS.includes(url.pathname)) cache.put(key, res.clone());
      return res;
    } catch {
      if (req.mode === 'navigate') return (await cache.match('/index.html')) || Response.error();
      return new Response('Offline', { status: 503 });
    }
  })());
});
