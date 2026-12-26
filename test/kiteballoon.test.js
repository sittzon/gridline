// The observation balloons (shared/kiteballoon.js): each side's on its winch behind its own HQ out of anyone's reach,
// steady on its cable unless struck; struck, it comes down burning, its observers jump and land, and a new one is
// winched up before the slot ends; the fighter's run dives at it from over the battlefield; none on the archipelago.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMap } from '../shared/mapgen.js';
import { drawnGround } from '../shared/skirt.js';
import { kiteSites, kiteAt, kiteStart, fighterAt, observerAt, KITE } from '../shared/kiteballoon.js';

test('a balloon behind each HQ, struck now and then and winched up again', () => {
  for (const seed of [1337, 99, 18, 20, 7]) {
    const map = createMap(seed), sites = kiteSites(map);
    assert.deepEqual(kiteSites(map).map((S) => S && S.winch), sites.map((S) => S && S.winch), `${seed}: the same every time`);
    for (const S of sites) {
      assert.ok(S, `${seed}: both sides fly one`);
      assert.equal(Math.sign(S.winch.x), Math.sign(map.hqs[S.team].x), 'behind its own HQ');
      assert.ok(Math.abs(S.winch.x) > map.hardBound, `${seed}: out of anyone's reach`);
      // steady on its cable when not struck
      const a = kiteAt(S, 10, false, {}), b = kiteAt(S, 200, false, {});
      assert.ok(a.cable && a.burn < 0 && a.y - S.winch.y > KITE.alt - 5);
      assert.ok(Math.abs(a.x - b.x) < 1e-9 && Math.abs(a.y - b.y) < 4, 'it holds its place');
      // struck: down burning, its wreck on the ground, then a new one back up before the slot ends
      let prev = kiteAt(S, 0, true, {}), landed = false;
      for (let tau = 0.25; tau < KITE.every; tau += 0.25) {
        const o = kiteAt(S, tau, true, {});
        if (o.down >= 0) landed = true;
        if (o.burn >= 0 && o.down < 0) assert.ok(o.y >= drawnGround(map, o.x, o.z, S.mean) - 1, `${seed}: never under the ground`);
        assert.ok(Math.hypot(o.x - prev.x, o.y - prev.y, o.z - prev.z) < 15 || prev.gone || o.gone || prev.down >= 0, `${seed}: no jumps at ${tau}`);
        prev = o;
      }
      assert.ok(landed, `${seed}: it comes down`);
      const end = kiteAt(S, KITE.every - 0.5, true, {});
      assert.ok(end.cable && end.up > 0.99, `${seed}: a new one is up before the next slot (${end.up.toFixed(2)})`);
      // the fighter dives at it and passes; the observers jump, come down and land
      const f = fighterAt(S, KITE.at - 1, {});
      assert.ok(f && f.firing && Math.abs(f.y - (S.winch.y + KITE.alt)) < 20, 'firing as it closes');
      assert.equal(fighterAt(S, 10, {}), null, 'not before its run');
      for (const j of [0, 1]) {
        assert.equal(observerAt(S, j, KITE.at, {}), null, 'aboard till it jumps');
        let down = false;
        for (let tau = KITE.at; tau < KITE.at + 90; tau += 0.5) { const q = observerAt(S, j, tau, {}); if (q && q.down >= 0) down = true; }
        assert.ok(down, `${seed}: observer ${j} lands`);
      }
    }
  }
  assert.deepEqual(kiteSites(createMap(42)), [null, null], 'none on the archipelago');
  assert.equal(kiteStart(1, 3) - kiteStart(0, 3), KITE.every / 2);
});
