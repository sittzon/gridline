// Compact binary protocol. Every message starts with a u8 type.
export const C = { HELLO: 1, INPUT: 2, PING: 3, SPAWN: 4, CHAT: 6, TEAM: 7, BOTSKILL: 8, SQUAD: 9, CALLOUT: 10, ACK: 11 };
export const S = { WELCOME: 1, SNAPSHOT: 2, EVENTS: 3, PONG: 4, ROSTER: 5, KICK: 6, CALLOUT: 7, DELTA: 8 };
export const E = {
  SHOT: 1, KILL: 2, HIT: 3, DAMAGE: 4, EXPLODE: 5, DESTROY: 6, FLAG: 7, ROUND: 8, CHAT: 10, THROW: 12, RESET: 13,
  VFIRE: 14, VDESTROY: 15, LIGHTNING: 16, VHIT: 17, BOTSKILL: 18, REVIVE: 19, TOPPLE: 20, DOOR: 21, SHOVE: 22, // SHOVE: u16 box, pos x0, pos y0, pos z0 (its new corner: a container a blast moved); DESTROY ids: bit 15 = fell (lost support); DOOR: u16 door, u8 open; DAMAGE: u8 attacker, u8 amount, pos x, pos z, u8 kind (KW)
};
export const HIT = { NONE: 0, TERRAIN: 1, BOX: 2, PLAYER: 3, WATER: 4 };
export const POS_Q = 64; // position quantization (1/64 m)

const enc = new TextEncoder();
const dec = new TextDecoder();

export class Writer {
  constructor(size = 256) { this.buf = new ArrayBuffer(size); this.dv = new DataView(this.buf); this.o = 0; }
  ensure(n) {
    if (this.o + n <= this.buf.byteLength) return;
    let s = this.buf.byteLength * 2; while (s < this.o + n) s *= 2;
    const nb = new ArrayBuffer(s); new Uint8Array(nb).set(new Uint8Array(this.buf, 0, this.o));
    this.buf = nb; this.dv = new DataView(nb);
  }
  u8(v) { this.ensure(1); this.dv.setUint8(this.o, v); this.o += 1; return this; }
  i8(v) { this.ensure(1); this.dv.setInt8(this.o, Math.max(-128, Math.min(127, Math.round(v)))); this.o += 1; return this; }
  u16(v) { this.ensure(2); this.dv.setUint16(this.o, Math.max(0, Math.min(65535, v | 0))); this.o += 2; return this; }
  i16(v) { this.ensure(2); this.dv.setInt16(this.o, Math.max(-32768, Math.min(32767, Math.round(v)))); this.o += 2; return this; }
  u32(v) { this.ensure(4); this.dv.setUint32(this.o, v >>> 0); this.o += 4; return this; }
  f32(v) { this.ensure(4); this.dv.setFloat32(this.o, v); this.o += 4; return this; }
  f64(v) { this.ensure(8); this.dv.setFloat64(this.o, v); this.o += 8; return this; }
  pos(v) { return this.i16(v * POS_Q); }
  str(s) {
    let b = enc.encode(String(s ?? ''));
    if (b.length > 255) b = b.subarray(0, 255);
    this.u8(b.length); this.ensure(b.length); new Uint8Array(this.buf, this.o, b.length).set(b); this.o += b.length; return this;
  }
  bytes() { return new Uint8Array(this.buf, 0, this.o); }
  reset() { this.o = 0; return this; }
}

export class Reader {
  constructor(data) {
    const u8 = data instanceof Uint8Array ? data : new Uint8Array(data);
    this.dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength); this.u = u8; this.o = 0;
  }
  need(n) { if (this.o + n > this.dv.byteLength) throw new RangeError('truncated message'); }
  get left() { return this.dv.byteLength - this.o; }
  u8() { this.need(1); return this.dv.getUint8(this.o++); }
  i8() { this.need(1); return this.dv.getInt8(this.o++); }
  u16() { this.need(2); const v = this.dv.getUint16(this.o); this.o += 2; return v; }
  i16() { this.need(2); const v = this.dv.getInt16(this.o); this.o += 2; return v; }
  u32() { this.need(4); const v = this.dv.getUint32(this.o); this.o += 4; return v; }
  f32() { this.need(4); const v = this.dv.getFloat32(this.o); this.o += 4; return v; }
  f64() { this.need(8); const v = this.dv.getFloat64(this.o); this.o += 8; return v; }
  pos() { return this.i16() / POS_Q; }
  str() { const n = this.u8(); this.need(n); const s = dec.decode(this.u.subarray(this.o, this.o + n)); this.o += n; return s; }
}

// ---- Input packing (shared so both ends agree) ----
export function writeInput(w, inp) {
  w.u32(inp.seq).u16(inp.buttons).f32(inp.yaw).f32(inp.pitch)
    .i8(inp.mx * 127).i8(inp.mz * 127).u8(inp.weapon).f64(inp.renderTick);
}
export function readInput(r) {
  return {
    seq: r.u32(), buttons: r.u16(), yaw: r.f32(), pitch: r.f32(),
    mx: r.i8() / 127, mz: r.i8() / 127, weapon: r.u8(), renderTick: r.f64(),
  };
}
// Client must quantize its own inputs identically before predicting, so prediction == server sim.
export function quantizeInput(inp) {
  inp.yaw = Math.fround(inp.yaw);
  inp.pitch = Math.fround(inp.pitch);
  inp.mx = Math.max(-128, Math.min(127, Math.round(inp.mx * 127))) / 127;
  inp.mz = Math.max(-128, Math.min(127, Math.round(inp.mz * 127))) / 127;
  return inp;
}

// ---- Authoritative self-state (for reconciliation) ----
export function writeSelf(w, s, health, respawn) {
  w.u8(s.alive ? 1 : 0);
  w.f32(s.x).f32(s.y).f32(s.z).f32(s.vx).f32(s.vy).f32(s.vz);
  w.u8(s.onGround | (s.crouch << 1) | (s.ads << 2) | (s.sprint << 3) | (s.trigHeld << 4) | (s.gHeld << 5) | (s.prone << 6));
  w.u8(s.weapon).u8(s.mag[0]).u8(s.mag[1]).u16(s.reserve[0]).u16(s.reserve[1]);
  w.f32(s.cooldown).f32(s.reload).f32(s.raise).f32(s.switchT).f32(s.bloom).u8(s.grenades).f32(s.nadeCd);
  w.u8(Math.max(0, Math.ceil(health))).u8(Math.ceil(Math.max(0, respawn) * 10));
  w.u8(s.veh < 0 ? 255 : s.veh).u8(s.seat);
}
export function readSelf(r, s) {
  s.alive = r.u8();
  s.x = r.f32(); s.y = r.f32(); s.z = r.f32(); s.vx = r.f32(); s.vy = r.f32(); s.vz = r.f32();
  const f = r.u8();
  s.onGround = f & 1; s.crouch = (f >> 1) & 1; s.ads = (f >> 2) & 1; s.sprint = (f >> 3) & 1; s.trigHeld = (f >> 4) & 1; s.gHeld = (f >> 5) & 1; s.prone = (f >> 6) & 1;
  s.weapon = r.u8(); s.mag[0] = r.u8(); s.mag[1] = r.u8(); s.reserve[0] = r.u16(); s.reserve[1] = r.u16();
  s.cooldown = r.f32(); s.reload = r.f32(); s.raise = r.f32(); s.switchT = r.f32(); s.bloom = r.f32(); s.grenades = r.u8(); s.nadeCd = r.f32();
  const health = r.u8(), respawn = r.u8() / 10;
  const veh = r.u8(); s.veh = veh === 255 ? -1 : veh; s.seat = r.u8();
  return { health, respawn };
}

// Environment (time of day, wind, weather) — quantized identically on both ends
export function writeEnv(w, env) {
  w.u16(Math.round(env.time * 100)).u8(Math.round((env.windDir / (Math.PI * 2)) * 255) & 255).u8(Math.round(env.windSpeed * 10))
    .u8(Math.round(env.rain * 255)).u8(Math.round(env.cloud * 255)).u8(Math.round(env.wet * 255));
}
export function readEnv(r, env) {
  env.time = r.u16() / 100; env.windDir = (r.u8() / 255) * Math.PI * 2; env.windSpeed = r.u8() / 10;
  env.rain = r.u8() / 255; env.cloud = r.u8() / 255; env.wet = r.u8() / 255;
  return env;
}
export const quantWet = (w) => Math.round(w * 255) / 255;

export function readWelcome(r) {
  const id = r.u8(), token = r.str(), seed = r.u32(), level = r.str() || seed;
  const round = r.u32(), tick = r.u32(), team = r.u8();
  r.u8(); // tick rate
  const lastSeq = r.u32(), env = readEnv(r, {});
  const craters = Array.from({ length: r.u16() }, () => [r.pos(), r.pos(), r.u8() / 20, r.u8() / 100]);
  const destroyed = Array.from({ length: r.u16() }, () => r.u16());
  const towers = Array.from({ length: r.u8() }, () => ({ dir: r.i8(), landed: r.u8() === 1 }));
  const botSkill = r.u8() / 100, botSkillLocked = r.u8() === 1;
  const openDoors = Array.from({ length: r.u16() }, () => r.u16());
  const shoved = Array.from({ length: r.u16() }, () => [r.u16(), r.pos(), r.pos(), r.pos()]);   // boxes blasts have moved: id, new corner
  return { id, token, seed, level, round, tick, team, lastSeq, env, craters, destroyed, towers, botSkill, botSkillLocked, openDoors, shoved };
}

export function readRosterEntry(r) {
  return { id: r.u8(), team: r.u8(), name: r.str(), kills: r.u16(), deaths: r.u16(), score: r.i16(),
    ping: r.u16(), bot: r.u8(), cls: r.u8(), squad: r.u8() };
}

// ---------------- delta snapshots ----------------
// A snapshot's body is everything after its type byte and tick. Most of it repeats from one snapshot to the next
// (parked vehicles, flags, weather, players standing still), so once a client confirms a snapshot (C.ACK tick), the
// server sends later ones as S.DELTA: u32 tick, u32 baseTick, then the body XORed against that confirmed body, with
// the unchanged runs packed: u16 body length, then repeated [u8 zero-run][u8 n][n changed bytes]. The client rebuilds
// the exact S.SNAPSHOT message, so everything that reads snapshots stays as it is. A client that never confirms keeps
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
// Client side: turn S.SNAPSHOT / S.DELTA bytes into the full S.SNAPSHOT message, remembering recent bodies as
// baselines. Returns { tick, full } or null when a delta's baseline is gone (confirm tick 0 to get a full one).
export class SnapshotBaselines {
  constructor(keep = 64) { this.keep = keep; this.bodies = new Map(); }
  clear() { this.bodies.clear(); }
  expand(data) {
    const u8 = data instanceof Uint8Array ? data : new Uint8Array(data), dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    const tick = dv.getUint32(1);   // (Writer is big-endian)
    let body;
    if (u8[0] === S.DELTA) {
      const base = this.bodies.get(dv.getUint32(5));
      if (!base) return null;
      body = deltaDecode(u8.subarray(9), base);
    } else body = u8.slice(5);
    this.bodies.set(tick, body);
    if (this.bodies.size > this.keep) this.bodies.delete(this.bodies.keys().next().value);
    const full = new Uint8Array(5 + body.length);
    full[0] = S.SNAPSHOT; full.set(u8.subarray(1, 5), 1); full.set(body, 5);
    return { tick, full };
  }
}
export const ackMessage = (tick) => new Writer(5).u8(C.ACK).u32(tick).bytes();
