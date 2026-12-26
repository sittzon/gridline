// The alpine winter maps' chairlift (shared/chairlift.js): beside the ski jump on every winter map, out of reach, running
// uphill from its valley station; every chair going round continuously, its seat over the snow along the line.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMap } from '../shared/mapgen.js';
import { biomeOf } from '../shared/biomes.js';
import { drawnGround } from '../shared/skirt.js';
import { skijumpSite } from '../shared/skijump.js';
import { telescopeSite } from '../shared/telescope.js';
import { chairliftSite, chairAt, CHAIRLIFT } from '../shared/chairlift.js';

test('a chairlift beside the ski jump on every alpine winter map', () => {
  const seeds = [];
  for (let s = 1; s <= 100 && seeds.length < 4; s++) if (biomeOf(s) === 'alpineWinter') seeds.push(s);
  for (const seed of seeds) {
    const map = createMap(seed), L = chairliftSite(map, skijumpSite(map, telescopeSite(map)));
    assert.ok(L, `${seed}: a chairlift`);
    for (const p of L.pts) assert.ok(Math.max(Math.abs(p.x), Math.abs(p.z)) >= map.hardBound + CHAIRLIFT.out - 1e-6, `${seed}: out of reach`);
    assert.ok(L.pts[L.pts.length - 1].g >= L.pts[0].g, `${seed}: uphill from the valley station`);
    const loop = 2 * L.len + 2 * Math.PI * CHAIRLIFT.gauge;
    let p = chairAt(L, 0, 0, {});
    for (let t = 0.1; t < loop / CHAIRLIFT.speed; t += 0.1) {
      const q = chairAt(L, 0, t, {});
      assert.ok(Math.hypot(q.x - p.x, q.z - p.z) / 0.1 < CHAIRLIFT.speed * 1.6, `${seed}: no jump at ${t.toFixed(1)} s`);
      const along = (q.x - L.pts[0].x) * L.dx + (q.z - L.pts[0].z) * L.dz;
      if (along > 12 && along < L.len - 12) assert.ok(q.y - drawnGround(map, q.x, q.z) > 1.5, `${seed}: the seat over the snow`);
      p = q;
    }
  }
  assert.equal(chairliftSite(createMap(20), skijumpSite(createMap(20))), null, 'none in the summer (no ski jump)');
});
