// Strike mode's base (docs/strike-plan.md, phase 2): the defenders' compound laid out round their HQ on a map the
// generator has finished, for a strike round alone - the server's (as all generation is), on its own stream, after
// generateMap: a conquest map, and its fingerprint, never see it. A strike round's map is its own file
// (server/maps.js: the level's key + '!strike<team>').
//
// Each target is free-standing destructible blocks, as the fort's walls are (no building: a block rests on the one
// under it, a roof strip on the wall tops either side), so the server's support graph brings down what loses its
// footing and the clients patch it as any destruction. data.base = { team, x, z, targets: [{ kind, x, z, o, w, d,
// y, boxes: [ids], value }] } (y: its floor; o: which way it faces, a quarter turn each; its front toward the HQ).
import { mulberry32 } from '../../fieldkit/core/math.js';
import { liveMap, KIND, WATER_LEVEL } from '../map.js';
import { FLAG, STRIKE, BUNKER, moundAt, bermAt } from '../constants.js';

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
    // a wall from (u0, v0) to (u1, v1) along u or v, t thick, in ~2 m columns and the given courses; gaps: [from, to] along
    // it, each leaving out the one column whose middle is nearest its own (a doorway: two columns had made it 4 m wide)
    const wall = (u0, v0, u1, v1, t, courses, hp, surface, gaps = []) => {
      const alongU = Math.abs(u1 - u0) > Math.abs(v1 - v0), L = alongU ? u1 - u0 : v1 - v0, n = Math.max(1, Math.round(L / 2)), step = L / n;
      const out = new Set(gaps.map(([a, b]) => Math.min(n - 1, Math.max(0, Math.round((a + b) / 2 / step - 0.5)))));
      for (let k = 0; k < n; k++) {
        const s0 = k * step, s1 = (k + 1) * step;
        if (out.has(k)) continue;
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
    } else if (K.kind === 'fuel') {   // three tanks in a row, each in two rings of three boxes about round (an octagon inside
      // the 3.5 m cylinder the client draws over it: main.js writeTarget)
      for (let i = 0; i < 3; i++) {
        const uc = 3.7 + i * 7.3, vc = d / 2;
        for (const [hu, hv] of [[3.1, 1.28], [1.28, 3.1], [2.25, 2.25]]) for (const [ya, yb] of [[0, 2.6], [2.6, 5]]) B(uc - hu, vc - hv, uc + hu, vc + hv, ya === 0 ? g : y0 + ya, y0 + yb, KIND.WALL, 110, 'fuelTank', 0);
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
    targets.push({ kind: K.kind, x: site.cx, z: site.cz, y: y0, o: site.o, w: K.w, d: K.d, boxes: ids, value: K.value });   // (y: its floor)
  }
  // ---- the AA bunkers (phase 4): STRIKE.bunkers round the base, spread round it from the side facing the enemy, each
  // a pillbox beside an open gun pit with a FLAK pit gun (VT 13) in it, of three kinds (BUNKER in constants.js): the
  // square `box` (an 8 m pillbox, 1 m walls, a door at its front and one toward its pit; a 6 m square pit of low walls,
  // open toward the pillbox), the bigger `round` one (a 12 m round pillbox under a domed roof, a round pit) and the `hill`
  // one, the box's layout dug into a slope with earth heaped over its back. All of it indestructible (hp 0): a bunker is
  // taken, never bombed. They are the strike map's flags: the conquest flags' poles are taken away (dormant) and
  // data.flags is the bunkers, so capture, spawning at a held flag, the flag row and the bots' weighing all hold.
  const oldFlags = data.flags;
  data.flags = [];   // (rectFree keeps off flags: the bunkers replace them)
  const flags = [], bunkers = [], foeAng = Math.atan2(foe.z - hq.z, foe.x - hq.x);
  // a bunker's frame: (u, v) of a W x D one at (cx, cz) turned o quarter turns -> [x, z]
  const frame = (cx, cz, o, W, D) => (u, v) => {
    const a = u - W / 2, b = v - D / 2;
    return o === 0 ? [cx + a, cz + b] : o === 1 ? [cx - b, cz + a] : o === 2 ? [cx - a, cz - b] : [cx + b, cz - a];
  };
  const rectOf = (P, u0, v0, u1, v1) => { const [xa, za] = P(u0, v0), [xb, zb] = P(u1, v1); return [Math.min(xa, xb), Math.min(za, zb), Math.max(xa, xb), Math.max(za, zb)]; };
  const avgGround = (P, pts) => pts.reduce((s, [u, v]) => s + map.heightAt(...P(u, v)), 0) / pts.length;
  // how good a place for a bunker (cx, cz) is (BUNKER.site): away from anything built - houses, the base's targets, other
  // bunkers (none within near m of its room at all) - with the sky open over it (few trees round it) and up on the land,
  // over the ground round it on a hillside or a rise, near its aim -> a score, or -Infinity where it may not stand
  const BLD = new Set([KIND.WALL, KIND.ROOF, KIND.FLOOR, KIND.SLAB, KIND.DOOR, KIND.GLASS, KIND.LANDMARK, KIND.BRIDGE]);
  const siteScore = (room, cx, cz, floor, off, r, near) => {
    const Q = BUNKER.site, R = Q.far;
    let built = R;
    for (const q of map.queryBoxes(room[0] - R, -50, room[1] - R, room[2] + R, 400, room[3] + R, tmp)) {
      if (!map.alive[q.id] || !BLD.has(q.kind)) continue;
      built = Math.min(built, Math.hypot(Math.max(q.min[0] - room[2], 0, room[0] - q.max[0]), Math.max(q.min[2] - room[3], 0, room[1] - q.max[2])));
    }
    for (const p of placed) built = Math.min(built, Math.hypot(Math.max(p[0] - room[2], 0, room[0] - p[2]), Math.max(p[1] - room[3], 0, room[1] - p[3])));
    if (built < near) return -Infinity;
    let trees = 0;
    for (const t of data.trees) if (Math.abs(t.x - cx) < Q.trees && Math.abs(t.z - cz) < Q.trees && Math.hypot(t.x - cx, t.z - cz) < Q.trees) trees++;
    let ring = 0, lo = Infinity, hi = -Infinity;
    for (let k = 0; k < 16; k++) { const h = map.heightAt(cx + Math.cos(k * Math.PI / 8) * Q.ring, cz + Math.sin(k * Math.PI / 8) * Q.ring); ring += h; lo = Math.min(lo, h); hi = Math.max(hi, h); }
    const over = Math.max(-15, Math.min(15, floor - ring / 16));
    return Q.built * built / R + Q.over * over + Q.slope * Math.min(30, hi - lo) - Q.tree * trees - Q.aim * Math.abs(off) - Q.out * (r - STRIKE.bunkerR[0]) / (STRIKE.bunkerR[1] - STRIKE.bunkerR[0]);
  };
  // a site for a bunker of the kind on the ring, angles tried out from aim (n steps of da either way): every one that fits
  // is scored (siteScore) and the best kept -> site or null. A hill bunker turns its back uphill: where the ground
  // behind it stands BUNKER.hill.rise over its pit's
  const bunkerSite = (aim, n, da, kind) => {
    const S = BUNKER[kind], W = S.W, D = S.D, hill = kind === 'hill';
    for (const [keep, near] of [[BASE.keep, BUNKER.site.near], [BASE.keep, BUNKER.site.near / 2], [0, BUNKER.site.near / 2]]) {   // (a cramped map: nearer things built, then past the half-way line if it must)
      let best = null, bestScore = -Infinity;
      const was = [BASE.keep, BASE.slope]; BASE.keep = keep; BASE.slope = 9;   // (a hillside: levelSite terraces it)
      try {
        for (let r = STRIKE.bunkerR[0]; r <= STRIKE.bunkerR[1]; r += 5) for (let j = 0; j <= 2 * n; j++) {
          const a = aim + (j % 2 ? 1 : -1) * Math.ceil(j / 2) * da, cx = Math.round(hq.x + Math.cos(a) * r), cz = Math.round(hq.z + Math.sin(a) * r);
          if (flags.some((f) => Math.hypot(f.x - cx, f.z - cz) < BUNKER.site.apart)) continue;
          const off = Math.ceil(j / 2) * da;
          const fx = cx - hq.x, fz = cz - hq.z;
          let os = [Math.abs(fx) > Math.abs(fz) ? (fx > 0 ? 0 : 2) : (fz > 0 ? 1 : 3)];   // (its pit out away from the base)
          if (hill) {   // (its back the way the ground rises most)
            let best = -Infinity, bo = -1;
            for (let o = 0; o < 4; o++) {
              const P = frame(cx, cz, o, W, D);
              const rise = avgGround(P, [[-2.5, 2], [-2.5, 4.5], [-2.5, 7], [-S.back, 2], [-S.back, 4.5], [-S.back, 7]]) - avgGround(P, [[10, 3], [12, 4.5], [14, 6], [10, 6], [14, 3]]);
              if (rise > best) { best = rise; bo = o; }
            }
            if (best < S.rise) continue;
            os = [bo];
          }
          for (const o of os) {
            const P = frame(cx, cz, o, W, D);
            const [x0, z0, x1, z1] = rectOf(P, 0, 0, W, D);
            // (a hill bunker's mound kept off what's behind it too; the others' banks, BUNKER[kind].berm, kept clear round them)
            const room = hill ? rectOf(P, -S.back, -1, W, D + 1) : [x0, z0, x1, z1];
            const ok = rectFree(room[0], room[1], room[2], room[3], hill ? 3 : S.berm.r + 2);
            if (!ok) continue;
            if (hill) {
              const pit = [[9.5, 2], [12, 4.5], [14.5, 7], [9.5, 7], [14.5, 2], [12, 2], [12, 7]].map(([u, v]) => map.heightAt(...P(u, v)));
              const lo = Math.min(...pit), hi = Math.max(...pit), y = pit.reduce((s, h) => s + h, 0) / pit.length;
              if (hi - lo > 2.4) continue;
              const sc = siteScore(room, cx, cz, y, off, r, near);
              if (sc > bestScore) { bestScore = sc; best = { kind, cx, cz, o, W, D, P, x0, z0, x1, z1, room, lo: Math.min(ok.lo, y), hi, floor: y }; }
              continue;
            }
            if (ok.hi - ok.lo >= S.terrace) continue;
            const sc = siteScore(room, cx, cz, (ok.lo + ok.hi) / 2, off, r, near);
            if (sc > bestScore) { bestScore = sc; best = { kind, cx, cz, o, W, D, P, x0, z0, x1, z1, room, ...ok, floor: (ok.lo + ok.hi) / 2 }; }
          }
        }
      } finally { [BASE.keep, BASE.slope] = was; }
      if (best) return best;
    }
    return null;
  };
  // the ground under a bunker levelled to y (its floor): flat over its footprint and BUNKER_FLAT m round it, eased back into
  // the land over BUNKER_EASE m more - an earthwork, so its doors and its pit are at the floor's height (on its highest
  // ground, a slope had left a door 2 m up and the pit's walls 3 m tall inside) -> y
  const heights = data.heights, N = Math.round(Math.sqrt(heights.length)), cell = data.size / (N - 1), half = data.size / 2;
  const levelSite = (site, y) => {
    // (a box or round bunker's bank stands on the pad: flat out past its foot, BUNKER[kind].berm.r + 1 m from the walls)
    const flat = site.kind === 'hill' ? BUNKER_FLAT : BUNKER[site.kind].berm.r + 1, ease = site.kind === 'hill' ? BUNKER_EASE : 5, R = flat + ease;
    const i0 = Math.max(0, Math.floor((site.x0 - R + half) / cell)), i1 = Math.min(N - 1, Math.ceil((site.x1 + R + half) / cell));
    const j0 = Math.max(0, Math.floor((site.z0 - R + half) / cell)), j1 = Math.min(N - 1, Math.ceil((site.z1 + R + half) / cell));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const x = -half + i * cell, z = -half + j * cell;
      const d = Math.hypot(Math.max(site.x0 - x, 0, x - site.x1), Math.max(site.z0 - z, 0, z - site.z1));
      if (d >= R) continue;
      const k = d <= flat ? 1 : 1 - (d - flat) / ease, w = k * k * (3 - 2 * k);
      heights[j * N + i] += (y - heights[j * N + i]) * w;
    }
    return y;
  };
  // which kind each bunker is: one of each where there's room for it (a hill bunker wants a slope: none found, the
  // others), in an order from the seed
  const kinds = ['round', 'hill', 'box'];
  for (let i = kinds.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [kinds[i], kinds[j]] = [kinds[j], kinds[i]]; }
  // the first toward the enemy, the others either side of it; any that finds no room near its aim, anywhere on the ring
  const aims = Array.from({ length: STRIKE.bunkers }, (_, k) => foeAng + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * STRIKE.bunkerSpread);
  for (let k = 0; k < aims.length * 2; k++) {
    if (flags.length >= STRIKE.bunkers) break;
    const want = kinds[flags.length % kinds.length], aim = k < aims.length ? aims[k] : foeAng, n = k < aims.length ? 12 : 35;
    let site = bunkerSite(aim, n, 0.09, want);
    if (!site && want === 'hill') site = bunkerSite(aim, n, 0.09, rnd() < 0.5 ? 'round' : 'box');
    if (!site && want === 'round') site = bunkerSite(aim, n, 0.09, 'box');
    if (!site) continue;
    const { kind, P, W, D } = site;
    placed.push([site.room[0] - 3, site.room[1] - 3, site.room[2] + 3, site.room[3] + 3]);
    const g = site.lo - 0.35, y0 = levelSite(site, site.floor);
    const B = (u0, v0, u1, v1, ya, yb, kind, ghost) => {
      const [xa, za] = P(u0, v0), [xb, zb] = P(u1, v1), id = add(xa, ya, za, xb, yb, zb, kind, 0, 'bunker');
      if (ghost) data.boxes[id].ghost = true;   // (drawn by the client: main.js writeBunker)
      return id;
    };
    let gu, gv, fu, fv, inner = 8, outer = 14;
    if (kind === 'round') {
      // a round pillbox and pit, their walls as rows of boxes across v (BUNKER.round.row m each, laid from the middle out:
      // each row's box inside the wall's curve - its outer end at the row's middle, its inner where the row is nearest the
      // middle - so a soldier meets the wall about where it's drawn)
      const S = BUNKER.round, [cu, cv] = S.c, rows = Math.ceil((S.R + 0.5) / S.row);
      // ring(cu, cv, Ro, Ri, courses, door): courses [[ya, yb], ...]; door(j, side) -> the courses at a door's row on that
      // side (-1 toward u 0, +1 the other), or null for the ring's own
      const ring = (u, v, Ro, Ri, courses, door) => {
        for (let j = -rows; j < rows; j++) {
          const v0 = j * S.row, v1 = v0 + S.row, mid = Math.abs(v0 + S.row / 2), near = Math.min(Math.abs(v0), Math.abs(v1));
          if (mid >= Ro) continue;
          const xo = Math.sqrt(Ro * Ro - mid * mid);
          const spans = near < Ri ? [[-xo, -Math.sqrt(Ri * Ri - near * near), -1], [Math.sqrt(Ri * Ri - near * near), xo, 1]] : [[-xo, xo, 0]];
          for (const [a, b, side] of spans) {
            if (b - a < 0.05) continue;
            for (const [ya, yb] of (side && door(j, side)) || courses) B(u + a, v + v0, u + b, v + v1, ya, yb, KIND.WALL, true);
          }
        }
      };
      const isDoor = (j) => (j + 0.5) * S.row > -S.door && (j + 0.5) * S.row < S.door;
      ring(cu, cv, S.R, S.R - S.T, [[g, y0 + 1.6], [y0 + 1.95, y0 + S.H]], (j) => isDoor(j) ? [[y0 + 2.15, y0 + S.H]] : null);   // (a slit all round under the roof; a door at either end)
      ring(cu, cv, S.R + 0.3, -1, [[y0 + S.H, y0 + S.H + 0.7]], () => null);   // the roof slab
      ring(cu, cv, S.R - 0.6, -1, [[y0 + S.H + 0.7, y0 + S.H + 1.3]], () => null);   // (its dome, the lower part)
      ring(cu, cv, S.R - 2.2, -1, [[y0 + S.H + 1.3, y0 + S.H + 1.8]], () => null);   // (and its crown)
      B(cu - 0.3, cv - 0.3, cu + 0.3, cv + 0.3, g, y0 + S.H, KIND.WALL, true);   // (the column under the dome)
      const [pu, pv] = S.pit;
      ring(pu, pv, S.pitR, S.pitR - S.pitT, [[g, y0 + 1.1]], (j, side) => side < 0 && isDoor(j) ? [] : null);   // the pit, open toward the pillbox
      [gu, gv] = S.pit; [fu, fv] = S.flag; inner = 9; outer = 15;
    } else {
      // pillbox: u 0..8, v 0..8 (its front at u 0; a hill bunker's back, into the slope), walls of 2 m pieces, a slit along
      // the top course
      const H = 2.6, T = 1, hill = kind === 'hill';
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
      run(0, T, 0, 8 - T, hill ? null : [2.2, 3.8]);   // the front door (toward the base; a hill bunker has none: its back is in the slope)
      run(8 - T, T, 8 - T, 8 - T, [2.2, 3.8]);   // the door to the pit
      B(-0.3, -0.3, 8.3, 8.3, y0 + H, y0 + H + 0.7, KIND.ROOF);   // the roof slab, a hand's width over the walls
      B(0.5, 0.5, 7.5, 7.5, g, y0 + 0.05, KIND.FLOOR);
      // the gun pit: u 9..15, v 1.5..7.5, 1.1 m walls, open toward the pillbox (a hill bunker's at its far end too: its way in)
      const far = hill ? [[14.4, 2.1, 15, 3.6], [14.4, 5.4, 15, 6.9]] : [[14.4, 2.1, 15, 6.9]];
      for (const [u0, v0, u1, v1] of [[9, 1.5, 15, 2.1], [9, 6.9, 15, 7.5], ...far, [9, 2.1, 9.6, 3.6], [9, 5.4, 9.6, 6.9]]) B(u0, v0, u1, v1, g, y0 + 1.1, KIND.WALL);
      if (hill) {
        // the earth heaped over its back and sides (BUNKER.hill.mound, drawn by the client): columns of cell m, each up to
        // the mound's lowest over it - over the pillbox from its roof up, nowhere inside it
        const C = BUNKER.hill.cell, M = BUNKER.hill.mound;
        for (let v = Math.floor(M.v - M.rv); v < M.v + M.rv; v += C) {
          let run0 = null, runH = 0, runRoof = false;
          const flush = (u) => { if (run0 !== null) B(run0, v, u, v + C, runRoof ? y0 + H + 0.7 : g, y0 + runH, KIND.WALL, true); run0 = null; };
          for (let u = Math.floor(M.u - M.ru); u < 9; u += C) {
            const h = Math.floor(Math.min(moundAt(u, v), moundAt(u + C, v), moundAt(u, v + C), moundAt(u + C, v + C)) * 4) / 4;
            const mu = u + C / 2, mv = v + C / 2, roof = mu > -0.3 && mu < 8.3 && mv > -0.3 && mv < 8.3;
            const keep = roof ? h > H + 0.85 : h > 0.3;
            if (!keep || run0 === null || h !== runH || roof !== runRoof) { flush(u); if (keep) { run0 = u; runH = h; runRoof = roof; } }
          }
          flush(9);
        }
      }
      gu = 12; gv = 4.5; fu = 8.5; fv = 0.6;
    }
    if (kind !== 'hill') {
      // the earth banked against its walls (bermAt, drawn by the client): columns of 1 m, each up to the bank's lowest
      // over it in quarter metres (walked up as steps), joined along u where they're the same
      for (let v = -5; v < D + 5; v++) {
        let run0 = null, runH = 0;
        const flush = (u) => { if (run0 !== null) B(run0, v, u, v + 1, g, y0 + runH, KIND.WALL, true); run0 = null; };
        for (let u = -5; u < W + 5; u++) {
          const h = Math.floor(Math.min(bermAt(kind, u, v), bermAt(kind, u + 1, v), bermAt(kind, u, v + 1), bermAt(kind, u + 1, v + 1)) * 4) / 4;
          const keep = h >= 0.25;
          if (!keep || run0 === null || h !== runH) { flush(u); if (keep) { run0 = u; runH = h; } }
        }
        flush(W + 5);
      }
    }
    const [gx, gz] = P(gu, gv), [px, pz] = P(fu, fv), [ox, oz] = P(W, gv);
    // its flag: the pole between the pillbox and the pit, the capture ring round both
    const fy = y0;   // (the ground levelled: levelSite)
    const baseId = add(px - 0.72, fy - 3, pz - 0.72, px + 0.72, fy + 0.5, pz + 0.72, KIND.POLE, 0);
    const poleId = add(px - 0.08, fy + 0.5, pz - 0.08, px + 0.08, fy + 8.6, pz + 0.08, KIND.POLE, 0);
    flags.push({ name: 'ABCDEF'[flags.length], x: px, z: pz, title: 'AA Bunker', approach: null, inner, outer, id: flags.length, y: fy, radius: FLAG.radius, baseId, poleId, bunker: true });
    data.vehicleSpawns.push({ team, type: 13, x: gx, z: gz, yaw: Math.atan2(-(ox - gx), -(oz - gz)), flag: flags.length - 1 });
    bunkers.push({ kind, cx: site.cx, cz: site.cz, o: site.o, y0, g, flag: flags.length - 1 });   // (the client dresses it: main.js drawBunkers)
    // trees, bushes and loose props off it (and a hill bunker's mound), as a target's - and every tree whose crown could
    // hang over its gun pit, so the gun has the sky (STRIKE.bunkerSky m round the gun, past its crown's reach)
    const [rx0, rz0, rx1, rz1] = site.room;
    // (and thinned past that, every other tree to bunkerThin m, from the middle of the bunker: open sky over it all)
    const mx = (rx0 + rx1) / 2, mz = (rz0 + rz1) / 2;
    const on = (q) => (q.x > rx0 - 1.5 && q.x < rx1 + 1.5 && q.z > rz0 - 1.5 && q.z < rz1 + 1.5) || (q.r !== undefined && (Math.hypot(q.x - gx, q.z - gz) < STRIKE.bunkerSky + (q.r || 2) || Math.hypot(q.x - mx, q.z - mz) < STRIKE.bunkerSky + 4 || (Math.hypot(q.x - mx, q.z - mz) < STRIKE.bunkerThin && ((Math.round(q.x * 7 + q.z * 13) & 1) === 0))));
    for (const t of data.trees) if (on(t) && t.boxId != null) data.dormant.push(t.boxId);
    data.trees = data.trees.filter((t) => !on(t));
    const gone = new Set();
    for (const q of map.queryBoxes(rx0 - 0.5, -50, rz0 - 0.5, rx1 + 0.5, 300, rz1 + 0.5, tmp)) if (q.kind === KIND.PROP && q.propObj && map.alive[q.id]) { gone.add(q.id); map.alive[q.id] = 0; }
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
