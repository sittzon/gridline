// The motion capture tool (tools/mocap): the clock estimate, and the phone link's pairing and signalling.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import https from 'node:https';
import { ClockSync } from '../tools/mocap/clock.js';
import { createMocap } from '../tools/mocap/server.js';
import { qrMatrix } from '../fieldkit/client/qr.js';

test('mocap: the clock offset comes from the quickest pings', () => {
  const c = new ClockSync();
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const OFF = 123456.7;   // the camera's clock ahead of the desk's
  for (let i = 0; i < 80; i++) {
    const a = i * 250, up = 2 + rnd() * (i % 5 ? 3 : 40), down = 2 + rnd() * (i % 7 ? 3 : 60);   // now and then a slow leg one way
    c.add(a, a + up + OFF, a + up + down);
  }
  assert.ok(c.ready);
  assert.ok(Math.abs(c.offset - OFF) < 1.5, `offset ${c.offset}`);
  assert.ok(Math.abs(c.toDesk(5000 + OFF) - 5000) < 1.5);
});

test('mocap: the QR code holds a phone link', () => {
  const m = qrMatrix('https://192.168.100.200:8448/cam.html#abcdefghijklmnopqrstuvwxyz01');
  assert.ok(m.length >= 21 && m.every((r) => r.length === m.length));
});

const get = (port, path, opts = {}) => fetch(`http://127.0.0.1:${port}${path}`, { ...opts, headers: { 'X-Mocap': '1', ...(opts.headers || {}) } });
function phone(port, path, body) {
  return new Promise((resolve, reject) => {
    const req = https.request({ host: '127.0.0.1', port, path, method: body ? 'POST' : 'GET', rejectUnauthorized: false, agent: false, headers: body ? { 'Content-Type': 'application/json' } : {} }, (res) => {
      let s = ''; res.on('data', (d) => { s += d; }); res.on('end', () => resolve({ status: res.statusCode, body: /json/.test(res.headers['content-type'] || '') ? JSON.parse(s) : s }));
    });
    req.on('error', reject);
    req.end(body ? JSON.stringify(body) : undefined);
  });
}

test('mocap: a phone with the token hands its offer to the desk and gets the answer', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'mocap-'));
  const m = await createMocap({ port: 0, linkPort: 18448, stateDir: dir, log: () => {} });
  try {
    assert.equal((await fetch(`http://127.0.0.1:${m.port}/api/link`)).status, 403, 'no header, no answer');
    assert.equal((await get(m.port, '/api/link', { headers: { Origin: 'http://evil.example' } })).status, 403);
    const info = await (await get(m.port, '/api/link')).json();
    const token = m.link.token, lp = m.link.port;
    if (info.ok) assert.ok(info.url.endsWith(`#${token}`));
    assert.equal((await phone(lp, '/link/offer', { token: 'nope', dev: 'a', sdp: 'x' })).status, 403);
    assert.equal((await phone(lp, '/desk.js')).status, 404, 'the LAN gets the phone page only');
    assert.equal((await phone(lp, '/cam.html')).status, 200);
    const waiting = get(m.port, '/api/offer?after=0').then((r) => r.json());
    const { body: { id } } = await phone(lp, '/link/offer', { token, dev: 'ph1', name: 'Test phone', sdp: 'v=0 offer' });
    const o = await waiting;
    assert.deepEqual([o.id, o.dev, o.name, o.sdp], [id, 'ph1', 'Test phone', 'v=0 offer']);
    const answer = phone(lp, `/link/answer?id=${id}&token=${token}`);
    assert.equal((await get(m.port, '/api/answer', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, sdp: 'v=0 answer' }) })).status, 200);
    assert.equal((await answer).body.sdp, 'v=0 answer');
    // the same phone again: its earlier offer is gone
    const { body: { id: id2 } } = await phone(lp, '/link/offer', { token, dev: 'ph1', name: 'Test phone', sdp: 'v=0 again' });
    assert.equal(m.link.nextOffer(0).id, id2);
  } finally {
    await m.close();
    await rm(dir, { recursive: true, force: true });
  }
});

// ----- calibration and triangulation (phase 1), against synthetic takes with known cameras -----
import { synthTake, bodyAt } from '../tools/mocap/synth.js';
import { calibrate, camsOf, centre, triangulate, svd3 } from '../tools/mocap/calib.js';
import { solveTake, liveJoints, camsFor } from '../tools/mocap/triangulate.js';
import { horn, mv3, sub, add, scale, dot, norm, median, eigSym, expRot, mul3, tr3 } from '../tools/mocap/linalg.js';

test('mocap: the linear algebra', () => {
  const { values, vectors } = eigSym([4, 1, 0, 1, 3, 0, 0, 0, 1], 3);
  assert.ok(Math.abs(values[0] - 1) < 1e-12 && Math.abs(norm(vectors[2]) - 1) < 1e-12);
  const R = expRot([0.3, -0.7, 0.2]), S = new Array(9).fill(0);
  for (const a of [[1, 0, 0], [0, 2, 1], [0.5, -1, 3], [-2, 1, 0]]) { const b = mv3(R, a); for (let p = 0; p < 3; p++) for (let q = 0; q < 3; q++) S[p * 3 + q] += a[p] * b[q]; }
  assert.ok(horn(S).every((x, i) => Math.abs(x - R[i]) < 1e-9), 'Horn finds the rotation');
  const A = mul3(mul3(R, [3, 0, 0, 0, 2, 0, 0, 0, 0.5]), tr3(expRot([1, 0.2, -0.4]))), { U, S: s, V } = svd3(A);
  const B = mul3(mul3(U, [s[0], 0, 0, 0, s[1], 0, 0, 0, s[2]]), tr3(V));
  assert.ok(B.every((x, i) => Math.abs(x - A[i]) < 1e-9), 'svd3 puts it back together');
});

// the solved joints against the truth, after the best similarity (the solver's world frame is its own)
function against(take, solved) {
  const A = [], B = [];
  for (const f of solved.frames) { const T = bodyAt((f.d - 1000) / 1000, { height: take.truth.height }); f.joints.forEach((p, j) => { if (p) { A.push(p); B.push(T[j]); } }); }
  const ma = scale(A.reduce(add), 1 / A.length), mb = scale(B.reduce(add), 1 / B.length), S = new Array(9).fill(0);
  let aa = 0;
  A.forEach((a, i) => { const x = sub(a, ma), y = sub(B[i], mb); for (let p = 0; p < 3; p++) for (let q = 0; q < 3; q++) S[p * 3 + q] += x[p] * y[q]; aa += dot(x, x); });
  const R = horn(S);
  let s = 0;
  A.forEach((a, i) => { s += dot(sub(B[i], mb), mv3(R, sub(a, ma))); });
  s /= aa;
  const tf = (a) => add(scale(mv3(R, sub(a, ma)), s), mb);
  return { scale: s, tf, err: median(A.map((a, i) => norm(sub(tf(a), B[i])))), found: A.length / (solved.frames.length * 33) };
}

for (const [what, opts, how] of [
  ['three cameras, world landmarks as MediaPipe gives them', { cams: 3, seed: 1 }, /world landmarks/],
  ['four cameras, world landmarks with a flipped axis', { cams: 4, seed: 5, world: [1, 1, -1] }, /world landmarks/],
  ['three cameras, no world landmarks (the essential matrix)', { cams: 3, seed: 2, world: null }, /essential/],
]) {
  test(`mocap: calibrates from the performer - ${what}`, () => {
    const take = synthTake({ seconds: 15, ...opts });
    const calib = calibrate(take, { height: 1.75, offsets: false });
    assert.match(calib.report.how, how);
    const solved = solveTake(take, calib, { smooth: 0 });
    const r = against(take, solved);
    assert.ok(r.found > 0.95, `joints found ${r.found}`);
    assert.ok(r.err < 0.01, `median joint error ${r.err} m`);
    assert.ok(Math.abs(r.scale - 1) < 0.04, `scale ${r.scale} (from the height)`);
    for (const c of camsOf(calib)) {
      const T = take.truth.cams[c.id];
      assert.ok(Math.abs(c.f / T.f - 1) < 0.01, `${c.id} focal ${c.f} against ${T.f}`);
      assert.ok(norm(sub(r.tf(centre(c)), T.pos)) < 0.03, `${c.id} placed within 3 cm`);
    }
    // the world: the floor at 0 and up as y
    const feet = solved.frames.flatMap((f) => [29, 30, 31, 32].map((j) => f.joints[j]?.[1])).filter((y) => y != null).sort((a, b) => a - b);
    assert.ok(Math.abs(feet[Math.floor(feet.length * 0.02)]) < 0.03, 'the floor at y = 0');
    // live: the same cameras, one moment's keypoints as they come off the wire
    const ks = camsOf(calib).map((cam) => { const f = take.frames[cam.id][100]; return { cam, k: f.k, w: 1280, h: 720 }; });
    const J = liveJoints(ks);
    assert.ok(J.filter(Boolean).length > 25);
  });
}

test('mocap: a calibration follows a camera filmed smaller, and leaves out one turned on its side', () => {
  const calib = { cams: { a: { name: 'A', w: 1280, h: 720, f: 1000, cx: 640, cy: 360, R: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [0, 0, 0] }, b: { name: 'B', w: 1280, h: 720, f: 900, cx: 640, cy: 360, R: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [1, 0, 0] } } };
  const { cams, skipped } = camsFor(calib, { a: { w: 640, h: 360 }, b: { w: 720, h: 1280 } });
  assert.deepEqual(cams.map((c) => [c.id, c.f, c.cx]), [['a', 500, 320]]);
  assert.equal(skipped.length, 1);
  assert.equal(triangulate([{ c: cams[0], u: 320, v: 180, w: 1 }]), null, 'one view is no point');
});

test('mocap: the desk keeps a calibration and puts each take saved after it in 3D', async () => {
  // (calibrated first: done between two requests it held the event loop past the server's keep-alive, which closed the
  // connection the next request then found reset - in use the desk calibrates in a worker of its own page)
  const take = synthTake({ cams: 3, seconds: 8, seed: 3 });
  const calib = calibrate(take, { offsets: false });
  const dir = await mkdtemp(join(tmpdir(), 'mocap-'));
  const m = await createMocap({ port: 0, linkPort: 18449, stateDir: dir, log: () => {} });
  try {
    const post = (path, body) => get(m.port, path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    assert.equal((await get(m.port, '/api/calib')).status, 204);
    assert.equal((await post('/api/calib', { calib: { cams: { a: { R: [1] } } } })).status, 400);
    assert.equal((await post('/api/calib', { calib })).status, 200);
    assert.equal((await (await get(m.port, '/api/calib')).json()).ref, calib.ref);
    const r = await (await post('/api/take', take)).json();
    assert.ok(r.solved && r.solved.joints > 0.9, JSON.stringify(r.solved));
    const list = await (await get(m.port, '/api/takes')).json();
    assert.deepEqual(list.map((t) => t.name), [r.name]);
    assert.equal((await get(m.port, '/api/take?name=../link.json')).status, 400);
    assert.equal((await (await get(m.port, `/api/take?name=${r.name}`)).json()).synthetic, true);
    // a saved take put in 3D again with the calibration as it is now
    assert.equal((await post('/api/resolve', { name: '../link.json' })).status, 400);
    const again = await (await post('/api/resolve', { name: r.name })).json();
    assert.ok(again.ok && again.joints > 0.9, JSON.stringify(again));
    assert.equal((await post('/api/calib', { calib: null })).status, 200);
    assert.equal((await get(m.port, '/api/calib')).status, 204);
    assert.equal((await post('/api/resolve', { name: r.name })).status, 409, 'not calibrated: nothing to put it in 3D with');
  } finally {
    await m.close();
    await rm(dir, { recursive: true, force: true });
  }
});

// ----- retargeting onto the game's skeleton (phase 2) -----
import { readFileSync } from 'node:fs';
import { retarget, characterSpace, rotOfQuat, quatOf, MAX_TURN, plantFeet, smoothPath } from '../tools/mocap/retarget.js';

const CHAR = JSON.parse(readFileSync(new URL('../public/models/characters.json', import.meta.url), 'utf8'));
// the rig posed by frame f of a clip: world matrices (column-major), as characters.js builds them
function posed(def, clip, f) {
  const nb = def.bones.length, W = [], d = clip.data;
  const mul4 = (a, b) => { const o = new Float64Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]; return o; };
  for (let i = 0; i < nb; i++) {
    const o = (f * nb + i) * 7, R = rotOfQuat([d[o + 3], d[o + 4], d[o + 5], d[o + 6]]);
    const B = Float64Array.from([R[0], R[3], R[6], 0, R[1], R[4], R[7], 0, R[2], R[5], R[8], 0, d[o], d[o + 1], d[o + 2], 1]), L = Float64Array.from(def.bones[i].local);
    W[i] = mul4(def.bones[i].parent < 0 ? L : mul4(W[def.bones[i].parent], L), B);
  }
  return W;
}
const at = (W, def, n) => { const m = W[def.bones.findIndex((b) => b.name === n)]; return [m[12], m[13], m[14]]; };
const synthSolved = (n = 240) => ({ rate: 30, frames: Array.from({ length: n }, (_, i) => ({ d: i * 33.3, joints: bodyAt(i / 30) })) });

for (const cls of ['rifleman', 'medic', 'engineer_k']) {
  test(`mocap: retargeting puts every limb along its landmarks - ${cls}`, () => {
    const def = CHAR.classes[cls], solved = synthSolved(), clip = retarget(def, solved, { plant: false }), J = characterSpace(solved);
    assert.equal(clip.frames, 240);
    assert.equal(clip.data.length, 240 * def.bones.length * 7);
    const limbs = [['upperarm_l', 'lowerarm_l', 11, 13], ['lowerarm_l', 'hand_l', 13, 15], ['upperarm_r', 'lowerarm_r', 12, 14], ['lowerarm_r', 'hand_r', 14, 16],
      ['thigh_l', 'calf_l', 23, 25], ['calf_l', 'foot_l', 25, 27], ['thigh_r', 'calf_r', 24, 26], ['calf_r', 'foot_r', 26, 28], ['thigh_r', 'thigh_l', 24, 23]];
    let worst = 0;
    for (let f = 0; f < clip.frames; f += 7) {
      const W = posed(def, clip, f);
      for (const [a, b, ja, jb] of limbs) {
        const u = sub(at(W, def, b), at(W, def, a)), v = sub(J[f][jb], J[f][ja]);
        worst = Math.max(worst, Math.acos(Math.min(1, dot(u, v) / (norm(u) * norm(v)))));
      }
      // the hips' middle on the performer's, scaled to the rig's legs
      const hm = scale(add(J[f][23], J[f][24]), 0.5 * clip.legScale), rh = scale(add(at(W, def, 'thigh_l'), at(W, def, 'thigh_r')), 0.5);
      assert.ok(norm(sub(hm, rh)) < 0.005, `frame ${f}: hips ${norm(sub(hm, rh))} m off`);
    }
    assert.ok(worst < 0.005, `a limb ${(worst * 180 / Math.PI).toFixed(2)}° off its landmarks`);
    // facing the rig's forward (-z) at the start: left x up from the hips
    const W0 = posed(def, clip, 0), lr = sub(at(W0, def, 'thigh_l'), at(W0, def, 'thigh_r'));
    assert.ok(lr[0] < 0 && Math.abs(lr[0]) > Math.abs(lr[2]) * 0.3, 'the left hip on the rig\'s left (-x), the rig facing -z');
  });
}

test('mocap: retargeting holds a bone when its landmark is missing, and rides out a glitch frame', () => {
  const def = CHAR.classes.rifleman, solved = synthSolved(120);
  for (const [i, f] of solved.frames.entries()) {
    for (const j of [27, 28, 29, 30, 31, 32]) f.joints[j] = null;   // the feet never seen
    if (i % 3 === 0) f.joints[25] = null;   // a knee now and then
    if (i === 60) [f.joints[7], f.joints[8]] = [f.joints[8], f.joints[7]];   // the ears swapped for a frame
  }
  const clip = retarget(def, solved);
  assert.ok(!clip.data.some(Number.isNaN));
  const nb = def.bones.length, hi = def.bones.findIndex((b) => b.name === 'head');
  // no bone turns past the limit in the world between frames (here the head through the swapped ears)
  const q = (W) => { const m = W[hi], s = Math.hypot(m[0], m[1], m[2]); return quatOf([m[0] / s, m[4] / s, m[8] / s, m[1] / s, m[5] / s, m[9] / s, m[2] / s, m[6] / s, m[10] / s]); };
  const a = q(posed(def, clip, 59)), b = q(posed(def, clip, 60));
  assert.ok(2 * Math.acos(Math.min(1, Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]))) <= MAX_TURN + 1e-6);
  // a frame without the knee: the thigh as it was relative to the pelvis the frame before
  const ti = def.bones.findIndex((b) => b.name === 'thigh_l') * 7;
  assert.deepEqual([...clip.data.slice(3 * nb * 7 + ti + 3, 3 * nb * 7 + ti + 7)], [...clip.data.slice(2 * nb * 7 + ti + 3, 2 * nb * 7 + ti + 7)]);
  void nb;
});

// ----- a take cut to a clip for the character build (phase 3) -----
import { cutClip, clipFile, travelSpeed, BODY_BONE, clipError, bridgeFrames, frameQuality, worldOfClip } from '../tools/mocap/retarget.js';

test('mocap: a stretch of a take cut to a loop runs from its last frame into its first', () => {
  const def = CHAR.classes.rifleman, nb = def.bones.length, solved = synthSolved(200);
  const full = retarget(def, solved, { inPlace: true }), cut = cutClip(full, nb, 40, 73, { loop: true });
  assert.equal(cut.frames, 34); assert.equal(cut.blended, 8); assert.ok(cut.loop);
  // its last frame is the frame just before the stretch began, so the loop's seam is one frame's step
  const last = cut.data.subarray(33 * nb * 7, 34 * nb * 7), before = full.data.subarray(39 * nb * 7, 40 * nb * 7);
  for (let i = 0; i < last.length; i++) assert.ok(Math.abs(last[i] - before[i]) < 1e-4 || Math.abs(Math.abs(last[i]) - Math.abs(before[i])) < 1e-4);
  // the frames before the blend are the take's own
  assert.deepEqual([...cut.data.subarray(0, 20 * nb * 7)], [...full.data.subarray(40 * nb * 7, 60 * nb * 7)]);
  // the file: the body's bones (no fingers or face), 7 numbers each a frame, and the gait's speed
  const f = clipFile(def, cut, { name: 'mocap_walk', speed: travelSpeed(solved, 40, 73, full.legScale), ground: 'lift' });
  assert.equal(f.bones.length, def.bones.filter((b) => BODY_BONE(b.name)).length);
  assert.ok(!f.bones.some((b) => /^(index|thumb)_|^jaw$|^eye_/.test(b)) && f.bones.includes('pelvis') && f.bones.includes('foot_l'));
  assert.equal(f.data.length, 34); assert.ok(f.data.every((fr) => fr.length === f.bones.length && fr.every((v) => v.length === 7)));
  assert.ok(f.speed > 0.4 && f.speed < 1.0, `speed ${f.speed}`);   // (the synthetic figure walks 0.7 m/s)
  // a stretch too near the start has no frames before it to ease into
  assert.equal(cutClip(full, nb, 3, 40, { loop: true }).blended, 3);
});

test('mocap: the model lab writes a clip for the build and refuses what isn\'t one', async () => {
  // (the route's checks, as the lab's and the desk's servers run them: retarget.js clipError)
  const ok = (c) => clipError(c) === null;
  const def = CHAR.classes.rifleman, full = retarget(def, synthSolved(60)), f = clipFile(def, cutClip(full, def.bones.length, 0, 30), { name: 'death_fwd' });
  assert.ok(ok(f));
  assert.ok(!ok({ ...f, name: '../x' }) && !ok({ ...f, name: 'Death' }) && !ok({ ...f, data: [f.data[0]] }) && !ok({ ...f, data: [[[0, 0, 0, NaN, 0, 0, 0]], ...f.data.slice(1)] }));
});

// ----- every camera's own video, refined with the heavy model (refine.js) -----
import { alignVideo } from '../tools/mocap/refine.js';

test('mocap: a camera\'s video is lined up with its live keypoints to the millisecond', () => {
  const take = synthTake({ cams: 1, seconds: 12, seed: 8, noise: 1.5 }), id = Object.keys(take.frames)[0], live = take.frames[id];
  const T = take.truth.cams[id], OFF = 3456.7;   // the desk's clock at the video's media time 0
  // the video: the same camera at its own frame times (not the live ones), its keypoints from the heavy model (a little
  // less noise), from 0.3 s in
  const vid = [];
  for (let m = 300; m < 11500; m += 1000 / 30 + ((m * 7919) % 13) / 13 - 0.5) {
    const P = bodyAt((OFF + m - 1000) / 1000), k = [];
    for (const X of P) { const c = add(mv3(T.R, X), T.t); k.push(Math.round(((T.f * c[0] / c[2] + T.cx) / T.w) * 1e4), Math.round(((T.f * c[1] / c[2] + T.cy) / T.h) * 1e4), 95); }
    vid.push({ m, k });
  }
  const a = alignVideo(live, vid, OFF + 180);   // (when recording began: a guess a few frames off)
  assert.ok(a && Math.abs(a.offset - OFF) < 3, `offset ${a?.offset} against ${OFF}`);
  assert.ok(a.n > 200);
  assert.equal(alignVideo(live, vid.map((f) => ({ ...f, k: null })), OFF), null, 'no keypoints in the video: nothing to line up');
});

test('mocap: phones and the desk hand in a take\'s videos, and the desk plays them back', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'mocap-'));
  const m = await createMocap({ port: 0, linkPort: 18450, stateDir: dir, log: () => {} });
  try {
    await (await get(m.port, '/api/link')).json();
    const token = m.link.token, lp = m.link.port, rec = 'rec-1700000000000', bytes = Buffer.alloc(200000, 7);
    const up = (path, body, type) => new Promise((resolve, reject) => {
      const r = https.request({ host: '127.0.0.1', port: lp, path, method: 'POST', rejectUnauthorized: false, agent: false, headers: { 'Content-Type': type } }, (res) => { let s = ''; res.on('data', (d) => { s += d; }); res.on('end', () => resolve({ status: res.statusCode, body: s })); });
      r.on('error', reject); r.end(body);
    });
    assert.equal((await up(`/link/video?token=nope&rec=${rec}&dev=ph1`, bytes, 'video/mp4')).status, 403);
    assert.equal((await up(`/link/video?token=${token}&rec=../x&dev=ph1`, bytes, 'video/mp4')).status, 400);
    assert.equal((await up(`/link/video?token=${token}&rec=${rec}&dev=ph1`, bytes, 'text/plain')).status, 415);
    assert.equal((await up(`/link/video?token=${token}&rec=${rec}&dev=ph1`, bytes, 'video/mp4')).status, 200);
    assert.equal((await get(m.port, `/api/video?rec=${rec}&cam=local:cam1`, { method: 'POST', headers: { 'Content-Type': 'video/webm' }, body: bytes.subarray(0, 1000) })).status, 200);
    const list = await (await get(m.port, `/api/videos?rec=${rec}`)).json();
    assert.deepEqual(list.map((v) => [v.cam, v.size]).sort(), [['local_cam1', 1000], ['phone_ph1', 200000]]);
    const whole = await get(m.port, `/api/video?rec=${rec}&cam=phone:ph1`);
    assert.equal(whole.headers.get('content-type'), 'video/mp4');
    assert.equal((await whole.arrayBuffer()).byteLength, 200000);
    const part = await get(m.port, `/api/video?rec=${rec}&cam=phone:ph1`, { headers: { Range: 'bytes=100-199' } });
    assert.equal(part.status, 206);
    assert.equal((await part.arrayBuffer()).byteLength, 100);
    assert.equal((await fetch(`http://127.0.0.1:${m.port}/api/video?rec=${rec}&cam=phone:ph1`)).status, 403, 'not without the desk\'s header');
  } finally {
    await m.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test('mocap: a planted foot stays where it stands, and the leg still reaches it', () => {
  // standing still, every keypoint wobbling 1.5 cm frame to frame as real ones do
  let seed = 3; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 0.052;   // (sd ~1.5 cm)
  const still = bodyAt(0.27);   // (both feet down)
  const solved = { rate: 30, frames: Array.from({ length: 90 }, () => ({ joints: still.map((p) => [p[0] + rnd(), p[1] + rnd() * 0.3, p[2] + rnd()]) })) };
  const J = characterSpace(solved), before = J.map((f) => [...f[27]]);
  const lens = J.map((f) => [norm(sub(f[25], f[23])), norm(sub(f[27], f[25]))]);
  const share = plantFeet(J, 30);
  assert.ok(share.l > 0.8 && share.r > 0.8, `planted ${JSON.stringify(share)}`);
  const spread = (pts) => { const xs = pts.map((p) => p[0]), zs = pts.map((p) => p[2]); return Math.max(...xs) - Math.min(...xs) + Math.max(...zs) - Math.min(...zs); };
  const mid = J.slice(10, 80).map((f) => f[27]);
  assert.ok(spread(mid) < 0.002, `the left ankle still wanders ${spread(mid)} m (it was ${spread(before.slice(10, 80))})`);
  // the thigh and shin keep their lengths (within the wobble's): the knee went with the ankle
  const l1 = lens.map((l) => l[0]).sort((a, b) => a - b)[45], l2 = lens.map((l) => l[1]).sort((a, b) => a - b)[45];
  for (const f of J.slice(10, 80)) { assert.ok(Math.abs(norm(sub(f[25], f[23])) - l1) < 1e-6); assert.ok(Math.abs(norm(sub(f[27], f[25])) - l2) < 0.002); }
  // retargeted with the feet planted: nothing broken
  const clip = retarget(CHAR.classes.rifleman, solved);
  assert.ok(!clip.data.some(Number.isNaN) && clip.planted.l > 0.8);
});

test('mocap: in place, the hips keep their sway about the spot', () => {
  const solved = synthSolved(150), J = characterSpace(solved), path = smoothPath(J, 30);
  // the path is the hips' own, smoothed: what's left is the sway, centimetres, not the walk's metres
  const left = J.map((f, i) => Math.hypot((f[23][0] + f[24][0]) / 2 - path[i][0], (f[23][2] + f[24][2]) / 2 - path[i][1]));
  assert.ok(Math.max(...left) < 0.25 && Math.max(...left) > 0.0001, `sway ${Math.max(...left)}`);
});

// ----- the lens's radial distortion -----
import { projectCam, undistort } from '../tools/mocap/calib.js';

test('mocap: a lens\'s distortion out and back, and its derivatives', () => {
  const c = { f: 950, cx: 640, cy: 360, k1: -0.21, k2: 0.06 };
  for (const xc of [[0.1, -0.2, 2], [-0.9, 0.4, 2.5], [0.01, 0.02, 3.1]]) {
    const [u, v] = projectCam(c, xc), [x, y] = undistort(c, u, v);
    assert.ok(Math.abs(x - xc[0] / xc[2]) < 1e-9 && Math.abs(y - xc[1] / xc[2]) < 1e-9, 'undistort undoes it');
    const J = projectCam(c, xc, true).J, h = 1e-6;
    for (let i = 0; i < 3; i++) {
      const p = [...xc]; p[i] += h;
      const [u2, v2] = projectCam(c, p);
      assert.ok(Math.abs((u2 - u) / h - J[0][i]) < 1e-2 && Math.abs((v2 - v) / h - J[1][i]) < 1e-2, `d/d${'xyz'[i]}`);
    }
  }
});

test('mocap: calibrates lenses that bend lines - and leaves a straight one straight', () => {
  const eff = (k1, k2, r) => 1 + k1 * r * r + k2 * r ** 4;
  const take = synthTake({ cams: 3, seconds: 15, seed: 7, distortion: [-0.18, 0.04] }), calib = calibrate(take, { offsets: false });
  for (const r of calib.report.cams) {
    const T = take.truth.cams[r.id];
    for (const rad of [0.3, 0.5]) assert.ok(Math.abs((eff(r.k1, r.k2, rad) - eff(T.k1, T.k2, rad)) * T.f * rad) < 3, `${r.id}: off ${((eff(r.k1, r.k2, rad) - eff(T.k1, T.k2, rad)) * T.f * rad).toFixed(1)} px at r ${rad}`);
    assert.ok(r.px < 1.5, `${r.id} fits to ${r.px} px`);
  }
  const res = against(take, solveTake(take, calib, { smooth: 0 }));
  assert.ok(res.err < 0.01, `median joint error ${res.err}`);
  const plain = calibrate(synthTake({ cams: 3, seconds: 15, seed: 1 }), { offsets: false });
  for (const r of plain.report.cams) assert.ok(Math.abs(r.k1) < 0.03 && Math.abs(r.k2) < 0.06, `${r.id}: k1 ${r.k1} k2 ${r.k2} on a pinhole camera`);
});

// ----- each frame fitted as a skeleton (fitskel.js) -----
import { kneeSides, kneeWrong, SKEL_BONES } from '../tools/mocap/fitskel.js';

test('mocap: a skeleton fit finds the joints one camera sees, and holds the bones to their lengths', () => {
  const take = synthTake({ cams: 3, seconds: 12, seed: 1, dropout: 0.3 }), calib = calibrate(take, { offsets: false });
  const plain = solveTake(take, calib, { smooth: 0, skeleton: false, gap: 0 }), fit = solveTake(take, calib, { smooth: 0, gap: 0 });
  const found = (s) => s.frames.reduce((a, f) => a + f.joints.filter(Boolean).length, 0) / (s.frames.length * 33);
  assert.ok(found(fit) > found(plain) + 0.15, `joints found ${found(plain)} -> ${found(fit)}`);
  assert.ok(fit.singles > 500 && fit.bones && Object.keys(fit.bones).length >= 20);
  // the bones: their lengths hold through the take
  const spread = (s) => median(SKEL_BONES.slice(4, 12).map(([a, b]) => { const l = s.frames.filter((f) => f.joints[a] && f.joints[b]).map((f) => norm(sub(f.joints[a], f.joints[b]))).sort((x, y) => x - y); return (l[Math.floor(l.length * 0.75)] - l[Math.floor(l.length * 0.25)]) / l[l.length >> 1]; }));
  assert.ok(spread(fit) < spread(plain) * 0.7, `bone spread ${spread(plain)} -> ${spread(fit)}`);
  // the joints: as good as before where two cameras saw them, and close where one did
  const r = against(take, fit);
  assert.ok(r.err < 0.012, `median joint error ${r.err}`);
  const ones = [];
  for (const f of fit.frames) { const P = bodyAt((f.d - 1000) / 1000); for (const j of f.single || []) if (f.joints[j]) ones.push(norm(sub(r.tf(f.joints[j]), P[j]))); }
  assert.ok(median(ones) < 0.02, `one-camera joints ${median(ones)} m off (median)`);
});

test('mocap: a knee bends one way', () => {
  // standing, the shin bent back (as knees do) and forward (as they don't), in the calibration's right-handed y-up world
  const J = []; J[23] = [0.1, 0.9, 0]; J[24] = [-0.1, 0.9, 0]; J[25] = [0.1, 0.48, 0.05];
  const back = [0.1, 0.1, -0.25], forward = [0.1, 0.1, 0.4];
  const sides = kneeSides([]);
  assert.deepEqual(sides, { 25: 1, 26: 1 });
  assert.equal(kneeWrong(J, 27, back, sides), 0);
  assert.ok(kneeWrong(J, 27, forward, sides) > 0);
});

test('mocap: every certificate it makes is one a phone can be served with', async () => {
  // (a serial starting with a zero byte is padded DER, which OpenSSL refuses: one in 256, and the phone page didn't open)
  const { makeCert } = await import('../tools/mocap/cert.js'), { X509Certificate } = await import('node:crypto');
  for (let i = 0; i < 300; i++) {
    const serial = new X509Certificate(makeCert(['192.168.1.20']).cert).serialNumber;
    assert.equal(serial.length, 24, serial);
    const first = parseInt(serial.slice(0, 2), 16);
    assert.ok(first >= 0x40 && first < 0x80, serial);
  }
});

test('mocap: the desk and phone pages get every module they import', async () => {
  // (the desk page failed whole - no QR code, no cameras - when a module it imports wasn't on the server's list)
  const { readFile: rf } = await import('node:fs/promises');
  const dir = new URL('../tools/mocap/', import.meta.url);
  const importsOf = async (file, seen = new Set()) => {
    if (seen.has(file)) return seen;
    seen.add(file);
    const src = await rf(new URL(file === 'qr.js' ? '../../fieldkit/client/qr.js' : file, dir), 'utf8');   // (the QR code's drawing is the engine's)
    for (const m of src.matchAll(/(?:import|from)\s*\(?\s*['"]\.\/([\w-]+\.js)['"]/g)) await importsOf(m[1], seen);
    for (const m of src.matchAll(/new Worker\('([\w-]+\.js)'/g)) await importsOf(m[1], seen);
    return seen;
  };
  const tmp = await mkdtemp(join(tmpdir(), 'mocap-'));
  const m = await createMocap({ port: 0, linkPort: 18451, stateDir: tmp, log: () => {} });
  try {
    for (const f of await importsOf('desk.js')) assert.equal((await fetch(`http://127.0.0.1:${m.port}/${f}`)).status, 200, `the desk can't load ${f}`);
    await (await get(m.port, '/api/link')).json();
    for (const f of await importsOf('cam.js')) assert.equal((await phone(m.link.port, `/${f}`)).status, 200, `the phone can't load ${f}`);
  } finally {
    await m.close();
    await rm(tmp, { recursive: true, force: true });
  }
});

// ----- a steadier calibration: bones held, each camera's lag, joints weighed, lenses remembered -----
import { learnLens, lensMemory } from '../tools/mocap/calib.js';

test('mocap: two cameras: with the bones held, the lens widths come out right', () => {
  for (const seed of [6, 9]) {
    const take = synthTake({ cams: 2, seconds: 15, seed }), c = calibrate(take, { offsets: false });
    for (const r of c.report.cams) assert.ok(Math.abs(r.f / take.truth.cams[r.id].f - 1) < 0.025, `seed ${seed} ${r.id}: f ${r.f.toFixed(0)} against ${take.truth.cams[r.id].f.toFixed(0)}`);
  }
});

test('mocap: a camera\'s lag behind the others is measured and taken out', () => {
  const take = synthTake({ cams: 3, seconds: 15, seed: 4, syncErr: 0 }), id = 'synth:1';
  for (const f of take.frames[id]) f.d += 40;   // (its frames 40 ms late, as a camera on a slower link)
  const c = calibrate(take);
  assert.ok(Math.abs(c.cams[id].dt + 40) < 5, `lag ${c.cams[id].dt} ms against -40`);
  for (const other of ['synth:0', 'synth:2']) assert.ok(Math.abs(c.cams[other].dt) < 5);
  assert.ok(against(take, solveTake(take, c, { smooth: 0 })).err < 0.01);
});

test('mocap: a noisier joint counts less', () => {
  const take = synthTake({ cams: 3, seconds: 10, seed: 3 });
  for (const fr of Object.values(take.frames)) for (const f of fr) { f.k[15 * 3] += Math.round((Math.random() - 0.5) * 120); f.k[15 * 3 + 1] += Math.round((Math.random() - 0.5) * 120); }   // (the left wrist: ~4 px more wobble)
  const c = calibrate(take, { offsets: false });
  assert.ok(c.jointW[15] < c.jointW[11] * 0.5, `wrist ${c.jointW[15]}, shoulder ${c.jointW[11]}`);
});

test('mocap: a camera\'s lens is remembered and holds the next calibration', () => {
  const cal = (f, created) => ({ created, cams: { a: { lens: 'Cam A', w: 1280, h: 720, f, k1: -0.05, k2: 0 } }, report: { cams: [{ id: 'a', guessed: false }] } });
  let mem = learnLens({}, cal(1000, 't1'));
  mem = learnLens(mem, cal(1040, 't2'));
  mem = learnLens(mem, { ...cal(500, 't3'), report: { cams: [{ id: 'a', guessed: true }] } });   // (a guess: not learnt)
  const m = lensMemory(mem)['Cam A'];
  assert.equal(m.n, 2); assert.ok(Math.abs(m.fw * 1280 - 1020) < 1e-6); assert.ok(m.sigma >= 0.02 && m.sigma <= 0.12);
  // a two-camera take whose lenses the memory knows (as earlier calibrations found them): held near them
  const take = synthTake({ cams: 2, seconds: 10, seed: 6 });
  for (const [id, c] of Object.entries(take.cams)) c.info = { cam: { label: `lens ${id}` } };
  const lenses = Object.fromEntries(Object.entries(take.truth.cams).map(([id, T]) => [`lens ${id}`, { fw: T.f / T.w, aspect: T.h / T.w, k1: 0, k2: 0, n: 3, sigma: 0.02 }]));
  const c = calibrate(take, { lenses, offsets: false });
  for (const r of c.report.cams) { assert.ok(Math.abs(r.f / take.truth.cams[r.id].f - 1) < 0.01, `${r.id}: ${r.f}`); assert.equal(r.remembered, 3); }
});

test('mocap: smoothing that follows each joint\'s speed beats a fixed cut-off', () => {
  const take = synthTake({ cams: 3, seconds: 10, seed: 2, noise: 6 }), calib = calibrate(take, { offsets: false });
  const fixed = against(take, solveTake(take, calib, { smooth: 8 })), adaptive = against(take, solveTake(take, calib));
  assert.ok(adaptive.err < fixed.err * 0.97, `median error ${fixed.err} (8 Hz) -> ${adaptive.err} (following speed)`);
});

// ----- the desk's Clip step: frames picked, left out and bridged; the soldier drawn over the performer -----
test('mocap: frames left out of a clip are bridged from the kept frames either side', () => {
  const def = CHAR.classes.rifleman, nb = def.bones.length, full = retarget(def, synthSolved(60)), S = nb * 7;
  const b = bridgeFrames(full, nb, [20, 21, 22, 0, 1, 59]);
  assert.equal(b.data.length, full.data.length);
  assert.deepEqual([...b.data.subarray(10 * S, 20 * S)], [...full.data.subarray(10 * S, 20 * S)], 'kept frames as they were');
  const pel = def.bones.findIndex((x) => x.name === 'pelvis'), at = (c, f, k) => c.data[f * S + pel * 7 + k];
  for (const k of [0, 1, 2]) {   // the pelvis's place straight between frame 19 and 23
    for (const [f, w] of [[20, 0.25], [21, 0.5], [22, 0.75]]) assert.ok(Math.abs(at(b, f, k) - (at(full, 19, k) + (at(full, 23, k) - at(full, 19, k)) * w)) < 1e-5);
  }
  const near = (x, y) => x.every((v, i) => Math.abs(v - y[i]) < 1e-5);
  assert.ok(near(b.data.subarray(0, S), full.data.subarray(2 * S, 3 * S)), 'a run at the start holds the first kept frame');
  assert.ok(near(b.data.subarray(59 * S, 60 * S), full.data.subarray(58 * S, 59 * S)), 'and at the end the last');
  for (let i = 0; i < b.data.length; i += 7) assert.ok(Math.abs(Math.hypot(b.data[i + 3], b.data[i + 4], b.data[i + 5], b.data[i + 6]) - 1) < 1e-4, 'turns stay unit');
  assert.equal(full.data[20 * S + 3], retarget(def, synthSolved(60)).data[20 * S + 3], 'the clip given is left alone');
});

test('mocap: a glitch frame and a frame with the body unseen are flagged', () => {
  const def = CHAR.classes.rifleman, solved = synthSolved(90);
  const f40 = solved.frames[40].joints;   // the arms thrown up for a frame
  for (const [w, s] of [[15, 11], [16, 12], [13, 11], [14, 12]]) f40[w] = add(f40[s], [0, 0.6, 0]);
  solved.frames[60].joints = solved.frames[60].joints.map((p, j) => (j > 24 ? null : p));   // the legs unseen
  const q = frameQuality(solved, retarget(def, solved), def);
  assert.equal(q.length, 90);
  assert.ok(q[40].step > 30, `glitch: ${q[40].step.toFixed(1)}°`);
  assert.ok(q[30].step < 15 && q[30].found === 1, `a plain frame: ${q[30].step.toFixed(1)}°`);
  assert.ok(q[60].found < 0.75, `legs unseen: ${q[60].found}`);
});

test('mocap: the soldier is drawn over the performer, in place or not', () => {
  const def = CHAR.classes.medic, solved = synthSolved(120), th = 1.1, c = Math.cos(th), s = Math.sin(th);
  for (const f of solved.frames) f.joints = f.joints.map((p) => (p ? [c * p[0] - s * p[2] + 0.7, p[1], s * p[0] + c * p[2] - 1.3] : null));   // (off the origin, turned)
  for (const inPlace of [false, true]) {
    const clip = retarget(def, solved, { inPlace, plant: false }), roots = worldOfClip(solved, clip, { inPlace });
    let worst = 0;
    for (let f = 0; f < 120; f += 9) {
      const W = posed(def, clip, f), R = roots[f];
      const h = scale(add(at(W, def, 'thigh_l'), at(W, def, 'thigh_r')), 0.5), w = [R[0] * h[0] + R[8] * h[2] + R[12], h[1], R[2] * h[0] + R[10] * h[2] + R[14]];
      const p = scale(add(solved.frames[f].joints[23], solved.frames[f].joints[24]), 0.5);
      worst = Math.max(worst, Math.hypot(w[0] - p[0], w[2] - p[2]));
    }
    assert.ok(worst < 0.12, `${inPlace ? 'in place' : 'travelling'}: hips ${worst.toFixed(3)} m off the performer's along the ground`);
  }
});

test('mocap: the desk serves the soldiers and a take in 3D, and writes a clip for the build', async () => {
  const take = synthTake({ cams: 3, seconds: 4, seed: 5 }), calib = calibrate(take, { offsets: false });
  const dir = await mkdtemp(join(tmpdir(), 'mocap-')), clips = join(dir, 'clips');
  const m = await createMocap({ port: 0, linkPort: 18452, stateDir: dir, clipsDir: clips, log: () => {} });
  try {
    const post = (path, body) => get(m.port, path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    assert.equal((await fetch(`http://127.0.0.1:${m.port}/models/characters.json`)).status, 200);
    assert.equal((await fetch(`http://127.0.0.1:${m.port}/models/rifleman_albedo_1k.webp`)).status, 200);
    for (const bad of ['/models/../server.js', '/models/models.json', '/models/%2e%2e/package.json']) assert.equal((await fetch(`http://127.0.0.1:${m.port}${bad}`)).status, 404, bad);
    await post('/api/calib', { calib });
    const r = await (await post('/api/take', take)).json();
    assert.ok((await (await get(m.port, '/api/takes')).json())[0].has3d);
    const solved = await (await get(m.port, `/api/take3d?name=${r.name}`)).json();
    assert.ok(solved.frames.length > 60);
    assert.equal((await get(m.port, '/api/take3d?name=../calib.json')).status, 400);
    const def = CHAR.classes.rifleman, file = clipFile(def, cutClip(retarget(def, synthSolved(40)), def.bones.length, 2, 30), { name: 'mocap_test' });
    assert.equal((await post('/api/clip', { ...file, name: '../evil' })).status, 400);
    const w = await (await post('/api/clip', file)).json();
    assert.ok(w.ok && !w.replaced, JSON.stringify(w));
    assert.ok((await (await post('/api/clip', file)).json()).replaced);
    const { readFile: rf } = await import('node:fs/promises');
    assert.equal(JSON.parse(await rf(join(clips, 'mocap_test.json'), 'utf8')).data.length, 29);
  } finally {
    await m.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test('mocap: a short gap in a joint is filled close to where it was, and the hands are steadier', () => {
  const take = synthTake({ cams: 3, seconds: 12, seed: 4, dropout: 0.3 }), calib = calibrate(take, { offsets: false });
  const open = solveTake(take, calib, { gap: 0, tips: null }), fit = solveTake(take, calib);
  assert.ok(fit.filled > 100, `filled ${fit.filled}`);
  const r = against(take, fit), errs = [];
  for (const f of fit.frames) { const P = bodyAt((f.d - 1000) / 1000); for (const j of f.filled || []) errs.push(norm(sub(r.tf(f.joints[j]), P[j]))); }
  assert.ok(median(errs) < 0.04, `filled joints ${median(errs)} m off (median)`);
  assert.ok(r.err < 0.012, `median joint error ${r.err}`);
  // the hand's knuckles about the wrist turn less from frame to frame
  const turn = (s) => { const a = []; for (let i = 1; i < s.frames.length; i++) { const p = s.frames[i - 1].joints, q = s.frames[i].joints; if (p[15] && p[19] && q[15] && q[19]) { const u = sub(p[19], p[15]), v = sub(q[19], q[15]); a.push(Math.acos(Math.min(1, dot(u, v) / (norm(u) * norm(v))))); } } return median(a); };
  assert.ok(turn(fit) < turn(open) * 0.85, `hand turn a frame ${turn(open)} -> ${turn(fit)}`);
});
