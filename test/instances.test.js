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
const { ShapeWriter, fitBucket } = await import('../public/js/models.js'), { softCoverage, ShapeLists, Renderer, BOX_STRIDE, PART_STRIDE } = await import('../public/js/renderer.js');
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
