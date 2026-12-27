// Performance telemetry from every device that plays, sent outside the game protocol (plain HTTPS POSTs to
// /api/telemetry, server/telemetry.js), so it can't disturb the game's socket and reaches the server even when the
// socket is the problem. Every `every` seconds while the page is in view it takes a watch sample (bench.js: CPU per
// stage, GPU per pass where the browser times it, the world, the governor) plus the frame-time distribution of the
// window before it (from the frame loop: p50 / p95 / p99, hitches) and long tasks where the browser reports them;
// batches go every `sendEvery` seconds and when the page is hidden or closed (sendBeacon). Anonymous: a random id per
// page load, no player name. Off on this device with ?telemetry=0 (kept, gl.telemetry; ?telemetry=1 turns it back on)
// or BF.telemetry.off(); benchmark results go as batches of their own (kind 'bench'), each sample says what the
// player was doing (mode: play, deploy, title); off for everyone with TELEMETRY=0 on the server (it answers 404 and the client stops).
// The admin may pause it from the commanders while the server runs (server/telemetry.js): the page asks GET
// /api/telemetry ({ on }) at the start and every CHECK_EVERY while in view, and a POST answered 404 asks again at once.
// Paused it does nothing of its own - no samples (watchSample, the profiler, the GPU timer, cpuProbe), no GPU frame
// probes, no frame statistics, and main.js stops timing each frame's stages and noting what it did (`onLive`) - so
// turning it off and on shows what telemetry costs a device; on again, it samples and sends within ~a minute.
import { watchSample } from './bench.js';

const URL_ = '/api/telemetry', KEY = 'gl.telemetry', MAX_PENDING = 30, BIN_MAX = 200, CHECK_EVERY = 30000, SLOW_PROBE = 4;   // frame-time bins of 1 ms, 0..199, and over

export function telemetryWanted(search = location.search, storage = localStorage) {
  const q = new URLSearchParams(search).get('telemetry');
  try { if (q === '0') storage.setItem(KEY, '0'); else if (q === '1') storage.removeItem(KEY); } catch { /* blocked */ }
  try { return storage.getItem(KEY) !== '0'; } catch { return true; }
}

// p-th percentile (0..1) of a histogram of whole milliseconds
function pct(bins, n, p) {
  const want = Math.ceil(n * p);
  let c = 0;
  for (let i = 0; i < bins.length; i++) { c += bins[i]; if (c >= want) return i; }
  return bins.length;
}

// what device this is, as shared/device.js describes one (also sent in C.HELLO for the play history: net.js)
export function deviceFacts({ gpuName, deviceClass }) {
  return {
    ua: navigator.userAgent, gpu: gpuName?.() || '', cls: deviceClass?.() || '', dpr: devicePixelRatio, screen: [screen.width, screen.height],
    touch: navigator.maxTouchPoints || 0, standalone: matchMedia('(display-mode: standalone)').matches || !!navigator.standalone,
  };
}

// how long a fixed piece of arithmetic takes (ms): how fast this device runs scripts just now (also drawtest.js). Run for a few ms
// from one tick of the clock to another: Safari's goes by the ms, and a phone does the piece in a third of one (it had read 0)
// (`warm` ms of it first, untimed: whether the browser still compiles what runs hot. Safari, its room for compiled code used up, had a page's
// scripts 3-4 times slower for the rest of the visit; there it stays slow however long it runs, on a hot machine it comes down)
export function cpuProbe(warm = 0) {
  const tick = () => { const a = performance.now(); let b; while ((b = performance.now()) === a); return b; };
  let x = 1, n = 0, t = 0;
  for (const e = performance.now() + warm; performance.now() < e;) for (let i = 0; i < 40000; i++) x = (Math.imul(x, 1664525) + 1013904223) | 0;
  const t0 = tick();
  do { for (let i = 0; i < 40000; i++) x = (Math.imul(x, 1664525) + 1013904223) | 0; n++; } while ((t = performance.now() - t0) < 4);
  return x === 0.5 ? -1 : Math.round(t / n * 10 * 100) / 100;   // (x read, so the loop isn't dropped)
}

export function startTelemetry(ctx, { every = 20, sendEvery = 60, seconds = 3, onLive = () => {} } = {}) {
  const session = [...crypto.getRandomValues(new Uint8Array(8))].map((b) => b.toString(16).padStart(2, '0')).join('');
  const t0 = performance.now();
  const bins = new Uint16Array(BIN_MAX + 1);
  // each drawn frame's own work (the frame callback, start to end) and how late the callback started after the frame's
  // timestamp: beside the intervals they say whether a slow frame is the page's own work or a wait on the browser
  const wbins = new Uint16Array(BIN_MAX + 1), lbins = new Uint16Array(BIN_MAX + 1);
  let wn = 0, wsum = 0, wmax = 0, wlong = 0, lsum = 0, drawn = false, lastIv = 0;
  // the hitch log: each frame over 100 ms (or 50 ms of the page's own work), with what it and the frame before did
  // (main.js frameNotes) - sent with the next batch, at most HITCH_MAX a batch
  let hitchLog = [], probing = false, lastProbe = -1e9, probed = null;
  // The GPU's frame time where the browser can't time passes (Safari, iPhones): ctx.gpuProbe, never in live play.
  // Tried every few seconds, so it runs whenever the player is on the title, the deploy screen or a menu - at most
  // once a minute - and goes with the next sample.
  const PROBE_EVERY = 60000;
  const probeTimer = setInterval(async () => {
    if (stopped || paused || probing || busy || document.hidden || !ctx.ready() || !ctx.gpuProbe || ctx.renderer().gpu.ext || performance.now() - lastProbe < PROBE_EVERY) return;
    probing = true;
    try { const r = await ctx.gpuProbe(); if (r) { probed = r; lastProbe = performance.now(); } } finally { probing = false; }
  }, 3000);
  const HITCH_MAX = 40;
  let frames = 0, sumMs = 0, maxMs = 0, hitches = 0, pending = [], events = [], busy = false, stopped = false, paused = false, sent = 0, lastSend = 0, failures = 0;
  let longTasks = 0, longMs = 0;
  // Errors the page throws (window 'error', unhandled rejections): each distinct one (message and where) is sent at once
  // as an event, with its stack and what the player was doing, and how often each happened goes with every batch
  // (errors: [{ msg, where, n }]). One thrown in the frame loop every frame stops the picture while the game runs on -
  // two such bugs (a ragdoll's null buffer, a constant deleted with a comment) froze it for seconds at a time, and nothing
  // here said so. Stalls: drawn frames over a second apart while the page stayed in view (they had been dropped with the
  // first frame after a hidden page); each goes in the hitch log as { stall: ms } and is counted in the sample's frames.
  const ERR_MAX = 12, errs = new Map();
  let errSent = 0, stalls = 0, stallMax = 0, hiddenSince = false;
  const onError = (msg, where, stack) => {
    const key = msg + ' @ ' + where;
    let e = errs.get(key);
    if (!e) {
      if (errs.size >= 40) return;
      errs.set(key, e = { msg: String(msg).slice(0, 300), where, n: 0, sent: 0 });
      if (errSent < ERR_MAX && !stopped && !paused) { errSent++; event('error', { msg: e.msg, where, stack: String(stack || '').slice(0, 1200), mode: safe(ctx.mode) }); }
    }
    e.n++;
  };
  const safe = (f) => { try { return f(); } catch { return null; } };
  addEventListener('error', (ev) => onError(ev.message || String(ev.error), `${(ev.filename || '').split('/').pop()}:${ev.lineno}:${ev.colno}`, ev.error?.stack));
  addEventListener('unhandledrejection', (ev) => { const r = ev.reason; onError('unhandled rejection: ' + (r?.message || String(r)), (r?.stack || '').split('\n')[1]?.trim().slice(0, 120) || '?', r?.stack); });
  addEventListener('visibilitychange', () => { if (document.hidden) hiddenSince = true; });
  try {
    new PerformanceObserver((l) => { for (const e of l.getEntries()) { longTasks++; longMs += e.duration; } }).observe({ type: 'longtask', buffered: false });
  } catch { /* Safari, Firefox: no long tasks */ }

  // power: the battery's charge and whether it's charging (the Battery Status API: Chrome and Edge, and only on a
  // secure page - a LAN game over plain http has none: 'insecure'); a laptop slowing down on battery or as it heats
  // showed as a 3-4x slower benchmark minutes apart. cpuProbe: a fixed piece of arithmetic timed with every sample
  // (ms, best of three): it grows when the machine throttles, whatever the reason and whatever the browser.
  let battery = null;
  const batteryWhy = !isSecureContext ? 'insecure' : !navigator.getBattery ? 'unsupported' : null;
  if (!batteryWhy) navigator.getBattery().then((b) => { battery = b; }, () => {});
  const power = () => (battery ? { charging: battery.charging, level: Math.round(battery.level * 100) } : { none: batteryWhy || 'unavailable' });
  const device = () => ({
    ...deviceFacts(ctx), css: [innerWidth, innerHeight], cores: navigator.hardwareConcurrency ?? null, memory: navigator.deviceMemory ?? null,
    refreshMs: Math.round((ctx.gov()?.pacer?.vsync || 0) * 100) / 100, protocol: ctx.protocol, power: power(),
  });
  const takeFrames = () => {
    const out = frames ? { n: frames, fps: Math.round(frames * 10000 / sumMs) / 10, p50: pct(bins, frames, 0.5), p95: pct(bins, frames, 0.95), p99: pct(bins, frames, 0.99), max: Math.round(maxMs), hitches, ...(stalls ? { stalls, stallMax: Math.round(stallMax) } : {}) } : null;
    stalls = 0; stallMax = 0;
    // work: ms of the page's own per drawn frame (mean, p50 / p95 / max, how many over 50 ms: hitches that are ours);
    // late: how long after the frame's timestamp the callback got to run (the main thread busy with something else)
    if (out && wn) out.work = { mean: Math.round(wsum / wn * 10) / 10, p50: pct(wbins, wn, 0.5), p95: pct(wbins, wn, 0.95), max: Math.round(wmax), over50: wlong, late: Math.round(lsum / wn * 10) / 10, lateP95: pct(lbins, wn, 0.95) };
    bins.fill(0); frames = 0; sumMs = 0; maxMs = 0; hitches = 0;
    wbins.fill(0); lbins.fill(0); wn = 0; wsum = 0; wmax = 0; wlong = 0; lsum = 0;
    return out;
  };

  const send = (beacon = false) => {
    if (stopped || paused || (!pending.length && !events.length && !hitchLog.length && ![...errs.values()].some((e) => e.n > e.sent))) return;
    const errors = [...errs.values()].filter((e) => e.n > e.sent).map((e) => { const o = { msg: e.msg, where: e.where, n: e.n - e.sent }; e.sent = e.n; return o; });
    const batch = { session, kind: 'samples', t: Math.round((performance.now() - t0) / 1000), device: device(), samples: pending.splice(0, 40), events: events.splice(0, 40), hitches: hitchLog.splice(0), errors };
    if (!batch.errors.length) delete batch.errors;
    if (!batch.events.length) delete batch.events;
    if (!batch.hitches.length) delete batch.hitches;
    const body = JSON.stringify(batch);
    sent++; lastSend = performance.now();
    if (beacon && navigator.sendBeacon?.(URL_, new Blob([body], { type: 'application/json' }))) return;
    fetch(URL_, { method: 'POST', body, keepalive: body.length < 60000, headers: { 'Content-Type': 'application/json' } }).then((r) => {
      if (r.status === 404) { setPaused(true); check(); }   // (paused by the admin - or TELEMETRY=0, which check() finds and stops for)
      else if (!r.ok && r.status !== 429 && r.status !== 400) throw new Error(r.status);
      else failures = 0;
    }).catch(() => {   // offline or the server restarting: keep them for the next batch (the newest, up to a limit)
      if (++failures > 5) return;
      pending.unshift(...batch.samples); pending = pending.slice(-MAX_PENDING);
      if (batch.events) events.unshift(...batch.events);
    });
  };

  function event(kind, info = {}) {
    if (stopped || paused) return;
    events.push({ t: Math.round((performance.now() - t0) / 1000), kind, ...info });
    send(true);
  }

  // the long probe: once off live play, for this device's own mark, and again while the short one is slow, at most every 3 minutes
  let longAt = -1e9;
  const probes = () => {
    const p = cpuProbe(), now = performance.now();
    if (now - longAt < 180000 || !(p >= SLOW_PROBE || (longAt < 0 && ctx.mode() !== 'play'))) return { cpuProbe: p };
    longAt = now;
    return { cpuProbe: p, cpuProbeLong: cpuProbe(40) };
  };

  const sample = async () => {
    if (probing) return;   // (a probe's frames aren't play: the next sample)
    // not while hidden (no frames), and never over someone's own profiling or a benchmark (they share the profiler)
    if (stopped || paused || busy || document.hidden || !ctx.ready() || ctx.busy()) { takeFrames(); return; }
    busy = true;
    const gpuFrame = probed; probed = null;   // (the last GPU frame probe, if one ran since the last sample)
    const r = ctx.renderer(), gpuWas = r.gpu.on;
    if (!gpuWas && r.gpu.ext) { r.gpu.ms = {}; r.gpu.on = true; }   // (where the browser has the timer: not Safari)
    const lt = longTasks, lm = longMs;
    try {
      const B = window.BF, showWas = B?.profShow;
      if (B) B.profShow = true;   // (each showpiece's CPU in the sample, showMs: measured on the phones, not inferred)
      let s;
      try { s = await watchSample(ctx.watch(), seconds); } finally { if (B) B.profShow = showWas; }
      pending.push({
        t: Math.round((performance.now() - t0) / 1000), mode: ctx.mode(), ...s, frames: takeFrames(),
        longTasks: longTasks - lt, longTaskMs: Math.round(longMs - lm), cpuLevel: ctx.cpuLevel(), scenery: ctx.scenery?.(), pinned: ctx.pinned?.(), preset: r.viewPreset || r.stepPreset || r.qualityName, own: r.qualityName, relief: r.relief || 0, rebuilds: ctx.rebuilds?.(), raid: ctx.raid?.() ?? undefined,   // (raid: a strike round's blasts and blocks felled in the window)
        net: ctx.net(), visible: document.visibilityState, ...(gpuFrame ? { gpuFrame } : {}), power: power(), ...probes(), audio: safe(ctx.audio),
      });
      if (pending.length > MAX_PENDING) pending.shift();
    } catch { /* a map change mid-sample: skip it */ }
    finally { if (!gpuWas) r.gpu.on = false; busy = false; }
    if (performance.now() - lastSend > sendEvery * 1000) send();
  };

  // the server's switch: paused, nothing gathered or kept; on again, the first sample goes at once (lastSend 0)
  function setPaused(p) {
    if (stopped || p === paused) return;
    paused = p;
    takeFrames(); pending = []; events = []; hitchLog = []; probed = null;
    if (!p) lastSend = 0;
    onLive(!p);
  }
  let checking = false;
  async function check() {
    if (stopped || checking) return;
    checking = true;
    try {
      const r = await fetch(URL_, { cache: 'no-store' });
      if (r.status === 404) stop('the server has telemetry off');   // (TELEMETRY=0, or a server from before the switch)
      else if (r.ok) { const j = await r.json(); setPaused(!j.on); }
    } catch { /* offline: ask again later */ } finally { checking = false; }
  }
  const checkTimer = setInterval(() => { if (!document.hidden) check(); }, CHECK_EVERY);
  addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
  check();

  const timer = setInterval(sample, every * 1000);
  const onHide = () => { if (document.visibilityState === 'hidden') send(true); };
  addEventListener('visibilitychange', onHide);
  addEventListener('pagehide', () => send(true));
  function stop(why) {
    stopped = true; clearInterval(timer); clearInterval(probeTimer); clearInterval(checkTimer); removeEventListener('visibilitychange', onHide);
    onLive(false);
    return `telemetry off${why ? `: ${why}` : ''}`;
  }

  return {
    // every drawn frame's interval (ms since the last drawn frame)
    frame(ms) {
      if (probing || paused || ms <= 0) return;   // (a probe's four-fold frames aren't play)
      if (ms > 1000) {   // over a second: the first frame after a hidden page, else a stall (the page in view, no frame drawn)
        if (!hiddenSince && !document.hidden && !stopped) {
          stalls++; if (ms > stallMax) stallMax = ms;
          if (hitchLog.length < HITCH_MAX) hitchLog.push({ t: Math.round((performance.now() - t0) / 100) / 10, stall: Math.round(ms), mode: safe(ctx.mode), ...(safe(() => ctx.notes?.()) || {}) });
        }
        hiddenSince = false; return;
      }
      hiddenSince = false;
      bins[Math.min(BIN_MAX, ms | 0)]++; frames++; sumMs += ms;
      if (ms > maxMs) maxMs = ms;
      if (ms > 50) hitches++;
      drawn = true; lastIv = ms;
    },
    // the frame callback's own time and how late it started (main.js frame()); only for callbacks that drew
    work(ms, late) {
      if (!drawn || probing || paused) return;
      drawn = false;
      wbins[Math.min(BIN_MAX, ms | 0)]++; wn++; wsum += ms; if (ms > wmax) wmax = ms; if (ms > 50) wlong++;
      if ((lastIv > 100 || ms > 50) && hitchLog.length < HITCH_MAX && !stopped && !ctx.busy()) {
        hitchLog.push({ t: Math.round((performance.now() - t0) / 100) / 10, interval: Math.round(lastIv), work: Math.round(ms * 10) / 10, late: Math.round(late), mode: ctx.mode(), ...(ctx.notes?.() || {}) });
      }
      const l = Math.max(0, late); lbins[Math.min(BIN_MAX, l | 0)]++; lsum += l;
    },
    // something worth knowing at once (graphics lost, a kick): sent straight away, a page may not survive it
    event(kind, info = {}) { event(kind, info); },
    // a benchmark's results (the title's Benchmark button, BF.bench / benchSteps / report): a batch of its own, kind
    // 'bench', never mixed with the samples of play (which pause while a benchmark runs)
    bench(result) {
      if (stopped || paused) return;
      const body = JSON.stringify({ session, kind: 'bench', t: Math.round((performance.now() - t0) / 1000), device: device(), bench: result });
      if (body.length > 60000) return;
      fetch(URL_, { method: 'POST', body, keepalive: true, headers: { 'Content-Type': 'application/json' } }).catch(() => {});
    },
    status: () => ({ on: !stopped && !paused, paused, session, pending: pending.length, sent, every, sendEvery }),
    flush: () => send(),
    check,
    get live() { return !stopped && !paused; },
    stop,
  };
}
