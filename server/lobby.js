// The matches this server runs (docs/multi-match-plan.md). Each match is a Game of its own (server/game.js): its map,
// players, bots, events, chat and rosters are its alone, and nothing on the wire names a match once a client is in
// one. What they share lives here: one store of map files (server/maps.js: the /maps/ route serves any match's file,
// and a level two matches play is built once), the fixed-step loop (update: every match, each on its own so one
// match's error doesn't stop the others) and the sockets (handleConnection).
//
// The house match is the server's own: started from the env vars, owned by nobody and never ended here, so there is
// always one battle to join. Until matches can be created (the plan's step 2), it is the only one, and every
// connection goes to it.
import { MapFiles } from './maps.js';
import { Game } from './game.js';
import { levelDefinition, parseLevelKey, isSavedMap } from '../shared/levels.js';

const FAULTS = { limit: 5, window: 10000 };   // a (non-house) match whose update throws this often in this many ms is ended

export class Lobby {
  constructor({ maps = new MapFiles(), log = console.log } = {}) {
    this.maps = maps;
    this.log = log;
    this.matches = new Map();   // id -> { id, game, house, created, faults }
    this.nextId = 1;
    this.bytesEnded = 0;   // what ended matches sent, so the total never goes back
  }

  // a running Game as a match of this lobby (it must use the lobby's map store)
  add(game, { house = false } = {}) {
    if (game.maps !== this.maps) throw new Error('a match plays from the lobby’s map store');
    const match = { id: this.nextId++, game, house, created: Date.now(), faults: [] };
    this.matches.set(match.id, match);
    return match;
  }

  // a new match: its first map built in a worker first, so starting it doesn't stall the matches already playing
  // (the Game constructor then only decodes it). options are the Game constructor's.
  async create(options = {}, { house = false } = {}) {
    const first = options.level ?? options.levels?.[0] ?? options.seed ?? 1337;
    if (!isSavedMap(parseLevelKey(first))) {   // (a saved map is a file already: nothing to build)
      let level = null;
      try { level = levelDefinition(first); } catch { /* the constructor says what's wrong with it */ }
      if (level) await this.maps.prepare(level);
    }
    return this.add(new Game({ ...options, log: options.log ?? this.log, maps: this.maps }), { house });
  }

  get house() { for (const m of this.matches.values()) if (m.house) return m; return null; }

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
    for (const match of this.matches.values()) {
      try { match.game.update(); }
      catch (e) {
        this.log(`[game] tick error in match #${match.id}`, e);
        if (match.house) continue;
        const now = Date.now();
        match.faults = match.faults.filter((t) => now - t < FAULTS.window);
        if (match.faults.push(now) >= FAULTS.limit) this.end(match, 'The match stopped on a server error');
      }
    }
  }

  // a new socket: for now always the house match (joining a match by id or code comes with HELLO's new field)
  handleConnection(ws, ip) {
    const match = this.house;
    if (!match) { try { ws.close(1013, 'no match'); } catch { /* ignore */ } return; }
    match.game.handleConnection(ws, ip);
  }

  // everyone, every match: a server shutting down
  closeAll(reason) { for (const m of [...this.matches.values()]) { this.matches.delete(m.id); m.game.close(reason); } }

  // bytes sent by every match so far (the loop's out KB/s)
  bytesTotal() { let n = this.bytesEnded; for (const m of this.matches.values()) n += m.game.stats.bytesTotal; return n; }
}
