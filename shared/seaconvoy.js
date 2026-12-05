// The convoy at sea (SEACONVOY; the archipelago): every few minutes one side's merchant convoy - three freighters in
// line ahead, a destroyer leading and another off their seaward beam - steams past far out beyond the second carrier's
// line, the sides' convoys in turn, each the other way from the last. Now and then the enemy's submarine gets one of the
// freighters as it passes the map: a column of water at its side, fire, and it slows to a stop, lists and settles by the
// stern, burning, its boats pulling away, until its bow rises and it slides under; the escorts lay depth charges
// astern. Whether a convoy is attacked follows the score (main.js goesOn, kind 15: the enemy ahead attacks more).
// Scenery only, out of anyone's reach: where the lane lies comes from the map (seaLane), each pass from the seed and the
// server's clock (passPlan, shipOf), so every client sees the same. Nothing reaches the fight.

import { carrierCourses } from './carrier.js';
import { farGround } from './skirt.js';

// out: the lane past the second carrier's line (m), step / most: how far it steps out where the sea is too shallow and
// how far at most; deep: the sea under its ships must be deeper than this; X: how far out along x a pass begins and ends
// (past any camera's far plane from the battlefield); speed: m/s; every: s between passes (one side's, then the
// other's); gap: m between the freighters; lead: m the leading destroyer steams ahead of the first; beam: m the other
// stands off seaward abreast the middle one; hit: the share of the way from the middle to X within which the torpedo
// strikes (so it's in sight); chance: the share of attacks that find a mark; coast: s it takes the stricken ship to lose
// its way; settle: s it lists and settles, plunge: s its last slide under; list / trim: how far it heels and goes down by
// the stern before the plunge; charges: depth charges laid astern of the escorts, from `dc` s after the hit, `dcGap` s apart
export const SEACONVOY = { out: 330, step: 30, most: 700, deep: -8, X: 1600, speed: 6.5, every: 720, gap: 240, lead: 300, beam: 140,
  hit: 0.35, chance: 0.75, coast: 22, settle: 170, plunge: 55, list: 0.3, trim: 0.09, charges: 10, dc: 25, dcGap: 3.2 };

function hash(a, b, c) {
  let h = Math.imul((a | 0) ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul((b | 0) + 0x632be5ab, 0xc2b2ae35) ^ Math.imul((c | 0) + 0x27d4eb2f, 0x165667b1);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
const ease = (k) => (k <= 0 ? 0 : k >= 1 ? 1 : k * k * (3 - 2 * k));

// clear(z): whether a lane along x at z keeps off the other showpieces (the client's). -> null (not the archipelago, or
// no deep lane), or { z (the lane: the freighters' line), side (+1 / -1: which side of the map), seed }
export function seaLane(map, clear = () => true) {
  if (map.biome !== 'islands') return null;
  const cs = carrierCourses(map), c = cs[1] || cs[0];
  if (!c) return null;
  const S = SEACONVOY;
  for (let out = S.out; out <= S.most; out += S.step) {
    const z = c.side * (c.D + out);
    let ok = clear(z) && clear(z + c.side * S.beam);
    for (let x = -S.X; ok && x <= S.X; x += 25) for (const dz of [-20, 0, 20, S.beam - 20, S.beam, S.beam + 20]) if (farGround(map, x, z + c.side * dz) > S.deep) { ok = false; break; }
    if (ok) return { z, side: c.side, seed: map.seed ?? 0 };
  }
  return null;
}

// when pass n begins (s on the server's clock); its side (whose convoy: n's parity) and its way along x
export function passStart(n) { return n * SEACONVOY.every; }
// pass n -> { n, team, dir (+1: toward +x), hit: null, or { ship (0-2), tau (s into the pass it strikes), x, z } }.
// goes(enemy): whether the enemy's submarine attacks this one (the client's goesOn)
export function passPlan(L, n, goes = () => true) {
  const S = SEACONVOY, team = ((n % 2) + 2) % 2, dir = hash(L.seed, n, 1) < 0.5 ? 1 : -1;
  const P = { n, team, dir, hit: null };
  if (hash(L.seed, n, 2) >= S.chance || !goes(1 - team)) return P;
  const ship = Math.floor(hash(L.seed, n, 3) * 3), xh = (hash(L.seed, n, 4) * 2 - 1) * S.X * S.hit;
  const tau = (xh * dir + S.X + S.lead + ship * S.gap) / S.speed;   // (when that freighter reaches xh)
  P.hit = { ship, tau, x: xh, z: L.z };
  return P;
}

// ship k of pass P `tau` s in (k 0-2 the freighters from the head of the line, 3 the leading destroyer, 4 the beam one)
// -> null (not in sight: before it sets out, past X, or gone under), or o: { x, y (its waterline's height), z, yaw,
// pitch (bow up), roll, vx, vz, hit (s since it was struck; -1 not), lost (0..1: how far it's settled) }
export function shipOf(L, P, k, tau, o = {}) {
  const S = SEACONVOY, back = k < 3 ? k * S.gap : k === 3 ? -S.lead : S.gap;
  let x = P.dir * (-S.X - S.lead + S.speed * tau - back), v = S.speed;   // (the leading destroyer sets out at X)
  o.z = L.z + (k === 4 ? L.side * S.beam : 0);
  o.y = 0; o.pitch = 0; o.roll = Math.sin(tau * 0.31 + k * 1.7) * 0.012; o.hit = -1; o.lost = 0;
  const H = P.hit;
  if (H && k === H.ship && tau > H.tau) {   // struck: losing its way, listing and settling by the stern, then the plunge
    const u = tau - H.tau;
    if (u > S.settle + S.plunge) return null;
    const run = S.speed * S.coast * (1 - Math.exp(-u / S.coast));
    x = H.x + P.dir * run; v = S.speed * Math.exp(-u / S.coast);
    const s = ease(u / S.settle), p = ease((u - S.settle) / S.plunge);
    o.roll = L.side * S.list * s * (1 + p * 0.6);
    o.pitch = S.trim * s + 0.7 * ease(p * 1.6);   // (its bow lifting high first, then the slide under)
    o.y = -1.5 * s - 62 * Math.pow(p, 2.5);
    o.hit = u; o.lost = Math.min(1, u / (S.settle + S.plunge));
  }
  if (Math.abs(x) > S.X + 200) return null;
  o.x = x; o.vx = P.dir * v; o.vz = 0;
  o.yaw = P.dir > 0 ? -Math.PI / 2 : Math.PI / 2;
  return o;
}

// depth charge i (0..charges-1) of pass P -> null (no attack), or { tau (s into the pass it goes off), x, z }: laid
// astern of the escorts round where the freighter was struck
export function chargeOf(L, P, i) {
  const S = SEACONVOY, H = P.hit;
  if (!H) return null;
  const tau = H.tau + S.dc + i * S.dcGap + hash(P.n, i, 5) * 1.2;
  const ahead = (i % 2 ? 1 : -1) * 60 + (hash(P.n, i, 6) - 0.5) * 120;
  return { tau, x: H.x + P.dir * (120 + i * 18) + ahead * 0.3, z: L.z + L.side * (S.beam * 0.5 + (hash(P.n, i, 7) - 0.5) * 90) };
}
// the lifeboats (j 0-1) of pass P's stricken freighter `u` s after it was struck -> null, or o: { x, z, yaw }: lowered
// at `30 + 8 j` s from where it lost its way, pulling away toward the map at 1.6 m/s, gone a minute after it sinks
export function boatOf(L, P, j, u, o = {}) {
  const S = SEACONVOY, H = P.hit;
  if (!H || u < 30 + 8 * j || u > S.settle + S.plunge + 60) return null;
  const s = u - 30 - 8 * j, rest = H.x + P.dir * S.speed * S.coast;
  o.x = rest + P.dir * ((j ? 1 : -1) * (14 + s * 0.4)); o.z = L.z - L.side * (12 + s * 1.6);
  o.yaw = (L.side > 0 ? 0 : Math.PI) + (j ? 0.3 : -0.3);
  return o;
}
