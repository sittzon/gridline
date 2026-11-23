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

// Sort `n` instances of `stride` floats (a column-major 4x4 transform first: axes at 0-2, 4-6, 8-10, translation at
// 12-14) into square cells of `cell` metres on x/z. data is reordered in place (cell by cell); the cells come back
// with their run of instances (off, n) and a bounding sphere (c, r) round the instances' own bounding spheres.
export function buildCells(data, n, stride, cell = 32) {
  // a bucket sort: there are few cells and many instances (a comparison sort over 30k instances was most of a
  // static rebuild); stable, so instances keep their order within a cell
  const S = stride, key = new Int32Array(n), slot = new Int32Array(n), index = new Map(), counts = [];
  for (let i = 0; i < n; i++) {
    const k = key[i] = Math.floor(data[i * S + 14] / cell) * 4096 + Math.floor(data[i * S + 12] / cell);
    let c = index.get(k); if (c === undefined) { c = counts.length; index.set(k, c); counts.push(0); }
    slot[i] = c; counts[c]++;
  }
  const order = [...index.keys()].sort((a, b) => a - b), rank = new Int32Array(counts.length), cells = [], next = new Int32Array(counts.length);
  let off = 0;
  for (const k of order) { const c = index.get(k); rank[c] = cells.length; next[c] = off; cells.push({ key: k, off, n: counts[c], min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] }); off += counts[c]; }
  const sorted = new Float32Array(n * S), len = (a, b, c) => Math.sqrt(a * a + b * b + c * c);
  for (let i = 0; i < n; i++) {
    const c = slot[i], o = i * S, d = next[c]++ * S, b = cells[rank[c]];
    for (let q = 0; q < S; q++) sorted[d + q] = data[o + q];
    const x = data[o + 12], y = data[o + 13], z = data[o + 14];
    const r = 0.5 * len(len(data[o], data[o + 1], data[o + 2]), len(data[o + 4], data[o + 5], data[o + 6]), len(data[o + 8], data[o + 9], data[o + 10]));
    if (x - r < b.min[0]) b.min[0] = x - r; if (y - r < b.min[1]) b.min[1] = y - r; if (z - r < b.min[2]) b.min[2] = z - r;
    if (x + r > b.max[0]) b.max[0] = x + r; if (y + r > b.max[1]) b.max[1] = y + r; if (z + r > b.max[2]) b.max[2] = z + r;
  }
  for (const k of cells) { k.c = [(k.min[0] + k.max[0]) / 2, (k.min[1] + k.max[1]) / 2, (k.min[2] + k.max[2]) / 2]; k.r = len(k.max[0] - k.min[0], k.max[1] - k.min[1], k.max[2] - k.min[2]) / 2; }
  data.set(sorted.subarray(0, n * S));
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
