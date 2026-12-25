// Service worker template. The static host fills in the CONFIG placeholder below at request time (createStaticHost's `sw` option), so
// every deploy produces a new worker and a fresh, consistent cache:
//   name     cache name prefix (the cache is `${name}-${version}`)
//   version  hash of every asset
//   assets   every URL the host serves ('/' first)
//   lazy     URL prefixes left out of the install-time download (big files): cached the first time they're fetched
//   bypass   URL prefixes the worker never answers (sockets, APIs, health checks, files the page caches itself):
//            straight to the network, and never downloaded at install
//   shell    what a navigation is answered with, online or off
//   tags     a content tag per lazy file: lazy files are kept in their own cache (`${name}-lazy`) under path + tag,
//            which outlives the version, so a deploy re-downloads only the big files that changed
//   pins     a content tag per script and style sheet: the page asks for them as path + tag (?v=, through its import
//            map), and that is what they're kept under. A page of another build - opened before this worker took over
//            - gets its own files, from its build's cache, or nothing; never this build's in their place, which had
//            left a page running modules of two builds
const { name: NAME, version: VERSION, assets: ASSETS, lazy: LAZY, bypass: BYPASS, shell: SHELL, tags: TAGS = {}, pins: PINS = {} } = __CONFIG__;
const CACHE = `${NAME}-${VERSION}`, LAZY_CACHE = `${NAME}-lazy`;
const lazyKey = (path) => `${path}?v=${TAGS[path]}`;
// what a file is kept under and asked of the server as: a pinned one with its tag - this build's, unless the page names its own
const keyOf = (path, tag = PINS[path]) => (tag ? `${path}?v=${tag}` : path);
const under = (path, prefixes) => prefixes.some((p) => path.startsWith(p));

// Every copy the worker keeps is asked of the server, never taken from the browser's HTTP cache: a proxy in front
// (Cloudflare's browser cache TTL) had turned the host's no-cache into four hours' max-age, and a new build's worker
// filled its cache with the files the phone already held - the old build's, for hours after a deploy.
const fresh = (path) => new Request(path, { cache: 'no-cache' });
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS.filter((path) => !under(path, LAZY) && !under(path, BYPASS)).map((path) => fresh(keyOf(path))))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    // (this worker's own older ones: a cache the page keeps for itself, under another name, is the page's to clear.
    // The build before this one stays, the last made: a page still loading it finds the rest of its modules there)
    const older = (await caches.keys()).filter((k) => k.startsWith(`${NAME}-`) && k !== CACHE && k !== LAZY_CACHE);
    for (const k of older.slice(0, -1)) await caches.delete(k);
    // the lazy cache keeps only the files this version names, at their current tags
    const lazy = await caches.open(LAZY_CACHE), want = new Set(Object.keys(TAGS).map(lazyKey));
    for (const req of await lazy.keys()) { const u = new URL(req.url); if (!want.has(u.pathname + u.search)) await lazy.delete(req); }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin) return;
  if (under(url.pathname, BYPASS)) return;
  if (TAGS[url.pathname] && req.mode !== 'navigate') {   // a lazy file: from the long-lived cache when its tag matches
    e.respondWith((async () => {
      const lazy = await caches.open(LAZY_CACHE), key = lazyKey(url.pathname);
      const hit = await lazy.match(key);
      if (hit) return hit;
      try {
        const res = await fetch(fresh(url.pathname));
        if (res.ok && res.status === 200) lazy.put(key, res.clone());
        return res;
      } catch { return new Response('Offline', { status: 503 }); }
    })());
    return;
  }
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const tag = url.searchParams.get('v'), pin = PINS[url.pathname], other = !!tag && tag !== pin;   // (other: another build's page asks)
    const key = req.mode === 'navigate' ? SHELL : tag ? keyOf(url.pathname, tag) : keyOf(url.pathname);
    const hit = await cache.match(key) || (other && await caches.match(key));
    if (hit) return hit;
    try {
      const res = await fetch(req.mode === 'navigate' ? req : fresh(tag || !pin ? url.pathname + url.search : key));
      if (res.ok && !other && ASSETS.includes(url.pathname)) cache.put(key, res.clone());
      return res;
    } catch {
      if (req.mode === 'navigate') return (await cache.match(SHELL)) || Response.error();
      return new Response('Offline', { status: 503 });
    }
  })());
});
