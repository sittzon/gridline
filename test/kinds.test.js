// The settlements' other kinds of buildings (shared/gen/kinds.js): a row of houses wall to wall, an inn with its carriageway, a workshop
// under a saw-toothed roof. Everything stands, a soldier gets in and through each, and what wasn't built over is where it was.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { generateMap } from '../shared/mapgen.js';
import { liveMap, supportCosts } from '../shared/map.js';
import { decodeMap, encodeMap } from '../shared/mapfile.js';
import { checkMap } from '../server/mapcheck.js';
import { SAVED_VERSION } from '../shared/levels.js';
import { createPlayerState, stepPlayer } from '../shared/sim.js';
import { DT } from '../shared/constants.js';
import { toLocalX, toLocalZ, toWorldX, toWorldZ } from '../shared/frames.js';

const seen = { row: 0, inn: 0, works: 0, through: 0 };
const frameOf = (m, b) => (b.fr === undefined ? { ox: 0, oz: 0, c: 1, s: 0 } : m.frames[b.fr]);
// a soldier walks straight through an opening in wall wi (0 -z, 1 +z, 2 -x, 3 +x), from `from` m before its outer face to `to` m past it, in or out
function pass(m, b, [wi, a0, a1], out, from, to, what) {
  const F = frameOf(m, b), ax = wi >= 2, face = [b.z0, b.z1, b.x0, b.x1][wi], inward = wi % 2 ? -1 : 1, a = (a0 + a1) / 2, k = out ? -inward : inward, start = face + (out ? inward * (b.t + from) : -inward * from);
  const s = createPlayerState(); s.alive = 1; const x = ax ? start : a, z = ax ? a : start;
  s.x = toWorldX(F, x, z); s.z = toWorldZ(F, x, z); s.y = Math.max(b.y0 + 0.07, m.heightAt(s.x, s.z) + 0.02);
  const ux = ax ? k : 0, uz = ax ? 0 : k, yaw = Math.atan2(-(F.c * ux - F.s * uz), -(F.s * ux + F.c * uz)), want = from + b.t + to;
  let went = 0; for (let i = 0; i < 240 && went < want; i++) { stepPlayer(s, { buttons: 0, weapon: 0, yaw, pitch: 0, mx: 0, mz: 1 }, m, DT); went = ((ax ? toLocalX(F, s.x, s.z) : toLocalZ(F, s.x, s.z)) - start) * k; }
  assert.ok(went >= want, `${what} of building ${b.id}: stuck after ${went.toFixed(2)} of ${want.toFixed(2)} m`);
}
for (const seed of [18, 28, 29, 42, 44]) test(`map ${seed}: rows, inns and workshops`, () => {
  const D = generateMap(seed), plain = generateMap(seed, { kinds: false }), kinds = D.buildings.filter((b) => b.sort);
  assert.ok(kinds.length > 3 && !plain.buildings.some((b) => b.sort), `${kinds.length}`);
  assert.equal(checkMap(() => decodeMap(encodeMap({ ...D, level: 'map:t', name: 'T', saved: { version: SAVED_VERSION, respawn: null } })), 'map:t'), null);
  assert.deepEqual(D.flags.map((f) => [f.x, f.z]), plain.flags.map((f) => [f.x, f.z]));
  const m = liveMap(decodeMap(encodeMap(D))), cost = supportCosts(m);
  for (const b of kinds) for (const id of [...b.wallIds, ...b.roofIds, ...b.slabIds, ...(b.machineIds || []), ...(b.stackIds || [])]) if (m.alive[id] && m.boxes[id].destructible) assert.notEqual(cost[id], 255, `block ${id} of building ${b.id} (${b.sort}) hangs on nothing`);
  for (const d of m.doors) m.alive[d.boxId] = 0;   // (open)
  for (const b of kinds) {
    seen[b.sort]++;
    const spans = b.doorSpans || [];
    if (b.sort === 'row') {
      assert.ok(D.buildings[b.row].sort === 'row' && b.row <= b.id && b.id - b.row < 5);
      pass(m, b, spans.find(([wi]) => wi === 0), true, 0.5, 0.7, 'the front door');
      for (const w of spans) if (b.party.includes(w[0])) { pass(m, b, w, true, 0.5, b.t + 0.45, 'the way to the next house'); seen.through++; }
    } else {
      for (const w of b.ways) pass(m, b, w, true, 0.9, 0.9, b.sort === 'inn' ? 'the carriageway' : 'the gateway');
      if (b.sort === 'inn') { assert.equal(b.ways.length, 2); assert.equal(m.boxes[b.paveId].surface, 'stone'); } else assert.ok(b.saw.teeth.length >= 2 && b.machineIds.length);
      for (const w of spans) if (!b.ways.some(([wi, a0]) => wi === w[0] && Math.abs(a0 - w[1]) < 0.1)) pass(m, b, w, true, 0.5, 0.7, 'a door');
    }
    if (b.hearth?.kind === 'outside') assert.notEqual(b.hearth.wi, 0, `the stack of building ${b.id} stands on the street`);
  }
});
test('each kind among them', () => assert.ok(seen.row >= 20 && seen.inn >= 4 && seen.works >= 4 && seen.through >= 8, JSON.stringify(seen)));

test('maps from before have none: 1337 and the saved ones', () => {
  assert.ok(!generateMap(1337).buildings.some((b) => b.sort));
  const maps = new URL('../maps/', import.meta.url), files = readdirSync(maps).filter((f) => f.endsWith('.glmap')); assert.ok(files.length > 3);
  for (const f of files) assert.ok(!decodeMap(readFileSync(new URL(f, maps))).buildings.some((b) => b.sort), f);
});

for (const biome of ['countryside', 'desert', 'alpineWinter']) test(`the level editor: each kind put down, moved, turned and saved (${biome})`, async () => {
  const { Doc } = await import('../tools/editor/disk.js'), { mkdtempSync, rmSync } = await import('node:fs'), { tmpdir } = await import('node:os'), { join } = await import('node:path');
  const dir = mkdtempSync(join(tmpdir(), 'gl-kinds-'));
  try {
    const doc = new Doc(dir); doc.open({ seed: 1337, biome }); const n = doc.built.data.buildings.length, before = doc.built.hash; let all = n;
    for (const [house, sort, many] of [['row', 'row', 2], ['inn', 'inn', 1], ['works', 'works', 1]]) {
      let put = null;
      for (let k = 0; k < 400 && !put; k++) try { doc.edit({ do: 'add', kind: 'house', house, x: Math.round(Math.sin(k * 12.9) * 150), z: Math.round(Math.cos(k * 7.7) * 150), deg: (k * 37) % 360 }); put = doc.edits.added.at(-1); } catch { /* no room there */ }
      assert.ok(put, `room for ${house}`); assert.equal(doc.built.wrong, null);
      const mine = doc.built.data.buildings.slice(all); assert.ok(mine.length >= many && mine.every((b) => b.sort === sort)); all += mine.length;
      if (sort === 'row') assert.ok(mine.every((b) => b.row === mine[0].id));
      let went = false; for (let k = 1; k < 120 && !went; k++) try { doc.edit({ do: 'move', kind: 'object', uid: put.uid, ...put.at, dx: put.at.dx + Math.round(Math.sin(k) * k / 4), dz: put.at.dz + Math.round(Math.cos(k * 1.7) * k / 4), deg: put.at.deg + 15 * (k % 5) }); went = true; } catch { /* nor there */ }
      assert.ok(went, `${house} moved`); assert.equal(doc.built.wrong, null); assert.equal(doc.built.data.buildings.length, all);
    }
    const m = liveMap(decodeMap(doc.built.bytes)), cost = supportCosts(m);
    for (const b of m.buildings.slice(n)) for (const id of [...b.wallIds, ...b.roofIds, ...b.slabIds]) assert.ok(!m.alive[id] || !m.boxes[id].destructible || cost[id] !== 255, `block ${id} hangs on nothing`);
    doc.save('kinds'); const again = new Doc(dir); again.open({ slug: 'kinds' }); assert.equal(again.note, '');
    while (doc.past.length) doc.undo(); assert.equal(doc.built.hash, before);
  } finally { rmSync(dir, { recursive: true }); }
});
