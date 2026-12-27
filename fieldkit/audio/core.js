// Procedural WebAudio core: a master bus through a compressor and a muffling low-pass, noise buffers (white and brown),
// an outdoor reverb and a slap-back echo, the listener, and positional one-shot chains with a voice limit. Far sounds
// are low-passed, delayed by the speed of sound and sent to the reverb. A game subclasses AudioCore and builds its
// sounds from _chain (where it plays), _noise / _tone / _metal (what plays), _loop and _voiceOut (looping voices), and
// may layer sound files over them with _sample (a SampleBank from samples.js, given with useSamples).
//
// To check synthesis without speakers: init(new OfflineAudioContext(2, sr * secs, sr)), trigger sounds, then
// startRendering() and look at peak, RMS and energy per band.
// how long after a one-shot sound starts its chain's nodes may carry another (s): well past the longest one-shot's
// tail, a sound that delays its own layers included (thunder by its distance, then a recorded roll). Checked by
// rendering offline: a battle's sounds with the chains reused and made afresh came out the same to 3e-7. (Reusing a
// layer's envelope gain was tried too and wasn't exact - a reused gain's automation put a click of up to -37 dB on a
// noise layer's onset - so layers are made afresh)
const CHAIN_REUSE = 30;
// A running voice's setting (an AudioParam) steered toward v, as setTargetAtTime does, but only when what's wanted has changed: called
// every frame for every engine there is, most of the ~30 settings a voice has were told the value they had, and the audio thread
// keeps and works through each. A thousandth (a pitch off by under two cents) is no change.
export function steer(param, v, t, tau) {
  const was = param.steered;
  if (was !== undefined && Math.abs(v - was) <= Math.abs(was) * 1e-3 + 1e-5) return;
  param.steered = v; param.setTargetAtTime(v, t, tau);
}
// the same for where a voice is heard from: a PannerNode moved to pos, 1 cm and more
export function steerTo(pan, pos, t, tau) {
  if (!pan.positionX) return pan.setPosition(pos[0], pos[1], pos[2]);   // (an old browser)
  const was = pan.steered || (pan.steered = [NaN, NaN, NaN]);
  if (Math.abs(pos[0] - was[0]) < 0.01 && Math.abs(pos[1] - was[1]) < 0.01 && Math.abs(pos[2] - was[2]) < 0.01) return;
  was[0] = pos[0]; was[1] = pos[1]; was[2] = pos[2];
  pan.positionX.setTargetAtTime(pos[0], t, tau); pan.positionY.setTargetAtTime(pos[1], t, tau); pan.positionZ.setTargetAtTime(pos[2], t, tau);
}
// a new voice put in its place
export function placeAt(pan, pos) {
  if (pan.positionX) { pan.positionX.value = pos[0]; pan.positionY.value = pos[1]; pan.positionZ.value = pos[2]; }
  else pan.setPosition(pos[0], pos[1], pos[2]);
}

export class AudioCore {
  // maxVoices: how many sounds may play at once, placed in the world / without a position / background ones (beyond
  // that new ones are dropped; the looping voices a subclass counts in loopLoad() take places from the first two);
  // voiceHold: how long (ms) a sound counts against it. latencyHint: the context's ('interactive', the smallest
  // buffer; 'balanced' or 'playback' give a slow device's audio thread room before it runs dry and crackles).
  // Both may be set on the instance before init().
  constructor({ maxVoices = { placed: 40, flat: 52, amb: Infinity }, voiceHold = 2500, latencyHint = 'interactive' } = {}) {
    this.ctx = null; this.enabled = true; this.volume = 0.8; this.voices = 0; this.ambVoices = 0;
    this.maxVoices = maxVoices; this.voiceHold = voiceHold; this.latencyHint = latencyHint;
    this.gen = 0; this.rebuilds = 0;   // (gen: which context the voice counts belong to: rebuild())
    this.listener = { x: 0, y: 0, z: 0 };
    this.samples = null;   // a SampleBank (samples.js): useSamples()
  }
  // sound files to layer into the synthesised sounds (a SampleBank, loading or loaded); decoded once a context exists
  useSamples(bank) { this.samples = bank; if (this.ctx && bank) bank.decode(this.ctx); }
  // offlineCtx: render into an OfflineAudioContext instead (used to check the synthesis without speakers)
  init(offlineCtx = null) {
    // (resumed from 'suspended' and from Safari's 'interrupted': a hidden tab, another app taking the audio, a device change)
    if (this.ctx) { if (!this.offline && this.ctx.state !== 'running' && this.ctx.state !== 'closed') this.ctx.resume().catch(() => {}); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC && !offlineCtx) { this.enabled = false; return; }
    let ctx = offlineCtx;
    if (!ctx) { try { ctx = new AC({ latencyHint: this.latencyHint }); } catch { ctx = new AC(); } }
    this.ctx = ctx; this._clk = null; this._lag = null;
    this._levelSet = false;   // (a new context: its listener is set level again)
    this.offline = !!offlineCtx;
    // master: every sound of the world (its gain the world's gate, world()); then the muffler, then mix: the volume,
    // which a bus that skips the world's gate and muffling (music) joins, then the compressor
    this.master = ctx.createGain(); this.master.gain.value = this.worldLevel ?? 1;
    this.mix = ctx.createGain(); this.mix.gain.value = this.volume;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16; comp.knee.value = 12; comp.ratio.value = 5; comp.attack.value = 0.003; comp.release.value = 0.25;
    // muffling: everything passes a low-pass a game can close (the listener under water, say: muffle())
    this.muffler = ctx.createBiquadFilter(); this.muffler.type = 'lowpass'; this.muffler.frequency.value = 20000; this.muffler.Q.value = 0.5;
    this.master.connect(this.muffler).connect(this.mix).connect(comp).connect(ctx.destination);
    this.reverb = ctx.createConvolver();
    this.revGain = ctx.createGain(); this.revGain.gain.value = 0.33;
    this.reverb.connect(this.revGain).connect(this.master);
    // slap-back: the report coming back off the terrain a third of a second later, duller each time round
    this.echoIn = ctx.createGain(); this.echoIn.gain.value = 1;
    const eDelay = ctx.createDelay(1.0); eDelay.delayTime.value = 0.34;
    const eLp = ctx.createBiquadFilter(); eLp.type = 'lowpass'; eLp.frequency.value = 1300; eLp.Q.value = 0.5;
    const eFb = ctx.createGain(); eFb.gain.value = 0.3;
    const eOut = ctx.createGain(); eOut.gain.value = 0.5;
    this.echoIn.connect(eDelay).connect(eLp).connect(eOut).connect(this.master);
    eLp.connect(eFb).connect(eDelay);
    if (this.samples) this.samples.decode(ctx);
    // the noises and the reverb's shape: a few ms at a time with the page alive in between (at once, they were most of what a game's
    // main script did before its first picture: 55 ms on an M1, several times that on a slower processor), silent till they're
    // in (made); at once where a rendering waits for them, and kept for the next context (rebuild)
    this.made = false;
    const work = this._material(ctx), done = (kept) => { this._kept = kept; this.noise = kept.noise; this.brown = kept.brown; this.reverb.buffer = kept.ir; this.made = true; this.ready(); };
    if (this.offline || this._kept?.rate === ctx.sampleRate) { let q; while (!(q = work.next()).done); return done(q.value); }
    const step = () => {
      if (this.ctx !== ctx) return;
      const t = performance.now(); let q;
      do q = work.next(); while (!q.done && performance.now() - t < 4);
      if (q.done) done(q.value); else setTimeout(step, 8);
    };
    setTimeout(step, 8);
  }
  // the noise, brown noise for rumbles and the reverb's impulse response, handed over in pieces of about a tenth of a second of sound
  *_material(ctx) {
    const rate = ctx.sampleRate, len = rate * 2, some = 4095;
    if (this._kept?.rate === rate) return this._kept;
    const noise = ctx.createBuffer(1, len, rate), d = noise.getChannelData(0);
    for (let i = 0; i < len; i++) { d[i] = Math.random() * 2 - 1; if (!(i & some)) yield; }
    const brown = ctx.createBuffer(1, len, rate), b = brown.getChannelData(0); let last = 0;
    for (let i = 0; i < len; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; b[i] = last * 3.5; if (!(i & some)) yield; }
    // open-country reverb: a few distinct early returns (tree lines, buildings, the far slope), then a tail that
    // darkens as it dies, different in each ear
    // (reverbSecs: a shorter tail is a cheaper convolution - set it before init for a slow device; 2.8 s by default)
    const ir = ctx.createBuffer(2, Math.round(rate * (this.reverbSecs || 2.8)), rate);
    for (let c = 0; c < 2; c++) {
      const ch = ir.getChannelData(c), n = ch.length;
      let lp = 0;
      for (let i = 0; i < n; i++) {
        const u = i / n, w = 1 - u, k = 0.6 * w + 0.03;            // one-pole low-pass closing over time
        lp += ((Math.random() * 2 - 1) - lp) * k;
        ch[i] = lp * (w * w * w) * (0.5 + 1.5 * u * w * 4 * 0.25 + 0.5);
        if (!(i & some)) yield;
      }
      for (let e = 0; e < 6; e++) {
        const at = Math.round(rate * (0.05 + Math.random() * 0.42)), amp = 0.9 - e * 0.1, w = Math.round(rate * 0.004);
        let l2 = 0;
        for (let k = 0; k < w * 6 && at + k < n; k++) { l2 += ((Math.random() * 2 - 1) - l2) * 0.35; ch[at + k] += l2 * amp * Math.exp(-k / w); }
      }
    }
    return { rate, noise, brown, ir };
  }
  // the graph is up and the noises made (once a context): a subclass starts its ambience here
  ready() {}
  // the looping voices playing now (engines and the like): each takes a place from maxVoices' placed and flat
  loopLoad() { return 0; }
  // a subclass drops everything it made in the old context (nodes, voices, times on its clock): rebuild()
  forget() {}
  // A new context in place of this one (an overloaded one Safari has given up on: clockStuck()): the old is closed,
  // the subclass forgets its nodes, and init() builds the graph again (ready() starting the ambience again). The
  // caller attaches what else played into it (music) again. A new context on iOS waits for a tap to run.
  rebuild() {
    if (!this.ctx || this.offline) return;
    const old = this.ctx;
    this.ctx = null; this.master = this.mix = this.muffler = this.reverb = this.echoIn = null;
    this._poolCtx = null; this._pools = null;
    this.gen++; this.voices = 0; this.ambVoices = 0; this.rebuilds++;
    this.forget();
    try { old.close().catch(() => {}); } catch { /* already closed */ }
    this.init();
  }
  // Ask once a second or so with the page in view (wallMs: performance.now()). true: the context says it's running
  // but its clock hasn't moved for `ms` - Safari leaves an overloaded context like that, silent for good
  clockStuck(wallMs, ms = 2500) {
    const c = this.ctx;
    if (!c || this.offline || c.state !== 'running') { this._clk = null; return false; }
    const t = c.currentTime;
    if (!this._clk || t > this._clk.t + 0.05) { this._clk = { t, w: wallMs }; return false; }
    return wallMs - this._clk.w > ms;
  }
  // how the audio thread is keeping up, since the last call (a telemetry sample's window): lag is the wall's seconds
  // less the context clock's (a render thread that misses its deadlines - heard as crackle - falls behind the wall)
  health(wallMs) {
    const c = this.ctx;
    if (!c) return { state: 'none' };
    const t = c.currentTime, prev = this._lag;
    this._lag = { t, w: wallMs };
    const lag = prev && c.state === 'running' ? Math.round(((wallMs - prev.w) / 1000 - (t - prev.t)) * 1000) / 1000 : null;
    return {
      state: c.state, rate: c.sampleRate, hint: this.latencyHint,
      base: c.baseLatency != null ? Math.round(c.baseLatency * 1e4) / 10 : null, out: c.outputLatency ? Math.round(c.outputLatency * 1e4) / 10 : null,   // (ms)
      voices: this.voices, amb: this.ambVoices, loops: this.loopLoad(), lag, rebuilds: this.rebuilds,
    };
  }
  // close the muffling low-pass to `freq` (20000: open), easing over tau seconds
  muffle(freq, tau) {
    if (!this.muffler) return;
    const t = this.ctx.currentTime;
    this.muffler.frequency.cancelScheduledValues(t);
    this.muffler.frequency.setTargetAtTime(freq, t, tau);
  }
  setVolume(v) { this.volume = v; if (this.mix) this.mix.gain.value = v; }
  // the world's sounds faded to v (0 silent .. 1) over tau seconds; what joins mix (music) is untouched
  world(v, tau = 0.5) {
    if (this.worldLevel === v) return;
    this.worldLevel = v;
    if (!this.master) return;
    const t = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(t);
    this.master.gain.setTargetAtTime(v, t, tau);
  }


  setListener(x, y, z, yaw) {
    this.listener.x = x; this.listener.y = y; this.listener.z = z;
    // (told only while it runs: a context not started yet, or paused, keeps every value it's told and goes through them all at each
    // new one - a page left standing before its first click grew slower by the minute)
    if (!this.ctx || !(this.offline || this.ctx.state === 'running')) return;
    const L = this.ctx.listener, t = this.ctx.currentTime;
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    if (L.positionX) {
      L.positionX.setValueAtTime(x, t); L.positionY.setValueAtTime(y, t); L.positionZ.setValueAtTime(z, t);
      L.forwardX.setValueAtTime(fx, t); L.forwardZ.setValueAtTime(fz, t);
      if (!this._levelSet) { this._levelSet = true; L.forwardY.setValueAtTime(0, t); L.upX.setValueAtTime(0, t); L.upY.setValueAtTime(1, t); L.upZ.setValueAtTime(0, t); }   // (level and upright: once, not every frame)
    } else { L.setPosition(x, y, z); L.setOrientation(fx, 0, fz, 0, 1, 0); }
  }

  // Build an output chain for a world-space sound; returns {input, when} or null
  _live() { return !!this.ctx && this.made && this.enabled && (this.offline || this.ctx.state === 'running'); }
  // echo: how much of the sound goes to the slap-back bus (loud reports outdoors)
  // amb: a background sound (creature, rain drop): never counted against, or blocked by, the voice limit
  // air: how far the air carries the highs, times the default (a recording made at a distance already has its own
  // dullness and echo: a larger air keeps the distance filter and the reverb send from adding them twice)
  _chain(pos, gain, maxDist = 400, echo = 0, amb = false, air = 1) {
    if (!this._live()) return null;
    const mv = this.maxVoices;
    if (amb ? this.ambVoices >= (mv.amb ?? Infinity) : this.voices + this.loopLoad() > (pos ? mv.placed : mv.flat)) return null;
    const ctx = this.ctx;
    let when = ctx.currentTime, dist = 0, d = 0;
    if (pos) {
      const dx = pos[0] - this.listener.x, dy = pos[1] - this.listener.y, dz = pos[2] - this.listener.z;
      d = Math.hypot(dx, dy, dz);
      if (d > maxDist) return null;   // (before any node is made: a sound out of reach - most footsteps and impacts in a
                                      // battle - had left a gain node behind, each disposed of only in a full GC's pause)
    }
    const h = this._head(!!pos, !!echo);   // the chain's nodes: kept ones, wired once (_head)
    const out = h.out; out.gain.value = gain;
    if (pos) {
      const pan = h.pan;
      placeAt(pan, pos);
      h.lp.frequency.value = Math.max(700, 18000 * Math.exp(-d / (70 * air)));
      h.send.gain.value = Math.min(0.9, 0.15 + d / (120 * air));
      if (echo) h.es.gain.value = echo * Math.min(1, 0.4 + d / 150) * 4 / Math.max(4, d * 1.1);
      when += d > 25 ? d / 343 : 0;
      dist = d;
    } else if (echo) h.es.gain.value = echo * 0.5;
    h.free = when + CHAIN_REUSE;
    const gen = this.gen;
    if (!amb) { this.voices++; setTimeout(() => { if (gen === this.gen) this.voices--; }, this.voiceHold); }
    else if (mv.amb !== Infinity && mv.amb != null) { this.ambVoices++; setTimeout(() => { if (gen === this.gen) this.ambVoices--; }, this.voiceHold); }
    return { out, when, d: dist };
  }
  // A one-shot chain's nodes behind its input - placed: a low-pass into a panner into the master, the low-pass's send
  // to the reverb (and the echo's); flat: the sends - reused once the sound that last had them is long over
  // (CHAIN_REUSE after it started), their parameters set again. Its input, out, is new each time: callers connect
  // anything into it, so the last sound's out is disconnected first, taking all of it away from the kept nodes (what
  // still feeds a node that sounds again comes through: a filter's last state rings into it). Made afresh, a battle's
  // ~20 chains a second were each 4-5 nodes the browser disposed of in a full GC's pause (an AudioNode's pre-finalizer)
  _head(placed, echo) {
    const ctx = this.ctx;
    if (this._poolCtx !== ctx) { this._poolCtx = ctx; this._pools = [[], [], [], []]; }
    const pool = this._pools[(placed ? 1 : 0) | (echo ? 2 : 0)];
    let h = pool.length && pool[0].free <= ctx.currentTime ? pool.shift() : null;
    if (h) h.out.disconnect();
    else {
      h = { out: null, lp: null, pan: null, send: ctx.createGain(), es: echo ? ctx.createGain() : null, free: 0 };
      if (placed) {
        const pan = h.pan = ctx.createPanner();
        pan.panningModel = 'equalpower'; pan.distanceModel = 'inverse'; pan.refDistance = 4; pan.rolloffFactor = 1.1; pan.maxDistance = 10000;
        const lp = h.lp = ctx.createBiquadFilter(); lp.type = 'lowpass';
        lp.connect(pan).connect(this.master);
        lp.connect(h.send).connect(this.reverb);
        if (echo) lp.connect(h.es).connect(this.echoIn);
      } else {
        h.send.gain.value = 0.12;
        h.send.connect(this.reverb);
        if (echo) h.es.connect(this.echoIn);
      }
    }
    const out = h.out = ctx.createGain();
    if (placed) out.connect(h.lp);
    else { out.connect(this.master); out.connect(h.send); if (echo) out.connect(h.es); }
    pool.push(h);
    return h;
  }

  _noise(dst, when, dur, { type = 'bandpass', freq = 1500, q = 0.8, gain = 1, attack = 0.001, decay = dur, sweepTo = 0, buffer = null, rate = 1 }) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource(); src.buffer = buffer || this.noise; src.playbackRate.value = rate;
    if (dur * rate > src.buffer.duration * 0.9) src.loop = true;   // longer than the noise buffer: keep going instead of cutting off
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, when); f.Q.value = q;
    if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, when + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, when);
    g.gain.exponentialRampToValueAtTime(gain, when + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, when + decay);
    src.connect(f).connect(g).connect(dst);
    src.start(when, Math.random() * Math.max(0, 1.9 - dur / rate), dur + 0.05);
  }
  // a sample layer (useSamples): one of id's variations into dst; false when there is none (or not decoded yet), so
  // the caller plays its synthesised fallback. opts: gain, rate, pick, dur (see SampleBank.play)
  _hasSample(id) { return !!this.samples && !!this.ctx && this.samples.has(id, this.ctx.sampleRate); }
  _sample(dst, when, id, opts) { return !!this.samples && !!this.ctx && !!this.samples.play(this.ctx, dst, when, id, opts); }
  _tone(dst, when, dur, f0, f1, gain, type = 'sine') {
    const ctx = this.ctx;
    const o = ctx.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(f0, when); o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), when + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, when); g.gain.exponentialRampToValueAtTime(gain, when + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
    o.connect(g).connect(dst); o.start(when); o.stop(when + dur + 0.05);
  }

  // struck metal: a handful of inharmonic partials ringing down together
  _metal(dst, when, freqs, dur, gain) {
    for (let i = 0; i < freqs.length; i++) this._tone(dst, when, dur * (1 - i * 0.12), freqs[i], freqs[i] * 0.995, gain / (1 + i * 0.6), i % 2 ? 'triangle' : 'sine');
  }
  // a looping voice's output: a gain into a panner (refDistance ref) into the master, with a little reverb
  _voiceOut(ref = 6) {
    const ctx = this.ctx;
    const out = ctx.createGain(); out.gain.value = 0;
    const pan = ctx.createPanner(); pan.panningModel = 'equalpower'; pan.distanceModel = 'inverse'; pan.refDistance = ref; pan.rolloffFactor = 1.0;
    out.connect(pan).connect(this.master);
    const send = ctx.createGain(); send.gain.value = 0.15; pan.connect(send).connect(this.reverb);
    return { out, pan };
  }
  _loop(buffer, dst) {
    const s = this.ctx.createBufferSource(); s.buffer = buffer; s.loop = true;
    s.loopStart = 0; s.loopEnd = buffer.duration;
    s.connect(dst); s.start(this.ctx.currentTime, Math.random() * buffer.duration);
    return s;
  }
}
