// Several matches on one server (server/lobby.js, docs/multi-match-plan.md): one map store for all of them, each
// match on its own in the loop, and every socket in the house match until matches can be picked.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Lobby } from '../server/lobby.js';
import { Game } from '../server/game.js';
import { MapFiles } from '../server/maps.js';
import { C, S, JOIN, HELLO_FLAG, Writer, Reader, writeJoin, readMatch, readRosterEntry, mapReady, writeLongStr } from '../shared/protocol.js';
import { sanitizeName } from '../server/game.js';
import { parseRules } from '../server/rules.js';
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
const helloJoin = (name, join, token = '') => writeJoin(new Writer().u8(C.HELLO).u16(PROTOCOL_VERSION).str(token).str(name).u8(name ? 0 : 1), join).bytes();
const until = async (ok, ms = 20000) => { const t = Date.now(); while (!ok()) { if (Date.now() - t > ms) throw new Error('timed out'); await new Promise((r) => setTimeout(r, 10)); } };
function server(caps = {}) {
  const lobby = new Lobby({ log: quiet, caps });
  lobby.add(new Game({ seed: 7, bots: 0, maps: lobby.maps, seedMax: 100, log: quiet }), { house: true });
  return lobby;
}
function connect(lobby, name, join, ip = 'a', token = '') {
  const ws = new FakeWS();
  lobby.handleConnection(ws, ip);
  ws.recv(helloJoin(name, join, token));
  return ws;
}
const settled = (ws) => until(() => ws.last(S.MATCH) || ws.last(S.KICK));
const kickOf = (ws) => ws.last(S.KICK)?.str() ?? null;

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

test('rules: a closed schema, only maps this server plays', () => {
  const lobby = server(), view = lobby.levelView();
  assert.equal(parseRules('{"colour":"red"}', view).ok, false, 'unknown settings refused');
  assert.equal(parseRules('{"maps":[101]}', view).ok, false, 'a seed above SEED_MAX');
  assert.equal(parseRules('{"maps":["map:nowhere"]}', view).ok, false, 'a saved map the server hasn’t loaded');
  assert.equal(parseRules('{"bots":70}', view).ok, false);
  assert.equal(parseRules('x'.repeat(2000), view).ok, false, 'too long');
  const r = parseRules('{"maps":[42,18],"bots":6,"public":false}', view);
  assert.ok(r.ok); assert.deepEqual(r.rules.levels, [42, 18]);
  const plain = parseRules('{}', view).rules;
  assert.equal(plain.maps, 'rotation'); assert.deepEqual(plain.levels, lobby.house.game.levels, 'by default the house match’s rotation');
  const random = parseRules('{"maps":"random"}', view).rules;
  assert.ok(random.levels.length > 1 && random.levels.every((k) => view.allowed(k)), 'a random rotation within what’s allowed');
});

test('lobby: a private match is made over the socket and joined with its code; it isn’t listed', async () => {
  const lobby = server();
  const a = connect(lobby, 'Ann', { kind: JOIN.CREATE, rules: JSON.stringify({ public: false, maps: [9], bots: 2 }) });
  await settled(a);
  const m = readMatch(a.last(S.MATCH));
  assert.ok(m.creator && !m.public && /^[A-Z2-9]{4}$/.test(m.code), 'the creator gets its code');
  assert.equal(m.name, 'Ann’s match');
  const match = lobby.matches.get(m.id);
  assert.equal(match.game.humans(), 1);
  assert.equal(match.game.phase, 2, 'it waits in its match lobby');
  assert.equal([...match.game.players.values()].filter((p) => p.bot).length, 0, 'no bots in the match lobby');
  match.game.beginMatch();
  assert.equal([...match.game.players.values()].filter((p) => p.bot).length, 2, 'the bots asked for, once it starts');
  assert.ok(!lobby.list().some((x) => x.id === m.id), 'private matches are not listed');
  const b = connect(lobby, 'Bo', { kind: JOIN.CODE, code: m.code.toLowerCase() }, 'b');
  await settled(b);
  assert.equal(readMatch(b.last(S.MATCH)).id, m.id, 'in by its code');
  assert.equal(match.game.humans(), 2);
  assert.equal([...match.game.players.values()].filter((p) => p.bot).length, 2, 'a fixed bot count stays as humans join');
  const c = connect(lobby, 'Cy', { kind: JOIN.ID, id: m.id }, 'c');
  await settled(c);
  assert.match(kickOf(c), /over/, 'not by its id');
});

test('lobby: a resume token finds its match; a public match is joined by id', async () => {
  const lobby = server();
  const a = connect(lobby, 'Ann', { kind: JOIN.CREATE, rules: '{"maps":[9],"bots":"none"}' });
  await settled(a);
  const id = readMatch(a.last(S.MATCH)).id, game = lobby.matches.get(id).game;
  assert.ok(lobby.list().some((x) => x.id === id), 'listed');
  const token = [...game.players.values()][0].token;
  a.emit('close');
  const back = connect(lobby, 'Ann', { kind: JOIN.HOUSE }, 'a', token);
  await settled(back);
  assert.equal(readMatch(back.last(S.MATCH)).id, id, 'a reload lands back in the same match');
  assert.equal(game.humans(), 1, 'as the same soldier');
  const b = connect(lobby, 'Bo', { kind: JOIN.ID, id }, 'b');
  await settled(b);
  assert.equal(game.humans(), 2);
});

test('lobby: limits on making matches and guessing codes', async () => {
  const lobby = server({ matches: 3, codeFails: 3 });
  const a = connect(lobby, 'Ann', { kind: JOIN.CREATE, rules: '{"maps":[9],"bots":"none"}' });
  await settled(a);
  const again = connect(lobby, 'Ann', { kind: JOIN.CREATE, rules: '{"maps":[9],"bots":"none"}' });
  await settled(again);
  assert.match(kickOf(again), /already have a match/, 'one open match per address');
  const b = connect(lobby, 'Bo', { kind: JOIN.CREATE, rules: '{"maps":[9],"bots":"none"}' }, 'b');
  await settled(b);
  const c = connect(lobby, 'Cy', { kind: JOIN.CREATE, rules: '{"maps":[9],"bots":"none"}' }, 'c');
  await settled(c);
  assert.match(kickOf(c), /as many matches/, 'the server’s match cap');
  const bad = connect(lobby, 'Cy', { kind: JOIN.CREATE, rules: '{"maps":[9999]}' }, 'd');
  await settled(bad);
  assert.match(kickOf(bad), /Not a map/);
  for (let i = 0; i < 3; i++) { const g = connect(lobby, 'Eve', { kind: JOIN.CODE, code: 'ZZZZ' }, 'e'); await settled(g); assert.match(kickOf(g), /No match/); }
  const late = connect(lobby, 'Eve', { kind: JOIN.CODE, code: 'ZZZZ' }, 'e');
  await settled(late);
  assert.match(kickOf(late), /Too many wrong codes/, 'guessing is cut off');
});

test('lobby: empty matches end; a full house match gets another beside it', async () => {
  const lobby = new Lobby({ log: quiet, house: { seed: 7, bots: 0, maxPlayers: 1, log: quiet } });
  const house = await lobby.create({ seed: 7, bots: 0, maxPlayers: 1 }, { house: true });
  const a = connect(lobby, 'Ann', { kind: JOIN.CREATE, rules: '{"maps":[9],"bots":"none"}' });
  await settled(a);
  const made = lobby.matches.get(readMatch(a.last(S.MATCH)).id);
  const h = connect(lobby, 'Hal', { kind: JOIN.HOUSE }, 'h');
  await settled(h);
  assert.equal(readMatch(h.last(S.MATCH)).id, house.id);
  lobby.sweep();
  await until(() => [...lobby.matches.values()].filter((m) => m.house).length === 2);
  const h2 = connect(lobby, 'Ivy', { kind: JOIN.HOUSE }, 'i');
  await settled(h2);
  assert.notEqual(readMatch(h2.last(S.MATCH)).id, house.id, 'the next player goes to the one with room');
  made.game.kick([...made.game.players.keys()][0]);
  const t = Date.now();
  lobby.sweep(t);
  assert.ok(lobby.matches.has(made.id), 'not at once');
  lobby.sweep(t + lobby.caps.emptyMs);
  assert.ok(!lobby.matches.has(made.id), 'ended once nobody has been in it a while');
  assert.ok(lobby.matches.has(house.id), 'the first house match never ends');
});

test('series: a match is won at its rounds to win, and the lobby ends it after the card', async () => {
  const lobby = server();
  const a = connect(lobby, 'Ann', { kind: JOIN.CREATE, rules: '{"maps":[9,11],"bots":"none","roundsToWin":2}' });
  await settled(a);
  const match = lobby.matches.get(readMatch(a.last(S.MATCH)).id), g = match.game;
  a.recv(mapReady(g.mapFile.hash));
  g.beginMatch();   // (out of its match lobby)
  const winRound = (team) => {
    g.tickets[1 - team] = 0; g.checkRoundEnd();
    assert.equal(g.phase, 1);
    for (let i = 0; i < 60 * 16 && g.phase === 1 && lobby.matches.has(match.id); i++) lobby.update();
  };
  winRound(0);
  assert.deepEqual(g.series, [1, 0]); assert.equal(g.matchWinner, -1);
  assert.equal(g.phase, 0, 'a new round after the card');
  winRound(1);
  assert.deepEqual(g.series, [1, 1]);
  g.endRound();   // the admin calls a round: it doesn't count
  for (let i = 0; i < 60 * 16 && g.phase === 1; i++) lobby.update();
  assert.deepEqual(g.series, [1, 1]);
  winRound(0);
  assert.equal(g.matchWinner, 0);
  assert.ok(!lobby.matches.has(match.id), 'the match is over');
  assert.match(a.last(S.KICK).str(), /VAEL won the match 2–1/);
});

test('match lobby: a made match waits for its commander; START counts down 5 s, then bots and spawning', async () => {
  const lobby = server();
  const { ws, match, g } = await made(lobby, '{"maps":[9,11],"bots":4}');
  const b = await joinAs(lobby, match, 'Bo', 'b');
  assert.equal(g.phase, 2);
  const ann = pl(g, 'Ann'), bo = pl(g, 'Bo');
  ws.recv(new Writer().u8(C.SPAWN).u8(255).u8(0).bytes());
  for (let i = 0; i < 120; i++) lobby.update();
  assert.ok(!ann.alive, 'no spawning in the match lobby');
  assert.equal([...g.players.values()].filter((p) => p.bot).length, 0, 'nor bots');
  assert.equal(lobby.summary(match).phase, 2);
  cmd(b, { cmd: 'start' });
  lobby.update();
  assert.equal(g.phaseTimer, 0, 'only the commander starts it');
  cmd(ws, { cmd: 'map', level: 11 });   // another map in the lobby: at once, still waiting
  assert.equal(g.map.level, 11); assert.equal(g.phase, 2); assert.equal(g.round, 1);
  ws.recv(mapReady(g.mapFile.hash)); b.recv(mapReady(g.mapFile.hash));
  cmd(ws, { cmd: 'start' });
  assert.ok(g.phaseTimer > 4.9, 'the countdown runs');
  assert.ok(lobby.summary(match).starting);
  for (let i = 0; i < 60 * 4; i++) lobby.update();
  assert.equal(g.phase, 2, 'still counting');
  for (let i = 0; i < 70; i++) lobby.update();
  assert.equal(g.phase, 0, 'the battle is on');
  assert.equal([...g.players.values()].filter((p) => p.bot).length, 4, 'the bots join');
  ws.recv(new Writer().u8(C.SPAWN).u8(255).u8(0).bytes()); b.recv(new Writer().u8(C.SPAWN).u8(255).u8(1).bytes());
  for (let i = 0; i < 5; i++) lobby.update();
  assert.ok(ann.alive && bo.alive, 'everyone deploys');
  cmd(ws, { cmd: 'start' });
  assert.equal(g.phase, 0);
});

test('match lobby: its commander sets the match’s rules there; everyone is told; locked once it starts', async () => {
  const lobby = server();
  const { ws, match, g } = await made(lobby, '{"maps":[9],"bots":"none"}');
  const b = await joinAs(lobby, match, 'Bo', 'b');
  const rules = (w) => readMatch(w.last(S.MATCH)).rules;
  assert.deepEqual(rules(ws), { roundsToWin: 2, bots: 'none', botDifficulty: 25, maxPlayers: 32, maps: [9], mode: 'conquest' }, 'S.MATCH carries the rules');
  const before = ws.got.filter((m) => m[0] === S.MATCH).length;
  cmd(ws, { cmd: 'rules', roundsToWin: 3, bots: 8, botDifficulty: 60, maxPlayers: 16, public: false });
  await until(() => ws.got.filter((m) => m[0] === S.MATCH).length > before);
  assert.equal(g.roundsToWin, 3); assert.equal(g.maxPlayers, 16); assert.equal(g.botTarget, 8); assert.equal(g.botDifficulty, 0.6);
  assert.ok(!match.public && /^[A-Z0-9]{4}$/.test(match.code), 'private, with a code');
  assert.deepEqual(rules(b), { roundsToWin: 3, bots: 8, botDifficulty: 60, maxPlayers: 16, maps: [9], mode: 'conquest' }, 'everyone in it is told');
  assert.equal(g.phase, 2); assert.equal([...g.players.values()].filter((p) => p.bot).length, 0, 'still no bots in the lobby');
  const n = b.got.filter((m) => m[0] === S.MATCH).length;
  cmd(ws, { cmd: 'rules', maps: [11, 9] });   // a new first map: at once, still waiting
  await until(() => b.got.filter((m) => m[0] === S.MATCH).length > n);
  assert.equal(g.map.level, 11); assert.deepEqual(g.levels, [11, 9]); assert.ok(g.mapRotation); assert.equal(g.phase, 2);
  cmd(b, { cmd: 'rules', roundsToWin: 1 });
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(g.roundsToWin, 3, 'only the commander');
  const bad = await match.game.matchHooks.setRules({ maxPlayers: 1 });
  assert.ok(!bad.ok, 'checked like a new match’s');
  assert.ok(!(await match.game.matchHooks.setRules({ mode: 'strike' })).ok, 'strike refused on its 400 m maps');
  assert.equal(g.mode, 'conquest');
  ws.recv(mapReady(g.mapFile.hash)); b.recv(mapReady(g.mapFile.hash));
  cmd(ws, { cmd: 'start' });
  const late = await match.game.matchHooks.setRules({ roundsToWin: 1 });
  assert.ok(!late.ok && g.roundsToWin === 3, 'locked once the countdown runs');
});

test('series: a Game with no lobby starts a new series; the snapshot carries it', () => {
  const g = new Game({ seed: 7, bots: 0, roundsToWin: 1, log: quiet });
  g.tickets[1] = 0; g.checkRoundEnd();
  assert.equal(g.matchWinner, 0);
  for (let i = 0; i < 60 * 16 && g.phase === 1; i++) g.update();
  assert.deepEqual(g.series, [0, 0]); assert.equal(g.matchWinner, -1);
});

// ---- the match commander (server/commands.js, step 5)
const helloFlags = (name, join, flags) => writeJoin(new Writer().u8(C.HELLO).u16(PROTOCOL_VERSION).str('').str(name).u8(flags), join).bytes();
async function made(lobby, rules = '{"maps":[9],"bots":"none"}', name = 'Ann') {
  const ws = connect(lobby, name, { kind: JOIN.CREATE, rules });
  await settled(ws);
  const match = lobby.matches.get(readMatch(ws.last(S.MATCH)).id);
  ws.recv(mapReady(match.game.mapFile.hash));
  return { ws, match, g: match.game };
}
async function joinAs(lobby, match, name, ip, flags = 0) {
  const ws = new FakeWS();
  lobby.handleConnection(ws, ip);
  ws.recv(helloFlags(name, { kind: JOIN.ID, id: match.id }, flags));
  await settled(ws);
  ws.recv(mapReady(match.game.mapFile.hash));
  return ws;
}
const cmd = (ws, c) => ws.recv(writeLongStr(new Writer().u8(C.CMD), JSON.stringify(c)).bytes());
const pl = (g, name) => [...g.players.values()].find((p) => p.name === name);
const rosterOf = (ws) => { const r = ws.last(S.ROSTER), n = r.u8(), out = []; for (let i = 0; i < n; i++) out.push(readRosterEntry(r)); return out; };

test('commander: names can’t carry the mark; the maker commands, marked in the roster, on any device', async () => {
  assert.equal(sanitizeName('Bob [CMD]'), 'Bob'); assert.equal(sanitizeName('A[C[cmd]MD]'), 'A'); assert.equal(sanitizeName('Rook[2]'), 'Rook[2]');
  const lobby = server();
  const { ws, g } = await made(lobby);
  assert.equal(g.commander, pl(g, 'Ann').id);
  g.update();
  const me = rosterOf(ws).find((p) => p.base === 'Ann');
  assert.ok(me.cmd); assert.equal(me.name, 'Ann [CMD]');
  const tap = new FakeWS();
  lobby.handleConnection(tap, 't');
  tap.recv(helloFlags('Tap', { kind: JOIN.CREATE, rules: '{"maps":[9]}' }, 2));   // (a phone's old touch flag: ignored now)
  await settled(tap);
  const mine = lobby.matches.get(readMatch(tap.last(S.MATCH)).id).game;
  assert.equal(mine.commander, pl(mine, 'Tap').id, 'a phone commands the match it made');
});

test('commander: commands work for the commander alone; a kick keeps them out', async () => {
  const lobby = server();
  const { ws, g } = await made(lobby);
  const bo = await joinAs(lobby, lobby.matches.get([...lobby.matches.keys()].at(-1)), 'Bo', 'b');
  cmd(bo, { cmd: 'time', hour: 6 });
  assert.equal(g.env.admin().timeTarget, null, 'not from a player');
  cmd(ws, { cmd: 'time', hour: 6 });
  assert.equal(g.env.admin().timeTarget, 6, 'from the commander');
  cmd(ws, { cmd: 'reset' });
  const round = g.round;
  for (const s of [ws, bo]) s.recv(mapReady(g.mapFile.hash));   // (a restart: the clients confirm the map again)
  cmd(ws, { cmd: 'reset' });
  assert.equal(g.round, round, 'a second restart within 30 s is refused');
  const boId = pl(g, 'Bo').id, token = pl(g, 'Bo').token;
  cmd(ws, { cmd: 'kick', id: boId });
  assert.ok(!g.players.has(boId));
  const back = new FakeWS();
  lobby.handleConnection(back, 'b');
  back.recv(writeJoin(new Writer().u8(C.HELLO).u16(PROTOCOL_VERSION).str(token).str('Bo').u8(0), { kind: JOIN.ID, id: [...lobby.matches.keys()].at(-1) }).bytes());
  await settled(back);
  assert.match(kickOf(back), /removed from this match/, 'kicked by the commander: not back in');
  cmd(ws, { cmd: 'private' });
  const m = readMatch(ws.last(S.MATCH));
  assert.ok(!m.public && /^[A-Z2-9]{4}$/.test(m.code), 'made private: everyone in it told its code');
});

const answer = (ws, yes) => ws.recv(new Writer().u8(C.OFFER).u8(yes ? 1 : 0).bytes());
test('commander: when the commander leaves, command is offered by join order, then passes by itself: the match goes on', async () => {
  const lobby = server();
  const { match, g } = await made(lobby);
  const bo = await joinAs(lobby, match, 'Bo', 'b');
  const cy = await joinAs(lobby, match, 'Cy', 'c');
  g.phase = 0;   // (in play: a match lobby doesn't ask, below)
  g.removePlayer(pl(g, 'Ann'));
  lobby.update();
  assert.equal(g.commander, -1);
  assert.ok(bo.last(S.OFFER).u8() > 0, 'Bo first (joined first)');
  answer(bo, false);
  assert.ok(cy.last(S.OFFER).u8() > 0, 'then Cy');
  for (let i = 0; i < 20 * 60 + 2; i++) lobby.update();   // Cy lets it run out
  assert.equal(cy.last(S.OFFER).u8(), 0, 'the card is taken down');
  assert.equal(g.commander, pl(g, 'Cy').id, 'nobody took it: to the one who didn’t say no');
  g.removePlayer(pl(g, 'Cy'));
  lobby.update();
  assert.equal(g.commander, pl(g, 'Bo').id, 'the only one left has it, unasked, though he declined before');
  for (let i = 0; i < 25 * 60; i++) lobby.update();
  assert.ok(lobby.matches.has(match.id), 'and the match goes on');
});

test('commander: everyone declines: whoever has been in longest has it', async () => {
  const lobby = server();
  const { match, g } = await made(lobby);
  const bo = await joinAs(lobby, match, 'Bo', 'b'), cy = await joinAs(lobby, match, 'Cy', 'c');
  g.phase = 0;
  g.removePlayer(pl(g, 'Ann')); lobby.update();
  answer(bo, false); answer(cy, false);
  assert.equal(g.commander, pl(g, 'Bo').id);
  assert.ok(lobby.matches.has(match.id));
});

test('commander: in the match lobby command passes at once, so someone can press START', async () => {
  const lobby = server();
  const { match, g } = await made(lobby);
  const bo = await joinAs(lobby, match, 'Bo', 'b');
  await joinAs(lobby, match, 'Cy', 'c');
  assert.equal(g.phase, 2);
  g.removePlayer(pl(g, 'Ann')); lobby.update();
  assert.equal(g.commander, pl(g, 'Bo').id);
  cmd(bo, { cmd: 'start' });
  assert.ok(g.phaseTimer > 0, 'Bo starts it');
});

test('commander: one who comes back before anyone has command gets it again, later not; an empty match ends by itself alone', async () => {
  const lobby = server();
  const { match, g } = await made(lobby);
  const bo = await joinAs(lobby, match, 'Bo', 'b');
  await joinAs(lobby, match, 'Cy', 'c');
  g.phase = 0;
  const pid = pl(g, 'Ann').pid = 'ann-key';
  g.removePlayer(pl(g, 'Ann')); lobby.update();
  assert.ok(bo.last(S.OFFER).u8() > 0);
  await joinAs(lobby, match, 'Ann', 'a'); pl(g, 'Ann').pid = pid;
  lobby.update();
  assert.equal(g.commander, pl(g, 'Ann').id, 'back during the offers');
  assert.equal(bo.last(S.OFFER).u8(), 0, 'and Bo’s card is taken down');
  g.removePlayer(pl(g, 'Ann')); lobby.update(); answer(bo, true);
  await joinAs(lobby, match, 'Ann', 'a'); pl(g, 'Ann').pid = pid;
  lobby.update();
  assert.equal(g.commander, pl(g, 'Bo').id, 'Bo took it: it stays his');
  for (const n of ['Ann', 'Bo', 'Cy']) g.removePlayer(pl(g, n));
  lobby.update();
  assert.ok(lobby.matches.has(match.id), 'empty: not over yet');
  await joinAs(lobby, match, 'Di', 'd'); lobby.update();
  assert.equal(g.commander, pl(g, 'Di').id, 'whoever comes in next has it');
  g.removePlayer(pl(g, 'Di'));
  lobby.sweep(); lobby.sweep(Date.now() + lobby.caps.emptyMs + 1000);
  assert.ok(!lobby.matches.has(match.id), 'empty for long enough: over');
});

test('commander: handing command on is the other player’s choice', async () => {
  const lobby = server();
  const { ws, match, g } = await made(lobby);
  const bo = await joinAs(lobby, match, 'Bo', 'b');
  cmd(ws, { cmd: 'handover', id: pl(g, 'Bo').id });
  bo.recv(new Writer().u8(C.OFFER).u8(0).bytes());
  assert.equal(g.commander, pl(g, 'Ann').id, 'declined: it stays');
  assert.ok(lobby.matches.has(match.id));
  cmd(ws, { cmd: 'handover', id: pl(g, 'Bo').id });
  bo.recv(new Writer().u8(C.OFFER).u8(1).bytes());
  assert.equal(g.commander, pl(g, 'Bo').id);
  cmd(ws, { cmd: 'time', hour: 3 });
  assert.notEqual(g.env.admin().timeTarget, 3, 'Ann no longer commands');
});

// ---- the next-map vote on the round-end card (step 6)
function voters(g, names) {
  return names.map((n) => {
    const ws = new FakeWS();
    g.handleConnection(ws, n);
    ws.recv(hello(n)); ws.recv(mapReady(g.mapFile.hash));
    return ws;
  });
}
const vote = (ws, i) => ws.recv(new Writer().u8(C.VOTE).u8(i).bytes());
const toEnd = (g) => { for (let i = 0; i < 60 * 16 && g.phase === 1; i++) g.update(); };

test('vote: the rotation’s next and other maps; the most votes win when it closes', () => {
  const g = new Game({ levels: [9, 11, 13, 15], mapRotation: true, bots: 0, log: quiet });
  const [a, b, c] = voters(g, ['A', 'B', 'C']);
  const next = g.nextLevel;
  g.tickets[1] = 0; g.checkRoundEnd();
  const opts = g.vote.options;
  assert.equal(opts[0], next, 'the rotation’s next first');
  assert.ok(opts.length >= 2 && opts.length <= 3 && !opts.includes(g.map.level), 'up to three, not the map just played');
  vote(a, 1); vote(b, 1); vote(c, 0); vote(c, 1);   // C changes their mind
  assert.deepEqual(g.voteCounts().slice(0, 2), [0, 3]);
  for (let i = 0; i < 60 * 11 && g.vote.open; i++) g.update();
  assert.ok(!g.vote.open, 'closed before the card ends');
  assert.ok(g.phaseTimer > 4, 'with a few seconds of the card left');
  vote(a, 0);
  assert.equal(g.voteCounts()[1], 3, 'no votes once it’s closed');
  toEnd(g);
  assert.equal(g.map.level, opts[1], 'the next round is on the map voted for');
});

test('vote: none or a tie keeps the rotation; a named map means no vote', () => {
  const g = new Game({ levels: [9, 11, 13], mapRotation: true, bots: 0, log: quiet });
  const [a, b] = voters(g, ['A', 'B']);
  g.tickets[1] = 0; g.checkRoundEnd();
  const next = g.vote.options[0];
  vote(a, 1); vote(b, 0);
  toEnd(g);
  assert.equal(g.map.level, next, 'a tie: the rotation’s next');
  g.endRound(13);
  assert.equal(g.vote, null, 'the admin named the map');
  toEnd(g);
  g.tickets[1] = 0; g.checkRoundEnd();
  assert.ok(g.vote);
  g.endRound(9);
  assert.equal(g.vote, null, 'a map named during the card ends the vote');
  const one = new Game({ levels: [9], bots: 0, log: quiet });
  one.tickets[1] = 0; one.checkRoundEnd();
  assert.equal(one.vote, null, 'one map, nothing to vote on');
});

// ---- saved maps in maps/ can be chosen for a new match (read off the loop when it's made)
test('saved maps: every one in the directory is offered, and a match can be made on it', async () => {
  const { mkdtempSync, writeFileSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { saveLevel } = await import('../tools/save-map.js');
  const dir = mkdtempSync(join(tmpdir(), 'gridline-lobby-maps-'));
  try {
    writeFileSync(join(dir, 'my-island.glmap'), saveLevel('9', 'my-island').bytes);
    writeFileSync(join(dir, 'broken.glmap'), Buffer.from('not a map'));
    const lobby = new Lobby({ log: quiet, mapsDir: dir });
    lobby.add(new Game({ seed: 7, bots: 0, maps: lobby.maps, seedMax: 100, log: quiet }), { house: true });
    const offered = lobby.levelChoices().levels.filter((l) => l.saved).map((l) => l.key);
    assert.deepEqual(offered.sort(), ['map:broken', 'map:my-island'], 'all the files, read only when chosen');
    const ok = connect(lobby, 'Ann', { kind: JOIN.CREATE, rules: '{"maps":["map:my-island"],"bots":"none"}' });
    await settled(ok);
    const m = lobby.matches.get(readMatch(ok.last(S.MATCH)).id);
    assert.equal(m.game.map.level, 'map:my-island', 'played on the saved map');
    assert.ok(!lobby.levelChoices().levels.find((l) => l.key === 'map:my-island').saved, 'read now: a commander may switch to it');
    const bad = connect(lobby, 'Bo', { kind: JOIN.CREATE, rules: '{"maps":["map:broken"]}' }, 'b');
    await settled(bad);
    assert.match(kickOf(bad), /not a map it can play/);
    assert.ok(!kickOf(bad).includes(dir), 'no server paths in what a player is told');
    const none = connect(lobby, 'Cy', { kind: JOIN.CREATE, rules: '{"maps":["map:nowhere"]}' }, 'c');
    await settled(none);
    assert.match(kickOf(none), /Not a map this server plays/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('lobby: a match nobody is connected to stops being stepped (idleMs) and steps again the tick someone connects', async () => {
  const lobby = new Lobby({ log: quiet, idleMs: 40 });
  const game = new Game({ seed: 7, bots: 2, maps: lobby.maps, log: quiet });
  lobby.add(game, { house: true });
  lobby.update();
  assert.ok(game.tick > 0, 'stepped while within the grace');
  await new Promise((r) => setTimeout(r, 60));
  lobby.update();
  const at = game.tick;
  lobby.update(); lobby.update();
  assert.equal(game.tick, at, 'paused: nobody connected');
  assert.equal(lobby.summary(lobby.house).paused, true);
  // the commander looks on (a passive viewer): it's sent the map, but the match stays paused
  const cmd = new FakeWS();
  lobby.handleConnection(cmd, 'c');
  cmd.recv(new Writer().u8(C.HELLO).u16(PROTOCOL_VERSION).str('').str('').u8(HELLO_FLAG.VIEWER | HELLO_FLAG.PASSIVE).bytes());
  lobby.update(); lobby.update();
  assert.equal(game.tick, at, 'still paused with the commander looking on');
  assert.equal(lobby.summary(lobby.house).paused, true);
  assert.ok(cmd.last(S.MAP), 'the commander is sent the map');
  const ws = new FakeWS();
  lobby.handleConnection(ws, 'a');
  ws.recv(hello(''));   // a title-screen viewer is enough
  lobby.update();
  assert.equal(game.tick, at + 1, 'resumed for a viewer');
  assert.equal(lobby.summary(lobby.house).paused, undefined);
  ws.open = false; ws.emit('close');
  await new Promise((r) => setTimeout(r, 60));
  lobby.update(); const again = game.tick; lobby.update();
  assert.equal(game.tick, again, 'paused again once the viewer left');
  const p = connect(lobby, 'p', { house: true });
  lobby.update();
  assert.equal(game.tick, again + 1, 'resumed for a player');
  p.open = false;
});

test('lobby: a player who closes their browser in a paused match still leaves it once the grace is up (history closes their session)', async () => {
  const lobby = new Lobby({ log: quiet, idleMs: 40 });
  const game = new Game({ seed: 7, bots: 2, maps: lobby.maps, log: quiet });
  lobby.add(game, { house: true });
  const sessions = [];
  game.onSession = (kind, p, why) => sessions.push([kind, p.name, why]);
  const ws = connect(lobby, 'Ann', { house: true });
  await until(() => ws.last(S.MATCH));
  lobby.update();
  const ann = [...game.players.values()].find((p) => p.name === 'Ann');
  assert.ok(ann, 'Ann is in the match');
  ws.open = false; ws.emit('close');   // the browser closed: away, within the grace
  assert.deepEqual(sessions.at(-1)?.slice(0, 2), ['away', 'Ann']);
  await new Promise((r) => setTimeout(r, 60));
  lobby.update(); lobby.update();
  assert.equal(lobby.summary(lobby.house).paused, true, 'nobody connected: paused');
  assert.ok(game.players.has(ann.id), 'still in while the grace runs');
  ann.disconnectedAt -= 31000;   // (the grace is up)
  lobby.update();
  assert.ok(!game.players.has(ann.id), 'let go although the match is paused');
  assert.deepEqual(sessions.at(-1)?.slice(0, 2), ['leave', 'Ann'], 'the session closed');
});

test('lobby: a socket whose page has gone quiet (a phone locked with the game open) is let go, and the player leaves after the grace', async () => {
  const lobby = new Lobby({ log: quiet, idleMs: 40 });
  const game = new Game({ seed: 7, bots: 2, maps: lobby.maps, log: quiet });
  lobby.add(game, { house: true });
  const sessions = [];
  game.onSession = (kind, p, why) => sessions.push([kind, p.name, why]);
  const ws = connect(lobby, 'Ann', { house: true });
  await until(() => ws.last(S.MATCH));
  ws.recv(mapReady(game.mapFile.hash));
  const viewer = connect(lobby, '', { house: true });   // a title screen on another phone, locked too
  await until(() => viewer.last(S.MATCH));
  viewer.recv(mapReady(game.mapFile.hash));
  const ann = [...game.players.values()].find((p) => p.name === 'Ann');
  assert.ok(ann?.ready && game.spectators.size === 1);
  lobby.update();
  assert.equal(ws.closed, null, 'heard from just now: kept');
  // the socket stays up (its pings are answered for it) but the page says nothing
  ann.heardAt -= 46000; for (const v of game.spectators) v.heardAt -= 46000;
  lobby.update();
  assert.equal(ws.closed, 4010, 'the quiet socket is closed');
  assert.equal(viewer.closed, 4010);
  assert.equal(game.spectators.size, 0, 'the viewer no longer keeps the match watched');
  assert.deepEqual(sessions.at(-1)?.slice(0, 2), ['away', 'Ann']);
  assert.ok(game.players.has(ann.id), 'kept through the grace: a phone woken in time resumes');
  ann.disconnectedAt -= 31000;
  lobby.update();
  assert.ok(!game.players.has(ann.id), 'gone once the grace is up');
  assert.deepEqual(sessions.at(-1)?.slice(0, 2), ['leave', 'Ann'], 'the session closed');
});
