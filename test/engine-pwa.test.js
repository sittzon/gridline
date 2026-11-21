// The engine's static host builds the service worker from its template: config injected, valid JS, version tied to
// the assets, and the worker's routing (lazy prefixes skipped at install, bypassed prefixes left to the network).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import vm from 'node:vm';
import { createStaticHost } from '../engine/server/static.js';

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
    location: { origin: 'https://game.test' }, URL, Response: class { constructor(b, o) { this.status = o?.status; } static error() { return 'error'; } },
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
    assert.deepEqual(added.sort(), ['/', '/app.js', '/index.html'], 'lazy /big/ left out of the install, sw.js itself too');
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
