// Players' profiles (server/profiles.js, docs/profile-plan.md): the store's records and pruning, and against a real
// server - a profile proving itself at the join, a wrong signature turned away, the same profile from a second place
// taking over, and its record kept across a restart (a redeploy keeps the folder: a Docker volume).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, readFileSync, writeFileSync, existsSync, readdirSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { createProfiles, checkProof } from '../server/profiles.js';
import { C, S, Writer, Reader, readMapOffer, mapReady, writeJoin, writeLongStr, proofMessage } from '../shared/protocol.js';
import { PROTOCOL_VERSION } from '../shared/constants.js';
import { keyPair, sign } from '../fieldkit/core/ed25519.js';

const DAY = 86400000, T0 = Date.UTC(2026, 11, 1, 18, 0);
const b64u = (b) => Buffer.from(b).toString('base64url');
const newKey = () => { const k = keyPair(); return { seed: k.seed, pid: b64u(k.publicKey) }; };
const tmp = () => mkdtempSync(join(tmpdir(), 'gl-profiles-'));

test('a proof holds only for its key, its server and its nonce', () => {
  const k = newKey(), sig = sign(k.seed, proofMessage('srv', 'n1'));
  assert.ok(checkProof(k.pid, 'srv', 'n1', sig));
  assert.ok(!checkProof(k.pid, 'other', 'n1', sig), 'another server');
  assert.ok(!checkProof(k.pid, 'srv', 'n2', sig), 'another nonce');
  assert.ok(!checkProof(newKey().pid, 'srv', 'n1', sig), 'another key');
  assert.ok(!checkProof('not a key', 'srv', 'n1', sig));
});

test('records: totals summed over sessions and their rounds; the server id kept; throwaway profiles pruned', async () => {
  const dir = tmp(), clock = { t: T0 };
  try {
    const p = createProfiles({ dir, now: () => clock.t, log: () => {} });
    const id = p.serverId, a = newKey().pid, b = newKey().pid;
    const round = (result, kills, o = {}) => ({ round: 'r', level: 'map:x', team: 0, result, kills, deaths: 1, score: kills * 100, medals: 1, classSecs: [300, 0, 0], st: { heads: 1, captures: 2 }, ...o });
    p.record({ pid: a, name: 'Ada', start: T0, end: T0 + 3600e3, secs: 3600, device: 'Mac · Chrome', form: 'desktop', rounds: [round('win', 7), round('loss', 3)] });
    p.record({ pid: a, name: 'Ada2', start: T0 + DAY, end: T0 + DAY + 600e3, secs: 600, rounds: [round('left', 1)] });
    p.record({ pid: b, name: 'Bo', start: T0, end: T0 + 60e3, secs: 60, rounds: [] });
    p.record({ name: 'nobody', secs: 100 });   // no profile: nothing kept
    const ra = JSON.parse(readFileSync(join(dir, 'players', a + '.json'), 'utf8'));
    assert.deepEqual([ra.sessions, ra.rounds, ra.wins, ra.losses, ra.left, ra.kills, ra.deaths, ra.score, ra.medals, ra.secs], [2, 3, 1, 1, 1, 11, 3, 1100, 3, 4200]);
    assert.deepEqual([ra.name, Object.keys(ra.names).sort(), ra.classSecs, ra.levels['map:x'], ra.st.heads, ra.st.captures, ra.best.kills, ra.device], ['Ada2', ['Ada', 'Ada2'], [900, 0, 0], 3, 3, 6, 7, 'Mac · Chrome']);
    assert.equal(readdirSync(join(dir, 'players')).length, 2);
    // a redeploy: the same folder, the same server id and records
    const p2 = createProfiles({ dir, now: () => clock.t, log: () => {} });
    assert.equal(p2.serverId, id);
    assert.equal(p2.get(a).sessions, 2);
    // a month on: Bo played a minute and never came back
    clock.t = T0 + 40 * DAY;
    assert.equal(await p2.prune(), 1);
    assert.equal(p2.get(b), null); assert.ok(p2.get(a));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('a folder that can’t be written turns the records off, loudly; an unreadable record is set aside, not overwritten', () => {
  const dir = tmp(), logs = [];
  try {
    writeFileSync(join(dir, 'blocker'), 'x');
    const off = createProfiles({ dir: join(dir, 'blocker', 'sub'), log: (m) => logs.push(m) });
    assert.equal(off.enabled, false); assert.ok(off.serverId);
    assert.ok(logs.some((m) => /OFF/.test(m)));
    const p = createProfiles({ dir, log: () => {} }), a = newKey().pid;
    writeFileSync(join(dir, 'players', a + '.json'), '{ torn');
    p.record({ pid: a, name: 'Ada', start: T0, end: T0 + 60e3, secs: 60, rounds: [] });
    assert.ok(existsSync(join(dir, 'players', a + '.json.bad')));
  } finally { try { chmodSync(dir, 0o700); } catch { /* ignore */ } rmSync(dir, { recursive: true, force: true }); }
});

// ---- against a real server
function startServer(env) {
  const port = 19000 + Math.floor(Math.random() * 1000);
  const proc = spawn(process.execPath, ['server/index.js'], { env: { ...process.env, PORT: String(port), BOTS: '2', DISCOVERY: '0', TELEMETRY: '0', ADMIN_TOKEN: randomBytes(24).toString('base64url'), ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  return new Promise((res, rej) => {
    proc.stdout.on('data', (d) => { if (String(d).includes('listening')) res({ proc, port }); });
    proc.on('exit', (c) => rej(new Error('server exited ' + c)));
  });
}
const stop = (proc) => new Promise((res) => { proc.on('exit', res); proc.kill('SIGTERM'); });

// a player's raw client: its hello carries the profile; it answers the challenge (with a wrong key if told to)
function joinAs(port, key, { name = 'Ada', wrong = false } = {}) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
  ws.binaryType = 'arraybuffer';
  const seen = [];
  ws.onmessage = (e) => {
    const r = new Reader(e.data), type = r.u8();
    if (type === S.CHALLENGE) { const id = r.str(), nonce = r.str(); ws.send(new Writer(72).u8(C.PROVE).raw(sign(wrong ? newKey().seed : key.seed, proofMessage(id, nonce))).bytes()); }
    else if (type === S.MAP) ws.send(mapReady(readMapOffer(r).hash));
    else if (type === S.KICK) seen.push({ type, reason: r.str() });
    else seen.push({ type });
  };
  ws.onopen = () => {
    const w = writeJoin(new Writer(256).u8(C.HELLO).u16(PROTOCOL_VERSION).str('').str(name).u8(0));
    writeLongStr(w, ''); w.str(key.pid);
    ws.send(w.bytes());
  };
  ws.until = async (pred, ms = 5000) => { for (const t = Date.now(); Date.now() - t < ms; await new Promise((r) => setTimeout(r, 25))) { const m = seen.find(pred); if (m) return m; } throw new Error('timed out'); };
  return ws;
}

test('the server: a proven join, a wrong one turned away, one place at a time, a record that outlives a restart', async () => {
  const dir = tmp(), env = { PROFILES_DIR: join(dir, 'profiles'), HISTORY_DIR: join(dir, 'history') };
  let srv = await startServer(env);
  try {
    const key = newKey();
    const a = joinAs(srv.port, key);
    await a.until((m) => m.type === S.WELCOME);
    // a signature from another key: turned away before the match
    const bad = joinAs(srv.port, key, { wrong: true });
    assert.match((await bad.until((m) => m.type === S.KICK)).reason, /profile/);
    // the same profile from a second place: the first is signed out
    const b = joinAs(srv.port, key, { name: 'AdaPhone' });
    await b.until((m) => m.type === S.WELCOME);
    assert.match((await a.until((m) => m.type === S.KICK)).reason, /another device/);
    const status = await (await fetch(`http://127.0.0.1:${srv.port}/api/profile?pid=${key.pid}`)).json();
    assert.equal(status.kept, true);
    // the server stops (a redeploy): the open session is closed into the record
    await stop(srv.proc);
    srv = await startServer(env);
    const after = await (await fetch(`http://127.0.0.1:${srv.port}/api/profile?pid=${key.pid}`)).json();
    assert.equal(after.record.sessions, 2, 'both places’ sessions, kept across the restart');
    assert.equal(after.record.name, 'AdaPhone');
    assert.equal(after.record.captures, 0, 'flags captured, on the card');
    const none = await (await fetch(`http://127.0.0.1:${srv.port}/api/profile?pid=${newKey().pid}`)).json();
    assert.equal(none.record, null);
    for (const ws of [a, bad, b]) try { ws.close(); } catch { /* gone */ }
  } finally { await stop(srv.proc); rmSync(dir, { recursive: true, force: true }); }
});
