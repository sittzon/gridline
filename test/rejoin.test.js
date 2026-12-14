// A player who closes their window mid-round and comes back (a new tab: no resume token, but the same profile) picks
// their round up again: score, kills, deaths, medals, side and squad (server/game.js kept / restoreKept); not after a new
// round, and the play history doesn't count what they had twice (server/history.js stint base).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Game } from '../server/game.js';
import { createHistory } from '../server/history.js';

const sock = () => ({ open: true, bufferedAmount: 0, on() {}, terminate() {}, close() {}, send() {} });

test('rejoin: the same profile back in the round has its score again', () => {
  const g = new Game({ seed: 1337, bots: 4, log: () => {}, weather: 'clear' });
  const p = g.attach(sock(), 'tok-1', 'Anna', '127.0.0.1', '', 'pid-anna');
  p.score = 420; p.kills = 7; p.deaths = 3; p.medals = 5; p.st.heads = 2;
  const team = p.team, squad = p.squad;
  g.replaced(p);   // (the new window's profile takes over: server/lobby.js takeOver)
  const q = g.attach(sock(), 'tok-2', 'Anna', '127.0.0.1', '', 'pid-anna');
  assert.notEqual(q, p);
  assert.deepEqual([q.score, q.kills, q.deaths, q.medals, q.st.heads], [420, 7, 3, 5, 2]);
  assert.deepEqual([q.team, q.squad], [team, squad], 'back on their side, in their squad');
  // another profile starts from nothing; a new round forgets
  const r = g.attach(sock(), 'tok-3', 'Bo', '127.0.0.1', '', 'pid-bo');
  assert.equal(r.score, 0);
  g.removePlayer(q);
  g.resetRound();
  const q2 = g.attach(sock(), 'tok-4', 'Anna', '127.0.0.1', '', 'pid-anna');
  assert.equal(q2.score, 0, 'a new round: nothing to pick up');
});

test('rejoin: the play history counts the round once', () => {
  const dir = mkdtempSync(join(tmpdir(), 'gl-rejoin-')), done = [];
  try {
    const h = createHistory({ dir, log: () => {}, onFinish: (rec) => done.push(rec) });
    const g = new Game({ seed: 1337, bots: 0, log: () => {}, weather: 'clear' });
    const m = { id: 1, name: 'm', house: true, game: g };
    g.onSession = (kind, p, why) => h.session(kind, p, m, why);
    h.round('start', m);
    const p = g.attach(sock(), 'a', 'Anna', '127.0.0.1', '', 'pid-anna');
    p.score = 100; p.kills = 2;
    g.replaced(p);
    const q = g.attach(sock(), 'b', 'Anna', '127.0.0.1', '', 'pid-anna');
    assert.equal(q.score, 100);
    q.score = 150; q.kills = 3;
    g.removePlayer(q);
    const mine = done.filter((s) => s.pid === 'pid-anna');
    assert.equal(mine.length, 2, 'two sessions');
    assert.equal(mine.reduce((n, s) => n + s.score, 0), 150, 'the round\'s 150 counted once');
    assert.equal(mine.reduce((n, s) => n + s.kills, 0), 3);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
