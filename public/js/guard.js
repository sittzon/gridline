// A frame that throws doesn't stop the picture. The frame (main.js frameBody) is a row of stages - the simulation, the
// world's events, each showpiece, each soldier and vehicle, the first-person weapon, the HUD's parts - and each runs
// through a FrameGuard: one that throws is left out of that frame and the rest go on. An exception in the frame loop
// had frozen the view while the match ran on, every frame anew, for as long as what caused it lasted.
//
//   guard.run('Dam', drawDam, eye, dt);                         a stage that is a call
//   try { guard.at('hud'); ... } catch (e) { guard.fail('hud', e); }   one that is a stretch of code
//
// What was thrown still reaches the console and telemetry's error log as any uncaught error does (reportError), at most
// once a second for each stage and message: a stage may fail sixty times a second.
// dev: guard.trip = 'Dam' makes that stage throw (BF.guard.trip); guard.failures says what has failed and how often.
export function reportUncaught(e) {
  if (typeof reportError === 'function') reportError(e); else setTimeout(() => { throw e; }, 0);
}

export class FrameGuard {
  constructor({ report = reportUncaught, now = () => performance.now(), every = 1000, most = 50 } = {}) {
    this.report = report; this.now = now; this.every = every; this.most = most;
    this.failures = new Map();   // stage + message -> { stage, msg, n, at }
    this.trip = null;
  }
  at(stage) { if (this.trip === stage) throw new Error(`tripped: ${stage}`); }
  // what fn returns, or undefined where it threw
  run(stage, fn, a, b, c, d) {
    try { if (this.trip === stage) this.at(stage); return fn(a, b, c, d); } catch (e) { this.fail(stage, e); }
  }
  fail(stage, e) {
    const msg = String(e?.message ?? e);
    let key = stage + ': ' + msg, f = this.failures.get(key);
    if (!f && this.failures.size >= this.most) f = this.failures.get(key = stage);   // (messages that differ every time - an id in them - counted by stage)
    if (!f) this.failures.set(key, f = { stage, msg, n: 0, at: -Infinity });
    f.n++;
    const t = this.now();
    if (t - f.at < this.every) return;
    f.at = t;
    try { this.report(e); } catch { /* the report is no reason to lose the frame */ }
  }
}

// A renderer's passes that threw, resting: each is left out for a while (`rest` ms, twice as long each time it fails
// again, up to `most`), then tried again. off: pass name -> the switches that leave it out.
export class PassRest {
  constructor(off, { rest = 5000, most = 60000 } = {}) { this.off = off; this.rest = rest; this.most = most; this.failed = new Map(); this.skip = null; }
  // a pass threw: false if it can't be left out, or was already and it threw all the same
  add(pass, now) {
    const off = this.off[pass], was = this.failed.get(pass);
    if (!off || (was && was.until > now)) return false;
    const wait = was && now - was.until < this.most ? Math.min(this.most, was.wait * 2) : this.rest;
    this.failed.set(pass, { until: now + wait, wait });
    this.update(now);
    return true;
  }
  // the switches in force now (null: none)
  update(now) {
    this.skip = null;
    for (const [pass, f] of this.failed) if (f.until > now) this.skip = Object.assign(this.skip || {}, this.off[pass]);
    return this.skip;
  }
}

// The browser refused WebGL, or took it away and didn't give it back: a browser that has just lost its graphics may refuse
// every page for minutes (an Intel laptop's did for four, six reloads by hand with it). Asks again every `every` ms (probe:
// does it give a context now?) and reloads the page when it does - at most `most` reloads of its own in `window` ms, kept in
// `store` (the session's storage) across them, so graphics that keep failing don't reload for ever. Returns whether it's waiting.
export const GL_RETRY = { every: 10000, tries: 60, most: 3, window: 600000, key: 'gl.webgl.retry' };
export function retryWhenBack({ probe, reload, store, now = Date.now, later = setTimeout, R = GL_RETRY }) {
  const read = () => { try { return (JSON.parse(store.getItem(R.key)) || []).filter((t) => now() - t < R.window); } catch { return []; } };
  if (read().length >= R.most) return false;
  let left = R.tries;
  const ask = () => {
    if (probe()) { try { store.setItem(R.key, JSON.stringify([...read(), now()])); } catch { return; } reload(); return; }   // (nowhere to count them: no reload of its own)
    if (--left > 0) later(ask, R.every);
  };
  later(ask, R.every);
  return true;
}
