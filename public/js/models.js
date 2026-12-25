// Procedural soldier, weapon and vehicle models built from instanced primitives (boxes, cylinders,
// spheres, capsules, domes; optionally tapered), with walk/crouch/aim/death animation and 2-bone arm IK.
import { cylMatrix, REFINERY } from '/shared/refinery.js';
import { ROCKET, launchPath } from '/shared/rocket.js';
import { WRECK } from '/shared/wreck.js';
import { TURBINES } from '/shared/turbines.js';
import { TELESCOPE } from '/shared/telescope.js';
import { RAILWAY } from '/shared/railway.js';
import { PORT, spreaderAt } from '/shared/port.js';
import { SKIJUMP } from '/shared/skijump.js';
import { SOLAR, heliostatNormal } from '/shared/solar.js';
import { CASTLE } from '/shared/castle.js';
import { AIRWAR } from '/shared/airwar.js';
import { EXCAVATOR } from '/shared/excavator.js';
import { CHAIRLIFT, chairAt } from '/shared/chairlift.js';
import { ARTY } from '/shared/artillery.js';
import { WARSHIPS } from '/shared/warships.js';
import { WAGON_MG } from '/shared/vehicles.js';
import { BOX_STRIDE, MAT, SHAPE, MESH } from './renderer.js';
import { rifleMagazineDrop, PRIMARIES, WEAPONS, primaryWith } from '/shared/constants.js';
import { mat4, wrapAngle } from '/fieldkit/core/math.js';

const { BOX, CYL, SPH, CAP, DOME } = SHAPE;
const HALF_PI = Math.PI / 2;

// Team kit: NORTH in woodland greens, SOUTH in arid tans. Colours are base tones; the CAMO
// material breaks them up into disruptive patterns in the shader.
const TEAM = [
  { cloth: [0.2, 0.23, 0.16], vest: [0.17, 0.19, 0.13], helmet: [0.19, 0.22, 0.15], scarf: [0.16, 0.17, 0.13], band: [0.18, 0.3, 0.45] },
  { cloth: [0.43, 0.36, 0.25], vest: [0.36, 0.3, 0.2], helmet: [0.4, 0.34, 0.23], scarf: [0.36, 0.3, 0.22], band: [0.5, 0.26, 0.12] },
];
export const TEAM_PAINT = [[0.19, 0.21, 0.15], [0.42, 0.36, 0.25]];
const SKIN = [0.55, 0.4, 0.31], GLOVE = [0.1, 0.095, 0.085], BOOT = [0.13, 0.11, 0.09], SOLE = [0.05, 0.05, 0.045];
const GUN = [0.04, 0.04, 0.042], GUN2 = [0.13, 0.13, 0.12], FDE = [0.33, 0.28, 0.2], OPTIC = [0.05, 0.05, 0.05];
const TUBE = [0.2, 0.22, 0.16], BARE = [0.2, 0.2, 0.19], BRASS = [0.55, 0.42, 0.16], ROCKETC = [0.25, 0.28, 0.2];
// a shotgun shell's red hull; what a primary's magazine is drawn in (the M-12's is a pair of shells: tan elsewhere)
const MARK_W = [0.62, 0.6, 0.55], MARK_Y = [0.6, 0.44, 0.06], STAMP = [0.3, 0.3, 0.29];   // (a gun's paint-filled marks, a launcher's stencils: <name>_marks; its roll stamps, cut through the finish to the metal: <name>_stamps)
const SHELL = [0.42, 0.05, 0.04], magCol = (name) => (name === 'gun_shotgun_mag' ? SHELL : FDE);

const A = mat4.create(), T = mat4.create();
// distance LOD for the current writer call: far vehicles get plain wheels, far soldiers a plain rifle
let FAR = false;
// level of detail for Blender meshes: 0 full, 1 mid (`<name>_l1`), 2 far (`<name>_l2`); set per vehicle / held weapon
let LODK = 0;
const LOD_SUF = ['', '_l1', '_l2'];
// (each level's answers kept by name: the name + suffix had been a new string and a lookup on every call, thousands a
// frame - weapons, vehicles, showpieces; meshesChanged() forgets them when the mesh packs move names to better levels)
const LM = [new Map(), new Map(), new Map()];
const lm = (name) => {
  const m = LM[LODK];
  let v = m.get(name);
  if (v === undefined) { v = MESH[name + LOD_SUF[LODK]] ?? MESH[name]; m.set(name, v === undefined ? -1 : v); return v; }
  return v === -1 ? undefined : v;
};
export function meshesChanged() { for (const m of LM) m.clear(); }
// a mesh name made of a prefix and a part (K.p + '_hull', gun + '_poly'), kept: built anew, it had been a new string - and
// its hash, to look it up - on every call, dozens a vehicle and a held weapon a frame
const KN = new Map();
const kn = (p, part) => { let t = KN.get(p); if (t === undefined) KN.set(p, t = new Map()); let s = t.get(part); if (s === undefined) t.set(part, s = p + part); return s; };
function mulInto(out, a, b) {
  const a00 = a[0], a01 = a[1], a02 = a[2], a03 = a[3], a10 = a[4], a11 = a[5], a12 = a[6], a13 = a[7];
  const a20 = a[8], a21 = a[9], a22 = a[10], a23 = a[11], a30 = a[12], a31 = a[13], a32 = a[14], a33 = a[15];
  for (let i = 0; i < 4; i++) {
    const b0 = b[i * 4], b1 = b[i * 4 + 1], b2 = b[i * 4 + 2], b3 = b[i * 4 + 3];
    out[i * 4] = a00 * b0 + a10 * b1 + a20 * b2 + a30 * b3;
    out[i * 4 + 1] = a01 * b0 + a11 * b1 + a21 * b2 + a31 * b3;
    out[i * 4 + 2] = a02 * b0 + a12 * b1 + a22 * b2 + a32 * b3;
    out[i * 4 + 3] = a03 * b0 + a13 * b1 + a23 * b2 + a33 * b3;
  }
  return out;
}

const SIDES = [-1, 1];   // hoisted loop and colour constants: a literal in a writer is a new array every call (thousands a frame)
const C_TANKWHEEL = [0.15, 0.15, 0.13], C_OLIVE = [0.17, 0.18, 0.14], C_HUB = [0.22, 0.23, 0.18], C_CABIN = [0.16, 0.16, 0.15], C_MOTOR = [0.06, 0.06, 0.065], C_LAMPOFF = [0.5, 0.5, 0.45];

// Instance writer with one bucket per primitive shape. Bucket 0 (boxes) is also exposed as
// data / n / cap so code that writes raw box instances (debris) keeps working.
// A bucket's array is made as it's first written to and doubles as it fills, up to its cap (caps: the primitives', meshCap:
// a Blender mesh's): given whole to every mesh numbered below the highest one written, the frame's four writers had held
// ~124 MB for ~2,200 instances. Code that writes into b.data itself asks for the room first (fitBucket).
const NO_INST = new Float32Array(0), FIRST_ROOM = 8;
// bucket b's array made big enough for n instances in all (or its cap, if that's fewer); what's in it stays
export function fitBucket(b, n) {
  const room = b.data.length / BOX_STRIDE;
  if (n <= room || room >= b.cap) return b;
  const d = new Float32Array(Math.min(b.cap, Math.max(n, room * 2, FIRST_ROOM)) * BOX_STRIDE);
  d.set(b.data); b.data = d;
  return b;
}
export class ShapeWriter {
  constructor(caps, meshCap = 512) { this.meshCap = meshCap; this.buckets = caps.map((cap) => ({ data: NO_INST, n: 0, cap })); }
  bucket(k) {
    while (this.buckets.length <= k) this.buckets.push({ data: NO_INST, n: 0, cap: this.meshCap });
    return this.buckets[k];
  }
  get data() { return this.buckets[0].data; }
  get n() { return this.buckets[0].n; }
  set n(v) { this.buckets[0].n = v; }
  get cap() { return this.buckets[0].cap; }
  reset() { for (const b of this.buckets) b.n = 0; }
  // writes parent * T(ox,oy,oz) * S(sx,sy,sz); tx/ty taper the cross-section toward local +Z
  // info: a value for the material in the instance's iM2.w (MAT.PAINT: how worn the paint is, 0..1)
  box(parent, ox, oy, oz, sx, sy, sz, col, mat, shape = BOX, tx = 0, ty = 0, info = 0) {
    const b = this.buckets[shape] || this.bucket(shape);
    if (b.n >= b.cap) return;
    // parent * T(o) * S(s) written straight into the instance: the columns scaled and the origin carried through - the
    // same sums, in the same order, as composing T (no turn: its zeros add nothing) and the full product, without 6
    // trig calls, 64 multiplies and a copy (thousands a frame: vehicles, wires, weapons, the showpieces). The scale and
    // offset rounded to f32 as T held them
    const o = b.n * BOX_STRIDE, p = parent, fr = Math.fround;
    if (o >= b.data.length) fitBucket(b, b.n + 1);
    const d = b.data;
    const kx = fr(sx), ky = fr(sy), kz = fr(sz), qx = fr(ox), qy = fr(oy), qz = fr(oz);
    d[o] = p[0] * kx; d[o + 1] = p[1] * kx; d[o + 2] = p[2] * kx; d[o + 3] = tx;
    d[o + 4] = p[4] * ky; d[o + 5] = p[5] * ky; d[o + 6] = p[6] * ky; d[o + 7] = ty;
    d[o + 8] = p[8] * kz; d[o + 9] = p[9] * kz; d[o + 10] = p[10] * kz; d[o + 11] = info;
    d[o + 12] = p[0] * qx + p[4] * qy + p[8] * qz + p[12];
    d[o + 13] = p[1] * qx + p[5] * qy + p[9] * qz + p[13];
    d[o + 14] = p[2] * qx + p[6] * qy + p[10] * qz + p[14];
    d[o + 15] = p[3] * qx + p[7] * qy + p[11] * qz + p[15];
    d[o + 16] = col[0]; d[o + 17] = col[1]; d[o + 18] = col[2]; d[o + 19] = mat;
    b.n++;
  }
  // a rod of radius r from the middle (mx, my, mz) along d = (dx, dy, dz), its length |d| (a box along its local Z, as
  // compose with yaw atan2(-dx, -dz) and pitch atan2(dy, |dxz|) and box(.., r * 2?, ...) would lay it - written straight
  // from the direction: two square roots instead of trig and two matrix products. The wires' segments, ~1,600 a frame)
  rod(mx, my, mz, dx, dy, dz, w, col, mat, shape = BOX) {
    const b = this.buckets[shape] || this.bucket(shape);
    if (b.n >= b.cap) return;
    const h2 = dx * dx + dz * dz, h = Math.sqrt(h2), L = Math.sqrt(h2 + dy * dy) || 1e-6;
    const cy = h > 1e-9 ? -dz / h : 1, sy = h > 1e-9 ? -dx / h : 0, cp = h / L, sp = dy / L;
    const o = b.n * BOX_STRIDE;
    if (o >= b.data.length) fitBucket(b, b.n + 1);
    const d = b.data;
    d[o] = cy * w; d[o + 1] = 0; d[o + 2] = -sy * w; d[o + 3] = 0;
    d[o + 4] = sy * sp * w; d[o + 5] = cp * w; d[o + 6] = cy * sp * w; d[o + 7] = 0;
    d[o + 8] = sy * cp * L; d[o + 9] = -sp * L; d[o + 10] = cy * cp * L; d[o + 11] = 0;
    d[o + 12] = mx; d[o + 13] = my; d[o + 14] = mz; d[o + 15] = 1;
    d[o + 16] = col[0]; d[o + 17] = col[1]; d[o + 18] = col[2]; d[o + 19] = mat;
    b.n++;
  }
  raw(m, col, mat, shape = BOX) {   // (shape: the unit primitive m stretches - SHAPE.CYL / CAP run along local Y)
    const b = this.buckets[shape] || this.bucket(shape);
    if (b.n >= b.cap) return;
    const o = b.n * BOX_STRIDE;
    if (o >= b.data.length) fitBucket(b, b.n + 1);
    b.data.set(m, o);
    b.data[o + 3] = 0; b.data[o + 7] = 0;
    b.data[o + 16] = col[0]; b.data[o + 17] = col[1]; b.data[o + 18] = col[2]; b.data[o + 19] = mat;
    b.n++;
  }
}
export const BoxWriter = ShapeWriter;

// joint: parent * T(px,py,pz) * R(yaw,pitch,roll)
function joint(out, parent, px, py, pz, yaw, pitch, roll) {
  mat4.compose(T, px, py, pz, yaw, pitch, roll, 1, 1, 1);
  return mulInto(out, parent, T);
}

const segM = mat4.create();
// Round segment between two points in parent space; radius r0 at p0, r1 at p1.
function seg(w, parent, x0, y0, z0, x1, y1, z1, r0, r1, col, mat, shape = CAP) {
  const dx = x1 - x0, dy = y1 - y0, dz = z1 - z0, L = Math.hypot(dx, dy, dz) || 1e-4;
  joint(segM, parent, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, Math.atan2(-dx, -dz), Math.asin(Math.max(-1, Math.min(1, dy / L))), 0);
  const len = shape === CAP ? L + (r0 + r1) * 0.9 : L;
  const t = 1 - r0 / r1; // local +Z end sits at p0
  w.box(segM, 0, 0, 0, r1 * 2, r1 * 2, len, col, mat, shape, t, t);
}

// 2-bone IK (shoulder S -> hand H, pole hint P), all in the same space; returns elbow
function solveElbow(S, H, a, b, P, out) {
  let ux = H[0] - S[0], uy = H[1] - S[1], uz = H[2] - S[2];
  let d = Math.hypot(ux, uy, uz) || 1e-4;
  ux /= d; uy /= d; uz /= d;
  d = Math.min(d, (a + b) * 0.999);
  const x = (a * a - b * b + d * d) / (2 * d), h = Math.sqrt(Math.max(0, a * a - x * x));
  const pd = P[0] * ux + P[1] * uy + P[2] * uz;
  let px = P[0] - pd * ux, py = P[1] - pd * uy, pz = P[2] - pd * uz;
  const pl = Math.hypot(px, py, pz) || 1; px /= pl; py /= pl; pz /= pl;
  out[0] = S[0] + ux * x + px * h; out[1] = S[1] + uy * x + py * h; out[2] = S[2] + uz * x + pz * h;
  return out;
}

const root = mat4.create(), hip = mat4.create(), thigh = mat4.create(), shin = mat4.create(), chest = mat4.create(), aim = mat4.create(), head = mat4.create();
const helm = mat4.create(), aimLocal = mat4.create(), gunM = mat4.create(), magM = mat4.create(), tmp = mat4.create(), handM = mat4.create();
const vS = [0, 0, 0], vH = [0, 0, 0], vE = [0, 0, 0], vP = [0, 0, 0];

// Modern carbine in gun space: bore along -Z at y = 0.012, buttstock toward +Z, muzzle at z ~ -0.63.
function writeRifle(w, G, magDrop = 0, detail = 1) {
  w.box(G, 0, -0.022, 0.255, 0.042, 0.095, 0.15, GUN2, MAT.METAL, BOX, 0, -0.25);    // buttstock
  w.box(G, 0, -0.024, 0.335, 0.045, 0.11, 0.014, SOLE, MAT.RUBBER);                  // butt pad
  w.box(G, 0, 0.004, 0.13, 0.028, 0.028, 0.12, GUN, MAT.METAL, CYL);                 // buffer tube
  w.box(G, 0, -0.018, 0.005, 0.046, 0.058, 0.2, GUN, MAT.METAL);                     // lower receiver
  w.box(G, 0, 0.026, -0.03, 0.05, 0.048, 0.25, GUN, MAT.METAL);                      // upper receiver
  w.box(G, 0, 0.052, -0.03, 0.022, 0.008, 0.25, GUN, MAT.METAL);                     // top rail
  joint(tmp, G, 0, -0.06, 0.07, 0, -0.32, 0);
  w.box(tmp, 0, -0.035, 0, 0.032, 0.085, 0.042, GUN2, MAT.RUBBER);                   // pistol grip
  w.box(G, 0, -0.052, 0.025, 0.012, 0.005, 0.07, GUN, MAT.METAL);                    // trigger guard
  w.box(G, 0, -0.058, -0.065, 0.032, 0.046, 0.075, GUN, MAT.METAL);                  // magwell
  if (magDrop < 0.95) {
    joint(magM, G, 0, -0.08 - magDrop * 0.25, -0.068, 0, 0.2, 0);
    w.box(magM, 0, -0.045, 0, 0.026, 0.1, 0.064, FDE, MAT.METAL);                    // polymer magazine
    joint(tmp, magM, 0, -0.095, 0.004, 0, 0.18, 0);
    w.box(tmp, 0, -0.02, 0, 0.026, 0.05, 0.062, FDE, MAT.METAL);
  }
  w.box(G, 0, 0.018, -0.285, 0.056, 0.06, 0.3, GUN2, MAT.METAL, BOX, 0.08, 0);       // handguard
  w.box(G, 0, 0.05, -0.285, 0.02, 0.008, 0.3, GUN, MAT.METAL);                       // handguard rail
  w.box(G, 0, -0.02, -0.33, 0.026, 0.05, 0.03, GUN, MAT.METAL);                      // vertical grip stub
  w.box(G, 0, 0.012, -0.5, 0.02, 0.02, 0.16, GUN, MAT.METAL, CYL);                   // barrel
  w.box(G, 0, 0.03, -0.45, 0.028, 0.024, 0.024, GUN, MAT.METAL);                     // gas block
  w.box(G, 0, 0.012, -0.605, 0.03, 0.03, 0.055, GUN, MAT.METAL, CYL);                // flash hider
  // holographic sight: open frame so the reticle can be looked through
  w.box(G, 0, 0.06, -0.03, 0.03, 0.014, 0.07, OPTIC, MAT.METAL);                     // mount
  if (detail) {
    w.box(G, 0, 0.1, -0.03, 0.044, 0.006, 0.08, OPTIC, MAT.METAL);                   // hood
    w.box(G, 0.02, 0.083, -0.03, 0.005, 0.04, 0.08, OPTIC, MAT.METAL);
    w.box(G, -0.02, 0.083, -0.03, 0.005, 0.04, 0.08, OPTIC, MAT.METAL);
    w.box(G, 0.032, 0.025, -0.38, 0.016, 0.03, 0.05, OPTIC, MAT.METAL, CYL);         // weapon light
  } else w.box(G, 0, 0.082, -0.03, 0.044, 0.04, 0.08, OPTIC, MAT.METAL);
}

// p: {x,y,z,yaw,pitch,crouch,team,walk,speed,dead(0..1),weapon,reload,fire,seated}
// lod: the meshes' detail level (0 full, 1 mid, 2 far: build_models.py LEGACY_LODS), picked by distance in main.js
export function writeSoldier(w, p, lod = 0) {
  FAR = false; LODK = lod;   // (LODK had been whatever the last held weapon left)
  if (MESH.torso !== undefined) return writeSoldierMesh(w, p);
  const t = TEAM[p.team] || TEAM[0];
  const die = p.dead || 0;
  mat4.compose(root, p.x, p.y, p.z, p.yaw, -die * 1.5, die * 0.25, 1, 1, 1);
  const crouch = p.crouch;
  const hipY = p.seated ? 0.55 : 0.94 - crouch * 0.34 - die * 0.1;
  const k = Math.min(1, p.speed / 5);
  const ph = p.walk;
  const sw = Math.sin(ph) * 0.62 * k;
  const run = p.speed > 6.5 ? 1 : 0;
  // ---- legs ----
  for (let side = -1; side <= 1; side += 2) {
    let tA = sw * side, kA = Math.max(0, Math.sin(ph + (side > 0 ? 0 : Math.PI) - 0.6)) * 0.9 * k;
    if (crouch) { tA = side < 0 ? 1.25 : 0.25; kA = side < 0 ? 2.0 : 1.75; }
    if (p.seated) { tA = 1.45; kA = 1.4; }
    tA -= die * 0.2;
    joint(thigh, root, side * 0.105, hipY, 0, 0, tA, 0);
    seg(w, thigh, 0, 0.03, 0, 0, -0.42, 0, 0.105, 0.072, t.cloth, MAT.CAMO);
    w.box(thigh, side * 0.08, -0.2, -0.005, 0.035, 0.13, 0.11, t.cloth, MAT.CAMO);   // cargo pocket
    w.box(thigh, 0, -0.44, -0.06, 0.11, 0.12, 0.07, t.vest, MAT.GEAR, SPH);         // knee pad
    joint(shin, thigh, 0, -0.44, 0, 0, -kA, 0);
    seg(w, shin, 0, 0, 0, 0, -0.36, 0, 0.066, 0.052, t.cloth, MAT.CAMO);
    seg(w, shin, 0, -0.33, 0.005, 0, -0.45, 0.005, 0.062, 0.06, BOOT, MAT.CLOTH, CYL); // boot upper
    w.box(shin, 0, -0.455, -0.04, 0.095, 0.07, 0.2, BOOT, MAT.CLOTH, BOX, 0, -0.3);   // boot toe
    w.box(shin, 0, -0.495, -0.035, 0.1, 0.025, 0.26, SOLE, MAT.RUBBER);
  }
  // ---- torso ----
  const lean = crouch * 0.25 + run * 0.18 + p.pitch * 0.15;
  joint(hip, root, 0, hipY, 0, 0, -lean + Math.sin(ph * 2) * 0.03 * k, 0);
  w.box(hip, 0, 0.03, 0, 0.37, 0.24, 0.23, t.cloth, MAT.CAMO, SPH);                 // pelvis
  w.box(hip, 0, 0.11, 0, 0.33, 0.05, 0.215, t.vest, MAT.GEAR, CYL);                 // belt
  w.box(hip, 0.16, 0.06, 0.04, 0.05, 0.1, 0.11, t.vest, MAT.GEAR);                  // dump pouch
  w.box(hip, -0.15, 0.06, 0.06, 0.05, 0.1, 0.07, t.vest, MAT.GEAR);                 // IFAK
  w.box(hip, 0, 0.21, 0.0, 0.36, 0.26, 0.22, t.cloth, MAT.CAMO, SPH);               // abdomen
  w.box(hip, 0, 0.39, 0.0, 0.42, 0.34, 0.23, t.cloth, MAT.CAMO, SPH);               // chest
  // plate carrier: front & back plates, cummerbund, shoulder straps
  w.box(hip, 0, 0.36, -0.1, 0.3, 0.32, 0.06, t.vest, MAT.GEAR, BOX, 0.1, 0);
  w.box(hip, 0, 0.37, 0.1, 0.3, 0.33, 0.06, t.vest, MAT.GEAR, BOX, 0.1, 0);
  w.box(hip, 0, 0.29, 0, 0.37, 0.15, 0.22, t.vest, MAT.GEAR);
  for (const sx of SIDES) w.box(hip, sx * 0.1, 0.52, 0, 0.07, 0.03, 0.25, t.vest, MAT.GEAR);
  for (let i = -1; i <= 1; i++) w.box(hip, i * 0.085, 0.29, -0.145, 0.07, 0.12, 0.045, t.vest, MAT.GEAR); // mag pouches
  w.box(hip, -0.08, 0.44, -0.14, 0.09, 0.07, 0.03, t.vest, MAT.GEAR);               // admin pouch
  w.box(hip, 0.19, 0.33, 0.04, 0.05, 0.15, 0.1, t.vest, MAT.GEAR);                  // radio
  w.box(hip, 0.2, 0.5, 0.07, 0.01, 0.26, 0.01, GUN, MAT.METAL, BOX, 0.6, 0.6);      // radio whip
  w.box(hip, 0, 0.34, 0.18, 0.24, 0.28, 0.1, t.vest, MAT.GEAR, BOX, 0.15, 0.1);     // hydration / assault pack
  w.box(hip, 0, 0.6, 0, 0.1, 0.12, 0.1, SKIN, MAT.SKIN, CYL);                       // neck
  w.box(hip, -0.215, 0.47, 0, 0.035, 0.05, 0.11, t.band, MAT.CLOTH);                // team tape
  // ---- head ----
  joint(head, hip, 0, 0.62, 0, 0, p.pitch * 0.6 + lean * 0.6, 0);
  w.box(head, 0, 0.11, -0.005, 0.16, 0.22, 0.19, SKIN, MAT.SKIN, SPH);
  w.box(head, 0, 0.105, -0.1, 0.028, 0.045, 0.03, SKIN, MAT.SKIN);                  // nose
  w.box(head, 0, 0.045, 0.0, 0.168, 0.09, 0.18, t.scarf, MAT.CLOTH, SPH);           // shemagh over jaw
  w.box(head, 0, -0.0, 0.0, 0.15, 0.06, 0.15, t.scarf, MAT.CLOTH, SPH); // neck wrap
  w.box(head, 0, 0.135, -0.093, 0.15, 0.035, 0.02, OPTIC, MAT.METAL);               // ballistic glasses
  for (const sx of SIDES) w.box(head, sx * 0.09, 0.11, 0.0, 0.04, 0.075, 0.07, t.vest, MAT.GEAR, SPH); // ear pro
  joint(helm, head, 0, 0.165, 0.005, 0, -HALF_PI, 0);
  w.box(helm, 0, 0, 0, 0.245, 0.27, 0.16, t.helmet, MAT.CAMO, DOME);                // helmet shell
  w.box(helm, 0, 0, -0.072, 0.25, 0.275, 0.022, t.helmet, MAT.CAMO, CYL);           // helmet rim
  w.box(helm, 0, 0, -0.045, 0.247, 0.272, 0.025, t.scarf, MAT.GEAR, CYL);           // helmet band
  w.box(head, 0, 0.2, -0.13, 0.045, 0.035, 0.025, GUN, MAT.METAL);                  // NVG mount
  // ---- arms & weapon (aim chain pivots at the shoulders and follows full pitch) ----
  joint(chest, hip, 0, 0.5, 0, 0, lean, 0);
  const reloadDip = p.reload ? 0.5 : 0;
  const sprintDown = run ? 0.7 : 0;
  mat4.compose(aimLocal, 0, 0, 0, sprintDown * 0.5, p.pitch - reloadDip - sprintDown, 0, 1, 1, 1);
  mulInto(aim, chest, aimLocal);
  let rh, lh; // hand targets in aim space
  if (p.weapon === 1) {
    joint(gunM, aim, 0.13, 0.1, -0.15, 0, 0, 0);
    w.box(gunM, 0, 0, 0, 0.115, 0.115, 1.0, TUBE, MAT.METAL, CYL);
    w.box(gunM, 0, 0, -0.52, 0.14, 0.14, 0.08, GUN, MAT.METAL, CYL);
    w.box(gunM, 0, 0, 0.5, 0.15, 0.15, 0.06, GUN, MAT.METAL, CYL, -0.2, -0.2);
    w.box(gunM, 0, -0.1, -0.05, 0.03, 0.1, 0.045, GUN, MAT.METAL);
    w.box(gunM, -0.08, 0.04, -0.12, 0.04, 0.06, 0.12, OPTIC, MAT.METAL);
    rh = [0.13, -0.02, -0.2]; lh = [0.11, -0.02, -0.45];
  } else {
    joint(gunM, aim, 0.1, -0.075, -0.24, 0, 0, 0);
    writeRifle(w, gunM, p.reload ? 0.5 : 0, 0);
    rh = [0.1, -0.15, -0.17]; lh = [0.088, -0.07, -0.5];
  }
  // hands & IK arms, solved in chest space
  for (let side = -1; side <= 1; side += 2) {
    const hnd = side > 0 ? rh : lh;
    mat4.transformPoint(aimLocal, hnd[0], hnd[1], hnd[2], vH);
    vS[0] = side * 0.205; vS[1] = -0.01; vS[2] = 0.01;
    vP[0] = side * 0.6; vP[1] = -1; vP[2] = 0.3;
    solveElbow(vS, vH, 0.3, 0.33, vP, vE);
    seg(w, chest, vS[0], vS[1], vS[2], vE[0], vE[1], vE[2], 0.066, 0.052, t.cloth, MAT.CAMO);
    seg(w, chest, vE[0], vE[1], vE[2], vH[0], vH[1], vH[2], 0.052, 0.04, t.cloth, MAT.CAMO);
    w.box(chest, vS[0], vS[1] + 0.01, vS[2], 0.13, 0.13, 0.14, t.cloth, MAT.CAMO, SPH); // shoulder
    joint(handM, aim, hnd[0], hnd[1], hnd[2], 0, 0, 0);
    w.box(handM, 0, 0, 0, 0.08, 0.095, 0.1, GLOVE, MAT.CLOTH, SPH);
  }
}

// World-space muzzle position of a remote soldier (approximate, for flashes / tracers)
// (fitted to where the AR-7's muzzle is drawn, aimed and fired from the ready: SHOULDER)
export function soldierMuzzle(p, out) {
  const cp = Math.cos(p.pitch), dx = -Math.sin(p.yaw) * cp, dy = Math.sin(p.pitch), dz = -Math.cos(p.yaw) * cp;
  const rx = Math.cos(p.yaw), rz = -Math.sin(p.yaw), ahead = p.prone ? 0.95 : 1.24;
  const sh = p.prone ? p.y + 0.35 : p.y + 1.4 - p.crouch * 0.42;
  out[0] = p.x + dx * ahead + rx * 0.13; out[1] = sh + dy * ahead; out[2] = p.z + dz * ahead + rz * 0.13;
  return out;
}

// -------- First-person viewmodel --------
const vmRoot = mat4.create(), vmGun = mat4.create();
export function writeViewModel(w, v) {
  FAR = false; LODK = 0;
  if (MESH.rifle !== undefined) return writeViewModelMesh(w, v);
  // v: {camPos, yaw, pitch, weapon, ads(0..1), bob, bobAmt, sway[2], recoil, reload(0..1 progress or -1), switchT(0..1), sprint(0..1), team}
  const t = TEAM[v.team] || TEAM[0];
  mat4.compose(vmRoot, v.camPos[0], v.camPos[1], v.camPos[2], v.yaw, v.pitch, 0, 1, 1, 1);
  const ads = v.ads, hip = 1 - ads;
  const bx = Math.sin(v.bob) * 0.012 * v.bobAmt * (1 - ads * 0.8), by = -Math.abs(Math.cos(v.bob)) * 0.011 * v.bobAmt * (1 - ads * 0.8);
  let ox = 0.13 * hip + bx + v.sway[0] * 0.6, oy = -0.14 * hip - 0.083 * ads + by + v.sway[1] * 0.6, oz = -0.48 * hip - 0.27 * ads + v.recoil * 0.06;
  let yaw = v.sway[0] * 1.5 + v.sprint * 0.55, pitch = v.recoil * 0.25 - v.sprint * 0.35 + v.sway[1] * 1.2, roll = v.sprint * 0.35;
  if (v.weapon === 1) { oy = -0.17 * hip - 0.09 * ads + by; ox = 0.2 * hip + 0.03 * ads + bx; }
  let magDrop = 0, pose = null;
  if (v.reload >= 0 && v.weapon === 0) {   // the rifle: the full reload (reloadPose)
    pose = reloadPose(v.reload);
    const g = pose.gun;
    ox += g[0]; oy += g[1]; oz += g[2]; yaw += g[3]; pitch += g[4]; roll += g[5];
  } else if (v.reload >= 0) {
    const r = v.reload, e = Math.sin(Math.min(1, r) * Math.PI);
    roll += e * 0.6; pitch -= e * 0.25; oy -= e * 0.05;
    magDrop = rifleMagazineDrop(r);
  }
  oy -= v.switchT * 0.3; pitch -= v.switchT * 0.8;
  oy -= v.sprint * 0.04;
  joint(vmGun, vmRoot, ox, oy, oz, yaw, pitch, roll);
  const G = vmGun;
  if (v.weapon === 1) {
    w.box(G, 0, 0, -0.05, 0.11, 0.11, 0.85, TUBE, MAT.METAL, CYL);
    w.box(G, 0, 0, -0.49, 0.13, 0.13, 0.05, GUN, MAT.METAL, CYL);
    w.box(G, 0, 0, 0.4, 0.14, 0.14, 0.06, GUN, MAT.METAL, CYL, -0.25, -0.25);
    w.box(G, 0, -0.1, 0.05, 0.035, 0.11, 0.05, GUN, MAT.METAL);
    w.box(G, -0.075, 0.045, -0.05, 0.03, 0.06, 0.1, OPTIC, MAT.METAL);
    w.box(G, 0, 0.065, -0.2, 0.012, 0.02, 0.012, GUN, MAT.METAL);                     // iron sight post
    w.box(G, 0, -0.08, -0.25, 0.024, 0.08, 0.035, GUN, MAT.METAL);                     // fore grip
    if (v.hasRocket) {
      w.box(G, 0, 0, -0.54, 0.07, 0.07, 0.08, [0.25, 0.28, 0.2], MAT.METAL, CYL);
      w.box(G, 0, 0, -0.62, 0.07, 0.07, 0.1, [0.25, 0.28, 0.2], MAT.METAL, CAP, 0.85, 0.85);
    }
    vmArm(w, G, t, [0, -0.15, 0.06], [0.09, -0.24, 0.38], 1);
    vmArm(w, G, t, [0, -0.13, -0.25], [-0.14, -0.26, 0.08], -1);
  } else {
    writeRifle(w, G, magDrop, 1);
    w.box(G, 0, 0.083, -0.03, 0.0045, 0.0045, 0.002, [5, 0.25, 0.1], MAT.EMISSIVE, SPH); // holo reticle dot
    const lh = magDrop;
    vmArm(w, G, t, [0, -0.085, 0.085], [0.08, -0.2, 0.42], 1);
    vmArm(w, G, t, [-0.004, -0.02 - lh * 0.13, -0.3 + lh * 0.22], [-0.15, -0.22, 0.02 + lh * 0.1], -1);
  }
  return vmGun;
}
// glove + fingers wrapped round a grip at `hand`, forearm & sleeve back toward `elbow`
function vmArm(w, G, t, hand, elbow, side) {
  const [hx, hy, hz] = hand, [ex, ey, ez] = elbow;
  w.box(G, hx - side * 0.012, hy - 0.005, hz + 0.01, 0.06, 0.075, 0.085, GLOVE, MAT.CLOTH, SPH);            // palm
  for (let f = 0; f < 4; f++) {
    const fy = hy + 0.022 - f * 0.019;
    seg(w, G, hx + side * 0.03, fy, hz - 0.005, hx + side * 0.01, fy - 0.004, hz - 0.04, 0.01, 0.009, GLOVE, MAT.CLOTH);
  }
  seg(w, G, hx - side * 0.03, hy + 0.025, hz + 0.01, hx - side * 0.012, hy + 0.035, hz - 0.03, 0.011, 0.01, GLOVE, MAT.CLOTH); // thumb
  const wx = hx + (ex - hx) * 0.18, wy = hy + (ey - hy) * 0.18, wz = hz + (ez - hz) * 0.18;
  seg(w, G, hx, hy, hz + 0.02, wx, wy, wz, 0.03, 0.034, GLOVE, MAT.CLOTH, CYL);                             // wrist
  seg(w, G, wx, wy, wz, ex, ey, ez, 0.038, 0.05, t.cloth, MAT.CAMO);                                          // sleeve
  const cx = wx + (ex - wx) * 0.08, cy = wy + (ey - wy) * 0.08, cz = wz + (ez - wz) * 0.08;
  seg(w, G, wx, wy, wz, cx, cy, cz, 0.041, 0.043, t.cloth, MAT.CAMO, CYL);                                    // cuff
  if (side < 0) seg(w, G, wx + 0.002, wy, wz, wx + (ex - wx) * 0.05, wy + (ey - wy) * 0.05, wz + (ez - wz) * 0.05, 0.036, 0.036, GUN, MAT.RUBBER, CYL); // watch
}

// muzzle point in viewmodel space -> world
export function vmMuzzle(gunMat, weapon, out, prim = 0, att = 0) {
  const z = weapon === 1 ? -0.52 : weapon === 3 ? WEAPONS[3].muzzle * PISTOL_SCALE : primaryWith(prim, att).muzzle,   // (past a suppressor)
        y = weapon === 1 || weapon === 3 ? 0 : 0.012;
  return mat4.transformPoint(gunMat, 0, y, z, out);
}

// ---------------- Vehicles ----------------
const vRoot = mat4.create(), vTur = mat4.create(), vGun = mat4.create(), vPart = mat4.create(), vMg = mat4.create(), vSub = mat4.create();
const vBody = mat4.create(), vSusp = mat4.create();
const TRACKC = [0.1, 0.095, 0.085], TIMBER = [0.3, 0.24, 0.16];
const DARK = [0.07, 0.07, 0.065], TRACK = [0.1, 0.095, 0.085], RUBBER = [0.07, 0.07, 0.065], STEEL = [0.2, 0.2, 0.19], GLASSC = [0.1, 0.12, 0.14];
const CAN = [0.18, 0.2, 0.14], ROPE = [0.3, 0.26, 0.18], CANVAS = [0.28, 0.26, 0.19];
const LAMP = [3.5, 3.2, 2.6], TAIL = [3, 0.3, 0.2];
const LENS = [0.42, 0.42, 0.38], BAGC = [0.46, 0.41, 0.3];   // (BAGC: an emplacement's sandbags)

// v: {x,y,z,yaw,pitch,roll,turret,gun,team,type,alive,wheel,rotor,recoil,mgYaw,mgPitch,lights,steer}
// pennants: the side's flag at an aerial's tip (main.js hangs a cloth there: takePennants), for the vehicles drawn
// up close; the crew's side, else the side it was built for
// (pooled: the objects and the list handed out are reused, so the caller reads them before the next frame's vehicles)
const pennants = [], pennantPool = [], pennantOut = [], pennantAt = [0, 0, 0];
function pennant(M, x, y, z, v) {
  if (LODK > 0 || pennants.length >= 16) return;
  mat4.transformPoint(M, x, y, z, pennantAt);
  const p = pennantPool[pennants.length] || (pennantPool[pennants.length] = { x: 0, y: 0, z: 0, team: 0, vx: 0, vz: 0, id: 0 });
  p.x = pennantAt[0]; p.y = pennantAt[1]; p.z = pennantAt[2]; p.team = v.team === 0 || v.team === 1 ? v.team : v.make ?? 0; p.vx = v.vx || 0; p.vz = v.vz || 0; p.id = v.id ?? 0;
  pennants.push(p);
}
export function takePennants() { pennantOut.length = 0; for (const p of pennants) pennantOut.push(p); pennants.length = 0; return pennantOut; }
// a medevac helicopter (main.js drawMedevac): the HC-40 transport with a red cross on a white square each side, aft of
// the windows
const MEDIC_WHITE = [0.86, 0.86, 0.83], MEDIC_RED = [0.72, 0.06, 0.05];
export function writeMedevac(w, v) {
  writeVehicle(w, v);
  if (FAR) return;
  for (const sx of SIDES) {
    joint(vSub, vRoot, sx * 1.441, 2.1, 3.6, 0, 0, sx * 0.03);   // (leaning in as the side does)
    w.box(vSub, 0, 0, 0, 0.012, 0.96, 0.96, MEDIC_WHITE, MAT.CLOTH);
    w.box(vSub, sx * 0.01, 0, 0, 0.012, 0.75, 0.24, MEDIC_RED, MAT.CLOTH);
    w.box(vSub, sx * 0.01, 0, 0, 0.012, 0.24, 0.75, MEDIC_RED, MAT.CLOTH);
  }
}
export function writeVehicle(w, v) {
  LODK = v.lod ?? (v.far ? 2 : 0); FAR = LODK >= 2;
  const dead = !v.alive;
  const make = v.make ?? v.team;   // the side it was built for: a captured vehicle keeps its looks (v.team is its crew's)
  const paint = dead ? DARK : TEAM_PAINT[make] || TEAM_PAINT[0];
  const A = dead ? MAT.WRECK : MAT.ARMOR;
  const band = TEAM[make]?.band || TEAM[0].band;
  // suspension (client-side, visual): the tank rides it as a whole (stiff, small); the jeep's body sits on its springs
  // while the wheels stay on the ground
  const S = v.susp, tank = v.type === 0 || v.type === 5 || v.type === 6;   // (tracked: the APC and the AA gun ride as the tank does)
  mat4.compose(vRoot, v.x, v.y + (tank && S ? S.h : 0) + (v.bob || 0), v.z, v.yaw, v.pitch + (tank && S ? S.p : 0), v.roll + (tank && S ? S.r : 0), 1, 1, 1);
  if (v.type === 1 && S && !v.far) {
    mat4.compose(vSusp, 0, 0.6 + S.h, 0, 0, S.p, S.r, 1, 1, 1);   // pivot about the axle line
    mulInto(vBody, vRoot, vSusp);
    mat4.compose(vSusp, 0, -0.6, 0, 0, 0, 0, 1, 1, 1);
    mulInto(vBody, vBody, vSusp);
  } else vBody.set(vRoot);
  if (v.type === 12) {   // a strike round's bomber (VT.BOMBER), its props by the clock while it flies
    const K = STRIKES[make === 1 ? 1 : 0];
    if (MESH[kn(K.sheet, '_body')] !== undefined && !globalThis.BF?.oldBomber) { writeSheetBomber(w, v, K, paint, A, dead); return; }   // (in its side's vehicles' paint; BF.oldBomber = true: the scenery raids', to compare)
    if (MESH.bb_body === undefined) { w.box(vRoot, 0, 0.3, 0, 3, 2.6, 22, paint, A); w.box(vRoot, 0, 0.3, 1, 31, 0.6, 4, paint, A); return; }   // (boxes till its meshes are in)
    writeBomber(w, v, make, LODK, dead ? DARK : AIRWAR.colors[make] || AIRWAR.colors[0], dead ? 0 : performance.now() * 0.03 + v.id, !!v.lights && !dead);
    return;
  }
  if (v.type === 10 || v.type === 11) { if (trainSheet()) { v.lit = v.lights ? TRAIN_LIT : null; writeTrainCar(w, v); } return; }   // (the model lab's: the game's own go through drawTrainCar in main.js)
  if (v.type === 4) { writeBoat(w, v, paint, A, band, dead); return; }
  if (v.type >= 5) { writeNewVehicle(w, v, paint, A, band, dead); return; }   // (APC, AA, transport, emplacements)
  if (MESH.tank_hull !== undefined) {
    if (v.type === 0) writeTankMesh(w, v, paint, A, band, dead);
    else if (v.type === 1) writeJeepMesh(w, v, paint, A, band, dead);
    else writeHeliMesh(w, v, paint, A, band, dead);
    return;
  }
  if (v.type === 0) writeTank(w, v, paint, A, band, dead);
  else if (v.type === 1) writeJeep(w, v, paint, A, band, dead);
  else writeHeli(w, v, paint, A, band, dead);
}

// wheel with axle along local X
function wheel(w, parent, x, y, z, steer, spin, dia, width, tyre, tyreMat, hub, hubMat) {
  joint(vSub, parent, x, y, z, HALF_PI + steer, 0, spin);
  w.box(vSub, 0, 0, 0, dia, dia, width, tyre, tyreMat, CYL);
  w.box(vSub, 0, 0, 0, dia * 0.55, dia * 0.55, width * 1.06, hub, hubMat, CYL);
  w.box(vSub, 0, 0, 0, dia * 0.18, dia * 0.6, width * 1.08, hub, hubMat);       // spokes show rotation
}

function writeTank(w, v, paint, A, band, dead) {
  const R = vRoot;
  const trk = dead ? DARK : TRACK, trkM = dead ? A : MAT.RUBBER, steelM = dead ? A : MAT.METAL;
  // hull
  w.box(R, 0, 0.8, 0.1, 2.3, 0.75, 6.1, paint, A);                                  // hull tub between tracks
  w.box(R, 0, 1.3, 0.45, 2.4, 0.3, 5.3, paint, A);                                  // engine deck
  joint(vPart, R, 0, 1.06, -3.02, 0, 0.62, 0);
  w.box(vPart, 0, 0, 0, 2.35, 0.55, 1.15, paint, A);                                // upper glacis
  joint(vPart, R, 0, 0.55, -3.05, 0, -0.75, 0);
  w.box(vPart, 0, 0, 0, 2.3, 0.5, 0.75, paint, A);                                  // lower nose
  w.box(R, 0, 1.15, 3.1, 2.6, 0.5, 0.25, paint, A);                                 // rear plate
  w.box(R, 0, 1.47, 1.9, 1.8, 0.04, 1.9, DARK, MAT.METAL);                          // engine grille
  for (let i = 0; i < 6; i++) w.box(R, 0, 1.49, 1.1 + i * 0.32, 1.7, 0.02, 0.05, STEEL, steelM);
  joint(vPart, R, -0.5, 1.48, -1.9, 0, -HALF_PI, 0);
  w.box(vPart, 0, 0, 0, 0.7, 0.7, 0.08, paint, A, CYL);                             // driver hatch
  w.box(R, -0.5, 1.53, -2.3, 0.35, 0.12, 0.08, GLASSC, dead ? A : MAT.GLASS);       // driver periscope
  for (const sx of SIDES) {
    // running gear: sprocket, idler, 7 road wheels, return rollers, track runs
    w.box(R, sx * 1.45, 1.15, 0.05, 0.74, 0.05, 6.55, paint, A);                    // fender
    for (let k = 0; k < 7; k++) wheel(w, R, sx * 1.45, 0.38, -2.45 + k * 0.82, 0, v.wheel, 0.66, 0.5, dead ? DARK : C_TANKWHEEL, steelM, dead ? DARK : RUBBER, trkM);
    wheel(w, R, sx * 1.45, 0.66, -3.0, 0, v.wheel, 0.6, 0.52, dead ? DARK : STEEL, steelM, DARK, steelM);
    wheel(w, R, sx * 1.45, 0.7, 3.0, 0, v.wheel, 0.68, 0.52, dead ? DARK : STEEL, steelM, DARK, steelM);
    joint(vSub, R, sx * 1.45, 0.62, -3.05, HALF_PI, 0, 0);
    w.box(vSub, 0, 0, 0, 0.82, 0.82, 0.62, trk, trkM, CYL);                         // front wrap
    joint(vSub, R, sx * 1.45, 0.66, 3.03, HALF_PI, 0, 0);
    w.box(vSub, 0, 0, 0, 0.86, 0.86, 0.62, trk, trkM, CYL);                         // rear wrap
    w.box(R, sx * 1.45, 1.02, 0, 0.62, 0.07, 6.0, trk, trkM);                       // top run
    w.box(R, sx * 1.45, 0.04, 0, 0.62, 0.08, 5.6, trk, trkM);                       // ground run
    joint(vSub, R, sx * 1.45, 0.17, -2.95, 0, -0.62, 0);
    w.box(vSub, 0, 0, 0, 0.62, 0.07, 0.62, trk, trkM);
    joint(vSub, R, sx * 1.45, 0.19, 2.95, 0, 0.62, 0);
    w.box(vSub, 0, 0, 0, 0.62, 0.07, 0.62, trk, trkM);
    // moving track shoes
    const ph = ((v.wheel * 0.33) % 0.5 + 0.5) % 0.5;
    for (let k = 0; k < 12; k++) {
      const z = -2.95 + k * 0.5 + ph;
      if (z > 2.95) continue;
      w.box(R, sx * 1.45, 1.065, z, 0.66, 0.035, 0.12, RUBBER, trkM);
      w.box(R, sx * 1.45, -0.005, -z, 0.66, 0.035, 0.12, RUBBER, trkM);
    }
    // side skirts in sections, lower edge ragged from combat
    for (let k = 0; k < 6; k++) w.box(R, sx * 1.8, 0.8 - (k % 3 === 1 ? 0.04 : 0), -2.35 + k * 0.94, 0.07, 0.62, 0.9, paint, A);
    // smoke grenade launchers on the turret come later; tool box & tow cable on hull
    w.box(R, sx * 1.15, 1.5, 2.55, 0.4, 0.22, 0.75, paint, A);
    seg(w, R, sx * 1.2, 1.44, -1.2, sx * 1.2, 1.44, 1.8, 0.035, 0.035, ROPE, MAT.METAL, CYL);
  }
  // exhausts and jerrycans
  w.box(R, -0.75, 1.15, 3.24, 0.5, 0.22, 0.06, DARK, MAT.METAL);
  w.box(R, 0.75, 1.15, 3.24, 0.5, 0.22, 0.06, DARK, MAT.METAL);
  for (let i = 0; i < 2; i++) w.box(R, -0.95 + i * 0.32, 1.45, 3.05, 0.26, 0.42, 0.16, CAN, MAT.METAL);
  if (!dead && v.lights) {
    for (const sx of SIDES) { joint(vSub, R, sx * 1.2, 1.32, -3.25, 0, 0, 0); w.box(vSub, 0, 0, 0, 0.18, 0.18, 0.08, LAMP, MAT.EMISSIVE, CYL); }
  }
  // ---- turret (pops off when destroyed) ----
  const ty = dead ? 1.68 : 1.48, tr = dead ? 0.13 : 0;
  joint(vTur, R, 0, ty, -0.1, v.turret - v.yaw + (dead ? 0.6 : 0), tr * 0.3, tr);
  w.box(vTur, 0, 0.38, 0.35, 2.55, 0.72, 2.5, paint, A, BOX, 0.08, 0.1);            // turret body
  joint(vPart, vTur, 0, 0.38, -1.25, Math.PI, 0, 0);
  w.box(vPart, 0, 0, 0, 2.55, 0.72, 0.9, paint, A, BOX, 0.42, 0.15);                // wedge front armour
  w.box(vTur, 0, 0.4, 2.0, 2.2, 0.62, 0.9, paint, A, BOX, 0.1, 0.12);               // bustle
  // bustle basket with kit
  w.box(vTur, 0, 0.82, 2.25, 2.0, 0.04, 0.7, DARK, MAT.METAL);
  w.box(vTur, 0.45, 0.95, 2.2, 0.7, 0.26, 0.55, CANVAS, MAT.CLOTH);
  w.box(vTur, -0.5, 0.93, 2.25, 0.6, 0.22, 0.5, CAN, MAT.METAL);
  joint(vPart, vTur, -0.1, 0.93, 1.85, HALF_PI, 0, 0);
  w.box(vPart, 0, 0, 0, 0.26, 0.26, 1.6, CANVAS, MAT.CLOTH, CYL);                    // rolled camo net
  // spare track links on turret sides
  for (const sx of SIDES) for (let i = 0; i < 3; i++) w.box(vTur, sx * 1.29, 0.35, 0.0 + i * 0.32, 0.05, 0.42, 0.24, TRACK, trkM);
  // smoke dischargers
  for (const sx of SIDES) for (let i = 0; i < 3; i++) {
    joint(vPart, vTur, sx * (1.05 - i * 0.12), 0.78, -0.55 - i * 0.05, sx * 0.4, -0.5, 0);
    w.box(vPart, 0, 0, -0.12, 0.09, 0.09, 0.3, STEEL, steelM, CYL);
  }
  // commander's sight, hatch and roof
  joint(vPart, vTur, 0.62, 0.92, 0.7, 0, -HALF_PI, 0);
  w.box(vPart, 0, 0, 0, 0.62, 0.62, 0.16, paint, A, CYL);                           // cupola ring
  w.box(vTur, -0.55, 0.9, -0.15, 0.32, 0.36, 0.38, paint, A);                        // gunner sight box
  w.box(vTur, -0.55, 0.95, -0.35, 0.26, 0.2, 0.02, GLASSC, dead ? A : MAT.GLASS);
  w.box(vTur, 1.0, 1.25, 1.4, 0.03, 1.4, 0.03, DARK, MAT.METAL, CYL);               // antenna
  w.box(vTur, -1.0, 1.05, 1.6, 0.03, 1.0, 0.03, DARK, MAT.METAL, CYL);
  w.box(vTur, 1.29, 0.62, 1.2, 0.02, 0.1, 0.4, band, MAT.CLOTH);                     // team mark
  w.box(vTur, -1.29, 0.62, 1.2, 0.02, 0.1, 0.4, band, MAT.CLOTH);
  // ---- main gun ----
  joint(vGun, vTur, 0, 0.4, -1.6, 0, dead ? -0.12 : v.gun, 0);
  const rc = v.recoil * 0.45;
  w.box(vGun, 0, 0, 0.05, 0.9, 0.58, 0.5, paint, A, BOX, 0, 0);                      // mantlet
  w.box(vGun, 0, 0, -2.45 + rc, 0.17, 0.17, 4.6, dead ? DARK : C_OLIVE, A, CYL, -0.45, -0.45); // tapered barrel
  w.box(vGun, 0, 0, -1.85 + rc, 0.3, 0.3, 0.9, paint, A, CYL);                       // fume extractor
  w.box(vGun, 0, 0, -3.3 + rc, 0.24, 0.24, 1.0, paint, A, CYL);                      // thermal sleeve
  w.box(vGun, 0, 0, -4.68 + rc, 0.22, 0.22, 0.2, DARK, MAT.METAL, CYL);              // muzzle
  w.box(vGun, 0, 0.17, -4.62 + rc, 0.06, 0.08, 0.08, DARK, MAT.METAL);               // muzzle reference
  // roof MG (gunner aim, world yaw relative to turret)
  joint(vMg, vTur, 0.62, 1.12, 0.7, (v.mgYaw ?? v.turret) - v.turret, v.mgPitch || 0, 0);
  w.box(vMg, 0, 0, -0.45, 0.04, 0.04, 0.8, GUN, MAT.METAL, CYL);
  w.box(vMg, 0, 0, -0.3, 0.07, 0.07, 0.35, GUN, MAT.METAL, CYL);
  w.box(vMg, 0, -0.04, 0.08, 0.1, 0.13, 0.3, GUN, MAT.METAL);
  w.box(vMg, 0.08, -0.06, 0.0, 0.08, 0.1, 0.14, CAN, MAT.METAL);                     // ammo can
  w.box(vMg, 0, 0.02, 0.12, 0.6, 0.38, 0.03, paint, A, BOX, 0, 0);                    // gun shield
}

function writeJeep(w, v, paint, A, band, dead) {
  const R = vRoot;
  const tyre = dead ? DARK : RUBBER, tyreM = dead ? A : MAT.RUBBER, metal = dead ? A : MAT.METAL;
  w.box(R, 0, 0.62, 0, 1.5, 0.22, 4.0, DARK, metal);                                 // ladder frame
  w.box(R, 0, 0.93, 0.25, 1.95, 0.42, 3.5, paint, A);                                // body tub
  joint(vPart, R, 0, 1.12, -1.45, Math.PI, 0, 0);
  w.box(vPart, 0, 0, 0, 1.9, 0.4, 1.4, paint, A, BOX, 0.05, 0.28);                   // sloped hood
  w.box(R, 0, 0.95, -2.12, 1.75, 0.5, 0.14, DARK, MAT.METAL);                        // grille
  for (let i = 0; i < 6; i++) w.box(R, -0.55 + i * 0.22, 0.98, -2.2, 0.06, 0.36, 0.03, STEEL, metal);
  for (const sx of SIDES) {
    w.box(R, sx * 1.0, 0.98, -1.38, 0.32, 0.12, 1.1, paint, A);                      // front fender
    w.box(R, sx * 1.0, 1.03, 1.35, 0.32, 0.12, 1.1, paint, A);                       // rear fender
    w.box(R, sx * 0.99, 1.2, -0.3, 0.06, 0.5, 1.2, paint, A);                        // door
    w.box(R, sx * 1.0, 1.3, -0.3, 0.02, 0.08, 0.5, band, MAT.CLOTH);                 // team mark
    seg(w, R, sx * 0.62, 1.05, -2.35, sx * 0.62, 1.45, -2.3, 0.04, 0.04, DARK, metal, CYL); // bull bar uprights
  }
  seg(w, R, -0.7, 1.4, -2.32, 0.7, 1.4, -2.32, 0.04, 0.04, DARK, metal, CYL);        // bull bar
  joint(vPart, R, 0, 1.6, -0.75, 0, 0.32, 0);
  w.box(vPart, 0, 0, 0, 1.75, 0.55, 0.05, dead ? DARK : GLASSC, dead ? A : MAT.GLASS); // windscreen
  w.box(vPart, 0, 0.28, 0, 1.8, 0.05, 0.08, DARK, metal);
  w.box(vPart, -0.88, 0, 0, 0.06, 0.6, 0.08, DARK, metal);
  w.box(vPart, 0.88, 0, 0, 0.06, 0.6, 0.08, DARK, metal);
  // roll cage
  for (const sx of [-0.88, 0.88]) {
    seg(w, R, sx, 1.15, -0.1, sx, 2.1, 0.0, 0.04, 0.04, DARK, metal, CYL);
    seg(w, R, sx, 2.1, 0.0, sx, 1.4, 1.95, 0.04, 0.04, DARK, metal, CYL);
  }
  seg(w, R, -0.88, 2.1, 0.0, 0.88, 2.1, 0.0, 0.04, 0.04, DARK, metal, CYL);
  // seats, wheel, kit
  for (const sx of [-0.45, 0.45]) {
    w.box(R, sx, 1.08, 0.2, 0.52, 0.12, 0.5, CANVAS, MAT.CLOTH);
    joint(vPart, R, sx, 1.38, 0.47, 0, -0.18, 0);
    w.box(vPart, 0, 0, 0, 0.5, 0.55, 0.1, CANVAS, MAT.CLOTH);
  }
  joint(vPart, R, -0.45, 1.42, -0.45, 0, -0.9, 0);
  w.box(vPart, 0, 0, 0, 0.38, 0.38, 0.04, DARK, metal, CYL);                         // steering wheel
  joint(vPart, R, 0, 1.33, 2.05, 0, 0, 0);
  w.box(vPart, 0, 0, 0, 0.78, 0.78, 0.26, tyre, tyreM, CYL);                         // spare tyre
  w.box(R, 0.6, 1.35, 1.75, 0.25, 0.42, 0.16, CAN, MAT.METAL);                        // jerrycan
  w.box(R, 0.25, 1.3, 1.6, 0.35, 0.3, 0.55, CANVAS, MAT.CLOTH);                       // duffel
  w.box(R, -0.85, 1.9, 1.6, 0.02, 1.6, 0.02, DARK, metal, CYL);                       // whip antenna
  if (!dead && v.lights) for (const sx of [-0.62, 0.62]) { joint(vSub, R, sx, 1.15, -2.22, 0, 0, 0); w.box(vSub, 0, 0, 0, 0.2, 0.2, 0.05, LAMP, MAT.EMISSIVE, CYL); }
  if (!dead) { w.box(R, -0.75, 1.0, 2.02, 0.15, 0.1, 0.03, TAIL, MAT.EMISSIVE); w.box(R, 0.75, 1.0, 2.02, 0.15, 0.1, 0.03, TAIL, MAT.EMISSIVE); }
  for (const [sx, sz] of [[-1, -1.38], [1, -1.38], [-1, 1.35], [1, 1.35]]) {
    wheel(w, R, sx * 0.98, 0.43, sz, sz < 0 ? (v.steer || 0) : 0, v.wheel, 0.86, 0.34, tyre, tyreM, dead ? DARK : C_HUB, metal);
  }
  // pintle MG
  seg(w, R, 0, 1.15, 0.95, 0, 2.05, 0.95, 0.05, 0.05, DARK, metal, CYL);
  joint(vMg, R, 0, 2.08, 0.95, (v.mgYaw ?? v.yaw) - v.yaw, v.mgPitch || 0, 0);
  w.box(vMg, 0, 0, -0.55, 0.045, 0.045, 0.85, GUN, MAT.METAL, CYL);
  w.box(vMg, 0, 0, -0.98, 0.07, 0.07, 0.08, GUN, MAT.METAL, CYL);
  w.box(vMg, 0, -0.03, 0.05, 0.12, 0.15, 0.4, GUN, MAT.METAL);
  w.box(vMg, 0.1, -0.08, -0.02, 0.1, 0.13, 0.17, CAN, MAT.METAL);
  w.box(vMg, 0, 0.02, -0.18, 0.55, 0.32, 0.03, paint, A);
}

function writeHeli(w, v, paint, A, band, dead) {
  const R = vRoot;
  const metal = dead ? A : MAT.METAL;
  w.box(R, 0, 1.6, -0.3, 1.8, 1.65, 4.4, paint, A, SPH);                             // cabin
  w.box(R, 0, 1.15, -0.3, 1.7, 0.6, 3.6, paint, A);                                  // belly
  joint(vPart, R, 0, 1.45, -2.4, Math.PI, 0, 0);
  w.box(vPart, 0, 0, -0.3, 1.5, 1.25, 1.9, paint, A, CAP, 0.5, 0.35);                // tapered nose
  joint(vPart, R, 0, 2.05, -2.2, 0, -0.42, 0);
  w.box(vPart, 0, 0, 0, 1.4, 0.95, 2.0, dead ? DARK : GLASSC, dead ? A : MAT.GLASS, SPH); // canopy
  w.box(R, 0, 2.5, 0.35, 1.3, 0.6, 2.6, paint, A, CAP);                              // engine nacelle
  for (const sx of SIDES) {
    joint(vPart, R, sx * 0.55, 2.55, 1.55, 0, 0, 0);
    w.box(vPart, 0, 0, 0, 0.35, 0.35, 0.25, DARK, metal, CYL);                        // exhaust
  }
  w.box(R, 0, 2.1, 4.0, 0.7, 0.7, 4.8, paint, A, CYL, 0.55, 0.45);                   // tapered tail boom
  joint(vPart, R, 0, 2.95, 6.15, 0, 0.3, 0);
  w.box(vPart, 0, 0, 0, 0.12, 1.6, 1.0, paint, A, BOX, 0, 0.4);                       // fin
  w.box(R, 0, 2.15, 5.7, 2.1, 0.07, 0.55, paint, A, BOX, 0.35, 0);                    // stabiliser
  for (const sx of SIDES) {
    seg(w, R, sx * 1.05, 0.08, -2.2, sx * 1.05, 0.08, 1.4, 0.06, 0.06, DARK, metal, CYL); // skids
    seg(w, R, sx * 1.05, 0.08, -2.2, sx * 1.05, 0.3, -2.5, 0.06, 0.06, DARK, metal, CYL);
    seg(w, R, sx * 1.05, 0.08, -1.3, sx * 0.8, 1.0, -1.3, 0.05, 0.05, DARK, metal, CYL);
    seg(w, R, sx * 1.05, 0.08, 0.6, sx * 0.8, 1.0, 0.6, 0.05, 0.05, DARK, metal, CYL);
    w.box(R, sx * 1.25, 1.3, -0.5, 1.2, 0.09, 0.75, paint, A, BOX, 0, 0);             // stub wing
    joint(vPart, R, sx * 1.55, 1.08, -0.5, 0, 0, 0);
    w.box(vPart, 0, 0, 0, 0.4, 0.4, 1.3, DARK, metal, CYL);                           // rocket pod
    w.box(vPart, 0, 0, -0.66, 0.36, 0.36, 0.03, [0.02, 0.02, 0.02], metal, CYL);
    w.box(R, sx * 0.88, 1.9, -0.6, 0.03, 0.12, 1.0, band, MAT.CLOTH);                 // team mark
    w.box(R, sx * 0.9, 1.75, 0.3, 0.03, 0.9, 1.1, DARK, metal);                       // door frame
  }
  if (!dead) { w.box(R, 0, 0.75, -1.0, 0.12, 0.08, 0.12, [3, 0.2, 0.1], MAT.EMISSIVE, SPH); }
  // chin gun turret
  joint(vMg, R, 0, 0.8, -3.2, (v.mgYaw ?? v.yaw) - v.yaw, (v.mgPitch ?? -0.2) - v.pitch, 0);
  w.box(vMg, 0, 0, 0, 0.45, 0.42, 0.45, DARK, metal, SPH);
  w.box(vMg, 0, 0, -0.6, 0.06, 0.06, 0.9, GUN, MAT.METAL, CYL);
  w.box(vMg, 0, 0, -1.05, 0.09, 0.09, 0.08, GUN, MAT.METAL, CYL);
  // main rotor
  joint(vPart, R, 0, 3.0, 0.2, 0, -HALF_PI, 0);
  w.box(vPart, 0, 0, 0, 0.22, 0.22, 0.55, DARK, metal, CYL);                          // mast
  joint(vPart, R, 0, 3.25, 0.2, 0, 0, 0);
  w.box(vPart, 0, 0, 0, 0.5, 0.2, 0.5, DARK, metal, SPH);                             // hub
  const blades = dead ? 2 : 4;
  for (let b = 0; b < blades; b++) {
    joint(vMg, vPart, 0, 0.05, 0, v.rotor + (b / blades) * Math.PI * 2, dead ? -0.3 : 0.03, 0);
    w.box(vMg, 0, 0, -3.0, 0.36, 0.045, 5.6, DARK, metal, BOX, 0.2, 0.3);
  }
  // tail rotor
  joint(vPart, R, 0.3, 2.95, 6.3, 0, 0, 0);
  for (let b = 0; b < 2; b++) {
    joint(vMg, vPart, 0, 0, 0, 0, v.rotor * 1.7 + b * HALF_PI, 0);
    w.box(vMg, 0, 0, 0, 0.04, 1.4, 0.18, DARK, metal);
  }
}

// =====================================================================================
// Mesh-based models (Blender-authored parts from public/models, see tools/blender/build_models.py).
// Parts are authored in the joint space they attach to, so they're instanced at scale 1.
// =====================================================================================
const ID = mat4.create();
const wS = [0, 0, 0], wH = [0, 0, 0], wE = [0, 0, 0], wP = [0, 0, 0], wO = [0, 0, 0];
const gripM = mat4.create(), foreM = mat4.create(), vmWR = [0, 0, 0], vmWL = [0, 0, 0];

// unit limb mesh (length along Z, proximal end toward p0) stretched between two points
function mlimb(w, parent, x0, y0, z0, x1, y1, z1, R, extend, col, mat, shape) {
  const dx = x1 - x0, dy = y1 - y0, dz = z1 - z0, L = Math.hypot(dx, dy, dz) || 1e-4;
  joint(segM, parent, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, Math.atan2(-dx, -dz), Math.asin(Math.max(-1, Math.min(1, dy / L))), 0);
  w.box(segM, 0, 0, 0, R * 2, R * 2, L + extend, col, mat, shape);
}
// point in a matrix's space -> world
function pt(m, x, y, z, out) { return mat4.transformPoint(m, x, y, z, out); }

// arm from a shoulder (in chest space) to a wrist point (world), elbow by IK with a chest-space pole
function meshArm(w, side, wristW, t) {
  pt(chest, side * 0.205, -0.01, 0.01, wS);
  pt(chest, side * 0.6, -1, 0.3, wP); wP[0] -= chest[12]; wP[1] -= chest[13]; wP[2] -= chest[14];
  solveElbow(wS, wristW, 0.3, 0.3, wP, wE);
  mlimb(w, ID, wS[0], wS[1], wS[2], wE[0], wE[1], wE[2], 0.062, 0.07, t.cloth, MAT.CAMO, lm('uarm'));
  mlimb(w, ID, wE[0], wE[1], wE[2], wristW[0], wristW[1], wristW[2], 0.05, 0.05, t.cloth, MAT.CAMO, lm('farm'));
  w.box(chest, side * 0.205, 0.0, 0.01, 0.13, 0.13, 0.14, t.cloth, MAT.CAMO, SPH); // deltoid
}

// combat knife in hand space: handle along the grip axis (local Y), blade out past the thumb (+Y)
const knifeM = mat4.create();
const BLADE = [0.42, 0.42, 0.4], HANDLE = [0.07, 0.07, 0.065];
function knife(w, hand) {
  joint(knifeM, hand, 0, 0, 0, 0, -HALF_PI, 0);          // local Z -> hand +Y
  if (MESH.knife_blade === undefined || FAR) {
    w.box(knifeM, 0, 0, -0.005, 0.026, 0.032, 0.12, HANDLE, MAT.RUBBER, CYL);
    w.box(knifeM, 0, 0.004, 0.15, 0.005, 0.032, 0.17, BLADE, MAT.METAL, BOX, 0.3, 0.92); // blade tapering to the point
    return;
  }
  w.box(knifeM, 0, 0, 0, 1, 1, 1, BLADE, MAT.METAL, MESH.knife_blade);
  w.box(knifeM, 0, 0, 0, 1, 1, 1, HANDLE, MAT.RUBBER, MESH.knife_grip);
}

// an engineer's wrench in the hand (its shaft along the fist's +Y, as the knife's blade): a rubber grip, a steel
// shaft and an open jaw
const toolM = mat4.create(), WRENCH = [0.3, 0.31, 0.33], TOOLGRIP = [0.55, 0.12, 0.07];
function wrench(w, hand) {
  joint(toolM, hand, 0, 0, 0, 0, -HALF_PI, 0);
  w.box(toolM, 0, 0, 0.01, 0.03, 0.03, 0.12, TOOLGRIP, MAT.RUBBER, CYL);
  w.box(toolM, 0, 0, 0.14, 0.022, 0.012, 0.2, WRENCH, MAT.METAL);
  if (FAR) return;
  w.box(toolM, 0, 0, 0.255, 0.07, 0.016, 0.04, WRENCH, MAT.METAL);
  w.box(toolM, -0.024, 0, 0.29, 0.018, 0.016, 0.04, WRENCH, MAT.METAL);
  w.box(toolM, 0.024, 0, 0.29, 0.018, 0.016, 0.04, WRENCH, MAT.METAL);
}
// a medic's first aid kit: an olive canvas case with a white panel and a red cross, a strap handle
const KIT_CASE = [0.29, 0.31, 0.2], KIT_WHITE = [0.82, 0.82, 0.78], KIT_RED = [0.62, 0.06, 0.05];
export function kitMesh(w, M) {
  w.box(M, 0, 0, 0, 0.3, 0.12, 0.2, KIT_CASE, MAT.CLOTH);
  w.box(M, 0, 0.062, 0, 0.16, 0.004, 0.16, KIT_WHITE, MAT.CLOTH);
  w.box(M, 0, 0.066, 0, 0.11, 0.004, 0.035, KIT_RED, MAT.CLOTH);
  w.box(M, 0, 0.066, 0, 0.035, 0.004, 0.11, KIT_RED, MAT.CLOTH);
  w.box(M, 0, 0.07, -0.085, 0.12, 0.02, 0.02, KIT_CASE, MAT.RUBBER);
}
// a squad leader's spawn beacon (PROJ.BEACON): a squat radio case on its feet, a whip antenna, a lamp on top in the team's
// colour (blink 0..1: main.js pulses it)
const BEACON_CASE = [0.22, 0.24, 0.18], beaconM = mat4.create();
export function beaconMesh(w, M, team, blink) {
  w.box(M, 0, 0.13, 0, 0.22, 0.26, 0.16, BEACON_CASE, MAT.PAINT, BOX, 0, 0, 0.2);
  w.box(M, 0, 0.27, 0, 0.18, 0.02, 0.12, GUN2, MAT.METAL);                                 // its lid
  for (const sx of SIDES) w.box(M, sx * 0.09, 0.02, 0, 0.03, 0.04, 0.2, GUN2, MAT.METAL);  // feet
  joint(beaconM, M, 0.07, 0.28, 0.04, 0, 0, 0);
  w.box(beaconM, 0, 0.32, 0, 0.008, 0.64, 0.008, GUN, MAT.METAL, CYL);                     // antenna (Y up: the box's own)
  const c = (TEAM[team] || TEAM[0]).band;
  w.box(M, -0.05, 0.295, 0, 0.04, 0.03, 0.04, [c[0] * (1 + blink * 6), c[1] * (1 + blink * 6), c[2] * (1 + blink * 6)], MAT.EMISSIVE, SPH);
}
// a rifleman's smoke grenade (PROJ.SMOKE): a grey-green canister along its local Z, a white band, the fuze and its lever
const SMOKE_CAN = [0.36, 0.4, 0.34], SMOKE_BAND = [0.85, 0.85, 0.8];
export function smokeCanMesh(w, M) {
  w.box(M, 0, 0, 0, 0.064, 0.064, 0.13, SMOKE_CAN, MAT.PAINT, CYL, 0, 0, 0.3);
  w.box(M, 0, 0, -0.02, 0.066, 0.066, 0.022, SMOKE_BAND, MAT.PAINT, CYL);
  w.box(M, 0, 0, 0.075, 0.03, 0.03, 0.03, GUN2, MAT.METAL, CYL);                        // the fuze
  w.box(M, 0.026, 0, 0.055, 0.008, 0.016, 0.07, GUN2, MAT.METAL);                      // its lever down the side
}
// an engineer's AT mine (PROJ.MINE): a squat olive drum with a pressure plate, a carrying handle; one's own team's with
// a thin band in the team colour (to see where ours lie)
const MINE_COL = [0.25, 0.28, 0.2], mineM = mat4.create();   // (its own frame: joint() works in T)
export function mineMesh(w, M, team = -1) {   // team: our own team's (its band), else -1
  joint(mineM, M, 0, 0.05, 0, 0, HALF_PI, 0);                                             // (the cylinders' Z turned down: their -Z is up)
  w.box(mineM, 0, 0, 0, 0.32, 0.32, 0.1, MINE_COL, MAT.PAINT, CYL, 0, 0, 0.12);
  w.box(mineM, 0, 0, -0.055, 0.12, 0.12, 0.02, GUN2, MAT.METAL, CYL);                      // pressure plate
  w.box(mineM, 0, 0, -0.068, 0.05, 0.05, 0.01, MINE_COL, MAT.PAINT, CYL);                   // its cap
  w.box(M, 0.17, 0.05, 0, 0.03, 0.025, 0.07, GUN2, MAT.METAL);                         // carrying handle
  if (team >= 0) w.box(mineM, 0, 0, -0.026, 0.326, 0.326, 0.012, (TEAM[team] || TEAM[0]).band, MAT.EMISSIVE, CYL);
}
// the work at a vehicle (k 0..1 a stroke): the wrench on a bolt low in front, turned to and fro, the other hand braced
// on the hull. Into gripM / foreM on the frame given; the wrist targets into wR / wL.
function toolPose(w, frame, k, x, y, z, yaw, wR, wL) {
  const sw = Math.sin(k * Math.PI * 2), pull = Math.max(0, sw);
  joint(gripM, frame, x + 0.02 * sw, y + 0.035 * sw, z - 0.03 * pull, yaw + 0.15, -HALF_PI + 0.55 + sw * 0.5, -0.25 + sw * 0.25);
  wrench(w, gripM);
  joint(foreM, frame, x - 0.3, y + 0.04, z - 0.06, yaw - 0.2, -0.75, 0.35);
  pt(gripM, 0.03, 0.05, 0.06, wR);
  pt(foreM, -0.03, -0.06, 0.065, wL);
}

// the launcher with its fittings; loaded: the rocket's nose shows at the muzzle
// the P-9 pistol (WEAPONS[3]) in gun space: the bore along -Z at y = 0, muzzle at z = -0.135, the sights' line at
// y = 0.03, the grip down and back from (0, -0.02, 0.05); its model (build_models.py build_pistol: gun_pistol, _steel,
// _poly, _mag) or, until that has loaded, boxes. magDrop 0..1: the magazine out of the grip (a reload).
// Sets gripM (the right hand round the grip, as on a rifle) and foreM (the left hand cupped under it).
// The P-9 is drawn a fifth over life size (its grip, magazine and the hands' places with it): at its true 19 cm it read
// as a toy in the soldiers' gloved hands
export const PISTOL_SCALE = 1.2;
const pistolS = mat4.create(), pistolSc = mat4.create();
function pistolMesh(w, G0, magDrop = 0, pose = null) {
  mat4.compose(pistolSc, 0, 0, 0, 0, 0, 0, PISTOL_SCALE, PISTOL_SCALE, PISTOL_SCALE);
  const G = mat4.multiply(pistolS, G0, pistolSc);
  if (pose) magDrop = pose.mag === 'w' ? pose.depth : 1;   // (out of the well: dropped, or in the hand below)
  if (MESH.gun_pistol !== undefined) {
    w.box(G, 0, 0, 0, 1, 1, 1, GUN, MAT.ANOD, FAR ? MESH.gun_pistol_l2 ?? MESH.gun_pistol : lm('gun_pistol'));
    w.box(G, 0, 0, 0, 1, 1, 1, GUN2, MAT.POLY, FAR ? MESH.gun_pistol_poly_l2 ?? MESH.gun_pistol_poly : lm('gun_pistol_poly'));
    if (LODK === 0 && !FAR) w.box(G, 0, 0, 0, 1, 1, 1, BARE, MAT.GUNSTEEL, MESH.gun_pistol_steel);
    if (LODK === 0 && !FAR && MESH.gun_pistol_stamps !== undefined) w.box(G, 0, 0, 0, 1, 1, 1, STAMP, MAT.GUNSTEEL, MESH.gun_pistol_stamps);
  } else {
    w.box(G, 0, 0.009, -0.035, 0.03, 0.028, 0.19, GUN, MAT.ANOD);                 // slide
    w.box(G, 0, -0.012, -0.03, 0.028, 0.018, 0.16, GUN2, MAT.POLY);               // frame
    joint(tmp, G, 0, -0.068, 0.07, 0, -0.3, 0);
    w.box(tmp, 0, 0, 0, 0.03, 0.095, 0.042, GUN2, MAT.POLY);                       // grip, raked back
  }
  if (magDrop < 0.95 && !FAR) {
    joint(magM, G, 0, -0.04 - magDrop * 0.21, 0.062 + magDrop * 0.065, 0, -0.3, 0);   // (along the grip's rake, out of its foot)
    if (MESH.gun_pistol_mag !== undefined) w.box(magM, 0, 0, 0, 1, 1, 1, GUN, MAT.GUNSTEEL, lm('gun_pistol_mag'));
    else if (magDrop > 0.02) w.box(magM, 0, -0.045, 0, 0.024, 0.09, 0.036, GUN, MAT.ANOD);
  }
  joint(tmp, G, 0, -0.045, 0.062, 0, -0.32, 0);
  joint(gripM, tmp, 0, -0.055, 0, 0, 0, 0);                                        // the right hand round the grip (2 cm lower than a rifle's: the web of the hand under the slide)
  joint(foreM, G, -0.004, -0.075, 0.02, 0, 0, 0);                                  // the left cupped under the right, wrapping the guard's front
  if (pose) {   // reloading (PISTOL_KEYS): the left hand where the keys put it, a fresh magazine in it
    const h = pose.hand; joint(foreM, G, h[0], h[1], h[2], h[3], h[4], h[5]);
    if (pose.mag === 'h' && !FAR) {
      joint(magM, foreM, 0.0, 0.05, -0.01, 0, -0.3, 0);
      if (MESH.gun_pistol_mag !== undefined) w.box(magM, 0, 0, 0, 1, 1, 1, GUN, MAT.GUNSTEEL, lm('gun_pistol_mag'));
      else w.box(magM, 0, -0.045, 0, 0.024, 0.09, 0.036, GUN, MAT.ANOD);
    }
  }
}

function launcherMesh(w, G, s, loaded) {
  w.box(G, 0, 0, 0, s, s, s, TUBE, MAT.POLY, lm('launcher'));
  if (!FAR) w.box(G, 0, 0, 0, s, s, s, GUN, MAT.ANOD, lm('launcher_gear'));
  if (LODK === 0 && !FAR && MESH.launcher_marks !== undefined) w.box(G, 0, 0, 0, s, s, s, MARK_Y, MAT.PAINT, MESH.launcher_marks, 0, 0, 0.35);   // (stencils and the round's band, worn)
  if (loaded) rocketMesh(w, G, -0.3 * s, s);
}
export function rocketMesh(w, M, z, s) {
  if (MESH.rocket === undefined) return w.box(M, 0, 0, z, 0.09 * s, 0.09 * s, 0.45 * s, ROCKETC, MAT.METAL, SPH);
  w.box(M, 0, 0, z, s, s, s, ROCKETC, MAT.METAL, MESH.rocket);
  w.box(M, 0, 0, z, s, s, s, GUN2, MAT.POLY, MESH.rocket_tip);
}
const GRENADE = [0.22, 0.26, 0.18], FUZE = [0.4, 0.4, 0.38];
export function grenadeMesh(w, M) {
  if (MESH.grenade === undefined) return w.box(M, 0, 0, 0, 0.12, 0.16, 0.12, ROCKETC, MAT.METAL, SPH);
  w.box(M, 0, 0, 0, 1.5, 1.5, 1.5, GRENADE, MAT.METAL, MESH.grenade);       // drawn a little over life size so it reads in flight
  w.box(M, 0, 0, 0, 1.5, 1.5, 1.5, FUZE, MAT.METAL, MESH.grenade_fuze);
}
// the colour and material each weapon mesh is drawn in above (rifleMesh, primaryMesh, pistolMesh, launcherMesh, knife,
// grenadeMesh, drawAttachments), by its name (a level's _l1 / _l2 as its full mesh), for the model lab; null: not a weapon's.
// Keep it with the draw calls
export function weaponLook(name) {
  const n = name.replace(/_l[12]$/, ''), m = (col, mat = MAT.METAL) => ({ col, mat });
  if (n === 'knife_blade') return m(BLADE);
  if (n === 'knife_grip') return m(HANDLE, MAT.RUBBER);
  if (n === 'grenade') return m(GRENADE);
  if (n === 'grenade_fuze') return m(FUZE);
  if (n === 'launcher') return m(TUBE, MAT.POLY);
  if (n === 'launcher_gear') return m(GUN);
  if (n === 'launcher_marks') return { col: MARK_Y, mat: MAT.PAINT, wear: 0.35 };
  if (/_marks$/.test(n)) return { col: MARK_W, mat: MAT.PAINT, wear: 0.15 };
  if (/_stamps$/.test(n)) return m(STAMP, MAT.GUNSTEEL);
  if (n === 'rocket') return m(ROCKETC);
  if (n === 'rocket_tip') return m(GUN2);
  if (n === 'mag') return m(FDE, MAT.POLY);
  if (n === 'mag_round') return m(BRASS);
  if (n === 'gun_pistol_mag') return m(GUN, MAT.GUNSTEEL);
  if (n === 'gun_shotgun_mag' || /^gun_[a-z]+_shells$/.test(n)) return { col: SHELL, mat: MAT.PAINT, wear: 0.1 };
  if (/^gun_[a-z]+_(mag_)?brass$/.test(n)) return m(BRASS);
  if (/^(rifle|gun_[a-z]+)_steel$/.test(n)) return m(BARE, MAT.GUNSTEEL);
  if (/^(rifle|gun_[a-z]+)_poly$/.test(n) || n === 'att_vgrip' || n === 'att_agrip') return m(GUN2, MAT.POLY);
  if (/^gun_[a-z]+_mag$/.test(n)) return m(FDE, MAT.POLY);
  if (/^(rifle|gun_[a-z]+|gun_dmr_scope|att_[a-z0-9]+)$/.test(n)) return m(GUN, MAT.ANOD);
  return null;
}

// ---- the rifle reload, as it's done: keyframes over the reload's progress r (0..1, 2.1 s), timed to the sound cues
// (release at the start, the new magazine seated at RIFLE_HANDLING.seated, ready at the end). Each key: the rifle's
// offset in its own frame [x, y, z, yaw, pitch, roll], the left hand in the rifle's frame [x, y, z, yaw, pitch, roll],
// and the magazine: 'w' in the well (depth: 0 seated .. 1 at the lip, plus its tilt), 'h' in the hand, '-' gone.
// The rifle cants over so the magwell faces the shooter; the hand strips the empty, drops it, fetches a fresh one from
// the vest pouch, rocks it into the well front first, slaps it home, then racks the charging handle and comes back.
const H0 = [0, 0.012, -0.3, 0, 0, 0];   // the left hand on the handguard
export const RELOAD_KEYS = [
  //  t     rifle [x, y, z, yaw, pitch, roll]            left hand [x, y, z, yaw, pitch, roll]             magazine
  [0.00, [0, 0, 0, 0, 0, 0],                           H0,                                               ['w', 0, 0]],
  [0.09, [-0.06, 0.1, 0.08, 0.55, 0.06, 0.32],         [0.0, -0.06, -0.16, 0, 0.35, 0],                  ['w', 0, 0]],   // swung across, canted: the magwell turned to the shooter
  [0.15, [-0.07, 0.12, 0.09, 0.6, 0.05, 0.35],         [0.0, -0.13, -0.075, 0, 0.6, 0],                  ['w', 0, 0]],   // fingers round the mag, thumb on the release
  [0.25, [-0.07, 0.125, 0.09, 0.62, 0.06, 0.37],       [0.02, -0.36, -0.04, 0, 0.55, 0.25],              ['h', 0, 0]],   // stripped out (the rifle bobs as it lets go)
  [0.31, [-0.07, 0.12, 0.09, 0.6, 0.05, 0.36],         [-0.06, -0.5, 0.06, 0.3, 0.3, 0.5],               ['-', 0, 0]],   // let go: it drops
  [0.40, [-0.07, 0.115, 0.09, 0.6, 0.05, 0.36],        [-0.14, -0.62, 0.17, 0.4, 0.2, 0.6],              ['h', 0, 0]],   // the fresh one out of the pouch
  [0.47, [-0.07, 0.12, 0.09, 0.6, 0.05, 0.35],         [0.0, -0.33, -0.11, 0, 0.75, 0.1],                ['h', 0, 0]],
  [0.52, [-0.07, 0.12, 0.09, 0.6, 0.05, 0.35],         [0.0, -0.205, -0.088, 0, 0.62, 0],                ['w', 0.55, 0.3]],   // front lip into the well
  [0.62, [-0.07, 0.118, 0.09, 0.6, 0.05, 0.35],        [0.0, -0.155, -0.078, 0, 0.6, 0],                 ['w', 0.2, 0.05]],   // rocked back, pushed up
  [0.70, [-0.07, 0.135, 0.09, 0.6, 0.07, 0.35],        [0.0, -0.11, -0.07, 0, 0.55, 0],                  ['w', 0, 0]],   // the slap home
  [0.73, [-0.07, 0.115, 0.09, 0.58, 0.04, 0.34],       [0.0, -0.13, -0.075, 0, 0.55, 0],                 ['w', 0, 0]],
  [0.79, [-0.03, 0.05, 0.0, 0.3, 0.02, -0.15],         [-0.03, 0.07, 0.06, 0, -0.2, -0.5],               ['w', 0, 0]],   // over to the charging handle
  [0.85, [-0.03, 0.052, 0.01, 0.3, 0.02, -0.15],       [-0.03, 0.07, 0.13, 0, -0.2, -0.5],               ['w', 0, 0]],   // racked back
  [0.88, [-0.03, 0.04, -0.01, 0.3, 0.04, -0.15],       [-0.04, 0.09, 0.09, 0, -0.1, -0.5],               ['w', 0, 0]],   // let go: it slams forward
  [0.96, [0, 0, 0.005, 0.02, 0.01, -0.02],             [0.0, 0.01, -0.28, 0, 0, 0],                      ['w', 0, 0]],
  [1.00, [0, 0, 0, 0, 0, 0],                           H0,                                               ['w', 0, 0]],
];
// The KM-9's box: the gun held lower and nose up (100 rounds weigh), the box stripped down and out, the fresh one
// rocked in and slapped, then the hand up over the top cover smoothing the belt down before it racks the handle.
const H0L = [0, 0.012, -0.36, 0, 0, 0];
export const LMG_KEYS = [
  [0.00, [0, 0, 0, 0, 0, 0],                           H0L,                                              ['w', 0, 0]],
  [0.06, [-0.04, 0.03, 0.06, 0.35, 0.16, 0.18],        [0.0, -0.05, -0.2, 0, 0.3, 0],                    ['w', 0, 0]],
  [0.12, [-0.045, 0.035, 0.065, 0.38, 0.17, 0.2],      [0.0, -0.15, -0.08, 0, 0.6, 0],                   ['w', 0, 0]],   // the hand round the box
  [0.20, [-0.045, 0.04, 0.065, 0.4, 0.18, 0.21],       [0.03, -0.4, -0.02, 0, 0.55, 0.25],               ['h', 0, 0]],   // stripped down and out
  [0.26, [-0.045, 0.035, 0.065, 0.39, 0.17, 0.2],      [-0.08, -0.55, 0.08, 0.3, 0.3, 0.5],              ['-', 0, 0]],   // let go
  [0.38, [-0.045, 0.03, 0.065, 0.39, 0.17, 0.2],       [-0.16, -0.62, 0.18, 0.4, 0.2, 0.6],              ['h', 0, 0]],   // the fresh box off the belt
  [0.48, [-0.045, 0.035, 0.065, 0.39, 0.17, 0.2],      [0.0, -0.36, -0.1, 0, 0.75, 0.1],                 ['h', 0, 0]],
  [0.54, [-0.045, 0.035, 0.065, 0.39, 0.17, 0.2],      [0.0, -0.22, -0.085, 0, 0.62, 0],                 ['w', 0.5, 0.25]],
  [0.62, [-0.045, 0.033, 0.065, 0.39, 0.17, 0.2],      [0.0, -0.16, -0.078, 0, 0.6, 0],                  ['w', 0.1, 0]],
  [0.66, [-0.045, 0.06, 0.065, 0.39, 0.2, 0.2],        [0.0, -0.11, -0.07, 0, 0.55, 0],                  ['w', 0, 0]],   // the slap home
  [0.72, [-0.02, 0.03, 0.03, 0.2, 0.06, 0.05],         [-0.02, 0.085, -0.02, 0, -0.4, -0.3],             ['w', 0, 0]],   // up over the top cover
  [0.78, [-0.02, 0.028, 0.03, 0.2, 0.06, 0.05],        [-0.02, 0.08, -0.1, 0, -0.4, -0.3],               ['w', 0, 0]],   // smoothing the belt down
  [0.84, [-0.03, 0.05, 0.0, 0.3, 0.02, -0.15],         [-0.03, 0.07, 0.06, 0, -0.2, -0.5],               ['w', 0, 0]],   // to the charging handle
  [0.89, [-0.03, 0.052, 0.01, 0.3, 0.02, -0.15],       [-0.03, 0.07, 0.13, 0, -0.2, -0.5],               ['w', 0, 0]],   // racked
  [0.92, [-0.03, 0.04, -0.01, 0.3, 0.04, -0.15],       [-0.04, 0.09, 0.09, 0, -0.1, -0.5],               ['w', 0, 0]],
  [0.97, [0, 0, 0.005, 0.02, 0.01, -0.02],             [0.0, 0.01, -0.33, 0, 0, 0],                      ['w', 0, 0]],
  [1.00, [0, 0, 0, 0, 0, 0],                           H0L,                                              ['w', 0, 0]],
];
// The M-12's deep box: canted harder, the hand lower round it, the fresh one driven up with the heel of the hand,
// then the handle racked hard and let slam.
export const SHOTGUN_KEYS = RELOAD_KEYS.map(([t, g, h, m]) => [t, [g[0], g[1], g[2], g[3] * 1.1, g[4], g[5] * 1.25], [h[0], h[1] < -0.1 ? h[1] * 1.12 - 0.02 : h[1], h[2], h[3], h[4], h[5]], m]);
SHOTGUN_KEYS.splice(SHOTGUN_KEYS.findIndex((k) => k[0] === 0.70), 1, [0.70, [-0.07, 0.15, 0.09, 0.66, 0.09, 0.44], [0.0, -0.09, -0.07, 0, 0.5, 0], ['w', 0, 0]]);   // (a harder slap)
// The P-9: the gun turned in and up, the empty dropped free, a fresh one from the belt pushed up the grip with the
// palm, then the left hand over the slide to rack it.
const H0P = [-0.004, -0.075, 0.02, 0, 0, 0];
export const PISTOL_KEYS = [
  [0.00, [0, 0, 0, 0, 0, 0],                           H0P,                                              ['w', 0, 0]],
  [0.10, [-0.03, 0.05, 0.06, 0.35, 0.22, 0.4],         [-0.08, -0.15, 0.06, 0, 0.2, 0.3],                ['w', 0, 0]],   // turned in, the left hand off
  [0.18, [-0.09, 0.135, 0.1, 0.45, 0.5, 0.35],       [-0.12, -0.26, 0.1, 0.2, 0.3, 0.4],               ['w', 1, 0]],   // the empty falls out
  [0.22, [-0.09, 0.13, 0.1, 0.45, 0.5, 0.35],        [-0.13, -0.3, 0.12, 0.3, 0.35, 0.45],             ['-', 0, 0]],
  [0.40, [-0.09, 0.13, 0.1, 0.45, 0.5, 0.35],        [-0.12, -0.36, 0.15, 0.3, 0.4, 0.5],              ['h', 0, 0]],   // the fresh one from the belt
  [0.56, [-0.09, 0.13, 0.1, 0.45, 0.5, 0.35],        [0.0, -0.2, 0.1, 0, 0.1, 0.1],                    ['w', 0.9, 0]],   // to the grip's foot
  [0.66, [-0.09, 0.13, 0.1, 0.45, 0.5, 0.35],        [0.0, -0.14, 0.08, 0, 0, 0],                      ['w', 0, 0]],   // pushed home
  [0.70, [-0.09, 0.15, 0.1, 0.45, 0.5, 0.35],       [0.0, -0.13, 0.08, 0, 0, 0],                      ['w', 0, 0]],
  [0.80, [-0.015, 0.03, 0.03, 0.15, 0.1, 0.1],         [-0.02, 0.035, 0.0, 0, -0.3, -0.4],               ['w', 0, 0]],   // over the slide
  [0.86, [-0.015, 0.032, 0.035, 0.15, 0.1, 0.1],       [-0.02, 0.035, 0.07, 0, -0.3, -0.4],              ['w', 0, 0]],   // racked
  [0.90, [-0.01, 0.02, 0.02, 0.1, 0.06, 0.06],         [-0.04, 0.0, 0.06, 0, -0.1, -0.2],                ['w', 0, 0]],
  [1.00, [0, 0, 0, 0, 0, 0],                           H0P,                                              ['w', 0, 0]],
];
// a tactical reload's keys (a round still chambered: the magazine changed, the charging handle or the slide left
// alone): from the first key late in it where the left hand goes up over the gun (to the handle or the slide) to the
// end, one key easing the gun and the hand back on the way - the same length, so the sim's timing stands
function tactical(K) {
  const i = K.findIndex((k) => k[0] > 0.5 && k[2][1] > 0);
  if (i < 1) return K;
  const a = K[i - 1], e = K[K.length - 1], t = a[0] + (1 - a[0]) * 0.45;
  const mid = [t, a[1].map((v, j) => v + (e[1][j] - v) * 0.55), a[2].map((v, j) => v + (e[2][j] - v) * 0.6), ['w', 0, 0]];
  return [...K.slice(0, i), mid, e];
}
const TAC = new Map();
// the key table a weapon reloads by (weapon 0: its primary's; the AR-7, carbine, SMG and DMR share the rifle's);
// tac: a tactical reload (tactical)
export function reloadKeys(weapon, prim = 0, tac = false) {
  const id = PRIMARIES[prim]?.id, K = weapon === 3 ? PISTOL_KEYS : id === 'lmg' ? LMG_KEYS : id === 'shotgun' ? SHOTGUN_KEYS : RELOAD_KEYS;
  if (!tac) return K;
  let T = TAC.get(K); if (!T) TAC.set(K, T = tactical(K));
  return T;
}
const reloadOut = { gun: [0, 0, 0, 0, 0, 0], hand: [0, 0, 0, 0, 0, 0], mag: 'w', depth: 0, tilt: 0 };
export function reloadPose(r, K = RELOAD_KEYS, fore = null) {
  r = Math.max(0, Math.min(1, r));
  let i = 0; while (i < K.length - 2 && r > K[i + 1][0]) i++;
  const A = K[i], B = K[i + 1], u = Math.max(0, Math.min(1, (r - A[0]) / (B[0] - A[0]))), e = u * u * (3 - 2 * u);
  for (let k = 0; k < 6; k++) { reloadOut.gun[k] = A[1][k] + (B[1][k] - A[1][k]) * e; reloadOut.hand[k] = A[2][k] + (B[2][k] - A[2][k]) * e; }
  // the magazine: where it goes between keys (in the hand from a strip to a seat; in the well while it slides)
  const mA = A[3], mB = B[3];
  reloadOut.mag = mA[0] === 'w' && mB[0] === 'w' ? 'w' : mA[0] === '-' && mB[0] === 'h' ? (u > 0.6 ? 'h' : '-') : mA[0] === 'h' && mB[0] === '-' ? (u < 0.25 ? 'h' : '-') : mA[0] === 'w' && mB[0] === 'h' ? 'h' : mA[0] === 'h' && mB[0] === 'w' ? (u > 0.5 ? 'w' : 'h') : mA[0];
  reloadOut.depth = mA[0] === 'w' && mB[0] === 'w' ? mA[1] + (mB[1] - mA[1]) * e : mB[0] === 'w' ? mB[1] : 0;
  reloadOut.tilt = mA[0] === 'w' && mB[0] === 'w' ? mA[2] + (mB[2] - mA[2]) * e : mB[0] === 'w' ? mB[2] : 0;
  // (the tables start and end with the hand on the AR-7's handguard: a primary's own, where it holds it)
  if (fore !== null && K === RELOAD_KEYS) reloadOut.hand[2] += (fore + 0.3) * Math.max(0, 1 - r / 0.09, (r - 0.9) / 0.1);
  return reloadOut;
}

// the magazine during a reload: in the well (sliding in or seated) or carried in the left hand
function reloadMag(w, G, pose, magName = 'mag') {
  if (pose.mag === '-') return;
  if (pose.mag === 'w') joint(magM, G, 0, -0.08 - pose.depth * 0.17, -0.068 - pose.depth * 0.01, 0, 0.2 + pose.tilt, 0);
  else { const h = pose.hand; joint(magM, G, h[0], h[1] + 0.06, h[2] + 0.005, h[3], 0.2 + (h[4] - 0.6) * 0.8, h[5]); }
  w.box(magM, 0, 0, 0, 1, 1, 1, magCol(magName), MAT.POLY, lm(magName));
  if (LODK === 0 && magName === 'mag') w.box(magM, 0, 0, 0, 1, 1, 1, BRASS, MAT.METAL, MESH.mag_round);
  if (MESH[kn(magName, '_brass')] !== undefined) w.box(magM, 0, 0, 0, 1, 1, 1, BRASS, MAT.METAL, lm(kn(magName, '_brass')));   // (the M-12's shells' heads)
}

// prim: the primary (PRIMARIES): the AR-7, or a model of its own (gun_<id>, gun_<id>_steel / _poly / _mag, the DMR's
// gun_dmr_scope - build_models.py build_primaries - on the AR-7's anchors); until those have loaded, the AR-7 changed to
// show it (look: longer or shorter, a box magazine and folded bipod, a scope). noScope: a first-person view aimed down
// the sights, which looks through the scope (main.js draws its view) rather than at it
// a primary's attachments (primaryWith: OPTICS, GRIPS, MUZZLES; build_attachments in build_models.py) at its anchors: the
// optic on the sight line (none while a magnifying one is looked through: noScope), a grip under the handguard just
// behind the support hand (P.under, P.fore), a suppressor on the muzzle; far off the optic and suppressor alone
const attM = mat4.create();
function drawAttachments(w, G, prim, att, noScope) {
  const P = PRIMARIES[prim] || PRIMARIES[0], W = primaryWith(prim, att || 0), at = (name) => (FAR ? MESH[kn(name, '_l2')] ?? MESH[name] : lm(name));
  if (W.optic && MESH[W.optic.mesh] !== undefined && !(noScope && (W.zoom ?? 1) < 0.5)) w.box(G, 0, 0, 0, 1, 1, 1, GUN, MAT.ANOD, at(W.optic.mesh));
  if (W.muzzleDev?.mesh && MESH[W.muzzleDev.mesh] !== undefined) { joint(attM, G, 0, 0.012, P.muzzle, 0, 0, 0); w.box(attM, 0, 0, 0, 1, 1, 1, GUN, MAT.ANOD, at(W.muzzleDev.mesh)); }
  if (FAR || !W.grip?.mesh || MESH[W.grip.mesh] === undefined) return;
  joint(attM, G, 0, P.under, P.fore + 0.065, 0, 0, 0);
  w.box(attM, 0, 0, 0, 1, 1, 1, GUN2, MAT.POLY, lm(W.grip.mesh));
}
// the first-person optics' glass (renderer vmGlassShapes, MAT.LENS: blended over the weapon) - the holographic and
// reflex windows' panes in front of their reticles, a scope's eyepiece and objective lenses - each tinted as its
// coating reflects; a magnified scope's left out when aimed (the HUD's scope view stands in), as its body is
function opticGlass(gw, G, prim, att, noScope) {
  const P = PRIMARIES[prim] || PRIMARIES[0], W = primaryWith(prim, att), id = W.optic?.id;
  if (id === 'holo') gw.box(G, 0, 0.08725, -0.0635, 0.033, 0.0265, 0.0008, LENS_HOLO, MAT.LENS);
  else if (id === 'reflex') gw.box(G, 0, 0.084, -0.044, 0.026, 0.027, 0.0008, LENS_REFLEX, MAT.LENS);
  else if (id === 'scope3' && !noScope) { lensDisc(gw, G, 0.077, 0.028); lensDisc(gw, G, -0.185, 0.032); }
  else if (P.fixedOptic && P.id === 'dmr' && !noScope) { lensDisc(gw, G, 0.115, 0.031); lensDisc(gw, G, -0.305, 0.042); }
}
// each lens 5 mm off its scope's closed end (nearer, the end cap showed through it in wedges: the depth buffer can't
// part them at arm's length) and ~80% of its bell across, the bell's dark rim round it, so it reads as set in the tube
function lensDisc(gw, G, z, d) { gw.box(G, 0, 0.083, z, d, d, 0.0008, LENS_SCOPE, MAT.LENS, CYL, 0, 0, 1); }   // (box()'s cylinder runs along Z, down the bore; info 1: a scope's lens, MAT.LENS's darker, more reflective glass)
const LENS_HOLO = [0.42, 0.3, 0.34], LENS_REFLEX = [0.22, 0.4, 0.36], LENS_SCOPE = [0.3, 0.33, 0.38];   // (the coatings' tints: a holo's bronze-pink, a reflex's green, a scope's faint cool blue)
function rifleMesh(w, G, magDrop, pose = null, prim = 0, noScope = false, att = 0) {
  const P = PRIMARIES[prim] || PRIMARIES[0], gun = prim ? 'gun_' + P.id : null;
  if (gun && MESH[gun] !== undefined) { drawAttachments(w, G, prim, att, noScope); return primaryMesh(w, G, magDrop, pose, gun, noScope); }
  if (MESH.rifle !== undefined) drawAttachments(w, G, 0, att, noScope);   // (the AR-7's model has no sight of its own: att_holo by default)
  const look = P.look, L = look?.len ?? 1;
  if (FAR) {   // distant: receiver + barrel + mag as three boxes
    w.box(G, 0, 0.0, -0.1 * L, 0.05, 0.09, 0.62 * L, GUN, MAT.ANOD);
    w.box(G, 0, 0.02, -0.52 * L, 0.025, 0.025, 0.26 * L, GUN, MAT.ANOD);
    if (magDrop < 0.95) w.box(G, 0, look?.drum ? -0.09 : -0.1, -0.06, look?.drum ? 0.07 : 0.03, look?.drum ? 0.11 : 0.14, look?.drum ? 0.11 : 0.06, FDE, MAT.POLY);
    joint(tmp, G, 0, -0.06, 0.07, 0, -0.32, 0);
    joint(gripM, tmp, 0, -0.035, 0, 0, 0, 0);
    return;
  }
  w.box(G, 0, 0, 0, 1, 1, L, GUN, MAT.ANOD, lm('rifle'));
  if (LODK === 0 && MESH.rifle_steel !== undefined) w.box(G, 0, 0, 0, 1, 1, L, BARE, MAT.GUNSTEEL, MESH.rifle_steel);   // (these two: only till the rifle has a sheet of its own, tools/blender/weapons/)
  if (LODK === 0 && MESH.rifle_marks !== undefined) { w.box(G, 0, 0, 0, 1, 1, L, MARK_W, MAT.PAINT, MESH.rifle_marks, 0, 0, 0.15); w.box(G, 0, 0, 0, 1, 1, L, STAMP, MAT.GUNSTEEL, MESH.rifle_stamps); }   // (the markings: full detail only)
  if (MESH.rifle_poly !== undefined) w.box(G, 0, 0, 0, 1, 1, L, GUN2, MAT.POLY, lm('rifle_poly'));
  if (look?.bipod) for (const sx of SIDES) w.box(G, sx * 0.016, -0.012, -0.47 * L, 0.009, 0.009, 0.2, GUN, MAT.ANOD, CYL);   // legs folded along the barrel
  if (look?.scope && !noScope) {
    w.box(G, 0, 0.094, -0.05, 0.032, 0.032, 0.25, GUN, MAT.ANOD, CYL);            // the tube
    w.box(G, 0, 0.098, -0.2, 0.046, 0.046, 0.07, GUN, MAT.ANOD, CYL);             // the objective bell
    w.box(G, 0, 0.068, -0.05, 0.02, 0.022, 0.12, GUN, MAT.ANOD);                  // its mount
  }
  if (pose) reloadMag(w, G, pose);
  else if (magDrop < 0.95) {
    joint(magM, G, 0, -0.08 - magDrop * 0.25, -0.068, 0, 0.2, 0);
    if (look?.drum) w.box(magM, 0, -0.045, 0, 0.07, 0.1, 0.11, FDE, MAT.POLY);   // a 100-round box
    else {
      w.box(magM, 0, 0, 0, 1, 1, 1, FDE, MAT.POLY, lm('mag'));   // (its levels: build_models.py WEAPON_LODS)
      if (LODK === 0) w.box(magM, 0, 0, 0, 1, 1, 1, BRASS, MAT.METAL, MESH.mag_round);
    }
  }
  joint(tmp, G, 0, -0.06, 0.07, 0, -0.32, 0);
  joint(gripM, tmp, 0, -0.035, 0, 0, 0, 0);               // pistol grip axis (right hand)
}

// p.far (set by the caller beyond ~55 m): skip the small parts nobody can see at that range
// a primary's own model (rifleMesh)
function primaryMesh(w, G, magDrop, pose, gun, noScope) {
  if (FAR) {   // distant: its far meshes (a few hundred triangles; held soldiers past 30 m are drawn this way)
    w.box(G, 0, 0, 0, 1, 1, 1, GUN, MAT.ANOD, MESH[kn(gun, '_l2')] ?? MESH[gun]);
    w.box(G, 0, 0, 0, 1, 1, 1, GUN2, MAT.POLY, MESH[kn(gun, '_poly_l2')] ?? MESH[kn(gun, '_poly')]);
  } else {
    w.box(G, 0, 0, 0, 1, 1, 1, GUN, MAT.ANOD, lm(gun));
    if (LODK === 0) w.box(G, 0, 0, 0, 1, 1, 1, BARE, MAT.GUNSTEEL, MESH[kn(gun, '_steel')]);
    if (LODK === 0 && MESH[kn(gun, '_marks')] !== undefined) w.box(G, 0, 0, 0, 1, 1, 1, MARK_W, MAT.PAINT, MESH[kn(gun, '_marks')], 0, 0, 0.15);
    if (LODK === 0 && MESH[kn(gun, '_stamps')] !== undefined) w.box(G, 0, 0, 0, 1, 1, 1, STAMP, MAT.GUNSTEEL, MESH[kn(gun, '_stamps')]);
    w.box(G, 0, 0, 0, 1, 1, 1, GUN2, MAT.POLY, lm(kn(gun, '_poly')));
    if (MESH[kn(gun, '_scope')] !== undefined && !noScope) w.box(G, 0, 0, 0, 1, 1, 1, GUN, MAT.ANOD, lm(kn(gun, '_scope')));
    if (MESH[kn(gun, '_shells')] !== undefined) {   // (the M-12's side-saddle)
      w.box(G, 0, 0, 0, 1, 1, 1, SHELL, MAT.PAINT, lm(kn(gun, '_shells')), 0, 0, 0.1);
      w.box(G, 0, 0, 0, 1, 1, 1, BRASS, MAT.METAL, lm(kn(gun, '_brass')));
    }
  }
  const magName = MESH[kn(gun, '_mag')] !== undefined ? kn(gun, '_mag') : 'mag', tilt = magName === 'mag' ? 0.2 : 0.05;
  if (pose) reloadMag(w, G, pose, magName);
  else if (magDrop < 0.95) {
    joint(magM, G, 0, -0.08 - magDrop * 0.25, -0.068, 0, tilt, 0);
    w.box(magM, 0, 0, 0, 1, 1, 1, magCol(magName), MAT.POLY, FAR ? MESH[kn(magName, '_l2')] ?? MESH[magName] : lm(magName));
    if (!FAR && MESH[kn(magName, '_brass')] !== undefined) w.box(magM, 0, 0, 0, 1, 1, 1, BRASS, MAT.METAL, lm(kn(magName, '_brass')));
  }
  joint(tmp, G, 0, -0.06, 0.07, 0, -0.32, 0);
  joint(gripM, tmp, 0, -0.035, 0, 0, 0, 0);
}

function writeSoldierMesh(w, p) {
  const t = TEAM[p.team] || TEAM[0], far = !!p.far;
  const die = p.dead || 0;
  const prone = p.prone && !die ? 1 : 0;
  if (prone) {
    // lying face down along the facing direction: hips over the player position, legs trailing behind
    const fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw);
    mat4.compose(root, p.x - fx * 0.85, p.y + 0.14, p.z - fz * 0.85, p.yaw, -Math.PI / 2 + 0.06, 0, 1, 1, 1);
  } else mat4.compose(root, p.x, p.y, p.z, p.yaw, -die * 1.5, die * 0.25, 1, 1, 1);
  const crouch = prone ? 0 : p.crouch;
  const hipY = p.seated ? 0.55 : 0.94 - crouch * 0.34 - die * 0.1;
  const k = Math.min(1, p.speed / 5);
  const ph = p.walk;
  const sw = Math.sin(ph) * 0.62 * k;
  const run = p.speed > 6.5 ? 1 : 0;
  for (let side = -1; side <= 1; side += 2) {
    let tA = sw * side, kA = Math.max(0, Math.sin(ph + (side > 0 ? 0 : Math.PI) - 0.6)) * 0.9 * k;
    if (crouch) { tA = side < 0 ? 1.25 : 0.25; kA = side < 0 ? 2.0 : 1.75; }
    if (p.seated) { tA = 1.45; kA = 1.4; }
    if (prone) { tA = -0.05 + Math.sin(ph * 0.6 + side) * 0.25 * k; kA = 0.15 + Math.max(0, Math.sin(ph * 0.6 + side)) * 0.6 * k; }   // crawl
    tA -= die * 0.2;
    joint(thigh, root, side * (prone ? 0.13 : 0.1), hipY, 0, 0, tA, 0);
    mlimb(w, thigh, 0, 0.03, 0, 0, -0.44, 0, 0.105, 0.06, t.cloth, MAT.CAMO, lm('thigh'));
    if (!far) {
      w.box(thigh, side * 0.085, -0.2, -0.005, 0.035, 0.13, 0.11, t.cloth, MAT.CAMO);   // cargo pocket
      w.box(thigh, 0, -0.44, -0.062, 0.11, 0.12, 0.07, t.vest, MAT.GEAR, SPH);          // knee pad
    }
    joint(shin, thigh, 0, -0.44, 0, 0, -kA, 0);
    mlimb(w, shin, 0, 0.02, 0, 0, -0.38, 0, 0.068, 0.04, t.cloth, MAT.CAMO, lm('shin'));
    w.box(shin, 0, 0, 0, 1, 1, 1, BOOT, MAT.CLOTH, lm('boot'));
  }
  const lean = prone ? 0 : crouch * 0.25 + run * 0.18 + p.pitch * 0.15;
  joint(hip, root, 0, hipY, 0, 0, -lean + Math.sin(ph * 2) * 0.03 * k, 0);
  w.box(hip, 0, 0, 0, 1, 1, 1, t.cloth, MAT.CAMO, lm('torso'));
  w.box(hip, 0, 0, 0, 1, 1, 1, t.vest, MAT.GEAR, lm('vest'));
  if (!far) w.box(hip, 0.21, 0.5, 0.07, 0.01, 0.26, 0.01, GUN, MAT.METAL, BOX, 0.6, 0.6);      // radio whip
  w.box(hip, -0.215, 0.45, 0, 0.035, 0.05, 0.11, t.band, MAT.CLOTH);                // team tape
  joint(head, hip, 0, 0.6, 0, 0, prone ? 1.25 + p.pitch * 0.5 : p.pitch * 0.6 + lean * 0.6, 0);
  w.box(head, 0, 0, 0, 1, 1, 1, SKIN, MAT.SKIN, lm('head'));
  w.box(head, 0, 0, 0, 1, 1, 1, t.scarf, MAT.CLOTH, lm('scarf'));
  w.box(head, 0, 0, 0, 1, 1, 1, t.helmet, MAT.CAMO, lm('helmet'));
  if (!far) {
    w.box(head, 0, 0.138, -0.094, 0.15, 0.032, 0.02, OPTIC, MAT.METAL);               // ballistic glasses
    for (const sx of SIDES) w.box(head, sx * 0.088, 0.11, 0.005, 0.04, 0.075, 0.07, t.vest, MAT.GEAR, SPH); // ear pro
  }
  // weapon on the aim chain, arms by IK to the grips
  joint(chest, hip, 0, 0.5, 0, 0, lean, 0);
  const reloadDip = p.reload ? 0.5 : 0;
  const sprintDown = run ? 0.7 : 0;
  mat4.compose(aimLocal, 0, 0, 0, sprintDown * 0.5, p.pitch - reloadDip - sprintDown + (prone ? Math.PI / 2 - 0.06 : 0), 0, 1, 1, 1);
  mulInto(aim, chest, aimLocal);
  if (p.weapon === 2) {
    // knife held low and forward in the right hand, left fist up as a guard; stabT thrusts it
    const st = p.stabT || 0, thrust = Math.sin(Math.min(1, (1 - st) * 1.6) * Math.PI) * (st > 0 ? 1 : 0);
    joint(gripM, aim, 0.16 - thrust * 0.06, -0.14 + thrust * 0.05, -0.32 - thrust * 0.28, 0, -HALF_PI + 0.35, 0);
    knife(w, gripM);
    joint(foreM, aim, -0.1, -0.08, -0.3, 0, 0, 0);
  } else if (p.weapon === 1) {
    joint(gunM, aim, 0.13, 0.1, -0.15, 0, 0, 0);
    launcherMesh(w, gunM, 1, false);
    joint(gripM, gunM, 0, -0.1, -0.05, 0, -0.2, 0);
    joint(foreM, gunM, 0, -0.07, -0.26, 0, 0, 0);
  } else if (p.weapon === 3) {
    joint(gunM, aim, 0.04, 0.02, -0.46, 0, 0, 0);
    pistolMesh(w, gunM, p.reload ? 0.5 : 0);
  } else {
    joint(gunM, aim, 0.1, -0.075, -0.24, 0, 0, 0);
    rifleMesh(w, gunM, p.reload ? 0.5 : 0, null, p.prim || 0, false, p.att || 0);
    joint(foreM, gunM, 0, 0.012, (PRIMARIES[p.prim || 0] || PRIMARIES[0]).fore, 0, 0, 0);
  }
  w.box(gripM, 0, 0, 0, 1, 1, 1, GLOVE, MAT.CLOTH, lm('hand_grip'));
  w.box(foreM, 0, 0, 0, 1, 1, 1, GLOVE, MAT.CLOTH, lm('hand_fore'));
  meshArm(w, 1, pt(gripM, 0.03, 0.05, 0.06, wH), t);
  meshArm(w, -1, pt(foreM, -0.03, -0.06, 0.065, wO), t);
}

// The hand round the knife's handle: the knife's own frame points its blade ahead (+Y), but a hand given that frame
// had its knuckles pointing down and back, the wrist folded ~127 degrees. The hand's frame is the knife's turned back
// up by KNIFE_HAND, so the handle runs diagonally through the fist as in a real forward grip and the wrist stays near
// the rifle grip's angle; the knife is drawn first, where it was.
const KNIFE_HAND = 0.92, knifeT = mat4.create();
function knifeHand(M) {
  mat4.compose(knifeT, 0, 0, 0, 0, KNIFE_HAND, 0, 1, 1, 1);
  mat4.multiply(M, M, knifeT);
}
// held weapon for the skinned soldiers: written on an aim frame (origin between the shoulders, yaw/pitch of the
// aim); returns the grip frames and wrist targets the arm IK reaches for
const hwR = [0, 0, 0], hwL = [0, 0, 0];
export const RIFLE_AT = [0.07, -0.08, -0.32];   // (a primary's place on the aim frame: right, up, ahead)
// the support hand this much further back along the handguard than first person holds it: the third-person arm is
// shorter than the reach across the chest to a primary's `fore`, and the hand had stopped short beside the gun
const SUPPORT_BACK = 0.08;
// the right wrist on the grip's frame: just behind the grip, low enough that the fist closes round it (the hand wraps it
// square, characters.js GRIP_R; 5 cm up, as for a hand hanging down the grip, the fist rode above it on the receiver)
export const GRIP_WRIST = [0.03, 0.0, 0.07];
// The P-9 in both hands, thumbs forward, fitted to the hands themselves (their knuckle and fingertip points as the
// grip's finger pose curls them) and to the arms' reach, by the game's own animate / armIK, so both wrists stay well
// inside their range (WRIST_MAX) and neither hand is turned off the grip:
//   the right hand: its palm on the grip's right side (rolled 30 degrees up toward the frame and 35 back, as the
//     curled fingers' arch asks), its knuckles down the front strap's right edge from level with the trigger guard's back (the web of the hand up
//     under the frame),
//     its fingertips round on the grip's left side;
//   the left hand: its palm on the grip's left side over the right hand's fingertips, its knuckles down the front-left
//     ahead of the right hand's fingers, its fingertips round on the right side;
//   the gun: aimed, out at arm's length 2 cm right of the aim frame's middle (the aim frame itself sits 5.5 cm right of
//     the shoulders' middle: the right eye's line), the bore on the aim; at rest at low ready over the right hip, toed in
//     a little, the muzzle ~40 degrees down. (It had been on the body's middle line, the rifle's wrist frame on the right hand: both
//     wrists at their limit, the right hand turned off the grip and the left hanging under it.)
// Wrists and frames are on the grip's frame (gripM; frames: characters.js armIK - y wrist -> knuckles, z the palm's
// normal); all of them, and PISTOL_HOLD below, are exported to be tuned live from the console.
export const PISTOL_WRIST = [0.0553, 0.0177, 0.0559];
export const PISTOL_LEFT = [-0.0546, 0.0144, 0.0376];
export const PISTOL_FRAMES = { r: { y: [-0.3888, 0.3883, -0.8355], z: [-0.7663, 0.3672, 0.5273] }, l: { y: [0.3745, 0.3709, -0.8498], z: [0.7201, 0.461, 0.5186] } };
// the same hands in first person (writeViewModel -> main.js firstPersonArms, exact): the arms there are drawn 1.2x, so
// the wrists sit that much further back from the knuckles, which land where these frames put them in third person
export const PISTOL_FP = { wrist: [0.0627, 0.0075, 0.071], left: [-0.0615, 0.0045, 0.0532] };
// where it's held on the aim frame, aimed and at rest (low ready, p.ready 1): [right, up, ahead (-), yaw, pitch, roll]
export const PISTOL_HOLD = { aim: [0.0178, -0.0269, -0.6003, 0, 0, 0], ready: [0.0872, -0.2748, -0.5221, 0.1468, -0.578, -0.1495] };
// A long gun carried: nothing to shoot at, standing or at a walk, it hangs across the front of the vest - the stock up
// by the right shoulder, the muzzle down past the left hip, the firing hand on the grip at the lower chest, the support
// hand palm up under the handguard. (At the low ready, the stock at the shoulder, a quarter of the gun was inside the
// chest of a soldier with a plate carrier and pouches on.) On the aim frame, turned to the soldier's facing: at = [right,
// up, ahead (-), yaw, pitch, roll]; the support hand `fore` behind the primary's own, its wrist and frame there (as
// armIK's: y wrist -> knuckles, z the palm's normal), the firing hand's. Fitted by the game's own animate / armIK with
// every class and primary (test/hold.test.js)
export const CARRY = { at: [0.071, -0.282, -0.292, 1.146, -0.713, -0.489], back: 0.115, wristL: [-0.081, -0.041, 0.05], wristR: [0.03, -0.001, 0.068],
  l: { y: [0.852, -0.442, -0.28], z: [0.421, 0.897, -0.137] }, r: { y: [0.19, 0.548, -0.815], z: [-0.973, -0.007, -0.232] }, run: [-0.007, 0.054, -0.033, -0.073, 0.096, 0.247], pace: [2, 5], blade: 0.6, pole: [0.9, -0.6, 0.1], lean: 0 };
// how far a soldier carries it so: low (holdFrame's), not crouched. (was: how far it was last update; it comes to the
// shoulder at once and goes down again at ease - and not while he's braking from a run, the trunk bent over it: the
// left elbow had flicked from one side of the arm to the other)
export function carryOf(low, crouchT, was = 0, dt = 1, braking = false) {
  const to = low * (1 - crouchT), k = to > was && braking ? was : was + (to - was) * Math.min(1, dt * (to > was ? 4 : 14));
  return k < 0.004 ? 0 : k;
}
// 0..1: carried at a run (CARRY.run added: higher and further out, the magazine clear of the knees)
export function carryPace(speed) { const W = CARRY.pace, f = Math.max(0, Math.min(1, (speed - W[0]) / (W[1] - W[0]))); return f * f * (3 - 2 * f); }
// A long gun at the shoulder: aimed (aim), and at the ready or crouched with it lowered (rest; RIFLE_AT's place, [right, up,
// ahead (-)] on the aim frame; `crouch` further ahead aimed from a crouch, `prone` back aimed lying down), the butt against the front of the shoulder; the hands as CARRY's. Aimed, the shoulders
// turn `blade` further, `square` more where the hips don't (the aim clip turns them, standing still), and the head
// comes over to the stock (cheek: animate's p.cheek)
export const SHOULDER = { aim: [0.043, 0.019, -0.465], rest: [-0.015, 0.011, -0.478], crouch: -0.03, prone: 0.05, back: 0.209, wristL: [-0.077, -0.042, 0.092], wristR: [0.035, -0.03, 0.081],
  l: { y: [0.187, 0.394, -0.9], z: [0.008, 0.915, 0.403] }, r: { y: [-0.053, 0.48, -0.876], z: [-0.997, 0.019, 0.071] }, pole: [0.4, -1, 0.5], lean: 0, blade: 0.22, square: 0.22, cheek: 1.2 };
// animate's p.blade: how far the shoulders turn to a long gun; carried, they square up again
export const holdBlade = (blade, carry, aimT = 0, square = 0) => blade * (1 - CARRY.blade * carry) + aimT * (SHOULDER.blade + SHOULDER.square * square);
const NO_KEYS = [0, 0, 0, 0, 0, 0], smooth01 = (x) => x * x * (3 - 2 * x), carryAt = [0, 0, 0, 0, 0, 0], carryFrames = { r: { y: [0, 0, 0], z: [0, 0, 0] }, l: { y: [0, 0, 0], z: [0, 0, 0], pole: [0, 0, 0], lean: 0.3 } };
const GRIPS = { r: { y: [-0.0794, 0.0496, -0.9956], z: [-0.995, 0.0995, 0] }, l: { y: [0.4502, 0.1501, -0.8803], z: [0.2422, 0.9690, 0.0484], pole: [0.9, -1, -0.3], lean: 0.3 } };   // (characters.js GRIP_R / GRIP_L: the reload's)
// the hands between the shoulder and the carry (k), and given over to a reload's keys (e)
function mixFrames(k, e) {
  for (const s of ['r', 'l']) for (const a of ['y', 'z']) {
    const A = SHOULDER[s][a], B = CARRY[s][a], o = carryFrames[s][a];
    for (let i = 0; i < 3; i++) { o[i] = A[i] + (B[i] - A[i]) * k; o[i] += (GRIPS[s][a][i] - o[i]) * e; }
    const l = Math.hypot(o[0], o[1], o[2]) || 1; o[0] /= l; o[1] /= l; o[2] /= l;
  }
  for (let i = 0; i < 3; i++) carryFrames.l.pole[i] = SHOULDER.pole[i] + (CARRY.pole[i] - SHOULDER.pole[i]) * k;   // (the left elbow's way)
  for (let i = 0; i < 3; i++) carryFrames.l.pole[i] += (GRIPS.l.pole[i] - carryFrames.l.pole[i]) * e;
  carryFrames.l.lean = SHOULDER.lean + (CARRY.lean - SHOULDER.lean) * k; carryFrames.l.lean += (GRIPS.l.lean - carryFrames.l.lean) * e;
  return carryFrames;
}
// the aim frame of a soldier on his feet (drawSoldier in main.js): the weapon's place from the middle of the shoulders
// (o.mx / my / mz), turned to the aim. o: yaw, pitch, recoil; aimT, runT, crouchT 0..1; off: the gun swung away for a
// throw or setting something down; dip: a reload's; low 0..1: nothing to shoot at this second; carry 0..1: of that,
// carried across the chest (carryOf: the frame then faces as he does, CARRY turns the gun on it); life: st.life or null
export function holdFrame(out, o) {
  const kb = o.recoil * 0.035, sy = Math.sin(o.yaw), cy = Math.cos(o.yaw), off = o.off, L = o.life;
  // the stock in the right shoulder's pocket, not the middle of the chest; at rest (low ready) the muzzle a little
  // down and in toward the middle and the gun canted, so the right wrist meets the pistol grip straight rather than
  // bent round it (it had read as a twisted hand); aimed, it straightens out along the aim
  const c = o.carry || 0, ready = (1 - o.aimT) * (1 - o.runT) * (1 - c), side = (0.035 + 0.02 * o.aimT) * (1 - c);
  // the layer of life (characters.js lifeLayer, st.life): a long gun at the low ready when there's nothing to shoot at
  // this second - the muzzle down and across the body, the stock still at the shoulder - and its weight: bouncing
  // a beat behind the stride, trailing a turn, wandering off the aim and on the breath. What others see of a
  // soldier, not that player's own aim: theirs is exact in their own view
  const low = o.low * (1 - 0.65 * o.crouchT) * (1 - c);   // (crouched, the gun stays nearer the shoulder: bent over a gun carried low the right hand came down by the thigh, and the arm's solve flicked)
  const lp = L ? L.gunP : 0, ly = L ? L.gunY : 0, lz = L ? L.gunZ : 0;
  mat4.compose(out, o.mx + sy * kb + cy * (side - off * 0.12), o.my + 0.035 - off * 0.1 + lz - low * 0.03, o.mz + cy * kb - sy * (side - off * 0.12),
    o.yaw + o.runT * 0.45 * (1 - c) + ready * 0.1 + off * 0.5 + low * 0.3 + ly, o.pitch * (1 - low * 0.7) * (1 - c) - o.dip - o.runT * 0.75 * (1 - c) + o.recoil * 0.03 - ready * 0.12 - off * 0.8 - low * 0.5 + lp,
    ready * 0.1 + off * 0.3 + low * 0.12, 1, 1, 1);
  return out;
}
export function writeHeldWeapon(w, aimM, p) {
  FAR = !!p.far; LODK = p.far ? 2 : p.mid ? 1 : 0;
  const held = (p.weapon || 0) === 0 && !p.seated, ck = held ? p.carry || 0 : 0;   // (CARRY, SHOULDER; riding, the rifle stands between his knees as RIFLE_AT has it)
  // a reload plays its own keys from RIFLE_AT, eased out of the hold he's in and back into it (1: the keys' alone)
  const re = held && p.reloadP >= 0 ? smooth01(Math.min(1, p.reloadP / 0.08, (1 - p.reloadP) / 0.08)) : 0;
  if (p.tool >= 0) {   // an engineer at work: the rifle slung, the wrench out (aimM: level, at the chest)
    toolPose(w, aimM, p.tool, 0.14, -0.3, -0.5, 0, hwR, hwL);
    return { grip: gripM, fore: foreM, wristR: hwR, wristL: hwL, gun: gripM };
  }
  if (p.weapon === 2) {
    const st = p.stabT || 0, thrust = Math.sin(Math.min(1, (1 - st) * 1.6) * Math.PI) * (st > 0 ? 1 : 0);
    joint(gripM, aimM, 0.16 - thrust * 0.06, -0.14 + thrust * 0.05, -0.32 - thrust * 0.28, 0, -HALF_PI + 0.35, 0);
    knife(w, gripM);
    knifeHand(gripM);
    joint(foreM, aimM, -0.1, -0.08, -0.3, 0, 0, 0);
  } else if (p.weapon === 1) {
    joint(gunM, aimM, 0.13, 0.1, -0.15, 0, 0, 0);
    launcherMesh(w, gunM, 1, false);
    joint(gripM, gunM, 0, -0.1, -0.05, 0, -0.2, 0);
    joint(foreM, gunM, 0, -0.07, -0.26, 0, 0, 0);
  } else if (p.weapon === 3) {   // the pistol: both arms out, held at eye height ahead of the chest
    const pose = p.reloadP >= 0 ? reloadPose(p.reloadP, PISTOL_KEYS) : null, r = !pose && p.reload ? 1 : 0;   // (the full reload, as in first person)
    // aimed, out at nearly arm's length at eye height, in front of the middle of the chest; at rest (p.ready) at low ready - lower, the arms reaching forward
    // and down and the muzzle at the ground ahead - so the forearms run on into the hands: held out level at shoulder
    // height at rest, the elbow bent 75 degrees, the forearm climbed into the grip and the hand tipped up off it
    const k = pose ? 0 : p.ready || 0;
    if (pose) { const g = pose.gun; joint(gunM, aimM, 0.04 + g[0], -0.06 + g[1], -0.44 + g[2], g[3], g[4] - 0.35, g[5]); }
    else { const A = PISTOL_HOLD.aim, B = PISTOL_HOLD.ready, m = (i) => A[i] + (B[i] - A[i]) * k; joint(gunM, aimM, m(0), m(1) - r * 0.12, m(2) + r * 0.12, m(3), m(4) - r * 0.6, m(5) + r * 0.5); }
    pistolMesh(w, gunM, r * 0.5, pose);
  } else {
    const pose = p.reloadP >= 0 ? reloadPose(p.reloadP, reloadKeys(0, p.prim || 0), (PRIMARIES[p.prim || 0] || PRIMARIES[0]).fore) : null;   // the full reload, as in first person
    // (RIFLE_AT: the butt against the shoulder's front, the grip a forearm's reach ahead of it; 24 cm ahead of the
    // shoulders the stock sat inside them, the grip 12 cm from the shoulder, and the right elbow folded shut at 148 degrees)
    if (held) {
      const N = CARRY.run, n = p.pace || 0, A = carryAt, R = SHOULDER.rest, S = SHOULDER.aim, t = p.aimT || 0, q = (i) => { let b = R[i] + (S[i] - R[i]) * t; b += (A[i] - b) * ck; return b + (RIFLE_AT[i] - b) * re + g[i]; }, g = pose ? pose.gun : NO_KEYS;
      for (let i = 0; i < 6; i++) A[i] = CARRY.at[i] + N[i] * n;
      joint(gunM, aimM, q(0), q(1), q(2) + t * (SHOULDER.crouch * (p.crouchT || 0) + SHOULDER.prone * (p.proneT || 0)) * (1 - ck) * (1 - re), A[3] * ck + g[3], A[4] * ck + g[4], A[5] * ck + g[5]);
    }
    else joint(gunM, aimM, RIFLE_AT[0], RIFLE_AT[1], RIFLE_AT[2], 0, 0, 0);
    rifleMesh(w, gunM, pose ? 0 : p.reload ? 0.5 : 0, pose, p.prim || 0, false, p.att || 0);
    const fz = (PRIMARIES[p.prim || 0] || PRIMARIES[0]).fore + (held ? SHOULDER.back + (CARRY.back - SHOULDER.back) * ck : SUPPORT_BACK);
    if (pose) { const h = pose.hand, k = held ? re : 1; joint(foreM, gunM, h[0] * k, 0.012 + (h[1] - 0.012) * k, fz + (h[2] - fz) * k, h[3] * k, h[4] * k, h[5] * k); }
    else joint(foreM, gunM, 0, 0.012, fz, 0, 0, 0);
  }
  if (held) {
    const R = CARRY.wristR, L = CARRY.wristL, G = SHOULDER.wristR, H = SHOULDER.wristL;
    const at = (a, b, c) => { const v = a + (b - a) * ck; return v + (c - v) * re; };   // (given over to the reload's: GRIP_WRIST and the plain support hand)
    pt(gripM, at(G[0], R[0], GRIP_WRIST[0]), at(G[1], R[1], GRIP_WRIST[1]), at(G[2], R[2], GRIP_WRIST[2]), hwR);
    pt(foreM, at(H[0], L[0], -0.03), at(H[1], L[1], -0.06), at(H[2], L[2], 0.065), hwL);
    return { grip: gripM, fore: foreM, wristR: hwR, wristL: hwL, gun: gunM, frames: mixFrames(ck, re) };
  }
  pt(gripM, GRIP_WRIST[0], GRIP_WRIST[1], GRIP_WRIST[2], hwR);
  pt(foreM, -0.03, -0.06, 0.065, hwL);
  if (p.weapon === 3 && !(p.reloadP >= 0)) {   // the support hand's palm on the grip's left side, its fingers over the firing hand's
    foreM.set(gripM); pt(gripM, PISTOL_LEFT[0], PISTOL_LEFT[1], PISTOL_LEFT[2], hwL); pt(gripM, PISTOL_WRIST[0], PISTOL_WRIST[1], PISTOL_WRIST[2], hwR);
    return { grip: gripM, fore: foreM, wristR: hwR, wristL: hwL, gun: gunM, frames: PISTOL_FRAMES };
  }
  return { grip: gripM, fore: foreM, wristR: hwR, wristL: hwL, gun: gunM };
}

// a throw in first person (v.throwU 0..1 over ~0.55 s, v.throwWhat as E.THROW's): the left hand comes off the gun and
// drops out of view to the pouch, comes up with the thing in it (it's drawn from VM_THROW_SHOW, the hand out of sight:
// drawn from the start, it had appeared on the gun out of nothing), cocked back by the shoulder, then over and forward,
// letting go at VM_THROW_GO (the throw is predicted at the press: the world's grenade shows about then), following
// through low and back to the gun. In camera space: -z ahead.
export const VM_THROW = [[0, -0.1, -0.2, -0.3, 0.2], [0.08, -0.17, -0.42, -0.25, 0.6], [0.2, -0.27, -0.1, -0.24, 1.1], [0.34, -0.07, 0.02, -0.55, -0.1], [0.58, -0.05, -0.26, -0.5, -0.6], [1, -0.1, -0.2, -0.3, 0.2]];   // (u, x, y, z, pitch; cocked out by the left edge, not in front of the eye)
export const VM_THROW_HOLD = [0.025, -0.02, -0.03];   // (the thing in the hand, in its frame: in the cupped palm, the fingers round it - it had stood on the knuckles)
export const VM_THROW_SHOW = 0.07, VM_THROW_GO = 0.3;
const vmThrowM = mat4.create(), vmThrowS = mat4.create();
function vmThrow(w, v) {
  const u = v.throwU, K = VM_THROW;
  let i = 0; while (i < K.length - 2 && u > K[i + 1][0]) i++;
  const A = K[i], B = K[i + 1], t = Math.max(0, Math.min(1, (u - A[0]) / (B[0] - A[0]))), e = t * t * (3 - 2 * t);
  const x = A[1] + (B[1] - A[1]) * e, y = A[2] + (B[2] - A[2]) * e, z = A[3] + (B[3] - A[3]) * e, pi = A[4] + (B[4] - A[4]) * e;
  joint(vmThrowM, vmRoot, x, y, z, 0.3, pi, 0.6);
  const k = u < 0.1 ? u / 0.1 : u > 0.8 ? (1 - u) / 0.2 : 1;   // (off the gun and back onto it)
  for (let j = 0; j < 16; j++) foreM[j] += (vmThrowM[j] - foreM[j]) * k;
  if (u >= VM_THROW_SHOW && u < VM_THROW_GO) {   // fetched, still in the hand
    // (in the cupped fingers, on their palm side, showing over them from behind the hand; at life size: the meshes are
    // drawn half again over it so they read in flight)
    const H = VM_THROW_HOLD; mat4.compose(vmThrowS, H[0], H[1], H[2], 0, 0, 0, 0.7, 0.7, 0.7); mat4.multiply(tmp, foreM, vmThrowS);
    if (v.throwWhat === 3) kitMesh(w, tmp); else if (v.throwWhat === 4) smokeCanMesh(w, tmp); else grenadeMesh(w, tmp);
  }
}
export const VM_BODY = { landY: 0.5, landP: 1.4, lean: 0.36, wallZ: 0.1, wallX: 0.06, wallY: 0.0, wallP: 0.38, wallYaw: 0.4, wallRoll: 0.3 };
// first person on a long gun: the support hand on its front handle as the launcher's is on its foregrip (FP_GRIP's
// support frame, the wrist at `support` on `handle`'s frame - per primary [y, z] on the gun's axis, else its fore: the
// AR-7's hand stop; the PX-9's vertical grip and the angled ones are at their fore), the arm reaching up to it relaxed;
// the firing hand's wrist at `fire` on the grip (gripM; its frame characters.js FP_GRIP_LONG). (The support hand had
// been fitted round the handguard's side with frames and openings of its own: from the eye it reached across the gun
// or swung the elbow out, and the user found the foregrip hold looked right)
const FP_WRIST_R = [0.03, 0.05, 0.06];   // (the firing hand's wrist on the grip, the launcher's and the knife's: gripM)
export const FP_SUPPORT = { handle: { ar7: [0.01, -0.36] }, support: [-0.03, -0.06, 0.065], fire: [0.077, -0.0301, 0.0847] };
function writeViewModelMesh(w, v) {
  const t = TEAM[v.team] || TEAM[0];
  mat4.compose(vmRoot, v.camPos[0], v.camPos[1], v.camPos[2], v.yaw, v.pitch, 0, 1, 1, 1);
  const ads = v.ads, hip = 1 - ads;
  const bx = Math.sin(v.bob) * 0.012 * v.bobAmt * (1 - ads * 0.8), by = -Math.abs(Math.cos(v.bob)) * 0.011 * v.bobAmt * (1 - ads * 0.8);
  let ox = 0.13 * hip + bx + v.sway[0] * 0.6, oy = -0.14 * hip - 0.083 * ads + by + v.sway[1] * 0.6, oz = -0.48 * hip - 0.27 * ads + v.recoil * 0.06;
  let yaw = v.sway[0] * 1.5 + v.sprint * 0.55, pitch = v.recoil * 0.25 - v.sprint * 0.35 + v.sway[1] * 1.2, roll = v.sprint * 0.35;
  if (v.weapon === 1) { oy = -0.17 * hip - 0.09 * ads + by; ox = 0.2 * hip + 0.03 * ads + bx; }
  if (v.weapon === 3) {   // the pistol: out at arm's length, low and a little right at the hip; aimed, its sights on the eye (y = 0.03, times PISTOL_SCALE)
    ox = 0.13 * hip + bx + v.sway[0] * 0.5; oy = -0.16 * hip - 0.03 * PISTOL_SCALE * ads + by + v.sway[1] * 0.5; oz = -0.56 * hip - 0.56 * ads + v.recoil * 0.05;
    yaw += 0.12 * hip; pitch += v.recoil * 0.35;   // (at the hip the muzzle turned in a little, its side to the eye; a pistol's muzzle flips up)
  }
  let magDrop = 0, pose = null;
  if (v.reload >= 0 && (v.weapon === 0 || v.weapon === 3)) {   // a primary or the pistol: the full reload (reloadPose, its weapon's keys)
    const P0 = PRIMARIES[v.prim || 0] || PRIMARIES[0], hz = v.skinArms ? FP_SUPPORT.handle[P0.id]?.[1] : undefined;   // (the reload starts and ends with the support hand where it rests: on the handle in first person)
    pose = reloadPose(v.reload, reloadKeys(v.weapon, v.prim || 0, !!v.tactical), v.weapon === 0 ? hz ?? P0.fore : null);
    const g = pose.gun;
    ox += g[0]; oy += g[1]; oz += g[2]; yaw += g[3]; pitch += g[4]; roll += g[5];
  } else if (v.reload >= 0) {
    const r = v.reload, e = Math.sin(Math.min(1, r) * Math.PI);
    roll += e * 0.6; pitch -= e * 0.25; oy -= e * 0.05;
    magDrop = rifleMagazineDrop(r);
  }
  // sprinting: each weapon carried its own way - a long gun across the chest, swinging with the stride; the pistol
  // up at high ready, muzzle skyward; the launcher back on the shoulder (the defaults above are the long gun's)
  if (v.sprint > 0.01) {
    const sp = v.sprint, sb = Math.sin(v.bob), cb = Math.cos(v.bob * 2);
    if (v.weapon === 3) { yaw -= sp * 0.45; pitch += sp * 1.25; roll -= sp * 0.3; oy += sp * 0.02; ox -= sp * 0.05; oz += sp * 0.12; }
    else if (v.weapon === 1) { yaw -= sp * 0.4; pitch += sp * 0.5; roll -= sp * 0.25; oy += sp * 0.05; oz += sp * 0.08; }
    yaw += sb * 0.07 * sp; roll += sb * 0.06 * sp; oy += cb * 0.008 * sp; ox += sb * 0.012 * sp;
  }
  // a weapon put away and the next drawn (v.stowK 0 ready .. 1 out of sight, v.stowW the weapon it applies to): each
  // its own way - a long gun dropped away low right, rolling; the pistol down to the hip, muzzle down; the launcher
  // swung back up over the shoulder; the knife down and in. Drawing settles with a small overshoot. The other dips
  // (the wrench, a wall vaulted, a kit thrown) are the long gun's.
  const sk = Math.max(v.stowK || 0, v.switchT || 0), sW = v.stowK ? v.stowW : 0;
  if (sk > 0) {
    const settle = v.drawing ? Math.sin(Math.PI * Math.min(1, sk * 2.2)) * (1 - sk) * 0.12 : 0;
    if (sW === 3) { oy -= sk * 0.34; ox += sk * 0.05; oz += sk * 0.12; pitch -= sk * 1.35 - settle; roll += sk * 0.2; }
    else if (sW === 1) { oy += sk * 0.08; ox += sk * 0.12; oz += sk * 0.3; pitch += sk * 0.7 + settle; roll -= sk * 0.45; yaw -= sk * 0.2; }
    else { oy -= sk * 0.32; ox += sk * 0.08; pitch -= sk * 0.9 - settle; roll += sk * 0.6; yaw += sk * 0.25; }
  }
  oy -= v.sprint * 0.04;
  // the body in the hands (VM_BODY): a landing's dip (v.land < 0, a spring: the gun drops and tips down, then comes
  // back), leaning (v.lean -1..1: the gun canted with the head as the view rolls, and a little more into the lean), and
  // a wall close ahead (v.wall 0..1: drawn back and turned aside, the muzzle up and out to the right, not through it;
  // straight up, the support forearm filled the view, and muzzle down the stock rose into the middle of it)
  if (v.land) { oy += v.land * VM_BODY.landY; pitch += v.land * VM_BODY.landP; }
  if (v.lean) roll -= v.lean * VM_BODY.lean;   // (the view's roll tips its up toward the lean, a weapon's roll the other way: renderer.js / mat4.compose)
  if (v.wall > 0.001) { const k = v.wall * v.wall * (3 - 2 * v.wall); oz += k * VM_BODY.wallZ; ox += k * VM_BODY.wallX; oy -= k * VM_BODY.wallY; pitch += k * VM_BODY.wallP; yaw -= k * VM_BODY.wallYaw; roll -= k * VM_BODY.wallRoll; }
  if (v.tool >= 0) {   // an engineer at work (main.js: the gun dipped out first, then the wrench comes up)
    // the wrench held as the knife is, low right, turned to and fro on a bolt ahead; the left hand braced beside it
    const d = v.toolDip || 0, sw = Math.sin(v.tool * Math.PI * 2), pull = Math.max(0, sw);
    joint(gripM, vmRoot, 0.12 + bx + sw * 0.03, -0.21 + by - d * 0.25 + sw * 0.02, -0.4 - pull * 0.04, 0.45 + sw * 0.35, -HALF_PI + 0.4 - d * 0.6, -0.5 + sw * 0.3);
    wrench(w, gripM);
    joint(foreM, vmRoot, -0.2 + bx, -0.27 + by - d * 0.25, -0.44, -0.3, -0.35, 0.6);
    pt(gripM, 0.03, 0.05, 0.06, vmWR); pt(foreM, -0.03, -0.06, 0.065, vmWL);
    vmGun.set(gripM);   // (the muzzle and its flash are never asked for while the tools are out)
    if (v.skinArms) { v.hands = { grip: gripM, fore: foreM, wristR: vmWR, wristL: vmWL }; return vmGun; }
    w.box(gripM, 0, 0, 0, 1, 1, 1, GLOVE, MAT.CLOTH, MESH.hand_grip);
    w.box(foreM, 0, 0, 0, 1, 1, 1, GLOVE, MAT.CLOTH, MESH.hand_fore);
    return vmGun;
  }
  joint(vmGun, vmRoot, ox, oy, oz, yaw, pitch, roll);
  const G = vmGun;
  let rElbow, lElbow;
  if (v.weapon === 2) {
    // knife: right hand only, held low right; a stab drives it forward and toward the centre
    const st = v.stab || 0, thrust = Math.sin(Math.min(1, (1 - st) * 1.6) * Math.PI) * (st > 0 ? 1 : 0);
    const kd = sk > 0 && (!v.stowK || sW === 2) ? sk : 0;   // (drawn or put away: up from low in)
    joint(gripM, vmRoot, 0.15 - thrust * 0.1 + bx - kd * 0.06, -0.2 + thrust * 0.07 + by - kd * 0.3, -0.36 - thrust * 0.3 + kd * 0.08, 0.25 - thrust * 0.2 + yaw * 0.5, -HALF_PI + 0.55 + thrust * 0.25 + pitch * 0.5 + kd * 0.8, -0.3 + roll * 0.5);
    knife(w, gripM);
    knifeHand(gripM);
    if (v.skinArms) {   // the left hand stays down out of view
      v.hands = { grip: gripM, fore: null, wristR: pt(gripM, 0.03, 0.05, 0.06, [0, 0, 0]), wristL: null };
      return gripM;
    }
    w.box(gripM, 0, 0, 0, 1, 1, 1, GLOVE, MAT.CLOTH, MESH.hand_grip);
    pt(gripM, 0.03, 0.05, 0.06, wH); pt(vmRoot, 0.28, -0.42, 0.05, wE);
    mlimb(w, ID, wH[0], wH[1], wH[2], wE[0], wE[1], wE[2], 0.05, 0.04, t.cloth, MAT.CAMO, MESH.farm);
    return gripM;
  } else if (v.weapon === 1) {
    joint(tmp, G, 0, 0, -0.05, 0, 0, 0);
    launcherMesh(w, tmp, 0.86, v.hasRocket);
    joint(gripM, G, 0, -0.095, -0.06, 0, -0.2, 0);
    joint(foreM, G, 0, -0.035, -0.27, 0, 0, 0);
    rElbow = [0.1, -0.26, 0.36]; lElbow = [-0.16, -0.27, 0.0];
  } else if (v.weapon === 3) {
    pistolMesh(w, G, magDrop, pose);
    rElbow = [0.06, -0.22, 0.34]; lElbow = [-0.14, -0.24, 0.3];
  } else {
    const P = PRIMARIES[v.prim || 0] || PRIMARIES[0], W = primaryWith(v.prim || 0, v.att || 0);
    rifleMesh(w, G, magDrop, pose, v.prim || 0, ads > 0.35, v.att || 0);
    if (v.glass) opticGlass(v.glass, G, v.prim || 0, v.att || 0, ads > 0.35);
    if ((W.zoom ?? 0.62) > 0.5) w.box(G, 0, 0.083, W.optic?.id === 'reflex' ? -0.044 : -0.03, 0.0045, 0.0045, 0.002, [5, 0.25, 0.1], MAT.EMISSIVE, SPH); // the reticle dot in a holo's or reflex's window (a scope has its own: main.js)
    if (pose) { const h = pose.hand; joint(foreM, G, h[0], h[1], h[2], h[3], h[4], h[5]); }
    else joint(foreM, G, 0, 0.01, P.fore, 0, 0, 0);
    const lh = pose ? Math.min(1, Math.max(0, -pose.hand[1] / 0.4)) : 0;
    rElbow = [0.085, -0.21, 0.4]; lElbow = [-0.1 + (pose ? pose.hand[0] : 0), -0.42 - lh * 0.15, -0.02 + lh * 0.12];
  }
  // (a long gun's support hand on its front handle - set before the throw, which carries the hand off it and back: set
  // after, it had put the hand back on the gun every frame, and the grenade flew up on the left alone)
  const handle = v.skinArms && v.weapon === 0 && !pose && FP_SUPPORT.handle[(PRIMARIES[v.prim || 0] || PRIMARIES[0]).id];
  if (handle) joint(foreM, G, 0, handle[0], handle[1], 0, 0, 0);
  if (v.throwU >= 0 && v.throwU < 1) vmThrow(w, v);   // the left hand off the gun, lobbing (grenade, smoke, kit)
  if (v.skinArms && v.weapon === 3) {   // the pistol: the right hand on its grip as third person fits it (PISTOL_FRAMES), the left too unless it's reloading or throwing
    const wristR = pt(gripM, PISTOL_FP.wrist[0], PISTOL_FP.wrist[1], PISTOL_FP.wrist[2], [0, 0, 0]);
    if (!pose && !(v.throwU >= 0 && v.throwU < 1)) v.hands = { grip: gripM, fore: gripM, wristR, wristL: pt(gripM, PISTOL_FP.left[0], PISTOL_FP.left[1], PISTOL_FP.left[2], [0, 0, 0]), reach: 1, throwU: v.throwU, frames: PISTOL_FRAMES };
    else v.hands = { grip: gripM, fore: foreM, wristR, wristL: pt(foreM, -0.03, -0.06, 0.065, [0, 0, 0]), reach: 1, throwU: v.throwU, frames: { r: PISTOL_FRAMES.r } };   // (the left hand the reload's or the throw's own, characters.js GRIP_L)
    return vmGun;
  }
  if (v.skinArms) {   // the character's own arms reach these grips (main.js poses them by IK)
    const long = v.weapon === 0;   // (long: the firing hand's hold, through a reload too - it stays on the grip; the support hand's handle: above)
    const wl = FP_SUPPORT.support, wf = long ? FP_SUPPORT.fire : FP_WRIST_R;
    v.hands = { grip: gripM, fore: foreM, wristR: pt(gripM, wf[0], wf[1], wf[2], [0, 0, 0]), wristL: pt(foreM, wl[0], wl[1], wl[2], [0, 0, 0]), reach: v.weapon === 3 ? 1 : 0, throwU: v.throwU, long, ads: v.ads || 0 };   // (reach: the pistol, held at arm's length; throwU: the left hand's lob)
    return vmGun;
  }
  w.box(gripM, 0, 0, 0, 1, 1, 1, GLOVE, MAT.CLOTH, MESH.hand_grip);
  w.box(foreM, 0, 0, 0, 1, 1, 1, GLOVE, MAT.CLOTH, MESH.hand_fore);
  // forearms from the gloves' cuffs back to fixed elbow points (off-screen)
  pt(gripM, 0.03, 0.05, 0.06, wH); pt(G, rElbow[0], rElbow[1], rElbow[2], wE);
  mlimb(w, ID, wH[0], wH[1], wH[2], wE[0], wE[1], wE[2], 0.05, 0.04, t.cloth, MAT.CAMO, MESH.farm);
  pt(foreM, -0.03, -0.06, 0.065, wH); pt(G, lElbow[0], lElbow[1], lElbow[2], wE);
  mlimb(w, ID, wH[0], wH[1], wH[2], wE[0], wE[1], wE[2], 0.05, 0.04, t.cloth, MAT.CAMO, MESH.farm);
  const wx = wH[0] + (wE[0] - wH[0]) * 0.1, wy = wH[1] + (wE[1] - wH[1]) * 0.1, wz = wH[2] + (wE[2] - wH[2]) * 0.1;
  seg(w, ID, wH[0], wH[1], wH[2], wx, wy, wz, 0.036, 0.036, GUN, MAT.RUBBER, CYL);                   // watch
  return vmGun;
}

// road wheel / tyre with a Blender hub (far off, their far meshes: cheaper than the 120-triangle cylinders far wheels
// used to be - tyre_l2 98 triangles, hub_l2 76)
function meshWheel(w, parent, x, y, z, steer, spin, dia, width, tyre, tyreMat, hub, hubMat, tread) {
  joint(vSub, parent, x, y, z, HALF_PI + steer, 0, spin);
  if (tread) w.box(vSub, 0, 0, 0, dia, dia, width, tyre, tyreMat, lm('tyre'));
  else w.box(vSub, 0, 0, 0, dia, dia, width, tyre, tyreMat, CYL);
  w.box(vSub, 0, 0, 0, dia * 0.6, dia * 0.6, width * 0.98, hub, hubMat, lm('hub'));
}

// ---- tank tracks: every link is placed along the closed path round the road wheels, sprocket and idler ----
// path in the hull's side plane (z, y): bottom run -> last road wheel -> drive sprocket (rear) -> top run -> idler -> first road wheel
function trackPath(C) {   // C: the circles the track wraps, in order: [z, y, radius to the link's centre]
  const n = C.length, psi = [];
  for (let i = 0; i < n; i++) {     // direction of the straight run from circle i to the next (as the angle of travel)
    const a = C[i], b = C[(i + 1) % n], dz = b[0] - a[0], dy = b[1] - a[1], d = Math.hypot(dz, dy);
    let p = Math.atan2(dy, dz) + Math.asin((a[2] - b[2]) / d);
    while (i > 0 && p < psi[i - 1]) p += Math.PI * 2;
    psi.push(p);
  }
  const out = (p) => [Math.sin(p), -Math.cos(p)], segs = [];
  let len = 0;
  for (let i = 0; i < n; i++) {
    const a = C[i], b = C[(i + 1) % n], o = out(psi[i]);
    const p0 = [a[0] + a[2] * o[0], a[1] + a[2] * o[1]], p1 = [b[0] + b[2] * o[0], b[1] + b[2] * o[1]];
    const L = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
    segs.push({ line: true, s0: len, len: L, p0, p1, psi: psi[i] }); len += L;
    const pin = psi[i], pout = psi[(i + 1) % n] + (i === n - 1 ? Math.PI * 2 : 0), La = b[2] * (pout - pin);   // then round the next circle
    segs.push({ line: false, s0: len, len: La, c: b, pin, pout }); len += La;
  }
  const count = Math.round(len / 0.158);
  return { segs, len, count, pitch: len / count };
}
// the track's links, laid along its path and moved by the wheels' turn (s): in a vehicle's near and middle bands (plain
// runs in the far one), 42 triangles a link; their shadows from tank_link_l2, one box
function trackLinks(w, parent, TRACK_PATH, x, s, col, mat, shape = MESH.tank_link, info = 0) {
  let k = 0;
  const b = w.bucket(shape), d = fitBucket(b, b.n + TRACK_PATH.count).data, p = parent;
  const p0 = p[0], p1 = p[1], p2 = p[2], p4 = p[4], p5 = p[5], p6 = p[6], p8 = p[8], p9 = p[9], p10 = p[10];
  const ox = p0 * x + p[12], oy = p1 * x + p[13], oz = p2 * x + p[14];   // (the track's own x carried through once)
  s = ((s % TRACK_PATH.pitch) + TRACK_PATH.pitch) % TRACK_PATH.pitch;
  for (let i = 0; i < TRACK_PATH.count; i++, s += TRACK_PATH.pitch) {
    while (k < TRACK_PATH.segs.length - 1 && s > TRACK_PATH.segs[k].s0 + TRACK_PATH.segs[k].len) k++;
    const g = TRACK_PATH.segs[k], t = Math.min(1, (s - g.s0) / g.len);
    let z, y, psi;
    if (g.line) { z = g.p0[0] + (g.p1[0] - g.p0[0]) * t; y = g.p0[1] + (g.p1[1] - g.p0[1]) * t; psi = g.psi; }
    else { psi = g.pin + (g.pout - g.pin) * t; z = g.c[0] + g.c[2] * Math.sin(psi); y = g.c[1] - g.c[2] * Math.cos(psi); }
    // neighbouring links overlap round the wheels with their sides in one plane, which z-fights: every other link is
    // a few millimetres wider (and the odd one out of an odd count halfway), so no two neighbours share a side plane
    const wx = (i & 1) ? 1.012 : (i === TRACK_PATH.count - 1 && i > 0) ? 1.006 : 1;
    // parent * T(x, y, z) * Rx(-psi) * S(wx, 1, 1), written straight into the instance (the link itself in both bands:
    // its _l2 is the shadow pass's): a turn about X alone is one cos and one sin - composing it in full, then the
    // product, then box's own compose and product, had been ~25 trig calls and two 64-multiply products a link, ~160
    // links a tank, every frame for each crewed or moving tank and IFV near enough
    if (b.n >= b.cap) break;
    const c = Math.cos(psi), sn = Math.sin(psi), o = b.n * BOX_STRIDE;
    d[o] = p0 * wx; d[o + 1] = p1 * wx; d[o + 2] = p2 * wx; d[o + 3] = 0;
    d[o + 4] = p4 * c - p8 * sn; d[o + 5] = p5 * c - p9 * sn; d[o + 6] = p6 * c - p10 * sn; d[o + 7] = 0;
    d[o + 8] = p4 * sn + p8 * c; d[o + 9] = p5 * sn + p9 * c; d[o + 10] = p6 * sn + p10 * c; d[o + 11] = info;
    d[o + 12] = ox + p4 * y + p8 * z; d[o + 13] = oy + p5 * y + p9 * z; d[o + 14] = oz + p6 * y + p10 * z; d[o + 15] = 1;
    d[o + 16] = col[0]; d[o + 17] = col[1]; d[o + 18] = col[2]; d[o + 19] = mat;
    b.n++;
  }
}
// ---- the newer vehicles (docs/aaa-plan.md Stage 3; build_apc / build_aa / build_transport / build_emplacements in
// build_models.py): each team's own variant like the others' (variant()), drawn from their meshes once those have
// loaded, plain boxes until then
// (sheet: the mesh prefix of the one modelled in full, as the tanks' (writeSheetTank); bands: its team stripes - x out to
// their face, y, z, height, length, how deep - each on a flat plate; whips: the aerials - their foot, length and lean
// about Z, short enough that a pennant stays under the gunner's line of aim, 1.7 m over the gun)
const APCS = [
  { p: 'apc', sheet: 'ifv', track: 1.35, belt: 0.5, wheels: 6, w0: -2.1, dw: 0.84, wy: 0.36, wd: 0.62, idler: [-2.7, 0.62, 0.54], sprocket: [2.7, 0.62], roll: 0.66 / 0.62, bands: [[0.708, 0.19, 0.18, 0.1, 0.4, 0.075], [-1.036, 0.36, 0.2, 0.1, 0.4, 0.012]], whips: [[-0.42, 0.55, 0.66, 0.95, 0], [0.44, 0.55, 0.66, 0.75, 0]],
    path: trackPath([[-2.1, 0.36, 0.34], [2.1, 0.36, 0.34], [2.7, 0.62, 0.33], [-2.7, 0.62, 0.3]]) },
  { p: 'apcb', sheet: 'ifvb', track: 1.35, belt: 0.5, wheels: 6, w0: -2.1, dw: 0.84, wy: 0.36, wd: 0.62, idler: [-2.7, 0.62, 0.54], sprocket: [2.7, 0.62], roll: 0.66 / 0.62, bands: [[0.716, 0.25, 0.2, 0.1, 0.38, 0.012], [-0.716, 0.25, 0.2, 0.1, 0.38, 0.012]], whips: [[-0.25, 0.41, 0.86, 1, 0]],
    path: trackPath([[-2.1, 0.36, 0.34], [2.1, 0.36, 0.34], [2.7, 0.62, 0.33], [-2.7, 0.62, 0.3]]) },
];
const AAS = [   // (their aerials lean out of the turning radar's way)
  { p: 'aa', sheet: 'flak', bands: [[1.181, 0.45, 1.0, 0.12, 0.4, 0.012], [-1.181, 0.45, 1.0, 0.12, 0.4, 0.012]], whips: [[-0.75, 1.1, 1.13, 1.2, 0.5], [0.75, 1.1, 1.13, 1.2, -0.5]] },
  { p: 'aab', sheet: 'flakb', bands: [[1.076, 0.43, 0.94, 0.1, 0.5, 0.012], [-1.076, 0.43, 0.94, 0.1, 0.5, 0.012]], whips: [[-0.46, 0.975, 1.15, 1.2, 0.45]] },
];
// (sheet: the mesh prefix of the one modelled in full, both makes on one texture sheet, as the helicopters' (writeSheetTank
// says how): a mesh a joint - body, ramp - with everything on it but the windows, the hub and the blade the same for both)
const THELIS = [{ p: 'theli', sheet: 'hc' }, { p: 'thelib', sheet: 'hcb' }];
// the HC-40's points (build_models.py HC_*, body space: -Z forward): its rotor heads, the ramp's hinge and length, the
// ramp's angles (down on the ground, level, shut: compose's pitch about the hinge, + lowers its end) and the ramp gun's
// pivot in the ramp's frame
export const HC = { hubF: [0, 3.75, -4.9], hubR: [0, 4.85, 5.2], ramp: [0, 1.05, 4.4], rampLen: 2.2, down: 0.5, level: 0, shut: -0.646, rampGun: [0, 0.95, 1.35] };
// THELI_DOOR: a transport door gun's pivot (x out each side). At its door gunner's shot height (seatMuzzle: the seat's
// place 0.25 m up, VDEF seats 1-2) and out in the doorway, so its spade grips, 0.5 m behind the pivot, are 0.15 m in front of
// him at his chest; it had pivoted at 1.18 m, 0.6 m over his feet, and his arms hung straight down to grips at his knees
export const APC_TURRET = [0, 1.75, -0.7], AA_RADAR = [0, 1.35, 1.0], THELI_DOOR = [1.6, 2.0, -3.95];
const pick = (list, v, part) => ((v.make ?? v.team) === 1 && MESH[kn(list[1].p, part)] !== undefined ? list[1] : list[0]);
function writeNewVehicle(w, v, paint, A, band, dead) {
  const R = vRoot, steelM = dead ? A : MAT.METAL, rubM = dead ? A : MAT.RUBBER;
  const has = (n) => MESH[n] !== undefined;
  if (v.type === 5) {   // IFV-6 APC: its own hull on the tank's running gear (6 road wheels a side), a small turret
    const K = pick(APCS, v, '_hull'), M = (n) => lm(kn(K.p, n));
    if (MESH[kn(K.sheet, '_hull')] !== undefined && !globalThis.BF?.oldIfv) { writeSheetIfv(w, v, K, paint, A, band, dead); return; }   // (BF.oldIfv = true: the one before, to compare)
    if (has(kn(K.p, '_hull'))) { w.box(R, 0, 0, 0, 1, 1, 1, paint, A, M('_hull')); w.box(R, 0, 0, 0, 1, 1, 1, DARK, steelM, M('_hull_gear')); if (!FAR && has(kn(K.p, '_lamps'))) w.box(R, 0, 0, 0, 1, 1, 1, !dead && v.lights ? LAMP : dead ? DARK : LENS, !dead && v.lights ? MAT.EMISSIVE : dead ? A : MAT.GLASS, M('_lamps')); }
    else w.box(R, 0, 1.1, 0, 2.7, 1.3, 6.0, paint, A);
    const trk = dead ? DARK : TRACKC, wheelC = dead ? DARK : C_OLIVE, s = -v.wheel * 0.3;
    for (const sx of SIDES) {
      for (let k = 0; k < 6; k++) tankWheel(w, R, sx * 1.35, 0.36, -2.1 + k * 0.84, sx, v.wheel * 0.66 / 0.62, 0.62, 0.45, wheelC, steelM, dead ? DARK : RUBBER, rubM, 'tank_wheel');
      tankWheel(w, R, sx * 1.35, 0.62, -2.7, sx, v.wheel, 0.6, 0.45, wheelC, steelM, dead ? DARK : RUBBER, rubM, 'tank_wheel');
      tankWheel(w, R, sx * 1.35, 0.62, 2.7, sx, v.wheel, 0.66, 0.47, dead ? DARK : STEEL, steelM, DARK, steelM, 'tank_sprocket');
      if (LODK > 1 || MESH.tank_link === undefined) { w.box(R, sx * 1.35, 0.96, 0, 0.55, 0.06, 5.4, trk, steelM); w.box(R, sx * 1.35, 0.03, 0, 0.55, 0.06, 4.6, trk, steelM); }
      else trackLinks(w, R, K.path, sx * 1.35, s, trk, steelM);
    }
    joint(vTur, R, APC_TURRET[0], dead ? 1.9 : APC_TURRET[1], APC_TURRET[2], v.turret - v.yaw + (dead ? 0.5 : 0), 0, dead ? 0.2 : 0);
    if (has(kn(K.p, '_turret'))) { w.box(vTur, 0, 0, 0, 1, 1, 1, paint, A, M('_turret')); w.box(vTur, 0, 0, 0, 1, 1, 1, DARK, steelM, M('_turret_gear')); }
    else w.box(vTur, 0, 0.3, 0, 1.3, 0.6, 1.6, paint, A);
    for (const sx of SIDES) w.box(vTur, sx * 0.66, 0.32, 0.2, 0.012, 0.12, 0.5, dead ? DARK : band, dead ? A : MAT.CLOTH);   // team stripe
    joint(vGun, vTur, 0, 0.35, -0.8, 0, dead ? -0.1 : v.gun, 0);
    if (has(kn(K.p, '_gun'))) w.box(vGun, 0, 0, v.recoil * 0.12, 1, 1, 1, DARK, steelM, M('_gun'));
    else w.box(vGun, 0, 0, -1.1, 0.08, 0.08, 2.2, DARK, steelM, CYL);
    return;
  }
  if (v.type === 6) {   // FLAK-2 AA: the tank's hull and running gear under a twin-gun radar turret
    const T = variant(TANKS, v), K = pick(AAS, v, '_turret'), M = (n) => lm(kn(K.p, n)), full = MESH[kn(K.sheet, '_turret')] !== undefined && !globalThis.BF?.oldFlak;   // (BF.oldFlak = true: the one before, to compare)
    if (full && MESH[kn(T.sheet, '_hull')] !== undefined && MESH[kn(T.sheet, '_link')] !== undefined) sheetChassis(w, v, T, paint, A, dead, sheetInfo(v));
    else tankChassis(w, v, T, paint, A, dead);
    tankTurretAt(v, dead);
    if (full) { writeSheetFlak(w, v, K, paint, A, band, dead); return; }
    if (has(kn(K.p, '_turret'))) { w.box(vTur, 0, 0, 0, 1, 1, 1, paint, A, M('_turret')); w.box(vTur, 0, 0, 0, 1, 1, 1, DARK, steelM, M('_turret_gear')); }
    else w.box(vTur, 0, 0.55, 0, 2.2, 1.1, 2.6, paint, A);
    for (const sx of SIDES) w.box(vTur, sx * 0.96, 0.6, 0.5, 0.012, 0.14, 0.6, dead ? DARK : band, dead ? A : MAT.CLOTH);   // team stripe
    joint(vGun, vTur, 0, 0.6, -0.3, 0, dead ? -0.05 : v.gun, 0);
    if (has(kn(K.p, '_gun'))) w.box(vGun, 0, 0, 0, 1, 1, 1, DARK, steelM, M('_gun'));
    else for (const sx of SIDES) w.box(vGun, sx * 1.15, 0, -1.45, 0.07, 0.07, 2.9, DARK, steelM, CYL);
    joint(vPart, vTur, AA_RADAR[0], AA_RADAR[1], AA_RADAR[2], dead ? 0.4 : v.radar || 0, 0, 0);
    if (has(kn(K.p, '_radar'))) w.box(vPart, 0, 0, 0, 1, 1, 1, DARK, steelM, M('_radar'));
    return;
  }
  if (v.type === 14) {   // a hill bunker's heavy flak: an armoured turret on a collar on the pillbox's roof, a long 88 mm gun; its gunner's post inside, under it
    const K = HFLAKS[(v.make ?? v.team) === 1 ? 1 : 0];
    if (MESH[kn(K.sheet, '_turret')] !== undefined && !globalThis.BF?.oldFlak) { writeSheetHflak(w, v, K, paint, A, band, dead); return; }
    const conc = dead ? DARK : [0.42, 0.41, 0.38], cm = dead ? A : MAT.CONCRETE, arm = dead ? DARK : paint, r = dead ? 0 : (v.recoil || 0) * 0.55;
    joint(vPart, R, 0, 0, 0, 0, -Math.PI / 2, 0);   // (local Z up: the round parts)
    w.box(vPart, 0, 0, 0.13, 3.1, 3.1, 0.26, conc, cm, CYL);   // the collar
    w.box(vPart, 0, 0, 0.32, 2.75, 2.75, 0.12, DARK, steelM, CYL);   // the race
    // the post in the pillbox under it: a column floor to ceiling, the periscope's head turning with the turret, its handles
    const P = [1.6, -3.25, 0];   // (VDEF[14].seats[0].pos)
    w.box(R, P[0], P[1] + 1.25, 0, 0.13, 2.5, 0.13, DARK, steelM);
    joint(vSub, R, P[0], P[1] + 1.32, 0, v.turret - v.yaw, 0, 0);
    w.box(vSub, 0, 0, 0, 0.3, 0.34, 0.36, DARK, steelM);
    for (const sx of SIDES) { w.box(vSub, sx * 0.07, 0.05, -0.2, 0.06, 0.06, 0.06, [0.05, 0.05, 0.05], steelM, CYL); w.box(vSub, sx * 0.2, -0.02, -0.24, 0.04, 0.04, 0.16, [0.12, 0.1, 0.08], rubM, CYL); w.box(vSub, sx * 0.17, -0.02, -0.12, 0.1, 0.03, 0.03, DARK, steelM); }
    // the turret: a drum under a shallow dome, a mantlet ahead, a cupola and periscope, the side's stripe
    joint(vTur, R, 0, dead ? 0.55 : 0.38, 0, v.turret - v.yaw + (dead ? 0.5 : 0), 0, dead ? 0.15 : 0);
    joint(vPart, vTur, 0, 0, 0, 0, -Math.PI / 2, 0);
    w.box(vPart, 0, 0, 0.55, 2.75, 2.75, 1.1, arm, A, CYL);
    w.box(vPart, 0, 0, 1.32, 2.6, 2.6, 0.45, arm, A, DOME);
    w.box(vPart, 0.55, -0.5, 1.6, 0.6, 0.6, 0.35, arm, A, CYL);   // the cupola
    w.box(vTur, 0, 0.72, -1.3, 1.15, 0.95, 0.42, arm, A);   // the mantlet
    if (!FAR) {
      w.box(vTur, 0.55, 1.85, 0.5, 0.2, 0.14, 0.24, DARK, steelM);
      for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4; w.box(vTur, Math.cos(a) * 1.39, 0.12, Math.sin(a) * 1.39, 0.08, 0.08, 0.08, DARK, steelM); }   // (bolts round its foot)
    }
    for (const sx of SIDES) w.box(vTur, sx * 1.37, 0.8, 0.25, 0.012, 0.18, 0.8, dead ? DARK : band, dead ? A : MAT.CLOTH);   // team stripe
    // the gun: cradle, recuperator over it, the long barrel and its muzzle brake (recoiling)
    joint(vGun, vTur, 0, 1.3 - 0.38, -0.25, 0, dead ? -0.02 : v.gun, 0);
    w.box(vGun, 0, 0, -0.7 + r, 0.44, 0.44, 1.3, DARK, steelM, CYL);
    w.box(vGun, 0, 0.29, -1.1 + r, 0.17, 0.15, 1.5, DARK, steelM, CYL);
    w.box(vGun, 0, 0, -3.2 + r, 0.2, 0.2, 4.9, DARK, steelM, CYL);
    w.box(vGun, 0, 0, -5.45 + r, 0.3, 0.3, 0.34, DARK, steelM, CYL);
    return;
  }
  if (v.type === 13) {   // a strike round's bunker gun: the FLAK-2's turret on a concrete pedestal in its pit
    const conc = dead ? DARK : [0.42, 0.41, 0.38], cm = dead ? A : MAT.CONCRETE;
    w.box(R, 0, 0.45, 0, 1.9, 0.9, 1.9, conc, cm);
    w.box(R, 0, 0.98, 0, 1.5, 0.16, 1.5, DARK, steelM);   // the ring
    const K = pick(AAS, v, '_turret'), M = (n) => lm(kn(K.p, n));
    joint(vTur, R, 0, dead ? 1.6 : 1.15, 0, v.turret - v.yaw + (dead ? 0.6 : 0), 0, dead ? 0.3 : 0);
    if (MESH[kn(K.sheet, '_turret')] !== undefined && !globalThis.BF?.oldFlak) { writeSheetFlak(w, v, K, paint, A, band, dead); return; }
    if (has(kn(K.p, '_turret'))) { w.box(vTur, 0, 0, 0, 1, 1, 1, paint, A, M('_turret')); w.box(vTur, 0, 0, 0, 1, 1, 1, DARK, steelM, M('_turret_gear')); }
    else w.box(vTur, 0, 0.55, 0, 2.2, 1.1, 2.6, paint, A);
    for (const sx of SIDES) w.box(vTur, sx * 0.96, 0.6, 0.5, 0.012, 0.14, 0.6, dead ? DARK : band, dead ? A : MAT.CLOTH);   // team stripe
    joint(vGun, vTur, 0, 0.6, -0.3, 0, dead ? -0.05 : v.gun, 0);
    if (has(kn(K.p, '_gun'))) w.box(vGun, 0, 0, 0, 1, 1, 1, DARK, steelM, M('_gun'));
    else for (const sx of SIDES) w.box(vGun, sx * 1.15, 0, -1.45, 0.07, 0.07, 2.9, DARK, steelM, CYL);
    joint(vPart, vTur, AA_RADAR[0], AA_RADAR[1], AA_RADAR[2], dead ? 0.4 : v.radar || 0, 0, 0);
    if (has(kn(K.p, '_radar'))) w.box(vPart, 0, 0, 0, 1, 1, 1, DARK, steelM, M('_radar'));
    return;
  }
  if (v.type === 7) {   // HC-40 transport: its body, the loading ramp on its hinge, two rotor heads turning opposite ways, three guns
    const K = pick(THELIS, v, '_body'), M = (n) => lm(kn(K.p, n)), metal = dead ? A : MAT.METAL;
    const S = MESH[kn(K.sheet, '_body')] !== undefined && MESH.hc_hub !== undefined && !globalThis.BF?.oldTheli, info = S ? sheetInfo(v) : 0;   // (BF.oldTheli = true: the one before, to compare)
    if (S) {
      w.box(R, 0, 0, 0, 1, 1, 1, paint, A, lm(kn(K.sheet, '_body')), 0, 0, info);
      w.box(R, 0, 0, 0, 1, 1, 1, dead ? DARK : GLASSC, dead ? A : MAT.GLASS, lm(kn(K.sheet, '_glass')));
    } else if (has(kn(K.p, '_body'))) {
      w.box(R, 0, 0, 0, 1, 1, 1, paint, A, M('_body'));
      w.box(R, 0, 0, 0, 1, 1, 1, DARK, metal, M('_gear'));
      w.box(R, 0, 0, 0, 1, 1, 1, dead ? DARK : GLASSC, dead ? A : MAT.GLASS, M('_glass'));
      if (!FAR) w.box(R, 0, 0, 0, 1, 1, 1, dead ? DARK : C_CABIN, dead ? A : MAT.CLOTH, M('_cabin'));
    } else { w.box(R, 0, 1.85, -0.3, 2.9, 2.5, 13.4, paint, A); w.box(R, 0, 3.8, 5.0, 1.2, 1.8, 3.0, paint, A); }
    const ramp = dead ? HC.down : v.ramp ?? HC.down;
    joint(vPart, R, HC.ramp[0], HC.ramp[1], HC.ramp[2], 0, ramp, 0);
    if (S) w.box(vPart, 0, 0, 0, 1, 1, 1, paint, A, lm(kn(K.sheet, '_ramp')), 0, 0, info);
    else if (has(kn(K.p, '_ramp'))) { w.box(vPart, 0, 0, 0, 1, 1, 1, paint, A, M('_ramp')); w.box(vPart, 0, 0, 0, 1, 1, 1, DARK, metal, M('_ramp_gear')); }
    else w.box(vPart, 0, -0.05, HC.rampLen / 2, 2.84, 0.1, HC.rampLen, paint, A);
    for (const sx of SIDES) w.box(R, sx * (S ? 1.442 : 1.46), S ? 1.62 : 2.75, 1.0, 0.012, 0.14, 1.4, dead ? DARK : band, dead ? A : MAT.CLOTH);   // team stripe along the cabin, under the windows
    if (!dead) { w.box(R, 0, S ? 0.58 : 0.5, S ? 0.75 : 0, 0.12, 0.08, 0.12, [3, 0.2, 0.1], MAT.EMISSIVE, SPH); w.box(R, 0, 4.78, 5.4, 0.1, 0.08, 0.1, [3, 0.2, 0.1], MAT.EMISSIVE, SPH); }   // anti-collision beacons: under the belly, between its hooks, and on the aft pylon, behind its rotor head (out of the pilot's view, 13 m behind)
    for (let i = 0; i < 3; i++) {   // the guns, each where its gunner aims (v.doorAims) or swung out level: the door guns, and the ramp gun on its post
      const aim = v.doorAims?.[i];
      if (i < 2) {
        const sx = i ? 1 : -1, yaw = aim ? aim.yaw - v.yaw : sx * -HALF_PI, pitch = aim ? aim.pitch : -0.25;
        joint(vMg, R, sx * THELI_DOOR[0], THELI_DOOR[1], THELI_DOOR[2], yaw, pitch - (v.pitch || 0), 0);
      } else {
        joint(vSub, vPart, HC.rampGun[0], HC.rampGun[1], HC.rampGun[2], 0, -ramp, 0);   // (the post's head, upright whatever the ramp's at)
        joint(vMg, vSub, 0, 0, 0, aim ? aim.yaw - v.yaw : Math.PI, (aim ? aim.pitch : -0.25) - (v.pitch || 0), 0);
      }
      w.box(vMg, 0, 0, 0, 1, 1, 1, GUN, MAT.METAL, lm('jeep_mg'));
    }
    const blades = dead ? 1 : 3, hub = S ? lm('hc_hub') : has('theli_hub') ? lm('theli_hub') : lm('heli_hub'), blade = S ? lm('hc_blade') : has('theli_blade') ? lm('theli_blade') : lm('heli_blade');
    const dark = S ? paint : DARK, steel = S ? A : metal;
    for (let k = 0; k < 2; k++) {   // the front rotor turns one way, the rear the other, a sixth of a turn apart so the blades mesh
      const H = k ? HC.hubR : HC.hubF, a = k ? -v.rotor + Math.PI / 3 : v.rotor;
      joint(vPart, R, H[0], H[1], H[2], a, 0, 0);
      w.box(vPart, 0, 0, 0, 1, 1, 1, dark, steel, hub, 0, 0, info);
      for (let b = 0; b < blades; b++) {
        joint(vMg, vPart, 0, 0, 0, (b / 3) * Math.PI * 2, dead ? -0.3 : 0.03 - 0.06 * Math.max(0, 1 - (v.rotorSpeed || 0) / 12), 0);   // (drooping at rest, flying out level as it spins up)
        w.box(vMg, 0, 0, 0, 1, 1, 1, dark, steel, blade, 0, 0, info);
      }
    }
    return;
  }
  // 8 HMG nest / 9 TOW: the gun on its tripod (the turret's yaw and pitch), sandbags round the nest
  const N = NESTS[(v.make ?? v.team) === 1 ? 1 : 0];
  if (MESH[kn(N.sheet, '_nest')] !== undefined && MESH.jp_gun !== undefined && !globalThis.BF?.oldNest) { writeSheetNest(w, v, N, paint, A, dead); return; }   // (BF.oldNest = true: the ones before, to compare)
  const fixedTurret = v.turret - v.yaw, steel = dead ? A : MAT.METAL;
  if (v.type === 8) {
    if (has('emp_bags')) w.box(R, 0, 0, 0, 1, 1, 1, dead ? DARK : BAGC, dead ? A : MAT.SANDBAG, lm('emp_bags'));
    if (has('emp_hmg_tripod')) w.box(R, 0, 0, 0, 1, 1, 1, DARK, steel, lm('emp_hmg_tripod'));
    joint(vGun, R, 0, 1.0, 0, fixedTurret, dead ? -0.2 : v.gun, 0);
    if (has('emp_hmg_gun')) w.box(vGun, 0, 0, 0, 1, 1, 1, GUN, MAT.METAL, lm('emp_hmg_gun'));
    else w.box(vGun, 0, 0.08, -0.4, 0.08, 0.1, 1.4, GUN, MAT.METAL);
    return;
  }
  if (has('emp_tow_tripod')) w.box(R, 0, 0, 0, 1, 1, 1, DARK, steel, lm('emp_tow_tripod'));
  joint(vGun, R, 0, 1.05, 0, fixedTurret, dead ? -0.2 : v.gun, 0);
  if (has('emp_tow')) w.box(vGun, 0, 0, 0, 1, 1, 1, paint, A, lm('emp_tow'));
  else w.box(vGun, 0, 0.12, -0.15, 0.16, 0.16, 1.5, paint, A, CYL);
}

function tankWheel(w, parent, x, y, z, side, spin, dia, width, steel, steelM, rubber, rubberM, name) {
  joint(vSub, parent, x, y, z, side * HALF_PI, 0, spin * side);
  w.box(vSub, 0, 0, 0, dia, dia, width, steel, steelM, lm(name));   // (far off, the _l2 wheel and tyre: ~60 triangles against a 120-triangle cylinder)
  if (name !== 'tank_sprocket') w.box(vSub, 0, 0, 0, dia, dia, width, rubber, rubberM, lm('tank_tyre'));
}

// where the tank's roof machine gun pivots, in turret space; TANK_TURRET is the turret ring in hull space
export const TANK_MG = [-0.62, 1.0, -0.3], TANK_TURRET = [0, 1.48, -0.1];
// The roof MG rides the loader's skate ring: traversing carries the whole mount round the hatch, so the gun stays in
// front of the loader standing in it. TANK_HATCH is the ring's centre (turret space, at the MG's height; the loader's
// seat); tankMg(a) is where the MG pivot is with the gun traversed a radians from the turret's heading.
export const TANK_HATCH = [-0.62, 1.0, 0.45];
export function tankMg(a, out = [0, 0, 0]) {
  const ox = TANK_MG[0] - TANK_HATCH[0], oz = TANK_MG[2] - TANK_HATCH[2], c = Math.cos(a), s = Math.sin(a);
  out[0] = TANK_HATCH[0] + ox * c + oz * s; out[1] = TANK_MG[1]; out[2] = TANK_HATCH[2] - ox * s + oz * c;
  return out;
}
const mgAt = [0, 0, 0], A_WRECK = MAT.WRECK, AMMOC = [0.1, 0.108, 0.07], LIDC = [0.145, 0.16, 0.105];

// The two sides field different machines on the same mechanicals (same seats, weapons and handling): each entry
// names the meshes and the few layout numbers that differ. Team 0 gets the first, team 1 the second.
// (sheet: the mesh prefix of the one modelled in full and drawn with its own texture sheet, once that's here: writeSheetTank;
// posts: how high the aerials' mounts stand, from and to, where the mesh leaves a gap in them (the original's springs) or
// has none (the middle level); lid: the middle of the loader's open hatch lid, which the far mesh is without)
const TANKS = [
  { p: 'tank', sheet: 'mbt', wheels: 7, w0: -2.45, dw: 0.82, wy: 0.38, wd: 0.66, idler: [-3.0, 0.66, 0.6], sprocket: [3.0, 0.7, 0.68], mg: 'jeep', stripe: [1.4, 0.36, 0.5], whips: [[0.95, 1.6, 1.59, 1.4], [-0.95, 1.4, 1.7, 1.0]], posts: [0.74, 0.93], lid: [-0.62, 1.134, 0.8155],
    path: trackPath([[-2.45, 0.38, 0.36], [2.47, 0.38, 0.36], [3.0, 0.7, 0.37], [-3.0, 0.66, 0.33]]) },
  { p: 'tankb', sheet: 'mbtb', wheels: 6, w0: -2.35, dw: 0.92, wy: 0.42, wd: 0.78, idler: [-3.0, 0.72, 0.6], sprocket: [3.0, 0.74, 0.68], mg: 'jeepb', stripe: [1.5, 0.2, 0.2], whips: [[0.8, 1.4, 1.3, 1.4], [-0.8, 1.2, 1.3, 1.0]],
    path: trackPath([[-2.35, 0.42, 0.42], [2.25, 0.42, 0.42], [3.0, 0.74, 0.37], [-3.0, 0.72, 0.33]]) },
];
const variant = (list, v) => ((v.make ?? v.team) === 1 && MESH[list[1].p + (list === JEEPS ? '_body' : list === TANKS ? '_hull' : '_body')] !== undefined ? list[1] : list[0]);

// A tank modelled in full and baked onto one texture sheet for its three levels (tools/blender/vehicles/, SHEET_FS in
// shaders.js): a mesh a joint - hull, turret, the gun's mantlet, barrel, road wheel, sprocket, link - with everything on
// it, its lamps and tail lights apart since they light up. The instance's colour is the side's paint, which the shader
// makes camouflage of where the sheet says paint shows; its info shifts that pattern from vehicle to vehicle
const PATH_RUN = new Map();
function pathRuns(P) {   // a track's straight stretches, for the far band: [z, y, length, turn about X]
  let r = PATH_RUN.get(P);
  if (!r) PATH_RUN.set(P, r = P.segs.filter((g) => g.line).map((g) => [(g.p0[0] + g.p1[0]) / 2, (g.p0[1] + g.p1[1]) / 2, g.len, -g.psi]));
  return r;
}
const sheetInfo = (v) => ((+v.id || 0) * 0.37) % 1;
// its hull and running gear (the flak gun rides on the tank's too, and the IFV has its own of the same kind: `track` how
// far out it runs, `belt` how wide, `roll` how fast its smaller wheels turn)
function sheetChassis(w, v, K, paint, A, dead, info) {
  const R = vRoot, M = (n) => lm(kn(K.sheet, n)), metal = dead ? A : MAT.METAL, spin = v.wheel * (K.roll ?? 1);
  w.box(R, 0, 0, 0, 1, 1, 1, paint, A, M('_hull'), 0, 0, info);
  if (!FAR) {
    if (!dead && v.lights) w.box(R, 0, 0, 0, 1, 1, 1, LAMP, MAT.EMISSIVE, M('_lamps'));
    else w.box(R, 0, 0, 0, 1, 1, 1, dead ? DARK : LENS, dead ? A : MAT.GLASS, M('_lamps'));
  }
  if (!dead) w.box(R, 0, 0, 0, 1, 1, 1, TAIL, MAT.EMISSIVE, M('_tail'));
  const s = -v.wheel * 0.3, wheel = M('_wheel'), sprocket = M('_sprocket');
  // the links: in full only right beside it (v.close, main.js), the middle one's in the rest of the near band and the far
  // one's, a textured block, in the middle band; past that the track's straight runs
  const link = MESH[LODK > 0 ? kn(K.sheet, '_link_l2') : v.close ? kn(K.sheet, '_link') : kn(K.sheet, '_link_l1')];
  for (const sx of SIDES) {
    const x = sx * (K.track ?? 1.45), yaw = sx > 0 ? 0 : Math.PI, idler = K.idler[2] / K.wd;   // (the wheels' outer face is +X)
    for (let k = 0; k < K.wheels; k++) { joint(vSub, R, x, K.wy, K.w0 + k * K.dw, yaw, spin * sx, 0); w.box(vSub, 0, 0, 0, 1, 1, 1, paint, A, wheel, 0, 0, info); }
    joint(vSub, R, x, K.idler[1], K.idler[0], yaw, spin * sx, 0); w.box(vSub, 0, 0, 0, 1, idler, idler, paint, A, wheel, 0, 0, info);
    joint(vSub, R, x, K.sprocket[1], K.sprocket[0], yaw, spin * sx, 0); w.box(vSub, 0, 0, 0, 1, 1, 1, paint, A, sprocket, 0, 0, info);
    if (LODK < 2) trackLinks(w, R, K.path, x, s, paint, A, link, info);
    else for (const [z, y, len, turn] of pathRuns(K.path)) { joint(vSub, R, x, y, z, 0, turn, 0); w.box(vSub, 0, 0, 0, K.belt ?? 0.6, 0.06, len, dead ? DARK : TRACKC, metal); }
  }
}
// what the game draws onto an IFV's or a flak gun's turret (vTur): its aerials, on their mounts (their springs are left out
// of the middle level's: a post there), the first with a pennant, and the team's stripes
function turretKit(w, v, K, band, A, dead) {
  if (!FAR) for (const a of K.whips) {
    joint(vSub, vTur, a[0], a[1] + 0.17, a[2], 0, 0, a[4]);
    w.box(vSub, 0, a[3] / 2, 0, 0.02, a[3], 0.02, DARK, MAT.METAL, CYL);
    if (LODK > 0) w.box(vTur, a[0], a[1] + 0.09, a[2], 0.044, 0.18, 0.044, DARK, dead ? A : MAT.METAL);
    if (!dead && a === K.whips[0]) pennant(vSub, 0, a[3] - 0.02, 0, v);
  }
  for (const [x, y, z, h, l, d] of K.bands) w.box(vTur, x - Math.sign(x) * d / 2, y, z, d, h, l, dead ? DARK : band, dead ? A : MAT.CLOTH);
}
function writeSheetIfv(w, v, K, paint, A, band, dead) {
  const info = sheetInfo(v), M = (n) => lm(kn(K.sheet, n));
  sheetChassis(w, v, K, paint, A, dead, info);
  joint(vTur, vRoot, APC_TURRET[0], dead ? 1.9 : APC_TURRET[1], APC_TURRET[2], v.turret - v.yaw + (dead ? 0.5 : 0), 0, dead ? 0.2 : 0);
  w.box(vTur, 0, 0, 0, 1, 1, 1, paint, A, M('_turret'), 0, 0, info);
  turretKit(w, v, K, band, A, dead);
  joint(vGun, vTur, 0, 0.35, -0.8, 0, dead ? -0.1 : v.gun, 0);
  w.box(vGun, 0, 0, 0, 1, 1, 1, paint, A, M('_gun'), 0, 0, info);
  w.box(vGun, 0, 0, v.recoil * 0.12, 1, 1, 1, paint, A, M('_barrel'), 0, 0, info);
}
function writeSheetFlak(w, v, K, paint, A, band, dead) {   // (its turret, where vTur has it: on the tank's hull or in a pit)
  const info = sheetInfo(v), M = (n) => lm(kn(K.sheet, n));
  w.box(vTur, 0, 0, 0, 1, 1, 1, paint, A, M('_turret'), 0, 0, info);
  turretKit(w, v, K, band, A, dead);
  joint(vGun, vTur, 0, 0.6, -0.3, 0, dead ? -0.05 : v.gun, 0);
  w.box(vGun, 0, 0, 0, 1, 1, 1, paint, A, M('_gun'), 0, 0, info);
  joint(vPart, vTur, AA_RADAR[0], AA_RADAR[1], AA_RADAR[2], dead ? 0.4 : v.radar || 0, 0, 0);
  w.box(vPart, 0, 0, 0, 1, 1, 1, paint, A, M('_radar'), 0, 0, info);
}
function writeSheetTank(w, v, K, paint, A, band, dead) {
  const M = (n) => lm(kn(K.sheet, n)), info = sheetInfo(v), metal = dead ? A : MAT.METAL;
  sheetChassis(w, v, K, paint, A, dead, info);
  tankTurretAt(v, dead);
  w.box(vTur, 0, 0, 0, 1, 1, 1, paint, A, M('_turret'), 0, 0, info);
  if (!FAR) {
    for (const a of K.whips) {
      w.box(vTur, a[0], a[1], a[2], 0.022, a[3], 0.022, DARK, MAT.METAL, CYL);
      if (K.posts) w.box(vTur, a[0], (K.posts[0] + K.posts[1]) / 2, a[2], 0.044, K.posts[1] - K.posts[0], 0.044, DARK, metal);
    }
    if (!dead) pennant(vTur, K.whips[0][0], K.whips[0][1] + K.whips[0][3] * 0.5 - 0.02, K.whips[0][2], v);
  }
  for (const sx of SIDES) w.box(vTur, sx * K.stripe[0], K.stripe[1], K.stripe[2], 0.012, 0.1, 0.4, dead ? DARK : band, dead ? A : MAT.CLOTH);
  joint(vGun, vTur, 0, 0.4, -1.6, 0, dead ? -0.12 : v.gun, 0);
  w.box(vGun, 0, 0, 0, 1, 1, 1, paint, A, M('_gun'), 0, 0, info);
  w.box(vGun, 0, 0, v.recoil * 0.45, 1, 1, 1, paint, A, M('_barrel'), 0, 0, info);
  // the loader's lid, standing open behind him: thin inside the mesh's own where it has one, so the shadow (always the far
  // mesh's) has it too
  if (K.lid) { joint(vSub, vTur, K.lid[0], K.lid[1], K.lid[2], 0, 0.12, 0); const d = FAR ? 0.63 : 0.54; w.box(vSub, 0, 0, 0, d, d, FAR ? 0.04 : 0.012, dead ? DARK : LIDC, A, CYL); }
  tankRoofGun(w, v, K, dead);
  // the roof gun's arm off its ring, going round with it: the mesh's own points ahead, and the far one has none (inside
  // the mesh's while the gun is ahead too)
  joint(vSub, vTur, mgAt[0], mgAt[1], mgAt[2], (v.mgYaw ?? v.turret) - v.turret, 0, 0);
  w.box(vSub, 0, -0.144, 0.155, 0.07, 0.03, 0.33, DARK, metal);
}
function writeTankMesh(w, v, paint, A, band, dead) {
  const K = variant(TANKS, v);
  if (K.sheet && MESH[kn(K.sheet, '_hull')] !== undefined && MESH[kn(K.sheet, '_link')] !== undefined && !globalThis.BF?.oldTank) { writeSheetTank(w, v, K, paint, A, band, dead); return; }   // (BF.oldTank = true: the one before, to compare)
  tankChassis(w, v, K, paint, A, dead);
  tankTurret(w, v, K, paint, A, band, dead);
}
// the tank's hull and running gear (the AA gun rides on them too)
function tankChassis(w, v, K, paint, A, dead) {
  const R = vRoot, M = (n) => lm(kn(K.p, n));   // (its levels: MESH[...] alone had every tank drawn at full detail at any distance)
  const trk = dead ? DARK : TRACKC, trkM = dead ? A : MAT.METAL, steelM = dead ? A : MAT.METAL, rubM = dead ? A : MAT.RUBBER, cloth = dead ? A : MAT.CLOTH;
  const wheelC = dead ? DARK : C_OLIVE;
  w.box(R, 0, 0, 0, 1, 1, 1, paint, A, M('_hull'));
  w.box(R, 0, 0, 0, 1, 1, 1, DARK, steelM, M('_hull_gear'));
  if (!FAR) {
    w.box(R, 0, 0, 0, 1, 1, 1, dead ? DARK : TIMBER, cloth, M('_hull_stow'));
    if (!dead && v.lights) w.box(R, 0, 0, 0, 1, 1, 1, LAMP, MAT.EMISSIVE, M('_lamps'));
    else w.box(R, 0, 0, 0, 1, 1, 1, dead ? DARK : LENS, dead ? A : MAT.GLASS, M('_lamps'));
  }
  if (!dead) w.box(R, 0, 0, 0, 1, 1, 1, TAIL, MAT.EMISSIVE, M('_tail'));
  const s = -v.wheel * 0.3;      // distance the tracks have run (main.js spins the wheels the other way)
  for (const sx of SIDES) {
    for (let k = 0; k < K.wheels; k++) tankWheel(w, R, sx * 1.45, K.wy, K.w0 + k * K.dw, sx, v.wheel * 0.66 / K.wd, K.wd, 0.5, wheelC, steelM, dead ? DARK : RUBBER, rubM, kn(K.p, '_wheel'));
    tankWheel(w, R, sx * 1.45, K.idler[1], K.idler[0], sx, v.wheel, K.idler[2], 0.5, wheelC, steelM, dead ? DARK : RUBBER, rubM, 'tank_wheel');        // idler
    tankWheel(w, R, sx * 1.45, K.sprocket[1], K.sprocket[0], sx, v.wheel, K.sprocket[2], 0.52, dead ? DARK : STEEL, steelM, DARK, steelM, 'tank_sprocket');   // drive sprocket
    if (LODK > 1 || MESH.tank_link === undefined) {    // the far band, or before the link's mesh has loaded: plain runs
      w.box(R, sx * 1.45, 1.04, 0, 0.6, 0.06, 6.0, trk, trkM);
      w.box(R, sx * 1.45, 0.03, 0, 0.6, 0.06, 5.0, trk, trkM);
    } else trackLinks(w, R, K.path, sx * 1.45, s, trk, trkM);
  }
}
function tankTurret(w, v, K, paint, A, band, dead) {
  const R = vRoot, M = (n) => lm(kn(K.p, n)), steelM = dead ? A : MAT.METAL, cloth = dead ? A : MAT.CLOTH;
  tankTurretAt(v, dead);
  w.box(vTur, 0, 0, 0, 1, 1, 1, paint, A, M('_turret'));
  w.box(vTur, 0, 0, 0, 1, 1, 1, DARK, steelM, M('_turret_gear'));
  if (!FAR) {
    w.box(vTur, 0, 0, 0, 1, 1, 1, dead ? DARK : CANVAS, cloth, M('_stow'));
    w.box(vTur, 0, 0, 0, 1, 1, 1, dead ? DARK : CAN, steelM, M('_cans'));
    for (const a of K.whips) w.box(vTur, a[0], a[1], a[2], 0.022, a[3], 0.022, DARK, MAT.METAL, CYL);           // whip aerials
    if (!dead && K.whips[0]) pennant(vTur, K.whips[0][0], K.whips[0][1] + K.whips[0][3] * 0.5 - 0.02, K.whips[0][2], v);
  }
  for (const sx of SIDES) w.box(vTur, sx * K.stripe[0], K.stripe[1], K.stripe[2], 0.012, 0.1, 0.4, dead ? DARK : band, dead ? A : MAT.CLOTH);   // team stripe
  joint(vGun, vTur, 0, 0.4, -1.6, 0, dead ? -0.12 : v.gun, 0);
  w.box(vGun, 0, 0, 0, 1, 1, 1, paint, A, M('_mantlet'));
  w.box(vGun, 0, 0, v.recoil * 0.45, 1, 1, 1, dead ? DARK : paint, A, M('_barrel'));
  tankRoofGun(w, v, K, dead);
}
// a tank's turret on its ring; knocked out, thrown off it: come down askew on the deck, one edge on the plates and the
// other up in the air (it had hung 0.8 m over the hull, tilted, touching nothing)
function tankTurretAt(v, dead) {
  if (dead) joint(vTur, vRoot, 0.28, TANK_TURRET[1] + 0.2, 0.12, v.turret - v.yaw + 0.6, 0.05, 0.13);
  else joint(vTur, vRoot, TANK_TURRET[0], TANK_TURRET[1], TANK_TURRET[2], v.turret - v.yaw, 0, 0);
}
function tankRoofGun(w, v, K, dead) {   // (on the turret as just laid, vTur)
  const mgA = (v.mgYaw ?? v.turret) - v.turret, mp = tankMg(mgA, mgAt);
  joint(vMg, vTur, mp[0], mp[1], mp[2], mgA, v.mgPitch || 0, 0);   // the loader's machine gun, carried round on its skate ring
  w.box(vMg, 0, 0, 0, 1, 1, 1, GUN, MAT.METAL, lm(kn(K.mg, '_mg')));
  if (!FAR) w.box(vMg, 0, 0, 0, 1, 1, 1, dead ? DARK : AMMOC, dead ? A_WRECK : MAT.AMMO, lm(kn(K.mg, '_mgbox')));
}

// where the jeep's pintle gun pivots and its steering wheel sits, in body space (main.js puts the crew's hands there)
export const JEEP_MG = [0, 2.3, 0.25], JEEP_WHEEL = [-0.45, 1.55, -0.45, -0.9];

// (sheet: the mesh prefix of the one modelled in full, writeSheetJeep; lay: how its spare wheel lies on the carrier - x, y, z,
// yaw, pitch, roll; band: its team stripe - x, y, z, height, length, how far the plate under it leans in)
const JEEPS = [
  { p: 'jeep', sheet: 'jp', shield: true, spare: [0, 1.45, 2.22, 0], aerial: [0.86, 2.62, 1.75], stripe: [0.912, 1.33, 0.95, 0.08, 0.5], lay: [0, 1.45, 2.22, -HALF_PI, 0, 0], band: [0.904, 1.33, 0.95, 0.08, 0.5, 0] },
  { p: 'jeepb', sheet: 'jpb', shield: false, spare: [0, 1.4, -1.5, HALF_PI - 0.25], aerial: [-0.86, 2.5, 1.75], stripe: [0.92, 1.36, -0.05, 0.05, 0.7], lay: [0, 1.44, -1.57, 0, -0.2493, HALF_PI], band: [0.813, 1.36, -0.05, 0.05, 0.7, 0.3367] },
];
const AXLES = [[-1, -1.38], [1, -1.38], [-1, 1.35], [1, 1.35]];
// A jeep modelled in full, a mesh a joint (tools/blender/vehicles/, as the tanks: writeSheetTank): the body with all it
// carries, the gun with its box and shield, and what both makes share - the wheel, its outer face +X, and the steering wheel
function writeSheetJeep(w, v, K, paint, A, band, dead) {
  const R = vBody, M = (n) => lm(kn(K.sheet, n)), info = ((+v.id || 0) * 0.37) % 1, wheel = lm('jp_wheel'), L = K.lay, B = K.band;
  w.box(R, 0, 0, 0, 1, 1, 1, paint, A, M('_body'), 0, 0, info);
  w.box(R, 0, 0, 0, 1, 1, 1, dead ? DARK : GLASSC, dead ? A : MAT.GLASS, M('_glass'));
  if (!FAR) {
    if (!dead && v.lights) w.box(R, 0, 0, 0, 1, 1, 1, LAMP, MAT.EMISSIVE, M('_lamps'));
    else w.box(R, 0, 0, 0, 1, 1, 1, dead ? DARK : LENS, dead ? A : MAT.GLASS, M('_lamps'));
    joint(vPart, R, JEEP_WHEEL[0], JEEP_WHEEL[1], JEEP_WHEEL[2], 0, JEEP_WHEEL[3], -(v.steer || 0) * 1.4);
    w.box(vPart, 0, 0, 0, 1, 1, 1, paint, A, lm('jp_swheel'), 0, 0, info);
    w.box(R, K.aerial[0], K.aerial[1], K.aerial[2], 0.014, 1.25, 0.014, DARK, dead ? A : MAT.METAL, CYL);
    if (!dead) pennant(R, K.aerial[0], K.aerial[1] + 0.6, K.aerial[2], v);
  }
  if (!dead) w.box(R, 0, 0, 0, 1, 1, 1, TAIL, MAT.EMISSIVE, M('_tail'));
  for (const sx of SIDES) { joint(vPart, R, sx * B[0], B[1], B[2], 0, 0, sx * B[5]); w.box(vPart, 0, 0, 0, 0.012, B[3], B[4], dead ? DARK : band, dead ? A : MAT.CLOTH); }
  joint(vPart, R, L[0], L[1], L[2], L[3], L[4], L[5]); w.box(vPart, 0, 0, 0, 1, 1, 1, paint, A, wheel, 0, 0, info);   // the spare
  for (const [sx, sz] of AXLES) {
    joint(vPart, vRoot, sx * 0.98, 0.43, sz, (sx > 0 ? 0 : Math.PI) + (sz < 0 ? v.steer || 0 : 0), (sz > 0 ? v.wheelRear ?? v.wheel : v.wheel) * sx, 0);   // rear axle locks on the handbrake
    w.box(vPart, 0, 0, 0, 1, 1, 1, paint, A, wheel, 0, 0, info);
  }
  joint(vMg, R, JEEP_MG[0], JEEP_MG[1], JEEP_MG[2], (v.mgYaw ?? v.yaw) - v.yaw, v.mgPitch || 0, 0);
  w.box(vMg, 0, 0, 0, 1, 1, 1, paint, A, M('_gun'), 0, 0, info);
}
function writeJeepMesh(w, v, paint, A, band, dead) {
  const R = vBody;   // everything but the wheels rides the springs
  const K = variant(JEEPS, v), M = (n) => lm(kn(K.p, n));
  if (MESH[kn(K.sheet, '_body')] !== undefined && MESH.jp_wheel !== undefined && !globalThis.BF?.oldJeep) { writeSheetJeep(w, v, K, paint, A, band, dead); return; }   // (BF.oldJeep = true: the one before, to compare)
  const tyre = dead ? DARK : RUBBER, tyreM = dead ? A : MAT.RUBBER, metal = dead ? A : MAT.METAL, cloth = dead ? A : MAT.CLOTH;
  w.box(R, 0, 0, 0, 1, 1, 1, paint, A, M('_body'));
  w.box(R, 0, 0, 0, 1, 1, 1, DARK, metal, M('_chassis'));
  w.box(R, 0, 0, 0, 1, 1, 1, dead ? DARK : CANVAS, cloth, M('_seats'));
  w.box(R, 0, 0, 0, 1, 1, 1, dead ? DARK : GLASSC, dead ? A : MAT.GLASS, M('_glass'));
  if (!FAR) {
    w.box(R, 0, 0, 0, 1, 1, 1, dead ? DARK : CAN, metal, M('_kit'));
    if (!dead && v.lights) w.box(R, 0, 0, 0, 1, 1, 1, LAMP, MAT.EMISSIVE, M('_lamps'));
    else w.box(R, 0, 0, 0, 1, 1, 1, dead ? DARK : LENS, dead ? A : MAT.GLASS, M('_lamps'));
    joint(vPart, R, JEEP_WHEEL[0], JEEP_WHEEL[1], JEEP_WHEEL[2], 0, JEEP_WHEEL[3], -(v.steer || 0) * 1.4);
    w.box(vPart, 0, 0, 0, 1, 1, 1, DARK, metal, lm('jeep_swheel'));
    w.box(R, K.aerial[0], K.aerial[1], K.aerial[2], 0.014, 1.25, 0.014, DARK, metal, CYL);                  // whip aerial
    if (!dead) pennant(R, K.aerial[0], K.aerial[1] + 0.6, K.aerial[2], v);
  }
  if (!dead) w.box(R, 0, 0, 0, 1, 1, 1, TAIL, MAT.EMISSIVE, M('_tail'));
  for (const sx of SIDES) w.box(R, sx * K.stripe[0], K.stripe[1], K.stripe[2], 0.012, K.stripe[3], K.stripe[4], dead ? DARK : band, dead ? A : MAT.CLOTH);   // team stripe
  joint(vPart, R, K.spare[0], K.spare[1], K.spare[2], 0, K.spare[3], 0);
  w.box(vPart, 0, 0, 0, 0.8, 0.8, 0.28, tyre, tyreM, lm('tyre'));          // spare wheel
  if (!FAR) w.box(vPart, 0, 0, 0, 0.48, 0.48, 0.27, dead ? DARK : C_HUB, metal, lm('hub'));
  for (const [sx, sz] of [[-1, -1.38], [1, -1.38], [-1, 1.35], [1, 1.35]]) {
    meshWheel(w, vRoot, sx * 0.98, 0.43, sz, sz < 0 ? (v.steer || 0) : 0, sz > 0 ? (v.wheelRear ?? v.wheel) : v.wheel, 0.86, 0.34, tyre, tyreM, dead ? DARK : C_HUB, metal, true);   // rear axle locks on the handbrake
  }
  joint(vMg, R, JEEP_MG[0], JEEP_MG[1], JEEP_MG[2], (v.mgYaw ?? v.yaw) - v.yaw, v.mgPitch || 0, 0);
  w.box(vMg, 0, 0, 0, 1, 1, 1, GUN, MAT.METAL, M('_mg'));
  if (!FAR) w.box(vMg, 0, 0, 0, 1, 1, 1, dead ? DARK : CAN, metal, M('_mgbox'));
  if (K.shield) w.box(vMg, 0, 0, 0, 1, 1, 1, paint, A, lm('jeep_mgshield'));
}

// the patrol boat (the archipelago): where its bow gun pivots, its helm wheel sits and its outboards swing, in hull
// space (main.js puts the crew's hands there). The gun is the jeep's.
export const BOAT_MG = [0, 1.9, -2.95], BOAT_WHEEL = [0, 1.32, -0.62, -1.1];   // (the wheel's tilt: facing the helmsman aft, as the jeep's -0.9)
const COLLAR = [0.085, 0.087, 0.095], DECKC = [0.2, 0.2, 0.19], KITC = [0.5, 0.51, 0.49];
// (its meshes and the nests' are the same for both sides: the second name draws them in tiger stripe, STRIPED_TOO in
// renderer.js)
const BOATS = [{ sheet: 'pb' }, { sheet: 'pbb' }], NESTS = [{ sheet: 'gn' }, { sheet: 'gnb' }];
// the patrol boat modelled in full (tools/blender/vehicles/boat.py): hull, collar, console and roof in one mesh, the
// outboards, the helm's wheel and the gun on their pivots
function writeSheetBoat(w, v, K, paint, A, band, dead) {
  const R = vRoot, M = (n) => lm(kn(K.sheet, n)), info = sheetInfo(v), motor = M('_motor');
  w.box(R, 0, 0, 0, 1, 1, 1, paint, A, M('_body'), 0, 0, info);
  w.box(R, 0, 0, 0, 1, 1, 1, dead ? DARK : GLASSC, dead ? A : MAT.GLASS, M('_glass'));
  for (const sx of SIDES) {
    w.box(R, sx * 0.503, 0.85, -0.82, 0.012, 0.16, 0.42, dead ? DARK : band, dead ? A : MAT.CLOTH);   // team stripe on the console
    joint(vPart, R, sx * 0.48, 0.55, 4.0, (v.steer || 0) * 0.6, 0, 0);   // the outboards swing with the helm
    w.box(vPart, 0, 0, 0, 1, 1, 1, paint, A, motor, 0, 0, info);
  }
  if (!FAR) {
    joint(vPart, R, BOAT_WHEEL[0], BOAT_WHEEL[1], BOAT_WHEEL[2], 0, BOAT_WHEEL[3], -(v.steer || 0) * 1.4);
    w.box(vPart, 0, 0, 0, 1, 1, 1, paint, A, M('_swheel'), 0, 0, info);
    w.box(R, 0, 0, 0, 1, 1, 1, dead ? DARK : v.lights ? LAMP : LENS, dead ? A : v.lights ? MAT.EMISSIVE : MAT.GLASS, M('_lamps'));   // the searchlight
    w.box(R, 0, 3.07, 0.4, 0.014, 1.1, 0.014, DARK, dead ? A : MAT.METAL, CYL);   // whip aerial
    if (!dead) boatLights(w, R, v);
  }
  joint(vMg, R, BOAT_MG[0], BOAT_MG[1], BOAT_MG[2], (v.mgYaw ?? v.yaw) - v.yaw, v.mgPitch || 0, 0);
  w.box(vMg, 0, 0, 0, 1, 1, 1, paint, A, M('_gun'), 0, 0, info);
}
// navigation lights on the T-top: red to port, green to starboard, white astern
function boatLights(w, R, v) {
  w.box(R, -0.68, 2.42, -1.2, 0.05, 0.05, 0.07, [2.5, 0.15, 0.1], MAT.EMISSIVE, SPH);
  w.box(R, 0.68, 2.42, -1.2, 0.05, 0.05, 0.07, [0.1, 2.2, 0.4], MAT.EMISSIVE, SPH);
  w.box(R, 0, 2.5, 0.7, 0.05, 0.05, 0.05, v.lights ? LAMP : LENS, v.lights ? MAT.EMISSIVE : MAT.GLASS, SPH);
}
// the emplacements modelled in full (nest.py): the machine gun on its tripod in a ring of sandbags, the missile launcher
// on its own with the guidance set beside it
function writeSheetNest(w, v, K, paint, A, dead) {
  const R = vRoot, M = (n) => lm(kn(K.sheet, n)), info = sheetInfo(v), yaw = v.turret - v.yaw, pitch = dead ? -0.2 : v.gun;
  if (v.type === 8) {   // (the gun: the side's own jeep's)
    w.box(R, 0, 0, 0, 1, 1, 1, paint, A, M('_nest'), 0, 0, info);
    joint(vGun, R, 0, 1.0, 0, yaw, pitch, 0);
    w.box(vGun, 0, 0, 0, 1, 1, 1, paint, A, lm(kn(variant(JEEPS, v).sheet, '_gun')), 0, 0, info);
    return;
  }
  w.box(R, 0, 0, 0, 1, 1, 1, paint, A, M('_stand'), 0, 0, info);
  joint(vGun, R, 0, 1.05, 0, yaw, pitch, 0);
  w.box(vGun, 0, 0, 0, 1, 1, 1, paint, A, M('_tow'), 0, 0, info);
}
function writeBoat(w, v, paint, A, band, dead) {
  const R = vRoot, metal = dead ? A : MAT.METAL, K = BOATS[(v.make ?? v.team) === 1 ? 1 : 0];
  if (MESH[kn(K.sheet, '_body')] !== undefined && !globalThis.BF?.oldBoat) { writeSheetBoat(w, v, K, paint, A, band, dead); return; }   // (BF.oldBoat = true: the one before, to compare)
  if (MESH.boat_hull === undefined) {   // (the models not loaded yet: a stand-in)
    w.box(R, 0, 0.1, 0, 2.4, 0.9, 7.6, paint, A);
    w.box(R, 0, 0.95, -0.8, 0.9, 0.9, 0.6, paint, A);
    return;
  }
  w.box(R, 0, 0, 0, 1, 1, 1, paint, A, lm('boat_hull'));
  w.box(R, 0, 0, 0, 1, 1, 1, dead ? DARK : COLLAR, dead ? A : MAT.RUBBER, lm('boat_collar'));
  w.box(R, 0, 0, 0, 1, 1, 1, dead ? DARK : DECKC, dead ? A : MAT.RUBBER, lm('boat_deck'));
  w.box(R, 0, 0, 0, 1, 1, 1, paint, A, lm('boat_console'));
  w.box(R, 0, 0, 0, 1, 1, 1, dead ? DARK : GLASSC, dead ? A : MAT.GLASS, lm('boat_glass'));
  w.box(R, 0, 0, 0, 1, 1, 1, dead ? DARK : KITC, dead ? A : MAT.PAINT, lm('boat_kit'), 0, 0, 0.35);
  for (const sx of SIDES) {
    w.box(R, sx * 0.535, 0.85, -0.82, 0.012, 0.16, 0.42, dead ? DARK : band, dead ? A : MAT.CLOTH);   // team stripe on the console
    joint(vPart, R, sx * 0.48, 0.55, 4.0, (v.steer || 0) * 0.6, 0, 0);   // the outboards swing with the helm
    w.box(vPart, 0, 0, 0, 1, 1, 1, dead ? DARK : C_MOTOR, dead ? A : MAT.PAINT, lm('boat_motor'), 0, 0, 0.2);
  }
  if (!dead && !FAR) boatLights(w, R, v);
  joint(vMg, R, BOAT_MG[0], BOAT_MG[1], BOAT_MG[2], (v.mgYaw ?? v.yaw) - v.yaw, v.mgPitch || 0, 0);
  w.box(vMg, 0, 0, 0, 1, 1, 1, GUN, MAT.METAL, lm('jeep_mg'));
  if (!FAR) w.box(vMg, 0, 0, 0, 1, 1, 1, dead ? DARK : CAN, metal, lm('jeep_mgbox'));
}

// (sheet: the mesh prefix of the one modelled in full and drawn with its own texture sheet, as the tanks' (writeSheetTank):
// a mesh a joint - body, gun, hub, blade, tail rotor - with everything on it but the windows. BF.oldHeli = true: the one
// before, to compare)
const HELIS = [{ p: 'heli', sheet: 'ah', blades: 4, stripe: 0.952 }, { p: 'helib', sheet: 'ahb', blades: 5, stripe: 0.9 }];
function writeHeliMesh(w, v, paint, A, band, dead) {
  const R = vRoot, K = variant(HELIS, v), S = K.sheet && MESH[kn(K.sheet, '_body')] !== undefined && MESH[kn(K.sheet, '_trotor')] !== undefined && !globalThis.BF?.oldHeli;
  const M = (n) => lm(kn(S ? K.sheet : K.p, n)), metal = S || dead ? A : MAT.METAL, dark = S ? paint : DARK, info = S ? ((+v.id || 0) * 0.37) % 1 : 0;   // (info: shifts the camouflage from one to the next)
  w.box(R, 0, 0, 0, 1, 1, 1, paint, A, M('_body'), 0, 0, info);
  if (!S) w.box(R, 0, 0, 0, 1, 1, 1, DARK, metal, M('_gear'));
  w.box(R, 0, 0, 0, 1, 1, 1, dead ? DARK : GLASSC, dead ? A : MAT.GLASS, M('_glass'));
  for (const sx of SIDES) w.box(R, sx * K.stripe, 1.25, 0.3, 0.012, 0.1, 0.9, dead ? DARK : band, dead ? A : MAT.CLOTH);   // team stripe on the cabin door
  if (!dead) {
    w.box(R, 0, 0.6, -1.0, 0.12, 0.08, 0.12, [3, 0.2, 0.1], MAT.EMISSIVE, SPH);            // anti-collision beacon
    if (!FAR) {
      w.box(R, -1.8, 1.27, -0.45, 0.05, 0.05, 0.08, [2.5, 0.15, 0.1], MAT.EMISSIVE, SPH);   // navigation lights: red to port, green to starboard
      w.box(R, 1.8, 1.27, -0.45, 0.05, 0.05, 0.08, [0.1, 2.2, 0.4], MAT.EMISSIVE, SPH);
    }
  }
  joint(vMg, R, 0, 0.8, -3.2, (v.mgYaw ?? v.yaw) - v.yaw, (v.mgPitch ?? -0.2) - v.pitch, 0);
  w.box(vMg, 0, 0, 0, 1, 1, 1, S ? paint : GUN, S ? A : MAT.METAL, M('_gun'), 0, 0, info);
  joint(vPart, R, 0, 3.32, 0.2, v.rotor, 0, 0);
  w.box(vPart, 0, 0, 0, 1, 1, 1, dark, metal, M('_hub'), 0, 0, info);
  joint(vPart, R, 0, 3.32, 0.2, 0, 0, 0);
  const blades = dead ? 2 : K.blades;
  for (let b = 0; b < blades; b++) {
    joint(vMg, vPart, 0, 0, 0, v.rotor + (b / K.blades) * Math.PI * 2, dead ? -0.3 : 0.03, 0);
    w.box(vMg, 0, 0, 0, 1, 1, 1, dark, metal, S ? M('_blade') : lm('heli_blade'), 0, 0, info);
  }
  joint(vPart, R, 0.25, 3.0, 6.3, 0, v.rotor * 1.7, 0);
  w.box(vPart, 0, 0, 0, 1, 1, 1, dark, metal, M('_trotor'), 0, 0, info);
}

// The transport plane of a round start's pass (shared/flyover.js; build_plane in build_models.py, whose PLANE_PROPS,
// PLANE_RAMP and PLANE_OPEN these follow): the propellers' hubs, the ramp's and the door's hinges, and how far each turns
// open (about X: the ramp's tail end down to level, the door's front end up into the tail)
export const PLANE = { props: [[-10, 1.32, -6.7], [-5, 1.32, -6.7], [5, 1.32, -6.7], [10, 1.32, -6.7]], ramp: [0, -1.96, 4.8], door: [0, 0.976, 13], open: [0.36, 0.42] };
const NAV_R = [2.5, 0.15, 0.1], NAV_G = [0.1, 2.2, 0.4], NAV_W = [2.6, 2.5, 2.3];
// o: { x, y, z, yaw, pitch, roll, team, lod (0..2), prop (the propellers' turn, rad), ramp (0 shut .. 1 open), beacon (lit now) }
export function writePlane(w, o) {
  LODK = o.lod; FAR = LODK >= 2;
  const R = vRoot, paint = TEAM_PAINT[o.team] || TEAM_PAINT[0], band = TEAM[o.team]?.band || TEAM[0].band, A = MAT.ARMOR;
  mat4.compose(R, o.x, o.y, o.z, o.yaw, o.pitch, o.roll, 1, 1, 1);
  if (MESH.plane_body === undefined) {   // (the models not loaded yet: a stand-in)
    w.box(R, 0, 0, 0, 4.2, 4.2, 30, paint, A);
    w.box(R, 0, 2.0, -1.5, 40, 0.5, 3.6, paint, A);
    w.box(R, 0, 5.5, 12, 0.5, 7, 4, paint, A);
    w.box(R, 0, 2.2, 12.5, 16, 0.3, 3, paint, A);
    return;
  }
  w.box(R, 0, 0, 0, 1, 1, 1, paint, A, lm('plane_body'));
  w.box(R, 0, 0, 0, 1, 1, 1, GLASSC, MAT.GLASS, lm('plane_glass'));
  w.box(R, 0, 0, 0, 1, 1, 1, DARK, MAT.METAL, lm('plane_gear'));
  const k = o.ramp || 0;
  if (k > 0 && !FAR) w.box(R, 0, 0, 0, 1, 1, 1, DARK, MAT.RUBBER, lm('plane_bay'));   // (the hold, seen only through the open ramp)
  joint(vPart, R, PLANE.ramp[0], PLANE.ramp[1], PLANE.ramp[2], 0, PLANE.open[0] * k, 0);
  w.box(vPart, 0, 0, 0, 1, 1, 1, paint, A, lm('plane_ramp'));
  joint(vPart, R, PLANE.door[0], PLANE.door[1], PLANE.door[2], 0, PLANE.open[1] * k, 0);
  w.box(vPart, 0, 0, 0, 1, 1, 1, paint, A, lm('plane_door'));
  PLANE.props.forEach(([px, py, pz], i) => {
    joint(vPart, R, px, py, pz, 0, 0, (px < 0 ? -1 : 1) * o.prop + i * 0.7);
    w.box(vPart, 0, 0, 0, 1, 1, 1, DARK, MAT.METAL, lm('plane_prop'));
  });
  w.box(R, 0, 6.6, 11.9, 0.5, 0.9, 1.7, band, MAT.CLOTH);   // the side's flash across the fin
  // navigation lamps: red to port, green to starboard, white astern; the anti-collision beacons flash
  w.box(R, -20.15, 2.24, -1.6, 0.16, 0.16, 0.16, NAV_R, MAT.EMISSIVE, SPH);
  w.box(R, 20.15, 2.24, -1.6, 0.16, 0.16, 0.16, NAV_G, MAT.EMISSIVE, SPH);
  if (!FAR) w.box(R, 0, 2.1, 14.95, 0.12, 0.12, 0.12, NAV_W, MAT.EMISSIVE, SPH);
  if (o.beacon) { w.box(R, 0, 2.48, 1.0, 0.2, 0.14, 0.2, TAIL, MAT.EMISSIVE, SPH); w.box(R, 0, -2.3, 1.0, 0.2, 0.14, 0.2, TAIL, MAT.EMISSIVE, SPH); }
}

// The aircraft carrier out on the archipelago's sea (shared/carrier.js; build_carrier in build_models.py) and its jets:
// parked on deck at CARRIER_PARKED ([x, z, yaw] in the hull's frame), one at a time on the catapult (carrierJet)
export const CARRIER_PARKED = [[24, 58, 0.9], [24, 74, 0.9], [24, 90, 0.9], [23, -124, 0.7], [23, -108, 0.7], [-17, -120, -0.7]];
const HAZE = [0.24, 0.255, 0.27], DECKG = [0.08, 0.08, 0.09], MARKW = [0.78, 0.78, 0.74], JETG = [0.48, 0.5, 0.52], BURN = [4, 2.2, 0.8];
const cM = mat4.create();
// LANDMARK: its instances' info, so the box shader gives it half the haze (a painted part's is -(1 + its wear))
const LANDMARK = -1;
// o: { x, y, z, yaw, pitch, roll, lod, lights (night: deck-edge and navigation lamps) }. The carrier and its jets
// take the haze as everything else does (no LANDMARK): ~70 m past the combat line it's near enough to read without help
export function writeCarrier(w, o) {
  LODK = o.lod; FAR = LODK >= 2;
  const R = vRoot;
  mat4.compose(R, o.x, o.y, o.z, o.yaw, o.pitch, o.roll, 1, 1, 1);
  if (MESH.carrier_hull === undefined) { w.box(R, 0, 9, 0, 46, 20, 300, HAZE, MAT.PAINT, BOX, 0, 0, 0.3); return; }   // (the models not loaded yet)
  w.box(R, 0, 0, 0, 1, 1, 1, HAZE, MAT.PAINT, lm('carrier_hull'), 0, 0, 0.3);
  if (!FAR) w.box(R, 0, 0, 0, 1, 1, 1, DARK, MAT.PAINT, lm('carrier_boot'));
  w.box(R, 0, 0, 0, 1, 1, 1, DECKG, MAT.RUBBER, lm('carrier_deck'));   // (non-skid: matte, as the patrol boat's; MAT.DECK is planks)
  w.box(R, 0, 0, 0, 1, 1, 1, MARKW, MAT.PAINT, lm('carrier_marks'), 0, 0, 0.4);
  w.box(R, 0, 0, 0, 1, 1, 1, HAZE, MAT.PAINT, lm('carrier_island'), 0, 0, 0.25);
  w.box(R, 0, 0, 0, 1, 1, 1, DARK, MAT.METAL, lm('carrier_gear'));
  w.box(R, 0, 0, 0, 1, 1, 1, GLASSC, MAT.GLASS, lm('carrier_glass'));
  const jl = Math.max(1, o.lod);   // (a 17 m jet ~300 m off: never the full one)
  for (const [px, pz, py] of CARRIER_PARKED) { joint(cM, R, px, 19.6, pz, py, 0, 0); writeJetAt(w, cM, jl, 0); }
  if (o.lights) {   // the deck's edge lamps, the mast's, red and green on the island
    for (let z = -140; z <= 140; z += 40) for (const x of [-30, 30]) w.box(R, x * (z > 0 && x < 0 ? 1.3 : 1), 19.8, z, 0.5, 0.3, 0.5, [2.4, 2.2, 1.6], MAT.EMISSIVE, SPH);
    w.box(R, 31, 65.8, 22, 0.6, 0.6, 0.6, NAV_W, MAT.EMISSIVE, SPH);
    w.box(R, 26, 43, 22, 0.5, 0.5, 0.5, NAV_R, MAT.EMISSIVE, SPH); w.box(R, 35, 43, 22, 0.5, 0.5, 0.5, NAV_G, MAT.EMISSIVE, SPH);
  }
}
function writeJetAt(w, M, lod, burner) {
  LODK = lod; FAR = lod >= 2;
  w.box(M, 0, 0, 0, 1, 1, 1, JETG, MAT.PAINT, lm('carrier_jet'), 0, 0, 0.2);
  w.box(M, 0, 0, 0, 1, 1, 1, DARK, MAT.METAL, lm('carrier_jet_dark'));
  if (!FAR) w.box(M, 0, 0, 0, 1, 1, 1, [0.32, 0.27, 0.12], MAT.GLASS, lm('carrier_jet_glass'));
  if (burner > 0) for (const sx of [-0.55, 0.55]) w.box(M, sx, 1.95, 8.6 + burner * 0.8, 0.8 * burner, 0.8 * burner, 1.6 + burner * 2.2, BURN, MAT.EMISSIVE, SPH);   // afterburners
}
// j: carrierJet's pose; burner 0..1
export function writeCarrierJet(w, j, lod, burner) {
  mat4.compose(cM, j.x, j.y, j.z, j.yaw, j.pitch, j.roll, 1, 1, 1);
  writeJetAt(w, cM, lod, burner);
}

// The air war's fighters (shared/airwar.js): the carrier jet's meshes in each side's colours (AIRWAR.colors), its
// afterburners lit. o: jetAt's pose
export function writeFighter(w, o, lod, col) {
  if (MESH.carrier_jet === undefined) return;
  LODK = lod; FAR = lod >= 2;
  mat4.compose(cM, o.x, o.y, o.z, o.yaw, o.pitch, o.roll, 1, 1, 1);
  w.box(cM, 0, 0, 0, 1, 1, 1, col, MAT.PAINT, lm('carrier_jet'), 0, 0, 0.25);
  w.box(cM, 0, 0, 0, 1, 1, 1, DARK, MAT.METAL, lm('carrier_jet_dark'));
  if (!FAR) w.box(cM, 0, 0, 0, 1, 1, 1, [0.32, 0.27, 0.12], MAT.GLASS, lm('carrier_jet_glass'));
  for (const sx of [-0.55, 0.55]) w.box(cM, sx, 1.95, 9.2, 0.7, 0.7, 2.6, BURN, MAT.EMISSIVE, SPH);
}
// A heavy bomber (shared/bombers.js; build_bomber in build_models.py): o: { x, y, z, yaw, pitch, roll }, team: its
// side's paint (AIRWAR's colours) and band, spin: its propellers' angle, lamps: navigation lights (night)
export const BB_PROPS = [[-9.4, 0.19, -4.85], [-4.6, -0.18, -4.85], [4.6, -0.18, -4.85], [9.4, 0.19, -4.85]];
const BB_MARK = [[0.78, 0.84, 0.95], [0.95, 0.6, 0.18]], BB_GLASS = [0.1, 0.13, 0.16];
export function writeBomber(w, o, team, lod, col, spin, lamps) {
  if (MESH.bb_body === undefined) return;
  LODK = lod; FAR = lod >= 2;
  mat4.compose(cM, o.x, o.y, o.z, o.yaw, o.pitch || 0, o.roll || 0, 1, 1, 1);
  w.box(cM, 0, 0, 0, 1, 1, 1, col, MAT.PAINT, lm('bb_body'), 0, 0, 0.2);
  w.box(cM, 0, 0, 0, 1, 1, 1, BB_MARK[team] || BB_MARK[0], MAT.PAINT, lm('bb_mark'), 0, 0, 0.1);
  w.box(cM, 0, 0, 0, 1, 1, 1, BB_GLASS, MAT.GLASS, lm('bb_glass'));
  w.box(cM, 0, 0, 0, 1, 1, 1, DARK, MAT.METAL, lm('bb_dark'));
  if (!FAR) for (let i = 0; i < 4; i++) {
    const [x, y, z] = BB_PROPS[i];
    mat4.multiply(dM, cM, mat4.compose(vRoot, x, y, z, 0, 0, spin + i, 1, 1, 1));
    w.box(dM, 0, 0, 0, 1, 1, 1, DARK, MAT.METAL, MESH.bb_prop);
  }
  if (lamps) bomberLights(w, cM);
}
function bomberLights(w, m) {   // its navigation lights: red on the left wing's tip, green on the right's, white on the fin
  w.box(m, -15.9, 0.75, -1.8, 0.45, 0.45, 0.45, [3.4, 0.2, 0.15], MAT.EMISSIVE, SPH);
  w.box(m, 15.9, 0.75, -1.8, 0.45, 0.45, 0.45, [0.2, 3.0, 0.4], MAT.EMISSIVE, SPH);
  w.box(m, 0, 6.1, 10.9, 0.4, 0.4, 0.4, [3, 3, 2.8], MAT.EMISSIVE, SPH);
}
// The strike round's bomber and the hill bunkers' heavy flak modelled in full (tools/blender/vehicles/bomber.py,
// hflak.py), on one sheet, both sides' alike: the second names draw them in tiger stripe (STRIPED_TOO in renderer.js).
// The scenery's raids keep the lighter bb_*.
const STRIKES = [{ sheet: 'sb' }, { sheet: 'sbb' }], HFLAKS = [{ sheet: 'hf' }, { sheet: 'hfb' }];
const SB_TOP = [0, 1.84, -3.2], SB_TWIN = 0.32, SB_TAIL = [0, 0.78, 11.3], SB_BALL = [0, -1.5, 1.2];   // where the turret on its back stands, its guns' pivot over that, and the tail's and the belly's guns
const SB_LOW = -0.22, SB_TAIL_ARC = [1.0, 0.6];   // how far down its back guns go (the fuselage under them), how far round and up or down the tail's
function writeSheetBomber(w, v, K, paint, A, dead) {
  const R = vRoot, M = (n) => lm(kn(K.sheet, n)), info = sheetInfo(v), prop = M('_prop'), twin = M('_twin'), turn = dead ? 0 : performance.now() * 0.03 + (+v.id || 0);
  w.box(R, 0, 0, 0, 1, 1, 1, paint, A, M('_body'), 0, 0, info);
  w.box(R, 0, 0, 0, 1, 1, 1, dead ? DARK : BB_MARK[(v.make ?? v.team) === 1 ? 1 : 0], dead ? A : MAT.PAINT, M('_mark'), 0, 0, 0.1);   // its side's band, fin and wing tips
  for (let i = 0; i < 4; i++) {
    joint(vPart, R, BB_PROPS[i][0], BB_PROPS[i][1], BB_PROPS[i][2], 0, 0, turn + i);
    w.box(vPart, 0, 0, 0, 1, 1, 1, paint, A, prop, 0, 0, info);
  }
  // the guns, each where its gunner aims (v.doorAims: the back's, the tail's), else laid ahead and astern
  const a = dead ? null : v.doorAims?.[0], b = dead ? null : v.doorAims?.[1], nose = v.pitch || 0;
  joint(vTur, R, SB_TOP[0], SB_TOP[1], SB_TOP[2], a ? a.yaw - v.yaw : 0, 0, 0);
  w.box(vTur, 0, 0, 0, 1, 1, 1, paint, A, M('_top'), 0, 0, info);
  joint(vGun, vTur, 0, SB_TWIN, 0, 0, Math.max(SB_LOW, a ? a.pitch - nose * Math.cos(a.yaw - v.yaw) : 0.12), 0);
  w.box(vGun, 0, 0, 0, 1, 1, 1, paint, A, twin, 0, 0, info);
  const off = b ? wrapAngle(b.yaw - v.yaw - Math.PI) : 0;
  joint(vGun, R, SB_TAIL[0], SB_TAIL[1], SB_TAIL[2], Math.PI + Math.max(-SB_TAIL_ARC[0], Math.min(SB_TAIL_ARC[0], off)), b ? Math.max(-SB_TAIL_ARC[1], Math.min(SB_TAIL_ARC[1], b.pitch + nose)) : 0, 0);
  w.box(vGun, 0, 0, 0, 1, 1, 1, paint, A, twin, 0, 0, info);
  joint(vGun, R, SB_BALL[0], SB_BALL[1], SB_BALL[2], 0, dead ? -0.5 : -0.12, 0);
  w.box(vGun, 0, 0, 0, 1, 1, 1, paint, A, twin, 0, 0, info);
  if (v.lights && !dead) bomberLights(w, R);
}
function writeSheetHflak(w, v, K, paint, A, band, dead) {
  const R = vRoot, M = (n) => lm(kn(K.sheet, n)), info = sheetInfo(v), turn = v.turret - v.yaw;
  w.box(R, 0, 0, 0, 1, 1, 1, paint, A, M('_base'), 0, 0, info);
  // the gunner's post in the pillbox under it: the column, the periscope's head turning with the turret (its grips where main.js puts the hands)
  joint(vPart, R, 1.6, -3.25, 0, 0, 0, 0);
  w.box(vPart, 0, 0, 0, 1, 1, 1, paint, A, M('_post'), 0, 0, info);
  joint(vSub, R, 1.6, -1.93, 0, turn, 0, 0);
  w.box(vSub, 0, 0, 0, 1, 1, 1, paint, A, M('_scope'), 0, 0, info);
  joint(vTur, R, 0, dead ? 0.55 : 0.38, 0, turn + (dead ? 0.5 : 0), 0, dead ? 0.15 : 0);   // (knocked out: thrown off its ring)
  w.box(vTur, 0, 0, 0, 1, 1, 1, paint, A, M('_turret'), 0, 0, info);
  w.box(vTur, 0, 0, 0, 1, 1, 1, dead ? DARK : band, dead ? A : MAT.CLOTH, M('_mark'));   // team stripe
  joint(vGun, vTur, 0, 0.92, -0.25, 0, dead ? -0.02 : v.gun, 0);
  w.box(vGun, 0, 0, 0, 1, 1, 1, paint, A, M('_gun'), 0, 0, info);
  w.box(vGun, 0, 0, dead ? 0 : (v.recoil || 0) * 0.55, 1, 1, 1, paint, A, M('_barrel'), 0, 0, info);   // (running back in its cradle)
}
// The armoured train's cars modelled in full (tools/blender/vehicles/train.py; VT.TRAIN_LOCO 10, VT.TRAIN_CAR 11), one
// sheet for both, in nobody's paint. v: as main.js draws it (drawTrainCar), its lod; v.wheel: how far its wheels have
// turned; v.lit: its front lamps' colour, null while they're out
export const TRAIN_LIT = [3, 2.6, 1.8];
const TRAIN_PAINT = [0.29, 0.3, 0.25], TRAIN_GUN = [0, 2.75, -3.2], TRAIN_LINK = [0, 0.95, 6];
export const trainSheet = () => MESH.atr_loco !== undefined && !globalThis.BF?.oldTrain;   // (BF.oldTrain = true: the one before, to compare)
// where a wagon's 30 mm stands: what turns on its ring, or (tip) the gun on its trunnions - tilted with the wagon up a grade
const tgM = mat4.create();
export function trainGun(out, v, tip) {
  const t = (v.turret ?? v.yaw) - v.yaw;
  mat4.compose(tgM, v.x, v.y, v.z, v.yaw, v.pitch || 0, 0, 1, 1, 1);
  return joint(out, tgM, TRAIN_GUN[0], TRAIN_GUN[1], TRAIN_GUN[2], t, tip ? (v.gun || 0) - (v.pitch || 0) * Math.cos(t) : 0, 0);
}
export function writeTrainCar(w, v) {
  LODK = v.lod ?? 0; FAR = LODK >= 2;
  const R = vRoot, M = (n) => lm(kn('atr', n)), info = sheetInfo(v), wagon = v.type === 11, put = (m, n) => w.box(m, 0, 0, 0, 1, 1, 1, TRAIN_PAINT, MAT.ARMOR, M(n), 0, 0, info);
  mat4.compose(R, v.x, v.y, v.z, v.yaw, v.pitch || 0, 0, 1, 1, 1);
  put(R, wagon ? '_wagon' : '_loco');
  for (const z of [-4.2, 4.2]) {
    joint(vPart, R, 0, 0, z, 0, 0, 0); put(vPart, '_bogie');
    for (const a of [-0.85, 0.85]) { joint(vSub, vPart, 0, 0.42, a, 0, -(v.wheel || 0) - z - a, 0); put(vSub, '_axle'); }
  }
  if (wagon) {
    joint(vPart, R, TRAIN_LINK[0], TRAIN_LINK[1], TRAIN_LINK[2], 0, 0, 0); put(vPart, '_link');   // (to the car behind it: the wagons face away from the locomotive)
    put(trainGun(vTur, v, false), '_mount'); put(trainGun(vGun, v, true), '_gun');
    const m = (v.mgYaw ?? v.yaw) - v.yaw, G = WAGON_MG;   // (the machine gun where its gunner's hands are: writeRider in main.js)
    joint(vPart, R, G.at[0] - Math.sin(m) * G.ring, G.y, -G.at[1] - Math.cos(m) * G.ring, m, 0, 0); put(vPart, '_pintle');
    joint(vGun, vPart, 0, 0, 0, 0, v.mgPitch || 0, 0); put(vGun, '_mg');
  }
  if (v.lit) for (const x of wagon ? [-0.95, 0.95] : [-0.9, 0.9]) w.box(R, x, wagon ? 1.75 : 1.55, wagon ? -6.06 : -5.97, 0.265, 0.265, 0.05, v.lit, MAT.EMISSIVE, SPH);
}
// An observation balloon (shared/kiteballoon.js; build_kiteballoon in build_models.py): o: { x, y, z, yaw, pitch },
// team: its band's colour, burn: 0..1 how far the fire has taken it (its envelope blackening and collapsing)
export const KB_CABLE = [0, -9.2, -2.2];
const KB_SKIN = [[0.66, 0.67, 0.62], [0.64, 0.58, 0.44]], KB_BAND = [[0.3, 0.42, 0.62], [0.78, 0.42, 0.12]], KB_CHAR = [0.06, 0.05, 0.045];
const kbCol = [0, 0, 0], kbM = mat4.create();
export function writeKiteBalloon(w, o, team, lod, burn = 0) {
  if (MESH.kb_envelope === undefined) return;
  LODK = lod; FAR = lod >= 2;
  const skin = KB_SKIN[team] || KB_SKIN[0], k = Math.min(1, burn);
  for (let i = 0; i < 3; i++) kbCol[i] = skin[i] + (KB_CHAR[i] - skin[i]) * k;
  mat4.compose(kbM, o.x, o.y, o.z, o.yaw, o.pitch || 0, 0, 1, 1, 1);
  mat4.multiply(cM, kbM, mat4.compose(vRoot, 0, 0, 0, 0, 0, 0, 1 - 0.78 * k, 1 - 0.85 * k, 1 - 0.7 * k));   // (burning up into a tangle)
  w.box(cM, 0, 0, 0, 1, 1, 1, kbCol, MAT.CLOTH, lm('kb_envelope'));
  w.box(cM, 0, 0, 0, 1, 1, 1, kbCol, MAT.CLOTH, lm('kb_fins'));
  if (k < 0.5) w.box(cM, 0, 0, 0, 1, 1, 1, KB_BAND[team] || KB_BAND[0], MAT.CLOTH, MESH.kb_band);
  if (!FAR && k < 0.3) w.box(kbM, 0, 0, 0, 1, 1, 1, DARK, MAT.METAL, MESH.kb_rig);
  if (k < 0.3) w.box(kbM, 0, 0, 0, 1, 1, 1, [0.45, 0.32, 0.18], MAT.WOOD, lm('kb_basket'));
}
// The hydro dam on the alpine maps (shared/dam.js; build_dam in build_models.py): its wall as 20 m sections along the
// crest (each reaching 130 m down: the valley hides what's below ground), the spillway's over the deepest part with its
// gate and the water down its chute, the powerhouse at the foot, the reservoir behind as a sheet of standing water.
// D: damSite's; lod: by distance; lights: the crest's lamps lit
const CONC = [0.6, 0.585, 0.55], ASPH = [0.1, 0.1, 0.1], STEELD = [0.18, 0.2, 0.22], FOAM = [0.82, 0.88, 0.9], LAKE = [0.04, 0.08, 0.09], LAMPD = [3.2, 2.9, 2.2];
const dM = mat4.create(), I4 = mat4.create();
export function writeDam(w, D, lod, lights) {
  LODK = lod; FAR = lod >= 2;
  if (MESH.dam_block === undefined) return;   // (the models not loaded yet)
  for (const b of D.blocks) {
    mat4.compose(dM, D.x, D.crest, b.z, D.yaw, 0, 0, 1, 1, 1);
    if (b.spill) {
      w.box(dM, 0, 0, 0, 1, 1, 1, CONC, MAT.CONCRETE, lm('dam_spill'), 0, 0, LANDMARK);
      w.box(dM, 0, 0, 0, 1, 1, 1, STEELD, MAT.PAINT, lm('dam_gate'), 0, 0, -1.5);
      w.box(dM, 0, 0, 0, 1, 1, 1, FOAM, MAT.PAINT, lm('dam_flow'), 0, 0, LANDMARK);
    } else {
      w.box(dM, 0, 0, 0, 1, 1, 1, CONC, MAT.CONCRETE, lm('dam_block'), 0, 0, LANDMARK);
      if (!FAR) w.box(dM, 0, 0, 0, 1, 1, 1, CONC, MAT.CONCRETE, lm('dam_crest'), 0, 0, LANDMARK);
      if (lights) w.box(dM, 0, 7.35, 7.2, 0.35, 0.25, 0.35, LAMPD, MAT.EMISSIVE, SPH);
    }
    if (!FAR) w.box(dM, 0, 0, 0, 1, 1, 1, ASPH, MAT.RUBBER, MESH.dam_road, 0, 0, LANDMARK);
  }
  const H = D.house;
  mat4.compose(dM, H.x, H.y - 0.5, H.z, D.yaw, 0, 0, 1, 1, 1);
  w.box(dM, 0, 0, 0, 1, 1, 1, CONC, MAT.CONCRETE, lm('dam_house'), 0, 0, LANDMARK);
  w.box(dM, 0, 0, 0, 1, 1, 1, DARK, MAT.METAL, lm('dam_house_dark'), 0, 0, LANDMARK);
  if (lights) for (const x of [-15, 0, 15]) w.box(dM, x, 12.5, 11.3, 9, 8, 0.1, [1.6, 1.4, 1.0], MAT.EMISSIVE);   // (its windows lit)
  // the reservoir: standing water from the dam's face back up the valley (lakeStrips: wherever the ground dips under it)
  const y = D.lake.y - 0.1;
  for (const r of D.strips || []) w.box(I4, (r.x0 + r.x1) / 2, y, (r.z0 + r.z1) / 2, r.x1 - r.x0 + 0.5, 0.2, r.z1 - r.z0 + 0.5, LAKE, MAT.WATER);
}

// The countryside maps' power station (shared/plant.js; build_plant in build_models.py): its two cooling towers, the
// turbine hall and the chimney, each on its own foundation (part.y: its foot). P: plantSite's; lights: night's lamps
const PL_CONC = [0.6, 0.585, 0.55], PL_HALL = [0.52, 0.47, 0.42], PL_WHITE = [0.85, 0.84, 0.8], PL_RED = [0.62, 0.1, 0.08], PL_LAMP = [3.4, 0.25, 0.15];
export function writePlant(w, P, lod, lights, blink) {
  LODK = lod; FAR = lod >= 2;
  if (MESH.plant_tower === undefined) return;
  for (const p of P.parts) {
    const S = P.scale ?? 1;   // (the models are a real station's size; it's drawn smaller: shared/plant.js PLANT.scale)
    mat4.compose(dM, p.x, p.y, p.z, P.yaw, 0, 0, S, S, S);
    if (p.kind === 'tower') {
      w.box(dM, 0, 0, 0, 1, 1, 1, PL_CONC, MAT.CONCRETE, lm('plant_tower'), 0, 0, LANDMARK);
      w.box(dM, 0, 0, 0, 1, 1, 1, DARK, MAT.RUBBER, lm('plant_tower_dark'), 0, 0, LANDMARK);
      if (blink) plantTowerLamps(w);   // (the rim's warning lamps)
    } else if (p.kind === 'hall') {
      w.box(dM, 0, 0, 0, 1, 1, 1, PL_HALL, MAT.CONCRETE, lm('plant_hall'), 0, 0, LANDMARK);
      w.box(dM, 0, 0, 0, 1, 1, 1, DARK, MAT.METAL, lm('plant_hall_dark'), 0, 0, LANDMARK);
      if (!FAR) w.box(dM, 0, 0, 0, 1, 1, 1, DARK, MAT.METAL, lm('plant_hall_gear'), 0, 0, LANDMARK);
      if (lights) for (const x of [-27, -9, 9, 27]) w.box(dM, x, 25, 15.35, 13, 13, 0.1, [1.7, 1.5, 1.1], MAT.EMISSIVE);   // (its windows lit)
    } else {
      w.box(dM, 0, 0, 0, 1, 1, 1, PL_WHITE, MAT.CONCRETE, lm('plant_chimney'), 0, 0, LANDMARK);
      w.box(dM, 0, 0, 0, 1, 1, 1, PL_RED, MAT.PAINT, lm('plant_bands'), 0, 0, -1.3);
      if (!FAR) w.box(dM, 0, 0, 0, 1, 1, 1, DARK, MAT.METAL, lm('plant_chimney_gear'), 0, 0, LANDMARK);
      if (blink) plantChimneyLamps(w);
    }
  }
}
function plantTowerLamps(w) { for (const a of [0, 2.1, 4.2]) w.box(dM, Math.cos(a) * 27.3, 113.4, Math.sin(a) * 27.3, 0.7, 0.7, 0.7, PL_LAMP, MAT.EMISSIVE, SPH); }
function plantChimneyLamps(w) { w.box(dM, 0, 154.6, 0, 1.0, 1.0, 1.0, PL_LAMP, MAT.EMISSIVE, SPH); w.box(dM, 4.2, 89, 0, 0.8, 0.8, 0.8, PL_LAMP, MAT.EMISSIVE, SPH); }
// the station's warning lamps alone (main.js drawPlant: the station itself is drawn once and kept, cachedDraw - only
// these blink)
export function writePlantLamps(w, P) {
  if (MESH.plant_tower === undefined) return;
  const S = P.scale ?? 1;
  for (const p of P.parts) {
    if (p.kind === 'hall') continue;
    mat4.compose(dM, p.x, p.y, p.z, P.yaw, 0, 0, S, S, S);
    if (p.kind === 'tower') plantTowerLamps(w); else plantChimneyLamps(w);
  }
}

// The desert maps' oil refinery (shared/refinery.js; build_refinery in build_models.py): each part one model at its
// layout's scale on its own foundation (part.y: its foot). Q: refinerySite's; flame: the flare's flicker (0..1)
const RF_PLINTH = [0.62, 0.58, 0.52], RF_STEEL = [0.62, 0.63, 0.62], RF_WHITE = [0.86, 0.86, 0.82], RF_TANK = [0.8, 0.78, 0.72], RF_RUST = [0.36, 0.25, 0.18], RF_PIPE = [0.5, 0.5, 0.48], RF_HEAT = [0.55, 0.52, 0.48], RF_GEAR = [0.18, 0.18, 0.18];
const RF_MESH = { column: [['ref_column', RF_STEEL, -1.5], ['ref_column_gear', RF_GEAR, -1.6, 1]], sphere: [['ref_sphere', RF_WHITE, -1.3], ['ref_sphere_legs', RF_GEAR, -1.6, 1]],
  tank: [['ref_tank', RF_TANK, -1.45], ['ref_tank_gear', RF_GEAR, -1.6, 1]], rack: [['ref_rack', RF_RUST, -1.7], ['ref_pipes', RF_PIPE, -1.5]],
  heater: [['ref_heater', RF_HEAT, -1.5]], flare: [['ref_flare', RF_STEEL, -1.5], ['ref_flare_bands', PL_RED, -1.3]] };   // (mesh, colour, its info: LANDMARK's -(1 + wear); 1: none when far)
const rfM = mat4.create();
export function writeRefinery(w, Q, lod, lights, blink, flame) {
  LODK = lod; FAR = lod >= 2;
  if (MESH.ref_column === undefined) return;
  for (const [x0, y0, z0, x1, y1, z1, r] of Q.pipes || []) w.box(cylMatrix(rfM, x0, y0, z0, x1, y1, z1, r), 0, 0, 0, 1, 1, 1, RF_PIPE, MAT.PAINT, CYL, 0, 0, -1.5);   // (the pipes between its parts: shared/refinery.js)
  for (const p of Q.parts) {
    if (p.foot !== undefined && p.y - p.foot > 0.2) {   // (its plinth, down to the lowest ground under it)
      const top = p.y + REFINERY.foot * 0.6;
      if (p.kind === 'rack' || p.kind === 'heater') { mat4.compose(dM, p.x, 0, p.z, Q.yaw + (p.yaw || 0), 0, 0, 1, 1, 1); w.box(dM, 0, (p.foot + top) / 2, 0, p.kind === 'rack' ? 20 : p.L + 1, top - p.foot, p.kind === 'rack' ? 3 : p.D + 1, RF_PLINTH, MAT.CONCRETE, BOX, 0, 0, -1); }
      else w.box(cylMatrix(rfM, p.x, p.foot, p.z, p.x, top, p.z, p.pr + 0.6), 0, 0, 0, 1, 1, 1, RF_PLINTH, MAT.CONCRETE, CYL, 0, 0, -1);
    }
    mat4.compose(dM, p.x, p.y, p.z, Q.yaw + (p.yaw || 0), 0, 0, p.s, p.s, p.s);
    for (const [name, col, info, near] of RF_MESH[p.kind]) if (!(near && FAR)) w.box(dM, 0, 0, 0, 1, 1, 1, col, MAT.PAINT, lm(name), 0, 0, info);
    if (p.kind === 'column' && blink) w.box(dM, 0, 60, 0, 0.7, 0.7, 0.7, PL_LAMP, MAT.EMISSIVE, SPH);
    if (p.kind === 'flare' && flame !== null) w.box(dM, 0, 77.5, 0, 1.6 + flame * 0.8, 2.2 + flame * 1.6, 1.6 + flame * 0.8, [4 + flame * 3, 1.6 + flame, 0.3], MAT.EMISSIVE, SPH);   // (the flame's hot core over the tip)
    if (p.kind === 'heater' && lights) w.box(dM, 0, 3.2, 6.5, 26, 1.2, 0.1, [2.4, 0.9, 0.3], MAT.EMISSIVE);   // (its burners glowing through the sight ports)
  }
}
// the refinery's moving part alone - the columns' blinking lamps and the flare's flickering core (main.js drawRefinery:
// the rest is drawn once and kept, cachedDraw)
export function writeRefineryLive(w, Q, blink, flame) {
  if (MESH.ref_column === undefined) return;
  for (const p of Q.parts) {
    if (p.kind !== 'flare' && !(blink && p.kind === 'column')) continue;
    mat4.compose(dM, p.x, p.y, p.z, Q.yaw + (p.yaw || 0), 0, 0, p.s, p.s, p.s);
    if (p.kind === 'column') w.box(dM, 0, 60, 0, 0.7, 0.7, 0.7, PL_LAMP, MAT.EMISSIVE, SPH);
    else w.box(dM, 0, 77.5, 0, 1.6 + flame * 0.8, 2.2 + flame * 1.6, 1.6 + flame * 0.8, [4 + flame * 3, 1.6 + flame, 0.3], MAT.EMISSIVE, SPH);
  }
}

// The desert maps' rocket launch site (shared/rocket.js; build_launchpad in build_models.py): the pad and its tower, the
// propellant spheres, the masts, the blockhouse, and the rocket - on the mount, or (t: s since its release, negative
// from ignition) climbing away downrange with its flame. Q: rocketSite's. -> the rocket's nozzle [x, y, z] and its
// direction (for the flame's light and the exhaust), or null
const LP_CONC = [0.66, 0.63, 0.58], LP_DARK = [0.14, 0.13, 0.12], LP_RED = [0.62, 0.22, 0.13], LP_ARM = [0.55, 0.55, 0.55], LR_WHITE = [0.9, 0.9, 0.88], LR_BLACK = [0.09, 0.09, 0.09];
const lpM = mat4.create(), rocketOut = { nozzle: [0, 0, 0], dir: [0, 1, 0], up: 0 };
export function writeRocket(w, Q, lod, lights, blink, t = null, flick = 1) {
  LODK = lod; FAR = lod >= 2;
  if (MESH.lp_pad === undefined) return null;
  const R = ROCKET, F = R.foot;
  for (const p of Q.parts) {
    if (p.foot !== undefined && p.y - p.foot > 0.2) {   // (its plinth, down to the lowest ground under it: the refinery's)
      const top = p.y + F * 0.6;
      if (p.kind === 'pad') { mat4.compose(dM, p.x, 0, p.z, Q.yaw, 0, 0, 1, 1, 1); w.box(dM, 0, (p.foot + top) / 2, 0, 60, top - p.foot, 60, RF_PLINTH, MAT.CONCRETE, BOX, 0, 0, LANDMARK); }
      else w.box(cylMatrix(rfM, p.x, p.foot, p.z, p.x, top, p.z, p.pr + 0.6), 0, 0, 0, 1, 1, 1, RF_PLINTH, MAT.CONCRETE, CYL, 0, 0, LANDMARK);
    }
    mat4.compose(dM, p.x, p.y, p.z, Q.yaw, 0, 0, p.s, p.s, p.s);
    if (p.kind === 'pad') { w.box(dM, 0, 0, 0, 1, 1, 1, LP_CONC, MAT.CONCRETE, lm('lp_pad'), 0, 0, LANDMARK); w.box(dM, 0, 0, 0, 1, 1, 1, LP_DARK, MAT.METAL, lm('lp_pad_dark'), 0, 0, LANDMARK); }
    else if (p.kind === 'tower') {
      w.box(dM, 0, 0, 0, 1, 1, 1, LP_RED, MAT.PAINT, lm('lp_tower'), 0, 0, -1.45);
      // the swing arms: back against the tower from ignition on (their hinge on its face toward the rocket)
      const swing = t === null ? 0 : Math.min(1, Math.max(0, (t + R.hold) / 2.2));
      const ease = swing * swing * (3 - 2 * swing);
      for (const y of R.arms) {
        mat4.compose(lpM, 0, 0, 0, Q.yaw + ease * 1.45, 0, 0, 1, 1, 1);
        const hx = p.x + Math.cos(Q.yaw) * -3.5, hz = p.z - Math.sin(Q.yaw) * -3.5;   // (the hinge: 3.5 m toward the rocket)
        lpM[12] = hx; lpM[13] = p.y + F + 1 + y; lpM[14] = hz;
        w.box(lpM, 0, 0, 0, 1, 1, 1, LP_ARM, MAT.PAINT, lm('lp_arm'), 0, 0, -1.3);
      }
      if (blink) w.box(dM, 0, F + 1 + R.TOWER + 3.4, 0, 0.8, 0.8, 0.8, PL_LAMP, MAT.EMISSIVE, SPH);
    } else if (p.kind === 'sphere') { w.box(dM, 0, 0, 0, 1, 1, 1, RF_WHITE, MAT.PAINT, lm('ref_sphere'), 0, 0, -1.3); if (!FAR) w.box(dM, 0, 0, 0, 1, 1, 1, RF_GEAR, MAT.PAINT, lm('ref_sphere_legs'), 0, 0, -1.6); }
    else if (p.kind === 'mast') { w.box(dM, 0, 0, 0, 1, 1, 1, RF_STEEL, MAT.PAINT, lm('lp_mast'), 0, 0, -1.5); if (blink) w.box(dM, 0, F + 90.4, 0, 0.6, 0.6, 0.6, PL_LAMP, MAT.EMISSIVE, SPH); }
    else if (p.kind === 'bunker') w.box(dM, 0, 0, 0, 1, 1, 1, LP_CONC, MAT.CONCRETE, lm('lp_bunker'), 0, 0, LANDMARK);
  }
  // the lightning masts' wires: a ring from top to top over the pad
  if (!FAR) {
    const ms = Q.parts.filter((p) => p.kind === 'mast'), order = [0, 1, 3, 2];
    for (let i = 0; i < 4; i++) {
      const a = ms[order[i]], b = ms[order[(i + 1) % 4]];
      if (a && b) w.box(cylMatrix(rfM, a.x, a.y + F + 90, a.z, b.x, b.y + F + 90, b.z, 0.04), 0, 0, 0, 1, 1, 1, LR_BLACK, MAT.METAL, CYL);
    }
  }
  // the rocket
  const L = t === null ? null : launchPath(t);
  if (L && t > R.gone) return null;
  const [x0, y0, z0] = Q.deck, up = L ? L.up : 0, dn = L ? L.down : 0, pitch = L ? -L.pitch : 0;
  const x = x0 + Q.down[0] * dn, y = y0 + up, z = z0 + Q.down[1] * dn;
  const shake = t !== null && t > -0.6 && t < 1.5 ? 0.04 * flick : 0;   // (straining at the hold-down)
  mat4.compose(lpM, x + shake, y, z, Q.yaw, pitch, 0, 1, 1, 1);
  w.box(lpM, 0, 0, 0, 1, 1, 1, LR_WHITE, MAT.PAINT, lm('lr_body'), 0, 0, -1.08);
  w.box(lpM, 0, 0, 0, 1, 1, 1, LR_BLACK, MAT.PAINT, lm('lr_dark'), 0, 0, -1.1);
  const boost = !L || L.boost;
  if (boost) for (let k = 0; k < 4; k++) {
    const a = (k + 0.5) / 4 * Math.PI * 2;
    w.box(lpM, Math.cos(a) * 2.85, 0, Math.sin(a) * 2.85, 1, 1, 1, LR_WHITE, MAT.PAINT, lm('lr_booster'), 0, 0, -1.08);
    w.box(lpM, Math.cos(a) * 2.85, 0, Math.sin(a) * 2.85, 1, 1, 1, LR_BLACK, MAT.PAINT, MESH.lr_booster_dark, 0, 0, -1.1);
  }
  // its flame: from ignition, white-hot at the bells, longer as it climbs into thinner air
  if (t !== null && t > -R.hold) {
    const k = Math.min(1, (t + R.hold) / 0.8), len = (12 + Math.min(22, up / 30)) * k * (0.9 + 0.1 * flick);
    const hot = [6 * k, 4.6 * k, 2.4 * k];
    w.box(lpM, 0, -len / 2, 0, 3.0, len, 3.0, hot, MAT.EMISSIVE, SPH);
    w.box(lpM, 0, -len * 0.18, 0, 1.4, len * 0.35, 1.4, [9 * k, 8.5 * k, 7 * k], MAT.EMISSIVE, SPH);
    if (boost) for (let i = 0; i < 4; i++) { const a = (i + 0.5) / 4 * Math.PI * 2; w.box(lpM, Math.cos(a) * 2.85, -len * 0.42, Math.sin(a) * 2.85, 1.7, len * 0.84, 1.7, hot, MAT.EMISSIVE, SPH); }
  }
  // the nozzle and the way it points (down the rocket), for the exhaust and the light
  rocketOut.nozzle[0] = x + lpM[4] * -1; rocketOut.nozzle[1] = y + lpM[5] * -1; rocketOut.nozzle[2] = z + lpM[6] * -1;
  rocketOut.dir[0] = lpM[4]; rocketOut.dir[1] = lpM[5]; rocketOut.dir[2] = lpM[6]; rocketOut.up = up;
  return rocketOut;
}

// the launch site's blinking lamps alone (main.js drawRocket: the site with its rocket standing is drawn once and kept)
export function writeRocketLamps(w, Q) {
  if (MESH.lp_pad === undefined) return;
  const R = ROCKET, F = R.foot;
  for (const p of Q.parts) {
    if (p.kind !== 'tower' && p.kind !== 'mast') continue;
    mat4.compose(dM, p.x, p.y, p.z, Q.yaw, 0, 0, p.s, p.s, p.s);
    if (p.kind === 'tower') w.box(dM, 0, F + 1 + R.TOWER + 3.4, 0, 0.8, 0.8, 0.8, PL_LAMP, MAT.EMISSIVE, SPH);
    else w.box(dM, 0, F + 90.4, 0, 0.6, 0.6, 0.6, PL_LAMP, MAT.EMISSIVE, SPH);
  }
}

// The crashed airliner (shared/wreck.js; build_airliner in build_models.py): each piece at its place along the furrow,
// on the lowest ground under it. Q: wreckSite's
const AW_WHITE = [0.86, 0.86, 0.84], AW_DARK = [0.08, 0.08, 0.09], AW_LIVERY = [0.12, 0.28, 0.52], AW_WING = [0.7, 0.71, 0.73];
export function writeWreck(w, Q, lod) {
  LODK = lod; FAR = lod >= 2;
  if (MESH.aw_aft === undefined) return;
  const W = WRECK, piece = (u, v, y, list) => {
    mat4.compose(dM, Q.x + Q.c * u + Q.s * v, y, Q.z - Q.s * u + Q.c * v, Q.yaw, 0, 0, 1, 1, 1);
    for (const [name, col, mat, wear, lv] of list) if (MESH[name] !== undefined) w.box(dM, 0, 0, 0, 1, 1, 1, col, mat, lv ? lm(name) : MESH[name], 0, 0, wear);
  };
  piece(W.tail[0], W.tail[2], Q.y.tail, [['aw_tail', AW_WHITE, MAT.PAINT, 0.45, 1], ['aw_tail_paint', AW_LIVERY, MAT.PAINT, 0.4], ['aw_tail_dark', AW_DARK, MAT.METAL, 0]]);
  piece(W.aft[0], W.aft[2], Q.y.aft, [['aw_aft', AW_WHITE, MAT.PAINT, 0.45, 1], ['aw_aft_dark', AW_DARK, MAT.METAL, 0, 1], ['aw_aft_paint', AW_LIVERY, MAT.PAINT, 0.4]]);
  piece(W.fwd[0], W.fwd[2], Q.y.fwd, [['aw_fwd', AW_WHITE, MAT.PAINT, 0.45, 1], ['aw_fwd_dark', AW_DARK, MAT.METAL, 0, 1], ['aw_fwd_paint', AW_LIVERY, MAT.PAINT, 0.4]]);
  piece(W.wing[0], W.wing[3], Q.y.wing, [['aw_wing', AW_WING, MAT.PAINT, 0.5]]);
  piece(W.engine[0], W.engine[1], Q.y.engine, [['aw_engine', AW_WHITE, MAT.PAINT, 0.5, 1], ['aw_engine_dark', AW_DARK, MAT.METAL, 0, 1]]);
}

// A wind turbine (shared/turbines.js; build_turbines in build_models.py): t: windFarm's { x, y, z, sea }; yaw: the
// nacelle's (its front, the hub, toward -Z); spin: the rotor's angle; lamp: its red aviation lamp lit (blinking at night)
const WT_WHITE = [0.88, 0.89, 0.9], WT_PILE = [0.22, 0.22, 0.23], WT_YELLOW = [0.85, 0.68, 0.1], wtM = mat4.create();
export function writeTurbine(w, t, lod, yaw, spin, lamp) {
  LODK = lod; FAR = lod >= 2;
  if (MESH.wt_tower === undefined) return;
  const H = TURBINES.hub, foot = t.sea ? TURBINES.deck : t.y;
  if (t.sea) {
    mat4.compose(wtM, t.x, 0, t.z, 0, 0, 0, 1, 1, 1);
    w.box(wtM, 0, 0, 0, 1, 1, 1, WT_PILE, MAT.PAINT, MESH.wt_base, 0, 0, 0.6);
    w.box(wtM, 0, 0, 0, 1, 1, 1, WT_YELLOW, MAT.PAINT, lm('wt_base_yellow'), 0, 0, 0.4);
  }
  mat4.compose(wtM, t.x, foot, t.z, 0, 0, 0, 1, 1, 1);
  w.box(wtM, 0, 0, 0, 1, 1, 1, WT_WHITE, MAT.PAINT, lm('wt_tower'), 0, 0, 0.15);
  if (yaw !== null) writeTurbineHead(w, t, lod, yaw, spin, lamp);
}
// a turbine's nacelle, hub and blades alone (main.js drawTurbines: the towers are drawn once and kept, cachedDraw;
// these turn with the wind)
export function writeTurbineHead(w, t, lod, yaw, spin, lamp) {
  LODK = lod; FAR = lod >= 2;
  if (MESH.wt_tower === undefined) return;
  const H = TURBINES.hub, foot = t.sea ? TURBINES.deck : t.y;
  mat4.compose(wtM, t.x, foot + H, t.z, yaw, 0, 0, 1, 1, 1);
  w.box(wtM, 0, 0, 0, 1, 1, 1, WT_WHITE, MAT.PAINT, lm('wt_nacelle'), 0, 0, 0.15);
  w.box(wtM, 0, 1.9, -4.2, 1, 1, 1, WT_WHITE, MAT.PAINT, lm('wt_hub'), 0, 0, 0.1);
  if (lamp) w.box(wtM, 0, 3.9, 5.5, 0.5, 0.5, 0.5, PL_LAMP, MAT.EMISSIVE, SPH);
  // the blades, about the rotor's axis (the nacelle's Z): its centre 1.9 m up, 4.6 m ahead
  const c = Math.cos(yaw), sn = Math.sin(yaw), hx = t.x - sn * 4.6, hz = t.z - c * 4.6;
  for (let k = 0; k < 3; k++) {
    mat4.compose(wtM, hx, foot + H + 1.9, hz, yaw, 0, spin + k * 2.0944, 1, 1, 1);
    w.box(wtM, 0, 0, 0, 1, 1, 1, WT_WHITE, MAT.PAINT, lm('wt_blade'), 0, 0, 0.1);
  }
}

// The alpine maps' radio telescope (shared/telescope.js; build_telescope in build_models.py): its pad and pedestal, the
// mount turned to az, the dish tipped up el about its axis. S: telescopeSite's
const RT_CONC = [0.64, 0.62, 0.58], RT_WHITE = [0.9, 0.9, 0.88], RT_DARK = [0.09, 0.09, 0.1], rtM = mat4.create();
export function writeTelescope(w, S, lod, az, el, lamp) {
  LODK = lod; FAR = lod >= 2;
  if (MESH.rt_base === undefined) return;
  const T = TELESCOPE;
  w.box(cylMatrix(rfM, S.x, S.foot, S.z, S.x, S.y, S.z, T.r), 0, 0, 0, 1, 1, 1, RT_CONC, MAT.CONCRETE, CYL);   // (its pad, down to the lowest ground under it)
  mat4.compose(rtM, S.x, S.y, S.z, 0, 0, 0, 1, 1, 1);
  w.box(rtM, 0, 0, 0, 1, 1, 1, RT_CONC, MAT.CONCRETE, lm('rt_base'));
  if (!FAR) w.box(rtM, 0, 0, 0, 1, 1, 1, RT_DARK, MAT.METAL, MESH.rt_dark);
  mat4.compose(rtM, S.x, S.y + 12, S.z, az, 0, 0, 1, 1, 1);
  w.box(rtM, 0, 0, 0, 1, 1, 1, RT_WHITE, MAT.PAINT, lm('rt_mount'), 0, 0, 0.15);
  if (lamp) w.box(rtM, 0, 7.0, 5.2, 0.5, 0.5, 0.5, PL_LAMP, MAT.EMISSIVE, SPH);
  mat4.compose(rtM, S.x, S.y + T.axis, S.z, az, el, 0, 1, 1, 1);
  w.box(rtM, 0, 0, 0, 1, 1, 1, RT_WHITE, MAT.PAINT, lm('rt_dish'), 0, 0, 0.1);
  if (lamp) w.box(rtM, 0, 0, -16.2, 0.5, 0.5, 0.5, PL_LAMP, MAT.EMISSIVE, SPH);   // (at the focus)
}

// The archipelago's freighter run aground (shared/freighter.js; build_freighter in build_models.py): heeled over and
// down by the stern on its reef, its paint long gone to rust. Q: freighterSite's
const FW_RUST = [0.2, 0.12, 0.09], FW_BOOT = [0.36, 0.1, 0.06], FW_WHITE = [0.78, 0.76, 0.72], FW_DARK = [0.07, 0.07, 0.07], FW_DECK = [0.36, 0.25, 0.15];
export function writeFreighter(w, Q, lod, hull = FW_RUST) {   // (hull: its paint; the convoy at sea's own)
  LODK = lod; FAR = lod >= 2;
  if (MESH.fw_hull === undefined) return;
  mat4.compose(dM, Q.x, Q.y, Q.z, Q.yaw, Q.trim, Q.list, 1, 1, 1);
  w.box(dM, 0, 0, 0, 1, 1, 1, hull, MAT.PAINT, lm('fw_hull'), 0, 0, 0.55);
  w.box(dM, 0, 0, 0, 1, 1, 1, FW_BOOT, MAT.PAINT, lm('fw_boot'), 0, 0, 0.5);
  w.box(dM, 0, 0, 0, 1, 1, 1, FW_WHITE, MAT.PAINT, lm('fw_house'), 0, 0, 0.45);
  if (!FAR) w.box(dM, 0, 0, 0, 1, 1, 1, FW_DARK, MAT.METAL, lm('fw_dark'));
  w.box(dM, 0, 0, 0, 1, 1, 1, FW_DECK, MAT.PAINT, lm('fw_deck'), 0, 0, 0.6);
}

// The archipelago's hospital ship (shared/medevac.js seaSites; main.js drawMedevac; build_hospital_ship in
// build_models.py): white with a green band and red crosses, a helideck forward where its medevac helicopter sits.
// ship: { x, z, yaw }; lamps: night (the helideck's edge lights, the mastheads)
const HS_WHITE = [0.86, 0.86, 0.83], HS_GREEN = [0.08, 0.36, 0.2], HS_RED = [0.72, 0.06, 0.05], HS_DECK = [0.34, 0.37, 0.35], HS_HELI = [0.28, 0.3, 0.29], HS_ORANGE = [0.95, 0.48, 0.08], hsM = mat4.create();
export const HS_HELIDECK = [0, 10.4, -46];   // (its middle and top, in the ship: MEDEVAC.sea's deck and heli)
export function writeHospitalShip(w, ship, lod, lamps) {
  LODK = lod; FAR = lod >= 2;
  if (MESH.hs_hull === undefined) return;
  mat4.compose(hsM, ship.x, 0, ship.z, ship.yaw, 0, 0, 1, 1, 1);
  w.box(hsM, 0, 0, 0, 1, 1, 1, HS_WHITE, MAT.PAINT, lm('hs_hull'), 0, 0, 0.15);
  w.box(hsM, 0, 0, 0, 1, 1, 1, [0.4, 0.1, 0.07], MAT.PAINT, lm('hs_boot'), 0, 0, 0.3);
  w.box(hsM, 0, 0, 0, 1, 1, 1, HS_GREEN, MAT.PAINT, lm('hs_band'), 0, 0, 0.1);
  w.box(hsM, 0, 0, 0, 1, 1, 1, HS_DECK, MAT.PAINT, lm('hs_deck'), 0, 0, 0.35);
  w.box(hsM, 0, 0, 0, 1, 1, 1, HS_WHITE, MAT.PAINT, lm('hs_house'), 0, 0, 0.12);
  w.box(hsM, 0, 0, 0, 1, 1, 1, HS_RED, MAT.PAINT, lm('hs_red'), 0, 0, 0.05);
  w.box(hsM, 0, 0, 0, 1, 1, 1, HS_HELI, MAT.METAL, lm('hs_heli'));
  w.box(hsM, 0, 0, 0, 1, 1, 1, HS_ORANGE, MAT.PAINT, lm('hs_boats'), 0, 0, 0.1);
  if (!FAR) {
    w.box(hsM, 0, 0, 0, 1, 1, 1, [0.07, 0.07, 0.08], MAT.METAL, lm('hs_dark'));
    w.box(hsM, 0, 0, 0, 1, 1, 1, HS_WHITE, MAT.PAINT, lm('hs_rail'), 0, 0, 0.15);
    w.box(hsM, 0, 0, 0, 1, 1, 1, [0.95, 0.95, 0.93], MAT.CLOTH, MESH.hs_mark);
  }
  if (lamps) {   // (the helideck's edge lights, green; the mastheads)
    const [hx, hy, hz] = HS_HELIDECK;
    for (let k = 0; k < 12; k++) { const a = k * Math.PI / 6; w.box(hsM, hx + Math.cos(a) * 9.4, hy + 0.12, hz + Math.sin(a) * 9.4, 0.4, 0.2, 0.4, [0.4, 1.4, 0.5], MAT.EMISSIVE); }
    w.box(hsM, 0, 28.3, -10, 0.6, 0.6, 0.6, [3, 3, 2.8], MAT.EMISSIVE, SPH);
    w.box(hsM, 0, 9.2, -70.6, 0.5, 0.5, 0.5, [3, 3, 2.8], MAT.EMISSIVE, SPH);
  }
}

// The airship (shared/airship.js; build_airship in build_models.py): o: airshipAt's, spin: its propellers' angle,
// lamps: its navigation lights lit (night)
const AS_SKIN = [0.74, 0.75, 0.77], AS_BAND = [0.2, 0.2, 0.22], AS_CAR = [0.25, 0.25, 0.26], AS_DARK = [0.06, 0.06, 0.06];
export function writeAirship(w, o, lod, spin, lamps) {
  LODK = lod; FAR = lod >= 2;
  if (MESH.as_envelope === undefined) return;
  mat4.compose(dM, o.x, o.y, o.z, o.yaw, o.pitch, o.roll, 1, 1, 1);
  w.box(dM, 0, 0, 0, 1, 1, 1, AS_SKIN, MAT.PAINT, lm('as_envelope'), 0, 0, 0.12);
  w.box(dM, 0, 0, 0, 1, 1, 1, AS_BAND, MAT.PAINT, lm('as_band'), 0, 0, 0.2);
  w.box(dM, 0, 0, 0, 1, 1, 1, AS_SKIN, MAT.PAINT, lm('as_fins'), 0, 0, 0.12);
  w.box(dM, 0, 0, 0, 1, 1, 1, AS_CAR, MAT.PAINT, lm('as_gondola'), 0, 0, 0.2);
  w.box(dM, 0, 0, 0, 1, 1, 1, AS_DARK, MAT.METAL, lm('as_dark'));
  w.box(dM, 0, 0, 0, 1, 1, 1, AS_CAR, MAT.PAINT, lm('as_pods'), 0, 0, 0.3);
  if (!FAR) for (const x of [-7.5, 7.5]) {
    const M = mat4.multiply(cM, dM, mat4.compose(vRoot, x, -10.2, 1.6, 0, 0, spin * (x > 0 ? 1 : -1), 1, 1, 1));
    w.box(M, 0, 0, 0, 1, 1, 1, AS_DARK, MAT.METAL, MESH.as_prop);
  }
  if (lamps) {   // (port red, starboard green, white at the tail, a red beacon under the car)
    w.box(dM, -12.1, 0, -8, 0.5, 0.5, 0.5, [3.4, 0.2, 0.15], MAT.EMISSIVE, SPH);
    w.box(dM, 12.1, 0, -8, 0.5, 0.5, 0.5, [0.2, 3.0, 0.4], MAT.EMISSIVE, SPH);
    w.box(dM, 0, 0, 55.2, 0.5, 0.5, 0.5, [3, 3, 2.8], MAT.EMISSIVE, SPH);
  }
}

// The artillery duel (shared/artillery.js; build_howitzer in build_models.py). writeBatteryStill: a battery's guns'
// carriages, each in its horseshoe of sandbags open at the back, ammunition boxes behind it (cached: they stand still);
// writeBarrels: their barrels at ARTY.elev, each pulled back by recoil[k] (m) along its bore. Each side's guns in its
// own paint
export const HZ_PAINT = [[0.3, 0.34, 0.29], [0.44, 0.38, 0.26]];
const HZ_DARK = [0.1, 0.1, 0.1], HZ_BAG = [0.5, 0.45, 0.33], HZ_BOX = [0.3, 0.27, 0.18], hzM = mat4.create();
export function writeBatteryStill(w, A, lod) {
  LODK = lod; FAR = lod >= 2;
  if (MESH.hz_carriage === undefined) return;
  const col = HZ_PAINT[A.team];
  for (const g of A.guns) {
    mat4.compose(dM, g.x, g.y, g.z, A.yaw, 0, 0, 1, 1, 1);
    w.box(dM, 0, 0, 0, 1, 1, 1, col, MAT.PAINT, lm('hz_carriage'), 0, 0, 0.45);
    w.box(dM, 0, 0, 0, 1, 1, 1, HZ_DARK, MAT.RUBBER, lm('hz_dark'));
    // the sandbags: a horseshoe round it, open behind (+Z), and boxes of shells behind the trails
    for (const [x, z, sx, sz] of [[0, -3.6, 5.6, 1.2], [-3.2, -2.2, 1.2, 3.4], [3.2, -2.2, 1.2, 3.4], [-3.4, 1.4, 1.2, 3.8], [3.4, 1.4, 1.2, 3.8]])
      w.box(dM, x, 0.45, z, sx, 0.9, sz, HZ_BAG, MAT.SANDBAG, BOX);
    if (!FAR) for (const x of [-1.2, 0, 1.2]) w.box(dM, x, 0.25, 6.2, 0.9, 0.5, 0.45, HZ_BOX, MAT.WOOD, BOX);
  }
}
export function writeBarrels(w, A, recoil) {
  if (MESH.hz_barrel === undefined) return;
  const col = HZ_PAINT[A.team];
  for (let k = 0; k < A.guns.length; k++) {
    const g = A.guns[k];
    mat4.compose(dM, g.x, g.y, g.z, A.yaw, 0, 0, 1, 1, 1);
    mat4.multiply(hzM, dM, mat4.compose(vRoot, 0, 1.55, 0, 0, ARTY.elev, 0, 1, 1, 1));
    w.box(hzM, 0, 0, recoil[k] || 0, 1, 1, 1, col, MAT.PAINT, MESH.hz_barrel, 0, 0, 0.45);
  }
}
// where gun k's muzzle is and which way it points: -> [x, y, z, dx, dy, dz]
export function muzzleOf(A, k, out = [0, 0, 0, 0, 0, 0]) {
  const g = A.guns[k], c = Math.cos(ARTY.elev), sE = Math.sin(ARTY.elev), dx = -Math.sin(A.yaw), dz = -Math.cos(A.yaw);
  out[0] = g.x + dx * c * 5.6; out[1] = g.y + 1.55 + sE * 5.6; out[2] = g.z + dz * c * 5.6;
  out[3] = dx * c; out[4] = sE; out[5] = dz * c;
  return out;
}
// The archipelago's destroyers (shared/warships.js; build_warship in build_models.py): o: shipAt's (plus y, its bob),
// team: whose (each navy's grey), aims: each turret's turn off its rest (forward 0, aft about), recoil: each gun's (m)
export const WS_PAINT = [[0.23, 0.25, 0.28], [0.28, 0.265, 0.24]];
export const WS_TURRETS = [[0, 7.6, -36, 0], [0, 5.6, 47, Math.PI]];   // (x, y, z, rest yaw: each turret's place on the hull)
const WS_BOOT = [0.3, 0.1, 0.08], WS_DARK = [0.06, 0.07, 0.08], wsM = mat4.create();
// a rocket-artillery launcher (main.js drawMlrs): a six-wheeled truck, its cab, and the launcher on the rear deck - a
// pod of rockets raised to `elev` toward the enemy (its pivot at the back, its face toward local -Z). Primitives only:
// it's never nearer than ~200 m
const mlM = mat4.create(), mlP = mat4.create(), mlW = mat4.create(), ML_DARK = [0.08, 0.08, 0.08];
export function writeMlrs(w, u, yaw, team, elev, lod) {
  const col = TEAM_PAINT[team] || TEAM_PAINT[0];
  mat4.compose(mlM, u.x, u.y, u.z, yaw, 0, 0, 1, 1, 1);
  w.box(mlM, 0, 1.0, 0, 2.4, 0.4, 8.4, ML_DARK, MAT.METAL);   // the chassis
  w.box(mlM, 0, 1.95, -3.05, 2.5, 1.5, 2.1, col, MAT.ARMOR);   // the cab
  w.box(mlM, 0, 2.25, -4.11, 2.2, 0.55, 0.04, ML_DARK, MAT.GLASS);
  w.box(mlM, 0, 1.45, 1.4, 2.3, 0.5, 4.6, col, MAT.ARMOR);   // the deck and turntable
  if (lod < 2) for (const z of [-3.0, 1.0, 2.6]) for (const sx of SIDES) { joint(mlW, mlM, sx * 1.1, 0.55, z, Math.PI / 2, 0, 0); w.box(mlW, 0, 0, 0, 1.1, 1.1, 0.45, ML_DARK, MAT.RUBBER, CYL); }
  joint(mlP, mlM, 0, 1.75, 3.2, 0, elev, 0);   // the pod, on its pivot at the back
  w.box(mlP, 0, 0.6, -2.1, 2.3, 1.2, 4.3, col, MAT.ARMOR);
  w.box(mlP, 0, 0.6, -4.27, 2.1, 1.0, 0.04, ML_DARK, MAT.METAL);   // its face: the tubes' mouths
  if (lod < 2) w.box(mlP, 0, -0.1, -1.0, 0.5, 0.5, 1.2, ML_DARK, MAT.METAL);   // the ram under it
}
// a supply truck (main.js drawSupply): a six-wheeled lorry - cab, a cargo bed under a canvas tilt - on mlM's
// chassis colours; its headlamps lit at night. Primitives only: it's never nearer than ~90 m
const TR_CANVAS = [[0.27, 0.29, 0.2], [0.42, 0.37, 0.26]], TR_LAMP = [3.2, 2.9, 2.2];
export function writeTruck(w, o, team, lod, lights) {
  const col = TEAM_PAINT[team] || TEAM_PAINT[0];
  mat4.compose(mlM, o.x, o.y, o.z, o.yaw, o.pitch || 0, o.roll || 0, 1, 1, 1);
  w.box(mlM, 0, 0.95, 0.3, 2.3, 0.35, 7.4, ML_DARK, MAT.METAL);   // the chassis
  w.box(mlM, 0, 1.8, -2.75, 2.4, 1.5, 1.9, col, MAT.ARMOR);   // the cab
  w.box(mlM, 0, 2.15, -3.71, 2.1, 0.55, 0.04, ML_DARK, MAT.GLASS);
  w.box(mlM, 0, 1.55, 1.15, 2.45, 0.6, 5.0, col, MAT.ARMOR);   // the bed's sides
  w.box(mlM, 0, 2.6, 1.15, 2.4, 1.5, 4.9, TR_CANVAS[team] || TR_CANVAS[0], MAT.CLOTH);   // its canvas tilt
  if (lod < 2) for (const z of [-2.7, 1.0, 2.5]) for (const sx of SIDES) { joint(mlW, mlM, sx * 1.05, 0.5, z, Math.PI / 2, 0, 0); w.box(mlW, 0, 0, 0, 1.0, 1.0, 0.4, ML_DARK, MAT.RUBBER, CYL); }
  for (const sx of SIDES) w.box(mlM, sx * 0.85, 1.35, -3.72, 0.3, 0.22, 0.05, lights ? TR_LAMP : C_LAMPOFF, lights ? MAT.EMISSIVE : MAT.GLASS);
}
// a landing craft (main.js drawLanding): an 11 m plywood-and-steel boat, open well, armoured ramp at the bow hinged at
// its foot (o.ramp 0 up .. 1 down, lying out over the sand), the coxswain's station aft; its origin the waterline
// amidships, its bow local -Z. Primitives only: it's never nearer than ~100 m
const lcM = mat4.create(), lcR = mat4.create(), LC_DARK = [0.1, 0.11, 0.1], LC_WELL = [0.13, 0.12, 0.1], LC_PAINT = [[0.11, 0.13, 0.12], [0.15, 0.14, 0.11]];   // (olive drab: the warships' grey had read as white concrete on the beach)
export function writeLandingCraft(w, o, team, lod) {
  const col = LC_PAINT[team] || LC_PAINT[0];
  mat4.compose(lcM, o.x, o.y, o.z, o.yaw, o.pitch || 0, o.roll || 0, 1, 1, 1);
  joint(lcR, lcM, 0, -0.35, -4.85, 0, -(Math.PI / 2 + 0.22) * (o.ramp || 0), 0);   // the ramp on its hinge at the bow's foot
  if (MESH.lc_hull !== undefined) {   // (build_landing_craft)
    LODK = lod; FAR = lod >= 2;
    w.box(lcM, 0, 0, 0, 1, 1, 1, col, MAT.PAINT, lm('lc_hull'), 0, 0, 0.5);
    w.box(lcM, 0, 0, 0, 1, 1, 1, LC_WELL, MAT.WOOD, lm('lc_well'));
    if (!FAR) w.box(lcM, 0, 0, 0, 1, 1, 1, LC_DARK, MAT.METAL, lm('lc_dark'));
    w.box(lcR, 0, 0, 0, 1, 1, 1, col, MAT.PAINT, lm('lc_ramp'), 0, 0, 0.6);
    return;
  }
  // (until the meshes are in: boxes)
  w.box(lcM, 0, -0.35, 0.55, 3.2, 1.0, 9.9, col, MAT.PAINT, undefined, 0, 0, 0.5);
  for (const sx of SIDES) w.box(lcM, sx * 1.55, 0.55, 0.35, 0.12, 1.4, 10.3, col, MAT.PAINT, undefined, 0, 0, 0.5);
  w.box(lcM, 0, 0.55, 5.45, 3.2, 1.4, 0.12, col, MAT.PAINT, undefined, 0, 0, 0.5);
  w.box(lcM, 0, 0.16, 0.2, 2.98, 0.05, 9.2, LC_WELL, MAT.WOOD);
  w.box(lcR, 0, 1.05, 0, 3.1, 2.1, 0.14, col, MAT.PAINT, undefined, 0, 0, 0.6);
}
export function writeWarship(w, o, team, lod, aims, recoil) {
  LODK = lod; FAR = lod >= 2;
  if (MESH.ws_hull === undefined) return;
  const col = WS_PAINT[team] || WS_PAINT[0];
  mat4.compose(dM, o.x, o.y, o.z, o.yaw, 0, o.roll, 1, 1, 1);
  w.box(dM, 0, 0, 0, 1, 1, 1, col, MAT.PAINT, lm('ws_hull'), 0, 0, 0.3);
  w.box(dM, 0, 0, 0, 1, 1, 1, WS_BOOT, MAT.PAINT, lm('ws_boot'), 0, 0, 0.4);
  w.box(dM, 0, 0, 0, 1, 1, 1, col, MAT.PAINT, lm('ws_super'), 0, 0, 0.25);
  w.box(dM, 0, 0, 0, 1, 1, 1, WS_DARK, MAT.METAL, lm('ws_dark'));
  for (let k = 0; k < 2; k++) {
    const [x, y, z, r] = WS_TURRETS[k];
    mat4.multiply(cM, dM, mat4.compose(vRoot, x, y, z, r + (aims[k] || 0), 0, 0, 1, 1, 1));
    w.box(cM, 0, 0, 0, 1, 1, 1, col, MAT.PAINT, lm('ws_turret'), 0, 0, 0.25);
    mat4.multiply(wsM, cM, mat4.compose(vRoot, 0, 1.5, -1.6, 0, WARSHIPS.elev, 0, 1, 1, 1));
    w.box(wsM, 0, 0, recoil[k] || 0, 1, 1, 1, col, MAT.PAINT, lm('ws_barrel'), 0, 0, 0.3);
  }
}
// where turret k's muzzle is and which way it points: -> [x, y, z, dx, dy, dz]
export function warshipMuzzle(o, k, aim, out = [0, 0, 0, 0, 0, 0]) {
  const [x, y, z, r] = WS_TURRETS[k], c = Math.cos(o.yaw), s = Math.sin(o.yaw), ty = o.yaw + r + aim, e = WARSHIPS.elev;
  const tx = o.x + x * c + z * s, tz = o.z - x * s + z * c;   // (the turret's middle)
  const fx = -Math.sin(ty), fz = -Math.cos(ty), ce = Math.cos(e), se = Math.sin(e);
  out[0] = tx + fx * (1.6 + 7.1 * ce); out[1] = (o.y || 0) + y + 1.5 + 7.1 * se; out[2] = tz + fz * (1.6 + 7.1 * ce);
  out[3] = fx * ce; out[4] = se; out[5] = fz * ce;
  return out;
}
// The alpine summer maps' hot-air balloons (shared/balloons.js; build_balloon in build_models.py): o: balloonAt's (the
// basket's floor), col: its two colours (alternate gores); its envelope filling from the basket before lift-off and
// emptying into it after landing (o.inflate), the burner's flare at the mouth (o.burn)
const HB_BASKET = [0.45, 0.32, 0.18], HB_DARK = [0.12, 0.12, 0.12], HB_FLAME = [6, 3.2, 0.9];
export function writeBalloon(w, o, col, lod) {
  LODK = lod; FAR = lod >= 2;
  if (MESH.hb_gore_a === undefined) return;
  mat4.compose(dM, o.x, o.y, o.z, o.yaw, 0, 0, 1, 1, 1);
  w.box(dM, 0, 0, 0, 1, 1, 1, HB_BASKET, MAT.WOOD, MESH.hb_basket);
  if (!FAR) w.box(dM, 0, 0, 0, 1, 1, 1, HB_DARK, MAT.METAL, MESH.hb_dark);
  const k = Math.max(0.05, o.inflate);
  if (o.inflate > 0.04) {
    mat4.multiply(cM, dM, mat4.compose(vRoot, 0, 1.2 * (1 - k), 0, 0, 0, 0, k, k, k));
    w.box(cM, 0, 0, 0, 1, 1, 1, col[0], MAT.CLOTH, lm('hb_gore_a'));
    w.box(cM, 0, 0, 0, 1, 1, 1, col[1], MAT.CLOTH, lm('hb_gore_b'));
  }
  if (o.burn) w.box(dM, 0, 3.9, 0, 0.7, 1.6, 0.7, HB_FLAME, MAT.EMISSIVE, SPH);
}
// The alpine summer maps' waterfall (shared/waterfall.js), from primitives: a ribbon of white water laid down its course
// (each piece a box along it, a little off the face, widening as it falls) and the pool at its foot
const WF_WATER = [0.95, 0.97, 0.98], WF_POOL = [0.2, 0.3, 0.32];
export function writeWaterfall(w, Q) {
  const P = Q.pts;
  for (let i = 0; i + 1 < P.length; i++) {
    const a = P[i], b = P[i + 1], lx = b[0] - a[0], ly = b[1] - a[1], lz = b[2] - a[2], L = Math.hypot(lx, ly, lz);
    if (L < 0.01) continue;
    const ax = lx / L, ay = ly / L, az = lz / L;
    let cx = az, cz = -ax;   // (across: level, square to it; turned so the normal below points up and the frame stays right-handed)
    const cl = Math.hypot(cx, cz) || 1; cx /= cl; cz /= cl;
    if (az * cx - ax * cz < 0) { cx = -cx; cz = -cz; }
    const nx = ay * cz, ny = az * cx - ax * cz, nz = -ay * cx;   // (its face's normal: along x across, out of the face)
    const width = 7 + 9 * (i / Math.max(1, P.length - 2));
    dM[0] = cx; dM[1] = 0; dM[2] = cz; dM[3] = 0;
    dM[4] = nx; dM[5] = ny; dM[6] = nz; dM[7] = 0;
    dM[8] = ax; dM[9] = ay; dM[10] = az; dM[11] = 0;
    dM[12] = (a[0] + b[0]) / 2 + nx * 0.7; dM[13] = (a[1] + b[1]) / 2 + ny * 0.7; dM[14] = (a[2] + b[2]) / 2 + nz * 0.7; dM[15] = 1;
    w.box(dM, 0, 0, 0, width, 0.4, L + 1.2, WF_WATER, MAT.PAINT, BOX);
  }
  const f = Q.foot;
  w.box(cylMatrix(rfM, f[0], f[1] - 0.6, f[2], f[0], f[1] + 0.35, f[2], 11), 0, 0, 0, 1, 1, 1, WF_POOL, MAT.WATER, CYL);
}
// The archipelago's regatta (shared/regatta.js; build_yacht in build_models.py): a yacht at o (yachtAt's), heeled by
// `heel` (radians, mat4.compose's roll: to leeward), its sails trimmed out `trim` (radians about the mast; + to its
// right), its spinnaker set in `col` when `spin`
const YT_HULL = [0.9, 0.9, 0.88], YT_GEAR = [0.38, 0.39, 0.4], YT_SAIL = [0.94, 0.94, 0.92];
export const YT_COLS = [[0.85, 0.15, 0.1], [0.1, 0.3, 0.75], [0.95, 0.75, 0.1], [0.1, 0.55, 0.3], [0.9, 0.4, 0.05], [0.55, 0.15, 0.55]];
export function writeYacht(w, o, lod, heel, trim, spin, col) {
  LODK = lod; FAR = lod >= 2;
  if (MESH.yt_hull === undefined) return;
  mat4.compose(dM, o.x, 0.05, o.z, o.yaw, 0, heel, 1, 1, 1);
  w.box(dM, 0, 0, 0, 1, 1, 1, YT_HULL, MAT.PAINT, lm('yt_hull'), 0, 0, 0.1);
  w.box(dM, 0, 0, 0, 1, 1, 1, YT_GEAR, MAT.METAL, MESH.yt_gear);
  mat4.multiply(cM, dM, mat4.compose(vRoot, 0, 0, -1, trim, 0, 0, 1, 1, 1));
  w.box(cM, 0, 0, 0, 1, 1, 1, YT_SAIL, MAT.CLOTH, MESH.yt_sail);
  if (spin) w.box(dM, 0, 0, 0, 1, 1, 1, col, MAT.CLOTH, lm('yt_spin'));
}
// The alpine winter maps' chairlift (shared/chairlift.js), from primitives. writeChairliftStill: its towers (a steel pole,
// a crossarm with a sheave train at each end), the haul rope over them both ways and the two stations (a shed round the
// bull wheel on a concrete base, a pitched roof); writeChairs: the chairs where chairAt has them at t (hanger, seat,
// back, footrest), within `near` m of the eye
const CL_STEEL = [0.38, 0.4, 0.42], CL_ROPE = [0.12, 0.12, 0.12], CL_SHED = [0.62, 0.22, 0.14], CL_ROOF = [0.22, 0.22, 0.24], CL_CONC = [0.6, 0.59, 0.56], CL_SEAT = [[0.12, 0.25, 0.55], [0.7, 0.12, 0.1]], clO = {};
export function writeChairliftStill(w, L) {
  const C = CHAIRLIFT, P = L.pts, rx = L.dz, rz = -L.dx, yaw = Math.atan2(-L.dx, -L.dz);
  for (let i = 1; i < P.length - 1; i++) {
    const p = P[i];
    w.box(cylMatrix(rfM, p.x, p.g - 1, p.z, p.x, p.y - 0.5, p.z, 0.42), 0, 0, 0, 1, 1, 1, CL_STEEL, MAT.PAINT, CYL, 0, 0, 0.35);
    mat4.compose(dM, p.x, p.y - 0.3, p.z, yaw, 0, 0, 1, 1, 1);
    w.box(dM, 0, 0, 0, 2 * C.gauge + 1.4, 0.45, 0.45, CL_STEEL, MAT.PAINT, BOX, 0, 0, 0.35);
    for (const sd of SIDES) w.box(dM, sd * C.gauge, 0.25, 0, 0.35, 0.35, 2.4, CL_ROPE, MAT.METAL, BOX);
  }
  for (let i = 0; i < P.length - 1; i++) for (const sd of SIDES) {
    const a = P[i], b = P[i + 1];
    w.box(cylMatrix(rfM, a.x + rx * sd * C.gauge, a.y, a.z + rz * sd * C.gauge, b.x + rx * sd * C.gauge, b.y, b.z + rz * sd * C.gauge, 0.06), 0, 0, 0, 1, 1, 1, CL_ROPE, MAT.METAL, CYL);
  }
  for (const [p, out] of [[P[0], -1], [P[P.length - 1], 1]]) {   // the stations: open toward the line, the wheel inside
    mat4.compose(dM, p.x + L.dx * out * 2, p.g, p.z + L.dz * out * 2, yaw, 0, 0, 1, 1, 1);
    w.box(dM, 0, -1.5, 0, 10, 3.2, 10, CL_CONC, MAT.CONCRETE, BOX);
    w.box(dM, -4.6, 4.2, 0, 0.5, 8.4, 9, CL_SHED, MAT.PAINT, BOX, 0, 0, 0.3);
    w.box(dM, 4.6, 4.2, 0, 0.5, 8.4, 9, CL_SHED, MAT.PAINT, BOX, 0, 0, 0.3);
    w.box(dM, 0, 4.2, out * -4.3, 9.7, 8.4, 0.5, CL_SHED, MAT.PAINT, BOX, 0, 0, 0.3);
    w.box(dM, 0, 8.9, 0, 11, 0.6, 11, CL_ROOF, MAT.PAINT, BOX, 0, 0, 0.4);
    w.box(cylMatrix(rfM, p.x, p.y - 0.2, p.z, p.x, p.y + 0.2, p.z, C.gauge + 0.2), 0, 0, 0, 1, 1, 1, CL_STEEL, MAT.PAINT, CYL, 0, 0, 0.35);
  }
}
export function writeChairs(w, L, t, eye, near) {
  const C = CHAIRLIFT, n = Math.floor((2 * L.len + 2 * Math.PI * C.gauge) / C.spacing);
  for (let k = 0; k < n; k++) {
    const o = chairAt(L, k, t, clO);
    if (Math.hypot(o.x - eye[0], o.z - eye[2]) > near) continue;
    mat4.compose(dM, o.x, o.y, o.z, o.yaw, 0, 0, 1, 1, 1);
    w.box(dM, 0, C.hang / 2, 0.15, 0.08, C.hang, 0.08, CL_ROPE, MAT.METAL, BOX);
    w.box(dM, 0, 0, 0, 1.7, 0.14, 0.6, CL_SEAT[k % 2], MAT.PAINT, BOX, 0, 0, 0.3);
    w.box(dM, 0, 0.4, 0.3, 1.7, 0.7, 0.1, CL_SEAT[k % 2], MAT.PAINT, BOX, 0, 0, 0.3);
    w.box(dM, 0, -0.55, -0.45, 1.5, 0.06, 0.3, CL_ROPE, MAT.METAL, BOX);
  }
}
// The desert maps' bucket-wheel excavator (shared/excavator.js; build_excavator in build_models.py): its crawlers still,
// its body slewed by pose.slew off its mid swing, the wheel turned by pose.wheel about its axle; floodlights along the
// boom and a beacon on the mast at night. -> [x, y, z]: where the wheel bites (for its dust)
const BX_YELLOW = [0.8, 0.55, 0.12], BX_DARK = [0.09, 0.09, 0.09], BX_WHEEL = [0.42, 0.28, 0.18], BX_FLOOD = [3.0, 2.8, 2.2], bxBite = [0, 0, 0];
export function writeExcavator(w, Q, lod, pose, night, blink) {
  LODK = lod; FAR = lod >= 2;
  if (MESH.bx_body === undefined) return null;
  mat4.compose(dM, Q.x, Q.y, Q.z, Q.yaw, 0, 0, 1, 1, 1);
  w.box(dM, 0, 0, 0, 1, 1, 1, BX_YELLOW, MAT.PAINT, lm('bx_base'), 0, 0, 0.55);
  w.box(dM, 0, 0, 0, 1, 1, 1, BX_DARK, MAT.METAL, lm('bx_tracks'));
  mat4.compose(rfM, Q.x, Q.y, Q.z, Q.yaw + pose.slew, 0, 0, 1, 1, 1);
  w.box(rfM, 0, 0, 0, 1, 1, 1, BX_YELLOW, MAT.PAINT, lm('bx_body'), 0, 0, 0.5);
  if (!FAR) w.box(rfM, 0, 0, 0, 1, 1, 1, BX_DARK, MAT.METAL, MESH.bx_body_dark);
  const [hx, hy, hz] = EXCAVATOR.wheel;
  mat4.multiply(cM, rfM, mat4.compose(vRoot, hx, hy, hz, 0, pose.wheel, 0, 1, 1, 1));
  w.box(cM, 0, 0, 0, 1, 1, 1, BX_WHEEL, MAT.PAINT, lm('bx_wheel'), 0, 0, 0.75);
  if (night) for (const z of [-20, -40, -54]) w.box(rfM, 0, 16.8, z, 1.0, 0.6, 1.0, BX_FLOOD, MAT.EMISSIVE, BOX);
  if (blink) w.box(rfM, 0, 49.6, 2, 0.7, 0.7, 0.7, PL_LAMP, MAT.EMISSIVE, SPH);
  // where the wheel bites: its lowest point, a little ahead of the hub
  const lx = hx, ly = hy - 9.5, lz = hz - 3;
  bxBite[0] = rfM[0] * lx + rfM[4] * ly + rfM[8] * lz + rfM[12]; bxBite[1] = rfM[1] * lx + rfM[5] * ly + rfM[9] * lz + rfM[13]; bxBite[2] = rfM[2] * lx + rfM[6] * ly + rfM[10] * lz + rfM[14];
  return bxBite;
}
// The archipelago's offshore oil platform (shared/oilrig.js; build_oilrig in build_models.py): its windows lit at night,
// a red lamp blinking on the derrick and on the boom, floodlights at the decks' corners, the flare's white-hot core at
// the boom's tip (the flame and smoke are particles: main.js drawOilrig)
const OR_YELLOW = [0.78, 0.6, 0.12], OR_STEEL = [0.5, 0.51, 0.51], OR_WHITE = [0.86, 0.86, 0.84], OR_ORANGE = [0.95, 0.38, 0.04], OR_HELI = [0.16, 0.3, 0.18], OR_DARK = [0.07, 0.07, 0.07], OR_LIT = [2.2, 1.7, 1.0], OR_FLOOD = [3.0, 2.8, 2.3];
export function writeOilrig(w, Q, lod, night, blink, flick) {
  LODK = lod; FAR = lod >= 2;
  if (MESH.or_jacket === undefined) return;
  mat4.compose(dM, Q.x, 0, Q.z, Q.yaw, 0, 0, 1, 1, 1);
  w.box(dM, 0, 0, 0, 1, 1, 1, OR_YELLOW, MAT.PAINT, lm('or_jacket'), 0, 0, 0.35);
  w.box(dM, 0, 0, 0, 1, 1, 1, OR_STEEL, MAT.PAINT, lm('or_steel'), 0, 0, 0.45);
  w.box(dM, 0, 0, 0, 1, 1, 1, OR_WHITE, MAT.PAINT, lm('or_white'), 0, 0, 0.25);
  w.box(dM, 0, 0, 0, 1, 1, 1, OR_ORANGE, MAT.PAINT, lm('or_orange'), 0, 0, 0.1);
  w.box(dM, 0, 0, 0, 1, 1, 1, OR_HELI, MAT.PAINT, MESH.or_heli, 0, 0, 0.3);
  if (!FAR || night) w.box(dM, 0, 0, 0, 1, 1, 1, night ? OR_LIT : OR_DARK, night ? MAT.EMISSIVE : MAT.METAL, MESH.or_dark);
  const k = 0.8 + 0.4 * flick;
  w.box(dM, -66.6, 53.4, 0, 2.2 * k, 3.2 * k, 2.2 * k, [9 * k, 6.5 * k, 2.6 * k], MAT.EMISSIVE, SPH);   // (the flame's core at the tip)
  if (night) for (const [x, z] of [[-22, -22], [-22, 22], [22, -22], [22, 22]]) w.box(dM, x, 34.4, z, 0.9, 0.6, 0.9, OR_FLOOD, MAT.EMISSIVE, BOX);
  if (blink) { w.box(dM, -8, 81, -10, 0.7, 0.7, 0.7, PL_LAMP, MAT.EMISSIVE, SPH); w.box(dM, 26, 50.2, 13, 0.5, 0.5, 0.5, PL_LAMP, MAT.EMISSIVE, SPH); }
}
// The countryside maps' castle (shared/castle.js; build_castle in build_models.py): the mound under it
// (drawn as rock) scaled down past the lowest ground under its walls, its windows lit at night
const CA_STONE = [0.6, 0.56, 0.5], CA_ROCK = [0.17, 0.19, 0.11], CA_ROOF = [0.42, 0.2, 0.14], CA_DARK = [0.07, 0.07, 0.07], CA_LIT = [2.2, 1.5, 0.7];
export function writeCastle(w, Q, lod, lit) {
  LODK = lod; FAR = lod >= 2;
  if (MESH.ca_stone === undefined) return;
  mat4.compose(dM, Q.x, Q.y, Q.z, Q.yaw, 0, 0, 1, 1, 1);
  w.box(dM, 0, 0, 0, 1, 1, 1, CA_STONE, MAT.STONE, lm('ca_stone'));
  w.box(dM, 0, 0, 0, 1, 1, 1, CA_ROOF, MAT.ROOF, lm('ca_roof'));
  if (!FAR) w.box(dM, 0, 0, 0, 1, 1, 1, lit ? CA_LIT : CA_DARK, lit ? MAT.EMISSIVE : MAT.METAL, MESH.ca_dark);
  const k = Math.max(0.2, (Q.y - Q.foot) / CASTLE.base);
  mat4.compose(cM, Q.x, Q.y, Q.z, Q.yaw, 0, 0, 1, k, 1);
  w.box(cM, 0, 0, 0, 1, 1, 1, CA_ROCK, MAT.ROCK, MESH.ca_base);   // (the mound it stands on)
}
// The desert maps' solar power tower (shared/solar.js; build_solar in build_models.py). writeSolarTower: the tower, its
// door toward the map, the receiver glowing by glow (0..1: the sun up); writeSolarField: the heliostats, each mirror
// turned so the sun's light goes up to the receiver (sun: a unit vector toward it), the pedestals only within `near` m
// of eye
const CS_CONC = [0.74, 0.72, 0.68], CS_DARK = [0.08, 0.08, 0.09], CS_RECV = [0.34, 0.3, 0.24], CS_MIRROR = [0.42, 0.47, 0.53], CS_POST = [0.5, 0.5, 0.48];
const csN = [0, 1, 0];
export function writeSolarTower(w, Q, lod, glow, lamp) {
  LODK = lod; FAR = lod >= 2;
  if (MESH.cs_tower === undefined) return;
  mat4.compose(dM, Q.x, Q.y, Q.z, Q.side * Math.PI / 2, 0, 0, 1, 1, 1);   // (its local -Z, the door, toward the map)
  w.box(dM, 0, 0, 0, 1, 1, 1, CS_CONC, MAT.CONCRETE, lm('cs_tower'));
  if (!FAR) w.box(dM, 0, 0, 0, 1, 1, 1, CS_DARK, MAT.METAL, MESH.cs_dark);
  const k = glow * glow;
  w.box(dM, 0, 0, 0, 1, 1, 1, k > 0.01 ? [CS_RECV[0] + 9 * k, CS_RECV[1] + 8.2 * k, CS_RECV[2] + 6.4 * k] : CS_RECV, k > 0.01 ? MAT.EMISSIVE : MAT.METAL, lm('cs_receiver'));
  if (lamp) w.box(dM, 0, 154.3, 0, 0.6, 0.6, 0.6, PL_LAMP, MAT.EMISSIVE, SPH);
}
export function writeSolarField(w, Q, sun, eye, near) {
  LODK = 1; FAR = false;
  if (MESH.cs_heliostat === undefined) return;
  const m = Q.mirrors, rx = Q.x, ry = Q.y + SOLAR.H, rz = Q.z, post = MESH.cs_heliostat_l1 ?? MESH.cs_heliostat;
  for (let i = 0; i < m.length; i += 3) {
    const x = m[i], y = m[i + 1], z = m[i + 2], n = heliostatNormal(x, y, z, rx, ry, rz, sun, csN);
    // the mirror's frame: X along it, level (up x n), Y its normal, Z = X x Y
    let ux = n[2], uz = -n[0];
    const l = Math.hypot(ux, uz);
    if (l < 1e-4) { ux = 1; uz = 0; } else { ux /= l; uz /= l; }
    const zx = -uz * n[1], zy = uz * n[0] - ux * n[2], zz = ux * n[1];
    dM[0] = ux; dM[1] = 0; dM[2] = uz; dM[3] = 0;
    dM[4] = n[0]; dM[5] = n[1]; dM[6] = n[2]; dM[7] = 0;
    dM[8] = zx; dM[9] = zy; dM[10] = zz; dM[11] = 0;
    dM[12] = x; dM[13] = y; dM[14] = z; dM[15] = 1;
    w.box(dM, 0, 0.2, 0, SOLAR.W, 0.14, SOLAR.D, CS_MIRROR, MAT.POLISH, BOX);
    if (Math.hypot(x - eye[0], z - eye[2]) < near) w.box(IDENT, x, y - SOLAR.pivot, z, 1, 1, 1, CS_POST, MAT.METAL, post);
  }
}
// A paraglider over the alpine summer maps (shared/paragliders.js): o: gliderAt's (the pilot), col: its wing's two
// colours. The wing an arc of eleven cells 7 m over the pilot, its leading edge ahead (local -Z), the lines down to him
// (near only) and the pilot sitting in his harness. All primitives: it's never nearer than ~70 m
const GL_PILOT = [0.16, 0.17, 0.2], GL_HELMET = [0.9, 0.9, 0.88], GL_LINE = [0.55, 0.55, 0.55], glP = [0, 0, 0], glQ = [0, 0, 0];
const glAt = (out, M, x, y, z) => { out[0] = M[0] * x + M[4] * y + M[8] * z + M[12]; out[1] = M[1] * x + M[5] * y + M[9] * z + M[13]; out[2] = M[2] * x + M[6] * y + M[10] * z + M[14]; return out; };
export function writeParaglider(w, o, col, lod) {
  mat4.compose(dM, o.x, o.y, o.z, o.yaw, 0.05, o.roll, 1, 1, 1);
  const N = 11, R = 7.4, step = 0.125, H = 7.2, chord = 2.7;
  for (let i = 0; i < N; i++) {
    const th = (i - (N - 1) / 2) * step, lx = Math.sin(th) * R, ly = H + (Math.cos(th) - 1) * R;
    mat4.multiply(cM, dM, mat4.compose(vRoot, lx, ly, 0, 0, -0.08, -th, 1, 1, 1));
    w.box(cM, 0, 0, 0, 2 * R * Math.sin(step / 2) * 1.03, 0.22, chord, col[i % 2 === (N >> 1) % 2 ? 0 : 1], MAT.CLOTH, BOX);
  }
  w.box(dM, 0, -0.1, 0.05, 0.55, 0.75, 0.9, GL_PILOT, MAT.CLOTH, BOX);   // (sitting in his harness, legs out ahead)
  w.box(dM, 0, 0.45, -0.05, 0.45, 0.6, 0.35, GL_PILOT, MAT.CLOTH, BOX);
  w.box(dM, 0, 0.88, -0.05, 0.3, 0.3, 0.3, GL_HELMET, MAT.PAINT, SPH);
  if (lod > 0) return;
  for (const i of [0, 2, 4, 6, 8, 10]) for (const fz of [-0.9, 0.5]) {   // the lines: from the wing's underside to the risers at his shoulders
    const th = (i - (N - 1) / 2) * step, side = i < N / 2 ? -1 : 1;
    glAt(glP, dM, Math.sin(th) * (R - 0.12), H + (Math.cos(th) - 1) * R - 0.12, fz);
    glAt(glQ, dM, side * 0.25, 0.75, -0.05);
    w.box(cylMatrix(rfM, glP[0], glP[1], glP[2], glQ[0], glQ[1], glQ[2], 0.02), 0, 0, 0, 1, 1, 1, GL_LINE, MAT.CLOTH, CYL);
  }
}
// The railway viaduct past the skirt and its train (shared/railway.js; build_railway in build_models.py). writeViaduct:
// the spans from i0 to i1 (each with its pier down to the ground at its far end, where there's room under the deck);
// writeTrain: the train t (trainAt's) on the rails at Q.x, Q.y
const VD_STONE = [0.6, 0.56, 0.5], VD_RAIL = [0.2, 0.18, 0.16], TR_LOCO = [0.66, 0.2, 0.12], TR_DARK = [0.08, 0.08, 0.08], TR_BOX = [0.4, 0.24, 0.16], TR_TANK = [0.12, 0.12, 0.13];
export function writeViaduct(w, Q, i0, i1, lod) {
  LODK = lod; FAR = lod >= 2;
  if (MESH.vd_span === undefined) return;
  const R = RAILWAY;
  for (let i = i0; i < i1; i++) {
    const sp = Q.spans[i];
    if (sp.g > Q.y - 1.5) continue;   // (the line in a cutting or a tunnel here)
    mat4.compose(dM, Q.x, Q.y, sp.z, 0, 0, 0, 1, 1, 1);
    w.box(dM, 0, 0, 0, 1, 1, 1, VD_STONE, MAT.STONE, lm('vd_span'));
    if (!FAR) w.box(dM, 0, 0, 0, 1, 1, 1, VD_RAIL, MAT.METAL, MESH.vd_rail);
    if (sp.pier !== null && Q.y - 12 > sp.pier) { const h = Q.y - 12 - sp.pier + 24;   /* (sunk deep: the ring past the skirt draws the ground coarser than its formula) */ w.box(dM, 0, -12 - h / 2, R.span / 2, 6.0, h, 4.2, VD_STONE, MAT.STONE, BOX); }
  }
}
export function writeTrain(w, Q, T, lod) {
  LODK = lod; FAR = lod >= 2;
  if (MESH.tr_loco === undefined) return;
  const yaw = T.dir > 0 ? Math.PI : 0;   // (the locomotive's front toward -Z: running toward +z, turned round)
  for (const c of T.cars) {
    mat4.compose(dM, Q.x, Q.y, c.z, yaw, 0, 0, 1, 1, 1);
    if (c.kind === 0) { w.box(dM, 0, 0, 0, 1, 1, 1, TR_LOCO, MAT.PAINT, lm('tr_loco'), 0, 0, 0.35); w.box(dM, 0, 0, 0, 1, 1, 1, TR_DARK, MAT.METAL, lm('tr_loco_dark')); continue; }
    w.box(dM, 0, 0, 0, 1, 1, 1, c.kind === 2 ? TR_TANK : TR_BOX, MAT.PAINT, lm(c.kind === 2 ? 'tr_tanker' : 'tr_wagon'), 0, 0, 0.5);
    if (!FAR) w.box(dM, 0, 0, 0, 1, 1, 1, TR_DARK, MAT.METAL, lm('tr_under'));
  }
}

// The archipelago's container port (shared/port.js; build_port in build_models.py). writePortYard: the terminal's deck
// on the sea, the stacks in its yard and the ship moored at the quay with its deck cargo (the freighter's hull, larger);
// writePortCranes: the cranes along the quay, each spreader where spreaderAt has it (the clock t), lamps at night
const IDENT = mat4.create();
const PT_CONC = [0.6, 0.59, 0.56], PT_RED = [0.68, 0.18, 0.12], PT_DARK = [0.1, 0.1, 0.1], PT_SHIP = [0.16, 0.22, 0.3], ptM = mat4.create();
export function writePortYard(w, Q, lod) {
  LODK = lod; FAR = lod >= 2;
  const P = PORT, s = Q.side;
  w.box(IDENT, Q.x + s * P.D / 2, (Q.top - 16) / 2, 0, P.D, Q.top + 16, P.L, PT_CONC, MAT.CONCRETE, BOX);   // (the reclaimed deck, down to the sea floor)
  w.box(IDENT, Q.x - s * 0.5, Q.top - 1.2, 0, 1.0, 2.4, P.L, PT_DARK, MAT.RUBBER, BOX);                      // (the quay's fenders)
  for (const c of Q.stacks) w.box(IDENT, c.x, c.y, c.z, 2.44, 2.6, 12.2, P.palette[c.col], MAT.CONTAINER, BOX, 0, 0, 0.4);
  if (MESH.fw_hull === undefined) return;
  mat4.compose(ptM, Q.shipX, 0, 0, 0, 0, 0, 1.3, 1.3, 1.3);
  w.box(ptM, 0, 0, 0, 1, 1, 1, PT_SHIP, MAT.PAINT, lm('fw_hull'), 0, 0, 0.35);
  w.box(ptM, 0, 0, 0, 1, 1, 1, [0.4, 0.1, 0.07], MAT.PAINT, lm('fw_boot'), 0, 0, 0.4);
  w.box(ptM, 0, 0, 0, 1, 1, 1, [0.85, 0.84, 0.8], MAT.PAINT, lm('fw_house'), 0, 0, 0.2);
  if (!FAR) w.box(ptM, 0, 0, 0, 1, 1, 1, PT_DARK, MAT.METAL, lm('fw_dark'));
  for (const c of Q.deck) w.box(IDENT, Q.shipX + c.x * 1.3, c.y * 1.3 - 2.2, c.z * 1.3, 2.44, 2.6, 12.2, P.palette[c.col], MAT.CONTAINER, BOX, 0, 0, 0.3);
}
export function writePortCranes(w, Q, lod, t, lamps) {
  LODK = lod; FAR = lod >= 2;
  if (MESH.pt_crane === undefined) return;
  const P = PORT, s = Q.side, yaw = s > 0 ? 0 : Math.PI;   // (the boom out over the water toward the map: -X in its own frame)
  P.cranes.forEach((z, i) => {
    mat4.compose(ptM, Q.x, Q.top, z, yaw, 0, 0, 1, 1, 1);
    w.box(ptM, 0, 0, 0, 1, 1, 1, PT_RED, MAT.PAINT, lm('pt_crane'), 0, 0, 0.35);
    w.box(ptM, 0, 0, 0, 1, 1, 1, PT_DARK, MAT.METAL, lm('pt_crane_dark'));
    // the trolley and its spreader: out from over the quay (x 12) to over the ship's far side (x -36), down to the deck
    const sp = spreaderAt(t, i), lx = 12 - sp.out * 48, low = sp.out > 0.5 ? 21 - Q.top : 3.5, ly = 40 - sp.down * (40 - low);
    w.box(ptM, lx, 41.2, 0, 4.0, 1.2, 9.0, PT_DARK, MAT.METAL);                     // (the trolley)
    if (!FAR) for (const dz of [-3.5, 3.5]) w.box(ptM, lx, (40.6 + ly + 0.6) / 2, dz, 0.08, 40.6 - ly - 0.6, 0.08, PT_DARK, MAT.METAL);   // (its ropes)
    w.box(ptM, lx, ly + 0.5, 0, 2.6, 0.5, 12.4, [0.75, 0.6, 0.1], MAT.PAINT, BOX, 0, 0, 0.4);   // (the spreader)
    if (sp.load) w.box(ptM, lx, ly - 1.3, 0, 2.44, 2.6, 12.2, P.palette[(i * 3 + 1) % P.palette.length], MAT.CONTAINER, BOX, 0, 0, 0.4);
    if (lamps) w.box(ptM, 26, 70.5, 0, 0.7, 0.7, 0.7, PL_LAMP, MAT.EMISSIVE, SPH);
  });
}

// The alpine winter maps' ski jump (shared/skijump.js; build_skijump in build_models.py): the inrun from its top, a
// lattice tower under the top and legs under the track down to the ground, the judges' tower beside the landing hill,
// floodlights along it (lit at night). Q: skijumpSite's
const SJ_TRACK = [0.82, 0.83, 0.85], SJ_STEEL = [0.32, 0.34, 0.38], SJ_CONC = [0.66, 0.64, 0.6], SJ_DARK = [0.08, 0.08, 0.09];
export function writeSkijump(w, Q, lod, lights) {
  LODK = lod; FAR = lod >= 2;
  if (MESH.sj_inrun === undefined) return;
  mat4.compose(dM, Q.x, Q.y, Q.z, Q.yaw, 0, 0, 1, 1, 1);
  w.box(dM, 0, 0, 0, 1, 1, 1, SJ_TRACK, MAT.CONCRETE, lm('sj_inrun'));
  if (!FAR) w.box(dM, 0, 0, 0, 1, 1, 1, SJ_DARK, MAT.METAL, MESH.sj_dark);
  // the tower under its top: four columns and a band every 8 m, from the ground up to the hut's floor
  const h = Q.y - Q.gt + 2;
  for (const [cx, cz] of [[-3.6, -6.2], [3.6, -6.2], [-3.6, 0.2], [3.6, 0.2]]) w.box(dM, cx, -h / 2, cz, 0.9, h, 0.9, SJ_STEEL, MAT.PAINT, BOX, 0, 0, 0.4);
  if (!FAR) for (let y = -6; y > -h; y -= 8) { w.box(dM, 0, y, -6.2, 8.1, 0.5, 0.5, SJ_STEEL, MAT.PAINT, BOX, 0, 0, 0.4); w.box(dM, 0, y, 0.2, 8.1, 0.5, 0.5, SJ_STEEL, MAT.PAINT, BOX, 0, 0, 0.4); w.box(dM, -3.6, y, -3, 0.5, 0.5, 6.9, SJ_STEEL, MAT.PAINT, BOX, 0, 0, 0.4); w.box(dM, 3.6, y, -3, 0.5, 0.5, 6.9, SJ_STEEL, MAT.PAINT, BOX, 0, 0, 0.4); }
  // the legs under the track, a pair at each knot of its profile, down into the ground
  for (const L of Q.legs) {
    const top = L.top - Q.y, bot = L.g - 3 - Q.y, hh = top - bot;
    if (hh < 1.5) continue;
    for (const x of [-1.8, 1.8]) w.box(dM, x, (top + bot) / 2, L.z, 0.7, hh, 0.7, SJ_STEEL, MAT.PAINT, BOX, 0, 0, 0.4);
    if (!FAR && hh > 6) w.box(dM, 0, top - 1.5, L.z, 4.3, 0.5, 0.5, SJ_STEEL, MAT.PAINT, BOX, 0, 0, 0.4);
  }
  // the judges' tower beside the landing hill, 28 m to its side and 40 m past the lip; floodlight masts down the hill
  const S = SKIJUMP, side = (u, v) => [Q.x + Q.dx * u + Q.dz * v, Q.z + Q.dz * u - Q.dx * v];
  { const [jx, jz] = side(S.run + 40, 28); mat4.compose(rfM, jx, Q.judgesY, jz, Q.yaw + Math.PI / 2, 0, 0, 1, 1, 1); w.box(rfM, 0, 0, 0, 1, 1, 1, SJ_CONC, MAT.CONCRETE, lm('sj_judges')); if (!FAR) w.box(rfM, 0, 0, 0, 1, 1, 1, SJ_DARK, MAT.METAL, MESH.sj_judges_dark); }
  for (const m of Q.masts) {
    w.box(cylMatrix(rfM, m.x, m.g - 1, m.z, m.x, m.g + 22, m.z, 0.35), 0, 0, 0, 1, 1, 1, SJ_STEEL, MAT.PAINT, CYL, 0, 0, 0.4);
    w.box(IDENT, m.x, m.g + 22.5, m.z, 2.4, 1.2, 1.2, lights ? [2.6, 2.5, 2.2] : SJ_DARK, lights ? MAT.EMISSIVE : MAT.METAL);
  }
}
