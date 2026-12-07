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
const match = (id, players = []) => ({ id, name: `Match ${id}`, house: id === 1, game: { map: { level: 'map:opus-crossing', name: 'Opus Crossing', biome: 'countryside' }, startTickets: 600, tickets: [600, 600], botDifficulty: 0.55, tick: 0, players: new Map(players.map((p) => [p.id, p])) } });
const read = (dir) => readFileSync(join(dir, 'sessions-2026-12.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);

test('sessions: join, away and back, leave; bots never count', () => {
  const dir = mkdtempSync(join(tmpdir(), 'gl-history-')), clock = { t: T0 };
  try {
    const h = createHistory({ dir, now: () => clock.t, log: () => {} });
    const a = player(1, 'Ada', T0), bot = player(2, 'Bot', T0, { bot: {} }), m = match(1, [a]);
    h.session('join', a, m); h.session('join', bot, m);
    clock.t = T0 + 10 * 60000; h.session('away', a, m);
    clock.t = T0 + 12 * 60000; h.session('back', a, m);
    clock.t = T0 + 30 * 60000; a.kills = 7; a.deaths = 3; a.score = 900; h.session('leave', a, m, 'kicked');
    const lines = read(dir);
    assert.equal(lines.length, 1, 'one session: the bot left none');
    assert.deepEqual([lines[0].name, lines[0].secs, lines[0].away, lines[0].why, lines[0].level], ['Ada', 1800, 120, 'kicked', 'map:opus-crossing']);
    assert.equal(lines[0].kills, 0, 'no round in play: nothing counted');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('a crash: open sessions closed at the last checkpoint at the next start', () => {
  const dir = mkdtempSync(join(tmpdir(), 'gl-history-')), clock = { t: T0 };
  try {
    const h = createHistory({ dir, now: () => clock.t, log: () => {} });
    const b = player(1, 'Bea', T0), m = match(1, [b]);
    h.round('start', m); h.session('join', b, m);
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

test('rounds: a session sums its rounds (the game zeroes the scores each round), one round record each', () => {
  const dir = mkdtempSync(join(tmpdir(), 'gl-history-')), clock = { t: T0 };
  try {
    const h = createHistory({ dir, now: () => clock.t, log: () => {} });
    const a = player(1, 'Ada', T0, { cls: 0, medals: 0b101, st: { heads: 2, life: 3, burst: [1], longest: 120.44 } });
    const bot = player(2, 'Bot', T0, { bot: {}, team: 1 }), m = match(1, [a, bot]);
    h.round('start', m);
    h.session('join', a, m);
    clock.t = T0 + 10 * 60000; a.cls = 1; h.session('team', a, m);
    clock.t = T0 + 20 * 60000; a.kills = 9; a.deaths = 2; a.score = 1500; m.game.tickets = [140, 0]; m.game.tick = 15 * 60 * 60;   // (5 of the 20 minutes paused: no ticks)
    h.round('end', m, { winner: 0, tickets: m.game.tickets, why: 'tickets' });
    a.kills = a.deaths = a.score = 0; a.medals = 0; a.st = {};                  // the game's reset for the next round
    clock.t = T0 + 21 * 60000; h.round('start', m);
    clock.t = T0 + 25 * 60000; a.team = 1; h.session('team', a, m);           // moved across
    clock.t = T0 + 30 * 60000; a.kills = 3; a.deaths = 4; a.score = 400; h.session('leave', a, m, 'left');
    clock.t = T0 + 35 * 60000; h.round('start', m);                           // an admin reset: the round set aside
    const lines = read(dir), rounds = lines.filter((l) => l.type === 'round'), [s] = lines.filter((l) => l.type === 'session');
    assert.equal(rounds.length, 2);
    assert.deepEqual([rounds[0].winner, rounds[0].why, rounds[0].counted, rounds[0].secs, rounds[0].tickets, rounds[0].humans, rounds[0].bots, rounds[0].botSkill, rounds[0].players, rounds[0].levelName],
      [0, 'tickets', true, 900, [140, 0], [1, 0], [0, 1], 55, 1, 'Opus Crossing']);
    assert.deepEqual([rounds[1].winner, rounds[1].why, rounds[1].counted, rounds[1].players, rounds[1].bots, rounds[1].tickets], [null, 'reset', false, 1, [0, 1], [140, 0]]);
    assert.deepEqual([s.kills, s.deaths, s.score, s.team], [12, 6, 1900, 1], 'the session sums its rounds; the side it ended on');
    assert.deepEqual(s.rounds.map((r) => [r.round, r.result, r.kills, r.team, r.switches, r.secs]), [[rounds[0].id, 'win', 9, 0, 0, 1200], [rounds[1].id, 'left', 3, 1, 1, 540]]);
    assert.deepEqual(s.rounds[0].classSecs, [600, 600, 0]);
    assert.deepEqual([s.rounds[0].medals, s.rounds[0].st], [2, { heads: 2, longest: 120.4 }], 'medals counted, the working fields left out');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('rounds: a crash closes the open round at its checkpoint; the summary splits maps by side and bot parity', () => {
  const dir = mkdtempSync(join(tmpdir(), 'gl-history-')), clock = { t: T0 };
  try {
    const h = createHistory({ dir, now: () => clock.t, log: () => {} });
    const a = player(1, 'Ada', T0), m = match(1, [a]);
    h.round('start', m); h.session('join', a, m);
    clock.t = T0 + 5 * 60000; a.kills = 4; m.game.tick = 5 * 60 * 60; h.checkpoint([m]);
    const h2 = createHistory({ dir, now: () => clock.t + H, log: () => {} });
    const recs = h2.records(T0 - H), r = recs.find((x) => x.type === 'round'), s = recs.find((x) => x.type === 'session');
    assert.deepEqual([r.why, r.winner, r.secs, r.players], ['server stopped', null, 300, 1]);
    assert.deepEqual([s.kills, s.rounds[0].result], [4, 'unfinished']);
    h2.close();
  } finally { rmSync(dir, { recursive: true, force: true }); }
  const round = (winner, bots, o = {}) => ({ type: 'round', level: 'map:x', levelName: 'X', start: T0, end: T0 + 0.25 * H, secs: 900, winner, why: 'tickets', counted: true, tickets: winner ? [0, 300] : [300, 0], startTickets: 600, humans: [1, 1], bots, ...o });
  const r = summarize([round(0, [7, 6]), round(0, [7, 6]), round(1, [7, 7]), round(1, [7, 7], { why: 'admin', counted: false })], { days: 7, now: T0 + H });
  const [x] = r.maps;
  assert.deepEqual([x.rounds, x.wins, x.other, x.meanMin, x.margin, x.humanShare], [3, [2, 1], 1, 15, 50, 13]);
  assert.deepEqual([x.odd.wins, x.even.wins], [[2, 0], [0, 1]]);
  assert.equal(r.totals.rounds, 4);
});

test('devices: a session keeps what it was played on, described as the telemetry does; the summary sums them', async () => {
  const { cleanDevice, deviceName, deviceForm } = await import('../shared/device.js');
  const { Writer, Reader, readHello, writeJoin, writeLongStr } = await import('../shared/protocol.js');
  const iphone = { ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1', touch: 5, cls: 'phone', standalone: true, gpu: 'Apple GPU', screen: [390, 844], dpr: 3 };
  const ipad = { ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Safari/605.1.15', touch: 5, cls: 'tablet', gpu: 'Apple GPU', screen: [1024, 1366], dpr: 2 };
  assert.equal(deviceName(cleanDevice(JSON.stringify(iphone))), 'iPhone · iOS 26 · Safari (app) · Apple GPU · 390x844@3x');
  assert.equal(deviceName(ipad).split(' · ').slice(0, 2).join(' · '), 'iPad · iPadOS 18.6', 'an iPad that says it is a Mac');
  assert.equal(deviceForm({ ua: ipad.ua, touch: 5 }), 'tablet');
  assert.equal(cleanDevice('not json'), null); assert.equal(cleanDevice('[]'), null);
  assert.equal(cleanDevice(JSON.stringify({ ua: 'x'.repeat(5000), gpu: 7, evil: 1 })).ua.length, 400, 'kept to its fields and sizes');
  // C.HELLO carries it after the join; an old client's hello has none
  const hello = (dev) => { const w = writeJoin(new Writer(64).u16(119).str('').str('Ada').u8(0), null); if (dev != null) writeLongStr(w, dev); return readHello(new Reader(w.bytes())); };
  assert.equal(hello(JSON.stringify(iphone)).device, JSON.stringify(iphone));
  assert.equal(hello(null).device, '');

  const dir = mkdtempSync(join(tmpdir(), 'gl-history-')), clock = { t: T0 };
  try {
    const h = createHistory({ dir, now: () => clock.t, log: () => {} });
    const a = player(1, 'Ada', T0, { device: cleanDevice(iphone) }), b = player(2, 'Bea', T0), m = match(1, [a, b]);
    h.session('join', a, m); h.session('join', b, m);
    clock.t = T0 + H; h.session('leave', a, m); h.session('leave', b, m);
    const [sa, sb] = read(dir);
    assert.deepEqual([sa.device, sa.form], ['iPhone · iOS 26 · Safari (app) · Apple GPU · 390x844@3x', 'phone']);
    assert.deepEqual([sb.device, sb.form], [null, null], 'an older client: not known');
    const r = h.summary({ days: 1 });
    assert.deepEqual(r.forms.map((f) => [f.key, f.sessions, f.hours]), [['phone', 1, 1], ['unknown', 1, 1]]);
    assert.equal(r.devices[0].key, 'iPhone · iOS 26 · Safari (app)');
    assert.equal(r.players.find((p) => p.name === 'Ada').device, sa.device);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('idle: a stint sat through without playing gets no result, and the hours count only what was played', () => {
  const dir = mkdtempSync(join(tmpdir(), 'gl-history-')), clock = { t: T0 };
  try {
    const h = createHistory({ dir, now: () => clock.t, log: () => {} });
    const p = player(1, 'Phone', T0, { playMs: 0 }), m = match(1, [p]);
    h.session('join', p, m);
    h.round('start', m);
    clock.t = T0 + 20 * 60000; p.playMs = 15 * 60000; p.kills = 3;   // played 15 of its 20 minutes
    h.round('end', m, { winner: 0 });
    p.kills = 0; h.round('start', m);   // (the game zeroes the scores each round)
    clock.t = T0 + 40 * 60000;   // the phone put down: nothing played, still connected
    h.round('end', m, { winner: 1 });
    h.round('start', m);
    clock.t = T0 + 60 * 60000;
    h.session('leave', p, m, 'idle');
    const [s] = read(dir).filter((r) => r.type === 'session');
    assert.deepEqual(s.rounds.map((r) => [r.result, r.played]), [['win', 900], ['idle', 0], ['idle', 0]]);
    assert.equal(s.secs, 3600); assert.equal(s.played, 900);
    const r = summarize(read(dir), { days: 7, now: T0 + 2 * H });
    const pl = r.players[0];
    assert.deepEqual([pl.rounds, pl.wins, pl.losses], [1, 1, 0], 'the idle rounds are neither won nor lost');
    assert.equal(r.totals.hours, 0.3, 'its 15 minutes played, not the hour it was connected');
    assert.equal(r.byHour.reduce((a, b) => a + b, 0), 0.3, 'the hours of day are play too');
    assert.equal(summarize([{ name: 'Old', start: T0, end: T0 + H, secs: 3600, away: 600 }], { days: 7, now: T0 + 2 * H }).players[0].secs, 3000, 'a record from before: its length less its time away');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
