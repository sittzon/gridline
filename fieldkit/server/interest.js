// Interest management: each client gets every entity, but the ones far from it are refreshed less often. Between
// refreshes the client is sent the entity's bytes from the snapshot it last confirmed - the baseline its delta is
// taken against (fieldkit/server/session.js) - so a held entity XORs to nothing and costs nothing on the wire, and the
// snapshot's layout never shifts.
//
//   const interest = new Interest({ tiers: [[160, 1], [320, 2], [Infinity, 3]] });   // metres -> every n snapshots
//   per snapshot:  frame.begin(tick); for each entity: frame.add(id, (w) => { w.u8(id).u8(flags).u8(0); ...state });
//   per client:    view.write(w, frame, (id) => always(id) || interest.dueSq(distanceSquared(id), id, snap),
//                             tick, session.ackTick)
//                  (a client that should see everything fresh: view.writeAll(w, frame))
//
// Each record has a stamp byte (at `stampAt`; the game writes a placeholder there): the low byte of the tick its
// content last changed. A held record carries its older stamp, so the client can tell it from a newer one it already
// has; an entity that doesn't change keeps its stamp, so even fresh its record repeats byte for byte. The stamp is
// renewed every `restamp` ticks, which keeps it unambiguous (with up to `keep` snapshots of baselines). The client
// recovers the full tick with sampleTick() (fieldkit/client/tracks.js) and interpolates each entity between its own
// samples. Ids are 0..maxId-1. The fresh records are written once per snapshot and shared by all clients.
import { Writer } from '../wire/codec.js';

export class Interest {
  // tiers: [[maxDistance, everyNthSnapshot], ...] in increasing distance; past the last, its rate
  constructor({ tiers = [[160, 1], [320, 2], [Infinity, 3]] } = {}) {
    this.tiers = tiers; this.sq = tiers.map(([d, n]) => [d * d, n]);
  }
  every(dist) { return this.everySq(dist * dist); }
  everySq(d2) { const t = this.sq; for (let i = 0; i < t.length; i++) if (d2 <= t[i][0]) return t[i][1]; return t[t.length - 1][1]; }
  // is an entity at this distance due in snapshot number `snap`? Staggered by id, so the far entities spread over
  // the snapshots instead of all refreshing in the same one.
  due(dist, id, snap) { return this.dueSq(dist * dist, id, snap); }
  dueSq(d2, id, snap) { const n = this.everySq(d2); return n <= 1 || (snap + id) % n === 0; }
}

// The fresh records of one snapshot, written once and shared by every client's view; stamps them.
export class RecordFrame {
  constructor({ size = 2048, stampAt = 1, restamp = 128 } = {}) {
    this.w = new Writer(size); this.ids = []; this.ends = []; this.stampAt = stampAt; this.restamp = restamp;
    this.prev = [];   // id -> { bytes (the record as last stamped), stamp, at (its tick) }
    this.seen = [];   // id -> the tick of the last frame it was in
    this.since = [];  // id -> the tick it (re)appeared: older baselines know nothing of this life of it
    this.tick = 0; this.last = -1;
  }
  begin(tick) { this.w.reset(); this.ids.length = 0; this.ends.length = 0; this.last = this.tick; this.tick = tick; return this; }
  add(id, write) {
    const w = this.w, start = w.o;
    write(w);
    if (this.seen[id] !== this.last) this.since[id] = this.tick;
    this.seen[id] = this.tick;
    const len = w.o - start, buf = new Uint8Array(w.buf, start, len), k = this.stampAt;
    let p = this.prev[id], same = p !== undefined && p.bytes.length === len && this.tick - p.at < this.restamp;
    if (same) { const b = p.bytes; for (let i = 0; i < len; i++) if (i !== k && b[i] !== buf[i]) { same = false; break; } }
    if (same) buf[k] = p.stamp;
    else {
      buf[k] = this.tick & 255;
      if (p === undefined || p.bytes.length !== len) p = this.prev[id] = { bytes: new Uint8Array(len), stamp: 0, at: 0 };
      p.bytes.set(buf); p.stamp = this.tick & 255; p.at = this.tick;
    }
    this.ids.push(id); this.ends.push(w.o);
  }
  get count() { return this.ids.length; }
}

// One client's side: what it was sent in each recent snapshot, so a held record can repeat the confirmed one.
export class RecordView {
  constructor({ keep = 32, maxId = 256 } = {}) { this.keep = keep; this.maxId = maxId; this.sent = new Map(); this.pool = []; }
  // Append the frame's records: fresh where due(id, index) says so, or where the snapshot of baseTick (the one the
  // client confirmed) has no record of that id; otherwise that snapshot's bytes. Returns how many went fresh.
  write(w, frame, due, tick, baseTick = 0) {
    const ids = frame.ids, ends = frame.ends, total = frame.w.o, base = baseTick ? this.sent.get(baseTick) : undefined, since = frame.since;
    w.ensure(total);
    const src = new Uint8Array(frame.w.buf, 0, total), dst = new Uint8Array(w.buf), o0 = w.o;
    const rec = this.pool.pop() || { bytes: new Uint8Array(total * 2 + 64), start: new Int32Array(this.maxId), len: new Int32Array(this.maxId), ids: [] };
    for (const id of rec.ids) rec.len[id] = 0;   // (only the slots it used last time)
    rec.ids.length = 0;
    let fresh = 0, start = 0, o = o0;
    for (let i = 0; i < ids.length; i++) {
      const id = ids[i], end = ends[i], len = end - start;
      rec.start[id] = o - o0; rec.len[id] = len; rec.ids.push(id);
      if (base !== undefined && base.len[id] === len && since[id] <= baseTick && !due(id, i)) { const b = base.bytes, s = base.start[id]; for (let j = 0; j < len; j++) dst[o + j] = b[s + j]; }
      else { for (let j = 0; j < len; j++) dst[o + j] = src[start + j]; fresh++; }
      o += len; start = end;
    }
    w.o = o;
    if (rec.bytes.length < o - o0) rec.bytes = new Uint8Array((o - o0) * 2);
    rec.bytes.set(dst.subarray(o0, o));
    this.remember(tick, rec, baseTick);
    return fresh;
  }
  // everything fresh (a viewer with no place in the world): the frame as it is
  writeAll(w, frame) { w.raw(new Uint8Array(frame.w.buf, 0, frame.w.o)); return frame.ids.length; }
  remember(tick, rec, baseTick) {
    const old = this.sent.get(tick); if (old) this.pool.push(old);
    this.sent.set(tick, rec);
    for (const [t, r] of this.sent) {   // (in insertion order: oldest first) drop what can no longer be a baseline
      if (this.sent.size <= this.keep && (!baseTick || t >= baseTick)) break;
      if (t === tick) break;
      this.sent.delete(t); this.pool.push(r);
    }
  }
  clear() { for (const r of this.sent.values()) this.pool.push(r); this.sent.clear(); }
}
