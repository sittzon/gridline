// The quality governor (fieldkit/quality/) on modelled devices (sim.js) and recorded traces
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { QualityGovernor, Pacer, Meter, fitRefresh, deviceProfile, TraceRecorder, replay, policyFor } from '../quality/index.js';
import { play, governorController, rng } from '../quality/sim.js';

const clock = { now: 0 };
const gov = (o = {}) => new QualityGovernor({ cpuLevels: 5, now: () => clock.now, ...o });
const run = (D, G, secs = 120, watch) => { clock.now = 0; return play(D, governorController(G, clock), { secs, clock, watch }); };
// a phone that has to give up some effects to hold 60
const phone = { cls: 'phone', hz: 60, out: 0.5, cpu: () => 7, gpu: (s, e) => 6 + 15 * s * s - 0.6 * e };

test('pacer: tiers are whole divisors of the refresh, and a busy thread does not hide a 120 Hz display', () => {
  const p = new Pacer();
  assert.deepEqual(p.tiers().map(Math.round), [60, 30]);
  let t = 0;
  for (let i = 0; i < 240; i++) { t += i % 2 ? 1000 / 60 : 1000 / 40; p.tick(t); }   // 16.7 and 25 ms: two and three refreshes
  assert.equal(Math.round(1000 / p.vsync), 120);
  assert.deepEqual(p.tiers().map(Math.round), [60, 40, 30]);
  assert.deepEqual(new Pacer({ vsync: 1000 / 144 }).tiers().map(Math.round), [48, 36], '144 Hz');
  assert.deepEqual(new Pacer({ vsync: 1000 / 50 }).tiers().map(Math.round), [50], 'a 50 Hz display');
  p.limit = 1000 / 30;
  assert.deepEqual(p.tiers().map(Math.round), [30], 'an outside limit');
});

test('pacer: a desktop can hold 60 between whole divisors and retain the even fallback', () => {
  for (const [hz, fallback] of [[100, 50], [144, 48], [165, 55]]) {
    const vsync = 1000 / hz, slot = 1000 / 60;
    const p = new Pacer({ vsync, fractionalCap: true });
    const m = new Meter();
    assert.deepEqual(p.tiers().slice(0, 2).map(Math.round), [60, fallback]);
    let frames = 0, last = 0;
    for (let i = 0; i < hz * 6; i++) {
      const now = 1000 + i * vsync;
      if (!p.gate(now, p.tiers()[0])) continue;
      if (frames++) m.push(now, now - last, 4);
      last = now;
      const w = m.take(now, slot, vsync);
      if (w) assert.equal(w.late, 0, `ordinary cadence at ${hz} Hz`);
    }
    assert.equal(frames, 360);
    p.limit = 1000 / 30;
    assert.deepEqual(p.tiers().map(Math.round), [30], 'browser cap still wins');

    const stalled = new Meter();
    for (let i = 1; i <= fallback * 6; i++) {
      stalled.push(i * 1000 / fallback, 1000 / fallback, 4);
      stalled.take(i * 1000 / fallback, slot, vsync);
    }
    const pressure = stalled.hist.reduce((n, [late]) => n + late, 0);
    assert.ok(pressure >= 5, `the even ${fallback} fps rate misses the 60 fps target`);
  }
  assert.equal(new Pacer({ vsync: 1000 / 120, fractionalCap: true }).tiers().length, 3, '60 is already even');
});

test('pacer: a refresh whose timestamp comes early is still the refresh the frame is due on', () => {
  // 120 Hz, drawing 60: every fifth refresh or so arrives 1.6-2.3 ms early (its interval 6-6.7 ms, the next 10-10.7),
  // as Chromium's do on a Mac. The frame must still go out on it: every drawn interval a slot, none read late.
  const V = 1000 / 120, slot = 1000 / 60, p = new Pacer({ vsync: V }), m = new Meter();
  let r = 11; const rnd = () => ((r = (r * 16807) % 2147483647) / 2147483647);
  let frames = 0, last = 0, late = 0, longest = 0;
  for (let i = 0; i < 120 * 30; i++) {
    const now = 1000 + i * V - (i % 5 === 3 ? 1.6 + rnd() * 0.7 : 0);
    if (!p.gate(now, 60)) continue;
    if (frames++) { m.push(now, now - last, 3); longest = Math.max(longest, now - last); }
    last = now;
    const w = m.take(now, slot, V);
    if (w) late += w.late;
  }
  assert.equal(late, 0, 'no frame read late');
  assert.ok(longest < slot + V * 0.35, `the longest interval ${longest.toFixed(1)} ms`);
  assert.ok(Math.abs(frames - 1800) <= 1, `60 fps held (${frames} frames in 30 s)`);
});

// a display's refresh times, with a frame callback late by up to `late` ms and a busy thread skipping refreshes
// (skip(i): how many refreshes the i-th interval spans); seeded, so the tests are fixed
function stamps(hz, n, { late = 1, skip = () => 1, seed = 7 } = {}) {
  let r = seed; const rnd = () => ((r = (r * 16807) % 2147483647) / 2147483647);
  const out = []; let k = 0;
  for (let i = 0; i < n; i++) { k += skip(i, rnd); out.push(k * 1000 / hz + rnd() * late); }
  return out;
}

test('pacer: the grid fit finds the refresh through late callbacks and skipped refreshes', () => {
  const hzOf = (ts) => Math.round(1000 / fitRefresh(ts));
  for (const hz of [60, 75, 90, 100, 120, 144, 165, 240]) assert.equal(hzOf(stamps(hz, 61)), hz, `${hz} Hz`);
  // frame times at a rate no display runs: on a display's grid that display (48 and 72 fps are every third and second
  // refresh of 144 Hz, 50 every second of 100), on none nothing - a frame rate under load, not a refresh
  for (const [fps, hz] of [[48, 144], [72, 144], [50, 100]]) assert.equal(hzOf(stamps(fps, 61)), hz, `${fps} fps: ${hz} Hz`);
  assert.equal(fitRefresh(stamps(1000 / 18, 61)), 0, '55.56 Hz: none');
  // 60 Hz with the GPU busy: one and two refreshes a frame, callbacks late by up to 3 ms - never 90 or 120
  assert.equal(hzOf(stamps(60, 61, { late: 3, skip: (i, r) => (r() < 0.5 ? 1 : 2) })), 60);
  assert.equal(hzOf(stamps(60, 61, { late: 3, skip: (i) => (i % 3 ? 1 : 2) })), 60);
  // 120 Hz, the thread busy for 2 and 3 refreshes: 120, not 60
  assert.equal(hzOf(stamps(120, 61, { skip: (i) => (i % 2 ? 2 : 3) })), 120);
  // 144 Hz busy for 3 refreshes a frame (48 fps): no display runs at 48, so 144
  assert.equal(hzOf(stamps(144, 61, { skip: () => 3 })), 144);
  // 60 Hz with callbacks either on time or a fixed few ms late (on a finer grid they'd sit strictly): still 60
  for (const lateMs of [4, 5.5]) {
    let r = 99; const rnd = () => ((r = (r * 16807) % 2147483647) / 2147483647);
    const ts = []; let k = 0;
    for (let i = 0; i < 61; i++) { k += rnd() < 0.4 ? 2 : 1; ts.push(k * 1000 / 60 + (rnd() < 0.5 ? lateMs + rnd() : rnd() * 0.5)); }
    assert.equal(hzOf(ts), 60, `${lateMs} ms late`);
  }
  // times that sit on no grid: nothing
  let t = 0; const odd = []; for (let i = 0; i < 61; i++) odd.push(t += 11 + (i * 7919 % 13));
  assert.equal(fitRefresh(odd), 0);
});

test('pacer: Safari-like windows on 60 Hz never move it to 90 Hz, and a 60 Hz display read as 90 Hz comes back', () => {
  const p = new Pacer();
  const ts = stamps(60, 60 * 20, { late: 4, skip: (i, r) => (r() < 0.6 ? 1 : 2) });
  for (const t of ts) p.tick(t);
  assert.equal(Math.round(1000 / p.vsync), 60);
  const q = new Pacer({ vsync: 1000 / 90 });   // (as Safari's timestamps once had it)
  for (const t of stamps(60, 60 * 4, { late: 4, skip: (i, r) => (r() < 0.6 ? 1 : 2) })) q.tick(t);
  assert.equal(Math.round(1000 / q.vsync), 60);
  assert.deepEqual(q.tiers().map(Math.round), [60, 30]);
});

test('pacer: a phone GPU-bound at ~18 ms a frame keeps its 60 Hz display, never reads it as 55.56 Hz', () => {
  // (as an iPhone at 60 fps on QA had it: frames ~18 ms apart, the intervals' estimate 18 ms - near no display rate,
  // it had been taken as a refresh a little slower than 60 and the game paced to 56 fps)
  let seed = 7; const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const p = new Pacer();
  let t = 1000;
  for (let i = 0; i < 60 * 12; i++) { t += 17.6 + 0.8 * r(); p.tick(t); }
  assert.equal(Math.round(1000 / p.vsync), 60);
  assert.deepEqual(p.tiers().map(Math.round), [60, 30]);
});

test('pacer: a phone GPU-bound at ~21 ms a frame, its timestamps jittery, keeps its 60 Hz display', () => {
  // (as an iPhone reported: intervals of 15-29 ms off any grid, read as 48, 45.45 and 41.67 Hz and paced to that)
  let seed = 3; const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const p = new Pacer();
  let t = 1000;
  for (let i = 0; i < 60 * 12; i++) { t += 15 + 14 * (r() + r()) / 2; p.tick(t); }
  assert.equal(Math.round(1000 / p.vsync), 60);
  assert.deepEqual(p.tiers().map(Math.round), [60, 30]);
});

test('meter: 40 fps on 60 Hz alternating one and two refreshes is on time; every frame two refreshes is late', () => {
  const V = 1000 / 60, slot = 25;
  const m = new Meter({ windowMs: 0, minFrames: 1 });
  for (let i = 0; i < 40; i++) m.push(i, i % 2 ? V : 2 * V, 3);
  assert.equal(m.take(1000, slot, V).late, 0);
  for (let i = 0; i < 40; i++) m.push(i, 2 * V, 3);
  assert.ok(m.take(2000, slot, V).miss);
  for (let i = 0; i < 40; i++) m.push(i, V, 3);   // and 60 fps on 60 Hz as before
  assert.equal(m.take(3000, V, V).late, 0);
});

test('pacer: a jittery 120 Hz display reads as 120 Hz and keeps 60 fps; a refresh read a hair fast still offers 60', () => {
  // the intervals a ProMotion display gave in a browser: mostly 8.0-8.5 ms, a tail either side (the low quarter: 7.9 ms)
  const J = [8.3, 8.4, 8.3, 8.2, 8.0, 7.9, 8.4, 8.3, 10.2, 8.1, 6.7, 9.6, 8.5, 8.3, 7.3, 8.4, 6.9, 8.3, 10.0, 8.4];
  const p = new Pacer();
  let t = 0;
  for (let i = 0; i < 240; i++) { t += J[i % J.length]; p.tick(t); }
  assert.equal(Math.round(1000 / p.vsync), 120);
  assert.deepEqual(p.tiers().map(Math.round), [60, 40, 30]);
  const q = new Pacer({ vsync: 7.9 });   // (as it was measured before: 126.6 Hz, whose divisors are 63, 42 and 32)
  assert.equal(Math.round(q.tiers()[0]), 60, 'the cap, not 42');
});

test('pacer: a 120 Hz display once read as 240 Hz comes back to 120 Hz; a busy thread on a 240 Hz one keeps it', () => {
  const p = new Pacer({ vsync: 1000 / 240 });   // (a burst of quick callbacks was taken as the refresh)
  let t = 0;
  const steady = [8.3, 8.4, 8.3, 8.2, 8.3, 8.4, 8.3, 8.5, 8.3, 8.1];   // the intervals the display then gave
  for (let i = 0; i < 60 * 9; i++) { t += steady[i % steady.length]; p.tick(t); }
  assert.equal(Math.round(1000 / p.vsync), 120);
  assert.deepEqual(p.tiers().map(Math.round), [60, 40, 30]);
  const b = new Pacer({ vsync: 1000 / 240 });   // a real 240 Hz display, the thread busy for 2 or 3 refreshes a frame
  t = 0;
  for (let i = 0; i < 60 * 9; i++) { t += (i % 3 ? 2 : 3) * (1000 / 240); b.tick(t); }
  assert.equal(Math.round(1000 / b.vsync), 240);
});

test('governor: settles, and an isolated hitch changes nothing', () => {
  clock.now = 0; const calm = run(phone, gov({ device: 'phone' }));
  let next = 2;
  const h = run({ ...phone, cpu: (e, t) => { if (t >= next) { next += 2; return 70; } return 7; } }, gov({ device: 'phone' }));
  assert.ok(calm.fps > 58, `holds 60 (${calm.fps})`);
  assert.ok(calm.changesPerMin <= 3, `settled (${calm.changesPerMin}/min)`);
  assert.ok(Math.abs(h.effect - calm.effect) <= 0.2, `settled at the same step (${h.effect} / ${calm.effect}: a trial of another for a second or two apart)`);
  assert.deepEqual([h.scale, h.cpu], [calm.scale, calm.cpu]);
});

test('governor: an outside 30 fps limit is probed, taken as the pace, and costs no quality', () => {
  let ext = null;
  const G = gov({ device: 'phone', onExternal: (f) => { ext = f; } });
  const calm = run(phone, gov({ device: 'phone' }));
  const o = run({ ...phone, hzAt: (t) => (t < 40 ? 60 : 30) }, G);
  assert.equal(ext, 30);
  assert.equal(Math.round(G.fps), 30);
  assert.ok(o.scale >= calm.scale - 0.02 && o.effect <= calm.effect + 0.1, `${o.scale}/${o.effect} vs ${calm.scale}/${calm.effect}`);
});

test('governor: a browser cap whose frames come unevenly is found from its callbacks, from a 30 fps start', () => {
  // iOS Low Power Mode on a 60 Hz display: callbacks at most 30 a second, off the refresh grid, and a slowed CPU whose
  // frames now and then take longer than that (35-45 ms) - neither steady nor well over 30 fps's slot, so the probe
  // for steady intervals never ran, and Auto went on trying 60 fps and stepping the GPU down for nothing
  let seed = 5; const R = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const D = { cls: 'phone', hz: 60, out: 0.5, serial: true, capAt: () => 30, cpu: () => 9 * (0.7 + 0.8 * R() ** 2) + (R() < 0.15 ? 14 + 8 * R() : 0), gpu: () => 10 };
  let ext = null;
  const G = gov({ device: 'phone', onExternal: (f) => { ext = f; } });
  G.k = 1;   // (a saved profile's 30 fps)
  run(D, G, 120);
  assert.equal(ext, 30);
  assert.equal(Math.round(1000 / G.pacer.limit), 30);
  assert.equal(G.pacer.tiers().length, 1);
});

test('governor: a phone a little too slow for 30 fps is not taken for one with an outside limit', () => {
  // 36-37 ms a frame at the best step, 20 at the lowest, paced to 30 on a 60 Hz display: the gate shows 33 ms at best
  const D = { cls: 'phone', hz: 60, out: 0.5, serial: true, offGrid: true, cpu: () => 6, gpu: (s, e) => 14 + 18 * s * s - 1.0 * e };
  const said = [], G = gov({ device: 'phone', onExternal: (f) => said.push(f) });
  G.k = 1; G.g = 0;
  const o = run(D, G, 240);
  assert.deepEqual(said, []);
  assert.equal(G.pacer.limit, 0);
  assert.ok(G.log.some((l) => l.why === 'gpu-bound (probe)'), 'the probe ran');
  assert.ok(o.fps > 29, `${o.fps} fps`);   // (26 at the best step, each frame 38 ms: none late by itself, and Auto had stayed there)
  assert.ok(o.effect > 1 && o.changesPerMin < 8, `${o.effect} effects given up, ${o.changesPerMin} changes a minute`);
});

test('meter: frames each a little long lose frames, though none is late by itself; a hitch among good ones does not', () => {
  const V = 1000 / 60, S = 2 * V, run = (dts) => { const m = new Meter(); let t = 0; const out = []; for (const dt of dts) { t += dt; m.push(t, dt, 5); const w = m.take(t, S, V); if (w) out.push(w); } return out; };
  const slow = run(Array(150).fill(38)), fine = run(Array(150).fill(33.8)), one = run(Array.from({ length: 150 }, (_, i) => (i === 70 ? 180 : 33.3)));
  assert.ok(slow.at(-1).miss && slow.at(-1).late >= 1, `38 ms: ${slow.at(-1).late} of ${slow.at(-1).n} late`);
  assert.ok(fine.every((w) => !w.miss && w.late === 0), '33.8 ms');
  assert.ok(one.every((w) => !w.miss && w.steadyLate === 0), 'a hitch');
});

test('governor: a phone whose frames take 24 ms whatever it draws is paced to 30 fps, not to a 42 fps limit', () => {
  const R = rng(11), D = { cls: 'phone', hz: 60, out: 0.5, serial: true, offGrid: true, cpu: () => 3 + 2 * R(), gpu: () => 17 + 5 * R() };
  const said = [], G = gov({ device: 'phone', onExternal: (f) => said.push(f) });
  run(D, G, 240);
  assert.deepEqual(said, []);
  assert.equal(Math.round(G.fps), 30);
});

test('governor: severe overload is relieved within 2 s', () => {
  let relieved = null, win = [], t0 = 30;
  run({ ...phone, gpu: (s, e, t) => phone.gpu(s, e) * (t >= 30 ? 3 : 1) }, gov({ device: 'phone' }), 60, (t, v, dt) => {
    if (t < 30 || relieved !== null) return;
    win.push(dt); if (t - t0 < 0.5) return;
    t0 = t; if (win.filter((d) => d > 24).length / win.length < 0.22) relieved = t - 30; win = [];
  });
  assert.ok(relieved !== null && relieved <= 2, `relieved after ${relieved} s`);
});

test('governor: CPU-bound moves the CPU level, never the resolution', () => {
  const G = gov({ device: 'phone' });
  const o = run({ ...phone, cpu: () => 19, gpu: () => 4 }, G);
  assert.ok(o.fps > 57, `60 held by the CPU levels (${o.fps})`);
  assert.ok(o.cpu >= 2, `C${o.cpu}`);
  assert.equal(o.scale, 1);
});

test('governor: frames far longer than the work over the slot are the GPU\'s (a weak desktop GPU at 5 fps)', () => {
  // a Chromebook in the field: 30-40 ms of the page's own work, frames ~150-200 ms apart. Taken as CPU-bound, every
  // CPU level went and then the rate, at 4-5 fps for minutes, before its GPU step moved at all
  const D = { cls: 'desktop', hz: 60, cpu: () => 34, gpu: (s, e) => 260 * s * s * (1 - e / 11) };
  const G = gov({ device: 'desktop' }), start = G.g;
  let at = null;
  run(D, G, 60, (t) => { if (at === null && G.g >= G.P.keep) at = t; });
  assert.ok(at !== null && at < 20, `GPU steps down to keep within 20 s (${at} s; from ${start})`);
});

test('governor: CPU moves that buy nothing at a few frames a second send the next moves to the GPU', () => {
  // work a good part of each frame (CPU-bound by every measure) but the CPU levels save nothing and the GPU holds the
  // frames: at ~6 fps a window takes seconds, and the two moves without gain were never counted
  const D = { cls: 'desktop', hz: 60, cpuGain: 0, cpu: () => 70, gpu: (s, e) => 240 * s * s * (1 - e / 11) };
  const G = gov({ device: 'desktop', cpuGain: 0 }), start = G.g;
  run(D, G, 60);
  assert.ok(G.g > start + 2, `the GPU track moved (step ${G.g}, from ${start}; C${G.c})`);
});

test('governor: pinned tracks never move', () => {
  const G = gov({ device: 'desktop', pins: () => ({ fps: 30, gpu: 0 }) });
  run({ ...phone, cls: 'desktop', gpu: () => 40 }, G, 30);
  assert.equal(Math.round(G.fps), 30);
  assert.equal(G.g, 0);
});

test('governor: minimum graphics can reserve CPU headroom until graphics recover', () => {
  const policy = { steps: [[1, 0], [0.5, 1]], keep: 1, trial: 0, start: 0, cpuAtGpuFloor: 3 };
  const G = gov({ device: 'phone', policy });
  const quiet = { work: 4, late: 0, n: 30, longShare: 0 };
  G.decide({ miss: true, work: 4, share: 0.7 }, 0);
  assert.deepEqual([G.g, G.c], [1, 3]);
  G.next.g1 = Infinity;
  for (let n = 1; n <= 6; n++) G.decide(quiet, n * 1000);
  assert.deepEqual([G.g, G.c, G.trial], [1, 3, null]);
  G.next.g1 = 0;
  for (let n = 7; n <= 12; n++) G.decide(quiet, n * 1000);
  assert.equal(G.g, 0);
  assert.ok(G.c < 3);

  const pinned = gov({ device: 'phone', policy: { ...policy, start: 1 }, pins: () => ({ cpu: 0 }) });
  assert.equal(pinned.c, 0);
});

test('governor: late with nothing left to give up in the picture, the page\'s own work goes down where the two add up', () => {
  const late = { miss: true, work: 6, mid: 37, steady: 0.5, share: 1 }, quiet = { work: 4, late: 0, n: 30, longShare: 0 };
  const one = { steps: [[0.5, 0]], keep: 0, trial: 0, start: 0 };   // (both dials pinned)
  const G = gov({ device: 'phone', policy: { ...one, cpuIfLate: 3 } }); G.c = 0;
  G.decide(late, 0); assert.deepEqual([G.g, G.c], [0, 3]);
  G.decide(late, 1000); assert.equal(G.c, 3, 'and no further');
  for (let n = 2; n <= 8 && G.c === 3; n++) G.decide(quiet, n * 1000);
  assert.equal(G.c, 2, 'given back a level at a time when there is room');
  const D = gov({ device: 'desktop', policy: one }), c = D.c; D.decide(late, 0); assert.equal(D.c, c, 'only where the policy says so');
  const P = gov({ device: 'phone', policy: { ...one, cpuIfLate: 3 }, pins: () => ({ cpu: 1 }) }); P.decide(late, 0); assert.equal(P.c, 1, 'a pinned level stays');
});

test('governor: the steps past keep are taken only when the picture there costs more than it is worth (P.enough)', () => {
  const policy = { steps: [[1, 0], [0.7, 0], [0.5, 0], [0.4, 0]], keep: 1, trial: 0, start: 1, cpuIfLate: 3, enough: 0.12 }, S = 1000 / 30;
  const w = (over, more = {}) => ({ miss: true, fast: true, late: 4, steadyLate: 4, n: 15, kept: 15, over: 15 * S * over, work: 6, mid: S * (1 + over), steady: 0.5, share: 0.5, longShare: 0.27, steadyLongShare: 0.27, tail: S, ...more });
  const at = (extra = {}) => { const G = gov({ device: 'phone', policy: { ...policy, ...extra }, pins: () => ({ fps: 30 }) }); G.k = 1; G.c = 0; G.probedAt = 0; G.probeWait = 1e9; return G; };
  const G = at();
  for (let n = 0; n < 60; n++) G.decide(w(0.06), n * 500);
  assert.deepEqual([G.g, G.c], [1, 3], '28 fps: the page does less, the picture stays');
  const bare = at({ enough: 0 }); bare.decide(w(0.06), 0); assert.equal(bare.g, 2, 'without it one slow window was enough');
  const slow = at(); let n = 0;
  while (slow.g === 1 && n < 40) slow.decide(w(0.2), n++ * 500);
  assert.equal(slow.g, 2, '25 fps'); assert.ok(n >= 9 && n <= 16, `after ~5 s of it: ${n} windows`);
  const far = at(); for (let i = 0; i < 4; i++) far.decide(w(0.7, { tail: S * 1.7 }), i * 500);
  assert.ok(far.g > 1, 'far too slow: at once');
  // back up to keep though a few frames come late there, no further
  const quiet = { late: 0, steadyLate: 0, n: 15, kept: 15, over: 0, work: 5, mid: S, longShare: 0, steadyLongShare: 0 };
  let t = 1e5; for (let i = 0; i < 80 && !(slow.g === 1 && !slow.trial); i++) slow.decide(slow.g === 1 ? w(0.06) : quiet, t += 500);
  assert.equal(slow.g, 1); assert.ok(!slow.trial, 'held');
});

test('governor: the outside-limit probe leaves CPU detail alone', () => {
  const policy = { steps: [[1, 0], [0.5, 1]], keep: 1, trial: 0, start: 0, cpuAtGpuFloor: 3 };
  for (const [start, cpu, floor] of [[0, 2, 0], [1, 3, 3]]) {
    const G = gov({ device: 'phone', policy: { ...policy, start } });
    G.decide({ miss: true, work: 4, mid: 33, steady: 1, share: 1 }, 0);
    assert.ok(G.probe);
    assert.deepEqual([G.g, G.c, G.cpuFloor], [1, cpu, floor]);
    G.decide({ mid: 33 }, 1000);
    assert.deepEqual([G.g, G.c, G.cpuFloor], [start, cpu, floor]);
  }
});

test('governor: held frames are not judged', () => {
  const G = gov({ device: 'phone' }), g0 = G.g;
  clock.now = 0;
  for (let i = 0; i < 600; i++) { clock.now += 50; G.tick(clock.now); G.frame(50, 2, { hold: true }); }
  assert.equal(G.g, g0);
});

test('governor: the settled state is saved and the next session starts a step below it', () => {
  const store = new Map(), storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  const profile = deviceProfile({ storage, id: 'phone|test gpu' });
  const G = gov({ device: 'phone', profile });
  run(phone, G, 120);
  const saved = profile.load();
  assert.ok(saved && saved.fps === 60, JSON.stringify(saved));
  const H = gov({ device: 'phone', profile });
  assert.equal(H.g, Math.min(H.P.steps.length - 1, saved.gpu + 1));
});

// a device whose GPU can't draw a frame in 60's slot at any step, its own work light (as a phone held by its browser's
// overhead looks to the page, or a laptop's GPU at 30-37 ms a frame)
const stuck30 = { cls: 'phone', hz: 60, out: 0.5, cpu: () => 5, gpu: () => 22 };
test('governor: a failed faster rate\'s wait is kept for the next session, at half', () => {
  const store = new Map(), storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  const profile = deviceProfile({ storage, id: 'phone|stuck' });
  const G = gov({ device: 'phone', profile });
  run(stuck30, G, 600);
  const saved = profile.load();
  assert.ok(saved?.waits?.rate >= 20000, `the rate trial's wait kept (${JSON.stringify(saved)})`);
  clock.now = 0;
  const H = gov({ device: 'phone', profile });
  assert.equal(H.wait.rate, Math.round(saved.waits.rate / 2));
  assert.ok(!H.can('rate'), 'no faster rate tried at the start of the next session');
});

test('governor: a measured GPU frame too long for the faster slot means no trial of it', () => {
  // its GPU frame by the render scale: 30 fps holds from 0.85 of the budget down (a step the rate trial keeps), 60 never
  const heavy = { cls: 'phone', hz: 60, out: 0.5, cpu: () => 5, gpu: (s) => 10 + 25 * s * s };
  const tries = (measure) => {
    const G = gov({ device: 'phone' }); if (measure) G.gpuFrame = () => heavy.gpu(G.P.steps[G.g][0]);
    // (counting the trials begun from a step the trial keeps - at or past P.trial - whose GPU frame the measurement is
    // of; one from a better step moves to a lighter one, which the measurement can't speak for)
    let n = 0, last = 0, prevG = G.g;
    run(heavy, G, 300, () => { const e = G.log.at(-1); if (e && e.t !== last) { last = e.t; if (e.what === 'try rate' && prevG >= G.P.trial) n++; } prevG = G.g; });
    return { n, g: G.g, trial: G.P.trial };
  };
  const without = tries(false), measured = tries(true);
  assert.ok(without.n > 0, `tried 60 without the measurement (${JSON.stringify(without)})`);
  assert.equal(measured.n, 0, `never tried with the GPU frame known (${JSON.stringify(measured)})`);
});

test('governor: a better step whose measured frame leaves nothing over is not climbed to', () => {
  // one frame at a time (serial): 5 ms of the page's work, then the GPU's. 30 fps just holds at the best step (32.8 of its 33.3 ms), a
  // fifth of the slot is free from the third on (28 and 23.8)
  const heavy = { cls: 'phone', hz: 60, serial: true, out: 0.1, cpu: () => 5, gpu: (s) => 3 + 11 * s * s };
  const policy = { steps: [[1.5, 0], [1.35, 0], [1.2, 0], [1, 0], [0.85, 0]], keep: 4, trial: 3, start: 4, inTurn: true };
  const best = (measure) => {
    const G = gov({ device: 'phone', policy, pins: () => ({ fps: 30 }) }); if (measure) G.gpuFrame = (i) => heavy.gpu(G.P.steps[i][0]);
    let top = 99; run(heavy, G, 200, () => { top = Math.min(top, G.g); });
    return top;
  };
  assert.equal(best(false), 0, 'unmeasured, it climbs to the best');
  assert.equal(best(true), 2, 'measured, it stays where a fight has room');
});

test('governor: drawn ahead (P.ahead), the page\'s work and the GPU\'s go on side by side and a step is judged by the GPU alone', () => {
  const phone = { cls: 'phone', hz: 60, out: 0.1, cpu: () => 4, gpu: (s) => 14 * s * s };   // (60 fps: 14 ms at the best step, 9 at the last)
  const best = (ahead) => {
    const G = gov({ device: 'phone', policy: { steps: [[1, 0], [0.8, 0]], keep: 1, trial: 1, start: 1, inTurn: true, ahead }, pins: () => ({ fps: 60 }) }); G.gpuFrame = (i) => phone.gpu(G.P.steps[i][0]);
    let top = 99; run(phone, G, 120, () => { top = Math.min(top, G.g); });
    return top;
  };
  assert.equal(best(false), 1, 'one after the other they fill the slot'); assert.equal(best(true), 0);
});

test('pacer: held on the display\'s refreshes, a phone\'s frames reach the screen two refreshes apart', () => {
  // Safari on an iPhone, 60 Hz at 30 fps: after a drawn frame the next callback comes at the next refresh, or as soon as the
  // frame is handed on if that's later; after one turned away, at the next refresh. A frame shows at the first refresh after it's done.
  // One in a hundred takes 10-40 ms more, and the due times start again from wherever the callback after it comes
  const V = 1000 / 60;
  const show = (lock, ms, seed) => {
    const R = rng(seed), g = () => (R() + R() + R() + R() + R() + R() - 3) / 0.7071, p = new Pacer({ lock }), shown = [];
    let now = 1000 + R() * V, last = 0, late = 0;
    for (let i = 0; i < 6000; i++) {
      p.tick(now);
      if (p.gate(now, 30)) {
        if (now - last > 33.4 + V * 0.35) late++;
        last = now;
        const done = now + Math.max(8, ms + 3 * g() + (R() < 0.01 ? 10 + 30 * R() : 0));
        shown.push(Math.max((shown.at(-1) ?? 0) + 1, Math.ceil(done / V)));
        now = Math.max((Math.floor(now / V) + 1) * V + 2 * R(), done);
      } else now = (Math.floor(now / V + 1e-9) + 1) * V + 2.5 * R();
    }
    const d = shown.slice(50).map((b, i, a) => (i ? b - a[i - 1] : 2));
    return { even: d.filter((x) => x === 2).length / d.length, late: late / shown.length };
  };
  const mean = (lock, ms, k) => [1, 2, 3, 4].reduce((a, s) => a + show(lock, ms, s)[k], 0) / 4;
  assert.ok(mean(true, 24, 'even') > 0.93 && mean(true, 24, 'even') > mean(false, 24, 'even') + 0.03, `${mean(false, 24, 'even')} -> ${mean(true, 24, 'even')}`);
  assert.ok(mean(true, 24, 'late') < 0.02 && mean(false, 24, 'late') > 0.04, `${mean(false, 24, 'late')} -> ${mean(true, 24, 'late')}`);
  for (const ms of [14, 20, 28, 32]) assert.ok(mean(true, ms, 'even') > mean(false, ms, 'even') - 0.03, `no worse at ${ms} ms`);
});

test('trace: a recorded session replays to the same decisions', () => {
  const G = gov({ device: 'phone' }), rec = new TraceRecorder();
  rec.start('phone'); clock.now = 0;
  const ctl = governorController(G, clock);
  play(phone, { ...ctl, tick: (now) => { rec.tick(now); G.tick(now); }, frame: (dt, w) => { rec.frame(clock.now, dt, w); G.frame(dt, w); } }, { secs: 40, clock });
  const R = replay(rec.stop(), { cpuLevels: 5 });
  assert.ok(G.log.length > 2);
  assert.deepEqual(R.log.map((l) => [l.what, l.gpu, l.cpu, l.fps]), G.log.map((l) => [l.what, l.gpu, l.cpu, l.fps]));
});

test('pacer: Chrome on a 120 Hz Mac, its refreshes in early / late pairs, is never held at 240 Hz', () => {
  // windows of callback intervals a 120 Hz laptop sent (Chrome, Metal), 8.3 ms with pairs of 7.5 and 9.2 round it
  const pairs = [
    [8.8, 8.3, 8.4, 8.1, 8.1, 8.7, 8.4, 8.3, 7.5, 8.7, 8.9, 8.2, 8.4, 7.6, 9.2, 8.2, 8.3, 8.3, 8.5, 8.2, 8.4, 8.3, 7.8, 8.1, 9.2, 7.4, 9.2, 8.3, 8, 8.8, 8.2, 8.4, 8.3, 8.3, 8.4, 8.3, 8.3, 8.4, 8.3, 8.3, 8.3, 8.4, 8.3, 8.3, 8.1, 8.6, 8.2, 8.5, 8.1, 8.5, 8.3, 7.6, 9.2, 8.2, 8.4, 8.3, 8.4, 8.3, 8.4, 8.3],
    [7.5, 9.1, 8.4, 8.3, 8.3, 8.3, 8.4, 8.3, 8.4, 7.5, 9.2, 8.2, 8.4, 8, 8.8, 8.1, 8.4, 8.4, 7.5, 8.3, 9, 8.6, 8.3, 8.3, 8.4, 8.2, 8.4, 8.3, 7.5, 9.2, 8.3, 8.3, 8.4, 8.3, 8.4, 8.2, 8, 8.3, 8.9, 8.2, 8.4, 7.4, 9.3, 8.2, 8.4, 8.3, 8.3, 8.4, 8.3, 7.5, 8.4, 9.2, 7.4, 8.3, 8.4, 8.3, 8.6, 8.9, 8.3, 8.4],
    [6, 8.6, 8.1, 7.4, 8.4, 7.8, 8.2, 8.2, 8.3, 8.3, 8.2, 8.3, 8.3, 8.4, 8.3, 8.3, 8.3, 8.4, 8.4, 7.5, 8.9, 8.6, 8.3, 8.3, 7.5, 9.2, 7.4, 8.4, 8.3, 9.2, 8.3, 8.3, 7.5, 9.3, 8.2, 8.4, 8.3, 7.4, 9.3, 8.3, 8.4, 8.3, 8.3, 7.8, 8.7, 8.5, 7.4, 9, 8.7, 8.3, 8.2, 8.4, 8.3, 8.3, 7.6, 8.4, 8.2, 8.4, 9.1, 7.8],
    [7.5, 9.1, 8.3, 8.4, 8.3, 8.4, 8.3, 8.4, 8.2, 8.4, 7.4, 9.3, 8.3, 8.4, 8, 7.6, 9.4, 8.3, 8.2, 8.4, 8.3, 8.4, 8.1, 8.6, 8.2, 8.5, 7.3, 9.3, 7.4, 9.3, 8.3, 8.4, 8.3, 8.2, 8.4, 8.4, 8.3, 8.3, 8, 8.7, 8.3, 8.3, 7.5, 9.2, 8.3, 8, 7.8, 9.3, 8.3, 8.3, 8.1, 7.7, 9.3, 8.2, 8.4, 8.4, 8.3, 8.3, 7.8, 8.9],
  ];
  // the GPU busy at night in a town: callbacks off their grid by a few ms, which the grid fit alone read as 240 Hz
  const busy = [8.2, 10, 8.3, 9.2, 7.9, 9.1, 8.4, 8.4, 8.2, 8.6, 8.4, 8.3, 8.3, 8.4, 8.3, 6, 8.6, 8.3, 7.1, 7.7, 6.3, 8.7, 8.3, 6.8, 10, 8.2, 8.5, 8.8, 8.6, 8.7, 8.2, 8.5, 8.5, 8.3, 8.4, 7.9, 8.2, 8.9, 8.4, 8.2, 8.4, 8.3, 8.4, 8.3, 8.1, 8.6, 8.4, 8.3, 7.6, 9.1, 8.3, 8.2, 8.5, 8.2, 8.4, 8.4, 8.1, 8.4, 8.4, 8];
  const feed = (p, windows) => { let t = p.t ?? 0; for (const w of windows) for (const d of w) p.tick(t += d); p.t = t; };
  assert.equal(fitRefresh(busy.reduce((a, d) => (a.push(a.at(-1) + d), a), [0])), 1000 / 240, '(the fit alone says 240)');
  const p = new Pacer(); feed(p, pairs);   // (from the default 60 Hz: three windows agree)
  assert.equal(Math.round(1000 / p.vsync), 120);
  feed(p, [busy, busy, busy, busy]);   // never taken
  assert.equal(Math.round(1000 / p.vsync), 120);
  const q = new Pacer({ vsync: 1000 / 240 });   // read as 240 Hz all the same: back within ~5 s of such windows
  feed(q, [...pairs, ...pairs, pairs[0], pairs[1]]);
  assert.equal(Math.round(1000 / q.vsync), 120);
  assert.deepEqual(q.tiers().map(Math.round), [60, 40, 30]);
});

test('governor: hitches about once a second (shots in a fight) neither fail nor hold back its climbs', () => {
  // an iPhone at 30 fps with a GPU to spare, one long frame (150-400 ms: a stall on a shot) about every second - over
  // 3% of the frames, so a step up had waited for quiet that never came and Auto sat at its lowest step all game
  let next = 1;
  const D = { ...phone, cpu: (e, t) => { if (t >= next) { next = t + 0.8 + 0.4 * ((t * 7.3) % 1); return 150 + 250 * ((t * 3.1) % 1); } return 7; }, gpu: () => 8 };
  const G = gov({ device: 'phone', pins: () => ({ fps: 30 }) });
  G.g = G.P.steps.length - 1;
  run(D, G, 120);
  assert.equal(G.g, 0, `climbed to the top step (${G.g}: ${G.why})`);
});

test('meter: 30 fps on 60 Hz with callbacks wobbling off the refresh, each long one made up by the next, is on time', () => {
  // an iPhone's frames at 30 fps: now and then 40-46 ms then 20-26, the pair on time; a real miss (50 ms, the next
  // on time) still counts
  const m = new Meter(); let t = 0;
  const wobble = [33, 44, 22, 33, 33, 41, 25, 33, 46, 20, 33, 33];
  for (const dt of [...wobble, ...wobble]) { t += dt; m.push(t, dt, 4); }
  const w = m.take(t + 600, 1000 / 30, 1000 / 60);
  assert.equal(w.late, 0);
  const m2 = new Meter(); t = 0;
  for (const dt of [33, 50, 33, 33, 50, 33, 33, 33, 50, 33, 33, 33]) { t += dt; m2.push(t, dt, 4); }
  assert.equal(m2.take(t + 600, 1000 / 30, 1000 / 60).late, 3);
});

// frames straight into the governor: every one `slot` ms but a refresh lost on every `every`-th, whatever the step
function lostRefreshes(G, every, secs) {
  clock.now = 0;
  for (let i = 1; clock.now < secs * 1000; i++) { const dt = i % every ? 1000 / 30 : 1000 / 20; clock.now += dt; G.frame(dt, 4); }
}

test('governor: a refresh lost now and then at every step (an iPhone at 30 fps) is noise, and Auto still climbs', () => {
  // ~5% of frames a refresh late (50 ms, not made up) whatever the step: Auto had read it as pressure at its lowest
  // step and never tried a better one
  const G = gov({ device: 'phone', pins: () => ({ fps: 30 }) });
  G.g = G.P.steps.length - 1;
  lostRefreshes(G, 19, 240);
  assert.equal(G.g, 0, `climbed to the top step (${G.g}: ${G.why})`);
});

test('governor: a step never quiet enough to climb from checks a cheaper one, and climbs once that is as late', () => {
  // settled where its lateness (4%) wasn't enough to step down, with nothing cheaper ever seen to tell that it's the
  // device's, not the step's
  const G = gov({ device: 'phone', pins: () => ({ fps: 30 }) });
  G.g = G.P.steps.length - 3;
  lostRefreshes(G, 25, 240);
  assert.equal(G.g, 0, `climbed to the top step (${G.g}: ${G.why})`);
});

test('pacer: late frames are told apart - a callback turned away early, or none came', () => {
  const p = new Pacer();
  // 30 fps on 60 Hz: on time, then a callback 10 ms early turned away (its frame a refresh late), then a refresh lost
  const V = 1000 / 60, stamps = [1, 2, 3, 4, 5, 6, 7].map((k) => k * V);
  stamps.push(8 * V - 10, 9 * V, 10 * V, 11 * V, 13 * V, 14 * V, 15 * V);
  for (const t of stamps) p.gate(t, 30);
  const P = p.takePace();
  assert.deepEqual([P.late, P.gate, P.none], [2, 1, 1]);
  assert.equal(P.log[0].why, 'gate');
  assert.equal(p.takePace().late, 0);
});

test('meter: 30 fps on 60 Hz whose callbacks come at uneven times, losing no time over the window, is on time', () => {
  // an iPhone's frames: 25 and 40 ms apart now and then, 600 of them every 20 s
  const m = new Meter(); let t = 0;
  for (const dt of [33, 40, 27, 33, 41, 25, 33, 33, 40, 26, 33, 42, 24, 33, 33]) { t += dt; m.push(t, dt, 4); }
  assert.equal(m.take(t + 600, 1000 / 30, 1000 / 60).late, 0);
  // the same with two refreshes lost in every window: late from the second (one lost refresh alone, as a window ending
  // just after a late frame, isn't judged)
  const m2 = new Meter(); t = 0; let late = 0;
  for (let k = 0; k < 3; k++) {
    for (const dt of [33, 40, 27, 33, 50, 33, 33, 50, 40, 26, 33, 42, 24, 33, 33]) { t += dt; m2.push(t, dt, 4); }
    t += 1; late += m2.take(t + 600, 1000 / 30, 1000 / 60).late;
  }
  assert.ok(late >= 2, `late ${late}`);
});

test('governor: putting the picture first (rateLast), it climbs the steps before it tries a faster rate', () => {
  // a phone at 30 fps that can't hold 60 at any step: with Sharpness preferred, every step up comes before the first
  // try at 60; otherwise the rate is tried first
  const D = { ...phone, gpu: () => 20 };
  const order = (rateLast) => {
    const P = { ...policyFor('phone'), rateLast };
    const G = gov({ device: 'phone', policy: P }); G.k = 1; G.g = P.steps.length - 1;
    run(D, G, 120);
    return G.log.filter((l) => l.what.startsWith('try ')).map((l) => l.what.slice(4));
  };
  const sharp = order(true), firstRate = sharp.indexOf('rate');
  assert.ok(firstRate > 0 && sharp.slice(0, firstRate).every((k) => k[0] !== 'r'), sharp.join(' '));
  assert.ok(sharp.slice(0, firstRate).filter((k) => k[0] === 'g').length >= policyFor('phone').steps.length - 1, `every step first: ${sharp.join(' ')}`);
  assert.equal(order(false)[0], 'rate');
});

test('governor: a step up that reallocates waits for a safe moment, and with none coming climbs after 20 s', () => {
  // a phone, every step up in size reallocating its targets, a player who never dies
  const P = { ...policyFor('phone') }; P.alloc = P.steps.map(() => true);
  const G = gov({ device: 'phone', policy: P, pins: () => ({ fps: 30 }), safe: () => false });
  G.g = P.steps.length - 1;
  run({ ...phone, gpu: () => 8 }, G, 60);
  const tries = G.log.filter((l) => l.what.startsWith('try g'));
  assert.ok(tries.length >= 2, `climbed (${G.g}: ${G.why})`);
  assert.ok(tries[0].t >= 20000, `not before 20 s (${tries[0].t})`);
});

test('pacer: an iPhone at 30 fps, its callbacks scattered 3-34 ms apart, stays on its 60 Hz refresh', () => {
  // windows from a real session that read the display as 67, 75, 100 Hz (and 111 Hz in play: Auto paced to 37 fps)
  const windows = [[16,26,28,13,29,32,26,13,24,26,15,40,29,24,28,13,29,27,32,12,34,34,34,30,33,33,33,26,35,34,35,32,27,3,29,3,30,4,31,4,31,32,5,23,6,17,28,29,23,4,25,8,26,8,28,5,31,3,36,41],[28,5,30,4,28,5,26,8,33,37,32,30,32,6,33,38,31,29,27,6,25,8,24,10,22,11,24,10,27,6,32,44,33,35,27,28,27,9,24,8,24,13,26,25,16,26,37,32,27,15,43,34,30,29,22,24,12,27,6,25],[6,31,23,13,29,5,29,4,28,6,30,35,30,5,31,25,11,29,19,17,28,5,23,10,27,7,28,5,30,27,10,32,30,31,7,32,25,10,30,29,8,28,26,13,33,31,31,32,6,30,33,35,24,12,26,7,26,8,26,7],[28,15,8,22,23,26,7,19,15,25,14,12,22,16,13,24,22,5,27,23,22,12,27,15,8,18,16,29,19,20,15,25,25,24,26,17,16,23,27,15,3,14,25,27,25,16,9,25,17,8,24,10,24,24,22,13,31,20,24,29]];
  for (const iv of windows) {
    const p = new Pacer(); let t = 1000; p.tick(t);
    for (let rep = 0; rep < 6; rep++) for (const d of iv) { t += d; p.tick(t); }
    assert.ok(Math.abs(p.vsync - 1000 / 60) < 0.01, `read ${(1000 / p.vsync).toFixed(1)} Hz`);
  }
});

// A phone as measured in play (an iPhone 12 mini, 24 soldiers, 30 fps): what a frame costs wanders by itself, slowly
// and from frame to frame - 14% of its frames come late, p95 43 ms - and the picture's size hardly changes it. px: ms
// more at the top step than at the lowest; add(t): ms more from outside
const wandering = ({ seed = 1, px = 0, add = () => 0 } = {}) => {
  const R = rng(seed + 11), G = () => Math.sqrt(-2 * Math.log(1 - R())) * Math.cos(2 * Math.PI * R());
  let x = 0;
  return { hz: 60, serial: true, offGrid: true, cpu: () => 4.6, gpu: (s, e, t) => { x = x * 0.93 + 1.47 * G(); return Math.max(6, 26 + px * (s * s - 0.36) + x + 3 * G() + add(t)); } };
};
const sizes = { steps: [1.5, 1.35, 1.2, 1.1, 1, 0.85, 0.72, 0.6].map((s) => [s, 0]), keep: 7, trial: 5, start: 5, alloc: Array(8).fill(true) };

test('governor: slow patches at a step that holds the rate are waited out, and the picture climbs', () => {
  let size = 0;
  for (const seed of [1, 2, 3, 4]) {
    const r = run(wandering({ seed }), gov({ device: 'phone', policy: sizes, safe: () => false }), 600);
    assert.ok(r.fps > 29.3, `holds 30 (${r.fps})`);
    size += r.scale / 4;
  }
  assert.ok(size > 1, `the picture isn't given up for lateness its size has no part in (${size.toFixed(2)})`);   // (it sat at ~0.7)
});

test('governor: a slow patch that goes on is still acted on within a few seconds', () => {
  const G = gov({ device: 'phone', policy: sizes, safe: () => false, pins: () => ({ fps: 30, cpu: 0 }) });
  let before = null, moved = null;
  run(wandering({ seed: 2, px: 12, add: (t) => (t > 120 ? 14 : -6) }), G, 160, (t) => { if (t < 120) before = G.g; else if (moved === null && G.g > before) moved = t - 120; });
  assert.ok(moved !== null && moved < 4, `a step down after ${moved?.toFixed(1)} s`);
});

test('governor: where lighter steps are late as often, it stays put and leaves a faster rate alone', () => {
  // a laptop's Intel graphics: 23-26 ms a frame whatever is drawn, and a fight's patches on top of that at any step
  const R = rng(154), patches = [];
  for (let t = 2; t < 700;) { const d = 0.6 + R() * 3; patches.push([t, t + d, 16 + R() * 30]); t += d + 2 + R() * 12; }
  const D = { cls: 'desktop', hz: 60, out: 0.4, cpu: () => 5.5, gpu: (s, e, t) => { const p = patches.find(([a, b]) => t >= a && t < b); return 23 + R() * 3 + (p && R() < 0.6 ? p[2] : 0); } };
  const G = gov({ device: 'desktop' }), what = [], push = G.push.bind(G);
  G.push = (w) => { what.push(w); push(w); };
  const r = run(D, G, 660);
  assert.ok(what.length < 95, `${what.length} moves in 11 minutes (150-odd before)`);
  assert.ok(what.filter((w) => w === 'try rate').length <= 6, `${what.filter((w) => w === 'try rate').length} tries at 60`);
  assert.ok(r.fps > 27.5, `${r.fps} fps`);
});

test('governor: a climb given up again soon makes the next wait longer, whichever step it is to', () => {
  const G = gov({ device: 'desktop' }); clock.now = 1e6;
  G.fail('g5'); const first = G.next.up - clock.now;
  clock.now += 10000; G.fail('g4'); const second = G.next.up - clock.now;
  assert.ok(second === first * 2 && !G.can('up'), `${first} then ${second} ms`);
  clock.now += 200000; G.fail('g4');
  assert.equal(G.next.up - clock.now, first, 'cleared by a quiet while');
});

test('governor: a browser held to 30 fps is found at the first try at 60', () => {
  // (a 60 Hz display, its browser calling back every 33.3 ms; Auto starts at 30 from the last visit)
  const D = { cls: 'desktop', hz: 60, out: 0.4, cpu: () => 9, gpu: (s) => 4 + 12 * s * s, hzAt: () => 30 };
  const G = gov({ device: 'desktop', profile: { load: () => ({ fps: 30, gpu: 2, cpu: 0 }), save() {} } }), what = [], push = G.push.bind(G);
  G.push = (w) => { what.push(w); push(w); };
  run(D, G, 60);
  assert.ok(what.filter((w) => w === 'try rate').length <= 1, what.join(' '));
});

const lateWin = (S, share, extra = {}) => ({ n: 30, kept: 30, over: 30 * S * share, late: 10, steadyLate: 10, longShare: share, steadyLongShare: share, share: 0.8, miss: true, fast: false, mid: S * 1.2, tail: S * 1.3, steady: 0.5, work: 4, ...extra });
test('governor: a rate set by hand has no slower one to go to, so its picture goes past the last step kept for it (P.keep)', () => {
  const policy = { steps: [[1, 0], [0.8, 0], [0.6, 0], [0.5, 0]], keep: 1, trial: 1, start: 1 }, S = 1000 / 60;
  const at = (pins) => { const G = gov({ device: 'desktop', policy, pins: () => pins }); G.probedAt = 0; G.probeWait = 1e9; return G; };
  const pinned = at({ fps: 60 }); pinned.decide(lateWin(S, 0.4), 0); assert.ok(pinned.g > 1, `step ${pinned.g}`); assert.equal(Math.round(pinned.fps), 60);
  const auto = at({}); auto.decide(lateWin(S, 0.4), 0); assert.equal(auto.g, 1); assert.ok(auto.fps < 60, 'on Auto the rate goes first');
});

test('governor: a floor of its own at the slowest rate (P.floor), further only by P.enough', () => {
  const policy = { steps: [[1, 0], [0.8, 0], [0.7, 0], [0.5, 0]], keep: 1, floor: 2, trial: 1, start: 1, enough: 0.12 }, S = 1000 / 30;
  const G = gov({ device: 'desktop', policy, pins: () => ({ fps: 30 }) }); G.k = 1; G.probedAt = 0; G.probeWait = 1e9;
  for (let i = 0; i < 3; i++) G.decide(lateWin(S, 0.06, { fast: true, mid: S * 1.05 }), i * 1000);
  assert.equal(G.g, 2, 'as far as the floor, and no further for a little lateness');
  for (let i = 3; i < 12; i++) G.decide(lateWin(S, 0.3), i * 1000);
  assert.equal(G.g, 3, 'further where the time lost is too much');
});

test('governor: a faster rate given up soon after its trial held keeps the waits it had earned, and the picture goes back to where it stood', () => {
  const policy = { steps: [[1, 0], [0.9, 0], [0.8, 0], [0.7, 0], [0.6, 0]], keep: 4, trial: 4, start: 4 }, S = 1000 / 60;
  const G = gov({ device: 'desktop', policy }); G.probedAt = 0; G.probeWait = 1e9;
  G.k = 0; G.g = 4; G.stood[1] = 1; G.climbs.rate = { at: 0, wait: 80000 };   // (tried from step 1 at the slower rate, after three failed tries)
  G.decide(lateWin(S, 0.4), 30000);
  assert.ok(G.fps < 59); assert.equal(G.g, 1, 'not the climb from the bottom once more');
  assert.equal(G.wait.rate, 160000, 'twice the wait before, not the first one again');
  const old = gov({ device: 'desktop', policy }); old.probedAt = 0; old.probeWait = 1e9; old.g = 4; old.climbs.rate = { at: -1e6, wait: 80000 };
  old.decide(lateWin(S, 0.4), 30000); assert.equal(old.wait.rate, 10000, 'held for long: a wait of its own');
});

test('governor: while the picture is lighter than its step (climb false) it goes down if it must, never up', () => {
  const policy = { steps: [[1, 0], [0.8, 0], [0.6, 0]], keep: 2, trial: 1, start: 1 }, run = (ms, climb) => {
    clock.now = 0; const G = gov({ device: 'desktop', policy }); G.probedAt = 0; G.probeWait = 1e9;
    for (let t = 0; t < 30000; t += ms) { clock.now = t; G.frame(ms, 3, { climb }); } return G; };
  assert.equal(run(1000 / 60, false).g, 1); assert.equal(run(1000 / 60, true).g, 0);
  const down = gov({ device: 'desktop', policy }); down.probedAt = 0; down.probeWait = 1e9; down.downOnly = true;
  down.decide(lateWin(1000 / 60, 0.4), 0); assert.equal(down.g, 2, 'and down as ever');
});

test('governor: the page\'s work too long and nothing of it left to give up, the picture goes if the frames are longer still', () => {
  const laptop = { cls: 'desktop', hz: 60, serial: true, out: 0.1, cpu: () => 45, gpu: (s) => 8 + 60 * s * s };
  const G = gov({ device: 'desktop', policy: { steps: [[1, 0], [0.8, 0], [0.6, 0], [0.4, 0]], keep: 3, trial: 1, start: 0 } });
  run(laptop, G, 40);
  assert.equal(G.last, true); assert.equal(G.g, 3);
});
