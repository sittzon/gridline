// The detailed woods (public/js/wood.js, wherever the trees stand thick): it's worked out alike every time, adds nothing anyone could collide
// with or hide behind unfairly, and keeps off roads, houses and flags
import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
const root = fileURLToPath(new URL('..', import.meta.url)).replace(/\/$/, '');
registerHooks({ resolve: (s, c, next) => next(/^\/(fieldkit|shared)\//.test(s) ? pathToFileURL(root + s).href : s, c) });
const { WOOD, PLANTS, PIECES, LOW, woodPlan, woodAt, clearAt, mistNow, woodFloor, cratered, keepTrees } = await import('../public/js/wood.js');
const { readSavedMap } = await import('../server/library.js');
const { decodeMap, encodeMap } = await import('../shared/mapfile.js');
const { liveMap, deformCrater } = await import('../shared/map.js');
const log = console.log; console.log = () => {};
const opus = () => liveMap(decodeMap(readSavedMap('map:opus-crossing').bytes)), map = opus(), P = woodPlan(map); console.log = log;
const F = P.field;

test('every map but the desert\'s: all its trees, woods where they stand thick, the same on every client', async () => {
  const { generateMap } = await import('../shared/mapgen.js');
  for (const key of [3, 18, 24, 'map:coast', 'map:hillside']) {
    const data = typeof key === 'number' ? generateMap(key) : decodeMap(readSavedMap(key).bytes), m = liveMap(data), Q = woodPlan(m); assert.ok(Q, `${key}: none`);
    for (const t of [...m.trees, ...m.skirt.trees]) assert.equal(Q.look.has(t), t.type < 3, `${key}: a tree of type ${t.type}`);
    const share = Q.field.D.reduce((n, v) => n + (v > 0.5), 0) * WOOD.cell ** 2 / m.size ** 2;
    assert.ok(share > 0.08 && share < 0.45, `${key}: ${(share * 100).toFixed(0)}% of it a wood`); assert.ok(Q.pieces.length > 2000 && Q.banks.length > 3, `${key}`);
    assert.equal(Q.plants.length > 0, m.biome !== 'alpineWinter', `${key}: ferns in the snow, or none`);
    for (const h of m.hqs) assert.ok(Q.pieces.every((p) => p.name.startsWith('wd_root') || Math.hypot(p.x - h.x, p.z - h.z) > 22), `${key}: on an HQ`);
    for (const a of Q.banks) for (const b of Q.banks) assert.ok(a === b || Math.hypot(a.x - b.x, a.z - b.z) > a.r, `${key}: two banks of mist in one`);
  }
  assert.equal(woodPlan({ ...map, biome: 'desert' }), null); assert.equal(mistNow(null, { fog: 0.01 }, [0, 0, 0]).a[3], 0);
});

test('the same wood each time, on the map\'s own trees', () => {
  const Q = woodPlan(opus());
  assert.deepEqual([...Q.look.values()], [...P.look.values()]);
  assert.deepEqual(Q.plants, P.plants); assert.deepEqual(Q.pieces, P.pieces);
  const trees = [...P.look].filter(([t]) => map.trees.includes(t)), bushes = [...P.look].filter(([t]) => map.bushes.includes(t));
  assert.ok(trees.length > 800 && bushes.length > 100 && trees.length + bushes.length + map.skirt.trees.length === P.look.size, `${trees.length} trees, ${bushes.length} bushes`);
  for (const [, name] of trees) assert.ok(PLANTS[name] && !PLANTS[name].low, name);
  for (const [b, name] of bushes) { assert.match(name, /^bush_/); assert.ok(PLANTS[name].h > 1.3 && PLANTS[name].h <= 1.5); }
  const roots = P.pieces.filter((p) => p.name.startsWith('wd_root'));
  assert.equal(roots.length, trees.filter(([t]) => woodAt(F, t.x, t.z) >= 0.2).length);
});

test('what lies about keeps off roads, houses, flags and water, and on the ground', () => {
  const trees = map.trees;
  for (const p of [...P.plants, ...P.pieces]) {
    assert.ok(Math.abs(p.y - map.heightAt(p.x, p.z)) < 1e-6, `${p.name} off the ground`);
    if (p.name.startsWith('wd_root')) { assert.ok(trees.some((t) => t.x === p.x && t.z === p.z)); continue; }
    assert.ok(woodAt(F, p.x, p.z) > 0, `${p.name} outside the wood`);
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
  const B = P.banks[0], eye = [B.x, 5, B.z], at = (E, e = eye) => mistNow(P, { fog: 0.0026, golden: 0, night: 0, ...E }, e);
  const noon = at({}).a[3], dawn = at({ golden: 1 }).a[3], wet = at({ fog: 0.02 }).a[3];
  assert.ok(noon > 0 && dawn > noon * 1.5 && wet > noon * 1.5);
  assert.ok(at({}).b[2] <= 0.35);
  assert.equal(mistNow(P, { fog: 0.0026 }, eye, false).a[3], 0);
  // (from one bank to another it's gone as they change over: none jumps)
  let last = at({}), most = 0; const o = P.banks[1];
  for (let u = 0.002; u <= 1; u += 0.002) { const q = at({}, [B.x + (o.x - B.x) * u, 5, B.z + (o.z - B.z) * u]); if (q.a[0] !== last.a[0] || q.a[1] !== last.a[1]) most = Math.max(most, q.a[3], last.a[3]); last = q; }
  assert.ok(most < 0.001, `${most}`);
});

test('a shell in it: what stood there is gone, what lies at the rim comes down with the ground', () => {
  const m = opus(), Q = woodPlan(m), n = Q.plants.length + Q.pieces.length, p = Q.plants[40];
  deformCrater(m, p.x, p.z, 3, 1.2);
  const hit = cratered(Q, m, p.x, p.z, 3), all = [...Q.tiles.values()].flatMap((t) => [...t.plants, ...t.pieces]);
  assert.ok(hit.size >= 1 && hit.size <= 9); assert.ok(p.gone && !all.includes(p) && all.length < n && n - all.length < 60);
  for (const q of all) assert.ok(Math.abs(q.y - m.heightAt(q.x, q.z)) < 0.02, `${q.name} hangs over the ground`);
  assert.equal(cratered(Q, m, m.hqs[0].x, m.hqs[0].z, 3), null);
});

test('litter on its floor and nowhere else', () => {
  const S = 256, veg = new Uint8Array(S * S * 4).fill(0).map((_, i) => (i % 4 === 3 ? 255 : 0)), out = woodFloor(P, veg, S, map.size);
  let inside = 0;
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
    const x = ((i + 0.5) / S - 0.5) * map.size, z = ((j + 0.5) / S - 0.5) * map.size, o = (j * S + i) * 4;
    if (woodAt(F, x, z) <= 0) { assert.equal(out[o + 1], 0); assert.equal(out[o + 3], 255); } else inside += out[o + 1] > 60;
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
test('its files come in the middle of a battle: trees felled still lie, those alight burn on', () => {
  const tree = (o = {}) => ({ x: 0, z: 0, fallDir: 0, fallTarget: 0, fall: 0, burn: 0, fallV: 0, bounced: false, fire: null, ...o }), fire = { kind: 0, t0: 12, dur: 60, out: 0, heat: 0.7 };
  const up = tree(), down = tree({ fall: 1.5, fallTarget: 1.5, fallDir: 2, bounced: true }), going = tree({ fall: 0.4, fallTarget: 1.5, fallDir: 1, fallV: 0.9 }), alight = tree({ burn: 0.3, fire }), all = [up, down, going, alight];
  const falling = new Set([going]), before = all.map((t) => ({ ...t }));
  // (as Renderer.setFoliage does to every tree)
  keepTrees(all, falling, () => { for (const t of all) Object.assign(t, tree(), { near: false, level: 1 }); falling.clear(); });
  all.forEach((t, i) => { for (const k of Object.keys(before[i])) assert.equal(t[k], before[i][k], `${i}: ${k}`); });
  assert.equal(alight.fire, fire); assert.deepEqual([...falling], [going]);
  // (and the renderer makes its groups again that way alone: everything else that calls setFoliage has a new map or puts the trees back itself)
  const src = readFileSync(new URL('../public/js/renderer.js', import.meta.url), 'utf8');
  assert.match(src, /plantAgain\(\) \{ keepTrees\(/); for (const f of ['async takeWood(D)', 'showWood(on)']) assert.match(src.slice(src.indexOf(f), src.indexOf(f) + 1400), /this\.plantAgain\(\)/, f);
  assert.equal(src.split('this.setFoliage()').length - 1, 3);
});

test('its kinds in one list a level: each vertex where the trees\' program looks for it, a smaller kind\'s room filled with nothing', async () => {
  const { WoodField } = await import('../public/js/woodfield.js'), { openFoliage } = await import('../public/js/woodfile.js'), { TREE_VS } = await import('../public/js/shaders.js');
  const at = `${root}/public/models/wood/`, J = JSON.parse(readFileSync(`${at}foliage.json`)), b = readFileSync(`${at}foliage.bin`);
  const kinds = openFoliage(J.kinds, b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); let T = null, W = 0;
  const gl = new Proxy({}, { get: (_, k) => (k === 'texSubImage2D' ? (...a) => { if (a[8] instanceof Float32Array) { T = a[8]; W = a[4]; } } : k === 'getExtension' ? () => null : /^[A-Z]/.test(k) ? k : () => ({})) });
  const pic = { width: 2048, height: 2048 }, list = (V) => ({ verts: V, count: 0, scount: 0 });
  const F = new WoodField({ gl }, { kinds, leaves: pic, cover: J.cover, bark: [pic, pic, pic, pic], steep: [[2, 2], [2, 2], [2, 2], [2, 2]] }, list, (c, row) => new Float32Array(60).fill(row + 0.5));
  assert.equal(F.kinds.length, Object.keys(PLANTS).length); assert.ok(F.groups.length <= 4 && F.meshes.length === 5, `${F.groups.length} groups, ${F.meshes.length} lists`);
  assert.ok(F.kinds.length <= 16 && F.table.length === F.kinds.length * 9); assert.match(TREE_VS, /uKinds\[48\]/); assert.match(TREE_VS, /uMesh\.x \+ kind \* uMesh\.y \+ gl_VertexID/);
  const texel = (v, c) => { const o = ((v >> 8) * W + (v & 255) * 3 + c) * 4; return T.subarray(o, o + 4); };
  for (const k of F.kinds) k.group.meshes.forEach((m, l) => {
    if (!m) return assert.equal(k.flat, null);
    const geo = [k.near, k.less, k.flat][l], n = geo.length / 10; assert.ok(n <= m.verts);
    for (let i = 0; i < m.verts; i += i < n ? 7 : 31) {
      const v = m.mesh[0] + k.i * m.mesh[1] + i, [p, q, u] = [0, 1, 2].map((c) => texel(v, c)), g = geo.subarray(i * 10, i * 10 + 10);
      assert.deepEqual([...p.subarray(0, 3), ...q.subarray(0, 3), u[0], u[1], p[3], q[3]], i < n ? [...g] : Array(10).fill(0), `${k.name} ${l} ${i}`);
    }
    assert.deepEqual([...F.table.subarray(k.i * 9, k.i * 9 + 3)], k.col[0].map(Math.fround));
  });
  for (const k of F.kinds) assert.ok(k.group.low === !!PLANTS[k.name].low && k.group.far === (PLANTS[k.name].far || 0), k.name);
});

test('worked out as the file comes in (main.js aheadWork) it is what it is once the scenery past the edge has its place', async () => {
  const { placeScenery, settleScenery } = await import('../shared/placement.js'), { wreckCovers } = await import('../shared/wreck.js'), { generateMap } = await import('../shared/mapgen.js');
  let cut = 0, flat = 0;
  for (const key of ['map:opus-crossing', 'map:coast', 1]) {
    const data = () => liveMap(typeof key === 'number' ? generateMap(key) : decodeMap(readSavedMap(key).bytes)), log = console.log; console.log = () => {}; const early = data(), late = data(); console.log = log;
    const A = woodPlan(early);
    settleScenery(late, placeScenery(late));
    if (late.wreck) { const n = late.bushes.length; late.bushes = late.bushes.filter((b) => !wreckCovers(late.wreck, b.x, b.z, 1.5)); flat += n - late.bushes.length; }
    const B = woodPlan(late); cut += early.skirt.trees.length - late.skirt.trees.length;
    for (const k of ['field', 'plants', 'pieces', 'banks', 'tiles']) assert.deepEqual(A[k], B[k], `${key}: ${k}`);
    const at = (t) => `${t.x},${t.z},${t.seed}`, looks = new Map([...A.look].map(([t, v]) => [at(t), v]));
    for (const [t, v] of B.look) assert.equal(looks.get(at(t)), v, `${key}: a tree drawn as another`);
  }
  assert.ok(cut > 0, 'no tree made way for a showpiece: nothing tried');
});
