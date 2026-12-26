// The railway viaduct past the skirt and its train (shared/railway.js): on the countryside and both alpine biomes' maps, out
// of anyone's reach (in the mountains opposite the dam); the train crossing one way, gone a while, crossing back.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMap } from '../shared/mapgen.js';
import { railwaySite, trainAt, RAILWAY } from '../shared/railway.js';

test('a viaduct behind an HQ, out of reach', () => {
  for (const key of [1337, 7, 20, 18]) {
    const map = createMap(key), Q = railwaySite(map);
    assert.ok(Q, `${key}: a railway`);
    assert.ok(Math.abs(Q.x) > map.hardBound + 20, `${key}: out of reach`);
    if (map.dam) assert.equal(Math.sign(Q.x), -map.dam.side, `${key}: the other side from the dam`);
    const arches = Q.spans.filter((s) => s.g < Q.y - 1.5);
    assert.ok(arches.length >= 12, `${key}: arches to see (${arches.length})`);
  }
  assert.equal(railwaySite(createMap(42)), null, 'none on the archipelago');
  assert.equal(railwaySite(createMap('42@desert')), null, 'none in the desert');
});

test('its train: along the line at its speed, each crossing the other way, gone between', () => {
  const R = RAILWAY;
  let prev = null, crossings = 0, gone = 0;
  for (let t = 0; t < 1400; t += 1) {
    const T = trainAt(t, 7);
    if (!T) { gone++; if (prev) crossings++; prev = null; continue; }
    if (prev) { assert.ok(Math.abs(T.z - prev.z - prev.dir * R.speed) < 0.01, 'at its speed'); assert.equal(T.dir, prev.dir); }
    assert.equal(T.cars.length, R.cars + 1);
    prev = { z: T.z, dir: T.dir };
  }
  assert.ok(crossings >= 3 && gone > 100, `crossings ${crossings}, gone ${gone} s`);
});
