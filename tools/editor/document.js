// The document the editor has open: a base, the edits with their undo, and where it's saved.
//   maps/<slug>.glmap        what the game loads: the map as compiled
//   maps/<slug>.glproject    to carry on editing: the base and the edits. Only believed while compiling it still
//                            gives that .glmap byte for byte; otherwise the .glmap is opened as a base of its own.
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync, renameSync, unlinkSync, readdirSync, statSync, mkdirSync } from 'node:fs';
import { generateMap } from '../../shared/map.js';
import { encodeMap, decodeMap } from '../../shared/mapfile.js';
import { BIOMES, biomeOf } from '../../shared/biomes.js';
import { AUTHORED_LEVELS, SAVED_VERSION, parseLevelKey, levelDefinition, isSavedMap, savedMapName, seededLevel } from '../../shared/levels.js';
import { checkMap, LIMITS } from '../../server/mapcheck.js';
import { mapFileOf, MAX_FILE } from '../../server/library.js';
import { openBase, applyOp, compile, readEdits, Refused, OWNER, roadFit, streetFit } from './model.js';
import { CATALOGUE, catalogueHouse, shapeOf } from './houses.js';
import { MOVES, pivotOf } from './things.js';
import { liveMap } from '../../shared/map.js';
import { routeToFlag } from '../../server/routes.js';

const PROJECT = { format: 'gridline-project', version: 1 };
const UNTITLED = 'map:untitled';
const HISTORY = 500;
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
export const projectFileOf = (key, dir) => mapFileOf(key, dir).replace(/\.glmap$/, '.glproject');

// a refusal the page can act on: code says what it could do about it
export class Conflict extends Refused {
  constructor(code, why, more = {}) { super(why); this.code = code; this.more = more; }
}

function read(file) {
  try {
    const st = statSync(file);
    if (!st.isFile() || st.size > 2 * MAX_FILE) throw new Refused(`${file}: not a map file, or too big`);
    return new Uint8Array(readFileSync(file));
  } catch (e) {
    if (e.code === 'ENOENT') return null;
    throw e;
  }
}
function keyOf(slug) {
  const key = parseLevelKey(`map:${slug}`);
  if (!isSavedMap(key) || key !== `map:${slug}`) throw new Refused('a map’s file name is 1-40 of a-z, 0-9 and dashes between them');
  return key;
}
// as a saved map under its key
function sealed(D, key, respawn) {
  D.level = key; D.name = savedMapName(key);
  D.saved = { version: SAVED_VERSION, respawn: respawn ?? null };
  return encodeMap(D);
}

export class Doc {
  constructor(dir) {
    this.dir = dir;
    this.base = null;
    this.rev = 0;
  }
  get dirty() { return !!this.base && this.edits !== this.savedEdits; }
  list() {
    try {
      return readdirSync(this.dir).filter((f) => f.endsWith('.glmap') && isSavedMap(`map:${f.slice(0, -6)}`)).map((f) => f.slice(0, -6)).sort();
    } catch { return []; }   // no maps directory yet
  }

  // what: { seed, biome?, size? } | { level: a hand-crafted one's key } | { slug: a saved map }
  open(what, { discard = false } = {}) {
    if (this.dirty && !discard) throw new Conflict('unsaved', 'this map has changes that aren’t saved');
    if (what?.slug !== undefined) return this.openSaved(what.slug);
    let layout, origin;
    if (what?.level !== undefined) {
      if (!AUTHORED_LEVELS.some((l) => l.key === what.level)) throw new Refused('no such hand-crafted level');
      layout = levelDefinition(what.level); origin = { level: what.level };
    } else {
      const seed = what?.seed;
      if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) throw new Refused('a seed is a whole number from 0');
      const key = what.biome ?? biomeOf(seed);
      const land = Object.values(BIOMES).find((b) => b.key === key && !b.planned);
      if (!land) throw new Refused('no such biome');
      const [lo, hi] = LIMITS.size, size = what.size ?? land.size ?? 400;
      if (!Number.isInteger(size) || size < lo || size > hi || size % 5) throw new Refused(`size: ${lo} to ${hi} m in steps of 5`);
      layout = seededLevel(`${seed}@${key}`, seed, key, size); origin = { seed, biome: key, size };
    }
    let data;
    try { data = generateMap(layout); } catch (e) { throw new Refused(`that land can’t be built: ${e.message}`); }
    const respawn = layout.respawn ? structuredClone(layout.respawn) : null;
    this.begin(sealed(data, UNTITLED, respawn), { origin });
  }
  openSaved(slug) {
    const key = keyOf(slug), file = read(mapFileOf(key, this.dir));
    if (!file) throw new Refused(`there’s no saved map ${slug}`);
    const wrong = checkMap(() => decodeMap(file), key);
    if (wrong) throw new Refused(`${slug} isn’t a map the game can play: ${wrong}`);
    let note = '', from = null;
    try {
      const kept = read(projectFileOf(key, this.dir));
      if (kept) {
        const P = decodeMap(kept);
        if (P?.format !== PROJECT.format || P.version !== PROJECT.version) throw new Refused('not a project this editor reads');
        const bytes = encodeMap(P.base);
        // a base may have what an edit put right (a flag no road reached), so it's only what it compiles to that counts
        const base = openBase(bytes), edits = readEdits(base, P.edits);
        if (Buffer.compare(sealed(compile(base, edits), key, P.base.saved?.respawn), file) !== 0) throw new Refused('it no longer makes the map that’s saved');
        from = { bytes, edits, origin: readOrigin(P.origin) };
      }
    } catch (e) {
      note = `${slug}.glproject wasn’t used (${e instanceof Refused ? e.message : 'it can’t be read'}): the saved map is the starting point now`;
    }
    this.begin(from?.bytes ?? file, { origin: from?.origin ?? { slug }, edits: from?.edits, slug, disk: sha(file), note });
  }
  begin(bytes, { origin, edits = null, slug = null, disk = null, note = '' }) {
    const base = openBase(bytes), start = edits ?? base.edits, respawn = decodeMap(bytes).saved?.respawn ?? null;
    const key = slug ? `map:${slug}` : UNTITLED, built = this.build(base, start, key, respawn);
    Object.assign(this, { base, respawn, origin, slug, key, disk, note, built, edits: start, savedEdits: start, past: [], future: [] });
    this.rev++;
  }
  build(base, edits, key, respawn) {
    const D = compile(base, edits), owners = ownersOf(base, edits, D), bytes = sealed(D, key, respawn);
    return { bytes, data: decodeMap(bytes), owners, wrong: checkMap(() => decodeMap(bytes), key) };
  }

  // would it go there? nothing changes
  preview(op) {
    try { compile(this.base, applyOp(this.base, this.edits, op)); return null; } catch (e) {
      if (e instanceof Refused) return e.message;
      throw e;
    }
  }
  edit(op) {
    const next = applyOp(this.base, this.edits, op);
    this.take(next);
    this.past.push(this.before);
    if (this.past.length > HISTORY) this.past.shift();
    this.future.length = 0;
  }
  undo() {
    if (!this.past.length) throw new Refused('nothing to undo');
    this.take(this.past.at(-1));
    this.past.pop(); this.future.push(this.before);
  }
  redo() {
    if (!this.future.length) throw new Refused('nothing to redo');
    this.take(this.future.at(-1));
    this.future.pop(); this.past.push(this.before);
  }
  take(edits) {
    this.built = this.build(this.base, edits, this.key, this.respawn);
    this.before = this.edits; this.edits = edits; this.note = '';
    this.rev++;
  }

  // replace: the hash of the file that's to be replaced, as the refusal named it
  save(slug, { replace = null } = {}) {
    const key = keyOf(slug), built = key === this.key ? this.built : this.build(this.base, this.edits, key, this.respawn);
    if (built.wrong) throw new Refused(`it can’t be saved while the game couldn’t play it: ${built.wrong}`);
    const file = mapFileOf(key, this.dir), now = read(file), hash = now && sha(now);
    if (hash && hash !== replace && !(slug === this.slug && hash === this.disk)) {
      throw new Conflict('exists', slug === this.slug ? `${slug} has changed on disk since it was opened` : `there’s already a map ${slug}`, { replace: hash });
    }
    mkdirSync(this.dir, { recursive: true });
    const project = encodeMap({ ...PROJECT, origin: this.origin, base: decodeMap(this.base.bytes), edits: structuredClone(this.edits) });
    // both written before either replaces what's there; the map goes last, since it's what a project is held to
    const tmp = `.${randomBytes(6).toString('hex')}.tmp`, todo = [[projectFileOf(key, this.dir), project], [file, built.bytes]];
    try {
      for (const [to, bytes] of todo) writeFileSync(to + tmp, bytes, { flag: 'wx' });
      for (const [to] of todo) renameSync(to + tmp, to);
    } catch (e) {
      for (const [to] of todo) try { unlinkSync(to + tmp); } catch { /* not written, or already in place */ }
      throw new Refused(`it couldn’t be saved: ${e.message}`);
    }
    Object.assign(this, { slug, key, built, disk: sha(built.bytes), savedEdits: this.edits, note: '' });
    this.rev++;
    return file;
  }

  state() {
    const D = this.built.data, e = this.edits;
    const added = (p) => p.from < 0;
    return {
      rev: this.rev, key: this.key, slug: this.slug, gone: e.gone.length, moved: Object.keys(e.at).length, added: e.added.length, name: D.name, biome: D.biome, size: D.size, half: D.half, playBound: D.playBound,
      origin: this.origin, note: this.note, wrong: this.built.wrong, dirty: this.dirty, canUndo: this.past.length > 0, canRedo: this.future.length > 0,
      flags: D.flags.map((f, i) => ({ letter: f.name, title: f.title, x: f.x, y: f.y, z: f.z, level: e.flags[i].level, added: added(e.flags[i]) })),
      hqs: D.hqs.map(({ x, y, z }) => ({ x, y, z })),
      spawns: e.spawns.map((v) => ({ type: v.type, team: v.team, x: v.x, z: v.z, yaw: v.yaw, field: v.field, added: added(v) })),
    };
  }
}

// which object each box and list entry of the compiled map is, and where each object is now: what the page picks by
function ownersOf(base, edits, D) {
  const uids = [], index = new Map(), info = [];
  const idOf = (uid) => {
    if (uid === undefined || uid === null) return -1;
    if (!index.has(uid)) {
      index.set(uid, uids.length); uids.push(uid);
      const o = base.objects.byUid.get(uid), added = edits.added.find((a) => a.uid === uid);
      info.push({ uid, kind: o?.kind ?? 'house', label: o?.label ?? CATALOGUE[added.house].name, b: [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity] });
    }
    return index.get(uid);
  };
  const grow = (k, x0, y0, z0, x1, y1, z1) => { const b = info[k].b; b[0] = Math.min(b[0], x0); b[1] = Math.min(b[1], y0); b[2] = Math.min(b[2], z0); b[3] = Math.max(b[3], x1); b[4] = Math.max(b[4], y1); b[5] = Math.max(b[5], z1); };
  const tomb = (b) => b.min[1] === -99 && b.max[1] === -98.99, dormant = new Set(D.dormant);
  const boxes = D.boxes.map((b, id) => {
    if (tomb(b)) return -1;
    const k = idOf(id < base.boxCount ? base.objects.list[base.objects.ofBox[id]]?.uid : b[OWNER]);
    if (k >= 0 && !dormant.has(id)) grow(k, ...b.min, ...b.max);   // (a mast's fall paths lie dormant: not its outline)
    return k;
  });
  const lists = {};
  for (const name of ['bushes', 'props', 'wires', 'plots']) {
    lists[name] = D[name].map((e) => {
      const own = e[OWNER], k = idOf(typeof own === 'number' ? base.objects.list[own]?.uid : own);
      if (k >= 0) { const r = name === 'plots' ? Math.hypot(e.hx, e.hz) : name === 'wires' ? 2 : (e.r ?? 0.4); grow(k, e.x - r, e.y ?? 0, e.z - r, e.x + r, (e.y ?? 0) + (e.h ?? 1), e.z + r); }
      return k;
    });
  }
  // a house's pivot and pose, for an outline that follows a drag before the server has the move
  for (const o of info) {
    if (o.kind !== 'house') continue;
    const added = edits.added.find((a) => a.uid === o.uid), base0 = base.objects.byUid.get(o.uid)?.shape;
    o.at = added?.at ?? edits.at[o.uid] ?? { dx: 0, dz: 0, deg: 0 };
    const part = !base0 && added && catalogueHouse(added.house, added.seed, D.biome), home = base0 ?? (part && shapeOf(part.buildings, part.boxes));   // (one placed here: as the catalogue builds it)
    if (home) { o.pivot = [home.px, home.pz]; o.home = home.bounds; }
    else { o.pivot = null; }
    o.move = { step: 1, turns: true, free: true };   // (free: any angle, in whole degrees - the others turn by quarters)
  }
  for (const o of info) {   // everything else that moves: its step, whether it turns, where it was
    const b = base.objects.byUid.get(o.uid), rule = b && MOVES[b.kind];
    if (!rule) continue;
    o.move = { step: rule.step, turns: !!rule.turns || !!b.free, free: !!b.free }; o.at = edits.at[o.uid] ?? (b.free ? { dx: 0, dz: 0, deg: 0 } : { dx: 0, dz: 0, turns: 0 });
    o.pivot = pivotOf(b, rule.step); o.home = [b.x0, b.z0, b.x1, b.z1];
    if (b.kind === 'field') {   // its own rectangle, turned about its middle (deg0: how it lies at home)
      const p = base.live.plots[b.lists.plots[0]];
      o.pivot = [p.x, p.z]; o.home = [p.x - p.hx, p.z - p.hz, p.x + p.hx, p.z + p.hz]; o.deg0 = Math.atan2(-p.uz, p.ux) * 180 / Math.PI;
    }
    if (b.kind === 'mast') { const t = base.live.towers[b.lists.towers[0]], r = 4.7; o.pivot = [t.x, t.z]; o.home = [t.x - r, t.z - r, t.x + r, t.z + r]; }
  }
  // the roads, and the way bots go from each HQ to each flag, driving
  const m = liveMap(decodeMap(encodeMap(D)));
  // a map's own road: the points it's edited by (its first drag makes it a new road), or why it can't be
  const baseFit = (id) => { const k = /^base:(\d+)$/.exec(id)?.[1]; if (k === undefined) return {}; const f = roadFit(base, Number(k)); return typeof f === 'string' ? { fixed: f } : { fit: f }; };
  const roads = D.roads.map((r) => ({ id: r[OWNER], pts: r.pts.filter((_, k) => k % 2 === 0 || k === r.pts.length - 1), path: !!r.path, infantry: !!r.infantry, track: !!r.track, ctrl: edits.roads.find((q) => q.uid === r[OWNER])?.ctrl ?? null, ...baseFit(r[OWNER]) }));
  // the town's streets, listed with the roads (picked, taken away and reshaped the same way): street: true, half its width
  for (const st of D.town?.streets ?? []) {
    const id = st[OWNER], k = /^town:(\d+)$/.exec(id)?.[1], f = k === undefined ? null : streetFit(base, Number(k));
    roads.push({ id, pts: st.pts, street: true, half: st.half, ctrl: edits.streets.find((q) => q.uid === id)?.ctrl ?? null, ...(f === null ? {} : typeof f === 'string' ? { fixed: f } : { fit: f }) });
  }
  const routes = [];
  m.hqs.forEach((h, team) => m.flags.forEach((f, i) => { const pts = routeToFlag(m, h.x, h.z, f, true); routes.push({ team, flag: i, pts: pts ? [[h.x, h.z], ...pts, [f.x, f.z]] : null }); }));
  return { uids, info, boxes, ...lists, roads, routes };
}

function readOrigin(o) {
  if (Number.isInteger(o?.seed) && Object.values(BIOMES).some((b) => b.key === o.biome) && Number.isInteger(o.size)) return { seed: o.seed, biome: o.biome, size: o.size };
  if (AUTHORED_LEVELS.some((l) => l.key === o?.level)) return { level: o.level };
  if (typeof o?.slug === 'string' && isSavedMap(`map:${o.slug}`)) return { slug: o.slug };
  return null;
}
