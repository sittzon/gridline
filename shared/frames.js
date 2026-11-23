// Frames: a building turned to any angle (docs/rotated-buildings-plan.md).
//
// A framed building keeps the boxes and metadata generation gave it, in its own (local) coordinates, and carries a
// frame that places them in the world:  world = (ox + c*x - s*z, y, oz + s*x + c*z). Yaw only: y is never turned.
// c = cos(yaw), s = -sin(yaw), with yaw as the vehicles' (a quarter turn, yaw +PI/2, takes (x, z) to (z, -x)).
//
// c and s are data: worked out once where the map is made (frameAbout, the server or a tool) and sent in the map
// file. At play only + and * touch them (and Math.sqrt), which every engine rounds alike, so the server and a
// client's prediction agree to the bit. Never call sin/cos/atan2/hypot on a frame at runtime.
//
// A framed box keeps its local box in lmin / lmax and has fr (its frame's index in map.frames); its min / max are its
// world bounding box (worked out here, also sent), so anything that only wants roughly where it is - the spatial
// hash, culling, a centre - reads min / max as for any box. Buildings and doors carry fr and stay local.

// a frame turning by yaw about (px, pz), then shifted by (dx, dz). Not for play: it calls cos / sin.
export function frameAbout(yaw, px, pz, dx = 0, dz = 0) {
  const q = yaw / (Math.PI / 2), k = Math.round(q);
  let c, s;
  if (Math.abs(q - k) < 1e-9) { const m = ((k % 4) + 4) % 4; c = [1, 0, -1, 0][m]; s = [0, -1, 0, 1][m]; }   // quarter turns exactly
  else { c = Math.cos(yaw); s = -Math.sin(yaw); }
  return { ox: px + dx - (c * px - s * pz), oz: pz + dz - (s * px + c * pz), c, s, yaw };
}

export const toWorldX = (f, x, z) => f.ox + f.c * x - f.s * z;
export const toWorldZ = (f, x, z) => f.oz + f.s * x + f.c * z;
export const toLocalX = (f, x, z) => f.c * (x - f.ox) + f.s * (z - f.oz);
export const toLocalZ = (f, x, z) => f.c * (z - f.oz) - f.s * (x - f.ox);

// the world bounding box of a local box (y as it is)
export function worldBounds(f, lmin, lmax) {
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const x of [lmin[0], lmax[0]]) for (const z of [lmin[2], lmax[2]]) {
    const wx = toWorldX(f, x, z), wz = toWorldZ(f, x, z);
    if (wx < x0) x0 = wx; if (wx > x1) x1 = wx;
    if (wz < z0) z0 = wz; if (wz > z1) z1 = wz;
  }
  return [[x0, lmin[1], z0], [x1, lmax[1], z1]];
}

// does a framed box's footprint overlap the world rectangle [x0, x1] x [z0, z1]? Its world bounds already do (the
// caller tested them: the world axes); this is the frame's two axes, the other half of the separating-axis test.
export function framedOverlaps(f, b, x0, z0, x1, z1) {
  let lx0 = Infinity, lz0 = Infinity, lx1 = -Infinity, lz1 = -Infinity;
  for (let k = 0; k < 4; k++) {
    const x = k & 1 ? x1 : x0, z = k & 2 ? z1 : z0, lx = toLocalX(f, x, z), lz = toLocalZ(f, x, z);
    if (lx < lx0) lx0 = lx; if (lx > lx1) lx1 = lx;
    if (lz < lz0) lz0 = lz; if (lz > lz1) lz1 = lz;
  }
  return lx0 < b.lmax[0] && lx1 > b.lmin[0] && lz0 < b.lmax[2] && lz1 > b.lmin[2];
}

// the point of a box's footprint nearest (x, z), in the world: into out[0], out[1]
export function nearestXZ(frames, b, x, z, out) {
  const f = b.fr === undefined ? null : frames[b.fr];
  if (!f) { out[0] = x < b.min[0] ? b.min[0] : x > b.max[0] ? b.max[0] : x; out[1] = z < b.min[2] ? b.min[2] : z > b.max[2] ? b.max[2] : z; return out; }
  let lx = toLocalX(f, x, z), lz = toLocalZ(f, x, z);
  lx = lx < b.lmin[0] ? b.lmin[0] : lx > b.lmax[0] ? b.lmax[0] : lx;
  lz = lz < b.lmin[2] ? b.lmin[2] : lz > b.lmax[2] ? b.lmax[2] : lz;
  out[0] = toWorldX(f, lx, lz); out[1] = toWorldZ(f, lx, lz);
  return out;
}

// ---- making framed maps (the server, the editor, tests): never at play

// frame building bi of a map's data (generateMap's): its boxes, doors, furniture and lamps. Its boxes' current world
// coordinates become its local ones. Returns the frame's index.
export function frameBuilding(data, bi, f) {
  const frames = data.frames || (data.frames = []), fr = frames.length;
  frames.push(f);
  const own = new Set();
  for (const b of data.boxes) {
    if (b.building !== bi) continue;
    own.add(b.id);
    b.fr = fr; b.lmin = b.min.slice(); b.lmax = b.max.slice();
    [b.min, b.max] = worldBounds(f, b.lmin, b.lmax);
  }
  data.buildings[bi].fr = fr;
  for (const d of data.doors) if (d.building === bi) d.fr = fr;
  for (const p of data.props) {
    if (!own.has(p.boxId) && !own.has(p.support)) continue;
    const x = toWorldX(f, p.x, p.z), z = toWorldZ(f, p.x, p.z);
    p.x = x; p.z = z; p.yaw = wrapAngle(p.yaw + f.yaw);
  }
  for (const l of data.lamps) {
    if (!own.has(l.boxId)) continue;
    const x = toWorldX(f, l.x, l.z), z = toWorldZ(f, l.x, l.z), ax = f.c * l.ax - f.s * l.az, az = f.s * l.ax + f.c * l.az;
    l.x = x; l.z = z; l.ax = ax; l.az = az;
  }
  return fr;
}
const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// a drawn instance (column-major 4x4, its spare w slots kept) carried from a frame into the world, in place
export function matrixToWorld(a, f, o = 0) {
  for (const k of [0, 4, 8]) { const x = a[o + k], z = a[o + k + 2]; a[o + k] = f.c * x - f.s * z; a[o + k + 2] = f.s * x + f.c * z; }
  const x = a[o + 12], z = a[o + 14];
  a[o + 12] = toWorldX(f, x, z); a[o + 14] = toWorldZ(f, x, z);
  return a;
}
// The box shader lays a turned building's patterns along its walls: its instances carry the frame's turn in the
// fraction of their material number (|code| <= 0.24, so rounding still gives the material; BOX_FS reads it back).
export const turnCode = (f) => Math.atan2(f.s, f.c) / Math.PI * 0.24;
// a whole box instance (matrix, then colour and material at 16..19) carried into the world and marked as turned
export function turnInstance(a, f) { matrixToWorld(a, f); a[19] += turnCode(f); return a; }
