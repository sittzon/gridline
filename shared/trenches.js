// Trenches: fire trenches dug into the open ground, with their spoil thrown up round them, and shell holes full of water. They're part of the fight: a soldier stands in one with his head under the parapet,
// steps up on the fire step to shoot over it, walks out by the steps or climbs out anywhere; a vehicle is stopped at its edge.
//
// The land is a grid of 2.5 m squares, far too coarse for a wall of earth. So the ground is let down under a trench wherever its
// squares touch it (`dig`), and what stands there instead is solid: columns of earth up to the old ground and the parapet, the
// floor, the steps - boxes in one frame a trench (liveMap adds them, on the server and every client alike). The earth that's drawn
// is laid over the same heights (public/js/trenchmesh.js). A shell's crater never opens one.
//
// Everything in a trench's own frame: u along it, v toward the enemy, on cells of CELL m. Whole numbers, + - * /, Math.floor,
// Math.sqrt and comparisons only: every engine gets the same to the bit. This file imports nothing (the map's worker takes it).

export const CELL = 0.4;
export const TRENCH = {
  deep: 1.3,       // m from the ground down to the floor
  parapet: 0.42,   // m of spoil in front, over the ground; parados: behind
  parados: 0.26,
  step: 0.5,       // the fire step's height over the floor
  slope: 3,        // m out from the edge the spoil runs down over
  under: 0.4,      // m the ground is let down under the floor
};
// A map says where its own are (its data's `earthworks`, put down in the level editor: tools/editor/pieces.js):
//   trenches: [{ x, z: its middle, c, s: its u axis, a unit way worked out once by whoever made the map, bays: how many fire bays,
//     or 0 and len: a connecting trench, m from mouth to mouth }]
//   holes: [{ x, z, r }]
export const MOST = { trenches: 24, bays: 5, holes: 40, r: [2.5, 4.5] };
export const holeDeep = (r) => Math.floor((0.72 + 0.148 * r) * 100 + 0.5) / 100;   // m a shell hole of radius r goes down

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const ease = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const hash = (x, y) => { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
export function lumps(x, y) {   // smooth noise, 0..1
  const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v);
  const p = hash(i, j) + (hash(i + 1, j) - hash(i, j)) * a, q = hash(i, j + 1) + (hash(i + 1, j + 1) - hash(i, j + 1)) * a;
  return p + (q - p) * b;
}

// The plan: rectangles [u0, v0, u1, v1, what, ...]. Fire bays along the front with a solid traverse between them (so a shell or a
// shot down one bay stops there), the way round behind each traverse, a trench leading back, steps up at its end and at both ends
// of the line. what: 'way', 'step' (the fire step), 'up' (steps: the axis they climb along, 0 u or 1 v, and which way)
const PITCH = 8;
export function planOf(bays) {
  const out = [], c0 = -PITCH * (bays - 1) / 2, last = c0 + PITCH * (bays - 1);
  for (let k = 0; k < bays; k++) {
    const c = c0 + k * PITCH;
    out.push([c - 2.8, 0, c + 2.8, 1.2, 'way'], [c - 2.8, 1.2, c + 2.8, 2, 'step']);
    if (k < bays - 1) out.push([c + 1.2, -1.2, c + 2.8, 0, 'way'], [c + 5.2, -1.2, c + 6.8, 0, 'way'], [c + 1.2, -2.8, c + 6.8, -1.2, 'way']);
  }
  const m = bays > 1 ? c0 + 4 + PITCH * Math.floor((bays - 2) / 2) : 0;   // (from behind the middle traverse; one bay alone has none: straight back from it)
  out.push([m - 0.8, -6.8, m + 0.8, bays > 1 ? -2.8 : 0, 'way'], [m - 0.8, -9.2, m + 0.8, -6.8, 'up', 1, -1]);
  out.push([last + 2.8, 0, last + 5.2, 1.2, 'up', 0, 1], [c0 - 5.2, 0, c0 - 2.8, 1.2, 'up', 0, -1]);
  return out;
}
// a connecting trench: a plain way `len` m long from mouth to mouth (LINK.step at a time), steps up at both ends
export const LINK = { len: [4.8, 24], step: 0.8 };
export function linkOf(len) { const h = Math.floor(len / LINK.step + 0.5) * LINK.step / 2; return [[2.4 - h, -0.8, h - 2.4, 0.8, 'way'], [h - 2.4, -0.8, h, 0.8, 'up', 0, 1], [-h, -0.8, 2.4 - h, 0.8, 'up', 0, -1]].filter((r) => r[2] > r[0]); }
const distTo = (r, u, v) => { const a = Math.max(r[0] - u, 0, u - r[2]), b = Math.max(r[1] - v, 0, v - r[3]); return Math.sqrt(a * a + b * b); };

// One trench on the ground g(x, z) as it was: its frame, and the heights of the earth and the floor in the world. Several near each other
// (layTrenches) share their earth, and one's end may open into another
export function trenchOn(o, g) {
  const { c, s } = o, plan = o.bays ? planOf(o.bays) : linkOf(o.len), T = TRENCH;
  const X = (u, v) => o.x + c * u - s * v, Z = (u, v) => o.z + s * u + c * v;
  const ground = (u, v) => g(X(u, v), Z(u, v));
  const turns = [];   // (where an end is joined on: a round place as wide as its way, [u, v, r], so it opens at any angle)
  const own = (u, v) => { let d = 99; for (const r of plan) { const q = distTo(r, u, v); if (q < d) d = q; } for (const r of turns) d = Math.min(d, Math.max(0, Math.sqrt((u - r[0]) * (u - r[0]) + (v - r[1]) * (v - r[1])) - r[2])); return d; };
  // the floor: the ground's mean about the place, so it runs evenly whatever the ground's bumps
  const floor = (u, v) => { let t = 0; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) t += ground(u + i * 1.6, v + j * 1.6); return t / 9 - T.deep; };
  const t = { ...o, c, s, plan, turns, X, Z, ground, own, floor, mates: [] };   // (mates: the others near enough that their earth meets)
  const there = (m, u, v) => inTrench(m, X(u, v), Z(u, v));
  // m to the nearest of it or its mates
  t.near = (u, v) => { let d = own(u, v); for (const m of t.mates) { const [a, b] = there(m, u, v), q = m.own(a, b); if (q < d) d = q; } return d; };
  // its own spoil over the ground: a bank round the edge, higher toward the enemy, lumpy
  t.bank = (u, v, d = own(u, v)) => {
    if (d > T.slope + 2) return 0;
    // (as high over the trench's own floor all along, so it hides a man standing on the floor and he sees over it from the step,
    // whether the ground before it rises or falls away)
    const high = T.parados + (T.parapet - T.parados) * (o.bays ? ease(-0.5, 1.5, v) : 1), core = d < T.slope + 1 ? Math.max(0.08, floor(u, Math.min(v, 0.6)) + T.deep + high - ground(u, v)) : high;
    return core * (1 - ease(0.9, T.slope + clamp((core - high) * 2, 0, 1), d)) + ((lumps(X(u, v) * 0.9 + 31, Z(u, v) * 0.9 + 17) - 0.5) * 0.24 + (lumps(X(u, v) * 0.37 + 5, Z(u, v) * 0.37 + 43) - 0.5) * 0.2) * ease(0.1, 0.9, d) * (1 - ease(2.5, 5, d));
  };
  // (let down where its steps come out)
  t.gate = (u, v) => { let k = 1; for (const [mu, mv] of mouthsOf(t)) k = Math.min(k, ease(0.7, 3.2, Math.sqrt((u - mu) * (u - mu) + (v - mv) * (v - mv)))); return k; };
  // all the spoil there, its mates' too: the same whichever of them is asked
  t.spoil = (u, v) => {
    let h = t.bank(u, v), k = t.gate(u, v);
    for (const m of t.mates) { const [a, b] = there(m, u, v); h = Math.max(h, m.bank(a, b)); k = Math.min(k, m.gate(a, b)); }
    return Math.max(0, h * k);
  };
  t.earth = (u, v) => ground(u, v) + t.spoil(u, v);
  // what's underfoot at (u, v) in this one, or null outside it
  t.mine = (u, v) => {
    for (const r of plan) {
      if (u < r[0] || u >= r[2] || v < r[1] || v >= r[3]) continue;
      if (r[4] === 'way') return floor(u, v);
      if (r[4] === 'step') return floor(u, 0.6) + T.step;
      const n = Math.floor((r[5] ? r[3] - r[1] : r[2] - r[0]) / CELL + 0.5), w = r[5] ? v : u, k = Math.floor((r[6] > 0 ? w - r[r[5] ? 1 : 0] : r[r[5] ? 3 : 2] - w) / CELL), f = floor(u, v);
      return f + (ground(u, v) - f) * (k + 1) / (n + 1);
    }
    return null;
  };
  t.at = (u, v) => { let y = t.mine(u, v); for (let k = 0; y === null && k < t.mates.length; k++) { const [a, b] = there(t.mates[k], u, v); y = t.mates[k].mine(a, b); }
    if (y === null && (t.round(u, v) || t.theirs(u, v))) y = floor(u, v); return y; };
  t.round = (u, v) => { for (const r of turns) if ((u - r[0]) * (u - r[0]) + (v - r[1]) * (v - r[1]) < r[2] * r[2]) return true; return false; };
  // whether a mate's way is there (by at least `by` m)
  t.theirs = (u, v, by = 0) => { for (const m of t.mates) { const [a, b] = there(m, u, v); for (const r of m.plan) if (a > r[0] + by && a < r[2] - by && b > r[1] + by && b < r[3] - by) return true; if (m.turns.length && m.round(a, b)) return true; } return false; };
  return t;
}
// where one comes out: the middle of the far edge of each of its steps, [u, v, the rectangle]
export const mouthsOf = (t) => t.plan.filter((r) => r[4] === 'up').map((r) => (r[5] ? [(r[0] + r[2]) / 2, r[6] > 0 ? r[3] : r[1], r] : [r[6] > 0 ? r[2] : r[0], (r[1] + r[3]) / 2, r]));

// All of them together. Where one's end comes to another's end, or anywhere into another, it's joined on: no steps there, its way opens
// into the other's. joints: [x, z] of each in the world, on both
export const JOIN = 0.5;
export function layTrenches(list, g) {
  const T = list.map((o) => trenchOn(o, g)), ends = T.map((t) => mouthsOf(t).map(([u, v, r]) => [t.X(u, v), t.Z(u, v), r])), open = [];
  T.forEach((t, k) => { t.joints = []; });
  T.forEach((t, k) => ends[k].forEach(([x, z, r]) => T.forEach((o, n) => {
    if (n === k) return;
    if (!ends[n].some(([a, b]) => (a - x) * (a - x) + (b - z) * (b - z) < JOIN * JOIN)) { const [u, v] = inTrench(o, x, z); if (!o.plan.some((q) => q[4] !== 'up' && distTo(q, u, v) < JOIN)) return; }
    for (const p of [t, o]) if (!p.joints.some(([a, b]) => (a - x) * (a - x) + (b - z) * (b - z) < JOIN * JOIN)) p.joints.push([x, z]);
    if (!open.some((q) => q[1] === r)) open.push([t, r]);
  })));
  for (const [t, r] of open) { r[4] = 'way'; t.turns.push(r[5] ? [(r[0] + r[2]) / 2, r[6] > 0 ? r[3] : r[1], (r[2] - r[0]) / 2] : [r[6] > 0 ? r[2] : r[0], (r[1] + r[3]) / 2, (r[3] - r[1]) / 2]); }
  T.forEach((t) => { t.mates = T.filter((m) => m !== t && (m.x - t.x) * (m.x - t.x) + (m.z - t.z) * (m.z - t.z) < (reach(t) + reach(m) + 14) * (reach(t) + reach(m) + 14)); });
  return T;
}
const reach = (t) => (t.bays ? PITCH * t.bays / 2 + 6 : t.len / 2 + 1);
// how near two of them come away from where they're joined: enough earth must be left standing between
export const BETWEEN = 1.6;
export function tooNear(t, o) {
  for (const r of t.plan) for (let v = r[1]; v <= r[3] + 0.01; v += CELL) for (let u = r[0]; u <= r[2] + 0.01; u += CELL) {
    const x = t.X(u, v), z = t.Z(u, v); if (t.joints.some(([a, b]) => (a - x) * (a - x) + (b - z) * (b - z) < 9 && o.joints.some(([p, q]) => (a - p) * (a - p) + (b - q) * (b - q) < 0.6))) continue;
    const [a, b] = inTrench(o, x, z); if (o.own(a, b) < BETWEEN) return true;
  }
  return false;
}

// why one can't be dug on this ground, or null: a man standing on its floor is to be hidden, and to see over it from the fire step
export function trenchFault(t) {
  for (const r of t.plan) if (r[4] === 'step') for (let u = r[0] + 0.3; u < r[2]; u += 0.5) {
    const lip = Math.max(t.earth(u, 2.3), t.earth(u, 2.7), t.earth(u, 3.1)), floor = t.floor(u, 0.6);
    if (floor + TRENCH.step + 1.62 < lip + 0.08) return 'the ground rises too steeply before it to see over';
    if (floor + 1.62 > lip + 0.04) return 'the ground falls away too steeply before it to hide anybody';
  }
  for (const r of t.plan) for (let v = r[1]; v <= r[3] + 0.01; v += CELL) for (let u = r[0]; u <= r[2] + 0.01; u += CELL) {
    const f = t.floor(u, v), up = t.ground(u, v) - f - TRENCH.deep, a = t.floor(u + 0.5, v) - f, b = t.floor(u, v + 0.5) - f;
    if (up > 0.45 || up < -0.45 || a * a + b * b > 0.0625) return 'the ground is too steep or uneven';
  }
  return null;
}

// the trenches of a map (its earthworks) over its ground as it came, and the ground let down for them
// -> null, or { list: [{ x, z, c, s, bays, blocks: [[u0, v0, u1, v1, y0, y1, in the trench]] ... }], holes: [{ x, z, r, y (its water) }], heights }
export function trenchesOn(D, heights, size, res, fineGround) {
  if (!D || !(D.trenches.length || D.holes.length)) return null;
  const N = res + 1, C = size / res, half = size / 2, H = new heights.constructor(heights), holes = [];
  const nodes = (x, z, r, fn) => {
    const i0 = Math.max(0, Math.floor((x - r + half) / C)), i1 = Math.min(res, Math.floor((x + r + half) / C) + 1), j0 = Math.max(0, Math.floor((z - r + half) / C)), j1 = Math.min(res, Math.floor((z + r + half) / C) + 1);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) fn(j * N + i, i * C - half, j * C - half);
  };
  // the shell holes: bowls with a rim, as a crater's (deformCrater)
  for (const { x, z, r } of D.holes) {
    const deep = holeDeep(r);
    const was = fineGround(heights, size, res)(x, z);
    nodes(x, z, r * 1.4, (k, X, Z) => {
      const d = Math.sqrt((X - x) * (X - x) + (Z - z) * (Z - z)) / r; if (d >= 1.4) return;
      const t = d < 1 ? 1 - d * d : (d - 1) / 0.4; H[k] += d < 1 ? -deep * t * t : deep * 0.8 * t * (1 - t);
    });
    holes.push({ x, z, r, deep, was });
  }
  const was = new heights.constructor(H), g = fineGround(was, size, res), list = layTrenches(D.trenches, g);
  // (water in each, to over half-way up from its lowest place - on so coarse a grid not always its middle)
  const round = [[1, 0], [-1, 0], [0, 1], [0, -1], [0.7, 0.7], [-0.7, 0.7], [0.7, -0.7], [-0.7, -0.7]];
  for (const q of holes) { const at = (r) => Math.min(...round.map(([a, b]) => g(q.x + a * q.r * r, q.z + b * q.r * r))), low = Math.min(g(q.x, q.z), at(0.25), at(0.5)), lip = at(0.85); q.y = low + Math.max(0.2, (lip - low) * 0.6); }
  // let down: every node of a square the trench touches, under the lowest floor thereabouts
  for (const t of list) for (const r of t.plan) for (let v = r[1]; v <= r[3] + 0.01; v += CELL) for (let u = r[0]; u <= r[2] + 0.01; u += CELL) {
    const x = t.X(u, v), z = t.Z(u, v), i = Math.floor((x + half) / C), j = Math.floor((z + half) / C), low = t.floor(u, v) - TRENCH.under;
    for (const k of [j * N + i, j * N + i + 1, (j + 1) * N + i, (j + 1) * N + i + 1]) if (H[k] > low) H[k] = low;
  }
  // (nodes a shell's crater leaves alone: those let down, and under the spoil)
  const firm = new Uint8Array(N * N);
  for (const t of list) nodes(t.x, t.z, reach(t) + 12, (k, x, z) => { const [u, v] = inTrench(t, x, z); if (H[k] !== was[k] || t.near(u, v) < TRENCH.slope + 1.2) firm[k] = 1; });
  const dug = fineGround(H, size, res);
  for (const t of list) Object.assign(t, blocksOf(t, dug));
  return { list, holes, heights: H, firm };
}

// The solid columns of one: the cells that are trench, and those round it where the ground was let down or spoil lies, run together
// where they're as high (within EVEN)
const EVEN = 0.1, LONG = 9;
function blocksOf(t, dug) {
  let u0 = 99, v0 = 99, u1 = -99, v1 = -99; for (const r of t.plan) { u0 = Math.min(u0, r[0]); v0 = Math.min(v0, r[1]); u1 = Math.max(u1, r[2]); v1 = Math.max(v1, r[3]); }
  const M = 8.4, nu = Math.floor((u1 - u0 + 2 * M) / CELL + 0.5), nv = Math.floor((v1 - v0 + 2 * M) / CELL + 0.5), top = new Float64Array(nu * nv).fill(NaN), thin = new Float32Array(nu * nv), low0 = new Uint8Array(nu * nv),   // (low0: the ground is let down there)
     way = new Uint8Array(nu * nv), left = new Uint8Array(nu * nv), strips = [];   // (left: to a mate, whose own columns stand there)
  u0 -= M; v0 -= M;
  let low = Infinity, r2 = 0;
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
    const u = u0 + (i + 0.5) * CELL, v = v0 + (j + 0.5) * CELL, k = j * nu + i, y = t.mine(u, v);
    if (y !== null) { top[k] = y; way[k] = low0[k] = 1; low = Math.min(low, y); continue; }
    if (t.mates.length) {   // (nothing of its earth in a mate's way, nor where the mate is well the nearer)
      const own = t.own(u, v), h = CELL / 2;
      if (t.theirs(u, v) || t.round(u, v) || [[-h, -h], [h, -h], [h, h], [-h, h]].some(([a, b]) => t.theirs(u + a, v + b, 0.02) || t.round(u + a, v + b))) {   // (partly in it: the rest of the cell in strips STRIP wide, so the two walls meet)
        left[k] = 1; const n = 4, w = CELL / n;
        for (let b = 0; b < n; b++) { let a0 = 0, was = -1; for (let a = 0; a <= n; a++) { const x = u - h + (a + 0.5) * w, z = v - h + (b + 0.5) * w, is = a === n ? -1 : t.round(x, z) ? 1 : t.theirs(x, z) ? -1 : 0; if (is === was) continue; if (was >= 0) strips.push([u - h + a0 * w, v - h + b * w, u - h + a * w, v - h + (b + 1) * w, was]); a0 = a; was = is; } }   // (0 earth, 1 the round place's floor)
        continue;
      }
      if (t.mates.some((m) => { const [a, b] = inTrench(m, t.X(u, v), t.Z(u, v)); return m.own(a, b) < own - 0.7; })) { left[k] = 1; continue; }
    }
    const d = t.near(u, v), e = t.earth(u, v);
    const over = dug(t.X(u, v), t.Z(u, v)); if (t.ground(u, v) - over > 0.02) low0[k] = 1;
    if (d < M && e - over > 0.04) { top[k] = e; thin[k] = t.ground(u, v) - over < 0.02 ? 1 - ease(0.05, 0.3, e - over) : 0; r2 = Math.max(r2, u * u + v * v); }
  }
  const done = new Uint8Array(nu * nv), blocks = [];
  for (const [a, b, c, d, way] of strips) blocks.push([a, b, c, d, low - 1.2, (way ? t.floor : t.earth)((a + c) / 2, (b + d) / 2), way]);
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
    const k = j * nu + i; if (done[k] || !(top[k] > -1e9)) continue;
    let lo = top[k], hi = top[k], w = 1, h = 1;
    const fits = (q) => { if (done[q] || way[q] !== way[k] || !(top[q] > -1e9)) return false; const a = Math.min(lo, top[q]), b = Math.max(hi, top[q]); if (b - a > EVEN) return false; lo = a; hi = b; return true; };
    while (w < LONG && i + w < nu && fits(k + w)) w++;
    grow: while (h < LONG && j + h < nv) { const a = lo, b = hi; for (let q = 0; q < w; q++) if (!fits(k + h * nu + q)) { lo = a; hi = b; break grow; } h++; }
    for (let b = 0; b < h; b++) for (let a = 0; a < w; a++) done[k + b * nu + a] = 1;
    blocks.push([u0 + i * CELL, v0 + j * CELL, u0 + (i + w) * CELL, v0 + (j + h) * CELL, low - 1.2, (lo + hi) / 2, way[k]]);
  }
  return { blocks, r: Math.sqrt(r2), grid: { u0, v0, nu, nv, top, way, thin, low: low0, left, strips } };
}

// where a soldier or a vehicle is against one: its own (u, v)
export const inTrench = (t, x, z) => [(x - t.x) * t.c + (z - t.z) * t.s, (z - t.z) * t.c - (x - t.x) * t.s];

// the top of the earth lying at (x, z), across the trench itself as if it were filled in, if it's no higher than most: what a vehicle
// rides on (map.groundAt); -Infinity: none there
export function earthAt(list, x, z, most) {
  for (const t of list) {
    if ((x - t.x) * (x - t.x) + (z - t.z) * (z - t.z) > (t.r + 1) * (t.r + 1)) continue;
    const [u, v] = inTrench(t, x, z), G = t.grid, i = Math.floor((u - G.u0) / CELL), j = Math.floor((v - G.v0) / CELL);
    if (i < 0 || j < 0 || i >= G.nu || j >= G.nv || !(G.top[j * G.nu + i] > -1e9)) continue;
    const y = t.earth(u, v); if (y <= most) return y;
  }
  return -Infinity;
}
// what drives is stopped at the edge: a hull's circle at (x, z) of radius r -> how to push it out, as [x, z, by] (a unit way), or null
export function atEdge(list, x, z, r, out) {
  for (const t of list) {
    if ((x - t.x) * (x - t.x) + (z - t.z) * (z - t.z) > (t.r + r) * (t.r + r)) continue;
    const [u, v] = inTrench(t, x, z); let best = r, du = 0, dv = 0;
    for (const q of t.plan) {
      let a = u - clamp(u, q[0], q[2]), b = v - clamp(v, q[1], q[3]), d = Math.sqrt(a * a + b * b); if (d >= best) continue;
      if (d < 1e-6) { a = 0; b = -1; d = 0; du = a; dv = b; best = 0; continue; }   // (in it, let down on it by a transport: out by the back)
      best = d; du = a / d; dv = b / d;
    }
    if (best < r) { out[0] = t.c * du - t.s * dv; out[1] = t.s * du + t.c * dv; out[2] = r - best; return out; }
  }
  return null;
}

// The place on one of `all` (layTrenches) that an end at (x, z) would join: the nearest end not joined yet, or the nearest along
// one's side (an end before a side), within `by` m -> [x, z, how far], or null
export function endNear(x, z, all, by = 3) {
  let best = null, near = by;
  const to = (X, Z, less) => { const d = Math.sqrt((X - x) * (X - x) + (Z - z) * (Z - z)); if (d < by && d * less < near) { near = d * less; best = [X, Z, near]; } };
  for (const t of all) {
    for (const [a, b] of mouthsOf(t)) to(t.X(a, b), t.Z(a, b), 0.6);
    const [a, b] = inTrench(t, x, z); for (const r of t.plan) if (r[4] !== 'up') { const p = clamp(a, r[0], r[2]), q = clamp(b, r[1], r[3]); to(t.X(p, q), t.Z(p, q), 1); }
  }
  return best;
}
// and where to put one so that one of its own ends does -> [x, z], or null
export function meet(o, all, by = 3) {
  const me = trenchOn(o, () => 0); let best = null;
  for (const [u, v] of mouthsOf(me)) { const x = me.X(u, v), z = me.Z(u, v), to = endNear(x, z, all, by); if (to && (!best || to[2] < best[2])) best = [o.x + to[0] - x, o.z + to[1] - z, to[2]]; }
  return best && [best[0], best[1]];
}
