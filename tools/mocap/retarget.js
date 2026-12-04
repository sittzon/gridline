// A 3D take (triangulate.js's frames: MediaPipe's 33 landmarks in metres, y up, the floor at 0) put on the game's
// soldier skeleton, as a clip in the build's own format: per frame, per bone, the offset from its rest pose (location,
// then a quaternion w x y z), which characters.js plays (world = parent's world x rest local x the offset).
//
// Each bone's world orientation is worked out from the landmarks, as a turn of its rest orientation:
//  - the trunk: the hips' line and the hips-to-shoulders line give the pelvis, the shoulders' line and the same up the
//    top of the spine; the spine's three bones share the turn between them, the clavicles go with the chest;
//  - the head: the ears' line and the nose's way forward, relative to the chest and to the performer's own neutral
//    (the take's average), so a head held as the performer holds it is the rig's rest head; the neck takes half;
//  - each upper arm and thigh: aimed along shoulder-to-elbow / hip-to-knee with the elbow or knee pointing the way the
//    performer's does (a straight knee: the way the foot points; a straight elbow: as it last was); the forearm, shin
//    and foot then swing (the least turn) from where their parent carried them onto their own line, so they hinge
//    without twisting; the hand is aimed at the knuckles and turned to the palm's breadth (index to little finger).
// The pelvis follows the hips' middle, scaled by the rig's legs over the performer's, the take turned so the performer
// starts at the origin facing the rig's forward (-z). Fingers and face keep their rest pose.
import { mul3, tr3, mv3, cross, dot, sub, add, scale, norm, unit, median, det3 } from './linalg.js';

// ----- column-major 4x4 (the rig's matrices) -----
const mul4 = (a, b) => {
  const o = new Float64Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
  return o;
};
const posOf = (m) => [m[12], m[13], m[14]];
// the rotation of a 4x4 (its scale taken off) as a row-major 3x3, and the scale
const rotOf = (m) => {
  const s = [0, 1, 2].map((c) => Math.hypot(m[c * 4], m[c * 4 + 1], m[c * 4 + 2]) || 1);
  return { R: [m[0] / s[0], m[4] / s[1], m[8] / s[2], m[1] / s[0], m[5] / s[1], m[9] / s[2], m[2] / s[0], m[6] / s[1], m[10] / s[2]], s: s[0] };
};
// a 4x4 from a row-major rotation, a uniform scale and a translation
const make4 = (R, s, t) => Float64Array.from([R[0] * s, R[3] * s, R[6] * s, 0, R[1] * s, R[4] * s, R[7] * s, 0, R[2] * s, R[5] * s, R[8] * s, 0, t[0], t[1], t[2], 1]);

export function quatOf(R) {   // [w, x, y, z] of a row-major rotation
  const [m00, m01, m02, m10, m11, m12, m20, m21, m22] = R, tr = m00 + m11 + m22;
  let w, x, y, z;
  if (tr > 0) { const s = Math.sqrt(tr + 1) * 2; w = s / 4; x = (m21 - m12) / s; y = (m02 - m20) / s; z = (m10 - m01) / s; }
  else if (m00 > m11 && m00 > m22) { const s = Math.sqrt(1 + m00 - m11 - m22) * 2; w = (m21 - m12) / s; x = s / 4; y = (m01 + m10) / s; z = (m02 + m20) / s; }
  else if (m11 > m22) { const s = Math.sqrt(1 + m11 - m00 - m22) * 2; w = (m02 - m20) / s; x = (m01 + m10) / s; y = s / 4; z = (m12 + m21) / s; }
  else { const s = Math.sqrt(1 + m22 - m00 - m11) * 2; w = (m10 - m01) / s; x = (m02 + m20) / s; y = (m12 + m21) / s; z = s / 4; }
  const n = Math.hypot(w, x, y, z);
  return [w / n, x / n, y / n, z / n];
}
export function rotOfQuat([w, x, y, z]) {
  return [1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y),
    2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x),
    2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)];
}
function slerp(a, b, t) {
  let [aw, ax, ay, az] = a, [bw, bx, by, bz] = b, d = aw * bw + ax * bx + ay * by + az * bz;
  if (d < 0) { bw = -bw; bx = -bx; by = -by; bz = -bz; d = -d; }
  if (d > 0.9995) { const q = [aw + (bw - aw) * t, ax + (bx - ax) * t, ay + (by - ay) * t, az + (bz - az) * t], n = Math.hypot(...q); return q.map((v) => v / n); }
  const th = Math.acos(d), sa = Math.sin((1 - t) * th) / Math.sin(th), sb = Math.sin(t * th) / Math.sin(th);
  return [aw * sa + bw * sb, ax * sa + bx * sb, ay * sa + by * sb, az * sa + bz * sb];
}
const slerpR = (A, B, t) => rotOfQuat(slerp(quatOf(A), quatOf(B), t));
// the orthonormal frame with its first axis along a and its second toward b (columns), row-major
function frame(a, b) {
  const e1 = unit(a), b2 = sub(b, scale(e1, dot(b, e1)));
  if (norm(e1) < 0.5 || norm(b2) < 1e-6 * (norm(b) + 1e-12) || norm(b2) < 1e-9) return [NaN, 0, 0, 0, NaN, 0, 0, 0, NaN];   // (lines nearly parallel: no frame)
  const e2 = unit(b2), e3 = cross(e1, e2);
  return [e1[0], e2[0], e3[0], e1[1], e2[1], e3[1], e1[2], e2[2], e3[2]];
}
// the turn taking the rest frame (a, b) to the target's (a2, b2)
const turnFrames = (a, b, a2, b2) => mul3(frame(a2, b2), tr3(frame(a, b)));
// the least turn taking direction a onto b
function swing(a, b) {
  const u = unit(a), v = unit(b), c = dot(u, v), ax = cross(u, v), s = norm(ax);
  if (s < 1e-9) return c > 0 ? [1, 0, 0, 0, 1, 0, 0, 0, 1] : rotOfQuat([0, ...unit(Math.abs(u[0]) < 0.9 ? cross(u, [1, 0, 0]) : cross(u, [0, 1, 0]))]);
  const k = scale(ax, 1 / s), th = Math.atan2(s, c), h = Math.sin(th / 2);
  return rotOfQuat([Math.cos(th / 2), k[0] * h, k[1] * h, k[2] * h]);
}
const perp = (v, axis) => { const a = unit(axis); return sub(v, scale(a, dot(v, a))); };
const mid = (a, b) => scale(add(a, b), 0.5);

// the rest pose's world matrices of a class's bones (characters.json classes[c].bones: parent, local column-major)
export function restOf(def) {
  const W = [];
  def.bones.forEach((b, i) => { const L = Float64Array.from(b.local); W[i] = b.parent < 0 ? L : mul4(W[b.parent], L); });
  return W;
}

// the take's landmarks in the character's space, the take turned and moved so the performer starts at the origin
// facing -z. The trunk's four (shoulders, hips) are filled from the nearest frame that has them, since everything hangs
// off them; any other landmark missing from a frame stays missing, and the bones it moves hold their last pose relative
// to their parents (filling it with where it last was in space dragged a thigh after the hips as they moved on)
export function characterSpace(solved) {
  const F = trunkFilled(solved), { c, s, o } = turnOf(F);
  return F.map((f) => f.map((p) => (p ? [c * (p[0] - o[0]) + s * (p[2] - o[2]), p[1], -s * (p[0] - o[0]) + c * (p[2] - o[2])] : null)));
}
function trunkFilled(solved) {
  const F = solved.frames.map((f) => f.joints.map((p) => (p ? [...p] : null)));
  for (const j of [11, 12, 23, 24]) {
    let last = null;
    for (const f of F) { if (f[j]) last = f[j]; else if (last) f[j] = [...last]; }
    last = null;
    for (let i = F.length - 1; i >= 0; i--) { if (F[i][j]) last = F[i][j]; else if (last) F[i][j] = [...last]; }
  }
  return F;
}
// the turn and shift characterSpace puts the take through: x' = c dx + s dz, z' = -s dx + c dz about o (y kept)
function turnOf(F) {
  const ok = F.filter((f) => f[23] && f[24] && f[11] && f[12]);
  if (!ok.length) throw new Error('The take never has the hips and shoulders in 3D.');
  // facing at the start (the first second): left-right from the hips, forward = left x up
  let lr = [0, 0, 0];
  for (const f of ok.slice(0, 30)) lr = add(lr, sub(f[23], f[24]));
  const fw = unit([-lr[2], 0, lr[0]]);   // (left x up, flat)
  const th = Math.PI - Math.atan2(fw[0], fw[2]);
  return { c: Math.cos(th), s: Math.sin(th), o: mid(ok[0][23], ok[0][24]) };
}
// where a retargeted clip's character space lies in the take's world, frame by frame (column-major 4x4s): the turn
// back, and the pelvis's path put back over the performer's (the clip scales it by the rig's legs, and in place takes
// the smoothed path away), so the soldier stands over the performer: for drawing the clip on the take
export function worldOfClip(solved, clip, { inPlace = false } = {}) {
  const { c, s, o } = turnOf(trunkFilled(solved));
  const path = smoothPath(characterSpace(solved), solved.rate || 30), k = clip.legScale || 1;
  return path.map(([px, pz]) => {
    const sx = inPlace ? px : px * (1 - k), sz = inPlace ? pz : pz * (1 - k);
    return Float64Array.from([c, 0, s, 0, 0, 1, 0, 0, -s, 0, c, 0, o[0] + c * sx - s * sz, 0, o[2] + s * sx + c * sz, 1]);
  });
}

export function retarget(def, solved, { name = 'mocap', inPlace = false, plant = true } = {}) {
  const bones = def.bones, nb = bones.length, I = Object.fromEntries(bones.map((b, i) => [b.name, i]));
  const W0 = restOf(def), P = (n) => posOf(W0[I[n]]), RR = W0.map((m) => rotOf(m).R);
  const J = characterSpace(solved), nf = J.length, rate = solved.rate || 30;
  const planted = plant ? plantFeet(J, rate) : null;
  // in place: the hips' smoothed path along the ground taken away (a second's average), so they keep their sway about
  // the spot and a planted foot slides back evenly, as an in-place gait's does (the game moves the soldier)
  const path = inPlace ? smoothPath(J, rate) : null;
  // the rig's rest landmarks
  const rHipL = P('thigh_l'), rHipR = P('thigh_r'), rShL = P('upperarm_l'), rShR = P('upperarm_r');
  const rUp = sub(mid(rShL, rShR), mid(rHipL, rHipR)), rPelvisOff = sub(P('pelvis'), mid(rHipL, rHipR));
  const rigLeg = norm(sub(P('calf_l'), P('thigh_l'))) + norm(sub(P('foot_l'), P('calf_l')));
  const legs = J.filter((f) => f[23] && f[25] && f[27]).map((f) => norm(sub(f[25], f[23])) + norm(sub(f[27], f[25])));
  // the rig's legs over the performer's; with the legs never seen, the trunk (hips to shoulders) instead
  const rigTrunk = norm(rUp), perfTrunk = median(J.map((f) => norm(sub(mid(f[11], f[12]), mid(f[23], f[24])))));
  const k = legs.length ? rigLeg / median(legs) : rigTrunk / perfTrunk;
  // the head relative to the chest, and its average over the take (the performer's own neutral)
  const chestOf = (f) => turnFrames(sub(rShL, rShR), rUp, sub(f[11], f[12]), sub(mid(f[11], f[12]), mid(f[23], f[24])));
  const headFrame = (f) => frame(sub(f[7], f[8]), sub(f[0], mid(f[7], f[8])));
  let nq = [0, 0, 0, 0], n0 = null;
  for (const f of J) {
    if (!f[7] || !f[8] || !f[0]) continue;
    const q = quatOf(mul3(tr3(chestOf(f)), headFrame(f)));
    n0 ||= q;
    const sg = Math.sign(dot4(q, n0)) || 1;
    nq = nq.map((v, i) => v + sg * q[i]);
  }
  const neutral = norm(nq) ? rotOfQuat(nq) : null;
  const restFoot = (s) => perp(sub(P('ball_' + s), P('foot_' + s)), sub(P('foot_' + s), P('thigh_' + s)));
  const poles = { l: null, r: null, al: null, ar: null };   // a straight elbow's last pole, kept

  const data = new Float32Array(nf * nb * 7), lastBasis = new Array(nb).fill(null), lastRd = new Array(nb).fill(null), maxStep = (MAX_TURN * 30) / (solved.rate || 30);
  for (let fi = 0; fi < nf; fi++) {
    const f = J[fi], want = {};   // bone -> desired world turn (of its rest orientation)
    const hipC = mid(f[23], f[24]), up = sub(mid(f[11], f[12]), hipC);
    const dH = turnFrames(sub(rHipL, rHipR), rUp, sub(f[23], f[24]), up), dS = chestOf(f);
    want.pelvis = dH;
    if (I.spine_01 !== undefined) { want.spine_01 = slerpR(dH, dS, 1 / 3); want.spine_02 = slerpR(dH, dS, 2 / 3); want.spine_03 = dS; }
    want.clavicle_l = dS; want.clavicle_r = dS;
    if (neutral && f[0] && f[7] && f[8]) {   // (not seen this frame: the head holds its last pose)
      const dHead = mul3(dS, mul3(mul3(tr3(dS), headFrame(f)), tr3(neutral)));
      want.neck_01 = slerpR(dS, dHead, 0.5); want.head = dHead;
    }
    // arms: the upper arm aimed with the elbow's way; forearm and hand swung after
    for (const [s, sh, el, wr, pi, ix] of [['l', 11, 13, 15, 17, 19], ['r', 12, 14, 16, 18, 20]]) {
      if (!f[el] || !f[wr]) continue;   // (not seen this frame: the arm holds its last pose)
      const ua = sub(f[el], f[sh]), wristDir = sub(f[wr], f[sh]);
      const pole = poles['a' + s] = steadyPole(perp(sub(f[el], mid(f[sh], f[wr])), wristDir), bend(ua, sub(f[wr], f[el])), poles['a' + s] || mv3(dS, [0, 0, 1]), ua);
      const rUa = sub(P('lowerarm_' + s), P('upperarm_' + s)), rWr = sub(P('hand_' + s), P('upperarm_' + s));
      let rPole = perp(sub(P('lowerarm_' + s), mid(P('upperarm_' + s), P('hand_' + s))), rWr);
      if (norm(rPole) < 0.01 * norm(rUa)) rPole = [0, 0, 1];
      want['upperarm_' + s] = turnFrames(rUa, rPole, ua, pole);
      want['lowerarm_' + s] = { swing: sub(f[wr], f[el]), from: sub(P('hand_' + s), P('lowerarm_' + s)) };
      if (I['middle_01_' + s] !== undefined && f[pi] && f[ix]) {
        want['hand_' + s] = { aim: sub(mid(f[pi], f[ix]), f[wr]), side: sub(f[ix], f[pi]), rAim: sub(P('middle_01_' + s), P('hand_' + s)), rSide: sub(P('index_01_' + s), P('pinky_01_' + s)) };
      }
    }
    // legs: the thigh aimed with the knee's way (a straight knee: the foot's), shin and foot swung after
    for (const [s, hp, kn, an, he, to] of [['l', 23, 25, 27, 29, 31], ['r', 24, 26, 28, 30, 32]]) {
      if (!f[kn]) continue;   // (not seen this frame: the leg holds its last pose)
      if (!f[an]) { want['thigh_' + s] = { swing: sub(f[kn], f[hp]), from: sub(P('calf_' + s), P('thigh_' + s)) }; continue; }
      const th = sub(f[kn], f[hp]), legDir = sub(f[an], f[hp]);
      const measured = perp(sub(f[kn], mid(f[hp], f[an])), legDir);
      const footFwd = f[to] && f[he] ? perp(sub(f[to], f[he]), legDir) : [0, 0, 0];
      // a straight knee's way is the foot's (when seen), else as it last was
      const fallback = norm(footFwd) > 1e-6 ? footFwd : poles[s] || mv3(dH, [0, 0, -1]);
      const pole = poles[s] = steadyPole(measured, bend(th, sub(f[an], f[kn])), poles[s] ? blendDir(poles[s], fallback, 0.3) : fallback, th);
      want['thigh_' + s] = turnFrames(sub(P('calf_' + s), P('thigh_' + s)), restFoot(s), th, pole);
      want['calf_' + s] = { swing: sub(f[an], f[kn]), from: sub(P('foot_' + s), P('calf_' + s)) };
      if (f[to]) want['foot_' + s] = { swing: sub(f[to], f[an]), from: sub(P('ball_' + s), P('foot_' + s)) };
    }

    // down the skeleton, parents first: each bone's offset from rest that gives it the wanted world turn
    const W = new Array(nb);
    for (let i = 0; i < nb; i++) {
      const b = bones[i], L = Float64Array.from(b.local), Pw = b.parent < 0 ? L : mul4(W[b.parent], L);
      const { R: Rp, s: sc } = rotOf(Pw);
      let Rd = null, loc = [0, 0, 0];
      const w = want[b.name];
      if (w && Array.isArray(w)) Rd = mul3(w, RR[i]);
      else if (w) {
        // carry: where the bone's rest directions point now, its parent having moved and its own offset none
        const carry = mul3(Rp, tr3(RR[i]));
        if (w.swing) Rd = mul3(swing(mv3(carry, w.from), w.swing), Rp);
        else Rd = mul3(turnFrames(mv3(carry, w.rAim), mv3(carry, w.rSide), w.aim, w.side), Rp);
      }
      if (b.name === 'pelvis' && !inPlace) {
        // where the pelvis goes: the hips' middle (scaled to the rig's legs) and the rig's own pelvis offset from it
        const at = add(scale(hipC, k), mv3(dH, rPelvisOff));
        // Pw x T(loc): its translation is Pw applied to loc, so loc = Pw^-1 (at)
        const d = sub(at, posOf(Pw)), RpT = tr3(Rp);
        loc = scale(mv3(RpT, d), 1 / sc);
      } else if (b.name === 'pelvis') {
        const at = [(hipC[0] - path[fi][0]) * k, hipC[1] * k, (hipC[2] - path[fi][1]) * k], d = sub(add(at, mv3(dH, rPelvisOff)), posOf(Pw));
        loc = scale(mv3(tr3(Rp), d), 1 / sc);
      }
      // a frame of keypoints that can't give a bone a proper orientation (two lines it's built from nearly parallel): as
      // it last was
      if (Rd && !(Rd.every(Number.isFinite) && Math.abs(det3(Rd) - 1) < 0.01)) Rd = lastRd[i];
      if (Rd) {
        // a glitch in the keypoints (ears swapped, a hip jumping) can turn a bone a long way for a frame: no bone turns
        // more than MAX_TURN a frame (at 30 fps) - well past a limb's real speed - so a glitch is a small wobble
        if (lastRd[i]) { const qa = quatOf(lastRd[i]), qb = quatOf(Rd), ang = 2 * Math.acos(Math.min(1, Math.abs(dot4(qa, qb)))); if (ang > maxStep) Rd = rotOfQuat(slerp(qa, qb, maxStep / ang)); }
        lastRd[i] = Rd;
      }
      // no target this frame: as it last was, relative to its parent (from the start of the take: its rest pose)
      const basis = Rd ? mul3(tr3(Rp), Rd) : lastBasis[i] || [1, 0, 0, 0, 1, 0, 0, 0, 1];
      if (Rd) lastBasis[i] = basis;
      else if (lastBasis[i]) lastRd[i] = mul3(Rp, basis);
      W[i] = mul4(Pw, make4(basis, 1, loc));
      const q = quatOf(basis), o = (fi * nb + i) * 7;
      data[o] = loc[0]; data[o + 1] = loc[1]; data[o + 2] = loc[2];
      data[o + 3] = q[0]; data[o + 4] = q[1]; data[o + 5] = q[2]; data[o + 6] = q[3];
    }
  }
  return { name, frames: nf, loop: false, speed: 0, fps: solved.rate || 30, data, legScale: k, planted };
}
const dot4 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
export const MAX_TURN = (40 * Math.PI) / 180;   // radians a bone may turn in a frame at 30 fps
// how far a limb bends at its middle joint (radians, 0 straight)
const bend = (a, b) => Math.acos(Math.max(-1, Math.min(1, dot(unit(a), unit(b)))));
const blendDir = (a, b, t) => { const v = add(scale(unit(a), 1 - t), scale(unit(b), t)); return norm(v) > 1e-9 ? v : a; };
// the way an elbow or knee points: what's measured counts as far as the limb is bent (from ~9 degrees, fully from ~35);
// a nearly straight limb's measure is noise, its sign flipping frame to frame, so there the last way (or the fallback)
// holds. Kept square to the limb (dir)
function steadyPole(measured, bendAngle, last, dir) {
  const w = Math.max(0, Math.min(1, (bendAngle - 0.15) / 0.45));
  let p = norm(measured) > 1e-9 ? unit(measured) : null;
  if (!p || w === 0) p = unit(last);
  else if (dot(p, unit(last)) < 0 && w < 0.8) p = unit(last);   // flipped while barely bent: noise
  else p = blendDir(last, p, w);
  const q = perp(p, dir);
  return norm(q) > 1e-9 ? unit(q) : unit(perp(last, dir));
}

// ----- a stretch of a take as a clip for the character build (tools/blender/mocap/<name>.json) -----
// frames from..to (inclusive) of a retargeted clip; a loop has its last `blend` frames eased into the frames just
// before `from`, so its last frame runs on into its first without a jump (the stretch must start at least that far in)
export function cutClip(clip, nb, from, to, { loop = false, blend = 8 } = {}) {
  from = Math.max(0, Math.min(clip.frames - 1, Math.round(from))); to = Math.max(from + 1, Math.min(clip.frames - 1, Math.round(to)));
  const n = to - from + 1, d = clip.data, out = new Float32Array(n * nb * 7);
  out.set(d.subarray(from * nb * 7, (to + 1) * nb * 7));
  const W = loop ? Math.min(blend, from, n - 2) : 0;
  for (let k = 0; k < W; k++) {
    const w = (k + 1) / W, dst = n - W + k, src = from - W + k;
    for (let b = 0; b < nb; b++) {
      const o = (dst * nb + b) * 7, s = (src * nb + b) * 7;
      for (let x = 0; x < 3; x++) out[o + x] += (d[s + x] - out[o + x]) * w;
      const q = slerp([out[o + 3], out[o + 4], out[o + 5], out[o + 6]], [d[s + 3], d[s + 4], d[s + 5], d[s + 6]], w);
      out.set(q, o + 3);
    }
  }
  return { ...clip, frames: n, loop, data: out, from, to, blended: W };
}

// frames left out of a clip (glitches the solve couldn't hold): each run of them bridged from the kept frame before it
// to the one after (positions straight between, turns slerped), so the timing stays; a run at either end holds the
// nearest kept frame. drop: frame numbers. A new clip; the one given is left as it was
export function bridgeFrames(clip, nb, drop) {
  const n = clip.frames, gone = new Uint8Array(n), d = clip.data.slice(), S = nb * 7;
  for (const f of drop || []) if (f >= 0 && f < n) gone[f] = 1;
  if (gone.every(Boolean)) return { ...clip, data: d };
  for (let f = 0; f < n; f++) {
    if (!gone[f]) continue;
    let e = f; while (e + 1 < n && gone[e + 1]) e++;
    const a = f - 1, b = e + 1 < n ? e + 1 : -1;
    for (let g = f; g <= e; g++) {
      const w = a < 0 ? 1 : b < 0 ? 0 : (g - a) / (b - a), A = (a < 0 ? b : a) * S, B = (b < 0 ? a : b) * S;
      for (let i = 0; i < nb; i++) {
        const o = g * S + i * 7, x = A + i * 7, y = B + i * 7;
        for (let k = 0; k < 3; k++) d[o + k] = clip.data[x + k] + (clip.data[y + k] - clip.data[x + k]) * w;
        d.set(slerp([clip.data[x + 3], clip.data[x + 4], clip.data[x + 5], clip.data[x + 6]], [clip.data[y + 3], clip.data[y + 4], clip.data[y + 5], clip.data[y + 6]], w), o + 3);
      }
    }
    f = e;
  }
  return { ...clip, data: d };
}

// how sound each frame of a take is, to pick frames by: the share of the body's landmarks found in 3D, and the
// largest turn any body bone of the retargeted clip makes into the frame (degrees; a glitch shows as a spike)
const BODY_LM = [0, 7, 8, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28];
export function frameQuality(solved, clip, def) {
  const nb = def.bones.length, body = def.bones.map((b, i) => (BODY_BONE(b.name) ? i : -1)).filter((i) => i >= 0), d = clip.data;
  return solved.frames.map((f, fi) => {
    let step = 0;
    if (fi > 0) for (const i of body) {
      const a = (fi * nb + i) * 7 + 3, b = a - nb * 7;
      const c = Math.abs(d[a] * d[b] + d[a + 1] * d[b + 1] + d[a + 2] * d[b + 2] + d[a + 3] * d[b + 3]);
      step = Math.max(step, 2 * Math.acos(Math.min(1, c)));
    }
    return { found: BODY_LM.filter((j) => f.joints[j]).length / BODY_LM.length, step: (step * 180) / Math.PI };
  });
}

// a clip file as the build reads it, checked (the lab's and the desk's servers write them): an error, or null
export function clipError(c) {
  if (!/^[a-z][a-z0-9_]{1,39}$/.test(c?.name || '')) return 'a clip name is lower-case letters, digits and _';
  if (!Array.isArray(c.bones) || !Array.isArray(c.data) || c.data.length < 2 || !c.data.every((f) => Array.isArray(f) && f.length === c.bones.length && f.every((v) => Array.isArray(v) && v.length === 7 && v.every(Number.isFinite)))) return 'not a clip';
  if (c.ground != null && !['plant', 'lift', 'lie', 'dead', 'none'].includes(c.ground)) return 'bad ground mode';
  return null;
}

// the fingers and the face stay at rest in a captured clip: only the body's bones go in the file
export const BODY_BONE = (name) => !/^(index|middle|ring|pinky|thumb)_|^(jaw|lip_up|mouth_|cheek_|eye_|lid_|brow_)/.test(name);

// the file the build reads: { name, loop, speed, ground, fps, source, bones, data: per frame per bone [x y z w qx qy qz] }
export function clipFile(def, clip, { name, speed = 0, ground = null, source = null } = {}) {
  const nb = def.bones.length, keep = def.bones.map((b, i) => [b.name, i]).filter(([n]) => BODY_BONE(n));
  const r = (v) => Math.round(v * 1e5) / 1e5, data = [];
  for (let f = 0; f < clip.frames; f++) data.push(keep.map(([, i]) => Array.from(clip.data.subarray((f * nb + i) * 7, (f * nb + i) * 7 + 7), r)));
  return { name, loop: !!clip.loop, speed: Math.round(speed * 100) / 100, ground, fps: clip.fps, source, bones: keep.map(([n]) => n), data };
}

// how fast the performer travels over frames from..to (metres a second along the ground, scaled to the rig's legs):
// a looped gait's natural speed (the game plays it in place at that speed)
export function travelSpeed(solved, from, to, legScale) {
  const J = characterSpace(solved), a = J[from], b = J[to];
  const hip = (f) => mid(f[23], f[24]), d = sub(hip(b), hip(a));
  return (Math.hypot(d[0], d[2]) * legScale) / ((to - from) / (solved.rate || 30));
}

// the hips' middle along the ground, averaged over a second either way: [x, z] per frame
export function smoothPath(J, rate) {
  const h = J.map((f) => mid(f[23], f[24])), w = Math.max(1, Math.round(rate / 2)), out = [];
  for (let i = 0; i < h.length; i++) {
    let x = 0, z = 0, n = 0;
    for (let j = Math.max(0, i - w); j <= Math.min(h.length - 1, i + w); j++) { x += h[j][0]; z += h[j][2]; n++; }
    out.push([x / n, z / n]);
  }
  return out;
}

// ----- planted feet -----
// A foot on the ground stays where it is: real keypoints wobble a few centimetres, so a standing foot slid and shook.
// Where a foot's lowest point (heel or toe) is within PLANT.height of the floor and the foot moves slower than
// PLANT.speed for PLANT.frames frames or more, it's planted: for that stretch its ankle, heel and toe are moved
// to where they stood (each point its median over the stretch), eased in and out over PLANT.ease frames, and the knee is solved
// again by two-bone IK (the performer's own thigh and shin lengths, bending the way it did) so the leg still reaches it.
// Changes J in place; returns the share of frames each foot was planted.
export const PLANT = { height: 0.06, speed: 0.3, frames: 4, ease: 3 };
export function plantFeet(J, rate, { height = PLANT.height, speed = PLANT.speed, frames = PLANT.frames, ease = PLANT.ease } = {}) {
  const out = {};
  const len = (a, b) => median(J.filter((f) => f[a] && f[b]).map((f) => norm(sub(f[a], f[b]))));
  for (const [s, hp, kn, an, he, to] of [['l', 23, 25, 27, 29, 31], ['r', 24, 26, 28, 30, 32]]) {
    const L1 = len(hp, kn), L2 = len(kn, an);
    if (!(L1 > 0 && L2 > 0)) { out[s] = 0; continue; }
    const foot = J.map((f) => (f[an] && f[he] && f[to] ? scale(add(add(f[an], f[he]), f[to]), 1 / 3) : null));
    const low = J.map((f) => (f[he] && f[to] ? Math.min(f[he][1], f[to][1]) : null));
    const lows = low.filter((v) => v != null).sort((a, b) => a - b);
    if (lows.length < 10) { out[s] = 0; continue; }
    const floor = lows[Math.floor(lows.length * 0.05)];
    // (its speed over six frames: over two, a centimetre and a half of keypoint wobble alone read as ~0.26 m/s)
    const still = J.map((f, i) => {
      const i0 = Math.max(0, i - 3), i1 = Math.min(J.length - 1, i + 3), a = foot[i0], b = foot[i1];
      if (!foot[i] || !a || !b || i1 === i0 || low[i] - floor > height) return false;
      return (Math.hypot(b[0] - a[0], b[2] - a[2]) * rate) / (i1 - i0) < speed;
    });
    // the stretches of planted frames, long enough
    const runs = [];
    for (let i = 0; i < J.length;) {
      if (!still[i]) { i++; continue; }
      let j = i; while (j + 1 < J.length && still[j + 1]) j++;
      if (j - i + 1 >= frames) runs.push([i, j]);
      i = j + 1;
    }
    let count = 0;
    for (const [a, b] of runs) {
      // where each of its points stood over the stretch (each its own median: moved as one, each kept its own wobble)
      const at = {};
      for (const j of [an, he, to]) at[j] = [0, 1, 2].map((c) => median(J.slice(a, b + 1).map((f) => f[j][c])));
      for (let i = Math.max(0, a - ease); i <= Math.min(J.length - 1, b + ease); i++) {
        const f = J[i];
        if (!foot[i] || !f[hp] || !f[kn]) continue;
        const w = i < a ? (i - (a - ease - 1)) / (ease + 1) : i > b ? ((b + ease + 1) - i) / (ease + 1) : 1;
        for (const j of [an, he, to]) f[j] = f[j].map((v, c) => v + (at[j][c] - v) * w);
        // the knee again, so the thigh and shin keep their lengths and reach the ankle where it's been put
        const H = f[hp], A = f[an], d0 = sub(A, H), d = Math.min(norm(d0), (L1 + L2) * 0.999), u = unit(d0);
        let pole = sub(f[kn], add(H, scale(u, dot(sub(f[kn], H), u))));
        if (norm(pole) < 1e-6) pole = perp([0, 0, -1], u);
        const along = (L1 * L1 - L2 * L2 + d * d) / (2 * d), r = Math.sqrt(Math.max(0, L1 * L1 - along * along));
        f[kn] = add(add(H, scale(u, along)), scale(unit(pole), r));
        if (w === 1) count++;
      }
    }
    out[s] = count / J.length;
  }
  return out;
}
