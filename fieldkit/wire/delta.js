// Delta snapshots: XOR against a confirmed baseline with zero-run packing.
// A snapshot's body is everything after its type byte and tick. Most of it repeats from one snapshot to the next
// (parked vehicles, flags, weather, players standing still), so once a client confirms a snapshot (an ack carrying its tick), the
// server sends later ones as a delta message: u32 tick, u32 baseTick, then the body XORed against that confirmed body, with
// the unchanged runs packed: u16 body length, then repeated [u8 zero-run][u8 n][n changed bytes]. The client rebuilds
// the exact full snapshot message, so everything that reads snapshots stays as it is. A client that never confirms keeps
// getting full snapshots; one that loses its baselines confirms tick 0 and gets a full one next.
export function deltaEncode(body, base) {
  const n = body.length, out = new Uint8Array(4 + 3 * n);   // worst case: every segment a 2-byte header and 1 byte
  let o = 0, i = 0;
  out[o++] = n & 255; out[o++] = n >> 8;
  const x = (k) => body[k] ^ (k < base.length ? base[k] : 0);
  while (i < n) {
    let z = 0;
    while (i < n && z < 255 && x(i) === 0) { z++; i++; }
    const at = o + 1; out[o] = z; o += 2;
    let lit = 0;
    // a literal run ends at two unchanged bytes in a row (a single one costs less inside the run than a new pair)
    while (i < n && lit < 255 && !(x(i) === 0 && (i + 1 >= n || x(i + 1) === 0))) { out[o++] = x(i); i++; lit++; }
    out[at] = lit;
  }
  return out.subarray(0, o);
}
export function deltaDecode(enc, base) {
  const n = enc[0] | (enc[1] << 8), body = new Uint8Array(n);
  let o = 2, i = 0;
  while (i < n) {
    const z = enc[o++], lit = enc[o++];
    for (let k = 0; k < z; k++, i++) body[i] = i < base.length ? base[i] : 0;
    for (let k = 0; k < lit; k++, i++) body[i] = enc[o++] ^ (i < base.length ? base[i] : 0);
  }
  return body;
}
// Client side: turn snapshot / delta bytes into the full snapshot message, remembering recent bodies as
// baselines. Returns { tick, full } or null when a delta's baseline is gone (confirm tick 0 to get a full one).
export class SnapshotBaselines {
  // snapshot / delta: the message type bytes of a full snapshot and of a delta against a confirmed one
  constructor({ keep = 64, snapshot, delta }) { this.keep = keep; this.snapshot = snapshot; this.delta = delta; this.bodies = new Map(); }
  clear() { this.bodies.clear(); }
  expand(data) {
    const u8 = data instanceof Uint8Array ? data : new Uint8Array(data), dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    const tick = dv.getUint32(1);   // (Writer is big-endian)
    let body;
    if (u8[0] === this.delta) {
      const base = this.bodies.get(dv.getUint32(5));
      if (!base) return null;
      body = deltaDecode(u8.subarray(9), base);
    } else body = u8.slice(5);
    this.bodies.set(tick, body);
    if (this.bodies.size > this.keep) this.bodies.delete(this.bodies.keys().next().value);
    const full = new Uint8Array(5 + body.length);
    full[0] = this.snapshot; full.set(u8.subarray(1, 5), 1); full.set(body, 5);
    return { tick, full };
  }
}
