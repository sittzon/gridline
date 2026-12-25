// The model lab's page, over the game's own page (server.js serves both). The game draws an empty battle; this puts one
// asset at a time on a stage near an HQ through the game's dev hooks and flies an orbit camera round it:
//   - characters (each class, any clip or the game's own blend of gaits and stances, with or without the rifle),
//   - clips (scrubbed frame by frame, the frames checks.js flags one click away),
//   - vehicles (each team's, wheels turning, rotors spinning), weapons, props and the structures' pieces,
//   - detail levels: as the game picks them at the camera's distance, one forced, or all three side by side, with the
//     renderer's LOD tint - and a character's full-detail original, where one's been built (build_original.py);
// and keeps the user's verdict per asset (rating, tags, a note, screenshots) in tools/model-lab/out/notes.json, beside
// the automatic findings, for whoever works on the models next.
import { MESH, PROP_LOOK, MAT, SHAPE } from '/js/renderer.js';
import { mat4 } from '/fieldkit/core/math.js';
import { weaponLook } from '/js/models.js';
import { PART_SCALE, PART_EXTRA, partAt } from '/lab/parts.js';
import { lathe } from '/fieldkit/gfx/geometry.js';
import { refineryPipes, cylMatrix, REFINERY } from '/shared/refinery.js';
import { CLASS_NAMES, FACTIONS, WEAPONS, PRIMARIES, OPTICS, GRIPS, MUZZLES, attByte, primaryWith, PLAYER } from '/shared/constants.js';
import { VDEF, hullBoxes } from '/shared/vehicles.js';
import { SIGNATURE } from '/shared/map.js';
import { cssSize } from '/js/layout.js';
import { loadCharacters } from '/js/characters.js';
import { FX_TAGS, fxOf } from '/lab/fx.js';
import { graphicsPanel } from '/lab/graphics.js';
import { E as EV, HIT } from '/shared/protocol.js';
import { BOOM, SURFACE } from '/shared/constants.js';

const { PI, sin, cos, atan2, asin, hypot, max, min, round, log, exp, abs } = Math;
const until = (cond) => new Promise((done) => { const t = setInterval(() => { if (cond()) { clearInterval(t); done(); } }, 100); });
const el = (tag, props = {}, parent = null, kids = []) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); parent?.append(e); return e; };
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

const KINDS = [['char', 'Characters'], ['clip', 'Animations'], ['veh', 'Vehicles'], ['weapon', 'Weapons'], ['prop', 'Props'], ['struct', 'Structures'], ['show', 'Showpieces'], ['fx', 'Effects'], ['legacy', 'Legacy']];
const VEH = { tank: [0, 0], tankb: [0, 1], jeep: [1, 0], jeepb: [1, 1], heli: [2, 0], helib: [2, 1], boat: [4, 0],
  apc: [5, 0], apcb: [5, 1], aa: [6, 0], aab: [6, 1], theli: [7, 0], thelib: [7, 1], hmg: [8, 0], tow: [9, 0], hflak: [14, 0] };   // [type (VT), make]
const BOTH = new Set(['boat', 'hmg', 'tow', 'hflak', 'bomber']);   // (both sides' alike, listed once: the Kessar's with the bar's 'Kessar' ticked)
// the Showpieces drawn as the game draws them rather than as loose meshes: the strike round's flyable bomber
// (VT.BOMBER, writeSheetBomber's sb_* in its side's colours, props turning, held up its belly's depth over the plate)
// and the armoured train's two kinds of car (VT.TRAIN_LOCO, VT.TRAIN_CAR: writeTrainCar)
const SHOW_VEH = { bomber: [12, 0], atloco: [10, 0], atwagon: [11, 0] };
const vehOf = (a) => { const t = a.kind === 'veh' ? VEH[a.id.slice(4)] : a.kind === 'show' ? SHOW_VEH[a.id.slice(5)] : null; return t && S.kessar && BOTH.has(a.id.slice(a.id.indexOf(':') + 1)) ? [t[0], 1] : t; };
// and the strike bunkers (the server's /lab/api/bunkers: one of each kind off a real strike map, its visible
// colliders, guns and record relative to its middle and floor), dressed by the game's writeBunker (BF.debugBunkers)
let bunkerSet = null, bunkerAsk = null;
const bunkerOf = (a) => {
  if (!a?.bunker) return null;
  if (!bunkerSet && !bunkerAsk) bunkerAsk = fetch('/lab/api/bunkers').then((r) => r.json()).then((j) => { bunkerSet = j.bunkers; fit(); });
  return bunkerSet?.[a.bunker] || null;
};
function bunkerExtent(B) {   // (its colliders, its dressing's footprint - a hill bunker's mound behind it - and the guns)
  const lo = [Infinity, 0, Infinity], hi = [-Infinity, 4, -Infinity];
  for (const x of B.boxes) for (let k = 0; k < 3; k++) { lo[k] = min(lo[k], k === 1 ? max(x[1], -1) : x[k]); hi[k] = max(hi[k], x[k + 3]); }
  const r = B.b.kind === 'hill' ? 13 : B.b.kind === 'round' ? 12 : 9;
  for (const k of [0, 2]) { lo[k] = min(lo[k], -r); hi[k] = max(hi[k], r); }
  return { lo, hi };
}
const TAGS = ['looks right', 'proportions', 'silhouette', 'shading / normals', 'texture', 'colour', 'LOD pop', 'LOD holes', 'too heavy', 'clipping', 'animation pop', 'foot sliding', 'loop seam', 'pose', 'scale'];
// (afternoon the default: at the noon the server keeps the sun stands almost overhead, and a face under it is bands of shade
// and an orange terminator - nothing like what it is in most of a day's light)
const LIGHTS = { afternoon: { time: 15.5, cloud: 0.2 }, noon: null, morning: { time: 8, cloud: 0.2 }, evening: { time: 18.6, cloud: 0.25 }, overcast: { time: 13, cloud: 0.95 }, night: { time: 23.5, cloud: 0.1 } };
const LOD_COL = ['#5fe676', '#ffd127', '#ff4d38'];
const DIST_MAX = 900;   // (the camera's farthest: a 310 m carrier wants ~400 m to frame it, more to see it small)
// ---------------- state
const S = {
  assets: [], notes: {}, kind: 'char', id: null, filter: '',
  cam: { yaw: 0.6, pitch: -0.18, dist: 6, target: [0, 1, 0] },
  lod: 'auto',            // 'auto' | 0 | 1 | 2 | 'orig' | 'row'
  spin: 0, turn: 0,       // turntable speed (rad/s) and where it has got to
  play: true, u: 0, speed: 1, clip: null, bare: true,
  stance: 'stand', walk: 0, way: 0, ads: false,   // way: the game blend's travel, degrees off the facing (+ right: strafing, 180 backing)
  weapon: 0, prim: 0, team: 0, cls: 0,   // what a soldier holds: weapon is its slot (WEAPONS), prim the primary in slot 0 (PRIMARIES); HELD lists them
  sort: (() => { try { return localStorage.getItem('gl.lab.sort') || 'list'; } catch { return 'list'; } })(),   // the list's order (SORTS; kept as gl.lab.sort)
  hitboxes: (() => { try { return localStorage.getItem('gl.lab.hitboxes') === '1'; } catch { return false; } })(),   // the asset's hitboxes drawn over it (kept as gl.lab.hitboxes)
  vPitch: 0, vRoll: 0,     // a vehicle's tilt (degrees: the front up, the right side up), as a slope or a bank would have it
  drive: false, lamps: false, kessar: false, tint: false, backFaces: false, grass: false, trees: false, light: 'afternoon',
  plate: (() => { try { return localStorage.getItem('gl.lab.plate') !== '0'; } catch { return true; } })(),   // the studio's round platform under the asset (kept as gl.lab.plate)   // (off at first: a meadow's grass hides a tank, a wood the chapel)
  stage: (() => { try { return localStorage.getItem('gl.lab.stage') || 'studio'; } catch { return 'studio'; } })(),   // 'studio': the asset alone on a round platform in empty space; 'map': on the level's ground, as in the game
  shot: null,             // a screenshot asked for: { caption, resolve }
  view: null,             // a fixed view (VIEWS, or 'note': the one the asset's note was written at), kept from asset to asset
  ortho: false,           // near-orthographic: a long lens from far off (ORTHO_FOV), for lining parts up
  look: { yaw: 0, pitch: -0.05 },   // first person: where the player looks (dragging turns it)
  fpAds: false, fpReload: -1,       // first person: aimed; a reload frozen at that point (-1: none)
  // an effect (the Effects tab, fx.js): the share of time it runs at (BF.fxRate: slow motion, 0 holds the frame), fired
  // again every fxEvery s (effect time) with Repeat, a laid one running, its variant (per effect), its sound
  fxRate: 1, fxRepeat: false, fxEvery: 2, fxRun: true, fxVar: {}, fxSound: true, fxT: 0, fxAcc: 0, fxHold: 0,
};
// fixed views, round the asset as it stands (S.turn): [camera yaw from its front, pitch]. Front looks at the asset's
// front (its -Z, the way a weapon points and a vehicle drives); right at its right side (+X). In the address too:
// #weapon:pistol/right, #veh:tank/top/ortho, #weapon:pistol/note
const VIEWS = { front: [0, -0.06], back: [PI, -0.06], right: [-PI / 2, -0.06], left: [PI / 2, -0.06], top: [0, -1.55], iso: [-PI / 4, -0.45] };
const VIEW_ALIAS = { side: 'right' };
// every weapon a soldier can hold, for any class (the game's loadouts limit a class's primaries; the lab doesn't):
// each primary in slot 0, then the launcher, knife and pistol
const HELD = [...PRIMARIES.map((P, i) => ({ key: `0:${i}`, name: P.name, weapon: 0, prim: i })),
  ...[1, 2, 3].map((w) => ({ key: `${w}:0`, name: w === 2 ? 'Knife' : WEAPONS[w].name, weapon: w, prim: 0 }))];
{ try { const h = HELD.find((x) => x.key === localStorage.getItem('gl.lab.held')); if (h) { S.weapon = h.weapon; S.prim = h.prim; } } catch { /* no storage */ } }
// the list's orders: as catalogued, by name, heaviest first (a clip: most frames), what the checks found first, the
// user's feedback first (rated highest, then noted)
const SEVERITY = { warn: 0, note: 1, ok: 2 };
const SORTS = {
  list: ['as listed', null],
  name: ['name', (a, b) => a.name.localeCompare(b.name)],
  tris: ['triangles', (a, b) => (b.tris?.[0] ?? b.frames ?? 0) - (a.tris?.[0] ?? a.frames ?? 0)],
  checks: ['findings', (a, b) => (SEVERITY[a.worst] ?? 2) - (SEVERITY[b.worst] ?? 2)],
  feedback: ['feedback', (a, b) => fbRank(b) - fbRank(a)],
};
const fbRank = (a) => { const n = S.notes[a.id]; return n ? (n.rating || 0) * 2 + (n.text || n.shots?.length ? 1 : 0) + (n.rating || n.text || n.shots?.length ? 1 : 0) : 0; };
const FOV = 0.9, ORTHO_FOV = 0.1;   // (the long lens: ~8x as far off, the perspective nearly gone)
// the views a player has: 'fp', first person (the weapon and arms as the game draws them for whoever holds it:
// main.js BF.debugViewModel), and 'eye', the asset from a standing player's eye height; both with the player's own
// field of view (Settings > FOV, bf.fov), first person narrowed when aimed as the game does
const EYE = 1.62, PLAYER_VIEWS = ['fp', 'eye'];
const playerFov = () => (Number(localStorage.getItem('bf.fov')) || 78) * PI / 180;
// the weapon a lab asset is, as the first-person view holds it: a primary by its id, an attachment on the AR-7, the
// launcher, knife or pistol by their slot; a soldier with the bar's weapon; null for what nobody holds
// a character's class and side: a Kessar build (<class>_k: build_characters.py KESSAR) is that class drawn for the
// Kessar Republic, whatever the bar's side; the others the class, on the bar's side
function charOf(a) {
  if (a.kind !== 'char') return { cls: S.cls, team: S.team };
  const k = /_k$/.test(a.name), base = a.name.replace(/_k$/, '');
  return { cls: max(0, CLASS_NAMES.indexOf(base.toUpperCase())), team: k ? 1 : S.team };
}
function heldOf(a) {
  if (!a) return null;
  const { cls, team } = charOf(a);
  if (a.kind === 'char' || a.kind === 'clip') return { weapon: S.weapon, prim: S.weapon === 0 ? S.prim : 0, att: 0, cls, team };
  if (a.kind !== 'weapon') return null;
  const id = a.id.slice(7), slot = { rifle: 0, launcher: 1, knife: 2, pistol: 3 }[id], prim = PRIMARIES.findIndex((p) => p.id === id);
  const oi = OPTICS.findIndex((o) => o.id === id), gi = GRIPS.findIndex((g) => g.id === id), mi = MUZZLES.findIndex((m) => m.id === id);
  const base = { prim: 0, att: 0, cls: S.cls, team: S.team };
  if (slot !== undefined) return { ...base, weapon: slot };
  if (prim > 0) return { ...base, weapon: 0, prim };
  if (oi >= 0 || gi > 0 || mi > 0) return { ...base, weapon: 0, att: attByte(max(0, oi), max(0, gi), max(0, mi)) };
  return null;   // (the grenade: thrown, not held)
}
const camFov = () => {
  if (S.view === 'eye') return playerFov();
  if (S.view !== 'fp') return S.ortho ? ORTHO_FOV : FOV;
  const h = heldOf(asset()), ads = S.fpAds ? 1 : 0, f = playerFov();   // (main.js: a primary's sight zooms by its zoom, the rest to 0.8)
  return f * (1 - ads + ads * (h && h.weapon === 0 ? primaryWith(h.prim, h.att).zoom ?? 0.62 : 0.8));
};
const asset = () => S.assets.find((a) => a.id === S.id) || null;

// ---------------- wait for the game
const loading = el('div', { id: 'ml-loading', textContent: 'Model lab: waiting for the game to load the map, meshes and characters…' }, document.body);
await until(() => window.BF?.map?.hash && window.BF.renderer && window.BF.chars?.CHARS && MESH.tank_hull !== undefined);
const BF = window.BF, R = BF.renderer;
BF.labTally = {};   // (main.js fills it each frame: what the lab's own models drew, for the triangle count - onScreen)
const tally = { tris: 0, parts: [], at: 0 };
let labReady = false, hlFor = null;   // (hlFor: the asset the highlight was picked on)   // (set at the end of this module: frames drawn while it still loads don't count)
const SHAPE_KIND = Object.fromEntries(Object.entries(SHAPE).map(([n, k]) => [k, n.toLowerCase()]));   // (the primitives: box, cylinder, ...)
let shapeNames = null, shapeNamesFor = 0;
const shapeName = (k) => { const n = Object.keys(MESH).length; if (n !== shapeNamesFor) { shapeNames = Object.fromEntries(Object.entries(MESH).map(([m, i]) => [i, m])); shapeNamesFor = n; } return shapeNames[k] || SHAPE_KIND[k] || `shape ${k}`; };   // (MESH grows as packs arrive)
const { assets, notes, resolved, originals = {} } = await (await fetch('/lab/api/catalogue')).json();
// The originals: a character's mesh as it was made, not thinned, its maps at full size (tools/blender/build_original.py
// -> tools/blender/cache/original/, gitignored: only those built here are listed). The bar's Original, beside L0-L2, is
// offered for a class and side that has one; it's fetched the first time it's picked (some 50 MB, and ~700 MB on the
// GPU at 8192) and installed beside the game's characters (loadCharacters' over, renderer.uploadCharClasses), as a
// character named 'orig:<class>' that plays the class's own clips. Until it's in, the class's L0 is drawn
const origState = {};   // (by class: 'loading', 'ready' or an Error)
const origName = (a) => { if (!a || !soldierish(a) || isPrim(a)) return null; const { cls, team } = charOf(a), n = CLASS_NAMES[cls].toLowerCase() + (team === 1 ? '_k' : ''); return originals[n] ? n : null; };
const origOn = (a) => { const n = S.lod === 'orig' && origName(a); return n && origState[n] === 'ready' ? n : null; };
async function loadOriginal(n) {
  if (origState[n] === 'loading' || origState[n] === 'ready') return;
  origState[n] = 'loading'; drawn();
  try {
    const CH = BF.chars.CHARS, small = R.gl.getParameter(R.gl.MAX_TEXTURE_SIZE) < (originals[n].map || 0);
    const c = (await loadCharacters(`/lab/original/${n}/`, null, { small, over: CH })).classes[n];
    c.name = `orig:${n}`; c.made = true;   // (its sockets shaded in its own maps, as the made levels')
    const up = await R.uploadCharClasses({ classes: { [c.name]: c } });   // (its maps not compressed for the GPU: minutes of work at this size)
    R.setAniso();
    Object.assign(R.chars.classes, up); CH.classes[c.name] = c;
    origState[n] = 'ready';
  } catch (e) { origState[n] = e instanceof Error ? e : new Error(String(e)); console.warn('model lab: original', n, e); }
  drawBar();
}
// the maps the lab can stage on (the one it was started on and the default rotation's): the bar's Map, kept as last
// picked (gl.lab.map) and asked for again on the next load; the server starts a fresh round on it and the page loads it
// as any new round's map (the stage is found again when its hash changes)
let labMaps = await (await fetch('/lab/api/maps')).json(), mapBusy = false;
async function pickMap(level) {
  if (mapBusy || String(level) === String(labMaps.current)) return;
  mapBusy = true; drawBar();
  try {
    const r = await (await fetch('/lab/api/map', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ level }) })).json();
    if (r.ok) { labMaps = r; try { localStorage.setItem('gl.lab.map', String(level)); } catch { /* no storage */ } }
    else console.warn('model lab: map', r.error);
  } finally { mapBusy = false; drawBar(); }
}
// motion capture (tools/mocap): every take in 3D is an animation here, put on the rig in the page when picked
// (retarget.js, once per class: their skeletons differ) and played as any clip; `in place` keeps the hips over the spot
let mocapAssets = [];
async function loadMocap() {
  try {
    const r = await (await fetch('/lab/api/mocap', { cache: 'no-store' })).json();
    mocapAssets = r.takes.map((t) => {
      const stamp = t.take.replace(/^take-|\.3d\.json$/g, ''), when = stamp.replace(/^(\d{4})(\d\d)(\d\d)-(\d\d)(\d\d)(\d\d)$/, '$1-$2-$3 $4:$5:$6');
      const old = mocapAssets.find((m) => m.mocap === t.take);
      return old || { id: `clip:mocap-${stamp}`, kind: 'clip', name: `mocap-${stamp}`, label: `Mocap ${when}`, frames: t.frames, fps: t.fps, secs: Math.round((t.frames / t.fps) * 100) / 100,
        loop: false, speed: null, peakStepDeg: '–', findings: [], worst: '', mocap: t.take, cams: t.cams };
    });
  } catch (e) { console.warn('model lab: mocap takes', e?.message || e); }
}
await loadMocap();
const withMocap = (list) => [...list.filter((a) => !a.mocap), ...mocapAssets];
async function installMocap(a, inPlace = S.mocapInPlace) {
  if (a.installed === inPlace && BF.chars?.CHARS?.clips[a.name]) return;
  while (!BF.chars?.CHARS) await new Promise((r) => setTimeout(r, 200));
  const [{ retarget }, solved] = await Promise.all([import('/lab/mocap/retarget.js'), fetch(`/lab/api/mocap?take=${encodeURIComponent(a.mocap)}`, { cache: 'no-store' }).then((r) => r.json())]);
  const CH = BF.chars.CHARS;
  let shared = null;
  for (const def of Object.values(CH.classes)) {
    const c = retarget(def, solved, { name: a.name, inPlace });
    shared ||= c;
    if (def.clips && def.clips !== CH.clips) def.clips[a.name] = c;   // (a class with tracks of its own has its own table)
  }
  CH.clips[a.name] = shared;
  // the largest turn of any bone between two frames (as checks.js counts it for the built clips)
  let peak = 0;
  const d = shared.data, nb = CH.nb;
  for (let f = 0; f + 1 < shared.frames; f++) for (let b = 0; b < nb; b++) {
    const p = (f * nb + b) * 7 + 3, q = p + nb * 7, dt = Math.abs(d[p] * d[q] + d[p + 1] * d[q + 1] + d[p + 2] * d[q + 2] + d[p + 3] * d[q + 3]);
    peak = max(peak, 2 * Math.acos(min(1, dt)));
  }
  Object.assign(a, { installed: inPlace, peakStepDeg: round((peak * 1800) / PI) / 10, legScale: shared.legScale, solved });
  if (a.playName) await previewCut(a);
}
S.mocapInPlace = false;
addEventListener('focus', async () => { const n = mocapAssets.length; await loadMocap(); if (mocapAssets.length !== n) { S.assets = withMocap(S.assets); drawTabs(); drawList(); } });   // (a take recorded meanwhile)
S.assets = withMocap(assets); S.notes = notes; S.resolved = resolved || {};   // (resolved: notes marked fixed, notes.js)
loading.remove();

// the stage: a level spot of open ground near the first HQ, with nothing built within ~22 m (the camera orbits it)
function findStage(map) {
  const hq = map.hqs?.[0] || { x: 0, z: 0 };
  const parked = [...(map.vehicleSpawns || []), ...(BF.G?.vehicles?.values() || [])].filter((v) => v && Number.isFinite(v.x));
  const count = (list, x, z, r) => { let n = 0; for (const t of list || []) if (abs(t.x - x) < r && abs(t.z - z) < r && hypot(t.x - x, t.z - z) < r) n++; return n; };
  const near = (list, x, z, r) => (list || []).some((t) => abs(t.x - x) < r && abs(t.z - z) < r && hypot(t.x - x, t.z - z) < r);
  const built = (x, z, y) => { const h = map.raycast(x, y + 40, z, 0, -1, 0, 60, true); return h && h.kind === 'box'; };
  let best = null;
  for (let r = 40; r <= 260; r += 10) for (let a = 0; a < 24; a++) {
    const x = hq.x + cos(a / 24 * PI * 2) * r, z = hq.z + sin(a / 24 * PI * 2) * r, y = map.heightAt(x, z);
    if (y < 1 || abs(x) > map.playBound - 30 || abs(z) > map.playBound - 30) continue;
    if (parked.some((v) => hypot(v.x - x, v.z - z) < 40)) continue;   // (the battle's own vehicles stand in their depots)
    if (near(map.trees, x, z, 6) || near(map.props, x, z, 6)) continue;
    let spread = 0, clear = true;
    for (let k = 0; k < 8 && clear; k++) spread = max(spread, abs(map.heightAt(x + cos(k) * 7, z + sin(k) * 7) - y));
    for (const rr of [0, 6, 12, 18, 24]) for (let k = 0; k < (rr ? 12 : 1) && clear; k++) if (built(x + cos(k / 12 * PI * 2) * rr, z + sin(k / 12 * PI * 2) * rr, y)) clear = false;
    if (!clear) continue;
    const score = spread + r * 0.002 + count(map.trees, x, z, 24) * 0.25 + count(map.bushes, x, z, 10) * 0.1 + count(map.props, x, z, 14) * 0.2;   // (open ground: little in the camera's way)
    if (!best || score < best.score) best = { x, y, z, score };
  }
  if (!best) console.warn('model lab: no open ground found near the HQ; the stage is at the HQ');
  return best || { x: hq.x, y: map.heightAt(hq.x, hq.z), z: hq.z };
}
// the studio's: far out in empty space, off the map's skirt by more than the camera's far plane (1500 m), so nothing of
// the world is drawn round it - the passes STUDIO_SKIP switches off, and what the game draws outside them too (radio
// masts, flag poles, the fort, cable cars, the battle's kit)
// (30 m up, or 30 m over the land there where it stands higher: the camera keeps above the ground, and the alpine
// maps' land out there is ~110 m up - it had held the camera 80 m over the soldier)
const studioSpot = (map) => {
  const z = -((map.half || 200) + (map.skirt?.width || 150) + 2000);
  let g = -Infinity;
  for (let x = -40; x <= 40; x += 10) for (let dz = -40; dz <= 40; dz += 10) g = max(g, map.heightAt(x, z + dz));
  return { x: 0, y: max(30, Math.ceil(g) + 30), z };
};
const stageFor = (map) => (S.stage === 'studio' ? studioSpot(map) : findStage(map));
let stage = stageFor(BF.map), stageHash = BF.map.hash;
const stageAt = [0, 0, 0];   // (the stage as an array: the shadows' centre in the studio)

// ---------------- the camera over the game's frame (as the level editor's view.js)
const render = R.render.bind(R);
R.render = (f) => {
  f.title = false;   // the player's own preset, not the title's lighter one
  if (S.reel) {   // the reel's own camera; each frame drawn is recorded and measured (reel.js)
    f.overhead = 0; f.cam = { ...f.cam, pos: S.reel.cam.pos, yaw: S.reel.cam.yaw, pitch: S.reel.cam.pitch, roll: 0, fov: S.reel.fov };
    render(f); S.reel.drawn?.();
    return;
  }
  const c = camPose(), o = BF.camOverride, ours = !!o && f.cam.pos[0] === o.pos[0] && f.cam.pos[1] === o.pos[1] && f.cam.pos[2] === o.pos[2];
  if (f.overhead > 0 || !ours) { f.overhead = 0; f.cam = { ...f.cam, pos: c.pos, yaw: c.yaw, pitch: c.pitch, roll: 0, fov: camFov() }; }
  else f.cam = { ...f.cam, fov: camFov() };
  if (S.view === 'fp') f.cam.vmFov = 1.12 - (S.fpAds ? 0.25 : 0);   // (the weapon's own lens, as main.js narrows it aimed)
  render(f);
  onScreen();
  drawHits();
  if (S.shot) takeShot();
  drawn();
};
function camPose() {
  if (S.view === 'fp') return { pos: [stage.x, stage.y + EYE, stage.z], yaw: S.look.yaw, pitch: S.look.pitch, d: 1 };   // (standing on the stage, looking round)
  if (S.view === 'eye') {   // a standing player: eyes at EYE over the ground, walking round the asset at the camera's distance
    const t = S.cam.target, d = S.cam.dist, pos = [t[0] + sin(S.cam.yaw) * d, stage.y + EYE, t[2] + cos(S.cam.yaw) * d];
    const dx = t[0] - pos[0], dy = t[1] - pos[1], dz = t[2] - pos[2], L = hypot(dx, dy, dz) || 1;
    return { pos, yaw: atan2(-dx, -dz), pitch: asin(dy / L), d: L };
  }
  const { yaw, pitch, dist, target: t } = S.cam, cp = cos(pitch);
  const pos = [t[0] + sin(yaw) * cp * dist, t[1] - sin(pitch) * dist, t[2] + cos(yaw) * cp * dist];   // (the game looks along -sin(yaw), sin(pitch), -cos(yaw))
  const floor = BF.map.heightAt(pos[0], pos[2]) + 0.25;
  if (pos[1] < floor) pos[1] = floor;
  const dx = t[0] - pos[0], dy = t[1] - pos[1], dz = t[2] - pos[2], L = hypot(dx, dy, dz) || 1;
  return { pos, yaw: atan2(-dx, -dz), pitch: asin(dy / L), d: L };
}
function holdCam() { const c = camPose(); BF.camOverride = { pos: c.pos, yaw: c.yaw, pitch: c.pitch }; }

// a screenshot of the frame just drawn (the render fills the canvas's lower-left w x h; no preserveDrawingBuffer, so
// it's copied in the same task as the draw)
function takeShot() {
  const { caption, resolve } = S.shot; S.shot = null;
  const src = R.canvas, w = R.w || src.width, h = R.h || src.height, c = el('canvas', { width: w, height: h });
  c.getContext('2d').drawImage(src, 0, src.height - h, w, h, 0, 0, w, h);
  c.toBlob(async (blob) => {
    const r = await fetch(`/lab/api/shot?asset=${encodeURIComponent(S.id)}&caption=${encodeURIComponent(caption)}`, { method: 'POST', body: blob });
    resolve(await r.json());
  }, 'image/png');
}

// ---------------- building the scene for an asset
const tmpM = mat4.create();
// the Legacy tab's primitive soldier (writeSoldierMesh in models.js) is drawn put together, as the game draws it
// (BF.primitiveSoldiers while it's picked), and posed like a character: class, team, stance, speed, weapon
const isPrim = (a) => a?.id === 'legacy:soldier';
const soldierish = (a) => a.kind === 'char' || a.kind === 'clip' || isPrim(a);
let primOn = false;   // (BF.primitiveSoldiers set by the lab, taken off again when another asset is picked)
const lodsOf = (a) => (S.lod === 'row' ? [0, 1, 2] : S.lod === 'orig' ? [0] : [S.lod === 'auto' ? (S.ortho ? 0 : null) : S.lod]);   // (ortho: full detail - the camera is far off, the asset as big as up close, and it's for lining parts up)
const SHOW_LOOK = [[/^plane_(body|ramp|door)$/, [0.19, 0.21, 0.15], MAT.ARMOR], [/^plane_(gear|prop)$/, [0.07, 0.07, 0.065], MAT.METAL], [/^plane_bay$/, [0.07, 0.07, 0.065], MAT.RUBBER],
  [/^carrier_(hull|island)$/, [0.24, 0.255, 0.27], MAT.PAINT, 0.3], [/^carrier_deck$/, [0.08, 0.08, 0.09], MAT.RUBBER], [/^carrier_marks$/, [0.78, 0.78, 0.74], MAT.PAINT, 0.4],
  [/^carrier_(boot|gear)$/, [0.07, 0.07, 0.065], MAT.METAL], [/^carrier_jet$/, [0.48, 0.5, 0.52], MAT.PAINT, 0.2], [/^carrier_jet_dark$/, [0.07, 0.07, 0.065], MAT.METAL],
  [/^carrier_jet_glass$/, [0.32, 0.27, 0.12], MAT.GLASS],
  [/^dam_(block|crest|spill|house)$/, [0.6, 0.585, 0.55], MAT.CONCRETE], [/^dam_road$/, [0.1, 0.1, 0.1], MAT.RUBBER], [/^dam_gate$/, [0.18, 0.2, 0.22], MAT.PAINT, 0.5],
  [/^dam_flow$/, [0.82, 0.88, 0.9], MAT.PAINT], [/^dam_house_dark$/, [0.07, 0.07, 0.065], MAT.METAL],
  [/^plant_(tower|chimney)$/, [0.6, 0.585, 0.55], MAT.CONCRETE], [/^plant_hall$/, [0.52, 0.47, 0.42], MAT.CONCRETE], [/^plant_bands$/, [0.62, 0.1, 0.08], MAT.PAINT, 0.3],
  [/^plant_(tower_dark|hall_dark|hall_gear|chimney_gear)$/, [0.07, 0.07, 0.065], MAT.METAL],
  [/^ref_(column|flare)$/, [0.62, 0.63, 0.62], MAT.PAINT, 0.5], [/^ref_sphere$/, [0.86, 0.86, 0.82], MAT.PAINT, 0.3], [/^ref_tank$/, [0.8, 0.78, 0.72], MAT.PAINT, 0.45],
  [/^ref_rack$/, [0.36, 0.25, 0.18], MAT.PAINT, 0.7], [/^ref_pipes$/, [0.5, 0.5, 0.48], MAT.PAINT, 0.5], [/^ref_heater$/, [0.55, 0.52, 0.48], MAT.PAINT, 0.5],
  [/^ref_flare_bands$/, [0.62, 0.1, 0.08], MAT.PAINT, 0.3], [/^ref_.*_(gear|legs)$/, [0.18, 0.18, 0.18], MAT.PAINT, 0.6],
  [/^lp_(pad|bunker)$/, [0.66, 0.63, 0.58], MAT.CONCRETE], [/^lp_pad_dark$/, [0.14, 0.13, 0.12], MAT.METAL], [/^lp_tower$/, [0.62, 0.22, 0.13], MAT.PAINT, 0.45],
  [/^lp_arm$/, [0.55, 0.55, 0.55], MAT.PAINT, 0.3], [/^lp_mast$/, [0.62, 0.63, 0.62], MAT.PAINT, 0.5], [/^lr_(body|booster)$/, [0.9, 0.9, 0.88], MAT.PAINT, 0.08],
  [/^lr_(dark|booster_dark)$/, [0.09, 0.09, 0.09], MAT.PAINT, 0.1],
  [/^aw_(tail|aft|fwd|engine)$/, [0.86, 0.86, 0.84], MAT.PAINT, 0.45], [/^aw_.*paint$/, [0.12, 0.28, 0.52], MAT.PAINT, 0.4], [/^aw_wing$/, [0.7, 0.71, 0.73], MAT.PAINT, 0.5],
  [/^aw_.*dark$/, [0.08, 0.08, 0.09], MAT.METAL],
  [/^wt_(tower|nacelle|hub|blade)$/, [0.88, 0.89, 0.9], MAT.PAINT, 0.15], [/^wt_base$/, [0.22, 0.22, 0.23], MAT.PAINT, 0.6], [/^wt_base_yellow$/, [0.85, 0.68, 0.1], MAT.PAINT, 0.4],
  [/^rt_base$/, [0.64, 0.62, 0.58], MAT.CONCRETE], [/^rt_dark$/, [0.09, 0.09, 0.1], MAT.METAL], [/^rt_(mount|dish)$/, [0.9, 0.9, 0.88], MAT.PAINT, 0.15],
  [/^fw_hull$/, [0.2, 0.12, 0.09], MAT.PAINT, 0.55], [/^fw_boot$/, [0.36, 0.1, 0.06], MAT.PAINT, 0.5], [/^fw_house$/, [0.78, 0.76, 0.72], MAT.PAINT, 0.45],
  [/^fw_dark$/, [0.07, 0.07, 0.07], MAT.METAL], [/^fw_deck$/, [0.36, 0.25, 0.15], MAT.PAINT, 0.6],
  [/^as_(envelope|fins)$/, [0.74, 0.75, 0.77], MAT.PAINT, 0.12], [/^as_band$/, [0.2, 0.2, 0.22], MAT.PAINT, 0.2], [/^as_(gondola|pods)$/, [0.25, 0.25, 0.26], MAT.PAINT, 0.25],
  [/^as_(dark|prop)$/, [0.06, 0.06, 0.06], MAT.METAL],
  [/^vd_span$/, [0.6, 0.56, 0.5], MAT.STONE], [/^vd_rail$/, [0.2, 0.18, 0.16], MAT.METAL], [/^tr_loco$/, [0.66, 0.2, 0.12], MAT.PAINT, 0.35],
  [/^tr_wagon$/, [0.4, 0.24, 0.16], MAT.PAINT, 0.5], [/^tr_tanker$/, [0.12, 0.12, 0.13], MAT.PAINT, 0.5], [/^tr_(loco_dark|under)$/, [0.08, 0.08, 0.08], MAT.METAL],
  [/^pt_crane$/, [0.68, 0.18, 0.12], MAT.PAINT, 0.35], [/^pt_crane_dark$/, [0.1, 0.1, 0.1], MAT.METAL],
  [/^sj_inrun$/, [0.82, 0.83, 0.85], MAT.CONCRETE], [/^sj_judges$/, [0.66, 0.64, 0.6], MAT.CONCRETE], [/^sj_(dark|judges_dark)$/, [0.08, 0.08, 0.09], MAT.METAL],
  [/^cs_tower$/, [0.74, 0.72, 0.68], MAT.CONCRETE], [/^cs_receiver$/, [0.34, 0.3, 0.24], MAT.METAL], [/^cs_dark$/, [0.08, 0.08, 0.09], MAT.METAL], [/^cs_heliostat$/, [0.5, 0.5, 0.48], MAT.METAL],
  [/^ca_(stone|base)$/, [0.6, 0.56, 0.5], MAT.STONE], [/^ca_roof$/, [0.42, 0.2, 0.14], MAT.ROOF], [/^ca_dark$/, [0.07, 0.07, 0.07], MAT.METAL],
  [/^or_jacket$/, [0.78, 0.6, 0.12], MAT.PAINT], [/^or_steel$/, [0.5, 0.51, 0.51], MAT.PAINT], [/^or_white$/, [0.86, 0.86, 0.84], MAT.PAINT], [/^or_orange$/, [0.95, 0.38, 0.04], MAT.PAINT], [/^or_heli$/, [0.16, 0.3, 0.18], MAT.PAINT], [/^or_dark$/, [0.07, 0.07, 0.07], MAT.METAL],
  [/^bx_(base|body)$/, [0.8, 0.55, 0.12], MAT.PAINT], [/^bx_(tracks|body_dark)$/, [0.09, 0.09, 0.09], MAT.METAL], [/^bx_wheel$/, [0.42, 0.28, 0.18], MAT.PAINT],
  [/^yt_hull$/, [0.9, 0.9, 0.88], MAT.PAINT], [/^yt_gear$/, [0.38, 0.39, 0.4], MAT.METAL], [/^yt_sail$/, [0.94, 0.94, 0.92], MAT.CLOTH], [/^yt_spin$/, [0.85, 0.15, 0.1], MAT.CLOTH],
  [/^hb_gore_a$/, [0.85, 0.12, 0.1], MAT.CLOTH], [/^hb_gore_b$/, [0.98, 0.85, 0.2], MAT.CLOTH], [/^hb_basket$/, [0.45, 0.32, 0.18], MAT.WOOD], [/^hb_dark$/, [0.12, 0.12, 0.12], MAT.METAL],
  [/^hz_(carriage|barrel)$/, [0.3, 0.34, 0.29], MAT.PAINT], [/^hz_dark$/, [0.1, 0.1, 0.1], MAT.RUBBER]];
function meshCol(name, base) {
  const look = PROP_LOOK[base];
  if (look) {
    if (name === 'barrel') return { col: look.cols[1], mat: look.mat, wear: 77 };   // (the red one, with its warning sign: FUEL_INFO)
    if (name === base) return { col: look.cols[0], mat: look.mat, wear: look.wear || 0 };
    const w = (look.with || []).find(([n]) => n === name);
    if (w) return { col: w[1], mat: w[2], wear: 0 };
  }
  const sl = SHOW_LOOK.find(([re]) => re.test(name));   // (the showpieces in the game's colours: writePlane / writeCarrier in models.js)
  if (sl) return { col: sl[1], mat: sl[2], wear: sl[3] || 0 };
  if (/glass|radome/.test(name)) return { col: [0.5, 0.58, 0.6], mat: MAT.GLASS };
  if (/water/.test(name)) return { col: [0.05, 0.07, 0.07], mat: MAT.WATER };
  if (/tyre|rubber/.test(name)) return { col: [0.08, 0.08, 0.08], mat: MAT.RUBBER };
  if (/timber|wood|door$|stairs/.test(name)) return { col: [0.32, 0.23, 0.14], mat: MAT.TIMBER };
  if (/^fort_/.test(name)) return { col: [0.62, 0.5, 0.36], mat: MAT.ADOBE };
  if (/station|base$/.test(name)) return { col: [0.6, 0.58, 0.54], mat: MAT.STONE };
  const wl = weaponLook(name);   // (a weapon's parts in the game's own colours)
  if (wl) return { wear: 0, ...wl };
  return { col: [0.42, 0.44, 0.4], mat: MAT.PAINT, wear: 0.35 };
}
// where the asset's meshes go (assembled round one origin, or laid out in a row), its box and how big it is
function layout(a) {
  const parts = a.parts || [];
  const together = a.kind === 'prop' || a.kind === 'weapon' || a.kind === 'show' || a.id === 'veh:wheel';
  let x = 0;
  const placed = parts.map((p) => {
    if (together) return { p, dx: 0 };
    const w = p.max[0] - p.min[0], at = x - p.min[0] + 0.3; x += w + 0.6;
    return { p, dx: at };
  });
  const shift = together ? 0 : -x / 2;
  for (const q of placed) q.dx += shift;
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const { p, dx } of placed) for (let k = 0; k < 3; k++) { lo[k] = min(lo[k], p.min[k] + (k === 0 ? dx : 0)); hi[k] = max(hi[k], p.max[k] + (k === 0 ? dx : 0)); }
  return { placed, lo, hi, size: hi.map((v, k) => v - lo[k]) };
}
// how big an asset is (metres), for the camera and the row of levels
function extent(a) {
  if (a.kind === 'fx') { const [r, h] = fxOf(a.name)?.size || [3, 3]; return { lo: [-r, 0, -r], hi: [r, h, r] }; }
  if (soldierish(a)) return { lo: [-0.4, 0, -0.4], hi: [0.4, 1.85, 0.4] };
  if (a.id === 'show:bomber') return { lo: [-15.8, 0, -11.2], hi: [15.8, 8.1, 12.8] };   // (its body's box, lifted 2.1 m: frame)
  if (a.id === 'show:atloco' || a.id === 'show:atwagon') return { lo: [-1.6, 0, -6.5], hi: [1.6, a.id === 'show:atloco' ? 4.1 : 3.5, 6.5] };
  if (a.id === 'veh:hflak') return { lo: [-1.6, 0, -5.9], hi: [1.6, 2.4, 1.6] };   // (on the ground: its post under it out of sight)
  const BK = a.bunker && bunkerOf(a);
  if (a.bunker) return BK ? bunkerExtent(BK) : { lo: [-9, 0, -9], hi: [9, 4, 9] };
  if (a.kind === 'veh' && VEH[a.id.slice(4)]) {
    const t = VEH[a.id.slice(4)][0];
    if (t >= 5) {   // the newer vehicles: from their hull box (plus the gun ahead, and the transport's rotors)
      const D = VDEF[t], h = D.half, top = D.cy + h[1] + (t === 7 ? 0.6 : 0.5), rz = t === 7 ? 2.5 : 0;
      return { lo: [-h[0], 0, -h[2] - 1 - rz], hi: [h[0], top, h[2] + rz] };
    }
    return t === 0 ? { lo: [-2, 0, -4.6], hi: [2, 2.6, 3.4] } : t === 1 ? { lo: [-1.1, 0, -2.3], hi: [1.1, 2, 2.3] } : t === 2 ? { lo: [-1.6, 0, -7], hi: [1.6, 3.6, 6.8] } : { lo: [-1.4, 0, -4], hi: [1.4, 2.4, 4] };
  }
  const L = layout(a);
  return { lo: L.lo, hi: L.hi };
}
let lastT = performance.now(), driveWheel = 0, rotor = 0, gait = 0;
const vehs = [], soldiers = [], meshes = [], bunkers = [];
const vehPool = [];   // (kept from frame to frame: the game writes the level it drew each at into it, v.lod, and paces its frames)
function frame(now) {
  requestAnimationFrame(frame);
  const dt = min(0.1, (now - lastT) / 1000); lastT = now;
  if (BF.map.hash !== stageHash) { stage = stageFor(BF.map); stageHash = BF.map.hash; fit(); }
  if (S.reel) return;   // (the reel has the stage: reel.js sets the soldiers and the camera, a step of game time a frame)
  const a = asset();
  if (!a) return;
  if (a.kind === 'fx') return fxFrame(a, dt);
  if (isPrim(a) !== primOn) { primOn = isPrim(a); BF.primitiveSoldiers = primOn; }
  S.turn += S.spin * dt;
  const clip = clipOf(a), C = clip && BF.chars.CHARS.clips[clip];
  if (C && S.play) S.u = (S.u + dt * S.speed / (C.frames / C.fps)) % 1;
  if (C && !C.loop && S.play && S.u > 0.999) S.u = 0;
  driveWheel -= (S.drive ? 8 : 0) * dt;   // (driving forward: the game turns v.wheel down as it goes ahead - main.js's spin - and trackLinks runs the tracks by -v.wheel)
  rotor += (S.drive ? 28 : 0) * dt; gait += dt * (clip ? 0 : S.walk) * 1.9;
  const E = extent(a), across = rowStep(E);
  const levels = lodsOf(a), yaw = S.turn + PI;   // (facing the camera's starting side, +z)
  soldiers.length = 0; vehs.length = 0; meshes.length = 0; bunkers.length = 0;
  levels.forEach((lod, i) => {
    const ox = stage.x + (i - (levels.length - 1) / 2) * across, oz = stage.z, oy = stage.y;
    if (soldierish(a)) {
      const { cls, team } = charOf(a), orig = origOn(a);
      const wy = yaw - S.way * PI / 180, fx = -sin(wy), fz = -cos(wy), v = clip ? 0 : S.walk;
      soldiers.push({ x: ox, y: oy, z: oz, yaw, pitch: 0, team, cls, alive: 1, dead: 0, reload: 0, weapon: S.weapon, prim: S.weapon === 0 ? S.prim : 0,
        crouch: !clip && S.stance === 'crouch', prone: !clip && S.stance === 'prone', ads: !clip && S.ads, speed: v, vx: fx * v, vz: fz * v, vy: 0, walk: gait,   // (walk: the gait phase, as main.js keeps for every remote soldier; the primitive soldier, BF.primitiveSoldiers, needs it)
        clip, clipU: S.u, bare: clip ? S.bare : false, lod: lod ?? undefined, char: orig ? `orig:${orig}` : undefined, ...BF.labSoldier });   // (S.bare starts on, a clip's own arms; then the user's. BF.labSoldier: anything more for every soldier, e.g. { mud: 1, markN: 1, marks } - main.js pushSoldierRow)
    } else if (a.bunker) {
      const B = bunkerOf(a);
      if (!B) return;
      const c = camPose(), d = hypot(ox - c.pos[0], oy - c.pos[1], oz - c.pos[2]), q = R.qualityName === 'low' ? 0.5 : R.qualityName === 'medium' ? 0.8 : 1;
      const lv = lod ?? (d < 70 * q ? 0 : d < 240 * q ? 1 : 2), turn = yaw - PI;   // (drawBunkers' distances; turned with the turntable from its own way)
      bunkers.push({ b: { ...B.b, cx: ox, cz: oz, y0: oy, o: B.b.o - turn * 2 / PI }, lod: lv });
      mat4.compose(tmpM, ox, oy, oz, turn, 0, 0, 1, 1, 1);
      for (const [x0, y0, z0, x1, y1, z1] of B.boxes) {   // (the colliders the static pass draws in the game, in BASE_LOOK.bunker's concrete)
        const m = mat4.create(); mat4.compose(m, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, 0, 0, 0, x1 - x0, y1 - y0, z1 - z0); mat4.multiply(m, tmpM, m);
        meshes.push({ shape: SHAPE.BOX, m, col: [0.46, 0.45, 0.42], mat: MAT.CONCRETE, wear: 0, name: 'colliders', lod: lv });
      }
      B.guns.forEach((g, k) => {   // (its pit's flak, a hill bunker's heavy flak on its roof: the game's vehicles)
        const cs = Math.cos(turn), sn = Math.sin(turn);
        vehs.push(Object.assign(vehPool[i * 4 + k] ||= {}, { id: 'lab' + (i * 4 + k), type: g.type, team: 0, make: 0, x: ox + g.x * cs + g.z * sn, y: oy + g.y, z: oz - g.x * sn + g.z * cs, yaw: g.yaw + turn, pitch: 0, roll: 0, alive: true,
          turret: g.yaw + turn, gun: 0.4, recoil: 0, lights: S.lamps, wheel: 0, steer: 0, rotor: 0, throttle: 0, fuel: 1, forceLod: lod ?? undefined }));
      });
    } else if (vehOf(a)) {
      const [type, make] = vehOf(a);
      vehs.push(Object.assign(vehPool[i] ||= {}, { id: type === 12 ? i : 'lab' + i, type, team: make, make, x: ox, y: oy + (type === 4 ? 0.55 : type === 12 ? 2.1 : 0), z: oz, yaw, pitch: S.vPitch * PI / 180, roll: S.vRoll * PI / 180, alive: true,
        turret: yaw, gun: 0, recoil: 0, lights: S.lamps, wheel: driveWheel, steer: 0, rotor, throttle: S.drive ? 1 : 0, fuel: 1, forceLod: lod ?? undefined }));   // (recoil: the barrel's offset - left out, the tank's barrel was NaN and not drawn)
    } else {
      const L = layout(a), base = a.id.slice(a.id.indexOf(':') + 1);
      for (const { p, dx } of L.placed) {
        const auto = lod ?? propLevel(p, ox, oy, oz);
        const shape = MESH[p.name + ['', '_l1', '_l2'][auto]] ?? MESH[p.name];
        mat4.compose(tmpM, ox, oy - L.lo[1], oz, yaw, 0, 0, 1, 1, 1);
        const ps = PART_SCALE[p.name] || [1, 1, 1], col = meshCol(p.name, base);
        for (const j of [partAt(p.name) || [0, 0, 0, 0, 0, 0], ...(PART_EXTRA[p.name] || [])]) {   // (a part the game draws more than once: each copy)
          const m = mat4.create();
          const js = j[6] ?? 1;   // (a copy's own scale: the refinery's smaller columns and tanks)
          mat4.compose(m, dx + j[0], j[1], j[2], j[3], j[4], j[5], ps[0] * js, ps[1] * js, ps[2] * js);
          mat4.multiply(m, tmpM, m);
          meshes.push({ shape, m, ...col, name: p.name, lod: auto });
        }
      }
      if (base === 'refinery') {   // the pipes between its parts, as the game lays them (shared/refinery.js), on level ground
        mat4.compose(tmpM, ox, oy - L.lo[1], oz, yaw, 0, 0, 1, 1, 1);
        for (const [x0, y0, z0, x1, y1, z1, r] of refineryPipes((a, lx, lz) => [lx, REFINERY.foot, lz])) {
          const m = mat4.create(); mat4.multiply(m, tmpM, cylMatrix(m, x0, y0, z0, x1, y1, z1, r));
          meshes.push({ shape: SHAPE.CYL, m, col: [0.5, 0.5, 0.48], mat: MAT.PAINT, wear: 0.5, name: 'pipes', lod: 0 });
        }
      }
    }
  });
  hitShapes(a, clip);
  const fp = S.view === 'fp' && heldOf(a);
  if (fp) { hits.length = 0; soldiers.length = 0; vehs.length = 0; meshes.length = 0; bunkers.length = 0; }   // (first person: the weapon is in the player's hands, nothing on the stage)
  BF.debugViewModel = fp ? { ...fp, ads: S.fpAds ? 1 : 0, reload: S.fpReload } : null;
  BF.debugSoldiers = soldiers; BF.debugVehicles = vehs; BF.debugBunkers = bunkers; BF.debugMeshes = S.stage === 'studio' && S.plate ? meshes.concat(platform(E, levels.length)) : meshes;
  R.shadowOrigin = S.stage === 'studio' ? stageAt : null; stageAt[0] = stage.x; stageAt[1] = stage.y; stageAt[2] = stage.z;
  if (R.skip.clouds && R.cloudDome && R.cloudDome !== clearedDome && R.clearCloudDome()) clearedDome = R.cloudDome;
  holdCam();
}
// ---------------- an effect (the Effects tab: fx.js)
// fired as the game fires it, at the stage's middle: blasts as the server's E.EXPLODE through main.js's processEvents
// (particles, dust ring, scorch, light, shockwave and sound as in a match), the rest by the same calls main.js makes, at
// its rates. BF.fxRate slows the particles, shockwaves and heat haze (0 holds the frame); the sounds play at their own
// speed when fired. In the studio the plate is the ground (fx.map: the map, with the land under the stage raised to
// it), so what falls lands on it; a blast's dust ring and scorch are main.js's, laid on the map's own land - on the map.
const fxWallM = mat4.create(), fxWall = [];
let fxMap = null, fxLive = 0;
function fxGround() {   // (fx.map in the studio: the land under the plate at the plate's height)
  const fx = BF.fx; if (!fx) return;
  if (S.stage !== 'studio') { if (fxMap && fx.map === fxMap) fx.map = BF.map; fxMap = null; return; }
  if (fx.map === fxMap && fxMap && Object.getPrototypeOf(fxMap) === BF.map) return;
  const m = BF.map, R2 = 30 * 30;
  fxMap = Object.create(m, { heightAt: { value: (x, z) => ((x - stage.x) ** 2 + (z - stage.z) ** 2 < R2 ? stage.y : m.heightAt(x, z)) } });
  fx.map = fxMap;
}
function fxCtx(f, dt) {
  const c = camPose(); let tx = c.pos[0] - stage.x, tz = c.pos[2] - stage.z; const l = hypot(tx, tz) || 1; tx /= l; tz /= l;
  const w = R.E?.wind || [0, 0, 0];
  return { fx: BF.fx, audio: S.fxSound ? BF.audio : null, G: BF.G, E: EV, BOOM, HIT, SURFACE, P: [stage.x, stage.y, stage.z], toCam: [tx, tz], side: [-tz, tx],
    wind: [w[0] * w[2], w[1] * w[2]], v: S.fxVar[f.id] ?? f.variants?.[0]?.[0], t: S.fxT, dt, rnd: (a, b) => a + Math.random() * (b - a),
    push: (e) => BF.G.events.push({ tick: BF.G.renderTick ?? 0, ...e }) };
}
function fxFire(f) {
  try { f.fire(fxCtx(f, 0)); } catch (e) { console.warn('model lab: effect', f.id, e); }
}
// the bar's Fire (or space): fired once; a laid effect started or stopped
function fxGo(a) {
  const f = fxOf(a.name); if (!f) return;
  if (f.hold) { S.fxRun = !S.fxRun; drawBar(); }
  else { S.fxAcc = 0; fxFire(f); }
}
function fxFrame(a, dt) {
  const f = fxOf(a.name);
  BF.debugViewModel = null; BF.debugSoldiers = []; BF.debugVehicles = []; BF.debugBunkers = [];
  hits.length = 0;
  fxGround();
  BF.fxRate = S.fxRate;
  const edt = dt * S.fxRate; S.fxT += edt;
  if (f?.fire && S.fxRepeat && S.fxRate > 0 && (S.fxAcc += edt) >= S.fxEvery) { S.fxAcc = 0; fxFire(f); }
  if (f?.hold && S.fxRun && edt > 0) {
    try {
      if (!f.hold.rate) f.hold.call(fxCtx(f, edt));
      else for (S.fxHold += edt * f.hold.rate; S.fxHold >= 1; S.fxHold--) f.hold.call(fxCtx(f, 1 / f.hold.rate));
    } catch (e) { console.warn('model lab: effect', f.id, e); S.fxRun = false; drawBar(); }
  }
  // a wall behind the point, facing the camera (bullet impacts strike it)
  const list = [];
  if (f?.wall) {
    const c = camPose(), yaw = atan2(c.pos[0] - stage.x, c.pos[2] - stage.z);
    mat4.compose(fxWallM, stage.x - sin(yaw) * 0.15, stage.y + 1.2, stage.z - cos(yaw) * 0.15, yaw, 0, 0, 2.4, 2.4, 0.3);
    fxWall[0] = { shape: SHAPE.BOX, m: fxWallM, col: f.wall.col, mat: MAT[f.wall.mat] ?? MAT.CONCRETE, wear: 0.3, name: 'wall', lod: 0 };
    list.push(fxWall[0]);
  }
  BF.debugMeshes = S.stage === 'studio' && S.plate ? list.concat(platform(extent(a), 1)) : list;
  R.shadowOrigin = S.stage === 'studio' ? stageAt : null; stageAt[0] = stage.x; stageAt[1] = stage.y; stageAt[2] = stage.z;
  if (R.skip.clouds && R.cloudDome && R.cloudDome !== clearedDome && R.clearCloudDome()) clearedDome = R.cloudDome;
  holdCam();
  // the card's live numbers, 4 times a second
  const now = performance.now();
  if (now - fxLive > 250) {
    fxLive = now;
    const live = card.querySelector('.fxlive');
    if (live && BF.fx) live.textContent = `${BF.fx.p.length} particles · ${BF.fx.debris.length} debris · ${BF.fx.lights.length} lights · ${S.fxT.toFixed(1)} s of effect time`;
  }
}
// The hitboxes (the bar's 'hitboxes', key x): what the server's shots test, drawn as wireframes over the frame. A
// soldier's are rayPlayer's in shared/sim.js - a head box and a body box, upright in the world (they don't turn with
// the soldier), by stance (a clip's from its name: crouch*, prone / crawl; the rest standing); a vehicle's is
// rayVehicle's boxes in shared/vehicles.js (hitBoxes: a type's own `hit` list, as the helicopters' cabin, wings, boom
// and fin, else its VDEF half / cy box; turned and tilted with the hull: the bar's pitch and roll; boxes that count every
// hit as from behind in orange), with its collision circles
// (VDEF circles, radius) on the ground; a signature prop's its collider (SIGNATURE in shared/map.js) turned with it.
// Head red, body and hull yellow, a helicopter's tail orange, circles blue.
const hits = [];   // { pts: 8 corners (x0 y0 z0 ... ) | ring: [x, y, z, r], col }
const HIT_COL = { head: '#ff4d38', body: '#ffd127', rear: '#ff9a2e', ring: '#4db8ff' };
function stanceOf(clip) {
  if (clip) return /^(prone|crawl|death_prone)/.test(clip) ? 2 : /^crouch|death_crouch/.test(clip) ? 1 : 0;
  return S.stance === 'prone' ? 2 : S.stance === 'crouch' ? 1 : 0;
}
const aabb = (x0, y0, z0, x1, y1, z1) => [x0, y0, z0, x1, y0, z0, x1, y0, z1, x0, y0, z1, x0, y1, z0, x1, y1, z0, x1, y1, z1, x0, y1, z1];
function hitShapes(a, clip) {
  hits.length = 0;
  if (!S.hitboxes) return;
  if (soldierish(a)) {
    const st = stanceOf(clip);
    for (const s of soldiers) {
      const { x: px, y: py, z: pz } = s;
      if (st === 2) {   // (rayPlayer's prone boxes)
        hits.push({ pts: aabb(px - 0.15, py + 0.18, pz - 0.15, px + 0.15, py + 0.5, pz + 0.15), col: HIT_COL.head });
        hits.push({ pts: aabb(px - 0.6, py, pz - 0.6, px + 0.6, py + 0.35, pz + 0.6), col: HIT_COL.body });
        continue;
      }
      const headY = py + (st ? PLAYER.crouchEye : PLAYER.eye), r = 0.3;
      hits.push({ pts: aabb(px - 0.15, headY - 0.14, pz - 0.15, px + 0.15, headY + 0.18, pz + 0.15), col: HIT_COL.head });
      hits.push({ pts: aabb(px - r, py, pz - r, px + r, headY - 0.14, pz + r), col: HIT_COL.body });
    }
  } else if (vehs.length) {
    for (const v of vehs) {
      const D = VDEF[v.type]; if (!D?.half) continue;
      const c = cos(v.yaw), s = sin(v.yaw);
      for (const b of hullBoxes(v, v.type, v.pitch, v.roll)) hits.push({ pts: b.pts, col: b.rear ? HIT_COL.rear : HIT_COL.body });
      for (const oz of D.circles || []) hits.push({ ring: [v.x - s * oz, v.y, v.z - c * oz, D.radius], col: HIT_COL.ring });
    }
  } else if (a.kind === 'prop') {
    const sig = SIGNATURE[a.id.slice(5)]; if (!sig) return;
    const L = layout(a), n = lodsOf(a).length, E = extent(a), across = rowStep(E), yaw = S.turn + PI;
    for (let i = 0; i < n; i++) {
      mat4.compose(tmpM, stage.x + (i - (n - 1) / 2) * across, stage.y - L.lo[1], stage.z, yaw, 0, 0, 1, 1, 1);
      const [lo, hi] = sig, b = aabb(lo[0], lo[1], lo[2], hi[0], hi[1], hi[2]), pts = [];
      for (let k = 0; k < 24; k += 3) { const x = b[k], y = b[k + 1], z = b[k + 2], m = tmpM; pts.push(m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]); }
      hits.push({ pts, col: HIT_COL.body });
    }
  }
}
// drawn on a canvas over the frame, after each render, through the frame's own view-projection (lines clipped at the
// near plane)
const hitCanvas = el('canvas', { id: 'ml-hits' }, document.body), hctx = hitCanvas.getContext('2d');
const EDGES = [0, 1, 1, 2, 2, 3, 3, 0, 4, 5, 5, 6, 6, 7, 7, 4, 0, 4, 1, 5, 2, 6, 3, 7];
const clipOfPt = (x, y, z, o) => { const m = R.viewProj; o[0] = m[0] * x + m[4] * y + m[8] * z + m[12]; o[1] = m[1] * x + m[5] * y + m[9] * z + m[13]; o[2] = m[3] * x + m[7] * y + m[11] * z + m[15]; return o; };
const ca = [0, 0, 0], cb = [0, 0, 0];
function drawHits() {
  const cs = cssSize(R.canvas), dpr = devicePixelRatio || 1, W = round(cs.w * dpr), H = round(cs.h * dpr);
  if (hitCanvas.width !== W || hitCanvas.height !== H) { hitCanvas.width = W; hitCanvas.height = H; }
  hctx.clearRect(0, 0, W, H);
  if (!hits.length) return;
  const NEAR = 0.05, seg = (ax, ay, az, bx, by, bz) => {
    clipOfPt(ax, ay, az, ca); clipOfPt(bx, by, bz, cb);
    if (ca[2] < NEAR && cb[2] < NEAR) return;
    if (ca[2] < NEAR || cb[2] < NEAR) {   // (cut at the near plane)
      const [p, q] = ca[2] < NEAR ? [ca, cb] : [cb, ca], t = (NEAR - p[2]) / (q[2] - p[2]);
      for (let k = 0; k < 3; k++) p[k] += (q[k] - p[k]) * t;
    }
    hctx.moveTo((ca[0] / ca[2] * 0.5 + 0.5) * W, (0.5 - ca[1] / ca[2] * 0.5) * H);
    hctx.lineTo((cb[0] / cb[2] * 0.5 + 0.5) * W, (0.5 - cb[1] / cb[2] * 0.5) * H);
  };
  hctx.lineWidth = 1.5 * dpr;
  for (const h of hits) {
    hctx.beginPath(); hctx.strokeStyle = h.col;
    if (h.pts) { const P = h.pts; for (let e = 0; e < EDGES.length; e += 2) { const i = EDGES[e] * 3, j = EDGES[e + 1] * 3; seg(P[i], P[i + 1], P[i + 2], P[j], P[j + 1], P[j + 2]); } }
    else { const [x, y, z, r] = h.ring, N = 32; for (let k = 0; k < N; k++) { const u = k / N * PI * 2, w = (k + 1) / N * PI * 2; seg(x + cos(u) * r, y + 0.02, z + sin(u) * r, x + cos(w) * r, y + 0.02, z + sin(w) * r); } }
    hctx.stroke();
  }
}
// The studio's platform: one flat 48-sided disc under the asset (the row of levels too), its top at the stage's ground,
// polished (MAT.POLISH: a glossy sheen mirroring the sky) - a mesh of the lab's own (lab_disc: the engine's lathe, as
// the unit cylinder is made, with more sides), a single piece so nothing overlaps to flicker. Drawn as the game draws
// any mesh: lit, shaded, the asset's shadow on it (renderer.shadowOrigin: the stage, out of the map's shadow depth).
const PLAT_SIDES = 48, platM = mat4.create(), PLAT = [];
{ const g = lathe([[0, -0.5, 0, -1], [0.5, -0.5, 0, -1], [0.5, -0.5, 1, 0], [0.5, 0.5, 1, 0], [0.5, 0.5, 0, 1], [0, 0.5, 0, 1]], PLAT_SIDES);
  const verts = new Float32Array(g.verts.length / 6 * 7);   // (pos3 normal3 + ao1, as the meshes are)
  for (let i = 0, j = 0; i < g.verts.length; i += 6, j += 7) { verts.set(g.verts.subarray(i, i + 6), j); verts[j + 6] = 1; }
  R.installMeshes({ lab_disc: { verts, idx: g.idx, min: [-0.5, -0.5, -0.5], max: [0.5, 0.5, 0.5] } })
    .then(() => PLAT.push({ shape: MESH.lab_disc, m: platM, col: [0.3, 0.31, 0.33], mat: MAT.POLISH, name: 'platform' })); }
function platform(E, n) {
  const w = n > 1 ? rowStep(E) * n : max(E.hi[0] - E.lo[0], E.hi[2] - E.lo[2]);
  const r = max(1.1, w * 0.62 + 0.35), h = 0.05;
  mat4.compose(platM, stage.x, stage.y - h / 2, stage.z, 0, PI / 2, 0, r * 2, r * 2, h);   // (the disc's axis is its z: pitched to y)
  return PLAT;
}
// the level the game's prop rule would draw this mesh at from the camera (renderer.js cullProps: pixels across)
function propLevel(p, x, y, z) {
  const c = camPose(), d = hypot(x - c.pos[0], y - c.pos[1], z - c.pos[2]);
  if (MESH[p.name + '_l1'] === undefined) return 0;
  const lk = R.qualityName === 'low' ? 1.8 : R.qualityName === 'medium' ? 1.25 : 1, pk = (R.h || 1080) / (2 * Math.tan(0.9 / 2));
  const r0 = (R.meshRadius?.[p.name] || hypot(...p.size) / 2) * 1.05, px = d > 1 ? (r0 * 2 * pk) / d : Infinity;
  return px > 250 * lk ? 0 : px > 80 * lk ? 1 : 2;
}
// the row of levels' spacing: the asset's longest side across the ground (it turns on the turntable), and a margin
function rowStep(E) { const w = max(E.hi[0] - E.lo[0], E.hi[2] - E.lo[2]); return w + max(0.4, w * 0.3); }
const clipOf = (a) => (a.kind === 'clip' ? a.playName || a.name : a.kind === 'char' ? S.clip : null);   // (playName: a mocap take's cut, previewed)
function fit() {
  const a = asset(); if (!a || S.view === 'fp') return;
  const E = extent(a), n = S.lod === 'row' ? 3 : 1, w = n === 3 ? rowStep(E) * 3 : E.hi[0] - E.lo[0], h = E.hi[1] - E.lo[1], d = E.hi[2] - E.lo[2];
  S.cam.target = [stage.x, stage.y + h * 0.5, stage.z];
  S.cam.dist = max(1.2, max(w, h, d) * 1.25 + 0.6) * (Math.tan(FOV / 2) / Math.tan(camFov() / 2));   // (the long lens: as far again as it narrows)
  syncDist();
}
// a fixed view (VIEWS) or the note's ('note'), and the address to match
function setView(name, ortho = S.ortho) {
  name = VIEW_ALIAS[name] || name;
  if (name === 'note') return noteView();
  if (PLAYER_VIEWS.includes(name)) {
    if (name === 'fp' && !heldOf(asset())) name = 'eye';   // (nobody holds a prop: seen from eye height instead)
    S.spin = 0; S.view = name; S.ortho = false; S.turn = 0;
    if (name === 'fp') S.look = { yaw: 0, pitch: -0.05 };
    else { fit(); S.cam.dist = max(S.cam.dist, 2); S.cam.yaw = -PI / 6; }   // (fit frames it for the player's lens: camFov)
    syncHash(); drawBar(); return;
  }
  const v = VIEWS[name]; if (!v) return;
  S.spin = 0; S.view = name; S.ortho = !!ortho;
  fit();
  S.cam.yaw = S.turn + v[0]; S.cam.pitch = v[1];
  syncHash(); drawBar();
}
// the view the asset's note was written at (its camera, turn, detail level and light; a normal lens)
function noteView() {
  const v = S.notes[S.id]?.view; if (!v) return false;
  S.spin = 0; S.view = 'note'; S.ortho = false;
  fit();
  S.turn = v.turn ?? 0; S.cam.yaw = v.camYaw; S.cam.pitch = v.camPitch; if (v.dist) S.cam.dist = v.dist;
  if (v.lod !== undefined) S.lod = v.lod;
  if (v.light && v.light !== S.light && LIGHTS[v.light] !== undefined) { S.light = v.light; applyLight(); }
  syncDist(); syncHash(); drawBar();
  return true;
}
function setOrtho(on) {
  if (S.ortho === on) return;
  const k = Math.tan(camFov() / 2); S.ortho = on; S.cam.dist *= k / Math.tan(camFov() / 2);   // (the asset stays the same size on screen)
  syncDist(); syncHash(); drawBar();
}
function syncHash() { history.replaceState(null, '', `#${S.id}${S.view ? `/${S.view}` : ''}${S.ortho ? '/ortho' : ''}`); }
// the address: #<asset>[/<view>][/ortho]
function applyHash() {
  const [id, ...opts] = decodeURIComponent(location.hash.slice(1)).split('/');
  if (S.assets.some((a) => a.id === id) && id !== S.id) pick(id);
  const view = opts.map((o) => VIEW_ALIAS[o] || o).find((o) => VIEWS[o] || o === 'note' || PLAYER_VIEWS.includes(o)), ortho = opts.includes('ortho');
  if (view) setView(view, ortho); else if (ortho !== S.ortho) setOrtho(ortho);
}
requestAnimationFrame(frame);
R.skip = R.skip || {};

// ---------------- the page
const panel = el('div', { id: 'ml-panel' }, document.body);
const view = el('div', { id: 'ml-view' }, document.body);
const card = el('div', { id: 'ml-card' }, document.body);
card.addEventListener('change', (e) => {   // (a mocap take's `in place`: put on the rig again)
  if (e.target.id !== 'mlcut_inplace') return;
  S.mocapInPlace = e.target.checked;
  const a = asset();
  if (a?.mocap) installMocap(a).then(drawCard);
});
const bar = el('div', { id: 'ml-bar' }, document.body);
const labels = el('div', { id: 'ml-labels' }, document.body);

const titleRow = el('div', { className: 'ml-title', innerHTML: 'MODEL LAB <span>Gridline</span>' }, panel);
graphicsPanel(el('button', { type: 'button', className: 'ml-gfx', textContent: 'Graphics', title: 'graphics settings, as in the game’s pause menu' }, titleRow));
const tabs = el('div', { className: 'ml-tabs' }, panel);
const find = el('div', { className: 'ml-find' }, panel);
const search = el('input', { type: 'search', placeholder: 'Filter…', className: 'ml-search' }, find);
const sortSel = el('select', { className: 'ml-sort', title: 'the order of the list' }, find);
sortSel.innerHTML = Object.entries(SORTS).map(([k, [label]]) => `<option value="${k}"${k === S.sort ? ' selected' : ''}>${label}</option>`).join('');
sortSel.addEventListener('change', () => { S.sort = sortSel.value; try { localStorage.setItem('gl.lab.sort', S.sort); } catch { /* no storage */ } drawList(); });
const list = el('div', { className: 'ml-list' }, panel);
const summary = el('div', { className: 'ml-sum' }, panel);
search.addEventListener('input', () => { S.filter = search.value.toLowerCase(); drawList(); });

function drawTabs() {
  tabs.replaceChildren(...KINDS.filter(([k]) => S.assets.some((a) => a.kind === k)).map(([k, label]) => {
    const n = S.assets.filter((a) => a.kind === k), w = n.filter((a) => a.worst === 'warn').length;
    return el('button', { className: k === S.kind ? 'on' : '', innerHTML: `${label} <i>${n.length}</i>${w ? `<b>${w}</b>` : ''}`, onclick: () => { S.kind = k; drawTabs(); drawList(); } });
  }));
}
function drawList() {
  const shown = S.assets.filter((a) => a.kind === S.kind && (!S.filter || a.id.includes(S.filter) || a.name.toLowerCase().includes(S.filter)));
  const by = SORTS[S.sort]?.[1]; if (by) shown.sort((a, b) => by(a, b) || a.name.localeCompare(b.name));   // (ties by name; Array.sort is stable)
  list.replaceChildren(...shown.map((a) => {
    const n = S.notes[a.id], stars = n?.rating ? '★'.repeat(n.rating) : '';
    const tris = a.tris ? a.tris[0].toLocaleString() : a.kind === 'clip' ? `${a.frames}f` : '';
    return el('button', { className: `ml-item ${a.id === S.id ? 'on' : ''}`, onclick: () => pick(a.id),
      innerHTML: `<i class="dot ${a.worst}"></i><span class="nm">${esc(a.label || a.name)}</span><span class="st">${stars}</span>${n?.text || n?.shots?.length ? '<span class="nt">✎</span>' : ''}<span class="tr">${tris}</span>` });
  }));
  const count = (s) => S.assets.filter((a) => a.worst === s).length, rated = Object.keys(S.notes).length;
  summary.textContent = `${S.assets.length} assets · ${count('warn')} with warnings · ${count('note')} with notes · ${rated} with your feedback`;
}

function pick(id) {
  const was = asset()?.kind;
  S.id = id; const a = asset();
  if (a.kind === 'fx' || was === 'fx') { S.fxT = 0; S.fxAcc = 0; S.fxHold = 0; S.fxRun = true; applyToggles(); }   // (a laid effect starts laid)
  if (a.kind !== S.kind) { S.kind = a.kind; drawTabs(); }
  S.u = 0; S.clip = a.kind === 'char' ? S.clip : null;   // (S.bare, no weapon, is kept from clip to clip: the user's setting)
  drawList(); drawCard(); drawBar(); fit();
  if (S.view && !(S.view === 'note' ? noteView() : (setView(S.view), true))) S.view = null;   // (the same view of the next asset; first person falls back to the eye's for what nobody holds)
  syncHash();
}

// ---------------- a mocap take cut to a clip for the character build
// (the frames from..to, a loop eased into its start, a name - a built clip's replaces it - and how the build puts it on
// the ground); retarget.js cutClip / clipFile, written by the lab's server to tools/blender/mocap/<name>.json
const cutOf = (a) => (a.cut ||= { from: 0, to: a.frames - 1, loop: false, ground: '', name: a.name.replace(/-/g, '_') });
function cutPanel(a) {
  const c = cutOf(a), built = BF.chars?.CHARS?.clips[c.name] && !S.assets.some((x) => x.mocap && x.name === c.name);
  const opt = (v, l) => `<option value="${v}"${c.ground === v ? ' selected' : ''}>${l}</option>`;
  return `<div class="mc-cut"><b>Cut to a clip for the build</b>
    <div>frames <input id="mlcut_from" type="number" min="0" max="${a.frames - 1}" value="${c.from}"> to <input id="mlcut_to" type="number" min="1" max="${a.frames - 1}" value="${c.to}">
      <button id="mlcut_in" title="the frame on screen">in here</button><button id="mlcut_out" title="the frame on screen">out here</button></div>
    <div>name <input id="mlcut_name" value="${esc(c.name)}" spellcheck="false"> <span class="dim">${built ? `replaces the built <b>${esc(c.name)}</b>` : 'a new clip'}</span></div>
    <div><label><input type="checkbox" id="mlcut_loop"${c.loop ? ' checked' : ''}> loop</label> <span class="dim">(its last 8 frames eased into its first; played in place)</span></div>
    <div>ground <select id="mlcut_ground">${opt('', built ? `as ${esc(c.name)} has it` : 'lift')}${opt('plant', 'plant (feet pinned)')}${opt('lift', 'lift (feet kept out of the ground)')}${opt('lie', 'lie (prone)')}${opt('dead', 'dead (a death)')}${opt('none', 'none')}</select></div>
    <div><label><input type="checkbox" id="mlcut_preview"${a.playName ? ' checked' : ''}> play just this</label> <button id="mlcut_export" class="primary">Export to the build</button></div>
    <div id="mlcut_status" class="dim">${esc(a.cutStatus || '')}</div></div>`;
}
// the cut put on every class as a clip of its own (<name>~cut), to play in place of the whole take
async function previewCut(a) {
  const { cutClip } = await import('/lab/mocap/retarget.js'), CH = BF.chars.CHARS, c = cutOf(a), nm = `${a.name}~cut`;
  for (const def of Object.values(CH.classes)) {
    const src = (def.clips && def.clips !== CH.clips ? def.clips : CH.clips)[a.name];
    if (src && def.clips && def.clips !== CH.clips) def.clips[nm] = cutClip(src, CH.nb, c.from, c.to, { loop: c.loop });
  }
  CH.clips[nm] = cutClip(CH.clips[a.name], CH.nb, c.from, c.to, { loop: c.loop });
  a.playName = nm; S.u = 0;
}
// the frame of the whole take on screen (with the cut playing: where in the take it is)
function takeFrame(a) {
  const C = BF.chars.CHARS.clips[a.name], c = cutOf(a);
  if (!C) return 0;
  return a.playName ? round(c.from + S.u * (c.to - c.from)) : round(S.u * (C.frames - 1));
}
async function exportCut(a) {
  const { cutClip, clipFile, travelSpeed, retarget } = await import('/lab/mocap/retarget.js');
  const CH = BF.chars.CHARS, c = cutOf(a), def = Object.values(CH.classes)[0];   // (the build's clips are solved on its first class)
  if (!/^[a-z][a-z0-9_]{1,39}$/.test(c.name)) { a.cutStatus = 'A clip name is lower-case letters, digits and _.'; return drawCard(); }
  const full = retarget(def, a.solved, { name: c.name, inPlace: c.loop || S.mocapInPlace });
  const cut = cutClip(full, CH.nb, c.from, c.to, { loop: c.loop });
  if (c.loop && cut.blended < 4) { a.cutStatus = 'A loop needs to start 8 frames or more into the take (they are what its end eases into).'; return drawCard(); }
  const speed = c.loop ? travelSpeed(a.solved, cut.from, cut.to, full.legScale) : 0;
  const file = clipFile(def, cut, { name: c.name, speed, ground: c.ground || null, source: { take: a.mocap, from: cut.from, to: cut.to } });
  a.cutStatus = 'Writing…'; drawCard();
  try {
    const r = await (await fetch('/lab/api/mocap-clip', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(file) })).json();
    a.cutStatus = r.ok ? `Wrote ${r.file}${r.replaced ? ' (over the one before)' : ''}: ${cut.frames} frames${c.loop ? `, a loop at ${speed.toFixed(2)} m/s` : ''}. Into the game (every other clip kept as it is) with: blender -b --python tools/blender/build_characters.py -- public/models --stage mocap` : `Not written: ${r.error}`;
  } catch (e) { a.cutStatus = `Not written: ${e.message}`; }
  drawCard();
}
card.addEventListener('click', (e) => {
  const a = asset(); if (!a?.mocap) return;
  const c = cutOf(a), id = e.target.id;
  if (id === 'mlcut_in' || id === 'mlcut_out') { const f = takeFrame(a); if (id === 'mlcut_in') c.from = min(f, c.to - 1); else c.to = max(f, c.from + 1); if (a.playName) previewCut(a).then(drawCard); else drawCard(); }
  if (id === 'mlcut_export') exportCut(a);
});
card.addEventListener('change', (e) => {
  const a = asset(); if (!a?.mocap) return;
  const c = cutOf(a), t = e.target;
  if (t.id === 'mlcut_from') c.from = max(0, min(+t.value | 0, c.to - 1));
  else if (t.id === 'mlcut_to') c.to = max(c.from + 1, min(+t.value | 0, a.frames - 1));
  else if (t.id === 'mlcut_name') c.name = t.value.trim();
  else if (t.id === 'mlcut_loop') c.loop = t.checked;
  else if (t.id === 'mlcut_ground') c.ground = t.value;
  else if (t.id === 'mlcut_preview') { if (t.checked) previewCut(a).then(drawCard); else { a.playName = null; S.u = 0; drawCard(); } return; }
  else return;
  if (a.playName && t.id !== 'mlcut_name' && t.id !== 'mlcut_ground') previewCut(a).then(drawCard); else drawCard();
});

// ---------------- the card: numbers, findings, feedback
function drawCard() {
  const a = asset(); if (!a) { card.hidden = true; return; } card.hidden = false;
  if (a.mocap && a.installed !== S.mocapInPlace && !a.installing) {   // a mocap take: put on the rig first (then drawn again)
    a.installing = true;
    installMocap(a).then(() => { if (S.id === a.id) drawCard(); }).catch((e) => console.warn('model lab: mocap', e)).finally(() => { a.installing = false; });
  }
  const n = S.notes[a.id] || { rating: null, tags: [], text: '', shots: [] };
  let nums = '';
  if (a.kind === 'char') nums = table([['', 'lod0', 'lod1', 'lod2'], ['triangles', ...a.tris.map(fmt)], ['vertices', ...a.lods.map((l) => fmt(l.verts))], ['vs lod0', '', ...a.tris.slice(1).map((t) => pct(t / a.tris[0]))]]) + `<p class="dim">${a.bones} bones · ${a.height} m</p>` + (originals[a.name] ? `<p class="dim">Original: ${fmt(originals[a.name].tris)} triangles, ${fmt(originals[a.name].verts)} vertices${originals[a.name].map ? `, ${originals[a.name].map} px maps` : ''}</p>` : '');
  else if (a.kind === 'clip') nums = `<p>${a.frames} frames at ${a.fps} fps · ${a.secs} s${a.loop ? ' · loops' : ''}${a.speed ? ` · ${a.speed} m/s` : ''} · largest step ${a.peakStepDeg}°</p>` +
    (a.mocap ? `<p class="dim">Motion capture: ${esc(a.mocap)}, ${a.cams} cameras${a.legScale ? ` · legs scaled ×${a.legScale.toFixed(2)} to the rig's` : ' · putting it on the rig…'}</p><p><label><input type="checkbox" id="mlcut_inplace"${S.mocapInPlace ? ' checked' : ''}> in place (the hips kept over the spot)</label></p>` + cutPanel(a) : '');
  else if (a.kind === 'fx') {
    const f = fxOf(a.name) || {};
    nums = `<p>${esc(f.seen)}</p><p class="dim">${esc(f.group)} · ${f.hold ? `laid continuously${f.hold.rate ? `, ${f.hold.rate} a second` : ', every frame'}` : 'fired once (space)'} · <code>${esc(a.name)}</code> in tools/model-lab/fx.js</p>` +
      (f.ground && S.stage === 'studio' ? '<p class="note">Its dust ring and scorch are laid on the map\'s own ground: Stage <b>on the map</b> shows them.</p>' : '') +
      (f.water ? '<p class="note">It needs water under it: Stage <b>on the map</b>, on a map by the sea (the archipelago\'s), with the camera over the water.</p>' : '') +
      '<p class="dim fxlive">…</p>';
  }
  else if (a.bunker) { const E = extent(a); nums = `<p class="dim">Drawn from primitives by the game (<code>writeBunker</code> in main.js) round the server's own colliders, as laid out on Bitter Saddle's strike base (seed 20) · ${E.hi.map((v, k) => round((v - E.lo[k]) * 10) / 10).join(' × ')} m</p>`; }
  else {
    nums = table([['', 'full', '_l1', '_l2'], ['triangles', ...a.tris.map(fmt)], ['vs full', '', ...a.tris.slice(1).map((t) => pct(t / a.tris[0]))]]);
    if (a.parts.length > 1) nums += `<details><summary>${a.parts.length} meshes</summary>${table([['mesh', 'full', '_l1', '_l2'], ...a.parts.map((p) => [p.name, ...p.tris.map((t) => (t == null ? '–' : fmt(t)))])])}</details>`;
    { const E = extent(a); nums += `<p class="dim">${E.hi.map((v, k) => round((v - E.lo[k]) * 100) / 100).join(' × ')} m${a.kind === 'struct' || (a.kind === 'legacy' && !isPrim(a)) ? ' (its pieces laid out in a row)' : ''}</p>`; }
  }
  const finds = a.findings.length ? a.findings.map((f, i) => `<li class="${f.sev}">${f.mesh ? `<code>${esc(f.mesh)}</code> ` : ''}${esc(f.text)}${f.frame != null ? ` <button data-frame="${f.frame}">see frame ${f.frame}</button>` : ''}${/^(lod|.*_l[12])/.test(f.mesh || '') ? ` <button data-lod="${/l2|lod2/.test(f.mesh) ? 2 : 1}">show</button>` : ''}</li>`).join('') : '<li class="ok">nothing found</li>';
  card.innerHTML = `<h2>${esc(a.label || a.name)}</h2><div class="id">${esc(a.id)}</div>${nums}
    <div class="onscreen"${a.kind === 'fx' ? ' hidden' : ''} title="every triangle drawn for this asset in the frame: all its meshes and subassemblies as placed (wheels, links, guns, held weapons, attachments, soldiers at their level, first-person arms), not the studio plate"><b class="ost">…</b><details><summary>by mesh</summary><table><thead><tr><th>mesh</th><th></th><th>triangles</th></tr></thead><tbody></tbody></table></details></div>
    ${a.kind === 'fx' ? '' : `<h3>Checks</h3><ul class="finds">${finds}</ul>`}
    ${a.meshes ? `<h3 title="measure.js: pieces that nearly line up, pass through a thin wall, or float just off another">Measured</h3><ul class="finds meas"><li class="dim">measuring…</li></ul>` : ''}
    <h3>Your feedback</h3>
    <div class="stars">${[1, 2, 3, 4, 5].map((k) => `<button data-star="${k}" class="${n.rating >= k ? 'on' : ''}">★</button>`).join('')}<span class="dim">${n.at ? `saved ${new Date(n.at).toLocaleString()}` : ''}</span></div>
    <div class="tags">${(a.kind === 'fx' ? FX_TAGS : TAGS).map((t) => `<button data-tag="${esc(t)}" class="${n.tags?.includes(t) ? 'on' : ''}">${esc(t)}</button>`).join('')}</div>
    <textarea placeholder="What's wrong, what's good, where to look (the view is saved with the note)">${esc(n.text)}</textarea>
    <div class="row"><button class="save">Save note</button><button class="snap">Save note + screenshot</button>${S.notes[a.id] ? '<button class="fixed" title="the note is dealt with: it leaves the list of open feedback (kept under Fixed, and Undo brings it back)">Mark fixed</button>' : ''}<span class="msg"></span></div>
    <div class="shots">${(n.shots || []).map((s) => `<a href="/lab/out/${esc(s.file)}" target="_blank" title="${esc(s.caption)}"><img src="/lab/out/${esc(s.file)}"></a>`).join('')}</div>
    ${(S.resolved[a.id] || []).length ? `<details class="fixedList"><summary>Fixed (${S.resolved[a.id].length})</summary>${S.resolved[a.id].slice().reverse().map((r) => `<div class="fx"><span class="dim">${new Date(r.resolvedAt).toLocaleDateString()}</span> ${esc(r.text || r.tags?.join(', ') || (r.rating ? '★'.repeat(r.rating) : '(screenshots)'))}${r.why ? `<div class="dim">→ ${esc(r.why)}</div>` : ''}</div>`).join('')}</details>` : ''}`;
  if (a.meshes) measureCard(a);
  // the by-mesh rows: click one to mark its mesh in the view (renderer.highlight: pulsing, the rest greyed), again to unmark
  if (hlFor !== a.id) { R.highlight = null; hlFor = a.id; }
  const os = card.querySelector('.onscreen');
  if (R.highlight) os.querySelector('details').open = true;
  os.querySelector('tbody').onclick = (e) => {
    const tr = e.target.closest('tr[data-key]'); if (!tr) return;
    const key = JSON.parse(tr.dataset.key);
    R.highlight = R.highlight && JSON.stringify(R.highlight) === tr.dataset.key ? null : key;
    tally.at = 0;   // (the table again at once, with the row marked)
  };
  const draft = { rating: n.rating, tags: [...(n.tags || [])] };
  card.querySelectorAll('[data-star]').forEach((b) => b.onclick = () => { const k = +b.dataset.star; draft.rating = draft.rating === k ? null : k; card.querySelectorAll('[data-star]').forEach((s) => s.classList.toggle('on', draft.rating >= +s.dataset.star)); });
  card.querySelectorAll('[data-tag]').forEach((b) => b.onclick = () => { const t = b.dataset.tag, i = draft.tags.indexOf(t); if (i >= 0) draft.tags.splice(i, 1); else draft.tags.push(t); b.classList.toggle('on', i < 0); });
  card.querySelectorAll('[data-frame]').forEach((b) => b.onclick = () => { const C = BF.chars.CHARS.clips[clipOf(a) || a.name]; S.play = false; S.u = +b.dataset.frame / (C.loop ? C.frames : C.frames - 1); drawBar(); });
  card.querySelectorAll('[data-lod]').forEach((b) => b.onclick = () => setLod('row'));
  const msg = card.querySelector('.msg'), text = card.querySelector('textarea');
  const save = async () => {
    const r = await fetch(`/lab/api/note?asset=${encodeURIComponent(a.id)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...draft, text: text.value, view: viewState() }) });
    const out = await r.json(); if (!out.ok) throw new Error(out.error);
    if (out.note) S.notes[a.id] = out.note; else delete S.notes[a.id];
    return out;
  };
  card.querySelector('.save').onclick = async () => { try { await save(); msg.textContent = 'saved'; drawList(); } catch (e) { msg.textContent = e.message; } };
  const fixed = card.querySelector('.fixed');
  if (fixed) fixed.onclick = async () => {
    const r = await (await fetch(`/lab/api/resolve?asset=${encodeURIComponent(a.id)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).json();
    if (!r.ok) { msg.textContent = r.error; return; }
    delete S.notes[a.id]; S.resolved[a.id] = r.resolved; drawList(); drawCard();
    const m = card.querySelector('.msg'); m.textContent = 'marked fixed · ';
    const undo = document.createElement('button'); undo.textContent = 'Undo'; m.append(undo);
    undo.onclick = async () => {
      const u = await (await fetch(`/lab/api/reopen?asset=${encodeURIComponent(a.id)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).json();
      if (!u.ok) { m.textContent = u.error; return; }
      S.notes[a.id] = u.notes; S.resolved[a.id] = u.resolved; drawList(); drawCard();
    };
  };
  card.querySelector('.snap').onclick = async () => {
    try {
      await save();
      const out = await new Promise((resolve) => { S.shot = { caption: text.value.slice(0, 200), resolve }; });
      if (!out.ok) throw new Error(out.error);
      S.notes[a.id] = out.note; drawList(); drawCard(); card.querySelector('.msg').textContent = 'saved with a screenshot';
    } catch (e) { msg.textContent = e.message; }
  };
}
const fmt = (v) => (v == null ? '–' : v.toLocaleString()), pct = (v) => `${round(v * 100)}%`;
const table = (rows) => `<table>${rows.map((r, i) => `<tr>${r.map((c) => (i ? `<td>${esc(c)}</td>` : `<th>${esc(c)}</th>`)).join('')}</tr>`).join('')}</table>`;
function viewState() {
  const c = camPose(), a = asset();
  return { lod: S.lod, dist: round(c.d * 100) / 100, camYaw: round(S.cam.yaw * 100) / 100, camPitch: round(S.cam.pitch * 100) / 100, turn: round(S.turn * 100) / 100,
    clip: clipOf(a), frame: clipOf(a) ? frameNo() : undefined, stance: a.kind === 'char' && !S.clip ? S.stance : undefined, walk: a.kind === 'char' && !S.clip ? S.walk : undefined,
    bare: S.bare || undefined, team: S.team, light: S.light, stage: S.stage, preset: R.stepPreset || R.qualityName, size: `${R.w}x${R.h}`, levelsDrawn: drawnLevels() };
}
function frameNo() { const C = BF.chars.CHARS.clips[clipOf(asset())]; return C ? round(S.u * (C.loop ? C.frames : C.frames - 1) * 10) / 10 : null; }

// ---------------- the bar: detail levels, camera, light, and the clip's or vehicle's controls
function drawBar() {
  const a = asset(); if (!a) { bar.hidden = true; return; } bar.hidden = false;
  if (S.lod === 'orig') { const n = origName(a); if (n) loadOriginal(n); else S.lod = 'auto'; }   // (none for this asset, class or side: as the game picks)
  const clipNames = Object.keys(BF.chars.CHARS.clips).filter((c) => c !== 'grip');   // (grip: the fingers alone)
  const clip = clipOf(a), C = clip && BF.chars.CHARS.clips[clip];
  const opt = (v, cur, label = v) => `<option value="${v}" ${String(v) === String(cur) ? 'selected' : ''}>${label}</option>`;
  const heldSelect = () => `<select class="weapon" title="what the soldier holds: every primary, the launcher, knife and pistol">${HELD.map((h) => opt(h.key, `${S.weapon}:${S.weapon === 0 ? S.prim : 0}`, h.name)).join('')}</select>`;
  const F = a.kind === 'fx' ? fxOf(a.name) : null;
  bar.innerHTML = F ? `
    <div class="grp"><label>Effect</label>${F.fire ? '<button class="fxfire" title="fire it (space)">Fire</button>' : `<button class="fxrun" title="lay it or stop (space)">${S.fxRun ? 'Stop' : 'Run'}</button>`}
      ${F.variants ? `<select class="fxvar">${F.variants.map(([v, label]) => opt(v, S.fxVar[F.id] ?? F.variants[0][0], label)).join('')}</select>` : ''}
      ${F.fire ? `<label class="chk"><input type="checkbox" class="fxrep" ${S.fxRepeat ? 'checked' : ''}>repeat every</label><select class="fxevery">${[0.5, 1, 2, 4, 8].map((v) => opt(v, S.fxEvery, `${v} s`)).join('')}</select>` : ''}
      <label>speed</label><select class="fxrate">${[[1, '1×'], [0.5, '½×'], [0.25, '¼×'], [0.1, '⅒×'], [0, 'hold']].map(([v, l]) => opt(v, S.fxRate, l)).join('')}</select>
      <label class="chk" title="its sound, as the game plays it (always at full speed)"><input type="checkbox" class="fxsound" ${S.fxSound ? 'checked' : ''}>sound</label>
      <button class="fxclear" title="every particle and piece of debris gone">clear</button></div>` + barCommon() : `
    <div class="grp"><label>Detail</label>${['auto', 0, 1, 2, ...(origName(a) ? ['orig'] : []), 'row'].map((v) => `<button data-lod="${v}" class="${String(S.lod) === String(v) ? 'on' : ''}"${v === 'orig' ? ` title="the model as it was made, not thinned: ${fmt(originals[origName(a)].tris)} triangles (3)"` : ''}>${v === 'auto' ? 'Auto' : v === 'row' ? 'All three' : v === 'orig' ? 'Original' : `L${v}`}</button>`).join('')}
      <label class="chk"><input type="checkbox" data-k="tint" ${S.tint ? 'checked' : ''}>tint</label>
      <label class="chk" title="draw the faces turned away from the camera too, in magenta: inside-out or one-sided surfaces"><input type="checkbox" data-k="backFaces" ${S.backFaces ? 'checked' : ''}>back faces</label>
      <label class="chk" title="the hitboxes shots are tested against, as wireframes: head red, body / hull yellow, a helicopter's tail (hits count as from behind) orange, a vehicle's collision circles blue (x)"><input type="checkbox" data-k="hitboxes" ${S.hitboxes ? 'checked' : ''}>hitboxes</label></div>
    ${barCommon(true)}`;
  function barCommon(turn = false) { return `
    <div class="grp"><label>Distance</label><input type="range" class="dist" min="0" max="1000" value="0"><span class="distv"></span><span class="lodv"></span></div>
    ${turn ? `<div class="grp"><label>Turn</label><input type="range" class="spin" min="-100" max="100" value="${round(S.spin / 1.2 * 100)}"><button class="front">front</button><button class="fit">fit</button></div>` : '<div class="grp"><button class="fit">fit</button></div>'}
    <div class="grp"><label>View</label>${Object.keys(VIEWS).map((v) => `<button data-view="${v}" class="${S.view === v ? 'on' : ''}">${v}</button>`).join('')}${S.notes[a.id]?.view ? `<button data-view="note" class="${S.view === 'note' ? 'on' : ''}" title="the view the note was written at">note</button>` : ''}
      <button data-view="eye" class="${S.view === 'eye' ? 'on' : ''}" title="from a standing player's eyes, with the player's field of view (e)">eye</button>${heldOf(a) ? `<button data-view="fp" class="${S.view === 'fp' ? 'on' : ''}" title="first person: as the player holding it sees it (p)">first person</button>` : ''}
      <label class="chk" title="a long lens from far off: next to no perspective, for lining parts up (o)"><input type="checkbox" class="ortho" ${S.ortho ? 'checked' : ''}>ortho</label></div>
    ${S.view === 'fp' ? `<div class="grp"><label>First person</label><label class="chk"><input type="checkbox" class="fpads" ${S.fpAds ? 'checked' : ''}>aim</label>
      <label>reload</label><input type="range" class="fpreload" min="-1" max="1000" value="${S.fpReload < 0 ? -1 : round(S.fpReload * 1000)}"><span class="lodv">drag to look round</span></div>` : ''}
    <div class="grp"><label>Map</label><select class="map" ${mapBusy ? 'disabled' : ''}>${labMaps.maps.map((m) => opt(m.key, labMaps.current, `${m.name} · ${m.biome}`)).join('')}</select>${mapBusy ? '<span class="lodv">loading…</span>' : ''}</div>
    <div class="grp"><label>Stage</label><select class="stage">${opt('studio', S.stage, 'studio')}${opt('map', S.stage, 'on the map')}</select>
      <label>Light</label><select class="light">${Object.keys(LIGHTS).map((k) => opt(k, S.light)).join('')}</select>
      ${S.stage === 'map' ? `<label class="chk"><input type="checkbox" data-k="grass" ${S.grass ? 'checked' : ''}>grass</label><label class="chk"><input type="checkbox" data-k="trees" ${S.trees ? 'checked' : ''}>trees</label>` : `<label class="chk"><input type="checkbox" data-k="plate" ${S.plate ? 'checked' : ''}>plate</label>`}</div>
    ${soldierish(a) ? `<div class="grp">
      ${a.kind === 'char' ? `<label>Pose</label><select class="clip">${opt('', S.clip || '', 'game blend')}${clipNames.map((c) => opt(c, S.clip)).join('')}</select>` : `<label>Class</label><select class="cls">${CLASS_NAMES.map((c, i) => opt(i, S.cls, c.toLowerCase())).join('')}</select>`}
      <select class="team">${opt(0, S.team, FACTIONS[0].name.toLowerCase())}${opt(1, S.team, FACTIONS[1].name.toLowerCase())}</select>
      ${clip ? `<label class="chk"><input type="checkbox" data-k="bare" ${S.bare ? 'checked' : ''}>no weapon</label>${S.bare ? '' : heldSelect()}` : `<select class="stance">${['stand', 'crouch', 'prone'].map((s) => opt(s, S.stance)).join('')}</select>
        <label>speed</label><input type="range" class="walk" min="0" max="80" value="${S.walk * 10}"><span class="walkv">${S.walk.toFixed(1)} m/s</span>
        <select class="way">${[0, 45, 90, 135, 180, -135, -90, -45].map((d) => opt(d, S.way, d === 0 ? 'ahead' : d === 180 ? 'back' : `${Math.abs(d)}° ${d > 0 ? 'right' : 'left'}`)).join('')}</select>
        <label class="chk"><input type="checkbox" data-k="ads" ${S.ads ? 'checked' : ''}>aim</label>
        ${heldSelect()}`}</div>` : ''}
    ${C ? `<div class="grp"><button class="play">${S.play ? 'Pause' : 'Play'}</button><button class="prev">◀</button><button class="next">▶</button>
      <input type="range" class="scrub" min="0" max="1000" value="${round(S.u * 1000)}"><span class="framev"></span>
      <select class="speed">${[0.1, 0.25, 0.5, 1, 2].map((v) => opt(v, S.speed, `${v}×`)).join('')}</select></div>` : ''}
    ${vehOf(a) && BOTH.has(a.id.slice(a.id.indexOf(':') + 1)) ? `<div class="grp"><label class="chk" title="as the Kessar Republic's: its paint, in tiger stripe"><input type="checkbox" data-k="kessar" ${S.kessar ? 'checked' : ''}>Kessar</label></div>` : ''}
    ${a.kind === 'veh' && VEH[a.id.slice(4)] ? `<div class="grp"><label class="chk"><input type="checkbox" data-k="drive" ${S.drive ? 'checked' : ''}>wheels / rotors turning</label><label class="chk"><input type="checkbox" data-k="lamps" ${S.lamps ? 'checked' : ''}>lamps on</label>
      <label title="the hull's tilt: front up (+) or down, as on a slope or a helicopter pitching">pitch</label><input type="range" class="vpitch" min="-30" max="30" value="${S.vPitch}"><span class="vpitchv">${S.vPitch}°</span>
      <label title="the hull's tilt: right side up (+) or down, as across a slope or a helicopter banking">roll</label><input type="range" class="vroll" min="-30" max="30" value="${S.vRoll}"><span class="vrollv">${S.vRoll}°</span>
      <button class="vlevel" title="pitch and roll back to 0 (double-click a slider to reset that one)">level</button></div>` : ''}`;
  }
  bar.querySelectorAll('[data-lod]').forEach((b) => b.onclick = () => setLod(/^\d$/.test(b.dataset.lod) ? +b.dataset.lod : b.dataset.lod));
  bar.querySelectorAll('[data-k]').forEach((b) => b.onchange = () => { S[b.dataset.k] = b.checked; if (b.dataset.k === 'bare') drawBar(); if (b.dataset.k === 'plate' || b.dataset.k === 'hitboxes') try { localStorage.setItem(`gl.lab.${b.dataset.k}`, S[b.dataset.k] ? '1' : '0'); } catch { /* no storage */ } applyToggles(); });
  const on = (sel, ev, fn) => { const e = bar.querySelector(sel); if (e) e.addEventListener(ev, () => fn(e)); };
  on('.dist', 'input', (e) => { S.cam.dist = exp(log(0.8) + (+e.value / 1000) * (log(DIST_MAX) - log(0.8))); });
  on('.spin', 'input', (e) => { S.spin = +e.value / 100 * 1.2; });
  on('.front', 'click', () => { S.spin = 0; S.turn = 0; S.cam.yaw = 0; S.cam.pitch = -0.12; S.view = null; syncHash(); drawBar(); });
  on('.fit', 'click', fit);
  bar.querySelectorAll('[data-view]').forEach((b) => b.onclick = () => setView(b.dataset.view));
  on('.ortho', 'change', (e) => setOrtho(e.checked));
  on('.fpads', 'change', (e) => { S.fpAds = e.checked; });
  on('.fpreload', 'input', (e) => { S.fpReload = +e.value < 0 ? -1 : +e.value / 1000; });
  on('.light', 'change', (e) => { S.light = e.value; applyLight(); });
  on('.map', 'change', (e) => pickMap(e.value));
  on('.stage', 'change', (e) => { S.stage = e.value; try { localStorage.setItem('gl.lab.stage', S.stage); } catch { /* no storage */ } stage = stageFor(BF.map); fit(); applyToggles(); drawBar(); });
  on('.clip', 'change', (e) => { S.clip = e.value || null; S.u = 0; drawBar(); });
  on('.cls', 'change', (e) => { S.cls = +e.value; drawBar(); });   // (drawBar: whether it has an original)
  on('.team', 'change', (e) => { S.team = +e.value; drawBar(); });
  on('.stance', 'change', (e) => { S.stance = e.value; });
  on('.walk', 'input', (e) => { S.walk = +e.value / 10; bar.querySelector('.walkv').textContent = `${S.walk.toFixed(1)} m/s`; });
  on('.way', 'change', (e) => { S.way = +e.value; });
  on('.weapon', 'change', (e) => { const h = HELD.find((x) => x.key === e.value); S.weapon = h.weapon; S.prim = h.prim; try { localStorage.setItem('gl.lab.held', h.key); } catch { /* no storage */ } });
  on('.play', 'click', () => { S.play = !S.play; drawBar(); });
  const step = (k) => { S.play = false; const n = C.loop ? C.frames : C.frames - 1, f = round(S.u * n) + k; S.u = ((f % (n + (C.loop ? 0 : 1))) + n + 1) % (n + (C.loop ? 0 : 1)) / n; if (S.u >= 1 && C.loop) S.u = 0; drawBar(); };
  on('.prev', 'click', () => step(-1)); on('.next', 'click', () => step(1));
  on('.scrub', 'input', (e) => { S.play = false; S.u = min(0.9999, +e.value / 1000); bar.querySelector('.play').textContent = 'Play'; });
  on('.speed', 'change', (e) => { S.speed = +e.value; });
  on('.vpitch', 'input', (e) => { S.vPitch = +e.value; bar.querySelector('.vpitchv').textContent = `${S.vPitch}°`; });
  on('.vroll', 'input', (e) => { S.vRoll = +e.value; bar.querySelector('.vrollv').textContent = `${S.vRoll}°`; });
  on('.vpitch', 'dblclick', () => { S.vPitch = 0; drawBar(); });
  on('.vroll', 'dblclick', () => { S.vRoll = 0; drawBar(); });
  on('.vlevel', 'click', () => { S.vPitch = 0; S.vRoll = 0; drawBar(); });
  on('.fxfire', 'click', () => fxGo(a));
  on('.fxrun', 'click', () => fxGo(a));
  on('.fxvar', 'change', (e) => { const v = F.variants.find(([x]) => String(x) === e.value); S.fxVar[F.id] = v ? v[0] : e.value; });
  on('.fxrep', 'change', (e) => { S.fxRepeat = e.checked; S.fxAcc = 0; });
  on('.fxevery', 'change', (e) => { S.fxEvery = +e.value; });
  on('.fxrate', 'change', (e) => { S.fxRate = +e.value; });
  on('.fxsound', 'change', (e) => { S.fxSound = e.checked; });
  on('.fxclear', 'click', () => { BF.fx?.clearParticles(); BF.fx?.clearDebris(); });
  syncDist();
}
// the card's Measured list (the server runs measure.js on the asset; a rebuilt mesh is measured again)
async function measureCard(a) {
  let r;
  try { r = await (await fetch(`/lab/api/measure?asset=${encodeURIComponent(a.id)}`, { cache: 'no-store' })).json(); } catch (e) { r = { ok: false, error: e.message }; }
  const ul = card.querySelector('.meas'); if (!ul || S.id !== a.id) return;
  if (!r.ok) { ul.innerHTML = `<li class="warn">${esc(r.error)}</li>`; return; }
  ul.innerHTML = r.findings.length ? r.findings.map((f) => `<li class="note"><b>${esc(f.kind)}</b> ${esc(f.text)}</li>`).join('') : `<li class="ok">nothing off (${r.pieces} pieces)</li>`;
}
// a detail level, or the three in a row (seen from the front, a little to the side, so they stand apart)
function setLod(v) {
  const wasRow = S.lod === 'row'; S.lod = v;
  if (v === 'row' && !wasRow) { S.cam.yaw = 0.3; S.cam.pitch = -0.2; }
  drawBar(); if (wasRow !== (v === 'row')) fit();
}
function syncDist() { const d = bar.querySelector('.dist'); if (d) d.value = round((log(S.cam.dist) - log(0.8)) / (log(DIST_MAX) - log(0.8)) * 1000); }
// what the renderer leaves out (renderer.skip, the benchmark's switches): on the map, the grass and trees as asked; in
// the studio, the whole world - ground, the land beyond, water, buildings, props, trees, grass, decals, the battle's own
// vehicles and weather - so the asset stands alone on its platform in empty space under the bare sky (its gradient is
// the backdrop: with the sky left out too nothing is drawn over the scene's clear, and the frame comes out white; the
// clouds are cleared by the light instead, applyLight - left out, the cloud dome kept its last clouds), lit by the light
// picked. (The lab's own vehicles and meshes are the dev hooks', drawn whatever these say.)
const STUDIO_SKIP = ['terrain', 'skirt', 'water', 'static', 'props', 'foliage', 'grass', 'decals', 'plots', 'roads', 'vehicles', 'rain', 'particles'];
function applyToggles() {
  R.lodView = S.tint;
  R.backFaces = S.backFaces;
  const studio = S.stage === 'studio';
  document.body.classList.toggle('ml-studio', studio);   // (the graphics panel's scenery choice: on the map only)
  for (const k of STUDIO_SKIP) R.skip[k] = studio;
  if (!studio) { R.skip.grass = !S.grass; R.skip.foliage = !S.trees; }
  if (asset()?.kind === 'fx') { R.skip.particles = false; R.skip.decals = false; }   // (an effect: what's being looked at)
  else BF.fxRate = 1;
  applyLight();
}
// the light picked; in the studio a sky with no clouds behind (renderer.clearCloudDome, the dome's refresh stopped)
// unless the light is the overcast one
let clearedDome = null;   // (the dome cleared: the renderer makes a new one when the quality settles on another size)
function applyLight() {
  BF.env(LIGHTS[S.light]);
  R.skip.clouds = S.stage === 'studio' && S.light !== 'overcast';
  clearedDome = null;
}

// the levels drawn this frame (read back from what the game chose), for the readout and the row's labels
function drawnLevels() {
  const a = asset(); if (!a) return [];
  if (isPrim(a)) return soldiers.map((s) => s.lod ?? null);   // (auto: writeSoldier's pick by distance isn't written back)
  if (a.kind === 'char' || a.kind === 'clip') return soldiers.map((s) => BF.chars.charFrame.list.find((e) => abs(e.x - s.x) < 1e-3 && abs(e.z - s.z) < 1e-3)?.lod ?? null);
  if (vehs.length) return vehs.map((v) => v.lod ?? null);
  return meshes.length ? [...new Set(meshes.map((m) => m.lod))] : [];
}
const proj = {};
// The triangles on screen: everything the lab drew for this asset this frame - every mesh instance its models wrote (a
// vehicle's wheels, track links, guns and crew kit, a soldier's held weapon, magazines and attachments), the soldiers
// at their levels, the first-person weapon and arms - but not the studio's plate. All three levels side by side count
// all three. Shown in the bar beside the level drawn, and on the card by mesh (4 times a second).
function onScreen() {
  if (!labReady) { BF.labTally = {}; return; }
  const T = BF.labTally, parts = new Map();
  const add = (name, n, per, key) => { const p = parts.get(name) || (parts.set(name, { name, n: 0, tris: 0, key, id: JSON.stringify(key) }), parts.get(name)); p.n += n; p.tris += n * per; };
  for (const [k, n] of [...(T.world?.shapes || []), ...(T.fp?.shapes || [])]) {
    if (k === MESH.lab_disc) continue;
    add(shapeName(k), n, (R.shapeBufs[k]?.count || 0) / 3, { shape: k });
  }
  for (const [cls, lod] of T.world?.rows || []) { const C = R.chars?.classes?.[cls]; if (C) { const L = C.lods[Math.min(lod, C.lods.length - 1)]; add(cls.startsWith('orig:') ? `${cls.slice(5)} (original)` : `${cls} (L${C.lods.indexOf(L)})`, 1, L.count / 3, { cls }); } }
  if (T.fp?.arms) { const C = R.chars?.classes?.[T.fp.arms]; const A = (C?.fp?.state === 2 && C.fp) || C?.arms; if (A) add(`${T.fp.arms} first-person arms`, 1, A.count / 3, { arms: T.fp.arms }); }
  BF.labTally = {};
  tally.parts = [...parts.values()].sort((a, b) => b.tris - a.tris); tally.tris = tally.parts.reduce((a, p) => a + p.tris, 0);
  const now = performance.now(); if (now - tally.at < 250) return; tally.at = now;
  const el = card.querySelector('.onscreen'); if (!el) return;
  const inst = tally.parts.reduce((a, p) => a + p.n, 0);
  el.querySelector('.ost').textContent = `${fmt(Math.round(tally.tris))} triangles on screen · ${fmt(inst)} instance${inst === 1 ? '' : 's'} of ${tally.parts.length} mesh${tally.parts.length === 1 ? '' : 'es'}`;
  const tb = el.querySelector('tbody'); if (!tb || !el.querySelector('details').open) return;
  const hl = R.highlight ? JSON.stringify(R.highlight) : '';
  const html = tally.parts.map((p) => `<tr data-key="${esc(p.id)}" class="${p.id === hl ? 'hl' : ''}" title="mark it in the view (again: unmark)"><td>${esc(p.name)}</td><td>${p.n > 1 ? `×${p.n}` : ''}</td><td>${fmt(Math.round(p.tris))}</td></tr>`).join('');
  if (tb._html !== html) { tb.innerHTML = html; tb._html = html; }   // (only when it changed: a row replaced under the pointer loses its click)
}
function drawn() {
  const a = asset(); if (!a) return;
  const c = camPose(), dv = bar.querySelector('.distv'), lv = bar.querySelector('.lodv'), fv = bar.querySelector('.framev'), sc = bar.querySelector('.scrub');
  if (dv) dv.textContent = `${c.d < 10 ? c.d.toFixed(1) : round(c.d)} m`;
  const L = drawnLevels();
  const on = S.lod === 'orig' && origName(a), os = on && origState[on];
  if (lv && on && os !== 'ready') lv.innerHTML = os instanceof Error ? `<b style="color:${LOD_COL[2]}">the original didn't load</b> <span class="dim">(${esc(os.message)})</span> · L0 shown` : '<b>loading the original…</b> <span class="dim">L0 meanwhile</span>';
  else if (lv) lv.innerHTML = on ? `drawn at <b>Original</b> · ${fmt(Math.round(tally.tris))} tris` : `drawn at ${L.map((l) => (l == null ? '–' : `<b style="color:${LOD_COL[l]}">L${l}</b>`)).join(' ')} <span class="dim">(${esc(R.stepPreset || R.qualityName)} preset)</span> · ${fmt(Math.round(tally.tris))} tris`;
  if (fv) { const C = BF.chars.CHARS.clips[clipOf(a)]; fv.textContent = `frame ${frameNo()} / ${C.loop ? C.frames : C.frames - 1}`; if (S.play && sc) sc.value = round(S.u * 1000); }
  // the row's labels
  const want = S.lod === 'row' ? 3 : 0, E = extent(a);
  while (labels.children.length < want) el('div', {}, labels);
  while (labels.children.length > want) labels.lastChild.remove();
  [...labels.children].forEach((d, i) => {
    const src = soldiers[i] || vehs[i] || (meshes.length && { x: stage.x + (i - 1) * rowStep(E), y: stage.y, z: stage.z });
    const p = src && R.project(src.x, src.y + (E.hi[1] - E.lo[1]) + 0.25, src.z, proj);
    d.hidden = !p; if (!p) return;
    d.style.transform = `translate(${round(p.x)}px, ${round(p.y)}px) translate(-50%, -100%)`;
    const fb = BF.primitiveSoldiers && soldierish(a) ? fallbackTris(i, S.weapon) : null;   // (BF.primitiveSoldiers: the primitive soldier drawn)
    d.textContent = fb != null ? `L${i} · fallback ${fmt(fb)} tris` : `L${i}${a.tris ? ` · ${fmt(a.tris[i])} tris` : ''}`; d.style.color = LOD_COL[i];
  });
}

// The primitive soldier's triangles at a level, as writeSoldierMesh draws it (models.js): its meshes at that level
// (lm(): a mesh without one is drawn whole), the legs, boots and arms twice, and the held weapon (FAR never set there:
// the rifle's steel and the magazine's rounds only at full detail); the few primitive boxes and spheres left out.
function fallbackTris(lvl, weapon) {
  const part = new Map();
  for (const a of S.assets) for (const p of a.parts || []) part.set(p.name, p);
  const t = (n) => { const p = part.get(n); return p ? (p.tris[lvl] ?? p.tris[0]) : 0; };
  let n = ['head', 'scarf', 'helmet', 'torso', 'vest', 'hand_grip', 'hand_fore'].reduce((s, m) => s + t(m), 0)
    + 2 * ['thigh', 'shin', 'boot', 'uarm', 'farm'].reduce((s, m) => s + t(m), 0);
  if (weapon === 1) n += t('launcher') + t('launcher_gear');
  else if (weapon === 2) n += part.get('knife_blade').tris[0] + part.get('knife_grip').tris[0];
  else n += t('rifle') + t('rifle_poly') + t('mag') + (lvl === 0 ? t('rifle_steel') + t('mag_round') : 0);
  return n;
}

// ---------------- the camera's controls: drag to orbit, right-drag or shift-drag to raise / lower, wheel to zoom
let drag = null;
view.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, lift: e.button === 2 || e.shiftKey }; view.setPointerCapture(e.pointerId); });
view.addEventListener('pointermove', (e) => {
  if (!drag) return;
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.x = e.clientX; drag.y = e.clientY;
  if (drag.lift) S.cam.target[1] += dy * S.cam.dist * 0.002;
  else if (S.view === 'fp') { S.look.yaw -= dx * 0.004; S.look.pitch = max(-1.4, min(1.4, S.look.pitch - dy * 0.004)); return; }   // (first person: looking round, as the mouse does in the game)
  else if (S.view === 'eye') { S.cam.yaw -= dx * 0.006; return; }   // (walking round it, the eyes kept at their height)
  else { S.cam.yaw -= dx * 0.006; S.cam.pitch = max(-1.45, min(1.2, S.cam.pitch - dy * 0.005)); }
  if (S.view) { S.view = null; syncHash(); bar.querySelectorAll('[data-view].on').forEach((b) => b.classList.remove('on')); }
});
view.addEventListener('pointerup', () => { drag = null; });
view.addEventListener('contextmenu', (e) => e.preventDefault());
view.addEventListener('wheel', (e) => { e.preventDefault(); S.cam.dist = max(0.6, min(DIST_MAX, S.cam.dist * exp(e.deltaY * 0.0015))); syncDist(); }, { passive: false });
addEventListener('keydown', (e) => {   // (capture: the game's own input stops keys from going further)
  if (e.target.closest?.('textarea, input, select')) return;
  const a = asset(), C = a && BF.chars.CHARS.clips[clipOf(a)];
  // views as in Blender's numpad (1 front, 3 right, 7 top, with Ctrl the opposite side; 5 ortho, 9 iso), or v (the next
  // view), o (ortho), n (the note's view)
  const PAD = { Numpad1: e.ctrlKey ? 'back' : 'front', Numpad3: e.ctrlKey ? 'left' : 'right', Numpad7: 'top', Numpad9: 'iso' };
  if (PAD[e.code]) setView(PAD[e.code]);
  else if (e.code === 'Numpad5' || e.key === 'o') setOrtho(!S.ortho);
  else if (e.key === 'v') { const k = Object.keys(VIEWS); setView(k[(k.indexOf(S.view) + 1) % k.length]); }
  else if (e.key === 'n') noteView();
  else if (e.key === 'p') setView('fp');
  else if (e.key === 'e') setView('eye');
  else if (e.key === ' ' && a?.kind === 'fx') { fxGo(a); e.preventDefault(); }   // (an effect: fired, or a laid one started and stopped)
  else if (e.key === ' ' && C) { S.play = !S.play; drawBar(); e.preventDefault(); }
  else if ((e.key === ',' || e.key === '.') && C) bar.querySelector(e.key === ',' ? '.prev' : '.next')?.click();
  else if (e.key === 'f') fit();
  else if (/^[0-2]$/.test(e.key)) setLod(+e.key);
  else if (e.key === '3' && origName(a)) setLod('orig');
  else if (e.key === 'a') setLod('auto');
  else if (e.key === 'r') setLod('row');
  else if (e.key === 'x') { S.hitboxes = !S.hitboxes; try { localStorage.setItem('gl.lab.hitboxes', S.hitboxes ? '1' : '0'); } catch { /* no storage */ } drawBar(); }
  else if (e.key === 'h') document.body.classList.toggle('ml-bare');   // the panels out of the way
  else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    const shown = [...list.querySelectorAll('.ml-item')], i = shown.findIndex((b) => b.classList.contains('on'));
    shown[max(0, min(shown.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))]?.click(); e.preventDefault();
  } else return;
  e.stopPropagation();
}, true);

drawTabs();
const startHash = location.hash, first = decodeURIComponent(startHash.slice(1)).split('/')[0];
pick(S.assets.some((a) => a.id === first) ? first : S.assets.find((a) => a.kind === 'char')?.id || S.assets[0].id);
if (startHash.includes('/')) { history.replaceState(null, '', startHash); applyHash(); }   // (pick wrote the address over: its view back)
addEventListener('hashchange', applyHash);   // (#weapon:pistol/right typed or set: no reload)
applyToggles();
window.LAB = S;   // (for the console)

// ---------------- rebuilt meshes, swapped in as they land (npm run model -- build ...: the server sees the model files
// change and says which meshes did; their packs are fetched again and the game installs them as it does the packs at
// load, BF.installMeshes; the catalogue - triangles, checks - is asked for again)
const toast = el('div', { id: 'ml-toast', hidden: true }, document.body);
let modelV = (await (await fetch('/lab/api/models', { cache: 'no-store' })).json()).v, toastT = 0;
async function swapMeshes(names) {
  const man = await (await fetch('/models/models.json', { cache: 'no-store' })).json(), packs = man.packs || [{ file: 'models.bin' }];
  const want = names.filter((n) => man.meshes[n]), bins = {};
  for (const p of new Set(want.map((n) => man.meshes[n].p ?? 0))) bins[p] = await (await fetch(`/models/${packs[p].file}`, { cache: 'no-store' })).arrayBuffer();
  const meshes = {};
  for (const n of want) { const m = man.meshes[n], bin = bins[m.p ?? 0]; meshes[n] = { verts: new Float32Array(bin, m.vo, m.vc * (m.s || 7)), idx: new Uint16Array(bin, m.io, m.ic), min: m.min, max: m.max, ...(m.s ? { floats: m.s, sheet: m.sheet } : {}) }; }
  await BF.installMeshes(meshes);
  const c = await (await fetch('/lab/api/catalogue', { cache: 'no-store' })).json();
  S.assets = withMocap(c.assets); drawTabs(); drawList(); drawCard();
  const bases = [...new Set(want.map((n) => n.replace(/_l[12]$/, '')))];
  toast.textContent = `rebuilt: ${bases.slice(0, 6).join(', ')}${bases.length > 6 ? ` and ${bases.length - 6} more` : ''}`; toast.hidden = false;
  clearTimeout(toastT); toastT = setTimeout(() => { toast.hidden = true; }, 4000);
}
(async function pollModels() {
  try {
    const r = await (await fetch(`/lab/api/models?v=${modelV}`, { cache: 'no-store' })).json();
    if (r.v !== modelV) { if (r.changed.length) await swapMeshes(r.changed); modelV = r.v; }
  } catch (e) { console.warn('model lab: rebuilt meshes', e?.message || e); }
  setTimeout(pollModels, 1000);
})();

// the map last picked, if the lab didn't start on it
{ let want = null; try { want = localStorage.getItem('gl.lab.map'); } catch { /* no storage */ }
  if (want && labMaps.maps.some((m) => String(m.key) === want)) pickMap(want); }
labReady = true;
// the reel (?reel=all, or scene ids): fixed scenes of soldiers in motion at a fixed step, recorded and measured (reel.js)
{ const q = new URLSearchParams(location.search).get('reel');
  if (q) {
    const { runReel } = await import('/lab/reel.js');
    await until(() => BF.chars.CHARS && Object.keys(BF.rigs).length >= 0 && BF.map);
    runReel(q, { S, R, BF, useMap() { S.stage = 'map'; stage = stageFor(BF.map); stageHash = BF.map.hash; applyToggles(); return stage; }, done() { applyToggles(); fit(); } });
  } }
