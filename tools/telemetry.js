// Sums up the performance telemetry players' devices sent (server/telemetry.js: telemetry/<day>.jsonl).
//
//   npm run telemetry [-- --dir telemetry --days 7 --device iphone --level east-glen --json]
//
// Per device model (the GPU string with the OS and browser from the user agent): sessions, samples, frame time
// (p50 / p95 / p99 of every window, hitches over 50 ms a minute), fps, the CPU stages that cost the most, the GPU
// passes (where the browser times them), the quality Auto settled on, and what was lost (graphics resets, kicks).
// Then the slowest windows overall, with what was on screen, to go and stand there.
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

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

export function deviceName(d) {
  const ua = d.ua || '';
  const os = /iPhone OS ([\d_]+)/.exec(ua)?.[1] ? `iOS ${/iPhone OS ([\d_]+)/.exec(ua)[1].replace(/_/g, '.')}`
    : /iPad|Macintosh/.test(ua) && d.touch > 1 ? `iPadOS ${/Version\/([\d.]+)/.exec(ua)?.[1] ?? ''}`.trim()
    : /Android ([\d.]+)/.exec(ua) ? `Android ${/Android ([\d.]+)/.exec(ua)[1]}` : /Mac OS X/.test(ua) ? 'macOS' : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : '?';
  const kind = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) || (/Macintosh/.test(ua) && d.touch > 1) ? 'iPad' : d.cls || '';
  const browser = /CriOS|Chrome\//.test(ua) ? 'Chrome' : /FxiOS|Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : '?';
  return `${kind} · ${os} · ${browser}${d.standalone ? ' (app)' : ''} · ${d.gpu || '?'} · ${d.screen?.join('x') ?? '?'}@${d.dpr}x`;
}

// gameplay samples carry their mode (play / deploy / title; older ones only inGame); a benchmark's are never among them
const inPlay = (s) => (s.mode ? s.mode === 'play' || s.mode === 'deploy' : s.inGame);
const median = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };
const mode = (a) => { const m = new Map(); for (const v of a) m.set(v, (m.get(v) || 0) + 1); return [...m].sort((x, y) => y[1] - x[1])[0]?.[0] ?? null; };
const r1 = (v) => (v === null || v === undefined ? '-' : Math.round(v * 10) / 10);

const groups = new Map();
const slow = [];
for (const b of batches) {
  if (levelFilter && !String(b.level?.key ?? '').toLowerCase().includes(levelFilter)) continue;
  const name = deviceName(b.device || {});
  if (devFilter && !name.toLowerCase().includes(devFilter)) continue;
  const g = groups.get(name) || { name, sessions: new Set(), samples: [], events: [], benches: [] };
  groups.set(name, g);
  g.sessions.add(b.session);
  if (b.kind === 'bench') { g.benches.push({ at: b.at, level: b.level?.key, ...b.bench }); continue; }
  for (const e of b.events || []) g.events.push(e);
  for (const s of b.samples || []) {
    g.samples.push(s);
    if (inPlay(s) && s.frames) slow.push({ name, level: s.net?.level ?? b.level?.key, s });
  }
}

const summary = [...groups.values()].map((g) => {
  const inGame = g.samples.filter(inPlay), play = inGame.length ? inGame : g.samples, cpu = new Map(), gpu = new Map(), quality = new Map();
  for (const s of play) {
    for (const [k, v] of Object.entries(s.msPerFrame || {})) (cpu.get(k) || cpu.set(k, []).get(k)).push(v);
    for (const part of String(s.gpuTop || '').split(', ').filter(Boolean)) { const m = /^(.*) ([\d.]+)$/.exec(part); if (m) (gpu.get(m[1]) || gpu.set(m[1], []).get(m[1])).push(Number(m[2])); }
    const q = `${s.size} ${s.preset ?? ''}${s.relief ? ` -${s.relief}` : ''} C${s.cpuLevel ?? '?'} @${s.gov?.fps ?? '?'}`;
    quality.set(q, (quality.get(q) || 0) + 1);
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
    cpuMs: median(play.map((s) => s.cpuMs)), cpuTop: top(cpu, 6), renderTop: topR(cpu, 6), gpuTop: top(gpu, 6),
    heapMB: median(play.map((s) => s.heapMB).filter((v) => v != null)), longTasksPerMin: mins ? play.reduce((a, s) => a + (s.longTasks || 0), 0) / mins : null,
    quality: [...quality].sort((a, b) => b[1] - a[1]).slice(0, 3), why: mode(play.map((s) => s.gov?.why).filter(Boolean)),
    benches: g.benches,
    events: Object.entries(g.events.reduce((a, e) => ({ ...a, [e.kind]: (a[e.kind] || 0) + 1 }), {})),
  };
}).sort((a, b) => b.playing - a.playing);

// a benchmark's results (the title's Benchmark button, or BF.bench / benchSteps / report from the console)
function printBench(b) {
  console.log(`  benchmark    ${b.at?.slice(0, 16).replace('T', ' ')} · ${b.source}${b.kind ? ` ${b.kind}` : ''} · ${b.where ?? ''} ${b.level ?? ''} · ${b.quality ?? ''}`);
  const views = b.views || [], sizes = [...new Set(views.map((v) => v.size))];
  for (const z of sizes) console.log(`    ${z.padEnd(10)} ${views.filter((v) => v.size === z).map((v) => `${v.view} ${v.frame} ms${Object.keys(v.cost || {}).length ? ` (${Object.entries(v.cost).sort((x, y) => y[1] - x[1]).slice(0, 3).map(([k, ms]) => `${k} ${ms}`).join(', ')})` : ''}`).join('  ')}`);
  if (b.steps?.rows) console.log(`    steps      ${b.steps.rows.map((r) => `${r.step}:${r.frame}`).join(' ')}${b.steps.flat?.length ? ` · no cheaper than the one above: ${b.steps.flat.join(', ')}` : ''}`);
  if (b.report?.high1080) console.log(`    report     ${Object.entries(b.report.high1080).map(([k, r]) => `${k} ${r.frame} ms`).join('  ')}`);
}

if (args.includes('--json')) { console.log(JSON.stringify({ since, devices: summary, slowest: slow.sort((a, b) => b.s.frames.p95 - a.s.frames.p95).slice(0, 20) }, null, 2)); process.exit(0); }

console.log(`${batches.length} batches since ${since} from ${dir}\n`);
for (const d of summary) {
  console.log(`■ ${d.device}`);
  console.log(`  ${d.sessions} sessions · ${d.samples} samples (${d.playing} in game)`);
  if (!d.counted) { for (const b of d.benches) printBench(b); console.log(''); continue; }
  if (!d.playing) console.log('  (title screen only: the battle in the background)');
  console.log(`  fps ${r1(d.fps)} · frame p50 ${d.frameP50} ms, p95 ${d.frameP95}, p99 ${d.frameP99} · ${r1(d.hitchesPerMin)} hitches/min · CPU ${r1(d.cpuMs)} ms/frame${d.heapMB ? ` · heap ${d.heapMB} MB` : ''}${d.longTasksPerMin != null && d.longTasksPerMin > 0 ? ` · ${r1(d.longTasksPerMin)} long tasks/min` : ''}`);
  console.log(`  CPU stages   ${d.cpuTop.map(([k, v]) => `${k} ${r1(v)}`).join('  ')}`);
  if (d.renderTop.length) console.log(`  render CPU   ${d.renderTop.map(([k, v]) => `${k.slice(2)} ${r1(v)}`).join('  ')}`);
  if (d.gpuTop.length) console.log(`  GPU passes   ${d.gpuTop.map(([k, v]) => `${k} ${r1(v)}`).join('  ')}`);
  console.log(`  Auto chose   ${d.quality.map(([q, n]) => `${q} (${n})`).join(' · ')}${d.why ? ` · limited by ${d.why}` : ''}`);
  if (d.events.length) console.log(`  events       ${d.events.map(([k, n]) => `${k} ×${n}`).join('  ')}`);
  for (const b of d.benches) printBench(b);
  console.log('');
}
const worst = slow.sort((a, b) => b.s.frames.p95 - a.s.frames.p95).slice(0, 10);
if (worst.length) {
  console.log('Slowest windows in game (frame p95):');
  for (const { name, level, s } of worst) console.log(`  ${s.frames.p95} ms p95, ${s.frames.fps ?? s.fps} fps · ${level ?? '?'} ${r1(s.hour)}h rain ${s.rain} · ${s.world?.soldiers} soldiers, ${s.world?.particles} particles, ${s.world?.lights} lights, ${s.world?.destroyed} destroyed · ${s.cpuTop} · ${name}`);
}
