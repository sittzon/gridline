// Compact binary protocol. Every message starts with a u8 type.
export const C = { HELLO: 1, INPUT: 2, PING: 3, SPAWN: 4, CHAT: 6, TEAM: 7, BOTSKILL: 8, SQUAD: 9, CALLOUT: 10, ACK: 11, MAP: 12, CMD: 13, OFFER: 14, VOTE: 15, PROVE: 16, PROFILE: 17, FRIEND: 18 };   // VOTE: u8 the map voted for (the snapshot's vote, in order)
// The match commander (server/commands.js): C.CMD long str (writeLongStr) JSON command ({ cmd, ... }, as the admin route takes them; the
// answer comes back as a chat line to them alone). S.OFFER u8 seconds to answer (0: the offer is gone), str why;
// C.OFFER u8 1 accept / 0 decline. The roster's flags byte: bit 0 a bot, bit 1 the match commander. C.HELLO's flags:
// bit 0 a viewer; bit 1 (with it) a passive one - a tool looking on (tools/commander.js), which doesn't count as anyone
// connected, so a match paused for want of anyone (server/lobby.js idleMs) stays paused.
export const HELLO_FLAG = { VIEWER: 1, PASSIVE: 2 };
export const S = { WELCOME: 1, SNAPSHOT: 2, EVENTS: 3, PONG: 4, ROSTER: 5, KICK: 6, CALLOUT: 7, DELTA: 8, MAP: 9, MATCH: 10, OFFER: 11, CHALLENGE: 12, PROFILE: 13, FRIENDS: 14 };
// A player's profile (docs/profile-plan.md, server/profiles.js): C.HELLO may end with str its public key (Ed25519,
// base64url). The server then answers S.CHALLENGE (str this server's id, str a fresh nonce) before anything else, and
// the client C.PROVE: 64 bytes, its signature of proofMessage(server id, nonce). A hello without a key joins as
// before, as no one in particular (viewers, the commander, tests). After the key: u8 moves, each str an earlier key of
// the same player (a code replaced by New code, or made before codes) and 64 bytes, that key's signature of
// moveMessage(the new key): the server moves that key's record to the new one and stops taking the old (protocol 125).
// The profile document - name, class, loadouts, attachments, kept per field with when it was changed: S.PROFILE (long
// str JSON) the newest this server has, after the proof; C.PROFILE (long str JSON) the client's, whenever it changes.
// Friends (server/friends.js): C.FRIEND (long str JSON { op, ... }) from a player or a title-screen viewer with a profile;
// S.FRIENDS (long str JSON) their friends, requests and who's where, whenever it changes. After the moves C.HELLO may
// name a friend to join (str their key): a new player goes to that friend's side and squad (protocol 126).
// Which match (server/lobby.js, docs/multi-match-plan.md). C.HELLO is u16 version, str token, str name, u8 flags
// (bit 0: a viewer), then what to join (and after it, the device: readHello): u8 JOIN kind and its argument (none for HOUSE; u16 id; str code; str rules
// as JSON for CREATE). A hello without it joins the house match, and a resume token finds its own match whatever
// it says. The server answers S.MATCH before the map handshake: u16 id, u8 flags (MATCH_FLAG), str code (only to
// those in a private match), str name.
export const JOIN = { HOUSE: 0, ID: 1, CODE: 2, CREATE: 3 };
// A player-made match's S.MATCH goes on (MATCH_FLAG.RULES) with its rules (server/rules.js), which its commander can
// change in the match lobby (C.CMD rules): u8 rounds to win, u8 bots (0 fill, 1 none, 2 a number), u8 that number,
// u8 bot difficulty 0-100, u8 players, u8 maps (0 random, 1 a list), u8 how many listed, str each level key.
export const MATCH_FLAG = { PUBLIC: 1, HOUSE: 2, CREATOR: 4, RULES: 8 };
export function writeMatchRules(w, r) {
  const bots = r.bots === 'fill' ? 0 : r.bots === 'none' ? 1 : 2, list = Array.isArray(r.maps) ? r.maps : [];
  w.u8(r.roundsToWin).u8(bots).u8(bots === 2 ? r.bots : 0).u8(r.botDifficulty).u8(r.maxPlayers).u8(Array.isArray(r.maps) ? 1 : 0).u8(list.length);
  for (const k of list) w.str(String(k));
  w.u8(r.mode === 'strike' ? 1 : 0);   // the mode (docs/strike-plan.md)
  return w;
}
function readMatchRules(r) {
  const roundsToWin = r.u8(), b = r.u8(), n = r.u8(), botDifficulty = r.u8(), maxPlayers = r.u8(), listed = r.u8() === 1, count = r.u8();
  const keys = []; for (let i = 0; i < count; i++) { const k = r.str(); keys.push(/^\d+$/.test(k) ? Number(k) : k); }
  const mode = r.u8() === 1 ? 'strike' : 'conquest';
  return { roundsToWin, bots: b === 0 ? 'fill' : b === 1 ? 'none' : n, botDifficulty, maxPlayers, maps: listed ? keys : 'random', mode };
}
// a string longer than str's 255 bytes (C.CMD: a match's rules can list a dozen maps): u16 length, then UTF-8
const enc = new TextEncoder(), dec = new TextDecoder();
export function writeLongStr(w, s) { const b = enc.encode(String(s ?? '')).subarray(0, 65535); w.u16(b.length); w.raw(b); return w; }
export function readLongStr(r) { const n = r.u16(); r.need(n); const s = dec.decode(r.u.subarray(r.o, r.o + n)); r.o += n; return s; }
export function writeJoin(w, join = null) {
  const kind = join?.kind ?? JOIN.HOUSE;
  w.u8(kind);
  if (kind === JOIN.ID) w.u16(join.id);
  else if (kind === JOIN.CODE) w.str(String(join.code));
  else if (kind === JOIN.CREATE) w.str(typeof join.rules === 'string' ? join.rules : JSON.stringify(join.rules ?? {}));   // (an object, or its JSON)
  return w;
}
export function readJoin(r) {
  if (!r.left) return { kind: JOIN.HOUSE };
  const kind = r.u8();
  if (kind === JOIN.ID) return { kind, id: r.u16() };
  if (kind === JOIN.CODE) return { kind, code: r.str() };
  if (kind === JOIN.CREATE) return { kind, rules: r.str() };
  if (kind === JOIN.HOUSE) return { kind };
  throw new Error('unknown join');
}
// C.HELLO after its type byte (the server: server/lobby.js, server/game.js)
// (then the device it's sent from: a long str of JSON, shared/device.js - empty from a viewer or an old client)
// (and after the device, the profile's public key: str, empty or absent for none)
export function readHello(r) {
  const version = r.u16(), token = r.str(), name = r.str(), flags = r.left ? r.u8() : 0, join = readJoin(r);
  const device = r.left >= 2 ? readLongStr(r) : '';
  const pid = r.left ? r.str() : '', moves = [];
  for (let n = r.left ? Math.min(r.u8(), 4) : 0; n > 0; n--) { const from = r.str(); r.need(64); moves.push({ from, sig: r.u.slice(r.o, r.o + 64) }); r.o += 64; }
  return { version, token, name, flags, join, device, pid, moves, with: r.left ? r.str() : '' };
}
// what a profile signs to prove itself to a server: bound to that server's id, so a signature given to one server
// can't be passed on to log in somewhere else, and to its nonce, so it can't be used twice
export const proofMessage = (serverId, nonce) => enc.encode(`gridline-hello\n${serverId}\n${nonce}`);
// what an earlier key signs to hand its player's record on to their new one
export const moveMessage = (newPid) => enc.encode(`gridline-move\n${newPid}`);
export const readMatch = (r) => {
  const id = r.u16(), flags = r.u8(), m = { id, public: !!(flags & MATCH_FLAG.PUBLIC), house: !!(flags & MATCH_FLAG.HOUSE), creator: !!(flags & MATCH_FLAG.CREATOR), code: r.str(), name: r.str(), rules: null };
  if (flags & MATCH_FLAG.RULES) m.rules = readMatchRules(r);
  return m;
};
// The map handshake. After HELLO, and at every new round, the server names the map it built (S.MAP: str hash, u32
// bytes; the file is GET /maps/<hash>.glmap) and sends no world until the client confirms that it has it (C.MAP: str
// hash). Then WELCOME, with the world as it is by then, and the stream.
export const mapPath = (hash) => `/maps/${hash}.glmap`;
export const sceneryPath = (hash) => `/maps/${hash}.scenery`;   // (where its scenery stands: shared/placement.js, in the map file's format)
export const E = {
  SHOT: 1, KILL: 2, HIT: 3, DAMAGE: 4, EXPLODE: 5, DESTROY: 6, FLAG: 7, ROUND: 8, CHAT: 10, THROW: 12, RESET: 13,
  VFIRE: 14, VDESTROY: 15, LIGHTNING: 16, VHIT: 17, BOTSKILL: 18, REVIVE: 19, TOPPLE: 20, DOOR: 21, SHOVE: 22, LAMP: 23, BURN: 24, BOUNDS: 25, AID: 26, KIT: 27, SMOKE: 28, SPOT: 29, MEDAL: 30, SUMMARY: 31, PASS: 32, HOLD: 33, RESTORE: 34, MEND: 35, SLING: 36, IGNITE: 37, CARGO: 38,// CARGO: u8 kind (0 lifted off the ground, 1 set down or landed, 2 shoved by a blast), u8 its id as a load (CARGO_ID up; 255 none), u16 box, then for 1 and 2 where it stands (placement below) and u8 the speed it landed at (m/s x 8); SLING: u8 helicopter, u8 load, u8 kind (1 hooked, 0 let go, 2 lost: its helicopter wrecked or left by its pilot, the load wrecked; shared/sling.js); RESTORE: u16 box (a cut piece of the railway's track mended whole again: alive once more, out of the destroyed list); MEND (to the engineer): u8 % of the cut mended so far; HOLD: u8 line, i8 owner (the armoured train on that railway taken, -1 neutralized: shared/train.js); PASS: u8 team, u32 tick (a side's transport plane set out on its pass then: shared/flyover.js); MEDAL (to the soldier): u8 medal (MEDALS); SUMMARY (to each soldier as the round ends): u16 score, u16 kills, u16 deaths, u8 headshot kills, u8 best life, u16 longest kill (m), u8 revives, u16 health given, u16 repaired (% of a vehicle), u8 captures, u8 vehicles destroyed, u8 resupplies, u8 place on the team (1 the top), u16 medals;  SPOT (to a team): u8 kind (0 a soldier, 1 a vehicle), u8 its id, u8 tenths of a second marked (SPOT); SMOKE: pos x, pos y, pos z (a smoke grenade popped: its cloud's foot, SMOKE); KIT (to the soldier, any class's gadget, GADGETS): KIT (to the medic): u8 tenths of a second until the next kit, u8 kits out; AID (to the one helped): u8 kind (AID), u8 by whom, u8 amount (hp, rounds, or the vehicle's % repaired); BOUNDS (to the soldier): u8 tenths of a second left to get back inside the combat area, 255 back in (or it's over); BURN: u8 what (bit 0: 0 a tree, 1 a bush; bits 1-2: 1 caught fire, 2 burnt out), u16 its index in map.trees / map.bushes, u8 burn time (s); LAMP: u16 lamp (its index in map.lamps: a shot or blast broke its glass); SHOVE: u16 box, pos x0, pos y0, pos z0 (its new corner: a container a blast moved); DESTROY ids: bit 15 = fell (lost support); DOOR: u16 door, u8 open; DAMAGE: u8 attacker, u8 amount, pos x, pos z, u8 kind (KW); HIT (to the attacker): u8 victim, u8 amount, u8 flags (bit 0 head, bit 1 killed, bits 2-6 the weapon, KW)
};
// where a container set down off a sling stands (map.placeBox): its foot's middle and its turn as cos / -sin, the server's
// own numbers to the bit (nobody works a frame's trig out again: shared/frames.js)
export const writePlacement = (w, a) => w.pos(a[0]).pos(a[1]).pos(a[2]).f32(a[3]).f32(a[4]);
export const readPlacement = (r) => [r.pos(), r.pos(), r.pos(), r.f32(), r.f32()];
export const HIT = { NONE: 0, TERRAIN: 1, BOX: 2, PLAYER: 3, WATER: 4 };
// The byte codec and the delta packing are the engine's (fieldkit/wire); this file is Gridline's protocol on top.
export { POS_Q, Writer, Reader } from '../fieldkit/wire/codec.js';
export { deltaEncode, deltaDecode } from '../fieldkit/wire/delta.js';
import { Writer } from '../fieldkit/wire/codec.js';
import { SnapshotBaselines as Baselines } from '../fieldkit/wire/delta.js';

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
  w.u8(s.weapon).u8(s.prim).u8(s.att).u8(s.mag[0]).u8(s.mag[1]).u16(s.reserve[0]).u16(s.reserve[1]).u8(s.mag[3]).u16(s.reserve[3]);
  w.f32(s.cooldown).f32(s.reload).f32(s.raise).f32(s.switchT).f32(s.bloom).u8(s.grenades).f32(s.nadeCd);
  w.u8(Math.max(0, Math.ceil(health))).u8(Math.ceil(Math.max(0, respawn) * 10));
  w.u8(s.veh < 0 ? 255 : s.veh).u8(s.seat);
  w.f32(s.lean);
  w.u8(s.chute);
  w.u8(s.mv);   // a move under way (MOVE): its clock, and a vault's or mantle's path / a slide's direction
  if (s.mv) w.f32(s.mvT).f32(s.mvDur).f32(s.mvX1).f32(s.mvZ1);
  if (s.mv === 1 || s.mv === 2) w.f32(s.mvX0).f32(s.mvY0).f32(s.mvZ0).f32(s.mvY1).f32(s.mvTop);
}
export function readSelf(r, s) {
  s.alive = r.u8();
  s.x = r.f32(); s.y = r.f32(); s.z = r.f32(); s.vx = r.f32(); s.vy = r.f32(); s.vz = r.f32();
  const f = r.u8();
  s.onGround = f & 1; s.crouch = (f >> 1) & 1; s.ads = (f >> 2) & 1; s.sprint = (f >> 3) & 1; s.trigHeld = (f >> 4) & 1; s.gHeld = (f >> 5) & 1; s.prone = (f >> 6) & 1;
  s.weapon = r.u8(); s.prim = r.u8(); s.att = r.u8(); s.mag[0] = r.u8(); s.mag[1] = r.u8(); s.reserve[0] = r.u16(); s.reserve[1] = r.u16(); s.mag[3] = r.u8(); s.reserve[3] = r.u16();
  s.cooldown = r.f32(); s.reload = r.f32(); s.raise = r.f32(); s.switchT = r.f32(); s.bloom = r.f32(); s.grenades = r.u8(); s.nadeCd = r.f32();
  const health = r.u8(), respawn = r.u8() / 10;
  const veh = r.u8(); s.veh = veh === 255 ? -1 : veh; s.seat = r.u8();
  s.lean = r.f32();
  s.chute = r.u8();
  s.mv = r.u8();
  if (s.mv) { s.mvT = r.f32(); s.mvDur = r.f32(); s.mvX1 = r.f32(); s.mvZ1 = r.f32(); }
  if (s.mv === 1 || s.mv === 2) { s.mvX0 = r.f32(); s.mvY0 = r.f32(); s.mvZ0 = r.f32(); s.mvY1 = r.f32(); s.mvTop = r.f32(); }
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
  const cargo = Array.from({ length: r.u16() }, () => { const box = r.u16(), id = r.u8(); return { box, id, at: id === 255 ? readPlacement(r) : null }; });   // containers an HC-40 has moved: aloft now (id: as a load), else where they stand
  const brokenLamps = Array.from({ length: r.u16() }, () => r.u16());   // lamps already shot out (indices into map.lamps)
  // trees and bushes alight (what, index, burn time, seconds burnt so far) and burnt out (what, index); what: 0 tree, 1 bush
  const burning = Array.from({ length: r.u16() }, () => ({ kind: r.u8(), i: r.u16(), dur: r.u8(), age: r.u8() }));
  const burnt = Array.from({ length: r.u16() }, () => ({ kind: r.u8(), i: r.u16() }));
  const passes = Array.from({ length: r.u8() }, () => ({ team: r.u8(), tick0: r.u32() }));   // the transport planes still on their way (shared/flyover.js)
  const drums = Array.from({ length: r.u8() }, () => ({ id: r.u16(), left: r.u8() / 10 }));   // red barrels alight (shared/barrels.js)
  return { id, token, seed, level, round, tick, team, lastSeq, env, craters, destroyed, towers, botSkill, botSkillLocked, openDoors, shoved, cargo, brokenLamps, burning, burnt, passes, drums };
}

// (name: as shown, with the match commander's " [CMD]"; base: as the player chose it)
export function readRosterEntry(r) {
  const id = r.u8(), team = r.u8(), base = r.str(), kills = r.u16(), deaths = r.u16(), score = r.i16(), ping = r.u16(), f = r.u8();
  const cmd = (f >> 1) & 1;
  return { id, team, name: cmd ? `${base} [CMD]` : base, base, kills, deaths, score, ping, bot: f & 1, cmd, leader: (f >> 2) & 1, cls: r.u8(), squad: r.u8(), medals: r.u16(), level: r.u8() };   // (medals: a bit per MEDALS entry earned this round; level: shared/ranks.js, 0 for none)
}

export const readMapOffer = (r) => ({ hash: r.str(), size: r.u32() });
export const mapReady = (hash) => new Writer(32).u8(C.MAP).str(hash).bytes();

// Client side: S.SNAPSHOT / S.DELTA bytes in, the full S.SNAPSHOT message out (fieldkit/wire/delta.js).
export class SnapshotBaselines extends Baselines {
  constructor(keep = 64) { super({ keep, snapshot: S.SNAPSHOT, delta: S.DELTA }); }
}
export const ackMessage = (tick) => new Writer(5).u8(C.ACK).u32(tick).bytes();
