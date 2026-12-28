// The transport plane's pass (PASS in constants.js). At a round's start a plane of each side flies in over its HQ and
// sweeps in past the middle of the map in one gentle curve - passing it `mid` m to its own right, so the two sides'
// planes keep apart, the second side's `stack` m higher - and holds its height over its drop zone (from just short of its
// HQ to past the middle) while that side's soldiers may jump from its ramp (AIRDROP_SPAWN, the deploy screen's Airdrop),
// then banks away the way it was curving, climbing, and leaves.
//
// The path is worked out from the map alone (the HQs, the flags, the combat area's line and the ground under the way), so
// the server - where the jumpers leave the ramp - and every client - which draws the plane - agree; only the tick it set
// out is sent (E.PASS, and WELCOME for one under way). Nothing collides with it, and it can't be shot down.
//
// A saved map may give a side a route of its own, drawn in the level editor (saved.airdrop: one a team, null for the usual
// one): { from, to: [x, z] the drop zone's two ends, via: [[x, z], ...] the points it bends through between them (none, or
// absent: straight), agl: its height over the ground there, left: which way it banks after }.
import { PASS } from './constants.js';
import { airshipCourse } from './airship.js';

// what's wrong with a route of a map's own whose combat area's line is `bound` m from its middle, or null
export function dropFault(v, bound) {
  const most = bound - PASS.inside, pts = [v.from, ...(v.via ?? []), v.to];
  for (const [x, z] of pts) if (!(Math.abs(x) <= most && Math.abs(z) <= most)) return `the drop zone must lie inside the combat area, ${PASS.inside} m from its line`;
  if (pts.length > PASS.viaMost + 2) return `the route bends through ${PASS.viaMost} points at most`;
  if (pts.length > 2 && pts.some((p, k) => k && !(Math.hypot(p[0] - pts[k - 1][0], p[1] - pts[k - 1][1]) >= PASS.apart))) return `the route’s points must be at least ${PASS.apart} m apart`;
  const W = curve(pts);
  if (!(W.L >= PASS.minDrop)) return `the drop zone must be at least ${PASS.minDrop} m long`;
  if (!(v.agl >= PASS.aglLeast && v.agl <= PASS.aglMost)) return `the plane flies ${PASS.aglLeast} to ${PASS.aglMost} m over the drop zone`;
  for (let k = 0; k <= W.n; k++) if (!(Math.abs(W.x[k]) < bound && Math.abs(W.z[k]) < bound)) return 'the curve swings out of the combat area';
  if (W.tight > 1 / PASS.bendR) return 'the plane can’t turn that sharply: a wider bend';
  return null;
}

// The curve through the points (as a road's runs through its own): a natural cubic spline over their distances, so its
// bend changes evenly and is none at either end, where the plane flies in and out straight; laid out by its length in even
// steps of ~`STEP` m. -> { n, ds, L, x, z, hx, hz (its heading), turn (how far it has turned by then, rad, right > 0),
// tight (its sharpest bend, 1 / m), knots (how far along it each point lies) }
const STEP = 2;
function curve(pts) {
  const n = pts.length - 1, h = [], T = [];
  for (let i = 0; i < n; i++) h.push(Math.max(1e-6, Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1])));
  const second = (d) => {   // the second derivatives at the points: the tridiagonal system, none at the ends
    const m = new Array(n + 1).fill(0), c = [0], r = [0];
    for (let i = 1; i < n; i++) {
      const b = 2 * (h[i - 1] + h[i]) - h[i - 1] * c[i - 1], q = 6 * ((pts[i + 1][d] - pts[i][d]) / h[i] - (pts[i][d] - pts[i - 1][d]) / h[i - 1]);
      c.push(h[i] / b); r.push((q - h[i - 1] * r[i - 1]) / b);
    }
    for (let i = n - 1; i > 0; i--) m[i] = r[i] - c[i] * m[i + 1];
    return m;
  };
  const M = [second(0), second(1)];
  const at = (i, u, d) => { const a = h[i] - u, H = h[i], m = M[d]; return (m[i] * a * a * a + m[i + 1] * u * u * u) / (6 * H) + (pts[i][d] / H - m[i] * H / 6) * a + (pts[i + 1][d] / H - m[i + 1] * H / 6) * u; };
  const way = (i, u, d) => { const a = h[i] - u, H = h[i], m = M[d]; return (m[i + 1] * u * u - m[i] * a * a) / (2 * H) + (pts[i + 1][d] - pts[i][d]) / H - (m[i + 1] - m[i]) * H / 6; };
  const knots = [0];
  let L = 0, px = pts[0][0], pz = pts[0][1];
  for (let i = 0; i < n; i++) {   // its length, metre by metre
    for (let k = 1, q = Math.max(1, Math.ceil(h[i])); k <= q; k++) {
      const u = h[i] * k / q, x = at(i, u, 0), z = at(i, u, 1), d = Math.hypot(x - px, z - pz);
      T.push([L, L += d, i, h[i] * (k - 1) / q, u]); px = x; pz = z;
    }
    knots.push(L);
  }
  const N = Math.max(1, Math.ceil(L / STEP)), W = { n: N, ds: L / N, L, x: [], z: [], hx: [], hz: [], turn: [0], tight: 0, knots };
  for (let k = 0, j = 0; k <= N; k++) {
    const s = L * k / N;
    while (j < T.length - 1 && T[j][1] < s) j++;
    const [a, b, i, u0, u1] = T[j], u = k === N ? h[n - 1] : u0 + (u1 - u0) * Math.max(0, Math.min(1, (s - a) / (b - a || 1)));
    const vx = way(i, u, 0), vz = way(i, u, 1), v = Math.hypot(vx, vz) || 1;
    W.x.push(at(i, u, 0)); W.z.push(at(i, u, 1)); W.hx.push(vx / v); W.hz.push(vz / v);
    if (!k) continue;
    const d = Math.atan2(W.hx[k - 1] * W.hz[k] - W.hz[k - 1] * W.hx[k], W.hx[k - 1] * W.hx[k] + W.hz[k - 1] * W.hz[k]);
    W.turn.push(W.turn[k - 1] + d); W.tight = Math.max(W.tight, Math.abs(d) / W.ds);
  }
  return W;
}

// the usual route of a side -> { from, via, to, left, late (m along the line past `behind` short of its HQ where its drop
// zone starts) }, or null where it has no room for a drop zone. Along the line between the HQs it lies out to its right by
// a parabola: nearest the middle of the battle - half way between the map's middle and its flags' - as it passes it, `mid` m
// to the right of that; from there back to its own HQ it swings toward `side` m to the right of it, as far as a gentle bend takes it.
function usual(map, team) {
  const a = map.hqs[team], b = map.hqs[1 - team], F = map.flags ?? [], bound = (map.playBound ?? map.half) - PASS.inside;
  const D = Math.hypot(b.x - a.x, b.z - a.z) || 1, fx = (b.x - a.x) / D, fz = (b.z - a.z) / D, rx = -fz, rz = fx;   // (r: the right of the way - the sim's: yaw 0 looks down -z, right is +x)
  let cx = 0, cz = 0;
  for (const f of F) { cx += f.x / F.length / 2; cz += f.z / F.length / 2; }
  const past = Math.max(D * 0.4, Math.min(D * 0.6, (cx - a.x) * fx + (cz - a.z) * fz)), run = past + PASS.behind;
  const by = Math.max(-PASS.wide, Math.min(PASS.wide, (cx - a.x) * rx + (cz - a.z) * rz)) + PASS.mid, w = PASS.side - by;
  const swing = (w < 0 ? -1 : 1) * Math.max(PASS.swing[0] * run, Math.min(PASS.swing[1] * run, Math.abs(w)));
  // pulled in toward the line between the HQs, a tenth at a time, only where that leaves it no drop zone inside the combat area (an HQ near its edge)
  for (let k = 1; k > -0.05; k -= 0.1) {
    const at = (s) => { const u = (s - past) / run, o = Math.max(0, k) * (by + swing * u * u); return [a.x + fx * s + rx * o, a.z + fz * s + rz * o]; };
    const inside = (s) => { const [x, z] = at(s); return Math.abs(x) <= bound && Math.abs(z) <= bound; };
    let s0 = -PASS.behind, s1 = D * PASS.dropTo;
    while (s0 < s1 && !inside(s0)) s0 += 5;
    while (s1 > s0 && !inside(s1)) s1 -= 5;
    if (s1 - s0 >= PASS.minDrop) return { from: at(s0), via: [at((s0 + s1) / 2)], to: at(s1), left: swing < 0, late: s0 + PASS.behind };
  }
  return null;
}

// -> { team, dur (s, set out to gone), drop: [t0, t1] (s: the ramp open for jumpers), route (as a map's own), alt, at(t, out) }
export function passPath(map, team) {
  const own = map.saved?.airdrop?.[team] ?? null, far = map.hardBound ?? map.half;
  const a = map.hqs[team], b = map.hqs[1 - team], R = own ?? usual(map, team);
  const W = curve(R ? [R.from, ...(R.via ?? []), R.to] : [[a.x, a.z], [b.x, b.z]]);   // (no room for a drop zone: it flies over, nobody jumps)
  let lead = PASS.lead - PASS.behind + (R?.late ?? 0);   // s = 0: where its drop zone starts
  if (own) while (Math.abs(W.x[0] - W.hx[0] * lead) < far + PASS.unseen && Math.abs(W.z[0] - W.hz[0] * lead) < far + PASS.unseen) lead += 10;   // (it sets out from past where anyone can go, however far that is)
  const sT = W.L + PASS.runOn, arc = PASS.R * PASS.turn;   // the turn off starts at sT and runs `arc` m
  const total = lead + sT + arc + PASS.out, k = R?.left ? -1 : 1;   // (k: the turn to its right, or left)
  const P = { team, W, k, lead, sT, arc, alt: 0, dur: total / PASS.speed, drop: R ? [lead / PASS.speed, (lead + W.L) / PASS.speed] : [0, -1], route: R };
  // its height: `clear` m over the ground anywhere on the way (less what it has climbed by then), `agl` over the drop zone
  const o = {}, agl = own?.agl ?? PASS.agl;
  let alt = 0, low = 0;   // (low: the least it may be)
  for (let d = 0; d <= total; d += 10) {
    const s = d - lead;
    flat(P, s, o);
    if (Math.abs(o.x) > far || Math.abs(o.z) > far) continue;
    const g = Math.max(0, map.heightAt(o.x, o.z)), over = g + PASS.clear - climbed(P, s), zone = R && s >= 0 && s <= W.L;
    alt = Math.max(alt, over, zone ? g + agl : 0); low = Math.max(low, over, zone ? g + PASS.aglLeast : 0);
  }
  P.alt = alt;
  if (!own) {   // the two sides' planes pass each other mid-way: one flies higher; both under the airship, if there's one (a route of the map's own says its height)
    const ship = airshipCourse(map);
    P.alt = Math.max(low, Math.min(alt + team * PASS.stack, ship ? ship.y - PASS.under : Infinity));
  }
  P.at = (t, out = {}) => at(P, t, out);
  return P;
}

// the drop zone along its track, as [x, z] every ~`step` m of its length, evenly (the deploy map, the level editor)
export function dropLine(P, step = 12) {
  const n = Math.max(1, Math.ceil(P.W.L / step)), o = {};
  return Array.from({ length: n + 1 }, (_, k) => { flat(P, P.W.L * k / n, o); return [o.x, o.z]; });
}

// where the drop zone is s m along it: [x, z]
export function dropPoint(P, s, o = {}) { flat(P, s, o); return [o.x, o.z]; }

// how far it has climbed s m along the way: from the end of the drop zone's run on, the grade eased in over climbIn m
function climbed(P, s) {
  const u = s - (P.sT - PASS.runOn * 0.5);
  if (u <= 0) return 0;
  const g = PASS.climb, L = PASS.climbIn;
  return u < L ? g * u * u / (2 * L) : g * (L / 2 + u - L);
}
function grade(P, s) {
  const u = s - (P.sT - PASS.runOn * 0.5);
  return u <= 0 ? 0 : PASS.climb * Math.min(1, u / PASS.climbIn);
}

// the plane's ground track at s m along the way (s = 0 where its drop zone starts): x, z and its heading (hx, hz)
function flat(P, s, o) {
  const W = P.W;
  if (s <= 0 || s >= W.L) {
    const e = s <= 0 ? 0 : W.n, hx = W.hx[e], hz = W.hz[e], d = s <= 0 ? s : Math.min(s, P.sT) - W.L;
    o.x = W.x[e] + hx * d; o.z = W.z[e] + hz * d; o.hx = hx; o.hz = hz;
    if (s <= P.sT) return o;
    const R = PASS.R, th = Math.min(s - P.sT, P.arc) / R, c = Math.cos(th), sn = Math.sin(th), rx = -hz * P.k, rz = hx * P.k;
    o.x += hx * R * sn + rx * R * (1 - c); o.z += hz * R * sn + rz * R * (1 - c);
    o.hx = hx * c + rx * sn; o.hz = hz * c + rz * sn;
    const rest = s - P.sT - P.arc;
    if (rest > 0) { o.x += o.hx * rest; o.z += o.hz * rest; }
    return o;
  }
  const i = Math.min(W.n - 1, Math.floor(s / W.ds)), u = s / W.ds - i, hx = W.hx[i] + (W.hx[i + 1] - W.hx[i]) * u, hz = W.hz[i] + (W.hz[i + 1] - W.hz[i]) * u, l = Math.sqrt(hx * hx + hz * hz);
  o.x = W.x[i] + (W.x[i + 1] - W.x[i]) * u; o.z = W.z[i] + (W.z[i + 1] - W.z[i]) * u; o.hx = hx / l; o.hz = hz / l;
  return o;
}
// how far it has turned by then (rad, to the right > 0)
function turned(P, s) {
  const W = P.W;
  if (s <= 0) return 0;
  if (s >= W.L) return W.turn[W.n] + P.k * Math.max(0, Math.min(P.arc, s - P.sT)) / PASS.R;
  const i = Math.min(W.n - 1, Math.floor(s / W.ds)), u = s / W.ds - i;
  return W.turn[i] + (W.turn[i + 1] - W.turn[i]) * u;
}

// where it is t s after it set out: x, y, z, yaw / pitch / roll (as a vehicle's, mat4.compose: yaw 0 heads down -z,
// pitch > 0 nose up, roll < 0 the right wing down - into a right-hand turn) and its velocity
function at(P, t, o) {
  const s = t * PASS.speed - P.lead;
  flat(P, s, o);
  o.y = P.alt + climbed(P, s);
  const gr = grade(P, s);
  o.yaw = Math.atan2(-o.hx, -o.hz);
  o.pitch = Math.atan(gr);
  // banked as it turns, `bank` in a turn of R m, over `ease` m of its way (so it eases in from half of that before a turn starts)
  const e = PASS.ease * 0.5;
  o.roll = -Math.max(-PASS.bankMost, Math.min(PASS.bankMost, PASS.bank * PASS.R * (turned(P, s + e) - turned(P, s - e)) / PASS.ease));
  o.vx = o.hx * PASS.speed; o.vz = o.hz * PASS.speed; o.vy = gr * PASS.speed;
  o.t = t;
  return o;
}

// where a jumper leaves the ramp at t: the plane's tail, a little under it
export function rampAt(P, t, out = {}) {
  const o = P.at(t, out);
  o.x -= o.hx * PASS.ramp; o.z -= o.hz * PASS.ramp; o.y -= PASS.drop;
  return o;
}

// when a jumper who picked f along the drop zone (0 its start, 1 its end; PASS.jumpAt unless they pick) leaves the ramp:
// s after the plane set out, no later than PASS.jumpEnd s before the zone ends, so a few in line all get out
export function jumpTime(P, f = PASS.jumpAt) {
  const [a, b] = P.drop, k = Math.min(1, Math.max(0, Number.isFinite(f) ? f : PASS.jumpAt));
  return Math.max(a, Math.min(a + (b - a) * k, b - PASS.jumpEnd));
}
