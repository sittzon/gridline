// The tank clash on the front (shared/armour.js): past the north or south edge either side of the front's line, out of
// anyone's reach; each bout's tanks roll up, trade fire, a few are knocked out, the survivors pull back before the bout
// ends; the side pressing hits more; the same on every client; none on the archipelago.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMap } from '../shared/mapgen.js';
import { armourSite, armourBout, tankAt, ARMOUR } from '../shared/armour.js';

test('a tank clash past the edge: bouts of tanks rolling up, trading fire and pulling back', () => {
  for (const seed of [1337, 99, 7]) {
    const map = createMap(seed), Q = armourSite(map);
    assert.ok(Q, `${seed}: a clash`);
    assert.deepEqual(armourSite(map).lanes, Q.lanes, `${seed}: the same every time`);
    const mid = (map.hqs[0].x + map.hqs[1].x) / 2;
    assert.ok(Math.abs(Q.x - mid) <= ARMOUR.along && Math.abs(Q.z) > map.half, `${seed}: on the front's line past the north or south edge`);
    for (const team of [0, 1]) assert.equal(Math.sign(Q.lanes[team][0].fx - Q.x), Math.sign(map.hqs[team].x - mid), 'each side on its own side of the line');
    let lost = [0, 0];
    for (let b = 0; b < 40; b++) {
      const P = armourBout(Q, b), o = {};
      assert.deepEqual(armourBout(Q, b), P, 'the same plan every time');
      for (const s of P.shots) {
        assert.ok(s.t < ARMOUR.every - ARMOUR.pull, 'no shot after the pull back begins');
        assert.ok(P.dead[s.team][s.k] >= s.t, 'only a live tank shoots');
      }
      P.dead.forEach((d, t) => { lost[t] += d.filter((x) => x < Infinity).length; });
      if (b % 8) continue;   // (the moves, a bout in eight: each step reads the ground as drawn)
      for (const team of [0, 1]) for (let k = 0; k < ARMOUR.tanks; k++) {
        assert.ok(tankAt(Q, team, k, 0, P, o).gone, 'not on the field as the bout opens');
        let prev = null;
        for (let tau = 0; tau < ARMOUR.every; tau += 1) {
          tankAt(Q, team, k, tau, P, o);
          if (o.gone) { prev = null; continue; }
          assert.ok(Math.max(Math.abs(o.x), Math.abs(o.z)) > map.hardBound, `${seed}: out of anyone's reach`);
          if (prev) assert.ok(Math.hypot(o.x - prev[0], o.z - prev[1]) <= ARMOUR.speed + 0.5, 'no jumps');
          prev = [o.x, o.z];
        }
        tankAt(Q, team, k, ARMOUR.every - 0.01, P, o);
        assert.ok(o.gone || o.dead >= 0, 'the survivors gone by the bout\'s end');
      }
    }
    assert.ok(lost[0] + lost[1] > 40 && lost[0] + lost[1] < 200, `${seed}: a few knocked out a bout (${lost})`);
    assert.ok(Math.abs(lost[0] - lost[1]) < (lost[0] + lost[1]) * 0.35, `${seed}: even when neither presses (${lost})`);
    let pressed = [0, 0];
    for (let b = 0; b < 40; b++) armourBout(Q, b, [true, false]).dead.forEach((d, t) => { pressed[t] += d.filter((x) => x < Infinity).length; });
    assert.ok(pressed[1] > pressed[0], `${seed}: the side pressing knocks out more (${pressed})`);
  }
  assert.equal(armourSite(createMap(42)), null, 'none on the archipelago');
});
