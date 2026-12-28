// What an open editor is, wherever it runs: the document, the battle with nobody in it that's watched on its map, and the calls the
// page makes (client.js `call`). server.js answers them over HTTP on one's own machine; browser-worker.js inside the game's own page.
// Nothing here is Node's.
//   maps: the battle's map store (server/map-store.js) · playing(): the address of a game started on the map, or null
import { Game } from '../../server/game.js';
import { BIOMES } from '../../shared/biomes.js';
import { decodeMap } from '../../shared/mapfile.js';
import { BASE_MAPS, parseLevelKey, isSavedMap } from '../../shared/levels.js';
import { LIMITS } from '../../server/mapcheck.js';
import { Conflict } from './document.js';
import { Refused } from './model.js';
import { MARKS } from './marks.js';
import { CATALOGUE, catalogueHouse } from './houses.js';
import { BRUSHES } from './roads.js';
import { PAINTS, BARREL_LOOKS } from './paint.js';
import { PIECES } from './pieces.js';

// a key as a game takes it -> what Doc.open takes
export function openingOf(level) {
  const key = parseLevelKey(level);
  if (key === null) throw new Refused(`"${level}" is not a seed, seed@biome, base map or map:<slug>`);
  if (isSavedMap(key)) return { slug: key.slice(4) };
  if (typeof key === 'number') return { seed: key };
  if (key.includes('@')) { const [seed, biome] = key.split('@'); return { seed: Number(seed), biome }; }
  return { level: key };
}

// a catalogue house's boxes, for its thumbnail on the shelf (the page draws them): [x0, y0, z0, x1, y1, z1, kind], round its middle
const boxesOf = new Map();
function houseBoxes(key) {
  if (!boxesOf.has(key)) {
    const { boxes } = catalogueHouse(key, 1, 'countryside'), live = boxes.filter((b) => b.min[1] > -50);
    const cx = (Math.min(...live.map((b) => b.min[0])) + Math.max(...live.map((b) => b.max[0]))) / 2, cz = (Math.min(...live.map((b) => b.min[2])) + Math.max(...live.map((b) => b.max[2]))) / 2, y = Math.min(...live.map((b) => b.min[1]));
    const r = (v) => Math.round(v * 100) / 100;
    boxesOf.set(key, live.map((b) => [r(b.min[0] - cx), r(b.min[1] - y), r(b.min[2] - cz), r(b.max[0] - cx), r(b.max[1] - y), r(b.max[2] - cz), b.kind]));
  }
  return boxesOf.get(key);
}

const base64 = (bytes) => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return btoa(s); };

export function createSession({ doc, maps, playing = () => null }) {
  // the battle with nobody in it
  const info = (built = doc.built) => ({ key: doc.key, name: built.data.name, seed: built.data.seed, biome: built.data.biome, respawn: built.data.saved?.respawn ?? undefined, tickets: built.data.saved?.tickets, bots: built.data.saved?.bots, strike: built.data.saved?.strike, bytes: built.bytes });
  const savedMaps = new Map([[doc.key, info()]]);
  const game = new Game({ levels: [doc.key], savedMaps, maps, bots: 0, weather: 'clear', startHour: 11, dayMinutes: 0, log: () => {} });
  let shown = doc.built, unshown = 0;
  // what's watched: the document's map, or one a drag is trying out (built.data is the same map's)
  const show = (built = doc.built) => {
    if (shown === built) return;
    savedMaps.clear(); savedMaps.set(doc.key, info(built));
    game.levels = [doc.key]; game.levelIndex = 0;
    game.loadMap(doc.key);
    game.restartRound();   // sends everyone watching the new map
    shown = built;
  };

  let baseFor = null, baseHeights = null;
  const baseGround = () => {
    if (baseFor !== doc.base) { baseHeights = base64(new Uint8Array(Float32Array.from(decodeMap(doc.base.bytes).heights).buffer)); baseFor = doc.base; }
    return baseHeights;
  };
  const state = (more = {}, quick = false) => ({ ok: true, ...doc.state({ quick }), hash: game.mapFile.hash, round: game.round, playing: playing(), ...more });
  const reads = {
    state: () => state(),
    objects: () => ({ ok: true, hash: game.mapFile.hash, ...doc.built.owners }),
    ground: () => ({ ok: true, hash: game.mapFile.hash, heights: baseGround() }),   // the base's heights, for the page's restore brush
    catalog: () => ({
      ok: true, brushes: BRUSHES, paints: PAINTS, looks: BARREL_LOOKS, pieces: Object.entries(PIECES).map(([key, p]) => ({ key, ...p })), houses: Object.entries(CATALOGUE).map(([key, c]) => ({ key, name: c.name, w: c.w, d: c.d, barn: !!c.barn, boxes: houseBoxes(key) })), marks: Object.entries(MARKS).map(([key, c]) => ({ key, name: c.name })), maps: doc.list(), recover: doc.recoverable(), levels: BASE_MAPS.map(({ key, name }) => ({ key, name })), limits: LIMITS,
      biomes: Object.values(BIOMES).filter((b) => !b.planned).map((b) => ({ key: b.key, name: b.name, size: b.size ?? 400 })),
    }),
  };
  const current = (b) => { if (b.rev !== doc.rev) throw new Conflict('stale', 'the map has changed since (another tab?)', { state: state() }); };
  const writes = {
    open(b) { doc.open(b.what, { discard: b.discard === true }); show(); return state(); },
    preview(b) {
      current(b);
      if (b.show !== true) return { ok: true, why: doc.preview(b.op) };
      // a drag: the map it would make is shown as it goes (unless the page has since said it's done with it)
      const { why, built } = doc.tryOut(b.op);
      if (Number.isInteger(b.seq) && b.seq > unshown) show(built ?? doc.built);
      return { ok: true, why };
    },
    unpreview(b) { if (Number.isInteger(b.seq)) unshown = Math.max(unshown, b.seq); show(); return { ok: true }; },
    edit(b) { current(b); doc.edit(b.op); show(); return state({ became: doc.became }, true); },   // (the check follows: GET state)
    undo(b) { current(b); doc.undo(); show(); return state({}, true); },
    redo(b) { current(b); doc.redo(); show(); return state({}, true); },
    jump(b) { current(b); doc.jump(b.n); show(); return state({}, true); },   // through the history: n steps back (< 0) or on
    save(b) { current(b); const file = doc.save(String(b.slug ?? ''), { replace: b.replace ?? null }); show(); return state({ file }); },
  };
  return { doc, game, reads, writes, state, current, show };
}

// a battle of bots on a map: how many and how many rounds, from what the page asked
export const trialOf = (b) => ({ seconds: 180, bots: Number.isInteger(b.bots) && b.bots >= 2 && b.bots <= 64 ? b.bots : 16, rounds: Number.isInteger(b.rounds) && b.rounds >= 1 && b.rounds <= 8 ? b.rounds : 1 });

// a call carried out -> { status, out } as the page takes it (what's refused is an answer too; anything else is the editor's own fault)
export async function answer(fn, b, log = console.error) {
  try { return { status: 200, out: await fn(b) }; } catch (e) {
    if (e instanceof Conflict) return { status: 409, out: { ok: false, code: e.code, error: e.message, ...e.more } };
    if (e instanceof Refused) return { status: 422, out: { ok: false, error: e.message } };
    log(`[editor] ${e.stack || e}`);
    return { status: 500, out: { ok: false, error: `the editor failed: ${e.message}` } };
  }
}
