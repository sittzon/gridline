// Arena: a small top-down shooter on fieldkit, and the shared half of it - what both the server and the client
// run. Movement is deterministic (the same inputs give the same positions on both), so the client predicts its own
// player and the server's snapshots only correct it; shooting is decided by the server alone.
import { clamp } from '../../../core/math.js';
import { Writer } from '../../../wire/codec.js';

export const VERSION = 2;          // bump on any change to the messages or to step(): an old client is told to reload
export const TICK_RATE = 60, TICK_MS = 1000 / TICK_RATE, DT = 1 / TICK_RATE;
export const SNAPSHOT_EVERY = 3;   // 20 snapshots a second

// message types: client -> server
export const C = { HELLO: 1, INPUT: 2, ACK: 3, PING: 4 };
// server -> client (snapshot and delta are framed by the engine's SnapshotSession)
export const S = { WELCOME: 10, SNAPSHOT: 11, DELTA: 12, EVENTS: 13, PONG: 14, KICK: 15 };
export const E = { SHOT: 1, KILL: 2 };   // events
export const BTN = { FIRE: 1 };

export const ARENA = { half: 20, radius: 0.45, speed: 6, hp: 100, damage: 25, fireTicks: 9, range: 30, respawnTicks: 120 };
// pillars and walls: [x, z, half-width, half-depth]
export const BLOCKS = [[-8, -8, 2, 2], [8, 8, 2, 2], [8, -8, 1, 3], [-8, 8, 3, 1], [0, 0, 1.2, 1.2], [0, -14, 5, 0.6], [0, 14, 5, 0.6]];
export const SPAWNS = [[-16, -16], [16, 16], [16, -16], [-16, 16], [0, -17], [0, 17], [-17, 0], [17, 0]];

// Inputs go on the wire quantised; predict with the quantised value, so client and server step the same numbers.
export function quantizeInput(i) {
  return { seq: i.seq >>> 0, mx: Math.round(clamp(i.mx, -1, 1) * 127) / 127, mz: Math.round(clamp(i.mz, -1, 1) * 127) / 127, aim: Math.round(((i.aim % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI)) / (2 * Math.PI) * 65535) / 65535 * 2 * Math.PI, buttons: i.buttons & 255 };
}
export function writeInput(w, i) { w.u32(i.seq).i8(Math.round(i.mx * 127)).i8(Math.round(i.mz * 127)).u16(Math.round(i.aim / (2 * Math.PI) * 65535)).u8(i.buttons); }
export function readInput(r) { return { seq: r.u32(), mx: r.i8() / 127, mz: r.i8() / 127, aim: r.u16() / 65535 * 2 * Math.PI, buttons: r.u8() }; }

// One input's worth of movement: { x, z } moves by the input at ARENA.speed, slides along blocks and stays in the arena.
// Positions are kept as float32 so the snapshot carries them exactly (the client restarts prediction from them).
export function step(p, input, dt = DT) {
  let mx = input.mx, mz = input.mz;
  const l = Math.hypot(mx, mz); if (l > 1) { mx /= l; mz /= l; }
  let x = p.x + mx * ARENA.speed * dt, z = p.z + mz * ARENA.speed * dt;
  const r = ARENA.radius, H = ARENA.half - r;
  for (const [bx, bz, hw, hd] of BLOCKS) {
    // push out of a block along the shallower side (a circle against a box, near enough for a demo)
    const dx = x - bx, dz = z - bz, ox = hw + r - Math.abs(dx), oz = hd + r - Math.abs(dz);
    if (ox > 0 && oz > 0) { if (ox < oz) x += Math.sign(dx || 1) * ox; else z += Math.sign(dz || 1) * oz; }
  }
  p.x = Math.fround(clamp(x, -H, H)); p.z = Math.fround(clamp(z, -H, H));
  p.aim = input.aim;
  return p;
}

// a ray from (x, z) along `aim` against the blocks and the arena wall: distance to the first hit
export function rayBlocks(x, z, aim, max = ARENA.range) {
  const dx = Math.sin(aim), dz = -Math.cos(aim);
  let best = max;
  for (const [bx, bz, hw, hd] of BLOCKS) {
    let t0 = 0, t1 = best;
    for (const [o, d, c, h] of [[x, dx, bx, hw], [z, dz, bz, hd]]) {
      if (Math.abs(d) < 1e-9) { if (Math.abs(o - c) > h) { t0 = 1; t1 = 0; } continue; }
      let a = (c - h - o) / d, b = (c + h - o) / d; if (a > b) [a, b] = [b, a];
      t0 = Math.max(t0, a); t1 = Math.min(t1, b);
    }
    if (t0 <= t1 && t0 > 0) best = t0;
  }
  return best;
}

// Snapshot body: the receiving player's own part (the last input the server applied and its exact position), then
// everyone, quantised. Each record carries a stamp (the low byte of the tick its content last changed): with interest
// management a far player's record is repeated between refreshes (fieldkit/server/interest.js) and the client interpolates each
// player between its own samples (fieldkit/client/tracks.js).
export const INTEREST = [[10, 1], [20, 2], [Infinity, 3]];   // metres -> refreshed every n snapshots
export function writeSelf(w, p) { w.u32(p.lastSeq).u8(p.id).f32(p.x).f32(p.z).u8(p.alive ? 1 : 0); }
export function readSelf(r) { return { lastSeq: r.u32(), id: r.u8(), x: r.f32(), z: r.f32(), alive: !!r.u8() }; }
// (byte 2 is the stamp, the tick the record's content last changed: RecordFrame fills it in)
export function writePlayer(w, p) {
  w.u8(p.id).u8((p.alive ? 1 : 0) | (p.bot ? 2 : 0)).u8(0).pos(p.x).pos(p.z).u16(Math.round(((p.aim % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI) / (2 * Math.PI) * 65535)).u8(Math.max(0, p.hp)).u16(p.score).str(p.name);
}
// -> Map id -> { id, tick (its stamp's), alive, bot, x, z, aim, hp, score, name }
export function readPlayers(r, snapTick) {
  const n = r.u8(), out = new Map();
  for (let i = 0; i < n; i++) {
    const id = r.u8(), f = r.u8(), low = r.u8();
    out.set(id, { id, tick: snapTick - ((snapTick - low) & 255), alive: !!(f & 1), bot: !!(f & 2), x: r.pos(), z: r.pos(), aim: r.u16() / 65535 * 2 * Math.PI, hp: r.u8(), score: r.u16(), name: r.str() });
  }
  return out;
}
