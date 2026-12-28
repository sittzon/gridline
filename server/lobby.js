// The matches this server runs (docs/multi-match-plan.md). Each match is a Game of its own (server/game.js): its map,
// players, bots, events, chat and rosters are its alone, and nothing on the wire names a match once a client is in
// one. What they share lives here: one store of map files (server/maps.js: the /maps/ route serves any match's file,
// and a level two matches play is built once), the fixed-step loop (update: every match, each on its own so one
// match's error doesn't stop the others) and the sockets (handleConnection reads C.HELLO and puts the socket in the
// match it asks for: shared/protocol.js JOIN).
//
// House matches are the server's own: made from the env vars, owned by nobody, always public. The first is never
// ended, and another is started whenever every house match is full, so there is always an open public battle; one
// beyond the first ends once it has had no humans for a while. Player-made matches (JOIN.CREATE, server/rules.js) are
// public or private (joined with a 4-character code, never listed) and end once nobody has been in them for a while.
//
// Limits (caps): matches running, humans across all matches, the bots every match wants added up, map builds under
// way at once; per address, one player-made match open and a few made in a while, and a few wrong codes a minute.
import { randomInt, randomBytes } from 'node:crypto';
import { checkProof, checkMove, PID } from './profiles.js';
import { Friends } from './friends.js';
import { xpOf, levelOf, rankOf } from '../shared/ranks.js';
import { MapFiles } from './maps.js';
import { savedMapsIn, readSavedMapOffThread, savedMapStamp } from './library.js';
import { Game, sanitizeName } from './game.js';
import { parseRules, gameOptions, rulesBots } from './rules.js';
import { C, S, Writer, Reader, readHello, writeLongStr, JOIN, MATCH_FLAG, writeMatchRules } from '../shared/protocol.js';
import { PROTOCOL_VERSION, TEAM_NAMES } from '../shared/constants.js';
import { levelDefinition, parseLevelKey, isSavedMap, isOwnMap, levelLabel } from '../shared/levels.js';
import { strikeLevel } from './strike.js';

const RULE_KEYS = ['public', 'maps', 'roundsToWin', 'bots', 'botDifficulty', 'maxPlayers', 'mode'];   // what the commander may change in the match lobby
// the match lobby's chat line for a change of rules ("[CMD] set ...")
function ruleWords(raw, r, g) {
  const name = (k) => { try { return levelLabel(k); } catch { return String(k); } };
  const out = [];
  if ('public' in raw) out.push(r.public ? 'public' : 'private');
  if ('maps' in raw) out.push(r.maps === 'rotation' ? `the default rotation, first ${g.map.name}` : r.maps === 'random' ? `random maps, first ${g.map.name}` : `maps ${r.levels.map(name).join(', ')}`);
  if ('roundsToWin' in raw) out.push(`${r.roundsToWin} round${r.roundsToWin > 1 ? 's' : ''} to win`);
  if ('bots' in raw) out.push(r.bots === 'fill' ? 'bots in every open place' : r.bots === 'none' ? 'no bots' : `${r.bots} bots`);
  if ('botDifficulty' in raw) out.push(`bot skill ${r.botDifficulty}%`);
  if ('maxPlayers' in raw) out.push(`${r.maxPlayers} players`);
  if ('mode' in raw) out.push(r.mode === 'strike' ? 'strike: bombers against a defended base' : 'conquest');
  return `set the match: ${out.join(' · ')}`;
}

const FAULTS = { limit: 5, window: 10000 };   // a (non-house) match whose update throws this often in this many ms is ended
export const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';   // no 0/O, 1/I/L: read out and typed without mistakes
export const DEFAULT_CAPS = {
  matches: 8,          // matches running, house matches included
  humans: 128,         // humans across every match
  bots: 128,           // what every match's bot target adds up to (bots are the server's CPU)
  builds: 2,           // matches being made (a map build each) at once
  emptyMs: 120000,     // a player-made match (or a house match beyond the first) with no humans this long ends
  perIp: 1,            // player-made matches open per address
  createsPerIp: 3, createWindow: 600000,   // matches made per address in this many ms
  ownCreates: 20,      // ... and on maps of the player's own (nothing to generate, and a map being made is tried often)
  codeFails: 10, codeWindow: 60000, codeBlock: 600000,   // wrong codes per address a minute, then refused this long
};
const SWEEP_TICKS = 60;

export class Lobby {
  // idleMs: a match nobody has been connected to (no player's socket, no viewer) for this long stops being stepped until
  // someone connects - bots, clock and weather wait where they were - so an empty server idles (0: always stepped)
  constructor({ maps = new MapFiles(), log = console.log, caps = {}, house = null, mapsDir = null, idleMs = 0, history = null, profiles = null, ownMaps = null } = {}) {
    this.idleMs = idleMs;
    this.history = history;   // play sessions on disk (server/history.js): each match's humans joining and leaving
    this.profiles = profiles;   // players' profiles (server/profiles.js): this server's id, which a profile's proof is bound to
    this.serverId = profiles?.serverId ?? randomBytes(12).toString('base64url');
    this.friends = profiles ? new Friends({ lobby: this, profiles, log }) : null;   // who's whose friend, and where they are (server/friends.js)
    this.ownMaps = ownMaps;   // players' own maps (server/own-maps.js): a private match may be made on one by its owner
    this.mapsDir = mapsDir;   // saved maps (maps/<slug>.glmap) a match may be made on: any there, read when chosen
    this.maps = maps;
    this.log = log;
    this.caps = { ...DEFAULT_CAPS, ...caps };
    this.houseOptions = house;   // the Game options a house match is made from (another is started when they're full)
    this.matches = new Map();    // id -> match (see add)
    this.nextId = 1;
    this.bytesEnded = 0;         // what ended matches sent, so the total never goes back
    this.building = 0;           // matches being made
    this.houseStarting = false;
    this.ticks = 0;
    this.created = new Map();    // address -> times it made a match
    this.codeFails = new Map();  // address -> times of wrong codes; blocked: address -> until
    this.blocked = new Map();
  }

  // a running Game as a match of this lobby (it must use the lobby's map store)
  add(game, { house = false, isPublic = true, code = null, rules = null, name = null, ip = null, maker = null } = {}) {
    if (game.maps !== this.maps) throw new Error('a match plays from the lobby’s map store');
    const id = this.nextId++;
    if (!isPublic && !code) code = this.newCode();
    const houses = [...this.matches.values()].filter((m) => m.house).length;
    const match = {
      id, game, house, public: house || isPublic, code: house || isPublic ? null : code, rules,
      name: name || (house ? (houses ? `Open battle ${houses + 1}` : 'Open battle') : `Match ${id}`),
      ip, maker, created: Date.now(), faults: [], emptySince: 0,
    };
    this.matches.set(id, match);
    game.onSession = (kind, p, why) => this.history?.session(kind, p, match, why);
    game.onRound = (kind, info) => { this.history?.round(kind, match, info); if (kind === 'end') this.levels(match, true); };
    game.levelOf = (p) => this.levelOf(p, match);
    game.onProfileDoc = (p, json) => { this.profiles?.saveDoc(p.pid, json); this.friends?.push(new Set([p.pid])); };
    game.onFriend = (p, json) => this.friends?.op(p, match, json);
    game.onMoved = (p) => this.friends?.moved(p.pid);   // (a player's own switch of side or squad: a party follows its leader's)
    if (game.started && game.phase === 0) this.history?.round('start', match);   // (its first round is under way already)
    game.onMatchOver = (w) => this.end(match, `${TEAM_NAMES[w]} won the match ${game.series[w]}–${game.series[1 - w]}`);   // after the match-won card: everyone back to the title
    if (!house) {   // a player-made match has a match commander (server/commands.js): the lobby's part of their commands
      game.commandable = true;
      game.matchHooks = {
        setPublic: (on) => { if (on && game.levels.some((k) => this.unshared(k))) return false; match.public = on; if (!on && !match.code) match.code = this.newCode(); if (on) match.code = null; this.announce(match); return match.code; },
        newCode: () => { if (match.public) return null; match.code = this.newCode(); this.announce(match); return match.code; },
        end: (reason) => this.end(match, reason),
        setRules: (c, by) => this.setRules(match, c, by),
      };
    }
    return match;
  }

  // a new match: its first map built in a worker first, so starting it doesn't stall the matches already playing
  // (the Game constructor then only decodes it). options are the Game constructor's.
  async create(options = {}, meta = {}) {
    const first = options.level ?? options.levels?.[0] ?? options.seed ?? 1337;
    if (!isSavedMap(parseLevelKey(first))) {   // (a saved map is a file already: nothing to build)
      let level = null;
      try { level = levelDefinition(first); } catch { /* the constructor says what's wrong with it */ }
      if (level) await this.maps.prepare(options.mode === 'strike' ? strikeLevel(level, 1) : level);
    }
    return this.add(new Game({ ...options, log: options.log ?? this.log, maps: this.maps }), meta);
  }

  // a player-made match from its rules (JSON text, or an object from the admin route). ip: who asked (null: the
  // admin, outside the per-address limits). -> { ok, match } | { ok: false, error }
  async createFromRules(text, { ip = null, name = '', pid = '' } = {}) {
    const house = this.house;
    if (!house) return { ok: false, error: 'The server has no battle running' };
    const loaded = await this.loadSavedFor(text, { pid, admin: ip === null });   // (saved maps chosen: read and checked off the loop first)
    if (!loaded.ok) return loaded;
    const parsed = parseRules(text, this.levelView(loaded.own));
    if (!parsed.ok) return parsed;
    const r = parsed.rules, now = Date.now(), c = this.caps, own = r.levels.some(isOwnMap);
    // one they made before and everybody has left is over (it would stand two minutes first); one others still play goes on, and doesn't
    // stand in the way of another try of a map they're making
    if (ip !== null) for (const m of [...this.matches.values()]) if (m.ip === ip && m.maker === pid && ![...m.game.players.values()].some((p) => !p.bot && p.conn)) this.end(m, 'Its maker made another match');
    if (this.matches.size + this.building >= c.matches) return { ok: false, error: 'The server runs as many matches as it can: join one' };
    if (this.building >= c.builds) return { ok: false, error: 'The server is busy making matches: try again in a moment' };
    if (this.botsWanted() + rulesBots(r) > c.bots) return { ok: false, error: 'Too many bots on the server: try fewer, or none' };
    if (ip !== null) {
      if ([...this.matches.values()].filter((m) => m.ip === ip).length >= c.perIp + (own ? 1 : 0)) return { ok: false, error: 'You already have a match open' };
      const of = own ? `${ip} own` : ip, times = (this.created.get(of) || []).filter((t) => now - t < c.createWindow);
      if (times.length >= (own ? c.ownCreates : c.createsPerIp)) return { ok: false, error: 'Too many matches made: try again later' };
      times.push(now); this.created.set(of, times);
    }
    const who = sanitizeName(name);
    this.building++;
    try {
      const base = this.houseOptions ?? { seedMax: house.game.seedMax, savedMaps: house.game.savedMaps, dayMinutes: 24, startHour: 15.5 };
      const match = await this.create(gameOptions(r, base), {
        isPublic: r.public, rules: r, ip, maker: pid, name: who ? `${who}’s match` : null,
      });
      this.log(`[lobby] match #${match.id} made${ip ? ` by ${who || 'Soldier'} (${ip})` : ' by the admin'}: ${match.public ? 'public' : 'private'}, ${r.levels.length} map${r.levels.length > 1 ? 's' : ''}, bots ${r.bots}`);
      return { ok: true, match };
    } catch (e) {
      return { ok: false, error: `Match not made: ${e.message}` };
    } finally { this.building--; }
  }

  // the match lobby (phase 2, no countdown yet): its commander changes the match's rules (C.CMD rules, server/commands.js).
  // c: any of public, maps, roundsToWin, bots, botDifficulty, maxPlayers; the rest stay as they are. Checked as a new
  // match's are (parseRules, the server's bot cap); a new first map is built in a worker before it's played, as at
  // create. -> Promise of { ok, msg, say } | { ok: false, error }
  async setRules(match, c, by = null) {
    const g = match.game, waiting = () => g.phase === 2 && !(g.phaseTimer > 0);
    if (!waiting()) return { ok: false, error: 'The match has started: its settings stay as they are' };
    if (match.ruling) return { ok: false, error: 'Still changing the last setting' };
    const cur = match.rules, raw = {};
    for (const k of RULE_KEYS) if (c[k] !== undefined) raw[k] = c[k];
    if (!Object.keys(raw).length) return { ok: false, error: 'Nothing to change' };
    const merged = { public: match.public, maps: cur.maps, roundsToWin: cur.roundsToWin, bots: cur.bots, botDifficulty: Math.round(g.botDifficulty * 100), maxPlayers: cur.maxPlayers, mode: cur.mode ?? 'conquest', ...raw };
    // a map its player hasn't shared goes with a private match: chosen while the match is public, it's private from then on
    if (match.public && raw.public === undefined && Array.isArray(merged.maps) && merged.maps.some((k) => this.unshared(parseLevelKey(k)))) merged.public = raw.public = false;
    if (cur.hour !== undefined) merged.hour = cur.hour;
    if (cur.weather !== undefined) merged.weather = cur.weather;
    match.ruling = true; g.rulesBusy = true;   // (START waits: commands.js - pressed while its new map was built, the countdown had begun and the old map played)
    try {
      const loaded = await this.loadSavedFor(merged, { pid: by?.pid, had: g.levels });   // (saved maps chosen: read and checked off the loop first)
      if (!loaded.ok) return loaded;
      const parsed = parseRules(merged, this.levelView(loaded.own));
      if (!parsed.ok) return parsed;
      const r = parsed.rules, newMode = r.mode !== (cur.mode ?? 'conquest'), newMaps = newMode || JSON.stringify(r.maps) !== JSON.stringify(cur.maps);   // (another mode: strike keeps to the big maps, so the rotation is drawn again)
      if (!newMaps) r.levels = cur.levels;   // (random again: the same draw)
      if (r.maxPlayers < g.humans()) return { ok: false, error: `${g.humans()} players are in already` };
      if (this.botsWanted() - g.botTarget + rulesBots(r) > this.caps.bots) return { ok: false, error: 'Too many bots on the server: try fewer, or none' };
      const first = r.levels[0];
      if (newMaps && (first !== g.map.level || newMode) && !isSavedMap(parseLevelKey(first))) {   // the new first map built off the loop (a strike map: the base laid out on it)
        let level = null;
        try { level = g.levelFor(first, 1, r.mode); } catch { /* loadMap says what's wrong with it */ }
        if (level) await this.maps.prepare(level);
        if (!waiting() || !this.matches.has(match.id)) return { ok: false, error: 'The match has started: its settings stay as they are' };
      }
      // apply
      if (r.public !== match.public) { match.public = r.public; match.code = r.public ? null : (match.code || this.newCode()); }
      g.roundsToWin = r.roundsToWin;
      g.maxPlayers = r.maxPlayers;
      g.botsBase = rulesBots(r); g.botFill = false; g.botsFixed = typeof r.bots === 'number';
      g.botTarget = g.levelBots();
      if (r.botDifficulty / 100 !== g.botDifficulty) g.setBotDifficulty(r.botDifficulty / 100);
      if (newMode) { g.mode = r.mode; g.startStrike(); }
      if (newMaps) {
        g.levels = r.levels; g.mapRotation = r.levels.length > 1;
        if (first !== g.map.level || newMode) g.endRound(first);   // (another mode: its own map, the base laid out or not)   // (the match lobby: the new map at once, still waiting)
        else g.levelIndex = 0;
      }
      match.rules = r;
      this.announce(match);
      this.log(`[lobby] match #${match.id} settings: ${match.public ? 'public' : 'private'}, ${r.levels.length} map${r.levels.length > 1 ? 's' : ''}, ${r.roundsToWin} to win, bots ${r.bots} at ${r.botDifficulty}%, ${r.maxPlayers} players`);
      return { ok: true, msg: 'match settings changed', say: ruleWords(raw, r, g) };
    } finally { match.ruling = false; g.rulesBusy = false; }
  }

  // the saved maps a new match's rules name, read and checked in a worker (library.js) unless read already and the file
  // is unchanged, into the server's saved maps (one Map, shared by every match): then parseRules accepts them
  // pid: who asks: a player's own map is read for its owner, for anybody once it's shared, for the admin, or where the match has it already
  // (had: its levels). own: those
  async loadSavedFor(text, { pid = '', had = [], admin = false } = {}) {
    const own = new Set();
    if (!this.mapsDir && !this.ownMaps) return { ok: true, own };
    let raw = text;
    if (typeof text === 'string') { try { raw = JSON.parse(text); } catch { return { ok: true, own }; } }   // (parseRules says what's wrong)
    const keys = Array.isArray(raw?.maps) ? raw.maps.map((m) => (typeof m === 'string' || typeof m === 'number' ? parseLevelKey(m) : null)).filter((k) => isSavedMap(k)) : [];
    if (!keys.length) return { ok: true, own };
    const there = new Set(this.mapsDir ? savedMapsIn(this.mapsDir).map((m) => m.key).filter((k) => !isOwnMap(k)) : []), saved = this.house.game.savedMaps;
    for (const key of new Set(keys)) {
      if (isOwnMap(key)) {
        const may = this.ownMaps?.has(key) && (admin || this.ownMaps.isShared(key) || this.ownMaps.owns(pid, key));
        if (!may && !had.includes(key)) continue;   // (parseRules refuses it, as one that isn't there)
        own.add(key);
        if (!may) continue;   // (the match's already: played on as it is)
      } else if (!there.has(key)) continue;   // (not a file there: parseRules refuses it, unless loaded at start)
      const dir = isOwnMap(key) ? this.ownMaps.dir : this.mapsDir;
      const known = saved.get(key);
      if (known && (!known.stamp || known.stamp === savedMapStamp(key, dir))) { known.asked = Date.now(); continue; }
      try { saved.set(key, { ...await readSavedMapOffThread(key, { dir }), asked: Date.now() }); this.log(`[maps] ${key} read for a new match`); }
      catch (e) { return { ok: false, error: e.message.replace(dir, 'maps') }; }
    }
    return { ok: true, own };
  }

  // a player's map others don't get to see: played in private matches alone
  unshared(key) { return isOwnMap(key) && !this.ownMaps?.isShared(key); }
  // players' maps the admin has taken down or deleted (server/own-maps.js command): the matches on them end - but for a private one of their
  // owner's, unless the map is gone altogether (all). -> how many
  dropMaps(keys, all = false) {
    const on = [...this.matches.values()].filter((m) => keys.some((k) => (m.game.map.level === k || m.game.levels.includes(k)) && (all || m.public || !this.ownMaps.owns(m.maker, k))));
    for (const m of on) this.end(m, 'The map was taken down');
    return on.length;
  }

  // the players' own maps no match plays on any more, let go of (~2 MB each); one just asked for is about to be
  dropOwn(now) {
    const saved = this.house?.game.savedMaps, used = new Set();
    if (!saved) return;
    for (const { game } of this.matches.values()) for (const k of [game.map.level, ...game.levels]) used.add(k);
    for (const [k, m] of saved) if (isOwnMap(k) && !used.has(k) && !(now - m.asked < 60000)) saved.delete(k);
  }

  // GET /maps/saved/<slug>.glmap: a saved map a match can be made on, as it would be played, for the level editor in a player's page to
  // start from. Read and checked as for a match (once: kept until the file changes), and nothing but the folder's own names reaches it
  async serveSaved(req, res, slug, headers = {}) {
    const key = `map:${slug}`, no = () => { res.writeHead(404, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store', ...headers }); res.end('Not found'); };
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, headers); return res.end(); }
    if (!this.levelChoices().levels.some((l) => l.key === key)) return no();
    await (this.reading = (this.reading ?? Promise.resolve()).then(() => this.loadSavedFor({ maps: [key] })));   // (one at a time, however many ask: read once, they then find it there)
    const m = this.house?.game.savedMaps.get(key);
    if (!m) return no();
    m.file ??= { bytes: m.bytes, packed: {} };
    return this.maps.send(req, res, m.file, 'no-cache', headers);
  }

  // what this server plays, as the house match knows it (seed ceiling, saved maps): for checking rules. own: the players' own maps
  // whoever asks may choose (loadSavedFor)
  levelView(own = new Set()) {
    const g = this.house.game;
    return { unshared: (k) => this.unshared(k), allowed: (k) => (isOwnMap(k) ? own.has(k) && g.savedMaps.has(k) : g.levelAllowed(k)), info: (k) => g.levelInfo(k), seedMax: g.seedMax, saved: [...g.savedMaps.keys()].filter((k) => !isOwnMap(k)), rotation: [...g.levels] };
  }

  get house() { for (const m of this.matches.values()) if (m.house) return m; return null; }
  byCode(code) { for (const m of this.matches.values()) if (m.code === code) return m; return null; }
  newCode() {
    for (;;) {
      let code = '';
      for (let i = 0; i < 4; i++) code += CODE_CHARS[randomInt(CODE_CHARS.length)];
      if (!this.byCode(code)) return code;
    }
  }
  humans() { let n = 0; for (const m of this.matches.values()) n += m.game.humans(); return n; }
  botsWanted() { let n = 0; for (const m of this.matches.values()) n += m.game.botTarget ?? 0; return n; }
  // the house match a new player goes to: the first with room
  openHouse() {
    let first = null;
    for (const m of this.matches.values()) if (m.house) { first ??= m; if (m.game.humans() < m.game.maxPlayers) return m; }
    return first;
  }

  // end a match: its players and viewers get the reason and go back to the title
  end(match, reason) {
    if (!this.matches.delete(match.id)) return;
    match.game.close(reason);
    this.bytesEnded += match.game.stats.bytesTotal;
    this.log(`[lobby] match #${match.id} ended${reason ? ` (${reason})` : ''}`);
  }

  // one tick of every match. An error in one is logged and the rest still run; a match other than the house one that
  // keeps failing is ended (the house match keeps going, as the single battle always has).
  update() {
    const now = this.idleMs ? Date.now() : 0;
    for (const match of this.matches.values()) {
      if (this.idleMs && this.idle(match, now)) { match.game.dropAway(now); continue; }   // (paused: still let go of whoever left)
      try { match.game.update(); }
      catch (e) {
        this.log(`[game] tick error in match #${match.id}`, e);
        if (match.house) continue;
        const now = Date.now();
        match.faults = match.faults.filter((t) => now - t < FAULTS.window);
        if (match.faults.push(now) >= FAULTS.limit) this.end(match, 'The match stopped on a server error');
      }
    }
    if (++this.ticks % SWEEP_TICKS === 0) this.sweep();
    if (this.friends && this.ticks % 120 === 0) this.friends.push();   // (presence: what changed, every two seconds)
  }

  // whether a match waits for someone to connect (idleMs): it pauses once nobody has been connected that long, and
  // steps again the tick someone is
  idle(match, now) {
    if (match.game.watched()) {
      if (match.paused) this.log(`[lobby] match #${match.id} resumed: someone connected`);
      match.paused = false; match.seen = now;   // (the grace counts from the last tick someone was there)
      return false;
    }
    match.seen ||= now;
    if (!match.paused && now - match.seen >= this.idleMs) { match.paused = true; this.log(`[lobby] match #${match.id} paused: nobody connected for ${Math.round(this.idleMs / 1000)} s`); }
    return match.paused;
  }

  // once a second: empty matches end, and a house match is started when every one is full
  sweep(now = Date.now()) {
    const first = this.house;
    for (const m of [...this.matches.values()]) {
      if (m === first) continue;
      if (m.game.humans() > 0) { m.emptySince = 0; continue; }
      m.emptySince ||= now;
      if (now - m.emptySince >= this.caps.emptyMs) this.end(m, 'The match ended: nobody was left in it');
    }
    for (const [ip, until] of this.blocked) if (until <= now) this.blocked.delete(ip);
    for (const [ip, t] of this.codeFails) if (!t.some((x) => now - x < this.caps.codeWindow)) this.codeFails.delete(ip);
    for (const [ip, t] of this.created) if (!t.some((x) => now - x < this.caps.createWindow)) this.created.delete(ip);
    this.dropOwn(now);
    this.ensureHouse();
  }
  ensureHouse() {
    if (!this.houseOptions || this.houseStarting) return;
    const houses = [...this.matches.values()].filter((m) => m.house);
    if (houses.some((m) => m.game.humans() < m.game.maxPlayers)) return;
    if (this.matches.size + this.building >= this.caps.matches) return;
    this.houseStarting = true;
    this.create({ ...this.houseOptions }, { house: true })
      .then((m) => this.log(`[lobby] house match #${m.id} started: the others are full`))
      .catch((e) => this.log(`[lobby] house match not started: ${e.message}`))
      .finally(() => { this.houseStarting = false; });
  }

  // ---------------- sockets ----------------
  // A new socket: its C.HELLO says which match (shared/protocol.js JOIN); a resume token finds the match its player
  // is in. Anything before the hello but a hello closes it, as a Game did.
  handleConnection(ws, ip) {
    let done = false;
    const timer = setTimeout(() => { if (!done) ws.close(4000, 'handshake timeout'); }, 5000);
    const first = (data, binary) => {
      if (done) return;
      done = true; clearTimeout(timer);
      ws.off('message', first);
      if (!binary) return ws.close(1003, 'binary only');
      let hello;
      try {
        const r = new Reader(data);
        if (r.u8() !== C.HELLO) return ws.close(4001, 'expected hello');
        hello = readHello(r);
      } catch (e) { this.log(`[net] bad hello from ${ip}: ${e.message}`); return ws.close(4002, 'bad message'); }
      this.route(ws, ip, hello).catch((e) => { this.log(`[lobby] join failed (${ip}): ${e.message}`); this.kick(ws, 'Could not join the match'); });
    };
    ws.on('message', first);
    ws.on('close', () => clearTimeout(timer));
  }

  async route(ws, ip, h) {
    if (h.version !== PROTOCOL_VERSION) return this.kick(ws, 'Client out of date — reload the page');
    const viewer = !!(h.flags & 1), { join } = h;
    // a profile proves it's theirs before anything else (docs/profile-plan.md); a viewer's is never asked for
    if ((viewer && (h.flags & 2)) || !h.pid) h.pid = '';   // (a passive viewer - a tool - has none; a title screen may)
    else if (!(await this.prove(ws, h.pid))) return this.kick(ws, 'Could not check your profile — reload the page');
    if (!ws.open) return;
    if (h.pid) {
      // its earlier keys' records handed on to it (a New code, or a profile made before codes), then: a key that was
      // replaced is refused, and the player gets their profile document as this server has it
      for (const m of h.moves || []) if (checkMove(m.from, h.pid, m.sig)) this.profiles?.move(m.from, h.pid);
      if (this.profiles?.movedTo(h.pid)) {   // (a title screen just watches without it, and its Friends box says why)
        if (!viewer) return this.kick(ws, 'This profile code was replaced by a newer one — use your new code');
        h.pid = ''; ws.send(writeLongStr(new Writer(64).u8(S.FRIENDS), JSON.stringify({ replaced: true })).bytes());
      }
      const doc = h.pid && this.profiles?.doc(h.pid);
      if (doc && Object.keys(doc).length) ws.send(writeLongStr(new Writer(256).u8(S.PROFILE), JSON.stringify(doc)).bytes());
    }
    let match = null, creator = false;
    // a reload or a dropped connection: back to the match the player is in (unless they asked for another)
    if (!viewer && h.token) for (const m of this.matches.values()) if (m.game.hasToken(h.token)) { match = m; break; }
    const named = join.kind === JOIN.ID ? this.matches.get(join.id) : join.kind === JOIN.CODE ? 'code' : null;
    if (match && (join.kind === JOIN.CREATE || (named && named !== match && !(named === 'code' && match.code === normCode(join.code))))) match = null;
    const resume = !!match;
    if (!match) {
      if (join.kind === JOIN.HOUSE) match = this.openHouse();
      else if (join.kind === JOIN.ID) {
        match = this.matches.get(join.id);
        if (!match || !match.public) return this.kick(ws, 'That match is over');
      } else if (join.kind === JOIN.CODE) {
        if (this.blocked.has(ip)) return this.kick(ws, 'Too many wrong codes: try again later');
        match = this.byCode(normCode(join.code));
        if (!match) { this.wrongCode(ip); return this.kick(ws, 'No match with that code'); }
      } else if (join.kind === JOIN.CREATE) {
        if (viewer) return this.kick(ws, 'Viewers can’t make a match');
        if (this.humans() >= this.caps.humans) return this.kick(ws, 'Server is full');
        const made = await this.createFromRules(join.rules, { ip, name: h.name, pid: h.pid });
        if (!made.ok) return this.kick(ws, made.error);
        if (!ws.open) return;   // gone while it was made: the empty match ends by itself
        match = made.match; creator = true;
      }
    }
    if (!match) return this.kick(ws, 'No battle is running');
    if (!viewer && !resume && this.humans() >= this.caps.humans) return this.kick(ws, 'Server is full');
    this.enter(match, ws, ip, h, creator);
  }

  // A player's level (shared/ranks.js): their record here and the rounds finished in this session so far. 0: none
  levelOf(p, match) {
    if (!p?.pid || !this.profiles) return 0;
    const rec = this.profiles.get(p.pid), t = { score: rec?.score || 0, wins: rec?.wins || 0, medals: rec?.medals || 0 };
    for (const r of this.history?.sessionRounds(p, match) ?? []) { if (isOwnMap(r.level)) continue; t.score += r.score || 0; t.wins += r.result === 'win' ? 1 : 0; t.medals += r.medals || 0; }
    return levelOf(xpOf(t));
  }
  // every human's level again as a round ends (the roster shows it); a level gained is told to them
  levels(match, tell = false) {
    const g = match.game;
    for (const p of g.players.values()) {
      if (p.bot || !p.pid) continue;
      const was = p.level || 0, now = this.levelOf(p, match);
      if (now === was) continue;
      p.level = now; g.rosterDirty = true;
      if (tell && was && now > was && p.conn) g.say(p, `Promoted: level ${now} · ${rankOf(now)}`);
    }
  }

  // S.CHALLENGE, and the C.PROVE that must answer it: the profile's signature of this server's id and a fresh nonce
  prove(ws, pid) {
    if (!PID.test(pid)) return Promise.resolve(false);
    const nonce = randomBytes(16).toString('base64url');
    return new Promise((resolve) => {
      const done = (ok) => { clearTimeout(timer); ws.off('message', answer); resolve(ok); };
      const timer = setTimeout(() => done(false), 8000);
      const answer = (data, binary) => {
        if (!binary) return done(false);
        try {
          const r = new Reader(data);
          if (r.u8() !== C.PROVE) return done(false);
          r.need(64);
          done(checkProof(pid, this.serverId, nonce, r.u.slice(r.o, r.o + 64)));
        } catch { done(false); }
      };
      ws.on('message', answer);
      ws.on('close', () => done(false));
      try { ws.send(new Writer(96).u8(S.CHALLENGE).str(this.serverId).str(nonce).bytes()); } catch { done(false); }
    });
  }
  // One place at a time: a profile joining from somewhere new takes over from where it was (its resume token, the
  // same page reloading, is the same place)
  takeOver(pid, token) {
    if (!pid) return;
    for (const m of this.matches.values()) {
      for (const q of [...m.game.players.values()]) if (!q.bot && q.pid === pid && !(token && q.token === token)) m.game.replaced(q);
    }
  }

  enter(match, ws, ip, hello, creator = false) {
    if (!(hello.flags & 1)) this.takeOver(hello.pid, hello.token);   // (a title screen looking on isn't playing)
    ws.send(this.matchMessage(match, creator));
    const p = match.game.handleConnection(ws, ip, hello);
    if (creator && p && match.game.canCommand(p)) match.game.setCommander(p);   // whoever made the match commands it
    if (p && hello.pid && !(hello.flags & 1)) this.friends?.joined(hello.pid, match);   // (a party's leader takes the party along: server/friends.js)
  }
  matchMessage(match, creator = false) {
    const flags = (match.public ? MATCH_FLAG.PUBLIC : 0) | (match.house ? MATCH_FLAG.HOUSE : 0) | (creator ? MATCH_FLAG.CREATOR : 0) | (match.rules ? MATCH_FLAG.RULES : 0);
    const w = new Writer(64).u8(S.MATCH).u16(match.id).u8(flags).str(match.code ?? '').str(match.name);
    if (match.rules) writeMatchRules(w, { ...match.rules, public: match.public, botDifficulty: Math.round(match.game.botDifficulty * 100) });
    return w.bytes();
  }
  // everyone in a match told again what it is (made public or private, a new code)
  announce(match) {
    const g = match.game, bytes = this.matchMessage(match);
    for (const p of [...g.players.values(), ...g.spectators]) if (p.conn) { try { p.conn.send(bytes); } catch { /* socket gone */ } }
  }

  wrongCode(ip) {
    const now = Date.now(), t = (this.codeFails.get(ip) || []).filter((x) => now - x < this.caps.codeWindow);
    t.push(now); this.codeFails.set(ip, t);
    if (t.length >= this.caps.codeFails) { this.blocked.set(ip, now + this.caps.codeBlock); this.log(`[lobby] ${ip}: too many wrong codes, refused for a while`); }
  }

  kick(ws, reason) {
    try { ws.send(new Writer(64).u8(S.KICK).str(reason).bytes()); } catch { /* socket gone */ }
    setTimeout(() => { try { ws.close(4003, 'kicked'); } catch { /* ignore */ } }, 50);
  }

  // ---------------- views ----------------
  // a match as the title's list shows it (secret: with its code, for the admin only)
  summary(m, secret = false) {
    const g = m.game, info = g.info();
    return {
      id: m.id, name: m.name, public: m.public, house: m.house, ...(secret ? { code: m.code, ip: m.ip } : {}),
      level: info.level, mapName: info.mapName, biome: info.biome, mode: info.mode, round: info.round, phase: g.phase, starting: g.phase === 2 && g.phaseTimer > 0, tickets: info.tickets,
      roundsToWin: g.roundsToWin || null, series: g.series, commander: g.commander >= 0 ? g.players.get(g.commander)?.name ?? null : null, humans: info.humans, players: info.players, bots: info.players - info.humans, maxPlayers: g.maxPlayers,
      time: info.time, rain: info.rain, cloud: info.cloud, created: m.created, ...(m.paused ? { paused: true } : {}),
    };
  }
  list() { return [...this.matches.values()].filter((m) => m.public).map((m) => this.summary(m)); }
  // the maps a match can be made on, for the title's create form: the house rotation and the saved maps
  // (not the base maps: those are the editor's starting points) (any seed up to seedMax is allowed too)
  levelChoices() {
    const g = this.house?.game;
    if (!g) return { levels: [], seedMax: 0 };
    const keys = [...new Set([...g.levels, ...g.savedMaps.keys()])].filter((k) => !isOwnMap(k));
    const levels = keys.map((k) => { const i = g.levelInfo(k); return { key: i.key, name: i.name, biome: i.biome, size: i.size ?? 400 }; });   // (size: strike keeps to the big maps)
    if (this.mapsDir) for (const m of savedMapsIn(this.mapsDir)) if (!keys.includes(m.key) && !isOwnMap(m.key)) levels.push({ key: m.key, name: m.name, biome: null, saved: true, size: null });   // (read when a match is made on it: its size not known yet)
    return { levels, seedMax: g.seedMax };
  }

  // everyone, every match: a server shutting down
  closeAll(reason) { for (const m of [...this.matches.values()]) { this.matches.delete(m.id); m.game.close(reason); } }

  // bytes sent by every match so far (the loop's out KB/s)
  bytesTotal() { let n = this.bytesEnded; for (const m of this.matches.values()) n += m.game.stats.bytesTotal; return n; }
}

const normCode = (s) => String(s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
