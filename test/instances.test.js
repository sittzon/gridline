// What the frame's drawing is counted with: the instance writers (ShapeWriter in public/js/models.js), whose arrays are
// made as they fill, the GPU's lists they go to (ShapeLists in public/js/renderer.js), each made when a frame first has
// something for it, and how much of the screen the soft smoke covers (softCoverage in public/js/renderer.js), which
// decides whether it's drawn at half the resolution.
import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
const root = fileURLToPath(new URL('..', import.meta.url)).replace(/\/$/, '');
registerHooks({ resolve: (s, c, next) => next(/^\/(fieldkit|shared)\//.test(s) ? pathToFileURL(root + s).href : s, c) });   // (the browser's absolute imports)
globalThis.window ??= globalThis;
const { ShapeWriter, fitBucket } = await import('../public/js/models.js'), { softCoverage, ShapeLists, Renderer, BOX_STRIDE, PART_STRIDE, QUALITY, RELIEF, withRelief } = await import('../public/js/renderer.js');
const { mat4 } = await import('../fieldkit/core/math.js');

const I = mat4.identity(mat4.create()), COL = [0.1, 0.2, 0.3];
test('instance writers: nothing held until written to, everything written kept as they grow, never past the cap', () => {
  const w = new ShapeWriter([40, 8], 20);
  w.bucket(300);
  assert.equal(w.buckets.length, 301);
  assert.equal(w.buckets.reduce((s, b) => s + b.data.length, 0), 0, 'a high mesh number makes no arrays');
  for (let i = 0; i < 60; i++) { w.box(I, i, 0, 0, 1, 1, 1, COL, 5); w.box(I, i, 0, 0, 1, 1, 1, COL, 5, 300); w.rod(i, 0, 0, i, 1, 0, 0.1, COL, 6, 1); }
  assert.deepEqual([w.buckets[0].n, w.buckets[300].n, w.buckets[1].n], [40, 20, 8], 'as many as each holds');
  for (const k of [0, 300]) { const b = w.buckets[k]; assert.equal(b.data.length, b.cap * BOX_STRIDE); for (let i = 0; i < b.n; i++) assert.equal(b.data[i * BOX_STRIDE + 12], i, `instance ${i} of ${k}`); }
  w.reset();
  assert.equal(w.buckets[0].n, 0);
  const d = w.buckets[0].data; w.box(I, 1, 0, 0, 1, 1, 1, COL, 5);
  assert.equal(w.buckets[0].data, d, 'the next frame writes into the same array');
  const b = w.bucket(7); fitBucket(b, 13);
  assert.ok(b.data.length >= 13 * BOX_STRIDE); fitBucket(b, 500);
  assert.equal(b.data.length, 20 * BOX_STRIDE, 'no more than its cap');
});

// a camera at the origin looking along -z, 60 degrees high, 16:9
const FOV = Math.PI / 3, HW = 9 / 16, V = mat4.create(), view = mat4.create(), proj = mat4.create();
mat4.perspective(proj, FOV, 1 / HW, 0.06, 1500); mat4.lookAt(view, [0, 0, 0], [0, 0, -1], [0, 1, 0]); mat4.multiply(V, proj, view);
const cover = (puffs, cap = 0) => {
  const d = new Float32Array(puffs.length * PART_STRIDE);
  puffs.forEach(([x, y, z, r, o = {}], i) => { d.set([x, y, z, r], i * PART_STRIDE); d[i * PART_STRIDE + 11] = o.screen ? -1 : 0; d[i * PART_STRIDE + 15] = o.add ? 1 : 0; });
  return [...softCoverage(d, puffs.length, V, [0, 0, 0], 1 / Math.tan(FOV / 2), HW, 0.06, cap)];
};
const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} against ${b}`);
test('a tapered box is written twice, the second time for its other three faces (BOX_VS uCorner)', () => {
  const w = new ShapeWriter([3, 8], 20), at = (i, k) => w.buckets[0].data[i * BOX_STRIDE + k];
  w.box(I, 1, 0, 0, 1, 1, 1, COL, 5); w.box(I, 2, 0, 0, 1, 1, 1, COL, 5, 0, 0.5, 0);
  assert.deepEqual([w.n, at(0, 15), at(1, 15), at(2, 15), at(2, 12), at(2, 3), at(2, 19)], [3, 1, 1, -1, 2, 0.5, 5]);
  w.reset(); w.box(I, 1, 0, 0, 1, 1, 1, COL, 5, 1, 0.5, 0.5);
  assert.deepEqual([w.n, w.buckets[1].n], [0, 1], 'only a box');
});

test('shape lists: made when a frame first has something for them, drawn in the shapes\' order, emptied when it has nothing', () => {
  const made = [], sent = [];
  const L = new ShapeLists((k, n) => { if (k === 9) return null; made.push([k, n]); return { shape: k, count: 0 }; });
  const send = (t, data, n) => { sent.push([t.shape, data, n]); t.count = Math.min(n, 3); };
  const w = (o) => Array.from({ length: 12 }, (_, k) => ({ data: 'd' + k, n: o[k] || 0 }));
  const on = () => L.on.map((t) => [t.shape, t.count]);
  L.fill(w({}), send);
  assert.deepEqual([made, sent, on()], [[], [], []], 'an empty frame makes nothing');
  L.fill(w({ 7: 2, 1: 5 }), send);
  assert.deepEqual(made, [[1, 5], [7, 2]]); assert.deepEqual(sent, [[1, 'd1', 5], [7, 'd7', 2]]); assert.deepEqual(on(), [[1, 3], [7, 2]]);
  L.fill(w({ 7: 1, 4: 1, 9: 1 }), send);   // (9: a shape that isn't here, as after a lost context)
  assert.deepEqual(made, [[1, 5], [7, 2], [4, 1]], 'a list is made once'); assert.deepEqual(on(), [[4, 1], [7, 1]]);
  assert.equal(L.at.get(1).count, 0, 'one with nothing this frame is empty');
  L.fill([undefined, { data: 'x', n: 1 }], send);   // (fewer shapes than before: the writers' buckets grow as they're used)
  assert.deepEqual(on(), [[1, 1]]); assert.equal(L.at.get(7).count, 0);
  L.fill(null, send);
  assert.deepEqual(on(), []); assert.equal(L.at.get(1).count, 0);
});

test('smoke coverage: a puff counts for the part of it on screen', () => {
  const k = 1 / Math.tan(FOV / 2), r = 1, z = 20, ry = r * k / z;
  const one = cover([[0, 0, -z, r]]);
  near(one[0], Math.PI * ry * ry * HW / 4, 1e-6, 'a puff ahead: its disc over the screen');
  near(one[3], ry * HW, 1e-6, 'and its box'); near(one[4], ry, 1e-6, 'and its box');
  assert.equal(cover([[0, 0, 5, 2]])[0], 0, 'behind the camera');
  // a tall column's puffs to the side, their depth less than their size: each had counted as the whole screen
  assert.equal(cover([[-300, 40, -20, 60], [-300, 80, -30, 60], [250, 0, -5, 50]])[0], 0, 'out of view to the side');
  near(cover([[0, 0, -2, 40]])[0], Math.PI / 4, 1e-6, 'all round the camera: the whole screen');
  const half = cover([[0, 0, -z, r], [0, 0, -z, r, { add: true }]]);
  near(half[0], one[0], 1e-6, 'flames and glows aren\'t soft smoke');
  // half of one off the left edge
  const edge = -z / k / HW, e = cover([[edge, 0, -z, r]]);
  near(e[0], one[0] / 2, 1e-4, 'half off the edge'); near(e[1], -1, 1e-6, 'its box ends at the edge');
});
test('smoke coverage: the relief\'s size cap as the shader applies it, never on a smoke grenade\'s screen', () => {
  const p = [0, 0, -2, 4], full = cover([p])[0];
  near(cover([p], 0.3)[0], cover([[0, 0, -2, 0.6]])[0], 1e-6, 'at most the cap times its distance');
  near(cover([[...p, { screen: true }]], 0.3)[0], full, 1e-6, 'a screen whole');
});

test('the shadow map: what can cast into it comes first in a list, everything still in it', () => {
  // the light straight down over (0, 0), its square 72 m either way
  const R = 72, vp = new Float32Array(16); vp[0] = 1 / R; vp[9] = 1 / R; vp[15] = 1;   // (x and z of the world across the map)
  const r = Object.assign(Object.create(Renderer.prototype), { lightVP: vp, lightVPPrev: vp, shadowMatPrev: vp, shadowRect: [0, 0, R], shadowFade: 1, shadowFadeAt: -1, time: 100, shapeRadius: [] });
  const w = new ShapeWriter([64], 20), xs = [0, 200, 30, -300, 71, 75, 90, -72.4, 5];
  for (const x of xs) w.box(I, x, 0, 0, 1, 1, 1, COL, 5);
  const b = w.buckets[0], k = r.castersFirst({ shape: 0, max: 64 }, b.data, b.n), at = [...Array(b.n)].map((_, i) => +b.data[i * BOX_STRIDE + 12].toFixed(1));
  assert.equal(k, 5);
  assert.deepEqual(at.slice(0, k), [0, 30, 71, -72.4, 5], 'those inside its square or across its edge, in their own order');
  assert.deepEqual(at.slice(k), [200, -300, 75, 90], 'then the others, in theirs');
  // the last light's map still fading out: its square counts too
  const old = vp.slice(); old[12] = -200 / R;
  Object.assign(r, { lightVPPrev: old, shadowFadeAt: 99.9, shadowFadeLen: 1 });
  assert.equal(r.castersFirst({ shape: 0, max: 64 }, b.data, b.n), 6, 'the one at 200 m');
  // a long thing reaching in from outside
  r.shadowFadeAt = -1; w.reset(); w.box(I, 90, 0, 0, 60, 1, 1, COL, 5);
  assert.equal(r.castersFirst({ shape: 0, max: 64 }, b.data, b.n), 1);
});

test('trees change mesh and come in little by little: never more than a share of one in a frame', () => {
  const real = performance.now, tree = (x, z) => ({ x, y: 0, z, h: 11, r: 3, seed: 0.5, sy: 1, sxz: 1, fall: 0, fallDir: 2.5 }), many = [...Array(200)].map((_, i) => tree(((i * 37) % 160) - 80, -8 - i * 2.8));
  const mesh = () => ({ data: new Float32Array(many.length * 8), count: 0 }), f = { type: 0, list: many, meshes: [mesh(), mesh(), mesh()] };
  let turned = false, now = 1000;
  const r = Object.assign(Object.create(Renderer.prototype), { gl: { bindBuffer() {}, bufferSubData() {} }, h: 555, cam: { fov: 1.1 }, camPos: [0, 1.7, 0], overhead: 0, foliage: [f],
    q: { lodDist: 13.5, treeDist: 440, bushDist: 105, treeTiny: 100 }, landHides: () => false, sphereInside: () => false, sphereVisible: (x) => !turned || x > -20 });
  Object.defineProperty(r, 'planes', { get: () => turned ? [1, 0, 0, 20 - (11 * 0.6 + 3), ...Array(20).fill(0)] : Array(24).fill(0) });   // (turned: only what stands past x -20)
  // each tree's share in the three meshes (near, low-card, its picture), as TREE_VS reads it
  const frame = () => { now += 33; r.cullFoliageMain(); const S = new Map(); f.meshes.forEach((m, k) => { for (let i = 0; i < m.count; i++) { const o = i * 8, id = `${m.data[o].toFixed(2)} ${m.data[o + 2].toFixed(2)}`; (S.get(id) || S.set(id, [0, 0, 0]).get(id))[k] = 1 - m.data[o + 7]; } }); return S; };
  performance.now = () => now;
  try {
    let last = frame(), swaps = 0, edge = 0, whole = 0; let far = 0; const near = [...last.values()].filter((q) => q[0]).length, some = (q) => q.filter(Boolean).length;
    assert.equal(near, 28, 'a light phone step still has 28 trees in full, at once in the first frame');
    assert.ok([...last.values()].every((q) => some(q) === 1), 'each in one mesh');
    for (let i = 0; i < 400; i++) {
      r.camPos[2] -= 0.3; if (i % 60 === 0) turned = !turned;   // walking on, and looking aside and back
      const S = frame(); whole += f.cells.filter((c) => c.quick === r.folFrame).length;
      for (const [id, q] of S) {
        const w = last.get(id), all = Math.max(...q), d = Math.hypot(+id.split(' ')[0] - r.camPos[0], +id.split(' ')[1] - r.camPos[2]);
        if (!w) { if (!turned && i % 60) { edge++; assert.ok(all < 0.35, `${id} came in ${(all * 100).toFixed(0)}% whole`); } continue; }
        for (const k of [0, 1, 2]) assert.ok(Math.abs(q[k] - w[k]) < 0.2, `${id}: ${w} -> ${q}`);
        if (d > 230) { far++; assert.ok(!q[0] && !q[1], `${id}: ${d | 0} m off a picture`); }
if (some(q) > 1) { swaps++; assert.equal(some(q), 2); if (d < 340) assert.ok(all > 0.8 && q[0] + q[1] + q[2] > 0.99, `${id}: thinner while it changes, ${q}`); }
      }
      last = S;
    }
    assert.ok(swaps > 200 && edge > 5 && far > 1000, `${swaps} frames of changing, ${edge} come in, ${far} far off`);
    assert.ok(whole > 1000, `${whole} cells of far trees laid whole`);
    // a cell with a burnt tree in it is gone through tree by tree, wherever it stands
    { const c = f.cells.find((q) => q.quick === r.folFrame), b = c.list[0]; b.burn = 1; r.treeTouched(b); const S = frame(); assert.notEqual(c.quick, r.folFrame); const q = S.get(`${b.x.toFixed(2)} ${b.z.toFixed(2)}`); assert.ok(q && q[1] > 0 && q[1] < 0.2, `it turns from a picture into a mesh little by little: ${q}`); last = S; }
    // a slow frame moves it no further than 50 ms of it; a felled tree is whole in the near mesh at once, with the way it falls
    now += 5000; const t = many.find((q) => { const c = q.cell, j = c.list.indexOf(q); return !c.near[j] && c.seen[j] === r.folFrame; }); t.fall = 0.1; r.treeTouched(t); const S = frame();
    for (const [id, q] of S) { const w = last.get(id); if (w && id !== `${t.x.toFixed(2)} ${t.z.toFixed(2)}`) assert.ok(Math.abs(q[0] - w[0]) < 0.2); }
    const at = [...Array(f.meshes[0].count)].findIndex((_, i) => f.meshes[0].data[i * 8] === Math.fround(t.x) && f.meshes[0].data[i * 8 + 2] === Math.fround(t.z));
    assert.ok(at >= 0); assert.equal(f.meshes[0].data[at * 8 + 7], 2.5);
  } finally { performance.now = real; }
});

test('groups of trees that share their lists (a detailed wood\'s): every tree in them once with its kind, each list sent once', () => {
  const mk = (n, kind, x0) => [...Array(n)].map((_, i) => ({ x: x0 + (i % 10) * 3, y: 0, z: -10 - Math.floor(i / 10) * 6, h: 11, r: 3, seed: 0.25, sy: 1, sxz: 1, fall: 0, fallDir: 0, burn: 0, kind }));
  const mesh = () => ({ data: new Float32Array(200 * 8), count: 0, scount: 0, shadow: {} }), L = [mesh(), mesh(), mesh()], sent = [];
  const a = { type: 1, wood: true, list: mk(60, 3, -20), meshes: L }, b = { type: 1, wood: true, far: 75, list: mk(40, 12, 15), meshes: L }; b.list[5].burn = 1;
  const r = Object.assign(Object.create(Renderer.prototype), { gl: {}, h: 800, cam: { fov: 1.1 }, camPos: [0, 1.7, 0], overhead: 0, foliage: [a, b], planes: Array(24).fill(0),
    q: { lodDist: 65, treeDist: 440, bushDist: 190, treeTiny: 80 }, landHides: () => false, sphereInside: () => true, sphereVisible: () => true, sendOver(o, D, n) { sent.push([o, n]); } });
  r.cullFoliageMain();
  const got = new Map(); for (const m of L) for (let i = 0; i < m.count; i++) { const w = m.data[i * 8 + 3], k = `${Math.floor(w) >> 4} ${m.data[i * 8]} ${m.data[i * 8 + 2]}`; assert.ok(Math.abs(w % 1 - 0.25) < 1e-4); got.set(k, (got.get(k) || 0) + 1); }
  assert.equal(got.size, 60 + b.list.filter((t) => Math.hypot(t.x, t.z) < 75).length); assert.ok([...got.values()].every((n) => n === 1));
  assert.deepEqual(sent, L.filter((m) => m.count).map((m) => [m, m.count * 8]));
  sent.length = 0; r.cullFoliage('shadow', 0, 0, 500);
  assert.equal(L[1].scount, 100); assert.deepEqual(sent, [[L[1].shadow, 800]]); assert.equal(L[0].scount, 0);
  const burnt = [...Array(100)].map((_, i) => L[1].data[i * 8 + 3]).filter((w) => (Math.floor(w) & 15) === 15); assert.deepEqual(burnt.map((w) => Math.floor(w) >> 4), [12]);
});

test('plants without a picture (a wood\'s undergrowth): cells of them copied at their light mesh, each in view once, whole or with its share at the edge, and near again as one walks up', () => {
  const real = performance.now, mesh = () => ({ data: new Float32Array(3000 * 8), count: 0, scount: 0, shadow: {} }), L = [mesh(), mesh(), null]; let now = 1000;
  const list = [...Array(2400)].map((_, i) => ({ x: (i % 60) * 2 - 60, y: 0, z: -Math.floor(i / 60) * 3, h: 0.6, r: 0.5, seed: 0.5, sy: 1, sxz: 1, fall: 0, fallDir: 0, burn: 0, kind: 2 }));
  const f = { type: 3, wood: true, low: true, far: 70, list, meshes: L }, lim = [1, 0, 0, 20, ...Array(20).fill(0)];   // (in view: what stands past x -20)
  const r = Object.assign(Object.create(Renderer.prototype), { gl: {}, h: 900, cam: { fov: 1.1 }, camPos: [0, 1.7, 5], overhead: 0, foliage: [f], planes: lim, q: { lodDist: 65, treeDist: 440, bushDist: 190, treeTiny: 80 }, landHides: () => false,
    sphereInside: (x, y, z, R) => x - R > -20, sphereVisible: (x, y, z, R) => x + R > -20, sendOver() {} });
  performance.now = () => now;
  try {
    let whole = 0;
    for (let i = 0; i < 120; i++) {
      now += 33; r.camPos[2] -= 0.4; r.cullFoliageMain(); whole += f.cells.filter((c) => c.quick === r.folFrame && c.ql === 1).length;
      const got = new Map(); for (const m of [L[0], L[1]]) for (let k = 0; k < m.count; k++) { const o = k * 8, id = `${m.data[o]} ${m.data[o + 2]}`; got.set(id, (got.get(id) || 0) + 1 - m.data[o + 7]); }
      for (const t of list) { const d = Math.hypot(t.x - r.camPos[0], t.z - r.camPos[2]), share = got.get(`${t.x} ${t.z}`), R = t.h * 0.6 + t.r; if (t.x < -20 - R || d >= 70) assert.equal(share, undefined, 'out of view or reach'); else if (d < 70 * 0.78) assert.ok(share > 0.99, `${t.x} ${t.z}: ${share}`); else if (d < 69.9) assert.ok(share > 0, `${t.x} ${t.z}, ${d.toFixed(1)} m off: ${share}`); }
    }
    assert.ok(whole > 300, `${whole} cells copied`); assert.ok(L[0].count > 20, `${L[0].count} near ones in full`);
  } finally { performance.now = real; }
});

test('far trees reach as far on every preset and quality step, and are pictures there', () => {
  const far = Object.values(QUALITY).map((q) => q.treeDist);
  assert.ok(far.every((d) => d === far[0] && d >= 400), `${far}: a wood stood up out of nothing where a light preset's ended nearer`);
  for (const base of Object.values(QUALITY)) for (let k = 0; k < RELIEF.length; k++) { const q = withRelief(base, k); assert.equal(q.treeDist, far[0], `relief ${k}`); assert.ok(q.bushDist >= 90); assert.ok(q.treeTiny >= 80); }
});

test('the cached shadow map: slid with its camera, mended where something changed, drawn whole only for the light or too much at once', () => {
  const lightView = mat4.identity(mat4.create()), done = [];
  const r = Object.assign(Object.create(Renderer.prototype), { lightView, shadowRect: [100, 50, 72], shadowSize: 1024, shadowMarks: [], shadowSlide: [0, 0], shadowStaticDirty: true, shadowMoved: true, stats: {}, time: 10, relief: 0,
    pmark() {}, castStill(parts) { done.push(parts ? parts.length : 'whole'); }, slideStill(dx, dy, parts) { done.push([dx, dy]); parts.push(1); if (dy) parts.push(2); } });
  const run = (dt = 0.02) => { r.time += dt; done.length = 0; r.shadowStill({}); return [...done]; };
  r.shadowMark(100, 50, 0, 2); assert.equal(r.shadowMarks.length, 0, 'all of it is drawn anyway');
  assert.deepEqual(run(), ['whole']); assert.deepEqual(run(), [], 'then nothing till something changes');
  r.shadowMark(300, 50, 0, 5); r.shadowMark(100, -40, 0, 10); assert.equal(r.shadowMarks.length, 0, 'outside it');
  r.shadowMark(100, 50, 0, 2); r.shadowMark(103, 50, 0, 2); r.shadowMark(60, 20, 0, 1); r.shadowMark(171, 50, 0, 5);
  assert.deepEqual(r.shadowMarks, [[98, 48, 105, 52], [59, 19, 61, 21], [166, 45, 172, 55]], 'what touches is joined, what sticks out cut');
  assert.deepEqual(run(), [], 'batched'); r.shadowSlide[0] = 64;
  assert.deepEqual(run(), [[64, 0], 1], 'the camera\'s move is not'); assert.equal(r.shadowMarks.length, 3);
  assert.deepEqual(run(0.2), [3]); assert.equal(r.shadowMarks.length, 0);
  r.shadowMark(100, 50, 0, 2, true); r.shadowSlide = [-64, 128]; assert.deepEqual(run(), [[-64, 128], 3], 'at once where asked, with the move'); assert.deepEqual(r.shadowSlide, [0, 0]);
  for (let i = 0; i < 40; i++) r.shadowMark(32 + (i * 53) % 137, -18 + (i * 31) % 137, 0, 1); assert.ok(r.shadowMarks.length <= 5, `${r.shadowMarks.length} parts`);
  assert.deepEqual(run(0.2), ['whole'], 'most of it'); r.shadowSlide = [700, 0]; assert.deepEqual(run(), ['whole'], 'a camera cut'); assert.deepEqual(r.shadowSlide, [0, 0]);
  r.shadowStaticDirty = true; assert.deepEqual(run(), [], 'a change nobody marked waits too'); assert.deepEqual(run(0.2), ['whole']);
  r.shadowSlide = [0, 64]; done.length = 0; r.shadowStill({ shadowSlide: true }); assert.deepEqual(done, ['whole'], 'the bench switch');
});

test('box in parts (Direct3D): every material in one, each program with its own alone, each list drawn with those it needs', async () => {
  const { BOX_PARTS, BOX_FS, boxPart } = await import('../public/js/shaders.js'), { MAT, BoxParts } = await import('../public/js/renderer.js');
  const all = BOX_PARTS.flat(); assert.equal(new Set(all).size, all.length, 'none in two');
  for (const [k, m] of Object.entries(MAT)) assert.ok(all.includes(m), `${k} (${m}) is in none: nothing would draw it on Windows`);
  // what the preprocessor makes of `#if HAS(n)`, and the vertex shader of its mask
  const blocks = [...BOX_FS.matchAll(/^#if HAS\((\d+)\)\n  else if \((mat [^{]*)\) \{/gm)].map((m) => [+m[1], m[2]]);
  assert.equal(blocks.length, 35); assert.equal((BOX_FS.match(/^#if HAS/gm) || []).length, 35, 'each a branch of the chain');
  BOX_PARTS.forEach((mats, i) => {
    const D = boxPart(mats), num = (k) => +new RegExp(`${k} (\\d+)`).exec(D)[1], lo = num('B_LO'), hi = num('B_HI'), mask = /uvec2\((\d+)u, (\d+)u\)/.exec(D).slice(1).map(Number);
    assert.ok(lo < 2 ** 31, 'a number the preprocessor takes');
    const has = (n) => (n < 32 && ((lo >> (n & 31)) & 1) === 1) || (n > 31 && ((hi >> (n & 31)) & 1) === 1);
    for (const [n, cond] of blocks) { const m = /mat >= (\d+) && mat <= (\d+)/.exec(cond), range = m ? [...Array(m[2] - m[1] + 1)].map((_, k) => +m[1] + k) : [n]; for (const r of range) assert.equal(has(n), mats.includes(r), `part ${i + 1}, material ${r}`); }
    for (let m = 0; m < 40; m++) assert.equal(!!((m < 32 ? mask[0] : mask[1]) >>> (m & 31) & 1), mats.includes(m));
  });
  // the renderer: a list's parts from what's uploaded, a program change a part, what's set on the whole there when a part is drawn with
  const log = [], prog = (name) => { const p = { name, used: false, use() { p.used = true; log.push(`use ${name}`); return p; }, ready: () => true, begun: true }; for (const h of ['f', 'v2', 'v3', 'v4', 'm4', 'i']) p[h] = (k, ...a) => { log.push(`${name} ${k} ${a}`); return p; }; return p; };
  const P = new BoxParts(BOX_PARTS.map((_, i) => prog(`p${i + 1}`))), gl = { bindBuffer() {}, bufferSubData() {}, bindVertexArray() {}, drawElementsInstanced: (m, n, t, o, count) => log.push(`draw ${count}`) };
  const r = Object.assign(Object.create(Renderer.prototype), { gl, parted: true, programs: { box: P }, stats: { draws: 0, tris: 0 }, corner: null });
  const list = (mats, more = {}) => { const t = { capacity: 100, max: 100, count: 0, quant: [], shape: 1, idxCount: 3, ...more }, d = new Float32Array(mats.length * BOX_STRIDE); mats.forEach((m, k) => { d[k * BOX_STRIDE + 19] = m; }); r.uploadInstances(t, d, mats.length); return t; };
  const walls = list([0, 1, 0.2, 7.76]), steel = list([5, 5]), both = list([MAT.PLASTER, MAT.METAL]), sheet = list([5], { sheet: 'mbt' });
  assert.deepEqual([walls.parts, steel.parts, both.parts], [0b00001, 0b01000, 0b01001], 'a turned house\'s material carries its turn in the fraction');
  P.use(); P.f('uSway', 0); log.length = 0;
  r.drawShapes(P, { on: [walls, steel, both, sheet] });
  assert.deepEqual(log.filter((l) => /^(use|draw)/.test(l)), ['use p1', 'draw 4', 'draw 2', 'use p4', 'draw 2', 'draw 2']);
  assert.ok(log.includes('p1 uSway 0') && log.includes('p4 uSway 0')); assert.ok(!log.some((l) => /^p[235]/.test(l)), 'the others not touched');
  log.length = 0; r.drawBoxes(P, walls); assert.ok(!log.includes('p1 uSway 0'), 'set already'); P.f('uSway', 1); log.length = 0; r.drawBoxes(P, walls); assert.ok(log.includes('p1 uSway 1'));
});

test('what a depth pre-pass laid down is always drawn over: laid a hair further off, a leaf\'s colour with it, never asked for to the last digit', async () => {
  const { readFileSync } = await import('node:fs'), src = readFileSync(new URL('../public/js/renderer.js', import.meta.url), 'utf8'), { TREE_FS } = await import('../public/js/shaders.js');
  assert.doesNotMatch(src, /depthFunc\(gl\.EQUAL\)/, 'Direct3D works the same place out a last digit apart in two programs: bits of the trees flickered white');
  const on = [], gl = { POLYGON_OFFSET_FILL: 1, enable: () => on.push('on'), disable: () => on.push('off'), polygonOffset: (f, u) => on.push([f, u]) }, r = Object.assign(Object.create(Renderer.prototype), { gl });
  r.preDepth(true); assert.equal(on[0], 'on'); assert.ok(on[1][0] > 0 && on[1][1] > 0, 'further off'); r.preDepth(false); assert.equal(on.at(-1), 'off');
  assert.equal((src.match(/this\.preDepth\(true\)/g) || []).length, (src.match(/this\.preDepth\(false\)/g) || []).length);
  assert.match(TREE_FS, /outColor = vec4\(PRE_LEAF, clamp/, 'and a leaf\'s own colour there, not white');
});

test('Direct3D: a list is written into three buffers in turn, each with its own vertex arrays, and always draws what was last sent', () => {
  // (a stand-in driver: buffers that hold what's written, and nothing else)
  const gl = { ARRAY_BUFFER: 1, at: null, wrote: [], bindBuffer: (t, b) => { gl.at = b; }, bufferData: (t, size) => { gl.at.data = new Float32Array(size / 4); }, bufferSubData: (t, off, d, from, n) => { assert.ok(n <= gl.at.data.length, 'room for it'); gl.at.data.set(d.subarray(from, from + n)); gl.wrote.push(gl.at); } };
  let made = 0;
  const buffer = (size) => ({ data: new Float32Array(size / 4) }), box = (capacity, shape = 0, shareIb = null) => { const ib = shareIb || buffer(capacity * BOX_STRIDE * 4); made++; return { vao: { over: ib }, ib, geo: {}, half: null, low: null, capacity, count: 0, shape }; };
  const R = Object.assign(Object.create(Renderer.prototype), { gl, turns: 3, often: 9, makeBoxSet: box, parted: false });
  const t = Object.assign(box(4, 7), { max: 64 }), list = (n, v) => new Float32Array(n * BOX_STRIDE).fill(v), holds = (v, n) => { assert.equal(t.vao.over, t.ib); assert.equal(t.ib.data[0], v); assert.equal(t.ib.data[n * BOX_STRIDE - 1], v); };
  const seen = [];
  for (let k = 1; k <= 6; k++) {
    R.uploadInstances(t, list(3, k), 3); holds(k, 3); seen.push(t.ib);
    if (!t.low) t.low = box(t.capacity, 9, t.ib);   // (drawShapesLow: a far mesh over the same instances, made at its first cast)
    assert.equal(t.low.ib, t.ib, 'the far mesh draws the buffer written last');
  }
  assert.equal(new Set(seen).size, 3); assert.deepEqual(seen.slice(3), seen.slice(0, 3)); assert.equal(made, 1 + 2 + 3);
  R.uploadInstances(t, list(3, 6), 3); assert.equal(t.ib, seen[5], 'the same again: nothing sent, the buffer stays');
  for (let k = 7; k <= 12; k++) { R.uploadInstances(t, list(20, k), 20); holds(k, 20); }   // (grown: each buffer gets the room as its turn comes)
  // everywhere else the one buffer, as before
  const one = Object.assign(box(4, 7), { max: 64 }), first = one.ib; R.turns = 1;
  for (let k = 1; k < 4; k++) R.uploadInstances(one, list(2, k), 2);
  assert.equal(one.ib, first); assert.equal(first.data[0], 3);
  // trees and particles, whose vertex arrays are made by `over`
  R.turns = 3; const over = (size) => { const ib = buffer(size); return { vao: { over: ib }, ib }; }, p = { ...over(80), over }, its = new Set();
  for (let k = 1; k < 8; k++) { R.sendOver(p, new Float32Array(10).fill(k), 10, k > 4 ? 160 : 80); assert.equal(p.vao.over, p.ib); assert.equal(p.ib.data[9], k); its.add(p.ib); }
  assert.equal(its.size, 3);
});

test('particles: drawn in the order they were spawned whatever dies between them, a full pool taking the oldest that isn\'t a smoke screen, weather first', async () => {
  const { Effects } = await import('../public/js/particles.js'), fx = new Effects({ heightAt: () => -50, queryBoxes: () => [], alive: [] }, 300), real = Math.random;
  // (each known by its first colour: what's drawn of it at once is just that)
  const drawn = () => [...Array(fx.count)].map((_, i) => Math.round(fx.data[i * PART_STRIDE + 4])), add = (id, more = {}) => fx.spawn({ x: id, y: 5, z: 0, life: 100, c0: [id, 0, 0], ...more });
  Math.random = () => 0.5;
  try {
    for (let id = 1; id <= 300; id++) assert.ok(add(id, { life: id % 3 ? 100 : 0.5, keep: id <= 20 }));
    fx.update(0.1); assert.equal(fx.count, 300); assert.deepEqual(drawn(), [...Array(300)].map((_, i) => i + 1));
    fx.update(0.5); const left = [...Array(300)].map((_, i) => i + 1).filter((id) => id % 3); assert.deepEqual(drawn(), left); assert.equal(fx.n, 200);
    assert.ok(fx.end - fx.n <= 64 + (fx.n >> 2), 'the empty rows closed up');
    for (let id = 301; id <= 400; id++) add(id, { type: 4, weather: id > 390 });   // (full again: 200 + 100)
    fx.update(0.01); assert.equal(fx.count, 300); assert.equal(fx.weatherCount, 10);
    for (let id = 401; id <= 415; id++) assert.ok(add(id, { type: 1 }));   // ten take the weather's places, five those of the oldest but the screen's
    fx.update(0.01); const now = drawn(); assert.equal(fx.count, 300); assert.equal(fx.weatherCount, 0);
    for (const id of left.filter((q) => q <= 20)) assert.ok(now.includes(id), `the smoke screen's ${id} stays`);
    assert.deepEqual(now, [...left.filter((q) => q <= 20), ...left.filter((q) => q > 20).slice(5), ...Array.from({ length: 90 }, (_, i) => 301 + i), ...Array.from({ length: 15 }, (_, i) => 401 + i)]);
    // smoke that has stood a while: somewhere in its life, as far along the wind as that
    fx.clearParticles(); assert.equal(fx.count, 0); add(7, { life: 10 }); fx.hung(2, 3, 0); fx.update(0); const D = fx.data; assert.ok(Math.abs(D[0] - 7 - 2 * 4.75) < 1e-4 && Math.abs(D[1] - 5 - 3 * 4.75) < 1e-4);
  } finally { Math.random = real; }
});
