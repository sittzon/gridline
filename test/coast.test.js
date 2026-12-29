// The Coast base map (shared/levels.js coastLevel; its terrain shared/gen/coast.js, its ruins shared/gen/castle.js):
// cliffs over a rock strip and the sea, the castle and outlook of stone blocks, the two bridges, the harbour's boats for
// both sides, the artillery battery - and that it passes the saved-map check, as maps/coast.glmap must.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { liveMap, KIND, boxTop, treadTop } from '../shared/map.js';
import { createPlayerState, stepPlayer } from '../shared/sim.js';
import { BTN } from '../shared/constants.js';
import { generateMap } from '../shared/mapgen.js';
import { levelDefinition } from '../shared/levels.js';
import { encodeMap, decodeMap } from '../shared/mapfile.js';
import { saveLevel } from '../tools/save-map.js';

const data = generateMap(levelDefinition('coast-base'));
const map = liveMap(decodeMap(encodeMap(data)));

test('coast: the sea to the north and east, cliffs over a rock strip, the sea running on past the edge', () => {
  assert.equal(map.coast, true);
  assert.ok(map.heightAt(250, -250) < -6, 'open sea off the north-east');
  assert.ok(map.heightAt(-200, 150) > 8, 'land in the south-west');
  // walking out from the clifftop to the sea north of the land: a drop of 10 m or more within 10 m, then the rock strip just over the water
  let x = -200, z = -150, drop = 0;
  for (let k = 0; k < 60; k++, z -= 1) drop = Math.max(drop, map.heightAt(x, z) - map.heightAt(x, z - 8));
  assert.ok(drop > 10, `a cliff on the north coast (${drop.toFixed(1)} m over 8 m)`);
  assert.ok(map.heightAt(900, -900) < 0 && map.heightAt(-200, 900) > 0, 'past the skirt: sea where the edge is sea, land where it is land');
});

test('coast: the castle and the outlook are stone ruins, their bridges stone, no tank through the gates', () => {
  const stone = map.boxes.filter((b) => b.surface === 'castle');
  assert.ok(stone.filter((b) => b.kind === KIND.WALL).length > 400, 'the ruins are destructible blocks');
  assert.ok(stone.every((b) => b.max[1] > b.min[1]), 'every block stands the right way up');
  assert.equal(map.bridges.length, 2);
  assert.ok(map.bridges.every((b) => b.concrete), 'both bridges are stone');
  // the gate's passage through the gatehouse: 3.2 m between its walls (a jeep 2 m wide, a tank 3.5)
  const C = levelDefinition('coast-base').castle, z = C.front.z - 5.5;
  const inGate = stone.filter((b) => b.kind === KIND.WALL && b.min[2] < z && b.max[2] > z && b.max[0] > C.gate - 4 && b.min[0] < C.gate + 4);
  const left = Math.max(...inGate.filter((b) => b.max[0] <= C.gate).map((b) => b.max[0])), right = Math.min(...inGate.filter((b) => b.min[0] >= C.gate).map((b) => b.min[0]));
  assert.ok(right - left > 2.4 && right - left < 3.5, `the gate passage is ${(right - left).toFixed(2)} m`);
});

test('coast: the harbour has both sides\' boats, the battery its guns', () => {
  const boats = map.vehicleSpawns.filter((v) => v.type === 4);
  assert.deepEqual([0, 1].map((t) => boats.filter((v) => v.team === t).length), [2, 2]);
  for (const v of boats) assert.ok(map.heightAt(v.x, v.z) < -0.8, 'each boat afloat');
  // the jetties run out from the cove's beach (the battery's earth banks once filled the cove and left them 4 m stubs)
  for (const j of map.jetties) assert.ok(Math.hypot(j.b[0] - j.a[0], j.b[1] - j.a[1]) > 10 && j.a[0] < 85, `a jetty out from the beach (${j.a.map((v) => v.toFixed(0))} to ${j.b.map((v) => v.toFixed(0))})`);
  assert.equal(map.battery.guns.length, 3);
  assert.equal(map.battery.posts.length, 1);
  for (const g of map.battery.guns) {
    assert.ok(Math.abs(g.y - 0.5 - map.heightAt(g.x, g.z)) < 0.8, 'each gun on its casemate\'s floor');
    const roof = map.queryBoxes(g.x - 0.1, g.y + 5, g.z - 0.1, g.x + 0.1, g.y + 8, g.z + 0.1, []).filter((b) => b.surface === 'bunker');
    assert.ok(roof.length > 0, 'under its casemate\'s roof');
    const ax = -Math.sin(g.yaw), az = -Math.cos(g.yaw);
    assert.ok(map.heightAt(g.x + ax * 60, g.z + az * 60) < 4, 'laid out to sea');
  }
});

test('coast: the outlook can be reached from the sea: a jetty in deep water', () => {
  const O = levelDefinition('coast-base').outlook, J = O.landing, L = Math.hypot(J.ax, J.az), ux = J.ax / L, uz = J.az / L;
  const ex = J.x + ux * (J.L - 2), ez = J.z + uz * (J.L - 2);
  const deck = map.queryBoxes(ex - 0.2, 1.3, ez - 0.2, ex + 0.2, 1.6, ez + 0.2, []).filter((b) => b.max[1] > 1.4 && b.max[1] < 1.6);
  assert.ok(deck.length > 0, 'the jetty\'s deck at its end');
  assert.ok(map.heightAt(ex + uz * 4, ez - ux * 4) < -1.3, 'water deep enough for a boat alongside its end');
});

test('coast: the outlook\'s stair has a clear way up and down, a smooth slope under fine treads, out of the ground at its foot', () => {
  const S = levelDefinition('coast-base').outlook.stair, X = (a) => S.x + S.dir * a, Z = (b) => S.z + S.into * b, mid = S.wall + (S.band - S.wall) / 2, top = S.y + S.flights * S.H;
  // the way by the middle of every flight and landing, or `off` to one side of it: hugging the parapet, hugging the wall
  const way = (off) => {
    const P = [[X(-1.9), Z(mid + off)]];
    for (let k = 0; k < S.flights; k++) { const e = k % 2 ? -S.land / 2 : S.L + S.land / 2; P.push([X(e), Z(k * S.band + mid + off)], [X(e), Z(k + 1 < S.flights ? (k + 1) * S.band + mid + off : S.flights * S.band + 0.9)]); }
    return P;
  };
  const walk = (P, y, buttons) => {
    const p = createPlayerState(), inp = { buttons: 0, weapon: 0, yaw: 0, pitch: 0, mx: 0, mz: 0 };
    let ticks = 0, jolt = 0;
    p.alive = 1; [p.x, p.z] = P[0]; p.y = y;
    for (let i = 0; i < 60; i++) stepPlayer(p, inp, map, 1 / 60);
    inp.mz = 1; inp.buttons = buttons;
    for (const [x, z] of P.slice(1)) for (let n = 0; Math.hypot(p.x - x, p.z - z) > 0.3; n++, ticks++) {
      assert.ok(n < 300, `caught at ${[p.x, p.y, p.z].map((v) => v.toFixed(2))} on the way to ${x.toFixed(1)}, ${z.toFixed(1)}`);
      const was = [p.x, p.y, p.z];
      inp.yaw = Math.atan2(-(x - p.x), -(z - p.z));
      stepPlayer(p, inp, map, 1 / 60);
      jolt = Math.max(jolt, Math.abs(p.y - was[1]) - Math.hypot(p.x - was[0], p.z - was[2]) * 0.8);
      assert.ok(p.onGround, 'never off his feet');
    }
    return { p, secs: ticks / 60, jolt };
  };
  for (const off of [0, -0.7, 0.7]) for (const run of [0, BTN.SPRINT]) {
    const up = walk(way(off), 4, run), down = walk(way(off).reverse(), top + 0.5, run);
    assert.ok(Math.abs(up.p.y - top) < 0.3, `up on the stack (${up.p.y.toFixed(2)})`);
    assert.ok(down.p.y < 3.2, `down on the rock shelf (${down.p.y.toFixed(2)})`);
    for (const w of [up, down]) { assert.ok(w.secs < 9, `${w.secs.toFixed(1)} s`); assert.ok(w.jolt < 0.2, `no step over 20 cm (${w.jolt.toFixed(2)})`); }
  }
  // its treads are fine ones, each under the slope's height by no more than half a rise; the lowest comes out of the ground
  const flight = map.boxes.filter((b) => b.stair && b.ramp && b.ramp.ya !== b.ramp.yb);
  assert.ok(flight.length > 30);
  let low = Infinity;
  for (const b of flight) for (let x = b.min[0] + 0.02; x < b.max[0]; x += 0.05) {
    const z = (b.min[2] + b.max[2]) / 2, t = treadTop(b, x, z);
    assert.ok(Math.abs(t - boxTop(b, x, z)) < 0.13, 'the treads on the slope');
    low = Math.min(low, t);
  }
  assert.ok(low < map.heightAt(X(-0.9), Z(mid)) + 0.1, `the lowest tread at the ground (${low.toFixed(2)} m, the ground ${map.heightAt(X(-0.9), Z(mid)).toFixed(2)})`);
  // a shot down onto a flight meets its slope, not the box round its section
  const b = flight[20], x = (b.min[0] + b.max[0]) / 2, z = (b.min[2] + b.max[2]) / 2, hit = map.raycast(x, top + 5, z, 0, -1, 0, 40);
  assert.ok(Math.abs(top + 5 - hit.t - boxTop(b, x, z)) < 0.02, 'shots meet the slope');
});

test('coast: it passes the saved-map check (server/mapcheck.js: the schema, ids, limits, every flag routable)', () => {
  assert.doesNotThrow(() => saveLevel('coast-base', 'coast'));
});

test('coast: the ruins\' dressing hangs off the blocks that stand, low where somebody may crouch behind a wall', async () => {
  const { ruinParts, dressRuins } = await import('../public/js/ruins.js'), P = ruinParts(map), MAT = { RUIN: 36, PAINT: 26, TIMBER: 18, CONCRETE: 8 };
  assert.equal(P.vaults.length, 2, 'the gatehouse\'s passage and the barbican\'s'); assert.ok(P.floors.length >= 3 && P.tower && P.cols.length > 200 && P.rubble.length > 50);
  // each source's pieces, whole and with everything gone
  const lay = (alive) => { let out; const all = []; dressRuins(map, MAT, (fr, fn) => { out = []; fn(); all.push(out); }, alive, (...a) => { assert.ok(a.slice(0, 6).every(Number.isFinite), 'every piece has a place and a size'); out.push(a); }); return all; };
  const whole = lay(() => true), gone = lay(() => false);
  assert.ok(whole.flat().length > 1500 && whole.flat().length < 7000, `${whole.flat().length} pieces`);
  P.cols.forEach((c, i) => {
    assert.equal(gone[i].length, 0, 'a wall gone takes its dressing');
    const top = Math.max(...c.ids.map((id) => map.boxes[id].max[1]));
    if (top - c.ground < 3) for (const p of whole[i]) if (p[1] > top) assert.ok(p[1] + p[4] / 2 < top + 0.4, 'nothing high to hide behind that a shot goes through');
  });
});

test('coast: no railway out in the water', async () => {
  const { railwaySite } = await import('../shared/railway.js');
  assert.equal(railwaySite(map), null);
});
