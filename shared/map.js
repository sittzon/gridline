// Shared level builder. Generated and base-map layouts produce the same runtime map, in two steps:
//   generateMap(level)  the map as plain data. The server's alone in a game: engines round Math.hypot, sin, cos and
//                       atan2 differently and generation branches on the results, so two engines given the same seed
//                       can build different maps (other boxes, other ids, other ground).
//   liveMap(data)       that data as a live map: the spatial hash, queries, raycasts. Both sides run it, the client on
//                       the very data the server built (shared/mapfile.js, server/maps.js).
// createMap(level) is the two together: tests and tools, where one engine plays both sides.
import { fbm, mulberry32, smoothstep, lerp, clamp, rayAABB } from '../fieldkit/core/math.js';
import { FLAG, SURFACE } from './constants.js';
import { levelDefinition, riverFrame } from './levels.js';
import { buildTown, buildFarms } from './gen/countryside.js';
import { makeCoast } from './gen/coast.js';
import { castleBuilder } from './gen/castle.js';
import { buildBattery } from './gen/battery.js';
import { biome } from './biomes.js';
import { damSite, damColliders } from './dam.js';
import { plantSite, plantColliders } from './plant.js';
import { refinerySite, refineryColliders } from './refinery.js';
import { rocketSite, rocketColliders } from './rocket.js';
import { wreckSite, wreckColliders } from './wreck.js';
import { buildSkirt, skirtGround, hardBound, easeEdge, seatOutside } from './skirt.js';
import { framedOverlaps, nearestXZ, toLocalX, toLocalZ, toWorldX, toWorldZ, frameAbout, worldBounds } from './frames.js';

// The standard level size, and its grid. A level can be bigger (levels.js: size; the alpine biome's 600): its map
// carries its own (map.size, res, cell, half, playBound), and createMap shadows these names with them.
export const MAP_SIZE = 400;
export const MAP_RES = 160;
export const CELL = MAP_SIZE / MAP_RES;
export const HALF = MAP_SIZE / 2;
export const WATER_LEVEL = 0;
export const ICE_HOLE = 0.7;   // a blast on frozen water opens a hole this share of its crater's radius
export const PLAY_BOUND = 188;   // (HALF - 12: the combat area's line; the land runs on past it, shared/skirt.js)

export const KIND = { WALL: 0, ROOF: 1, CRATE: 2, SANDBAG: 3, LANDMARK: 4, TRUNK: 5, AMMO: 6, FLOOR: 7, SLAB: 8, POLE: 9, PROP: 10, BRIDGE: 11, GLASS: 12, FENCE: 13, DOOR: 14 };   // DOOR: a hinged door leaf's collider, live while it's shut (map.doors)   // FENCE: vehicle-only colliders (not in the spatial hash)
export function impactSurface(box) {
  if (!box) return SURFACE.SOFT;
  switch (box.kind) {
    case KIND.GLASS: return SURFACE.GLASS;
    case KIND.BRIDGE: return box.surface === 'concrete' ? SURFACE.STONE : SURFACE.WOOD;
    case KIND.TRUNK: case KIND.CRATE: case KIND.FENCE: case KIND.SLAB: case KIND.DOOR: return SURFACE.WOOD;
    case KIND.FLOOR: return box.surface === 'wood' ? SURFACE.WOOD : SURFACE.STONE;   // (a jetty's deck)
    case KIND.SANDBAG: return SURFACE.SOFT;
    case KIND.POLE: return box.prop === 'tpole' ? SURFACE.WOOD : SURFACE.METAL;
    case KIND.PROP: return box.hay ? SURFACE.SOFT : SURFACE.METAL;
    case KIND.AMMO: return SURFACE.METAL;
    default: return box.surface === 'metal' ? SURFACE.METAL : SURFACE.STONE;
  }
}
export const DOOR_W = 1.1, DOOR_H = 2.15;   // door opening (m)
export const TOWER_TICKETS = { lost: 40, gained: 20, score: 300 };   // a toppled mast: its team loses, the other gains
export const BRIDGE_CLEAR = 2.3;   // bridge decks arch to at least this height above the water mid-span
export const BOAT_CLEAR = { under: 2.6, ramp: 0.15, water: -0.4 };   // the archipelago: over water a boat floats on (bottom below `water`), a deck's underside stands `under` above it (a boat passes under 1.2 m; the helm stands), climbing to it at most `ramp` per metre
export const BRIDGE_DECK = 0.5;    // deck section thickness (thick enough that stepped neighbours still overlap)
export const ROAD_HALF = 1.9;   // dirt road half width (m)
export const BRIDGE_HALF = ROAD_HALF + 1.3;   // bridge deck half width: two lanes plus a walkway each side
// a pier that would stand taller than STRUT.h under its deck leans out to the gorge's wall instead: a raking strut
// from under the deck down toward the nearer bank, at the angle off the vertical nearest STRUT.lean that lands on the
// wall (its foot at least STRUT.wall of the pier's height up off the floor), no longer than STRUT.long x that height;
// its collider is a chain of STRUT.step-high boxes, each resting on the one below
export const STRUT = { h: 12, lean: 40, angles: [40, 35, 45, 30, 50, 55], wall: 0.25, long: 1.5, step: 1 };
// The strut for a pier over section k of n (s: { cx, cz, g: the ground under it, low: the deck's underside + BRIDGE_DECK }),
// the bridge running ux, uz from a to b along its main axis (alongX): from the middle of the deck's underside down
// toward the nearer end at the first of STRUT.angles that lands on the wall, above the water, as boxes STRUT.step high,
// top first, each resting on the next ({ min, max, strut: its piece of the centreline - top x, y, z, bottom x, y, z -
// top, foot }), or null when no angle reaches a wall. The generator (buildBridges) and the level editor
// (tools/editor/roads.js) both build their struts with it, on their own ground (heightAt).
export function strutPieces(heightAt, s, k, n, alongX, ux, uz) {
  const out = k < (n - 1) / 2 ? -1 : 1, ox = ux * out, oz = uz * out;
  const ty = s.low - BRIDGE_DECK, h = ty - s.g;
  if (!(h > STRUT.h)) return null;
  let foot = null;
  for (const deg of STRUT.angles) {
    const a = (deg * Math.PI) / 180, sx = Math.sin(a), cy = Math.cos(a), most = STRUT.long * h;
    for (let t = 0.5; t <= most; t += 0.25) {
      const x = s.cx + ox * sx * t, z = s.cz + oz * sx * t, y = ty - cy * t;
      if (heightAt(x, z) < y) continue;
      if (y >= s.g + STRUT.wall * h && y > WATER_LEVEL + 0.3) foot = [x, y, z];
      break;
    }
    if (foot) break;
  }
  if (!foot) return null;
  const drop = ty - foot[1], m = Math.max(1, Math.ceil(drop / STRUT.step)), dy = drop / m;
  const at = (y) => { const f = (ty - y) / drop; return [s.cx + (foot[0] - s.cx) * f, s.cz + (foot[2] - s.cz) * f]; };
  const hx = alongX ? 0.45 : 1.1, hz = alongX ? 1.1 : 0.45;   // (a pier's slab: half along, half across)
  const pieces = [];
  for (let i = 0; i < m; i++) {
    const y1 = ty - i * dy, y0 = i === m - 1 ? foot[1] : ty - (i + 1) * dy, [x1, z1] = at(y1), [x0, z0] = at(y0);
    pieces.push({ min: [Math.min(x0, x1) - hx, i === m - 1 ? foot[1] - 0.6 : y0, Math.min(z0, z1) - hz], max: [Math.max(x0, x1) + hx, y1, Math.max(z0, z1) + hz], strut: [x1, y1, z1, x0, y0, z0], top: i === 0, foot: i === m - 1 });
  }
  return pieces;
}
// a strut's piece as a pier of its bridge (pier, k; carries is set with the other piers')
export function strutBox(b, q, k, concrete) {
  b.pier = true; b.k = k; b.strut = q.strut;
  if (q.top) b.strutTop = true;
  if (q.foot) b.strutFoot = true;
  if (concrete) b.surface = 'concrete';
}
// After the ground has changed under them (a road graded out of a bridge's end, filling a gorge's lip): a strut
// whose lower end is buried meets the ground higher up, so its foot (the footing the client draws) is the first piece
// whose lower end is in the ground, the pieces below it left as they are, out of sight; and the piece that ends in
// the ground reaches down into it.
export function settleStruts(boxes, bridges, heightAt) {
  for (const br of bridges) {
    let top = -1;
    br.piers.forEach((pid, i) => {
      const b = boxes[pid];
      if (b.strutTop) top = i;
      if (!b.strut || top < 0 || heightAt(b.strut[3], b.strut[5]) < b.strut[4]) return;
      const foot = br.piers.slice(i).find((id) => boxes[id].strutFoot);
      if (foot !== pid) { delete boxes[foot].strutFoot; b.strutFoot = true; }
      top = -1;   // (this strut's foot found: on to the next one)
    });
    for (const pid of br.piers) {
      const b = boxes[pid];
      if (!b.strut || heightAt(b.strut[3], b.strut[5]) < b.strut[4] - 0.05) continue;   // (up in the air)
      const g = heightAt(b.strut[3], b.strut[5]) - 0.6;
      if (g < b.min[1]) b.min[1] = g;
    }
  }
}

// Lattice radio masts: four legs on four concrete fundaments. Only explosives hurt a fundament; with two gone the mast
// topples toward them (one of 8 directions), leans over slowly and takes TOWER.fall seconds to come down, and then lies where it fell as
// immovable cover. Section table: [height above the fundaments, half width of the lattice there].
// The cable cars' haul cables (alpine; map.cableLines): two per line, CABLE.spread either side of the pylons' centre,
// sagging sag x span at mid-span; the cabins' floors hang CABLE.hang under them. cablePoint: the centre of the cable
// pair s metres (horizontal) from the valley wheel, at the drawn cable's height - what the cabins ride on.
export const CABLE = { spread: 1.9, sag: 0.035, hang: 4.5 };
// The oil field's pipes (desert; map.oil.pipes): radius, elbow bend radius, centre height above the ground, the least
// riser (two elbows' worth; a cut pipe's drop, tools/editor/marks.js) - the Blender fittings (tools/blender/build_models.py:
// PIPE_R, PIPE_B) are made to match; piece: the most a collider runs along a stretch, hp: each piece's (explosives only - a rocket or shell breaks
// about 2.5 m either side of where it bursts - or a tank driving through; bullets and jeeps can't)
// The signature props (build_signature in tools/blender/build_models.py): their colliders, one box a prop, as
// [min, max, surface] from the prop's foot as it stands unturned (its front toward -z; the ruined arch's is its whole
// pier, the water tower's its tank, the bench's its seat). None is destructible. A seeded level gets a few
// (generateMap's Signature props pass); the level editor puts them down anywhere (tools/editor/paint.js).
export const SIGNATURE = {
  lighthouse: [[-2.05, -0.5, -2.05], [2.05, 18, 2.05], 'stone'], windmill: [[-2.7, -0.5, -2.7], [2.7, 10.2, 2.7], 'stone'],
  chapel: [[-3.2, -0.5, -5], [3.2, 6.5, 5], 'stone'], water_tower: [[-2.65, 9, -2.65], [2.65, 13.8, 2.65], 'metal'],
  ruined_arch: [[-3.3, -0.5, -0.8], [-1.9, 6.9, 0.8], 'stone'], summit_cross: [[-1.1, -0.3, -1.1], [1.1, 1.1, 1.1], 'stone'],
  market_stall: [[-1.2, 0, -0.55], [1.2, 0.92, 0.55], 'wood'], hay_cart: [[-0.8, 0, -1.4], [0.8, 2.3, 1.4], 'wood'],
  beach_hut: [[-1.4, -0.5, -1.9], [1.4, 3.4, 1.3], 'wood'], rowboat: [[-0.85, -0.3, -2], [0.85, 0.7, 2], 'wood'],
  shrine: [[-0.12, 0, -0.12], [0.12, 2, 0.12], 'wood'], milestone: [[-0.22, -0.3, -0.12], [0.22, 0.9, 0.12], 'stone'],
  bench: [[-0.9, 0, -0.25], [0.9, 0.5, 0.25], 'wood'], lobster_pots: [[-0.8, 0, -0.35], [1.1, 0.85, 0.4], 'wood'],
  clay_jars: [[-0.75, 0, -0.85], [0.85, 1, 0.6], 'brick'], firewood: [[-1.1, 0, -0.5], [1.1, 1.55, 0.5], 'wood'],
  trough: [[-0.95, -0.3, -0.4], [0.95, 0.8, 0.4], 'stone'],
};
// a prop's local (a, b) turned by yaw into the world (as the client draws it: yaw PI/2 takes (a, b) to (b, -a))
export const turnXZ = (a, b, yaw) => { const c = Math.cos(yaw), s = Math.sin(yaw); return [a * c + b * s, b * c - a * s]; };

// The railway across the battlefield (a seeded map that draws one: layout.shape.rail): a line along the front (z), the
// armoured train's (shared/vehicles.js trainStep). step: m between its points; piece: m of track a breakable box
// carries (only explosives cut it: rocketOnly); half: the track bed's half width; hp: a piece's; grade: the steepest
// it climbs; radius: its tightest curve; wander: how far it may swing off its middle line, off: how far that may lie
// off the HQs' middle x; hq: how near an HQ it may pass; tries: lines tried; clear: m it keeps off flag squares;
// bridge: m the ground may fall under it before it's carried on a deck; span / cut: the most of it that may be on a
// deck, the deepest cutting (else no line on that map); end: m inside the combat line its buffers stand; swing: the
// least it swings sideways across the combat area (a gentle curve, never dead straight); under: m the rails may stand
// over the ground as graded under the bed (1.6x that under its middle) before that stretch is put on the deck too
// a jeep at every flag (generateMap): none within `near` m past a flag's outer edge, one is parked `from`-`to` m past it
// (then, wanting room: anywhere from its inner edge out to `far` m past the outer, on a road or up to `slope` m of fall across it)
export const FLAG_JEEP = { near: 25, from: 3, to: 31, far: 60, slope: 1.5 };
export const RAIL = { swing: 25, step: 2, piece: 6, half: 1.6, hp: 150, grade: 0.045, radius: 230, wander: 45, off: 80, hq: 55, tries: 160, clear: 6, bridge: 5, span: 0.3, cut: 9, end: 14, under: 1 };
export const PIPE = { r: 0.17, bend: 0.4, lift: 0.55, riser: 0.9, piece: 3, hp: 150 };
// A pipe's heights along its line, smoothed in place: ys[i] starts at what point i needs (PIPE.lift over the highest
// ground near it), fixed[i] holds a point where it is (a dive under a road, a branch's end on the header). Smoothed
// 1-2-1 a few times but never sunk more than 0.25 m under what a point needs, so it follows the ground - down into a
// hollow, up over a rise - with the bumps taken out, bridging only small dips. (shared/map.js's pipes, and the client's
// export line beyond the combat area: pipeOut in main.js)
export function pipeProfile(ys, fixed) {
  const need = ys.slice(), n = ys.length - 1, t = ys.slice();
  for (let pass = 0; pass < 6; pass++) {
    for (let i = 1; i < n; i++) t[i] = fixed[i] ? ys[i] : (ys[i - 1] + 2 * ys[i] + ys[i + 1]) / 4;
    for (let i = 1; i < n; i++) ys[i] = fixed[i] ? ys[i] : Math.max(t[i], need[i] - 0.25);
  }
  return ys;
}
export function cablePoint(L, s, out = [0, 0, 0]) {
  const P = L.pts, C = L.cum;
  let i = 1;
  while (i < P.length - 1 && C[i] < s) i++;
  const a = P[i - 1], b = P[i], span = C[i] - C[i - 1], u = clamp((s - C[i - 1]) / span, 0, 1);
  out[0] = a[0] + (b[0] - a[0]) * u; out[1] = a[1] + (b[1] - a[1]) * u - span * CABLE.sag * 4 * u * (1 - u) + 0.17; out[2] = a[2] + (b[2] - a[2]) * u;
  return out;
}
export const TOWER = { half: 3.2, height: 34, mast: 40, fall: 8, footHp: 200, seg: 1.25 };   // fall: seconds from the second fundament to the ground
const TOWER_SECTIONS = [[0, 3.2], [10, 2.1], [20, 1.3], [30, 0.7], [34, 0.5]];
export function towerHalf(y) {
  if (y >= TOWER.height) return 0.12;   // antenna
  for (let i = 1; i < TOWER_SECTIONS.length; i++) {
    const [y0, h0] = TOWER_SECTIONS[i - 1], [y1, h1] = TOWER_SECTIONS[i];
    if (y <= y1) return h0 + (h1 - h0) * Math.max(0, (y - y0) / (y1 - y0));
  }
  return 0.5;
}
export const TOWER_FEET = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
// A mast may stand turned (t.yaw, radians, as a frame's: shared/frames.js; absent when 0, which every generated map
// is - the level editor turns them): its fall directions turn with it. towerDirVec(dir) alone is the mast's own
// (local) direction, towerDirVec(dir, t.yaw) the world's.
export const towerDirVec = (dir, yaw = 0) => [Math.cos(dir * Math.PI / 4 - yaw), Math.sin(dir * Math.PI / 4 - yaw)];
// a point (lx, lz) off a mast's middle in its own frame, in the world
export function towerCorner(t, lx, lz) {
  if (!t.yaw) return [t.x + lx, t.z + lz];
  const c = Math.cos(t.yaw), s = -Math.sin(t.yaw);
  return [t.x + c * lx - s * lz, t.z + s * lx + c * lz];
}
// the standing lattice's colliders (ghost boxes: each section's four leaning legs, then the antenna), as
// [x0, y0, z0, x1, y1, z1], for a mast standing at t.x, t.y, t.z (turned by t.yaw)
export function towerStanding(t) {
  const out = [];
  for (let i = 1; i < TOWER_SECTIONS.length; i++) {
    const [y0, h0] = TOWER_SECTIONS[i - 1], [y1, h1] = TOWER_SECTIONS[i];
    for (const [sx, sz] of TOWER_FEET) {
      const [xa, za] = towerCorner(t, sx * h0, sz * h0), [xb, zb] = towerCorner(t, sx * h1, sz * h1);
      out.push([Math.min(xa, xb) - 0.15, t.y + y0, Math.min(za, zb) - 0.15, Math.max(xa, xb) + 0.15, t.y + y1, Math.max(za, zb) + 0.15]);
    }
  }
  out.push([t.x - 0.15, t.y + TOWER.height, t.z - 0.15, t.x + 0.15, t.y + TOWER.mast, t.z + 0.15]);
  return out;
}
// Where a fallen mast breaks (heights up the mast; multiples of the drawn 2.5 m panels)
export const TOWER_BREAKS = [0, 10, 17.5, 25, 32.5, 40];
// The point y up a mast fallen toward dir, once it lies on the ground in sections: out = [x, z, ground, hx, hz]
// (hx, hz: that section's heading). A height exactly on a break belongs to the section above it.
export function towerLay(t, dir, y, out = [0, 0, 0, 0, 0], noGround = false) {
  const L = t.lay[dir];
  let i = L.length - 1;
  while (i > 0 && y < L[i].y0) i--;
  const s = L[i], u = Math.max(0, y - s.y0), [dx, dz] = towerDirVec(dir, t.yaw), c = Math.cos(s.tw), sn = Math.sin(s.tw);
  const hx = dx * c - dz * sn, hz = dz * c + dx * sn;
  out[0] = t.x + dx * s.along - dz * s.lat + hx * u; out[1] = t.z + dz * s.along + dx * s.lat + hz * u;
  if (!noGround) { const k = Math.min(s.g.length - 1.001, u / 0.5), j = Math.floor(k); out[2] = s.g[j] + (s.g[j + 1] - s.g[j]) * (k - j); }
  out[3] = hx; out[4] = hz;
  return out;
}

// Fisher-Yates with the given stream: the same order on every engine (a sort with a random comparator depends on the
// engine's sort algorithm, so server and client could build different maps)
function shuffle(a, rnd) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); const t = a[i]; a[i] = a[j]; a[j] = t; } return a; }
const HASH_CELL = 4;
const NO_FRAMES = Object.freeze([]);

function segDist(x, z, a, b) {
  const dx = b[0] - a[0], dz = b[1] - a[1], L2 = dx * dx + dz * dz || 1;
  const t = clamp(((x - a[0]) * dx + (z - a[1]) * dz) / L2, 0, 1);
  return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t);
}

// Generated battlefields put their capture points anywhere on dry land: 4-6 flags at least FLAG_GAP apart, clear of
// the HQs, the river and the map edge, with ground on at least one flank of the river for each side. Lettered west
// to east, so A sits nearest the west HQ. Falls back to the classic five-flag layout if the seed's land won't fit.
const FLAG_GAP = 64;
const CLASSIC_FLAGS = [[-100, -48], [-58, 66], [-6, -2], [72, -62], [104, 58]];
// One flag is the town (placeTown): a wide dry site anywhere on the map clear of the HQs, picked first; the others
// keep their distance from it.
const TOWN_SIZES = [[44, 58], [38, 50], [32, 44]];   // levelled site [inner, outer] radius, biggest that fits
// a seeded shape's kind of town (levels.js): a village on a small site, the usual town, or a large one where it fits
const TOWN_KIND_SIZES = { village: [[30, 42]], town: TOWN_SIZES, large: [[54, 68], [48, 62], ...TOWN_SIZES] };
function placeTown(seed, rawHeight, riverDist, riverWidth, hqs, siteOk = () => true, s = 1, kind = null) {   // (s: the level's size over 400)
  const rng = mulberry32((seed ^ 0x6a09e667) >>> 0);
  for (const [inner, outer] of TOWN_KIND_SIZES[kind] ?? TOWN_SIZES) {
    let best = null, bestScore = Infinity;
    for (let i = 0; i < 600; i++) {
      const x = (rng() * 2 - 1) * (160 * s - outer), z = (rng() * 2 - 1) * (160 * s - outer), h = rawHeight(x, z);   // the whole site inside the edge hills
      if (h < 1.2 || hqs.some((q) => Math.hypot(x - q.x, z - q.z) < outer + 46) || !siteOk(x, z)) continue;
      if (riverDist(x, z) < 27 || riverDist(x, z) * riverWidth < Math.max(outer + 4, 20 * riverWidth + outer - 20)) continue;
      let wet = 0, spread = 0;   // dry all round, and not too steep a hill to level
      for (let k = 0; k < 16; k++) {
        const a = k * Math.PI / 8;
        for (const f of [0.4, 0.7, 1]) {
          const hh = rawHeight(x + Math.cos(a) * outer * f, z + Math.sin(a) * outer * f);
          if (hh < 0.3) wet++;
          if (f < 1) spread = Math.max(spread, Math.abs(hh - h));
        }
      }
      if (wet > 1 || spread > 9) continue;
      const score = spread + rng() * 10;   // anywhere: level ground preferred, then chance
      if (score < bestScore) { bestScore = score; best = [Math.round(x), Math.round(z)]; }
    }
    if (best) return { x: best[0], z: best[1], inner, outer };
  }
  return null;
}
function placeFlags(seed, rawHeight, riverDist, riverWidth, hqs, withTown = true, siteOk = () => true, s = 1, kind = null) {
  const rng = mulberry32((seed ^ 0x51a6f1a9) >>> 0);
  const town = withTown ? placeTown(seed, rawHeight, riverDist, riverWidth, hqs, siteOk, s, kind) : null;
  const gap = s > 1 ? FLAG_GAP * (1 + (s - 1) * 0.6) : FLAG_GAP;   // a bigger map: the flags spread out (a little less than it grows)   // (a biome without towns: none)
  const dry = (x, z) => {
    // a flag's levelled site reaches 42 m: keep it off the river's banks, or it would dam the water
    if (rawHeight(x, z) < 1.2 || riverDist(x, z) < 27 || riverDist(x, z) * riverWidth < Math.max(46, 20 * riverWidth + 22)) return false;
    let wet = 0;   // the capture zone and its site should be land, not a spit in a lake
    for (let k = 0; k < 12; k++) {
      const a = k * Math.PI / 6;
      if (rawHeight(x + Math.cos(a) * 18, z + Math.sin(a) * 18) < 0.3 || rawHeight(x + Math.cos(a) * 32, z + Math.sin(a) * 32) < 0.3) wet += 2;
      if (rawHeight(x + Math.cos(a) * 44, z + Math.sin(a) * 44) < 0.3) wet++;
    }
    return wet <= 2;
  };
  const make = (pts) => pts.sort((a, b) => a[0] - b[0] || a[1] - b[1])
    .map(([x, z, t], i) => (t ? { name: 'ABCDEF'[i], x, z, title: kind === 'village' ? 'Village' : 'Town', approach: null, inner: t.inner, outer: t.outer, town: true }
      : { name: 'ABCDEF'[i], x, z, title: '', approach: null, inner: 29, outer: 42 }));
  for (let attempt = 0; attempt < 60; attempt++) {
    const want = s > 1 ? 5 + Math.floor(rng() * 1.6) : 4 + Math.floor(rng() * 2.6);   // 4, 5 or 6 (5 most often); a bigger map 5 or 6
    const pts = town ? [[town.x, town.z, town]] : [];
    for (let tries = 0; tries < 400 && pts.length < want; tries++) {
      const x = (rng() * 2 - 1) * 128 * s, z = (rng() * 2 - 1) * 126 * s;
      if (hqs.some((h) => Math.hypot(x - h.x, z - h.z) < 58 * s)) continue;
      if (town && Math.hypot(x - town.x, z - town.z) < Math.max(gap, town.outer + 30)) continue;
      if (pts.some(([px, pz]) => Math.hypot(x - px, z - pz) < gap) || !siteOk(x, z)) continue;
      if (dry(x, z)) pts.push([x, z]);
    }
    const west = pts.filter(([x]) => x < -30 * s).length, east = pts.filter(([x]) => x > 30 * s).length;
    if (pts.length === want && west >= 1 && east >= 1 && Math.abs(west - east) <= 2) return make(pts.map(([x, z, t]) => [Math.round(x), Math.round(z), t]));
  }
  return make(CLASSIC_FLAGS.map(([x, z]) => [Math.round(x * s), Math.round(z * s)]));
}

// Roads for generated flags: the relative neighbourhood graph of HQs and flags (an edge survives unless some third
// point is nearer to both ends), which links neighbours without crossing roads, plus a second road out of each HQ.
// The two HQs are never joined directly.
function planRoads(flags, hqs) {
  const nodes = [...hqs.map((h, i) => ({ name: `H${i}`, x: h.x, z: h.z, hq: true })), ...flags];
  const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z), roads = [], has = new Set();
  const add = (a, b) => { const k = [a.name, b.name].sort().join(); if (!has.has(k)) { has.add(k); roads.push({ from: a.name, to: b.name, via: null, infantry: false }); } };
  for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) {
    const a = nodes[i], b = nodes[j], d = dist(a, b);
    if (a.hq && b.hq) continue;
    if (nodes.some((c) => c !== a && c !== b && Math.max(dist(a, c), dist(b, c)) < d)) continue;
    add(a, b);
  }
  for (const h of nodes.filter((n) => n.hq)) {
    const near = flags.slice().sort((a, b) => dist(a, h) - dist(b, h));
    for (const f of near.slice(0, 2)) add(h, f);
  }
  return roads;
}

// A map's queries over its data. Generation reads them while it builds, the live map afterwards: the same code.
// holes: where blasts broke frozen water ([x, z, r], map.iceHoles): the ice carries nothing there
function groundOf(heights, MAP_SIZE, MAP_RES, iceY, holes = [], skirt = null) {
  const N = MAP_RES + 1, CELL = MAP_SIZE / MAP_RES, HALF = MAP_SIZE / 2;
  const fineAt = (x, z) => {
    const gx = clamp((x + HALF) / CELL, 0, MAP_RES - 1e-4), gz = clamp((z + HALF) / CELL, 0, MAP_RES - 1e-4);
    const i = Math.floor(gx), j = Math.floor(gz);
    const fx = gx - i, fz = gz - j;
    const h00 = heights[j * N + i], h10 = heights[j * N + i + 1];
    const h01 = heights[(j + 1) * N + i], h11 = heights[(j + 1) * N + i + 1];
    if (fx + fz <= 1) return h00 + (h10 - h00) * fx + (h01 - h00) * fz;
    return h11 + (h01 - h11) * (1 - fx) + (h10 - h11) * (1 - fz);
  };
  // beyond the square: the skirt's ground, meeting the map's edge exactly (without one, the edge carried straight out)
  const outAt = skirt ? skirtGround(skirt, HALF, fineAt) : null;
  const heightAt = outAt ? (x, z) => (x >= -HALF && x <= HALF && z >= -HALF && z <= HALF ? fineAt(x, z) : outAt(x, z)) : fineAt;
  const inHole = (x, z) => {
    for (let i = 0; i < holes.length; i++) { const o = holes[i], dx = x - o[0], dz = z - o[1]; if (dx * dx + dz * dz < o[2] * o[2]) return true; }
    return false;
  };
  const solidAt = (x, z) => { const h = heightAt(x, z); return iceY !== null && h < iceY && !inHole(x, z) ? iceY : h; };
  const normalAt = (x, z, out = [0, 1, 0]) => {
    const e = CELL * 0.5;
    const dx = heightAt(x + e, z) - heightAt(x - e, z);
    const dz = heightAt(x, z + e) - heightAt(x, z - e);
    const l = Math.hypot(dx, 2 * e, dz);
    out[0] = -dx / l; out[1] = (2 * e) / l; out[2] = -dz / l;
    return out;
  };
  return { heightAt, solidAt, normalAt };
}
// metres to the nearest sample point in roadGrid (8 m cells; filled as generation lays roads and streets)
export function roadDistIn(roadGrid) {
  return (x, z) => {
    let best = Infinity;
    const cx = Math.floor(x / 8), cz = Math.floor(z / 8);
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      const cell = roadGrid.get((cx + dx + 64) * 256 + cz + dz + 64);
      if (cell) for (const q of cell) { const d = Math.hypot(q[0] - x, q[1] - z); if (d < best) best = d; }
    }
    return best;
  };
}
// metres to the town's paving (streets: filled as the town is built)
export function pavedDistIn(streets) {
  return (x, z) => {
    let best = Infinity;
    for (const st of streets) {
      const P = st.pts;
      let d = P.length === 1 ? Math.hypot(x - P[0][0], z - P[0][1]) : Infinity;
      for (let i = 1; i < P.length; i++) d = Math.min(d, segDist(x, z, P[i - 1], P[i]));
      best = Math.min(best, d - st.half);
    }
    return best;
  };
}

export function createMap(source = 1337) { return liveMap(generateMap(source)); }

// The map as data: plain values, arrays and objects only, nothing live (shared/mapfile.js refuses anything else).
export function generateMap(source = 1337) {
  const layout = typeof source === 'object' ? source : levelDefinition(source);
  const { seed, river } = layout;
  const B = biome(layout.biome);   // what kind of land (shared/biomes.js): which settlements, trees, colours
  const IS = B.terrain.islands || 0;   // an archipelago (no river: the sea between the islands)
  // a coast (a base map's layout.coast, shared/gen/coast.js): the land ends in cliffs over the sea, which runs on past the edge
  const CO = layout.coast ? makeCoast(layout.coast, seed) : null, SEAS = IS || !!CO;
  // the level's size and grid (these names shadow the module's standard ones for everything below): 2.5 m cells,
  // the play area 12 m inside the edge; MS = its size over the standard 400 (1 keeps the standard maps identical)
  const MAP_SIZE = layout.size ?? 400, MAP_RES = Math.round(MAP_SIZE / 2.5), CELL = MAP_SIZE / MAP_RES, HALF = MAP_SIZE / 2, PLAY_BOUND = HALF - 12;
  const MS = MAP_SIZE / 400, AREA = MS * MS, HASH_DIM = Math.ceil(MAP_SIZE / HASH_CELL);
  const rng = mulberry32(seed);
  const N = MAP_RES + 1;
  const heights = new Float32Array(N * N);

  // The main river runs across its own frame (riverFrame in levels.js: north-south at angle 0, as every river once
  // did; a seeded level may turn it diagonal or along the flank), optionally with a tributary out to one side and
  // ponds. riverDist is the distance to the nearest channel in units of a standard-width river, so everything that
  // keeps clear of water (carving, fords, flag sites, road grading) scales with how wide the water is.
  const rw = (river.width ?? 1) * (B.terrain.riverWidth ?? 1);
  const RF = riverFrame(river);
  const riverSide = (x, z) => Math.sign(RF.off(x, z));   // which bank
  // where the river crosses the line at z (the alpine gorge's crossings, which span it in x): exact at angle 0
  const riverX = (z) => { if (!river.angle) return RF.mid(z); let x = river.x; for (let k = 0; k < 6; k++) x -= RF.off(x, z) / (RF.dir[0] || 1); return x; };
  const branch = river.branch;
  const branchZ = (x) => branch.z + branch.wave * Math.sin(x * branch.freq + branch.phase);   // (in the river's frame: x across, z along)
  const riverDist = (x, z) => {
    if (IS || river.none) return 999;   // (the archipelago's sea; a seeded valley with lakes only)
    const o = RF.off(x, z);
    let d = Math.abs(o) / rw;
    if (branch && o * branch.side > 0) d = Math.min(d, Math.abs(RF.along(x, z) - branchZ(RF.across(x, z))) / (rw * branch.width));
    return d;
  };
  const lakes = river.lakes || [];
  // a lake with a shape of its own (a base map's: l.shape): stretched (sx, sz: its half-lengths over r, turned by
  // rot), its shore pushed in and out by lobes ([harmonic, depth, phase]: coves and points) and roughened; the
  // distance from its middle in units of the shore's radius that way, like the round ones' d
  const lakeShape = (l, x, z) => {
    const { sx = 1, sz = 1, rot = 0, lobes = [] } = l.shape, c = Math.cos(rot), sn = Math.sin(rot);
    const dx = x - l.x, dz = z - l.z, a = (dx * c + dz * sn) / sx, b = (-dx * sn + dz * c) / sz, th = Math.atan2(b, a);
    let rr = 1;
    for (const [k, amp, ph] of lobes) rr += amp * Math.sin(k * th + ph);
    rr *= 0.88 + 0.24 * fbm(x * 0.045 + 3.1, z * 0.045 - 1.7, seed + 13, 2);
    return Math.hypot(a, b) / (l.r * Math.max(0.35, rr));
  };
  // Base maps' relief: plateau-topped hills (top = flat fraction of the radius) and ridges along a polyline, both with a
  // little noise so the crests aren't machined. Negative h digs hollows. The river is carved afterwards.
  const terrain = layout.terrain || {}, relief = terrain.relief ?? 1;
  const hills = terrain.hills || [], ridges = terrain.ridges || [];
  const crest = (x, z) => 0.8 + 0.4 * fbm(x * 0.03 + 5.3, z * 0.03 - 2.1, seed + 11, 2);
  const rough = terrain.rough ?? 1;   // scales the ridges and broken ground below (0: the old smooth rolling country)
  // Alpine land (B.terrain.alpine): one valley winds from HQ to HQ (through z ~ 0 at both ends), and either side of it
  // the land climbs into ridged mountains up to ~75 m with bands of cliff (the slope terraced into steps where it's
  // high); the valley floor keeps the rolling ground. The flags, the village and the farms stay on the floor
  // (onValleyFloor). Own stream for its shape.
  const AL = B.terrain.alpine || 0;
  const alr = mulberry32((seed ^ 0x3ad9e1c7) >>> 0);
  // (on a bigger level - MS > 1 - the valley winds wider and the ranges either side stand taller: room for them inside)
  const SH = layout.shape ?? {};   // a seeded level's shape (levels.js); none: built as every map once was
  // its settlements (levels.js shape.towns, biggest first): none, or a kind each; a layout without them has its one town
  const TK = SH.towns, mainKind = TK ? TK[0] ?? null : null, withTowns = !!B.structures.town && (!TK || TK.length > 0);
  const kindTitle = (k) => (k === 'village' ? 'Village' : 'Town');
  // a base map's hillside (shape.ridge 'hillside', layout.hillside; never drawn for a seed): no winding valley between
  // ranges but a pass - a level floor between two mountainsides (layout.hillside.sides), each its own hillside and
  // mountain - see hillLift below
  const HS = AL && SH.ridge === 'hillside' ? layout.hillside : null;
  const valleyA = (alr() < 0.5 ? -1 : 1) * (14 + alr() * 26) * MS, valleyPh = alr() * 6.283, valleyW = HS ? (alr(), 400 * MS) : (46 + alr() * 14) * MS * (SH.ridge === 'open' ? 1.3 : 1), HQX = 150 * MS;
  // (through both HQs: where they stand off the middle line, the valley runs from one to the other)
  const [vq0, vq1] = layout.hqs[0].x <= layout.hqs[1].x ? layout.hqs : [layout.hqs[1], layout.hqs[0]];
  const hqLine = (x) => (vq0.z === 0 && vq1.z === 0 ? 0 : vq0.z + (vq1.z - vq0.z) * clamp((x + HQX) / (2 * HQX), -0.2, 1.2));
  // (the pass: each side's foot, where its slope meets the floor, wanders; the floor's middle lies halfway between
  // them, so the valley's distances - mountainMask, the summits' climb, onValleyFloor - read as metres up a slope)
  const footZ = (S, x) => S.foot + S.wave * Math.sin(x * 0.0105 + S.ph) + 0.4 * S.wave * Math.sin(x * 0.027 + 1.7 + S.ph);
  const [HN, HSo] = HS ? [HS.sides.find((S) => S.dir > 0), HS.sides.find((S) => S.dir < 0)] : [];
  const valleyZ = HS ? (x) => (footZ(HN, x) + footZ(HSo, x)) / 2 : (x) => valleyA * Math.sin(Math.PI * x / HQX) + 9 * MS * Math.cos(valleyPh) * Math.sin(2 * Math.PI * x / HQX) + hqLine(x);   // at both HQs (x = +-HQX)
  // the central range: down the middle of the valley between the HQs (fading out before them), the valley parting
  // round it into two branches each as wide as the floor elsewhere - the side ranges stand back to make room - and a
  // pass at each end of it where its crest drops low enough to cross. Own stream (after the valley's draws).
  // (a seeded shape may make it short, or leave it out: one open valley)
  const ridgeL = (0.52 + alr() * 0.12) * HQX * (SH.ridge === 'short' ? 0.5 : 1), ridgeW = (32 + alr() * 10) * MS;
  const passes = [-ridgeL * (0.25 + alr() * 0.35), ridgeL * (0.25 + alr() * 0.35)];
  const split = SH.ridge === 'open' || HS ? () => 0 : (x) => smoothstep(ridgeL + 45 * MS, ridgeL, Math.abs(x));   // 1 along the range, 0 at its ends
  const floorW = HS ? (x) => (footZ(HSo, x) - footZ(HN, x)) / 2 : (x) => valleyW + split(x) * ridgeW;                       // the valley's outer edge (each branch valleyW wide)
  const mountainMask = (x, z) => (AL ? smoothstep(floorW(x), floorW(x) + 70 * MS, Math.abs(z - valleyZ(x))) : 0);
  const ridgeMask = (x, z) => (AL ? split(x) * smoothstep(ridgeW, ridgeW * 0.25, Math.abs(z - valleyZ(x))) : 0);
  const peakK = Math.pow(MS, 0.8);   // the peaks: ~75 m on a standard level, ~105 m at 600 m
  const onValleyFloor = (x, z) => !AL || (mountainMask(x, z) < 0.04 && ridgeMask(x, z) < 0.04);
  const bands = (lift, m) => {   // cliff bands: the higher slopes stepped into ledges and faces
    const t = lift / 8, f = t - Math.floor(t);
    return lerp(lift, 8 * (Math.floor(t) + smoothstep(0.3, 0.7, f)), smoothstep(0.25, 0.6, m) * 0.7);
  };
  // The hillside: from its foot the ground climbs at a grade that steepens as it goes (top: the crest's height over the
  // floor), cut into spurs and gullies running down it (spur: their height, spurLen: from one spur to the next) and
  // broken by rock outcrops (crag: how high their steps stand) - cover for infantry, rough going for vehicles. Past
  // the crest the mountainside: steeper (mtnGrade), rugged with ridges and a few low ledges, still climbable on foot
  // for mtnLen metres - the combat area's top - and then the high peaks behind it.
  // (each side S: dir 1 rises toward the north, -z; -1 toward the south; its own noise by its salt)
  const hillLift = (x, z) => HS.sides.reduce((h, S) => h + sideLift(S, x, z), 0);
  const sideLift = (S, x, z) => {
    const k = S.salt ?? 0;
    const crest = S.crest + S.dir * (22 * Math.sin(x * 0.0083 + S.ph * 2) + 18 * (fbm(x * 0.006 - 7.3, 0.5 + k, seed + 97, 2) - 0.5) * 2);   // (it wanders)
    const f = footZ(S, x), up = (f - z) * S.dir, span = Math.max(1, (f - crest) * S.dir);
    if (up < -25) return 0;
    const u = Math.max(0, up), t = Math.min(u / span, 1);
    let h = S.top * (0.6 * t + 0.4 * t * t) * smoothstep(-25, 20, up);
    if (u > span) {
      const v = u - span, n = fbm(x * 0.012 + 3.7 + k, z * 0.012 - 8.1, seed + 41, 4), ridged = 1 - Math.abs(2 * n - 1);
      const rise = v * S.mtnGrade * (0.7 + 0.6 * ridged) * smoothstep(0, 30, v);
      const peaks = smoothstep(S.mtnLen, S.mtnLen + 140, v) * (40 + 60 * ridged * ridged) * peakK;
      h += bands(rise + peaks, 0.35 + 0.65 * smoothstep(S.mtnLen, S.mtnLen + 60, v));
    }
    const slope = smoothstep(0, 40, up) * smoothstep(span + S.mtnLen + 20, span + S.mtnLen - 30, up);   // 1 on the hillside and the mountainside below the peaks
    // (the spurs wander across the slope, some deep and some barely there, so they don't comb it evenly)
    const wob = 110 * (fbm(x * 0.005 + 1.1 + k, z * 0.006 - 4.2, seed + 93, 3) - 0.5), deep = smoothstep(0.3, 0.7, fbm(x * 0.009 + 4.4, z * 0.004 + 2.2, seed + 99, 2));
    h += slope * S.spur * (0.25 + 1.1 * deep) * (0.55 + 0.6 * t) * Math.sin((x + wob) * 2 * Math.PI / S.spurLen + S.ph * 3);
    const n = fbm(x * 0.03 - 2.6, z * 0.03 + 7.4, seed + 95, 3), r = 1 - Math.abs(2 * n - 1);
    h += slope * smoothstep(0.86, 0.92, r) * S.crag * (1 + smoothstep(span, span + 60, u));   // (bigger crags up the mountainside)
    return h;
  };
  const alpineLift = (x, z) => {
    if (HS) return hillLift(x, z);
    let lift = 0;
    const m = mountainMask(x, z);
    if (m > 0) {
      const n = fbm(x * 0.012 + 3.7, z * 0.012 - 8.1, seed + 41, 4), ridged = 1 - Math.abs(2 * n - 1);
      lift += bands(m * (24 + 52 * ridged * ridged) * AL * peakK, m);
    }
    const r = ridgeMask(x, z);
    if (r > 0) {
      const n = fbm(x * 0.014 - 6.2, z * 0.014 + 2.9, seed + 43, 4), ridged = 1 - Math.abs(2 * n - 1);
      const pass = 1 - 0.85 * Math.max(...passes.map((px) => Math.exp(-(((x - px) / (18 * MS)) ** 2))));
      lift += bands(r * (20 + 58 * ridged * ridged) * AL * peakK * pass, r);
    }
    return lift;
  };
  // Desert land (B.terrain.desert): a flatter basin where fields of dunes march across the wind (a long gentle windward
  // slope, a short steep slip face, crests that wander and fade), three to five flat-topped buttes - cliff walls over
  // a skirt of scree, a cap-rock ledge - and, where the river would run, a dry wadi (B.terrain.dry: a sandy bed
  // above the water line, no bridges) with one oasis pond in it. The flags and the town keep off the buttes
  // (desertSiteOk). Own stream for its shape.
  const DS = B.terrain.desert || 0, DRY = B.terrain.dry || 0;
  const dsr = mulberry32((seed ^ 0x51ed270b) >>> 0);
  const duneA = dsr() * Math.PI, duneL = 34 + dsr() * 12, duneC = Math.cos(duneA), duneS = Math.sin(duneA);
  const buttes = [];
  // a seeded shape's mesa: one broad table land toward the middle, off the line between the HQs (its own stream)
  const msr = mulberry32((seed ^ 0x2545f491) >>> 0);
  if (DS && SH.desert === 'mesa') {
    for (let i = 0; i < 60; i++) {
      const r = 48 + msr() * 22, x = (msr() * 2 - 1) * 55, z = (msr() < 0.5 ? -1 : 1) * (40 + msr() * 50), h = 12 + msr() * 5;
      if (riverDist(x, z) * rw < r * 1.3 + 14 || layout.hqs.some((q) => Math.hypot(q.x - x, q.z - z) < r * 1.3 + 50)) continue;
      buttes.push({ x, z, r, h, ph: msr() * 6.283, skirt: 1.3, mesa: true }); break;
    }
  }
  if (DS) {
    for (let i = 0, want = (SH.desert === 'mesa' ? 1 : 3) + Math.floor(dsr() * 3); i < 400 && buttes.length < want; i++) {
      const x = (dsr() * 2 - 1) * 165, z = (dsr() * 2 - 1) * 165, r = 18 + dsr() * 16, h = 18 + dsr() * 16;
      if (riverDist(x, z) * rw < r * 1.6 + 14 || layout.hqs.some((q) => Math.hypot(q.x - x, q.z - z) < r * 1.6 + 45)) continue;
      if (buttes.some((o) => Math.hypot(o.x - x, o.z - z) < o.r * (o.skirt ?? 1.6) + r * 1.6 + 25)) continue;
      buttes.push({ x, z, r, h, ph: dsr() * 6.283 });
    }
  }
  // a seeded level's buttes can be climbed: each has a spur running down from its rim, a ridge about 8 m wide at
  // no more than SPUR_GRADE, pointing roughly toward the middle of the map (a mesa two or three, round it). Its own
  // stream, so the buttes stand where they did.
  const SPUR_GRADE = 0.42, spr = mulberry32((seed ^ 0x68e31da4) >>> 0);
  if (DS && SH.desert) for (const bt of buttes) {
    const toMid = Math.atan2(-bt.z, -bt.x), n = bt.mesa ? 2 + Math.floor(spr() * 2) : 1;
    bt.spurs = Array.from({ length: n }, (_, k) => { const a = toMid + (bt.mesa ? k * 6.283 / n + 0.6 : 0) + (spr() - 0.5) * 1.4; return [Math.cos(a), Math.sin(a)]; });
  }
  const butteAt = (x, z) => {   // 0 off any butte .. 1 on a top (and its scaled distance, for the skirt)
    let lift = 0;
    for (const bt of buttes) {
      const dx = x - bt.x, dz = z - bt.z, sk = bt.skirt ?? 1.65, reach = bt.spurs ? bt.r + bt.h / SPUR_GRADE + 10 : bt.r * 1.7;
      if (Math.abs(dx) > reach || Math.abs(dz) > reach) continue;
      const a = Math.atan2(dz, dx), wob = 1 + 0.13 * Math.sin(a * 3 + bt.ph) + 0.07 * Math.sin(a * 7 - bt.ph * 2) + 0.05 * (fbm(x * 0.08, z * 0.08, seed + 61, 2) - 0.5);
      const d = Math.hypot(dx, dz) / (bt.r * wob);
      const top = smoothstep(1.0, 0.9, d), skirt = smoothstep(sk, 0.95, d);
      let y = bt.h * (top * 0.78 + skirt * skirt * 0.22);
      y += smoothstep(0.84, 0.8, d) * 1.2;   // the cap rock: a lip round the top
      for (const [ux, uz] of bt.spurs ?? []) {   // a spur: down from the rim at SPUR_GRADE, crowned, its sides falling away
        const t = dx * ux + dz * uz - bt.r * 0.82, w = Math.abs(dx * uz - dz * ux);
        if (t < 0 || w > 16) continue;
        const crest = bt.h * 0.78 + 1.2 - t * SPUR_GRADE;
        if (crest > 0) y = Math.max(y, crest * smoothstep(13, 4, w) + 0.3 * smoothstep(4, 0, w) * smoothstep(0, 8, t));
      }
      lift = Math.max(lift, y);
    }
    return lift;
  };
  const onButte = (x, z, m = 0) => buttes.some((bt) => Math.hypot(x - bt.x, z - bt.z) < bt.r * (bt.skirt ? bt.skirt + 0.1 : 1.75) + m);
  const desertLift = (x, z) => {
    let h = 0;
    const field = smoothstep(0.36, 0.56, fbm(x * 0.006 + 41.3, z * 0.006 - 17.9, seed + 51, 3)) * smoothstep(8, 26, riverDist(x, z) * rw);
    if (field > 0.01) {
      const u = x * duneC + z * duneS, v = -x * duneS + z * duneC;
      const warp = (fbm(v * 0.012 + 3.1, u * 0.004, seed + 53, 2) - 0.5) * 60;
      const f = (((u + warp) / duneL) % 1 + 1) % 1;
      const p = f < 0.76 ? smoothstep(0, 0.76, f) : 1 - smoothstep(0.76, 1, f);   // windward slope, then the slip face
      const amp = (3 + 7 * fbm(v * 0.02 + 9.4, u * 0.01, seed + 55, 2)) * field;
      h += p * amp;
    }
    if (buttes.length) h = Math.max(h, butteAt(x, z) - 2);
    return h * DS;
  };
  const desertSiteOk = (x, z) => !onButte(x, z, 8);
  // the canyon's crossings: two or three places along it where its walls come down (own stream)
  const canyon = DRY && SH.desert === 'canyon' ? (() => { const cr = mulberry32((seed ^ 0x7b3e1f29) >>> 0), n = 2 + Math.floor(cr() * 2), out = [];
    for (let k = 0; k < n; k++) out.push({ b: ((k + 0.5) / n * 2 - 1) * 130 * MS + (cr() - 0.5) * 30 * MS, w: 8 + cr() * 5 }); return out; })() : null;
  const oasis = (() => {   // the oasis: a pond in the wadi bed, somewhere toward the middle of the map
    if (!DRY || river.none) return null;
    const [x, z] = RF.at((dsr() * 2 - 1) * 90);
    return { x, z, r: 11 + dsr() * 5 };
  })();
  // Island land (B.terrain.islands): open sea ~9-12 m deep with islands rising out of it - a home island under each
  // HQ, the main island near the middle (the town's), and four to six islets with straits of 16-70 m between them
  // and their neighbours (so every one is an island, and a bridge can reach it). Each has a ragged coast, a sand beach
  // and a shallow shelf (wadeable to ~1.5 m) before the drop to the sea floor, and its land rises inland into hills.
  // Between a few close neighbours a sandbar crosses the strait just under the surface, so infantry can wade over.
  // No river, lakes or edge hills: the sea runs on past the map's edge. Own stream.
  const isles = [], bars = [];
  const SEA = -9;
  const isleDist = (o, x, z) => {   // distance from the island's middle in coast radii (1 at the waterline; a ragged coast)
    const dx = x - o.x, dz = z - o.z, a = Math.atan2(dz, dx);
    const wob = 1 + 0.12 * Math.sin(a * 2 + o.ph) + 0.08 * Math.sin(a * 5 - o.ph * 1.7) + 0.05 * Math.sin(a * 9 + o.ph * 3) + 0.24 * (fbm(x * 0.02 + o.ph, z * 0.02, seed + 71, 3) - 0.5);
    return Math.hypot(dx / o.rx, dz / o.rz) / wob;
  };
  if (IS) {
    const isr = mulberry32((seed ^ 0x1b873593) >>> 0);
    // (islands are ovals: rx, rz; r the larger. The main island lies long between the home islands, a strait each side)
    for (const q of layout.hqs) { const r = (46 + isr() * 8) * MS; isles.push({ x: q.x * 0.93, z: q.z + (isr() - 0.5) * 24 * MS, rx: r, rz: r * (1 + isr() * 0.25), h: 7 + isr() * 6, ph: isr() * 6.283, home: true }); }
    { const rx = (52 + isr() * 10) * MS, main = { x: (isr() * 2 - 1) * 10 * MS, z: (isr() * 2 - 1) * 30 * MS, rx, rz: rx * (1.45 + isr() * 0.3), h: 13 + isr() * 12, ph: isr() * 6.283, main: true };
      if (!SH.isles || SH.isles === 'main') isles.push(main); }
    // a seeded shape's other layouts (own stream): the main island is still the one the town stands on
    const ir = mulberry32((seed ^ 0x3f84d5b5) >>> 0), isle = (x, z, rx, rz, h, more = {}) => isles.push({ x, z, rx, rz, h, ph: ir() * 6.283, ...more });
    if (SH.isles === 'twin') {   // two long islands, north and south of a strait down the middle; the town on one
      const mainSide = ir() < 0.5 ? -1 : 1;
      for (const k of [-1, 1]) isle((ir() * 2 - 1) * 12 * MS, k * (60 + ir() * 10) * MS, (80 + ir() * 12) * MS, (k === mainSide ? 47 : 38) * MS + ir() * 7 * MS, 10 + ir() * 10, k === mainSide ? { main: true } : {});   // (the town's the broader: room for its site)
    } else if (SH.isles === 'ring') {   // islands round a lagoon: a long one north and south (the town's), four small ones between
      const zc = (ir() - 0.5) * 30 * MS, mainSide = ir() < 0.5 ? -1 : 1;
      for (const k of [-1, 1]) isle((ir() * 2 - 1) * 10 * MS, zc + k * 108 * MS, (k === mainSide ? 60 : 48) * MS, (k === mainSide ? 44 : 32) * MS, 10 + ir() * 10, k === mainSide ? { main: true } : {});
      for (const a of [0.62, Math.PI - 0.62, Math.PI + 0.62, -0.62]) { const r = (25 + ir() * 7) * MS; isle(Math.cos(a) * 112 * MS, zc + Math.sin(a) * 112 * MS, r, r * (0.85 + ir() * 0.3), 5 + ir() * 8); }
      if (ir() < 0.6) isle((ir() - 0.5) * 30 * MS, zc + (ir() - 0.5) * 30 * MS, 17 * MS, 15 * MS, 3 + ir() * 3);   // an islet in the lagoon
    } else if (SH.isles === 'chain') {   // a string of islands from one home island to the other, the middle one the town's
      const n = 3 + (ir() < 0.5 ? 1 : 0), A = (ir() < 0.5 ? -1 : 1) * (30 + ir() * 40) * MS, ph = ir() * 6.283, midK = n === 3 ? 1 : 1 + (ir() < 0.5 ? 1 : 0);
      for (let k = 0; k < n; k++) {
        const t = (k + 0.5) / n, x = (t * 2 - 1) * 112 * MS, mid = k === midK;
        const r = (mid ? 54 : 36 + ir() * 8) * MS;
        isle(x, A * Math.sin(Math.PI * t) + 12 * MS * Math.sin(t * 6.283 + ph), r * (mid ? 1 : 0.9 + ir() * 0.2), r * (0.85 + ir() * 0.3), mid ? 14 + ir() * 10 : 6 + ir() * 8, mid ? { main: true } : {});
      }
    }
    for (const o of isles) o.r = Math.max(o.rx, o.rz);
    // every island's shelf keeps SEA_ROOM of open water from the play bound, so a boat can go round it: the home and
    // main islands are moved in (the home island's HQ with it) or narrowed, an islet that won't fit isn't placed
    const SEA_ROOM = 30, room = PLAY_BOUND - SEA_ROOM;
    const reach = (o) => {   // how far the shelf (1.2 coast radii) runs out: -x, +x, -z, +z
      const r = [-Infinity, -Infinity, -Infinity, -Infinity];
      for (let k = 0; k < 72; k++) {
        const a = k / 72 * 6.283, ca = Math.cos(a), sa = Math.sin(a);
        let t = 0; while (t < 400 && isleDist(o, o.x + ca * (t + 2), o.z + sa * (t + 2)) < 1.2) t += 2;
        const x = o.x + ca * t, z = o.z + sa * t;
        r[0] = Math.max(r[0], -x); r[1] = Math.max(r[1], x); r[2] = Math.max(r[2], -z); r[3] = Math.max(r[3], z);
      }
      return r;
    };
    const fits = (o) => reach(o).every((v) => v <= room + 0.5);
    const fit = (o) => {
      for (let it = 0; it < 8; it++) {
        const [nx, px, nz, pz] = reach(o);
        let moved = false;
        for (const [lo, hi, ax] of [[nx, px, 'x'], [nz, pz, 'z']]) {
          if (lo <= room && hi <= room) continue;
          moved = true;
          if (lo + hi > 2 * room) o['r' + ax] *= 2 * room / (lo + hi) * 0.98;   // (too wide for the sea there: narrowed)
          else o[ax] += Math.max(0, lo - room) - Math.max(0, hi - room);
        }
        o.r = Math.max(o.rx, o.rz);
        if (!moved) return;
      }
    };
    for (const o of isles) { const x = o.x, z = o.z; fit(o); o.dx = o.x - x; o.dz = o.z - z; }
    // (both home islands move in by the same, so neither HQ is nearer the middle)
    const homes = isles.filter((o) => o.home), inward = Math.max(...homes.map((o) => -Math.sign(o.x - o.dx) * o.dx));
    for (const o of homes) { const d = -Math.sign(o.x - o.dx) * inward; o.x += d - o.dx; o.dx = d; }
    const gap = (o, x, z, r) => {   // sea between two coasts, roughly (allowing for the ragged edges)
      const d = Math.hypot(o.x - x, o.z - z), ux = (x - o.x) / (d || 1), uz = (z - o.z) / (d || 1);
      return d - (1 / Math.hypot(ux / o.rx, uz / o.rz) + r) * 1.18;
    };
    const core = isles.length, extra = !SH.isles || SH.isles === 'main' ? null : { twin: 1 + Math.floor(ir() * 3), ring: Math.floor(ir() * 2), chain: 1 + Math.floor(ir() * 2) }[SH.isles];
    for (let i = 0, want = extra ?? 4 + Math.floor(isr() * 3); i < 1200 && isles.length < (extra == null ? 3 : core) + want; i++) {
      const r = (28 + isr() * 16) * MS, lim = room - r * 1.2;
      const x = (isr() * 2 - 1) * lim, z = (isr() * 2 - 1) * lim;
      const gs = isles.map((o) => gap(o, x, z, r));
      const o = { x, z, rx: r * (0.85 + isr() * 0.3), rz: r * (0.85 + isr() * 0.3), h: 5 + isr() * 10, ph: isr() * 6.283 };
      if (Math.min(...gs) < 16 * MS || Math.min(...gs) > 60 * MS) continue;
      o.r = Math.max(o.rx, o.rz);
      if (fits(o)) isles.push(o);
    }
    // the sandbars: across the narrowest straits (up to three, at most one per island pair)
    const pairs = [];
    for (let i = 0; i < isles.length; i++) for (let j = i + 1; j < isles.length; j++) {
      const g = gap(isles[i], isles[j].x, isles[j].z, Math.min(isles[j].rx, isles[j].rz));
      if (g < 45 * MS && !(isles[i].home && isles[j].home)) pairs.push([g + isr() * 20, i, j]);
    }
    pairs.sort((a, b) => a[0] - b[0]);
    for (const [, i, j] of pairs.slice(0, 2 + Math.floor(isr() * 2))) bars.push({ a: isles[i], b: isles[j], w: (5 + isr() * 3) * MS, ph: isr() * 6.283 });
  }
  const islandsHeight = (x, z) => {
    let h = SEA - 3 * fbm(x * 0.01, z * 0.01, seed + 75, 2);   // the sea floor
    for (const o of isles) {
      if (Math.abs(x - o.x) > o.r * 2.1 || Math.abs(z - o.z) > o.r * 2.1) continue;
      const d = isleDist(o, x, z);
      let y;
      if (d >= 1.6) continue;
      if (d >= 1.15) y = lerp(-1.6, SEA, smoothstep(1.15, 1.6, d));   // the shelf's edge, down to the sea floor
      else if (d >= 1.0) y = lerp(0.25, -1.6, (d - 1) / 0.15);        // the shallows
      else if (d >= 0.9) y = lerp(1.1, 0.25, (d - 0.9) / 0.1);        // the beach
      else y = 1.1 + o.h * smoothstep(0.9, 0.3, d) * (0.5 + 0.7 * fbm(x * 0.014 + o.ph, z * 0.014 - o.ph, seed + 73, 3)) + (0.9 - d) * 2;   // the land, rising into hills inland
      if (y > h) h = y;
    }
    for (const br of bars) {   // a sandbar: a wandering bank just under the surface from coast to coast
      const ax = br.a.x, az = br.a.z, bx = br.b.x, bz = br.b.z, L = Math.hypot(bx - ax, bz - az);
      const t = clamp(((x - ax) * (bx - ax) + (z - az) * (bz - az)) / (L * L), 0, 1);
      const off = Math.sin(t * Math.PI) * Math.sin(t * 6 + br.ph) * 10 * MS;   // (it curves a little on its way across)
      const px = ax + (bx - ax) * t - (bz - az) / L * off, pz = az + (bz - az) * t + (bx - ax) / L * off;
      const d = Math.hypot(x - px, z - pz);
      if (d > br.w + 14) continue;
      const y = lerp(-0.45 + 0.25 * (fbm(x * 0.05, z * 0.05, seed + 77, 2) - 0.5), SEA, smoothstep(br.w, br.w + 14, d));
      if (y > h) h = y;
    }
    return h;
  };
  // the old edge hills (the play area was walled in): every decision the generator makes still sees them, so the land
  // inside stays as it was, and easeEdge (shared/skirt.js) takes them off the finished ground for the skirt to run on
  const edgeHill = (x, z) => {
    if (SEAS) return 0;
    const e = Math.max(Math.abs(x), Math.abs(z)) / HALF;
    return smoothstep(0.86, 1.0, e) * 42 * (0.6 + 0.4 * fbm(x * 0.02, z * 0.02, seed + 3, 3));
  };
  const onIsland = (x, z, m = 0) => isles.some((o) => isleDist(o, x, z) < 1 - m / o.r);   // on land (m metres in from the coast)
  const rawHeight = (x, z) => {
    if (IS) {   // the archipelago, with the usual small-scale bumps and broken ground on the land
      let h = islandsHeight(x, z);
      const land = smoothstep(0.6, 2.5, h);
      if (land > 0) {
        h += (fbm(x * 0.035, z * 0.035, seed + 7, 3) - 0.5) * 3 * land;
        const broken = smoothstep(0.38, 0.72, fbm(x * 0.009 - 3.3, z * 0.009 + 8.6, seed + 29, 3));
        h += (fbm(x * 0.09 + 2.2, z * 0.09 - 6.4, seed + 31, 2) - 0.5) * (0.35 + 1.5 * broken) * land;
      }
      return h;
    }
    let h = (fbm(x * 0.0075 + 13.1, z * 0.0075 - 7.7, seed, 5) - 0.42) * 34 * relief * (AL ? (HS ? 0.22 : 0.55) : DS ? 0.45 : 1) + 5;   // (the hillside: a nearly level floor, its slope its own)
    if (AL) h += alpineLift(x, z);
    if (DS) h += desertLift(x, z);
    h += (fbm(x * 0.035, z * 0.035, seed + 7, 3) - 0.5) * 3.5;
    // ridge country: in some regions the land folds into sharp crests and ravines (ridged noise: 1 - |2n - 1|)
    const ridgeZone = smoothstep(0.46, 0.68, fbm(x * 0.004 + 9.2, z * 0.004 + 4.1, seed + 23, 3));
    if (ridgeZone > 0 && !HS) { const n = fbm(x * 0.011 + 31.7, z * 0.011 - 17.3, seed + 21, 4), r = 1 - Math.abs(2 * n - 1); h += (r * r * r * 16 - 3) * ridgeZone * relief * rough; }
    // broken ground: hummocks and hollows (~11 m across) that come and go - rough heath next to smooth meadow
    const broken = smoothstep(0.38, 0.72, fbm(x * 0.009 - 3.3, z * 0.009 + 8.6, seed + 29, 3));
    h += (fbm(x * 0.09 + 2.2, z * 0.09 - 6.4, seed + 31, 2) - 0.5) * (0.35 + 1.9 * broken) * rough;
    if (CO) return CO.coastShape(x, z, h);   // (the coast: its cliffs, rock strip and sea; no river, lakes or edge hills)
    for (const k of hills) {
      const d = Math.hypot(x - k.x, z - k.z);
      if (d < k.r) h += k.h * smoothstep(k.r, k.r * (k.top ?? 0), d) * crest(x, z);
    }
    for (const r of ridges) {
      let d = Infinity;
      for (let i = 1; i < r.pts.length; i++) d = Math.min(d, segDist(x, z, r.pts[i - 1], r.pts[i]));
      if (d < r.w) h += r.h * smoothstep(r.w, r.w * (r.top ?? 0), d) * crest(x, z);
    }
    if (!DRY) for (const l of lakes) {
      let d = Math.hypot(x - l.x, z - l.z) / l.r * (0.76 + 0.24 * crest(x, z));   // ragged shore
      if (l.shape) d = lakeShape(l, x, z);
      if (d < 1.4) h = lerp(h, Math.min(h, -1.3), smoothstep(1.4, 0.75, d));
    }
    const rd = riverDist(x, z);
    if (DRY && canyon) {   // a seeded canyon: the wadi's bed between cliffs ~7 m high, their walls easing into slopes where it's crossed
      const cross = Math.max(0, ...canyon.map((c) => smoothstep(c.w + 10, c.w, Math.abs(RF.along(x, z) - c.b))));
      h = lerp(0.85 + 0.25 * fbm(x * 0.05, z * 0.05, seed + 63, 2), h + 7 * smoothstep(0, 1, 1 - cross * 0.35), smoothstep(6.5, lerp(9, 26, cross), rd));
      if (oasis) { const d = Math.hypot(x - oasis.x, z - oasis.z) / oasis.r * (0.8 + 0.2 * crest(x, z)); if (d < 1.5) h = lerp(h, Math.min(h, -1.3), smoothstep(1.5, 0.7, d)); }
    } else if (DRY) {   // a dry wadi: a flat sandy bed a little above the water line between low, crumbling banks
      h = lerp(h, 0.85 + 0.25 * fbm(x * 0.05, z * 0.05, seed + 63, 2), smoothstep(18, 6, rd));
      if (oasis) { const d = Math.hypot(x - oasis.x, z - oasis.z) / oasis.r * (0.8 + 0.2 * crest(x, z)); if (d < 1.5) h = lerp(h, Math.min(h, -1.3), smoothstep(1.5, 0.7, d)); }
    } else h = lerp(h, -1.1, smoothstep(20, 7, rd));
    for (const ford of river.fords) {
      const weight = smoothstep(ford.halfWidth + 4, ford.halfWidth, Math.abs(RF.along(x, z) - ford.z)) * smoothstep(25, 14, Math.abs(RF.off(x, z)) / rw);
      h = lerp(h, Math.max(h, -0.12), weight);
    }
    if (h < -1.4) h = -1.4 + (h + 1.4) * 0.1;
    return h + edgeHill(x, z);   // (the edge hills: generation still places by them; they come off the finished ground, shared/skirt.js easeEdge)
  };

  const hqs = layout.hqs.map((h) => ({ ...h }));
  if (IS) for (const h of hqs) {   // (an HQ moves with its home island, kept clear of the open sea)
    const o = isles.find((o) => o.home && Math.hypot(o.x - o.dx - h.x, o.z - o.dz - h.z) < 60 * MS);
    if (o) { h.x += o.dx; h.z += o.dz; }
  }
  // the archipelago's flags: the town on the main island, one on each islet with room for it (a smaller site, so
  // its levelling stays on the land), then more on the main island and the home islands' far sides up to five.
  // Lettered west to east. Own stream.
  const islandFlags = () => {
    const fr = mulberry32((seed ^ 0x3c6ef372) >>> 0), main = isles.find((o) => o.main);
    const town = withTowns ? placeTown(seed, rawHeight, riverDist, rw, hqs, (x, z) => isleDist(main, x, z) < 1 - 18 / main.r, MS, mainKind) : null;
    const pts = town ? [{ x: town.x, z: town.z, title: kindTitle(mainKind), town: true, inner: town.inner, outer: town.outer }] : [];
    let hqGap = 80, flagGap = 40;   // (a seeded shape short of flags tries again closer: below)
    const siteOn = (o, inner) => {   // the best spot on island o: land all round its site, fairly level, clear of the HQs and other flags
      let best = null, bs = -Infinity;
      for (let i = 0; i < 400; i++) {
        const a = fr() * 6.283, d = Math.sqrt(fr()) * o.r * 0.75, x = o.x + Math.cos(a) * d, z = o.z + Math.sin(a) * d, h = rawHeight(x, z);
        if (Math.abs(x) > PLAY_BOUND - 30 || Math.abs(z) > PLAY_BOUND - 30 || h < 1.5) continue;
        if (hqs.some((q) => Math.hypot(q.x - x, q.z - z) < hqGap * MS) || pts.some((p) => Math.hypot(p.x - x, p.z - z) < p.outer + inner + flagGap * MS)) continue;
        let wet = 0, spread = 0;
        for (let k = 0; k < 12; k++) for (const f of [0.5, 1]) {
          const hh = rawHeight(x + Math.cos(k * 0.5236) * (inner + 9) * f, z + Math.sin(k * 0.5236) * (inner + 9) * f);
          if (hh < 0.6) wet++;
          spread = Math.max(spread, Math.abs(hh - h));
        }
        if (wet) continue;
        const sc = -spread - Math.hypot(x - o.x, z - o.z) * 0.04 + fr() * 3;
        if (sc > bs) { bs = sc; best = { x: Math.round(x), z: Math.round(z), title: '', inner, outer: inner + 11 }; }
      }
      return best;
    };
    for (const o of isles) if (!o.home && !o.main) { const p = siteOn(o, 17); if (p) pts.push(p); }
    for (let k = 0; k < 3 && pts.length < 5; k++) { const p = siteOn(main, 24); if (p) pts.push(p); }
    for (const o of isles) if (o.home && pts.length < 5) { const p = siteOn(o, 20); if (p) pts.push(p); }
    if (SH.isles) {   // a seeded shape: its big islands hold a second flag, and a map still short of five tries closer in
      for (const o of isles) if (!o.home && !o.main && o.r > 44 * MS && pts.length < 5) { const p = siteOn(o, 20); if (p) pts.push(p); }
      for (const [hg, fg] of [[58, 16], [58, 16], [48, 8]]) {
        hqGap = hg; flagGap = fg;
        for (const o of [...isles.filter((o) => !o.home), ...isles.filter((o) => o.home)]) if (pts.length < (fg < 10 ? 4 : 5)) { const p = siteOn(o, o.r > 40 * MS ? 20 : 16); if (p) pts.push(p); }
      }
    }
    // six at most: the ones furthest out go
    const kept = pts.length > 6 ? [pts[0], ...pts.slice(1).sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z)).slice(0, 5)] : pts;
    return kept.sort((a, b) => a.x - b.x || a.z - b.z).map((p, i) => ({ approach: null, ...p, name: 'ABCDEF'[i] }));
  };
  const flags = (layout.flags ?? (IS ? islandFlags() : placeFlags(seed, rawHeight, riverDist, rw, hqs, withTowns, DS ? desertSiteOk : onValleyFloor, MS, mainKind))).map((f, id) => ({ ...f, id }));
  // every map has a town, always a flag: the generated one placeTown chose, the one a base map names, or failing
  // those the middle flag
  // (a seeded level may have none, or more: TK)
  const townFlag = withTowns ? flags.find((f) => f.town) ?? flags.find((f) => f.name === layout.town) ?? flags[flags.length >> 1] : null;
  if (townFlag) { townFlag.town = true; townFlag.title ||= kindTitle(mainKind); }
  // the other settlements: each on a flag whose site can grow to its kind's (dry, level enough, clear of the HQs and
  // the other flags' sites), else a village there (a village's site is a flag's own), else left out. Own stream.
  const townKinds = new Map(townFlag ? [[townFlag, mainKind]] : []);
  if (TK && TK.length > 1) {
    const kr = mulberry32((seed ^ 0x4f1bbcdc) >>> 0);
    const grows = (f, inner, outer) => {
      if (hqs.some((q) => Math.hypot(q.x - f.x, q.z - f.z) < outer + 46)) return false;
      if (flags.some((g) => g !== f && Math.hypot(g.x - f.x, g.z - f.z) < outer + g.outer + 8)) return false;
      if (IS) { const o = isles.find((o) => isleDist(o, f.x, f.z) < 1); if (!o || isleDist(o, f.x, f.z) > 1 - (outer + 4) / o.r) return false; }
      const h = rawHeight(f.x, f.z);
      let wet = 0, spread = 0;
      for (let k = 0; k < 16; k++) for (const s of [0.4, 0.7, 1]) {
        const hh = rawHeight(f.x + Math.cos(k * Math.PI / 8) * outer * s, f.z + Math.sin(k * Math.PI / 8) * outer * s);
        if (hh < 0.3) wet++;
        if (s < 1) spread = Math.max(spread, Math.abs(hh - h));
      }
      return wet <= 1 && spread <= 9 && riverDist(f.x, f.z) * rw >= outer + 4 && (!DS || desertSiteOk(f.x, f.z));
    };
    for (const kind of TK.slice(1)) {
      if (flags.filter((f) => !f.town).length <= (DS ? 3 : 2)) break;   // (two plain flags at least; a desert's oil field, fort and radar keep theirs)
      const cands = flags.filter((f) => !f.town).map((f) => ({ f, k: kr() })).sort((a, b) => a.k - b.k).map((c) => c.f);
      let done = false;
      for (const k of [kind, 'village']) {
        for (const f of cands) {
          const [inner, outer] = (TOWN_KIND_SIZES[k] ?? TOWN_SIZES)[0];
          if (!grows(f, Math.max(inner, f.inner), Math.max(outer, f.outer))) continue;
          Object.assign(f, { town: true, title: kindTitle(k), inner: Math.max(inner, f.inner), outer: Math.max(outer, f.outer) });
          townKinds.set(f, k); done = true; break;
        }
        if (done) break;
      }
    }
  }
  const roadPlan = layout.roads ?? planRoads(flags, hqs);

  // ---------- Farms (sites) ----------
  // On most maps one or two small farms (some have none): a farmhouse and a barn round a yard, plotted fields beside it (laid out later, once the
  // roads are down). Sometimes one is a flag (a generated level's, never the town): its houses are the farm's. The
  // others stand in open meadow away from the flags, on a small levelled yard, with a track out to the road.
  // Own stream: the rest of the map is unchanged by them.
  const farmR = mulberry32((seed ^ 0x9b05688c) >>> 0);
  const farmDice = farmR(), farms = [], farmsWanted = !B.structures.farms ? 0 : farmDice < 0.35 ? 0 : farmDice < 0.75 ? 1 : 2;   // some maps have none
  {
    const want = farmsWanted;
    if (want && !layout.buildings && farmR() < 0.5) {
      const cands = flags.filter((f) => !f.town);
      const f = cands[Math.floor(farmR() * cands.length)];
      if (f) { f.farm = true; f.title ||= 'Farm'; farms.push({ x: f.x, z: f.z, flag: f, r: 23 }); }
    }
    for (let i = 0; i < 1400 && farms.length < want + 1; i++) {   // one spare, in case a site's fields won't go
      const x = (farmR() * 2 - 1) * 150, z = (farmR() * 2 - 1) * 150, h = rawHeight(x, z);
      if (h < 1.2 || riverDist(x, z) * rw < 36 || fbm(x * 0.011, z * 0.011, seed + 99, 3) > 0.5) continue;
      if (AL && [[0, 0], [45, 0], [-45, 0], [0, 45], [0, -45]].some(([ox, oz]) => !onValleyFloor(x + ox, z + oz))) continue;   // (alpine: out on the valley floor, clear of the mountains' feet - the cable cars' valley stations go there)
      if (flags.some((f) => Math.hypot(x - f.x, z - f.z) < (f.town ? f.outer + 40 : 58)) || hqs.some((q) => Math.hypot(x - q.x, z - q.z) < 68)) continue;
      if (farms.some((q) => Math.hypot(x - q.x, z - q.z) < 95)) continue;
      let spread = 0;
      for (let k = 0; k < 8; k++) spread = Math.max(spread, Math.abs(rawHeight(x + Math.cos(k * 0.785) * 18, z + Math.sin(k * 0.785) * 18) - h));
      if (spread > 4) continue;
      // room for a field beside it: some side where a 40 x 26 m patch is dry and gently rolling
      const room = [0, 1, 2, 3, 4, 5, 6, 7].some((k) => {
        const a = k * 0.785, px = x + Math.cos(a) * 42, pz = z + Math.sin(a) * 42;
        let lo = Infinity, hi = -Infinity;
        for (let u = -20; u <= 20; u += 5) for (let v = -13; v <= 13; v += 6.5) {
          const qx = px + u * Math.cos(a) - v * Math.sin(a), qz = pz + u * Math.sin(a) + v * Math.cos(a), hh = rawHeight(qx, qz);
          if (hh < 1 || riverDist(qx, qz) * rw < 22 || Math.abs(qx) > PLAY_BOUND - 10 || Math.abs(qz) > PLAY_BOUND - 10) return false;
          lo = Math.min(lo, hh); hi = Math.max(hi, hh);
        }
        return hi - lo < 4;
      });
      if (!room) continue;
      farms.push({ x: Math.round(x), z: Math.round(z), flag: null, r: 21 });
    }
  }

  const sites = [];
  for (const f of flags) { f.y = Math.max(rawHeight(f.x, f.z), 2.2); f.radius = FLAG.radius; sites.push({ x: f.x, z: f.z, y: f.y, inner: f.inner, outer: f.outer }); }
  for (const h of hqs) { h.y = Math.max(rawHeight(h.x, h.z), 3); sites.push({ x: h.x, z: h.z, y: h.y, inner: 20, outer: 32 }); }
  for (const fm of farms) {   // a farm on its own gets a small levelled yard
    fm.y = fm.flag ? fm.flag.y : Math.max(rawHeight(fm.x, fm.z), 1.6);
    if (!fm.flag) sites.push({ x: fm.x, z: fm.z, y: fm.y, inner: 23, outer: 33, farm: true });
  }
  // the cable cars' summits (B.structures.cableCar): one high mountain top in each team's half, within reach of the
  // valley floor, levelled into a pad that carries the team's radio mast and the top station (the lines themselves
  // are built with the settlements: cable cars below). Own stream.
  const summits = [];
  // straight down from a summit toward the valley's middle (as the line's valley station is looked for, below): floor
  // within reach, inside the play area, dry and clear of the river
  const footReachable = (x, z) => {
    const dir = Math.sign(valleyZ(x) - z) || 1;
    let edge = 30;
    while (edge < 200 * MS && !onValleyFloor(x, z + dir * edge)) edge += 2;
    const lz = z + dir * (edge + 10);
    return edge < 200 * MS && Math.abs(lz) < PLAY_BOUND - 12 && Math.abs(x) < PLAY_BOUND - 12 && riverDist(x, lz) * rw >= 20 && rawHeight(x, lz) > 1.5;
  };
  if (B.structures.cableCar) {
    const cr = mulberry32((seed ^ 0x6c8e9cf5) >>> 0);
    for (const team of [0, 1]) {
      const own = hqs[team], foe = hqs[1 - team];
      let best = null, bestScore = -Infinity;
      for (let i = 0; i < 900; i++) {
        const x = (cr() * 2 - 1) * 140 * MS, z = (cr() * 2 - 1) * 165 * MS;
        if (Math.hypot(x - own.x, z - own.z) > Math.hypot(x - foe.x, z - foe.z) - 40 * MS || mountainMask(x, z) < 0.6) continue;
        const off = Math.abs(z - valleyZ(x)) - floorW(x);   // how far up the mountainside: keep the line within ~150 m (x the level's scale)
        if (off > 125 * MS || off < 55 * MS || hqs.some((q) => Math.hypot(q.x - x, q.z - z) < 70 * MS) || summits.some((m) => Math.hypot(m.x - x, m.z - z) < 110 * MS)) continue;
        if (layout.shape && !footReachable(x, z)) continue;   // (a seeded shape: the valley station below it must have dry floor to stand on)
        const h = rawHeight(x, z);
        let spread = 0;
        for (let k = 0; k < 8; k++) spread = Math.max(spread, Math.abs(rawHeight(x + Math.cos(k * 0.785) * 18, z + Math.sin(k * 0.785) * 18) - h));
        const score = h - spread * 2 + Math.min(off, 110 * MS) * 0.35 / MS + cr() * 4;   // high, flat-topped, a good long ride up
        if (score > bestScore) { bestScore = score; best = { x: Math.round(x), z: Math.round(z), y: h, team }; }
      }
      if (best) { summits.push(best); sites.push({ x: best.x, z: best.z, y: best.y, inner: 30, outer: 44 }); }   // the pad: mast, top station and its platform (and the lodge)
    }
  }
  // the summit with the ski lodge: the one nearer the village
  const summit = townFlag && summits.length ? summits.reduce((a, b) => (Math.hypot(a.x - townFlag.x, a.z - townFlag.z) <= Math.hypot(b.x - townFlag.x, b.z - townFlag.z) ? a : b)) : null;

  const finalHeight = (x, z) => {
    let h = rawHeight(x, z);
    const keepSea = SEAS ? smoothstep(-0.4, 1.0, h) : 1;   // (an island's site never fills the sea round it)
    for (const s of sites) {
      const d = Math.hypot(x - s.x, z - s.z);
      if (d < s.outer) h = lerp(h, s.y, smoothstep(s.outer, s.inner, d) * keepSea);
    }
    return h;
  };

  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    heights[j * N + i] = finalHeight(-HALF + i * CELL, -HALF + j * CELL);
  }

  // frozen water (a winter biome): an ice sheet just over the water level that soldiers, vehicles and bullets meet
  const iceY = (B.snow || 0) > 0 ? WATER_LEVEL + 0.02 : null;
  const { heightAt, solidAt, normalAt } = groundOf(heights, MAP_SIZE, MAP_RES, iceY);

  // ---------- Structures ----------
  const boxes = [];
  const buildings = [];
  const doors = [];   // { id, boxId, building, axis, a0, a1 (span along the wall, hinge at a0), c (wall centre line), y, inward, jambs, open }
  const addBox = (minx, miny, minz, maxx, maxy, maxz, kind, hp, building = -1, color = null) => {
    const id = boxes.length;
    boxes.push({ id, min: [minx, miny, minz], max: [maxx, maxy, maxz], kind, hp, maxHp: hp, destructible: hp > 0, building, color });
    return id;
  };

  const rects = []; // occupied footprints for placement checks
  const freeFrames = [];   // frames of boxes no building owns (a base map's ruins and battery: shared/gen/castle.js), before the turned houses'
  let roadSpline = null;   // (the road block's spline, for the summit tracks laid after the settlements)
  const overlaps = (x0, z0, x1, z1, m) => rects.some((r) => x0 - m < r[2] && x1 + m > r[0] && z0 - m < r[3] && z1 + m > r[1]);

  const bridges = [];   // filled while the roads are laid out
  const viaducts = [];   // [ax, az, bx, bz]: gaps a road was routed straight across, to be bridged (bridgeShortcut)
  const isOn = ([ax, az, bx, bz], [x, z], m = 0) => {
    const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz, t = ((x - ax) * dx + (z - az) * dz) / L2;
    return t > 0.02 && t < 0.98 && Math.hypot(x - ax - dx * t, z - az - dz * t) < BRIDGE_HALF + m;
  };
  const onViaduct = (x, z, m = 0) => viaducts.some((v) => isOn(v, [x, z], m));
  for (const v of layout.viaducts ?? []) viaducts.push([...v]);   // (a base map's own: gaps its roads are carried over)
  // ---------- Dirt roads ----------
  // Curved tracks linking the HQs and flags (drawn by the terrain shader); buildings, trees and props keep off them.
  const prng = mulberry32((seed ^ 0x2f6e2b1) >>> 0);   // stream for roads, props & dressing
  const roads = [];
  const roadGrid = new Map();   // 8 m cells -> sample points, for fast distance queries
  const rgKey = (x, z) => (Math.floor(x / 8) + 64) * 256 + Math.floor(z / 8) + 64;
  const roadDist = roadDistIn(roadGrid);
  const nearRoad = (x, z, m) => roadDist(x, z) < ROAD_HALF + m;
  const rectNearRoad = (x0, z0, x1, z1, m) => {
    for (let x = x0; x <= x1 + 0.01; x += Math.max(1, (x1 - x0) / 4)) for (let z = z0; z <= z1 + 0.01; z += Math.max(1, (z1 - z0) / 4)) if (nearRoad(x, z, m)) return true;
    return false;
  };
  {
    const P = { ...layout.junctions, H0: hqs[0], H1: hqs[1] };
    for (const f of flags) P[f.name] = f.approach ? { x: f.approach[0], z: f.approach[1] } : f;
    const planned = [];
    const ROUTE_CELL = 5, ROUTE_W = Math.round(MAP_SIZE / ROUTE_CELL) + 1;   // the router's grid (contourRoute)
    const cr = (a0, a1, a2, a3, t) => 0.5 * (2 * a1 + (-a0 + a2) * t + (2 * a0 - 5 * a1 + 4 * a2 - a3) * t * t + (-a0 + 3 * a1 - 3 * a2 + a3) * t * t * t);
    const spline = roadSpline = (ctrl) => {   // Catmull-Rom through the control points, sampled every ~2 m, ending exactly on the last
      const pts = [];
      for (let i = 0; i < ctrl.length - 1; i++) {
        const c0 = ctrl[Math.max(0, i - 1)], c1 = ctrl[i], c2 = ctrl[i + 1], c3 = ctrl[Math.min(ctrl.length - 1, i + 2)];
        const segL = Math.hypot(c2[0] - c1[0], c2[1] - c1[1]), n = Math.max(2, Math.ceil(segL / 2));
        for (let k = 0; k < n; k++) { const t = k / n; pts.push([cr(c0[0], c1[0], c2[0], c3[0], t), cr(c0[1], c1[1], c2[1], c3[1], t)]); }
      }
      pts.push(ctrl[ctrl.length - 1].slice());
      return pts;
    };
    // The road network so far, on the router's 5 m grid: a new road runs cheaply along it, and only the stretches
    // where it leaves the network are laid, as spurs from named junctions (the road they leave is split there). So
    // two roads out of a town share one track to where they part, instead of braiding side by side.
    const net = new Uint8Array(ROUTE_W * ROUTE_W);
    const markNet = (pts) => {
      for (const [x, z] of pts) {
        const ci = Math.round((x + HALF) / ROUTE_CELL), cj = Math.round((z + HALF) / ROUTE_CELL);
        for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
          const i = ci + di, j = cj + dj;
          if (i < 0 || j < 0 || i >= ROUTE_W || j >= ROUTE_W) continue;
          const ex = -HALF + i * ROUTE_CELL - x, ez = -HALF + j * ROUTE_CELL - z;
          if (ex * ex + ez * ez < 4.5 * 4.5) net[j * ROUTE_W + i] = 1;
        }
      }
    };
    const onNet = ([x, z]) => net[Math.round((z + HALF) / ROUTE_CELL) * ROUTE_W + Math.round((x + HALF) / ROUTE_CELL)] === 1;
    let junctionN = 0;
    const attach = ([x, z]) => {   // the network point nearest (x, z), as a named end: an existing end, or a new junction
      let best = null, bd = Infinity;
      for (const r of planned) {
        if (r.infantry) continue;
        r.pts.forEach((q, i) => { const d = (q[0] - x) * (q[0] - x) + (q[1] - z) * (q[1] - z); if (d < bd && !(i > 4 && i < r.pts.length - 5 && onViaduct(q[0], q[1], 9))) { bd = d; best = [r, i]; } });   // (never a junction on a bridge across a gap, nor at its ends)
      }
      const [r, i] = best;
      if (i <= 4) return { name: r.from, pt: r.pts[0] };
      if (i >= r.pts.length - 5) return { name: r.to, pt: r.pts[r.pts.length - 1] };
      const name = `~J${++junctionN}`, rest = { from: name, to: r.to, pts: r.pts.slice(i), infantry: false, fixed: r.fixed };
      r.pts = r.pts.slice(0, i + 1); r.to = name;
      planned.push(rest);
      return { name, pt: r.pts[i] };
    };
    // A route that goes a long way round a gap - a gorge, a valley, a river or a strait it wouldn't cross - is given a
    // bridge across it where that saves the most: two points on the route no more than BRIDGE_MAX apart (x the level's
    // scale), their ground at much the same height (a deck no steeper than 12%), the ground between always below the
    // deck line (no hill in the way) and well below it somewhere (or water), and clear of the levelled sites (a town
    // sunk below the ground round it isn't a gap to bridge over). The road takes the straight line between
    // them, and buildBridges bridges it - high over a ravine or low over a stream - on piers down to the ground. Up to
    // two per route; only where it shortens the way by 50 m or more and by much of the span.
    const BRIDGE_MAX = 85 * MS;
    function bridgeShortcut(path) {
      for (let pass = 0; pass < 2 && path.length > 4; pass++) {
        const n = path.length, cum = [0];
        for (let k = 1; k < n; k++) cum.push(cum[k - 1] + Math.hypot(path[k][0] - path[k - 1][0], path[k][1] - path[k - 1][1]));
        if (cum[n - 1] < Math.hypot(path[n - 1][0] - path[0][0], path[n - 1][1] - path[0][1]) * 1.25 + 30) return path;   // (near enough straight already)
        const hs = path.map(([x, z]) => heightAt(x, z));
        let best = null, bestSave = 0;
        for (let i = 0; i < n; i++) {
          if (hs[i] < 1.0) continue;
          for (let j = i + 4; j < n; j++) {
            const S = Math.hypot(path[j][0] - path[i][0], path[j][1] - path[i][1]);
            if (S > BRIDGE_MAX || S < 18 || hs[j] < 1.0 || Math.abs(hs[j] - hs[i]) > S * 0.12) continue;
            const save = cum[j] - cum[i] - S;
            if (save < Math.max(50, S * 0.8) || save <= bestSave) continue;
            let deep = 0, wet = false, ok = true;
            for (let d = 2.5; d < S - 2.5; d += 2.5) {
              const t = d / S, x = path[i][0] + (path[j][0] - path[i][0]) * t, z = path[i][1] + (path[j][1] - path[i][1]) * t;
              const g = heightAt(x, z), y = hs[i] + (hs[j] - hs[i]) * t;
              if ((g > y - 0.4 && t > 0.1 && t < 0.9) || sites.some((st) => Math.hypot(x - st.x, z - st.z) < st.outer + 6)) { ok = false; break; }   // (and never over a town, a flag's square, an HQ or a farmyard)
              if (g < 0.5) wet = true;
              deep = Math.max(deep, y - Math.max(g, WATER_LEVEL));
            }
            if (!ok || (deep < 3 && !wet)) continue;
            best = [i, j]; bestSave = save;
          }
        }
        if (!best) return path;
        const [i, j] = best, A = path[i], B = path[j], S = Math.hypot(B[0] - A[0], B[1] - A[1]), steps = Math.max(2, Math.round(S / 5)), mid = [];
        for (let k = 1; k < steps; k++) mid.push([A[0] + (B[0] - A[0]) * k / steps, A[1] + (B[1] - A[1]) * k / steps]);
        viaducts.push([A[0], A[1], B[0], B[1]]);
        path = [...path.slice(0, i + 1), ...mid, ...path.slice(j)];
      }
      return path;
    }
    // The router crosses water where its whole path is cheapest, which can be at a slant, and the bridge follows the
    // road's own heading there: a long diagonal deck down the river. So each water crossing of a routed road is turned
    // toward the short way across - the narrowest chord through the same point in the water, out to where the bank
    // stops climbing (the bridge's own run-out) - and on each bank the road is eased back into its old line by a curve
    // on the corner where the two headings meet: the nearest join on the old road whose curve keeps a radius of
    // SQ_RADIUS or more (gentler than the router's own tight bends), stays on dry ground without dipping into a hollow,
    // keeps off the levelled sites and moves no point more than SQ_MOVE from where the road ran. A turn is taken only
    // where it shortens the wet length, and the turn nearest square that fits wins, a little against turning far.
    // A bridge shortcut across that water (bridgeShortcut) turns with it.
    const SQ_RADIUS = 10, SQ_MOVE = 22 * MS, SQ_REACH = 60 * MS;
    function squareCrossings(r, all) {
      for (let w0 = 1; w0 < r.pts.length - 1; w0++) {
        const pts = r.pts, n = pts.length, wet = (k) => heightAt(pts[k][0], pts[k][1]) < 0.5;
        if (!wet(w0)) continue;
        let w1 = w0;
        while (w1 + 1 < n && wet(w1 + 1)) w1++;
        const done = w1 < n - 2 ? tryTurn(r, all, w0, w1) : 0;
        w0 = done > 0 ? done : w1 + 1;   // (past the new crossing)
      }
    }
    const bendOk = (line) => {   // no tighter than SQ_RADIUS, measured over a few points (their spacing varies)
      for (let k = 2; k < line.length - 2; k++) {
        const p = line[k - 2], q = line[k], s2 = line[k + 2];
        let dh = Math.abs(Math.atan2(s2[1] - q[1], s2[0] - q[0]) - Math.atan2(q[1] - p[1], q[0] - p[0]));
        if (dh > Math.PI) dh = 2 * Math.PI - dh;
        if (dh * SQ_RADIUS * 2 > Math.hypot(q[0] - p[0], q[1] - p[1]) + Math.hypot(s2[0] - q[0], s2[1] - q[1])) return false;
      }
      return true;
    };
    const easeCurve = (A, ta, B, tb) => {   // from A heading ta to B heading tb, points every ~2 m, the ends left out
      const D = Math.hypot(B[0] - A[0], B[1] - A[1]), m = Math.max(2, Math.ceil(D / 2)), out = [];
      const den = ta[0] * tb[1] - ta[1] * tb[0], ex = B[0] - A[0], ez = B[1] - A[1];
      const sA = Math.abs(den) > 0.05 ? (ex * tb[1] - ez * tb[0]) / den : -1, sB = Math.abs(den) > 0.05 ? (ta[0] * ez - ta[1] * ex) / den : -1;
      if (sA > 0 && sB > 0) {   // the headings meet ahead of both ends: a curve on that corner (quadratic Bezier)
        const C = [A[0] + ta[0] * sA, A[1] + ta[1] * sA];
        for (let k = 1; k < m; k++) { const t = k / m, u = 1 - t; out.push([u * u * A[0] + 2 * u * t * C[0] + t * t * B[0], u * u * A[1] + 2 * u * t * C[1] + t * t * B[1]]); }
      } else {   // (an S: Hermite)
        for (let k = 1; k < m; k++) {
          const t = k / m, t2 = t * t, t3 = t2 * t, h00 = 2 * t3 - 3 * t2 + 1, h10 = t3 - 2 * t2 + t, h01 = -2 * t3 + 3 * t2, h11 = t3 - t2;
          out.push([h00 * A[0] + h10 * D * ta[0] + h01 * B[0] + h11 * D * tb[0], h00 * A[1] + h10 * D * ta[1] + h01 * B[1] + h11 * D * tb[1]]);
        }
      }
      return out;
    };
    function tryTurn(r, all, w0, w1) {
      const pts = r.pts, n = pts.length, M = pts[(w0 + w1) >> 1];
      const chord = (a) => {   // the wet chord through M at heading a: [width, centre x, z]
        const ux = Math.cos(a), uz = Math.sin(a), ext = [0, 0];
        for (let sd = 0; sd < 2; sd++) { let d = 0; const sg = sd ? 1 : -1; while (d < 220 && heightAt(M[0] + ux * d * sg, M[1] + uz * d * sg) < 0.5) d += 0.5; ext[sd] = d; }
        const c = (ext[1] - ext[0]) / 2;
        return [ext[0] + ext[1], M[0] + ux * c, M[1] + uz * c];
      };
      const a0 = Math.atan2(pts[w1 + 1][1] - pts[w0 - 1][1], pts[w1 + 1][0] - pts[w0 - 1][0]), [wOld] = chord(a0);
      const tan = (k) => { const p = pts[k - 1], q = pts[k + 1], l = Math.hypot(q[0] - p[0], q[1] - p[1]); return [(q[0] - p[0]) / l, (q[1] - p[1]) / l]; };
      const cands = [];
      for (let k = -24; k <= 24; k++) {   // within 72 degrees of the road's own heading, 3 degrees apart
        if (k === 0) continue;
        const a = a0 + k * Math.PI / 60, [w, cx, cz] = chord(a);
        if (wOld - w >= Math.max(1.5, wOld * 0.06)) cands.push({ a, w, cx, cz, score: w + Math.abs(k) * 0.12 });   // (else not worth a bend)
      }
      cands.sort((p, q) => p.score - q.score || p.a - q.a);
      for (const c of cands) {
        const u = [Math.cos(c.a), Math.sin(c.a)];
        const end = (sg) => {   // across the water, on up the bank while it still climbs, and 4 m more
          const h = (t) => heightAt(c.cx + u[0] * t * sg, c.cz + u[1] * t * sg);
          let d = c.w / 2;
          while (d < c.w / 2 + 40 && (h(d) < 1.0 || h(d + 2) > h(d) + 0.3)) d += 2;
          return [c.cx + u[0] * (d + 4) * sg, c.cz + u[1] * (d + 4) * sg];
        };
        const P0 = end(-1), P1 = end(1), S = Math.hypot(P1[0] - P0[0], P1[1] - P0[1]), ms = Math.max(2, Math.ceil(S / 2)), straight = [];
        for (let k = 0; k <= ms; k++) straight.push([P0[0] + (P1[0] - P0[0]) * k / ms, P0[1] + (P1[1] - P0[1]) * k / ms]);
        if (straight.some(([x, z]) => Math.abs(x) > PLAY_BOUND - 20 || Math.abs(z) > PLAY_BOUND - 20)) continue;
        // never near another road's crossing
        if (all.some((o) => o !== r && !o.infantry && o.pts.some((q) => heightAt(q[0], q[1]) < 0.5 && straight.some((p) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 14)))) continue;
        // each bank: the nearest join back onto the old road that gives a fair curve
        const bank = (sg) => {
          const P = sg < 0 ? P0 : P1, from = sg < 0 ? w0 : w1, out = [P[0] - u[0] * sg * 2, P[1] - u[1] * sg * 2], out2 = [P[0] - u[0] * sg * 4, P[1] - u[1] * sg * 4];   // (on along the bridge)
          for (let k = from + sg; k > 1 && k < n - 2; k += sg) {
            const D = Math.hypot(pts[k][0] - P[0], pts[k][1] - P[1]);
            if (D > SQ_REACH) break;
            if (D < 8) continue;
            const t = tan(k), curve = sg < 0 ? easeCurve(pts[k], t, P, u) : easeCurve(P, u, pts[k], t);
            const back = (d) => [pts[k][0] + t[0] * d, pts[k][1] + t[1] * d];   // (the old road's own heading at the join: its bends are its own)
            const line = sg < 0 ? [back(-4), back(-2), pts[k], ...curve, P, out, out2] : [out2, out, P, ...curve, pts[k], back(2), back(4)];
            if (!bendOk(line)) continue;
            const old = sg < 0 ? pts.slice(k, w1 + 1) : pts.slice(w0, k + 1);
            const floor = Math.max(0.5, Math.min(heightAt(pts[k][0], pts[k][1]), heightAt(P[0], P[1])) - 2);   // dry, and no dip into a hollow
            const near = (q, st) => Math.hypot(q[0] - st.x, q[1] - st.z) < st.outer + 4;
            if (curve.every((q) => heightAt(q[0], q[1]) >= floor && Math.abs(q[0]) < PLAY_BOUND - 20 && Math.abs(q[1]) < PLAY_BOUND - 20 &&
              old.some((o) => (o[0] - q[0]) * (o[0] - q[0]) + (o[1] - q[1]) * (o[1] - q[1]) < SQ_MOVE * SQ_MOVE) &&
              !sites.some((st) => near(q, st) && !old.some((o) => near(o, st))))) return { k, curve };
          }
          return null;
        };
        const A = bank(-1), B = A && bank(1);
        if (!B) continue;
        for (const v of viaducts) if (pts.slice(A.k, B.k + 1).some((q) => isOn(v, q))) { v[0] = P0[0]; v[1] = P0[1]; v[2] = P1[0]; v[3] = P1[1]; }
        r.pts = [...pts.slice(0, A.k + 1), ...A.curve, ...straight, ...B.curve, ...pts.slice(B.k)];
        return A.k + 1 + A.curve.length + straight.length;
      }
      return 0;
    }
    for (const { from: a, to: b, via, infantry, bridge } of roadPlan) {
      const p = P[a], q = P[b], L = Math.hypot(q.x - p.x, q.z - p.z), nx = -(q.z - p.z) / L, nz = (q.x - p.x) / L;
      if (!via && !infantry) {   // follows the lie of the land, and joins the roads already there
        const path = bridgeShortcut(contourRoute(p.x, p.z, q.x, q.z, net));   // (a long way round a gap: a bridge across it instead)
        if (!path.length) continue;
        path[0] = [p.x, p.z]; path[path.length - 1] = [q.x, q.z];
        const last = path.length - 1, pOn = onNet(path[0]), qOn = onNet(path[last]);
        const on = path.map((pt, k) => k > 0 && k < last && onNet(pt));
        for (let k = 0; k < last;) {
          if (on[k + 1] && k + 1 < last && (k > 0 || pOn)) { k++; continue; }
          let e = k + 1;   // the run off the network: k (where it leaves) .. e (where it rejoins, or the far end)
          while (e < last && !on[e]) e++;
          if (e - k >= 2 || (k === 0 && !pOn) || (e === last && !qOn)) {
            const s0 = k === 0 && !pOn ? { name: a, pt: path[0] } : attach(path[k]);
            const s1 = e === last && !qOn ? { name: b, pt: path[last] } : attach(path[e]);
            if (s0.name !== s1.name) {
              const pts = spline([s0.pt, ...path.slice(k + 1, e), s1.pt]);
              planned.push({ from: s0.name, to: s1.name, pts, infantry: false });
              markNet(pts);
            }
          }
          k = e;
        }
        continue;
      }
      const ctrl = [[p.x, p.z]];
      if (via) ctrl.push(...via);
      else for (const t of [0.33, 0.66]) { const o = (prng() - 0.5) * L * 0.28; ctrl.push([p.x + (q.x - p.x) * t + nx * o, p.z + (q.z - p.z) * t + nz * o]); }
      ctrl.push([q.x, q.z]);
      const pts = spline(ctrl);
      planned.push({ from: a, to: b, pts, infantry, fixed: !!via, ...(bridge ? { bridge: true } : {}) });   // (a level's own via points: placed by hand, kept; bridge: a footpath carried over its gap)
      if (!infantry) markNet(pts);
    }
    for (const r of planned) if (!r.infantry && !r.fixed) squareCrossings(r, planned);
    gradeRoads(planned, layout.roadGrade ?? 0.13);   // what routing couldn't avoid is cut and filled to the grade
    for (const { from: a, to: b, pts, infantry, bridge } of planned) {
      const firstBridge = bridges.length;
      const spans = infantry && !bridge ? [] : buildBridges(pts);
      roads.push({ from: a, to: b, pts, spans, infantry, bridges: bridges.slice(firstBridge) });
      for (const pt of pts) { const k = rgKey(pt[0], pt[1]); (roadGrid.get(k) || roadGrid.set(k, []).get(k)).push(pt); }
    }
    // alpine: more crossings over the gorge - up to three tracks straight across the river, each on its own bridge
    // (rim to rim, earth ramps at the ends), where the rims stand at much the same height, at least 55 m from the
    // road bridges and each other, valley floor at both ends preferred. Tracks (skipped by bot routing).
    if (AL && !layout.roads) {
      const GORGE_SOFT = [4, 12], GORGE_DETOUR = 6, GORGE_STEEP = 0.2, GORGE_GRADE = 0.15, GORGE_HIGH = 8, GORGE_RELAX = 12, GORGE_RUNOFF = 10;
      const gr = mulberry32((seed ^ 0x2f8a6c1d) >>> 0), taken = bridges.map((br) => (br.a[1] + br.b[1]) / 2), cands = [];
      for (let z = -PLAY_BOUND + 36; z <= PLAY_BOUND - 36; z += 4) {
        const rx = riverX(z);
        if (heightAt(rx, z) > 0.3) continue;   // (no water here)
        const hl = heightAt(rx - 30, z), hr = heightAt(rx + 30, z);
        if (Math.abs(hl - hr) > 7 || Math.min(hl, hr) < 1) continue;
        const floor = (onValleyFloor(rx - 40, z) ? 1 : 0) + (onValleyFloor(rx + 40, z) ? 1 : 0);
        cands.push({ z, rx, score: floor * 10 - Math.abs(hl - hr) + gr() * 3 });
      }
      cands.sort((p, q) => q.score - p.score || p.z - q.z);
      let added = 0;
      // each one joined to the road network at both ends by a track (a bridge always has roads to it); one that
      // can't be reached within a sensible distance is left out
      const network = roads.filter((r) => !r.infantry).flatMap((r) => r.pts);
      // (a seeded shape: off the summit pads and the ground just below them, where the cable cars' top stations go)
      const padAvoid = layout.shape && summits.length ? (x, z) => summits.some((m) => Math.hypot(x - m.x, z - m.z) < 40) : null;
      // from a deck's end at (x0, z) the track first runs on straight out along the bridge (dir: -1 or +1 in x) for
      // GORGE_RUNOFF, as the bridge's end ramp does, and only then turns away to the road it joins
      const joinFrom = (x0, z, dir) => {
        const runoff = [];
        for (let k = 0; k <= GORGE_RUNOFF; k++) runoff.push([x0 + dir * k, z]);
        if (runoff.some(([px, pz]) => heightAt(px, pz) < 0.3)) return null;
        const x = x0 + dir * GORGE_RUNOFF;
        let best = null, bd = Infinity;
        const side = riverSide(x, z);   // (a road on this side of the river: not one back across it)
        for (const q of network) { const d = Math.hypot(q[0] - x, q[1] - z); if (d < bd && riverSide(q[0], q[1]) === side && heightAt(q[0], q[1]) > 0.3) { bd = d; best = q; } }
        if (!best || bd > 140 * MS) return null;
        if (bd < 4) return runoff;
        // a hard grade toll: the rims can stand far above the valley, so the track winds down in switchbacks rather
        // than straight down the mountain's face, and may run long for it; harder still if that's not enough. A rim
        // no track reaches within GORGE_STEEP overall gets no bridge.
        for (const soft of GORGE_SOFT) {
          const path = contourRoute(x, z, best[0], best[1], new Uint8Array(net.length), soft, padAvoid);
          if (!path.length) return null;
          path[0] = [x, z]; path[path.length - 1] = [best[0], best[1]];
          // (the ends snapped to the search grid: a node behind the true end would loop the spline back on itself)
          while (path.length > 2 && (path[1][0] - path[0][0]) * dir <= 0 && (path[1][0] - path[0][0]) * (path[2][0] - path[1][0]) + (path[1][1] - path[0][1]) * (path[2][1] - path[1][1]) <= 0) path.splice(1, 1);
          while (path.length > 2 && (path[1][0] - path[0][0]) * dir < -0.5 * Math.hypot(path[1][0] - path[0][0], path[1][1] - path[0][1])) path.splice(1, 1);   // (not straight back over the run-off)
          for (let k = path.length - 2; k > 0 && path.length > 2; k = path.length - 2) {
            if ((path[k][0] - path[k - 1][0]) * (path[k + 1][0] - path[k][0]) + (path[k][1] - path[k - 1][1]) * (path[k + 1][1] - path[k][1]) > 0) break;
            path.splice(k, 1);
          }
          let L = 0; for (let k = 1; k < path.length; k++) L += Math.hypot(path[k][0] - path[k - 1][0], path[k][1] - path[k - 1][1]);
          if (L > bd * GORGE_DETOUR + 60) return null;
          if (path.some(([px, pz]) => heightAt(px, pz) < 0.3 && Math.hypot(px - x, pz - z) > 6)) return null;   // (not across the river again)
          if (path.some(([px, pz]) => (px - x0) * dir < GORGE_RUNOFF - 2 && Math.abs(pz - z) < 6)) return null;   // (nor back under the deck)
          const track = [...runoff, ...spline(path).slice(1)], ground = track.map(([px, pz]) => heightAt(px, pz));
          if (pinGrade(track, ground, gradePins(track, ground, track.map((_, k) => k === 0 || k === track.length - 1), gradeFree(GORGE_HIGH))) <= GORGE_STEEP) return track;
        }
        return null;
      };
      let tries = 0;
      for (const c of cands) {
        if (added >= 3 || tries >= 8) break;   // (each try is two route searches)
        if (taken.some((tz) => Math.abs(tz - c.z) < 55)) continue;
        const pts = [];
        for (let x = c.rx - 38; x <= c.rx + 38 + 1e-6; x += 1) pts.push([x, c.z]);
        // the deck's ends where the bridge would run out to: much the same height (a crag on one lip would perch it on top)
        const w = pts.findIndex(([x, z]) => heightAt(x, z) < 0.5);
        if (w < 0) continue;
        const [r0, r1] = bridgeRun(pts, w, 0);
        if (Math.abs(heightAt(pts[r0][0], pts[r0][1]) - heightAt(pts[r1][0], pts[r1][1])) > 7) continue;
        tries++;
        // the tracks start where the deck lands (out at +-38 m the ground may already be climbing a crag). The bridge
        // goes in first, with its end ramps; then the land under each track is cut and filled to the grade from the
        // deck's end (held at its height) down to the road it joins, keeping to the ground wherever that is gentle
        // enough (a rim far above the valley gets a shelf cut along the mountainside, not a track straight down it)
        const e0 = joinFrom(pts[r0][0], c.z, -1), e1 = e0 && joinFrom(pts[r1][0], c.z, 1), ends = [e0, e1];
        if (!e0 || !e1) continue;
        const firstBridge = bridges.length;
        let spans = buildBridges(pts);
        if (bridges.length === firstBridge) continue;
        gradeRoads(ends.filter((e) => e.length > 1).map((e) => ({ pts: e, pin: e.map((_, k) => k === 0 || k === e.length - 1) })),   // (the deck's end, the road's point)
          GORGE_GRADE, { high: GORGE_HIGH, relax: GORGE_RELAX, cone: true, keep: firstBridge });
        const [i0, i1] = spans[0];
        pts.splice(i1 + 1); pts.splice(0, i0); spans = [[0, i1 - i0]];   // (the line on from the deck's ends: the tracks take over)
        roads.push({ from: 'gorge', to: 'gorge', pts, spans, infantry: false, track: true, bridges: bridges.slice(firstBridge) });
        for (const pt of pts) { const k = rgKey(pt[0], pt[1]); (roadGrid.get(k) || roadGrid.set(k, []).get(k)).push(pt); }
        for (const e of ends) if (e.length > 1) {
          roads.push({ from: 'gorge', to: 'gorge', pts: e, spans: [], infantry: false, track: true, bridges: [] });
          for (const pt of e) { const k = rgKey(pt[0], pt[1]); (roadGrid.get(k) || roadGrid.set(k, []).get(k)).push(pt); }
        }
        taken.push(c.z); added++;
      }
    }
  }

  // ---------- Road routing ----------
  // A road between two places is the cheapest path over the terrain (A* on a 5 m grid, 16 headings, so it isn't
  // stuck to 45-degree steps). A step costs its length times a toll for its grade, read at both ends and the middle:
  // gentle slopes are almost free, past ~12% they get dear (what remains is cut and filled by the grading below). So roads wind round hills along the contours and
  // take valleys and saddles, as tracks do. The search state includes the heading and turning costs extra, so a
  // climb is taken in real bends (switchbacks where it must) rather than in grid-cell zigzags that the spline would
  // straighten back into a steep line. Water is dear (a river is crossed where it's narrow; bridges come later), and
  // a slow noise field adds a little meander on level ground. Returns the path's grid points, ends included.
  // Plain arithmetic and a heap with a fixed tie-break: the same route in every engine.
  function contourRoute(x0, z0, x1, z1, net, soft = 1, avoid = null) {   // avoid(x, z): ground a route must not cross
    const R = 5, M = Math.round(MAP_SIZE / R), D = 16;
    const lim = Math.floor((PLAY_BOUND - 20 + HALF) / R), lo = M - lim;   // not along the edge
    const toI = (v) => clamp(Math.round((v + HALF) / R), lo, lim);
    const wx = (i) => -HALF + i * R;
    const si = toI(x0), sj = toI(z0), ti = toI(x1), tj = toI(z1), W = M + 1;
    const DIRS = [[1, 0], [2, 1], [1, 1], [1, 2], [0, 1], [-1, 2], [-1, 1], [-2, 1], [-1, 0], [-2, -1], [-1, -1], [-1, -2], [0, -1], [1, -2], [1, -1], [2, -1]];
    const DLEN = DIRS.map(([p, q]) => Math.sqrt(p * p + q * q) * R), DANG = DIRS.map(([p, q]) => Math.atan2(q, p));
    const TURN = [];
    for (let d = 0; d < D; d++) for (let e = 0; e < D; e++) {
      let t = Math.abs(DANG[e] - DANG[d]); if (t > Math.PI) t = 2 * Math.PI - t;
      const k = t / (Math.PI / 4);
      TURN.push(t > 2.4 ? Infinity : 8 * k * k);   // 45 deg: 8 m, 90 deg: 32 m, a hairpin (135 deg): 72 m
    }
    // (the archipelago: water counts as level for the grade - a bridge carries the road over it - so the drop off a
    // shelf to the sea floor isn't a cliff to route round; water's own cost still sends it the short way across)
    // Where rivers run, ground below 1 m counts as level too: that much of a river bank is the bridge's (its run-out
    // goes on to 1 m), so the steep carved bank doesn't push the road to slant down it - a crossing goes straight
    // over. (Not the desert's wadi: dry, never bridged, driven through.)
    const FLOOR = SEAS ? 0.3 : DRY ? -Infinity : 1.0, WET = SEAS || DRY ? 0.5 : 1.0;
    const rAt = new Float64Array(W * W).fill(NaN), R0 = (i, j) => { const o = j * W + i; if (rAt[o] !== rAt[o]) rAt[o] = heightAt(wx(i), wx(j)); return rAt[o]; };
    const H = (i, j) => Math.max(FLOOR, R0(i, j));
    const tollAt = new Float64Array(W * W).fill(-1);
    const toll = (i, j) => { const o = j * W + i; if (tollAt[o] < 0) tollAt[o] = 0.85 + 0.3 * fbm(wx(i) * 0.018 + 5.3, wx(j) * 0.018 - 2.1, seed + 77, 2); return tollAt[o]; };
    const NS = W * W * (D + 1), g = new Float64Array(NS).fill(Infinity), from = new Int32Array(NS).fill(-1), done = new Uint8Array(NS);
    const edge = new Float64Array(W * W * D), edgeWet = new Uint8Array(W * W * D), edgeNet = new Uint8Array(W * W * D), edgeDone = new Uint8Array(W * W);
    // a binary heap in typed arrays, ordered by f, then state (a strict order: the same pops as any other heap, so
    // the same routes); no per-entry arrays - those, and collecting them, were half the map's build time on a phone
    let hf = new Float64Array(4096), hs = new Int32Array(4096), hn = 0;
    const less = (i, j) => hf[i] < hf[j] || (hf[i] === hf[j] && hs[i] < hs[j]);
    const swap = (i, j) => { const f = hf[i]; hf[i] = hf[j]; hf[j] = f; const t = hs[i]; hs[i] = hs[j]; hs[j] = t; };
    const push = (f, st) => {
      if (hn === hf.length) { const nf = new Float64Array(hn * 2), ns = new Int32Array(hn * 2); nf.set(hf); ns.set(hs); hf = nf; hs = ns; }
      hf[hn] = f; hs[hn] = st; let i = hn++;
      while (i > 0) { const pa = (i - 1) >> 1; if (!less(i, pa)) break; swap(i, pa); i = pa; }
    };
    const pop = () => {   // returns the state with the least f
      const top = hs[0]; hn--;
      if (hn > 0) {
        hf[0] = hf[hn]; hs[0] = hs[hn]; let i = 0;
        for (;;) { const l = i * 2 + 1, r = l + 1; let m = i; if (l < hn && less(l, m)) m = l; if (r < hn && less(r, m)) m = r; if (m === i) break; swap(i, m); i = m; }
      }
      return top;
    };
    const hEst = (i, j) => Math.sqrt((i - ti) * (i - ti) + (j - tj) * (j - tj)) * R * (IS ? 2.2 : 0.85);   // (the archipelago: a greedier search - the sea's cost would otherwise have it flood both islands)
    const S = (sj * W + si) * (D + 1) + D;   // the start has no heading yet
    g[S] = 0; push(hEst(si, sj), S);
    let goal = -1;
    while (hn > 0) {
      const st = pop();
      if (done[st]) continue;
      done[st] = 1;
      const d = st % (D + 1), o = (st - d) / (D + 1), i = o % W, j = (o - i) / W;
      if (i === ti && j === tj) { goal = st; break; }
      if (!edgeDone[o]) {   // a node's 16 step costs (grade, water, road) don't depend on the heading: worked out once
        edgeDone[o] = 1;
        const h0 = H(i, j);
        for (let e = 0; e < D; e++) {
          const ni = i + DIRS[e][0], nj = j + DIRS[e][1];
          if (ni < lo || nj < lo || ni > lim || nj > lim || (avoid && (avoid(wx(ni), wx(nj)) || avoid((wx(i) + wx(ni)) / 2, (wx(j) + wx(nj)) / 2)))) { edge[o * D + e] = Infinity; continue; }   // (a step's middle too: a long one may cut a corner)
          const r1 = R0(ni, nj), rm = heightAt((wx(i) + wx(ni)) / 2, (wx(j) + wx(nj)) / 2), h1 = Math.max(FLOOR, r1), hm = Math.max(FLOOR, rm), len = DLEN[e];
          const gr = Math.max(Math.abs(hm - h0), Math.abs(h1 - hm)) / (len / 2);
          edge[o * D + e] = len * (1 + soft * (30 * gr * gr + (gr > 0.12 ? 60 * (gr - 0.12) : 0))) * toll(ni, nj);
          edgeWet[o * D + e] = r1 < WET || rm < WET ? (IS ? 2 : 1) : 0;   // (and costs as water: a road doesn't run along a bank the bridge would span)
          edgeNet[o * D + e] = net[nj * W + ni] && net[o] ? 1 : 0;   // along a road already there: join it rather than run beside it
        }
      }
      for (let e = 0; e < D; e++) {
        const base = edge[o * D + e];
        if (base === Infinity) continue;
        const turn = d === D ? 0 : TURN[d * D + e];
        if (turn === Infinity) continue;
        const ni = i + DIRS[e][0], nj = j + DIRS[e][1], ns = (nj * W + ni) * (D + 1) + e;
        if (done[ns]) continue;
        let c = base + turn;   // in this order, as always: the factors below take the turn with them
        if (edgeWet[o * D + e]) c *= edgeWet[o * D + e] === 2 ? 2.4 : 12;   // water: crossed, not followed (a road along a river bed got bridged lengthwise); open sea 2.4x with the greedier search
        if (edgeNet[o * D + e]) c *= 0.3;
        const ng = g[st] + c;
        if (ng < g[ns]) { g[ns] = ng; from[ns] = st; push(ng + hEst(ni, nj), ns); }
      }
    }
    if (goal < 0) return [];
    const path = [];
    for (let st = goal; st !== -1; st = from[st]) { const o = Math.floor(st / (D + 1)); path.push([wx(o % W), wx(Math.floor(o / W))]); }
    path.reverse();
    // a hilltop town can need a long way round; past 2.2 times the straight line, take a steeper line instead (the
    // grading cuts it down) rather than a serpentine across the map
    let L = 0;
    for (let k = 1; k < path.length; k++) { const dx = path[k][0] - path[k - 1][0], dz = path[k][1] - path[k - 1][1]; L += Math.sqrt(dx * dx + dz * dz); }
    if (soft === 1 && L > 2.2 * Math.sqrt((x1 - x0) * (x1 - x0) + (z1 - z0) * (z1 - z0)) + 20) return contourRoute(x0, z0, x1, z1, net, 0.6);
    return path;
  }

  // ---------- Road grading ----------
  // Levels with steep relief grade their roads: each road's height profile is held to a maximum grade by taking the
  // mean of its lower envelope (cut down from the peaks) and upper envelope (filled up from the hollows), both of which
  // keep to the grade, so a track climbs a hill in a sunken cutting and crosses a dip on a low embankment. The banks
  // blend back into the hillside. The flat tops of flag and HQ pads and wet ground are left alone (bridges own the banks). Done
  // before the bridges, which read the graded approaches.
  // how freely the land at (x, z), height h, may be graded (0: not at all)
  function gradeFree(high = 0, keep = bridges.length, guard = null) {
    const base = (x, z, h) => sites.reduce((w, st) => Math.min(w, smoothstep(st.inner - 4, st.inner, Math.hypot(x - st.x, z - st.z))),   // lanes cut up to the square's edge
      (high ? Math.max(smoothstep(22, 32, riverDist(x, z)), smoothstep(high, high + 6, h)) : smoothstep(22, 32, riverDist(x, z))) * smoothstep(0.6, 2.0, h));   // never dam the river or a lake
    if (!high) return guard ? (x, z, h) => base(x, z, h) * guard(x, z) : base;
    // (the gorge tracks: never the ground at or under the first `keep` bridges, those built before - a later track passing
    // one's end buried it)
    const spans = bridges.slice(0, keep).map((br) => ({ a: br.a, dx: br.b[0] - br.a[0], dz: br.b[1] - br.a[1] }));
    return (x, z, h) => {
      let w = base(x, z, h) * (guard ? guard(x, z) : 1);
      for (const { a, dx, dz } of spans) {
        const t = clamp(((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz), 0, 1);
        w = Math.min(w, smoothstep(BRIDGE_HALF + 1, BRIDGE_HALF + 4, Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t)));
      }
      return w;
    };
  }
  function gradePins(pts, ground, via, free) { return pts.map(([x, z], i) => ground[i] < 1.2 || free(x, z, ground[i]) < 0.5 || via[i]); }
  // the steepest even grade between two pins along a road (neighbouring pins both keep the ground: not counted)
  function pinGrade(pts, ground, pinned) {
    let last = -1, run = 0, g = 0;
    for (let i = 0; i < pts.length; i++) {
      if (i) run += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
      if (!pinned[i]) continue;
      if (last >= 0 && i > last + 1) g = Math.max(g, Math.abs(ground[i] - ground[last]) / run);
      last = i; run = 0;
    }
    return g;
  }
  // Options (the gorge tracks): high - ground this far above the water may be graded close to a river too (a
  // gorge's rims, far above it); relax - smoothing passes over the profile (fewer: it keeps closer to the ground);
  // cone - the profile leaves each pin (a road's own `pin` points) within the grade, so it starts at a deck's end
  // and meets the road it joins at their heights rather than half way to the envelopes.
  function gradeRoads(list, maxGrade, { high = 0, relax = 160, cone = false, keep, guard = null } = {}) {   // guard(x, z): 0..1, ground graded only that freely (things already built)
    const weight = new Float32Array(N * N), target = new Float32Array(N * N), near = cone ? new Float32Array(N * N).fill(Infinity) : null, free = gradeFree(high, keep, guard);
    for (const { pts, pin } of list) {
      const n = pts.length, ground = pts.map(([x, z]) => heightAt(x, z));
      // pads and banks are pinned to the ground; the profile between pins follows the graded envelopes, then is
      // relaxed so a climb the grade can't absorb (pad to hilltop) is spread along the lane instead of piling up
      const via = pts.map(([x, z], i) => onViaduct(x, z) || !!pin?.[i]);   // (over a bridged gap: the deck carries it - no embankment down there)
      const pinned = gradePins(pts, ground, via, free);
      const grade = cone ? Math.max(maxGrade, pinGrade(pts, ground, pinned) * 1.02) : maxGrade;   // (a drop the grade can't absorb: an even, steeper grade, never a step)
      const step = (i) => Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]) * grade;
      const lo = ground.slice(), hi = ground.slice();
      for (let i = 1; i < n; i++) if (!pinned[i]) { lo[i] = Math.min(lo[i], lo[i - 1] + step(i)); hi[i] = Math.max(hi[i], hi[i - 1] - step(i)); }
      for (let i = n - 2; i >= 0; i--) if (!pinned[i]) { lo[i] = Math.min(lo[i], lo[i + 1] + step(i + 1)); hi[i] = Math.max(hi[i], hi[i + 1] - step(i + 1)); }
      if (cone) {
        const cl = pts.map((_, i) => (pinned[i] ? ground[i] : -Infinity)), ch = pts.map((_, i) => (pinned[i] ? ground[i] : Infinity));
        for (let i = 1; i < n; i++) if (!pinned[i]) { cl[i] = Math.max(cl[i], cl[i - 1] - step(i)); ch[i] = Math.min(ch[i], ch[i - 1] + step(i)); }
        for (let i = n - 2; i >= 0; i--) if (!pinned[i]) { cl[i] = Math.max(cl[i], cl[i + 1] - step(i + 1)); ch[i] = Math.min(ch[i], ch[i + 1] + step(i + 1)); }
        for (let i = 0; i < n; i++) { lo[i] = Math.max(lo[i], cl[i]); hi[i] = Math.min(hi[i], ch[i]); }
      }
      const prof = lo.map((h, i) => (h + hi[i]) / 2);
      for (let pass = 0; pass < relax; pass++) for (let i = 1; i < n - 1; i++) if (!pinned[i]) prof[i] = (prof[i - 1] + prof[i] * 2 + prof[i + 1]) / 4;
      for (let i = 0; i < n; i++) {
        if (ground[i] < 1.2 || via[i]) continue;
        const h = Math.max(prof[i], 0.8), shift = Math.abs(ground[i] - h);
        if (shift < 0.05 && !cone) continue;   // (the gorge tracks: a point on its own ground still holds its road against a bank)
        const core = ROAD_HALF + 1, reach = core + 2 + shift * 2.4, [px, pz] = pts[i];   // banks about 1:2.4
        const i0 = Math.max(0, Math.floor((px - reach + HALF) / CELL)), i1 = Math.min(MAP_RES, Math.ceil((px + reach + HALF) / CELL));
        const j0 = Math.max(0, Math.floor((pz - reach + HALF) / CELL)), j1 = Math.min(MAP_RES, Math.ceil((pz + reach + HALF) / CELL));
        for (let j = j0; j <= j1; j++) for (let k = i0; k <= i1; k++) {
          const d = Math.hypot(-HALF + k * CELL - px, -HALF + j * CELL - pz), w = smoothstep(reach, core, d), o = j * N + k;
          if (w > weight[o] || (cone && w === weight[o] && d < near[o])) { weight[o] = w; target[o] = h; if (near) near[o] = d; }   // (cone: of two legs of a hairpin, the nearer holds the ground)
        }
      }
    }
    for (let j = 0; j < N; j++) for (let k = 0; k < N; k++) {
      const o = j * N + k;
      if (weight[o] > 0) heights[o] = lerp(heights[o], target[o], weight[o] * free(-HALF + k * CELL, -HALF + j * CELL, heights[o]));
    }
  }

  // ---------- Bridges ----------
  // Where a road dips into the river it is straightened into a timber bridge: deck sections (destructible blocks
  // sliced along the bridge's main axis so neighbours share faces and can hold each other up) on piers standing on
  // the riverbed. Vehicles drive on the decks (groundAt); knock out piers or sections and the spans drop.
  // A bridge's ends, from the first wet point i of a road: on over the water, then out to the rim on each side,
  // going on while the ground still climbs, so a river in a ravine is spanned top to top and the road never dips
  // down to the water.
  function bridgeRun(pts, i, prevEnd, wet = (q) => heightAt(q[0], q[1]) < 0.5) {
    let i0 = i, i1 = i;
    while (i1 + 1 < pts.length && wet(pts[i1 + 1])) i1++;
    const hAt = (k) => heightAt(pts[k][0], pts[k][1]);
    while (i0 > prevEnd + 1 && i - i0 < 30 && (hAt(i0) < 1.0 || hAt(i0 - 1) > hAt(i0) + 0.3)) i0--;   // steeper than ~15%: still the ravine wall
    const wetEnd = i1;   // (the far bank's run-out counts from where the water ends: a long crossing doesn't use it up)
    while (i1 + 1 < pts.length && i1 - wetEnd < 50 && (hAt(i1) < 1.0 || hAt(i1 + 1) > hAt(i1) + 0.3)) i1++;
    return [i0, i1];
  }
  // a raking strut in place of a tall pier (STRUT, strutPieces): every piece is one of the bridge's piers. False
  // when no angle reaches a wall
  function strutPier(bridge, s, k, n, alongX, ux, uz, concrete, hpK) {
    const pieces = strutPieces(heightAt, s, k, n, alongX, ux, uz);
    if (!pieces) return false;
    for (const q of pieces) {
      const id = addBox(q.min[0], q.min[1], q.min[2], q.max[0], q.max[1], q.max[2], KIND.BRIDGE, 420 * hpK);
      strutBox(boxes[id], q, k, concrete);
      bridge.piers.push(id);
    }
    return true;
  }
  function buildBridges(pts) {
    // (water, or a gap this route was given a bridge across: one it runs to both ends of - not another road's that
    // only starts at the bridgehead)
    const near = (q, x, z) => Math.hypot(q[0] - x, q[1] - z) < 1.5;
    const mine = viaducts.filter((v) => pts.some((q) => near(q, v[0], v[1])) && pts.some((q) => near(q, v[2], v[3])));
    const wet = (q) => heightAt(q[0], q[1]) < 0.5 || mine.some((v) => isOn(v, q, 1)), spans = [];
    for (let i = 0; i < pts.length; i++) {
      if (!wet(pts[i])) continue;
      const [i0, i1] = bridgeRun(pts, i, spans.length ? spans[spans.length - 1][1] : 0, wet);   // (never back over the bridge before it)
      i = i1;
      const A = pts[i0], B = pts[i1], dx = B[0] - A[0], dz = B[1] - A[1], L = Math.hypot(dx, dz);
      if (L < 4) continue;
      for (let k = i0 + 1; k < i1; k++) { const t = (k - i0) / (i1 - i0); pts[k] = [A[0] + dx * t, A[1] + dz * t]; }   // straight span
      const alongX = Math.abs(dx) >= Math.abs(dz);
      const ua = alongX ? A[0] : A[1], ub = alongX ? B[0] : B[1], va = alongX ? A[1] : A[0], vb = alongX ? B[1] : B[0];
      const slope = (vb - va) / (ub - ua), half = BRIDGE_HALF * Math.hypot(1, slope);
      // deck line: bank to bank, arched so the middle clears the water by >= BRIDGE_CLEAR, with every step between
      // neighbouring sections small enough to walk/drive up: enough (shorter) sections that a climbing span rises
      // <= 0.25 m per section
      let hA = heightAt(A[0], A[1]) + 0.05, hB = heightAt(B[0], B[1]) + 0.05;
      const n = Math.max(2, Math.ceil(Math.abs(ub - ua) / 1.5), Math.ceil(Math.abs(hB - hA) / 0.25)), step = (ub - ua) / n;
      const arch = Math.max(0, BRIDGE_CLEAR - (hA + hB) / 2);
      const tops = [], secs = [];
      for (let k = 0; k < n; k++) { const t = (k + 0.5) / n; tops.push(hA + (hB - hA) * t + arch * Math.sin(Math.PI * t)); }
      if (SEAS) {   // boats pass under: a hump over the navigable water, ramped up from the banks (end sections raised: the end embankments meet them)
        const run = Math.abs(step) * Math.hypot(1, slope), rise = BOAT_CLEAR.ramp * run;
        const need = tops.map((_, k) => { const t = (k + 0.5) / n; return heightAt(A[0] + dx * t, A[1] + dz * t) < BOAT_CLEAR.water ? BOAT_CLEAR.under + BRIDGE_DECK : -Infinity; });
        for (let k = 1; k < n; k++) need[k] = Math.max(need[k], need[k - 1] - rise);
        for (let k = n - 2; k >= 0; k--) need[k] = Math.max(need[k], need[k + 1] - rise);
        for (let k = 0; k < n; k++) tops[k] = Math.max(tops[k], need[k]);
        hA = Math.max(hA, need[0] - rise / 2); hB = Math.max(hB, need[n - 1] - rise / 2);
      }
      for (let pass = 0; pass < 30; pass++) for (let k = 1; k < n; k++) {   // cap the step between sections
        const d = tops[k] - tops[k - 1];
        if (Math.abs(d) > 0.3) { const mid = (tops[k] + tops[k - 1]) / 2; tops[k] = mid + Math.sign(d) * 0.15; tops[k - 1] = mid - Math.sign(d) * 0.15; }
      }
      // section boundary heights: the banks at the ends, halfway between neighbouring sections inside
      const edge = [hA, ...tops.slice(1).map((t, k) => (tops[k] + t) / 2), hB];
      // long spans are concrete (tougher, they ring like stone); short ones are timber trestle bridges
      const concrete = L >= 38 || (!!layout.stoneBridges && mine.length > 0), hpK = concrete ? 1.6 : 1;   // (a base map may want its own viaducts' bridges stone: the coast's castle)
      const stone = mine.some((v) => v[4] === 'arch');   // (a base map's own viaduct marked 'arch': masonry arches on stout piers, the coast's castle bridge)
      const bridge = { a: A, b: B, deck: [], piers: [], tops, edge, concrete, ...(stone ? { stone: true } : {}) };
      spans.push([i0, i1]);
      for (let k = 0; k < n; k++) {
        const u0 = ua + step * k, u1 = u0 + step, um = (u0 + u1) / 2, vm = va + slope * (um - ua);
        const vlo = vm - half - Math.abs(slope * step) / 2, vhi = vm + half + Math.abs(slope * step) / 2;
        const [x0, x1, z0, z1] = alongX ? [Math.min(u0, u1), Math.max(u0, u1), vlo, vhi] : [vlo, vhi, Math.min(u0, u1), Math.max(u0, u1)];
        const ya = edge[k], yb = edge[k + 1], top = Math.max(ya, yb), low = Math.min(ya, yb);
        const id = addBox(x0, low - BRIDGE_DECK, z0, x1, top, z1, KIND.BRIDGE, 240 * hpK);
        if (concrete) boxes[id].surface = 'concrete';
        boxes[id].u = [um, vm]; boxes[id].alongX = alongX; boxes[id].k = k;
        boxes[id].ramp = { alongX, ua: u0, ub: u1, ya, yb };
        bridge.deck.push(id);
        // railings: solid 1 m barriers along both edges of the section (they rest on it and fall with it)
        const rt = 0.12 + Math.abs(slope * step) * 0.5, reach = BRIDGE_HALF * Math.hypot(1, slope);
        for (const sd of [-1, 1]) {
          const e = vm + sd * reach, r0 = sd < 0 ? e - 0.04 : e - rt + 0.04, r1 = r0 + rt;
          const [rx0, rx1, rz0, rz1] = alongX ? [Math.min(u0, u1), Math.max(u0, u1), r0, r1] : [r0, r1, Math.min(u0, u1), Math.max(u0, u1)];
          const rid = addBox(rx0, top, rz0, rx1, top + 1.0, rz1, KIND.BRIDGE, 80 * hpK);   // rests on the section (support check)
          if (concrete) boxes[rid].surface = 'concrete';
          boxes[rid].rail = true; (boxes[id].rails || (boxes[id].rails = [])).push(rid);   // [left, right] of the heading
        }
        const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
        secs.push({ cx, cz, g: heightAt(cx, cz), low });
      }
      // a few piers (one per ~11 m, 2-4 a bridge) spread evenly over the gap, standing on the riverbed or the valley floor
      const np = stone ? Math.max(1, Math.round(L / 15) - 1) : Math.max(2, Math.min(12, Math.round(L / 11)));   // (a long viaduct: as many as it needs; arches ~15 m across)
      for (let i = 0; i < np; i++) {
        let k = Math.round(((i + 1) / (np + 1)) * (n - 1));
        if (IS && secs[k].g < -0.5) {   // (the archipelago: not in a channel too narrow to leave a boat room beside it - to its edge)
          let a = k, b = k;
          while (a > 0 && secs[a - 1].g < -0.5) a--;
          while (b < n - 1 && secs[b + 1].g < -0.5) b++;
          if ((b - a + 1) * Math.abs(step) < 10) k = clamp(k - a <= b - k ? a - 1 : b + 1, 0, n - 1);
          if (bridge.piers.some((pid) => boxes[pid].k === k)) continue;
        }
        const s = secs[k];
        if (!(s.g + 0.15 < s.low - BRIDGE_DECK)) continue;   // on the bank: the ground carries it there
        const ha = stone ? 1.4 : 0.45, hc = stone ? BRIDGE_HALF + 0.3 : 1.1;   // pier: a slab across the deck (half along, half across); a masonry one stout
        if (!IS && !stone && s.low - BRIDGE_DECK - s.g > STRUT.h && strutPier(bridge, s, k, n, alongX, dx / L, dz / L, concrete, hpK)) continue;
        const pid = addBox(s.cx - (alongX ? ha : hc), s.g - 0.6, s.cz - (alongX ? hc : ha), s.cx + (alongX ? ha : hc), s.low - BRIDGE_DECK, s.cz + (alongX ? hc : ha), KIND.BRIDGE, 420 * hpK);
        boxes[pid].pier = true; boxes[pid].k = k; bridge.piers.push(pid);
        if (concrete) boxes[pid].surface = 'concrete';
      }
      // the deck spans from support to support: each section may hang as far as the nearest pier or bank section,
      // plus one (the support check's per-box span)
      const held = secs.map((s, k) => bridge.piers.some((pid) => boxes[pid].k === k) || s.low - BRIDGE_DECK <= s.g + 0.15);
      let reach = 2;
      for (let k = 0; k < n; k++) { let d = Infinity; held.forEach((h, j) => { if (h) d = Math.min(d, Math.abs(j - k)); }); if (d < Infinity) reach = Math.max(reach, d + 1); }
      for (const id of bridge.deck) boxes[id].span = Math.min(250, reach);
      // each pier carries the section it stands under and its two neighbours: lose the pier and they come down
      for (const pid of bridge.piers) { const k = boxes[pid].k; boxes[pid].carries = bridge.deck.slice(Math.max(0, k - 1), k + 2); }
      // earth embankments at both ends: the bank is built up flush with the deck under the end section, the road ramps
      // down from it along the approach, and the fill slopes off to the sides, so the deck grows out of the ground
      // instead of standing on it as a slab. Fill only (never cuts), done here so everything placed later sees it.
      const ux = dx / L, uz = dz / L, sec = Math.abs(step) * Math.hypot(1, slope);
      for (const [E, out, top, grade] of [[A, -1, edge[0], (edge[0] - edge[1]) / sec], [B, 1, edge[n], (edge[n] - edge[n - 1]) / sec]]) {
        const T = top - 0.01, ox = ux * out, oz = uz * out;   // grade: the deck's slope carried on outward
        const rise = Math.max(0, T - heightAt(E[0] + ox * 4, E[1] + oz * 4));
        const ramp = Math.max(6, rise * 7), core = BRIDGE_HALF + 0.7, R = ramp + core + 8;
        const i0 = Math.max(0, Math.floor((E[0] - R + HALF) / CELL)), i1 = Math.min(MAP_RES, Math.ceil((E[0] + R + HALF) / CELL));
        const j0 = Math.max(0, Math.floor((E[1] - R + HALF) / CELL)), j1 = Math.min(MAP_RES, Math.ceil((E[1] + R + HALF) / CELL));
        for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
          const x = -HALF + i * CELL, z = -HALF + j * CELL, rx = x - E[0], rz = z - E[1];
          const sAlong = rx * ox + rz * oz, w = Math.abs(rx * oz - rz * ox);   // along the approach (out from the bridge), across it
          if (sAlong < -sec * 1.2) continue;                                   // over the water: leave the river alone
          // the road leaves the deck at the deck's own grade, then blends into the natural ground over the ramp
          const sa = Math.max(0, sAlong), h0 = heights[j * N + i];
          let t = T + grade * sa + (h0 - T - grade * sa) * smoothstep(0, ramp, sa);
          if (w <= core) {   // the roadbed itself: fill or trim; under the end section, tucked just below the deck
            heights[j * N + i] = sAlong >= 0 ? t : T + grade * sAlong - 0.12 * smoothstep(0, sec, -sAlong);
            continue;
          }
          t -= Math.max(0, w - core) * 0.7;                                   // embankment sides
          if (sAlong < 0) t -= Math.max(0, w - core) * 0.6;                   // and a little steeper where it meets the river
          if (t > h0) heights[j * N + i] = t;
        }
      }
      bridges.push(bridge);
    }
    return spans;
  }

  const wallTints = [[0.78, 0.74, 0.66], [0.70, 0.66, 0.60], [0.82, 0.78, 0.70], [0.66, 0.62, 0.57], [0.74, 0.70, 0.62]];

  // A curved sandbag wall: an arc of length L, radius R, its middle at (px, pz) bulging out along angle ang, with a
  // gentle wobble. Collision is a chain of short boxes along the arc (ends step down); the renderer lays the bags
  // along the true curve (bagWallPoint).
  const bagWalls = [];
  function bagWall(px, pz, y, ang, R, L, hp, seed, force = false) {
    const w = { ox: px - Math.cos(ang) * R, oz: pz - Math.sin(ang) * R, y, R, a0: ang - L / (2 * R), L, wob: 0.08 + seed * 0.1, ph: seed * 40, segs: [] };
    const pts = [];
    for (let k = 0; k <= 8; k++) { const p = bagWallPoint(w, (k / 8) * L, 0); pts.push(p); }
    const xs = pts.map((p) => p[0]), zs = pts.map((p) => p[1]);
    const bb = [Math.min(...xs) - 0.4, Math.min(...zs) - 0.4, Math.max(...xs) + 0.4, Math.max(...zs) + 0.4];
    if (layout.roadClearance && pts.some(([x, z]) => roadDist(x, z) < layout.roadClearance)) return;
    if (!force && overlaps(bb[0], bb[1], bb[2], bb[3], 1)) return;
    const n = Math.max(3, Math.round(L / 0.8)), sl = L / n;
    for (let k = 0; k < n; k++) {
      const courses = k === 0 || k === n - 1 ? 3 : k === 1 || k === n - 2 ? 4 : 5;
      let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
      for (const t of [0, 0.5, 1]) for (const off of [-0.3, 0.3]) {
        const [x, z] = bagWallPoint(w, (k + t) * sl, off);
        x0 = Math.min(x0, x); z0 = Math.min(z0, z); x1 = Math.max(x1, x); z1 = Math.max(z1, z);
      }
      const id = addBox(x0, y, z0, x1, y + courses * 0.19, z1, KIND.SANDBAG, hp ? Math.round(hp * 1.6) : 0);
      boxes[id].bagWall = bagWalls.length;
      w.segs.push({ id, s0: k * sl, s1: (k + 1) * sl, courses });
    }
    bagWalls.push(w);
    rects.push(bb);
  }

  function makeBuilding(x0, z0, w, d, y0, plan = {}) {
    const bIdx = buildings.length;
    // per-building variety from its own stream, so the shared rng sequence (and the rest of the map) is unchanged
    const br = mulberry32(((seed * 2654435761) ^ ((bIdx + 1) * 0x9e3779b1)) >>> 0);
    const cr = br();
    let cond = plan.cond ?? (cr < 0.3 ? 0 : cr < 0.75 ? 1 : 2);     // 0 nice, 1 weathered, 2 ruin
    let storeys = plan.storeys ?? (br() < 0.35 ? 2 : 1);
    // three storeys need two flights of stairs one after the other along a wall without a door: a wall that long
    if (storeys === 3 && Math.max(w, d) < 10) storeys = 2;
    if (storeys === 3) cond = 0;   // a three-storey house is always a kept-up one
    const b = { id: bIdx, topIds: [], roofIds: [], wallIds: [], slabIds: [], stairIds: [], collapsed: false, x0, z0, x1: x0 + w, z1: z0 + d, y0, cond, storeys };
    // roof: most kept-up houses get a pitched (gable) roof with the ridge along the long side; most get a chimney (see
    // the hearth, placed once the rooms are known)
    let roofKind = cond === 2 ? 'none' : plan.roof ?? (br() < 0.62 ? 'gable' : 'flat');
    if (B.houses.flat && (plan.roof === undefined || plan.hall) && roofKind !== 'none') roofKind = 'flat';   // (halls too)   // (the draw still made: the stream stays the same)
    const ridgeX = plan.ridge ? plan.ridge === 'x' : w >= d;
    const hasChimney = cond !== 2 && !plan.annex && (plan.chimney ?? br() < (B.houses.chimney ?? 0.85));
    buildings.push(b);
    const x1 = x0 + w, z1 = z0 + d, t = 0.4;
    const rows = [[0, 1.0], [1.0, 2.2], [2.2, 3.2]];
    if (storeys >= 2) rows.push([3.2, 4.2], [4.2, 5.4], [5.4, 6.4]);
    if (storeys === 3) rows.push([6.4, 7.4], [7.4, 8.6], [8.6, 9.6]);
    let R = rows.length, H = rows[R - 1][1];
    let tint = plan.tint ?? wallTints[Math.floor(rng() * wallTints.length)];   // barns bring their own timber
    if (B.houses.tints && !plan.tint) tint = B.houses.tints[(bIdx * 7 + Math.round(tint[0] * 100)) % B.houses.tints.length];   // mud brick and lime plaster
    const walls = [
      { axis: 'x', a0: x0, a1: x1, c0: z0, c1: z0 + t },
      { axis: 'x', a0: x0, a1: x1, c0: z1 - t, c1: z1 },
      { axis: 'z', a0: z0 + t, a1: z1 - t, c0: x0, c1: x0 + t },
      { axis: 'z', a0: z0 + t, a1: z1 - t, c0: x1 - t, c1: x1 },
    ];
    // plan.gap: a doorway forced into one wall (column col) where an annex joins on, opening the two into each other
    let doorWall = plan.doorWall ?? Math.floor(rng() * 4);   // town houses turn their front door to the street
    if (plan.gap && doorWall === plan.gap.wall) doorWall = (doorWall + 2) % 4;
    const doorWall2 = plan.gap ? plan.gap.wall : plan.barn ? -1 : rng() < 0.5 ? (doorWall ^ 1) : -1;
    // a barn: two storeys tall with no loft floor (no stairs), its cart doorway 4 m wide in the door wall
    const loft = storeys >= 2 && !plan.barn;
    b.doorWalls = [doorWall, doorWall2]; b.t = t;
    // two-storey houses: the staircase runs along a wall without a door, and that wall gets no ground-floor windows
    // (the stairs would cover them)
    let stairWall = -1;
    if (loft) {
      let cands = [0, 1, 2, 3].filter((i) => i !== doorWall && i !== doorWall2);
      if (storeys === 3) {   // the second flight follows the first along the same wall: a long one
        const longW = cands.filter((i) => (i < 2 ? w : d) >= 10);
        if (longW.length) cands = longW; else { storeys = 2; rows.length = 6; b.storeys = 2; }
      }
      stairWall = cands[Math.floor(br() * cands.length)];
      R = rows.length; H = rows[R - 1][1];
    }
    walls.forEach((wl, wi) => {
      const len = wl.a1 - wl.a0;
      const n = Math.max(2, Math.round(len / 2));
      const cw = len / n;
      const big = plan.barn && wi === doorWall;   // the barn's cart doorway: three columns (6 m), three courses high, always open
      const door = plan.gap && wi === plan.gap.wall ? plan.gap.col : big ? Math.max(1, Math.floor((n - 3) / 2)) : (wi === doorWall || wi === doorWall2) ? 1 + Math.floor(rng() * (n - 2)) : -1;
      const open = (c, r) => (big ? c >= door && c <= door + 2 && r < 3 : c === door && r < 2);
      const win = [], win2 = [];
      for (let c = 0; c < n; c++) {
        const isCorner = c === 0 || c === n - 1;
        win.push(!isCorner && c !== door && rng() < 0.4 && wi !== stairWall);
        win2.push(storeys >= 2 && !isCorner && br() < 0.5);   // (a third storey's windows stand over these)
      }
      // every window has solid wall on both sides: none beside another window or the door (corners never get one)
      for (let c = 1; c < n - 1; c++) {
        if (win[c] && (win[c - 1] || Math.abs(c - door) === 1)) win[c] = false;
        if (win2[c] && win2[c - 1]) win2[c] = false;
      }
      // a barn: no windows in the doorway wall, just the hay door over the cart doorway; a few small ones elsewhere
      if (plan.barn) for (let c = 0; c < n; c++) { win2[c] = big && c === door + 1; if (big || c === door) win[c] = false; else win[c] = win[c] && br() < 0.5; }
      // a shop's front: glazed from corner to corner on the ground floor, either side of the door. A run of open
      // columns only spans as far as a lintel hangs (SPAN), so unglazed (weathered) fronts keep a pier every third
      if (plan.shop && wi === doorWall) {
        for (let c = 1; c < n - 1; c++) win[c] = c !== door;
        if (cond !== 0) for (let c = 1, run = 0; c < n - 1; c++) { run = win[c] || c === door ? run + 1 : 0; if (run > 2 && win[c]) { win[c] = false; run = 0; } }
        b.shop = wi;
      }
      // every storey gets daylight: a wall long enough for a middle column has at least one window on each floor
      if (n >= 3 && !(plan.shop && wi === doorWall) && !big) {
        const mids = [];
        for (let c = 1; c < n - 1; c++) mids.push(c);
        const ok = (w, c, d) => c !== d && Math.abs(c - d) !== 1 && !w[c - 1] && !w[c + 1];
        if (!win.some(Boolean) && wi !== stairWall) { const free = mids.filter((c) => ok(win, c, door)); if (free.length) win[free[Math.floor(br() * free.length)]] = true; }
        if (storeys >= 2 && !win2.some(Boolean)) { const free = mids.filter((c) => ok(win2, c, -9)); if (free.length) win2[free[Math.floor(br() * free.length)]] = true; }
      }
      // ruins: knock runs of top courses off, then make sure every lintel still has a solid column beside it
      // (a lintel that lost its neighbours comes down with everything above it), so the intact map is all supported
      const height = new Array(n).fill(R);
      const missing = (c, r) => open(c, r) || (win[c] && r === 1) || (win2[c] && (r === 4 || r === 7));
      if (cond === 2) {
        const runs = 2 + Math.floor(br() * 2);
        for (let k = 0; k < runs; k++) {
          const ca = Math.floor(br() * n), cb = Math.min(n - 1, ca + Math.floor(br() * 3));
          const drop = 1 + Math.floor(br() * (storeys === 2 ? 4 : 2));
          for (let c = ca; c <= cb; c++) height[c] = Math.max(storeys === 2 ? 4 : 1, Math.min(height[c], R - drop - (c === ca || c === cb ? 0 : Math.floor(br() * 2))));
        }
        const solid = (c, r) => c >= 0 && c < n && height[c] > r && ![...Array(r + 1).keys()].some((rr) => missing(c, rr));
        for (let changed = true; changed;) {
          changed = false;
          for (let c = 0; c < n; c++) for (let r = 1; r < height[c]; r++) {
            if (missing(c, r) || !missing(c, r - 1) || solid(c - 1, r) || solid(c + 1, r)) continue;
            height[c] = r - 1; while (height[c] > 0 && missing(c, height[c] - 1)) height[c]--;
            changed = true; break;
          }
        }
        // ...and a window that kept its lintel keeps the wall on both sides of it up to the lintel
        for (let c = 1; c < n - 1; c++) for (const [has, r] of [[win[c], 1], [win2[c], 4]]) {
          if (!has || height[c] <= r + 1) continue;
          for (const s of [c - 1, c + 1]) height[s] = Math.max(height[s], Math.min(R, r + 2));
        }
      }
      if (door >= 0) (b.doorSpans || (b.doorSpans = [])).push([wi, wl.a0 + door * cw, wl.a0 + (door + (big ? 3 : 1)) * cw]);
      if (big) b.barnDoor = [wi, wl.a0 + door * cw, wl.a0 + (door + 3) * cw];
      // Doors: houses that aren't ruins get a real door in each outside doorway (not the opening into an annex): wall
      // piers either side narrow the 2 m column to a DOOR_W opening, and a door leaf hangs in it, hinged on one pier.
      // Shut, its box is a live collider; open, the server switches it off (map.alive) and clients swing the leaf.
      const hasDoor = door >= 0 && cond !== 2 && !(plan.gap && wi === plan.gap.wall) && !big, side = (cw - DOOR_W) / 2;
      if (hasDoor) {
        const a = wl.a0 + door * cw, cm = (wl.c0 + wl.c1) / 2, jambs = [];
        for (const [p0, p1] of [[a, a + side], [a + cw - side, a + cw]]) for (const r of [0, 1]) {
          const jid = wl.axis === 'x'
            ? addBox(p0, y0 + rows[r][0], wl.c0, p1, y0 + rows[r][1], wl.c1, KIND.WALL, 100, bIdx, tint)
            : addBox(wl.c0, y0 + rows[r][0], p0, wl.c1, y0 + rows[r][1], p1, KIND.WALL, 100, bIdx, tint);
          b.wallIds.push(jid); jambs.push(jid);
        }
        const d0 = a + side, d1 = a + cw - side, th = 0.03;
        const did = wl.axis === 'x'
          ? addBox(d0, y0 + 0.05, cm - th, d1, y0 + DOOR_H, cm + th, KIND.DOOR, 90, bIdx)
          : addBox(cm - th, y0 + 0.05, d0, cm + th, y0 + DOOR_H, d1, KIND.DOOR, 90, bIdx);
        // hinge on the d0 end; the leaf swings into the house (inward normal from the wall toward the centre)
        const inward = wl.axis === 'x' ? Math.sign((z0 + z1) / 2 - cm) : Math.sign((x0 + x1) / 2 - cm);
        doors.push({ id: doors.length, boxId: did, building: bIdx, axis: wl.axis, a0: d0, a1: d1, c: cm, y: y0 + 0.05, inward, jambs, open: false });
      }
      for (let c = 0; c < n; c++) {
        if (win[c]) (b.winSpans || (b.winSpans = [])).push([wi, wl.a0 + c * cw, wl.a0 + (c + 1) * cw, 1]);
        if (win2[c]) (b.winSpans || (b.winSpans = [])).push([wi, wl.a0 + c * cw, wl.a0 + (c + 1) * cw, 4]);
        if (win2[c] && storeys === 3) b.winSpans.push([wi, wl.a0 + c * cw, wl.a0 + (c + 1) * cw, 7]);
        const colIds = [];
        for (let r = 0; r < height[c]; r++) {
          if (open(c, r)) continue;
          if (win[c] && r === 1) continue;
          if (win2[c] && (r === 4 || r === 7)) continue;
          const a = wl.a0 + c * cw, a2 = a + cw;
          const id = wl.axis === 'x'
            ? addBox(a, y0 + rows[r][0], wl.c0, a2, y0 + rows[r][1], wl.c1, KIND.WALL, 100, bIdx, tint)
            : addBox(wl.c0, y0 + rows[r][0], a, wl.c1, y0 + rows[r][1], a2, KIND.WALL, 100, bIdx, tint);
          b.wallIds.push(id); colIds[r] = id;
          if (r === R - 1) b.topIds.push(id);
        }
        // kept-up houses have glazed windows: a thin pane in the middle of the wall, resting on the sill block below;
        // any bullet shatters it
        if (cond === 0) for (const [has, r] of [[win[c], 1], [win2[c] && !plan.barn, 4], [win2[c] && storeys === 3, 7]]) {   // a barn's hay door is an open hatch
          if (!has || r >= height[c]) continue;
          const cm = (wl.c0 + wl.c1) / 2, side = Math.max(0, (cw - 1.1) / 2);
          // a proper window, not a hole the width of the wall course: wall piers on both sides (they stand on the
          // sill and carry the lintel like any wall block) leave a 1.1 m opening for the pane
          if (side > 0.12) for (const [p0, p1] of [[wl.a0 + c * cw, wl.a0 + c * cw + side], [wl.a0 + (c + 1) * cw - side, wl.a0 + (c + 1) * cw]]) {
            const pid = wl.axis === 'x'
              ? addBox(p0, y0 + rows[r][0], wl.c0, p1, y0 + rows[r][1], wl.c1, KIND.WALL, 100, bIdx, tint)
              : addBox(wl.c0, y0 + rows[r][0], p0, wl.c1, y0 + rows[r][1], p1, KIND.WALL, 100, bIdx, tint);
            b.wallIds.push(pid);
          }
          const a = wl.a0 + c * cw + (side > 0.12 ? side : 0), a2 = wl.a0 + (c + 1) * cw - (side > 0.12 ? side : 0);
          const gid = wl.axis === 'x'
            ? addBox(a, y0 + rows[r][0], cm - 0.04, a2, y0 + rows[r][1], cm + 0.04, KIND.GLASS, 4, bIdx)
            : addBox(cm - 0.04, y0 + rows[r][0], a, cm + 0.04, y0 + rows[r][1], a2, KIND.GLASS, 4, bIdx);
          boxes[gid].frameAxis = wl.axis; boxes[gid].sillId = colIds[r - 1] ?? -1;   // the frame stands while the wall under it does
          boxes[gid].lintelId = colIds[r + 1] ?? -1;                                     // the arched head is drawn while the lintel stands
          b.glassIds = b.glassIds || []; b.glassIds.push(gid);
        }
      }
    });
    if (cond !== 2) {
      const nx = Math.max(1, Math.round(w / 2)), nz = Math.max(1, Math.round(d / 2));
      for (let i = 0; i < nx; i++) for (let k = 0; k < nz; k++) {
        const ax = x0 + (w * i) / nx, bx = x0 + (w * (i + 1)) / nx;
        const az = z0 + (d * k) / nz, bz = z0 + (d * (k + 1)) / nz;
        b.roofIds.push(addBox(ax, y0 + H, az, bx, y0 + H + 0.25, bz, KIND.ROOF, 140, bIdx));
      }
    }
    // a barn's roof is too wide to hang off its walls: two rows of timber posts carry it, either side of an aisle as
    // wide as the cart doorway; between each post and the side wall a board divider (a stall, chest high), the aisle
    // left clear from the doorway to the back
    if (plan.barn) {
      b.postIds = []; b.dividerIds = [];
      const alongX = w >= d, mid = alongX ? (z0 + z1) / 2 : (x0 + x1) / 2, a0 = alongX ? x0 : z0, len = alongX ? w : d;
      const box = (u0, u1, v0, v1, ya, yb, hp) => (alongX ? addBox(u0, ya, v0, u1, yb, v1, KIND.WALL, hp, bIdx, tint) : addBox(v0, ya, u0, v1, yb, u1, KIND.WALL, hp, bIdx, tint));
      const side0 = alongX ? z0 : x0, side1 = alongX ? z1 : x1;
      for (let u = 4; u < len - 1; u += 4) {
        const a = a0 + u;
        for (const off of [-2.5, 2.5]) {
          const id = box(a - 0.15, a + 0.15, mid + off - 0.15, mid + off + 0.15, y0, y0 + H, 160);
          boxes[id].post = true;
          b.postIds.push(id); b.wallIds.push(id);
          const dv = off < 0 ? box(a - 0.06, a + 0.06, side0 + t, mid + off - 0.15, y0, y0 + 1.4, 60) : box(a - 0.06, a + 0.06, mid + off + 0.15, side1 - t, y0, y0 + 1.4, 60);
          boxes[dv].divider = true;
          b.dividerIds.push(dv);
        }
      }
    }
    b.tint = tint;
    const roofTop = y0 + H + 0.25;
    let ridgeTop = roofTop;
    if (roofKind === 'gable') {
      // the pitched part sits on the flat roof tiles: per 2 m section along the ridge, a full-width lower course and a
      // half-width upper one (invisible colliders, ROOF kind so they rest on the tiles and fall with the house); the
      // client draws each section as a roof prism over them (b.gables)
      const span = ridgeX ? d : w, len = ridgeX ? w : d, rise = B.houses.roofPitch ? Math.min(4.6, span * B.houses.roofPitch) : Math.min(2.8, span * 0.33), half = rise / 2;   // (roofPitch: chalets' steep, snow-shedding roofs)
      const c = ridgeX ? (z0 + z1) / 2 : (x0 + x1) / 2, a0 = ridgeX ? x0 : z0, ns = Math.max(1, Math.round(len / 2));
      const course = (u0, u1, v0, v1, ya, yb) => {
        const id = ridgeX ? addBox(u0, ya, v0, u1, yb, v1, KIND.ROOF, 140, bIdx) : addBox(v0, ya, u0, v1, yb, u1, KIND.ROOF, 140, bIdx);
        boxes[id].ghost = true; b.roofIds.push(id); return id;
      };
      b.gables = [];
      for (let k = 0; k < ns; k++) {
        const u0 = a0 + (len * k) / ns, u1 = a0 + (len * (k + 1)) / ns;
        const lo = course(u0, u1, c - span / 2, c + span / 2, roofTop, roofTop + half);
        const hi = course(u0, u1, c - span / 4, c + span / 4, roofTop + half, roofTop + rise);
        b.gables.push({ lo, hi, u0, u1, end: k === 0 ? -1 : k === ns - 1 ? 1 : 0 });
      }
      b.gable = { alongX: ridgeX, c, span, rise, y: roofTop, a0, a1: a0 + len, colour: Math.floor(br() * 3) };
      ridgeTop = roofTop + rise;
    }
    // most buildings get a ground floor (indestructible; boards or tiles chosen by the renderer)
    if (plan.floor || storeys >= 2 || ((bIdx + 1) * 2654435761 >>> 0) % 100 < 85) b.floorId = addBox(x0 + t, y0 - 0.3, z0 + t, x1 - t, y0 + 0.05, z1 - t, KIND.FLOOR, 0, bIdx);
    if (loft) {
      // staircases against a wall without a door, each climbing into a hole in the floor above; a third storey's flight
      // starts on the first floor past a landing beyond the head of the first, along the same wall, the same way
      const sw = stairWall;
      const along = sw < 2 ? 'x' : 'z';                       // stairs run along this world axis
      const u0 = (along === 'x' ? x0 : z0) + t, u1 = (along === 'x' ? x1 : z1) - t;
      const vIn = sw === 0 ? z0 + t : sw === 1 ? z1 - t : sw === 2 ? x0 + t : x1 - t;   // inner face of the stair wall
      const vs = sw === 0 || sw === 2 ? 1 : -1, sWid = 1.1;
      const v0 = Math.min(vIn, vIn + vs * sWid), v1 = Math.max(vIn, vIn + vs * sWid);
      const steps = 7, rise = 3.4 / (steps + 1), run = 0.45, flight = steps * run;
      let up = br() < 0.5 ? 1 : -1;                         // climb direction along the wall
      const box = (ua, ub, ya, yb, va, vb, kind, hp) => along === 'x'
        ? addBox(Math.min(ua, ub), ya, Math.min(va, vb), Math.max(ua, ub), yb, Math.max(va, vb), kind, hp, bIdx)
        : addBox(Math.min(va, vb), ya, Math.min(ua, ub), Math.max(va, vb), yb, Math.max(ua, ub), kind, hp, bIdx);
      const flights = [];
      for (let f = 0; f < storeys - 1; f++) {
        const s0 = f === 0 ? (up > 0 ? u0 + 0.9 : u1 - 0.9) : flights[0].s0 + up * (flight + 0.9);   // room to walk onto the first step
        const yb = y0 + (f === 0 ? 0.05 : 3.2 * f + 0.25);   // the flight stands on the floor (or the slab) below
        const ids = [];
        for (let k = 0; k < steps; k++) { const sid = box(s0 + up * k * run, s0 + up * (k + 1) * run, yb, yb + rise * (k + 1), v0, v1, KIND.FLOOR, 60); boxes[sid].stair = true; b.stairIds.push(sid); ids.push(sid); }   // wooden steps: blown out one by one
        const ua = s0, ub = s0 + up * flight;   // stair footprint, kept clear of furniture
        flights.push({ along, up, s0, run, rise, steps, vWall: vIn, vOpen: vIn + vs * sWid, y: yb, ids, floor: f,
          rect: along === 'x' ? [Math.min(ua, ub), v0, Math.max(ua, ub), v1] : [v0, Math.min(ua, ub), v1, Math.max(ua, ub)] });
      }
      b.stair = flights[0]; b.stair2 = flights[1] || null;   // for the client's drawn staircases
      b.stairRect = flights[0].rect; b.stairRect2 = flights[1]?.rect || null; b.stairWall = sw;
      const vFar = sw === 0 ? z1 - t : sw === 1 ? z0 + t : sw === 2 ? x1 - t : x0 + t;
      // the floors above: slabs hanging between the walls, each leaving the hole over the flight that climbs into it
      for (let f = 1; f < storeys; f++) {
        const fl = flights[f - 1], ys = y0 + 3.2 * f, ye = ys + 0.25;
        // hole above the upper steps (over the whole of a flight that starts on a floor: it sits 0.25 m higher under its ceiling)
        const hA = fl.s0 + up * (f === 1 ? 2 * run - 0.3 : 0), hB = fl.s0 + up * flight;
        const h0 = Math.min(hA, hB), h1 = Math.max(hA, hB);
        const strip = (ua, ub, va, vb) => {
          const nu = Math.max(1, Math.round((ub - ua) / 2.3)), nv = Math.max(1, Math.round((vb - va) / 2.3));
          for (let i = 0; i < nu; i++) for (let k = 0; k < nv; k++)
            b.slabIds.push(box(ua + ((ub - ua) * i) / nu, ua + ((ub - ua) * (i + 1)) / nu, ys, ye, va + ((vb - va) * k) / nv, va + ((vb - va) * (k + 1)) / nv, KIND.SLAB, 160));
        };
        strip(u0, u1, Math.min(vs > 0 ? v1 : v0, vFar), Math.max(vs > 0 ? v1 : v0, vFar));
        if (h0 - u0 > 0.3) strip(u0, h0, v0, v1);
        if (u1 - h1 > 0.3) strip(h1, u1, v0, v1);
      }
    }
    // Interior partition: a house with a side of 8 m or more is split across it into two rooms by a 0.2 m block wall
    // with a doorway. It meets the outer walls on their column grid, only where both columns either side are solid
    // there (no door; a weathered house's open window would leave it ending in mid-air), and keeps off the stairs.
    // It stands on the ground floor and carries the ceiling over it like any wall; a ruin keeps only its lower courses.
    // Rooms (b.rooms) are what map dressing furnishes and lights: { x0, z0, x1, z1, floor }.
    {
      const ix0 = x0 + t, ix1 = x1 - t, iz0 = z0 + t, iz1 = z1 - t, PT = 0.1, DW = 1.0;
      const alongX = w > d || (w === d && br() < 0.5);          // the partition stands at a constant x (cuts the long x side)
      const sideA0 = alongX ? x0 : z0 + t, sideLen = alongX ? w : d - 2 * t, sideWalls = alongX ? [0, 1] : [2, 3];
      const n = Math.max(2, Math.round(sideLen / 2)), cw = sideLen / n;
      const busy = (wi, a, b2) => (b.doorSpans || []).some(([dw, p0, p1]) => dw === wi && p1 > a + 0.05 && p0 < b2 - 0.05) ||
        (cond !== 0 && (b.winSpans || []).some(([ww, p0, p1, row]) => ww === wi && row === 1 && p1 > a + 0.05 && p0 < b2 - 0.05));
      const cands = [], lo = alongX ? ix0 : iz0, hi = alongX ? ix1 : iz1;
      for (let k = 4; k <= 4 * n - 4; k++) {   // every quarter column
        const p = sideA0 + (k / 4) * cw;
        if (p - lo < 2.8 || hi - p < 2.8) continue;   // both rooms at least 2.6 m across
        if (sideWalls.some((wi) => busy(wi, p - PT - 0.02, p + PT + 0.02))) continue;
        const r = alongX ? [p - PT, iz0, p + PT, iz1] : [ix0, p - PT, ix1, p + PT];
        if (b.stairRect && r[0] < b.stairRect[2] + 0.6 && r[2] > b.stairRect[0] - 0.6 && r[1] < b.stairRect[3] + 0.6 && r[3] > b.stairRect[1] - 0.6) continue;
        cands.push(p);
      }
      const wants = storeys === 2 || cond === 2 ? br() < 0.75 : br() < 0.9;
      if (cands.length && wants && !plan.noPartition) {
        const p = cands[Math.floor(br() * cands.length)], a0 = alongX ? iz0 : ix0, a1 = alongX ? iz1 : ix1;
        // the doorway: towards one end or in the middle, clear of the stairs
        const opts = shuffle([a0 + 0.35 + DW / 2, (a0 + a1) / 2, a1 - 0.35 - DW / 2], br);
        const stairHit = (dc) => b.stairRect && (alongX
          ? p + 0.8 > b.stairRect[0] && p - 0.8 < b.stairRect[2] && dc + DW / 2 + 0.5 > b.stairRect[1] && dc - DW / 2 - 0.5 < b.stairRect[3]
          : p + 0.8 > b.stairRect[1] && p - 0.8 < b.stairRect[3] && dc + DW / 2 + 0.5 > b.stairRect[0] && dc - DW / 2 - 0.5 < b.stairRect[2]);
        const dc = opts.find((o) => !stairHit(o)) ?? opts[0], d0 = dc - DW / 2, d1 = dc + DW / 2;
        const pbox = (u0, u1, ya, yb) => {
          const id = alongX ? addBox(p - PT, y0 + ya, u0, p + PT, y0 + yb, u1, KIND.WALL, 80, bIdx, tint) : addBox(u0, y0 + ya, p - PT, u1, y0 + yb, p + PT, KIND.WALL, 80, bIdx, tint);
          boxes[id].inner = true; b.wallIds.push(id); return id;
        };
        const pieces = (u0, u1) => { const k = Math.max(1, Math.round((u1 - u0) / 2)), out = []; for (let i = 0; i < k; i++) out.push([u0 + ((u1 - u0) * i) / k, u0 + ((u1 - u0) * (i + 1)) / k]); return out; };
        const keep = cond === 2 ? 1 + Math.floor(br() * 2) : 3;   // courses that stand
        const jambs = [], ids = [];
        for (const [ua, ub] of [[a0, d0], [d1, a1]]) {
          if (ub - ua < 0.05) continue;
          for (const [u0, u1] of pieces(ua, ub)) for (let r = 0; r < Math.min(keep, 2); r++) {
            const id = pbox(u0, u1, rows[r][0], rows[r][1]); ids.push(id);
            if (r === 1 && (Math.abs(u1 - d0) < 1e-6 || Math.abs(u0 - d1) < 1e-6)) jambs.push(id);
          }
        }
        let lintel = -1;
        if (keep === 3) {   // top course: the piece over the doorway reaches 0.4 m onto the wall either side (a lintel)
          const la = Math.max(a0, d0 - 0.4), lb = Math.min(a1, d1 + 0.4);
          for (const [u0, u1] of [...(la - a0 > 0.05 ? pieces(a0, la) : []), [la, lb], ...(a1 - lb > 0.05 ? pieces(lb, a1) : [])]) {
            const id = pbox(u0, u1, rows[2][0], rows[2][1]); ids.push(id);
            if (u0 === la) lintel = id;
          }
        }
        b.partition = { alongX, c: p, a0, a1, d0, d1, y: y0, ids, jambs, lintel, h: rows[keep - 1][1] };
        b.rooms = alongX
          ? [{ x0: ix0, z0: iz0, x1: p - PT, z1: iz1, floor: 0 }, { x0: p + PT, z0: iz0, x1: ix1, z1: iz1, floor: 0 }]
          : [{ x0: ix0, z0: iz0, x1: ix1, z1: p - PT, floor: 0 }, { x0: ix0, z0: p + PT, x1: ix1, z1: iz1, floor: 0 }];
      } else b.rooms = [{ x0: ix0, z0: iz0, x1: ix1, z1: iz1, floor: 0 }];
      if (loft) for (let f = 1; f < storeys; f++) b.rooms.push({ x0: ix0, z0: iz0, x1: ix1, z1: iz1, floor: f });
    }
    // Hearth: the kitchen (the room with the front door, or the only one) gets the house's chimney, against one of its
    // outer walls on a column with no door or window on any floor, clear of the stairs, the door swings and the inner
    // wall. Either a chimney breast inside - a fireplace on the ground floor, the flue rising through every floor and
    // out through the roof as the roof stack - or a brick stack built against the outside of the wall, from the ground
    // to above the eaves, with the kitchen range standing inside against it (map dressing puts it there: its flue
    // runs into the wall). No chimney, no stove. Real blocks: the breast is plastered wall, the stack brick.
    if (hasChimney && b.rooms) {
      const ground = b.rooms.filter((r) => r.floor === 0), fd = b.doorSpans?.[0];
      const kitchen = (fd && ground.find((r) => { const m = (fd[1] + fd[2]) / 2; return fd[0] < 2 ? m > r.x0 && m < r.x1 : m > r.z0 && m < r.z1; })) || ground[0];
      const ix0 = x0 + t, ix1 = x1 - t, iz0 = z0 + t, iz1 = z1 - t;
      const face = [iz0, iz1, ix0, ix1], outer = [z0, z1, x0, x1], inward = [1, -1, 1, -1];
      const touches = [kitchen.z0 <= iz0 + 1e-6, kitchen.z1 >= iz1 - 1e-6, kitchen.x0 <= ix0 + 1e-6, kitchen.x1 >= ix1 - 1e-6];
      const stairZone = b.stairRect && (b.stair.along === 'x'
        ? [b.stairRect[0] - 1.0, b.stairRect[1] - 0.1, b.stairRect[2] + 1.0, b.stairRect[3] + 0.1]
        : [b.stairRect[0] - 0.1, b.stairRect[1] - 1.0, b.stairRect[2] + 0.1, b.stairRect[3] + 1.0]);
      // door swings (1.25 m into the room) and the partition's doorway walkway
      const keepClear = [];
      for (const [dw, a0, a1] of b.doorSpans || []) keepClear.push(dw === 0 ? [a0, iz0, a1, iz0 + 1.25] : dw === 1 ? [a0, iz1 - 1.25, a1, iz1] : dw === 2 ? [ix0, a0, ix0 + 1.25, a1] : [ix1 - 1.25, a0, ix1, a1]);
      const P = b.partition;
      if (P) keepClear.push(P.alongX ? [P.c - 1.1, P.d0 - 0.1, P.c + 1.1, P.d1 + 0.1] : [P.d0 - 0.1, P.c - 1.1, P.d1 + 0.1, P.c + 1.1]);
      if (stairZone) keepClear.push(stairZone);
      if (b.stairRect2) { const r2 = b.stairRect2; keepClear.push(b.stair.along === 'x' ? [r2[0] - 1.0, r2[1] - 0.1, r2[2] + 1.0, r2[3] + 0.1] : [r2[0] - 0.1, r2[1] - 1.0, r2[2] + 0.1, r2[3] + 1.0]); }   // (the chimney breast rises through every floor: off the second flight too)
      const hit = (r) => keepClear.some((o) => r[0] < o[2] && r[2] > o[0] && r[1] < o[3] && r[3] > o[1]);
      // a footprint against wall wi at u: hw along the wall, dep into the room (negative: out from the outer face)
      const foot = (wi, u, hw, d0, d1) => {
        const f = d0 >= 0 ? face[wi] : outer[wi], k = inward[wi], a = f + k * d0, c = f + k * d1;
        return wi < 2 ? [u - hw, Math.min(a, c), u + hw, Math.max(a, c)] : [Math.min(a, c), u - hw, Math.max(a, c), u + hw];
      };
      const cands = [];
      for (const wi of [0, 1, 2, 3]) {
        if (!touches[wi] || (plan.gap && wi === plan.gap.wall)) continue;
        const wl = walls[wi], len = wl.a1 - wl.a0, n = Math.max(2, Math.round(len / 2)), cw = len / n;
        const [lo, hi] = wi < 2 ? [kitchen.x0, kitchen.x1] : [kitchen.z0, kitchen.z1];
        for (let c = 0; c < n; c++) {
          const a = wl.a0 + c * cw, u = a + cw / 2;
          if (u - 0.75 < lo || u + 0.75 > hi) continue;
          if ((b.doorSpans || []).some(([dw, p0, p1]) => dw === wi && p1 > a + 0.05 && p0 < a + cw - 0.05)) continue;
          if ((b.winSpans || []).some(([ww, p0, p1]) => ww === wi && p1 > a + 0.05 && p0 < a + cw - 0.05)) continue;
          const inside = !hit(foot(wi, u, 0.75, 0, 1.6));                 // breast 0.55 deep + room to use the fireplace
          const st = foot(wi, u, 0.55, -0.65, 0);                         // the stack outside
          const outside = !hit(foot(wi, u, 0.5, 0, 0.75)) && !overlaps(st[0], st[1], st[2], st[3], 0.2) && !rectNearRoad(st[0], st[1], st[2], st[3], 0.3);
          if (inside || outside) cands.push({ wi, u, inside, outside });
        }
      }
      if (cands.length) {
        const preferInside = br() < 0.5;
        const pool = cands.filter((c) => (preferInside ? c.inside : c.outside));
        const pick = (pool.length ? pool : cands)[Math.floor(br() * (pool.length || cands.length))];
        const kind = pick[preferInside ? 'inside' : 'outside'] ? (preferInside ? 'inside' : 'outside') : pick.inside ? 'inside' : 'outside';
        const { wi, u } = pick, along = walls[wi].axis;
        const blk = (ua, ub, va, vb, ya, yb, hp) => along === 'x'
          ? addBox(ua, ya, Math.min(va, vb), ub, yb, Math.max(va, vb), KIND.WALL, hp, bIdx, tint)
          : addBox(Math.min(va, vb), ya, ua, Math.max(va, vb), yb, ub, KIND.WALL, hp, bIdx, tint);
        // height of the roof surface over a point v across the ridge (gables), for stacks to clear it
        const roofAt = (v) => b.gable ? roofTop + Math.max(0, b.gable.rise * (1 - Math.abs(v - b.gable.c) / (b.gable.span / 2))) : roofTop;
        const stackOn = (cx, cz, sx, sz, ya, yb, ids) => {   // a brick stack with a cast cap
          const id = addBox(cx - sx, ya, cz - sz, cx + sx, yb, cz + sz, KIND.WALL, 120, bIdx);
          const cap = addBox(cx - sx - 0.08, yb, cz - sz - 0.08, cx + sx + 0.08, yb + 0.16, cz + sz + 0.08, KIND.WALL, 60, bIdx);
          boxes[id].chimney = boxes[cap].chimney = true; boxes[cap].cap = true;
          ids.push(id, cap); b.chimney = { x: cx, y: yb + 0.16, z: cz, id };
        };
        const f = face[wi], k = inward[wi];
        if (kind === 'inside') {
          // chimney breast 1.4 m wide, 0.55 deep: jambs either side of a 0.8 x 1.0 m fireplace opening, solid above,
          // on up through an upper floor; the roof stack stands over it
          const D = f + k * 0.55, ids = [];
          ids.push(blk(u - 0.7, u - 0.4, f, D, y0, y0 + 1.0, 120), blk(u + 0.4, u + 0.7, f, D, y0, y0 + 1.0, 120));
          ids.push(blk(u - 0.7, u + 0.7, f, D, y0 + 1.0, y0 + 3.2, 160));
          if (storeys >= 2) ids.push(blk(u - 0.7, u + 0.7, f, D, y0 + 3.2, y0 + H, 200));
          for (const id of ids) boxes[id].breast = boxes[id].flue = true;
          b.breastIds = ids;
          const c = f + k * 0.275, [cx, cz] = along === 'x' ? [u, c] : [c, u];
          if (roofKind !== 'none') stackOn(cx, cz, 0.38, 0.38, roofTop, roofAt(ridgeX ? cz : cx) + 0.9, b.roofIds);
          b.hearth = { kind, wi, u, face: f, inward: k, y: y0, ids };
        } else {
          // brick stack 1.0 m wide, 0.6 m deep against the outside of the wall, footed below ground, up past the eaves
          const F = outer[wi], o = -k, V = F + o * 0.6, ids = [];
          const gableEnd = b.gable && (ridgeX ? wi >= 2 : wi < 2);
          const top = !b.gable ? roofTop + 1.0 : gableEnd ? roofAt(u) + 0.8 : roofTop + 1.2;
          const levels = [y0 - 0.6, ...rows.map((r) => y0 + r[1])];
          for (let i = 0; i + 1 < levels.length; i++) ids.push(blk(u - 0.5, u + 0.5, F, V, levels[i], levels[i + 1], 150));
          const cv = F + o * 0.3, [cx, cz] = along === 'x' ? [u, cv] : [cv, u];
          stackOn(cx, cz, along === 'x' ? 0.5 : 0.3, along === 'x' ? 0.3 : 0.5, y0 + H, top, ids);
          for (const id of ids) boxes[id].chimney = boxes[id].flue = true;
          b.stackIds = ids;
          b.hearth = { kind, wi, u, face: f, inward: k, y: y0, ids };
          rects.push(foot(wi, u, 0.55, -0.65, 0));
        }
      }
    }
    // exterior look (own stream, so it never shifts the layout): shutter colour, a half-timbered upper storey,
    // stone quoins on the corners, hipped instead of gabled roof ends
    {
      const lr = mulberry32(((seed * 2246822519) ^ ((bIdx + 7) * 0x85ebca6b)) >>> 0);
      b.look = { shutters: Math.floor(lr() * 5), timber: storeys >= 2 && cond !== 2 && lr() < (B.houses.timber ?? 0.45), quoins: lr() < 0.55, canopy: lr() < 0.7, annex: !!plan.annex, hall: !!plan.hall };
      if (plan.barn) { b.barn = true; Object.assign(b.look, { timber: false, quoins: false, canopy: false, shutters: -1, barn: true }); }
      if (plan.shop) { b.look.canopy = false; b.look.awning = Math.floor(lr() * 4); }   // a striped awning over the shop window instead
      if (B.houses.flat) Object.assign(b.look, { shutters: b.look.shutters % 2 ? b.look.shutters : -1, quoins: false, timber: false, mud: true });   // desert: plain walls, a few shutters
      if (b.gable && (plan.roof === 'hip' || (plan.roof === undefined && lr() < 0.4)) && b.gable.a1 - b.gable.a0 >= b.gable.span + 0.5) b.gable.hip = true;
    }
    rects.push([x0, z0, x1, z1]);
  }

  // L- and T-shaped houses: a one-storey annex against the north or south wall of a building, on the same 2 m wall
  // grid, with a doorway straight through both walls. annex: { side: 'n' | 's', ox (even offset along x), w (>= 6, even),
  // d, roof? }. Without a fitting annex (fits() says no) the house is built plain.
  function placeHouse(x0, z0, w, d, y0, plan = {}, annex = null, fits = null) {
    let spec = null;
    if (annex && w % 2 === 0) {
      const { side, ox, w: aw, d: ad } = annex, ax0 = x0 + ox, az0 = side === 'n' ? z0 - ad : z0 + d;
      const mainCol = ox / 2 + 1, n = Math.round(w / 2);
      if (aw >= 6 && aw % 2 === 0 && ox % 2 === 0 && ox >= 0 && ox + aw <= w && mainCol <= n - 2 && (!fits || fits(ax0, az0, ax0 + aw, az0 + ad)))
        spec = { ax0, az0, aw, ad, mainCol, side };
    }
    makeBuilding(x0, z0, w, d, y0, spec ? { ...plan, floor: true, gap: { wall: spec.side === 'n' ? 0 : 1, col: spec.mainCol } } : plan);
    const main = buildings[buildings.length - 1];
    if (spec) {
      makeBuilding(spec.ax0, spec.az0, spec.aw, spec.ad, y0, { storeys: 1, cond: main.cond, roof: annex.roof, ridge: annex.ridge ?? 'z', chimney: false, floor: true, annex: true, noPartition: true,
        gap: { wall: spec.side === 'n' ? 1 : 0, col: 1 } });
      // threshold: the floor carried through the doorway in the two back-to-back walls (both 2 m columns line up)
      const jz = spec.side === 'n' ? z0 : z0 + d, t = main.t, dx0 = spec.ax0 + 2;
      main.thresholdId = addBox(dx0, y0 - 0.3, jz - t, dx0 + 2, y0 + 0.05, jz + t, KIND.FLOOR, 0, buildings.indexOf(main));
    }
    return !!spec;
  }

  // A house turned to any angle (a seeded town's, facing a bending street): built square about its middle (cx, cz),
  // its door wall 0 toward -z, and turned by yaw at the end of generation (turnHouses, below) - until then every
  // later step sees it square, and its footprint as the turned one's bounds too, so nothing is put on its corners.
  const turned = [], turnedBld = new Set();   // { from, to: its buildings, f: the frame }; the buildings themselves
  function placeTurned(cx, cz, w, d, y0, plan, yaw) {
    const nb = buildings.length, nr = rects.length, f = frameAbout(yaw, cx, cz);
    placeHouse(cx - w / 2, cz - d / 2, w, d, y0, plan);
    for (let k = nr; k < rects.length; k++) {
      const r = rects[k], [lo, hi] = worldBounds(f, [r[0], 0, r[1]], [r[2], 0, r[3]]);
      rects[k] = [Math.min(r[0], lo[0]), Math.min(r[1], lo[2]), Math.max(r[2], hi[0]), Math.max(r[3], hi[2])];
    }
    for (let k = nb; k < buildings.length; k++) turnedBld.add(buildings[k]);
    turned.push({ from: nb, to: buildings.length, f });
  }

  // Buildings + cover around each flag
  for (const landmark of layout.landmarks) {
    const base = heightAt(landmark.x, landmark.z);
    for (const [dx, dy, dz, w, h, d, surface] of landmark.parts) {
      const x = landmark.x + dx, z = landmark.z + dz;
      const id = addBox(x - w / 2, base + dy, z - d / 2, x + w / 2, base + dy + h, z + d / 2, KIND.LANDMARK, 0);
      boxes[id].surface = surface;
      rects.push([x - w / 2, z - d / 2, x + w / 2, z + d / 2]);
    }
  }
  // ---------- Radio masts ----------
  const towers = [], dormant = [];
  // each mast belongs to a team (the nearer HQ's, unless the level says): it's theirs to guard, and the enemy
  // gains tickets for bringing it down (server/game.js, TOWER_TICKETS)
  function buildTower(x, z, team = null) {
    const A = TOWER.half, ti = towers.length;
    if (team === null) {
      team = Math.hypot(x - hqs[0].x, z - hqs[0].z) <= Math.hypot(x - hqs[1].x, z - hqs[1].z) ? 0 : 1;
      if (towers.length === 1 && towers[0].team === team) team = 1 - team;   // two masts: one each
    }
    const ground = TOWER_FEET.map(([sx, sz]) => heightAt(x + sx * A, z + sz * A));
    const base = Math.max(...ground, heightAt(x, z)) + 0.9;   // top of the fundaments: where the legs stand
    const t = { x, z, y: base, team, feet: [], parts: [], fallen: [], lay: [], dir: -1, landed: false, firstLost: -1 };
    const ghost = (id) => { boxes[id].ghost = true; boxes[id].surface = 'metal'; boxes[id].tower = ti; return id; };
    TOWER_FEET.forEach(([sx, sz], k) => {
      const fx = x + sx * A, fz = z + sz * A;
      const id = addBox(fx - 0.85, ground[k] - 0.6, fz - 0.85, fx + 0.85, base, fz + 0.85, KIND.LANDMARK, TOWER.footHp);
      Object.assign(boxes[id], { surface: 'concrete', rocketOnly: true, tower: ti, foot: k });
      t.feet.push(id);
    });
    // standing: each section's four leaning legs as boxes round them, plus the antenna
    for (const q of towerStanding(t)) t.parts.push(ghost(addBox(...q, KIND.LANDMARK, 0)));
    // fallen, for each of the 8 directions: the mast breaks at TOWER_BREAKS into sections that come apart a little,
    // shift sideways and twist (fixed per mast and direction), each lying draped over the ground it lands on.
    // Colliders every TOWER.seg along each section (dormant until it lands); towerLay() places the drawn lattice.
    t.lay = [];
    for (let dir = 0; dir < 8; dir++) {
      const lr = mulberry32(((seed ^ 0x5bd1e995) + ti * 7919 + dir * 104729) >>> 0), secs = [], ids = [];
      let along = 0, lat = 0;
      for (let i = 0; i + 1 < TOWER_BREAKS.length; i++) {
        const y0 = TOWER_BREAKS[i], y1 = TOWER_BREAKS[i + 1], tw = (lr() - 0.5) * (i ? 0.38 : 0.06);
        if (i) { along += 0.4 + lr() * 0.9; lat += (lr() - 0.5) * 1.6; }
        secs.push({ y0, y1, along, lat, tw, g: null });
        along += (y1 - y0) * Math.cos(tw); lat += (y1 - y0) * Math.sin(tw);
      }
      t.lay.push(secs);
      const p = [0, 0, 0, 0, 0];
      for (const s of secs) {   // ground under each section, sampled every 0.5 m along it
        s.g = [];
        for (let u = 0; u <= s.y1 - s.y0 + 0.25; u += 0.5) { towerLay(t, dir, s.y0 + Math.min(u, s.y1 - s.y0 - 1e-3), p, true); s.g.push(Math.max(heightAt(p[0], p[1]), WATER_LEVEL - 0.8)); }
        for (let u = TOWER.seg / 2; u < s.y1 - s.y0; u += TOWER.seg) {
          const y = s.y0 + u, hw = Math.max(0.3, towerHalf(y)), h = hw * 0.95 + 0.3;
          towerLay(t, dir, y, p);
          const id = ghost(addBox(p[0] - h, p[2] - 0.3, p[1] - h, p[0] + h, p[2] + 2 * hw, p[1] + h, KIND.LANDMARK, 0));
          ids.push(id); dormant.push(id);
        }
      }
      t.fallen.push(ids);
    }
    rects.push([x - A - 1.5, z - A - 1.5, x + A + 1.5, z + A + 1.5]);
    towers.push(t);
  }
  if (B.structures.masts) {
    // two masts on every map, one for each team: a base map's own, then whatever team is still without one
    // gets a mast on high ground in its half, picked from the seed
    const sites = layout.towers;
    if (sites) for (const { x, z, team } of sites) buildTower(x, z, team ?? null);
    else for (const m of summits) buildTower(m.x, m.z, m.team);   // alpine: each team's mast on its cable car's summit
    const tr = mulberry32((seed ^ 0x7a3f11c5) >>> 0), A = TOWER.half + 1;
    for (const team of [0, 1]) {
      if (towers.some((t) => t.team === team)) continue;
      const own = hqs[team], foe = hqs[1 - team];
      for (const relax of [false, true]) {   // a crowded or wet half: try again with less room to spare
        let best = null, bestScore = -Infinity;
        for (let i = 0; i < 320; i++) {
          const x = (tr() * 2 - 1) * 150 * MS, z = (tr() * 2 - 1) * 150 * MS, h = heightAt(x, z);
          if (Math.hypot(x - own.x, z - own.z) > Math.hypot(x - foe.x, z - foe.z) - 30) continue;   // well inside its own half
          if (IS && !isles.some((o) => o.home && Math.hypot(o.x - own.x, o.z - own.z) < 40 * MS && isleDist(o, x, z) < 0.8)) continue;   // (the archipelago: on its home island)
          if (h < 2 || riverDist(x, z) < (relax ? 18 : 26) || roadDist(x, z) < (relax ? 7 : 10) || overlaps(x - A, z - A, x + A, z + A, relax ? 2 : 4)) continue;
          if (flags.some((f) => Math.hypot(f.x - x, f.z - z) < (relax ? 40 : 50)) || hqs.some((q) => Math.hypot(q.x - x, q.z - z) < (relax ? 42 : 55))) continue;
          if (towers.some((t) => Math.hypot(t.x - x, t.z - z) < 90) || farms.some((fm) => Math.hypot(fm.x - x, fm.z - z) < fm.r + 30)) continue;
          if (TOWER_FEET.some(([sx, sz]) => heightAt(x + sx * A, z + sz * A) < 1.5)) continue;
          const score = h + tr() * 6;
          if (score > bestScore) { bestScore = score; best = [x, z]; }
        }
        if (best) { buildTower(Math.round(best[0]), Math.round(best[1]), team); break; }
      }
    }
  }

  // ---------- The town ----------
  // A village grown along its lanes rather than laid out: a paved square of overlapping round patches round the flag,
  // lanes winding out of it between the roads into town (themselves paved inside it), a back lane or two linking
  // them, and the houses packed along both sides of every street, fronts (and doors) to it, at staggered setbacks
  // and gaps. Houses are axis-aligned, so along a bending lane they stand at odd angles to it, as old villages do.
  // streets: { pts, half } paved polylines (a single point is a round patch of the square). Own stream.
  const streets = [];
  let town = null;
  const settlements = [];   // every town and village (town: the main one)
  const pavedDist = pavedDistIn(streets);
  // what the settlement builders (shared/gen/*.js) work with; names declared further down are read lazily
  function genCtx() {
    return {
      seed, roads, heightAt, contourRoute, MAP_SIZE, PLAY_BOUND, ROAD_HALF, rgKey, roadGrid, roadDist, overlaps, rectNearRoad, placeHouse, pavedDist, streets,
      townKind: mainKind, placeTurned: layout.shape ? placeTurned : null, settlements,
      heights, N, CELL, HALF, MAP_RES, rects, sites, buildings, farms, farmR, farmsWanted,
      get plots() { return plots; }, get inPlot() { return inPlot; }, get chaikin() { return chaikin; }, get BARN_TINTS() { return BARN_TINTS; }, get town() { return town; },
    };
  }

  // the oil field's flag (B.structures.oilField): of the flags that aren't the town, the one nearest the middle of the
  // map - fought over - titled Oil Field; no houses on it (oil field below)
  // ---------- The ruined fortress (desert) ----------
  // Round the fort flag, 32 m a side: adobe curtain walls, whole all the way round - destructible blocks in courses on
  // their own (no building: each course rests on the one below; span 0, so a column comes down when its base goes) -
  // with merlons along the outer edge of the wall walk (a few gone); a round tower at each corner whose top is a step
  // up from the walk; two gatehouses where the roads come in (else facing the map's middle and the far side), each a
  // pair of pylons and an arched lintel with its two big wooden doors standing open against the inside; hewn rock
  // stairs up the inside of every wall. The client draws the towers, gatehouses, doors and stairs from Blender models
  // (map.fort: towers, gates, stairs); their colliders here. Own stream.
  let fort = null;
  function buildFort(f) {
    const fr = mulberry32((seed ^ 0x1b873593) >>> 0), H = 16, T = 1.4, TW = 6, COL = 2, COURSE = [[0, 1.2], [1.2, 2.4], [2.4, 3.6]], TOP = 3.6;
    const MUD = [0.66, 0.53, 0.38], paint = (id, surf) => { boxes[id].surface = surf; if (boxes[id].kind === KIND.WALL) boxes[id].span = 0; return id; };
    const hide = (id) => { boxes[id].ghost = true; return id; };
    const cx = Math.round(f.x), cz = Math.round(f.z);
    fort = { x: cx, z: cz, half: H, flag: f.id, towers: [], gates: [], stairs: [] };
    const n = Math.round((2 * H - 2 * TW) / COL);   // wall columns per side between the towers (10)
    // the round corner towers: centred 3 m in from each corner, solid up to their platform at 4.0, merlons round the
    // outward quarter (the model's local +X / +Z, turned to face out)
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const tx = cx + sx * (H - 3), tz = cz + sz * (H - 3), yaw = sx > 0 ? (sz > 0 ? 0 : Math.PI / 2) : (sz > 0 ? -Math.PI / 2 : Math.PI);
      const g = Math.min(heightAt(tx - 3, tz - 3), heightAt(tx + 3, tz + 3), heightAt(tx - 3, tz + 3), heightAt(tx + 3, tz - 3), f.y) - 0.4;
      for (const [hx, hz] of [[3.2, 1.6], [1.6, 3.2], [2.6, 2.6]]) hide(paint(addBox(tx - hx, g, tz - hz, tx + hx, f.y + 4.0, tz + hz, KIND.LANDMARK, 0), 'fort'));
      const c = Math.cos(yaw), sn = Math.sin(yaw);
      for (const th of [0, 30, 60, 90]) {
        const a = th * Math.PI / 180, lx = Math.cos(a) * 2.95, lz = Math.sin(a) * 2.95, wx = tx + lx * c + lz * sn, wz = tz - lx * sn + lz * c;
        hide(paint(addBox(wx - 0.4, f.y + 4.0, wz - 0.4, wx + 0.4, f.y + 5.1, wz + 0.4, KIND.LANDMARK, 0), 'fort'));
      }
      fort.towers.push({ x: tx, z: tz, y: f.y, yaw });
      rects.push([tx - 3.8, tz - 3.8, tx + 3.8, tz + 3.8]);
    }
    const sides = [   // [axis the wall runs along, fixed coordinate of its outer face, inward sign]
      ['z', cx - H, 1], ['z', cx + H, -1], ['x', cz - H, 1], ['x', cz + H, -1],
    ];
    const a0 = (axis) => (axis === 'z' ? cz : cx) - H + TW;
    // the gates: on the sides the roads cross (at the crossing), else facing the map's middle and the far side
    const gateAt = new Map();
    sides.forEach(([axis, c0, inward], si) => {
      const hits = [];
      for (let k = 2; k <= n - 3; k++) { const um = a0(axis) + (k + 0.5) * COL, v = c0 + inward * T / 2; if (nearRoad(axis === 'z' ? v : um, axis === 'z' ? um : v, 1.5)) hits.push(k); }
      if (hits.length) gateAt.set(si, hits[hits.length >> 1]);
    });
    const order = [...gateAt.keys()].slice(0, 2);
    const mid = Math.abs(f.x) > Math.abs(f.z) ? (f.x > 0 ? 0 : 1) : (f.z > 0 ? 2 : 3);
    for (const si of [mid, mid ^ 1]) if (order.length < 2 && !order.includes(si)) order.push(si);
    const gates = new Map(order.map((si) => [si, gateAt.get(si) ?? n / 2]));
    sides.forEach(([axis, c0, inward], si) => {
      const A0 = a0(axis), wl0 = Math.min(c0, c0 + inward * T), wl1 = Math.max(c0, c0 + inward * T), iFace = c0 + inward * T;
      const kg = gates.get(si);
      const P = (u, v) => (axis === 'z' ? [v, u] : [u, v]);   // (along, across) -> world x, z
      const B = (u0, u1, v0, v1, y0, y1, kind, hp) => axis === 'z' ? addBox(Math.min(v0, v1), y0, Math.min(u0, u1), Math.max(v0, v1), y1, Math.max(u0, u1), kind, hp, -1, kind === KIND.WALL ? MUD : null)
        : addBox(Math.min(u0, u1), y0, Math.min(v0, v1), Math.max(u0, u1), y1, Math.max(v0, v1), kind, hp, -1, kind === KIND.WALL ? MUD : null);
      for (let k = 0; k < n; k++) {
        if (kg !== undefined && k >= kg - 2 && k <= kg + 2) continue;   // the gatehouse
        const u0 = A0 + k * COL - (k === 0 ? 1.2 : 0), u1 = A0 + (k + 1) * COL + (k === n - 1 ? 1.2 : 0), [mx, mz] = P((u0 + u1) / 2, (wl0 + wl1) / 2);   // (the end columns run on into the towers)
        const g = Math.min(heightAt(mx, mz), f.y) - 0.35;
        for (let r = 0; r < 3; r++) paint(B(u0, u1, wl0, wl1, r === 0 ? g : f.y + COURSE[r][0], f.y + COURSE[r][1], KIND.WALL, 140), 'fort');
        if (fr() < 0.85) {   // a merlon on the outer edge of the walk (a few have crumbled away)
          const m0 = A0 + k * COL + 0.5, m1 = A0 + (k + 1) * COL - 0.5;
          paint(B(m0, m1, c0, c0 + inward * 0.55, f.y + TOP, f.y + TOP + 0.9, KIND.WALL, 60), 'fort');
        }
      }
      if (kg !== undefined) {
        // the gatehouse: two pylons over columns kg-2 and kg+2, a 6 m opening between them, the lintel over it
        const g0 = A0 + (kg - 1) * COL, g1 = A0 + (kg + 2) * COL, um = (g0 + g1) / 2, vm = c0 + inward * T / 2;
        const gy = Math.min(heightAt(...P(um, vm)), f.y) - 0.4;
        for (const [p0, p1] of [[g0 - 2, g0], [g1, g1 + 2]]) hide(paint(B(p0, p1, c0 - inward * 0.5, iFace + inward * 0.5, gy, f.y + 6.0, KIND.LANDMARK, 0), 'fortgate'));
        hide(paint(B(g0, g1, c0, iFace, f.y + 4.8, f.y + 6.0, KIND.LANDMARK, 0), 'fortgate'));
        // the doors, standing open against the inside: thin colliders along the passage's sides
        const nx = axis === 'z' ? inward : 0, nz = axis === 'z' ? 0 : inward, doors = [];
        for (const hu of [g0, g1]) {
          const du = hu + (hu === g0 ? 0.12 : -0.12);
          hide(paint(B(du - 0.08, du + 0.08, iFace, iFace + inward * 3.0, f.y, f.y + 4.4, KIND.LANDMARK, 0), 'fortdoor'));
          const [hx, hz] = P(hu + (hu === g0 ? 0.06 : -0.06), iFace);
          doors.push({ x: hx, z: hz, yaw: Math.atan2(-nz, nx), side: hu === g0 ? -1 : 1 });   // the leaf's +X turned inward
        }
        const [gx, gz] = P(um, vm);
        fort.gates.push({ x: gx, z: gz, y: f.y, yaw: Math.atan2(nx, nz), doors });
      }
      // the rock stairs up the inner face: nine steps along the wall, clear of the gatehouse
      const free = [];
      for (let k = 1; k + 3 <= n - 1; k++) if (kg === undefined || k + 3 < kg - 2 || k > kg + 2) free.push(k);
      const ks = free[Math.floor(fr() * free.length)] ?? 1;
      // (they climb whichever way along the wall puts the model's open side - its local +X - toward the fort's middle)
      const steps = 9, rise = TOP / steps, run = 0.62, v0 = iFace, v1 = iFace + inward * 1.1, asc = axis === 'z' ? inward : -inward;
      const s0 = asc > 0 ? A0 + ks * COL + 0.2 : A0 + ks * COL + 0.2 + steps * run;
      for (let k = 0; k < steps; k++) hide(paint(B(s0 + asc * k * run, s0 + asc * (k + 1) * run, v0, v1, f.y - 0.2, f.y + rise * (k + 1), KIND.LANDMARK, 0), 'fortstep'));
      const [sx_, sz_] = P(s0, (v0 + v1) / 2);
      fort.stairs.push({ x: sx_, z: sz_, y: f.y, yaw: axis === 'z' ? (asc > 0 ? 0 : Math.PI) : (asc > 0 ? Math.PI / 2 : -Math.PI / 2) });
      rects.push(axis === 'z' ? [wl0 - 0.5, A0 - 1.2, wl1 + 0.5, A0 + n * COL + 1.2] : [A0 - 1.2, wl0 - 0.5, A0 + n * COL + 1.2, wl1 + 0.5]);
    });
  }

  // ---------- The radar station (desert) ----------
  // On the radar flag: a radome - a white sphere on a concrete tower - and beside it a search radar's open lattice
  // antenna turning on its mast (both drawn by the client: map.radar), a flat-roofed operations block and a generator
  // shed, a ring of sandbags, aerials. Tower and mast are indestructible landmarks. Own stream.
  let radar = null;
  function buildRadar(f) {
    const rr = mulberry32((seed ^ 0x2545f491) >>> 0), paint = (id, surf) => { boxes[id].surface = surf; return id; };
    const a = rr() * Math.PI * 2, at = (ang, d) => [f.x + Math.cos(ang) * d, f.z + Math.sin(ang) * d];
    const clear = (x0, z0, x1, z1, m = 1) => !overlaps(x0, z0, x1, z1, m) && !rectNearRoad(x0, z0, x1, z1, 0.8);
    radar = { flag: f.id, dome: null, dish: null, aerials: [] };
    // the radome tower, somewhere on the edge of the square
    for (const da of [0, 0.7, -0.7, 1.4, -1.4, 2.1, -2.1, Math.PI]) {
      const [x, z] = at(a + da, 17), A = 2.6, Ht = 11;
      if (!clear(x - A - 1.5, z - A - 1.5, x + A + 1.5, z + A + 1.5)) continue;
      const g = Math.min(heightAt(x - A, z - A), heightAt(x + A, z + A), f.y) - 0.3;
      boxes[paint(addBox(x - A, g, z - A, x + A, f.y + Ht, z + A, KIND.LANDMARK, 0), 'pale')].ghost = true;   // the tower (the radar_tower model)
      boxes[paint(addBox(x - A - 0.4, f.y + Ht, z - A - 0.4, x + A + 0.4, f.y + Ht + 0.4, z + A + 0.4, KIND.LANDMARK, 0), 'metal')].ghost = true;   // its gallery deck
      const id = paint(addBox(x - 4.6, f.y + Ht + 0.4, z - 4.6, x + 4.6, f.y + Ht + 9.0, z + 4.6, KIND.LANDMARK, 0), 'pale');
      boxes[id].ghost = true;   // (the radome: drawn as a sphere)
      radar.dome = { x, z, y: f.y + Ht + 0.4, r: 4.6, base: f.y };
      rects.push([x - A - 1.5, z - A - 1.5, x + A + 1.5, z + A + 1.5]);
      break;
    }
    // the search radar mast, across the square
    for (const da of [Math.PI, Math.PI + 0.7, Math.PI - 0.7, Math.PI + 1.4, Math.PI - 1.4, 1.6, -1.6]) {
      const [x, z] = at(a + da, 15), A = 0.7, Hm = 7;
      if (!clear(x - 3.5, z - 3.5, x + 3.5, z + 3.5)) continue;
      const g = Math.min(heightAt(x, z), f.y) - 0.3;
      paint(addBox(x - 1.6, g, z - 1.6, x + 1.6, f.y + 0.8, z + 1.6, KIND.LANDMARK, 0), 'pale');   // plinth
      boxes[paint(addBox(x - A, f.y + 0.8, z - A, x + A, f.y + Hm, z + A, KIND.LANDMARK, 0), 'metal')].ghost = true;   // mast (the radar_mast model)
      radar.dish = { x, z, y: f.y + Hm, ph: rr() * 6.283, base: f.y };
      rects.push([x - 3.5, z - 3.5, x + 3.5, z + 3.5]);
      break;
    }
    // the operations block and the generator shed
    for (const [w, d, plan] of [[10, 6, { storeys: 1, cond: 0, roof: 'flat', noPartition: false, chimney: false, tint: [0.78, 0.74, 0.66] }], [4, 4, { storeys: 1, cond: 1, roof: 'flat', noPartition: true, chimney: false, tint: [0.6, 0.58, 0.52] }]]) {
      for (let t = 0; t < 30; t++) {
        const ang = rr() * Math.PI * 2, dist = 13 + rr() * 9, [cx, cz] = at(ang, dist), x0 = Math.round(cx - w / 2), z0 = Math.round(cz - d / 2);
        if (Math.hypot(clamp(f.x, x0, x0 + w) - f.x, clamp(f.z, z0, z0 + d) - f.z) < 8 || !clear(x0, z0, x0 + w, z0 + d, 2)) continue;
        if ([[x0, z0], [x0 + w, z0 + d], [x0, z0 + d], [x0 + w, z0]].some(([x, z]) => Math.hypot(x - f.x, z - f.z) > 27)) continue;
        const fx = f.x - (x0 + w / 2), fz = f.z - (z0 + d / 2);
        placeHouse(x0, z0, w, d, f.y, { ...plan, doorWall: Math.abs(fx) > Math.abs(fz) ? (fx > 0 ? 3 : 2) : (fz > 0 ? 1 : 0) });
        break;
      }
    }
    // aerials: thin masts with guy-wire look (just the mast)
    for (let k = 0; k < 3; k++) {
      const [x, z] = at(rr() * Math.PI * 2, 20 + rr() * 6);
      if (!clear(x - 0.4, z - 0.4, x + 0.4, z + 0.4, 0.5)) continue;
      const g = heightAt(x, z), h = 9 + rr() * 4;
      boxes[paint(addBox(x - 0.09, g - 0.3, z - 0.09, x + 0.09, g + h, z + 0.09, KIND.LANDMARK, 0), 'metal')].ghost = true;   // (the radar_aerial model)
      radar.aerials.push({ x, z, g, h });
      rects.push([x - 0.6, z - 0.6, x + 0.6, z + 0.6]);
    }
  }

  // ---------- The oil field (desert) ----------
  // Round the oil flag: two derricks (steel lattice towers over a drilling floor), a tank farm of two storage tanks,
  // pumpjacks nodding on the ground outside the flag's square, and a pipe network joining them: a flowline from every
  // well and tank tees into one header that runs on out of the field as the export line toward the nearest edge.
  // All indestructible but the pipes: low cover that dives under the roads, broken by explosives and tanks. The client draws everything here from
  // Blender models (map.oil: derricks, tanks, pumps, pipes - pipe paths straight in plan, sloping with the ground,
  // a tee where a branch meets the header); the colliders are boxes, their stairs and catwalks walkable. Own stream.
  let oil = null;
  function buildOil(f) {
    const orr = mulberry32((seed ^ 0x3c6ef372) >>> 0), paint = (id, surf) => { boxes[id].surface = surf; return id; };
    oil = { flag: f.id, tanks: [], pumps: [], derricks: [], pipes: [] };
    const low = [];   // stair and catwalk steps: [x0, z0, x1, z1, bottom] - a pipe passing where one is lower than it dives under, as under a road
    const a0 = Math.atan2(-f.z, -f.x) + (orr() - 0.5) * 0.8;   // the tanks on the side toward the map's middle
    const at = (a, d) => [f.x + Math.cos(a) * d, f.z + Math.sin(a) * d];
    const clear = (x0, z0, x1, z1, m = 1) => !overlaps(x0, z0, x1, z1, m) && !rectNearRoad(x0, z0, x1, z1, 0.8);
    // the tank farm: a pair side by side, wherever round the square the roads leave room (toward the middle first)
    const TRY = [0, 0.5, -0.5, 1, -1, 1.6, -1.6, 2.2, -2.2, 2.8, -2.8, Math.PI];
    let ta = a0;
    for (const da of TRY) {
      const aa = a0 + da, [cx, cz] = at(aa, 17), qx = -Math.sin(aa), qz = Math.cos(aa);
      if ([-1, 1].every((k) => clear(cx + qx * k * 5.2 - 4, cz + qz * k * 5.2 - 4, cx + qx * k * 5.2 + 4, cz + qz * k * 5.2 + 4, 0.5))) { ta = aa; break; }
    }
    const [tx, tz] = at(ta, 17), px = -Math.sin(ta), pz = Math.cos(ta);
    for (const k of [-1, 1]) {
      const x = tx + px * k * 5.2, z = tz + pz * k * 5.2, r = 4, h = 8; orr();   // (the model's size; the draw keeps the stream)
      if (!clear(x - r, z - r, x + r, z + r, 0.5)) continue;
      const y = Math.min(heightAt(x - r, z - r), heightAt(x + r, z + r), heightAt(x, z)) - 0.2, top = y + 0.2 + h;   // (the model stands 0.2 up)
      const ghost = (x0, y0, z0, x1, y1, z1, surf = 'tank') => { boxes[paint(addBox(x0, y0, z0, x1, y1, z1, KIND.LANDMARK, 0), surf)].ghost = true; };   // (all under the model)
      for (const [a, c] of [[3.85, 1.0], [3.4, 2.0], [2.8, 2.8], [2.0, 3.4], [1.0, 3.85]]) ghost(x - a, y, z - c, x + a, top, z + c);   // the shell, round within 4 cm
      for (const [sq, ty] of [[2.7, 0.37], [1.7, 0.64], [0.8, 0.89]]) ghost(x - sq, top - 0.1, z - sq, x + sq, top + ty, z + sq);   // the cone roof, in steps
      // the spiral stair (the model's treads: 26 from -20 to 160 degrees round at r + 0.55, rising the shell's height):
      // a step box under each, touching its neighbours, so it's climbed like any stair
      for (let k = 0; k < 26; k++) {
        const t = (k + 0.5) / 26, a = (-20 + 180 * t) * Math.PI / 180, sx = x + Math.cos(a) * (r + 0.55), sz = z + Math.sin(a) * (r + 0.55), sy = y + 0.2 + h * t + 0.025;
        ghost(sx - 0.28, sy - 0.3, sz - 0.28, sx + 0.28, sy, sz + 0.28, 'metal'); low.push([sx - 0.28, sz - 0.28, sx + 0.28, sz + 0.28, sy - 0.3]);
      }
      oil.tanks.push({ x, y, z, r, h });
      rects.push([x - r - 1.2, z - r - 1.2, x + r + 1.2, z + r + 1.2]);   // (its stair round the side)
    }
    const hub = oil.tanks.length ? [tx, tz] : [f.x, f.z];
    // the derricks: four corner legs stepping in as they rise, girts at each lift, a drilling floor with its doghouse, the crown block
    for (const da of [2.1, -2.1]) {
      const H = 21, A = 2.6; orr(); const jit = (orr() - 0.5) * 0.3;   // (H, A: the model's)
      let x = 0, z = 0, ok = false;
      for (const dd of [0, 0.4, -0.4, 0.8, -0.8, 1.2, -1.2]) for (const dist of [16, 20]) {
        if (ok) break;
        [x, z] = at(ta + da + jit + dd, dist);
        ok = clear(x - A - 1, z - A - 1, x + A + 1, z + A + 1, 0.8);
      }
      if (!ok) continue;
      const g = Math.max(heightAt(x - A, z - A), heightAt(x + A, z + A), heightAt(x - A, z + A), heightAt(x + A, z - A));
      addBox(x - A - 0.6, g - 1, z - A - 0.6, x + A + 0.6, g + 0.5, z + A + 0.6, KIND.LANDMARK, 0);   // the substructure's footing (drawn as a box)
      const hide = (id) => { boxes[id].ghost = true; return id; };   // the rest: colliders under the derrick model
      const lifts = 6;   // (the model's: its first girts lie at the drilling floor)
      for (let i = 0; i < lifts; i++) {
        const t0 = i / lifts, t1 = (i + 1) / lifts, y0 = g + 0.5 + (H - 0.5) * t0, y1 = g + 0.5 + (H - 0.5) * t1, hw = lerp(A, 0.55, (t0 + t1) / 2);
        for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) hide(paint(addBox(x + sx * hw - 0.16, y0, z + sz * hw - 0.16, x + sx * hw + 0.16, y1, z + sz * hw + 0.16, KIND.LANDMARK, 0), 'derrick'));
        const hg = lerp(A, 0.55, t1), w = 0.09;
        hide(paint(addBox(x - hg, y1 - 0.12, z - hg - w, x + hg, y1, z - hg + w, KIND.LANDMARK, 0), 'derrick'));
        hide(paint(addBox(x - hg, y1 - 0.12, z + hg - w, x + hg, y1, z + hg + w, KIND.LANDMARK, 0), 'derrick'));
        hide(paint(addBox(x - hg - w, y1 - 0.12, z - hg, x - hg + w, y1, z + hg, KIND.LANDMARK, 0), 'derrick'));
        hide(paint(addBox(x + hg - w, y1 - 0.12, z - hg, x + hg + w, y1, z + hg, KIND.LANDMARK, 0), 'derrick'));
      }
      hide(paint(addBox(x - A - 0.4, g + 3.6, z - A - 0.4, x + A + 0.4, g + 3.9, z + A + 0.4, KIND.LANDMARK, 0), 'metal'));   // the drilling floor
      hide(paint(addBox(x + A - 0.2, g + 3.9, z - A - 0.4, x + A + 2.4, g + 6.3, z - A + 2.2, KIND.LANDMARK, 0), 'pale'));   // the doghouse
      hide(paint(addBox(x - 0.8, g + H, z - 0.8, x + 0.8, g + H + 1.1, z + 0.8, KIND.LANDMARK, 0), 'derrick'));   // crown block
      const F = A + 0.4;
      for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) hide(paint(addBox(x + sx * (F - 0.2) - 0.18, g + 0.5, z + sz * (F - 0.2) - 0.18, x + sx * (F - 0.2) + 0.18, g + 3.6, z + sz * (F - 0.2) + 0.18, KIND.LANDMARK, 0), 'metal'));   // the substructure's posts
      // the stairs down the -X side toward +Z (the model's ten treads, 0.5 m apart): a step box under each
      for (let k = 0; k < 10; k++) {
        const t = (k + 0.5) / 10, zc = z - 0.6 + 5.0 * t, top = g + 3.9 - 3.9 * t + 0.025;
        hide(paint(addBox(x - F - 1.0, Math.min(top - 0.35, g + 0.5), zc - 0.25, x - F - 0.1, top, zc + 0.25, KIND.LANDMARK, 0), 'metal')); low.push([x - F - 1.0, zc - 0.25, x - F - 0.1, zc + 0.25, Math.min(top - 0.35, g + 0.5)]);
      }
      // (where the ground falls away past the stair's foot, a few more steps on down to it)
      for (let k = 10, top = g + 0.025 - 0.39 * 0.5; k < 16 && top > heightAt(x - F - 0.55, z - 0.6 + 0.5 * k + 0.25) + 0.1; k++, top -= 0.39) {
        const zc = z - 0.6 + 0.5 * k + 0.25;
        hide(paint(addBox(x - F - 1.0, top - 0.35, zc - 0.25, x - F - 0.1, top, zc + 0.25, KIND.LANDMARK, 0), 'metal')); low.push([x - F - 1.0, zc - 0.25, x - F - 0.1, zc + 0.25, top - 0.35]);
      }
      low.push([x - F - 1.0, z + 4.4, x - F - 0.1, z + 4.4 + 1.5 + 0.5 * 6, g]);   // (the stair's landing at its foot, however far down it reaches)
      // the V-door catwalk: from the floor's front edge down 3.9 m over 8 m to the ground, as eight steps
      for (let k = 0; k < 8; k++) {
        const top = g + 3.9 * (1 - (k + 0.5) / 8) + 0.06;
        hide(paint(addBox(x - 0.8, top - 0.3, z + F + k, x + 0.8, top, z + F + k + 1, KIND.LANDMARK, 0), 'metal')); low.push([x - 0.8, z + F + k, x + 0.8, z + F + k + (k === 7 ? 2.5 : 1), top - 0.3]);   // (and the landing at its foot)
      }
      oil.derricks.push({ x, z, y: g, h: H });
      rects.push([x - A - 1, z - A - 1, x + A + 1, z + A + 1], [x - F - 1.1, z - 1, x - F, z + 4.6], [x - 1, z + F, x + 1, z + F + 8.2]);
    }
    // pumpjacks, outside the square
    for (let k = 0, tries = 0; k < 3 && tries < 80; tries++) {
      const a = orr() * Math.PI * 2, [x, z] = at(a, 30 + orr() * 14), yaw = orr() * Math.PI * 2;
      if (heightAt(x, z) < 1 || !clear(x - 3.2, z - 3.2, x + 3.2, z + 3.2, 1) || onButte(x, z) || riverDist(x, z) * rw < 12) continue;
      const y = heightAt(x, z), c = Math.cos(yaw), sn = Math.sin(yaw);
      for (const [mz, hw, ht] of [[-2.4, 0.9, 1.6], [0, 0.75, 3.7], [2.3, 0.55, 3.8]]) {   // (along the model's z, turned by yaw as the client draws it)
        const bx = x + sn * mz, bz = z + c * mz;
        boxes[paint(addBox(bx - hw, y - 0.3, bz - hw, bx + hw, y + ht, bz + hw, KIND.LANDMARK, 0), 'metal')].ghost = true;   // (drawn and animated by the client)
      }
      oil.pumps.push({ x, y, z, yaw, ph: orr() * 6.283 });
      rects.push([x - 2.8, z - 2.8, x + 2.8, z + 2.8]);
      k++;
    }
    // the pipe network. Every path is a straight line in plan (a branch along x, the header along z) whose height
    // follows the ground: PIPE.lift over the highest ground near each point (every ~1.5 m), smoothed (pipeProfile),
    // diving under the roads it crosses; corners only where the grade changes. pts: [x, y, z] corners.
    const ground = (x, z) => heightAt(x, z) - edgeHill(x, z);   // (the ground as it ends up: easeEdge takes the edge hills off it, and the export line runs out to the edge)
    const pipeLine = (x0, z0, x1, z1, endY = null) => {
      const L = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.ceil(L / 1.5)), du = L / n;
      const at = (u) => [lerp(x0, x1, u), lerp(z0, z1, u)], ys = [], fix = [];
      for (let i = 0; i <= n; i++) {
        const [x, z] = at(i / n);
        const gy = ground(x, z), m = PIPE.r + 0.35;
        if (nearRoad(x, z, 1.2) || low.some((l) => x > l[0] - m && x < l[2] + m && z > l[1] - m && z < l[3] + m && l[4] < gy + PIPE.lift + m)) { ys.push(gy - 0.7); fix.push(true); continue; }
        let g = WATER_LEVEL + 0.2;
        for (let t = Math.max(0, i - 1) / n, t1 = Math.min(n, i + 1) / n + 1e-9; t <= t1; t += 0.5 / Math.max(L, 0.5)) { const [a, c] = at(t); g = Math.max(g, ground(a, c)); }
        ys.push(g + PIPE.lift); fix.push(false);
      }
      if (endY !== null) { ys[n] = endY; fix[n] = true; }   // meeting the header: at its height
      pipeProfile(ys, fix);
      // out from under a road it climbs at most 0.6 a metre, buried in a cutting's bank until it comes out
      for (let i = 0; i <= n; i++) if (fix[i] && !(endY !== null && i === n)) {   // (a road's points: fixed, but for the header's end)
        for (const dir of [-1, 1]) for (let j = i + dir; j >= 0 && j <= n && !fix[j]; j += dir) ys[j] = Math.min(ys[j], ys[i] + 0.6 * du * Math.abs(j - i));
      }
      const pts = [[x0, ys[0], z0]];   // a corner only where leaving it out would put the pipe 4 cm off its line
      for (let i = 1, k0 = 0; i < n; i++) {
        let keep = false;
        for (let j = k0 + 1; j <= i && !keep; j++) keep = Math.abs(lerp(ys[k0], ys[i + 1], (j - k0) / (i + 1 - k0)) - ys[j]) > 0.04;
        if (keep) { const [x, z] = at(i / n); pts.push([x, ys[i], z]); k0 = i; }
      }
      pts.push([x1, ys[n], z1]);
      return pts;
    };
    // colliders along a path: boxes round every straight stretch that's out of the ground, cut into pieces of at most
    // PIPE.piece along it (drawn by the client, which leaves a gap where a piece is gone; a sloping piece's box holds
    // its rise). Explosives break them (rocketOnly: no bullet does) and tanks drive through (crushable in vehicles.js)
    const pipeBoxes = (pts) => {
      const R = PIPE.r + 0.04;
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1], c = pts[i], ax = Math.abs(c[0] - a[0]) > 1e-6 ? 0 : Math.abs(c[2] - a[2]) > 1e-6 ? 2 : 1, len = Math.abs(c[ax] - a[ax]);
        const n = ax === 1 ? 1 : Math.max(1, Math.ceil(len / PIPE.piece)), u0 = Math.min(a[ax], c[ax]), yAt = (u) => lerp(a[1], c[1], (u - a[ax]) / (c[ax] - a[ax]));
        for (let k = 0; k < n; k++) {
          const s0 = u0 + (len * k) / n, s1 = u0 + (len * (k + 1)) / n, y0 = ax === 1 ? a[1] : yAt(s0), y1 = ax === 1 ? c[1] : yAt(s1);
          const l = [a[0] - R, Math.min(y0, y1) - R, a[2] - R], h = [a[0] + R, Math.max(y0, y1) + R, a[2] + R];
          if (ax !== 1) { l[ax] = k > 0 ? s0 : s0 - R; h[ax] = k < n - 1 ? s1 : s1 + R; }
          if (h[1] < ground((l[0] + h[0]) / 2, (l[2] + h[2]) / 2) + 0.05) continue;   // buried under a road
          const id = paint(addBox(l[0], l[1], l[2], h[0], h[1], h[2], KIND.LANDMARK, PIPE.hp), 'pipe');
          boxes[id].ghost = true; boxes[id].rocketOnly = true;
        }
        rects.push([Math.min(a[0], c[0]) - R - 0.3, Math.min(a[2], c[2]) - R - 0.3, Math.max(a[0], c[0]) + R + 0.3, Math.max(a[2], c[2]) + R + 0.3]);
      }
    };
    // the sources: each derrick's floor edge, each pumpjack's flowline, each tank's foot
    // (a derrick's and a tank's on the side facing the header, which is chosen first: a tank's from its nozzle there,
    // clear of the stair - the model's at 0.4 and 3.5 rad round, 0.7 m up)
    const pumpSrc = oil.pumps.map((pj) => { const c = Math.cos(pj.yaw), sn = Math.sin(pj.yaw); return [pj.x + c * 0.6 + sn * 2.4, pj.z - sn * 0.6 + c * 2.4]; });   // (the wellhead's tee: local (0.6, 2.4), turned by yaw as the client draws it)
    const nozzle = (t, a) => [t.x + Math.cos(a) * (t.r + 0.55), t.z + Math.sin(a) * (t.r + 0.55)];
    const sources = (hx) => [...oil.derricks.map((d) => (hx >= d.x ? [d.x + 3.6, d.z + 1.2] : [d.x - 3.6, d.z - 1.8])), ...pumpSrc, ...oil.tanks.map((t) => nozzle(t, hx >= t.x ? 0.4 : 3.5))];
    const src = [...sources(Infinity), ...sources(-Infinity)];   // (every place one might start: the header's reach)
    // the header runs along z, from 1.5 m past the farthest branch on out to the edge (the client carries it on past
    // the combat area, out of sight): toward the nearer edge at the x near the tanks whose line climbs least - round
    // a butte, not over it - and has the fewest things standing on it
    const ez0 = hub[1] >= 0 ? 1 : -1;
    let header = null, hx = 0, best = Infinity;
    for (const ez of [ez0, -ez0]) {
      const zEnd = ez * (PLAY_BOUND - 6);
      const zFar = src.reduce((m, q) => { const z = Math.round(q[1] * 2) / 2 - ez * 1.5; return ez > 0 ? Math.min(m, z) : Math.max(m, z); }, hub[1] - ez * 6);
      for (const dx of [9, 12, -9, -12, 15, -15, 18, -18, 24, -24]) {
        const x = Math.round((hub[0] + dx) * 2) / 2, pts = pipeLine(x, zFar, x, zEnd);
        let hits = 0, climb = 0;
        for (let z = Math.min(zFar, zEnd); z <= Math.max(zFar, zEnd); z += 2) if (overlaps(x - 0.5, z - 0.5, x + 0.5, z + 0.5, 0)) hits++;
        for (let i = 1; i < pts.length; i++) climb += Math.abs(pts[i][1] - pts[i - 1][1]);
        const cost = climb * 2 + hits * 4 + Math.abs(zEnd - zFar) * 0.02 + Math.abs(dx) * 0.3 + (ez === ez0 ? 0 : 3);
        if (cost < best) { best = cost; header = pts; hx = x; }
      }
    }
    const headerY = (z) => {   // its height where a branch meets it
      for (let i = 1; i < header.length; i++) {
        const a = header[i - 1], c = header[i];
        if ((z - a[2]) * (z - c[2]) <= 0) return Math.abs(c[2] - a[2]) < 1e-9 ? a[1] : lerp(a[1], c[1], (z - a[2]) / (c[2] - a[2]));
      }
      return header[0][1];
    };
    oil.pipes.push({ pts: header, cap: true });
    for (const q of sources(hx)) {
      const z = Math.round(q[1] * 2) / 2;
      if (Math.abs(q[0] - hx) < 1.5) continue;
      oil.pipes.push({ pts: pipeLine(q[0], z, hx, z, headerY(z)), tee: true });
    }
    for (const pp of oil.pipes) pipeBoxes(pp.pts);
  }
  const oilFlag = B.structures.oilField && !layout.flags ? flags.filter((f) => !f.town && !f.farm).sort((a, c) => Math.abs(a.x) - Math.abs(c.x))[0] || null : null;
  if (oilFlag) { oilFlag.oil = true; oilFlag.title = 'Oil Field'; }
  // the desert's other two landmarks on the flags still free: the radar station on the highest, the ruined fort on
  // the next (fortress below)
  if (B.structures.fort && !layout.flags) {
    const free = flags.filter((f) => !f.town && !f.farm && !f.oil).sort((a, c) => c.y - a.y);
    if (free[0]) { free[0].radar = true; free[0].title = 'Radar'; }
    if (free[1]) { free[1].fort = true; free[1].title = 'Fort'; }
  }
  for (const f of flags) {
    for (const b of layout.buildings || []) if (b.flag === f.name) placeHouse(b.x, b.z, b.w, b.d, f.y, b, b.annex);
    if (f.town) {   // (shared/gen/countryside.js) - the first the main one (map.town), the rest settlements of their own
      const ctx = genCtx(); ctx.townKind = townKinds.get(f) ?? mainKind;
      const t = buildTown(ctx, f, settlements.length);
      if (!town) town = t;
      settlements.push(t);
    }
    if (f.oil) buildOil(f);
    if (f.fort) buildFort(f);
    if (f.radar) buildRadar(f);
    // a base map's ruins (shared/gen/castle.js): the castle on its flag, the outlook's tower on its own
    const ruin = layout.castle?.flag === f.name ? 'castle' : layout.outlook?.flag === f.name ? 'outlook' : null;
    if (ruin) { const cb = castleBuilder({ addBox, boxes, heightAt, KIND, rects, seed, frames: freeFrames }); if (ruin === 'castle') cb.castle(f, layout.castle); else cb.outlook(f, layout.outlook); }
    let placed = 0, tries = 0;
    const want = layout.buildings || f.town || f.farm || f.oil || f.fort || f.radar || ruin ? 0 : 3 + Math.floor(rng() * 2);   // a farm flag's buildings are the farm's (buildFarm)
    while (placed < want && tries++ < 200) {
      const ang = rng() * Math.PI * 2, dist = 12 + rng() * 11;
      let w = 6 + 2 * Math.floor(rng() * 3), d = 6 + 2 * Math.floor(rng() * 2);
      if (rng() < 0.5) { const t = w; w = d; d = t; }
      const cx = f.x + Math.cos(ang) * dist, cz = f.z + Math.sin(ang) * dist;
      const x0 = Math.round(cx - w / 2), z0 = Math.round(cz - d / 2);
      const corners = [[x0, z0], [x0 + w, z0], [x0, z0 + d], [x0 + w, z0 + d]];
      if (corners.some(([x, z]) => Math.hypot(x - f.x, z - f.z) > 27)) continue;
      // keep capture centre open
      const nx = clamp(f.x, x0, x0 + w), nz = clamp(f.z, z0, z0 + d);
      if (Math.hypot(nx - f.x, nz - f.z) < 7) continue;
      if (overlaps(x0, z0, x0 + w, z0 + d, 3)) continue;
      if (rectNearRoad(x0, z0, x0 + w, z0 + d, 1.2)) continue;   // a street runs through every town
      // some houses grow an annex into an L or T
      let annex = null;
      if (rng() < 0.4) {
        const aw = w >= 10 && rng() < 0.4 ? 8 : 6, ox = 2 * Math.floor(rng() * ((w - aw) / 2 + 1));
        annex = { side: rng() < 0.5 ? 'n' : 's', ox, w: aw, d: 4 + 2 * Math.floor(rng() * 2) };
      }
      const fits = (ax0, az0, ax1, az1) => [[ax0, az0], [ax1, az0], [ax0, az1], [ax1, az1]].every(([x, z]) => Math.hypot(x - f.x, z - f.z) <= 29) &&
        Math.hypot(clamp(f.x, ax0, ax1) - f.x, clamp(f.z, az0, az1) - f.z) >= 7 && !overlaps(ax0, az0, ax1, az1, 3) && !rectNearRoad(ax0, az0, ax1, az1, 1.2);
      if (placeHouse(x0, z0, w, d, f.y, {}, annex, fits)) placed++;
      placed++;
    }
    if (layout.cover) {
      for (const [site, dx, dz, angle, length] of layout.cover) if (site === f.name) {
        bagWall(f.x + dx, f.z + dz, f.y, angle, 7, length, 70, rng());
      }
      continue;
    }
    // sandbag arcs, curving round the flag (inside the fort: its walls are the cover)
    for (let s = 0; s < (f.fort || ruin ? 1 : 3); s++) {
      const ang = rng() * Math.PI * 2, dist = 7 + rng() * 4, L = 3.5 + rng() * 3, R = 3.5 + rng() * 6;
      bagWall(f.x + Math.cos(ang) * dist, f.z + Math.sin(ang) * dist, f.y, ang, R, L, 70, rng());
    }
    // crates
    for (let c = 0; c < (ruin ? 0 : 7); c++) {
      const ang = rng() * Math.PI * 2, dist = f.town ? 4 + rng() * 5 : 5 + rng() * 20;
      const s = 1.05 + rng() * 0.3;
      const cx = f.x + Math.cos(ang) * dist, cz = f.z + Math.sin(ang) * dist;
      if (overlaps(cx - s / 2, cz - s / 2, cx + s / 2, cz + s / 2, 0.8)) continue;
      addBox(cx - s / 2, f.y, cz - s / 2, cx + s / 2, f.y + s, cz + s / 2, KIND.CRATE, 60);
      if (rng() < 0.35) addBox(cx - s / 2 + 0.1, f.y + s, cz - s / 2 + 0.1, cx + s / 2 - 0.1, f.y + 2 * s - 0.2, cz + s / 2 - 0.1, KIND.CRATE, 60);
      rects.push([cx - s / 2, cz - s / 2, cx + s / 2, cz + s / 2]);
    }
  }
  // ---------- Farms ----------
  // The yard: a farmhouse and a barn (a shed at some), doors to the yard. The fields: one to three plots side by
  // side along the farm's grain (the road it stands by), each a long rectangle of one crop, on land that's dry, not
  // too steep, clear of the roads, the towns, the other sites and each other. plots: { x, z, ux, uz (along the long
  // side), hx, hz (half length, half width), crop (0 ploughed, 1 young crop in rows, 2 stubble, 3 standing wheat),
  // fence (0 none, 1 part, 2 all round with two gates), farm }. Trees, bushes and props keep off them.
  const plots = [];
  const inPlot = (x, z, m = 0) => plots.some((p) => { const dx = x - p.x, dz = z - p.z; return Math.abs(dx * p.ux + dz * p.uz) < p.hx + m && Math.abs(-dx * p.uz + dz * p.ux) < p.hz + m; });
  const BARN_TINTS = [[0.5, 0.2, 0.15], [0.44, 0.36, 0.27], [0.36, 0.3, 0.24], [0.56, 0.5, 0.42]];   // red barn, weathered boards, tarred, limewash
  const chaikin = (pts) => {
    for (let it = 0; it < 2; it++) {
      const o = [pts[0]];
      for (let i = 0; i + 1 < pts.length; i++) { const [ax, az] = pts[i], [bx, bz] = pts[i + 1]; o.push([ax * 0.75 + bx * 0.25, az * 0.75 + bz * 0.25], [ax * 0.25 + bx * 0.75, az * 0.25 + bz * 0.75]); }
      o.push(pts[pts.length - 1]); pts = o;
    }
    return pts;
  };
  if (layout.castle?.barbican || layout.bollards) {   // the castle's barbican at the bridge's mainland end; bollards keeping vehicles off a footbridge
    const cb = castleBuilder({ addBox, boxes, heightAt, KIND, rects, seed, frames: freeFrames });
    if (layout.castle?.barbican) cb.barbican(layout.castle.barbican);
    if (layout.castle?.keepClear) rects.push(layout.castle.keepClear);   // (the headland kept open: no trees or props in the bailey or before its walls)
    for (const [x, z, ux, uz] of layout.bollards ?? []) cb.bollards(x, z, ux, uz, BRIDGE_HALF);
  }
  // a base map's coastal battery (layout.battery: shared/gen/battery.js): casemated guns on the clifftop, its
  // fire-control post on the edge; the client draws the guns from map.battery (drawBattery in main.js)
  let battery = null;
  const clearings = [];   // [x, z, r]: ground the trees keep off
  if (layout.battery) {
    const cb = castleBuilder({ addBox, boxes, heightAt, KIND, rects, seed, frames: freeFrames });
    battery = buildBattery({ heightAt, heights, N, CELL, HALF, rects, cb, KIND, boxes }, layout.battery);
    for (const G of [...layout.battery.casemates, layout.battery.post, layout.battery.ammo, layout.battery.flak].filter(Boolean)) clearings.push([G.x, G.z, 24]);
  }
  buildFarms(genCtx());   // (shared/gen/countryside.js)
  // ---------- The cable cars (alpine) ----------
  // One line per team, from a valley station at the foot of the mountain up to the station beside the team's mast on
  // its summit (summits above). The stations are kept-up buildings with a bull wheel housing on the line side;
  // painted steel pylons carry two haul cables over their sheaves (drawn with the power lines: cableSpans joins
  // map.powerSpans), and on them two cabins - vehicles riders can take (shared/vehicles.js, VT.GONDOLA) - shuttle up
  // and down, one on each cable. The pylons go where the cabins need them: a span whose sagging cable would bring a
  // cabin (or the cable) within reach of the ground anywhere across both tracks gets a pylon at its worst point, tall
  // enough to clear it, and its halves are checked again; a forest corridor is cleared under the line (pistes).
  // map.cableLines: { team, pts: support [x, y, z] (the cable level), cum / len (horizontal metres from the valley
  // wheel), yaw, right: [x, z] across the line, lo / hi: the station centres }.
  const cableSpans = [], cableLines = [];
  const pistes = [];   // cleared swathes (the lines' corridors, the ski piste below): trees and bushes keep off them
  if (summits.length) {
    const fits = (cx, cz) => { const x0 = cx - 4.5, z0 = cz - 4.5; return !overlaps(x0, z0, x0 + 9, z0 + 9, 0.8) && !rectNearRoad(x0, z0, x0 + 9, z0 + 9, 0.6); };
    // a station: its own building (the cable_station model: 9 m square, a stone plinth to 1 m - the floor - with a step
    // up at each door, larch walls to the eaves at 4.6, a low gable roof), its gable and platform door toward
    // (faceX, faceZ), the street door opposite. Indestructible; the colliders under the model are boxes.
    const stations = [];
    const station = (cx, cz, y, faceX, faceZ) => {
      const dx = faceX - cx, dz = faceZ - cz, yaw = Math.abs(dx) > Math.abs(dz) ? (dx > 0 ? Math.PI / 2 : -Math.PI / 2) : (dz > 0 ? 0 : Math.PI);
      const c = Math.round(Math.cos(yaw)), sn = Math.round(Math.sin(yaw));
      const L = (x0, x1, y0, y1, z0, z1, surf) => {   // a box in the station's frame (local +Z to the platform), turned to the world
        const xs = [x0 * c + z0 * sn, x1 * c + z1 * sn, x0 * c + z1 * sn, x1 * c + z0 * sn], zs = [-x0 * sn + z0 * c, -x1 * sn + z1 * c, -x0 * sn + z1 * c, -x1 * sn + z0 * c];
        const id = addBox(cx + Math.min(...xs), y + y0, cz + Math.min(...zs), cx + Math.max(...xs), y + y1, cz + Math.max(...zs), KIND.LANDMARK, 0);
        boxes[id].surface = surf; boxes[id].ghost = true;
        return id;
      };
      const S = 4.5, T = 0.4, E = 4.6, g = Math.min(heightAt(cx - S, cz - S), heightAt(cx + S, cz + S), heightAt(cx - S, cz + S), heightAt(cx + S, cz - S), y) - y - 0.3;
      L(-S, S, g, 1.0, -S, S, 'stone');                                        // the plinth: the floor at 1 m
      for (const sz of [-1, 1]) L(-1.2, 1.2, g, 0.5, sz > 0 ? S : -S - 1.4, sz > 0 ? S + 1.4 : -S, 'stone');   // the step up to each door
      for (const sx of [-1, 1]) L(sx > 0 ? S - T : -S, sx > 0 ? S : -S + T, 1.0, E, -S, S, 'station');   // the long walls
      for (const sz of [-1, 1]) {                                               // the gables, a doorway in each
        const z0 = sz > 0 ? S - T : -S, z1 = sz > 0 ? S : -S + T;
        L(-S + T, -0.8, 1.0, E, z0, z1, 'station'); L(0.8, S - T, 1.0, E, z0, z1, 'station'); L(-0.8, 0.8, 3.3, E, z0, z1, 'station');
      }
      const roof = L(-S - 0.5, S + 0.5, E, E + 0.4, -S - 0.5, S + 0.5, 'station');
      L(-2.2, 2.2, E + 0.4, E + 1.7, -S, S, 'station');                         // under the ridge
      stations.push({ x: cx, z: cz, y, yaw });
      rects.push([cx - S - 1.5, cz - S - 1.5, cx + S + 1.5, cz + S + 1.5]);
      return { x: cx, z: cz, y, top: y + 5.2, roof };
    };
    const paint = (id, surf) => { boxes[id].surface = surf; return id; };
    const LAT = [-3.1, -1.9, -0.8, 0, 0.8, 1.9, 3.1];   // across both tracks: the cabins hang 1.9 m out, 2.2 m wide
    for (const m of summits) {
      // the valley station: straight down the mountainside toward the valley's middle, just past where the floor
      // begins (or a little round it, if that spot is taken)
      const dir = Math.sign(valleyZ(m.x) - m.z) || 1;
      let edge = 30;
      while (edge < 200 * MS && !onValleyFloor(m.x, m.z + dir * edge)) edge += 2;
      let lo = null, hi = null;
      // (a rougher platform only if no level one; and only if neither fits, a wider ring of spots round the mountain's
      // foot - a second pass, so the maps that found one in the first keep it where it was)
      const wide = [[[10, 4, 16, 22, -2, 28, 34], [0, 8, -8, 16, -16, 24, -24, 32, -32]], [[40, 46, -8, 52, 58], [0, 12, -12, 24, -24, 36, -36, 48, -48, 60, -60]]];
      for (const [dds, oxs] of wide) for (const tol of [1.2, 2.4]) for (const dd of dds) for (const ox of oxs) {
        if (lo) break;
        const lx = m.x + ox, lz = m.z + dir * (edge + dd);
        if (Math.abs(lx) > PLAY_BOUND - 12 || Math.abs(lz) > PLAY_BOUND - 12 || riverDist(lx, lz) * rw < 16 || heightAt(lx, lz) < 1.2) continue;
        const L0 = Math.hypot(lx - m.x, lz - m.z), ux = (m.x - lx) / L0, uz = (m.z - lz) / L0;
        const hx = m.x - ux * 13, hz = m.z - uz * 13;
        if (!fits(lx, lz) || !fits(hx, hz)) continue;
        const ly = heightAt(lx, lz);
        // a level platform where the cabins stop, across both tracks and a step beyond (riders board from the ground)
        let flat = true;
        // (ground may fall away under a rougher one, but never rise into the cabins' path: they wait ~1.9 m up)
        for (const along of [7, 9.4, 11.5, 13.5]) for (const o of [-4.2, -1.9, 0, 1.9, 4.2]) { const d = heightAt(lx + ux * along - uz * o, lz + uz * along + ux * o) - ly; if (d > 1.2 || d < -tol) flat = false; }
        if (!flat) continue;
        lo = station(lx, lz, ly, lx + ux * 9, lz + uz * 9);
        hi = station(hx, hz, m.y, hx - ux * 9, hz - uz * 9);
      }
      if (!lo || !hi) continue;
      const L = Math.hypot(hi.x - lo.x, hi.z - lo.z), ux = (hi.x - lo.x) / L, uz = (hi.z - lo.z) / L;
      const yaw = Math.atan2(-ux, -uz), px = -uz, pz = ux;   // across the line: the crossheads
      // the bull wheel housing at each station: a post and the wheel housing over it, on the line's side
      const wheels = [lo, hi].map((st) => {
        const sgn = st === lo ? 1 : -1, wx = st.x + ux * sgn * 6.4, wz = st.z + uz * sgn * 6.4;
        boxes[paint(addBox(wx - 0.35, st.y - 0.3, wz - 0.35, wx + 0.35, st.top + 0.3, wz + 0.35, KIND.LANDMARK, 0), 'pylon')].ghost = true;   // (the cable_bullwheel model)
        const hx = Math.abs(px) * 2.6 + Math.abs(ux) * 1.4, hz = Math.abs(pz) * 2.6 + Math.abs(uz) * 1.4;
        const box = paint(addBox(wx - hx, st.top + 0.3, wz - hz, wx + hx, st.top + 1.2, wz + hz, KIND.LANDMARK, 0), 'bull');
        boxes[box].ghost = true;
        rects.push([wx - 3, wz - 3, wx + 3, wz + 3]);
        return { x: wx, z: wz, y: st.top + 1.0, box, s: 0, base: st.y };   // (a waiting cabin's floor ~1.9 m up)
      });
      const total = Math.hypot(wheels[1].x - wheels[0].x, wheels[1].z - wheels[0].z);
      wheels[1].s = total;
      const at = (sv) => [wheels[0].x + ux * sv, wheels[0].z + uz * sv];
      const groundAcross = (x, z) => { let g = -Infinity; for (const o of LAT) g = Math.max(g, heightAt(x + px * o, z + pz * o)); return g; };
      // where a span's sagging cable comes too close: the worst point and by how much (a cabin's floor hangs 4.5 m
      // under the cable; it wants 1.8 m of air beneath it, less as it comes in to the stations' platforms)
      const worst = (a, c) => {
        const span = c.s - a.s;
        let w = 0, ws = -1;
        for (let d = 1.5; d < span - 1; d += 1.5) {
          const u = d / span, sv = a.s + d, [x, z] = at(sv), y = a.y + (c.y - a.y) * u - span * CABLE.sag * 4 * u * (1 - u) + 0.17;
          const need = CABLE.hang + lerp(0.5, 1.8, smoothstep(3, 16, Math.min(sv, total - sv)));
          const v = Math.max(groundAcross(x, z), groundAcross(x + ux * 1.15, z + uz * 1.15), groundAcross(x - ux * 1.15, z - uz * 1.15)) + need - y;   // (the cabin hangs level: its whole length, on a steep span too)
          if (v > w) { w = v; ws = sv; }
        }
        return [w, ws];
      };
      // the stations' hold-down gantries, 6 m out from each wheel: the cable runs in level over the platform, so a
      // waiting cabin hangs at the riders' feet; a portal over both tracks (posts outside the cabins, the beam above
      // the hangers' grips) with its sheaves pressing the cable down
      const gantries = [[wheels[0], 6], [wheels[1], total - 6]].map(([w, sv]) => {
        const [x, z] = at(sv), y = w.y, beam = y + 0.75;
        for (const o of [-3.8, 3.8]) {
          const qx = x + px * o, qz = z + pz * o;
          boxes[paint(addBox(qx - 0.22, heightAt(qx, qz) - 0.3, qz - 0.22, qx + 0.22, beam, qz + 0.22, KIND.LANDMARK, 0), 'pylon')].ghost = true;
        }
        const ax = Math.abs(px) * 4.0 + Math.abs(pz) * 0.25, az = Math.abs(pz) * 4.0 + Math.abs(px) * 0.25;
        const box = paint(addBox(x - ax, beam, z - az, x + ax, beam + 0.4, z + az, KIND.LANDMARK, 0), 'pylon');
        boxes[box].ghost = true;   // (the cable_gantry model; its posts drawn as rods)
        rects.push([x - 4.3, z - 4.3, x + 4.3, z + 4.3]);
        return { x, z, y, s: sv, box, beam, posts: [-3.8, 3.8].map((o) => { const qx = x + px * o, qz = z + pz * o; return [qx, heightAt(qx, qz) - 0.3, qz]; }) };
      });
      const supports = [wheels[0], gantries[0]];
      const place = (a, c, depth) => {
        const span = c.s - a.s, [w, ws] = worst(a, c);
        // too close to a pylon to put another between (a cliff right beside it): raise that pylon instead - a higher
        // support only lifts the cable on both sides
        if (w > 0 && depth <= 16) {
          const near = ws - a.s < c.s - ws ? a : c;
          if (near.box === undefined && Math.abs(ws - near.s) < 8) { near.y += w + 0.3; place(a, c, depth + 1); return; }
        }
        if ((w <= 0 && span <= 120) || depth > 12 || span < 16) { supports.push(c); return; }
        const sv = w > 0 ? clamp(ws, a.s + 8, c.s - 8) : (a.s + c.s) / 2, [x, z] = at(sv), u = (sv - a.s) / span;
        let gf = -Infinity; for (const [ox, oz] of [[-1.3, -1.3], [1.3, -1.3], [-1.3, 1.3], [1.3, 1.3], [0, 0]]) gf = Math.max(gf, heightAt(x + ox, z + oz));
        const chord = a.y + (c.y - a.y) * u;
        const gAlong = Math.max(groundAcross(x, z), groundAcross(x + ux * 1.15, z + uz * 1.15), groundAcross(x - ux * 1.15, z - uz * 1.15));
        const y = Math.min(gf + 38 * peakK, Math.max(gf + 9.5, gAlong + CABLE.hang + 2.2, chord + 0.3));   // (taller pylons for taller mountains)
        const p = { x, z, y, s: sv, g: gf };
        place(a, p, depth + 1);
        place(p, c, depth + 1);
      };
      place(gantries[0], gantries[1], 0);
      supports.push(wheels[1]);
      for (const p of supports) {
        if (p.box !== undefined) continue;   // (the wheels)
        const { x, z, y } = p;
        let gmin = Infinity; for (const [ox, oz] of [[-1.3, -1.3], [1.3, -1.3], [-1.3, 1.3], [1.3, 1.3]]) gmin = Math.min(gmin, heightAt(x + ox, z + oz));
        const g = p.g, top = y - 1.0;
        addBox(x - 1.3, gmin - 1, z - 1.3, x + 1.3, g + 0.6, z + 1.3, KIND.LANDMARK, 0);   // concrete footing
        const mid = g + 0.6 + (top - g - 0.6) * 0.45;
        boxes[paint(addBox(x - 0.6, g + 0.6, z - 0.6, x + 0.6, mid, z + 0.6, KIND.LANDMARK, 0), 'pylon')].ghost = true;   // the column, stepping in as it rises (the cable_pylon model)
        boxes[paint(addBox(x - 0.42, mid, z - 0.42, x + 0.42, top, z + 0.42, KIND.LANDMARK, 0), 'pylon')].ghost = true;
        p.col = [g + 0.6, top];
        const ax = Math.abs(px) * 2.4 + Math.abs(pz) * 0.35, az = Math.abs(pz) * 2.4 + Math.abs(px) * 0.35;
        p.box = paint(addBox(x - ax, top, z - az, x + ax, top + 0.7, z + az, KIND.LANDMARK, 0), 'pylon');   // crosshead (cable_crosshead)
        boxes[p.box].ghost = true;
        for (const kk of [-1, 1]) boxes[paint(addBox(x + px * kk * 1.9 - 0.5, top + 0.7, z + pz * kk * 1.9 - 0.5, x + px * kk * 1.9 + 0.5, y, z + pz * kk * 1.9 + 0.5, KIND.LANDMARK, 0), 'bull')].ghost = true;   // sheave trains (cable_sheaves)
        rects.push([x - 1.8, z - 1.8, x + 1.8, z + 1.8]);
      }
      for (let k = 1; k < supports.length; k++) {
        const a = supports[k - 1], c = supports[k];
        cableSpans.push({ a: [a.x, a.y, a.z, yaw, CABLE.spread], b: [c.x, c.y, c.z, yaw, CABLE.spread], boxes: [a.box, c.box], cable: true });
      }
      cableLines.push({ team: m.team, pts: supports.map((q) => [q.x, q.y, q.z]), cum: supports.map((q) => q.s), len: total, yaw, right: [px, pz], lo: { x: lo.x, z: lo.z }, hi: { x: hi.x, z: hi.z, y: hi.y }, summit: m,
        // for the client's models: the pylons (column foot and top), the bull wheels, the hold-down gantries
        pylons: supports.filter((q) => q.col).map((q) => ({ x: q.x, z: q.z, y0: q.col[0], y1: q.col[1] })), wheels: wheels.map((w) => ({ x: w.x, z: w.z, base: w.base })),
        gantries: gantries.map((q) => ({ x: q.x, z: q.z, beam: q.beam, posts: q.posts })), stations: stations.splice(0) });
      pistes.push({ pts: [[wheels[0].x, wheels[0].z], [wheels[1].x, wheels[1].z]], half: 6.5, cable: true });   // the cleared corridor
    }
  }
  // ---------- The ski lodge (alpine) ----------
  // A big two-storey chalet on the summit pad beside the top station, and a piste cleared through the forest from
  // the summit down toward the valley (pistes: trees and bushes keep off it).
  const lodgeLine = summit && cableLines.find((l) => l.summit === summit);
  if (lodgeLine) {
    const lr = mulberry32((seed ^ 0x2c1b3c6d) >>> 0), hi = lodgeLine.hi;
    for (let t = 0; t < 40; t++) {
      const a = lr() * Math.PI * 2, d = 12 + lr() * 6, w = 14, dd = 10;
      const x0 = Math.round(hi.x + Math.cos(a) * d - w / 2), z0 = Math.round(hi.z + Math.sin(a) * d - dd / 2);
      if (overlaps(x0, z0, x0 + w, z0 + dd, 1.5)) continue;
      const cs = [[x0, z0], [x0 + w, z0], [x0, z0 + dd], [x0 + w, z0 + dd]].map(([x, z]) => heightAt(x, z));
      if (Math.max(...cs) - Math.min(...cs) > 2.5) continue;
      const fx = lodgeLine.lo.x - (x0 + w / 2), fz = lodgeLine.lo.z - (z0 + dd / 2);
      placeHouse(x0, z0, w, dd, summit.y, { doorWall: Math.abs(fx) > Math.abs(fz) ? (fx > 0 ? 3 : 2) : (fz > 0 ? 1 : 0), cond: 0, storeys: 2, chimney: true, roof: 'gable', lodge: true });
      buildings[buildings.length - 1].lodge = true;
      break;
    }
    // the piste: from the plateau's edge (toward the valley, angled off the cable line) down the fall line (steepest
    // descent), a 14 m swathe
    const pa = Math.atan2(lodgeLine.lo.z - summit.z, lodgeLine.lo.x - summit.x) + (lr() < 0.5 ? -0.7 : 0.7);
    let x = summit.x + Math.cos(pa) * 30, z = summit.z + Math.sin(pa) * 30;
    const P = [[summit.x + Math.cos(pa) * 14, summit.z + Math.sin(pa) * 14], [x, z]];
    for (let k = 0; k < 40; k++) {
      let bx = x, bz = z, bh = heightAt(x, z);
      for (let a = 0; a < 6.28; a += 0.4) { const nx = x + Math.cos(a) * 6, nz = z + Math.sin(a) * 6, h = heightAt(nx, nz); if (h < bh) { bh = h; bx = nx; bz = nz; } }
      if (bx === x && bz === z) break;
      x = bx; z = bz; P.push([x, z]);
      if (mountainMask(x, z) < 0.15) break;
    }
    if (P.length > 4) pistes.push({ pts: P, half: 7 });
  }
  const onPiste = (x, z, m = 0) => pistes.some((pp) => { for (let i = 1; i < pp.pts.length; i++) if (segDist(x, z, pp.pts[i - 1], pp.pts[i]) < pp.half + m) return true; return false; });
  // A track up to each team's radio mast on its summit pad (alpine), laid once the settlements, cable cars and lodge
  // stand, so it keeps clear of them: from the pad's edge, switchbacked down the mountain to the road that gives the
  // gentlest climb - often a gorge bridge's track out on a rim, else one in the valley - by a waypoint on the
  // mountain's side when the direct ways are too steep; then cut and filled like the gorge tracks (an even grade
  // from pad to road), never under the buildings, stations, cable line or bridges. A summit no way reaches within
  // SUMMIT_STEEP overall keeps its cable car alone.
  if (summits.length && !layout.roads && roadSpline) {
    const SUMMIT_SOFT = 12, SUMMIT_STEEP = 0.22, SUMMIT_GRADE = 0.15, R = 5, W = Math.round(MAP_SIZE / R) + 1;
    const lines = cableLines.map((l) => [[l.lo.x, l.lo.z], [l.hi.x, l.hi.z]]);
    const guardAt = (x, z, m) => !(rects.some((r) => x > r[0] - m && x < r[2] + m && z > r[1] - m && z < r[3] + m)
      || lines.some(([a, b]) => segDist(x, z, a, b) < 7 + m) || bridges.some((br) => segDist(x, z, br.a, br.b) < BRIDGE_HALF + 2 + m) || inPlot(x, z, m));
    const blocked = new Uint8Array(W * W);   // the router's 5 m grid: what a track must not cross (and water, and the HQ yards with their depots)
    for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) { const x = -HALF + i * R, z = -HALF + j * R; blocked[j * W + i] = guardAt(x, z, 3) && heightAt(x, z) > 0.6 && hqs.every((q) => Math.hypot(x - q.x, z - q.z) > 36) ? 0 : 1; }
    const avoid = (x, z) => blocked[Math.round((z + HALF) / R) * W + Math.round((x + HALF) / R)] === 1;
    const guard = (x, z) => (guardAt(x, z, 2) ? smoothstep(ROAD_HALF + 0.5, ROAD_HALF + 2.5, roadDist(x, z)) : 0);   // (nor the roads already laid: crossing one keeps it as it is)
    const free = gradeFree(8, bridges.length, guard);
    const network = roads.filter((r) => !r.infantry).flatMap((r) => r.pts.filter((q, i) => !r.spans?.some(([a, b]) => i >= a && i <= b)));
    for (const m of summits) {
      // where to: the road points that ask the gentlest climb as the crow flies, a few well apart
      const side = riverSide(m.x, m.z);   // (a road on the summit's side of the river: no crossing it again)
      const cands = network.filter((q) => heightAt(q[0], q[1]) > 0.3 && riverSide(q[0], q[1]) === side && !avoid(q[0], q[1]) && Math.hypot(q[0] - m.x, q[1] - m.z) > 45 && Math.hypot(q[0] - m.x, q[1] - m.z) < 200 * MS)
        .map((q) => ({ q, need: (m.y - heightAt(q[0], q[1])) / Math.hypot(q[0] - m.x, q[1] - m.z) + Math.hypot(q[0] - m.x, q[1] - m.z) / (2000 * MS) })).sort((a, b) => a.need - b.need || a.q[0] - b.q[0] || a.q[1] - b.q[1]);
      const targets = [];
      for (const { q } of cands) { if (targets.every((t) => Math.hypot(t[0] - q[0], t[1] - q[1]) > 70)) targets.push(q); if (targets.length >= 3) break; }
      let track = null, best = Infinity;
      const route = (a, ...stops) => {
        const sx = m.x + Math.cos(a) * 28, sz = m.z + Math.sin(a) * 28;
        if (avoid(sx, sz) || !guardAt(sx, sz, 2)) { return; }
        let path = [[sx, sz]];
        for (const [qx, qz] of stops) {
          const [px, pz] = path[path.length - 1], leg = contourRoute(px, pz, qx, qz, new Uint8Array(W * W), SUMMIT_SOFT, avoid);
          if (leg.length < 2) return;
          leg[leg.length - 1] = [qx, qz];
          path = path.concat(leg.slice(1));
        }
        // (no step back where the grid snapped the start)
        if (path.length > 2 && (path[1][0] - path[0][0]) * (path[2][0] - path[1][0]) + (path[1][1] - path[0][1]) * (path[2][1] - path[1][1]) < 0 && Math.hypot(path[1][0] - path[0][0], path[1][1] - path[0][1]) < 4) path.splice(1, 1);
        if (path.some(([px, pz]) => heightAt(px, pz) < 0.3)) return;
        const cuts = (t) => t.some(([px, pz], k) => k > 2 && k < t.length - 3 && !guardAt(px, pz, 0));
        let t = roadSpline(path);
        if (cuts(t)) {   // (the curve cut a corner into something: the route's own straight legs instead)
          t = [path[0]];
          for (let k = 1; k < path.length; k++) { const [ax, az] = path[k - 1], [bx, bz] = path[k], n = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) / 2)); for (let j = 1; j <= n; j++) t.push([ax + (bx - ax) * j / n, az + (bz - az) * j / n]); }
          if (cuts(t)) return;
        }
        for (let i = 0; i < t.length; i++) for (let k = t.length - 1; k >= i + 8; k--) {   // (a loop that comes back across itself: cut out, the grade evens the climb)
          if (Math.abs(t[i][0] - t[k][0]) < 3.8 && Math.abs(t[i][1] - t[k][1]) < 3.8 && Math.hypot(t[i][0] - t[k][0], t[i][1] - t[k][1]) < 3.8) { t.splice(i + 1, k - i - 1); break; }
        }
        const ground = t.map(([px, pz]) => heightAt(px, pz));
        const pg = pinGrade(t, ground, gradePins(t, ground, t.map((_, k) => k === 0 || k === t.length - 1), free));
        if (pg < best) { best = pg; track = t; }
      };
      // the pad's edge is crowded (top station, lodge, the line): leave it where it's clear, nearest the way to go
      const exits = [];
      for (let k = 0; k < 16; k++) { const a = (k / 16) * Math.PI * 2, sx = m.x + Math.cos(a) * 28, sz = m.z + Math.sin(a) * 28; if (!avoid(sx, sz) && guardAt(sx, sz, 2)) exits.push(a); }
      const toward = (x, z) => { const ta = Math.atan2(z - m.z, x - m.x), off = (a) => Math.abs(Math.atan2(Math.sin(a - ta), Math.cos(a - ta))); return [...exits].sort((a, b) => off(a) - off(b)).slice(0, 2); };
      for (const q of targets) {
        for (const a of toward(q[0], q[1])) { route(a, q); if (best <= SUMMIT_GRADE) break; }
        if (best <= SUMMIT_GRADE) break;
      }
      // round the mountain by a point on its side that lies on the way (beyond it the road is ahead, not back past it)
      for (const q of targets.slice(0, 2)) for (const rad of [70, 110]) for (let k = 0; k < 12 && best > SUMMIT_GRADE + 0.03; k++) {
        const a = (k / 12) * Math.PI * 2, wx = m.x + Math.cos(a) * rad * MS, wz = m.z + Math.sin(a) * rad * MS, wh = heightAt(wx, wz);
        if ((q[0] - wx) * Math.cos(a) + (q[1] - wz) * Math.sin(a) < 0 || Math.hypot(q[0] - wx, q[1] - wz) < 30) continue;
        if (avoid(wx, wz) || Math.abs(wx) > PLAY_BOUND - 25 || Math.abs(wz) > PLAY_BOUND - 25 || wh < heightAt(q[0], q[1]) + 5 || wh > m.y - 15) continue;
        for (const e of toward(wx, wz).slice(0, 1)) route(e, [wx, wz], q);
      }
      if (!track || best > SUMMIT_STEEP) continue;
      gradeRoads([{ pts: track, pin: track.map((_, k) => k === 0 || k === track.length - 1) }], SUMMIT_GRADE, { high: 8, relax: 12, cone: true, guard });
      roads.push({ from: 'summit', to: 'summit', pts: track, spans: [], infantry: false, track: true, bridges: [] });
      for (const pt of track) { const k = rgKey(pt[0], pt[1]); (roadGrid.get(k) || roadGrid.set(k, []).get(k)).push(pt); }
    }
  }
  // ---------- The railway (shared/vehicles.js: the armoured train runs on it) ----------
  // A line along z across the battlefield near the HQs' middle x - the front - edge to edge, picked from gentle
  // curves for the least earthworks: never through a building, a field, a flag square or an HQ's yard; its bed cut
  // and filled to RAIL.grade (roads it crosses keep their height: level crossings), carried on a deck on piers where
  // the ground falls away under it or water crosses; its track breakable boxes of RAIL.piece (explosives only). Laid
  // after everything built and routed, on its own stream; what's placed after (cover, lamps, props, trees) keeps off
  // it as off a road. y: the track's top as the ground ends up (the edge hills come off, easeEdge)
  const railways = [];
  if (layout.shape?.rail) {
    const RL = RAIL, rr = mulberry32((seed ^ 0x3c6ef372) >>> 0), mid = (hqs[0].x + hqs[1].x) / 2, Z = HALF + 4;
    const line = (cx, a, k, ph) => { const pts = []; for (let z = -Z; z <= Z + 1e-6; z += RL.step) pts.push([cx + a * Math.sin(Math.PI * k * (z + Z) / (2 * Z) + ph), z]); return pts; };
    const wet = (h) => h < 0.8;
    // its profile: wet runs bridged across level between their banks, then held to the grade (both envelopes, their
    // middle, eased); the roads it crosses are graded to it (level crossings)
    const profile = (pts) => {
      const n = pts.length, g = pts.map(([x, z]) => heightAt(x, z) - edgeHill(x, z)), e = g.slice(), pin = pts.map(() => false);   // (the ground as it ends up: the edge hills come off it)
      for (let i = 0; i < n; i++) if (wet(g[i])) {   // (across water: the banks' line, a little over them)
        let j = i; while (j + 1 < n && wet(g[j + 1])) j++;
        const a = g[Math.max(0, i - 1)], b = g[Math.min(n - 1, j + 1)];
        for (let k = i; k <= j; k++) e[k] = Math.max(1.5, lerp(a, b, (k - i + 1) / (j - i + 2))) + 0.5;
        i = j;
      }
      const st = RL.step * RL.grade, lo = e.slice(), hi = e.slice();
      for (let i = 1; i < n; i++) if (!pin[i]) { lo[i] = Math.min(lo[i], lo[i - 1] + st); hi[i] = Math.max(hi[i], hi[i - 1] - st); }
      for (let i = n - 2; i >= 0; i--) if (!pin[i]) { lo[i] = Math.min(lo[i], lo[i + 1] + st); hi[i] = Math.max(hi[i], hi[i + 1] - st); }
      const prof = lo.map((h, i) => (h + hi[i]) / 2);
      for (let pass = 0; pass < 40; pass++) for (let i = 1; i < n - 1; i++) if (!pin[i]) prof[i] = (prof[i - 1] + prof[i] * 2 + prof[i + 1]) / 4;
      return { g, prof };
    };
    let best = null;
    for (let t = 0; t < RL.tries; t++) {
      const k = rr() < 0.6 ? 1 : 2, w = Math.PI * k / (2 * Z), amax = Math.min(RL.wander * MS, 1 / (RL.radius * w * w));
      const cx = mid + (rr() * 2 - 1) * RL.off * MS, a = (rr() * 2 - 1) * amax, ph = rr() * Math.PI * 2, pts = line(cx, a, k, ph);
      { let x0 = Infinity, x1 = -Infinity; for (const [x, z] of pts) if (Math.abs(z) < PLAY_BOUND) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); } if (x1 - x0 < RL.swing * MS) continue; }   // (a gentle curve, never dead straight)
      if (pts.some(([x, z]) => Math.abs(z) < PLAY_BOUND && (hqs.some((h) => Math.hypot(x - h.x, z - h.z) < RL.hq * MS) || sites.some((st) => Math.hypot(x - st.x, z - st.z) < st.inner + RL.clear)
        || overlaps(x - RL.half, z - RL.half, x + RL.half, z + RL.half, 1.5) || inPlot(x, z, 2) || bridges.some((br) => segDist(x, z, br.a, br.b) < BRIDGE_HALF + RL.half + 1)))) continue;
      const { g, prof } = profile(pts);
      let cost = 0;
      let worst = 0;
      for (let i = 0; i < pts.length; i++) { const d = prof[i] - g[i]; cost += d > RL.bridge ? 2.5 + d * 0.3 : Math.abs(d); if (!wet(g[i])) worst = Math.max(worst, Math.abs(d)); }
      cost += worst * worst * 2;   // (a deep cutting or a tall bank: it's battlefield too)
      let bridged = 0, cut = 0;
      for (let i = 0; i < pts.length; i++) { const d = prof[i] - g[i]; if (d > RL.bridge || wet(g[i])) bridged++; else cut = Math.max(cut, -d); }
      if (bridged > pts.length * RL.span || cut > RL.cut) continue;   // (through a butte, or over a valley on piers: no line here)
      if (!best || cost < best.cost) best = { cost, pts, g, prof };
    }
    if (best) {
      const { pts, g, prof } = best, n = pts.length, over = pts.map((_, i) => prof[i] - g[i] > RL.bridge || wet(g[i]));
      const deck = over.map((o, i) => (o ? true : over[i - 1] || over[i + 1] ? 2 : false));   // (true: on the deck; 2: where it reaches onto a bank)
      // the bed: cut and filled toward the profile (not under the deck: piers stand there), the banks blended back;
      // the flag squares, water and what's built keep their ground (gradeFree; the roads it crosses: level crossings)
      const guard = (x, z) => (overlaps(x, z, x, z, 2) ? 0 : 1);   // (what's built keeps its ground; a road it crosses ramps to it)
      // (the roads' rule keeps 22-32 m off a river or lake whichever way it would move the ground - so as never to dam
      // one - which had left the bed uncut wherever the line ran near water, the track sunk up to 6 m in the land: a
      // cutting can't dam anything, so the bed is cut anywhere, never below the waterline, and filled by the roads' rule)
      const roads = gradeFree(0, bridges.length, guard), siteW = (x, z) => sites.reduce((w, st) => Math.min(w, smoothstep(st.inner - 4, st.inner, Math.hypot(x - st.x, z - st.z))), 1);
      // (and filled the same way: the roads' rule refused any fill within 22-32 m of water or on ground under 2 m, and had
      // left the track up to 4 m in the air beside an oasis or a river with nothing under it - an embankment along a
      // shore dams nothing: only ground in the water, wet(), is never raised; the crossing itself is on the deck)
      const free = (x, z, h, to) => siteW(x, z) * guard(x, z) * (to < h ? smoothstep(0.85, 1.1, to) : smoothstep(0.8, 0.95, h));   // (a cut kept over the waterline, wet(): 0.8)
      const weight = new Float32Array(N * N), target = new Float32Array(N * N), near = new Float32Array(N * N).fill(1e9);
      for (let i = 0; i < n; i++) {
        if (deck[i] === true) continue;   // (where the deck reaches onto a bank, the bank is cut to it too)
        const [px, pz] = pts[i], shift = Math.abs(g[i] - prof[i]);
        if (shift < 0.05) continue;
        const core = RL.half + 1.2, reach = core + 2 + shift * 2.4;
        const i0 = Math.max(0, Math.floor((px - reach + HALF) / CELL)), i1 = Math.min(MAP_RES, Math.ceil((px + reach + HALF) / CELL));
        const j0 = Math.max(0, Math.floor((pz - reach + HALF) / CELL)), j1 = Math.min(MAP_RES, Math.ceil((pz + reach + HALF) / CELL));
        // (each cell to its nearest point's profile, the edge hills as they stand at the cell itself - graded with them on,
        // they come off with the rest: a neighbouring point's hill, 1.7 m higher a step out on the steep edge, had left the
        // bed up to 4 m over the track by the combat line)
        for (let j = j0; j <= j1; j++) for (let q = i0; q <= i1; q++) {
          const cx = -HALF + q * CELL, cz = -HALF + j * CELL, d = Math.hypot(cx - px, cz - pz), wv = smoothstep(reach, core, d), o = j * N + q;
          if (wv > weight[o]) weight[o] = wv;
          if (wv > 0 && d < near[o]) { near[o] = d; target[o] = prof[i] + edgeHill(cx, cz); }
        }
      }
      // (never filled up past the deck's underside beside a crossing: a bank point's fill reaches a few cells out, and
      // had raised the ground by a river's bank over the rails on the deck next to it)
      const cap = new Float32Array(N * N).fill(1e9);
      for (let i = 0; i < n; i++) {
        if (deck[i] !== true) continue;
        const [px, pz] = pts[i], r = RL.half + 1.2;
        for (let j = Math.max(0, Math.floor((pz - r + HALF) / CELL)); j <= Math.min(MAP_RES, Math.ceil((pz + r + HALF) / CELL)); j++)
          for (let q = Math.max(0, Math.floor((px - r + HALF) / CELL)); q <= Math.min(MAP_RES, Math.ceil((px + r + HALF) / CELL)); q++) {
            const cx = -HALF + q * CELL, cz = -HALF + j * CELL, o = j * N + q;
            if (Math.hypot(cx - px, cz - pz) < r) cap[o] = Math.min(cap[o], prof[i] + edgeHill(cx, cz) - 0.9);
          }
      }
      for (let j = 0; j < N; j++) for (let q = 0; q < N; q++) {
        const o = j * N + q;
        if (weight[o] > 0) { const was = heights[o]; heights[o] = lerp(was, target[o], weight[o] * free(-HALF + q * CELL, -HALF + j * CELL, was, target[o])); if (heights[o] > was) heights[o] = Math.min(heights[o], Math.max(was, cap[o])); }
      }
      // the track's height: its bed as graded, or its deck; then the deck and its piers, and the breakable pieces
      const ys = prof.slice();   // (on its profile: where the bed couldn't be graded right up to it - by a flag square, a road, a bank - the ballast takes up the difference)
      // and where the ground was kept over it (beside a road, a prop, the waterline), the track lifted clear of it, eased
      // in and out over a few steps: never buried in the land
      { const up = pts.map(([x, z], i) => {
          if (deck[i] === true || Math.abs(z) > HALF - RL.half) return 0;   // (past the square's edge: the skirt's ground, not this)
          let o = 0;
          for (const k of [-RL.half, -RL.half / 2, 0, RL.half / 2, RL.half]) o = Math.max(o, heightAt(x + k, z) - edgeHill(x + k, z) - prof[i] + 0.04);
          return o;
        });
        // (eased out at 1% either side - a lift's few tenths of a metre over 20-30 m - so the grade the train rides stays
        // within a point of RAIL.grade: lifted over a step or two, it had kinked the line by 5%)
        const lift = up.slice(), st = RL.step * 0.01;
        for (let i = 1; i < n; i++) lift[i] = Math.max(lift[i], lift[i - 1] - st);
        for (let i = n - 2; i >= 0; i--) lift[i] = Math.max(lift[i], lift[i + 1] - st);
        for (let i = 0; i < n; i++) ys[i] += lift[i]; }
      // and where the ground as graded still falls away under it (kept by a flag square or what's built, or the shore's
      // ground under the waterline), carried on the deck too: never rails in the air with nothing under them
      { const low = pts.map(([x, z], i) => {
          if (deck[i] === true || Math.abs(z) > HALF - RL.half) return false;
          const gs = [-RL.half, 0, RL.half].map((k) => heightAt(x + k, z) - edgeHill(x + k, z));
          return ys[i] - Math.max(...gs) > RAIL.under || ys[i] - gs[1] > RAIL.under * 1.6;
        });
        for (let i = 0; i < n; i++) if (low[i]) deck[i] = true;
        for (let i = 0; i < n; i++) if (deck[i] !== true && (deck[i - 1] === true || deck[i + 1] === true)) deck[i] = 2; }
      const pieces = [], P = Math.round(RL.piece / RL.step);
      for (let i = 0; i < n - 1; i++) if (deck[i] === true && deck[i + 1]) {   // the deck: a slab a step long, piers every 6 steps
        const [ax, az] = pts[i], [bx, bz] = pts[i + 1], yf = Math.min(ys[i], ys[i + 1]), y = yf + edgeHill(ax, az);   // (built where the edge hills still stand; set to the rails once they're off, railSeat)
        const slab = boxes[addBox(Math.min(ax, bx) - RL.half - 0.6, y - 0.9, Math.min(az, bz) - 0.05, Math.max(ax, bx) + RL.half + 0.6, y - 0.12, Math.max(az, bz) + 0.05, KIND.LANDMARK, 0)];
        slab.surface = 'concrete'; railSeat.set(slab, { y0: yf - 0.9, y1: yf - 0.12 });
        if (i % 6 === 0) { const gy = heightAt(ax, az) - 0.6; if (gy < y - 1.4) { const pier = boxes[addBox(ax - 0.8, gy, az - 0.8, ax + 0.8, y - 0.9, az + 0.8, KIND.LANDMARK, 0)]; pier.surface = 'concrete'; railSeat.set(pier, { at: [ax, az], y1: yf - 0.9 }); } }
      }
      for (let i = 0; i + 1 < n; i += P) {   // (its track in pieces: explosives cut it, an engineer mends it)
        const j = Math.min(n - 1, i + P), xs = pts.slice(i, j + 1).map((q) => q[0]), zs = pts.slice(i, j + 1).map((q) => q[1]), yy = ys.slice(i, j + 1).map((y, k) => y + edgeHill(xs[k], zs[k]));
        const id = addBox(Math.min(...xs) - RL.half, Math.min(...yy) - 0.6, Math.min(...zs), Math.max(...xs) + RL.half, Math.max(...yy) + 0.02, Math.max(...zs), KIND.LANDMARK, RL.hp);
        Object.assign(boxes[id], { ghost: true, rocketOnly: true, surface: 'stone' });
        railSeat.set(boxes[id], { y0: Math.min(...ys.slice(i, j + 1)) - 0.6, y1: Math.max(...ys.slice(i, j + 1)) + 0.02 });
        pieces.push(id);
      }
      railways.push({ pts: pts.map(([x, z], i) => [x, ys[i], z]), deck: deck.map((d) => (d ? 1 : 0)), pieces });
      for (const pt of pts) if (Math.abs(pt[1]) < HALF) { const kk = rgKey(pt[0], pt[1]); (roadGrid.get(kk) || roadGrid.set(kk, []).get(kk)).push(pt); }   // (what's placed after keeps off it as off a road)
      rects.push(...pts.filter((_, i) => i % 3 === 0).map(([x, z]) => [x - RL.half - 0.5, z - 2, x + RL.half + 0.5, z + 2]));
    }
  }
  // HQ cover
  for (const h of hqs) {
    for (let s = 0; s < 4; s++) {
      const ang = (s / 4) * Math.PI * 2 + 0.4, dist = 12;
      bagWall(h.x + Math.cos(ang) * dist, h.z + Math.sin(ang) * dist, h.y, ang, 9, 4.5, 0, (s + 1) * 0.173, true);
    }
  }

  // Lamp posts in each town (lit at night)
  const lamps = [];
  for (const f of flags) {
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * Math.PI * 2 + rng() * 0.8, d = 8.5 + rng() * 3;
      const x = f.x + Math.cos(a) * d, z = f.z + Math.sin(a) * d;
      if (roadDist(x, z) < layout.roadClearance || overlaps(x - 0.3, z - 0.3, x + 0.3, z + 0.3, 0.6)) continue;
      lamps.push({ kind: 'post', x, y: f.y, z, ax: 0, az: 1, boxId: addBox(x - 0.07, f.y, z - 0.07, x + 0.07, f.y + 4.2, z + 0.07, KIND.TRUNK, 0) });
      rects.push([x - 0.3, z - 0.3, x + 0.3, z + 0.3]);
    }
  }
  for (const [x, z] of settlements.flatMap((t) => t.lamps || [])) {   // the towns' lanes
    const y = heightAt(x, z);
    if (pavedDist(x, z) < 0.25 || overlaps(x - 0.3, z - 0.3, x + 0.3, z + 0.3, 1.6) || lamps.some((l) => Math.hypot(l.x - x, l.z - z) < 8)) continue;
    lamps.push({ kind: 'post', x, y, z, ax: 0, az: 1, boxId: addBox(x - 0.07, y, z - 0.07, x + 0.07, y + 4.2, z + 0.07, KIND.TRUNK, 0) });
    rects.push([x - 0.3, z - 0.3, x + 0.3, z + 0.3]);
  }
  // street lights on the roads into every town and HQ, alternating sides, the arm reaching out over the road
  {
    const towns = [...flags, ...hqs];
    for (const r of roads) {
      if (r.infantry || r.ring) continue;
      const P = r.pts, onBridge = (i) => r.spans.some(([a, b]) => i >= a - 3 && i <= b + 3);
      for (const end of [0, P.length - 1]) {
        let run = 0, next = 16, side = (lamps.length % 2) ? 1 : -1;
        for (let k = 1; k < P.length && next <= 52; k++) {
          const i = end ? P.length - 1 - k : k, j = end ? i + 1 : i - 1;
          run += Math.hypot(P[i][0] - P[j][0], P[i][1] - P[j][1]);
          if (run < next) continue;
          next += 15; side = -side;
          if (onBridge(i)) continue;
          const tx = P[Math.min(P.length - 1, i + 1)][0] - P[Math.max(0, i - 1)][0], tz = P[Math.min(P.length - 1, i + 1)][1] - P[Math.max(0, i - 1)][1], tl = Math.hypot(tx, tz) || 1;
          const nx = -tz / tl * side, nz = tx / tl * side, off = ROAD_HALF + 1.1 + (layout.roadClearance ? 1.2 : 0);
          const x = P[i][0] + nx * off, z = P[i][1] + nz * off, y = heightAt(x, z);
          if (y < 0.3 || roadDist(x, z) < ROAD_HALF + 0.7 || overlaps(x - 0.3, z - 0.3, x + 0.3, z + 0.3, 0.4)) continue;
          if (!towns.some((t) => Math.hypot(t.x - x, t.z - z) < 80) || lamps.some((l) => Math.hypot(l.x - x, l.z - z) < 9)) continue;
          lamps.push({ kind: 'street', x, y, z, ax: -nx, az: -nz, boxId: addBox(x - 0.08, y, z - 0.08, x + 0.08, y + 5.4, z + 0.08, KIND.TRUNK, 0) });
          rects.push([x - 0.3, z - 0.3, x + 0.3, z + 0.3]);
        }
      }
    }
    // houses: a lamp on the wall beside the front door, and a light hanging in most rooms. Each hangs off a block
    // (the wall, the ceiling) and goes when that does.
    const holder = (ids, x, y, z) => ids.find((id) => { const b = boxes[id]; return x >= b.min[0] - 0.01 && x <= b.max[0] + 0.01 && y >= b.min[1] - 0.01 && y <= b.max[1] + 0.01 && z >= b.min[2] - 0.01 && z <= b.max[2] + 0.01; });
    for (const b of buildings) {
      if (b.cond === 2) continue;
      const hb = mulberry32(((seed ^ 0x1b873593) + b.id * 2246822519) >>> 0);
      const door = b.doorSpans?.[0];
      if (door) {
        const [wi, a0, a1] = door, along = a1 + 0.35, yy = b.y0 + 2.35;
        const out = wi === 0 ? [0, -1] : wi === 1 ? [0, 1] : wi === 2 ? [-1, 0] : [1, 0];
        const face = wi === 0 ? b.z0 : wi === 1 ? b.z1 : wi === 2 ? b.x0 : b.x1;
        const [x, z] = wi < 2 ? [along, face] : [face, along];
        const id = holder(b.wallIds, x - out[0] * 0.2, yy, z - out[1] * 0.2);
        if (id !== undefined) lamps.push({ kind: 'wall', x: x + out[0] * 0.14, y: yy, z: z + out[1] * 0.14, ax: out[0], az: out[1], boxId: id });
      }
      for (const r of b.rooms) {   // every room its light, as bright and far-reaching as the room is big (area: size)
        hb();
        const s = r.floor, cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2;
        const ceil = b.y0 + 3.2 * (s + 1), id = holder(s === b.storeys - 1 ? b.roofIds : b.slabIds, cx, ceil + 0.1, cz);
        if (id !== undefined) lamps.push({ kind: 'room', x: cx, y: ceil - 0.6, z: cz, ax: 0, az: 0, boxId: id, size: (r.x1 - r.x0) * (r.z1 - r.z0) });
      }
    }
  }
  // flagpoles are solid (drawn by the client): concrete plinth (its footing runs 3 m down, so craters can't undercut
  // it) you can step onto, and the pole itself
  for (const f of flags) {
    f.baseId = addBox(f.x - 0.72, f.y - 3, f.z - 0.72, f.x + 0.72, f.y + 0.5, f.z + 0.72, KIND.POLE, 0);
    f.poleId = addBox(f.x - 0.08, f.y + 0.5, f.z - 0.08, f.x + 0.08, f.y + 8.6, f.z + 0.08, KIND.POLE, 0);
  }

  // Ammo crates: two at every flag, two at each HQ (own RNG so the rest of the layout is unchanged).
  // Indestructible, low cover; standing next to one resupplies (see stepPlayer).
  const ammo = [];
  const arng = mulberry32((seed ^ 0x5bd1e995) >>> 0);
  const placeAmmo = (cx, cz, y, dMin, dMax) => {
    for (let tries = 0; tries < 40; tries++) {
      const a = arng() * Math.PI * 2, d = dMin + arng() * (dMax - dMin);
      const x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
      const along = arng() < 0.5, hx = along ? 0.5 : 0.3, hz = along ? 0.3 : 0.5;
      if (roadDist(x, z) < layout.roadClearance || overlaps(x - hx, z - hz, x + hx, z + hz, 1.2)) continue;
      ammo.push({ x, y, z, boxId: addBox(x - hx, y, z - hz, x + hx, y + 0.55, z + hz, KIND.AMMO, 0) });
      rects.push([x - hx, z - hz, x + hx, z + hz]);
      return;
    }
  };
  for (const f of flags) for (let k = 0; k < 2; k++) placeAmmo(f.x, f.z, f.y, 5, 11);
  for (const h of hqs) for (let k = 0; k < 2; k++) placeAmmo(h.x, h.z, h.y, 5, 10);

  // Vehicle depots at each HQ: tank, 2 jeeps, helicopter (local offsets mirrored per team)
  const vehicleSpawns = [];
  const depot = [[12, 15, 0], [13, -14, 1], [6, -19, 1], [-8, 17, 2]];
  hqs.forEach((h, team) => {
    const sgn = team === 0 ? 1 : -1;
    for (const [ox, oz, type] of depot) {
      const x = h.x + ox * sgn, z = h.z + oz;
      vehicleSpawns.push({ team, type, x, z, yaw: team === 0 ? -Math.PI / 2 : Math.PI / 2 });
      rects.push([x - 4, z - 4, x + 4, z + 4]);
    }
  });
  // Bigger levels: a second tank and a third jeep in each depot, and a jeep parked out by a building in each team's
  // half, so the longer ground can be covered (own RNG; nothing on a standard 400 m level changes)
  const vehRoom = (x, z, hx, hz, slope = 0.8) => {   // room for a vehicle: inside the bounds, level, dry, clear of blocks, roads, fields and other vehicles
    if (Math.abs(x) > PLAY_BOUND - 10 || Math.abs(z) > PLAY_BOUND - 10 || inPlot(x, z, 3)) return false;
    if (vehicleSpawns.some((sp) => Math.hypot(sp.x - x, sp.z - z) < 9) || overlaps(x - hx, z - hz, x + hx, z + hz, 0.5)) return false;
    let lo = Infinity, hi = -Infinity;
    for (const ox of [-hx, 0, hx]) for (const oz of [-hz, 0, hz]) { const y = heightAt(x + ox, z + oz); lo = Math.min(lo, y); hi = Math.max(hi, y); }
    if (hi - lo > slope || lo < 1 || riverDist(x, z) * rw < 6) return false;
    return !boxes.some((b) => b.min[0] < x + hx + 1 && b.max[0] > x - hx - 1 && b.min[2] < z + hz + 1 && b.max[2] > z - hz - 1 && b.max[1] > lo + 0.1);
  };
  if (MS > 1) {
    const vr = mulberry32((seed ^ 0x2c1b3c6d) >>> 0);
    hqs.forEach((h, team) => {
      const sgn = team === 0 ? 1 : -1;
      // round the HQ inside its levelled yard, the depot's own slots first
      for (const [type, slots] of [[0, [[-14, -13], [17, 3], [-17, -2], [2, 19], [-3, -19]]], [1, [[17, -5], [-12, 16], [18, 9], [-17, 6], [-10, -17]]]]) {
        const ring = [];   // (else anywhere round the yard, 15-20 m out)
        for (const r of [17, 20, 15]) for (let k = 0; k < 18; k++) ring.push([Math.cos(k * 0.349 + 0.17) * r, Math.sin(k * 0.349 + 0.17) * r]);
        for (const r of [22, 25, 12, 28]) for (let k = 0; k < 36; k++) ring.push([Math.cos(k * 0.1745) * r, Math.sin(k * 0.1745) * r]);   // (only where the yard has no room above: a yard against a mountainside)
        for (const [ox, oz] of [...slots, ...ring]) {
          const x = h.x + ox * sgn, z = h.z + oz;
          if (!vehRoom(x, z, 3.2, 3.2) || roadDist(x, z) < 3) continue;
          vehicleSpawns.push({ team, type, x, z, yaw: team === 0 ? -Math.PI / 2 : Math.PI / 2 });
          rects.push([x - 4, z - 4, x + 4, z + 4]);
          break;
        }
      }
    });
    const span = Math.hypot(hqs[1].x - hqs[0].x, hqs[1].z - hqs[0].z);
    hqs.forEach((h, team) => {
      const foe = hqs[1 - team];
      // a building in its own half, well out from the HQ: the nearest to 40% of the way across, so the jeep is a
      // forward one
      const cands = buildings.filter((b) => {
        const cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2, d = Math.hypot(cx - h.x, cz - h.z);
        return d > 80 * MS && d < Math.hypot(cx - foe.x, cz - foe.z) && !b.collapsed
          && !flags.some((f) => f.foot && Math.hypot(cx - f.x, cz - f.z) < f.outer + 30);   // (a foot-only flag's ground is for infantry)
      }).map((b) => ({ b, k: Math.abs(Math.hypot((b.x0 + b.x1) / 2 - h.x, (b.z0 + b.z1) / 2 - h.z) - span * 0.4) + vr() * 12 })).sort((a, c) => a.k - c.k);
      for (const { b } of cands) {
        const cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2;
        // beside one of its walls, parked along it (yaw: 0 faces -z, -PI/2 faces +x)
        const sides = [[cx, b.z0 - 3.6, Math.PI / 2], [cx, b.z1 + 3.6, -Math.PI / 2], [b.x0 - 3.6, cz, 0], [b.x1 + 3.6, cz, Math.PI]];
        const off = Math.floor(vr() * 4);
        let put = null;
        for (let k = 0; k < 4 && !put; k++) {
          const [x, z, yaw] = sides[(k + off) % 4], along = yaw === 0 || yaw === Math.PI;
          if (vehRoom(x, z, along ? 1.3 : 2.6, along ? 2.6 : 1.3)) put = { x, z, yaw };
        }
        if (!put) continue;
        vehicleSpawns.push({ team, type: 1, x: put.x, z: put.z, yaw: put.yaw, field: true });
        rects.push([put.x - 3, put.z - 3, put.x + 3, put.z + 3]);
        break;
      }
    });
  }
  // A jeep at every flag (FLAG_JEEP): one with none within `near` m of it gets one parked just outside its ground - the
  // first free spot on rings from `from` m past its outer edge out to `to`, round from the side facing the nearer HQ,
  // facing out from the flag - built for the side whose HQ is nearer (anyone may take it), with no depot pad (field).
  // Where there's no such room (steep or crowded ground), a second try nearer in and further out, on a road or a rougher slope
  for (const f of flags) {
    if (layout.outlook?.flag === f.name) continue;   // (a base map's outlook on its sea stack: on foot or by boat)
    if (vehicleSpawns.some((sp) => sp.type === 1 && Math.hypot(sp.x - f.x, sp.z - f.z) < f.outer + FLAG_JEEP.near)) continue;
    const team = Math.hypot(hqs[0].x - f.x, hqs[0].z - f.z) <= Math.hypot(hqs[1].x - f.x, hqs[1].z - f.z) ? 0 : 1, a0 = Math.atan2(hqs[team].z - f.z, hqs[team].x - f.x);
    let put = null;
    for (const [r0, r1, slope, road] of [[f.outer + FLAG_JEEP.from, f.outer + FLAG_JEEP.to, 0.8, 3], [f.inner, f.outer + FLAG_JEEP.far, FLAG_JEEP.slope, 0]])
      for (let r = r0; r <= r1 && !put; r += 4) {
        const n = Math.ceil(2 * Math.PI * r / 5);
        for (let k = 0; k < n && !put; k++) {
          const a = a0 + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 2 * Math.PI / n, x = f.x + Math.cos(a) * r, z = f.z + Math.sin(a) * r;
          if (vehRoom(x, z, 2.6, 2.6, slope) && roadDist(x, z) >= road) put = { x, z, yaw: Math.atan2(-Math.cos(a), -Math.sin(a)) };
        }
      }
    if (!put) continue;
    vehicleSpawns.push({ team, type: 1, x: put.x, z: put.z, yaw: put.yaw, field: true, flag: true });
    rects.push([put.x - 3, put.z - 3, put.x + 3, put.z + 3]);
  }
  // the archipelago's boats (type 4: VT.BOAT): timber jetties out into water deep enough to float them, boats moored
  // at their ends, bows to the sea. Each team's home island gets one with a boat either side of its end, facing the
  // battle; then each team gets two more with one boat each, spread round its half: on the main island's coast facing
  // its home, and on the islet nearest the middle in its half, facing the main island (at least 70 m from any other
  // jetty). A jetty runs along x or z (its deck is boxes) from the beach, where there's room. Own stream.
  const jetties = [];
  // a jetty: its deck along ax / az from (sx, sz) to (ex, ez), boats moored at its end on `sides` (-1 / 1, or [side, team])
  const DECK = 0.75, JW = 1.1;
  const buildJetty = (best, team, sides) => {
    const { sx, sz, ex, ez, ax, az, L } = best, px = -az, pz = ax;
    // the deck in 2 m lengths (timber floor boxes), on pairs of posts down to the bottom, a bollard at each berth
    const jt = { team, a: [sx, sz], b: [ex, ez], deck: [], posts: [] };
    for (let u = 0; u < L; u += 2) {
      const u1 = Math.min(L, u + 2), cx = sx + ax * (u + u1) / 2, cz = sz + az * (u + u1) / 2, hl = (u1 - u) / 2;
      const id = addBox(cx - (ax ? hl : JW), DECK - 0.18, cz - (az ? hl : JW), cx + (ax ? hl : JW), DECK, cz + (az ? hl : JW), KIND.FLOOR, 0);
      boxes[id].surface = 'wood'; jt.deck.push(id);
      if (u % 4 === 0) for (const sd of [-1, 1]) {
        const qx = cx + px * sd * (JW - 0.15), qz = cz + pz * sd * (JW - 0.15), g = heightAt(qx, qz);
        if (g < DECK - 0.3) { const pid = addBox(qx - 0.13, g - 0.4, qz - 0.13, qx + 0.13, DECK - 0.18, qz + 0.13, KIND.LANDMARK, 0); boxes[pid].surface = 'post'; jt.posts.push(pid); }
      }
    }
    for (const s of sides) {
      const [sd, tm] = Array.isArray(s) ? s : [s, team];
      const qx = ex - ax * 1.5 + px * sd * (JW - 0.2), qz = ez - az * 1.5 + pz * sd * (JW - 0.2);
      const bid = addBox(qx - 0.12, DECK, qz - 0.12, qx + 0.12, DECK + 0.45, qz + 0.12, KIND.LANDMARK, 0); boxes[bid].surface = 'post';
      vehicleSpawns.push({ team: tm, type: 4, x: ex + px * sd * 2.7 - ax * 3, z: ez + pz * sd * 2.7 - az * 3, yaw: Math.atan2(-ax, -az), field: true });   // (field: no depot pad)
    }
    rects.push([best.x0 - 1, best.z0 - 1, best.x1 + 1, best.z1 + 1]);
    jetties.push(jt);
  };
  if (IS) {
    const jr = mulberry32((seed ^ 0x4f1bbcdc) >>> 0);
    // a jetty on island o for the team: the best spot round its coast by face(ca, sa) (+ a little chance), boats on
    // `sides` of its end
    const placeJetty = (o, team, sides, face, where = () => true, gap = 70 * MS) => {
      let best = null, bs = -Infinity;
      for (let k = 0; k < 72; k++) {
        const a = k * Math.PI / 36 + jr() * 0.04, ca = Math.cos(a), sa = Math.sin(a);
        let d = o.r * 0.3;
        while (d < o.r * 1.8 && heightAt(o.x + ca * d, o.z + sa * d) > 0.7) d += 1;   // to the beach
        const sx0 = o.x + ca * (d - 2), sz0 = o.z + sa * (d - 2);
        const [ax, az] = Math.abs(ca) > Math.abs(sa) ? [Math.sign(ca), 0] : [0, Math.sign(sa)];   // the jetty's axis: the nearer of x or z
        let L = 4;
        while (L < 34 && heightAt(sx0 + ax * L, sz0 + az * L) > -2.4) L += 1;
        if (L >= 34 || L < 8) continue;
        const ex = sx0 + ax * L, ez = sz0 + az * L, px = -az, pz = ax;
        // the berths: afloat along the boat's whole length, inside the bounds
        let ok = true;
        for (const sd of sides) for (const t of [-4.2, -0.5, 3.2]) { const bx = ex + px * sd * 2.7 + ax * (t - 3), bz = ez + pz * sd * 2.7 + az * (t - 3); if (heightAt(bx, bz) > -1.0 || Math.abs(bx) > PLAY_BOUND - 6 || Math.abs(bz) > PLAY_BOUND - 6) ok = false; }
        if (!ok || roadDist(sx0, sz0) < 8 || roadDist(ex, ez) < 14 || bridges.some((br) => segDist(ex, ez, br.a, br.b) < 22 || segDist(sx0, sz0, br.a, br.b) < 14)) continue;
        if (!where(ex, ez) || jetties.some((j) => Math.hypot(j.b[0] - ex, j.b[1] - ez) < gap) || sites.some((st) => Math.hypot(sx0 - st.x, sz0 - st.z) < st.inner)) continue;
        const x0 = Math.min(sx0, ex) - (ax ? 0 : JW), x1 = Math.max(sx0, ex) + (ax ? 0 : JW), z0 = Math.min(sz0, ez) - (az ? 0 : JW), z1 = Math.max(sz0, ez) + (az ? 0 : JW);
        if (overlaps(x0, z0, x1, z1, 2)) continue;
        const score = face(ca, sa) * 0.7 + jr() * 0.6 - L * 0.02;
        if (score > bs) { bs = score; best = { sx: sx0, sz: sz0, ex, ez, ax, az, L, x0, z0, x1, z1 }; }
      }
      if (!best) return false;
      buildJetty(best, team, sides);
      return true;
    };
    const main = isles.find((o) => o.main);
    hqs.forEach((h, team) => {   // home: two boats, facing the middle of the map
      const home = isles.find((o) => o.home && Math.hypot(o.x - h.x, o.z - h.z) < 40 * MS);
      if (home) placeJetty(home, team, [-1, 1], (ca) => -ca * Math.sign(h.x || 1));
    });
    hqs.forEach((h, team) => {   // spread round its half: the main island's near coast, then islets from the middle out, two in all
      const foe = hqs[1 - team], ownAt = (x, z) => Math.hypot(x - h.x, z - h.z) < Math.hypot(x - foe.x, z - foe.z) - 20 * MS;
      let extra = main && placeJetty(main, team, [Math.sign(h.x || 1)], (ca) => ca * Math.sign(h.x || 1), ownAt) ? 1 : 0;
      const islets = isles.filter((o) => !o.home && !o.main && ownAt(o.x, o.z)).sort((p, q) => Math.hypot(p.x, p.z) - Math.hypot(q.x, q.z));
      for (const gap of [70 * MS, 40 * MS]) for (const o of [...islets, main].filter(Boolean)) {   // (then closer together, if it's still short)
        if (extra >= 2) break;
        const toMain = main && o !== main ? Math.atan2(main.z - o.z, main.x - o.x) : Math.atan2(h.z - o.z, h.x - o.x);
        if (placeJetty(o, team, [1], (ca, sa) => ca * Math.cos(toMain) + sa * Math.sin(toMain), ownAt, gap)) extra++;
      }
    });
  }
  // a coast's harbour (layout.harbour): each jetty from the cove's beach out along its axis to water deep enough to
  // moor (-2.4 m), its boats' teams by side
  if (CO && layout.harbour) for (const J of layout.harbour.jetties) {
    let sx = J.x, sz = J.z;
    while (heightAt(sx, sz) > 0.7 && Math.hypot(sx - J.x, sz - J.z) < 30) { sx += J.ax; sz += J.az; }
    let L = 4;
    while (L < 40 && heightAt(sx + J.ax * L, sz + J.az * L) > -2.4) L += 1;
    const ex = sx + J.ax * L, ez = sz + J.az * L;
    const x0 = Math.min(sx, ex) - (J.ax ? 0 : JW), x1 = Math.max(sx, ex) + (J.ax ? 0 : JW), z0 = Math.min(sz, ez) - (J.az ? 0 : JW), z1 = Math.max(sz, ez) + (J.az ? 0 : JW);
    buildJetty({ sx, sz, ex, ez, ax: J.ax, az: J.az, L, x0, z0, x1, z1 }, J.boats[0][1], J.boats);
  }
  // the cable cars' cabins: two on each line, one per haul cable (type 3: VT.GONDOLA)
  cableLines.forEach((L, line) => { for (const track of [0, 1]) vehicleSpawns.push({ team: L.team, type: 3, x: L.lo.x, z: L.lo.z, yaw: L.yaw, line, track }); });

  // ---------- Props & dressing (Blender meshes drawn by the client; collision boxes where they matter) ----------
  // props: { t: mesh name, x, y, z, yaw, s: scale, boxId (-1 = visual only), support: box that must survive (upper floors) }
  const props = [], vehOnly = [];
  const fences = [];   // { x, y, z, ux, uz, boxId }: each fence's centre, its run direction and its (vehicle) collider
  const posts = [];    // { x, y, z, boxId }: signposts soldiers bump into (boxId: the post's vehicle-only collider)
  const propBld = new Map();   // furniture -> the building it was put in (while furnishing: furnishingB), for turnHouses
  let furnishingB = -1;
  const prop = (t, x, y, z, yaw, s = 1, box = null, hp = 0, support = -1) => {
    const p = { t, x, y, z, yaw, s, boxId: -1, support };
    if (furnishingB >= 0) propBld.set(p, furnishingB);
    if (box) p.boxId = addBox(x - box[0], y + (box[3] || 0), z - box[1], x + box[0], y + box[2], z + box[1], KIND.PROP, hp);
    if (p.boxId >= 0) { boxes[p.boxId].prop = t; boxes[p.boxId].propObj = p; }
    if (t === 'container' && p.boxId >= 0) boxes[p.boxId].shove = true;   // indestructible, but blasts shove it (server: shoveBox)
    if (t === 'barrel' && p.boxId >= 0) boxes[p.boxId].barrel = true;   // vehicles knock these flying
    if (t === 'hay' && p.boxId >= 0) boxes[p.boxId].hay = true;         // and shove these rolling
    props.push(p); return p;
  };
  const free = (x, z, r, m = 0.6) => !overlaps(x - r, z - r, x + r, z + r, m) && !nearRoad(x, z, r + 0.4) && !inPlot(x, z, r + 0.5);
  const claim = (x, z, rx, rz = rx) => rects.push([x - rx, z - rz, x + rx, z + rz]);
  const ringPick = (cx, cz, r0, r1, rad, fn, tries = 30) => {
    for (let k = 0; k < tries; k++) {
      const a = prng() * Math.PI * 2, d = r0 + prng() * (r1 - r0), x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
      if (heightAt(x, z) < 0.6 || !free(x, z, rad)) continue;
      return fn(x, z, a);
    }
    return null;
  };
  // carve a shallow pit into the terrain grid (foxholes); before trees/bushes so they see the final ground
  const dig = (x, z, r, depth) => {
    const i0 = Math.max(0, Math.floor((x - r + HALF) / CELL)), i1 = Math.min(MAP_RES, Math.ceil((x + r + HALF) / CELL));
    const j0 = Math.max(0, Math.floor((z - r + HALF) / CELL)), j1 = Math.min(MAP_RES, Math.ceil((z + r + HALF) / CELL));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const d = Math.hypot(-HALF + i * CELL - x, -HALF + j * CELL - z) / r;
      if (d < 1) heights[j * N + i] -= depth * (1 - d * d);
    }
  };
  for (const f of flags) {
    // a well near the square, barrel stacks and a burnt-out car in the streets, maybe a shipping container
    ringPick(f.x, f.z, 8.5, 11.5, 1.1, (x, z) => { prop('well', x, f.y, z, prng() * 6.28, 1, [0.95, 0.95, 0.85]); claim(x, z, 1.1); });
    for (let c = 0; c < 2; c++) ringPick(f.x, f.z, 12, 26, 1.0, (x, z) => {
      const n = 2 + Math.floor(prng() * 3);
      for (let k = 0; k < n; k++) {
        const bx = x + (k % 2) * 0.66 - 0.33, bz = z + Math.floor(k / 2) * 0.66 - 0.33;
        prop('barrel', bx, f.y, bz, prng() * 6.28, 1, [0.3, 0.3, 0.9], 40);
      }
      claim(x, z, 1.0);
    });
    { // wreck parked along the street through town
      const cand = [];
      for (const r of roads) for (const q of r.pts) { const d = Math.hypot(q[0] - f.x, q[1] - f.z); if (d > 13 && d < 26) cand.push([q, r]); }
      for (let k = 0; k < 8 && cand.length; k++) {
        const [q, r] = cand[Math.floor(prng() * cand.length)], i = r.pts.indexOf(q), q2 = r.pts[Math.min(r.pts.length - 1, i + 1)], q1 = r.pts[Math.max(0, i - 1)];
        const tx = q2[0] - q1[0], tz = q2[1] - q1[1], tl = Math.hypot(tx, tz) || 1, side = prng() < 0.5 ? -1 : 1;
        const verge = Math.max(3.6, (layout.roadClearance || 0) + 2.6);
        const x = q[0] - (tz / tl) * verge * side, z = q[1] + (tx / tl) * verge * side;
        if (overlaps(x - 2.4, z - 2.4, x + 2.4, z + 2.4, 0.3)) continue;
        const along = Math.abs(tx) > Math.abs(tz), yaw = (along ? Math.PI / 2 : 0) + (prng() < 0.5 ? 0 : Math.PI) + (prng() - 0.5) * 0.24;
        prop('car_wreck', x, heightAt(x, z), z, yaw, 1, along ? [2.25, 1.0, 1.45] : [1.0, 2.25, 1.45]);
        claim(x, z, along ? 2.3 : 1.1, along ? 1.1 : 2.3);
        break;
      }
    }
    if (prng() < 0.65) ringPick(f.x, f.z, 16, 27, 3.4, (x, z) => {
      const along = prng() < 0.5, hx = along ? 3.05 : 1.22, hz = along ? 1.22 : 3.05;
      if (overlaps(x - hx, z - hz, x + hx, z + hz, 0.8)) return;
      prop('container', x, f.y, z, (along ? 0 : Math.PI / 2) + (prng() < 0.5 ? 0 : Math.PI), 1, [hx, hz, 2.59]);
      claim(x, z, hx, hz);
    });
    // outer defences: tank traps, wire, foxholes with a sandbag lip facing out
    for (let k = 0; k < 4; k++) ringPick(f.x, f.z, 30, 39, 1.0, (x, z) => { prop('hedgehog', x, heightAt(x, z) - 0.05, z, prng() * 6.28, 0.9 + prng() * 0.2, [0.65, 0.65, 1.3]); claim(x, z, 0.9); });
    for (let k = 0; k < 3; k++) ringPick(f.x, f.z, 31, 40, 3.2, (x, z, a) => {
      dig(x, z, 3.4, 1.0);
      const px = x + Math.cos(a) * 2.6, pz = z + Math.sin(a) * 2.6;
      bagWall(px, pz, heightAt(px, pz) - 0.15, a, 2.6, 3.6, 70, prng(), true);
      claim(x, z, 3.0);
    });
  }
  // a 3 m fence panel centred on (x, z), running along yaw
  const fenceAt = (x, y, z, fyaw) => {
    const fp = prop('fence', x, y, z, fyaw, 1);
    const fhx = Math.abs(Math.sin(fyaw)) * 1.5 + Math.abs(Math.cos(fyaw)) * 0.1, fhz = Math.abs(Math.cos(fyaw)) * 1.5 + Math.abs(Math.sin(fyaw)) * 0.1;
    fp.boxId = addBox(x - fhx, y, z - fhz, x + fhx, y + 1.2, z + fhz, KIND.FENCE, 30);   // vehicles smash through, losing speed
    boxes[fp.boxId].prop = fp.t;
    vehOnly.push(fp.boxId);
    fences.push({ x, y, z, ux: Math.sin(fyaw), uz: Math.cos(fyaw), boxId: fp.boxId });   // soldiers meet the rails themselves (sim.js)
  };
  // along the roads: the power lines' pole sites (the network is laid out below) and fence runs
  const poleRuns = [];   // per road: { r, nodes: [pole site | null] }
  for (const r of roads) {
    if (r.ring) continue;   // not round a farm's turning circle
    const side = prng() < 0.5 ? -1 : 1;
    const nodes = [];
    for (let i = 4; i < r.pts.length - 4; i += 15) {
      let site = null;
      for (const k of [0, 2, -2, 4, -4]) {   // a pole that won't stand here moves a few metres along the verge
        const j = clamp(i + k, 1, r.pts.length - 2);
        if (r.spans.some(([a, b]) => j >= a - 2 && j <= b + 2)) continue;   // not on a bridge
        const q = r.pts[j], q2 = r.pts[j + 1], tx = q2[0] - q[0], tz = q2[1] - q[1], tl = Math.hypot(tx, tz) || 1;
        const x = q[0] - (tz / tl) * 3.4 * side, z = q[1] + (tx / tl) * 3.4 * side, y = heightAt(x, z);
        if (y < 0.4 || sites.some((st) => Math.hypot(x - st.x, z - st.z) < st.inner - 2) || overlaps(x - 0.3, z - 0.3, x + 0.3, z + 0.3, 0.3) || inPlot(x, z, 1) || roadDist(x, z) < ROAD_HALF + 0.6) continue;
        site = { x, y, z, yaw: Math.atan2(tx, tz), links: new Set(), road: r };
        break;
      }
      nodes.push(site);
    }
    poleRuns.push({ r, nodes });
    // a fence run on the other verge
    if (prng() < 0.8) {
      const i0 = 10 + Math.floor(prng() * Math.max(1, r.pts.length - 30));
      for (let k = 0; k < 5 + Math.floor(prng() * 4); k++) {
        const i = i0 + k * 1.5 | 0, q = r.pts[i], q2 = r.pts[Math.min(r.pts.length - 1, i + 1)];
        if (!q || !q2) break;
        const tx = q2[0] - q[0], tz = q2[1] - q[1], tl = Math.hypot(tx, tz) || 1;
        const x = q[0] + (tz / tl) * 3.6 * side, z = q[1] - (tx / tl) * 3.6 * side, y = heightAt(x, z);
        if (y < 0.4 || sites.some((st) => Math.hypot(x - st.x, z - st.z) < st.inner) || overlaps(x - 1.5, z - 1.5, x + 1.5, z + 1.5, 0)) continue;
        fenceAt(x, y, z, Math.atan2(tx, tz) + (prng() - 0.5) * 0.15);
      }
    }
  }
  // ---------- Power lines ----------
  // Poles along nearly every dirt road (always into the town), linked span to span, across the gaps where a pole
  // couldn't stand (up to ~50 m) and from road to road where roads meet; then every pole is wired to its nearest
  // other pole within POLE_JOIN (poles stand ~25 m apart), so lines on roads that pass near each other join up. A
  // line never just stops in the air: a loose end drops a span to a building within reach (an insulator under its
  // eaves), and one with none in reach ends at its pole with a guy wire down to the ground at an angle, staked out
  // beyond the pole away from the line's pull (`guy: true`; both its boxes are the pole's, so it falls with it). In
  // the town the wires run on from house to house across the lanes, no poles.
  // powerSpans: { a, b: [x, y, z, yaw (insulators spread along cos/-sin), half spread], boxes: what holds each end up }
  const powerSpans = [...cableSpans];   // (the cable car's cables too)
  {
    const pr = mulberry32((seed ^ 0x1f123bb5) >>> 0);
    const intoTown = (r) => [r.pts[0], r.pts[r.pts.length - 1]].some(([x, z]) => settlements.some((t) => Math.hypot(x - t.x, z - t.z) < t.r + 4));
    const all = [], link = (a, b) => { if (a && b && a !== b) { a.links.add(b); b.links.add(a); } };
    const ends = new Map();   // road end name -> pole sites near that end
    for (const run of poleRuns) {
      const { r, nodes } = run;
      if (!(r.track && r.from.startsWith('~B')) && !intoTown(r) && pr() < 0.12) continue;   // the odd road without a line
      if (r.from.startsWith('~B')) continue;   // field tracks: none
      let prev = null;
      for (const nd of nodes) {
        if (!nd) continue;
        all.push(nd);
        if (prev && Math.hypot(nd.x - prev.x, nd.z - prev.z) < 52) link(prev, nd);
        prev = nd;
      }
      const real = nodes.filter(Boolean);
      if (!real.length) continue;
      for (const [name, pt, nd] of [[r.from, r.pts[0], real[0]], [r.to, r.pts[r.pts.length - 1], real[real.length - 1]]]) {
        if (Math.hypot(nd.x - pt[0], nd.z - pt[1]) > 40) continue;
        (ends.get(name) || ends.set(name, []).get(name)).push(nd);
      }
    }
    for (const list of ends.values()) for (const a of list) {   // where roads meet, their lines join
      let best = null, bd = 45;
      for (const b of list) { const d = Math.hypot(a.x - b.x, a.z - b.z); if (b !== a && d < bd && !a.links.has(b)) { bd = d; best = b; } }
      if (best && a.links.size < 2) link(a, best);
    }
    // every pole to its nearest other pole, if that one is within reach: nothing built in the way, the ground kept
    // well under the wires (not over a crest), no pole carrying more than three spans
    const POLE_JOIN = 40;
    // two poles standing within a few metres of each other (lines of two roads side by side) are one pole
    for (let i = 0; i < all.length; i++) for (let j = all.length - 1; j > i; j--) {
      const a = all[i], b = all[j];
      if (Math.hypot(a.x - b.x, a.z - b.z) >= 8) continue;
      for (const o of b.links) { o.links.delete(b); link(a, o); }
      b.links.clear(); all.splice(j, 1);
    }
    const wireClear = (a, b) => {
      const d = Math.hypot(b.x - a.x, b.z - a.z), n = Math.max(2, Math.ceil(d / 2.5));
      for (let i = 1; i < n; i++) {
        const t = i / n, x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t;
        if (heightAt(x, z) > a.y + (b.y - a.y) * t + 6.9 - d * 0.035 * 4 * t * (1 - t) - 3) return false;
        if (buildings.some((bl) => x > bl.x0 - 0.5 && x < bl.x1 + 0.5 && z > bl.z0 - 0.5 && z < bl.z1 + 0.5)) return false;
      }
      return true;
    };
    for (const a of all) {
      let best = null, bd = Infinity;
      for (const b of all) { if (b === a) continue; const d = Math.hypot(a.x - b.x, a.z - b.z); if (d < bd) { bd = d; best = b; } }
      if (best && bd < POLE_JOIN && !a.links.has(best) && a.links.size < 3 && best.links.size < 3 && wireClear(a, best)) link(a, best);
    }
    // and a line's end on to the nearest pole in reach it isn't wired to yet, unless that would double back along it
    for (const a of all) {
      if (a.links.size !== 1) continue;
      const [o] = a.links, ol = Math.hypot(a.x - o.x, a.z - o.z) || 1;
      let best = null, bd = POLE_JOIN;
      for (const b of all) {
        if (b === a || a.links.has(b) || b.links.size >= 3) continue;
        const d = Math.hypot(a.x - b.x, a.z - b.z);
        if (d >= bd || ((b.x - a.x) * (a.x - o.x) + (b.z - a.z) * (a.z - o.z)) / (d * ol) < -0.5 || !wireClear(a, b)) continue;
        bd = d; best = b;
      }
      if (best) link(a, best);
    }
    // an insulator under the eaves of building b on the wall facing (px, pz), or null (ruins, no wall there)
    const attach = (b, px, pz) => {
      if (b.cond === 2 || b.look?.annex) return null;
      const cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2, dx = px - cx, dz = pz - cz;
      const wi = Math.abs(dx) / (b.x1 - b.x0) > Math.abs(dz) / (b.z1 - b.z0) ? (dx > 0 ? 3 : 2) : (dz > 0 ? 1 : 0);
      const along = wi < 2 ? clamp(px, b.x0 + 0.7, b.x1 - 0.7) : clamp(pz, b.z0 + 0.7, b.z1 - 0.7);
      const y = b.y0 + b.storeys * 3.2 - (b.storeys >= 2 ? 0.4 : 0.3);
      const [x, z] = wi < 2 ? [along, wi === 0 ? b.z0 - 0.1 : b.z1 + 0.1] : [wi === 2 ? b.x0 - 0.1 : b.x1 + 0.1, along];
      const ix = wi === 2 ? x + 0.25 : wi === 3 ? x - 0.25 : x, iz = wi === 0 ? z + 0.25 : wi === 1 ? z - 0.25 : z;
      const box = b.wallIds.find((id) => { const w = boxes[id]; return ix >= w.min[0] - 0.01 && ix <= w.max[0] + 0.01 && iz >= w.min[2] - 0.01 && iz <= w.max[2] + 0.01 && y - 0.3 >= w.min[1] && y - 0.3 <= w.max[1]; });
      return box === undefined ? null : { pt: [x, y, z, wi < 2 ? 0 : -Math.PI / 2, 0.16], box, b };
    };
    // nothing solid between two ends (another building in the way)
    const clear = (ax, az, bx, bz, skip) => {
      for (let t = 0.08; t < 0.93; t += 0.05) {
        const x = ax + (bx - ax) * t, z = az + (bz - az) * t;
        if (buildings.some((b) => !skip.includes(b) && x > b.x0 - 0.3 && x < b.x1 + 0.3 && z > b.z0 - 0.3 && z < b.z1 + 0.3)) return false;
      }
      return true;
    };
    const dropTo = (nd) => {   // the nearest building a loose end can reach
      let best = null, bd = 34;
      for (const b of buildings) {
        if (turnedBld.has(b)) continue;   // (a turned house's eaves aren't where its square self has them: no wire to it)
        const d = Math.hypot(clamp(nd.x, b.x0, b.x1) - nd.x, clamp(nd.z, b.z0, b.z1) - nd.z);
        if (d >= bd || d < 2) continue;
        const at = attach(b, nd.x, nd.z);
        if (at && clear(nd.x, nd.z, at.pt[0], at.pt[2], [b])) { bd = d; best = at; }
      }
      return best;
    };
    // loose ends: to a building where one is in reach, else they end at the pole (a guy wire, below); a pole on
    // its own, with no span to another pole, isn't a line
    const alive = new Set(all), drops = new Map();
    for (const nd of all) if (!nd.links.size) alive.delete(nd);
    for (const nd of alive) if (nd.links.size < 2) { const at = dropTo(nd); if (at) drops.set(nd, at); }
    // stand the poles
    for (const nd of alive) {
      const p = prop('tpole', nd.x, nd.y, nd.z, nd.yaw, 1);
      p.boxId = addBox(nd.x - 0.13, nd.y, nd.z - 0.13, nd.x + 0.13, nd.y + 7.2, nd.z + 0.13, KIND.POLE, 0);
      boxes[p.boxId].prop = p.t;
      nd.boxId = p.boxId; nd.pt = [nd.x, nd.y + 6.9, nd.z, nd.yaw, 0.55];
      claim(nd.x, nd.z, 0.4);
    }
    const done = new Set();
    for (const nd of alive) {
      for (const o of nd.links) {
        if (!alive.has(o) || done.has(o)) continue;
        powerSpans.push({ a: nd.pt, b: o.pt, boxes: [nd.boxId, o.boxId] });
      }
      done.add(nd);
      const at = drops.get(nd);
      if (at) powerSpans.push({ a: nd.pt, b: at.pt, boxes: [nd.boxId, at.box], into: at.b.id });
    }
    // a line's end at a pole: a guy wire from under the crossarm to a stake in the ground ~5 m out, on along the
    // line (away from the span's pull), turned a little where that spot is built on, in water or on a road
    for (const nd of alive) {
      if (nd.links.size !== 1 || drops.has(nd)) continue;
      const [o] = nd.links, ol = Math.hypot(nd.x - o.x, nd.z - o.z) || 1, ux = (nd.x - o.x) / ol, uz = (nd.z - o.z) / ol;
      let stake = null;
      for (const turn of [0, 0.35, -0.35, 0.7, -0.7, 1.05, -1.05]) {
        const c = Math.cos(turn), sn = Math.sin(turn), dx = ux * c - uz * sn, dz = ux * sn + uz * c;
        const x = nd.x + dx * 4.8, z = nd.z + dz * 4.8, y = heightAt(x, z);
        if (y < 0.4 || overlaps(x - 0.3, z - 0.3, x + 0.3, z + 0.3, 0.2) || roadDist(x, z) < ROAD_HALF + 0.3 ||
          buildings.some((b) => x > b.x0 - 0.5 && x < b.x1 + 0.5 && z > b.z0 - 0.5 && z < b.z1 + 0.5)) continue;
        stake = [x, y, z]; break;
      }
      if (!stake) { const x = nd.x + ux * 4.8, z = nd.z + uz * 4.8; stake = [x, heightAt(x, z), z]; }
      powerSpans.push({ a: [nd.x, nd.y + 6.55, nd.z, nd.yaw, 0], b: [stake[0], stake[1], stake[2], nd.yaw, 0], boxes: [nd.boxId, nd.boxId], guy: true });
    }
    // the town: from the houses the lines reach, on from house to house (the nearest one in reach not yet wired,
    // with nothing in between), until most of the town is on the wire
    if (town) {
      const tb = buildings.filter((b) => Math.hypot((b.x0 + b.x1) / 2 - town.x, (b.z0 + b.z1) / 2 - town.z) < town.r + 2 && b.cond !== 2 && !b.look?.annex && !turnedBld.has(b));
      const wired = new Set(powerSpans.filter((sp) => sp.into !== undefined).map((sp) => buildings[sp.into]).filter((b) => tb.includes(b)));
      if (!wired.size && tb.length) wired.add(tb[0]);   // (no line made it in: the town still has its own wires)
      for (let grew = true; grew;) {
        grew = false;
        for (const u of tb) {
          if (wired.has(u) || pr() < 0.08) continue;
          let best = null, bd = 26;
          const ucx = (u.x0 + u.x1) / 2, ucz = (u.z0 + u.z1) / 2;
          for (const w of wired) {
            const wcx = (w.x0 + w.x1) / 2, wcz = (w.z0 + w.z1) / 2, d = Math.hypot(ucx - wcx, ucz - wcz);
            if (d >= bd) continue;
            const a = attach(w, ucx, ucz), b = a && attach(u, a.pt[0], a.pt[2]);
            if (!a || !b || Math.hypot(a.pt[0] - b.pt[0], a.pt[2] - b.pt[2]) < 4 || !clear(a.pt[0], a.pt[2], b.pt[0], b.pt[2], [u, w])) continue;
            bd = d; best = [a, b];
          }
          if (best) { powerSpans.push({ a: best[0].pt, b: best[1].pt, boxes: [best[0].box, best[1].box], town: true }); wired.add(u); grew = true; }
        }
      }
    }
  }
  // signposts stand only at crossings: where three or more roads meet, and where two roads cross on the way. Each
  // gets one post, set back in the widest gap between the roads leaving the crossing, facing out along it.
  {
    const crossings = [];   // { x, z, heads: [unit headings of the roads leaving it] }
    const head = (pts, from) => {   // heading of a road leaving a point, measured ~8 m along it
      const a = pts[from], b = pts[Math.max(0, Math.min(pts.length - 1, from + (from === 0 ? 4 : -4)))];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
    };
    const ends = new Map();
    for (const r of roads) for (const [name, i] of [[r.from, 0], [r.to, r.pts.length - 1]]) {
      const e = ends.get(name) || ends.set(name, { x: r.pts[i][0], z: r.pts[i][1], heads: [] }).get(name);
      e.heads.push(head(r.pts, i));
    }
    for (const e of ends.values()) if (e.heads.length >= 3) crossings.push(e);
    const segX = (p, q, r, s) => {   // segment p-q against r-s: intersection point or null
      const d = (q[0] - p[0]) * (s[1] - r[1]) - (q[1] - p[1]) * (s[0] - r[0]);
      if (Math.abs(d) < 1e-9) return null;
      const t = ((r[0] - p[0]) * (s[1] - r[1]) - (r[1] - p[1]) * (s[0] - r[0])) / d, u = ((r[0] - p[0]) * (q[1] - p[1]) - (r[1] - p[1]) * (q[0] - p[0])) / d;
      return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t] : null;
    };
    for (let a = 0; a < roads.length; a++) for (let b = a + 1; b < roads.length; b++) {
      const A = roads[a].pts, B = roads[b].pts;
      for (let i = 1; i < A.length; i++) for (let k = 1; k < B.length; k++) {
        const hit = segX(A[i - 1], A[i], B[k - 1], B[k]);
        if (!hit || crossings.some((c) => Math.hypot(c.x - hit[0], c.z - hit[1]) < 14)) continue;   // shared ends are junctions already
        const h1 = head(A, i - 1), h2 = head(B, k - 1);
        crossings.push({ x: hit[0], z: hit[1], heads: [h1, [-h1[0], -h1[1]], h2, [-h2[0], -h2[1]]] });
      }
    }
    for (const c of crossings) {
      const ang = c.heads.map(([hx, hz]) => Math.atan2(hz, hx)).sort((p, q) => p - q);
      let best = 0, mid = 0;
      ang.forEach((a0, i) => { const a1 = i + 1 < ang.length ? ang[i + 1] : ang[0] + 2 * Math.PI; if (a1 - a0 > best) { best = a1 - a0; mid = (a0 + a1) / 2; } });
      const bx = Math.cos(mid), bz = Math.sin(mid);
      for (const r0 of [6.5, 8, 10]) {
        const x = c.x + bx * r0, z = c.z + bz * r0;
        if (roadDist(x, z) < ROAD_HALF + 0.9 || overlaps(x - 0.3, z - 0.3, x + 0.3, z + 0.3, 0.2) || heightAt(x, z) < 0.3) continue;
        const sg = prop('sign', x, heightAt(x, z), z, Math.atan2(bx, bz), 1), y = heightAt(x, z);
        // the post: soldiers walk into it (sim.js), a vehicle knocks it flat (vehicle-only collider, like a fence)
        sg.postId = addBox(x - 0.12, y, z - 0.12, x + 0.12, y + 2.0, z + 0.12, KIND.FENCE, 10);
        boxes[sg.postId].sign = true;
        vehOnly.push(sg.postId);
        posts.push({ x, y, z, boxId: sg.postId });
        rects.push([x - 0.3, z - 0.3, x + 0.3, z + 0.3]);
        break;
      }
    }
  }
  // the fields: fences and hay (own stream). A fence stands a metre outside the field: none, part of the way (one or
  // two sides, whole or from a corner), or all round with two gates (6 m gaps, one on the side facing the farm).
  // Hay only where there are fields: round bales left in rows on the stubble, and a stack or two by the others.
  {
    const fr = mulberry32((seed ^ 0x510e527f) >>> 0);
    const local = (p, a, b) => [p.x + a * p.ux - b * p.uz, p.z + a * p.uz + b * p.ux];
    for (const p of plots) {
      const fm = farms[p.farm], A = p.hx + 1, B = p.hz + 1;
      const corners = [[-A, -B], [A, -B], [A, B], [-A, B]];   // edges i: corner i -> corner i + 1
      if (p.fence) {
        const runs = [];   // [edge, from (0-1), to (0-1)]
        if (p.fence === 2) for (let e = 0; e < 4; e++) runs.push([e, 0, 1]);
        else {
          const e0 = Math.floor(fr() * 4), n = fr() < 0.5 ? 2 : 1;
          for (let k = 0; k < n; k++) { const whole = fr() < 0.6, part = 0.4 + fr() * 0.5; runs.push([(e0 + k) % 4, whole || k ? 0 : 1 - part, whole || !k ? 1 : part]); }
        }
        // gates: on the edge facing the farmyard, and one more on another side
        const gates = new Set();
        if (p.fence === 2) {
          const mids = corners.map((c, e) => { const d = corners[(e + 1) % 4]; return local(p, (c[0] + d[0]) / 2, (c[1] + d[1]) / 2); });
          const near = mids.map(([x, z]) => Math.hypot(x - fm.x, z - fm.z));
          const e1 = near.indexOf(Math.min(...near)), e2 = (e1 + 1 + Math.floor(fr() * 3)) % 4;
          for (const e of [e1, e2]) gates.add(e);
        }
        for (const [e, t0, t1] of runs) {
          const [ax, az] = corners[e], [bx, bz] = corners[(e + 1) % 4], len = Math.hypot(bx - ax, bz - az) * (t1 - t0);
          const n = Math.max(1, Math.round(len / 3)), gate = gates.has(e) ? 1 + Math.floor(fr() * Math.max(1, n - 3)) : -9;
          for (let k = 0; k < n; k++) {
            if (k === gate || k === gate + 1) continue;
            const t = t0 + (t1 - t0) * (k + 0.5) / n, [x, z] = local(p, ax + (bx - ax) * t, az + (bz - az) * t), y = heightAt(x, z);
            if (y < 0.4 || roadDist(x, z) < ROAD_HALF + 0.8 || overlaps(x - 0.2, z - 0.2, x + 0.2, z + 0.2, 0.2)) continue;
            const [wx, wz] = local(p, bx, bz), [vx, vz] = local(p, ax, az);
            fenceAt(x, y, z, Math.atan2(wx - vx, wz - vz) + (fr() - 0.5) * 0.06);
          }
        }
      }
      const bale = (x, z, yaw) => {
        const y = heightAt(x, z);
        if (y < 0.5 || overlaps(x - 0.9, z - 0.9, x + 0.9, z + 0.9, 0.4) || nearRoad(x, z, 1.3)) return false;
        prop('hay', x, y - 0.05, z, yaw, 0.9 + fr() * 0.2, [0.7, 0.7, 1.35], 60);
        claim(x, z, 0.9); return true;
      };
      if (p.crop === 2) {   // stubble: bales where the baler dropped them, in loose rows along the field
        for (let b = -p.hz + 4; b < p.hz - 3; b += 7 + fr() * 3) for (let a = -p.hx + 4; a < p.hx - 3; a += 8 + fr() * 6) {
          if (fr() < 0.45) continue;
          const [x, z] = local(p, a + (fr() - 0.5) * 2, b + (fr() - 0.5) * 1.5);
          bale(x, z, Math.atan2(p.ux, p.uz) + Math.PI / 2 + (fr() - 0.5) * 0.5);
        }
      }
      if (fr() < 0.75) {   // a stack by the field's corner nearest the yard
        const cs = corners.map(([a, b]) => local(p, a * 1.0 + Math.sign(a) * 2.5, b + Math.sign(b) * 1.5));
        const dd = cs.map(([x, z]) => Math.hypot(x - fm.x, z - fm.z)), [x, z] = cs[dd.indexOf(Math.min(...dd))];
        const along = Math.atan2(p.ux, p.uz);
        for (let k = 0, n = 2 + Math.floor(fr() * 3); k < n; k++) bale(x + p.ux * k * 1.9 * Math.sign(fr() - 0.5 || 1), z + p.uz * k * 1.9, along + Math.PI / 2 + (fr() - 0.5) * 0.3);
      }
    }
  }
  for (let k = 0, tries = 0; k < 80 && tries < 3000; tries++) {   // boulders in the forests and on the high ground
    const x = (prng() * 2 - 1) * PLAY_BOUND, z = (prng() * 2 - 1) * PLAY_BOUND, y = heightAt(x, z);
    if (y < 1.2 || (fbm(x * 0.011, z * 0.011, seed + 99, 3) < 0.45 && y < 12) || sites.some((st) => Math.hypot(x - st.x, z - st.z) < st.outer)) continue;
    const sc = 0.7 + prng() * 1.6;
    if (!free(x, z, sc * 0.8)) continue;
    prop('rock_' + 'abc'[Math.floor(prng() * 3)], x, y - 0.25 * sc, z, prng() * 6.28, sc, [0.75 * sc, 0.75 * sc, 1.0 * sc]);
    claim(x, z, sc * 0.9); k++;
  }
  // a coast: boulders strewn along the rock strip under the cliffs, piled at their foot, a few out in the shallows
  // (shared/gen/coast.js; own stream)
  if (CO) {
    const cr = mulberry32((seed ^ 0x2c1b3c6d) >>> 0);
    for (let k = 0, tries = 0; k < 520 * AREA && tries < 40000 * AREA; tries++) {
      const x = (cr() * 2 - 1) * PLAY_BOUND, z = (cr() * 2 - 1) * PLAY_BOUND, y = heightAt(x, z), d = CO.coastDist(x, z);
      if (y < -0.6 || y > 3.2 || d > 3 || d < -16 || normalAt(x, z)[1] < 0.55) continue;
      if (sites.some((st) => Math.hypot(x - st.x, z - st.z) < st.inner) || jetties.some((j) => segDist(x, z, j.a, j.b) < 4)) continue;
      const sc = (0.6 + cr() * 1.2) * (d > -4 ? 1.35 : 1) * (y < 0.2 ? 1.2 : 1);   // (bigger at the cliff's foot, and the ones the sea washes round)
      if (!free(x, z, sc * 0.7)) continue;
      prop('rock_' + 'abc'[Math.floor(cr() * 3)], x, y - 0.3 * sc, z, cr() * 6.28, sc, [0.75 * sc, 0.75 * sc, 1.0 * sc]);
      claim(x, z, sc * 0.8); k++;
    }
  }
  // ---------- Furnishing (visual only; upper-floor pieces need their floor tile, pictures their wall block) ----------
  // Every room gets a use: a kitchen (range, dresser, table and chairs), a living room (sofa, armchair, rug, shelf),
  // a bedroom (bed in a corner, wardrobe, rug), a one-room cottage (a bit of each), or, in an annex, a store with a
  // workbench, crates and sacks. Pieces stand against the walls clear of doors, doorways and the stairs; tall ones
  // never in front of a window. Weathered houses have been picked over (pieces missing, chairs knocked flat);
  // ruins hold rubble, crates and wreckage.
  // FIT: [half width along the wall, depth of the centre from the wall face, tall (would cover a window)]
  const FIT = { bed: [0.5, 1.02, false], wardrobe: [0.6, 0.33, true], shelf: [0.5, 0.2, true], dresser: [0.7, 0.27, true], stove: [0.47, 0.33, true],
    sofa: [0.96, 0.45, false], armchair: [0.46, 0.45, false], workbench: [0.8, 0.35, true], crate: [0.32, 0.33, false], sacks: [0.52, 0.38, false] };
  for (const b of buildings) {
    furnishingB = b.id;
    if (b.barn) continue;   // a barn stands empty: boards underfoot, stalls along the sides
    const t = b.t, ix0 = b.x0 + t, iz0 = b.z0 + t, ix1 = b.x1 - t, iz1 = b.z1 - t;
    const gy = b.y0 + (b.floorId !== undefined ? 0.05 : 0);
    let slabY = b.y0 + 3.2;   // the floor being furnished (set per room below)
    const under = (x, z) => b.slabIds.find((id) => { const s2 = boxes[id]; return Math.abs(s2.min[1] - slabY) < 0.05 && x > s2.min[0] && x < s2.max[0] && z > s2.min[2] && z < s2.max[2]; });
    const wallAt = (x, y, z) => b.wallIds.find((id) => { const w = boxes[id]; return x >= w.min[0] - 0.01 && x <= w.max[0] + 0.01 && y >= w.min[1] && y <= w.max[1] && z >= w.min[2] - 0.01 && z <= w.max[2] + 0.01; });
    // the stairs plus a landing at each end (walking on at the foot, stepping off at the head): on the ground floor the
    // first flight, on the first floor its head and the second flight, on the second floor that one's head
    const zoneOf = (rect) => { if (!rect) return null; const [a, c, e, f] = rect; return b.stair.along === 'x' ? [a - 1.0, c - 0.1, e + 1.0, f + 0.1] : [a - 0.1, c - 1.0, e + 0.1, f + 1.0]; };
    const stairZones = [[zoneOf(b.stairRect)], [zoneOf(b.stairRect), zoneOf(b.stairRect2)], [zoneOf(b.stairRect2)]].map((l) => l.filter(Boolean));
    const P = b.partition;
    const roomsOf = b.rooms || [];
    const ground = roomsOf.filter((r) => r.floor === 0);
    const frontDoor = b.doorSpans?.[0];
    const doorRoom = frontDoor ? ground.find((r) => {
      const [wi, a0, a1] = frontDoor, m = (a0 + a1) / 2;
      return wi < 2 ? m > r.x0 && m < r.x1 : m > r.z0 && m < r.z1;
    }) : ground[0];
    const look = b.look || {};
    for (const R of roomsOf) {
      const up = R.floor >= 1, y = up ? b.y0 + 3.2 * R.floor + 0.25 : gy;
      slabY = b.y0 + 3.2 * R.floor;
      const winRow = R.floor === 0 ? 1 : R.floor === 1 ? 4 : 7;
      const W = R.x1 - R.x0, D = R.z1 - R.z0;
      const occ = [], tallOn = [[], [], [], []];   // footprints; per side, the spans tall pieces cover
      occ.push(...stairZones[R.floor]);
      const hit = (r, m = 0.12) => occ.some((o) => r[0] < o[2] + m && r[2] > o[0] - m && r[1] < o[3] + m && r[3] > o[1] - m);
      const inRoom = (r, m = 0.04) => r[0] >= R.x0 + m - 1e-6 && r[2] <= R.x1 - m + 1e-6 && r[1] >= R.z0 + m - 1e-6 && r[3] <= R.z1 - m + 1e-6;
      const onFloor = (r) => !up || [[r[0] + 0.05, r[1] + 0.05], [r[2] - 0.05, r[1] + 0.05], [r[0] + 0.05, r[3] - 0.05], [r[2] - 0.05, r[3] - 0.05], [(r[0] + r[2]) / 2, (r[1] + r[3]) / 2]].every(([x, z]) => under(x, z) !== undefined);
      // side s of the room: 0 its z0 wall, 1 z1, 2 x0, 3 x1. Which outer wall (if any) it is, and what it is open to.
      const outer = (s) => (s === 0 && Math.abs(R.z0 - iz0) < 1e-3) ? 0 : (s === 1 && Math.abs(R.z1 - iz1) < 1e-3) ? 1 : (s === 2 && Math.abs(R.x0 - ix0) < 1e-3) ? 2 : (s === 3 && Math.abs(R.x1 - ix1) < 1e-3) ? 3 : -1;
      const sideRange = (s) => (s < 2 ? [R.x0, R.x1] : [R.z0, R.z1]);
      const blocked = (s, tall) => {   // spans along side s nothing may stand in front of
        const out = [], wi = outer(s);
        if (wi >= 0) {
          if (!up) for (const [dw, a0, a1] of b.doorSpans || []) if (dw === wi) out.push([a0 - 0.15, a1 + 0.15]);
          if (tall) for (const [ww, a0, a1, row] of b.winSpans || []) if (ww === wi && row === winRow) out.push([a0 - 0.05, a1 + 0.05]);
        } else if (P && !up) out.push([P.d0 - 0.2, P.d1 + 0.2]);   // the partition's doorway
        return out;
      };
      // keep the way in clear: a door swings 1.1 m into the room; the partition's doorway needs a walkway
      if (!up) {
        for (const s of [0, 1, 2, 3]) {
          const wi = outer(s);
          const spans = wi >= 0 ? (b.doorSpans || []).filter(([dw]) => dw === wi).map(([, a0, a1]) => [a0 - 0.1, a1 + 0.1]) : P ? [[P.d0 - 0.1, P.d1 + 0.1]] : [];
          for (const [a0, a1] of spans) {
            const dp = wi >= 0 ? 1.25 : 1.0;
            occ.push(s === 0 ? [a0, R.z0, a1, R.z0 + dp] : s === 1 ? [a0, R.z1 - dp, a1, R.z1] : s === 2 ? [R.x0, a0, R.x0 + dp, a1] : [R.x1 - dp, a0, R.x1, a1]);
          }
        }
      }
      const spot = (s, u, depth) => s === 0 ? [u, R.z0 + depth, Math.PI] : s === 1 ? [u, R.z1 - depth, 0] : s === 2 ? [R.x0 + depth, u, -Math.PI / 2] : [R.x1 - depth, u, Math.PI / 2];
      const foot = (s, u, hw, deep) => s === 0 ? [u - hw, R.z0, u + hw, R.z0 + deep] : s === 1 ? [u - hw, R.z1 - deep, u + hw, R.z1] : s === 2 ? [R.x0, u - hw, R.x0 + deep, u + hw] : [R.x1 - deep, u - hw, R.x1, u + hw];
      // the hearth (makeBuilding): a chimney breast keeps its footprint and the space in front of the fireplace; an
      // outside stack gets the kitchen range against the wall in front of it, its flue running into the stack
      const HB = b.hearth;
      if (HB && outer(HB.wi) === HB.wi && HB.u > (HB.wi < 2 ? R.x0 : R.z0) && HB.u < (HB.wi < 2 ? R.x1 : R.z1)) {
        if (HB.kind === 'inside') { occ.push(foot(HB.wi, HB.u, 0.72, up ? 0.6 : 1.6)); tallOn[HB.wi].push([HB.u - 0.75, HB.u + 0.75]); }
        else if (!up) {
          const [x, z, yaw] = spot(HB.wi, HB.u, FIT.stove[1]);
          prop('stove', x, y, z, yaw, 1);
          occ.push(foot(HB.wi, HB.u, 0.5, 0.75)); tallOn[HB.wi].push([HB.u - 0.5, HB.u + 0.5]);
        }
      }
      // put a piece against a wall: sides tried in the given order, along each from the ends (corner) or the middle
      const place = (name, sides, where = 'mid', extra = {}) => {
        const [hw, cd, tall] = FIT[name], deep = name === 'bed' ? 2.07 : cd * 2;
        for (const s of sides) {
          const [lo, hi] = sideRange(s), bl = blocked(s, tall), us = [];
          if (hi - lo < hw * 2 + 0.1) continue;
          const c0 = lo + hw + (name === 'bed' ? 0.15 : 0.05), c1 = hi - hw - (name === 'bed' ? 0.15 : 0.05);
          if (where === 'corner') us.push(c0, c1); else us.push((lo + hi) / 2);
          for (let k = 1; k <= 8; k++) us.push((lo + hi) / 2 - k * 0.3, (lo + hi) / 2 + k * 0.3);
          if (where !== 'corner') us.push(c0, c1);
          for (const u of us) {
            if (u < c0 - 1e-6 || u > c1 + 1e-6) continue;
            if (bl.some(([a0, a1]) => u + hw > a0 && u - hw < a1)) continue;
            const fp = foot(s, u, hw, deep);
            if (hit(fp) || !inRoom(fp, 0) || !onFloor(fp)) continue;
            const [x, z, yaw] = spot(s, u, cd);
            occ.push(fp);
            if (tall) tallOn[s].push([u - hw, u + hw]);
            const p = prop(name, x, y, z, yaw, 1, null, 0, up ? under(x, z) : -1);
            Object.assign(p, extra);
            return { p, s, u, fp };
          }
        }
        return null;
      };
      // a free spot for a freestanding piece (footprint half sizes hx, hz), nearest the given point
      const freeSpot = (hx, hz, px, pz, m = 0.12) => {
        let best = null, bd = Infinity;
        for (let x = R.x0 + hx + 0.1; x <= R.x1 - hx - 0.1 + 1e-6; x += 0.2) for (let z = R.z0 + hz + 0.1; z <= R.z1 - hz - 0.1 + 1e-6; z += 0.2) {
          const fp = [x - hx, z - hz, x + hx, z + hz];
          if (hit(fp, m) || !onFloor(fp)) continue;
          const dd = Math.hypot(x - px, z - pz);
          if (dd < bd) { bd = dd; best = [x, z]; }
        }
        return best;
      };
      const cx = (R.x0 + R.x1) / 2, cz = (R.z0 + R.z1) / 2, longX = W >= D;
      // table with chairs tucked in along its long sides (some pulled out, or knocked over in a picked-over house)
      const table = (chairs = 2) => {
        const ty = longX ? 0 : Math.PI / 2, hx = longX ? 0.65 : 0.38, hz = longX ? 0.38 : 0.65;
        const at = freeSpot(longX ? 0.8 : 0.95, longX ? 0.95 : 0.8, cx, cz);
        if (!at) return null;
        const [tx, tz] = at, sy = Math.sin(ty), cy = Math.cos(ty);
        prop('table', tx, y, tz, ty, 1, null, 0, up ? under(tx, tz) : -1);
        occ.push([tx - hx, tz - hz, tx + hx, tz + hz]);
        let n = 0;
        for (const side of [1, -1]) for (const along of chairs > 2 ? [-0.32, 0.32] : [(prng() - 0.5) * 0.5]) {
          if (n++ >= chairs || prng() > 0.85) continue;
          const dd = 0.6 + prng() * 0.15, x = tx + cy * along + sy * side * dd, z = tz - sy * along + cy * side * dd;
          const c = prop('chair', x, y, z, ty + (side > 0 ? 0 : Math.PI) + (prng() - 0.5) * 0.3, 1, null, 0, up ? under(x, z) : -1);
          if (b.cond === 1 && prng() < 0.3) { c.tilt = Math.PI / 2; c.pivot = 0.2; }
          occ.push([x - 0.25, z - 0.25, x + 0.25, z + 0.25]);
        }
        return [tx, tz, ty];
      };
      const rug = (x, z, alongX) => {
        const hx = alongX ? 1.1 : 0.75, hz = alongX ? 0.75 : 1.1;
        if (x - hx < R.x0 + 0.05 || x + hx > R.x1 - 0.05 || z - hz < R.z0 + 0.05 || z + hz > R.z1 - 0.05) return;
        if (stairZones[R.floor].some((sz) => x - hx < sz[2] && x + hx > sz[0] && z - hz < sz[3] && z + hz > sz[1])) return;
        if (!onFloor([x - hx, z - hz, x + hx, z + hz])) return;
        prop('rug', x, y + 0.002, z, alongX ? 0 : Math.PI / 2, 1, null, 0, up ? under(x, z) : -1);
      };
      // a picture on a free stretch of wall (not over a window, door or tall piece), hanging off that wall block
      const picture = () => {
        for (const s of shuffle([0, 1, 2, 3], prng)) {
          const [lo, hi] = sideRange(s), bl = [...blocked(s, true), ...tallOn[s]];
          for (const u of [(lo + hi) / 2, lo + 0.9, hi - 0.9, (lo + hi) / 2 - 0.6, (lo + hi) / 2 + 0.6]) {
            if (u < lo + 0.5 || u > hi - 0.5 || bl.some(([a0, a1]) => u + 0.4 > a0 && u - 0.4 < a1)) continue;
            const yy = y + 1.55, [x, z, yaw] = spot(s, u, 0);
            const back = s === 0 ? [x, z - 0.1] : s === 1 ? [x, z + 0.1] : s === 2 ? [x - 0.1, z] : [x + 0.1, z];
            const wid = wallAt(back[0], yy, back[1]);
            if (wid === undefined) continue;
            prop('picture', x, yy, z, yaw + (prng() - 0.5) * 0.04, 1, null, 0, wid);
            return;
          }
        }
      };
      const sides = shuffle([0, 1, 2, 3], prng);
      if (b.cond === 2) {   // ruin: rubble heaps, a few crates, a wardrobe or shelf flat on its face
        for (let k = 0; k < 2; k++) { const at = freeSpot(0.8, 0.8, R.x0 + prng() * W, R.z0 + prng() * D, 0); if (at) prop('rubble', at[0], y, at[1], prng() * 6.28, 0.8 + prng() * 0.5); }
        for (let k = 0, n = Math.floor(prng() * 3); k < n; k++) { const at = freeSpot(0.4, 0.4, R.x0 + prng() * W, R.z0 + prng() * D); if (at) { prop('crate', at[0], y, at[1], prng() * 6.28, 0.8 + prng() * 0.3); occ.push([at[0] - 0.4, at[1] - 0.4, at[0] + 0.4, at[1] + 0.4]); } }
        if (prng() < 0.5) { const r = place(prng() < 0.5 ? 'wardrobe' : 'shelf', sides); if (r) { r.p.tilt = Math.PI / 2; r.p.pivot = r.p.t === 'wardrobe' ? 0.3 : 0.18; } }
        if (prng() < 0.5) { const at = freeSpot(0.3, 0.3, cx, cz); if (at) prop('chair', at[0], y, at[1], prng() * 6.28, 1, null, 0).tilt = Math.PI / 2; }
        continue;
      }
      const picked = b.cond === 1 ? 0.25 : 0;   // chance a piece has gone
      const maybe = (fn) => (prng() >= picked ? fn() : null);
      const kind = look.annex || look.hall || look.barn ? 'store' : up ? (R.floor === 1 && b.storeys === 3 ? 'living' : 'bed') : ground.length === 1 ? (b.storeys >= 2 ? 'kitchen' : 'cottage') : R === doorRoom ? 'kitchen' : b.storeys >= 2 ? 'living' : 'bed';
      R.kind = kind;
      if (kind === 'kitchen' || kind === 'cottage') {
        if (kind === 'cottage') maybe(() => place('bed', sides, 'corner'));
        maybe(() => place(prng() < 0.7 ? 'dresser' : 'shelf', sides));
        const tb = table(kind === 'kitchen' && W * D > 14 ? 4 : 2);
        if (tb && prng() < 0.45) rug(tb[0], tb[1], tb[2] === 0);
        if (kind === 'kitchen' && b.storeys >= 2 && ground.length === 1) maybe(() => place('armchair', sides));
        if (b.cond === 1 && prng() < 0.5) place(prng() < 0.5 ? 'sacks' : 'crate', sides, 'corner');
      } else if (kind === 'living') {
        const so = maybe(() => place('sofa', sides));
        if (so) {   // rug in front of the sofa, an armchair facing across it
          const [ox, oz] = so.s === 0 ? [0, 1] : so.s === 1 ? [0, -1] : so.s === 2 ? [1, 0] : [-1, 0];
          rug(so.p.x + ox * 1.25, so.p.z + oz * 1.25, so.s < 2);
          const opp = so.s ^ 1;
          maybe(() => place('armchair', [opp, ...sides.filter((s) => s !== opp && s !== so.s)]));
        } else maybe(() => place('armchair', sides));
        maybe(() => place('shelf', sides));
        if (prng() < 0.5) table(2);
      } else if (kind === 'bed') {
        const bd = place('bed', sides, 'corner');
        maybe(() => place('wardrobe', sides));
        if (bd && prng() < 0.6) {   // rug beside the bed
          const [ox, oz] = bd.s < 2 ? [Math.sign(cx - bd.p.x) || 1, 0] : [0, Math.sign(cz - bd.p.z) || 1];
          rug(bd.p.x + ox * 1.3, bd.p.z + oz * 1.3, bd.s >= 2);
        }
        if (prng() < 0.6) { const at = freeSpot(0.3, 0.3, cx, cz); if (at) { const c = prop('chair', at[0], y, at[1], prng() * 6.28, 1, null, 0, up ? under(at[0], at[1]) : -1); occ.push([at[0] - 0.3, at[1] - 0.3, at[0] + 0.3, at[1] + 0.3]); if (b.cond === 1 && prng() < 0.3) { c.tilt = Math.PI / 2; c.pivot = 0.2; } } }
        if (b.cond === 1 && prng() < 0.4) place('crate', sides, 'corner');
      } else {   // store: workbench, crates (some stacked), sacks, a shelf
        maybe(() => place('workbench', sides));
        for (let k = 0, n = 1 + Math.floor(prng() * 3); k < n; k++) {
          const r = place('crate', sides, 'corner');
          if (r && prng() < 0.4) prop('crate', r.p.x, y + 0.62, r.p.z, r.p.yaw + (prng() - 0.5) * 0.5, 0.85);
        }
        maybe(() => place('sacks', sides, 'corner'));
        maybe(() => place('shelf', sides));
      }
      if (kind !== 'store' && prng() < (b.cond === 0 ? 0.85 : 0.4)) picture();
    }
  }

  // ---------- Signature props (SIGNATURE) ----------
  // A seeded level's own landmarks and details, by its land: milestones along the roads, wayside shrines at the
  // verges, benches and market stalls in town, firewood and clay jars against house walls, a hay cart and a trough in
  // the farmyards; now and then a chapel by a road, a windmill on a rise, a water tower by town, a ruined arch out in
  // the open, a summit cross on an alpine top; on the islands a lighthouse on a headland, beach huts, rowing boats
  // drawn up on the sand and lobster pots by the jetties. Before the trees, so they keep off them. Own stream. A
  // layout without a shape (1337, the base maps, the editor's projects) gets none: they stay to the byte.
  if (layout.shape) {
    const sr = mulberry32((seed ^ 0x5bd1e995) >>> 0), K = B.key, ALP = K === 'alpineWinter' || K === 'alpineSummer';
    const pick = (a) => a[Math.floor(sr() * a.length)], between = (a, b) => a + Math.floor(sr() * (b - a + 1));
    const live = buildings.filter((b) => !turnedBld.has(b) && b.cond !== 2 && !b.look?.annex);
    const doorAt = doors.filter((d) => d.boxId >= 0).map((d) => { const bx = boxes[d.boxId]; return [(bx.min[0] + bx.max[0]) / 2, (bx.min[2] + bx.max[2]) / 2]; });
    const inSite = (x, z, pad) => sites.some((st) => Math.hypot(x - st.x, z - st.z) < st.inner + pad);
    const inTown = (x, z, pad = 0) => settlements.some((t) => Math.hypot(x - t.x, z - t.z) < t.r + pad);
    // the world box of t at (x, z) turned by yaw
    const foot = (t, x, z, yaw) => {
      const [mn, mx] = SIGNATURE[t];
      let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
      for (const a of [mn[0], mx[0]]) for (const b of [mn[2], mx[2]]) { const [wx, wz] = turnXZ(a, b, yaw); x0 = Math.min(x0, x + wx); x1 = Math.max(x1, x + wx); z0 = Math.min(z0, z + wz); z1 = Math.max(z1, z + wz); }
      return [x0, z0, x1, z1];
    };
    // somewhere t stands at (x, z): on the map, on dry ground (or the beach: lo), level enough, off roads, fields,
    // what's built (rects and boxes) and the flag squares unless asked
    const fits = (t, x, z, yaw, { m = 0.4, road = 0.6, slope = 0.5, lo = 0.4, site = 4, town = true } = {}) => {
      const [x0, z0, x1, z1] = foot(t, x, z, yaw);
      if (Math.max(-x0, x1, -z0, z1) > PLAY_BOUND - 4) return false;
      if (overlaps(x0, z0, x1, z1, m) || (road !== null && rectNearRoad(x0, z0, x1, z1, road)) || inPlot(x, z, Math.max(x1 - x0, z1 - z0) / 2 + 0.5) || onPiste(x, z, 1)) return false;
      if (site !== null && inSite(x, z, site) && !(town && inTown(x, z))) return false;
      let h0 = Infinity, h1 = -Infinity;
      for (const [hx, hz] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1], [x, z]]) { const h = heightAt(hx, hz); h0 = Math.min(h0, h); h1 = Math.max(h1, h); }
      if (h0 < lo || h1 - h0 > slope) return false;
      for (const bx of boxes) if (bx.max[0] > x0 - m && bx.min[0] < x1 + m && bx.max[2] > z0 - m && bx.min[2] < z1 + m) return false;
      return true;
    };
    const put = (t, x, z, yaw) => {
      const [mn, mx, surface] = SIGNATURE[t], [x0, z0, x1, z1] = foot(t, x, z, yaw);
      let y = Infinity;   // (the foot at the lowest corner: a big one sinks into the slope rather than standing over it)
      for (const [hx, hz] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1], [x, z]]) y = Math.min(y, heightAt(hx, hz));
      const p = prop(t, x, y, z, yaw, 1);
      p.boxId = addBox(x0, y + mn[1], z0, x1, y + mx[1], z1, KIND.PROP, 0);
      Object.assign(boxes[p.boxId], { prop: t, propObj: p, surface });
      rects.push([x0, z0, x1, z1]);
      return p;
    };
    // up to n of t, each where try(k) says (returns [x, z, yaw] or null), within tries
    const place = (t, n, at, tries = 60) => {
      let made = 0;
      for (let k = 0; k < tries && made < n; k++) { const s = at(); if (s && fits(t, ...s.slice(0, 3), s[3])) { put(t, s[0], s[1], s[2]); made++; } }
      return made;
    };
    const quarter = () => Math.floor(sr() * 4) * Math.PI / 2;
    const faceTo = (dx, dz) => Math.atan2(-dx, -dz);   // the yaw that turns a prop's front (-z) toward (dx, dz)
    // a point on a road's verge, off d metres to one side, facing the road: [x, z, yaw]
    const verge = (d, keepOut = true) => {
      const rs = roads.filter((r) => !r.ring && r.pts.length > 8);
      if (!rs.length) return null;
      const r = pick(rs), i = 2 + Math.floor(sr() * (r.pts.length - 4)), q = r.pts[i], q2 = r.pts[i + 1];
      if (r.spans?.some(([a, b]) => i >= a - 3 && i <= b + 3)) return null;   // (not on a bridge or its ramps)
      const tx = q2[0] - q[0], tz = q2[1] - q[1], tl = Math.hypot(tx, tz) || 1, side = sr() < 0.5 ? -1 : 1;
      const nx = -tz / tl * side, nz = tx / tl * side, x = q[0] + nx * d, z = q[1] + nz * d;
      if (keepOut && inTown(x, z, 10)) return null;
      return [x, z, faceTo(-nx, -nz)];
    };
    // beside a house wall, outside, off its doors: [x, z, yaw] with the prop's back to the wall
    const byWall = (from = live, gap = 0.75) => {
      if (!from.length) return null;
      const b = pick(from), wi = Math.floor(sr() * 4), u = 0.15 + sr() * 0.7;
      const [x, z, ox, oz] = wi === 0 ? [b.x0 + (b.x1 - b.x0) * u, b.z0 - gap, 0, -1] : wi === 1 ? [b.x0 + (b.x1 - b.x0) * u, b.z1 + gap, 0, 1]
        : wi === 2 ? [b.x0 - gap, b.z0 + (b.z1 - b.z0) * u, -1, 0] : [b.x1 + gap, b.z0 + (b.z1 - b.z0) * u, 1, 0];
      if (doorAt.some(([dx, dz]) => Math.hypot(dx - x, dz - z) < 2.6)) return null;
      return [x, z, faceTo(ox, oz), { m: 0.15, site: null }];
    };
    const near = (cx, cz, r0, r1) => { const a = sr() * Math.PI * 2, d = r0 + sr() * (r1 - r0); return [cx + Math.cos(a) * d, cz + Math.sin(a) * d, a]; };
    const towns = settlements.filter(Boolean);
    const squares = streets.filter((st) => st.pts.length === 1 && st.half > 3).map((st) => ({ x: st.pts[0][0], z: st.pts[0][1], r: st.half }));   // (each town's middle patch; a village has none)
    const yards = farms.filter((fm) => !fm.dropped);

    // along the roads, out of town: milestones, and wayside shrines (not in the desert)
    place('milestone', between(2, 4) + (MS > 1 ? 2 : 0), () => verge(ROAD_HALF + 1.1), 80);
    if (K !== 'desert') place('shrine', between(1, 3) + (MS > 1 ? 1 : 0), () => { const v = verge(ROAD_HALF + 1.6); return v && [v[0], v[1], v[2] + (sr() - 0.5) * 0.3]; }, 80);
    // in town: benches by the square or along the streets, stalls on the square
    for (const sq of squares.filter((q) => q.r > 7)) {   // (a town's square: its middle patch and the two beside it; off the roads crossing it)
      const patches = squares.filter((q) => Math.hypot(q.x - sq.x, q.z - sq.z) < sq.r);
      place('market_stall', between(1, 3), () => {   // (the square is paved, so it counts as road: the roads themselves are kept off by hand)
        const q = pick(patches), [x, z] = near(q.x, q.z, q.r * 0.2, q.r * 0.9);
        if (Math.hypot(x - sq.x, z - sq.z) < 3.5 || roads.some((r) => !r.infantry && r.pts.some((p, i) => i && segDist(x, z, r.pts[i - 1], p) < ROAD_HALF + 2))) return null;
        return [x, z, faceTo(sq.x - x, sq.z - z), { road: null, site: 6 }];
      }, 80);
      place('bench', between(1, 2), () => { const [x, z] = near(sq.x, sq.z, sq.r + 0.6, sq.r + 2.2); return [x, z, faceTo(sq.x - x, sq.z - z), { road: 0.3, site: 6 }]; }, 40);
    }
    if (towns.length) place('bench', between(1, 3), () => { const s = byWall(live.filter((b) => inTown((b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2)), 0.6); return s; }, 60);
    // against the houses: firewood (not the desert's), clay jars (the desert's and the islands')
    if (K !== 'desert') place('firewood', between(2, 5) + (ALP ? 2 : 0), () => byWall(), 80);
    if (K === 'desert' || K === 'islands') place('clay_jars', between(3, 6), () => byWall(), 80);
    // the farmyards: a hay cart and a trough each, now and then
    for (const fm of yards) {
      if (sr() < 0.7) place('hay_cart', 1, () => { const [x, z] = near(fm.x, fm.z, 6, fm.r * 0.8); return [x, z, quarter() + (sr() - 0.5) * 0.4, { site: null }]; }, 30);
      if (sr() < 0.6) place('trough', 1, () => { const [x, z] = near(fm.x, fm.z, 5, fm.r * 0.7); return [x, z, quarter() + (sr() - 0.5) * 0.3, { site: null }]; }, 30);
    }
    if (!yards.length && K !== 'islands') place('trough', between(0, 1), () => { const v = verge(ROAD_HALF + 1.4); return v; }, 40);
    // landmarks, at most one of each: away from the flags, on open ground
    const open = (t, pad, extra = {}) => () => {
      const x = (sr() * 2 - 1) * (PLAY_BOUND - 20), z = (sr() * 2 - 1) * (PLAY_BOUND - 20);
      if (hqs.some((h) => Math.hypot(h.x - x, h.z - z) < 60 * MS) || flags.some((f) => Math.hypot(f.x - x, f.z - z) < pad)) return null;
      return [x, z, quarter(), { slope: 0.7, site: 8, ...extra }];
    };
    if ((K === 'countryside' || K === 'alpineSummer' || K === 'islands') && sr() < 0.6) place('chapel', 1, () => {   // by a road, the door to it
      const v = verge(ROAD_HALF + 6.5, false);
      if (!v || flags.some((f) => Math.hypot(f.x - v[0], f.z - v[1]) < 30)) return null;
      return [v[0], v[1], Math.round(v[2] / (Math.PI / 2)) * Math.PI / 2, { slope: 0.8, site: 6 }];
    }, 120);
    if (K === 'countryside' && sr() < 0.55) place('windmill', 1, () => {   // on a rise: the highest of a few tries
      let best = null;
      for (let k = 0; k < 12; k++) { const s = open('windmill', 45)(); if (s && fits('windmill', s[0], s[1], s[2], s[3]) && (!best || heightAt(s[0], s[1]) > heightAt(best[0], best[1]))) best = s; }
      return best;
    }, 6);
    if ((K === 'desert' && sr() < 0.75) || (K === 'countryside' && sr() < 0.35)) place('water_tower', 1, () => {
      const t = towns.length ? pick(towns) : null;
      if (!t) return open('water_tower', 35)();
      const [x, z] = near(t.x, t.z, t.r + 4, t.r + 18);
      return [x, z, sr() * 6.28, { slope: 0.8, site: 4 }];
    }, 80);
    if ((K === 'desert' && sr() < 0.7) || (K === 'countryside' && sr() < 0.3) || (K === 'islands' && sr() < 0.3)) place('ruined_arch', 1, open('ruined_arch', 40), 120);
    if (ALP) {   // the high tops, off the masts' pads: the highest spots of a few draws
      const want = between(1, 2);
      for (let n = 0; n < want; n++) {
        let best = null;
        for (let k = 0; k < 200; k++) {
          const x = (sr() * 2 - 1) * (PLAY_BOUND - 10), z = (sr() * 2 - 1) * (PLAY_BOUND - 10), y = heightAt(x, z);
          if (best && y <= best[3]) continue;
          if (summits.some((m) => Math.hypot(m.x - x, m.z - z) < 50) || props.some((p) => p.t === 'summit_cross' && Math.hypot(p.x - x, p.z - z) < 120)) continue;
          if (fits('summit_cross', x, z, 0, { slope: 0.6 })) best = [x, z, sr() * 6.28, y];
        }
        if (best) put('summit_cross', best[0], best[1], best[2]);
      }
    }
    // the islands: a lighthouse on a headland, beach huts and boats on the sand, lobster pots by the jetties
    if (IS) {
      const coast = (lo, hi) => {   // a point on some island's coast at a height in [lo, hi], with the sea's direction
        const o = pick(isles), a = sr() * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
        let d = o.r * 0.4;
        while (d < o.r * 1.6 && heightAt(o.x + ca * d, o.z + sa * d) > hi) d += 0.5;
        const x = o.x + ca * d, z = o.z + sa * d, y = heightAt(x, z);
        return y >= lo && y <= hi ? [x, z, ca, sa] : null;
      };
      place('lighthouse', 1, () => {   // a headland: high ground with the sea close below
        const o = pick(isles), a = sr() * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
        let d = o.r * 0.4;
        while (d < o.r * 1.6 && heightAt(o.x + ca * (d + 8), o.z + sa * (d + 8)) > 0.2) d += 1;
        const x = o.x + ca * d, z = o.z + sa * d;
        return heightAt(x, z) > 2 ? [x, z, sr() * 6.28, { slope: 1.2, site: 10 }] : null;
      }, 200);
      place('beach_hut', between(2, 4), () => { const c = coast(1.0, 2.6); return c && [c[0] - c[2] * 3, c[1] - c[3] * 3, Math.round(faceTo(c[2], c[3]) / (Math.PI / 2)) * Math.PI / 2, { slope: 0.6, lo: 0.8 }]; }, 120);
      place('rowboat', between(2, 4), () => { const c = coast(0.35, 1.1); return c && [c[0], c[1], faceTo(c[2], c[3]) + (sr() - 0.5) * 0.6, { slope: 0.7, lo: 0.25, road: 0.3 }]; }, 150);
      for (const j of jetties) if (sr() < 0.8) place('lobster_pots', 1, () => {
        const [x, z] = near(j.a[0], j.a[1], 2.5, 6);
        return [x, z, sr() * 6.28, { lo: 0.5, slope: 0.6, road: 0.3, site: null }];
      }, 30);
    }
  }

  // Trees (collision trunk + render data). Types: 0 pine, 1 broadleaf, 2 birch
  const trees = [];
  for (const fm of farms) if (fm.ring && !fm.dropped) {   // the tree on the turning circle's island
    const x = fm.x + 0.3, z = fm.z - 0.2, y = heightAt(x, z), hgt = 8 + rng() * 3;
    const tr = { x, y, z, h: hgt, r: 3.2 + rng() * 0.8, type: 1, seed: rng() };
    tr.boxId = addBox(x - 0.25, y - 0.5, z - 0.25, x + 0.25, y + hgt * 0.75, z + 0.25, KIND.TRUNK, 0);
    trees.push(tr);
  }
  // the desert (B.trees.palm): palms where there's water or people - round the oasis, along the wadi's banks, in the
  // town's yards - and acacias standing alone out in the sand; no forests. Own stream.
  const plantTree = (x, z, type, hgt, r, seedV) => {
    const y = heightAt(x, z), tr = { x, y, z, h: hgt, r, type, seed: seedV };
    tr.boxId = addBox(x - 0.25, y - 0.5, z - 0.25, x + 0.25, y + hgt * 0.75, z + 0.25, KIND.TRUNK, 0);
    trees.push(tr);
  };
  if (B.trees.palm) {
    const pr = mulberry32((seed ^ 0x7f4a7c15) >>> 0);
    const free = (x, z, m = 1) => Math.abs(x) < PLAY_BOUND + 8 && Math.abs(z) < PLAY_BOUND + 8 && !overlaps(x - m, z - m, x + m, z + m, 1) && !nearRoad(x, z, 2.5) && !onPiste(x, z, 2) && !trees.some((t) => Math.abs(t.x - x) < 2.2 && Math.abs(t.z - z) < 2.2);
    const palm = (x, z) => plantTree(x, z, 4, 8 + pr() * 5, 3.2 + pr() * 1.2, pr());
    if (oasis) for (let k = 0, n = 0; k < 120 && n < 24; k++) {
      const a = pr() * Math.PI * 2, d = oasis.r * (1.05 + pr() * 0.75), x = oasis.x + Math.cos(a) * d, z = oasis.z + Math.sin(a) * d;
      if (heightAt(x, z) > 0.3 && free(x, z) && !sites.some((st) => Math.hypot(x - st.x, z - st.z) < st.inner)) { palm(x, z); n++; }
    }
    for (let k = 0, n = 0; k < 2500 && n < 70; k++) {   // along the wadi
      const [x, z] = RF.at((pr() * 2 - 1) * PLAY_BOUND * (river.angle ? 1.4 : 1), (pr() < 0.5 ? -1 : 1) * rw * (5.5 + pr() * 9));
      if (heightAt(x, z) > 0.5 && free(x, z) && !sites.some((st) => Math.hypot(x - st.x, z - st.z) < st.inner)) { palm(x, z); n++; }
    }
    if (town) for (let k = 0, n = 0; k < 900 && n < 22; k++) {   // in town: yards, the square's edge
      const a = pr() * Math.PI * 2, d = Math.sqrt(pr()) * (town.r + 6), x = town.x + Math.cos(a) * d, z = town.z + Math.sin(a) * d;
      if (heightAt(x, z) > 0.5 && free(x, z, 1.3)) { palm(x, z); n++; }
    }
    for (let k = 0, n = 0; k < 4000 && n < 110; k++) {   // acacias, alone in the open
      const x = (pr() * 2 - 1) * (PLAY_BOUND + 8), z = (pr() * 2 - 1) * (PLAY_BOUND + 8);
      if (heightAt(x, z) < 1 || !free(x, z) || sites.some((st) => Math.hypot(x - st.x, z - st.z) < st.inner + 4) || trees.some((t) => Math.hypot(t.x - x, t.z - z) < 14)) continue;
      plantTree(x, z, 5, 4.5 + pr() * 2.5, 3 + pr() * 1.4, pr()); n++;
    }
  }
  // the archipelago (B.trees.coast): palms along the beaches, leaning out over the sand in loose groves. Own stream.
  if (B.trees.coast) {
    const cr = mulberry32((seed ^ 0x6b43a9b5) >>> 0);
    const free = (x, z) => Math.abs(x) < PLAY_BOUND + 8 && Math.abs(z) < PLAY_BOUND + 8 && !overlaps(x - 1, z - 1, x + 1, z + 1, 1) && !nearRoad(x, z, 2.5) && !trees.some((t) => Math.abs(t.x - x) < 2.6 && Math.abs(t.z - z) < 2.6);
    for (let k = 0, n = 0; k < 9000 * AREA && n < 170 * AREA; k++) {
      const x = (cr() * 2 - 1) * (PLAY_BOUND + 8), z = (cr() * 2 - 1) * (PLAY_BOUND + 8), y = heightAt(x, z);
      if (y < 0.7 || y > 3.2 || fbm(x * 0.03, z * 0.03, seed + 81, 2) < 0.42) continue;   // the beach and just above it, in groves
      if (sites.some((st) => Math.hypot(x - st.x, z - st.z) < st.inner) || !free(x, z)) continue;
      plantTree(x, z, 4, 7 + cr() * 6, 3 + cr() * 1.3, cr()); n++;
    }
  }
  let ttries = B.trees.palm ? Infinity : 0;
  while (trees.length < (CO ? 900 : 1500) * AREA && ttries++ < 26000 * AREA) {   // (a coast: more open country - heath and gorse on the windswept land)   // (counts by area: a bigger level, as many trees to the hectare)
    const x = (rng() * 2 - 1) * (PLAY_BOUND + 10), z = (rng() * 2 - 1) * (PLAY_BOUND + 10);
    const y = heightAt(x, z);
    if (y < 0.7) continue;
    if (AL && y > (B.snowLine ? B.snowLine - 10 : 60) + (fbm(x * 0.02, z * 0.02, seed + 91, 2) - 0.5) * 16) continue;   // (alpine: the treeline - bare rock and snow above it)
    if (sites.some((s) => Math.hypot(x - s.x, z - s.z) < s.inner + 4)) continue;
    if (clearings.some(([cx, cz, r]) => Math.hypot(x - cx, z - cz) < r)) continue;
    if (CO) { const cd = CO.coastDist(x, z); if (y < 3 || cd < 9 || (cd < 45 && rng() < 0.75 - cd / 80) || normalAt(x, z)[1] < 0.82) continue; }   // (a coast: none on the cliffs or the rock, few on the windswept clifftops)
    if (overlaps(x - 1, z - 1, x + 1, z + 1, 1) || nearRoad(x, z, 2.5) || inPlot(x, z, 3) || onPiste(x, z, 2)) continue;
    // clustering: dense forests + sparse meadow trees
    const forest = fbm(x * 0.011, z * 0.011, seed + 99, 3);
    if (forest < 0.42 && rng() > 0.06) continue;
    const highland = smoothstep(8, 22, y);
    const r0 = rng();
    const TR = B.trees, type = r0 < TR.pine + highland * TR.pineHigh ? 0 : r0 < TR.broadleaf ? 1 : 2;
    const hgt = type === 0 ? 8 + rng() * 9 : type === 1 ? 6.5 + rng() * 5.5 : 7 + rng() * 5;
    const tr = { x, y, z, h: hgt, r: type === 0 ? 2.0 + rng() * 1.1 : type === 1 ? 2.8 + rng() * 1.6 : 1.7 + rng() * 0.8, type, seed: rng() };
    tr.boxId = addBox(x - 0.25, y - 0.5, z - 0.25, x + 0.25, y + hgt * 0.75, z + 0.25, KIND.TRUNK, 0);
    trees.push(tr);
  }
  // Bushes & undergrowth (visual only, provide concealment)
  const bushes = [];
  let btries = 0;
  const bushMax = (B.trees.palm ? 650 : 2200) * AREA;   // desert: scattered thorn scrub, no undergrowth
  while (bushes.length < bushMax && btries++ < 20000 * AREA) {
    const x = (rng() * 2 - 1) * (PLAY_BOUND + 6), z = (rng() * 2 - 1) * (PLAY_BOUND + 6);
    const y = heightAt(x, z);
    if (y < 0.5) continue;
    if (sites.some((s) => Math.hypot(x - s.x, z - s.z) < s.inner - 4)) continue;
    if (CO && (y < 2.2 || normalAt(x, z)[1] < 0.72)) continue;   // (a coast: gorse on the clifftops, none on the rock)
    if (overlaps(x - 0.8, z - 0.8, x + 0.8, z + 0.8, 0.3) || nearRoad(x, z, 0.8) || inPlot(x, z, 1.2) || onPiste(x, z, 1)) continue;
    const forest = fbm(x * 0.011, z * 0.011, seed + 99, 3);
    if (!B.trees.palm && forest < 0.38 && rng() > 0.25) continue;
    bushes.push({ x, y, z, h: 0.7 + rng() * 1.1, r: 0.8 + rng() * 1.0, type: 3, seed: rng() });
  }

  for (const f of flags) {
  // barbed wire where a defender would string it: flanking the roads into town (the road itself left open, like a
  // checkpoint) and across the open approaches facing the nearest other flags and HQs. Never among the trees
  // (placed after them: the forest field is high round most towns, and trees only keep off the inner ring), on steep
  // ground or in water; a loose coil or two at the ends of the runs.
  const openGround = (x, z) => {
    if (heightAt(x, z) < 0.4 || inPlot(x, z, 1.5)) return false;
    let n = 0;
    for (const t of trees) { const d = Math.hypot(t.x - x, t.z - z); if (d < 3.5 || (d < 10 && ++n > 2)) return false; }
    return Math.abs(heightAt(x + 1.5, z) - heightAt(x - 1.5, z)) < 1.1 && Math.abs(heightAt(x, z + 1.5) - heightAt(x, z - 1.5)) < 1.1;
  };
  const ends = [];
  const wireRun = (x, z, a, n) => {   // n coils end to end along the ring tangent at angle a, centred on (x, z)
    const tx = -Math.sin(a), tz = Math.cos(a);
    let laid = 0;
    for (let j = 0; j < n; j++) {
      const o = (j - (n - 1) / 2) * 3.9, wx = x + tx * o, wz = z + tz * o;
      if (!openGround(wx, wz) || !free(wx, wz, 1.8, 0.2)) continue;
      prop('wire', wx, heightAt(wx, wz), wz, Math.PI / 2 - a + (prng() - 0.5) * 0.12, 1); claim(wx, wz, 2.2, 2.2);
      laid++;
      if (j === 0 || j === n - 1) ends.push([wx, wz, a, j === 0 ? -1 : 1]);
    }
    return laid;
  };
  { // road entries: where a road crosses the 36 m ring, a run of two coils on each verge
    const rr = 36, entries = [];
    for (const r of roads) for (let i = 1; i < r.pts.length; i++) {
      const [x0, z0] = r.pts[i - 1], [x1, z1] = r.pts[i], d0 = Math.hypot(x0 - f.x, z0 - f.z), d1 = Math.hypot(x1 - f.x, z1 - f.z);
      if ((d0 - rr) * (d1 - rr) > 0) continue;
      const t = (rr - d0) / (d1 - d0 || 1), ex = x0 + (x1 - x0) * t, ez = z0 + (z1 - z0) * t;
      if (entries.some((e) => Math.hypot(e[0] - ex, e[1] - ez) < 12)) continue;
      entries.push([ex, ez, x1 - x0, z1 - z0]);
    }
    for (const [ex, ez, dx, dz] of entries) {
      if (prng() < 0.25) continue;   // not every road is wired
      const dl = Math.hypot(dx, dz) || 1, nx = -dz / dl, nz = dx / dl;   // across the road
      const off = ROAD_HALF + 2.3 + 1.95;   // the inner coil ends just off the verge
      for (const s of [-1, 1]) wireRun(ex + nx * off * s, ez + nz * off * s, Math.atan2(-nx, nz), 2);   // laid along (nx, nz)
    }
  }
  { // open approaches: runs of three coils facing the nearest other sites
    const threats = [...flags.filter((o) => o !== f), ...hqs].map((o) => [Math.atan2(o.z - f.z, o.x - f.x), Math.hypot(o.x - f.x, o.z - f.z)]).sort((p, q) => p[1] - q[1]).slice(0, 4);
    for (const [ta] of threats) {
      for (let k = 0; k < 24; k++) {
        const a = ta + (prng() - 0.5) * 1.3, d = 32 + prng() * 11, x = f.x + Math.cos(a) * d, z = f.z + Math.sin(a) * d;
        if (!openGround(x, z) || !free(x, z, 1.8, 0.2)) continue;
        if (wireRun(x, z, a, 3) >= 2) break;
      }
    }
  }
  for (let k = 0; k < 2 && ends.length; k++) {   // a loose coil past the end of a run, as if left over
    const [x, z, a, s] = ends[Math.floor(prng() * ends.length)], tx = -Math.sin(a) * s, tz = Math.cos(a) * s;
    const wx = x + tx * 4.6 + Math.cos(a) * (prng() - 0.5) * 3, wz = z + tz * 4.6 + Math.sin(a) * (prng() - 0.5) * 3;
    if (!openGround(wx, wz) || !free(wx, wz, 1.8, 0.2)) continue;
    prop('wire', wx, heightAt(wx, wz), wz, prng() * 6.28, 1); claim(wx, wz, 2.2, 2.2);
  }
  }

  // ---------- Forest dressing and outcrops (own stream: the trees and bushes above don't move) ----------
  // ferns in clumps round tree bases; fallen logs in the woods (low cover: a collider along x or z); stumps at the
  // forest edges; boulder outcrops on the steepest ground (ridges, ravine sides, river cliffs)
  {
    const nr = mulberry32((seed ^ 0x6c8e9cf5) >>> 0);
    // (nor on the railway's way: a stump had stood between the rails - RAIL.half + the cars' overhang)
    const onRail = (x, z, r) => railways.some((rw) => rw.pts.some((p, i) => (i & 1) === 0 && Math.abs(p[2] - z) < r + 5 && Math.hypot(p[0] - x, p[2] - z) < r + 2.6));
    const clear = (x, z, r) => heightAt(x, z) > 0.6 && !onRail(x, z, r) && !inPlot(x, z, r + 1) && !overlaps(x - r, z - r, x + r, z + r, 0.4) && !nearRoad(x, z, r + 0.6) && !onPiste(x, z, r) && !sites.some((st) => Math.hypot(x - st.x, z - st.z) < st.inner + 4);
    const trunkNear = (x, z, r) => trees.some((t) => Math.abs(t.x - x) < r && Math.abs(t.z - z) < r && Math.hypot(t.x - x, t.z - z) < r);
    let ferns = 0;
    for (const t of trees) {
      if (ferns >= 420 * AREA || nr() > 0.32) continue;
      for (let k = 0, n = 1 + Math.floor(nr() * 3); k < n; k++) {
        const a = nr() * 6.283, d = 0.9 + nr() * 2.2, x = t.x + Math.cos(a) * d, z = t.z + Math.sin(a) * d;
        if (!clear(x, z, 0.5)) continue;
        prop('fern', x, heightAt(x, z) - 0.03, z, nr() * 6.283, 0.75 + nr() * 0.55); ferns++;
      }
    }
    for (let k = 0, tries = 0; k < 34 * AREA && tries < 3000 * AREA; tries++) {   // fallen logs, in among the trees
      const t = trees[Math.floor(nr() * trees.length)], a = nr() * 6.283, x = t.x + Math.cos(a) * (2.5 + nr() * 3), z = t.z + Math.sin(a) * (2.5 + nr() * 3);
      const alongX = nr() < 0.5, hx = alongX ? 2.1 : 0.32, hz = alongX ? 0.32 : 2.1;
      if (!clear(x, z, 2.2) || trunkNear(x, z, 2.6)) continue;
      const y0 = Math.min(heightAt(x - (alongX ? 1.8 : 0), z - (alongX ? 0 : 1.8)), heightAt(x + (alongX ? 1.8 : 0), z + (alongX ? 0 : 1.8)), heightAt(x, z));
      if (Math.max(heightAt(x - (alongX ? 1.8 : 0), z - (alongX ? 0 : 1.8)), heightAt(x + (alongX ? 1.8 : 0), z + (alongX ? 0 : 1.8))) - y0 > 0.8) continue;   // not across a steep slope
      prop('log', x, y0 - 0.06, z, (alongX ? 0 : Math.PI / 2) + (nr() < 0.5 ? 0 : Math.PI) + (nr() - 0.5) * 0.08, 1, [hx, hz, 0.5]);
      claim(x, z, hx, hz); k++;
    }
    for (let k = 0, tries = 0; k < 40 * AREA && tries < 3000 * AREA; tries++) {   // stumps where the wood thins out
      const t = trees[Math.floor(nr() * trees.length)], a = nr() * 6.283, x = t.x + Math.cos(a) * (4 + nr() * 6), z = t.z + Math.sin(a) * (4 + nr() * 6);
      if (!clear(x, z, 0.5) || trunkNear(x, z, 1.5)) continue;
      prop('stump', x, heightAt(x, z) - 0.05, z, nr() * 6.283, 0.8 + nr() * 0.5); k++;
    }
    // outcrops: the steepest ground (sampled on a grid) gets a cluster of half-buried boulders
    const steep = [];
    for (let x = -PLAY_BOUND + 8; x < PLAY_BOUND - 8; x += 6) for (let z = -PLAY_BOUND + 8; z < PLAY_BOUND - 8; z += 6) {
      const g = Math.hypot(heightAt(x + 2, z) - heightAt(x - 2, z), heightAt(x, z + 2) - heightAt(x, z - 2)) / 4;
      if (g > 0.55 && heightAt(x, z) > 1.2) steep.push([g + nr() * 0.3, x, z]);
    }
    steep.sort((a, b) => b[0] - a[0]);
    let outcrops = 0;
    for (const [, x, z] of steep) {
      if (outcrops >= 28 * AREA) break;
      if (!clear(x, z, 2.5) || trunkNear(x, z, 2.5)) continue;
      for (let k = 0, n = 2 + Math.floor(nr() * 3); k < n; k++) {
        const bx = x + (nr() - 0.5) * 3.2, bz = z + (nr() - 0.5) * 3.2, sc = 1.0 + nr() * 1.4;
        if (!clear(bx, bz, sc * 0.8)) continue;
        prop('rock_' + 'abc'[Math.floor(nr() * 3)], bx, heightAt(bx, bz) - 0.35 * sc, bz, nr() * 6.28, sc, [0.75 * sc, 0.75 * sc, 1.0 * sc]);
        claim(bx, bz, sc * 0.9);
      }
      outcrops++;
    }
  }

  // the railway's way kept clear: no tree or bush whose crown reaches over the train (TRAIN's cars are 3 m wide)
  for (const rw of railways) {
    const near = (x, z, m) => { for (let i = 0; i < rw.pts.length; i += 2) { const p = rw.pts[i]; if (Math.abs(p[2] - z) < m + 4 && Math.hypot(p[0] - x, p[2] - z) < m) return true; } return false; };
    for (let i = trees.length - 1; i >= 0; i--) if (near(trees[i].x, trees[i].z, 2.6 + (trees[i].r || 2) * 0.9)) trees.splice(i, 1);
    for (let i = bushes.length - 1; i >= 0; i--) if (near(bushes[i].x, bushes[i].z, 2.4)) bushes.splice(i, 1);
  }
  settleStruts(boxes, bridges, heightAt);   // (struts buried since: a gorge track's fill over the gorge's lip)
  // bridge piers reach the ground under them (a later bridge's end ramp can trim the bank an earlier pier stood on)
  for (const br of bridges) for (const pid of br.piers) {
    const b = boxes[pid];
    if (b.strut) continue;   // (settleStruts)
    const g = heightAt((b.min[0] + b.max[0]) / 2, (b.min[2] + b.max[2]) / 2) - 0.6;
    if (g < b.min[1]) b.min[1] = g;
  }

  // the turned houses (placeTurned), turned now that everything is built: their boxes take the frame (local boxes,
  // world bounds), their doors and the buildings know it, their lamps and furniture are carried out - a collider no
  // building owns stays square, its middle carried (and its sides swapped where the turn is nearer a quarter)
  const frames = freeFrames;
  for (const T of turned) {
    const f = T.f, fr = frames.push({ ox: f.ox, oz: f.oz, c: f.c, s: f.s, yaw: f.yaw }) - 1, mine = new Set(), own = new Set();
    for (let k = T.from; k < T.to; k++) { mine.add(k); buildings[k].fr = fr; }
    for (const b of boxes) if (mine.has(b.building)) { own.add(b.id); b.fr = fr; b.lmin = b.min.slice(); b.lmax = b.max.slice(); [b.min, b.max] = worldBounds(f, b.lmin, b.lmax); }
    for (const d of doors) if (mine.has(d.building)) d.fr = fr;
    const carry = (b) => {
      const cx = (b.min[0] + b.max[0]) / 2, cz = (b.min[2] + b.max[2]) / 2, wx = toWorldX(f, cx, cz), wz = toWorldZ(f, cx, cz);
      let hx = (b.max[0] - b.min[0]) / 2, hz = (b.max[2] - b.min[2]) / 2;
      if (Math.abs(f.s) > Math.abs(f.c)) [hx, hz] = [hz, hx];
      b.min[0] = wx - hx; b.max[0] = wx + hx; b.min[2] = wz - hz; b.max[2] = wz + hz;
    };
    for (const p of props) {
      if (!own.has(p.boxId) && !own.has(p.support) && !mine.has(propBld.get(p))) continue;
      const x = toWorldX(f, p.x, p.z), z = toWorldZ(f, p.x, p.z);
      p.x = x; p.z = z; p.yaw = Math.atan2(Math.sin(p.yaw + f.yaw), Math.cos(p.yaw + f.yaw));
      if (p.boxId >= 0 && !own.has(p.boxId)) carry(boxes[p.boxId]);
    }
    for (const l of lamps) {
      if (!own.has(l.boxId)) continue;
      const x = toWorldX(f, l.x, l.z), z = toWorldZ(f, l.x, l.z), ax = f.c * l.ax - f.s * l.az, az = f.s * l.ax + f.c * l.az;
      l.x = x; l.z = z; l.ax = ax; l.az = az;
    }
  }
  return withSkirt({
    ...(frames.length ? { frames } : {}),
    level: layout.key, name: layout.name, seed, biome: B.key, snowDepth: B.snow || 0, size: MAP_SIZE, res: MAP_RES, cell: CELL, half: HALF, playBound: PLAY_BOUND, heights, iceY,
    doors,
    wires: props.filter((p) => p.t === 'wire').map((p) => ({ x: p.x, y: p.y, z: p.z, ux: Math.cos(p.yaw), uz: -Math.sin(p.yaw) })),
    plots, farms: farms.filter((fm) => !fm.dropped).map((fm) => ({ x: fm.x, z: fm.z, flag: fm.flag ? fm.flag.id : -1 })),
    cableLines, pistes, oil, fort, radar, ...(railways.length ? { railways } : {}), ...(CO ? { coast: true } : {}), ...(battery ? { battery } : {}),
    town: town && { flag: town.flag, x: town.x, z: town.z, r: town.r, streets: town.streets },
    // the road-distance index's points: more than the roads' (a town's square and streets are in it too), and physics reads it
    roadPts: [...roadGrid.values()].flat(),
    boxes, buildings, flags, hqs, towers, dormant, fences, posts, trees, bushes, lamps, ammo, bagWalls, vehicleSpawns, jetties, viaducts: viaducts.map((v) => v.slice(0, 4)), roads, props, powerSpans, bridges, vehOnly,
  }, rawHeight, edgeHill);
}
// the railway's boxes and the heights they're set to once the edge hills are off ({ y0, y1 }, or a pier's { at, y1 }:
// down to the ground there): kept beside the boxes, not on them, so the map's data keeps its shape
const railSeat = new WeakMap();
// the edge hills off, and the land beyond the square (shared/skirt.js): the generator's own terrain carried on out
function withSkirt(data, raw, hill) {
  easeEdge(data, hill);
  // the railway's deck, piers and pieces set to its rails and the ground as they end up: easeEdge lowers a box by how
  // far the ground under it came down, which over water (held at its floor) is less than the hill - a deck by the
  // combat line had been left up to 1.5 m over the rails, its pieces with it, and no engineer could reach a cut there
  for (const b of data.boxes) {
    const s = railSeat.get(b);
    if (!s) continue;
    b.max[1] = s.y1; b.min[1] = s.at ? Math.min(s.y1 - 0.5, raw(s.at[0], s.at[1]) - hill(s.at[0], s.at[1]) - 0.6) : s.y0;
  }
  data.skirt = buildSkirt(data, (x, z) => raw(x, z) - hill(x, z));
  seatOutside(data);
  return data;
}

// A live map over generateMap's data, which becomes the map's own (play writes into it: craters, shoved boxes, hp).
// A map's oil fields, forts and radar stations. The data's oil / fort / radar is null, one landmark (as the generator
// places them: one each, round a flag) or a list of them (the level editor puts more down): kept that way so every map,
// saved file and editor project made before stays to the byte (no migration, the fingerprints standing). Read them
// with this, or the live map's oils / forts / radars.
export const landmarks = (v) => (v == null ? [] : Array.isArray(v) ? v : [v]);
export function liveMap(data) {
  const { dormant, bridges, heights, iceY } = data;
  let boxes = data.boxes;
  let frames = data.frames || NO_FRAMES;   // (placeBox adds to it) buildings turned to any angle (shared/frames.js); generated maps have none
  const HALF = data.half, HASH_DIM = Math.ceil(data.size / HASH_CELL);
  const iceHoles = [];   // (deformCrater adds to it: blasts on frozen water open it)
  const { heightAt, solidAt, normalAt } = groundOf(heights, data.size, data.res, iceY, iceHoles, data.skirt || null);
  // the alpine maps' hydro dam (shared/dam.js), out past the combat area: worked out here from the map's own data (its
  // heights, HQs and skirt: comparisons and the skirt's + and *, so every engine gets the same) and made solid - its
  // colliders appended after the map's own boxes (ghost landmarks: the client draws the dam's models), on a copy, so
  // the data the server sends stays as it was
  // (and the countryside maps' power station, shared/plant.js, and the desert's refinery, shared/refinery.js, the same way)
  const site = { biome: data.biome, hqs: data.hqs, half: data.half, skirt: data.skirt, playBound: data.playBound, oil: data.oil, heightAt };   // (oil: where the oil field's export line leaves, the refinery's end of it)
  const dam = damSite(site), plant = plantSite(site), refinery = refinerySite(site), rocket = rocketSite(site, refinery);   // (the launch pad opposite the refinery: shared/rocket.js)
  const wreck = wreckSite(data, heightAt);   // (the crashed airliner inside the combat area: shared/wreck.js)
  for (const [cols, tag] of [[dam && damColliders(dam), 'dam'], [plant && plantColliders(plant), 'plant'], [refinery && refineryColliders(refinery), 'refinery'], [rocket && rocketColliders(rocket), 'rocket'], [wreck && wreckColliders(wreck), 'wreck']]) {
    if (!cols) continue;
    if (boxes === data.boxes) boxes = boxes.slice();
    for (const [x0, y0, z0, x1, y1, z1] of cols) {
      const id = boxes.length;
      boxes.push({ id, min: [x0, y0, z0], max: [x1, y1, z1], kind: KIND.LANDMARK, hp: 0, maxHp: 0, destructible: false, building: -1, color: null, ghost: true, surface: 'stone', [tag]: true, showpiece: true });
    }
  }
  const roadGrid = new Map();
  for (const p of data.roadPts) {
    const k = (Math.floor(p[0] / 8) + 64) * 256 + Math.floor(p[1] / 8) + 64;
    (roadGrid.get(k) || roadGrid.set(k, []).get(k)).push(p);
  }
  // ---------- Spatial hash ----------
  const grid = new Array(HASH_DIM * HASH_DIM);
  for (let i = 0; i < grid.length; i++) grid[i] = [];
  const cellOf = (v) => clamp(Math.floor((v + HALF) / HASH_CELL), 0, HASH_DIM - 1);
  for (const b of boxes) {
    if (b.kind === KIND.FENCE) continue;   // vehicle-only: soldiers, bullets and everything else never see these
    for (let gz = cellOf(b.min[2]); gz <= cellOf(b.max[2]); gz++)
      for (let gx = cellOf(b.min[0]); gx <= cellOf(b.max[0]); gx++) grid[gz * HASH_DIM + gx].push(b.id);
  }
  // the railway's deck slabs (generateMap: a box a step of the line, along the axes, its top 0.12 m under the rails):
  // marked railDeck, and each line's steps that have one in rw.slab - the client draws the deck turned along the line
  // (drawTrack) and not these, whose corners stepped out sideways along a line crossing at an angle, a saw edge
  for (const rw of data.railways || []) {
    const P = rw.pts, slab = rw.slab = new Uint8Array(P.length);
    for (let i = 0; i + 1 < P.length; i++) {
      if (!rw.deck[i] || !rw.deck[i + 1]) continue;
      const x = (P[i][0] + P[i + 1][0]) / 2, z = (P[i][2] + P[i + 1][2]) / 2, top = Math.min(P[i][1], P[i + 1][1]) - 0.12;
      for (const id of grid[cellOf(z) * HASH_DIM + cellOf(x)]) {
        const b = boxes[id];
        if (b.kind === KIND.LANDMARK && !b.destructible && Math.abs(b.max[1] - top) < 0.05 && Math.abs(b.max[1] - b.min[1] - 0.78) < 0.05
          && b.min[0] <= x && b.max[0] >= x && b.min[2] <= z && b.max[2] >= z) { b.railDeck = true; slab[i] = 1; }
      }
    }
  }
  const alive = new Uint8Array(boxes.length).fill(1);
  for (const id of dormant) alive[id] = 0;   // fallen masts appear when a mast comes down
  // a box moved bodily (a container shoved by a blast): its corner to (x0, y0, z0), same size; the spatial hash and
  // its prop follow. b.home keeps where it stood (resetMap puts it back)
  function moveBox(id, x0, y0, z0) {
    const b = boxes[id];
    if (!b.home) b.home = [b.min[0], b.min[1], b.min[2]];
    for (let gz = cellOf(b.min[2]); gz <= cellOf(b.max[2]); gz++) for (let gx = cellOf(b.min[0]); gx <= cellOf(b.max[0]); gx++) {
      const cell = grid[gz * HASH_DIM + gx], k = cell.indexOf(id); if (k >= 0) cell.splice(k, 1);
    }
    const sx = b.max[0] - b.min[0], sy = b.max[1] - b.min[1], sz = b.max[2] - b.min[2];
    if (b.fr !== undefined) {   // a container turned to any angle (the level editor): its own frame goes along, worked out from where it stood
      const f = frames[b.fr];
      if (!b.frHome) b.frHome = [f.ox, f.oz, b.lmin[1], b.lmax[1]];
      const dx = x0 - b.home[0], dy = y0 - b.home[1], dz = z0 - b.home[2];
      f.ox = b.frHome[0] + dx; f.oz = b.frHome[1] + dz; b.lmin = [b.lmin[0], b.frHome[2] + dy, b.lmin[2]]; b.lmax = [b.lmax[0], b.frHome[3] + dy, b.lmax[2]];
    }
    b.min = [x0, y0, z0]; b.max = [x0 + sx, y0 + sy, z0 + sz];
    for (let gz = cellOf(b.min[2]); gz <= cellOf(b.max[2]); gz++) for (let gx = cellOf(b.min[0]); gx <= cellOf(b.max[0]); gx++) grid[gz * HASH_DIM + gx].push(id);
    if (b.propObj) { b.propObj.x = x0 + sx / 2; b.propObj.z = z0 + sz / 2; b.propObj.y = y0 - (b.propBase || 0); }
  }
  // a container set down off a transport's sling (shared/sling.js), turned any way: its foot's middle at (cx, y0, cz), its
  // long side along the frame's x (c, s: cos and -sin of its yaw, the server's own numbers). It gets a frame of its own;
  // b.orig keeps how the map had it (homeBox, resetMap), b.placed says it stands where a pilot left it
  const hashBox = (b, add) => {
    for (let gz = cellOf(b.min[2]); gz <= cellOf(b.max[2]); gz++) for (let gx = cellOf(b.min[0]); gx <= cellOf(b.max[0]); gx++) {
      const cell = grid[gz * HASH_DIM + gx];
      if (add) cell.push(b.id); else { const k = cell.indexOf(b.id); if (k >= 0) cell.splice(k, 1); }
    }
  };
  function placeBox(id, cx, y0, cz, c, s) {
    const b = boxes[id], p = b.propObj;
    if (!b.orig) {
      if (b.home) moveBox(id, b.home[0], b.home[1], b.home[2]);
      b.orig = { min: b.min, max: b.max, fr: b.fr, lmin: b.lmin, lmax: b.lmax, prop: p ? [p.x, p.y, p.z, p.yaw] : null };
    }
    const O = b.orig, lo = O.lmin || O.min, hi = O.lmax || O.max, dx = (hi[0] - lo[0]) / 2, dz = (hi[2] - lo[2]) / 2;
    const long = Math.max(dx, dz), short = Math.min(dx, dz), h = hi[1] - lo[1];
    hashBox(b, false);
    if (b.ownFr === undefined) {
      if (frames === NO_FRAMES) frames = live.frames = [];
      b.ownFr = frames.length; frames.push({ ox: 0, oz: 0, c: 1, s: 0, yaw: 0 });
    }
    const f = frames[b.ownFr];
    f.ox = cx; f.oz = cz; f.c = c; f.s = s; f.yaw = Math.atan2(-s, c);   // (yaw: for drawing alone)
    b.fr = b.ownFr; b.lmin = [-long, y0, -short]; b.lmax = [long, y0 + h, short];
    [b.min, b.max] = worldBounds(f, b.lmin, b.lmax);
    b.placed = true;
    hashBox(b, true);
    if (p) { p.x = cx; p.y = y0 - (b.propBase || 0); p.z = cz; p.yaw = f.yaw; }
  }
  function homeBox(id) {   // back as the map had it
    const b = boxes[id], O = b.orig, p = b.propObj;
    if (!O) return;
    hashBox(b, false);
    b.min = O.min; b.max = O.max; b.fr = O.fr; b.lmin = O.lmin; b.lmax = O.lmax; b.orig = null; b.placed = false;
    hashBox(b, true);
    if (p && O.prop) [p.x, p.y, p.z, p.yaw] = O.prop;
  }
  const stamp = new Uint32Array(boxes.length);
  let stampId = 1;

  function queryBoxes(minx, miny, minz, maxx, maxy, maxz, out) {
    out.length = 0;
    stampId++;
    const gx0 = cellOf(minx), gx1 = cellOf(maxx), gz0 = cellOf(minz), gz1 = cellOf(maxz);
    for (let gz = gz0; gz <= gz1; gz++) for (let gx = gx0; gx <= gx1; gx++) {
      const cell = grid[gz * HASH_DIM + gx];
      for (let k = 0; k < cell.length; k++) {
        const id = cell[k];
        if (stamp[id] === stampId || !alive[id]) continue;
        stamp[id] = stampId;
        const b = boxes[id];
        if (b.min[0] < maxx && b.max[0] > minx && b.min[1] < maxy && b.max[1] > miny && b.min[2] < maxz && b.max[2] > minz
          && (b.fr === undefined || framedOverlaps(frames[b.fr], b, minx, minz, maxx, maxz))) out.push(b);
      }
    }
    return out;
  }

  const tmpN = [0, 0, 0];
  // Raycast against boxes + terrain. Returns {t, kind:'box'|'terrain'|null, box, n}
  function raycast(ox, oy, oz, dx, dy, dz, maxT, ignoreTrunks = false) {
    const res = { t: maxT, kind: null, box: null, n: [0, 1, 0] };
    // --- boxes via 2D DDA ---
    stampId++;
    let gx = cellOf(ox), gz = cellOf(oz);
    const stepX = dx > 0 ? 1 : -1, stepZ = dz > 0 ? 1 : -1;
    const nextBX = (gx + (dx > 0 ? 1 : 0)) * HASH_CELL - HALF, nextBZ = (gz + (dz > 0 ? 1 : 0)) * HASH_CELL - HALF;
    let tMaxX = Math.abs(dx) < 1e-9 ? Infinity : (nextBX - ox) / dx;
    let tMaxZ = Math.abs(dz) < 1e-9 ? Infinity : (nextBZ - oz) / dz;
    const tDX = Math.abs(dx) < 1e-9 ? Infinity : HASH_CELL / Math.abs(dx);
    const tDZ = Math.abs(dz) < 1e-9 ? Infinity : HASH_CELL / Math.abs(dz);
    let tCell = 0;
    for (let it = 0; it < 400; it++) {
      const cell = grid[gz * HASH_DIM + gx];
      for (let k = 0; k < cell.length; k++) {
        const id = cell[k];
        if (stamp[id] === stampId || !alive[id]) continue;
        stamp[id] = stampId;
        const b = boxes[id];
        if (ignoreTrunks && b.kind === KIND.TRUNK) continue;
        let t;
        if (b.fr === undefined) t = rayAABB(ox, oy, oz, dx, dy, dz, b.min[0], b.min[1], b.min[2], b.max[0], b.max[1], b.max[2], res.t, tmpN);
        else {   // a framed box: the ray into its frame (a turn keeps t), the normal back out
          const f = frames[b.fr];
          t = rayAABB(toLocalX(f, ox, oz), oy, toLocalZ(f, ox, oz), f.c * dx + f.s * dz, dy, f.c * dz - f.s * dx, b.lmin[0], b.lmin[1], b.lmin[2], b.lmax[0], b.lmax[1], b.lmax[2], res.t, tmpN);
          if (t >= 0) { const nx = tmpN[0], nz = tmpN[2]; tmpN[0] = f.c * nx - f.s * nz; tmpN[2] = f.s * nx + f.c * nz; }
        }
        if (t >= 0 && b.ramp) {   // a deck ramp: entering through the air above its slope, find where the ray meets the slope
          const R = b.ramp, sl = (R.yb - R.ya) / (R.ub - R.ua), da = R.alongX ? dx : dz;
          const f0 = oy + dy * t - boxTop(b, ox + dx * t, oz + dz * t), rate = dy - sl * da;
          if (f0 > 1e-4) {
            const t1 = rate < 0 ? t - f0 / rate : -1, x1 = ox + dx * t1, z1 = oz + dz * t1;
            if (t1 >= 0 && x1 >= b.min[0] - 1e-4 && x1 <= b.max[0] + 1e-4 && z1 >= b.min[2] - 1e-4 && z1 <= b.max[2] + 1e-4) {
              const l = Math.hypot(sl, 1); t = t1; tmpN[0] = R.alongX ? -sl / l : 0; tmpN[1] = 1 / l; tmpN[2] = R.alongX ? 0 : -sl / l;
            } else t = -1;
          }
        }
        if (t >= 0 && t < res.t) { res.t = t; res.kind = 'box'; res.box = b; res.n[0] = tmpN[0]; res.n[1] = tmpN[1]; res.n[2] = tmpN[2]; }
      }
      tCell = Math.min(tMaxX, tMaxZ);
      if (tCell > res.t) break;
      if (tMaxX < tMaxZ) { gx += stepX; tMaxX += tDX; } else { gz += stepZ; tMaxZ += tDZ; }
      if (gx < 0 || gz < 0 || gx >= HASH_DIM || gz >= HASH_DIM) break;
    }
    // --- terrain march ---
    const step = 0.8;
    let prevT = 0;
    for (let t = step; t <= res.t + step; t += step) {
      const tt = Math.min(t, res.t);
      const x = ox + dx * tt, y = oy + dy * tt, z = oz + dz * tt;
      if (y < solidAt(x, z)) {
        let a = prevT, b = tt;
        for (let i = 0; i < 10; i++) {
          const m = (a + b) * 0.5;
          if (oy + dy * m < solidAt(ox + dx * m, oz + dz * m)) b = m; else a = m;
        }
        if (b < res.t || res.kind === null) {
          res.t = b; res.kind = 'terrain'; res.box = null;
          normalAt(ox + dx * b, oz + dz * b, res.n);
        }
        break;
      }
      prevT = tt;
      if (tt >= res.t) break;
    }
    return res;
  }

  // Line of sight helper
  function visible(ax, ay, az, bx, by, bz) {
    const dx = bx - ax, dy = by - ay, dz = bz - az;
    const L = Math.hypot(dx, dy, dz);
    if (L < 1e-4) return true;
    const r = raycast(ax, ay, az, dx / L, dy / L, dz / L, L);
    return r.kind === null;
  }

  // ground under (x, z) for something at height y: terrain, or the top of an intact bridge deck it is on/above
  const gTmp = [];
  function groundAt(x, z, y) {
    let g = solidAt(x, z);   // frozen water carries whatever's on it (but for the holes blasts broke in it)
    if (!bridges.length || y < g - 0.5) return g;
    for (const b of queryBoxes(x - 0.02, y - 3, z - 0.02, x + 0.02, y + 0.9, z + 0.02, gTmp)) {
      if (b.kind === KIND.BRIDGE && !b.pier && !b.rail) { const t = boxTop(b, x, z); if (t > g && t <= y + 0.9) g = t; }
    }
    return g;
  }

  // one literal, every field named: an object put together key by key is slower to read in the sim's hot loops
  // (a new field of generateMap's goes here too: test/maps.test.js)
  const live = {
    level: data.level, name: data.name, seed: data.seed, biome: data.biome, snowDepth: data.snowDepth, roadDist: roadDistIn(roadGrid), routeVersion: 0, size: data.size, res: data.res, cell: data.cell, half: HALF, playBound: data.playBound, heights, origHeights: heights.slice(), heightAt, normalAt,
    skirt: data.skirt || null, hardBound: hardBound(data),   // (the land beyond the combat area and the hard limit out in it: shared/skirt.js)
    doors: data.doors,
    wires: data.wires,
    plots: data.plots, farms: data.farms,
    moveBox, placeBox, homeBox, loose: boxes.filter((b) => b.shove),   // (loose: the containers, which blasts shove and an HC-40 lifts)
    cableLines: data.cableLines, ...(data.railways ? { railways: data.railways } : {}), ...(data.coast ? { coast: data.coast } : {}), ...(data.battery ? { battery: data.battery } : {}), pistes: data.pistes, iceY, iceHoles, solidAt, oil: data.oil, fort: data.fort, radar: data.radar,
    // the landmarks as lists, which is how everything reads them (landmarks(): the data's field is one or a list)
    oils: landmarks(data.oil), forts: landmarks(data.fort), radars: landmarks(data.radar),
    town: data.town, pavedDist: pavedDistIn(data.town?.streets || []),
    frames: data.frames, nearestXZ: (b, x, z, out) => nearestXZ(frames, b, x, z, out),
    boxes, dam, plant, refinery, rocket, wreck, buildings: data.buildings, flags: data.flags, hqs: data.hqs, towers: data.towers, dormant, fences: data.fences, posts: data.posts, trees: data.trees, bushes: data.bushes, lamps: data.lamps, ammo: data.ammo, bagWalls: data.bagWalls, vehicleSpawns: data.vehicleSpawns, jetties: data.jetties, viaducts: data.viaducts, roads: data.roads, props: data.props, powerSpans: data.powerSpans, bridges, groundAt, vehOnly: data.vehOnly, alive, queryBoxes, raycast, visible, craters: [],
    roadPts: data.roadPts,
    base: data.base || null,   // (a strike round's defenders' base: shared/gen/base.js, laid out on the server)
  };
  return live;
}

// Apply destruction to boxes; returns list of destroyed ids (incl. collapsed roofs).
// Walkable top of a box at (x, z). Bridge deck sections are ramps: their top runs linearly from one section boundary
// to the next (b.ramp), so a span is one smooth slope instead of a staircase; the box itself (max[1] = the higher end)
// stays the coarse bound for queries. Evaluated on the section's plane, extended a little past its ends, so a player
// overlapping two sections gets the same height from both.
export function boxTop(b, x, z) {
  const R = b.ramp;
  if (!R) return b.max[1];
  const t = clamp(((R.alongX ? x : z) - R.ua) / (R.ub - R.ua), -0.5, 1.5);
  return R.ya + (R.yb - R.ya) * t;
}

const nearTmp = [0, 0];
// spare: box ids the blast leaves alone (the railway's track under the armoured train's own shells: Game.explode); bomb:
// a bomber's bomb, the only blast that breaks bombOnly blocks (a strike round's AA bunkers: shared/gen/base.js)
export function damageBoxesInRadius(map, x, y, z, radius, dmg, out = [], spare = null, bomb = false) {
  const near = map.queryBoxes(x - radius, y - radius, z - radius, x + radius, y + radius, z + radius, []);
  const touched = new Set();
  for (const b of near) {
    if (!b.destructible || spare?.has(b.id) || (b.bombOnly && !bomb)) continue;
    const [cx, cz] = map.nearestXZ(b, x, z, nearTmp), cy = clamp(y, b.min[1], b.max[1]);
    const d = Math.hypot(cx - x, cy - y, cz - z);
    if (d > radius) continue;
    b.hp -= dmg * (1 - (d / radius) * 0.7);
    if (b.hp <= 0) { destroyBox(map, b.id, out); if (b.building >= 0) touched.add(b.building); }
  }
  for (const bi of touched) checkCollapse(map, bi, out);
  if (out.length) settleStructures(map, out);
  return out;
}

export function damageBox(map, id, dmg, out = []) {
  const b = map.boxes[id];
  if (!b || !b.destructible || b.rocketOnly || b.bombOnly || !map.alive[id]) return out;   // mast fundaments: explosives only; an AA bunker's concrete: bombs only
  b.hp -= dmg;
  if (b.hp <= 0) { destroyBox(map, id, out); if (b.building >= 0) checkCollapse(map, b.building, out); settleStructures(map, out); }
  return out;
}

export function destroyBox(map, id, out) {
  if (!map.alive[id]) return;
  map.alive[id] = 0;
  if (map.boxes[id].ramp) map.routeVersion++;
  map.boxes[id].hp = 0;
  out.push(id);
}

// Point on a curved sandbag wall at arc length s, offset `off` metres outward: [x, z, tangentX, tangentZ]
export function bagWallPoint(w, s, off) {
  const th = w.a0 + s / w.R, r = w.R + w.wob * Math.sin(th * 7 + w.ph) + off;
  return [w.ox + Math.cos(th) * r, w.oz + Math.sin(th) * r, -Math.sin(th), Math.cos(th)];
}

// ---------- Structural support ----------
// Blocks stand on the ground (wall foundations, crates, sandbags) or rest on supported blocks below.
// A block may also hang sideways off supported neighbours, but only for a short span (lintels over
// doors/windows, roof tiles between walls). Anything left unsupported collapses: it is destroyed and
// flagged in out.fell so clients can show it falling. Server-side; clients just apply DESTROY events.
const STRUCT = new Set([KIND.WALL, KIND.ROOF, KIND.CRATE, KIND.SANDBAG, KIND.SLAB, KIND.BRIDGE, KIND.GLASS]);
const SPAN = { [KIND.WALL]: 2, [KIND.ROOF]: 2, [KIND.CRATE]: 0, [KIND.SANDBAG]: 0, [KIND.SLAB]: 3, [KIND.BRIDGE]: 2, [KIND.GLASS]: 1 };
function buildSupport(map) {
  const n = map.boxes.length, eps = 0.03, tmp = [];
  const S = { grounded: new Uint8Array(n), above: [], side: [], span: new Uint8Array(n), ids: [] };
  for (let i = 0; i < n; i++) { S.above.push([]); S.side.push([]); }
  const ov = (a0, a1, b0, b1) => Math.min(a1, b1) - Math.max(a0, b0);
  for (const b of map.boxes) {
    if (!STRUCT.has(b.kind)) continue;
    S.ids.push(b.id);
    S.span[b.id] = b.span ?? SPAN[b.kind];   // bridge decks: as far as their nearest pier or bank
    let below = false;
    for (const o of map.queryBoxes(b.min[0] - eps, b.min[1] - eps, b.min[2] - eps, b.max[0] + eps, b.max[1] + eps, b.max[2] + eps, tmp)) {
      if (o.id === b.id || !STRUCT.has(o.kind)) continue;
      if (b.building >= 0 && o.building >= 0 && o.building !== b.building) continue;   // an annex doesn't hold up the house it joins
      if (!!b.flue !== !!o.flue) continue;   // a chimney breast or outside stack stands on its own: it neither holds up the house nor leans on it
      if (o.fr !== b.fr) continue;   // a turned building's blocks bear only on each other (shared/frames.js): compared in its own frame
      const bm = b.lmin || b.min, bM = b.lmax || b.max, om = o.lmin || o.min, oM = o.lmax || o.max;
      const ox = ov(bm[0], bM[0], om[0], oM[0]), oz = ov(bm[2], bM[2], om[2], oM[2]), oy = ov(bm[1], bM[1], om[1], oM[1]);
      if (Math.abs(o.max[1] - b.min[1]) < eps && ox > 0.05 && oz > 0.05) { S.above[o.id].push(b.id); below = true; }      // b rests on o
      else if (oy > 0.1 && ((Math.abs(ox) < eps && oz > 0.05) || (Math.abs(oz) < eps && ox > 0.05))) S.side[b.id].push(o.id); // touching faces
    }
    const bld = b.building >= 0 ? map.buildings[b.building] : null;
    if (b.kind === KIND.ROOF || b.kind === KIND.SLAB) S.grounded[b.id] = 0;
    else if (b.kind === KIND.BRIDGE) {   // piers on the riverbed, deck ends on the banks (resting anywhere under the plank: a bank sloping away under it)
      let g = -Infinity;
      for (const fx of [0.1, 0.5, 0.9]) for (const fz of [0.1, 0.5, 0.9]) g = Math.max(g, map.heightAt(b.min[0] + (b.max[0] - b.min[0]) * fx, b.min[2] + (b.max[2] - b.min[2]) * fz));
      S.grounded[b.id] = b.min[1] <= g + 0.15 ? 1 : 0;
    }
    else if (bld) S.grounded[b.id] = b.min[1] <= bld.y0 + 0.01 ? 1 : 0;
    else S.grounded[b.id] = below ? 0 : 1;
    if (!b.destructible) S.grounded[b.id] = 1; // indestructible cover never falls
  }
  // each storey of a house: its wall blocks, and everything resting on it (settleStructures: a storey with too few
  // walls left drops what's above it, however well the rest hangs together). Chimney flues stand on their own.
  S.levels = [];
  for (const b of map.buildings) {
    const own = (ids) => (ids || []).filter((id) => !map.boxes[id].flue);
    const all = [...own(b.wallIds), ...own(b.slabIds), ...own(b.roofIds), ...own(b.glassIds), ...own(b.topIds)];
    const bounds = [b.y0, ...[...new Set(own(b.slabIds).map((id) => Math.round(map.boxes[id].min[1] * 100)))].sort((p, q) => p - q).map((v) => v / 100)];
    if (b.barn) bounds.push(b.y0 + 3.2);   // no loft floor, but the walls above the doorway's lintel still stand on the ones below
    bounds.forEach((lo, k) => {
      const hi = k + 1 < bounds.length ? bounds[k + 1] : Infinity;
      const walls = own(b.wallIds).filter((id) => map.boxes[id].min[1] >= lo - 0.05 && map.boxes[id].min[1] < hi - 0.05);
      const above = hi === Infinity ? own(b.roofIds) : all.filter((id) => map.boxes[id].min[1] >= hi - 0.05);
      if (walls.length >= 6 && above.length) S.levels.push({ walls, above });
    });
  }
  return S;
}
// a storey left with fewer than this share of its wall blocks can't carry what's above it
const LOAD_BEARING = 0.35;
export function supportCosts(map) {
  const S = map.support || (map.support = buildSupport(map));
  const cost = new Uint8Array(map.boxes.length).fill(255), alive = map.alive;
  // 0-1 BFS: resting on a supported block costs 0, hanging off a neighbour costs 1
  const dq = new Int32Array(map.boxes.length * 4); let head = map.boxes.length * 2, tail = head;
  for (const id of S.ids) if (alive[id] && S.grounded[id]) { cost[id] = 0; dq[tail++] = id; }
  while (head < tail) {
    const id = dq[head++], c = cost[id];
    for (const a of S.above[id]) if (alive[a] && cost[a] > c) { cost[a] = c; dq[--head] = a; }   // resting on a block inherits its overhang: a floor can't overhang twice
    for (const s of S.side[id]) { const nc = c + 1; if (alive[s] && nc <= S.span[s] && nc < cost[s]) { cost[s] = nc; dq[tail++] = s; } }
  }
  return cost;
}
export function settleStructures(map, out) {
  // a destroyed bridge pier takes the deck sections it carried (and their railings) down with it
  for (const br of map.bridges || []) for (const pid of br.piers) {
    if (map.alive[pid]) continue;
    for (const id of map.boxes[pid].carries || []) {
      if (!map.alive[id]) continue;
      for (const r of [id, ...(map.boxes[id].rails || [])]) {
        if (!map.alive[r]) continue;
        destroyBox(map, r, out);
        (out.fell || (out.fell = new Set())).add(r);
      }
    }
  }
  const S = map.support || (map.support = buildSupport(map));
  for (const L of S.levels) {
    if (!L.above.some((id) => map.alive[id])) continue;
    if (L.walls.reduce((n, id) => n + map.alive[id], 0) >= L.walls.length * LOAD_BEARING) continue;
    for (const id of L.above) if (map.alive[id]) { destroyBox(map, id, out); (out.fell || (out.fell = new Set())).add(id); }
  }
  const cost = supportCosts(map);
  for (const id of S.ids) {
    if (!map.alive[id] || cost[id] !== 255) continue;
    destroyBox(map, id, out);
    (out.fell || (out.fell = new Set())).add(id);
  }
  // a shut door whose frame came down goes with it (an open one is already out of the way; clients stop drawing it)
  for (const d of map.doors || []) if (map.alive[d.boxId] && !d.jambs.every((id) => map.alive[id])) { destroyBox(map, d.boxId, out); (out.fell || (out.fell = new Set())).add(d.boxId); }
  return out;
}

function checkCollapse(map, bi, out) {
  const b = map.buildings[bi];
  if (b.collapsed) return;
  const remaining = b.topIds.filter((id) => map.alive[id]).length;
  if (remaining < b.topIds.length * 0.45) {
    b.collapsed = true;
    for (const id of b.roofIds) destroyBox(map, id, out);
  }
}

// Deform terrain with an explosion crater. Deterministic: server and clients apply the same
// craters in the same order. Returns the modified grid rectangle [i0, j0, i1, j1] or null.
export function deformCrater(map, x, z, radius, depth) {
  // a blast on frozen water breaks the ice: open water there from now on (the client draws it from map.iceHoles)
  if (map.iceHoles && map.iceY != null && map.heightAt(x, z) < map.iceY) map.iceHoles.push([x, z, radius * ICE_HOLE]);
  const MAP_RES = map.res, CELL = map.cell, HALF = map.size / 2;   // (the level's grid)
  const N = MAP_RES + 1, H = map.heights;
  const i0 = Math.max(0, Math.floor((x - radius + HALF) / CELL)), i1 = Math.min(MAP_RES, Math.ceil((x + radius + HALF) / CELL));
  const j0 = Math.max(0, Math.floor((z - radius + HALF) / CELL)), j1 = Math.min(MAP_RES, Math.ceil((z + radius + HALF) / CELL));
  let changed = false;
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const vx = -HALF + i * CELL, vz = -HALF + j * CELL;
    const d = Math.hypot(vx - x, vz - z) / radius;
    if (d >= 1.25) continue;
    // keep building foundations intact
    if (map.buildings.some((b) => {
      const f = b.fr === undefined ? null : map.frames[b.fr], x = f ? toLocalX(f, vx, vz) : vx, z = f ? toLocalZ(f, vx, vz) : vz;   // (a framed one: in its own frame)
      return x > b.x0 - 1.5 && x < b.x1 + 1.5 && z > b.z0 - 1.5 && z < b.z1 + 1.5;
    })) continue;
    const k = j * N + i;
    let dh;
    if (d < 1) { const t = 1 - d * d; dh = -depth * t * t; }
    else dh = depth * 0.18 * Math.sin(((d - 1) / 0.25) * Math.PI); // raised rim
    const nh = Math.max(map.origHeights[k] - depth * 2.2, Math.max(-2.4, H[k] + dh));
    if (nh !== H[k]) { H[k] = nh; changed = true; }
  }
  map.craters.push([x, z, radius, depth]);
  return changed ? [i0, j0, i1, j1] : null;
}

// Reset destruction state (new round)
// Where a lamp's light is: the head of a post or street light (on its arm), a wall lamp, a room's bulb
export function lampHead(l) {
  if (l.kind === 'post') return [l.x, l.y + 3.9, l.z + 0.7];
  if (l.kind === 'street') return [l.x + l.ax * 1.5, l.y + 5.1, l.z + l.az * 1.5];
  if (l.kind === 'wall') return [l.x + l.ax * 0.18, l.y, l.z + l.az * 0.18];
  return [l.x, l.y, l.z];
}
// A lamp's glass, the part a bullet breaks: [dy from the head, half sizes x y z] (the client draws it there, main.js)
const LAMP_GLASS = { post: [0.15, 0.17, 0.08, 0.17], street: [0.24, 0.25, 0.1, 0.16], wall: [0, 0.08, 0.1, 0.08], room: [-0.02, 0.18, 0.1, 0.18] };
// The nearest lamp whose glass the ray from o along unit d meets within maxT, as its index in map.lamps (-1: none).
// Lamps already broken (skip: a Set of indices) and lamps whose box is gone are passed through. No trig: the same
// answer on any engine.
export function rayLamp(map, ox, oy, oz, dx, dy, dz, maxT, skip = null) {
  let best = -1, bestT = maxT;
  const lamps = map.lamps || [];
  for (let i = 0; i < lamps.length; i++) {
    const l = lamps[i];
    if (skip?.has(i) || !map.alive[l.boxId]) continue;
    const g = LAMP_GLASS[l.kind] || LAMP_GLASS.room, k = l.kind;   // (lampHead, inline: no array a lamp a shot, nothing kept on the map's data)
    const cx = k === 'street' ? l.x + l.ax * 1.5 : k === 'wall' ? l.x + l.ax * 0.18 : l.x;
    const cy = (k === 'post' ? l.y + 3.9 : k === 'street' ? l.y + 5.1 : l.y) + g[0];
    const cz = k === 'post' ? l.z + 0.7 : k === 'street' ? l.z + l.az * 1.5 : k === 'wall' ? l.z + l.az * 0.18 : l.z;
    const px = cx - ox, py = cy - oy, pz = cz - oz, along = px * dx + py * dy + pz * dz;   // cheap reject: off the ray by more than the glass
    if (along < -0.5 || along > bestT + 0.5) continue;
    const qx = px - dx * along, qy = py - dy * along, qz = pz - dz * along;
    if (qx * qx + qy * qy + qz * qz > 0.25) continue;
    const t = rayAABB(ox, oy, oz, dx, dy, dz, cx - g[1], cy - g[2], cz - g[3], cx + g[1], cy + g[2], cz + g[3], bestT);
    if (t >= 0 && t < bestT) { bestT = t; best = i; }
  }
  return best;
}

export function resetMap(map) {
  map.routeVersion++;
  map.heights.set(map.origHeights);
  map.craters.length = 0;
  if (map.iceHoles) map.iceHoles.length = 0;
  map.alive.fill(1);
  for (const id of map.dormant) map.alive[id] = 0;
  for (const t of map.towers) { t.dir = -1; t.landed = false; t.firstLost = -1; }
  for (const b of map.boxes) { b.hp = b.maxHp; if (b.orig) map.homeBox(b.id); else if (b.home) map.moveBox(b.id, b.home[0], b.home[1], b.home[2]); }   // shoved and carried containers back where they stood
  for (const b of map.buildings) b.collapsed = false;
  for (const d of map.doors || []) d.open = false;
}

// Doors (server decides, clients follow DOOR events). A door can be swung when its frame still stands; open, its
// collider is off. doorUsable: the frame (both jambs) is intact.
export const doorUsable = (map, d) => d.jambs.every((id) => map.alive[id]) && map.boxes[d.boxId].hp > 0;
// the door a soldier at s can work: within reach of its middle, frame standing, and not behind them
export function doorAt(map, s) {
  let best = null, bd = 1.9;
  const fx = -Math.sin(s.yaw), fz = -Math.cos(s.yaw);
  for (const d of map.doors || []) {
    const [cx, cz] = doorMid(map, d);
    const dx = cx - s.x, dz = cz - s.z, dist = Math.hypot(dx, dz);
    if (dist >= bd || Math.abs(s.y - d.y) > 1.2 || !doorUsable(map, d)) continue;
    if (dist > 0.7 && (dx * fx + dz * fz) / dist < 0.2) continue;
    best = d; bd = dist;
  }
  return best;
}
// a door's middle at the floor, in the world
export function doorMid(map, d) {
  const lx = d.axis === 'x' ? (d.a0 + d.a1) / 2 : d.c, lz = d.axis === 'x' ? d.c : (d.a0 + d.a1) / 2;
  if (d.fr === undefined) return [lx, lz];
  const f = map.frames[d.fr];
  return [toWorldX(f, lx, lz), toWorldZ(f, lx, lz)];
}
// which way a door opens for someone at (x, z): away from them - into the house (1) for someone outside, out of it
// (-1) for someone inside (the wall's side by its centre line, in the house's own frame for a turned house)
export function doorAway(map, d, x, z) {
  if (d.fr !== undefined) {
    const f = map.frames[d.fr], dx = x - f.ox, dz = z - f.oz;
    [x, z] = [f.c * dx + f.s * dz, -f.s * dx + f.c * dz];
  }
  const v = (d.axis === 'x' ? z : x) - d.c;
  return v * d.inward > 0 ? -1 : 1;
}
// open (swing: 1 into the house, -1 out of it; a shut door keeps the side it swung to, to swing back from) or shut
export function setDoor(map, d, open, swing = d.swing ?? 1) {
  d.open = !!open;
  if (open) d.swing = swing < 0 ? -1 : 1;
  map.alive[d.boxId] = open ? 0 : 1;
}

// ---------- Radio masts (server decides, clients follow the TOPPLE events) ----------
// Direction a mast falls once two fundaments are gone: toward the lost pair; two opposite corners lost (no side to
// lean to) send it over the corner lost first. -1 while it still stands on three.
export function towerFallDir(map, t) {
  const lost = t.feet.map((id, k) => (map.alive[id] ? -1 : k)).filter((k) => k >= 0);
  if (t.dir >= 0 || lost.length < 2) return -1;
  let sx = 0, sz = 0;
  for (const k of lost) { sx += TOWER_FEET[k][0]; sz += TOWER_FEET[k][1]; }
  if (Math.abs(sx) + Math.abs(sz) < 0.5) [sx, sz] = TOWER_FEET[t.firstLost >= 0 ? t.firstLost : lost[0]];
  return ((Math.round(Math.atan2(sz, sx) / (Math.PI / 4)) % 8) + 8) % 8;
}
// It starts to fall: the standing lattice stops blocking (the falling mast is a visual).
export function toppleTower(map, t, dir) {
  t.dir = dir;
  for (const id of t.parts) map.alive[id] = 0;
}
// It has landed: the fallen mast blocks from now on.
export function landTower(map, t) {
  if (t.dir < 0 || t.landed) return;
  t.landed = true;
  for (const id of t.fallen[t.dir]) map.alive[id] = 1;
}
