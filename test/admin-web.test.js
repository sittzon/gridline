// The web commander's listener (server/admin-web.js): only the admin secret gets in, only from its own page, and the
// commands it sends are the terminal commander's (tools/commander-core.js).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { C, S, Writer, Reader, readMapOffer, mapReady } from '../shared/protocol.js';
import { PROTOCOL_VERSION } from '../shared/constants.js';
import { sessionFor } from '../server/admin-web.js';
import { stopServer } from './stop-server.js';
import { newState, parseCommand, complete, commandBody } from '../tools/commander-core.js';

const PORT = 19000 + Math.floor(Math.random() * 500), ADMIN = PORT + 500;
const ADMIN_TOKEN = randomBytes(24).toString('base64url');
const B = `http://127.0.0.1:${ADMIN}`;
const WEB = { 'Content-Type': 'application/json', 'X-Gridline-Web': '1' };
let proc, cookie;
const HISTORY_DIR = mkdtempSync(join(tmpdir(), 'gl-history-'));

before(async () => {
  proc = spawn(process.execPath, ['server/index.js'], { env: { ...process.env, PORT: String(PORT), ADMIN_PORT: String(ADMIN), HOST: '127.0.0.1', BOTS: '4', ADMIN_TOKEN, DISCOVERY: '0', HISTORY_DIR, PROFILES: '0' }, stdio: ['ignore', 'pipe', 'pipe'] });
  await new Promise((res, rej) => {
    let out = '';
    proc.stdout.on('data', (d) => { out += d; if (out.includes('listening') && out.includes('web commander on')) res(); });
    proc.on('exit', (c) => rej(new Error('server exited ' + c)));
  });
});
after(async () => { await stopServer(proc); rmSync(HISTORY_DIR, { recursive: true, force: true }); });

// an upgrade to /ws on the admin port: its status (101 when let in)
function upgrade(headers) {
  return new Promise((resolve) => {
    const req = http.get(`${B}/ws`, { headers: { Connection: 'Upgrade', Upgrade: 'websocket', 'Sec-WebSocket-Version': '13', 'Sec-WebSocket-Key': randomBytes(16).toString('base64'), ...headers } });
    req.on('upgrade', (res, socket) => { socket.destroy(); resolve(res.statusCode); });
    req.on('response', (res) => { res.resume(); resolve(res.statusCode); });
    req.on('error', () => resolve(0));
  });
}

test('the page and its scripts are served; nothing else without signing in', async () => {
  assert.equal((await fetch(`${B}/`)).status, 200);
  assert.equal((await fetch(`${B}/wc/core.js`)).status, 200);
  const man = await fetch(`${B}/wc/manifest.webmanifest`);   // (installed as an app: its manifest and every icon it names)
  assert.equal(man.status, 200);
  for (const icon of (await man.json()).icons) {
    const r = await fetch(`${B}${icon.src}`);
    assert.equal(r.status, 200, icon.src);
    assert.equal(r.headers.get('content-type'), icon.type, icon.src);
  }
  assert.equal((await fetch(`${B}/shared/protocol.js`)).status, 200);
  assert.equal((await fetch(`${B}/api/stats`)).status, 401);
  assert.equal((await fetch(`${B}/index.html`)).status, 401);   // (the game's own files aren't this port's)
  assert.equal(await upgrade({}), 401);
});

test('signing in wants the secret, the page header and this host', async () => {
  const login = (body, headers = WEB) => fetch(`${B}/login`, { method: 'POST', headers, body: JSON.stringify(body) });
  assert.equal((await login({ token: 'not-the-secret' })).status, 401);
  assert.equal((await login({ token: ADMIN_TOKEN }, { 'Content-Type': 'application/json' })).status, 403);   // no page header
  assert.equal((await login({ token: ADMIN_TOKEN }, { ...WEB, Origin: 'http://evil.example' })).status, 403);
  const r = await login({ token: ADMIN_TOKEN });
  assert.equal(r.status, 200);
  const set = r.headers.get('set-cookie');
  assert.match(set, /HttpOnly/); assert.match(set, /SameSite=Strict/);
  cookie = set.split(';')[0];
  assert.equal(cookie, `gl_cmd=${sessionFor(ADMIN_TOKEN)}`);
});

test('signed in: stats, commands and the viewer socket', async () => {
  const s = await (await fetch(`${B}/api/stats`, { headers: { Cookie: cookie } })).json();
  assert.equal(s.match.id, 1);
  assert.ok(Array.isArray(s.matches));
  const send = (body, headers = { ...WEB, Cookie: cookie }) => fetch(`${B}/api/admin`, { method: 'POST', headers, body: JSON.stringify(body) });
  assert.equal((await send({ cmd: 'weather', mode: 'rain' }, { 'Content-Type': 'application/json', Cookie: cookie })).status, 403);   // no page header
  const r = await send({ cmd: 'weather', mode: 'rain' });
  assert.equal(r.status, 200);
  assert.equal((await r.json()).ok, true);
  assert.equal(await upgrade({ Cookie: cookie }), 101);
  assert.equal(await upgrade({ Cookie: cookie, Origin: 'http://evil.example' }), 401);
  assert.equal(await upgrade({ Cookie: 'gl_cmd=forged' }), 401);
});

test('the game port still keeps admin to loopback with the secret', async () => {
  assert.equal((await fetch(`http://127.0.0.1:${PORT}/api/stats`)).status, 404);
  assert.equal((await fetch(`http://127.0.0.1:${PORT}/api/stats`, { headers: { Cookie: cookie } })).status, 404);
  assert.equal((await fetch(`http://127.0.0.1:${PORT}/api/stats`, { headers: { 'X-Gridline-Admin': ADMIN_TOKEN } })).status, 200);
});

test('commands parse the same for both commanders', () => {
  const st = newState();
  st.roster.set(3, { id: 3, name: 'Viper', team: 0, bot: 1 });
  st.roster.set(4, { id: 4, name: 'Vega', team: 0, bot: 1 });
  assert.deepEqual(parseCommand(st, 'time dusk'), { body: { cmd: 'time', hour: 19 } });
  assert.deepEqual(parseCommand(st, 'time 06:30'), { body: { cmd: 'time', hour: 6.5 } });
  assert.ok(parseCommand(st, 'time 25').say);
  assert.deepEqual(parseCommand(st, 'team viper south'), { body: { cmd: 'team', id: 3, team: 1 } });
  assert.deepEqual(parseCommand(st, 'squad viper baker'), { body: { cmd: 'squad', id: 3, squad: 1 } });
  for (const bad of ['squad', 'squad viper', 'squad viper zulu', 'squad nobody able']) assert.ok(parseCommand(st, bad).say, bad);
  assert.equal(complete(st, 'squad viper ba').line.trim(), 'squad viper baker');
  assert.match(parseCommand(st, 'kick v').say.text, /which one/);
  assert.equal(parseCommand(st, 'reset').confirm.body.cmd, 'reset');
  assert.equal(complete(st, 'wea').line, 'weather ');
  assert.equal(complete(st, 'kick Vip').line, 'kick Viper');
  st.match = { id: 2 };
  assert.deepEqual(commandBody(st, { cmd: 'start' }), { cmd: 'start', match: 2 });
});

test('the history: a player joining shows online, and a kick ends their session', async () => {
  const get = async () => (await fetch(`${B}/api/history?days=1`, { headers: { Cookie: cookie } })).json();
  assert.equal((await fetch(`${B}/api/history`)).status, 401);
  const before = await get();
  assert.equal(before.enabled, true);
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`);
  ws.binaryType = 'arraybuffer';
  let id = -1;
  ws.onmessage = (e) => { const r = new Reader(e.data), t = r.u8(); if (t === S.MAP) ws.send(mapReady(readMapOffer(r).hash)); else if (t === S.WELCOME) id = r.u8(); };
  await new Promise((res) => { ws.onopen = () => { ws.send(new Writer().u8(C.HELLO).u16(PROTOCOL_VERSION).str('').str('Historian').u8(0).bytes()); res(); }; });
  for (let i = 0; i < 50 && id < 0; i++) await new Promise((r) => setTimeout(r, 100));
  assert.ok(id >= 0, 'joined');
  const on = await get();
  assert.equal(on.totals.online, 1);
  assert.equal(on.players.find((p) => p.name === 'Historian')?.live, true);
  const k = await fetch(`${B}/api/admin`, { method: 'POST', headers: { ...WEB, Cookie: cookie }, body: JSON.stringify({ cmd: 'kick', id }) });
  assert.equal(k.status, 200);
  const after = await get();
  assert.equal(after.totals.online, 0);
  const s = after.recent.find((x) => x.name === 'Historian');
  assert.equal(s.why, 'kicked'); assert.ok(!s.live);
  ws.close();
});

test('players’ maps: signed in only, and off where the server keeps no profiles', async () => {
  assert.equal((await fetch(`${B}/api/player-maps`)).status, 401);
  assert.deepEqual(await (await fetch(`${B}/api/player-maps`, { headers: { Cookie: cookie } })).json(), { enabled: false, all: 300, maps: [] });
  const r = await fetch(`${B}/api/admin`, { method: 'POST', headers: { ...WEB, Cookie: cookie }, body: JSON.stringify({ cmd: 'takedown', key: 'map:x~aaaaaaaaaa' }) });
  assert.match((await r.json()).error, /keeps no players’ maps/);
});

test('the profiles: signed in only, and with records off the list is empty', async () => {
  assert.equal((await fetch(`${B}/api/players`)).status, 401);
  const r = await fetch(`${B}/api/players`, { headers: { Cookie: cookie } });
  assert.equal(r.status, 200);
  const d = await r.json();
  assert.equal(d.enabled, false);
  assert.deepEqual(d.players, []);
  const pid = 'A'.repeat(43), w = await (await fetch(`${B}/api/players?pid=${pid}`, { headers: { Cookie: cookie } })).json();   // (the code lookup: where a key's record is)
  assert.deepEqual(w, { pid, now: pid, moved: false, known: false });
  assert.equal((await fetch(`http://127.0.0.1:${PORT}/api/players`)).status, 404);   // (the game's port: loopback and the secret)
  assert.equal((await fetch(`http://127.0.0.1:${PORT}/api/players`, { headers: { 'X-Gridline-Admin': ADMIN_TOKEN } })).status, 200);
});
