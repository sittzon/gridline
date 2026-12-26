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
  assert.ok(j > 0.01, `a jeep moves it (${j.toFixed(3)} m/s)`);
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

// ---- the server (phase 3): hooking, carrying, letting go, drops, and everything that lets a load go by itself ----
import { Game } from '../server/game.js';
import { KW } from '../shared/constants.js';
import { Writer, Reader } from '../shared/protocol.js';
import { writeVehFull, readVehFull } from '../shared/vehicles.js';

const seconds = (game, s, each = () => {}) => { for (let i = 0; i < Math.round(s * TICK_RATE); i++) { each(); game.update(); } };
let seq = 1;
const press = (p, buttons) => p.inputs.push({ seq: seq++, buttons, yaw: 0, pitch: 0, mx: 0, mz: 0, weapon: 0, renderTick: 0 });
const board = (game, p, v, seat = 0) => { v.occ[seat] = p.id; p.s.veh = v.id; p.s.seat = seat; v.team = p.team; if (seat === 0) v.stepTick = game.tick; };
// a battle with two soldiers, one each side, and the first side's transport hovering over a jeep (of `jeepTeam`)
function hover(jeepTeam = 0, over = 10) {
  const game = new Game({ seed: 1337, bots: 2, log: () => {}, weather: 'clear' });
  seconds(game, 0.5);
  const ps = [...game.players.values()];
  for (const p of ps) { p.bot = null; if (!p.alive) game.spawn(p, 255); game.leaveVehicle(p, true); }
  const pilot = ps.find((p) => p.team === 0), foe = ps.find((p) => p.team === 1);
  const heli = game.vehicles.find((v) => v.type === VT.TRANSPORT && v.team === 0);
  const jeep = game.vehicles.find((v) => v.type === VT.JEEP && v.team === jeepTeam);
  board(game, pilot, heli);
  heli.x = jeep.x; heli.z = jeep.z; heli.y = jeep.y + liftY(VDEF[VT.JEEP]) + over - SLING.hook; heli.yaw = jeep.yaw;
  heli.onGround = 0; heli.vx = heli.vy = heli.vz = 0;
  return { game, pilot, foe, heli, jeep };
}
const hook = (game, pilot) => { press(pilot, BTN.FIRE); seconds(game, 2 / TICK_RATE); press(pilot, 0); seconds(game, 2 / TICK_RATE); };
// lift the pair h m straight up and still (as if flown there), then let go: hold FIRE past SLING.release
function dropFrom(game, pilot, heli, jeep, h) {
  heli.y += h; jeep.y += h; heli.vx = heli.vy = heli.vz = 0; jeep.vx = jeep.vy = jeep.vz = 0; jeep.onGround = 0;
  for (let i = 0; i < Math.ceil(SLING.release * TICK_RATE) + 2; i++) { press(pilot, BTN.FIRE); game.update(); }
  press(pilot, 0);
}

test('the pilot hooks the vehicle under him with FIRE, and carries it up', () => {
  const { game, pilot, heli, jeep } = hover();
  hook(game, pilot);
  assert.equal(heli.load, jeep.id); assert.equal(jeep.slung, heli.id);
  const y0 = jeep.y;
  seconds(game, 4, () => press(pilot, BTN.JUMP));
  assert.ok(jeep.y > y0 + 6, `lifted (${(jeep.y - y0).toFixed(1)} m)`);
  assert.equal(heli.load, jeep.id, 'still on its cable: holding FIRE again was needed to let go');
});

test('hooked from anywhere in the height window: from low down, and from high up the cable is wound in, never snapped', () => {
  for (const over of [SLING.window.lo + 0.3, SLING.window.hi - 0.5]) {
    const { game, pilot, heli, jeep } = hover(0, over);
    hook(game, pilot);
    assert.equal(heli.load, jeep.id, `hooked from ${over} m`);
    let y = jeep.y, most = 0;
    seconds(game, 5, () => { press(pilot, BTN.JUMP); most = Math.max(most, jeep.y - y); y = jeep.y; });
    assert.ok(most < 0.5, `no jump: ${most.toFixed(2)} m in a tick at most`);
    const L = Math.hypot(heli.x - jeep.x, heli.y + SLING.hook - jeep.y - liftY(VDEF[VT.JEEP]), heli.z - jeep.z);
    assert.ok(Math.abs(L - SLING.len) < 0.2, `on its full cable, no longer (${L.toFixed(2)} m)`);
  }
});

test('nothing is hooked out of reach: too high over it, or off to the side', () => {
  for (const [over, side] of [[SLING.window.hi + 3, 0], [10, SLING.window.r + 2]]) {
    const { game, pilot, heli } = hover(0, over);
    heli.x += side;
    hook(game, pilot);
    assert.equal(heli.load, -1, `over ${over}, ${side} aside`);
  }
});

test('an enemy vehicle is hooked with its crew aboard; they ride along, and bailing out high their parachute is armed', () => {
  const { game, pilot, foe, heli, jeep } = hover(1);
  board(game, foe, jeep);
  hook(game, pilot);
  assert.equal(heli.load, jeep.id, 'hooked against its driver\'s will');
  seconds(game, 4, () => { press(pilot, BTN.JUMP); press(foe, BTN.FIRE | BTN.SPRINT); });   // (its driver flooring it: nothing moves it)
  assert.ok(Math.abs(foe.s.y - jeep.y) < 3 && Math.hypot(foe.s.x - jeep.x, foe.s.z - jeep.z) < 3, 'its crew still in it, up with it');
  assert.ok(jeep.y - game.map.heightAt(jeep.x, jeep.z) > 12, 'high up');
  press(foe, BTN.USE); seconds(game, 2 / TICK_RATE);
  assert.equal(foe.s.veh, -1); assert.ok(foe.s.chute >= 1, `out under a parachute, armed or open (${foe.s.chute})`);
});

test('dropped: set down it is unhurt, from 10 m it is damaged, from 40 m it is wrecked and its enemy crew killed by the pilot', () => {
  { const { game, pilot, heli, jeep } = hover(); hook(game, pilot); dropFrom(game, pilot, heli, jeep, 1); seconds(game, 2);
    assert.equal(heli.load, -1); assert.equal(jeep.hp, VDEF[VT.JEEP].hp, 'a short drop does nothing'); }
  { const { game, pilot, heli, jeep } = hover(); hook(game, pilot); dropFrom(game, pilot, heli, jeep, 12); seconds(game, 3);
    assert.ok(jeep.alive && jeep.hp < VDEF[VT.JEEP].hp, `10 m: damaged (${Math.round(jeep.hp)} of ${VDEF[VT.JEEP].hp})`); }
  { const { game, pilot, foe, heli, jeep } = hover(1); board(game, foe, jeep);
    const kills = []; const kill = game.kill.bind(game); game.kill = (v, by, kw, h) => { kills.push({ v, by, kw }); return kill(v, by, kw, h); };
    hook(game, pilot); dropFrom(game, pilot, heli, jeep, 40); seconds(game, 4);
    assert.equal(jeep.alive, 0, 'wrecked');
    assert.ok(kills.some((k) => k.v === foe && k.by === pilot), 'its crew killed, by the pilot'); }
});

test('a vehicle that stood empty before it was lifted stays where it is set down: its return to the depot counts from the drop', () => {
  const { game, pilot, heli, jeep } = hover();
  jeep.emptySince = game.tick - 80 * TICK_RATE;   // (nobody in it for longer than an abandoned vehicle is left standing, still at its depot)
  hook(game, pilot);
  assert.equal(heli.load, jeep.id);
  const dx = jeep.x > 0 ? -60 : 60, up = game.map.heightAt(jeep.x + dx, jeep.z) - game.map.heightAt(jeep.x, jeep.z);
  heli.x += dx; jeep.x += dx;
  dropFrom(game, pilot, heli, jeep, up + 1); seconds(game, 2);
  assert.equal(heli.load, -1, 'let go');
  assert.equal(game.vehicles[jeep.id], jeep, 'not sent back to its depot as it was let go');
  assert.ok(jeep.alive && Math.hypot(jeep.x - jeep.spawn.x, jeep.z - jeep.spawn.z) > 40, 'standing where it was delivered');
  jeep.emptySince -= 76 * TICK_RATE; seconds(game, 2 / TICK_RATE);
  assert.notEqual(game.vehicles[jeep.id], jeep, 'left there with nobody in it, it goes home in its time');
});

test('a load is let go by itself when its pilot gets out, when its helicopter is wrecked, and a wrecked load drops off the cable', () => {
  { const { game, pilot, heli, jeep } = hover(); hook(game, pilot); press(pilot, BTN.USE); seconds(game, 2 / TICK_RATE);
    assert.equal(heli.load, -1); assert.equal(jeep.slung, -1); assert.equal(jeep.falling ? 1 : jeep.onGround, 1, 'falling'); }
  { const { game, pilot, heli, jeep } = hover(); hook(game, pilot); game.destroyVehicle(heli, null);
    assert.equal(jeep.slung, -1, 'the helicopter wrecked'); }
  { const { game, pilot, heli, jeep } = hover(); hook(game, pilot); game.destroyVehicle(jeep, null);
    assert.equal(heli.load, -1, 'the load wrecked'); }
});

test('the pilot\'s full vehicle state carries the load, for his prediction', () => {
  const { game, pilot, heli, jeep } = hover();
  hook(game, pilot); seconds(game, 1, () => press(pilot, BTN.JUMP));
  const w = new Writer(); writeVehFull(w, heli, jeep);
  const out = readVehFull(new Reader(w.bytes()), {});
  assert.equal(out.load, jeep.id); assert.equal(out.slung, -1);
  for (const f of ['x', 'y', 'z', 'vx', 'vy', 'vz', 'yaw', 'pitch', 'roll']) assert.equal(out.loadV[f], Math.fround(jeep[f]), f);
  assert.equal(out.loadV.type, VT.JEEP); assert.equal(out.loadV.slung, heli.id);
  const w2 = new Writer(); writeVehFull(w2, jeep);
  assert.equal(readVehFull(new Reader(w2.bytes()), {}).slung, heli.id, 'and a load\'s says what carries it');
  void KW;
});

// ---- the client (phase 4): the pilot predicts his load as the server steps it ----
import { copyVehicle as copyV } from '../shared/vehicles.js';

test('picking up from the full state, the pilot\'s prediction of helicopter and load follows the server', () => {
  const { game, pilot, heli, jeep } = hover();
  hook(game, pilot); seconds(game, 1, () => press(pilot, BTN.JUMP));
  const w = new Writer(); writeVehFull(w, heli, jeep);
  const sv = readVehFull(new Reader(w.bytes()), {});
  const cv = copyV({}, sv), cl = copyV({}, sv.loadV);   // (as main.js reconcile / syncPredLoad copy them)
  for (let i = 0; i < 3 * TICK_RATE; i++) {
    const inp = { seq: seq++, buttons: i < 90 ? BTN.JUMP : 0, yaw: 0, pitch: 0, mx: i > 60 ? 1 : 0, mz: i > 30 ? 1 : 0, weapon: 0, renderTick: 0 };
    pilot.inputs.push({ ...inp }); game.update();
    stepVehicle(cv, inp, game.map, DT, { wet: 0 }, undefined, cl);
  }
  const eh = Math.hypot(cv.x - heli.x, cv.y - heli.y, cv.z - heli.z), el = Math.hypot(cl.x - jeep.x, cl.y - jeep.y, cl.z - jeep.z);
  assert.ok(eh < 0.02 && el < 0.02, `helicopter ${eh.toFixed(4)} m, load ${el.toFixed(4)} m off`);
});

// ---- bots (phase 5): a bot pilot ferries a vehicle to the front; a bot lifted by the enemy bails out ----
import { BotBrain } from '../server/bots.js';
import { entryOf } from '../shared/vehicles.js';

test('a bot pilot ferries an idle jeep to the front on the sling, sets it down unhurt, flies home and gets out', () => {
  const game = new Game({ seed: 1337, bots: 2, log: () => {}, weather: 'clear', ferry: true });
  seconds(game, 0.5);
  const p = [...game.players.values()].find((q) => q.team === 0);
  if (!p.alive) game.spawn(p, 255);
  const heli = game.vehicles.find((v) => v.type === VT.TRANSPORT && v.team === 0), home = [heli.x, heli.z];
  const e = entryOf(heli); p.s.x = e[0]; p.s.y = e[1]; p.s.z = e[2];
  assert.ok(p.bot.planFerry(), 'a ferry planned');
  const { drop } = p.bot.ferry, L = game.vehicles[p.bot.ferry.load], from = [L.x, L.z];
  game.tryEnter(p);
  let hooked = false;
  for (let t = 0; t < 150 * TICK_RATE && (p.bot.ferry || p.s.veh >= 0); t++) { game.update(); hooked ||= L.slung === heli.id; }
  assert.ok(hooked, 'hooked');
  assert.ok(Math.hypot(L.x - from[0], L.z - from[1]) > 100, 'carried a long way');
  assert.ok(Math.hypot(L.x - drop[0], L.z - drop[1]) < 4, `set down at the spot (${Math.hypot(L.x - drop[0], L.z - drop[1]).toFixed(1)} m off)`);
  assert.equal(L.hp, VDEF[L.type].hp, 'unhurt'); assert.equal(L.slung, -1);
  assert.equal(p.s.veh, -1, 'the pilot out'); assert.ok(heli.onGround && Math.hypot(heli.x - home[0], heli.z - home[1]) < 20, 'landed back home');
});

test('a bot in a jeep the enemy lifts bails out once it is high enough for its parachute', () => {
  const { game, pilot, foe, heli, jeep } = hover(1);
  foe.bot = new BotBrain(game, foe);
  board(game, foe, jeep);
  hook(game, pilot);
  let out = -1;
  for (let t = 0; t < 12 * TICK_RATE && out < 0; t++) { press(pilot, BTN.JUMP); game.update(); if (foe.s.veh < 0) out = jeep.y - game.map.heightAt(jeep.x, jeep.z); }
  assert.ok(out > 14, `out at ${out.toFixed(1)} m`); assert.ok(foe.s.chute >= 1);
});

// ---- containers: boxes of the map that the HC-40 lifts, carries and sets down ----
import { CARGO_ID } from '../shared/vehicles.js';
import { E, S, readPlacement } from '../shared/protocol.js';
import { resetMap, destroyBox, KIND } from '../shared/map.js';
import { createMap } from '../shared/mapgen.js';
import { MapFiles } from '../server/maps.js';
const boxMaps = new MapFiles();
// a battle with the first side's transport hovering over a container, and everything sent to all kept in `sent`
function overBox(over = 10) {
  const game = new Game({ seed: 1337, bots: 2, log: () => {}, weather: 'clear', maps: boxMaps });
  seconds(game, 0.5);
  const ps = [...game.players.values()];
  for (const p of ps) { p.bot = null; if (!p.alive) game.spawn(p, 255); game.leaveVehicle(p, true); }
  const pilot = ps.find((p) => p.team === 0), foe = ps.find((p) => p.team === 1);
  const heli = game.vehicles.find((v) => v.type === VT.TRANSPORT && v.team === 0), box = game.map.loose[0];
  board(game, pilot, heli);
  heli.x = (box.min[0] + box.max[0]) / 2; heli.z = (box.min[2] + box.max[2]) / 2; heli.y = box.max[1] + over - SLING.hook;
  heli.onGround = 0; heli.vx = heli.vy = heli.vz = 0; heli.yaw = 0;
  return { game, pilot, foe, heli, box };
}
const loadOf = (game, heli) => game.loadOf(heli.load);
// carry the load hanging still h m over (x, z)'s ground, then let go
function letGoAt(game, pilot, heli, x, z, h, ground = game.map.solidAt(x, z)) {
  const L = loadOf(game, heli);
  L.x = heli.x = x; L.z = heli.z = z; L.y = ground + h; heli.y = L.y + liftY(VDEF[VT.CONTAINER]) + SLING.len - SLING.hook;
  L.vx = L.vy = L.vz = heli.vx = heli.vy = heli.vz = 0; L.onGround = 0;
  game.releaseLoad(heli, 0, pilot);
}
// somewhere open and level, 9 m clear all round
function openSpot(map) {
  for (let x = -150; x < 150; x += 7) for (let z = -150; z < 150; z += 7) {
    const h = map.heightAt(x, z);
    if (h > 1 && !map.queryBoxes(x - 9, h - 3, z - 9, x + 9, h + 40, z + 9, []).length && [[-4, 0], [4, 0], [0, -4], [0, 4]].every(([a, b]) => Math.abs(map.heightAt(x + a, z + b) - h) < 0.25)) return [x, z];
  }
  assert.fail('no open spot');
}

test('the pilot hooks a container, carries it, and it stands where it is set down, turned as it hung', () => {
  const { game, pilot, heli, box } = overBox();
  const at = [(box.min[0] + box.max[0]) / 2, (box.min[2] + box.max[2]) / 2], y = box.min[1] + 1, home = [box.min.slice(), box.max.slice()], prop = { ...box.propObj };
  const inside = () => game.map.queryBoxes(at[0] - 0.2, y, at[1] - 0.2, at[0] + 0.2, y + 0.4, at[1] + 0.2, []).includes(box);
  assert.ok(inside());
  hook(game, pilot);
  assert.ok(heli.load >= CARGO_ID, 'hooked'); assert.ok(!inside(), 'no longer in the way where it stood');
  const L = loadOf(game, heli), y0 = L.y;
  seconds(game, 4, () => press(pilot, BTN.JUMP));
  assert.ok(L.y > y0 + 6, `lifted ${(L.y - y0).toFixed(1)} m`);
  const [x, z] = openSpot(game.map);
  L.yaw = heli.yaw = 0.6;
  letGoAt(game, pilot, heli, x, z, 0.5);
  seconds(game, 1);
  assert.equal(game.cargo.length, 0); assert.equal(heli.load, -1); assert.ok(game.map.alive[box.id]);
  const f = game.map.frames[box.fr];
  assert.ok(Math.hypot(f.ox - x, f.oz - z) < 0.05 && Math.abs(box.min[1] - game.map.heightAt(x, z)) < 0.4, 'standing there');
  // its long side along the helicopter's nose: solid 2.9 m ahead, not 2.9 m to the side
  const hit = (a) => game.map.queryBoxes(x - Math.sin(a) * 2.9 - 0.05, box.min[1] + 1, z - Math.cos(a) * 2.9 - 0.05, x - Math.sin(a) * 2.9 + 0.05, box.min[1] + 1.2, z - Math.cos(a) * 2.9 + 0.05, []).includes(box);
  assert.ok(hit(0.6) && !hit(0.6 + Math.PI / 2));
  // and up again from there
  heli.x = x; heli.z = z; heli.y = box.max[1] + 8; heli.vx = heli.vy = heli.vz = 0;
  hook(game, pilot);
  assert.ok(heli.load >= CARGO_ID, 'hooked again');
  letGoAt(game, pilot, heli, x + 1, z, 0.5); seconds(game, 1);
  resetMap(game.map);   // a new round: back where the map has it
  assert.deepEqual([box.min, box.max], home); assert.equal(box.fr, undefined); assert.ok(inside());
  assert.deepEqual([box.propObj.x, box.propObj.z, box.propObj.yaw], [prop.x, prop.z, prop.yaw]);
});

test('a client puts a container set down in exactly the server\'s place, from the event and from the welcome', () => {
  const { game, pilot, heli, box } = overBox();
  hook(game, pilot);
  const [x, z] = openSpot(game.map);
  const L = loadOf(game, heli); L.yaw = heli.yaw = -2.1;
  letGoAt(game, pilot, heli, x, z, 0.3);
  let ev = null;
  for (let i = 0; i < 60 && !ev; i++) {
    const n = game.events.bytes().length, had = game.cargo.length;
    game.updateCargo();
    if (had && !game.cargo.length) ev = game.events.bytes().slice(n);
  }
  const r = new Reader(ev.buffer.slice(ev.byteOffset, ev.byteOffset + ev.byteLength));
  assert.equal(r.u8(), E.CARGO); assert.equal(r.u8(), 1); r.u8(); assert.equal(r.u16(), box.id);
  const at = readPlacement(r), m = createMap(1337), b = m.boxes[box.id];
  m.placeBox(box.id, ...at);
  assert.deepEqual([b.min, b.max, b.lmin, b.lmax], [box.min, box.max, box.lmin, box.lmax]);
  const f = m.frames[b.fr], g = game.map.frames[box.fr];
  assert.deepEqual([f.ox, f.oz, f.c, f.s], [g.ox, g.oz, g.c, g.s]);
  void S;
});

test('the load of a transport crosses the wire as a container, for its pilot and in the snapshot\'s ids', () => {
  const { game, pilot, heli } = overBox();
  hook(game, pilot);
  const w = new Writer(512); writeVehFull(w, heli, game.slungOf(heli));
  const v = readVehFull(new Reader(w.bytes().slice().buffer), {});
  assert.equal(v.load, heli.load); assert.equal(v.loadV.type, VT.CONTAINER);
  assert.ok(Math.abs(v.loadV.y - loadOf(game, heli).y) < 1e-4);
});

test('a container dropped on someone crushes them, and wrecks a jeep; set down gently it moves them aside', () => {
  const { game, pilot, foe, heli, box } = overBox();
  hook(game, pilot);
  const [x, z] = openSpot(game.map), jeep = game.vehicles.find((v) => v.type === VT.JEEP && v.team === 1);
  const stand = () => { foe.s.x = x + 0.5; foe.s.z = z + 0.3; foe.s.y = game.map.heightAt(x, z); foe.s.vx = foe.s.vz = 0; };
  stand();
  letGoAt(game, pilot, heli, x, z, 0.4); seconds(game, 1);
  assert.ok(foe.alive, 'moved, not hurt');
  assert.ok(!game.map.queryBoxes(foe.s.x - 0.2, foe.s.y + 0.5, foe.s.z - 0.2, foe.s.x + 0.2, foe.s.y + 1, foe.s.z + 0.2, []).includes(box), 'out from inside it');
  heli.x = x; heli.z = z; heli.y = box.max[1] + 8; heli.vx = heli.vy = heli.vz = 0;
  hook(game, pilot);
  stand(); jeep.x = x; jeep.z = z; jeep.y = game.map.heightAt(x, z); jeep.vx = jeep.vz = 0;
  letGoAt(game, pilot, heli, x, z, 25);
  seconds(game, 3);
  assert.ok(!foe.alive, 'crushed'); assert.ok(!jeep.alive, 'the jeep wrecked');
  assert.ok(game.map.alive[box.id] && !game.cargo.length, 'the container none the worse');
});

test('containers stack; the one below lifted away, or the roof under it gone, the other comes down', () => {
  const { game, pilot, heli, box } = overBox();
  const other = game.map.loose[1];
  assert.ok(other, 'two containers on the map');
  hook(game, pilot);
  const top = other.max[1], cx = (other.min[0] + other.max[0]) / 2, cz = (other.min[2] + other.max[2]) / 2;
  letGoAt(game, pilot, heli, cx, cz, 1, top); seconds(game, 1);
  assert.ok(Math.abs(box.min[1] - top) < 0.05, `on top of it (${(box.min[1] - top).toFixed(2)})`);
  seconds(game, 2); assert.ok(box.placed && game.map.alive[box.id] && !game.cargo.length, 'and it stays there');
  assert.equal(game.slingTarget(Object.assign(heli, { x: cx, z: cz, y: box.max[1] + 5, vx: 0, vy: 0, vz: 0 })), box, 'the top one is the one hooked');
  const out = []; destroyBox(game.map, other.id, out); game.map.alive[other.id] = 0; game.looseCheck = true;   // (what stood under it, gone)
  seconds(game, 2);
  assert.ok(box.min[1] < top - 2, 'down on the ground'); assert.equal(game.cargo.length, 0);
});

test('a container aloft stops a bullet, and comes down if its transport is lost', () => {
  const { game, pilot, foe, heli, box } = overBox();
  hook(game, pilot);
  seconds(game, 3, () => press(pilot, BTN.JUMP));
  const L = loadOf(game, heli), res = game.traceShot(foe, [L.x + 20, L.y + 1.3, L.z], [-1, 0, 0], 60, game.tick);
  assert.ok(res.t < 20 && res.t > 15 && !res.vehicle && !res.victim, `stopped at ${res.t.toFixed(1)} m`);
  game.destroyVehicle(heli, null);
  seconds(game, 5);
  assert.equal(game.cargo.length, 0); assert.ok(game.map.alive[box.id]);
});

test('a container dropped on a tree fells it and comes down to the ground', () => {
  const { game, pilot, heli, box } = overBox();
  hook(game, pilot);
  const m = game.map, clear = (b) => m.queryBoxes(b.min[0] - 4, b.min[1] + 0.5, b.min[2] - 4, b.max[0] + 4, b.max[1] + 3, b.max[2] + 4, []).every((o) => o.kind === KIND.TRUNK);
  const tree = m.boxes.find((b) => b.kind === KIND.TRUNK && m.alive[b.id] && b.max[1] - b.min[1] > 5 && clear(b));
  assert.ok(tree, 'a tree with room round it');
  const x = (tree.min[0] + tree.max[0]) / 2, z = (tree.min[2] + tree.max[2]) / 2;
  letGoAt(game, pilot, heli, x, z, 2, tree.max[1]);
  seconds(game, 4);
  assert.equal(m.alive[tree.id], 0, 'felled');
  assert.ok(!game.cargo.length && m.alive[box.id], 'landed');
  assert.ok(box.min[1] < m.heightAt(x, z) + 1.5, `on the ground (${(box.min[1] - m.heightAt(x, z)).toFixed(1)} m over it)`);
});
