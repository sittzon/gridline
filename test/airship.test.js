// The airship (shared/airship.js): on the countryside, desert and both alpine biomes' maps, flying a figure 8
// high over the map from the map and the clock alone, far out of reach.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMap } from '../shared/mapgen.js';
import { airshipCourse, airshipAt, AIRSHIP } from '../shared/airship.js';

test('where it flies: a figure 8 high over the map at an even pace, nose first, the same for everyone, always in sight', () => {
  for (const key of [1337, '42@desert', 20, 18]) {
    const map = createMap(key), C = airshipCourse(map);
    assert.ok(C, `${key}: an airship`);
    let prev = airshipAt(C, 0);
    for (let t = 1; t < C.T * 1.1; t += 1) {
      const o = airshipAt(C, t);
      assert.ok(o.y > 200, `${key}: high up`);
      assert.ok(Math.hypot(o.x, o.z) < Math.hypot(AIRSHIP.a, AIRSHIP.b / 2) + AIRSHIP.off + 1, `${key}: over the battlefield, never out of sight`);
      const step = Math.hypot(o.x - prev.x, o.z - prev.z);
      assert.ok(Math.abs(step - AIRSHIP.speed) < 0.3, `${key}: at its pace (${step.toFixed(1)} m/s)`);
      // its nose along the way it moves
      const yaw = Math.atan2(-(o.x - prev.x), -(o.z - prev.z)), dy = Math.abs(((o.yaw - yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
      assert.ok(dy < 0.1, `${key}: nose first`);
      prev = o;
    }
    const a = airshipAt(C, 50), b = airshipAt(C, 50 + C.T);
    assert.ok(Math.hypot(a.x - b.x, a.z - b.z) < 0.01, `${key}: round again after a lap`);
    assert.deepEqual(airshipAt(C, 123.4), airshipAt(airshipCourse(createMap(key)), 123.4), `${key}: the same on every client`);
  }
  assert.equal(airshipCourse(createMap(42)), null, 'not over the archipelago');
});

test('deploying from the airship: held until it is over the battlefield, out of the cabin falling free, down by parachute; none in a strike round or with the airdrop off', async () => {
  const { Game } = await import('../server/game.js'), { AIRSHIP_SPAWN, SHIP_JUMP, TICK_RATE, BTN } = await import('../shared/constants.js');
  const { shipOver, shipWait, shipDoor } = await import('../shared/airship.js'), { mulberry32 } = await import('../fieldkit/core/math.js');
  const random = Math.random; Math.random = mulberry32(4);
  try {
    const g = new Game({ seed: 1337, bots: 4, log: () => {}, weather: 'clear', airdrop: true }), C = airshipCourse(g.map), at = () => airshipAt(C, g.tick / TICK_RATE);
    // a lap: over the battlefield a good part of it, and shipWait agrees with looking
    let over = 0; const T = Math.round(C.T);
    for (let t = 0; t < T; t++) if (shipOver(g.map, airshipAt(C, t))) { over++; assert.equal(shipWait(g.map, C, t), 0); }
    assert.ok(over / T > 0.12 && over / T < 0.7, `over it ${Math.round(over / T * 100)}% of a lap`);
    // to half a minute and more before it's there, then ask
    let t0 = 0; while (shipOver(g.map, airshipAt(C, t0)) || shipWait(g.map, C, t0, false, 400) > 20 || shipWait(g.map, C, t0, false, 400) < 15) t0++;
    g.tick = t0 * TICK_RATE;
    const p = [...g.players.values()].find((q) => q.bot); p.bot = null;
    const mate = [...g.players.values()].find((q) => q.bot && q.team !== p.team);
    p.s.alive = 0; p.respawnTick = g.tick; p.spawnChoice = AIRSHIP_SPAWN; assert.ok(g.airshipOpen());
    const asked = g.tick; while (!p.alive && g.tick - asked < 40 * TICK_RATE) { assert.ok(!shipOver(g.map, at()) || g.tick - asked > 14 * TICK_RATE); g.update(); }
    assert.ok(p.alive, 'out as it came over'); assert.ok((g.tick - asked) / TICK_RATE >= 14, 'held until then');
    assert.ok(p.s.chute && p.s.chute !== 2, 'falling free'); const o = at();
    assert.ok(Math.hypot(p.s.x - o.x, p.s.z - o.z) < 20 && o.y - p.s.y > SHIP_JUMP.under - 1 && o.y - p.s.y < SHIP_JUMP.under + 5, 'beside its cabin');
    assert.ok(Math.hypot(...['x', 'z'].map((k) => shipDoor(o, 0)[k] - shipDoor(o, 1)[k])) > 6, 'a door a side');
    let seq = 0, down = 0;
    for (let i = 0; i < 90 * TICK_RATE && !down; i++) { p.inputs.length = 0; p.inputs.push({ seq: ++seq, buttons: i === 120 ? BTN.JUMP : 0, yaw: 0, pitch: 0, mx: 0, mz: 0, weapon: 0, renderTick: g.tick }); g.update(); if (!p.alive) break; if (p.s.onGround) down = i / TICK_RATE; }
    assert.ok(down > 20 && p.alive, `down alive after ${down.toFixed(0)} s`);
    // a bot does it by itself
    if (mate.alive) g.kill(mate, null, 0, false, true);
    g.tick = t0 * TICK_RATE + 25 * TICK_RATE; mate.respawnTick = g.tick; mate.bot.shipRoll = mate.respawnTick; mate.bot.byShip = true; mate.spawnChoice = -1; mate.bot.chooseSpawn();
    assert.equal(mate.spawnChoice, AIRSHIP_SPAWN);
    let jumped = false, landed = false;
    for (let i = 0; i < 90 * TICK_RATE && !landed; i++) { g.update(); if (mate.alive && mate.s.chute) jumped = true; if (jumped && mate.s.chute === 0) landed = mate.alive; if (jumped && !mate.alive) break; }
    assert.ok(jumped && landed, 'a bot opens its own and lands');
    assert.equal(new Game({ seed: 1337, bots: 0, log: () => {} }).airshipOpen(), false, 'off with the airdrop');
    g.strike = {}; assert.equal(g.airshipOpen(), false, 'none in a strike round');
  } finally { Math.random = random; }
});
