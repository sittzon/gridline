// The soldiers loaded lean (phones and tablets: characters.js loadCharacters' lean, main.js leanChars): no full-detail
// level kept, the rest exactly as a full load has it - the other levels, the clips and each class's own tracks, the
// first-person stand-in arms (as a mesh of their own, the same triangles), the bones they move, the eyes' centres - and
// loadFullLevel brings the full level back to the byte.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { registerHooks } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { modelPacks } from '../server/packs.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
registerHooks({ resolve: (s, c, next) => next(/^\/(fieldkit|shared)\//.test(s) ? pathToFileURL(root + s).href : s, c) });   // (the browser's absolute imports)
const buf = (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
globalThis.window ??= globalThis;
globalThis.createImageBitmap ??= async () => ({});
const realFetch = globalThis.fetch;
const packs = new Map(modelPacks(root + '/public/models').map((d) => [d.url, d])), asked = [];
globalThis.fetch = async (u) => { asked.push(u); if (u.endsWith('.pk') && !packs.has(u)) return { ok: false, status: 404 }; const b = packs.has(u) ? Buffer.from(packs.get(u).make()) : readFileSync(root + '/public' + u); return { ok: true, json: async () => JSON.parse(b), arrayBuffer: async () => buf(b), blob: async () => ({}) }; };
const C = await import('../public/js/characters.js');
const full = await C.loadCharacters('/models/');
const lean = await C.loadCharacters('/models/', null, { lean: true });
const same = (a, b) => a.length === b.length && Buffer.compare(Buffer.from(a.buffer, a.byteOffset, a.byteLength), Buffer.from(b.buffer, b.byteOffset, b.byteLength)) === 0;

test('a lean load keeps everything but the full level, out of the file\'s buffer', () => {
  assert.equal(lean.lean, true);
  for (const [name, F] of Object.entries(full.classes)) {
    const L = lean.classes[name];
    assert.ok(!L.lods[0].verts && L.lods[0].at, `${name}: no full level`);
    assert.equal(L.lods[0].count, F.lods[0].count);
    for (let k = 1; k < F.lods.length; k++) {
      assert.ok(same(L.lods[k].verts, F.lods[k].verts) && same(L.lods[k].idx, F.lods[k].idx), `${name} level ${k}`);
      assert.equal(L.lods[k].verts.byteLength, L.lods[k].verts.buffer.byteLength, `${name} level ${k}: a buffer of its own`);
    }
    assert.deepEqual([...L.armBones], [...F.armBones], `${name}: the arms' bones`);
    assert.deepEqual(L.eyes.map((e) => [...e]), F.eyes.map((e) => [...e]), `${name}: the eyes`);
    for (const [cn, clip] of Object.entries(F.clips)) assert.ok(same(L.clips[cn].data, clip.data), `${name} ${cn}`);
  }
  for (const c of Object.values(lean.clips)) assert.equal(c.data.byteLength, c.data.buffer.byteLength, 'shared clips: buffers of their own');
});

test('the lean stand-in arms are the full load\'s triangles on vertices of their own', () => {
  for (const [name, F] of Object.entries(full.classes)) {
    const A = lean.classes[name].arms, B = F.arms, V = F.lods[0].verts;
    assert.equal(A.count, B.count);
    for (let t = 0; t < B.count; t++) {
      const a = A.idx[t] * 32, b = B.idx[t] * 32;
      assert.ok(same(A.verts.subarray(a, a + 32), V.subarray(b, b + 32)), `${name}: vertex ${t}`);
    }
  }
});

test('loadFullLevel brings each class\'s full level back to the byte', async () => {
  const got = await C.loadFullLevel(lean);
  assert.deepEqual(got.sort(), Object.keys(full.classes).sort());
  for (const [name, F] of Object.entries(full.classes)) {
    const L = lean.classes[name].lods[0];
    assert.ok(same(L.verts, F.lods[0].verts) && same(L.idx, F.lods[0].idx), name);
    assert.equal(L.count, F.lods[0].count);
  }
  assert.deepEqual(await C.loadFullLevel(lean), [], 'nothing left to load');
});

// ---- as the server sends them (server/packs.js, shared/charpack.js) ----
const near = (a, b, what) => {   // the same vertices but for the positions, within 0.02 mm
  assert.equal(a.length, b.length, what);
  const A = new DataView(a.buffer, a.byteOffset, a.byteLength), B = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let worst = 0;
  for (let o = 0; o < a.length; o += 32) {
    for (let k = 0; k < 12; k += 4) worst = Math.max(worst, Math.abs(A.getFloat32(o + k, true) - B.getFloat32(o + k, true)));
    for (let k = 12; k < 32; k++) if (a[o + k] !== b[o + k]) assert.fail(`${what}: vertex ${o / 32} byte ${k}`);
  }
  assert.ok(worst < 2e-5, `${what}: ${worst} m off`);
};

test('the packed soldiers are the plain file\'s: the levels, the clips, the eyes, and the full level when asked for', async () => {
  asked.length = 0;
  const P = await C.loadCharacters('/models/', null, { packed: true });
  assert.ok(P.lean && asked.includes('/models/characters-core.pk') && !asked.some((u) => /characters\.bin|characters-full/.test(u)), 'the core alone');
  for (const [name, F] of Object.entries(full.classes)) {
    const L = P.classes[name];
    assert.ok(!L.lods[0].verts, `${name}: no full level yet`);
    for (let k = 1; k < F.lods.length; k++) { near(L.lods[k].verts, F.lods[k].verts, `${name} level ${k}`); assert.ok(same(L.lods[k].idx, F.lods[k].idx)); assert.equal(L.lods[k].body, F.lods[k].body); }
    for (const [cn, clip] of Object.entries(F.clips)) { assert.ok(same(L.clips[cn].data, clip.data), `${name} ${cn}`); assert.equal(L.clips[cn].speed, clip.speed); }
    F.eyes.forEach((e, i) => e.forEach((x, k) => assert.ok(Math.abs(x - L.eyes[i][k]) < 1e-5, `${name}: the eyes`)));
    assert.ok(L.arms.count > 1000 && L.arms.verts, `${name}: stand-in arms`);
    for (const j of F.armBones) assert.ok(L.armBones.includes(j), `${name}: arm bone ${j}`);
    const own = await C.loadArmsMesh(F.fp), sent = await C.loadArmsMesh(L.fp);
    near(sent.verts, own.verts, `${name} first-person arms`); assert.ok(same(sent.idx, own.idx));
  }
  const each = [];
  assert.deepEqual((await C.loadFullLevel(P, (n) => { each.push(n); })).sort(), Object.keys(full.classes).sort());
  assert.equal(each.length, 6);
  for (const [name, F] of Object.entries(full.classes)) { near(P.classes[name].lods[0].verts, F.lods[0].verts, name); assert.ok(same(P.classes[name].lods[0].idx, F.lods[0].idx)); }
});

test('with no packs the plain files are read', async () => {
  packs.clear();
  const warn = console.warn; console.warn = () => {};
  const P = await C.loadCharacters('/models/', null, { packed: true }).finally(() => { console.warn = warn; });
  for (const [name, F] of Object.entries(full.classes)) assert.ok(same(P.classes[name].lods[0].verts, F.lods[0].verts), name);
});

test.after(() => { globalThis.fetch = realFetch; });
