// The soldiers' full-size maps on a desktop, fetched last (characters.js due, charmaps.js, texcompress-worker.js,
// server/packs.js): the soldiers come in on the half-size files alone, the full ones only after `due`, and maps the
// browser keeps from an earlier load are used by the hash the server sends, nothing fetched for them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { registerHooks } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { modelPacks } from '../server/packs.js';
import { openPack } from '../fieldkit/assets/meshpack.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..'), models = root + '/public/models';
registerHooks({ resolve: (s, c, next) => next(/^\/(fieldkit|shared)\//.test(s) ? pathToFileURL(root + s).href : s, c) });   // (the browser's absolute imports)
globalThis.window ??= globalThis;
const packs = new Map(modelPacks(models).map((d) => [d.url, d]));
const core = Buffer.from(packs.get('/models/characters-core.pk').make());
const man = JSON.parse(readFileSync(models + '/characters.json', 'utf8')), classes = Object.values(man.classes);
const FULL = classes.flatMap((c) => [c.albedo, c.normal]), HALF = classes.flatMap((c) => [c.albedoSmall, c.normalSmall]);
const sha = (f) => createHash('sha256').update(readFileSync(`${models}/${f}`)).digest('hex');

let asked = [];
const served = (u) => (u === '/models/characters-core.pk' ? core : packs.has(u) ? Buffer.from(packs.get(u).make()) : readFileSync(root + '/public' + u));
const realFetch = globalThis.fetch;
globalThis.fetch = async (u) => {
  asked.push(u);
  const b = served(u);
  return { ok: true, status: 200, json: async () => JSON.parse(b), blob: async () => new Blob([b]), arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) };
};
test.after(() => { globalThis.fetch = realFetch; });
const maps = () => asked.filter((u) => /\.webp$/.test(u)).map((u) => u.replace('/models/', '')).sort();

test('the server sends every full-size map\'s hash with the soldiers, and makes them again when a map changes', async () => {
  const { maps: sent } = openPack(core.buffer.slice(core.byteOffset, core.byteOffset + core.byteLength)).head;
  assert.deepEqual(Object.keys(sent).sort(), [...FULL].sort());
  for (const f of FULL) assert.equal(sent[f], sha(f), f);
  for (const f of FULL) assert.ok(packs.get('/models/characters-core.pk').from.includes(`${models}/${f}`), `${f}: watched`);
});

test('with `due` the soldiers load on the half-size maps alone; each full one is fetched as it is finished', async () => {
  globalThis.createImageBitmap = async (b) => ({ bytes: b.size, close() {} });
  const C = await import('../public/js/characters.js');
  // no worker (a device without a compressed format)
  asked = [];
  const due = Promise.resolve(), P = await C.loadCharacters('/models/', null, { packed: true, due });
  assert.equal(P.due, due);
  assert.deepEqual(maps(), [...HALF].sort(), 'the half-size files, nothing else');
  asked = [];
  const a = await P.classes.medic.albedo.take(), big = await a.finish();
  assert.deepEqual(maps(), [man.classes.medic.albedo]);
  assert.equal(big.bytes, readFileSync(`${models}/${man.classes.medic.albedo}`).length);
  assert.equal(big.finish, undefined, 'finished once');
  // by way of the worker: the half-size file and the hash go with it
  const calls = [];
  await C.loadCharacters('/models/', null, { packed: true, due, maps: { load: async (url, o) => { calls.push([url, o]); return {}; } } });
  assert.equal(calls.length, 12);
  for (const [url, { small, hash }] of calls) { const f = url.replace('/models/', ''); assert.equal(small, '/models/' + HALF[FULL.indexOf(f)]); assert.equal(hash, sha(f)); }
  // without `due`, and on a phone (small): as they were
  asked = []; await C.loadCharacters('/models/', null, { packed: true });
  assert.deepEqual(maps(), [...FULL].sort());
  asked = []; const S = await C.loadCharacters('/models/', null, { packed: true, small: true, due });
  assert.deepEqual(maps(), [...HALF].sort());
  assert.equal((await S.classes.medic.albedo.take()).finish, undefined, 'nothing more to fetch');
});

test('the worker: kept maps are known by their hash and nothing is fetched; the rest draw half-size until encoded', async () => {
  // a picture is as many texels a side as its file's name says; read back as a flat grey
  const kept = new Map(), replies = new Map();
  globalThis.caches = { open: async () => ({ match: async (k) => kept.get(k)?.clone(), put: async (k, r) => void kept.set(k, r), delete: async (k) => kept.delete(k.url ? new URL(k.url).pathname : k), keys: async () => [...kept.keys()].map((k) => ({ url: 'http://x' + k })) }) };
  globalThis.self = { crypto: globalThis.crypto, postMessage: (m) => replies.get(m.id)(m) };
  const files = { '/a.webp': 'full 16', '/a_1k.webp': 'half 8', '/b.webp': 'full b 16', '/b_1k.webp': 'half b 8' };
  let got = [];
  const was = globalThis.fetch;
  globalThis.fetch = async (u, o) => { got.push([u, o?.priority]); return files[u] ? new Response(files[u]) : { ok: false, status: 404 }; };
  globalThis.createImageBitmap = async (b) => { const n = Number((await b.text()).match(/\d+$/)[0]); return { width: n, height: n, close() {} }; };
  const gl = new Proxy({ readPixels: (x, y, w, h, f, t, out) => out.fill(128), isContextLost: () => false, getError: () => 0 }, { get: (o, k) => o[k] ?? (() => ({})) });
  globalThis.OffscreenCanvas = class { getContext() { return gl; } };
  await import('../public/js/texcompress-worker.js');
  let id = 0;
  const ask = (m) => new Promise((r) => { replies.set(++id, r); globalThis.self.onmessage({ data: { id, fmt: 'bc7', ...m } }); });
  const hex = (s) => createHash('sha256').update(s).digest('hex'), A = { op: 'load', url: '/a.webp', small: '/a_1k.webp', hash: hex(files['/a.webp']) };
  try {
    const first = await ask(A);
    assert.deepEqual(got.map(([u]) => u), ['/a_1k.webp'], 'only the half-size file');
    assert.deepEqual([first.img.fmt, first.img.width, first.img.levels.length], ['rgba', 8, 4], 'at its own size, with its mips');
    got = [];
    const enc = await ask({ op: 'encode', url: '/a.webp' });
    assert.deepEqual(got, [['/a.webp', 'low']]);
    assert.equal(enc.key, first.key, 'kept under the hash the server sent');
    assert.deepEqual([enc.img.fmt, enc.img.width], ['bc7', 16]);
    got = [];
    const again = await ask(A);
    assert.deepEqual(got, [], 'nothing fetched');
    assert.deepEqual([again.img.fmt, again.img.width, again.key], ['bc7', 16, first.key]);
    assert.deepEqual([...again.img.levels[0].data], [...enc.img.levels[0].data]);
    // pruned: what's used and what the build still has (by its hash alone) stays, the rest goes
    const gone = first.key.replace(/[0-9a-f]+$/, hex('an old build'));
    kept.set(gone, new Response('x'));
    await ask({ op: 'prune', keys: ['/charmaps/other'], hashes: [hex(files['/a.webp'])] });
    assert.deepEqual([kept.has(first.key), kept.has(gone)], [true, false]);
    // no hash (a server without packs): the full file tells, and is halved itself
    const none = await ask({ op: 'load', url: '/b.webp', small: '/b_1k.webp' });
    assert.deepEqual(got.map(([u]) => u), ['/b.webp']);
    assert.deepEqual([none.img.fmt, none.img.width], ['rgba', 8]);
    // a map since replaced: not the kept one
    got = [];
    assert.equal((await ask({ ...A, hash: hex('another') })).img.fmt, 'rgba');
    assert.deepEqual(got.map(([u]) => u), ['/a_1k.webp']);
    // a half-size file that isn't there: an error, and the page takes the picture itself
    assert.match((await ask({ op: 'load', url: '/a.webp', small: '/gone.webp', hash: hex('x') })).error, /gone\.webp 404/);
  } finally { globalThis.fetch = was; }
});

test('a map to draw with never waits for the ones to be encoded: at most for the one being made', async () => {
  const { CharMaps } = await import('../public/js/charmaps.js'), real = globalThis.Worker, order = [], sleep = (ms) => new Promise((r) => setTimeout(r, ms)); let w;
  // a worker that takes one job at a time, as the real one: 5 ms to load a map, 150 to encode one
  globalThis.Worker = class {
    constructor() { w = this; this.turn = Promise.resolve(); }
    postMessage(m) { this.turn = this.turn.then(async () => { if (this.gone) return; order.push(`${m.op} ${m.url}`); await sleep(m.op === 'encode' ? 150 : 5); if (!this.gone) this.onmessage({ data: { id: m.id, key: m.url, img: { fmt: m.op === 'encode' ? 'bc7' : 'rgba' } } }); }); }
    terminate() { this.gone = true; }
  };
  try {
    const m = new CharMaps('bc7'), first = await Promise.all(['a', 'b', 'c'].map((u) => m.load(u))), done = first.map((i) => i.finish());
    while (order.at(-1) !== 'encode a') await sleep(5);
    // a sheet asked for in play while the first is being encoded: its two maps, one when the other is in
    await m.load('late albedo'); await m.load('late normal');
    assert.deepEqual(order, ['load a', 'load b', 'load c', 'encode a', 'load late albedo', 'load late normal'], 'before the two left to encode');
    assert.deepEqual((await Promise.all(done)).map((i) => i.fmt), ['bc7', 'bc7', 'bc7']);
    assert.deepEqual(order.slice(6), ['encode b', 'encode c']); assert.equal(m.stats.encoded, 3);
    // one that fails takes the held ones with it, and the next ask has a worker again
    const [x, y] = [(await m.load('d')).finish(), (await m.load('e')).finish()], both = Promise.allSettled([x, y]);
    w.onerror({ message: 'out of memory' });
    assert.deepEqual((await both).map((r) => r.reason?.message), ['out of memory', 'out of memory']);
    assert.equal((await (await m.load('f')).finish()).fmt, 'bc7'); m.stop();
  } finally { globalThis.Worker = real; }
});

test('a full-size map goes up in pieces of whole rows, none over the most a frame takes, and all of it', async () => {
  const { mapPieces } = await import('../public/js/renderer.js');
  for (const [size, tall, per, most] of [[2048, 4, 16, 512 * 1024], [2048, 1, 4, 512 * 1024], [768, 4, 16, 100000], [2048, 4, 16, Infinity], [5, 4, 16, 1]]) {
    const levels = []; for (let w = size; ; w = Math.max(1, w >> 1)) { const n = tall === 4 ? Math.ceil(w / 4) ** 2 * per : w * w * per; levels.push({ w, h: w, data: Uint8Array.from({ length: n }, (_, i) => i * 7 + w) }); if (w === 1) break; }
    const rows = levels.map(() => 0), got = levels.map(() => []);
    for (const p of mapPieces(levels, tall, most)) {
      assert.equal(p.y, rows[p.i]); assert.equal(p.y % tall, 0); assert.equal(p.w, levels[p.i].w); rows[p.i] += p.h; got[p.i].push(p.data);
      if (most > 1 && tall === 4) assert.ok(p.data.length <= most, `${p.data.length}`);
      assert.ok(p.h % tall === 0 || p.y + p.h === levels[p.i].h, 'a part block only at the edge');
    }
    levels.forEach((l, i) => { assert.equal(rows[i], l.h); assert.ok(Buffer.concat(got[i]).equals(Buffer.from(l.data)), `level ${i}`); if (most === Infinity) assert.equal(got[i].length, 1); });
  }
});

test('a compressed map goes up level by level on Direct3D, in pieces elsewhere', async () => {
  const { mapPieces, sliceOf } = await import('../public/js/renderer.js'), levels = [2048, 1024, 512, 4, 1].map((s) => ({ w: s, h: s, data: new Uint8Array(Math.max(1, s / 4) ** 2 * 16) }));
  const whole = [...mapPieces(levels, 4, sliceOf(true, true))];
  assert.equal(whole.length, levels.length); whole.forEach((p, i) => { assert.equal(p.data, levels[i].data); assert.deepEqual([p.i, p.y, p.w, p.h], [i, 0, levels[i].w, levels[i].h]); });
  assert.equal([...mapPieces(levels, 4, sliceOf(false, true))].filter((p) => p.i === 0).length, 8);
  assert.equal(sliceOf(true, false), sliceOf(false, true), 'plain texels in pieces there too');
});

test('the graphics\' name is asked once a context, and again if it was lost then', async () => {
  const { noTaa } = await import('../public/js/renderer.js'), { gpuString, gpuName } = await import('../fieldkit/quality/profile.js');
  const make = (lost) => { const gl = { asked: 0, lost, RENDERER: 1, isContextLost: () => gl.lost, getExtension: () => null, getParameter: () => { gl.asked++; return gl.lost ? null : 'ANGLE (NVIDIA GeForce GTX 1080 Direct3D11)'; } }; return gl; };
  const gl = make(false); for (let i = 0; i < 5; i++) assert.ok(noTaa(gl)); assert.ok(gpuName(gl).includes('GTX 1080')); assert.equal(gl.asked, 1);
  const g = make(true); gpuString(g); g.lost = false; assert.ok(noTaa(g)); assert.ok(noTaa(g)); assert.equal(g.asked, 2);
  assert.equal(gpuString(null), '');
});
