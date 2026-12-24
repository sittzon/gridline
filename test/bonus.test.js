// Bonus points beyond the kill (shared/constants.js BONUS, server/game.js): a kill assist for whoever did their
// share of the damage, the driver's share of their crew's kills, a medic's points for the hit points they heal.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../server/game.js';
import { BONUS, CLASS, KW, TICK_RATE, PLAYER } from '../shared/constants.js';

function trio() {
  const game = new Game({ seed: 1337, bots: 3, log: () => {}, weather: 'clear' });
  for (let i = 0; i < TICK_RATE; i++) game.update();
  const [a, b, e] = game.players.values();
  // (on foot, all three: now and then a bot had boarded a vehicle in that first second, which carried it off from the others)
  for (const p of [a, b, e]) { p.bot = null; if (!p.alive) game.spawn(p, 255); game.leaveVehicle(p, true); }
  a.team = b.team = 0; e.team = 1;
  return { game, a, b, e };
}

test('a kill assist: whoever did their share of the damage lately', () => {
  const { game, a, b, e } = trio();
  const b0 = b.score;
  game.damage(e, 30, b, KW.RIFLE);
  game.damage(e, 500, a, KW.RIFLE);
  assert.equal(e.alive, false);
  assert.equal(b.score - b0, 15 + BONUS.assist, 'its damage points and the assist');
  // too little damage: no assist
  game.spawn(e, 255); e.health = PLAYER.maxHealth;
  const b1 = b.score;
  game.damage(e, BONUS.assistMin - 5, b, KW.RIFLE);
  game.damage(e, 500, a, KW.RIFLE);
  assert.equal(b.score - b1, Math.round((BONUS.assistMin - 5) * 0.5), 'no assist under assistMin');
});

test("the driver's bonus: their gunner's kill", () => {
  const { game, a, b, e } = trio();
  const v = game.vehicles.find((x) => x.alive && x.occ.length >= 2 && !x.occ.some((o) => o >= 0));
  assert.ok(v, 'a vehicle with two seats');
  v.occ[0] = b.id; v.occ[1] = a.id; v.team = 0;
  Object.assign(b.s, { veh: v.id, seat: 0 }); Object.assign(a.s, { veh: v.id, seat: 1 });
  const b0 = b.score;
  game.damage(e, 500, a, KW.MG);
  assert.equal(e.alive, false);
  assert.ok(b.score - b0 >= BONUS.driverKill, `the driver paid ${b.score - b0}`);
  // the gunner driving themself gets nothing extra
  assert.equal(game.crewDriver(b), null);
});

test("a medic's points for the hit points they heal", () => {
  const { game, a, b } = trio();
  b.cls = CLASS.MEDIC;
  Object.assign(a.s, { x: b.s.x + 1, z: b.s.z, y: b.s.y });
  a.health = 20; a.lastDamageTick = game.tick;
  const s0 = b.score;
  for (let i = 0; i < 4 * TICK_RATE; i++) { a.s.x = b.s.x + 1; a.s.z = b.s.z; game.update(); }
  const healed = a.health - 20;
  assert.ok(healed >= 20, `healed ${healed}`);
  assert.ok(b.score - s0 >= healed * BONUS.heal - BONUS.healStep, `paid ${b.score - s0} for ${healed} hp`);
});
