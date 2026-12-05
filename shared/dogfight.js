// The dogfight over the edge (DOGFIGHT): every few minutes a fighter of each side meets the other's out past the
// battlefield's north or south edge, low enough to be seen from the fight, and they turn circles round each other - the
// one behind closing in, its guns going in bursts, the one ahead turning hard, then a scissors and the roles reversed -
// until one is shot down, falling burning out past the edge, or both break off and fly home. Who gets the kill, if
// anyone, follows the score (main.js goesOn, kind 14: the side ahead wins more). Scenery only: where they fly comes from
// the map, the seed and the server's clock (fightPlan, jetIn, fightKill), so every client sees the same fight. Nothing
// reaches the battle.

import { drawnGround } from './skirt.js';

// every: s a slot (one fight a slot); entry / fight / exit: s flying in straight, circling, flying out; v: m/s; R: the
// circle's radius (m), sway: how much it breathes; out: its middle past the square's edge (m), along: within that of the
// front's line; lift: m over the highest ground under its circle, bob: m up and down; gap: m between their circles (the
// one ahead inside); lag: how far round the circle (rad) the one behind starts, close: how near it gets, swap: how far
// ahead it ends up after the scissors; burst / on: s between the start of one burst of fire and the next, and of that
// firing; reach: the lag (rad) under which it fires; keep: how far past where anyone can go (hardBound) a wreck must come
// down; g: m/s^2 a stricken fighter falls at, drag: how fast it loses its way (1/s); miss: the share of its chances the
// one behind doesn't make good
export const DOGFIGHT = { every: 150, entry: 14, fight: 64, exit: 16, v: 105, R: 270, sway: 45, out: 290, along: 150, lift: 150, bob: 28, gap: 26,
  lag: 1.2, close: 0.12, swap: 0.35, burst: 2.6, on: 1.0, reach: 0.4, keep: 60, g: 7, drag: 0.2, miss: 0.45 };

function hash(a, b, c) {
  let h = Math.imul((a | 0) ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul((b | 0) + 0x632be5ab, 0xc2b2ae35) ^ Math.imul((c | 0) + 0x27d4eb2f, 0x165667b1);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
const ease = (k) => (k <= 0 ? 0 : k >= 1 ? 1 : k * k * (3 - 2 * k));

// -> { sites: [south's, north's] ({ cx, cy, cz, side }), mean, seed, hb, map } (null without HQs)
export function dogfightField(map) {
  if (!map.hqs || map.hqs.length < 2) return null;
  const D = DOGFIGHT, half = map.half, E = half + (map.skirt?.width ?? 0);
  let mean = 0, n0 = 0;
  for (let u = -E; u < E; u += 10) for (const [x, z] of [[u, -E], [E, u], [-u, E], [-E, -u]]) { mean += map.heightAt(x, z); n0++; }
  mean /= n0;
  const mid = (map.hqs[0].x + map.hqs[1].x) / 2;
  const sites = [-1, 1].map((side) => {
    const cx = mid + (hash(map.seed ?? 0, side + 2, 5) * 2 - 1) * D.along, cz = side * (half + D.out);
    let hi = 0;
    for (let a = 0; a < 24; a++) for (const r of [0, 0.5, 1, 1.15]) { const R = (D.R + D.sway + D.gap) * r, x = cx + Math.cos(a / 24 * Math.PI * 2) * R, z = cz + Math.sin(a / 24 * Math.PI * 2) * R; hi = Math.max(hi, ground(map, x, z, mean)); }
    return { cx, cy: hi + D.lift, cz, side };
  });
  return { sites, mean, seed: map.seed ?? 0, hb: map.hardBound ?? E, map };
}
function ground(map, x, z, mean) { return Math.max(0, Math.max(Math.abs(x), Math.abs(z)) < map.half ? map.heightAt(x, z) : drawnGround(map, x, z, mean)); }

// slot n's fight -> { n, S (its site), s (+1 counter-clockwise, -1 clockwise, seen from above), a (the team behind at
// first), th0 (the angle the one ahead starts at) }
export function fightPlan(F, n) {
  return { n, S: F.sites[hash(F.seed, n, 1) < 0.5 ? 0 : 1], s: hash(F.seed, n, 2) < 0.5 ? 1 : -1, a: hash(F.seed, n, 3) < 0.5 ? 0 : 1, th0: hash(F.seed, n, 4) * Math.PI * 2 };
}
// how far round the circle the first one behind trails the other at u s into the fight (rad; < 0: the other is behind)
export function lagAt(u) {
  const D = DOGFIGHT, T = D.fight;
  if (u < 0.4 * T) return D.lag + (D.close - D.lag) * ease(u / (0.4 * T));
  if (u < 0.6 * T) return D.close + (-D.swap - D.close) * ease((u - 0.4 * T) / (0.2 * T));
  return -D.swap + (D.swap - D.close) * ease((u - 0.6 * T) / (0.4 * T));
}
// team's place at u s into the fight, on its circle (u past the fight's ends: straight on along its way)
function circle(P, team, u, out) {
  const D = DOGFIGHT, S = P.S, behind = team === P.a, w = D.v / D.R;
  const th = P.th0 + P.s * w * u - (behind ? P.s * lagAt(u) : 0);
  const R = D.R + D.sway * Math.sin(u * 0.13 + P.n) + (behind ? D.gap / 2 : -D.gap / 2) * (1 - 2 * ease((u - 0.4 * D.fight) / (0.2 * D.fight)));
  out[0] = S.cx + Math.cos(th) * R; out[2] = S.cz + Math.sin(th) * R;
  out[1] = S.cy + D.bob * Math.sin(u * 0.21 + team * 1.7 + P.n);
  return out;
}
const pa = [0, 0, 0], pb = [0, 0, 0];
function placeAt(P, team, u, out) {   // the circle, and the straight lines in and out along its way at the ends
  const D = DOGFIGHT;
  if (u >= 0 && u <= D.fight) return circle(P, team, u, out);
  const e = u < 0 ? 0 : D.fight, d = u - e;
  circle(P, team, e, pa); circle(P, team, e + (u < 0 ? 0.05 : -0.05), pb);
  const k = (u < 0 ? 1 : -1) / 0.05;
  out[0] = pa[0] + (pb[0] - pa[0]) * k * d; out[1] = pa[1] + (pb[1] - pa[1]) * k * d + (u > 0 ? 0.08 * d * d : 0); out[2] = pa[2] + (pb[2] - pa[2]) * k * d;
  return out;
}

// the kill in slot n's fight, if one goes: goes(team): whether that team gets one (the client's goesOn) -> null (both
// break off), or { victim, killer, uHit (s into the fight), hit: [x, y, z], vx, vy, vz (its way at the hit), uCrash,
// crash: [x, y, z], sea } - the first one behind's chance late in its chase, else the other's after the scissors; none
// where the wreck would come down short of `keep` past where anyone can go
export function fightKill(F, P, goes) {
  const D = DOGFIGHT, T = D.fight, map = F.map;
  for (const [killer, w0, w1] of [[P.a, 0.3, 0.42], [1 - P.a, 0.8, 0.95]]) {
    if (hash(F.seed, P.n, 6 + killer) < D.miss || !goes(killer)) continue;   // (its chance: it gets the shot `1 - miss` of the time, if its side goes)
    const victim = 1 - killer, p = [0, 0, 0], q = [0, 0, 0];
    for (let u = w0 * T; u <= w1 * T; u += 0.25) {
      placeAt(P, victim, u, p); placeAt(P, victim, u + 0.05, q);
      const vx = (q[0] - p[0]) / 0.05, vy = (q[1] - p[1]) / 0.05, vz = (q[2] - p[2]) / 0.05, hs = Math.hypot(vx, vz), pl = Math.hypot(p[0], p[2]) || 1;
      if ((vx * p[0] + vz * p[2]) / (hs * pl) < 0.5) continue;   // (heading out, away from the battlefield)
      let tau = 0, x = p[0], y = p[1], z = p[2];
      for (; tau < 40; tau += 0.1) {
        const k = (1 - Math.exp(-D.drag * tau)) / D.drag;
        x = p[0] + vx * k; z = p[2] + vz * k; y = p[1] + vy * Math.min(tau, 1) - 0.5 * D.g * tau * tau;
        if (y <= ground(map, x, z, F.mean)) break;
      }
      if (Math.max(Math.abs(x), Math.abs(z)) < F.hb + D.keep) continue;
      const gy = ground(map, x, z, F.mean);
      return { victim, killer, uHit: u, hit: p.slice(), vx, vy, vz, uCrash: u + tau, crash: [x, gy, z], sea: gy <= 0.01 && drawnGround(map, x, z, F.mean) < 0 };
    }
  }
  return null;
}

// team's fighter `tau` s into slot n (P its plan, K its kill or null) -> null (not in the air), or o: { x, y, z, yaw,
// pitch, roll, vx, vy, vz, hit (s since it was shot down; -1 not), firing (whether its guns are going), at (the team it's
// firing at's place, [x, y, z]) }
export function jetIn(F, P, K, team, tau, o = {}) {
  const D = DOGFIGHT, u = tau - D.entry;
  if (u < -D.entry || u > D.fight + D.exit) return null;
  o.hit = -1; o.firing = false;
  if (K && K.victim === team && u >= K.uHit) {   // shot down: falling, losing its way, rolling over and over
    const s = u - K.uHit;
    if (u > K.uCrash) return null;
    const k = (1 - Math.exp(-D.drag * s)) / D.drag, e = Math.exp(-D.drag * s);
    o.x = K.hit[0] + K.vx * k; o.z = K.hit[2] + K.vz * k; o.y = K.hit[1] + K.vy * Math.min(s, 1) - 0.5 * D.g * s * s;
    o.vx = K.vx * e; o.vz = K.vz * e; o.vy = (s < 1 ? K.vy : 0) - D.g * s;
    o.yaw = Math.atan2(-o.vx, -o.vz); o.pitch = Math.atan2(o.vy, Math.hypot(o.vx, o.vz)); o.roll = s * (1.5 + s * 0.3) * (P.s > 0 ? 1 : -1);
    o.hit = s;
    return o;
  }
  if (K && K.killer === team && u > K.uHit + 3) {   // (the victor: done, it breaks off and climbs out along its way)
    placeAt(P, team, K.uHit + 3, pa); placeAt(P, team, K.uHit + 3.05, pb);
    const d = u - K.uHit - 3, vx = (pb[0] - pa[0]) / 0.05, vz = (pb[2] - pa[2]) / 0.05;
    o.x = pa[0] + vx * d; o.y = pa[1] + 6 * d; o.z = pa[2] + vz * d; o.vx = vx; o.vy = 6; o.vz = vz;
    o.yaw = Math.atan2(-vx, -vz); o.pitch = Math.atan2(6, D.v); o.roll = 0;
    if (u > K.uHit + 3 + D.exit) return null;
    return o;
  }
  placeAt(P, team, u, o3); placeAt(P, team, u + 0.05, o4);
  o.x = o3[0]; o.y = o3[1]; o.z = o3[2];
  o.vx = (o4[0] - o3[0]) / 0.05; o.vy = (o4[1] - o3[1]) / 0.05; o.vz = (o4[2] - o3[2]) / 0.05;
  const hs = Math.hypot(o.vx, o.vz);
  o.yaw = Math.atan2(-o.vx, -o.vz); o.pitch = Math.atan2(o.vy, hs);
  const bank = Math.atan(D.v * D.v / (9.8 * D.R)) * Math.min(ease((u + 3) / 3), ease((D.fight + 3 - u) / 3));
  o.roll = P.s * bank;   // (into the turn: the air war's turns, mat4.compose's roll)
  // its guns: in bursts while it's behind and close
  const lag = lagAt(u), behind = (team === P.a) === (lag > 0);
  const foeDown = K && K.victim !== team && u >= K.uHit;
  o.firing = u > 0 && u < D.fight && behind && Math.abs(lag) < D.reach && !foeDown && !(K && K.victim === team) && ((u + team * 0.9) % D.burst) < D.on;
  if (o.firing) { placeAt(P, 1 - team, u + 0.3, o3); o.at = o.at || [0, 0, 0]; o.at[0] = o3[0]; o.at[1] = o3[1]; o.at[2] = o3[2]; }
  return o;
}
const o3 = [0, 0, 0], o4 = [0, 0, 0];

// when slot n begins (s on the server's clock)
export function fightStart(n) { return n * DOGFIGHT.every; }
