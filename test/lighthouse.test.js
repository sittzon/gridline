// The islands' lighthouses (shared/lighthouse.js): where the lanterns stand and how their beams turn.
import test from 'node:test';
import assert from 'node:assert/strict';
import { LIGHTHOUSE, lighthouses, beamOf } from '../shared/lighthouse.js';
import { createMap } from '../shared/mapgen.js';

const map = { props: [{ t: 'bench', x: 0, y: 1, z: 0 }, { t: 'lighthouse', x: -45, y: 14, z: 94, s: 1 }, { t: 'lighthouse', x: 40, y: 3, z: -8, s: 0.5 }] };

test('the lanterns stand at the top of the lighthouses, and only there', () => {
  const L = lighthouses(map);
  assert.deepEqual(L.map((l) => [l.x, l.y, l.z]), [[-45, 14 + LIGHTHOUSE.lamp, 94], [40, 3 + LIGHTHOUSE.lamp / 2, -8]]);
  assert.deepEqual(lighthouses({}), []);
});

test('two beams back to back, turning evenly on the clock alone', () => {
  const [L] = lighthouses(map), a = beamOf(L, 0, 100), b = beamOf(L, 1, 100);
  for (const d of [a, b]) assert.ok(Math.abs(Math.hypot(...d) - 1) < 1e-9 && d[1] > 0);
  assert.ok(Math.abs(a[0] + b[0]) < 1e-9 && Math.abs(a[2] + b[2]) < 1e-9);
  for (const t of [0, 3.7, 5000]) {
    const p = beamOf(L, 0, t), q = beamOf(L, 0, t + LIGHTHOUSE.turn / 4), r = beamOf(L, 0, t + LIGHTHOUSE.turn);
    assert.ok(Math.abs(p[0] * q[0] + p[2] * q[2]) < 1e-6, 'a quarter turn on');
    assert.ok(Math.hypot(p[0] - r[0], p[2] - r[2]) < 1e-6, 'the same after a turn');
  }
});

test('nobody on the ground stands in a beam: it leaves the lantern over their heads and climbs', () => {
  const half = LIGHTHOUSE.len / 15.5;   // (fx.beam's spill at its far end, m either side; as wide in proportion on the way)
  for (const at of [10, 40, 100]) assert.ok(LIGHTHOUSE.lamp + at * LIGHTHOUSE.rise - half * at / LIGHTHOUSE.len > 1.9, `${at} m out`);
});

test('a lighthouse stands out on the coast: close to the water, open sea before it, no trees in between', () => {
  for (const seed of [42, 1, 5, 86]) {   // (1 and 86 had theirs 40-52 m inland, 42 and 5 none or 57 m)
    const m = createMap(seed), L = m.props.filter((p) => p.t === 'lighthouse');
    assert.equal(L.length, 1, `map ${seed}`);
    const { x, z } = L[0], wet = (r, i) => m.heightAt(x + Math.cos(i / 36 * Math.PI * 2) * r, z + Math.sin(i / 36 * Math.PI * 2) * r) < 0, ways = [...Array(36).keys()];
    assert.ok(ways.some((i) => wet(25, i)), `map ${seed}: the sea within 25 m`);
    const open = ways.filter((i) => [40, 60, 80, 100, 120, 140].every((r) => wet(r, i))).length / 36;
    assert.ok(open > 0.35, `map ${seed}: open sea ${(open * 100).toFixed(0)}% of the way round`);
    assert.ok(!m.trees.some((t) => Math.hypot(t.x - x, t.z - z) < 9), `map ${seed}: no tree against it`);
  }
});
