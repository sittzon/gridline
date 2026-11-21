// The wire layer: the codec, delta packing, and a snapshot session on the server feeding the client's baselines - the
// client must rebuild every snapshot byte for byte, whatever it confirms or loses.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Writer, Reader } from '../wire/codec.js';
import { deltaEncode, deltaDecode, SnapshotBaselines } from '../wire/delta.js';
import { SnapshotSession, EventQueue, createNetStats } from '../server/session.js';
import { mulberry32 } from '../core/math.js';

test('codec: values round-trip, clamped where the type is narrow', () => {
  const w = new Writer(4);
  w.u8(200).i8(-5).u16(70000).i16(-300).u32(4e9).f32(1.5).f64(Math.PI).pos(-12.34).str('héllo');
  const r = new Reader(w.bytes());
  assert.deepEqual([r.u8(), r.i8(), r.u16(), r.i16(), r.u32(), r.f32(), r.f64()], [200, -5, 65535, -300, 4e9, 1.5, Math.PI]);
  assert.equal(r.pos(), Math.round(-12.34 * 64) / 64);
  assert.equal(r.str(), 'héllo');
  assert.throws(() => r.u8(), /truncated/);
});

test('delta: random bodies and changes decode exactly, unchanged ones pack small', () => {
  const rng = mulberry32(5);
  for (let k = 0; k < 300; k++) {
    const base = Uint8Array.from({ length: Math.floor(rng() * 600) }, () => Math.floor(rng() * 256));
    const body = Uint8Array.from({ length: Math.floor(rng() * 600) }, (_, i) => (i < base.length && rng() < 0.9 ? base[i] : Math.floor(rng() * 256)));
    assert.deepEqual(deltaDecode(deltaEncode(body, base), base), body);
  }
  const same = Uint8Array.from({ length: 1000 }, (_, i) => i & 255);
  assert.ok(deltaEncode(same, same).length < 20, 'nothing changed: a few bytes');
});

test('session -> baselines: every snapshot rebuilt exactly, through lost acks and lost baselines', () => {
  const sent = [];
  const conn = { open: true, bufferedAmount: 0, send: (b) => sent.push(b.slice()), terminate() {} };
  const types = { events: 9, snapshot: 10, delta: 11 };
  const stats = createNetStats();
  const session = new SnapshotSession(conn, { types, stats });
  const client = new SnapshotBaselines({ snapshot: 10, delta: 11 });
  const global = new EventQueue(), personal = new EventQueue();
  const rng = mulberry32(9);
  const world = Uint8Array.from({ length: 400 }, () => Math.floor(rng() * 256));
  for (let tick = 1; tick <= 400; tick++) {
    for (let c = 0; c < 6; c++) world[Math.floor(rng() * world.length)] = Math.floor(rng() * 256);   // a little changes each time
    if (rng() < 0.2) global.push().u8(7).u16(tick);
    sent.length = 0;
    session.flush(tick, global, personal, (w) => w.u16(tick & 0xffff), world);
    global.reset();
    const snap = sent.find((b) => b[0] === 10 || b[0] === 11);
    if (sent[0][0] === 9) assert.equal(new Reader(sent[0]).u8(), 9, 'events go first');
    const x = client.expand(snap);
    if (!x) { session.ack(0); continue; }   // the baseline is gone: ask for a full one
    // the exact full snapshot the server built
    const expect = new Uint8Array(5 + 2 + world.length);
    expect[0] = 10; new DataView(expect.buffer).setUint32(1, tick); new DataView(expect.buffer).setUint16(5, tick & 0xffff); expect.set(world, 7);
    assert.deepEqual(x.full, expect, `tick ${tick}`);
    if (rng() < 0.8) session.ack(tick);             // some acks are lost
    if (rng() < 0.01) client.clear();               // and now and then the client loses its baselines
  }
  assert.ok(stats.deltas > 250, `mostly deltas (${stats.deltas})`);
  assert.ok(stats.bytesSnap < stats.bytesFull * 0.3, 'much smaller than full snapshots');
});

test('session: backpressure skips snapshots, then cuts the connection', () => {
  let cut = false; const sent = [];
  const conn = { open: true, bufferedAmount: 300 * 1024, send: (b) => sent.push(b), terminate() { cut = true; } };
  const s = new SnapshotSession(conn, { types: { events: 1, snapshot: 2, delta: 3 } });
  const g = new EventQueue(); g.push().u8(1);
  s.flush(1, g, new EventQueue(), (w) => w.u8(0), new Uint8Array(4));
  assert.deepEqual(sent.map((b) => b[0]), [1], 'congested: events still go, the snapshot is skipped');
  conn.bufferedAmount = 5 * 1024 * 1024;
  assert.equal(s.flush(2, g, new EventQueue(), (w) => w.u8(0), new Uint8Array(4)), false);
  assert.ok(cut, 'far behind: cut');
});
