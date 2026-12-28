// Leaderboards (docs/profile-plan.md step 4): each server ranks the players it has seen, and only them - it vouches
// for nothing it didn't see. A board is a window (this week, this season - a calendar quarter, UTC - or all time), a
// sort (XP, score per hour played, win rate, K/D, kills), and optionally one map or one class (the class a player was
// most of a round), and lists the top `limit` players with at least `minRounds` rounds in it (a lucky round tops no
// board), each with their level (shared/ranks.js) and tag, then the asking player's own row if they're further down.
// A friends board is the same for a list of keys the page sends: the player's own friends, which it already knows.
// The week, the season and any board for one map or class are summed from the play history's sessions (server/
// history.js: their rounds, 400 days kept); all time over every map from the profiles' running totals. Boards are
// kept a little while (they're summed from files).
import { xpOf, levelOf, rankOf } from '../shared/ranks.js';
import { isOwnMap } from '../shared/levels.js';
import { tagOf, PID } from './profiles.js';

const DAY = 86400000, KEEP_MS = 30000;
export const BOARDS = ['week', 'season', 'all'], SORTS = ['xp', 'sph', 'win', 'kd', 'kills'];
const MIN_ROUNDS = { week: 3, season: 5, all: 5 };

// the season a time is in: its calendar quarter (UTC)
export function seasonOf(t = Date.now()) {
  const d = new Date(t), q = Math.floor(d.getUTCMonth() / 3), start = Date.UTC(d.getUTCFullYear(), q * 3, 1);
  const names = ['Winter', 'Spring', 'Summer', 'Autumn'];
  return { start, end: Date.UTC(d.getUTCFullYear(), q * 3 + 3, 1), name: `${names[q]} ${d.getUTCFullYear()}` };
}
// the class a round was played as most: classSecs' biggest
const mainClass = (r) => { const c = r.classSecs || [0, 0, 0]; let best = 0; for (let i = 1; i < 3; i++) if ((c[i] || 0) > (c[best] || 0)) best = i; return best; };

export function createLeaders({ history, profiles, now = () => Date.now() }) {
  const cache = new Map();
  const blank = (pid) => ({ pid, name: '', rounds: 0, wins: 0, losses: 0, kills: 0, deaths: 0, score: 0, medals: 0, secs: 0 });

  // per profile: their totals in the window, for the map and class asked for
  function fromHistory(from, map, cls) {
    const by = new Map();
    for (const s of history.sessions(from)) {
      if (!s.pid) continue;
      for (const r of s.rounds || []) {
        if (r.joined && r.joined < from && r.left < from) continue;
        if (isOwnMap(r.level) || (map && String(r.level) !== map)) continue;   // (players' own maps count nowhere)
        if (cls != null && mainClass(r) !== cls) continue;
        const t = by.get(s.pid) ?? blank(s.pid);
        if (!t.name || s.end >= (t.at || 0)) { t.name = s.name; t.at = s.end; }
        t.rounds++; if (r.result === 'win') t.wins++; else if (r.result === 'loss') t.losses++;
        t.kills += r.kills || 0; t.deaths += r.deaths || 0; t.score += r.score || 0; t.medals += r.medals || 0;
        t.secs += r.played ?? r.secs ?? 0;
        by.set(s.pid, t);
      }
    }
    return by;
  }
  function fromRecords() {
    const by = new Map();
    for (const pid of profiles.pids()) {
      const p = profiles.get(pid);
      if (!p || p.movedTo || !p.rounds) continue;
      by.set(pid, { pid, name: p.name || p.doc?.name?.[0] || 'Soldier', rounds: p.rounds, wins: p.wins, losses: p.losses, kills: p.kills, deaths: p.deaths, score: p.score, medals: p.medals, secs: p.secs });
    }
    return by;
  }
  const value = {
    xp: (t) => xpOf(t),
    sph: (t) => (t.secs > 0 ? t.score / (t.secs / 3600) : 0),
    win: (t) => (t.wins + t.losses ? t.wins / (t.wins + t.losses) : 0),
    kd: (t) => (t.deaths ? t.kills / t.deaths : t.kills),
    kills: (t) => t.kills,
  };
  function row(t, i, sort) {
    const lvl = levelOf(xpOf(profiles.get(t.pid) ?? t));
    return {
      place: i + 1, pid: t.pid, name: t.name || 'Soldier', tag: tagOf(t.pid), level: lvl, rank: rankOf(lvl), rounds: t.rounds, wins: t.wins, losses: t.losses,
      kills: t.kills, deaths: t.deaths, score: t.score, hours: Math.round(t.secs / 360) / 10, xp: xpOf(t), value: Math.round(value[sort](t) * 100) / 100,
    };
  }

  // q: { board, sort, map, cls, pid (the asker: their own row), pids (a friends board: these alone), limit }
  return function board(q = {}) {
    const b = BOARDS.includes(q.board) ? q.board : 'week', sort = SORTS.includes(q.sort) ? q.sort : 'xp';
    const map = q.map ? String(q.map).slice(0, 64) : '', cls = [0, 1, 2].includes(Number(q.cls)) && q.cls !== '' && q.cls != null ? Number(q.cls) : null;
    const t = now(), season = seasonOf(t), from = b === 'week' ? t - 7 * DAY : b === 'season' ? season.start : 0;
    const key = JSON.stringify([b, sort, map, cls]);
    let all = cache.get(key);
    if (!all || t - all.at > KEEP_MS) {
      const by = b === 'all' && !map && cls == null ? fromRecords() : fromHistory(from, map, cls);
      const min = ['win', 'kd', 'sph'].includes(sort) ? MIN_ROUNDS[b] : 1;
      const list = [...by.values()].filter((x) => x.rounds >= min).sort((x, y) => value[sort](y) - value[sort](x) || y.rounds - x.rounds);
      // the maps there are rounds of in the window, for the page's choice (their names from the rounds' records)
      const names = new Map();
      for (const r of history.rounds(from)) if (r.level != null && !isOwnMap(r.level) && !names.has(String(r.level))) names.set(String(r.level), r.levelName || String(r.level));
      cache.set(key, all = { at: t, list, maps: [...names].map(([k, name]) => ({ key: k, name })) });
      if (cache.size > 64) cache.delete(cache.keys().next().value);
    }
    const pids = Array.isArray(q.pids) ? new Set(q.pids.filter((x) => PID.test(x)).slice(0, 200)) : null;
    if (pids && q.pid) pids.add(q.pid);
    const list = pids ? all.list.filter((x) => pids.has(x.pid)) : all.list;
    const limit = Math.max(1, Math.min(100, Number(q.limit) || 50));
    const rows = list.slice(0, limit).map((x, i) => row(x, i, sort));
    const mine = q.pid ? list.findIndex((x) => x.pid === q.pid) : -1;
    return {
      board: b, sort, map, cls, season: season.name, from, players: list.length,
      min: ['win', 'kd', 'sph'].includes(sort) ? MIN_ROUNDS[b] : 1, rows,
      me: mine >= limit ? row(list[mine], mine, sort) : null, maps: all.maps,
    };
  };
}
