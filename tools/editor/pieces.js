// Fences, barbed wire, street lights, lamp posts, telephone poles, jetties and ammo crates put down in the editor (edits.added's { uid, piece, at }): each
// the prop, lamp and collider the generator makes of one (shared/mapgen.js), at any angle, on the ground as every other edit has
// left it. at: { dx, dz } where it stands and deg, how far its front (-z) is turned: a fence and a coil of wire run along it, a
// light's arm reaches out that way, and a pole's wires run along it. A pole is strung by itself to the nearest one within REACH,
// and on to one the other way: worked out afresh each time, so its wires follow it wherever it's put.
import { KIND, ROAD_HALF } from '../../shared/map.js';
import { toLocalX, toLocalZ, toWorldX, toWorldZ, frameAbout, worldBounds, framedOverlaps } from '../../shared/frames.js';

export const STEP = 0.05;   // (metres: panels laid in a line meet end to end)
// name · rect: its outline seen from above, front at -z · line: metres from one to the next, laid by a drag · aim: a drag turns it
export const PIECES = {
  fence: { name: 'Fence', rect: [-0.15, -1.5, 0.15, 1.5], line: 3 },
  wire: { name: 'Barbed wire', rect: [-0.5, -2.4, 0.5, 2.4], line: 3.9 },
  street: { name: 'Street light', rect: [-0.25, -1.75, 0.25, 0.25], aim: true },
  post: { name: 'Lamp post', rect: [-0.17, -0.87, 0.17, 0.17], aim: true },
  tpole: { name: 'Telephone pole', rect: [-0.65, -0.15, 0.65, 0.15], line: 25 },
  pole: { name: 'Pole, no wires', rect: [-0.65, -0.15, 0.65, 0.15], line: 25 },
  ammo: { name: 'Ammo crate', rect: [-0.5, -0.3, 0.5, 0.3], tab: 'battle' },   // (on the Battle tab, beside the flags; a flag's or HQ's own two: model.js crateOp)
  jetty: { name: 'Jetty', rect: [-1.1, -12, 1.1, 0], len: [4, 60] },   // (its shore end where it stands, running out len m to its front)
};
export const rectOfPiece = (a) => (a.len ? [PIECES[a.piece].rect[0], -a.len, PIECES[a.piece].rect[2], 0] : PIECES[a.piece].rect);
const HEAD = 6.9, STAY = 6.55, REACH = 40, SPAN = 52, SPANS = 3;   // (mapgen.js's heights and reach; no wire longer than SPAN)
const rad = (deg) => { const a = deg * Math.PI / 180; return Math.atan2(Math.sin(a), Math.cos(a)); };

// a fence panel's collider (vehicles alone meet it): the box round it, however it's turned
export function fenceBox(x, y, z, yaw) {
  const hx = Math.abs(Math.sin(yaw)) * 1.5 + Math.abs(Math.cos(yaw)) * 0.1, hz = Math.abs(Math.cos(yaw)) * 1.5 + Math.abs(Math.sin(yaw)) * 0.1;
  return { min: [x - hx, y, z - hz], max: [x + hx, y + 1.2, z + hz] };
}
// which of these something of the base's is, and which way its front lies (degrees), or null
export function pieceOf(live, o) {
  if (o.kind === 'lamp') { const l = live.lamps[o.lists.lamps[0]]; return { piece: l.kind, deg: Math.atan2(-l.ax, -l.az) * 180 / Math.PI }; }
  if (o.kind !== 'prop' || o.lists.props?.length !== 1) return null;
  const p = live.props[o.lists.props[0]];
  if (!['fence', 'wire', 'tpole'].includes(p.t)) return null;
  return { piece: p.t, deg: p.yaw * 180 / Math.PI - (p.t === 'wire' ? 90 : 0) };
}

// A timber jetty as the archipelago's are (buildJetty in shared/mapgen.js): its deck in 2 m lengths DECK over the water on pairs of
// posts down to the bottom, a bollard either side of its end. Turned off the quarters its boxes share a frame of their own
// (shared/frames.js). A landing stage, not a road: soldiers walk it, boats lie alongside.
const DECK = 0.75, JW = 1.1, JETTIES = 32, CRATES = 200;   // (server/mapcheck.js: the most a map takes)
function placeJetty(D, a, { own, g, solid, soft, parked, named, bury, refuse }) {
  const what = 'Jetty', x = a.at.dx, z = a.at.dz, yaw = rad(a.at.deg), f = frameAbout(yaw, 0, 0, x, z), turned = a.at.deg % 90 !== 0, L = a.len;
  const at = (u, v = 0) => [toWorldX(f, v, -u), toWorldZ(f, v, -u)], ground = (u, v) => g(...at(u, v));   // (u metres out, v to the side)
  if ([at(0, -JW), at(0, JW), at(L, -JW), at(L, JW)].some(([px, pz]) => Math.abs(px) > D.playBound - 2 || Math.abs(pz) > D.playBound - 2)) refuse(`${what}: outside the battlefield`);
  if (ground(0, 0) < 0.2) refuse(`${what}: its near end must start on the shore`);
  if (ground(0, 0) > 2.5) refuse(`${what}: the bank is too high there, start it lower down the beach`);
  if (ground(L, 0) > -0.3) refuse(`${what}: its far end must reach out over water`);
  if (D.jetties.length >= JETTIES) refuse(`${JETTIES} jetties is all a map takes`);
  const boxes = [], jt = { team: Math.hypot(D.hqs[0].x - x, D.hqs[0].z - z) <= Math.hypot(D.hqs[1].x - x, D.hqs[1].z - z) ? 0 : 1, a: at(0), b: at(L), deck: [], posts: [] };
  const box = (u0, u1, v0, v1, y0, y1, kind, surface, list) => {
    const lmin = [v0, y0, -u1], lmax = [v1, y1, -u0], [min, max] = worldBounds(f, lmin, lmax);
    boxes.push({ min, max, kind, hp: 0, maxHp: 0, destructible: false, building: -1, color: null, surface, ...(turned && { lmin, lmax }) }); list.push(boxes.length - 1);
  };
  for (let u = 0; u < L; u += 2) {
    const u1 = Math.min(L, u + 2), mid = (u + u1) / 2;
    box(u, u1, -JW, JW, DECK - 0.18, DECK, KIND.FLOOR, 'wood', jt.deck);
    if (u % 4 === 0) for (const v of [-JW + 0.15, JW - 0.15]) { const h = ground(mid, v); if (h < DECK - 0.3) box(mid - 0.13, mid + 0.13, v - 0.13, v + 0.13, h - 0.4, DECK - 0.18, KIND.LANDMARK, 'post', jt.posts); }
  }
  for (const v of [-JW + 0.2, JW - 0.2]) box(L - 1.62, L - 1.38, v - 0.12, v + 0.12, DECK, DECK + 0.45, KIND.LANDMARK, 'post', jt.posts);
  // room for it, from the bottom to a soldier's height over the deck
  const [lo, hi] = worldBounds(f, [-JW, 0, -L], [JW, 0, 0]), whole = { lmin: [-JW, 0, -L], lmax: [JW, 0, 0] };
  const meets = (x0, z0, x1, z1) => x0 < hi[0] && x1 > lo[0] && z0 < hi[2] && z1 > lo[2] && framedOverlaps(f, whole, x0, z0, x1, z1);
  const over = (q) => q.min[1] < DECK + 1.8 && q.max[1] > Math.max(0, g((q.min[0] + q.max[0]) / 2, (q.min[2] + q.max[2]) / 2)) && meets(q.min[0], q.min[2], q.max[0], q.max[2]);   // (not a rock deep under it)
  const hit = solid().find((q) => !soft(q) && q.kind !== KIND.FENCE && over(q));
  if (hit) refuse(`${what}: ${hit.surface === 'wood' || hit.surface === 'post' ? 'another jetty' : named(hit)} in the way`);
  const v = parked(at(L / 2), JW, L / 2, yaw);
  if (v) refuse(`${what}: a ${v} is parked in its way`);
  const under = (e) => { const q = e.boxId >= 0 && D.boxes[e.boxId]; return meets(e.x - 0.4, e.z - 0.4, e.x + 0.4, e.z + 0.4) || (q && meets(q.min[0], q.min[2], q.max[0], q.max[2])); };
  D.trees = D.trees.filter((t) => !under(t) || (bury.add(t.boxId), false));
  D.bushes = D.bushes.filter((u) => !under(u));
  D.props = D.props.filter((p) => p.support >= 0 || (p.boxId >= 0 ? !soft(D.boxes[p.boxId]) : p.t !== 'fern') || !under(p) || (p.boxId >= 0 && bury.add(p.boxId), false));
  const id0 = D.boxes.length, fr = turned ? (D.frames ||= []).push(f) - 1 : undefined;
  boxes.forEach((b, i) => D.boxes.push(own({ id: id0 + i, ...b, ...(turned && { fr }) }, a.uid)));
  D.jetties.push({ ...jt, deck: jt.deck.map((i) => id0 + i), posts: jt.posts.map((i) => id0 + i) });
}

// D: the map near the end of compile, its lists filtered. g(x, z): the ground. solid(): the boxes standing. take(what, i): a tree,
// bush or stone out of the way
export function placePieces(D, added, { own, g, roadDist, standing, soft, parked, named, bury, refuse }) {
  const put = [], bare = new Set();
  for (const a of added) {
    if (a.piece === 'jetty') { placeJetty(D, a, { own, g, solid: standing, soft, parked, named, bury, refuse }); continue; }
    const P = PIECES[a.piece], what = P.name, x = a.at.dx, z = a.at.dz, y = g(x, z), yaw = rad(a.at.deg), fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    if (Math.abs(x) > D.playBound - 2 || Math.abs(z) > D.playBound - 2) refuse(`${what}: outside the battlefield`);
    if (y < 0.3) refuse(`${what}: in the water`);
    if (a.piece !== 'wire' && a.piece !== 'ammo' && roadDist(x, z) < ROAD_HALF) refuse(`${what}: on a road`);   // (vehicles drive over a crate)
    const box = (min, max, kind, more = {}) => own({ id: D.boxes.length, min, max, kind, hp: 0, maxHp: 0, destructible: false, building: -1, color: null, ...more }, a.uid);
    const prop = (t, turn, boxId) => { const p = own({ t, x, y, z, yaw: turn, s: 1, boxId, support: -1 }, a.uid); D.props.push(p); return p; };
    let b = null;
    if (a.piece === 'fence') { const { min, max } = fenceBox(x, y, z, yaw); b = box(min, max, KIND.FENCE, { hp: 30, maxHp: 30, destructible: true, prop: 'fence' }); }
    else if (a.piece === 'tpole' || a.piece === 'pole') b = box([x - 0.13, y, z - 0.13], [x + 0.13, y + 7.2, z + 0.13], KIND.POLE, { prop: 'tpole' });
    else if (a.piece === 'ammo') {   // as mapgen.js's placeAmmo; off the quarters in a frame of its own
      const f = frameAbout(yaw, 0, 0, x, z), hs = [[-0.5, -0.3], [0.5, -0.3], [-0.5, 0.3], [0.5, 0.3]].map(([u, v]) => g(toWorldX(f, u, v), toWorldZ(f, u, v))), y0 = Math.min(...hs);
      if (Math.max(...hs) - y0 > 0.5) refuse(`${what}: too steep`);
      if (D.ammo.length >= CRATES) refuse(`${CRATES} ammo crates is all a map takes`);
      const v = parked([x, z], 0.5, 0.3, yaw);
      if (v) refuse(`${what}: a ${v} is parked there`);
      const lmin = [-0.5, y0, -0.3], lmax = [0.5, y0 + 0.55, 0.3], [min, max] = worldBounds(f, lmin, lmax);
      b = box(min, max, KIND.AMMO, a.at.deg % 90 ? { lmin, lmax, fr: (D.frames ||= []).push(f) - 1 } : {});
    }
    else if (a.piece !== 'wire') { const r = a.piece === 'street' ? 0.08 : 0.07; b = box([x - r, y, z - r], [x + r, y + (a.piece === 'street' ? 5.4 : 4.2), z + r], KIND.TRUNK); }
    if (b) {
      const over = (q) => q.min[0] < b.max[0] && q.max[0] > b.min[0] && q.min[2] < b.max[2] && q.max[2] > b.min[2] && q.max[1] > b.min[1] + 0.05 && q.min[1] < b.max[1] - 0.05;
      const hit = b.kind !== KIND.FENCE && standing().find((q) => !soft(q) && q.kind !== KIND.FENCE && over(q));
      if (hit) refuse(`${what}: ${named(hit)} in the way`);
      // trees, bushes and stones make way
      const under = (e) => e.boxId >= 0 && over(D.boxes[e.boxId]);
      D.trees = D.trees.filter((t) => !under(t) || (bury.add(t.boxId), false));
      D.props = D.props.filter((p) => p.boxId < 0 || !soft(D.boxes[p.boxId]) || !under(p) || (bury.add(p.boxId), false));
      D.boxes.push(b);
      if (a.piece === 'fence') D.vehOnly.push(b.id);
    }
    const c = Math.cos(yaw), s = Math.sin(yaw), R = P.rect;
    D.bushes = D.bushes.filter((u) => { const dx = u.x - x, dz = u.z - z, lx = c * dx - s * dz, lz = s * dx + c * dz; return lx < R[0] - 0.3 || lx > R[2] + 0.3 || lz < R[1] - 0.3 || lz > R[3] + 0.3; });
    if (a.piece === 'street' || a.piece === 'post') { D.lamps.push({ kind: a.piece, x, y, z, ax: fx, az: fz, boxId: b.id }); continue; }
    if (a.piece === 'ammo') { D.ammo.push({ x, y: b.min[1], z, boxId: b.id }); continue; }
    if (a.piece === 'fence') D.fences.push({ x, y, z, ux: Math.sin(yaw), uz: Math.cos(yaw), boxId: b.id });
    const p = prop(a.piece === 'pole' ? 'tpole' : a.piece, a.piece === 'wire' ? yaw + Math.PI / 2 : yaw, b ? b.id : -1);
    if (a.piece === 'tpole') put.push(p); else if (a.piece === 'pole') bare.add(p);
  }
  if (put.length) string(D, put, bare, g);
}
const headOf = (p) => [p.x, p.y + HEAD, p.z, p.yaw, 0.55];
// the wires of poles put down: each to the nearest pole it can reach, and to the nearest one lying the other way
function string(D, put, bare, g) {
  const poles = D.props.filter((p) => p.t === 'tpole' && p.boxId >= 0 && !bare.has(p)), many = new Map(), joined = new Set(), pair = (a, b) => `${Math.min(a, b)},${Math.max(a, b)}`;
  const count = (id) => many.set(id, (many.get(id) ?? 0) + 1), note = (a, b) => { count(a); count(b); joined.add(pair(a, b)); };
  for (const s of D.powerSpans) if (!s.guy) note(...s.boxes);
  const clear = (a, b) => {   // the ground 3 m under the wires, and no house between
    const d = Math.hypot(b.x - a.x, b.z - a.z), n = Math.max(2, Math.ceil(d / 2.5));
    for (let i = 1; i < n; i++) {
      const t = i / n, x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t;
      if (g(x, z) > a.y + (b.y - a.y) * t + HEAD - d * 0.14 * t * (1 - t) - 3) return false;
      if (D.buildings.some((q) => { const f = q.fr === undefined ? null : D.frames[q.fr], u = f ? toLocalX(f, x, z) : x, v = f ? toLocalZ(f, x, z) : z; return u > q.x0 - 0.5 && u < q.x1 + 0.5 && v > q.z0 - 0.5 && v < q.z1 + 0.5; })) return false;
    }
    return true;
  };
  const mine = new Set(put), before = new Set();
  for (const a of put) {
    // (in the order they were put down: each to what stood there already, so a line of them is strung along itself)
    const near = poles.filter((b) => b !== a && (!mine.has(b) || before.has(b))).map((b) => ({ b, d: Math.hypot(b.x - a.x, b.z - a.z) })).filter((q) => q.d < REACH && q.d > 1).sort((p, q) => p.d - q.d);
    let first = null;
    for (const { b, d } of near) {
      const ux = (b.x - a.x) / d, uz = (b.z - a.z) / d;
      if ((first && ux * first[0] + uz * first[1] > -0.5) || (many.get(a.boxId) ?? 0) >= SPANS || (many.get(b.boxId) ?? 0) >= SPANS || joined.has(pair(a.boxId, b.boxId)) || !clear(a, b)) continue;
      D.powerSpans.push({ a: headOf(a), b: headOf(b), boxes: [a.boxId, b.boxId] });
      note(a.boxId, b.boxId);
      if (first) break;
      first = [ux, uz];
    }
    before.add(a);
  }
}
// the wires on the map's own poles that were moved or turned go with them (was: box id -> the pole as the base has it); one stretched
// past SPAN comes down
export function rehang(D, was, g) {
  const now = new Map(D.props.filter((p) => p.t === 'tpole' && p.boxId >= 0).map((p) => [p.boxId, p]));
  const moved = (id) => { const p = now.get(id), q = was.get(id); return p && q && (p.x !== q.x || p.y !== q.y || p.z !== q.z || p.yaw !== q.yaw) ? [p, q] : null; };
  D.powerSpans = D.powerSpans.filter((s) => {
    const a = moved(s.boxes[0]), b = moved(s.boxes[1]);
    if (!a && !b) return true;
    if (s.guy) {   // its stake keeps its place beside the pole
      const [p, q] = a, t = p.yaw - q.yaw, c = Math.cos(t), n = -Math.sin(t), dx = s.b[0] - q.x, dz = s.b[2] - q.z, x = p.x + c * dx - n * dz, z = p.z + n * dx + c * dz;
      s.a = [p.x, p.y + STAY, p.z, p.yaw, 0]; s.b = [x, g(x, z), z, p.yaw, 0];
      return true;
    }
    if (a) s.a = headOf(a[0]);
    if (b) s.b = headOf(b[0]);
    return Math.hypot(s.b[0] - s.a[0], s.b[2] - s.a[2]) <= SPAN;
  });
}
