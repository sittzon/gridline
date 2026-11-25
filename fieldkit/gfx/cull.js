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

// Copy the instances of every cell that passes visible(cx, cy, cz, r) from src into dst, runs of neighbouring visible
// cells at once; returns how many instances were copied.
export function cullCells(cells, src, dst, stride, visible) {
  const S = stride;
  let k = 0, run = -1, end = 0;
  for (const c of cells) {
    if (!visible(c.c[0], c.c[1], c.c[2], c.r)) { if (run >= 0) { dst.set(src.subarray(run * S, end * S), k * S); k += end - run; run = -1; } continue; }
    if (run >= 0 && c.off === end) end = c.off + c.n;
    else { if (run >= 0) { dst.set(src.subarray(run * S, end * S), k * S); k += end - run; } run = c.off; end = c.off + c.n; }
  }
  if (run >= 0) { dst.set(src.subarray(run * S, end * S), k * S); k += end - run; }
  return k;
}
