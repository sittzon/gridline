// Players' own maps on the server (server/own-maps.js; docs/map-editor-plan.md): kept for their owner alone, looked over before they're
// kept, played in private matches only, and counting for nothing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { spawn } from 'node:child_process';
import { readFileSync, readdirSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { gzipSync, gunzipSync } from 'node:zlib';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createOwnMaps, checkOwnMap, OWN_MAPS } from '../server/own-maps.js';
import { createProfiles } from '../server/profiles.js';
import { createLeaders } from '../server/leaders.js';
import { parseRules } from '../server/rules.js';
import { runCommand } from '../server/commands.js';
import { Lobby } from '../server/lobby.js';
import { Game } from '../server/game.js';
import { decodeMap, encodeMap } from '../shared/mapfile.js';
import { isOwnMap, isSavedMap, savedMapName, levelLabel } from '../shared/levels.js';
import { C, JOIN, Writer, writeJoin, proofMessage } from '../shared/protocol.js';
import { PROTOCOL_VERSION } from '../shared/constants.js';
import { keyPair, sign } from '../fieldkit/core/ed25519.js';
import { newState, parseCommand } from '../tools/commander-core.js';
import { stopServer } from './stop-server.js';

const quiet = () => {}, ROOT = new URL('../', import.meta.url);
const MAP = new Uint8Array(readFileSync(new URL('maps/opus-crossing.glmap', ROOT))), PROJECT = new TextEncoder().encode('what it’s made from');
const newKey = () => { const k = keyPair(); return { seed: k.seed, pid: Buffer.from(k.publicKey).toString('base64url') }; };
// as the page sends it (public/js/own-maps.js)
const body = (map = MAP, project = PROJECT) => { const a = gzipSync(map), b = gzipSync(project), out = Buffer.alloc(4 + a.length + b.length); out.writeUInt32LE(a.length); a.copy(out, 4); b.copy(out, 4 + a.length); return new Uint8Array(out); };
const passed = async (sent, key) => ({ map: new Uint8Array(gunzipSync(sent)), name: key, about: { biome: 'countryside', size: 400, flags: 6 } });   // (the look over it: tested on its own)
function place(t, opts = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'gl-own-')); t.after(() => rmSync(dir, { recursive: true }));
  const profiles = createProfiles({ dir, log: quiet }), make = (more = {}) => createOwnMaps({ dir: join(dir, 'maps'), profiles, log: quiet, check: passed, ...opts, ...more });
  return { dir, profiles, make, own: make() };
}

test('own maps: a level key of its own, named without its mark', () => {
  const key = 'map:my-island~3ujxrwhnjw';
  assert.ok(isOwnMap(key) && isSavedMap(key));
  assert.equal(savedMapName(key), 'My Island');
  assert.equal(levelLabel(key), 'MY ISLAND');
  for (const k of ['map:my-island', 1337, '7@desert', 'map:x~short', 'map:~3ujxrwhnjw', 'map:../x~3ujxrwhnjw', null, undefined]) assert.ok(!isOwnMap(k), String(k));
});

test('own maps: kept for their owner alone, replaced only knowingly, there after a restart and with a new code', async (t) => {
  const { own, make, profiles, dir } = place(t), [a, b, c] = [newKey().pid, newKey().pid, newKey().pid];
  const one = await own.save(a, 'my-island', body());
  assert.ok(one.ok && isOwnMap(one.map.key) && one.map.name === 'My Island');
  const other = await own.save(b, 'my-island', body());
  assert.ok(other.ok && other.map.key !== one.map.key, 'two players’ maps of one name are two maps');
  assert.deepEqual(own.list(a).maps.map((m) => m.key), [one.map.key]);
  assert.ok(own.owns(a, one.map.key) && !own.owns(b, one.map.key) && !own.owns('', one.map.key));
  assert.equal(await own.open(b, one.map.key), null, 'nobody else opens it');
  assert.equal(own.remove(b, one.map.key).ok, false, 'or takes it away');
  assert.deepEqual(gunzipSync(await own.open(a, one.map.key)), Buffer.from(PROJECT));

  const again = await own.save(a, 'my-island', body());
  assert.ok(!again.ok && again.code === 'exists' && again.replace === one.map.time, 'there’s one already: asked first');
  assert.ok((await own.save(a, 'my-island', body(), again.replace)).ok);
  assert.equal(own.list(a).maps.length, 1);
  for (const slug of ['', '../x', 'a b', 'x~3ujxrwhnjw', 'a'.repeat(41)]) assert.equal((await own.save(a, slug, body())).ok, false, slug);

  assert.deepEqual(make().list(a).maps.map((m) => m.key), [one.map.key], 'after a restart');
  profiles.move(a, c);
  assert.ok(own.owns(c, one.map.key), 'they go along to a new code');
  assert.ok(own.remove(c, one.map.key).ok);
  assert.deepEqual(readdirSync(join(dir, 'maps')).filter((f) => f.includes(one.map.key.slice(4))), []);
});

test('own maps: so many a player, so many in all, off without profiles', async (t) => {
  const { make } = place(t), few = make({ each: 2, all: 3 }), [a, b] = [newKey().pid, newKey().pid];
  assert.ok((await few.save(a, 'one', body())).ok && (await few.save(a, 'two', body())).ok);
  assert.match((await few.save(a, 'three', body())).error, /2 maps/);
  assert.ok((await few.save(b, 'one', body())).ok);
  assert.match((await few.save(b, 'two', body())).error, /no room/);
  const slow = make({ check: (sent) => new Promise((r) => setTimeout(() => r(passed(sent)), 50)) });
  const c = newKey().pid, asked = await Promise.all(['a', 'b', 'c', 'd', 'e'].map((s) => slow.save(c, s, body())));
  assert.deepEqual(asked.map((r) => r.ok), [true, true, true, false, false], 'only so many wait their turn');
  assert.equal(make({ all: 0 }).enabled, false);
  assert.equal(createOwnMaps({ dir: '/nowhere', profiles: createProfiles({ dir: null, log: quiet }), log: quiet }).enabled, false);
});

test('own maps: looked over before one is kept: what isn’t a map, or can’t be played, or takes too much is refused', async () => {
  const key = 'map:tried~aaaaaaaaaa', bad = (sent, opts) => checkOwnMap(sent, key, opts).then(() => 'kept', (e) => e.message);
  const [good, ...rest] = await Promise.all([
    checkOwnMap(gzipSync(MAP), key),
    bad(new Uint8Array(100)),
    bad(gzipSync(Buffer.alloc(OWN_MAPS.file * 4))),   // (tiny as sent, far too big opened)
    bad(encodeMap({ hello: 1 })),
    bad(encodeMap({ ...decodeMap(MAP), extra: 'x' })),   // (a closed schema)
    bad(encodeMap({ ...decodeMap(MAP), flags: [] })),
    bad(MAP, { secs: 0.02 }),
    bad(MAP, { memory: 12 }),
  ]);
  const D = decodeMap(good.map);
  assert.equal(D.level, key, 'it has its owner’s key, whatever it said');
  assert.match(rest[0], /whole/); assert.match(rest[1], /whole/); assert.match(rest[2], /isn’t a map/); assert.match(rest[3], /couldn’t play it/); assert.match(rest[4], /couldn’t play it/);
  assert.match(rest[5], /too much/); assert.match(rest[6], /too much/);
});

test('own maps: only the owner makes a match on one, a private one; it’s in no list and counts for nothing', async (t) => {
  const { own, profiles } = place(t, { check: checkOwnMap }), [a, b] = [newKey().pid, newKey().pid];
  const lobby = new Lobby({ log: quiet, ownMaps: own, caps: { emptyMs: 1e9 } });
  lobby.add(new Game({ seed: 7, bots: 0, maps: lobby.maps, seedMax: 100, log: quiet }), { house: true });
  const key = (await own.save(a, 'arena', body())).map.key, rules = (o = {}) => JSON.stringify({ public: false, maps: [key], bots: 0, ...o });
  assert.match((await lobby.createFromRules(rules(), { ip: 'b', pid: b })).error, /map/i, 'nobody else’s');
  assert.equal((await lobby.createFromRules(rules(), { ip: 'b' })).ok, false, 'nor without a profile');
  assert.match((await lobby.createFromRules(rules({ public: true }), { ip: 'a', pid: a })).error, /private/);
  const made = await lobby.createFromRules(rules(), { ip: 'a', pid: a });
  assert.ok(made.ok, made.error);
  const { match } = made, game = match.game;
  assert.equal(game.map.level, key); assert.equal(game.info().mapName, 'Arena');
  assert.ok(!JSON.stringify(lobby.levelChoices()).includes('arena'));
  for (let i = 0; i < 10; i++) assert.ok(!parseRules('{"maps":"random"}', lobby.levelView()).rules.levels.some(isOwnMap));
  assert.equal(lobby.house.game.levelAllowed(key), false, 'the open battle never goes there');

  // while it waits: not made public; somebody else commanding it keeps the map it has, and chooses no other of the owner's
  const second = (await own.save(a, 'second', body())).map.key;
  assert.equal(runCommand(game, { cmd: 'public' }, { by: { id: 0, name: 'x', pid: a } }).ok, false);
  assert.equal(match.public, false);
  assert.ok((await lobby.setRules(match, { roundsToWin: 1 }, { pid: b })).ok);
  assert.ok((await lobby.setRules(match, { maps: [key, 9] }, { pid: b })).ok, 'the map it has stays there');
  assert.equal((await lobby.setRules(match, { maps: [second] }, { pid: b })).ok, false);
  assert.ok((await lobby.setRules(match, { maps: [second] }, { pid: a })).ok);
  assert.equal(game.map.level, second);
  // chosen in a public one: it's private from then on, with a code
  const open = (await lobby.createFromRules('{"bots":0}', { ip: 'c', pid: a })).match;
  assert.equal(open.public, true);
  assert.ok((await lobby.setRules(open, { maps: [key] }, { pid: a })).ok);
  assert.ok(!open.public && /^[A-Z2-9]{4}$/.test(open.code));

  // edited, sent again and played again: the match they left goes, and the new one is on the map as it is now
  const D = decodeMap(MAP); D.trees.pop();
  assert.ok((await own.save(a, 'second', body(encodeMap(D)), own.list(a).maps.find((m) => m.key === second).time)).ok);
  const next = await lobby.createFromRules(rules({ maps: [second] }), { ip: 'a', pid: a });
  assert.ok(next.ok, next.error);
  assert.ok(!lobby.matches.has(match.id));
  assert.equal(next.match.game.map.trees.length, D.trees.length);
  // a friend plays on in it: it stays, and the map can be tried again all the same, and again; no second match of another kind
  const ws = new FakeWS();
  lobby.handleConnection(ws, 'f');
  ws.emit('message', Buffer.from(writeJoin(new Writer().u8(C.HELLO).u16(PROTOCOL_VERSION).str('').str('Bo').u8(0), { kind: JOIN.CODE, code: next.match.code }).bytes()), true);
  for (let i = 0; i < 200 && !next.match.game.humans(); i++) await new Promise((r) => setTimeout(r, 10));
  const third = await lobby.createFromRules(rules({ maps: [second] }), { ip: 'a', pid: a }), fourth = await lobby.createFromRules(rules({ maps: [second] }), { ip: 'a', pid: a });
  assert.ok(third.ok && fourth.ok, third.error ?? fourth.error);
  assert.deepEqual([next, third, fourth].map((m) => lobby.matches.has(m.match.id)), [true, false, true]);
  assert.match((await lobby.createFromRules('{"bots":0}', { ip: 'a', pid: a })).error, /already have a match/);
  assert.match((await lobby.createFromRules(rules({ maps: [second] }), { ip: 'a', pid: b })).error, /map/i);
  // let go of once nothing plays on it
  lobby.end(next.match); lobby.end(fourth.match); lobby.dropOwn(Date.now() + 1e6);
  assert.ok(!lobby.house.game.savedMaps.has(second) && lobby.house.game.savedMaps.has(key));

  const round = (level) => ({ level, levelName: 'x', result: 'win', kills: 5, deaths: 1, score: 500, medals: 1, played: 600, secs: 600 });
  const session = { type: 'session', pid: a, name: 'Ann', start: Date.now() - 1e6, end: Date.now(), secs: 1200, played: 1200, rounds: [round(key), round('7')], kills: 10, deaths: 2, score: 1000 };
  profiles.record(session);
  const P = profiles.get(a);
  assert.deepEqual([P.rounds, P.wins, P.kills, P.score, Object.keys(P.levels)], [1, 1, 5, 500, ['7']]);
  const board = createLeaders({ history: { sessions: () => [session], rounds: () => session.rounds }, profiles })({ board: 'week' });
  assert.ok(JSON.stringify(board).includes('"score":500') && !JSON.stringify(board).includes('~'), 'nor on the boards');
});

class FakeWS extends EventEmitter { constructor() { super(); this.open = true; this.bufferedAmount = 0; } send() {} close() { this.open = false; } terminate() { this.open = false; } }
test('own maps: shared with everybody, and taken down by the admin', async (t) => {
  const { own, make, profiles, dir } = place(t, { check: checkOwnMap }), [a, b] = [newKey().pid, newKey().pid];
  const one = (await own.save(a, 'one', body(), null, 'Ann')).map.key, two = (await own.save(a, 'two', body())).map.key, bo = (await own.save(b, 'three', body())).map.key;
  assert.deepEqual(own.shared(), [], 'none of them by itself');
  assert.equal(own.share(b, one, true).ok, false, 'only its owner shares it');
  assert.ok(own.share(a, one, true, 'Ann').map.shared);
  const [s] = own.shared();
  assert.deepEqual([s.key, s.name, s.by, s.tag.length, s.biome, s.flags], [one, 'One', 'Ann', 4, 'countryside', 6]);
  assert.ok(!JSON.stringify(own.shared()).includes(a), 'the list has nobody’s key');
  assert.ok((await own.save(a, 'one', body(), own.list(a).maps.find((m) => m.key === one).time)).map.shared, 'saved again it’s still shared');
  assert.deepEqual(make().shared().map((m) => m.key), [one], 'after a restart');

  const lobby = new Lobby({ log: quiet, ownMaps: own, caps: { emptyMs: 1e9 } });
  lobby.add(new Game({ seed: 7, bots: 0, maps: lobby.maps, seedMax: 100, log: quiet }), { house: true });
  const rules = (o) => JSON.stringify({ bots: 0, maps: [one], ...o });
  const open = await lobby.createFromRules(rules({ public: true }), { ip: 'b', pid: b }), theirs = await lobby.createFromRules(rules({ public: false }), { ip: 'a', pid: a });
  assert.ok(open.ok && theirs.ok, open.error ?? theirs.error);
  assert.equal((await lobby.createFromRules(rules({ maps: [two] }), { ip: 'c', pid: b })).ok, false, 'one that isn’t shared is still its owner’s alone');
  assert.match((await lobby.createFromRules(rules({ maps: [two], public: true }), { ip: 'c', pid: a })).error, /isn’t shared/);
  assert.ok((await lobby.setRules(open.match, { roundsToWin: 1 }, { pid: b })).ok && open.match.public);
  assert.ok((await lobby.createFromRules(rules({ maps: [two], public: false }))).ok, 'the admin may look at any');

  const down = own.command({ cmd: 'takedown', key: one.slice(4) });
  assert.ok(down.ok, down.error);
  assert.equal(lobby.dropMaps(down.gone, down.all), 1);
  assert.deepEqual([open, theirs].map((m) => lobby.matches.has(m.match.id)), [false, true], 'the public one ends, the owner’s private one goes on');
  assert.deepEqual(own.shared(), []);
  assert.match(own.share(a, one, true).error, /took this map down/);
  assert.ok(own.list(a).maps.find((m) => m.key === one).down);
  assert.match(make().share(a, one, true).error, /took this map down/, 'after a restart too');
  assert.ok(own.command({ cmd: 'allowmap', key: one }).ok && own.share(a, one, true, 'Ann').ok);

  const stop = own.command({ cmd: 'sharing', key: two, on: false });
  assert.deepEqual(stop.gone.sort(), [one, two].sort());
  assert.deepEqual(own.shared(), []); assert.match(own.share(a, two, true).error, /stopped/); assert.ok(own.list(a).stopped && !own.list(b).stopped);
  assert.ok(own.command({ cmd: 'sharing', key: two, on: true }).ok);
  assert.deepEqual(own.shared().map((m) => m.key), [one], 'what was shared is again');

  const gone = own.command({ cmd: 'deletemap', key: one });
  assert.ok(gone.all && lobby.dropMaps(gone.gone, gone.all) === 1 && !own.has(one) && !own.shared().length);
  assert.equal(own.command({ cmd: 'takedown', key: one }).ok, false);
  assert.match(own.command({ cmd: 'playermaps' }).msg, /none shared \(2 kept\)/);
  assert.deepEqual(own.everything().maps.map((m) => m.key).sort(), [two, bo].sort());
  writeFileSync(join(dir, 'maps', 'about.json'), '{');
  assert.deepEqual([make().shared(), make().list(b).maps.length], [[], 1], 'what can’t be read shares nothing, and loses no map');
  assert.ok(profiles.enabled);
});

test('the commanders: a player’s map taken down by its name', () => {
  const st = newState({});
  assert.deepEqual(parseCommand(st, 'takedown my-island~3ujxrwhnjw').confirm.body, { cmd: 'takedown', key: 'map:my-island~3ujxrwhnjw' });
  assert.deepEqual(parseCommand(st, 'allowmap map:my-island~3ujxrwhnjw').body, { cmd: 'allowmap', key: 'map:my-island~3ujxrwhnjw' });
  assert.equal(parseCommand(st, 'takedown opus-crossing').say.ok, false);
  assert.deepEqual(parseCommand(st, 'playermaps').body, { cmd: 'playermaps' });
});

async function start(t, env = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'gl-ownsrv-')), port = 22000 + Math.floor(Math.random() * 900);
  const proc = spawn(process.execPath, ['server/index.js'], { cwd: ROOT, env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', BOTS: '0', LEVEL: '7', DEV: '1', HISTORY: '0', TELEMETRY: '0', DISCOVERY: '0', ADMIN_TOKEN: 'own-maps-test-token', PROFILES_DIR: dir, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  t.after(async () => { await stopServer(proc); rmSync(dir, { recursive: true }); });
  await new Promise((resolve, reject) => { proc.stdout.on('data', (d) => { if (/listening/.test(d)) resolve(); }); proc.stderr.on('data', (d) => reject(new Error(String(d)))); proc.on('exit', () => reject(new Error('it stopped'))); });
  return `http://127.0.0.1:${env.PORT ?? port}`;
}

test('own maps over HTTP: every request signed for; saved, listed, opened, taken away', async (t) => {
  const [base, off] = await Promise.all([start(t), start(t, { OWN_MAPS: '0', PORT: String(23000 + Math.floor(Math.random() * 900)) })]), a = newKey(), b = newKey();
  const ask = async (what, args = {}, { key = a, by = key, send, nonce } = {}) => {
    const c = await (await fetch(`${base}/api/maps/challenge`)).json();
    const sig = Buffer.from(sign(by.seed, proofMessage(c.server, c.nonce))).toString('base64url');
    return fetch(`${base}/api/maps?${new URLSearchParams({ do: what, ...args })}`, { method: 'POST', headers: { 'X-Gridline-Pid': key.pid, 'X-Gridline-Nonce': nonce ?? c.nonce, 'X-Gridline-Sig': sig }, body: send });
  };
  const saved = await (await ask('save', { slug: 'arena' }, { send: body() })).json();
  assert.ok(saved.ok, saved.error);
  assert.deepEqual((await (await ask('list')).json()).maps, [saved.map]);
  assert.deepEqual((await (await ask('list', {}, { key: b })).json()).maps, []);
  assert.deepEqual(Buffer.from(await (await ask('open', { key: saved.map.key })).arrayBuffer()), Buffer.from(PROJECT), 'as it was sent');
  assert.equal((await ask('open', { key: saved.map.key }, { key: b })).status, 404);
  assert.equal((await ask('list', {}, { by: b })).status, 403, 'someone else’s signature');
  assert.equal((await ask('list', {}, { nonce: 'made-up' })).status, 403);
  assert.equal((await fetch(`${base}/api/maps?do=list`, { method: 'POST' })).status, 403);
  assert.equal((await fetch(`${base}/maps/saved/${saved.map.key.slice(4)}.glmap`)).status, 404, 'not among the server’s own');
  assert.ok(!(await (await fetch(`${base}/api/matches`)).text()).includes('arena'));
  const list = async () => (await (await fetch(`${base}/api/maps/shared`)).json()).maps.map((m) => `${m.name} by ${m.by}`), admin = (c, token = 'own-maps-test-token') => fetch(`${base}/api/admin`, { method: 'POST', headers: { 'X-Gridline-Admin': token }, body: JSON.stringify(c) });
  assert.equal((await (await ask('share', { key: saved.map.key, on: 1, name: 'Ann [CMD]<b>' })).json()).ok, true);
  assert.deepEqual(await list(), ['Arena by Ann b']);
  assert.notEqual((await admin({ cmd: 'takedown', key: saved.map.key }, 'a-wrong-token-altogether')).status, 200);
  assert.deepEqual(await list(), ['Arena by Ann b']);
  assert.equal((await admin({ cmd: 'takedown', key: saved.map.key })).status, 200);
  assert.deepEqual(await list(), []);
  const big = await ask('save', { slug: 'big' }, { send: Buffer.alloc(OWN_MAPS.body + 1) }).then((r) => r.status, () => 413);   // (the socket may be shut before it's read)
  assert.equal(big, 413);
  assert.deepEqual((await (await ask('remove', { key: saved.map.key })).json()).maps, []);
  assert.equal((await (await fetch(`${off}/api/maps/challenge`)).json()).ok, false, 'OWN_MAPS=0');
});
