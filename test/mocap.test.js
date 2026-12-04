// The motion capture tool (tools/mocap): the clock estimate, and the phone link's pairing and signalling.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import https from 'node:https';
import { ClockSync } from '../tools/mocap/clock.js';
import { createMocap } from '../tools/mocap/server.js';
import { qrMatrix } from '../tools/mocap/qr.js';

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
    const calib = calibrate(take, { height: 1.75 });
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
  const dir = await mkdtemp(join(tmpdir(), 'mocap-'));
  const m = await createMocap({ port: 0, linkPort: 18449, stateDir: dir, log: () => {} });
  try {
    const post = (path, body) => get(m.port, path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    assert.equal((await get(m.port, '/api/calib')).status, 204);
    assert.equal((await post('/api/calib', { calib: { cams: { a: { R: [1] } } } })).status, 400);
    const take = synthTake({ cams: 3, seconds: 8, seed: 3 });
    const calib = calibrate(take);
    assert.equal((await post('/api/calib', { calib })).status, 200);
    assert.equal((await (await get(m.port, '/api/calib')).json()).ref, calib.ref);
    const r = await (await post('/api/take', take)).json();
    assert.ok(r.solved && r.solved.joints > 0.9, JSON.stringify(r.solved));
    const list = await (await get(m.port, '/api/takes')).json();
    assert.deepEqual(list.map((t) => t.name), [r.name]);
    assert.equal((await get(m.port, '/api/take?name=../link.json')).status, 400);
    assert.equal((await (await get(m.port, `/api/take?name=${r.name}`)).json()).synthetic, true);
    assert.equal((await post('/api/calib', { calib: null })).status, 200);
    assert.equal((await get(m.port, '/api/calib')).status, 204);
  } finally {
    await m.close();
    await rm(dir, { recursive: true, force: true });
  }
});
