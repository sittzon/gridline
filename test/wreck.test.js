// The crashed airliner (shared/wreck.js): inside the combat area on generated countryside and desert maps only, clear
// of the flags, HQs and roads; its fuselage pieces shells a soldier walks into through their torn ends.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMap } from '../shared/mapgen.js';
import { biomeOf } from '../shared/biomes.js';
import { WRECK } from '../shared/wreck.js';
import { createPlayerState, stepPlayer } from '../shared/sim.js';
import { quantizeInput } from '../shared/protocol.js';
import { DT, PLAYER } from '../shared/constants.js';

const maps = [];
for (let s = 1; s <= 100 && maps.length < 12; s++) if (biomeOf(s) === 'desert' || biomeOf(s) === 'countryside') { const m = createMap(s); if (m.wreck) maps.push([s, m]); }

test('the wreck: generated countryside and desert maps only', () => {
  assert.equal(createMap(1337).wreck, null, 'none on the classic map');
  assert.equal(createMap(18).wreck, null, 'none in the mountains');
  assert.ok(maps.length >= 6, `most maps get one (${maps.length})`);
});

test('it lies inside the combat area, clear of HQs and flags', () => {
  for (const [seed, map] of maps) {
    const W = map.wreck, at = (u, v) => [W.x + W.c * u + W.s * v, W.z - W.s * u + W.c * v];
    for (const [u, v] of [[0, WRECK.v0], [WRECK.len, WRECK.v1], [0, WRECK.v1], [WRECK.len, WRECK.v0]]) {
      const [x, z] = at(u, v);
      assert.ok(Math.abs(x) < map.playBound && Math.abs(z) < map.playBound, `${seed}: inside the line`);
    }
    for (const h of map.hqs) assert.ok(Math.hypot(at(28, 0)[0] - h.x, at(28, 0)[1] - h.z) > 60, `${seed}: clear of the HQs`);
    for (const f of map.flags) assert.ok(Math.hypot(at(28, 0)[0] - f.x, at(28, 0)[1] - f.z) > f.radius, `${seed}: off the flags`);
  }
});

test('its cabins: shots stop at the hull from the side, and the torn ends open along the inside', () => {
  for (const [seed, map] of maps) {
    const W = map.wreck, at = (u, v) => [W.x + W.c * u + W.s * v, W.z - W.s * u + W.c * v];
    for (const k of ['aft', 'fwd']) {
      const [u0, u1, v] = WRECK[k], y = W.y[k] + 1.4, um = (u0 + u1) / 2;
      // from 4 m off the side (where the ground there is under the shot), across the middle of the section
      const [sx, sz] = at(um, v + 4), [ex, ez] = at(um, v), dx = ex - sx, dz = ez - sz, L = Math.hypot(dx, dz);
      if (map.heightAt(sx, sz) < y - 0.3) {
        const hit = map.raycast(sx, y, sz, dx / L, 0, dz / L, 6);
        assert.ok(hit.box?.wreck && hit.t > 1.7 && hit.t < 2.3, `${seed} ${k}: the hull stops a shot (${hit.kind} ${hit.t.toFixed(2)})`);
      }
      // along the inside, from the torn back end: nothing in the way for most of its length
      const [ax, az] = at(u0 - 1, v), [bx, bz] = at(u1, v), ux = bx - ax, uz = bz - az, U = Math.hypot(ux, uz);
      const inside = map.raycast(ax, y, az, ux / U, 0, uz / U, U - 3);
      assert.ok(!inside.box?.wreck, `${seed} ${k}: walk in through the torn end`);
    }
  }
});

test('a soldier walks into each cabin through its torn end, onto its floor', () => {
  for (const [seed, map] of maps) {
    const W = map.wreck, at = (u, v) => [W.x + W.c * u + W.s * v, W.z - W.s * u + W.c * v];
    for (const k of ['aft', 'fwd']) {
      const [u0, u1, v] = WRECK[k], from = k === 'aft' ? u1 + 4 : u0 - 4, to = k === 'aft' ? u1 - 6 : u0 + 6;
      const [sx, sz] = at(from, v), [tx, tz] = at(to, v), s = createPlayerState();
      Object.assign(s, { alive: 1, x: sx, y: map.heightAt(sx, sz) + 0.05, z: sz, onGround: 1 });
      const yaw = Math.atan2(-(tx - sx), -(tz - sz));   // (yaw 0 faces -z)
      for (let i = 0; i < 120; i++) stepPlayer(s, quantizeInput({ buttons: 0, yaw, pitch: 0, mx: 0, mz: 1, weapon: 0 }), map, DT);
      const du = (s.x - W.x) * W.c - (s.z - W.z) * W.s;
      assert.ok(du > u0 + 1 && du < u1 - 1, `${seed} ${k}: inside it (u ${du.toFixed(1)} in ${u0}..${u1})`);
    }
  }
});

test('no earth stands over a cabin\'s floor, its hull is in the ground all along, and its way in is a step', () => {
  for (const [seed, map] of maps) {
    const W = map.wreck, h = (u, v) => map.heightAt(W.x + W.c * u + W.s * v, W.z - W.s * u + W.c * v);
    for (const k of ['aft', 'fwd']) {
      const [u0, u1, v] = WRECK[k], floor = W.y[k] + WRECK.floor;
      let over = -Infinity, gap = -Infinity;
      for (let u = u0; u <= u1; u += 0.25) for (let q = -1.6; q <= 1.61; q += 0.2) { const g = h(u, v + q); over = Math.max(over, g - floor); if (Math.abs(q) < 0.5) gap = Math.max(gap, W.y[k] - WRECK.sink - g); }
      assert.ok(over < 0.02, `${seed} ${k}: ${over.toFixed(2)} m of earth over its floor`);
      assert.ok(gap < 0.05, `${seed} ${k}: its hull ${gap.toFixed(2)} m off the ground`);
      for (const e of k === 'aft' ? [u0 - 0.4, u1 + 0.4] : [u0 - 0.4]) { const up = floor - Math.max(h(e, v - 1), h(e, v), h(e, v + 1)); assert.ok(up <= PLAYER.stepHeight + 0.01, `${seed} ${k}: a step of ${up.toFixed(2)} m`); }
    }
  }
});
