// Procedural WebAudio core: a master bus through a compressor and a muffling low-pass, noise buffers (white and brown),
// an outdoor reverb and a slap-back echo, the listener, and positional one-shot chains with a voice limit. Far sounds
// are low-passed, delayed by the speed of sound and sent to the reverb. A game subclasses AudioCore and builds its
// sounds from _chain (where it plays), _noise / _tone / _metal (what plays), _loop and _voiceOut (looping voices), and
// may layer sound files over them with _sample (a SampleBank from samples.js, given with useSamples).
//
// To check synthesis without speakers: init(new OfflineAudioContext(2, sr * secs, sr)), trigger sounds, then
// startRendering() and look at peak, RMS and energy per band.
export class AudioCore {
  // maxVoices: how many sounds may play at once, placed in the world / without a position (beyond that new ones are
  // dropped; background sounds don't count); voiceHold: how long (ms) a sound counts against it
  constructor({ maxVoices = { placed: 40, flat: 52 }, voiceHold = 2500 } = {}) {
    this.ctx = null; this.enabled = true; this.volume = 0.8; this.voices = 0;
    this.maxVoices = maxVoices; this.voiceHold = voiceHold;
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
    const ctx = this.ctx = offlineCtx || new AC({ latencyHint: 'interactive' });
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
    // noise
    const len = ctx.sampleRate * 2;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    // brown noise for rumbles
    this.brown = ctx.createBuffer(1, len, ctx.sampleRate);
    const b = this.brown.getChannelData(0); let last = 0;
    for (let i = 0; i < len; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; b[i] = last * 3.5; }
    // open-country reverb: a few distinct early returns (tree lines, buildings, the far slope), then a tail that
    // darkens as it dies, different in each ear
    // (reverbSecs: a shorter tail is a cheaper convolution - set it before init for a slow device; 2.8 s by default)
    const ir = ctx.createBuffer(2, Math.round(ctx.sampleRate * (this.reverbSecs || 2.8)), ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const ch = ir.getChannelData(c), n = ch.length;
      let lp = 0;
      for (let i = 0; i < n; i++) {
        const u = i / n, k = 0.6 * (1 - u) + 0.03;            // one-pole low-pass closing over time
        lp += ((Math.random() * 2 - 1) - lp) * k;
        ch[i] = lp * Math.pow(1 - u, 3.0) * (0.5 + 1.5 * u * (1 - u) * 4 * 0.25 + 0.5);
      }
      for (let e = 0; e < 6; e++) {
        const at = Math.round(ctx.sampleRate * (0.05 + Math.random() * 0.42)), amp = 0.9 - e * 0.1, w = Math.round(ctx.sampleRate * 0.004);
        let l2 = 0;
        for (let k = 0; k < w * 6 && at + k < n; k++) { l2 += ((Math.random() * 2 - 1) - l2) * 0.35; ch[at + k] += l2 * amp * Math.exp(-k / w); }
      }
    }
    this.reverb = ctx.createConvolver(); this.reverb.buffer = ir;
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
    this.ready();
  }
  // the graph is up (once): a subclass starts its ambience here
  ready() {}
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
    if (!this.ctx) return;
    const L = this.ctx.listener, t = this.ctx.currentTime;
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    if (L.positionX) {
      L.positionX.setValueAtTime(x, t); L.positionY.setValueAtTime(y, t); L.positionZ.setValueAtTime(z, t);
      L.forwardX.setValueAtTime(fx, t); L.forwardZ.setValueAtTime(fz, t);
      if (!this._levelSet) { this._levelSet = true; L.forwardY.setValueAtTime(0, t); L.upX.setValueAtTime(0, t); L.upY.setValueAtTime(1, t); L.upZ.setValueAtTime(0, t); }   // (level and upright: once, not every frame)
    } else { L.setPosition(x, y, z); L.setOrientation(fx, 0, fz, 0, 1, 0); }
  }

  // Build an output chain for a world-space sound; returns {input, when} or null
  _live() { return !!this.ctx && this.enabled && (this.offline || this.ctx.state === 'running'); }
  // echo: how much of the sound goes to the slap-back bus (loud reports outdoors)
  // amb: a background sound (creature, rain drop): never counted against, or blocked by, the voice limit
  // air: how far the air carries the highs, times the default (a recording made at a distance already has its own
  // dullness and echo: a larger air keeps the distance filter and the reverb send from adding them twice)
  _chain(pos, gain, maxDist = 400, echo = 0, amb = false, air = 1) {
    if (!this._live()) return null;
    if (!amb && this.voices > (pos ? this.maxVoices.placed : this.maxVoices.flat)) return null;
    const ctx = this.ctx;
    const out = ctx.createGain(); out.gain.value = gain;
    let when = ctx.currentTime, dist = 0;
    if (pos) {
      const dx = pos[0] - this.listener.x, dy = pos[1] - this.listener.y, dz = pos[2] - this.listener.z;
      const d = Math.hypot(dx, dy, dz);
      if (d > maxDist) return null;
      const pan = ctx.createPanner();
      pan.panningModel = 'equalpower'; pan.distanceModel = 'inverse'; pan.refDistance = 4; pan.rolloffFactor = 1.1; pan.maxDistance = 10000;
      if (pan.positionX) { pan.positionX.value = pos[0]; pan.positionY.value = pos[1]; pan.positionZ.value = pos[2]; } else pan.setPosition(pos[0], pos[1], pos[2]);
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = Math.max(700, 18000 * Math.exp(-d / (70 * air)));
      out.connect(lp).connect(pan).connect(this.master);
      const send = ctx.createGain(); send.gain.value = Math.min(0.9, 0.15 + d / (120 * air));
      lp.connect(send).connect(this.reverb);
      if (echo) { const es = ctx.createGain(); es.gain.value = echo * Math.min(1, 0.4 + d / 150) * 4 / Math.max(4, d * 1.1); lp.connect(es).connect(this.echoIn); }
      when += d > 25 ? d / 343 : 0;
      dist = d;
    } else {
      out.connect(this.master);
      const send = ctx.createGain(); send.gain.value = 0.12; out.connect(send).connect(this.reverb);
      if (echo) { const es = ctx.createGain(); es.gain.value = echo * 0.5; out.connect(es).connect(this.echoIn); }
    }
    if (!amb) { this.voices++; setTimeout(() => this.voices--, this.voiceHold); }
    return { out, when, d: dist };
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
