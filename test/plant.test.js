// The countryside maps' power station (shared/plant.js): on every countryside map (Opus Crossing too) and no other, out
// past the combat area away from the HQs, over dry ground; solid, its colliders in the live map.
import test from 'node:test';
import assert from 'node:assert/strict';
import { liveMap } from '../shared/map.js';
import { createMap } from '../shared/mapgen.js';
import { biomeOf } from '../shared/biomes.js';
import { decodeMap } from '../shared/mapfile.js';
import { readSavedMap } from '../server/library.js';
import { plantSite, PLANT } from '../shared/plant.js';

const country = [];
for (let s = 1; s <= 100 && country.length < 6; s++) if (biomeOf(s) === 'countryside') country.push(s);

test('the power station: countryside maps only', () => {
  assert.equal(plantSite(createMap(18)), null, 'none in the mountains');
  assert.equal(plantSite(createMap(42)), null, 'none on the archipelago');
});

test('it stands out past the combat area, on dry ground, and is solid', () => {
  const maps = country.map((s) => [s, createMap(s)]);
  maps.push(['opus-crossing', liveMap(decodeMap(readSavedMap('map:opus-crossing', { dir: 'maps', log: () => {} }).bytes))]);
  for (const [name, map] of maps) {
    const P = map.plant;
    assert.ok(P, `${name}: a power station`);
    for (const p of P.parts) {
      const r = p.kind === 'tower' ? p.r0 : p.kind === 'hall' ? Math.hypot(p.L, p.D) / 2 : p.r0;
      assert.ok(Math.abs(p.z) - r > map.playBound + 10, `${name}: its ${p.kind} out past the line (${(Math.abs(p.z) - r).toFixed(0)})`);
      assert.ok(p.y + PLANT.foot > -1.5, `${name}: its ${p.kind} not in water`);
    }
    // a shot at a tower from the combat area's line stops on it
    const t = P.parts.find((p) => p.kind === 'tower'), s = Math.sign(t.z);
    const hit = map.raycast(t.x, t.y + 40, s * map.playBound, 0, 0, s, 400);
    assert.ok(hit.box?.plant, `${name}: a shot hits its tower`);
  }
});
