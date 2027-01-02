// The garden walls of a generated map: round the back of its houses, and along the roads out in the country. Chosen last of all, over
// everything that stands, so nothing else moves for them, and a stretch with something in its way is left out (a wall with gaps in it is
// how they are). What each is: shared/walls.js. The level editor has them as pieces, by rules no stricter than these.
import { mulberry32 } from '../../fieldkit/core/math.js';
import { ROAD_HALF } from '../map.js';
import { GARDEN, wallFault } from '../walls.js';
import { inTrench } from '../trenches.js';
import { extraVehicleSpawns } from '../vehicle-spots.js';
import { turnTo } from './digin.js';

export const YARDS = { most: { 400: 34, 600: 56 }, of: 0.62, deep: [4.5, 8], country: { 400: 10, 600: 18 }, tree: 0.9 };
const step = (v) => Math.round(Math.round(v / 0.05) * 0.05 * 100) / 100;

// D: the map's data; m: the same made live. Sets D.walls
export function wallYards(D, m) {
  const R = mulberry32(((D.seed >>> 0) ^ 0x51a7e1b3) >>> 0), S = D.size >= 600 ? 600 : 400, P = D.playBound - 6, g = m.heightAt, tmp = [], out = [];
  const parked = [...D.vehicleSpawns, ...extraVehicleSpawns(m)], thin = D.props.filter((p) => p.t === 'wire' || p.t === 'fence' || p.t === 'sign');
  const world = (b, x, z) => { const f = b.fr === undefined ? null : D.frames[b.fr]; return f ? [f.ox + f.c * x - f.s * z, f.oz + f.s * x + f.c * z] : [x, z]; };
  const doors = D.buildings.flatMap((b) => (b.doorSpans || []).map(([w, a, z]) => world(b, ...(w === 0 ? [(a + z) / 2, b.z0 - 0.8] : w === 1 ? [(a + z) / 2, b.z1 + 0.8] : w === 2 ? [b.x0 - 0.8, (a + z) / 2] : [b.x1 + 0.8, (a + z) / 2]))));
  const fields = D.plots || [], onField = (x, z) => fields.some((p) => { const dx = x - p.x, dz = z - p.z; return Math.abs(dx * p.ux + dz * p.uz) < p.hx + 1.6 && Math.abs(dz * p.ux - dx * p.uz) < p.hz + 1.6; });
  const clear = (x, z, road, near) => {
    const y = g(x, z);
    if (Math.abs(x) > P || Math.abs(z) > P || y < 0.9 || m.roadDist(x, z) < ROAD_HALF + road || m.pavedDist(x, z) < 1 || onField(x, z)) return false;
    if (D.flags.some((f) => Math.hypot(f.x - x, f.z - z) < 11) || D.hqs.some((h) => Math.hypot(h.x - x, h.z - z) < 30)) return false;
    if (parked.some((v) => Math.hypot(v.x - x, v.z - z) < 8) || thin.some((p) => Math.hypot(p.x - x, p.z - z) < 2.6) || doors.some(([a, b]) => Math.hypot(a - x, b - z) < 1.9)) return false;
    if (m.shellHoles.some((h) => Math.hypot(h.x - x, h.z - z) < h.r + 0.6) || m.trenches.some((t) => Math.hypot(t.x - x, t.z - z) < t.r + 2 && t.near(...inTrench(t, x, z)) < 1.2)) return false;
    tmp.length = 0; for (const b of m.queryBoxes(x - near, y - 3, z - near, x + near, y + 3, z + near, tmp)) if (m.alive[b.id]) return false;
    return !D.trees.some((t) => Math.abs(t.x - x) < YARDS.tree && Math.abs(t.z - z) < YARDS.tree) && !out.some((w) => { const dx = x - w.x, dz = z - w.z, u = w.c * dx + w.s * dz; return Math.abs(w.c * dz - w.s * dx) < 1.4 && Math.abs(u) < w.len / 2 + 0.2; });
  };
  // a wall from one point to another, in as long stretches as there's room for; how many metres of it
  const run = (a, b, road, ids) => {
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.round(L / 0.5), [c, s] = turnTo(((Math.round(Math.atan2(b[0] - a[0], b[1] - a[1]) * 180 / Math.PI) + 270) % 360 + 360) % 360), ux = (b[0] - a[0]) / L, uz = (b[1] - a[1]) / L; let from = -1, got = 0;
    for (let i = 0; i <= n + 1; i++) {
      const ok = i <= n && clear(a[0] + ux * i * 0.5, a[1] + uz * i * 0.5, road, 0.42);
      if (ok && from < 0) from = i;
      if (ok || from < 0) continue;
      const len = (i - 1 - from) * 0.5, mid = (i - 1 + from) * 0.25; from = -1;
      if (len < GARDEN.len[0] || len > GARDEN.len[1]) continue;
      const w = { x: step(a[0] + ux * mid), z: step(a[1] + uz * mid), c, s, len, seed: Math.floor(R() * 99999) };
      if (!wallFault(w, g)) { ids.push(w); got += len; }
    }
    return got;
  };
  // ---- the yards: three sides of one behind a house, a gateway in the far one ----
  const homes = D.buildings.filter((b) => !b.look?.annex && !b.barn && !b.station && b.row === undefined && b.sort === undefined && b.doorSpans?.length);
  for (const b of homes) {
    if (out.length >= YARDS.most[S] || R() > YARDS.of) continue;
    const front = b.doorSpans[0][0], back = front ^ 1, d = YARDS.deep[0] + R() * (YARDS.deep[1] - YARDS.deep[0]), side = (R() - 0.5) * 3, gate = 0.25 + 0.5 * R(), e = 0.55, was = [];
    const at = (u, o) => world(b, ...(back === 0 ? [u, b.z0 - o] : back === 1 ? [u, b.z1 + o] : back === 2 ? [b.x0 - o, u] : [b.x1 + o, u])), lo = (back < 2 ? b.x0 : b.z0) + 0.3, hi = (back < 2 ? b.x1 : b.z1) - 0.3 + Math.max(0, side), g0 = lo + (hi - lo) * gate;
    const got = run(at(lo, e), at(lo, d), 1.2, was) + run(at(hi, hi > (back < 2 ? b.x1 : b.z1) ? 1.5 : e), at(hi, d), 1.2, was) + run(at(lo + 0.5, d), at(g0 - 0.9, d), 1.2, was) + run(at(g0 + 0.9, d), at(hi - 0.5, d), 1.2, was);
    if (got > 7) out.push(...was);
  }
  // ---- along the roads, out of the towns: on one side, a stretch at a time ----
  const roads = D.roads.filter((r) => !r.path && !r.infantry && r.pts.length > 8); let left = YARDS.country[S];
  for (let k = 0; k < 400 && left > 0 && roads.length && D.biome !== 'desert'; k++) {
    const r = roads[Math.floor(R() * roads.length)], i = 2 + Math.floor(R() * (r.pts.length - 5)), sd = R() < 0.5 ? -1 : 1, [ax, az] = r.pts[i], far = 7 + R() * 13; let j = i; while (j < r.pts.length - 2 && Math.hypot(r.pts[j][0] - ax, r.pts[j][1] - az) < far) j++;
    const [bx, bz] = r.pts[j], L = Math.hypot(bx - ax, bz - az); if (L < 6 || L > GARDEN.len[1]) continue;
    const o = (ROAD_HALF + 1.7) * sd, nx = -(bz - az) / L * o, nz = (bx - ax) / L * o, was = [];
    if (D.buildings.some((b) => { const [x, z] = world(b, (b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2); return Math.hypot(x - ax, z - az) < 16; })) continue;
    if (run([ax + nx, az + nz], [bx + nx, bz + nz], 1.1, was) >= 5) { out.push(...was); left--; }
  }
  // what grows where they run goes
  const on = (x, z, r) => out.some((w) => { const dx = x - w.x, dz = z - w.z; return Math.abs(w.c * dz - w.s * dx) < r && Math.abs(w.c * dx + w.s * dz) < w.len / 2 + r; });
  D.bushes = D.bushes.filter((b) => !on(b.x, b.z, 0.7)); const grown = (p) => p.boxId < 0 && p.support < 0 && (p.t === 'fern' || p.t === 'stump') && on(p.x, p.z, 0.6);
  if (D.props.some(grown)) D.props = D.props.filter((p) => !grown(p));
  if (out.length) D.walls = out.slice(0, GARDEN.most);
  return D;
}
