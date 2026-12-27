// The engine's static host builds the service worker from its template: config injected, valid JS, version tied to
// the assets, and the worker's routing (lazy prefixes skipped at install, bypassed prefixes left to the network).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import vm from 'node:vm';
import { createStaticHost } from '../server/static.js';

function site() {
  const dir = mkdtempSync(join(tmpdir(), 'engine-pwa-'));
  mkdirSync(join(dir, 'big'));
  writeFileSync(join(dir, 'index.html'), '<!doctype html>');
  writeFileSync(join(dir, 'app.js'), 'export const x = 1;');
  writeFileSync(join(dir, 'big', 'blob.bin'), 'x'.repeat(100));
  return dir;
}

// runs the generated worker against fake caches/fetch and returns its listeners and what it did
function runWorker(src) {
  const listeners = {}, added = [];
  const cache = { addAll: async (l) => { added.push(...l); }, match: async () => null, put: () => {} };
  const ctx = {
    self: { addEventListener: (t, f) => { listeners[t] = f; }, skipWaiting: () => {}, clients: { claim: async () => {} } },
    caches: { open: async () => cache, keys: async () => [], delete: async () => {} },
    location: { origin: 'https://game.test' }, URL, Request: class { constructor(u, o) { this.url = u; this.cache = o?.cache; } }, Response: class { constructor(b, o) { this.status = o?.status; } static error() { return 'error'; } },
    fetch: async () => ({ ok: true, clone() { return this; } }),
  };
  vm.runInNewContext(src, ctx);
  return { listeners, added };
}

test('service worker: built from the template with the config, lazy and bypassed prefixes honoured', async () => {
  const dir = site();
  try {
    const host = createStaticHost({ mounts: [['/', dir]], dev: true, log: () => {}, sw: { name: 'toy', lazy: ['/big/'], bypass: ['/net'] } });
    const sw = host.resolve('/sw.js');
    const src = sw.body.toString();
    assert.ok(!src.includes('__CONFIG__'), 'placeholder filled');
    assert.match(src, /"name":"toy"/);
    const { listeners, added } = runWorker(src);
    let waited; listeners.install({ waitUntil: (p) => { waited = p; } }); await waited;
    assert.deepEqual(added.map((r) => r.url).sort(), ['/', '/app.js', '/index.html'], 'lazy /big/ left out of the install, sw.js itself too');
    assert.ok(added.every((r) => r.cache === 'no-cache'), "asked of the server, never the browser's HTTP cache");
    let answered = 0;
    const fetchEvt = (path, mode = 'cors') => ({ request: { method: 'GET', url: 'https://game.test' + path, mode }, respondWith: () => { answered++; } });
    listeners.fetch(fetchEvt('/net/socket')); assert.equal(answered, 0, 'bypassed prefix: not answered');
    listeners.fetch(fetchEvt('/app.js')); assert.equal(answered, 1);
    assert.match(sw.etag, /^"[0-9a-f]{12}"$/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('service worker: defaults (bypass /ws, /api, /healthz; shell /index.html) and a version that follows the assets', () => {
  const dir = site();
  try {
    const make = () => createStaticHost({ mounts: [['/', dir]], log: () => {}, sw: { name: 'toy' } }).resolve('/sw.js');
    const a = make();
    const conf = JSON.parse(a.body.toString().match(/= (\{"name".*\});/)[1]);
    assert.deepEqual(conf.bypass, ['/ws', '/api', '/healthz']);
    assert.equal(conf.shell, '/index.html');
    assert.deepEqual(conf.lazy, []);
    assert.equal(make().etag, a.etag, 'same files: same version');
    writeFileSync(join(dir, 'app.js'), 'export const x = 2;');
    assert.notEqual(make().etag, a.etag, 'a changed file: a new version');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('service worker: lazy files live in their own cache, kept across versions while their tag holds', async () => {
  const dir = site();
  try {
    const make = () => createStaticHost({ mounts: [['/', dir]], log: () => {}, sw: { name: 'toy', lazy: ['/big/'] } }).resolve('/sw.js');
    const conf = (sw) => JSON.parse(sw.body.toString().match(/= (\{"name".*\});/)[1]);
    const a = conf(make());
    assert.deepEqual(Object.keys(a.tags), ['/big/blob.bin'], 'a tag for each lazy file only');
    writeFileSync(join(dir, 'app.js'), 'export const x = 3;');
    const b = conf(make());
    assert.notEqual(b.version, a.version, 'a new version');
    assert.equal(b.tags['/big/blob.bin'], a.tags['/big/blob.bin'], 'an unchanged lazy file keeps its tag');
    writeFileSync(join(dir, 'big', 'blob.bin'), 'y'.repeat(100));
    assert.notEqual(conf(make()).tags['/big/blob.bin'], a.tags['/big/blob.bin'], 'a changed lazy file gets a new tag');

    // the worker: a lazy fetch goes to `toy-lazy` under path + tag; activate keeps that cache and prunes stale keys
    const stores = new Map(), opened = [], deleted = [];
    const store = (n) => stores.get(n) || stores.set(n, { entries: new Map(), match: async function (k) { return this.entries.get(k) || null; }, put: function (k, r) { this.entries.set(k, r); }, addAll: async () => {}, keys: async function () { return [...this.entries.keys()].map((k) => ({ url: 'https://game.test' + k })); }, delete: async function (r) { this.entries.delete(new URL(r.url).pathname + new URL(r.url).search); } }).get(n);
    store('toy-lazy').entries.set('/big/old.bin?v=dead', {});
    const listeners = {};
    const ctx = {
      self: { addEventListener: (t, f) => { listeners[t] = f; }, skipWaiting: () => {}, clients: { claim: async () => {} } },
      caches: { open: async (n) => { opened.push(n); return store(n); }, keys: async () => ['toy-older', 'toy-old', ...stores.keys(), 'page-own'], delete: async (k) => { deleted.push(k); } },
      location: { origin: 'https://game.test' }, URL, Request: class { constructor(u, o) { this.url = u; this.cache = o?.cache; } }, Response: class { constructor(b, o) { this.status = o?.status; } },
      fetch: async () => ({ ok: true, status: 200, clone() { return this; } }),
    };
    vm.runInNewContext(make().body.toString(), ctx);
    let p; listeners.activate({ waitUntil: (x) => { p = x; } }); await p;
    assert.ok(deleted.includes('toy-older') && !deleted.includes('toy-lazy'), 'old versions go, the lazy cache stays');
    assert.ok(!deleted.includes('toy-old'), 'but the one before this: a page still loading it finds its files there');
    assert.ok(!deleted.includes('page-own'), 'a cache the page keeps for itself is left alone');
    assert.equal(store('toy-lazy').entries.size, 0, 'a lazy file no longer named is pruned');
    listeners.fetch({ request: { method: 'GET', url: 'https://game.test/big/blob.bin', mode: 'cors' }, respondWith: (x) => { p = x; } }); await p;
    const tag = conf(make()).tags['/big/blob.bin'];
    assert.ok(store('toy-lazy').entries.has(`/big/blob.bin?v=${tag}`), 'stored under its tag');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// two builds of one page, the second taking over while a page of the first is still loading: that page gets the first
// build's files or none, never the second's (a phone ran one build's main module with the other's particles)
test('service worker: a page only ever gets the files of the build it was opened with', async () => {
  const dir = site();
  try {
    writeFileSync(join(dir, 'index.html'), '<!doctype html><link rel="stylesheet" href="/s.css"><script src="/first.js"></script><link rel="modulepreload" href="/lib.js"><script type="module" src="/app.js"></script>');
    writeFileSync(join(dir, 's.css'), 'a{}'); writeFileSync(join(dir, 'first.js'), '1'); writeFileSync(join(dir, 'app.js'), "import './lib.js';"); writeFileSync(join(dir, 'lib.js'), 'export const n = 1;');
    const headers = { 'Content-Security-Policy': "default-src 'self'; script-src 'self'; worker-src 'self'" };
    const make = () => createStaticHost({ mounts: [['/', dir]], log: () => {}, headers, sw: { name: 'toy', lazy: ['/big/'] } });
    const ask = (host, url) => { const r = { status: 0, headers: {}, writeHead(s, h) { this.status = s; this.headers = h; }, end(b) { this.body = String(b ?? ''); } }; host.serve({ method: 'GET', url, headers: {} }, r, url.split('?')[0]); return r; };
    const one = make(), page = ask(one, '/'), tagOf = (html, f) => html.match(new RegExp(`(?:src|href)="${f}\\?v=([0-9a-f]+)"`))?.[1];
    const map = page.body.match(/<script type="importmap">(.*?)<\/script>/)[1], imports = JSON.parse(map).imports;
    for (const f of ['/s.css', '/first.js', '/lib.js', '/app.js']) assert.ok(tagOf(page.body, f), `${f} asked for by its tag`);
    assert.equal(imports['/lib.js'], `/lib.js?v=${tagOf(page.body, '/lib.js')}`, 'an import gets the file the preload fetched');
    assert.ok(page.body.indexOf('importmap') < page.body.indexOf('modulepreload'), 'the map comes before any module');
    assert.match(one.build, /^[0-9a-f]{10}$/); assert.equal(page.body.match(/<meta name="build" content="([^"]+)">/)[1], one.build, 'the page says which build it is, and the host which it serves'); assert.equal(make().build, one.build);
    const { createHash } = await import('node:crypto');
    assert.match(page.headers['Content-Security-Policy'], new RegExp(`script-src 'self' 'sha256-${createHash('sha256').update(map).digest('base64').replace(/[+/=]/g, '\\$&')}'`), 'its own hash lets the map in');
    assert.equal(ask(one, '/lib.js').headers['Content-Security-Policy'], headers['Content-Security-Policy'], 'every other answer as it was');
    assert.equal(ask(one, imports['/lib.js']).status, 200); assert.equal(ask(one, '/lib.js').status, 200, 'a plain address still works');

    // a worker's own imports carry their tags in its script, and its tag follows them
    writeFileSync(join(dir, 'job-worker.js'), "import { n } from './lib.js';\nimport '/app.js';\npostMessage(n);");
    const withWorker = () => createStaticHost({ mounts: [['/', dir]], log: () => {}, headers, sw: { name: 'toy', lazy: ['/big/'], workers: ['/job-worker.js'] } });
    const jobTag = (h) => JSON.parse(ask(h, '/').body.match(/<script type="importmap">(.*?)<\/script>/)[1]).imports['/job-worker.js'];
    const h1 = withWorker(), job = ask(h1, jobTag(h1));
    assert.equal(job.status, 200); assert.equal(job.body, `import { n } from '${imports['/lib.js']}';\nimport '${imports['/app.js']}';\npostMessage(n);`);
    writeFileSync(join(dir, 'lib.js'), 'export const n = 5;'); assert.notEqual(jobTag(withWorker()), jobTag(h1), 'another library: another worker');
    rmSync(join(dir, 'job-worker.js'));

    writeFileSync(join(dir, 'lib.js'), 'export const n = 2;');
    const two = make(), page2 = ask(two, '/').body;
    assert.notEqual(tagOf(page2, '/lib.js'), tagOf(page.body, '/lib.js')); assert.equal(tagOf(page2, '/app.js'), tagOf(page.body, '/app.js'), 'an unchanged file keeps its tag');
    assert.equal(ask(two, imports['/lib.js']).status, 404, "the new host hasn't the old build's file, and says so");
    assert.equal(ask(two, imports['/lib.js']).headers['Cache-Control'], 'no-store');

    // both builds' workers over one set of caches, the host behind them the second
    const stores = new Map(), pathOf = (k) => { const u = new URL(typeof k === 'string' ? k : k.url, 'https://game.test'); return u.pathname + u.search; };
    let host = one;
    const net = async (r) => { const a = ask(host, pathOf(r)); return { ok: a.status === 200, status: a.status, body: a.body, clone() { return this; } }; };
    const open = async (n) => stores.get(n) || stores.set(n, { m: new Map(), async match(k) { return this.m.get(pathOf(k)); }, put(k, r) { this.m.set(pathOf(k), r); }, async addAll(l) { for (const r of l) { const a = await net(r); if (!a.ok) throw new TypeError('addAll'); this.m.set(pathOf(r), a); } }, async keys() { return []; } }).get(n);
    const worker = (h) => {
      const on = {};
      vm.runInNewContext(h.resolve('/sw.js').body.toString(), { self: { addEventListener: (t, f) => { on[t] = f; }, skipWaiting: () => {}, clients: { claim: async () => {} } },
        caches: { open, keys: async () => [...stores.keys()], delete: async (k) => stores.delete(k), match: async (k) => { for (const s of stores.values()) { const r = await s.match(k); if (r) return r; } } },
        location: { origin: 'https://game.test' }, URL, Request: class { constructor(u) { this.url = u; } }, Response: class { constructor(b, o) { this.status = o?.status; } }, fetch: net });
      const run = async (t, e) => { let p; on[t]({ waitUntil: (x) => { p = x; }, respondWith: (x) => { p = x; }, ...e }); return p; };
      return { start: async () => { await run('install'); await run('activate'); }, get: (path, mode = 'cors') => run('fetch', { request: { method: 'GET', url: 'https://game.test' + path, mode } }) };
    };
    const w1 = worker(one); await w1.start();
    assert.equal((await w1.get('/', 'navigate')).body, page.body);
    host = two; const w2 = worker(two); await w2.start();
    for (const w of [w1, w2]) {
      assert.equal((await w.get(imports['/lib.js'])).body, 'export const n = 1;', "the first build's page goes on with its own");
      assert.equal((await w.get(`/lib.js?v=${tagOf(page2, '/lib.js')}`)).body, 'export const n = 2;', "and the second's gets its own, whichever worker answers");
    }
    assert.equal((await w2.get('/', 'navigate')).body, page2);
    assert.notEqual(two.build, one.build);
    for (const k of [...stores.keys()]) if (![...stores.keys()].slice(-1).includes(k)) stores.delete(k);   // (the old cache gone)
    assert.equal((await w2.get(imports['/lib.js'])).status, 404, 'its file nowhere any more: none, not the other build\'s');
    assert.equal((await w2.get('/lib.js')).body, 'export const n = 2;', "a plain address (a worker's script): this build's");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('page: a new build is noticed when asked, with a service worker or without, and once', async () => {
  const { registerWorker, buildOf } = await import('../client/pwa.js');
  const page = (n) => `<html><head><script type="importmap">{"imports":{"/js/a.js":"/js/a.js?v=${n}"}}</script><link rel="stylesheet" href="/style.css?v=${n}"></head>`;
  assert.equal(buildOf('<html><script src="/js/a.js"></script>'), '', 'a dev server\'s');
  assert.notEqual(buildOf(page(1)), buildOf(page(2)));
  const keep = ['navigator', 'document', 'fetch', 'sessionStorage'].map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]);
  const put = (k, value) => Object.defineProperty(globalThis, k, { value, configurable: true, writable: true });
  const tick = () => new Promise((r) => setTimeout(r, 5));
  try {
    // no worker: the server's page against this one
    let served = page(1), asked = 0, found = 0; const store = new Map();
    put('navigator', {}); put('document', { documentElement: { outerHTML: page(1) + '<body>changed since</body>' } });
    put('sessionStorage', { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) });
    put('fetch', async () => { asked++; return { ok: true, text: async () => served }; });
    const u = registerWorker({ every: 0, gap: 0, onUpdate: () => found++ });
    u.check(); await tick(); assert.deepEqual([asked, found], [1, 0], 'the same build');
    served = page(2); u.check(); await tick(); assert.equal(found, 1);
    u.check(); await tick(); assert.equal(found, 1, 'told once: a reload that did not bring it is not repeated');
    served = page(3); u.check(); await tick(); assert.equal(found, 2);
    const slow = registerWorker({ every: 0, gap: 60000 }), n = asked; slow.check(); await tick(); assert.equal(asked, n, 'not again so soon');
    // a worker: it is asked to look, and a takeover tells - but for the first install's
    let updates = 0, change; const sw = { controller: null, addEventListener: (_, f) => { change = f; }, register: async () => ({ update: async () => { updates++; } }) };
    put('navigator', { serviceWorker: sw }); found = 0;
    const w = registerWorker({ every: 0, gap: 0, onUpdate: () => found++ }), before = asked; await tick();
    w.check(); await tick(); assert.deepEqual([updates, asked], [1, before]);
    change(); assert.equal(found, 0, 'the first install'); change(); assert.equal(found, 1, 'a deploy after it');
  } finally { for (const [k, d] of keep) if (d) Object.defineProperty(globalThis, k, d); else delete globalThis[k]; }
});

test('page: one that is an older build looks for the new one first, and goes on where none comes', async () => {
  const { updateFirst } = await import('../client/pwa.js'), keep = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const run = async (reg, o) => { Object.defineProperty(globalThis, 'navigator', { value: { serviceWorker: reg && { getRegistration: async () => reg } }, configurable: true, writable: true }); const t = performance.now(); await updateFirst({ timeout: 100, install: 300, grace: 40, ...o }); return performance.now() - t; };
  try {
    assert.ok(await run(null) < 30, 'no worker: at once');
    let looked = 0; const none = await run({ update: async () => { looked++; } }); assert.equal(looked, 1); assert.ok(none >= 35 && none < 150, `nothing new: ${none}`);
    assert.ok(await run({ update: async () => { throw new Error('offline'); } }) < 30, 'it cannot look');
    let change; const w = { state: 'installing', addEventListener: (_, f) => { change = f; } };
    assert.ok(await run({ update: async () => {}, installing: w }) >= 290, 'one is being installed: held until it takes over, longer than the look for it may take');
    const hung = await run({ update: () => new Promise(() => {}) }); assert.ok(hung >= 95 && hung < 250, `the look hangs: ${hung}`);
    setTimeout(() => { w.state = 'redundant'; change(); }, 60); const failed = await run({ update: async () => {}, installing: w }); assert.ok(failed >= 50 && failed < 200, `its install failed: ${failed}`);
  } finally { if (keep) Object.defineProperty(globalThis, 'navigator', keep); else delete globalThis.navigator; }
});
