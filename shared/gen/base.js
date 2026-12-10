// Strike mode's base (docs/strike-plan.md, phase 2): the defenders' compound laid out round their HQ on a map the
// generator has finished, for a strike round alone - the server's (as all generation is), on its own stream, after
// generateMap: a conquest map, and its fingerprint, never see it. A strike round's map is its own file
// (server/maps.js: the level's key + '!strike<team>').
//
// Each target is free-standing destructible blocks, as the fort's walls are (no building: a block rests on the one
// under it, a roof strip on the wall tops either side), so the server's support graph brings down what loses its
// footing and the clients patch it as any destruction. data.base = { team, x, z, targets: [{ kind, x, z, o, w, d,
// boxes: [ids], value }] } (o: which way it faces, a quarter turn each; its front toward the HQ).
import { mulberry32 } from '../../fieldkit/core/math.js';
import { liveMap, KIND, WATER_LEVEL } from '../map.js';
import { FLAG, STRIKE } from '../constants.js';

// what a base is made of, biggest first (placed in this order; any that finds no room is left out)
export const BASE_KINDS = [
  { kind: 'command', w: 11, d: 11, value: 4 },
  { kind: 'hangar', w: 20, d: 14, value: 3 },
  { kind: 'fuel', w: 22, d: 8, value: 2 },
  { kind: 'ammo', w: 13, d: 11, value: 2 },
  { kind: 'tower', w: 6, d: 6, value: 2 },
  { kind: 'barracks', w: 16, d: 8, value: 1.5 },
  { kind: 'radar', w: 5, d: 5, value: 1.5 },
];
export const BUNKER_FLAT = 1.5, BUNKER_EASE = 3.5;   // (a bunker's ground levelled: levelSite in strikeLayout)
export const BASE = { r0: 30, r1: 240, step: 6, margin: 4, slope: 5, minTargets: 4, keep: 60 };   // (keep: every target this much nearer its own HQ than the enemy's)

export function strikeLayout(data, team) {
  const map = liveMap(data), hq = data.hqs[team], foe = data.hqs[1 - team], rnd = mulberry32((data.seed ^ 0x5bd1e995 ^ (team * 0x9e3779b9)) >>> 0);
  const placed = [], targets = [], tmp = [];
  const bound = data.playBound - 10;
  const add = (x0, y0, z0, x1, y1, z1, kind, hp, surface, span) => {
    const id = data.boxes.length;
    const b = { id, min: [Math.min(x0, x1), y0, Math.min(z0, z1)], max: [Math.max(x0, x1), y1, Math.max(z0, z1)], kind, hp, maxHp: hp, destructible: hp > 0, building: -1, color: null, surface };
    if (span !== undefined) b.span = span;
    data.boxes.push(b);
    return id;
  };
  // the footprint (x0..x1, z0..z1) dry, off the roads and level enough; with margin m round it nothing built, no
  // spawn, flag or mast (trees in it are felled: fell) -> { lo, hi } its ground's lowest and highest, or false
  const rectFree = (fx0, fz0, fx1, fz1, m) => {
    const x0 = fx0 - m, z0 = fz0 - m, x1 = fx1 + m, z1 = fz1 + m;
    if (x0 < -bound || z0 < -bound || x1 > bound || z1 > bound) return false;
    if (placed.some((r) => x0 < r[2] && x1 > r[0] && z0 < r[3] && z1 > r[1])) return false;
    const mx = (fx0 + fx1) / 2, mz = (fz0 + fz1) / 2;
    if (Math.hypot(mx - foe.x, mz - foe.z) - Math.hypot(mx - hq.x, mz - hq.z) < BASE.keep) return false;
    let lo = Infinity, hi = -Infinity;
    for (let x = fx0; x <= fx1 + 1e-6; x += (fx1 - fx0) / 4) for (let z = fz0; z <= fz1 + 1e-6; z += (fz1 - fz0) / 4) {
      const h = map.heightAt(x, z);
      if (h < WATER_LEVEL + 0.6) return false;
      if (map.roadDist && map.roadDist(x, z) < 3.5) return false;
      lo = Math.min(lo, h); hi = Math.max(hi, h);
    }
    if (hi - lo > BASE.slope) return false;
    if (map.queryBoxes(x0, -50, z0, x1, 300, z1, tmp).some((b) => map.alive[b.id] && b.kind !== KIND.FENCE && b.kind !== KIND.TRUNK && !(b.kind === KIND.PROP && b.propObj))) return false;   // (trees and loose props are cleared away)
    const near = (x, z, m) => x > x0 - m && x < x1 + m && z > z0 - m && z < z1 + m;
    if (Math.hypot(Math.max(x0 - hq.x, 0, hq.x - x1), Math.max(z0 - hq.z, 0, hq.z - z1)) < 18) return false;
    if (data.flags.some((f) => near(f.x, f.z, FLAG.radius + 6))) return false;
    if ((data.towers || []).some((t) => near(t.x, t.z, 25))) return false;
    if (data.vehicleSpawns.some((v) => near(v.x, v.z, 8))) return false;
    if ((data.jetties || []).some((j) => near(j.x ?? j.x0 ?? 1e9, j.z ?? j.z0 ?? 1e9, 10))) return false;
    return { lo, hi };
  };

  const a0 = rnd() * Math.PI * 2;
  for (const K of BASE_KINDS) {
    let site = null;
    for (let r = BASE.r0; r <= BASE.r1 && !site; r += BASE.step) {
      const n = Math.max(8, Math.round(2 * Math.PI * r / 9));
      for (let i = 0; i < n && !site; i++) {
        const a = a0 + i * 2 * Math.PI / n + r * 0.37, cx = Math.round(hq.x + Math.cos(a) * r), cz = Math.round(hq.z + Math.sin(a) * r);
        // its front toward the HQ: the quarter turn whose front (local -u) points nearest it
        const fx = hq.x - cx, fz = hq.z - cz, o = Math.abs(fx) > Math.abs(fz) ? (fx < 0 ? 0 : 2) : (fz < 0 ? 1 : 3);
        const W = o % 2 ? K.d : K.w, D = o % 2 ? K.w : K.d;
        const x0 = cx - W / 2, z0 = cz - D / 2, x1 = cx + W / 2, z1 = cz + D / 2;
        const ok = rectFree(x0, z0, x1, z1, BASE.margin);
        if (ok) site = { cx, cz, o, x0, z0, x1, z1, ...ok };
      }
    }
    if (!site) continue;
    placed.push([site.x0 - BASE.margin, site.z0 - BASE.margin, site.x1 + BASE.margin, site.z1 + BASE.margin]);
    const ids = [];
    const g = site.lo - 0.35, y0 = site.hi;   // footings down to the lowest ground, the floor at the highest
    // local (u along w, v along d) -> world, turned o quarter turns about the site's middle
    const P = (u, v) => {
      const a = u - K.w / 2, b = v - K.d / 2;
      return site.o === 0 ? [site.cx + a, site.cz + b] : site.o === 1 ? [site.cx - b, site.cz + a] : site.o === 2 ? [site.cx - a, site.cz - b] : [site.cx + b, site.cz - a];
    };
    const B = (u0, v0, u1, v1, ya, yb, kind, hp, surface, span) => {
      const [xa, za] = P(u0, v0), [xb, zb] = P(u1, v1);
      const id = add(xa, ya, za, xb, yb, zb, kind, hp, surface, span); ids.push(id); return id;
    };
    // a wall from (u0, v0) to (u1, v1) along u or v, t thick, in COL m columns and the given courses; gaps: [from, to] along it
    const wall = (u0, v0, u1, v1, t, courses, hp, surface, gaps = []) => {
      const alongU = Math.abs(u1 - u0) > Math.abs(v1 - v0), L = alongU ? u1 - u0 : v1 - v0, n = Math.max(1, Math.round(L / 2)), step = L / n;
      for (let k = 0; k < n; k++) {
        const s0 = k * step, s1 = (k + 1) * step;
        if (gaps.some(([a, b]) => s0 < b - 0.01 && s1 > a + 0.01)) continue;
        for (let c = 0; c < courses.length; c++) {
          const ya = c === 0 ? g : y0 + courses[c][0], yb = y0 + courses[c][1];
          if (alongU) B(u0 + s0, v0, u0 + s1, v0 + t, ya, yb, KIND.WALL, hp, surface, 0);
          else B(u0, v0 + s0, u0 + t, v0 + s1, ya, yb, KIND.WALL, hp, surface, 0);
        }
      }
    };
    // roof strips across the v span, 2 m along u, resting on the wall tops either side
    const roof = (u0, u1, v0, v1, top, t, hp, surface) => {
      const n = Math.max(1, Math.round((u1 - u0) / 2)), step = (u1 - u0) / n;
      for (let k = 0; k < n; k++) B(u0 + k * step, v0, u0 + (k + 1) * step, v1, top, top + t, KIND.ROOF, hp, surface);
    };
    const courses = (h, n) => Array.from({ length: n }, (_, i) => [i * h / n, (i + 1) * h / n]);
    const { w, d } = K;
    if (K.kind === 'command') {   // a squat concrete block, thick walls, one door
      const c = courses(3.2, 2), T = 1.2;
      wall(0, 0, w, 0, T, c, 300, 'bunker'); wall(0, d - T, w, d - T, T, c, 300, 'bunker');
      wall(0, T, 0, d - T, T, c, 300, 'bunker', [[d / 2 - T - 1, d / 2 - T + 1]]); wall(w - T, T, w - T, d - T, T, c, 300, 'bunker');
      roof(0, w, 0, d, y0 + 3.2, 0.8, 300, 'bunker');
    } else if (K.kind === 'hangar') {   // corrugated sides, open at the front, the roof spanning side to side
      const c = courses(7, 3), T = 0.6;
      wall(0, 0, w, 0, T, c, 160, 'hangar'); wall(0, d - T, w, d - T, T, c, 160, 'hangar');
      wall(w - T, T, w - T, d - T, T, c, 160, 'hangar');
      roof(0, w, 0, d, y0 + 7, 0.4, 120, 'hangarRoof');
    } else if (K.kind === 'fuel') {   // three tanks in a row behind a low bund
      for (let i = 0; i < 3; i++) {
        const uc = 3.7 + i * 7.3, vc = d / 2;
        for (const [hu, hv] of [[3, 1.9], [1.9, 3]]) for (const [ya, yb] of [[0, 2.6], [2.6, 5]]) B(uc - hu, vc - hv, uc + hu, vc + hv, ya === 0 ? g : y0 + ya, y0 + yb, KIND.WALL, 110, 'fuelTank', 0);
      }
    } else if (K.kind === 'ammo') {   // crates stacked two high in bays between low concrete walls
      const c = courses(1.4, 1);
      wall(0, 0, w, 0, 0.5, c, 90, 'base'); wall(0, d - 0.5, w, d - 0.5, 0.5, c, 90, 'base'); wall(w - 0.5, 0.5, w - 0.5, d - 0.5, 0.5, c, 90, 'base');
      for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) {
        const u = 1.4 + i * 2.8, v = 1.5 + j * 2.9;
        B(u, v, u + 1.6, v + 1.6, g, y0 + 1.2, KIND.CRATE, 70, 'ammo');
        if ((i + j) % 3 !== 2) B(u + 0.1, v + 0.1, u + 1.5, v + 1.5, y0 + 1.2, y0 + 2.3, KIND.CRATE, 70, 'ammo');
      }
    } else if (K.kind === 'tower') {   // the control tower: three storeys of walls, a door at its foot, a flat top
      const c = courses(9, 6), T = 0.5;
      wall(0, 0, w, 0, T, c, 150, 'base'); wall(0, d - T, w, d - T, T, c, 150, 'base');
      wall(0, T, 0, d - T, T, c, 150, 'base', [[d / 2 - T - 0.9, d / 2 - T + 0.9]]); wall(w - T, T, w - T, d - T, T, c, 150, 'base');
      roof(0, w, 0, d, y0 + 9, 0.4, 150, 'base');
    } else if (K.kind === 'barracks') {   // a long low hut, a door in its front, a flat roof
      const c = courses(3.2, 2), T = 0.5;
      wall(0, 0, w, 0, T, c, 130, 'base', [[w / 2 - 1, w / 2 + 1]]); wall(0, d - T, w, d - T, T, c, 130, 'base');
      wall(0, T, 0, d - T, T, c, 130, 'base'); wall(w - T, T, w - T, d - T, T, c, 130, 'base');
      roof(0, w, 0, d, y0 + 3.2, 0.35, 110, 'base');
    } else if (K.kind === 'radar') {   // a mast of six 3 m sections on a pad
      const c = w / 2;
      for (let k = 0; k < 6; k++) B(c - 0.8 + k * 0.05, c - 0.8 + k * 0.05, c + 0.8 - k * 0.05, c + 0.8 - k * 0.05, k === 0 ? g : y0 + k * 3, y0 + (k + 1) * 3, KIND.WALL, 110, k % 2 ? 'mastWhite' : 'mast', 0);
    }
    // the trees and bushes on its footprint taken away (a tree's trunk collider kept dead, dormant: no id moves)
    const on = (q) => q.x > site.x0 - 1.5 && q.x < site.x1 + 1.5 && q.z > site.z0 - 1.5 && q.z < site.z1 + 1.5;
    for (const t of data.trees) if (on(t) && t.boxId != null) data.dormant.push(t.boxId);
    data.trees = data.trees.filter((t) => !on(t));
    // and the loose props whose collider reaches into it (by their box: a prop's middle may lie just outside)
    const gone = new Set();
    for (const q of map.queryBoxes(site.x0 - 0.5, -50, site.z0 - 0.5, site.x1 + 0.5, 300, site.z1 + 0.5, tmp)) if (q.kind === KIND.PROP && q.propObj && map.alive[q.id]) { gone.add(q.id); map.alive[q.id] = 0; }
    for (const p of data.props) if (on(p) && p.boxId >= 0) gone.add(p.boxId);
    for (const id of gone) { const b = data.boxes[id]; delete b.prop; delete b.propObj; data.dormant.push(id); }
    data.props = data.props.filter((p) => !on(p) && !gone.has(p.boxId));
    data.bushes = data.bushes.filter((b) => !on(b));
    targets.push({ kind: K.kind, x: site.cx, z: site.cz, o: site.o, w: K.w, d: K.d, boxes: ids, value: K.value });
  }
  // ---- the AA bunkers (phase 4): STRIKE.bunkers round the base, spread round it from the side facing the enemy, each
  // a pillbox (8 x 8 m, 1 m walls, a door at its front and one toward its gun pit) beside an open gun pit (a 6 m square
  // of low walls, open toward the pillbox) with a FLAK pit gun (VT 13) in it. All of it indestructible (hp 0): a bunker
  // is taken, never bombed. They are the strike map's flags: the conquest flags' poles are taken away (dormant) and
  // data.flags is the bunkers, so capture, spawning at a held flag, the flag row and the bots' weighing all hold.
  const oldFlags = data.flags;
  data.flags = [];   // (rectFree keeps off flags: the bunkers replace them)
  const flags = [], bunkers = [], W = 15, D = 9, foeAng = Math.atan2(foe.z - hq.z, foe.x - hq.x);
  // a site for a bunker on the ring, angles tried out from aim (n steps of da either way) -> site or null
  const bunkerSite = (aim, n, da) => {
    for (const keep of [BASE.keep, 0]) {   // (a cramped map: past the half-way line if it must)
      const was = BASE.keep; BASE.keep = keep;
      try {
        for (let r = STRIKE.bunkerR[0]; r <= STRIKE.bunkerR[1]; r += 5) for (let j = 0; j <= 2 * n; j++) {
          const a = aim + (j % 2 ? 1 : -1) * Math.ceil(j / 2) * da, cx = Math.round(hq.x + Math.cos(a) * r), cz = Math.round(hq.z + Math.sin(a) * r);
          if (flags.some((f) => Math.hypot(f.x - cx, f.z - cz) < 45)) continue;
          const fx = cx - hq.x, fz = cz - hq.z, o = Math.abs(fx) > Math.abs(fz) ? (fx > 0 ? 0 : 2) : (fz > 0 ? 1 : 3);   // (its pit out away from the base)
          const Wx = o % 2 ? D : W, Dz = o % 2 ? W : D;
          const ok = rectFree(cx - Wx / 2, cz - Dz / 2, cx + Wx / 2, cz + Dz / 2, 3);
          if (ok && ok.hi - ok.lo < 2.2) return { cx, cz, o, x0: cx - Wx / 2, z0: cz - Dz / 2, x1: cx + Wx / 2, z1: cz + Dz / 2, ...ok };
        }
      } finally { BASE.keep = was; }
    }
    return null;
  };
  // the ground under a bunker levelled to y (its floor): flat over its footprint and BUNKER_FLAT m round it, eased back into
  // the land over BUNKER_EASE m more - an earthwork, so its doors and its pit are at the floor's height (on its highest
  // ground, a slope had left a door 2 m up and the pit's walls 3 m tall inside) -> y
  const heights = data.heights, N = Math.round(Math.sqrt(heights.length)), cell = data.size / (N - 1), half = data.size / 2;
  const levelSite = (site, y) => {
    const R = BUNKER_FLAT + BUNKER_EASE;
    const i0 = Math.max(0, Math.floor((site.x0 - R + half) / cell)), i1 = Math.min(N - 1, Math.ceil((site.x1 + R + half) / cell));
    const j0 = Math.max(0, Math.floor((site.z0 - R + half) / cell)), j1 = Math.min(N - 1, Math.ceil((site.z1 + R + half) / cell));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const x = -half + i * cell, z = -half + j * cell;
      const d = Math.hypot(Math.max(site.x0 - x, 0, x - site.x1), Math.max(site.z0 - z, 0, z - site.z1));
      if (d >= R) continue;
      const k = d <= BUNKER_FLAT ? 1 : 1 - (d - BUNKER_FLAT) / BUNKER_EASE, w = k * k * (3 - 2 * k);
      heights[j * N + i] += (y - heights[j * N + i]) * w;
    }
    return y;
  };
  // the first toward the enemy, the others either side of it; any that finds no room near its aim, anywhere on the ring
  const aims = Array.from({ length: STRIKE.bunkers }, (_, k) => foeAng + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * STRIKE.bunkerSpread);
  for (let k = 0; k < aims.length * 2; k++) {
    if (flags.length >= STRIKE.bunkers) break;
    const site = k < aims.length ? bunkerSite(aims[k], 8, 0.09) : bunkerSite(foeAng, 35, 0.09);
    if (!site) continue;
    placed.push([site.x0 - 3, site.z0 - 3, site.x1 + 3, site.z1 + 3]);
    const g = site.lo - 0.35, y0 = levelSite(site, (site.lo + site.hi) / 2);
    const P = (u, v) => {
      const a = u - W / 2, b = v - D / 2;
      return site.o === 0 ? [site.cx + a, site.cz + b] : site.o === 1 ? [site.cx - b, site.cz + a] : site.o === 2 ? [site.cx - a, site.cz - b] : [site.cx + b, site.cz - a];
    };
    const B = (u0, v0, u1, v1, ya, yb, kind) => { const [xa, za] = P(u0, v0), [xb, zb] = P(u1, v1); return add(xa, ya, za, xb, yb, zb, kind, 0, 'bunker'); };
    // pillbox: u 0..8, v 0..8 (its front at u 0 toward the base), walls of 2 m pieces, a slit along the top course
    const H = 2.6, T = 1;
    const run = (u0, v0, u1, v1, gap) => {   // a wall along u or v, T thick, a door gap [from, to] along it; the slit: a 0.35 m gap under the roof except at the corners
      const alongU = Math.abs(u1 - u0) > 0.1, L = alongU ? u1 - u0 : v1 - v0;
      for (let s0 = 0; s0 < L - 0.01; s0 += 2) {
        const s1 = Math.min(L, s0 + 2), mid = (s0 + s1) / 2;
        if (gap && mid > gap[0] && mid < gap[1]) { const [ua, va] = alongU ? [u0 + s0, v0] : [u0, v0 + s0], [ub, vb] = alongU ? [u0 + s1, v0 + T] : [u0 + T, v0 + s1]; B(ua, va, ub, vb, y0 + 2.1, y0 + H, KIND.WALL); continue; }   // (the lintel over the door)
        const corner = s0 < 0.5 || s1 > L - 0.5;
        const [ua, va] = alongU ? [u0 + s0, v0] : [u0, v0 + s0], [ub, vb] = alongU ? [u0 + s1, v0 + T] : [u0 + T, v0 + s1];
        B(ua, va, ub, vb, g, y0 + (corner ? H : 1.55), KIND.WALL);
        if (!corner) B(ua, va, ub, vb, y0 + 1.9, y0 + H, KIND.WALL);
      }
    };
    run(0, 0, 8, 0); run(0, 8 - T, 8, 8 - T);
    run(0, T, 0, 8 - T, [2.2, 3.8]);   // the front door (toward the base)
    run(8 - T, T, 8 - T, 8 - T, [2.2, 3.8]);   // the door to the pit
    B(-0.3, -0.3, 8.3, 8.3, y0 + H, y0 + H + 0.7, KIND.ROOF);   // the roof slab, a hand's width over the walls
    B(0.5, 0.5, 7.5, 7.5, g, y0 + 0.05, KIND.FLOOR);
    // the gun pit: u 9..15, v 1.5..7.5, 1.1 m walls, open toward the pillbox
    for (const [u0, v0, u1, v1] of [[9, 1.5, 15, 2.1], [9, 6.9, 15, 7.5], [14.4, 2.1, 15, 6.9], [9, 2.1, 9.6, 3.6], [9, 5.4, 9.6, 6.9]]) B(u0, v0, u1, v1, g, y0 + 1.1, KIND.WALL);
    const [gx, gz] = P(12, 4.5), [px, pz] = P(8.5, 0.6), [ox, oz] = P(15, 4.5);
    // its flag: the pole between the pillbox and the pit, the capture ring round both
    const fy = y0;   // (the ground levelled: levelSite)
    const baseId = add(px - 0.72, fy - 3, pz - 0.72, px + 0.72, fy + 0.5, pz + 0.72, KIND.POLE, 0);
    const poleId = add(px - 0.08, fy + 0.5, pz - 0.08, px + 0.08, fy + 8.6, pz + 0.08, KIND.POLE, 0);
    flags.push({ name: 'ABCDEF'[flags.length], x: px, z: pz, title: 'AA Bunker', approach: null, inner: 8, outer: 14, id: flags.length, y: fy, radius: FLAG.radius, baseId, poleId, bunker: true });
    data.vehicleSpawns.push({ team, type: 13, x: gx, z: gz, yaw: Math.atan2(-(ox - gx), -(oz - gz)), flag: flags.length - 1 });
    bunkers.push({ cx: site.cx, cz: site.cz, o: site.o, y0, g, flag: flags.length - 1 });   // (the client dresses it: main.js drawBunkers)
    // trees, bushes and loose props off it, as a target's - and every tree whose crown could hang over its gun pit, so the
    // gun has the sky (STRIKE.bunkerSky m round the gun, past its crown's reach)
    const on = (q) => (q.x > site.x0 - 1.5 && q.x < site.x1 + 1.5 && q.z > site.z0 - 1.5 && q.z < site.z1 + 1.5) || (q.r !== undefined && Math.hypot(q.x - gx, q.z - gz) < STRIKE.bunkerSky + (q.r || 2));
    for (const t of data.trees) if (on(t) && t.boxId != null) data.dormant.push(t.boxId);
    data.trees = data.trees.filter((t) => !on(t));
    const gone = new Set();
    for (const q of map.queryBoxes(site.x0 - 0.5, -50, site.z0 - 0.5, site.x1 + 0.5, 300, site.z1 + 0.5, tmp)) if (q.kind === KIND.PROP && q.propObj && map.alive[q.id]) { gone.add(q.id); map.alive[q.id] = 0; }
    for (const p of data.props) if (on(p) && p.boxId >= 0) gone.add(p.boxId);
    for (const id of gone) { const b = data.boxes[id]; delete b.prop; delete b.propObj; data.dormant.push(id); }
    data.props = data.props.filter((p) => !on(p) && !gone.has(p.boxId));
    data.bushes = data.bushes.filter((b) => !on(b));
  }
  if (flags.length) { for (const f of oldFlags) for (const id of [f.baseId, f.poleId]) if (id >= 0) data.dormant.push(id); data.flags = flags; }
  else data.flags = oldFlags;
  data.base = { team, x: hq.x, z: hq.z, targets, bunkers };
  return data;
}
