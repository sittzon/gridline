// Several matches on one server (server/lobby.js, docs/multi-match-plan.md): one map store for all of them, each
// match on its own in the loop, and every socket in the house match until matches can be picked.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Lobby } from '../server/lobby.js';
import { Game } from '../server/game.js';
import { MapFiles } from '../server/maps.js';
import { C, S, Writer, Reader, mapReady } from '../shared/protocol.js';
import { PROTOCOL_VERSION } from '../shared/constants.js';

const quiet = () => {};

class FakeWS extends EventEmitter {
  constructor() { super(); this.open = true; this.bufferedAmount = 0; this.got = []; this.closed = null; }
  send(b) { this.got.push(new Uint8Array(b).slice()); }
  close(code) { this.open = false; this.closed = code ?? 1000; }
  terminate() { this.open = false; }
  recv(bytes) { this.emit('message', Buffer.from(bytes), true); }
  last(type) { const u = this.got.filter((m) => m[0] === type).at(-1); if (!u) return null; const r = new Reader(u); r.u8(); return r; }
}
const hello = (name) => new Writer().u8(C.HELLO).u16(PROTOCOL_VERSION).str('').str(name).u8(name ? 0 : 1).bytes();

test('lobby: every socket goes to the house match', () => {
  const lobby = new Lobby({ log: quiet });
  const game = new Game({ seed: 7, bots: 0, maps: lobby.maps, log: quiet });
  lobby.add(game, { house: true });
  const ws = new FakeWS();
  lobby.handleConnection(ws, 'a');
  ws.recv(hello('p'));
  assert.equal(game.humans(), 1);
  ws.recv(mapReady(game.mapFile.hash));
  assert.ok(ws.last(S.WELCOME), 'welcomed into it');
});

test('lobby: a match plays from the lobby’s map store only', () => {
  const lobby = new Lobby({ log: quiet });
  assert.throws(() => lobby.add(new Game({ seed: 7, bots: 0, log: quiet })), /map store/);
});

test('lobby: a new match’s map is built off the loop, and two matches on one level build it once', async () => {
  const lobby = new Lobby({ log: quiet });
  let generated = 0;
  const build = lobby.maps.build.bind(lobby.maps);
  lobby.maps.build = (level) => { if (!lobby.maps.built.has(level.key)) generated++; return build(level); };
  const a = await lobby.create({ seed: 9, bots: 0 });
  const b = await lobby.create({ seed: 9, bots: 0 });
  assert.equal(generated, 0, 'the worker built it; the matches only decoded it');
  assert.equal(a.game.mapFile.hash, b.game.mapFile.hash);
  assert.notEqual(a.game.map, b.game.map, 'each its own live map');
  a.game.map.boxes[0].hp = 0;
  assert.notEqual(b.game.map.boxes[0].hp, 0, 'damage stays in its match');
});

test('map store: a file a match holds survives other matches’ round changes', () => {
  const maps = new MapFiles();
  const held = new Game({ seed: 7, bots: 0, maps, log: quiet });
  const busy = new Game({ levels: [11, 12, 13, 14, 15, 16], mapRotation: true, bots: 0, maps, log: quiet });
  const first = busy.mapFile.hash;
  for (let i = 0; i < 5; i++) { busy.endRound(); busy.resetRound(); }
  assert.ok(maps.files.has(held.mapFile.hash), 'the quiet match’s file is still served');
  assert.ok(!maps.files.has(first), 'files nobody holds still go, past the few kept');
  held.close();
  for (let i = 0; i < 5; i++) { busy.endRound(); busy.resetRound(); }
  assert.ok(!maps.files.has(held.mapFile.hash), 'let go once its match is over');
});

test('lobby: a failing match is ended alone; the house match keeps going', () => {
  const lobby = new Lobby({ log: quiet });
  const house = lobby.add(new Game({ seed: 7, bots: 0, maps: lobby.maps, log: quiet }), { house: true });
  const other = lobby.add(new Game({ seed: 7, bots: 0, maps: lobby.maps, log: quiet }));
  const ws = new FakeWS();
  other.game.handleConnection(ws, 'b');
  ws.recv(hello('q'));
  const t0 = house.game.tick;
  other.game.update = () => { throw new Error('boom'); };
  for (let i = 0; i < 10; i++) lobby.update();
  assert.equal(house.game.tick, t0 + 10, 'the house match ticked every time');
  assert.ok(!lobby.matches.has(other.id), 'the failing match was ended');
  assert.ok(ws.last(S.KICK), 'its player was told');
  house.game.update = () => { throw new Error('boom'); };
  for (let i = 0; i < 10; i++) lobby.update();
  assert.ok(lobby.matches.has(house.id), 'the house match is never ended for it');
});
