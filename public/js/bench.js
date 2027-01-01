// Rendering benchmark (dev): BF.bench() in the console, once deployed. It renders a fixed set of camera views picked
// from the map (a town, a furnished room, open fields, deep forest, a high overview) at fixed render sizes and times
// whole frames: from the start of render() until a pixel of the final image can be read back, which waits for every
// GPU pass of the frame. (The per-pass GPU timer and the 1x1 sync probe both under-report on ANGLE/Metal, where a
// readback only waits for the work it depends on.)
//
// What each pass costs is measured by switching it off (renderer.skip) and timing the frame again: cost = full
// frame - frame without it. The configurations take turns frame by frame (see measure) after `warm` frames, each
// recording `frames`; the figure is the mean of the middle 80%. Pass costs are taken at the first size only; the other sizes just time the full frame,
// which shows how much of the frame is paying for pixels (a fragment-bound frame gets ~4x cheaper at a quarter of
// the pixels; one bound by geometry or draw calls hardly changes).
//
//   await BF.bench()                                   // all views; pass costs at 1920x1080, totals at 960x540 too
//   await BF.bench({ views: ['town'], sizes: [[1920, 1080]], passes: ['terrain', 'static'] })
//
// Absolute frame times are not the cost at full speed: the frame rate is capped by the display, so the GPU only
// clocks up as far as the load needs, and a light frame is timed at a low clock. (Timed in blocks, a frame with the
// whole scene off took 8.4 ms at 1080p; interleaved with full frames, 5.2 ms.) The round-robin keeps every
// configuration under the same load, so the differences - the pass costs - are fair; the totals are upper bounds.
//
// `cpu` is the JS side of render() (culling, uploads, draw calls) up to the final readback; frame - cpu is roughly
// the GPU time the frame waits for.
//
// Run with no bots and fixed weather and time of day (the gridline-models launch config), the pane in view.

// clouds = refreshing a band of the cloud dome (the sky still reads the last one). post = bloom and light shafts. The final composite (tone map, sharpen, screen effects) can't be switched off - the
// readback waits on it, and without it the frame would look free - so it is drawn a second time instead
// ('composite2', reported as `composite`: the extra time is its cost). Also switchable, not run by default:
// 'grassNear' (the dense near layer alone), 'viewmodel', 'terrainShade' (terrain drawn with a trivial shader:
// what its pixel shading costs) and 'terrainWetSwap' (switch puddles on/off for the active terrain quality), 'terrainLiteSwap' and
// 'compositeLiteSwap' (switch between full and lite at the same resolution), 'lights' (no point or spot
// lights), 'lightGridOff' (every pixel visits every light: the light grid's saving, as a negative cost) and
// 'cellOrder' (the building cells in map order instead of nearest first: likewise), 'noPrepass' (no depth pre-pass
// for the buildings: likewise), 'interiors' (furniture in whole houses drawn from any distance: likewise), 'behindLand' (buildings and trees wholly behind the hills drawn: likewise), 'smallCull' (static boxes and props drawn however few pixels they cover - renderer SMALL_PX: likewise), 'propLod' / 'bagBoxes' (props at full detail, sandbags as bags at any distance), 'shadowSlide' (the still things' shadow map drawn whole whenever anything of it changes: in play, not with the benchmark's still camera), 'waterTiles' (the whole water plane, not just its tiles that can show water), 'treeLodRing' (trees' near mesh by the old distance ring, not by size on screen within a budget), 'farTrees' (the low-card trees left out, main and shadow passes: what impostors could save at most), 'partFull' (the soft particles at full size, not the half-size path), 'terrainLamps' (all the ground in the terrain variant with the lamps, not just what a lamp reaches) and 'staticShade' (the buildings drawn with a trivial shader: what their pixel shading
// costs).
export const BENCH_PASSES = ['shadow', 'terrain', 'skirt', 'static', 'props', 'dynamic', 'chars', 'foliage', 'grass', 'ao', 'clouds', 'sky', 'water', 'reflect', 'beams', 'particles', 'rain', 'post', 'composite2'];

// Tests of how a pass is drawn rather than passes (cost = what the change saves): terrainShade / staticShade (the same
// triangles, a trivial shader), and for the soldiers charsShade (skinned the same, not shaded), charsLow (all at the
// lowest LOD), charsCull (back faces culled) and bonesOnce (the bone texture not uploaded again). Kept apart from the
// passes in sums and lists (row.split, row.soldiers).
export const SUB_TESTS = ['terrainShade', 'staticShade', 'charsShade', 'charsLow', 'charsCull', 'bonesOnce', 'foliagePre', 'smoothGround', 'boxCorner', 'recast'];   // boxCorner: boxes drawn by all six faces (minus its cost: what drawing three saves); recast: the still things' shadow map drawn again every frame (minus its cost: what one such redraw takes); foliagePre: the trees drawn without their depth pre-pass (its cost: what the pre-pass saves); smoothGround: the coarse ground all the way in (its cost: what the smooth patch round the camera adds, where the step has it on)
export const SOLDIER_TESTS = ['charsShade', 'charsLow', 'charsCull', 'bonesOnce'];
// 'recull' (row.moving): the buildings, sandbags and props culled and uploaded again every frame, as when the camera
// moves; a frozen benchmark camera otherwise keeps them as they were, so play paid for something the frames here didn't

// ---------------- the device tests' own views ----------------------------------------------------------------------
// The tests run on a device from the address (main.js: ?shottest, ?blasttest, ?passtest, ?frametest, ?phonetest, ?tracetest) each
// stand the camera in a view worked out from the map alone, so a test draws the same scene wherever the tester stood
// and whatever the fight has done (with the battle held still and a clear noon: stageTest in main.js). `meadow`: where
// the grass stands thickest, looking across trees to houses 50-170 m off (the pass, shot and frame tests: in an HQ's
// bare yard the grass had cost nothing); `houses`: 19 m out from a kept-up house's wall, looking at it, a blast's
// point 4 m out from the wall - the biggest houses near a flag first (the blast test takes the first standing whole).
// `cover` is shared/grass.js's grassCover (imported by the caller: not in the page's own module graph); it's asked of
// the map without its craters, so the choice doesn't follow what's been fought over.
export function testViews(map, cover) {
  const ground = (x, z) => Math.max(map.heightAt(x, z), 0), TAU = Math.PI * 2, BINS = 16, BIN = TAU / BINS;
  const aim = (pos, tx, ty, tz) => { const dx = tx - pos[0], dy = ty - pos[1], dz = tz - pos[2]; return { pos, yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)) }; };
  const binOf = (dx, dz) => Math.floor((((Math.atan2(-dx, -dz) % TAU) + TAU) % TAU) / BIN) % BINS;
  const world = (b, x, z) => { const f = b.fr === undefined ? null : map.frames[b.fr]; return f ? [f.ox + f.c * x - f.s * z, f.oz + f.s * x + f.c * z] : [x, z]; };
  const kept = map.buildings.filter((b) => b.cond !== 2 && !b.look?.annex);
  const centres = kept.map((b) => world(b, (b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2));
  const sites = [...map.flags, ...map.hqs], lim = map.playBound - 30;
  // (cover asked of a copy without craters, trees or roads - each of those it scans whole, a call at a time: those
  // are checked here from a grid of the trees and the road distance)
  const bare = Object.create(map); bare.craters = []; bare.trees = []; bare.roads = [];
  const CELL = 20, cells = new Map(), key = (i, j) => i * 4096 + j;
  for (const t of map.trees) { const k = key(Math.floor(t.x / CELL), Math.floor(t.z / CELL)); let a = cells.get(k); if (!a) cells.set(k, (a = [])); a.push(t); }
  const near = (x, z, r, fn) => {
    for (let i = Math.floor((x - r) / CELL); i <= Math.floor((x + r) / CELL); i++) for (let j = Math.floor((z - r) / CELL); j <= Math.floor((z + r) / CELL); j++) for (const t of cells.get(key(i, j)) || []) fn(t);
  };
  // the meadow: grid points scored by their grass (the middle and four points 3 m round it; none on a road or under a
  // tree), then, best grass first, each way they could look by the houses (50-170 m) and trees (15-120 m) within ~34
  // degrees of it, none of those trees within 10 m dead ahead (it would fill the view)
  const pts = [];
  for (let x = -lim; x <= lim; x += 10) for (let z = -lim; z <= lim; z += 10) {
    if (sites.some((s) => Math.hypot(s.x - x, s.z - z) < 40) || (map.roadDist && map.roadDist(x, z) < 6)) continue;
    let shade = false; near(x, z, 6, (t) => { if (Math.hypot(t.x - x, t.z - z) < Math.max(4, t.r || 0)) shade = true; });
    if (shade) continue;
    const k = (cover(bare, x, z) + cover(bare, x + 3, z) + cover(bare, x - 3, z) + cover(bare, x, z + 3) + cover(bare, x, z - 3)) / 5;
    if (k >= 0.02) pts.push([k, x, z]);
  }
  pts.sort((p, q) => q[0] - p[0] || p[1] - q[1] || p[2] - q[2]);
  let meadow = null, best = 0;
  for (const [k, x, z] of pts) {
    if (k <= best) break;   // (a way's score is its grass times at most 1)
    const hb = new Array(BINS).fill(0), tb = new Array(BINS).fill(0), close = new Array(BINS).fill(false);
    for (const [cx, cz] of centres) { const d = Math.hypot(cx - x, cz - z); if (d > 50 && d < 170) hb[binOf(cx - x, cz - z)]++; }
    near(x, z, 120, (t) => {
      const dx = t.x - x, dz = t.z - z, d = Math.hypot(dx, dz); if (d > 120) return;
      const i = binOf(dx, dz);
      if (d < 10) close[i] = true; else if (d > 15) tb[i]++;
    });
    for (let h = 0; h < BINS; h++) {
      if (close[h]) continue;
      const n = hb[(h + BINS - 1) % BINS] + hb[h] + hb[(h + 1) % BINS], t = tb[(h + BINS - 1) % BINS] + tb[h] + tb[(h + 1) % BINS];
      if (n < 2) continue;
      const sc = k * (0.4 + 0.6 * Math.min(n, 6) / 6) * (0.3 + 0.7 * Math.min(t, 30) / 30);
      if (sc > best) { best = sc; meadow = { pos: [x, ground(x, z) + 1.6, z], yaw: (h + 0.5) * BIN, pitch: -0.07, grass: Math.round(k * 100) / 100, houses: n, trees: t }; }
    }
  }
  if (!meadow) { const f = benchViews(map).find((v) => v.name === 'field'); meadow = f ? { ...f.cam, grass: 0 } : { pos: [0, ground(0, 0) + 1.6, 0], yaw: 0, pitch: -0.07, grass: 0 }; }
  // the houses: each side of a kept-up house that isn't turned, its blast's point 4 m out from the wall's middle and
  // the camera 15 m further out, both on dry ground within the combat area at about the house's floor, nothing built
  // and no tree trunk on the way between them
  const houses = [], lim2 = map.playBound - 8;
  const clearOf = (b, x, z) => {
    for (const o of map.buildings) { if (o === b || o.fr !== undefined) continue; if (x > o.x0 - 1 && x < o.x1 + 1 && z > o.z0 - 1 && z < o.z1 + 1) return false; }
    let free = true; near(x, z, 2, (t) => { if (Math.abs(t.x - x) < 2 && Math.abs(t.z - z) < 2) free = false; });
    return free;
  };
  for (const b of kept) {
    if (b.fr !== undefined) continue;
    const cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2, hw = (b.x1 - b.x0) / 2, hd = (b.z1 - b.z0) / 2;
    for (const [nx, nz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const wx = cx + nx * hw, wz = cz + nz * hd, bx = wx + nx * 4, bz = wz + nz * 4, px = wx + nx * 19, pz = wz + nz * 19;
      if (Math.max(Math.abs(px), Math.abs(pz), Math.abs(bx), Math.abs(bz)) > lim2) continue;
      const hb = map.heightAt(bx, bz), hp = map.heightAt(px, pz);
      if (hb < 0.8 || hp < 0.8 || Math.abs(hb - b.y0) > 2 || Math.abs(hp - hb) > 3.5) continue;
      let ok = true;
      for (let u = 0; u <= 15 && ok; u += 1.5) ok = clearOf(b, bx + nx * u, bz + nz * u);
      if (!ok) continue;
      const dFlag = Math.min(...map.flags.map((f) => Math.hypot(f.x - cx, f.z - cz)));   // (among the flags' houses: a summit lodge's view takes in a whole valley)
      const score = (b.x1 - b.x0) * (b.z1 - b.z0) * (b.storeys || 1) * (b.cond === 0 ? 1.2 : 1) / (1 + dFlag / 60);
      houses.push({ b: b.id, score, blast: [bx, bz], cam: aim([px, hp + 1.7, pz], bx, hb + 2.2, bz) });
    }
  }
  houses.sort((p, q) => q.score - p.score || p.b - q.b);
  return { meadow, houses: houses.slice(0, 16) };
}

export function benchViews(map) {
  const ground = (x, z) => Math.max(map.heightAt(x, z), 0);
  const aim = (pos, tx, ty, tz) => { const dx = tx - pos[0], dy = ty - pos[1], dz = tz - pos[2]; return { pos, yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)) }; };
  const views = [];
  // town: from beside the flag with the most houses round it, looking at the middle of them
  const centre = (b) => [(b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2];
  let best = null, bestN = -1;
  for (const f of map.flags) {
    const near = map.buildings.filter((b) => { const [x, z] = centre(b); return Math.hypot(x - f.x, z - f.z) < 32; });
    if (near.length > bestN) { bestN = near.length; best = { f, near }; }
  }
  if (best && best.near.length) {
    const { f, near } = best, cx = near.reduce((a, b) => a + centre(b)[0], 0) / near.length, cz = near.reduce((a, b) => a + centre(b)[1], 0) / near.length;
    const dx = cx - f.x, dz = cz - f.z, l = Math.hypot(dx, dz) || 1, px = f.x - (dx / l) * 4, pz = f.z - (dz / l) * 4;
    views.push({ name: 'town', cam: aim([px, ground(px, pz) + 1.7, pz], cx, f.y + 2.5, cz) });
  }
  // indoor: the biggest ground-floor room of a kept-up house, from one corner across to the other
  const rooms = [];
  for (const b of map.buildings) if (b.cond !== 2) for (const r of b.rooms || []) if (r.floor === 0) rooms.push([b, r]);
  rooms.sort((p, q) => (q[1].x1 - q[1].x0) * (q[1].z1 - q[1].z0) - (p[1].x1 - p[1].x0) * (p[1].z1 - p[1].z0));
  if (rooms.length) {
    const [b, r] = rooms[0], y = b.y0 + 1.7;
    views.push({ name: 'indoor', cam: aim([r.x0 + 0.5, y, r.z0 + 0.5], r.x1 - 0.5, y - 0.6, r.z1 - 0.5) });
  }
  // field and forest: grid samples scored by the trees within reach, away from the towns
  const sites = [...map.flags, ...map.hqs];
  let open = null, openN = 1e9, dense = null, denseN = -1;
  for (let x = -160; x <= 160; x += 16) for (let z = -160; z <= 160; z += 16) {
    if (map.heightAt(x, z) < 1 || sites.some((s) => Math.hypot(s.x - x, s.z - z) < 45)) continue;
    let n40 = 0, n15 = 0;
    for (const t of map.trees) { const d = Math.hypot(t.x - x, t.z - z); if (d < 40) n40++; if (d < 15) n15++; }
    if (n40 < openN) { openN = n40; open = [x, z]; }
    if (n15 > denseN) { denseN = n15; dense = [x, z]; }
  }
  if (open) { const [x, z] = open; views.push({ name: 'field', cam: aim([x, ground(x, z) + 1.7, z], 0, ground(0, 0) + 1.7, 0) }); }
  if (dense) { const [x, z] = dense; views.push({ name: 'forest', cam: aim([x, ground(x, z) + 1.7, z], x + 50, ground(x, z) + 1.7, z + 10) }); }
  // overview: high above the battlefield edge, looking across it
  views.push({ name: 'high', cam: aim([0, 95, 190], 0, 0, 0) });
  // edge: behind the first HQ, at the combat area's line, looking out over the land beyond it (shared/skirt.js; 'skirt'
  // in the passes is that ring of ground)
  { const h = map.hqs[0], ax = Math.abs(h.x) >= Math.abs(h.z), sg = Math.sign(ax ? h.x : h.z) || 1, pb = map.playBound - 6;
    const x = ax ? sg * pb : h.x, z = ax ? h.z : sg * pb, tx = ax ? sg * (pb + 200) : h.x, tz = ax ? h.z : sg * (pb + 200);
    views.push({ name: 'edge', cam: aim([x, ground(x, z) + 1.7, z], tx, ground(x, z) + 1.2, tz) }); }
  return views;
}

// Back to back (opts.repeat, the title's Benchmark): each sample is the same frame drawn `repeat` times in a row and
// waited for once, the time divided by it. Waiting for every frame leaves the GPU idle between them, and a phone's
// GPU clocks down when it idles: on an iPhone that made a frame after a nearly empty one 12-20 ms dearer and the
// per-pass costs add up to twice the frame. Play doesn't wait, so this is nearer what it gets. Under a configuration
// round-robin the switch between configurations still comes between samples, never inside one.

// trimmed mean (the middle 80%): steady against hitches, fair to work done every other frame
const mean80 = (a) => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y), k = Math.floor(s.length * 0.1), m = s.slice(k, s.length - k); return m.reduce((x, y) => x + y, 0) / m.length; };
const r2 = (v) => Math.round(v * 100) / 100;

// The floor (BF.bench({ floor: true }), the full Benchmark): a frame with every pass switched off - what is left is
// the frame's own setup, clears, the composite to the canvas, the JS side and the browser handing the frame to the GPU
// (on Safari, WebKit's GPU process translating it to Metal) and the wait for it - then each fixed-size pass alone on top
// of that: the shadow map and the cloud dome don't get cheaper at a smaller render size.
const FLOOR_OFF = Object.fromEntries([...BENCH_PASSES.filter((p) => p !== 'composite2'), 'viewmodel', 'grassNear', 'lights'].map((p) => [p, true]));
export const FLOOR_CONFIGS = { all: FLOOR_OFF, shadow: { ...FLOOR_OFF, shadow: false }, clouds: { ...FLOOR_OFF, clouds: false } };

export async function runBench({ G, map, renderer, done }, opts = {}) {
  await renderer.everyGround?.();
  if (G.benchHook) throw new Error('a benchmark is already running');
  const sizes = opts.sizes || [[1920, 1080], [960, 540]], frames = opts.frames || 40, warm = opts.warm || 15;
  const passes = opts.passes || BENCH_PASSES;
  const all = benchViews(map), views = opts.views ? all.filter((v) => opts.views.includes(v.name)) : all;
  if (!G.inGame && !opts.title) throw new Error('deploy first: the benchmark renders the in-game view');   // (title: the title screen's live view, run from its Benchmark button)
  const BF = window.BF, saved = { cam: BF.camOverride, size: renderer.benchSize };
  // Round-robin: frame i renders configuration i % n (0 = everything on, k = pass k off), so slow drift (clocks,
  // heat, the display) lands on every configuration alike instead of on whichever block ran at the time. The cycle
  // length is kept odd so work done every other frame (shadows) is spread over all of them too.
  const measure = (configs) => new Promise((resolve, reject) => {
    const n = configs.length + (configs.length % 2 ? 0 : 1), samples = configs.map(() => []), cpu = [];
    let i = -warm, last = null;
    renderer.skip = {};
    G.benchHook = (ms) => {
      if (opts.signal?.aborted) { G.benchHook = null; renderer.skip = {}; return reject(new Error('cancelled')); }
      if (i >= 0 && last !== null && last < configs.length) samples[last].push(ms);
      if (i >= 0 && last === 0) cpu.push(renderer.benchCpuMs);
      if (last === 0) counts = { draws: renderer.stats.draws, tris: renderer.stats.tris };   // as drawn with everything on
      const k = i >= 0 ? i % n : 0;
      last = i >= 0 ? k : null;
      const c = k < configs.length ? configs[k] : null;
      renderer.skip = !c ? {} : typeof c === 'string' ? { [c]: true } : c;   // (a config: one pass's name, or a whole skip set)
      if (++i >= n * frames) { G.benchHook = null; renderer.skip = {}; resolve({ t: samples.map((x) => mean80(x)), cpu: mean80(cpu) }); }
    };
  });
  let counts = { draws: 0, tris: 0 };
  const rows = [];
  renderer.benchSync = true; renderer.skip = {}; renderer.benchRepeat = opts.repeat || 1;
  const frozeWas = G.benchFreeze; G.benchFreeze = opts.freeze ?? true;   // the battle held still (main.js): every configuration sees one scene
  try {
    for (const [si, [w, h]] of sizes.entries()) {
      renderer.benchSize = [w, h];
      for (const v of views) {
        BF.camOverride = v.cam;
        opts.start?.({ view: v.name, size: `${w}x${h}` });   // (progress reports a view once it's done: start names the one on screen)
        const timed = si === 0 || opts.allSizes;   // (allSizes: each pass's cost at every size: what doesn't shrink with it is fixed)
        const configs = timed ? [null, ...passes] : [null];
        const { t, cpu } = await measure(configs);
        const row = { view: v.name, size: `${w}x${h}`, frame: r2(t[0]), cpu: r2(cpu), draws: counts.draws, ktris: Math.round(counts.tris / 1000), cost: {} };
        passes.forEach((p, k) => {
          if (!timed) return;
          if (p === 'composite2') row.cost.composite = r2(t[k + 1] - t[0]);
          else if (p === 'recull') row.moving = r2(t[k + 1] - t[0]);   // what a moving camera adds: the static cull and its uploads every frame
          else row.cost[p] = r2(t[0] - t[k + 1]);
        });
        // geometry vs shading (the full Benchmark): 'terrainShade' / 'staticShade' draw the same triangles with a trivial
        // shader, so their cost is the pixel shading and the rest of the pass's cost is the triangles themselves (for
        // the buildings that rest includes the depth pre-pass and sandbags, which the trivial draw leaves out)
        if (timed) for (const [p, sh] of [['terrain', 'terrainShade'], ['static', 'staticShade']]) {
          if (row.cost[p] !== undefined && row.cost[sh] !== undefined) (row.split ||= {})[p] = { shading: row.cost[sh], geometry: r2(row.cost[p] - row.cost[sh]) };
        }
        if (timed && SOLDIER_TESTS.some((k) => row.cost[k] !== undefined)) {   // the soldiers: what each change saves of their pass
          row.soldiers = { pass: row.cost.chars ?? null, ...Object.fromEntries(SOLDIER_TESTS.filter((k) => row.cost[k] !== undefined).map((k) => [k, row.cost[k]])) };
        }
        if (opts.floor) {   // the frame with (nearly) nothing drawn, and what a fixed-size pass adds on top of it
          // Each in a block of its own, after the round-robin: interleaved, the full frame right after a nearly empty
          // one came out 12-20 ms dearer on an iPhone (its GPU clocking down over the empty frame, or work held back
          // catching up), which inflated every pass's cost.
          const f = [];
          for (const [k, c] of Object.entries(FLOOR_CONFIGS)) f.push([k, (await measure([c])).t[0]]);
          const all = f[0][1];
          row.floor = { all: r2(all), ...Object.fromEntries(f.slice(1).map(([k, ms]) => [k, r2(ms - all)])) };
        }
        rows.push(row);
        opts.progress?.(row);
      }
    }
  } finally {
    G.benchHook = null; BF.camOverride = saved.cam; renderer.benchSize = saved.size; renderer.benchSync = false; renderer.skip = {}; renderer.benchRepeat = 1; G.benchFreeze = frozeWas;
    done?.();
  }
  const [w0, h0] = sizes[0];
  console.log(`BF.bench: frame ms (render() to final pixel), pass cost = frame - frame without that pass, at ${w0}x${h0}`);
  console.table(Object.fromEntries(rows.filter((r) => r.size === `${w0}x${h0}`).map((r) => [r.view, { frame: r.frame, cpu: r.cpu, ...r.cost, draws: r.draws, ktris: r.ktris }])));
  if (sizes.length > 1) console.table(Object.fromEntries(views.map((v) => [v.name, Object.fromEntries(rows.filter((r) => r.view === v.name).flatMap((r) => [[r.size, r.frame], [r.size + ' cpu', r.cpu]]))])));
  return rows;
}

// GPU step costs (the quality governor's steps, quality-steps.js): BF.benchSteps() puts each step in turn - at the
// device's own render size for it, not a fixed one - and times frames as above, from one view. A step that costs as
// much as the one above it (or more) buys nothing for what it takes away: those are listed, with the steps sorted by
// measured cost (stably, so equal ones keep their order), which is the order this device would want. Steps that
// reallocate are given their warm-up frames like any other. opts.fit times each step a second time with the targets
// allocated at its own size (row.fit), beside the usual allocation at the top step's size (row.frame).
export async function runStepBench({ G, map, renderer, steps, apply, done }, opts = {}) {
  await renderer.everyGround?.();
  if (G.benchHook) throw new Error('a benchmark is already running');
  const frames = opts.frames || 30, warm = opts.warm || 20;
  if (!G.inGame && !opts.title) throw new Error('deploy first: the benchmark renders the in-game view');   // (title: the title screen's live view, run from its Benchmark button)
  const BF = window.BF, saved = { cam: BF.camOverride }, all = benchViews(map), view = all.find((v) => v.name === (opts.view || 'town')) || all[0];
  const time = () => new Promise((resolve, reject) => { const t = []; let i = -warm; G.benchHook = (ms) => { if (opts.signal?.aborted) { G.benchHook = null; return reject(new Error('cancelled')); } if (i++ >= 0) t.push(ms); if (t.length >= frames) { G.benchHook = null; resolve(mean80(t)); } }; });
  const rows = [];
  renderer.benchSync = true; BF.camOverride = view.cam; renderer.benchRepeat = opts.repeat || 1;
  const frozeWas = G.benchFreeze; G.benchFreeze = opts.freeze ?? true;
  try {
    for (const [i, st] of steps.entries()) {
      opts.start?.({ step: i, def: st.join(' ') });
      apply(st);
      const ms = await time(), row = { step: i, def: st.join(' '), size: `${renderer.w}x${renderer.h}`, alloc: `${renderer.W}x${renderer.H}`, frame: r2(ms) };
      // fit: the same step again with the targets and canvas allocated at its own size, not the top step's (what
      // rendering into a corner of bigger targets costs: on a tiled GPU every pass may load and store them whole)
      if (opts.fit && (renderer.W !== renderer.w || renderer.H !== renderer.h)) { apply(st, true); row.fit = r2(await time()); row.fitAlloc = `${renderer.W}x${renderer.H}`; }
      rows.push(row);
      opts.progress?.(row);
    }
  } finally { G.benchHook = null; BF.camOverride = saved.cam; renderer.benchSync = false; renderer.benchRepeat = 1; G.benchFreeze = frozeWas; done?.(); }
  const flat = rows.filter((r, i) => i > 0 && r.frame >= rows[i - 1].frame * 0.98).map((r) => r.step);
  const order = [...rows].sort((a, b) => b.frame - a.frame || a.step - b.step).map((r) => r.step);
  console.log(`BF.benchSteps (${view.name}): frame ms per GPU step, best first; steps no cheaper than the one above: ${flat.join(', ') || 'none'}`);
  console.table(Object.fromEntries(rows.map((r) => [r.step, { def: r.def, size: r.size, alloc: r.alloc, frame: r.frame, ...(r.fit !== undefined ? { fit: r.fit } : {}) }])));
  return { rows, flat, order };
}

// A performance report from the player's own machine (BF.report(), once deployed; stand still where it runs slow, the
// pane in view): what the machine is, what the governor chose and why, the CPU per stage as played, and frames timed
// from this view - as the governor has it, then at the high preset and 1920x1080 for a clear noon and a night storm
// (BF.env), each with every pass switched off in turn - so two machines, or two weathers, can be compared pass by
// pass. Two entries are optimisations switched off rather than passes: lightGridOff (every pixel visits every light)
// and cellOrder (the building cells in map order, not nearest first) - negative costs, what each saves here.
// Takes about a minute; returns the report and copies it as JSON to the clipboard where the page may.
export const REPORT_PASSES = ['lights', 'lightGridOff', 'cellOrder', 'shadow', 'terrain', 'skirt', 'static', 'props', 'vehicles', 'chars', 'decals', 'foliage', 'grass', 'particles', 'rain', 'water', 'sky', 'clouds', 'post'];
export const REPORT_ENVS = { day: { time: 12, rain: 0, cloud: 0.2, wet: 0 }, nightStorm: { time: 23, rain: 1, cloud: 1, wet: 1 } };

// frames timed at the view as it is: one row per environment, the frame and each pass's cost (round-robin as above)
// blocks: each configuration in a block of its own (its own warm-up, then its samples), the full frame before the rest and
// again after them - not round-robin: interleaved frame by frame on an iPhone, every pass came out at 2-3 ms, passes that
// were off too (the grass at the low preset), as a frame after a different one costs more there whatever it draws (the
// floor tests found the same: FLOOR_CONFIGS)
// blocks 'paired': each pass's block beside one with everything on, which first alternating, over `rounds`; its cost the
// median of those pairs' differences - a block's drift (a laptop's GPU changing its clock between blocks, ±8 ms at
// 1344x722 on an Intel laptop) lands on both halves of a pair alike
export function measureHere({ G, renderer, setEnv }, envs, passes, frames, warm, blocks = false, rounds = 3) {
  const run = async (env) => {
    setEnv(env);
    const configs = [null, ...passes], n = configs.length + (configs.length % 2 ? 0 : 1), samples = configs.map(() => []), cpu = [];
    if (blocks === 'paired') {
      const block = (k) => new Promise((resolve) => {
        let i = -warm; const got = [];
        renderer.skip = configs[k] ? { [configs[k]]: true } : {};
        G.benchHook = (ms) => {
          if (i >= 0) { got.push(ms); if (k === 0) cpu.push(renderer.benchCpuMs); }
          if (++i >= frames) { G.benchHook = null; resolve(mean80(got)); }
        };
      });
      const diffs = passes.map(() => []), base = [];
      for (let r = 0; r < rounds; r++) for (let j = 0; j < passes.length; j++) {
        const t = {};
        for (const k of (r + j) % 2 ? [j + 1, 0] : [0, j + 1]) t[k] = await block(k);
        diffs[j].push(t[0] - t[j + 1]); base.push(t[0]);
      }
      renderer.skip = {};
      const med = (a) => { const b = a.slice().sort((x, y) => x - y); return b.length % 2 ? b[b.length >> 1] : (b[b.length / 2 - 1] + b[b.length / 2]) / 2; };
      const row = { frame: r2(med(base)), cpu: r2(mean80(cpu)), size: `${renderer.w}x${renderer.h}`, lights: renderer.numLights, cost: {}, spread: {} };
      passes.forEach((p, j) => { row.cost[p] = r2(med(diffs[j])); row.spread[p] = r2(Math.max(...diffs[j]) - Math.min(...diffs[j])); });   // (spread: how far its pairs disagreed - its own noise)
      return row;
    }
    if (blocks) {
      for (const k of [0, ...passes.map((_, j) => j + 1), 0]) {
        let i = -warm;
        renderer.skip = configs[k] ? { [configs[k]]: true } : {};
        await new Promise((resolve) => {
          G.benchHook = (ms) => {
            if (i >= 0) { samples[k].push(ms); if (k === 0) cpu.push(renderer.benchCpuMs); }
            if (++i >= frames) { G.benchHook = null; resolve(); }
          };
        });
      }
      renderer.skip = {};
    } else {
      let i = -warm, last = null;
      await new Promise((resolve) => {
        G.benchHook = (ms) => {
          if (i >= 0 && last !== null && last < configs.length) samples[last].push(ms);
          if (i >= 0 && last === 0) cpu.push(renderer.benchCpuMs);
          const k = i >= 0 ? i % n : 0;
          last = i >= 0 ? k : null;
          renderer.skip = configs[k] ? { [configs[k]]: true } : {};
          if (++i >= n * frames) { G.benchHook = null; resolve(); }
        };
      });
    }
    const t = samples.map(mean80), row = { frame: r2(t[0]), cpu: r2(mean80(cpu)), size: `${renderer.w}x${renderer.h}`, lights: renderer.numLights, cost: {} };
    passes.forEach((p, k) => { row.cost[p] = r2(t[0] - t[k + 1]); });
    return row;
  };
  return (async () => { const out = {}; for (const [name, env] of Object.entries(envs)) out[name] = await run(env); return out; })();
}

export async function runReport({ G, renderer, gov, cpuLevel, profile, setEnv, step, done }, opts = {}) {
  await renderer.everyGround?.();
  if (G.benchHook) throw new Error('a benchmark is already running');
  if (!G.inGame) throw new Error('deploy first: the report times the in-game view');
  const BF = window.BF, gl = renderer.gl, dbg = gl.getExtension('WEBGL_debug_renderer_info');
  const log = (s) => console.log(`BF.report: ${s}`);
  const report = {
    when: new Date().toISOString(),
    browser: navigator.userAgent,
    gpu: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
    cores: navigator.hardwareConcurrency, memory: navigator.deviceMemory,
    screen: { css: [innerWidth, innerHeight], dpr: devicePixelRatio, refreshMs: r2(gov?.pacer?.vsync || 0) },
    quality: BF.quality, governor: gov && { ...gov.state, log: gov.log.slice(-25) },
    render: { size: `${renderer.w}x${renderer.h}`, preset: renderer.qualityName, step: renderer.stepPreset, relief: renderer.relief || 0, terrainLite: !!renderer.q.terrainLite, cpu: cpuLevel(), msaa: renderer.q.msaa, shadow: renderer.q.shadow },
    env: { ...G.env }, lights: renderer.numLights,
  };
  log('CPU per stage as played (4 s)...');
  report.cpuAsPlayed = await profile(4);
  const c = renderer.cam, saved = { cam: BF.camOverride, size: renderer.benchSize };
  BF.camOverride = c && { pos: [...c.pos], yaw: c.yaw, pitch: c.pitch };
  renderer.benchSync = true; renderer.skip = {};
  try {
    log('frames as the governor has them...');
    report.asChosen = (await measureHere({ G, renderer, setEnv }, { current: null }, [], opts.frames || 30, 20)).current;
    log('high preset at 1920x1080, clear noon and night storm, pass by pass...');
    step();
    renderer.benchSize = [1920, 1080];
    report.high1080 = await measureHere({ G, renderer, setEnv }, REPORT_ENVS, REPORT_PASSES, opts.frames || 16, 30);
  } finally {
    G.benchHook = null; renderer.skip = {}; renderer.benchSync = false; renderer.benchSize = saved.size; BF.camOverride = saved.cam; setEnv(null);
    done?.();
  }
  const json = JSON.stringify(report);
  try { await navigator.clipboard.writeText(json); log('copied to the clipboard as JSON'); } catch { log('(could not copy: copy(JSON.stringify(r)) in the console)'); }
  console.table(Object.fromEntries(Object.entries(report.high1080).map(([k, r]) => [k, { frame: r.frame, cpu: r.cpu, lights: r.lights, ...r.cost }])));
  return report;
}

// BF.lightTest(): what the point and spot lights cost at this view, as it is now (a slow night on one machine):
// the frame with them all off ('lights'), with every light for every pixel ('lightGridOff', negative: what the grid
// saves), with spot lights not blocked by buildings ('lightOcc'), and the box-shaded passes off one by one
export const LIGHT_PASSES = ['lights', 'lightGridOff', 'lightOcc', 'spotCone', 'beams', 'static', 'dynamic', 'viewmodel'];
// the Benchmark's lamps phase (main.js runBenchSuite): the town view at a clear noon and a clear night, the lights'
// parts switched off one by one - the night's extra cost on one device (Intel on Direct3D: 3-6x the day's frame).
// flash: the player's flashlight from the camera as well (main.js G.benchFlash), a spot over the whole view - the lamps
// alone cost the ThinkPad next to nothing
const NIGHT = { time: 22.5, rain: 0, cloud: 0.2, wet: 0 };
export const LIGHT_ENVS = { day: { env: { time: 12, rain: 0, cloud: 0.2, wet: 0 } }, night: { env: NIGHT }, flashlight: { env: NIGHT, flash: true } };
export async function runLightTest({ G, renderer }, opts = {}) {
  if (G.benchHook) throw new Error('a benchmark is already running');
  const BF = window.BF, c = renderer.cam, saved = BF.camOverride;
  BF.camOverride = c && { pos: [...c.pos], yaw: c.yaw, pitch: c.pitch };
  renderer.benchSync = true; renderer.skip = {};
  try {
    const row = (await measureHere({ G, renderer, setEnv: () => {} }, { here: null }, LIGHT_PASSES, opts.frames || 20, 15)).here;
    return { night: Math.round((renderer.E?.night ?? 0) * 100) / 100, preset: renderer.qualityName, relief: renderer.relief || 0, ...row };
  } finally { G.benchHook = null; renderer.skip = {}; renderer.benchSync = false; BF.camOverride = saved; }
}

// A watch over time (BF.watch(), then play; BF.watch.stop() ends it): every `every` seconds a sample of the frame rate,
// the CPU per stage (3 s of BF.prof), the GPU per pass (the GPU timer, on while watching, where the browser has it;
// trustworthy on Windows, not on Macs, where ANGLE/Metal misreads it), the JS heap and what the world has gathered (particles, debris, decals,
// destroyed blocks, soldiers, vehicles), with the round and the governor's state. For a slowdown that builds over
// minutes: which of these grows with it. stop() copies the samples as JSON to the clipboard where the page may.
// where the camera is (to go and stand there): position, heading, the nearest flag and how far, indoors or not
function viewOf(G, renderer) {
  const c = renderer.cam, map = renderer.map;
  if (!c) return null;
  let near = null, nd = Infinity;
  for (const f of map?.flags || []) { const d = Math.hypot(f.x - c.pos[0], f.z - c.pos[2]); if (d < nd) { nd = d; near = f; } }
  return { x: Math.round(c.pos[0]), y: Math.round(c.pos[1]), z: Math.round(c.pos[2]), yaw: r2(c.yaw), pitch: r2(c.pitch),
    flag: near ? near.title || near.name : null, flagDist: near ? Math.round(nd) : null, indoor: !!G.indoor };
}
// one watch sample: `seconds` of BF.prof as played, with the GPU per pass (if the timer is on), heap, world and state
// (also what telemetry.js sends)
export async function watchSample({ G, renderer, gov, fx, profile, quality }, seconds = 3) {
  renderer.gpu.take?.();   // (the per-frame sums start now)
  const p = await profile(seconds);
  // each showpiece's own CPU (main.js spm, 'sp.<name>', while BF.profShow is on: telemetry's samples turn it on) taken
  // out into showMs and summed back into 'showpieces', as it reads without them
  const showMs = {};
  for (const k of Object.keys(p.msPerFrame)) if (k.startsWith('sp.')) { const v = p.msPerFrame[k]; delete p.msPerFrame[k]; if (v >= 0.005) showMs[k.slice(3)] = r2(v); p.msPerFrame.showpieces = r2((p.msPerFrame.showpieces || 0) + v); }
  const cpu = Object.entries(p.msPerFrame).sort((a, b) => b[1] - a[1]);   // (r.*: render's own passes, in its time already: in no sum beside it)
  const gpu = Object.entries(renderer.gpu.ms || {}).sort((a, b) => b[1] - a[1]), per = renderer.gpu.take?.();
  const perFrame = per?.frames ? Object.entries(per.perFrame).sort((a, b) => b[1] - a[1]) : [];
  return {
    fps: r2(p.frames / seconds), inGame: !!G.inGame, alive: !!G.alive,
    round: G.round, tickets: [...G.tickets], hour: r2(G.env.time), rain: r2(G.env.rain),
    cpuMs: r2(cpu.reduce((a, [k, v]) => (k.startsWith('r.') ? a : a + v), 0)), cpuTop: cpu.slice(0, 5).map(([k, v]) => `${k} ${v}`).join(', '), cpuWorst: p.worstFrame,
    gpuMs: gpu.length ? r2(gpu.reduce((a, [, v]) => a + v, 0)) : null, gpuTop: gpu.slice(0, 6).map(([k, v]) => `${k} ${r2(v)}`).join(', '),
    ...(gpu.length ? { gpuPassMs: Object.fromEntries(gpu.map(([name, ms]) => [name, r2(ms)])) } : {}),
    // gpuPassMs is a pass's cost when it runs, and gpuMs their sum, as if each ran every frame; gpuFrameMs and
    // gpuPerFrame are what the passes cost a frame over the sample (gpuRan: the share of frames each ran in)
    ...(perFrame.length ? { gpuFrameMs: r2(perFrame.reduce((a, [, v]) => a + v, 0)), gpuPerFrame: Object.fromEntries(perFrame.map(([k, v]) => [k, r2(v)])),
      gpuRan: Object.fromEntries(perFrame.filter(([k]) => per.share[k] < 0.98).map(([k]) => [k, r2(per.share[k])])), gpuFrames: per.frames } : {}),
    view: viewOf(G, renderer),
    heapMB: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1e6) : null,
    terrainLite: !!renderer.q.terrainLite,
    size: `${renderer.w}x${renderer.h}`, quality: quality(), gov: gov && { fps: r2(gov.fps), gpu: gov.g, cpu: gov.c, why: gov.why, hz: r2(1000 / gov.pacer.vsync), limit: gov.pacer.limit ? r2(1000 / gov.pacer.limit) : 0, fit: gov.pacer.fitted, iv: gov.pacer.window.map((d) => Math.round(d * 10) / 10), pace: gov.pacer.takePace(), seen: gov.seen, good: gov.good, blocked: gov.blocked, log: (() => { const L = gov.log.filter((l) => l.t > (gov.sentLog ?? -1)).slice(-12); if (L.length) gov.sentLog = L.at(-1).t; return L; })() },   // (hz: the pacer's refresh estimate; limit: an outside limit's fps; fit: from the grid fit; iv: its last window's refresh intervals, in order; pace: the late frames since the last sample and why, Pacer.note; seen: the meter's last window - late of, long and steady long share, debt; log: the governor's moves since the last sample, each with the window behind it)
    world: { particles: fx.count, weatherParticles: fx.weatherCount, weatherParticleLimit: fx.weatherBudget,
      debris: fx.debris?.length ?? 0, decals: renderer.decals?.count ?? 0, splats: renderer.splatCount ?? 0,
      destroyed: G.visAlive ? G.visAlive.reduce((a, v) => a + (v ? 0 : 1), 0) : 0, falling: renderer.falling?.size ?? 0,
      soldiers: G.remote.size, vehicles: G.vehicles.size, events: G.events?.length ?? G.events?.queue?.length ?? null, lights: renderer.numLights, staticBoxes: renderer.staticBoxesView?.count ?? 0 },
    msPerFrame: p.msPerFrame,
    ...(Object.keys(showMs).length ? { showMs } : {}),
    // what each render pass drew in the last frame: [triangles, draw calls] (renderer.passStats; instanced quads -
    // particles, decals - count as draws only). On a phone the main pass's vertex work held up at a quarter of the
    // pixels (Instruments, 2026-12-09): this says where its triangles go as played
    passes: Object.fromEntries(Object.entries(renderer.passStats || {}).filter(([, v]) => v.draws && !(renderer.time - v.at > 3)).map(([k, v]) => [k, [Math.round(v.tris), v.draws]])),
  };
}

export function runWatch({ G, renderer, gov, fx, profile, quality }, { every = 10 } = {}) {
  const samples = [], t0 = performance.now(), gpuWas = renderer.gpu.on;
  renderer.gpu.on = true;
  let busy = false;
  const sample = async () => {
    if (busy || document.hidden) return;
    busy = true;
    try {
      samples.push({ t: Math.round((performance.now() - t0) / 1000), ...await watchSample({ G, renderer, gov, fx, profile, quality }, 3) });
      const s = samples.at(-1);
      console.log(`BF.watch ${s.t}s: ${s.fps} fps, cpu ${s.cpuMs} ms (${s.cpuTop}), gpu ${s.gpuMs ?? '-'} ms (${s.gpuTop}), heap ${s.heapMB} MB`);
    } finally { busy = false; }
  };
  const timer = setInterval(sample, every * 1000);
  sample();
  return {
    samples,
    async stop() {
      clearInterval(timer); renderer.gpu.on = gpuWas;
      const json = JSON.stringify({ browser: navigator.userAgent, gpu: (() => { const gl = renderer.gl, d = gl.getExtension('WEBGL_debug_renderer_info'); return d ? gl.getParameter(d.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER); })(), refreshMs: r2(gov?.pacer?.vsync || 0), samples });
      try { await navigator.clipboard.writeText(json); console.log(`BF.watch: ${samples.length} samples copied to the clipboard as JSON`); } catch { console.log('BF.watch: (could not copy: copy(JSON.stringify(BF.watch.last.samples)) in the console)'); }
      console.table(samples.map((s) => ({ t: s.t, fps: s.fps, cpu: s.cpuMs, gpu: s.gpuMs, heap: s.heapMB, destroyed: s.world.destroyed, particles: s.world.particles, round: s.round })));
      return samples;
    },
  };
}
