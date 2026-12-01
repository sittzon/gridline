// The example game end to end over a real socket: the arena server (static host, WebSocket endpoint, snapshot
// sessions, fixed-step loop) and a headless client (Connection, prediction, delta snapshots, events). The client's
// prediction has to land exactly on the server's position once its inputs are applied.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createArenaServer } from '../examples/arena/server.js';
import { ArenaClient } from '../examples/arena/client/net.js';
import { step, quantizeInput, BLOCKS, ARENA } from '../examples/arena/shared/game.js';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(cond, ms = 5000) { const t = Date.now(); while (!cond()) { if (Date.now() - t > ms) throw new Error('timed out'); await wait(10); } }

test('arena sim: same inputs, same positions; kept inside the arena and out of blocks', () => {
  const a = { x: 0, z: 5 }, b = { x: 0, z: 5 };
  for (let s = 1; s <= 600; s++) {
    const i = quantizeInput({ seq: s, mx: Math.sin(s * 0.05), mz: Math.cos(s * 0.031), aim: s * 0.01, buttons: 0 });
    step(a, i); step(b, quantizeInput(i));
    assert.equal(a.x, b.x); assert.equal(a.z, b.z);
    assert.ok(Math.abs(a.x) <= ARENA.half && Math.abs(a.z) <= ARENA.half);
    for (const [bx, bz, hw, hd] of BLOCKS) assert.ok(!(Math.abs(a.x - bx) < hw && Math.abs(a.z - bz) < hd), 'not inside a block');
  }
});

test('loopback: join, predict, deltas and events arrive, prediction ends on the server position', async () => {
  const srv = await createArenaServer({ port: 0, bots: 3, seed: 7 });
  const cl = new ArenaClient({ url: `ws://127.0.0.1:${srv.port}/ws`, name: 'probe' });
  const seen = [];
  cl.net.h.event = ((orig) => (e) => { seen.push(e.kind); orig(e); })(cl.net.h.event);
  try {
    cl.connect();
    await until(() => cl.net.state === 'open' && cl.self.alive, 8000);
    // The probe can't be hurt: the bots still fight (and shoot at it), but where they stand when it walks by depends on
    // how the loop's ticks fall against the test's timers, so under load they sometimes killed it mid-walk.
    Object.defineProperty(srv.game.players.get(cl.id), 'hp', { get: () => ARENA.hp, set() {}, configurable: true });
    // walk a path for 3 s at 60 inputs a second, firing
    for (let t = 0; t < 180; t++) {
      cl.input({ mx: Math.cos(t / 40), mz: Math.sin(t / 25), aim: t / 30, buttons: t % 20 === 0 ? 1 : 0 });
      await wait(1000 / 60);
    }
    const sent = cl.seq;
    await until(() => cl.last?.self.lastSeq === sent && cl.pending.length === 0, 3000);   // everything applied and confirmed
    const me = srv.game.players.get(cl.id);
    assert.ok(me && me.alive, 'still alive');
    assert.equal(sent, 180, 'every input was predicted and sent');
    assert.equal(cl.self.x, me.x, 'predicted x = server x');
    assert.equal(cl.self.z, me.z, 'predicted z = server z');
    assert.ok(Math.hypot(me.x, me.z) > 0.5, 'and it moved');
    assert.ok(cl.snapshots > 40, `snapshots arrive (${cl.snapshots})`);
    assert.ok(srv.game.stats.deltas > 20, `most as deltas (${srv.game.stats.deltas} of ${srv.game.stats.snapshots})`);
    assert.ok(srv.game.stats.bytesSnap < srv.game.stats.bytesFull * 0.8, 'deltas are smaller than full snapshots');
    assert.ok(cl.net.offset !== null && Math.abs(cl.net.serverTick() - srv.game.tick) < 10, 'clock in sync with the server');
    assert.ok(seen.length > 0, 'world events (shots) arrive');
    assert.ok(cl.last.players.size >= 4, 'everyone in the snapshot');
    assert.ok(cl.held > 0 && cl.fresh > 0, `far players are held between refreshes (${cl.fresh} fresh, ${cl.held} held)`);
    assert.ok(srv.game.refreshed < srv.game.records, 'the server refreshes fewer records than it sends');
  } finally { cl.close(); await srv.close(); }
});

test('loopback: an old client is told it is out of date', async () => {
  const srv = await createArenaServer({ port: 0, bots: 0 });
  let reason = null;
  const cl = new ArenaClient({ url: `ws://127.0.0.1:${srv.port}/ws`, onKick: (r) => { reason = r; } });
  cl.net.hello = function () { const b = Object.getPrototypeOf(this).hello.call(this); b[1] = 0; return b; };   // version 0
  try {
    cl.connect();
    await until(() => reason !== null);
    assert.equal(reason, 'out of date');
    assert.equal(cl.net.state, 'fatal', 'no reconnect loop');
  } finally { cl.close(); await srv.close(); }
});
