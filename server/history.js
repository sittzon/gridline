// Who played, when and for how long: a play session per human per match (bots and title-screen viewers never count),
// kept on disk for the commanders' History view (tools/commander.js `h`, the web commander's History tab) - so an
// admin can look back over the days: how many played, how long, at what hours, who came back.
//
// One JSON line per finished session in <dir>/sessions-YYYY-MM.jsonl: { start, end, secs, away, name, match,
// matchName, house, level, team, kills, deaths, score, why }. Names are the ones players type; no addresses or tokens
// are kept. Sessions still open are checkpointed to <dir>/open.json every minute, so a crash or a killed container
// loses at most a minute: at the next start they're closed at their last checkpoint. Files older than keepDays go.
// HISTORY_DIR moves it (default history/ in the checkout, a Docker volume), HISTORY=0 turns it off.
import { readFileSync, readdirSync, appendFileSync, writeFileSync, renameSync, mkdirSync, unlinkSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const MONTH = (t) => new Date(t).toISOString().slice(0, 7);
const DAY = 86400000;
const r1 = (v) => Math.round(v * 10) / 10;

export function createHistory({ dir, enabled = true, log = console.log, keepDays = 400, now = () => Date.now() } = {}) {
  const open = new Map();   // key -> the session as it stands
  let writable = enabled && !!dir;
  if (writable) {
    try { mkdirSync(dir, { recursive: true }); }
    catch (e) { writable = false; log(`[history] off: can't write ${dir} (${e.code || e.message})`); }
  }
  const append = (rec) => {
    if (!writable) return;
    try { appendFileSync(join(dir, `sessions-${MONTH(rec.end)}.jsonl`), JSON.stringify(rec) + '\n'); }
    catch (e) { writable = false; log(`[history] off: can't write ${dir} (${e.code || e.message})`); }
  };
  // sessions left open by a crash: closed at their last checkpoint
  if (writable) {
    try {
      const left = JSON.parse(readFileSync(join(dir, 'open.json'), 'utf8'));
      for (const s of left.sessions || []) append(finish(s, left.at, 'server stopped'));
      if (left.sessions?.length) log(`[history] closed ${left.sessions.length} session(s) a stop left open`);
    } catch { /* none */ }
    prune();
  }
  function prune() {
    const cut = MONTH(now() - keepDays * DAY);
    try { for (const f of readdirSync(dir)) { const m = /^sessions-(\d{4}-\d{2})\.jsonl$/.exec(f); if (m && m[1] < cut) unlinkSync(join(dir, f)); } } catch { /* ignore */ }
  }
  function finish(s, end, why) {
    const away = s.away + (s.awaySince ? Math.max(0, end - s.awaySince) : 0);
    return { start: s.start, end, secs: Math.round((end - s.start) / 1000), away: Math.round(away / 1000), name: s.name, match: s.match, matchName: s.matchName, house: s.house, level: s.level, team: s.team, kills: s.kills, deaths: s.deaths, score: s.score, why };
  }
  const keyOf = (p, match) => `${match.id}:${p.id}:${p.joinedAt}`;
  const update = (s, p, game) => { s.name = p.name; s.team = p.team; s.kills = p.kills; s.deaths = p.deaths; s.score = p.score; s.level = game?.map?.level ?? s.level; };

  return {
    get enabled() { return writable; },
    // a human joined a match ('join'), dropped (left their grace period running: 'away'), came back ('back'), or
    // is gone ('leave', why: 'left', 'kicked', 'match ended', ...)
    session(kind, p, match, why = 'left') {
      if (p.bot || !match) return;
      const key = keyOf(p, match), t = now();
      let s = open.get(key);
      if (kind === 'join') {
        open.set(key, { start: p.joinedAt || t, away: 0, awaySince: 0, match: match.id, matchName: match.name, house: !!match.house, level: match.game?.map?.level ?? null, name: p.name, team: p.team, kills: 0, deaths: 0, score: 0 });
        return;
      }
      if (!s) return;
      update(s, p, match.game);
      if (kind === 'away') s.awaySince = t;
      else if (kind === 'back') { if (s.awaySince) s.away += t - s.awaySince; s.awaySince = 0; }
      else if (kind === 'leave') { open.delete(key); append(finish(s, t, why)); }
    },
    // every minute: the open sessions' scores, and the checkpoint a crash falls back on
    checkpoint(matches = []) {
      for (const m of matches) for (const p of m.game.players.values()) { const s = !p.bot && open.get(keyOf(p, m)); if (s) update(s, p, m.game); }
      if (!writable) return;
      try { const f = join(dir, 'open.json'); writeFileSync(f + '.tmp', JSON.stringify({ at: now(), sessions: [...open.values()] })); renameSync(f + '.tmp', f); }
      catch (e) { log(`[history] checkpoint failed (${e.code || e.message})`); }
    },
    close(why = 'server stopped') {
      const t = now();
      for (const s of open.values()) append(finish(s, t, why));
      open.clear();
      try { if (writable && existsSync(join(dir, 'open.json'))) unlinkSync(join(dir, 'open.json')); } catch { /* ignore */ }
    },
    // the finished sessions that end after `from` (ms), and the open ones as they stand
    sessions(from) {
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
      return out;
    },
    summary({ days = 30, tz = 0 } = {}) { return summarize(this.sessions(now() - days * DAY), { days, now: now(), tz }); },
  };
}

// The review: totals, day by day, by hour of day, the players, the latest sessions. tz: the viewer's offset from UTC
// in minutes (Date's getTimezoneOffset, negated), so days and hours are the viewer's own.
export function summarize(list, { days = 30, now = Date.now(), tz = 0 } = {}) {
  const from = now - days * DAY, off = tz * 60000;
  const local = (t) => new Date(t + off);
  const dayKey = (t) => local(t).toISOString().slice(0, 10);
  const S = list.filter((s) => s.end >= from).map((s) => ({ ...s, start: Math.max(s.start, from) }));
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
  // day by day: sessions started, players, play time (each session's time split over the days it spans)
  const byDay = new Map();
  for (let t = now - (days - 1) * DAY; t <= now; t += DAY) byDay.set(dayKey(t), { day: dayKey(t), sessions: 0, names: new Set(), secs: 0, peak: 0 });
  const hours = Array.from({ length: 24 }, () => 0);   // player-hours by hour of day
  for (const s of S) {
    const d0 = byDay.get(dayKey(s.start)); if (d0) { d0.sessions++; d0.names.add(s.name.toLowerCase()); }
    for (let t = s.start; t < s.end;) {
      const L = local(t), hourEnd = t + (3600000 - (L.getUTCMinutes() * 60000 + L.getUTCSeconds() * 1000 + L.getUTCMilliseconds()));
      const e = Math.min(s.end, hourEnd), secs = (e - t) / 1000;
      hours[L.getUTCHours()] += secs / 3600;
      const d = byDay.get(dayKey(t)); if (d) { d.secs += secs; d.names.add(s.name.toLowerCase()); }
      t = e;
    }
  }
  for (const [k, v] of Object.entries(dayPeak)) { const d = byDay.get(k); if (d) d.peak = v; }
  // the players: by name
  const players = new Map();
  for (const s of S) {
    const k = s.name.toLowerCase(), p = players.get(k) ?? { name: s.name, sessions: 0, secs: 0, kills: 0, deaths: 0, score: 0, first: s.start, last: s.end, live: false };
    p.sessions++; p.secs += s.secs; p.kills += s.kills || 0; p.deaths += s.deaths || 0; p.score += s.score || 0;
    p.first = Math.min(p.first, s.start); if (s.end >= p.last) { p.last = s.end; p.name = s.name; }
    if (s.live) p.live = true;
    players.set(k, p);
  }
  const lens = S.filter((s) => !s.live).map((s) => s.secs).sort((a, b) => a - b);
  const total = S.reduce((a, s) => a + s.secs, 0);
  return {
    days, from, to: now, tz,
    totals: { sessions: S.length, players: players.size, hours: r1(total / 3600), meanMin: S.length ? r1(total / S.length / 60) : 0, medianMin: lens.length ? r1(lens[lens.length >> 1] / 60) : 0, peak, peakAt, online: S.filter((s) => s.live).length },
    byDay: [...byDay.values()].map((d) => ({ day: d.day, sessions: d.sessions, players: d.names.size, hours: r1(d.secs / 3600), peak: d.peak })),
    byHour: hours.map((h) => r1(h)),
    players: [...players.values()].sort((a, b) => b.secs - a.secs).map((p) => ({ ...p, hours: r1(p.secs / 3600) })),
    recent: S.slice().sort((a, b) => b.end - a.end).slice(0, 40),
  };
}
