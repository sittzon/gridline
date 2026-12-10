// Bots at a vehicle (server/bots.js BOT_ROCKET, BOT_REACH): the team's launchers take turns at it - BOT_ROCKET.gap s
// between rockets, not a volley from every bot in sight - and nobody fights past its reach.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../server/game.js';
import { BotBrain, BOT_ROCKET, BOT_REACH } from '../server/bots.js';
import { PROJ, TICK_RATE } from '../shared/constants.js';
import { VT } from '../shared/vehicles.js';

function openGround(game) {
  for (let r = 0; r < 160; r += 4) for (let a = 0; a < 6.28; a += 0.4) {
    const x = Math.cos(a) * r, z = Math.sin(a) * r, h = game.map.heightAt(x, z);
    let flat = h > 2;
    for (let d = 6; d <= 48; d += 6) flat = flat && Math.abs(game.map.heightAt(x, z - d) - h) < 0.6 && Math.abs(game.map.heightAt(x + 4, z - d) - h) < 0.6;
    if (flat && game.map.visible(x, h + 1.6, z, x, h + 1.6, z - 45) && game.map.visible(x + 4, h + 1.6, z, x, h + 1.6, z - 45)) return [x, z];
  }
  throw new Error('no open ground');
}

test('bot launchers take turns at a crewed vehicle', () => {
  const game = new Game({ seed: 1337, bots: 3, log: () => {}, weather: 'clear', botDifficulty: 1 });
  for (let i = 0; i < TICK_RATE; i++) game.update();
  const [a, b, crew] = game.players.values();
  const tank = game.vehicles.find((v) => v.type === VT.TANK && v.alive);
  assert.ok(tank, 'a tank on the map');
  const [x, z] = openGround(game);
  for (const p of [a, b, crew]) if (!p.alive) game.spawn(p, 255);
  a.team = b.team = 0; crew.team = 1; crew.bot = null;
  for (const v of game.vehicles) if (v !== tank) for (let k = 0; k < v.occ.length; k++) if ([a.id, b.id, crew.id].includes(v.occ[k])) v.occ[k] = -1;
  Object.assign(tank, { x, z: z - 45, y: game.map.heightAt(x, z - 45), vx: 0, vz: 0, team: 1, hp: 1e6 });
  tank.occ.fill(-1); tank.occ[0] = crew.id; Object.assign(crew.s, { veh: tank.id, seat: 0, x: tank.x, y: tank.y, z: tank.z });
  const shooters = [a, b];
  shooters.forEach((p, i) => {
    Object.assign(p.s, { x: x + i * 4, z, y: game.map.heightAt(x + i * 4, z), vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, onGround: 1, veh: -1, mag: p.s.mag.map((m, k) => (k === 1 ? 1 : m)), reserve: p.s.reserve.map((r, k) => (k === 1 ? 20 : r)) });
    p.bot = new BotBrain(game, p); p.bot.yaw = 0; p.bot.skill = 1; p.bot.goal = null;
  });
  const fired = [];
  const seen = new Set();
  for (let i = 0; i < 12 * TICK_RATE; i++) {
    for (const p of shooters) { p.s.x = x + shooters.indexOf(p) * 4; p.s.z = z; p.health = 100; }   // (held where they stand, unhurt)
    tank.hp = 1e6;
    game.update();
    for (const q of game.projectiles) if (q.type === PROJ.ROCKET && !seen.has(q.id) && (q.owner === a.id || q.owner === b.id)) { seen.add(q.id); fired.push(game.tick); }
  }
  assert.ok(fired.length >= 2, `the bots do fire at it (${fired.length} rockets)`);
  // (fixed numbers, not BOT_ROCKET.gap's: two bots each with a rocket up would otherwise fire within a tick or two)
  assert.ok(BOT_ROCKET.gap >= 3, 'the gap holds a few seconds');
  for (let i = 1; i < fired.length; i++) assert.ok(fired[i] - fired[i - 1] >= TICK_RATE * 2.5, `rockets ${(fired[i] - fired[i - 1]) / TICK_RATE} s apart: no volley`);
  assert.ok(fired.length <= 5, `${fired.length} rockets in 12 s`);
});

test("bots' reach: on foot under 100 m even the best, mounted guns under 120", () => {
  assert.ok(BOT_REACH.foot + BOT_REACH.footSkill < 100 && BOT_REACH.avenge <= 100 && BOT_REACH.gun < 120);
});
