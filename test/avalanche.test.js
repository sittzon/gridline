// The alpine winter maps' avalanches (shared/avalanche.js): slopes past the skirt out of anyone's reach, each course
// running downhill from its top, the front gathering speed and coming to a stop at its foot within the slot, the shells
// round its top, the same on every client; none off the alpine winter maps.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMap } from '../shared/mapgen.js';
import { avalancheSites, avalancheAt, avalancheStart, siteOf, along, shellAt, AVALANCHE } from '../shared/avalanche.js';

test('slopes past the skirt, each run downhill to a stop within its slot', () => {
  for (const seed of [18, 25, 51, 66]) {
    const map = createMap(seed), sites = avalancheSites(map);
    assert.ok(sites.length >= 2, `${seed}: slopes found (${sites.length})`);
    assert.deepEqual(avalancheSites(map).map((S) => S.pts[0]), sites.map((S) => S.pts[0]), `${seed}: the same every time`);
    for (const S of sites) {
      assert.ok(S.L >= AVALANCHE.least && S.drop > 30, `${seed}: a real run (${S.L.toFixed(0)} m, ${S.drop.toFixed(0)} m down)`);
      for (let i = 1; i < S.pts.length; i++) assert.ok(S.pts[i][1] < S.pts[i - 1][1], 'downhill all the way');
      for (const p of S.pts) assert.ok(Math.max(Math.abs(p[0]), Math.abs(p[2])) >= map.hardBound + AVALANCHE.keep, `${seed}: out of anyone's reach`);
      // its front: quiet, the shells, then gathering speed down the course to a stop at its foot, all within the slot
      assert.equal(avalancheAt(S, 1).stage, 'shells');
      const o = avalancheAt(S, AVALANCHE.release + 0.1, {});
      assert.equal(o.stage, 'flow');
      assert.ok(o.T + AVALANCHE.release + AVALANCHE.settle < AVALANCHE.every, 'it runs within its slot');
      let prev = -1, top = 0;
      for (let tau = AVALANCHE.release; tau < AVALANCHE.release + o.T; tau += 0.25) {
        const q = avalancheAt(S, tau, {});
        assert.ok(q.s >= prev - 1e-9 && q.s <= S.L + 1e-6, 'its front only goes down the course');
        assert.ok(q.v <= AVALANCHE.vmax + 1e-9);
        top = Math.max(top, q.v); prev = q.s;
      }
      assert.ok(top > AVALANCHE.vmax * 0.6, `${seed}: it gets going (${top.toFixed(0)} m/s)`);
      const end = avalancheAt(S, AVALANCHE.release + o.T + 1, {});
      assert.equal(end.stage, 'settle'); assert.ok(Math.abs(end.s - S.L) < 1e-6, 'it stops at its foot');
      assert.equal(avalancheAt(S, AVALANCHE.every - 1, {}).stage, null, 'quiet again before the next');
      const p = along(S, S.L / 2), sh = shellAt(map, S, 3, 1);
      assert.ok(Number.isFinite(p[0]) && Math.hypot(sh[0] - S.pts[0][0], sh[2] - S.pts[0][2]) <= AVALANCHE.spread + 1e-6, 'its shells round its top');
    }
    assert.ok(siteOf(sites, 0, map.seed) && siteOf(sites, 1, map.seed) !== siteOf(sites, 2, map.seed), 'one slope after another');
  }
  for (const seed of [1337, 99, 20, 42]) assert.deepEqual(avalancheSites(createMap(seed)), [], `${seed}: none off the winter maps`);
  assert.equal(avalancheStart(2) - avalancheStart(1), AVALANCHE.every);
});
