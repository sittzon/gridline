// Sums up the performance telemetry players' devices sent (server/telemetry.js: telemetry/<day>.jsonl).
//
//   npm run telemetry [-- --dir telemetry --days 7 --device iphone --level map:opus-crossing --json]
//
// Per device model (the GPU string with the OS and browser from the user agent): sessions, samples, frame time
// (p50 / p95 / p99 of every window, hitches over 50 ms a minute), fps, the CPU stages that cost the most, the GPU
// passes (where the browser times them), the quality Auto settled on, and what was lost (graphics resets, kicks).
// Then the slowest windows overall, with what was on screen, to go and stand there.
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deviceName } from '../shared/device.js';

const args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf(`--${k}`); return i < 0 ? d : args[i + 1]; };
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dir = resolve(opt('dir', join(ROOT, 'telemetry'))), days = Number(opt('days', 7));
const devFilter = opt('device', '')?.toLowerCase(), levelFilter = opt('level', '')?.toLowerCase();
if (!existsSync(dir)) { console.log(`no telemetry in ${dir} yet`); process.exit(0); }

const since = new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);
const batches = [];
for (const f of readdirSync(dir).filter((f) => f.endsWith('.jsonl') && f.slice(0, 10) >= since).sort()) {
  for (const line of readFileSync(join(dir, f), 'utf8').split('\n')) { if (line) try { batches.push(JSON.parse(line)); } catch { /* a torn line */ } }
}

export { deviceName };   // (shared/device.js: the history's sessions describe their device the same way)

// gameplay samples carry their mode (play / deploy / title; older ones only inGame); a benchmark's are never among them
const inPlay = (s) => (s.mode ? s.mode === 'play' || s.mode === 'deploy' : s.inGame);
const median = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };
const mode = (a) => { const m = new Map(); for (const v of a) m.set(v, (m.get(v) || 0) + 1); return [...m].sort((x, y) => y[1] - x[1])[0]?.[0] ?? null; };
// how a pass is drawn, not passes (public/js/bench.js SUB_TESTS): kept out of pass lists
const SUB = ['terrainShade', 'staticShade', 'charsShade', 'charsLow', 'charsCull', 'bonesOnce', 'foliagePre', 'smoothGround', 'boxCorner', 'recast'];
const r1 = (v) => (v === null || v === undefined ? '-' : Math.round(v * 10) / 10);

const groups = new Map();
const slow = [];
for (const b of batches) {
  if (levelFilter && !String(b.level?.key ?? '').toLowerCase().includes(levelFilter)) continue;
  const name = deviceName(b.device || {});
  if (devFilter && !name.toLowerCase().includes(devFilter)) continue;
  const g = groups.get(name) || { name, sessions: new Set(), samples: [], events: [], benches: [], hitches: [], errors: new Map() };
  groups.set(name, g);
  g.sessions.add(b.session);
  if (b.kind === 'bench') { g.benches.push({ at: b.at, level: b.level?.key, power: b.device?.power, ...b.bench }); continue; }
  for (const e of b.events || []) g.events.push(e);
  for (const h of b.hitches || []) g.hitches.push({ at: b.at, ...h });
  for (const e of b.errors || []) { const k = `${e.msg} @ ${e.where}`, o = g.errors.get(k) || { k, n: 0, sessions: new Set() }; o.n += e.n || 0; o.sessions.add(b.session); g.errors.set(k, o); }
  for (const s of b.samples || []) {
    g.samples.push(s);
    if (inPlay(s) && s.frames) slow.push({ name, level: s.net?.level ?? b.level?.key, s });
  }
}

const summary = [...groups.values()].map((g) => {
  const inGame = g.samples.filter(inPlay), play = inGame.length ? inGame : g.samples, cpu = new Map(), gpu = new Map(), gpuF = new Map(), quality = new Map(), refresh = new Map();
  for (const s of play) {
    for (const [k, v] of Object.entries(s.msPerFrame || {})) (cpu.get(k) || cpu.set(k, []).get(k)).push(v);
    const passes = s.gpuPassMs ? Object.entries(s.gpuPassMs) : String(s.gpuTop || '').split(', ').flatMap((part) => {
      const m = /^(.*) ([\d.]+)$/.exec(part);
      return m ? [[m[1], Number(m[2])]] : [];
    });
    for (const [name, ms] of passes) (gpu.get(name) || gpu.set(name, []).get(name)).push(ms);
    for (const [name, ms] of Object.entries(s.gpuPerFrame || {})) (gpuF.get(name) || gpuF.set(name, []).get(name)).push(ms);   // (newer samples: a pass's ms a frame)
    const q = `${s.size} ${s.preset ?? ''}${s.relief ? ` -${s.relief}` : ''}${s.terrainLite && s.relief < 5 ? ' lite terrain' : ''} C${s.cpuLevel ?? '?'} @${s.gov?.fps ?? '?'}`;
    quality.set(q, (quality.get(q) || 0) + 1);
    if (s.gov?.hz) { const h = `${Math.round(s.gov.hz)} Hz${s.gov.limit ? ` (limit ${Math.round(s.gov.limit)})` : ''}`; refresh.set(h, (refresh.get(h) || 0) + 1); }
  }
  const top = (m, n) => [...m].map(([k, v]) => [k, median(v)]).filter(([k]) => !k.startsWith('r.')).sort((a, b) => b[1] - a[1]).slice(0, n);
  const topR = (m, n) => [...m].map(([k, v]) => [k, median(v)]).filter(([k]) => k.startsWith('r.')).sort((a, b) => b[1] - a[1]).slice(0, n);
  const mins = play.reduce((a, s) => a + (s.frames?.fps ? s.frames.n / s.frames.fps : 0), 0) / 60;   // the windows' length, from their frames
  return {
    device: g.name, sessions: g.sessions.size, samples: g.samples.length, playing: inGame.length, counted: play.length,
    fps: median(play.map((s) => s.frames?.fps ?? s.fps)),   // (the frame loop's own count, over the whole window)
    frameP50: median(play.map((s) => s.frames?.p50).filter((v) => v != null)),
    frameP95: median(play.map((s) => s.frames?.p95).filter((v) => v != null)), frameP99: median(play.map((s) => s.frames?.p99).filter((v) => v != null)),
    hitchesPerMin: mins ? play.reduce((a, s) => a + (s.frames?.hitches || 0), 0) / mins : null,
    // each showpiece's own CPU a frame (showMs, from the samples that carry it) and the scenery level they played at
    showTop: Object.entries(play.reduce((a, s) => { for (const [k, v] of Object.entries(s.showMs || {})) (a[k] ||= []).push(v); return a; }, {})).map(([k, v]) => [k, median(v)]).sort((a, b) => b[1] - a[1]).slice(0, 8),
    scenery: mode(play.map((s) => s.scenery).filter(Boolean)),
    // (worked out from the stages: the samples' own total, before 2027-01-02, counted render's passes a second time)
    cpuMs: median(play.map((s) => (s.msPerFrame ? Object.entries(s.msPerFrame).reduce((a, [k, v]) => (k.startsWith('r.') ? a : a + v), 0) : s.cpuMs))), cpuTop: top(cpu, 6), renderTop: topR(cpu, 6), gpuTop: top(gpu, 6), gpuFrameTop: top(gpuF, 6),
    gpuFrameMs: median(play.map((s) => s.gpuFrameMs).filter((v) => v != null)),
    heapMB: median(play.map((s) => s.heapMB).filter((v) => v != null)), longTasksPerMin: mins ? play.reduce((a, s) => a + (s.longTasks || 0), 0) / mins : null,
    quality: [...quality].sort((a, b) => b[1] - a[1]).slice(0, 3), why: mode(play.map((s) => s.gov?.why).filter(Boolean)),
    pinned: mode(play.map((s) => Object.entries(s.pinned || {}).map(([k, v]) => `${k} ${v}`).join(', ')).filter(Boolean)),   // (dials the player set by hand)
    refresh: [...refresh].sort((a, b) => b[1] - a[1]),   // the pacer's refresh estimate (gov.hz) over the windows
    // the worst frame's static rebuild, part by part (renderer.updateStatic's marks), median over the windows that had one
    rebuild: Object.fromEntries(['static.extra', 'static.patch', 'static.boxes', 'static.cells', 'static.upload', 'static.props', 'static.update'].map((k) => [k, median(play.map((s) => s.cpuWorst?.[k]).filter((v) => v != null))]).filter(([, v]) => v != null)),
    // the page's own work per drawn frame against the interval (frames.work, telemetry.js): what's left is waiting
    work: median(play.map((s) => s.frames?.work?.mean).filter((v) => v != null)), workP95: median(play.map((s) => s.frames?.work?.p95).filter((v) => v != null)),
    late: median(play.map((s) => s.frames?.work?.late).filter((v) => v != null)),
    oursPerMin: mins && play.some((s) => s.frames?.work) ? play.reduce((a, s) => a + (s.frames?.work?.over50 || 0), 0) / mins : null,
    // throttling: the fixed CPU probe's time (ms; it grows as the machine slows down) and the power source, over the samples
    probe: median(play.map((s) => s.cpuProbe).filter((v) => v > 0)), probeLong: g.samples.filter((s) => s.cpuProbeLong > 0).map((s) => `${s.cpuProbeLong} at ${s.t} s`), probeMin: Math.min(...play.map((s) => s.cpuProbe).filter((v) => v > 0)), probeMax: Math.max(...play.map((s) => s.cpuProbe).filter((v) => v > 0)),
    power: Object.entries(play.reduce((a, s) => { if (s.power) { const k = s.power.none ? `unknown (${s.power.none})` : s.power.charging ? 'charging' : 'on battery'; a[k] = (a[k] || 0) + 1; } return a; }, {})),
    // a strike round's windows by how much came down in them (the raid's cost): the frames' p95 and hitches, quiet against heavy
    raid: ['quiet', 'raid'].map((k) => { const w = play.filter((s) => s.raid && (k === 'raid') === (s.raid.blocks >= 20)); return { k, n: w.length, p95: median(w.map((s) => s.frames?.p95).filter((v) => v != null)), hitches: w.reduce((a, s) => a + (s.frames?.hitches || 0), 0), blocks: w.reduce((a, s) => a + s.raid.blocks, 0), blasts: w.reduce((a, s) => a + s.raid.blasts, 0) }; }).filter((r) => r.n),
    rebuilds: play.reduce((a, s) => { for (const [k, n] of Object.entries(s.rebuilds || {})) a[k] = (a[k] || 0) + n; return a; }, {}),
    hitchLog: g.hitches,
    // the GPU frame probe (no GPU timer: Safari, iPhones), outside live play: by where it ran and the size drawn
    gpuProbes: Object.entries(g.samples.filter((s) => s.gpuFrame).reduce((a, s) => { const k = `${s.gpuFrame.mode} ${s.gpuFrame.size} ${s.gpuFrame.preset}${s.gpuFrame.relief ? ` -${s.gpuFrame.relief}` : ''}`; (a[k] ||= []).push(s.gpuFrame); return a; }, {}))
      .map(([k, l]) => ({ k, n: l.length, ms: median(l.map((x) => x.ms)), cpu: median(l.map((x) => x.cpu)) })),
    benches: g.benches,
    events: Object.entries(g.events.reduce((a, e) => ({ ...a, [e.kind]: (a[e.kind] || 0) + 1 }), {})),
    // errors the page threw (telemetry.js: each distinct one once as an 'error' event with its stack, counts with every batch) and stalls (frames over a second apart, in view)
    errors: [...g.errors.values()].sort((a, b) => b.n - a.n).slice(0, 8),
    stalls: g.hitches.filter((h) => h.stall).map((h) => h.stall).sort((a, b) => b - a),
    // the startup timeline (main.js 'boot' events): the median ms since page start of each step, cold and warm loads apart
    startup: ['cold', 'warm'].map((w) => {
      const l = g.events.filter((e) => e.kind === 'boot' && e.steps && !!e.warm === (w === 'warm'));
      const keys = [...new Set(l.flatMap((e) => Object.keys(e.steps)))];
      return { w, n: l.length, steps: keys.map((k) => [k, median(l.map((e) => e.steps[k]).filter((v) => v != null))]).sort((a, b) => a[1] - b[1]) };
    }).filter((x) => x.n),
    // starts whose shaders took over 10 s, and what held them up (early.js held): `asleep`, the phone ran nothing of the page (put away,
    // locked); `hung`, its worker's clock went on while the page waited for the graphics; `?`, not told (an older build, no worker)
    held: g.events.filter((e) => e.kind === 'boot' && e.steps?.['shaders compiled'] > 10000).map((e) => { const off = e.held?.gaps?.reduce((a, [, ms]) => a + ms, 0), all = e.steps['shaders compiled']; return { ms: all, why: off == null ? '?' : off > all / 2 ? 'asleep' : 'hung', asked: e.held?.wait?.asked ?? null, at: e.held?.at ?? null }; }),
    // how the sound started (main.js 'boot' events' audio): at once (autoplay), on a click / key / tap, or by the browser
    // later; 'held' = not running yet when the event went. The music only starts on the title by itself on 'autoplay'
    sound: Object.entries(g.events.filter((e) => e.kind === 'boot' && e.audio?.state).reduce((a, e) => { const k = e.audio.how || 'held'; a[k] = (a[k] || 0) + 1; return a; }, {})).sort((a, b) => b[1] - a[1]),
    // the audio thread (telemetry.js sample's audio, AudioCore.health): its clock's lag behind the wall over each window
    // (a render thread missing deadlines - heard as crackle - falls behind), the voices and loops at once, its latency,
    // and contexts replaced for a stopped clock ('audioDead' events)
    audio: (() => {
      const l = g.samples.map((s) => s.audio).filter((a) => a && a.state && a.state !== 'none');
      if (!l.length) return null;
      const lags = l.map((a) => a.lag).filter((v) => v != null);
      return { n: l.length, states: Object.entries(l.reduce((a, x) => ({ ...a, [x.state]: (a[x.state] || 0) + 1 }), {})), hint: l[l.length - 1].hint, base: l[l.length - 1].base, out: l[l.length - 1].out,
        lagMed: median(lags), lagMax: lags.length ? Math.max(...lags) : null, behind: lags.filter((v) => v > 0.05).length, windows: lags.length,
        voices: Math.max(...l.map((a) => a.voices || 0)), loops: Math.max(...l.map((a) => a.loops || 0)), amb: Math.max(...l.map((a) => a.amb || 0)),
        dead: g.events.filter((e) => e.kind === 'audioDead').length };
    })(),
    // the title that stopped waiting for its shaders (main.js 'titleHold'): which programs the driver never reported compiled
    // soldiers drawn with their arms broken, posed dead while alive or the firing hand spinning (main.js armTrap)
    armTraps: g.events.filter((e) => e.kind === 'armTrap'),
    titleHolds: Object.entries(g.events.filter((e) => e.kind === 'titleHold').flatMap((e) => (e.waiting?.length ? e.waiting : [e.roads ? 'roads' : '?'])).reduce((a, k) => ({ ...a, [k]: (a[k] || 0) + 1 }), {})).sort((a, b) => b[1] - a[1]),
  };
}).sort((a, b) => b.playing - a.playing);

// power as a sample or batch has it (telemetry.js): 'battery 54%', 'charging 80%', or why the browser didn't say
const pw = (p) => (!p ? '' : p.none ? `power ? (${p.none})` : `${p.charging ? 'charging' : 'battery'} ${p.level}%`);

// a benchmark's results (the title's Benchmark button, or BF.bench / benchSteps / report from the console)
function printBench(b) {
  if (b.kind === 'draws' && b.draws?.ways) {   // the draw-call test (/drawtest.html)
    const d = b.draws, s = d.ways[d.best]?.saves || {}, w = Object.entries(d.ways).map(([k, v]) => `${k} ${v.one} (page ${v.page}, in a row ${v.row}${v.saves ? `; saves ${v.saves.by} / ${v.savesRow.by}` : ''})`).join('  ');
    console.log(`  draw calls   ${b.at?.slice(0, 16).replace('T', ' ')} · saves ${s.by} ms ±${s.spread} a frame alone, ${d.ways[d.best]?.savesRow?.by} in a row, with ${d.best}: ${d.verdict}${d.slow ? ' (scripts slow here: the page\'s own share left out)' : ''} · ${d.fps} Hz · cpuProbe ${d.probe?.join(' / ')}\n    ms a frame ${w}`);
    return;
  }
  if (b.kind === 'gpu' && b.gpu?.ways) {   // the WebGPU test (/gputest.html)
    const d = b.gpu, w = (re) => Object.entries(d.ways).filter(([k]) => re.test(k)).map(([k, v]) => `${k} ${v.net ?? v.one} / ${v.netRow ?? v.row}${v.saves ? ` (saves ${v.saves.by} ±${v.saves.spread} / ${v.savesRow.by} ±${v.savesRow.spread})` : ''}`).join('  ');
    console.log(`  WebGPU test  ${b.at?.slice(0, 16).replace('T', ' ')} · ms a frame alone / in a row, an empty frame taken off · ${d.fps} fps · ${d.has?.join(', ') || 'no extras'}\n    verdict    ${d.verdict?.lead} ms quicker than the best WebGL with ${d.verdict?.best}: ${d.verdict?.calls || d.verdict?.compile ? 'could be worth a port' : 'not worth a port'}\n    calls      ${w(/^(?!.*(px|empty))/)}\n    pixels     ${w(/px/)} at ${d.size?.join('x')}\n    a big shader compiled in ${Math.round(d.compile?.gl)} ms by WebGL, ${Math.round(d.compile?.gpu)} by WebGPU${d.gpuMs ? ` · the calls' own GPU time ${d.gpuMs} ms` : ''}`);
    return;
  }
  console.log(`  benchmark    ${b.at?.slice(0, 16).replace('T', ' ')} · ${b.source}${b.kind ? ` ${b.kind}` : ''}${b.repeat > 1 ? ` · back to back ×${b.repeat}` : ' · one frame at a time'}${b.frozen ? ' · battle frozen' : ''}${b.secs ? ` · took ${Math.round(b.secs / 6) / 10} min` : ''} · ${b.where ?? ''} ${b.level ?? ''} · ${b.quality ?? ''}${b.power ? ` · ${pw(b.power)}` : ''}`);
  const views = b.views || [], sizes = [...new Set(views.map((v) => v.size))];
  for (const z of sizes) console.log(`    ${z.padEnd(10)} ${views.filter((v) => v.size === z).map((v) => `${v.view} ${v.frame} ms${Object.keys(v.cost || {}).length ? ` (${Object.entries(v.cost).filter(([k]) => !SUB.includes(k)).sort((x, y) => y[1] - x[1]).slice(0, 3).map(([k, ms]) => `${k} ${ms}`).join(', ')})` : ''}`).join('  ')}`);
  if (views.some((v) => v.split)) console.log(`    split      ${views.filter((v) => v.split).map((v) => `${v.view}${sizes.length > 1 ? `@${v.size}` : ''}: terrain ${v.split.terrain?.geometry ?? '-'} tri + ${v.split.terrain?.shading ?? '-'} px, buildings ${v.split.static?.geometry ?? '-'} tri + ${v.split.static?.shading ?? '-'} px`).join('  ')}   (ms)`);
  const costSizes = sizes.filter((z) => views.some((v) => v.size === z && Object.keys(v.cost || {}).length));
  if (costSizes.length > 1) {   // each pass's mean cost at each size: what barely shrinks is fixed work
    const names = [...new Set(views.flatMap((v) => Object.keys(v.cost || {})))].filter((k) => !SUB.includes(k));
    const mean = (z, k) => { const c = views.filter((v) => v.size === z && v.cost?.[k] !== undefined).map((v) => v.cost[k]); return c.length ? c.reduce((a, b) => a + b, 0) / c.length : 0; };
    console.log(`    by size    ${names.sort((a, b) => mean(costSizes[0], b) - mean(costSizes[0], a)).map((k) => `${k} ${costSizes.map((z) => r1(mean(z, k))).join('/')}`).join('  ')}   (ms, mean over views at ${costSizes.join(' / ')})`);
  }
  if (views.some((v) => v.floor)) {   // every pass off (mean over the views), and the shadow map / cloud dome alone on top
    const m = (z, k) => { const f = views.filter((v) => v.size === z && v.floor).map((v) => v.floor[k]); return f.length ? r1(f.reduce((a, c) => a + c, 0) / f.length) : '-'; };
    console.log(`    floor      ${sizes.map((z) => `${z}: nothing ${m(z, 'all')} ms, +shadow ${m(z, 'shadow')}, +clouds ${m(z, 'clouds')}`).join('  ·  ')}`);
  }
  if (views.some((v) => v.cost?.foliagePre !== undefined)) console.log(`    trees pre  ${views.filter((v) => v.cost?.foliagePre !== undefined).map((v) => `${v.view}@${v.size} ${r1(-v.cost.foliagePre)}`).join('  ')}   (ms the trees' depth pre-pass saves)`);
  for (const [k, head, what] of [['boxCorner', 'half boxes', 'ms drawing boxes by three faces saves'], ['recast', 're-cast   ', "ms one redraw of the still things' shadow map takes"]])
    if (views.some((v) => v.cost?.[k] !== undefined)) console.log(`    ${head} ${views.filter((v) => v.cost?.[k] !== undefined).map((v) => `${v.view}@${v.size} ${r1(-v.cost[k])}`).join('  ')}   (${what})`);
  if (views.some((v) => v.moving !== undefined)) console.log(`    moving     ${views.filter((v) => v.moving !== undefined).map((v) => `${v.view}@${v.size} +${v.moving}`).join('  ')}   (ms a moving camera adds: static cull + uploads every frame)`);
  if (views.some((v) => v.soldiers)) console.log(`    soldiers   ${views.filter((v) => v.soldiers).map((v) => `${v.view}@${v.size}: pass ${v.soldiers.pass ?? '-'}, no shading -${v.soldiers.charsShade ?? '-'}, lowest LOD -${v.soldiers.charsLow ?? '-'}, culled -${v.soldiers.charsCull ?? '-'}, bones kept -${v.soldiers.bonesOnce ?? '-'}`).join('  ')}   (ms saved)`);
  if (b.steps?.rows) console.log(`    steps      ${b.steps.rows.map((r) => `${r.step}:${r.frame}`).join(' ')}${b.steps.flat?.length ? ` · no cheaper than the one above: ${b.steps.flat.join(', ')}` : ''}`);
  if (b.steps?.rows?.some((r) => r.fit !== undefined)) console.log(`    fitted     ${b.steps.rows.map((r) => `${r.step}:${r.fit ?? '-'}`).join(' ')}   (targets at the step's own size; above: at ${b.steps.rows[0].alloc})`);
  for (const [view, st] of Object.entries(b.stepsBy || {}).slice(1)) console.log(`    ${('steps ' + view).padEnd(10)} ${st.rows.map((r) => `${r.step}:${r.frame}`).join(' ')}${st.rows.some((r) => r.fit !== undefined) ? `   fitted ${st.rows.map((r) => `${r.step}:${r.fit ?? '-'}`).join(' ')}` : ''}`);
  for (const [when, rows] of Object.entries(b.lights || {})) console.log(`    ${('lamps ' + when).padEnd(10)} ${rows.map((v) => `${v.view} ${v.frame} ms, ${v.lights} lights: buildings ${v.cost.static}, vehicles/props ${v.cost.dynamic}, all lights ${v.cost.lights}, spot blockers ${v.cost.lightOcc}, spot cones ${v.cost.spotCone ?? '-'}, light in the air ${v.cost.beams ?? '-'}, grid saves ${r1(-v.cost.lightGridOff)}`).join('  ')}   (ms)`);
  if (b.report?.high1080) console.log(`    report     ${Object.entries(b.report.high1080).map(([k, r]) => `${k} ${r.frame} ms`).join('  ')}`);
}

if (args.includes('--json')) { console.log(JSON.stringify({ since, devices: summary, slowest: slow.sort((a, b) => b.s.frames.p95 - a.s.frames.p95).slice(0, 20) }, null, 2)); process.exit(0); }

console.log(`${batches.length} batches since ${since} from ${dir}\n`);
for (const d of summary) {
  console.log(`■ ${d.device}`);
  console.log(`  ${d.sessions} sessions · ${d.samples} samples (${d.playing} in game)`);
  for (const h of d.held) console.log(`  slow start   ${h.ms} ms to the shaders: ${h.why}${h.asked == null ? '' : `, the longest wait for the graphics ${h.asked} ms`}${h.at?.length ? ` (${h.at.map(([t, k]) => `${k} ${t}`).join(', ')})` : ''}`);
  if (d.stalls.length) console.log(`  stalls       ${d.stalls.length} frames over a second in view (the picture standing still): ${d.stalls.slice(0, 8).map((ms) => `${(ms / 1000).toFixed(1)} s`).join(', ')}`);
  for (const e of d.errors) console.log(`  error        ×${e.n} in ${e.sessions.size} session${e.sessions.size > 1 ? 's' : ''}: ${e.k}`);
  if (!d.counted) { for (const b of d.benches) printBench(b); console.log(''); continue; }
  if (!d.playing) console.log('  (title screen only: the battle in the background)');
  console.log(`  fps ${r1(d.fps)} · frame p50 ${d.frameP50} ms, p95 ${d.frameP95}, p99 ${d.frameP99} · ${r1(d.hitchesPerMin)} hitches/min · CPU ${r1(d.cpuMs)} ms/frame${d.heapMB ? ` · heap ${d.heapMB} MB` : ''}${d.longTasksPerMin != null && d.longTasksPerMin > 0 ? ` · ${r1(d.longTasksPerMin)} long tasks/min` : ''}`);
  console.log(`  CPU stages   ${d.cpuTop.map(([k, v]) => `${k} ${r1(v)}`).join('  ')}`);
  if (d.showTop.length) console.log(`  showpieces   ${d.scenery ? `(${d.scenery}) ` : ''}${d.showTop.map(([k, v]) => `${k} ${v}`).join('  ')}`);
  if (d.renderTop.length) console.log(`  render CPU   ${d.renderTop.map(([k, v]) => `${k.slice(2)} ${r1(v)}`).join('  ')}`);
  if (d.gpuFrameTop.length) console.log(`  GPU a frame  ${r1(d.gpuFrameMs)} ms: ${d.gpuFrameTop.map(([k, v]) => `${k} ${r1(v)}`).join('  ')}   (each pass's time per frame: one that runs now and then counts that often)`);
  if (d.gpuTop.length) console.log(`  GPU passes   ${d.gpuTop.map(([k, v]) => `${k} ${r1(v)}`).join('  ')}   (when each runs)`);
  console.log(`  Auto chose   ${d.quality.map(([q, n]) => `${q} (${n})`).join(' · ')}${d.why ? ` · limited by ${d.why}` : ''}${d.pinned ? ` · set by hand: ${d.pinned}` : ''}`);
  if (d.refresh.length) console.log(`  refresh      ${d.refresh.map(([h, n]) => `${h} (${n})`).join(' · ')}   (the pacer's estimate; more than one: it moved)`);
  if (d.work != null) console.log(`  frame work   the page's own ${r1(d.work)} ms a frame (p95 ${d.workP95}), started ${r1(d.late)} ms late; ${r1(d.oursPerMin)} of the ${r1(d.hitchesPerMin)} hitches/min are its own work over 50 ms - the rest of each frame is waiting on the browser and GPU`);
  if (d.gpuProbes.length) console.log(`  GPU frame    ${d.gpuProbes.map((p) => `${p.k}: ${r1(p.ms)} ms (cpu ${r1(p.cpu)}, ${p.n}×)`).join(' · ')}   (frames back to back, waited for: no GPU timer here)`);
  if (d.hitchLog.length) {   // the hitch log: what the frames over 100 ms (and the frame before each) did
    const both = (h) => ({ ...h.before, ...h.now }), count = {}, over = (h) => (h.menu ? ' (menu open)' : h.map ? ' (map open)' : '') + (h.decoding ? ' (music unpacking)' : '');
    const fmt = (o) => Object.entries(o || {}).map(([k, n]) => (n > 1 ? `${k} ×${n}` : k)).join(', ') || '-';
    const stg = (h) => (h.stages && Object.keys(h.stages).length ? ` · stages: ${Object.entries(h.stages).slice(0, 5).map(([k, v]) => `${k} ${v}`).join(', ')}` : '');
    for (const h of d.hitchLog) for (const k of Object.keys(both(h))) count[k] = (count[k] || 0) + 1;
    console.log(`  hitch log    ${d.hitchLog.length} frames over 100 ms; around them: ${Object.entries(count).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, n]) => `${k} ${n}`).join(' · ') || 'nothing noted'}`);
    for (const h of [...d.hitchLog].sort((a, b) => b.interval - a.interval).slice(0, 5)) {
      console.log(`    ${h.at?.slice(11, 19)} +${h.t}s ${h.mode}${over(h)}: ${h.interval} ms (own work ${h.work}, late ${h.late}) · this frame: ${fmt(h.now)} · before: ${fmt(h.before)}${stg(h)}`);
    }
    // the frames that were the page's own work (over 50 ms of it), with the stages it went to (main.js slowStages;
    // clients from before it send none)
    const own = d.hitchLog.filter((h) => h.work > 50), sum = {};
    for (const h of own) for (const [k, v] of Object.entries(h.stages || {})) sum[k] = (sum[k] || 0) + v;
    if (own.length) {
      console.log(`  own work     ${own.length} frames over 50 ms of it${Object.keys(sum).length ? `; it went to: ${Object.entries(sum).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, v]) => `${k} ${Math.round(v)}`).join(' · ')} ms` : ' (no stage times: older clients)'}`);
      for (const h of [...own].sort((a, b) => b.work - a.work).slice(0, 5)) console.log(`    ${h.at?.slice(11, 19)} +${h.t}s ${h.mode}${over(h)}: own work ${h.work} ms · ${fmt(h.now)}${stg(h)}`);
    }
  }
  if (d.probeLong?.length) console.log(`  scripts      warmed up for 40 ms: ${d.probeLong.slice(-6).join(', ')} (ms; 4 or more: the browser no longer compiles them, a reload cures it)`);
  if (d.probe != null || d.power.length) console.log(`  throttling   CPU probe ${d.probe != null ? `${r1(d.probe)} ms (fastest ${r1(d.probeMin)}, slowest ${r1(d.probeMax)}: a slower machine takes longer)` : '-'}${d.power.length ? ` · ${d.power.map(([k, n]) => `${k} ${n}`).join(', ')} samples` : ''}`);
  if (d.raid.length) console.log(`  strike       ${d.raid.map((r) => `${r.k} ${r.n} windows: frame p95 ${r.p95 ?? '-'} ms, ${r.hitches} hitches, ${r.blasts} blasts, ${r.blocks} blocks down`).join(' · ')}   (raid: 20+ blocks down in the window)`);
  if (Object.keys(d.rebuilds).length) console.log(`  rebuilds     ${Object.entries(d.rebuilds).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(' · ')}`);
  if (Object.keys(d.rebuild).length) console.log(`  rebuild      worst frame's static rebuild: ${Object.entries(d.rebuild).map(([k, v]) => `${k.slice(7)} ${r1(v)}`).join('  ')} ms (median of windows)`);
  for (const st of d.startup) console.log(`  startup      ${st.w} (${st.n}×): ${st.steps.map(([k, ms]) => `${k} ${ms}`).join(' · ')}   (ms since page start, median)`);
  if (d.sound.length) console.log(`  sound        ${d.sound.map(([k, n]) => `${k} ×${n}`).join('  ')}   (page loads: how the audio started; only autoplay plays the title's music unasked)`);
  if (d.audio) { const a = d.audio; console.log(`  audio        ${a.states.map(([k, n]) => `${k} ${n}`).join(', ')} samples · ${a.hint || '?'}${a.base != null ? ` ${a.base} ms` : ''}${a.out ? ` (+${a.out} out)` : ''} · clock behind the wall in ${a.behind} of ${a.windows} windows (median ${a.lagMed != null ? Math.round(a.lagMed * 1000) : '-'} ms, worst ${a.lagMax != null ? Math.round(a.lagMax * 1000) : '-'} ms) · most at once: ${a.voices} sounds, ${a.loops} loops, ${a.amb} background${a.dead ? ` · ${a.dead} context${a.dead > 1 ? 's' : ''} replaced (clock stopped)` : ''}`); }
  if (d.armTraps.length) {
    console.log(`  arm traps    ${Object.entries(d.armTraps.reduce((a, e) => ({ ...a, [e.why]: (a[e.why] || 0) + 1 }), {})).map(([k, n]) => `${k} ×${n}`).join('  ')}`);
    for (const e of d.armTraps.slice(-6)) console.log(`               ${e.why} · ${e.info} · ${e.cls} lod ${e.lod} ${e.dist} m · ${e.how} · weapon ${e.weapon}${e.seat !== null ? ` seat ${e.seat}` : ''}${e.crouch ? ' crouch' : ''}${e.prone ? ' prone' : ''}${e.reload ? ' reload' : ''}${e.mv ? ` move ${e.mv}` : ''}${e.act ? ` act ${e.act}@${e.actU}` : ''} · vy ${e.vy} agl ${e.agl} · C${e.cpu} · ${e.map ?? ''} ${e.pos?.join(',') ?? ''}`);
  }
  if (d.titleHolds.length) console.log(`  title hold   gave up waiting on: ${d.titleHolds.map(([k, n]) => `${k} ×${n}`).join('  ')}`);
  if (d.events.length) console.log(`  events       ${d.events.map(([k, n]) => `${k} ×${n}`).join('  ')}`);
  for (const b of d.benches) printBench(b);
  console.log('');
}
const worst = slow.sort((a, b) => b.s.frames.p95 - a.s.frames.p95).slice(0, 10);
if (worst.length) {
  console.log('Slowest windows in game (frame p95):');
  const where = (v) => (v ? ` · at ${v.x},${v.z}${v.flag ? ` (${v.flagDist} m from ${v.flag})` : ''}${v.indoor ? ' indoors' : ''}` : '');
  for (const { name, level, s } of worst) console.log(`  ${s.frames.p95} ms p95, ${s.frames.fps ?? s.fps} fps · ${level ?? '?'} ${r1(s.hour)}h rain ${s.rain}${where(s.view)}${s.gpuFrameMs != null ? ` · GPU ${s.gpuFrameMs} ms a frame` : ''} · ${s.world?.soldiers} soldiers, ${s.world?.particles} particles, ${s.world?.lights} lights, ${s.world?.destroyed} destroyed${s.cpuProbe ? ` · probe ${s.cpuProbe} ms` : ''}${s.power ? ` · ${pw(s.power)}` : ''} · ${s.cpuTop} · ${name}`);
}
