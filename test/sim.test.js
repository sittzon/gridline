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

test('structural support: unsupported blocks collapse', async () => {
  const { supportCosts, damageBox, KIND } = await import('../shared/map.js');
  const m = createMap(1337);
  const cost = supportCosts(m);
  const structural = m.boxes.filter((b) => [KIND.WALL, KIND.ROOF, KIND.CRATE, KIND.SANDBAG].includes(b.kind));
  assert.ok(structural.every((b) => cost[b.id] !== 255), 'every block is supported on an intact map');
  // knock out a whole building's ground row: walls above and the roof must come down, flagged as fell
  const bld = m.buildings[0];
  const ground = bld.wallIds.filter((id) => m.boxes[id].min[1] <= bld.y0 + 0.01);
  const out = [];
  for (const id of ground) damageBox(m, id, 1e6, out);
  for (const id of [...bld.wallIds, ...bld.roofIds]) assert.equal(m.alive[id], 0, `block ${id} should have fallen`);
  assert.ok(out.fell && out.fell.size > 0, 'collapsed blocks are flagged as fell');
  // a crate stacked on another falls when the bottom one is destroyed
  const top = m.boxes.find((b) => b.kind === KIND.CRATE && m.boxes.some((o) => o.kind === KIND.CRATE && Math.abs(o.max[1] - b.min[1]) < 0.03 && Math.abs((o.min[0] + o.max[0]) - (b.min[0] + b.max[0])) < 0.3));
  if (top) {
    const under = m.boxes.find((o) => o.kind === KIND.CRATE && o !== top && Math.abs(o.max[1] - top.min[1]) < 0.03 && Math.abs((o.min[0] + o.max[0]) - (top.min[0] + top.max[0])) < 0.3);
    const o2 = damageBox(m, under.id, 1e6, []);
    assert.equal(m.alive[top.id], 0, 'stacked crate falls');
    assert.ok(o2.fell.has(top.id));
  }
  // a single hole in a wall leaves the blocks above bridging it (masonry spans up to two blocks)
  const m2 = createMap(1337), b2 = m2.buildings[1];
  const g2 = b2.wallIds.find((id) => m2.boxes[id].min[1] <= b2.y0 + 0.01 && !b2.topIds.includes(id));
  const above = b2.wallIds.find((id) => Math.abs(m2.boxes[id].min[1] - m2.boxes[g2].max[1]) < 0.02 && Math.abs(m2.boxes[id].min[0] - m2.boxes[g2].min[0]) < 0.01 && Math.abs(m2.boxes[id].min[2] - m2.boxes[g2].min[2]) < 0.01);
  damageBox(m2, g2, 1e6, []);
  if (above !== undefined) assert.equal(m2.alive[above], 1, 'one-block hole is bridged');
});
