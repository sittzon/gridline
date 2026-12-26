// The ground brushes, over a map's height grid: what the editor's process compiles into a map (model.js, through
// roads.js) and what the page draws at once while a brush is held, before the server's map comes back (client.js).
// The page's copy is only a preview: the map that's played is always the one the server compiled.
import { smoothstep, fbm } from '../../fieldkit/core/math.js';

// noise: roughens by fractal noise fixed to the map (the same place always gets the same bumps); erode: steep ground
// slumps toward its foot until it lies at TALUS; ramp: two points, the ground between laid at an even grade from the
// height at one (`ends`) to the other's
export const BRUSHES = ['raise', 'lower', 'smooth', 'flatten', 'restore', 'noise', 'erode', 'ramp'];
const TALUS = 0.7;   // erode: the steepest a slope is left (rise over run: 35 degrees)

// a map's ground (or H, another height grid of its size): its height at a place, as the game's heightAt has it (each cell
// two triangles), and its vertices round a point (each) or in a rectangle [x0, z0, x1, z1] and a cell round it (verts)
export function ground(D, H = D.heights) {
  const N = D.res + 1, C = D.cell, half = D.half, cl = (v) => Math.max(0, Math.min(D.res, v));
  return {
    N, C, half,
    at(x, z) {
      const gx = Math.max(0, Math.min(D.res - 1e-4, (x + half) / C)), gz = Math.max(0, Math.min(D.res - 1e-4, (z + half) / C));
      const i = Math.floor(gx), j = Math.floor(gz), fx = gx - i, fz = gz - j;
      const a = H[j * N + i], b = H[j * N + i + 1], c = H[(j + 1) * N + i], d = H[(j + 1) * N + i + 1];
      return fx + fz <= 1 ? a + (b - a) * fx + (c - a) * fz : d + (c - d) * (1 - fx) + (b - d) * (1 - fz);
    },
    each(x, z, R, fn) {
      const i0 = Math.max(0, Math.floor((x - R + half) / C)), i1 = Math.min(D.res, Math.ceil((x + R + half) / C));
      const j0 = Math.max(0, Math.floor((z - R + half) / C)), j1 = Math.min(D.res, Math.ceil((z + R + half) / C));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) fn(j * N + i, -half + i * C, -half + j * C, i, j);
    },
    verts(r, fn) {
      for (let j = cl(Math.floor((r[1] + half) / C)); j <= cl(Math.ceil((r[3] + half) / C)); j++)
        for (let i = cl(Math.floor((r[0] + half) / C)); i <= cl(Math.ceil((r[2] + half) / C)); i++) fn(j * N + i, -half + i * C, -half + j * C, i, j);
    },
  };
}

// vertices that hold: under what stands (but scatter, which follows). Roads don't hold theirs: the road is painted on
// the ground, so a brush over it reshapes the road with it (a bridge is boxes, so its deck and piers still hold).
export function pins(D, standing) {
  const g = ground(D), out = new Uint8Array(D.heights.length);
  for (const b of standing) g.each((b.min[0] + b.max[0]) / 2, (b.min[2] + b.max[2]) / 2, Math.max(b.max[0] - b.min[0], b.max[2] - b.min[2]) / 2 + g.C, (k, x, z) => {
    if (x >= b.min[0] - g.C && x <= b.max[0] + g.C && z >= b.min[2] - g.C && z <= b.max[2] + g.C) out[k] = 1;
  });
  return out;
}

// one brush stroke: { tool, pts: [[x, z]...], r, amount, level? }. base: the base's ground, for restore. flatten
// levels to `level` when the stroke names one (a held brush: the height where it went down), else to the ground under
// its first point. Only the grid round the stroke is visited. Returns the grid rectangle it touched [i0, j0, i1, j1]
// (or null).
export function stroke(D, s, base, pinned) { return strokeOn(D, s, s.pts, new Map(), base, pinned); }

// a stroke laid a few points at a time (the page, while a brush is held): `seen` keeps each vertex's weight so far, and
// new points add only what lifts it past that, so the points one by one leave the ground as stroke() leaves it for
// them all at once (to rounding, and smoothing's neighbours, read as they are by then).
export function strokeOn(D, s, pts, seen, base, pinned) {
  const g = ground(D), H = D.heights, N = g.N, w = new Map();
  let i0 = Infinity, j0 = Infinity, i1 = -1, j1 = -1;
  const weigh = (k, v, i, j) => {
    if (!(v > 0) || v <= (w.get(k) ?? seen.get(k) ?? 0)) return;
    w.set(k, v);
    if (i < i0) i0 = i; if (i > i1) i1 = i; if (j < j0) j0 = j; if (j > j1) j1 = j;
  };
  let ramp = null;
  if (s.tool === 'ramp') {   // along the line A-B, falling off to the sides and past its ends
    const [[ax, az], [bx, bz]] = s.pts, dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1;
    ramp = { ax, az, dx, dz, L2, ha: s.ends[0], hb: s.ends[1] };
    g.each((ax + bx) / 2, (az + bz) / 2, Math.sqrt(L2) / 2 + s.r, (k, x, z, i, j) => {
      if (pinned?.[k]) return;
      const t = ((x - ax) * dx + (z - az) * dz) / L2, tc = Math.max(0, Math.min(1, t)), ex = x - ax - dx * tc, ez = z - az - dz * tc;
      weigh(k, Math.fround(smoothstep(s.r, s.r * 0.35, Math.sqrt(ex * ex + ez * ez))), i, j);
    });
  } else for (const [px, pz] of pts) g.each(px, pz, s.r, (k, x, z, i, j) => {
    if (pinned?.[k]) return;
    weigh(k, Math.fround(smoothstep(s.r, s.r * 0.35, Math.hypot(x - px, z - pz))), i, j);   // (float32: as the weights always were, so saved projects compile as they did)
  });
  if (!w.size) return null;
  const target = s.tool === 'flatten' ? (Number.isFinite(s.level) ? s.level : g.at(s.pts[0][0], s.pts[0][1])) : 0;
  const before = s.tool === 'smooth' || s.tool === 'erode' ? new Map() : null;
  if (before) for (const k of w.keys()) {
    const i = k % N, j = (k - i) / N;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const a = i + di, b = j + dj; if (a >= 0 && b >= 0 && a < N && b < N && !before.has(b * N + a)) before.set(b * N + a, H[b * N + a]); }
  }
  for (const [k, v] of [...w].sort((a, b) => a[0] - b[0])) {   // (in grid order, as a pass over the whole grid would)
    const was = seen.get(k) ?? 0, add = was ? v - was : v, part = was ? (v - was) / (1 - was) : v;   // (towards a target: what's left of the way)
    seen.set(k, v);
    if (s.tool === 'raise') H[k] += s.amount * add;
    else if (s.tool === 'lower') H[k] -= s.amount * add;
    else if (s.tool === 'flatten') H[k] += (target - H[k]) * part;
    else if (s.tool === 'restore') H[k] += (base[k] - H[k]) * part;
    else if (s.tool === 'smooth') {
      const i = k % N, j = (k - i) / N;
      let sum = 0, n = 0;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const a = i + di, b = j + dj; if (a >= 0 && b >= 0 && a < N && b < N) { sum += before.get(b * N + a); n++; } }
      H[k] += (sum / n - H[k]) * part * Math.min(1, s.amount / 4);
    } else if (s.tool === 'noise') {   // bumps of ~12 m and finer, about +-amount at full weight
      const x = -g.half + (k % N) * g.C, z = -g.half + Math.floor(k / N) * g.C;
      H[k] += (fbm(x / 12, z / 12, 9157, 4) - 0.5) * 2 * s.amount * add;
    } else if (s.tool === 'erode') {   // what stands above TALUS over its lowest neighbour slumps part of the way down
      const i = k % N, j = (k - i) / N, h = before.get(k);
      let low = h;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        const a = i + di, b = j + dj;
        if ((di || dj) && a >= 0 && b >= 0 && a < N && b < N) { const q = before.get(b * N + a) + TALUS * g.C * (di && dj ? Math.SQRT2 : 1); if (q < low) low = q; }
      }
      H[k] += (low - h) * part * Math.min(1, s.amount / 8);
    } else if (s.tool === 'ramp') {
      const x = -g.half + (k % N) * g.C, z = -g.half + Math.floor(k / N) * g.C, R = ramp;
      const t = Math.max(0, Math.min(1, ((x - R.ax) * R.dx + (z - R.az) * R.dz) / R.L2));
      H[k] += (R.ha + (R.hb - R.ha) * t - H[k]) * part;
    }
    H[k] = Math.max(-40, Math.min(300, H[k]));
  }
  return [i0, j0, i1, j1];
}
