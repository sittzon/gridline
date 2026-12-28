// A player-made match's rules (docs/multi-match-plan.md): sent as JSON in C.HELLO's JOIN.CREATE, checked here against
// a closed schema before anything is built, and turned into the Game constructor's options. Anything unknown, out of
// range or not a level this server may play is refused with a reason a player can read.
//
//   public       true | false                      listed on the title (false: private, joined with its code)
//   maps         'rotation' | 'random' | [level keys]  rotation: the house match's rotation (the default); random: a
//                                                  draw from what the server may play; a list: played in turn (a
//                                                  map of a player's own only for its owner in a private match, till it's shared)
//   roundsToWin  1-5                               rounds a team must win to win the match
//   bots         'none' | 'fill' | 0-63            fill: bots in every open place; a number: that many bots
//   botDifficulty 0-100
//   maxPlayers   2-64
//   hour         0-24 (optional)                   the clock at the start
//   weather      a WEATHER_MODES name (optional)
//   mode         'conquest' | 'strike'            strike (docs/strike-plan.md): bombers against a defended base, on
//                                                  STRIKE.size (600 m) maps only - a rotation or random draw keeps to them
import { WEATHER_MODES } from './environment.js';
import { MAX_PLAYERS, DEFAULT_PLAYERS, STRIKE } from '../shared/constants.js';
import { BASE_MAPS, parseLevelKey, isOwnMap } from '../shared/levels.js';

export const RULES_MAX_BYTES = 1024;
export const MAX_MAP_LIST = 12;
const RANDOM_MAPS = 8;   // a random match draws this many levels for its rotation
export const DEFAULT_RULES = { public: true, maps: 'rotation', roundsToWin: 2, bots: 'fill', botDifficulty: 25, maxPlayers: DEFAULT_PLAYERS, mode: 'conquest' };
const KEYS = new Set(['public', 'maps', 'roundsToWin', 'bots', 'botDifficulty', 'maxPlayers', 'hour', 'weather', 'mode']);

const int = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;

// text: the JSON (or an object, from the admin route). levels: { allowed(key), info(key), seedMax, saved: [keys], rotation: [keys] }
// (the house match's view of what this server plays). -> { ok: true, rules } | { ok: false, error }
export function parseRules(text, levels) {
  let raw = text;
  if (typeof text === 'string') {
    if (text.length > RULES_MAX_BYTES) return { ok: false, error: 'Match settings too long' };
    try { raw = text.trim() ? JSON.parse(text) : {}; } catch { return { ok: false, error: 'Match settings unreadable' }; }
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, error: 'Match settings unreadable' };
  for (const k of Object.keys(raw)) if (!KEYS.has(k)) return { ok: false, error: `Unknown match setting: ${String(k).slice(0, 20)}` };
  const r = { ...DEFAULT_RULES, ...raw };
  if (typeof r.public !== 'boolean') return { ok: false, error: 'public: true or false' };
  if (!int(r.roundsToWin, 1, 5)) return { ok: false, error: 'Rounds to win: 1-5' };
  if (!int(r.maxPlayers, 2, MAX_PLAYERS)) return { ok: false, error: `Players: 2-${MAX_PLAYERS}` };
  if (!(r.bots === 'none' || r.bots === 'fill' || int(r.bots, 0, MAX_PLAYERS - 1))) return { ok: false, error: `Bots: none, fill or 0-${MAX_PLAYERS - 1}` };
  if (!int(r.botDifficulty, 0, 100)) return { ok: false, error: 'Bot difficulty: 0-100' };
  if (r.hour !== undefined && !(typeof r.hour === 'number' && r.hour >= 0 && r.hour < 24)) return { ok: false, error: 'Hour: 0-24' };
  if (r.weather !== undefined && !WEATHER_MODES.includes(r.weather)) return { ok: false, error: `Weather: ${WEATHER_MODES.join(', ')}` };
  if (!STRIKE.modes.includes(r.mode)) return { ok: false, error: `Mode: ${STRIKE.modes.join(' or ')}` };
  const fits = r.mode === 'strike' ? (k) => (levels.info(k).size ?? 400) >= STRIKE.size : () => true;   // (strike: the big maps alone)
  if (r.maps === 'rotation') {
    const rot = (levels.rotation || []).filter(fits);
    r.levels = rot.length ? rot : randomLevels(levels, fits);
  } else if (r.maps === 'random') r.levels = randomLevels(levels, fits);
  else if (Array.isArray(r.maps)) {
    if (!r.maps.length || r.maps.length > MAX_MAP_LIST) return { ok: false, error: `Maps: 1-${MAX_MAP_LIST}` };
    r.levels = [];
    for (const m of r.maps) {
      const key = typeof m === 'number' || typeof m === 'string' ? parseLevelKey(m) : null;
      if (key === null || !levels.allowed(key)) return { ok: false, error: `Not a map this server plays: ${String(m).slice(0, 24)}` };
      if (!fits(key)) return { ok: false, error: `Strike is played on ${STRIKE.size} m maps: ${String(m).slice(0, 24)} is smaller` };
      r.levels.push(levels.info(key).key);
    }
  } else return { ok: false, error: 'Maps: rotation, random or a list' };
  if (r.public && r.levels.some(levels.unshared ?? isOwnMap)) return { ok: false, error: 'A map that isn’t shared is played in private matches only' };
  if (!r.levels.length) return { ok: false, error: `No ${STRIKE.size} m maps on this server for strike` };
  return { ok: true, rules: r };
}

// the levels a random match plays: the base maps, the saved maps the server has loaded and seeds within its
// ceiling, shuffled (Math.random: the server's own choice, nothing to agree with a client); fits: which may be played
function randomLevels(levels, fits = () => true) {
  const pool = [...BASE_MAPS.map((l) => l.key), ...levels.saved].filter(fits);
  const seeds = levels.seedMax || 100;
  for (let tries = 0; tries < 1000 && pool.length < RANDOM_MAPS * 3; tries++) {
    const n = 1 + Math.floor(Math.random() * seeds);
    if (!pool.includes(n) && levels.allowed(n) && fits(n)) pool.push(n);
  }
  for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
  return pool.slice(0, RANDOM_MAPS).map((k) => levels.info(k).key);
}

// the bots a match wants at most (the lobby's server-wide bot cap)
export const rulesBots = (r) => (r.bots === 'none' ? 0 : r.bots === 'fill' ? r.maxPlayers : r.bots);

// the Game constructor's options for these rules; base: the server's own (day length, seed ceiling, saved maps)
export function gameOptions(r, base) {
  return {
    level: r.levels[0], levels: r.levels, mapRotation: r.levels.length > 1,
    roundsToWin: r.roundsToWin, waitForStart: true,   // (a match lobby first: the commander starts it)
    maxPlayers: r.maxPlayers, bots: rulesBots(r), botFill: false, botsFixed: typeof r.bots === 'number',
    botDifficulty: r.botDifficulty / 100,
    dayMinutes: base.dayMinutes, startHour: r.hour ?? base.startHour, weather: r.weather ?? 'dynamic',
    seedMax: base.seedMax, savedMaps: base.savedMaps, airdrop: base.airdrop, ferry: base.ferry, mode: r.mode,
  };
}
