// The detailed wood (public/js/wood.js, one a map): it's worked out alike every time, adds nothing anyone could collide
// with or hide behind unfairly, and keeps off roads, houses and flags
import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
const root = fileURLToPath(new URL('..', import.meta.url)).replace(/\/$/, '');
registerHooks({ resolve: (s, c, next) => next(/^\/(fieldkit|shared)\//.test(s) ? pathToFileURL(root + s).href : s, c) });
const { WOODS, pickWood, PLANTS, PIECES, LOW, woodPlan, woodAt, clearAt, mistNow, woodFloor, cratered } = await import('../public/js/wood.js');
const { readSavedMap } = await import('../server/library.js');
const { decodeMap, encodeMap } = await import('../shared/mapfile.js');
const { liveMap, deformCrater } = await import('../shared/map.js');
const log = console.log; console.log = () => {};
const opus = () => liveMap(decodeMap(readSavedMap('map:opus-crossing').bytes)), map = opus(), P = woodPlan(map); console.log = log;
const W = WOODS['map:opus-crossing'];

test('every map with trees for one has one: where people come by, no more trees than a phone can draw, the same on every client', async () => {
  const { generateMap } = await import('../shared/mapgen.js');
  for (const key of [3, 10, 24, 'map:coast', 'map:twin-outlet', 'map:hillside']) {
    const data = typeof key === 'number' ? generateMap(key) : decodeMap(readSavedMap(key).bytes), m = liveMap(data), V = pickWood(m); assert.ok(V, `${key}: none`);
    const n = m.trees.filter((t) => t.type < 3 && Math.hypot(t.x - V.x, t.z - V.z) < V.r).length;
    assert.ok(n >= 55 && n <= 150, `${key}: ${n} trees`); assert.ok(m.hqs.every((h) => Math.hypot(h.x - V.x, h.z - V.z) > V.r + 20), `${key}: on an HQ`);
    assert.ok(m.flags.some((f) => Math.hypot(f.x - V.x, f.z - V.z) < 100), `${key}: out of the way`);
    const Q = liveMap(decodeMap(encodeMap(data))); deformCrater(Q, V.x, V.z, 4, 1.4); assert.deepEqual(pickWood(Q), V);   // (somebody who joins later, the ground dug since)
  }
  for (const biome of ['desert', 'alpineWinter']) assert.equal(pickWood({ ...map, biome }), null);
  assert.deepEqual(woodPlan(map).W, W); assert.equal(mistNow(null, { fog: 0.01 }).a[3], 0);
});

test('the same wood each time, on the map\'s own trees', () => {
  const Q = woodPlan(opus());
  assert.deepEqual([...Q.look.values()], [...P.look.values()]);
  assert.deepEqual(Q.plants, P.plants); assert.deepEqual(Q.pieces, P.pieces);
  const trees = [...P.look].filter(([t]) => map.trees.includes(t)), bushes = [...P.look].filter(([t]) => map.bushes.includes(t));
  assert.ok(trees.length > 80 && trees.length + bushes.length === P.look.size, `${trees.length} trees, ${bushes.length} bushes`);
  for (const [, name] of trees) assert.ok(PLANTS[name] && !PLANTS[name].low, name);
  for (const [b, name] of bushes) { assert.match(name, /^bush_/); assert.ok(PLANTS[name].h > 1.3 && PLANTS[name].h <= 1.5); }
  const roots = P.pieces.filter((p) => p.name.startsWith('wd_root'));
  assert.equal(roots.length, trees.length);
});

test('what lies about keeps off roads, houses, flags and water, and on the ground', () => {
  const trees = map.trees;
  for (const p of [...P.plants, ...P.pieces]) {
    assert.ok(Math.abs(p.y - map.heightAt(p.x, p.z)) < 1e-6, `${p.name} off the ground`);
    if (p.name.startsWith('wd_root')) { assert.ok(trees.some((t) => t.x === p.x && t.z === p.z)); continue; }
    assert.ok(woodAt(W, p.x, p.z) > 0, `${p.name} outside the wood`);
    assert.ok(clearAt(map, p.x, p.z, p.name in PIECES ? PIECES[p.name].r * p.s : 0.4), `${p.name} at ${p.x.toFixed(1)}, ${p.z.toFixed(1)}`);
  }
});

test('nothing but the undergrowth depends on the device, and that stands low', () => {
  for (const p of P.plants) assert.equal(p.rank, undefined);   // (what may hide a soldier: the same for everyone)
  for (const p of P.plants) if (/^(fern|bramble)/.test(p.name)) assert.ok(p.h <= 0.56, `${p.name} ${p.h}`);
  assert.ok(LOW <= 0.35);
  const { meshes } = JSON.parse(readFileSync(root + '/public/models/models.json', 'utf8')), most = {};
  for (const p of P.pieces) most[p.name] = Math.max(most[p.name] || 0, p.s);
  for (const [name, s] of Object.entries(most)) for (const l of ['', '_l1', '_l2']) {   // (the solid pieces, which nothing collides with: every level, at the largest it's laid)
    const m = meshes[name + l]; assert.ok(m, `${name}${l} isn't in the packs`);
    assert.ok(m.max[1] * s <= LOW + 0.005, `${name}${l}: ${(m.max[1] * s).toFixed(3)} m high`);
  }
});

test('its mist: thicker at dawn than at noon, never over its most', () => {
  const at = (E) => mistNow(P, { fog: 0.0026, golden: 0, night: 0, ...E });
  const noon = at({}).a[3], dawn = at({ golden: 1 }).a[3], wet = at({ fog: 0.02 }).a[3];
  assert.ok(noon > 0 && dawn > noon * 1.5 && wet > noon * 1.5);
  assert.ok(at({}).b[2] <= 0.35);
  assert.equal(mistNow(P, { fog: 0.0026 }, false).a[3], 0);
});

test('a shell in it: what stood there is gone, what lies at the rim comes down with the ground', () => {
  const m = opus(), Q = woodPlan(m), n = Q.plants.length + Q.pieces.length, p = Q.plants[40];
  deformCrater(m, p.x, p.z, 3, 1.2);
  assert.equal(cratered(Q, m, p.x, p.z, 3), true);
  assert.ok(!Q.plants.includes(p) && Q.plants.length + Q.pieces.length < n);
  for (const q of [...Q.plants, ...Q.pieces]) assert.ok(Math.abs(q.y - m.heightAt(q.x, q.z)) < 0.02, `${q.name} hangs over the ground`);
  assert.equal(cratered(Q, m, 150, -150, 3), false);
});

test('litter on its floor and nowhere else', () => {
  const S = 256, veg = new Uint8Array(S * S * 4).fill(0).map((_, i) => (i % 4 === 3 ? 255 : 0)), out = woodFloor(P, veg, S, map.size);
  let inside = 0;
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
    const x = ((i + 0.5) / S - 0.5) * map.size, z = ((j + 0.5) / S - 0.5) * map.size, o = (j * S + i) * 4;
    if (woodAt(W, x, z) <= 0) { assert.equal(out[o + 1], 0); assert.equal(out[o + 3], 255); } else inside += out[o + 1] > 60;
  }
  assert.ok(inside > 500); assert.equal(veg[1], 0);
});

test('its models come out of their file as they went in', async () => {
  const { packFoliage, openFoliage } = await import('../public/js/woodfile.js');
  const M = { a: { height: 9, levels: [{ offset: 0, vertices: 3 }, { offset: 30, vertices: 3 }] }, b: { height: 0.3, levels: [{ offset: 60, vertices: 6 }] } };
  const D = Float32Array.from({ length: 120 }, (_, i) => { const c = i % 10; return c < 3 ? Math.sin(i) * 9 : c < 6 ? Math.sin(i) : c < 8 ? (i < 60 ? Math.cos(i) * 5 : Math.abs(Math.cos(i))) : c === 8 ? i % 4 : Math.abs(Math.sin(i)); });
  const near = (A, B, what) => A.forEach((v, i) => assert.ok(Math.abs(v - B[i]) <= [2e-4, 2e-4, 2e-4, 4e-3, 4e-3, 4e-3, 1e-4, 1e-4, 0, 2e-3][i % 10], `${what} ${i}: ${v} for ${B[i]}`));
  const P = packFoliage(M, D), O = openFoliage(P.kinds, P.bytes.buffer);
  near(O.a.near, D.subarray(0, 30), 'a near'); near(O.a.low, D.subarray(30, 60), 'a low'); near(O.b.near, D.subarray(60, 120), 'b near'); assert.deepEqual(O.b.low, O.b.near); assert.equal(O.a.height, 9);
  // the game's own: whole, and every model a plant's
  const at = `${root}/public/models/wood/`, J = JSON.parse(readFileSync(`${at}foliage.json`)), b = readFileSync(`${at}foliage.bin`), n = Object.values(J.kinds).flatMap((K) => K.levels).reduce((s, L) => s + L.vertices, 0);
  assert.equal(b.length, n * 16); assert.equal(J.cover.length, 16); assert.deepEqual(Object.keys(J.bark).sort(), ['beech', 'birch', 'oak', 'spruce']);
  const G = openFoliage(J.kinds, b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
  for (const [name, K] of Object.entries(G)) { assert.ok(PLANTS[name], name); for (const F of [K.near, K.low]) for (let i = 0; i < F.length; i += 10) assert.ok([0, 1, 2, 3].includes(F[i + 8]) && Math.abs(Math.hypot(F[i + 3], F[i + 4], F[i + 5]) - 1) < 0.02, `${name} vertex ${i / 10}`); }
});
