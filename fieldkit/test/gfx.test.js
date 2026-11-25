// The engine's rendering helpers that need no GPU: frustum planes and sphere tests, the static cell index, the
// resolution budget, and the refresh snapping (the quality governor's own tests are in quality.test.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mat4 } from '../core/math.js';
import { extractPlanes, sphereVisible, buildCells, cullCells, cellContainsInstance, refitCellBounds } from '../gfx/cull.js';
import { renderSize, resScale } from '../gfx/device.js';
import { snapRefresh } from '../quality/pacer.js';

// a camera at the origin looking down -Z, 90 degree fov
function planes() {
  const proj = mat4.create(), view = mat4.create(), vp = mat4.create();
  mat4.perspective(proj, Math.PI / 2, 1, 0.1, 100);
  mat4.multiply(vp, proj, view);
  return extractPlanes(vp, new Float32Array(24));
}

test('frustum: in front seen, behind and beyond the far plane not, radius counts', () => {
  const P = planes();
  assert.ok(sphereVisible(P, 0, 0, -10, 0.5));
  assert.ok(!sphereVisible(P, 0, 0, 10, 0.5), 'behind');
  assert.ok(!sphereVisible(P, 0, 0, -150, 1), 'past the far plane');
  assert.ok(!sphereVisible(P, 30, 0, -10, 1), 'off to the side');
  assert.ok(sphereVisible(P, 30, 0, -10, 20), 'a big one reaching in');
});

test('cells: instances grouped by cell, culled whole, runs copied in order', () => {
  const S = 20, pts = [[5, 5], [70, 5], [6, 6], [-40, 10], [71, 4]], n = pts.length;
  const data = new Float32Array(n * S);
  pts.forEach(([x, z], i) => { const o = i * S; data[o] = data[o + 5] = data[o + 10] = 1; data[o + 15] = 1; data[o + 12] = x; data[o + 14] = z; data[o + 16] = i; });
  const { sorted, cells } = buildCells(data, n, S, 32);
  assert.equal(cells.length, 3);
  assert.deepEqual(cells.map((c) => c.n).sort(), [1, 2, 2]);
  for (const c of cells) for (let j = c.off; j < c.off + c.n; j++) assert.equal(Math.floor(sorted[j * S + 12] / 32), Math.floor(c.c[0] / 32), 'a cell holds its own instances');
  assert.deepEqual([...data], [...sorted], 'data reordered in place');
  const dst = new Float32Array(n * S);
  const all = cullCells(cells, sorted, dst, S, () => true);
  assert.equal(all, n); assert.deepEqual([...dst], [...sorted]);
  const east = cullCells(cells, sorted, dst, S, (x) => x > 50);
  assert.equal(east, 2);
  assert.deepEqual([dst[16], dst[S + 16]].sort(), [1, 4], 'the two at x 70');
});

test('cells: perm says where each instance landed', () => {
  const S = 20, pts = [[5, 5], [70, 5], [6, 6], [-40, 10], [71, 4]], n = pts.length;
  const data = new Float32Array(n * S);
  pts.forEach(([x, z], i) => { const o = i * S; data[o + 12] = x; data[o + 14] = z; data[o + 16] = i; });
  const perm = new Int32Array(n), { sorted } = buildCells(data, n, S, 32, new Float32Array(n * S), perm);
  for (let i = 0; i < n; i++) assert.equal(sorted[perm[i] * S + 16], i, `instance ${i} is at perm[${i}]`);
  assert.equal(new Set(perm).size, n, 'one slot each');
});

test('cells: a patched piece can reach a different cell without being culled', () => {
  const S = 20, data = new Float32Array(3 * S);
  for (const [i, x] of [5, 8, 130].entries()) {
    const o = i * S;
    data[o] = data[o + 5] = data[o + 10] = 2;
    data[o + 12] = x;
    data[o + 15] = 1;
  }
  const { sorted, cells: [cell, other] } = buildCells(data, 3, S);
  const original = { c: cell.c.slice(), r: cell.r };
  const otherCenter = other.c;
  const moved = sorted.subarray(S, 2 * S);
  moved[12] = 70;
  assert.equal(cellContainsInstance(cell, moved), false);

  const dst = new Float32Array(sorted.length);
  const seesPiece = (x, y, z, r) => Math.abs(x - 70) <= r;
  refitCellBounds(cell, sorted, S);
  assert.ok(cellContainsInstance(cell, moved));
  assert.equal(cullCells([cell, other], sorted, dst, S, seesPiece), 2);
  assert.equal(dst[S + 12], 70);
  assert.equal(other.c, otherCenter);

  moved[12] = 8;
  refitCellBounds(cell, sorted, S);
  assert.deepEqual({ c: cell.c, r: cell.r }, original);
  assert.equal(cullCells([cell, other], sorted, dst, S, seesPiece), 0);
});

test('resolution: a pixel budget in the display shape, named resolutions as scales', () => {
  assert.deepEqual(renderSize(5120, 2880, 1, 'desktop'), [2560, 1440], '5K renders 1440p');
  assert.deepEqual(renderSize(1600, 900, 1, 'desktop'), [1600, 900], 'a smaller display renders native');
  assert.deepEqual(renderSize(2532, 1170, 1, 'phone'), [1412, 653], 'a phone: 1280x720 worth of pixels, in its own shape');
  assert.ok(Math.abs(resScale('1080p', 3840, 2160, 'desktop') - 0.75) < 1e-9);
  assert.equal(resScale('0.8', 3840, 2160, 'desktop'), 0.8);
});

test('snapRefresh: an interval snaps to the nearest common display rate within 5%', () => {
  assert.equal(snapRefresh(8.2), 1000 / 120);
  assert.equal(snapRefresh(16.9), 1000 / 60);
  assert.equal(snapRefresh(12.5), 12.5, 'no common rate near: as measured');
  assert.equal(snapRefresh(13.5), 1000 / 75, 'the nearest: 75 Hz, not 72');
});
