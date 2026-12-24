// The newer vehicles (docs/aaa-plan.md Stage 3; VT APC, AA, TRANSPORT, HMG, ATGUN in shared/vehicles.js; placed by
// server/vehicle-spots.js): each is placed on clear, dry ground; the APC carries six and its turret fires 30 mm
// rounds; flak bursts beside an enemy helicopter; the TOW follows its gunner's aim; an emplacement stays put and its
// gun keeps to its arc; the transport flies as a helicopter.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../server/game.js';
import { extraVehicleSpawns } from '../server/vehicle-spots.js';
import { VT, VW, VDEF, SEATS_MAX, stepVehicle, isHeli, createVehicle } from '../shared/vehicles.js';
import { BTN, TICK_RATE, PROJ, DT } from '../shared/constants.js';
import { WATER_LEVEL } from '../shared/map.js';

const seconds = (game, s, each = () => {}) => { for (let i = 0; i < Math.round(s * TICK_RATE); i++) { each(); game.update(); } };
let seq = 1;
const input = (p, buttons, yaw = 0, pitch = 0, mz = 0, mx = 0) => p.inputs.push({ seq: seq++, buttons, yaw, pitch, mx, mz, weapon: 0, renderTick: 0 });
function game1(bots = 2) {
  const game = new Game({ seed: 1337, bots, log: () => {}, weather: 'clear' });
  seconds(game, 0.5);
  const ps = [...game.players.values()];
  for (const p of ps) { p.bot = null; if (!p.alive) game.spawn(p, 255); game.leaveVehicle(p, true); }
  return { game, ps };
}
const board = (game, p, v, seat = 0) => { v.occ[seat] = p.id; p.s.veh = v.id; p.s.seat = seat; v.team = p.team; if (seat === 0) v.stepTick = game.tick; };

test('the newer vehicles are placed: APC, AA, transport and TOW by each HQ, an HMG nest by each flag, all on clear dry ground', () => {
  const { game } = game1(0);
  const extra = extraVehicleSpawns(game.map);
  for (const team of [0, 1]) for (const type of [VT.APC, VT.AA, VT.TRANSPORT, VT.ATGUN]) assert.ok(extra.some((sp) => sp.type === type && sp.team === team), `type ${type} for team ${team}`);
  assert.ok(extra.filter((sp) => sp.type === VT.HMG).length >= game.map.flags.length - 1, 'a nest by (nearly) every flag');
  for (const sp of extra) {
    const h = game.map.heightAt(sp.x, sp.z);
    assert.ok(h > WATER_LEVEL, 'dry');
    assert.equal(game.map.queryBoxes(sp.x - 1, h + 0.2, sp.z - 1, sp.x + 1, h + 2, sp.z + 1, []).length, 0, 'clear of anything built');
  }
  assert.equal(game.vehicles.length, game.map.vehicleSpawns.length + extra.length);
  assert.ok(game.vehicles.length < 255, 'ids fit a byte');
});

test('the APC: six seats; its driver lays the turret and fires 30 mm rounds from it', () => {
  const { game, ps: [p] } = game1(1);
  const apc = game.vehicles.find((v) => v.type === VT.APC);
  assert.equal(VDEF[VT.APC].seats.length, SEATS_MAX);
  board(game, p, apc);
  const yaw0 = apc.turret, want = apc.yaw + 1;
  seconds(game, 1.5, () => input(p, 0, want, 0.2));
  assert.ok(Math.abs(apc.turret - yaw0) > 0.9, 'the turret traversed toward the view');
  assert.ok(Math.abs(apc.gun - 0.2) < 0.01, 'and elevated');
  const before = game.projectiles.length;
  seconds(game, 0.5, () => input(p, BTN.FIRE, want, 0.2));
  const shells = game.projectiles.filter((pr) => pr.type === PROJ.SHELL && pr.def === VW[3]);
  assert.ok(shells.length >= 2 || game.projectiles.length > before, 'rounds out');
  assert.ok(apc.w[0].mag < VW[3].mag, 'from the belt');
});

test('flak bursts beside an enemy helicopter in the air', () => {
  const { game, ps: [p, q] } = game1(2);
  const aa = game.vehicles.find((v) => v.type === VT.AA), heli = game.vehicles.find((v) => v.type === VT.HELI);
  p.team = 0; q.team = 1;
  board(game, p, aa); heli.team = 1; heli.onGround = 0;
  // a flak round on its way, a few metres from the helicopter
  Object.assign(heli, { x: aa.x + 40, y: aa.y + 30, z: aa.z, vx: 0, vy: 0, vz: 0 });
  const hp = heli.hp;
  game.projectiles.push({ id: 9999, type: PROJ.SHELL, owner: p.id, team: 0, veh: aa.id, born: game.tick, x: heli.x - 5, y: heli.y + VDEF[heli.type].cy, z: heli.z, vx: 400, vy: 0, vz: 0, life: 2, g: 0, def: VW[4] });
  const n = game.projectiles.length;
  heli.onGround = 0;
  game.updateProjectiles();
  assert.equal(game.projectiles.length, n - 1, 'it burst');
  assert.ok(heli.hp < hp, 'the helicopter is hit');
});

test("the TOW's missile follows its gunner's aim", () => {
  const { game, ps: [p] } = game1(1);
  const tow = game.vehicles.find((v) => v.type === VT.ATGUN);
  board(game, p, tow);
  seconds(game, 1, () => input(p, 0, tow.yaw, 0.15));   // (a little up: clear of the rise in front)
  seconds(game, 0.2, () => input(p, BTN.FIRE, tow.yaw, 0.15));
  const m = game.projectiles.find((pr) => pr.def === VW[5]);
  assert.ok(m && m.guide, 'a guided missile out');
  const heading0 = Math.atan2(m.vx, m.vz);
  seconds(game, 0.6, () => input(p, 0, tow.yaw + 0.5, 0.15));   // the gunner swings aside
  assert.ok(Math.abs(Math.atan2(m.vx, m.vz) - heading0) > 0.1, 'it turned with the aim (the turret slews at its own pace; it meets a house ~25 m out)');
});

test('an emplacement stays put, and its gun keeps to its arc', () => {
  const { game, ps: [p] } = game1(1);
  const nest = game.vehicles.find((v) => v.type === VT.HMG);
  board(game, p, nest);
  const x = nest.x, z = nest.z;
  seconds(game, 2, () => input(p, BTN.SPRINT, nest.yaw + Math.PI, 0, 1));
  assert.equal(nest.x, x); assert.equal(nest.z, z);
  const rel = Math.abs(((nest.turret - nest.yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
  assert.ok(rel <= VDEF[VT.HMG].turret.arc + 1e-6, `within its arc (${rel.toFixed(2)})`);
});

test('the transport flies as a helicopter: it lifts off with its pilot climbing', () => {
  assert.ok(isHeli(VT.TRANSPORT) && isHeli(VT.HELI) && !isHeli(VT.APC));
  const map = { hqs: [], playBound: 180, hardBound: 190, heightAt: () => 5, groundAt: () => 5, solidAt: () => 5, queryBoxes: (a, b, c, d, e, f, out) => { out.length = 0; return out; } };
  const v = createVehicle(0, VT.TRANSPORT, 0, 0, 5, 0, 0);
  for (let i = 0; i < 2 * TICK_RATE; i++) stepVehicle(v, { buttons: BTN.JUMP, yaw: 0, pitch: 0, mx: 0, mz: 0 }, map, DT, { wet: 0 });
  assert.ok(v.y > 9, `climbed (${v.y.toFixed(1)})`);
  assert.equal(v.w.length, SEATS_MAX);
});

// The HC-40's hull is a chain of spheres along it (VDEF[7].hullSpheres): flown nose first at a wall, it stops with its
// nose short of it (one sphere round its middle had let 4 m of fuselage into the wall), and backed into one the same
test('the HC-40 meets a wall with its nose and its tail, not just its middle', () => {
  const wall = { id: 0, min: [-10, 0, -20], max: [10, 30, -19], kind: 0 };   // a wall across its way ahead (-z), 19 m off
  const boxes = (x0, y0, z0, x1, y1, z1, out) => { out.length = 0; if (x1 > wall.min[0] && x0 < wall.max[0] && y1 > wall.min[1] && y0 < wall.max[1] && z1 > wall.min[2] && z0 < wall.max[2]) out.push(wall); return out; };
  const map = { hqs: [], playBound: 180, hardBound: 190, heightAt: () => 0, groundAt: () => 0, solidAt: () => 0, queryBoxes: boxes };
  const v = createVehicle(0, VT.TRANSPORT, 0, 0, 10, 0, 0);
  v.onGround = 0;
  for (let i = 0; i < 8 * TICK_RATE; i++) stepVehicle(v, { buttons: 0, yaw: 0, pitch: 0, mx: 0, mz: 1 }, map, DT, { wet: 0 });
  const nose = v.z - 5.6 - VDEF[VT.TRANSPORT].radius;   // (the front sphere's leading edge; yaw 0 faces -z)
  assert.ok(nose >= wall.max[2] - 0.05, `its nose stopped at the wall (${nose.toFixed(2)} against ${wall.max[2]})`);
  assert.ok(v.z < -9, `it got there (${v.z.toFixed(1)})`);
  const w = createVehicle(1, VT.TRANSPORT, 0, 0, 10, 0, Math.PI);   // facing +z: backing toward the wall
  w.onGround = 0;
  for (let i = 0; i < 8 * TICK_RATE; i++) stepVehicle(w, { buttons: 0, yaw: Math.PI, pitch: 0, mx: 0, mz: -1 }, map, DT, { wet: 0 });
  assert.ok(w.z - 5.6 - VDEF[VT.TRANSPORT].radius >= wall.max[2] - 0.05, `its tail stopped at the wall (${w.z.toFixed(2)})`);
});

test('the HC-40: six seats, its ramp gunner aims out of the back, its hitboxes span the hull', async () => {
  const { seatAim, rayVehicle } = await import('../shared/vehicles.js');
  const D = VDEF[VT.TRANSPORT];
  assert.equal(D.seats.length, SEATS_MAX);
  const v = createVehicle(0, VT.TRANSPORT, 0, 0, 0, 0, 0);   // yaw 0: facing -z
  const d = seatAim(v, 5, 0, 0, [0, 0, 0]);   // asked to aim straight ahead, the ramp gun holds to its arc astern
  assert.ok(d[2] > 0.2, `the ramp gun points back (${d.map((x) => x.toFixed(2))})`);
  // a shot along the side meets the nose, the middle and the aft pylon; one just past the nose or tail misses
  for (const z of [-6.5, 0, 6.2]) assert.ok(rayVehicle(10, 2, z, -1, 0, 0, 50, 0, 0, 0, 0, VT.TRANSPORT), `hit at z ${z}`);
  for (const z of [-7.6, 7.3]) assert.equal(rayVehicle(10, 2, z, -1, 0, 0, 50, 0, 0, 0, 0, VT.TRANSPORT), null, `missed at z ${z}`);
});
