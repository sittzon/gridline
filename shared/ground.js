// The height of the ground, inside a map's square and out past it: what the simulation walks on, the generator builds on and the page
// draws. Without imports, so the page's worker reads it too (public/js/roadtex-worker.js: what a worker imports may import nothing
// more, fieldkit/server/static.js); shared/map.js and shared/skirt.js hand it on.
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

export const SKIRT = {
  cell: 5,       // m between the skirt's height samples
  width: 150,    // m of land beyond the map's square on every side
  fade: 20,      // m over which the map's own edge detail fades into the skirt's coarser grid (the seam is exact)
  margin: 12,    // the hard limit stands this far inside the skirt's outer edge
  guard: 10,     // s outside the combat area before the server kills (on foot, any vehicle)
};

// the map's own ground at (x, z) clamped into its square (its triangles)
export function fineGround(heights, size, res) {
  const N = res + 1, CELL = size / res, HALF = size / 2;
  return (x, z) => {
    const gx = clamp((x + HALF) / CELL, 0, res - 1e-4), gz = clamp((z + HALF) / CELL, 0, res - 1e-4);
    const i = Math.floor(gx), j = Math.floor(gz), fx = gx - i, fz = gz - j;
    const h00 = heights[j * N + i], h10 = heights[j * N + i + 1], h01 = heights[(j + 1) * N + i], h11 = heights[(j + 1) * N + i + 1];
    if (fx + fz <= 1) return h00 + (h10 - h00) * fx + (h01 - h00) * fz;
    return h11 + (h01 - h11) * (1 - fx) + (h10 - h11) * (1 - fz);
  };
}

// The ground beyond the map's square: the skirt's grid, bilinear, with the map's own edge (fineAt clamped onto the
// square) faded in over SKIRT.fade so the two meet exactly at the edge. Only + and * (and comparisons): the same on
// every engine.
export function skirtGround(sk, half, fineAt) {
  const C = sk.cell, E = half + sk.width, n = sk.n, H = sk.heights, top = n - 1 - 1e-6, F = SKIRT.fade;
  const grid = (x, z) => {
    const gx = clamp((x + E) / C, 0, top), gz = clamp((z + E) / C, 0, top);
    const i = Math.floor(gx), j = Math.floor(gz), fx = gx - i, fz = gz - j, o = j * n + i;
    const a = H[o] + (H[o + 1] - H[o]) * fx, b = H[o + n] + (H[o + n + 1] - H[o + n]) * fx;
    return a + (b - a) * fz;
  };
  return (x, z) => {
    const cx = x < -half ? -half : x > half ? half : x, cz = z < -half ? -half : z > half ? half : z;
    const dx = x - cx, dz = z - cz, d = Math.max(dx < 0 ? -dx : dx, dz < 0 ? -dz : dz);
    const s = grid(x, z);
    if (d >= F) return s;
    const t = d / F, w = 1 - t * t * (3 - 2 * t);
    return s + (fineAt(cx, cz) - grid(cx, cz)) * w;
  };
}

// A map's queries over its data. Generation reads them while it builds, the live map afterwards: the same code.
// holes: where blasts broke frozen water ([x, z, r], map.iceHoles): the ice carries nothing there
export function groundOf(heights, MAP_SIZE, MAP_RES, iceY, holes = [], skirt = null) {
  const HALF = MAP_SIZE / 2, CELL = MAP_SIZE / MAP_RES, fineAt = fineGround(heights, MAP_SIZE, MAP_RES);
  // beyond the square: the skirt's ground, meeting the map's edge exactly (without one, the edge carried straight out)
  const outAt = skirt ? skirtGround(skirt, HALF, fineAt) : null;
  const heightAt = outAt ? (x, z) => (x >= -HALF && x <= HALF && z >= -HALF && z <= HALF ? fineAt(x, z) : outAt(x, z)) : fineAt;
  const inHole = (x, z) => {
    for (let i = 0; i < holes.length; i++) { const o = holes[i], dx = x - o[0], dz = z - o[1]; if (dx * dx + dz * dz < o[2] * o[2]) return true; }
    return false;
  };
  const solidAt = (x, z) => { const h = heightAt(x, z); return iceY !== null && h < iceY && !inHole(x, z) ? iceY : h; };
  const normalAt = (x, z, out = [0, 1, 0]) => {
    const e = CELL * 0.5;
    const dx = heightAt(x + e, z) - heightAt(x - e, z);
    const dz = heightAt(x, z + e) - heightAt(x, z - e);
    const l = Math.hypot(dx, 2 * e, dz);
    out[0] = -dx / l; out[1] = (2 * e) / l; out[2] = -dz / l;
    return out;
  };
  return { heightAt, solidAt, normalAt };
}

// The land past the skirt's edge (shared/skirt.js farGround): the edge straight in toward the middle, eased over 600 m to a level - the
// sea's floor on an archipelago (islands), else the land's own (mean: its mean height at that edge)
export function pastSkirt(map, x, z, mean, islands) {
  const half = map.half, W = map.skirt?.width ?? 0, E = half + W, d = Math.max(Math.abs(x), Math.abs(z)) - half;
  const k = E / (d + half), t = smoothstep(W, W + 600, d), edge = map.heightAt(x * k, z * k);
  // (a coast: the sea floor where the skirt's edge out that way is under water, the land's level where it's land)
  const level = islands ? -12 : map.coast ? -12 + (Math.max(1.5, mean * 0.8) + 12) * smoothstep(-1, 3, edge) : Math.max(1.5, mean * 0.8);
  return edge * (1 - t) + level * t;
}

// The ring's loops out past the skirt (buildSkirtRing in renderer.js): [distance past the square's edge, vertex
// spacing along the loop], from the skirt's own edge (W) out to the horizon
export const ringLoops = (W) => [[W, 10], [W + 40, 20], [W + 120, 40], [W + 300, 80], [W + 700, 160], [W + 1500, 400]];
