// Per-client delivery for an authoritative server: event queues, snapshots sent as deltas against the newest one the
// client confirmed, and backpressure. The game writes only its payloads; this file frames and sends them.
//
// Wire shapes (the game picks the type bytes):
//   events:   u8 eventsType, u32 tick, u16 count, then the global queue's bytes, then the client's own
//   snapshot: u8 snapshotType, u32 tick, then the body (the game's per-client part, then the part shared by all)
//   delta:    u8 deltaType, u32 tick, u32 baseTick, then deltaEncode(body, base body) (fieldkit/wire/delta.js)
import { Writer } from '../wire/codec.js';
import { deltaEncode } from '../wire/delta.js';

// A queue of events written straight into a Writer: push() counts one and hands back the writer for its bytes.
export class EventQueue {
  constructor(size = 256) { this.w = new Writer(size); this.n = 0; }
  push() { this.n++; return this.w; }
  reset() { this.w.reset(); this.n = 0; }
  bytes() { return this.w.bytes(); }
}

// bytesOut / bytesFull / bytesSnap are for a periodic log and reset by it; bytesTotal only grows
export const createNetStats = () => ({ bytesOut: 0, bytesTotal: 0, bytesFull: 0, bytesSnap: 0, snapshots: 0, deltas: 0 });

const DEFAULTS = { keep: 32, dropAt: 4 * 1024 * 1024, skipAt: 256 * 1024 };

// One per connection (a reconnect gets a new one, so it starts with full snapshots).
//   conn: { open, bufferedAmount, send(bytes), terminate() } (fieldkit/server/ws.js)
//   types: { events, snapshot, delta } message type bytes
//   dropAt: unsent bytes at which the connection is cut; skipAt: at which snapshots are skipped (events still go)
export class SnapshotSession {
  constructor(conn, { types, stats = createNetStats(), keep = DEFAULTS.keep, dropAt = DEFAULTS.dropAt, skipAt = DEFAULTS.skipAt }) {
    this.conn = conn; this.types = types; this.stats = stats;
    this.keep = keep; this.dropAt = dropAt; this.skipAt = skipAt;
    this.bodies = new Map();   // tick -> body sent (the baselines a delta may be against)
    this.ackTick = 0;
    this.w = new Writer(1024);
  }

  // the client has the snapshot of this tick (0: it lost its baselines, send a full one next)
  ack(tick) { this.ackTick = tick && this.bodies.has(tick) ? tick : tick ? this.ackTick : 0; }

  send(bytes) { this.conn.send(bytes); this.stats.bytesOut += bytes.length; this.stats.bytesTotal += bytes.length; }

  // One snapshot interval for this client. global / personal: EventQueues (personal is reset here). writeBody(w)
  // writes the client's own part of the snapshot body; common (bytes) is appended after it.
  // Returns false when the connection is gone or was cut.
  flush(tick, global, personal, writeBody, common) {
    const ws = this.conn;
    if (!ws.open) { personal.reset(); return false; }
    if (ws.bufferedAmount > this.dropAt) { ws.terminate(); return false; }
    const n = global.n + personal.n;
    if (n) {
      const w = this.w.reset().u8(this.types.events).u32(tick).u16(n);
      const g = global.bytes(), p = personal.bytes();
      const ev = new Uint8Array(w.o + g.length + p.length);
      ev.set(w.bytes(), 0); ev.set(g, w.o); ev.set(p, w.o + g.length);
      this.send(ev);
    }
    personal.reset();
    if (ws.bufferedAmount > this.skipAt) return true;
    const w = this.w.reset().u8(this.types.snapshot).u32(tick);
    writeBody(w);
    const out = new Uint8Array(w.o + common.length);
    out.set(w.bytes(), 0); out.set(common, w.o);
    const body = out.subarray(5), base = this.ackTick ? this.bodies.get(this.ackTick) : null;
    let msg = out;
    if (base) {
      const enc = deltaEncode(body, base);
      if (enc.length + 9 < out.length) {
        msg = new Uint8Array(9 + enc.length);
        msg[0] = this.types.delta; msg.set(out.subarray(1, 5), 1);
        new DataView(msg.buffer).setUint32(5, this.ackTick); msg.set(enc, 9);
        this.stats.deltas++;
      }
    }
    this.bodies.set(tick, body);
    if (this.bodies.size > this.keep) this.bodies.delete(this.bodies.keys().next().value);
    this.send(msg);
    this.stats.bytesFull += out.length; this.stats.bytesSnap += msg.length; this.stats.snapshots++;
    return true;
  }
}
