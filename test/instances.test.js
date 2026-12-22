// What the frame's drawing is counted with: the instance writers (ShapeWriter in public/js/models.js), whose arrays are
// made as they fill, and how much of the screen the soft smoke covers (softCoverage in public/js/renderer.js), which
// decides whether it's drawn at half the resolution.
import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
const root = fileURLToPath(new URL('..', import.meta.url)).replace(/\/$/, '');
registerHooks({ resolve: (s, c, next) => next(/^\/(fieldkit|shared)\//.test(s) ? pathToFileURL(root + s).href : s, c) });   // (the browser's absolute imports)
globalThis.window ??= globalThis;
const { ShapeWriter, fitBucket } = await import('../public/js/models.js'), { softCoverage, BOX_STRIDE, PART_STRIDE } = await import('../public/js/renderer.js');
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
