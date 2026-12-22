// Where a soldier stands and looks as they deploy at a base (shared/lookout.js, Game.spawnSpot): never in or against a
// parked vehicle, and a player toward the front with an open view - the first view had been a parked helicopter's flank.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../server/game.js';
import { MapFiles } from '../server/maps.js';
import { around, frontYaw, lookOut, LOOKOUT } from '../shared/lookout.js';
import { VT, distToVehicle, createVehicle } from '../shared/vehicles.js';

const maps = new MapFiles(), wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const flat = { hqs: [{ x: -150, z: 0 }, { x: 150, z: 0 }], flags: [{ x: -60, z: 60 }, { x: 60, z: 0 }], bushes: [], raycast: (x, y, z, dx, dy, dz, t) => ({ t, kind: null }) };

test('the front is the nearest flag not held, else the enemy HQ', () => {
  const to = (x, z, X, Z) => Math.atan2(-(X - x), -(Z - z));
  assert.equal(frontYaw(flat, [-1, -1], 0, -150, 0), to(-150, 0, -60, 60));
  assert.equal(frontYaw(flat, [0, -1], 0, -150, 0), to(-150, 0, 60, 0));
  assert.equal(frontYaw(flat, [0, 0], 0, -150, 0), -Math.PI / 2);   // (east)
  assert.equal(frontYaw(flat, [1, 1], 1, 150, 0), Math.PI / 2);
});

test('the view turns aside from a helicopter parked in the way, and only as far as it must', () => {
  const heli = createVehicle(0, VT.HELI, 0, -142, 0, 0, 0), front = -Math.PI / 2;
  const open = lookOut(flat, around(flat, [], -150, 0), -150, 0, 0, front);
  assert.equal(open.yaw, front); assert.equal(open.open, 1);
  const A = around(flat, [heli], -150, 0), l = lookOut(flat, A, -150, 0, 0, front);
  const turn = LOOKOUT.turn; LOOKOUT.turn = 0; const straight = lookOut(flat, A, -150, 0, 0, front); LOOKOUT.turn = turn;
  assert.ok(Math.abs(wrap(l.yaw - front)) > 0.3 && Math.abs(wrap(l.yaw - front)) <= turn * LOOKOUT.step + 1e-9, `turned ${l.yaw - front}`);
  assert.ok(l.open > straight.open + 0.2, `${straight.open} -> ${l.open}`);
});

test('at both HQs players deploy clear of every hull with an open view', () => {
  for (const level of [18, 99]) {
    const g = new Game({ levels: [level], maps, bots: 0, log: () => {}, weather: 'clear' });
    for (const team of [0, 1]) for (let n = 0; n < 12; n++) {
      const pt = { id: 255, ...g.map.hqs[team] }, [x, z, yaw] = g.spawnSpot({ team, bot: null }, pt), y = g.map.heightAt(x, z);
      for (const v of g.vehicles) assert.ok(distToVehicle(v, x, y + 1, z) > LOOKOUT.room, `${level} team ${team}: ${x} ${z} by a vehicle of type ${v.type}`);
      const A = around(g.map, g.vehicles, x, z), l = lookOut(g.map, A, x, y, z, frontYaw(g.map, g.flags.map((f) => f.owner), team, x, z));
      assert.ok(l.open > 0.75, `${level} team ${team}: open ${l.open}`);
      assert.ok(Math.abs(wrap(l.yaw - yaw)) < 1e-9);
    }
  }
});

test('a bot keeps off the vehicles too', () => {
  const g = new Game({ levels: [18], maps, bots: 0, log: () => {}, weather: 'clear' });
  for (let i = 0; i < 6; i++) for (let n = 0; n < 6; n++) {
    const pt = i < g.map.flags.length ? { id: i, x: g.map.flags[i].x, z: g.map.flags[i].z } : { id: 255, ...g.map.hqs[0] };
    const [x, z] = g.spawnSpot({ team: 0, bot: {} }, pt), y = g.map.heightAt(x, z);
    for (const v of g.vehicles) assert.ok(distToVehicle(v, x, y + 1, z) > LOOKOUT.room);
  }
});
