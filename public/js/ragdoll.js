// A physical fall for a dead soldier (docs/polish-plan.md 1d.2): client only, visual only - a corpse is collided with
// by nothing. After a death clip's opening (the hit itself, ~0.3 s), the body is handed to a particle-and-stick
// skeleton: 18 points at its joints (hips, chest, head, shoulders, elbows, hands, knees, ankles, toes), the trunk
// braced rigid, the limbs on sticks, elbows and knees kept from folding flat or overstraightening past straight;
// Verlet with gravity, against the land and the map's boxes, so a body drapes over a wall or sandbags and rolls down a
// slope. Each frame the skeleton's bones are turned to follow it (each by the least turn from where it pointed when
// handed over, so its twist is kept), and the bones it doesn't hold (fingers, face, clavicles) ride along. It sleeps
// once at rest and is given up after RAG.life s (the pose is kept: animate is told nothing).
//
//   const r = new Ragdoll(rig, prev)  // prev: the points' places a frame before (Float32Array(18 * 3)), for their speed
//   r.step(dt, map); r.apply(rig)     // each frame after animate, before writePalette
export const RAG = { gravity: 9.8, iter: 8, sub: 1 / 120, damp: 0.995, friction: 0.55, life: 4.5, sleepV: 0.04, sleepT: 0.4, follow: 0.1, followT: 0.8, rest: 0.96, restAfter: 1.2 };
// (rest: the damping once down, from restAfter s - a body on the ground goes still rather than rolling on;
// follow: the share of the way each point is drawn toward the death clip's pose, a sub-step, at handing over - easing
// to none by followT s: left to gravity alone at once, nothing held the joints and every body sank into a heap)
// the points: [bone whose origin it is, radius (m)]; headTop is the head's origin carried 18 cm along the head bone
const PTS = [['pelvis', 0.13], ['spine_03', 0.14], ['head', 0.1], ['headTop', 0.1], ['upperarm_l', 0.07], ['lowerarm_l', 0.05], ['hand_l', 0.05],
  ['upperarm_r', 0.07], ['lowerarm_r', 0.05], ['hand_r', 0.05], ['thigh_l', 0.09], ['calf_l', 0.07], ['foot_l', 0.05], ['thigh_r', 0.09],
  ['calf_r', 0.07], ['foot_r', 0.05], ['ball_l', 0.04], ['ball_r', 0.04]];
const N = PTS.length, IX = Object.fromEntries(PTS.map((p, i) => [p[0], i]));
const TORSO = ['pelvis', 'spine_03', 'upperarm_l', 'upperarm_r', 'thigh_l', 'thigh_r'].map((n) => IX[n]);
// sticks: [a, b, how far below its rest length it may go (0 rigid), how far above]
const LINKS = [];
for (let i = 0; i < TORSO.length; i++) for (let j = i + 1; j < TORSO.length; j++) LINKS.push([TORSO[i], TORSO[j], 0, 0]);   // (the trunk a rigid body)
for (const [a, b, lo, hi] of [['spine_03', 'head', 0, 0], ['head', 'headTop', 0, 0], ['upperarm_l', 'head', 0.25, 0.1], ['upperarm_r', 'head', 0.25, 0.1], ['spine_03', 'headTop', 0.25, 0.05],
  ['upperarm_l', 'lowerarm_l', 0, 0], ['lowerarm_l', 'hand_l', 0, 0], ['upperarm_r', 'lowerarm_r', 0, 0], ['lowerarm_r', 'hand_r', 0, 0],
  ['thigh_l', 'calf_l', 0, 0], ['calf_l', 'foot_l', 0, 0], ['foot_l', 'ball_l', 0, 0], ['calf_l', 'ball_l', 0, 0],
  ['thigh_r', 'calf_r', 0, 0], ['calf_r', 'foot_r', 0, 0], ['foot_r', 'ball_r', 0, 0], ['calf_r', 'ball_r', 0, 0],
  // (elbows and knees: the shoulder-to-hand and hip-to-ankle spans kept between bent to ~140 / ~120 degrees and
  // straight - their lengths the limb's two bones end to end, SPANS)
  ['upperarm_l', 'hand_l', 0.68, 0], ['upperarm_r', 'hand_r', 0.68, 0], ['thigh_l', 'foot_l', 0.5, 0], ['thigh_r', 'foot_r', 0.5, 0],
  // (the hips: a knee kept from swinging up through the belly or far behind)
  ['spine_03', 'calf_l', 0.45, 0.25], ['spine_03', 'calf_r', 0.45, 0.25]]) LINKS.push([IX[a], IX[b], lo, hi]);

const SPANS = { upperarm_l: 'lowerarm_l', upperarm_r: 'lowerarm_r', thigh_l: 'calf_l', thigh_r: 'calf_r' };
// the bones it turns: [bone, from point, to point] (the bone's own way, from its origin toward the next joint)
const AIM = [['upperarm_l', 'upperarm_l', 'lowerarm_l'], ['lowerarm_l', 'lowerarm_l', 'hand_l'], ['upperarm_r', 'upperarm_r', 'lowerarm_r'], ['lowerarm_r', 'lowerarm_r', 'hand_r'],
  ['thigh_l', 'thigh_l', 'calf_l'], ['calf_l', 'calf_l', 'foot_l'], ['foot_l', 'foot_l', 'ball_l'], ['thigh_r', 'thigh_r', 'calf_r'], ['calf_r', 'calf_r', 'foot_r'], ['foot_r', 'foot_r', 'ball_r'],
  ['neck_01', 'spine_03', 'head'], ['head', 'head', 'headTop']];
const TRUNK = ['pelvis', 'spine_01', 'spine_02', 'spine_03', 'clavicle_l', 'clavicle_r'];

const tmp = [];
// a 3x3 (column-major, as the matrices' upper left) from the trunk's points: x the hips' line, y up the back, z their cross
function frame(P, o, out) {
  const p = IX.pelvis * 3, c = IX.spine_03 * 3, l = IX.thigh_l * 3, r = IX.thigh_r * 3;
  let yx = P[c] - P[p], yy = P[c + 1] - P[p + 1], yz = P[c + 2] - P[p + 2]; let n = Math.hypot(yx, yy, yz) || 1; yx /= n; yy /= n; yz /= n;
  let xx = P[l] - P[r], xy = P[l + 1] - P[r + 1], xz = P[l + 2] - P[r + 2]; const d = xx * yx + xy * yy + xz * yz; xx -= d * yx; xy -= d * yy; xz -= d * yz;
  n = Math.hypot(xx, xy, xz) || 1; xx /= n; xy /= n; xz /= n;
  out[o] = xx; out[o + 1] = xy; out[o + 2] = xz; out[o + 3] = yx; out[o + 4] = yy; out[o + 5] = yz;
  out[o + 6] = xy * yz - xz * yy; out[o + 7] = xz * yx - xx * yz; out[o + 8] = xx * yy - xy * yx;
}
// R (column-major 3x3 into out) turning unit a onto unit b by the least turn
function swing(ax, ay, az, bx, by, bz, out) {
  const c = ax * bx + ay * by + az * bz;
  let kx = ay * bz - az * by, ky = az * bx - ax * bz, kz = ax * by - ay * bx;
  const s = Math.hypot(kx, ky, kz);
  if (s < 1e-6) { out.fill(0); out[0] = out[4] = out[8] = c >= 0 ? 1 : -1; if (c < 0) { out[4] = 1; } return out; }
  kx /= s; ky /= s; kz /= s; const t = 1 - c;
  out[0] = t * kx * kx + c; out[1] = t * kx * ky + s * kz; out[2] = t * kx * kz - s * ky;
  out[3] = t * kx * ky - s * kz; out[4] = t * ky * ky + c; out[5] = t * ky * kz + s * kx;
  out[6] = t * kx * kz + s * ky; out[7] = t * ky * kz - s * kx; out[8] = t * kz * kz + c;
  return out;
}
const mul4 = (o, A, B) => {   // o = A * B (4x4, column-major; o not A or B)
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = A[r] * B[c * 4] + A[4 + r] * B[c * 4 + 1] + A[8 + r] * B[c * 4 + 2] + A[12 + r] * B[c * 4 + 3];
  return o;
};
const mul3 = (o, A, B) => {   // o = A * B (3x3, column-major)
  for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) o[c * 3 + r] = A[r] * B[c * 3] + A[3 + r] * B[c * 3 + 1] + A[6 + r] * B[c * 3 + 2];
  return o;
};
const rot3 = (W, o) => { o[0] = W[0]; o[1] = W[1]; o[2] = W[2]; o[3] = W[4]; o[4] = W[5]; o[5] = W[6]; o[6] = W[8]; o[7] = W[9]; o[8] = W[10]; return o; };
const setRot = (W, R) => { W[0] = R[0]; W[1] = R[1]; W[2] = R[2]; W[4] = R[3]; W[5] = R[4]; W[6] = R[5]; W[8] = R[6]; W[9] = R[7]; W[10] = R[8]; };

// the points' places in a posed rig (out: Float32Array(N * 3))
export function ragPoints(rig, out) {
  out ||= new Float32Array(N * 3);   // (null too: a soldier's state clears it to null when he's alive again - a default
  // parameter covers only undefined, and the next death threw here every frame, halting the picture till he respawned)
  for (let i = 0; i < N; i++) {
    const name = PTS[i][0], o = i * 3;
    if (name === 'headTop') { const H = rig.world[rig.index.head]; out[o] = H[12] + H[4] * 0.18; out[o + 1] = H[13] + H[5] * 0.18; out[o + 2] = H[14] + H[6] * 0.18; continue; }
    const W = rig.world[rig.index[name]];
    out[o] = W[12]; out[o + 1] = W[13]; out[o + 2] = W[14];
  }
  return out;
}

export class Ragdoll {
  constructor(rig, prev) {
    this.P = ragPoints(rig); this.Q = new Float32Array(this.P); this.t = 0; this.still = 0; this.asleep = false;
    if (prev) for (let k = 0; k < N * 3; k++) this.Q[k] = prev[k];   // (where they were a frame ago: Verlet's speed)
    this.prevDt = 1 / 60;
    const D = (a, b) => Math.hypot(this.P[a * 3] - this.P[b * 3], this.P[a * 3 + 1] - this.P[b * 3 + 1], this.P[a * 3 + 2] - this.P[b * 3 + 2]);
    this.rest = LINKS.map(([a, b]) => { const mid = SPANS[PTS[a][0]]; return mid && (PTS[b][0].startsWith('hand') || PTS[b][0].startsWith('foot')) ? D(a, IX[mid]) + D(IX[mid], b) : D(a, b); });
    // what's kept to turn the bones by: the trunk's frame then, each aimed bone's turn and way then, and every bone's
    // place and turn then (the ones it doesn't hold ride along with their parents)
    this.F0 = new Float32Array(9); frame(this.P, 0, this.F0);
    this.nb = rig.nb; this.W0 = rig.world.map((W) => new Float32Array(W));
    // (a soldier drawn at the middle or far level was animated on the body's 23 bones alone, and a class's rig is
    // shared: the fingers' and face's matrices then are another soldier's, anywhere on the map. Kept so, a body handed
    // over far off and drawn near after had its hands and face flung across the map - stray triangles in the sky.
    // Those bones are put back on their parents in their rest pose)
    if (rig.reduced && rig.body && rig.def) {
      const inBody = new Uint8Array(rig.nb); for (const i of rig.body) inBody[i] = 1;
      for (let i = 0; i < rig.nb; i++) { const pa = rig.parent[i]; if (!inBody[i] && pa >= 0) mul4(this.W0[i], this.W0[pa], rig.def.bones[i].local); }
    }
    this.P0 = new Float32Array(this.P);
    this.held = new Set([...TRUNK, ...AIM.map((a) => a[0]), 'hand_l', 'hand_r', 'ball_l', 'ball_r'].map((n) => rig.index[n]).filter((i) => i !== undefined));
  }
  // a push along (x, z), a little up, at v m/s (main.js KILL_PUSH): by height over the feet - the chest and head take
  // all of it, the hips most, the knees some, the feet next to none - so a round knocks the top of him back over
  // feet that stay put (pushed alike, the planted feet's friction ate it)
  push(x, z, v) {
    const P = this.P, fy = Math.min(P[IX.foot_l * 3 + 1], P[IX.foot_r * 3 + 1]), top = Math.max(0.5, P[IX.spine_03 * 3 + 1] - fy);
    for (let i = 0; i < N; i++) {
      const o = i * 3, w = Math.max(0.1, Math.min(1, (P[o + 1] - fy) / top)), d = v * w * RAG.sub;
      this.Q[o] -= x * d; this.Q[o + 1] -= 0.18 * d; this.Q[o + 2] -= z * d;
    }
  }
  // dt in s; map: heightAt and queryBoxes (the live map); pose: the death clip's points this frame (ragPoints), followed
  // a while (RAG.follow)
  step(dt, map, pose) {
    if (this.asleep) return;
    this.t += dt;
    if (this.t > RAG.life) { this.asleep = true; return; }
    const P = this.P, Q = this.Q, h = RAG.sub, n = Math.max(1, Math.min(6, Math.round(dt / h)));
    for (let s = 0; s < n; s++) {
      let moved = 0; const damp = this.t > RAG.restAfter ? RAG.rest : RAG.damp;
      for (let i = 0; i < N; i++) {   // Verlet, damped, with gravity
        const o = i * 3;
        for (let k = 0; k < 3; k++) {
          const x = P[o + k], v = (x - Q[o + k]) * damp;
          Q[o + k] = x; P[o + k] = x + v - (k === 1 ? RAG.gravity * h * h : 0);
          moved = Math.max(moved, Math.abs(v));
        }
      }
      const fk = pose ? RAG.follow * Math.max(0, 1 - this.t / RAG.followT) : 0;
      if (fk > 0) {   // (the clip's shape, carried along with the body's own drift over the ground: drawn back to where the clip has him, a push was undone)
        const ox = P[0] - pose[0], oz = P[2] - pose[2];
        for (let k = 0; k < N * 3; k += 3) { P[k] += (pose[k] + ox - P[k]) * fk; P[k + 1] += (pose[k + 1] - P[k + 1]) * fk; P[k + 2] += (pose[k + 2] + oz - P[k + 2]) * fk; }
      }
      for (let it = 0; it < RAG.iter; it++) {
        for (let L = 0; L < LINKS.length; L++) {
          const [a, b, lo, hi] = LINKS[L], r = this.rest[L], oa = a * 3, ob = b * 3;
          const dx = P[ob] - P[oa], dy = P[ob + 1] - P[oa + 1], dz = P[ob + 2] - P[oa + 2], d = Math.hypot(dx, dy, dz) || 1e-6;
          const want = d < r * (1 - lo) ? r * (1 - lo) : d > r * (1 + hi) ? r * (1 + hi) : d;
          if (want === d) continue;
          const k = (d - want) / d * 0.5;
          P[oa] += dx * k; P[oa + 1] += dy * k; P[oa + 2] += dz * k; P[ob] -= dx * k; P[ob + 1] -= dy * k; P[ob + 2] -= dz * k;
        }
        if (it >= RAG.iter - 3) this.collide(map);   // (the last few passes: early ones the sticks undo, and the queries are most of the cost)
      }
      if (moved / h < RAG.sleepV) { this.still += h; if (this.still > RAG.sleepT) { this.asleep = true; return; } } else this.still = 0;
    }
  }
  collide(map) {
    const P = this.P, Q = this.Q;
    for (let i = 0; i < N; i++) {
      const o = i * 3, r = PTS[i][1];
      // the land: out of it, and friction along it (the frame's movement along the ground cut)
      const g = map.heightAt(P[o], P[o + 2]) + r;
      if (P[o + 1] < g) {
        P[o + 1] = g;
        Q[o] = P[o] - (P[o] - Q[o]) * (1 - RAG.friction); Q[o + 2] = P[o + 2] - (P[o + 2] - Q[o + 2]) * (1 - RAG.friction);
      }
      // the boxes (unturned ones): out along the least way through
      for (const b of map.queryBoxes(P[o] - r, P[o + 1] - r, P[o + 2] - r, P[o] + r, P[o + 1] + r, P[o + 2] + r, tmp)) {
        if (b.fr !== undefined) continue;
        let best = Infinity, ax = -1, sg = 0;
        for (let k = 0; k < 3; k++) {
          const lo = P[o + k] - (b.min[k] - r), hi = b.max[k] + r - P[o + k];
          if (lo <= 0 || hi <= 0) { best = -1; break; }
          if (lo < best) { best = lo; ax = k; sg = -1; }
          if (hi < best) { best = hi; ax = k; sg = 1; }
        }
        if (best <= 0 || ax < 0) continue;
        P[o + ax] += sg * best;
        for (let k = 0; k < 3; k++) if (k !== ax) Q[o + k] = P[o + k] - (P[o + k] - Q[o + k]) * (1 - RAG.friction);
      }
    }
  }
  // the rig's bones turned to follow the points
  apply(rig) {
    const P = this.P, I = rig.index, W0 = this.W0, R = (this._R ||= new Float32Array(9)), F1 = (this._F1 ||= new Float32Array(9)), Rt = (this._Rt ||= new Float32Array(9));
    const A = (this._A ||= new Float32Array(9)), B = (this._B ||= new Float32Array(9)), C = (this._C ||= new Float32Array(9));
    frame(P, 0, F1);
    // Rt = F1 * F0^T: how the trunk has turned
    for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) Rt[c * 3 + r] = F1[r] * this.F0[c] + F1[3 + r] * this.F0[3 + c] + F1[6 + r] * this.F0[6 + c];
    const px0 = this.P0[0], py0 = this.P0[1], pz0 = this.P0[2], px = P[0], py = P[1], pz = P[2];
    const TR = (this._TR ||= new Float32Array(this.nb * 9)), has = (this._has ||= new Uint8Array(this.nb)); has.fill(0);   // (each placed bone's turn since handing over, for those that ride along)
    const place = (i, Rd, x, y, z) => { const W = rig.world[i]; mul3(B, Rd, rot3(W0[i], A)); setRot(W, B); W[12] = x; W[13] = y; W[14] = z; TR.set(Rd, i * 9); has[i] = 1; };
    for (const name of TRUNK) {   // the trunk's bones carried rigidly with it
      const i = I[name]; if (i === undefined) continue;
      const w = W0[i], x = w[12] - px0, y = w[13] - py0, z = w[14] - pz0;
      place(i, Rt, px + Rt[0] * x + Rt[3] * y + Rt[6] * z, py + Rt[1] * x + Rt[4] * y + Rt[7] * z, pz + Rt[2] * x + Rt[5] * y + Rt[8] * z);
    }
    for (const [name, from, to] of AIM) {   // each limb bone: the trunk's turn, then the least turn onto where it points now
      const i = I[name]; if (i === undefined) continue;
      const f = IX[from] * 3, t = IX[to] * 3, P0 = this.P0;
      let ax = P0[t] - P0[f], ay = P0[t + 1] - P0[f + 1], az = P0[t + 2] - P0[f + 2]; let n = Math.hypot(ax, ay, az) || 1; ax /= n; ay /= n; az /= n;
      const rx = Rt[0] * ax + Rt[3] * ay + Rt[6] * az, ry = Rt[1] * ax + Rt[4] * ay + Rt[7] * az, rz = Rt[2] * ax + Rt[5] * ay + Rt[8] * az;
      let bx = P[t] - P[f], by = P[t + 1] - P[f + 1], bz = P[t + 2] - P[f + 2]; n = Math.hypot(bx, by, bz) || 1; bx /= n; by /= n; bz /= n;
      mul3(C, swing(rx, ry, rz, bx, by, bz, R), Rt);
      const o = from === 'spine_03' ? IX.spine_03 * 3 : f;   // (the neck from the top of the chest)
      const w0 = W0[i];
      if (name === 'neck_01') {   // (the neck's origin sits a little above the chest point: carried with the chest's turn)
        const c0 = W0[I.spine_03], x = w0[12] - c0[12], y = w0[13] - c0[13], z = w0[14] - c0[14];
        place(i, C, P[o] + C[0] * x + C[3] * y + C[6] * z, P[o + 1] + C[1] * x + C[4] * y + C[7] * z, P[o + 2] + C[2] * x + C[5] * y + C[8] * z);
      } else place(i, C, P[f], P[f + 1], P[f + 2]);
    }
    for (const [name, parent] of [['hand_l', 'lowerarm_l'], ['hand_r', 'lowerarm_r'], ['ball_l', 'foot_l'], ['ball_r', 'foot_r']]) {   // (hands with the forearms, toes with the feet)
      const i = I[name], pi = I[parent]; if (i === undefined || pi === undefined || !has[pi]) continue;
      const p = IX[name] * 3; place(i, TR.subarray(pi * 9, pi * 9 + 9), P[p], P[p + 1], P[p + 2]);
    }
    // the bones it doesn't hold (fingers, face, ...): kept where they were on their parents
    const list = rig.reduced ? rig.body : null, n = list ? list.length : this.nb;
    for (let q = 0; q < n; q++) {
      const i = list ? list[q] : q, pa = rig.parent[i];
      if (this.held.has(i) || pa < 0) continue;
      // world = parentWorld * inv(parentWorld0) * world0
      const Pw = rig.world[pa], P0w = W0[pa], w0 = W0[i], W = rig.world[i];
      rot3(P0w, A); rot3(Pw, B);
      // rel = inv(R0p) * (w0 - p0) and rotation inv(R0p) * R0
      const dx = w0[12] - P0w[12], dy = w0[13] - P0w[13], dz = w0[14] - P0w[14];
      const lx = A[0] * dx + A[1] * dy + A[2] * dz, ly = A[3] * dx + A[4] * dy + A[5] * dz, lz = A[6] * dx + A[7] * dy + A[8] * dz;
      const T = (this._T ||= new Float32Array(9)); for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) T[c * 3 + r] = A[r * 3] * w0[c * 4] + A[r * 3 + 1] * w0[c * 4 + 1] + A[r * 3 + 2] * w0[c * 4 + 2];
      mul3(C, B, T); setRot(W, C);
      W[12] = Pw[12] + B[0] * lx + B[3] * ly + B[6] * lz; W[13] = Pw[13] + B[1] * lx + B[4] * ly + B[7] * lz; W[14] = Pw[14] + B[2] * lx + B[5] * ly + B[8] * lz;
    }
  }
}
export const RAG_POINTS = N;
