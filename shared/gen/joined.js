// Houses joined up: two standing close beside each other made one. The gap between them is walled front and back, floored and roofed, and a
// doorway knocked through into each, so anybody can go from one into the other: a narrow gap a terrace, a wider one a small wing. What it
// adds comes after the boxes and buildings there are, and a block of wall a doorway cuts stays as a dead one, holding its id, what's left of
// it new ones. Standing about level with each other, with what joins a ruin in ruins itself. A generated map's are done over the finished map
// (joinHouses: mapgen.js, before digin.js; square to the map alone), so nothing else moves for it; the level editor's are the two it's told
// (joinTwo: tools/editor/joins.js), at any angle as long as it's the same. The server's and the tools' alone, as generation is.
import { mulberry32 } from '../../fieldkit/core/math.js';
import { KIND, ROAD_HALF } from '../map.js';
import { toLocalX, toLocalZ, toWorldX, toWorldZ, worldBounds } from '../frames.js';

// gap: m between them (most: the editor's); wing: from where it's a wing; share: how many of those that could; a: the most a house; least: the
// least it's deep; door: a doorway's width through both walls; step: between their floors; tall: up to where it has two floors; turn: degrees
// off square to each other that don't show
export const JOIN = { gap: [0.25, 5], most: 8, wing: 1.6, share: 0.9, a: 2, least: 2.6, door: 1.2, step: 0.35, tall: 3.6, turn: 0.6 };
const LOOSE = new Set(['bench', 'firewood', 'clay_jars', 'barrel', 'crate', 'sacks', 'trough', 'market_stall', 'hay_cart']);
const ROWS = [[0, 1.0], [1.0, 2.2], [2.2, 3.2]], T = 0.4, EPS = 0.02;
const ONE = { ox: 0, oz: 0, c: 1, s: 0 };

// What hangs on what, for a map's data: a block something hangs on isn't cut
const heldIn = (D) => new Set([...D.props.filter((p) => p.support >= 0 && p.boxId >= 0).map((p) => p.support), ...D.lamps.filter((l) => l.boxId >= 0).map((l) => l.boxId), ...D.powerSpans.flatMap((s) => s.boxes || [])]);

// D: the map's data; m: the same made live
export function joinHouses(D, m) {
  const R = mulberry32(((D.seed >>> 0) ^ 0x2c1b3c6d) >>> 0), B = D.buildings, n0 = B.length, joins = new Array(n0).fill(0), tmp = [];
  const plain = (b) => b.fr === undefined && joinable(b);
  const env = { R, held: heldIn(D), used: new Set(), built: [], near: (r, ya, yb) => m.queryBoxes(r[0], ya, r[1], r[2], yb, r[3], tmp), heightAt: (x, z) => m.heightAt(x, z), roadDist: (x, z) => m.roadDist(x, z), pavedDist: (x, z) => m.pavedDist(x, z),
    kill(w) { D.dormant.push(w); m.alive[w] = 0; D.boxes[w] = { id: w, min: [0, -99, 0], max: [0.01, -98.99, 0.01], kind: KIND.POLE, hp: 0, maxHp: 0, destructible: false, building: -1, color: null }; } };
  const pairs = [];
  for (let i = 0; i < n0; i++) for (let j = 0; j < n0; j++) {
    const a = B[i], b = B[j];
    if (i === j || !plain(a) || !plain(b) || Math.abs(a.y0 - b.y0) > JOIN.step) continue;
    for (const ax of [true, false]) {
      const p = between(viewOf(D, a), viewOf(D, b), ax);
      if (p.g >= JOIN.gap[0] && p.g <= JOIN.gap[1] && p.v1 - p.v0 >= JOIN.least) pairs.push({ i, j, ...p, rank: p.g + R() * 0.5, go: R() < JOIN.share });
    }
  }
  pairs.sort((p, q) => p.rank - q.rank);
  for (const p of pairs) {
    if (!p.go || joins[p.i] >= JOIN.a || joins[p.j] >= JOIN.a) continue;
    const made = join(D, env, p);
    if (typeof made === 'object') { joins[p.i]++; joins[p.j]++; }
  }
  return env.built;
}
export const joinable = (b) => !b.barn && b.sort !== 'inn' && b.sort !== 'works' && !b.lodge && !b.station && !b.link && b.wallIds.length > 8;

// The two houses (each a list of its buildings) joined where they stand nearest each other: what joins them (a building), or why not (a
// string). env as joinHouses has it, but at(frame): its near() for rects in that frame; level(frame, rect, y): the ground there made level, or
// why not; soft(box): what in the way goes; named(box): what it is; own(box, building): a box made, and whose
export function joinTwo(D, env, As, Bs) {
  const tries = []; let why = 'there’s nothing of them that can be joined (a barn, a cable car’s station or what joins two others can’t be)';
  for (const a0 of As.filter(joinable)) for (const b0 of Bs.filter(joinable)) for (const [a, b] of [[a0, b0], [b0, a0]]) {
    const A = viewOf(D, a), C = viewOf(D, b, A);
    if (!C) { why = 'they stand at different angles: turn one until their walls are in line'; continue; }
    why = 'they don’t face each other: slide one along until their walls do';
    for (const ax of [true, false]) { const p = between(A, C, ax); if (p.g > -EPS && p.v1 - p.v0 > 0) tries.push(p); }
  }
  tries.sort((p, q) => p.g - q.g);
  if (tries.length) why = null;
  for (const p of tries) {
    const no = p.g > JOIN.most ? `they’re ${p.g.toFixed(1)} m apart: ${JOIN.most} m at the most` : p.g < JOIN.gap[0] ? 'they stand against each other: move one half a metre off' : p.v1 - p.v0 < JOIN.least ? 'too little of them faces the other: slide one along'
      : Math.abs(p.A.b.y0 - p.C.b.y0) > JOIN.step ? `one’s floor is ${Math.abs(p.A.b.y0 - p.C.b.y0).toFixed(1)} m higher: put them on level ground` : null;
    const made = no ?? join(D, { ...env, near: env.at(p.A.J), level: (r, y) => env.level(p.A.J, r, y) }, p);
    if (typeof made === 'object') return made;
    why ??= made;
  }
  return why;
}

// ---- a house as it lies in another's frame (J, the first's: what joins them is built in it)
// to, back: a point from its own coordinates into J and back - quarter turns alone; null: it stands aslant to it
function viewOf(D, b, J = null) {
  const V = { b, J: J ? J.J : b.fr === undefined ? ONE : D.frames[b.fr], fr: J ? J.fr : b.fr };
  if (!J || b.fr === J.fr) V.k = 0; else {
    const F = b.fr === undefined ? ONE : D.frames[b.fr], c = F.c * V.J.c + F.s * V.J.s, s = F.s * V.J.c - F.c * V.J.s;   // (the turn from it to J)
    const q = Math.atan2(s, c) / (Math.PI / 2); V.k = ((Math.round(q) % 4) + 4) % 4; V.off = Math.abs(q - Math.round(q)) * Math.PI / 2;
    if (V.off > JOIN.turn * Math.PI / 180) return null;
    // (laid on J where it's nearest the other house: a fraction of a degree shows there least)
    const x = clamp(toLocalX(F, ...mid(J)), b.x0, b.x1), z = clamp(toLocalZ(F, ...mid(J)), b.z0, b.z1), X = toWorldX(F, x, z), Z = toWorldZ(F, x, z), [u, v] = turned(V.k, x, z);
    V.tx = toLocalX(V.J, X, Z) - u; V.tz = toLocalZ(V.J, X, Z) - v;
  }
  const { k, tx = 0, tz = 0 } = V;
  V.to = k || tx || tz ? (x, z) => { const [u, v] = turned(k, x, z); return [u + tx, v + tz]; } : (x, z) => [x, z];
  V.back = k || tx || tz ? (x, z) => turned((4 - k) % 4, x - tx, z - tz) : (x, z) => [x, z];
  [V.x0, V.z0, V.x1, V.z1] = rectBy(V.to, b.x0, b.z0, b.x1, b.z1);
  return V;
}
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const mid = (V) => { const x = (V.x0 + V.x1) / 2, z = (V.z0 + V.z1) / 2; return [toWorldX(V.J, x, z), toWorldZ(V.J, x, z)]; };
const turned = (k, x, z) => (k === 0 ? [x, z] : k === 1 ? [-z, x] : k === 2 ? [-x, -z] : [z, -x]);
const rectBy = (to, x0, z0, x1, z1) => { const p = to(x0, z0), q = to(x1, z1); return [Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[0], q[0]), Math.max(p[1], q[1])]; };
// a box of it, in J
const boxIn = (V, w) => { const lo = w.lmin ?? w.min, hi = w.lmax ?? w.max, r = rectBy(V.to, lo[0], lo[2], hi[0], hi[2]); return { min: [r[0], lo[1], r[1]], max: [r[2], hi[1], r[3]] }; };
// which of its own walls is J's wall wi, and a place along it in J
const wallIn = (V, wi) => [0, 1, 2, 3].find((w) => { const n = turned(V.k, ...[[0, -1], [0, 1], [-1, 0], [1, 0]][w]), q = [[0, -1], [0, 1], [-1, 0], [1, 0]][wi]; return n[0] === q[0] && n[1] === q[1]; });
// the gap between two, the first on the low side. u runs across it, v along it; ax: u is x
function between(A, C, ax) {
  const g0 = ax ? A.x1 : A.z1, g1 = ax ? C.x0 : C.z0, v0 = Math.max(ax ? A.z0 : A.x0, ax ? C.z0 : C.x0), v1 = Math.min(ax ? A.z1 : A.x1, ax ? C.z1 : C.x1);
  return { A, C, ax, g0, g1, g: g1 - g0, v0, v1 };
}

// the blocks of a house's wall up to a door's height on floor f, and its windows there; s0, s1: how much of it is joined to
function wallOf(D, V, ax, face, wi, f, s0, s1) {   // (face: the wall's outer face, u)
  const b = V.b, ui = ax ? 0 : 2, vi = 2 - ui, y = b.y0 + 3.2 * f, own = wallIn(V, wi), high = (w) => w.min[1] > y - EPS && w.min[1] < y + 2.1, on = (w) => w.min[ui] < face + EPS && w.max[ui] > face - EPS && w.max[ui] - w.min[ui] < T + EPS;
  const all = (ids) => (ids || []).map((id) => { const w = D.boxes[id], q = boxIn(V, w); return { w, id, min: q.min, max: q.max, v0: q.min[vi], v1: q.max[vi] }; });
  // (a place along its own wall, as v)
  const along = (w, p) => { const q = V.to(...(w < 2 ? [p, w ? b.z1 : b.z0] : [w === 2 ? b.x0 : b.x1, p])); return vi ? q[1] : q[0]; };
  const span = (w, p, q) => { const a = along(w, p), z = along(w, q); return [Math.min(a, z), Math.max(a, z)]; };
  const low = all(b.wallIds).filter((l) => !l.w.inner && !l.w.flue && on(l) && high(l)), glass = all(b.glassIds).filter((l) => l.min[ui] > face - T - EPS && l.max[ui] < face + T + EPS && high(l));
  const wins = (b.winSpans || []).filter(([w, , , row]) => w === own && row === 1 + 3 * f).map((was) => { const [p, q] = span(own, was[1], was[2]); return { was, p, q }; }).filter((w) => w.q > s0 + EPS && w.p < s1 - EPS);
  const out = own < 2 ? (own ? b.z1 : b.z0) : own === 2 ? b.x0 : b.x1, door = f ? undefined : D.doors.find((d) => d.building === b.id && d.axis === (own < 2 ? 'x' : 'z') && Math.abs(d.c - out) < T + EPS);
  const leaf = door && { id: door.id, a0: span(own, door.a0, door.a1)[0], a1: span(own, door.a0, door.a1)[1] };
  return { V, b, own, face, low, glass, f, y, fl: y + (f ? 0.25 : 0.05), wins, doors: f ? [] : (b.doorSpans || []).filter(([w]) => w === own).map(([, p, q]) => span(own, p, q)), leaf, lo: vi ? V.z0 : V.x0, hi: vi ? V.z1 : V.x1, dir: wi % 2 ? -1 : 1,
    backSpan: (p, q) => { const a = V.back(...(vi ? [face, p] : [p, face])), z = V.back(...(vi ? [face, q] : [q, face])), i = own < 2 ? 0 : 1; return [own, Math.min(a[i], z[i]), Math.max(a[i], z[i])]; } };
}
// what a doorway there takes: every block it cuts, and the windows that would look into the house next door (walled up)
const inWin = (W, l) => l.min[1] > W.y + 0.9 && W.wins.some(({ p, q }) => l.v0 > p - EPS && l.v1 < q + EPS);
const cut = (W, d0, d1) => [...W.low, ...W.glass].filter((l) => (l.v0 < d1 - EPS && l.v1 > d0 + EPS) || inWin(W, l));
// whether a doorway from d0 to d1 can be cut in it: clear of its corners and doors, room to stand inside
function takes(env, W, ax, d0, d1) {
  const { b, V, face, dir } = W;
  if ((b.shop === W.own && !W.f) || d0 < W.lo + T + 0.2 || d1 > W.hi - T - 0.2 || W.doors.some(([p, q]) => d1 > p - 0.2 && d0 < q + 0.2)) return false;
  if (cut(W, d0, d1).some((l) => env.held.has(l.id))) return false;
  const u0 = face + dir * (T + 0.02), u1 = face + dir * 1.3, q = ax ? [Math.min(u0, u1), d0 + 0.05, Math.max(u0, u1), d1 - 0.05] : [d0 + 0.05, Math.min(u0, u1), d1 - 0.05, Math.max(u0, u1)];
  if (W.f && [b.stairRect, b.stairRect2].some((r) => { if (!r) return false; const t = rectBy(V.to, ...r); return t[0] < q[2] + 0.3 && t[2] > q[0] - 0.3 && t[1] < q[3] + 0.3 && t[3] > q[1] - 0.3; })) return false;   // (the hole a stair comes up by)
  return !env.near(q, W.fl + 0.07, W.y + 2).some((o) => o.kind !== KIND.DOOR);
}

function join(D, env, { A: VA, C: VC, ax, g0, g1, g, v0, v1 }) {
  const { R } = env, a = VA.b, b = VC.b, B = D.buildings, F = VA.J, fr = VA.fr, y0 = Math.max(a.y0, b.y0), wing = g >= JOIN.wing, set = wing ? Math.min(0.6, (v1 - v0 - JOIN.least) / 2) : 0.12;
  const s0 = v0 + set, s1 = v1 - set, P = (u, v) => { const [x, z] = ax ? [u, v] : [v, u]; return [toWorldX(F, x, z), toWorldZ(F, x, z)]; }, rect = (ua, ub, va, vb) => (ax ? [ua, va, ub, vb] : [va, ua, vb, ub]);
  if (s1 - s0 < 2.3) return 'too little of them faces the other: slide one along';
  const seen = (r, ya, yb) => env.near(r, ya, yb);
  // the doorways: straight through both walls if they can be, else - there's room to turn in a wing - each where it can
  const A = wallOf(D, VA, ax, g0, ax ? 3 : 1, 0, s0, s1), C = wallOf(D, VC, ax, g1, ax ? 2 : 0, 0, s0, s1), at = [];
  for (let v = s0 + T + 0.05; v + JOIN.door < s1 - T; v += 0.1) at.push(v);
  // (or by a door of its own that's there already, as long as the two keep one to the street between them)
  const own = (W) => W.leaf && W.leaf.a0 > s0 + T && W.leaf.a1 < s1 - T, street = (W) => D.doors.filter((d) => d.building === W.b.id && d.id !== W.leaf?.id && !env.used.has(d.id)).length;
  const fa = own(A) ? [A.leaf.a0] : A.leaf ? [] : at.filter((v) => takes(env, A, ax, v, v + JOIN.door)), fc = own(C) ? [C.leaf.a0] : C.leaf ? [] : at.filter((v) => takes(env, C, ax, v, v + JOIN.door));
  if (!fa.length || !fc.length) return 'no room for a doorway between them: a stair, a shop’s window, a corner or something on the wall is in the way';
  if ((A.leaf || C.leaf) && !street(A) && !street(C)) return 'both their doors would open into what joins them, with none left to the street: turn one';
  const over = (p, q) => Math.min(p + (own(A) ? A.leaf.a1 - A.leaf.a0 : JOIN.door), q + (own(C) ? C.leaf.a1 - C.leaf.a0 : JOIN.door)) - Math.max(p, q);
  const ways = fa.flatMap((p) => fc.map((q) => [p, q, over(p, q)])).filter(([, , o]) => wing || o > 0.9), good = Math.max(...ways.map((w) => w[2])) - 0.05;
  if (!ways.length) return 'the doorways wouldn’t meet: slide one along, or further apart';
  const best = ((l) => l[Math.floor(R() * l.length)])(ways.filter((w) => w[2] >= good));
  // the gap: nothing in it, level, no road or lane through it, nobody's parking place
  const gap = rect(g0 + 0.01, g1 - 0.01, s0 - 0.05, s1 + 0.05);
  const lies = new Map(seen(gap, y0 - 0.6, y0 + 3.6).filter((q) => q.kind !== KIND.FLOOR || q.building < 0).map((q) => [q.id, q]));
  if (env.built.some((l) => l.fr === fr && l.x0 < gap[2] && l.x1 > gap[0] && l.z0 < gap[3] && l.z1 > gap[1])) return 'something joins them there already';
  for (const q of lies.values()) if (!(LOOSE.has(q.prop) || env.soft?.(q)) || env.held.has(q.id)) return `between them: ${env.named?.(q) ?? 'something'} in the way`;   // (what somebody stood there goes)
  for (const f of [0, 0.25, 0.5, 0.75, 1]) for (const u of [g0, (g0 + g1) / 2, g1]) {
    const [x, z] = P(u, s0 + (s1 - s0) * f);
    if (env.roadDist(x, z) < ROAD_HALF + 0.4 || env.pavedDist(x, z) < 0.3) return 'a road or a street runs between them';
    if (!env.level && Math.abs(env.heightAt(x, z) - y0) > 0.4) return 'the ground between them isn’t level';
  }
  const [mx, mz] = P((g0 + g1) / 2, (s0 + s1) / 2), far = (s1 - s0) / 2;
  if (D.vehicleSpawns.some((v) => Math.hypot(v.x - mx, v.z - mz) < far + 4)) return 'a vehicle is parked between them';
  if (D.flags.some((f) => Math.hypot(f.x - mx, f.z - mz) < far + 5)) return 'a flag stands between them';
  const no = env.level?.(rect(g0, g1, s0, s1), y0); if (no) return no;
  // two floors where both have them, with a way through up there as well
  const ruin = a.cond === 2 || b.cond === 2, doors = [[A, best[0], g0 - T, g0], [C, best[1], g1, g1 + T]]; let storeys = 1;
  if (!ruin && Math.min(a.storeys, b.storeys) > 1 && Math.abs(a.y0 - b.y0) < 0.03 && g < JOIN.tall && !seen(gap, y0 + 3.3, y0 + 6.7).length) {
    const A2 = wallOf(D, VA, ax, g0, ax ? 3 : 1, 1, s0, s1), C2 = wallOf(D, VC, ax, g1, ax ? 2 : 0, 1, s0, s1), v = at.filter((q) => takes(env, A2, ax, q, q + JOIN.door) && takes(env, C2, ax, q, q + JOIN.door));
    if (v.length) { const q = v[Math.floor(R() * v.length)]; storeys = 2; doors.push([A2, q, g0 - T, g0], [C2, q, g1, g1 + T]); }
  }

  const id = B.length, cond = Math.max(a.cond, b.cond), tint = [...a.tint], r0 = rect(g0, g1, s0, s1);
  const L = { id, topIds: [], roofIds: [], wallIds: [], slabIds: [], stairIds: [], collapsed: false, x0: r0[0], z0: r0[1], x1: r0[2], z1: r0[3], y0, cond, storeys, doorWalls: [-1, -1], t: T, tint,
    rooms: [], look: { ...a.look, timber: false, quoins: false, canopy: false, annex: true, hall: false }, link: [a.id, b.id], sills: [], ...(fr !== undefined && { fr }) };
  delete L.look.awning; delete L.look.barn;
  // (a box of a house's is kept in the house's own coordinates; each says in whose frame it is)
  const box = (ua, ub, ya, yb, va, vb, kind, hp, color = null, V = null) => {
    const of = V ? V.b : L, q = rectBy(V ? V.back : (x, z) => [x, z], ...rect(ua, ub, va, vb)), min = [q[0], ya, q[1]], max = [q[2], yb, q[3]], nid = D.boxes.length, rest = { kind, hp, maxHp: hp, destructible: hp > 0, building: of.id, color };
    if (of.fr === undefined) D.boxes.push({ id: nid, min, max, ...rest });
    else { const [lo, hi] = worldBounds(D.frames[of.fr], min, max); D.boxes.push({ id: nid, min: lo, max: hi, ...rest, fr: of.fr, lmin: min, lmax: max }); }
    env.own?.(D.boxes[nid], of);
    return nid;
  };
  const n = Math.max(1, Math.round(g / 2)), cw = g / n, pane = (c) => !ruin && g >= 2.2 && c % 2 === Math.floor(n / 2) % 2;
  [[s0, s0 + T, ax ? 0 : 2], [s1 - T, s1, ax ? 1 : 3]].forEach(([c0, c1, wi]) => {
    for (let c = 0; c < n; c++) {
      const p0 = g0 + c * cw, p1 = p0 + cw, ids = [];
      const left = ruin ? 1 + Math.floor(R() * 2.4) : 3;   // (courses still standing)
      for (let f = 0; f < storeys; f++) ROWS.forEach(([ya, yb], k) => {
        if (k >= left) return;
        if (pane(c) && k === 1) {   // a window, its piers carrying what's over it
          const e = (cw - 1.1) / 2;
          for (const [q0, q1] of [[p0, p0 + e], [p1 - e, p1]]) L.wallIds.push(box(q0, q1, y0 + f * 3.2 + ya, y0 + f * 3.2 + yb, c0, c1, KIND.WALL, 100, tint));
          return;
        }
        const w = box(p0, p1, y0 + f * 3.2 + ya, y0 + f * 3.2 + yb, c0, c1, KIND.WALL, 100, tint); L.wallIds.push(w); ids[f * 3 + k] = w;
        if (f === storeys - 1 && k === 2) L.topIds.push(w);
      });
      if (!pane(c)) continue;
      for (let f = 0; f < storeys; f++) {
        const e = (cw - 1.1) / 2, y = y0 + f * 3.2; (L.winSpans ||= []).push([wi, p0 + e, p1 - e, 1 + 3 * f]);
        if (cond !== 0) continue;
        const q = box(p0 + e, p1 - e, y + 1, y + 2.2, (c0 + c1) / 2 - 0.04, (c0 + c1) / 2 + 0.04, KIND.GLASS, 4), G = D.boxes[q];
        G.frameAxis = ax ? 'x' : 'z'; G.sillId = ids[f * 3]; G.lintelId = ids[f * 3 + 2]; (L.glassIds ||= []).push(q);
      }
    }
  });
  const H = storeys * 3.2, nv = Math.max(2, Math.round((s1 - s0) / 2)), tiles = (y, h, kind, hp, va, vb, out) => { for (let c = 0; c < n; c++) for (let k = 0; k < nv; k++) out.push(box(g0 + c * cw, g0 + (c + 1) * cw, y, y + h, va + (vb - va) * k / nv, va + (vb - va) * (k + 1) / nv, kind, hp)); };
  if (!ruin) tiles(y0 + H, 0.25, KIND.ROOF, 140, s0, s1, L.roofIds);
  const pitched = a.gable || b.gable;
  if (!ruin && pitched) {   // a ridge from the one house to the other, as makeBuilding has it
    const span = s1 - s0, c = (s0 + s1) / 2, rise = Math.min(2.2, span * Math.min(0.5, pitched.rise / pitched.span)), top = y0 + H + 0.25;
    L.gable = { alongX: ax, c, span, rise, y: top, a0: g0, a1: g1, colour: pitched.colour }; L.gables = [];
    for (let k = 0; k < n; k++) {
      const u0 = g0 + k * cw, u1 = u0 + cw, lo = box(u0, u1, top, top + rise / 2, s0, s1, KIND.ROOF, 140), hi = box(u0, u1, top + rise / 2, top + rise, c - span / 4, c + span / 4, KIND.ROOF, 140);
      D.boxes[lo].ghost = D.boxes[hi].ghost = true; L.roofIds.push(lo, hi); L.gables.push({ lo, hi, u0, u1, end: n === 1 ? -1 : k === 0 ? -1 : k === n - 1 ? 1 : 0 });
    }
  }
  for (let f = 1; f < storeys; f++) tiles(y0 + f * 3.2, 0.25, KIND.SLAB, 160, s0 + T, s1 - T, L.slabIds);
  L.floorId = box(g0, g1, y0 - 0.3, y0 + 0.05, s0 + T, s1 - T, KIND.FLOOR, 0);
  for (let f = 0; f < storeys; f++) { const r = rect(g0, g1, s0 + T, s1 - T); L.rooms.push({ x0: r[0], z0: r[1], x1: r[2], z1: r[3], floor: f, kind: 'store' }); }
  // the doorways knocked through: what's left of each block they cut stands on beside them, the floor carried on into each
  doors.forEach(([W, v, ua, ub]) => {
    const h = W.b, mine = own(W), [d0, d1] = mine ? [-1e6, -1e6] : [v, v + JOIN.door];   // (its own door: nothing to cut but the windows)
    if (W.f) L.slabIds.push(box(ua, ub, W.y, W.fl, d0, d1, KIND.SLAB, 160));
    else if (mine) { env.used.add(W.leaf.id); L.sills.push(box(ua, ub, h.y0 - 0.3, W.fl, W.leaf.a0, W.leaf.a1, KIND.FLOOR, 0)); }
    else L.sills.push(box(ua, ub, h.y0 - 0.3, W.fl, d0, d1, KIND.FLOOR, 0));
    const dead = new Set(), left = (q0, q1, ya, yb, l) => {
      for (const [p, q] of [[q0, Math.min(q1, d0)], [Math.max(q0, d1), q1]]) if (q - p > 0.04) h.wallIds.push(box(ua, ub, ya, yb, p, q, KIND.WALL, 100, l, W.V));
    };
    for (const l of cut(W, d0, d1)) {
      dead.add(l.id);
      if (l.w.kind !== KIND.GLASS && !inWin(W, l)) left(l.v0, l.v1, l.min[1], l.max[1], l.w.color);
    }
    for (const { p, q } of W.wins) left(p, q, W.y + 1, W.y + 2.2, h.tint);
    for (const w of dead) {
      for (const l of [h.wallIds, h.glassIds]) if (l?.includes(w)) l.splice(l.indexOf(w), 1);
      env.kill(w);
    }
    D.props = D.props.filter((q) => !dead.has(q.support));   // (a picture that hung there)
    if (W.wins.length) h.winSpans = h.winSpans.filter((w) => !W.wins.some((q) => q.was === w));
    if (!W.f && !mine) (h.doorSpans ||= []).push(W.backSpan(d0, d1));
  });
  for (const w of lies.keys()) env.kill(w);
  D.props = D.props.filter((q) => !lies.has(q.boxId));
  B.push(L);
  furnish(D, L, { F, ax, g0, g1, g, s0, s1, rect, ways: doors.filter(([W]) => !W.f).map(([W, v]) => (own(W) ? [W.leaf.a0, W.leaf.a1] : [v, v + JOIN.door])), up: storeys > 1 ? doors.filter(([W]) => W.f).map(([, v]) => [v, v + JOIN.door]) : null, ruin });
  // what grew there
  const grew = (q) => { const x = toLocalX(F, q.x, q.z), z = toLocalZ(F, q.x, q.z); return x > r0[0] - 0.4 && x < r0[2] + 0.4 && z > r0[1] - 0.4 && z < r0[3] + 0.4; };
  D.bushes = D.bushes.filter((q) => !grew(q));
  D.props = D.props.filter((q) => q.boxId >= 0 || q.support >= 0 || q.y > y0 + 1 || !(q.t === 'fern' || q.t === 'stump') || !grew(q));
  env.built.push(L);
  return L;
}

// What's put away in the room between: at its two ends, out of the way from the one doorway to the other. Sacks, crates and firewood stand low
// at the end walls, which may have a window; a bench, a shelf or a wardrobe against the houses' walls where there's the width to pass it
const LOW = [['crate', 0.34, 0.68], ['sacks', 0.54, 0.76], ['crate', 0.34, 0.68]], TALL = [['workbench', 0.82, 0.7], ['shelf', 0.52, 0.4], ['wardrobe', 0.62, 0.66], ['dresser', 0.72, 0.54]];   // (half its width along the wall, how deep)
function furnish(D, L, { F, ax, g0, g1, g, s0, s1, rect, ways, up, ruin }) {
  const r = mulberry32((Math.imul(Math.round(g0 * 20) + 7919, 0x9e3779b1) ^ Math.imul(Math.round(s0 * 20) + 104729, 0x85ebca6b) ^ (D.seed >>> 0)) >>> 0);
  const turn = (q) => Math.atan2(Math.sin(q), Math.cos(q)), put = (t, u, v, wi, y, over) => { const [x, z] = rect(u, u, v, v); D.props.push({ t, x: toWorldX(F, x, z), y, z: toWorldZ(F, x, z), yaw: turn([Math.PI, 0, -Math.PI / 2, Math.PI / 2][wi] + (F.yaw ?? 0)), s: 1, boxId: -1, support: over }); };
  for (const [way, y, f] of [[ways, L.y0 + 0.05, 0], ...(up ? [[up, L.y0 + 3.45, 1]] : [])]) {
    const floor = (u, v) => { if (!f) return L.floorId; const [x, z] = rect(u, u, v, v); return L.slabIds.find((id) => { const b = D.boxes[id], lo = b.lmin ?? b.min, hi = b.lmax ?? b.max; return x >= lo[0] && x <= hi[0] && z >= lo[2] && z <= hi[2]; }) ?? -2; };
    const lo = Math.min(...way.map((w) => w[0])) - 0.15, hi = Math.max(...way.map((w) => w[1])) + 0.15;
    for (const end of [0, 1]) {
      const wall = end ? s1 - T : s0 + T, room = end ? wall - hi : lo - wall, dir = end ? -1 : 1, wi = ax ? end : 2 + end;
      if (room < 0.75 || r() < 0.12) continue;
      let u = g0 + 0.1; for (let k = 0; k < 3; k++) {   // along the end wall
        const [t, hw, deep] = LOW[Math.floor(r() * 3)]; if (u + 2 * hw > g1 - 0.1 || deep > room) break;
        const over = floor(u + hw, wall + dir * deep / 2); if (over !== -2) put(ruin && r() < 0.5 ? 'rubble' : t, u + hw, wall + dir * deep / 2, wi, y, over); u += 2 * hw + 0.08 + r() * 0.3; if (r() < 0.35) break;
      }
      const side = r() < 0.5 ? 0 : 1, [t, hw, deep] = TALL[Math.floor(r() * 4)], from = wall + dir * 0.85;
      if (!ruin && g - deep > 0.95 && room > 0.85 + 2 * hw + 0.1) { const uu = side ? g1 - deep / 2 : g0 + deep / 2, v = from + dir * hw, over = floor(uu, v); if (over !== -2) put(t, uu, v, ax ? 2 + side : side, y, over); }
    }
  }
}
