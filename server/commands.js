// Commands to a match, from either of the two who may give them (docs/multi-match-plan.md, step 5): the server admin
// (tools/commander.js over /api/admin, server/index.js) and a player-made match's own match commander (C.CMD from the
// game). One function for both, so they can't drift apart; what differs is what each may do:
//
//   the admin             every command, on any match; saved maps read from disk again (map, reset)
//   the match commander   only in their own match; time, weather, bots, mute, team, squad, teams, kick (a few a minute, and
//                         the kicked player can't come back to the match), map (the match's own maps, or any level
//                         this server plays that is already loaded: never a file read), reset (map and reset at most
//                         one every 30 s), public / private / code (a new code), handover, end, start (the match
//                         lobby's countdown), bomb (strike mode's stand-in bomb run, phase 1), rules (the match lobby only: the match's settings, Lobby.setRules;
//                         answers with a Promise, a new first map being built off the loop). Every command they
//                         give is announced in the match's chat.
//
// c: { cmd, ... } as the admin route sends it. ctx: { admin, by (the commander's Player), log, mapsDir, readSavedMap }.
// -> { ok, msg } | { ok: false, error }
import { WEATHER_MODES } from './environment.js';
import { presetWord } from '../shared/biomes.js';
import { botSkillName, TEAM_NAMES, SQUAD_NAMES, STRIKE } from '../shared/constants.js';
import { parseLevelKey, isSavedMap, isOwnMap } from '../shared/levels.js';

export const COMMANDER_COMMANDS = ['time', 'weather', 'bots', 'mute', 'team', 'squad', 'teams', 'kick', 'map', 'reset', 'public', 'private', 'code', 'handover', 'end', 'start', 'rules', 'bomb'];
const HEAVY_EVERY = 30000;          // map / reset: the commander's at most one in this many ms (each rebuilds the world)
const KICKS = { n: 3, window: 60000 };
const MATCH_COMMANDS = new Set(['public', 'private', 'code', 'handover', 'end', 'rules']);

export function runCommand(game, c, ctx = {}) {
  const { admin = false, by = null, log = () => {} } = ctx;
  const cmd = String(c?.cmd ?? '');
  if (!admin) {
    if (!by || game.commander !== by.id) return { ok: false, error: 'Only the match commander can do that' };
    if (!COMMANDER_COMMANDS.includes(cmd)) return { ok: false, error: 'Not a command the match commander has' };
  }
  const who = admin ? '[admin]' : `[cmd ${by.name}]`;
  const now = Date.now();

  if (cmd === 'start') {   // the match lobby: the countdown to the battle (Game.startCountdown)
    if (game.phase !== 2) return { ok: false, error: 'The match is under way already' };
    if (game.rulesBusy) return { ok: false, error: 'The new settings are still being made ready: start in a moment' };
    if (!game.startCountdown()) return { ok: false, error: 'The match is starting' };
    log(`${who} match started`);
    return { ok: true, msg: 'the match starts in 5 s', say: 'started the match' };
  }
  if (cmd === 'bomb') {   // strike mode, phase 1 (docs/strike-plan.md): a stick of bombs on a target or a point, before anything flies
    const r = game.strikeBomb({ target: c.target ?? null, x: c.x ?? null, z: c.z ?? null, yaw: c.yaw ?? null, down: !!c.down, by: by?.id ?? -1 });
    if (r.ok) log(`${who} bomb: ${r.msg}`);
    return r.ok ? { ...r, say: 'called in a bomb run' } : r;
  }
  if (cmd === 'time') {
    const h = Number(c.hour);
    if (!Number.isFinite(h) || h < 0 || h >= 24) return { ok: false, error: 'hour must be 0-24' };
    const d = game.env.setTime(h, 30);
    log(`${who} time -> ${h.toFixed(2)} (+${d.toFixed(2)} h over 30 s)`);
    return { ok: true, msg: d > 0.01 ? `clock moving +${d.toFixed(1)} h, there in 30 s` : 'already there', say: `set the clock to ${hhmm(h)}` };
  }
  if (cmd === 'weather') {
    const mode = { sandstorm: 'storm', blizzard: 'storm', snow: 'rain', sand: 'rain' }[String(c.mode).toLowerCase()] || String(c.mode).toLowerCase();   // the biome's names for them
    if (!game.env.setWeather(mode, 30)) return { ok: false, error: `weather: ${WEATHER_MODES.join(' | ')}` };
    const word = presetWord(mode, game.map.biome);
    log(`${who} weather -> ${word}`);
    return { ok: true, msg: mode === 'dynamic' ? 'weather back to dynamic fronts' : `${word} rolling in over ~30 s`, say: mode === 'dynamic' ? 'let the weather change on its own' : `changed the weather to ${word.toLowerCase()}` };
  }
  if (cmd === 'map') {
    const choice = String(c.level ?? c.seed ?? '').trim().toLowerCase() === 'next' ? 'next' : c.level ?? c.seed;
    let key = parseLevelKey(choice);
    if (key === null && choice !== 'next' && isSavedMap(`map:${String(choice ?? '').trim().toLowerCase()}`)) key = `map:${String(choice).trim().toLowerCase()}`;   // a saved map by its file name alone
    if (choice !== 'next' && key === null) return { ok: false, error: 'Choose a seed, a listed base map, a saved map, or next' };
    if (isSavedMap(key)) {
      if (admin && ctx.readSavedMap) {   // read and checked now, so the file as it is on disk is the one played
        try { game.savedMaps.set(key, ctx.readSavedMap(key, { dir: ctx.mapsDir, log })); }
        catch (e) { return { ok: false, error: e.message.replace(ctx.mapsDir, 'maps') }; }
      } else if (!game.savedMaps.has(key)) return { ok: false, error: `${key} isn’t on this server` };   // (a commander never makes the server read a file)
    }
    if (choice !== 'next' && !game.levelAllowed(key)) return { ok: false, error: isSavedMap(key) ? `${key} can’t be played` : `seeds go up to ${game.seedMax} (SEED_MAX)` };
    if (game.mode === 'strike' && choice !== 'next' && (game.levelInfo(key).size ?? 400) < STRIKE.size) return { ok: false, error: `Strike is played on ${STRIKE.size} m maps` };
    const heavy = heavyCheck(game, admin, now); if (heavy) return heavy;
    game.endRound(choice === 'next' ? null : key);
    const name = game.levelInfo(game.nextLevel).name;
    log(`${who} map -> ${game.nextLevel}`);
    return { ok: true, msg: `Next battlefield · ${name} in ${Math.ceil(game.phaseTimer)} s`, say: `called the round: next ${name}` };
  }
  if (cmd === 'reset') {
    const key = game.map.level;
    if (admin && isSavedMap(key) && ctx.readSavedMap) {   // read again, so edits saved in the editor since the round began are played (resetRound loads it when its hash changed)
      try { game.savedMaps.set(key, ctx.readSavedMap(key, { dir: ctx.mapsDir, log })); }
      catch (e) { return { ok: false, error: e.message.replace(ctx.mapsDir, 'maps') }; }
    }
    const heavy = heavyCheck(game, admin, now); if (heavy) return heavy;
    const before = game.mapFile.hash;
    game.restartRound();
    log(`${who} round restarted`);
    return { ok: true, msg: `Round restarted on ${game.map.name}${game.mapFile.hash !== before ? ' (map reloaded from disk)' : ''}`, say: 'restarted the round' };
  }
  if (cmd === 'bots') {
    const v = Number(c.difficulty);
    if (!Number.isFinite(v) || v < 0 || v > 100) return { ok: false, error: 'bots: difficulty 0-100' };
    game.setBotDifficulty(Math.round(v) / 100);
    log(`${who} bot difficulty -> ${Math.round(v)}%`);
    return { ok: true, msg: `bots now ${botSkillName(Math.round(v))} (${Math.round(v)}%)` };   // (setBotDifficulty announces it)
  }
  if (cmd === 'mute') {
    const r = game.mute(Number(c.id), c.on === undefined ? null : !!c.on, admin ? 'the server admin' : 'the match commander');
    return r ? { ok: true, msg: `${r.name} ${r.muted ? 'muted' : 'unmuted'}` } : { ok: false, error: 'no such player (bots have nothing to say)' };
  }
  if (cmd === 'team') {
    const r = game.moveToTeam(Number(c.id), c.team === undefined ? null : Number(c.team));
    if (r?.full) return { ok: false, error: `${TEAM_NAMES[r.team]} is full` };
    return r ? { ok: true, msg: r.moved ? `${r.name} moved to ${TEAM_NAMES[r.team]}` : `${r.name} is already ${TEAM_NAMES[r.team]}` } : { ok: false, error: 'no such player' };
  }
  if (cmd === 'squad') {   // (another squad of their own side)
    const r = game.moveToSquad(Number(c.id), Number(c.squad));
    if (!r) return { ok: false, error: `squad: a player and one of ${SQUAD_NAMES.join(', ')}` };
    if (r.full) return { ok: false, error: `${SQUAD_NAMES[r.squad]} is full` };
    return { ok: true, msg: r.moved ? `${r.name} moved to ${SQUAD_NAMES[r.squad]}` : `${r.name} is in ${SQUAD_NAMES[r.squad]} already` };
  }
  if (cmd === 'teams') {
    const r = game.rebalanceTeams();
    return { ok: true, msg: `teams ${r.counts[0]} / ${r.counts[1]}${r.moved.length ? ` · moved ${r.moved.join(', ')}` : ' · no humans moved'}`, say: 'evened the teams out' };
  }
  if (cmd === 'kick') {
    const id = Number(c.id), p = game.players.get(id);
    if (!p) return { ok: false, error: 'no such player' };
    if (!admin) {
      if (p === by) return { ok: false, error: 'Hand over command or leave instead' };
      by.kicks = (by.kicks || []).filter((t) => now - t < KICKS.window);
      if (by.kicks.length >= KICKS.n) return { ok: false, error: 'Too many kicks: wait a minute' };
      by.kicks.push(now);
    }
    const name = game.kick(id, admin ? (c.reason ? String(c.reason).slice(0, 80) : undefined) : 'Removed from the match by its commander', { ban: !admin && !p.bot });
    return name ? { ok: true, msg: `kicked ${name}` } : { ok: false, error: 'no such player' };
  }
  if (MATCH_COMMANDS.has(cmd)) {   // the lobby's part of a match (server/lobby.js sets game.matchHooks)
    const m = game.matchHooks;
    if (!m) return { ok: false, error: 'This match has no commander' };
    if (cmd === 'public' || cmd === 'private') {
      const code = m.setPublic(cmd === 'public');
      if (cmd === 'public' && game.levels.some(isOwnMap)) return { ok: false, error: 'A player’s own map is played in private matches only' };
      return { ok: true, msg: cmd === 'public' ? 'the match is public: listed on the title' : `the match is private · code ${code}`, say: cmd === 'public' ? 'made the match public' : 'made the match private' };
    }
    if (cmd === 'code') {
      const code = m.newCode();
      return code ? { ok: true, msg: `new code ${code}`, say: 'changed the match code' } : { ok: false, error: 'A public match has no code' };
    }
    if (cmd === 'handover') {
      const p = game.players.get(Number(c.id));
      if (!p || !game.canCommand(p)) return { ok: false, error: 'They can’t take command (a bot, or not connected)' };
      if (admin) { game.setCommander(p); return { ok: true, msg: `${p.name} is the match commander` }; }
      if (p === by) return { ok: false, error: 'You are the match commander' };
      game.offerCommand([p.id], { voluntary: true });
      return { ok: true, msg: `offered command to ${p.name}` };
    }
    if (cmd === 'rules') {   // (the match commander's alone: the admin's route answers at once)
      if (admin) return { ok: false, error: 'rules: the match commander’s, in the match lobby' };
      return m.setRules(c, by);
    }
    if (cmd === 'end') { m.end(admin ? 'The match was ended by the server admin' : `${by.name} ended the match`); return { ok: true, msg: 'match ended' }; }
  }
  return { ok: false, error: 'unknown command' };
}

// map and reset rebuild the world: a match commander gets one of them every 30 s
function heavyCheck(game, admin, now) {
  if (admin) return null;
  if (now - (game.heavyAt || 0) < HEAVY_EVERY) return { ok: false, error: `Wait ${Math.ceil((HEAVY_EVERY - (now - game.heavyAt)) / 1000)} s before changing the round again` };
  game.heavyAt = now;
  return null;
}
const hhmm = (h) => `${String(Math.floor(h)).padStart(2, '0')}:${String(Math.round((h % 1) * 60) % 60).padStart(2, '0')}`;
