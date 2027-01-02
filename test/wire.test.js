// The server's wire stream, byte for byte: a seeded battle with bots, one player and one title-screen viewer,
// both confirming snapshots with a lag (so most go as deltas) and one stalling for a while (backpressure: events
// still go, snapshots are skipped). Everything sent to them is hashed. Refactoring the server's networking
// (fieldkit/server) must keep the hash; refresh GOLDEN only for an intended change to what is sent.
// (S.MAP, the map handshake, is left out of the hash: test/maps.test.js has that.)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createHash } from 'node:crypto';
import { Game } from '../server/game.js';
import { C, S, Writer, writeInput, quantizeInput, SnapshotBaselines, ackMessage, mapReady } from '../shared/protocol.js';
import { PROTOCOL_VERSION, BTN } from '../shared/constants.js';
import { mulberry32 } from '../fieldkit/core/math.js';

const GOLDEN = '47f585781e48617eb46f87628991effba9e28b9d';   // (last for the map alone: seed 7 has garden walls, shared/gen/yards.js - without them it was still the one before; before that for the map alone: seed 7 has a row of houses, an inn and a workshop, shared/gen/kinds.js - with { kinds: false } it was still the one before; before that so too: trenches, shell holes and rock, shared/gen/digin.js - without them, { dug: false }, it was still the one before; before that for the bots alone: they spread over the flags and use some tactics, server/tactics.js, and no grass hides anyone indoors; before that a round's first minutes without going for a mast, BOT_MAST; before that for the squads the soldiers are in: a player's filled up with bots, test/squads.test.js; then for the map alone: its fences, foxholes, tank traps and wire kept out of the woods, test/placing.test.js; protocol 147: WELCOME lists the containers transports have moved - none here, a u16; then 145: WELCOME ends with the red barrels alight - none here - and red barrels burn instead of breaking; then 142: a byte per vehicle for the transport carrying it on its sling - 255, none here - and the protocol version; then 141: the HC-40 transport - its pad wider, so where it and the vehicles placed after it stand, its seats, hull and hitboxes; then 140: soldiers slow walking up steep ground - the bots' ways and the protocol version; then 136: main merged into strike - vaults over thicker walls; then protocol 131: a byte after the series in every snapshot, 0 - no strike round; then 130: a jeep at every flag - seed 7's map and the vehicles in it; then 129: the bonus points told, AID 7-12 - assists, the driver's, heals, revives, repairs; before that seed 7 given a seeded shape; then 90: the land beyond the combat area - the map file's skirt, the protocol version; no soldier in the battle leaves the line, so no E.BOUNDS; then 93: class gadgets - bots revive, throw kits and repair, E.AID / E.KIT, the stance byte's repair bit; then 95: vault, mantle and slide - the move in the self state and the stance byte, and bots stuck at a low wall vault it; then 96: lean - f32 in the self state, a byte per soldier; then 97: loadouts - the bots spread over their class's primaries, the primary in the self state and the weapon byte; then 98: the shotgun - engineers' bots spread over four primaries, a shot's pellets as E.SHOTs, bots pulse a semi-automatic's trigger; then 99: the pistol - its magazine and reserve in the self state, the rifleman's ammo to it, bots draw it with the primary dry; then 100: class gadgets - riflemen's smoke and engineers' mines from bots, E.SMOKE, the projectile type byte's team bit; then 101: attachments - a byte per soldier and in the self state, bots spread over them, suppressed shots heard close by only; then 102: squad play - bots spot (E.SPOT), bot leaders give orders and set beacons, bots ask for medics and ammo, the roster's leader bit; then 103: the newer vehicles the server places - APC, AA, transport, TOW, HMG nests - their type and seat bits, six seats of weapon state, bots riding and manning them; then power lines joined to the nearest pole and ended with guy wires: more poles, so the map file and what spawns round them move; then 104: the transport flies heavier, so the bots flying it go other ways; then 105: an HMG or TOW gunner stands behind the gun as it turns; then 108: medals - a u16 per roster entry, set as the bots earn them; then the sides named for their nations: "joined VAEL" in the chat; then 110: WELCOME ends with the transport planes under way - none here, airdrop is off in tests; then 121: a byte for the armoured train's holds after the flags - none here, seed 7 has no railway; then a squadmate riding a vehicle with a free seat is somewhere to deploy: the spawn-safe bit, and bots deploying into it; then 127: a level byte after each roster entry - 0 here, no one has a profile)

class FakeWS extends EventEmitter {
  constructor(hash) { super(); this.open = true; this.bufferedAmount = 0; this.hash = hash; this.baselines = new SnapshotBaselines(); this.acks = []; this.n = 0; }
  send(b) {
    const u = new Uint8Array(b);
    this.n++;
    if (u[0] === S.MAP) return;
    if (u[0] === S.WELCOME) { const t = u.slice(); t.fill(0, 3, 3 + t[2]); this.hash.update(t); }   // (the session token is random)
    else this.hash.update(u);
    if (u[0] === S.SNAPSHOT || u[0] === S.DELTA) { const x = this.baselines.expand(u); if (x) this.acks.push(x.tick); }
  }
  close() { this.open = false; }
  terminate() { this.open = false; }
  recv(bytes) { this.emit('message', Buffer.from(bytes), true); }
}

test('the server sends the same bytes (wire stream fingerprint)', () => {
  const random = Math.random;
  Math.random = mulberry32(99);   // bots, spawn spots, weather: all seeded
  try {
    const hash = createHash('sha1');
    const game = new Game({ seed: 7, bots: 12, log: () => {}, weather: 'dynamic' });
    const player = new FakeWS(hash), viewer = new FakeWS(hash);
    game.handleConnection(player, 'a'); game.handleConnection(viewer, 'b');
    player.recv(new Writer().u8(C.HELLO).u16(PROTOCOL_VERSION).str('').str('tester').u8(0).bytes());
    viewer.recv(new Writer().u8(C.HELLO).u16(PROTOCOL_VERSION).str('').str('').u8(1).bytes());
    player.recv(mapReady(game.mapFile.hash)); viewer.recv(mapReady(game.mapFile.hash));
    player.recv(new Writer().u8(C.SPAWN).u8(255).u8(0).bytes());
    let seq = 0;
    for (let t = 0; t < 60 * 40; t++) {
      if (t % 2 === 0) {
        const inp = quantizeInput({ seq: ++seq, buttons: (t % 300 > 240 ? BTN.FIRE : 0) | (t > 900 ? BTN.SPRINT : 0), yaw: Math.sin(t * 0.004) * 2, pitch: 0.05,
          mx: Math.sin(t * 0.011), mz: 1, weapon: 0, renderTick: game.tick - 6 });
        const w = new Writer().u8(C.INPUT).u8(1); writeInput(w, inp); player.recv(w.bytes());
      }
      if (t % 600 === 300) player.recv(new Writer(130).u8(C.CHAT).str(`hello ${t}`).bytes());
      viewer.bufferedAmount = t > 1200 && t < 1500 ? 300 * 1024 : 0;   // the viewer stalls: no snapshots for it meanwhile
      for (const c of [player, viewer]) while (c.acks.length > 3) c.recv(ackMessage(c.acks.shift()));   // confirm ~150 ms late
      game.update();
    }
    assert.ok(player.n > 600 && viewer.n > 400, `both clients were sent the battle (${player.n}, ${viewer.n} messages)`);
    assert.ok(game.stats.deltas > 1000, `most snapshots went as deltas (${game.stats.deltas})`);
    assert.equal(hash.digest('hex'), GOLDEN);
  } finally { Math.random = random; }
});
