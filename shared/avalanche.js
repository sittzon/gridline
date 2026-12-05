// Avalanches on the alpine winter maps (AVALANCHE): every few minutes shells burst high on one of the steep snow slopes
// out past the skirt - one an HQ can see - and a powder avalanche breaks loose and pours down its fall line, a billowing
// white cloud racing down the mountainside and spreading out where the ground eases, the rumble rolling across the
// valley. Scenery only, out of anyone's reach: where each runs comes from the map (avalancheSites), when from the
// server's clock (avalancheAt), so every client sees the same. Nothing reaches the fight.

import { drawnGround } from './skirt.js';

// out: how far past where anyone can go (hardBound) its top may be at least, and its course never comes nearer than
// `keep`; reach: how far past the square's edge its top may be; step: the search's grid; run / drop: the least fall over
// `run` m at its top (~35 degrees); cloud / seen: the height over its course its cloud billows to, and the share of
// its course that must be in sight at that height from an HQ or a flag; facing: how square its fall must be turned
// toward the middle of the map (the cosine); pace: its course's step (m), flat: the ground falling less than this over a pace
// ends it, most: the longest course (m), least: the shortest worth one; apart: m between sites; sites: how many at most;
// every: s between avalanches (one site after another); shells: when each shell bursts (s into the slot) and spread: m
// round the top they land; release: s into the slot it breaks loose; accel: m/s^2 it gathers speed at, vmax: its most
// (m/s), slow: m/s^2 it loses speed at over its last `ease` m; settle: s its cloud hangs after it stops
export const AVALANCHE = { out: 40, keep: 30, reach: 420, step: 30, run: 50, drop: 32, pace: 10, flat: 0.45, most: 900, least: 170, apart: 350, sites: 3, cloud: 30, seen: 0.6, facing: 0.35,
  every: 330, shells: [0, 0.9, 1.6, 2.8], spread: 45, release: 4.5, accel: 4.5, vmax: 40, ease: 140, settle: 40 };

function hash(a, b, c) { const v = Math.sin(a * 12.9898 + b * 78.233 + c * 37.719) * 43758.5453; return v - Math.floor(v); }

// clear(x, z, r): whether a footprint of r there keeps off the other showpieces. -> [] (not alpine winter, or no slope
// fit), or up to `sites` sites, each { pts: [[x, y, z], ...] (its course from the top down, on the ground as drawn), cum
// (m along it to each point), L (its length), drop (m), mean (the edge's mean height: drawnGround's) }
export function avalancheSites(map, clear = () => true) {
  if (map.biome !== 'alpineWinter' || !map.skirt || !map.hqs) return [];
  const A = AVALANCHE, E = map.half + map.skirt.width, hb = map.hardBound ?? E;
  let mean = 0, n0 = 0;
  for (let u = -E; u < E; u += 10) for (const [x, z] of [[u, -E], [E, u], [-u, E], [-E, -u]]) { mean += map.heightAt(x, z); n0++; }
  mean /= n0;
  const g = (x, z) => drawnGround(map, x, z, mean);
  const eyes = [...map.hqs, ...(map.flags || [])].map((h) => [h.x, map.heightAt(h.x, h.z) + 2, h.z]);   // (from where the fighting is)
  // (the ground as it stands: the map's own inside the square - its valley walls hide what's behind them - drawn past it)
  const solid = (x, z) => Math.max(Math.abs(x), Math.abs(z)) < map.half ? map.heightAt(x, z) : g(x, z);
  const sight = (a, b) => { const n = Math.ceil(Math.hypot(b[0] - a[0], b[2] - a[2]) / 8); for (let i = 1; i < n; i++) { const t = i / n; if (solid(a[0] + (b[0] - a[0]) * t, a[2] + (b[2] - a[2]) * t) > a[1] + (b[1] - a[1]) * t + 1) return false; } return true; };
  const course = (x, z) => {   // down the steepest way from (x, z), a pace at a time, till the ground eases
    const pts = [[x, g(x, z), z]];
    let y = pts[0][1];
    for (let s = 0; s < A.most; s += A.pace) {
      let lo = Infinity, nx = x, nz = z;
      for (let a = 0; a < 24; a++) { const px = x + Math.cos(a / 24 * Math.PI * 2) * A.pace, pz = z + Math.sin(a / 24 * Math.PI * 2) * A.pace, h = g(px, pz); if (h < lo) { lo = h; nx = px; nz = pz; } }
      if (y - lo < A.flat || Math.max(Math.abs(nx), Math.abs(nz)) < hb + A.keep) break;
      x = nx; z = nz; y = lo;
      pts.push([x, y, z]);
    }
    return pts;
  };
  const lim = E + A.reach, cands = [];
  for (let x = -lim; x <= lim; x += A.step) for (let z = -lim; z <= lim; z += A.step) {
    if (Math.max(Math.abs(x), Math.abs(z)) < hb + A.out || !clear(x, z, 40)) continue;
    const h = g(x, z);
    let bd = 0;
    for (let a = 0; a < 12; a++) { const d = h - g(x + Math.cos(a / 12 * Math.PI * 2) * A.run, z + Math.sin(a / 12 * Math.PI * 2) * A.run); if (d > bd) bd = d; }
    if (bd < A.drop) continue;
    cands.push({ x, z, bd });
  }
  cands.sort((p, q) => q.bd - p.bd || p.x - q.x || p.z - q.z);
  const out = [];
  for (const c of cands) {
    if (out.length >= A.sites) break;
    if (out.some((S) => Math.hypot(S.pts[0][0] - c.x, S.pts[0][2] - c.z) < A.apart)) continue;
    let pts = course(c.x, c.z);
    const cut = pts.findIndex((p) => !clear(p[0], p[2], 25));   // (stopping short of anything else out there: a viaduct, a dam's lake)
    if (cut >= 0) pts = pts.slice(0, cut);
    if (pts.length < 2) continue;
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1], pts[i][2] - pts[i - 1][2]));
    const L = cum[cum.length - 1];
    if (L < A.least) continue;
    // pouring toward the battlefield (its face turned to it: seen square on, not over a ridge behind it)
    const fx = pts[pts.length - 1][0] - pts[0][0], fz = pts[pts.length - 1][2] - pts[0][2], fl = Math.hypot(fx, fz) || 1, cl = Math.hypot(pts[0][0], pts[0][2]) || 1;
    if (-(fx * pts[0][0] + fz * pts[0][2]) / (fl * cl) < A.facing) continue;
    // seen from the fight: most of its course, at the height its cloud billows to, in sight from an HQ or a flag
    let seen = 0, tried = 0;
    for (let i = 0; i < pts.length; i += 3) { tried++; const p = pts[i]; if (eyes.some((e) => sight(e, [p[0], p[1] + A.cloud, p[2]]))) seen++; }
    if (seen < tried * A.seen) continue;
    out.push({ pts, cum, L, drop: pts[0][1] - pts[pts.length - 1][1], mean });
  }
  return out;
}

// when slot n begins (s on the server's clock), and which site it runs down
export function avalancheStart(n) { return n * AVALANCHE.every; }
export function siteOf(sites, n, seed = 0) { return sites.length ? sites[(n + Math.floor(hash(seed, 3, 7) * sites.length)) % sites.length] : null; }

// the point `s` m down a site's course -> out [x, y, z, dx, dz (its way down, level)]
export function along(S, s, out = [0, 0, 0, 0, 0]) {
  const P = S.pts, C = S.cum;
  let i = 1;
  while (i < P.length - 1 && C[i] < s) i++;
  const a = P[i - 1], b = P[i], k = Math.max(0, Math.min(1, (s - C[i - 1]) / ((C[i] - C[i - 1]) || 1)));
  out[0] = a[0] + (b[0] - a[0]) * k; out[1] = a[1] + (b[1] - a[1]) * k; out[2] = a[2] + (b[2] - a[2]) * k;
  const l = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1;
  out[3] = (b[0] - a[0]) / l; out[4] = (b[2] - a[2]) / l;
  return out;
}

// the avalanche on site S `tau` s into its slot -> o: { stage ('shells', 'flow', 'settle', or null: quiet), s (m its
// front is down the course), v (its speed, m/s), T (s from release to its stop) }
export function avalancheAt(S, tau, o = {}) {
  const A = AVALANCHE, T = runTime(S);
  o.T = T; o.s = 0; o.v = 0; o.stage = null;
  if (tau < 0) return o;
  if (tau < A.release) { o.stage = 'shells'; return o; }
  const r = tau - A.release;
  if (r > T + A.settle) return o;
  const [s, v] = frontAt(S, Math.min(r, T));
  o.s = s; o.v = r < T ? v : 0; o.stage = r < T ? 'flow' : 'settle';
  return o;
}

// its front's phases on a course: gathering speed over sA m (to vmax, or less on a short course), running on at that
// to sE, slowing to a stop at its foot
function phases(S) {
  const A = AVALANCHE, L = S.L, s1 = A.vmax * A.vmax / (2 * A.accel);
  const sA = Math.min(s1, Math.max(L * 0.45, L - A.ease)), sE = Math.max(sA, L - A.ease), vp = Math.sqrt(2 * A.accel * sA);
  const ta = vp / A.accel, tc = (sE - sA) / vp, dec = vp * vp / (2 * Math.max(1, L - sE));
  return { sA, sE, vp, ta, tc, dec, T: ta + tc + vp / dec };
}
// its front `r` s after release -> [m down the course, m/s]
function frontAt(S, r) {
  const A = AVALANCHE, P = phases(S);
  if (r < P.ta) return [0.5 * A.accel * r * r, A.accel * r];
  if (r < P.ta + P.tc) return [P.sA + (r - P.ta) * P.vp, P.vp];
  const u = Math.min(r - P.ta - P.tc, P.vp / P.dec);
  return [Math.min(S.L, P.sE + P.vp * u - 0.5 * P.dec * u * u), Math.max(0, P.vp - P.dec * u)];
}
function runTime(S) { return phases(S).T; }

// where shell k of slot n bursts -> [x, y, z] (round the top, on the ground as drawn)
export function shellAt(map, S, n, k, out = [0, 0, 0]) {
  const A = AVALANCHE, a = hash(n, k, 1) * Math.PI * 2, r = hash(n, k, 2) * A.spread;
  out[0] = S.pts[0][0] + Math.cos(a) * r; out[2] = S.pts[0][2] + Math.sin(a) * r;
  out[1] = drawnGround(map, out[0], out[2], S.mean);
  return out;
}
