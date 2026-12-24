// The class gadgets on Q (GADGETS; server/game.js throwGadget, smokeBlocks, the PROJ.SMOKE / PROJ.MINE projectiles):
// a rifleman's smoke grenade pops after its fuse into a cloud that bots can't see through and that clears in time, an
// engineer's AT mine lies where it's set down and an enemy ground vehicle over it is wrecked (a friendly one isn't),
// and each class has its own cooldown and cap.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../server/game.js';
import { BTN, CLASS, PROJ, SMOKE, MINE, GADGETS, TICK_RATE, KW } from '../shared/constants.js';
import { VT, VDEF } from '../shared/vehicles.js';

const seconds = (game, s) => { for (let i = 0; i < Math.round(s * TICK_RATE); i++) game.update(); };
function openGround(game) {
  for (let r = 0; r < 120; r += 4) for (let a = 0; a < 6.28; a += 0.5) {
    const x = Math.cos(a) * r, z = Math.sin(a) * r, h = game.map.heightAt(x, z);
    let flat = h > 2;
    for (const [dx, dz] of [[8, 0], [-8, 0], [0, 8], [0, -8]]) flat = flat && Math.abs(game.map.heightAt(x + dx, z + dz) - h) < 0.4;
    if (flat && game.map.raycast(x, h + 3, z, 0, -1, 0, 3.2).kind !== 2) return [x, z];
  }
  throw new Error('no open ground');
}
function soldier(cls) {
  const game = new Game({ seed: 1337, bots: 2, log: () => {}, weather: 'clear' });
  seconds(game, 1);
  const ps = [...game.players.values()];
  for (const p of ps) { p.bot = null; if (!p.alive) game.spawn(p, 255); game.leaveVehicle(p, true); }
  const [p] = ps; p.cls = cls; p.team = 0;
  const [x, z] = openGround(game);
  Object.assign(p.s, { x, z, y: game.map.heightAt(x, z) + 0.05, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, onGround: 1, switchT: 0 });
  return { game, p, x, z };
}
let seq = 1;
const press = (p, buttons) => p.inputs.push({ seq: seq++, buttons, yaw: p.s.yaw, pitch: p.s.pitch, mx: 0, mz: 0, weapon: 0, renderTick: 0 });
const tap = (game, p, b) => { press(p, b); game.update(); press(p, 0); game.update(); };
const mine = (game, p) => game.projectiles.filter((pr) => pr.type === PROJ.MINE && pr.owner === p.id);

test('every class has its gadget: smoke, a first aid kit, an AT mine', () => {
  assert.equal(GADGETS[CLASS.RIFLEMAN].proj, PROJ.SMOKE);
  assert.equal(GADGETS[CLASS.MEDIC].proj, PROJ.KIT);
  assert.equal(GADGETS[CLASS.ENGINEER].proj, PROJ.MINE);
});

test("a rifleman's smoke: pops after its fuse, hides what's behind it from bots, clears in time; one at a time", () => {
  const { game, p, x, z } = soldier(CLASS.RIFLEMAN);
  p.s.pitch = -0.6;   // (lobbed just ahead)
  tap(game, p, BTN.GADGET);
  assert.equal(game.projectiles.filter((pr) => pr.type === PROJ.SMOKE).length, 1, 'thrown');
  tap(game, p, BTN.GADGET);
  assert.equal(game.projectiles.filter((pr) => pr.type === PROJ.SMOKE).length, 1, 'no second while one is out or cooling down');
  assert.equal(game.smokes.length, 0, 'not before its fuse');
  seconds(game, SMOKE.fuse + SMOKE.grow + 0.2);
  assert.equal(game.smokes.length, 1, 'popped');
  const c = game.smokes[0];
  assert.ok(Math.hypot(c.x - x, c.z - z) < 15, 'near the thrower');
  // a line straight through the cloud's middle is blocked; one well over it isn't
  assert.equal(game.smokeBlocks(c.x - 20, c.y, c.z, c.x + 20, c.y, c.z), true);
  assert.equal(game.smokeBlocks(c.x - 20, c.y + 15, c.z, c.x + 20, c.y + 15, c.z), false);
  seconds(game, SMOKE.dur);
  assert.equal(game.smokeBlocks(c.x - 20, c.y, c.z, c.x + 20, c.y, c.z), false, 'cleared');
  assert.equal(game.smokes.length, 0);
});

test("an engineer's AT mine: set down ahead and lying still; a friendly jeep over it is spared, an enemy one wrecked", () => {
  const { game, p } = soldier(CLASS.ENGINEER);
  tap(game, p, BTN.GADGET);
  seconds(game, MINE.arm + 0.5);
  const [m] = mine(game, p);
  assert.ok(m && m.rest, 'down and still');
  assert.ok(Math.hypot(m.x - p.s.x, m.z - p.s.z) < 3, 'a pace or so ahead');
  const jeep = game.vehicles.find((v) => v.type === VT.JEEP && v.alive);
  const park = (team) => { jeep.team = team; Object.assign(jeep, { x: m.x, z: m.z, y: game.map.heightAt(m.x, m.z), vx: 0, vz: 0, vy: 0 }); };
  park(0); seconds(game, 0.3);
  assert.equal(mine(game, p).length, 1, 'ours: not set off');
  assert.ok(jeep.alive);
  park(1);
  // (the jeep's own driver isn't needed: a vehicle over it is enough)
  let hit = null; const dv = game.damageVehicle;
  game.damageVehicle = function (v, amount, by, kw) { if (v === jeep) hit = { amount, kw }; return dv.call(this, v, amount, by, kw); };
  seconds(game, 0.2);
  game.damageVehicle = dv;
  assert.equal(mine(game, p).length, 0, 'set off');
  assert.deepEqual(hit, { amount: MINE.vehDmg, kw: KW.MINE });
  assert.ok(!jeep.alive || jeep.hp <= 0, 'the jeep is wrecked');
  assert.ok(MINE.vehDmg * 2 >= VDEF[VT.TANK].hp, 'two take a tank');
});

test("an engineer has at most MINE.max down at once, one every cooldown", () => {
  const { game, p } = soldier(CLASS.ENGINEER);
  for (let i = 0; i < MINE.max + 2; i++) { tap(game, p, BTN.GADGET); seconds(game, MINE.cooldown + 0.1); }
  assert.equal(mine(game, p).length, MINE.max);
});
