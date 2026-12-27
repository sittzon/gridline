// Friends (server/friends.js, docs/profile-plan.md step 3) against a real server: a request from the roster and its
// answer, presence and where a friend is, add by name and tag, an invite link opened on a title screen, joining a
// friend's squad, appear offline, block - and a friendship carried to another server by the players' own documents.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { stopServer } from './stop-server.js';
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
    b.act({ op: 'find', tag: 'cy' });   // (the callsign alone: she's the only one)
    assert.deepEqual((await b.until((c) => c.friends.found && c.friends)).found, { ok: true, text: 'Friend request sent to Cy.' });
    await cv.until((c) => c.friends.requests.find((r) => r.pid === kb.pid));
    b.act({ op: 'find', tag: 'Nobody·0000' });
    const no = (await b.until((c) => c.friends.found?.ok === false && c.friends)).found;
    assert.match(no.text, /^No player called Nobody·0000 has been on this server/);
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
    await stopServer(srv.proc);
    const dir2 = mkdtempSync(join(tmpdir(), 'gl-friends-'));
    srv = await startServer({ PROFILES_DIR: join(dir2, 'profiles'), HISTORY_DIR: join(dir2, 'history') });
    try {
      const a2 = open(ka, { name: 'Ada', doc: docA }), b2 = open(kb, { name: 'Bo', doc: docB });
      await a2.until((c) => c.friends?.friends.find((f) => f.pid === kb.pid && f.here));
      await b2.until((c) => c.friends?.friends.find((f) => f.pid === ka.pid && f.here));
    } finally { await stopServer(srv.proc); rmSync(dir2, { recursive: true, force: true }); }
  } finally {
    for (const c of all) try { c.ws.close(); } catch { /* gone */ }
    await stopServer(srv.proc); rmSync(dir, { recursive: true, force: true });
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

test('a party: invited and accepted on the title; its leader goes into a match and the member is sent after them, into their squad', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'gl-party-')), env = { PROFILES_DIR: join(dir, 'profiles'), HISTORY_DIR: join(dir, 'history') };
  const srv = await startServer(env);
  const all = [];
  const open = (...a) => { const c = client(srv.port, ...a); all.push(c); return c; };
  try {
    const ka = newKey(), kb = newKey();
    // friends first (an invite link), both on the title
    const a = open(ka, { name: 'Ada', viewer: true }), b = open(kb, { name: 'Bo', viewer: true });
    await a.until((c) => c.friends); await b.until((c) => c.friends);
    a.act({ op: 'invite' });
    const token = (await a.until((c) => c.friends.invite && c.friends)).invite;
    b.act({ op: 'redeem', token });
    await a.until((c) => c.friends.friends.find((f) => f.pid === kb.pid));
    // the party
    a.act({ op: 'party-invite', pid: kb.pid });
    const inv = await b.until((c) => c.friends.partyInvites?.find((i) => i.from === 'Ada'));
    assert.ok((await a.until((c) => c.friends.party?.pending.length && c.friends)).party.lead, 'Ada leads, Bo invited');
    b.act({ op: 'party-accept', id: inv.id });
    const party = (await a.until((c) => c.friends.party?.members.length === 2 && c.friends)).party;
    assert.deepEqual(party.members.map((m) => [m.name, m.leader]), [['Ada', true], ['Bo', false]]);
    // Ada goes into a match: Bo, on the title, is told to follow her
    const ap = open(ka, { name: 'Ada' });
    await ap.until((c) => c.welcome);
    const follow = (await b.until((c) => c.friends.follow && c.friends)).follow;
    assert.equal(follow.leader, ka.pid);
    // as the page does: join that match with Ada as the friend to join - her side and squad
    const bp = open(kb, { name: 'Bo', withPid: ka.pid });
    const adaSeen = await bp.until((c) => c.friends?.party?.members.find((m) => m.pid === ka.pid && m.here));
    const boSeen = await ap.until((c) => c.friends?.party?.members.find((m) => m.pid === kb.pid && m.here));
    assert.deepEqual([boSeen.team, boSeen.squad], [adaSeen.team, adaSeen.squad]);
    // Bo leaves the party: it ends (Ada alone, no one invited)
    bp.act({ op: 'party-leave' });
    await ap.until((c) => c.friends && !c.friends.party);
  } finally {
    for (const c of all) try { c.ws.close(); } catch { /* gone */ }
    await stopServer(srv.proc); rmSync(dir, { recursive: true, force: true });
  }
});

test('joining a friend whose squad is full of bots: a bot moves to another squad to make room', async () => {
  const { Game } = await import('../server/game.js');
  const { SQUAD_SIZE } = await import('../shared/constants.js');
  const game = new Game({ seed: 7, bots: 12, log: () => {} });
  const sock = () => ({ open: true, send() {}, close() {}, on() {}, off() {} });
  const ka = newKey(), a = game.attach(sock(), '', 'Ada', 'x', '', ka.pid);
  // fill Ada's squad with bots
  for (const q of game.players.values()) if (q.bot && q.team === a.team) { const n = [...game.players.values()].filter((x) => x.team === a.team && x.squad === a.squad).length; if (n < SQUAD_SIZE) game.assignSquad(q, a.team, a.squad); }
  assert.equal([...game.players.values()].filter((x) => x.team === a.team && x.squad === a.squad).length, SQUAD_SIZE, 'full');
  const b = game.attach(sock(), '', 'Bo', 'x', '', newKey().pid, ka.pid);
  assert.deepEqual([b.team, b.squad], [a.team, a.squad], 'Bo in Ada’s squad');
  assert.equal([...game.players.values()].filter((x) => x.team === a.team && x.squad === a.squad).length, SQUAD_SIZE, 'a bot made room');
});

test('presence for the desktop app: a signed request sees its friends on this server; a wrong one is refused; hidden ones stay hidden', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'gl-presence-')), env = { PROFILES_DIR: join(dir, 'profiles'), HISTORY_DIR: join(dir, 'history') };
  const srv = await startServer(env);
  const all = [];
  try {
    const ka = newKey(), kb = newKey(), base = `http://127.0.0.1:${srv.port}`;
    const a = client(srv.port, ka, { name: 'Ada' }), b = client(srv.port, kb, { name: 'Bo', viewer: true }); all.push(a, b);
    await a.until((c) => c.welcome && c.friends); await b.until((c) => c.friends);
    a.act({ op: 'invite' });
    const token = (await a.until((c) => c.friends.invite && c.friends)).invite;
    b.act({ op: 'redeem', token });
    await a.until((c) => c.friends.friends.find((f) => f.pid === kb.pid));
    b.ws.close();
    // Bo's app asks this server, signing as he would at a join
    const ask = async (key, signer = key) => {
      const ch = await (await fetch(`${base}/api/presence/challenge`)).json();
      const sig = Buffer.from(sign(signer.seed, proofMessage(ch.server, ch.nonce))).toString('base64url');
      const r = await fetch(`${base}/api/presence`, { method: 'POST', body: JSON.stringify({ pid: key.pid, nonce: ch.nonce, sig }) });
      return { status: r.status, body: await r.json() };
    };
    const ok = await ask(kb);
    assert.equal(ok.status, 200);
    assert.deepEqual(ok.body.friends.map((f) => [f.name, f.on]), [['Ada', 'play']]);
    assert.equal((await ask(kb, newKey())).status, 403, 'someone else’s signature');
    // a nonce is good once
    const ch = await (await fetch(`${base}/api/presence/challenge`)).json(), sig = Buffer.from(sign(kb.seed, proofMessage(ch.server, ch.nonce))).toString('base64url');
    const once = () => fetch(`${base}/api/presence`, { method: 'POST', body: JSON.stringify({ pid: kb.pid, nonce: ch.nonce, sig }) }).then((r) => r.status);
    assert.deepEqual([await once(), await once()], [200, 403]);
    // Ada appears offline: Bo's app doesn't see her
    a.act({ op: 'hidden', on: true });
    await new Promise((r) => setTimeout(r, 300));
    assert.deepEqual((await ask(kb)).body.friends, []);
  } finally {
    for (const c of all) try { c.ws.close(); } catch { /* gone */ }
    await stopServer(srv.proc); rmSync(dir, { recursive: true, force: true });
  }
});
