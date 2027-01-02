// The server's map is the only map: what generateMap built reaches a client bit for bit, the client is sent no world
// until it has it, and what it's then told adds up to the server's world.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { isDeepStrictEqual } from 'node:util';
import { request } from 'node:http';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { Game } from '../server/game.js';
import { liveMap, deformCrater } from '../shared/map.js';
import { createMap, generateMap } from '../shared/mapgen.js';
import { encodeMap, decodeMap } from '../shared/mapfile.js';
import { C, S, E, Writer, Reader, readWelcome, readMapOffer, mapReady, mapPath } from '../shared/protocol.js';
import { PROTOCOL_VERSION } from '../shared/constants.js';

test('map file: every biome round-trips exactly, and the map over it is createMap’s', () => {
  for (const level of [1337, 18, 42, 99, 20]) {
    const data = generateMap(level), bytes = encodeMap(data), back = decodeMap(bytes);
    assert.ok(isDeepStrictEqual(back, data), `${level}: the data`);
    assert.deepEqual(encodeMap(back), bytes, `${level}: the same bytes again`);
    for (const r of back.roads) for (const br of r.bridges) assert.ok(back.bridges.includes(br), `${level}: a road's bridge is the map's own`);
    for (const b of back.boxes) if (b.propObj) assert.ok(back.props.includes(b.propObj), `${level}: a box's prop is the map's own`);
    const a = createMap(level), m = liveMap(back);
    for (const key of Object.keys(data)) if (key === 'frames') assert.deepEqual(m.frames.slice(0, back.frames.length), back.frames);   // (its trenches' and rocks' after them)
      else if (key === 'earthworks') { assert.equal(m.trenches.length, back.earthworks.trenches.length); assert.equal(m.shellHoles.length, back.earthworks.holes.length); }
      else if (key === 'outcrops' || key === 'walls') assert.equal(m[key].length, back[key].length);
      else if (key !== 'boxes' && !(key === 'heights' && back.earthworks)) assert.equal(m[key], back[key], `${level}: liveMap passes ${key} on`);
    // (boxes: the data's own, the same objects, then the showpieces' colliders liveMap adds - an alpine map's dam, a
    // countryside map's power station: worked out from the data alone, shared/dam.js / plant.js - and nothing else)
    back.boxes.forEach((b, i) => assert.equal(m.boxes[i], b, `${level}: liveMap passes box ${i} on`));
    const dugIn = (b) => b.trench !== undefined || b.outcrop !== undefined || b.garden !== undefined, added = m.boxes.slice(back.boxes.length).filter((b) => !dugIn(b));   // (and its trenches', rocks' and garden walls')
    assert.deepEqual(m.boxes.filter((b) => b.garden !== undefined).map((b) => b.id), m.walls.flatMap((w) => w.ids), `${level}: a garden wall's box for every length of it`);
    for (const b of added) assert.ok(b.showpiece && b.ghost && !b.destructible, `${level}: an added box is a showpiece's (the dam's, the power station's)`);
    assert.equal(added.length > 0, !!(m.dam || m.plant || m.refinery), `${level}: boxes added only for a showpiece`);
    for (let x = -a.playBound; x < a.playBound; x += 17) for (let z = -a.playBound; z < a.playBound; z += 17) {
      assert.equal(m.roadDist(x, z), a.roadDist(x, z)); assert.equal(m.pavedDist(x, z), a.pavedDist(x, z)); assert.equal(m.heightAt(x, z), a.heightAt(x, z));
    }
  }
});

test('map file: odd values survive, and what isn’t data is refused', () => {
  const shared = [1.5, -0, 3];
  const v = { a: -0, b: Infinity, c: -Infinity, d: NaN, e: undefined, f: null, g: [true, false], big: 2 ** 53, low: -(2 ** 30) + 1, high: 2 ** 30, tiny: 5e-324,
    h: Float32Array.of(1.25, -0, Infinity, -3e38), s: 'fort ⛰', list: [0, 1, 2, 3, 4, 5, 0.5], none: [], empty: {}, one: shared, two: shared };
  v.self = v;
  const got = decodeMap(encodeMap(v));
  assert.equal(got.self, got); assert.equal(got.one, got.two);
  delete v.self; delete got.self;
  assert.ok(isDeepStrictEqual(got, v));
  for (const bad of [{ f: () => 1 }, { m: new Map() }, { d: new Date() }, { u: new Uint8Array(2) }]) assert.throws(() => encodeMap(bad), /map file/);
  const bytes = encodeMap({ a: [1, 2.5, 'x'] });
  for (const n of [0, 6, 20, bytes.length - 1]) assert.throws(() => decodeMap(bytes.slice(0, n)));
});

class FakeWS extends EventEmitter {
  constructor() { super(); this.open = true; this.bufferedAmount = 0; this.got = []; }
  send(b) { this.got.push(new Uint8Array(b).slice()); }
  close() { this.open = false; }
  terminate() { this.open = false; }
  recv(bytes) { this.emit('message', Buffer.from(bytes), true); }
  types() { return this.got.map((u) => u[0]); }
  last(type) { const u = this.got.filter((m) => m[0] === type).at(-1); if (!u) return null; const r = new Reader(u); r.u8(); return r; }
}
function join(game, viewer = false) {
  const ws = new FakeWS();
  game.handleConnection(ws, 'test');
  ws.recv(new Writer().u8(C.HELLO).u16(PROTOCOL_VERSION).str('').str(viewer ? '' : 'p').u8(viewer ? 1 : 0).bytes());
  return ws;
}
const ticks = (game, n) => { for (let i = 0; i < n; i++) game.update(); };

test('no world until the client has the map; then the welcome and the stream', () => {
  const game = new Game({ seed: 7, bots: 4, log: () => {} });
  const p = join(game), v = join(game, true), player = [...game.players.values()].find((q) => !q.bot);
  p.recv(new Writer().u8(C.SPAWN).u8(255).u8(0).bytes());   // too early
  ticks(game, 150);
  for (const ws of [p, v]) assert.deepEqual(ws.types(), [S.MAP], 'only the offer');
  assert.ok(player.spawnChoice < 0 && !player.alive, 'a spawn before the map is ignored');
  const offer = readMapOffer(p.last(S.MAP));
  assert.deepEqual(offer, { hash: game.mapFile.hash, size: game.mapFile.size });

  p.recv(mapReady('0'.repeat(24)));
  ticks(game, 6);
  assert.deepEqual(p.types(), [S.MAP], 'another map’s hash confirms nothing');

  p.recv(mapReady(offer.hash)); v.recv(mapReady(offer.hash));
  ticks(game, 6);
  for (const ws of [p, v]) {
    assert.equal(ws.types()[1], S.WELCOME, 'the welcome comes first');
    assert.ok(ws.types().includes(S.ROSTER) && ws.types().includes(S.SNAPSHOT));
  }
  p.recv(mapReady(offer.hash));
  assert.equal(p.types().filter((t) => t === S.WELCOME).length, 1, 'confirming twice welcomes once');
});

test('a new round: nothing of it streams until its map is confirmed', () => {
  const game = new Game({ levels: [1337, 18], mapRotation: true, bots: 0, log: () => {} });
  const p = join(game), first = game.mapFile.hash;
  p.recv(mapReady(first));
  ticks(game, 6);
  game.endRound(18); game.resetRound();
  assert.notEqual(game.mapFile.hash, first);
  assert.equal(readMapOffer(p.last(S.MAP)).hash, game.mapFile.hash);
  const n = p.got.length;
  p.recv(mapReady(first));   // a download that finished too late
  ticks(game, 60);
  assert.equal(p.got.length, n, 'silent until then');
  p.recv(mapReady(game.mapFile.hash));
  assert.equal(readWelcome(p.last(S.WELCOME)).level, 18);
  assert.ok(game.maps.files.has(first), 'the last round’s file is still served to a download under way');
});

test('the file is the map before play touched it', () => {
  const game = new Game({ seed: 7, bots: 0, log: () => {} });
  deformCrater(game.map, 10, 10, 5, 2);
  game.map.boxes[0].hp -= 1;
  assert.deepEqual(encodeMap(generateMap(7)), game.maps.files.get(game.mapFile.hash).bytes);
});

test('a crater queued when a client joins is dug once, not twice', () => {
  const game = new Game({ seed: 7, bots: 0, log: () => {}, weather: 'clear' });
  const p = join(game);
  ticks(game, 6 - (game.tick % 3));   // the join's own chat line has gone out: the crater is all that's queued
  let x = 0, z = 0;   // bare ground, where a blast does nothing but dig
  for (let t = 0; t < 3000; t++) {
    x = (t % 60) * 5 - 150; z = Math.floor(t / 60) * 5 - 125;
    if (game.map.heightAt(x, z) > 3 && !game.map.queryBoxes(x - 8, -50, z - 8, x + 8, 120, z + 8, []).length) break;
  }
  const n = game.events.n;
  game.explode(x, game.map.heightAt(x, z), z, 0, 5, 0, 0, 0, -1, 0, [3, 1.2]);
  assert.equal(game.map.craters.length, 1, 'it dug');
  assert.ok(game.events.n > n, 'and the event waits for the next broadcast');
  p.recv(mapReady(game.mapFile.hash));
  ticks(game, 3);

  const mine = liveMap(decodeMap(game.maps.files.get(game.mapFile.hash).bytes));
  for (const [cx, cz, r, d] of readWelcome(p.last(S.WELCOME)).craters) deformCrater(mine, cx, cz, r, d);
  for (const u of p.got) {
    if (u[0] !== S.EVENTS) continue;
    const r = new Reader(u); r.u8(); r.u32();
    if (!r.u16() || r.u8() !== E.EXPLODE) continue;
    r.u8();
    const ex = r.pos(); r.pos();
    const ez = r.pos(), cr = r.u8() / 20, cd = r.u8() / 100;
    if (cr > 0) deformCrater(mine, ex, ez, cr, cd);
  }
  assert.deepEqual(mine.heights, game.map.heights, 'the client’s ground is the server’s');
});

// ---- over HTTP, from the real server
const PORT = 20000 + Math.floor(Math.random() * 1000);
let proc;
before(async () => {
  proc = spawn(process.execPath, ['server/index.js'], { env: { ...process.env, HISTORY: '0', PROFILES: '0', PORT: String(PORT), HOST: '127.0.0.1', DEV: '1', BOTS: '0', LEVEL: '1337', ADMIN_TOKEN: 'maps-test-only-token-0123' }, stdio: ['ignore', 'pipe', 'pipe'] });
  await new Promise((res, rej) => { proc.stdout.on('data', (d) => { if (String(d).includes('listening')) res(); }); proc.on('exit', (c) => rej(new Error(`server exited ${c}`))); });
});
after(() => proc.kill('SIGTERM'));
const get = (path, headers = {}, method = 'GET') => new Promise((res, rej) => {
  const q = request({ host: '127.0.0.1', port: PORT, path, method, headers }, (r) => { const parts = []; r.on('data', (d) => parts.push(d)); r.on('end', () => res({ status: r.statusCode, headers: r.headers, body: Buffer.concat(parts) })); });
  q.on('error', rej); q.end();
});

test('GET /maps/<hash>.glmap: the named bytes, compressed as asked, and nothing else', async () => {
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`);
  ws.binaryType = 'arraybuffer';
  const offer = await new Promise((res) => {
    ws.onmessage = (e) => { const r = new Reader(e.data); if (r.u8() === S.MAP) res(readMapOffer(r)); };
    ws.onopen = () => ws.send(new Writer().u8(C.HELLO).u16(PROTOCOL_VERSION).str('').str('').u8(1).bytes());
  });
  ws.close();
  const path = mapPath(offer.hash);
  for (const [accept, unpack] of [['gzip, deflate, br', brotliDecompressSync], ['gzip', gunzipSync], ['', (b) => b]]) {
    const r = await get(path, { 'accept-encoding': accept });
    assert.equal(r.status, 200);
    assert.match(r.headers['cache-control'], /immutable/);
    assert.equal(r.headers['x-content-type-options'], 'nosniff');
    const raw = unpack(r.body);
    assert.equal(raw.length, offer.size);
    assert.equal(createHash('sha256').update(raw).digest('hex').slice(0, 24), offer.hash);
  }
  assert.equal((await get(path, {}, 'HEAD')).body.length, 0);
  assert.equal((await get(path, {}, 'POST')).status, 405);
  for (const bad of [mapPath('0'.repeat(24)), '/maps/', '/maps/../server/index.js', '/maps/__proto__.glmap', `${path}/x`]) assert.equal((await get(bad)).status, 404, bad);
  const sw = (await get('/sw.js')).body.toString();
  assert.match(sw, /"\/maps\/"/, 'the service worker leaves them to the network');
  assert.match(sw, /\/shared\/mapfile\.js/, 'and precaches their reader');
});

// Every flag has a jeep near it (FLAG_JEEP): a depot's, a forward one or one parked out at the flag
import { FLAG_JEEP } from '../shared/mapgen.js';
test('a jeep at every flag', () => {
  for (const seed of [1337, 4, 11, 19, 44, 58]) {
    const m = generateMap(seed);
    for (const f of m.flags) {
      const d = Math.min(...m.vehicleSpawns.filter((sp) => sp.type === 1).map((sp) => Math.hypot(sp.x - f.x, sp.z - f.z)));
      assert.ok(d < f.outer + FLAG_JEEP.far + 3, `seed ${seed} flag ${f.name}: nearest jeep ${d.toFixed(0)} m`);
    }
  }
});
