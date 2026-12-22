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
      caches: { open: async (n) => { opened.push(n); return store(n); }, keys: async () => [...stores.keys(), 'toy-old', 'page-own'], delete: async (k) => { deleted.push(k); } },
      location: { origin: 'https://game.test' }, URL, Request: class { constructor(u, o) { this.url = u; this.cache = o?.cache; } }, Response: class { constructor(b, o) { this.status = o?.status; } },
      fetch: async () => ({ ok: true, status: 200, clone() { return this; } }),
    };
    vm.runInNewContext(make().body.toString(), ctx);
    let p; listeners.activate({ waitUntil: (x) => { p = x; } }); await p;
    assert.ok(deleted.includes('toy-old') && !deleted.includes('toy-lazy'), 'old versions go, the lazy cache stays');
    assert.ok(!deleted.includes('page-own'), 'a cache the page keeps for itself is left alone');
    assert.equal(store('toy-lazy').entries.size, 0, 'a lazy file no longer named is pruned');
    listeners.fetch({ request: { method: 'GET', url: 'https://game.test/big/blob.bin', mode: 'cors' }, respondWith: (x) => { p = x; } }); await p;
    const tag = conf(make()).tags['/big/blob.bin'];
    assert.ok(store('toy-lazy').entries.has(`/big/blob.bin?v=${tag}`), 'stored under its tag');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
