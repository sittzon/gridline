// A strike round's base targets dressed (shared/gen/base.js lays out their blocks: map.base.targets, each { kind, x, z, y
// its floor, o a quarter turn each, w, d, boxes }): the command post, hangar, fuel tanks, ammunition bays, control tower,
// barracks and radar mast are destructible blocks the static pass draws; this draws from primitives over them what makes
// each read as what it is - windows and doors, roofs, a glazed cab, an arched hangar roof, round tanks, a lattice mast.
// Every piece hangs off the blocks it touches (`dead`: a block it overlaps gone, and it goes too), so a target bombed
// loses its dressing with its walls. None of it is solid: thin, or over what is. main.js drawTargets caches each target
// still, keyed on which of its blocks stand; the radar's turning head is drawn live (writeRadarHead).
import { mat4 } from '/fieldkit/core/math.js';
import { MAT, SHAPE } from './renderer.js';
import { KIND } from '/shared/map.js';

const C = {
  conc: [0.46, 0.45, 0.42], concD: [0.33, 0.325, 0.31], steel: [0.2, 0.22, 0.19], dark: [0.12, 0.13, 0.12], glass: [0.09, 0.12, 0.14],
  lit: [1.15, 0.88, 0.52], white: [0.78, 0.77, 0.72], red: [0.6, 0.08, 0.06], yellow: [0.78, 0.62, 0.12], wood: [0.38, 0.3, 0.2],
  bag: [0.47, 0.42, 0.31], bagDry: [0.6, 0.54, 0.4], net: [0.24, 0.27, 0.17], netB: [0.3, 0.26, 0.17], lamp: [1.6, 1.25, 0.7], black: [0.07, 0.07, 0.07],
  hangar: [0.33, 0.36, 0.27], rib: [0.27, 0.3, 0.22], tin: [0.36, 0.38, 0.33], tinD: [0.28, 0.3, 0.26], fuel: [0.72, 0.7, 0.62], olive: [0.3, 0.33, 0.22],
  base: [0.6, 0.58, 0.53], frame: [0.85, 0.84, 0.8], mast: [0.62, 0.14, 0.1], mastW: [0.82, 0.8, 0.76], redLamp: [2.2, 0.25, 0.15], grate: [0.24, 0.25, 0.24],
};
const R = mat4.create(), L = mat4.create(), T = mat4.create(), UP = -Math.PI / 2;

// the target's blocks in its own frame (u along w, v along d, y over its floor): [u0, v0, y0, u1, v1, y1, id]
function localBoxes(t, map) {
  const out = [], s = t.o;
  for (const id of t.boxes) {
    const b = map.boxes[id];
    if (!b) continue;
    const cx = (b.min[0] + b.max[0]) / 2 - t.x, cz = (b.min[2] + b.max[2]) / 2 - t.z, ex = (b.max[0] - b.min[0]) / 2, ez = (b.max[2] - b.min[2]) / 2;
    const [a, c] = s === 0 ? [cx, cz] : s === 1 ? [cz, -cx] : s === 2 ? [-cx, -cz] : [-cz, cx];
    const [ea, ec] = s % 2 ? [ez, ex] : [ex, ez];
    out.push([a - ea + t.w / 2, c - ec + t.d / 2, b.min[1] - t.y, a + ea + t.w / 2, c + ec + t.d / 2, b.max[1] - t.y, id]);
  }
  return out;
}

// the signature of which of a target's blocks stand (main.js's cache key)
export function targetSig(t, map) {
  let s = 0, n = 0;
  for (const id of t.boxes) if (map.alive[id]) { s = (s * 31 + id) | 0; n++; }
  return n + ':' + s;
}
export const floorOf = (t, map) => t.y ?? map.heightAt(t.x, t.z);

// ctx: { map, lod (0 near .. 2 far), night (0 / 1), team (the base's side's colour), paint ([a, b]: the land's camouflage) }
export function writeTarget(w, t, ctx) {
  const { map, lod, night } = ctx, y0 = floorOf(t, map), hw = t.w / 2, hd = t.d / 2;
  mat4.compose(R, t.x, y0, t.z, -t.o * Math.PI / 2, 0, 0, 1, 1, 1);
  const boxes = localBoxes(t, map);
  let seed = (Math.round(t.x * 13 + t.z * 7) >>> 0) || 1;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  const E = 0.05;
  // a piece overlapping (or touching) any block that's gone goes with it
  const dead = (u0, v0, ya, u1, v1, yb) => {
    for (const b of boxes) if (!map.alive[b[6]] && u0 < b[3] + E && u1 > b[0] - E && v0 < b[4] + E && v1 > b[1] - E && ya < b[5] + E && yb > b[2] - E) return true;
    return false;
  };
  // the ground under (u, v), over the floor
  const P = (u, v) => { const a = u - hw, b = v - hd; return t.o === 0 ? [t.x + a, t.z + b] : t.o === 1 ? [t.x - b, t.z + a] : t.o === 2 ? [t.x - a, t.z - b] : [t.x + b, t.z - a]; };
  const gy = (u, v) => map.heightAt(...P(u, v)) - y0;
  // an axis-aligned box by two corners (any order)
  const BX = (ua, va, ya, ub, vb, yb, col, mat, shape = SHAPE.BOX, info = 0) => {
    const u0 = Math.min(ua, ub), u1 = Math.max(ua, ub), v0 = Math.min(va, vb), v1 = Math.max(va, vb), y0_ = Math.min(ya, yb), y1 = Math.max(ya, yb);
    if (dead(u0, v0, y0_, u1, v1, y1)) return;
    w.box(R, (u0 + u1) / 2 - hw, (y0_ + y1) / 2, (v0 + v1) / 2 - hd, u1 - u0, y1 - y0_, v1 - v0, col, mat, shape, 0, 0, info);
  };
  // a turned one by its middle and size, hanging off the blocks within its reach (or `A`: [u0, v0, y0, u1, v1, y1]). A
  // cylinder (its axis the primitive's local Z) unturned stands upright, sy its height; turned, sz is its length
  const RB = (u, v, y, yaw, pitch, roll, sx, sy, sz, col, mat, shape = SHAPE.BOX, info = 0, A = null) => {
    if (A ? dead(...A) : (yaw || pitch || roll) ? dead(u - Math.max(sx, sz) / 2, v - Math.max(sx, sz) / 2, y - Math.max(sx, sy, sz) / 2, u + Math.max(sx, sz) / 2, v + Math.max(sx, sz) / 2, y + Math.max(sx, sy, sz) / 2)
      : dead(u - sx / 2, v - sz / 2, y - sy / 2, u + sx / 2, v + sz / 2, y + sy / 2)) return;
    const up = shape === SHAPE.CYL && !yaw && !pitch && !roll;
    mat4.compose(L, u - hw, y, v - hd, yaw, up ? UP : pitch, roll, 1, 1, 1); mat4.multiply(T, R, L);
    w.box(T, 0, 0, 0, sx, up ? sz : sy, up ? sy : sz, col, mat, shape, 0, 0, info);
  };
  // sandbags along (u0, v0) -> (u1, v1) at y
  const bags = (u0, v0, u1, v1, y, A = null) => {
    const len = Math.hypot(u1 - u0, v1 - v0), n = Math.max(1, Math.round(len / 0.6)), yaw = Math.atan2(-(v1 - v0), u1 - u0);
    for (let k = 0; k < n; k++) { const f = (k + 0.5) / n; RB(u0 + (u1 - u0) * f, v0 + (v1 - v0) * f, y + 0.12, yaw + (rnd() - 0.5) * 0.12, 0, (rnd() - 0.5) * 0.06, len / n * 0.97, 0.24, 0.36, rnd() < 0.3 ? C.bagDry : C.bag, MAT.SANDBAG, SHAPE.BOX, 0, A); }
  };
  // a wall's face: plane u = at (axis 'u', running along v) or v = at, facing out (+1 / -1). `on` maps (s along it, d out
  // from it, y) to a box's corners
  const face = (axis, at, out) => ({ axis, at, out, box: (s0, d0, ya, s1, d1, yb, col, mat, shape, info) => axis === 'u' ? BX(at + out * d0, s0, ya, at + out * d1, s1, yb, col, mat, shape, info) : BX(s0, at + out * d0, ya, s1, at + out * d1, yb, col, mat, shape, info) });
  // a window on a face: pane, frame and sill (lit now and then at night)
  const win = (F, s0, s1, ya, yb, frameCol = C.frame, mull = true) => {
    const lit = night && rnd() < 0.45;
    F.box(s0, 0, ya, s1, 0.03, yb, lit ? C.lit : C.glass, lit ? MAT.EMISSIVE : MAT.GLASS);
    if (lod > 1) return;
    F.box(s0 - 0.07, 0, yb, s1 + 0.07, 0.07, yb + 0.07, frameCol, MAT.PAINT, SHAPE.BOX, 0.3);
    F.box(s0 - 0.07, 0, ya, s0, 0.07, yb, frameCol, MAT.PAINT, SHAPE.BOX, 0.3); F.box(s1, 0, ya, s1 + 0.07, 0.07, yb, frameCol, MAT.PAINT, SHAPE.BOX, 0.3);
    F.box(s0 - 0.12, 0, ya - 0.07, s1 + 0.12, 0.14, ya, C.concD, MAT.CONCRETE);
    if (mull && s1 - s0 > 0.9) F.box((s0 + s1) / 2 - 0.025, 0, ya, (s0 + s1) / 2 + 0.025, 0.05, yb, frameCol, MAT.PAINT, SHAPE.BOX, 0.3);
  };
  // the doorway in a face: the run along it (lo..hi) at the bottom course that no block fills, the face's depth `deep`
  const doorway = (F, lo, hi, deep) => {
    const has = (s) => boxes.some((b) => { const [u, v] = F.axis === 'u' ? [F.at - F.out * deep / 2, s] : [s, F.at - F.out * deep / 2]; return u > b[0] && u < b[3] && v > b[1] && v < b[4] && 1 > b[2] && 1 < b[5]; });
    let a = null, b = null;
    for (let s = lo + 0.05; s < hi; s += 0.1) if (!has(s)) { if (a === null) a = s - 0.05; b = s + 0.05; }
    return a === null ? null : [a, b];
  };
  // a steel door's frame in a doorway (s0..s1, `h` high) and its leaf standing open against the face beside it, a
  // panel of the wall's own over it to the top `top` (the doorway runs up through every course), `deep` thick
  const door = (F, s0, s1, h, top, deep, wallCol, wallMat, leafCol = C.olive) => {
    const m = (s0 + s1) / 2, half = Math.min(0.95, (s1 - s0) / 2), d0 = m - half, d1 = m + half;
    if (top > h) F.box(s0, -deep, h, s1, 0, top, wallCol, wallMat);   // (over the door)
    if (d0 > s0 + 0.02) { F.box(s0, -deep, 0, d0, 0, h, wallCol, wallMat); F.box(d1, -deep, 0, s1, 0, h, wallCol, wallMat); }
    F.box(d0 - 0.08, 0, 0, d0, 0.06, h + 0.08, C.steel, MAT.METAL); F.box(d1, 0, 0, d1 + 0.08, 0.06, h + 0.08, C.steel, MAT.METAL); F.box(d0 - 0.08, 0, h, d1 + 0.08, 0.06, h + 0.08, C.steel, MAT.METAL);
    F.box(d0 - 0.1 - 2 * half, 0.07, 0.02, d0 - 0.1, 0.13, h - 0.04, leafCol, MAT.PAINT, SHAPE.BOX, 0.5);   // (the leaf, open)
    if (lod < 2) { F.box(d0 - 0.06, 0.06, h + 0.25, d0 + 0.3, 0.12, h + 0.3, C.steel, MAT.METAL); F.box(m - 0.15, 0.12, h + 0.2, m + 0.15, 0.32, h + 0.38, night ? C.lamp : [0.55, 0.5, 0.35], night ? MAT.EMISSIVE : MAT.GLASS, SHAPE.CYL); }
    return [d0, d1];
  };
  // a step of concrete out from a doorway down to the ground
  const step = (F, s0, s1) => { const [u, v] = F.axis === 'u' ? [F.at + F.out * 0.6, (s0 + s1) / 2] : [(s0 + s1) / 2, F.at + F.out * 0.6]; const g = gy(u, v); if (g < -0.05) F.box(s0 - 0.2, 0, Math.min(-0.02, g - 0.2), s1 + 0.2, 1.1, -0.02, C.concD, MAT.CONCRETE); };
  // a plaque: white board, a band of the side's colour, three black lines of lettering
  const plaque = (F, s0, y) => {
    if (lod > 1) return;
    F.box(s0, 0, y, s0 + 1.1, 0.04, y + 0.5, C.white, MAT.PAINT, SHAPE.BOX, 0.4); F.box(s0 + 0.05, 0.04, y + 0.36, s0 + 1.05, 0.055, y + 0.45, ctx.team, MAT.PAINT);
    for (let k = 0; k < 3; k++) F.box(s0 + 0.1, 0.04, y + 0.07 + k * 0.08, s0 + 0.5 + (k % 2) * 0.45, 0.05, y + 0.1 + k * 0.08, C.black, MAT.PAINT);
  };
  // a pitched roof of tin over strips along u (u0..u1, eaves at v0 / v1 overhanging `over`, its ridge `rise` over `base`),
  // each 2 m bay hanging off the strip under it; gables stepped in at both ends
  const pitched = (u0, u1, v0, v1, base, rise, over, col, gable) => {
    const mid = (v0 + v1) / 2, half = (v1 - v0) / 2 + over, run = Math.hypot(half, rise), a = Math.atan2(rise, half), n = Math.max(1, Math.round((u1 - u0) / 2)), st = (u1 - u0) / n;
    for (let k = 0; k < n; k++) {
      const ua = u0 + k * st, um = ua + st / 2, A = [ua + 0.06, v0, base - 0.3, ua + st - 0.06, v1, base - 0.1];
      for (const sg of [-1, 1]) RB(um, mid + sg * half / 2, base + rise / 2 + 0.04, 0, sg * a, 0, st + 0.02, 0.06, run, col, MAT.PAINT, SHAPE.BOX, 0.5, A);
      RB(um, mid, base + rise + 0.05, 0, 0, 0, st + 0.02, 0.1, 0.3, C.tinD, MAT.PAINT, SHAPE.BOX, 0.5, A);   // (the ridge cap)
      if (lod < 2) for (let r = 0.3; r < st; r += 0.6) for (const sg of [-1, 1]) RB(ua + r, mid + sg * half / 2, base + rise / 2 + 0.08, 0, sg * a, 0, 0.04, 0.03, run, C.tinD, MAT.PAINT, SHAPE.BOX, 0.5, A);   // (the corrugation's ribs)
    }
    for (const [ue, sg] of [[u0, -1], [u1, 1]]) for (let s = v0; s < v1 - 1e-6; s += 0.5) {   // (the gables: boards stepping up to the ridge)
      const e = Math.min(s + 0.5, v1), h = rise * (1 - Math.abs((s + e) / 2 - mid) / half);
      BX(ue - (sg > 0 ? 0.08 : 0), s, base - 0.02, ue + (sg > 0 ? 0 : 0.08), e, base + h, gable, MAT.PAINT, SHAPE.BOX, 0.4);
    }
  };

  const k = t.kind;
  if (k === 'command') {   // ---- a squat concrete post: firing slits under hoods, a steel door, antennas and a dish on the roof
    const H = 3.2, top = 4.0, Fs = [face('u', 0, -1), face('u', 11, 1), face('v', 0, -1), face('v', 11, 1)];
    for (const F of Fs) for (const [s0, s1] of F === Fs[0] ? [[1.4, 2.9]] : [[2, 3.6], [7.4, 9]]) {
      win(F, s0, s1, 1.9, 2.25, C.steel, false);
      F.box(s0 - 0.25, 0, 2.32, s1 + 0.25, 0.32, 2.44, C.conc, MAT.CONCRETE);   // (the hood)
    }
    const dw = doorway(Fs[0], 1.2, 9.8, 1.2);
    if (dw) { const [d0, d1] = door(Fs[0], dw[0], dw[1], 2.2, H, 1.2, C.conc, MAT.CONCRETE); plaque(Fs[0], d1 + 0.5, 1.3); step(Fs[0], d0, d1); for (let c = 0; c < 3; c++) bags(-2.4, d0 - 0.8 + c * 0.1, -2.4, d1 + 0.8 - c * 0.1, gy(-2.4, (d0 + d1) / 2) + c * 0.25, [-2.8, d0, -2, -2, d1, 0]); }
    // the slab's drip edge, a bay at a time (each over its own roof strip)
    const n = Math.max(1, Math.round(11 / 2)), st = 11 / n;
    for (let i = 0; i < n; i++) { BX(i * st, -0.1, top - 0.16, (i + 1) * st, 0, top - 0.06, C.concD, MAT.CONCRETE); BX(i * st, 11, top - 0.16, (i + 1) * st, 11.1, top - 0.06, C.concD, MAT.CONCRETE); }
    BX(-0.1, 0, top - 0.16, 0, 11, top - 0.06, C.concD, MAT.CONCRETE); BX(11, 0, top - 0.16, 11.1, 11, top - 0.06, C.concD, MAT.CONCRETE);
    // on the roof: two whip aerials on their bases, a dish on its stand, vents, a sandbagged lookout, a camouflage net
    for (const [u, v] of [[9.6, 1.4], [9.6, 9.6]]) { RB(u, v, top + 0.2, 0, 0, 0, 0.3, 0.4, 0.3, C.steel, MAT.METAL, SHAPE.CYL); RB(u, v, top + 3.6, 0, 0, 0, 0.05, 6.6, 0.05, C.dark, MAT.METAL, SHAPE.CYL); }
    RB(2.6, 8.6, top + 0.5, 0, 0, 0, 0.12, 1.0, 0.12, C.steel, MAT.METAL, SHAPE.CYL);
    RB(2.6, 8.6, top + 1.15, 0.6, UP + 0.9, 0, 1.5, 1.5, 0.45, C.white, MAT.PAINT, SHAPE.DOME, 0.2);
    for (const [u, v] of [[5.5, 2.2], [7.5, 2.2]]) { RB(u, v, top + 0.3, 0, 0, 0, 0.4, 0.6, 0.4, C.concD, MAT.CONCRETE, SHAPE.CYL); RB(u, v, top + 0.66, 0, UP, 0, 0.7, 0.7, 0.3, C.steel, MAT.METAL, SHAPE.DOME); }
    for (let c = 0; c < 2; c++) { bags(0.3, 0.3 + c * 0.05, 4, 0.3 + c * 0.05, top + c * 0.24); bags(0.3 + c * 0.05, 0.6, 0.3 + c * 0.05, 4, top + c * 0.24); }
    if (lod < 2) {
      for (const [u, v] of [[4.5, 4.5], [8.5, 4.5], [4.5, 8.5], [8.5, 8.5]]) RB(u, v, top + 0.9, 0, 0, 0, 0.08, 1.8, 0.08, C.wood, MAT.WOOD, SHAPE.CYL);
      BX(4, 4, top + 1.8, 9, 9, top + 1.84, C.net, MAT.CLOTH);
      for (let i = 0; i < 18; i++) RB(4 + rnd() * 5, 4 + rnd() * 5, top + 1.86, rnd() * 6.28, (rnd() - 0.5) * 0.4, (rnd() - 0.5) * 0.4, 0.5 + rnd() * 0.6, 0.05, 0.3 + rnd() * 0.3, rnd() < 0.5 ? C.net : C.netB, MAT.CLOTH);
      // a generator beside the post, its exhaust and cable
      const gu = 4, gv = 12.1, g = gy(gu, gv);
      if (g > -3) { BX(gu - 0.9, gv - 0.5, g, gu + 0.9, gv + 0.5, g + 1.1, C.olive, MAT.PAINT, SHAPE.BOX, 0.5); BX(gu - 0.7, gv - 0.52, g + 0.3, gu + 0.2, gv - 0.5, g + 0.9, C.dark, MAT.METAL); RB(gu + 0.6, gv, g + 1.45, 0, 0, 0, 0.1, 0.7, 0.1, C.dark, MAT.METAL, SHAPE.CYL); BX(gu - 0.05, 11, g + 0.02, gu + 0.05, gv - 0.5, g + 0.06, C.black, MAT.RUBBER); }
    }
  } else if (k === 'hangar') {   // ---- an arched tin roof over its walls, ribbed sides, clerestory windows, its doors slid open
    const top = 7.4, n = 10, st = 2, rise = 2.6, span = 7.3, arch = (v) => top + rise * Math.max(0, 1 - ((v - 7) / span) ** 2);
    for (let i = 0; i < n; i++) {   // (each bay of the arch over its roof strip)
      const ua = i * st, A = [ua + 0.06, 0.5, top - 0.3, ua + st - 0.06, 13.5, top - 0.1];
      for (let s = 0; s < 12; s++) {
        const va = -0.3 + s * 14.6 / 12, vb = va + 14.6 / 12, ya = arch(va), yb = arch(vb);
        RB(ua + st / 2, (va + vb) / 2, (ya + yb) / 2 + 0.04, 0, -Math.atan2(yb - ya, vb - va), 0, st + 0.02, 0.08, Math.hypot(vb - va, yb - ya) + 0.03, C.tin, MAT.PAINT, SHAPE.BOX, 0.45, A);
      }
      if (lod < 2) for (let s = 0; s < 12; s++) {   // (a rib down the arch at each bay's edge)
        const va = -0.3 + s * 14.6 / 12, vb = va + 14.6 / 12, ya = arch(va), yb = arch(vb);
        RB(ua + 0.03, (va + vb) / 2, (ya + yb) / 2 + 0.1, 0, -Math.atan2(yb - ya, vb - va), 0, 0.08, 0.06, Math.hypot(vb - va, yb - ya) + 0.03, C.tinD, MAT.PAINT, SHAPE.BOX, 0.5, A);
      }
    }
    for (const [ue, sg] of [[0, -1], [20, 1]]) for (let s = -0.3; s < 14.3 - 1e-6; s += 0.5) {   // (the arch's ends, boarded in: the front's over its doorway)
      const e = Math.min(s + 0.5, 14.3);
      BX(ue + (sg > 0 ? 0 : -0.1), s, top - 0.45, ue + (sg > 0 ? 0.1 : 0), e, Math.min(arch(s), arch(e)) + 0.02, C.hangar, MAT.PAINT, SHAPE.BOX, 0.45);
    }
    const sides = [face('v', 0, -1), face('v', 14, 1)], back = face('u', 20, 1), course = 7 / 3;
    for (const F of sides) for (let c = 0; c < 10; c++) {   // (clerestory windows, a band of the side's colour, ribs below them)
      win(F, c * 2 + 0.25, c * 2 + 1.75, 5.0, 5.9, C.dark);
      if (lod < 2) { F.box(c * 2, 0, 6.3, c * 2 + 2, 0.03, 6.6, ctx.team, MAT.PAINT, SHAPE.BOX, 0.5); for (let r = 0.25; r < 2; r += 0.5) for (let cc = 0; cc < 2; cc++) F.box(c * 2 + r - 0.03, 0, cc * course + 0.05, c * 2 + r + 0.03, 0.05, (cc + 1) * course - 0.05, C.rib, MAT.PAINT, SHAPE.BOX, 0.5); }
    }
    if (lod < 2) for (let r = 0.5; r < 14; r += 0.5) for (let cc = 0; cc < 3; cc++) back.box(r - 0.03, 0, cc * course + 0.05, r + 0.03, 0.05, (cc + 1) * course - 0.05, C.rib, MAT.PAINT, SHAPE.BOX, 0.5);
    win(back, 3, 5, 1.2, 2.2, C.dark); win(back, 9, 11, 1.2, 2.2, C.dark);
    // the doors: a header with its track across the front, two leaves each side slid out past the walls
    for (let i = 0; i < 7; i++) BX(-0.25, i * 2, 6.6, 0.25, i * 2 + 2, 7.0, C.steel, MAT.METAL);
    for (const [v0, v1, u0] of [[-0.75, -0.6, -4.2], [-0.55, -0.4, -4.6], [14.4, 14.55, -4.6], [14.6, 14.75, -4.2]]) BX(u0, v0, gy(u0 + 2, v0) + 0.05, 0.3, v1, 6.6, C.hangar, MAT.PAINT, SHAPE.BOX, 0.55);
    for (const v of [-0.75, 14.75]) BX(-4.7, v - 0.08, 6.6, 0.4, v + 0.08, 6.75, C.steel, MAT.METAL);
    if (lod < 2) {   // inside: a workbench along the back, drums, a tool cart, crates; yellow lines on the floor at its mouth
      const g = (u, v) => gy(u, v);
      BX(17.5, 3, g(18, 4) + 0.85, 19.3, 7, g(18, 4) + 0.95, C.wood, MAT.WOOD); BX(17.6, 3.1, g(18, 4), 19.2, 6.9, g(18, 4) + 0.85, C.olive, MAT.PAINT, SHAPE.BOX, 0.6);
      for (let i = 0; i < 5; i++) { const u = 17.8 + (i % 2) * 0.65, v = 9 + i * 0.62; RB(u, v, g(u, v) + 0.45, 0, 0, 0, 0.58, 0.9, 0.58, i % 3 ? C.olive : C.red, MAT.PAINT, SHAPE.CYL, 0.6); }
      for (let i = 0; i < 4; i++) { const u = 15 + (i % 2) * 1.3, v = 11.5 + (i >> 1) * 1.1, h = 0.8; BX(u, v, g(u, v), u + 1.1, v + 0.9, g(u, v) + h, C.wood, MAT.WOOD); }
      BX(13, 2, g(13.5, 2.5) + 0.2, 14.2, 2.9, g(13.5, 2.5) + 0.95, C.red, MAT.PAINT, SHAPE.BOX, 0.4);
      for (const v of [2.5, 11.5]) BX(-3, v - 0.08, gy(-1.5, v) + 0.01, 4, v + 0.08, gy(-1.5, v) + 0.03, C.yellow, MAT.PAINT, SHAPE.BOX, 0.7);
    }
  } else if (k === 'fuel') {   // ---- three round tanks over their blocks, bands, a ladder, a dome, the pipework along the front
    for (let i = 0; i < 3; i++) {
      const uc = 3.7 + i * 7.3, vc = 4, r = 3.5;
      const lo = Math.min(...boxes.filter((b) => b[0] < uc && b[3] > uc && b[2] < 1).map((b) => b[2]), 0);
      const A0 = [uc - 0.1, vc - 0.1, 0.5, uc + 0.1, vc + 0.1, 0.7], A1 = [uc - 0.1, vc - 0.1, 3.5, uc + 0.1, vc + 0.1, 3.7];
      RB(uc, vc, (lo + 2.6) / 2, 0, 0, 0, 2 * r, 2.6 - lo, 2 * r, C.fuel, MAT.PAINT, SHAPE.CYL, 0.3, A0);
      RB(uc, vc, 3.8, 0, 0, 0, 2 * r, 2.4, 2 * r, C.fuel, MAT.PAINT, SHAPE.CYL, 0.3, A1);
      RB(uc, vc, 5, 0, UP, 0, 2 * r - 0.02, 2 * r - 0.02, 0.9, C.fuel, MAT.PAINT, SHAPE.DOME, 0.3, A1);
      RB(uc, vc, 2.6, 0, 0, 0, 2 * r + 0.08, 0.1, 2 * r + 0.08, C.concD, MAT.PAINT, SHAPE.CYL, 0.5, A0);   // (the seam's band)
      RB(uc, vc, 4.9, 0, 0, 0, 2 * r + 0.08, 0.12, 2 * r + 0.08, C.concD, MAT.PAINT, SHAPE.CYL, 0.5, A1);
      if (lod < 2) {
        // a ladder up its front with a hoop cage over the upper half, a hatch and a vent on top, a number
        const lu = uc - r - 0.12;
        for (const dv of [-0.22, 0.22]) { RB(lu, vc + dv, 1.3, 0, 0, 0, 0.05, 2.6, 0.05, C.steel, MAT.METAL, SHAPE.BOX, 0, A0); RB(lu, vc + dv, 4.0, 0, 0, 0, 0.05, 2.8, 0.05, C.steel, MAT.METAL, SHAPE.BOX, 0, A1); }
        for (let y = 0.4; y < 5.3; y += 0.35) RB(lu, vc, y, 0, 0, 0, 0.04, 0.04, 0.48, C.steel, MAT.METAL, SHAPE.BOX, 0, y < 2.6 ? A0 : A1);
        for (let y = 3; y < 5.4; y += 0.6) RB(lu - 0.35, vc, y, 0, 0, 0, 0.04, 0.04, 0.8, C.steel, MAT.METAL, SHAPE.BOX, 0, A1);
        RB(uc - 1.2, vc, 5.35, 0, 0, 0, 0.7, 0.18, 0.7, C.steel, MAT.METAL, SHAPE.CYL, 0, A1); RB(uc + 1, vc + 1, 5.45, 0, 0, 0, 0.25, 0.5, 0.25, C.steel, MAT.METAL, SHAPE.CYL, 0, A1);
        RB(lu - 0.03, vc - 1.0, 1.4, 0, 0, Math.PI / 4, 0.03, 0.45, 0.45, C.red, MAT.PAINT, SHAPE.BOX, 0, A0);   // (a hazard diamond on a plate by the ladder)
        RB(lu + 0.0, vc - 1.0, 1.4, 0, 0, 0, 0.03, 0.75, 0.75, C.white, MAT.PAINT, SHAPE.BOX, 0.3, A0);
      }
      // its outlet: a pipe out of the front, a valve, and down into the header
      RB(uc + 1.4, 0, 0.45, Math.PI, 0, 0, 0.22, 0.22, 1.8, C.steel, MAT.METAL, SHAPE.CYL, 0, A0);
      if (lod < 2) RB(uc + 1.4, -0.3, 0.45, 0, 0, 0, 0.4, 0.3, 0.4, C.red, MAT.PAINT, SHAPE.CYL, 0.3, A0);   // (its valve's wheel)
    }
    // the header along the front on its stands
    for (let i = 0; i < 4; i++) { const u = i * 7 + 0.5; BX(u - 0.15, -1.0, Math.min(-0.02, gy(u, -0.9) - 0.1), u + 0.15, -0.8, 0.33, C.concD, MAT.CONCRETE); }
    RB(11, -0.9, 0.45, Math.PI / 2, 0, 0, 0.25, 0.25, 22, C.steel, MAT.METAL, SHAPE.CYL, 0, [-1, -1.1, 0.3, 23, -0.7, 0.6]);
  } else if (k === 'ammo') {   // ---- strapped and stencilled crates, sandbags on the bay walls, a net over it all, warning signs
    for (const b of boxes) {
      if (map.boxes[b[6]].kind !== KIND.CRATE || lod > 1) continue;
      const [u0, v0, ya, u1, v1, yb] = b, mu = (u0 + u1) / 2;
      BX(u0 - 0.02, v0 - 0.02, yb - 0.08, u1 + 0.02, v1 + 0.02, yb - 0.02, C.dark, MAT.WOOD);   // (the lid's rim)
      for (const f of [0.3, 0.7]) BX(u0 + (u1 - u0) * f - 0.04, v0 - 0.015, Math.max(ya, 0), u0 + (u1 - u0) * f + 0.04, v1 + 0.015, yb - 0.08, C.dark, MAT.METAL);   // (straps)
      BX(u0 - 0.012, v0 + 0.3, Math.max(ya, 0) + 0.3, u0, v1 - 0.3, Math.max(ya, 0) + 0.45, C.yellow, MAT.PAINT, SHAPE.BOX, 0.5);   // (a stencil band)
      if (rnd() < 0.5) BX(mu - 0.25, v0 - 0.012, Math.max(ya, 0) + 0.3, mu + 0.25, v0, Math.max(ya, 0) + 0.6, C.yellow, MAT.PAINT, SHAPE.BOX, 0.5);
    }
    for (let c = 0; c < 2; c++) { bags(0, 0.25, 13, 0.25, 1.4 + c * 0.24); bags(0, 10.75, 13, 10.75, 1.4 + c * 0.24); bags(12.75, 0.6, 12.75, 10.4, 1.4 + c * 0.24); }
    for (const [s0, F] of [[3, face('v', 0, -1)], [9, face('v', 0, -1)], [5, face('u', 13, 1)]]) {
      F.box(s0, 0, 0.55, s0 + 0.7, 0.04, 1.25, C.white, MAT.PAINT, SHAPE.BOX, 0.4);
      const [u, v] = F.axis === 'u' ? [13.06, s0 + 0.35] : [s0 + 0.35, -0.06];
      RB(u, v, 0.9, F.axis === 'u' ? Math.PI / 2 : 0, 0, Math.PI / 4, 0.4, 0.4, 0.03, C.red, MAT.PAINT);
    }
    // the net over the bays on poles at the corners and along the sides
    for (const [u, v] of [[-0.5, -0.5], [6.5, -0.5], [13.5, -0.5], [-0.5, 11.5], [6.5, 11.5], [13.5, 11.5]]) { const g = gy(u, v); RB(u, v, (g + 3.6) / 2, 0, 0, 0, 0.12, 3.6 - g, 0.12, C.wood, MAT.WOOD, SHAPE.CYL); }
    BX(-0.6, -0.6, 3.6, 13.6, 11.6, 3.64, C.net, MAT.CLOTH);
    if (lod < 2) for (let i = 0; i < 40; i++) RB(rnd() * 14 - 0.5, rnd() * 12 - 0.5, 3.66, rnd() * 6.28, (rnd() - 0.5) * 0.4, (rnd() - 0.5) * 0.4, 0.6 + rnd() * 0.7, 0.05, 0.3 + rnd() * 0.4, rnd() < 0.5 ? C.net : C.netB, MAT.CLOTH);
    for (const v of [-0.6, 11.6]) RB(6.5, v + (v < 0 ? -0.37 : 0.37), 3.15, 0, v < 0 ? -0.9 : 0.9, 0, 14.2, 0.04, 1.2, C.net, MAT.CLOTH);   // (its skirts, hanging off the sides)
  } else if (k === 'tower') {   // ---- three storeys of windows, a glazed cab on its roof with a balcony, a beacon, aerials
    const H = 9, top = 9.4, Fs = [face('u', 0, -1), face('u', 6, 1), face('v', 0, -1), face('v', 6, 1)];
    for (const F of Fs) {
      if (F !== Fs[0]) win(F, 1.8, 4.2, 1.2, 2.2, C.frame);
      win(F, 1.6, 4.4, 4.1, 5.3, C.frame); win(F, 1.6, 4.4, 7.1, 8.3, C.frame);
      F.box(0, 0, 3.0, 6, 0.05, 3.12, C.concD, MAT.CONCRETE); F.box(0, 0, 6.0, 6, 0.05, 6.12, C.concD, MAT.CONCRETE);   // (the floors' bands)
    }
    const dw = doorway(Fs[0], 0.5, 5.5, 0.5);
    if (dw) { const [d0, d1] = door(Fs[0], dw[0], dw[1], 2.2, H, 0.5, C.base, MAT.CONCRETE); step(Fs[0], d0, d1); }
    // the cab: a slab overhanging, posts, glass all round leaning out, a flat roof with a beacon and aerials
    const A = [0.5, 0.5, top - 0.3, 5.5, 5.5, top - 0.1];   // (on the roof strips)
    RB(3, 3, top + 0.1, 0, 0, 0, 6.6, 0.2, 6.6, C.concD, MAT.CONCRETE, SHAPE.BOX, 0, A);
    for (const [u, v] of [[0.1, 0.1], [5.9, 0.1], [0.1, 5.9], [5.9, 5.9]]) RB(u, v, top + 1.45, 0, 0, 0, 0.14, 2.5, 0.14, C.dark, MAT.METAL, SHAPE.BOX, 0, A);
    for (const [u, v, yaw] of [[3, -0.05, 0], [3, 6.05, Math.PI], [-0.05, 3, Math.PI / 2], [6.05, 3, -Math.PI / 2]]) {
      const lit = night;
      RB(u, v, top + 1.25, yaw, 0, 0, 5.7, 1.9, 0.05, lit ? [0.5, 0.42, 0.28] : C.glass, lit ? MAT.EMISSIVE : MAT.GLASS, SHAPE.BOX, 0, A);
      RB(u, v, top + 0.3, yaw, 0, 0, 6, 0.4, 0.1, C.base, MAT.CONCRETE, SHAPE.BOX, 0, A);
      if (lod < 2) for (const f of [-1.45, 1.45]) { const du = Math.cos(yaw) * f, dv = -Math.sin(yaw) * f; RB(u + du, v + dv, top + 1.25, yaw, 0, 0, 0.06, 1.9, 0.08, C.dark, MAT.METAL, SHAPE.BOX, 0, A); }
    }
    RB(3, 3, top + 2.8, 0, 0, 0, 6.8, 0.2, 6.8, C.dark, MAT.PAINT, SHAPE.BOX, 0.4, A);
    RB(3, 3, top + 3.15, 0, 0, 0, 0.35, 0.5, 0.35, night ? C.redLamp : C.red, night ? MAT.EMISSIVE : MAT.GLASS, SHAPE.CYL, 0, A);
    RB(1, 5, top + 4.4, 0, 0, 0, 0.05, 3, 0.05, C.dark, MAT.METAL, SHAPE.CYL, 0, A); RB(5, 5, top + 3.6, 0, 0, 0, 0.05, 1.4, 0.05, C.dark, MAT.METAL, SHAPE.CYL, 0, A);
    if (lod < 2) {   // (the balcony's rail round the cab's slab, a windsock on a pole beside the tower)
      for (const [u, v, yaw] of [[3, -0.25, 0], [3, 6.25, 0], [-0.25, 3, Math.PI / 2], [6.25, 3, Math.PI / 2]]) { RB(u, v, top + 1.2, yaw, 0, 0, 6.5, 0.05, 0.05, C.frame, MAT.PAINT, SHAPE.BOX, 0.3, A); RB(u, v, top + 0.7, yaw, 0, 0, 6.5, 0.04, 0.04, C.frame, MAT.PAINT, SHAPE.BOX, 0.3, A); }
      const wu = 8.5, wv = -2.5, g = gy(wu, wv);
      if (g > -4) { RB(wu, wv, g + 3, 0, 0, 0, 0.1, 6, 0.1, C.frame, MAT.PAINT, SHAPE.CYL); RB(wu + 0.7, wv, g + 5.8, Math.PI / 2 + 0.4, 0.15, 0, 0.45, 0.45, 1.4, [0.9, 0.42, 0.1], MAT.CLOTH, SHAPE.CYL); }
    }
  } else if (k === 'barracks') {   // ---- a long hut: windows down both sides, a door with its step and lamp, a pitched tin roof
    const top = 3.55, Fs = [face('v', 0, -1), face('v', 8, 1), face('u', 0, -1), face('u', 16, 1)];
    const dw = doorway(Fs[0], 0, 16, 0.5);
    for (let c = 0; c < 5; c++) {
      const s0 = 0.9 + c * 3.1, s1 = s0 + 1.3;
      if (!dw || s1 < dw[0] - 0.3 || s0 > dw[1] + 0.3) win(Fs[0], s0, s1, 1.1, 2.2);
      win(Fs[1], s0, s1, 1.1, 2.2);
    }
    win(Fs[2], 3.3, 4.7, 1.1, 2.2); win(Fs[3], 3.3, 4.7, 1.1, 2.2);
    if (dw) { const [d0, d1] = door(Fs[0], dw[0], dw[1], 2.2, 3.2, 0.5, C.base, MAT.CONCRETE, C.wood); step(Fs[0], d0, d1); plaque(Fs[0], d1 + 0.3, 1.4); }
    pitched(0, 16, 0, 8, top, 1.5, 0.45, C.tin, C.base);
    RB(12, 6, top + 1.1, 0, 0, 0, 0.18, 1.6, 0.18, C.dark, MAT.METAL, SHAPE.CYL, 0, [11.5, 5.5, top - 0.3, 12.5, 6.5, top - 0.1]);   // (the stove's pipe)
    RB(12, 6, top + 1.95, 0, UP, 0, 0.4, 0.4, 0.2, C.dark, MAT.METAL, SHAPE.DOME, 0, [11.5, 5.5, top - 0.3, 12.5, 6.5, top - 0.1]);
    if (lod < 2) {   // (sandbags along the front between the windows, a bench and a fire point by the door)
      for (let c = 0; c < 2; c++) { bags(0.4, -0.35, 4.5, -0.35, gy(2, -0.4) + c * 0.25); bags(11.5, -0.35, 15.6, -0.35, gy(13, -0.4) + c * 0.25); }
      if (dw) { const u = dw[1] + 1.8, g = gy(u, -0.6); BX(u - 0.8, -0.75, g + 0.42, u + 0.8, -0.4, g + 0.48, C.wood, MAT.WOOD); for (const du of [-0.65, 0.65]) BX(u + du - 0.04, -0.7, g, u + du + 0.04, -0.45, g + 0.42, C.wood, MAT.WOOD);
        const fu = dw[0] - 1.2; BX(fu - 0.4, -0.08, 0.9, fu + 0.4, 0, 1.7, C.red, MAT.PAINT, SHAPE.BOX, 0.4); RB(fu, -0.2, 1.1, 0, 0, 0, 0.18, 0.5, 0.18, C.red, MAT.PAINT, SHAPE.CYL, 0.3); }
    }
  } else if (k === 'radar') {   // ---- the mast's lattice, a ladder, a platform at its top (the head turns: writeRadarHead), lamps, guys
    const c = 2.5;
    for (let s = 0; s < 6; s++) {
      const h = 0.8 - s * 0.05 + 0.03, ya = s * 3, A = [c - 0.2, c - 0.2, ya + 1.3, c + 0.2, c + 0.2, ya + 1.7], d = Math.atan2(3, 2 * h), len = Math.hypot(3, 2 * h);
      if (lod > 1) continue;
      for (const sg of [-1, 1]) {
        RB(c, c + sg * h, ya + 1.5, 0, 0, d, len, 0.07, 0.07, C.steel, MAT.METAL, SHAPE.BOX, 0, A); RB(c, c + sg * h, ya + 1.5, 0, 0, -d, len, 0.07, 0.07, C.steel, MAT.METAL, SHAPE.BOX, 0, A);
        RB(c + sg * h, c, ya + 1.5, 0, -d, 0, 0.07, 0.07, len, C.steel, MAT.METAL, SHAPE.BOX, 0, A); RB(c + sg * h, c, ya + 1.5, 0, d, 0, 0.07, 0.07, len, C.steel, MAT.METAL, SHAPE.BOX, 0, A);
        RB(c, c + sg * h, ya + 2.95, 0, 0, 0, 2 * h, 0.08, 0.08, C.steel, MAT.METAL, SHAPE.BOX, 0, A); RB(c + sg * h, c, ya + 2.95, 0, 0, 0, 0.08, 0.08, 2 * h, C.steel, MAT.METAL, SHAPE.BOX, 0, A);
      }
      const lu = c - h - 0.25;   // (the ladder up its front)
      for (const dv of [-0.2, 0.2]) RB(lu, c + dv, ya + 1.5, 0, 0, 0, 0.04, 3, 0.04, C.dark, MAT.METAL, SHAPE.BOX, 0, A);
      for (let y = 0.2; y < 3; y += 0.4) RB(lu, c, ya + y, 0, 0, 0, 0.03, 0.03, 0.4, C.dark, MAT.METAL, SHAPE.BOX, 0, A);
    }
    const A5 = [c - 0.2, c - 0.2, 16.3, c + 0.2, c + 0.2, 16.7];
    RB(c, c, 18.05, 0, 0, 0, 2.8, 0.1, 2.8, C.grate, MAT.METAL, SHAPE.BOX, 0, A5);
    if (lod < 2) for (const [u, v, yaw] of [[c, c - 1.4, 0], [c, c + 1.4, 0], [c - 1.4, c, Math.PI / 2], [c + 1.4, c, Math.PI / 2]]) { RB(u, v, 19.1, yaw, 0, 0, 2.8, 0.05, 0.05, C.mastW, MAT.PAINT, SHAPE.BOX, 0.3, A5); RB(u, v, 18.6, yaw, 0, 0, 2.8, 0.04, 0.04, C.mastW, MAT.PAINT, SHAPE.BOX, 0.3, A5); }
    for (const [u, v] of [[c - 1.35, c - 1.35], [c + 1.35, c + 1.35]]) RB(u, v, 18.3, 0, 0, 0, 0.2, 0.3, 0.2, night ? C.redLamp : C.red, night ? MAT.EMISSIVE : MAT.GLASS, SHAPE.CYL, 0, A5);
    RB(c, c, 18.5, 0, 0, 0, 0.5, 0.8, 0.5, C.steel, MAT.METAL, SHAPE.CYL, 0, A5);   // (the head's pedestal)
    // guy wires from the fourth section to anchors on the ground, and an equipment cabin at the foot with its cable
    const p = [0, 0, 0], q = [0, 0, 0];
    if (!dead(c - 0.5, c - 0.5, 11, c + 0.5, c + 0.5, 12.5)) for (const [du, dv] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
      const au = c + du * 7, av = c + dv * 7, g = gy(au, av);
      mat4.transformPoint(R, c + du * 0.55 - hw, 12, c + dv * 0.55 - hd, p); mat4.transformPoint(R, au - hw, g, av - hd, q);
      w.rod((p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2, q[0] - p[0], q[1] - p[1], q[2] - p[2], 0.025, C.dark, MAT.METAL);
      if (lod < 2) BX(au - 0.25, av - 0.25, g - 0.1, au + 0.25, av + 0.25, g + 0.15, C.concD, MAT.CONCRETE);
    }
    if (lod < 2) {
      const cu = 6.4, cv = 0.4, g = gy(cu + 0.8, cv + 0.6);
      BX(cu, cv - 0.2, g, cu + 1.6, cv + 1.4, g + 1.9, C.olive, MAT.PAINT, SHAPE.BOX, 0.5); BX(cu - 0.1, cv - 0.3, g + 1.9, cu + 1.7, cv + 1.5, g + 2.0, C.dark, MAT.PAINT, SHAPE.BOX, 0.5);
      BX(cu - 0.02, cv + 0.2, g, cu, cv + 1.0, g + 1.8, C.dark, MAT.PAINT, SHAPE.BOX, 0.5); BX(cu + 1.6, cv + 0.3, g + 1.0, cu + 1.9, cv + 1.0, g + 1.6, C.steel, MAT.METAL);
      BX(c + 0.8, c - 0.05, g + 0.02, cu, c + 0.05, g + 0.06, C.black, MAT.RUBBER);
    }
  }
}

// the radar's head, turning: a curved reflector on its yoke and a feed arm, on the mast's top (while that stands)
export function writeRadarHead(w, t, map, time) {
  const top = t.boxes[5];
  if (top == null || !map.alive[top]) return;
  const y0 = floorOf(t, map), hw = t.w / 2, hd = t.d / 2;
  mat4.compose(R, t.x, y0, t.z, -t.o * Math.PI / 2, 0, 0, 1, 1, 1);
  mat4.compose(L, 2.5 - hw, 19.2, 2.5 - hd, time * 1.4, 0, 0, 1, 1, 1); mat4.multiply(T, R, L);
  w.box(T, 0, 0, 0, 0.6, 0.6, 0.6, C.steel, MAT.METAL);
  for (let s = -2; s <= 2; s++) w.box(T, s * 0.75, 0.55 + Math.abs(s) * 0.02, -0.25 + s * s * 0.05, 0.76, 1.1, 0.1, C.mastW, MAT.PAINT, SHAPE.BOX, 0, 0, 0.3);
  w.box(T, 0, 0.5, 0.6, 0.08, 0.08, 1.4, C.dark, MAT.METAL); w.box(T, 0, 0.5, 1.3, 0.25, 0.25, 0.2, C.dark, MAT.METAL);
}
