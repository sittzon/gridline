// WebGL2 renderer: dynamic sun/moon with shadows, HDR + MSAA, bloom, ACES, procedural materials,
// instanced structures/soldiers/vehicles/debris, culled leaf-card foliage, grass field, water,
// rain, deformable terrain with a ground-effects splat map (tracks, scorch, churned mud).
import { cssSize } from './layout.js';
import { devFlag } from './devflags.js';
import * as SH from './shaders.js';
import { paintRoads, roadKey } from './roadtex.js';
import { stampLightGrid } from './lights.js';
import { fetchEtc2 } from './texcompress.js';
import { mat4, clamp, lerp, smoothstep } from '/fieldkit/core/math.js';
import { KIND, bagWallPoint } from '/shared/map.js';
import { GrassField, FLOOR } from './grass.js';
import { propSeed, isFuel } from '/shared/barrels.js';
import { matrixToWorld, turnCode, toLocalX, toLocalZ } from '/shared/frames.js';
// the current level's size and grid (map.size, map.res: levels can differ in size); set when the map is
let MAP_SIZE = 400, MAP_RES = 160;
import { biome } from '/shared/biomes.js';
import { farGround, ringLoops } from '/shared/skirt.js';
import { cloudBytes, CLOUD_MAP } from './cloudmap.js';
import { canopy, canopyTexels, terrainVerts, writeVerts, buildRing, ringHeights, RING_VEG, RING_ROAD } from './groundwork.js';
import { straightPicture } from '/fieldkit/assets/picture.js';
import { Rehearsal } from '/fieldkit/gfx/rehearse.js';
import { BuildPace } from '/fieldkit/gfx/buildpace.js';
import { Program, glContext, makePrograms, startPrograms, startNext, takeEarly, programsReady, whenEarlyReady } from '/fieldkit/gfx/program.js';
import { cubeGeometry, cornerGeometry, cylGeometry, sphereGeometry, capsuleGeometry, domeGeometry, pillowGeometry } from '/fieldkit/gfx/geometry.js';
import { GpuTimer } from '/fieldkit/gfx/gputimer.js';
import { extractPlanes, sphereVisible, buildSizedCells, cullCells, cullCellsBigFirst, cellContainsInstance, refitCellBounds, cellTake, castCells, fitsSlot, shownSize, diameter, overLand, cellReach } from '/fieldkit/gfx/cull.js';
import { quantizeMesh } from '/fieldkit/assets/meshpack.js';
import { loadArmsMesh } from './characters.js';
import { gpuStepsFor, simpleGroundFor } from './quality-steps.js';
import { gpuString } from '/fieldkit/quality/profile.js';
import { deviceClass, presetDensity, renderSize, absDpr } from '/fieldkit/gfx/device.js';
import { PLAIN as PLAIN_FACE, faceCfg } from './faces.js';
import { leafSprays, SPRAY_STRIDE } from './leafspray.js';
import { PassRest, reportUncaught } from './guard.js';
import { RoomLight, STEP as ROOM_STEP, W as ROOM_W } from './roomlight.js';
import { BEAMS, CONES, beamSteps, beamSun, openAir, houseNear, beamPlan, coneAir, conePlan, coneRect } from './beams.js';
import { isRubble } from './ruins.js';
import { BRICK, TORN, brokenOf, fine, tearsOf, tornSides, wallColour, wallsOf } from './masonry.js';
import { bare } from './kinds.js';
import { ChurnField, tornBy, TORN_MOST, craterBits, stumpBits, batterWalls, BATTER } from './scars.js';
import { roomBits } from './rooms.js';
import { woodPlan, mistNow, woodFloor, cratered, keepTrees } from './wood.js';
import { WoodField, WOOD_PROGRAMS } from './woodfield.js';
import { CragField, CRAG_PROGRAMS } from './cragfield.js';
import { TrenchField, MUD_PROGRAMS } from './trenchfield.js';
export { RES_TARGET, deviceClass, resScale, presetDensity, renderSize, absDpr } from '/fieldkit/gfx/device.js';

export const BOX_STRIDE = 20;
// Blender meshes on the GPU: 12 bytes a vertex (fieldkit quantizeMesh; as they come in a pack), scaled back by BOX_VS
// (uQuant). ?vq=0 loads and uploads the plain files' floats.
export const QUANT_MESHES = devFlag('vq') !== '0';
const NO_QUANT = new Float32Array([0, 0, 0, 1, 1, 1]);
export const PART_STRIDE = 16;
// The soft puffs go to the half-resolution target once they'd cover this many screens between them (overdraw):
// below it the half path's fixed cost (a depth copy, its downsample, the composite) isn't paid back
export const HALF_COVER = 3;   // (M1 Pro, 1080p: it pays from ~3 screens - 14 m from a smoke cloud - and costs ~0.1 ms below 1.5)
// How much of the screen the soft puffs cover between them (screens of overdraw: each one's disc, clipped to the screen)
// and the box round them, in NDC: [cover, x0, y0, x1, y1] (kept: read it before the next call). d: n particles
// (PART_STRIDE), V: the view-projection, k: half-heights a 1 m radius takes at 1 m, hw: height over width, cap: relief's
// size cap (uPartCap), as PART_VS applies it. A puff is a quad facing the camera, so all of it is at one depth: nearer
// than the near plane none of it is drawn, else its size on screen is exact. (One whose depth was less than its radius
// had counted as the whole screen however far to the side it was: a plume 300 m off kept the half path on, screen-wide,
// in views with next to no smoke in them - 1-1.3 ms a frame at 1080p on an M1 Pro.)
const COVER = [0, 0, 0, 0, 0];
export function softCoverage(d, n, V, eye, k, hw, near, cap = 0) {
  let cover = 0, x0 = 1, y0 = 1, x1 = -1, y1 = -1;
  for (let i = 0, o = 0; i < n; i++, o += PART_STRIDE) {
    if (d[o + 12] > 0.5 || d[o + 15] > 0.5 || d[o + 11] > 0) continue;   // (type, additive, streak: the full pass's)
    const x = d[o], y = d[o + 1], z = d[o + 2], cw = V[3] * x + V[7] * y + V[11] * z + V[15];   // clip w: the distance along the view
    if (cw <= near) continue;
    let r = d[o + 3];
    if (cap > 0 && d[o + 11] === 0) r = Math.min(r, cap * Math.sqrt((x - eye[0]) ** 2 + (y - eye[1]) ** 2 + (z - eye[2]) ** 2));
    const ry = r * k / cw, rx = ry * hw, cx = (V[0] * x + V[4] * y + V[8] * z + V[12]) / cw, cy = (V[1] * x + V[5] * y + V[9] * z + V[13]) / cw;
    const l = Math.max(-1, cx - rx), a = Math.min(1, cx + rx), b = Math.max(-1, cy - ry), t = Math.min(1, cy + ry);
    if (l >= a || b >= t) continue;
    cover += (a - l) * (t - b) * (Math.PI / 16);   // (a disc's share of its box, of the screen's 2 x 2)
    if (l < x0) x0 = l; if (a > x1) x1 = a; if (b < y0) y0 = b; if (t > y1) y1 = t;
  }
  COVER[0] = cover; COVER[1] = x0; COVER[2] = y0; COVER[3] = x1; COVER[4] = y1;
  return COVER;
}
const CLOTH_SIZE = [2.6, 1.6], PASSES3 = [0, 1, 2], PASSES2 = [0, 1];
export const MAT = { PLASTER: 0, ROOF: 1, WOOD: 2, SANDBAG: 3, CLOTH: 4, METAL: 5, SKIN: 6, EMISSIVE: 7, CONCRETE: 8, ARMOR: 9, GLASS: 10, WRECK: 11, CAMO: 12, RUBBER: 13, GEAR: 14, AMMO: 15, FLOOR: 16, ROCK: 17, TIMBER: 18, BURNT: 19, WATER: 20, STONE: 21, BOOKS: 22, WINDOW: 23, CONTAINER: 24, DECK: 25, PAINT: 26, ADOBE: 27, POLISH: 28, GUNSTEEL: 29, POLY: 30, ANOD: 31, LENS: 32, BRASS: 33, FALLS: 34, CANOPY: 35, RUIN: 36 };   // RUIN: a ruin's masonry (ruins.js).     // CANOPY: a parachute's thin fabric (canopy.js), the sun through it.  PAINT: painted steel; its wear (0..1) rides in the instance's iM2.w (ShapeWriter.box info). POLISH: a glossy floor mirroring the sky (dev: the model lab's studio plate)
// the looks of a strike round's base (shared/gen/base.js), by its blocks' surface: colour and material
const BASE_LOOK = {
  bunker: [0.46, 0.45, 0.42, 8], base: [0.6, 0.58, 0.53, 8], hangar: [0.33, 0.36, 0.27, 26], hangarRoof: [0.3, 0.32, 0.26, 26],
  fuelTank: [0.72, 0.7, 0.62, 26], mast: [0.62, 0.14, 0.1, 26], mastWhite: [0.82, 0.8, 0.76, 26], ammo: [0.28, 0.31, 0.2, 2],
  garden: [0.64, 0.61, 0.54, 36],   // a garden wall (shared/walls.js)
  castle: [0.56, 0.54, 0.5, 36],   // the coast's ruined castle (shared/gen/castle.js): weathered fieldstone
};
// Instanced primitive shapes. All fit the unit cube centred on the origin; round shapes run along local Z.
// Instance matrices may carry a taper in M[3] / M[7] (x / y cross-section scale lost toward the +Z end).
export const SHAPE = { BOX: 0, CYL: 1, SPH: 2, CAP: 3, DOME: 4 };
export const SHAPE_COUNT = 5;
const ORIGIN3 = [0, 0, 0];
// the level editor's LOD view (renderer.lodView): each level's colour over what's drawn at it - full, mid, far
const LOD_TINTS = [[0.25, 0.9, 0.35, 0.7], [1.0, 0.82, 0.15, 0.7], [1.0, 0.3, 0.22, 0.7]], NO_TINT = [0, 0, 0, 0];
// the model lab's highlight (renderer.highlight): the picked mesh pulsing magenta, everything else greyed
const HL_DIM = [0.5, 0.5, 0.5, 0.6], hlTint = [1.0, 0.2, 0.85, 0.7];
const hlPulse = () => { hlTint[3] = 0.55 + 0.3 * Math.sin(performance.now() * 0.006); return hlTint; };
// Blender-authored meshes (public/models) get shape ids after the primitives: MESH.helmet etc.
export const MESH = {};
const TREE_STRIDE = 8;
// map-wide textures keep their texels per metre on a level of another size (1024 at 400 m, 1536 at 600 m)
const mapTex = (n) => Math.min(n * 2.5, Math.round(n * MAP_SIZE / 400 / 16) * 16);
let FX_SIZE = 1024;
// ground FX (ruts, scorch, churn) at 400 m: 0.2 m texels on a desktop (cost nothing measurable over 1024: BF.bench),
// 0.4 m on phones and tablets (16 MB of memory saved)
export const fxBase = () => (deviceClass() === 'desktop' ? 2048 : 1024);   // (main.js asks a road texture of this base: roadtex.js roadTexSize)
const SHADOW_FADE = 0.3;       // shortest fade of a re-cast shadow map in over the previous one (s): low sun, re-casting often
const SHADOW_FADE_MAX = 1.6;   // longest: each fade lasts as long as the sun takes to move on a step, so they run into each other
const LAMP_PASSES = [[false], [false, true], [true]];   // (renderer.terrainLamps: the terrain's variants to draw with)
const VM_DEPTH = SH.VM_DEPTH;   // the weapon in hand's share of the depth buffer (weaponDepth)
const NEAR_BANDS = [25, 70, 140, Infinity];   // m: drawTerrainChunks
const TERRAIN_CHUNK = 16;   // terrain cells per culling chunk side (40 m)
// the smooth patch of ground round the camera (SMOOTH_GROUND in shaders.js; visual only): its half size in grid
// cells, vertices per cell side, and the width (m) at its edge over which it eases back into the coarse mesh
const SMOOTH_CELLS = 14, SMOOTH_SUB = 4, SMOOTH_FADE = 8, SMOOTH_BLOCK = 4;   // (BLOCK: cells a side of the pieces it's drawn in, those in view)
const ZERO4 = new Float32Array(4);
// how each prop mesh is shaded: colour (or a few variants picked per instance), material, extra meshes drawn with it
// the pad a depot vehicle stands on, by its type (the terrain shader's uPads .w): 0 a large asphalt bay (tank, IFV, AA gun),
// 1 a small one (jeep, TOW), 2 a helipad (both helicopters)
export const PAD_KIND = { 0: 0, 1: 1, 2: 2, 5: 0, 6: 0, 7: 2, 9: 1 };
// a red barrel's vInfo (BOX_FS mat 5): the flammable sign on its side; + 0..0.9 how charred it is, burning
export const FUEL_INFO = 77;
// props drawn along the slope of the ground under them (propLie): half their length along their own x and z, in metres
const LIES = { fence: { z: 1.5, shear: true }, wire: { x: 1.9, shear: true }, hedgehog: { x: 0.6, z: 0.6 }, car_wreck: { x: 0.8, z: 1.9 }, log: { x: 1.8 }, rowboat: { x: 0.7, z: 1.7 }, bench: { x: 0.7, shear: true }, trough: { x: 0.7 }, hay_cart: { x: 0.7, z: 1.2 } };
export const PROP_LOOK = {
  // (the second, the red, is the fuel drum with a warning sign: shared/barrels.js BARREL.red, FUEL_INFO)
  barrel: { cols: [[0.22, 0.27, 0.16], [0.36, 0.13, 0.08], [0.13, 0.2, 0.3], [0.3, 0.28, 0.24]], mat: 5 },
  car_wreck: { cols: [[0.42, 0.4, 0.36], [0.4, 0.14, 0.1], [0.18, 0.28, 0.36], [0.26, 0.32, 0.2]], mat: 19 },   // original paint colour (only a ragged band survives)
  hedgehog: { cols: [[0.26, 0.15, 0.09]], mat: 5 },
  container: { cols: [[0.42, 0.13, 0.08], [0.1, 0.24, 0.36], [0.17, 0.29, 0.19], [0.44, 0.33, 0.11], [0.46, 0.19, 0.07], [0.4, 0.4, 0.38]], mat: 24 },   // oxide red, blue, green, mustard, orange, grey
  hay: { cols: [[0.6, 0.49, 0.25]], mat: 4 },
  well: { cols: [[0.46, 0.43, 0.38]], mat: 21, with: [['well_wood', [0.3, 0.22, 0.14], 18], ['well_water', [0.03, 0.045, 0.045], 20]] },
  rock_a: { cols: [[0.42, 0.41, 0.38]], mat: 17 }, rock_b: { cols: [[0.4, 0.38, 0.35]], mat: 17 }, rock_c: { cols: [[0.44, 0.42, 0.39]], mat: 17 },
  table: { cols: [[0.36, 0.25, 0.15]], mat: 18 }, chair: { cols: [[0.33, 0.23, 0.14]], mat: 18 }, shelf: { cols: [[0.3, 0.21, 0.13]], mat: 18, with: [['books', [1, 1, 1], 22]] },
  bed: { cols: [[0.34, 0.24, 0.15]], mat: 18, with: [['mattress', [0.55, 0.52, 0.45], 4]] },
  stove: { cols: [[0.09, 0.09, 0.09], [0.16, 0.2, 0.17], [0.42, 0.4, 0.36]], mat: 5, with: [['stove_brass', [0.55, 0.42, 0.2], 5]] },   // black iron, green or cream enamel
  dresser: { cols: [[0.36, 0.26, 0.16], [0.3, 0.38, 0.33], [0.5, 0.47, 0.4]], mat: 18, with: [['dresser_ware', [0.78, 0.76, 0.7], 5]] },   // pine, painted green or cream
  wardrobe: { cols: [[0.3, 0.2, 0.12], [0.36, 0.26, 0.16]], mat: 18 },
  sofa: { cols: [[0.36, 0.14, 0.1], [0.2, 0.26, 0.2], [0.42, 0.36, 0.26], [0.22, 0.24, 0.32]], mat: 4 }, armchair: { cols: [[0.36, 0.14, 0.1], [0.2, 0.26, 0.2], [0.42, 0.36, 0.26], [0.33, 0.24, 0.16]], mat: 4 },
  rug: { cols: [[0.42, 0.12, 0.08], [0.14, 0.18, 0.3], [0.3, 0.28, 0.14], [0.38, 0.22, 0.12]], mat: 4, with: [['rug_border', [0.62, 0.55, 0.4], 4]] },
  crate: { cols: [[0.42, 0.32, 0.19], [0.36, 0.3, 0.2]], mat: 18 }, sacks: { cols: [[0.55, 0.47, 0.33], [0.48, 0.44, 0.34]], mat: 4 },
  workbench: { cols: [[0.38, 0.28, 0.17]], mat: 18, with: [['workbench_iron', [0.2, 0.2, 0.19], 5]] },
  fern: { cols: [[0.11, 0.19, 0.06], [0.14, 0.22, 0.07], [0.17, 0.2, 0.06], [0.2, 0.18, 0.07]], mat: 4 },   // fresh to bronzed fronds
  log: { cols: [[0.2, 0.15, 0.11], [0.24, 0.19, 0.13], [0.17, 0.15, 0.12]], mat: 18 }, stump: { cols: [[0.22, 0.16, 0.11], [0.26, 0.2, 0.13]], mat: 18 },
  picture: { cols: [[0.3, 0.38, 0.22], [0.5, 0.4, 0.26], [0.22, 0.3, 0.42], [0.45, 0.24, 0.18], [0.35, 0.33, 0.3]], mat: 4, with: [['picture_frame', [0.4, 0.3, 0.14], 18]] },
  fence: { cols: [[0.36, 0.3, 0.22]], mat: 18 }, sign: { cols: [[0.34, 0.27, 0.18]], mat: 18 }, tpole: { cols: [[0.24, 0.18, 0.12]], mat: 18 },
  wire: { cols: [[0.22, 0.22, 0.22]], mat: 5 },
  rubble: { cols: [[0.55, 0.52, 0.47]], mat: 8 },
  // the signature props (build_signature in build_models.py; put down in the level editor)
  lighthouse: { cols: [[0.86, 0.85, 0.81]], mat: 0, with: [['lighthouse_band', [0.55, 0.12, 0.08], 26], ['lighthouse_metal', [0.12, 0.12, 0.13], 26], ['lighthouse_glass', [0.75, 0.68, 0.4], 10]] },
  windmill: { cols: [[0.55, 0.52, 0.47], [0.62, 0.58, 0.5]], mat: 21, with: [['windmill_trim', [0.16, 0.14, 0.12], 18], ['windmill_cap', [0.3, 0.22, 0.14], 18], ['windmill_sails', [0.4, 0.31, 0.2], 18], ['windmill_canvas', [0.74, 0.7, 0.6], 4]] },
  chapel: { cols: [[0.86, 0.84, 0.79]], mat: 0, with: [['chapel_stone', [0.52, 0.49, 0.44], 21], ['chapel_roof', [0.42, 0.2, 0.14], 1], ['chapel_dark', [0.1, 0.09, 0.08], 18], ['chapel_bell', [0.5, 0.38, 0.18], 5]] },
  water_tower: { cols: [[0.4, 0.45, 0.43], [0.45, 0.33, 0.24]], mat: 26, wear: 0.65, with: [['water_tower_frame', [0.16, 0.16, 0.16], 26]] },
  ruined_arch: { cols: [[0.62, 0.53, 0.4], [0.52, 0.5, 0.46]], mat: 17 },
  summit_cross: { cols: [[0.3, 0.22, 0.14]], mat: 18, with: [['summit_cairn', [0.5, 0.48, 0.44], 17]] },
  market_stall: { cols: [[0.42, 0.32, 0.2]], mat: 18, with: [['market_stall_awning', [0.62, 0.2, 0.12], 4], ['market_stall_goods', [0.5, 0.42, 0.2], 4]] },
  hay_cart: { cols: [[0.4, 0.3, 0.19]], mat: 18, with: [['hay_cart_iron', [0.14, 0.14, 0.14], 5], ['hay_cart_hay', [0.6, 0.49, 0.25], 4]] },
  beach_hut: { cols: [[0.26, 0.48, 0.58], [0.62, 0.22, 0.16], [0.82, 0.7, 0.3], [0.3, 0.5, 0.32]], mat: 18, with: [['beach_hut_roof', [0.4, 0.2, 0.14], 1], ['beach_hut_trim', [0.82, 0.8, 0.76], 18]] },
  rowboat: { cols: [[0.22, 0.38, 0.46], [0.5, 0.18, 0.12], [0.75, 0.73, 0.68]], mat: 26, wear: 0.5, with: [['rowboat_wood', [0.42, 0.32, 0.2], 18]] },
  shrine: { cols: [[0.3, 0.22, 0.14]], mat: 18, with: [['shrine_roof', [0.4, 0.2, 0.14], 1], ['shrine_icon', [0.55, 0.4, 0.16], 5]] },
  milestone: { cols: [[0.55, 0.52, 0.47], [0.6, 0.55, 0.45]], mat: 17 },
  bench: { cols: [[0.42, 0.31, 0.19]], mat: 18, with: [['bench_iron', [0.12, 0.13, 0.12], 26]] },
  lobster_pots: { cols: [[0.4, 0.32, 0.22]], mat: 18, with: [['lobster_pots_net', [0.12, 0.15, 0.1], 4], ['lobster_pots_buoy', [0.8, 0.32, 0.08], 26]] },
  clay_jars: { cols: [[0.6, 0.35, 0.22], [0.55, 0.4, 0.28]], mat: 8 },
  firewood: { cols: [[0.45, 0.33, 0.21]], mat: 18, with: [['firewood_frame', [0.3, 0.22, 0.14], 18]] },
  trough: { cols: [[0.52, 0.5, 0.46]], mat: 17, with: [['trough_water', [0.03, 0.045, 0.045], 20]] },
};
const ZERO24 = new Float32Array(24), ZERO12 = new Float32Array(12);
// prop draw distances (m): small furniture inside houses fades first, landmarks last
// props too small or flat to cast a shadow worth its triangles (ferns alone are ~600k)
const STRIPED = new Set(['mbtb', 'ahb', 'jpb', 'ifvb', 'flakb', 'hcb']);   // the sheet vehicles (their meshes' prefix) that wear tiger stripe (SHEET_FS uStripe): the Kessar Republic's
const CAMO_SCALE = { sb: 0.42, plane: 0.34 };   // the pattern's scale where a tank's is wrong (SHEET_FS uCamo): the bomber, 31 m across, had looked speckled in it; the transport is 40
const HELD = /^(rifle|mag|gun_|att_|launcher|rocket|knife|grenade)/;   // the held weapons' meshes: a sheet of theirs has metal where a vehicle's has paint (SHEET_FS uGear)
const PLAIN = { cable: [154, 131, 106], radar: [165, 164, 159], aw: [159, 159, 156], oil: [174, 166, 153], wd: [92, 84, 66] };   // a landmark's sheet: the colour it is all over till its maps are in (their mean): with a vehicle's blank, all paint, a radar tower stood in camouflage for the first half minute of a first load
const STRIPED_TOO = { pb: 'pbb', gn: 'gnb', sb: 'sbb', hf: 'hfb', plane: 'planeb' };   // the sheet vehicles both sides use (the boat, the nests, the strike round's bomber and heavy flak, the transport plane): each mesh has a second name that draws the same buffers in tiger stripe
const NO_SHADOW = new Set(['fern', 'rug', 'rug_border', 'picture', 'picture_frame', 'books', 'well_water', 'trough_water', 'shrine_icon', 'chapel_dark']);
const PROP_DIST = { fern: 40, log: 160, stump: 110, table: 70, chair: 60, bed: 70, mattress: 70, shelf: 70, books: 55, stove: 70, stove_brass: 40, dresser: 70, dresser_ware: 45, wardrobe: 80, sofa: 70, armchair: 65, rug: 50, rug_border: 40, crate: 90, sacks: 70, workbench: 70, workbench_iron: 40, picture: 45, picture_frame: 50, sign: 140, fence: 160, barrel: 160, hay: 200, hedgehog: 180, tpole: 320, wire: 260, well: 200, well_wood: 200, well_water: 120, rubble: 220, car_wreck: 300, container: 320, rock_a: 260, rock_b: 260, rock_c: 260,
  lighthouse: 600, lighthouse_band: 600, lighthouse_metal: 400, lighthouse_glass: 400, windmill: 600, windmill_trim: 200, windmill_cap: 600, windmill_sails: 500, windmill_canvas: 500,
  chapel: 500, chapel_stone: 400, chapel_roof: 500, chapel_dark: 200, chapel_bell: 200, water_tower: 500, water_tower_frame: 400, ruined_arch: 400,
  summit_cross: 300, summit_cairn: 300, market_stall: 140, market_stall_awning: 160, market_stall_goods: 80, hay_cart: 200, hay_cart_iron: 140, hay_cart_hay: 200,
  beach_hut: 260, beach_hut_roof: 260, beach_hut_trim: 200, rowboat: 200, rowboat_wood: 100, shrine: 120, shrine_roof: 120, shrine_icon: 60, milestone: 90,
  bench: 90, bench_iron: 70, lobster_pots: 90, lobster_pots_net: 70, lobster_pots_buoy: 90, clay_jars: 110, firewood: 140, firewood_frame: 140, trough: 110, trough_water: 70 };
// team kit colours for the skinned soldiers (base tones; the shader breaks the cloth into camo)
const NO_EYE = new Float32Array([0, -9, 0]);   // (no face here: the hands alone)
const TEAM_KIT = [
  { cloth: new Float32Array([0.2, 0.23, 0.16]), gear: new Float32Array([0.17, 0.19, 0.13]), band: new Float32Array([0.18, 0.3, 0.45]) },
  { cloth: new Float32Array([0.43, 0.36, 0.25]), gear: new Float32Array([0.36, 0.3, 0.2]), band: new Float32Array([0.5, 0.26, 0.12]) },
];
const SHADOW_BIAS = new Float32Array([0.5, 0, 0, 0, 0, 0.5, 0, 0, 0, 0, 0.5, 0, 0.5, 0.5, 0.5, 1]);   // clip space to shadow-map texture space
// Too small to see: a static box or prop under this many pixels across (of the render height, at the camera's field of
// view) isn't drawn. Seen from an HQ or a hilltop, half to two thirds of the town's boxes - trim, sills, shutters,
// timbering - came to under 3 px, each drawn twice (the depth pre-pass); found with the level editor's player camera
const SMALL_PX = 1.5;
const ROOM_MS = 2;   // (updateRooms: what the houses' daylight may take of a frame)
// Buildings' boxes at least this many pixels across go into the depth pre-pass (render): the smaller ones hide next to
// nothing, and were most of its triangles
const PREPASS_PX = 12;
const EACH_WITHIN = 50;   // m: a cell of boxes this near has its smaller ones tried one by one, not cut by the cell's nearest point
// Trim - what's drawn over the colliders, up to TRIM_SIZE m of it: frames, sills, shutters, timbering - may be this many
// times bigger on screen before it's drawn, by preset (as the props' levels change sooner, cullStatic's lk): from an HQ
// a phone drew thousands of pieces 1.5-3 pixels across. Never a house's own blocks: they'd leave holes
const TRIM_K = { low: 1.8, medium: 1.25 }, TRIM_SIZE = 0.8;
// landHides: how far the eye may move before a cell is tried again, and how far over the line of sight the ground must
// stand: more than that and the move cullStatic waits for before it culls again
const LAND_MOVE = 1, LAND_STILL = 3, LAND_MARGIN = 2;   // (LAND_STILL: what's in sight is asked about again only after this far: drawn a little longer than need be, never left out)
// a prop's mesh level (`_l1`, `_l2`, from build_models.py) by its size on screen: full detail over PROP_LOD_PX[0] pixels
// across, the middle level over [1], the far one below - a 6 m vehicle's size at 16 and 48 m (vehLod in main.js keeps vehicles' a
// little longer, 20 and 56 m);
// sooner on the lighter presets, as vehicles do
const PROP_LOD_PX = [250, 80];
// Trees and bushes get their near mesh by size on screen, within a budget (cullFoliageMain): the largest in view first
// (the field of view counts, so aiming or a tank's zoom brings distant trees up), as many as TREE_NEAR_K x lodDist^2
// (140 on high: what the old 65 m ring held in a dense forest; bushes half that), none under TREE_NEAR_MIN_PX across.
// A tree already near ranks TREE_NEAR_KEEP larger, so trees at the edge of the budget don't flicker. The ring by
// distance alone left a sparse scene's distant trees (an island across the strait) at their low cards while its
// budget went to nothing (BF.bench 'treeLodRing' brings the ring back)
const TREE_NEAR_K = 0.033, TREE_NEAR_MIN_PX = 40, TREE_NEAR_KEEP = 1.25;
// Never fewer than TREE_NEAR_LEAST: a phone's 8 had left trees 400 pixels tall to the low-card mesh. A tree changes mesh
// over TREE_SWAP ms, drawn in both meanwhile, the new one's cards in before the old one's go, and over the last
// TREE_EDGE of the distance trees are drawn to they come in card by card (TREE_VS): each had been one frame's pop.
// That distance is the same on every preset and step: on the light ones trees 110-165 m off had stood up out of nothing
// as you walked. What far trees cost there is held down by drawing them as pictures (level 2, bakeTrees), under q.treeTiny
// pixels across (a bush 0.4 of it)
const WOOD_NEAR_PX = 480;   // (a detailed wood's trees, by the same measure: ~28 m off at 1080 lines, ~15 on a phone; their light mesh is close enough past it)
const TREE_NEAR_LEAST = 28, TREE_SWAP = 550, TREE_EDGE = 0.22;
const SAME_MOST = 256;    // (uploadInstances)
const SPLAT_WAIT = 200;   // (flushSplats)
const MARKS_MOST = 5;   // the parts of the cached shadow map drawn again in one go (shadowMark), before they're joined into fewer
const BITS_DIST = 60, BITS_AFTER = 220;   // m what the shelling threw about is drawn to; ms after a crater is dug (its blast is shown a moment later than it's told)
const RUBBLE_AFTER = 900, BROKEN_DIST = 110;   // ms till what fell is down; m the broken masonry is drawn to
const THIN_CAST = 0.5;   // a static box whose middle side is under this share of a shadow texel casts nothing (cullStaticShadow): at best a line of dots. 7 cm at the low preset's 1024, 3.5 at 2048
const ROOM_DIST = 22;   // what lies and hangs in the rooms (rooms.js)
const INTERIOR_DIST = 30;   // furniture inside a whole house is drawn within this of the camera (or with the camera in that house)
// The water plane's tiles (m): one drawn only where water can show. Drawn whole, the plane was rasterized under all
// the land in view (half a street-level frame), every pixel depth-tested and thrown away (seen with the editor's
// player camera)
const WATER_TILE = 50;
const LIGHT_CELL = 16;   // the light grid's cell (m): 8 a side, 128 m round the camera (24 m cost ~0.5 ms more in a town at night)
export const DECAL_MAX = 512;   // bullet holes & scorch marks kept at once (oldest recycled)   // grass culling granularity (cells per tile side)

// The title screen's preset: low on phones and tablets, medium on a desktop (never above the chosen one)
const RANK = { low: 0, medium: 1, high: 2 };
export const titlePreset = (name) => (name === 'low' || deviceClass() !== 'desktop' ? 'low' : 'medium');
export const QUALITY = {
  low: { scale: 0.7, msaa: 0, shadow: 1024, shadowEvery: 2, bags: 0, grass: 0, grassNear: 0, maxDpr: 1, bloomLevels: 4, rays: 20, rain: 1500, treeDist: 440, bushDist: 150, lodDist: 30, treeTiny: 100, clouds: 512, lights: 6 },   // lights: point and spot lights at once (each pixel near them looks them up: the night's dearest work on a phone)
  medium: { scale: 0.85, msaa: 2, ao: true, beams: 10, beamDiv: 2, reflect: 12, shadow: 2048, softShadow: true, grass: 104, grassNear: 80, maxDpr: 1.5, bloomLevels: 5, rays: 32, rain: 3000, treeDist: 440, bushDist: 170, lodDist: 45, treeTiny: 90, clouds: 768, smoothGround: true },
  high: { scale: 1.0, msaa: 4, ao: true, beams: 16, beamDiv: 2, reflect: 16, shadow: 2048, softShadow: true, grass: 144, grassNear: 120, maxDpr: 2, bloomLevels: 6, rays: 44, rain: 6000, treeDist: 440, bushDist: 190, lodDist: 65, treeTiny: 80, clouds: 1024, smoothGround: true },   // beams: the sun beams' steps a pixel, at 1 / beamDiv of the render size a side (beams.js: desktops alone). smoothGround: the smooth patch of ground round the camera (updateSmoothPatch; off on low)
};
// TAA's reactive mask (maskTex): the scene's draw buffers with it written or not (constants of WebGL2's, 0x8CE0 = COLOR_ATTACHMENT0)
const MASK_ON = [0x8CE0, 0x8CE1], MASK_OFF = [0x8CE0, 0];
const CALM = [1, 0, 0, 0], CALM16 = new Float32Array(16);   // (castStill's trees)
const NO_MARKS = new Float32Array(16);   // a soldier with no hit marks (SKIN_FS uMarks)
const ID4 = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
export const POST_DEFAULTS = { aa: 'both', grade: 'gritty', ao: true, beams: true, reflect: true, motion: true, sharpen: true, bloom: true, dirt: true, rays: true, flare: true, vignette: true };
const SLICE = 512 * 1024;   // bytes of a full-size map a frame (trickle)
// how much of a level goes up in one call: all of it where blocks go to Direct3D, whose browser stops for everything already waiting at
// the card when a part of a compressed level is changed (a GTX 1080 kept busy: 120-200 ms twice a map; a whole one 0.8 ms at most)
export const sliceOf = (d3d, blocks) => (d3d && blocks ? Infinity : SLICE);
// a map's levels ({ w, h, data }) as pieces of whole rows of at most `most` bytes; tall: texels a row of its data stands for
export function* mapPieces(levels, tall, most = Infinity) {
  for (const [i, l] of levels.entries()) {
    const rows = Math.ceil(l.h / tall), row = l.data.length / rows, at = Math.max(1, Math.floor(most / row));
    for (let y = 0; y < rows; y += at) yield { i, w: l.w, y: y * tall, h: Math.min(at * tall, l.h - y * tall), data: at >= rows ? l.data : l.data.subarray(y * row, Math.min(rows, y + at) * row) };
  }
}
const MAX_BLOOM_LEVELS = Math.max(...Object.values(QUALITY).map((q) => q.bloomLevels));

// Relief: with auto resolution, when even the lowest render scale can't hold the frame rate (or lowering it didn't
// help: the CPU or the geometry holds frames back), the dearest effects go step by step on top of the chosen preset,
// and come back when there's room again (dynRes in main.js). Each level adds to the ones before it.
// A desktop's (a phone's and tablet's below), each level about a tenth of a frame at medium (an M1 Pro, 1920x1080, ms of 9.6: 2x MSAA 0.85,
// the lite ground 0.8, the occlusion 0.6, the smooth ground 0.45, the simpler composite and a 1024 shadow map 0.4 each, the
// dense grass 0.3, the rest 0.1-0.3). Nothing from level 1 to 6 allocates (`shadowMax`, `msaaMax` do), so Auto moves there in the
// middle of a fight without a hitch
export const RELIEF = [
  null,                                                                         // 0: the preset as chosen
  { msaaMax: 0, beamsMax: 8, reflectMax: 12 },                                  // 1: no MSAA (FXAA stays), the sun beams at a quarter size with half the steps
  { rays: 0, bloomDrop: 1, shadowEvery: 2, partCap: 0.3, beamsMax: 0, reflectMax: 0 },   // 2: no light shafts, sun beams or mirrored scenery, one bloom level less, shadows every other frame, no screen-filling smoke
  { smoothGround: false, grassNearK: 0.65, bushK: 0.85, lodK: 0.7 },            // 3: the coarse ground all the way in, a smaller dense grass field, nearer foliage detail
  { ao: false, grassK: 0.8, shortFade: true },                                  // 4: no ambient occlusion, nearer grass, short re-cast fades (longer ones draw what moves twice: ~0.9 ms of 11)
  { grassNearK: 0, terrainLite: true, cloudsMax: 384, rainK: 0.5, smokeK: 0.6 },   // 5: no dense grass, lite terrain shading, a coarser cloud dome, half the rain, less smoke
  { softShadow: false, shadowEvery: 3, bushK: 0.7, grassK: 0.35, compositeLite: true },   // 6: harder shadows every third frame, nearer grass and bushes, simpler composite
  { shadowMax: 1024, grassK: 0, lodK: 0.45, cloudsMax: 256, bloomDrop: 1 },     // 7: no grass blades, low-card trees early, the coarsest clouds, the small shadow map
  // (smoke keeps level 5's density and level 2's size cap from here down; neither touches a smoke grenade's screen -
  // never thinned, never capped - since thinner smoke would let a player on a light step see soldiers it hides from
  // everyone else: a gameplay floor, docs/adaptive-plan.md decision 2)
  { scaleFloor: 0.45 },                                                         // 8: let the render resolution go below 60% (dynRes: effects go first)
];
// Phones' and tablets': the same end, in another order. What a preset loses first there is what costs most and shows least on a small,
// dense screen - the multisampling (FXAA stays), the shadows cast every frame, the smooth ground - and what makes medium
// look like medium goes last: the dense grass close by and the occlusion. (An iPhone 12 mini at 1218x563: medium 30 ms of the 33 a
// frame has at 30 fps, medium in the order above at level 3 ~21, the grass gone and the soft contact shades with it.)
export const RELIEF_TOUCH = [
  null,
  { rays: 0, bloomDrop: 1, msaaMax: 0, shadowEvery: 2, partCap: 0.3, beamsMax: 0, reflectMax: 0 },   // 1: no multisampling, shadows every other frame, no light shafts, no screen-filling smoke (a smoke grenade's is never capped)
  { smoothGround: false, grassNearK: 0.65, bushK: 0.85, lodK: 0.7 },                                   // 2: the coarse ground all the way in, a smaller dense grass field, nearer foliage detail
  { ao: false, grassK: 0.8 },                                                                          // 3: no ambient occlusion
  { shadowMax: 1024, softShadow: false, grassNearK: 0.45, grassK: 0.6, shortFade: true },              // 4: cheaper shadows, nearer grass
  { grassNearK: 0, terrainLite: true, cloudsMax: 384, rainK: 0.5, smokeK: 0.6 },                       // 5: no dense grass, lite terrain shading, a coarser cloud dome
  { shadowMax: 512, shadowEvery: 3, bushK: 0.7, grassK: 0.35, compositeLite: true },                   // 6: smaller shadows every third frame, nearer bushes, simpler composite
  { grassK: 0, lodK: 0.45, cloudsMax: 256, bloomDrop: 1 }, RELIEF[8],                                  // 7: no grass blades, low-card trees early, the coarsest clouds
  // 9, a phone's for 60 fps (quality-steps.js PHONE_60): frames alike, and fewer passes and draws in each. The trees' shadows lie in the
  // kept map, still; it's drawn again for the sun without the old one fading out under it (what moves was drawn twice then; at this
  // size a step moves an edge about a texel); what moves casts within LEAN_CAST, every other frame, the clouds taking the frames
  // between; the glow in two levels; meshes a band nearer and nothing under LEAN_PX. Soldiers and what hides them are drawn as ever
  { lean: true, leanGrass: true, shadowEvery: 2, bloomMax: 2 },
];
const LEAN_CAST = 40, LEAN_PX = 2.2;
export const reliefTable = (cls = deviceClass()) => (cls === 'desktop' ? RELIEF : RELIEF_TOUCH);
export function withRelief(base, level, terrainLite = false, table = reliefTable()) {
  const q = { ...base }, even = (v) => Math.max(0, Math.round(v / 2) * 2);
  if (terrainLite) q.terrainLite = true;
  for (let i = 1; i <= level && i < table.length; i++) {
    const r = table[i];
    if (r.rays !== undefined) q.rays = r.rays;
    if (r.bloomDrop) q.bloomLevels = Math.max(3, q.bloomLevels - r.bloomDrop);
    if (r.bloomMax) q.bloomLevels = Math.min(q.bloomLevels, r.bloomMax);
    if (r.msaaMax !== undefined) q.msaa = Math.min(q.msaa, r.msaaMax);
    if (r.lean) q.lean = true;
    if (r.leanGrass !== undefined) q.leanGrass = r.leanGrass;
    if (r.shadowEvery) q.shadowEvery = r.lean ? r.shadowEvery : Math.max(q.shadowEvery || 1, r.shadowEvery);
    if (r.shadowMax) q.shadow = Math.min(q.shadow, r.shadowMax);
    if (r.softShadow === false) q.softShadow = false;
    if (r.shortFade) q.shortFade = true;
    if (r.grassNearK !== undefined) q.grassNear = even(base.grassNear * r.grassNearK);
    if (r.grassK !== undefined) q.grass = even(base.grass * r.grassK);
    if (r.bushK) q.bushDist = base.bushDist * r.bushK;
    if (r.lodK) q.lodDist = base.lodDist * r.lodK;
    if (r.compositeLite) q.compositeLite = true;
    if (r.terrainLite) q.terrainLite = true;
    if (r.cloudsMax) q.clouds = Math.min(q.clouds, r.cloudsMax);
    if (r.rainK) q.rain = Math.round(base.rain * r.rainK);
    if (r.scaleFloor) q.scaleFloor = r.scaleFloor;
    if (r.partCap) q.partCap = r.partCap;
    if (r.ao === false) q.ao = false;
    if (r.reflectMax !== undefined && q.reflect) q.reflect = Math.min(q.reflect, r.reflectMax);   // (the water's mirrored scenery: planReflect)
    if (r.beamsMax !== undefined && q.beams) { q.beams = Math.min(q.beams, r.beamsMax); q.beamDiv = 4; }
    if (r.smokeK) q.smokeK = r.smokeK;
    if (r.smoothGround === false) q.smoothGround = false;
  }
  return q;
}

// the instances a Blender mesh's per-frame lists start with (ShapeLists): they grow as a frame needs (uploadInstances, up
// to `max`). Reserved whole they had held ~145 MB of GPU memory, nearly all of it empty, and an iPhone lost its WebGL
// context to the total
const INST_START = 16;
// The moving objects' instances on the GPU: a list a shape (dynShapes, vmShapes, ...: a vertex array over the shape's
// mesh and a buffer of instances), each made the first time a frame has something for it. Made for every mesh as it
// arrived, seven lists each, a load had made ~9,200 vertex arrays, as many buffers and ~74,000 attribute calls, nearly
// all never drawn with, and every frame walked them all ~10 times. `on`: those with something in them now, by shape.
export class ShapeLists {
  constructor(make) { this.make = make; this.at = new Map(); this.on = []; }   // make(shape, n): its list, with room for n if it may hold them (null: no such shape here)
  // buckets: [{ data, n }] by shape (a ShapeWriter's), or none, which empties every list; upload(list, data, n) sets its count
  fill(buckets, upload) {
    for (const t of this.on) t.count = 0;
    this.on.length = 0;
    if (!buckets) return;
    for (let k = 0; k < buckets.length; k++) {
      const b = buckets[k];
      if (!b || !b.n) continue;
      let t = this.at.get(k);
      if (!t) { t = this.make(k, b.n); if (!t) continue; this.at.set(k, t); }
      upload(t, b.data, b.n);
      if (t.count) this.on.push(t);
    }
  }
}
const SHAPE_GEOS = [cubeGeometry, () => cylGeometry(), () => sphereGeometry(), () => capsuleGeometry(), () => domeGeometry()];

// ---------------- foliage geometry (reference trees in metres) ----------------
// vertex: pos3 normal3 uv2 part ao  (10 floats)
const FOLIAGE_REF = [
  { h: 11, r: 3 }, // pine
  { h: 9.5, r: 3 }, // broadleaf
  { h: 9.5, r: 1.8 }, // birch
  { h: 1.5, r: 1.0 }, // bush
  { h: 10, r: 3.6 }, // palm
  { h: 6, r: 3.6 }, // acacia
];
function foliageGeometry(type, seed = 1, lod = 0) {
  let s = seed * 9301 + 49297;
  const rnd = () => { s = (s * 9301 + 49297) % 233280; return s / 233280; };
  const out = [];
  const norm = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
  const vert = (p, n, u, v, part, ao) => out.push(p[0], p[1], p[2], n[0], n[1], n[2], u, v, part, ao);
  const cylinder = (p0, p1, r0, r1, part, seg = 6) => {
    const ax = norm([p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]]);
    const t1 = norm(Math.abs(ax[1]) < 0.9 ? [ax[2], 0, -ax[0]] : [1, 0, 0]);
    const t2 = [ax[1] * t1[2] - ax[2] * t1[1], ax[2] * t1[0] - ax[0] * t1[2], ax[0] * t1[1] - ax[1] * t1[0]];
    const L = Math.hypot(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]);
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
      const ring = (a, r, p) => { const n = [t1[0] * Math.cos(a) + t2[0] * Math.sin(a), t1[1] * Math.cos(a) + t2[1] * Math.sin(a), t1[2] * Math.cos(a) + t2[2] * Math.sin(a)]; return [[p[0] + n[0] * r, p[1] + n[1] * r, p[2] + n[2] * r], n]; };
      const [a, na] = ring(a0, r0, p0), [b, nb] = ring(a1, r0, p0), [c, nc] = ring(a1, r1, p1), [d, nd] = ring(a0, r1, p1);
      const u0 = i / seg, u1 = (i + 1) / seg;
      vert(a, na, u0, 0, part, 1); vert(b, nb, u1, 0, part, 1); vert(c, nc, u1, L / 4, part, 1);
      vert(a, na, u0, 0, part, 1); vert(c, nc, u1, L / 4, part, 1); vert(d, nd, u0, L / 4, part, 1);
    }
  };
  // a bent, tapering limb through several points (bark v runs on along it)
  const limb = (pts, radii, part, seg = 6) => {
    let v0 = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[i], p1 = pts[i + 1], L = Math.hypot(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]);
      const first = out.length;
      cylinder(p0, p1, radii[i], radii[i + 1], part, seg);
      for (let k = first; k < out.length; k += 10) out[k + 7] += v0;
      v0 += L / 4;
    }
  };
  // a card with center c, half-axes u (uv.x) and v (uv.y); normals from a lighting center. sel: the leaf atlas's tile
  // (TREE_FS foliageMask: 0 by the tree's seed, 1 birch, 2 acacia) carried in its u; flip mirrors it
  const card = (c, u, v, part, lc, ao, nUp = 0.35, sel = 0, flip = false) => {
    const corners = [[-1, -1, 0, 0], [1, -1, 1, 0], [1, 1, 1, 1], [-1, 1, 0, 1]];
    const P = corners.map(([a, b]) => [c[0] + u[0] * a + v[0] * b, c[1] + u[1] * a + v[1] * b, c[2] + u[2] * a + v[2] * b]);
    const N = P.map((p) => norm([p[0] - lc[0], p[1] - lc[1] + nUp, p[2] - lc[2]]));
    for (const k of [0, 1, 2, 0, 2, 3]) vert(P[k], N[k], (flip ? 1 - corners[k][2] : corners[k][2]) + sel * 2, corners[k][3], part, ao);
  };
  const randDir = () => { const a = rnd() * Math.PI * 2, z = rnd() * 2 - 1, r = Math.sqrt(1 - z * z); return [Math.cos(a) * r, z, Math.sin(a) * r]; };
  const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
  const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const lerp3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
  // A leaf card is a spray (the atlas's row 0: a twig and its leaves, the twig's foot at the middle of the card's foot),
  // so each card is fixed by that foot to its clump's bough - round its end, where a branch divides into twigs - and
  // reaches out from there every way, more of them out of the crown than into it (up for most, hanging for the birch,
  // level for the acacia: o.rise), each turned any way about its heading (more of them facing up: o.face). Far off
  // (lod) fewer, bigger cards over the same places.
  const clumpCards = (bough, n, size, part, canopyC, canopyR, o, near) => {
    const [, p1, cc, p3] = bough, inner = lerp3(p1, cc, 0.7);
    for (let k = 0; k < n; k++) {
      const t = (k + 0.2 + rnd() * 0.6) / n;
      const foot = add(t < 0.5 ? lerp3(inner, cc, t / 0.5) : lerp3(cc, p3, (t - 0.5) / 0.5), randDir(), 0.08);
      const out = norm([foot[0] - canopyC[0], (foot[1] - canopyC[1]) * 0.6, foot[2] - canopyC[2]]);
      const v = norm(add(add(randDir(), out, o.out), [0, o.rise, 0]));
      const f0 = norm(add(randDir(), [0, o.face, 0]));
      let nrm = add(f0, v, -dot3(f0, v));
      if (Math.hypot(nrm[0], nrm[1], nrm[2]) < 0.15) nrm = cross3(v, Math.abs(v[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]);
      nrm = norm(nrm);
      const u = cross3(v, nrm), sz = size * (0.8 + rnd() * 0.4), reach = lod ? near * (0.8 + rnd() * 0.4) : sz;   // (near: its foot right on the bough)
      const c = add(foot, v, reach);
      const d = Math.hypot((c[0] - canopyC[0]) / canopyR[0], (c[1] - canopyC[1]) / canopyR[1], (c[2] - canopyC[2]) / canopyR[2]);
      const ao = clamp(0.25 + d * 0.65 + (c[1] - canopyC[1]) / canopyR[1] * 0.2, 0.2, 1);
      card(c, [u[0] * sz, u[1] * sz, u[2] * sz], [v[0] * sz, v[1] * sz, v[2] * sz], part, canopyC, ao, 0.35, o.sel, rnd() < 0.5);
    }
  };
  // root: where a clump's boughs leave from (the trunk, or for a bush the ground at its middle); bark: their part
  const canopy = (C, R, clumps, perClump, size, part, o = {}) => {
    o = { sel: 0, out: 0.8, rise: 0.25, face: 0.35, bark: 0, r0: 0.12, ...o };
    const near = size;   // (how far out along its heading a card's middle stands: the near cards' half size)
    if (lod) { perClump = Math.max(2, Math.round(perClump * 0.3)); size *= 1.75; }
    for (let i = 0; i < clumps; i++) {
      const a = (i / clumps) * Math.PI * 2 + rnd() * 0.6;
      const el = (rnd() - 0.35) * 1.3;
      const reach = 0.42 + rnd() * 0.25 + 0.15 * Math.cos(a - 0.9);        // crowns are fuller to one side
      const cc = [C[0] + Math.cos(a) * Math.cos(el) * R[0] * reach, C[1] + Math.sin(el) * R[1] * 0.55, C[2] + Math.sin(a) * Math.cos(el) * R[2] * reach];
      if (i === clumps - 1) { cc[0] = C[0]; cc[1] = C[1] + R[1] * 0.4; cc[2] = C[2]; }
      // the clump's bough: from the trunk (a bush's from the ground at its middle), up through the clump and on out
      // past it, tapering to a twig's thickness where the outermost sprays leave it
      const y0 = o.bush ? 0.02 : C[1] - R[1] * (0.95 - 0.5 * rnd());
      const p0 = o.bush ? [(rnd() - 0.5) * 0.2, y0, (rnd() - 0.5) * 0.2] : [C[0] * 0.5, y0, C[2] * 0.5];
      const p1 = [lerp(p0[0], cc[0], 0.5), (y0 + cc[1]) * 0.5 + (o.bush ? 0.05 : 0.35), lerp(p0[2], cc[2], 0.5)];
      const out = norm([cc[0] - p1[0], cc[1] - p1[1], cc[2] - p1[2]]), cr = Math.max(R[0], R[2]) * 0.4;
      const p3 = add(cc, out, cr * (0.5 + rnd() * 0.3));
      const bough = [p0, p1, cc, p3];
      if (!lod) limb(bough, [o.r0, o.r0 * 0.6, o.r0 * 0.32, o.r0 * 0.1], o.bark, o.bush ? 3 : 4);
      clumpCards(bough, perClump, size, part, C, R, o, near);
    }
  };
  if (type === 0) {
    if (lod) cylinder([0, -0.3, 0], [0, 11, 0], 0.32, 0.04, 0, 4);
    else {
      limb([[0, -0.3, 0], [0.02, 0.5, 0.01], [0.1, 4, -0.05], [-0.04, 8, 0.06], [0, 11, 0]], [0.5, 0.31, 0.22, 0.11, 0.03], 0, 7);   // flared foot, a slight wander
      for (let k = 0; k < 5; k++) {       // dead stubs below the green
        const a = k * 2.4 + rnd(), y = 1.3 + k * 0.32, l = 0.5 + rnd() * 0.7;
        limb([[0, y, 0], [Math.cos(a) * l * 0.6, y + 0.02, Math.sin(a) * l * 0.6], [Math.cos(a) * l, y - 0.12, Math.sin(a) * l]], [0.045, 0.03, 0.012], 0, 3);
      }
    }
    const layers = lod ? 5 : 8;
    for (let l = 0; l < layers; l++) {
      const t = l / (layers - 1);
      const y = 2.4 + t * 8.0;
      const RL = lerp(3.1, 0.55, t) * (0.82 + rnd() * 0.36);
      const n = Math.round(lerp(9, 6, t) * (lod ? 0.6 : 1));
      for (let k = 0; k < n; k++) {
        const a = (k / n) * Math.PI * 2 + l * 0.7 + rnd() * 0.5;
        const dir = [Math.cos(a), 0, Math.sin(a)];
        const gap = rnd(), R = RL * (0.78 + rnd() * 0.4);
        if (!lod && gap < 0.1 && l > 0 && l < layers - 2) continue;     // a bough missing here and there
        const droop = 0.16 + rnd() * 0.2 + (1 - t) * 0.06;
        const along = [dir[0] * R * 0.5, -R * droop * 0.5, dir[2] * R * 0.5];
        const c = [dir[0] * R * 0.5, y - R * droop * 0.5, dir[2] * R * 0.5];
        const w = (R * 0.4 + 0.38) * (lod ? 1.45 : 1);
        const side = [-dir[2] * w, 0.1 * w, dir[0] * w];
        const ao = clamp(0.35 + t * 0.5 + 0.15, 0, 1);
        // uv.y runs along the branch (trunk -> tip); a second, tilted spray gives the branch volume
        card(c, side, along, 2, [0, y - 1.2, 0], ao, 0.6);
        if (!lod) card([c[0], c[1] + 0.12, c[2]], [-dir[2] * w * 0.45, w * 0.55, dir[0] * w * 0.45], along, 2, [0, y - 1.2, 0], ao, 0.6);
      }
    }
    card([0, 10.4, 0], [0.5, 0, 0], [0, 0.9, 0], 2, [0, 9, 0], 1, 0.5);
    card([0, 10.4, 0], [0, 0, 0.5], [0, 0.9, 0], 2, [0, 9, 0], 1, 0.5);
  } else if (type === 1) {
    if (lod) cylinder([0, -0.3, 0], [0, 6.2, 0], 0.32, 0.17, 0, 4);
    else limb([[0, -0.3, 0], [0.02, 0.45, 0], [0.16, 2.3, 0.08], [-0.08, 4.3, -0.06], [0.12, 6.2, 0.1]], [0.55, 0.33, 0.27, 0.22, 0.15], 0, 7);
    canopy([0.2, 6.9, 0.1], [3.0, 2.3, 3.0], 11, 8, 1.05, 1);
  } else if (type === 2) {
    if (lod) cylinder([0, -0.3, 0], [0, 8.6, 0], 0.17, 0.05, 3, 4);
    else {
      limb([[0, -0.3, 0], [0.02, 0.4, 0], [0.2, 3.0, 0.06], [0.36, 6.0, -0.04], [0.3, 8.6, 0.05]], [0.24, 0.16, 0.13, 0.085, 0.03], 3, 6);   // slender, leaning
      limb([[0.28, 4.6, 0.0], [-0.1, 5.8, 0.25], [-0.35, 7.4, 0.45]], [0.07, 0.05, 0.02], 3, 4);                                         // the fork
    }
    canopy([0.25, 6.6, 0.1], [1.75, 2.6, 1.75], 9, 7, 0.85, 1, { sel: 1, rise: -0.55, face: 0.3, bark: 3, r0: 0.06 });   // (hanging sprays)
  } else if (type === 4) {
    // palm: a ringed trunk curving up to a crown of long arching fronds (needle-mask cards in a chain along each
    // frond's arc, so the leaflets run out from the rib), a few hanging dead ones under it
    const lean = 0.5 + rnd() * 0.9, la = rnd() * Math.PI * 2, lx = Math.cos(la) * lean, lz = Math.sin(la) * lean;
    const top = [lx, 9.6, lz];
    if (lod) cylinder([0, -0.3, 0], top, 0.3, 0.2, 0, 4);
    else limb([[0, -0.3, 0], [0, 0.4, 0], [lx * 0.15, 3.5, lz * 0.15], [lx * 0.5, 6.8, lz * 0.5], top], [0.42, 0.3, 0.26, 0.23, 0.2], 0, 7);
    const n = lod ? 9 : 16;
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2 + rnd() * 0.4, d = [Math.cos(a), 0, Math.sin(a)], side = [-d[2], 0, d[0]];
      const L = 3.4 + rnd() * 1.0, rise = 0.35 + rnd() * 0.8, droop = 1.4 + rnd() * 1.2, dead = !lod && k % 5 === 4;
      const P = [0, 0.33, 0.66, 1].map((t) => [top[0] + d[0] * L * t, top[1] + (dead ? -2.6 * t : rise * Math.sin(t * 2.2) - droop * t * t), top[2] + d[2] * L * t * (dead ? 0.5 : 1)]);
      if (dead) for (const q of P) { q[0] = top[0] + (q[0] - top[0]) * 0.35; q[2] = top[2] + (q[2] - top[2]) * 0.35; }
      for (let i = 0; i < 3; i++) {
        const c = [(P[i][0] + P[i + 1][0]) / 2, (P[i][1] + P[i + 1][1]) / 2, (P[i][2] + P[i + 1][2]) / 2];
        const along = [(P[i + 1][0] - P[i][0]) / 2, (P[i + 1][1] - P[i][1]) / 2, (P[i + 1][2] - P[i][2]) / 2];
        const w = (dead ? 0.3 : 0.75 - i * 0.16) * (lod ? 1.3 : 1);
        card(c, [side[0] * w, 0.12 * w, side[2] * w], along, 2, [top[0], top[1] - 1.2, top[2]], dead ? 0.35 : 0.55 + i * 0.2, 0.6);
      }
    }
  } else if (type === 5) {
    // acacia: a short forked trunk under a wide, flat-topped umbrella crown
    if (lod) cylinder([0, -0.3, 0], [0, 4.6, 0], 0.2, 0.1, 0, 4);
    else {
      limb([[0, -0.3, 0], [0.05, 0.6, 0], [0.2, 2.4, 0.1], [0.5, 4.2, 0.3], [1.1, 5.0, 0.6]], [0.24, 0.17, 0.14, 0.09, 0.04], 0, 6);
      limb([[0.18, 2.2, 0.08], [-0.4, 3.6, -0.2], [-1.3, 4.7, -0.5]], [0.11, 0.07, 0.03], 0, 5);
      limb([[0.3, 3.2, 0.15], [0.4, 4.3, -0.7], [0.3, 4.9, -1.4]], [0.07, 0.05, 0.02], 0, 4);
    }
    canopy([0, 5.0, 0], [3.4, 0.7, 3.4], 10, 7, 0.9, 1, { sel: 2, rise: -0.15, face: 1.6, r0: 0.08 });   // (the sprays level, facing up)
  } else {
    canopy([0, 0.75, 0], [1.0, 0.55, 1.0], 6, 6, 0.6, 1, { bush: true, r0: 0.03, rise: 0.4 });   // (a stem from the ground into each clump)
  }
  return new Float32Array(out);
}

// A tree far off: its picture (bakeTrees) on a square facing the camera, `half` m either way of its middle, `mid` m up.
// The vertex: where it stands across and up the square; its type and the middle's height for a normal; part 4 (TREE_VS)
const cardOf = [];
function treeCard(type) {
  if (cardOf[type]) return cardOf[type];
  const geo = foliageGeometry(type, 7 + type, 0); let r = 0, top = 0;
  for (let i = 0; i < geo.length; i += 10) { r = Math.max(r, Math.hypot(geo[i], geo[i + 2])); top = Math.max(top, geo[i + 1]); }
  return (cardOf[type] = { mid: top / 2, half: Math.max(r + top * 0.035, top / 2) * 1.04 });   // (TREE_VS leans a tree up to 3.5% of its height)
}
function billboard({ half, mid }, type) {   // (type: its row in the atlas)
  return new Float32Array([[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]].flatMap(([x, y]) => [x * half, y * half, 0, type, mid, 0, (x + 1) / 2, (y + 1) / 2, 4, 1]));
}

// ---------------- the grade's mood ----------------
// Each biome's mood over the gritty (or vivid) grade, by day (docs/polish-plan.md 3g): sat (saturation), con (contrast
// about mid-grey over the grade's own, `contrast` in TONE_GLSL), lo / hi (tints of the shadows and the lights) and night (the moonlit blue). The golden hour warms the
// lights and lifts the colour; overcast takes half the mood away; at night the mood eases off and the darks are lifted a
// little toward the blue (lift), so a night battle stays readable. The countryside is the grade as it was.
export const MOODS = {
  countryside: { sat: 1, con: 0, lo: [1, 1, 1], hi: [1, 1, 1], night: [0.85, 0.95, 1.2] },
  alpineWinter: { sat: 0.9, con: 0.25, lo: [0.92, 0.99, 1.09], hi: [0.98, 1.0, 1.04], night: [0.8, 0.96, 1.24] },   // cold and clear
  alpineSummer: { sat: 1.05, con: 0.18, lo: [0.95, 1.0, 1.05], hi: [1.0, 1.0, 0.98], night: [0.83, 0.95, 1.22] },   // clear mountain air
  desert: { sat: 0.86, con: -0.2, lo: [1.03, 0.99, 0.93], hi: [1.07, 1.01, 0.87], night: [0.88, 0.92, 1.2] },   // bleached and warm
  islands: { sat: 1.2, con: 0.15, lo: [0.92, 1.0, 1.07], hi: [1.03, 1.0, 0.95], night: [0.8, 0.95, 1.25] },   // saturated
};
const GOLDEN_HI = [1.05, 0.995, 0.92], GOLDEN_LO = [0.98, 0.98, 1.04];
// -> the composite's mood uniforms for a biome and the environment as it is now (into out: { mood, lo, hi, night })
export function moodFor(biomeKey, E, out = { mood: [1, 0, 0, 1], lo: [1, 1, 1], hi: [1, 1, 1], night: [0.85, 0.95, 1.2] }) {
  const M = MOODS[biomeKey] || MOODS.countryside;
  const k = (1 - 0.5 * (E.overcast || 0)) * (1 - 0.7 * E.night), g = (E.golden || 0) * (1 - (E.overcast || 0));
  for (let i = 0; i < 3; i++) {
    out.lo[i] = (1 + (M.lo[i] - 1) * k) * (1 + (GOLDEN_LO[i] - 1) * g);
    out.hi[i] = (1 + (M.hi[i] - 1) * k) * (1 + (GOLDEN_HI[i] - 1) * g);
    out.night[i] = M.night[i];
  }
  out.mood[0] = 1 + (M.sat - 1) * k + 0.07 * g; out.mood[1] = M.con * k; out.mood[2] = 0.035 * E.night; out.mood[3] = 1;
  return out;
}

// ---------------- environment model ----------------
const mixv = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const scalev = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const nrm3 = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };

// sand: the biome's (desert): a clear day is hazier and warmer at the horizon, and its 'rain' is a sandstorm - an
// ochre murk that swallows the sun and closes the view in to ~100 m
export function computeEnv(env, lightning = 0, sand = 0) {
  const a = ((env.time - 6) / 12) * Math.PI;
  const sun = nrm3([Math.cos(a) * 0.82, Math.sin(a), 0.3 + Math.cos(a) * 0.08]);
  const moon = nrm3([-sun[0] * 0.8, Math.max(0.25, -sun[1]) , 0.45]);
  const sy = sun[1];
  const day = smoothstep(-0.14, 0.1, sy);
  const night = 1 - day;
  const golden = (1 - smoothstep(0.02, 0.38, sy)) * smoothstep(-0.12, 0.04, sy);
  const cloud = env.cloud, rain = env.rain;
  const overcast = smoothstep(0.4, 1.0, cloud);
  const sunUp = sy > -0.03;
  const light = sunUp ? sun : moon;
  let sunColor = mixv([3.0, 1.45, 0.62], [2.7, 2.38, 1.95], smoothstep(0.02, 0.38, sy));
  sunColor = scalev(sunColor, smoothstep(-0.03, 0.06, sy));
  if (!sunUp) sunColor = scalev([0.16, 0.2, 0.32], smoothstep(-0.03, -0.18, sy));
  sunColor = scalev(sunColor, 1 - overcast * 0.78);
  // war-torn atmosphere: dusty, desaturated sky and a brownish-grey haze at the horizon
  let zen = mixv([0.13, 0.245, 0.47], [0.17, 0.2, 0.4], golden);
  let hor = mixv([0.6, 0.6, 0.57], [0.9, 0.55, 0.32], golden);
  zen = mixv(zen, [0.004, 0.007, 0.018], night); hor = mixv(hor, [0.02, 0.03, 0.055], night);
  const grey = scalev([0.46, 0.49, 0.53], lerp(0.04, 1, day) * (1 - rain * 0.35));
  zen = mixv(zen, scalev(grey, 0.85), overcast); hor = mixv(hor, grey, overcast);
  let ambSky = mixv(mixv([0.25, 0.334, 0.475], [0.27, 0.326, 0.5], golden), [0.035, 0.05, 0.09], night);
  let ambGnd = mixv([0.24, 0.21, 0.16], [0.02, 0.022, 0.03], night);
  ambSky = mixv(ambSky, scalev([0.42, 0.45, 0.5], lerp(0.08, 1, day)), overcast * 0.5);
  ambGnd = mixv(ambGnd, scalev([0.24, 0.23, 0.21], lerp(0.08, 1, day)), overcast * 0.4);
  const glow = scalev(mixv([1.0, 0.75, 0.45], [1.3, 0.6, 0.25], golden), day * (1 - overcast * 0.85));
  const storm = rain * sand;
  if (sand > 0) {
    hor = mixv(hor, scalev([0.74, 0.62, 0.46], lerp(0.05, 1, day)), sand * 0.35 * (1 - overcast));   // dusty desert haze
    const dust = scalev([0.6, 0.42, 0.25], lerp(0.04, 1, day));
    zen = mixv(zen, scalev(dust, 0.8), storm * 0.85); hor = mixv(hor, dust, storm);
    sunColor = scalev(mixv(sunColor, scalev([2.6, 1.6, 0.8], smoothstep(-0.03, 0.06, sy)), storm * 0.6), 1 - storm * 0.45);
    ambSky = mixv(ambSky, scalev([0.46, 0.36, 0.24], lerp(0.08, 1, day)), storm * 0.7);
    ambGnd = mixv(ambGnd, scalev([0.3, 0.23, 0.15], lerp(0.08, 1, day)), storm * 0.5);
  }
  const flash = lightning * 2.2;
  const wd = env.windDir;
  return {
    light, sun, moon, sunColor, zen, hor, ambSky, ambGnd, glow, night, day, golden, overcast,
    flashAmb: [flash * 0.8, flash * 0.85, flash],
    fog: 0.0026 + rain * 0.0065 * (1 - sand) + storm * 0.02 + sand * 0.0006 + overcast * 0.001 + night * 0.0005,
    exposure: lerp(2.23, 0.58, day) * (1 + overcast * 0.12 * day),
    cloud, wet: env.wet, rain,
    wind: [Math.cos(wd), Math.sin(wd), env.windSpeed, 0],
  };
}

// Every program the renderer uses: [vertex, fragment, defines]. They don't depend on the map, so startShaders()
// hands them all to the driver at page load and they compile (side by side: KHR_parallel_shader_compile, checked on
// first use in Program.check) while the socket opens and the map builds - on a phone's first visit, or after an
// update, compiling them was seconds on the title screen's critical path. The Renderer takes them over.
const SHADOW = '#define SHADOW 1\n', WOOD = '#define WOOD\n';
export const PROGRAMS = {
  // the bakes first (deleted once used): the Renderer's constructor runs them, so it waits for these alone - a driver
  // that compiles in the order handed over (one at a time) would otherwise make it wait for every program before them
  leafGen: [SH.LEAFGEN_VS, SH.LEAFGEN_FS],
  treeBake: [SH.TREE_VS, SH.TREE_FS, '#define BAKE\n'],
  needleGen: [SH.FS_TRI_VS, SH.NEEDLEGEN_FS],
  fieldGen: [SH.FS_TRI_VS, SH.FIELDGEN_FS],
  groundGen: [SH.FS_TRI_VS, SH.GROUNDGEN_FS], groundNormal: [SH.FS_TRI_VS, SH.GROUNDNORMAL_FS],
  // terrain variants: full or lite. Depot-pad decals (uPadCount: only the chunks round the bases) and rain puddles
  // (uPuddles) are in both, switched by uniforms: variants of their own had been four more programs to compile, 100-450
  // ms apiece at first use in Safari on a Mac, 170-250 on an iPhone. With puddles in it the full one measured no dearer
  // dry (M1, 1920x1080, within 0.15 ms of a ~2.2 ms terrain pass)
  terrain: [SH.TERRAIN_VS, SH.TERRAIN_FS],
  terrainLite: [SH.TERRAIN_VS, SH.TERRAIN_FS, '#define T_LITE\n'],            // relief: simpler ground, flat puddles near the camera
  // and both without the lamps (T_NOLAMPS), for the ground no lamp reaches: all day, and most of it at night. The lamp
  // loop alone, never run (no lights at noon), made the terrain's shading 1-4.5 ms dearer at 1080p on an M1 Pro - 4.5 of
  // 5.9 looking out over the land beyond the map - however it was written (a loop of 4 or 12, unrolled, a single light)
  // Made for the kind of land being played, once the map is known (landPrograms): snow, sand and rocky shores had cost a green
  // map's ground a seventh of its shading for being in the program, never run
  terrainNL: [SH.TERRAIN_VS, SH.TERRAIN_FS, '#define T_NOLAMPS\n'],
  terrainLiteNL: [SH.TERRAIN_VS, SH.TERRAIN_FS, '#define T_LITE\n#define T_NOLAMPS\n'],
  terrainPlain: [SH.TERRAIN_VS, SH.TERRAIN_PLAIN_FS],   // the first picture's on Direct3D, and till the ground for a map's land is in (groundFor)
  // the ground painted into two pictures, and drawn out of them (bakeGround): made only once a step wants it (BAKED)
  terrainBake: [SH.TERRAIN_VS, SH.TERRAIN_FS, '#define T_LITE\n#define T_NOLAMPS\n#define T_BAKE\n'],
  terrainBaked: [SH.TERRAIN_VS, SH.TERRAIN_BAKED_FS], terrainBakedNL: [SH.TERRAIN_VS, SH.TERRAIN_BAKED_FS, '#define T_NOLAMPS\n'],
  terrainD: [SH.TERRAIN_VS, SH.DEPTH_FS],
  box: [SH.BOX_VS, SH.BOX_FS],
  boxD: [SH.BOX_VS, SH.DEPTH_FS],
  // the same in parts, a program for each group of materials: what Direct3D draws with (BoxParts)
  ...Object.fromEntries(SH.BOX_PARTS.map((mats, i) => [`box${i + 1}`, [SH.BOX_VS, SH.BOX_FS, SH.boxPart(mats)]])),
  // the window panes and an optic's coated glass, which are blended: BOX_FS for that material alone. Blending makes a program
  // another one to Metal, so drawn with `box` they had it built twice: 0.5 s of an M1-class Mac's first frame, more on a phone
  boxLite: [SH.BOX_VS, SH.BOX_FS, '#define B_LITE\n'],   // in its place in the first picture where box is long in the making (Renderer.light)
  glass: [SH.BOX_VS, SH.BOX_FS, `#define ONE_MAT ${MAT.WINDOW}\n`],
  lens: [SH.BOX_VS, SH.BOX_FS, `#define ONE_MAT ${MAT.LENS}\n`],
  sheet: [SH.BOX_VS, SH.SHEET_FS, '#define SHEET\n'],   // vehicles with a texture sheet (drawSheets)
  tree: [SH.TREE_VS, SH.TREE_FS],
  treeD: [SH.TREE_VS, SH.TREE_FS, SHADOW],
  grass: [SH.GRASS_VS, SH.GRASS_FS],
  grassBake: [SH.FS_TRI_VS, SH.GRASS_BAKE_FS],   // (the clumps, worked out once each: grass.js)
  grassGust: [SH.FS_TRI_VS, SH.GRASS_GUST_FS],
  treeV: [SH.TREE_VS, SH.TREE_FS, '#define VEL\n'], grassV: [SH.GRASS_VS, SH.GRASS_FS, '#define VEL\n'],   // what sways, writing its own motion for TAA (velOn)
  // a detailed wood's trees (woodfield.js), made only on a map that has one
  mud: [SH.CRAG_VS, SH.MUD_FS], mudD: [SH.CRAG_VS, SH.DEPTH_FS],   // the trenches' (trenchfield.js), on a map that has them
  crag: [SH.CRAG_VS, SH.CRAG_FS], cragD: [SH.CRAG_VS, SH.DEPTH_FS],   // the outcrops' (cragfield.js), on a map that has them
  treeW: [SH.TREE_VS, SH.TREE_FS, WOOD], treeWD: [SH.TREE_VS, SH.TREE_FS, WOOD + SHADOW], treeWV: [SH.TREE_VS, SH.TREE_FS, WOOD + '#define VEL\n'], treeWBake: [SH.TREE_VS, SH.TREE_FS, WOOD + '#define BAKE\n'],
  grassLite: [SH.GRASS_VS, SH.GRASS_FS, '#define G_LITE\n'],   // the low preset's floor of grass (grass.js FLOOR): the cover's every rule, fewer looks
  water: [SH.WATER_VS, SH.WATER_FS],
  sky: [SH.SKY_VS, SH.SKY_FS],
  clouds: [SH.FS_TRI_VS, SH.CLOUD_FS, '#define NOISE_T\n'],
  rain: [SH.RAIN_VS, SH.RAIN_FS],
  part: [SH.PART_VS, SH.PART_FS],
  partDown: [SH.FS_TRI_VS, SH.PART_DOWN_FS],   // the half-resolution particles' depth (renderer.halfParticles)
  partUp: [SH.FS_TRI_VS, SH.PART_UP_FS],       // and their composite over the scene
  portrait: [SH.FS_TRI_VS, SH.PORTRAIT_FS],    // the deploy screen's soldier laid over the canvas (renderer.drawPortrait)
  ao: [SH.FS_TRI_VS, SH.AO_FS],                // ambient occlusion from the depth buffer (renderer.drawAO)
  aoApply: [SH.FS_TRI_VS, SH.AO_APPLY_FS],     // and its blur by depth over the scene's colour
  beams: [SH.FS_TRI_VS, SH.BEAMS_FS],          // the sunlight in the air (renderer.drawBeams)
  cone: [SH.FS_TRI_VS, SH.CONE_FS],            // a lamp's light in the night's air (renderer.marchCones)
  beamsApply: [SH.FS_TRI_VS, SH.BEAMS_APPLY_FS],   // and their blur by depth, added to the scene
  taa: [SH.FS_TRI_VS, SH.TAA_FS],              // temporal anti-aliasing and upscaling (renderer.taa)
  splat: [SH.SPLAT_VS, SH.SPLAT_FS],
  decal: [SH.DECAL_VS, SH.DECAL_FS],
  down: [SH.FS_TRI_VS, SH.DOWN_FS],
  up: [SH.FS_TRI_VS, SH.UP_FS],
  comp: [SH.FS_TRI_VS, SH.COMPOSITE_FS],
  rays: [SH.FS_TRI_VS, SH.RAYS_FS],
  sunVis: [SH.FS_TRI_VS, SH.SUNVIS_FS],
  flag: [SH.FLAG_VS, SH.FLAG_FS],
  flagD: [SH.FLAG_VS, SH.FLAG_FS, SHADOW],
  skin: [SH.SKIN_VS, SH.SKIN_FS],           // soldiers (used once the characters arrive)
  skinD: [SH.SKIN_VS, SH.SKIN_DEPTH_FS],
};
// GPUs that shade only the surface each pixel shows (Apple's: Macs, iPhones) skip the depth pre-passes, which only
// cost them there (~0.6-0.7 ms, M1 Pro 1080p): the foliage's too
// (telemetry: on a Mac its first draw shared ~120 ms frames on the title with another program's)
export const hidesUnseen = (gl) => /apple/i.test(gpuString(gl));
// Windows' browsers (ANGLE on Direct3D 11) compile a program beside the page for its first output alone; drawn into two pictures at
// once it's compiled again at that draw, in the process that draws the whole browser: TAA's mask (maskTex) had a GTX 1080's
// first frame, and every window of the browser with it, stand still for 33 s. So no TAA there, nor picked by hand (BF.taa still does)
// BOX_FS as several programs, a group of its materials each (SH.BOX_PARTS), in the place of the one: what's set on it reaches a part
// when that's drawn with (Renderer.eachPart), so a part no list has anything of costs nothing
export class BoxParts {
  constructor(parts) { this.parts = parts; this.set = new Map(); this.ver = 0; this.vp = null; parts.forEach((p, i) => { p.partVer = -1; p.isBox = true; p.first = SH.BOX_PARTS[i][0]; }); }
  use() { this.ver++; return this; }   // (another program's textures may be on the units: setCommon again for the next that's drawn with)
  u(name) { return this.parts[0].u(name); }
  put(how, name, args) { this.set.set(name, [how, args]); this.ver++; return this; }
  ready() { return this.parts.every((p) => p.ready()); }
  get begun() { return this.parts.every((p) => p.begun); }
  get used() { return this.parts.every((p) => p.used); }
}
for (const how of ['f', 'i', 'v2', 'v3', 'v4', 'm4']) BoxParts.prototype[how] = function (name, ...args) { return this.put(how, name, args); };
const PART_BIT = new Uint8Array(64); SH.BOX_PARTS.forEach((mats, i) => { for (const m of mats) PART_BIT[m] = 1 << i; });
const PART_OF = new Uint8Array(64), partOf = (data, o) => PART_OF[data[o + 19] + 0.5 | 0];   // (which one draws an instance)
 SH.BOX_PARTS.forEach((mats, i) => { for (const m of mats) PART_OF[m] = i; });
export const noTaa = (gl) => /Direct3D/i.test(gpuString(gl));
// what sways writing its own motion (the VEL programs), only where Auto's steps use TAA: not on phones, tablets or Intel's
// integrated graphics, slow to compile them (TAA picked there by hand has them made then: taaJitter)
const SWAY = ['treeV', 'grassV'];
const without = (table, names) => Object.fromEntries(Object.entries(table).filter(([k]) => !names.includes(k)));
// The programs that are mostly noise take it from a table on Direct3D (NOISE_T in shaders.js), whose compiler works through every hash
// written out: on the GTX 1080 PC box took 15.5 s in place of 29.4, terrain 6.2 for 11.6, terrainLite 3.7 for 6.0, sheet 0.8 for 1.2
const PARTS = SH.BOX_PARTS.map((_, i) => `box${i + 1}`), d3d = (gl) => /Direct3D/i.test(gpuString(gl));
const TABLED = [...PARTS, 'boxLite', 'terrain', 'terrainLite', 'terrainPlain', 'terrainNL', 'terrainLiteNL', 'skin', 'water', 'sheet', 'crag', 'mud'], TABLE_DEF = '#define NOISE_T\n';
// There the first ground is a plain one of its own (terrainPlain, 1 s on that PC), and the full and the simple one are made for the map's land
// alone (landPrograms: 6.2 -> 4.2 s), any land's only for the level editor's overlays
const TOOLS = typeof document !== 'undefined' && document.querySelector?.('meta[name="gl-music"]')?.content === 'off', ownLand = (gl) => !TOOLS && d3d(gl);
const tabled = (gl, T) => (d3d(gl) ? Object.fromEntries(Object.entries(T).map(([k, v]) => [k, TABLED.includes(k) ? [v[0], v[1], (v[2] || '') + TABLE_DEF] : v])) : T);
const programTable = (gl) => {
  const own = tabled(gl, without(PROGRAMS, [...BAKED, ...WOOD_PROGRAMS, ...CRAG_PROGRAMS, ...MUD_PROGRAMS, ...(hidesUnseen(gl) ? ['boxLite'] : []), ...(d3d(gl) ? ['box'] : PARTS), ...(ownLand(gl) ? ['terrain', 'terrainLite'] : ['terrainPlain'])]));
  return gpuStepsFor(deviceClass(), gpuString(gl)).steps.some((st) => st[4]) ? own : without(own, SWAY);
};
// What the title's first picture draws with, handed over at page load; the rest once it's up (Renderer.moreShaders), so the wait for
// it is for these alone. One left out by mistake costs a wait in the frame that uses it, no more. A phone's title is drawn at
// the low preset
const FIRST = ['leafGen', 'treeBake', 'needleGen', 'fieldGen', 'groundGen', 'groundNormal', 'terrain', 'terrainLite', 'terrainPlain', 'terrainD', 'box', 'boxD', 'glass', 'sheet', 'tree', 'treeD', 'grassBake', 'grassGust', 'grassLite', 'water', 'sky', 'clouds', 'part', 'splat', 'down', 'up', 'comp', 'flag', 'flagD', 'skin', 'skinD'];
const FIRST_DESKTOP = ['grass', 'treeV', 'grassV', 'taa', 'ao', 'aoApply', 'partDown', 'partUp', 'rays', 'sunVis'];
const BAKED = ['terrainBake', 'terrainBaked', 'terrainBakedNL'];
const NOT_ON_PHONES = ['beams', 'beamsApply', 'cone', 'taa'];   // (nor on tablets: made should one be used after all, TAA picked by hand)
const LANDS = ['terrainNL', 'terrainLiteNL'], LITES = ['terrainLite', 'terrainLiteNL'], landNum = (v) => (+v || 0).toFixed(4);
const landDef = (P) => `#define LAND\n#define L_SNOW ${landNum(P.snow)}\n#define L_SNOWLINE ${landNum(P.snowLine)}\n#define L_SAND ${landNum(P.sand)}\n#define L_ROCKY ${landNum(P.rocky)}\n`;
const laterShader = (name) => !FIRST.includes(name) && (deviceClass() !== 'desktop' || !FIRST_DESKTOP.includes(name));
// Not Apple's: a driver may compile them one after another with the page standing still (Linux: 7-18 s), so they're handed over in lots as it
// takes them (fieldkit/gfx/handover.js), and where that goes slowly the title starts on the fewest, drawn at the low preset with
// the simpler ground and boxLite for box, until these are in too (Renderer.light). On Windows (ANGLE on Direct3D 11, a GTX 1080 and a
// 4-core CPU) box alone took 29 s, terrain 12, terrainLite 6, no other over 2: all at once, the first picture had come after 49
const LIGHT = [...FIRST.filter((k) => k !== 'terrain' && k !== 'box'), 'boxLite', 'sunVis'], FULLER = ['box', ...PARTS, 'terrain', ...FIRST_DESKTOP, 'beams', 'beamsApply', 'cone'];
const LIGHT_OVER = 15000;
// Direct3D compiles beside the page, on threads Chrome needs for its own drawing too: half the cores' worth at a time, the longest first.
// SOON: what the first picture does without there, begun as it's being made: the soldiers' and vehicles' programs, 2.5 s of compiling that all else had waited
// behind, have nothing to draw till the models are down (whenIn), and the flags, panes and particles come a moment later (lacking)
const SOON = ['flag', 'flagD', 'sheet', 'skin', 'skinD', 'part', 'glass'];
// Firefox says nothing of a program being ready, builds them one after another, and what's drawn meanwhile waits behind them (Program.ready): there
// the title waits for all the first picture draws with, SOON too, the rest is begun once that is up and off live play alone, one at a time -
// and on Intel's integrated graphics where the first lot took over STAY_LIGHT ms the light picture stays, under Auto: each program of the full one
// had stopped such a laptop's title for seconds (7.7 for the light cones), for a picture it has no time to draw. REST: what the light one uses now and then
const oneByOne = (gl) => !gl.getExtension('KHR_parallel_shader_compile') && !hidesUnseen(gl), STAY_LIGHT = 12000, REST = ['rain', 'decal', 'lens'];
const atOnce = (gl) => (d3d(gl) ? clamp((navigator.hardwareConcurrency || 4) >> 1, 2, 6) : 0);
const LONGEST = ['terrainLite', 'water', 'terrainPlain', 'boxLite', 'comp', 'tree', 'groundGen'];   // (1.1 s down to 0.7 on that PC, no other over 0.4)
const lots = (gl) => (hidesUnseen(gl) ? null : { beside: atOnce(gl), single: oneByOne(gl), first: d3d(gl) ? [...LONGEST, ...LIGHT.filter((k) => !LONGEST.includes(k) && (oneByOne(gl) || !SOON.includes(k)))] : LIGHT, then: [...(d3d(gl) ? SOON : []), 'box', ...PARTS, 'terrain', ...(deviceClass() === 'desktop' ? FIRST_DESKTOP : [])] });
// (`all`: every one at once - the graphics made again in the middle of a match, whose next frame uses most of them; but a phone's still not those it never draws with)
export const startShaders = (canvas, all = false, wait = null) => startPrograms(canvas, programTable, { head: SH.withHead, wait, lots: all ? null : lots, later: all ? (name) => LANDS.includes(name) || deviceClass() !== 'desktop' && NOT_ON_PHONES.includes(name) : laterShader });
export { whenEarlyReady as shadersSettled };   // (the early table compiled: main.js holds the world's start until then)

// BF.shaderTimes(): every program compiled, linked and drawn once on its own, in a context of its own, timed to a
// readback - which programs a driver is slow on (ANGLE on Direct3D compiles HLSL at link and again at first draw).
// Each one blocks the page while it compiles.
export async function timePrograms(names = Object.keys(PROGRAMS)) {
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = 4;
  const gl = canvas.getContext('webgl2', { antialias: false, powerPreference: 'high-performance' });
  if (!gl) return null;
  const px = new Uint8Array(4), out = {};
  for (const name of names) {
    await new Promise((r) => setTimeout(r, 0));
    const [vs, fs, d] = PROGRAMS[name];
    const t0 = performance.now();
    const p = new Program(gl, vs, fs, d, SH.withHead);
    let ok = true;
    try { p.check(); } catch { ok = false; }
    const t1 = performance.now();
    if (ok) { gl.useProgram(p.p); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); }
    const t2 = performance.now();
    out[name] = { link: Math.round(t1 - t0), draw: Math.round(t2 - t1), ...(ok ? {} : { failed: true }) };
    gl.deleteProgram(p.p); gl.deleteShader(p.sh[0]); gl.deleteShader(p.sh[1]);
  }
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return out;
}

// one instance (BOX_STRIDE 20 floats) copied: a subarray view and set() for each had made a new object per instance
function copy20(dst, d, src, o) {
  dst[d] = src[o]; dst[d + 1] = src[o + 1]; dst[d + 2] = src[o + 2]; dst[d + 3] = src[o + 3]; dst[d + 4] = src[o + 4];
  dst[d + 5] = src[o + 5]; dst[d + 6] = src[o + 6]; dst[d + 7] = src[o + 7]; dst[d + 8] = src[o + 8]; dst[d + 9] = src[o + 9];
  dst[d + 10] = src[o + 10]; dst[d + 11] = src[o + 11]; dst[d + 12] = src[o + 12]; dst[d + 13] = src[o + 13]; dst[d + 14] = src[o + 14];
  dst[d + 15] = src[o + 15]; dst[d + 16] = src[o + 16]; dst[d + 17] = src[o + 17]; dst[d + 18] = src[o + 18]; dst[d + 19] = src[o + 19];
}
const byD2 = (a, b) => a.d2 - b.d2;
const UP3 = [0, 1, 0], NL_WAIT = 900;
// the passes that can be left out of a frame (pmark's names) and the switches that do it: Renderer.draw. Not the setup,
// the glass over the water or the composite: without those there is no picture
// The title's first picture on an Apple device, built up over a few frames nobody sees (main.js firstSteps): what each leaves out.
// Metal builds a program for each way it's drawn with, at its first draw there, and those of a whole frame at once stopped the page
// for seconds. prewarm() before it only cost more: a program drawn with alone is built for that, then again for the real thing
// Only the first touches the canvas, the composite built for it there: a frame that draws on it is presented, and Safari's page stands
// still for that until all of the frame is built
const WHOLE = { unseen: true, offCanvas: true }, LAST = { ...WHOLE, particles: true, rain: true, flagCloths: true, glass: true }, NO_WATER = { ...LAST, water: true };
const NO_LAND = { ...NO_WATER, terrain: true, skirt: true, foliage: true, grass: true, sky: true, decals: true, ao: true, beams: true };
export const FIRST_STEPS = [{ ...NO_LAND, offCanvas: false, static: true, props: true, noPrepass: true, dynamic: true, chars: true }, NO_LAND, { ...NO_LAND, terrain: false, skirt: false }, NO_WATER, LAST, WHOLE];
// How much there is to build in each of them, and for a program drawn with by itself: the ms
// Metal took on an M1 Pro, every shader new to it (BuildPace goes by their proportions: a phone takes longer for them all)
export const STEP_WORK = [350, 706, 572, 318, 177, 420];
export const BUILD_WORK = { box: 650, terrain: 390, terrainLite: 304, terrainNL: 296, terrainLiteNL: 222, skin: 190, water: 165, sheet: 145, comp: 120, tree: 110, flag: 105, part: 105, grass: 83, glass: 80, lens: 72, grassBake: 66, grassLite: 55 };
const UPLOAD_TURN = 60, SMALL_WORK = 30, LOT = 100;   // (any other program's; and how much warmSome() hands over together)

// what a program is blended with where it's drawn, for prewarm()
const over = (gl) => gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA), premul = (gl) => gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
const DOME_FIRST = 6;   // looks a new cloud dome is drawn with (drawCloudDome)
const BLENDED = { clouds: (gl) => gl.blendFunc(gl.CONSTANT_ALPHA, gl.ONE_MINUS_CONSTANT_ALPHA), water: over, glass: premul, part: premul, partUp: premul, rain: premul, lens: (gl) => gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE), aoApply: (gl) => gl.blendFuncSeparate(gl.DST_COLOR, gl.ZERO, gl.ZERO, gl.ONE) };
const SHADOW_OFF = { shadow: true };
const PASS_OFF = {
  shadow: SHADOW_OFF, shadowStatic: SHADOW_OFF, shadowPart: SHADOW_OFF, shadowDyn: SHADOW_OFF, shadowFoliage: SHADOW_OFF, shadowFade: SHADOW_OFF, clouds: { clouds: true },
  prepass: { noPrepass: true }, terrain: { terrain: true, terrainShade: false }, skirt: { skirt: true }, static: { static: true, props: true }, dynamic: { dynamic: true }, chars: { chars: true },
  flagCloths: { flagCloths: true }, decals: { decals: true }, foliage: { foliage: true, foliagePre: true }, grass: { grass: true }, grassNear: { grassNear: true }, ao: { ao: true }, beams: { beams: true },
  sky: { sky: true }, water: { water: true }, particles: { particles: true, rain: true }, viewmodel: { viewmodel: true }, post: { post: true, portrait: true }, rays: { post: true },
};
// (units past the 16 a fragment shader's own passes share, and past those prewarm() hands out)
const CLOUD_UNIT = 29, PAD_UNIT = 30, NOISE_UNIT = 31, GROUND_UNIT = 27;   // (texture units nothing else uses: what's bound there stays; GROUND_UNIT and the next)
// the ground's pictures (bakeGround): texels a side, a tile's, tiles painted a frame, and how long a crater's wait (ms)
const GROUND_PX = 2048, GROUND_TILE = 256, GROUND_LOT = 2, GROUND_WAIT = 700;
// The depot pads' index (padIndex): for each PAD_CELL m square the pads (x, z, yaw, kind each) that may reach into it, up to four, + 1
const PAD_REACH = [5.75, 4.1, 5.2];   // m from its middle, by kind: a large bay's corner, a small one's, a helipad's rim, their crumbling edge with them (depotPad)
export function padSquares(pads, size) {
  const C = SH.PAD_CELL, N = Math.ceil(size / C), D = new Uint8Array(N * N * 4);
  for (let i = 0; i * 4 < pads.length; i++) {
    const x = pads[i * 4] + size / 2, z = pads[i * 4 + 1] + size / 2, r = PAD_REACH[pads[i * 4 + 3]] ?? PAD_REACH[0];
    const at = (v) => Math.max(0, Math.min(N - 1, Math.floor(v / C)));
    for (let j = at(z - r); j <= at(z + r); j++) for (let k = at(x - r); k <= at(x + r); k++) {
      if (Math.hypot(Math.max(k * C - x, 0, x - (k + 1) * C), Math.max(j * C - z, 0, z - (j + 1) * C)) > r) continue;   // (the square's nearest point)
      const o = (j * N + k) * 4;
      for (let q = 0; q < 4; q++) if (!D[o + q]) { D[o + q] = i + 1; break; }
    }
  }
  return D;
}
function noiseTable() {
  const N = 256, f = (v) => v - Math.floor(v), h = new Uint8Array(N * N), D = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const a = f(x * 0.1031), b = f(y * 0.1031), d = a * (b + 33.33) + b * (a + 33.33) + a * (a + 33.33); h[y * N + x] = Math.round(f((a + d + b + d) * (a + d)) * 255); }   // (hash12)
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const o = (y * N + x) * 4, r = (x + 1) & 255, u = ((y + 1) & 255) * N; D[o] = h[y * N + x]; D[o + 1] = h[y * N + r]; D[o + 2] = h[u + x]; D[o + 3] = h[u + r]; }
  return D;
}
// what the geometry is made with: a vertex array bound, a buffer filled, a float attribute pointed at the buffer bound
const makers = (gl) => ({
  mkVAO: () => { const v = gl.createVertexArray(); gl.bindVertexArray(v); return v; },
  buf: (data, target = gl.ARRAY_BUFFER, usage = gl.STATIC_DRAW) => { const b = gl.createBuffer(); gl.bindBuffer(target, b); gl.bufferData(target, data, usage); return b; },
  attr: (loc, size, stride, off, div = 0) => { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, gl.FLOAT, false, stride, off); gl.vertexAttribDivisor(loc, div); },
});
// an S x S map of one byte a texel into tex (made if there's none), smooth and clamped
function uploadMask(gl, tex, S, data) {
  tex ||= gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, S, S, 0, gl.RED, gl.UNSIGNED_BYTE, data);
  for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR);
  for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
  return tex;
}
// a tree's instance into D at o, with `share` of its cards
function putTree(D, o, t, share) {
  D[o] = t.x; D[o + 1] = t.y - 0.2; D[o + 2] = t.z; D[o + 3] = t.seed + Math.round((t.burn || 0) * 15) + (t.kind || 0) * 16;   // (how burnt, in whole steps over the seed's fraction, and a detailed wood's kind over that: TREE_VS)
  D[o + 4] = t.sy; D[o + 5] = t.sxz; const keep = 1 - (t.torn || 0); D[o + 6] = t.fall > 0 ? t.fall + 4 * Math.round((t.torn || 0) * 10) : 0; D[o + 7] = t.fall > 0 ? t.fallDir : 1 - share * keep;   // (a standing tree's last: the share of its cards left out, shot away (scars.js) or coming in; a felled one's rides over its angle, in tenths)
}
// boxes (instances) as a list with what culling it needs: each one's size, a sphere round them all
function boxList(data) {
  const S = BOX_STRIDE, n = data.length / S, size = new Float32Array(n), lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  for (let i = 0; i < n; i++) { size[i] = shownSize(data, i * S); for (let k = 0; k < 3; k++) { const v = data[i * S + 12 + k]; if (v < lo[k]) lo[k] = v; if (v > hi[k]) hi[k] = v; } }
  return { data, n, size, x: (lo[0] + hi[0]) / 2, y: (lo[1] + hi[1]) / 2, z: (lo[2] + hi[2]) / 2, r: Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 2 + 0.5 };
}
// What the shelling threw about on this map (scars.js): a list of boxes a crater and a felled tree, each worked out the first time the eye
// comes near it, and again when a later crater reaches it
class ScarBits {
  constructor(map) { this.map = map; this.n = 0; this.seen = []; this.field = new ChurnField(map.size); this.at = []; this.trees = new Map(); this.out = []; }
  // (at: what there is to lay, [x, z, how far it lies, its list or null where there's nothing, undefined till it's worked out, make])
  crater(i) {
    const C = this.map.craters, [x, z, r] = C[i];
    for (const q of this.at) if (q.list !== undefined && (q.x - x) ** 2 + (q.z - z) ** 2 < (q.r + r * 1.25 + 3) ** 2) q.list = undefined;
    this.at.push({ x, z, r: r * 2.6 + 3, list: undefined, make: () => craterBits(this.map, C, i) });
  }
  stump(t, instant) { if (t.boxId === undefined || this.trees.has(t)) return; const q = { x: t.x, z: t.z, r: 3, list: undefined, from: instant ? 0 : performance.now() + 150, make: () => stumpBits(this.map, t) }; this.trees.set(t, q); this.at.push(q); }
  near(cp) {
    const out = this.out; out.length = 0;
    for (const q of this.at) if (q.list && (q.x - cp[0]) ** 2 + (q.z - cp[2]) ** 2 < (BITS_DIST + q.r) ** 2) out.push(q.list);
    return out;
  }
  // up to `most` near ones worked out now; whether any was
  work(cp, now, most) {
    let did = 0;
    for (const q of this.at) {
      if (q.list !== undefined || q.from > now || (q.x - cp[0]) ** 2 + (q.z - cp[2]) ** 2 > (BITS_DIST + q.r + 8) ** 2) continue;
      const d = q.make(); q.list = d ? boxList(d) : null; if (++did >= most) break;
    }
    return did > 0;
  }
}
// (tree j of a cell, off its block; felled or burnt ones as they are now)
function layTree(m, C, j, share) {
  const D = m.data, o = m.count++ * TREE_STRIDE;
  if (C.touched) return putTree(D, o, C.list[j], share);
  const B = C.block, b = j * TREE_STRIDE; for (let k = 0; k < TREE_STRIDE; k++) D[o + k] = B[b + k];
  D[o + 7] = 1 - share;
}
export class Renderer {
  constructor(canvas, map, qualityName = 'high', title = false) {
    this.passRest = new PassRest(PASS_OFF);
    this.mist = { a: [0, 0, 0, 0], b: [0, 0, 0, 0] }; this.woodland = null; this.wood = null;   // (a wood in more detail: planWood, takeWood)
    this.smooth = new Set(); this.rehearsal = null; this.calm = true;   // (smoothed())
    this.overlay = new Float32Array(4);   // the level editor's terrain overlays (shaders.js editorOverlay)
    this.canvas = canvas;
    const early = takeEarly(canvas);
    const gl = early?.gl || glContext(canvas);
    if (!gl) throw new Error('WebGL2 is not supported on this device');
    this.gl = gl;
    this.map = map;
    MAP_SIZE = map.size; MAP_RES = map.res; FX_SIZE = mapTex(fxBase());
    this.apple = hidesUnseen(gl); this.noTaa = noTaa(gl);
    this.pace = new BuildPace(gl); this.waiting = [];   // (what's being built, waited for without stopping the page: main.js firstSteps, restBehindPoster; and who waits meanwhile, idle)
    this.hdr = !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));
    gl.getExtension('OES_texture_float_linear');
    this.maxSamples = gl.getParameter(gl.MAX_SAMPLES) || 0;
    this.E = computeEnv({ time: 15.5, cloud: 0.3, rain: 0, wet: 0, windDir: 0.5, windSpeed: 4 });
    this.leafColors = [
      [[0.06, 0.1, 0.06], [0.11, 0.14, 0.08]],  // pine needles
      [[0.11, 0.15, 0.06], [0.25, 0.25, 0.1]],  // broadleaf
      [[0.17, 0.2, 0.08], [0.32, 0.3, 0.13]],   // birch
      [[0.1, 0.13, 0.06], [0.2, 0.21, 0.1]],    // bush
      [[0.1, 0.14, 0.05], [0.3, 0.3, 0.1]],     // palm fronds
      [[0.13, 0.15, 0.06], [0.26, 0.25, 0.1]],  // acacia
    ];
    this.view = mat4.create(); this.proj = mat4.create(); this.viewProj = mat4.create(); this.invViewProj = mat4.create();
    this.nearFar = [0.06, 1500];
    this.lightView = mat4.create(); this.lightProj = mat4.create(); this.lightVP = mat4.create(); this.shadowMat = mat4.create();
    this.lightVPPrev = mat4.create(); this.shadowMatPrev = mat4.create(); this.shadowFade = 1;   // the shadow map before the last re-cast, fading out
    this.vmProj = mat4.create(); this.vmViewProj = mat4.create();
    this.lightPos = new Float32Array(48); this.lightCol = new Float32Array(48); this.lightDir = new Float32Array(48);
    this.lightOcc = new Float32Array(96); this.lightOccTop = new Float32Array(24);
    this.lightGrid = new Uint32Array(64); this.lightGridO = new Float32Array(3);   // which lights reach which cell (uLightGrid)
    this.planes = new Float32Array(24);
    this.stats = { draws: 0, tris: 0 };
    this.gpu = new GpuTimer(gl);
    // the weapon's depth pre-pass (render, 'viewmodel'): for GPUs that shade every covered pixel (Intel, AMD, NVIDIA);
    // Apple's (Macs, iPhones) skip hidden pixels already, and there it only cost ~0.6 ms more (M1 Pro, 1080p)
    this.vmPrepass = !hidesUnseen(gl);   // (and the foliage's)
    this.passStats = {}; this.syncMs = {};
    this.splats = new Float32Array(4096 * 8); this.splatCount = 0;
    this.benders = new Float32Array(16);

    this.programs = early?.programs || makePrograms(gl, programTable(gl), SH.withHead);
    this.hand = early?.hand || null;
    this.turns = d3d(gl) ? 3 : 1; this.often = this.turns > 1 ? gl.STATIC_DRAW : gl.DYNAMIC_DRAW;   // (sendOver)
    this.beside = d3d(gl); this.many = atOnce(gl) || 2; this.own = ownLand(gl);   // (many: programs compiling at a time off live play; own: the ground made for each land)
    this.lacks = true;   // (some passes' programs may not be in yet: lacking)
    this.light = !!this.hand?.slow;   // (drawn light until the rest of the programs are in: see LIGHT)
    this.oneByOne = oneByOne(gl); this.weak = this.oneByOne && this.light && this.hand.moved - this.hand.t0 > STAY_LIGHT && simpleGroundFor(deviceClass(), gpuString(gl));   // (weak: the light picture stays, under Auto)
    {   // (everything drawn with box goes by the table)
      const P = this.programs, lite = P.boxLite; this.fuller = Object.fromEntries((this.beside ? [...SOON, ...FULLER] : FULLER).filter((k) => P[k]).map((k) => [k, P[k]]));   // (what the light picture lacks)
      delete P.boxLite;
      this.parted = !P.box; this.wholeBox = P.box || new BoxParts(PARTS.map((k) => P[k]));
      this.setBox(this.light && lite ? lite : this.wholeBox);
    }
    this.built = Renderer.groundJob?.(map) || null;   // (the ground's arrays, if the worker has them: groundwork.js)
    this.buildGeometry();
    this.bakeLeafAtlas();
    this.bakeTrees();
    this.bakeGroundDetail();
    this.bakeTerrainFields();
    this.createGroundFx();
    this.createRoadTex();
    this.buildSkirtRing();
    this.landHash = map.hash; this.built = null;
    this.setQuality(qualityName, title);
  }

  // The ground without the lamps, in the variant for this map's land (LAND in shaders.js: its snow and sand as constants, nothing of the
  // level editor's), in place of the last map's; each is kept, so a rotation back to a land has it at once. Until it's
  // compiled and has been drawn with off live play the one for any land draws, the same to look at (see NL_WAIT)
  landPrograms() {
    if (this._landMap === this.map || !this.map) return;
    this._landMap = this.map;
    const d = landDef(this.biomePal());
    if (d === this._land) return;
    this._land = d; this._wanted = null; this._allBegun = false;
    Object.assign(this.programs, this.landMade(d));
  }
  landMade(d) {
    const made = this.lands ||= new Map(), out = {};
    for (const k of ownLand(this.gl) ? ['terrain', 'terrainLite', ...LANDS] : LANDS) {
      const [vs, fs, own] = tabled(this.gl, { [k]: PROGRAMS[k] })[k];
      let p = made.get(k + d);
      if (!p) { p = new Program(this.gl, vs, fs, own + d, SH.withHead, true); p.name = k; made.set(k + d, p); }
      out[k] = p;
    }
    return out;
  }
  // the next round's map is here (its file: { biome, coast }), the last one's card still up: its land's ground handed over now, not
  // as the round starts (moreShaders)
  landAhead({ biome: b, coast }) {
    const B = biome(b), d = landDef({ snow: B.snow, snowLine: B.snowLine, sand: B.sand, rocky: coast ? 1 : 0 });
    if (d !== this._land) { const made = this.landMade(d); this.ahead = this.needsLite() ? made : without(made, LITES); }
  }
  // the simple ground, 2 s of Direct3D's compiler for each of its two: there only once it's what the settings ask for (relief 5 on)
  needsLite() { return !this.beside || !!this.wantsLite; }
  // the ground that draws where lamps reach and till the one without them is in: the one asked for, the other should that be in
  // already, else the plain one
  groundFor(lite) {
    const P = this.programs, a = lite ? P.terrainLite : P.terrain, b = lite ? P.terrain : P.terrainLite;
    if (!this.own) return a || b;
    return a && this.settled(a) ? a : b && this.settled(b) ? b : P.terrainPlain;
  }
  // For a benchmark, which times the simple ground against the full one: both made and drawn with from the next frame on, not once wanted
  async everyGround() {
    if (!this.own) return;
    this.landPrograms();
    const names = ['terrain', ...LITES];
    for (const k of names) this.programs[k].start();
    await this.whenIn(...names);
    for (const k of names) this.programs[k].waited = NL_WAIT;
  }
  // whether p is one of those the light picture does without for now (never waited for)
  toComeIs(p) { return Object.values(this.fuller).includes(p) || !!this.own && (p === this.programs.terrain || p === this.programs.terrainLite); }
  // The passes whose program isn't in yet, left out till it is: a frame that used one would wait for it
  lacking() {
    const P = this.programs, no = (k) => !!P[k] && !P[k].ready(), out = {};
    if (no('flag')) out.flagCloths = true;
    if (no('glass')) out.glass = true;
    if (no('part')) out.particles = true;
    if (no('rain')) out.rain = true;
    if (no('decal')) out.decals = true;
    for (const k in out) return out;
    this.lacks = false; return null;
  }
  // Resolves once these programs are in: what only they draw (the soldiers, the models on a texture sheet) is put in then, what
  // stands in for it drawn meanwhile
  async whenIn(...names) { while (names.some((k) => this.programs[k] && !this.programs[k].ready())) await new Promise(requestAnimationFrame); }
  // whether to draw with p, which was made after the first picture: drawn with once already, off live play (prewarm), or ready for
  // NL_WAIT frames without such a moment
  settled(p) { return p.used || (p.ready() && (p.waited = (p.waited || 0) + 1) > NL_WAIT); }
  // which depot pads reach each PAD_CELL m square of the map, up to four, in their order (TERRAIN_FS depotPad)
  padIndex(pads) {
    const gl = this.gl, N = Math.ceil(MAP_SIZE / SH.PAD_CELL), D = padSquares(pads, MAP_SIZE);
    if (this.padIx) gl.deleteTexture(this.padIx);
    this.padIx = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + PAD_UNIT); gl.bindTexture(gl.TEXTURE_2D, this.padIx);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8UI, N, N); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, N, N, gl.RGBA_INTEGER, gl.UNSIGNED_BYTE, D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.activeTexture(gl.TEXTURE0);
  }
  // the clouds' shadow (cloudmap.js)
  cloudTex() {
    if (this._cloudT) return;
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + CLOUD_UNIT); gl.bindTexture(gl.TEXTURE_2D, this._cloudT = gl.createTexture()); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.R8, CLOUD_MAP, CLOUD_MAP); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, CLOUD_MAP, CLOUD_MAP, gl.RED, gl.UNSIGNED_BYTE, cloudBytes());
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.REPEAT], [gl.TEXTURE_WRAP_T, gl.REPEAT]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.activeTexture(gl.TEXTURE0);
  }
  // hash12x4's table (NOISE_T in shaders.js): each cell's four corners
  noiseTex() {
    if (this._noiseT) return this._noiseT;
    const gl = this.gl, t = this._noiseT = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + NOISE_UNIT); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, 256, 256); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 256, 256, gl.RGBA, gl.UNSIGNED_BYTE, noiseTable());
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    return t;
  }
  // the programs the first picture could do without (laterShader), a couple at a time; called each frame once it's up; or all at once
  // Where the page stands still while one compiles (hand.held) only off live play (`calm`), one at a time, what the light picture lacks first
  moreShaders(all = false, calm = true) {
    this.landPrograms();
    const alone = this.oneByOne || !!this.hand?.held;
    if (this.oneByOne && !all && (!this.shown || !calm)) return;
    if (this.weak && this.titleLight && !all) { startNext(Object.fromEntries(REST.map((k) => [k, this.programs[k]])), 1); return; }
    if (this.light) {
      // (each first draw and the targets made again are a stop of their own: off live play, or once they've been ready LIGHT_OVER ms)
      // Off live play each has been drawn with once before, a frame each (prewarm): all in the first whole frame, that took a second
      const late = this.fullAt && performance.now() - this.fullAt > LIGHT_OVER, here = (p) => p.ready() && (late || calm && p.used), ground = this.own ? this.programs[this.wantsLite ? 'terrainLite' : 'terrain'] : null, all = Object.values(this.fuller);
      if (ground) all.push(ground);
      if (this.programs.box !== this.wholeBox && (this.wholeBox.parts || [this.wholeBox]).every(here)) this.setBox(this.wholeBox);
      if (all.every((p) => p.ready())) this.fullAt ??= performance.now();
      if (all.every(here)) { this.light = false; this.applyQuality(); }
      this.toCome = ground ? { ground, ...this.fuller } : this.fuller;   // (the ground first: the longest)
    }
    if (alone && !calm) return;
    if (this._allBegun) {
      if (this.ahead && !startNext(this.ahead, 1)) this.ahead = null;
      if (this.needsLite()) for (const k of LITES) { const p = this.programs[k]; if (p && !p.begun) { p.start(); break; } }
      return;
    }
    const most = alone ? 1 : calm ? this.many : 2;
    if (this.light) { startNext(this.toCome, !this.shown && this.beside ? 2 : most); return; }   // (the first picture still to come: its own work wants the others)
    // (beside the page, the ground without the lamps last: it saves a GTX 1080 0.1-0.2 ms a frame, and is 3 s of compiling)
    this._wanted ||= this.beside ? { ...without(this.programs, this.own ? [...LANDS, 'terrainLite'] : LANDS), terrainNL: this.programs.terrainNL } : deviceClass() === 'desktop' ? this.programs : without(this.programs, NOT_ON_PHONES);
    this._allBegun = !startNext(this._wanted, all ? Infinity : most);
  }
  // the uniforms of the programs compiled so far asked for (Program.learn), `ms` of it at a time: true while there are more
  learnSome(ms = 6) {
    const t = performance.now();
    for (const k in this.programs) { const p = this.programs[k]; if (!p?.begun || p.info || !p.ready()) continue; if (performance.now() - t > ms) return true; p.learn(); }
    return false;
  }
  // programs never drawn with yet, drawn with once (prewarm): a big one alone, small ones a few together, many where the device has them
  // from the last visit; their work given to `pace`. False when there was none
  warmSome() {
    let work = 0;
    for (let name; work < (this.pace.quick() ? LOT * 8 : LOT) && (name = this.prewarm(true));) work += BUILD_WORK[name] || SMALL_WORK;
    if (work) this.pace.begin(work);
    return work > 0;
  }
  // What the settings in use will want beside that, built as warmSome() does: the box program without TAA's mask (bothMasks) and the
  // edges' samples (Rehearsal), a whole frame nobody sees drawn for each. False once one has brought nothing new; the rehearsal goes
  // on in the frames that are seen, for what comes into view later
  rehearseSome(f) {
    let work = 0;
    if (this.maskTex && !this.bothMasks) { this.bothMasks = true; work = BUILD_WORK.box; }
    if (this.rehearsal) this.rehearsal.rest = 0; else if (!work) return false;
    this.skip = WHOLE;
    try { this.draw(f); } finally { this.skip = {}; }
    for (const p of this.rehearsal?.met || []) work += BUILD_WORK[Object.keys(this.programs).find((k) => this.programs[k]?.begun === p)] || SMALL_WORK;
    if (work) this.pace.begin(work);
    return work > 0;
  }
  // Resolves when nothing is being built, for whatever sends the GPU a lot (meshes, textures): sent while Safari's other process
  // builds, it fills the way there and the page waits for the build after all. Only while the rest is built behind the poster
  // (`gentle`: main.js restBehindPoster), those who wait having UPLOAD_TURN ms between two lots of shaders
  idle() {
    if (!this.gentle || performance.now() < (this.turn || 0) || this.pace.done()) return Promise.resolve();
    return new Promise((go) => { this.waiting.push(go); setTimeout(go, 3000); });
  }
  letIn() { this.turn = performance.now() + UPLOAD_TURN; for (const go of this.waiting.splice(0)) go(); }
  // The next of what's left to build, `pace` allowing: everything compiled first, all at once - that goes on beside the page, and
  // asking whether it's done doesn't hold it up, where a draw made meanwhile would wait for all of it - then each drawn with. True
  // when it handed something over or waits for something; allWarm(): nothing left to come
  buildSome() {
    if (!this.pace.done()) return true;
    if (this.waiting.length) this.letIn();
    if (performance.now() < (this.turn || 0)) return true;
    this.moreShaders(true);
    return !programsReady(this.programs) || this.learnSome() || this.warmSome();
  }
  allWarm() { return !!this._allBegun && !Object.values(this.programs).some((p) => p?.begun && !p.used); }
  // every program the driver was handed has compiled (Program.ready): the title holds its first frame until then
  // instead of freezing in it, so the menu stays live while a phone compiles
  // the program boxes are drawn with. In parts it isn't one of the table's own, which hold real programs to be made, asked and drawn
  // with one by one (startNext, prewarm, programsReady, learnSome)
  setBox(p) {
    const P = this.programs, W = this.wholeBox;
    Object.defineProperty(P, 'box', { value: p, enumerable: !p.parts, configurable: true, writable: true });
    if (p !== W && !W.parts) P.whole = W; else delete P.whole;   // (under boxLite, the one to come: in the table, so prewarm draws with it once)
  }
  programsReady() { return this._allReady ||= this.light ? this.hand.first.every((k) => !this.programs[k] || this.programs[k].ready()) && this.programs.box.ready() : programsReady(this.programs); }
  pendingPrograms() {   // (the names still compiling, for telemetry; under the light picture `box` is boxLite, and the one still to come is in fuller)
    const all = this.light ? { ...this.programs, ...this.fuller } : this.programs;
    return Object.keys(all).filter((k) => all[k]?.begun && !all[k].ready());
  }

  // pass marker: GPU timer + triangle/draw counts per pass (perf overlay)
  pmark(name) {
    this.passNow = name;
    if (name && name === this.trip) throw new Error(`tripped: ${name}`);   // (dev: BF.renderer.trip = 'foliage' makes that pass throw)
    if (this.syncProbe) {   // dev: drain the GPU at every pass boundary (1x1 readback) so the time between marks is that pass
      const gl = this.gl;
      if (!this._probeFbo) { this._probeTex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, this._probeTex); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, 1, 1); this._probeFbo = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, this._probeFbo); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this._probeTex, 0); this._probeBuf = new Uint8Array(8); }
      const prev = gl.getParameter(gl.FRAMEBUFFER_BINDING);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this._probeFbo);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, this._probeType || gl.UNSIGNED_BYTE, this._probeBuf);
      gl.bindFramebuffer(gl.FRAMEBUFFER, prev);
      const now = performance.now();
      if (this._pm && this._pmT) { const k = this._pm.name; this.syncMs[k] = (this.syncMs[k] || 0) * 0.9 + (now - this._pmT) * 0.1; (this.syncFrame ||= {})[k] = now - this._pmT; }
      this._pmT = now;
    }
    const st = this.stats, cur = this._pm;
    if (cur) { const b = (this.passStats[cur.name] ||= { tris: 0, draws: 0, at: 0 }); b.tris = st.tris - cur.tris; b.draws = st.draws - cur.draws; b.at = this.time; }
    if (this.prof) {   // BF.prof(): the CPU time each pass takes to submit (culling, uploads, draw calls)
      const now = performance.now();
      if (cur) this.prof.set('r.' + cur.name, (this.prof.get('r.' + cur.name) || 0) + now - this._pmCpu);
      this._pmCpu = now;
    }
    if (name) { const pm = (this._pmObj ||= { name: '', tris: 0, draws: 0 }); pm.name = name; pm.tris = st.tris; pm.draws = st.draws; this._pm = pm; }   // (one object, reused: ~15 marks a frame)
    else this._pm = null;
    this.gpu.mark(name);
  }

  // ---- the HD texture pack (public/js/hdtex.js) ----
  // Two texture arrays, a slice a layer (HD_LAYERS): the albedo (sRGB) and the normal with its height. Compressed as
  // the soldiers' maps are where the GPU has a format for it (BC7, else ETC2 + EAC), else RGBA8.
  hdFormat() {
    const gl = this.gl;
    if (!gl.texStorage3D) return null;
    const want = devFlag('texc') || '';
    if (want !== '0' && want !== 'etc2' && gl.getExtension('EXT_texture_compression_bptc')) return 'bc7';
    if (want !== '0' && gl.getExtension('WEBGL_compressed_texture_etc')) return 'etc2';
    return 'rgba8';
  }
  hdBlank() {
    if (this._hdBlank) return this._hdBlank;
    const gl = this.gl;
    this._hdBound = null;   // (a 2D array is bound on whatever unit is active: maybe 11 or 12)
    return (this._hdBlank = [0, 1].map(() => {
      const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D_ARRAY, t);
      gl.texImage3D(gl.TEXTURE_2D_ARRAY, 0, gl.RGBA8, 1, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([128, 128, 255, 128]));
      return t;
    }));
  }
  // allocates the arrays (the old ones go); returns their bytes on the GPU
  hdBegin(size, layers, fmt) {
    const gl = this.gl;
    this._hdBound = null;
    this.hdOff(true);
    const bptc = gl.getExtension('EXT_texture_compression_bptc'), etc = gl.getExtension('WEBGL_compressed_texture_etc');
    const F = { bc7: [bptc?.COMPRESSED_SRGB_ALPHA_BPTC_UNORM_EXT, bptc?.COMPRESSED_RGBA_BPTC_UNORM_EXT], etc2: [etc?.COMPRESSED_SRGB8_ALPHA8_ETC2_EAC, etc?.COMPRESSED_RGBA8_ETC2_EAC], rgba8: [gl.SRGB8_ALPHA8, gl.RGBA8] }[fmt];
    const levels = Math.floor(Math.log2(size)) + 1, aniso = gl.getExtension('EXT_texture_filter_anisotropic');
    const tex = F.map((f) => {
      const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D_ARRAY, t);
      gl.texStorage3D(gl.TEXTURE_2D_ARRAY, levels, f, size, size, layers);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.REPEAT);
      if (aniso && this.anisoLevel) gl.texParameterf(gl.TEXTURE_2D_ARRAY, aniso.TEXTURE_MAX_ANISOTROPY_EXT, this.anisoLevel);
      return t;
    });
    this.hd = { tex: null, pending: tex, fmt, F, on: false, info: null };
    const per = fmt === 'rgba8' ? 4 : 1;
    return 2 * layers * size * size * per * 4 / 3;
  }
  // one map's mip levels (hdtex-worker.js) into its slice, a piece a frame: which 0 the albedo, 1 the normal
  async hdLayer(layer, which, levels) {
    const gl = this.gl, H = this.hd, raw = H?.fmt === 'rgba8';
    if (!H?.pending) return;
    await this.trickle(mapPieces(levels, raw ? 1 : 4, sliceOf(d3d(this.gl), !raw)), () => { if (this.hd !== H) return; this._hdBound = null; gl.bindTexture(gl.TEXTURE_2D_ARRAY, H.pending[which]); }, (p) => {
      if (this.hd !== H) return;   // (switched off meanwhile)
      if (raw) gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, p.i, 0, p.y, layer, p.w, p.h, 1, gl.RGBA, gl.UNSIGNED_BYTE, p.data);
      else gl.compressedTexSubImage3D(gl.TEXTURE_2D_ARRAY, p.i, 0, p.y, layer, p.w, p.h, 1, H.F[which], p.data);
    });
  }
  hdOn(info) { const H = this.hd; if (!H?.pending) return; H.tex = H.pending; H.info = info; H.on = true; }
  hdOff(now = false) {
    const H = this.hd;
    if (!H) return;
    H.on = false;
    const drop = () => { if (this.hd === H) this.hd = null; this._hdBound = null; for (const t of H.pending || []) this.gl.deleteTexture(t); };
    if (now || !H.tex) drop(); else setTimeout(drop, 600);   // (after the ease out)
  }

  // ---- skinned soldiers ----
  // a map that comes as its levels ({ width, height, levels, fmt }) uploaded one by one as they are: ETC2 + EAC from the
  // build (tools/blender/etc2-maps.js, texcompress.js fetchEtc2), the worker's BC7 or ETC2, or its RGBA8 stand-in
  // (charmaps.js); sRGB for an albedo
  uploadLevels(img, srgb) { const L = this.levels(img, srgb); for (const p of mapPieces(img.levels, L.tall)) L.put(p); return L.t; }
  // its texture, empty, how tall a row of its data is (4 x 4 blocks, or texels) and what puts a piece of it up
  levels(img, srgb) {
    const gl = this.gl, fmt = img.fmt || 'etc2', t = gl.createTexture();
    const etc = fmt === 'etc2' && gl.getExtension('WEBGL_compressed_texture_etc'), bc = fmt === 'bc7' && gl.getExtension('EXT_texture_compression_bptc');
    const f = etc ? (srgb ? etc.COMPRESSED_SRGB8_ALPHA8_ETC2_EAC : etc.COMPRESSED_RGBA8_ETC2_EAC)
      : bc ? (srgb ? bc.COMPRESSED_SRGB_ALPHA_BPTC_UNORM_EXT : bc.COMPRESSED_RGBA_BPTC_UNORM_EXT) : srgb ? gl.SRGB8_ALPHA8 : gl.RGBA8;
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texStorage2D(gl.TEXTURE_2D, img.levels.length, f, img.width, img.height);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    return { t, tall: etc || bc ? 4 : 1, put: etc || bc ? (p) => gl.compressedTexSubImage2D(gl.TEXTURE_2D, p.i, 0, p.y, p.w, p.h, f, p.data)
      : (p) => gl.texSubImage2D(gl.TEXTURE_2D, p.i, 0, p.y, p.w, p.h, gl.RGBA, gl.UNSIGNED_BYTE, p.data) };
  }
  // pieces of a map (sliceOf: on Direct3D its levels whole) put up SLICE bytes a frame, a bigger one in a frame of its own, from the next one on (whole, a full-size map's 5.6 MB of blocks stood a frame
  // still for 10 ms on an M1 Pro, more on a weaker machine); false where the graphics have gone meanwhile
  async trickle(pieces, bind, put) {
    let sent = SLICE;
    for (const p of pieces) {
      if (sent + p.data.length > SLICE && sent) {
        await new Promise(requestAnimationFrame);
        if (this.gone || this.gl.isContextLost()) return false;
        bind(); sent = 0;
      }
      put(p); sent += p.data.length;
    }
    return true;
  }
  // a full-size map that comes in the middle of a match: its texture, bound, or null (trickle)
  async uploadSlowly(img, srgb) {
    const gl = this.gl;
    if (!img.levels) { await new Promise(requestAnimationFrame); return this.gone || gl.isContextLost() ? null : this.uploadMap(img, srgb); }
    const L = this.levels(img, srgb);
    return await this.trickle(mapPieces(img.levels, L.tall, sliceOf(d3d(gl), L.tall > 1)), () => gl.bindTexture(gl.TEXTURE_2D, L.t), L.put) ? L.t : null;
  }
  // any map: its levels as above, else a decoded picture as RGBA8 with its mips made here, and let go of
  uploadMap(img, srgb) {
    if (img.levels) return this.uploadLevels(img, srgb);
    const gl = this.gl, t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, srgb ? gl.SRGB8_ALPHA8 : gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, img);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    img.close?.();
    return t;
  }
  // the maps drawn at half size so far (a browser's first load: characters.js due, charmaps.js), each fetched at full
  // size, made ready by the worker and swapped in, one asked for at a time, none before `due`; a map that can't be is
  // drawn as it is
  async finishCharMaps(classes, maps, due) {
    if (Object.values(classes).some((C) => C.finish?.albedo || C.finish?.normal)) await due;
    if (this.gone) return;
    const gl = this.gl, aniso = gl.getExtension('EXT_texture_filter_anisotropic');
    for (const C of Object.values(classes)) for (const key of ['albedo', 'normal']) {
      const finish = C.finish?.[key], old = C[key];
      if (!finish) continue;
      C.finish[key] = null;
      let img;
      try { img = await finish(); } catch (e) { if (this.gone) return; console.warn('soldier maps:', e.message); continue; }
      const t = await this.uploadSlowly(img, key === 'albedo');
      if (!t) return;   // (a new renderer takes them from the start; gone: it already has, main.js rebuildGraphics)
      if (aniso && this.anisoLevel) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, this.anisoLevel);
      C[key] = t; this.anisoTex = (this.anisoTex || []).map((x) => (x === old ? t : x));
      gl.deleteTexture(old);
    }
    maps?.done();
  }
  // a class's first-person arms, ready to draw (their mesh and maps), or null: the first time a class is asked for its
  // maps are fetched and decoded off the thread, then uploaded (sRGB albedo, linear normal, mipmapped, anisotropic) -
  // only the classes a player plays as ever pay for them; meanwhile, or if they fail, the body's arms draw (C.arms)
  fpArms(C) {
    const F = C && C.fp;
    if (!F) return null;
    if (F.state === 2) return F;
    if (F.state === 0) {
      F.state = 1;
      const gl = this.gl, load = (u) => fetch(u).then((r) => { if (!r.ok) throw new Error(u + ' ' + r.status); return r.blob(); }).then(straightPicture);
      const S = F.src, mesh = loadArmsMesh(S);
      const map = (u, etc) => (etc ? fetchEtc2(etc).catch(() => load(u)) : load(u));   // (compressed at build time where the device takes it: characters.js etc2; else, or failing that, the WebP)
      Promise.all([mesh, map(S.albedo, S.albedoEtc), map(S.normal, S.normalEtc)]).then(([M, a, n]) => {
        if (this.gl !== gl) return;
        const L = F.mkLod(M);
        F.vao = L.vao; F.mkLod = null;
        const aniso = gl.getExtension('EXT_texture_filter_anisotropic'), an = aniso && Math.min(8, this.anisoLevel || (this._maxAniso ??= gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));   // (the level asked once, not per map: a synchronous call)
        const up = (img, srgb) => {
          const t = this.uploadMap(img, srgb);
          if (an) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, an);
          return t;
        };
        // a map a frame (each with its mipmaps is tens of ms on a phone): the albedo, then the normal map the next frame
        F.albedo = up(a, true);
        return new Promise(requestAnimationFrame).then(() => { if (this.gl !== gl) return; F.normal = up(n, false); F.state = 2; });
      }).catch((e) => { F.state = 3; console.warn('first-person arms:', e.message); });
    }
    return null;
  }
  // async: each class's buffers and textures go up in a frame of their own (a texture upload with its mipmaps is
  // tens of ms on a phone; all at once froze the title for a moment); the soldiers draw once every class is in
  // the characters' classes uploaded (meshes, the first-person arms' stand-ins, maps), a breath between each
  async uploadCharClasses(data) {
    const gl = this.gl;
    const breath = () => new Promise(requestAnimationFrame).then(() => this.idle());
    const tex = (img, srgb) => { const t = this.uploadMap(img, srgb); (this.anisoTex ||= []).push(t); return t; };
    const classes = {};
    for (const [name, c] of Object.entries(data.classes)) {
      const mkLod = (l, vbShared = null) => {
        const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
        const vb = vbShared || gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vb); if (!vbShared) gl.bufferData(gl.ARRAY_BUFFER, l.verts, gl.STATIC_DRAW);
        const S = 32;
        gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, S, 0);
        gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.BYTE, true, S, 12);
        gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.BYTE, true, S, 16);
        gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 2, gl.UNSIGNED_SHORT, true, S, 20);
        gl.enableVertexAttribArray(4); gl.vertexAttribIPointer(4, 4, gl.UNSIGNED_BYTE, S, 24);
        gl.enableVertexAttribArray(5); gl.vertexAttribPointer(5, 4, gl.UNSIGNED_BYTE, true, S, 28);
        const ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, l.idx, gl.STATIC_DRAW);
        gl.bindVertexArray(null);
        return { vao, vb, count: l.count, type: l.u32 ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT };
      };
      const lods = c.lods.map((l) => (l.verts ? mkLod(l) : null));   // (none: a full level not loaded, on a phone or tablet - characters.js lean - and the next one down drawn; addCharLevel)
      const arms = c.arms && c.arms.count ? mkLod(c.arms, c.arms.verts ? null : lods[0].vb) : null;   // first-person arms share LOD0's vertices (lean: their own)
      const fp = c.fp ? { src: c.fp, mkLod, vao: null, count: c.fp.count, type: c.fp.u32 ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT, albedo: null, normal: null, state: 0 } : null;   // (their own mesh, fetched with its maps: fpArms)
      await breath();
      const a = await c.albedo.take(), albedo = tex(a, true);
      await breath();
      const n = await c.normal.take(), normal = tex(n, false);
      classes[name] = { lods, arms, fp, albedo, normal, finish: { albedo: a.finish, normal: n.finish }, eyes: c.eyes, made: c.made, mkLod };   // (eyes: the rest centres, faces in SKIN_FS)
      await breath();
    }
    return classes;
  }

  // a level loaded after the rest (characters.js loadFullLevel: the full level on a phone or tablet, once one is wanted)
  addCharLevel(name, k, l) { const C = this.chars?.classes[name]; if (C && !C.lods[k] && l?.verts) C.lods[k] = C.mkLod(l); }

  async initCharacters(data) {
    const gl = this.gl;
    const breath = () => new Promise(requestAnimationFrame);
    this.programs.skin ||= new Program(gl, SH.SKIN_VS, SH.SKIN_FS, '', SH.withHead);
    this.programs.skinD ||= new Program(gl, SH.SKIN_VS, SH.SKIN_DEPTH_FS, '', SH.withHead);
    this.programs.skin.name ||= 'skin'; this.programs.skinD.name ||= 'skinD';
    const classes = await this.uploadCharClasses(data);
    await this.whenIn('skin', 'skinD');
    this.setAniso();
    this.finishing = this.finishCharMaps(classes, data.maps, data.due);   // (not waited for: they draw meanwhile)
    this.chars = { classes, nb: data.nb, rows: 64 };
    // the skinning palettes: three textures used in turn, one per frame. Overwriting the one the GPU may still be
    // drawing the last frame with made Safari (ANGLE/Metal) wait for that frame to finish: on an iPhone the full
    // benchmark's 'bonesOnce' saved 5-8 ms a frame at 960x540, more than the soldiers' own pass cost
    this.boneTexes = [0, 1, 2].map(() => {
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, data.nb * 3, 64, 0, gl.RGBA, gl.FLOAT, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      return t;
    });
    this.boneI = 0; this.boneTex = this.boneTexes[0];   // boneTex: the one this frame's soldiers read
  }

  drawCharacters(fc, depth) {
    if (!this.chars || !fc || !fc.list.length) return;
    // BF.bench soldier tests, main pass only: charsShade (the shadow pass's shader: the same skinning, no shading),
    // charsLow (every soldier at the lowest LOD), charsCull (back faces culled, as everything else is)
    const sk = (!depth && this.skip) || {}, flat = !!sk.charsShade;
    const gl = this.gl, P = depth || flat ? this.programs.skinD : this.programs.skin;
    P.use();
    if (depth) P.m4('uViewProj', this.lightVP); else if (flat) P.m4('uViewProj', this.viewProj); else if (this.portraitPass) this.portraitPass(P); else this.setCommon(P, this.viewProj);   // (portraitPass: drawPortrait's camera and studio light)
    gl.activeTexture(gl.TEXTURE6); gl.bindTexture(gl.TEXTURE_2D, this.boneTex); P.i('uBones', 6);
    P.i('uAlbedo', 7); P.i('uNormalMap', 8);
    if (!sk.charsCull) gl.disable(gl.CULL_FACE);
    for (const c of fc.list) {
      if (!!c.portrait !== !!this.portraitPass) continue;   // (the deploy screen's soldier: drawPortrait's alone)
      if (!depth && c.shadowOnly) continue;   // (one's own soldier in first person, or one behind a hill: the shadow alone, main.js)
      if (!depth && !this.portraitPass && !this.sphereVisible(c.x, c.y + 0.9, c.z, 1.4)) continue;
      if (depth && !this.castsIn(c.x, c.y + 0.9, c.z, 2.5)) continue;
      const C = this.chars.classes[c.cls]; if (!C) continue;
      let li = sk.charsLow ? C.lods.length - 1 : Math.min(c.lod + (depth ? 1 : 0), C.lods.length - 1);   // shadows from the next LOD down
      while (!C.lods[li] && li < C.lods.length - 1) li++;   // (a full level not loaded yet: the next one down)
      const L = C.lods[li];
      gl.activeTexture(gl.TEXTURE7); gl.bindTexture(gl.TEXTURE_2D, C.albedo);
      if (!depth) { gl.activeTexture(gl.TEXTURE8); gl.bindTexture(gl.TEXTURE_2D, C.normal); }
      const T = TEAM_KIT[c.team] || TEAM_KIT[0];
      P.i('uRow', c.row);
      if (!depth && !flat) this.lodTint(P, C.lods.indexOf(L), 'soldiers', 1);
      if (!depth && !flat && this.highlight) P.v4('uLodTint', this.highlight.cls === c.cls ? hlPulse() : HL_DIM);
      if (!depth && !flat) {
        P.v3('uCloth', T.cloth).v3('uGear', T.gear).v3('uBand', T.band).i('uFaction', c.team === 1 ? 1 : 0);
        const F = c.face || PLAIN_FACE;   // (faces.js: this soldier's skin, paint and the class's eyes)
        P.f('uFaceOn', F.on).v4('uFaceTone', F.tone).v4('uFacePaint', F.paint).v3('uEyeL', C.eyes ? C.eyes[0] : NO_EYE).v3('uEyeR', C.eyes ? C.eyes[1] : NO_EYE).f('uFaceMade', C.made ? 1 : 0);
        P.f('uMud', c.mud || 0); gl.uniform4fv(P.u('uMarks[0]'), c.marks || NO_MARKS);   // (the world on him: main.js pushSoldierRow)
      }
      gl.bindVertexArray(L.vao);
      gl.drawElements(gl.TRIANGLES, L.count, L.type, 0);
      this.stats.draws++; this.stats.tris += L.count / 3;
    }
    gl.enable(gl.CULL_FACE);
  }

  uploadBones(fc) {
    if (!this.chars || !fc || (!fc.rows && !fc.vm)) return;
    const gl = this.gl;
    this.boneI = (this.boneI + 1) % this.boneTexes.length; this.boneTex = this.boneTexes[this.boneI];   // the next in turn (see initCharacters)
    gl.bindTexture(gl.TEXTURE_2D, this.boneTex);
    // the soldiers' rows, and row 63 (the first-person arms) on its own: uploading 0..63 whole for the arms had sent
    // every unused row between, ~200 KB a frame in play whatever the number of soldiers
    const W = this.chars.nb * 3, rows = Math.min(fc.vm ? 63 : 64, fc.rows || 0);
    if (rows) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, W, rows, gl.RGBA, gl.FLOAT, fc.palette);
    if (fc.vm) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 63, W, 1, gl.RGBA, gl.FLOAT, fc.palette, 63 * W * 4);
  }

  presetNow() { return this.light ? 'low' : this.viewPreset || this.stepPreset || this.qualityName; }
  // title: start in the title screen's view (titlePreset), so the first shadow map and render targets are the small ones
  setQuality(name, title = false) {
    this.qualityName = QUALITY[name] ? name : 'high';
    this.relief = 0; if (this.q?.lean) this.shadowStaticDirty = this.shadowMoved = true;
    this.viewPreset = title && this.titleLight && titlePreset(this.qualityName) !== this.qualityName ? titlePreset(this.qualityName) : null;
    this.q = this.withPost({ ...QUALITY[this.presetNow()], bags: QUALITY[this.qualityName].bags });
    this.q.msaa = this.smoothed(this.q.msaa);
    this.dynScale = 1;
    this.nightShadow = false;
    if (this.shadowSize !== this.q.shadow) this.createShadowMap(this.q.shadow);
    this.resize();
  }
  // The post effects the player has on (Settings > Post effects; POST_FX in main.js). aa: 'both' (FXAA + the preset's
  // MSAA), 'fxaa', 'msaa' or 'off'; grade: 'vivid', 'gritty' or 'neutral'; the rest on or off. MSAA switched off here
  // wins over the preset and relief (q.msaa 0), so a change of it reallocates the scene targets.
  setPostFx(o) {
    const was = this.postFx?.aa;
    this.postFx = { ...POST_DEFAULTS, ...o };
    if (this.noTaa && /^taa/.test(this.postFx.aa)) this.postFx.aa = 'both';
    if (this.q && was !== this.postFx.aa) this.applyQuality();
  }
  withPost(q) {
    const aa = this.postFx?.aa;
    if (aa === 'fxaa' || aa === 'off' || aa === 'taa' || aa === 'taaUp') q.msaa = 0;
    // TAA (taaJitter / taaResolve): 'taa' at the render size, 'taaUp' rendering at 2/3 a side and reconstructing the
    // rest (output the size it would have been); left to Auto ('both'), as the governor's step has it (stepUp). BF.taa(on,
    // upscale) sets them directly
    const up = this.noTaa ? 0 : aa === 'taa' ? 1 : aa === 'taaUp' ? 1.5 : !aa || aa === 'both' ? this.stepUp || 0 : 0;
    if (!this.taaDev) { this.taa = up > 0; this.upscale = up || 1; }
    const simple = Renderer.simpleGround;   // (Settings > Graphics > Simple ground, 'on' / 'off' / 'auto': every renderer's, one made anew after a lost context too)
    this.simpleNow = simple === 'on' || simple === 'auto' && (this.simpleHere ??= simpleGroundFor(deviceClass(), gpuString(this.gl)));
    if (this.simpleNow) q.terrainLite = true;
    this.wantsLite = !!q.terrainLite;   // (needsLite)
    if (this.light) { q.terrainLite = true; q.rays = 0; if (!this.taaDev) this.taa = false; }   // (none of the programs still to come: see LIGHT)
    if (this.taa) q.msaa = 0;
    return q;
  }
  // Motion blur's view of the camera (COMPOSITE_FS uReproj / uMotion): the turn since the last frame as a matrix from
  // this frame's screen to that one's (both cameras with their position taken out, so it holds at any depth), and
  // the speed ahead for the radial streak. A cut (a jump of over 4 m or 0.35 rad in a frame, a stalled frame, a new
  // size) blurs nothing. Shutter: 1/90 s of motion, so the smear is the same length at any frame rate.
  motionFrame(f) {
    const M = this.motion ||= { rot: mat4.create(), prev: mat4.create(), inv: mat4.create(), reproj: mat4.create(), pos: new Float32Array(3), fwd: new Float32Array(3), has: false, k: 0, radial: 0, aspect: 0 };
    const v = this.view, R = M.rot, dt = f.dt || 0;
    R.set(v); R[12] = 0; R[13] = 0; R[14] = 0;
    mat4.multiply(R, this.proj, R);
    const fx = -v[2], fy = -v[6], fz = -v[10], p = this.camPos;   // (the view's forward, -z, in the world)
    const dx = p[0] - M.pos[0], dy = p[1] - M.pos[1], dz = p[2] - M.pos[2];
    const turn = Math.acos(Math.max(-1, Math.min(1, fx * M.fwd[0] + fy * M.fwd[1] + fz * M.fwd[2])));
    const aspect = this.w / this.h;
    const ok = M.has && dt > 1e-4 && dt < 0.1 && turn < 0.35 && dx * dx + dy * dy + dz * dz < 16 && aspect === M.aspect;
    M.k = 0; M.radial = 0;
    if (ok && mat4.invert(M.inv, R)) {
      mat4.multiply(M.reproj, M.prev, M.inv);
      const shutter = (1 / 90) / dt;
      M.k = Math.min(1, shutter);
      M.radial = Math.min(0.03, Math.abs(dx * fx + dy * fy + dz * fz) / dt * 0.0018);   // (from the speed: the same at any frame rate; a sprint ~0.012, the edge's streak half that)
    }
    M.prev.set(R); M.pos.set(p); M.fwd[0] = fx; M.fwd[1] = fy; M.fwd[2] = fz; M.has = true; M.aspect = aspect;
  }
  // How many samples MSAA may have now, of those asked for. On an Apple device the first frame at a count stood still for 3-5 s
  // (every program built again for it: fieldkit's rehearse.js), so a count not drawn at yet is rehearsed first - play's draws
  // noted, built and switched to off live play (`calm`, main.js) - the picture going without it - or at the best count there is - till then. Not asked for by the
  // title's or the deploy map's lighter view, which do without (nor is it done from high over the map: no grass there, nothing near)
  smoothed(n) {
    if (n >= 2 && this.benchSync) this.smooth.add(n);   // (a benchmark times what it asks for)
    const ok = n < 2 || !this.apple || this.smooth.has(n);
    if (!this.viewPreset && (ok ? this.rehearsal : this.rehearsal?.samples !== n)) { this.rehearsal?.free(); this.rehearsal = ok ? null : new Rehearsal(this.gl, n, this.hdr ? this.gl.RGBA16F : this.gl.RGBA8); }
    if (ok) return n;
    return Math.max(0, ...[...this.smooth].filter((m) => m < n));
  }
  // the preset in use (the chosen one, or the overview's) with the current relief level on top
  applyQuality() {
    const prev = this.q;
    this.q = this.withPost({ ...withRelief(QUALITY[this.presetNow()], this.relief || 0, this.stepTerrainLite), bags: QUALITY[this.qualityName].bags });
    this.q.msaa = this.smoothed(this.q.msaa);
    if (!this.q.lean) this.dropGround();
    if (!!prev?.lean !== !!this.q.lean) { this.shadowStaticDirty = this.shadowMoved = this.staticDirtyCull = true; this.shadowFade = 1; this.shadowFadeAt = -1; }   // (the trees' shadows into the kept map, or out of it)
    if (!prev || prev.shadow !== this.q.shadow) this.createShadowMap(this.nightShadow ? Math.max(512, this.q.shadow >> 1) : this.q.shadow);
    // (the targets follow at the next frame's own resize(), before it's drawn: the governor steps right after a frame, and
    // resized there, that frame was shown at the new step's scale - stretched, or small in a corner of a black screen)
  }
  // a level that changes nothing on this preset (the low one has no MSAA or dense grass to give up) is passed over
  // in the direction of travel: false when there's nothing to change that way
  setRelief(level) {
    const cur = this.relief || 0, dir = Math.sign(level - cur), base = QUALITY[this.presetNow()];
    level = Math.max(0, Math.min(RELIEF.length - 1, level));
    if (level === cur) return false;
    const same = (l) => JSON.stringify(withRelief(base, l, this.stepTerrainLite)) === JSON.stringify(withRelief(base, cur, this.stepTerrainLite));
    while (same(level) && level + dir >= 0 && level + dir < RELIEF.length) level += dir;
    if (same(level)) return false;
    this.relief = level; this.applyQuality();
    return true;
  }
  // An absolute GPU step (the quality governor, quality-steps.js): the effects as a preset and a relief level on it, in
  // place of the player's preset (whose sandbag style stays); null preset hands back to the player's. The render
  // scale goes with it as absScale (resize). false when nothing changed.
  // up: TAA in MSAA's place, the picture shown up times the size a side it's drawn at (0: no TAA).
  setStep(preset, relief, terrainLite = false, up = 0) {
    if ((preset || null) === (this.stepPreset || null) && relief === (this.relief || 0) && terrainLite === !!this.stepTerrainLite && up === (this.stepUp || 0)) return false;
    this.stepPreset = preset || null; this.relief = relief; this.stepTerrainLite = terrainLite; this.stepUp = up;
    this.applyQuality();
    return true;
  }
  // The deploy screen's overview of the battlefield is drawn one preset lighter (high -> medium, otherwise low): from
  // that height grass, MSAA and full resolution cost a lot and show little. Sandbag style stays the player's
  // (switching it would mean rebuilding the static world).
  // The title screen's view of the live battle is drawn light (titlePreset: low, medium on a desktop): it should come
  // up fast and leave the device cool while the player sits in the menus. Under the governor's steps it is the lighter
  // of that and the step's preset, so a step down on the title is one there too. Only under Auto (titleLight, set by
  // main.js): a preset the player picked by hand is drawn on the title as chosen, so they see what they picked.
  titleLight = true;
  usePresetFor(overview, title = false) {
    title = title && this.titleLight;
    const own = this.stepPreset || this.qualityName, light = (a, b) => (RANK[a] <= RANK[b] ? a : b);
    const view = title ? (light(titlePreset(this.qualityName), own) === own ? null : titlePreset(this.qualityName)) : overview ? (this.qualityName === 'high' ? 'medium' : 'low') : null;
    if (view === this.viewPreset) return;
    this.viewPreset = view;
    this.applyQuality();
  }

  // A program never drawn with yet, drawn with once now into a 1x1 corner of the scene target (cleared by the next
  // frame): Safari on an iPhone finished a program on its first draw, inside that frame - the full terrain shader
  // (the title draws the lite one) froze play for 226 ms, the soldiers' 824 ms on the title. main.js calls this off
  // live play (the title's view, the deploy screen, menus), one program a frame, so play meets none for the first
  // time. Returns the name of the one it drew with, or null when there was none. onlyReady: only a program the driver
  // has reported compiled (Program.ready) - drawing with one still compiling blocks the page until it's done (ANGLE on
  // Direct3D 11: 20-30 s for `box` on a cold load), so off live play it waits for a later frame instead.
  prewarm(onlyReady = false) {
    if (!this.sceneFbo || !this.fsTri) return null;
    const name = Object.keys(this.programs).find((k) => this.programs[k]?.begun && !this.programs[k].used && (!onlyReady && !(this.light && this.toComeIs(this.programs[k])) || this.programs[k].ready()));   // (the light picture never waits for what it does without)
    if (!name) return null;
    const p = this.programs[name];
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, name === 'grassBake' ? this.grassField.warmFbo() : this.samples > 1 && !BLENDED[name] ? this.msFbo : this.sceneFbo);   // (the clumps' program writes integers; what's blended comes after the samples are put together)
    gl.viewport(0, 0, 1, 1);
    p.use();   // (Program.check: links it; marks it used)
    // every sampler on a unit of its own, nothing bound there (samplers of two kinds on one unit - all start on 0 - is
    // an error that skips the draw); their values are put back after
    const SAMPLERS = new Set([gl.SAMPLER_2D, gl.SAMPLER_2D_SHADOW, gl.SAMPLER_3D, gl.SAMPLER_CUBE, gl.SAMPLER_2D_ARRAY, gl.INT_SAMPLER_2D, gl.UNSIGNED_INT_SAMPLER_2D]);
    const keep = [], max = this.maxUnits ??= gl.getParameter(gl.MAX_COMBINED_TEXTURE_IMAGE_UNITS);
    let unit = 16;
    for (const info of p.learn().info || []) {
      if (!SAMPLERS.has(info.type)) continue;
      const base = info.name.replace(/\[0\]$/, '');
      for (let e = 0; e < info.size && unit < max; e++) {   // (an array of samplers: each element its own unit)
        const loc = p.u(info.size > 1 ? `${base}[${e}]` : info.name);
        if (loc) { keep.push(loc); gl.uniform1i(loc, unit++); }   // (a program never drawn with: all of them still on unit 0)
      }
    }
    // integer vertex inputs (the soldiers' bone indices) need integer generic values with no array behind them
    gl.bindVertexArray(this.fsTri);
    const INTS = new Set([gl.INT, gl.INT_VEC2, gl.INT_VEC3, gl.INT_VEC4, gl.UNSIGNED_INT, gl.UNSIGNED_INT_VEC2, gl.UNSIGNED_INT_VEC3, gl.UNSIGNED_INT_VEC4]), attrs = [];
    for (const { type, loc } of p.inputs || []) {
      const info = { type };
      if (loc < 0 || !INTS.has(type) || gl.getVertexAttrib(loc, gl.VERTEX_ATTRIB_ARRAY_ENABLED)) continue;
      attrs.push([loc, gl.getVertexAttrib(loc, gl.CURRENT_VERTEX_ATTRIB)]);
      if ([gl.UNSIGNED_INT, gl.UNSIGNED_INT_VEC2, gl.UNSIGNED_INT_VEC3, gl.UNSIGNED_INT_VEC4].includes(info.type)) gl.vertexAttribI4ui(loc, 0, 0, 0, 0); else gl.vertexAttribI4i(loc, 0, 0, 0, 0);
    }
    const blend = BLENDED[name]; if (blend) { gl.enable(gl.BLEND); blend(gl); }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (blend) gl.disable(gl.BLEND);
    for (const [loc, v] of attrs) { if (v instanceof Int32Array) gl.vertexAttribI4i(loc, ...v); else if (v instanceof Uint32Array) gl.vertexAttribI4ui(loc, ...v); else gl.vertexAttrib4f(loc, ...v); }   // (as they were: a disabled float input keeps its value - attribute 7's AO of 1)
    gl.bindVertexArray(null);
    for (const loc of keep) gl.uniform1i(loc, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return name;
  }

  // ---------------- geometry ----------------
  buildGeometry() {
    const gl = this.gl, map = this.map;
    this.grassField = new GrassField(gl);
    const { mkVAO, buf, attr } = makers(gl);

    this.buildTerrain();

    const shapeBufs = SHAPE_GEOS.map((g) => { const geo = g(); return { vb: buf(geo.verts), ib: buf(geo.idx, gl.ELEMENT_ARRAY_BUFFER), count: geo.idx.length, stride: 24 }; });
    gl.vertexAttrib1f(7, 1.0); // primitives have no baked AO
    const mkBoxVAO = (capacity, shape = 0, shareIb = null, sb = shapeBufs[shape]) => {   // shareIb: draw another list's instances with this geometry
      const vao = mkVAO(); vao.layout = sb.stride + (sb.quant ? 100 : 0);   // (rehearse.js)
      gl.bindBuffer(gl.ARRAY_BUFFER, sb.vb);
      if (sb.quant) {   // (a quantized Blender mesh: quantizeMesh. Positions and normals read as four numbers, the shader taking three: Direct3D has no format of three shorts or bytes, and the browser made a copy of each mesh in one that it has, at its first draw)
        for (const [loc, n, type, off] of [[0, 4, gl.SHORT, 0], [1, 4, gl.BYTE, 8], [7, 1, gl.BYTE, 11], [8, 2, gl.UNSIGNED_SHORT, 12]]) { if (off >= sb.stride) continue; gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, n, type, true, sb.stride, off); gl.vertexAttribDivisor(loc, 0); }   // (8: its place on its texture sheet, if it has one)
      } else {
        attr(0, 3, sb.stride, 0); attr(1, 3, sb.stride, 12);
        if (sb.stride >= 28) attr(7, 1, sb.stride, 24); else gl.disableVertexAttribArray(7);
        if (sb.stride === 36) attr(8, 2, 36, 28);
      }
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, sb.ib);
      let ib = shareIb;
      if (ib) gl.bindBuffer(gl.ARRAY_BUFFER, ib); else ib = buf(capacity * BOX_STRIDE * 4, gl.ARRAY_BUFFER, this.often);
      for (let i = 0; i < 4; i++) attr(2 + i, 4, BOX_STRIDE * 4, i * 16, 1);
      attr(6, 4, BOX_STRIDE * 4, 64, 1);
      gl.bindVertexArray(null);
      return { vao, ib, geo: sb, half: null, low: null, capacity, count: 0, shape, idxCount: sb.count, quant: sb.quant || NO_QUANT, sheet: sb.sheet || null, stripe: sb.stripe || 0, camo: sb.camo || 1, gear: sb.gear || 0 };
    };
    this.shapeBufs = shapeBufs;
    this.cornerBufs = [false, true].map((shared) => { const geo = cornerGeometry(shared); return { vb: buf(geo.verts), ib: buf(geo.idx, gl.ELEMENT_ARRAY_BUFFER), count: geo.idx.length, stride: 24 }; });   // (boxCorner)
    this.sheets = new Map();   // the vehicles' texture sheets by name: { albedo, normal } (setSheet)
    this.makeBoxSet = mkBoxVAO;
    this.staticBoxes = mkBoxVAO(map.boxes.length + 512);       // every static box (the cached shadow map)
    this.staticBoxesView = mkBoxVAO(map.boxes.length + 512);   // the ones in 32 m cells the view frustum sees (main pass)
    this.staticShadowView = mkBoxVAO(map.boxes.length + 512);  // the cells the shadow camera covers (cached shadow map)
    // (box, prim: a list of boxes', another primitive's room, made whole; mesh: a Blender mesh's at most, growing to it from `first`)
    const lists = (box, prim, mesh, first = INST_START, lod = false) => new ShapeLists((k, n) => {
      if (!shapeBufs[k]) return null;
      if (k < SHAPE_GEOS.length) return mkBoxVAO(k === 0 ? box : prim, k);
      let c = first; while (c < n) c *= 2;
      const t = mkBoxVAO(Math.min(c, mesh), k);
      t.max = mesh; if (lod) t.lod = this.shapeLod[k];
      return t;
    });
    this.dynShapes = lists(8000, 4000, 4096, INST_START, true);   // (a mesh's most as main.js's writers')
    this.dynShadowShapes = lists(2000, 1000, 2048);
    this.vmShapes = lists(256, 160, 8, 8);
    this.vmGlassShapes = lists(16, 16, 1, 1);   // (the first-person optics' glass, f.vmGlass: blended after the weapon)
    this.portraitShapes = lists(256, 160, 8, 8);   // (the deploy screen's soldier's weapon: drawPortrait)
    // still groups (main.js cachedDraw's still): the instances the view frustum holds, drawn in the main pass only, and
    // all of them, cast into the cached shadow map with the static boxes (uploaded when f.still's version moves)
    this.viewShapes = lists(8000, 4000, 4096, INST_START, true);
    this.stillShapes = lists(8000, 4000, 512, INST_START, true);
    this.woodLists = () => lists(1, 1, 1024, INST_START, true);
    this.stillVersion = -1;
    this.shapeLod = [];   // a mesh's own level for the LOD view, by shape id
    this.shapeFar = [];   // the mesh a full or middle one casts its shadow with, its far one, by shape id (drawShapesLow)
    this.shapeRadius = [];   // a mesh shape's reach from its origin, by shape id (main.js culls still instances with it)
    const pillow = (g) => ({ vb: buf(g.verts), ib: buf(g.idx, gl.ELEMENT_ARRAY_BUFFER), count: g.idx.length, stride: 24 });
    this.pillow = pillow(pillowGeometry()); this.staticBags = mkBoxVAO(4000, 1, null, this.pillow);
    const lowPillow = pillow(pillowGeometry(6, 4));
    this.staticBagsLo = mkBoxVAO(4000, 1, null, lowPillow); this.lowPillow = lowPillow;
    // far off, a sandbag wall's segment is drawn as its plain box (the low preset's look: the bags painted on by the box
    // shader) instead of its bags: from an HQ or a hilltop 650-1160 bags of 48 triangles stood over BAG_FAR off
    this.staticBagBoxes = mkBoxVAO(2000);
    this.staticBags.lod = 0; this.staticBagsLo.lod = 1; this.staticBagBoxes.lod = 2;   // (the LOD view)
    this.staticBagsCast = mkBoxVAO(4000, 1, null, lowPillow);
    this.meshRadius = {};
    this.glassSet = mkBoxVAO(Math.max(8, map.boxes.filter((b) => b.kind === KIND.GLASS).length + 4));
    this.glassView = mkBoxVAO(this.glassSet.capacity);   // the panes in view and big enough to see (cullStatic): drawn instead of them all
    this.propSets = {};

    // each type has a near mesh, a low-card one (further off, and the shadow pass) and a picture of itself on two triangles (far off: bakeTrees)
    // (geo: its vertices, or how many a detailed wood's has, which come out of a picture: woodfield.js)
    const foliageMesh = this.foliageMesh = (geo) => {
        const own = typeof geo !== 'number', vb = own ? buf(geo) : null, data = new Float32Array(TREE_STRIDE), at = own ? 4 : 0;
        const over = (bytes) => {   // (a buffer of instances and the vertex array that draws them with this mesh)
          const vao = mkVAO();
          if (own) { gl.bindBuffer(gl.ARRAY_BUFFER, vb); attr(0, 3, 40, 0); attr(1, 3, 40, 12); attr(2, 2, 40, 24); attr(3, 2, 40, 32); }
          const ib = buf(bytes, gl.ARRAY_BUFFER, this.often);
          attr(at, 4, TREE_STRIDE * 4, 0, 1); attr(at + 1, 4, TREE_STRIDE * 4, 16, 1);
          gl.bindVertexArray(null);
          return { vao, ib };
        };
        // the shadow pass's instances in a buffer of their own (shadow, scount): culled into the one buffer, the
        // main pass's cull wrote over the instances the shadow pass had just drawn from - a tiled GPU's driver (Safari on
        // Metal) waits for those draws or copies the buffer, every frame
        return { ...over(data.byteLength), over, shadow: { ...over(data.byteLength), over }, data, verts: own ? geo.length / 10 : geo, count: 0, scount: 0 };
    };
    // (low: a bush or a plant, drawn less far off; ref: the size its mesh is made for)
    this.foliage = [0, 1, 2, 3, 4, 5].map((type) => ({ type, low: type === 3, ref: FOLIAGE_REF[type], list: [], meshes: [0, 1, 2].map((lod) => foliageMesh(lod === 2 ? billboard(treeCard(type), type) : foliageGeometry(type, 7 + type, lod))) }));
    this.falling = new Set();
    this.setFoliage();

    // the water: one plane at the waterline in WATER_TILE squares, row by row; only the tiles where water can show (the
    // ground in them dips below the waterline, or they lie off the map: waterTiles) and in the view are drawn
    const W = 700, wv = [], S = Math.ceil((2 * W) / WATER_TILE), step = (2 * W) / S, tiles = [];
    for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
      const x0 = -W + i * step, z0 = -W + j * step, x1 = x0 + step, z1 = z0 + step;
      tiles.push({ x0, z0, x1, z1, wet: true });
      wv.push(x0, 0, z0, x0, 0, z1, x1, 0, z0, x1, 0, z0, x0, 0, z1, x1, 0, z1);
    }
    // and a frame of four wide quads round them out to the horizon (the archipelago's sea runs on past the land beyond the map)
    for (const [x0, z0, x1, z1] of [[-2600, -2600, 2600, -W], [-2600, W, 2600, 2600], [-2600, -W, -W, W], [W, -W, 2600, W]]) {
      tiles.push({ x0, z0, x1, z1, wet: true, frame: true, r: Math.hypot(x1 - x0, z1 - z0) / 2 });
      wv.push(x0, 0, z0, x0, 0, z1, x1, 0, z0, x1, 0, z0, x0, 0, z1, x1, 0, z1);
    }
    this.water = { vao: mkVAO(), count: wv.length / 3, tiles, r: step * Math.SQRT1_2, wetFor: null, idx: new Uint16Array(wv.length / 3), last: new Uint16Array(wv.length / 3), n: 0 };
    buf(new Float32Array(wv)); attr(0, 3, 12, 0);
    this.water.ib = buf(this.water.idx.byteLength, gl.ELEMENT_ARRAY_BUFFER, gl.DYNAMIC_DRAW);   // (the tiles drawn: one draw, uploaded when they change)
    gl.bindVertexArray(null);

    // flag cloth: 44 x 22 grid of (u, v)
    { const NU = 44, NV = 22, fv = [];
      for (let j = 0; j < NV; j++) for (let i = 0; i < NU; i++) {
        const u0 = i / NU, u1 = (i + 1) / NU, v0 = j / NV, v1 = (j + 1) / NV;
        fv.push(u0, v0, u0, v1, u1, v0, u1, v0, u0, v1, u1, v1);
      }
      this.flagCloth = { vao: mkVAO(), count: fv.length / 2 };
      buf(new Float32Array(fv)); attr(0, 2, 8, 0);
      gl.bindVertexArray(null); }

    this.fsTri = mkVAO();
    buf(new Float32Array([-1, -1, 3, -1, -1, 3])); attr(0, 2, 8, 0);
    gl.bindVertexArray(null);

    const quad = new Float32Array([-1, -1, 1, -1, 1, 1, -1, -1, 1, 1, -1, 1]);
    const partOver = (bytes) => {
      const vao = mkVAO();
      buf(quad); attr(0, 2, 8, 0);
      const ib = buf(bytes, gl.ARRAY_BUFFER, this.often);
      for (let i = 0; i < 4; i++) attr(1 + i, 4, PART_STRIDE * 4, i * 16, 1);
      gl.bindVertexArray(null);
      return { vao, ib };
    };
    const partList = (capacity) => ({ ...partOver(capacity * PART_STRIDE * 4), over: partOver, capacity });
    this.parts = partList(7000);
    // the first-person weapon's particles (its muzzle flash and smoke, f.vmParts: 64 at most) in a buffer of their own:
    // written over the start of the world's particle buffer after the world's particles had been drawn from it, a
    // tiled GPU's driver (Safari on Metal) had to wait for those draws or copy the buffer, every frame with a shot in it
    this.vmPartsGL = partList(64);

    this.rainVAO = mkVAO();
    buf(quad); attr(0, 2, 8, 0);
    gl.bindVertexArray(null);

    // three instance buffers used in turn (setDecals), as the bones' textures are: rewriting the one the last frames drew
    // from made a tiled GPU's driver (Safari on Metal) wait for them, on every frame a bullet hole was added
    this.decals = { capacity: DECAL_MAX, count: 0, sets: [], at: 0 };
    const quadBuf = buf(quad);
    for (let k = 0; k < 3; k++) {
      const vao = mkVAO();
      gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf); attr(0, 2, 8, 0);
      const ib = buf(DECAL_MAX * 48, gl.ARRAY_BUFFER, this.often);
      for (let i = 0; i < 3; i++) attr(1 + i, 4, 48, i * 16, 1);
      this.decals.sets.push({ vao, ib });
    }
    this.decals.vao = this.decals.sets[0].vao;
    gl.bindVertexArray(null);

    this.splatVAO = mkVAO();
    buf(quad); attr(0, 2, 8, 0);
    this.splatIB = buf(this.splats.byteLength, gl.ARRAY_BUFFER, gl.DYNAMIC_DRAW);
    attr(1, 4, 32, 0, 1); attr(2, 4, 32, 16, 1);
    gl.bindVertexArray(null);
  }

  // Meshes arrive pack by pack (fieldkit streamMeshes; tools/blender/model-packs.js: the far levels first, then the held
  // weapons, the middle levels, the rest at full detail), each into buffers of its own (meshIds: a mesh's own id). A name
  // in MESH points at the best level of it here so far: a full mesh not yet here draws its middle level or, failing
  // that, its far one, and a middle level its far one - nothing waits for the big files and nothing pops out; when a
  // better one arrives the name moves to it. Returns the names that moved: the caller redraws what it has cached (prop
  // sets are made again here, at their new meshes).
  async installMeshes(meshes) {
    const gl = this.gl, ids = this.meshIds || (this.meshIds = {});
    let batchStart = performance.now();
    const fresh = [];
    if (Object.values(meshes).some((m) => m.sheet)) await this.whenIn('sheet');
    for (const [name, mesh] of Object.entries(meshes)) {
      gl.bindVertexArray(null);
      const vb = gl.createBuffer(), ib = gl.createBuffer(), q = mesh.gpu ? mesh.gpu() : QUANT_MESHES ? quantizeMesh(mesh) : null, idx = mesh.idx;   // (gpu: from a pack, decoded now)
      gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, q ? q.data : mesh.verts, gl.STATIC_DRAW);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
      const id = this.shapeBufs.length;
      this.shapeBufs.push({ vb, ib, count: idx.length, stride: q ? (mesh.sheet ? 16 : 12) : mesh.sheet ? 36 : 28, quant: q ? new Float32Array([...q.quant[0], ...q.quant[1]]) : null, sheet: mesh.sheet, stripe: mesh.sheet && STRIPED.has(name.split('_')[0]) ? 1 : 0, camo: CAMO_SCALE[name.split('_')[0]] || 1, gear: mesh.sheet && HELD.test(name) ? 1 : 0 });   // (sheet: the texture sheet it's drawn with, drawSheets; its place on it four bytes more a vertex)
      this.meshBytes = (this.meshBytes || 0) + (q ? q.data.byteLength : mesh.verts.byteLength);
      this.shapeRadius[id] = Math.hypot(...mesh.max.map((v, i) => Math.max(Math.abs(v), Math.abs(mesh.min[i]))));
      ids[name] = id; fresh.push(name);
      const p = name.split('_')[0];   // (its glass and lamps too, which lie on no sheet)
      if (STRIPED_TOO[p]) { const n = STRIPED_TOO[p] + name.slice(p.length); ids[n] = this.shapeBufs.length; this.shapeRadius[ids[n]] = this.shapeRadius[id]; this.shapeBufs.push({ ...this.shapeBufs[id], stripe: mesh.sheet ? 1 : 0 }); fresh.push(n); }
      if (performance.now() - batchStart > 4) {
        await new Promise(requestAnimationFrame); await this.idle();
        batchStart = performance.now();
      }
    }
    const changed = [];
    for (const base of new Set(fresh.map((n) => n.replace(/_l[12]$/, '')))) {
      const full = ids[base], l1 = ids[base + '_l1'], l2 = ids[base + '_l2'], levels = l1 !== undefined || l2 !== undefined;
      const want = levels ? [[base, full ?? l1 ?? l2], [base + '_l1', l1 ?? l2 ?? full], [base + '_l2', l2 ?? l1 ?? full]] : [[base, full]];
      for (const [n, id] of want) {
        if (id === undefined || MESH[n] === id) continue;
        MESH[n] = id; this.meshRadius[n] = this.shapeRadius[id]; changed.push(n);
      }
      // its own meshes' level for the LOD view: _l1 / _l2, or 0 for a full mesh that has them (none: no levels)
      for (const [id, lod] of [[full, levels ? 0 : undefined], [l1, 1], [l2, 2]]) if (id !== undefined) {
        this.shapeLod[id] = lod;
        for (const L of [this.dynShapes, this.viewShapes, this.stillShapes]) { const t = L.at.get(id); if (t) t.lod = lod; }
      }
      // the far mesh's geometry for its full and middle ones' shadows (drawShapesLow), once both are here
      if (l2 !== undefined) for (const id of [full, l1]) if (id !== undefined) this.shapeFar[id] ??= l2;
    }
    // a prop set is bound to its meshes (and its levels' and shadow's): made again at the new ones
    for (const n of changed) delete this.propSets[n.replace(/_l[12]$/, '')];
    this.prepareProps();
    return changed;
  }

  // (dev: the model lab's studio) the cloud dome emptied - a sky with no clouds, kept so while skip.clouds stops its
  // refresh (even a cloud cover of 0 draws fair-weather cumulus); false while there's no dome yet. Once the skip is let
  // go the clouds come back band by band, as the dome always refreshes (marked full, the skipped refresh would have
  // drawn it whole again at once).
  clearCloudDome() {
    const D = this.cloudDome, gl = this.gl;
    if (!D) return false;
    gl.bindFramebuffer(gl.FRAMEBUFFER, D.fbo); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    D.full = false;
    return true;
  }

  reserveInstances(set, count) {
    if (set.capacity >= count) return;
    set.capacity = count; set.lastN = -1;   // (made anew: nothing in it, uploadInstances)
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, set.ib);
    gl.bufferData(gl.ARRAY_BUFFER, count * BOX_STRIDE * 4, this.often);
  }

  prepareProps() {
    const counts = new Map();
    for (const p of this.map.props) {
      const names = [p.t, ...(PROP_LOOK[p.t]?.with || []).map(([name]) => name)];
      for (const name of names) counts.set(name, (counts.get(name) || 0) + 1);
    }
    for (const [name, n] of counts) {
      if (MESH[name] === undefined) continue;
      const cap = n + 24;
      let set = this.propSets[name];
      if (set && set.capacity >= cap) continue;
      if (set) {
        this.reserveInstances(set, cap); this.reserveInstances(set.all, cap);
      } else {
        set = this.propSets[name] = this.makeBoxSet(cap, MESH[name]);
        set.all = this.makeBoxSet(cap, MESH[name]);
      }
      set.data = new Float32Array(cap * BOX_STRIDE);
      set.cull = set.shCull = null;   // the culled lists are the data's size: made again at the new one (a next round's map with more of this prop overran them)
    }
  }

  setFoliage() {
    const gl = this.gl;
    this.treeByBox = new Map(this.map.trees.map((t) => [t.boxId, t]));
    for (const group of this.foliage) group.list = [];
    this.planWood(); this.planCrags(); this.planMud();
    // (a detailed wood's kind, if it's one: which, for its instance, and the size that one's made for)
    const room = new Map(), put = (t, f, K) => {
      const ref = K ? K.ref : f.ref; if (K) f = K.group;
      f.list.push(t); t.kind = K ? K.i : 0;
      t.sy = t.h / ref.h; t.sxz = t.sy * clamp(t.r / ref.r / t.sy, 0.75, 1.3);
    };
    for (const t of this.map.trees) put(t, this.foliage[t.type], this.wood?.kindOf(t));   // (t.torn, shot away: kept)
    for (const t of this.map.skirt?.trees || []) put(t, this.foliage[t.type], this.wood?.kindOf(t));   // (the land beyond the combat area: drawn, never hit)
    for (const b of this.map.bushes) put(b, this.foliage[3], this.wood?.kindOf(b));
    for (const p of this.wood?.plan?.plants || []) { const K = this.wood.named(p.name); if (K) put(p, null, K); }
    for (const { list, meshes } of this.foliage) {
      for (const t of list) {
        // every field the client gives a tree, in one order (knocked down: fallV, bounced; alight: fire),
        // so each group has one or two shapes (skirt trees lack boxId) - added as they came, it had five, and
        // what goes through them kept being thrown away for it ('wrong map')
        t.fallDir = 0; t.fallTarget = 0; t.fall = 0; t.burn = 0; t.fallV = 0; t.bounced = false; t.fire = null; t.cell = null;
      }
      for (const m of meshes) if (m) room.set(m, (room.get(m) || 0) + list.length);   // (a plant has no picture; a detailed wood's groups share theirs)
    }
    for (const [mesh, n] of room) {
      mesh.count = 0; mesh.scount = 0;
      if (mesh.data.length >= n * TREE_STRIDE) continue;
      mesh.data = new Float32Array(n * TREE_STRIDE);
      for (const b of [mesh.ib, mesh.shadow.ib]) { gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, mesh.data.byteLength, this.often); }
    }
    this.folMeshes = [...room.keys()];
    this.falling.clear();
    this.bakeVegetation(); this.grassField?.dirty();
  }

  // Where the vegetation stands, over the whole map (512^2, ~0.8 m a texel; groundwork.js canopy): r conifer canopy, g broadleaf canopy
  // (broadleaf and birch), b bushes. The terrain lays forest floor under it (needles, leaf litter, shade) and the
  // grass thins out beneath the trees.
  bakeVegetation() {
    if (this.sameLand && this.floorOf === this.woodland) return;
    this.floorOf = this.woodland;
    const gl = this.gl, S = canopyTexels(MAP_SIZE), out = (!this.map.wreck && this.built?.veg) || canopy(S, MAP_SIZE, this.map.trees, this.map.bushes);   // (a wreck flattened bushes the file still has)
    const floor = this.woodland && woodFloor(this.woodland, out, S, MAP_SIZE);   // (a wood in more detail: litter all over its floor)
    if (!this.vegTex) {
      this.vegTex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, this.vegTex);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, S, S);
      for (const [p, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, p, v);
    }
    gl.bindTexture(gl.TEXTURE_2D, this.vegTex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, S, S, gl.RGBA, gl.UNSIGNED_BYTE, floor || out);
  }

  setMap(map) {
    this.map = map; this.built = Renderer.groundJob?.(map) || null;
    this.sameLand = !!map.hash && map.hash === this.landHash;   // (another round on the same map: only what fell or was dug is put back)
    const resized = map.size !== MAP_SIZE || map.res !== MAP_RES;
    MAP_SIZE = map.size; MAP_RES = map.res;
    if (resized) {   // a level of another size: its own terrain mesh and height texture, and map-wide textures to match
      FX_SIZE = mapTex(fxBase());
      this.buildTerrain();
      const gl = this.gl;
      gl.deleteTexture(this.vegTex); this.vegTex = null;
      gl.deleteTexture(this.fieldTex); this.bakeTerrainFields();
      gl.deleteTexture(this.fxTex); gl.deleteFramebuffer(this.fxFbo); this.createGroundFx();
    } else {
      this.terrainVerts = this.built?.verts || terrainVerts(map);
      this.uploadTerrain(0, 0, MAP_RES, MAP_RES);
    }
    this.setFoliage();
    this.prepareProps();
    this.reserveInstances(this.glassSet, map.boxes.filter((b) => b.kind === KIND.GLASS).length);
    this.reserveInstances(this.glassView, this.glassSet.capacity); this.glassCull = null;
    this.glassData = null; this.propVis = null; this.cullAt = null;
    this.padData = null;   // the depot pads are rebuilt for the new map's bases
    this.createRoadTex();
    this.clearGroundFx();
    if (!this.sameLand) this.buildSkirtRing(); else if (this.ringMoved) this.skirtHeights();
    this.ringMoved = false;
    this.landChanged(null);
    this.landHash = map.hash; this.built = null; this.sameLand = false;
    this.groundDirty();
  }

  // the terrain mesh and height texture, for the current level's grid (rebuilt by setMap when a level of another
  // size loads)
  buildTerrain() {
    const gl = this.gl, map = this.map;
    const { mkVAO, buf, attr } = makers(gl);
    if (this.terrain) {
      const T = this.terrain;
      gl.deleteVertexArray(T.vao); gl.deleteVertexArray(T.vaoFull); gl.deleteBuffer(T.vb); gl.deleteBuffer(T.ib); gl.deleteBuffer(T.ibFull);
      gl.deleteVertexArray(T.smooth.vao); gl.deleteBuffer(T.smooth.vb); gl.deleteBuffer(T.smooth.ib);
    }
    if (this.heightTex) gl.deleteTexture(this.heightTex);
    if (this.heightTexF) gl.deleteTexture(this.heightTexF);
    // Terrain (dynamic: craters deform it)
    const N = MAP_RES + 1;
    this.terrainVerts = this.built?.verts || terrainVerts(map);
    // indices grouped in square chunks (row-major), so the main pass can draw just the chunks in the view frustum;
    // neighbouring visible chunks of a row are contiguous and go out as one draw
    const CH = TERRAIN_CHUNK, NC = Math.ceil(MAP_RES / CH);
    const ti = new Uint32Array(MAP_RES * MAP_RES * 6);
    let o = 0;
    const chunks = [];
    for (let cj = 0; cj < NC; cj++) for (let ci = 0; ci < NC; ci++) {
      const off = o;
      for (let j = cj * CH; j < Math.min(MAP_RES, (cj + 1) * CH); j++) for (let i = ci * CH; i < Math.min(MAP_RES, (ci + 1) * CH); i++) {
        const v00 = j * N + i, v10 = v00 + 1, v01 = v00 + N, v11 = v01 + 1;
        ti[o++] = v00; ti[o++] = v01; ti[o++] = v10;
        ti[o++] = v11; ti[o++] = v10; ti[o++] = v01;
      }
      chunks.push({ ci, cj, off, count: o - off, x: 0, y: 0, z: 0, r: 0 });
    }
    // two index buffers on the one vertex buffer: the main pass's, with a hole cut under the smooth patch round the
    // camera (setSmoothHole), and the whole mesh for the shadow map
    this.terrain = { vao: mkVAO(), count: ti.length, chunks, NC, idx: ti, live: ti.slice(), hole: null };
    this.terrainBounds(0, 0, NC - 1, NC - 1);
    this.terrain.vb = buf(this.terrainVerts, gl.ARRAY_BUFFER, gl.DYNAMIC_DRAW); attr(0, 3, 24, 0); attr(1, 3, 24, 12);
    this.terrain.ib = buf(this.terrain.live, gl.ELEMENT_ARRAY_BUFFER, gl.DYNAMIC_DRAW);
    this.terrain.vaoFull = mkVAO();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.terrain.vb); attr(0, 3, 24, 0); attr(1, 3, 24, 12);
    this.terrain.ibFull = buf(ti, gl.ELEMENT_ARRAY_BUFFER);
    { // the smooth patch: a grid of SMOOTH_SUB vertices a cell round its centre (the vertex shader places and lifts it)
      const cell = MAP_SIZE / MAP_RES, M = 2 * SMOOTH_CELLS * SMOOTH_SUB, n = M + 1, step = cell / SMOOTH_SUB, r = SMOOTH_CELLS * cell;
      const pv = new Float32Array(n * n * 3), pi = new Uint16Array(M * M * 6);
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const k = (j * n + i) * 3; pv[k] = -r + i * step; pv[k + 2] = -r + j * step; }
      let q = 0;
      const B = SMOOTH_BLOCK * SMOOTH_SUB, NB = M / B;   // (row by row of blocks, so a run of them in view is one draw)
      for (let bj = 0; bj < NB; bj++) for (let bi = 0; bi < NB; bi++) for (let j = bj * B; j < (bj + 1) * B; j++) for (let i = bi * B; i < (bi + 1) * B; i++) {
        const v00 = j * n + i, v10 = v00 + 1, v01 = v00 + n, v11 = v01 + 1;
        pi[q++] = v00; pi[q++] = v01; pi[q++] = v10; pi[q++] = v11; pi[q++] = v10; pi[q++] = v01;
      }
      const S = this.terrain.smooth = { vao: mkVAO(), count: pi.length, cells: SMOOTH_CELLS, r, NB, each: B * B * 6, cell };
      S.vb = buf(pv); attr(0, 3, 12, 0); gl.disableVertexAttribArray(1);
      S.ib = buf(pi, gl.ELEMENT_ARRAY_BUFFER);
    }
    gl.bindVertexArray(null);
    this.smoothV = new Float32Array(4);

    this.heightTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.heightTex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, N, N, 0, gl.RED, gl.FLOAT, map.heights);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    // the same grid in float32 for the smooth patch (read with texelFetch only: no filtering needed)
    this.heightTexF = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.heightTexF);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, N, N, 0, gl.RED, gl.FLOAT, map.heights);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  // The smooth patch for this frame: centred on the grid node nearest the camera (so it never swims), kept inside the
  // map; on where the quality step has it (q.smoothGround: medium and high, until relief 4 - the governor turns it on
  // and off with its steps), off from high up (the overview, the deploy map), with BF.bench's skip 'smoothGround' and
  // with BF.renderer.smoothGround = false
  updateSmoothPatch() {
    const T = this.terrain, V = this.smoothV;
    if (!T || !this.map) return;
    const cell = MAP_SIZE / MAP_RES, H = T.smooth.cells, half = MAP_SIZE / 2, cp = this.cullPos;
    let rect = null;
    if (this.q.smoothGround && this.smoothGround !== false && !this.skip?.smoothGround && !(this.overhead > 0) && Math.abs(cp[0]) < half + 20 && Math.abs(cp[2]) < half + 20 && cp[1] - this.map.heightAt(cp[0], cp[2]) < 60) {
      const ci = Math.min(MAP_RES - H, Math.max(H, Math.round((cp[0] + half) / cell))), cj = Math.min(MAP_RES - H, Math.max(H, Math.round((cp[2] + half) / cell)));
      rect = [ci - H, cj - H, ci + H - 1, cj + H - 1];
      V[0] = -half + ci * cell; V[1] = -half + cj * cell; V[2] = T.smooth.r; V[3] = SMOOTH_FADE;
    } else V[2] = 0;
    this.setSmoothHole(rect);
  }
  // cut the coarse mesh's cells under the patch out of the main pass's index buffer (made degenerate), putting back
  // those it has left: only the chunks either rect touches are rewritten
  setSmoothHole(rect) {
    const T = this.terrain, old = T.hole;
    if (old === rect || (old && rect && old.every((v, k) => v === rect[k]))) return;
    T.hole = rect;
    const gl = this.gl, CH = TERRAIN_CHUNK, live = T.live, idx = T.idx;
    const chunks = new Set();
    for (const r of [old, rect]) if (r) for (let cj = Math.floor(r[1] / CH); cj <= Math.floor(r[3] / CH); cj++) for (let ci = Math.floor(r[0] / CH); ci <= Math.floor(r[2] / CH); ci++) chunks.add(cj * T.NC + ci);
    gl.bindVertexArray(T.vao); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, T.ib);
    for (const k of chunks) {
      const c = T.chunks[k]; if (!c) continue;
      live.set(idx.subarray(c.off, c.off + c.count), c.off);
      if (rect) {
        const i0 = c.ci * CH, j0 = c.cj * CH, w = Math.min(MAP_RES, i0 + CH) - i0, h = Math.min(MAP_RES, j0 + CH) - j0;
        for (let j = Math.max(j0, rect[1]); j <= Math.min(j0 + h - 1, rect[3]); j++) for (let i = Math.max(i0, rect[0]); i <= Math.min(i0 + w - 1, rect[2]); i++) {
          const o = c.off + ((j - j0) * w + (i - i0)) * 6;
          live.fill(live[o], o + 1, o + 6);
        }
      }
      gl.bufferSubData(gl.ELEMENT_ARRAY_BUFFER, c.off * 4, live, c.off, c.count);
    }
    gl.bindVertexArray(null);
  }
  // the terrain programs read the float heights on unit 8 (bound for every draw with them: a sampler left on unit 0
  // would meet the shadow map, a compare texture, or the target the shadow pass draws into)
  bindHeightF(p) { const gl = this.gl; gl.activeTexture(gl.TEXTURE8); gl.bindTexture(gl.TEXTURE_2D, this.heightTexF); gl.activeTexture(gl.TEXTURE0); p.i('uHeightF', 8).v4('uSmooth', ZERO4).i('uDugN', 0); }
  // where the smooth patch keeps to the ground's own triangles: the trenches and shell holes
  dugOf() {
    const m = this.map, [x, , z] = this.camPos || [0, 0, 0];
    if (this.dug?.map !== m) { const all = [...(m.trenches || []).map((t) => [t.x, t.z, t.r + 3]), ...(m.shellHoles || []).map((h) => [h.x, h.z, h.r * 1.75])]; this.dug = { map: m, all, x: 1e9, z: 0, list: new Float32Array(all.slice(0, 24).flat()) }; }
    const D = this.dug;
    if (D.all.length > 24 && Math.abs(D.x - x) + Math.abs(D.z - z) > 6) {   // (more than the shader takes: the nearest)
      D.x = x; D.z = z; const d = (q) => Math.hypot(q[0] - x, q[1] - z) - q[2];
      D.list = new Float32Array(D.all.slice().sort((a, b) => d(a) - d(b)).slice(0, 24).flat());
    }
    return D.list;
  }
  setDug(p) { const l = this.dugOf(), n = l.length / 3; p.i('uDugN', n); if (n) this.gl.uniform3fv(p.u('uDug[0]'), l); }
  drawSmoothPatch(p) {
    if (!this.smoothV[2]) return;
    const gl = this.gl, S = this.terrain.smooth;
    p.f('uHeightRes', MAP_RES).f('uMapSize', MAP_SIZE).v4('uSmooth', this.smoothV); this.setDug(p);
    gl.bindVertexArray(S.vao);
    // the blocks the view holds: 25k triangles all the way round, each vertex 16 reads of the heights, had been drawn whole, a tenth
    // of a phone's frame at medium
    const { NB, each } = S, w = SMOOTH_BLOCK * S.cell, H = this.map.heights, N = MAP_RES + 1, i0 = Math.round((this.smoothV[0] + MAP_SIZE / 2) / S.cell) - S.cells, j0 = Math.round((this.smoothV[1] + MAP_SIZE / 2) / S.cell) - S.cells;
    for (let b = 0, from = -1; b <= NB * NB; b++) {
      let on = false;
      if (b < NB * NB) {
        const bi = b % NB, bj = (b / NB) | 0; let lo = Infinity, hi = -Infinity;
        for (let j = 0; j <= SMOOTH_BLOCK; j++) for (let i = 0, o = (j0 + bj * SMOOTH_BLOCK + j) * N + i0 + bi * SMOOTH_BLOCK; i <= SMOOTH_BLOCK; i++, o++) { const h = H[o]; if (h < lo) lo = h; if (h > hi) hi = h; }
        on = this.sphereVisible(this.smoothV[0] - S.r + (bi + 0.5) * w, (lo + hi) / 2, this.smoothV[1] - S.r + (bj + 0.5) * w, Math.hypot(w * 0.7072, (hi - lo) / 2 + 0.3));   // (0.3: smoothed, it lies up to 12 cm off the grid)
      }
      if (on && from < 0) from = b;
      else if (!on && from >= 0) { gl.drawElements(gl.TRIANGLES, (b - from) * each, gl.UNSIGNED_SHORT, from * each * 2); this.stats.draws++; this.stats.tris += (b - from) * each / 3; from = -1; }
    }
    p.v4('uSmooth', ZERO4);
  }
  // whether a depot pad reaches the patch (then it's drawn in the pads' pass)
  smoothOnPads() {
    const V = this.smoothV, R = V[2] + 8;
    for (let i = 0; i < (this.padCount || 0); i++) if (Math.abs(this.padData[i * 4] - V[0]) < R && Math.abs(this.padData[i * 4 + 1] - V[1]) < R) return true;
    return false;
  }

  // bounding spheres of terrain chunks (refreshed where craters reshape the ground)
  terrainBounds(c0, r0, c1, r1) {
    const CH = TERRAIN_CHUNK, N = MAP_RES + 1, H = this.map.heights, T = this.terrain;
    for (let cj = r0; cj <= r1; cj++) for (let ci = c0; ci <= c1; ci++) {
      const c = T.chunks[cj * T.NC + ci]; if (!c) continue;
      const i0 = ci * CH, j0 = cj * CH, i1 = Math.min(MAP_RES, i0 + CH), j1 = Math.min(MAP_RES, j0 + CH);
      let lo = Infinity, hi = -Infinity;
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const h = H[j * N + i]; if (h < lo) lo = h; if (h > hi) hi = h; }
      const hx = ((i1 - i0) * MAP_SIZE) / MAP_RES / 2, hz = ((j1 - j0) * MAP_SIZE) / MAP_RES / 2;
      c.x = -MAP_SIZE / 2 + ((i0 + i1) / 2) * (MAP_SIZE / MAP_RES); c.z = -MAP_SIZE / 2 + ((j0 + j1) / 2) * (MAP_SIZE / MAP_RES);
      c.y = (lo + hi) / 2; c.r = Math.hypot(hx, hz, (hi - lo) / 2) + 0.5;
    }
  }

  // ---------- the land beyond the combat area (shared/skirt.js) ----------
  // A ring of ground round the terrain mesh, out to the horizon (groundwork.js ringMesh), on the terrain's own edge. Drawn with the
  // terrain's shader (its road and vegetation textures the skirt's own, the map-wide fields mirrored on), in 16 sectors culled to the
  // view; no shadow casting. A map without a skirt gets none.
  buildSkirtRing() {
    const gl = this.gl, map = this.map, sk = map.skirt;
    if (this.ring) { gl.deleteVertexArray(this.ring.vao); gl.deleteBuffer(this.ring.vb); gl.deleteBuffer(this.ring.ib); for (const t of ['veg', 'road', 'height']) gl.deleteTexture(this.ring[t]); this.ring = null; }
    if (!sk) return;
    const R = this.built?.ring || buildRing(map, ringLoops(sk.width), this.far(), paintRoads), E = map.half + sk.width;
    const mkTex = (fmt, w, h, type, data, wrap = gl.CLAMP_TO_EDGE) => {
      const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texImage2D(gl.TEXTURE_2D, 0, fmt[0], w, h, 0, fmt[1], type, data);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, wrap], [gl.TEXTURE_WRAP_T, wrap]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      return t;
    };
    // the skirt's own road and vegetation rasters over its square, and its heights for the water's shores (WATER_FS uSkirtH). The trees'
    // here, not from the worker: those where a showpiece stands are gone since (shared/placement.js)
    this.ring = {
      ...R, vao: gl.createVertexArray(), E,
      veg: mkTex([gl.RGBA8, gl.RGBA], RING_VEG, RING_VEG, gl.UNSIGNED_BYTE, canopy(RING_VEG, 2 * E, sk.trees, [], 1)), road: mkTex([gl.RG8, gl.RG], RING_ROAD, RING_ROAD, gl.UNSIGNED_BYTE, R.road),
      height: mkTex([gl.R16F, gl.RED], sk.n, sk.n, gl.FLOAT, sk.heights),
      plots: new Float32Array(48), ext: new Float32Array([1 / (2 * E), 1 / (2 * E), 0.5, 0.5]),
    };
    sk.plots.slice(0, 6).forEach((p, i) => this.ring.plots.set([p.x, p.z, p.ux, p.uz, p.hx, p.hz, p.crop, p.seed], i * 8));
    gl.bindVertexArray(this.ring.vao);
    this.ring.vb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.ring.vb); gl.bufferData(gl.ARRAY_BUFFER, R.verts, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
    this.ring.ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.ring.ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, R.ib, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
  }
  far() { const map = this.map; return (x, z, mean) => farGround(map, x, z, mean); }
  // the ring's heights and normals again, whenever the edge moves (near: where alone it did, ringHeights)
  skirtHeights(near = null) {
    const gl = this.gl, R = ringHeights(this.ring, this.map, this.far(), near);
    if (R.to < 0) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, R.vb); gl.bufferSubData(gl.ARRAY_BUFFER, R.from * 24, R.verts, R.from * 6, (R.to - R.from + 1) * 6);
  }
  // the ring's sectors in view, drawn with the terrain program PT as it is set up (its textures swapped for the skirt's)
  drawSkirtRing(PT) {
    const gl = this.gl, R = this.ring;
    gl.uniform4fv(PT.u('uExt'), R.ext);
    gl.uniform4fv(PT.u('uPlots[0]'), R.plots);
    gl.uniform3f(PT.u('uTown'), 0, 0, 0);
    gl.uniform4f(PT.u('uOverlay'), this.overlay[0], this.overlay[1], this.overlay[2], 0);   // (the sight lines are the map's alone)
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, this.blankTex());
    gl.activeTexture(gl.TEXTURE6); gl.bindTexture(gl.TEXTURE_2D, R.veg);
    gl.activeTexture(gl.TEXTURE5); gl.bindTexture(gl.TEXTURE_2D, R.road);
    gl.bindVertexArray(R.vao);
    let run = -1, end = 0;
    const flush = () => { if (run >= 0) { gl.drawElements(gl.TRIANGLES, end - run, gl.UNSIGNED_INT, run * 4); this.stats.draws++; this.stats.tris += (end - run) / 3; run = -1; } };
    for (const S of R.sectors) {
      if (S.r < 0 || !this.sphereVisible(S.x, S.y, S.z, S.r)) { flush(); continue; }
      if (run >= 0 && S.off === end) end = S.off + S.count; else { flush(); run = S.off; end = S.off + S.count; }
    }
    flush();
  }
  // a 1x1 texture of zeros (the ground effects beyond the map: none)
  blankTex() {
    if (this._blank) return this._blank;
    const gl = this.gl, t = this._blank = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    return t;
  }

  // Which ground a lamp reaches this frame (the lights in render's lists): each chunk's c.lamp, the smooth patch's and the
  // ring's (a light past the square's edge, out where a soldier may stray), and the variants to draw with: [false]
  // with none anywhere (no second pass), else [false, true]. The chunks' bounds are their squares in x and z
  // (TERRAIN_CHUNK cells), the lights' reach a sphere (a spot's whole reach: the grid's narrower bound isn't needed here)
  terrainLamps() {
    const T = this.terrain, n = this.numLights, L = this.lightPos, half = MAP_SIZE / 2;
    const hw = (TERRAIN_CHUNK * MAP_SIZE) / MAP_RES / 2, V = this.smoothV;
    if (this.skip?.terrainLamps) {   // (BF.bench 'terrainLamps': every piece of ground in the variant with the lamps, as before)
      for (const c of T.chunks) c.lamp = true;
      this.lampRing = this.lampSmooth = this.lampAny = true;
      return LAMP_PASSES[2];
    }
    let any = false; this.lampRing = false; this.lampSmooth = false;
    for (const c of T.chunks) {
      c.lamp = false;
      for (let i = 0; i < n && !c.lamp; i++) { const r = L[i * 4 + 3]; c.lamp = Math.abs(L[i * 4] - c.x) < hw + r && Math.abs(L[i * 4 + 2] - c.z) < hw + r; }
      any ||= c.lamp;
    }
    for (let i = 0; i < n; i++) {
      const x = L[i * 4], z = L[i * 4 + 2], r = L[i * 4 + 3];
      if (Math.abs(x) + r > half || Math.abs(z) + r > half) this.lampRing = true;
      if (V[2] && Math.abs(x - V[0]) < V[2] + r && Math.abs(z - V[1]) < V[2] + r) this.lampSmooth = true;
    }
    this.lampAny = any || this.lampRing || this.lampSmooth;
    return this.lampAny ? LAMP_PASSES[1] : LAMP_PASSES[0];
  }
  // whether a pass over the chunks (pads: those with depot pads, or without) draws anything in this lamp variant
  lampChunksIn(pads, lamps) {
    if (!this.lampAny) return !lamps;
    if (lamps === this.lampSmooth && pads === this.smoothOnPads()) return true;
    for (const c of this.terrain.chunks) if (!!c.pads === pads && c.lamp === lamps) return true;
    return false;
  }

  // the visible chunks; pads true / false: only those with / without depot pads on them (null: all); lamps true / false:
  // only those a lamp reaches / doesn't (undefined: all)
  // seen(chunk): in place of the view's own test (the shadow pass: the chunks that can cast into its map)
  // On a GPU that shades what it's given in the order it comes (vmPrepass) the near ones come first, by NEAR_BANDS: a hill's far side drawn
  // before what stands in front of it had been worked out for nothing, 5-12% of the ground's pixels
  drawTerrainChunks(pads = null, lamps, seen = null) {
    if (seen || !this.vmPrepass || this.skip?.nearFirst) return this.chunkRuns(pads, lamps, seen, 0, Infinity);
    const c = this.camPos; let from = -Infinity;
    for (const k of this.terrain.chunks) k.d = Math.sqrt((k.x - c[0]) ** 2 + (k.z - c[2]) ** 2) - k.r;
    for (const to of NEAR_BANDS) { this.chunkRuns(pads, lamps, null, from, to); from = to; }
  }
  // the chunks from `from` to `to` m off (their d), those beside each other in one draw
  chunkRuns(pads, lamps, seen, from, to) {
    const gl = this.gl, T = this.terrain, pick = lamps !== undefined && this.lampAny;
    let run = -1, end = 0;
    const flush = () => { if (run >= 0) { gl.drawElements(gl.TRIANGLES, end - run, gl.UNSIGNED_INT, run * 4); this.stats.draws++; this.stats.tris += (end - run) / 3; run = -1; } };
    for (const c of T.chunks) {
      if ((pads !== null && !!c.pads !== pads) || (pick && c.lamp !== lamps) || (to < Infinity || from > 0) && !(c.d >= from && c.d < to) || !(seen ? seen(c) : this.sphereVisible(c.x, c.y, c.z, c.r))) { flush(); continue; }
      if (run >= 0 && c.off === end) end = c.off + c.count;
      else { flush(); run = c.off; end = c.off + c.count; }
    }
    flush();
  }

  // Which water tiles can show water: those whose ground dips below the waterline anywhere (the terrain mesh runs
  // straight between its samples, so its lowest point is its lowest sample) or that reach off the map, where no
  // ground covers the plane. rect: the height cells changed (null: all)
  waterTiles(rect) {
    const T = this.water, H = this.map.heights, N = MAP_RES + 1, cell = MAP_SIZE / MAP_RES, half = MAP_SIZE / 2;
    if (T.wetFor !== this.map) { T.wetFor = this.map; rect = null; }
    const x0 = rect ? -half + rect[0] * cell : -Infinity, z0 = rect ? -half + rect[1] * cell : -Infinity;
    const x1 = rect ? -half + rect[2] * cell : Infinity, z1 = rect ? -half + rect[3] * cell : Infinity;
    for (const t of T.tiles) {
      if (t.x1 < x0 - cell || t.x0 > x1 + cell || t.z1 < z0 - cell || t.z0 > z1 + cell) continue;
      if (t.x0 < -half || t.z0 < -half || t.x1 > half || t.z1 > half) {   // off the map: where the land beyond it dips under the waterline
        const S = this.map.skirt, E = S ? half + S.width : 0;
        if (!S || t.frame || t.x0 < -E || t.z0 < -E || t.x1 > E || t.z1 > E) { t.wet = !S || !!biome(this.map.biome).terrain?.islands || !!this.map.coast; continue; }   // (past the skirt: the land eases to its level, above the water but on the archipelago)
        let wet = false;
        for (let z = t.z0; z <= t.z1 && !wet; z += 5) for (let x = t.x0; x <= t.x1; x += 5) if (this.map.heightAt(x, z) < 0.05) { wet = true; break; }
        t.wet = wet; continue;
      }
      const i0 = Math.max(0, Math.floor((t.x0 + half) / cell)), i1 = Math.min(MAP_RES, Math.ceil((t.x1 + half) / cell));
      const j0 = Math.max(0, Math.floor((t.z0 + half) / cell)), j1 = Math.min(MAP_RES, Math.ceil((t.z1 + half) / cell));
      let wet = false;
      for (let j = j0; j <= j1 && !wet; j++) for (let i = i0; i <= i1; i++) if (H[j * N + i] < 0.05) { wet = true; break; }
      t.wet = wet;
    }
  }
  // the ground is another shape inside rect (height samples; null: all of it): what goes by it
  landChanged(rect) {
    this.landGen = (this.landGen || 0) + 1;   // (landHides)
    if (!rect || !this.terrain) this.shadowStaticDirty = true;
    else {   // (a crater: the ground round it, at the heights it has)
      const c = MAP_SIZE / MAP_RES, o = MAP_SIZE / 2, N = MAP_RES + 1, H = this.map.heights, V = this.terrainVerts; let lo = Infinity, hi = -Infinity;
      for (let j = Math.max(0, rect[1] - 1); j <= Math.min(MAP_RES, rect[3] + 1); j++) for (let i = Math.max(0, rect[0] - 1); i <= Math.min(MAP_RES, rect[2] + 1); i++) { const h = H[j * N + i], was = V[(j * N + i) * 6 + 1]; if (h < lo) lo = h; if (h > hi) hi = h; if (was < lo) lo = was; if (was > hi) hi = was; }
      this.shadowMark((rect[0] + rect[2]) / 2 * c - o, (lo + hi) / 2, (rect[1] + rect[3]) / 2 * c - o, Math.hypot((rect[2] - rect[0] + 3) * c, (rect[3] - rect[1] + 3) * c, hi - lo) / 2);
    }
    if (this.water) this.waterTiles(rect);
    if (rect) { const c = MAP_SIZE / MAP_RES, o = MAP_SIZE / 2; this.grassField?.dirty((rect[0] - 3) * c - o, (rect[1] - 3) * c - o, (rect[2] + 3) * c - o, (rect[3] + 3) * c - o); } else this.grassField?.dirty();
  }
  // Where the ground isn't as it was last drawn (terrainVerts), as rectangles of samples, at most one a chunk; null: over half of it. A match
  // joined from the title's view of it had all of the ground and the land past the edge worked out again, twice, for a few craters
  landDiff() {
    const H = this.map.heights, V = this.terrainVerts, N = MAP_RES + 1, CH = TERRAIN_CHUNK, NC = Math.ceil(N / CH), out = [];
    for (let cj = 0; cj < NC; cj++) for (let ci = 0; ci < NC; ci++) {
      let i0 = N, i1 = -1, j0 = N, j1 = -1;
      for (let j = cj * CH, je = Math.min(N, j + CH); j < je; j++) for (let i = ci * CH, ie = Math.min(N, i + CH), k = j * N + i; i < ie; i++, k++) if (H[k] !== V[k * 6 + 1]) { if (i < i0) i0 = i; if (i > i1) i1 = i; if (j < j0) j0 = j; j1 = j; }
      if (i1 >= 0) { out.push([i0, j0, i1, j1]); if (out.length * 2 > NC * NC) return null; }
    }
    return out;
  }
  // rect: the samples that changed; null: any of them may have
  updateTerrain(rect) {
    const parts = rect ? null : this.landDiff();
    if (parts) {
      this.landGen = (this.landGen || 0) + 1; this.shadowStaticDirty = true; this.grassField?.dirty();
      if (!parts.length) return;
      let j0 = MAP_RES, j1 = 0, edge = false;
      for (const q of parts) {   // (the normals a sample further)
        const a = Math.max(0, q[0] - 1), b = Math.max(0, q[1] - 1), c = Math.min(MAP_RES, q[2] + 1), d = Math.min(MAP_RES, q[3] + 1);
        writeVerts(this.map, this.terrainVerts, a, b, c, d); if (b < j0) j0 = b; if (d > j1) j1 = d; if (a <= 1 || b <= 1 || c >= MAP_RES - 1 || d >= MAP_RES - 1) edge = true;
      }
      if (this.water) this.waterTiles(null);
      this.uploadTerrain(0, j0, MAP_RES, j1);
      if (this.ring && edge) { this.skirtHeights(); this.ringMoved = true; }
      return;
    }
    this.landChanged(rect);
    const i0 = Math.max(0, (rect ? rect[0] : 0) - 1), j0 = Math.max(0, (rect ? rect[1] : 0) - 1);
    const i1 = Math.min(MAP_RES, (rect ? rect[2] : MAP_RES) + 1), j1 = Math.min(MAP_RES, (rect ? rect[3] : MAP_RES) + 1);
    writeVerts(this.map, this.terrainVerts, i0, j0, i1, j1);
    this.uploadTerrain(i0, j0, i1, j1);
    if (this.ring && (i0 <= 1 || j0 <= 1 || i1 >= MAP_RES - 1 || j1 >= MAP_RES - 1)) { const c = MAP_SIZE / MAP_RES, o = MAP_SIZE / 2; this.skirtHeights(rect && [i0 * c - o, j0 * c - o, i1 * c - o, j1 * c - o]); this.ringMoved = true; }   // (the edge moved: the ring meets it again)
  }
  // the samples i0..i1 by j0..j1 of the mesh and the height textures to the GPU, and their chunks' bounds
  uploadTerrain(i0, j0, i1, j1) {
    const gl = this.gl, N = MAP_RES + 1, cm = MAP_SIZE / MAP_RES, hm = MAP_SIZE / 2;
    this.groundDirty((i0 - 1) * cm - hm, (j0 - 1) * cm - hm, (i1 + 1) * cm - hm, (j1 + 1) * cm - hm);
    this.terrainBounds(Math.floor(i0 / TERRAIN_CHUNK), Math.floor(j0 / TERRAIN_CHUNK), Math.min(this.terrain.NC - 1, Math.floor(i1 / TERRAIN_CHUNK)), Math.min(this.terrain.NC - 1, Math.floor(j1 / TERRAIN_CHUNK)));
    gl.bindBuffer(gl.ARRAY_BUFFER, this.terrain.vb);
    if (i0 === 0 && i1 === MAP_RES) gl.bufferSubData(gl.ARRAY_BUFFER, j0 * N * 24, this.terrainVerts, j0 * N * 6, (j1 - j0 + 1) * N * 6);
    else for (let j = j0; j <= j1; j++) {
      const off = (j * N + i0) * 6;
      gl.bufferSubData(gl.ARRAY_BUFFER, off * 4, this.terrainVerts, off, (i1 - i0 + 1) * 6);
    }
    gl.bindTexture(gl.TEXTURE_2D, this.heightTex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, j0, N, j1 - j0 + 1, gl.RED, gl.FLOAT, this.map.heights, j0 * N);
    gl.bindTexture(gl.TEXTURE_2D, this.heightTexF);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, j0, N, j1 - j0 + 1, gl.RED, gl.FLOAT, this.map.heights, j0 * N);
  }

  // Where blasts broke frozen water (map.iceHoles, added by deformCrater; checked at every water draw): a mask the water shader reads, 1 m a texel: 1 at a hole's middle, 1/3 at its edge (the physics' circle), 0 half
  // its radius beyond, where the ice is cracked and blackened. Repainted whole when the list changes (rare: frozen
  // water only); a 1x1 zero texture on a map without ice or holes.
  updateIceHoles() {
    const gl = this.gl, holes = this.map?.iceHoles || [];
    if (this.iceTex && this.iceHoleN === holes.length && this.iceTexMap === this.map) return;
    this.iceHoleN = holes.length; this.iceTexMap = this.map;
    const S = holes.length ? Math.ceil(MAP_SIZE) : 1, data = new Uint8Array(S * S);
    for (const [x, z, r] of holes) {
      const R = r * 1.5, i0 = Math.max(0, Math.floor(x + MAP_SIZE / 2 - R)), i1 = Math.min(S - 1, Math.ceil(x + MAP_SIZE / 2 + R));
      const j0 = Math.max(0, Math.floor(z + MAP_SIZE / 2 - R)), j1 = Math.min(S - 1, Math.ceil(z + MAP_SIZE / 2 + R));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const d = Math.hypot(i + 0.5 - MAP_SIZE / 2 - x, j + 0.5 - MAP_SIZE / 2 - z), v = Math.round(Math.max(0, 1 - d / R) * 255);
        if (v > data[j * S + i]) data[j * S + i] = v;
      }
    }
    this.iceTex = uploadMask(gl, this.iceTex, S, data);
  }

  // Foam round what stands in the water (3e): the boxes crossing the waterline - bridge piers and struts, jetty piles,
  // walls run into a lake - each leave a foam strength fading out over 1.6 m (the water shader breaks it up and
  // moves it), half-metre texels over the map's square. Built again when the map changes or one of them falls.
  updateContact() {
    const gl = this.gl, map = this.map;
    if (!map) return;
    if (this.contactMap !== map) {   // (which boxes cross the waterline: once a map)
      this.contactMap = map; this.contactIds = [];
      map.boxes.forEach((b, i) => { if (b && b.min[1] < 0.25 && b.max[1] > -0.1 && b.max[0] - b.min[0] < 60 && b.max[2] - b.min[2] < 60) this.contactIds.push(i); });
      this.contactStamp = -1;
    }
    let stamp = 0; for (const i of this.contactIds) stamp += map.alive[i] ? 1 : 0;
    if (this.contactTex && stamp === this.contactStamp) return;
    this.contactStamp = stamp;
    const K = 2, R = 1.6, S = Math.max(1, Math.ceil(MAP_SIZE * K)), half = MAP_SIZE / 2, data = new Uint8Array(S * S);
    for (const id of this.contactIds) {
      if (!map.alive[id]) continue;
      const b = map.boxes[id];
      const i0 = Math.max(0, Math.floor((b.min[0] + half - R) * K)), i1 = Math.min(S - 1, Math.ceil((b.max[0] + half + R) * K));
      const j0 = Math.max(0, Math.floor((b.min[2] + half - R) * K)), j1 = Math.min(S - 1, Math.ceil((b.max[2] + half + R) * K));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const x = (i + 0.5) / K - half, z = (j + 0.5) / K - half;
        const dx = Math.max(b.min[0] - x, 0, x - b.max[0]), dz = Math.max(b.min[2] - z, 0, z - b.max[2]);
        const v = Math.round(Math.max(0, 1 - Math.hypot(dx, dz) / R) * 255);
        if (v > data[j * S + i]) data[j * S + i] = v;
      }
    }
    this.contactTex = uploadMask(gl, this.contactTex, S, data);
  }

  // A bake's program, taken out of the table (it is freed after the bake). Compiled at page load with the rest; a
  // second bake of the same kind (the terrain fields again for a level of another size) compiles it anew.
  bakeProgram(name) {
    const prog = this.programs[name] || makePrograms(this.gl, { [name]: PROGRAMS[name] }, SH.withHead)[name];
    delete this.programs[name];
    return prog;
  }

  // The leaf atlas (LEAFGEN_VS / LEAFGEN_FS, NEEDLEGEN_FS), baked once into a mipmapped texture: row 0 the broadleaf
  // sprays (leafspray.js: twigs, stalks and shaped leaves drawn as quads, each laid over what's under it, the coverage
  // the most of any), row 1 the needle sprays. 512 texels a tile on a desktop (a leaf ~40 across: its teeth and lobes
  // show at arm's length), 256 on phones and tablets.
  bakeLeafAtlas() {
    const gl = this.gl, W = deviceClass() === 'desktop' ? 2048 : 1024, H = W / 2;
    const prog = this.bakeProgram('leafGen'), needles = this.bakeProgram('needleGen');
    this.leafTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.leafTex);
    gl.texStorage2D(gl.TEXTURE_2D, Math.floor(Math.log2(W)) + 1, gl.RGBA8, W, H);
    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.leafTex, 0);
    gl.viewport(0, 0, W, H);
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE);
    gl.clearColor(0.5, 0.55, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    // the needles over the top half
    gl.viewport(0, H / 2, W, H / 2);
    needles.use();
    gl.bindVertexArray(this.fsTri); gl.drawArrays(gl.TRIANGLES, 0, 3);
    // the sprays over the bottom half: colour laid over by coverage, the coverage the most of any
    gl.viewport(0, 0, W, H);
    const quads = leafSprays(), n = quads.length / SPRAY_STRIDE;
    const vao = gl.createVertexArray(), corners = gl.createBuffer(), inst = gl.createBuffer();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, corners); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 8, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, inst); gl.bufferData(gl.ARRAY_BUFFER, quads, gl.STATIC_DRAW);
    for (let k = 0; k < 3; k++) { gl.enableVertexAttribArray(1 + k); gl.vertexAttribPointer(1 + k, 4, gl.FLOAT, false, SPRAY_STRIDE * 4, k * 16); gl.vertexAttribDivisor(1 + k, 1); }
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE);
    gl.blendEquationSeparate(gl.FUNC_ADD, gl.MAX);
    prog.use().f('uTexel', 4 / W);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
    gl.blendEquation(gl.FUNC_ADD); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.disable(gl.BLEND);
    gl.bindVertexArray(null);
    gl.deleteVertexArray(vao); gl.deleteBuffer(corners); gl.deleteBuffer(inst);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteFramebuffer(fbo); gl.deleteProgram(prog.p); gl.deleteProgram(needles.p);
    gl.bindTexture(gl.TEXTURE_2D, this.leafTex);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    (this.anisoTex ||= []).push(this.leafTex);
  }

  // The trees' pictures for far off (billboard): each type's near mesh from four sides, level with it and from
  // SH.TREE_UP up, drawn by the trees' own shader (BAKE: a texel's colour before any light, then its normal in the
  // picture's own axes and how open it lies, in the other half) at twice the size and halved, everything times its
  // coverage so the mips blend no background in. 128 texels a tile, 8 across (side, height), 6 types down, twice
  bakeTrees() {
    const gl = this.gl;
    this.treeTex = this.bakePictures(this.bakeProgram('treeBake'), FOLIAGE_REF.map((_, type) => ({ geo: foliageGeometry(type, 7 + type, 0), card: treeCard(type), row: type, set: (p) => p.v3('uLeafColor', this.leafColors[type][0]).v3('uLeafColor2', this.leafColors[type][1]) })),
      (p) => { gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, this.leafTex); p.i('uLeafTex', 3); });
  }
  // (list: up to six of { geo, card, row, set(prog) }; prog is deleted)
  bakePictures(prog, list, bind) {
    const gl = this.gl, T = 128, B = T * 2, W = T * 8, H = T * 12, tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texStorage2D(gl.TEXTURE_2D, 4, gl.RGBA8, W, H);   // (to 16 texels a tile: smaller, and a tile's neighbours would be in it)
    const fbo = gl.createFramebuffer(), big = gl.createFramebuffer(), bigTex = gl.createTexture(), depth = gl.createRenderbuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.bindTexture(gl.TEXTURE_2D, bigTex); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, B, B);
    gl.bindRenderbuffer(gl.RENDERBUFFER, depth); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, B, B);
    gl.bindFramebuffer(gl.FRAMEBUFFER, big);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, bigTex, 0); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
    prog.use(); bind(prog);
    gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE); gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.depthFunc(gl.LEQUAL); gl.clearColor(0, 0, 0, 0);
    for (const { geo, card: { mid, half }, row, set } of list) {
      const n = geo.length / 10, vao = gl.createVertexArray(), vb = gl.createBuffer();
      gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, geo, gl.STATIC_DRAW);
      for (const [l, size, at] of [[0, 3, 0], [1, 3, 12], [2, 2, 24], [3, 2, 32]]) { gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, size, gl.FLOAT, false, 40, at); }
      gl.vertexAttrib4f(4, 0, 0, 0, 0.5); gl.vertexAttrib4f(5, 1, 1, 0, 0);   // (one tree of the mean shade, its size the mesh's own)
      set(prog);
      for (let k = 0; k < 8; k++) {
        const a = 0.35 + (k >> 1) * Math.PI / 2, up = k & 1 ? SH.TREE_UP : 0, se = Math.sin(up), ce = Math.cos(up), h = [Math.sin(a), 0, Math.cos(a)];
        const R = [h[2], 0, -h[0]], U = [-h[0] * se, ce, -h[2] * se], F = [h[0] * ce, se, h[2] * ce], s = 1 / half;   // (across, up and toward the camera: TREE_VS's own)
        prog.m4('uViewProj', new Float32Array([R[0] * s, U[0] * s, -F[0] * s / 3, 0, R[1] * s, U[1] * s, -F[1] * s / 3, 0, R[2] * s, U[2] * s, -F[2] * s / 3, 0, 0, -mid * U[1] * s, mid * F[1] * s / 3, 1]));
        prog.v3('uBakeR', R).v3('uBakeU', U).v3('uBakeF', F);
        for (let half2 = 0; half2 < 2; half2++) {
          gl.bindFramebuffer(gl.FRAMEBUFFER, big); gl.viewport(0, 0, B, B); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
          prog.f('uBakeN', half2); gl.drawArrays(gl.TRIANGLES, 0, n);
          const x = k * T, y = (row + half2 * 6) * T;
          gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, fbo); gl.blitFramebuffer(0, 0, B, B, x, y, x + T, y + T, gl.COLOR_BUFFER_BIT, gl.LINEAR);
        }
      }
      gl.bindVertexArray(null); gl.deleteVertexArray(vao); gl.deleteBuffer(vb);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.deleteFramebuffer(fbo); gl.deleteFramebuffer(big); gl.deleteTexture(bigTex); gl.deleteRenderbuffer(depth); gl.deleteProgram(prog.p);
    gl.disable(gl.DEPTH_TEST);
    gl.bindTexture(gl.TEXTURE_2D, tex); gl.generateMipmap(gl.TEXTURE_2D);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    return tex;
  }

  // The terrain's large-scale noise fields over the whole map (FIELDGEN_FS), baked once: four texture channels instead
  // of four fbm evaluations per terrain pixel
  bakeTerrainFields() {
    const gl = this.gl, S = mapTex(1024);
    const prog = this.fieldProg ||= this.bakeProgram('fieldGen');   // (kept: a map of another size has them made again, and compiling it anew then held everything up)
    this.fieldTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.fieldTex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, S, S);
    // (mirrored past the edge: the land beyond the square - the skirt's ring - carries the same fields on, seamlessly)
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.MIRRORED_REPEAT], [gl.TEXTURE_WRAP_T, gl.MIRRORED_REPEAT]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.fieldTex, 0);
    gl.viewport(0, 0, S, S);
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
    prog.use().f('uMapSize', MAP_SIZE);
    gl.bindVertexArray(this.fsTri); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteFramebuffer(fbo);
  }

  // Tileable ground detail (normal, tone, stones), baked once; mipmapped + anisotropic for grazing views.
  bakeGroundDetail() {
    const gl = this.gl, S = 512;
    const gen = this.bakeProgram('groundGen'), prog = this.bakeProgram('groundNormal'), raw = gl.createTexture();   // (raw: its height, in two channels)
    gl.bindTexture(gl.TEXTURE_2D, raw); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, S, S);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    this.detailTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.detailTex);
    gl.texStorage2D(gl.TEXTURE_2D, Math.floor(Math.log2(S)) + 1, gl.RGBA8, S, S);
    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.viewport(0, 0, S, S);
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.bindVertexArray(this.fsTri); gl.activeTexture(gl.TEXTURE0);
    for (const [p, from, to] of [[gen, null, raw], [prog, raw, this.detailTex]]) {
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, to, 0);
      p.use(); gl.bindTexture(gl.TEXTURE_2D, from); if (from) p.i('uGen', 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.bindVertexArray(null); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteFramebuffer(fbo); gl.deleteTexture(raw); gl.deleteProgram(gen.p); gl.deleteProgram(prog.p);
    gl.bindTexture(gl.TEXTURE_2D, this.detailTex);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    (this.anisoTex ||= []).push(this.detailTex);
    this.setAniso();
  }
  // 16x anisotropic filtering on the mipmapped textures seen at grazing angles (ground detail, soldiers, leaves): no
  // measurable cost over 8x (BF.bench, M1 Pro), and the ground and uniforms stay sharp further out
  setAniso(n = 16, only = null) {   // (only: one texture just made)
    const gl = this.gl, ext = gl.getExtension('EXT_texture_filter_anisotropic');
    if (!ext) return;
    // (asked once: an answer from the GPU's process waits for all it has been given to do, and asked again for each vehicle's
    // map as it came in, it had held the page ~120 ms a load on an M1)
    const a = this.anisoLevel = Math.min(n, this._maxAniso ??= gl.getParameter(ext.MAX_TEXTURE_MAX_ANISOTROPY_EXT));
    for (const t of only ? [only] : this.anisoTex || []) { gl.bindTexture(gl.TEXTURE_2D, t); gl.texParameterf(gl.TEXTURE_2D, ext.TEXTURE_MAX_ANISOTROPY_EXT, a); }
  }

  // ---------------- ground FX (tracks / scorch / churn) ----------------
  // Dirt roads as a distance field: R8 texel = 1 - (distance to the road centre line) / 4 m, linear-filtered so
  // the terrain shader can draw ruts at a fixed distance from the centre on both sides
  // the biome's palette for the terrain (uPal) and grass (uBlade) shaders, packed once per map
  biomePal() {
    if (this._palMap === this.map) return this._pal;
    const P = biome(this.map.biome).palette;
    const Bm = biome(this.map.biome);
    this._pal = { ground: new Float32Array(['grassA', 'grassB', 'dry', 'dirt', 'rock', 'sand', 'standLush', 'standDry'].flatMap((k) => P[k])), blade: new Float32Array([...P.bladeBase, ...P.bladeTip]), snow: Bm.snow || 0, snowLine: Bm.snowLine || 0, sand: Bm.sand || 0, sea: Bm.water ?? (Bm.terrain?.islands || this.map.coast ? 1 : 0), rocky: this.map.coast ? 1 : 0, grass: Bm.grass ?? 1, grassH: Bm.grassH ?? 1 };   // (rocky: a coast's shore is rock and shingle, not sand)
    this._palMap = this.map;
    return this._pal;
  }
  // the farm fields for the terrain and grass shaders (uPlots): two vec4 each, at most six
  plotData() {
    if (this._plotMap === this.map) return this._plots;
    const a = new Float32Array(48);
    (this.map.plots || []).slice(0, 6).forEach((p, i) => a.set([p.x, p.z, p.ux, p.uz, p.hx, p.hz, p.crop, p.seed], i * 8));
    this._plotMap = this.map; this._plots = a;
    return a;
  }
  // G: the town's paved streets and square (and the roads inside it), as 1 - (2 m + distance past the kerb) / 4 m
  // the level editor's sight lines over the map (shaders.js editorOverlay): an R8 grid, or a 1x1 nothing
  overlayTex(data = null, N = 1) {
    const gl = this.gl;
    if (!this._edTex) { this._edTex = gl.createTexture(); data ??= new Uint8Array(1); }
    if (data) {
      gl.bindTexture(gl.TEXTURE_2D, this._edTex);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, N, N, 0, gl.RED, gl.UNSIGNED_BYTE, data);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    }
    return this._edTex;
  }

  // the road texture (roadtex.js): painted in a worker when the page has one under way for this map
  // (Renderer.roadJob(map, S) -> a promise of the texels, or null), else here. roadPending while it's out: the title
  // holds its first frame until the roads are in rather than show them popping in
  createRoadTex() {
    const S = FX_SIZE, key = roadKey(this.map, S);
    if (this.roadTex && key === this.roadTexKey) return;
    this.roadTexKey = key;
    const job = Renderer.roadJob?.(this.map, S);
    if (!job) { this.uploadRoadTex(paintRoads(this.map, S), S); return; }
    this.roadPending = true;
    this.uploadRoadTex(null, S);   // (a texture to bind meanwhile: no roads)
    // a worker that never answers (failed to load its modules, killed) mustn't keep the title waiting: painted here instead
    const late = setTimeout(() => {
      if (this.roadTexKey !== key || !this.roadPending) return;
      console.warn('[renderer] road texture worker did not answer: painting it here');
      this.uploadRoadTex(paintRoads(this.map, S), S);
      this.roadPending = false;
    }, 4000);
    job.then((v) => v, () => null).then((v) => {
      clearTimeout(late);
      if (this.roadTexKey !== key || !this.roadPending) return;   // (overtaken by another map, or painted here already)
      this.uploadRoadTex(v && v.length === S * S * 2 ? v : paintRoads(this.map, S), S);
      this.roadPending = false;
    });
  }
  uploadRoadTex(v, S) {
    const gl = this.gl, prev = this.roadTex ? gl.getParameter(gl.TEXTURE_BINDING_2D) : null;   // (it may arrive between frames: leave the unit as it was)
    this.roadTex ||= gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.roadTex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG8, S, S, 0, gl.RG, gl.UNSIGNED_BYTE, v || new Uint8Array(S * S * 2));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    if (prev) gl.bindTexture(gl.TEXTURE_2D, prev);
    this.groundDirty();
    this.grassField?.dirty();
  }

  createGroundFx() {
    const gl = this.gl;
    this.fxTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.fxTex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, FX_SIZE, FX_SIZE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.fxFbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fxFbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.fxTex, 0);
    this.clearGroundFx();
  }
  clearGroundFx() {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fxFbo);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.splatCount = 0; this.grassField?.dirty();
  }
  // r: ruts, g: scorch, b: churn; angle = rotation (rad)
  splat(x, z, halfW, halfL, angle, r, g, b) {
    if (this.splatCount >= 4096) return;
    this.splats.set([x, z, halfW, halfL, r, g, b, angle], this.splatCount * 8);
    this.splatCount++;
  }
  // The marks waiting drawn into the ground's texture, SPLAT_WAIT ms apart at the soonest: tanks lay their ruts every 40 cm,
  // wherever on the map they drive, and a phone's GPU loads and stores the whole texture for each pass over it - two
  // frames in three had one. (By the page's clock: a benchmark's or the lab's game time may stand still.) The grass over
  // them is worked out again as they're drawn, since it reads the texture
  flushSplats() {
    if (!this.splatCount) return;
    const now = performance.now(); if (this.splatCount < 256 && now - (this.splatAt ?? -1e9) < SPLAT_WAIT) return;
    this.splatAt = now;
    for (let i = 0, S = this.splats; i < this.splatCount; i++) { const o = i * 8, m = Math.hypot(S[o + 2], S[o + 3]) * 1.1 + 0.5; this.grassField?.dirty(S[o] - m, S[o + 1] - m, S[o] + m, S[o + 1] + m); }
    const gl = this.gl, P = this.programs.splat;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fxFbo);
    gl.viewport(0, 0, FX_SIZE, FX_SIZE);
    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND); gl.blendEquation(gl.MAX); gl.blendFunc(gl.ONE, gl.ONE);
    P.use().f('uMapSize', MAP_SIZE);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.splatIB);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.splats, 0, this.splatCount * 8);
    gl.bindVertexArray(this.splatVAO);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, this.splatCount);
    gl.blendEquation(gl.FUNC_ADD); gl.disable(gl.BLEND);
    this.splatCount = 0;
  }

  // ---------------- foliage state ----------------
  // push: initial angular speed (rad/s) from whatever knocked it over
  fellTree(boxId, dir, instant = false, push = 1.2) {
    const t = this.treeByBox.get(boxId);
    if (!t || t.fallTarget) return false;
    this.scars?.stump(t, instant); t.fallTarget = 1.48 + (t.seed - 0.5) * 0.1; t.fallDir = dir; t.fallV = push; t.bounced = false; this.treeTouched(t);
    if (instant) t.fall = t.fallTarget; else this.falling.add(t);
    return true;
  }
  resetTrees() { for (const f of this.foliage) for (const t of f.list) { t.fall = 0; t.fallTarget = 0; t.burn = 0; t.fire = null; t.torn = 0; } for (const f of this.foliage) if (f.cellsOf === f.list) for (const C of f.cells) if (C.touched) { C.touched = false; C.list.forEach((t, i) => putTree(C.block, i * TREE_STRIDE, t, 1)); } this.falling.clear(); }
  // Felled, alight or burnt: its cell's trees are gone through one by one from then on (cullFoliageMain). To be told of any
  // change to a tree that shows
  treeTouched(t) { if (t.cell) t.cell.touched = true; if (this.q?.lean) this.shadowMark(t.x, t.y + t.h * 0.5, t.z, t.h + t.r); }   // (lean: its shadow is in the kept map)

  // the kept looks, made or cleared for the map, the sandbag style and the meshes as they are now
  looksNow() {
    const map = this.map, S = BOX_STRIDE, bagsOn = this.q.bags !== 0; let L = this.boxLooks;
    const props = Object.keys(this.propSets).length;   // (until the prop meshes arrive, a container is drawn as a box)
    if (!L || L.map !== map || L.kind.length !== map.boxes.length) {
      L = this.boxLooks = { map, bagsOn, props, kind: new Uint8Array(map.boxes.length), inst: new Float32Array(map.boxes.length * S), bags: new Map() };
      L.kind.fill(255);   // not worked out yet
    } else if (L.bagsOn !== bagsOn || L.props !== props) {
      // the sandbag style (per preset: the title's and play's can differ) or the prop meshes arriving change only the
      // sandbag boxes' and prop boxes' looks: those are worked out again, not all ~30k (that was a 0.6-0.75 s freeze
      // on joining, on a ThinkPad and an iPhone)
      for (const b of map.boxes) if (b.kind === KIND.SANDBAG || b.prop) { L.kind[b.id] = 255; L.bags.delete(b.id); }
      L.bagsOn = bagsOn; L.props = props;
      if (this.slots) this.slots.L = null;   // (patchStatic: the slots were for the old looks)
    }
    return L;
  }
  // the looks of a new map's boxes worked out some at a time ahead of its first full rebuild (main.js layStatic)
  *looksWork(visible) {
    const L = this.looksNow(); let n = 0;
    for (const b of this.map.boxes) if (visible[b.id] && L.kind[b.id] === 255) { L.kind[b.id] = this.boxLook(b, L); if (!(++n % 256)) yield; }
  }
  // The static world as instance lists: buildings and other boxes sorted into 32 m cells (cullStatic draws the cells
  // in view, cullStaticShadow those under the shadow camera), sandbags, glass, props. Called on every change to what
  // stands (destruction, lamps): each box's instance is worked out once and kept (boxLooks), so a rebuild is copies,
  // the cell sort and the uploads.
  // The full rebuild: every static box's instance (looks worked out once, boxLooks), the pieces drawn over them (extra,
  // in groups: `groups` = how many items each of main.js's extra sources gave, in order), sorted into 32 m cells.
  // It also notes where each box's and each group's instances landed (this.slots), so patchStatic can change only
  // those after a destruction.
  // propsLater: the props in a turn of their own (propsNow, at the latest before the next picture)
  updateStatic(visible, extra = [], groups = null, propsLater = false) {
    const map = this.map, S = BOX_STRIDE, L = this.looksNow();
    const need = map.boxes.length + extra.length;
    if (!this.staticData || this.staticData.length < need * S) this.staticData = new Float32Array(Math.ceil(need * 1.1) * S);
    const data = this.staticData;
    let n = 0;
    const bags = this.bagData || (this.bagData = new Float32Array(this.staticBags.capacity * S));
    let nb = 0;
    const glass = this.glassData || (this.glassData = new Float32Array(this.glassSet.capacity * S));
    let ng = 0;
    const NB = map.boxes.length, sl = this.slots && this.slots.box.length === NB ? this.slots : (this.slots = {
      box: new Int32Array(NB), bagOff: new Int32Array(NB), bagLen: new Int32Array(NB), glass: new Int32Array(NB), propRef: new Uint8Array(NB), propsOn: new Map() });
    sl.box.fill(-1); sl.bagOff.fill(-1); sl.glass.fill(-1);   // (sl.box holds the input index until the sort, then the slot)
    const walls = this.bagWalls = [];   // the sandbag walls' boxes, in bagData order (cullStatic: bags near, the box far)
    this.staticVis = visible;
    const torn = fine(map); this.brokenAll(torn);
    if (torn) for (const b of map.buildings) if (map._walls?.get(b.id) && (map.craters.length || b.wallIds.some((id) => !visible[id]))) this.batter(b, false);   // (battered: setTorn has it)
    for (const b of map.boxes) {
      if (!visible[b.id]) continue;
      let k = L.kind[b.id];
      if (k === 1 && (Math.abs(L.inst[b.id * S + 12] - (b.min[0] + b.max[0]) / 2) > 1e-3 || Math.abs(L.inst[b.id * S + 14] - (b.min[2] + b.max[2]) / 2) > 1e-3 || Math.abs(L.inst[b.id * S + 13] - (b.min[1] + b.max[1]) / 2) > 1e-3)) k = 255;   // moved (map.moveBox)
      if (k === 255) k = L.kind[b.id] = this.boxLook(b, L);
      if (k === 0) continue;
      if (torn && b.kind === KIND.WALL && b.building >= 0) this.setTorn(L, b.id, visible);
      const src = k === 3 ? null : L.inst, o = b.id * S;
      if (k === 1) { for (let q = 0; q < S; q++) data[n * S + q] = src[o + q]; sl.box[b.id] = n; n++; }
      else if (k === 2) { const bg = L.bags.get(b.id), c = Math.min(bg.length / S, this.staticBags.capacity - nb); bags.set(c < bg.length / S ? bg.subarray(0, c * S) : bg, nb * S); sl.bagOff[b.id] = nb; sl.bagLen[b.id] = c; walls.push(b.id); nb += c; }
      else if (ng < this.glassSet.capacity) { for (let q = 0; q < S; q++) glass[ng * S + q] = L.inst[o + q]; sl.glass[b.id] = ng; ng++; }
    }
    this.stageMark?.('static.boxes');   // (main.js hands its profiler marks: the parts of a rebuild in BF.prof and telemetry)
    { const want = n + extra.length, cap = this.staticBoxes.capacity >= want ? want : Math.ceil(want * 1.1);   // (headroom, as the arrays here: a rebuild a few boxes bigger had reallocated all three buffers)
      this.reserveInstances(this.staticBoxes, cap);
      this.reserveInstances(this.staticBoxesView, cap);
      this.reserveInstances(this.staticShadowView, cap); }
    const nBox = n;
    for (const e of extra) { data.set(e, n * S); n++; }
    // sort into 32 m cells so the frustum test (cullStatic) is per cell and each visible cell is one contiguous copy
    { if (!this.sortedBuf || this.sortedBuf.length < n * S) this.sortedBuf = new Float32Array(Math.ceil(n * 1.1) * S);   // (kept: sorted into, not made anew per rebuild)
      if (!sl.perm || sl.perm.length < n) { sl.perm = new Int32Array(Math.ceil(n * 1.1)); sl.cellOf = new Int32Array(Math.ceil(n * 1.1)); }
      // largest first in each cell, by what each covers (a thin piece counts as thin): cullStatic takes only what's big
      // enough to see (sizeMeasure 'diameter': by bounding sphere, the cautious measure, to compare)
      this.cellMeasure = this.sizeMeasure === 'diameter' ? diameter : shownSize;
      const own = this.cellMeasure, tk = 1 / (TRIM_K[this.qualityName] || 1);
      this.trimMeasure = tk < 1 ? (d, o) => { const v = own(d, o); return v < TRIM_SIZE ? v * tk : v; } : own;
      const trim = this.trimMeasure, trimAt = nBox * S;
      const { sorted, cells } = buildSizedCells(data, n, S, 32, this.sortedBuf, sl.perm, tk < 1 ? (d, o) => (o < trimAt ? own : trim)(d, o) : own, this.parted ? partOf : null);
      this.staticSorted = sorted; this.staticChunks = cells;
      // where everything landed: each box's slot, each extra group's slots, and each slot's cell
      for (let id = 0; id < NB; id++) if (sl.box[id] >= 0) sl.box[id] = sl.perm[sl.box[id]];
      sl.src = null;
      if (groups && groups.reduce((a, c) => a + c, 0) === extra.length) {
        sl.src = []; let at = nBox;
        for (const c of groups) { sl.src.push(sl.perm.slice(at, at + c)); at += c; }
      }
      cells.forEach((c, ci) => sl.cellOf.fill(ci, c.off, c.off + c.n));
      sl.propRef.fill(0); sl.propsOn.clear();   // (the props that go with a box: their own collider's, or what they stand on)
      const goes = (p, id) => { if (!(id >= 0)) return; sl.propRef[id] = 1; const on = sl.propsOn.get(id); if (on) on.push(p); else sl.propsOn.set(id, [p]); };
      for (const p of map.props || []) { goes(p, p.boxId); if (p.support !== p.boxId) goes(p, p.support); }
      sl.L = L; sl.map = map; sl.n = n;
      if (!this.staticView || this.staticView.length < n * S) this.staticView = new Float32Array(Math.ceil(n * 1.1) * S); }
    this.stageMark?.('static.cells');
    this.bagCount = nb; this.staticDirtyCull = true;   // uploaded per frame by cullStatic
    this.shadowStaticDirty = true;
    this.uploadInstances(this.glassSet, glass, ng); this.glassCount = ng;
    this.stageMark?.('static.upload');
    if (propsLater) { this.propVis = visible; this.propsDue = true; } else this.writeProps(visible);
    this.stageMark?.('static.props');
    this.staticBoxes.count = n;   // (the full list isn't drawn: the views made from staticSorted are)
  }
  // After a destruction: only what changed, in place. `ids` are the boxes whose visibility changed, `srcs` the extra
  // groups that were worked out again ({ g, items }). A box that went is flattened in its slot (its basis zeroed,
  // its position kept: the vertex shader puts every corner on one point, so it draws nothing), one that came back is
  // copied in from its look; a group's new items take its old slots, the rest flattened. If an item extends beyond
  // its slot's culling sphere, refit that cell in place for both the camera and shadow culls. A new map, changed
  // looks, or geometry that needs more slots still requires a full rebuild.
  // `moved`: boxes moved bodily (map.moveBox: a shoved container): their look worked out again into the same slot, the
  // cell's sphere refitted if it now reaches past it.
  patchStatic(visible, ids, srcs, moved = []) {
    this.staticVis = visible;   // (a wall shot away: its far box goes too)
    const map = this.map, S = BOX_STRIDE, L = this.boxLooks, sl = this.slots, sorted = this.staticSorted, cells = this.staticChunks;
    const fail = (why) => { this.patchFail = why; return false; };   // (why it couldn't: main.js counts them for telemetry)
    if (!L || !sl || !sorted || sl.L !== L || sl.map !== map || L.map !== map) return fail('no slots');
    if (L.bagsOn !== (this.q.bags !== 0) || L.props !== Object.keys(this.propSets).length) return fail('looks changed');
    if (srcs.length && !sl.src) return fail('no source slots');
    const hide = (arr, s) => { const o = s * S; arr[o] = arr[o + 1] = arr[o + 2] = arr[o + 4] = arr[o + 5] = arr[o + 6] = arr[o + 8] = arr[o + 9] = arr[o + 10] = 0; };
    const props = [], refit = new Set(), markBox = (id, more = 0) => { const b = map.boxes[id], a = b.min, z = b.max; this.shadowMark((a[0] + z[0]) / 2, (a[1] + z[1]) / 2, (a[2] + z[2]) / 2, Math.hypot(z[0] - a[0], z[1] - a[1], z[2] - a[2]) / 2 + more); };
    for (const { g, items } of srcs) {
      const slots = sl.src[g];
      if (!slots || items.length > slots.length || this.parted && !this.matchSlots(slots, items)) return fail('source grew');
      for (let j = 0; j < slots.length; j++) {
        const cell = cells[sl.cellOf[slots[j]]];
        if (cell.refitted || (j < items.length && !cellContainsInstance(cell, items[j]))) refit.add(cell);
      }
    }
    if (fine(map)) for (const id of ids) for (const w of tearsOf(map, id)) {   // (the walls it stood against, and itself come back: torn or whole again)
      this.setTorn(L, w.id, visible); const s = sl.box[w.id]; if (s >= 0) sorted[s * S + 16] = L.inst[w.id * S + 16];
      this.brokenDue(w.b.id, visible[id] ? -1 : id);
    }
    if (fine(map)) { const hit = new Set(); for (const id of ids) { const k = map.boxes[id], b = k.building; if (b >= 0 && (k.kind === KIND.WALL || k.kind === KIND.ROOF || k.kind === KIND.SLAB)) { hit.add(b); this.brokenDue(b, visible[id] ? -1 : id); } } for (const b of hit) this.batter(map.buildings[b]); }
    for (const id of ids) {
      const on = !!visible[id], k = L.kind[id]; markBox(id, sl.propRef[id] ? 3 : 0.2);   // (and the props on it)
      if (k === 255) { if (on) return fail('unseen box back'); continue; }   // (never looked at: it wasn't in view at the last full rebuild)
      if (k === 1) {
        const s = sl.box[id];
        if (s < 0) { if (on) return fail('box back without slot'); continue; }
        if (on) { sorted.set(L.inst.subarray(id * S, id * S + S), s * S); cells[sl.cellOf[s]].reach = null; } else hide(sorted, s);
        const cell = cells[sl.cellOf[s]];
        if (cell.refitted) refit.add(cell);
      } else if (k === 2) {
        const off = sl.bagOff[id], len = sl.bagLen[id];
        if (off < 0) { if (on) return fail('sandbags back without slot'); continue; }
        if (on) this.bagData.set(L.bags.get(id).subarray(0, len * S), off * S); else for (let q = 0; q < len; q++) hide(this.bagData, off + q);
      } else if (k === 3) {
        const g = sl.glass[id];
        if (g < 0) { if (on) return fail('glass back without slot'); continue; }
        if (on) this.glassData.set(L.inst.subarray(id * S, id * S + S), g * S); else hide(this.glassData, g);
        this.glassPatched = true;
      }
      if (sl.propRef[id]) props.push(...sl.propsOn.get(id));
    }
    for (const { g, items } of srcs) {
      const slots = sl.src[g];
      for (let j = 0; j < slots.length; j++) {
        const s0 = slots[j] * S, it = items[j];
        if (!it || it.some((v, q) => q < 16 && v !== sorted[s0 + q])) { this.markInstance(sorted, s0); if (it) this.markInstance(it, 0); }
        if (j < items.length) { const cell = cells[sl.cellOf[slots[j]]]; if (!fitsSlot(cell, slots[j], items[j], 0, this.trimMeasure)) cell.sizes = null; cell.reach = null; sorted.set(items[j], slots[j] * S); }   // (bigger than its slot was sorted at: the cell is taken whole)
        else hide(sorted, slots[j]);
      }
    }
    for (const id of moved) {
      const was = L.kind[id], b = map.boxes[id];
      if (was === 255) { if (visible[id]) return fail('unseen box moved'); continue; }
      const k = L.kind[id] = this.boxLook(b, L);
      if (k !== was) return fail('moved box changed look');
      if (sl.propRef[id]) props.push(...sl.propsOn.get(id));
      markBox(id, 0.5); this.markInstance(L.inst, id * S);
      if (k !== 1) { if (k === 0) continue; return fail('moved sandbags or glass'); }
      const s = sl.box[id];
      if (s < 0) { if (visible[id]) return fail('moved box without slot'); continue; }
      const inst = L.inst.subarray(id * S, id * S + S), cell = cells[sl.cellOf[s]];
      if (visible[id]) { if (!fitsSlot(cell, s, inst, 0, this.cellMeasure)) cell.sizes = null; cell.reach = null; sorted.set(inst, s * S); }
      if (cell.refitted || !cellContainsInstance(cell, inst)) refit.add(cell);
    }
    for (const cell of refit) {
      refitCellBounds(cell, sorted, S);
      cell.refitted = true;   // refresh these bounds if the group shifts or shrinks again
    }
    this.stageMark?.('static.patch');
    this.staticDirtyCull = true;   // the views are copied from staticSorted again (the cached shadow map: the marks above)
    if (this.glassPatched) { this.uploadInstances(this.glassSet, this.glassData, this.glassCount); this.glassPatched = false; }
    this.propVis = visible;
    if (props.length) { const was = this.shadowStaticDirty; this.patchProps(props, false); this.shadowStaticDirty = was; }   // (their shadows: markBox)
    if (ids.length) this.updateIntact(visible);   // (a wall gone: its house's furniture shows from afar)
    this.stageMark?.('static.props');
    return true;
  }
  // Broken masonry (masonry.js: the houses in more detail). A wall block's torn sides ride in its colour's red (TORN)
  setTorn(L, id, visible) {
    const bld = this.map.buildings[this.map.boxes[id].building], w = bld && wallsOf(this.map, bld)?.byId.get(id); if (!w) return;
    const o = id * BOX_STRIDE + 16, r = L.inst[o]; L.inst[o] = r - Math.floor(r / TORN) * TORN + TORN * ((tornSides(w, visible) | (w.b.sort === 'works' ? BRICK : 0)) + BATTER * (w.bat || 0));
  }
  // a house's walls, battered by what's gone round them and the craters before it (scars.js): those that changed, into their slots
  batter(b, slots = true) {
    const L = this.boxLooks, sl = this.slots, vis = this.staticVis, W = this.map._walls?.get(b.id); if (!W || !vis) return;
    if (!batterWalls(this.map, b, W, vis, this.scarsOff ? [] : this.map.craters) || !slots || !L || !sl || sl.L !== L || sl.map !== this.map) return;
    for (const w of W) { if (L.kind[w.id] !== 1) continue; this.setTorn(L, w.id, vis); const s = sl.box[w.id]; if (s >= 0 && vis[w.id]) this.staticSorted[s * BOX_STRIDE + 16] = L.inst[w.id * BOX_STRIDE + 16]; }
    this.staticDirtyCull = true;
  }
  // What stands out from the tears and lies under them: a list a house, worked out again as its walls go, one house a frame, and once
  // more when what fell is down (RUBBLE_AFTER)
  brokenAll(on) {
    const B = this.broken = { map: this.map, by: new Map(), due: new Map(), gone: new Map() };
    if (on) for (const b of this.map.buildings) B.due.set(b.id, 0);
  }
  // What's in the rooms (rooms.js): a list a house, made as the eye comes near it, one a frame, and again as a block of it goes
  roomsNear(cp) {
    const map = this.map, out = this.roomOut ||= []; out.length = 0; if (!fine(map) || !this.staticVis || !map.buildings) return out;
    const C = this.roomBits?.map === map ? this.roomBits : (this.roomBits = { map, by: new Map(), at: map.buildings.map((b) => { const f = b.fr === undefined ? null : map.frames[b.fr], X = (b.x0 + b.x1) / 2, Z = (b.z0 + b.z1) / 2; return [f ? f.ox + f.c * X - f.s * Z : X, f ? f.oz + f.s * X + f.c * Z : Z, Math.hypot(b.x1 - b.x0, b.z1 - b.z0) / 2]; }) });
    const far = this.q.lean ? 8 : this.qualityName === 'low' ? 12 : ROOM_DIST; let made = false; this.roomsLeft = false;
    map.buildings.forEach((b, i) => {
      const a = C.at[i], d = Math.hypot(a[0] - cp[0], a[1] - cp[2]) - a[2]; if (d > far) return;
      let l = C.by.get(b.id);
      if (l === undefined) { if (made) { this.roomsLeft = true; return; } made = true; const D = roomBits(map, b, this.staticVis, (map.props || []).filter((p) => this.propBuilding(p) === i)); C.by.set(b.id, l = D ? boxList(D) : null); }
      if (l) out.push(l);
    });
    return out;
  }
  brokenDue(bid, id) { this.roomBits?.by.delete(bid); const B = this.broken; if (!B || B.map !== this.map) return; B.due.set(bid, 0); if (id >= 0) B.gone.set(id, performance.now()); }
  updateBroken() {
    const B = this.broken; if (!B || B.map !== this.map || !B.due.size) return;
    const now = performance.now(); let left = 2;
    for (const [bid, at] of B.due) {
      if (at > now) continue;
      B.due.delete(bid);
      const b = this.map.buildings.find((q) => q.id === bid); let wait = 0;
      const data = brokenOf(this.map, b, this.staticVis, (id) => { const t = B.gone.get(id); if (t === undefined) return false; if (now - t < RUBBLE_AFTER) { wait = Math.max(wait, t + RUBBLE_AFTER + 20); return true; } B.gone.delete(id); return false; });
      if (wait) B.due.set(bid, wait);
      if (!data) { if (B.by.delete(bid)) this.staticDirtyCull = true; continue; }
      B.by.set(bid, boxList(data));
      this.staticDirtyCull = true;
      if (--left === 0 && wait) break;
      if (left <= 0) break;
    }
  }
  // The battle's marks kept up with the map's craters (scars.js): the ground between them, the trees round them, the houses before them, what
  // they threw about. From map.craters itself, so a round begun again, a late joiner's and a picture made anew after a lost context come right
  // by themselves
  updateScars() {
    const map = this.map, C = map.craters; if (!C || this.scarsOff) return;
    let K = this.scars; const now = performance.now();
    if (!K || K.map !== map || K.n > C.length) {
      const had = K && K.map === map; K = this.scars = new ScarBits(map);
      for (const t of map.trees) { if (t.torn) { t.torn = 0; this.treeTouched(t); } if (t.fallTarget) K.stump(t, true); }
      if (had) { for (const b of map.buildings) this.batter(b); this.staticDirtyCull = true; }
    }
    if (C.length > K.n && K.seen.at(-1)?.[0] !== C.length) K.seen.push([C.length, now + BITS_AFTER]);
    let to = K.n; while (K.seen.length && K.seen[0][1] <= now) to = Math.min(C.length, K.seen.shift()[0]);
    if (to > K.n) {
      const from = K.n; K.n = to;
      for (let i = from; i < to; i++) {
        const [x, z, r] = C[i]; K.field.add(x, z, r); K.crater(i);
        for (const t of map.trees) { const v = tornBy(t, x, z, r); if (v > 0.02) { t.torn = Math.min(TORN_MOST, (t.torn || 0) + v); this.treeTouched(t); } }
      }
      if (fine(map)) for (const b of map.buildings) { const bx = b.fr === undefined ? null : map.frames[b.fr], X = (b.x0 + b.x1) / 2, Z = (b.z0 + b.z1) / 2, x = bx ? bx.ox + bx.c * X - bx.s * Z : X, z = bx ? bx.oz + bx.s * X + bx.c * Z : Z, R = Math.hypot(b.x1 - b.x0, b.z1 - b.z0) / 2 + 9; for (let i = from; i < to; i++) if ((C[i][0] - x) ** 2 + (C[i][1] - z) ** 2 < R * R) { this.batter(b); break; } }
      this.staticDirtyCull = true;
    }
    if (K.field.due.size && !this.splatCount) K.field.lay((x, z, b) => this.splat(x, z, 2.9, 2.9, 0, 0, 0, b * 0.95));
    if (K.work(this.camPos, now, 2)) this.staticDirtyCull = true;
  }
  cullBroken(cp, pxk, minPx) {
    const B = this.broken, set = this.brokenView ||= { ...this.makeBoxSet(256), max: Infinity }; this.brokenN = 0;
    if (!this.skip?.broken) { if (B && B.map === this.map) this.takeLists(B.by.values(), BROKEN_DIST, cp, pxk, minPx); if (!this.skip?.scars) this.takeLists(this.scars?.near(cp) || [], BITS_DIST, cp, pxk, minPx); if (!this.skip?.roomBits) this.takeLists(this.roomsNear(cp), ROOM_DIST, cp, pxk, minPx); }
    if (this.brokenN) this.uploadInstances(set, this.brokenOut, this.brokenN); else set.count = 0;
  }
  // (what's near enough, in view and big enough to see of some lists of boxes ({ data, n, size, x, y, z, r }), onto brokenOut)
  takeLists(lists, far, cp, pxk, minPx) {
    const S = BOX_STRIDE; let k = this.brokenN;
    for (const h of lists) {
      const near = Math.max(0, Math.hypot(h.x - cp[0], h.y - cp[1], h.z - cp[2]) - h.r);
      if (near > far || !this.sphereVisible(h.x, h.y, h.z, h.r)) continue;
      if (!this.brokenOut || this.brokenOut.length < (k + h.n) * S) { const was = this.brokenOut; this.brokenOut = new Float32Array(Math.ceil((k + h.n) * 1.3) * S); if (was) this.brokenOut.set(was.subarray(0, k * S)); }
      const out = this.brokenOut, d = h.data;
      for (let i = 0; i < h.n; i++) {
        const o = i * S, dist = Math.hypot(d[o + 12] - cp[0], d[o + 13] - cp[1], d[o + 14] - cp[2]);
        if (dist > far || (pxk && h.size[i] * pxk < minPx * 1.6 * dist)) continue;
        copy20(out, k * S, d, o); k++;
      }
    }
    this.brokenN = k;
  }
  // A group's slots put in such an order that each of its items comes to one among the cells of the program that draws it (parted: a cell
  // is one program's alone); false where there's none left
  matchSlots(slots, items) {
    const cells = this.staticChunks, of = this.slots.cellOf;
    for (let j = 0; j < items.length; j++) {
      const kind = partOf(items[j], 0); let q = j;
      while (q < slots.length && cells[of[slots[q]]].kind !== kind) q++;
      if (q === slots.length) return false;
      if (q !== j) { const s = slots[q]; slots.copyWithin(j + 1, j, q); slots[j] = s; }   // (the others in their order still)
    }
    return true;
  }
  // A box's look, once: 0 drawn elsewhere (or not at all), 1 a box instance in L.inst, 2 sandbags (L.bags), 3 glass
  boxLook(b, L) {
    const S = BOX_STRIDE, m = this.lookM || (this.lookM = mat4.create()), map = this.map;
    const f = b.fr === undefined ? null : map.frames[b.fr], lo = f ? b.lmin : b.min, hi = f ? b.lmax : b.max;   // a turned building's box: its own box, turned (shared/frames.js)
    const put = (r, g, bl, mat) => {   // (as a plain box of one colour)
      mat4.compose(m, (lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2, 0, 0, 0, hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]);
      if (f) matrixToWorld(m, f);
      L.inst.set(m, b.id * S); L.inst.set([r, g, bl, mat + (f ? turnCode(f) : 0)], b.id * S + 16);
    };
    if (b.kind === KIND.GLASS) {
      put(0.55, 0.62, 0.6, MAT.WINDOW);
      return 3;
    }
    if (b.ghost || b.stair || isRubble(b) || b.sign || b.kind === KIND.DOOR || b.kind === KIND.TRUNK || (b.kind === KIND.POLE && !b.prop) || (b.prop && this.propSets[b.prop]) || b.kind === KIND.BRIDGE || b.railDeck || b.ramp) return 0;   // (a ramp: the outlook's stair, drawn by drawStair in main.js; railDeck: the railway's deck slabs, drawn along the line by drawTrack) trees, lamps, poles, props, signposts' post colliders, bridges (decks, rails, trestle piers): drawn elsewhere
    if (b.kind === KIND.SANDBAG && L.bagsOn) {   // low preset: plain boxes
      const tmp = this.bagTmp || (this.bagTmp = new Float32Array(this.staticBags.capacity * S));
      const c = this.writeBags(b, tmp, 0, m);
      L.bags.set(b.id, tmp.slice(0, c * S));
      // and its plain box, for far off (cullStatic, BAG_FAR)
      put(0.56, 0.5, 0.35, MAT.SANDBAG);
      return 2;
    }
    const data = L.inst, n = b.id;
    {
      const sx = hi[0] - lo[0], sy = hi[1] - lo[1], sz = hi[2] - lo[2];
      mat4.compose(m, (lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2, 0, 0, 0, sx, sy, sz);
      if (f) matrixToWorld(m, f);
      data.set(m, n * BOX_STRIDE);
      const o = n * BOX_STRIDE + 16;
      const bld = b.building >= 0 ? map.buildings[b.building] : null;
      if (b.kind === KIND.WALL && bld && !b.chimney) data[n * BOX_STRIDE + 11] = ((bld.cond ?? 1) + 1) * 1000 + bld.y0 + (bld.barn || bld.station ? 100000 : 0);   // condition + floor height for the wall shader (+100000: board cladding - barns, the cable car stations)
      if (b.kind === KIND.ROOF && bld) data[n * BOX_STRIDE + 11] = bld.cond ?? 1;
      if (b.chimney) data.set(b.cap ? [0.5, 0.48, 0.44, MAT.CONCRETE] : [0.5, 0.25, 0.16, MAT.STONE], o);   // brick stack, cast cap
      else if (b.kind === KIND.WALL && b.surface === 'fort') data.set([0.62, 0.48, 0.33, MAT.ADOBE], o);   // the fort's adobe
      else if (b.surface && BASE_LOOK[b.surface]) { const L = BASE_LOOK[b.surface]; data.set(L, o); if (L[3] === MAT.PAINT) data[n * BOX_STRIDE + 11] = 0.35; else if (b.garden !== undefined) data[n * BOX_STRIDE + 11] = 0.25; }   // a strike round's base (shared/gen/base.js)
      else if (b.machine) { data.set([0.13, 0.19, 0.16, MAT.PAINT], o); data[n * BOX_STRIDE + 11] = 0.5; }   // a workshop's (kinds.js)
      else if (b.kind === KIND.FLOOR && b.surface === 'stone') data.set([0.42, 0.4, 0.37, MAT.STONE], o);   // an inn's carriageway
      else if (b.kind === KIND.WALL && bld && fine(map)) { const C = L.walls ||= new Map(); let c = C.get(bld.id); if (!c) C.set(bld.id, c = bare(bld, wallColour(bld, true, map.biome))); data.set(c, o); data[o + 3] = MAT.PLASTER; wallsOf(map, bld); }   // (a house in more detail: masonry.js)
      else if (b.kind === KIND.WALL) { const c = b.color || [0.75, 0.72, 0.66]; const l = (c[0] + c[1] + c[2]) / 3; data[o] = (c[0] * 0.6 + l * 0.4) * 0.8; data[o + 1] = (c[1] * 0.6 + l * 0.4) * 0.78; data[o + 2] = (c[2] * 0.6 + l * 0.4) * 0.74; data[o + 3] = MAT.PLASTER; }
      else if (b.kind === KIND.LANDMARK) {
        const material = { brick: [0.55, 0.27, 0.17, MAT.STONE], pale: [0.82, 0.78, 0.63, MAT.CONCRETE], metal: [0.2, 0.21, 0.21, MAT.METAL], pylon: [0.7, 0.48, 0.08, MAT.METAL], bull: [0.5, 0.09, 0.07, MAT.METAL], derrick: [0.5, 0.16, 0.08, MAT.METAL], pipe: [0.36, 0.34, 0.3, MAT.METAL], tank: [0.7, 0.68, 0.62, MAT.METAL], fort: [0.56, 0.44, 0.31, MAT.STONE], fortstep: [0.6, 0.48, 0.34, MAT.STONE], post: [0.27, 0.2, 0.14, MAT.TIMBER] };   // post: a jetty's piles and bollards   // fort: the ruined fortress's rubble and steps   // derrick / pipe: the oil field's   // pylon / bull: the cable car's painted steel
        data.set(material[b.surface] || [0.49, 0.47, 0.42, MAT.CONCRETE], o);
      }
      else if (b.prop && PROP_LOOK[b.prop]) { const look = PROP_LOOK[b.prop]; data.set([...look.cols[0], look.mat], o); }
      else if (b.kind === KIND.ROOF) { if (this.biomePal().sand) data.set([0.56, 0.45, 0.33, MAT.CONCRETE], o); else { data[o] = 0.38; data[o + 1] = 0.2; data[o + 2] = 0.15; data[o + 3] = MAT.ROOF; } }   // (the desert's flat roofs: packed earth and lime)
      else if (b.kind === KIND.CRATE) { data[o] = 0.5; data[o + 1] = 0.36; data[o + 2] = 0.2; data[o + 3] = MAT.WOOD; }
      else if (b.kind === KIND.BRIDGE) { data[o] = 0.3; data[o + 1] = 0.22; data[o + 2] = 0.15; data[o + 3] = MAT.TIMBER; }   // pier
      else if (b.kind === KIND.AMMO) { data[o] = 0.21; data[o + 1] = 0.24; data[o + 2] = 0.15; data[o + 3] = MAT.AMMO; }
      else if (b.kind === KIND.SLAB || (b.kind === KIND.FLOOR && b.min[1] > bld?.y0)) { data[o] = 0.34; data[o + 1] = 0.25; data[o + 2] = 0.16; data[o + 3] = MAT.FLOOR; data[n * BOX_STRIDE + 11] = 2; }   // upper floor & stairs: timber
      else if (b.kind === KIND.FLOOR) { const tiles = bld?.tiles ?? (!bld?.barn && (b.building * 7919 % 3) === 0); data[o] = tiles ? 0.46 : 0.36; data[o + 1] = tiles ? 0.34 : 0.27; data[o + 2] = tiles ? 0.24 : 0.18; data[o + 3] = MAT.FLOOR; data[n * BOX_STRIDE + 11] = tiles ? 1 : 0; }
      else { data[o] = 0.56; data[o + 1] = 0.5; data[o + 2] = 0.35; data[o + 3] = MAT.SANDBAG; }
      if (f) data[o + 3] += turnCode(f);   // (its patterns along its own walls: BOX_FS)
    }
    return 1;
  }

  // world props -> per-mesh instance lists (also called on its own when furniture gets nudged)
  // The house a prop stands in (its index in map.buildings), or -1: worked out once per prop (props carry no link to
  // their house; a turned house is tested in its own frame)
  buildingAt(x, y, z) {
    const bs = this.map.buildings || [];
    for (let i = 0; i < bs.length; i++) {
      const b = bs[i];
      let lx = x, lz = z;
      if (b.fr !== undefined) { const f = this.map.frames[b.fr]; lx = toLocalX(f, x, z); lz = toLocalZ(f, x, z); }
      if (lx > b.x0 + 0.15 && lx < b.x1 - 0.15 && lz > b.z0 + 0.15 && lz < b.z1 - 0.15 && y > b.y0 - 0.6) return i;
    }
    return -1;
  }
  propBuilding(p) {
    const C = this.propBld && this.propBld.map === this.map ? this.propBld : (this.propBld = { map: this.map, of: new WeakMap() });
    let v = C.of.get(p);
    if (v === undefined) { v = this.buildingAt(p.x, p.y, p.z); C.of.set(p, v); }
    return v;
  }
  // whether a prop is there to be drawn: not once its collider is gone (unless it was knocked over) or what it stood on
  propStands(p, visible) { return !(p.dress && this.map.fine === false) && !((p.boxId >= 0 && !visible[p.boxId] && p.fallYaw === undefined) || (p.support >= 0 && !visible[p.support])); }
  writeProps(visible) {
    this.propsDue = false;
    const m = this.propM || (this.propM = mat4.create());
    this.propVis = visible;
    const slots = this.propSlots || (this.propSlots = new Map());   // each prop's instances: [set's name, n, col, mat, ...] (patchProps)
    slots.clear();
    for (const set of Object.values(this.propSets)) set.n = 0;
    for (const p of this.map.props || []) {
      if (!this.propStands(p, visible)) continue;
      const look = PROP_LOOK[p.t]; if (!look) continue;
      this.propMatrix(p, m);
      if (p.h === undefined) p.h = propSeed(p);   // fixed per prop, even if it is moved
      const h = p.h, bi = this.propBuilding(p), sl = [];
      this.writePropSlot(p, look, m, p.t, look.cols[Math.floor(h * look.cols.length)], look.mat, bi, sl);
      for (const [name, col, mat] of look.with || []) this.writePropSlot(p, look, m, name, col, mat, bi, sl);
      if (sl.length) slots.set(p, sl);
    }
    this.updateIntact(visible);
    this.staticDirtyCull = true;   // uploaded per frame by cullStatic
    for (const set of Object.values(this.propSets)) this.uploadInstances(set.all, set.data, set.n);
    this.shadowStaticDirty = true;
  }
  // where a prop is drawn: knocked over, toppling or standing
  propMatrix(p, m) {
    if (p.fallYaw !== undefined) {   // knocked over in some direction (signs hit by vehicles): tilt about the base along fallYaw
      const A = this.propA || (this.propA = mat4.create()), B = this.propB || (this.propB = mat4.create());
      mat4.compose(A, p.x, p.y, p.z, p.fallYaw, p.tilt || 0, 0, 1, 1, 1);
      mat4.compose(B, 0, 0, 0, p.yaw - p.fallYaw, 0, 0, p.s, p.s, p.s);
      mat4.multiply(m, A, B);
    } else if (p.tilt) {   // toppling forward about the front bottom edge (local z = -pv), e.g. a shelf that lost its wall
      const pv = p.pivot || 0.18, oy = -pv * Math.sin(p.tilt), oz = -pv + pv * Math.cos(p.tilt);
      mat4.compose(m, p.x + Math.sin(p.yaw) * oz, p.y + oy, p.z + Math.cos(p.yaw) * oz, p.yaw, p.tilt, 0, p.s, p.s, p.s);
    } else {
      const lie = this.propLie(p);
      mat4.compose(m, p.x, p.y, p.z, p.yaw, lie && !lie.shear ? -Math.atan(lie.z) : 0, lie && !lie.shear ? Math.atan(lie.x) : 0, p.s, p.s, p.s);
      if (lie?.shear) { m[1] += lie.x * p.s; m[9] += lie.z * p.s; }   // (posts upright, rails and coils along the ground)
    }
    return m;
  }
  // how a prop that lies along the ground follows its slope (LIES): the rise per metre along its own x and z, from the
  // ground as it was the first time it's drawn. Everything had stood level, so on a slope a fence panel's or a wire
  // coil's one end hung in the air and the other was in the ground. Look only: colliders and rails stay as they are
  propLie(p) {
    if (p.lie !== undefined) return p.lie;
    const L = LIES[p.t], M = this.map;
    if (!L || !M?.heightAt) return (p.lie = null);
    const c = Math.cos(p.yaw), s = Math.sin(p.yaw), k = (x, z) => { const h = M.heightAt(p.x + x, p.z + z) - M.heightAt(p.x - x, p.z - z); return Math.max(-0.6, Math.min(0.6, h / (2 * Math.hypot(x, z)))); };
    return (p.lie = { x: L.x ? k(c * L.x, -s * L.x) : 0, z: L.z ? k(s * L.z, c * L.z) : 0, shear: !!L.shear });
  }
  // one of a prop's instances (its own mesh, or one it comes `with`) into its set; at slot n when patching, else the
  // next (sl: the slots it took, kept for patchProps)
  writePropSlot(p, look, m, name, col, mat, bi, sl, at = -1, setAt = null) {
    const set = setAt || this.propSets[name]; if (!set) return;
    const n = at >= 0 ? at : set.n;
    if (n >= set.capacity) return;
    (set.bld ||= new Int16Array(set.capacity))[n] = bi;   // (its house, for culling the furniture from far outside)
    const o = n * BOX_STRIDE, h = p.h; set.data.set(m, o);
    (set.sc && set.sc.length === set.capacity ? set.sc : (set.sc = new Float32Array(set.capacity)))[n] = Math.hypot(m[0], m[1], m[2]);   // (its scale, for cullStatic)
    const k = 0.85 + h * 0.3;
    if (mat === 24) set.data[o + 11] = h;   // per-instance seed for the container's markings (vInfo)
    else if (mat === 0) set.data[o + 11] = 1000 + p.y;   // plaster (the lighthouse, the chapel): a kept-up wall whose floor is the prop's foot (vInfo, as BOX_FS reads a building's)
    else if (p.t === 'barrel') set.data[o + 11] = isFuel(p) ? FUEL_INFO + (p.char || 0) : 0;
    else if (mat === 26) set.data[o + 11] = Math.min(1, (look.wear ?? 0.3) * (0.7 + h * 0.6));   // painted steel's wear (vInfo), a little different per prop
    set.data[o + 16] = col[0] * k; set.data[o + 17] = col[1] * k; set.data[o + 18] = col[2] * k; set.data[o + 19] = mat;
    if (at < 0) { set.n++; sl?.push(name, n, col, mat); }
  }
  // Props that only moved (furniture bumped, a sign or shelf falling, a container skidding): their instances written
  // again where they are, the sets they're in uploaded, nothing else. A full writeProps - every prop on the map, the
  // cached shadow map re-cast - had run every frame any of them moved (~0.5 ms on an M1, several times a second with
  // soldiers walking through furnished houses). shadow: their part of the cached shadow map too. Falls back to writeProps for
  // a prop it has no slots for (hidden at the last full write). One that's gone is flattened where it is, and written again if it
  // comes back: a wall falling with a lamp on it had every prop on the map written again, in the frame of the blast
  patchProps(list, shadow = true) {
    if (!list.length || this.propsDue) return;   // (all of them are written before the next picture: the sets may have been made anew, empty, meanwhile)
    const slots = this.propSlots, m = this.propM;
    if (!slots || !m || !this.propVis) return this.refreshProps();
    const touched = this.propTouched || (this.propTouched = new Set());
    touched.clear();
    for (const p of list) {
      const sl = slots.get(p), look = PROP_LOOK[p.t];
      if (!look) continue;   // (drawn elsewhere, or not at all)
      const stands = this.propStands(p, this.propVis);
      if (!sl) { if (stands) return this.refreshProps(); continue; }
      if (stands) this.propMatrix(p, m);
      for (let i = 0; i < sl.length; i += 4) {
        const set = this.propSets[sl[i]], n = sl[i + 1];
        if (!set || n >= set.n) return this.refreshProps();   // (the sets made again since: installMeshes)
        const R = shadow ? (this.meshRadius[sl[i]] || 1) * 1.05 : 0; if (shadow) this.markInstance(set.data, n * BOX_STRIDE, R);   // (where it was, and where it is)
        if (!stands) { const o = n * BOX_STRIDE; for (let q = 0; q < 11; q++) if (q % 4 < 3) set.data[o + q] = 0; if (set.sc) set.sc[n] = 0; touched.add(set); continue; }
        this.writePropSlot(p, look, m, null, sl[i + 2], sl[i + 3], set.bld[n], null, n, set); touched.add(set); if (shadow) this.markInstance(set.data, n * BOX_STRIDE, R);
      }
    }
    for (const set of touched) this.uploadInstances(set.all, set.data, set.n);
    this.staticDirtyCull = true;
  }

  // which houses stand whole: a ruin, or a house with a wall shot away, shows its rooms from anywhere
  updateIntact(visible) {
    const bs = this.map.buildings || [], intact = this.bldIntact && this.bldIntact.length === bs.length ? this.bldIntact : (this.bldIntact = new Uint8Array(bs.length));
    bs.forEach((b, i) => { intact[i] = b.cond !== 2 && !b.collapsed && (b.wallIds || []).every((id) => visible[id]) ? 1 : 0; });
  }

  // Per-frame culling of the static instance lists (bags, props) for the main pass: kept only inside the view
  // frustum and draw distance. Bags switch to a low-poly pillow beyond BAG_NEAR. Shadows come from the cached static
  // shadow map, which draws the full lists.
  // Whether a sphere can cast into the parts of the cached shadow map being drawn (castParts: [x, y, half width, half
  // height] each, in the light's view)
  castsNow(x, y, z, r) {
    const lv = this.lightView, u = lv[0] * x + lv[4] * y + lv[8] * z + lv[12], v = lv[1] * x + lv[5] * y + lv[9] * z + lv[13];
    for (const q of this.castParts) if (Math.abs(u - q[0]) < q[2] + r && Math.abs(v - q[1]) < q[3] + r) return true;
    return false;
  }
  // Something that stands still changed within r m of (x, y, z) - came, went or moved: that part of the cached shadow
  // map is drawn again (shadowStill), nothing if it lies outside it (the light sees a sphere as a disc). Kept as a few
  // rectangles in the light's view [x0, y0, x1, y1], those that touch joined. now: this frame, not with the next batch
  shadowMark(x, y, z, r, now = false) {
    const q = this.shadowRect, lv = this.lightView;
    if (this.shadowStaticDirty || !q) return;   // (all of it is drawn again anyway)
    const u = lv[0] * x + lv[4] * y + lv[8] * z + lv[12], v = lv[1] * x + lv[5] * y + lv[9] * z + lv[13], R = q[2], M = this.shadowMarks;
    let x0 = Math.max(u - r, q[0] - R), y0 = Math.max(v - r, q[1] - R), x1 = Math.min(u + r, q[0] + R), y1 = Math.min(v + r, q[1] + R);
    if (!(x1 > x0 && y1 > y0)) return;
    if (now) this.shadowNow = true;
    for (let i = 0; i < M.length; i++) {
      const m = M[i];
      if (M.length < MARKS_MOST && (m[0] > x1 || m[2] < x0 || m[1] > y1 || m[3] < y0)) continue;
      x0 = Math.min(x0, m[0]); y0 = Math.min(y0, m[1]); x1 = Math.max(x1, m[2]); y1 = Math.max(y1, m[3]);
      M.splice(i, 1); i = -1;   // (joined: it may touch another now)
    }
    M.push([x0, y0, x1, y1]);
  }
  markInstance(d, o, R = 0.87) {
    const s = Math.sqrt(Math.max(d[o] ** 2 + d[o + 1] ** 2 + d[o + 2] ** 2, d[o + 4] ** 2 + d[o + 5] ** 2 + d[o + 6] ** 2, d[o + 8] ** 2 + d[o + 9] ** 2 + d[o + 10] ** 2));
    if (s > 0) this.shadowMark(d[o + 12], d[o + 13], d[o + 14], s * R);
  }
  // The cached shadow map drawn again: all of it, or the parts these rectangles in the light's view cover. Only the
  // parts are cleared; what casts into any of them is picked and drawn once, over the rest as well, where it puts the
  // depth that's there already
  castStill(parts = null) {
    const gl = this.gl, P = this.programs, N = this.shadowSize, [lx, ly, R] = this.shadowRect, k = N / (2 * R), C = this.castParts = [];
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowStaticFbo);
    if (!parts) { C.push([lx, ly, R, R]); gl.clear(gl.DEPTH_BUFFER_BIT); }
    else {
      gl.enable(gl.SCISSOR_TEST);
      for (const q of parts) {   // (out to whole texels, and one more)
        const x0 = Math.max(0, Math.floor((q[0] - lx + R) * k - 1)), y0 = Math.max(0, Math.floor((q[1] - ly + R) * k - 1)), x1 = Math.min(N, Math.ceil((q[2] - lx + R) * k + 1)), y1 = Math.min(N, Math.ceil((q[3] - ly + R) * k + 1));
        if (x1 <= x0 || y1 <= y0) continue;
        gl.scissor(x0, y0, x1 - x0, y1 - y0); gl.clear(gl.DEPTH_BUFFER_BIT);
        C.push([lx - R + (x0 + x1) / 2 / k, ly - R + (y0 + y1) / 2 / k, (x1 - x0) / 2 / k, (y1 - y0) / 2 / k]);
      }
      gl.disable(gl.SCISSOR_TEST);
      if (!C.length) return;
    }
    P.terrainD.use().m4('uViewProj', this.lightVP); this.bindHeightF(P.terrainD);
    gl.bindVertexArray(this.terrain.vaoFull); this.drawTerrainChunks(null, undefined, this._castsNow ||= (c) => this.castsNow(c.x, c.y, c.z, c.r));
    P.boxD.use().m4('uViewProj', this.lightVP);
    this.cullStaticShadow();
    this.drawBoxes(P.boxD, this.staticShadowView);
    this.drawBoxes(P.boxD, this.staticBagsCast);
    this.crags?.cast(this.lightVP); this.mud?.cast(this.lightVP);
    for (const name in this.propSets) { const set = this.propSets[name]; if (set.sh && !NO_SHADOW.has(name)) this.drawBoxes(P.boxD, set.sh); }
    this.drawShapesLow(P.boxD, this.stillShapes);
    if (this.q.lean && !this.skip?.leanTrees) {   // (the trees too, as they stand without wind: redrawn a part at a time, two different sways would meet at a seam)
      gl.disable(gl.CULL_FACE); this.cullFoliage('still', lx, ly, R);
      P.treeD.use().m4('uViewProj', this.lightVP).f('uTime', 0).v4('uWind', CALM).f('uWet', this.E.wet).f('uCut', 0.5);
      gl.uniform4fv(P.treeD.u('uBenders[0]'), CALM16);
      this.drawFoliage(P.treeD, true); gl.enable(gl.CULL_FACE);
    }
  }
  // The cached shadow map slid by whole texels (the shadow camera moved, the light didn't): what's still in it copied to
  // where it lies now; the strips that came in are put on `parts`. It's centred 35 m ahead of the eye, so just turning
  // moved it, 6-10 times a second, each a redraw of the ground, every building, prop and still thing in it
  slideStill(dx, dy, parts) {
    const gl = this.gl, N = this.shadowSize, [lx, ly, R] = this.shadowRect, t = 2 * R / N;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.shadowStaticFbo); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.shadowSpareFbo);
    const x0 = Math.max(0, -dx), x1 = Math.min(N, N - dx), y0 = Math.max(0, -dy), y1 = Math.min(N, N - dy);
    gl.blitFramebuffer(x0 + dx, y0 + dy, x1 + dx, y1 + dy, x0, y0, x1, y1, gl.DEPTH_BUFFER_BIT, gl.NEAREST);
    [this.shadowStaticTex, this.shadowSpareTex] = [this.shadowSpareTex, this.shadowStaticTex]; [this.shadowStaticFbo, this.shadowSpareFbo] = [this.shadowSpareFbo, this.shadowStaticFbo];
    if (dx) parts.push(dx > 0 ? [lx + R - dx * t, ly - R, lx + R, ly + R] : [lx - R, ly - R, lx - R - dx * t, ly + R]);
    if (dy) parts.push(dy > 0 ? [lx - R, ly + R - dy * t, lx + R, ly + R] : [lx - R, ly - R, lx + R, ly - R - dy * t]);
  }
  // The cached shadow map kept up, once a shadow pass: slid with its camera, drawn again where something changed (marks:
  // at most every 0.15 s, relieved twice a second - in a busy fight that's otherwise most frames), or all of it - the
  // light moved on (at once), or something changed that isn't marked (shadowStaticDirty: likewise batched)
  shadowStill(sk) {
    const M = this.shadowMarks, S = this.shadowSlide, wait = (this.relief || 0) < 5 ? 0.15 : 0.5, N = this.shadowSize, R = this.shadowRect[2], now = this.time;
    if (sk.recast || sk.shadowSlide && (S[0] || S[1] || M.length)) this.shadowStaticDirty = this.shadowMoved = true;   // (BF.bench 'recast': all of it every frame; 'shadowSlide': whenever anything of it changes, as it was)
    const due = M.length > 0 && (this.shadowNow || now - (this.shadowPartAt ?? -1) > wait), dx = S[0], dy = S[1];
    let area = Math.abs(dx) / N + Math.abs(dy) / N;   // (the share of it to draw again)
    if (due) for (const m of M) area += (m[2] - m[0]) * (m[3] - m[1]) / (4 * R * R);
    if (this.shadowStaticDirty && (this.shadowMoved || now - (this.shadowStaticAt ?? -1) > wait) || area > 0.6) {
      this.shadowStaticDirty = this.shadowMoved = this.shadowNow = false; this.shadowStaticAt = this.shadowPartAt = now; M.length = S[0] = S[1] = 0;
      this.stats.shadowStatic = (this.stats.shadowStatic || 0) + 1;
      this.pmark('shadowStatic'); this.castStill();
      return;
    }
    if (!area) return;
    this.stats.shadowParts = (this.stats.shadowParts || 0) + 1; this.pmark('shadowPart');
    const parts = due ? M.splice(0) : [];
    if (due) { this.shadowNow = false; this.shadowPartAt = now; }
    if (dx || dy) { S[0] = S[1] = 0; this.slideStill(dx, dy, parts); }
    this.castStill(parts);
  }
  // The cached shadow map's casters: only the 32 m cells and props the shadow camera covers (tested in light space,
  // where its box is exact), not the whole map. Redrawn whenever that camera moves or the sun turns, so on a phone the
  // whole-map version (over a million triangles, half of them ferns) was a long frame every second or so.
  cullStaticShadow() {
    const S = BOX_STRIDE, inside = (x, y, z, r) => this.castsNow(x, y, z, r);
    if (this.staticChunks) {
      const src = this.staticSorted;
      if (!this.staticShadowData || this.staticShadowData.length < src.length) this.staticShadowData = new Float32Array(src.length);   // (the static list can grow after the first frame)
      const lim = this.skip?.thinCast ? 0 : (THIN_CAST * 2 * this.shadowRect[2] / this.shadowSize) ** 2;
      this.uploadInstances(this.staticShadowView, this.staticShadowData, castCells(this.staticChunks, src, this.staticShadowData, S, this.lightView, this.castParts, lim));
    }
    if (this.bagCount) {   // (the sandbags: every one on the map had gone in, up to 4,000)
      const src = this.bagData, out = this.bagCast || (this.bagCast = new Float32Array(src.length));
      let k = 0;
      for (let o = 0, e = this.bagCount * S; o < e; o += S) if (inside(src[o + 12], src[o + 13], src[o + 14], 0.6)) { copy20(out, k * S, src, o); k++; }
      this.uploadInstances(this.staticBagsCast, out, k);
    } else this.staticBagsCast.count = 0;
    const cp = this.camPos, camB = this.buildingAt(cp[0], cp[1], cp[2]), intact = this.bldIntact;
    for (const [name, set] of Object.entries(this.propSets)) {
      if (NO_SHADOW.has(name) || !set.n) continue;
      if (!set.sh) set.sh = this.makeBoxSet(set.capacity, MESH[name + '_l2'] ?? set.all.shape);   // (casting with its far mesh, as vehicles do)
      else this.reserveInstances(set.sh, set.capacity);
      const out = set.shCull || (set.shCull = new Float32Array(set.data.length)), r0 = (this.meshRadius[name] || 1) * 1.05;
      let k = 0;
      for (let i = 0; i < set.n; i++) {
        const o = i * S, bi = set.bld ? set.bld[i] : -1;
        // furniture in a whole house, further off than it's drawn (cullStatic) and than one walks before the next re-cast: nobody sees its shadow
        if (bi >= 0 && intact && intact[bi] && bi !== camB && !this.skip?.interiors && (set.data[o + 12] - cp[0]) ** 2 + (set.data[o + 14] - cp[2]) ** 2 > (INTERIOR_DIST + 15) ** 2) continue;
        if (inside(set.data[o + 12], set.data[o + 13], set.data[o + 14], r0 * Math.hypot(set.data[o], set.data[o + 1], set.data[o + 2]))) { out.set(set.data.subarray(o, o + S), k * S); k++; }
      }
      this.uploadInstances(set.sh, out, k);
    }
  }

  // Is a cell of buildings or trees wholly behind the hills (overLand; reach: [x0, z0, x1, z1, top])? Kept on the cell
  // until the eye has moved LAND_MOVE m or the ground changed (landGen). From outside the square never: past its edge
  // the land is drawn coarser than heightAt has it
  landHides(c, eye, reach) {
    if (this.skip?.behindLand || Math.abs(eye[0]) > this.map.half || Math.abs(eye[2]) > this.map.half) return false;
    const L = c.land || (c.land = { x: Infinity, y: 0, z: 0, gen: -1, reach: null, seen: 0, hid: false });
    if (L.gen === this.landGen && L.reach === reach && (eye[0] - L.x) ** 2 + (eye[1] - L.y) ** 2 + (eye[2] - L.z) ** 2 < (L.hid ? LAND_MOVE * LAND_MOVE : LAND_STILL * LAND_STILL)) return L.hid;
    L.x = eye[0]; L.y = eye[1]; L.z = eye[2]; L.gen = this.landGen; L.reach = reach;
    const at = overLand(this.map.heightAt, eye[0], eye[1], eye[2], reach, LAND_MARGIN, L.seen);
    if (at >= 0) L.seen = at;
    return (L.hid = at < 0);
  }
  // The same for something that moves: within r m of (x, z), nothing of it over `top`. Kept on the thing (o) until it and
  // the eye have moved LAND_MOVE m between them
  landHidesMover(o, eye, x, top, z, r) {
    if (this.skip?.behindLand || Math.abs(eye[0]) > this.map.half || Math.abs(eye[2]) > this.map.half) return false;
    const L = o.hill || (o.hill = { x: Infinity, y: 0, z: 0, ox: 0, oy: 0, oz: 0, gen: -1, seen: 0, hid: false, box: [0, 0, 0, 0, 0] });
    if (L.gen === this.landGen && Math.sqrt((eye[0] - L.x) ** 2 + (eye[1] - L.y) ** 2 + (eye[2] - L.z) ** 2) + Math.sqrt((x - L.ox) ** 2 + (top - L.oy) ** 2 + (z - L.oz) ** 2) < (L.hid ? LAND_MOVE : LAND_STILL)) return L.hid;
    L.x = eye[0]; L.y = eye[1]; L.z = eye[2]; L.ox = x; L.oy = top; L.oz = z; L.gen = this.landGen;
    const B = L.box; B[0] = x - r; B[1] = z - r; B[2] = x + r; B[3] = z + r; B[4] = top;
    const at = overLand(this.map.heightAt, eye[0], eye[1], eye[2], B, LAND_MARGIN, L.seen);
    if (at >= 0) L.seen = at;
    return (L.hid = at < 0);
  }
  cullStatic() {
    this.updateBroken(); this.updateScars();
    if (this.skip?.recull) this.staticDirtyCull = true;   // BF.bench 'recull': culled and uploaded again every frame, as when the camera moves
    const cp = this.camPos, S = BOX_STRIDE, AROUND = 1.5;   // only what the view frustum sees (the cached shadow map has its own full lists)
    const moved = !this.cullAt || (cp[0] - this.cullAt[0]) ** 2 + (cp[1] - this.cullAt[1]) ** 2 + (cp[2] - this.cullAt[2]) ** 2 > 0.5625 ||
      Math.abs(this.view[2] - this.cullAt[3]) + Math.abs(this.view[6] - this.cullAt[4]) + Math.abs(this.view[10] - this.cullAt[5]) > 0.03 ||
      this.h !== this.cullAt[6];   // (the render size: what's too small to see)
    const skipKey = (this.skip?.cellOrder ? 1 : 0) | (this.skip?.interiors ? 2 : 0) | (this.skip?.smallCull ? 4 : 0) | (this.skip?.propLod ? 8 : 0) | (this.skip?.bagBoxes ? 16 : 0) | (this.skip?.behindLand ? 32 : 0);   // (BF.bench switches that change the cull)
    if (!moved && !this.staticDirtyCull && !this.roomsLeft && skipKey === this.cullSkip) return;
    this.cullSkip = skipKey;
    const ca = this.cullAt || (this.cullAt = new Float64Array(7));   // (filled in place: a new array each recull)
    ca[0] = cp[0]; ca[1] = cp[1]; ca[2] = cp[2]; ca[3] = this.view[2]; ca[4] = this.view[6]; ca[5] = this.view[10]; ca[6] = this.h;
    // pixels per radian at the render height, for what's too small to see (SMALL_PX; BF.bench 'smallCull' draws it all)
    const pxk = this.skip?.smallCull ? 0 : this.h / (2 * Math.tan((this.cam?.fov || 1.2) / 2));
    this.staticDirtyCull = false;
    const minPx = this.q.lean ? LEAN_PX : SMALL_PX;
    const BAG_NEAR = this.qualityName === 'low' ? 0 : this.qualityName === 'medium' ? 28 : 40;
    const BAG_FAR = this.skip?.bagBoxes ? 1e9 : this.qualityName === 'medium' ? 70 : 90;   // (BF.bench 'bagBoxes': bags all the way)
    const src = this.bagData, sl = this.slots, L = this.boxLooks, vis = this.staticVis;
    const hi = this.bagHi || (this.bagHi = new Float32Array(this.staticBags.capacity * S));
    const lo = this.bagLo || (this.bagLo = new Float32Array(this.staticBagsLo.capacity * S));
    const far = this.bagFar || (this.bagFar = new Float32Array(this.staticBagBoxes.capacity * S));
    let nh = 0, nl = 0, nf = 0;
    for (const id of this.bagWalls || []) {
      const w = id * S, wx = L.inst[w + 12], wy = L.inst[w + 13], wz = L.inst[w + 14], wd = Math.sqrt((wx - cp[0]) ** 2 + (wy - cp[1]) ** 2 + (wz - cp[2]) ** 2);
      if (wd > 320) continue;
      if (wd > BAG_FAR) {   // the segment's plain box
        if (vis && !vis[id]) continue;
        if (nf < this.staticBagBoxes.capacity && this.sphereVisible(wx, wy, wz, 1)) { copy20(far, nf * S, L.inst, w); nf++; }
        continue;
      }
      for (let i = sl.bagOff[id], e = i + sl.bagLen[id]; i < e; i++) {
        const o = i * S, x = src[o + 12], y = src[o + 13], z = src[o + 14];
        const d2 = (x - cp[0]) ** 2 + (y - cp[1]) ** 2 + (z - cp[2]) ** 2;
        const inView = this.sphereVisible(x, y, z, 0.6);
        if (!inView && d2 > AROUND * AROUND) continue;
        if (inView && d2 < BAG_NEAR * BAG_NEAR) { copy20(hi, nh * S, src, o); nh++; }
        else { copy20(lo, nl * S, src, o); nl++; }
      }
    }
    this.uploadInstances(this.staticBags, hi, nh);
    this.uploadInstances(this.staticBagsLo, lo, nl);
    this.uploadInstances(this.staticBagBoxes, far, nf);
    if (this.staticChunks) {   // buildings and other static boxes: whole 32 m cells, runs of visible cells copied at once
      // nearest cells first: a town's walls then hide what stands behind them from the box shader (early depth
      // test) instead of being drawn over it (at 1080p in East Glen's town at night the static pass was ~8 ms)
      const P = this.planes, d2 = (c) => (c.c[0] - cp[0]) ** 2 + (c.c[2] - cp[2]) ** 2;
      if (this.cellOrderOf !== this.staticChunks) { this.cellOrderOf = this.staticChunks; this.cellOrder = this.staticChunks.slice(); }
      if (!this.skip?.cellOrder) for (const c of this.cellOrder) c.d2 = d2(c);   // (each cell's distance once, not twice a comparison)
      const cells = this.skip?.cellOrder ? this.staticChunks : this.cellOrder.sort(byD2);
      // the ones big enough to hide something first: the depth pre-pass draws only those (prepassN)
      const inView = (x, y, z, r, c) => sphereVisible(P, x, y, z, r) && !this.landHides(c, cp, c.reach || (c.reach = cellReach(c, this.staticSorted, S)));
      const each = { eye: cp, k: pxk, minPx, within: EACH_WITHIN, P }, small = (c) => cellTake(c, cp, pxk, minPx), large = (c) => cellTake(c, cp, pxk, PREPASS_PX);
      const cull = (list, out) => { if (pxk) return cullCellsBigFirst(list, this.staticSorted, out, S, inView, small, large, each); const n = cullCells(list, this.staticSorted, out, S, inView); return { n, big: n }; };
      if (this.parted && !this.lodView && !this.skip?.ownLists) this.splitStatic(cells, cull);
      else { const got = cull(cells, this.staticView); this.prepassN = got.big; this.uploadInstances(this.staticBoxesView, this.staticView, got.n); this.staticSplit = null; }
    }
    this.cullBroken(cp, pxk, minPx);
    this.cullGlass(cp, pxk);
    // the house the camera is in (its furniture is always drawn); furniture in a whole house more than INTERIOR_DIST
    // off isn't: from outside it shows at most through a window
    const camB = this.buildingAt(cp[0], cp[1], cp[2]), intact = this.bldIntact;
    // pixels across at which a prop drops to its middle and far mesh (BF.bench 'propLod': full detail everywhere)
    const lk = this.qualityName === 'low' ? 1.8 : this.qualityName === 'medium' ? 1.25 : 1, pk = this.h / (2 * Math.tan((this.cam?.fov || 1.2) / 2));
    const px0 = PROP_LOD_PX[0] * lk, px1 = PROP_LOD_PX[1] * lk, levels = !this.skip?.propLod;
    for (const name in this.propSets) {
      const set = this.propSets[name];
      const maxD = PROP_DIST[name] || 220, r0 = (this.meshRadius[name] || 1) * 1.05;
      const out = set.cull || (set.cull = new Float32Array(set.data.length)), lv = levels ? this.propLevels(name, set) : null;
      const SC = set.sc;   // (each instance's scale, kept by writeProps: it doesn't change between rewrites)
      let k = 0, k1 = 0, k2 = 0;
      for (let i = 0; i < set.n; i++) {
        const o = i * S, x = set.data[o + 12], y = set.data[o + 13], z = set.data[o + 14];
        const sc = SC ? SC[i] : Math.hypot(set.data[o], set.data[o + 1], set.data[o + 2]);
        const dd = (x - cp[0]) ** 2 + (y - cp[1]) ** 2 + (z - cp[2]) ** 2, reach = maxD + r0 * sc;
        if (dd > reach * reach) continue;   // (too far)
        const d = Math.sqrt(dd);
        if (pxk && r0 * sc * 2 * pxk < minPx * d) continue;   // (too small to see)
        const bi = set.bld ? set.bld[i] : -1;
        if (bi >= 0 && bi !== camB && d > INTERIOR_DIST && intact && intact[bi] && !this.skip?.interiors) continue;
        if (d > AROUND && !this.sphereVisible(x, y, z, r0 * sc)) continue;
        const px = d > 1 ? (r0 * sc * 2 * pk) / d : Infinity;
        if (!lv || px > px0) { copy20(out, k * S, set.data, o); k++; }
        else if (px > px1) { copy20(lv.o1, k1 * S, set.data, o); k1++; }
        else { copy20(lv.o2, k2 * S, set.data, o); k2++; }
      }
      this.uploadInstances(set, out, k);
      if (set.lv) { this.uploadInstances(set.lv.s1, set.lv.o1, k1); this.uploadInstances(set.lv.s2, set.lv.o2, k2); }   // (none taken while 'propLod' is on: emptied)
    }
  }
  // Direct3D (parted): the boxes in view, a list for each of box's programs of those it draws, out of the cells it has to itself
  // (updateStatic). Every program had been handed all of them and put the others' out of view, vertex by vertex: in a town 1.2 of a
  // frame's 2 million vertices for 0.23 million that drew something. `cull` copies the visible instances of some cells into an array: { n, big }
  splitStatic(cells, cull) {
    const sets = this.staticSets ||= PARTS.map((_, i) => ({ ...this.makeBoxSet(512), max: Infinity, bit: 1 << i, data: new Float32Array(0), big: 0, cells: [] }));
    for (const s of sets) s.cells.length = 0;
    for (const c of cells) sets[c.kind].cells.push(c);   // (the nearest first still)
    let n = 0;
    for (const s of sets) {
      let most = 0; for (const c of s.cells) most += c.n;
      if (s.data.length < most * BOX_STRIDE) s.data = new Float32Array(Math.ceil(most * 1.1) * BOX_STRIDE);
      const got = cull(s.cells, s.data); s.big = got.big; n += got.n;
      this.uploadInstances(s, s.data, got.n, s.bit);
    }
    this.staticBoxesView.count = n; this.staticSplit = sets;
  }
  // the static boxes in view (big: only those the pre-pass wants)
  drawStatic(p, big = false) {
    if (!this.staticSplit) { this.drawBoxes(p, this.staticBoxesView, big ? this.prepassN : Infinity); return; }
    for (const s of this.staticSplit) this.drawBoxes(p, s, big ? s.big : Infinity);
  }
  // The LOD view over buildings: the eye and its pixels per radian for BOX_FS, and how many of the boxes in view are
  // well over the size cut, small, or within 3x of it (SMALL_PX; shownSize, as the cut measures them)
  lodBoxStats(cam) {
    const k = this.h / (2 * Math.tan((cam.fov || 1.2) / 2)), e = this.cullPos, T = this.lodBoxTint, B = this.lodStats.boxes, d = this.staticView, S = BOX_STRIDE;
    T[0] = e[0]; T[1] = e[1]; T[2] = e[2]; T[3] = -k;
    for (let i = 0, n = this.staticBoxesView.count; i < n; i++) {
      const o = i * S, px = (shownSize(d, o) * k) / Math.max(1, Math.hypot(d[o + 12] - e[0], d[o + 13] - e[1], d[o + 14] - e[2]));
      if (px > 0) B[px < SMALL_PX * 3 ? 2 : px < 12 ? 1 : 0]++;
    }
  }
  // A prop's middle and far meshes (`<name>_l1`, `_l2`), drawn with their own instance lists beside its full one; null
  // when it has none. Made again if the prop's set grew (a next round's map with more of it).
  propLevels(name, set) {
    if (set.lv !== undefined && (!set.lv || set.lv.cap >= set.capacity)) return set.lv;
    const i1 = MESH[name + '_l1'], i2 = MESH[name + '_l2'];
    if (i1 === undefined || i2 === undefined) return (set.lv = null);
    const cap = set.capacity, s1 = this.makeBoxSet(cap, i1), s2 = this.makeBoxSet(cap, i2);
    set.lod = 0; s1.lod = 1; s2.lod = 2;   // (the editor's LOD view)
    return (set.lv = { cap, s1, s2, o1: new Float32Array(cap * BOX_STRIDE), o2: new Float32Array(cap * BOX_STRIDE) });
  }
  // the window panes in view, and big enough to see, for the glass pass (all of them had been drawn wherever the camera
  // looked: seen with the level editor's player camera). A gone pane is flattened (no size): skipped
  cullGlass(cp, pxk) {
    const S = BOX_STRIDE, src = this.glassData, n = this.glassCount || 0;
    if (!src) { this.glassView.count = 0; return; }
    const out = this.glassCull && this.glassCull.length >= src.length ? this.glassCull : (this.glassCull = new Float32Array(src.length));
    let k = 0;
    for (let i = 0; i < n; i++) {
      const o = i * S, size = shownSize(src, o);
      if (!size) continue;
      const x = src[o + 12], y = src[o + 13], z = src[o + 14], d = Math.hypot(x - cp[0], y - cp[1], z - cp[2]);
      if (pxk && size * pxk < SMALL_PX * d) continue;
      if (!this.sphereVisible(x, y, z, diameter(src, o) * 0.5)) continue;
      out.set(src.subarray(o, o + S), k * S); k++;
    }
    this.uploadInstances(this.glassView, out, k);
  }
  // one more prop (a collapse's rubble), put after the others: every prop on the map had been written again for it and the cached shadow
  // map drawn whole, in the frame of the collapse. It goes with what it lies on like the rest
  addProp(p) {
    if (this.propsDue) return;   // (written with all the others)
    const m = this.propM, look = PROP_LOOK[p.t], sl = [], S = this.slots;
    if (!this.propSlots || !m || !this.propVis || !look || (look.with || []).concat([[p.t]]).some(([q]) => this.propSets[q] && this.propSets[q].n >= this.propSets[q].capacity)) return this.refreshProps();
    if (!this.propStands(p, this.propVis)) return;
    this.propMatrix(p, m); if (p.h === undefined) p.h = propSeed(p);
    const h = p.h, bi = this.propBuilding(p);
    this.writePropSlot(p, look, m, p.t, look.cols[Math.floor(h * look.cols.length)], look.mat, bi, sl);
    for (const [name, col, mat] of look.with || []) this.writePropSlot(p, look, m, name, col, mat, bi, sl);
    if (sl.length) this.propSlots.set(p, sl);
    if (S?.propsOn && S.map === this.map) for (const id of new Set([p.boxId, p.support])) if (id >= 0) { S.propRef[id] = 1; const on = S.propsOn.get(id); if (on) on.push(p); else S.propsOn.set(id, [p]); }
    for (let i = 0; i < sl.length; i += 4) { const set = this.propSets[sl[i]]; this.uploadInstances(set.all, set.data, set.n); this.markInstance(set.data, sl[i + 1] * BOX_STRIDE, (this.meshRadius[sl[i]] || 1) * 1.05); }
    this.staticDirtyCull = true;
  }
  // (written once, as the frame is drawn, however many ask: a match joined had them all written three times over)
  refreshProps() { this.propsDue = true; }
  propsNow() { if (this.propsDue && this.propVis) this.writeProps(this.propVis); }

  // A sandbag wall box becomes courses of individual bags: laid lengthwise along the wall, two rows deep, every course
  // offset half a bag, each bag a little different in size, sag and angle. vInfo = course + per-bag random (0..0.9).
  writeBags(b, out, n, m) {
    if (b.bagWall !== undefined) return this.writeCurvedBags(b, out, n, m);
    const sx = b.max[0] - b.min[0], sy = b.max[1] - b.min[1], sz = b.max[2] - b.min[2];
    const alongX = sx >= sz, L = alongX ? sx : sz, D = alongX ? sz : sx;
    const courses = Math.max(1, Math.round(sy / 0.19)), ch = sy / courses, rows = Math.max(1, Math.round(D / 0.36)), rw = D / rows;
    const cap = this.staticBags.capacity;
    for (let c = 0; c < courses; c++) {
      const nb = Math.max(1, Math.round(L / 0.6)), bl = L / nb, off = c % 2 ? 0.5 : 0;
      for (let r = 0; r < rows; r++) for (let i = -1; i < nb; i++) {
        let a0 = (i + off) * bl, a1 = a0 + bl;
        a0 = Math.max(0, a0); a1 = Math.min(L, a1);
        if (a1 - a0 < bl * 0.3 || n >= cap) continue;
        const h = Math.abs(Math.sin((b.id * 131.7 + c * 17.3 + r * 7.1 + i * 3.7) * 12.9898)) % 1;
        const h2 = Math.abs(Math.sin(h * 78.233 + 1.3)) % 1;
        const la = (a0 + a1) / 2, ld = (r + 0.5) * rw + (h2 - 0.5) * 0.04, y = b.min[1] + (c + 0.5) * ch - (h - 0.5) * 0.015;
        const x = alongX ? b.min[0] + la : b.min[0] + ld, z = alongX ? b.min[2] + ld : b.min[2] + la;
        const len = (a1 - a0) * (1.06 + h * 0.06), wid = rw * (1.08 + h2 * 0.06), hgt = ch * (1.25 + h * 0.12);
        mat4.compose(m, x, y, z, (alongX ? 0 : Math.PI / 2) + (h - 0.5) * 0.12, 0, (h2 - 0.5) * 0.08, len, hgt, wid);
        out.set(m, n * BOX_STRIDE);
        out[n * BOX_STRIDE + 11] = c + h * 0.9;
        const o = n * BOX_STRIDE + 16;
        out[o] = 0.5; out[o + 1] = 0.44; out[o + 2] = 0.31; out[o + 3] = MAT.SANDBAG;
        n++;
      }
    }
    return n;
  }

  // Bags for one segment (collision box) of a curved wall: laid along the true arc, turned to follow it, two rows
  // deep, courses offset half a bag; the bags of a course belong to the segment their centre falls in.
  writeCurvedBags(b, out, n, m) {
    const w = this.map.bagWalls[b.bagWall], seg = w.segs.find((g) => g.id === b.id);
    if (!seg) return n;
    const cap = this.staticBags.capacity, bl = 0.6, ch = 0.19, rw = 0.35;
    for (let c = 0; c < seg.courses; c++) {
      const off = c % 2 ? 0.5 : 0;
      const i0 = Math.floor(seg.s0 / bl - off) - 1, i1 = Math.ceil(seg.s1 / bl - off) + 1;
      for (let i = i0; i <= i1; i++) {
        let a0 = (i + off) * bl, a1 = a0 + bl;
        const mid = (a0 + a1) / 2;
        if (mid < seg.s0 || mid >= seg.s1) continue;
        a0 = Math.max(0, a0); a1 = Math.min(w.L, a1);
        if (a1 - a0 < bl * 0.3) continue;
        for (let r = 0; r < 2 && n < cap; r++) {
          const h = Math.abs(Math.sin((b.id * 131.7 + c * 17.3 + r * 7.1 + i * 3.7) * 12.9898)) % 1;
          const h2 = Math.abs(Math.sin(h * 78.233 + 1.3)) % 1;
          const [x, z, tx, tz] = bagWallPoint(w, (a0 + a1) / 2, (r - 0.5) * rw + (h2 - 0.5) * 0.04);
          const y = w.y + (c + 0.5) * ch - (h - 0.5) * 0.015;
          const len = (a1 - a0) * (1.08 + h * 0.06) * (1 + (r - 0.5) * rw / w.R), wid = rw * (1.08 + h2 * 0.06), hgt = ch * (1.25 + h * 0.12);
          mat4.compose(m, x, y, z, Math.atan2(-tz, tx) + (h - 0.5) * 0.12, 0, (h2 - 0.5) * 0.08, len, hgt, wid);
          out.set(m, n * BOX_STRIDE);
          out[n * BOX_STRIDE + 11] = c + h * 0.9;
          const o = n * BOX_STRIDE + 16;
          out[o] = 0.5; out[o + 1] = 0.44; out[o + 2] = 0.31; out[o + 3] = MAT.SANDBAG;
          n++;
        }
      }
    }
    return n;
  }

  // ---------------- render targets ----------------
  createShadowMap(size) {
    const gl = this.gl;
    // 16 bits of depth on a phone or tablet (1 cm over the light's 700 m): the five maps are 42 MB at 2048 instead of 84, and each frame
    // copies one of them and loads and stores another
    this.shadowDepth = (this.shadow16 ?? deviceClass() !== 'desktop') ? gl.DEPTH_COMPONENT16 : gl.DEPTH_COMPONENT24;
    if (this.shadowTex) { gl.deleteTexture(this.shadowTex); gl.deleteFramebuffer(this.shadowFbo); }
    this.shadowSize = size;
    this.shadowC = null;   // force a shadow render into the new map
    this.shadowTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.shadowTex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, this.shadowDepth, size, size);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
    this.shadowFbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.shadowTex, 0);
    // cached static casters (blitted into shadowTex each frame before the moving casters are drawn)
    if (this.shadowStaticTex) { gl.deleteTexture(this.shadowStaticTex); gl.deleteFramebuffer(this.shadowStaticFbo); }
    this.shadowStaticTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.shadowStaticTex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, this.shadowDepth, size, size);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    this.shadowStaticFbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowStaticFbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.shadowStaticTex, 0);
    this.shadowStaticDirty = true;
    // the previous shadow camera's maps (static cache and full), kept while a re-cast fades in over them
    const depthTex = (filter, compare) => {
      const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texStorage2D(gl.TEXTURE_2D, 1, this.shadowDepth, size, size);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      if (compare) { gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL); }
      const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, t, 0);
      return [t, fb];
    };
    if (this.shadowPrevTex) { gl.deleteTexture(this.shadowPrevTex); gl.deleteFramebuffer(this.shadowPrevFbo); gl.deleteTexture(this.shadowPrevStaticTex); gl.deleteFramebuffer(this.shadowPrevStaticFbo); }
    [this.shadowPrevTex, this.shadowPrevFbo] = depthTex(gl.LINEAR, true);
    [this.shadowPrevStaticTex, this.shadowPrevStaticFbo] = depthTex(gl.NEAREST, false);
    if (this.shadowSpareTex) { gl.deleteTexture(this.shadowSpareTex); gl.deleteFramebuffer(this.shadowSpareFbo); }
    [this.shadowSpareTex, this.shadowSpareFbo] = depthTex(gl.NEAREST, false);   // (what the static map is slid into: slideStill)
    this.shadowMoved = true; this.shadowMarks = []; this.shadowSlide = [0, 0];
    this.shadowFade = 1; this.shadowFadeAt = -1;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  colorTex(w, h) {
    const gl = this.gl, t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texStorage2D(gl.TEXTURE_2D, 1, this.hdr ? gl.RGBA16F : gl.RGBA8, w, h);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }

  // Render size. The targets (and the canvas) are allocated at the largest size the resolution can reach (the
  // preset's 100%, or maxScale above it), and a frame renders into their lower-left w x h: a resolution step moves
  // the viewport and the canvas's CSS transform, which scales that part over the window, and allocates nothing (it
  // reallocated every target and the canvas: ~4 ms, then a slow first frame). The canvas stays at the render
  // resolution's scale, not the display's: at full device resolution a lowered render scale saved nothing (the final
  // pass and the browser presenting a full-size retina canvas cost more than the scene passes together).
  resize(force = false) {
    const gl = this.gl, q = this.q;
    if (!this.hdr) this.taa = false;   // (its mask needs float targets)
    const samples = this.taa ? 1 : Math.min(q.msaa, this.maxSamples);   // (TAA does the anti-aliasing)
    const up = this.taa ? this.upscale || 1 : 1;   // output pixels per render pixel a side (TAA's upscaling)
    // absScale (the governor's absolute steps): the device class's pixel budget at up to 2 device pixels per CSS
    // pixel (a phone 3: absDpr), whatever the preset; maxScale the largest it will ask for. Otherwise the preset's
    // density and scale times dynScale (auto resolution).
    const abs = this.absScale != null, { dpr, scale } = abs ? { dpr: absDpr(), scale: 1 } : presetDensity(q);
    const cs = cssSize(this.canvas), cw = Math.max(1, Math.round(cs.w * dpr)), ch = Math.max(1, Math.round(cs.h * dpr));
    const upK = this.taa ? this.upscale || 1 : (abs && this.stepUp) || 1;   // (TAA's upscale: rendered that much smaller a side, shown at the size it would have been; a step's, with another anti-aliasing picked by hand, only that much smaller)
    const [w, h] = this.benchSize || renderSize(cw, ch, scale * (abs ? this.absScale : this.dynScale) / upK);   // benchSize: a fixed size for BF.bench()
    const mf = scale * Math.max(abs ? this.absScale : Math.max(1, this.dynScale), this.maxScale || 1) / upK;   // (the largest scale the targets serve)
    const [W, H] = this.benchSize || renderSize(cw, ch, mf);
    // a window a little smaller than the targets keeps them (a frame fills their lower-left w x h anyway): an iPhone's
    // home-screen app goes between 812x375 and 812x325 CSS px mid-game as iOS shows and hides its bar, and every switch
    // reallocated every target and the canvas - a frame of 150-400 ms, there and back. Down to 3/4 a side; smaller
    // (a rotation, a resized desktop window) allocates afresh, so a big target isn't kept for a small view. Only for
    // the window's own change: a smaller maxScale (the benchmark's fitted targets) still allocates at its size.
    const winOnly = this.allocFor && this.allocFor.dpr === dpr && this.allocFor.mf === mf;
    const cw0 = Math.round(this.W * up), ch0 = Math.round(this.H * up);   // (the canvas: the targets' size times the upscale)
    const keep = winOnly && this.up === up && cw0 === this.canvas.width && ch0 === this.canvas.height && W <= this.W && H <= this.H && W >= this.W * 0.75 && H >= this.H * 0.75;
    const same = W === this.W && H === this.H && this.up === up && Math.round(W * up) === this.canvas.width && Math.round(H * up) === this.canvas.height;
    if (!force && samples === this.samples && !!this.taaHist === !!this.taa && (same || (keep && w <= this.W && h <= this.H && !this.benchSize))) { this.setView(w, h); return; }
    this.canvas.width = Math.round(W * up); this.canvas.height = Math.round(H * up); this.up = up;
    this.W = W; this.H = H; this.allocFor = this.benchSize ? null : { dpr, mf };
    this.setView(w, h);
    this.reallocs = (this.reallocs || 0) + 1;
    const w0 = w, h0 = h; { const w = W, h = H;   // (allocated at the largest size)
    if (this.sceneTex) { gl.deleteTexture(this.sceneTex); this.sceneTex = null; }
    for (const k of ['msColor', 'msDepth', 'depthRb']) if (this[k]) { gl.deleteRenderbuffer(this[k]); this[k] = null; }
    for (const k of ['sceneFbo', 'msFbo']) if (this[k]) { gl.deleteFramebuffer(this[k]); this[k] = null; }
    if (this.bloom) for (const b of this.bloom) { gl.deleteTexture(b.tex); gl.deleteFramebuffer(b.fbo); }
    if (this.rays) { gl.deleteTexture(this.rays.tex); gl.deleteFramebuffer(this.rays.fbo); this.rays = null; }
    if (this.aoT) { gl.deleteTexture(this.aoT.tex); gl.deleteFramebuffer(this.aoT.fbo); this.aoT = null; }
    if (this.reflT) { gl.deleteTexture(this.reflT.tex); gl.deleteFramebuffer(this.reflT.fbo); this.reflT = null; }
    this.reflSrc = null;
    if (this.taaHist) { for (const t of this.taaHist) { gl.deleteTexture(t.tex); gl.deleteFramebuffer(t.fbo); } this.taaHist = null; }
    if (this.maskTex) { gl.deleteTexture(this.maskTex); this.maskTex = null; }
    if (this.halfPart) { const H = this.halfPart; for (const t of [H.depthCopy, H.tex, H.depth]) gl.deleteTexture(t); gl.deleteFramebuffer(H.copyFbo); gl.deleteFramebuffer(H.fbo); this.halfPart = null; }

    this.sceneTex = this.colorTex(w, h);
    this.sceneFbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.sceneFbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.sceneTex, 0);
    if (this.taa && samples === 1) {   // TAA's reactive mask beside the colour (TAA_FS uMaskT): written only where a pass turns it on (mask())
      const t = this.maskTex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, w, h);   // (signed: motion over the screen)
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, t, 0);
      gl.drawBuffers(MASK_OFF);
    }
    this.samples = samples;
    if (samples > 1) {
      this.msFbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.msFbo);
      this.msColor = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, this.msColor);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, this.hdr ? gl.RGBA16F : gl.RGBA8, w, h);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, this.msColor);
      this.msDepth = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, this.msDepth);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.DEPTH_COMPONENT24, w, h);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, this.msDepth);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
        console.warn('MSAA framebuffer incomplete, disabling MSAA');
        this.q.msaa = 0; return this.resize(true);
      }
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.sceneFbo);
    this.depthRb = gl.createRenderbuffer();   // (with MSAA too: the scene goes on here once the samples are put together, resolveScene)
    gl.bindRenderbuffer(gl.RENDERBUFFER, this.depthRb);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, this.depthRb);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE && this.hdr) {
      console.warn('HDR framebuffer unsupported, falling back to LDR');
      this.hdr = false; return this.resize(true);
    }
    // Allocate the complete pyramid with the scene. Quality steps only change how many levels are drawn.
    this.bloom = [];
    let bw = w >> 1, bh = h >> 1;
    for (let i = 0; i < MAX_BLOOM_LEVELS && bw >= 4 && bh >= 4; i++) {
      const tex = this.colorTex(bw, bh), fbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      this.bloom.push({ tex, fbo, w: bw, h: bh });
      bw >>= 1; bh >>= 1;
    }
    {   // ambient occlusion (drawAO): its estimate at half the render size, then blurred over the scene
      const hw = Math.max(1, (w + 1) >> 1), hh = Math.max(1, (h + 1) >> 1), tex = this.colorTex(hw, hh), fbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      this.aoT = { tex, fbo };
    }
    this.sceneW = w; this.sceneH = h;
    if (deviceClass() === 'desktop') {   // the scene's colour for the water's reflections (copyColour)
      const rw = Math.max(1, w >> 1), rh = Math.max(1, h >> 1), tex = this.colorTex(rw, rh), fbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      this.reflT = { tex, fbo, w: rw, h: rh };
    }
    {   // half-resolution particles (drawParticles): a copy of the scene's depth, and a half-size colour + depth target
      const depthTex = (dw, dh) => {
        const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
        gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, dw, dh);
        for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
        return t;
      };
      const hw = Math.max(1, (w + 1) >> 1), hh = Math.max(1, (h + 1) >> 1);
      const H = this.halfPart = { depthCopy: depthTex(w, h), copyFbo: gl.createFramebuffer(), tex: this.colorTex(hw, hh), depth: depthTex(hw, hh), fbo: gl.createFramebuffer() };
      gl.bindFramebuffer(gl.FRAMEBUFFER, H.copyFbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, H.depthCopy, 0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, H.fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, H.tex, 0);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, H.depth, 0);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) { console.warn('half-resolution particles unsupported'); this.halfPart = null; }
    }
    if (this.taa) {   // TAA's history: two targets at the output size, used in turn
      const ow = Math.round(w * up), oh = Math.round(h * up);
      this.taaHist = [0, 1].map(() => { const tex = this.colorTex(ow, oh), fbo = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0); return { tex, fbo, W: ow, H: oh }; });
      this.taaReset = true;
    }
    {   // light shafts at a quarter of the render resolution per side
      const rw = Math.max(4, w >> 2), rh = Math.max(4, h >> 2), tex = this.colorTex(rw, rh), fbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      this.rays = { tex, fbo, W: rw, H: rh };
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }
    for (const b of this.bloom) { b.W = b.w; b.H = b.h; }
    this.setView(w0, h0);
  }
  // the part of the targets a frame fills (w x h of W x H), its bloom levels and shafts, and the canvas transform
  // that shows just that part over the window
  setView(w, h) {
    this.w = w; this.h = h;
    let bw = w >> 1, bh = h >> 1;
    for (const b of this.bloom || []) { b.w = Math.max(1, bw); b.h = Math.max(1, bh); bw >>= 1; bh >>= 1; }
    if (this.rays) { this.rays.w = Math.max(4, w >> 2); this.rays.h = Math.max(4, h >> 2); }
    const up = this.up || 1;   // (the canvas is the output: the targets' size times TAA's upscale)
    this.ow = Math.round(w * up); this.oh = Math.round(h * up);
    const t = w === this.W && h === this.H ? '' : `scale(${this.canvas.width / this.ow}, ${this.canvas.height / this.oh})`;
    if (t !== this.viewTransform) { this.viewTransform = t; this.canvas.style.transformOrigin = '0 100%'; this.canvas.style.transform = t; }
  }

  // Temporal anti-aliasing and upscaling (taa: on; upscale: output pixels per render pixel a side, 1 = TAA alone).
  // The projection is moved by a sub-pixel step each frame (a Halton 2,3 sequence over 16 frames); taaResolve keeps a
  // history at the output size, reprojected by the camera from the scene's depth (vpRaw: last frame's unjittered
  // view-projection), clipped to the current frame's neighbourhood (TAA_FS) and blended in. What moves on its own
  // goes back its own way: grass and leaves write their motion as they're drawn (velOn: the programs treeV,
  // grassV), soldiers and vehicles are listed with how they moved (f.movers, main.js noteMover), the weapon in hand
  // stays put on the screen. Off over the overview (the deploy map) and in the level editor.
  taaJitter(f) {
    const on = this.taaOn = !!(this.taa && this.taaHist && !(this.overhead > 0) && !f.drawCam);
    const raw = this.vpRaw || (this.vpRaw = mat4.create()), prev = this.vpPrev || (this.vpPrev = mat4.create());
    prev.set(raw); raw.set(this.viewProj);
    if (!on) { this.taaReset = true; this.velOn = false; return; }
    if (!this.programs.grassV) Object.assign(this.programs, makePrograms(this.gl, Object.fromEntries(SWAY.map((k) => [k, PROGRAMS[k]])), SH.withHead));
    this.velOn = !!this.maskTex && SWAY.every((k) => !this.programs[k] || this.programs[k].ready());   // (still compiling: by the camera's motion alone)
    const i = (this.taaIdx = ((this.taaIdx || 0) + 1) % 16) + 1;
    const halton = (n, b) => { let r = 0, fr = 1; while (n > 0) { fr /= b; r += fr * (n % b); n = Math.floor(n / b); } return r; };
    const jx = halton(i, 2) - 0.5, jy = halton(i, 3) - 0.5;   // render pixels
    (this.taaJit ||= new Float32Array(2)).set([jx / this.w, jy / this.h]);
    this.proj[8] -= 2 * jx / this.w; this.proj[9] -= 2 * jy / this.h;   // (NDC moves by +2j / size: what's drawn lands j pixels on)
    mat4.multiply(this.viewProj, this.proj, this.view);
    mat4.invert(this.invViewProj, this.viewProj);
  }
  // a VEL program's own uniforms: last frame's view, time and wind (kept as this frame's are used up: velKeep)
  velSetup(p) {
    const V = this.velPrev || this.velKeep();
    p.m4('uPrevVp', this.vpPrev).f('uTimeP', V.time).v4('uWindP', V.wind).v4('uVelK', [1 / this.w, 1 / this.h, this.taaJit[0], this.taaJit[1]]);
    if (p === this.programs.grassV) { const k = this.taaGrass || [0.55, 4, 0.5]; p.v2('uGrassWindP', V.phase, V.ease).v2('uWidenK', k[0], k[1]).v2('uDither', k[2], this.taaIdx); }
  }
  velKeep() { const V = this.velPrev ||= { wind: [0, 0, 0, 0] }, W = this.E.wind; V.time = this.time; for (let i = 0; i < 4; i++) V.wind[i] = W[i]; V.phase = this.grassPhase || 0; V.ease = this.windEase || 0; return V; }
  taaResolve(f) {
    const gl = this.gl, P = this.programs, H = this.halfPart, w = this.w, h = this.h;
    const [src, dst] = this.taaFlip ? [this.taaHist[1], this.taaHist[0]] : [this.taaHist[0], this.taaHist[1]];
    this.taaFlip = !this.taaFlip;
    this.copyDepth();   // (the scene's depth as a texture, the weapon's with it)
    // this frame's unjittered clip space to last frame's; a cut (a jump of over 4 m, or the first frame) starts afresh
    const cut = this.taaReset || !this.taaPos || Math.hypot(this.camPos[0] - this.taaPos[0], this.camPos[1] - this.taaPos[1], this.camPos[2] - this.taaPos[2]) > 4;
    (this.taaPos ||= new Float32Array(3)).set(this.camPos); this.taaReset = false;
    const R = this.taaRe || (this.taaRe = mat4.create());
    mat4.invert(R, this.vpRaw);
    this.velKeep();
    gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fbo);
    gl.viewport(0, 0, this.ow, this.oh);
    gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST);
    gl.activeTexture(gl.TEXTURE12); gl.bindTexture(gl.TEXTURE_2D, H.depthCopy);
    gl.activeTexture(gl.TEXTURE13); gl.bindTexture(gl.TEXTURE_2D, src.tex);
    gl.activeTexture(gl.TEXTURE14); gl.bindTexture(gl.TEXTURE_2D, this.sceneTex);
    gl.activeTexture(gl.TEXTURE15); gl.bindTexture(gl.TEXTURE_2D, this.maskTex); gl.activeTexture(gl.TEXTURE0);
    P.taa.use().i('uDepth', 12).i('uHist', 13).i('uCur', 14).i('uMaskT', 15)
      .v4('uHistVp', [this.ow / dst.W, this.oh / dst.H, dst.W, dst.H]).i2('uCurSize', w, h).f('uUp', this.ow / w)
      .v2('uJit', this.taaJit[0], this.taaJit[1]).m4('uInvVp', R).m4('uPrevVp', this.vpPrev).f('uBlend', cut ? 1 : this.taaBlend ?? 0.12);
    const mv = f.movers; P.taa.i('uMovN', mv ? mv.n : 0).f('uDrops', this.E.rain > 0.02 ? 1 : 0);
    if (mv?.n) gl.uniform4fv(P.taa.u('uMov[0]'), mv.data, 0, mv.n * 8);
    gl.bindVertexArray(this.fsTri); gl.drawArrays(gl.TRIANGLES, 0, 3);
    this.stats.draws++;
    return dst;
  }

  // Particles, in the scene pass (blending on, depth writes off). Soft puffs (smoke, dust, steam) go into a target of
  // half the width and height when they'd cover a lot of the screen (halfCover, from their sizes and distances): smoke
  // right at the camera is layer on layer over every pixel, and the quarter-size target is a quarter of that work.
  // The rest (sparks, streaks, glows, cards) stay full size. halfParticles: false (or BF.bench pass 'partFull')
  // draws them all full size as before. The half path's fixed cost (a depth copy, its downsample, the composite) is
  // scissored to the puffs' box on screen.
  // Ambient occlusion over the opaque scene (AO_FS, AO_APPLY_FS): the depth copied out (a multisampled one resolved to
  // one sample of each pixel), the estimate at half size, then the scene's colour multiplied by it, its alpha (the
  // open-sky mask) kept. On the medium and high presets until relief 3 (q.ao), Settings > Post effects' switch
  // (postFx.ao), BF.bench pass 'ao'. Called between the grass and the sky; leaves the scene's target bound
  // The weapon in hand and the arms, their depth alone, before anything else of the scene is drawn: what they cover - the ground
  // and the grass at the player's feet mostly, the dearest pixels there are - is then never shaded, on any GPU, and of the
  // weapon's own overlapping parts only the surface seen is (each layer of sleeve, cuff and glove, drawn from both sides, had run
  // the whole skin shader, on Intel graphics at night 7-10 ms). Their colour comes with the scene's
  // solid things (weaponColour), at the same depth (BOX_VS and SKIN_VS are invariant, both discard alike). They have the nearest VM_DEPTH of the depth buffer to themselves
  // (their lens has planes of its own), which nothing of the scene more than 5% past the camera's near plane reaches - so the
  // scene's depth is still there for TAA and what else reads it at the frame's end: they had cleared it all, and TAA took
  // everything behind them to be infinitely far off, how it moved as the player walked left out
  weaponDepth(f, cam, aspect, sk) {
    const gl = this.gl, P = this.programs;
    this.vmDrawn = !sk.viewmodel && (this.vmShapes.on.length > 0 || !!(f.chars && f.chars.vm));
    if (!this.vmDrawn) return;
    mat4.perspective(this.vmProj, cam.vmFov || 0.95, aspect, 0.01, 10);
    mat4.multiply(this.vmViewProj, this.vmProj, this.view);
    gl.depthRange(0, VM_DEPTH); gl.colorMask(false, false, false, false);
    gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK); this.preDepth(true);
    P.boxD.use().m4('uViewProj', this.vmViewProj).f('uSway', 0); this.drawShapes(P.boxD, this.vmShapes);
    const { fv, C, FA, AM } = this.vmArms(f);
    if (AM) {
      const PD = P.skinD; PD.use().m4('uViewProj', this.vmViewProj).i('uRow', fv.row);
      gl.activeTexture(gl.TEXTURE6); gl.bindTexture(gl.TEXTURE_2D, this.boneTex); PD.i('uBones', 6);
      gl.activeTexture(gl.TEXTURE7); gl.bindTexture(gl.TEXTURE_2D, FA ? FA.albedo : C.albedo); PD.i('uAlbedo', 7);
      gl.disable(gl.CULL_FACE); gl.bindVertexArray(AM.vao); gl.drawElements(gl.TRIANGLES, AM.count, AM.type, 0);
      this.stats.draws++;
    }
    this.preDepth(false); gl.colorMask(true, true, true, true); gl.depthRange(0, 1);
  }
  // The weapon's colour and the arms', at the depth laid down first (weaponDepth), among the solid things of the scene: before the samples are
  // put together (resolveScene), so their edges have MSAA. What's blended over the scene after - water, smoke, rain - and
  // the occlusion are kept off them by that depth (pastWeapon where a pass covers the whole screen)
  weaponColour(f) {
    const gl = this.gl, P = this.programs;
    gl.depthRange(0, VM_DEPTH);
    gl.enable(gl.CULL_FACE);
    this.mask(true); if (this.maskTex) { P.box.use().v2('uMask', 0.5, 1); P.skin.use().v2('uMask', 0.5, 1); }   // (held to the camera; no mask without TAA)
    P.box.use(); this.setCommon(P.box, this.vmViewProj);
    this.drawShapes(P.box, this.vmShapes); this.drawSheets(this.vmShapes, 0.5, this.vmViewProj, 1);
    const { fv, C, FA, AM } = this.vmArms(f);
    if (AM) {   // the player's own sleeves and hands, skinned and posed onto the weapon
      const PS = this.programs.skin; PS.use(); this.setCommon(PS, this.vmViewProj);
      gl.activeTexture(gl.TEXTURE6); gl.bindTexture(gl.TEXTURE_2D, this.boneTex); PS.i('uBones', 6);
      gl.activeTexture(gl.TEXTURE7); gl.bindTexture(gl.TEXTURE_2D, FA ? FA.albedo : C.albedo); PS.i('uAlbedo', 7);
      gl.activeTexture(gl.TEXTURE8); gl.bindTexture(gl.TEXTURE_2D, FA ? FA.normal : C.normal); PS.i('uNormalMap', 8);
      const T = TEAM_KIT[fv.team] || TEAM_KIT[0];
      PS.i('uRow', fv.row).v3('uCloth', T.cloth).v3('uGear', T.gear).v3('uBand', T.band).i('uFaction', fv.team === 1 ? 1 : 0);
      if (this.lodLive) PS.v4('uLodTint', this.highlight?.arms ? hlPulse() : this.highlight ? HL_DIM : NO_TINT);   // (not a soldier's tint left on the program)
      PS.f('uMud', 0); gl.uniform4fv(PS.u('uMarks[0]'), NO_MARKS);   // (the player's own arms: clean)
      PS.f('uFaceOn', faceCfg.off ? 0 : 1).v4('uFaceTone', PLAIN_FACE.tone).v4('uFacePaint', PLAIN_FACE.paint).v3('uEyeL', NO_EYE).v3('uEyeR', NO_EYE).f('uFaceMade', 0);   // (the player's own hands)
      gl.disable(gl.CULL_FACE);
      gl.bindVertexArray(AM.vao); gl.drawElements(gl.TRIANGLES, AM.count, AM.type, 0);
      this.stats.draws++; this.stats.tris += AM.count / 3;
      gl.enable(gl.CULL_FACE);
    }
    gl.disable(gl.CULL_FACE); gl.depthRange(0, 1);
    this.mask(false);
  }
  // a pass over the whole screen kept off the weapon: its triangle at the far end of the weapon's part of the depth buffer, so only what lies past that takes it
  pastWeapon(on) { const gl = this.gl; if (on) { gl.enable(gl.DEPTH_TEST); gl.depthRange(VM_DEPTH, VM_DEPTH); } else gl.depthRange(0, 1); }
  // With MSAA: its samples put together, colour and depth, once everything solid and the sky are drawn, and the rest of the frame - the occlusion,
  // the water, the panes, the smoke, the rain, none of which has edges of its own to smooth - drawn on the one sample. The
  // scene's target is left for the occlusion there in any case, and coming back to a multisampled one had a tiled GPU (every
  // Apple device, every phone) write it all out and read it all in again, twice: ~100 MB each way at 1885 x 1100 with 4 samples
  resolveScene() {
    const gl = this.gl, w = this.w, h = this.h;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.msFbo); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.sceneFbo);
    gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.sceneFbo);
  }
  // whose arms, and which: a mesh of their own once its maps are in (BF.renderer.fpOld = true: the body's, to compare)
  vmArms(f) {
    const fv = f.chars && f.chars.vm, C = fv && this.chars && this.chars.classes[fv.cls], FA = C && !this.fpOld && this.fpArms(C);
    return { fv, C, FA, AM: FA || (C && C.arms) };
  }
  // The deploy screen's soldier (docs/polish-plan.md 4a; main.js portraitSoldier): his row in the frame's soldiers and
  // his weapon's instances (portraitShapes) drawn at twice the size into a target of their own, by a camera framing him
  // and under a studio light of their own - the day's at noon, the sun from the front and a little to one side, no
  // fog, no lamps; he stands ~2 km off the map, so the shadow map has nothing of him and leaves him lit - then laid
  // over the canvas where main.js has room for him (portraitReq.rect, CSS pixels) by PORTRAIT_FS
  drawPortrait(f, ow, oh) {
    const gl = this.gl, P = this.programs, R = this.portraitReq, cs = cssSize(this.canvas);
    if (!cs.w || !cs.h || !this.chars) return;
    const kx = ow / cs.w, ky = oh / cs.h, ss = 2;
    const x0 = Math.round(R.rect.x * kx), y0 = Math.round(oh - (R.rect.y + R.rect.h) * ky), w = Math.round(R.rect.w * kx), h = Math.round(R.rect.h * ky);
    if (w < 16 || h < 16) return;
    let T = this.portraitT;
    if (!T || T.W < w * ss || T.H < h * ss) {   // (grown as needed, never shrunk: a window resize reallocates once)
      if (T) { gl.deleteTexture(T.tex); gl.deleteTexture(T.depth); gl.deleteFramebuffer(T.fbo); }
      const W = Math.ceil(w * ss / 64) * 64, H = Math.ceil(h * ss / 64) * 64;
      // (its depth a texture: PORTRAIT_FS's depth of field reads it)
      T = this.portraitT = { W, H, tex: this.colorTex(W, H), depth: gl.createTexture(), fbo: gl.createFramebuffer() };
      gl.bindTexture(gl.TEXTURE_2D, T.depth); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, W, H);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      gl.bindFramebuffer(gl.FRAMEBUFFER, T.fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, T.tex, 0);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, T.depth, 0);
    }
    const tw = w * ss, th = h * ss;
    gl.bindFramebuffer(gl.FRAMEBUFFER, T.fbo); gl.viewport(0, 0, tw, th);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true); gl.disable(gl.BLEND);
    // the camera: R.frame's half height and half width about its middle (at) in the frame, from straight ahead (+z) a
    // little above, looking slightly down
    const F = R.frame, fov = 0.6, t = Math.tan(fov / 2), d = Math.max(F.halfH / t, F.halfW / (t * (w / h)));
    const V = this._ptV ||= mat4.create(), Pm = this._ptP ||= mat4.create(), VP = this._ptVP ||= mat4.create();
    const eye = [F.at[0], F.at[1] + 0.22, F.at[2] + d];
    mat4.lookAt(V, eye, F.at, [0, 1, 0]); mat4.perspective(Pm, fov, w / h, 0.1, 40); mat4.multiply(VP, Pm, V);
    if (R.tags) {   // (where each tag's point lands, in CSS pixels: main.js lays the names there)
      const out = this.portraitTags ||= [];
      out.length = R.tags.length;
      R.tags.forEach(([x, y, z], i) => {
        const cx = VP[0] * x + VP[4] * y + VP[8] * z + VP[12], cy = VP[1] * x + VP[5] * y + VP[9] * z + VP[13], cw = VP[3] * x + VP[7] * y + VP[11] * z + VP[15];
        out[i] = { x: R.rect.x + (cx / cw * 0.5 + 0.5) * R.rect.w, y: R.rect.y + (0.5 - cy / cw * 0.5) * R.rect.h };
      });
    }
    const KEY = this._ptKey ||= (() => { const v = [0.55, 0.72, 0.42], l = Math.hypot(...v); return v.map((c) => c / l); })();
    const studio = (p) => {   // (the frame's common uniforms, then the studio's in their place)
      p.use(); this.setCommon(p, VP);
      p.v3('uCamPos', eye).v3('uSunDir', KEY).v3('uSunColor', [2.6, 2.38, 2.05]).v3('uAmbSky', [0.36, 0.39, 0.44]).v3('uAmbGnd', [0.22, 0.2, 0.17])
        .v3('uFlashAmb', [0, 0, 0]).f('uFogDensity', 0).f('uNight', 0).f('uCloud', 0).i('uNumLights', 0).f('uRain', 0);
      if (p.u('uUnder')) p.f('uUnder', 0);
    };
    gl.enable(gl.CULL_FACE);
    studio(P.box); P.box.v2('uMask', 0, 0);
    this.drawShapes(P.box, this.portraitShapes);
    this.portraitPass = studio; this.drawCharacters(f.chars, false); this.portraitPass = null;
    // laid over the canvas
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(x0, y0, w, h);
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, T.depth);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, T.tex);
    // depth of field (3g): sharp at the nearest soldier's chest (the MVP in front of a line-up; the one soldier), what's
    // nearer or further going soft - his own hands and gun a little, the two behind more (R.dof false: off)
    let focus = d;
    if (R.tags?.length) focus = Math.min(...R.tags.map(([x, y, z]) => Math.hypot(x - eye[0], y - 0.5 - eye[1], z - eye[2])));
    P.portrait.use().i('uTex', 0).i('uDepth', 1).v2('uScale', tw / T.W, th / T.H).f('uExposure', 0.72)
      .v4('uDof', [this.portraitDof === false || R.dof === false ? 0 : 1, focus, 0.1, 40]).v2('uTexel', 1 / T.W, 1 / T.H).f('uAspect', w / h);
    gl.bindVertexArray(this.fsTri); gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.BLEND);
    this.stats.draws += 2;
  }
  // TAA's reactive mask written (MASK_ON) or not by what's drawn next; the scene's framebuffer bound. Nothing without TAA
  coverage(on, would = true) { this.gl[on ? 'enable' : 'disable'](this.gl.SAMPLE_ALPHA_TO_COVERAGE); if (this.rehearsal) this.rehearsal.coverage = would; }   // (edges by coverage under MSAA; would: with samples it would be)
  mask(on) { if (this.maskTex) this.gl.drawBuffers(on ? MASK_ON : MASK_OFF); }
  // What stands round the water mirrored in it (WATER_FS mirror): a ray a pixel through the scene's own picture, so only
  // what's on the screen - the rest is the sky, its clouds and a dark bank. The steps by preset and quality step (q.reflect:
  // none from relief 3), desktops alone, and only with water in view that isn't ice; the scene's colour and depth are
  // copied while its target is left for the occlusion. Settings > Post effects (postFx.reflect), BF.bench pass 'reflect'
  planReflect(f, sk) {
    if (!this.q.reflect || (this.postFx || POST_DEFAULTS).reflect === false || sk.reflect || sk.water || f.overhead || this.under || !this.hdr || !this.halfPart || !this.map || !this.reflT) return 0;
    if ((this.beamDevice || deviceClass()) !== 'desktop' || this.biomePal().snow > 0 || !this.waterShown(sk)) return 0;
    return this.q.reflect;
  }
  copyColour() {   // the scene's colour copied out at half size, for the water, which is drawn into it
    const gl = this.gl, w = this.w, h = this.h, T = this.reflT;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.sceneFbo); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, T.fbo);
    gl.blitFramebuffer(0, 0, w, h, 0, 0, w >> 1, h >> 1, gl.COLOR_BUFFER_BIT, gl.LINEAR);
    this.reflSrc = { tex: T.tex, u: (w >> 1) / T.w, v: (h >> 1) / T.h };
  }
  // the wet tiles the view holds, into the water's index list (once a frame); whether there are any
  waterShown(sk = this.skip || {}) {
    const T = this.water;
    if (T.at === this.frameNo && T.atVP === this.viewProj) return T.shown > 0;
    if (T.wetFor !== this.map) this.waterTiles(null);
    let n = 0;   // (BF.bench 'waterTiles': the whole plane, as before)
    for (let k = 0; k < T.tiles.length; k++) {
      const t = T.tiles[k];
      if (sk.waterTiles || (t.wet && this.sphereVisible((t.x0 + t.x1) / 2, 0, (t.z0 + t.z1) / 2, t.r || T.r))) for (let q = 0; q < 6; q++) T.idx[n++] = k * 6 + q;
    }
    T.at = this.frameNo; T.atVP = this.viewProj; T.shown = n;
    return n > 0;
  }
  drawAO(ao = true, beams = null, refl = 0) {   // (beams: the frame's sun beams, marched while the scene's target is left anyway; ao false: them alone; refl: the colour copied for the water's reflections too)
    const gl = this.gl, P = this.programs, H = this.halfPart, w = this.w, h = this.h, E = this.E;
    if (!H || !this.aoT) return;
    this.pmark(ao ? 'ao' : beams ? 'beams' : 'water');
    const hw = Math.max(1, (w + 1) >> 1), hh = Math.max(1, (h + 1) >> 1), scene = this.sceneFbo;
    if (refl) this.copyColour();
    this.copyDepth();
    const Pr = this.proj;
    gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST); gl.depthMask(false);
    if (beams) { if (beams.cones) this.marchCones(beams); else this.marchBeams(beams); }
    if (!ao) { gl.bindFramebuffer(gl.FRAMEBUFFER, scene); gl.viewport(0, 0, w, h); gl.enable(gl.DEPTH_TEST); return; }
    this.pmark('ao');
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.aoT.fbo); gl.viewport(0, 0, hw, hh);
    gl.activeTexture(gl.TEXTURE12); gl.bindTexture(gl.TEXTURE_2D, H.depthCopy);
    P.ao.use().i('uDepth', 12).i2('uMax', w - 1, h - 1).v4('uProj', [Pr[0], Pr[5], Pr[8], Pr[9]]).v2('uZ', Pr[10], Pr[14])
      .f('uPxR', Pr[5] * h * 0.5).f('uRadius', this.aoRadius ?? 1.0).f('uStrength', this.aoStrength ?? 4.0)
      .m4('uView', this.view).v3('uSunDir', E.light).v3('uCamPos', this.camPos).m4('uShadowMat', this.shadowMat).i('uShadow', 14)
      .f('uContact', this.contactLen ?? 0.5).f('uSunK', (1 - E.night) * (1 - 0.75 * E.cloud) * Math.min(1, Math.max(0, E.light[1]) * 6));
    gl.activeTexture(gl.TEXTURE14); gl.bindTexture(gl.TEXTURE_2D, this.shadowTex);
    gl.bindVertexArray(this.fsTri); gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindFramebuffer(gl.FRAMEBUFFER, scene); gl.viewport(0, 0, w, h);
    this.pastWeapon(true); gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.DST_COLOR, gl.ZERO, gl.ZERO, gl.ONE);   // (colour times the occlusion; alpha as it was)
    gl.activeTexture(gl.TEXTURE13); gl.bindTexture(gl.TEXTURE_2D, this.aoT.tex);
    P.aoApply.use().i('uDepth', 12).i('uAO', 13).i2('uHalfMax', hw - 1, hh - 1).v2('uNearFar', this.nearFar[0], this.nearFar[1]);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.BLEND); this.pastWeapon(false);
  }
  // Sun beams (beams.js, BEAMS_FS / BEAMS_APPLY_FS): planBeams says whether the frame has any, marchBeams works them out
  // into the half-size particles' target (free until the particles) while the scene's target is already left for the
  // occlusion - leaving it and coming back is a good part of what a pass costs, with MSAA most of all - and applyBeams
  // adds them to the scene, after the water and before the glass and the smoke, so the smoke covers them. Switches:
  // Settings > Post effects (postFx.beams), BF.bench pass 'beams'
  planBeams(f, cam, sk) {
    const now = performance.now(), dt = Math.min(0.1, (now - (this._beamT || now)) / 1000), E = this.E; this._beamT = now;
    const steps = this.beamStepsNow(), c = this.camPos;
    const S = this.beams ||= {};
    if (!steps && !(S.k > 0)) return null;
    const plan = beamPlan(S, { steps, div: this.q.beamDiv || 2, sun: beamSun(E), open: openAir(E, this.map ? this.biomePal().sand : 0), fov: cam.fov,
      room: this.rooms?.map === this.map && this.roomTex ? houseNear(this.rooms.houses, c[0], c[2]) : 0,
      off: !!f.overhead || !!this.under || !this.hdr || !this.halfPart }, dt);
    return sk.beams ? null : plan;
  }
  // The night's light in the air: cones under the street lamps (f.lamps: { x, y, z, cr, cg, cb, i0, haze: one of CONES'
  // kinds, occ }) and ahead of the frame's spot lights that have a haze (f.lights). Only when the sun beams have nothing to
  // draw: they share the target, the quality steps, the switch and the bench pass
  beamStepsNow() { return (this.postFx || POST_DEFAULTS).beams === false ? 0 : beamSteps(this.q, this.beamDevice || deviceClass()); }
  conesOn() { return this.beamStepsNow() > 0 || this.cones?.k > 0; }   // (whether main.js need gather the lamps at all)
  planCones(f, cam, sk) {
    const E = this.E, S = this.cones ||= {}, now = performance.now(), dt = Math.min(0.1, (now - (this._coneT || now)) / 1000); this._coneT = now;
    if (!(E.night > CONES.dark[0]) && !(S.k > 0)) return null;
    const steps = this.beamStepsNow();
    if (!steps && !(S.k > 0)) return null;
    const plan = conePlan(S, { steps, div: this.q.beamDiv || 2, air: coneAir(E, this.map ? this.biomePal().sand : 0), fog: E.fog, eye: this.camPos, fov: cam.fov, spots: f.lights, lamps: f.lamps,
      seen: this._seen ||= (x, y, z, r) => this.sphereVisible(x, y, z, r), off: !!f.overhead || !!this.under || !this.hdr || !this.halfPart }, dt);
    return sk.beams ? null : plan;
  }
  marchCones(plan) {   // (as marchBeams: the depth copied, depth test and writes and blending off; leaves its own target bound)
    const gl = this.gl, P = this.programs.cone, H = this.halfPart, w = this.w, h = this.h, Pr = this.proj, W = Math.ceil(w / plan.div), HH = Math.ceil(h / plan.div);
    this.pmark('beams');
    gl.bindFramebuffer(gl.FRAMEBUFFER, H.fbo); gl.viewport(0, 0, W, HH);
    gl.clearColor(0, 0, 0, 1000); gl.clear(gl.COLOR_BUFFER_BIT);
    P.use().i('uDepth', 12).i2('uMax', w - 1, h - 1).i('uDiv', plan.div).i('uSteps', plan.steps).v4('uProj', [Pr[0], Pr[5], Pr[8], Pr[9]]).v2('uZ', Pr[10], Pr[14]).m4('uView', this.view).v3('uCamPos', this.camPos);
    gl.activeTexture(gl.TEXTURE12); gl.bindTexture(gl.TEXTURE_2D, H.depthCopy);
    gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ONE, gl.ZERO);   // (light added up; alpha is the pixel's distance)
    gl.enable(gl.SCISSOR_TEST); gl.bindVertexArray(this.fsTri);
    const box = plan.box = [W, HH, 0, 0], occ = (this._coneOcc ||= new Float32Array(8)), DOWN = (this._down ||= [0, -1, 0]);
    for (const { L, k } of plan.cones) {
      const C = L.haze, lamp = !L.dir, dir = lamp ? DOWN : L.dir, cos = C.cos, r = C.r, y = L.y + (C.up || 0), i = (lamp ? L.i0 : L.i) * k, dim = C.dim || 0;
      const R = coneRect(this.viewProj, L.x, y, L.z, dir, cos, r);
      if (!R || !(i > 0)) continue;
      const x0 = Math.max(0, Math.floor((R[0] * 0.5 + 0.5) * W) - 2), y0 = Math.max(0, Math.floor((R[1] * 0.5 + 0.5) * HH) - 2), x1 = Math.min(W, Math.ceil((R[2] * 0.5 + 0.5) * W) + 2), y1 = Math.min(HH, Math.ceil((R[3] * 0.5 + 0.5) * HH) + 2);
      box[0] = Math.min(box[0], x0); box[1] = Math.min(box[1], y0); box[2] = Math.max(box[2], x1); box[3] = Math.max(box[3], y1);
      let t0 = 0, t1 = 0; occ[0] = occ[4] = 1; occ[2] = occ[6] = 0;   // (x0 > x1: no blocker)
      if (L.occ?.[0]) { for (let j = 0; j < 4; j++) occ[j] = L.occ[0][j]; t0 = L.occ[0][4]; }
      if (L.occ?.[1]) { for (let j = 0; j < 4; j++) occ[4 + j] = L.occ[1][j]; t1 = L.occ[1][4]; }
      gl.scissor(x0, y0, x1 - x0, y1 - y0);
      P.v4('uPos', [L.x, y, L.z, r]).v4('uDir', [dir[0], dir[1], dir[2], cos]).v3('uShape', [C.soft, dim, dim * 3 + 0.01]).v3('uCol', [L.cr * i, L.cg * i, L.cb * i]).v2('uOccTop', t0, t1);
      gl.uniform4fv(P.u('uOcc[0]'), occ);
      gl.drawArrays(gl.TRIANGLES, 0, 3); this.stats.draws++;
    }
    gl.disable(gl.SCISSOR_TEST); gl.disable(gl.BLEND);
  }
  // the scene's depth copied out, once a frame: nothing drawn after the solid things writes any
  copyDepth() {
    if (this.depthAt === this.frameNo) return;
    this.depthAt = this.frameNo;
    const gl = this.gl, w = this.w, h = this.h;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.sceneFbo); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.halfPart.copyFbo);
    gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.DEPTH_BUFFER_BIT, gl.NEAREST);
  }
  marchBeams(plan) {   // (the depth copied, depth test and writes and blending off; leaves its own target bound)
    const gl = this.gl, P = this.programs, H = this.halfPart, w = this.w, h = this.h, Pr = this.proj, tx = this.roomTex, rooms = plan.room > 0 && tx;
    this.pmark('beams');
    gl.bindFramebuffer(gl.FRAMEBUFFER, H.fbo); gl.viewport(0, 0, Math.ceil(w / plan.div), Math.ceil(h / plan.div));
    P.beams.use().i('uDepth', 12).i2('uMax', w - 1, h - 1).i('uDiv', plan.div).i('uSteps', plan.steps).v4('uProj', [Pr[0], Pr[5], Pr[8], Pr[9]]).v2('uZ', Pr[10], Pr[14])
      .m4('uView', this.view).v3('uSunDir', this.E.light).v3('uCamPos', this.camPos).m4('uShadowMat', this.shadowMat).i('uShadow', 0)
      .v2('uAir', plan.open, rooms ? plan.room : 0).f('uReach', plan.reach).i('uRoomIx', 13).i('uRoomTx', 14)
      .v4('uRoomO', rooms ? [this.map.size / 2, 1 / ROOM_STEP, 1 / this.rooms.h, 1] : [0, 0, 0, 0]);
    const t = tx || this.roomBlank || (this.roomBlank = this.makeRoomTex(null));
    gl.activeTexture(gl.TEXTURE12); gl.bindTexture(gl.TEXTURE_2D, H.depthCopy);
    gl.activeTexture(gl.TEXTURE13); gl.bindTexture(gl.TEXTURE_2D, t.ix);
    gl.activeTexture(gl.TEXTURE14); gl.bindTexture(gl.TEXTURE_2D, t.tx);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.shadowTex);
    gl.bindVertexArray(this.fsTri); gl.drawArrays(gl.TRIANGLES, 0, 3);
    this.stats.draws++;
  }
  applyBeams(plan) {
    const gl = this.gl, P = this.programs, H = this.halfPart, E = this.E, d = plan.div, B = plan.box, S = E.sunColor;
    if (B && B[2] <= B[0]) return;   // (cones, none of them in view after all)
    this.pmark('beams');
    if (B) { gl.enable(gl.SCISSOR_TEST); gl.scissor(B[0] * d, B[1] * d, (B[2] - B[0]) * d, (B[3] - B[1]) * d); }
    gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ZERO, gl.ONE); this.pastWeapon(true);   // (light added; alpha, the open-sky mask, as it was)
    gl.activeTexture(gl.TEXTURE12); gl.bindTexture(gl.TEXTURE_2D, H.depthCopy);
    gl.activeTexture(gl.TEXTURE13); gl.bindTexture(gl.TEXTURE_2D, H.tex);
    P.beamsApply.use().i('uDepth', 12).i('uBeams', 13).i2('uMaxB', Math.ceil(this.w / d) - 1, Math.ceil(this.h / d) - 1).i('uDiv', d).v2('uNearFar', this.nearFar[0], this.nearFar[1])
      .v3('uCol', B ? [1, 1, 1] : [S[0], S[1] * 0.96, S[2] * 0.88]).f('uCap', B ? CONES.cap : BEAMS.cap);
    gl.bindVertexArray(this.fsTri); gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (B) gl.disable(gl.SCISSOR_TEST);
    this.pastWeapon(false); gl.activeTexture(gl.TEXTURE0);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    this.stats.draws++;
  }
  drawParticles(parts, cam) {
    const gl = this.gl, P = this.programs, sk = this.skip || {};
    const pc = Math.min(parts.count, this.parts.capacity);
    this.sendOver(this.parts, parts.data, pc * PART_STRIDE, this.parts.capacity * PART_STRIDE * 4);
    const box = this.halfParticles !== false && !this.light && !sk.partFull && this.halfPart ? this.softCover(parts.data, pc, cam) : null;
    P.part.use(); this.setCommon(P.part, this.viewProj); P.part.f('uPartCap', this.q.partCap || 0).f('uPxK', 2 * Math.tan(cam.fov / 2) / Math.max(1, this.h));
    P.part.v3('uCamRight', this.camRight).v3('uCamUp', this.camUp);
    gl.bindVertexArray(this.parts.vao);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    if (!box) {
      P.part.i('uPartSplit', 0);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, pc);
      this.stats.draws++; this.halfUsed = false;
      return;
    }
    this.halfUsed = true;
    const H = this.halfPart, w = this.w, h = this.h, hw = Math.max(1, (w + 1) >> 1), hh = Math.max(1, (h + 1) >> 1);
    const scene = this.sceneFbo;
    const [x0, y0, x1, y1] = box;   // full-size pixels, even
    // the scene's depth, copied
    if (this.depthAt !== this.frameNo) {   // (the occlusion's, else just the puffs' box)
      const bx1 = Math.min(w, x1), by1 = Math.min(h, y1);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, scene); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, H.copyFbo);
      gl.blitFramebuffer(x0, y0, bx1, by1, x0, y0, bx1, by1, gl.DEPTH_BUFFER_BIT, gl.NEAREST);
    }
    // the half target: cleared, given the farthest depth of each 2x2
    gl.bindFramebuffer(gl.FRAMEBUFFER, H.fbo);
    gl.viewport(0, 0, hw, hh);
    gl.enable(gl.SCISSOR_TEST); gl.scissor(Math.max(0, (x0 >> 1) - 1), Math.max(0, (y0 >> 1) - 1), ((x1 - x0) >> 1) + 2, ((y1 - y0) >> 1) + 2);   // (a texel more round: the composite's bilinear reads reach it)
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.disable(gl.BLEND); gl.colorMask(false, false, false, false); gl.depthMask(true); gl.depthFunc(gl.ALWAYS);
    // (units 12-14: nothing else uses them; 0 is the shadow map's, bound once a frame by setCommon)
    gl.activeTexture(gl.TEXTURE12); gl.bindTexture(gl.TEXTURE_2D, H.depthCopy);
    P.partDown.use().i('uDepth', 12).i2('uMax', w - 1, h - 1);
    gl.bindVertexArray(this.fsTri); gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.colorMask(true, true, true, true); gl.depthMask(false); gl.depthFunc(gl.LEQUAL);
    // the puffs into it
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    P.part.use().i('uPartSplit', 1);
    gl.bindVertexArray(this.parts.vao); gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, pc);
    // laid over the scene
    gl.bindFramebuffer(gl.FRAMEBUFFER, scene);
    gl.viewport(0, 0, w, h); gl.scissor(x0, y0, x1 - x0, y1 - y0);
    this.pastWeapon(true);
    gl.activeTexture(gl.TEXTURE13); gl.bindTexture(gl.TEXTURE_2D, H.depth);
    gl.activeTexture(gl.TEXTURE14); gl.bindTexture(gl.TEXTURE_2D, H.tex); gl.activeTexture(gl.TEXTURE0);
    P.partUp.use().i('uDepth', 12).i('uHalfDepth', 13).i('uPart', 14).i2('uHalfMax', hw - 1, hh - 1).v2('uNearFar', this.nearFar[0], this.nearFar[1]);
    gl.bindVertexArray(this.fsTri); gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.SCISSOR_TEST); this.pastWeapon(false);
    // the rest, full size
    P.part.use().i('uPartSplit', 2);
    gl.bindVertexArray(this.parts.vao); gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, pc);
    this.stats.draws += 4;
  }
  // The box round the soft puffs in pixels, or null when they cover too little of the screen to be worth the half path
  // (halfCover screens; a fifth less once on it, so a cloud at the limit doesn't go to and fro)
  softCover(d, n, cam) {
    const w = this.w, h = this.h, c = softCoverage(d, n, this.viewProj, this.camPos, 1 / Math.tan(cam.fov / 2), h / w, this.nearFar[0], this.q.partCap || 0);
    this.softCoverLast = c[0];
    if (c[0] < (this.halfCover ?? HALF_COVER) * (this.halfUsed ? 0.8 : 1)) return null;
    const b = this.halfBox || (this.halfBox = [0, 0, 0, 0]);
    b[0] = Math.max(0, Math.floor((c[1] + 1) * 0.25 * w) * 2 - 2); b[1] = Math.max(0, Math.floor((c[2] + 1) * 0.25 * h) * 2 - 2);
    b[2] = Math.min(w + (w & 1), Math.ceil((c[3] + 1) * 0.25 * w) * 2 + 2); b[3] = Math.min(h + (h & 1), Math.ceil((c[4] + 1) * 0.25 * h) * 2 + 2);
    return b[2] > b[0] && b[3] > b[1] ? b : null;
  }

  // The cloud dome (CLOUD_FS): a square texture of sky directions, ray-marched a quarter at a time (one band of rows a
  // frame), so the cost is a fixed slice of a texture rather than the sky's share of the screen. Rebuilt whole when
  // it's (re)made. skip: leave it as it is.
  // The ground's pictures (TERRAIN_BAKED_FS): what the simple ground comes to anywhere on the map before weather and light, painted by its
  // own shader from straight above, GROUND_LOT tiles a frame; till all of it is there the ground is worked out as before. Where
  // the land changes (a crater) its tiles are painted again
  groundDirty(x0 = -Infinity, z0 = -Infinity, x1 = Infinity, z1 = Infinity) {
    const B = this.ground; if (!B) return;
    const N = GROUND_PX / GROUND_TILE, at = (v) => Math.max(0, Math.min(N - 1, Math.floor((v / MAP_SIZE + 0.5) * N)));
    if (x0 === -Infinity) B.whole = false;
    for (let j = at(z0); j <= at(z1); j++) for (let i = at(x0); i <= at(x1); i++) if (!B.todo.includes(j * N + i)) B.todo.push(j * N + i);
    if (B.whole) B.after = performance.now() + GROUND_WAIT;
  }
  dropGround() { const B = this.ground, gl = this.gl; if (!B) return; for (const t of B.tex) gl.deleteTexture(t); gl.deleteFramebuffer(B.fbo); this.ground = null; }
  bakeGround(f) {
    const gl = this.gl, P = this.programs;
    if (!this.q.lean || this.skip?.baked) return;
    if (!P.terrainBake) Object.assign(P, makePrograms(gl, Object.fromEntries(BAKED.map((k) => [k, PROGRAMS[k]])), SH.withHead));
    if (this.roadPending || !this.padData || !BAKED.every((k) => P[k].ready())) return;
    let B = this.ground;
    if (!B) {
      B = this.ground = { fbo: gl.createFramebuffer(), tex: [], todo: [], whole: false, after: 0 };
      gl.bindFramebuffer(gl.FRAMEBUFFER, B.fbo);
      const levels = Math.log2(GROUND_PX) + 1, aniso = gl.getExtension('EXT_texture_filter_anisotropic');
      [gl.SRGB8_ALPHA8, gl.RGBA8].forEach((fmt, i) => {
        const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + GROUND_UNIT + i); gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, levels, fmt, GROUND_PX, GROUND_PX);
        for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
        if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, i ? 2 : 4);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t, 0); B.tex.push(t);
      });
      gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
      this.groundDirty();
    }
    if (!B.todo.length || (B.whole && performance.now() < B.after)) return;
    gl.bindFramebuffer(gl.FRAMEBUFFER, B.fbo); gl.viewport(0, 0, GROUND_PX, GROUND_PX);
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND); gl.enable(gl.SCISSOR_TEST);
    const PT = P.terrainBake.use(), M = this._groundVP ||= new Float32Array(16);   // (x and z to the picture's two sides, no depth)
    M[0] = M[9] = 2 / MAP_SIZE; M[15] = 1;
    this.setCommon(PT, M); this.bindHeightF(PT); PT.i('uPuddles', 0);
    this.groundUniforms(PT, f, true);
    gl.bindVertexArray(this.terrain.vao);
    const N = GROUND_PX / GROUND_TILE, w = MAP_SIZE / N, hw = (TERRAIN_CHUNK * MAP_SIZE) / MAP_RES / 2;
    for (let n = Math.min(this.calm ? GROUND_LOT * 4 : GROUND_LOT, B.todo.length); n > 0; n--) {
      const t = B.todo.shift(), i = t % N, j = (t - i) / N, x = (i + 0.5) * w - MAP_SIZE / 2, z = (j + 0.5) * w - MAP_SIZE / 2;
      gl.scissor(i * GROUND_TILE, j * GROUND_TILE, GROUND_TILE, GROUND_TILE);
      this.chunkRuns(null, undefined, (c) => Math.abs(c.x - x) < w / 2 + hw && Math.abs(c.z - z) < w / 2 + hw, 0, Infinity);
    }
    if (!B.todo.length) { B.tex.forEach((t, i) => { gl.activeTexture(gl.TEXTURE0 + GROUND_UNIT + i); gl.bindTexture(gl.TEXTURE_2D, t); gl.generateMipmap(gl.TEXTURE_2D); }); B.whole = true; }
    gl.activeTexture(gl.TEXTURE0); gl.disable(gl.SCISSOR_TEST); gl.enable(gl.DEPTH_TEST); gl.enable(gl.CULL_FACE); gl.bindVertexArray(null);
  }
  // what the ground's programs are given besides the frame's own: the map's flags, fields, palette and pictures
  groundUniforms(PT, f, pads) {
    const gl = this.gl;
    gl.uniform4fv(PT.u('uFlags[0]'), f.flags);
    { const t = this.map.town; gl.uniform3f(PT.u('uTown'), t ? t.x : 0, t ? t.z : 0, t ? t.r : 0); }
    gl.uniform4fv(PT.u('uPlots[0]'), this.plotData());
    gl.uniform3fv(PT.u('uPal[0]'), this.biomePal().ground);
    gl.uniform4fv(PT.u('uOverlay'), this.overlay);   // (the level editor's; zeros in the game)
    gl.activeTexture(gl.TEXTURE10); gl.bindTexture(gl.TEXTURE_2D, this.overlayTex()); PT.i('uEdTex', 10);
    if (pads) gl.uniform4fv(PT.u('uPads[0]'), this.padData); PT.i('uPadCount', pads ? this.padCount : 0).i('uPadIx', PAD_UNIT); gl.activeTexture(gl.TEXTURE0 + PAD_UNIT); gl.bindTexture(gl.TEXTURE_2D, this.padIx);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, this.fxTex);
    PT.i('uGroundFx', 2).f('uMapSize', MAP_SIZE);
    gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, this.detailTex); PT.i('uDetail', 4);
    gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, this.fieldTex); PT.i('uFields', 3);
    gl.activeTexture(gl.TEXTURE6); gl.bindTexture(gl.TEXTURE_2D, this.vegTex); PT.i('uVeg', 6);
    gl.activeTexture(gl.TEXTURE5); gl.bindTexture(gl.TEXTURE_2D, this.roadTex); PT.i('uRoad', 5);
    gl.uniform4f(PT.u('uExt'), 1 / MAP_SIZE, 1 / MAP_SIZE, 0.5, 0.5); PT.f('uLine', this.showCombatLine ? this.map.playBound : 0);   // (the level editor's: the combat area's line on the ground)
  }

  drawCloudDome(skip) {
    const gl = this.gl, P = this.programs, size = this.q.clouds || 768;
    let D = this.cloudDome;
    if (!D || D.size !== size) {
      if (D) { gl.deleteTexture(D.tex); gl.deleteFramebuffer(D.fbo); }
      const tex = this.colorTex(size, size), fbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      D = this.cloudDome = { tex, fbo, size, band: 0, n: 0, full: true };
    }
    // another hour or weather at once (another match, a new round, the console): the clouds as they were lit then mustn't linger
    const E = this.E, now = D.now, light = E.sunColor[1] + E.ambSky[1] * 4;
    if (now && !skip && (Math.abs(light - now.light) > 0.12 * Math.max(light, now.light) || Math.abs(E.cloud - now.cloud) > 0.06)) D.full = true;
    if (skip && !D.full) return;
    if (D.full || !D.band) D.now = { light, cloud: E.cloud };
    gl.bindFramebuffer(gl.FRAMEBUFFER, D.fbo);
    gl.viewport(0, 0, size, size);
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
    // an eighth of it a frame: clouds drift too slowly to show it (on phones the march was a tenth of a frame)
    const bands = 8;
    if (!D.full) { const h = Math.ceil(size / bands); gl.enable(gl.SCISSOR_TEST); gl.scissor(0, (D.band % bands) * h, size, h); D.band = (D.band + 1) % bands; }
    P.clouds.use(); this.setCommon(P.clouds, this.viewProj);
    gl.bindVertexArray(this.fsTri);
    // each time round looks at other places in its texels and steps and is laid over the ones before, a sixth of it: the clouds' edges
    // come out as the mean of a dozen looks for the price of one. A new dome takes DOME_FIRST at once
    gl.enable(gl.BLEND); gl.blendFunc(gl.CONSTANT_ALPHA, gl.ONE_MINUS_CONSTANT_ALPHA);
    const lay = (share) => { const k = D.n; P.clouds.v3('uJit', [(0.5 + k * 0.7549) % 1 - 0.5, (0.5 + k * 0.5698) % 1 - 0.5, (0.125 + k * 0.6180) % 1]); gl.blendColor(0, 0, 0, share); gl.drawArrays(gl.TRIANGLES, 0, 3); };
    if (D.full) for (let i = 1; i <= DOME_FIRST; i++, D.n++) lay(1 / i);
    else { lay(this.hdr ? 1 / 6 : 1 / 3); if (D.band === 0) D.n++; }   // (band has moved on already: 0 is the last of a round)
    gl.disable(gl.BLEND);
    gl.disable(gl.SCISSOR_TEST); gl.enable(gl.DEPTH_TEST);
    if (D.full) D.band = 0;
    D.full = false;
  }

  // ---------------- daylight in the houses (roomlight.js) ----------------
  // the two textures for this map's light maps (blank 1x1 ones with none: a sampler must have one bound)
  makeRoomTex(m) {
    const gl = this.gl, tex = (ifmt, w, h, fmt, type, data, filter) => {
      const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texImage2D(gl.TEXTURE_2D, 0, ifmt, w, h, 0, fmt, type, data); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return t;
    };
    gl.activeTexture(gl.TEXTURE13);
    const ix = tex(gl.R8UI, m ? m.n : 1, m ? m.n : 1, gl.RED_INTEGER, gl.UNSIGNED_BYTE, m ? m.index : new Uint8Array(1), gl.NEAREST);
    const tx = tex(gl.RGBA16F, m ? ROOM_W : 1, m ? m.h : 1, gl.RGBA, gl.HALF_FLOAT, m ? m.data : new Uint16Array(4), gl.LINEAR);
    return { ix, tx };
  }
  // a frame's share of working them out, and what changed sent to the GPU; every house at once on a new map
  // ahead: a frame that draws nothing, the shaders still on their way: a house worked out, nothing sent to the card
  updateRooms(alive, ahead = false) {
    if (!this.map?.buildings || !alive) return;
    const gl = this.gl;
    if (this.rooms?.map !== this.map) {
      this.rooms = new RoomLight(this.map);
      if (this.roomTex) { gl.deleteTexture(this.roomTex.ix); gl.deleteTexture(this.roomTex.tx); this.roomTex = null; }
    }
    const m = this.rooms, c = this.camPos, sun = this.E?.sun;
    if (!m.houses.length) return;
    const each = (h) => {
      if (!this.roomTex) return;   // (made whole below)
      const rows = h.nz * h.floors * 2, u = this.roomUp?.length >= h.nx * rows * 4 ? this.roomUp : (this.roomUp = new Uint16Array(h.nx * rows * 4));
      for (let j = 0; j < rows; j++) { const o = ((h.v + j) * ROOM_W + h.u) * 4; u.set(m.data.subarray(o, o + h.nx * 4), j * h.nx * 4); }
      gl.activeTexture(gl.TEXTURE14); gl.bindTexture(gl.TEXTURE_2D, this.roomTex.tx);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, h.u, h.v, h.nx, rows, gl.RGBA, gl.HALF_FLOAT, u, 0);
      gl.activeTexture(gl.TEXTURE0);
    };
    m.step(alive, sun && sun[1] > 0 ? sun : null, this.roomTex || ahead ? 1 : 3, each, c ? m.at(c[0], c[2]) : -1, this.roomTex ? ROOM_MS : 3);
    if (!ahead && !this.roomTex && !m.job && !m.houses.some((h) => h.dirty === 2)) this.roomTex = this.makeRoomTex(m);
  }

  // ---------------- per-frame ----------------
  // The uniforms every world shader shares. They hold for the whole frame, and uniforms are the program's own state,
  // so a program already given them this frame for this view keeps them: only uViewProj goes again (a pass may
  // have drawn its shadows with the light's) and the shadow textures are bound (texture units are shared by all).
  // (~12 calls a frame, ~40 uniform uploads each: the bulk of them repeats.)
  // A depth pre-pass is laid a hair further off than what's then drawn over it: two programs work the same place out a last digit
  // apart on Direct3D, whatever `invariant` says, and what fell behind its own depth would be left out
  preDepth(on) {
    const gl = this.gl;
    if (on) { gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(0.05, 4); } else { gl.polygonOffset(0, 0); gl.disable(gl.POLYGON_OFFSET_FILL); }
  }
  setCommon(p, viewProj) {
    if (p.parts) { p.vp = viewProj; p.ver++; return; }   // (eachPart)
    const gl = this.gl, E = this.E;
    this.cloudTex();
    p.m4('uViewProj', viewProj);
    if (p._commonFrame !== this.frameNo || p._commonVP !== viewProj) {
    p._commonFrame = this.frameNo; p._commonVP = viewProj;
    p.v3('uSunDir', E.light).v3('uCelestial', E.sun).v3('uSunColor', E.sunColor).v3('uCamPos', this.camPos)
      .v3('uSkyZen', E.zen).v3('uSkyHor', E.hor).v3('uSunGlow', E.glow).v3('uAmbSky', E.ambSky).v3('uAmbGnd', E.ambGnd).v3('uFlashAmb', E.flashAmb)
      .f('uNight', E.night).f('uCloud', E.cloud).f('uWet', E.wet).f('uRain', E.rain).v4('uWind', E.wind).v4('uDrift', this.drift || [0, 0, 0, 0])
      .f('uTime', this.time).m4('uShadowMat', this.shadowMat).f('uShadowTexel', 1 / this.shadowSize).f('uShadowSoft', this.q.softShadow ? 1 : 0).f('uFogDensity', E.fog * (1 - Math.min(1, (this.overhead || 0) * 3) * 0.96) * (this.fogScale ?? 1))   // (fogScale: the level editor's fog toggle, 1 in the game).f('uUnder', this.under || 0)
      .i('uNumLights', this.numLights).f('uSnow', this.map ? this.biomePal().snow : 0).f('uSnowLine', this.map ? this.biomePal().snowLine : 0).f('uSand', this.map ? this.biomePal().sand : 0).f('uRocky', this.map ? this.biomePal().rocky : 0);
    if (this.numLights) {
      gl.uniform4fv(p.u('uLightPos[0]'), this.lightPos); gl.uniform4fv(p.u('uLightCol[0]'), this.lightCol); gl.uniform4fv(p.u('uLightDir[0]'), this.lightDir);
      const lo = p.u('uLightOcc[0]'); if (lo) { gl.uniform4fv(lo, this.lightOcc); gl.uniform2fv(p.u('uLightOccTop[0]'), this.lightOccTop); }
      gl.uniform4uiv(p.u('uLightGrid[0]'), this.lightGrid); p.v3('uLightGridO', this.lightGridO);
      p.f('uLampExp', this.hdr ? E.exposure : Math.min(1.6, E.exposure * 1.2));   // (as the composite's uExposure)
    }
    p.v4('uMist', this.mist.a).v4('uMistY', this.mist.b);
    p.i('uCloudT', CLOUD_UNIT).i('uShadow', 0).i('uShadowPrev', 9).f('uShadowFade', this.shadowFade ?? 1).m4('uShadowMatPrev', this.shadowMatPrev);
    if (p.u('uHdA')) {   // (the terrain and the boxes: the HD pack's arrays, or a blank one while it's off)
      p.i('uHdA', 11).i('uHdN', 12).f('uHd', this.hd?.tex ? this.hdK || 0 : 0);
      if (this.hd?.info) gl.uniform4fv(p.u('uHdL[0]'), this.hd.info);
    }
    }
    if (p.u('uRoomTx')) {   // (daylight in the houses, roomlight.js: units 13 and 14, bound again each time - the post passes use them too)
      const t = this.roomTex || this.roomBlank || (this.roomBlank = this.makeRoomTex(null)), O = this.roomO || (this.roomO = [0, 0, 0, 0]);
      O[3] = 0; if (this.roomTex && !this.roomsOff && !this.skip?.rooms) { O[0] = this.map.size / 2; O[1] = 1 / ROOM_STEP; O[2] = 1 / this.rooms.h; O[3] = 1; }
      p.i('uRoomIx', 13).i('uRoomTx', 14).v4('uRoomO', O);
      gl.activeTexture(gl.TEXTURE13); gl.bindTexture(gl.TEXTURE_2D, t.ix); gl.activeTexture(gl.TEXTURE14); gl.bindTexture(gl.TEXTURE_2D, t.tx);
    }
    if (p.u('uHdA')) {
      const a = this.hd?.tex || this.hdBlank();
      if (this._hdBound !== a) {   // (units 11 and 12 keep them: bound again only when they change - hdBlank, hdBegin, hdLayer and hdOff forget it)
        gl.activeTexture(gl.TEXTURE11); gl.bindTexture(gl.TEXTURE_2D_ARRAY, a[0]);
        gl.activeTexture(gl.TEXTURE12); gl.bindTexture(gl.TEXTURE_2D_ARRAY, a[1]);
        this._hdBound = a;
      }
    }
    if (p.u('uNoiseT')) { const t = this.noiseTex(); p.i('uNoiseT', NOISE_UNIT); gl.activeTexture(gl.TEXTURE0 + NOISE_UNIT); gl.bindTexture(gl.TEXTURE_2D, t); }
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.shadowTex);
    gl.activeTexture(gl.TEXTURE9); gl.bindTexture(gl.TEXTURE_2D, this.shadowPrevTex); gl.activeTexture(gl.TEXTURE0);   // (always a shadow-compare texture there, faded in or not)
  }

  // Whether a sphere can cast into the shadow map: the light sees it square on (an orthographic view), so one outside its
  // square casts nothing into it. While the last light's map fades out, that one's square too
  castsIn(x, y, z, r) {
    if (this.leanCast && (x - this.camPos[0]) ** 2 + (z - this.camPos[2]) ** 2 > (LEAN_CAST + r) ** 2) return false;
    const V = this.lightVP, k = 1 + r / this.shadowRect[2];
    if (Math.abs(V[0] * x + V[4] * y + V[8] * z + V[12]) < k && Math.abs(V[1] * x + V[5] * y + V[9] * z + V[13]) < k) return true;
    if (!this.shadowMatPrev || (this.shadowFade ?? 1) >= 1 && !(this.time - this.shadowFadeAt < (this.shadowFadeLen || SHADOW_FADE))) return false;
    const W = this.lightVPPrev;
    return Math.abs(W[0] * x + W[4] * y + W[8] * z + W[12]) < k && Math.abs(W[1] * x + W[5] * y + W[9] * z + W[13]) < k;
  }
  // A list's instances put in order, those that can cast into the shadow map first (each part as it was): the shadow
  // pass then draws only those. It had drawn every vehicle, soldier's weapon and wire in view, 300 m off or 10, into a
  // map of the 72 m round the view: on a phone up to ~75k triangles a frame. Returns how many
  castersFirst(t, data, n) {
    const S = BOX_STRIDE, R = this.shapeRadius[t.shape] ?? 0.87;
    if (data.length < n * S || n > t.max && t.max) return n;
    let k = 0, away = 0, out = this._awayBuf;
    // (castsIn, its numbers taken out once a list: a thousand or two of instances go through here a frame)
    const V = this.lightVP, half = this.shadowRect[2], fading = !!this.shadowMatPrev && ((this.shadowFade ?? 1) < 1 || this.time - this.shadowFadeAt < (this.shadowFadeLen || SHADOW_FADE)), W = fading ? this.lightVPPrev : V;
    const v0 = V[0], v4 = V[4], v8 = V[8], vx = V[12], v1 = V[1], v5 = V[5], v9 = V[9], vy = V[13], w0 = W[0], w4 = W[4], w8 = W[8], wx = W[12], w1 = W[1], w5 = W[5], w9 = W[9], wy = W[13];
    const lean = this.leanCast, ex = lean ? this.camPos[0] : 0, ez = lean ? this.camPos[2] : 0; let m0 = 0;
    for (let i = 0; i < n; i++) {
      const o = i * S, a = data[o] * data[o] + data[o + 1] * data[o + 1] + data[o + 2] * data[o + 2], b = data[o + 4] * data[o + 4] + data[o + 5] * data[o + 5] + data[o + 6] * data[o + 6], c = data[o + 8] * data[o + 8] + data[o + 9] * data[o + 9] + data[o + 10] * data[o + 10];
      const x = data[o + 12], y = data[o + 13], z = data[o + 14], m = 1 + R * Math.sqrt(a > b ? (a > c ? a : c) : b > c ? b : c) / half;
      if (lean && (x - ex) ** 2 + (z - ez) ** 2 > (LEAN_CAST + (m - 1) * half) ** 2) m0 = 0; else m0 = m;
      if (m0 && (Math.abs(v0 * x + v4 * y + v8 * z + vx) < m && Math.abs(v1 * x + v5 * y + v9 * z + vy) < m || fading && Math.abs(w0 * x + w4 * y + w8 * z + wx) < m && Math.abs(w1 * x + w5 * y + w9 * z + wy) < m)) {
        if (k !== i) for (let q = 0, d = k * S; q < S; q++) data[d + q] = data[o + q];
        k++;
      } else {
        if (!out || out.length < (away + 1) * S) { const l = new Float32Array(Math.max(512, (away + 1) * 2) * S); if (out) l.set(out); out = this._awayBuf = l; }
        for (let q = 0, d = away * S; q < S; q++) out[d + q] = data[o + q];
        away++;
      }
    }
    for (let q = 0, d = k * S; q < away * S; q++) data[d + q] = out[q];
    return k;
  }
  uploadInstances(target, data, count, parts = 0) {   // (parts: which of box's draw it, where that's known)
    const gl = this.gl;
    if (count > target.capacity && target.max > target.capacity) {   // (a list that grows: doubled until the frame's instances fit, at most its max)
      let c = target.capacity; while (c < count) c *= 2;
      this.reserveInstances(target, Math.min(c, target.max));
    }
    count = Math.min(count, target.capacity);
    target.count = count;
    if (!count) return;
    const n = count * BOX_STRIDE;
    if (parts) target.parts = parts; else if (this.parted) { let b = 0; for (let o = 19; o < n; o += BOX_STRIDE) b |= PART_BIT[data[o] + 0.5 | 0]; target.parts = b; }   // (which of box's parts draw any of it)
    if (count <= SAME_MOST) {   // (a small list, the same as what's there: nothing to send. Half a frame's ~90 were - parked vehicles, masts, the scenery past the edge, props)
      let L = target.last, i = 0;
      if (target.lastN === n) { while (i < n && L[i] === data[i]) i++; if (i === n) return; }
      if (!L || L.length < n) L = target.last = new Float32Array(Math.min(SAME_MOST, count * 2) * BOX_STRIDE);
      for (i = 0; i < n; i++) L[i] = data[i];
      target.lastN = n;
    } else target.lastN = -1;
    this.sendOver(target, data, n, target.capacity * BOX_STRIDE * 4);
  }
  // `n` floats of `data` into a list's instance buffer (o: { vao, ib, over }, of `size` bytes). On Direct3D (turns: 3) into the
  // next of three made the first time each is wanted, its vertex array - and those of the list's other meshes over it, half and
  // low - with it: there the browser copies a buffer marked as changing often anew at every draw, one attribute after the other,
  // through one scratch buffer of 1 MB (~0.5 MB a frame sent, ~4 MB copied, a town's boxes drawn six times); one marked as
  // lasting it draws from as it is, but writing into the one the last frames drew from may wait for them
  sendOver(o, data, n, size) {
    const gl = this.gl;
    if (this.turns > 1) {
      const T = o.turn || (o.turn = { at: -1, sets: [] }), S = T.sets;
      if (T.at >= 0) {   // (its first buffer, new: nothing drawn from it yet)
        const was = S[T.at] || (S[T.at] = {}); was.vao = o.vao; was.ib = o.ib; was.half = o.half; was.low = o.low; was.size = size;
        T.at = (T.at + 1) % this.turns;
        let to = S[T.at];
        if (!to) { to = S[T.at] = o.over ? o.over(size) : this.makeBoxSet(o.capacity, o.shape, null, o.geo); to.size = size; }
        else if (to.size < size) { gl.bindBuffer(gl.ARRAY_BUFFER, to.ib); gl.bufferData(gl.ARRAY_BUFFER, size, this.often); }   // (the list has grown since)
        o.vao = to.vao; o.ib = to.ib; if (!o.over) { o.half = to.half; o.low = to.low; }
      } else T.at = 0;
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, o.ib);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, data, 0, n);
  }

  // the LOD view: the level's colour for the next draws with p (level -1: none), and what's drawn at each level counted
  lodTint(p, level, what = null, n = 0) {
    if (!this.lodLive) return;
    p.v4('uLodTint', this.lodView && level >= 0 ? LOD_TINTS[level] : NO_TINT);
    if (what && level >= 0 && this.lodView) this.lodStats[what][level] += n;
  }
  // From here on boxes are drawn by the three faces turned to `at` (the eye: w 1, the light: the way to it, w 0; null: by
  // all six): half the triangles and vertices, the same picture (BOX_VS uCorner). shadow: for a depth map of its own, with
  // the corners shared (the depth pre-pass needs the shaded pass's own triangles, or the two don't meet to the bit)
  boxCorner(at, w = 0, shadow = false) {
    const C = this._corner || (this._corner = [0, 0, 0, 0]);
    this.corner = at && !this.skip?.boxCorner && !this.backFaces ? C : null;
    if (at) { C[0] = at[0]; C[1] = at[1]; C[2] = at[2]; C[3] = w; }
    this.cornerOf = shadow ? 1 : 0;
  }
  // the parts of a BoxParts that `bits` (a list's `parts`: which of them have an instance in it) names, one after the other, each in
  // use with all that's been set on the whole
  eachPart(P, bits, draw) {
    for (let i = 0; i < P.parts.length; i++) {
      if (!(bits >> i & 1)) continue;
      const p = P.parts[i]; p.use();
      if (p.partVer !== P.ver) {
        p.partVer = P.ver; if (P.vp) this.setCommon(p, P.vp);
        for (const [name, [how, args]] of P.set) p[how](name, ...args);
      }
      draw(p);
    }
  }
  drawBoxes(p, target, most = Infinity) {   // (most: only its first instances)
    const count = Math.min(target.count, most);
    if (!count) return;
    if (p.parts) { this.eachPart(p, target.parts ?? 255, (q) => this.drawBoxes(q, target, most)); return; }
    const gl = this.gl, half = target.shape === 0 && this.corner;
    // the level editor's player camera: box faces turned away from its eye culled as its GPU would (uCullEye in
    // BOX_VS), main pass only; once it has been on, every draw sets it, so the shadow pass never keeps it
    if (this.cullEyeLive) p.v4('uCullEye', this.mainPass && this.cullEye && target.shape === 0 ? this.cullEye : NO_TINT);
    if (this.lodLive && (p === this.programs.box || p.isBox || p === this.programs.sheet)) {
      const hl = this.highlight;
      if (hl) p.v4('uLodTint', hl.shape === target.shape && (this.dynShapes.at.get(target.shape) === target || this.vmShapes.at.get(target.shape) === target) ? hlPulse() : HL_DIM);
      else if (this.assetTint) p.v4('uLodTint', this.leafy ? NO_TINT : this.assetTint);
      else if (this.lodView && target === this.staticBoxesView) p.v4('uLodTint', this.lodBoxTint);   // (buildings: by size on screen, BOX_FS)
      else this.lodTint(p, target.lod ?? -1, target.lod >= 0 ? 'parts' : null, count);
    }
    p.f('uRound', target.shape ? 1 : 0);
    if (p._quant !== target.quant) { p._quant = target.quant; p.v3('uQuant[0]', target.quant); }   // (the mesh's box, for its int16 positions)
    p.v4('uCorner', half || NO_TINT);
    const m = !half ? target : (target.half || (target.half = []))[this.cornerOf] || (target.half[this.cornerOf] = this.makeBoxSet(target.capacity, 0, target.ib, this.cornerBufs[this.cornerOf]));
    gl.bindVertexArray(m.vao);
    gl.drawElementsInstanced(gl.TRIANGLES, m.idxCount, gl.UNSIGNED_SHORT, 0, count);
    this.stats.draws++; this.stats.tris += (m.idxCount / 3) * count;
  }
  drawShapes(p, lists) {
    const shade = p === this.programs.box;
    if (p.parts) {   // (part by part, not list by list: a change of program each)
      let all = 0; for (const t of lists.on) if (!t.sheet && t.count) all |= t.parts ?? 255;
      this.eachPart(p, all, (q) => { for (const t of lists.on) if (!t.sheet && (t.parts ?? 255) & PART_BIT[q.first]) this.drawBoxes(q, t); });
      return;
    }
    for (const t of lists.on) if (!(shade && t.sheet)) this.drawBoxes(p, t);
  }
  // the meshes with a texture sheet (the vehicles modelled in full, tools/blender/vehicles/), which drawShapes leaves out
  // of the shaded pass: their own program (SHEET_FS), sheet by sheet. mask: TAA's reactive mask for them. vp, held: the first-person
  // weapon's own lens, and that it stays put on the screen (TAA_FS)
  drawSheets(lists, mask, vp = this.viewProj, held = 0) {
    const gl = this.gl, P = this.programs.sheet;
    let on = null, stripe = -1, camo = -1, gear = -1;   // (stripe: by the mesh, as both makes' jeeps share a sheet)
    for (const t of lists.on) {
      if (!t.sheet) continue;
      if (!on) { P.use(); this.setCommon(P, vp); P.i('uSheetA', 7).i('uSheetN', 8).v2('uMask', mask, held).f('uBackFaces', this.backFaces ? 1 : 0); }
      if (t.sheet !== on) {
        gl.activeTexture(gl.TEXTURE7);   // (before the blank, which is made the first time a vehicle is drawn with no sheet in yet: made on unit 0 it took the shadow map's place there, and the GPU refused that frame's vehicles)
        const S = this.sheets.get(t.sheet) || this.sheetBlank(t.gear, t.sheet); on = t.sheet;
        gl.bindTexture(gl.TEXTURE_2D, S.albedo); gl.activeTexture(gl.TEXTURE8); gl.bindTexture(gl.TEXTURE_2D, S.normal); gl.activeTexture(gl.TEXTURE0);
      }
      if (t.stripe !== stripe) P.f('uStripe', stripe = t.stripe);
      if (t.camo !== camo) P.f('uCamo', camo = t.camo);
      if (t.gear !== gear) P.f('uGear', gear = t.gear);
      this.drawBoxes(P, t);
    }
    if (on) this.programs.box.use();
  }
  // plain painted steel, till a sheet's maps are in: all paint, flat, a little dull (gear: a held weapon's, black polymer; a landmark's
  // sheet its own colour, PLAIN)
  sheetBlank(gear = 0, sheet = null) {
    if (this._sheetBlank) return this._plainBlank[sheet] || (gear ? this._gearBlank : this._sheetBlank);
    const gl = this.gl, one = (px) => {
      const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(px));
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST); return t;
    };
    this._sheetBlank = { albedo: one([0, 0, 0, 182]), normal: one([128, 128, 165, 255]) };
    this._gearBlank = { albedo: one([9, 9, 10, 0]), normal: this._sheetBlank.normal };
    this._plainBlank = Object.fromEntries(Object.entries(PLAIN).map(([k, c]) => [k, { albedo: one([...c, 0]), normal: this._sheetBlank.normal }]));
    return this.sheetBlank(gear, sheet);
  }
  // a sheet's map (kind: 'albedo', 'normal') as sheets.js loaded it, in place of the one there (the half-size one)
  setSheet(name, kind, img, t = this.uploadMap(img, kind === 'albedo')) {
    const gl = this.gl, S = this.sheets.get(name) || { ...this.sheetBlank() }, old = S[kind];
    S[kind] = t;
    (this.anisoTex ||= []).push(S[kind]); this.setAniso(16, S[kind]);
    if (old !== this.sheetBlank()[kind]) { this.anisoTex = this.anisoTex.filter((t) => t !== old); gl.deleteTexture(old); }
    this.sheets.set(name, S);
  }
  // the same in the middle of a match, a slice a frame; false where the graphics have gone meanwhile
  async swapSheet(name, kind, img) {
    const t = await this.uploadSlowly(img, kind === 'albedo');
    if (t) this.setSheet(name, kind, null, t);
    return !!t;
  }
  // for the shadow map: a full or middle mesh's instances drawn with its far mesh, by a vertex array made at its first cast
  drawShapesLow(p, lists) {
    for (const t of lists.on) {
      const far = this.shapeFar[t.shape];
      const n = lists === this.stillShapes ? t.count : Math.min(t.count, t.casts ?? Infinity);   // (castersFirst; never more than went up)
      if (far === undefined) { this.drawBoxes(p, t, n); continue; }
      const l = t.low || (t.low = this.makeBoxSet(t.capacity, far, t.ib));
      l.count = n; this.drawBoxes(p, l);
    }
  }
  // f.cloths: [{ x, y, z (top of flag at pole), dir: [x, z], wind, col, emblem, letter, pulse, phase }]
  // shadow: for the shadow map (only the cloths its area reaches), else the main pass (only those in view). Every cloth
  // on the map - the flags', the radio masts' - had been drawn in every pass, a draw each (seen with the level
  // editor's player camera)
  drawFlagCloths(p, cloths, shadow = false) {   // (CLOTH_SIZE, _anchor: no arrays made per cloth per pass)
    if (!cloths || !cloths.length) return;
    const gl = this.gl, sc = this.shadowC;
    gl.bindVertexArray(this.flagCloth.vao);
    p.f('uTime', this.time);
    for (const c of cloths) {
      const sz = c.size || CLOTH_SIZE, an = this._anchor || (this._anchor = [0, 0, 0]);
      // round the cloth: from the anchor along its direction and down, with room for its flutter
      const x = c.x + c.dir[0] * sz[0] * 0.5, y = c.y - sz[1] * 0.5, z = c.z + c.dir[1] * sz[0] * 0.5, r = Math.hypot(sz[0], sz[1]) * 0.5 + 0.8;
      if (shadow ? sc && Math.hypot(x - sc[0], z - sc[1]) > sc[2] * 1.42 + r : !this.sphereVisible(x, y, z, r)) continue;
      p.v2('uSize', sz[0], sz[1]).v3('uAnchor', (an[0] = c.x, an[1] = c.y, an[2] = c.z, an)).v2('uDir', c.dir[0], c.dir[1]).f('uFlagWind', c.wind).f('uPhase', c.phase).v3('uFlagCol', c.col).i('uEmblem', c.emblem)
        .i('uLetter', c.letter ?? -1).f('uPulse', c.pulse || 0);
      gl.drawArrays(gl.TRIANGLES, 0, this.flagCloth.count);
      this.stats.draws++;
    }
  }

  // a grass program's uniforms (the field's and the floor's alike: one the light program lacks is skipped)
  grassSetup(PG, cam) {
    const gl = this.gl;
    PG.use(); this.setCommon(PG, this.viewProj);
    PG.v4('uSmooth', this.smoothV); this.setDug(PG);   // (blades rooted on the smooth patch)
    // anti-aliasing: blades thinner than ~1 px are widened and fade by coverage (alpha-to-coverage under MSAA)
    const aa = this.samples > 1, c = this.grassField.c;
    PG.f('uPxScale', 2 * Math.tan(cam.fov / 2) / this.h).f('uAAWiden', aa ? 1 : 0);
    this.coverage(aa);
    PG.v2('uGrassCenter', c[0], c[1]);
    gl.uniform3fv(PG.u('uBlade[0]'), this.biomePal().blade);
    PG.f('uRoot', this.grassRoot ?? 1).f('uFarRoot', this.grassFarRoot ?? 0.55).f('uGrassH', this.biomePal().grassH);
    gl.uniform4fv(PG.u('uBenders[0]'), this.benders);
    PG.v2('uGrassWind', this.grassPhase, this.windEase);
  }
  // the program that works the clumps out (grass.js): the ground's textures and the map's flags, fields and palette
  grassBakeSetup(PG) {
    const gl = this.gl, pal = this.biomePal();
    PG.use();
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, this.fxTex);
    gl.activeTexture(gl.TEXTURE5); gl.bindTexture(gl.TEXTURE_2D, this.roadTex); PG.i('uRoad', 5);
    gl.activeTexture(gl.TEXTURE6); gl.bindTexture(gl.TEXTURE_2D, this.fieldTex); PG.i('uFields', 6);
    gl.activeTexture(gl.TEXTURE7); gl.bindTexture(gl.TEXTURE_2D, this.vegTex); PG.i('uVeg', 7);
    this.bindHeightF(PG);
    PG.i('uGroundFx', 2).f('uMapSize', MAP_SIZE).f('uHeightRes', MAP_RES).f('uGrassDens', pal.grass).f('uSand', pal.sand).f('uSnow', pal.snow);
    gl.uniform4fv(PG.u('uFlags[0]'), this.grassFlags);
    gl.uniform4fv(PG.u('uPlots[0]'), this.plotData());
    gl.uniform3fv(PG.u('uPal[0]'), pal.ground);
  }
  // what the clumps are made from besides the ground's textures, as one string: they're all worked out again when it changes
  grassKey() { const F = this.grassFlags; let k = this.map.hash + this.map.biome + this.map.seed + '|' + (this.map.plots?.length || 0); for (let i = 0; i < F.length; i += 4) k += ',' + F[i] + ',' + F[i + 1]; return k; }

  // frustum planes from viewProj (Gribb-Hartmann), normalized
  extractPlanes(m) { extractPlanes(m, this.planes); }
  // decal instances: Float32Array of count * 12 (pos.xyz, size, normal.xyz, kind, seed, fade, 0, 0)
  setDecals(data, count) {
    const gl = this.gl;
    this.decals.count = Math.min(count, this.decals.capacity);
    if (!this.decals.count) return;
    const D = this.decals, set = D.sets[D.at = (D.at + 1) % D.sets.length];   // (the next of the three: see the constructor)
    gl.bindBuffer(gl.ARRAY_BUFFER, set.ib);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, data, 0, D.count * 12);
    D.vao = set.vao;
  }

  sphereVisible(x, y, z, r) { return sphereVisible(this.planes, x, y, z, r); }
  // the whole sphere inside the view frustum (every plane at least r off it, on its inner side)
  sphereInside(x, y, z, r) { const P = this.planes; for (let i = 0; i < 6; i++) if (P[i * 4] * x + P[i * 4 + 1] * y + P[i * 4 + 2] * z + P[i * 4 + 3] < r) return false; return true; }

  // fill foliage instance buffers; mode 'main' (frustum+distance, near/far LOD) or 'shadow' (LOD mesh around shadow centre)
  // the main pass's trees and bushes: those in view, the largest on screen at the near mesh (TREE_NEAR_K)
  // Most of what's in view stays at one level from frame to frame, far trees as pictures, a wood's low plants as their light
  // mesh: a cell whose trees are all sure to be at the same one (none as large as the near ones, none felled or burnt, none
  // still changing) is copied from its block, none of them looked at (`quick`: the last frame it was, at level `ql`; its
  // trees are told when they're next gone through one by one, so none jumps). onebyone: the near trees have come to begin
  // smaller than such a cell's largest, no such cells this frame.
  // All it reads of a tree is numbers in its cell (foliageCell): read off the trees themselves, which come in several shapes
  // (the map's, the land's past the edge, bushes, a wood's plants), it took a Windows PC twice as long
  cullFoliageMain(onebyone = false) {
    const cam = this.cullPos || this.camPos, ring = !!this.skip?.treeLodRing, ex = cam[0], ey = cam[1], ez = cam[2];
    const pk = this.h / (2 * Math.tan((this.cam?.fov || 1.2) / 2)), lodDist = this.q.lodDist, tiny = this.q.treeTiny || 0;
    const V = this.folVis || (this.folVis = { C: [], F: [], j: new Int32Array(1024), b: new Uint8Array(1024), s: new Float32Array(1024), e: new Float32Array(1024), far: new Uint8Array(1024), sort: new Float32Array(1024) });
    // (the frustum's planes at hand: a tree is tried where it stands, no call and no numbers boxed for it)
    const F = this.planes, a0 = F[0], a1 = F[1], a2 = F[2], a3 = F[3], b0 = F[4], b1 = F[5], b2 = F[6], b3 = F[7], c0 = F[8], c1 = F[9], c2 = F[10], c3 = F[11], d0 = F[12], d1 = F[13], d2_ = F[14], d3_ = F[15], e0 = F[16], e1 = F[17], e2_ = F[18], e3 = F[19], f0 = F[20], f1 = F[21], f2_ = F[22], f3 = F[23];
    let n = 0, nq = 0; const at = (this.folFrame || 0) + 1, was = this.folCut || (this.folCut = [0, 0]), left = [0, 0], Q = this.folQuick || (this.folQuick = []);
    for (const f of this.foliage) {   // what's in view, with its size on screen
      const maxD = (f.far || (f.low ? this.q.bushDist : this.q.treeDist)) * (1 + this.overhead * 1.5);
      const cells = f.cellsOf === f.list ? f.cells : this.foliageCells(f);
      const bush = f.low ? 1 : 0, small = !f.meshes[2] ? 0 : bush ? tiny * 0.4 : tiny, maxD2 = maxD * maxD, whole = ring ? maxD : maxD * (1 - TREE_EDGE);   // (whole: up to where they stand with all their cards)
      const least = f.wood && !bush ? WOOD_NEAR_PX : 0, sure = Math.max(was[bush] * 0.85, least);   // (least: a detailed wood's trees are never near ones under it, nor counted among those that could be)
      for (const C of cells) {
        const cx = C.x - ex, cz = C.z - ez, cd = Math.sqrt(cx * cx + cz * cz);
        if (cd > maxD + C.r) continue;   // (a whole cell out of reach or out of view)
        if (!this.sphereVisible(C.x, C.y, C.z, C.r) || this.landHides(C, cam, C.reach)) continue;
        // a cell wholly in the frustum and wholly in reach: none of its trees needs testing on its own (squared distances
        // where one does: Math.hypot twice and a frustum test a tree, every frame, had been most of r.foliage)
        const inside = this.sphereInside(C.x, C.y, C.z, C.rIn), near = cd + C.rXZ < whole;
        if (!C.touched && !onebyone && !ring) {
          const d = Math.max(1, cd - C.rXZ), px = C.big * pk / d, s = px < TREE_NEAR_MIN_PX ? 0 : px;   // (the most any of them can be: none is a near one)
          if (s < sure) {
            let L = 0;
            if (!small) L = 1;
            else if (px < small) { if (ey - C.low < 1.7 * d) L = 2; }
            else { const q = cd + C.rXZ, dy = Math.max(Math.abs(C.low - ey), Math.abs(C.high - ey)); if (C.least * pk > small * 1.12 * Math.sqrt(q * q + dy * dy)) L = 1; }   // (the least any can be: none is a picture)
            if (L && (C.quick === at - 1 ? C.ql === L : this.allAt(C, at - 1, L))) { if (s > left[bush] && s >= least) left[bush] = s; Q[nq++] = f; Q[nq++] = C; Q[nq++] = L; Q[nq++] = near ? 0 : maxD; Q[nq++] = inside; continue; }
          }
        }
        if (C.quick === at - 1) { C.level.fill(C.ql); C.near.fill(0); C.seen.fill(at - 1); }
        const S = C.at, T = C.touched ? C.list : null;
        while (n + C.list.length > V.s.length) for (const k of ['j', 'b', 's', 'e', 'far', 'sort']) { const A = new V[k].constructor(V[k].length * 2); A.set(V[k]); V[k] = A; }
        const Vj = V.j, Vb = V.b, Vs = V.s, Ve = V.e, Vf = V.far;
        for (let j = 0, o = 0; o < S.length; j++, o += 4) {
          const x = S[o], y = S[o + 1], z = S[o + 2], R = S[o + 3], tx = x - ex, tz = z - ez, d2 = tx * tx + tz * tz;
          if (!near && d2 > maxD2) continue;
          if (!inside && (a0 * x + a1 * y + a2 * z + a3 < -R || b0 * x + b1 * y + b2 * z + b3 < -R || c0 * x + c1 * y + c2 * z + c3 < -R || d0 * x + d1 * y + d2_ * z + d3_ < -R || e0 * x + e1 * y + e2_ * z + e3 < -R || f0 * x + f1 * y + f2_ * z + f3 < -R)) continue;
          const t = T && T[j];
          let s, far = 0;
          if (t && t.fall > 0) s = Infinity;   // (falling: always the near mesh)
          else if (ring) { const L = bush ? lodDist * 0.5 : lodDist; s = d2 < L * L ? Infinity : 0; }
          else {
            const ty = y - ey, d3 = Math.max(1, Math.sqrt(d2 + ty * ty)), px = (R * 2 * pk) / d3;
            s = px < TREE_NEAR_MIN_PX ? 0 : C.near[j] ? px * TREE_NEAR_KEEP : px;
            if (s < least) s = 0;
            // (not from high over it, nor one burning, whose leaves go card by card; past the size by an eighth before it
            // goes back)
            if (px < small * (C.level[j] > 1.5 ? 1.12 : 1) && -ty < 1.7 * Math.sqrt(d2) && !(t && (t.burn || t.fire))) far = 1;
          }
          V.C[n] = C; V.F[n] = f; Vj[n] = j; Vb[n] = bush; Vs[n] = s; Ve[n] = near || ring || d2 <= whole * whole ? 1 : (maxD - Math.sqrt(d2)) / (maxD - whole); Vf[n] = far; n++;
        }
      }
    }
    const N = Math.max(TREE_NEAR_LEAST, Math.round(TREE_NEAR_K * lodDist * lodDist));
    const treeCut = ring ? 1 : this.foliageCut(V, n, 0, N, was[0] * 0.8), bushCut = ring ? 1 : this.foliageCut(V, n, 1, Math.round(N * 0.5), was[1] * 0.8);
    const again = nq && (treeCut < left[0] || bushCut < left[1]);
    was[0] = treeCut; was[1] = bushCut;
    if (again) return this.cullFoliageMain(true);
    const meshes = this.folMeshes ||= [...new Set(this.foliage.flatMap((f) => f.meshes.filter(Boolean)))];   // (each once: groups may share them)
    for (const m of meshes) m.count = 0;
    // (by the clock on the wall, not the game's: a benchmark holds that still; a slow frame no more than 50 ms of it. A
    // tree that wasn't in view the frame before has its mesh at once)
    const now = performance.now(), step = Math.min(50, now - (this.folAt || 0)) / TREE_SWAP;
    this.folAt = now; this.folFrame = at;
    for (let i = 0; i < n; i++) {
      const C = V.C[i], j = V.j[i], M = V.F[i].meshes, s = V.s[i], toNear = s > 0 && s >= (V.b[i] ? bushCut : treeCut), want = toNear ? 0 : V.far[i] ? 2 : 1, was_ = C.level[j];
      C.near[j] = toNear ? 1 : 0;
      const level = ring || s === Infinity || C.seen[j] !== at - 1 ? want : want > was_ ? Math.min(want, was_ + step) : Math.max(want, was_ - step);
      C.level[j] = level; C.seen[j] = at;
      const L = Math.floor(level), k = level - L;   // (between two meshes, k of the way from L to the next)
      layTree(M[L], C, j, V.e[i] * Math.min(1, (1 - k) / 0.6));
      if (k > 0) layTree(M[L + 1], C, j, V.e[i] * Math.min(1, k / 0.6));
      V.C[i] = V.F[i] = null;   // (no reference kept past the frame)
    }
    for (let i = 0; i < nq; i += 5) {
      const f = Q[i], C = Q[i + 1], L = Q[i + 2], maxD = Q[i + 3], all = L === 2 || Q[i + 4], m = f.meshes[L], D = m.data, B = C.block, S = C.at;
      C.quick = at; C.ql = L; Q[i] = Q[i + 1] = null;
      if (!maxD && all) { D.set(B, m.count * TREE_STRIDE); m.count += C.list.length; continue; }
      const thin = maxD * TREE_EDGE; let o = m.count * TREE_STRIDE;   // (the last of the way: each with the share of its cards its distance leaves it)
      for (let b = 0, q = 0; b < B.length; b += TREE_STRIDE, q += 4) {
        const x = S[q], z = S[q + 2];
        if (!all) {   // (meshes: those out of view left out, pictures are two triangles)
          const y = S[q + 1], R = S[q + 3];
          if (a0 * x + a1 * y + a2 * z + a3 < -R || b0 * x + b1 * y + b2 * z + b3 < -R || c0 * x + c1 * y + c2 * z + c3 < -R || d0 * x + d1 * y + d2_ * z + d3_ < -R || e0 * x + e1 * y + e2_ * z + e3 < -R || f0 * x + f1 * y + f2_ * z + f3 < -R) continue;
        }
        const share = maxD ? (maxD - Math.sqrt((x - ex) * (x - ex) + (z - ez) * (z - ez))) / thin : 1;
        if (share <= 0) continue;
        for (let k = 0; k < TREE_STRIDE; k++) D[o + k] = B[b + k];
        if (share < 1) D[o + 7] = 1 - share;
        o += TREE_STRIDE;
      }
      m.count = o / TREE_STRIDE;
    }
    for (const m of meshes) if (m.count) this.sendOver(m, m.data, m.count * TREE_STRIDE, m.data.byteLength);
  }
  // whether all of a cell's trees drawn in frame `at` were whole at level L
  allAt(C, at, L) { const { level, seen } = C; for (let j = 0; j < seen.length; j++) if (seen[j] === at && level[j] !== L) return false; return true; }
  // the size on screen a tree needs to be among the `budget` largest (trees, or bushes) in view: the cut. (Of those over
  // `floor`, a little under last frame's cut, if they're enough: a third of them to sort)
  foliageCut(V, n, bush, budget, floor = 0) {
    const { s, b, sort } = V; let m = 0;
    for (let i = 0; i < n; i++) if (s[i] > floor && b[i] === bush) sort[m++] = s[i];
    if (m <= budget) return floor > 0 ? this.foliageCut(V, n, bush, budget) : 1e-9;
    return sort.subarray(0, m).sort()[m - budget];
  }
  // (shadow: every tree within R of the shadow camera's middle, by its low-card mesh; bushes only near the eye)
  cullFoliage(mode, cx, cz, R) {
    if (mode === 'main') return this.cullFoliageMain();
    const still = mode === 'still';   // (into the kept shadow map, lean: every tree and bush that can cast into the parts being drawn, castsNow)
    if (still) { cx = this.shadowC[0]; cz = this.shadowC[1]; R = this.shadowC[2] * 1.1; }
    const cam = this.cullPos || this.camPos;   // (cullPos: the eye culled from, which the editor's player camera parts from the one drawn from)
    for (const m of this.folMeshes) m.scount = 0;
    for (const f of this.foliage) {
      const far = f.meshes[1], D = far.data, bush = !still && f.low, reach = 45 * (1 + this.overhead * 1.5);
      let o = far.scount * TREE_STRIDE;   // (after another group's that shares it)
      for (const C of f.cellsOf === f.list ? f.cells : this.foliageCells(f)) {
        const ax = Math.abs(C.x - cx), az = Math.abs(C.z - cz);
        if (still ? !this.castsNow(C.x, C.y, C.z, C.r) : ax > R + C.r || az > R + C.r) continue;   // (a whole cell out of reach)
        if (C.touched) {
          for (const t of C.list) {
            if (Math.abs(t.x - cx) > R + t.h || Math.abs(t.z - cz) > R + t.h || (bush && (t.x - cam[0]) ** 2 + (t.z - cam[2]) ** 2 > reach * reach)) continue;
            putTree(D, o, t, 1); o += TREE_STRIDE;
          }
          continue;
        }
        const B = C.block, most = R + C.tall;
        if (!bush && ax + C.rXZ < most && az + C.rXZ < most) { D.set(B, o); o += B.length; continue; }
        for (let b = 0; b < B.length; b += TREE_STRIDE) {
          const x = B[b], z = B[b + 2];
          if (Math.abs(x - cx) > most || Math.abs(z - cz) > most || (bush && (x - cam[0]) ** 2 + (z - cam[2]) ** 2 > reach * reach)) continue;
          for (let k = 0; k < TREE_STRIDE; k++) D[o + k] = B[b + k];
          o += TREE_STRIDE;
        }
      }
      far.scount = o / TREE_STRIDE;
    }
    for (const m of this.folMeshes) if (m.scount) this.sendOver(m.shadow, m.data, m.scount * TREE_STRIDE, m.data.byteLength);
  }
  // A foliage group's trees in 32 m cells, each with a bounding sphere round its trees (a fallen tree reaches its
  // height out along the ground: the sphere takes that in), so culling tests a cell before its trees: worked out once
  // per map (the list is made anew with each map)
  foliageCells(f) {
    const byKey = new Map();
    for (const t of f.list) {
      const k = Math.floor(t.z / 32) * 4096 + Math.floor(t.x / 32);
      let c = byKey.get(k); if (!c) byKey.set(k, c = []);
      c.push(t);
    }
    f.cells = [...byKey.values()].map((list) => this.foliageCell(list));
    f.cellsOf = f.list;
    return f.cells;
  }
  foliageCell(list) {
    const c = { list, x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity, z0: Infinity, z1: -Infinity };
    for (const t of list) {
      const e = t.h + t.r;
      c.x0 = Math.min(c.x0, t.x - e); c.x1 = Math.max(c.x1, t.x + e); c.z0 = Math.min(c.z0, t.z - e); c.z1 = Math.max(c.z1, t.z + e);
      c.y0 = Math.min(c.y0, t.y - 1); c.y1 = Math.max(c.y1, t.y + t.h + t.r);
    }
    const x = (c.x0 + c.x1) / 2, y = (c.y0 + c.y1) / 2, z = (c.z0 + c.z1) / 2;
    // rIn: the sphere round the cell holding every tree's own culling sphere (cullFoliageMain: a cell wholly in the
    // frustum by it needs no test of its trees), and rXZ: how far out its trees stand across the ground
    let rIn = 0, rXZ = 0;
    for (const t of c.list) {
      const ty = t.y + t.h * 0.55, tr = t.h * 0.6 + t.r;
      rIn = Math.max(rIn, Math.hypot(t.x - x, ty - y, t.z - z) + tr);
      rXZ = Math.max(rXZ, Math.hypot(t.x - x, t.z - z));
    }
    const C = { list: c.list, x, y, z, r: Math.hypot(c.x1 - c.x0, c.y1 - c.y0, c.z1 - c.z0) / 2, rIn, rXZ, reach: [c.x0, c.z0, c.x1, c.z1, c.y1], big: 0, least: Infinity, tall: 0, low: Infinity, high: -Infinity, touched: false, quick: -1, ql: 0, block: new Float32Array(list.length * TREE_STRIDE),
      // (for cullFoliageMain, each tree's: its culling sphere, and how it was drawn: at which level, whether among the near ones, in which frame last)
      at: new Float32Array(list.length * 4), level: new Float32Array(list.length).fill(1), near: new Uint8Array(list.length), seen: new Int32Array(list.length).fill(-1) };
    // its trees' instances whole and standing, laid out once, with the largest's size and how low the lowest's middle is:
    // what a cell of far trees is drawn from (cullFoliageMain)
    c.list.forEach((t, i) => {
      t.cell = C; if (t.fall || t.fallTarget || t.burn || t.fire || t.torn) C.touched = true;
      const y = t.y + t.h * 0.55, R = t.h * 0.6 + t.r; C.at.set([t.x, y, t.z, R], i * 4);
      putTree(C.block, i * TREE_STRIDE, t, 1); C.big = Math.max(C.big, R * 2); C.least = Math.min(C.least, R * 2); C.tall = Math.max(C.tall, t.h); C.low = Math.min(C.low, y); C.high = Math.max(C.high, y);
    });
    return C;
  }
  // (noFoliage: the level editor's view without trees, bushes, ferns and grass)
  showFoliage(on) { if (!!this.noFoliage === !on) return; this.noFoliage = !on; this.shadowStaticDirty = true; }
  drawFoliage(p, shadow = false) {   // (shadow: the instances cullFoliage('shadow') laid)
    if (this.noFoliage) return;
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, this.leafTex); p.i('uLeafTex', 3);
    for (const f of this.foliage) {
      if (f.wood) continue;
      const lc = this.leafColors[f.type];
      p.v3('uLeafColor', lc[0]).v3('uLeafColor2', lc[1]);
      for (const m of f.meshes) {
        if (m === f.meshes[2]) continue;
        const count = shadow ? m.scount : m.count;
        if (!count || (this.skip?.farTrees && m !== f.meshes[0])) continue;   // (BF.bench 'farTrees': without the low-card trees - what impostors could save at most)
        if (this.lodLive && p !== this.programs.treeD) this.lodTint(p, f.meshes.indexOf(m), 'foliage', count);   // (near cards, or the low-card mesh)
        gl.bindVertexArray(shadow ? m.shadow.vao : m.vao);
        gl.drawArraysInstanced(gl.TRIANGLES, 0, m.verts, count);
        this.stats.draws++; this.stats.tris += (m.verts / 3) * count;
      }
    }
    if (this.wood?.plan) this.drawWood(p, shadow);
    if (shadow || this.skip?.farTrees) return;
    gl.bindTexture(gl.TEXTURE_2D, this.treeTex);   // (the pictures, by the sprays' own sampler)
    for (const f of this.foliage) {
      const m = f.meshes[2];
      if (f.wood || !m.count) continue;
      if (this.lodLive && p !== this.programs.treeD) this.lodTint(p, 2, 'foliage', m.count);
      gl.bindVertexArray(m.vao); gl.drawArraysInstanced(gl.TRIANGLES, 0, m.verts, m.count);
      this.stats.draws++; this.stats.tris += (m.verts / 3) * m.count;
    }
    gl.bindTexture(gl.TEXTURE_2D, this.leafTex);
  }

  // ---------------- a wood in more detail (wood.js, woodfield.js) ----------------
  // its files as loadWood gave them, the map being one with such a wood: its programs begun, and once they're ready its trees drawn with them
  async takeWood(D) {
    const gl = this.gl, head = SH.withHead, made = makePrograms(gl, Object.fromEntries(WOOD_PROGRAMS.map((k) => [k, PROGRAMS[k]])), head);
    while (!Object.values(made).every((p) => p.ready())) { await new Promise(requestAnimationFrame); if (gl.isContextLost()) return false; }
    const W = new WoodField(this, D, this.foliageMesh, billboard);
    W.pictures = this.bakePictures(made.treeWBake, W.kinds.filter((k) => k.card).map((k) => ({ geo: k.near, card: k.card, row: k.row, set: (p) => W.setKind(p, k) })), (p) => W.bind(p));
    delete made.treeWBake; Object.assign(this.programs, made);
    W.shapes = this.woodLists();
    this.wood = W; this.foliage.push(...W.groups);
    this.plantAgain();
    return true;
  }
  // which of the map's trees it takes and what lies on its floor (setFoliage); showWood(false): as it was without
  planWood() {
    // (worked out once a map, on its ground before a shell has touched it, or players' undergrowth would differ; kept with the map, for
    // graphics made again. Its mist lies there with or without the files)
    if (this.map.woodland === undefined) this.map.woodland = woodPlan(this.map);
    this.woodland = this.woodOff ? null : this.map.woodland;
    if (this.wood) { this.wood.plan = this.woodland; this.wood.items = null; }
  }
  // ---------------- the outcrops (shared/outcrops.js, crags.js, cragfield.js) ----------------
  // a field for the map's, its blocks as plain boxes till the rest is in; kept while the map is the same land
  planCrags() {
    if (this.crags?.map === this.map) return;
    this.crags = this.nextField(this.crags, this.map.outcrops?.length ? new CragField(this, this.map, MAT.ROCK, BOX_STRIDE) : null);
  }
  // a field in another's place: the one before goes at once, or is drawn on till the new one's made if it's the same map's
  nextField(was, now) {
    this.shadowStaticDirty = true;
    const last = was && !was.up && was.old ? was.old : was;
    if (last !== was) { was.old = null; was.dispose(); }
    if (now && last?.up && last.map.level === now.map.level) now.old = last; else last?.dispose();
    return now;
  }
  // its meshes (a promise of cragsOf's) and pictures (loadRock's), its programs begun meanwhile
  async takeCrags(meshes, pictures) {
    const C = this.crags, gl = this.gl;
    if (!C || C.list) return false;
    const made = this.programs.crag ? null : makePrograms(gl, tabled(gl, Object.fromEntries(CRAG_PROGRAMS.map((k) => [k, PROGRAMS[k]]))), SH.withHead);
    const [M, D] = await Promise.all([meshes, pictures]);
    while (made && !Object.values(made).every((p) => p.ready())) { await new Promise(requestAnimationFrame); if (gl.isContextLost()) return false; }
    if (made) Object.assign(this.programs, made);
    if (this.crags !== C) return false;   // (another map meanwhile)
    C.takePictures(D); C.takeMeshes(M);
    return true;
  }
  // the trenches' earth (shared/trenches.js, trenchmesh.js, trenchfield.js), the same way
  planMud() {
    if (this.mud?.map === this.map) return;
    this.mud = this.nextField(this.mud, this.map.trenches?.length || this.map.shellHoles?.length ? new TrenchField(this, this.map, MAT.ADOBE, BOX_STRIDE, MAT.SANDBAG) : null);
  }
  async takeMud(meshes, pictures) {
    const C = this.mud, gl = this.gl;
    if (!C || C.list) return false;
    const made = this.programs.mud ? null : makePrograms(gl, tabled(gl, Object.fromEntries(MUD_PROGRAMS.map((k) => [k, PROGRAMS[k]]))), SH.withHead);
    const [M, D] = await Promise.all([meshes, pictures]);
    while (made && !Object.values(made).every((p) => p.ready())) { await new Promise(requestAnimationFrame); if (gl.isContextLost()) return false; }
    if (made) Object.assign(this.programs, made);
    if (this.mud !== C) return false;
    C.takePictures(D); C.takeMeshes(M);
    return true;
  }
  showCrags(on) { if (this.crags) { this.crags.on = on; this.shadowStaticDirty = true; } }

  // a crater in it: what grew or lay there is gone, what lies at its rim goes down with the ground
  woodCrater(x, z, r) {
    this.crags?.crater(x, z, r);
    const P = this.map?.woodland;
    const hit = P && cratered(P, this.map, x, z, r);
    if (!hit || !this.wood || !this.woodland) return;
    this.wood.crater(hit);
    // (the cells of plants it reached, worked out again: what's gone left out, those at the rim where they stand now)
    for (const g of this.wood.groups) if (g.low && g.cellsOf === g.list) g.cells = g.cells.flatMap((C) => {
      if (Math.hypot(C.x - x, C.z - z) > C.rXZ + r + 3) return [C];
      const keep = C.list.map((p, i) => i).filter((i) => !C.list[i].gone); if (!keep.length) return [];
      const c = this.foliageCell(keep.map((i) => C.list[i])); if (C.quick >= 0) { c.quick = C.quick; c.ql = C.ql; }
      keep.forEach((i, k) => { c.level[k] = C.level[i]; c.near[k] = C.near[i]; c.seen[k] = C.seen[i]; }); return [c];
    });
  }
  showWood(on) { this.woodOff = !on; this.plantAgain(); }
  // the trees in their groups again in the middle of a battle: those felled lie, those alight burn on
  plantAgain() { keepTrees([...this.map.trees, ...this.map.bushes], this.falling, () => this.setFoliage()); this.shadowStaticDirty = true; }
  drawWood(p, shadow) {
    const P = this.programs, gl = this.gl, D = p === P.treeD, W = D ? P.treeWD : p === P.treeV ? P.treeWV : P.treeW;
    W.use();
    if (D) {   // (the depth passes: the light's view or the eye's, the wind or none, as they've been given to the other trees' program)
      for (const [k, n] of [['m4', 'uViewProj'], ['v4', 'uWind'], ['f', 'uTime'], ['f', 'uCut'], ['v3', 'uCamPos'], ['v3', 'uAmbSky'], ['v3', 'uSunColor']]) { const v = p.val.get(p.u(n)); if (v !== undefined) W[k](n, v); }
      gl.uniform4fv(W.u('uBenders[0]'), p.val.get(p.u('uTime')) === 0 ? CALM16 : this.benders);
    } else {
      this.setCommon(W, this.viewProj); if (W === P.treeWV) this.velSetup(W);
      gl.uniform4fv(W.u('uBenders[0]'), this.benders);
    }
    this.wood.draw(W, shadow);
    p.use(); gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, this.leafTex);
  }
  // the roots, stones and fallen wood on its floor
  drawWoodFloor() {
    const W = this.wood;
    if (!W?.plan || this.skip?.woodFloor) return;
    if (!W.items) W.layPieces(BOX_STRIDE, (n0) => { const n = MESH[n0] === undefined ? n0.replace(/_[bc]$/, '_a') : n0; return MESH[n] === undefined ? null : [MESH[n], MESH[n + '_l1'] ?? MESH[n], MESH[n + '_l2'] ?? MESH[n]]; }, MAT.CONCRETE);
    W.shapes.fill(W.cullPieces(BOX_STRIDE, this.qualityName, this.h / (2 * Math.tan((this.cam?.fov || 1.2) / 2))), this._send);
    this.drawSheets(W.shapes, 0);
  }

  // A frame for play (main.js; a benchmark calls render itself): a pass that throws is left out - the frame drawn again at
  // once without it, and for some seconds after (PassRest, guard.js) - so a missing program or a bad instance costs its
  // pass, not the picture. Thrown on only where the pass has no switch
  draw(f) {
    const now = performance.now(), R = this.passRest;
    if (R.skip) R.update(now);
    for (;;) {
      try { return this.render(f); } catch (e) {
        const pass = this.passNow;
        this.afterThrow();
        if (!R.add(pass, now)) throw e;
        console.warn(`[render] ${pass} threw: left out for ${R.failed.get(pass).wait / 1000} s`);
        reportUncaught(e);
      }
    }
  }
  // the state a pass may have left behind where it threw: what render() counts on at its start
  afterThrow() {
    const gl = this.gl;
    this.gpu.mark(null); this.passNow = null; this.mainPass = false;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.samples > 1 ? this.msFbo : this.sceneFbo); this.mask(false);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.bindVertexArray(null);
    gl.colorMask(true, true, true, true); gl.depthMask(true); gl.depthFunc(gl.LEQUAL); gl.depthRange(0, 1); gl.cullFace(gl.BACK); gl.polygonOffset(0, 0);
    for (const c of [gl.BLEND, gl.POLYGON_OFFSET_FILL, gl.SCISSOR_TEST, gl.SAMPLE_ALPHA_TO_COVERAGE, gl.CULL_FACE]) gl.disable(c);
  }
  render(f) {
    const gl = this.gl, P = this.programs, benchT0 = this.benchSync ? performance.now() : 0;
    this.stats.draws = 0; this.stats.tris = 0; this.pmark('setup');   // (BF.prof: r.setup - environment, culling, lights, uploads, up to the shadow pass)
    this.propsNow();
    // the level editor's LOD view: once it has been on, every main-pass draw sets its tint (none when off), so no program
    // keeps a stale one; the game never turns it on
    // the model lab's highlight (null, { shape }: a mesh's instances, { cls }: a soldier class's bodies, { arms }: the
    // first-person arms) tints through the same uniform
    // the level editor's assets marked out (assetTint: a colour and how much of it, null) go through it too: everything but ferns, trees,
    // grass and the ground
    this.lodLive = !!(this.lodEver ||= !!this.lodView || !!this.highlight || !!this.assetTint);
    // f.cullEye (the editor's player camera, culling for another view): the eye whose back faces are culled
    this.cullEye = f.cullEye ? [f.cullEye[0], f.cullEye[1], f.cullEye[2], 1] : null;
    this.cullEyeLive ||= !!this.cullEye; this.mainPass = false;
    if (this.lodView) {
      this.lodStats = { parts: [0, 0, 0], soldiers: [0, 0, 0], foliage: [0, 0, 0], boxes: [0, 0, 0] };
      // the buildings' tint: the eye culled from and its pixels per radian (set again below, once the cull eye is known)
      this.lodBoxTint ||= new Float32Array(4);
    }
    this.usePresetFor((f.overhead || 0) > 0.98, !!f.title);
    this.resize();
    this.time = f.time;
    this.under = f.post && f.post.underwater ? 1 : 0;
    this.E = computeEnv(f.env, f.lightning || 0, this.map ? this.biomePal().sand : 0);
    mistNow(this.woodland, this.E, f.cam?.pos || this.camPos || [0, 0, 0], !this.mistOff, this.mist); this.mist.a[3] *= 1 - Math.min(1, (this.overhead || 0) * 3);
    const E = this.E;
    { // grass wind: speed eased (the server's gusts arrive in steps), phase integrated so a new speed never jumps it
      const dt = Math.min(Math.max(f.time - (this.lastTime ?? f.time), 0), 0.1), ws = this.E.wind[2];
      this.lastTime = f.time;
      this.windEase = (this.windEase ?? ws) + (ws - (this.windEase ?? ws)) * (1 - Math.exp(-dt * 1.2));
      this.grassPhase = ((this.grassPhase || 0) + dt * (0.055 + this.windEase * 0.033)) % 4096;
      // the wind's travel so far (uDrift): direction eased too, so a veer turns the clouds round instead of jumping them
      const wa = Math.atan2(this.E.wind[1], this.E.wind[0]);
      if (this.windAng === undefined) this.windAng = wa;
      let da = wa - this.windAng; da -= Math.round(da / (2 * Math.PI)) * 2 * Math.PI;
      this.windAng += da * (1 - Math.exp(-dt * 0.8));
      const cx = Math.cos(this.windAng), cz = Math.sin(this.windAng), D = this.drift || (this.drift = new Float32Array(4));
      D[0] += cx * dt; D[1] += cz * dt; D[2] += cx * this.windEase * dt; D[3] += cz * this.windEase * dt;
    }
    this.stats.draws = 0; this.stats.tris = 0; if (this.syncProbe) this.syncFrame = {};   // this frame's synced pass times
    this.gpu.collect();
    const cam = f.cam; this.cam = cam;   // (BF.report: the view as drawn)
    (this.camPos ||= new Float32Array(3)).set(cam.pos);   // (the frame's arrays are reused, not made anew: garbage a frame adds up on a phone)
    const aspect = this.w / this.h;
    const cp = Math.cos(cam.pitch), fwd = [-Math.sin(cam.yaw) * cp, Math.sin(cam.pitch), -Math.cos(cam.yaw) * cp];
    const at = [cam.pos[0] + fwd[0], cam.pos[1] + fwd[1], cam.pos[2] + fwd[2]];
    const up = [Math.sin(cam.roll || 0) * Math.cos(cam.yaw), Math.cos(cam.roll || 0), -Math.sin(cam.roll || 0) * Math.sin(cam.yaw)];
    mat4.lookAt(this.view, cam.pos, at, up);
    const ov = this.overhead = f.overhead || 0;   // 0..1: high battlefield overview (death cam / deploy screen)
    // far: 1500 m, or past the whole battlefield from the overview (a narrow portrait screen puts that camera far higher
    // to fit the map across it: a 600 m level from ~1.9 km up lost everything but its hilltops beyond 1500)
    const far = ov > 0 ? Math.max(1500, cam.pos[1] + MAP_SIZE * 1.5) : 1500;
    mat4.perspective(this.proj, cam.fov, f.drawCam ? cam.aspect || aspect : aspect, 0.06 + ov * 25, far);
    this.nearFar[0] = 0.06 + ov * 25; this.nearFar[1] = far;
    mat4.multiply(this.viewProj, this.proj, this.view);
    mat4.invert(this.invViewProj, this.viewProj);
    this.extractPlanes(this.viewProj);
    (this.cullPos ||= new Float32Array(3)).set(cam.pos);
    this.cullStatic();
    if (this.lodView) this.lodBoxStats(cam);
    // f.drawCam (the level editor's player camera): everything above and after - the frustum, the static and foliage
    // cull, LOD and draw distances, the shadow camera, the light grid, the grass - is chosen from f.cam (a player's eye,
    // with cam.aspect the player's screen), and the frame is drawn from drawCam, so what that player wouldn't draw shows
    // as missing. Shading (uCamPos: fog, specular) and billboards follow the camera drawn from.
    const dc = f.drawCam;
    if (dc) {
      (this.cullVP ||= mat4.create()).set(this.viewProj);
      const dp = Math.cos(dc.pitch), df = [-Math.sin(dc.yaw) * dp, Math.sin(dc.pitch), -Math.cos(dc.yaw) * dp];
      mat4.lookAt(this.view, dc.pos, [dc.pos[0] + df[0], dc.pos[1] + df[1], dc.pos[2] + df[2]], [0, 1, 0]);
      mat4.perspective(this.proj, dc.fov, aspect, 0.06, 1500); this.nearFar[0] = 0.06; this.nearFar[1] = 1500;
      mat4.multiply(this.viewProj, this.proj, this.view);
      mat4.invert(this.invViewProj, this.viewProj);
      this.camPos.set(dc.pos);
    }
    // motion blur's reprojection (COMPOSITE_FS): only where the composite will use it - its setting on, the full composite
    // (the lite one, relief 6+, has none); otherwise forgotten, so it starts afresh rather than from a stale frame
    const liteComp = !!this.q.compositeLite !== !!this.skip?.compositeLiteSwap;   // (as the composite works it out below)
    if ((this.postFx || POST_DEFAULTS).motion && !liteComp) this.motionFrame(f);
    else if (this.motion) { this.motion.has = false; this.motion.k = 0; this.motion.radial = 0; }
    this.taaJitter(f);
    const cr = (this.camRight ||= new Float32Array(3)), cu = (this.camUp ||= new Float32Array(3));
    cr[0] = this.view[0]; cr[1] = this.view[4]; cr[2] = this.view[8]; cu[0] = this.view[1]; cu[1] = this.view[5]; cu[2] = this.view[9];

    // animate felled trees
    // toppling rod about its base: angular accel = 3g/(2L) * sin(angle); a small bounce on impact
    for (const t of this.falling) {
      const dt = f.dt || 0.016;
      t.fallV += (14.7 / Math.max(3, t.h)) * Math.sin(Math.max(0.05, t.fall)) * dt;
      t.fall += t.fallV * dt;
      if (t.fall >= t.fallTarget) {
        t.fall = t.fallTarget;
        if (!t.bounced && t.fallV > 0.8) { t.fallV = -t.fallV * 0.18; t.bounced = true; }
        else { t.fallV = 0; this.falling.delete(t); }
      }
      if (this.q.lean) this.shadowMark(t.x, t.y + t.h * 0.5, t.z, t.h + t.r);
    }

    // At night only the moon casts shadows, dim and soft: half the shadow-map resolution, re-rendered every other
    // frame. Switches with some hysteresis so dusk doesn't flip it back and forth.
    const nightMode = this.nightShadow ? E.night > 0.7 : E.night > 0.9;
    if (nightMode !== !!this.nightShadow) {
      this.nightShadow = nightMode;
      this.createShadowMap(nightMode ? Math.max(512, this.q.shadow >> 1) : this.q.shadow);
    }
    // shadow camera (presets with shadowEvery 2, and night, re-render the shadow map every other frame and reuse it between)
    this.frameNo = (this.frameNo || 0) + 1;
    { // the HD pack eased in (and out) over ~1.5 s
      const now = performance.now(), dt = Math.min(0.1, ((now - (this._hdT || now)) / 1000)); this._hdT = now;
      const want = this.hd?.on ? 1 : 0; this.hdK = want > (this.hdK || 0) ? Math.min(want, (this.hdK || 0) + dt / 1.5) : Math.max(want, (this.hdK || 0) - dt / 0.5);
    }
    const rest = this.passRest.skip, lack = this.lacks && !this.apple ? this.lacking() : null, sk = rest || lack ? { ...this.skip, ...lack, ...rest } : this.skip || {};   // BF.bench(): passes switched off to measure what they cost (rest: those that threw, draw())
    const every = Math.max(this.nightShadow ? 2 : 1, this.q.shadowEvery || 1);
    const doShadow = (every < 2 || this.frameNo % every === 0 || !this.shadowC) && !(sk.shadow && this.shadowC);
    this.leanCast = !!this.q.lean && !(this.overhead > 0);
    if (doShadow) {
    const R = 72 + this.overhead * 170;
    // the shadow camera only moves in coarse steps (sun direction quantised, centre snapped to 64 texels), so the
    // static casters can be rendered once into a cached depth map and reused until it moves or the world changes
    const L0 = this.shadowLight;
    // re-cast for the sun when its shadows' edges would have moved about a blur width: a shadow's length goes as
    // 1/sin^2 of the sun's height, so the step shrinks toward dusk and dawn (0.006 rad - every ~1.5 s of a 24-minute
    // day - from ~30 degrees up, down to an eighth of that near the horizon), relieved ~3x less often. The next re-cast
    // waits for the last fade to finish, and each fade lasts as long as the sun takes to move a step, so one runs
    // straight into the next: the edges glide instead of standing still and then changing
    const sunS = Math.max(0, E.light[1]);
    const turn = ((this.relief || 0) >= 5 ? 0.02 : 0.006) * Math.min(1, Math.max(0.12, (sunS * sunS) / 0.25));
    const faded = (this.shadowFade ?? 1) >= 1;
    const moved = L0 ? Math.abs(L0[0] - E.light[0]) + Math.abs(L0[1] - E.light[1]) + Math.abs(L0[2] - E.light[2]) : 0;
    if (!L0 || (faded && moved > turn)) {
      // the next fade lasts as long as the sun takes to move a step at the rate it moved since the last re-cast
      const dt = this.time - (this.shadowLightAt ?? -1e9);
      this.shadowStepTime = moved > 0 && dt > 0 && dt < 30 ? (turn * dt) / moved : SHADOW_FADE_MAX;
      this.shadowLight = [E.light[0], E.light[1], E.light[2]]; this.shadowLightAt = this.time;
    }
    const D = this.shadowLight;
    // the light looks at the map's middle (its 700 m of depth covers the map), or at shadowOrigin when that's set (dev: the
    // model lab's studio stands 2 km off the map, out of that depth)
    const O = this.shadowOrigin || ORIGIN3;
    const LE = this._lightEye || (this._lightEye = [0, 0, 0]);
    LE[0] = O[0] + D[0] * 320; LE[1] = O[1] + D[1] * 320; LE[2] = O[2] + D[2] * 320;
    mat4.lookAt(this.lightView, LE, O, UP3);
    const cx = cam.pos[0] + fwd[0] * 35, cz = cam.pos[2] + fwd[2] * 35, cy = lerp(cam.pos[1], 4, this.overhead);
    const lv = this.lightView;
    let lx = lv[0] * cx + lv[4] * cy + lv[8] * cz + lv[12], ly = lv[1] * cx + lv[5] * cy + lv[9] * cz + lv[13];
    const texel = (2 * R) / this.shadowSize, snap = this.overhead > 0 ? texel : texel * 64;
    lx = Math.round(lx / snap) * snap; ly = Math.round(ly / snap) * snap;
    // (the key as numbers compared in place: it had been a string of three toFixed and a join, every frame)
    const kx = Math.round(lx * 1000), ky = Math.round(ly * 1000), kr = Math.round(R * 100), SK = this._shadowKey || (this._shadowKey = new Float64Array(6).fill(NaN));
    if (SK[0] !== kx || SK[1] !== ky || SK[2] !== kr || SK[3] !== D[0] || SK[4] !== D[1] || SK[5] !== D[2]) {
      // a re-cast for the light itself (the sun moved on, or the view's reach changed) moves every shadow edge at once:
      // keep the old maps and fade the new ones in over them (SHADOW_FADE s) instead of popping. The camera's snapping
      // steps keep the texel grid where it was, so they change nothing to see and just re-cast.
      const lightChanged = SK[2] !== kr || SK[3] !== D[0] || SK[4] !== D[1] || SK[5] !== D[2];
      if (this.shadowC && this.shadowLightKey && lightChanged && !this.q.lean) {
        [this.shadowStaticTex, this.shadowPrevStaticTex] = [this.shadowPrevStaticTex, this.shadowStaticTex];
        [this.shadowStaticFbo, this.shadowPrevStaticFbo] = [this.shadowPrevStaticFbo, this.shadowStaticFbo];
        this.lightVPPrev.set(this.lightVP); this.shadowMatPrev.set(this.shadowMat); this.shadowLightPrev = [SK[3], SK[4], SK[5]];
        // (q.shortFade, relief 4 on: every fade the shortest. Run into each other, the fades kept the shadow pass's
        // moving casters drawn twice nearly every frame - 1.3-1.8 ms a frame on an Intel laptop, GPU-bound already. But
        // not with the sun under ~30 degrees: there a step moves the long shadows metres - tens of them across a
        // mountainside near the horizon - and a short fade then a second standing still read as the shadows jerking
        // along, so dawn and dusk pay for the glide)
        const low = sunS * sunS < 0.25;
        this.shadowFadeLen = this.q.shortFade && !low ? SHADOW_FADE : Math.min(SHADOW_FADE_MAX, Math.max(SHADOW_FADE, this.shadowStepTime ?? SHADOW_FADE_MAX));
        this.shadowFadeAt = this.time;
      }
      this.shadowLightKey = true;
      // (the camera alone moved: by whole texels, so the map is slid)
      const slid = !lightChanged && this.shadowKey && this.shadowRect, SL = this.shadowSlide;
      if (slid) { SL[0] += Math.round((lx - this.shadowRect[0]) / texel); SL[1] += Math.round((ly - this.shadowRect[1]) / texel); }
      SK[0] = kx; SK[1] = ky; SK[2] = kr; SK[3] = D[0]; SK[4] = D[1]; SK[5] = D[2];
      this.shadowKey = SK; if (!slid) this.shadowStaticDirty = this.shadowMoved = true;
    }
    const SR = this.shadowRect = (this._sr ||= [0, 0, 0]); SR[0] = lx; SR[1] = ly; SR[2] = R;   // (kept arrays: null still forces a re-cast)
    mat4.ortho(this.lightProj, lx - R, lx + R, ly - R, ly + R, 1, 700);
    mat4.multiply(this.lightVP, this.lightProj, this.lightView);
    const bias = SHADOW_BIAS;
    mat4.multiply(this.shadowMat, bias, this.lightVP);
    const SC = this.shadowC = (this._sc ||= [0, 0, 0]); SC[0] = cx; SC[1] = cz; SC[2] = R;
    }

    // lights (point + spot)
    const lights = f.lights || [];
    this.numLights = sk.lights ? 0 : Math.min(12, lights.length);   // (BF.bench 'lights': what the point lights cost)
    this.lightPos.fill(0); this.lightCol.fill(0); this.lightDir.fill(0);
    for (let i = 0; i < 24; i++) { const o = i * 4; this.lightOcc[o] = 1; this.lightOcc[o + 1] = 1; this.lightOcc[o + 2] = 0; this.lightOcc[o + 3] = 0; }   // x0 > x1: no blocker
    for (let i = 0; i < this.numLights; i++) {
      const L = lights[i];
      const o = i * 4, lp = this.lightPos, lc = this.lightCol, ld = this.lightDir;
      lp[o] = L.x; lp[o + 1] = L.y; lp[o + 2] = L.z; lp[o + 3] = L.r;
      lc[o] = L.cr * L.i; lc[o + 1] = L.cg * L.i; lc[o + 2] = L.cb * L.i; lc[o + 3] = 0;
      if (L.dir && !sk.spotCone) { ld[o] = L.dir[0];   // (BF.bench 'spotCone': spot lights drawn as point lights)
        ld[o + 1] = L.dir[1]; ld[o + 2] = L.dir[2]; ld[o + 3] = L.cos; } else ld[o + 3] = -2;
      if (L.occ && !sk.lightOcc) for (let k = 0; k < Math.min(2, L.occ.length); k++) { const b = L.occ[k], q = (i * 2 + k) * 4; for (let j = 0; j < 4; j++) this.lightOcc[q + j] = b[j]; this.lightOccTop[i * 2 + k] = b[4]; }
    }
    { // the light grid (uLightGrid in COMMON): 8x8 cells of LIGHT_CELL m round the camera; a light sets its bit in every
      // cell its reach touches (clamped to the grid, so the edge cells hold what reaches past them)
      const C = LIGHT_CELL, gx = Math.floor(cam.pos[0] / C) * C - 4 * C, gz = Math.floor(cam.pos[2] / C) * C - 4 * C, G = this.lightGrid;
      G.fill(0); this.lightGridO[0] = gx; this.lightGridO[1] = gz; this.lightGridO[2] = sk.lightGridOff ? 0 : 1 / C;   // (lightGridOff: BF.bench, what the grid saves)
      for (let i = 0; i < this.numLights; i++) {
        let x = this.lightPos[i * 4] - gx, z = this.lightPos[i * 4 + 2] - gz, r = this.lightPos[i * 4 + 3];
        const L = lights[i];
        if (L.dir && L.cos > 0.25 && !sk.spotCone) {   // a spot: its cone (to its reach) lies within r * sqrt(1.25 - cos) of the cone's middle
          x += L.dir[0] * r * 0.5; z += L.dir[2] * r * 0.5; r *= Math.sqrt(1.25 - L.cos);
        }
        stampLightGrid(G, 1 << i, x, z, r, C);
      }
    }

    // f.dyn / f.vm: { buckets: [{ data, n }] } per SHAPE
    const send = this._send || (this._send = (t, data, n) => this.uploadInstances(t, data, n));
    // (as the shadow map is drawn this frame: those that can cast into it first in each list, `casts` of them)
    const cast = !doShadow ? send : this._sendCast || (this._sendCast = (t, data, n) => { t.casts = this.castersFirst(t, data, n); this.uploadInstances(t, data, n); });
    this.dynShapes.fill(f.dyn.buckets, cast);
    this.dynShadowShapes.fill(f.dynShadow?.buckets, cast);
    this.viewShapes.fill(f.dynView?.buckets, send);
    if (f.still && f.still.version !== this.stillVersion) {   // what stands still changed (a cut-off band, a crater under it, a mast down): drawn again at once
      this.stillVersion = f.still.version;
      this.stillShapes.fill(f.still.w.buckets, send);   // (where it changed: main.js endStill's marks)
    } else if (!f.still && this.stillVersion !== -1) { this.stillVersion = -1; this.stillShapes.fill(null); this.shadowStaticDirty = true; }
    this.vmShapes.fill(f.vm.buckets, send);
    this.vmGlassShapes.fill(f.vmGlass?.buckets, send);
    if (this.portraitReq) this.portraitShapes.fill(this.portraitReq.shapes.buckets, send);
    this.flushSplats();
    if (f.benders) this.benders.set(f.benders);
    if (!this.skip?.bonesOnce) this.uploadBones(f.chars);   // (BF.bench 'bonesOnce': the soldiers keep the bones already uploaded - what re-uploading them each frame costs)

    // ---- shadow pass ----
    this.pmark('shadow');
    if (doShadow) {
    const SS = this.shadowSize;
    gl.viewport(0, 0, SS, SS);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true);
    gl.colorMask(false, false, false, false);
    gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK);
    gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(2.0, this.shadowDepth === gl.DEPTH_COMPONENT16 ? 1.0 : 4.0);   // (a unit is the depth's own step: 1 cm of 16 bits, next to nothing of more)
    this.boxCorner(this.shadowLight, 0, true);
    this.shadowStill(sk);   // (terrain, buildings, bags, props and what else stands still)
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.shadowStaticFbo);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.shadowFbo);
    gl.blitFramebuffer(0, 0, SS, SS, 0, 0, SS, SS, gl.DEPTH_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFbo);
    this.pmark('shadowDyn');
    P.boxD.use().m4('uViewProj', this.lightVP);
    this.drawShapesLow(P.boxD, this.dynShapes);
    this.drawShapesLow(P.boxD, this.dynShadowShapes);
    this.drawCharacters(f.chars, true);
    gl.disable(gl.CULL_FACE);
    if (P.flagD.ready()) this.drawFlagCloths(P.flagD.use().m4('uViewProj', this.lightVP), f.cloths, true);
    if (!this.q.lean) {   // (lean: in the kept map)
    this.pmark('shadowFoliage');
    this.cullFoliage('shadow', this.shadowC[0], this.shadowC[1], this.shadowC[2] * 1.1);
    P.treeD.use().m4('uViewProj', this.lightVP).f('uTime', this.time).v4('uWind', E.wind).f('uWet', E.wet).f('uCut', 0.5);
    { const lb = P.treeD.u('uBenders[0]'); if (lb) gl.uniform4fv(lb, this.benders); }
    this.drawFoliage(P.treeD, true);
    }
    // fading from the previous light: its map gets this frame's moving casters too (so soldiers, vehicles and swaying
    // trees don't fade out and back), drawn with its camera over its static cache
    this.shadowFade = this.shadowFadeAt < 0 ? 1 : Math.min(1, (this.time - this.shadowFadeAt) / (this.shadowFadeLen || SHADOW_FADE));
    if (this.shadowFade < 1) {
      this.pmark('shadowFade');
      gl.activeTexture(gl.TEXTURE9); gl.bindTexture(gl.TEXTURE_2D, null); gl.activeTexture(gl.TEXTURE0);   // (not sampled while it's drawn into)
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.shadowPrevStaticFbo);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.shadowPrevFbo);
      gl.blitFramebuffer(0, 0, SS, SS, 0, 0, SS, SS, gl.DEPTH_BUFFER_BIT, gl.NEAREST);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowPrevFbo);
      const VP = this.lightVP; this.lightVP = this.lightVPPrev;
      gl.enable(gl.CULL_FACE); this.boxCorner(this.shadowLightPrev, 0, true);
      P.boxD.use().m4('uViewProj', this.lightVP);
      this.drawShapesLow(P.boxD, this.dynShapes);
      this.drawShapesLow(P.boxD, this.dynShadowShapes);
      this.drawCharacters(f.chars, true);
      gl.disable(gl.CULL_FACE);
      if (P.flagD.ready()) this.drawFlagCloths(P.flagD.use().m4('uViewProj', this.lightVP), f.cloths, true);
      P.treeD.use().m4('uViewProj', this.lightVP).f('uCut', 0.5);
      this.drawFoliage(P.treeD, true);
      this.lightVP = VP;
    }
    gl.disable(gl.POLYGON_OFFSET_FILL);
    gl.colorMask(true, true, true, true);
    }
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true);
    // the cloud dome, before the scene pass starts: switching targets in the middle of it would make a tiled GPU
    // write the multisampled scene out and read it back in
    this.pmark('clouds');
    this.bakeGround(f);
    this.drawCloudDome(sk.clouds || this.q.lean && doShadow);   // (lean: the shadows' frames and the clouds' take turns)
    // the grass's clumps that came into its rings, and the wind over it (grass.js)
    { const gc = f.grassCenter || cam.pos, x = gc[0], z = gc[gc.length === 2 ? 1 : 2]; this.grassFlags = f.flags;
      this.pmark('grassBake');
      if (!sk.grass && !this.noFoliage) this.grassField.prepare(this, [x, z], { high: cam.pos[1] - this.map.heightAt(cam.pos[0], cam.pos[2]), near: sk.grassNear ? 0 : this.q.grassNear, n: this.q.grass, floor: f.overhead ? 0 : this.grassFloor ?? FLOOR.n, lean: this.q.leanGrass && !sk.leanGrass }); }
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true);

    // ---- main pass ----
    this.pmark('terrain');
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.samples > 1 ? this.msFbo : this.sceneFbo);
    if (this.rehearsal && (this.calm || !((this.peek = (this.peek | 0) + 1) % 8))) this.rehearsal.watch(this.samples > 1 ? this.msFbo : this.sceneFbo, this.calm);   // (in play what's new is only noted, now and then: built off it)
    gl.viewport(0, 0, this.w, this.h);
    gl.clearColor(E.hor[0], E.hor[1], E.hor[2], 1);   // (the sky covers it; should a pixel ever show it, it's as bright as what's round it - one pale blue at every hour blazed at night)
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    if (this.maskTex) { gl.drawBuffers(MASK_ON); gl.clearBufferfv(gl.COLOR, 1, [0, 0, 0, 0]); gl.drawBuffers(MASK_OFF); }
    this.pmark('viewmodel'); this.weaponDepth(f, cam, aspect, sk); this.pmark('terrain');
    // Depth first: the buildings drawn once with a shader that writes only depth, before anything is shaded - each
    // pixel then runs the costly material shader for the one surface it shows: not for every floor, partition and
    // roof layer behind a wall (they were shaded and then covered: in a town street the buildings' pass cost several
    // times its pixels), nor for the ground behind the houses. Back faces culled as in the shaded pass (the shadow pass
    // leaves culling off): drawn from both sides it rasterized every box twice, and a box the camera stood inside hid
    // what lay beyond it with depth the shaded pass never drew over (found with the level editor's player camera)
    gl.enable(gl.CULL_FACE);
    this.mainPass = true; this.boxCorner(cam.pos, 1);
    if (!sk.static && !sk.staticShade && !sk.noPrepass && this.staticBoxesView.count) {
      this.pmark('prepass');
      gl.colorMask(false, false, false, false);
      this.preDepth(true); P.boxD.use().m4('uViewProj', this.viewProj).f('uSway', 0); this.drawStatic(P.boxD, true); this.preDepth(false);
      gl.colorMask(true, true, true, true);
      this.pmark('terrain');
    }

    // A depth pre-pass, then the shading pass over it, writing no depth: leaf cards discard their cut-outs, and a shader that may
    // discard and writes depth keeps the GPU from skipping hidden pixels, so every card behind another was shaded in full (the
    // shadow taps, the lights, fog) - an Intel laptop's dearest pass in a forest. The depth is laid a hair further off (preDepth) and
    // the leaves drawn at it or nearer: at EQUAL depth, the two programs working a leaf's place out a last digit apart on Windows, it
    // had its depth and no colour, and nor the sky's over it - bits of the trees flickered in the pale colour the picture was cleared to. Not on Apple GPUs (vmPrepass: they skip
    // hidden pixels themselves; there the pre-pass cost ~0.7 ms more in the forest, M1 Pro 1080p). BF.bench
    // 'foliagePre' draws it without (its cost: what the pre-pass saves).
    // And before the ground, the buildings and all else are shaded, not after: these GPUs shade in the order they're given things, so what
    // stands behind the leaves was worked out and then covered - the ground, a frame's dearest pixels there, 15-25% of it on three maps
    // (to compare: renderer.skip = { treesFirst: true } lays it after them, { nearFirst } the ground in the order it lies in, { ownLists } the
    // boxes in one list for all of box's programs, { clumpLists } every cell of the grass)
    const pre = this.vmPrepass && !sk.foliagePre && !sk.foliage, treesFirst = pre && !sk.treesFirst;
    const treeDepth = () => {
      this.pmark('foliage'); this.cullFoliage('main');
      gl.disable(gl.CULL_FACE); this.coverage(this.samples > 1);
      gl.colorMask(true, true, true, false);   // (a dim leaf colour with it, PRE_LEAF: along a leaf's edge the two passes may cover different pixels)
      P.treeD.use(); this.setCommon(P.treeD, this.viewProj); P.treeD.f('uCut', 0.35);   // (the shadow program, cut where the shading pass discards)
      gl.uniform4fv(P.treeD.u('uBenders[0]'), this.benders);
      this.preDepth(true); this.drawFoliage(P.treeD); this.preDepth(false);
      gl.colorMask(true, true, true, true); this.coverage(false, false); gl.enable(gl.CULL_FACE);
    };
    if (treesFirst) { treeDepth(); this.pmark('terrain'); }

    if (!this.padData) {   // vehicle depots: (x, z, yaw, type) - asphalt bays, helipads (terrain decals)
      this.padData = new Float32Array(96);   // (the depots: up to 24 pads, LIMITS.pads in server/mapcheck.js and the shader's uPads[24]; the cable car cabins and the jeeps parked out by buildings have none)
      const pads = (this.map.vehicleSpawns || []).filter((sp) => sp.type !== 3 && !sp.field).slice(0, 24);
      pads.forEach((sp, i) => this.padData.set([sp.x, sp.z, sp.yaw, PAD_KIND[sp.type] ?? 1], i * 4));
      this.padCount = pads.length; this.padIndex(this.padData.subarray(0, pads.length * 4));
      // the chunks a pad reaches (~7 m from its centre) are drawn with the pad variant
      const R = 8;
      for (const c of this.terrain.chunks) {
        const hw = (TERRAIN_CHUNK * MAP_SIZE) / MAP_RES / 2;
        c.pads = pads.some((sp) => Math.abs(sp.x - c.x) < hw + R && Math.abs(sp.z - c.z) < hw + R);
      }
    }
    // puddles need standing water: smoothstep(0.35, 0.8, uWet) in the shader is zero below 0.35
    const wet = (E.wet > 0.35 && !this.biomePal().snow) !== !!sk.terrainWetSwap;   // (no rain puddles on snow)   // BF.bench 'terrainWetSwap': the other variant, to compare
    const lite = !!this.q.terrainLite !== !!sk.terrainLiteSwap, ed = this.showCombatLine || this.overlay.some((v) => v > 0);   // (ed: the level editor's overlays)
    this.updateSmoothPatch();
    if (sk.terrainShade) { P.terrainD.use().m4('uViewProj', this.viewProj); this.bindHeightF(P.terrainD); gl.bindVertexArray(this.terrain.vao); if (!sk.terrain) { this.drawTerrainChunks(null); this.drawSmoothPatch(P.terrainD); } }   // BF.bench: same triangles, trivial shading
    // (a third pass: the land beyond the combat area, the ring, with the terrain's own variant - the lite one alone
    // drew a lighter band from the map's edge on: ~0.5 ms less from the overview on an M1 Pro, but a seam)
    else for (const lamps of this.terrainLamps()) for (const pass of this.ring && !sk.skirt ? PASSES3 : PASSES2) {
      const pads = pass === 1, ringPass = pass === 2, li = lite;
      // (lamps: the chunks, patch and ring a lamp reaches, in the variant with them; the rest without, T_NOLAMPS)
      if (ringPass ? this.lampRing !== lamps : !this.lampChunksIn(pads, lamps)) continue;
      // (the variant without comes after the first picture and is drawn with once off live play first, prewarm: till then the one with
      // them draws it all, the same to look at; at most NL_WAIT frames, should there be no such moment)
      const NL = li ? P.terrainLiteNL : P.terrainNL, full = lamps || ed || !this.settled(NL);
      const baked = !ringPass && !pads && !ed && !sk.baked && this.q.lean && !!this.ground?.whole;   // (out of its pictures; not where the vehicles' bays are: their lines are finer than a texel)
      const PT = baked ? lamps ? P.terrainBaked : P.terrainBakedNL : full ? this.groundFor(li) : NL;
      PT.use(); this.setCommon(PT, this.viewProj); this.bindHeightF(PT);
      PT.i('uPuddles', wet ? 1 : 0);
      this.groundUniforms(PT, f, pads);
      if (baked) for (let i = 0; i < 2; i++) { gl.activeTexture(gl.TEXTURE0 + GROUND_UNIT + i); gl.bindTexture(gl.TEXTURE_2D, this.ground.tex[i]); PT.i(i ? 'uGroundN' : 'uGroundC', GROUND_UNIT + i); }
      if (ringPass) { if (!sk.terrain) { this.pmark('skirt'); this.drawSkirtRing(PT); this.pmark('terrain'); } continue; }   // (BF.bench 'skirt': without the land beyond)
      if (sk.terrain) continue;
      const patch = pads === this.smoothOnPads() && lamps === this.lampSmooth, first = patch && this.vmPrepass && !sk.nearFirst;   // (the ground underfoot before what's behind it: drawTerrainChunks)
      if (first) this.drawSmoothPatch(PT);
      gl.bindVertexArray(this.terrain.vao); this.drawTerrainChunks(pads, lamps); if (patch && !first) this.drawSmoothPatch(PT);
    }

    this.pmark('static');
    P.box.use(); this.setCommon(P.box, this.viewProj); P.box.f('uSway', 0);
    // TAA's mask is written by what stands still too, as nothing, till the first picture is up: with and without it are two builds of
    // the program to Metal, 0.6 s each. The one without comes a few frames on, off live play - not left till TAA is switched off,
    // which may be in a fight
    if (this.maskTex && !(this.bothMasks ||= this.shown && this.calm && (this.shownFor = (this.shownFor || 0) + 1) > 20)) { this.mask(true); P.box.v2('uMask', 0, 0); }
    if (sk.staticShade) {   // BF.bench 'staticShade': the same boxes with a trivial shader (what their pixel shading costs)
      this.mask(false); P.boxD.use().m4('uViewProj', this.viewProj); this.drawStatic(P.boxD); P.box.use(); this.mask(!this.bothMasks);
    } else if (!sk.static) { this.drawStatic(P.box); this.drawBoxes(P.box, this.staticBags); this.drawBoxes(P.box, this.staticBagsLo); this.drawBoxes(P.box, this.staticBagBoxes); if (this.brokenView?.count) this.drawBoxes(P.box, this.brokenView); }
    if (!sk.crags) this.crags?.draw();
    if (!sk.mud) this.mud?.draw();
    if (!sk.props) {
      for (const name in this.propSets) {
        const set = this.propSets[name];
        if ((this.leafy = name === 'fern') && this.noFoliage) continue;
        P.box.f('uSway', name === 'fern' ? 1 : 0); this.drawBoxes(P.box, set);
        if (set.lv) { this.drawBoxes(P.box, set.lv.s1); this.drawBoxes(P.box, set.lv.s2); }
      }
      this.leafy = false;
      P.box.f('uSway', 0);
    }
    this.pmark('dynamic');
    if (!sk.dynamic) {
      if (this.backFaces) { gl.disable(gl.CULL_FACE); P.box.f('uBackFaces', 1); }   // (the model lab: back faces shown, in magenta)
      this.mask(true); P.box.v2('uMask', 0.5, 0); this.drawShapes(P.box, this.dynShapes); this.drawSheets(this.dynShapes, 0.5);   // (what moves on its own: TAA's reactive mask)
      if (this.bothMasks) this.mask(false); P.box.v2('uMask', 0, 0); this.drawShapes(P.box, this.viewShapes); this.drawSheets(this.viewShapes, 0); this.drawWoodFloor();
      if (this.backFaces) { gl.enable(gl.CULL_FACE); P.box.f('uBackFaces', 0); }
    }
    this.mask(false);
    this.boxCorner(null);
    this.pmark('chars');
    if (!sk.chars && f.chars?.list.length && this.chars) { this.mask(true); this.programs.skin.use().v2('uMask', 0.7, 0);   // (used only to be drawn with: marked used before the soldiers were in, prewarm had passed it by, and it was built in the middle of the title or of play)
      this.drawCharacters(f.chars, false); this.mask(false); }

    this.pmark('flagCloths');
    gl.disable(gl.CULL_FACE);
    if (!sk.flagCloths) { P.flag.use(); this.setCommon(P.flag, this.viewProj); this.drawFlagCloths(P.flag, f.cloths); }
    // decals on structures (multiplicative, no depth writes)
    this.pmark('decals');
    if (this.decals.count && !sk.decals) {
      gl.disable(gl.CULL_FACE);
      gl.depthMask(false); gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(-2, -4);
      gl.enable(gl.BLEND); gl.blendFunc(gl.DST_COLOR, gl.ZERO);
      this.programs.decal.use().m4('uViewProj', this.viewProj).v3('uCamPos', this.camPos).f('uTime', this.time);
      gl.bindVertexArray(this.decals.vao);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, this.decals.count);
      this.stats.draws++;
      gl.disable(gl.BLEND); gl.disable(gl.POLYGON_OFFSET_FILL); gl.depthMask(true);
    }
    this.pmark('foliage');
    if (!pre) this.cullFoliage('main'); else if (!treesFirst) { treeDepth(); gl.disable(gl.CULL_FACE); }
    this.coverage(this.samples > 1);
    if (pre) gl.depthMask(false);   // (their depth is down already)
    const vel = this.velOn && !sk.taaVel, PF = vel ? P.treeV : P.tree;
    PF.use(); this.setCommon(PF, this.viewProj); if (vel) { this.velSetup(PF); this.mask(true); }
    gl.uniform4fv(PF.u('uBenders[0]'), this.benders);
    if (!sk.foliage) this.drawFoliage(PF);
    if (vel) this.mask(false);
    gl.depthMask(true);
    this.coverage(false, false);

    this.pmark('grass');
    if (this.grassField.active && !sk.grass && !this.noFoliage) {
      const gv = vel && !this.grassField.lite, p = this.grassField.lite ? P.grassLite : gv ? P.grassV : P.grass;
      this.grassSetup(p, cam); if (gv) { this.velSetup(p); this.mask(true); }
      this.grassField.draw(this, p, (m) => this.pmark(m)); if (gv) this.mask(false);
      this.coverage(false, false);
    }

    if (this.vmDrawn) { this.pmark('viewmodel'); this.weaponColour(f); }
    this.pmark('sky');
    P.sky.use(); this.setCommon(P.sky, this.viewProj); P.sky.m4('uInvViewProj', this.invViewProj).v3('uMoonDir', E.moon);
    gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, this.cloudDome.tex); P.sky.i('uClouds', 3);
    gl.depthMask(false);
    gl.bindVertexArray(this.fsTri); if (!sk.sky) gl.drawArrays(gl.TRIANGLES, 0, 3);
    const rehearsed = this.rehearsal?.end(!f.overhead) && this.calm;   // (the scene's solid part, all that's drawn with MSAA)
    if (this.samples > 1) this.resolveScene();

    const aoOn = this.q.ao && (this.postFx || POST_DEFAULTS).ao !== false && !sk.ao && !f.overhead, sun = this.planBeams(f, cam, sk), beams = sun || this.planCones(f, cam, sk);
    if (sun && this.cones?.k > 0) conePlan(this.cones, { off: true }, 0);   // (day again: the lamps' cones start from nothing next time)
    const refl = this.planReflect(f, sk);
    if (aoOn || beams || refl) this.drawAO(aoOn, beams, refl);
    gl.depthMask(false);
    this.pmark('water');
    // alpha keeps meaning "solid" for the light-shaft mask: dst.a = src.a + dst.a * (1 - src.a)
    gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    P.water.use(); this.setCommon(P.water, this.viewProj);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.heightTex);
    this.updateIceHoles();   // (returns at once unless the holes changed)
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, this.iceTex);
    P.water.i('uHeight', 1).i('uIceHole', 2).f('uMapSize', MAP_SIZE).f('uHeightRes', MAP_RES).f('uSea', this.biomePal().sea);
    gl.activeTexture(gl.TEXTURE11); gl.bindTexture(gl.TEXTURE_2D, this.ring ? this.ring.height : this.blankTex()); P.water.i('uSkirtH', 11).f('uSkirtE', this.ring ? this.ring.E : 1);
    gl.activeTexture(gl.TEXTURE12);
    this.updateContact();   // (returns at once unless the map or a box in the water changed; binds on unit 12)
    gl.bindTexture(gl.TEXTURE_2D, this.contactTex || this.blankTex()); P.water.i('uContact', 12);
    // the boats' hulls (main.js: renderer.hulls, [x, z, yaw, speed] each) for the foam round them
    const H = this.hulls || [], hn = Math.min(8, H.length), HU = (this.hullU ||= new Float32Array(32));
    for (let k = 0; k < hn; k++) HU.set(H[k], k * 4);
    gl.uniform4fv(P.water.u('uHulls'), HU); P.water.i('uHullN', hn);
    gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, this.cloudDome.tex);
    const Q = refl && this.reflSrc, blank = Q ? null : this.blankTex();
    gl.activeTexture(gl.TEXTURE13); gl.bindTexture(gl.TEXTURE_2D, Q ? Q.tex : blank); gl.activeTexture(gl.TEXTURE14); gl.bindTexture(gl.TEXTURE_2D, Q ? this.halfPart.depthCopy : blank);
    P.water.i('uClouds', 3).i('uReflC', 13).i('uReflD', 14).i('uReflN', Q ? refl : 0).f('uReach', 260).f('uDither', this.taa ? 1 : 0).v2('uZ', this.proj[10], this.proj[14]).i2('uMax', this.w - 1, this.h - 1).v2('uReflUv', Q ? Q.u : 1, Q ? Q.v : 1);
    gl.bindVertexArray(this.water.vao);
    if (!sk.water) {   // the wet tiles in view, in one indexed draw
      const T = this.water; this.waterShown(sk);
      const n = T.shown;
      let same = n === T.n;
      for (let q = 0; same && q < n; q++) same = T.idx[q] === T.last[q];
      if (!same) { gl.bufferSubData(gl.ELEMENT_ARRAY_BUFFER, 0, T.idx, 0, n); T.last.set(T.idx.subarray(0, n)); T.n = n; }
      if (n) { gl.drawElements(gl.TRIANGLES, n, gl.UNSIGNED_SHORT, 0); this.stats.draws++; this.stats.tris += n / 3; }
    }

    if (beams) this.applyBeams(beams);

    // window glass: see-through, premultiplied blend, no depth writes
    if (this.glassView.count && !sk.glass) {
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.disable(gl.CULL_FACE);
      P.glass.use(); this.setCommon(P.glass, this.viewProj);
      this.drawBoxes(P.glass, this.glassView);
      gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    }
    this.pmark('particles');
    if (f.parts.count && !sk.particles) {
      this.mask(true); if (this.maskTex) { P.part.use().v2('uMask', 0.8, 0); P.partUp.use().v2('uMask', 0.8, 0); }   // (no mask without TAA: no program switches for it)
      this.drawParticles(f.parts, cam); this.mask(false);
    }

    // rain streaks
    if (E.rain > 0.02 && !sk.rain) {
      const drops = Math.round(this.q.rain * Math.min(1, E.rain * 1.3));
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      P.rain.use().m4('uViewProj', this.viewProj).v3('uCamPos', this.camPos).f('uTime', this.time).v4('uWind', E.wind)
        .f('uMapSize', MAP_SIZE).f('uHeightRes', MAP_RES).f('uIndoor', f.indoor ? 1 : 0).f('uPxScale', 2 * Math.tan(cam.fov / 2) / this.h)
        .f('uSnowfall', this.biomePal().snow > 0 ? 1 : 0).f('uSandstorm', this.biomePal().sand > 0 ? 1 : 0);
      const rc = [E.ambSky[0] * 1.6 + E.sunColor[0] * 0.15 + E.flashAmb[0], E.ambSky[1] * 1.6 + E.sunColor[1] * 0.15 + E.flashAmb[1], E.ambSky[2] * 1.7 + E.sunColor[2] * 0.15 + E.flashAmb[2]];
      if (this.biomePal().sand > 0) { rc[0] *= 1.0; rc[1] *= 0.78; rc[2] *= 0.52; }   // blown sand: ochre
      P.rain.v3('uRainColor', rc);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.heightTex); P.rain.i('uHeight', 1);
      gl.bindVertexArray(this.rainVAO);
      this.mask(true); gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, drops); this.mask(false);
    }
    gl.disable(gl.BLEND);
    gl.depthMask(true);

    this.pmark('viewmodel');
    const optics = this.vmGlassShapes.on.length && P.lens.ready(), flash = f.vmParts?.count && !sk.particles;
    if (this.vmDrawn && (optics || flash)) {   // the weapon's own glass and its flash, over everything (weaponColour drew the rest of it)
      gl.depthRange(0, VM_DEPTH); this.mask(true); if (this.maskTex) P.part.use().v2('uMask', 0.8, 1);
      if (optics) {   // the optics' glass (MAT.LENS): over the weapon, blended - mostly clear, the
        // coating's tint and the sky's reflection toward a grazing look; alpha kept as the scene's (the open-sky mask)
        gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE); gl.depthMask(false);   // (BOX_FS writes premultiplied colour)
        gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(-2, -4);   // (pulled toward the eye: a pane lies just off its optic's body)
        gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK);   // (one face of each pane: both blended, a thin disc's back and front overlapped in wedges; culling is on here already - the
        // weapon's pass turns it on and the arms turn it back on - so it's left on, not asked: gl.isEnabled is a synchronous round trip to Safari's GPU process)
        P.lens.use(); if (this.maskTex) P.lens.v2('uMask', 0.5, 1); this.setCommon(P.lens, this.vmViewProj); this.drawShapes(P.lens, this.vmGlassShapes);
        gl.disable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(0, 0);
        gl.disable(gl.BLEND); gl.depthMask(true);
      }
      if (flash) {
        gl.disable(gl.CULL_FACE);
        const vc = Math.min(f.vmParts.count, this.vmPartsGL.capacity);
        this.sendOver(this.vmPartsGL, f.vmParts.data, vc * PART_STRIDE, this.vmPartsGL.capacity * PART_STRIDE * 4);
        gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
        P.part.use(); this.setCommon(P.part, this.vmViewProj);
        P.part.v3('uCamRight', this.camRight).v3('uCamUp', this.camUp);
        gl.bindVertexArray(this.vmPartsGL.vao);
        gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, vc);
        gl.disable(gl.BLEND); gl.depthMask(true);
      }
      gl.depthRange(0, 1);
    }
    this.mask(false);
    if (rehearsed) { this.smooth.add(this.rehearsal.samples); this.applyQuality(); }   // (the targets follow with the next frame)
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.DEPTH_TEST);

    const taaOut = this.taaOn ? this.taaResolve(f) : null;   // (the scene as the composite shows it: TAA's output, or the scene itself)

    // ---- bloom ----
    this.mainPass = false;
    this.pmark('post');
    const PX = this.postFx || POST_DEFAULTS;
    const bloomLevels = PX.bloom ? Math.min(this.bloom.length, this.q.bloomLevels) : 0;
    gl.bindVertexArray(this.fsTri);
    P.down.use();
    let src = this.sceneTex, sw = this.w, shh = this.h, sW = this.W, sH = this.H;
    if (!sk.post) for (let i = 0; i < bloomLevels; i++) {
      const b = this.bloom[i];
      gl.bindFramebuffer(gl.FRAMEBUFFER, b.fbo);
      gl.viewport(0, 0, b.w, b.h);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, src);
      P.down.i('uTex', 0).v2('uTexel', 1 / sw, 1 / shh).v2('uScale', sw / sW, shh / sH).f('uPrefilter', i === 0 ? 1 : 0).f('uThreshold', (this.hdr ? 2.4 : 0.85) / Math.max(0.35, E.exposure)); // only emitters/sky/fire bloom, never lit surfaces
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      src = b.tex; sw = b.w; shh = b.h; sW = b.W; sH = b.H;
    }
    P.up.use();
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    for (let i = sk.post ? -1 : bloomLevels - 2; i >= 0; i--) {
      const b = this.bloom[i], s = this.bloom[i + 1];
      gl.bindFramebuffer(gl.FRAMEBUFFER, b.fbo);
      gl.viewport(0, 0, b.w, b.h);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, s.tex);
      P.up.i('uTex', 0).v2('uTexel', 1 / s.w, 1 / s.h).v2('uScale', s.w / s.W, s.h / s.H);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.disable(gl.BLEND);

    // ---- light shafts & sun flare ----
    // the sun's screen position: rays fade as it leaves the screen, and need it in front of the camera
    const S = E.sun, sw4 = this.viewProj;
    const sx = this.camPos[0] + S[0] * 1000, sy = this.camPos[1] + S[1] * 1000, sz = this.camPos[2] + S[2] * 1000;
    const scx = sw4[0] * sx + sw4[4] * sy + sw4[8] * sz + sw4[12], scy = sw4[1] * sx + sw4[5] * sy + sw4[9] * sz + sw4[13];
    const scw = sw4[3] * sx + sw4[7] * sy + sw4[11] * sz + sw4[15];
    let rayK = 0, flareK = 0, su = 0.5, sv = 0.5;
    if (scw > 0 && !this.under && this.q.rays && (PX.rays || PX.flare)) {
      su = scx / scw * 0.5 + 0.5; sv = scy / scw * 0.5 + 0.5;
      const off = Math.max(Math.abs(su - 0.5), Math.abs(sv - 0.5));
      const sunUp = smoothstep(-0.02, 0.08, S[1]) * (1 - smoothstep(0.75, 1, E.cloud));
      const facing = smoothstep(0.0, 0.5, scw / Math.hypot(scx, scy, scw));
      rayK = PX.rays ? sunUp * facing * (1 - smoothstep(0.75, 1.25, off)) * (1 - (this.overhead || 0)) : 0;
      flareK = !PX.flare ? 0 : sunUp * (1 - smoothstep(0.42, 0.52, off)) * (1 - (this.overhead || 0));
    }
    if (rayK > 0.01 && !sk.post) {
      this.pmark('rays');
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.rays.fbo);
      gl.viewport(0, 0, this.rays.w, this.rays.h);
      P.rays.use();
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.sceneTex);
      P.rays.i('uScene', 0).v2('uScale', this.w / this.W, this.h / this.H).v2('uSun', su, sv).f('uAspect', this.w / this.h).i('uSamples', this.q.rays);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    // warm, long shafts at a low sun; thicker in hazy, dusty air
    const rk = rayK * 0.32 * (1 + smoothstep(0.003, 0.01, E.fog) * 0.6) * (1 + smoothstep(0.35, 0.05, S[1]) * 0.5);
    const rayCol = [E.sunColor[0] * rk, E.sunColor[1] * rk, E.sunColor[2] * rk];
    const fk = flareK * (this.hdr ? 1 : 0.6) * (1 - E.night);
    // how much of the sun shows, once for the frame (SUNVIS_FS), for the shafts and the flare
    if (!this.sunVis) {
      const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, 1, 1);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      const fbo = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      this.sunVis = { tex, fbo };
    }
    if (rayK > 0.01 || fk > 0) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.sunVis.fbo);
      gl.viewport(0, 0, 1, 1);
      P.sunVis.use();
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.sceneTex);
      P.sunVis.i('uScene', 0).v4('uSceneVp', [this.w / this.W, this.h / this.H, 1 - 0.5 / this.w, 1 - 0.5 / this.h]).v2('uSun', su, sv).f('uAspect', this.w / this.h);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    const upscale = (taaOut ? this.ow : this.w) / Math.max(1, cssSize(this.canvas).w * (window.devicePixelRatio || 1));
    const sharpen = PX.sharpen ? clamp(0.35 + (1 - upscale) * 1.4, 0.35, 0.9) : 0;

    // ---- composite ----
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    const ow = this.ow, oh = this.oh;   // the output's size, TAA or not: over the overviews TAA rests, but the canvas is still laid out for its upscale (setView) - drawn at the scene's size there, the picture filled the lower left alone, black round it
    gl.viewport(0, 0, ow, oh);   // (the canvas's lower-left part: its transform shows just that)
    if (sk.unseen) gl.viewport(-4, -4, 1, 1);   // (FIRST_STEPS: nothing of it on the screen)
    P.comp.use();
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, taaOut ? taaOut.tex : this.sceneTex);
    const bloom = bloomLevels ? this.bloom[0] : null;
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, bloom?.tex || this.sceneTex);
    const post = f.post;
    const compositeLite = !!this.q.compositeLite !== !!sk.compositeLiteSwap;
    P.comp.i('uScene', 0).i('uBloom', 1).f('uBloomStrength', bloom ? (this.hdr ? 0.11 : 0.25) : 0).i('uCompositeLite', compositeLite ? 1 : 0)
      .f('uExposure', this.hdr ? E.exposure : Math.min(1.6, E.exposure * 1.2)).f('uDamage', post.damage).f('uAberration', post.aberration).f('uTime', this.time)
      .f('uHealth', post.health).f('uFlash', post.flash).f('uUnderwater', post.underwater ? 1 : 0)
      .f('uRainLens', post.rainLens || 0).f('uNight', E.night).f('uFade', post.fade || 0).f('uUnderDepth', post.underDepth || 0)
      .f('uSuppress', post.suppress || 0).f('uAspect', this.w / this.h).f('uMini', post.mini || 0).f('uGrain', post.grain ?? 1).v2('uSoft', post.soft || 0, post.softPx || 0);
    const b0 = bloom || { w: this.w, h: this.h, W: this.W, H: this.H }, vp = (w, h, W, H) => [w / W, h / H, 1 - 0.5 / w, 1 - 0.5 / h];
    P.comp.v4('uSceneVp', taaOut ? vp(ow, oh, taaOut.W, taaOut.H) : vp(this.w, this.h, this.W, this.H)).v4('uBloomVp', vp(b0.w, b0.h, b0.W, b0.H)).v4('uRaysVp', vp(this.rays.w, this.rays.h, this.rays.W, this.rays.H));
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, this.rays.tex);
    gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, this.sunVis.tex);
    P.comp.i('uSunVis', 3).i('uRays', 2).v3('uRayCol', rayK > 0.01 ? rayCol : [0, 0, 0]).v4('uSunFlare', [su, sv, fk, 0]).v2('uTexel', 1 / (taaOut ? ow : this.w), 1 / (taaOut ? oh : this.h)).f('uSharpen', sharpen);
    // the biome's and hour's mood over the grade (moodFor; BF.renderer.moodOff = true: the grade alone, to compare)
    const MD = this.moodNow = moodFor(this.map?.biome, E, this.moodNow);
    P.comp.v4('uMood', this.moodOff ? [1, 0, 0, 0] : MD.mood).v3('uMoodLo', MD.lo).v3('uMoodHi', MD.hi).v3('uMoodNight', MD.night);
    // depth of field (post.dof: { aim, world, focus }; COMPOSITE_FS dof): the scene's depth as a texture (copyDepth),
    // the weapon told by its own part of it; unit 4
    const DF = post.dof, aimK = DF && this.vmDrawn ? DF.aim || 0 : 0, worldK = DF && !this.vmDrawn ? DF.world || 0 : 0;
    const dofOn = (aimK > 0.01 || worldK > 0.01) && !!this.halfPart && !this.dofOff && !compositeLite;   // (the lite composite skips it: no depth copy for nothing - a store of the depth on a tiled GPU every aimed frame)
    if (dofOn) {
      const H = this.halfPart;
      this.copyDepth(); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, H.depthCopy); gl.activeTexture(gl.TEXTURE0);
      const Pr = this.proj, Vm = this.vmProj;
      P.comp.i('uDepthT', 4).v2('uDepthVp', this.w / this.W, this.h / this.H).v4('uDofZ', [Pr[10], Pr[14], Vm[10], Vm[14]]);
    }
    P.comp.v4('uDof', dofOn ? [aimK, worldK, DF.focus || 10, (DF.max ?? 0.012) * (this.dofGain ?? 1)] : [0, 0, 0, 0]);   // (BF.renderer.dofGain: wider or narrower, to tune)
    this.dofLast = dofOn ? [aimK, worldK] : null;
    P.comp.f('uFxaa', !this.taaOn && (PX.aa === 'both' || PX.aa === 'fxaa') ? 1 : 0).i('uGrade', PX.grade === 'gritty' ? 1 : PX.grade === 'neutral' ? 0 : 2)
      .f('uClarity', PX.grade === 'vivid' ? 0.3 : 0).f('uDirt', PX.dirt ? 1 : 0).f('uVignette', PX.vignette ? (PX.grade === 'vivid' ? 0.8 : 1) : 0);
    // motion blur: post.motion 0..1 (0 off: the setting, a scope, the overview); post.run 0..1 narrows the clear middle
    const MB = this.motion, mk = PX.motion && MB ? (post.motion ?? 1) : 0, run = post.run || 0;
    // sprinting: twice the turn's smear, 2.5x the streak ahead, and the clear middle narrower (55% -> 32% of the half-screen)
    P.comp.m4('uReproj', MB ? MB.reproj : ID4).v4('uMotion', [MB ? MB.k * mk * (1 + run) : 0, MB ? MB.radial * mk * (1 + 1.5 * run) : 0, 0.55 - 0.23 * run, 1.15 - 0.25 * run]);
    gl.uniform4fv(P.comp.u('uHeat[0]'), post.heat || ZERO24); gl.uniform4fv(P.comp.u('uShock[0]'), post.shocks || ZERO12);
    if (!sk.offCanvas) gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (sk.composite2) gl.drawArrays(gl.TRIANGLES, 0, 3);   // BF.bench(): drawn twice, the difference is its cost (it can't be left out: it's what the readback waits on)
    if (this.portraitReq && !sk.portrait && !sk.offCanvas) this.drawPortrait(f, ow, oh);
    gl.bindVertexArray(null);
    this.pmark(null);
    // BF.bench(): wait for the whole frame. A pixel of the final image depends on every pass before it, so reading it
    // back can't return early (a readback of an unrelated 1x1 target can, on ANGLE/Metal: see syncProbe)
    if (this.benchSync) this.benchCpuMs = performance.now() - benchT0;   // the JS side: everything up to handing the frame over
    if (this.benchSync && !this.benchHold) gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, this._benchPx ||= new Uint8Array(4));   // (benchHold: a back-to-back run waits once, after its last frame)
  }

  project(x, y, z, out) {
    const m = this.taaOn ? this.vpRaw : this.viewProj;
    const cx = m[0] * x + m[4] * y + m[8] * z + m[12];
    const cy = m[1] * x + m[5] * y + m[9] * z + m[13];
    const cw = m[3] * x + m[7] * y + m[11] * z + m[15];
    if (cw <= 0.05) return null;
    const cs = cssSize(this.canvas);   // (not clientWidth: project() runs for every marker, after the HUD has written styles)
    out.x = (cx / cw * 0.5 + 0.5) * cs.w;
    out.y = (1 - (cy / cw * 0.5 + 0.5)) * cs.h;
    out.d = cw;
    return out;
  }
}
