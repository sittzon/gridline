// Is this a map the game can play, all round and every round? A saved map (maps/*.glmap) is data from a file: it may
// be hand-made, damaged or someone else's, and what's in it indexes arrays, sizes loops and is written into the HUD
// and the commander's terminal. So the schema is closed: every field is known, every number has a range, every id
// points at something, every string is from a set or a pattern. Checked once, before the server listens.
//
// A new field in generateMap's data goes into the schema too (test/savedmaps.test.js saves a map of every biome).
import { liveMap, supportCosts, KIND, TOWER_BREAKS, BRIDGE_HALF, ROAD_HALF, ROAD_WIDEST } from '../shared/map.js';
import { BRIDGE_WIDEST } from '../shared/gen/roads.js';
import { BIOMES } from '../shared/biomes.js';
import { FLAG, TEAM_NAMES, PASS } from '../shared/constants.js';
import { dropFault } from '../shared/flyover.js';
import { LINK, MOST } from '../shared/trenches.js';
import { MOST_OUTCROPS, SIZES } from '../shared/outcrops.js';
import { GARDEN } from '../shared/walls.js';
import { VT, VDEF } from '../shared/vehicles.js';
import { SAVED_VERSION, LEVEL_RULES, STRIKE_RULES, savedMapName } from '../shared/levels.js';
import { routeToFlag, roadBreak } from './routes.js';
import { worldBounds } from '../shared/frames.js';
import { SKIRT } from '../shared/skirt.js';

// the limits the game has (docs/map-editor-plan.md says where each comes from)
export const LIMITS = { boxes: 32767, vehicles: 254, flags: 6, pads: 24, plots: 6, sandbags: 4000, size: [400, 1000], landmarks: 8 };   // landmarks: oil fields, forts, radar stations, each
const DENSE = { cellEntries: 300000, boxesInACell: 1200, roadPointsInACell: 600 };   // stock maxima: 19079, 113, 48
const SURFACES = ['brick', 'bull', 'bunker', 'castle', 'concrete', 'derrick', 'fort', 'fortdoor', 'fortgate', 'fortstep', 'metal', 'pale', 'pipe', 'post', 'pylon', 'station', 'stone', 'tank', 'wood'];
const PROPS = ['armchair', 'barrel', 'bed', 'car_wreck', 'chair', 'container', 'crate', 'dresser', 'fence', 'fern', 'hay', 'hedgehog', 'log', 'picture', 'rock_a', 'rock_b', 'rock_c',
  'rubble', 'rug', 'sacks', 'shelf', 'sign', 'sofa', 'stove', 'stump', 'table', 'tpole', 'wardrobe', 'well', 'wire', 'workbench',
  // the signature props (shared/map.js SIGNATURE): a few on every seeded level, any put down in the level editor
  'beach_hut', 'bench', 'chapel', 'clay_jars', 'firewood', 'hay_cart', 'lighthouse', 'lobster_pots', 'market_stall', 'milestone', 'rowboat', 'ruined_arch',
  'shrine', 'summit_cross', 'trough', 'water_tower', 'windmill'];
export const TITLE = /^(?:[\p{L}\p{N}](?:[\p{L}\p{N} .-]{0,30}[\p{L}\p{N}.])?)?$/u;   // no markup, no control characters
const ROAD_END = /^~?[A-Za-z0-9]{1,24}$/;

// what's wrong, and where
class Wrong extends Error {
  constructor(what) { super(what); this.what = what; this.at = []; }
  toString() { return `${this.at.reverse().join('').replace(/^\./, '') || 'the map'}: ${this.what}`; }
}
const no = (what) => { throw new Wrong(what); };
const shown = (v) => (typeof v === 'string' ? JSON.stringify(v.slice(0, 40)) : typeof v === 'number' ? String(v) : v === null ? 'null' : Array.isArray(v) ? 'a list' : typeof v);

// ---- the schema's words
const num = (lo, hi) => (v) => { if (typeof v !== 'number' || !(v >= lo && v <= hi)) no(`${shown(v)} is not a number from ${lo} to ${hi}`); };
const int = (lo, hi) => (v) => { if (!Number.isInteger(v) || v < lo || v > hi) no(`${shown(v)} is not a whole number from ${lo} to ${hi}`); };
const is = (want) => (v) => { if (v !== want) no(`${shown(v)} should be ${shown(want)}`); };
const bool = (v) => { if (v !== true && v !== false) no(`${shown(v)} is not true or false`); };
const oneOf = (list) => { const set = new Set(list); return (v) => { if (!set.has(v)) no(`${shown(v)} is not one it knows`); }; };
const text = (re) => (v) => { if (typeof v !== 'string' || !re.test(v)) no(`${shown(v)} is not text it takes`); };
const maybe = (t) => (v) => { if (v !== null) t(v); };
// one, or a list of up to hi (a map's oil / fort / radar: the generator places one, the level editor more; shared/map.js landmarks)
const oneOrList = (t, hi) => (v) => { if (Array.isArray(v)) list(t, 1, hi)(v); else t(v); };
function list(item, lo, hi) {
  return (v) => {
    if (!Array.isArray(v) || v.length < lo || v.length > hi) no(`not a list of ${lo} to ${hi}`);
    for (let i = 0; i < v.length; i++) {
      try { item(v[i]); } catch (e) { if (e instanceof Wrong) e.at.push(`[${i}]`); throw e; }
    }
  };
}
function tuple(...items) {
  return (v) => {
    if (!Array.isArray(v) || v.length !== items.length) no(`not a list of ${items.length}`);
    for (let i = 0; i < items.length; i++) {
      try { items[i](v[i]); } catch (e) { if (e instanceof Wrong) e.at.push(`[${i}]`); throw e; }
    }
  };
}
// fields it must have, fields it may have, and no others
function obj(must, may = {}) {
  const known = new Map([...Object.entries(must), ...Object.entries(may)]), needed = Object.keys(must);
  return (v) => {
    if (!v || typeof v !== 'object' || Array.isArray(v) || ArrayBuffer.isView(v)) no(`${shown(v)} is not an object`);
    for (const k of needed) if (!Object.hasOwn(v, k)) no(`"${k}" is missing`);
    for (const k of Object.keys(v)) {
      const t = known.get(k);
      if (!t) no(`unknown field ${shown(k)}`);
      try { t(v[k]); } catch (e) { if (e instanceof Wrong) e.at.push(`.${k}`); throw e; }
    }
  };
}

// the size and the counts come first: everything else is measured by them
function schemaFor(D) {
  const [least, most] = LIMITS.size;
  if (!D || typeof D !== 'object') no('not a map');
  if (!Number.isInteger(D.size) || D.size < least || D.size > most || D.size % 5) no(`size: ${shown(D.size)} is not ${least} to ${most} m in steps of 5`);
  for (const k of ['boxes', 'buildings', 'props', 'flags', 'bagWalls', 'cableLines', 'towers', 'plots', 'farms', 'bridges']) if (!Array.isArray(D[k])) no(`${k}: not a list`);

  const count = (k) => D[k].length;
  const C = num(-(D.size / 2 + 60), D.size / 2 + 60), Y = num(-100, 500), M = num(0, 200), ANG = num(-60, 60), UNIT = num(-1.0001, 1.0001), FRAC = num(0, 1), DIR = oneOf([-1, 1]), AXIS = oneOf(['x', 'z']);
  const B = int(0, count('boxes') - 1), B_ = int(-1, count('boxes') - 1), Bs = (lo, hi) => list(B, lo, hi), flag = int(0, count('flags') - 1);
  const P2 = tuple(C, C), P3 = tuple(C, Y, C), RGB = tuple(num(0, 4), num(0, 4), num(0, 4)), RECT = tuple(C, C, C, C), WALL = int(0, 3);
  const spot = { x: C, y: Y, z: C }, N = D.size / 2.5 + 1;
  const FR = int(0, (Array.isArray(D.frames) ? D.frames.length : 0) - 1);   // a turned building's frame (shared/frames.js)
  const bridge = obj({ a: P2, b: P2, deck: Bs(2, 1000), piers: Bs(0, 2000), tops: list(Y, 2, 1000), edge: list(Y, 3, 1001), concrete: bool }, { stone: bool, half: num(BRIDGE_HALF, BRIDGE_WIDEST) });   // (half: a wider deck's, set in the level editor)
  const stair = obj({ along: AXIS, up: DIR, s0: C, run: num(0.1, 2), rise: num(0.05, 2), steps: int(1, 24), vWall: C, vOpen: C, y: Y, ids: Bs(1, 24), floor: int(0, 1), rect: RECT });
  const seconds = tuple(num(1, 300), num(1, 300)), dropEnd = tuple(num(-1000, 1000), num(-1000, 1000)), dropRoute = obj({ from: dropEnd, to: dropEnd, agl: int(PASS.aglLeast, PASS.aglMost), left: bool }, { via: list(dropEnd, 1, PASS.viaMost) });   // (via: the points it bends through)
  let yes = null;
  const propObj = (v) => { yes ||= new Set(D.props); if (!yes.has(v)) no('not one of the map’s props'); };

  return obj({
    saved: obj({ version: is(SAVED_VERSION), respawn: maybe(obj({ lead: num(1, 1000) }, { tank: seconds, jeep: seconds, heli: seconds, boat: seconds })) },
      { tickets: int(...LEVEL_RULES.tickets), bots: int(...LEVEL_RULES.bots),   // (optional: files from before have neither)
        strike: obj({}, Object.fromEntries(Object.entries(STRIKE_RULES).map(([k, r]) => [k, int(...r)]))),
        airdrop: tuple(maybe(dropRoute), maybe(dropRoute)) }),   // (each side's transport plane's own route: shared/flyover.js)
    level: text(/^map:/), name: text(TITLE), seed: int(0, 0xffffffff),
    biome: oneOf(Object.values(BIOMES).filter((b) => !b.planned).map((b) => b.key)),
    snowDepth: FRAC, size: is(D.size), res: is(D.size / 2.5), cell: is(2.5), half: is(D.size / 2), playBound: is(D.size / 2 - 12),
    heights: (v) => {
      if (!(v instanceof Float32Array) || v.length !== N * N) no(`not ${N * N} heights`);
      for (let i = 0; i < v.length; i++) if (!(v[i] >= -100 && v[i] <= 400)) no(`height ${i}: ${v[i]} is not from -100 to 400`);
    },
    iceY: maybe(num(0, 0.1)),
    boxes: list(obj({
      id: B, min: P3, max: P3, kind: int(0, Math.max(...Object.values(KIND))), hp: num(0, 10000), maxHp: num(0, 10000), destructible: bool,
      building: int(-1, count('buildings') - 1), color: maybe(RGB),
    }, {
      u: P2, alongX: bool, k: int(0, 2000), span: int(0, 250), rail: bool, rails: Bs(2, 2), pier: bool, carries: Bs(0, 4), strut: tuple(C, Y, C, C, Y, C), strutTop: bool, strutFoot: bool,
      ramp: obj({ alongX: bool, ua: C, ub: C, ya: Y, yb: Y }),
      rocketOnly: bool, tower: int(0, count('towers') - 1), foot: int(0, 3), ghost: bool, surface: oneOf(SURFACES), frameAxis: AXIS, sillId: B_, lintelId: B_,
      stair: bool, inner: bool, flue: bool, chimney: bool, cap: bool, breast: bool, post: bool, divider: bool, machine: bool, bagWall: int(0, count('bagWalls') - 1),
      prop: oneOf(PROPS), propObj, barrel: bool, shove: bool, sign: bool, hay: bool, fr: FR, lmin: P3, lmax: P3,
    }), 1, LIMITS.boxes),
    buildings: list(obj({
      id: int(0, count('buildings') - 1), topIds: Bs(0, 400), roofIds: Bs(0, 1000), wallIds: Bs(1, 2000), slabIds: Bs(0, 500), stairIds: Bs(0, 100),
      collapsed: is(false), x0: C, z0: C, x1: C, z1: C, y0: Y, cond: int(0, 2), storeys: int(1, 3), doorWalls: tuple(int(-1, 3), int(-1, 3)), t: num(0.1, 1), tint: RGB,
      rooms: list(obj({ x0: C, z0: C, x1: C, z1: C, floor: int(0, 2) }, { kind: oneOf(['kitchen', 'living', 'bed', 'cottage', 'store']) }), 0, 16),
      look: obj({ shutters: int(-1, 4), timber: bool, quoins: bool, canopy: bool, annex: bool, hall: bool }, { awning: int(0, 3), barn: bool, mud: bool }),
    }, {
      tiles: bool, placed: obj({ turns: int(0, 3), px: C, pz: C, dx: num(-2000, 2000), dy: num(-500, 500), dz: num(-2000, 2000) }),
      winSpans: list(tuple(WALL, C, C, oneOf([1, 4, 7])), 0, 200), doorSpans: list(tuple(WALL, C, C), 0, 16), barnDoor: tuple(WALL, C, C),
      sort: oneOf(['row', 'inn', 'works']), row: int(0, count('buildings') - 1), party: list(WALL, 1, 2), ways: list(tuple(WALL, C, C), 1, 4), paveId: B, machineIds: Bs(0, 8),
      saw: obj({ y: Y, rise: num(0.2, 6), teeth: list(obj({ lo: B, hi: B, u0: C, u1: C }), 1, 12) }),
      glassIds: Bs(0, 200), breastIds: Bs(0, 32), link: tuple(int(0, count('buildings') - 1), int(0, count('buildings') - 1)), sills: Bs(0, 2), stackIds: Bs(0, 32), postIds: Bs(0, 64), dividerIds: Bs(0, 64), floorId: B, thresholdId: B,
      gables: list(obj({ lo: B, hi: B, u0: C, u1: C, end: int(-1, 1) }), 1, 64),
      gable: obj({ alongX: bool, c: C, span: num(1, 60), rise: num(0.2, 12), y: Y, a0: C, a1: C, colour: int(0, 2) }, { hip: bool }),
      stair, stair2: maybe(stair), stairRect: RECT, stairRect2: maybe(RECT), stairWall: WALL,
      partition: obj({ alongX: bool, c: C, a0: C, a1: C, d0: C, d1: C, y: Y, ids: Bs(0, 64), jambs: Bs(0, 2), lintel: B_, h: num(0.2, 12) }),
      chimney: obj({ ...spot, id: B }),
      hearth: obj({ kind: oneOf(['inside', 'outside']), wi: WALL, u: C, face: C, inward: DIR, y: Y, ids: Bs(1, 32) }),
      shop: WALL, barn: bool, lodge: bool, fr: FR,
    }), 0, 600),
    doors: list(obj({ id: int(0, 4000), boxId: B, building: int(0, count('buildings') - 1), axis: AXIS, a0: C, a1: C, c: C, y: Y, inward: DIR, jambs: Bs(0, 8), open: is(false) }, { col: int(0, 4000), hingeHi: bool, fr: FR }), 0, 1500),
    flags: list(obj({
      id: flag, name: oneOf([...'ABCDEF']), title: text(TITLE), ...spot, inner: num(0, 120), outer: num(0, 160), radius: is(FLAG.radius), approach: maybe(P2), baseId: B, poleId: B,
    }, { town: bool, farm: bool, oil: bool, fort: bool, radar: bool, foot: bool }), 1, LIMITS.flags),
    hqs: list(obj(spot), 2, 2),
    towers: list(obj({
      ...spot, team: int(0, 1), feet: Bs(4, 4), parts: Bs(1, 40), fallen: list(Bs(0, 100), 8, 8),
      lay: list(list(obj({ y0: M, y1: M, along: num(-100, 100), lat: num(-50, 50), tw: num(-3.2, 3.2), g: list(Y, 2, 100) }), TOWER_BREAKS.length - 1, TOWER_BREAKS.length - 1), 8, 8),
      dir: is(-1), landed: is(false), firstLost: is(-1),
    }, { yaw: num(-3.2, 3.2) }), 0, 4),
    dormant: Bs(0, 3000), vehOnly: Bs(0, 4000),
    fences: list(obj({ ...spot, ux: UNIT, uz: UNIT, boxId: B }), 0, 3000),
    posts: list(obj({ ...spot, boxId: B }), 0, 1000),
    wires: list(obj({ ...spot, ux: UNIT, uz: UNIT }), 0, 2000),
    trees: list(obj({ ...spot, h: num(0.5, 40), r: num(0.1, 12), type: int(0, 5), seed: FRAC, boxId: B }), 0, 12000),
    bushes: list(obj({ ...spot, h: num(0.1, 8), r: num(0.1, 8), type: is(3), seed: FRAC }), 0, 20000),
    lamps: list(obj({ kind: oneOf(['post', 'street', 'wall', 'room']), ...spot, ax: UNIT, az: UNIT, boxId: B }, { size: num(0, 2000) }), 0, 2000),
    ammo: list(obj({ ...spot, boxId: B }), 0, 200),
    bagWalls: list(obj({
      ox: num(-D.size, D.size), oz: num(-D.size, D.size), y: Y, R: num(0.5, 60), a0: ANG, L: num(0.1, 60), wob: FRAC, ph: num(-1000, 1000),
      segs: list(obj({ id: B, s0: M, s1: M, courses: int(1, 8) }), 1, 100),
    }), 0, 1000),
    vehicleSpawns: list(obj({ team: int(0, 1), type: oneOf(Object.values(VT).filter((t) => !VDEF[t].cargo)), x: C, z: C, yaw: ANG }, { field: bool, flag: bool, line: int(0, count('cableLines') - 1), track: int(0, 1) }), 0, LIMITS.vehicles),
    jetties: list(obj({ team: int(0, 1), a: P2, b: P2, deck: Bs(1, 100), posts: Bs(0, 100) }), 0, 32),
    viaducts: list(tuple(C, C, C, C), 0, 100),
    roads: list(obj({ from: text(ROAD_END), to: text(ROAD_END), pts: list(P2, 2, 3000), spans: list(tuple(int(0, 2999), int(0, 2999)), 0, 100), infantry: bool, bridges: list(bridge, 0, 100) }, { track: bool, ring: bool, path: bool, wide: list(num(ROAD_HALF, ROAD_WIDEST), 2, 3000) }), 0, 300),
    bridges: list(bridge, 0, 100),
    roadPts: list(P2, 0, 60000),
    props: list(obj({ t: oneOf(PROPS), ...spot, yaw: ANG, s: num(0.05, 8), boxId: B_, support: B_ }, { postId: B, tilt: num(-3.2, 3.2), pivot: num(-2, 2), look: int(0, 3) }), 0, 20000),
    powerSpans: list(obj({ a: tuple(C, Y, C, ANG, num(0, 5)), b: tuple(C, Y, C, ANG, num(0, 5)), boxes: Bs(2, 2) }, { into: int(0, count('buildings') - 1), town: bool, cable: bool, guy: bool }), 0, 3000),
    plots: list(obj({ x: C, z: C, ux: UNIT, uz: UNIT, hx: num(1, 120), hz: num(1, 120), crop: int(0, 3), fence: int(0, 2), farm: int(0, 64), seed: FRAC }), 0, LIMITS.plots),
    farms: list(obj({ x: C, z: C, flag: int(-1, count('flags') - 1) }), 0, 64),
    town: maybe(obj({ flag, x: C, z: C, r: num(1, 200), streets: list(obj({ pts: list(P2, 1, 500), half: num(0.1, 60) }), 0, 100) })),
    pistes: list(obj({ pts: list(P2, 2, 500), half: num(0.5, 50) }, { cable: bool }), 0, 32),
    cableLines: list(obj({
      team: int(0, 1), pts: list(P3, 2, 64), cum: list(num(-10, 2000), 2, 64), len: num(20, 2000), yaw: ANG, right: tuple(UNIT, UNIT),
      lo: obj({ x: C, z: C }), hi: obj(spot), summit: obj({ ...spot, team: int(0, 1) }),
      pylons: list(obj({ x: C, z: C, y0: Y, y1: Y }), 0, 64), wheels: list(obj({ x: C, z: C, base: Y }), 2, 2),
      gantries: list(obj({ x: C, z: C, beam: Y, posts: list(P3, 2, 2) }), 2, 2), stations: list(obj({ ...spot, yaw: ANG }), 2, 2),
    }), 0, 4),
    oil: maybe(oneOrList(obj({
      flag, tanks: list(obj({ ...spot, r: num(0.5, 20), h: num(0.5, 30) }), 0, 16), pumps: list(obj({ ...spot, yaw: ANG, ph: ANG }), 0, 16),
      derricks: list(obj({ ...spot, h: num(1, 80) }), 0, 16), pipes: list(obj({ pts: list(P3, 1, 500) }, { cap: bool, tee: bool }), 0, 64),
    }), LIMITS.landmarks)),
    fort: maybe(oneOrList(obj({
      x: C, z: C, half: num(4, 60), flag, towers: list(obj({ ...spot, yaw: ANG }), 0, 8), stairs: list(obj({ ...spot, yaw: ANG }), 0, 16),
      gates: list(obj({ ...spot, yaw: ANG, doors: list(obj({ x: C, z: C, yaw: ANG, side: DIR }), 0, 4) }), 0, 8),
    }), LIMITS.landmarks)),
    radar: maybe(oneOrList(obj({
      flag, dome: maybe(obj({ ...spot, r: num(0.5, 20), base: Y })), dish: maybe(obj({ ...spot, ph: ANG, base: Y })),
      aerials: list(obj({ x: C, z: C, g: Y, h: num(0.5, 60) }), 0, 16),
    }), LIMITS.landmarks)),
  }, {
    frames: list(obj({ ox: num(-2 * D.size, 2 * D.size), oz: num(-2 * D.size, 2 * D.size), c: UNIT, s: UNIT, yaw: num(-7, 7) }), 0, 600),
    battery: obj({ team: int(0, 1), guns: list(obj({ ...spot, yaw: ANG, elev: num(-0.5, 0.8), bombed: bool }), 1, 8), posts: list(obj({ ...spot, yaw: ANG }), 0, 4) }),   // a base map's coastal battery (shared/gen/battery.js; the client's drawBattery)
    earthworks: obj({   // trenches and shell holes (shared/trenches.js), and outcrops of rock (shared/outcrops.js), put down in the level editor
      trenches: list(obj({ x: C, z: C, c: UNIT, s: UNIT, bays: int(0, MOST.bays) }, { len: num(...LINK.len) }), 0, MOST.trenches),
      holes: list(obj({ x: C, z: C, r: num(...MOST.r) }), 0, MOST.holes),
    }),
    outcrops: list(obj({ x: C, z: C, c: UNIT, s: UNIT, size: oneOf(Object.keys(SIZES)), seed: int(0, 99999) }), 1, MOST_OUTCROPS),
    walls: list(obj({ x: C, z: C, c: UNIT, s: UNIT, len: num(...GARDEN.len), seed: int(0, 99999) }), 1, GARDEN.most),   // garden walls (shared/walls.js)
    coast: bool,   // the sea meets the land in cliffs (a coast base map's, shared/gen/coast.js): it runs on past the edge, its shore rock
    railways: list(obj({ pts: list(P3, 2, 2000), deck: list(int(0, 1), 2, 2000), pieces: Bs(1, 1000) }), 1, 2),   // the railway along the front (shared/map.js RAIL): a seeded map's, if it drew one
    skirt: skirtSchema(D),   // the land beyond the square (shared/skirt.js): files from before have none (worked out at load)
  });
}
// the skirt: its grid as the size says, its scenery out in it
function skirtSchema(D) {
  const n = Math.round((D.size + 2 * SKIRT.width) / SKIRT.cell) + 1, R = D.size / 2 + SKIRT.width + 80, SC = num(-R, R), SP = tuple(SC, SC), Y = num(-100, 500), FRAC = num(0, 1), UNIT = num(-1.0001, 1.0001);
  const grid = (v) => {
    if (!(v instanceof Float32Array) || v.length !== n * n) no(`not ${n * n} heights`);
    for (let i = 0; i < v.length; i++) if (!(v[i] >= -100 && v[i] <= 400)) no(`height ${i}: ${v[i]} is not from -100 to 400`);
  };
  return obj({
    cell: is(SKIRT.cell), width: is(SKIRT.width), n: is(n), gen: int(0, 1), heights: grid, far: grid,
    trees: list(obj({ x: SC, y: Y, z: SC, h: num(0.5, 40), r: num(0.1, 12), type: int(0, 5), seed: FRAC }), 0, 4000),
    roads: list(obj({ pts: list(SP, 2, 400), track: bool }, { wide: list(num(ROAD_HALF, ROAD_WIDEST), 2, 400) }), 0, 64),
    plots: list(obj({ x: SC, z: SC, ux: UNIT, uz: UNIT, hx: num(1, 120), hz: num(1, 120), crop: int(0, 3), seed: FRAC }), 0, 6),
    farms: list(obj({ x: SC, z: SC, y: Y, yaw: num(-7, 7), barn: int(0, 1), seed: FRAC }), 0, 8),
  }, {
    rails: list(obj({ pts: list(SP, 2, 400) }), 1, 4),   // the railway carried on past the edge (a map with one)
  });
}

// what the types can't say: things that must agree with each other
function agree(D, key) {
  if (D.level !== key) no(`level: the file says ${shown(D.level)}, its name says "${key}"`);
  if (D.name !== savedMapName(key)) no(`name: "${savedMapName(key)}" is the name that goes with ${key}`);
  (D.saved.airdrop ?? []).forEach((v, i) => { const why = v && dropFault(v, D.playBound); if (why) no(`saved.airdrop[${i}]: ${why}`); });
  for (const [k, q] of [...(D.earthworks?.trenches ?? []).map((q) => ['earthworks.trenches', q]), ...(D.outcrops ?? []).map((q) => ['outcrops', q]), ...(D.walls ?? []).map((q) => ['walls', q])]) if (Math.abs(q.c * q.c + q.s * q.s - 1) > 1e-9) no(`${k}: c and s aren’t a turn`);
  if ((D.earthworks?.trenches ?? []).some((q) => (q.bays === 0) !== (q.len !== undefined))) no('earthworks.trenches: a length is a connecting trench’s, and that has one');
  let bags = 0, entries = 0;
  const cells = new Map(), half = D.half;
  for (let i = 0; i < D.boxes.length; i++) {
    const b = D.boxes[i], at = `boxes[${i}]`;
    if (b.id !== i) no(`${at}.id: should be ${i}`);
    for (let k = 0; k < 3; k++) if (!(b.max[k] >= b.min[k]) || b.max[k] - b.min[k] > (k === 1 ? 200 : 140)) no(`${at}: its corners are the wrong way round or too far apart`);
    if (b.hp !== b.maxHp || b.destructible !== b.hp > 0) no(`${at}: hp, maxHp and destructible don’t agree`);
    if (b.propObj && b.propObj.boxId !== i) no(`${at}.propObj: another box’s prop`);
    if (b.kind === KIND.SANDBAG) bags++;
    if (b.kind === KIND.GLASS && !b.frameAxis) no(`${at}: glass needs its frameAxis`);
    if (b.bagWall !== undefined && !D.bagWalls[b.bagWall].segs.some((s) => s.id === i)) no(`${at}.bagWall: that wall doesn’t have it`);
    for (let x = Math.floor((b.min[0] + half) / 4); x <= Math.floor((b.max[0] + half) / 4); x++) for (let z = Math.floor((b.min[2] + half) / 4); z <= Math.floor((b.max[2] + half) / 4); z++) {
      const c = x * 4096 + z, n = (cells.get(c) || 0) + 1;
      cells.set(c, n);
      if (n > DENSE.boxesInACell || ++entries > DENSE.cellEntries) no(`${at}: too many boxes on top of each other to play`);
    }
  }
  if (bags > LIMITS.sandbags) no(`boxes: ${bags} sandbags, the renderer draws ${LIMITS.sandbags}`);
  D.buildings.forEach((b, i) => {
    const at = `buildings[${i}]`;
    if (b.id !== i) no(`${at}.id: should be ${i}`);
    if (!b.gable !== !b.gables) no(`${at}: gable and gables go together`);
    for (const s of [b.stair, b.stair2]) if (s && s.steps !== s.ids.length) no(`${at}: a stair has a box a step`);
    if (b.storeys > 1 && !b.barn && b.stair && !b.stairRect) no(`${at}: a stair needs its stairRect`);
  });
  D.doors.forEach((d, i) => {
    if (d.id !== i) no(`doors[${i}].id: should be ${i}`);
    if (d.fr !== D.buildings[d.building].fr) no(`doors[${i}].fr: not its building’s frame`);
  });
  (D.frames || []).forEach((f, i) => { if (!(Math.abs(f.c * f.c + f.s * f.s - 1) < 1e-9)) no(`frames[${i}]: c and s are no turn`); });
  const frameUsers = new Int32Array((D.frames || []).length);
  for (const b of D.boxes) if (b.fr >= 0 && b.fr < frameUsers.length) frameUsers[b.fr]++;
  for (const b of D.buildings) if (b.fr >= 0 && b.fr < frameUsers.length) frameUsers[b.fr] += 2;
  D.boxes.forEach((b, i) => {   // a turned building's boxes: all of them in its frame, their world bounds the frame's
    const at = `boxes[${i}]`, bld = b.building >= 0 ? D.buildings[b.building] : null;
    if ((b.fr !== undefined) !== (b.lmin !== undefined) || (b.lmin !== undefined) !== (b.lmax !== undefined)) no(`${at}: fr, lmin and lmax go together`);
    const own = !bld && (b.prop === 'container' || b.prop === 'car_wreck' || b.kind === KIND.AMMO);   // turned to any angle in the editor: a frame of its own (a container shoved by blasts: moveBox carries it)
    const foot = !bld && b.tower !== undefined && b.foot !== undefined;   // a turned mast's fundaments: its four share a frame
    const free = !bld && (b.surface === 'castle' || b.surface === 'bunker' || b.surface === 'metal' || b.surface === 'wood' || b.surface === 'post');   // a base map's ruins and battery (shared/gen/castle.js), a jetty the level editor put down: turned to any angle, frames of their own
    if (b.fr !== (bld ? bld.fr : undefined) && !((own || foot || free) && b.fr !== undefined)) no(`${at}.fr: not its building’s frame`);
    if (b.fr === undefined) return;
    if (own) { if (frameUsers[b.fr] !== 1) no(`${at}.fr: a container’s or an ammo crate’s frame is its own`); }
    else if (foot) { if (frameUsers[b.fr] !== 4) no(`${at}.fr: a mast’s fundaments’ frame is theirs alone`); }
    else if (free) { if (frameUsers[b.fr] < 1) no(`${at}.fr: unused`); }
    else if (b.ramp || b.shove || b.propObj || b.tower !== undefined) no(`${at}: a box that moves, ramps or falls as a mast can’t be turned`);
    for (let k = 0; k < 3; k++) if (!(b.lmax[k] >= b.lmin[k])) no(`${at}: its local corners are the wrong way round`);
    const [lo, hi] = worldBounds(D.frames[b.fr], b.lmin, b.lmax);
    for (let k = 0; k < 3; k++) if (!(Math.abs(lo[k] - b.min[k]) < 1e-6 && Math.abs(hi[k] - b.max[k]) < 1e-6)) no(`${at}: min and max aren’t its world bounds`);
  });
  D.flags.forEach((f, i) => { if (f.id !== i || f.name !== 'ABCDEF'[i]) no(`flags[${i}]: should be flag ${'ABCDEF'[i]}, id ${i}`); });
  D.props.forEach((p, i) => { if (p.boxId >= 0 && D.boxes[p.boxId].propObj && D.boxes[p.boxId].propObj !== p) no(`props[${i}].boxId: another prop’s box`); });
  D.towers.forEach((t, i) => t.feet.forEach((id, k) => {
    if (D.boxes[id].tower !== i || D.boxes[id].foot !== k) no(`towers[${i}].feet[${k}]: that box isn’t this foot`);
  }));
  const own = new Set(D.bridges);
  D.bridges.forEach((br, i) => {
    if (br.tops.length !== br.deck.length || br.edge.length !== br.deck.length + 1) no(`bridges[${i}]: a top a section, and an edge more`);
    if (br.a[0] === br.b[0] && br.a[1] === br.b[1]) no(`bridges[${i}]: no length`);
    for (const id of br.deck) { const b = D.boxes[id]; if (!b.ramp || !b.u || b.alongX === undefined || b.ramp.ua === b.ramp.ub) no(`bridges[${i}]: box ${id} is no deck section`); }
  });
  D.roads.forEach((r, i) => {
    if (r.spans.length !== r.bridges.length) no(`roads[${i}]: a bridge a span`);
    for (const br of r.bridges) if (!own.has(br)) no(`roads[${i}].bridges: not one of the map’s bridges`);
    for (const [a, b] of r.spans) if (a >= b || b >= r.pts.length) no(`roads[${i}].spans: outside the road`);
    if (r.wide && (r.wide.length !== r.pts.length || r.path || r.infantry)) no(`roads[${i}].wide: a width a point, of a road`);
  });
  D.skirt?.roads.forEach((r, i) => { if (r.wide && r.wide.length !== r.pts.length) no(`skirt.roads[${i}].wide: a width a point`); });
  D.cableLines.forEach((L, i) => {
    if (L.cum.length !== L.pts.length) no(`cableLines[${i}]: a distance a support`);
    for (let k = 1; k < L.cum.length; k++) if (!(L.cum[k] > L.cum[k - 1])) no(`cableLines[${i}].cum: must grow along the line`);
  });
  let pads = 0;
  D.vehicleSpawns.forEach((v, i) => {
    const cabin = v.type === VT.GONDOLA;
    if (cabin && (v.line === undefined || v.track === undefined)) no(`vehicleSpawns[${i}]: a cabin needs its line and track`);
    if (!cabin && !v.field) pads++;
  });
  if (pads > LIMITS.pads) no(`vehicleSpawns: ${pads} depot pads, the ground has ${LIMITS.pads}`);
  const near = new Map();
  for (const [x, z] of D.roadPts) {
    const c = Math.floor(x / 8) * 4096 + Math.floor(z / 8), n = (near.get(c) || 0) + 1;
    near.set(c, n);
    if (n > DENSE.roadPointsInACell) no('roadPts: too many on top of each other to play');
  }
}

// and what only the live map shows: it stands up, and bots find their way
function plays(fresh) {
  const m = liveMap(fresh), cost = supportCosts(m);
  for (const id of m.support.ids) if (m.alive[id] && cost[id] === 255) no(`boxes[${id}]: nothing holds it up (it would fall at the first blast)`);
  m.hqs.forEach((h, team) => {
    for (const driving of [true, false]) {
      const lost = m.flags.filter((f) => !routeToFlag(m, h.x, h.z, f, driving));
      if (!lost.length) continue;
      const names = lost.map((f) => f.name), at = roadBreak(m, h.x, h.z, driving);
      const to = names.length === m.flags.length && names.length > 1 ? 'any flag' : names.length > 1 ? `flags ${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : `flag ${names[0]}${driving && lost[0].foot ? '’s nearest vehicle road' : ''}`;
      const gap = at && (at.gap < 10 ? at.gap.toFixed(1) : Math.round(at.gap));
      throw Object.assign(new Wrong(`roads: bots can’t ${driving ? 'drive' : 'walk'} from ${TEAM_NAMES[team][0]}${TEAM_NAMES[team].slice(1).toLowerCase()}’s HQ to ${to}${at ? `: the way there breaks off at x ${Math.round(at.x)}, z ${Math.round(at.z)}, ${gap} m from the next road` : ''}`), { place: at && [at.x, at.z] });
    }
  });
}

// what's said about a file goes to a terminal and may quote it (a string of its own, JSON.parse's message)
const printable = (s) => String(s).replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, '?').slice(0, 300);

// null, or what's wrong. decode() gives the file's data afresh each time (a live map writes into its own).
// found: an object to be told where it is, if it's somewhere ({ place: [x, z] })
export function checkMap(decode, key, found = null) {
  try {
    const D = decode();
    schemaFor(D)(D);
    agree(D, key);
    plays(decode());
    return null;
  } catch (e) {
    if (found && e.place) found.place = e.place;
    return printable(e instanceof Wrong ? e.toString() : `can’t be read (${e.message})`);
  }
}
