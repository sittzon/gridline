import assert from 'node:assert/strict';
import { readEnv } from '../shared/protocol.js';

// the server's vehicles as a snapshot carries them (r: just past readSelf of a soldier on foot): what a test client
// needs to predict walking round them (parkedPush)
export function snapshotVehicles(r) {
  r.u16(); r.u16();
  const phase = r.u8(); r.i8(); r.u16();
  assert.equal(phase, 0);
  r.u8(); r.u8(); r.u8();   // the series
  if (r.u8()) { r.u8(); r.u8(); r.u8(); r.u8(); r.u16(); r.u8(); r.u8(); r.u8(); r.u16(); r.u16(); r.u8(); for (let n = r.u8(); n > 0; n--) r.u8(); }   // (a strike round's part: ... the next take-off, how many up, the air war, the bunkers' health)
  readEnv(r, {});
  const flags = r.u8();
  for (let i = 0; i < flags * 2; i++) r.u8();
  const holds = r.u8();   // (the armoured train's hold on each railway)
  for (let i = 0; i < holds * 2; i++) r.u8();
  const players = r.u8();
  for (let i = 0; i < players * 19; i++) r.u8();   // (a soldier: 19 bytes, the lean and the attachments last)
  const out = [];
  for (let i = r.u8(); i > 0; i--) {
    const id = r.u8(), b = r.u8(), x = r.pos(), y = r.pos(), z = r.pos(), yaw = (r.u16() / 65535) * Math.PI * 2 - Math.PI;
    r.i8(); r.i8(); r.u16(); r.i16(); r.u8();
    const occ = r.u8(), type = (b & 3) | (((occ >> 4) & 1) << 2) | (((occ >> 7) & 1) << 3);   // (bit 3 in bit 7: HMG 8, TOW 9 read as tank and jeep without it)
    r.i8();
    const vx = r.i16() / 64; r.i16();
    const vz = r.i16() / 64, c = r.u8();
    out.push({ id, type, alive: (b >> 3) & 1, x, y, z, yaw, vx, vz, slung: c === 255 ? -1 : c });
  }
  return out;
}
