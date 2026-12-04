// A take in 3D: every joint of every frame on a 30 Hz timeline, triangulated from the cameras of a calibration,
// lightly smoothed. And the same for live frames on the desk page.
import { resample, triangulate, viewsOf, camsOf } from './calib.js';
import { sub, norm } from './linalg.js';
import { boneLengths, fitFrame, settleSides, kneeSides } from './fitskel.js';

// the calibration's cameras fitted to the pictures this take has: a camera filmed at another size of the same shape
// is scaled; one turned the other way (or missing) is left out
export function camsFor(calib, sizes) {
  const out = [], skipped = [];
  for (const c of camsOf(calib)) {
    const s = sizes[c.id];
    if (!s) continue;
    const k = s.w / c.w;
    if (Math.abs(s.h / c.h - k) > 0.01) { skipped.push(`${c.name}: its picture is ${s.w}×${s.h}, ${c.w}×${c.h} when calibrated (turned?)`); continue; }
    out.push({ ...c, w: s.w, h: s.h, f: c.f * k, cx: c.cx * k, cy: c.cy * k });
  }
  return { cams: out, skipped };
}

// forward then backward through a one-pole low-pass whose cut-off follows the joint's speed (One-Euro's rule: `min` Hz
// still, `beta` Hz more for each m/s), over each unbroken run, so a joint at rest is held steady and a fast one isn't
// blurred (no lag either way). Against a synthetic take's truth, on 1.5-6 px of keypoint noise: joints 5-12% nearer than
// a fixed 8 Hz cut-off (the hips' 21%); 2.5 Hz and 3 the best of those tried
export function smoothAdaptive(frames, j, rate, { min = 2.5, beta = 3 } = {}) {
  for (let i = 0; i < frames.length;) {
    if (!frames[i].joints[j]) { i++; continue; }
    let e = i; while (e + 1 < frames.length && frames[e + 1].joints[j]) e++;
    if (e - i >= 2) {
      const P = []; for (let k = i; k <= e; k++) P.push([...frames[k].joints[j]]);
      // the speed, from the unsmoothed run, itself smoothed a little
      const v = P.map((_, k) => { const a = P[Math.max(0, k - 2)], b = P[Math.min(P.length - 1, k + 2)]; return (norm(sub(b, a)) * rate) / Math.max(1, Math.min(P.length - 1, k + 2) - Math.max(0, k - 2)); });
      const al = v.map((x) => 1 - Math.exp((-2 * Math.PI * (min + beta * x)) / rate));
      for (const dir of [1, -1]) {
        let prev = null;
        for (let k = dir > 0 ? 0 : P.length - 1; k >= 0 && k < P.length; k += dir) {
          if (prev) for (let c = 0; c < 3; c++) P[k][c] = prev[c] + al[k] * (P[k][c] - prev[c]);
          prev = P[k];
        }
      }
      for (let k = i; k <= e; k++) frames[k].joints[j] = P[k - i];
    }
    i = e + 1;
  }
}

// forward then backward through a one-pole low-pass, over each unbroken run (no lag either way)
function smoothRuns(frames, j, hz, rate) {
  if (!(hz > 0)) return;
  const a = 1 - Math.exp((-2 * Math.PI * hz) / rate);
  for (const dir of [1, -1]) {
    let prev = null;
    for (let i = dir > 0 ? 0 : frames.length - 1; i >= 0 && i < frames.length; i += dir) {
      const p = frames[i].joints[j];
      if (!p) { prev = null; continue; }
      if (prev) for (let k = 0; k < 3; k++) p[k] = prev[k] + a * (p[k] - prev[k]);
      prev = p;
    }
  }
}

const WEAK = null;
// the joint each landmark hangs off (the limbs out from the trunk, the hands' and feet's points off the wrist and ankle,
// the face's off the nose; the trunk's four off nothing)
export const PARENT = { 0: -1, 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0, 7: 0, 8: 0, 9: 0, 10: 0, 11: -1, 12: -1, 13: 11, 14: 12, 15: 13, 16: 14, 17: 15, 18: 16, 19: 15, 20: 16, 21: 15, 22: 16,
  23: -1, 24: -1, 25: 23, 26: 24, 27: 25, 28: 26, 29: 27, 30: 28, 31: 27, 32: 28 };
const GAP = 0.4;   // seconds of a joint missing that are filled in (fillGaps)
// a gap of up to `most` frames in a joint, between frames that have it, filled: its offset from the joint it hangs off
// eased across (that joint filled first, so a whole arm comes through together), held at its bone's length; the trunk's
// and the nose straight across. A joint coming back after a gap had turned its bone 30-50 degrees in a frame. Marks
// each frame's filled joints (frames[].filled); returns how many places it filled
export function fillGaps(frames, most, bones) {
  let n = 0;
  const order = [11, 12, 23, 24, 0, 13, 14, 25, 26, 15, 16, 27, 28, ...Array.from({ length: 33 }, (_, j) => j).filter((j) => ![0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28].includes(j))];
  for (const j of order) {
    const p = PARENT[j];
    for (let i = 1; i < frames.length; i++) {
      if (frames[i].joints[j] || !frames[i - 1].joints[j]) continue;
      let e = i; while (e < frames.length && !frames[e].joints[j]) e++;
      if (e >= frames.length || e - i > most) { i = e; continue; }
      const a = i - 1, A = frames[a].joints, B = frames[e].joints;
      const rel = p >= 0 && A[p] && B[p];
      if (p >= 0 && (!rel || frames.slice(i, e).some((f) => !f.joints[p]))) { i = e; continue; }   // (nothing to hang it off through the gap)
      const oa = rel ? sub(A[j], A[p]) : A[j], ob = rel ? sub(B[j], B[p]) : B[j];
      const len = rel ? (bones?.[p < j ? `${p}-${j}` : `${j}-${p}`] ?? (norm(oa) + norm(ob)) / 2) : 0;
      for (let k = i; k < e; k++) {
        const w = (k - a) / (e - a), o = [0, 1, 2].map((c) => oa[c] + (ob[c] - oa[c]) * w);
        let X = o;
        if (rel) { const l = norm(o) || 1, q = frames[k].joints[p]; X = [q[0] + (o[0] * len) / l, q[1] + (o[1] * len) / l, q[2] + (o[2] * len) / l]; }
        frames[k].joints[j] = X;
        (frames[k].filled ||= []).push(j); n++;
      }
      i = e;
    }
  }
  return n;
}
// the hands' and feet's points (knuckles, thumbs, heels, toes) smoothed again as offsets from the wrist or ankle they
// hang off, with a lower cut-off: a few centimetres from it, a centimetre of noise turned the hand 30 degrees a frame
const TIPS = { min: 1.5, beta: 1 };
function smoothTips(frames, rate, opt) {
  for (const j of [17, 18, 19, 20, 21, 22, 29, 30, 31, 32]) {
    const p = PARENT[j], rel = frames.map((f) => ({ joints: { [j]: f.joints[j] && f.joints[p] ? sub(f.joints[j], f.joints[p]) : null } }));
    smoothAdaptive(rel, j, rate, opt);
    rel.forEach((r, i) => {   // (each at its own length: smoothing a turning offset shortens it)
      const o = r.joints[j]; if (!o) return;
      const q = frames[i].joints[p], k = norm(sub(frames[i].joints[j], q)) / (norm(o) || 1);
      frames[i].joints[j] = [q[0] + o[0] * k, q[1] + o[1] * k, q[2] + o[2] * k];
    });
  }
}
// skeleton: each frame fitted as a skeleton with the take's bone lengths (fitskel.js) after the first, joint by joint
// pass, so a joint one camera sees has a place too
export function solveTake(take, calib, { rate = 30, smooth = 'adaptive', maxErr = 25, skeleton = true, weak = WEAK, gap = GAP, tips = TIPS } = {}) {
  const sizes = Object.fromEntries(Object.entries(take.cams).map(([id, c]) => [id, { w: c.w, h: c.h }]));
  const { cams, skipped } = camsFor(calib, sizes);
  // (each camera's measured lag taken out, each joint weighed as the calibration found it: calib.cams[id].dt, calib.jointW)
  const data = resample(take, { ids: cams.map((c) => c.id), rate, shift: Object.fromEntries(cams.map((c) => [c.id, c.dt || 0])), jointW: calib.jointW || null });
  const cs = data.cams.map((c) => cams.find((x) => x.id === c.id));
  const seen = (i, j) => {
    const v = viewsOf(data, cs, i, j, 0.5);
    if (!weak || v.length >= 2) return v;
    for (const o of viewsOf(data, cs, i, j, weak.vis)) if (!v.some((x) => x.c === o.c)) v.push({ ...o, w: o.w * weak.k });
    return v;
  };
  const frames = data.times.map((t, i) => {
    const joints = new Array(33).fill(null), err = new Array(33).fill(null);
    for (let j = 0; j < 33; j++) {
      const r = triangulate(seen(i, j));
      if (r && r.err <= maxErr) { joints[j] = r.X; err[j] = Math.round(r.err * 10) / 10; }
    }
    return { d: Math.round(t * 100) / 100, joints, err };
  });
  let bones = null, singles = 0;
  if (skeleton) {
    bones = boneLengths(frames);
    const sides = kneeSides(frames);
    let prev = null;
    const alts = [];
    for (const [i, f] of frames.entries()) {
      const views = Array.from({ length: 33 }, (_, j) => seen(i, j));
      const r = fitFrame(views, f.joints, bones, { prev, sides });
      f.joints = r.joints.map((p, j) => (p && r.err[j] <= maxErr ? p : null));
      f.err = r.err.map((e, j) => (f.joints[j] ? Math.round(e * 10) / 10 : null));
      if (r.single.length) { f.single = r.single.filter((j) => f.joints[j]); singles += f.single.length; }
      alts[i] = r.alts;
      prev = f.joints;
    }
    settleSides(frames, alts, sides);
  }
  const filled = gap ? fillGaps(frames, Math.round(gap * rate), bones) : 0;
  // smooth: 'adaptive' (by each joint's speed), a fixed cut-off in Hz, or 0 for none
  for (let j = 0; j < 33; j++) { if (smooth === 'adaptive') smoothAdaptive(frames, j, rate); else smoothRuns(frames, j, smooth, rate); }
  if (tips && smooth) smoothTips(frames, rate, tips);
  for (const f of frames) f.joints = f.joints.map((p) => p && p.map((x) => Math.round(x * 1e4) / 1e4));
  return { version: 1, kind: 'gridline-mocap-3d', rate, smooth, units: 'metres, y up, the floor at 0', cams: cs.map((c) => c.id), skipped, landmarks: take.landmarks, bones, singles, filled, frames };
}

// live: one joint set from each camera's keypoints at one moment. ks: [{ cam, k (as the wire has it), w, h }]
export function liveJoints(ks, maxErr = 30, jointW = null) {
  const joints = new Array(33).fill(null);
  for (let j = 0; j < 33; j++) {
    const v = [];
    for (const { cam, k, w, h } of ks) if (k[j * 3 + 2] >= 50) v.push({ c: cam, u: (k[j * 3] / 1e4) * w, v: (k[j * 3 + 1] / 1e4) * h, w: (k[j * 3 + 2] / 100) * (jointW ? jointW[j] : 1) });
    const r = triangulate(v);
    if (r && r.err <= maxErr) joints[j] = r.X;
  }
  return joints;
}
