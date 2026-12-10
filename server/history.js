// Who played, when and for how long, and how the rounds went: kept on disk for the commanders' History view
// (tools/commander.js `h`, the web commander's History tab) - so an admin can look back over the days: how many
// played, how long, at what hours, who came back, and how each map's rounds end (level balance).
//
// One JSON line per finished record in <dir>/sessions-YYYY-MM.jsonl, of two types:
//   round   - one per round a match played, humans or not: { type, id, match, matchName, house, level, levelName,
//             biome, start, end, secs, winner (0 / 1, 2 a draw, null unfinished), tickets, startTickets, why
//             ('tickets' | 'admin' | 'reset' | 'match ended' | 'server stopped'), counted (won on tickets), humans
//             and bots by team at the end, botSkill (0-100), players (humans who played in it) }
//   session - a human's time in one match (bots and title-screen viewers never count): { type, start, end, secs,
//             away, name, device, form, match, matchName, house, level, team, kills, deaths, score, why, rounds }, where
//             device is what it was played on as the telemetry describes it (shared/device.js deviceName: 'iPhone ·
//             iOS 26 · Safari (app) · Apple GPU · 390x844@3x', from the facts its C.HELLO sent; null from an older
//             client) and form 'phone' | 'tablet' | 'desktop'; rounds
//             are its stints, one per round played in: { round (the round's id), level, joined, left, secs, team,
//             switches, result ('win' | 'loss' | 'draw' | 'left' | 'unfinished'), kills, deaths, score, medals,
//             classSecs [rifleman, medic, engineer], st (the round's stats, newStats in constants.js, zeros left
//             out) }. Its kills / deaths / score are the sums over them: the game zeroes them every round.
// Lines without a type are sessions from before rounds were kept (no `rounds`). Names are the ones players type; no
// addresses or tokens are kept. Sessions and rounds still open are checkpointed to <dir>/open.json every minute, so
// a crash or a killed container loses at most a minute: at the next start they're closed at their last checkpoint.
// Files older than keepDays go. HISTORY_DIR moves it (default history/ in the checkout, a Docker volume), HISTORY=0
// turns it off.
import { readFileSync, readdirSync, appendFileSync, writeFileSync, renameSync, mkdirSync, unlinkSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { TICK_RATE } from '../shared/constants.js';
import { deviceName, deviceForm } from '../shared/device.js';

const MONTH = (t) => new Date(t).toISOString().slice(0, 7);
const DAY = 86400000;
const r1 = (v) => Math.round(v * 10) / 10;
const ST_SKIP = new Set(['burst', 'life']);   // newStats' working fields
const bits = (v) => { let n = 0; for (; v; v &= v - 1) n++; return n; };
const UNFINISHED = new Set(['match ended', 'server stopped']);
// a stint played for less than this (seconds of p.playMs: alive, or doing something - server/game.js IDLE) gets no
// result: a phone left on the deploy screen or in the background sat through rounds and was counted as losing them
export const IDLE_STINT = 30;
// what a session was played for: its `played` (the stints' play time), else (a record from before) its length less away
// a stint that was there but not played (its play time known and short, nothing scored)
const idle = (c) => c.played != null && c.played < IDLE_STINT && !c.kills && !c.deaths && !c.score;
export const playedOf = (s) => (Number.isFinite(s.played) ? s.played : Math.max(0, (s.secs || 0) - (s.away || 0)));

// onFinish(session): every finished session record, written or not (server/profiles.js sums them per profile)
export function createHistory({ dir, enabled = true, log = console.log, keepDays = 400, now = () => Date.now(), onFinish = null } = {}) {
  const open = new Map();     // session key -> the session as it stands (its `cur` stint: the round it's in)
  const rounds = new Map();   // match id -> the round it's playing
  let writable = enabled && !!dir;
  if (writable) {
    try { mkdirSync(dir, { recursive: true }); }
    catch (e) { writable = false; log(`[history] off: can't write ${dir} (${e.code || e.message})`); }
  }
  const append = (rec) => {
    if (rec.type === 'session' && onFinish) try { onFinish(rec); } catch (e) { log(`[history] onFinish failed: ${e.message}`); }
    if (!writable) return;
    try { appendFileSync(join(dir, `sessions-${MONTH(rec.end)}.jsonl`), JSON.stringify(rec) + '\n'); }
    catch (e) { writable = false; log(`[history] off: can't write ${dir} (${e.code || e.message})`); }
  };
  // what a stop left open: closed at the last checkpoint
  if (writable) {
    try {
      const left = JSON.parse(readFileSync(join(dir, 'open.json'), 'utf8'));
      for (const s of left.sessions || []) append(finish(s, left.at, 'server stopped'));
      for (const r of left.rounds || []) append(finishRound(r, left.at, 'server stopped'));
      if (left.sessions?.length) log(`[history] closed ${left.sessions.length} session(s) a stop left open`);
    } catch { /* none */ }
    prune();
  }
  function prune() {
    const cut = MONTH(now() - keepDays * DAY);
    try { for (const f of readdirSync(dir)) { const m = /^sessions-(\d{4}-\d{2})\.jsonl$/.exec(f); if (m && m[1] < cut) unlinkSync(join(dir, f)); } } catch { /* ignore */ }
  }

  const NO_BASE = { kills: 0, deaths: 0, score: 0, medals: 0, st: {} };
  // ---- stints: a session's part of one round
  function openStint(s, p, round, t) {
    round.players.add(s.who);
    s.cur = { round: round.id, level: round.level, joined: t, team: p.team, switches: 0, classSecs: [0, 0, 0], t, cls: p.cls, play0: p.playMs ?? null, kills: 0, deaths: 0, score: 0, medals: 0, st: {},
      base: p.carried || null };   // (a round picked up again after a closed window - Game.restoreKept, p.carried what it brought back - isn't counted twice)
  }
  function touch(c, p, t) {   // the stint's numbers from the player as they stand now
    if (p.team !== c.team) { c.switches++; c.team = p.team; }
    if (c.cls >= 0 && c.cls < 3) c.classSecs[c.cls] += Math.max(0, t - c.t) / 1000;   // (the time since the last look, to the class it had then)
    c.t = t; c.cls = p.cls;
    if (c.play0 != null && p.playMs != null) c.played = Math.max(0, Math.round((p.playMs - c.play0) / 1000));   // (a game that keeps no play time: unknown)
    const b = c.base || NO_BASE;
    c.kills = Math.max(0, (p.kills | 0) - b.kills); c.deaths = Math.max(0, (p.deaths | 0) - b.deaths); c.score = (p.score | 0) - b.score; c.medals = bits((p.medals | 0) & ~b.medals);
    const st = {};
    for (const [k, v0] of Object.entries(p.st || {})) { const v = typeof v0 === 'number' ? v0 - (typeof b.st[k] === 'number' ? b.st[k] : 0) : v0; if (!ST_SKIP.has(k) && typeof v === 'number' && v) st[k] = r1(v); }
    c.st = st;
  }
  function closeStint(s, t, result) {
    const c = s.cur; if (!c) return;
    s.cur = null;
    const { t: _t, cls: _c, play0: _p, base: _b, ...rest } = c;
    s.rounds.push({ ...rest, left: t, secs: Math.round((t - c.joined) / 1000), result: idle(c) ? 'idle' : result, classSecs: c.classSecs.map(Math.round) });
  }
  const resultFor = (team, winner) => (winner === 2 ? 'draw' : winner === team ? 'win' : 'loss');

  function finish(s, end, why) {
    const away = s.away + (s.awaySince ? Math.max(0, end - s.awaySince) : 0);
    const list = s.cur ? [...s.rounds, { ...s.cur, t: undefined, play0: undefined, base: undefined, left: end, secs: Math.round((end - s.cur.joined) / 1000), result: idle(s.cur) ? 'idle' : 'unfinished', classSecs: s.cur.classSecs.map(Math.round) }] : s.rounds;
    const sum = (k) => list.reduce((a, r) => a + (r[k] || 0), 0);
    const last = list[list.length - 1];
    return {
      type: 'session', start: s.start, end, secs: Math.round((end - s.start) / 1000), ...(s.played != null ? { played: s.played } : {}), away: Math.round(away / 1000), name: s.name, pid: s.pid || null, device: s.device ?? null, form: s.form ?? null,
      match: s.match, matchName: s.matchName, house: s.house, level: last?.level ?? s.level, team: last?.team ?? s.team,
      kills: sum('kills'), deaths: sum('deaths'), score: sum('score'), why, rounds: list.map(({ t, cls, ...r }) => r),
    };
  }
  function finishRound(r, end, why, o = {}) {
    return {
      type: 'round', id: r.id, match: r.match, matchName: r.matchName, house: r.house, level: r.level, levelName: r.levelName, biome: r.biome, ...(r.mode ? { mode: r.mode } : {}),
      start: r.start, end, secs: o.played ?? r.played ?? Math.round((end - r.start) / 1000), winner: o.winner ?? null, tickets: o.tickets ?? r.tickets ?? null,
      startTickets: r.startTickets, why, counted: why === 'tickets', humans: o.humans ?? r.humans ?? [0, 0], bots: o.bots ?? r.bots ?? [0, 0],
      botSkill: o.botSkill ?? r.botSkill ?? null, players: Array.isArray(r.players) ? r.players.length : r.players.size,
    };
  }
  const keyOf = (p, match) => `${match.id}:${p.id}:${p.joinedAt}`;
  const device = (s, p) => { if (p.device) { s.device = deviceName(p.device); s.form = deviceForm(p.device); } };
  const update = (s, p, t) => {
    if (p.pid) s.pid = p.pid;   // (a page reloaded under a new profile code: the session is the new key's)
    s.name = p.name; s.team = p.team; device(s, p); if (s.cur) touch(s.cur, p, t);
    if (s.play0 != null && p.playMs != null) s.played = Math.max(0, Math.round((p.playMs - s.play0) / 1000));   // (p.playMs: server/game.js IDLE)
  };
  const counts = (game) => {
    const humans = [0, 0], bots = [0, 0];
    for (const p of game?.players?.values?.() ?? []) (p.bot ? bots : humans)[p.team & 1]++;
    return { humans, bots };
  };
  // the battle as it stands at the round's end: tickets, sides, bot difficulty, and the time played - in the game's
  // ticks, which stop while a match is paused for want of anyone (IDLE_PAUSE), so a round left overnight isn't long
  const standing = (r, game) => ({
    tickets: game?.tickets ? [...game.tickets] : null, botSkill: game?.botDifficulty != null ? Math.round(game.botDifficulty * 100) : null,
    ...(Number.isFinite(game?.tick) && Number.isFinite(r.tick) ? { played: Math.round((game.tick - r.tick) / TICK_RATE) } : {}), ...counts(game),
  });
  // the round a match is in: ended by its 'end', or put aside (a reset, the match closing) unfinished
  function dropRound(match, t, why) {
    const r = rounds.get(match.id); if (!r) return;
    for (const p of match.game?.players?.values?.() ?? []) { const s = !p.bot && open.get(keyOf(p, match)); if (s) update(s, p, t); }   // (their play time as it stands)
    for (const s of open.values()) if (s.match === match.id && s.cur) closeStint(s, t, 'unfinished');
    rounds.delete(match.id);
    append(finishRound(r, t, why, standing(r, match.game)));
  }

  return {
    get enabled() { return writable; },
    // a human joined a match ('join'), dropped (left their grace period running: 'away'), came back ('back'),
    // changed sides ('team'), or is gone ('leave', why: 'left', 'kicked', 'match ended', ...)
    session(kind, p, match, why = 'left') {
      if (p.bot || !match) return;
      const key = keyOf(p, match), t = now();
      let s = open.get(key);
      if (kind === 'join') {
        s = { start: p.joinedAt || t, away: 0, awaySince: 0, match: match.id, matchName: match.name, house: !!match.house, level: match.game?.map?.level ?? null, name: p.name, pid: p.pid || null, device: null, form: null, team: p.team, who: key, rounds: [], cur: null, play0: p.playMs ?? null, played: p.playMs != null ? 0 : null };
        device(s, p);
        open.set(key, s);
        const r = rounds.get(match.id);
        if (r) openStint(s, p, r, t);
        return;
      }
      if (!s) return;
      update(s, p, t);
      if (kind === 'away') s.awaySince = t;
      else if (kind === 'back') { if (s.awaySince) s.away += t - s.awaySince; s.awaySince = 0; }
      else if (kind === 'leave') {
        if (s.cur) closeStint(s, t, UNFINISHED.has(why) ? 'unfinished' : 'left');
        open.delete(key); append(finish(s, t, why));
      }
    },
    // a match's round began ('start'), ended ('end', info: { winner, tickets, why: 'tickets' | 'admin' }), or the
    // match is closing ('close'). A 'start' while one is open puts that one aside unfinished (a reset).
    round(kind, match, info = {}) {
      if (!match) return;
      const t = now(), game = match.game;
      if (kind === 'start') {
        dropRound(match, t, 'reset');
        const r = { id: `${t.toString(36)}-${match.id}`, tick: game?.tick, match: match.id, matchName: match.name, house: !!match.house, level: game?.map?.level ?? null, levelName: game?.map?.name ?? null, biome: game?.map?.biome ?? null, ...(game?.mode === 'strike' ? { mode: 'strike' } : {}), start: t, startTickets: game?.startTickets ?? null, players: new Set() };
        rounds.set(match.id, r);
        for (const p of game?.players?.values?.() ?? []) { const s = !p.bot && open.get(keyOf(p, match)); if (s) { update(s, p, t); openStint(s, p, r, t); } }
        return;
      }
      if (kind === 'close') { dropRound(match, t, 'match ended'); return; }
      if (kind !== 'end') return;
      const r = rounds.get(match.id); if (!r) return;
      const winner = info.winner ?? null;
      for (const p of game?.players?.values?.() ?? []) {
        const s = !p.bot && open.get(keyOf(p, match));
        if (s?.cur) { update(s, p, t); closeStint(s, t, resultFor(s.cur.team, winner)); }
      }
      rounds.delete(match.id);
      append(finishRound(r, t, info.why || 'tickets', { ...standing(r, game), winner, ...(info.tickets ? { tickets: [...info.tickets] } : {}) }));
    },
    // the rounds a player has finished in this session so far (shared/ranks.js: their level as it stands mid-session)
    sessionRounds(p, match) { return p && match ? open.get(keyOf(p, match))?.rounds ?? [] : []; },
    // every minute: the open sessions' and rounds' numbers, and the checkpoint a crash falls back on
    checkpoint(matches = []) {
      const t = now();
      for (const m of matches) {
        for (const p of m.game.players.values()) { const s = !p.bot && open.get(keyOf(p, m)); if (s) update(s, p, t); }
        const r = rounds.get(m.id);
        if (r) Object.assign(r, standing(r, m.game));   // (what a crash's record falls back on)
      }
      if (!writable) return;
      try {
        const f = join(dir, 'open.json');
        const rs = [...rounds.values()].map((r) => ({ ...r, players: [...r.players] }));
        writeFileSync(f + '.tmp', JSON.stringify({ at: t, sessions: [...open.values()], rounds: rs }));
        renameSync(f + '.tmp', f);
      } catch (e) { log(`[history] checkpoint failed (${e.code || e.message})`); }
    },
    close(why = 'server stopped') {
      const t = now();
      for (const s of open.values()) append(finish(s, t, why));
      open.clear();
      for (const r of rounds.values()) append(finishRound(r, t, why));
      rounds.clear();
      try { if (writable && existsSync(join(dir, 'open.json'))) unlinkSync(join(dir, 'open.json')); } catch { /* ignore */ }
    },
    // every record (sessions and rounds) that ends after `from` (ms), and the open ones as they stand (`live`)
    records(from) {
      const out = [];
      if (dir && existsSync(dir)) {
        const first = MONTH(from);
        for (const f of readdirSync(dir).sort()) {
          const m = /^sessions-(\d{4}-\d{2})\.jsonl$/.exec(f);
          if (!m || m[1] < first) continue;
          for (const line of readFileSync(join(dir, f), 'utf8').split('\n')) {
            if (!line) continue;
            try { const s = JSON.parse(line); if (s.end >= from) out.push(s); } catch { /* a torn line */ }
          }
        }
      }
      const t = now();
      for (const s of open.values()) out.push({ ...finish(s, t, null), live: true });
      for (const r of rounds.values()) out.push({ ...finishRound(r, t, null), live: true });
      return out;
    },
    // the sessions alone
    sessions(from) { return this.records(from).filter(isSession); },
    rounds(from) { return this.records(from).filter((r) => r.type === 'round'); },
    summary({ days = 30, tz = 0 } = {}) { return summarize(this.records(now() - days * DAY), { days, now: now(), tz }); },
  };
}

const isSession = (r) => !r.type || r.type === 'session';
// who a session's player is: their profile, else (unverified) their name
const who = (s) => (s.pid ? s.pid : 'name:' + String(s.name || '').toLowerCase());

// The review: totals, day by day, by hour of day, the players, the latest sessions, and the rounds by map. tz: the
// viewer's offset from UTC in minutes (Date's getTimezoneOffset, negated), so days and hours are the viewer's own.
export function summarize(list, { days = 30, now = Date.now(), tz = 0 } = {}) {
  const from = now - days * DAY, off = tz * 60000;
  const local = (t) => new Date(t + off);
  const dayKey = (t) => local(t).toISOString().slice(0, 10);
  // `play`: the seconds played in what's left of the session after `from` (its played share of its length: the time
  // connected but idle - a phone in the background, the deploy screen sat on - isn't play; playedOf)
  const S = list.filter((s) => isSession(s) && s.end >= from).map((s) => {
    const len = Math.max(1, s.end - s.start), start = Math.max(s.start, from), share = Math.min(1, playedOf(s) * 1000 / len);
    return { ...s, start, play: share * (s.end - start) / 1000, share };
  });
  const R = list.filter((r) => r.type === 'round' && r.end >= from);
  // how many were on at once: a sweep over the sessions' starts and ends
  const ev = [];
  for (const s of S) { ev.push([s.start, 1]); ev.push([s.end, -1]); }
  ev.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let on = 0, peak = 0, peakAt = null;
  const dayPeak = {};
  for (const [t, d] of ev) {
    on += d;
    if (on > peak) { peak = on; peakAt = t; }
    const k = dayKey(t); if (on > (dayPeak[k] ?? 0)) dayPeak[k] = on;
  }
  // day by day: sessions started, players, play time (each session's time split over the days it spans), rounds ended
  const byDay = new Map();
  for (let t = now - (days - 1) * DAY; t <= now; t += DAY) byDay.set(dayKey(t), { day: dayKey(t), sessions: 0, names: new Set(), secs: 0, peak: 0, rounds: 0 });
  const hours = Array.from({ length: 24 }, () => 0);   // player-hours by hour of day
  for (const s of S) {
    const d0 = byDay.get(dayKey(s.start)); if (d0) { d0.sessions++; d0.names.add(who(s)); }
    for (let t = s.start; t < s.end;) {
      const L = local(t), hourEnd = t + (3600000 - (L.getUTCMinutes() * 60000 + L.getUTCSeconds() * 1000 + L.getUTCMilliseconds()));
      const e = Math.min(s.end, hourEnd), secs = s.share * (e - t) / 1000;
      hours[L.getUTCHours()] += secs / 3600;
      const d = byDay.get(dayKey(t)); if (d) { d.secs += secs; d.names.add(who(s)); }
      t = e;
    }
  }
  for (const r of R) { if (r.live || r.winner == null) continue; const d = byDay.get(dayKey(r.end)); if (d) d.rounds++; }
  for (const [k, v] of Object.entries(dayPeak)) { const d = byDay.get(k); if (d) d.peak = v; }
  // the players: by profile (a session without one, from before profiles or an old client, by its name: unverified);
  // wins and losses from the rounds they played in
  const players = new Map();
  for (const s of S) {
    const k = who(s), p = players.get(k) ?? { name: s.name, pid: s.pid || null, names: new Set(), device: null, form: null, devices: new Set(), sessions: 0, secs: 0, kills: 0, deaths: 0, score: 0, rounds: 0, wins: 0, losses: 0, draws: 0, first: s.start, last: s.end, live: false };
    p.sessions++; p.secs += s.play; p.kills += s.kills || 0; p.deaths += s.deaths || 0; p.score += s.score || 0;
    for (const r of s.rounds || []) { if (r.result === 'idle') continue; p.rounds++; if (r.result === 'win') p.wins++; else if (r.result === 'loss') p.losses++; else if (r.result === 'draw') p.draws++; }
    if (s.device) p.devices.add(s.device);
    p.names.add(s.name);
    p.first = Math.min(p.first, s.start); if (s.end >= p.last) { p.last = s.end; p.name = s.name; if (s.device) { p.device = s.device; p.form = s.form; } }
    if (s.live) p.live = true;
    players.set(k, p);
  }
  // what they play on: by form (phone, tablet, desktop) and by device (its kind, OS and browser, without the GPU and screen)
  const tallyBy = (keyOf) => {
    const m = new Map();
    for (const s of S) {
      const k = keyOf(s), d = m.get(k) ?? { key: k, sessions: 0, names: new Set(), secs: 0 };
      d.sessions++; d.names.add(who(s)); d.secs += s.play;
      m.set(k, d);
    }
    return [...m.values()].sort((a, b) => b.secs - a.secs).map((d) => ({ key: d.key, sessions: d.sessions, players: d.names.size, hours: r1(d.secs / 3600) }));
  };
  const lens = S.filter((s) => !s.live).map((s) => s.play).sort((a, b) => a - b);
  const total = S.reduce((a, s) => a + s.play, 0);
  const finished = R.filter((r) => !r.live && r.winner != null);
  return {
    days, from, to: now, tz,
    totals: { sessions: S.length, players: players.size, hours: r1(total / 3600), meanMin: S.length ? r1(total / S.length / 60) : 0, medianMin: lens.length ? r1(lens[lens.length >> 1] / 60) : 0, peak, peakAt, online: S.filter((s) => s.live).length, rounds: finished.length },
    byDay: [...byDay.values()].map((d) => ({ day: d.day, sessions: d.sessions, players: d.names.size, hours: r1(d.secs / 3600), peak: d.peak, rounds: d.rounds })),
    byHour: hours.map((h) => r1(h)),
    players: [...players.values()].sort((a, b) => b.secs - a.secs).map((p) => ({ ...p, devices: [...p.devices], names: [...p.names], verified: !!p.pid, hours: r1(p.secs / 3600) })),
    forms: tallyBy((s) => s.form || 'unknown'),
    devices: tallyBy((s) => (s.device ? s.device.split(' · ').slice(0, 3).join(' · ') : 'unknown')),
    recent: S.slice().sort((a, b) => b.end - a.end).slice(0, 40),
    maps: mapsOf(R),
    recentRounds: R.slice().sort((a, b) => b.end - a.end).slice(0, 40),
  };
}

// The rounds by map, for level balance: rounds won on tickets (`counted`) per side, draws, how long, by how much,
// how human the sides were - and the same split by the bots' count even or odd (at an odd count team 0 has a bot more,
// worth 10-20 points of win rate). Rounds the admin ended, reset or left unfinished are counted apart.
export function mapsOf(rounds) {
  const maps = new Map();
  const tally = () => ({ rounds: 0, wins: [0, 0], draws: 0 });
  for (const r of rounds) {
    if (r.live) continue;
    const m = maps.get(r.level) ?? { level: r.level, name: r.levelName, biome: r.biome, ...tally(), other: 0, secs: 0, margin: 0, human: 0, even: tally(), odd: tally(), last: 0 };
    maps.set(r.level, m);
    m.last = Math.max(m.last, r.end); if (r.levelName) m.name = r.levelName;
    if (!r.counted || (r.winner !== 0 && r.winner !== 1)) { m.other++; continue; }
    const par = ((r.bots?.[0] ?? 0) + (r.bots?.[1] ?? 0)) % 2 ? m.odd : m.even;
    for (const t of [m, par]) { t.rounds++; t.wins[r.winner]++; }
    m.secs += r.secs;
    if (r.tickets && r.startTickets) m.margin += Math.max(r.tickets[0], r.tickets[1]) / r.startTickets;
    const h = (r.humans?.[0] ?? 0) + (r.humans?.[1] ?? 0), b = (r.bots?.[0] ?? 0) + (r.bots?.[1] ?? 0);
    if (h + b) m.human += h / (h + b);
  }
  return [...maps.values()].sort((a, b) => b.rounds - a.rounds || b.last - a.last).map((m) => ({
    level: m.level, name: m.name, biome: m.biome, rounds: m.rounds, wins: m.wins, draws: m.draws, other: m.other, last: m.last,
    meanMin: m.rounds ? r1(m.secs / m.rounds / 60) : 0,
    margin: m.rounds ? Math.round(100 * m.margin / m.rounds) : 0,   // the winner's tickets left, % of the start
    humanShare: m.rounds ? Math.round(100 * m.human / m.rounds) : 0,
    even: m.even, odd: m.odd,
  }));
}
