#!/usr/bin/env node
// Quality governor bench: fieldkit/quality/governor.js against the controller shipped before it (tools/quality-baseline/) on modelled
// devices (fieldkit/quality/sim.js). Checks Phase 3's done criteria (docs/adaptive-plan.md) and prints a table.
//   node tools/bench-quality.js [--devices 400] [--secs 180] [--root <checkout>]
// --root: take the governor from another checkout, to compare.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const root = path.resolve(arg('root', path.join(path.dirname(new URL(import.meta.url).pathname), '..')));
const N = Number(arg('devices', 400)), SECS = Number(arg('secs', 180));
// (a checkout from before the rename has the engine at engine/)
const fk = fs.existsSync(path.join(root, 'fieldkit')) ? 'fieldkit/' : 'engine/';
const imp = (p) => import(pathToFileURL(path.join(root, p.replace(/^fieldkit\//, fk))).href);
const clock = { now: 0 };
performance.now = () => clock.now;   // both controllers read the sim's clock
const { play, rng, governorController } = await imp('fieldkit/quality/sim.js');
const { QualityGovernor } = await imp('fieldkit/quality/governor.js');
const { AdaptiveQuality } = await import(new URL('./quality-baseline/adaptive.js', import.meta.url).href);

// today's controller with Gridline's floors, fallback and frame gate (main.js), at a given cap
function today(D, cap) {
  const touch = D.cls !== 'desktop';
  const r = { dynScale: 1, relief: 0, q: {}, setRelief(l) { l = Math.max(0, Math.min(8, l)); if (l === this.relief) return false; this.relief = l; this.q.scaleFloor = l >= 8 ? 0.45 : undefined; return true; } };
  const a = new AdaptiveQuality({ target: () => r, auto: () => true, fixedScale: () => 1, capSetting: () => cap, touch,
    floorFor: (l, q) => (!touch ? (l >= 8 ? q.scaleFloor || 0.45 : 0.5) : l >= 8 ? q.scaleFloor || 0.45 : l >= 6 ? 0.6 : l >= 3 ? 0.72 : 0.85), fallback: { when: () => true, after: 15000 } });
  a.reset();
  let due = 0;
  return { tick: (now) => a.tick(now), draw: (now) => { const c = a.cap(); if (!(c > 0)) return true; const iv = 1000 / c; if (now < due - 1.5) return false; due = now - due > iv ? now + iv : due + iv; return true; },
    frame: (dt, w) => a.update(Math.min(0.1, dt / 1000), w), fps: () => a.cap(), view: () => ({ scale: r.dynScale, effect: r.relief, cpu: 0 }) };
}
function governor(D, opts = {}) {
  const G = new QualityGovernor({ device: D.cls, cpuLevels: opts.cpu ?? 5, now: () => clock.now, ...opts });
  return governorController(G, clock);
}
const run = (D, mk, o = {}) => { clock.now = 0; const ctl = mk(D); return { ...play(D, ctl, { secs: o.secs ?? SECS, seed: o.seed ?? 7, clock, watch: o.watch }), ctl }; };

// ---- the criteria ----
const fails = [];
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) fails.push(what); };
// devices that have to give something up to hold 60 (full quality costs ~21 ms of GPU)
const base = { phone: { cls: 'phone', hz: 60, out: 0.5, cpu: () => 7, gpu: (s, e) => 6 + 15 * s * s - 0.6 * e }, desktop: { cls: 'desktop', hz: 60, out: 0.3, cpu: () => 4, gpu: (s, e) => 5 + 16 * s * s - 0.5 * e } };
const hitchy = (D, ms, every) => { let next = every; return { ...D, cpu: (e, t) => { if (t >= next) { next += every; return ms; } return D.cpu(e, t); } }; };
for (const cls of ['phone', 'desktop']) {
  const calm = run(base[cls], governor);
  for (const [ms, every] of [[55, 2], [80, 5], [120, 10]]) {
    const h = run(hitchy(base[cls], ms, every), governor);
    check(h.scale >= calm.scale - 0.01 && h.effect <= calm.effect + 0.1 && h.cpu <= calm.cpu + 0.1, `${cls}: a ${ms} ms hitch every ${every} s changes nothing (${h.scale}/${h.effect}/C${h.cpu} vs ${calm.scale}/${calm.effect}/C${calm.cpu})`);
  }
  const ext = run({ ...base[cls], hz: 30 }, governor), ext60 = run({ ...base[cls], hzAt: (t) => (t < 60 ? 60 : 30) }, governor);
  check(ext.scale >= calm.scale - 0.02 && ext.effect <= calm.effect + 0.1, `${cls}: an outside 30 fps limit costs no quality (${ext.scale}/${ext.effect} vs ${calm.scale}/${calm.effect})`);
  check(ext60.scale >= calm.scale - 0.02 && ext60.effect <= calm.effect + 0.1, `${cls}: ... nor one that starts mid-game (${ext60.scale}/${ext60.effect})`);
  check(calm.changesPerMin <= 3, `${cls}: settled, at most 3 changes a minute (${calm.changesPerMin})`);
  // severe overload: at 60 s the GPU cost triples; relieved = the first half second after with under 22% late frames
  let onset = 60, relieved = null, win = [], t0 = onset;
  run({ ...base[cls], gpu: (s, e, t) => base[cls].gpu(s, e) * (t >= onset ? 3 : 1) }, governor, { secs: 120, watch: (t, v, dt) => {
    if (t < onset || relieved !== null) return;
    win.push(dt); if (t - t0 < 0.5) return;   // (the first half second after the onset counts too)
    t0 = t; const late = win.filter((d) => d > 1000 / 60 + 8).length / win.length; win = [];
    if (late < 0.22) relieved = t - onset;
  } });
  check(relieved !== null && relieved <= 2, `${cls}: severe overload relieved within 2 s (${relieved?.toFixed(2)} s)`);
}

// ---- random devices: how often each holds 55+ ----
const R = rng(90210), rows = { today: [], today60: [], governor: [] };
for (let i = 0; i < N; i++) {
  const cls = i % 2 ? 'phone' : 'desktop', hz = cls === 'desktop' && R() < 0.4 ? 120 : 60;
  const c = 2 + R() * R() * 34, a = 1 + R() * 12, b = 2 + R() * R() * 36, f = R() * 0.8, hitch = R() < 0.4 ? 2 + R() * 10 : 0;
  for (const kind in rows) {
    let next = hitch || 1e9;
    const D = { cls, hz, out: 0.4, cpu: (e, t) => { if (t >= next) { next += hitch; return c + 50; } return c * (1 - 0.005 * e); }, gpu: (s, e) => a * (1 - f * e / 8) + b * s * s, cpuGain: kind === 'governor' ? 0.08 : 0 };
    const mk = kind === 'governor' ? governor : (d) => today(d, kind === 'today60' ? 60 : cls === 'desktop' ? 40 : 30);
    rows[kind].push({ ...run(D, mk, { seed: i }), cls, dev: { hz, c: +c.toFixed(1), a: +a.toFixed(1), b: +b.toFixed(1), f: +f.toFixed(2), hitch: +hitch.toFixed(1) } });
  }
}
console.log('\nrandom devices', N, '·', SECS, 's each');
console.log('class    controller  fps    55+    <28    uneven  scale  effect  cpu   changes/min');
const share = {};
for (const cls of ['phone', 'desktop']) for (const k in rows) {
  const r = rows[k].filter((x) => x.cls === cls), m = (f) => r.reduce((s, x) => s + f(x), 0) / r.length;
  share[cls + k] = m((x) => (x.fps >= 55 ? 1 : 0));
  console.log(`${cls.padEnd(8)} ${k.padEnd(11)} ${m((x) => x.fps).toFixed(1).padStart(5)}  ${(100 * share[cls + k]).toFixed(0).padStart(4)}%  ${(100 * m((x) => (x.fps < 28 ? 1 : 0))).toFixed(0).padStart(4)}%  ${m((x) => x.uneven).toFixed(1).padStart(5)}%  ${m((x) => x.scale).toFixed(2).padStart(5)}  ${m((x) => x.effect).toFixed(1).padStart(6)}  ${m((x) => x.cpu).toFixed(1).padStart(4)}  ${m((x) => x.changesPerMin).toFixed(1).padStart(6)}`);
}
if (process.argv.includes('--losers')) for (let i = 0; i < N; i++) if (rows.governor[i].fps < 55 && rows.today60[i].fps >= 55) console.log('loser', rows.governor[i].cls, JSON.stringify(rows.governor[i].dev), 'gov', rows.governor[i].fps, rows.governor[i].scale, rows.governor[i].effect, 'C' + rows.governor[i].cpu, '| today60', rows.today60[i].fps, rows.today60[i].scale, rows.today60[i].effect);
for (const cls of ['phone', 'desktop']) check(share[cls + 'governor'] >= share[cls + 'today60'], `${cls}: 55+ at least as often as today at a 60 cap (${(100 * share[cls + 'governor']).toFixed(0)}% vs ${(100 * share[cls + 'today60']).toFixed(0)}%)`);
console.log(fails.length ? `\n${fails.length} criteria failed` : '\nall criteria met');
process.exitCode = fails.length ? 1 : 0;
