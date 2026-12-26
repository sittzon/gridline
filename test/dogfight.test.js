// The dogfight over the edge (shared/dogfight.js): a fighter of each side circling past the north or south edge, never
// jumping, the one behind firing; a kill (when its side goes) comes down out past where anyone can go; the same on
// every client; on every biome.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMap } from '../shared/mapgen.js';
import { dogfightField, fightPlan, fightKill, jetIn, lagAt, DOGFIGHT } from '../shared/dogfight.js';

test('a dogfight past the edge: circling, firing in bursts, now and then one shot down out of reach', () => {
  const D = DOGFIGHT;
  for (const seed of [1337, 99, 18, 42]) {
    const map = createMap(seed), F = dogfightField(map);
    assert.ok(F && F.sites.every((S) => Math.abs(S.cz) > map.half && S.cy > 100), `${seed}: over the north and south edges, well up`);
    let kills = 0, fired = 0;
    for (let n = 0; n < 24; n++) {
      const P = fightPlan(F, n), K = fightKill(F, P, () => true);
      assert.deepEqual(fightPlan(F, n), P, 'the same plan every time');
      assert.equal(fightKill(F, P, () => false), null, 'no kill when neither side goes');
      if (K) {
        kills++;
        assert.ok(Math.max(Math.abs(K.crash[0]), Math.abs(K.crash[2])) >= map.hardBound + D.keep, `${seed}: it comes down out of reach`);
        assert.ok(K.uCrash > K.uHit && K.killer === 1 - K.victim);
      }
      const prev = [null, null];
      for (let tau = 0; tau < D.every; tau += 0.25) for (const team of [0, 1]) {
        const o = jetIn(F, P, K, team, tau, {});
        if (o) {
          assert.ok(Number.isFinite(o.x + o.y + o.z + o.yaw + o.pitch + o.roll), 'a pose');
          if (prev[team]) assert.ok(Math.hypot(o.x - prev[team][0], o.y - prev[team][1], o.z - prev[team][2]) < 160 * 0.25, `${seed}: no jumps (slot ${n}, ${tau})`);
          if (o.firing) { fired++; assert.ok(o.hit < 0 && Math.abs(lagAt(tau - D.entry)) < D.reach, 'firing only when close behind'); }
          if (K && K.victim === team && tau - D.entry > K.uHit) assert.ok(o.hit >= 0 && !o.firing, 'shot down');
        }
        prev[team] = o ? [o.x, o.y, o.z] : null;
      }
      assert.equal(jetIn(F, P, K, 0, D.entry + D.fight + D.exit + 1), null, 'gone before the next');
    }
    assert.ok(kills > 4 && kills < 24 && fired > 0, `${seed}: some fights end in a kill (${kills}), guns firing`);
  }
});
