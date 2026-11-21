// Interest management: rate tiers by distance, held records byte-identical (so free in a delta), and the client's
// per-entity tracks interpolating between each entity's own samples.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Writer } from '../wire/codec.js';
import { deltaEncode } from '../wire/delta.js';
import { Interest, RecordFrame, RecordView } from '../server/interest.js';
import { EntityTracks, sampleTick } from '../client/tracks.js';

test('tiers: near every snapshot, far every nth, staggered by id', () => {
  const it = new Interest({ tiers: [[100, 1], [200, 2], [Infinity, 4]] });
  assert.deepEqual([50, 100, 150, 250, 1e6].map((d) => it.every(d)), [1, 1, 2, 4, 4]);
  const count = (d, id) => Array.from({ length: 12 }, (_, s) => it.due(d, id, s)).filter(Boolean).length;
  assert.equal(count(50, 3), 12); assert.equal(count(150, 3), 6); assert.equal(count(500, 3), 3);
  const first = (id) => Array.from({ length: 4 }, (_, s) => s).find((s) => it.due(500, id, s));
  assert.notEqual(first(0), first(1), 'far entities refresh in different snapshots');
});

test('views: held records repeat the confirmed snapshot, so they XOR to nothing against the delta baseline', () => {
  const frame = new RecordFrame({ stampAt: 1 }), view = new RecordView();
  const body = (tick, due, base) => {
    frame.begin(tick);
    for (let id = 0; id < 20; id++) frame.add(id, (w) => w.u8(id).u8(0).f32(Math.sin(tick + id)).f32(Math.cos(tick * id)));
    const w = new Writer(); const fresh = view.write(w, frame, due, tick, base); return { bytes: w.bytes().slice(), fresh };
  };
  const a = body(3, () => true, 0);
  assert.equal(a.fresh, 20, 'no baseline yet: everything fresh');
  body(6, () => true, 0);                                   // sent, not confirmed
  const c = body(9, (id) => id < 5, 3);                      // the client confirmed tick 3
  assert.equal(c.fresh, 5);
  assert.equal(c.bytes.length, a.bytes.length, 'the layout never shifts');
  assert.deepEqual(c.bytes.subarray(50), a.bytes.subarray(50), 'held records are the confirmed snapshot byte for byte');
  assert.ok(deltaEncode(c.bytes, a.bytes).length < deltaEncode(body(12, () => true, 3).bytes, a.bytes).length / 3, 'far smaller delta');
  assert.ok([...view.sent.keys()].every((t) => t >= 3), 'snapshots older than the confirmed one are let go');
});

test('views: an id that comes back is never served bytes from before it left', () => {
  const frame = new RecordFrame({ stampAt: 1 }), view = new RecordView();
  const send = (tick, ids, base) => { frame.begin(tick); for (const id of ids) frame.add(id, (w) => w.u8(id).u8(0).u8(tick)); const w = new Writer(); view.write(w, frame, () => false, tick, base); return [...w.bytes()]; };
  send(3, [1, 2], 0);
  send(6, [1], 3);            // 2 hidden (a wreck cleared away)
  const back = send(9, [1, 2], 3);
  assert.deepEqual(back.slice(3), [2, 9, 9], 'fresh, although the confirmed snapshot (tick 3) had a record of id 2');
});

test('views: a viewer gets the frame as it is', () => {
  const frame = new RecordFrame({ stampAt: 1 }).begin(5); frame.add(1, (w) => w.u8(1).u8(0)); frame.add(2, (w) => w.u8(2).u8(0));
  const w = new Writer(); new RecordView().writeAll(w, frame);
  assert.deepEqual([...w.bytes()], [1, 5, 2, 5], 'records with their stamps');
});

test('stamps: the tick a record last changed; unchanged records repeat byte for byte, renewed every 128 ticks', () => {
  const frame = new RecordFrame({ stampAt: 1 });
  const rec = (tick, x) => { frame.begin(tick); frame.add(1, (w) => w.u8(1).u8(0).f32(x)); return new Uint8Array(frame.w.buf, 0, frame.w.o).slice(); };
  assert.equal(rec(10, 5)[1], 10, 'new: stamped now');
  assert.equal(rec(13, 5)[1], 10, 'unchanged: keeps its stamp');
  assert.deepEqual(rec(16, 5), rec(19, 5), 'and its bytes');
  assert.equal(rec(22, 6)[1], 22, 'changed: stamped now');
  assert.equal(rec(22 + 128, 6)[1], 150, 'renewed before the low byte could wrap');
});

test('tracks: sample ticks from stamps, per-entity interpolation, extra delay only for slow tiers', () => {
  assert.equal(sampleTick(300, 300 & 255), 300);
  assert.equal(sampleTick(300, 297 & 255), 297);
  assert.equal(sampleTick(256 + 2, 255), 255, 'across the wrap');
  const tr = new EntityTracks({ snapshotEvery: 3, ease: 100 });
  for (const t of [3, 6, 9, 12]) tr.push(1, t, { x: t });          // every snapshot
  assert.equal(tr.push(2, 0, { x: 0 }), true);
  assert.equal(tr.push(2, 0, { x: 0 }), false, 'the same stamp: held or unchanged, no sample');
  tr.push(2, 9, { x: 9 });                                         // refreshed every third snapshot
  for (const t of [0, 60]) tr.push(3, t, { x: t });                // stood still, then moved
  const [a, b, t] = tr.sample(1, 7.5);
  assert.deepEqual([a.x, b.x, t], [6, 9, 0.5]);
  const [c, d, u] = tr.sample(2, 9);
  assert.deepEqual([c.x, d.x, +u.toFixed(3)], [0, 9, 0.333]);
  const [e, f, v] = tr.sample(3, 57); assert.deepEqual([e.x, f.x, +v.toFixed(2)], [0, 60, 0.95], 'a pause earns no extra delay');
  tr.retain(new Set([1])); assert.ok(!tr.has(2));
  assert.equal(tr.sample(9, 5), null);
});
