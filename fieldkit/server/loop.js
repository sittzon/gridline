// Fixed-step loop: calls step() `rate` times a second on a steady schedule, catching up at most 5 steps at once and
// resyncing after a stall of more than 250 ms, and measures what each step costs.
//   live(): the last 2 s window - { avgTickMs, maxTickMs, outKBs, tickBudgetPct, tickRate } (outKBs from bytes())
//   takeAverage(): ms per step since the last call (for a periodic log)
//   stop(): no more steps (a test, a shutdown)
export function startLoop({ rate, step, bytes = () => 0, log = console.log }) {
  const TICK_MS = 1000 / rate;
  let next = performance.now();
  let cost = 0, steps = 0;
  let wCost = 0, wTicks = 0, wMax = 0, lastBytes = 0;
  let live = { avgTickMs: 0, maxTickMs: 0, outKBs: 0, tickBudgetPct: 0 };
  let timer = null, stopped = false;
  function loop() {
    if (stopped) return;
    const now = performance.now();
    let n = 0;
    while (now >= next && n < 5) {
      const t0 = performance.now();
      try { step(); } catch (e) { log('[game] tick error', e); }
      const dtc = performance.now() - t0; cost += dtc; steps++;
      wCost += dtc; wTicks++; if (dtc > wMax) wMax = dtc;
      next += TICK_MS; n++;
    }
    if (now - next > 250) { log(`[game] loop fell behind by ${(now - next).toFixed(0)}ms, resyncing`); next = now; }
    const wait = Math.max(0, next - performance.now());
    timer = setTimeout(loop, wait > 2 ? wait - 1 : 0);
  }
  loop();
  const window2s = setInterval(() => {
    const b = bytes() || 0, wBytes = b - lastBytes; lastBytes = b;
    const avg = wCost / Math.max(1, wTicks);
    live = { avgTickMs: +avg.toFixed(3), maxTickMs: +wMax.toFixed(2), outKBs: +(wBytes / 1024 / 2).toFixed(1), tickBudgetPct: +(avg / TICK_MS * 100).toFixed(1), tickRate: +(wTicks / 2).toFixed(1) };
    wCost = 0; wTicks = 0; wMax = 0;
  }, 2000);
  window2s.unref?.();   // (a browser's worker runs one too: there it's a number)
  return {
    live: () => live,
    takeAverage() { const a = cost / Math.max(1, steps); cost = 0; steps = 0; return a; },
    stop() { stopped = true; clearTimeout(timer); clearInterval(window2s); },
  };
}
