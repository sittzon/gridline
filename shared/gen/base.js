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
export const BUNKER_FLAT = 1.5, BUNKER_EASE = 3.5;
const STEP = { d: 0.7, h: 0.5, c: 1.4 };
export const HFLAK_AT = [6, 4];   // (a hill bunker's heavy flak: its turret's middle on the pillbox's roof, u v)   // (c: a seat in each of its corners, c m square)   // (the firing step round a pillbox's inside, under its slits: the ground shaped up to its walls rises under it, shapeBank)   // (a bunker's ground levelled: levelSite in strikeLayout)
export const BASE = { r0: 30, r1: 240, step: 6, margin: 4, slope: 5, minTargets: 4, keep: 60 };   // (keep: every target this much nearer its own HQ than the enemy's)

export function strikeLayout(data, team) {
  // (the ground as it is without its trenches and rock: the base has the better sites, and those in its way go, below)
  const bare = { ...data }; delete bare.earthworks; delete bare.outcrops; delete bare.walls;
  const map = liveMap(bare), hq = data.hqs[team], foe = data.hqs[1 - team], rnd = mulberry32((data.seed ^ 0x5bd1e995 ^ (team * 0x9e3779b9)) >>> 0);
  const placed = [], targets = [], tmp = [];
  // what grows and stands loose where something is built taken away: the trees and bushes `on` says are in its way (a tree's trunk
  // collider kept dead, dormant: no id moves) and the loose props
  const clearAway = (on, x0, z0, x1, z1) => {
    for (const t of data.trees) if (on(t) && t.boxId != null) data.dormant.push(t.boxId);
    data.trees = data.trees.filter((t) => !on(t));
    // and the loose props whose collider reaches into the rectangle (by their box: a prop's middle may lie just outside)
    const gone = new Set();
    for (const q of map.queryBoxes(x0 - 0.5, -50, z0 - 0.5, x1 + 0.5, 300, z1 + 0.5, tmp)) if (q.kind === KIND.PROP && q.propObj && map.alive[q.id]) { gone.add(q.id); map.alive[q.id] = 0; }
    for (const p of data.props) if (on(p) && p.boxId >= 0) gone.add(p.boxId);
    for (const id of gone) { const b = data.boxes[id]; delete b.prop; delete b.propObj; data.dormant.push(id); }
    data.props = data.props.filter((p) => !on(p) && !gone.has(p.boxId));
    data.bushes = data.bushes.filter((b) => !on(b));
  };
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
    const on = (q) => q.x > site.x0 - 1.5 && q.x < site.x1 + 1.5 && q.z > site.z0 - 1.5 && q.z < site.z1 + 1.5;
    clearAway(on, site.x0, site.z0, site.x1, site.z1);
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
            // (a square bunker's corner on a node of the ground's grid, so its walls lie along the grid's lines and the
            // ground can be shaped right up to them: shapeBank)
            const [qx, qz] = frame(cx, cz, o, W, D)(0, 0), snap = kind !== 'round';   // (a hill bunker's too: its tunnel's walls on the grid's lines, digTunnel)
            const sx = snap ? cx + Math.round((qx + half) / cell) * cell - half - qx : cx, sz = snap ? cz + Math.round((qz + half) / cell) * cell - half - qz : cz;
            const P = frame(sx, sz, o, W, D);
            const [x0, z0, x1, z1] = rectOf(P, 0, 0, W, D);
            // (a hill bunker's mound kept off what's behind it too; the others' banks, BUNKER[kind].berm, kept clear round them)
            const room = hill ? rectOf(P, -S.tunnel.room, -1, W, D + 1) : [x0, z0, x1, z1];   // (and its tunnel's way up the slope)
            const ok = rectFree(room[0], room[1], room[2], room[3], hill ? 3 : S.berm.r + 2);
            if (!ok) continue;
            if (hill) {
              const pit = [[9.5, 2], [12, 4.5], [14.5, 7], [9.5, 7], [14.5, 2], [12, 2], [12, 7]].map(([u, v]) => map.heightAt(...P(u, v)));
              const lo = Math.min(...pit), hi = Math.max(...pit), y = pit.reduce((s, h) => s + h, 0) / pit.length;
              if (hi - lo > 2.4) continue;
              const sc = siteScore(room, sx, sz, y, off, r, near);
              if (sc > bestScore) { bestScore = sc; best = { kind, cx: sx, cz: sz, o, W, D, P, x0, z0, x1, z1, room, lo: Math.min(ok.lo, y), hi, floor: y }; }
              continue;
            }
            if (ok.hi - ok.lo >= S.terrace) continue;
            const sc = siteScore(room, sx, sz, (ok.lo + ok.hi) / 2, off, r, near);
            if (sc > bestScore) { bestScore = sc; best = { kind, cx: sx, cz: sz, o, W, D, P, x0, z0, x1, z1, room, ...ok, floor: (ok.lo + ok.hi) / 2 }; }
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
  // the ground's nodes (free: node -> how much more than the others it gives way, 0 all alike) lowered until the ground,
  // triangle by triangle, keeps under every sample ([cell i, j, fx, fz, how high]) -> the lowest of them after
  const sinkUnder = (pts, free, passes) => {
    for (let pass = 0; pass < passes; pass++) {
      let worst = 0;
      for (const [i, j, fx, fz, lim] of pts) {
        const tri = fx + fz <= 1 ? [[j * N + i, 1 - fx - fz], [j * N + i + 1, fx], [(j + 1) * N + i, fz]] : [[(j + 1) * N + i + 1, fx + fz - 1], [(j + 1) * N + i, 1 - fx], [j * N + i + 1, 1 - fz]];
        const e = tri.reduce((s, [k, w]) => s + heights[k] * w, 0) - lim;
        if (e <= 1e-4) continue;
        worst = Math.max(worst, e);
        const own = tri.filter(([k, w]) => free.has(k) && w > 1e-3), give = ([k, w]) => (free.get(k) ? w * free.get(k) : 1), sw = own.reduce((s, q) => s + q[1] * give(q), 0);
        if (own.reduce((s, [, w]) => s + w, 0) > 0.05) for (const q of own) heights[q[0]] -= e * give(q) / sw;
        else for (const [k] of tri) heights[k] -= e;   // (no node of its own here: what's round it gives way)
      }
      if (worst <= 1e-4) break;
    }
    let low = Infinity;
    for (const k of free.keys()) low = Math.min(low, heights[k]);
    return low;
  };
  // the ground shaped into the earth banked against a box or round bunker (bermAt): the grid's nodes outside it raised to
  // the bank over the levelled pad; those under it (hidden by its floors and walls) as high as they may be while the
  // ground stays under its floors, its pit's and the way between, and at its front door's threshold - the ground runs in
  // straight lines between nodes 2.5 m apart, so a node under a wall reaches into the room inside it. -> the lowest node
  // under it (its walls reach below)
  const shapeBank = (site, y0) => {
    const { kind, cx, cz, o, W, D } = site, S = BUNKER[kind], R = S.berm.r + 1;
    const local = (x, z) => {
      const dx = x - cx, dz = z - cz, [a, b] = o === 0 ? [dx, dz] : o === 1 ? [dz, -dx] : o === 2 ? [-dx, -dz] : [-dz, dx];
      return [a + W / 2, b + D / 2];
    };
    const round = kind === 'round', [cu, cv] = round ? S.c : [0, 0], [pu, pv] = round ? S.pit : [0, 0];
    const under = round
      ? (u, v) => Math.hypot(u - cu, v - cv) <= S.R || Math.hypot(u - pu, v - pv) <= S.pitR || (u > cu + S.R - 1 && u < pu - S.pitR + 1 && Math.abs(v - cv) < 1.6)
      : (u, v) => (u >= 0 && u <= 8 && v >= 0 && v <= 8) || (u >= 8 && u <= 15 && v >= 1.5 && v <= 7.5);
    const depth = round   // (how far inside it a point under it is)
      ? (u, v) => Math.max(S.R - Math.hypot(u - cu, v - cv), S.pitR - Math.hypot(u - pu, v - pv), 0.3)
      : (u, v) => Math.max(Math.min(u, 8 - u, v, 8 - v), Math.min(u - 8, 15 - u, v - 1.5, 7.5 - v), 0.05);
    // where the ground must keep under a floor's top, sampled every quarter metre -> how high it may come over y0 (null:
    // anywhere): under the floors 0.03; under the pillbox's firing step round its walls (STEP, its doors left clear) more
    const keep = round
      ? (u, v) => {
        const r = Math.hypot(u - cu, v - cv), door = Math.abs(v - cv) < 0.75;
        if (r < S.R - S.T - STEP.d || (r < S.R - S.T + 0.1 && door)) return 0.03;
        if (r < S.R - S.T + 0.1) return STEP.h - 0.02;
        if (Math.hypot(u - pu, v - pv) < S.pitR - S.pitT || (u > cu + S.R - 1.2 && u < pu - S.pitR + 1.2 && Math.abs(v - cv) < 0.8) || (u > cu - S.R - 1.5 && u < cu - S.R + 1 && door)) return 0.03;
        return null;
      }
      : (u, v) => {
        const door = v > 2.9 && v < 5.1, seat = (u < 1 + STEP.c || u > 7 - STEP.c) && (v < 1 + STEP.c || v > 7 - STEP.c);
        // (the pit's ready racks against its far wall and the crates in its corner: solid, the ground may rise under them)
        if (u > 13.75 && u < 14.5 && ((v > 1.85 && v < 3.15) || (v > 5.85 && v < 7.15))) return 0.72;
        if (u > 9.55 && u < 10.65 && v > 5.95 && v < 7) return 0.47;
        if ((u > 1 + STEP.d && u < 7 - STEP.d && v > 1 + STEP.d && v < 7 - STEP.d && !seat) || (u > -1.5 && u < 7.9 && door) || (u > 7.9 && u < 14.5 && v > 2 && v < 7)) return 0.03;
        if (u > 0.9 && u < 7.1 && v > 0.9 && v < 7.1) return STEP.h - 0.02;
        return null;
      };
    const i0 = Math.max(0, Math.floor((site.x0 - R + half) / cell)), i1 = Math.min(N - 1, Math.ceil((site.x1 + R + half) / cell));
    const j0 = Math.max(0, Math.floor((site.z0 - R + half) / cell)), j1 = Math.min(N - 1, Math.ceil((site.z1 + R + half) / cell));
    const free = new Map();   // (node -> how deep under the bunker it is, to the fourth: the deepest lowered first)
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const [u, v] = local(-half + i * cell, -half + j * cell), k = j * N + i;
      if (under(u, v)) { free.set(k, Math.max(0.05, depth(u, v)) ** 4); heights[k] = y0 + S.berm.h; continue; }
      const h = bermAt(kind, u, v);
      if (h > 0) heights[k] = Math.max(heights[k], y0 + h);
    }
    const pts = [];   // (the samples: [cell i, j, fx, fz])
    for (let u = -2; u <= W + 0.01; u += 0.25) for (let v = -1; v <= D + 1.01; v += 0.25) {
      const top = keep(u, v);
      if (top === null) continue;
      const [x, z] = frame(cx, cz, o, W, D)(u, v), gx = (x + half) / cell, gz = (z + half) / cell, i = Math.floor(gx), j = Math.floor(gz);
      pts.push([i, j, gx - i, gz - j, y0 + top]);
    }
    return sinkUnder(pts, free, 600);
  };
  // a hill bunker's tunnel back into the slope (BUNKER.hill.tunnel): the stairs worked out from the ground behind it (the
  // ground or its mound, whichever's higher, over its way), the ground's two rows of nodes inside its walls (its corner on
  // the grid: bunkerSite) lowered until the ground keeps under its floor, stairs and landing, and the earth over it and
  // beside it put back as columns (`cover`: [u0, v0, u1, v1, top at each corner u0v0 u1v0 u0v1 u1v1, foot], over y0,
  // drawn by the client) where it came down -> { exit, top, steps, low, cover } or null where no stairs reach the ground
  const digTunnel = (site, y0) => {
    const { cx, cz, o, W, D } = site, T = BUNKER.hill.tunnel, P = frame(cx, cz, o, W, D), [va, vb] = T.w;
    const hAt = (hs, x, z) => {
      const gx = (x + half) / cell, gz = (z + half) / cell, i = Math.floor(gx), j = Math.floor(gz), fx = gx - i, fz = gz - j, k = j * N + i;
      return fx + fz <= 1 ? hs[k] * (1 - fx - fz) + hs[k + 1] * fx + hs[k + N] * fz : hs[k + N + 1] * (fx + fz - 1) + hs[k + N] * (1 - fx) + hs[k + 1] * (1 - fz);
    };
    const was = heights.slice();
    const orig = (u, v) => hAt(was, ...P(u, v)), surf = (u, v) => Math.max(orig(u, v), y0 + moundAt(u, v));
    // the stairs: each [u0, u1, its top]; the floor's top along the way (floorAt)
    const steps = [];
    let u = -T.flat, top = y0 + 0.05;
    for (;;) {
      const s = Math.max(surf(u - 1, va + 0.2), surf(u - 1, (va + vb) / 2), surf(u - 1, vb - 0.2), surf(u - 0.3, (va + vb) / 2));
      if (top >= s - 0.15) break;
      if (steps.length >= T.most) return null;
      top += T.rise; steps.push([u - T.tread, u, top]); u -= T.tread;
    }
    const exit = u, end = exit - T.land;
    const floorAt = (q) => q >= -T.flat ? y0 + 0.05 : q <= exit ? top : steps.find(([a, b]) => q >= a - 1e-6 && q <= b + 1e-6)[2];
    // the ground's nodes inside its walls (free) and the samples it must keep under: its floor, the landing and a metre on
    const free = new Map(), pts = [];
    for (let uu = end - 2.5; uu <= 0.5; uu += 0.25) for (let vv = va - T.wall + 0.05; vv <= vb + T.wall - 0.05; vv += 0.25) {
      const [x, z] = P(uu, vv), gx = (x + half) / cell, gz = (z + half) / cell;
      if (Math.abs(gx - Math.round(gx)) < 0.02 && Math.abs(gz - Math.round(gz)) < 0.02) free.set(Math.round(gz) * N + Math.round(gx), 0);
    }
    for (let uu = end - 1; uu <= 0.01; uu += 0.25) for (let vv = va + 0.05; vv <= vb - 0.04; vv += 0.25) {
      const [x, z] = P(uu, vv), gx = (x + half) / cell, gz = (z + half) / cell, i = Math.floor(gx), j = Math.floor(gz);
      pts.push([i, j, gx - i, gz - j, floorAt(Math.max(uu, end)) - 0.03]);
    }
    const low = sinkUnder(pts, free, 200);
    // the earth put back: strips along v beside its walls, and over its roof (from the roof up), a metre along u at a time
    const now = (uu, vv) => hAt(heights, ...P(uu, vv)), cover = [];
    const fl = (q) => q >= -T.flat ? y0 + 0.05 : steps.find(([a, b]) => q >= a - 1e-6 && q <= b + 1e-6)?.[2] ?? top;
    const roofTop = (q) => Math.max(fl(q), fl(q - 0.5), fl(q - 1.1)) + T.head + T.slab;   // (over the floor a metre on up the stairs: headroom stepping up them)
    const strips = [[-0.5, 0.8], [0.8, 1.6], [1.6, va - T.wall], [va - T.wall, vb + T.wall], [vb + T.wall, 6.4], [6.4, 7.2], [7.2, 8.5]];
    for (let u0 = Math.floor(end) - 4; u0 < 0; u0++) for (const [v0, v1] of strips) {
      const u1 = u0 + 1, over = v0 === va - T.wall, roofed = over && u0 >= exit - 1e-6;
      if (over && !roofed) continue;   // (the open landing)
      const corners = [[u0, v0], [u1, v0], [u0, v1], [u1, v1]], tops = corners.map(([a, b]) => surf(a, b));
      let foot;
      if (over) foot = Math.max(roofTop(u0 + 0.5), roofTop(Math.min(-1e-3, u1 - 0.01)));
      else {
        const lowNow = Math.min(...corners.map(([a, b]) => now(a, b)), now(u0 + 0.5, (v0 + v1) / 2));
        if (Math.max(...corners.map(([a, b]) => orig(a, b) - now(a, b))) < 0.05) continue;   // (the ground as it was)
        foot = lowNow - 0.1;
      }
      if (Math.min(...tops) < foot + 0.1) continue;
      cover.push([u0, v0, u1, v1, ...tops.map((t) => Math.round((t - y0) * 100) / 100), Math.round((foot - y0) * 100) / 100]);
    }
    return { exit, top: top - y0, steps: steps.map(([a, b, t]) => [a, b, t - y0]), low, cover, floorAt, roofTop };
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
    const y0 = levelSite(site, site.floor), g = Math.min(site.lo, kind === 'hill' ? Infinity : shapeBank(site, y0)) - 0.35;   // (its walls down past the lowest ground under them)
    const tunnel = kind === 'hill' ? digTunnel(site, y0) : null;
    // its concrete (hp: STRIKE.bunkerHp.block) breaks as a building's does, but only to bombs (bombOnly: ground explosives
    // and bullets never touch it, shared/map.js damageBoxesInRadius); its floors, racks, a hill bunker's mound, tunnel and
    // buried back stay. own: those blocks, the bunker's health (game.js checkBunkers) and what the client's dressing hangs off
    const own = [], HP = STRIKE.bunkerHp.block;
    const B = (u0, v0, u1, v1, ya, yb, kind, ghost, hp = 0) => {
      const [xa, za] = P(u0, v0), [xb, zb] = P(u1, v1), id = add(xa, ya, za, xb, yb, zb, kind, hp, 'bunker');
      if (ghost) data.boxes[id].ghost = true;   // (drawn by the client: main.js writeBunker)
      if (hp > 0) { data.boxes[id].bombOnly = true; own.push(id); }
      return id;
    };
    let gu, gv, fu, fv, inner = 8, outer = 14, turret = -1;
    if (kind === 'round') {
      // a round pillbox and pit, their walls as rows of boxes across v (BUNKER.round.row m each, laid from the middle out:
      // each row's box inside the wall's curve - its outer end at the row's middle, its inner where the row is nearest the
      // middle - so a soldier meets the wall about where it's drawn)
      const S = BUNKER.round, [cu, cv] = S.c, rows = Math.ceil((S.R + 0.5) / S.row);
      // ring(cu, cv, Ro, Ri, courses, door): courses [[ya, yb], ...]; door(j, side) -> the courses at a door's row on that
      // side (-1 toward u 0, +1 the other), or null for the ring's own
      const ring = (u, v, Ro, Ri, courses, door, ghost = true, hp = 0) => {
        for (let j = -rows; j < rows; j++) {
          const v0 = j * S.row, v1 = v0 + S.row, mid = Math.abs(v0 + S.row / 2), near = Math.min(Math.abs(v0), Math.abs(v1));
          if (mid >= Ro) continue;
          const xo = Math.sqrt(Ro * Ro - mid * mid);
          const spans = near < Ri ? [[-xo, -Math.sqrt(Ri * Ri - near * near), -1], [Math.sqrt(Ri * Ri - near * near), xo, 1]] : [[-xo, xo, 0]];
          for (const [a, b, side] of spans) {
            if (b - a < 0.05) continue;
            for (const [ya, yb] of (side && door(j, side)) || courses) B(u + a, v + v0, u + b, v + v1, ya, yb, ghost ? KIND.WALL : KIND.FLOOR, ghost, hp);
          }
        }
      };
      const isDoor = (j) => (j + 0.5) * S.row > -S.door && (j + 0.5) * S.row < S.door;
      ring(cu, cv, S.R, S.R - S.T, [[g, y0 + 1.6], [y0 + 1.95, y0 + S.H]], (j) => isDoor(j) ? [[y0 + 2.15, y0 + S.H]] : null, true, HP);   // (a slit all round under the roof; a door at either end)
      ring(cu, cv, S.R + 0.3, -1, [[y0 + S.H, y0 + S.H + 0.7]], () => null, true, HP);   // the roof slab
      ring(cu, cv, S.R - 0.6, -1, [[y0 + S.H + 0.7, y0 + S.H + 1.3]], () => null, true, HP);   // (its dome, the lower part)
      ring(cu, cv, S.R - 2.2, -1, [[y0 + S.H + 1.3, y0 + S.H + 1.8]], () => null, true, HP);   // (and its crown)
      B(cu - 0.3, cv - 0.3, cu + 0.3, cv + 0.3, g, y0 + S.H, KIND.WALL, true, HP);   // (the column under the dome)
      const [pu, pv] = S.pit;
      ring(pu, pv, S.pitR, S.pitR - S.pitT, [[g, y0 + 1.1]], (j, side) => side < 0 && isDoor(j) ? [] : null, true, HP);   // the pit, open toward the pillbox
      // floors over the ground lowered under it (shapeBank): the pillbox's and the pit's as discs of rows, their stepped
      // edges inside the walls, and the way between
      const disc = (u, v, Rr) => {
        for (let y = -Rr; y < Rr - 1e-6; y += 0.5) {
          const far = Math.max(Math.abs(y), Math.abs(y + 0.5)), xo = Math.sqrt(Math.max(0, Rr * Rr - far * far));
          if (xo > 0.05) B(u - xo, v + y, u + xo, v + y + 0.5, g, y0 + 0.05, KIND.FLOOR);
        }
      };
      disc(cu, cv, S.R - 0.25); disc(pu, pv, S.pitR - 0.15);
      ring(cu, cv, S.R - S.T + 0.05, S.R - S.T - STEP.d, [[g, y0 + STEP.h]], (j) => isDoor(j) ? [] : null, false);   // (the firing step, clear of its doors)
      B(cu + S.R - 1.5, cv - 1, pu - S.pitR + 1.5, cv + 1, g, y0 + 0.05, KIND.FLOOR);
      [gu, gv] = S.pit; [fu, fv] = S.flag; inner = 9; outer = 15;
    } else {
      // pillbox: u 0..8, v 0..8 (its front at u 0; a hill bunker's back, into the slope), walls of 2 m pieces, a slit along
      // the top course
      const H = 2.6, T = 1, hill = kind === 'hill', hp = (u) => hill && u < BUNKER.hill.buried ? 0 : HP;   // (a hill bunker's back, under its mound, stands)
      const run = (u0, v0, u1, v1, gap) => {   // a wall along u or v, T thick, a door gap [from, to] along it; the slit: a 0.35 m gap under the roof except at the corners
        const alongU = Math.abs(u1 - u0) > 0.1, L = alongU ? u1 - u0 : v1 - v0;
        for (let s0 = 0; s0 < L - 0.01; s0 += 2) {
          const s1 = Math.min(L, s0 + 2), mid = (s0 + s1) / 2;
          if (gap && mid > gap[0] && mid < gap[1]) { const [ua, va] = alongU ? [u0 + s0, v0] : [u0, v0 + s0], [ub, vb] = alongU ? [u0 + s1, v0 + T] : [u0 + T, v0 + s1]; B(ua, va, ub, vb, y0 + 2.1, y0 + H, KIND.WALL, false, hp((ua + ub) / 2)); continue; }   // (the lintel over the door)
          const corner = s0 < 0.5 || s1 > L - 0.5;
          const [ua, va] = alongU ? [u0 + s0, v0] : [u0, v0 + s0], [ub, vb] = alongU ? [u0 + s1, v0 + T] : [u0 + T, v0 + s1];
          B(ua, va, ub, vb, g, y0 + (corner ? H : 1.55), KIND.WALL, false, hp((ua + ub) / 2));
          if (!corner) B(ua, va, ub, vb, y0 + 1.9, y0 + H, KIND.WALL, false, hp((ua + ub) / 2));
        }
      };
      run(0, 0, 8, 0); run(0, 8 - T, 8, 8 - T);
      run(0, T, 0, 8 - T, hill && !tunnel ? null : [2.2, 3.8]);   // the front door (toward the base; a hill bunker's at its back, into its tunnel - none without one)
      run(8 - T, T, 8 - T, 8 - T, [2.2, 3.8]);   // the door to the pit
      for (let i = 0; i < 4; i++) for (let k = 0; k < 4; k++) {   // the roof slab, a hand's width over the walls: in 2.15 m panels, as a house's roof is
        const u0 = -0.3 + i * 2.15, v0 = -0.3 + k * 2.15;
        B(u0, v0, u0 + 2.15, v0 + 2.15, y0 + H, y0 + H + 0.7, KIND.ROOF, false, hp(u0 + 1.075));
      }
      B(0.5, 0.5, 7.5, 7.5, g, y0 + 0.05, KIND.FLOOR);
      for (const [u0, v0, u1, v1] of [[1, 1, 7, 1 + STEP.d], [1, 7 - STEP.d, 7, 7], [1, 1 + STEP.d, 1 + STEP.d, 3], [1, 5, 1 + STEP.d, 7 - STEP.d], [7 - STEP.d, 1 + STEP.d, 7, 3], [7 - STEP.d, 5, 7, 7 - STEP.d]]) {   // (the doors: v 3..5)
        if (hill && !tunnel && u0 === 1 && u1 === 1 + STEP.d) { B(u0, v0 === 5 ? 3 : v0, u1, v1, g, y0 + STEP.h, KIND.FLOOR); continue; }   // (a hill bunker with no tunnel has no door at its back)
        B(u0, v0, u1, v1, g, y0 + STEP.h, KIND.FLOOR);   // the firing step round its walls, clear of its doors
      }
      for (const u0 of [1, 7 - STEP.c]) for (const v0 of [1, 7 - STEP.c]) B(u0, v0, u0 + STEP.c, v0 + STEP.c, g, y0 + STEP.h, KIND.FLOOR);   // (a seat in each corner)
      // the pit's ready racks and the crates in its corner (drawn by the client: main.js writeBunker) made solid
      for (const v of [2.5, 6.5]) B(13.8, v - 0.6, 14.4, v + 0.6, g, y0 + 0.75, KIND.WALL, true);
      B(9.7, 6.0, 10.6, 6.85, g, y0 + 0.5, KIND.WALL, true);
      B(7.5, 1.8, 14.7, 7.2, g, y0 + 0.05, KIND.FLOOR);   // (the pit's floor and the way to it: the ground under them lowered, shapeBank)
      // the gun pit: u 9..15, v 1.5..7.5, 1.1 m walls, open toward the pillbox (a hill bunker's at its far end too: its way in)
      const far = hill ? [[14.4, 2.1, 15, 3.6], [14.4, 5.4, 15, 6.9]] : [[14.4, 2.1, 15, 6.9]];
      for (const [u0, v0, u1, v1] of [[9, 1.5, 15, 2.1], [9, 6.9, 15, 7.5], ...far, [9, 2.1, 9.6, 3.6], [9, 5.4, 9.6, 6.9]]) {   // (in 2 m pieces)
        const n = Math.max(1, Math.round(Math.max(u1 - u0, v1 - v0) / 2)), along = u1 - u0 > v1 - v0;
        for (let k = 0; k < n; k++) along ? B(u0 + (u1 - u0) * k / n, v0, u0 + (u1 - u0) * (k + 1) / n, v1, g, y0 + 1.1, KIND.WALL, false, HP)
          : B(u0, v0 + (v1 - v0) * k / n, u1, v0 + (v1 - v0) * (k + 1) / n, g, y0 + 1.1, KIND.WALL, false, HP);
      }
      if (hill) {
        // the earth heaped over its back and sides (BUNKER.hill.mound, drawn by the client): columns of cell m, each up to
        // the mound's lowest over it - over the pillbox from its roof up, nowhere inside it
        const C = BUNKER.hill.cell, M = BUNKER.hill.mound, TN = BUNKER.hill.tunnel;
        for (let v = Math.floor(M.v - M.rv); v < M.v + M.rv; v += C) {
          let run0 = null, runH = 0, runRoof = false;
          const flush = (u) => { if (run0 !== null) B(run0, v, u, v + C, runRoof ? y0 + H + 0.7 : g, y0 + runH, KIND.WALL, true); run0 = null; };
          for (let u = Math.floor(M.u - M.ru); u < 9; u += C) {
            const h = Math.floor(Math.min(moundAt(u, v), moundAt(u + C, v), moundAt(u, v + C), moundAt(u + C, v + C)) * 4) / 4;
            const mu = u + C / 2, mv = v + C / 2, roof = mu > -0.3 && mu < 8.3 && mv > -0.3 && mv < 8.3;
            const dug = tunnel && u < 0 && u + C > tunnel.exit - TN.land - 4 && v + C > TN.w[0] - TN.wall - 1e-6 && v < TN.w[1] + TN.wall + 1e-6;   // (over the tunnel: its cover instead)
            const keep = !dug && (roof ? h > H + 0.85 : h > 0.3);
            if (!keep || run0 === null || h !== runH || roof !== runRoof) { flush(u); if (keep) { run0 = u; runH = h; runRoof = roof; } }
          }
          flush(9);
        }
        if (tunnel) {
          // its tunnel: the walls either side, the floor, its stairs and their roof, a landing out onto the hillside with
          // walls holding the ground back; the earth over and beside it (ghost: drawn by the client)
          const [va, vb] = TN.w, gt = Math.min(g, tunnel.low) - 0.35, end = tunnel.exit - TN.land;
          B(-TN.flat, va, 0, vb, gt, y0 + 0.05, KIND.FLOOR);
          for (const [a, b, t] of tunnel.steps) B(a, va, b, vb, gt, y0 + t, KIND.FLOOR);
          B(end, va, tunnel.exit, vb, gt, y0 + tunnel.top, KIND.FLOOR);
          const segs = [[-1.2, 0], [-TN.flat, -1.2]];
          for (let k = 0; k < tunnel.steps.length; k += 2) segs.push([tunnel.steps[Math.min(k + 1, tunnel.steps.length - 1)][0], tunnel.steps[k][1]]);
          for (const [a, b] of segs) {
            const r = tunnel.roofTop((a + b) / 2), hi = Math.max(r, tunnel.roofTop(a + 0.01));
            B(a, va, b, vb, hi - TN.slab, hi, KIND.ROOF);
            for (const [w0, w1] of [[va - TN.wall, va], [vb, vb + TN.wall]]) B(a, w0, b, w1, gt, hi, KIND.WALL);
          }
          for (const [w0, w1] of [[va - TN.wall, va], [vb, vb + TN.wall]]) {   // (the landing's: up to the ground beside it, a parapet at least)
            let hi = y0 + tunnel.top + 0.9;
            for (let q = end; q <= tunnel.exit; q += 0.35) hi = Math.max(hi, map.heightAt(...P(q, (w0 + w1) / 2)) + 0.1);
            B(end, w0, tunnel.exit, w1, gt, hi, KIND.WALL);
          }
          for (const [u0, v0, u1, v1, , , , , foot] of tunnel.cover) {
            const c = tunnel.cover.find((q) => q[0] === u0 && q[1] === v0), top = Math.floor(Math.min(c[4], c[5], c[6], c[7]) * 4) / 4;
            if (top > foot + 0.05) B(u0, v0, u1, v1, y0 + foot, y0 + top, KIND.WALL, true);
          }
        }
      }
      if (hill) turret = B(HFLAK_AT[0] - 1.3, HFLAK_AT[1] - 1.3, HFLAK_AT[0] + 1.3, HFLAK_AT[1] + 1.3, y0 + H + 0.7, y0 + H + 2.3, KIND.WALL, true, hp(HFLAK_AT[0]) ? HP : 0);   // (its heavy flak's turret, solid: main.js draws it; it falls with the roof under it)
      gu = 12; gv = 4.5; fu = 8.5; fv = 0.6;
    }
    const [gx, gz] = P(gu, gv), [px, pz] = P(fu, fv), [ox, oz] = P(W, gv);
    // its flag: the pole between the pillbox and the pit, the capture ring round both
    const fy = y0;   // (the ground levelled: levelSite)
    const baseId = add(px - 0.72, fy - 3, pz - 0.72, px + 0.72, fy + 0.5, pz + 0.72, KIND.POLE, 0);
    const poleId = add(px - 0.08, fy + 0.5, pz - 0.08, px + 0.08, fy + 8.6, pz + 0.08, KIND.POLE, 0);
    flags.push({ name: 'ABCDEF'[flags.length], x: px, z: pz, title: 'AA Bunker', approach: null, inner, outer, id: flags.length, y: fy, radius: FLAG.radius, baseId, poleId, bunker: true });
    data.vehicleSpawns.push({ team, type: 13, x: gx, z: gz, yaw: Math.atan2(-(ox - gx), -(oz - gz)), flag: flags.length - 1 });
    if (kind === 'hill') {
      // its heavy flak (VDEF[14]): the turret on the pillbox's roof, clear of the mound over its back, facing the pit (local
      // right: +v, so its gunner's post - seat 0 - stands inside under it, off the way through); the way in to the post for
      // a bot (via): in at the pit's far end, through the pit, between the pit and the pillbox, in at the pit door
      const [hx, hz] = P(HFLAK_AT[0], HFLAK_AT[1]), [fx2, fz2] = P(HFLAK_AT[0] + 1, HFLAK_AT[1]);
      data.vehicleSpawns.push({ team, type: 14, x: hx, z: hz, y: y0 + 3.3, yaw: Math.atan2(-(fx2 - hx), -(fz2 - hz)), flag: flags.length - 1,
        via: [[16.5, 4.5], [12, 4.5], [8.5, 4], [6.4, 4]].map(([u, v]) => P(u, v)) });
    }
    bunkers.push({ kind, cx: site.cx, cz: site.cz, o: site.o, y0, g, flag: flags.length - 1, boxes: own, ...(turret >= 0 ? { turret } : {}), ...(tunnel ? { tunnel: { exit: tunnel.exit, top: tunnel.top, steps: tunnel.steps, cover: tunnel.cover } } : {}) });   // (the client dresses it: main.js drawBunkers)
    // trees, bushes and loose props off it (and a hill bunker's mound), as a target's - and every tree whose crown could
    // hang over its gun pit, so the gun has the sky (STRIKE.bunkerSky m round the gun, past its crown's reach)
    const [rx0, rz0, rx1, rz1] = site.room;
    // (and thinned past that, every other tree to bunkerThin m, from the middle of the bunker: open sky over it all)
    const mx = (rx0 + rx1) / 2, mz = (rz0 + rz1) / 2;
    const on = (q) => (q.x > rx0 - 1.5 && q.x < rx1 + 1.5 && q.z > rz0 - 1.5 && q.z < rz1 + 1.5) || (q.r !== undefined && (Math.hypot(q.x - gx, q.z - gz) < STRIKE.bunkerSky + (q.r || 2) || Math.hypot(q.x - mx, q.z - mz) < STRIKE.bunkerSky + 4 || (Math.hypot(q.x - mx, q.z - mz) < STRIKE.bunkerThin && ((Math.round(q.x * 7 + q.z * 13) & 1) === 0))));
    clearAway(on, rx0, rz0, rx1, rz1);
  }
  if (flags.length) { for (const f of oldFlags) for (const id of [f.baseId, f.poleId]) if (id >= 0) data.dormant.push(id); data.flags = flags; }
  else data.flags = oldFlags;
  data.base = { team, x: hq.x, z: hq.z, targets, bunkers };
  // the map's own trenches, shell holes and rock in its way go, and those by the bunkers: their gun nests, tank and jeep want that ground (vehicle-spots.js)
  const off = (q, r) => bunkers.every((b) => Math.hypot(q.x - b.cx, q.z - b.cz) > 30 + r) && targets.every((t) => Math.hypot(q.x - t.x, q.z - t.z) > Math.hypot(t.w, t.d) / 2 + 6 + r), W = data.earthworks;
  if (W) { W.trenches = W.trenches.filter((t) => off(t, t.bays ? 4 * t.bays + 4 : t.len / 2)); W.holes = W.holes.filter((h) => off(h, h.r)); if (!W.trenches.length && !W.holes.length) delete data.earthworks; }
  if (data.outcrops) { data.outcrops = data.outcrops.filter((o) => off(o, 8)); if (!data.outcrops.length) delete data.outcrops; }
  if (data.walls) { data.walls = data.walls.filter((w) => off(w, w.len / 2)); if (!data.walls.length) delete data.walls; }
  return data;
}
