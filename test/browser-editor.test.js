// The level editor in a player's own browser (tools/editor/browser*.js): its worker run here as the page runs it - messages in, messages
// out - over a small stand-in for the browser's database, and the game's own client messages through its sockets. What the server gives
// it to start from, GET /maps/saved/, is tested in test/server.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import { decodeMap, encodeMap } from '../shared/mapfile.js';
import { checkMap } from '../server/mapcheck.js';
import { alike } from '../tools/editor/document.js';
import { Doc } from '../tools/editor/disk.js';
import { checkOwnMap } from '../server/own-maps.js';

const ROOT = new URL('../', import.meta.url);
// a worker of the page's, in a thread of Node's: self.onmessage / postMessage, and an IndexedDB that keeps its files in a Map handed in
// and out (`disk`), as much of one as browser-store.js uses
const SHIM = `
const { parentPort, workerData } = require('node:worker_threads');
const files = new Map(workerData.disk);
const req = (f) => { const r = {}; queueMicrotask(() => { r.result = f(); r.onsuccess?.(); }); return r; };
const db = { close() {}, transaction() { const t = {}; const changes = []; t.objectStore = () => ({ getAllKeys: () => req(() => [...files.keys()]), get: (n) => req(() => files.get(n)), put: (v, n) => { changes.push([n, v.slice()]); }, delete: (n) => { changes.push([n, null]); } });
  setTimeout(() => { if (workerData.full && changes.some(([n]) => n !== '.kept')) { t.error = { name: 'QuotaExceededError' }; return t.onabort?.(); } for (const [n, v] of changes) if (v) files.set(n, v); else files.delete(n); if (changes.length) parentPort.postMessage({ t: 'disk', disk: [...files] }); t.oncomplete?.(); }, 2); return t; } };
if (!workerData.none) globalThis.indexedDB = { open() { const r = {}; setTimeout(() => { r.result = db; r.onsuccess?.(); }, 1); return r; } };
globalThis.onmessage = null;
globalThis.postMessage = (m, move) => parentPort.postMessage(m, move);
const early = []; parentPort.on('message', (data) => (globalThis.onmessage ? globalThis.onmessage({ data }) : early.push(data)));
import(workerData.url).then(() => { for (const data of early) globalThis.onmessage({ data }); });
`;
class Page {
  constructor({ disk = [], ...more } = {}) {
    this.disk = disk; this.asked = new Map(); this.n = 0; this.heard = [];
    this.w = new Worker(SHIM, { eval: true, workerData: { url: new URL('tools/editor/browser-worker.js', ROOT).href, disk, ...more }, stderr: true, stdout: true });
    this.started = new Promise((resolve, reject) => { this.w.on('error', reject); this.onstart = resolve; });
    this.w.on('message', (m) => { if (m.t === 'answer') { this.asked.get(m.n)?.(m.out); this.asked.delete(m.n); } else if (m.t === 'started') this.onstart(m); else if (m.t === 'disk') this.disk = m.disk; else this.heard.push(m); });
  }
  start(...what) { this.w.postMessage({ t: 'start', what }); return this.started; }
  ask(m) { return new Promise((resolve) => { this.asked.set(++this.n, resolve); this.w.postMessage({ ...m, n: this.n }); }); }
  call(name, body) { return this.ask({ t: 'call', name, body }); }
  files() { return this.disk.map(([n]) => n).sort(); }
  close() { return this.w.terminate(); }
}
const until = async (ok, ms = 8000) => { const end = Date.now() + ms; while (!ok()) { if (Date.now() > end) throw new Error('waited too long'); await new Promise((r) => setTimeout(r, 20)); } };
const flagMove = (s, dx) => ({ rev: s.rev, op: { do: 'move', kind: 'flag', i: 0, x: s.flags[0].x + dx, z: s.flags[0].z } });

test('in the browser: new land, an edit, saved, and there again the next time', async () => {
  const one = new Page();
  let disk, saved;
  try {
    const s = await one.start({ seed: 3 });
    assert.deepEqual([s.error, s.lasting, s.failed], [null, true, undefined]);
    const st = await one.call('state');
    assert.equal(st.ok, true); assert.equal(st.slug, null);
    const e = await one.call('edit', flagMove(st, 2));
    assert.equal(e.ok, true, e.error); assert.equal(e.dirty, true);
    assert.equal((await one.call('edit', flagMove(st, 4))).code, 'stale', 'an edit of the map as it was is refused');
    const bytes = await one.ask({ t: 'file', hash: e.hash });
    assert.ok(!checkMap(() => decodeMap(bytes), e.key), 'the map it plays is one a server would take');
    saved = await one.call('save', { rev: e.rev, slug: 'my-land', replace: null });
    assert.equal(saved.ok, true, saved.error); assert.equal(saved.dirty, false);
    assert.deepEqual(one.files(), ['my-land.glmap', 'my-land.glproject']);
    assert.deepEqual((await one.call('catalog')).maps, ['my-land']);
    assert.match((await one.call('nonsense')).error, /has no nonsense/);
    disk = one.disk;
  } finally { await one.close(); }
  const two = new Page({ disk });
  try {
    await two.start({ slug: 'my-land' }, { seed: 1 });
    const st = await two.call('state');
    assert.deepEqual([st.slug, st.dirty], ['my-land', false]);
    assert.equal(st.hash, saved.hash);
  } finally { await two.close(); }
});

test('in the browser: asked something while it starts (a page hidden as it loads), it answers once it has, and goes on', async () => {
  const p = new Page();
  try {
    const early = [p.call('keep'), p.call('state')];   // (before it's told what to open)
    const started = p.start({ seed: 1337 });
    early.push(p.call('keep'));
    assert.equal((await started).error, null);
    const [kept, s, again] = await Promise.all(early);
    assert.deepEqual([kept, again], [{ ok: true }, { ok: true }]);
    assert.equal(s.flags.length > 0, true);
    assert.deepEqual(p.files(), [], 'nothing to keep yet');
    const e = await p.call('edit', flagMove(s, 2));
    assert.equal(e.ok, true, e.error);
  } finally { await p.close(); }
  // nothing it could open: said to whoever asks, not left waiting
  const q = new Page();
  try {
    const waiting = q.call('keep');
    assert.match((await q.start({ slug: 'no-such-map' })).failed, /no-such-map|no saved map/);
    assert.equal((await waiting).ok, false);
    assert.equal((await q.call('state')).ok, false);
  } finally { await q.close(); }
});

test('in the browser: work that isn’t saved is kept by itself, and gone on with the next time', async () => {
  const one = new Page();
  let disk, was;
  try {
    await one.start({ seed: 3 });
    was = await one.call('edit', flagMove(await one.call('state'), 2));
    await until(() => one.files().includes('.kept'), 4000);
    disk = one.disk;
  } finally { await one.close(); }
  const two = new Page({ disk });
  try {
    await two.start({ seed: 1 });
    const st = await two.call('state');
    assert.equal(st.hash, was.hash); assert.equal(st.dirty, true);
    assert.equal((await two.call('save', { rev: st.rev, slug: 'kept-land', replace: null })).ok, true);
    await until(() => !two.files().includes('.kept'), 4000);
    // deleted while it's open: it stays open, under no name, and is kept as unsaved work
    const gone = await two.call('remove', { slug: 'kept-land' });
    assert.deepEqual([gone.ok, gone.slug, gone.dirty], [true, null, true]);
    await until(() => two.files().join() === '.kept', 4000);
    assert.match((await two.call('remove', { slug: 'kept-land' })).error, /no saved map/);
  } finally { await two.close(); }
});

test('in the browser: a map out as a file and in again, and what isn’t one refused', async () => {
  const page = new Page();
  try {
    await page.start({ seed: 3 });
    const e = await page.call('edit', flagMove(await page.call('state'), 2)), file = await page.call('project');
    assert.equal(file.name, 'untitled');
    const o = await page.call('open', { what: { bytes: file.bytes, name: 'friend.glproject' }, discard: true });
    assert.equal(o.ok, true, o.error); assert.equal(o.hash, e.hash); assert.equal(o.dirty, true); assert.match(o.note, /friend\.glproject/);
    for (const bytes of [new Uint8Array(0), new Uint8Array(5000).fill(9), encodeMap({ format: 'gridline-map-project', version: 1 }), encodeMap({ hello: 1 })]) {
      const r = await page.call('open', { what: { bytes, name: 'cat.glproject' }, discard: true });
      assert.equal(r.ok, false); assert.equal(typeof r.error, 'string');
    }
    assert.equal((await page.call('state')).hash, e.hash, 'what was open still is');
  } finally { await page.close(); }
});

test('in the browser: what goes to the server is a map it takes, and a project that opens as the same map on another device', async () => {
  const page = new Page(), other = new Page();
  try {
    await Promise.all([page.start({ seed: 3 }), other.start({ seed: 1 })]);
    const e = await page.call('edit', flagMove(await page.call('state'), 2)), m = await page.call('sendable', { rev: e.rev });
    assert.equal(m.ok, true, m.error);
    assert.equal((await page.call('sendable', { rev: e.rev - 1 })).code, 'stale');
    const kept = await checkOwnMap(m.map, 'map:my-land~aaaaaaaaaa');
    assert.equal(decodeMap(kept.map).name, 'My Land');
    const o = await other.call('open', { what: { bytes: new Uint8Array(m.project), name: 'your copy on the server' }, discard: true });
    assert.equal(o.ok, true, o.error); assert.equal(o.hash, e.hash);
  } finally { await page.close(); await other.close(); }
});

test('in the browser: no room, or no database at all, is said', async () => {
  const full = new Page({ full: true }), none = new Page({ none: true });
  try {
    await Promise.all([full.start({ seed: 3 }), none.start({ seed: 3 }).then((s) => assert.equal(s.lasting, false))]);
    const st = await full.call('state'), r = await full.call('save', { rev: st.rev, slug: 'big', replace: null });
    assert.equal(r.ok, false); assert.match(r.error, /no room/);
    assert.deepEqual((await full.call('catalog')).maps, []);
    assert.equal((await none.call('edit', flagMove(await none.call('state'), 2))).ok, true, 'the editor works all the same');
  } finally { await full.close(); await none.close(); }
});

test('in the browser: the bot trial’s worker plays what it’s handed', async () => {
  const page = new Page();
  try {
    await page.start({ seed: 3 });
    const m = await page.call('trialmap', { rev: (await page.call('state')).rev, bots: 8, rounds: 1 });
    assert.equal(m.ok, true, m.error); assert.deepEqual([m.bots, m.rounds], [8, 1]);
    const { runTrial } = await import('../tools/editor/trial-run.js'), random = Math.random;
    try { const out = runTrial({ ...m, seconds: 20 }); assert.equal(out.rounds.length, 1); assert.equal(out.bots, 8); } finally { Math.random = random; }
  } finally { await page.close(); }
});

test('alike: the same map worked out by two browsers, and no other', () => {
  const m = (v, id = 1) => ({ a: [1, v], b: [{ id, x: v }], s: 'x' });
  assert.ok(alike(m(0.1), m(0.1 + 1e-15)));
  assert.ok(!alike(m(0.1), m(0.101)));
  assert.ok(!alike(m(0.1), m(0.1, 2)));
  assert.ok(!alike(m(0.1), { a: [1, 0.1], s: 'x' }));
});

test('on disk: a project handed over as a file opens unsaved, and asks before it takes a saved map’s place', () => {
  const dir = mkdtempSync(join(tmpdir(), 'gl-ed-'));
  try {
    const doc = new Doc(dir);
    doc.open({ seed: 3 });
    doc.save('land');
    const bytes = doc.project(true);
    doc.open({ bytes, name: 'land.glproject' });
    assert.ok(doc.dirty);
    assert.throws(() => doc.save('land'), (e) => e.code === 'exists');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
