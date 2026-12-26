// The air war (shared/airwar.js): each side's pair flies sorties without a jump, over the airship, across the
// battlefield (under the enemy's flak while over its half), alternating with the other side's.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMap } from '../shared/mapgen.js';
import { airWar, jetAt, AIRWAR } from '../shared/airwar.js';

test('sorties cross the battlefield high up, alternating sides, without a jump', () => {
  for (const seed of [1337, 18]) {
    const map = createMap(seed), W = airWar(map, 240);
    for (const team of [0, 1]) {
      let p = null, over = 0, inMap = 0, flights = 0;
      for (let t = 0; t < 2 * AIRWAR.every; t += 0.1) {
        const o = jetAt(W, team, 0, t, {});
        if (!o) { p = null; continue; }
        if (!p) flights++;
        else assert.ok(Math.hypot(o.x - p.x, o.z - p.z) / 0.1 < AIRWAR.speed * 1.05, `${seed}: no jump`);
        assert.ok(o.y > 300, `${seed}: high over the airship`);
        if (o.over) { over++; assert.equal(Math.sign(o.x), -Math.sign(map.hqs[team].x), `${seed}: flak only over the enemy's half`); }
        if (Math.abs(o.x) < map.half && Math.abs(o.z) < map.half) inMap++;
        p = o;
      }
      assert.ok(flights >= 2 && over > 0 && inMap > 50, `${seed}: team ${team} flies sorties across the battlefield`);
      const w = jetAt(W, team, 1, team * AIRWAR.every / 2 + 3, {}), l = jetAt(W, team, 0, team * AIRWAR.every / 2 + 3, {});
      assert.ok(w && Math.hypot(w.x - l.x, w.z - l.z) < 80, `${seed}: the wingman close by`);
    }
    const a = jetAt(W, 0, 0, 3, {}), b = jetAt(W, 1, 0, 3, {});
    assert.ok(a && !b, `${seed}: the sides take turns`);
  }
});
