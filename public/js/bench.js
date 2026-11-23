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
// what its pixel shading costs) and 'terrainWetSwap' (the terrain with or
// without its puddle code, whichever the weather doesn't call for: what the split saves), 'lights' (no point or spot
// lights), 'lightGridOff' (every pixel visits every light: the light grid's saving, as a negative cost) and
// 'cellOrder' (the building cells in map order instead of nearest first: likewise).
export const BENCH_PASSES = ['shadow', 'terrain', 'static', 'props', 'dynamic', 'chars', 'foliage', 'grass', 'clouds', 'sky', 'water', 'particles', 'rain', 'post', 'composite2'];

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
  return views;
}

// trimmed mean (the middle 80%): steady against hitches, fair to work done every other frame
const mean80 = (a) => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y), k = Math.floor(s.length * 0.1), m = s.slice(k, s.length - k); return m.reduce((x, y) => x + y, 0) / m.length; };
const r2 = (v) => Math.round(v * 100) / 100;

export async function runBench({ G, map, renderer, done }, opts = {}) {
  const sizes = opts.sizes || [[1920, 1080], [960, 540]], frames = opts.frames || 40, warm = opts.warm || 15;
  const passes = opts.passes || BENCH_PASSES;
  const all = benchViews(map), views = opts.views ? all.filter((v) => opts.views.includes(v.name)) : all;
  if (!G.inGame) throw new Error('deploy first: the benchmark renders the in-game view');
  const BF = window.BF, saved = { cam: BF.camOverride, size: renderer.benchSize };
  // Round-robin: frame i renders configuration i % n (0 = everything on, k = pass k off), so slow drift (clocks,
  // heat, the display) lands on every configuration alike instead of on whichever block ran at the time. The cycle
  // length is kept odd so work done every other frame (shadows) is spread over all of them too.
  const measure = (configs) => new Promise((resolve) => {
    const n = configs.length + (configs.length % 2 ? 0 : 1), samples = configs.map(() => []), cpu = [];
    let i = -warm, last = null;
    renderer.skip = {};
    G.benchHook = (ms) => {
      if (i >= 0 && last !== null && last < configs.length) samples[last].push(ms);
      if (i >= 0 && last === 0) cpu.push(renderer.benchCpuMs);
      if (last === 0) counts = { draws: renderer.stats.draws, tris: renderer.stats.tris };   // as drawn with everything on
      const k = i >= 0 ? i % n : 0;
      last = i >= 0 ? k : null;
      renderer.skip = k < configs.length && configs[k] ? { [configs[k]]: true } : {};
      if (++i >= n * frames) { G.benchHook = null; renderer.skip = {}; resolve({ t: samples.map((x) => mean80(x)), cpu: mean80(cpu) }); }
    };
  });
  let counts = { draws: 0, tris: 0 };
  const rows = [];
  renderer.benchSync = true; renderer.skip = {};
  try {
    for (const [si, [w, h]] of sizes.entries()) {
      renderer.benchSize = [w, h];
      for (const v of views) {
        BF.camOverride = v.cam;
        const configs = si === 0 ? [null, ...passes] : [null];
        const { t, cpu } = await measure(configs);
        const row = { view: v.name, size: `${w}x${h}`, frame: r2(t[0]), cpu: r2(cpu), draws: counts.draws, ktris: Math.round(counts.tris / 1000), cost: {} };
        passes.forEach((p, k) => { if (si === 0) { if (p === 'composite2') row.cost.composite = r2(t[k + 1] - t[0]); else row.cost[p] = r2(t[0] - t[k + 1]); } });
        rows.push(row);
        opts.progress?.(row);
      }
    }
  } finally {
    G.benchHook = null; BF.camOverride = saved.cam; renderer.benchSize = saved.size; renderer.benchSync = false; renderer.skip = {};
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
// reallocate are given their warm-up frames like any other.
export async function runStepBench({ G, map, renderer, steps, apply, done }, opts = {}) {
  const frames = opts.frames || 30, warm = opts.warm || 20;
  if (!G.inGame) throw new Error('deploy first: the benchmark renders the in-game view');
  const BF = window.BF, saved = { cam: BF.camOverride }, all = benchViews(map), view = all.find((v) => v.name === (opts.view || 'town')) || all[0];
  const time = () => new Promise((resolve) => { const t = []; let i = -warm; G.benchHook = (ms) => { if (i++ >= 0) t.push(ms); if (t.length >= frames) { G.benchHook = null; resolve(mean80(t)); } }; });
  const rows = [];
  renderer.benchSync = true; BF.camOverride = view.cam;
  try {
    for (const [i, st] of steps.entries()) {
      apply(st);
      const ms = await time();
      rows.push({ step: i, def: st.join(' '), size: `${renderer.w}x${renderer.h}`, frame: r2(ms) });
      opts.progress?.(rows.at(-1));
    }
  } finally { G.benchHook = null; BF.camOverride = saved.cam; renderer.benchSync = false; done?.(); }
  const flat = rows.filter((r, i) => i > 0 && r.frame >= rows[i - 1].frame * 0.98).map((r) => r.step);
  const order = [...rows].sort((a, b) => b.frame - a.frame || a.step - b.step).map((r) => r.step);
  console.log(`BF.benchSteps (${view.name}): frame ms per GPU step, best first; steps no cheaper than the one above: ${flat.join(', ') || 'none'}`);
  console.table(Object.fromEntries(rows.map((r) => [r.step, { def: r.def, size: r.size, frame: r.frame }])));
  return { rows, flat, order };
}

// A performance report from the player's own machine (BF.report(), once deployed; stand still where it runs slow, the
// pane in view): what the machine is, what the governor chose and why, the CPU per stage as played, and frames timed
// from this view - as the governor has it, then at the high preset and 1920x1080 for a clear noon and a night storm
// (BF.env), each with every pass switched off in turn - so two machines, or two weathers, can be compared pass by
// pass. Two entries are optimisations switched off rather than passes: lightGridOff (every pixel visits every light)
// and cellOrder (the building cells in map order, not nearest first) - negative costs, what each saves here.
// Takes about a minute; returns the report and copies it as JSON to the clipboard where the page may.
export const REPORT_PASSES = ['lights', 'lightGridOff', 'cellOrder', 'shadow', 'terrain', 'static', 'props', 'foliage', 'grass', 'chars', 'particles', 'rain', 'water', 'sky', 'clouds', 'post'];
export const REPORT_ENVS = { day: { time: 12, rain: 0, cloud: 0.2, wet: 0 }, nightStorm: { time: 23, rain: 1, cloud: 1, wet: 1 } };

// frames timed at the view as it is: one row per environment, the frame and each pass's cost (round-robin as above)
export function measureHere({ G, renderer, setEnv }, envs, passes, frames, warm) {
  const run = async (env) => {
    setEnv(env);
    const configs = [null, ...passes], n = configs.length + (configs.length % 2 ? 0 : 1), samples = configs.map(() => []), cpu = [];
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
    const t = samples.map(mean80), row = { frame: r2(t[0]), cpu: r2(mean80(cpu)), size: `${renderer.w}x${renderer.h}`, lights: renderer.numLights, cost: {} };
    passes.forEach((p, k) => { row.cost[p] = r2(t[0] - t[k + 1]); });
    return row;
  };
  return (async () => { const out = {}; for (const [name, env] of Object.entries(envs)) out[name] = await run(env); return out; })();
}

export async function runReport({ G, renderer, gov, cpuLevel, profile, setEnv, step, done }, opts = {}) {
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
    render: { size: `${renderer.w}x${renderer.h}`, preset: renderer.qualityName, step: renderer.stepPreset, relief: renderer.relief || 0, cpu: cpuLevel(), msaa: renderer.q.msaa, shadow: renderer.q.shadow },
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
