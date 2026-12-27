// Bots ride along in a helicopter a human flies (server/bots.js heliLift / thinkHeliRider): set down near them, they may
// run for it and climb in behind the pilot; aloft it's left alone, and nobody takes the pilot's seat.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../server/game.js';
import { HELI_BOARD } from '../server/bots.js';
import { TICK_RATE } from '../shared/constants.js';
import { VT  } from '../shared/vehicles.js';
import { mulberry32 } from '../fieldkit/core/math.js';

const seconds = (game, s, each = () => {}) => { for (let i = 0; i < Math.round(s * TICK_RATE); i++) { each(); game.update(); } };
const stand = (game, p, x, z) => { Object.assign(p.s, { x, z, y: game.map.heightAt(x, z) + 0.05, vx: 0, vz: 0, vy: 0, onGround: 1 }); };
function openGround(game) {
  for (let r = 0; r < 180; r += 4) for (let a = 0; a < 6.28; a += 0.5) {
    const x = Math.cos(a) * r, z = Math.sin(a) * r, h = game.map.heightAt(x, z);
    let flat = h > 2;
    for (const [dx, dz] of [[8, 0], [-8, 0], [0, 8], [0, -8]]) flat = flat && Math.abs(game.map.heightAt(x + dx, z + dz) - h) < 0.4;
    if (flat && game.map.raycast(x, h + 3, z, 0, -1, 0, 3.2).kind !== 2) return [x, z];
  }
  throw new Error('no open ground');
}

function setup(seed) {
  const random = Math.random; Math.random = mulberry32(seed);
  const game = new Game({ seed: 1337, bots: 3, log: () => {}, weather: 'clear' });
  seconds(game, 1);
  const ps = [...game.players.values()];
  for (const p of ps) { p.team = 0; if (!p.alive) game.spawn(p, 255); }
  const [pilot, ...bots] = ps;
  pilot.bot = null;   // the human
  const heli = game.vehicles.find((v) => v.type === VT.HELI && v.alive);
  const [x, z] = openGround(game);
  Object.assign(heli, { x, z, y: game.map.heightAt(x, z), vx: 0, vy: 0, vz: 0, team: 0, onGround: 1 });
  stand(game, pilot, x + 2, z);
  assert.ok(game.tryEnter(pilot) && pilot.s.seat === 0, 'the human flies it');
  return { game, pilot, bots, heli, x, z, restore: () => { Math.random = random; } };
}

test('bots near a landed helicopter a human flies climb in behind the pilot', () => {
  const chance = HELI_BOARD.chance; HELI_BOARD.chance = 1;
  const { game, pilot, bots, heli, x, z, restore } = setup(3);
  try {
    seconds(game, 0.05, () => bots.forEach((b, i) => stand(game, b, x + 12, z + (i ? 6 : -6))));
    const boarded = new Set();
    seconds(game, 8, () => {
      heli.vx = heli.vz = heli.vy = 0;
      for (const b of bots) if (b.s.veh === heli.id) { boarded.add(b.id); assert.notEqual(b.s.seat, 0, 'never the pilot\'s seat'); }
    });
    assert.equal(boarded.size, bots.length, `every bot climbed in (${boarded.size})`);
    assert.equal(heli.occ[0], pilot.id, 'the human still flies it');
    game.leaveVehicle(pilot, true);
    seconds(game, 0.5, () => { heli.vx = heli.vz = heli.vy = 0; });
    assert.ok(bots.every((b) => b.s.veh < 0), 'the pilot gone, they get out too');
  } finally { HELI_BOARD.chance = chance; restore(); }
});

test('bots leave a helicopter alone while it is aloft, or flown by a bot', () => {
  const chance = HELI_BOARD.chance; HELI_BOARD.chance = 1;
  const { game, pilot, bots, heli, x, z, restore } = setup(4);
  try {
    const ground = game.map.heightAt(x, z);
    seconds(game, 4, () => {
      Object.assign(heli, { y: ground + 8, vx: 0, vy: 0, vz: 0, onGround: 0 });
      bots.forEach((b, i) => stand(game, b, x + 12, z + (i ? 6 : -6)));
    });
    assert.ok(bots.every((b) => b.s.veh < 0 && b.bot.wantVeh !== heli), 'nobody runs for it at 8 m up');
    assert.equal(bots[0].bot.heliBoardable(heli, 30), false);
    heli.y = ground; heli.onGround = 1;
    assert.equal(bots[0].bot.heliBoardable(heli, 30), true, 'set down, it is');
    pilot.bot = bots[0].bot;   // (as if a bot flew it)
    assert.equal(bots[1].bot.heliBoardable(heli, 30), false, 'not behind a bot pilot');
    pilot.bot = null;
  } finally { HELI_BOARD.chance = chance; restore(); }
});

test('bailing out high: the parachute arms, opens when jump is pressed - not by the jump still held from the climb - and lands its soldier unhurt; left shut it is a death', async () => {
  const { BTN } = await import('../shared/constants.js');
  const { game, pilot, heli, x, z, restore } = setup(5);
  try {
    for (const p of game.players.values()) if (p !== pilot) p.bot = null;   // (nobody else moving or shooting)
    const g = game.map.heightAt(x, z);
    Object.assign(heli, { y: g + 60, onGround: 0 });
    game.syncOccupant(pilot, heli);
    game.leaveVehicle(pilot, true);
    assert.equal(pilot.s.chute, 3, 'armed: falling free');
    let seq = pilot.lastSeq || 0; const press = (buttons) => { pilot.inputs.length = 0; pilot.inputs.push({ seq: ++seq, buttons, yaw: 0, pitch: 0, mx: 0, mz: 0, weapon: 0, renderTick: game.tick }); };
    let opened = -1, t = 0, minY = Infinity, health = pilot.health;
    seconds(game, 25, () => {
      t++;
      const s = pilot.s;
      if (s.chute === 2 && opened < 0) { opened = t; minY = s.y - game.map.heightAt(s.x, s.z); }
      if (t === 20) assert.notEqual(s.chute, 2, 'the key held as he left opens nothing');
      press(t < 20 || (t > 40 && t < 50) ? BTN.JUMP : 0);
    });
    assert.ok(opened > 0, 'it opened');
    assert.ok(minY > 40, `well above the ground when it opened (${minY.toFixed(0)} m)`);
    assert.equal(pilot.s.chute, 0, 'packed away once down');
    assert.ok(pilot.s.onGround && pilot.alive, 'on the ground, alive');
    assert.equal(pilot.health, health, 'unhurt');
    // never opened: a death
    Object.assign(heli, { x, z, y: g + 60, onGround: 0, alive: true, vx: 0, vy: 0, vz: 0 }); pilot.s.veh = heli.id; pilot.s.seat = 0; heli.occ[0] = pilot.id;
    game.syncOccupant(pilot, heli); game.leaveVehicle(pilot, true);
    seconds(game, 6, () => press(0));
    assert.ok(!pilot.alive, 'left shut');
    // low: nothing to arm (a hop out of a hovering helicopter)
    const { game: g2, pilot: p2, heli: h2, x: x2, z: z2, restore: r2 } = setup(6);
    r2();
    Object.assign(h2, { y: g2.map.heightAt(x2, z2) + 5, onGround: 0 }); g2.syncOccupant(p2, h2); g2.leaveVehicle(p2, true);
    assert.equal(p2.s.chute, 0);
  } finally { restore(); }
});

test('getting out of a helicopter set down on a roof: beside it on the roof, not down in the street', () => {
  const game = new Game({ level: '42@desert', bots: 1, log: () => {}, weather: 'clear' }), m = game.map;
  const [x, z] = [83, 31];   // a flat-roofed house on this map, its roof ~3.5 m up (found by a sweep of the roofs)
  const top = 200 - m.raycast(x, 200, z, 0, -1, 0, 300).t;
  assert.ok(top - m.heightAt(x, z) > 3, 'a roof well over the street');
  const heli = game.vehicles.find((v) => v.type === VT.HELI && v.alive);
  Object.assign(heli, { x, z, y: top + 1.5, yaw: 0, vx: 0, vy: 0, vz: 0, onGround: 0 });
  seconds(game, 2);   // (no pilot: it drops onto the roof)
  assert.ok(heli.alive && heli.onGround && Math.abs(heli.y - top) < 0.1, `set down on the roof: y ${heli.y.toFixed(2)} against ${top.toFixed(2)}`);
  const p = [...game.players.values()][0];
  if (!p.alive) game.spawn(p, 255);
  p.bot = null;
  heli.occ[0] = p.id; p.s.veh = heli.id; p.s.seat = 0;
  for (const seat of [0, 1]) {
    p.s.veh = heli.id; p.s.seat = seat; heli.occ[seat] = p.id;
    game.leaveVehicle(p, true);
    assert.ok(Math.abs(p.s.y - top) < 0.3, `seat ${seat}: out at the roof's height (${p.s.y.toFixed(2)}, roof ${top.toFixed(2)})`);
    assert.ok(Math.hypot(p.s.x - x, p.s.z - z) < 6, 'beside the helicopter');
    assert.ok(!p.s.chute && !p.safeFall, 'no parachute, no fall');
  }
  seconds(game, 1.5);   // standing there: still on the roof
  assert.ok(Math.abs(p.s.y - top) < 0.3 && p.s.onGround, `still on the roof: y ${p.s.y.toFixed(2)}`);
});
