// Sling loads (shared/sling.js; docs/sling-plan.md phase 2): the load swings as a pendulum on its cable, the swing dies
// away, it trails behind at speed, a slack cable pulls on nothing, a swinging load tugs at the helicopter, a load slows
// the helicopter's climb, it can be set down on a roof, and the whole is the same floats every time (prediction).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SLING, stepSling, liftY } from '../shared/sling.js';
import { VT, VDEF, createVehicle, copyVehicle, stepVehicle, newVehEvent } from '../shared/vehicles.js';
import { BTN, DT, TICK_RATE } from '../shared/constants.js';

// open flat ground at y 0, and anything in `boxes` built on it
const flat = (boxes = []) => ({
  hqs: [], playBound: 400, hardBound: 450, alive: boxes.map(() => 1),
  heightAt: () => 0, groundAt: () => 0, solidAt: () => 0,
  queryBoxes: (x0, y0, z0, x1, y1, z1, out) => {
    out.length = 0;
    for (const b of boxes) if (x1 > b.min[0] && x0 < b.max[0] && y1 > b.min[1] && y0 < b.max[1] && z1 > b.min[2] && z0 < b.max[2]) out.push(b);
    return out;
  },
});
// a helicopter held where it's put (the test moves it), its load hanging under it at the cable's full length
function pair(type = VT.JEEP, h = 40) {
  const heli = createVehicle(0, VT.TRANSPORT, 0, 0, h, 0, 0), load = createVehicle(1, type, 0, 0, 0, 0, 0);
  heli.onGround = 0; heli.load = 1; load.slung = 0; load.onGround = 0;
  load.y = h + SLING.hook - SLING.len - liftY(VDEF[type]);
  return { heli, load };
}
const hold = (heli, x, y, z, vx = 0, vz = 0) => { heli.x = x; heli.y = y; heli.z = z; heli.vx = vx; heli.vy = 0; heli.vz = vz; };

test('a load swings on its cable with a pendulum\'s period, and the swing dies away', () => {
  const map = flat(), { heli, load } = pair();
  const a = 0.25;   // swung out sideways 0.25 rad
  load.x = Math.sin(a) * SLING.len; load.y = 40 + SLING.hook - Math.cos(a) * SLING.len - liftY(VDEF[VT.JEEP]);
  const xs = [];
  let lean = 0;
  for (let i = 0; i < 40 * TICK_RATE; i++) { stepSling(heli, load, map, DT, newVehEvent(), VDEF[VT.JEEP]); hold(heli, 0, 40, 0); xs.push(load.x); lean = Math.max(lean, Math.abs(load.roll)); }
  const ups = [];   // its crossings of the middle going one way: a period apart
  for (let i = 1; i < xs.length; i++) if (xs[i - 1] < 0 && xs[i] >= 0) ups.push(i * DT);
  assert.ok(ups.length >= 5, `it swung (${ups.length} crossings)`);
  const T = (ups[ups.length - 1] - ups[0]) / (ups.length - 1), T0 = 2 * Math.PI * Math.sqrt(SLING.len / 9.8);
  assert.ok(Math.abs(T - T0) / T0 < 0.05, `period ${T.toFixed(2)} s against ${T0.toFixed(2)}`);
  const peak = (k) => Math.max(...xs.slice(k * TICK_RATE, (k + 7) * TICK_RATE).map(Math.abs));
  assert.ok(peak(30) < peak(0) * 0.25, `damped: ${peak(0).toFixed(2)} m -> ${peak(30).toFixed(2)} m`);
  assert.ok(lean > 0.05 && lean < 0.25, `it leans with the cable as it swings (${lean.toFixed(3)} rad)`);
});

test('flown along at speed, the load trails behind at the angle its drag sets', () => {
  const map = flat(), { heli, load } = pair(), v = 12;
  let x = 0;
  for (let i = 0; i < 60 * TICK_RATE; i++) { x += v * DT; hold(heli, x, 40, 0, v); stepSling(heli, load, map, DT, newVehEvent(), VDEF[VT.JEEP]); hold(heli, x, 40, 0, v); }
  const back = heli.x - load.x, down = heli.y + SLING.hook - (load.y + liftY(VDEF[VT.JEEP]));
  const ang = Math.atan2(back, down), want = Math.atan2(SLING.drag * v, 9.8);
  assert.ok(back > 0, 'behind the helicopter');
  assert.ok(Math.abs(ang - want) < 0.03, `trailing ${(ang * 57.3).toFixed(1)} deg against ${(want * 57.3).toFixed(1)}`);
  assert.ok(Math.abs(load.yaw - heli.yaw) < 0.01, 'its heading the helicopter\'s');
});

test('a load resting on the ground with the cable slack pulls on nothing', () => {
  const map = flat(), { heli, load } = pair(VT.TANK, 6);
  load.y = 0; load.onGround = 1; heli.vx = 3;   // hovering low over it, drifting
  for (let i = 0; i < TICK_RATE; i++) { const vx = heli.vx; stepSling(heli, load, map, DT, newVehEvent(), VDEF[VT.TANK]); assert.equal(heli.vx, vx); heli.x = 0; }
  assert.equal(load.onGround, 1); assert.ok(Math.abs(load.y) < 1e-9);
});

test('a swinging load tugs at its helicopter, the heavier the harder', () => {
  const tug = (type) => {
    const map = flat(), { heli, load } = pair(type);
    load.vx = 6;   // swinging fast to one side
    stepSling(heli, load, map, DT, newVehEvent(), VDEF[type]);
    for (let i = 0; i < 30; i++) stepSling(heli, load, map, DT, newVehEvent(), VDEF[type]);
    return Math.hypot(heli.vx, heli.vy, heli.vz);
  };
  const j = tug(VT.JEEP), t = tug(VT.TANK);
  assert.ok(j > 0.05, `a jeep moves it (${j.toFixed(3)} m/s)`);
  assert.ok(t > j * 2, `a tank more (${t.toFixed(3)} against ${j.toFixed(3)})`);
});

test('a load slows the helicopter\'s climb and its top speed', () => {
  const fly = (type, buttons, mz) => {
    const map = flat(), heli = createVehicle(0, VT.TRANSPORT, 0, 0, 20, 0, 0);
    heli.onGround = 0;
    let load = null;
    if (type !== null) { load = createVehicle(1, type, 0, 0, 20 + SLING.hook - SLING.len - liftY(VDEF[type]), 0, 0); heli.load = 1; load.slung = 0; load.onGround = 0; }
    for (let i = 0; i < 6 * TICK_RATE; i++) stepVehicle(heli, { buttons, yaw: 0, pitch: 0, mx: 0, mz }, map, DT, { wet: 0 }, newVehEvent(), load);
    return heli;
  };
  const free = fly(null, BTN.JUMP, 0), tank = fly(VT.TANK, BTN.JUMP, 0), jeep = fly(VT.JEEP, BTN.JUMP, 0);
  assert.ok(tank.y < jeep.y && jeep.y < free.y, `climbed ${free.y.toFixed(1)} empty, ${jeep.y.toFixed(1)} with a jeep, ${tank.y.toFixed(1)} with a tank`);
  assert.ok(tank.y > 26, `but it climbs with a tank (to ${tank.y.toFixed(1)} from 20): the rotor carries the load's weight`);
  assert.ok(jeep.y - 20 > (free.y - 20) * 0.7, 'a jeep barely slows it');
  const fe = fly(null, 0, 1), ft = fly(VT.TANK, 0, 1);
  const st = Math.hypot(ft.vx, ft.vz), se = Math.hypot(fe.vx, fe.vz);
  assert.ok(st < se * 0.85 && st > se * 0.4, `slower with a tank, but flying (${st.toFixed(1)} against ${se.toFixed(1)} m/s)`);
});

test('a slung load is moved by its carrier, not by its own driver', () => {
  const map = flat(), load = createVehicle(1, VT.JEEP, 0, 0, 0, 0, 0);
  load.slung = 0;
  for (let i = 0; i < TICK_RATE; i++) stepVehicle(load, { buttons: 0, yaw: 0, pitch: 0, mx: 0, mz: 1 }, map, DT, { wet: 0 });
  assert.equal(load.z, 0); assert.equal(load.vz, 0);
});

test('a load can be set down on a roof, and swung into a wall it stops at it', () => {
  const roof = { id: 0, min: [-6, 0, -6], max: [6, 5, 6], kind: 0 };
  const map = flat([roof]), { heli, load } = pair(VT.JEEP, 30);
  for (let i = 0; i < 20 * TICK_RATE; i++) {   // let down slowly over the roof
    const h = Math.max(12, 30 - i * DT * 2);
    stepSling(heli, load, map, DT, newVehEvent(), VDEF[VT.JEEP]); hold(heli, 0, h, 0);
  }
  assert.ok(Math.abs(load.y - 5) < 0.02 && load.onGround, `resting on the roof at ${load.y.toFixed(2)}`);
  const wall = { id: 0, min: [8, 0, -10], max: [9, 40, 10], kind: 0 };   // a tall wall 8 m to the side
  const m2 = flat([wall]), p = pair(VT.JEEP, 30);
  p.load.vx = 12;   // swung hard at it
  let hit = 0;
  for (let i = 0; i < 3 * TICK_RATE; i++) { const ev = newVehEvent(); stepSling(p.heli, p.load, m2, DT, ev, VDEF[VT.JEEP]); hold(p.heli, 0, 30, 0); hit = Math.max(hit, ev.loadImpact); }
  assert.ok(p.load.x + VDEF[VT.JEEP].radius <= wall.min[0] + 0.02, `stopped at the wall (${p.load.x.toFixed(2)})`);
  assert.ok(hit > 3, `and felt it (${hit.toFixed(1)} m/s)`);
});

test('the same start gives the same floats (the pilot predicts it as the server steps it)', () => {
  const run = () => {
    const map = flat(), heli = createVehicle(0, VT.TRANSPORT, 0, 0, 25, 0, 0), load = createVehicle(1, VT.TANK, 0, 2, 25 + SLING.hook - SLING.len - liftY(VDEF[VT.TANK]), 1, 0.4);
    heli.onGround = 0; heli.load = 1; load.slung = 0;
    for (let i = 0; i < 10 * TICK_RATE; i++) stepVehicle(heli, { buttons: i % 90 < 40 ? BTN.JUMP : 0, yaw: Math.sin(i * 0.01), pitch: 0, mx: Math.sin(i * 0.03), mz: 1 }, map, DT, { wet: 0 }, newVehEvent(), load);
    return [heli, load];
  };
  const [h1, l1] = run(), [h2, l2] = run();
  for (const f of ['x', 'y', 'z', 'vx', 'vy', 'vz', 'yaw', 'pitch', 'roll']) { assert.equal(h1[f], h2[f], f); assert.equal(l1[f], l2[f], f); }
  const c = copyVehicle({}, l1);
  assert.equal(c.slung, 0); assert.equal(copyVehicle({}, h1).load, 1);
});
