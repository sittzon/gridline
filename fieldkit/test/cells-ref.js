// The plain way of doing what gfx/cull.js buildSizedCells does in one pass: each instance put in its square cell, a
// cell's instances sorted by size, largest first (ties in input order), one after another. Slow and easy to follow:
// what buildSizedCells is checked against.
import { refitCellBounds } from '../gfx/cull.js';

export function plainSizedCells(data, n, stride, cell, measure) {
  const at = new Map(), sorted = new Float32Array(n * stride), perm = new Int32Array(n), cells = [], f32 = Math.fround;
  for (let i = 0; i < n; i++) {
    const key = Math.floor(data[i * stride + 14] / cell) * 4096 + Math.floor(data[i * stride + 12] / cell);
    if (!at.has(key)) at.set(key, []);
    at.get(key).push(i);
  }
  let off = 0;
  for (const key of [...at.keys()].sort((a, b) => a - b)) {
    const size = (i) => f32(measure(data, i * stride)), list = at.get(key).sort((a, b) => size(b) - size(a) || a - b);
    list.forEach((i, j) => { perm[i] = off + j; sorted.set(data.subarray(i * stride, (i + 1) * stride), (off + j) * stride); });
    const c = { key, off, n: list.length, min: [0, 0, 0], max: [0, 0, 0], sizes: Float32Array.from(list, size) };
    refitCellBounds(c, sorted, stride);
    cells.push(c); off += list.length;
  }
  return { sorted, cells, perm };
}
