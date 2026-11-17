// Headless simulation soak test: bots fight a full round without errors.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../server/game.js';
import { createMap } from '../shared/map.js';

test('map generation is deterministic', () => {
  const a = createMap(42), b = createMap(42);
  assert.equal(a.boxes.length, b.boxes.length);
  assert.deepEqual(Array.from(a.heights.slice(0, 500)), Array.from(b.heights.slice(0, 500)));
});

test('bots play: kills, captures, destruction', () => {
  const g = new Game({ bots: 16, log: () => {} });
  const ticks = 60 * 240;
  let maxDestroyed = 0, maxInVeh = 0, vehDestroyed = 0;
  const vehKills = 0;
  const origDestroy = g.destroyVehicle.bind(g);
  g.destroyVehicle = (...a) => { vehDestroyed++; return origDestroy(...a); };
  for (let i = 0; i < ticks; i++) {
    g.update(); maxDestroyed = Math.max(maxDestroyed, g.destroyed.length);
    maxInVeh = Math.max(maxInVeh, [...g.players.values()].filter((p) => p.s.veh >= 0).length);
  }
  const kills = [...g.players.values()].reduce((a, p) => a + p.kills, 0);
  const owned = g.flags.filter((f) => f.owner >= 0).length;
  console.log({ kills, owned, tickets: g.tickets, destroyed: maxDestroyed, alive: [...g.players.values()].filter(p => p.alive).length,
    vehKills, maxInVeh, vehDestroyed, craters: g.map.craters.length });
  assert.ok(maxInVeh > 0, 'bots should use vehicles');
  assert.ok(kills > 5, 'bots should get kills');
  assert.ok(owned >= 2, 'bots should capture flags');
});

test('bot difficulty scales bot skill and is broadcast', () => {
  const g = new Game({ bots: 8, log: () => {}, botDifficulty: 0.9 });
  const bots = [...g.players.values()].filter((p) => p.bot);
  const avg = () => bots.reduce((a, p) => a + p.bot.skill, 0) / bots.length;
  const hi = avg();
  g.setBotDifficulty(0.1);
  assert.ok(avg() < hi - 0.5, `skill should drop (${hi} -> ${avg()})`);
  assert.ok(g.evCount > 0, 'difficulty change is sent to clients');
  for (let i = 0; i < 60 * 20; i++) g.update();
});
