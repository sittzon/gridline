// A house placed somewhere else (the level editor: tools/editor/houses.js): a rigid move by whole quarter turns about a pivot, then a shift.
// T = { turns 0..3, px, pz (pivot), dx, dy, dz }. One turn is +90 degrees of yaw: (x, z) -> (z, -x) about the pivot.
// Every function returns new objects and never changes what it's given. Boxes stay axis-aligned and spans stay
// low..high, so whatever is stored low end first is re-ordered here: wall indices, stair direction, roof ends, hinge.
export const spin = (x, z, k) => (k === 1 ? [z, -x] : k === 2 ? [-x, -z] : k === 3 ? [-z, x] : [x, z]);
const WALL = [[0, -1], [0, 1], [-1, 0], [1, 0]];   // which way each wall of a house faces
const flipAxis = (a, T) => (T.turns % 2 ? (a === 'x' ? 'z' : 'x') : a);
const revX = (T) => T.turns === 1 || T.turns === 2;   // what ran up +x now runs down
const revZ = (T) => T.turns === 2 || T.turns === 3;

export function point(x, z, T) {
  const [a, b] = spin(x - T.px, z - T.pz, T.turns);
  return [a + T.px + T.dx, b + T.pz + T.dz];
}
export const inverse = (T) => ({ turns: (4 - T.turns) % 4, px: T.px + T.dx, pz: T.pz + T.dz, dx: -T.dx, dy: -T.dy, dz: -T.dz });
export function rect([x0, z0, x1, z1], T) {
  const [a, b] = point(x0, z0, T), [c, d] = point(x1, z1, T);
  return [Math.min(a, c), Math.min(b, d), Math.max(a, c), Math.max(b, d)];
}
// a coordinate along x (or z), as the coordinate it becomes
const ofX = (u, T) => point(u, T.pz, T)[T.turns % 2];
const ofZ = (u, T) => point(T.px, u, T)[T.turns % 2 ? 0 : 1];
const along = (u, isX, T) => (isX ? ofX(u, T) : ofZ(u, T));
const across = (u, isX, T) => along(u, !isX, T);
const reversed = (isX, T) => (isX ? revX(T) : revZ(T));
const span = (a, b, isX, T) => { const p = along(a, isX, T), q = along(b, isX, T); return p < q ? [p, q] : [q, p]; };
function wall(i, T) {
  if (i < 0) return i;
  const [x, z] = spin(...WALL[i], T.turns);
  return z < 0 ? 0 : z > 0 ? 1 : x < 0 ? 2 : 3;
}

export function boxTo(b, T) {
  const [x0, z0, x1, z1] = rect([b.min[0], b.min[2], b.max[0], b.max[2]], T);
  const out = { ...b, min: [x0, b.min[1] + T.dy, z0], max: [x1, b.max[1] + T.dy, z1] };
  if (b.frameAxis) out.frameAxis = flipAxis(b.frameAxis, T);
  if (b.ramp) {   // (a stair's slope: its two ends carried)
    const R = b.ramp, A = R.alongX ? point(R.ua, 0, T) : point(0, R.ua, T), B = R.alongX ? point(R.ub, 0, T) : point(0, R.ub, T), alongX = T.turns % 2 ? !R.alongX : R.alongX, i = alongX ? 0 : 1, turned = A[i] > B[i];
    out.ramp = { alongX, ua: turned ? B[i] : A[i], ub: turned ? A[i] : B[i], ya: (turned ? R.yb : R.ya) + T.dy, yb: (turned ? R.ya : R.yb) + T.dy };
  }
  return out;
}
export function propTo(p, T) {
  const [x, z] = point(p.x, p.z, T);
  return { ...p, x, y: p.y + T.dy, z, yaw: p.yaw + T.turns * Math.PI / 2 };
}
export function lampTo(l, T) {
  const [x, z] = point(l.x, l.z, T), [ax, az] = spin(l.ax, l.az, T.turns);
  return { ...l, x, y: l.y + T.dy, z, ax, az };
}
export function doorTo(d, T) {
  const isX = d.axis === 'x', [a0, a1] = span(d.a0, d.a1, isX, T);
  return { ...d, axis: flipAxis(d.axis, T), a0, a1, c: across(d.c, isX, T), y: d.y + T.dy,
    inward: reversed(!isX, T) ? -d.inward : d.inward, hingeHi: reversed(isX, T) ? !d.hingeHi : !!d.hingeHi };
}
function stairTo(s, T) {
  if (!s) return s;
  const isX = s.along === 'x';
  return { ...s, along: flipAxis(s.along, T), up: reversed(isX, T) ? -s.up : s.up, s0: along(s.s0, isX, T),
    vWall: across(s.vWall, isX, T), vOpen: across(s.vOpen, isX, T), y: s.y + T.dy, rect: rect(s.rect, T) };
}
export function buildingTo(b, T) {
  const [x0, z0, x1, z1] = rect([b.x0, b.z0, b.x1, b.z1], T), odd = T.turns % 2 === 1;
  const wallSpan = ([wi, a0, a1, ...rest]) => [wall(wi, T), ...span(a0, a1, wi < 2, T), ...rest];
  const out = { ...b, x0, z0, x1, z1, y0: b.y0 + T.dy, doorWalls: b.doorWalls.map((w) => wall(w, T)) };
  if (b.doorSpans) out.doorSpans = b.doorSpans.map(wallSpan);
  if (b.winSpans) out.winSpans = b.winSpans.map(wallSpan);
  if (b.barnDoor) out.barnDoor = wallSpan(b.barnDoor);
  if (b.shop !== undefined) out.shop = wall(b.shop, T);
  if (b.stairWall !== undefined) out.stairWall = wall(b.stairWall, T);
  if (b.stair) out.stair = stairTo(b.stair, T);
  if (b.stair2) out.stair2 = stairTo(b.stair2, T);
  if (b.stairRect) out.stairRect = rect(b.stairRect, T);
  if (b.stairRect2) out.stairRect2 = rect(b.stairRect2, T);
  if (b.rooms) out.rooms = b.rooms.map((r) => { const [a, c, e, f] = rect([r.x0, r.z0, r.x1, r.z1], T); return { ...r, x0: a, z0: c, x1: e, z1: f }; });
  if (b.chimney) { const [x, z] = point(b.chimney.x, b.chimney.z, T); out.chimney = { ...b.chimney, x, y: b.chimney.y + T.dy, z }; }
  if (b.gable) {
    const g = b.gable, rev = reversed(g.alongX, T), [a0, a1] = span(g.a0, g.a1, g.alongX, T);
    out.gable = { ...g, alongX: odd ? !g.alongX : g.alongX, c: across(g.c, g.alongX, T), y: g.y + T.dy, a0, a1 };
    const gs = b.gables.map((s) => { const [u0, u1] = span(s.u0, s.u1, g.alongX, T); return { ...s, u0, u1, end: rev && s.end ? -s.end : s.end }; });
    out.gables = rev ? gs.reverse() : gs;
  }
  if (b.partition) {   // alongX: the wall stands at a constant x, so it runs along z
    const p = b.partition, isX = !p.alongX, [a0, a1] = span(p.a0, p.a1, isX, T), [d0, d1] = span(p.d0, p.d1, isX, T);
    out.partition = { ...p, alongX: odd ? !p.alongX : p.alongX, c: across(p.c, isX, T), a0, a1, d0, d1, y: p.y + T.dy };
  }
  if (b.hearth) {
    const h = b.hearth, isX = h.wi < 2;
    out.hearth = { ...h, wi: wall(h.wi, T), u: along(h.u, isX, T), face: across(h.face, isX, T), inward: reversed(!isX, T) ? -h.inward : h.inward, y: h.y + T.dy };
  }
  return out;
}
// a drawn instance (column-major matrix, its spare w slots and colour kept). Plaster packs the floor height in a[11].
export function matrixTo(a, T, plaster) {
  const o = a.slice();
  for (const c of [0, 4, 8]) { const [x, z] = spin(a[c], a[c + 2], T.turns); o[c] = x; o[c + 2] = z; }
  const [x, z] = point(a[12], a[14], T);
  o[12] = x; o[13] = a[13] + T.dy; o[14] = z;
  if (a[19] === plaster && a[11] >= 1000) o[11] = a[11] + T.dy;
  return o;
}
