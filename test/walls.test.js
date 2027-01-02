// Garden walls (shared/walls.js, shared/gen/yards.js): laid last, so nothing else moves; a soldier is over one in a jump, a blast and a tank take
// a length out; the level editor has a generated map's as they are
import test from 'node:test';
import assert from 'node:assert/strict';
import { generateMap } from '../shared/mapgen.js';
import { liveMap } from '../shared/map.js';
import { GARDEN, wallsOn } from '../shared/walls.js';
import { extraVehicleSpawns } from '../shared/vehicle-spots.js';
import { decodeMap, encodeMap } from '../shared/mapfile.js';
import { checkMap } from '../server/mapcheck.js';
import { SAVED_VERSION } from '../shared/levels.js';
import { createPlayerState, stepPlayer } from '../shared/sim.js';
import { quantizeInput } from '../shared/protocol.js';
import { BTN, DT } from '../shared/constants.js';

test('none on a map without a seeded shape', () => assert.equal(generateMap(1337).walls, undefined));
for (const seed of [3, 18, 24, 99]) test(`map ${seed}: walled`, () => {
  const D = generateMap(seed), bare = generateMap(seed, { dug: true, walled: false }), m = liveMap(decodeMap(encodeMap(D))), W = m.walls;
  assert.equal(checkMap(() => decodeMap(encodeMap({ ...D, level: 'map:t', name: 'T', saved: { version: SAVED_VERSION, respawn: null } })), 'map:t'), null);
  assert.ok(W.length >= 12 && W.length <= GARDEN.most, `${W.length}`); assert.deepEqual(encodeMap(D), encodeMap(generateMap(seed)));
  for (const k of ['boxes', 'heights', 'flags', 'vehicleSpawns', 'trees', 'earthworks', 'outcrops']) assert.deepEqual(D[k], bare[k], k);
  assert.deepEqual(extraVehicleSpawns(m), extraVehicleSpawns(liveMap(bare)));
  // nothing stands in one, and each can be got over from either side
  let over = 0, tries = 0;
  for (const w of W) for (const [i, [u0, u1, , y1]] of w.blocks.entries()) {
    const b = m.boxes[w.ids[i]], u = (u0 + u1) / 2, x = w.x + w.c * u, z = w.z + w.s * u; assert.equal(b.surface, 'garden'); assert.ok(y1 - m.heightAt(x, z) < 1.75 && y1 - m.heightAt(x, z) > 0.2, `${y1 - m.heightAt(x, z)}`);
    for (const q of m.queryBoxes(x - 0.2, y1 - 0.5, z - 0.2, x + 0.2, y1, z + 0.2, [])) assert.ok(q.garden !== undefined || !m.alive[q.id], `in ${q.kind} ${q.surface ?? q.prop ?? ''}`);
    if (i !== 1) continue;
    for (const sd of [-1, 1]) {
      const at = (v) => [x - w.s * v * sd, z + w.c * v * sd], [ax, az] = at(-1.6), [bx, bz] = at(1.6); if ([at(-1.6), at(1.6), at(2.4)].some(([p, q]) => m.queryBoxes(p - 0.6, m.heightAt(p, q) + 0.2, q - 0.6, p + 0.6, m.heightAt(p, q) + 1.8, q + 0.6, []).length)) continue;
      const s = Object.assign(createPlayerState(), { alive: 1, x: ax, z: az, y: m.heightAt(ax, az), onGround: 1 }), yaw = Math.atan2(-(bx - ax), -(bz - az)); tries++;
      for (let k = 0; k < 150; k++) stepPlayer(s, quantizeInput({ buttons: k % 40 > 20 && k % 40 < 25 ? BTN.JUMP : 0, yaw, pitch: 0, mx: 0, mz: 1, weapon: 0 }), m, DT);
      if (((s.x - x) * -w.s + (s.z - z) * w.c) * sd > 0.4) over++;
    }
  }
  assert.ok(tries > 10 && over >= tries * 0.95, `${over} of ${tries} over`);
});

test('laid the same by everyone, a length each on the ground it stands on', () => {
  const w = { x: 10, z: 5, c: 0.6, s: 0.8, len: 9.5, seed: 77 }, g = (x, z) => 2 + x * 0.1, a = wallsOn([w], g)[0];
  assert.deepEqual(a, wallsOn([w], g)[0]); for (const [u0, u1, y0, y1] of a.blocks) { assert.ok(u1 - u0 < 2.4 && y1 > y0 + 0.6); const y = g(w.x + w.c * (u0 + u1) / 2); assert.ok(y0 < y && y1 < y + 1.4); }
});

test('the level editor opens a walled map as it is; one put down, resized, taken away', async () => {
  const { Doc } = await import('../tools/editor/disk.js'), { mkdtempSync, rmSync } = await import('node:fs'), { tmpdir } = await import('node:os'), { join } = await import('node:path'), dir = mkdtempSync(join(tmpdir(), 'gl-walls-'));
  try {
    for (const seed of [3, 24, 73]) {
      const doc = new Doc(dir), data = generateMap(seed); doc.open({ seed }); assert.deepEqual(JSON.parse(JSON.stringify(doc.built.data.walls)), data.walls, `${seed}`); assert.equal(doc.built.wrong, null);
      assert.equal(doc.built.data.trees.length, data.trees.length); assert.equal(doc.built.data.bushes.length, data.bushes.length); assert.equal(doc.built.data.props.length, data.props.length);
      doc.save(`walled-${seed}`); const again = new Doc(dir); again.open({ slug: `walled-${seed}` }); assert.equal(again.note, '');
      const was = data.walls.length; let k = 0; for (; k < 400; k++) { const op = { do: 'add', kind: 'piece', piece: 'wall', x: -150 + (k * 37) % 300, z: -150 + (k * 53) % 300, deg: (k * 29) % 360 }; if (!doc.preview(op)) { doc.edit(op); break; } } assert.ok(k < 400);
      const a = doc.edits.added.at(-1); assert.equal(doc.built.data.walls.length, was + 1); assert.equal(a.len, 6); doc.edit({ kind: 'object', uid: a.uid, do: 'length', len: 4 }); assert.equal(doc.built.data.walls.at(-1).len, 4);
      const O = doc.built.owners; assert.equal(O.uids[O.walls.at(-1)], a.uid); doc.edit({ kind: 'object', uid: a.uid, do: 'remove' }); assert.equal(doc.built.data.walls.length, was);
    }
  } finally { rmSync(dir, { recursive: true }); }
});
