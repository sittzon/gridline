// The clouds' shadow, worked out once: how thick the layer is that shades the ground (shaders.js cloudShadow), as a picture that repeats
// every CLOUD_TILE metres. It never changes, it only drifts, so each pixel looks it up where it had worked out three layers of noise, in
// every program that asks for the sun (1-2% of a frame at medium on an M1 Pro), for Direct3D to compile as well. The
// layers are 1, 2.3 and 5.1 times as fine, so 10, 23 and 51 of their cells make one tile exactly
import { hash12 } from './grasscells.js';

const CELL = 1 / 0.0045, LAYERS = [[10, 0, 0.62, 300, 90], [23, 7.1, 0.28, 0, 0], [51, 3.3, 0.1, 0, 0]];   // cells a tile, offset, share, and which cells of the noise: these are as cloudy as all of it is on average, however broken the cloud (the first ones came out a tenth darker)
export const CLOUD_TILE = 10 * CELL, CLOUD_MAP = 256;
export const CLOUD_LOW = 0.34, CLOUD_SPAN = 0.5;   // what of it is kept in the bytes: thinner than any threshold .. thicker than all
let made = null;
export const cloudBytes = () => made ||= cloudTexels();   // (kept: asked for once ahead, main.js meanwhile, and again after a lost context)
export function cloudTexels(S = CLOUD_MAP) {
  const sum = new Float32Array(S * S), out = new Uint8Array(S * S), at = new Int32Array(S), u = new Float32Array(S);
  for (const [n, off, share, ox, oy] of LAYERS) {
    const h = new Float32Array(n * n);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) h[j * n + i] = hash12(i + ox, j + oy);
    for (let i = 0; i < S; i++) { const q = (i + 0.5) / S * n + off, c = Math.floor(q), f = q - c; at[i] = c % n; u[i] = f * f * (3 - 2 * f); }
    for (let y = 0; y < S; y++) {
      const a = at[y] * n, b = (at[y] + 1) % n * n, v = u[y];
      for (let x = 0; x < S; x++) { const i = at[x], k = (i + 1) % n, t = u[x]; sum[y * S + x] += share * ((h[a + i] + (h[a + k] - h[a + i]) * t) * (1 - v) + (h[b + i] + (h[b + k] - h[b + i]) * t) * v); }
    }
  }
  for (let q = 0; q < out.length; q++) out[q] = Math.max(0, Math.min(255, Math.round((sum[q] - CLOUD_LOW) / CLOUD_SPAN * 255)));
  return out;
}
