// The alpine summer maps' waterfall (shared/waterfall.js): on some of them, out of reach past the skirt, falling down a
// steep face, its course always going down; off the railway's line and the dam's lake.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMap } from '../shared/mapgen.js';
import { biomeOf } from '../shared/biomes.js';
import { waterfallSite, WATERFALL } from '../shared/waterfall.js';
import { railwaySite } from '../shared/railway.js';
import { damCovers } from '../shared/dam.js';

test('a waterfall down a steep face on some alpine summer maps', () => {
  const seeds = [];
  for (let s = 1; s <= 100 && seeds.length < 8; s++) if (biomeOf(s) === 'alpineSummer') seeds.push(s);
  let got = 0;
  for (const seed of seeds) {
    const map = createMap(seed), rail = railwaySite(map), W = waterfallSite(map, { rail, dam: map.dam });
    if (!W) continue;
    got++;
    const [lx, , lz] = W.pts[0];
    assert.ok(Math.max(Math.abs(lx), Math.abs(lz)) >= map.hardBound + WATERFALL.out - 1e-6, `${seed}: its lip out of reach`);
    assert.ok(W.drop >= WATERFALL.drop, `${seed}: falls ${W.drop.toFixed(0)} m`);
    for (let i = 1; i < W.pts.length; i++) assert.ok(W.pts[i][1] < W.pts[i - 1][1], `${seed}: always down`);
    if (rail) assert.ok(Math.abs(lx - rail.x) >= WATERFALL.clear, `${seed}: off the railway`);
    if (map.dam) assert.ok(!damCovers(map.dam, lx, lz, 40), `${seed}: off the dam's lake`);
  }
  assert.ok(got >= 2, `some of them have one (${got} of ${seeds.length})`);
  assert.equal(waterfallSite(createMap(18)), null, 'none in the winter');
});
