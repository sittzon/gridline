// Procedural soldier + weapon models assembled from boxes, with walk/crouch/aim/death animation.
import { BOX_STRIDE, MAT } from './renderer.js';
import { mat4 } from '/shared/math.js';

const TEAM = [
  { cloth: [0.12, 0.15, 0.18], vest: [0.07, 0.09, 0.1], helmet: [0.11, 0.14, 0.16], band: [0.25, 0.55, 1.0] },
  { cloth: [0.34, 0.28, 0.18], vest: [0.22, 0.18, 0.12], helmet: [0.29, 0.25, 0.16], band: [1.0, 0.42, 0.12] },
];
export const TEAM_PAINT = [[0.2, 0.235, 0.18], [0.46, 0.39, 0.27]];
const SKIN = [0.6, 0.44, 0.34], GLOVE = [0.09, 0.09, 0.08], BOOT = [0.1, 0.09, 0.08], GUN = [0.035, 0.035, 0.038], GUN2 = [0.16, 0.18, 0.13];

const A = mat4.create(), B = mat4.create(), T = mat4.create();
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

export class BoxWriter {
  constructor(cap) { this.cap = cap; this.data = new Float32Array(cap * BOX_STRIDE); this.n = 0; }
  reset() { this.n = 0; }
  // writes parent * T(ox,oy,oz) * S(sx,sy,sz)
  box(parent, ox, oy, oz, sx, sy, sz, col, mat) {
    if (this.n >= this.cap) return;
    mat4.compose(T, ox, oy, oz, 0, 0, 0, sx, sy, sz);
    const o = this.n * BOX_STRIDE;
    mulInto(A, parent, T);
    this.data.set(A, o);
    this.data[o + 16] = col[0]; this.data[o + 17] = col[1]; this.data[o + 18] = col[2]; this.data[o + 19] = mat;
    this.n++;
  }
  raw(m, col, mat) {
    if (this.n >= this.cap) return;
    const o = this.n * BOX_STRIDE;
    this.data.set(m, o);
    this.data[o + 16] = col[0]; this.data[o + 17] = col[1]; this.data[o + 18] = col[2]; this.data[o + 19] = mat;
    this.n++;
  }
}

// joint: parent * T(px,py,pz) * R(yaw,pitch,roll)
function joint(out, parent, px, py, pz, yaw, pitch, roll) {
  mat4.compose(T, px, py, pz, yaw, pitch, roll, 1, 1, 1);
  return mulInto(out, parent, T);
}

const root = mat4.create(), hip = mat4.create(), thigh = mat4.create(), shin = mat4.create(), chest = mat4.create(), aim = mat4.create(), head = mat4.create(), arm = mat4.create();

function limb(w, parent, x0, y0, z0, x1, y1, z1, thick, col, mat) {
  const dx = x1 - x0, dy = y1 - y0, dz = z1 - z0, L = Math.hypot(dx, dy, dz);
  joint(arm, parent, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, Math.atan2(-dx, -dz), Math.asin(dy / L), 0);
  w.box(arm, 0, 0, 0, thick, thick, L + thick * 0.4, col, mat);
}

// p: {x,y,z,yaw,pitch,crouch,team,walk,speed,dead(0..1),weapon,reload,fire}
export function writeSoldier(w, p) {
  const t = TEAM[p.team] || TEAM[0];
  const die = p.dead || 0;
  mat4.compose(root, p.x, p.y, p.z, p.yaw, -die * 1.5, die * 0.25, 1, 1, 1);
  const crouch = p.crouch;
  const hipY = p.seated ? 0.55 : 0.9 - crouch * 0.33 - die * 0.1;
  const k = Math.min(1, p.speed / 5);
  const ph = p.walk;
  const sw = Math.sin(ph) * 0.62 * k;
  const run = p.speed > 6.5 ? 1 : 0;
  // legs
  for (let side = -1; side <= 1; side += 2) {
    const s = side;
    let tA = sw * s, kA = Math.max(0, Math.sin(ph + (s > 0 ? 0 : Math.PI) - 0.6)) * 0.9 * k;
    if (crouch) { tA = side < 0 ? 1.25 : 0.25; kA = side < 0 ? 2.0 : 1.75; }
    if (p.seated) { tA = 1.45; kA = 1.4; }
    tA -= die * 0.2;
    joint(thigh, root, side * 0.11, hipY, 0, 0, tA, 0);
    w.box(thigh, 0, -0.22, 0, 0.17, 0.46, 0.2, t.cloth, MAT.CLOTH);
    joint(shin, thigh, 0, -0.44, 0, 0, -kA, 0);
    w.box(shin, 0, -0.21, 0.0, 0.15, 0.44, 0.17, t.cloth, MAT.CLOTH);
    w.box(shin, 0, -0.42, -0.04, 0.17, 0.1, 0.27, BOOT, MAT.CLOTH);
  }
  // torso
  const lean = crouch * 0.25 + run * 0.18 + p.pitch * 0.15;
  joint(hip, root, 0, hipY, 0, 0, -lean + Math.sin(ph * 2) * 0.03 * k, 0);
  w.box(hip, 0, 0.29, 0, 0.44, 0.58, 0.26, t.cloth, MAT.CLOTH);
  w.box(hip, 0, 0.36, 0, 0.48, 0.34, 0.31, t.vest, MAT.CLOTH);
  w.box(hip, 0, 0.32, 0.2, 0.34, 0.38, 0.14, t.vest, MAT.CLOTH); // backpack
  w.box(hip, -0.25, 0.44, 0, 0.03, 0.06, 0.13, t.band, MAT.EMISSIVE); // team armband
  w.box(hip, 0.25, 0.44, 0, 0.03, 0.06, 0.13, t.band, MAT.EMISSIVE);
  // head
  joint(head, hip, 0, 0.58, 0, 0, p.pitch * 0.6 + lean * 0.6, 0);
  w.box(head, 0, 0.12, -0.01, 0.21, 0.23, 0.22, SKIN, MAT.SKIN);
  w.box(head, 0, 0.22, 0.0, 0.27, 0.11, 0.29, t.helmet, MAT.CLOTH);
  w.box(head, 0, 0.11, -0.115, 0.17, 0.05, 0.02, GLOVE, MAT.METAL); // goggles band
  // aim chain (arms + gun) pivots at shoulders, follows full pitch
  joint(chest, hip, 0, 0.5, 0, 0, lean, 0);
  const reloadDip = p.reload ? 0.5 : 0;
  const sprintDown = run ? 0.7 : 0;
  joint(aim, chest, 0, 0, 0, sprintDown * 0.5, p.pitch - reloadDip - sprintDown, 0);
  if (p.weapon === 1) {
    w.box(aim, 0.13, 0.1, -0.15, 0.13, 0.13, 1.0, GUN2, MAT.METAL);
    w.box(aim, 0.13, 0.1, -0.67, 0.15, 0.15, 0.06, GUN, MAT.METAL);
    w.box(aim, 0.13, -0.02, -0.2, 0.04, 0.12, 0.05, GUN, MAT.METAL);
    limb(w, chest, 0.24, 0.0, 0.02, 0.15, -0.03, -0.2, 0.1, t.cloth, MAT.CLOTH);
    limb(w, chest, -0.24, 0.0, 0.02, 0.05, 0.02, -0.4, 0.1, t.cloth, MAT.CLOTH);
  } else {
    w.box(aim, 0.1, -0.07, -0.32, 0.07, 0.11, 0.5, GUN, MAT.METAL);
    w.box(aim, 0.1, -0.04, -0.68, 0.03, 0.03, 0.3, GUN, MAT.METAL);
    w.box(aim, 0.1, -0.18, -0.3, 0.05, 0.15, 0.08, GUN, MAT.METAL);
    w.box(aim, 0.1, -0.09, -0.02, 0.06, 0.12, 0.17, GUN, MAT.METAL);
    w.box(aim, 0.1, 0.0, -0.3, 0.04, 0.05, 0.1, GUN, MAT.METAL);
    // arms in aim space
    joint(B, aim, 0, 0, 0, 0, 0, 0);
    limb(w, B, 0.23, 0.0, 0.02, 0.11, -0.12, -0.18, 0.1, t.cloth, MAT.CLOTH);
    limb(w, B, -0.23, 0.0, 0.02, 0.07, -0.1, -0.5, 0.1, t.cloth, MAT.CLOTH);
    w.box(B, 0.11, -0.13, -0.2, 0.08, 0.08, 0.09, GLOVE, MAT.CLOTH);
    w.box(B, 0.07, -0.11, -0.5, 0.08, 0.08, 0.09, GLOVE, MAT.CLOTH);
  }
}

// World-space muzzle position of a remote soldier (approximate, for flashes / tracers)
export function soldierMuzzle(p, out) {
  const cp = Math.cos(p.pitch), dx = -Math.sin(p.yaw) * cp, dy = Math.sin(p.pitch), dz = -Math.cos(p.yaw) * cp;
  const rx = Math.cos(p.yaw), rz = -Math.sin(p.yaw);
  const sh = p.y + 0.9 - p.crouch * 0.33 + 0.5;
  out[0] = p.x + dx * 0.85 + rx * 0.1; out[1] = sh - 0.04 + dy * 0.85; out[2] = p.z + dz * 0.85 + rz * 0.1;
  return out;
}

// -------- First-person viewmodel --------
const vmRoot = mat4.create(), vmGun = mat4.create(), vmMag = mat4.create();
export function writeViewModel(w, v) {
  // v: {camPos, yaw, pitch, weapon, ads(0..1), bob, bobAmt, sway[2], recoil, reload(0..1 progress or -1), switchT(0..1), sprint(0..1), team}
  const t = TEAM[v.team] || TEAM[0];
  mat4.compose(vmRoot, v.camPos[0], v.camPos[1], v.camPos[2], v.yaw, v.pitch, 0, 1, 1, 1);
  const ads = v.ads, hip = 1 - ads;
  const bx = Math.sin(v.bob) * 0.012 * v.bobAmt * (1 - ads * 0.8), by = -Math.abs(Math.cos(v.bob)) * 0.011 * v.bobAmt * (1 - ads * 0.8);
  let ox = 0.13 * hip + bx + v.sway[0] * 0.6, oy = -0.14 * hip - 0.072 * ads + by + v.sway[1] * 0.6, oz = -0.48 * hip - 0.27 * ads + v.recoil * 0.06;
  let yaw = v.sway[0] * 1.5 + v.sprint * 0.55, pitch = v.recoil * 0.25 - v.sprint * 0.35 + v.sway[1] * 1.2, roll = v.sprint * 0.35;
  if (v.weapon === 1) { oy = -0.17 * hip - 0.09 * ads + by; ox = 0.2 * hip + 0.03 * ads + bx; }
  // reload: tilt & dip
  let magDrop = 0;
  if (v.reload >= 0) {
    const r = v.reload, e = Math.sin(Math.min(1, r) * Math.PI);
    roll += e * 0.6; pitch -= e * 0.25; oy -= e * 0.05;
    magDrop = r < 0.5 ? r * 2 : 2 - r * 2;
  }
  oy -= v.switchT * 0.3; pitch -= v.switchT * 0.8;
  oy -= v.sprint * 0.04;
  joint(vmGun, vmRoot, ox, oy, oz, yaw, pitch, roll);
  if (v.weapon === 1) {
    w.box(vmGun, 0, 0, -0.05, 0.11, 0.11, 0.85, GUN2, MAT.METAL);
    w.box(vmGun, 0, 0, -0.48, 0.13, 0.13, 0.06, GUN, MAT.METAL);
    w.box(vmGun, 0, 0, 0.38, 0.12, 0.12, 0.05, GUN, MAT.METAL);
    w.box(vmGun, 0, -0.1, 0.05, 0.035, 0.11, 0.05, GUN, MAT.METAL);
    w.box(vmGun, -0.075, 0.04, -0.05, 0.03, 0.06, 0.1, GUN, MAT.METAL);
    w.box(vmGun, 0, -0.15, 0.06, 0.07, 0.07, 0.08, GLOVE, MAT.CLOTH);
    w.box(vmGun, 0, -0.08, -0.25, 0.08, 0.06, 0.09, GLOVE, MAT.CLOTH);
    if (v.hasRocket) w.box(vmGun, 0, 0, -0.53, 0.07, 0.07, 0.12, [0.25, 0.3, 0.2], MAT.METAL);
  } else {
    w.box(vmGun, 0, 0, 0, 0.055, 0.085, 0.36, GUN, MAT.METAL); // receiver
    w.box(vmGun, 0, 0.005, -0.27, 0.062, 0.068, 0.2, [0.12, 0.12, 0.11], MAT.METAL); // handguard
    w.box(vmGun, 0, 0.012, -0.45, 0.024, 0.024, 0.2, GUN, MAT.METAL); // barrel
    w.box(vmGun, 0, 0.012, -0.55, 0.034, 0.034, 0.05, GUN, MAT.METAL); // muzzle brake
    w.box(vmGun, 0, -0.02, 0.25, 0.05, 0.085, 0.17, [0.12, 0.11, 0.1], MAT.METAL); // stock
    w.box(vmGun, 0, -0.06, 0.08, 0.035, 0.09, 0.045, GUN, MAT.METAL); // grip
    w.box(vmGun, 0, 0.06, 0.0, 0.012, 0.02, 0.26, GUN, MAT.METAL); // rail
    w.box(vmGun, 0, 0.072, -0.02, 0.036, 0.036, 0.1, [0.1, 0.1, 0.1], MAT.METAL); // optic body
    w.box(vmGun, 0, 0.072, -0.074, 0.03, 0.03, 0.006, [0.15, 0.25, 0.22], MAT.METAL); // lens
    w.box(vmGun, 0, 0.072, 0.03, 0.0035, 0.0035, 0.002, [4, 0.2, 0.1], MAT.EMISSIVE); // red dot
    joint(vmMag, vmGun, 0, -0.085 - magDrop * 0.25, -0.06, 0, 0.15, 0);
    if (magDrop < 0.95) w.box(vmMag, 0, -0.03, 0, 0.032, 0.12, 0.065, [0.13, 0.12, 0.1], MAT.METAL);
    // hands & sleeves
    w.box(vmGun, 0.0, -0.08, 0.1, 0.06, 0.075, 0.09, GLOVE, MAT.CLOTH);
    w.box(vmGun, 0.035, -0.1, 0.2, 0.08, 0.09, 0.22, t.cloth, MAT.CLOTH);
    const lh = v.reload >= 0 ? Math.max(0, 1 - Math.abs(v.reload - 0.5) * 2) : 0;
    w.box(vmGun, -0.005, -0.045 - lh * 0.12, -0.27 + lh * 0.2, 0.07, 0.06, 0.09, GLOVE, MAT.CLOTH);
    w.box(vmGun, -0.05, -0.07 - lh * 0.12, -0.15 + lh * 0.2, 0.08, 0.085, 0.24, t.cloth, MAT.CLOTH);
  }
  return vmGun;
}

// muzzle point in viewmodel space -> world
export function vmMuzzle(gunMat, weapon, out) {
  const z = weapon === 1 ? -0.52 : -0.6, y = weapon === 1 ? 0 : 0.012;
  return mat4.transformPoint(gunMat, 0, y, z, out);
}

// ---------------- Vehicles ----------------
const vRoot = mat4.create(), vTur = mat4.create(), vGun = mat4.create(), vPart = mat4.create(), vMg = mat4.create();
const DARK = [0.07, 0.07, 0.065], TRACK = [0.09, 0.085, 0.08], RUBBER = [0.06, 0.06, 0.06], GLASSC = [0.1, 0.12, 0.14];
const LAMP = [3.5, 3.2, 2.6], TAIL = [3, 0.3, 0.2];

// v: {x,y,z,yaw,pitch,roll,turret,gun,team,type,alive,wheel,rotor,recoil,mgYaw,mgPitch,lights,steer}
export function writeVehicle(w, v) {
  const dead = !v.alive;
  const paint = dead ? DARK : TEAM_PAINT[v.team] || TEAM_PAINT[0];
  const A = dead ? MAT.WRECK : MAT.ARMOR;
  const band = v.team === 0 ? [0.25, 0.55, 1.0] : [1.0, 0.42, 0.12];
  mat4.compose(vRoot, v.x, v.y, v.z, v.yaw, v.pitch, v.roll, 1, 1, 1);
  if (v.type === 0) writeTank(w, v, paint, A, band, dead);
  else if (v.type === 1) writeJeep(w, v, paint, A, band, dead);
  else writeHeli(w, v, paint, A, band, dead);
}

function writeTank(w, v, paint, A, band, dead) {
  const R = vRoot;
  w.box(R, 0, 0.78, 0, 3.0, 0.72, 6.3, paint, A);                    // lower hull
  w.box(R, 0, 1.32, 0.35, 3.25, 0.38, 5.5, paint, A);                // upper deck & fenders
  joint(vPart, R, 0, 1.12, -3.0, 0, 0.55, 0);
  w.box(vPart, 0, 0, 0, 3.0, 0.5, 1.2, paint, A);                    // sloped glacis
  w.box(R, 0, 1.25, 3.05, 2.9, 0.5, 0.5, paint, A);                  // rear plate
  for (const sx of [-1, 1]) {
    w.box(R, sx * 1.45, 0.5, 0, 0.62, 0.92, 6.5, dead ? DARK : TRACK, dead ? A : MAT.METAL);
    for (let k = 0; k < 6; k++) {
      joint(vPart, R, sx * 1.45, 0.42, -2.45 + k * 0.98, 0, v.wheel, 0);
      w.box(vPart, sx * 0.05, 0, 0, 0.6, 0.56, 0.56, dead ? DARK : [0.13, 0.13, 0.12], dead ? A : MAT.METAL);
    }
    // moving tread cleats on top of the track
    const ph = ((v.wheel * 0.28) % 0.55 + 0.55) % 0.55;
    for (let k = 0; k < 11; k++) {
      const z = -2.9 + k * 0.55 + ph;
      if (z > 3.0) continue;
      w.box(R, sx * 1.45, 0.98, z, 0.64, 0.05, 0.16, RUBBER, MAT.METAL);
    }
    w.box(R, sx * 1.58, 0.9, 0.2, 0.08, 0.5, 5.4, paint, A);         // side skirts
  }
  w.box(R, -0.9, 1.6, 2.7, 0.5, 0.25, 0.4, DARK, MAT.METAL);         // exhausts
  w.box(R, 0.9, 1.6, 2.7, 0.5, 0.25, 0.4, DARK, MAT.METAL);
  if (!dead && v.lights) { w.box(R, -1.15, 1.25, -3.2, 0.22, 0.14, 0.05, LAMP, MAT.EMISSIVE); w.box(R, 1.15, 1.25, -3.2, 0.22, 0.14, 0.05, LAMP, MAT.EMISSIVE); }
  // turret (pops off when destroyed)
  const ty = dead ? 2.3 : 1.55, tr = dead ? 0.35 : 0;
  joint(vTur, R, 0, ty, -0.2, v.turret - v.yaw + (dead ? 0.6 : 0), tr * 0.3, tr);
  w.box(vTur, 0, 0.38, 0.25, 2.5, 0.72, 3.0, paint, A);
  joint(vPart, vTur, 0, 0.38, -1.25, 0, 0, 0);
  w.box(vPart, 0, 0, 0, 2.0, 0.62, 0.6, paint, A);                   // turret cheeks
  w.box(vTur, 0, 0.42, 2.05, 2.1, 0.6, 0.9, paint, A);               // bustle
  w.box(vTur, 0.55, 0.85, 1.9, 0.6, 0.12, 0.6, DARK, MAT.METAL);     // stowage
  w.box(vTur, 0.75, 1.05, 0.9, 0.06, 1.6, 0.06, DARK, MAT.METAL);    // antenna
  w.box(vTur, -0.62, 0.86, 0.55, 0.62, 0.22, 0.62, paint, A);        // commander cupola
  w.box(vTur, 1.26, 0.45, 0.2, 0.03, 0.12, 0.5, band, MAT.EMISSIVE); // team markers
  w.box(vTur, -1.26, 0.45, 0.2, 0.03, 0.12, 0.5, band, MAT.EMISSIVE);
  // main gun
  joint(vGun, vTur, 0, 0.45, -1.45, 0, dead ? -0.12 : v.gun, 0);
  w.box(vGun, 0, 0, 0, 0.75, 0.55, 0.45, paint, A);                  // mantlet
  w.box(vGun, 0, 0, -2.3 + v.recoil * 0.45, 0.2, 0.2, 4.1, dead ? DARK : [0.17, 0.18, 0.15], A);
  w.box(vGun, 0, 0, -1.6 + v.recoil * 0.45, 0.28, 0.28, 0.9, paint, A); // fume extractor
  w.box(vGun, 0, 0, -4.35 + v.recoil * 0.45, 0.3, 0.3, 0.32, DARK, MAT.METAL);
  // roof MG (gunner aim, world yaw relative to turret)
  joint(vMg, vTur, -0.62, 1.12, 0.55, (v.mgYaw ?? v.turret) - v.turret, v.mgPitch || 0, 0);
  w.box(vMg, 0, 0, -0.35, 0.08, 0.1, 0.8, GUN, MAT.METAL);
  w.box(vMg, 0, -0.08, 0.05, 0.18, 0.16, 0.25, GUN, MAT.METAL);
  w.box(vMg, 0, 0.05, 0.1, 0.5, 0.35, 0.04, paint, A);               // gun shield
}

function writeJeep(w, v, paint, A, band, dead) {
  const R = vRoot;
  w.box(R, 0, 0.72, 0, 1.9, 0.42, 4.1, paint, A);                    // chassis
  w.box(R, 0, 1.05, -1.4, 1.82, 0.36, 1.35, paint, A);               // hood
  w.box(R, 0, 0.98, -2.12, 1.7, 0.42, 0.12, DARK, MAT.METAL);        // grille
  w.box(R, 0, 1.12, 0.95, 1.9, 0.45, 2.1, paint, A);                 // rear tub
  for (const sx of [-1, 1]) w.box(R, sx * 0.93, 1.12, -0.25, 0.06, 0.45, 1.2, paint, A); // doors
  joint(vPart, R, 0, 1.55, -0.68, 0, 0.35, 0);
  w.box(vPart, 0, 0, 0, 1.75, 0.5, 0.05, dead ? DARK : GLASSC, dead ? A : MAT.GLASS); // windscreen
  w.box(R, -0.88, 1.65, 0.0, 0.07, 1.0, 0.07, DARK, MAT.METAL);      // roll bar
  w.box(R, 0.88, 1.65, 0.0, 0.07, 1.0, 0.07, DARK, MAT.METAL);
  w.box(R, 0, 2.13, 0.0, 1.83, 0.07, 0.07, DARK, MAT.METAL);
  w.box(R, -0.45, 1.05, 0.15, 0.55, 0.12, 0.55, DARK, MAT.CLOTH);    // seats
  w.box(R, 0.45, 1.05, 0.15, 0.55, 0.12, 0.55, DARK, MAT.CLOTH);
  w.box(R, 0, 1.25, 1.95, 0.75, 0.75, 0.25, RUBBER, MAT.METAL);      // spare wheel
  w.box(R, 0.97, 1.18, -1.4, 0.03, 0.1, 0.6, band, MAT.EMISSIVE);
  w.box(R, -0.97, 1.18, -1.4, 0.03, 0.1, 0.6, band, MAT.EMISSIVE);
  if (!dead && v.lights) { w.box(R, -0.62, 1.12, -2.12, 0.2, 0.16, 0.04, LAMP, MAT.EMISSIVE); w.box(R, 0.62, 1.12, -2.12, 0.2, 0.16, 0.04, LAMP, MAT.EMISSIVE); }
  if (!dead) { w.box(R, -0.75, 1.0, 2.02, 0.15, 0.1, 0.03, TAIL, MAT.EMISSIVE); w.box(R, 0.75, 1.0, 2.02, 0.15, 0.1, 0.03, TAIL, MAT.EMISSIVE); }
  for (const [sx, sz] of [[-1, -1.38], [1, -1.38], [-1, 1.35], [1, 1.35]]) {
    joint(vPart, R, sx * 0.98, 0.42, sz, sz < 0 ? (v.steer || 0) : 0, v.wheel, 0);
    w.box(vPart, 0, 0, 0, 0.34, 0.84, 0.84, RUBBER, MAT.METAL);
    w.box(vPart, sx * 0.02, 0, 0, 0.36, 0.38, 0.38, [0.25, 0.25, 0.23], MAT.METAL);
  }
  // pintle MG
  w.box(R, 0, 1.6, 0.95, 0.1, 0.9, 0.1, DARK, MAT.METAL);
  joint(vMg, R, 0, 2.08, 0.95, (v.mgYaw ?? v.yaw) - v.yaw, v.mgPitch || 0, 0);
  w.box(vMg, 0, 0, -0.45, 0.09, 0.11, 0.95, GUN, MAT.METAL);
  w.box(vMg, 0, -0.06, 0.05, 0.18, 0.18, 0.3, GUN, MAT.METAL);
  w.box(vMg, 0, 0.02, -0.15, 0.55, 0.32, 0.04, paint, A);
}

function writeHeli(w, v, paint, A, band, dead) {
  const R = vRoot;
  w.box(R, 0, 1.6, -0.4, 1.7, 1.55, 4.0, paint, A);                  // cabin
  w.box(R, 0, 1.35, -2.9, 1.25, 1.1, 1.4, paint, A);                 // nose
  joint(vPart, R, 0, 2.15, -2.45, 0, -0.35, 0);
  w.box(vPart, 0, 0, 0, 1.3, 0.85, 1.9, dead ? DARK : GLASSC, dead ? A : MAT.GLASS); // canopy
  w.box(R, 0, 2.55, 0.2, 1.3, 0.55, 2.2, paint, A);                  // engine housing
  w.box(R, 0, 2.1, 4.0, 0.55, 0.55, 4.6, paint, A);                  // tail boom
  w.box(R, 0, 2.95, 6.1, 0.14, 1.6, 0.95, paint, A);                 // fin
  w.box(R, 0, 2.15, 5.6, 2.0, 0.08, 0.55, paint, A);                 // stabiliser
  for (const sx of [-1, 1]) {
    w.box(R, sx * 1.05, 0.08, -0.4, 0.12, 0.12, 3.8, DARK, MAT.METAL); // skids
    w.box(R, sx * 0.95, 0.5, -1.3, 0.08, 0.8, 0.08, DARK, MAT.METAL);
    w.box(R, sx * 0.95, 0.5, 0.6, 0.08, 0.8, 0.08, DARK, MAT.METAL);
    w.box(R, sx * 1.2, 1.25, -0.6, 1.3, 0.1, 0.7, paint, A);          // stub wing
    w.box(R, sx * 1.4, 1.05, -0.6, 0.38, 0.38, 1.25, DARK, MAT.METAL); // rocket pod
    w.box(R, sx * 0.86, 1.95, -0.6, 0.03, 0.15, 1.2, band, MAT.EMISSIVE);
  }
  if (!dead) { w.box(R, 0, 0.75, -1.0, 0.12, 0.08, 0.12, [3, 0.2, 0.1], MAT.EMISSIVE); }
  // chin gun
  joint(vMg, R, 0, 0.8, -3.45, (v.mgYaw ?? v.yaw) - v.yaw, (v.mgPitch ?? -0.2) - v.pitch, 0);
  w.box(vMg, 0, 0, 0, 0.42, 0.4, 0.42, DARK, MAT.METAL);
  w.box(vMg, 0, 0, -0.55, 0.08, 0.08, 0.8, GUN, MAT.METAL);
  // main rotor
  joint(vPart, R, 0, 3.05, 0.2, 0, 0, 0);
  w.box(vPart, 0, 0, 0, 0.3, 0.35, 0.3, DARK, MAT.METAL);
  const blades = dead ? 2 : 4;
  for (let b = 0; b < blades; b++) {
    joint(vMg, vPart, 0, 0.12, 0, v.rotor + (b / blades) * Math.PI * 2, dead ? -0.3 : 0.03, 0);
    w.box(vMg, 0, 0, -2.9, 0.34, 0.05, 5.6, DARK, MAT.METAL);
  }
  // tail rotor
  joint(vPart, R, 0.32, 2.95, 6.3, 0, 0, 0);
  for (let b = 0; b < 2; b++) {
    joint(vMg, vPart, 0, 0, 0, 0, v.rotor * 1.7 + b * Math.PI / 2, 0);
    w.box(vMg, 0, 0, 0, 0.04, 1.4, 0.18, DARK, MAT.METAL);
  }
}
