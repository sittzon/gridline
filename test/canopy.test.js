// The parachute's canopy (public/js/canopy.js): its meshes face outward at every level and are light, and as it opens, flies,
// is steered and falls over after the landing its cells stay joined, nothing of it is out of place or not a number, and it
// ends up lying on the land.
import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url)).replace(/\/$/, '');
registerHooks({ resolve: (s, c, next) => next(/^\/(fieldkit|shared)\//.test(s) ? pathToFileURL(root + s).href : s, c) });   // (the browser's absolute imports)
globalThis.window ??= globalThis;
const R = await import('../public/js/renderer.js'), { ShapeWriter } = await import('../public/js/models.js'), { writeCanopy, canopyMeshes, CANOPY_DOWN } = await import('../public/js/canopy.js');
const meshes = canopyMeshes();
{ let id = R.SHAPE_COUNT; for (const n of Object.keys(meshes)) R.MESH[n] = id++; }

test('the canopy’s meshes: every triangle faces as its corners do, and the levels get lighter', () => {
  for (const [name, { verts: v, idx }] of Object.entries(meshes)) {
    assert.ok(v.every(Number.isFinite), name);
    let wrong = 0;
    for (let i = 0; i < idx.length; i += 3) {
      const [a, b, c] = [idx[i] * 7, idx[i + 1] * 7, idx[i + 2] * 7], s = [0, 1, 2].map((k) => v[b + k] - v[a + k]), t = [0, 1, 2].map((k) => v[c + k] - v[a + k]);
      const n = [s[1] * t[2] - s[2] * t[1], s[2] * t[0] - s[0] * t[2], s[0] * t[1] - s[1] * t[0]];
      if ([0, 1, 2].reduce((q, k) => q + n[k] * (v[a + 3 + k] + v[b + 3 + k] + v[c + 3 + k]), 0) < 0) wrong++;
    }
    assert.equal(wrong, 0, name + ' has triangles facing inward');
  }
  const tris = ['', '_l1', '_l2'].map((l) => (9 * (meshes['chute_cell' + l].idx.length + meshes['chute_tail' + l].idx.length) + 2 * meshes['chute_side' + l].idx.length) / 3);
  assert.ok(tris[0] < 2800 && tris[1] < 1300 && tris[2] < 560, tris.join());
});

function cells(o) {
  const w = new ShapeWriter([4000, 4000, 4000, 4000, 4000]);
  writeCanopy(w, { x: 3, y: 50, z: -7, yaw: 0.7, team: 0, d: 5, px: 0.002, ...o });
  for (const b of w.buckets) if (b.n) assert.ok(b.data.subarray(0, b.n * R.BOX_STRIDE).every(Number.isFinite), 'a number that is none: ' + JSON.stringify(o));
  return w;
}
test('it opens, flies, turns, flares and falls over without a number that is none, in few pieces', () => {
  for (const d of [3, 30, 60, 120, 300]) for (const age of [0, 0.05, 0.2, 0.5, 1, 9, 99]) for (const pull of [[0, 0], [0.4, 0], [0.5, 0.5]]) {
    const w = cells({ d, px: d * 0.0015, age, pull }), n = w.buckets.reduce((s, b) => s + b.n, 0);
    assert.ok(n >= 20 && n < 90, n + ' pieces at ' + d + ' m');
  }
  for (let down = 0; down <= CANOPY_DOWN; down += 0.1) cells({ age: 20 + down, down, ground: (x, z) => 50 + 0.1 * x - 0.2 * z });
});
test('down, it comes to lie on the land behind him, on a slope too', () => {
  const ground = (x, z) => 40 + 0.15 * x + 0.1 * z, w = new ShapeWriter([1, 1, 1, 1, 1]), at = [];
  w.box = (m, ox, oy, oz, sx, sy, sz, col, mat, shape) => { if (shape === R.MESH.chute_cell) at.push([m[12], m[13], m[14]]); };
  writeCanopy(w, { x: 0, y: ground(0, 0), z: 0, yaw: 0, team: 1, d: 5, px: 0.002, age: 30, down: 2, ground });
  assert.equal(at.length, 9);
  for (const [x, y, z] of at) { assert.ok(y - ground(x, z) >= -0.02 && y - ground(x, z) < 0.4, `${(y - ground(x, z)).toFixed(2)} m over the ground`); assert.ok(z > 2 && z < 7 && Math.abs(x) < 6); }
});
