// Houses joined up (shared/gen/joined.js): what joins two is a building of its own, whole and standing, and a soldier gets from the one
// house through it into the other, upstairs too where there's a way.
import test from 'node:test';
import assert from 'node:assert/strict';
import { generateMap } from '../shared/mapgen.js';
import { liveMap, supportCosts } from '../shared/map.js';
import { decodeMap, encodeMap } from '../shared/mapfile.js';
import { checkMap } from '../server/mapcheck.js';
import { SAVED_VERSION } from '../shared/levels.js';
import { createPlayerState, stepPlayer } from '../shared/sim.js';
import { DT } from '../shared/constants.js';
import { toLocalX, toLocalZ, toWorldX, toWorldZ } from '../shared/frames.js';

let upstairs = 0, doors = 0, ruins = 0;
// a soldier walked through every doorway of what joins two, both ways (the doors open), in its frame
function walk(m, l) {
  const F = l.fr === undefined ? { ox: 0, oz: 0, c: 1, s: 0 } : m.frames[l.fr], own = (w) => { const q = [[w.min[0], w.min[2]], [w.max[0], w.max[2]]]; return w.lmin ? [w.lmin[0], w.lmin[2], w.lmax[0], w.lmax[2]] : [...q[0], ...q[1]]; };
  const out = (w) => { const q = own(w); return q[0] < l.x0 - 0.1 || q[2] > l.x1 + 0.1 || q[1] < l.z0 - 0.1 || q[3] > l.z1 + 0.1; };
  const ways = [...l.sills.map((id) => [m.boxes[id], 0]), ...l.slabIds.map((id) => m.boxes[id]).filter(out).map((w) => [w, 1])];
  for (const [w, up] of ways) {
    const q = own(w), cx = (q[0] + q[2]) / 2, cz = (q[1] + q[3]) / 2, mx = (l.x0 + l.x1) / 2, mz = (l.z0 + l.z1) / 2, ax = cx < l.x0 || cx > l.x1, d = Math.sign(ax ? cx - mx : cz - mz);
    for (const back of [0, 1]) {   // out of the link into the house, and back in
      const s = createPlayerState(); s.alive = 1; const from = back ? 0.95 : -0.55, k = back ? -d : d, x = ax ? cx + d * from : cx, z = ax ? cz : cz + d * from, ux = ax ? k : 0, uz = ax ? 0 : k;
      s.x = toWorldX(F, x, z); s.z = toWorldZ(F, x, z); s.y = w.max[1] + 0.02;
      const yaw = Math.atan2(-(F.c * ux - F.s * uz), -(F.s * ux + F.c * uz));
      for (let i = 0; i < 45; i++) stepPlayer(s, { buttons: 0, weapon: 0, yaw, pitch: 0, mx: 0, mz: 1 }, m, DT);
      const far = (ax ? toLocalX(F, s.x, s.z) - cx : toLocalZ(F, s.x, s.z) - cz) * d;
      assert.ok(back ? far < -0.15 : far > 0.5, `link ${l.id} (${mx.toFixed(1)}, ${mz.toFixed(1)}) ${back ? 'out of' : 'into'} a house${up ? ' upstairs' : ''}: got ${far.toFixed(2)}`);
      assert.ok(s.y - w.max[1] > -0.45, `link ${l.id}: fell through`);   // (up is the house's own stair)
    }
    up ? upstairs++ : doors++;
  }
  assert.equal(l.sills.length, 2);
}
for (const seed of [28, 60, 84, 97]) test(`map ${seed}: houses joined up`, () => {
  const D = generateMap(seed), bare = generateMap(seed, { joined: false }), n = bare.buildings.length, links = D.buildings.slice(n);
  assert.ok(links.length > 3 && links.every((l) => l.link) && !bare.buildings.some((b) => b.link), `${links.length}`);
  assert.equal(checkMap(() => decodeMap(encodeMap({ ...D, level: 'map:t', name: 'T', saved: { version: SAVED_VERSION, respawn: null } })), 'map:t'), null);
  // the houses stand where they stood, and what wasn't cut is the block it was
  bare.buildings.forEach((b, i) => { for (const k of ['x0', 'z0', 'x1', 'z1', 'y0', 'cond', 'storeys']) assert.equal(D.buildings[i][k], b[k]); });
  const m = liveMap(decodeMap(encodeMap(D))), cost = supportCosts(m);
  for (const b of links) for (const id of [...b.wallIds, ...b.roofIds, ...b.slabIds, ...b.link.flatMap((h) => D.buildings[h].wallIds)]) if (m.alive[id] && m.boxes[id].destructible) assert.notEqual(cost[id], 255, `${b.id}: block ${id} hangs on nothing`);
  for (const d of m.doors) m.alive[d.boxId] = 0;   // (open)
  for (const l of links) { if (l.cond === 2) ruins++; walk(m, l); }
});
test('some with a way through upstairs, some in ruins', () => { assert.ok(upstairs >= 4 && ruins >= 2 && doors > 40, `${upstairs} ${ruins} ${doors}`); });

test('the level editor: joined houses are one thing, taken away whole', async () => {
  const { Doc } = await import('../tools/editor/disk.js'), { mkdtempSync, rmSync } = await import('node:fs'), { tmpdir } = await import('node:os'), { join } = await import('node:path');
  const dir = mkdtempSync(join(tmpdir(), 'gl-joined-'));
  try {
    for (const seed of [28, 39]) {
      const doc = new Doc(dir); doc.open({ seed });
      assert.equal(doc.built.wrong, null);
      const all = doc.base.objects.list.filter((o) => o.kind === 'house'), D = doc.built.data;
      assert.ok(all.some((o) => o.label === 'Houses joined up'));
      for (const b of D.buildings) if (b.link) { const o = all.find((q) => q.lists.buildings.includes(b.id)); assert.ok(b.link.every((h) => o.lists.buildings.includes(h))); for (const id of [...b.wallIds, ...b.sills]) assert.ok(o.boxes.includes(id)); }
      const one = all.find((o) => o.label === 'Houses joined up'); doc.edit({ do: 'remove', kind: 'object', uid: one.uid });
      assert.equal(doc.built.wrong, null); assert.equal(doc.built.data.buildings.length, D.buildings.length - one.lists.buildings.length);
      for (const b of doc.built.data.buildings) if (b.link) for (const h of b.link) assert.ok(h >= 0 && h < doc.built.data.buildings.length);
      doc.save(`joined-${seed}`); const again = new Doc(dir); again.open({ slug: `joined-${seed}` }); assert.equal(again.note, '');
    }
  } finally { rmSync(dir, { recursive: true }); }
});

test('the level editor: two houses joined by hand, in line with each other at any angle, moved as one, taken apart', async () => {
  const { Doc } = await import('../tools/editor/disk.js'), { mkdtempSync, rmSync } = await import('node:fs'), { tmpdir } = await import('node:os'), { join } = await import('node:path');
  const dir = mkdtempSync(join(tmpdir(), 'gl-join2-')), op = (o) => ({ kind: 'object', ...o });
  try {
    const doc = new Doc(dir); doc.open({ seed: 1337, biome: 'countryside' });
    const n = doc.built.data.buildings.length, before = doc.built.hash, put = (house, x, z, deg) => { doc.edit({ do: 'add', kind: 'house', house, x, z, deg }); return doc.edits.added.at(-1).uid; };
    // two put down somewhere open, aslant to the map and to each other
    let a = null, b = null;
    for (let k = 0; k < 400 && !b; k++) {
      const x = Math.round(Math.sin(k * 12.9) * 150), z = Math.round(Math.cos(k * 7.7) * 150), at = doc.past.length;
      try { a = put('townhouse', x, z, 35); b = put('tenement', x + 22, z + 4, 80); } catch { b = null; while (doc.past.length > at) doc.undo(); }
    }
    assert.ok(b, 'room for two');
    assert.throws(() => doc.edit(op({ do: 'join', uid: b, to: a })), /angles|apart|face/);
    doc.edit(op({ do: 'bring', uid: b, to: a }));
    const link = () => doc.built.data.buildings.filter((q) => q.link && q.link.every((h) => h >= n)), live = () => { const m = liveMap(decodeMap(doc.built.bytes)); for (const d of m.doors) m.alive[d.boxId] = 0; return m; };
    assert.equal(link().length, 1); assert.equal(doc.built.data.buildings.length, n + 3); assert.equal(doc.built.wrong, null); assert.equal(doc.edits.joins.length, 1);
    { const m = live(), l = m.buildings[link()[0].id]; assert.ok(l.fr !== undefined && Math.abs(m.frames[l.fr].s) > 0.1, 'at an angle'); walk(m, l);
      const cost = supportCosts(m); for (const q of [l, ...l.link.map((h) => m.buildings[h])]) for (const id of [...q.wallIds, ...q.roofIds, ...q.slabIds]) assert.ok(!m.alive[id] || cost[id] !== 255, `block ${id} hangs on nothing`); }
    assert.throws(() => doc.edit(op({ do: 'join', uid: a, to: b })), /already/);
    // moved as one; not turned
    const at = (uid) => doc.edits.added.find((q) => q.uid === uid).at, pa = at(a), pb = at(b); let went = false;
    assert.throws(() => doc.edit(op({ do: 'move', uid: a, ...pa, deg: pa.deg + 90 })), /take them apart/);
    for (let k = 1; k < 200 && !went; k++) { const dx = Math.round(Math.sin(k) * (4 + k)), dz = Math.round(Math.cos(k * 1.7) * (4 + k)); try { doc.edit(op({ do: 'move', uid: b, ...pb, dx: pb.dx + dx, dz: pb.dz + dz })); went = true; assert.deepEqual(at(a), { ...pa, dx: pa.dx + dx, dz: pa.dz + dz }); } catch (e) { if (e.code === 'ERR_ASSERTION') throw e; } }
    assert.ok(went); walk(live(), live().buildings[link()[0].id]);
    // its project makes the saved map again
    doc.save('joined-by-hand'); const again = new Doc(dir); again.open({ slug: 'joined-by-hand' }); assert.equal(again.note, ''); assert.deepEqual(again.edits.joins, doc.edits.joins);
    // one taken away leaves the other whole; apart, both are as they were put down
    doc.edit(op({ do: 'remove', uid: a })); assert.equal(doc.edits.joins.length, 0); assert.equal(link().length, 0); assert.equal(doc.built.data.buildings.length, n + 1); doc.undo();
    doc.edit(op({ do: 'apart', uid: a })); assert.equal(link().length, 0); assert.equal(doc.built.data.buildings.length, n + 2);
    while (doc.past.length) doc.undo();
    assert.equal(doc.built.hash, before);
  } finally { rmSync(dir, { recursive: true }); }
});
