// Players who stop playing (server/game.js IDLE): a phone put down or a tab in the background stays connected - the
// browser answers the socket's pings - so what counts is what they do. Their play time (p.playMs, the play history's
// hours) runs only while they're alive or did something lately, and after IDLE.afk of nothing they're taken out.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Game, IDLE } from '../server/game.js';
import { C, S, Writer, Reader, writeInput } from '../shared/protocol.js';
import { TICK_RATE } from '../shared/constants.js';

function setup() {
  const g = new Game({ seed: 1337, bots: 0, log: () => {}, weather: 'clear' });
  const sent = [], ws = { open: true, bufferedAmount: 0, closed: null, on() {}, terminate() {}, close(code) { this.closed = code; }, send(b) { sent.push(b); } };
  const p = g.attach(ws, 'tok', 'tester', '127.0.0.1');
  g.confirmMap(p, g.mapFile.hash);
  const sessions = [];
  g.onSession = (kind, q, why) => sessions.push([kind, why]);
  return { g, p, ws, sent, sessions };
}
const input = (g, p, seq, o = {}) => {
  const w = new Writer(64).u8(1);
  writeInput(w, { seq, buttons: 0, yaw: 0, pitch: 0, mx: 0, mz: 0, weapon: 0, renderTick: g.tick, ...o });
  g.onMessage(p, C.INPUT, new Reader(w.bytes()));
};

test('idle: play time runs while someone plays, not while they sit there', () => {
  const { g, p } = setup();
  assert.equal(g.phase, 0);
  for (let i = 0; i < TICK_RATE * 2; i++) g.update();
  assert.ok(Math.abs(p.playMs - 2000) < 50, `just joined: playing (${p.playMs} ms)`);
  p.lastActive = Date.now() - IDLE.play - 1000;   // a minute and more of nothing, and not deployed
  const before = p.playMs;
  for (let i = 0; i < TICK_RATE; i++) g.update();
  assert.equal(p.playMs, before, 'idle on the deploy screen: no play time');
  input(g, p, 1);
  assert.ok(Date.now() - p.lastActive > IDLE.play, 'a repeated, unchanged input is nobody there');
  input(g, p, 2, { yaw: 0.5 });
  assert.ok(Date.now() - p.lastActive < 1000, 'looking round is someone there');
  p.lastActive = Date.now() - IDLE.play - 1000;
  const w = new Writer(8).u8(0); g.onMessage(p, C.SPAWN, new Reader(w.bytes()));
  assert.ok(Date.now() - p.lastActive < 1000, 'asking to deploy is someone there');
});

test('idle: after IDLE.afk of nothing they are taken out of the match, told why, and their session ends', () => {
  const { g, p, ws, sent, sessions } = setup();
  // (its client still pinging and confirming snapshots, as an idle page in view does: only its activity is old)
  p.lastActive = Date.now() - IDLE.afk + 1000;
  assert.equal(g.dropAway(), 0, 'not yet');
  p.lastActive = Date.now() - IDLE.afk - 1000;
  g.phase = 1;
  assert.equal(g.dropAway(), 0, 'the round-end card does not count');
  g.phase = 0;
  assert.equal(g.dropAway(), 1);
  assert.ok(!g.players.has(p.id), 'out of the match');
  const kick = sent.find((b) => b[0] === S.KICK);
  assert.ok(kick, 'told why'); assert.match(new Reader(kick.subarray(1)).str(), /inactivity/);
  assert.deepEqual(sessions.at(-1), ['leave', 'idle']);
  assert.ok(ws.closed != null, 'its socket closed');
});
