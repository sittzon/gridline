// What the bots make of the battle as a side (server/tactics.js, bots.js pickGoal / comeRound / think): they spread over the
// flags, know only of enemies somebody has seen, come in from the side, hold a flag from cover and keep the gun on where
// an enemy went out of sight.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../server/game.js';
import { MapFiles } from '../server/maps.js';
import { TACTICS, sideView, flagScore, wanted, flankSpot, postAt, threatTo, moveFacing } from '../server/tactics.js';
import { FLAG, TICK_RATE } from '../shared/constants.js';

const maps = new MapFiles();
const make = (bots = 16, seed = 1337) => { const g = new Game({ maps, seed, bots, log: () => {} }); for (let i = 0; i < 400 && [...g.players.values()].filter((p) => p.alive).length < bots; i++) g.update(); return g; };
const put = (g, p, x, z) => Object.assign(p.s, { x, z, y: g.map.heightAt(x, z), vx: 0, vy: 0, vz: 0, veh: -1 });
const again = (g) => { g._tactics = null; };

test('a flag with enough of ours on the way is left for one with nobody', () => {
  const g = make(), ours = [...g.players.values()].filter((p) => p.team === 0), me = ours[0];
  g.flags.forEach((f) => { f.owner = 1; });
  for (const p of g.players.values()) { p.bot.goalFlag = -1; p.bot.target = null; p.spotUntil = 0; }
  const [a, b] = g.map.flags, mid = [(a.x + b.x) / 2, (a.z + b.z) / 2];
  for (const p of ours) if (p !== me) p.bot.goalFlag = 0;
  again(g);
  assert.equal(sideView(g, 0).bound[0], ours.length - 1);
  assert.ok(ours.length - 1 >= TACTICS.want, 'enough of them for the flag');
  assert.ok(flagScore(g, 0, 1, ...mid, me.bot) > flagScore(g, 0, 0, ...mid, me.bot) + 3, 'the empty one, though both are as far');
  for (const p of ours) p.bot.goalFlag = -1;
  again(g);
  assert.ok(Math.abs(flagScore(g, 0, 1, ...mid, me.bot) - flagScore(g, 0, 0, ...mid, me.bot)) < 1e-6, 'nobody going to either: the same');
});

test('an enemy nobody has seen is not counted; one spotted, or on a flag of ours, is', () => {
  const g = make(), foe = [...g.players.values()].find((p) => p.team === 1), f = g.map.flags[0];
  for (const p of g.players.values()) { p.bot.target = null; p.spotUntil = 0; if (p !== foe) put(g, p, g.map.hqs[p.team].x, g.map.hqs[p.team].z); }
  g.flags[0].owner = 1; put(g, foe, f.x + 5, f.z); again(g);
  assert.equal(sideView(g, 0).foes[0], 0, 'unseen');
  foe.spotUntil = g.tick + 100; foe.spotTeam = 0; again(g);
  assert.equal(sideView(g, 0).foes[0], 1, 'spotted');
  foe.spotUntil = 0; g.flags[0].owner = 0; again(g);
  const v = sideView(g, 0);
  assert.equal(v.foes[0], 1, 'on a flag of ours');
  assert.ok(wanted(g, 0, v, 0) >= 3, 'worth holding');
});

test('from the side: well round from the way he comes, on dry ground inside the combat area', () => {
  let found = 0;
  for (const seed of [1337, 7, 18]) {
    const g = make(2, seed), m = g.map;
    m.flags.forEach((f, i) => { for (let a = 0; a < 6.28; a += 0.5) {
      const x = f.x + Math.sin(a) * 100, z = f.z + Math.cos(a) * 100;
      if (Math.abs(x) > m.playBound || Math.abs(z) > m.playBound) continue;
      const at = flankSpot(g, i, x, z, 1); if (!at) continue; found++;
      const b = Math.atan2(at[0] - f.x, at[1] - f.z), off = Math.abs(Math.atan2(Math.sin(b - a), Math.cos(b - a)));
      assert.ok(off > 0.85 && off < 1.6 && m.heightAt(...at) > -0.61 && Math.abs(at[0]) < m.playBound && Math.abs(at[1]) < m.playBound);
    } });
  }
  assert.ok(found > 40, `${found} ways round`);
});

test('holding a flag: a place in its circle, more often than not behind something', () => {
  const g = make(4), me = [...g.players.values()][0];
  let n = 0;
  g.map.flags.forEach((f, i) => { for (let k = 0; k < 10; k++) { const at = postAt(g, me.bot, i); if (!at) continue; n++; assert.ok(Math.hypot(at[0] - f.x, at[1] - f.z) < FLAG.radius); } assert.equal(threatTo(g, me.team, i).length, 2); });
  assert.ok(n > g.map.flags.length * 6, `${n} places`);
});

test('walking one way with the gun another', () => {
  for (const want of [0, 1, 2.5, -2]) for (const yaw of [0, 0.7, -3]) {
    const [mx, mz] = moveFacing(want, yaw), x = -Math.sin(yaw) * mz + Math.cos(yaw) * mx, z = -Math.cos(yaw) * mz - Math.sin(yaw) * mx;   // (sim.js moveOnFoot)
    assert.ok(Math.abs(x + Math.sin(want)) < 1e-9 && Math.abs(z + Math.cos(want)) < 1e-9);
  }
});

test('in a battle: spread over the flags, some from the side, some holding from cover, guns kept on the last enemy seen', () => {
  const g = make(32); let share = 0, n = 0, flank = 0, post = 0, lost = 0;
  for (let t = 0; t < 120 * TICK_RATE; t++) {
    g.update(); if (t % 60) continue;
    for (const team of [0, 1]) {
      const to = g.map.flags.map(() => 0); let all = 0;
      for (const p of g.players.values()) if (p.team === team && p.alive) { const b = p.bot; if (b.goalFlag >= 0) { to[b.goalFlag]++; all++; } if (b.flank) flank++; if (b.post && b.goal === b.post.at) post++; if (b.lost && g.tick < b.lost.until) lost++; }
      if (all > 5) { share += Math.max(...to) / all; n++; }
    }
  }
  assert.ok(share / n < 0.6, `${(share / n * 100).toFixed(0)}% of a side on one flag`);
  assert.ok(flank && post && lost, `${flank} from the side, ${post} at a post, ${lost} on the last seen`);
});
