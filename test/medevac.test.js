// Casualty evacuation (shared/medevac.js): each side's field hospital past the skirt behind its own HQ, its landing zone
// behind the HQ past the guard's reach on foot, the helicopter's flights between them - on the ground at both ends, clear
// of the ground on the way, within a sortie's slot - and how often it flies following the side's losses.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMap } from '../shared/mapgen.js';
import { drawnGround } from '../shared/skirt.js';
import { medevacSites, sortieAt, sortieTime, sortieStart, medevacRate, MEDEVAC } from '../shared/medevac.js';

test('a field hospital behind each HQ and a landing zone past the guard', () => {
  let found = 0;
  for (const seed of [1337, 99, 18, 20, 7]) {
    const map = createMap(seed), sites = medevacSites(map);
    assert.deepEqual(medevacSites(map), sites, `${seed}: the same every time`);
    for (const S of sites) {
      if (!S) continue;
      found++;
      const hq = map.hqs[S.team], E = map.half + map.skirt.width;
      assert.equal(Math.sign(S.pad.x), Math.sign(hq.x), `${seed}: behind its own HQ`);
      assert.equal(Math.sign(S.lz.x), Math.sign(hq.x));
      const past = Math.abs(S.lz.x) - map.half;
      assert.ok(past >= MEDEVAC.pick[0] && past <= MEDEVAC.pick[1], `${seed}: its landing zone past the guard's reach (${past})`);
      assert.ok(Math.abs(S.pad.x) > E, `${seed}: its hospital out past the skirt`);
      assert.ok(map.heightAt(S.lz.x, S.lz.z) > 0.4, `${seed}: dry`);
    }
  }
  assert.ok(found >= 8, `most land maps have both (${found})`);
});

test("the archipelago's: a hospital ship offshore behind each HQ, its helicopter hovering over a boat past the guard", () => {
  for (const seed of [42, 133, 8, 5, 1]) {
    const map = createMap(seed), sites = medevacSites(map);
    assert.deepEqual(medevacSites(map), sites, `${seed}: the same every time`);
    for (const S of sites) {
      assert.ok(S && S.sea, `${seed}: both sides have one`);
      const hq = map.hqs[S.team], E = map.half + map.skirt.width;
      assert.equal(Math.sign(S.ship.x), Math.sign(hq.x), `${seed}: behind its own HQ`);
      assert.ok(Math.abs(S.ship.x) - 12 > map.hardBound, `${seed}: out of anyone's reach`);
      for (let u = -70; u <= 70; u += 10) assert.ok(drawnGround(map, S.ship.x, S.ship.z + u, S.mean) < -6, `${seed}: anchored in deep water`);
      const past = Math.abs(S.lz.x) - map.half;
      assert.ok(past >= MEDEVAC.pick[0] && past <= MEDEVAC.pick[1], `${seed}: the boat past the guard's reach (${past})`);
      assert.ok(map.heightAt(S.lz.x, S.lz.z) < -2, `${seed}: the boat afloat`);
      assert.ok(Math.abs(S.pad.z - S.ship.z) < 50 && S.pad.y > 9, 'its helideck on the ship');
      const T = sortieTime(S);
      assert.ok(T < MEDEVAC.every);
      let hovered = false, prev = sortieAt(S, 0, {});
      for (let t = 0.25; t <= T + 1; t += 0.25) {
        const o = sortieAt(S, t, {});
        if (o.stage === 'lz') { hovered = true; assert.ok(Math.abs(o.y - MEDEVAC.sea.hover) < 1e-9 && o.up === MEDEVAC.sea.hover); }
        assert.ok(o.y >= 0, 'never in the sea');
        assert.ok(Math.hypot(o.x - prev.x, o.z - prev.z) / 0.25 < 40, 'no jumps');
        prev = o;
      }
      assert.ok(hovered, `${seed}: it hovers over the boat`);
    }
  }
});

test('its flights: off the pad, over the ground, down at the landing zone and back, within its slot', () => {
  for (const seed of [1337, 18]) {
    const map = createMap(seed);
    for (const S of medevacSites(map)) {
      if (!S) continue;
      const T = sortieTime(S);
      assert.ok(T < MEDEVAC.every, `${seed}: a sortie (${T.toFixed(0)} s) fits its slot`);
      let landed = false, prev = sortieAt(S, 0, {});
      assert.equal(prev.stage, 'pad'); assert.equal(prev.rotor, 0);
      for (let t = 0.25; t <= T + 1; t += 0.25) {
        const o = sortieAt(S, t, {});
        if (o.stage === 'lz') { landed = true; assert.ok(Math.hypot(o.x - S.lz.x, o.z - S.lz.z) < 0.01); }
        if (o.stage === 'out' || o.stage === 'back') {
          const g = drawnGround(map, o.x, o.z, S.mean);
          assert.ok(o.y > g - 0.5, `${seed}: never under the ground (${(o.y - g).toFixed(1)})`);
          assert.ok(Math.abs(o.pitch) <= 0.32);
        }
        const v = Math.hypot(o.x - prev.x, o.z - prev.z) / 0.25, vy = Math.abs(o.y - prev.y) / 0.25;
        assert.ok(v < 40 && vy < 10, `${seed}: no jumps (${v.toFixed(1)}, ${vy.toFixed(1)} m/s at ${t})`);
        prev = o;
      }
      assert.ok(landed, `${seed}: it sets down at the landing zone`);
      const end = sortieAt(S, T + 1, {});
      assert.equal(end.stage, 'pad'); assert.equal(end.rotor, 0);
      assert.ok(Math.hypot(end.x - S.pad.x, end.z - S.pad.z) < 0.01, 'back on its pad');
    }
  }
  assert.equal(sortieStart(1, 3) - sortieStart(0, 3), MEDEVAC.every / 2, "the other side's halfway between");
});

test('it flies more often the harder its side is hit', () => {
  assert.equal(medevacRate(0, 250), MEDEVAC.base);
  assert.ok(medevacRate(10, 250) > medevacRate(4, 250));
  assert.equal(medevacRate(60, 250), 1);
  assert.equal(medevacRate(5, 0), MEDEVAC.base, 'no score yet');
});
