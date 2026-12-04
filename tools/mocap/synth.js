// Synthetic takes: a figure walking round in a circle (arms swinging, now and then one raised, a crouch) filmed by
// virtual cameras with known positions, lenses, frame timing and clocks, written as the desk page records a take -
// so the calibration and triangulation can be checked against the truth, and tried without phones.
import { rng, cross, unit, sub, mv3, scale, add } from './linalg.js';

const TAU = Math.PI * 2;

// the 33 landmarks (world metres, y up) at time s seconds
export function bodyAt(s, { height = 1.75, radius = 1.0, speed = 0.7 } = {}) {
  const k = height / 1.75, a = (speed / radius) * s;
  const c = [Math.sin(a) * radius, 0, Math.cos(a) * radius];
  const fwd = [Math.cos(a), 0, -Math.sin(a)], right = [-fwd[2], 0, fwd[0]];   // walking round, facing along it
  const psi = (TAU * s) / 1.1;
  const crouch = Math.max(0, Math.sin((TAU * s) / 9)) ** 4 * 0.25;   // a crouch every 9 s
  const bob = 0.02 * Math.cos(2 * psi) - crouch;
  // local x is the figure's own left (MediaPipe's _l landmarks are the person's left): the world's -right
  const at = (x, y, z) => add(add(add(c, scale(right, -x * k)), [0, (y + bob / k) * k, 0]), scale(fwd, z * k));
  const P = new Array(33);
  // legs by two-bone IK to feet on the ground (the swing foot lifted), knees ahead: the hips' bob and crouch fold them
  const leg = (side, ph) => {
    const hip = [side * 0.1, 0.92, 0], ground = -bob / k;
    const ankle = [side * 0.1, ground + 0.08 + 0.12 * Math.max(0, Math.cos(ph)), 0.28 * Math.sin(ph) + crouch * 0.3];
    const dy = ankle[1] - hip[1], dz = ankle[2] - hip[2], d = Math.min(0.875, Math.hypot(dy, dz));
    const al = Math.acos(Math.min(1, (0.45 ** 2 + d * d - 0.43 ** 2) / (2 * 0.45 * d))), phi = Math.atan2(dz, -dy) + al;
    const knee = [hip[0], hip[1] - 0.45 * Math.cos(phi), hip[2] + 0.45 * Math.sin(phi)];
    return { hip, knee, ankle, heel: [ankle[0], ankle[1] - 0.05, ankle[2] - 0.05], toe: [ankle[0], ankle[1] - 0.06, ankle[2] + 0.15] };
  };
  const arm = (side, ph, raise) => {
    const sh = [side * 0.19, 1.42, 0];
    const sw = 0.35 * Math.sin(ph), lift = raise * 2.6;
    const ux = side * Math.sin(lift) * 0.3, uy = -Math.cos(lift) * Math.cos(sw), uz = Math.sin(sw) * Math.cos(lift * 0.5);
    const d = unit([ux / 0.3 * 0.3, uy, uz]);
    const elbow = add(sh, scale(d, 0.3));
    const d2 = unit(add(d, [0, raise ? 0.3 : 0.15, 0.35]));
    const wrist = add(elbow, scale(d2, 0.27));
    return { sh, elbow, wrist, pinky: add(wrist, scale(d2, 0.08)), index: add(wrist, add(scale(d2, 0.09), [side * -0.02, 0, 0.01])), thumb: add(wrist, add(scale(d2, 0.05), [side * -0.03, 0, 0.02])) };
  };
  const raiseL = Math.max(0, Math.sin((TAU * s) / 6)) ** 6, raiseR = Math.max(0, Math.sin((TAU * s) / 6 + Math.PI)) ** 6;
  const L = leg(1, psi), R = leg(-1, psi + Math.PI), AL = arm(1, psi + Math.PI, raiseL), AR = arm(-1, psi, raiseR);
  const head = (x, y, z) => at(x, y, z);
  P[0] = head(0, 1.62, 0.10);
  P[1] = head(0.02, 1.655, 0.085); P[2] = head(0.035, 1.655, 0.08); P[3] = head(0.05, 1.655, 0.07);
  P[4] = head(-0.02, 1.655, 0.085); P[5] = head(-0.035, 1.655, 0.08); P[6] = head(-0.05, 1.655, 0.07);
  P[7] = head(0.08, 1.63, 0); P[8] = head(-0.08, 1.63, 0); P[9] = head(0.025, 1.575, 0.09); P[10] = head(-0.025, 1.575, 0.09);
  const put = (i, p) => { P[i] = at(...p); };
  put(11, AL.sh); put(12, AR.sh); put(13, AL.elbow); put(14, AR.elbow); put(15, AL.wrist); put(16, AR.wrist);
  put(17, AL.pinky); put(18, AR.pinky); put(19, AL.index); put(20, AR.index); put(21, AL.thumb); put(22, AR.thumb);
  put(23, L.hip); put(24, R.hip); put(25, L.knee); put(26, R.knee); put(27, L.ankle); put(28, R.ankle);
  put(29, L.heel); put(30, R.heel); put(31, L.toe); put(32, R.toe);
  return P;
}

// a camera at pos looking at target: R (world -> camera, x right, y down, z ahead) and t
export function lookAt(pos, target) {
  const z = unit(sub(target, pos)), x = unit(cross(z, [0, 1, 0])), y = cross(z, x);
  const R = [...x, ...y, ...z];
  return { R, t: scale(mv3(R, pos), -1), pos };
}

// a take as the desk records it, with `truth` (the cameras) beside it
// distortion: null (pinhole cameras), [k1, k2] for every camera, or 'random' (barrel to a little pincushion, per camera)
// dropout: the share of keypoints a camera misses at random (seen at 10% visibility), so some joints only one camera sees
export function synthTake({ cams = 3, seconds = 20, seed = 1, noise = 1.5, outliers = 0.02, world = [1, 1, 1], worldNoise = 0.015, syncErr = 2, height = 1.75, w = 1280, h = 720, distortion = null, dropout = 0 } = {}) {
  const r = rng(seed);
  const take = { version: 1, tool: 'gridline-mocap', synthetic: true, started: new Date(0).toISOString(), deskStart: 1000, deskEnd: 1000 + seconds * 1000, cams: {}, frames: {}, clocks: {}, truth: { height, cams: {} } };
  for (let i = 0; i < cams; i++) {
    const ang = (i / cams) * TAU * 0.8 + r() * 0.3, rad = 3 + r() * 0.6;
    const pos = [Math.sin(ang) * rad, 0.9 + r() * 0.7, Math.cos(ang) * rad];
    const cam = lookAt(pos, [(r() - 0.5) * 0.4, 0.9 + (r() - 0.5) * 0.3, (r() - 0.5) * 0.4]);
    const f = 850 + r() * 300, id = `synth:${i}`, offset = (r() - 0.5) * 1e6, fps = i % 2 ? 29.97 : 30;
    const [k1, k2] = distortion === 'random' ? [-0.25 + r() * 0.3, -0.05 + r() * 0.15] : distortion || [0, 0];
    take.truth.cams[id] = { ...cam, f, k1, k2, cx: w / 2, cy: h / 2, w, h };
    const frames = take.frames[id] = [];
    const err = r.gauss() * syncErr;   // what the clock sync gets wrong for this camera
    let d = 1000 + r() * 33, n = 0;   // the true time of each frame, on the desk's clock
    while (d < 1000 + seconds * 1000) {
      const P = bodyAt((d - 1000) / 1000, { height });
      const hip = scale(add(P[23], P[24]), 0.5);
      const k = [], wk = [];
      for (const X of P) {
        const c = add(mv3(cam.R, X), cam.t);
        const xn = c[0] / c[2], yn = c[1] / c[2], r2 = xn * xn + yn * yn, dd = 1 + k1 * r2 + k2 * r2 * r2;
        let u = f * xn * dd + w / 2 + r.gauss() * noise, v = f * yn * dd + h / 2 + r.gauss() * noise;
        if (r() < outliers) { u += r.gauss() * 30; v += r.gauss() * 30; }
        const inside = u > 0 && u < w && v > 0 && v < h && c[2] > 0;
        const lost = dropout && r() < dropout;
        k.push(Math.round((u / w) * 1e4), Math.round((v / h) * 1e4), lost ? 10 : inside ? 90 + Math.floor(r() * 10) : 20);
        const b = mv3(cam.R, sub(X, hip));   // MediaPipe's world landmarks: metres about the hips, in the camera's axes
        if (world) wk.push(...b.map((x, j) => Math.round((x * world[j] + r.gauss() * worldNoise) * 1000)));
      }
      frames.push({ d: Math.round((d + err) * 100) / 100, t: Math.round((d + offset) * 100) / 100, n: ++n, src: 'cap', ms: 15, k, wk: world ? wk : null });
      d += 1000 / fps + (r() - 0.5) * 4;
    }
    take.cams[id] = { name: `Synthetic ${i + 1}`, kind: 'synthetic', frames: frames.length, w, h, info: { model: 'synthetic' } };
  }
  return take;
}
