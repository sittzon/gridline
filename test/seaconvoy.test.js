// The convoy at sea (shared/seaconvoy.js; the archipelago): a lane far out in deep water beyond the grounded freighter;
// each pass steams across in line, never jumping, out of sight at its ends; a torpedoed freighter loses its way, settles
// and sinks within the pass; the escorts' charges follow the hit; the same on every client; none off the archipelago.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMap } from '../shared/mapgen.js';
import { freighterSite } from '../shared/freighter.js';
import { seaLane, passPlan, shipOf, chargeOf, boatOf, SEACONVOY } from '../shared/seaconvoy.js';

test('a convoy steaming past far out, now and then one of its freighters torpedoed and sunk', () => {
  const S = SEACONVOY;
  for (const seed of [42, 1, 5]) {
    const map = createMap(seed), L = seaLane(map), F = freighterSite(map);
    assert.ok(L, `${seed}: a lane`);
    assert.ok(Math.abs(L.z) > Math.abs(F.z) + 100 && Math.sign(L.z) === Math.sign(F.z), `${seed}: beyond the freighter aground`);
    let hits = 0;
    for (let n = 0; n < 16; n++) {
      const P = passPlan(L, n, () => true);
      assert.deepEqual(passPlan(L, n, () => true), P, 'the same every time');
      assert.equal(passPlan(L, n, () => false).hit, null, 'no attack when the enemy holds off');
      if (P.hit) hits++;
      for (let k = 0; k < 5; k++) {
        let prev = null, sunk = false;
        for (let tau = 0; tau < S.every; tau += 1) {
          const o = shipOf(L, P, k, tau, {});
          if (!o) { if (prev && P.hit && k === P.hit.ship && tau > P.hit.tau) sunk = true; prev = null; continue; }
          if (prev) assert.ok(Math.hypot(o.x - prev[0], o.z - prev[1]) <= S.speed + 0.5 && Math.abs(o.y - prev[2]) < 8, `${seed}: no jumps (pass ${n}, ship ${k}, ${tau})`);
          if (o.hit < 0 && (tau < 2 || tau > S.every - 2)) assert.ok(Math.abs(o.x) > 1400, 'out of sight as a pass begins and ends');
          prev = [o.x, o.z, o.y];
        }
        if (P.hit && k === P.hit.ship) assert.ok(sunk, `${seed}: the stricken one sinks within the pass`);
      }
      if (P.hit) {
        assert.ok(Math.abs(P.hit.x) <= S.X * S.hit + 1, 'struck in sight of the map');
        for (let i = 0; i < S.charges; i++) assert.ok(chargeOf(L, P, i).tau > P.hit.tau, 'charges after the hit');
        assert.ok(boatOf(L, P, 0, 60) && !boatOf(L, P, 0, 10), 'boats lowered a while after');
      }
    }
    assert.ok(hits > 3 && hits < 16, `${seed}: some passes attacked (${hits})`);
  }
  for (const seed of [1337, 99, 18]) assert.equal(seaLane(createMap(seed)), null, `${seed}: none off the archipelago`);
});
