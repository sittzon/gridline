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
  const S = stride, key = new Int32Array(n), order = new Uint32Array(n);
  for (let i = 0; i < n; i++) { order[i] = i; key[i] = Math.floor(data[i * S + 14] / cell) * 4096 + Math.floor(data[i * S + 12] / cell); }
  order.sort((a, b) => key[a] - key[b]);
  const sorted = new Float32Array(n * S), cells = [];
  let c = null;
  for (let j = 0; j < n; j++) {
    const i = order[j], o = i * S;
    sorted.set(data.subarray(o, o + S), j * S);
    const x = data[o + 12], y = data[o + 13], z = data[o + 14];
    const r = 0.5 * Math.hypot(Math.hypot(data[o], data[o + 1], data[o + 2]), Math.hypot(data[o + 4], data[o + 5], data[o + 6]), Math.hypot(data[o + 8], data[o + 9], data[o + 10]));
    if (!c || c.key !== key[i]) { c = { key: key[i], off: j, n: 0, min: [x - r, y - r, z - r], max: [x + r, y + r, z + r] }; cells.push(c); }
    c.n++;
    c.min[0] = Math.min(c.min[0], x - r); c.min[1] = Math.min(c.min[1], y - r); c.min[2] = Math.min(c.min[2], z - r);
    c.max[0] = Math.max(c.max[0], x + r); c.max[1] = Math.max(c.max[1], y + r); c.max[2] = Math.max(c.max[2], z + r);
  }
  for (const k of cells) { k.c = [(k.min[0] + k.max[0]) / 2, (k.min[1] + k.max[1]) / 2, (k.min[2] + k.max[2]) / 2]; k.r = Math.hypot(k.max[0] - k.min[0], k.max[1] - k.min[1], k.max[2] - k.min[2]) / 2; }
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
