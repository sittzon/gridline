// Ranks and leaderboards (docs/profile-plan.md step 4): XP, levels and ranks (shared/ranks.js), the boards
// (server/leaders.js) - the week from the play history, all time from the profiles, sorted and filtered, a lucky
// round topping nothing, a friends board, the asker's own row - and a player's level in the roster (server/lobby.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { xpOf, xpFor, levelOf, rankOf, standing, RANKS } from '../shared/ranks.js';
import { createLeaders, seasonOf } from '../server/leaders.js';
import { createProfiles } from '../server/profiles.js';
import { keyPair } from '../fieldkit/core/ed25519.js';

const pidOf = () => Buffer.from(keyPair().publicKey).toString('base64url');
const H = 3600000, NOW = Date.UTC(2026, 11, 7, 12, 0);

test('XP, levels and ranks agree with each other', () => {
  assert.equal(xpOf({ score: 1000, wins: 2, medals: 3 }), 1000 + 400 + 300);
  for (let l = 1; l < 60; l++) { assert.equal(levelOf(xpFor(l)), l); assert.equal(levelOf(xpFor(l + 1) - 1), l); }
  assert.deepEqual([levelOf(0), levelOf(499), levelOf(500), levelOf(8000), levelOf(40500)], [1, 1, 2, 5, 10]);
  assert.equal(rankOf(1), 'Recruit'); assert.equal(rankOf(9), 'Sergeant'); assert.equal(rankOf(500), 'General');
  for (let i = 1; i < RANKS.length; i++) assert.ok(RANKS[i][0] > RANKS[i - 1][0]);
  const s = standing({ score: 2600 });
  assert.deepEqual([s.level, s.from, s.to], [3, 2000, 4500]); assert.ok(s.into > 0.2 && s.into < 0.3);
  assert.equal(seasonOf(NOW).name, 'Autumn 2026'); assert.equal(seasonOf(NOW).start, Date.UTC(2026, 9, 1));
});

test('leaderboards: the week from the history, sorted, filtered, a minimum for ratios, friends, the asker’s row', () => {
  const [a, b, c, d] = [pidOf(), pidOf(), pidOf(), pidOf()];
  const round = (o) => ({ level: 'map:x', result: 'win', kills: 5, deaths: 2, score: 500, medals: 0, classSecs: [600, 0, 0], secs: 600, joined: NOW - H, left: NOW - H + 600e3, ...o });
  const sessions = [
    { pid: a, name: 'Ada', start: NOW - H, end: NOW - 1, rounds: [round({}), round({}), round({ result: 'loss' }), round({ level: 'map:y' })] },   // 4 rounds, 2000 score
    { pid: b, name: 'Bo', start: NOW - H, end: NOW - 1, rounds: [round({ score: 3000, kills: 30, deaths: 1 })] },                                // one great round
    { pid: c, name: 'Cy', start: NOW - H, end: NOW - 1, rounds: [1, 2, 3].map(() => round({ result: 'loss', score: 100, classSecs: [0, 600, 0] })) },
    { pid: d, name: 'Di', start: NOW - 30 * 24 * H, end: NOW - 29 * 24 * H, rounds: [round({ score: 9000, joined: NOW - 30 * 24 * H, left: NOW - 30 * 24 * H })] },   // a month ago
    { name: 'NoProfile', start: NOW - H, end: NOW - 1, rounds: [round({ score: 99999 })] },
  ];
  const history = { sessions: (from) => sessions.filter((s) => s.end >= from), rounds: () => [{ level: 'map:x', levelName: 'X' }, { level: 'map:y', levelName: 'Y' }] };
  const profiles = { get: () => null, pids: () => [] };
  const board = createLeaders({ history, profiles, now: () => NOW });
  const xp = board({ board: 'week', sort: 'xp', pid: c, limit: 1 });
  assert.deepEqual(xp.rows.map((r) => r.name), ['Bo'], 'by XP: Bo’s round (3000 + 200) beats Ada’s four (2000 + 600)');
  assert.equal(xp.players, 3, 'no one without a profile, nothing from a month ago');
  assert.equal(xp.me?.name, 'Cy', 'the asker’s own row, further down');
  assert.deepEqual(board({ board: 'week', sort: 'kd' }).rows.map((r) => r.name), ['Ada', 'Cy'], 'a ratio: Bo’s single round is under the minimum');
  assert.deepEqual(board({ board: 'week', sort: 'xp', map: 'map:y' }).rows.map((r) => [r.name, r.rounds]), [['Ada', 1]], 'one map');
  assert.deepEqual(board({ board: 'week', sort: 'xp', cls: '1' }).rows.map((r) => r.name), ['Cy'], 'one class (the one played most of a round)');
  assert.deepEqual(board({ board: 'week', sort: 'xp', pids: [c], pid: a }).rows.map((r) => r.name).sort(), ['Ada', 'Cy'], 'friends: those alone, and the asker');
  assert.equal(board({ board: 'season', sort: 'xp' }).rows[0].name, 'Di', 'the season (since 1 October) has Di’s round of a month ago, which the week hasn’t');
  assert.deepEqual(xp.maps.map((m) => m.name), ['X', 'Y']);
});

test('leaderboards: all time from the profiles’ totals; the level a player has in the roster', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'gl-ranks-'));
  try {
    const profiles = createProfiles({ dir, log: () => {} }), a = pidOf(), b = pidOf();
    const r = (score, result) => ({ level: 'map:x', result, kills: 1, deaths: 1, score, medals: 1, classSecs: [60, 0, 0] });
    profiles.record({ pid: a, name: 'Ada', start: NOW - H, end: NOW, secs: 3600, rounds: [r(8000, 'win'), r(2000, 'loss')] });
    profiles.record({ pid: b, name: 'Bo', start: NOW - H, end: NOW, secs: 3600, rounds: [r(100, 'loss')] });
    const board = createLeaders({ history: { sessions: () => [], rounds: () => [] }, profiles, now: () => NOW });
    const all = board({ board: 'all', sort: 'xp' });
    assert.deepEqual(all.rows.map((x) => [x.name, x.xp, x.level]), [['Ada', 10000 + 200 + 200, levelOf(10400)], ['Bo', 200, 1]]);
    // the roster: a player's level from their record, as they join
    const { Lobby } = await import('../server/lobby.js');
    const { Game } = await import('../server/game.js');
    const lobby = new Lobby({ log: () => {}, profiles });
    const game = new Game({ seed: 7, bots: 0, maps: lobby.maps, log: () => {} });
    lobby.add(game, { house: true });
    const sock = { open: true, send() {}, close() {}, on() {}, off() {} };
    const p = game.attach(sock, '', 'Ada', 'x', '', a);
    assert.equal(p.level, levelOf(10400));
    assert.equal(game.attach(sock, '', 'Cy', 'x', '', '').level, 0, 'no profile: no level');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
