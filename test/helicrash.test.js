// A helicopter meets open water as a floor (stepHeli) and ditches on it; one nobody flies blows up where it hits.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../server/game.js';
import { VT, createVehicle, stepVehicle, newVehEvent } from '../shared/vehicles.js';
import { WATER_LEVEL } from '../shared/map.js';
import { createMap } from '../shared/mapgen.js';
import { BTN, TICK_RATE } from '../shared/constants.js';

const seconds = (game, s, each = () => {}) => { for (let i = 0; i < Math.round(s * TICK_RATE); i++) { each(); game.update(); } };
function openWater(map) {
  for (let r = 0; r < 300; r += 5) for (let a = 0; a < 6.28; a += 0.4) {
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (map.groundAt(x, z, 50) < WATER_LEVEL - 3) return [x, z];
  }
  throw new Error('no open water');
}

test('a helicopter flown down into the sea stops on the water, never under it', () => {
  const map = createMap(42);   // the archipelago
  const [x, z] = openWater(map);
  const v = createVehicle(0, VT.HELI, 0, x, WATER_LEVEL + 10, z, 0);
  const inp = { mx: 0, mz: 0, yaw: 0, pitch: 0, buttons: BTN.CROUCH };
  let low = Infinity;
  for (let i = 0; i < 10 * TICK_RATE; i++) { stepVehicle(v, inp, map, 1 / TICK_RATE, null, newVehEvent()); low = Math.min(low, v.y); }
  assert.ok(low >= WATER_LEVEL - 1e-9, `lowest ${low.toFixed(2)} against the water at ${WATER_LEVEL}`);
  assert.equal(v.onGround, 1);
});

test('a helicopter its pilot bailed out of blows up on hitting the ground', () => {
  const game = new Game({ seed: 1337, bots: 0, log: () => {}, weather: 'clear' });
  seconds(game, 0.2);
  const heli = game.vehicles.find((v) => v.type === VT.HELI && v.alive);
  const hp = heli.hp;
  Object.assign(heli, { y: game.map.heightAt(heli.x, heli.z) + 14, vx: 0, vy: 0, vz: 0, onGround: 0 });
  let t = 0;
  while (heli.alive && t++ < 6 * TICK_RATE) game.update();
  assert.ok(!game.vehicles[heli.id].alive, `wrecked (hp was ${hp})`);
  assert.ok(t < 4 * TICK_RATE, 'as it hit, not burning out later');
});

test('a helicopter sitting on open water is lost after a few seconds', () => {
  const game = new Game({ seed: 42, bots: 0, log: () => {}, weather: 'clear' });
  seconds(game, 0.2);
  const heli = game.vehicles.find((v) => v.type === VT.HELI && v.alive);
  const [x, z] = openWater(game.map);
  Object.assign(heli, { x, z, y: WATER_LEVEL, vx: 0, vy: 0, vz: 0, onGround: 1 });
  seconds(game, 4);
  assert.ok(!game.vehicles[heli.id].alive);
});

test('a short drop with nobody flying only damages a helicopter', () => {
  const game = new Game({ seed: 1337, bots: 0, log: () => {}, weather: 'clear' });
  seconds(game, 0.2);
  const heli = game.vehicles.find((v) => v.type === VT.HELI && v.alive);
  const hp = heli.hp;
  Object.assign(heli, { y: game.map.heightAt(heli.x, heli.z) + 4, vx: 0, vy: 0, vz: 0, onGround: 0 });
  seconds(game, 2);
  const v = game.vehicles[heli.id];
  assert.ok(v === heli && v.alive && v.hp < hp, `damaged, not wrecked (${Math.round(v.hp)} of ${hp})`);
});
