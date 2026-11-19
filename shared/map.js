// Deterministic procedural battlefield. Server and client both call createMap(seed)
// and get bit-identical terrain + destructible structures.
import { fbm, mulberry32, smoothstep, lerp, clamp, rayAABB } from './math.js';
import { FLAG } from './constants.js';

export const MAP_SIZE = 400;
export const MAP_RES = 160;
export const CELL = MAP_SIZE / MAP_RES;
export const HALF = MAP_SIZE / 2;
export const WATER_LEVEL = 0;
export const PLAY_BOUND = 188;

export const KIND = { WALL: 0, ROOF: 1, CRATE: 2, SANDBAG: 3, TRUNK: 5, AMMO: 6, FLOOR: 7, SLAB: 8, POLE: 9, PROP: 10, BRIDGE: 11, GLASS: 12, FENCE: 13 };   // FENCE: vehicle-only colliders (not in the spatial hash)
export const BRIDGE_CLEAR = 2.3;   // bridge decks arch to at least this height above the water mid-span
export const BRIDGE_DECK = 0.5;    // deck section thickness (thick enough that stepped neighbours still overlap)
export const ROAD_HALF = 1.9;   // dirt road half width (m)
export const BRIDGE_HALF = ROAD_HALF + 1.3;   // bridge deck half width: two lanes plus a walkway each side

const HASH_CELL = 4;
const HASH_DIM = Math.ceil(MAP_SIZE / HASH_CELL);

export function createMap(seed = 1337) {
  const rng = mulberry32(seed);
  const N = MAP_RES + 1;
  const heights = new Float32Array(N * N);

  const riverX = (z) => 32 + 14 * Math.sin(z * 0.018) + 6 * Math.sin(z * 0.047 + 1.3);
  const rawHeight = (x, z) => {
    let h = (fbm(x * 0.0075 + 13.1, z * 0.0075 - 7.7, seed, 5) - 0.42) * 34 + 5;
    h += (fbm(x * 0.035, z * 0.035, seed + 7, 3) - 0.5) * 3.5;
    const rd = Math.abs(x - riverX(z));
    h = lerp(h, -1.1, smoothstep(20, 7, rd));
    if (h < -1.4) h = -1.4 + (h + 1.4) * 0.1;
    const e = Math.max(Math.abs(x), Math.abs(z)) / HALF;
    h += smoothstep(0.86, 1.0, e) * 42 * (0.6 + 0.4 * fbm(x * 0.02, z * 0.02, seed + 3, 3));
    return h;
  };

  const flags = [
    { id: 0, name: 'A', x: -100, z: -48 },
    { id: 1, name: 'B', x: -58, z: 66 },
    { id: 2, name: 'C', x: -6, z: -2 },
    { id: 3, name: 'D', x: 72, z: -62 },
    { id: 4, name: 'E', x: 104, z: 58 },
  ];
  const hqs = [{ x: -150, z: 0 }, { x: 150, z: 0 }];

  const sites = [];
  for (const f of flags) { f.y = Math.max(rawHeight(f.x, f.z), 2.2); f.radius = FLAG.radius; sites.push({ x: f.x, z: f.z, y: f.y, inner: 29, outer: 42 }); }
  for (const h of hqs) { h.y = Math.max(rawHeight(h.x, h.z), 3); sites.push({ x: h.x, z: h.z, y: h.y, inner: 20, outer: 32 }); }

  const finalHeight = (x, z) => {
    let h = rawHeight(x, z);
    for (const s of sites) {
      const d = Math.hypot(x - s.x, z - s.z);
      if (d < s.outer) h = lerp(h, s.y, smoothstep(s.outer, s.inner, d));
    }
    return h;
  };

  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    heights[j * N + i] = finalHeight(-HALF + i * CELL, -HALF + j * CELL);
  }

  const heightAt = (x, z) => {
    const gx = clamp((x + HALF) / CELL, 0, MAP_RES - 1e-4), gz = clamp((z + HALF) / CELL, 0, MAP_RES - 1e-4);
    const i = Math.floor(gx), j = Math.floor(gz);
    const fx = gx - i, fz = gz - j;
    const h00 = heights[j * N + i], h10 = heights[j * N + i + 1];
    const h01 = heights[(j + 1) * N + i], h11 = heights[(j + 1) * N + i + 1];
    if (fx + fz <= 1) return h00 + (h10 - h00) * fx + (h01 - h00) * fz;
    return h11 + (h01 - h11) * (1 - fx) + (h10 - h11) * (1 - fz);
  };
  const normalAt = (x, z, out = [0, 1, 0]) => {
    const e = CELL * 0.5;
    const dx = heightAt(x + e, z) - heightAt(x - e, z);
    const dz = heightAt(x, z + e) - heightAt(x, z - e);
    const l = Math.hypot(dx, 2 * e, dz);
    out[0] = -dx / l; out[1] = (2 * e) / l; out[2] = -dz / l;
    return out;
  };

  // ---------- Structures ----------
  const boxes = [];
  const buildings = [];
  const addBox = (minx, miny, minz, maxx, maxy, maxz, kind, hp, building = -1, color = null) => {
    const id = boxes.length;
    boxes.push({ id, min: [minx, miny, minz], max: [maxx, maxy, maxz], kind, hp, maxHp: hp, destructible: hp > 0, building, color });
    return id;
  };

  const rects = []; // occupied footprints for placement checks
  const overlaps = (x0, z0, x1, z1, m) => rects.some((r) => x0 - m < r[2] && x1 + m > r[0] && z0 - m < r[3] && z1 + m > r[1]);

  const bridges = [];   // filled while the roads are laid out
  // ---------- Dirt roads ----------
  // Curved tracks linking the HQs and flags (drawn by the terrain shader); buildings, trees and props keep off them.
  const prng = mulberry32((seed ^ 0x2f6e2b1) >>> 0);   // stream for roads, props & dressing
  const roads = [];
  const roadGrid = new Map();   // 8 m cells -> sample points, for fast distance queries
  const rgKey = (x, z) => (Math.floor(x / 8) + 64) * 256 + Math.floor(z / 8) + 64;
  const roadDist = (x, z) => {
    let best = Infinity;
    const cx = Math.floor(x / 8), cz = Math.floor(z / 8);
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      const cell = roadGrid.get((cx + dx + 64) * 256 + cz + dz + 64);
      if (cell) for (const q of cell) { const d = Math.hypot(q[0] - x, q[1] - z); if (d < best) best = d; }
    }
    return best;
  };
  const nearRoad = (x, z, m) => roadDist(x, z) < ROAD_HALF + m;
  const rectNearRoad = (x0, z0, x1, z1, m) => {
    for (let x = x0; x <= x1 + 0.01; x += Math.max(1, (x1 - x0) / 4)) for (let z = z0; z <= z1 + 0.01; z += Math.max(1, (z1 - z0) / 4)) if (nearRoad(x, z, m)) return true;
    return false;
  };
  {
    const P = { A: flags[0], B: flags[1], C: flags[2], D: flags[3], E: flags[4], H0: hqs[0], H1: hqs[1] };
    for (const [a, b] of [['H0', 'A'], ['H0', 'B'], ['A', 'C'], ['B', 'C'], ['C', 'D'], ['C', 'E'], ['D', 'H1'], ['E', 'H1'], ['A', 'B'], ['D', 'E']]) {
      const p = P[a], q = P[b], L = Math.hypot(q.x - p.x, q.z - p.z), nx = -(q.z - p.z) / L, nz = (q.x - p.x) / L;
      const ctrl = [[p.x, p.z]];
      for (const t of [0.33, 0.66]) { const o = (prng() - 0.5) * L * 0.28; ctrl.push([p.x + (q.x - p.x) * t + nx * o, p.z + (q.z - p.z) * t + nz * o]); }
      ctrl.push([q.x, q.z]);
      const pts = [];
      const cr = (a0, a1, a2, a3, t) => 0.5 * (2 * a1 + (-a0 + a2) * t + (2 * a0 - 5 * a1 + 4 * a2 - a3) * t * t + (-a0 + 3 * a1 - 3 * a2 + a3) * t * t * t);
      for (let i = 0; i < 3; i++) {
        const c0 = ctrl[Math.max(0, i - 1)], c1 = ctrl[i], c2 = ctrl[i + 1], c3 = ctrl[Math.min(3, i + 2)];
        const segL = Math.hypot(c2[0] - c1[0], c2[1] - c1[1]), n = Math.max(2, Math.ceil(segL / 2));
        for (let k = 0; k < n; k++) { const t = k / n; pts.push([cr(c0[0], c1[0], c2[0], c3[0], t), cr(c0[1], c1[1], c2[1], c3[1], t)]); }
      }
      pts.push([q.x, q.z]);
      const spans = buildBridges(pts);
      roads.push({ from: a, to: b, pts, spans });   // spans: [i0, i1] point ranges carried by a bridge (no track painted below)
      for (const pt of pts) { const k = rgKey(pt[0], pt[1]); (roadGrid.get(k) || roadGrid.set(k, []).get(k)).push(pt); }
    }
  }

  // ---------- Bridges ----------
  // Where a road dips into the river it is straightened into a timber bridge: deck sections (destructible blocks
  // sliced along the bridge's main axis so neighbours share faces and can hold each other up) on piers standing on
  // the riverbed. Vehicles drive on the decks (groundAt); knock out piers or sections and the spans drop.
  function buildBridges(pts) {
    const wet = (q) => heightAt(q[0], q[1]) < 0.5, spans = [];
    for (let i = 0; i < pts.length; i++) {
      if (!wet(pts[i])) continue;
      let i0 = i, i1 = i;
      while (i1 + 1 < pts.length && wet(pts[i1 + 1])) i1++;
      // run out to the rim on each side: keep going while the ground still climbs, so a river in a ravine is
      // spanned top to top and the road never dips down to the water
      const hAt = (k) => heightAt(pts[k][0], pts[k][1]);
      while (i0 > 0 && i - i0 < 30 && (hAt(i0) < 1.0 || hAt(i0 - 1) > hAt(i0) + 0.3)) i0--;   // steeper than ~15%: still the ravine wall
      while (i1 + 1 < pts.length && i1 - i < 50 && (hAt(i1) < 1.0 || hAt(i1 + 1) > hAt(i1) + 0.3)) i1++;
      i = i1;
      const A = pts[i0], B = pts[i1], dx = B[0] - A[0], dz = B[1] - A[1], L = Math.hypot(dx, dz);
      if (L < 4) continue;
      for (let k = i0 + 1; k < i1; k++) { const t = (k - i0) / (i1 - i0); pts[k] = [A[0] + dx * t, A[1] + dz * t]; }   // straight span
      const alongX = Math.abs(dx) >= Math.abs(dz);
      const ua = alongX ? A[0] : A[1], ub = alongX ? B[0] : B[1], va = alongX ? A[1] : A[0], vb = alongX ? B[1] : B[0];
      const slope = (vb - va) / (ub - ua), half = BRIDGE_HALF * Math.hypot(1, slope);
      // deck line: bank to bank, arched so the middle clears the water by >= BRIDGE_CLEAR, with every step between
      // neighbouring sections small enough to walk/drive up: enough (shorter) sections that a climbing span rises
      // <= 0.25 m per section
      const hA = heightAt(A[0], A[1]) + 0.05, hB = heightAt(B[0], B[1]) + 0.05;
      const n = Math.max(2, Math.ceil(Math.abs(ub - ua) / 1.5), Math.ceil(Math.abs(hB - hA) / 0.25)), step = (ub - ua) / n;
      const arch = Math.max(0, BRIDGE_CLEAR - (hA + hB) / 2);
      const tops = [];
      for (let k = 0; k < n; k++) { const t = (k + 0.5) / n; tops.push(hA + (hB - hA) * t + arch * Math.sin(Math.PI * t)); }
      for (let pass = 0; pass < 30; pass++) for (let k = 1; k < n; k++) {   // cap the step between sections
        const d = tops[k] - tops[k - 1];
        if (Math.abs(d) > 0.3) { const mid = (tops[k] + tops[k - 1]) / 2; tops[k] = mid + Math.sign(d) * 0.15; tops[k - 1] = mid - Math.sign(d) * 0.15; }
      }
      // section boundary heights: the banks at the ends, halfway between neighbouring sections inside
      const edge = [hA, ...tops.slice(1).map((t, k) => (tops[k] + t) / 2), hB];
      const bridge = { a: A, b: B, deck: [], piers: [], tops, edge };
      spans.push([i0, i1]);
      for (let k = 0; k < n; k++) {
        const u0 = ua + step * k, u1 = u0 + step, um = (u0 + u1) / 2, vm = va + slope * (um - ua);
        const vlo = vm - half - Math.abs(slope * step) / 2, vhi = vm + half + Math.abs(slope * step) / 2;
        const [x0, x1, z0, z1] = alongX ? [Math.min(u0, u1), Math.max(u0, u1), vlo, vhi] : [vlo, vhi, Math.min(u0, u1), Math.max(u0, u1)];
        const ya = edge[k], yb = edge[k + 1], top = Math.max(ya, yb), low = Math.min(ya, yb);
        const id = addBox(x0, low - BRIDGE_DECK, z0, x1, top, z1, KIND.BRIDGE, 240);
        boxes[id].u = [um, vm]; boxes[id].alongX = alongX; boxes[id].k = k;
        boxes[id].ramp = { alongX, ua: u0, ub: u1, ya, yb };
        bridge.deck.push(id);
        // railings: solid 1 m barriers along both edges of the section (they rest on it and fall with it)
        const rt = 0.12 + Math.abs(slope * step) * 0.5, reach = BRIDGE_HALF * Math.hypot(1, slope);
        for (const sd of [-1, 1]) {
          const e = vm + sd * reach, r0 = sd < 0 ? e - 0.04 : e - rt + 0.04, r1 = r0 + rt;
          const [rx0, rx1, rz0, rz1] = alongX ? [Math.min(u0, u1), Math.max(u0, u1), r0, r1] : [r0, r1, Math.min(u0, u1), Math.max(u0, u1)];
          const rid = addBox(rx0, top, rz0, rx1, top + 1.0, rz1, KIND.BRIDGE, 80);   // rests on the section (support check)
          boxes[rid].rail = true; (boxes[id].rails || (boxes[id].rails = [])).push(rid);   // [left, right] of the heading
        }
        const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, g = heightAt(cx, cz);
        if (k % 3 === 1 && g + 0.15 < low - BRIDGE_DECK) {   // pier down to the riverbed under every third section that isn't on the bank
          const ha = 0.45, hc = 1.1;   // pier: a slab across the deck (half along, half across)
          const pid = addBox(cx - (alongX ? ha : hc), g - 0.6, cz - (alongX ? hc : ha), cx + (alongX ? ha : hc), low - BRIDGE_DECK, cz + (alongX ? hc : ha), KIND.BRIDGE, 420);
          boxes[pid].pier = true; boxes[pid].k = k; bridge.piers.push(pid);
        }
      }
      // each pier carries the section it stands under and its two neighbours: lose the pier and they come down
      for (const pid of bridge.piers) { const k = boxes[pid].k; boxes[pid].carries = bridge.deck.slice(Math.max(0, k - 1), k + 2); }
      // earth embankments at both ends: the bank is built up flush with the deck under the end section, the road ramps
      // down from it along the approach, and the fill slopes off to the sides, so the deck grows out of the ground
      // instead of standing on it as a slab. Fill only (never cuts), done here so everything placed later sees it.
      const ux = dx / L, uz = dz / L, sec = Math.abs(step) * Math.hypot(1, slope);
      for (const [E, out, top, grade] of [[A, -1, edge[0], (edge[0] - edge[1]) / sec], [B, 1, edge[n], (edge[n] - edge[n - 1]) / sec]]) {
        const T = top - 0.01, ox = ux * out, oz = uz * out;   // grade: the deck's slope carried on outward
        const rise = Math.max(0, T - heightAt(E[0] + ox * 4, E[1] + oz * 4));
        const ramp = Math.max(6, rise * 7), core = BRIDGE_HALF + 0.7, R = ramp + core + 8;
        const i0 = Math.max(0, Math.floor((E[0] - R + HALF) / CELL)), i1 = Math.min(MAP_RES, Math.ceil((E[0] + R + HALF) / CELL));
        const j0 = Math.max(0, Math.floor((E[1] - R + HALF) / CELL)), j1 = Math.min(MAP_RES, Math.ceil((E[1] + R + HALF) / CELL));
        for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
          const x = -HALF + i * CELL, z = -HALF + j * CELL, rx = x - E[0], rz = z - E[1];
          const sAlong = rx * ox + rz * oz, w = Math.abs(rx * oz - rz * ox);   // along the approach (out from the bridge), across it
          if (sAlong < -sec * 1.2) continue;                                   // over the water: leave the river alone
          // the road leaves the deck at the deck's own grade, then blends into the natural ground over the ramp
          const sa = Math.max(0, sAlong), h0 = heights[j * N + i];
          let t = T + grade * sa + (h0 - T - grade * sa) * smoothstep(0, ramp, sa);
          if (w <= core) {   // the roadbed itself: fill or trim; under the end section, tucked just below the deck
            heights[j * N + i] = sAlong >= 0 ? t : T + grade * sAlong - 0.12 * smoothstep(0, sec, -sAlong);
            continue;
          }
          t -= Math.max(0, w - core) * 0.7;                                   // embankment sides
          if (sAlong < 0) t -= Math.max(0, w - core) * 0.6;                   // and a little steeper where it meets the river
          if (t > h0) heights[j * N + i] = t;
        }
      }
      bridges.push(bridge);
    }
    return spans;
  }

  const wallTints = [[0.78, 0.74, 0.66], [0.70, 0.66, 0.60], [0.82, 0.78, 0.70], [0.66, 0.62, 0.57], [0.74, 0.70, 0.62]];

  // A curved sandbag wall: an arc of length L, radius R, its middle at (px, pz) bulging out along angle ang, with a
  // gentle wobble. Collision is a chain of short boxes along the arc (ends step down); the renderer lays the bags
  // along the true curve (bagWallPoint).
  const bagWalls = [];
  function bagWall(px, pz, y, ang, R, L, hp, seed, force = false) {
    const w = { ox: px - Math.cos(ang) * R, oz: pz - Math.sin(ang) * R, y, R, a0: ang - L / (2 * R), L, wob: 0.08 + seed * 0.1, ph: seed * 40, segs: [] };
    const pts = [];
    for (let k = 0; k <= 8; k++) { const p = bagWallPoint(w, (k / 8) * L, 0); pts.push(p); }
    const xs = pts.map((p) => p[0]), zs = pts.map((p) => p[1]);
    const bb = [Math.min(...xs) - 0.4, Math.min(...zs) - 0.4, Math.max(...xs) + 0.4, Math.max(...zs) + 0.4];
    if (!force && overlaps(bb[0], bb[1], bb[2], bb[3], 1)) return;
    const n = Math.max(3, Math.round(L / 0.8)), sl = L / n;
    for (let k = 0; k < n; k++) {
      const courses = k === 0 || k === n - 1 ? 3 : k === 1 || k === n - 2 ? 4 : 5;
      let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
      for (const t of [0, 0.5, 1]) for (const off of [-0.3, 0.3]) {
        const [x, z] = bagWallPoint(w, (k + t) * sl, off);
        x0 = Math.min(x0, x); z0 = Math.min(z0, z); x1 = Math.max(x1, x); z1 = Math.max(z1, z);
      }
      const id = addBox(x0, y, z0, x1, y + courses * 0.19, z1, KIND.SANDBAG, hp ? Math.round(hp * 1.6) : 0);
      boxes[id].bagWall = bagWalls.length;
      w.segs.push({ id, s0: k * sl, s1: (k + 1) * sl, courses });
    }
    bagWalls.push(w);
    rects.push(bb);
  }

  function makeBuilding(x0, z0, w, d, y0) {
    const bIdx = buildings.length;
    // per-building variety from its own stream, so the shared rng sequence (and the rest of the map) is unchanged
    const br = mulberry32(((seed * 2654435761) ^ ((bIdx + 1) * 0x9e3779b1)) >>> 0);
    const cr = br();
    const cond = cr < 0.3 ? 0 : cr < 0.75 ? 1 : 2;     // 0 nice, 1 weathered, 2 ruin
    const storeys = br() < 0.35 ? 2 : 1;
    const b = { id: bIdx, topIds: [], roofIds: [], wallIds: [], slabIds: [], stairIds: [], collapsed: false, x0, z0, x1: x0 + w, z1: z0 + d, y0, cond, storeys };
    buildings.push(b);
    const x1 = x0 + w, z1 = z0 + d, t = 0.4;
    const rows = [[0, 1.0], [1.0, 2.2], [2.2, 3.2]];
    if (storeys === 2) rows.push([3.2, 4.2], [4.2, 5.4], [5.4, 6.4]);
    const R = rows.length, H = rows[R - 1][1];
    const tint = wallTints[Math.floor(rng() * wallTints.length)];
    const walls = [
      { axis: 'x', a0: x0, a1: x1, c0: z0, c1: z0 + t },
      { axis: 'x', a0: x0, a1: x1, c0: z1 - t, c1: z1 },
      { axis: 'z', a0: z0 + t, a1: z1 - t, c0: x0, c1: x0 + t },
      { axis: 'z', a0: z0 + t, a1: z1 - t, c0: x1 - t, c1: x1 },
    ];
    const doorWall = Math.floor(rng() * 4);
    const doorWall2 = rng() < 0.5 ? (doorWall ^ 1) : -1;
    b.doorWalls = [doorWall, doorWall2]; b.t = t;
    // two-storey houses: the staircase runs along a wall without a door, and that wall gets no ground-floor windows
    // (the stairs would cover them)
    let stairWall = -1;
    if (storeys === 2) { const cands = [0, 1, 2, 3].filter((i) => i !== doorWall && i !== doorWall2); stairWall = cands[Math.floor(br() * cands.length)]; }
    walls.forEach((wl, wi) => {
      const len = wl.a1 - wl.a0;
      const n = Math.max(2, Math.round(len / 2));
      const cw = len / n;
      const door = (wi === doorWall || wi === doorWall2) ? 1 + Math.floor(rng() * (n - 2)) : -1;
      const win = [], win2 = [];
      for (let c = 0; c < n; c++) {
        const isCorner = c === 0 || c === n - 1;
        win.push(!isCorner && c !== door && rng() < 0.4 && wi !== stairWall);
        win2.push(storeys === 2 && !isCorner && br() < 0.5);
      }
      // every storey gets daylight: a wall long enough for a middle column has at least one window on each floor
      if (n >= 3) {
        const mids = [];
        for (let c = 1; c < n - 1; c++) mids.push(c);
        if (!win.some(Boolean) && wi !== stairWall) { const free = mids.filter((c) => c !== door); if (free.length) win[free[Math.floor(br() * free.length)]] = true; }
        if (storeys === 2 && !win2.some(Boolean)) win2[mids[Math.floor(br() * mids.length)]] = true;
      }
      // ruins: knock runs of top courses off, then make sure every lintel still has a solid column beside it
      // (a lintel that lost its neighbours comes down with everything above it), so the intact map is all supported
      const height = new Array(n).fill(R);
      const missing = (c, r) => (c === door && r < 2) || (win[c] && r === 1) || (win2[c] && r === 4);
      if (cond === 2) {
        const runs = 2 + Math.floor(br() * 2);
        for (let k = 0; k < runs; k++) {
          const ca = Math.floor(br() * n), cb = Math.min(n - 1, ca + Math.floor(br() * 3));
          const drop = 1 + Math.floor(br() * (storeys === 2 ? 4 : 2));
          for (let c = ca; c <= cb; c++) height[c] = Math.max(storeys === 2 ? 4 : 1, Math.min(height[c], R - drop - (c === ca || c === cb ? 0 : Math.floor(br() * 2))));
        }
        const solid = (c, r) => c >= 0 && c < n && height[c] > r && ![...Array(r + 1).keys()].some((rr) => missing(c, rr));
        for (let changed = true; changed;) {
          changed = false;
          for (let c = 0; c < n; c++) for (let r = 1; r < height[c]; r++) {
            if (missing(c, r) || !missing(c, r - 1) || solid(c - 1, r) || solid(c + 1, r)) continue;
            height[c] = r - 1; while (height[c] > 0 && missing(c, height[c] - 1)) height[c]--;
            changed = true; break;
          }
        }
      }
      if (door >= 0) (b.doorSpans || (b.doorSpans = [])).push([wi, wl.a0 + door * cw, wl.a0 + (door + 1) * cw]);
      for (let c = 0; c < n; c++) {
        if (win[c]) (b.winSpans || (b.winSpans = [])).push([wi, wl.a0 + c * cw, wl.a0 + (c + 1) * cw, 1]);
        if (win2[c]) (b.winSpans || (b.winSpans = [])).push([wi, wl.a0 + c * cw, wl.a0 + (c + 1) * cw, 4]);
        const colIds = [];
        for (let r = 0; r < height[c]; r++) {
          if (c === door && r < 2) continue;
          if (win[c] && r === 1) continue;
          if (win2[c] && r === 4) continue;
          const a = wl.a0 + c * cw, a2 = a + cw;
          const id = wl.axis === 'x'
            ? addBox(a, y0 + rows[r][0], wl.c0, a2, y0 + rows[r][1], wl.c1, KIND.WALL, 100, bIdx, tint)
            : addBox(wl.c0, y0 + rows[r][0], a, wl.c1, y0 + rows[r][1], a2, KIND.WALL, 100, bIdx, tint);
          b.wallIds.push(id); colIds[r] = id;
          if (r === R - 1) b.topIds.push(id);
        }
        // kept-up houses have glazed windows: a thin pane in the middle of the wall, resting on the sill block below;
        // any bullet shatters it
        if (cond === 0) for (const [has, r] of [[win[c], 1], [win2[c], 4]]) {
          if (!has || r >= height[c]) continue;
          const a = wl.a0 + c * cw, a2 = a + cw, cm = (wl.c0 + wl.c1) / 2;
          const gid = wl.axis === 'x'
            ? addBox(a, y0 + rows[r][0], cm - 0.04, a2, y0 + rows[r][1], cm + 0.04, KIND.GLASS, 4, bIdx)
            : addBox(cm - 0.04, y0 + rows[r][0], a, cm + 0.04, y0 + rows[r][1], a2, KIND.GLASS, 4, bIdx);
          boxes[gid].frameAxis = wl.axis; boxes[gid].sillId = colIds[r - 1] ?? -1;   // the frame stands while the wall under it does
          b.glassIds = b.glassIds || []; b.glassIds.push(gid);
        }
      }
    });
    if (cond !== 2) {
      const nx = Math.max(1, Math.round(w / 2)), nz = Math.max(1, Math.round(d / 2));
      for (let i = 0; i < nx; i++) for (let k = 0; k < nz; k++) {
        const ax = x0 + (w * i) / nx, bx = x0 + (w * (i + 1)) / nx;
        const az = z0 + (d * k) / nz, bz = z0 + (d * (k + 1)) / nz;
        b.roofIds.push(addBox(ax, y0 + H, az, bx, y0 + H + 0.25, bz, KIND.ROOF, 140, bIdx));
      }
    }
    // most buildings get a ground floor (indestructible; boards or tiles chosen by the renderer)
    if (storeys === 2 || ((bIdx + 1) * 2654435761 >>> 0) % 100 < 85) b.floorId = addBox(x0 + t, y0 - 0.3, z0 + t, x1 - t, y0 + 0.05, z1 - t, KIND.FLOOR, 0, bIdx);
    if (storeys === 2) {
      // staircase against a wall without a door, climbing into a hole in the upper floor
      const sw = stairWall;
      const along = sw < 2 ? 'x' : 'z';                       // stairs run along this world axis
      const u0 = (along === 'x' ? x0 : z0) + t, u1 = (along === 'x' ? x1 : z1) - t;
      const vIn = sw === 0 ? z0 + t : sw === 1 ? z1 - t : sw === 2 ? x0 + t : x1 - t;   // inner face of the stair wall
      const vs = sw === 0 || sw === 2 ? 1 : -1, sWid = 1.1;
      const v0 = Math.min(vIn, vIn + vs * sWid), v1 = Math.max(vIn, vIn + vs * sWid);
      const up = br() < 0.5 ? 1 : -1;                         // climb direction along the wall
      const steps = 7, rise = 3.4 / (steps + 1), run = 0.45;
      const s0 = up > 0 ? u0 + 0.9 : u1 - 0.9;            // room to walk onto the first step
      const box = (ua, ub, ya, yb, va, vb, kind, hp) => along === 'x'
        ? addBox(Math.min(ua, ub), ya, Math.min(va, vb), Math.max(ua, ub), yb, Math.max(va, vb), kind, hp, bIdx)
        : addBox(Math.min(va, vb), ya, Math.min(ua, ub), Math.max(va, vb), yb, Math.max(ua, ub), kind, hp, bIdx);
      { const ua = s0, ub = s0 + up * steps * run;   // stair footprint, kept clear of furniture
        b.stairRect = along === 'x' ? [Math.min(ua, ub), v0, Math.max(ua, ub), v1] : [v0, Math.min(ua, ub), v1, Math.max(ua, ub)]; b.stairWall = sw; }
      for (let k = 0; k < steps; k++) { const sid = box(s0 + up * k * run, s0 + up * (k + 1) * run, y0 + 0.05, y0 + 0.05 + rise * (k + 1), v0, v1, KIND.FLOOR, 60); boxes[sid].stair = true; b.stairIds.push(sid); }   // wooden steps: blown out one by one
      b.stair = { along, up, s0, run, rise, steps, vWall: vIn, vOpen: vIn + vs * sWid, y: y0 + 0.05 };   // for the client's drawn staircase
      const hA = s0 + up * (2 * run - 0.3), hB = s0 + up * steps * run;   // hole above the upper steps
      const h0 = Math.min(hA, hB), h1 = Math.max(hA, hB);
      // upper floor slab: tiles hanging between the walls, leaving the stair hole open
      const ys = y0 + 3.2, ye = y0 + 3.45;
      const strip = (ua, ub, va, vb) => {
        const nu = Math.max(1, Math.round((ub - ua) / 2.3)), nv = Math.max(1, Math.round((vb - va) / 2.3));
        for (let i = 0; i < nu; i++) for (let k = 0; k < nv; k++)
          b.slabIds.push(box(ua + ((ub - ua) * i) / nu, ua + ((ub - ua) * (i + 1)) / nu, ys, ye, va + ((vb - va) * k) / nv, va + ((vb - va) * (k + 1)) / nv, KIND.SLAB, 160));
      };
      const vFar = sw === 0 ? z1 - t : sw === 1 ? z0 + t : sw === 2 ? x1 - t : x0 + t;
      strip(u0, u1, Math.min(vs > 0 ? v1 : v0, vFar), Math.max(vs > 0 ? v1 : v0, vFar));
      if (h0 - u0 > 0.3) strip(u0, h0, v0, v1);
      if (u1 - h1 > 0.3) strip(h1, u1, v0, v1);
    }
    rects.push([x0, z0, x1, z1]);
  }

  // Buildings + cover around each flag
  for (const f of flags) {
    let placed = 0, tries = 0;
    const want = 3 + Math.floor(rng() * 2);
    while (placed < want && tries++ < 200) {
      const ang = rng() * Math.PI * 2, dist = 12 + rng() * 11;
      let w = 6 + 2 * Math.floor(rng() * 3), d = 6 + 2 * Math.floor(rng() * 2);
      if (rng() < 0.5) { const t = w; w = d; d = t; }
      const cx = f.x + Math.cos(ang) * dist, cz = f.z + Math.sin(ang) * dist;
      const x0 = Math.round(cx - w / 2), z0 = Math.round(cz - d / 2);
      const corners = [[x0, z0], [x0 + w, z0], [x0, z0 + d], [x0 + w, z0 + d]];
      if (corners.some(([x, z]) => Math.hypot(x - f.x, z - f.z) > 27)) continue;
      // keep capture centre open
      const nx = clamp(f.x, x0, x0 + w), nz = clamp(f.z, z0, z0 + d);
      if (Math.hypot(nx - f.x, nz - f.z) < 7) continue;
      if (overlaps(x0, z0, x0 + w, z0 + d, 3)) continue;
      if (rectNearRoad(x0, z0, x0 + w, z0 + d, 1.2)) continue;   // a street runs through every town
      makeBuilding(x0, z0, w, d, f.y);
      placed++;
    }
    // sandbag arcs, curving round the flag
    for (let s = 0; s < 3; s++) {
      const ang = rng() * Math.PI * 2, dist = 7 + rng() * 4, L = 3.5 + rng() * 3, R = 3.5 + rng() * 6;
      bagWall(f.x + Math.cos(ang) * dist, f.z + Math.sin(ang) * dist, f.y, ang, R, L, 70, rng());
    }
    // crates
    for (let c = 0; c < 7; c++) {
      const ang = rng() * Math.PI * 2, dist = 5 + rng() * 20;
      const s = 1.05 + rng() * 0.3;
      const cx = f.x + Math.cos(ang) * dist, cz = f.z + Math.sin(ang) * dist;
      if (overlaps(cx - s / 2, cz - s / 2, cx + s / 2, cz + s / 2, 0.8)) continue;
      addBox(cx - s / 2, f.y, cz - s / 2, cx + s / 2, f.y + s, cz + s / 2, KIND.CRATE, 60);
      if (rng() < 0.35) addBox(cx - s / 2 + 0.1, f.y + s, cz - s / 2 + 0.1, cx + s / 2 - 0.1, f.y + 2 * s - 0.2, cz + s / 2 - 0.1, KIND.CRATE, 60);
      rects.push([cx - s / 2, cz - s / 2, cx + s / 2, cz + s / 2]);
    }
  }
  // HQ cover
  for (const h of hqs) {
    for (let s = 0; s < 4; s++) {
      const ang = (s / 4) * Math.PI * 2 + 0.4, dist = 12;
      bagWall(h.x + Math.cos(ang) * dist, h.z + Math.sin(ang) * dist, h.y, ang, 9, 4.5, 0, (s + 1) * 0.173, true);
    }
  }

  // Lamp posts in each town (lit at night)
  const lamps = [];
  for (const f of flags) {
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * Math.PI * 2 + rng() * 0.8, d = 8.5 + rng() * 3;
      const x = f.x + Math.cos(a) * d, z = f.z + Math.sin(a) * d;
      if (overlaps(x - 0.3, z - 0.3, x + 0.3, z + 0.3, 0.6)) continue;
      lamps.push({ x, y: f.y, z, boxId: addBox(x - 0.07, f.y, z - 0.07, x + 0.07, f.y + 4.2, z + 0.07, KIND.TRUNK, 0) });
      rects.push([x - 0.3, z - 0.3, x + 0.3, z + 0.3]);
    }
  }
  // flagpoles are solid (drawn by the client): concrete plinth (its footing runs 3 m down, so craters can't undercut
  // it) you can step onto, and the pole itself
  for (const f of flags) {
    f.baseId = addBox(f.x - 0.72, f.y - 3, f.z - 0.72, f.x + 0.72, f.y + 0.5, f.z + 0.72, KIND.POLE, 0);
    f.poleId = addBox(f.x - 0.08, f.y + 0.5, f.z - 0.08, f.x + 0.08, f.y + 8.6, f.z + 0.08, KIND.POLE, 0);
  }

  // Ammo crates: two at every flag, two at each HQ (own RNG so the rest of the layout is unchanged).
  // Indestructible, low cover; standing next to one resupplies (see stepPlayer).
  const ammo = [];
  const arng = mulberry32((seed ^ 0x5bd1e995) >>> 0);
  const placeAmmo = (cx, cz, y, dMin, dMax) => {
    for (let tries = 0; tries < 40; tries++) {
      const a = arng() * Math.PI * 2, d = dMin + arng() * (dMax - dMin);
      const x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
      const along = arng() < 0.5, hx = along ? 0.5 : 0.3, hz = along ? 0.3 : 0.5;
      if (overlaps(x - hx, z - hz, x + hx, z + hz, 1.2)) continue;
      ammo.push({ x, y, z, boxId: addBox(x - hx, y, z - hz, x + hx, y + 0.55, z + hz, KIND.AMMO, 0) });
      rects.push([x - hx, z - hz, x + hx, z + hz]);
      return;
    }
  };
  for (const f of flags) for (let k = 0; k < 2; k++) placeAmmo(f.x, f.z, f.y, 5, 11);
  for (const h of hqs) for (let k = 0; k < 2; k++) placeAmmo(h.x, h.z, h.y, 5, 10);

  // Vehicle depots at each HQ: tank, 2 jeeps, helicopter (local offsets mirrored per team)
  const vehicleSpawns = [];
  const depot = [[12, 15, 0], [13, -14, 1], [6, -19, 1], [-8, 17, 2]];
  hqs.forEach((h, team) => {
    const sgn = team === 0 ? 1 : -1;
    for (const [ox, oz, type] of depot) {
      const x = h.x + ox * sgn, z = h.z + oz;
      vehicleSpawns.push({ team, type, x, z, yaw: team === 0 ? -Math.PI / 2 : Math.PI / 2 });
      rects.push([x - 4, z - 4, x + 4, z + 4]);
    }
  });

  // ---------- Props & dressing (Blender meshes drawn by the client; collision boxes where they matter) ----------
  // props: { t: mesh name, x, y, z, yaw, s: scale, boxId (-1 = visual only), support: box that must survive (upper floors) }
  const props = [], poleLines = [], vehOnly = [];
  const prop = (t, x, y, z, yaw, s = 1, box = null, hp = 0, support = -1) => {
    const p = { t, x, y, z, yaw, s, boxId: -1, support };
    if (box) p.boxId = addBox(x - box[0], y + (box[3] || 0), z - box[1], x + box[0], y + box[2], z + box[1], KIND.PROP, hp);
    if (t === 'barrel' && p.boxId >= 0) boxes[p.boxId].barrel = true;   // vehicles knock these flying
    if (t === 'hay' && p.boxId >= 0) boxes[p.boxId].hay = true;         // and shove these rolling
    props.push(p); return p;
  };
  const free = (x, z, r, m = 0.6) => !overlaps(x - r, z - r, x + r, z + r, m) && !nearRoad(x, z, r + 0.4);
  const claim = (x, z, rx, rz = rx) => rects.push([x - rx, z - rz, x + rx, z + rz]);
  const ringPick = (cx, cz, r0, r1, rad, fn, tries = 30) => {
    for (let k = 0; k < tries; k++) {
      const a = prng() * Math.PI * 2, d = r0 + prng() * (r1 - r0), x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
      if (heightAt(x, z) < 0.6 || !free(x, z, rad)) continue;
      return fn(x, z, a);
    }
    return null;
  };
  // carve a shallow pit into the terrain grid (foxholes); before trees/bushes so they see the final ground
  const dig = (x, z, r, depth) => {
    const i0 = Math.max(0, Math.floor((x - r + HALF) / CELL)), i1 = Math.min(MAP_RES, Math.ceil((x + r + HALF) / CELL));
    const j0 = Math.max(0, Math.floor((z - r + HALF) / CELL)), j1 = Math.min(MAP_RES, Math.ceil((z + r + HALF) / CELL));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const d = Math.hypot(-HALF + i * CELL - x, -HALF + j * CELL - z) / r;
      if (d < 1) heights[j * N + i] -= depth * (1 - d * d);
    }
  };
  for (const f of flags) {
    // a well near the square, barrel stacks and a burnt-out car in the streets, maybe a shipping container
    ringPick(f.x, f.z, 8.5, 11.5, 1.1, (x, z) => { prop('well', x, f.y, z, prng() * 6.28, 1, [0.95, 0.95, 0.85]); claim(x, z, 1.1); });
    for (let c = 0; c < 2; c++) ringPick(f.x, f.z, 12, 26, 1.0, (x, z) => {
      const n = 2 + Math.floor(prng() * 3);
      for (let k = 0; k < n; k++) {
        const bx = x + (k % 2) * 0.66 - 0.33, bz = z + Math.floor(k / 2) * 0.66 - 0.33;
        prop('barrel', bx, f.y, bz, prng() * 6.28, 1, [0.3, 0.3, 0.9], 40);
      }
      claim(x, z, 1.0);
    });
    { // wreck parked along the street through town
      const cand = [];
      for (const r of roads) for (const q of r.pts) { const d = Math.hypot(q[0] - f.x, q[1] - f.z); if (d > 13 && d < 26) cand.push([q, r]); }
      for (let k = 0; k < 8 && cand.length; k++) {
        const [q, r] = cand[Math.floor(prng() * cand.length)], i = r.pts.indexOf(q), q2 = r.pts[Math.min(r.pts.length - 1, i + 1)], q1 = r.pts[Math.max(0, i - 1)];
        const tx = q2[0] - q1[0], tz = q2[1] - q1[1], tl = Math.hypot(tx, tz) || 1, side = prng() < 0.5 ? -1 : 1;
        const x = q[0] - (tz / tl) * 3.6 * side, z = q[1] + (tx / tl) * 3.6 * side;
        if (overlaps(x - 2.4, z - 2.4, x + 2.4, z + 2.4, 0.3)) continue;
        const along = Math.abs(tx) > Math.abs(tz), yaw = (along ? Math.PI / 2 : 0) + (prng() < 0.5 ? 0 : Math.PI) + (prng() - 0.5) * 0.24;
        prop('car_wreck', x, heightAt(x, z), z, yaw, 1, along ? [2.25, 1.0, 1.45] : [1.0, 2.25, 1.45]);
        claim(x, z, along ? 2.3 : 1.1, along ? 1.1 : 2.3);
        break;
      }
    }
    if (prng() < 0.65) ringPick(f.x, f.z, 16, 27, 3.4, (x, z) => {
      const along = prng() < 0.5, hx = along ? 3.05 : 1.22, hz = along ? 1.22 : 3.05;
      if (overlaps(x - hx, z - hz, x + hx, z + hz, 0.8)) return;
      prop('container', x, f.y, z, (along ? 0 : Math.PI / 2) + (prng() < 0.5 ? 0 : Math.PI), 1, [hx, hz, 2.59]);
      claim(x, z, hx, hz);
    });
    // outer defences: tank traps, wire, foxholes with a sandbag lip facing out
    for (let k = 0; k < 4; k++) ringPick(f.x, f.z, 30, 39, 1.0, (x, z) => { prop('hedgehog', x, heightAt(x, z) - 0.05, z, prng() * 6.28, 0.9 + prng() * 0.2, [0.65, 0.65, 1.3]); claim(x, z, 0.9); });
    for (let k = 0; k < 2; k++) ringPick(f.x, f.z, 33, 40, 2.2, (x, z, a) => { prop('wire', x, heightAt(x, z), z, -a, 1); claim(x, z, 2.2, 2.2); });
    for (let k = 0; k < 3; k++) ringPick(f.x, f.z, 31, 40, 3.2, (x, z, a) => {
      dig(x, z, 3.4, 1.0);
      const px = x + Math.cos(a) * 2.6, pz = z + Math.sin(a) * 2.6;
      bagWall(px, pz, heightAt(px, pz) - 0.15, a, 2.6, 3.6, 70, prng(), true);
      claim(x, z, 3.0);
    });
  }
  // along the roads: telephone poles with sagging lines, fence runs and hay bales in the fields, signposts by town
  for (const r of roads) {
    const line = [];
    const side = prng() < 0.5 ? -1 : 1;
    for (let i = 4; i < r.pts.length - 4; i += 15) {
      const q = r.pts[i], q2 = r.pts[i + 1], tx = q2[0] - q[0], tz = q2[1] - q[1], tl = Math.hypot(tx, tz) || 1;
      const x = q[0] - (tz / tl) * 3.4 * side, z = q[1] + (tx / tl) * 3.4 * side, y = heightAt(x, z);
      if (y < 0.4 || sites.some((st) => Math.hypot(x - st.x, z - st.z) < st.inner - 2) || overlaps(x - 0.3, z - 0.3, x + 0.3, z + 0.3, 0.3)) { if (line.length > 1) poleLines.push(line.splice(0)); else line.length = 0; continue; }
      const p = prop('tpole', x, y, z, Math.atan2(tx, tz), 1);
      p.boxId = addBox(x - 0.13, y, z - 0.13, x + 0.13, y + 7.2, z + 0.13, KIND.POLE, 0);
      line.push([x, y + 6.9, z, Math.atan2(tx, tz)]);
      claim(x, z, 0.4);
    }
    if (line.length > 1) poleLines.push(line);
    // a fence run on the other verge
    if (prng() < 0.8) {
      const i0 = 10 + Math.floor(prng() * Math.max(1, r.pts.length - 30));
      for (let k = 0; k < 5 + Math.floor(prng() * 4); k++) {
        const i = i0 + k * 1.5 | 0, q = r.pts[i], q2 = r.pts[Math.min(r.pts.length - 1, i + 1)];
        if (!q || !q2) break;
        const tx = q2[0] - q[0], tz = q2[1] - q[1], tl = Math.hypot(tx, tz) || 1;
        const x = q[0] + (tz / tl) * 3.6 * side, z = q[1] - (tx / tl) * 3.6 * side, y = heightAt(x, z);
        if (y < 0.4 || sites.some((st) => Math.hypot(x - st.x, z - st.z) < st.inner) || overlaps(x - 1.5, z - 1.5, x + 1.5, z + 1.5, 0)) continue;
        const fyaw = Math.atan2(tx, tz) + (prng() - 0.5) * 0.15, fp = prop('fence', x, y, z, fyaw, 1);
        const fhx = Math.abs(Math.sin(fyaw)) * 1.5 + Math.abs(Math.cos(fyaw)) * 0.1, fhz = Math.abs(Math.cos(fyaw)) * 1.5 + Math.abs(Math.sin(fyaw)) * 0.1;
        fp.boxId = addBox(x - fhx, y, z - fhz, x + fhx, y + 1.2, z + fhz, KIND.FENCE, 30);   // only vehicles feel it: they smash through, losing speed
        vehOnly.push(fp.boxId);
      }
    }
    for (const end of [r.pts[0], r.pts[r.pts.length - 1]]) {   // signpost just outside each town on this road
      const idx = end === r.pts[0] ? Math.min(r.pts.length - 1, 17) : Math.max(0, r.pts.length - 18), q = r.pts[idx], q2 = r.pts[Math.min(r.pts.length - 1, idx + 1)];
      const tx = q2[0] - q[0], tz = q2[1] - q[1], tl = Math.hypot(tx, tz) || 1;
      const x = q[0] + (tz / tl) * 2.9 * side, z = q[1] - (tx / tl) * 2.9 * side;
      if (!overlaps(x - 0.3, z - 0.3, x + 0.3, z + 0.3, 0.2)) prop('sign', x, heightAt(x, z), z, Math.atan2(tx, tz) + (end === r.pts[0] ? 0 : Math.PI), 1);
    }
  }
  for (let k = 0, tries = 0; k < 14 && tries < 1500; tries++) {   // hay bales in open meadows beside the roads
    const r = roads[Math.floor(prng() * roads.length)], q = r.pts[Math.floor(prng() * r.pts.length)];
    const x = q[0] + (prng() - 0.5) * 30, z = q[1] + (prng() - 0.5) * 30, y = heightAt(x, z);
    if (y < 1 || fbm(x * 0.011, z * 0.011, seed + 99, 3) > 0.47 || sites.some((st) => Math.hypot(x - st.x, z - st.z) < st.inner + 6) || !free(x, z, 0.9)) continue;
    const yaw = prng() * 6.28;
    prop('hay', x, y - 0.05, z, yaw, 0.9 + prng() * 0.2, [0.7, 0.7, 1.35], 60);
    claim(x, z, 0.9); k++;
  }
  for (let k = 0, tries = 0; k < 80 && tries < 3000; tries++) {   // boulders in the forests and on the high ground
    const x = (prng() * 2 - 1) * PLAY_BOUND, z = (prng() * 2 - 1) * PLAY_BOUND, y = heightAt(x, z);
    if (y < 1.2 || (fbm(x * 0.011, z * 0.011, seed + 99, 3) < 0.45 && y < 12) || sites.some((st) => Math.hypot(x - st.x, z - st.z) < st.outer)) continue;
    const sc = 0.7 + prng() * 1.6;
    if (!free(x, z, sc * 0.8)) continue;
    prop('rock_' + 'abc'[Math.floor(prng() * 3)], x, y - 0.25 * sc, z, prng() * 6.28, sc, [0.75 * sc, 0.75 * sc, 1.0 * sc]);
    claim(x, z, sc * 0.9); k++;
  }
  // furniture & rubble inside buildings (visual only; upper-floor pieces need their floor tile)
  for (const b of buildings) {
    const t = b.t, ix0 = b.x0 + t, iz0 = b.z0 + t, ix1 = b.x1 - t, iz1 = b.z1 - t, cx = (ix0 + ix1) / 2, cz = (iz0 + iz1) / 2;
    const gy = b.y0 + (b.floorId !== undefined ? 0.05 : 0);
    const inStair = (x, z, m) => b.stairRect && x > b.stairRect[0] - m && x < b.stairRect[2] + m && z > b.stairRect[1] - m && z < b.stairRect[3] + m;
    // against a wall without a door: wall index 0 z0 side, 1 z1, 2 x0, 3 x1 (yaw faces into the room)
    const wallSpot = (wi, off, depth) => wi === 0 ? [cx + off, iz0 + depth, Math.PI] : wi === 1 ? [cx + off, iz1 - depth, 0] : wi === 2 ? [ix0 + depth, cz + off, -Math.PI / 2] : [ix1 - depth, cz + off, Math.PI / 2];
    const solid = [0, 1, 2, 3].filter((w) => !b.doorWalls.includes(w));
    if (b.cond === 2) {
      for (let k = 0; k < 2; k++) prop('rubble', ix0 + 0.8 + prng() * (ix1 - ix0 - 1.6), gy, iz0 + 0.8 + prng() * (iz1 - iz0 - 1.6), prng() * 6.28, 0.8 + prng() * 0.5);
    }
    // a bed goes into a corner of wall w, its long side 0.15 m off the neighbouring wall; corners whose neighbouring
    // wall has a door within the bed's reach are skipped. pick (0..1) chooses which corner is tried first.
    const BED_HALF = 0.475, BED_REACH = 1.02 + 1.05, BED_MARGIN = 0.15;
    const bedCorners = (w, depth, pick, doors = true) => {
      const len = w < 2 ? ix1 - ix0 : iz1 - iz0, k = len / 2 - BED_HALF - BED_MARGIN, out = [];
      for (const sgn of pick < 0.5 ? [-1, 1] : [1, -1]) {
        const adj = w < 2 ? (sgn < 0 ? 2 : 3) : (sgn < 0 ? 0 : 1);
        const r0 = w === 0 ? iz0 : w === 1 ? iz1 - BED_REACH : w === 2 ? ix0 : ix1 - BED_REACH, r1 = r0 + BED_REACH;
        if (doors && (b.doorSpans || []).some(([dw, a0, a1]) => dw === adj && a1 > r0 - 0.1 && a0 < r1 + 0.1)) continue;
        out.push(wallSpot(w, sgn * k, depth));
      }
      return out;
    };
    // against the walls first (a bed's head to the wall, so it reaches ~2 m into the room; a shelf stands flat to it)
    let bedRect = null;   // [x0, z0, x1, z1] of the ground-floor bed
    const nearBed = (x, z, hx, hz, m) => bedRect && x + hx > bedRect[0] - m && x - hx < bedRect[2] + m && z + hz > bedRect[1] - m && z - hz < bedRect[3] + m;
    for (const w of solid.slice(0, 2)) {
      if (w === b.stairWall) continue;
      const r0 = prng(), r1 = prng();   // fixed draws either way, so the rest of the map's stream doesn't depend on the outcome
      // one bed per room, in a corner clear of the doors and stairs; a wall with no such corner gets a shelf instead
      const bedSpot = r0 < 0.5 && !bedRect ? bedCorners(w, 1.02, r1).find(([x, z]) => !inStair(x, z, 1.1)) : null;
      const isBed = !!bedSpot;
      // a shelf never stands in front of a window: try spots along the wall until one is clear of every opening
      // (a bed's low headboard can sit under a window sill)
      let spot = null;
      const cands = isBed ? [bedSpot] : [(r1 - 0.5) * 1.2, 0, -1.4, 1.4, -0.7, 0.7, -2.1, 2.1].map((off) => wallSpot(w, off, 0.2));
      for (const cand of cands) {
        const a = w < 2 ? cand[0] : cand[1];
        if (!isBed && nearBed(cand[0], cand[1], 0.6, 0.6, 0.1)) continue;
        if (!isBed && (b.winSpans || []).some(([ww, a0, a1, row]) => ww === w && row === 1 && a + 0.56 > a0 && a - 0.56 < a1)) continue;
        if ((w < 2 ? Math.abs(cand[0] - cx) : Math.abs(cand[1] - cz)) > (w < 2 ? (ix1 - ix0) : (iz1 - iz0)) / 2 - 0.55) continue;   // stays inside the room
        spot = cand; break;
      }
      if (!spot) continue;
      const [x, z, yaw] = spot;
      if (inStair(x, z, isBed ? 1.1 : 0.5)) continue;
      prop(isBed ? 'bed' : 'shelf', x, gy, z, yaw, 1);
      if (isBed) {
        const hx = w < 2 ? BED_HALF : 1.0, hz = w < 2 ? 1.0 : BED_HALF;
        bedRect = [x - hx, z - hz, x + hx, z + hz];
      }
    }
    // then the table in the free part of the room, chairs tucked in along its long sides and facing it
    // (slid away from the bed if they'd touch)
    let tx = cx, tz = cz;
    if (nearBed(tx, tz, 0.9, 0.9, 0.2)) {
      const bx = (bedRect[0] + bedRect[2]) / 2, bz = (bedRect[1] + bedRect[3]) / 2;
      for (const [dx, dz] of [[Math.sign(cx - bx), 0], [0, Math.sign(cz - bz)], [Math.sign(cx - bx), Math.sign(cz - bz)]]) {
        const nx = cx + dx * 0.9, nz = cz + dz * 0.9;
        if (!nearBed(nx, nz, 0.9, 0.9, 0.2)) { tx = nx; tz = nz; break; }
      }
    }
    if (!inStair(tx, tz, 1.1) && !nearBed(tx, tz, 0.9, 0.9, 0.05)) {
      const ty = prng() < 0.5 ? 0 : Math.PI / 2, sy = Math.sin(ty), cy = Math.cos(ty);
      prop('table', tx, gy, tz, ty, 1);
      for (const side of [1, -1]) {
        if (prng() > 0.75) continue;
        const along = (prng() - 0.5) * 0.5, d = 0.6;   // local (along, side * d) rotated by the table's yaw
        prop('chair', tx + cy * along + sy * side * d, gy, tz - sy * along + cy * side * d, ty + (side > 0 ? 0 : Math.PI) + (prng() - 0.5) * 0.12, 1);
      }
    }
    if (b.storeys === 2) {
      const yU = b.y0 + 3.45;
      const under = (x, z) => b.slabIds.find((id) => { const s2 = boxes[id]; return x > s2.min[0] && x < s2.max[0] && z > s2.min[2] && z < s2.max[2]; });
      for (const w of solid) {
        if (w === b.stairWall) continue;
        const spot = bedCorners(w, 1.02, 0, false).find(([x, z]) => under(x, z) !== undefined && !inStair(x, z, 1.2));
        if (spot) { const [x, z, yaw] = spot; prop('bed', x, yU, z, yaw, 1, null, 0, under(x, z)); break; }
      }
      const sid = under(cx, cz);
      if (sid !== undefined && !inStair(cx, cz, 1.2)) prop('chair', cx, yU, cz, prng() * 6.28, 1, null, 0, sid);
    }
  }

  // Trees (collision trunk + render data). Types: 0 pine, 1 broadleaf, 2 birch
  const trees = [];
  let ttries = 0;
  while (trees.length < 1500 && ttries++ < 26000) {
    const x = (rng() * 2 - 1) * (PLAY_BOUND + 10), z = (rng() * 2 - 1) * (PLAY_BOUND + 10);
    const y = heightAt(x, z);
    if (y < 0.7) continue;
    if (sites.some((s) => Math.hypot(x - s.x, z - s.z) < s.inner + 4)) continue;
    if (overlaps(x - 1, z - 1, x + 1, z + 1, 1) || nearRoad(x, z, 2.5)) continue;
    // clustering: dense forests + sparse meadow trees
    const forest = fbm(x * 0.011, z * 0.011, seed + 99, 3);
    if (forest < 0.42 && rng() > 0.06) continue;
    const highland = smoothstep(8, 22, y);
    const r0 = rng();
    const type = r0 < 0.35 + highland * 0.45 ? 0 : r0 < 0.82 ? 1 : 2;
    const hgt = type === 0 ? 8 + rng() * 9 : type === 1 ? 6.5 + rng() * 5.5 : 7 + rng() * 5;
    const tr = { x, y, z, h: hgt, r: type === 0 ? 2.0 + rng() * 1.1 : type === 1 ? 2.8 + rng() * 1.6 : 1.7 + rng() * 0.8, type, seed: rng() };
    tr.boxId = addBox(x - 0.25, y - 0.5, z - 0.25, x + 0.25, y + hgt * 0.75, z + 0.25, KIND.TRUNK, 0);
    trees.push(tr);
  }
  // Bushes & undergrowth (visual only, provide concealment)
  const bushes = [];
  let btries = 0;
  while (bushes.length < 2200 && btries++ < 20000) {
    const x = (rng() * 2 - 1) * (PLAY_BOUND + 6), z = (rng() * 2 - 1) * (PLAY_BOUND + 6);
    const y = heightAt(x, z);
    if (y < 0.5) continue;
    if (sites.some((s) => Math.hypot(x - s.x, z - s.z) < s.inner - 4)) continue;
    if (overlaps(x - 0.8, z - 0.8, x + 0.8, z + 0.8, 0.3) || nearRoad(x, z, 0.8)) continue;
    const forest = fbm(x * 0.011, z * 0.011, seed + 99, 3);
    if (forest < 0.38 && rng() > 0.25) continue;
    bushes.push({ x, y, z, h: 0.7 + rng() * 1.1, r: 0.8 + rng() * 1.0, type: 3, seed: rng() });
  }

  // ---------- Spatial hash ----------
  const grid = new Array(HASH_DIM * HASH_DIM);
  for (let i = 0; i < grid.length; i++) grid[i] = [];
  const cellOf = (v) => clamp(Math.floor((v + HALF) / HASH_CELL), 0, HASH_DIM - 1);
  for (const b of boxes) {
    if (b.kind === KIND.FENCE) continue;   // vehicle-only: soldiers, bullets and everything else never see these
    for (let gz = cellOf(b.min[2]); gz <= cellOf(b.max[2]); gz++)
      for (let gx = cellOf(b.min[0]); gx <= cellOf(b.max[0]); gx++) grid[gz * HASH_DIM + gx].push(b.id);
  }
  const alive = new Uint8Array(boxes.length).fill(1);
  const stamp = new Uint32Array(boxes.length);
  let stampId = 1;

  function queryBoxes(minx, miny, minz, maxx, maxy, maxz, out) {
    out.length = 0;
    stampId++;
    const gx0 = cellOf(minx), gx1 = cellOf(maxx), gz0 = cellOf(minz), gz1 = cellOf(maxz);
    for (let gz = gz0; gz <= gz1; gz++) for (let gx = gx0; gx <= gx1; gx++) {
      const cell = grid[gz * HASH_DIM + gx];
      for (let k = 0; k < cell.length; k++) {
        const id = cell[k];
        if (stamp[id] === stampId || !alive[id]) continue;
        stamp[id] = stampId;
        const b = boxes[id];
        if (b.min[0] < maxx && b.max[0] > minx && b.min[1] < maxy && b.max[1] > miny && b.min[2] < maxz && b.max[2] > minz) out.push(b);
      }
    }
    return out;
  }

  const tmpN = [0, 0, 0];
  // Raycast against boxes + terrain. Returns {t, kind:'box'|'terrain'|null, box, n}
  function raycast(ox, oy, oz, dx, dy, dz, maxT, ignoreTrunks = false) {
    const res = { t: maxT, kind: null, box: null, n: [0, 1, 0] };
    // --- boxes via 2D DDA ---
    stampId++;
    let gx = cellOf(ox), gz = cellOf(oz);
    const stepX = dx > 0 ? 1 : -1, stepZ = dz > 0 ? 1 : -1;
    const nextBX = (gx + (dx > 0 ? 1 : 0)) * HASH_CELL - HALF, nextBZ = (gz + (dz > 0 ? 1 : 0)) * HASH_CELL - HALF;
    let tMaxX = Math.abs(dx) < 1e-9 ? Infinity : (nextBX - ox) / dx;
    let tMaxZ = Math.abs(dz) < 1e-9 ? Infinity : (nextBZ - oz) / dz;
    const tDX = Math.abs(dx) < 1e-9 ? Infinity : HASH_CELL / Math.abs(dx);
    const tDZ = Math.abs(dz) < 1e-9 ? Infinity : HASH_CELL / Math.abs(dz);
    let tCell = 0;
    for (let it = 0; it < 400; it++) {
      const cell = grid[gz * HASH_DIM + gx];
      for (let k = 0; k < cell.length; k++) {
        const id = cell[k];
        if (stamp[id] === stampId || !alive[id]) continue;
        stamp[id] = stampId;
        const b = boxes[id];
        if (ignoreTrunks && b.kind === KIND.TRUNK) continue;
        let t = rayAABB(ox, oy, oz, dx, dy, dz, b.min[0], b.min[1], b.min[2], b.max[0], b.max[1], b.max[2], res.t, tmpN);
        if (t >= 0 && b.ramp) {   // a deck ramp: entering through the air above its slope, find where the ray meets the slope
          const R = b.ramp, sl = (R.yb - R.ya) / (R.ub - R.ua), da = R.alongX ? dx : dz;
          const f0 = oy + dy * t - boxTop(b, ox + dx * t, oz + dz * t), rate = dy - sl * da;
          if (f0 > 1e-4) {
            const t1 = rate < 0 ? t - f0 / rate : -1, x1 = ox + dx * t1, z1 = oz + dz * t1;
            if (t1 >= 0 && x1 >= b.min[0] - 1e-4 && x1 <= b.max[0] + 1e-4 && z1 >= b.min[2] - 1e-4 && z1 <= b.max[2] + 1e-4) {
              const l = Math.hypot(sl, 1); t = t1; tmpN[0] = R.alongX ? -sl / l : 0; tmpN[1] = 1 / l; tmpN[2] = R.alongX ? 0 : -sl / l;
            } else t = -1;
          }
        }
        if (t >= 0 && t < res.t) { res.t = t; res.kind = 'box'; res.box = b; res.n[0] = tmpN[0]; res.n[1] = tmpN[1]; res.n[2] = tmpN[2]; }
      }
      tCell = Math.min(tMaxX, tMaxZ);
      if (tCell > res.t) break;
      if (tMaxX < tMaxZ) { gx += stepX; tMaxX += tDX; } else { gz += stepZ; tMaxZ += tDZ; }
      if (gx < 0 || gz < 0 || gx >= HASH_DIM || gz >= HASH_DIM) break;
    }
    // --- terrain march ---
    const step = 0.8;
    let prevT = 0;
    for (let t = step; t <= res.t + step; t += step) {
      const tt = Math.min(t, res.t);
      const x = ox + dx * tt, y = oy + dy * tt, z = oz + dz * tt;
      if (y < heightAt(x, z)) {
        let a = prevT, b = tt;
        for (let i = 0; i < 10; i++) {
          const m = (a + b) * 0.5;
          if (oy + dy * m < heightAt(ox + dx * m, oz + dz * m)) b = m; else a = m;
        }
        if (b < res.t || res.kind === null) {
          res.t = b; res.kind = 'terrain'; res.box = null;
          normalAt(ox + dx * b, oz + dz * b, res.n);
        }
        break;
      }
      prevT = tt;
      if (tt >= res.t) break;
    }
    return res;
  }

  // Line of sight helper
  function visible(ax, ay, az, bx, by, bz) {
    const dx = bx - ax, dy = by - ay, dz = bz - az;
    const L = Math.hypot(dx, dy, dz);
    if (L < 1e-4) return true;
    const r = raycast(ax, ay, az, dx / L, dy / L, dz / L, L);
    return r.kind === null;
  }

  // ground under (x, z) for something at height y: terrain, or the top of an intact bridge deck it is on/above
  const gTmp = [];
  function groundAt(x, z, y) {
    let g = heightAt(x, z);
    if (!bridges.length || y < g - 0.5) return g;
    for (const b of queryBoxes(x - 0.02, y - 3, z - 0.02, x + 0.02, y + 0.9, z + 0.02, gTmp)) {
      if (b.kind === KIND.BRIDGE && !b.pier && !b.rail) { const t = boxTop(b, x, z); if (t > g && t <= y + 0.9) g = t; }
    }
    return g;
  }

  return {
    seed, size: MAP_SIZE, res: MAP_RES, cell: CELL, heights, origHeights: heights.slice(), heightAt, normalAt,
    boxes, buildings, flags, hqs, trees, bushes, lamps, ammo, bagWalls, vehicleSpawns, roads, props, poleLines, bridges, groundAt, vehOnly, alive, queryBoxes, raycast, visible, craters: [],
  };
}

// Apply destruction to boxes; returns list of destroyed ids (incl. collapsed roofs).
// Walkable top of a box at (x, z). Bridge deck sections are ramps: their top runs linearly from one section boundary
// to the next (b.ramp), so a span is one smooth slope instead of a staircase; the box itself (max[1] = the higher end)
// stays the coarse bound for queries. Evaluated on the section's plane, extended a little past its ends, so a player
// overlapping two sections gets the same height from both.
export function boxTop(b, x, z) {
  const R = b.ramp;
  if (!R) return b.max[1];
  const t = clamp(((R.alongX ? x : z) - R.ua) / (R.ub - R.ua), -0.5, 1.5);
  return R.ya + (R.yb - R.ya) * t;
}

export function damageBoxesInRadius(map, x, y, z, radius, dmg, out = []) {
  const near = map.queryBoxes(x - radius, y - radius, z - radius, x + radius, y + radius, z + radius, []);
  const touched = new Set();
  for (const b of near) {
    if (!b.destructible) continue;
    const cx = clamp(x, b.min[0], b.max[0]), cy = clamp(y, b.min[1], b.max[1]), cz = clamp(z, b.min[2], b.max[2]);
    const d = Math.hypot(cx - x, cy - y, cz - z);
    if (d > radius) continue;
    b.hp -= dmg * (1 - (d / radius) * 0.7);
    if (b.hp <= 0) { destroyBox(map, b.id, out); if (b.building >= 0) touched.add(b.building); }
  }
  for (const bi of touched) checkCollapse(map, bi, out);
  if (out.length) settleStructures(map, out);
  return out;
}

export function damageBox(map, id, dmg, out = []) {
  const b = map.boxes[id];
  if (!b || !b.destructible || !map.alive[id]) return out;
  b.hp -= dmg;
  if (b.hp <= 0) { destroyBox(map, id, out); if (b.building >= 0) checkCollapse(map, b.building, out); settleStructures(map, out); }
  return out;
}

export function destroyBox(map, id, out) {
  if (!map.alive[id]) return;
  map.alive[id] = 0;
  map.boxes[id].hp = 0;
  out.push(id);
}

// Point on a curved sandbag wall at arc length s, offset `off` metres outward: [x, z, tangentX, tangentZ]
export function bagWallPoint(w, s, off) {
  const th = w.a0 + s / w.R, r = w.R + w.wob * Math.sin(th * 7 + w.ph) + off;
  return [w.ox + Math.cos(th) * r, w.oz + Math.sin(th) * r, -Math.sin(th), Math.cos(th)];
}

// ---------- Structural support ----------
// Blocks stand on the ground (wall foundations, crates, sandbags) or rest on supported blocks below.
// A block may also hang sideways off supported neighbours, but only for a short span (lintels over
// doors/windows, roof tiles between walls). Anything left unsupported collapses: it is destroyed and
// flagged in out.fell so clients can show it falling. Server-side; clients just apply DESTROY events.
const STRUCT = new Set([KIND.WALL, KIND.ROOF, KIND.CRATE, KIND.SANDBAG, KIND.SLAB, KIND.BRIDGE, KIND.GLASS]);
const SPAN = { [KIND.WALL]: 2, [KIND.ROOF]: 2, [KIND.CRATE]: 0, [KIND.SANDBAG]: 0, [KIND.SLAB]: 3, [KIND.BRIDGE]: 2, [KIND.GLASS]: 1 };
function buildSupport(map) {
  const n = map.boxes.length, eps = 0.03, tmp = [];
  const S = { grounded: new Uint8Array(n), above: [], side: [], span: new Uint8Array(n), ids: [] };
  for (let i = 0; i < n; i++) { S.above.push([]); S.side.push([]); }
  const ov = (a0, a1, b0, b1) => Math.min(a1, b1) - Math.max(a0, b0);
  for (const b of map.boxes) {
    if (!STRUCT.has(b.kind)) continue;
    S.ids.push(b.id);
    S.span[b.id] = SPAN[b.kind];
    let below = false;
    for (const o of map.queryBoxes(b.min[0] - eps, b.min[1] - eps, b.min[2] - eps, b.max[0] + eps, b.max[1] + eps, b.max[2] + eps, tmp)) {
      if (o.id === b.id || !STRUCT.has(o.kind)) continue;
      const ox = ov(b.min[0], b.max[0], o.min[0], o.max[0]), oz = ov(b.min[2], b.max[2], o.min[2], o.max[2]), oy = ov(b.min[1], b.max[1], o.min[1], o.max[1]);
      if (Math.abs(o.max[1] - b.min[1]) < eps && ox > 0.05 && oz > 0.05) { S.above[o.id].push(b.id); below = true; }      // b rests on o
      else if (oy > 0.1 && ((Math.abs(ox) < eps && oz > 0.05) || (Math.abs(oz) < eps && ox > 0.05))) S.side[b.id].push(o.id); // touching faces
    }
    const bld = b.building >= 0 ? map.buildings[b.building] : null;
    if (b.kind === KIND.ROOF || b.kind === KIND.SLAB) S.grounded[b.id] = 0;
    else if (b.kind === KIND.BRIDGE) S.grounded[b.id] = b.min[1] <= map.heightAt((b.min[0] + b.max[0]) / 2, (b.min[2] + b.max[2]) / 2) + 0.15 ? 1 : 0;   // piers on the riverbed, deck ends on the banks
    else if (bld) S.grounded[b.id] = b.min[1] <= bld.y0 + 0.01 ? 1 : 0;
    else S.grounded[b.id] = below ? 0 : 1;
    if (!b.destructible) S.grounded[b.id] = 1; // indestructible cover never falls
  }
  return S;
}
export function supportCosts(map) {
  const S = map.support || (map.support = buildSupport(map));
  const cost = new Uint8Array(map.boxes.length).fill(255), alive = map.alive;
  // 0-1 BFS: resting on a supported block costs 0, hanging off a neighbour costs 1
  const dq = new Int32Array(map.boxes.length * 4); let head = map.boxes.length * 2, tail = head;
  for (const id of S.ids) if (alive[id] && S.grounded[id]) { cost[id] = 0; dq[tail++] = id; }
  while (head < tail) {
    const id = dq[head++], c = cost[id];
    for (const a of S.above[id]) if (alive[a] && cost[a] > 0) { cost[a] = 0; dq[--head] = a; }
    for (const s of S.side[id]) { const nc = c + 1; if (alive[s] && nc <= S.span[s] && nc < cost[s]) { cost[s] = nc; dq[tail++] = s; } }
  }
  return cost;
}
export function settleStructures(map, out) {
  // a destroyed bridge pier takes the deck sections it carried (and their railings) down with it
  for (const br of map.bridges || []) for (const pid of br.piers) {
    if (map.alive[pid]) continue;
    for (const id of map.boxes[pid].carries || []) {
      if (!map.alive[id]) continue;
      for (const r of [id, ...(map.boxes[id].rails || [])]) {
        if (!map.alive[r]) continue;
        destroyBox(map, r, out);
        (out.fell || (out.fell = new Set())).add(r);
      }
    }
  }
  const S = map.support || (map.support = buildSupport(map));
  const cost = supportCosts(map);
  for (const id of S.ids) {
    if (!map.alive[id] || cost[id] !== 255) continue;
    destroyBox(map, id, out);
    (out.fell || (out.fell = new Set())).add(id);
  }
  return out;
}

function checkCollapse(map, bi, out) {
  const b = map.buildings[bi];
  if (b.collapsed) return;
  const remaining = b.topIds.filter((id) => map.alive[id]).length;
  if (remaining < b.topIds.length * 0.45) {
    b.collapsed = true;
    for (const id of b.roofIds) destroyBox(map, id, out);
  }
}

// Deform terrain with an explosion crater. Deterministic: server and clients apply the same
// craters in the same order. Returns the modified grid rectangle [i0, j0, i1, j1] or null.
export function deformCrater(map, x, z, radius, depth) {
  const N = MAP_RES + 1, H = map.heights;
  const i0 = Math.max(0, Math.floor((x - radius + HALF) / CELL)), i1 = Math.min(MAP_RES, Math.ceil((x + radius + HALF) / CELL));
  const j0 = Math.max(0, Math.floor((z - radius + HALF) / CELL)), j1 = Math.min(MAP_RES, Math.ceil((z + radius + HALF) / CELL));
  let changed = false;
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const vx = -HALF + i * CELL, vz = -HALF + j * CELL;
    const d = Math.hypot(vx - x, vz - z) / radius;
    if (d >= 1.25) continue;
    // keep building foundations intact
    if (map.buildings.some((b) => vx > b.x0 - 1.5 && vx < b.x1 + 1.5 && vz > b.z0 - 1.5 && vz < b.z1 + 1.5)) continue;
    const k = j * N + i;
    let dh;
    if (d < 1) { const t = 1 - d * d; dh = -depth * t * t; }
    else dh = depth * 0.18 * Math.sin(((d - 1) / 0.25) * Math.PI); // raised rim
    const nh = Math.max(map.origHeights[k] - depth * 2.2, Math.max(-2.4, H[k] + dh));
    if (nh !== H[k]) { H[k] = nh; changed = true; }
  }
  map.craters.push([x, z, radius, depth]);
  return changed ? [i0, j0, i1, j1] : null;
}

// Reset destruction state (new round)
export function resetMap(map) {
  map.heights.set(map.origHeights);
  map.craters.length = 0;
  map.alive.fill(1);
  for (const b of map.boxes) b.hp = b.maxHp;
  for (const b of map.buildings) b.collapsed = false;
}
