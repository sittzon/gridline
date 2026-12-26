// The artillery duel (shared/artillery.js): a battery for each side past the skirt behind its own HQ on every map but
// the archipelago's, out of reach; salvos alternate between the sides, each gun a ripple after the last, and every shell
// lands past where anyone can go, round the other side's battery.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMap } from '../shared/mapgen.js';
import { biomeOf } from '../shared/biomes.js';
import { artillerySites, salvo, ARTY } from '../shared/artillery.js';

test('each side has a battery behind its HQ, out of reach', () => {
  for (const seed of [1337, 6, 10, 18]) {
    const map = createMap(seed), A = artillerySites(map);
    for (const team of [0, 1]) {
      const B = A[team];
      assert.ok(B, `${seed}: team ${team}'s battery`);
      assert.equal(Math.sign(B.x), Math.sign(map.hqs[team].x), `${seed}: behind its own HQ`);
      for (const g of B.guns) assert.ok(Math.max(Math.abs(g.x), Math.abs(g.z)) > map.hardBound + 15, `${seed}: out of reach`);
      assert.equal(B.guns.length, ARTY.guns);
    }
  }
  const s = [...Array(100).keys()].map((i) => i + 1).find((i) => biomeOf(i) === 'islands');
  assert.deepEqual(artillerySites(createMap(s)), [null, null], 'none on the archipelago (its sides fire from the sea)');
});

test('salvos alternate, ripple, and land out of reach round the enemy battery', () => {
  const target = { x: 420, z: 60, keep: 380 };
  const a = salvo(0, 10, target, 7, { at: [], land: [], t: [] }), b = salvo(1, 10, target, 7, { at: [], land: [], t: [] });
  assert.equal(b.at[0] - a.at[0], ARTY.every / 2, 'the other side fires halfway between');
  for (let k = 1; k < ARTY.guns; k++) assert.ok(Math.abs(a.at[k] - a.at[k - 1] - ARTY.ripple) < 1e-9, 'a ripple');
  for (let k = 0; k < ARTY.guns; k++) {
    assert.ok(Math.abs(a.t[k] - a.at[k] - ARTY.flight) < 1e-9, 'its flight');
    const [x, z] = a.land[k];
    assert.ok(x >= target.keep && Math.hypot(x - target.x, z - target.z) <= ARTY.spread + 50, 'out of reach, round the target');
  }
  assert.deepEqual(salvo(0, 10, target, 7, { at: [], land: [], t: [] }).land, a.land, 'the same on every client');
});
