// The transport planes' pass at a round's start, and on call after it (shared/flyover.js, PASS): the path clears the ground and holds its
// height over the drop zone; soldiers who pick the Airdrop wait for the ramp, leave it one at a time and come down alive
// under their canopies.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../server/game.js';
import { createMap } from '../shared/mapgen.js';
import { passPath, rampAt } from '../shared/flyover.js';
import { PASS, AIRDROP_SPAWN, TICK_RATE } from '../shared/constants.js';
import { mulberry32 } from '../fieldkit/core/math.js';

test('the pass: in over its HQ, its ramp open inside the combat area, clear of the ground', () => {
  for (const level of [1337, 42]) {
    const map = createMap(level);
    for (const team of [0, 1]) {
      const P = passPath(map, team), [t0, t1] = P.drop;
      assert.ok(t1 - t0 > 4, `${level}/${team}: the ramp open ${(t1 - t0).toFixed(1)} s`);
      for (let t = 0; t <= P.dur; t += 0.25) {
        const o = P.at(t), inside = Math.abs(o.x) < map.hardBound && Math.abs(o.z) < map.hardBound;
        if (inside) assert.ok(o.y - map.heightAt(o.x, o.z) >= PASS.clear - 0.5, `${level}/${team}: ${(o.y - map.heightAt(o.x, o.z)).toFixed(1)} m over the ground at ${t} s`);
        if (t >= t0 && t <= t1) {
          const r = rampAt(P, t);
          assert.ok(Math.abs(r.x) < map.playBound && Math.abs(r.z) < map.playBound, 'jumpers leave over the combat area');
          assert.ok(r.y - map.heightAt(r.x, r.z) > PASS.agl - 5, 'high enough for the canopy');
        }
      }
      // it flies in over its own half, toward the other HQ
      const a = P.at(t0), hq = map.hqs[team], foe = map.hqs[1 - team];
      assert.ok(Math.hypot(a.x - hq.x, a.z - hq.z) < Math.hypot(a.x - foe.x, a.z - foe.z), 'the ramp opens over its own side');
    }
  }
});

test('the airdrop: jumpers wait for the ramp, leave one at a time and land alive', () => {
  const random = Math.random; Math.random = mulberry32(5);
  try {
    const g = new Game({ seed: 1337, bots: 6, log: () => {}, weather: 'clear', airdrop: true });
    assert.equal(g.passes.length, 2, 'a plane a side as the round starts');
    const bots = [...g.players.values()].filter((p) => p.bot);
    for (const p of bots) p.spawnChoice = AIRDROP_SPAWN;   // (sticky while the jump can be had: Bot.chooseSpawn)
    const left = new Map(), down = new Map();   // (down: each one as he touched down - on the ground or a roof - alive, and whether his canopy was packed away)
    for (let i = 0; i < 75 * TICK_RATE; i++) {
      g.update();
      for (const p of bots) if (left.has(p.id) && !down.has(p.id) && (!p.alive || p.s.onGround)) {
        down.set(p.id, { alive: p.alive, chute: p.s.chute });
      }
      for (const p of bots) if (p.alive && !left.has(p.id)) {
        const q = g.passFor(p.team), t = (g.tick - q.tick0) / TICK_RATE;
        left.set(p.id, { tick: g.tick, t, y: p.s.y, agl: p.s.y - g.map.heightAt(p.s.x, p.s.z), chute: p.s.chute, team: p.team, P: q.path });
      }
    }
    assert.equal(left.size, bots.length, 'every one jumped');
    for (const team of [0, 1]) {
      const js = [...left.values()].filter((j) => j.team === team).sort((a, b) => a.tick - b.tick);
      for (const j of js) {
        assert.ok(j.t >= j.P.drop[0] - 1e-6 && j.t <= j.P.drop[1] + 1e-6, `left the ramp while it was open (${j.t.toFixed(2)} s)`);
        assert.equal(j.chute, 3, 'falling free, the parachute armed');
        assert.ok(j.agl > PASS.agl - 10, `high up (${j.agl.toFixed(0)} m)`);
      }
      for (let k = 1; k < js.length; k++) assert.ok(js[k].tick - js[k - 1].tick >= Math.round(PASS.every * TICK_RATE), 'one at a time');
    }
    // (as each touched down, not at the end: landed, the bots fight, and one may be shot by then)
    for (const p of bots) {
      const d = down.get(p.id);
      assert.ok(d, `${p.name} came down`);
      assert.ok(d.alive, `${p.name} came down alive`);
      assert.equal(d.chute, 0, 'the canopy packed away');
    }
    // once the ramp has shut the choice is gone: a late one deploys at a base
    const late = bots[0];
    assert.ok(!g.airdropOpen(late.team), 'the jump is over');
  } finally { Math.random = random; }
});

test('on call: no plane on a schedule; asking for the Airdrop musters one, others join it, then it sets out', () => {
  const random = Math.random; Math.random = mulberry32(11);
  try {
    const g = new Game({ seed: 1337, bots: 0, log: () => {}, weather: 'clear', airdrop: true });
    const first = g.passes.map((q) => q.tick0);
    for (let i = 0; i < 8 * 60 * TICK_RATE; i++) g.update();   // (8 minutes, no one asking: no plane after the round's first)
    assert.deepEqual(g.passes.map((q) => q.tick0), first, 'nothing on a schedule');
    assert.ok(!g.airdropOpen(0) && !g.airdropOpen(1));
    // the first to ask: a plane musters PASS.muster s, then sets out; asking again meanwhile doesn't call another
    const at = g.tick;
    g.callPass(0);
    const q = g.passFor(0);
    assert.equal(q.tick0, at + Math.round(PASS.muster * TICK_RATE), 'it sets out once the muster runs out');
    assert.ok(g.airdropOpen(0), 'the jump can be picked while it musters');
    assert.ok(!g.airdropOpen(1), 'the other side has none for it');
    for (let i = 0; i < 3 * TICK_RATE; i++) g.update();
    g.callPass(0);
    assert.equal(g.passFor(0), q, 'one plane for everyone who asks meanwhile');
    // its ramp opens PASS.muster + drop[0] s after the ask; once it shuts the next ask calls a new one
    while ((g.tick - q.tick0) / TICK_RATE <= q.path.drop[1]) g.update();
    assert.ok(!g.airdropOpen(0));
    g.callPass(0);
    assert.notEqual(g.passFor(0), q, 'a new plane');
    assert.ok(g.passes.includes(q), 'the last one stays in the sky till it\'s done');
    // a new round: the opening pass for both sides, and nothing else
    g.resetRound();
    assert.equal(g.passes.length, 2);
  } finally { Math.random = random; }
});

test('a dead soldier who picks the Airdrop with no plane coming calls one, and jumps from it', () => {
  const random = Math.random; Math.random = mulberry32(3);
  try {
    const g = new Game({ seed: 1337, bots: 2, log: () => {}, weather: 'clear', airdrop: true });
    for (let i = 0; i < 90 * TICK_RATE; i++) g.update();   // (the opening pass long gone)
    const p = [...g.players.values()].find((q) => q.bot);
    p.bot = null; if (p.alive) g.kill(p, null, 0, false, true);
    assert.ok(!g.airdropOpen(p.team));
    p.respawnTick = g.tick; p.spawnChoice = AIRDROP_SPAWN;
    const asked = g.tick;
    while (!p.alive && g.tick - asked < 60 * TICK_RATE) g.update();
    assert.ok(p.alive, 'jumped');
    const q = g.passFor(p.team), waited = (g.tick - asked) / TICK_RATE;
    assert.ok(waited >= PASS.muster + q.path.drop[0] - 0.2, `waited ${waited.toFixed(1)} s: the muster, then the flight in`);
    assert.ok(p.s.chute && p.s.chute !== 2, 'out of the door, the parachute armed');
  } finally { Math.random = random; }
});

test('the two sides\' planes pass well apart, and every side keeps a drop zone', async () => {
  const { createMap } = await import('../shared/mapgen.js');
  const { passPath } = await import('../shared/flyover.js');
  for (const seed of [1337, 7, 18, 28, 42, 84, 99]) {
    const map = createMap(seed), P = [0, 1].map((t) => passPath(map, t)), a = {}, b = {};
    for (const p of P) assert.ok(p.drop[1] > p.drop[0], `${seed}: team ${p.team} has a drop zone`);
    let sep = Infinity;
    for (let t = 0; t < Math.min(P[0].dur, P[1].dur); t += 0.5) { P[0].at(t, a); P[1].at(t, b); sep = Math.min(sep, Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)); }
    assert.ok(sep > 95, `${seed}: ${sep.toFixed(0)} m apart at their closest`);   // (40 m across; both past the middle, one higher)
  }
});

test('the usual route: one gentle curve in past the middle of the battle, off the way it was curving, under the airship', async () => {
  const { airshipCourse } = await import('../shared/airship.js');
  const { dropFault, dropLine } = await import('../shared/flyover.js');
  for (const seed of [1337, 7, 18, 20, 47, 99]) {
    const map = createMap(seed), ship = airshipCourse(map), n = map.flags.length;
    const mid = [map.flags.reduce((s, f) => s + f.x, 0) / n / 2, map.flags.reduce((s, f) => s + f.z, 0) / n / 2];   // (half way between the map's and the flags')
    for (const team of [0, 1]) {
      const P = passPath(map, team), what = `${seed}/${team}`, line = dropLine(P, 5), turn = P.W.turn.at(-1);
      assert.equal(dropFault({ ...P.route, agl: PASS.agl }, map.playBound), null, what);
      const near = Math.min(...line.map(([x, z]) => Math.hypot(x - mid[0], z - mid[1])));
      assert.ok(near > PASS.mid * 0.8 && near < PASS.mid * 1.25, `${what}: ${near.toFixed(0)} m past the middle`);
      assert.ok(Math.abs(turn) > 0.15 && Math.abs(turn) < 0.7, `${what}: turned ${(turn * 57.3).toFixed(0)} degrees over its drop zone`);
      const o = {}, was = {}, e = P.at(P.drop[1] + 7, {});
      assert.ok(Math.sign(turn) === P.k && Math.sign(e.roll) === -P.k, `${what}: leaves the way it was curving`);
      if (ship) assert.ok(ship.y - P.alt >= 24, `${what}: ${(ship.y - P.alt).toFixed(0)} m under the airship`);
      for (let t = 0.05; t < P.dur; t += 0.05) {   // smoothly: its speed even, no jump in its heading or bank
        P.at(t, o); P.at(t - 0.05, was);
        assert.ok(Math.abs(Math.hypot(o.x - was.x, o.z - was.z) / 0.05 - PASS.speed) < 0.5, `${what}: at ${t.toFixed(2)} s`);
        assert.ok(Math.abs(Math.sin(o.yaw - was.yaw)) < 0.016 && Math.abs(o.roll - was.roll) < 0.03, `${what}: turns smoothly at ${t.toFixed(2)} s`);
      }
    }
  }
});

test('a route of a map’s own may bend: through its points, no sharper than the plane can turn, never out of the combat area', async () => {
  const { dropFault, dropLine } = await import('../shared/flyover.js');
  const map = createMap(1337), via = [[-60, 0], [50, 0]], own = { from: [-120, 60], via, to: [120, 60], agl: 150, left: true };
  assert.equal(dropFault(own, map.playBound), null);
  const P = passPath(Object.create(map, { saved: { value: { airdrop: [own, null] } } }), 0), line = dropLine(P, 1), o = {};
  for (const [x, z] of [own.from, ...via, own.to]) assert.ok(Math.min(...line.map((p) => Math.hypot(p[0] - x, p[1] - z))) < 0.6, `through ${x}, ${z}`);
  assert.ok(Math.abs((P.drop[1] - P.drop[0]) * PASS.speed - P.W.L) < 1e-6 && P.W.L > 270, 'the ramp open all along the curve');
  P.at((P.lead + P.W.knots[1]) / PASS.speed, o); assert.ok(o.roll < -0.2, 'its right wing down in a bend to the right');
  for (const [bad, why] of [[{ via: [[0, -20], [10, -20]] }, /25 m apart/], [{ from: [-30, 60], via: [[0, -60]], to: [30, 60] }, /turn that sharply/], [{ from: [-172, 40], via: [[-130, -120], [130, -172]], to: [172, 40] }, /out of the combat area/],
    [{ via: [[0, 400]] }, /inside the combat area/], [{ via: Array.from({ length: 7 }, (_, k) => [-90 + k * 30, 60]) }, /6 points/]]) assert.match(dropFault({ ...own, ...bad }, map.playBound), why);
});

test('a map’s own route: from one end to the other at its height, set out from out of sight, off to the side it says', async () => {
  const { dropFault } = await import('../shared/flyover.js');
  for (const level of [1337, 18]) {   // (400 and 600 m, flat and mountains)
    const map = createMap(level), far = map.hardBound, most = map.playBound - PASS.inside;
    const usual = [0, 1].map((t) => { const P = passPath(map, t); return [P.dur, P.alt, P.drop, P.at(P.drop[0])]; });
    for (const left of [false, true]) for (const [from, to] of [[[-100, 90], [60, -80]], [[most, most], [most, -most]], [[0, 60], [0, -60]]]) {
      const own = { from, to, agl: 120, left }, P = passPath(Object.create(map, { saved: { value: { airdrop: [null, own] } } }), 1), [t0, t1] = P.drop, what = `${level} ${from} to ${to}${left ? ' left' : ''}`;
      assert.equal(dropFault(own, map.playBound), null, what);
      const a = P.at(t0), b = P.at(t1), o = P.at(0);
      assert.ok(Math.hypot(a.x - from[0], a.z - from[1]) < 0.01 && Math.hypot(b.x - to[0], b.z - to[1]) < 0.01, `${what}: the ramp opens at one end and shuts at the other`);
      assert.ok(Math.max(Math.abs(o.x), Math.abs(o.z)) >= far + PASS.unseen - 0.01, `${what}: sets out past where anyone can go`);
      let low = Infinity;
      for (let t = 0; t <= P.dur; t += 0.25) {
        P.at(t, o);
        const up = o.y - map.heightAt(o.x, o.z);
        if (Math.abs(o.x) < far && Math.abs(o.z) < far) assert.ok(up >= PASS.clear - 0.5, `${what}: ${up.toFixed(1)} m over the ground at ${t} s`);
        if (t >= t0 && t <= t1) low = Math.min(low, up);
      }
      assert.ok(low >= 119.5, `${what}: ${low.toFixed(1)} m over its drop zone`);
      // off to that side once it's past, its inner wing down
      const e = P.at(P.dur), side = (e.x - b.x) * -(to[1] - from[1]) + (e.z - b.z) * (to[0] - from[0]), mid = P.at(t1 + (PASS.runOn + PASS.R * PASS.turn / 2) / PASS.speed);
      assert.ok(left ? side < 0 && mid.roll > 0.3 : side > 0 && mid.roll < -0.3, `${what}: turns ${left ? 'left' : 'right'}`);
    }
    // the other side's is the usual one still, and a map with none as it was
    const M = Object.create(map, { saved: { value: { airdrop: [null, { from: [0, 60], to: [0, -60], agl: 120, left: false }] } } });
    assert.deepEqual([0].map((t) => { const P = passPath(M, t); return [P.dur, P.alt, P.drop, P.at(P.drop[0])]; }), usual.slice(0, 1));
  }
  assert.match(dropFault({ from: [0, 0], to: [50, 0], agl: 150, left: false }, 188), /at least 120 m/);
  assert.match(dropFault({ from: [180, 0], to: [0, 0], agl: 150, left: false }, 188), /inside the combat area/);
  assert.match(dropFault({ from: [-90, 0], to: [90, 0], agl: 40, left: false }, 188), /100 to 250 m/);
});

test('where to jump: a soldier leaves the ramp where they picked along the drop zone, the end a little short of it', async () => {
  const { jumpTime } = await import('../shared/flyover.js');
  const random = Math.random; Math.random = mulberry32(9);
  try {
    const g = new Game({ seed: 1337, bots: 2, log: () => {}, weather: 'clear', airdrop: true });
    for (let i = 0; i < 90 * TICK_RATE; i++) g.update();
    const p = [...g.players.values()].find((q) => q.bot);
    p.bot = null; if (p.alive) g.kill(p, null, 0, false, true);
    p.respawnTick = g.tick; p.spawnChoice = AIRDROP_SPAWN; p.dropAt = 0.9;
    while (!p.alive) g.update();
    const q = g.passFor(p.team), t = (g.tick - q.tick0) / TICK_RATE, [a, b] = q.path.drop;
    assert.ok(Math.abs(t - jumpTime(q.path, 0.9)) < 0.1, `left at ${t.toFixed(2)} s`);
    assert.ok(t > a + (b - a) * 0.8, 'well along the drop zone');
    assert.equal(jumpTime(q.path, 1), b - PASS.jumpEnd, 'the end: room for a few in line');
    assert.equal(jumpTime(q.path, 0), a);
  } finally { Math.random = random; }
});
