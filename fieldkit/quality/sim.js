// A modelled device for testing quality controllers without a browser: a display refreshing at `hz` (or limited to
// it from outside), a main thread that blocks for the page's work each frame (cpu, scaled by the CPU level), and a
// GPU that runs behind it with one frame queued (gpu, by render scale and effect level). requestAnimationFrame fires
// on the next refresh the main thread is free for and the GPU queue allows.
//
// A device: { hz = 60, hzAt(t), cpu(effect, t) ms, cpuGain = 0.08 (saving per CPU level), out = 0 ms of work outside
// the frame (sockets, GC), gpu(scale, effect, t) ms, serial: the next callback waits for the GPU too (Safari on an
// iPhone: a frame costs its work plus its GPU time, not the larger of the two), capAt(t): a browser's own cap on
// callbacks (fps, 0 none: iOS Low Power Mode's 30), timed off the refresh grid - a callback comes when the cap's
// interval has passed and the page is free, not at a refresh, offGrid: a callback that missed its refresh comes as soon
// as the page is free, not at the next one (Safari on an iPhone) }. A controller: { tick(now),
// draw(now) -> bool, frame(dt, work), view() -> { scale, effect, cpu } }.

export function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

export function play(D, ctl, { secs = 600, seed = 7, clock = null, watch = null } = {}) {
  const R = rng(seed);
  let next = 0, gpuFree = 0, last = 0, prev = null;
  const out = { changes: 0, intervals: [], scale: 0, effect: 0, cpu: 0, n: 0 };
  while (next < secs * 1000) {
    const now = next, t = now / 1000, hz = D.hzAt ? D.hzAt(t) : D.hz || 60, V = 1000 / hz;
    if (clock) clock.now = now;
    ctl.tick(now);
    let end = now + 0.1;
    if (ctl.draw(now)) {
      const dt = now - last; last = now;
      const v = ctl.view();
      const w = D.cpu(v.effect, t) * (1 - (D.cpuGain ?? 0.08)) ** (v.cpu || 0) * (0.95 + 0.1 * R());
      end = now + w + (D.out || 0);
      gpuFree = Math.max(gpuFree, now + w) + Math.max(0.5, D.gpu(v.scale, v.effect, t)) * (0.97 + 0.06 * R());
      if (clock) clock.now = now + w;
      ctl.frame(dt, w);
      const after = ctl.view(), key = `${after.scale.toFixed(3)}/${after.effect}/${after.cpu || 0}/${ctl.fps?.() ?? ''}`;
      if (prev && key !== prev && t > secs / 2) out.changes++;   // (settled: the second half, like the other figures)
      prev = key;
      if (t > secs / 2) { out.intervals.push(dt); out.scale += v.scale; out.effect += v.effect; out.cpu += v.cpu || 0; out.n++; }
      watch?.(t, v, dt);
    }
    const free = Math.max(end, D.serial ? gpuFree : gpuFree - V, now + 0.2), cap = D.capAt?.(t);
    next = cap ? Math.max(free + 0.5, now + 1000 / cap) : D.offGrid ? Math.max(free, (Math.floor(now / V + 1e-7) + 1) * V) : (Math.floor(free / V + 1e-7) + 1) * V;
  }
  const iv = out.intervals, s = [...iv].sort((a, b) => a - b), mean = iv.reduce((a, b) => a + b, 0) / iv.length;
  let uneven = 0;
  for (let i = 1; i < iv.length; i++) if (Math.abs(iv[i] - iv[i - 1]) > 3) uneven++;
  return {
    fps: +(1000 / mean).toFixed(1), p95: +s[Math.floor(s.length * 0.95)].toFixed(1), uneven: +(100 * uneven / iv.length).toFixed(0),
    scale: +(out.scale / out.n).toFixed(2), effect: +(out.effect / out.n).toFixed(1), cpu: +(out.cpu / out.n).toFixed(1), changesPerMin: +(out.changes / (secs / 2) * 60).toFixed(1),
  };
}

// a governor as a sim controller, on the sim's clock
export function governorController(G, clock) {
  return { tick: (now) => G.tick(now), draw: (now) => G.shouldDraw(now), frame: (dt, w) => G.frame(dt, w), fps: () => G.fps, view: () => ({ scale: G.P.steps[G.g][0], effect: G.P.steps[G.g][1], cpu: G.c }) };
}
