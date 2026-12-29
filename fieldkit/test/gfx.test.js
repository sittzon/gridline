// The engine's rendering helpers that need no GPU: frustum planes and sphere tests, the static cell index, the
// resolution budget, and the refresh snapping (the quality governor's own tests are in quality.test.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mat4 } from '../core/math.js';
import { extractPlanes, sphereVisible, cullCells, cellContainsInstance, refitCellBounds, cellTake, diameter, fitsSlot, shownSize, cullCellsBigFirst, overLand, cellReach, castCells, buildSizedCells } from '../gfx/cull.js';
import { plainSizedCells } from './cells-ref.js';
import { cubeGeometry, cornerGeometry, cylGeometry, sphereGeometry, capsuleGeometry, domeGeometry } from '../gfx/geometry.js';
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
  const { sorted, cells } = buildSizedCells(data, n, S, 32, new Float32Array(n * S));
  assert.equal(cells.length, 3);
  assert.deepEqual(cells.map((c) => c.n).sort(), [1, 2, 2]);
  for (const c of cells) for (let j = c.off; j < c.off + c.n; j++) assert.equal(Math.floor(sorted[j * S + 12] / 32), Math.floor(c.c[0] / 32), 'a cell holds its own instances');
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
  const perm = new Int32Array(n), { sorted } = buildSizedCells(data, n, S, 32, new Float32Array(n * S), perm);
  for (let i = 0; i < n; i++) assert.equal(sorted[perm[i] * S + 16], i, `instance ${i} is at perm[${i}]`);
  assert.equal(new Set(perm).size, n, 'one slot each');
});

test('cells: sorted by size, largest first; perm follows; only what is big enough is taken', () => {
  // one cell near the origin with boxes of 0.1, 4, 0.5 and 1 m, one cell at x 70 with a 2 m box
  const S = 20, boxes = [[5, 0.1], [6, 4], [7, 0.5], [70, 2], [8, 1]], n = boxes.length;
  const data = new Float32Array(n * S);
  boxes.forEach(([x, w], i) => { const o = i * S; data[o] = data[o + 5] = data[o + 10] = w; data[o + 15] = 1; data[o + 12] = x; data[o + 14] = 5; data[o + 16] = i; });
  const perm = new Int32Array(n), { sorted, cells } = buildSizedCells(data, n, S, 32, new Float32Array(n * S), perm);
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
  const { sorted } = buildSizedCells(data, 2, S, 32, new Float32Array(2 * S), null, shownSize);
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
  const { sorted, cells: [cell, other] } = buildSizedCells(data, 3, S, 32, new Float32Array(3 * S));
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

test('buildSizedCells: the same sorted instances, cells, sizes and perm as the plain way of it (cells-ref.js)', () => {
  const S = 20, n = 5000, data = new Float32Array(n * S);
  let seed = 7; const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296);
  for (let i = 0; i < n; i++) {
    const o = i * S, k = rnd() < 0.3 ? 1 : rnd() * 4;   // (many alike: ties keep their input order)
    data[o] = k; data[o + 5] = rnd() < 0.5 ? k : rnd() * 3; data[o + 10] = rnd() * 2;
    data[o + 12] = (rnd() - 0.5) * 900; data[o + 13] = rnd() * 20; data[o + 14] = (rnd() - 0.5) * 900; data[o + 15] = 1; data[o + 16] = i;
  }
  for (const measure of [undefined, shownSize]) {
    const a = plainSizedCells(data, n, S, 32, measure || diameter);
    const p2 = new Int32Array(n), b = buildSizedCells(data, n, S, 32, new Float32Array(n * S), p2, measure);
    assert.deepEqual([...b.sorted], [...a.sorted]);
    assert.deepEqual([...p2], [...a.perm]);
    assert.equal(b.cells.length, a.cells.length);
    a.cells.forEach((c, i) => { const d = b.cells[i]; assert.equal(d.off, c.off); assert.equal(d.n, c.n); assert.deepEqual(d.c, c.c); assert.equal(d.r, c.r); assert.deepEqual([...d.sizes], [...c.sizes]); });
  }
});

test('buildSizedCells with kinds: a square has a cell for each, each of its own kind alone, none lost, largest first', () => {
  const S = 20, n = 3000, data = new Float32Array(n * S); let seed = 11; const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296);
  for (let i = 0; i < n; i++) { const o = i * S; data[o] = data[o + 5] = data[o + 10] = 0.1 + rnd() * 3; data[o + 12] = (rnd() - 0.5) * (i % 50 ? 500 : 9000); data[o + 14] = (rnd() - 0.5) * 500; data[o + 16] = i; data[o + 19] = Math.floor(rnd() * 5); }
  const perm = new Int32Array(n), { sorted, cells } = buildSizedCells(data, n, S, 32, new Float32Array(n * S), perm, undefined, (d, o) => d[o + 19]), seen = new Set(), keys = new Set();
  for (const c of cells) {
    const k = `${Math.floor(sorted[c.off * S + 12] / 32)},${Math.floor(sorted[c.off * S + 14] / 32)},${c.kind}`; assert.ok(!keys.has(k)); keys.add(k);
    for (let i = c.off; i < c.off + c.n; i++) { assert.equal(sorted[i * S + 19], c.kind); seen.add(sorted[i * S + 16]); if (i > c.off) assert.ok(c.sizes[i - c.off] <= c.sizes[i - c.off - 1]); }
  }
  assert.equal(seen.size, n); for (let i = 0; i < n; i++) assert.equal(sorted[perm[i] * S + 16], i);
});

test('round primitives: closed, facing out, and no triangle without area', () => {
  for (const [name, make] of Object.entries({ cylGeometry, sphereGeometry, capsuleGeometry, domeGeometry })) {
    const { verts, idx } = make(), at = (i) => [verts[i * 6], verts[i * 6 + 1], verts[i * 6 + 2]];
    let vol = 0;
    for (let i = 0; i < idx.length; i += 3) {
      const [a, b, c] = [at(idx[i]), at(idx[i + 1]), at(idx[i + 2])], u = b.map((v, k) => v - a[k]), w = c.map((v, k) => v - a[k]);
      const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
      assert.ok(Math.hypot(...n) > 1e-7, `${name}: triangle ${i / 3} has no area`);
      vol += (a[0] * n[0] + a[1] * n[1] + a[2] * n[2]) / 6;   // (the signed volume under it: whole and positive only for a closed skin facing out)
    }
    assert.ok(vol > 0.3 && vol < 0.8, `${name}: volume ${vol.toFixed(3)}`);
  }
  assert.equal(cylGeometry(12).idx.length / 3, 48, 'twelve sides: 24 round it and 12 at each end');
});

test('cells in two runs: the big ones first, and a near cell\'s small ones tried one by one', () => {
  const S = 20, put = (d, i, x, y, z, s) => { d[i * S] = d[i * S + 5] = d[i * S + 10] = s; d[i * S + 12] = x; d[i * S + 13] = y; d[i * S + 14] = z; d[i * S + 15] = 1; d[i * S + 16] = i; };
  const n = 6, data = new Float32Array(n * S);
  put(data, 0, 0, 0, -10, 4); put(data, 1, 1, 0, -10, 0.05); put(data, 2, 1, 0, -30, 0.05); put(data, 3, 0, 0, -31, 2);
  put(data, 4, 0, 0, 10, 0.5);   // behind the camera
  put(data, 5, 60, 0, -70, 1);   // another cell
  const { sorted, cells } = buildSizedCells(data, n, S, 64, new Float32Array(n * S));
  const dst = new Float32Array(n * S), P = planes(), cam = [0, 0, 0], ids = (a, b) => [...Array(b - a)].map((_, k) => dst[(a + k) * S + 16]).sort();
  const all = cullCellsBigFirst(cells, sorted, dst, S, () => true, (c) => c.n, (c) => cellTake(c, [0, 0, 500], 1000, 1.5) && c.sizes.filter((s) => s > 3).length);
  assert.deepEqual([all.n, all.big], [6, 2]);
  assert.deepEqual(ids(0, 2), [0, 3], 'the two big ones from the start');
  // k 100: 0.05 m boxes are 0.5 px at 10 m and 0.17 px at 30 m
  const each = { eye: cam, k: 100, minPx: 0.3, within: 50, P };
  const some = cullCellsBigFirst(cells, sorted, dst, S, () => true, (c) => c.n, (c) => c.sizes.filter((s) => s > 3).length, each);
  assert.deepEqual(ids(0, some.n).filter((i) => i !== 5), [0, 1, 3], 'the speck 30 m off and the box behind the camera left out');
  assert.equal(cullCellsBigFirst(cells, sorted, dst, S, () => true, (c) => c.n, () => 0, { ...each, within: -1e9 }).n, 6, 'a cell further off is taken as it is');
});

test('over the land: behind a ridge nothing shows, over it or past its end something does', () => {
  // flat but for a ridge 10 m high along x = 50, from z -40 to 40
  const land = (x, z) => (Math.abs(x - 50) < 8 && Math.abs(z) < 40 ? 10 : 0);
  const house = [90, -8, 106, 8, 6];
  assert.equal(overLand(land, 0, 1.7, 0, house), -1, 'a house 6 m high behind it');
  assert.ok(overLand(land, 0, 1.7, 0, [90, -8, 106, 8, 25]) >= 0, 'a tower 25 m high');
  assert.ok(overLand(land, 0, 30, 0, house) >= 0, 'from 30 m up');
  assert.ok(overLand(land, 0, 1.7, 0, [90, 60, 106, 90, 6]) >= 0, 'one past the ridge\'s end, partly');
  assert.ok(overLand(land, 0, 1.7, 0, [20, -8, 36, 8, 6]) >= 0, 'one before it');
  assert.ok(overLand(land, 95, 1.7, 0, house) >= 0, 'from inside it');
  assert.ok(overLand(land, 0, 1.7, 0, house, 9) >= 0, 'less land over the line than the margin asks');
  const first = overLand(land, 0, 1.7, 0, [90, 60, 106, 90, 6]);
  let asked = 0; assert.equal(overLand((x, z) => (asked++, land(x, z)), 0, 1.7, 0, [90, 60, 106, 90, 6], 1, first), first);
  assert.ok(asked < 40, 'the point in sight the last time is tried first');
  // whatever it says is hidden has nothing in sight: every point of the box tried against a fine walk along the way
  const hills = (x, z) => 6 * Math.sin(x * 0.05) * Math.cos(z * 0.043) + 4 * Math.sin(x * 0.021 + z * 0.03);
  let hid = 0;
  for (let i = 0; i < 400; i++) {
    const ex = Math.sin(i * 12.9) * 200, ez = Math.sin(i * 7.3) * 200, bx = Math.sin(i * 3.1) * 200, bz = Math.sin(i * 5.7) * 200, box = [bx, bz, bx + 16, bz + 16, hills(bx + 8, bz + 8) + 5], ey = hills(ex, ez) + 1.7;
    if (overLand(hills, ex, ey, ez, box) >= 0) continue;
    hid++;
    for (let a = 0; a <= 8; a++) for (let b = 0; b <= 8; b++) {
      const x = bx + 2 * a, z = bz + 2 * b, d = Math.hypot(x - ex, z - ez); let blocked = false;
      for (let q = 0.5; q < d && !blocked; q += 0.5) blocked = hills(ex + ((x - ex) * q) / d, ez + ((z - ez) * q) / d) > ey + ((box[4] - ey) * q) / d;
      assert.ok(blocked, `box ${i}: its top at ${x.toFixed(0)}, ${z.toFixed(0)} is in sight`);
    }
  }
  assert.ok(hid > 40, `${hid} hidden`);
  const S = 20, d = new Float32Array(2 * S); d[0] = 4; d[5] = 2; d[10] = 1; d[12] = 10; d[13] = 5; d[14] = -3; d[S] = d[S + 5] = d[S + 10] = 1; d[S + 12] = 20; d[S + 13] = 1;
  assert.deepEqual(cellReach({ off: 0, n: 2 }, d, S), [8, -3.5, 20.5, 0.5, 6]);
});

// the faces of a mesh (two triangles each, 6 indices) as their corners, turned by `at` a corner, that face the eye by their winding
const facing = (geo, at, eye) => {
  const out = [];
  for (let i = 0; i < geo.idx.length; i += 6) {
    const p = [...geo.idx.subarray(i, i + 6)].map((k) => at(geo.verts.subarray(k * 6, k * 6 + 3))), [a, b, c] = p;
    const u = b.map((v, q) => v - a[q]), w = c.map((v, q) => v - a[q]), n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    if (n[0] * (eye[0] - a[0]) + n[1] * (eye[1] - a[1]) + n[2] * (eye[2] - a[2]) > 0) out.push([...new Set(p.map((q) => q.map((v) => v.toFixed(6)).join()))].sort().join(' '));
  }
  return out.sort();
};

test('half a box: its corner mesh, turned to the eye, shows the very faces the whole box shows, from anywhere', () => {
  let s = 5; const r = () => (s = (s * 16807) % 2147483647) / 2147483647 * 2 - 1;
  const cube = cubeGeometry(), halves = [cornerGeometry(), cornerGeometry(true)];
  assert.deepEqual([cube, ...halves].map((g) => [g.verts.length / 6, g.idx.length / 3]), [[24, 12], [12, 6], [7, 6]]);
  const seen = [0, 0, 0, 0];
  for (let n = 0; n < 3000; n++) {
    const M = [[2 + r(), r() * 0.4, r() * 0.4], [r() * 0.4, 1.5 + r(), r() * 0.4], [r() * 0.4, r() * 0.4, 1.2 + r()]], near = n % 3 ? 3 : 0.8, eye = [r() * near, r() * near, r() * near];   // (leaning ones too; the eye inside some)
    const put = (p) => [0, 1, 2].map((q) => M[0][q] * p[0] + M[1][q] * p[1] + M[2][q] * p[2]);
    const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const side = [cross(M[1], M[2]), cross(M[2], M[0]), cross(M[0], M[1])].map((c) => (dot(c, eye) < 0 ? -1 : 1)), odd = side[0] * side[1] * side[2] < 0;
    const turn = (p) => put((odd ? [p[0], p[2], p[1]] : [...p]).map((v, q) => v * side[q]));   // (as the vertex shader does)
    const whole = facing(cube, put, eye); seen[whole.length]++;
    for (const h of halves) assert.deepEqual(facing(h, turn, eye), whole);
  }
  assert.ok(seen.every((q) => q > 50), `${seen} boxes with 0, 1, 2, 3 faces in sight`);
});

test('casters: every instance that can cast into the light\'s square and no cell taken whole for a corner of it', () => {
  let s = 9; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const S = 20, N = 4000, data = new Float32Array(N * S), sorted = new Float32Array(N * S), dst = new Float32Array(N * S);
  for (let i = 0; i < N; i++) { const o = i * S; data[o] = i % 50 ? 0.03 + r() * 3 : 0; data[o + 5] = i % 50 ? 0.03 + r() * 3 : 0; data[o + 10] = i % 50 ? 0.03 + r() * 0.3 : 0; data[o + 12] = r() * 300 - 150; data[o + 13] = r() * 10; data[o + 14] = r() * 300 - 150; data[o + 16] = i; }
  const { cells } = buildSizedCells(data, N, S, 32, sorted);
  const c = Math.cos(0.7), q = Math.sin(0.7), view = [c, q * 0.6, q * 0.8, 0, 0, 0.8, -0.6, 0, -q, c * 0.6, c * 0.8, 0, 0, 0, 0, 1], rects = [[10, -5, 60, 45], [-90, 60, 12, 20]];
  for (const thin of [0, 0.4]) {
    const got = new Set(), k = castCells(cells, sorted, dst, S, view, rects, thin * thin); for (let i = 0; i < k; i++) got.add(dst[i * S + 16]);
    assert.equal(got.size, k, 'each once'); let left = 0;
    for (let i = 0; i < N; i++) {
      const o = i * S, [x, y, z] = data.subarray(o + 12, o + 15), rad = Math.hypot(data[o], data[o + 5], data[o + 10]) / 2, mid = [data[o], data[o + 5], data[o + 10]].sort((a, b) => a - b)[1];
      const u = view[0] * x + view[4] * y + view[8] * z, v = view[1] * x + view[5] * y + view[9] * z, can = mid > 0 && rects.some((q) => Math.abs(u - q[0]) < q[2] + rad && Math.abs(v - q[1]) < q[3] + rad);
      if (can && mid > thin + 1e-6) assert.ok(got.has(i), `${i} casts`); else if (!can || mid < thin - 1e-6) { assert.ok(!got.has(i), `${i} casts nothing`); left++; }
    }
    assert.ok(k > 300 && left > 1000, `${k} cast, ${left} left out`);
  }
});
