// The map as it's played: a map's plain data (built by mapgen.js on the server, sent as a file: shared/mapfile.js, server/maps.js) as a
// live map - liveMap(data): the spatial hash, queries, raycasts - with what play does to it: craters, structures coming down,
// doors, radio masts. Both sides run it, the client on the very data the server built. No generation in here: the client
// loads this file, and never mapgen.js.
import { clamp, rayAABB } from '../fieldkit/core/math.js';
import { SURFACE } from './constants.js';
import { biome } from './biomes.js';
import { damSite, damColliders } from './dam.js';
import { plantSite, plantColliders } from './plant.js';
import { refinerySite, refineryColliders } from './refinery.js';
import { rocketSite, rocketColliders } from './rocket.js';
import { wreckSite, wreckColliders } from './wreck.js';
import { outcropsOn } from './outcrops.js';
import { GARDEN, wallsOn } from './walls.js';
import { hardBound } from './skirt.js';
import { fineGround, groundOf } from './ground.js';
import { earthAt, trenchesOn } from './trenches.js';
export { groundOf };
import { framedOverlaps, nearestXZ, toLocalX, toLocalZ, toWorldX, toWorldZ, worldBounds } from './frames.js';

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
    case KIND.BRIDGE: return box.surface === 'concrete' ? SURFACE.STONE : box.surface === 'metal' ? SURFACE.METAL : SURFACE.WOOD;   // (metal: one that can't be destroyed, set in the level editor)
    case KIND.TRUNK: case KIND.CRATE: case KIND.FENCE: case KIND.SLAB: case KIND.DOOR: return SURFACE.WOOD;
    case KIND.FLOOR: return box.surface === 'wood' ? SURFACE.WOOD : SURFACE.STONE;   // (a jetty's deck)
    case KIND.SANDBAG: return SURFACE.SOFT;
    case KIND.POLE: return box.prop === 'tpole' ? SURFACE.WOOD : SURFACE.METAL;
    case KIND.PROP: return box.hay ? SURFACE.SOFT : SURFACE.METAL;
    case KIND.AMMO: return SURFACE.METAL;
    default: return box.surface === 'metal' ? SURFACE.METAL : box.surface === 'earth' ? SURFACE.SOFT : SURFACE.STONE;
  }
}
export const DOOR_W = 1.1, DOOR_H = 2.15;   // door opening (m)
export const TOWER_TICKETS = { lost: 40, gained: 20, score: 300 };   // a toppled mast: its team loses, the other gains
export const ROAD_HALF = 1.9;   // dirt road half width (m)
export const ROAD_WIDEST = 6;   // and the widest one can be made (the level editor's Road width): road.wide, half its width at each of its points, absent at the usual
export const BRIDGE_HALF = ROAD_HALF + 1.3;   // bridge deck half width: two lanes plus a walkway each side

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
export const TOWER_SECTIONS = [[0, 3.2], [10, 2.1], [20, 1.3], [30, 0.7], [34, 0.5]];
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
export const HASH_CELL = 4;
const NO_FRAMES = Object.freeze([]);

export function segDist(x, z, a, b) {
  const dx = b[0] - a[0], dz = b[1] - a[1], L2 = dx * dx + dz * dz || 1;
  const t = clamp(((x - a[0]) * dx + (z - a[1]) * dz) / L2, 0, 1);
  return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t);
}

// metres to the nearest sample point in roadGrid (8 m cells; filled as generation lays roads and streets). wide: the points of the
// roads made wider (wideRoadGrid), each with how much wider: on one it's as far as from a usual road whose edge runs where its does, so
// "within ROAD_HALF" is on the road whatever its width
export function roadDistIn(roadGrid, wide = null) {
  const usual = pointDistIn(roadGrid);
  if (!wide) return usual;
  return (x, z) => {
    let best = usual(x, z);
    const cx = Math.floor(x / 8), cz = Math.floor(z / 8);
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      const cell = wide.get((cx + dx + 64) * 256 + cz + dz + 64);
      if (cell) for (const q of cell) { const d = Math.hypot(q[0] - x, q[1] - z) - q[2]; if (d < best) best = d; }
    }
    return Math.max(0, best);
  };
}
export function wideRoadGrid(roads) {
  let grid = null;
  for (const r of roads) if (r.wide) r.pts.forEach(([x, z], i) => {
    if (!(r.wide[i] > ROAD_HALF)) return;
    const k = (Math.floor(x / 8) + 64) * 256 + Math.floor(z / 8) + 64;
    grid ||= new Map(); (grid.get(k) || grid.set(k, []).get(k)).push([x, z, r.wide[i] - ROAD_HALF]);
  });
  return grid;
}
function pointDistIn(roadGrid) {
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

// A live map over generateMap's data, which becomes the map's own (play writes into it: craters, shoved boxes, hp).
// A map's oil fields, forts and radar stations. The data's oil / fort / radar is null, one landmark (as the generator
// places them: one each, round a flag) or a list of them (the level editor puts more down): kept that way so every map,
// saved file and editor project made before stays to the byte (no migration, the fingerprints standing). Read them
// with this, or the live map's oils / forts / radars.
export const landmarks = (v) => (v == null ? [] : Array.isArray(v) ? v : [v]);
export function liveMap(data) {
  const { dormant, bridges, iceY } = data;
  // trenches (shared/trenches.js): the ground let down for them, on a copy; what stands in it is solid, added below
  const dug = trenchesOn(data.earthworks, data.heights, data.size, data.res, fineGround), heights = dug ? dug.heights : data.heights, trenches = dug ? dug.list : [];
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
  // the outcrops (shared/outcrops.js): each block a box in a frame of its own, on a copy as the showpieces' are
  const outcrops = outcropsOn(data.outcrops, heightAt);
  if (outcrops.length) {
    if (boxes === data.boxes) boxes = boxes.slice();
    frames = frames.slice();
    outcrops.forEach((o, k) => {
      for (const q of o.blocks) {
        const f = { ox: q.x, oz: q.z, c: q.c, s: q.s, yaw: Math.atan2(-q.s, q.c) }, lmin = [-q.hx, q.y0, -q.hz], lmax = [q.hx, q.y1, q.hz], [min, max] = worldBounds(f, lmin, lmax);   // (yaw: for drawing alone)
        boxes.push({ id: boxes.length, min, max, kind: KIND.LANDMARK, hp: 0, maxHp: 0, destructible: false, building: -1, color: null, ghost: true, surface: 'stone', fr: frames.length, lmin, lmax, outcrop: k, showpiece: true });
        frames.push(f);
      }
    });
  }
  if (trenches.length) {
    if (boxes === data.boxes) boxes = boxes.slice();
    if (frames === data.frames || frames === NO_FRAMES) frames = frames.slice();
    trenches.forEach((t, k) => {
      const f = { ox: t.x, oz: t.z, c: t.c, s: t.s, yaw: Math.atan2(-t.s, t.c) };
      for (const [u0, v0, u1, v1, y0, y1] of t.blocks) {
        const lmin = [u0, y0, v0], lmax = [u1, y1, v1], [min, max] = worldBounds(f, lmin, lmax);
        boxes.push({ id: boxes.length, min, max, kind: KIND.LANDMARK, hp: 0, maxHp: 0, destructible: false, building: -1, color: null, ghost: true, surface: 'earth', fr: frames.length, lmin, lmax, trench: k, showpiece: true });
      }
      frames.push(f);
    });
  }
  // the garden walls (shared/walls.js), last, so no other id moves for them: each length a box that blasts and tanks knock down
  const walls = wallsOn(data.walls, heightAt);
  if (walls.length) {
    if (boxes === data.boxes) boxes = boxes.slice();
    if (frames === data.frames || frames === NO_FRAMES) frames = frames.slice();
    for (const w of walls) {
      const f = { ox: w.x, oz: w.z, c: w.c, s: w.s, yaw: Math.atan2(-w.s, w.c) }; w.ids = [];
      for (const [u0, u1, y0, y1] of w.blocks) {
        const lmin = [u0, y0, -GARDEN.half], lmax = [u1, y1, GARDEN.half], [min, max] = worldBounds(f, lmin, lmax); w.ids.push(boxes.length);
        boxes.push({ id: boxes.length, min, max, kind: KIND.WALL, hp: GARDEN.hp, maxHp: GARDEN.hp, destructible: true, building: -1, color: null, surface: 'garden', fr: frames.length, lmin, lmax, garden: w.k, showpiece: true });
      }
      frames.push(f);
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

  // where somebody put down at (x, z) stands: the land, or in and round a trench its floor or its earth (the land's let down there)
  function footing(x, z) {
    for (const t of trenches) {
      if (Math.abs(x - t.x) > t.r + 1 || Math.abs(z - t.z) > t.r + 1) continue;
      let top = heightAt(x, z);
      for (const b of queryBoxes(x - 0.02, top - 0.1, z - 0.02, x + 0.02, top + 6, z + 0.02, gTmp)) if (b.trench !== undefined && b.max[1] > top) top = b.max[1];
      return top;
    }
    return heightAt(x, z);
  }
  // ground under (x, z) for something at height y: terrain, or the top of an intact bridge deck it is on/above, or the earth of a trench
  const gTmp = [];
  function groundAt(x, z, y) {
    let g = solidAt(x, z);   // frozen water carries whatever's on it (but for the holes blasts broke in it)
    if (y < g - 0.5) return g;
    if (trenches.length) g = Math.max(g, earthAt(trenches, x, z, y + 0.9));   // (a trench's earth, over the ground let down for it)
    if (!bridges.length) return g;
    for (const b of queryBoxes(x - 0.02, y - 3, z - 0.02, x + 0.02, y + 0.9, z + 0.02, gTmp)) {
      if (b.kind === KIND.BRIDGE && !b.pier && !b.rail) { const t = boxTop(b, x, z); if (t > g && t <= y + 0.9) g = t; }
    }
    return g;
  }

  // one literal, every field named: an object put together key by key is slower to read in the sim's hot loops
  // (a new field of generateMap's goes here too: test/maps.test.js)
  const live = {
    level: data.level, name: data.name, seed: data.seed, biome: data.biome, snowDepth: data.snowDepth, roadDist: roadDistIn(roadGrid, wideRoadGrid(data.roads)), routeVersion: 0, size: data.size, res: data.res, cell: data.cell, half: HALF, playBound: data.playBound, heights, origHeights: heights.slice(), heightAt, normalAt,
    skirt: data.skirt || null, hardBound: hardBound(data),   // (the land beyond the combat area and the hard limit out in it: shared/skirt.js)
    doors: data.doors,
    wires: data.wires,
    plots: data.plots, farms: data.farms,
    moveBox, placeBox, homeBox, loose: boxes.filter((b) => b.shove),   // (loose: the containers, which blasts shove and an HC-40 lifts)
    cableLines: data.cableLines, ...(data.saved ? { saved: data.saved } : {}), ...(data.railways ? { railways: data.railways } : {}), ...(data.coast ? { coast: data.coast } : {}), ...(data.battery ? { battery: data.battery } : {}), pistes: data.pistes, iceY, iceHoles, solidAt, oil: data.oil, fort: data.fort, radar: data.radar,
    // the landmarks as lists, which is how everything reads them (landmarks(): the data's field is one or a list)
    oils: landmarks(data.oil), forts: landmarks(data.fort), radars: landmarks(data.radar),
    town: data.town, pavedDist: pavedDistIn(data.town?.streets || []),
    frames: outcrops.length || trenches.length || walls.length ? frames : data.frames, nearestXZ: (b, x, z, out) => nearestXZ(frames, b, x, z, out),
    boxes, dam, plant, refinery, rocket, wreck, outcrops, trenches, walls, footing, shellHoles: dug ? dug.holes : [], firm: dug ? dug.firm : null, buildings: data.buildings, flags: data.flags, hqs: data.hqs, towers: data.towers, dormant, fences: data.fences, posts: data.posts, trees: data.trees, bushes: data.bushes, lamps: data.lamps, ammo: data.ammo, bagWalls: data.bagWalls, vehicleSpawns: data.vehicleSpawns, jetties: data.jetties, viaducts: data.viaducts, roads: data.roads, props: data.props, powerSpans: data.powerSpans, bridges, groundAt, vehOnly: data.vehOnly, alive, queryBoxes, raycast, visible, craters: [],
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
  const past = b.kind === KIND.BRIDGE ? 0.5 : 0;   // (a stair's slope is its whole flight's, level past its ends: switchStair in gen/castle.js)
  const t = clamp(((R.alongX ? x : z) - R.ua) / (R.ub - R.ua), -past, 1 + past);
  return R.ya + (R.yb - R.ya) * t;
}
// a section of a stair (its box `stair` with a `ramp`: switchStair in gen/castle.js) is walked as a slope and drawn as
// treads: how many this one has (each at the slope's height at its middle), and the top of the one at (x, z)
export const TREAD = 0.2;
export function treadsOf(b) {
  const R = b.ramp, i = R.alongX ? 0 : 2, len = b.max[i] - b.min[i];
  return Math.max(1, Math.round(Math.abs((R.yb - R.ya) / (R.ub - R.ua)) * len / TREAD));
}
export function treadTop(b, x, z) {
  const i = b.ramp.alongX ? 0 : 2, n = treadsOf(b), w = (b.max[i] - b.min[i]) / n, u = b.min[i] + (clamp(Math.floor(((i ? z : x) - b.min[i]) / w), 0, n - 1) + 0.5) * w;
  return boxTop(b, u, u);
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
    if (d >= 1.25 || map.firm?.[j * N + i]) continue;   // (firm: the ground let down for a trench, shared/trenches.js)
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
  if (l.kind === 'post') return [l.x + l.ax * 0.7, l.y + 3.9, l.z + l.az * 0.7];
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
    const cx = k === 'post' ? l.x + l.ax * 0.7 : k === 'street' ? l.x + l.ax * 1.5 : k === 'wall' ? l.x + l.ax * 0.18 : l.x;
    const cy = (k === 'post' ? l.y + 3.9 : k === 'street' ? l.y + 5.1 : l.y) + g[0];
    const cz = k === 'post' ? l.z + l.az * 0.7 : k === 'street' ? l.z + l.az * 1.5 : k === 'wall' ? l.z + l.az * 0.18 : l.z;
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
