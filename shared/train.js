// The armoured train (shared/map.js RAIL: map.railways): two armoured wagons and the locomotive at one end, running on its own
// along the railway across the battlefield - out to the buffer stops at one end, a wait, and back - and braking to stop
// short of where the line is cut (a piece of its track destroyed: map.alive). Each car is a vehicle (VT.TRAIN_LOCO,
// VT.TRAIN_CAR; shared/vehicles.js) carrying the whole train's state (v.rs: metres along the line of its middle car,
// v.rv: speed, v.rd: which way, v.rw: s left waiting) and which car it is (v.car 0-2: offset along the line) on which
// line (v.line), so a gunner aboard predicts it exactly as the server moves it. Lengths along the line are horizontal
// (Math.sqrt of the squares: the same in every engine).

import { RAIL } from './map.js';

// vmax: m/s; accel / brake: m/s^2 it gathers speed at and stops at; dwell: s it waits at a buffer or a cut before going
// back; gap: m between the cars' middles; ends: m beyond the train's end cars' middles to their buffers; margin: m it
// stops short of a cut. car[type]: a car's footprint (l long, w wide), its deck's height over the rails (null: none to
// stand on), its walls' top and thickness
// fix: an engineer mending a cut - within `reach` m of the cut piece's line, standing still, `secs` s alone (two at
// once twice as fast), `score` for whoever finishes it (server/game.js mendRail)
export const TRAIN = { vmax: 7, accel: 0.45, brake: 0.8, dwell: 12, gap: 13.5, ends: 6.5, margin: 2,
  fix: { reach: 2.6, secs: 8, score: 60 },
  car: { 10: { l: 12, w: 3.0, deck: null, top: 3.6, wall: 0 }, 11: { l: 12, w: 3.0, deck: 1.15, top: 2.0, wall: 0.25 } } };
export const TRAIN_CARS = [11, 11, 10];   // (wagon, wagon, locomotive: along the line - the locomotive at an end, never between the wagons)
// the inner wagon's 30 mm (the one beside the locomotive) doesn't fire straight ahead over the outer wagon: within
// this either side of its front it holds its fire (wagonGunMasked; it still traverses across)
export const INNER_GUN_CLEAR = 0.3;

// a line's horizontal metres from its first point (worked out once a line)
export function railCum(rw) {
  if (!rw._cum) {
    const P = rw.pts, c = [0];
    for (let i = 1; i < P.length; i++) { const dx = P[i][0] - P[i - 1][0], dz = P[i][2] - P[i - 1][2]; c.push(c[i - 1] + Math.sqrt(dx * dx + dz * dz)); }
    rw._cum = c;
  }
  return rw._cum;
}
// where s metres along the line is -> out [x, y, z, yaw (facing along the line, mat4.compose's), pitch (nose up)]
export function railAt(rw, s, out = [0, 0, 0, 0, 0]) {
  const C = railCum(rw), P = rw.pts, n = P.length;
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (C[m] <= s) lo = m; else hi = m; }
  const a = P[lo], b = P[hi], L = C[hi] - C[lo] || 1, u = Math.max(0, Math.min(1, (s - C[lo]) / L));
  out[0] = a[0] + (b[0] - a[0]) * u; out[1] = a[1] + (b[1] - a[1]) * u; out[2] = a[2] + (b[2] - a[2]) * u;
  out[3] = Math.atan2(-(b[0] - a[0]), -(b[2] - a[2])); out[4] = Math.atan2(b[1] - a[1], L);
  return out;
}
// how far its middle car may run either way: its end cars' buffers inside the combat line (RAIL.end)
export function trainLimits(map, rw) {
  if (rw._lim) return rw._lim;
  const C = railCum(rw), P = rw.pts, stop = (map.playBound ?? map.half - 12) - RAIL.end, reach = TRAIN.gap + TRAIN.ends;
  let a = 0, b = P.length - 1;
  while (a < P.length - 1 && P[a][2] < -stop) a++;
  while (b > 0 && P[b][2] > stop) b--;
  rw._lim = [C[a] + reach, C[b] - reach];
  return rw._lim;
}
// the nearest a cut lets the middle car come, running `dir` from s (null: none in its way); a cut under the train
// itself holds it where it is
function cutAhead(map, rw, s, dir) {
  const C = railCum(rw), P = Math.round(RAIL.piece / RAIL.step), reach = TRAIN.gap + TRAIN.ends + TRAIN.margin, alive = map.alive;
  let best = null;
  for (let k = 0; k < rw.pieces.length; k++) {
    if (alive[rw.pieces[k]]) continue;
    const s0 = C[Math.min(C.length - 1, k * P)], s1 = C[Math.min(C.length - 1, (k + 1) * P)];
    if (s1 > s - reach && s0 < s + reach) return s;   // (under it)
    const at = dir > 0 ? s0 - reach : s1 + reach;
    if ((at - s) * dir >= 0 && (best === null || (at - best) * dir < 0)) best = at;
  }
  return best;
}
// the cut piece of track (its box id; -1: none) nearest (x, y, z) within `reach` m of its line, on any railway
export function railCut(map, x, y, z, reach = TRAIN.fix.reach) {
  const P = Math.round(RAIL.piece / RAIL.step), alive = map.alive;
  let best = -1, bd = reach;
  for (const rw of map.railways || []) {
    const pts = rw.pts;
    for (let k = 0; k < rw.pieces.length; k++) {
      if (alive[rw.pieces[k]]) continue;
      for (let i = k * P; i < Math.min(pts.length - 1, (k + 1) * P); i++) {
        const a = pts[i], b = pts[i + 1], ex = b[0] - a[0], ez = b[2] - a[2], L2 = ex * ex + ez * ez || 1;
        const u = Math.max(0, Math.min(1, ((x - a[0]) * ex + (z - a[2]) * ez) / L2));
        if (Math.abs(y - (a[1] + (b[1] - a[1]) * u)) > 2.5) continue;
        const dx = a[0] + ex * u - x, dz = a[2] + ez * u - z, d = Math.sqrt(dx * dx + dz * dz);
        if (d < bd) { bd = d; best = rw.pieces[k]; }
      }
    }
  }
  return best;
}
// where a piece of track is (its middle on the line): for the bots walking to a cut and the client's work sparks
export function railPieceAt(map, id) {
  const P = Math.round(RAIL.piece / RAIL.step);
  for (const rw of map.railways || []) {
    const k = rw.pieces.indexOf(id);
    if (k >= 0) return rw.pts[Math.min(rw.pts.length - 1, k * P + (P >> 1))];
  }
  return null;
}
// up on the line at point i of pts: beside the rails, about as high as they are (on the deck, not under it)
const upOn = (pts, i, x, y, z) => Math.hypot(pts[i][0] - x, pts[i][2] - z) < RAIL.half + 1.5 && Math.abs(y - pts[i][1]) < 1.6;
export const onRail = (map, x, y, z) => (map.railways || []).some((rw) => rw.pts.some((_, i) => upOn(rw.pts, i, x, y, z)));
// where to walk to mend piece id from (x, y, z): the piece itself on the ground; on the deck, up onto it first - from
// below, the nearer end of the deck inside the combat area (where the line comes down onto the ground), then along the
// line a few steps at a time (the bots, server/bots.js: they had stood on the ground under a cut in the deck for good);
// cars: the train's [x, z]s - an end with the train standing on the deck between it and the cut is taken only if both are
export function railMendGoal(map, id, x, y, z, cars = []) {
  const P = Math.round(RAIL.piece / RAIL.step);
  for (const rw of map.railways || []) {
    const k = rw.pieces.indexOf(id);
    if (k < 0) continue;
    const pts = rw.pts, n = pts.length, m = Math.min(n - 1, k * P + (P >> 1)), at = pts[m];
    if (!rw.deck?.[m]) return at;
    let i0 = 0, bd = Infinity;
    for (let i = 0; i < n; i++) { const d = Math.hypot(pts[i][0] - x, pts[i][2] - z); if (d < bd) { bd = d; i0 = i; } }
    if (upOn(pts, i0, x, y, z)) return Math.abs(m - i0) <= 3 ? at : pts[i0 + Math.sign(m - i0) * 3];   // (up on it: along the line)
    const end = (dir) => { let i = m; while (i + dir >= 0 && i + dir < n && rw.deck[i]) i += dir; return Math.abs(pts[i][2]) < map.playBound && !rw.deck[i] ? i : -1; };
    const ends = [end(-1), end(1)].filter((i) => i >= 0);
    if (!ends.length) return at;
    const near = (q) => { let b = 0, e = Infinity; for (let i = 0; i < n; i++) { const d = Math.hypot(pts[i][0] - q[0], pts[i][2] - q[1]); if (d < e) { e = d; b = i; } } return e < 4 ? b : -1; };
    const on = cars.map(near).filter((i) => i >= 0), L = TRAIN.car[11].l / 2 / RAIL.step + 1;   // (a car's line index, and half a car in steps)
    const cost = (i) => Math.hypot(pts[i][0] - x, pts[i][2] - z) + Math.abs(i - m) * RAIL.step + (on.some((c) => c >= Math.min(i, m) - L && c <= Math.max(i, m) + L) ? 1000 : 0);
    return pts[ends.reduce((a, b) => (cost(b) < cost(a) ? b : a))];
  }
  return null;
}
// one step of the train's state T ({ rs, rv, rd, rw }: a car vehicle carries it) on line rw
export function trainStep(T, map, rw, dt) {
  if (T.rw > 0) { T.rv = 0; T.rw -= dt; if (T.rw <= 0) { T.rw = 0; T.rd = -T.rd; } return; }
  const [lo, hi] = trainLimits(map, rw), cut = cutAhead(map, rw, T.rs, T.rd);
  let stop = T.rd > 0 ? hi : lo;
  if (cut !== null) stop = T.rd > 0 ? Math.min(stop, cut) : Math.max(stop, cut);
  const left = (stop - T.rs) * T.rd;
  if (left <= 0.02 && T.rv <= 0.05) { T.rv = 0; T.rw = TRAIN.dwell; return; }   // (at its buffer, or held by a cut: a wait, then back)
  const want = Math.min(TRAIN.vmax, Math.sqrt(2 * TRAIN.brake * Math.max(0, left)));
  T.rv = T.rv < want ? Math.min(want, T.rv + TRAIN.accel * dt) : Math.max(want, T.rv - TRAIN.brake * 2 * dt);
  T.rs += T.rd * Math.min(T.rv * dt, Math.max(0, left));
}
// place car v where the train's state has it (and step that state by dt first)
const tp = [0, 0, 0, 0, 0];
export function trainPlace(v, map, dt = 0) {
  const rw = map.railways?.[v.line];
  if (!rw) return;
  if (dt > 0) trainStep(v, map, rw, dt);
  railAt(rw, v.rs + (v.car - 1) * TRAIN.gap, tp);
  if (dt > 0) { v.vx = (tp[0] - v.x) / dt; v.vy = (tp[1] - v.y) / dt; v.vz = (tp[2] - v.z) / dt; } else { v.vx = v.vy = v.vz = 0; }
  const yaw0 = v.yaw;
  v.x = tp[0]; v.y = tp[1]; v.z = tp[2]; v.yaw = tp[3]; v.pitch = tp[4]; v.roll = 0; v.onGround = 1;
  if (TRAIN_CARS[v.car] === 11) { v.yaw = tp[3] > 0 ? tp[3] - Math.PI : tp[3] + Math.PI; v.pitch = -tp[4]; }   // (the wagons turned to face away from the locomotive: the outer one's gun at the train's end, the inner one's machine gun by the locomotive)
  // a wagon's gun turns with it round the curves (laid by its gunner relative to the world, it stays in its arc)
  if (typeof yaw0 === 'number' && typeof v.turret === 'number') { let d = v.yaw - yaw0; d -= Math.round(d / (2 * Math.PI)) * 2 * Math.PI; v.turret += d; v.turret -= Math.round(v.turret / (2 * Math.PI)) * 2 * Math.PI; }
  else if (typeof v.turret !== 'number' || yaw0 === undefined) v.turret = v.yaw;
  v.throttle = v.rv > 0.2 ? 1 : 0;
}
// is a wagon's 30 mm laid over the other wagon (the inner wagon's, within INNER_GUN_CLEAR of its front)? It holds its fire
export function wagonGunMasked(v) {
  if (TRAIN_CARS[v.car] !== 11 || TRAIN_CARS[v.car - 1] !== 11) return false;   // (the outer wagon: nothing ahead of it)
  let rel = v.turret - v.yaw; rel -= Math.round(rel / (2 * Math.PI)) * 2 * Math.PI;
  return Math.abs(rel) < INNER_GUN_CLEAR;
}
// a train newly made on line rw at the server's tick: its middle where the line crosses the middle of the map, setting
// out (each round alike: the same on every map that has one)
export function trainStart(map, rw) {
  const [lo, hi] = trainLimits(map, rw);
  return { rs: (lo + hi) / 2, rv: 0, rd: 1, rw: 0 };
}

// A car's hull is solid to soldiers on foot, and a wagon's deck inside its armoured walls can be stood on and ridden
// (as a boat's: boatSolid in vehicles.js); the server for everyone, the client for its own soldier. Returns true if s moved.
// a soldier (s) moved k m along (nx, nz), out of what's solid, and no longer going into it (the train's cars, and the
// vehicles': shared/vehicles.js)
export function pushOff(s, nx, nz, k) {
  s.x += nx * k; s.z += nz * k;
  const vn = s.vx * nx + s.vz * nz;
  if (vn * k < 0) { s.vx -= nx * vn; s.vz -= nz * vn; }
}
// whether a soldier on foot (s) stands on one of the train's cars: over it, up off the rails. The server's judge of who holds the
// train (game.js aboard) and the client's word of it alike
export function standsOnCar(s, v) {
  const R = TRAIN.car[v.type], dx = s.x - v.x, dz = s.z - v.z, lx = dx * Math.cos(v.yaw) - dz * Math.sin(v.yaw), lz = -dx * Math.sin(v.yaw) - dz * Math.cos(v.yaw);
  return Math.abs(lx) < R.w / 2 + 0.2 && Math.abs(lz) < R.l / 2 + 0.2 && s.y > v.y + 0.7 && s.y < v.y + R.top + 1.5;
}
export function trainSolid(s, v, radius = 0.35, height = 1.8, dt = 0) {
  const R = TRAIN.car[v.type];
  if (!R || !v.alive || s.veh >= 0) return false;
  if (s.y > v.y + R.top + 0.6 || s.y + height < v.y - 0.3) return false;
  const fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw), rx = Math.cos(v.yaw), rz = -Math.sin(v.yaw);
  const dx = s.x - v.x, dz = s.z - v.z, lx = dx * rx + dz * rz, lz = dx * fx + dz * fz, hw = R.w / 2, hl = R.l / 2;
  const ox = hw + radius - Math.abs(lx), oz = hl + radius - Math.abs(lz);
  if (ox <= 0 || oz <= 0) return false;
  const slope = lz * Math.tan(v.pitch || 0);   // (the car's floor follows the line's grade)
  if (R.deck !== null) {
    const deck = v.y + slope + R.deck, top = v.y + slope + R.top, iw = hw - R.wall - radius, il = hl - R.wall - radius;
    if (Math.abs(lx) < hw - R.wall && Math.abs(lz) < hl - R.wall && s.y >= deck - 0.55) {   // aboard (or stepping down into it)
      if (s.y > deck + 0.06 && s.vy > 0) return false;   // jumping
      if (s.y < top - 0.2) {   // inside its walls: kept in
        const cx = Math.max(-iw, Math.min(iw, lx)), cz = Math.max(-il, Math.min(il, lz));
        if (cx !== lx || cz !== lz) { s.x += rx * (cx - lx) + fx * (cz - lz); s.z += rz * (cx - lx) + fz * (cz - lz); }
      }
      if (s.y > deck + 0.3) return true;   // still falling onto it
      s.y = deck; if (s.vy < 0) s.vy = 0; s.onGround = 1;
      s.x += (v.vx || 0) * dt; s.z += (v.vz || 0) * dt;
      return true;
    }
    if (s.y >= top - 0.25) return false;   // over its walls (stepping in)
  }
  if (ox < oz) pushOff(s, rx, rz, Math.sign(lx || 1) * ox); else pushOff(s, fx, fz, Math.sign(lz || 1) * oz);
  return true;
}
