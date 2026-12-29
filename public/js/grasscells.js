// Where a clump of grass may stand, worked out on the CPU (in the map's worker, roadtex-worker.js) by the rules GRASS_BAKE_FS bakes them by,
// for ClumpList (grass.js): the lists of what's worth drawing. They had been read back from the GPU, but Chrome makes the page wait for its
// whole graphics process at every getBufferSubData, whatever a fence says: 16-57 ms a read with the card busy, several a second while running.
// It must never leave out a clump the shader would grow: a clump's own random numbers are whole-number arithmetic, the same to the bit on
// every GPU (`cellRand`), each other rule is taken a little to the generous side (the noise comes out some hundredths apart from one GPU to
// the next: `SURE`), and what only thins the grass out while a match goes on (craters, tracks) or a little
// everywhere (the trees' shade) is left out. Change the two together (test/grass.test.js).
// No imports: a worker's file.
const f = Math.fround, K = f(0.1031), C = f(33.33), SURE = 0.03;
const fract = (v) => f(v - Math.floor(v));
export function cellRand(x, y, salt) {   // (the same lines as in GRASS_BAKE_FS)
  let n = (Math.imul(x, 1597334677) ^ Math.imul(y, 3812015801)) + Math.imul(salt, 2654435769) | 0;
  n ^= n >>> 15; n = Math.imul(n, 739982445); n ^= n >>> 12; n = Math.imul(n, 695872825); n ^= n >>> 15;
  return (n >>> 8) / 16777216;
}
export function hash12(x, y) {   // (as in the shaders, but for how a GPU rounds: a few hundredths, and by 0 or 1 it may come out at the other end)
  let a = fract(f(f(x) * K)), b = fract(f(f(y) * K));
  const d = f(f(f(a * f(b + C)) + f(b * f(a + C))) + f(a * f(a + C)));   // dot(p3, p3.yzx + 33.33), p3 = (a, b, a)
  const c = f(a + d); b = f(b + d);
  return fract(f(f(c + b) * c));
}
const step = (a, b, x) => { const t = x <= a ? 0 : x >= b ? 1 : (x - a) / (b - a); return t * t * (3 - 2 * t); };
// value noise, no less than the shader's (up 1), or no more (-1)
const high = (h) => (h < SURE ? 1 : Math.min(1, h + SURE)), low = (h) => (h > 1 - SURE ? 0 : Math.max(0, h - SURE));
function noise(x, y, up) {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy, ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  let a = hash12(ix, iy), b = hash12(ix + 1, iy), c = hash12(ix, iy + 1), d = hash12(ix + 1, iy + 1);
  const to = up > 0 ? high : low; a = to(a); b = to(b); c = to(c); d = to(d);
  return (a + (b - a) * ux) * (1 - uy) + (c + (d - c) * ux) * uy;
}

// G: { heights, size, res } a map's ground, roads: its road texture's texels (roadtex.js, two bytes each), S a side; flags, plots: the
// numbers the shader has them in (four a flag, eight a field); dens: the biome's grass
// -> (tx, tz, def, T, out, o): the clumps of tile (tx, tz) of a ring (RINGS), T cells a side, into `out` from o on, five numbers each: its
// cell in the tile (row by row), where it stands (x, z), when it drops out at a ring's edge, how large it is; and how many
export function grassCells({ heights: H, size, res }, roads, S, flags, plots, dens) {
  const half = size / 2, cell = size / res, N = res + 1;
  const at = (i, j) => H[(j < 0 ? 0 : j > res ? res : j) * N + (i < 0 ? 0 : i > res ? res : i)];
  // the road texture as the GPU reads it between texels
  const rt = (x, z, c) => {
    const u = (x + half) / size * S - 0.5, v = (z + half) / size * S - 0.5, i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j;
    const i0 = i < 0 ? 0 : i, i1 = i + 1 > S - 1 ? S - 1 : i + 1, j0 = (j < 0 ? 0 : j) * S, j1 = (j + 1 > S - 1 ? S - 1 : j + 1) * S;
    return ((roads[(j0 + i0) * 2 + c] * (1 - a) + roads[(j0 + i1) * 2 + c] * a) * (1 - b) + (roads[(j1 + i0) * 2 + c] * (1 - a) + roads[(j1 + i1) * 2 + c] * a) * b) / 255;
  };
  const slope = (x, z) => {   // (groundSmooth's: the grid's central differences, between its samples)
    const gx = (x + half) / cell, gz = (z + half) / cell, i = Math.floor(gx), j = Math.floor(gz), a = gx - i, b = gz - j;
    let sx = 0, sz = 0;
    for (let q = 0; q < 4; q++) { const p = i + (q & 1), r = j + (q >> 1), w = (q & 1 ? a : 1 - a) * (q >> 1 ? b : 1 - b); sx += w * (at(p + 1, r) - at(p - 1, r)); sz += w * (at(p, r + 1) - at(p, r - 1)); }
    return Math.sqrt(sx * sx + sz * sz) / (2 * cell);
  };
  const height = (x, z) => {
    const gx = (x + half) / cell, gz = (z + half) / cell, i = Math.floor(gx), j = Math.floor(gz), a = gx - i, b = gz - j, h01 = at(i + 1, j), h10 = at(i, j + 1);
    return a + b <= 1 ? (h01 - at(i, j)) * a + (h10 - at(i, j)) * b + at(i, j) : at(i + 1, j + 1) + (h10 - at(i + 1, j + 1)) * (1 - a) + (h01 - at(i + 1, j + 1)) * (1 - b);
  };
  return (tx, tz, def, T, out, o) => {
    const sp = def.spacing, near = def.near ? 1 : 0, o0 = o;
    for (let j = 0; j < T; j++) for (let i = 0; i < T; i++) {
      const gx = tx * T + i, gz = tz * T + j, x = (gx + cellRand(gx, gz, near)) * sp, z = (gz + cellRand(gx, gz, 2)) * sp;
      const edge = Math.max(Math.abs(x), Math.abs(z)); if (edge > half + 0.05) continue;
      if (dens < 0.999 && cellRand(gx, gz, 4) > dens * (0.25 + 1.5 * step(0.35, 0.75, noise(x * 0.11 + 13, z * 0.11 + 13, 1))) + 0.001) continue;
      const h = height(x, z) + 0.02;   // (under water a few sparse ones stand all the same)
      const meadow = step(0.30, 0.55, noise(x * 0.07, z * 0.07, 1)) * 0.85 + 0.15;
      let d = meadow * step(0.6, 1.2, h) * (1 - step(0.55, 0.9, slope(x, z) - 0.02));
      for (let q = 0; q < flags.length; q += 4) { const a = x - flags[q], b = z - flags[q + 1]; if (a * a + b * b < 961) d *= step(24, 31, Math.sqrt(a * a + b * b) + 0.05); }
      // the farm fields: none but standing wheat, clear of its tramlines
      let wheat = false, field = 0;
      for (let q = 0; q < plots.length && plots[q + 4] > 0; q += 8) {
        const a = x - plots[q], b = z - plots[q + 1], l = a * plots[q + 2] + b * plots[q + 3], m = b * plots[q + 2] - a * plots[q + 3], e = Math.min(plots[q + 4] - Math.abs(l), plots[q + 5] - Math.abs(m));
        if (e <= -2) continue;
        if (plots[q + 6] > 2.5) { if (e > 3.45) wheat = true; else field = e < 3.4 && e > 1 ? 1 : 0; }
        else field = Math.max(0, step(-0.35, 0.05, e + (noise(x * 0.45, z * 0.45, -1) - 0.5) * 0.9 - 0.06));
        break;
      }
      const r3 = cellRand(gx, gz, 3), big = (0.45 + r3 * 0.65) * (0.7 + meadow * 0.5);
      let s;
      if (wheat) s = big;
      else {
        d *= 1 - field;
        if (r3 * 0.6 + 0.2 > d + 0.301) continue;
        s = big * (1 - field);
        if (def.wide) s *= step(0.02, 0.15, d + 0.004);
      }
      if (def.near) s *= 1.15;
      const rd = (1 - rt(x, z, 0)) * 4;   // (roads: bare tracks, short grass on the crown; none on the paving)
      s *= Math.max(step(1.4, 2.3, rd + 0.06), (1 - step(0.2, 0.42, rd - 0.06)) * 0.45);
      s *= step(2.0, 2.6, (1 - rt(x, z, 1)) * 4 + 0.06) * (1 - step(half - 6, half, edge - 0.05));
      if (s < 0.0099) continue;
      const th = cellRand(gx, gz, 5);
      out[o] = j * T + i; out[o + 1] = x; out[o + 2] = z; out[o + 3] = 0.2 + Math.min(1, th + 0.004) * 0.799; out[o + 4] = s; o += 5;
    }
    return (o - o0) / 5;
  };
}
