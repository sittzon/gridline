// Service worker template. The static host fills in the CONFIG placeholder below at request time (createStaticHost's `sw` option), so
// every deploy produces a new worker and a fresh, consistent cache:
//   name     cache name prefix (the cache is `${name}-${version}`)
//   version  hash of every asset
//   assets   every URL the host serves ('/' first)
//   lazy     URL prefixes left out of the install-time download (big files): cached the first time they're fetched
//   bypass   URL prefixes the worker never answers (sockets, APIs, health checks): straight to the network
//   shell    what a navigation is answered with, online or off
const { name: NAME, version: VERSION, assets: ASSETS, lazy: LAZY, bypass: BYPASS, shell: SHELL } = __CONFIG__;
const CACHE = `${NAME}-${VERSION}`;
const under = (path, prefixes) => prefixes.some((p) => path.startsWith(p));

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS.filter((path) => !under(path, LAZY)))).then(() => self.skipWaiting()));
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
  if (under(url.pathname, BYPASS)) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const key = req.mode === 'navigate' ? SHELL : url.pathname;
    const hit = await cache.match(key);
    if (hit) return hit;
    try {
      const res = await fetch(req);
      if (res.ok && ASSETS.includes(url.pathname)) cache.put(key, res.clone());
      return res;
    } catch {
      if (req.mode === 'navigate') return (await cache.match(SHELL)) || Response.error();
      return new Response('Offline', { status: 503 });
    }
  })());
});
