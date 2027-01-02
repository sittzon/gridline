// The document the editor has open: a base, the edits with their undo, and what's saved of it. A saved map is two files:
//   <slug>.glmap        what the game loads: the map as compiled
//   <slug>.glproject    to carry on editing: the base and the edits. Only believed while compiling it still
//                       gives that .glmap byte for byte; otherwise the .glmap is opened as a base of its own.
// Where they're kept is the store's business: the maps folder (disk.js, the editor on one's own machine) or the player's
// browser (browser-store.js). Nothing here is Node's: the game's page runs it in a worker (browser-worker.js).
//   store: { list() -> [slugs], read(slug, 'map' | 'project') -> bytes or null, write(slug, map, project) -> what to call it,
//            kept() -> bytes or null, keep(bytes), drop() (the unsaved work), hash(bytes) -> text, near }
//   near: a project is believed too when its map comes out the same but for the last digits of its numbers (alike): another
//         browser, or the same one a version on, rounds them its own way
import { generateMap } from '../../shared/mapgen.js';
import { encodeMap, decodeMap } from '../../shared/mapfile.js';
import { BIOMES, biomeOf } from '../../shared/biomes.js';
import { BASE_MAPS, SAVED_VERSION, parseLevelKey, levelDefinition, isSavedMap, savedMapName, seededLevel } from '../../shared/levels.js';
import { checkMap, LIMITS } from '../../server/mapcheck.js';
import { openBase, upToDate, applyOp, compile, readEdits, Refused, OWNER, roadFit, streetFit, baseHouse, baseWidth, baseBreadth, TIGHT } from './model.js';
import { CATALOGUE, catalogueHouse, shapeOf, homeOf } from './houses.js';
import { joinedTo } from './joins.js';
import { MARKS, CELL as MARK_CELL, catalogueMark } from './marks.js';
import { MOVES, pivotOf } from './things.js';
import { PIECES, STEP as PIECE_STEP, pieceOf, rectOfPiece } from './pieces.js';
import { PAINTS } from './paint.js';
import { lookOf } from '../../shared/barrels.js';
import { liveMap, ROAD_HALF, BRIDGE_HALF } from '../../shared/map.js';
import { SIZES } from '../../shared/outcrops.js';
import { frameAbout, toWorldX, toWorldZ } from '../../shared/frames.js';
import { ground } from './brush.js';
import { routeToFlag } from '../../server/routes.js';

const PROJECT = { format: 'gridline-project', version: 1 };
const UNTITLED = 'map:untitled';
const HISTORY = 500;

// a refusal the page can act on: code says what it could do about it
export class Conflict extends Refused {
  constructor(code, why, more = {}) { super(why); this.code = code; this.more = more; }
}

function keyOf(slug) {
  const key = parseLevelKey(`map:${slug}`);
  if (!isSavedMap(key) || key !== `map:${slug}`) throw new Refused('a map’s file name is 1-40 of a-z, 0-9 and dashes between them');
  return key;
}
// A map's own rules, as saved (respawn times, starting tickets, bots; null: the server's own); an edit's set wins over
// the base's (edits.respawn / tickets / bots, model.js)
const RULES = ['respawn', 'tickets', 'bots', 'strike', 'airdrop'];
const rulesOf = (saved) => ({ respawn: saved?.respawn ?? null, tickets: saved?.tickets ?? null, bots: saved?.bots ?? null, strike: saved?.strike ?? null, airdrop: saved?.airdrop ?? null });
const withEdits = (rules, e) => Object.fromEntries(RULES.map((k) => [k, e[k] !== undefined ? e[k] : rules[k]]));
// as a saved map under its key (tickets and bots only when set: a map without them is what it always was, to the byte)
function sealed(D, key, rules) {
  D.level = key; D.name = savedMapName(key);
  D.saved = { version: SAVED_VERSION, respawn: rules?.respawn ?? null, ...(rules?.tickets != null && { tickets: rules.tickets }), ...(rules?.bots != null && { bots: rules.bots }), ...(rules?.strike && Object.keys(rules.strike).length && { strike: rules.strike }), ...(rules?.airdrop?.some(Boolean) && { airdrop: rules.airdrop }) };
  return encodeMap(D);
}

const sameBytes = (a, b) => { if (a.length !== b.length) return false; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false; return true; };
// two maps' data the same but for how an engine rounds: everything there in both, each number within a billionth of a metre or so
const NEAR = 1e-9;
export function alike(a, b) {
  if (typeof a === 'number' && typeof b === 'number') return Object.is(a, b) || Math.abs(a - b) <= NEAR * Math.max(1, Math.abs(a));
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return a === b;
  if (ArrayBuffer.isView(a) || Array.isArray(a)) {
    if (a.length !== b?.length) return false;
    for (let i = 0; i < a.length; i++) if (!alike(a[i], b[i])) return false;
    return true;
  }
  const k = Object.keys(a);
  return k.length === Object.keys(b).length && k.every((x) => Object.hasOwn(b, x) && alike(a[x], b[x]));
}

// the name a project's file was saved under, if any
export const nameIn = (bytes) => { try { const { slug } = decodeMap(bytes); return isSavedMap(`map:${slug}`) ? slug : null; } catch { return null; } };

export class Doc {
  constructor(store) {
    this.store = store;
    this.base = null;
    this.rev = 0; this.land = 0;   // (land: another base than the one before)
  }
  get dirty() { return !!this.base && this.edits !== this.savedEdits; }
  list() { return this.store.list().filter((slug) => isSavedMap(`map:${slug}`)).sort(); }

  // what: { seed, biome?, size? } | { level: a base map's key } | { slug: a saved map } | { autosave } (the work kept) |
  // { bytes, name }: a map or project handed over as a file (a project opens with its edits, unsaved; a map as land to start from)
  open(what, { discard = false } = {}) {
    if (this.dirty && !discard) throw new Conflict('unsaved', 'this map has changes that aren’t saved');
    if (what?.slug !== undefined) return this.openSaved(what.slug);
    if (what?.autosave !== undefined) return this.openAutosave();
    if (what?.bytes !== undefined) return this.openFile(what.bytes, what.name);
    let layout, origin;
    if (what?.level !== undefined) {
      if (!BASE_MAPS.some((l) => l.key === what.level)) throw new Refused('no such base map');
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
    this.begin(sealed(data, UNTITLED, { respawn: layout.respawn ? structuredClone(layout.respawn) : null }), { origin });
  }
  openSaved(slug) {
    const key = keyOf(slug), file = this.store.read(slug, 'map');
    if (!file) throw new Refused(`there’s no saved map ${slug}`);
    const wrong = checkMap(() => decodeMap(file), key);
    if (wrong) throw new Refused(`${slug} isn’t a map the game can play: ${wrong}`);
    let note = '', from = null;
    const stood = decodeMap(file).vehicleSpawns;
    try {
      const kept = this.store.read(slug, 'project');
      if (kept) {
        const P = decodeMap(kept);
        if (P?.format !== PROJECT.format || P.version !== PROJECT.version) throw new Refused('not a project this editor reads');
        const bytes = encodeMap(P.base);
        // a base may have what an edit put right (a flag no road reached), so it's only what it compiles to that counts
        const base = openBase(bytes, stood), edits = readEdits(base, P.edits);
        const made = sealed(compile(base, edits), key, withEdits(rulesOf(P.base.saved), edits));
        if (!sameBytes(made, file) && !(this.store.near && alike(decodeMap(made), decodeMap(file)))) throw new Refused('it no longer makes the map that’s saved');
        from = { bytes, edits, origin: readOrigin(P.origin) };
      }
    } catch (e) {
      note = `${slug}.glproject wasn’t used (${e instanceof Refused ? e.message : 'it can’t be read'}): the saved map is the starting point now`;
    }
    this.begin(from?.bytes ?? file, { origin: from?.origin ?? { slug }, edits: from?.edits, slug, disk: this.store.hash(file), note, stood });
  }
  begin(bytes, { origin, edits = null, slug = null, disk = null, note = '', stood = null }) {
    bytes = seedLand(bytes);
    const base = openBase(bytes, stood), start = edits ?? base.edits, rules = rulesOf(decodeMap(bytes).saved);
    const key = slug ? `map:${slug}` : UNTITLED, built = this.build(base, start, key, rules);
    Object.assign(this, { base, rules, origin, slug, key, disk, note, built, edits: start, savedEdits: start, past: [], future: [], pastLabels: [], futureLabels: [], autosaved: start, tried: null });
    this.rev++; this.land++;
  }
  build(base, edits, key, rules) {
    const D = compile(base, edits), owners = ownersOf(base, edits, D), bytes = sealed(D, key, withEdits(rules, edits));
    // the check (the game's, as for a saved map: ~50 ms) is made when first asked for, so an edit is shown first
    let wrong;
    const found = { place: null };
    return { bytes, data: decodeMap(bytes), owners, found, get checked() { return wrong !== undefined; }, get wrong() { return (wrong ??= checkMap(() => decodeMap(bytes), key, found)); } };
  }

  // would it go there? nothing changes
  preview(op) {
    try { compile(this.base, applyOp(this.base, this.edits, op)); return null; } catch (e) {
      if (e instanceof Refused) return e.message;
      throw e;
    }
  }
  // the map an operation would make, built but not taken (a drag shows it as it goes); kept, so the same operation
  // taken next is not built again
  tryOut(op) {
    try {
      const edits = applyOp(this.base, this.edits, op), built = this.build(this.base, edits, this.key, this.rules);
      this.tried = { rev: this.rev, op: JSON.stringify(op), edits, built };
      return { why: null, built };
    } catch (e) {
      if (e instanceof Refused) return { why: e.message, built: null };
      throw e;
    }
  }
  edit(op) {
    const t = this.tried, same = t && t.rev === this.rev && t.op === JSON.stringify(op);
    this.tried = null;
    const had = new Set(this.edits.added.map((a) => a.uid));
    if (same) this.take(t.edits, t.built);
    else this.take(applyOp(this.base, this.edits, op));
    this.past.push(this.before); this.pastLabels.push(describe(op));
    if (this.past.length > HISTORY) { this.past.shift(); this.pastLabels.shift(); }
    this.future.length = 0; this.futureLabels.length = 0;
    // a flag's own crate moved is a crate put down from now on: by what name (the page keeps it picked)
    const moved = (op.kind === 'batch' ? op.ops : [op]).filter((o) => o.do === 'move' && /^crate:/.test(o.uid ?? '')), made = moved.length ? this.edits.added.filter((a) => a.piece === 'ammo' && !had.has(a.uid)) : [];
    this.became = Object.fromEntries(moved.map((o, k) => [o.uid, made[k].uid]));
  }
  undo() { this.jump(-1); }
  redo() { this.jump(1); }
  // n steps back (negative) or forward through the history, built once
  jump(n) {
    if (!Number.isInteger(n) || !n) throw new Refused('no such step');
    if (n < 0 ? -n > this.past.length : n > this.future.length) throw new Refused(n < 0 ? 'nothing to undo' : 'nothing to redo');
    let edits = this.edits;
    for (; n < 0; n++) { this.future.push(edits); this.futureLabels.push(this.pastLabels.pop()); edits = this.past.pop(); }
    for (; n > 0; n--) { this.past.push(edits); this.pastLabels.push(this.futureLabels.pop()); edits = this.future.pop(); }
    this.tried = null;
    this.built = this.build(this.base, edits, this.key, this.rules);
    this.edits = edits; this.note = '';
    this.rev++;
  }

  // ---- autosave: the work since the last save, every so often, in one file beside the maps; opened again by
  // { autosave: true } (unsaved still, under the name it had)
  // (a file this session didn't write or recover is another session's work: left for it to be recovered)
  autosave() {
    if (!this.base) return false;
    if (!this.dirty) {
      if (this.autosaveMine) { this.store.drop(); this.autosaveMine = false; }
      this.autosaved = this.edits;
      return false;
    }
    if (this.edits === this.autosaved) return false;
    this.autosaved = this.edits; this.autosaveMine = true;
    this.store.keep(this.project(true));
    return true;
  }
  // the document as one project file (open's `bytes` takes it back); unsaved: named and dated, as the work kept is
  project(named = false) {
    // (stood: where its vehicles stand now. A project opened beside its saved map learns that from the map: openBase)
    return encodeMap({ ...PROJECT, origin: this.origin, base: decodeMap(this.base.bytes), edits: structuredClone(this.edits), ...(named && { slug: this.slug ?? '', name: this.built.data.name, time: Date.now(), stood: structuredClone(this.built.data.vehicleSpawns) }) });
  }
  recoverable() {
    try {
      const P = decodeMap(this.store.kept());
      return P?.format === PROJECT.format ? { name: P.slug || P.name || 'untitled', time: P.time } : null;
    } catch { return null; }
  }
  openAutosave() {
    const file = this.store.kept();
    if (!file) throw new Refused('there’s nothing to recover');
    this.openProject(file, (P) => `recovered from ${new Date(P.time).toLocaleString()}: not saved yet`, true);
    this.autosaved = this.edits; this.autosaveMine = true;
  }
  // a file handed over: a project, or a map (land to start from, under no name yet)
  openFile(bytes, name = 'the file') {
    let D;
    try { D = decodeMap(bytes); } catch { throw new Refused(`${name} isn’t a map or a project of this editor`); }
    if (D?.format === PROJECT.format) return this.openProject(bytes, () => `opened from ${name}: not saved yet`);
    const key = isSavedMap(D?.level) ? D.level : UNTITLED, wrong = checkMap(() => decodeMap(bytes), key);
    if (wrong) throw new Refused(`${name} isn’t a map the game can play: ${wrong}`);
    this.begin(bytes, { origin: key === UNTITLED ? null : { slug: key.slice(4) }, note: '', stood: D.vehicleSpawns });
  }
  // (own: work kept here, over the saved map it was made on; a file from elsewhere may only share its name with one, and asks before it's saved over it)
  openProject(file, note, own = false) {
    let P, base, edits, slug, now, stood = null;
    try {
      P = decodeMap(file);
      if (P?.format !== PROJECT.format || P.version !== PROJECT.version) throw new Error('not a project this editor reads');
      slug = P.slug && isSavedMap(`map:${P.slug}`) ? P.slug : null; now = slug && this.store.read(slug, 'map');
      if (now) try { stood = decodeMap(now).vehicleSpawns; } catch { /* the saved map can't be read: the work kept still can */ }
      if (Array.isArray(P.stood)) stood = P.stood;
      base = encodeMap(P.base); { const b = openBase(base, stood); edits = upToDate(b, readEdits(b, P.edits)); }   // (unsaved work needn't make a map that's been saved: made as edits are now)
    } catch (e) { throw new Refused(`the work kept can’t be read: ${e.message}`); }
    this.begin(base, { origin: readOrigin(P.origin), edits, slug, disk: own && now ? this.store.hash(now) : null, note: note(P), stood });
    this.savedEdits = null;   // (unsaved work)
  }
  // its saved map was taken away: what's open goes on, under no name and unsaved
  unsave() {
    Object.assign(this, { slug: null, key: UNTITLED, disk: null, savedEdits: null, autosaved: null, tried: null, built: this.build(this.base, this.edits, UNTITLED, this.rules) });
    this.rev++;
  }
  take(edits, built = null) {
    this.tried = null;
    this.built = built ?? this.build(this.base, edits, this.key, this.rules);
    this.before = this.edits; this.edits = edits; this.note = '';
    this.rev++;
  }

  // replace: the hash of the file that's to be replaced, as the refusal named it
  save(slug, { replace = null } = {}) {
    const key = keyOf(slug), built = key === this.key ? this.built : this.build(this.base, this.edits, key, this.rules);
    if (built.wrong) throw new Refused(`it can’t be saved while the game couldn’t play it: ${built.wrong}`);
    const now = this.store.read(slug, 'map'), hash = now && this.store.hash(now);
    if (hash && hash !== replace && !(slug === this.slug && hash === this.disk)) {
      throw new Conflict('exists', slug === this.slug && this.disk ? `${slug} has changed on disk since it was opened` : `there’s already a map ${slug}`, { replace: hash });
    }
    const file = this.store.write(slug, built.bytes, this.project());
    Object.assign(this, { slug, key, built, disk: this.store.hash(built.bytes), savedEdits: this.edits, note: '' });
    if (this.autosaveMine) this.autosave();   // (the work kept beside it goes at once: till the next autosave it had been offered as unsaved)
    this.rev++;
    return file;
  }

  // quick: without the check if it isn't made yet (checking: true; the page asks again)
  state({ quick = false } = {}) {
    const D = this.built.data, e = this.edits, check = quick && !this.built.checked ? { checking: true } : { wrong: this.built.wrong, place: this.built.found.place };
    const added = (p) => p.from < 0;
    return {
      rev: this.rev, land: this.land, key: this.key, slug: this.slug, gone: e.gone.length, moved: Object.keys(e.at).length, added: e.added.length, name: D.name, biome: D.biome, size: D.size, half: D.half, playBound: D.playBound,
      ...withEdits(this.rules, e), origin: this.origin, note: this.note, ...check, dirty: this.dirty, canUndo: this.past.length > 0, canRedo: this.future.length > 0, history: { past: this.pastLabels.slice(-40), future: this.futureLabels.slice(-40) },
      flags: D.flags.map((f, i) => ({ letter: f.name, title: f.title, x: f.x, y: f.y, z: f.z, level: e.flags[i].level, added: added(e.flags[i]), bare: e.flags[i].bare?.length ?? 0 })),
      hqs: D.hqs.map(({ x, y, z }, i) => ({ x, y, z, bare: e.hqs[i].bare?.length ?? 0 })),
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
      const o = base.objects.byUid.get(uid), added = edits.added.find((a) => a.uid === uid), crate = /^crate:([fh])(\d+)/.exec(uid);
      if (crate) { info.push({ uid, kind: 'piece', label: PIECES.ammo.name, piece: 'ammo', of: { kind: crate[1] === 'f' ? 'flag' : 'hq', i: Number(crate[2]) }, b: [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity] }); return uids.length - 1; }   // (a flag's or an HQ's own)
      info.push({ uid, kind: o?.kind ?? (added.piece ? 'piece' : added.mark ? 'mark' : 'house'), label: o?.label ?? (added.piece ? PIECES[added.piece].name : added.mark ? MARKS[added.mark].name : added.house ? CATALOGUE[added.house].name : base.objects.byUid.get(added.copy).label), ...(added && { added: true }), ...(added?.piece && { piece: added.piece, ...(added.len && { len: added.len }), ...(added.seed !== undefined && { seed: added.seed }) }), ...(added?.house && { house: added.house }), ...(added?.mark && { mark: added.mark }), ...(added?.copy && { copy: added.copy }), b: [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity] });
    }
    return index.get(uid);
  };
  const grow = (k, x0, y0, z0, x1, y1, z1) => { const b = info[k].b; b[0] = Math.min(b[0], x0); b[1] = Math.min(b[1], y0); b[2] = Math.min(b[2], z0); b[3] = Math.max(b[3], x1); b[4] = Math.max(b[4], y1); b[5] = Math.max(b[5], z1); };
  const tomb = (b) => b.min[1] === -99 && b.max[1] === -98.99, dormant = new Set(D.dormant);
  const boxes = D.boxes.map((b, id) => {
    if (tomb(b)) return -1;
    const k = idOf(id < base.boxCount ? base.objects.list[base.objects.ofBox[id]]?.uid ?? b[OWNER] : b[OWNER]);
    if (k >= 0 && !dormant.has(id)) grow(k, ...b.min, ...b.max);   // (a mast's fall paths lie dormant: not its outline)
    return k;
  });
  const lists = {};
  for (const name of ['bushes', 'props', 'wires', 'plots']) {
    lists[name] = D[name].map((e) => {
      const own = e[OWNER], k = idOf(typeof own === 'number' ? base.objects.list[own]?.uid : own);
      if (k >= 0) { const r = name === 'plots' ? Math.hypot(e.hx, e.hz) : name === 'wires' ? 2.3 : (e.r ?? 0.4); grow(k, e.x - r, e.y ?? 0, e.z - r, e.x + r, (e.y ?? 0) + (e.h ?? 1), e.z + r); }
      return k;
    });
  }
  // trenches, shell holes and outcrops: which each of the live map's is (map.trenches, .shellHoles, .outcrops), and the land each is on
  const land = ground(D).at;
  for (const [name, list] of [['trenches', D.earthworks?.trenches], ['shellHoles', D.earthworks?.holes], ['outcrops', D.outcrops], ['walls', D.walls]]) lists[name] = (list ?? []).map((e) => {
    const k = idOf(e[OWNER]), a = edits.added.find((q) => q.uid === e[OWNER]), [x0, z0, x1, z1] = rectOfPiece(a), f = frameAbout(a.at.deg * Math.PI / 180, 0, 0, a.at.dx, a.at.dz);
    for (const [u, v] of [[x0, z0], [x1, z0], [x1, z1], [x0, z1], [0, 0]]) { const x = toWorldX(f, u, v), z = toWorldZ(f, u, v), y = land(x, z); grow(k, x, y, z, x, y + (SIZES[a.piece]?.high ?? (a.piece === 'wall' ? 1.1 : 0.5)), z); }
    return k;
  });
  // a house's pivot and pose, for an outline that follows a drag before the server has the move
  for (const o of info) {
    if (o.kind !== 'house') continue;
    const added = edits.added.find((a) => a.uid === o.uid), base0 = base.objects.byUid.get(o.uid)?.shape;
    o.at = added?.at ?? edits.at[o.uid] ?? { dx: 0, dz: 0, deg: 0 };
    const part = !base0 && added?.house && catalogueHouse(added.house, added.seed, D.biome), home = base0 ?? (added?.copy ? baseHouse(base, added.copy).shape : part && shapeOf(part.buildings, part.boxes));   // (one placed here: as the catalogue builds it, or its original stood)
    if (home) { o.pivot = [home.px, home.pz]; Object.assign(o, homeOf(home)); }
    else { o.pivot = null; }
    const mates = joinedTo(edits.joins, o.uid); if (mates.size > 1) { mates.delete(o.uid); o.joined = [...mates]; }
    o.move = { step: 1, turns: true, free: true };   // (free: any angle, in whole degrees - the others turn by quarters)
  }
  for (const o of info) {   // a catalogue landmark: whole cells, no turning; its reach as the catalogue builds it
    if (o.kind !== 'mark') continue;
    const added = edits.added.find((a) => a.uid === o.uid), M = catalogueMark(added.mark, added.seed, base.biome, openBase);
    o.at = added.at; o.pivot = M.centre; o.home = M.bounds; o.move = { step: MARK_CELL, turns: false, free: false };
  }
  for (const o of info) {   // a fence, coil, light or pole put down: any angle, its outline as it lies (deg0, or the page draws the box round it)
    if (o.kind !== 'piece') continue;
    const a = edits.added.find((q) => q.uid === o.uid) ?? { piece: o.piece, at: crateAt(D, o.uid) };
    o.at = a.at; o.pivot = [0, 0]; o.home = rectOfPiece(a); o.deg0 = 0; o.move = { step: PIECE_STEP, turns: true, free: true };
  }
  for (const o of info) {   // everything else that moves: its step, whether it turns, where it was
    const b = base.objects.byUid.get(o.uid), rule = b && MOVES[b.kind];
    if (!rule) continue;
    o.move = { step: rule.step, turns: !!rule.turns || !!b.free, free: !!b.free }; o.at = edits.at[o.uid] ?? (b.free ? { dx: 0, dz: 0, deg: 0 } : { dx: 0, dz: 0, turns: 0 });
    o.pivot = pivotOf(b, rule.step); o.home = [b.x0, b.z0, b.x1, b.z1];
    const slim = pieceOf(base.live, b);
    if (slim) {   // a fence, coil, light or pole of the map's own: its outline and its knob the way it lies (deg0), and what a copy of it is
      const R = PIECES[slim.piece].rect, [x, z] = o.pivot;
      o.home = [x + R[0], z + R[1], x + R[2], z + R[3]]; o.deg0 = o.knob = slim.deg; o.like = slim.piece;
    }
    const drum = b.kind === 'prop' && b.lists.props?.length === 1 ? base.live.props[b.lists.props[0]] : null;
    if (drum?.t === 'barrel') o.look = edits.looks[o.uid] ?? lookOf(drum);
    if (b.kind === 'field') {   // its own rectangle, turned about its middle (deg0: how it lies at home)
      const p = base.live.plots[b.lists.plots[0]];
      o.pivot = [p.x, p.z]; o.home = [p.x - p.hx, p.z - p.hz, p.x + p.hx, p.z + p.hz]; o.deg0 = Math.atan2(-p.uz, p.ux) * 180 / Math.PI;
    }
    if (b.kind === 'mast') {   // its middle, the square round its feet (deg0: how it stands turned at home), and its fall paths for the page to draw
      const t = base.live.towers[b.lists.towers[0]], r = 4.7;
      o.pivot = [t.x, t.z]; o.home = [t.x - r, t.z - r, t.x + r, t.z + r]; o.deg0 = (t.yaw ?? 0) * 180 / Math.PI;
      o.fall = t.lay.map((secs) => secs.map(({ y0, y1, along, lat, tw }) => ({ y0, y1, along, lat, tw })));
    }
  }
  // the roads, and the way bots go from each HQ to each flag, driving
  const m = liveMap(decodeMap(encodeMap(D)));
  // a map's own road: the points it's edited by (its first drag makes it a new road), or why it can't be
  const baseFit = (id) => { const k = /^base:(\d+)$/.exec(id)?.[1]; if (k === undefined) return {}; const f = roadFit(base, Number(k)); return typeof f === 'string' ? { fixed: f } : { fit: f }; };
  // how wide its bridges are (width), on a road that has any: the whole road's, split at a junction or not
  const spanned = new Set(D.roads.filter((r) => r.bridges.length).map((r) => r[OWNER]));
  // and how wide the road itself is asked to be (road), how wide it is at its widest (widest) and how many metres of it are narrower for
  // what stands beside it (tight); `over`: half its width, for picking it anywhere on it
  const legs = new Map();
  for (const r of D.roads) (legs.get(r[OWNER]) ?? legs.set(r[OWNER], []).get(r[OWNER])).push(r);
  const widthOf = (id) => {
    const mine = legs.get(id), over = Math.max(...mine.map((r) => Math.max(ROAD_HALF, ...(r.wide ?? []))));
    return {
      ...(spanned.has(id) && { width: 2 * Math.max(...mine.flatMap((r) => r.bridges.map((b) => b.half ?? BRIDGE_HALF))), firm: mine.every((r) => r.bridges.every((br) => br.deck.every((q) => !D.boxes[q].destructible))) }),
      ...(!mine[0].path && !mine[0].infantry && { road: edits.broad[id] ?? baseBreadth(base, id), widest: 2 * over, tight: Math.round(mine.reduce((s, r) => s + (r[TIGHT] ?? 0), 0)), over }),
    };
  };
  const roads = D.roads.map((r) => ({ id: r[OWNER], ...widthOf(r[OWNER]), pts: r.pts.filter((_, k) => k % 2 === 0 || k === r.pts.length - 1), path: !!r.path, infantry: !!r.infantry, track: !!r.track, ctrl: edits.roads.find((q) => q.uid === r[OWNER])?.ctrl ?? null, ...baseFit(r[OWNER]) }));
  // the town's streets, listed with the roads (picked, taken away and reshaped the same way): street: true, half its width
  for (const st of D.town?.streets ?? []) {
    const id = st[OWNER], k = /^town:(\d+)$/.exec(id)?.[1], f = k === undefined ? null : streetFit(base, Number(k));
    roads.push({ id, pts: st.pts, street: true, half: st.half, ctrl: edits.streets.find((q) => q.uid === id)?.ctrl ?? null, ...(f === null ? {} : typeof f === 'string' ? { fixed: f } : { fit: f }) });
  }
  const routes = [];
  m.hqs.forEach((h, team) => m.flags.forEach((f, i) => { const pts = routeToFlag(m, h.x, h.z, f, true); routes.push({ team, flag: i, pts: pts ? [[h.x, h.z], ...pts, [f.x, f.z]] : null }); }));
  return { uids, info, boxes, ...lists, roads, routes };
}

// where a flag's or an HQ's own ammo crate stands, as a piece put down there would be placed
function crateAt(D, uid) {
  const b = D.boxes.find((q) => q[OWNER] === uid), f = b.fr === undefined ? null : D.frames[b.fr], to = (v) => Math.round(v * 20) / 20;
  const deg = f ? Math.round(f.yaw * 180 / Math.PI) : b.max[0] - b.min[0] > b.max[2] - b.min[2] ? 0 : 90;
  return { dx: to((b.min[0] + b.max[0]) / 2), dz: to((b.min[2] + b.max[2]) / 2), deg: (deg % 360 + 360) % 360 };
}
// a step of the history, in a few words
function describe(op) {
  if (op.kind === 'batch') {
    const tools = new Set(op.ops.map((o) => (o.kind === 'ground' ? o.tool : null)));
    return tools.size === 1 && !tools.has(null) ? `${[...tools][0]} brush` : op.ops.every((o) => o.do === 'move') ? `move ${op.ops.length}` : op.ops.every((o) => o.do === 'width') ? 'road width' : op.ops.every((o) => o.do === 'remove') ? `take ${op.ops.length} away`
      : op.ops.every((o) => o.kind === 'piece' && o.piece === op.ops[0].piece) ? `${op.ops.length} x ${PIECES[op.ops[0].piece]?.name.toLowerCase()}` : `${op.ops.length} at once`;
  }
  if (op.kind === 'ground') return `${op.tool} brush`;
  if (op.kind === 'paint') return `${op.do === 'put' ? 'put down' : op.do} ${op.what === 'all' ? 'everything' : PAINTS.find((p) => p.key === op.what)?.name.toLowerCase() ?? op.what}`;
  if (op.kind === 'level') return op.tickets !== undefined ? 'tickets' : op.bots !== undefined ? 'bots' : op.strike !== undefined ? 'strike settings' : op.airdrop !== undefined ? 'airdrop route' : 'vehicle return times';
  if (op.kind === 'house') return op.copy ? 'copy a house' : `new ${CATALOGUE[op.house]?.name.toLowerCase() ?? 'house'}`;
  if (op.kind === 'piece') return `new ${PIECES[op.piece]?.name.toLowerCase() ?? 'piece'}`;
  if (op.kind === 'mark') return `new ${MARKS[op.mark]?.name.toLowerCase() ?? 'landmark'}`;
  if (op.do === 'firm') return op.firm ? 'unbreakable bridge' : 'breakable bridge';
  if (op.do === 'width') return op.road !== undefined ? 'road width' : 'bridge width';
  if (op.do === 'join' || op.do === 'bring') return 'join houses';
  if (op.do === 'apart') return 'take houses apart';
  if (op.do === 'length') return 'size';
  if (op.do === 'shape') return 'another shape';
  if (op.do === 'crates') return 'own ammo crates back';
  const what = /^crate:/.test(op.uid ?? '') ? 'ammo crate' : op.kind === 'object' ? String(op.uid).replace(/:\d+$/, '').replace(/^base$/, 'road') : op.kind === 'road' && op.street ? 'street' : op.kind;
  return `${{ add: 'new', remove: 'take away', move: 'move', turn: 'turn', set: 'change', home: 'send home', adopt: 'reshape', restore: 'put back' }[op.do] ?? op.do} ${what}`;
}
// A base whose land beyond the square isn't the generator's (a map saved before the skirt, or worked out at load from
// its edge alone: skirt.gen 0) but whose land is a generated seed's, at the same biome and size: that seed's own far
// land, its rivers and valleys running on, as a map opened from a seed has (shared/skirt.js buildSkirt keeps it and
// blends it onto the edge after every edit). Anything else is left as it is; ~1-3 s, once, when such a map is opened.
function seedLand(bytes) {
  const D = decodeMap(bytes);
  if (D.skirt?.gen || !Number.isInteger(D.seed) || !BIOMES[D.biome] || BIOMES[D.biome].planned) return bytes;
  let G;
  try { G = generateMap(seededLevel(`${D.seed}@${D.biome}`, D.seed, D.biome, D.size)); } catch { return bytes; }
  if (G.size !== D.size || G.half !== D.half || !G.skirt?.gen) return bytes;
  D.skirt = G.skirt;
  return encodeMap(D);
}

function readOrigin(o) {
  if (Number.isInteger(o?.seed) && Object.values(BIOMES).some((b) => b.key === o.biome) && Number.isInteger(o.size)) return { seed: o.seed, biome: o.biome, size: o.size };
  if (BASE_MAPS.some((l) => l.key === o?.level)) return { level: o.level };
  if (typeof o?.slug === 'string' && isSavedMap(`map:${o.slug}`)) return { slug: o.slug };
  return null;
}
