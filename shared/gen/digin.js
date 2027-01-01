// The trenches, shell holes and outcrops of a generated map: chosen last of all, over the finished land and everything standing on it, so nothing
// else moves for them - each only where there's room as it is (no wall or fence in the way; a few trees may be felled for a trench), and
// nothing left out for one that finds none. The level editor must take every one as it is (tools/editor/pieces.js placeEarth, whose rules these are or stricter), or the map can't be opened in it. A trench covers a flag from the enemy's side, as many a half; some have a connecting trench back from them or
// a second one joined on. What each is, and how the map keeps it: shared/trenches.js, shared/outcrops.js. The server's alone, as generation is.
import { mulberry32 } from '../../fieldkit/core/math.js';
import { KIND, ROAD_HALF } from '../map.js';
import { MOST, holeDeep, inTrench, layTrenches, meet, mouthsOf, tooNear, trenchFault, trenchOn } from '../trenches.js';
import { SIZES, blocksOn } from '../outcrops.js';
import { extraVehicleSpawns } from '../vehicle-spots.js';

export const DIG = {
  trenches: { 400: 2, 600: 3 },    // a half
  flag: [24, 74], hq: 48, trees: 14,          // m from the flag it covers; from an HQ at least; the most trees felled for one
  link: 0.45, second: 0.35,        // how often one has a connecting trench, or another joined on
  holes: { 400: 16, 600: 28 }, rocks: { 400: 5, 600: 9 },
};
// (tools/editor/shore.js turnTo: whole degrees, so the level editor has them as they are)
export const turnTo = (d) => { const deg = ((d % 360) + 360) % 360, a = deg * Math.PI / 180, y = Math.atan2(Math.sin(a), Math.cos(a)), to0 = (v) => (Math.abs(v) < 1e-12 ? 0 : v); return [to0(-Math.cos(y)), to0(Math.sin(y))]; };
// (and its 5 cm, model.js piecePose: a project read back has each where it was)
const step = (v) => Math.round(Math.round(v / 0.05) * 0.05 * 100) / 100;
const facing = (dx, dz) => ((Math.round(Math.atan2(-dx, -dz) * 180 / Math.PI) % 360) + 360) % 360;   // (the degrees whose front, +v, lies along dx, dz)

// D: the map's data; m: the same made live. Sets D.earthworks and D.outcrops, and takes the bushes and ferns off the trenches' earth
export function digIn(D, m) {
  const R = mulberry32(((D.seed >>> 0) ^ 0x7e0c4d1b) >>> 0), S = D.size >= 600 ? 600 : 400, P = D.playBound - 8, g = m.heightAt, tmp = [];
  const parked = [...D.vehicleSpawns, ...extraVehicleSpawns(m)], wires = D.props.filter((p) => p.t === 'wire' || p.t === 'fence' || p.t === 'sign'), hq = (x, z) => Math.min(...D.hqs.map((h) => Math.hypot(h.x - x, h.z - z)));
  const field = (x, z, r) => (D.plots || []).some((p) => { const dx = x - p.x, dz = z - p.z; return Math.abs(dx * p.ux + dz * p.uz) < p.hx + r && Math.abs(dz * p.ux - dx * p.uz) < p.hz + r; });
  const treeOf = new Map(D.trees.map((t) => [t.boxId, t])), fell = new Set();
  // (cut: the trees in the way go in there, and don't count)
  const boxed = (x, z, r, cut) => { tmp.length = 0; for (const b of m.queryBoxes(x - r, g(x, z) - 14, z - r, x + r, g(x, z) + 14, z + r, tmp)) { if (cut && treeOf.has(b.id)) cut.add(b.id); else if (!fell.has(b.id)) return true; } return false; };
  // whether anything stands, runs or grows within r m of (x, z), on dry ground inside the battlefield
  const free = (x, z, r, road, high = 1.9, cut = null) => Math.abs(x) < P && Math.abs(z) < P && g(x, z) > high && m.roadDist(x, z) > ROAD_HALF + road && !boxed(x, z, r, cut);
  // (nor a wall where the ground's let down for a trench: a node of its grid off)
  const walled = (x, z) => m.queryBoxes(x - 3.7, g(x, z) - 2.5, z - 3.7, x + 3.7, g(x, z) + 6, z + 3.7, tmp).some((b) => b.building >= 0 || b.surface === 'castle' || b.surface === 'bunker');
  const away = (x, z, r) => parked.every((v) => Math.hypot(v.x - x, v.z - z) > r + 7) && wires.every((w) => Math.hypot(w.x - x, w.z - z) > r) && !field(x, z, r);
  const works = { trenches: [], holes: [] }, rocks = [];

  // ---- trenches ----
  const cellsOf = (t) => t.plan.flatMap((r) => { const out = []; for (let v = r[1]; ; v += 0.8) { for (let u = r[0]; ; u += 0.8) { out.push([t.X(Math.min(u, r[2]), Math.min(v, r[3])), t.Z(Math.min(u, r[2]), Math.min(v, r[3]))]); if (u >= r[2]) break; } if (v >= r[3]) break; } return out; });
  // a trench there with those there are: laid all together, or null
  const lay = (q) => {
    const o = { ...q, x: step(q.x), z: step(q.z) };
    if (works.trenches.length >= MOST.trenches - 2) return null;
    const T = layTrenches([...works.trenches, o], g), t = T.at(-1), cells = cellsOf(t), reach = o.bays ? Math.max(11, 4 * o.bays + 5) : o.len / 2 + 2.5, cut = new Set();
    if (!cells.every(([x, z]) => free(x, z, 2.2, 3.8, 1.9, cut)) || cut.size > DIG.trees || cells.some(([x, z]) => walled(x, z)) || !away(o.x, o.z, reach) || cells.some(([x, z]) => hq(x, z) < DIG.hq || D.flags.some((f) => Math.hypot(f.x - x, f.z - z) < 15))) return null;
    if (T.some((q) => trenchFault(q)) || T.some((q) => q !== t && Math.hypot(q.x - t.x, q.z - t.z) < 60 && (tooNear(t, q) || tooNear(q, t)))) return null;
    t.cut = cut; return t;
  };
  const enemy = (x, z) => { const [a, b] = D.hqs; return Math.hypot(a.x - x, a.z - z) < Math.hypot(b.x - x, b.z - z) ? b : a; };
  const half = (f) => (Math.hypot(D.hqs[0].x - f.x, D.hqs[0].z - f.z) < Math.hypot(D.hqs[1].x - f.x, D.hqs[1].z - f.z) ? 0 : 1);
  const fronts = [0, 1].map((team) => {
    // the places for one: in front of each of its half's flags, the most level and open first
    const spots = [];
    for (const f of D.flags) if (half(f) === team) for (let k = 0; k < 700; k++) {
      const e = D.hqs[1 - team], to = Math.atan2(e.z - f.z, e.x - f.x), a = to + (R() - 0.5) * 2.2, d = DIG.flag[0] + R() * (DIG.flag[1] - DIG.flag[0]), x = f.x + Math.cos(a) * d, z = f.z + Math.sin(a) * d;
      if (Math.hypot(e.x - x, e.z - z) < Math.hypot(D.hqs[team].x - x, D.hqs[team].z - z) - 30) continue;   // (in its own half, or about the middle)
      if (!free(x, z, 3, 6, 1.9, new Set()) || hq(x, z) < DIG.hq + 6) continue;
      let lo = 1e9, hi = -1e9; for (const [p, q] of [[0, 0], [9, 0], [-9, 0], [0, 9], [0, -9]]) { const y = g(x + p, z + q); lo = Math.min(lo, y); hi = Math.max(hi, y); }
      if (hi - lo < 4.5) spots.push({ x, z, f, a: facing(e.x - x, e.z - z), rank: hi - lo + R() * 1.5 + Math.abs(a - to) });
    }
    return spots.sort((p, q) => p.rank - q.rank);
  });
  const most = DIG.trenches[S], put = [0, 0], also = [0, 0], flags = new Set();
  const dig = (team, onlyNew) => {
    for (const p of fronts[team]) {
      if (onlyNew && flags.has(p.f)) continue;
      if (works.trenches.some((t) => Math.hypot(t.x - p.x, t.z - p.z) < 42)) continue;
      for (let k = 0; k < 4; k++) {
        const [c, s] = turnTo(p.a + Math.round((R() - 0.5) * 50)), t = lay({ x: p.x, z: p.z, c, s, bays: 2 + (R() < 0.55) + (k === 0 && R() < 0.2) });
        if (!t) continue;
        works.trenches.push(keep(t)); flags.add(p.f); put[team]++; more(t, team); return true;
      }
    }
    return false;
  };
  const keep = (t) => { for (const id of t.cut) fell.add(id); return kept(t); };
  const kept = (t) => (t.bays ? { x: t.x, z: t.z, c: t.c, s: t.s, bays: t.bays } : { x: t.x, z: t.z, c: t.c, s: t.s, bays: 0, len: t.len });
  // a way back from it, or on from one end of it a second one
  const more = (t, team) => {
    const ends = mouthsOf(t), back = ends.find(([, , r]) => r[5]), sides = ends.filter(([, , r]) => !r[5]), u = R(), base = Math.atan2(t.s, t.c);
    const on = (o) => { const at = meet(o, [t], 2.5), q = at && lay({ ...o, x: at[0], z: at[1] }); if (q && q.joints.length) { works.trenches.push(keep(q)); return true; } return false; };
    if (u < DIG.link && back) for (let k = 0; k < 6; k++) {
      // (straight on out from the back, give or take: its own u axis along that way)
      const deg = Math.round((base + Math.PI / 2 + (R() - 0.5) * 1.2) * 180 / Math.PI), len = 8 + Math.floor(R() * 14) * 0.8, [c, s] = turnTo(((-deg % 360) + 540) % 360), h = len / 2, side = c * t.s - s * t.c >= 0 ? 1 : -1;
      if (on({ x: t.X(back[0], back[1]) + side * c * h, z: t.Z(back[0], back[1]) + side * s * h, c, s, bays: 0, len: Math.round(len * 10) / 10 })) return;
    } else if (u < DIG.link + DIG.second && also[team] <= also[1 - team]) for (let k = 0; k < 8; k++) {
      const [mu, mv, r] = sides[k % sides.length], d = facing(-t.s, t.c) + Math.round((R() - 0.5) * 70), [c, s] = turnTo(d), bays = 1 + (R() < 0.6), o = { x: 0, z: 0, c, s, bays }, me = trenchOn(o, () => 0), end = mouthsOf(me).find(([, , q]) => !q[5] && q[6] === -r[6]);
      if (on({ ...o, x: t.X(mu, mv) - me.X(end[0], end[1]), z: t.Z(mu, mv) - me.Z(end[0], end[1]) })) { also[team]++; return; }
    }
  };
  // (turn about, so neither half has more than one more than the other)
  for (let k = 0; k < most; k++) {
    const was = works.trenches.length, a = dig(0, k < 2) || dig(0, false), b = dig(1, k < 2) || dig(1, false);
    if (a !== b) works.trenches.length = was;   // (one half alone found room for one: neither has it)
    if (!a || !b) break;
  }

  // ---- shell holes: before the trenches, and about the middle where the two sides meet ----
  const lines = layTrenches(works.trenches, g), nearLine = (x, z) => Math.min(99, ...lines.map((t) => (Math.hypot(t.x - x, t.z - z) < 45 ? t.own(...inTrench(t, x, z)) : 99)));
  const hole = (x, z) => {
    const r = Math.round((MOST.r[0] + R() * R() * (MOST.r[1] - MOST.r[0])) * 10) / 10;
    if (works.holes.length >= DIG.holes[S] || g(x, z) - holeDeep(r) < 0.35 || nearLine(x, z) < r + 2.6 || hq(x, z) < 40 || D.flags.some((f) => Math.hypot(f.x - x, f.z - z) < 14)) return;
    if (works.holes.some((q) => Math.hypot(q.x - x, q.z - z) < (q.r + r) * 1.25) || !free(x, z, r * 1.4 + 1.6, r * 1.4) || !away(x, z, r * 1.4 + 1)) return;
    const y = g(x, z); if ([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => Math.abs(g(x + a * r, z + b * r) - y) > 0.3 * r)) return;   // (on a slope the water would run out of it)
    works.holes.push({ x: Math.round(x * 10) / 10, z: Math.round(z * 10) / 10, r });
  };
  for (const t of lines) if (t.bays) for (let k = 0, n = works.holes.length; k < 24 && works.holes.length < n + 3; k++) { const u = (R() - 0.5) * (t.bays * 8 + 14), v = R() < 0.8 ? 7 + R() * 20 : -12 - R() * 10; hole(t.X(u, v), t.Z(u, v)); }
  { const [a, b] = D.hqs, dx = b.x - a.x, dz = b.z - a.z, L = Math.hypot(dx, dz); for (let k = 0; k < 160; k++) { const t = 0.32 + R() * 0.36, v = (R() - 0.5) * S * 0.7; hole(a.x + dx * t - dz / L * v, a.z + dz * t + dx / L * v); } }

  // ---- outcrops: on open hillsides, their faces downhill ----
  const pocked = (x, z) => works.holes.some((h) => Math.hypot(h.x - x, h.z - z) < h.r * 1.4 + 1.2);
  const slopes = [];
  for (let k = 0; k < 900; k++) {
    const x = (R() * 2 - 1) * (P - 10), z = (R() * 2 - 1) * (P - 10), n = m.normalAt(x, z), k1 = Math.hypot(n[0], n[2]) / n[1];
    if (k1 > 0.16 && k1 < 0.6 && free(x, z, 3, 6, 1.2) && hq(x, z) > 40 && D.flags.every((f) => Math.hypot(f.x - x, f.z - z) > 24)) slopes.push([Math.abs(k1 - 0.36) + R() * 0.25, x, z, n]);
  }
  slopes.sort((a, b) => a[0] - b[0]);
  for (const [, x, z, n] of slopes) {
    if (rocks.length >= DIG.rocks[S]) break;
    if (rocks.some((q) => Math.hypot(q.x - x, q.z - z) < S / 9)) continue;
    const [c, s] = turnTo(facing(n[0], n[2]) + Math.round((R() - 0.5) * 30)), u = R(), q = { x: Math.round(x * 10) / 10, z: Math.round(z * 10) / 10, c, s, size: u < 0.4 ? 'tor' : u < 0.7 ? 'ledge' : 'knoll', seed: Math.floor(R() * 99999) }, B = blocksOn(q, g);
    if (!SIZES[q.size] || B.filter((b) => !b.loose).length < 8 || !away(x, z, 11)) continue;
    if (!B.every((b) => { const r = Math.hypot(b.hx, b.hz); return free(b.x, b.z, r + 0.9, r + 1.5, 0.8) && nearLine(b.x, b.z) > 6.5 && !pocked(b.x, b.z); })) continue;
    rocks.push(q);
  }

  // what grows on their earth goes (nothing of it has a trunk)
  const T = lines, bare = (x, z, by) => T.some((t) => Math.hypot(t.x - x, t.z - z) < 45 && t.near(...inTrench(t, x, z)) < by) || works.holes.some((h) => Math.hypot(h.x - x, h.z - z) < h.r + 0.6) || rocks.some((q) => Math.hypot(q.x - x, q.z - z) < 14 && blocksOn(q, g).some((b) => Math.hypot(b.x - x, b.z - z) < Math.hypot(b.hx, b.hz) + 0.4));
  D.bushes = D.bushes.filter((b) => !bare(b.x, b.z, 2.6));
  const grown = (p) => p.boxId < 0 && p.support < 0 && (p.t === 'fern' || p.t === 'stump') && bare(p.x, p.z, p.t === 'stump' ? 1.8 : 1.3);   // (a stump had hung in the air over a trench)
  if (D.props.some(grown)) D.props = D.props.filter((p) => !grown(p));
  // (felled: dead, buried, and still holding its id, as the level editor's are: tools/editor/model.js)
  D.trees = D.trees.filter((t) => !fell.has(t.boxId));
  for (const id of fell) { D.boxes[id] = { id, min: [0, -99, 0], max: [0.01, -98.99, 0.01], kind: KIND.POLE, hp: 0, maxHp: 0, destructible: false, building: -1, color: null }; D.dormant.push(id); }
  if (works.trenches.length || works.holes.length) D.earthworks = works;
  if (rocks.length) D.outcrops = rocks;
  return D;
}
