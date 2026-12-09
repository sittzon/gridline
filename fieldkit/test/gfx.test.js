// The engine's rendering helpers that need no GPU: frustum planes and sphere tests, the static cell index, the
// resolution budget, and the refresh snapping (the quality governor's own tests are in quality.test.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mat4 } from '../core/math.js';
import { extractPlanes, sphereVisible, buildCells, cullCells, cellContainsInstance, refitCellBounds, sortCellsBySize, cellTake, fitsSlot, shownSize } from '../gfx/cull.js';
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

test('cells: sorted by size, largest first; perm follows; only what is big enough is taken', () => {
  // one cell near the origin with boxes of 0.1, 4, 0.5 and 1 m, one cell at x 70 with a 2 m box
  const S = 20, boxes = [[5, 0.1], [6, 4], [7, 0.5], [70, 2], [8, 1]], n = boxes.length;
  const data = new Float32Array(n * S);
  boxes.forEach(([x, w], i) => { const o = i * S; data[o] = data[o + 5] = data[o + 10] = w; data[o + 15] = 1; data[o + 12] = x; data[o + 14] = 5; data[o + 16] = i; });
  const perm = new Int32Array(n), { sorted, cells } = buildCells(data, n, S, 32, new Float32Array(n * S), perm);
  sortCellsBySize(sorted, cells, S, n, perm);
  for (let i = 0; i < n; i++) assert.equal(sorted[perm[i] * S + 16], i, `instance ${i} is still at perm[${i}]`);
  const near = cells.find((c) => c.n === 4);
  assert.deepEqual([...near.sizes].map((v) => +(v / Math.sqrt(3)).toFixed(2)), [4, 1, 0.5, 0.1], 'largest first');
  assert.deepEqual([0, 1, 2, 3].map((j) => sorted[(near.off + j) * S + 16]), [1, 4, 2, 0]);
  // k = 1000 px per radian; 1.5 px at least: from 200 m off the 0.1 m box (0.17 m across) is under, the 0.5 m one not
  const cam = [near.c[0] + near.r + 200, 5, near.c[2]];
  assert.equal(cellTake(near, cam, 1000, 1.5), 3);
  assert.equal(cellTake(near, [near.c[0], 5, near.c[2]], 1000, 1.5), 4, 'inside the cell: all of it');
  const dst = new Float32Array(n * S);
  assert.equal(cullCells(cells, sorted, dst, S, () => true, (c) => cellTake(c, cam, 1000, 1.5)), 4, 'the far cell whole, the near one but its smallest');
  assert.ok(!fitsSlot(near, near.off + 3, sorted, near.off * S), 'a big piece in the smallest slot does not fit');
  assert.ok(fitsSlot(near, near.off, sorted, (near.off + 3) * S));
});

test('cells: shownSize counts a thin piece as thin and a flat one by its face', () => {
  const box = (x, y, z) => { const d = new Float32Array(20); d[0] = x; d[5] = y; d[10] = z; return d; };
  assert.ok(Math.abs(shownSize(box(0.6, 0.05, 0.05), 0) - Math.sqrt(0.6 * 0.05)) < 1e-6, 'a sill');
  assert.ok(Math.abs(shownSize(box(1, 1, 1), 0) - 1) < 1e-6, 'a cube');
  assert.ok(Math.abs(shownSize(box(2, 0, 0.5), 0) - 1) < 1e-6, 'a flat panel: its face');
  const S = 20, data = new Float32Array(2 * S);
  data.set(box(4, 0.05, 0.05), 0); data.set(box(0.5, 0.5, 0.5), S); data[15] = data[S + 15] = 1;
  const { sorted, cells } = buildCells(data, 2, S, 32);
  sortCellsBySize(sorted, cells, S, 2, null, shownSize);
  assert.equal(sorted[0], 0.5, 'the half-metre cube shows more than the 4 m rod');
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
  // a phone's 1080p is its ceiling, past its 100% (720p's worth): an iPhone at 3x gets 1080p's worth in its shape
  assert.ok(Math.abs(resScale('1080p', 2532, 1170, 'phone') - 1.5) < 1e-9);
  assert.deepEqual(renderSize(2532, 1170, resScale('1080p', 2532, 1170, 'phone'), 'phone'), [2118, 979]);
  assert.ok(resScale('1080p', 3840, 2160, 'tablet') <= 1, 'a tablet stays within its budget');
});

test('snapRefresh: an interval snaps to the nearest display rate within 5%, else none', () => {
  assert.equal(snapRefresh(8.2), 1000 / 120);
  assert.equal(snapRefresh(16.9), 1000 / 60);
  assert.equal(snapRefresh(12.5), 0, 'no display rate near: none');
  assert.equal(snapRefresh(18), 0, '55.56 Hz is no display rate');
  assert.equal(snapRefresh(13.5), 1000 / 75, 'the nearest: 75 Hz, not 72');
});

test('buildSizedCells: the same sorted instances, cells, sizes and perm as buildCells then sortCellsBySize', async () => {
  const { buildSizedCells } = await import('../gfx/cull.js');
  const S = 20, n = 5000, data = new Float32Array(n * S);
  let seed = 7; const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296);
  for (let i = 0; i < n; i++) {
    const o = i * S, k = rnd() < 0.3 ? 1 : rnd() * 4;   // (many alike: ties keep their input order)
    data[o] = k; data[o + 5] = rnd() < 0.5 ? k : rnd() * 3; data[o + 10] = rnd() * 2;
    data[o + 12] = (rnd() - 0.5) * 900; data[o + 13] = rnd() * 20; data[o + 14] = (rnd() - 0.5) * 900; data[o + 15] = 1; data[o + 16] = i;
  }
  for (const measure of [undefined, shownSize]) {
    const p1 = new Int32Array(n), a = buildCells(data, n, S, 32, new Float32Array(n * S), p1);
    sortCellsBySize(a.sorted, a.cells, S, n, p1, measure);
    const p2 = new Int32Array(n), b = buildSizedCells(data, n, S, 32, new Float32Array(n * S), p2, measure);
    assert.deepEqual([...b.sorted], [...a.sorted]);
    assert.deepEqual([...p2], [...p1]);
    assert.equal(b.cells.length, a.cells.length);
    a.cells.forEach((c, i) => { const d = b.cells[i]; assert.equal(d.off, c.off); assert.equal(d.n, c.n); assert.deepEqual(d.c, c.c); assert.equal(d.r, c.r); assert.deepEqual([...d.sizes], [...c.sizes]); });
  }
});
