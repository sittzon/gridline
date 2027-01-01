// Trenches, shell holes and outcrops in the level editor (tools/editor/pieces.js): put down on any land, moved, resized, taken away and
// saved in the map itself, refused where they can't be, and a saved map's own to be had again without its project.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Doc } from '../tools/editor/disk.js';
import { Refused } from '../tools/editor/model.js';
import { decodeMap } from '../shared/mapfile.js';
import { liveMap } from '../shared/map.js';
import { generateMap } from '../shared/mapgen.js';
import { extraVehicleSpawns, NEWER } from '../shared/vehicle-spots.js';
import { endNear, layTrenches, meet, mouthsOf, trenchFault } from '../shared/trenches.js';
import { asTrench } from '../tools/editor/shore.js';
import { checkMap } from '../server/mapcheck.js';
import { createPlayerState, stepPlayer } from '../shared/sim.js';
import { quantizeInput } from '../shared/protocol.js';
import { BTN, DT } from '../shared/constants.js';

const dir = mkdtempSync(join(tmpdir(), 'gl-earth-')); test.after(() => rmSync(dir, { recursive: true, force: true }));
const add = (piece, x, z, more = {}) => ({ do: 'add', kind: 'piece', piece, x, z, deg: 0, ...more });
const rnd = (() => { let a = 5; return () => { a = (Math.imul(a, 1103515245) + 12345) >>> 0; return a / 4294967296; }; })();
// the first place of many that takes it
function place(doc, piece, more, tries = 60) { const R = doc.built.data.playBound - 20, why = {}; for (let k = 0; k < tries; k++) { const op = add(piece, (rnd() * 2 - 1) * R, (rnd() * 2 - 1) * R, { deg: Math.floor(rnd() * 360), ...more }), no = doc.preview(op); if (!no) { doc.edit(op); return doc.edits.added.at(-1); } why[no] = 1; } assert.fail(`${piece}: nowhere (${Object.keys(why).slice(0, 6).join(' | ')})`); }

for (const [seed, biome] of [[1337, 'countryside'], [42, 'desert']]) test(`put down on ${biome} land: the game can play it, and a soldier gets out of every trench`, () => {
  const doc = new Doc(dir); doc.open({ seed, biome }); const had = doc.built.data.earthworks ?? { trenches: [], holes: [] }, rocks = doc.built.data.outcrops?.length ?? 0;   // (a generated map's own, shared/gen/digin.js)
  const t = place(doc, 'trench', { len: 3 }), h = place(doc, 'hole', {}), c = place(doc, 'tor', {}); assert.equal(t.len, 3); assert.equal(h.len, 3.2); assert.ok(Number.isInteger(c.seed));
  assert.equal(doc.built.wrong, null);
  const D = doc.built.data, m = liveMap(decodeMap(doc.built.bytes)); assert.equal(D.earthworks.trenches.at(-1).bays, 3); assert.equal(m.trenches.length, had.trenches.length + 1); assert.equal(m.shellHoles.length, had.holes.length + 1); assert.equal(m.outcrops.length, rocks + 1); assert.equal(m.outcrops.at(-1).size, 'tor');
  const T = m.trenches.at(-1); assert.equal(trenchFault(T), null);
  for (const r of T.plan) if (r[4] === 'step') {   // (out over the parapet, jumping)
    const u = (r[0] + r[2]) / 2, x = T.X(u, 1.6), z = T.Z(u, 1.6), s = Object.assign(createPlayerState(), { alive: 1, x, z, y: m.footing(x, z), onGround: 1 }), yaw = Math.atan2(-(T.X(u, 5) - x), -(T.Z(u, 5) - z));
    for (let k = 0; k < 360; k++) stepPlayer(s, quantizeInput({ buttons: k % 50 < 4 ? BTN.JUMP : 0, yaw, pitch: 0, mx: 0, mz: 1, weapon: 0 }), m, DT);
    assert.ok(Math.hypot(s.x - x, s.z - z) > 2.2, 'stuck in it');
  }
  // the page picks each by what the live map calls it
  const O = doc.built.owners; assert.deepEqual([O.trenches, O.shellHoles, O.outcrops].map((l) => O.uids[l.at(-1)]), [t.uid, h.uid, c.uid]);
  for (const a of [t, h, c]) { const o = O.info.find((q) => q.uid === a.uid); assert.ok(o.b.every(Number.isFinite) && o.b[0] <= a.at.dx && o.b[3] >= a.at.dx && o.move && o.home.length === 4); }
});

test('moved, turned, resized, another shape, taken away, undone; a saved map\'s own are pieces again without its project', () => {
  const doc = new Doc(dir); doc.open({ slug: undefined, seed: 1337, biome: 'countryside' });
  const plain = Buffer.from(doc.built.bytes), t = place(doc, 'trench', {}), k = place(doc, 'knoll', { seed: 5 }); assert.equal(t.len, 2);
  const at = (uid) => doc.edits.added.find((a) => a.uid === uid), obj = (uid, o) => ({ kind: 'object', uid, ...o });
  const wrong = (op, re) => assert.throws(() => doc.edit(op), (e) => e instanceof Refused && re.test(e.message));
  doc.edit(obj(t.uid, { do: 'length', len: 1 })); assert.equal(doc.built.data.earthworks.trenches[0].bays, 1);
  wrong(obj(t.uid, { do: 'length', len: 9 }), /fire bays/); wrong(obj(t.uid, { do: 'shape', seed: 3 }), /outcrop/); wrong(add('tor', 0, 0, { seed: -1 }), /shapes/);
  const y = doc.built.data.outcrops[0]; doc.edit(obj(k.uid, { do: 'shape', seed: 77 })); assert.equal(doc.built.data.outcrops[0].seed, 77); assert.equal(doc.built.data.outcrops[0].x, y.x);
  for (const way of [1, -1]) if (!doc.preview(obj(k.uid, { do: 'move', ...k.at, dx: k.at.dx + way }))) { doc.edit(obj(k.uid, { do: 'move', ...k.at, dx: k.at.dx + way })); assert.equal(doc.built.data.outcrops[0].x, at(k.uid).at.dx); break; }
  doc.save('earth-test');
  // with its project, and as land to start from
  const two = new Doc(dir); two.open({ slug: 'earth-test' }); assert.equal(two.note, ''); assert.equal(two.edits.added.length, 2);
  const three = new Doc(dir); three.open({ bytes: Buffer.from(doc.built.bytes), name: 'x' }); assert.equal(three.edits.added.length, 2); assert.equal(three.dirty, false);
  for (const f of ['earthworks', 'outcrops']) { const a = structuredClone(three.built.data[f]), b = doc.built.data[f]; assert.deepEqual(JSON.parse(JSON.stringify(a)), JSON.parse(JSON.stringify(b))); }
  for (const a of three.edits.added.slice()) three.edit(obj(a.uid, { do: 'remove' })); assert.equal(three.built.data.earthworks, undefined); assert.equal(three.built.data.outcrops, undefined); assert.equal(three.built.wrong, null);
  while (doc.past.length) doc.undo(); doc.unsave(); assert.deepEqual(Buffer.from(doc.built.bytes), plain);
});

test('refused where it can\'t be, and says why', () => {
  const doc = new Doc(dir); doc.open({ seed: 1337, biome: 'countryside' });
  const D = doc.built.data, t = place(doc, 'trench', {}), no = (op, re) => assert.match(doc.preview(op) ?? 'taken', re);
  const road = D.roads[0].pts[20], b = D.buildings[0], v = D.vehicleSpawns[0];
  no(add('trench', ...road), /road|way|water|steep|see/); no(add('hole', ...road), /road|way/); no(add('ledge', ...road), /road|way|water/);
  no(add('trench', (b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2), /way|road|steep/); no(add('tor', v.x, v.z), /way|parked|road/); no(add('trench', D.playBound - 3, 0), /outside|way|steep|water|see/);
  no(add('trench', t.at.dx + 3, t.at.dz + 3), /runs into another|way|steep|road|see/); { const a = t.at.deg * Math.PI / 180, u = 4, v = 0.6; no(add('fence', t.at.dx - Math.cos(a) * u - Math.sin(a) * v, t.at.dz + Math.sin(a) * u - Math.cos(a) * v), /a trench there/); } no(add('tor', t.at.dx, t.at.dz), /trench|way/); no(add('hole', t.at.dx, t.at.dz), /way|trench/);
  const c = D.trees.length; doc.edit({ do: 'put', kind: 'paint', what: 'tree:1', x: t.at.dx, z: t.at.dz, turns: 0 }); assert.ok(doc.built.data.trees.length <= c, 'a tree in the trench');
});

test('a file that says it has more, or what isn\'t one, isn\'t a map the game plays', () => {
  const doc = new Doc(dir); doc.open({ slug: 'earth-test' }); const { bytes, data } = doc.built;
  assert.equal(checkMap(() => decodeMap(bytes), data.level), null);
  const bad = (f) => checkMap(() => { const D = decodeMap(bytes); f(D); return D; }, data.level), t = data.earthworks.trenches[0];
  for (const f of [(D) => { D.earthworks.trenches = Array(25).fill(t); }, (D) => { D.earthworks.trenches[0].bays = 60; }, (D) => { D.earthworks.trenches[0].c = 0.5; }, (D) => { D.earthworks.trenches[0].bays = 0; }, (D) => { D.earthworks.trenches[0].len = 8; }, (D) => { Object.assign(D.earthworks.trenches[0], { bays: 0, len: 90 }); }, (D) => { D.earthworks.holes = [{ x: 0, z: 0, r: 90 }]; }, (D) => { D.outcrops[0].size = 'alp'; }, (D) => { D.outcrops[0].x = NaN; }, (D) => { D.outcrops = Array(31).fill(D.outcrops[0]); }]) assert.ok(bad(f), String(f));
});

test('joined: a trench brought to another\'s end, and a connecting trench on to its back; saved and opened again, still joined', () => {
  const doc = new Doc(dir); doc.open({ seed: 1337, biome: 'countryside' });
  let ok = 0; const plan = (a) => asTrench(a.piece, a.at.dx, a.at.dz, a.at.deg, a.len);
  for (let k = 0; k < 40 && ok < 2; k++) {
    const t = place(doc, 'trench', { len: 1 }), all = layTrenches([plan(t)], () => 0), me = all[0];
    for (const turn of [0, 25, 335]) {
      const [u, v] = mouthsOf(me).find(([, v]) => v > -5), deg = (t.at.deg + turn) % 360, at = [me.X(u + Math.sign(u) * 6, v), me.Z(u + Math.sign(u) * 6, v)], to = meet(asTrench('trench', ...at, deg, 1), all);
      if (!to) { assert.ok(turn, 'no end near'); continue; } const op = add('trench', ...to, { deg, len: 1 }); if (doc.preview(op)) continue;
      doc.edit(op); const T = liveMap(doc.built.data).trenches, n = T.length; assert.equal(T[n - 1].joints.length, 1); assert.equal(T[n - 2].joints.length, 1);
      const [bu, bv] = mouthsOf(me).find(([, v]) => v < -5), b = [me.X(bu, bv), me.Z(bu, bv)], L = add('link', me.X(bu, bv - 4.8), me.Z(bu, bv - 4.8), { deg: (t.at.deg + 90) % 360, len: 9.6 });
      assert.ok(endNear(b[0] + 0.4, b[1], all)); if (!doc.preview(L)) { doc.edit(L); const M = liveMap(doc.built.data); assert.equal(M.trenches.at(-1).joints.length, 1); assert.equal(M.trenches.at(-1).len, 9.6); ok++; }
      break;
    }
  }
  assert.ok(ok, 'none could be joined'); assert.equal(doc.built.wrong, null); doc.save('earth-joined');
  const again = new Doc(dir); again.open({ slug: 'earth-joined' }); assert.equal(again.note, ''); const bare = new Doc(dir); bare.open({ bytes: Buffer.from(doc.built.bytes), name: 'x' });
  for (const d of [again, bare]) assert.deepEqual(liveMap(d.built.data).trenches.map((t) => t.joints.length), liveMap(doc.built.data).trenches.map((t) => t.joints.length));
});

test('the vehicles the server places stand where the game has them, and any edit goes through', () => {
  for (const seed of [28, 44]) {   // (28: worked out without its shell holes, its transport had stood on one, and every edit was refused)
    const D = generateMap(seed), doc = new Doc(dir); doc.open({ seed }); assert.ok(D.earthworks);
    const at = (v) => `${v.type}/${v.team} ${v.x.toFixed(2)},${v.z.toFixed(2)}`;
    assert.deepEqual(doc.edits.spawns.filter((v) => NEWER.has(v.type)).map(at), extraVehicleSpawns(liveMap(D)).map(at));
    doc.edit({ do: 'remove', kind: 'object', uid: doc.base.objects.list.filter((o) => o.kind === 'house').at(-1).uid }); assert.equal(doc.built.wrong, null);
  }
});
