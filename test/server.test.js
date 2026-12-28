// Integration tests: boots the real server and talks to it with Node's built-in WebSocket client.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { connect as tcpConnect } from 'node:net';
import { randomBytes } from 'node:crypto';
import { C, S, Writer, Reader, writeInput, readSelf, readMapOffer, mapReady } from '../shared/protocol.js';
import { PROTOCOL_VERSION } from '../shared/constants.js';
import { createPlayerState } from '../shared/sim.js';
import { decodeMap } from '../shared/mapfile.js';

const PORT = 18000 + Math.floor(Math.random() * 1000);
const ADMIN_TOKEN = randomBytes(24).toString('base64url');
let proc;

before(async () => {
  proc = spawn(process.execPath, ['server/index.js'], { env: { ...process.env, HISTORY: '0', PROFILES: '0', PORT: String(PORT), BOTS: '6', ADMIN_TOKEN, CLIENT_IP_HEADER: 'CF-Connecting-IP' }, stdio: ['ignore', 'pipe', 'pipe'] });
  await new Promise((res, rej) => {
    proc.stdout.on('data', (d) => { if (String(d).includes('listening')) res(); });
    proc.on('exit', (c) => rej(new Error('server exited ' + c)));
  });
});
after(() => proc.kill('SIGTERM'));

function connect(token = '', name = 'Tester', flags = 0) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`);
    ws.binaryType = 'arraybuffer';
    const msgs = [];
    const waiters = [];
    ws.onmessage = (e) => {
      const r = new Reader(e.data); const type = r.u8();
      if (type === S.MAP) { ws.send(mapReady(readMapOffer(r).hash)); return; }   // (the map itself: test/maps.test.js)
      const m = { type, r };
      const i = waiters.findIndex((w) => w.type === type);
      if (i >= 0) waiters.splice(i, 1)[0].res(m); else msgs.push(m);
    };
    ws.next = (type, ms = 3000) => {
      const i = msgs.findIndex((m) => m.type === type);
      if (i >= 0) return Promise.resolve(msgs.splice(i, 1)[0]);
      return new Promise((res, rej) => { waiters.push({ type, res }); setTimeout(() => rej(new Error('timeout waiting ' + type)), ms); });
    };
    ws.onopen = () => {
      const w = new Writer(); w.u8(C.HELLO).u16(PROTOCOL_VERSION).str(token).str(name).u8(flags);
      ws.send(w.bytes());
      resolve(ws);
    };
    ws.onerror = reject;
  });
}

test('static files and health endpoint', async () => {
  const h = await (await fetch(`http://127.0.0.1:${PORT}/healthz`)).json();
  assert.equal(h.ok, true);
  const r = await fetch(`http://127.0.0.1:${PORT}/`);
  assert.equal(r.status, 200);
  const sh = await fetch(`http://127.0.0.1:${PORT}/shared/sim.js`);
  assert.equal(sh.status, 200);
  const bad = await fetch(`http://127.0.0.1:${PORT}/../server/index.js`);
  assert.equal(bad.status, 404);
});

test('malformed requests and reset upgrades leave the server up', async () => {
  const upgrade = 'Connection: Upgrade\r\nUpgrade: websocket\r\n';
  for (const [target, headers, reset] of [['//', '', false], ['//', upgrade, false], ['/elsewhere', upgrade, true]]) {
    await new Promise((done) => {
      const s = tcpConnect(PORT, '127.0.0.1', () => s.write(`GET ${target} HTTP/1.1\r\nHost: x\r\n${headers}\r\n`, () => { if (reset) s.resetAndDestroy(); }));
      s.on('data', () => s.destroy()); s.on('error', () => {}); s.on('close', done);
      s.setTimeout(2000, () => s.destroy());
    });
    await new Promise((r) => setTimeout(r, 100));
    assert.equal((await fetch(`http://127.0.0.1:${PORT}/healthz`)).status, 200, `still up after ${target}`);
  }
});

// a raw socket upgrade with these headers: its status line, and the socket left open (it counts against its address)
function upgrade(headers = '') {
  return new Promise((resolve) => {
    const s = tcpConnect(PORT, '127.0.0.1', () => s.write(`GET /ws HTTP/1.1\r\nHost: x\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Key: ${randomBytes(16).toString('base64')}\r\nSec-WebSocket-Version: 13\r\n${headers}\r\n`));
    s.once('data', (d) => resolve({ status: String(d).split('\r\n')[0], s }));
    s.on('error', () => resolve({ status: 'error', s }));
    s.setTimeout(3000, () => { s.destroy(); resolve({ status: 'timeout', s }); });
  });
}

test('behind a proxy that hides the address, the per-address socket limit goes by its header (CLIENT_IP_HEADER)', async () => {
  // every connection arrives from one address, as through OrbStack's port forward; MAX_CONN_PER_IP is 6 by default
  const open = [];
  try {
    for (let i = 1; i <= 8; i++) open.push(await upgrade(`CF-Connecting-IP: 203.0.113.${i}\r\n`));
    assert.deepEqual(open.map((o) => o.status.split(' ')[1]), Array(8).fill('101'), 'eight players, eight addresses');
    const same = [];
    for (let i = 0; i < 7; i++) same.push(await upgrade('CF-Connecting-IP: 198.51.100.4\r\n'));
    open.push(...same);
    assert.deepEqual(same.map((o) => o.status.split(' ')[1]), [...Array(6).fill('101'), '429'], 'one address: six, then refused');
    const junk = await upgrade('CF-Connecting-IP: 198.51.100.4, 203.0.113.9\r\n');   // not one address: the socket's own (loopback)
    open.push(junk);
    assert.equal(junk.status.split(' ')[1], '101');
  } finally { for (const o of open) o.s.destroy(); }
  await new Promise((r) => setTimeout(r, 100));   // (the sockets close: the server's counts come down)
});

test('admin and stats need the secret, whatever the address says', async () => {
  const base = `http://127.0.0.1:${PORT}`, key = (v) => ({ 'X-Gridline-Admin': v });
  const admin = async (headers) => (await fetch(`${base}/api/admin`, { method: 'POST', headers, body: JSON.stringify({ cmd: 'weather', mode: 'dynamic' }) })).status;
  const stats = async (headers) => (await fetch(`${base}/api/stats`, { headers })).status;
  // what a same-host proxy that rewrites Host passes on from anyone: a loopback address, a loopback Host
  for (const headers of [{}, key('1'), key('x'.repeat(ADMIN_TOKEN.length)), key(ADMIN_TOKEN + 'x')]) {
    assert.equal(await admin(headers), 404);
    assert.equal(await stats(headers), 404);
  }
  assert.equal(await admin(key(ADMIN_TOKEN)), 200);
  assert.equal(await stats(key(ADMIN_TOKEN)), 200);
  // the secret alone isn't enough either: not through a proxy that says so, not from a page
  for (const extra of [{ 'X-Forwarded-For': '203.0.113.9' }, { Origin: base }]) {
    assert.equal(await admin({ ...key(ADMIN_TOKEN), ...extra }), 404);
    assert.equal(await stats({ ...key(ADMIN_TOKEN), ...extra }), 404);
  }
});

test('handshake, inputs acked, snapshot self-state, ping', async () => {
  const ws = await connect();
  const wm = await ws.next(S.WELCOME);
  const id = wm.r.u8(); const token = wm.r.str(); const seed = wm.r.u32();
  assert.ok(token.length > 8); assert.equal(seed, 1337);   // (the server's default start: seed 1337, above SEED_MAX but kept)
  // request spawn at HQ, then send inputs
  ws.send(new Writer().u8(C.SPAWN).u8(255).bytes());
  await new Promise((r) => setTimeout(r, 400));
  const w = new Writer(); w.u8(C.INPUT).u8(5);
  for (let i = 1; i <= 5; i++) writeInput(w, { seq: i, buttons: 0, yaw: 0, pitch: 0, mx: 0, mz: 1, weapon: 0, renderTick: 0 });
  ws.send(w.bytes());
  let ack = 0, self = createPlayerState();
  for (let k = 0; k < 10 && ack < 5; k++) {
    const sm = await ws.next(S.SNAPSHOT);
    sm.r.u32(); ack = sm.r.u32(); assert.equal(sm.r.u8(), id);
    readSelf(sm.r, self);
  }
  assert.equal(ack, 5);
  assert.equal(self.alive, 1);
  ws.send(new Writer().u8(C.PING).f64(123.5).u16(0).bytes());
  const pong = await ws.next(S.PONG);
  assert.equal(pong.r.f64(), 123.5);
  assert.ok(pong.r.f64() > 0);

  // session resume with token keeps the same id
  ws.close();
  await new Promise((r) => setTimeout(r, 200));
  const ws2 = await connect(token);
  const wm2 = await ws2.next(S.WELCOME);
  assert.equal(wm2.r.u8(), id);
  ws2.close();
});

test('title-screen viewer gets snapshots but takes no slot and cannot act', async () => {
  const before = await (await fetch(`http://127.0.0.1:${PORT}/api/status`)).json();
  const ws = await connect('', '', 1);
  const wm = await ws.next(S.WELCOME);
  assert.equal(wm.r.u8(), 255);
  ws.send(new Writer().u8(C.SPAWN).u8(255).bytes());   // ignored
  await new Promise((r) => setTimeout(r, 400));
  const sm = await ws.next(S.SNAPSHOT);
  sm.r.u32(); sm.r.u32(); assert.equal(sm.r.u8(), 255);
  const self = createPlayerState(); readSelf(sm.r, self);
  assert.equal(self.alive, 0);
  const now = await (await fetch(`http://127.0.0.1:${PORT}/api/status`)).json();
  assert.equal(now.players, before.players); assert.equal(now.humans, before.humans);
  ws.send(new Writer().u8(C.PING).f64(7).u16(0).bytes());
  assert.equal((await ws.next(S.PONG)).r.f64(), 7);
  ws.close();
});

test('malformed message closes connection', async () => {
  const ws = await connect();
  await ws.next(S.WELCOME);
  const closed = new Promise((r) => { ws.onclose = (e) => r(e.code); });
  ws.send(new Uint8Array([C.INPUT, 200]));
  assert.equal(await closed, 4002);
});

test('version mismatch is rejected with KICK', async () => {
  const ws = await new Promise((resolve) => {
    const s = new WebSocket(`ws://127.0.0.1:${PORT}/ws`); s.binaryType = 'arraybuffer';
    s.onopen = () => { s.send(new Writer().u8(C.HELLO).u16(999).str('').str('x').bytes()); resolve(s); };
  });
  const msg = await new Promise((r) => { ws.onmessage = (e) => r(new Reader(e.data)); });
  assert.equal(msg.u8(), S.KICK);
  assert.match(msg.str(), /out of date/);
});

test('status names the map played now, and its file is that size (public/js/early.js fetches it ahead)', async () => {
  const s = await (await fetch(`http://127.0.0.1:${PORT}/api/status`)).json();
  assert.match(s.map.hash, /^[0-9a-f]+$/);
  const bytes = new Uint8Array(await (await fetch(`http://127.0.0.1:${PORT}/maps/${s.map.hash}.glmap`)).arrayBuffer());
  assert.equal(bytes.length, s.map.size);
});

// what the level editor on a player's page starts from (tools/editor/browser.js), and its own files, which only this build's page asks for
test('the saved maps are given out as they would be played, and nothing else of the folder', async () => {
  const base = `http://127.0.0.1:${PORT}`, get = (path) => fetch(base + path);
  const { levels } = await (await get('/api/matches')).json(), key = levels.find((l) => l.key.startsWith('map:')).key;
  const [a, b] = await Promise.all([1, 2].map(() => get(`/maps/saved/${key.slice(4)}.glmap`)));
  assert.equal(a.status, 200); assert.equal(a.headers.get('cache-control'), 'no-cache'); assert.equal(a.headers.get('x-content-type-options'), 'nosniff');
  const bytes = new Uint8Array(await a.arrayBuffer());
  assert.ok(decodeMap(bytes).flags.length >= 3);
  assert.deepEqual(new Uint8Array(await b.arrayBuffer()), bytes, 'asked for twice at once');
  for (const path of ['/maps/saved/no-such-map.glmap', '/maps/saved/.autosave.glproject', `/maps/saved/${key.slice(4)}.glproject`, '/maps/saved/..%2Fopus-crossing.glmap', '/maps/saved/']) assert.equal((await get(path)).status, 404, path);
  assert.equal((await fetch(`${base}/maps/saved/${key.slice(4)}.glmap`, { method: 'POST' })).status, 405);
  // the editor's page and worker, under this build's address: the server's own entry and the local editor's never
  const build = /name="build" content="([^"]+)"/.exec(await (await get('/')).text())[1];
  for (const path of ['tools/editor/browser.js', 'tools/editor/browser-worker.js', 'tools/editor/trial-worker.js', 'tools/editor/client.js', 'tools/graphics.css', 'server/game.js', 'shared/mapgen.js']) assert.equal((await get(`/@${build}/${path}`)).status, 200, path);
  for (const path of ['server/index.js', 'server/admin-token.js', 'server/profiles.js', 'tools/editor/server.js', 'tools/editor/disk.js']) assert.equal((await get(`/@${build}/${path}`)).status, 404, path);
});
