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

// skeleton: each frame fitted as a skeleton with the take's bone lengths (fitskel.js) after the first, joint by joint
// pass, so a joint one camera sees has a place too
export function solveTake(take, calib, { rate = 30, smooth = 'adaptive', maxErr = 25, skeleton = true } = {}) {
  const sizes = Object.fromEntries(Object.entries(take.cams).map(([id, c]) => [id, { w: c.w, h: c.h }]));
  const { cams, skipped } = camsFor(calib, sizes);
  // (each camera's measured lag taken out, each joint weighed as the calibration found it: calib.cams[id].dt, calib.jointW)
  const data = resample(take, { ids: cams.map((c) => c.id), rate, shift: Object.fromEntries(cams.map((c) => [c.id, c.dt || 0])), jointW: calib.jointW || null });
  const cs = data.cams.map((c) => cams.find((x) => x.id === c.id));
  const frames = data.times.map((t, i) => {
    const joints = new Array(33).fill(null), err = new Array(33).fill(null);
    for (let j = 0; j < 33; j++) {
      const r = triangulate(viewsOf(data, cs, i, j, 0.5));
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
      const views = Array.from({ length: 33 }, (_, j) => viewsOf(data, cs, i, j, 0.5));
      const r = fitFrame(views, f.joints, bones, { prev, sides });
      f.joints = r.joints.map((p, j) => (p && r.err[j] <= maxErr ? p : null));
      f.err = r.err.map((e, j) => (f.joints[j] ? Math.round(e * 10) / 10 : null));
      if (r.single.length) { f.single = r.single.filter((j) => f.joints[j]); singles += f.single.length; }
      alts[i] = r.alts;
      prev = f.joints;
    }
    settleSides(frames, alts, sides);
  }
  // smooth: 'adaptive' (by each joint's speed), a fixed cut-off in Hz, or 0 for none
  for (let j = 0; j < 33; j++) { if (smooth === 'adaptive') smoothAdaptive(frames, j, rate); else smoothRuns(frames, j, smooth, rate); }
  for (const f of frames) f.joints = f.joints.map((p) => p && p.map((x) => Math.round(x * 1e4) / 1e4));
  return { version: 1, kind: 'gridline-mocap-3d', rate, smooth, units: 'metres, y up, the floor at 0', cams: cs.map((c) => c.id), skipped, landmarks: take.landmarks, bones, singles, frames };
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
