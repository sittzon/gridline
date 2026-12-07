// Friends (server/friends.js, docs/profile-plan.md step 3) against a real server: a request from the roster and its
// answer, presence and where a friend is, add by name and tag, an invite link opened on a title screen, joining a
// friend's squad, appear offline, block - and a friendship carried to another server by the players' own documents.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { C, S, Writer, Reader, readMapOffer, mapReady, writeJoin, writeLongStr, readLongStr, proofMessage } from '../shared/protocol.js';
import { PROTOCOL_VERSION } from '../shared/constants.js';
import { keyPair, sign } from '../fieldkit/core/ed25519.js';

const b64u = (b) => Buffer.from(b).toString('base64url');
const newKey = () => { const k = keyPair(); return { seed: k.seed, pid: b64u(k.publicKey) }; };
const tagOf = (pid) => Buffer.from(pid, 'base64url').subarray(0, 2).toString('hex');

function startServer(env) {
  const port = 20000 + Math.floor(Math.random() * 1000);
  const proc = spawn(process.execPath, ['server/index.js'], { env: { ...process.env, PORT: String(port), BOTS: '4', DISCOVERY: '0', TELEMETRY: '0', ADMIN_TOKEN: randomBytes(24).toString('base64url'), ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  return new Promise((res, rej) => {
    proc.stdout.on('data', (d) => { if (String(d).includes('listening')) res({ proc, port }); });
    proc.on('exit', (c) => rej(new Error('server exited ' + c)));
  });
}
const stop = (proc) => new Promise((res) => { proc.on('exit', res); proc.kill('SIGTERM'); });

// a client with a profile: a player (or a title-screen viewer), its friends as the server last sent them, its document
function client(port, key, { name = 'Ada', viewer = false, withPid = '', doc = null } = {}) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
  ws.binaryType = 'arraybuffer';
  const c = { ws, friends: null, doc: {}, welcome: null, kicked: null, id: -1 };
  ws.onmessage = (e) => {
    const r = new Reader(e.data), type = r.u8();
    if (type === S.CHALLENGE) { const id = r.str(), nonce = r.str(); ws.send(new Writer(72).u8(C.PROVE).raw(sign(key.seed, proofMessage(id, nonce))).bytes()); }
    else if (type === S.MAP) ws.send(mapReady(readMapOffer(r).hash));
    else if (type === S.FRIENDS) c.friends = JSON.parse(readLongStr(r));
    else if (type === S.PROFILE) c.doc = JSON.parse(readLongStr(r));
    else if (type === S.KICK) c.kicked = r.str();
    else if (type === S.WELCOME) { c.welcome = true; c.id = r.u8(); if (doc) ws.send(writeLongStr(new Writer(512).u8(C.PROFILE), JSON.stringify(doc)).bytes()); }
  };
  ws.onopen = () => {
    const w = writeJoin(new Writer(256).u8(C.HELLO).u16(PROTOCOL_VERSION).str('').str(name).u8(viewer ? 1 : 0));
    writeLongStr(w, ''); w.str(key.pid).u8(0).str(withPid);
    ws.send(w.bytes());
  };
  c.act = (op) => ws.send(writeLongStr(new Writer(256).u8(C.FRIEND), JSON.stringify(op)).bytes());
  c.until = async (pred, ms = 6000) => { for (const t = Date.now(); Date.now() - t < ms; await new Promise((r) => setTimeout(r, 25))) { const v = pred(c); if (v) return v; } throw new Error('timed out'); };
  return c;
}

test('friends: request, accept, presence, by tag, invite, a friend’s squad, offline, block, another server', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'gl-friends-')), env = { PROFILES_DIR: join(dir, 'profiles'), HISTORY_DIR: join(dir, 'history') };
  let srv = await startServer(env);
  const all = [];
  const open = (...a) => { const c = client(srv.port, ...a); all.push(c); return c; };
  try {
    const ka = newKey(), kb = newKey(), kc = newKey();
    const a = open(ka, { name: 'Ada' }), b = open(kb, { name: 'Bo' });
    await a.until((c) => c.welcome && c.friends); await b.until((c) => c.welcome && c.friends);
    // the players beside them in the match, to ask
    const bo = await a.until((c) => c.friends.here.find((h) => h.name === 'Bo'));
    assert.equal(bo.tag, tagOf(kb.pid));
    a.act({ op: 'add', id: bo.id });
    assert.match((await a.until((c) => c.friends.note && c.friends)).note, /request sent/i);
    const req = await b.until((c) => c.friends.requests.find((r) => r.pid === ka.pid));
    assert.equal(req.name, 'Ada');
    assert.equal(a.friends.asked[0]?.pid, kb.pid, 'Ada sees her request waiting');
    // accepted: friends, both in this match, and Ada's own document carries Bo
    b.act({ op: 'accept', pid: ka.pid });
    const fa = await a.until((c) => c.friends.friends.find((f) => f.pid === kb.pid && f.here));
    assert.deepEqual([fa.on, fa.name, typeof fa.team, typeof fa.squad], ['play', 'Bo', 'number', 'number']);
    await b.until((c) => c.friends.friends.find((f) => f.pid === ka.pid));
    assert.equal(b.doc.friends?.[0]?.[ka.pid]?.[2], 1, 'Bo’s document has Ada as a friend');
    assert.equal(a.friends.requests.length + b.friends.requests.length, 0);
    // a third player, found by name and tag; an invite link opened on a title screen makes friends at once
    const cv = open(kc, { name: 'Cy', viewer: true });
    await cv.until((c) => c.friends);
    a.act({ op: 'invite' });
    const token = (await a.until((c) => c.friends.invite && c.friends)).invite;
    cv.act({ op: 'redeem', token });
    const fc = await cv.until((c) => c.friends.friends.find((f) => f.pid === ka.pid));
    assert.equal(fc.on, 'play', 'Cy, on the title, sees Ada playing');
    assert.equal((await a.until((c) => c.friends.friends.find((f) => f.pid === kc.pid))).on, 'title', 'and Ada sees Cy on the title screen');
    b.act({ op: 'find', tag: `Cy·${tagOf(kc.pid)}` });
    await cv.until((c) => c.friends.requests.find((r) => r.pid === kb.pid));
    b.act({ op: 'find', tag: 'Nobody·0000' });
    assert.match((await b.until((c) => /No one/.test(c.friends.note || '') && c.friends)).note, /No one called Nobody·0000/);
    // Cy joins with Ada: her side and her squad
    const fa2 = a.friends.friends.find((f) => f.pid === kb.pid);   // (Ada's own side and squad: what Bo is shown of her)
    const adaSeen = b.friends.friends.find((f) => f.pid === ka.pid);
    cv.ws.close();
    const cp = open(kc, { name: 'Cy', withPid: ka.pid });
    const cyHere = await a.until((c) => c.friends.friends.find((f) => f.pid === kc.pid && f.here));
    assert.deepEqual([cyHere.team, cyHere.squad], [adaSeen.team, adaSeen.squad], 'in Ada’s squad');
    assert.ok(fa2);
    // appear offline: Bo stops seeing Ada on
    a.act({ op: 'hidden', on: true });
    await b.until((c) => { const f = c.friends.friends.find((x) => x.pid === ka.pid); return f && !f.on; });
    a.act({ op: 'hidden', on: false });
    await b.until((c) => c.friends.friends.find((x) => x.pid === ka.pid)?.on);
    // block: Cy's request to Bo... Bo blocks Cy; Cy's request is gone from Bo's list and she's listed as blocked
    b.act({ op: 'block', pid: kc.pid });
    await b.until((c) => c.friends.blocked.find((x) => x.pid === kc.pid) && !c.friends.requests.length);
    await cp.until((c) => c.welcome);
    // another server: Ada and Bo bring their documents, and are friends there too
    const docA = a.doc, docB = b.doc;
    for (const c of all) try { c.ws.close(); } catch { /* gone */ }
    await stop(srv.proc);
    const dir2 = mkdtempSync(join(tmpdir(), 'gl-friends-'));
    srv = await startServer({ PROFILES_DIR: join(dir2, 'profiles'), HISTORY_DIR: join(dir2, 'history') });
    try {
      const a2 = open(ka, { name: 'Ada', doc: docA }), b2 = open(kb, { name: 'Bo', doc: docB });
      await a2.until((c) => c.friends?.friends.find((f) => f.pid === kb.pid && f.here));
      await b2.until((c) => c.friends?.friends.find((f) => f.pid === ka.pid && f.here));
    } finally { rmSync(dir2, { recursive: true, force: true }); }
  } finally {
    for (const c of all) try { c.ws.close(); } catch { /* gone */ }
    await stop(srv.proc); rmSync(dir, { recursive: true, force: true });
  }
});

test('joining a friend: a new player and one back within the grace period both land in their squad; a full one, their side', async () => {
  const { Game } = await import('../server/game.js');
  const { SQUAD_SIZE } = await import('../shared/constants.js');
  const game = new Game({ seed: 7, bots: 0, log: () => {} });
  const sock = () => ({ open: true, send() {}, close() {}, on() {}, off() {} });
  const [ka, kb, kc] = [newKey(), newKey(), newKey()];
  const a = game.attach(sock(), '', 'Ada', 'x', '', ka.pid);
  const b = game.attach(sock(), '', 'Bo', 'x', '', kb.pid);
  game.movePlayer(b, 1 - a.team);
  // Bo leaves (Leave match: his place kept for the grace period) and comes back to join Ada
  b.conn = null; b.disconnectedAt = Date.now();
  const b2 = game.attach(sock(), b.token, 'Bo', 'x', '', kb.pid, ka.pid);
  assert.equal(b2, b, 'the same soldier, resumed');
  assert.deepEqual([b.team, b.squad], [a.team, a.squad], 'on her side, in her squad');
  // a new player joining her
  const c = game.attach(sock(), '', 'Cy', 'x', '', kc.pid, ka.pid);
  assert.deepEqual([c.team, c.squad], [a.team, a.squad]);
  // her squad full: the next friend is on her side, in another squad
  for (let i = 0; i < SQUAD_SIZE; i++) { const k = newKey(), q = game.attach(sock(), '', `F${i}`, 'x', '', k.pid, ka.pid); if (i === SQUAD_SIZE - 1) { assert.equal(q.team, a.team); assert.notEqual(q.squad, a.squad); } }
  game.close?.();
});
