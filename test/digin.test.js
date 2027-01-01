// The trenches, shell holes and rock of a generated map (shared/gen/digin.js): a map the game can play, nothing else moved for them, as many
// trenches a side, no vehicle left without its place, soldiers out of every one, and the level editor has them as they are
import test from 'node:test';
import assert from 'node:assert/strict';
import { generateMap } from '../shared/mapgen.js';
import { liveMap } from '../shared/map.js';
import { DIG, turnTo } from '../shared/gen/digin.js';
import { turnTo as editorTurn } from '../tools/editor/shore.js';
import { degOfTurn } from '../tools/editor/pieces.js';
import { extraVehicleSpawns } from '../shared/vehicle-spots.js';
import { decodeMap, encodeMap } from '../shared/mapfile.js';
import { atEdge, inTrench, tooNear, trenchFault } from '../shared/trenches.js';
import { checkMap } from '../server/mapcheck.js';
import { SAVED_VERSION } from '../shared/levels.js';
import { createPlayerState, stepPlayer } from '../shared/sim.js';
import { quantizeInput } from '../shared/protocol.js';
import { BTN, DT } from '../shared/constants.js';

test('its turns are the level editor\'s, whole degrees both ways', () => { for (let d = 0; d < 360; d++) { assert.deepEqual(turnTo(d), editorTurn(d)); assert.equal(degOfTurn(...turnTo(d)), d); } });
test('none on a map without a seeded shape', () => { const D = generateMap(1337); assert.equal(D.earthworks, undefined); assert.equal(D.outcrops, undefined); });

for (const seed of [3, 6, 10, 24, 73]) test(`map ${seed}: dug in`, () => {
  const D = generateMap(seed), bare = generateMap(seed, { dug: false, joined: true, kinds: true }), m = liveMap(decodeMap(encodeMap(D))), T = m.trenches;
  assert.equal(checkMap(() => decodeMap(encodeMap({ ...D, level: 'map:t', name: 'T', saved: { version: SAVED_VERSION, respawn: null } })), 'map:t'), null);
  assert.deepEqual(encodeMap(D), encodeMap(generateMap(seed)));   // (the same every time)
  assert.ok(T.length >= 2 && D.outcrops.length <= DIG.rocks[D.size] && D.earthworks.holes.length <= DIG.holes[D.size]);
  // nothing else moved: every box as it was but the few trees felled, whose ids stay
  const felled = new Set(bare.trees.map((t) => t.boxId)); for (const t of D.trees) felled.delete(t.boxId);
  assert.equal(D.boxes.length, bare.boxes.length); assert.ok(felled.size <= T.length * DIG.trees); for (const id of felled) assert.ok(D.dormant.includes(id));
  D.boxes.forEach((b, i) => { if (!felled.has(i)) assert.deepEqual([b.min, b.max, b.kind], [bare.boxes[i].min, bare.boxes[i].max, bare.boxes[i].kind]); });
  assert.deepEqual(D.heights, bare.heights); assert.deepEqual(D.flags, bare.flags); assert.deepEqual(D.vehicleSpawns, bare.vehicleSpawns);
  // the vehicles the server places itself stand where they did, clear of all of it
  assert.deepEqual(extraVehicleSpawns(m), extraVehicleSpawns(liveMap(bare)));
  for (const v of [...m.vehicleSpawns, ...extraVehicleSpawns(m)]) { assert.equal(atEdge(T, v.x, v.z, 3, []), null); assert.ok(m.shellHoles.every((h) => Math.hypot(h.x - v.x, h.z - v.z) > h.r + 3)); }
  for (const t of T) {
    assert.equal(trenchFault(t), null); for (const o of T) if (o !== t && Math.hypot(o.x - t.x, o.z - t.z) < 60) assert.ok(!tooNear(t, o));
    if (!t.bays) { assert.ok(t.joints.length, 'a connecting trench that connects nothing'); continue; }
    const [a, b] = D.hqs.map((h) => (inTrench(t, h.x, h.z)[1] / Math.hypot(h.x - t.x, h.z - t.z))); assert.ok(Math.max(a, b) > 0.3, 'faces neither side');
    const r = t.plan.find((q) => q[4] === 'step'), u = (r[0] + r[2]) / 2, x = t.X(u, 1.6), z = t.Z(u, 1.6), s = Object.assign(createPlayerState(), { alive: 1, x, z, y: m.footing(x, z), onGround: 1 }), yaw = Math.atan2(-(t.X(u, 5) - x), -(t.Z(u, 5) - z));
    for (let k = 0; k < 360; k++) stepPlayer(s, quantizeInput({ buttons: k % 50 < 4 ? BTN.JUMP : 0, yaw, pitch: 0, mx: 0, mz: 1, weapon: 0 }), m, DT);
    assert.ok(Math.hypot(s.x - x, s.z - z) > 2.2, 'stuck in it');
  }
});

test('the level editor opens a generated map as it is, and its project again', async () => {
  const { Doc } = await import('../tools/editor/disk.js'), { mkdtempSync, rmSync } = await import('node:fs'), { tmpdir } = await import('node:os'), { join } = await import('node:path');
  const dir = mkdtempSync(join(tmpdir(), 'gl-dug-'));
  try {
    for (const seed of [3, 16, 19, 27]) {   // (wire and a boulder up a slope by a place for one: each had been refused or moved something)
      const doc = new Doc(dir), data = generateMap(seed); doc.open({ seed });
      assert.deepEqual(doc.built.data.earthworks, data.earthworks, `${seed}`); assert.deepEqual(doc.built.data.outcrops, data.outcrops);
      assert.equal(doc.built.data.props.length, data.props.length, `${seed}: nothing moved for them`); assert.equal(doc.built.wrong, null);
      doc.save(`dug-${seed}`); const again = new Doc(dir); again.open({ slug: `dug-${seed}` }); assert.equal(again.note, '', `${seed}: its project makes the saved map`);
    }
  } finally { rmSync(dir, { recursive: true }); }
});
