// How a soldier holds a long gun (CARRY and SHOULDER in public/js/models.js): with nothing to shoot at, across the front
// of his vest, not through it, standing or running; aimed, the butt in the shoulder and the sight before his eye. The game's own animation, hold and arm IK, run here on the model files: the weapon's every
// corner against the front of the soldier's trunk. (At the low ready a quarter of the rifle had been inside the Vael
// rifleman's chest, up to 20 cm deep.)
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { readModels, floatsOf } from '../tools/blender/model-packs.js';

const root = fileURLToPath(new URL('..', import.meta.url)).replace(/\/$/, '');
registerHooks({ resolve: (s, c, next) => next(/^\/(fieldkit|shared)\//.test(s) ? pathToFileURL(root + s).href : s, c) });   // (the browser's absolute imports)
const buf = (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.length);
globalThis.window ??= globalThis;
globalThis.createImageBitmap ??= async () => ({});
const realFetch = globalThis.fetch;
globalThis.fetch = async (u) => { const b = readFileSync(root + '/public' + u); return { ok: true, json: async () => JSON.parse(b), arrayBuffer: async () => buf(b), blob: async () => ({}) }; };
const C = await import('../public/js/characters.js'), M = await import('../public/js/models.js'), R = await import('../public/js/renderer.js');
const { PRIMARIES } = await import('../shared/constants.js');
let seed = 1;
const random = Math.random;
test.before(() => { Math.random = () => (seed = (seed * 48271) % 2147483647) / 2147483647; });   // (each soldier's own sway: the same every run)
test.after(() => { Math.random = random; });
const chars = await C.loadCharacters('/models/');
globalThis.fetch = realFetch;

const packs = readModels(root + '/public/models'), names = {};
{ let id = R.SHAPE_COUNT; for (const n of Object.keys(packs.meshes)) { R.MESH[n] = id; names[id++] = n; } M.meshesChanged(); }
const corners = {};
const cornersOf = (n) => (corners[n] ||= new Float32Array(buf(packs.data(n).v))), stepOf = (n) => floatsOf(packs.meshes[n]);   // (7 floats a vertex: position, normal, occlusion; 9 with a place on a sheet)

// a soldier of class `cls` posed as drawSoldier does, a sixtieth of a second on
const soldier = (cls) => ({ cls, def: chars.classes[cls], rig: new C.Rig(chars.classes[cls], chars), st: { posePhase: 0.3 }, aim: new Float32Array(16), w: new M.ShapeWriter([600, 200, 200, 200, 200], 64) });
function step(S, o) {
  const { rig, st } = S, dt = o.dt || 1 / 60, yaw = o.yaw || 0, speed = o.speed || 0, sprint = speed > 6.6 && !o.ads, crouch = !!o.crouch;
  C.animate(rig, { x: 0, y: 0, z: 0, yaw, pitch: 0, speed, vx: 0, vz: -speed, vy: 0, crouch, sprint, ads: !!o.ads, dead: 0, cheek: M.SHOULDER.cheek, blade: M.holdBlade(0.26, st.carry || 0, st.aimT || 0, Math.max(st.crouchT || 0, Math.min(1, st.v || 0))), recoil: 0, act: 0, id: 1, faceId: 1 }, st, dt);
  const L = C.boneMat(rig, 'upperarm_l'), r = C.boneMat(rig, 'upperarm_r'), low = st.life.low;
  st.runT = (st.runT || 0) + ((sprint ? 1 : 0) - (st.runT || 0)) * Math.min(1, dt * 8);
  st.carry = M.carryOf(o.reloadP >= 0 ? 0 : low, st.crouchT || 0, st.carry || 0, dt, st.os?.c === 'brake');
  M.holdFrame(S.aim, { mx: (L[12] + r[12]) / 2, my: (L[13] + r[13]) / 2, mz: (L[14] + r[14]) / 2, yaw, pitch: 0, recoil: 0, aimT: st.aimT || 0, runT: st.runT, crouchT: st.crouchT || 0, off: 0, dip: 0, life: st.life, low: low * (1 - st.runT), carry: st.carry });
  S.w.reset();
  S.hw = M.writeHeldWeapon(S.w, S.aim, { weapon: 0, prim: o.prim || 0, att: 0, reloadP: o.reloadP ?? -1, tool: -1, carry: st.carry, pace: M.carryPace(st.v || 0), aimT: st.aimT || 0, crouchT: st.crouchT || 0 });
  C.armIK(rig, S.hw.grip, S.hw.fore, S.hw.wristR, S.hw.wristL, S.hw.frames);
}
const bone = (S, n) => { const m = C.boneMat(S.rig, n); return [m[12], m[13], m[14]]; };
const apart = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

// the front of his trunk (he faces -z): the furthest-forward point of it over a 6 mm grid across and up
const CELL = 0.006, NX = 160, NY = 320;
function trunkFront(S) {
  const l = S.def.lods[0], V = new DataView(l.verts.buffer, l.verts.byteOffset, l.verts.length), n = l.verts.length / 32, P = new Float32Array(n * 3), arm = new Uint8Array(n);
  const skin = S.def.bones.map((b, i) => { const o = new Float32Array(16), W = S.rig.world[i], I = b.invBind; for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += W[k * 4 + r] * I[c * 4 + k]; return o; });
  for (let i = 0; i < n; i++) {
    const at = i * 32, p = [0, 4, 8].map((k) => V.getFloat32(at + k, true)); let best = 0;
    for (let k = 0; k < 4; k++) {
      const w = V.getUint8(at + 28 + k) / 255, m = skin[V.getUint8(at + 24 + k)];
      if (w > best) { best = w; arm[i] = /^(upperarm|lowerarm|hand|index|middle|ring|pinky|thumb)/.test(S.def.bones[V.getUint8(at + 24 + k)].name) ? 1 : 0; }
      if (w) for (let r = 0; r < 3; r++) P[i * 3 + r] += w * (m[r] * p[0] + m[4 + r] * p[1] + m[8 + r] * p[2] + m[12 + r]);
    }
  }
  const front = new Float32Array(NX * NY).fill(Infinity);
  for (let t = 0; t < l.idx.length; t += 3) {
    const q = [l.idx[t], l.idx[t + 1], l.idx[t + 2]]; if (q.some((i) => arm[i])) continue;
    const X = q.map((i) => P[i * 3] / CELL + NX / 2), Y = q.map((i) => P[i * 3 + 1] / CELL), Z = q.map((i) => P[i * 3 + 2]), D = (Y[1] - Y[2]) * (X[0] - X[2]) + (X[2] - X[1]) * (Y[0] - Y[2]);
    if (Math.abs(D) < 1e-6) continue;
    for (let y = Math.max(0, Math.floor(Math.min(...Y))); y <= Math.min(NY - 1, Math.ceil(Math.max(...Y))); y++) for (let x = Math.max(0, Math.floor(Math.min(...X))); x <= Math.min(NX - 1, Math.ceil(Math.max(...X))); x++) {
      const u = ((Y[1] - Y[2]) * (x - X[2]) + (X[2] - X[1]) * (y - Y[2])) / D, v = ((Y[2] - Y[0]) * (x - X[2]) + (X[0] - X[2]) * (y - Y[2])) / D;
      if (u >= -0.01 && v >= -0.01 && u + v <= 1.01) front[y * NX + x] = Math.min(front[y * NX + x], u * Z[0] + v * Z[1] + (1 - u - v) * Z[2]);
    }
  }
  return front;
}
// how deep the weapon's deepest corner lies behind it, metres
function inside(S) {
  const front = trunkFront(S); let deep = 0;
  S.w.buckets.forEach((b, k) => {
    const V = names[k] && cornersOf(names[k]), F = V && stepOf(names[k]); if (!V) return;
    for (let q = 0; q < b.n; q++) for (let i = 0, s = q * R.BOX_STRIDE, d = b.data; i < V.length; i += F) {
      const at = (r) => d[s + r] * V[i] + d[s + 4 + r] * V[i + 1] + d[s + 8 + r] * V[i + 2] + d[s + 12 + r], x = Math.round(at(0) / CELL + NX / 2), y = Math.round(at(1) / CELL);
      if (x >= 0 && y >= 0 && x < NX && y < NY && front[y * NX + x] < Infinity) deep = Math.max(deep, at(2) - front[y * NX + x]);
    }
  });
  return deep;
}
const stand = (cls, o, secs = 2.5) => { const S = soldier(cls); for (let i = 0; i < secs * 60; i++) step(S, o); return S; };

test('carried, a long gun hangs clear of every class\'s chest, both hands on it and the wrists easy', () => {
  for (const [cls, o] of [...Object.keys(chars.classes).map((c) => [c, {}]), ['rifleman', { speed: 1.5 }], ...PRIMARIES.slice(1).map((_, i) => ['rifleman', { prim: i + 1 }])]) {
    const S = stand(cls, o), what = `${cls} ${PRIMARIES[o.prim || 0].id}${o.speed ? ' walking' : ''}`, d = inside(S);
    assert.ok(S.st.carry > 0.95, `${what}: carried (${S.st.carry.toFixed(2)})`);
    assert.ok(d < 0.015, `${what}: ${(d * 1000).toFixed(0)} mm into the chest`);
    for (const [side, w] of [['r', S.hw.wristR], ['l', S.hw.wristL]]) assert.ok(apart(bone(S, 'hand_' + side), w) < 0.01, `${what}: the ${side} hand off the gun`);
    // the stock up by the right shoulder, the muzzle down past the left hip (he faces -z, his right +x)
    const g = S.hw.gun; assert.ok(g[8] > 0.4 && g[9] > 0.45, `${what}: across the body, muzzle down`);
  }
});

test('jogging and sprinting it rides clear of the chest and the knees all through the stride', () => {
  for (const cls of ['rifleman', 'medic', 'engineer', 'rifleman_k']) for (const speed of [3, 5, 7.6]) {
    const S = stand(cls, { speed });
    for (let k = 0; k < 10; k++) { for (let i = 0; i < 4; i++) step(S, { speed }); const d = inside(S); assert.ok(d < 0.025, `${cls} at ${speed} m/s: ${(d * 1000).toFixed(0)} mm in`); }
  }
});

test('aimed, the butt is in the shoulder and no deeper, both hands on the gun, the sight before the eye', () => {
  for (const cls of Object.keys(chars.classes)) for (const o of [{ ads: true }, { ads: true, crouch: true }, { ads: true, speed: 1.5 }, { crouch: true }]) {
    const S = stand(cls, o), what = `${cls} ${JSON.stringify(o)}`, d = inside(S);
    assert.ok(d < 0.08, `${what}: ${(d * 1000).toFixed(0)} mm in`);   // (pressed into cloth and webbing; it had been 150-200, half the stock)
    for (const [side, w] of [['r', S.hw.wristR], ['l', S.hw.wristL]]) assert.ok(apart(bone(S, 'hand_' + side), w) < 0.01, `${what}: the ${side} hand off the gun`);
    if (!o.ads) continue;
    const g = S.hw.gun, eye = bone(S, 'eye_r'), up = 0.095;   // (the sight: 9.5 cm over the bore)
    assert.ok(Math.abs(g[12] + g[4] * up - eye[0]) < 0.09 && Math.abs(g[13] + g[5] * up - eye[1]) < 0.07, `${what}: the sight ${((g[12] + g[4] * up - eye[0]) * 100).toFixed(0)} / ${((g[13] + g[5] * up - eye[1]) * 100).toFixed(0)} cm off the eye`);
    assert.ok(Math.abs(g[8]) < 0.1, `${what}: pointed where he faces`);
  }
});

test('standing to fire he stands as a right-handed shooter: the left foot ahead, the hips and shoulders turned to his right', () => {
  const deg = (x) => x * 180 / Math.PI, turned = (l, r) => deg(Math.atan2(r[2] - l[2], r[0] - l[0]));   // (+ to his right)
  for (const cls of Object.keys(chars.classes)) {
    const S = stand(cls, { ads: true }), b = (n) => bone(S, n), toe = (s) => { const f = b('foot_' + s), q = b('ball_' + s); return deg(Math.atan2(q[0] - f[0], f[2] - q[2])); };
    const hips = turned(b('thigh_l'), b('thigh_r')), shoulders = turned(b('upperarm_l'), b('upperarm_r'));
    assert.ok(hips > 15 && hips < 40, `${cls}: hips ${hips.toFixed(0)}`);   // (they had been turned 22 to his left)
    assert.ok(shoulders > 35 && shoulders < 70, `${cls}: shoulders ${shoulders.toFixed(0)}`);
    assert.ok(b('foot_r')[2] - b('foot_l')[2] > 0.3, `${cls}: the left foot ahead`);
    assert.ok(Math.abs(toe('l')) < 15 && toe('r') > 30 && toe('r') < 65, `${cls}: toes ${toe('l').toFixed(0)}, ${toe('r').toFixed(0)}`);
  }
});

test('it comes up to the shoulder to aim at once, and goes down and comes back without a joint jumping', () => {
  for (const cls of ['rifleman', 'medic', 'engineer']) for (const [a, b, most] of [[{}, { ads: true }, 0.06], [{ ads: true }, {}, 0.06], [{}, { crouch: true }, 0.06], [{ crouch: true }, { crouch: true, ads: true }, 0.06], [{ speed: 5 }, {}, 0.1]]) {   // (stopping from a jog: the braking step's own jolt)
    const S = stand(cls, a); let last = null, jump = 0;
    for (let i = 0; i < 130; i++) {
      step(S, b);
      const now = ['hand_l', 'hand_r', 'lowerarm_l', 'lowerarm_r'].map((n) => bone(S, n));
      if (last) now.forEach((p, k) => { jump = Math.max(jump, apart(p, last[k])); });
      last = now;
      if (b.ads && i === 20) assert.ok(S.st.carry < 0.05, `${cls}: at the shoulder in a third of a second`);
    }
    assert.ok(jump < most, `${cls} ${JSON.stringify(a)} -> ${JSON.stringify(b)}: ${(jump * 1000).toFixed(0)} mm in a frame`);
  }
});

test('a reload starts from the hold he is in and ends in it: the gun and the hands never snap to another', () => {
  for (const from of [{}, { ads: true }]) {
    const S = stand('rifleman', from); let last = null, jump = 0;
    for (let i = 0; i < 160; i++) {   // (2.1 s of it, then half a second after)
      step(S, i < 126 ? { reloadP: i / 126 } : {});
      const g = S.hw.gun, now = [[g[12], g[13], g[14]], bone(S, 'hand_l'), bone(S, 'hand_r')];
      if (last) now.forEach((p, k) => { jump = Math.max(jump, apart(p, last[k])); });
      last = now;
    }
    assert.ok(jump < 0.075, `${(jump * 1000).toFixed(0)} mm in a frame`);   // (the keys' own quickest move of the left hand: 62)
  }
});

test('posed a few times a second, as a phone or tablet poses those far off or out of view, the gun stays in his hands', () => {
  // (a weapon's sway is a spring; stepped at 3 poses a second it blew up within a second: the gun and the arms on it spun,
  // then were gone - seen on an iPad at the lightest CPU level)
  const at = (S, yaw) => { const g = S.hw.gun, s = Math.sin(yaw), c = Math.cos(yaw), x = -g[8], z = -g[10]; return [x * c - z * s, -g[9], x * s + z * c]; };   // (the way the muzzle points, from him)
  for (const cls of ['rifleman', 'medic_k']) for (const o of [{}, { speed: 3 }, { ads: true }, { crouch: true }]) {
    const turn = (t) => Math.sin(t * 0.9) * 1.2 + Math.sin(t * 2.3) * 0.4;
    for (const hz of [7.5, 5, 4.2, 3, 2.5]) {
      const S = soldier(cls), T = soldier(cls), dt = 1 / hz, what = `${cls} ${JSON.stringify(o)} at ${hz} a second`;
      for (let t = 0, u = 0, k = 0; t < 14; k++) {
        t += dt; step(S, { ...o, dt, yaw: turn(t) });
        const a = at(S, turn(t)), hands = [apart(bone(S, 'hand_r'), S.hw.wristR), apart(bone(S, 'hand_l'), S.hw.wristL)];   // (read now: the next soldier's gun is written over his)
        while (u < t - 1e-6) { const h = Math.min(1 / 60, t - u); u += h; step(T, { ...o, dt: h, yaw: turn(u) }); }
        const L = S.st.life; assert.ok(Math.abs(L.wy) < 0.25 && Math.abs(L.wp) < 0.15, `${what}: the sway ${L.wy.toFixed(2)}, ${L.wp.toFixed(2)} rad after ${t.toFixed(1)} s`);
        if (t < 3) continue;
        const b = at(T, turn(t)), off = Math.acos(Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])) * 180 / Math.PI; assert.ok(off < 20, `${what}: the gun ${off.toFixed(0)} degrees off how it's held at 60 a second`);
        assert.ok(Math.max(...hands) < 0.01, `${what}: a hand ${(Math.max(...hands) * 100).toFixed(1)} cm off the gun`);
      }
    }
  }
});
