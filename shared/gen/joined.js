// Houses joined up: two of a generated map's standing close beside each other made one. The gap between them is walled front and back,
// floored and roofed, and a doorway knocked through into each, so anybody can go from one into the other: a narrow gap a terrace, a wider
// one a small wing. Done over the finished map (mapgen.js, before digin.js), so nothing else moves for it: what it adds comes after the
// boxes and buildings there are, and a block of wall a doorway cuts stays as a dead one (dormant), holding its id, what's left of it new ones. Houses square to
// the map alone, standing about level with each other, with what joins a ruin in ruins itself. The server's alone, as generation is.
import { mulberry32 } from '../../fieldkit/core/math.js';
import { KIND, ROAD_HALF } from '../map.js';

export const JOIN = { gap: [0.25, 5], wing: 1.6, share: 0.9, a: 2, least: 2.6, door: 1.2, step: 0.35, tall: 3.6 };   // m between them, from where it's a wing; how many of those that could; the most a house; the least it's deep, a doorway's width through both walls, a step between their floors, and up to where it has two floors
const LOOSE = new Set(['bench', 'firewood', 'clay_jars', 'barrel', 'crate', 'sacks', 'trough', 'market_stall', 'hay_cart']);
const ROWS = [[0, 1.0], [1.0, 2.2], [2.2, 3.2]], T = 0.4, EPS = 0.02;

// D: the map's data; m: the same made live
export function joinHouses(D, m) {
  const R = mulberry32(((D.seed >>> 0) ^ 0x2c1b3c6d) >>> 0), B = D.buildings, n0 = B.length, joins = new Array(n0).fill(0), used = new Set(), tmp = [], built = [];
  const plain = (b) => b.fr === undefined && !b.barn && !b.lodge && !b.station && b.wallIds.length > 8;
  const held = new Set([...D.props.filter((p) => p.support >= 0 && p.boxId >= 0).map((p) => p.support), ...D.lamps.filter((l) => l.boxId >= 0).map((l) => l.boxId), ...D.powerSpans.flatMap((s) => [...s.a.slice(5), ...(s.boxes || [])].flat()).filter(Number.isInteger)]);
  // (in a frame of its own: u across the gap, v along it. ax: u is x)
  const pairs = [];
  for (let i = 0; i < n0; i++) for (let j = 0; j < n0; j++) {
    const a = B[i], b = B[j];
    if (i === j || !plain(a) || !plain(b) || Math.abs(a.y0 - b.y0) > JOIN.step) continue;
    for (const ax of [true, false]) {
      const g0 = ax ? a.x1 : a.z1, g1 = ax ? b.x0 : b.z0, v0 = Math.max(ax ? a.z0 : a.x0, ax ? b.z0 : b.x0), v1 = Math.min(ax ? a.z1 : a.x1, ax ? b.z1 : b.x1), g = g1 - g0;
      if (g >= JOIN.gap[0] && g <= JOIN.gap[1] && v1 - v0 >= JOIN.least) pairs.push({ i, j, ax, g0, g1, g, v0, v1, rank: g + R() * 0.5, go: R() < JOIN.share });
    }
  }
  pairs.sort((p, q) => p.rank - q.rank);
  for (const p of pairs) {
    if (!p.go || joins[p.i] >= JOIN.a || joins[p.j] >= JOIN.a) continue;
    const made = join(p);
    if (made) { joins[p.i]++; joins[p.j]++; built.push(made); }
  }
  return built;

  function kill(w) {
    D.dormant.push(w); m.alive[w] = 0;
    D.boxes[w] = { id: w, min: [0, -99, 0], max: [0.01, -98.99, 0.01], kind: KIND.POLE, hp: 0, maxHp: 0, destructible: false, building: -1, color: null };
  }
  // the blocks of a house's wall up to a door's height on floor f, and its windows there; s0, s1: how much of it is joined to
  function wallOf(b, ax, face, wi, f, s0, s1) {   // (face: the wall's outer face, u)
    const ui = ax ? 0 : 2, vi = 2 - ui, y = b.y0 + 3.2 * f, high = (w) => w.min[1] > y - EPS && w.min[1] < y + 2.1, on = (w) => w.min[ui] < face + EPS && w.max[ui] > face - EPS && w.max[ui] - w.min[ui] < T + EPS;
    const low = b.wallIds.map((id) => D.boxes[id]).filter((w) => !w.inner && !w.flue && on(w) && high(w)).map((w) => ({ w, id: w.id, v0: w.min[vi], v1: w.max[vi] }));
    const glass = (b.glassIds || []).map((id) => m.boxes[id]).filter((w) => w.min[ui] > face - T - EPS && w.max[ui] < face + T + EPS && high(w)).map((w) => ({ w, id: w.id, v0: w.min[vi], v1: w.max[vi] }));
    return { b, wi, ui, vi, face, low, glass, f, y, fl: y + (f ? 0.25 : 0.05), wins: (b.winSpans || []).filter(([w, p, q, row]) => w === wi && row === 1 + 3 * f && q > s0 + EPS && p < s1 - EPS), doors: (b.doorSpans || []).filter(([w]) => w === wi && !f), leaf: f ? undefined : D.doors.find((d) => d.building === b.id && d.axis === (vi ? 'z' : 'x') && Math.abs(d.c - face) < T + EPS), lo: vi ? b.z0 : b.x0, hi: vi ? b.z1 : b.x1, dir: wi % 2 ? -1 : 1 };
  }
  // what a doorway there takes: every block it cuts, and the windows that would look into the house next door (walled up)
  function cut(W, d0, d1) {
    return [...W.low, ...W.glass].filter((l) => (l.v0 < d1 - EPS && l.v1 > d0 + EPS) || inWin(W, l));
  }
  function inWin(W, l) { return l.w.min[1] > W.y + 0.9 && W.wins.some(([, p, q]) => l.v0 > p - EPS && l.v1 < q + EPS); }
  // whether a doorway from d0 to d1 can be cut in it: clear of its corners and doors, room to stand inside
  function takes(W, ax, d0, d1) {
    const { b, face, dir } = W;
    if ((b.shop === W.wi && !W.f) || d0 < W.lo + T + 0.2 || d1 > W.hi - T - 0.2 || W.doors.some(([, p, q]) => d1 > p - 0.2 && d0 < q + 0.2)) return false;
    if (cut(W, d0, d1).some((l) => held.has(l.id))) return false;
    const u0 = face + dir * (T + 0.02), u1 = face + dir * 1.3, q = ax ? [Math.min(u0, u1), d0 + 0.05, Math.max(u0, u1), d1 - 0.05] : [d0 + 0.05, Math.min(u0, u1), d1 - 0.05, Math.max(u0, u1)];
    if (W.f && [b.stairRect, b.stairRect2].some((t) => t && t[0] < q[2] + 0.3 && t[2] > q[0] - 0.3 && t[1] < q[3] + 0.3 && t[3] > q[1] - 0.3)) return false;   // (the hole a stair comes up by)
    return !m.queryBoxes(q[0], W.fl + 0.07, q[1], q[2], W.y + 2, q[3], tmp).some((o) => o.kind !== KIND.DOOR);
  }

  function join({ i, j, ax, g0, g1, g, v0, v1 }) {
    const a = B[i], b = B[j], y0 = Math.max(a.y0, b.y0), wing = g >= JOIN.wing, set = wing ? Math.min(0.6, (v1 - v0 - JOIN.least) / 2) : 0.12;
    const s0 = v0 + set, s1 = v1 - set, P = (u, v) => (ax ? [u, v] : [v, u]), rect = (ua, ub, va, vb) => (ax ? [ua, va, ub, vb] : [va, ua, vb, ub]);
    if (s1 - s0 < 2.3) return null;
    const seen = (r, ya, yb) => m.queryBoxes(r[0], ya, r[1], r[2], yb, r[3], tmp);
    // the doorways: straight through both walls if they can be, else - there's room to turn in a wing - each where it can
    const A = wallOf(a, ax, g0, ax ? 3 : 1, 0, s0, s1), C = wallOf(b, ax, g1, ax ? 2 : 0, 0, s0, s1), at = [];
    for (let v = s0 + T + 0.05; v + JOIN.door < s1 - T; v += 0.1) at.push(v);
    // (or by a door of its own that's there already, as long as the two keep one to the street between them)
    const own = (W) => W.leaf && W.leaf.a0 > s0 + T && W.leaf.a1 < s1 - T, street = (W) => D.doors.filter((d) => d.building === W.b.id && d !== W.leaf && !used.has(d.id)).length;
    const fa = own(A) ? [A.leaf.a0] : A.leaf ? [] : at.filter((v) => takes(A, ax, v, v + JOIN.door)), fc = own(C) ? [C.leaf.a0] : C.leaf ? [] : at.filter((v) => takes(C, ax, v, v + JOIN.door));
    if (!fa.length || !fc.length || ((A.leaf || C.leaf) && !street(A) && !street(C))) return null;
    const over = (p, q) => Math.min(p + (own(A) ? A.leaf.a1 - A.leaf.a0 : JOIN.door), q + (own(C) ? C.leaf.a1 - C.leaf.a0 : JOIN.door)) - Math.max(p, q);
    const ways = fa.flatMap((p) => fc.map((q) => [p, q, over(p, q)])).filter(([, , o]) => wing || o > 0.9), good = Math.max(...ways.map((w) => w[2])) - 0.05;
    if (!ways.length) return null;
    const best = ((l) => l[Math.floor(R() * l.length)])(ways.filter((w) => w[2] >= good));
    // the gap: nothing in it, level, no road or lane through it, nobody's parking place
    const gap = rect(g0 + 0.01, g1 - 0.01, s0 - 0.05, s1 + 0.05);
    const lies = new Set(seen(gap, y0 - 0.6, y0 + 3.6).filter((q) => q.kind !== KIND.FLOOR || q.building < 0).map((q) => q.id));
    if (built.some((l) => l.x0 < gap[2] && l.x1 > gap[0] && l.z0 < gap[3] && l.z1 > gap[1])) return null;
    for (const q of lies) if (!LOOSE.has(m.boxes[q].prop) || held.has(q)) return null;   // (what somebody stood there goes)
    for (const f of [0, 0.25, 0.5, 0.75, 1]) for (const u of [g0, (g0 + g1) / 2, g1]) {
      const [x, z] = P(u, s0 + (s1 - s0) * f);
      if (Math.abs(m.heightAt(x, z) - y0) > 0.4 || m.roadDist(x, z) < ROAD_HALF + 0.4 || m.pavedDist(x, z) < 0.3) return null;
    }
    const [mx, mz] = P((g0 + g1) / 2, (s0 + s1) / 2), far = (s1 - s0) / 2;
    if (D.vehicleSpawns.some((v) => Math.hypot(v.x - mx, v.z - mz) < far + 4) || D.flags.some((f) => Math.hypot(f.x - mx, f.z - mz) < far + 5)) return null;
    // two floors where both have them, with a way through up there as well
    const ruin = a.cond === 2 || b.cond === 2, doors = [[A, best[0], g0 - T, g0], [C, best[1], g1, g1 + T]]; let storeys = 1;
    if (!ruin && Math.min(a.storeys, b.storeys) > 1 && Math.abs(a.y0 - b.y0) < 0.03 && g < JOIN.tall && !seen(gap, y0 + 3.3, y0 + 6.7).length) {
      const A2 = wallOf(a, ax, g0, ax ? 3 : 1, 1, s0, s1), C2 = wallOf(b, ax, g1, ax ? 2 : 0, 1, s0, s1), v = at.filter((q) => takes(A2, ax, q, q + JOIN.door) && takes(C2, ax, q, q + JOIN.door));
      if (v.length) { const q = v[Math.floor(R() * v.length)]; storeys = 2; doors.push([A2, q, g0 - T, g0], [C2, q, g1, g1 + T]); }
    }

    const id = B.length, cond = Math.max(a.cond, b.cond), tint = [...a.tint], r0 = rect(g0, g1, s0, s1);
    const L = { id, topIds: [], roofIds: [], wallIds: [], slabIds: [], stairIds: [], collapsed: false, x0: r0[0], z0: r0[1], x1: r0[2], z1: r0[3], y0, cond, storeys, doorWalls: [-1, -1], t: T, tint,
      rooms: [], look: { ...a.look, timber: false, quoins: false, canopy: false, annex: true, hall: false }, link: [i, j], sills: [] };
    delete L.look.awning; delete L.look.barn;
    const box = (ua, ub, ya, yb, va, vb, kind, hp, color = null, of = id) => { const q = rect(ua, ub, va, vb); D.boxes.push({ id: D.boxes.length, min: [q[0], ya, q[1]], max: [q[2], yb, q[3]], kind, hp, maxHp: hp, destructible: hp > 0, building: of, color }); return D.boxes.length - 1; };
    const n = Math.max(1, Math.round(g / 2)), cw = g / n, panes = !ruin && g >= 2.2 ? Math.floor(n / 2) : -1;
    [[s0, s0 + T, ax ? 0 : 2], [s1 - T, s1, ax ? 1 : 3]].forEach(([c0, c1, wi]) => {
      for (let c = 0; c < n; c++) {
        const p0 = g0 + c * cw, p1 = p0 + cw, ids = [];
        const left = ruin ? 1 + Math.floor(R() * 2.4) : 3;   // (courses still standing)
        for (let f = 0; f < storeys; f++) ROWS.forEach(([ya, yb], k) => {
          if (k >= left) return;
          if (c === panes && k === 1) {   // a window, its piers carrying what's over it
            const e = (cw - 1.1) / 2;
            for (const [q0, q1] of [[p0, p0 + e], [p1 - e, p1]]) L.wallIds.push(box(q0, q1, y0 + f * 3.2 + ya, y0 + f * 3.2 + yb, c0, c1, KIND.WALL, 100, tint));
            return;
          }
          const w = box(p0, p1, y0 + f * 3.2 + ya, y0 + f * 3.2 + yb, c0, c1, KIND.WALL, 100, tint); L.wallIds.push(w); ids[f * 3 + k] = w;
          if (f === storeys - 1 && k === 2) L.topIds.push(w);
        });
        if (c !== panes) continue;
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
      else if (mine) { used.add(W.leaf.id); L.sills.push(box(ua, ub, h.y0 - 0.3, W.fl, W.leaf.a0, W.leaf.a1, KIND.FLOOR, 0)); }
      else L.sills.push(box(ua, ub, h.y0 - 0.3, W.fl, d0, d1, KIND.FLOOR, 0));
      const dead = new Set(), left = (q0, q1, ya, yb, l) => {
        for (const [p, q] of [[q0, Math.min(q1, d0)], [Math.max(q0, d1), q1]]) if (q - p > 0.04) h.wallIds.push(box(ua, ub, ya, yb, p, q, KIND.WALL, 100, l, h.id));
      };
      for (const l of cut(W, d0, d1)) {
        dead.add(l.id);
        if (l.w.kind !== KIND.GLASS && !inWin(W, l)) left(l.v0, l.v1, l.w.min[1], l.w.max[1], l.w.color);
      }
      for (const [, p, q] of W.wins) left(p, q, W.y + 1, W.y + 2.2, h.tint);
      for (const w of dead) {
        for (const l of [h.wallIds, h.glassIds]) if (l?.includes(w)) l.splice(l.indexOf(w), 1);
        kill(w);
      }
      D.props = D.props.filter((q) => !dead.has(q.support));   // (a picture that hung there)
      if (W.wins.length) h.winSpans = h.winSpans.filter((w) => !W.wins.includes(w));
      if (!W.f && !mine) (h.doorSpans ||= []).push([W.wi, d0, d1]);
    });
    for (const w of lies) kill(w);
    D.props = D.props.filter((q) => !lies.has(q.boxId));
    B.push(L);
    // what grew there
    const grew = (q) => q.x > r0[0] - 0.4 && q.x < r0[2] + 0.4 && q.z > r0[1] - 0.4 && q.z < r0[3] + 0.4;
    D.bushes = D.bushes.filter((q) => !grew(q));
    D.props = D.props.filter((q) => q.boxId >= 0 || q.support >= 0 || q.y > y0 + 1 || !(q.t === 'fern' || q.t === 'stump') || !grew(q));
    return L;
  }
}
