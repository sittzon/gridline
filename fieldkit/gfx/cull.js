// Culling: view-frustum planes and sphere tests, and a cell index for static instances, so a frustum test is one
// per cell and each run of visible cells is one contiguous copy into the instance buffer.

// frustum planes from a column-major viewProj (Gribb-Hartmann), normalised, into P (Float32Array(24))
export function extractPlanes(m, P) {
  const rows = [[m[3] + m[0], m[7] + m[4], m[11] + m[8], m[15] + m[12]], [m[3] - m[0], m[7] - m[4], m[11] - m[8], m[15] - m[12]],
    [m[3] + m[1], m[7] + m[5], m[11] + m[9], m[15] + m[13]], [m[3] - m[1], m[7] - m[5], m[11] - m[9], m[15] - m[13]],
    [m[3] + m[2], m[7] + m[6], m[11] + m[10], m[15] + m[14]], [m[3] - m[2], m[7] - m[6], m[11] - m[10], m[15] - m[14]]];
  rows.forEach((r, i) => { const l = Math.hypot(r[0], r[1], r[2]); P.set([r[0] / l, r[1] / l, r[2] / l, r[3] / l], i * 4); });
  return P;
}
export function sphereVisible(P, x, y, z, r) {
  for (let i = 0; i < 6; i++) if (P[i * 4] * x + P[i * 4 + 1] * y + P[i * 4 + 2] * z + P[i * 4 + 3] < -r) return false;
  return true;
}

const GRID_N = 128, GRID_HALF = 64, CELL_OF = new Int32Array(GRID_N * GRID_N).fill(-1);   // (buildCells' table: -1 between calls)

function instanceRadius(data, o) {
  const ax = data[o], ay = data[o + 1], az = data[o + 2];
  const bx = data[o + 4], by = data[o + 5], bz = data[o + 6];
  const cx = data[o + 8], cy = data[o + 9], cz = data[o + 10];
  return 0.5 * Math.sqrt(ax * ax + ay * ay + az * az + bx * bx + by * by + bz * bz + cx * cx + cy * cy + cz * cz);
}

function includeInstance(cell, data, o) {
  const x = data[o + 12], y = data[o + 13], z = data[o + 14], r = instanceRadius(data, o);
  if (x - r < cell.min[0]) cell.min[0] = x - r; if (y - r < cell.min[1]) cell.min[1] = y - r; if (z - r < cell.min[2]) cell.min[2] = z - r;
  if (x + r > cell.max[0]) cell.max[0] = x + r; if (y + r > cell.max[1]) cell.max[1] = y + r; if (z + r > cell.max[2]) cell.max[2] = z + r;
}

function finishCellBounds(cell) {
  const { min, max } = cell;
  cell.c = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
  const dx = max[0] - min[0], dy = max[1] - min[1], dz = max[2] - min[2];
  cell.r = Math.sqrt(dx * dx + dy * dy + dz * dz) / 2;
}

export function cellContainsInstance(cell, instance) {
  const [x, y, z] = cell.c;
  return Math.hypot(instance[12] - x, instance[13] - y, instance[14] - z) + instanceRadius(instance, 0) <= cell.r + 1e-3;
}

// Refresh one cell's culling sphere after its existing slots have been patched.
export function refitCellBounds(cell, data, stride) {
  cell.min.fill(Infinity);
  cell.max.fill(-Infinity);
  for (let i = cell.off; i < cell.off + cell.n; i++) includeInstance(cell, data, i * stride);
  finishCellBounds(cell);
}

// Sort `n` instances of `stride` floats (a column-major 4x4 transform first: axes at 0-2, 4-6, 8-10, translation at
// 12-14) into square cells of `cell` metres on x/z. data is reordered in place (cell by cell); the cells come back
// with their run of instances (off, n) and a bounding sphere (c, r) round the instances' own bounding spheres.
// out: a Float32Array (at least n * stride) to sort into instead - data is then left as it was (no copy back, no
// new array: the caller's scratch stays scratch; a rebuild after every destruction in a fight)
// perm (optional, an Int32Array of n): filled with each instance's index in the sorted output, so a caller can find
// and change one instance later without sorting again.
export function buildCells(data, n, stride, cell = 32, out = null, perm = null) {
  // a bucket sort: there are few cells and many instances (a comparison sort over 30k instances was most of a
  // static rebuild); stable, so instances keep their order within a cell
  // (a cell's number from a table over the 128 x 128 cells round the origin - a Map lookup per instance was most of
  // the sort; one beyond it falls back on the Map)
  const S = stride, slot = new Int32Array(n), index = new Map(), counts = [], keys = [], touched = [];
  for (let i = 0; i < n; i++) {
    const cz = Math.floor(data[i * S + 14] / cell), cx = Math.floor(data[i * S + 12] / cell), k = cz * 4096 + cx;
    let c;
    if (cx >= -GRID_HALF && cx < GRID_HALF && cz >= -GRID_HALF && cz < GRID_HALF) {
      const t = (cz + GRID_HALF) * GRID_N + cx + GRID_HALF;
      c = CELL_OF[t];
      if (c < 0) { c = CELL_OF[t] = counts.length; touched.push(t); keys.push(k); counts.push(0); }
    } else {
      c = index.get(k);
      if (c === undefined) { c = counts.length; index.set(k, c); keys.push(k); counts.push(0); }
    }
    slot[i] = c; counts[c]++;
  }
  for (const t of touched) CELL_OF[t] = -1;
  const order = keys.map((_, c) => c).sort((a, b) => keys[a] - keys[b]), rank = new Int32Array(counts.length), cells = [], next = new Int32Array(counts.length);
  let off = 0;
  for (const c of order) { rank[c] = cells.length; next[c] = off; cells.push({ key: keys[c], off, n: counts[c], min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] }); off += counts[c]; }
  const sorted = out || new Float32Array(n * S);
  for (let i = 0; i < n; i++) {
    const c = slot[i], o = i * S, di = next[c]++, d = di * S, b = cells[rank[c]];
    if (perm) perm[i] = di;
    for (let q = 0; q < S; q++) sorted[d + q] = data[o + q];
    includeInstance(b, data, o);
  }
  for (const k of cells) finishCellBounds(k);
  if (!out) data.set(sorted.subarray(0, n * S));
  return { sorted, cells };
}

// Order each cell's instances by size, largest first, and note their sizes: c.sizes, the instances' bounding diameters
// in that order (descending), so a cull can take only the part of a cell that's big enough to see from where it stands
// (cullCells' take, cellTake). Largest first also draws a cell's big occluders before what they hide. n: the instances
// in `sorted`; perm (buildCells' output, each input's slot) is updated to the new slots. measure(data, o): an
// instance's size (default: its bounding diameter; shownSize: what it covers, so a thin piece counts as thin).
export const diameter = (data, o) => 2 * instanceRadius(data, o);
// the side of the square an instance covers at most: the root of its two longest axes' product (a 0.6 m sill 5 cm
// thick counts as 0.17 m, a 1 m cube as 1 m)
export function shownSize(data, o) {
  // (squared lengths, one root at the end: Math.hypot is slow in some engines and this runs per instance per rebuild)
  const x0 = data[o], x1 = data[o + 1], x2 = data[o + 2], y0 = data[o + 4], y1 = data[o + 5], y2 = data[o + 6], z0 = data[o + 8], z1 = data[o + 9], z2 = data[o + 10];
  const a = x0 * x0 + x1 * x1 + x2 * x2, b = y0 * y0 + y1 * y1 + y2 * y2, c = z0 * z0 + z1 * z1 + z2 * z2;
  const top = Math.max(a, b, c), mid = a + b + c - top - Math.min(a, b, c);
  return Math.sqrt(Math.sqrt(top * mid));
}
// (each instance's sort key packs its size's float32 bits, inverted so larger sorts first, above its index in the cell,
// into one exactly-held double: a native numeric sort of a Float64Array, no comparator - a comparator sort of a JS array
// and a subarray per instance were most of a static rebuild's cell step, worst in engines that sort in script)
const SIZE_BITS = new Float32Array(1), SIZE_U32 = new Uint32Array(SIZE_BITS.buffer), IDX_SPAN = 2 ** 21;
export function sortCellsBySize(sorted, cells, stride, n, perm = null, measure = diameter) {
  const S = stride, to = perm ? new Int32Array(n) : null;
  let tmp = new Float32Array(0), keys = new Float64Array(0);
  for (const c of cells) {
    const m = c.n;
    if (m > IDX_SPAN) throw new Error('sortCellsBySize: too many instances in one cell');
    if (keys.length < m) keys = new Float64Array(m * 2);
    if (tmp.length < m * S) tmp = new Float32Array(m * S * 2);
    for (let i = 0; i < m; i++) {
      SIZE_BITS[0] = measure(sorted, (c.off + i) * S);   // (sizes are >= 0: their float32 bits order as the sizes do)
      keys[i] = (0xffffffff - SIZE_U32[0]) * IDX_SPAN + i;
    }
    const ks = keys.subarray(0, m).sort();
    const sizes = c.sizes = new Float32Array(m);
    for (let j = 0; j < m; j++) {
      const k = ks[j], i = k % IDX_SPAN;
      SIZE_U32[0] = 0xffffffff - (k - i) / IDX_SPAN; sizes[j] = SIZE_BITS[0];
      const from = (c.off + i) * S, at = j * S;
      for (let q = 0; q < S; q++) tmp[at + q] = sorted[from + q];
      if (to) to[c.off + i] = c.off + j;
    }
    sorted.set(tmp.subarray(0, m * S), c.off * S);
  }
  if (perm) for (let i = 0; i < n; i++) perm[i] = to[perm[i]];
}
// buildCells and sortCellsBySize in one: each instance's cell and size worked out from data as it stands, the order
// found on indices alone (a radix sort by size over all of them, then dealt into the cells: size descending, ties in
// input order, as sortCellsBySize's keys sort), and the instances copied once, straight into `out` - the pair copies
// every instance three times (into the cells, out to a scratch array by size, back again) and sorts each cell.
// Gives the same sorted data, cells (off, n, c, r, sizes) and perm as buildCells then sortCellsBySize; c.sizes are views
// into one array. out: required (n * stride at least); perm: optional, as buildCells'
const SC = { slot: new Int32Array(0), order: new Int32Array(0), tmp: new Int32Array(0), ks: new Uint32Array(0), cnt: new Int32Array(65536) };   // (scratch, kept between calls)
export function buildSizedCells(data, n, stride, cell = 32, out, perm = null, measure = diameter) {
  const S = stride;
  if (SC.slot.length < n) { const m = Math.ceil(n * 1.2); SC.slot = new Int32Array(m); SC.order = new Int32Array(m); }
  const slot = SC.slot, sizes = new Float32Array(n);   // (the cells' sizes: theirs to keep, one array)
  const index = new Map(), counts = [], keys = [], touched = [];
  for (let i = 0; i < n; i++) {
    const cz = Math.floor(data[i * S + 14] / cell), cx = Math.floor(data[i * S + 12] / cell), k = cz * 4096 + cx;
    let c;
    if (cx >= -GRID_HALF && cx < GRID_HALF && cz >= -GRID_HALF && cz < GRID_HALF) {
      const t = (cz + GRID_HALF) * GRID_N + cx + GRID_HALF;
      c = CELL_OF[t];
      if (c < 0) { c = CELL_OF[t] = counts.length; touched.push(t); keys.push(k); counts.push(0); }
    } else {
      c = index.get(k);
      if (c === undefined) { c = counts.length; index.set(k, c); keys.push(k); counts.push(0); }
    }
    slot[i] = c; counts[c]++;
  }
  for (const t of touched) CELL_OF[t] = -1;
  const corder = keys.map((_, c) => c).sort((a, b) => keys[a] - keys[b]), next = new Int32Array(counts.length), cells = [], byC = new Array(counts.length);
  let off = 0;
  for (const c of corder) { next[c] = off; cells.push(byC[c] = { key: keys[c], off, n: counts[c], min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] }); off += counts[c]; }
  // the order without comparisons: every instance's size key (its float32 bits inverted, so larger first) radix-sorted
  // over all of them at once in two stable 16-bit passes, then dealt into the cells in that order (stable again) - so
  // each cell's run is size descending with ties in input order, as sortCellsBySize's keys sort them. A native sort
  // per cell had been most of a rebuild's cell step
  const ks = SC.ks.length >= n ? SC.ks : (SC.ks = new Uint32Array(Math.ceil(n * 1.2))), a = SC.order, b2 = SC.tmp.length >= n ? SC.tmp : (SC.tmp = new Int32Array(Math.ceil(n * 1.2)));
  for (let i = 0; i < n; i++) { SIZE_BITS[0] = measure(data, i * S); ks[i] = 0xffffffff - SIZE_U32[0]; a[i] = i; }
  const cnt = SC.cnt;
  for (let pass = 0, src = a, dst = b2; pass < 2; pass++, [src, dst] = [dst, src]) {
    const sh = pass * 16;
    cnt.fill(0);
    for (let i = 0; i < n; i++) cnt[(ks[src[i]] >>> sh) & 0xffff]++;
    for (let i = 0, t = 0; i < 65536; i++) { const c = cnt[i]; cnt[i] = t; t += c; }
    for (let i = 0; i < n; i++) { const v = src[i]; dst[cnt[(ks[v] >>> sh) & 0xffff]++] = v; }
  }   // (two passes: the order is back in a)
  for (let j = 0; j < n; j++) {
    const i = a[j], c = slot[i], at = next[c]++, bc = byC[c], d = at * S, o = i * S;
    for (let q = 0; q < S; q++) out[d + q] = data[o + q];
    SIZE_U32[0] = 0xffffffff - ks[i]; sizes[at] = SIZE_BITS[0];
    if (perm) perm[i] = at;
    includeInstance(bc, data, o);
  }
  for (const bc of cells) { bc.sizes = sizes.subarray(bc.off, bc.off + bc.n); finishCellBounds(bc); }
  return { sorted: out, cells };
}

// How many of a size-sorted cell's instances are at least minPx across for a camera at cp with `k` pixels per radian
// (render height / (2 tan(fov / 2))): measured at the nearest point of the cell's sphere, so never too few. A cell
// without sizes (unsorted, or patched with something bigger than its slot) is taken whole.
export function cellTake(c, cp, k, minPx) {
  const s = c.sizes;
  if (!s || !c.n) return c.n;
  const d = Math.hypot(c.c[0] - cp[0], c.c[1] - cp[1], c.c[2] - cp[2]) - c.r;
  if (d <= 1) return c.n;
  const least = (minPx * d) / k;
  if (s[c.n - 1] >= least) return c.n;
  let lo = 0, hi = c.n;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (s[mid] >= least) lo = mid + 1; else hi = mid; }
  return lo;
}
// The size a slot of a size-sorted cell was sorted at: an instance written into it later (a patch) that is bigger
// would be cut too soon, so the caller drops the cell's sizes (cellTake then takes it whole)
export function fitsSlot(cell, slot, data, o, measure = diameter) {
  return !cell.sizes || measure(data, o) <= cell.sizes[slot - cell.off] + 1e-4;
}

// Copy the instances of every cell that passes visible(cx, cy, cz, r) from src into dst, runs of neighbouring visible
// cells at once; returns how many instances were copied. take(c) (optional): how many of the cell's instances to copy,
// from its start (a size-sorted cell: cellTake). (visible also gets the cell itself, last.)
export function cullCells(cells, src, dst, stride, visible, take = null) {
  const S = stride;
  let k = 0, run = -1, end = 0;
  for (const c of cells) {
    const m = !visible(c.c[0], c.c[1], c.c[2], c.r, c) ? 0 : take ? take(c) : c.n;
    if (m <= 0) { if (run >= 0) { dst.set(src.subarray(run * S, end * S), k * S); k += end - run; run = -1; } continue; }
    if (run >= 0 && c.off === end) end = c.off + m;   // (after a cell taken in part, end stops short of the next: a new run)
    else { if (run >= 0) { dst.set(src.subarray(run * S, end * S), k * S); k += end - run; } run = c.off; end = c.off + m; }
  }
  if (run >= 0) { dst.set(src.subarray(run * S, end * S), k * S); k += end - run; }
  return k;
}

// The instances of the cells that can cast into an orthographic shadow map, or some parts of it: the light's view matrix
// and the rectangles there ([[x, y, half width, half height], ...]). A cell across an edge has each of its instances tried
// (of a 32 m cell the map reaches a corner of, most lie outside it); minMid2: instances whose middle side squared is under
// it are left out everywhere (too thin for the map's texels; a flattened one always). Copies runs from src to dst,
// returns how many
export function castCells(cells, src, dst, stride, view, rects, minMid2 = 0) {
  const S = stride, V = view, N = rects.length, least = Math.max(minMid2, 1e-12);
  let k = 0;
  for (const c of cells) {
    const [x, y, z] = c.c, u = V[0] * x + V[4] * y + V[8] * z + V[12], v = V[1] * x + V[5] * y + V[9] * z + V[13], r = c.r;
    let some = false, all = false;
    for (let q = 0; q < N && !all; q++) {
      const R = rects[q], a = Math.abs(u - R[0]), b = Math.abs(v - R[1]);
      if (a < R[2] + r && b < R[3] + r) { some = true; all = a < R[2] - r && b < R[3] - r; }
    }
    if (!some) continue;
    let run = -1;
    for (let i = c.off, end = c.off + c.n; i <= end; i++) {
      let on = false;
      if (i < end) {
        const o = i * S, a0 = src[o], a1 = src[o + 1], a2 = src[o + 2], b0 = src[o + 4], b1 = src[o + 5], b2 = src[o + 6], c0 = src[o + 8], c1 = src[o + 9], c2 = src[o + 10];
        const a = a0 * a0 + a1 * a1 + a2 * a2, b = b0 * b0 + b1 * b1 + b2 * b2, d = c0 * c0 + c1 * c1 + c2 * c2;
        const mid = a > b ? (b > d ? b : a > d ? d : a) : a > d ? a : b > d ? d : b;
        if (mid >= least) {
          on = all;
          if (!on) {
            const px = src[o + 12], py = src[o + 13], pz = src[o + 14], h = 0.5 * Math.sqrt(a + b + d), pu = V[0] * px + V[4] * py + V[8] * pz + V[12], pv = V[1] * px + V[5] * py + V[9] * pz + V[13];
            for (let q = 0; q < N && !on; q++) { const R = rects[q]; on = Math.abs(pu - R[0]) < R[2] + h && Math.abs(pv - R[1]) < R[3] + h; }
          }
        }
      }
      if (on) { if (run < 0) run = i; } else if (run >= 0) { dst.set(src.subarray(run * S, i * S), k * S); k += i - run; run = -1; }
    }
  }
  return k;
}

// cullCells in two runs: what big(c) takes of each visible cell (its largest instances, from its start) first, then the
// rest of what take(c) takes. Gives { n, big }: how many were copied, and how many of them, from dst's start, are the
// big ones - enough for a depth pre-pass, which only needs what hides something.
// each (optional, { eye, k, minPx, within, P }): a cell nearer than `within` m has the rest of its instances tried one by
// one - at least minPx across from where each stands (cellTake measures to the cell's near edge: of a 32 m cell 20 m off
// it takes pieces a third of that size at its far side) and in the frustum P
export function cullCellsBigFirst(cells, src, dst, stride, visible, take, big, each = null) {
  const S = stride, rest = [];
  let k = 0;
  const copy = (from, m) => { dst.set(src.subarray(from * S, (from + m) * S), k * S); k += m; };
  for (const c of cells) {
    const m = visible(c.c[0], c.c[1], c.c[2], c.r, c) ? take(c) : 0;
    if (m <= 0) continue;
    const b = Math.min(m, big(c));
    if (b > 0) copy(c.off, b);
    if (m > b) rest.push(c, b, m);
  }
  const n = k;
  for (let i = 0; i < rest.length; i += 3) {
    const c = rest[i], b = rest[i + 1], m = rest[i + 2], sizes = c.sizes;
    if (!each || !sizes || Math.hypot(c.c[0] - each.eye[0], c.c[1] - each.eye[1], c.c[2] - each.eye[2]) - c.r > each.within) { copy(c.off + b, m - b); continue; }
    const [ex, ey, ez] = each.eye, P = each.P, q2 = (each.k / each.minPx) ** 2;
    for (let j = b; j < m; j++) {
      const o = (c.off + j) * S, x = src[o + 12], y = src[o + 13], z = src[o + 14], dx = x - ex, dy = y - ey, dz = z - ez, s = sizes[j];
      if (s * s * q2 < dx * dx + dy * dy + dz * dz) continue;
      const r = instanceRadius(src, o);
      if (P[0] * x + P[1] * y + P[2] * z + P[3] < -r || P[4] * x + P[5] * y + P[6] * z + P[7] < -r || P[8] * x + P[9] * y + P[10] * z + P[11] < -r || P[12] * x + P[13] * y + P[14] * z + P[15] < -r || P[16] * x + P[17] * y + P[18] * z + P[19] < -r) continue;
      for (let q = 0, d = k * S; q < S; q++) dst[d + q] = src[o + q];
      k++;
    }
  }
  return { n: k, big: n };
}

// Is anything in a box - [x0, z0, x1, z1, top], from the ground up to `top` - in sight over the land for an eye at
// (ex, ey, ez)? Gives which of the RIM's points is, or -1: all of it wholly behind the land. A line to a point under
// another crosses the ground under the line to that one, so only the top is tried: sixteen points round it, each hidden
// by land `margin` m over the line somewhere on the way (looked at every `step` m; a ridge missed between two only has
// the box drawn). The eye may then move somewhat less than `margin` before it's asked again; `first`, the point in sight
// the last time, is tried first: mostly the only one that has to be. heightAt(x, z): the ground as drawn.
const RIM = []; for (let i = 0; i <= 4; i++) for (let j = 0; j <= 4; j++) if (i % 4 === 0 || j % 4 === 0) RIM.push([i / 4, j / 4]);
export function overLand(heightAt, ex, ey, ez, box, margin = 1, first = 0, step = 5) {
  const [x0, z0, x1, z1, top] = box;
  if (ex > x0 - step && ex < x1 + step && ez > z0 - step && ez < z1 + step) return 0;
  for (let k = 0; k < RIM.length; k++) {
    const at = (first + k) % RIM.length, dx = x0 + (x1 - x0) * RIM[at][0] - ex, dz = z0 + (z1 - z0) * RIM[at][1] - ez, dy = top - ey;
    const n = Math.ceil(Math.sqrt(dx * dx + dz * dz) / step);
    let q = 1;
    for (; q < n; q++) { const t = q / n; if (heightAt(ex + dx * t, ez + dz * t) > ey + dy * t + margin) break; }
    if (q >= n) return at;
  }
  return -1;
}
// What a cell's instances reach across the ground and up, for overLand: [x0, z0, x1, z1, top]
export function cellReach(c, data, stride) {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity, top = -Infinity;
  for (let i = c.off; i < c.off + c.n; i++) {
    const o = i * stride, x = data[o + 12], y = data[o + 13], z = data[o + 14];
    const ex = (Math.abs(data[o]) + Math.abs(data[o + 4]) + Math.abs(data[o + 8])) / 2, ey = (Math.abs(data[o + 1]) + Math.abs(data[o + 5]) + Math.abs(data[o + 9])) / 2, ez = (Math.abs(data[o + 2]) + Math.abs(data[o + 6]) + Math.abs(data[o + 10])) / 2;
    if (x - ex < x0) x0 = x - ex; if (x + ex > x1) x1 = x + ex; if (z - ez < z0) z0 = z - ez; if (z + ez > z1) z1 = z + ez; if (y + ey > top) top = y + ey;
  }
  return [x0, z0, x1, z1, top];
}
