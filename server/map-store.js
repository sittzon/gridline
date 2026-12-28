// The maps a game was built on, as the files its clients play from: a level built or opened, its live map for the server and its bytes
// under a name made of what's in them. Nothing here is Node's, so the level editor's page runs a battle on it in a browser's worker
// (tools/editor/browser-worker.js); the server's own (maps.js MapFiles) serves the files over HTTP and builds ahead in threads.
import { liveMap } from '../shared/map.js';
import { generateMap } from '../shared/mapgen.js';
import { encodeMap, decodeMap } from '../shared/mapfile.js';
import { strikeLayout } from '../shared/gen/base.js';
import { sha256Hex } from '../fieldkit/core/sha256.js';

const BUILT = 8;   // levels' encoded maps kept by key: one played before is decoded (~20 ms), not generated again
const KEEP = 3;   // files no match holds, kept as well, newest first (a download may still be running after a round change)

export class MapStore {
  // One store for every match on the server (server/lobby.js): the /maps/ route serves any match's file. Each match
  // holds the files it plays and has just played (hold), so another match's round change can't drop a file whose
  // download is still running; beyond those, the KEEP newest stay.
  constructor() { this.files = new Map(); this.built = new Map(); this.jobs = new Map(); this.holds = new Map(); }

  hold(owner, hashes) { this.holds.set(owner, new Set(hashes.filter(Boolean))); this.trim(); }
  release(owner) { if (this.holds.delete(owner)) this.trim(); }
  held(hash) { for (const s of this.holds.values()) if (s.has(hash)) return true; return false; }
  trim() {
    let loose = 0;
    for (const hash of [...this.files.keys()].reverse()) if (!this.held(hash) && ++loose > KEEP) this.files.delete(hash);
  }

  // a level built: its live map for the server and its file for the clients, taken before play can write into it.
  // Built before (or by prebuild): decoded from its bytes, a fresh copy, as the clients do.
  // A strike round's level (Game.levelFor): { key: '<key>!strike<team>', strike: team, def: the level } - the level's
  // map with that side's base laid out on it (shared/gen/base.js), a map of its own.
  build(level) {
    const known = this.built.get(level.key);
    if (known) return this.open(known.bytes);
    const src = level.def || level, data = src.bytes ? decodeMap(src.bytes) : generateMap(src);
    if (level.strike != null) strikeLayout(data, level.strike);
    const out = encodeMap(data);
    return { map: liveMap(data), file: this.remember(level.key, out) };
  }
  // (building ahead takes threads: MapFiles has them; here a level is built when it's wanted)
  prebuild() {}
  prepare() { return Promise.resolve(false); }
  // the file of a level already built (null while it builds, or if it isn't)
  fileFor(key) {
    const known = this.built.get(key);
    if (!known) return null;
    return this.files.get(known.hash) || this.keep(known.bytes);
  }
  remember(key, bytes) {
    const file = this.keep(bytes);
    this.built.delete(key); this.built.set(key, { bytes, hash: file.hash });
    if (this.built.size > BUILT) this.built.delete(this.built.keys().next().value);
    return file;
  }
  // a saved map (server/library.js): the file is the map, sent on as it is
  open(bytes) { return { map: liveMap(decodeMap(bytes)), file: this.keep(bytes) }; }
  keep(bytes) {
    const file = { hash: this.hashOf(bytes).slice(0, 24), size: bytes.length, bytes, packed: {} };
    const kept = this.files.get(file.hash);   // the same map again: its compressed copies still hold
    this.files.delete(file.hash);
    this.files.set(file.hash, kept || file);
    this.trim();
    return kept || file;
  }
  hashOf(bytes) { return sha256Hex(bytes); }
}
