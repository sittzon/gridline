// The play history (server/history.js): sessions recorded as humans join and leave, the summary the commanders show,
// and sessions a crash left open closed at their last checkpoint.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHistory, summarize } from '../server/history.js';

const H = 3600000, T0 = Date.UTC(2026, 11, 1, 18, 0);   // 18:00 UTC
const player = (id, name, at, o = {}) => ({ id, name, joinedAt: at, team: 0, kills: 0, deaths: 0, score: 0, bot: null, ...o });
const match = (id, players = []) => ({ id, name: `Match ${id}`, house: id === 1, game: { map: { level: 'map:opus-crossing' }, players: new Map(players.map((p) => [p.id, p])) } });

test('sessions: join, away and back, leave; bots never count', () => {
  const dir = mkdtempSync(join(tmpdir(), 'gl-history-')), clock = { t: T0 };
  try {
    const h = createHistory({ dir, now: () => clock.t, log: () => {} });
    const a = player(1, 'Ada', T0), bot = player(2, 'Bot', T0, { bot: {} }), m = match(1, [a]);
    h.session('join', a, m); h.session('join', bot, m);
    clock.t = T0 + 10 * 60000; h.session('away', a, m);
    clock.t = T0 + 12 * 60000; h.session('back', a, m);
    clock.t = T0 + 30 * 60000; a.kills = 7; a.deaths = 3; a.score = 900; h.session('leave', a, m, 'kicked');
    const lines = readFileSync(join(dir, 'sessions-2026-12.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
    assert.equal(lines.length, 1, 'one session: the bot left none');
    assert.deepEqual([lines[0].name, lines[0].secs, lines[0].away, lines[0].kills, lines[0].why, lines[0].level], ['Ada', 1800, 120, 7, 'kicked', 'map:opus-crossing']);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('a crash: open sessions closed at the last checkpoint at the next start', () => {
  const dir = mkdtempSync(join(tmpdir(), 'gl-history-')), clock = { t: T0 };
  try {
    const h = createHistory({ dir, now: () => clock.t, log: () => {} });
    const b = player(1, 'Bea', T0), m = match(1, [b]);
    h.session('join', b, m);
    clock.t = T0 + 20 * 60000; b.score = 300; h.checkpoint([m]);
    clock.t = T0 + 25 * 60000;   // ... and the process is killed here: no leave, no close
    const h2 = createHistory({ dir, now: () => clock.t + H, log: () => {} });
    const s = h2.sessions(T0 - H);
    assert.equal(s.length, 1);
    assert.deepEqual([s[0].name, s[0].secs, s[0].score, s[0].why], ['Bea', 1200, 300, 'server stopped']);
    h2.close();
    assert.ok(!existsSync(join(dir, 'open.json')));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('summary: totals, the most on at once, days, hours of day, players, the viewer’s time zone', () => {
  const S = [
    { name: 'Ada', start: T0, end: T0 + H, secs: 3600, kills: 5, deaths: 1, score: 500 },
    { name: 'Bea', start: T0 + 0.5 * H, end: T0 + 2 * H, secs: 5400, kills: 2, deaths: 4, score: 200 },
    { name: 'ada', start: T0 + 24 * H, end: T0 + 24.5 * H, secs: 1800, kills: 1, deaths: 1, score: 100 },
    { name: 'Cy', start: T0 + 25 * H, end: T0 + 26 * H, secs: 3600, live: true },
  ];
  const r = summarize(S, { days: 7, now: T0 + 26 * H });
  assert.equal(r.totals.sessions, 4);
  assert.equal(r.totals.players, 3, 'names are one player whatever their case');
  assert.equal(r.totals.hours, 4);
  assert.equal(r.totals.peak, 2); assert.equal(r.totals.peakAt, T0 + 0.5 * H);
  assert.equal(r.totals.online, 1);
  const d1 = r.byDay.find((d) => d.day === '2026-12-01');
  assert.deepEqual([d1.sessions, d1.players, d1.hours, d1.peak], [2, 2, 2.5, 2]);
  assert.equal(r.byHour[18], 2, 'both days\' 18:00-19:00'); assert.equal(r.byHour[19], 2);
  assert.deepEqual(r.players.map((p) => [p.name, p.sessions, p.hours]), [['ada', 2, 1.5], ['Bea', 1, 1.5], ['Cy', 1, 1]], 'by play time, under the name last used');
  // Stockholm in winter is UTC+1: 18:00 UTC is 19:00 there
  const se = summarize(S, { days: 7, now: T0 + 26 * H, tz: 60 });
  assert.equal(se.byHour[19], 2); assert.equal(se.byHour[18], 0);
});
