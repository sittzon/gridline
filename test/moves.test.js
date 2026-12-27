// Vault, mantle and slide (shared/sim.js, MOVE; docs/aaa-plan.md 1d) on a small flat test map: a jump at a low wall
// goes over it or up onto it, a tall wall is only a wall, crouching from a sprint slides, and a client predicting the
// same inputs from the state the server sends agrees with the server to the micrometre.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPlayerState, stepPlayer, copyPlayerState, playerHeight, FENCE } from '../shared/sim.js';
import { Writer, Reader, writeSelf, readSelf, quantizeInput } from '../shared/protocol.js';
import { BTN, MOVE, DT, PLAYER } from '../shared/constants.js';

const G0 = 5;   // the ground's height (above the waterline)
function flatMap(boxes) {
  boxes.forEach((b, i) => { b.id = i; });
  return {
    boxes, fences: [], posts: [], wires: [], ammo: [], frames: [], playBound: 180, hardBound: 190,
    heightAt: () => G0, solidAt: () => G0,
    queryBoxes(x0, y0, z0, x1, y1, z1, out) {
      out.length = 0;
      for (const b of boxes) if (b.min[0] < x1 && b.max[0] > x0 && b.min[1] < y1 && b.max[1] > y0 && b.min[2] < z1 && b.max[2] > z0) out.push(b);
      return out;
    },
  };
}
// a wall across the way north (-z) at z = -2 .. -2 - depth, `h` high
const wall = (h, depth = 0.3, x = 0) => ({ min: [x - 3, G0, -2 - depth], max: [x + 3, G0 + h, -2], kind: 0 });
function soldier() {
  const s = createPlayerState();
  Object.assign(s, { alive: 1, x: 0, y: G0, z: 0, yaw: 0, onGround: 1 });   // yaw 0 faces -z
  return s;
}
const input = (buttons, mz = 1) => quantizeInput({ buttons, yaw: 0, pitch: 0, mx: 0, mz, weapon: 0 });
function run(s, map, steps, buttons, mz = 1) {
  const evs = [];
  for (let i = 0; i < steps; i++) evs.push(stepPlayer(s, input(typeof buttons === 'function' ? buttons(i) : buttons, mz), map, DT));
  return evs;
}

test('vault: a jump at a waist-high wall goes over it and lands on the far side, still moving', () => {
  const map = flatMap([wall(1.0)]), s = soldier();
  run(s, map, 20, 0);   // walk up to it
  let started = false, peak = -Infinity;
  for (let i = 0; i < 120 && !(started && !s.mv); i++) {
    stepPlayer(s, input(started ? 0 : BTN.JUMP), map, DT);
    if (s.mv === MOVE.VAULT) { started = true; peak = Math.max(peak, s.y); assert.equal(playerHeight(s), PLAYER.crouchHeight); }
  }
  assert.ok(started, 'vaulted');
  assert.ok(peak > G0 + 1.0, `the feet cleared the top (peak ${peak.toFixed(2)})`);
  assert.ok(s.z < -2.3 - PLAYER.radius, `landed past the wall (z ${s.z.toFixed(2)})`);
  assert.equal(s.mv, 0); assert.ok(Math.abs(s.y - G0) < 1e-6, 'on the ground');
});

test('vault: a jump at a fence vaults it (its rails are no box) and lands on the far side; not along it or broken down', () => {
  const fenced = (f, alive = 1) => { const map = flatMap([]); map.alive = [alive]; map.fences = [{ y: G0, boxId: 0, ...f }]; return map; };
  const map = fenced({ x: 0, z: -2, ux: 1, uz: 0 }), s = soldier();
  run(s, map, 20, 0);   // walk up to it: the rails stop him
  assert.ok(s.z > -2 + PLAYER.radius, `stopped at the fence (z ${s.z.toFixed(2)})`);
  let started = false, peak = -Infinity;
  for (let i = 0; i < 120 && !(started && !s.mv); i++) {
    stepPlayer(s, input(started ? 0 : BTN.JUMP), map, DT);
    if (s.mv === MOVE.VAULT) { started = true; peak = Math.max(peak, s.y); }
  }
  assert.ok(started, 'vaulted');
  assert.ok(peak > G0 + FENCE.top, `the feet cleared the rail (peak ${peak.toFixed(2)})`);
  assert.ok(s.z < -2 - PLAYER.radius - FENCE.thick, `landed past the fence (z ${s.z.toFixed(2)})`);
  assert.equal(s.mv, 0); assert.ok(Math.abs(s.y - G0) < 1e-6, 'on the ground');
  // heading along a fence beside him, or at one a vehicle broke down: a plain jump
  for (const m of [fenced({ x: 0.45, z: -2, ux: 0, uz: 1 }), fenced({ x: 0, z: -2, ux: 1, uz: 0 }, 0)]) {
    const t = soldier();
    run(t, m, 10, 0);
    const evs = run(t, m, 2, BTN.JUMP);
    assert.ok(evs.some((e) => e.jumped) && !evs.some((e) => e.climbed) && t.mv === 0, 'jumped, no vault');
  }
});

test('mantle: a jump at a chest-high block with room on top climbs onto it', () => {
  const map = flatMap([wall(1.6, 3)]), s = soldier();
  run(s, map, 20, 0);
  let kind = 0;
  for (let i = 0; i < 150 && !(kind && !s.mv); i++) { stepPlayer(s, input(BTN.JUMP), map, DT); kind ||= s.mv; }
  assert.equal(kind, MOVE.MANTLE);
  assert.ok(Math.abs(s.y - (G0 + 1.6)) < 1e-6, `standing on top (y ${s.y.toFixed(2)})`);
  assert.ok(s.z < -2, 'over its edge');
});

test('no vault or mantle at a wall too tall, without moving forward, or crouched', () => {
  for (const [h, mz, crouch] of [[2.4, 1, 0], [1.0, 0, 0], [1.0, 1, 1]]) {
    const map = flatMap([wall(h)]), s = soldier();
    run(s, map, 20, 0);
    s.vx = s.vz = 0;
    const evs = run(s, map, 30, BTN.JUMP | (crouch ? BTN.CROUCH : 0), mz);
    assert.ok(evs.every(() => true) && s.mv === 0 && s.z > -2, `h ${h}, mz ${mz}, crouch ${crouch}: stayed this side`);
  }
});

test('slide: crouching from a sprint slides on, slowing, then crouch-walks', () => {
  const map = flatMap([]), s = soldier();
  run(s, map, 60, BTN.SPRINT);
  const v0 = Math.hypot(s.vx, s.vz);
  assert.ok(v0 > MOVE.slideMin, `sprinting (${v0.toFixed(2)} m/s)`);
  const evs = run(s, map, 1, BTN.SPRINT | BTN.CROUCH);
  assert.ok(evs[0].slid && s.mv === MOVE.SLIDE && s.crouch === 1);
  const z0 = s.z;
  run(s, map, Math.round(MOVE.slideDur / DT) + 2, BTN.SPRINT | BTN.CROUCH);
  assert.equal(s.mv, 0, 'over');
  assert.ok(z0 - s.z > 4.5, `slid ${(z0 - s.z).toFixed(2)} m`);
  run(s, map, 30, BTN.CROUCH);
  assert.ok(Math.abs(Math.hypot(s.vx, s.vz) - PLAYER.crouchSpeed) < 0.05, 'crouch-walking after');
});

test('a slide into a wall stops; letting go of crouch ends it', () => {
  const map = flatMap([wall(2.5)]), s = soldier();
  s.z = 6;
  run(s, map, 40, BTN.SPRINT);
  run(s, map, 1, BTN.SPRINT | BTN.CROUCH);
  assert.equal(s.mv, MOVE.SLIDE);
  run(s, map, 40, BTN.SPRINT | BTN.CROUCH);
  assert.equal(s.mv, 0, 'stopped at the wall');
  assert.ok(s.z > -2 + PLAYER.radius - 0.01 && s.mvT < MOVE.slideDur - 0.1, `ended early, against it (z ${s.z.toFixed(2)}, ${s.mvT.toFixed(2)} s)`);
  const open = flatMap([]), t = soldier(); run(t, open, 60, BTN.SPRINT); run(t, open, 2, BTN.SPRINT | BTN.CROUCH);
  assert.equal(t.mv, MOVE.SLIDE); run(t, open, 1, BTN.SPRINT); assert.equal(t.mv, 0);
});

test('prediction: a client picking up mid-move from the state the server sends follows the server exactly', () => {
  for (const [boxes, btn] of [[[wall(1.0)], BTN.JUMP], [[wall(1.6, 3)], BTN.JUMP], [[], (i) => (i < 40 ? BTN.SPRINT : BTN.SPRINT | BTN.CROUCH)]]) {
    const map = flatMap(boxes), srv = soldier();
    const btnAt = typeof btn === 'function' ? btn : (i) => (i < 20 ? 0 : btn);
    let cli = null;
    for (let i = 0; i < 90; i++) {
      stepPlayer(srv, input(btnAt(i)), map, DT);
      if (srv.mv && !cli) {   // the snapshot: the server's state through the wire, then both run on
        const w = new Writer(); writeSelf(w, srv, 100, 0);
        cli = createPlayerState(); readSelf(new Reader(w.bytes()), cli);
        for (const k of ['yaw', 'pitch']) cli[k] = srv[k];
        continue;
      }
      if (cli) {
        stepPlayer(cli, input(btnAt(i)), map, DT);
        for (const k of ['x', 'y', 'z', 'mv', 'mvT']) assert.ok(Math.abs(cli[k] - srv[k]) < 1e-5, `${k} at step ${i}: ${cli[k]} vs ${srv[k]}`);
      }
    }
    assert.ok(cli, 'a move happened');
    copyPlayerState(createPlayerState(), srv);   // (every move field copies)
  }
});

test('lean: out to the side and back, eased; not while sprinting; stopped short by a wall', async () => {
  const { eyePos } = await import('../shared/sim.js');
  const { LEAN } = await import('../shared/constants.js');
  const open = flatMap([]), s = soldier();
  run(s, open, 3, BTN.LEAN_R, 0);
  assert.ok(s.lean > 0 && s.lean < 1, 'easing out');
  run(s, open, 30, BTN.LEAN_R, 0);
  assert.equal(s.lean, 1);
  const e = eyePos(s);
  assert.ok(Math.abs(e[0] - LEAN.side) < 1e-9 && Math.abs(e[2]) < 1e-9, `the eye out to the right (+x facing -z): ${e}`);
  run(s, open, 30, 0, 0);
  assert.equal(s.lean, 0, 'back upright');
  run(s, open, 40, BTN.SPRINT | BTN.LEAN_L, 1);
  assert.equal(s.lean, 0, 'no lean while sprinting');
  // a wall 0.5 m to the right: only part way
  const wallR = flatMap([{ min: [0.5, G0, -3], max: [0.8, G0 + 2.5, 3], kind: 0 }]), t = soldier();
  run(t, wallR, 40, BTN.LEAN_R, 0);
  assert.ok(t.lean > 0 && t.lean < 1, `part way (${t.lean.toFixed(2)})`);
  run(t, wallR, 40, BTN.LEAN_L, 0);
  assert.equal(t.lean, -1, 'the other way is open');
});

test('lean: the head hitbox goes with it (a shot at the leaned head hits, at the upright head misses)', async () => {
  const { rayPlayer, leanShift } = await import('../shared/sim.js');
  const { PLAYER: P } = await import('../shared/constants.js');
  const ls = leanShift(1, 0), hy = G0 + P.eye + ls[1];
  // from 20 m in front (+z looking -z... the soldier faces -z, so stand at z = -20 and look +z), level with the head
  const at = (x) => rayPlayer(x, hy, -20, 0, 0, 1, 100, 0, G0, 0, 0, ls[0], ls[1], ls[2]);
  assert.ok(at(ls[0])?.head, 'the leaned head');
  assert.ok(!at(-0.25)?.head, 'where the head would be upright is just body or nothing');
});

test('parachute: a free fall until jump is pressed, then the canopy brakes hard, glides where steered and packs away on landing; predicted exactly', async () => {
  const { CHUTE } = await import('../shared/constants.js');
  const open = flatMap([]), s = soldier();
  Object.assign(s, { y: G0 + 70, onGround: 0, chute: 1 });   // bailed out 70 m up
  run(s, open, 90, 0, 0);
  assert.equal(s.chute, 1, 'nothing opens it by itself'); assert.ok(s.vy < -27, `falling fast (${s.vy.toFixed(1)} m/s)`);
  const ev0 = stepPlayer(s, input(BTN.JUMP, 0), open, DT);
  assert.ok(ev0.chute && s.chute === 2, 'jump opens it');
  run(s, open, 30, 0, 0);   // half a second under the canopy
  assert.ok(s.vy > -CHUTE.sink - 1.5, `braked hard: ${s.vy.toFixed(1)} m/s after 0.5 s`);
  // steered forward: a glide at CHUTE.glide; a copy predicting from the state as sent agrees
  const w = new Writer(); writeSelf(w, s, 100, 0); const c = createPlayerState(); readSelf(new Reader(w.bytes()), c);
  for (let i = 0; i < 120; i++) { const inp = input(0, 1); stepPlayer(s, inp, open, DT); stepPlayer(c, inp, open, DT); }
  assert.ok(Math.abs(Math.hypot(s.vx, s.vz) - CHUTE.glide) < 0.3, 'gliding at its speed');
  assert.equal(c.chute, 2); assert.ok(Math.abs(c.y - s.y) < 1e-4 && Math.abs(c.z - s.z) < 1e-4, 'prediction agrees');
  let landed = 0;
  for (let i = 0; i < 1200 && s.chute; i++) { const ev = stepPlayer(s, input(0, 0), open, DT); if (ev.landed) landed = ev.landed; }
  assert.equal(s.chute, 0, 'packed away on the ground');
  assert.ok(s.onGround && landed < 7, `a soft landing (${landed.toFixed(1)} m/s)`);
});

test('parachute: a key held since before he left does not open it, a press does; 8 m up is soon enough, never is a death; nothing armed falls as before', () => {
  const open = flatMap([]), jump = input(BTN.JUMP, 0);
  const fall = (from, at, held = 0) => {   // from `from` m, opened at `at` m (the key held the first `held` steps) -> the landing's speed
    const s = soldier(); Object.assign(s, { y: G0 + from, onGround: 0, chute: 3 });
    for (let i = 0; i < 4000; i++) {
      const ev = stepPlayer(s, i < held || (s.chute === 1 && s.y - G0 < at) ? jump : input(0, 0), open, DT);
      if (i < held) assert.equal(s.chute, 3, 'held: still shut');
      if (ev.landed) return ev.landed;
    }
  };
  assert.ok(fall(150, 60, 30) < 7, 'opened with time to spare');
  const late = fall(150, 8), never = fall(150, -1);
  assert.ok(late < 13, `opened 8 m up it still lands him unhurt (${late.toFixed(1)} m/s)`);
  assert.ok((never - 13) * 9 > 200, `never opened: ${never.toFixed(1)} m/s`);
  const f = soldier(); Object.assign(f, { y: G0 + 30, onGround: 0 });
  run(f, open, 60, 0, 0);
  assert.equal(f.chute, 0); assert.ok(f.vy < -15, 'a jump off a roof is a plain fall');
});

test('vault: a sandbag wall running diagonally - its chain of square boxes ~1 m across - is vaulted, not climbed onto', () => {
  // (a sandbag wall's collision is a chain of world-aligned boxes along its curve, map.js bagWall: where it runs at
  // 45 degrees each 0.8 m piece of the 0.6 m thick wall is a box ~1 m square, its neighbours overlapping it; MOVE.depth
  // had been 1.1 m, so most jumps at a curved wall had climbed onto it)
  const boxes = [], k = Math.SQRT1_2;
  for (let i = -4; i <= 4; i++) {
    const cx = i * 0.8 * k, cz = -2 - i * 0.8 * k, e = (0.8 + 0.6) * k / 2;   // the wall along (1, -1), 2 m ahead along -z... turned
    boxes.push({ min: [cx - e, G0, cz - e], max: [cx + e, G0 + 0.95, cz + e], kind: 0 });
  }
  const map = flatMap(boxes), s = soldier();
  // face the wall square on: its normal is (-1, -1) / sqrt 2 toward the soldier, so he looks along (1, 1)... along -x -z
  const yaw = Math.PI / 4;   // yaw 0 faces -z; pi/4 faces (-sin, -cos) = (-0.71, -0.71)
  Object.assign(s, { x: 1.2, z: -0.8 + 1.2, yaw });
  const inp = (b) => quantizeInput({ buttons: b, yaw, pitch: 0, mx: 0, mz: 1, weapon: 0 });
  for (let i = 0; i < 20; i++) stepPlayer(s, inp(0), map, DT);
  let kind = 0;
  for (let i = 0; i < 120 && !(kind && !s.mv); i++) { stepPlayer(s, inp(kind ? 0 : BTN.JUMP), map, DT); kind ||= s.mv; }
  assert.equal(kind, MOVE.VAULT);
  assert.ok(Math.abs(s.y - G0) < 1e-6, `landed on the ground past it (y ${s.y.toFixed(2)})`);
});

test('steep ground slows a soldier on foot: a cliff climbed slowly, a gentle slope at a walk', () => {
  const slopeMap = (grade) => ({ ...flatMap([]), heightAt: (x, z) => G0 + Math.max(0, -z - 1) * grade, solidAt: (x, z) => G0 + Math.max(0, -z - 1) * grade });
  const up = (grade) => { const s = soldier(), m = slopeMap(grade); for (let i = 0; i < 300; i++) stepPlayer(s, input(0), m, DT); return { along: -s.z, climbed: s.y - G0 }; };
  const gentle = up(0.2), cliff = up(3);
  assert.ok(gentle.along > 20, `a gentle slope at a walk (${gentle.along.toFixed(1)} m in 5 s)`);
  assert.ok(cliff.climbed > 2 && cliff.climbed < 6, `a cliff climbed at about a metre a second (${cliff.climbed.toFixed(1)} m in 5 s)`);
});
