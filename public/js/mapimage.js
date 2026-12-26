// The ground under the minimap and the deploy map (hud.js buildMapImage): its height's colour, shaded by its slope, S texels a side. No
// imports, so it runs in roadtex-worker.js too, on the map file as it arrives: 25-60 ms on an M1 Pro, all of it once on the
// page's own thread at every change of map.
export const imageSize = (size) => Math.round(512 * size / 400 / 16) * 16;   // (the same detail a metre on a bigger level)

// heights: the map's grid, res cells a side over size m; water: the waterline; snow, sand: the biome's (whether it has them) -> RGBA bytes
export function groundPixels({ heights, size, res }, S, { water = 0, snow = false, sand = false } = {}) {
  const N = res + 1, cell = size / res, half = size / 2, e = cell * 0.5, out = new Uint8ClampedArray(S * S * 4);
  // where in the grid each texel's column (and row: the map is square) reads: its height, then e before and e after it for its slope (at
  // the map's edge a little further in, so neither falls outside)
  const at0 = (w) => Math.min(Math.max((w + half) / cell, 0), res - 1e-4);
  const I = new Int32Array(S * 3), F = new Float64Array(S * 3);
  for (let x = 0; x < S; x++) for (let k = 0; k < 3; k++) {
    const g = at0(k ? Math.min(Math.max((x / S - 0.5) * size, e - half), half - e) + (k === 1 ? -e : e) : (x / S - 0.5) * size), i = Math.floor(g);
    I[x * 3 + k] = i; F[x * 3 + k] = g - i;
  }
  const at = (i, fx, j, fz) => {   // (the cell's two triangles, as shared/map.js groundOf reads them)
    const o = j * N + i, h10 = heights[o + 1], h01 = heights[o + N];
    if (fx + fz <= 1) { const h = heights[o]; return h + (h10 - h) * fx + (h01 - h) * fz; }
    const h = heights[o + N + 1]; return h + (h01 - h) * (1 - fx) + (h10 - h) * (1 - fz);
  };
  let o = 0;
  for (let y = 0; y < S; y++) {
    const j = I[y * 3], fz = F[y * 3], j0 = I[y * 3 + 1], fz0 = F[y * 3 + 1], j1 = I[y * 3 + 2], fz1 = F[y * 3 + 2];
    for (let x = 0; x < S; x++, o += 4) {
      const c = x * 3, i = I[c], fx = F[c], h = at(i, fx, j, fz);
      const dx = at(I[c + 2], F[c + 2], j, fz) - at(I[c + 1], F[c + 1], j, fz), dz = at(i, fx, j1, fz1) - at(i, fx, j0, fz0), l = Math.sqrt(dx * dx + 4 * e * e + dz * dz);
      const up = 2 * e / l, shade = 0.55 + 0.45 * Math.max(0, (dx * 0.5 + 2 * e * 0.7 + dz * 0.5) / l);
      let r, g, b;
      if (h < water) { r = 40; g = 80; b = 92; }
      else if (up < 0.75) { r = sand ? 124 : 110; g = sand ? 96 : 105; b = sand ? 74 : 98; }
      else if (sand) { const t = Math.min(1, h / 40); r = 176 + t * 30; g = 148 + t * 26; b = 104 + t * 22; }
      else if (snow) { const t = Math.min(1, h / 60); r = 196 + t * 30; g = 200 + t * 28; b = 208 + t * 26; }
      else { const t = Math.min(1, h / 30); r = 70 + t * 50; g = 92 + t * 30; b = 52 + t * 30; }
      out[o] = r * shade; out[o + 1] = g * shade; out[o + 2] = b * shade; out[o + 3] = 255;
    }
  }
  return out;
}
