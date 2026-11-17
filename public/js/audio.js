// Procedural WebAudio: gunfire, explosions, impacts, UI, footsteps, ambience.
// Positional via PannerNode; far sounds are low-passed, delayed by speed of sound and sent to reverb.
export class Audio {
  constructor() {
    this.ctx = null; this.enabled = true; this.volume = 0.8; this.voices = 0;
    this.listener = { x: 0, y: 0, z: 0 };
  }
  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) { this.enabled = false; return; }
    const ctx = this.ctx = new AC({ latencyHint: 'interactive' });
    this.master = ctx.createGain(); this.master.gain.value = this.volume;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16; comp.knee.value = 12; comp.ratio.value = 5; comp.attack.value = 0.003; comp.release.value = 0.25;
    this.master.connect(comp).connect(ctx.destination);
    // noise
    const len = ctx.sampleRate * 2;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    // brown noise for rumbles
    this.brown = ctx.createBuffer(1, len, ctx.sampleRate);
    const b = this.brown.getChannelData(0); let last = 0;
    for (let i = 0; i < len; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; b[i] = last * 3.5; }
    // reverb impulse
    const ir = ctx.createBuffer(2, ctx.sampleRate * 2.2, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const ch = ir.getChannelData(c);
      for (let i = 0; i < ch.length; i++) ch[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / ch.length, 3.2);
    }
    this.reverb = ctx.createConvolver(); this.reverb.buffer = ir;
    this.revGain = ctx.createGain(); this.revGain.gain.value = 0.35;
    this.reverb.connect(this.revGain).connect(this.master);
    this.startAmbience();
  }
  setVolume(v) { this.volume = v; if (this.master) this.master.gain.value = v; }

  setListener(x, y, z, yaw) {
    this.listener.x = x; this.listener.y = y; this.listener.z = z;
    if (!this.ctx) return;
    const L = this.ctx.listener, t = this.ctx.currentTime;
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    if (L.positionX) {
      L.positionX.setValueAtTime(x, t); L.positionY.setValueAtTime(y, t); L.positionZ.setValueAtTime(z, t);
      L.forwardX.setValueAtTime(fx, t); L.forwardY.setValueAtTime(0, t); L.forwardZ.setValueAtTime(fz, t);
      L.upX.setValueAtTime(0, t); L.upY.setValueAtTime(1, t); L.upZ.setValueAtTime(0, t);
    } else { L.setPosition(x, y, z); L.setOrientation(fx, 0, fz, 0, 1, 0); }
  }

  // Build an output chain for a world-space sound; returns {input, when} or null
  _chain(pos, gain, maxDist = 400) {
    if (!this.ctx || !this.enabled || this.ctx.state !== 'running') return null;
    if (this.voices > 40) return null;
    const ctx = this.ctx;
    const out = ctx.createGain(); out.gain.value = gain;
    let when = ctx.currentTime;
    if (pos) {
      const dx = pos[0] - this.listener.x, dy = pos[1] - this.listener.y, dz = pos[2] - this.listener.z;
      const d = Math.hypot(dx, dy, dz);
      if (d > maxDist) return null;
      const pan = ctx.createPanner();
      pan.panningModel = 'equalpower'; pan.distanceModel = 'inverse'; pan.refDistance = 4; pan.rolloffFactor = 1.1; pan.maxDistance = 10000;
      if (pan.positionX) { pan.positionX.value = pos[0]; pan.positionY.value = pos[1]; pan.positionZ.value = pos[2]; } else pan.setPosition(pos[0], pos[1], pos[2]);
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = Math.max(700, 18000 * Math.exp(-d / 70));
      out.connect(lp).connect(pan).connect(this.master);
      const send = ctx.createGain(); send.gain.value = Math.min(0.9, 0.15 + d / 120);
      lp.connect(send).connect(this.reverb);
      when += d > 25 ? d / 343 : 0;
    } else {
      out.connect(this.master);
      const send = ctx.createGain(); send.gain.value = 0.12; out.connect(send).connect(this.reverb);
    }
    this.voices++;
    setTimeout(() => this.voices--, 2500);
    return { out, when };
  }

  _noise(dst, when, dur, { type = 'bandpass', freq = 1500, q = 0.8, gain = 1, attack = 0.001, decay = dur, sweepTo = 0, buffer = null, rate = 1 }) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource(); src.buffer = buffer || this.noise; src.playbackRate.value = rate;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, when); f.Q.value = q;
    if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, when + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, when);
    g.gain.exponentialRampToValueAtTime(gain, when + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, when + decay);
    src.connect(f).connect(g).connect(dst);
    src.start(when, Math.random() * Math.max(0, 1.9 - dur / rate), dur + 0.05);
  }
  _tone(dst, when, dur, f0, f1, gain, type = 'sine') {
    const ctx = this.ctx;
    const o = ctx.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(f0, when); o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), when + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, when); g.gain.exponentialRampToValueAtTime(gain, when + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
    o.connect(g).connect(dst); o.start(when); o.stop(when + dur + 0.05);
  }

  shot(pos, weapon, local) {
    const c = this._chain(local ? null : pos, local ? 0.55 : 1.1);
    if (!c) return;
    const r = 0.92 + Math.random() * 0.16;
    if (weapon === 1) {
      this._noise(c.out, c.when, 0.9, { type: 'lowpass', freq: 2500, sweepTo: 300, gain: 1.0, decay: 0.9 });
      this._noise(c.out, c.when, 0.15, { type: 'highpass', freq: 3000, gain: 0.5 });
      this._tone(c.out, c.when, 0.35, 90, 35, 0.9);
      return;
    }
    this._noise(c.out, c.when, 0.16, { freq: 1300 * r, q: 0.6, gain: 1.0, decay: 0.16 });
    this._noise(c.out, c.when, 0.045, { type: 'highpass', freq: 4000, gain: local ? 0.7 : 0.4, decay: 0.045 });
    this._tone(c.out, c.when, 0.09, 150 * r, 45, local ? 0.9 : 0.6);
    if (local) this._noise(c.out, c.when + 0.02, 0.35, { type: 'lowpass', freq: 600, gain: 0.25, decay: 0.35, buffer: this.brown });
  }

  explosion(pos, big = true) {
    const c = this._chain(pos, big ? 3.0 : 2.4, 900);
    if (!c) return;
    this._noise(c.out, c.when, 2.2, { type: 'lowpass', freq: 3500, sweepTo: 120, gain: 1.0, attack: 0.004, decay: 2.2 });
    this._noise(c.out, c.when, 1.6, { type: 'lowpass', freq: 400, gain: 1.0, attack: 0.01, decay: 1.6, buffer: this.brown });
    this._tone(c.out, c.when, 0.9, 70, 25, 1.0);
    this._noise(c.out, c.when + 0.05, 1.2, { type: 'bandpass', freq: 5000, q: 0.5, gain: 0.08, decay: 1.2 }); // debris rattle
  }

  impact(pos, kind) {
    const c = this._chain(pos, 0.35, 60);
    if (!c) return;
    if (kind === 2) this._noise(c.out, c.when, 0.08, { freq: 2600, q: 1.2, gain: 0.7, decay: 0.08 });
    else if (kind === 4) this._noise(c.out, c.when, 0.25, { type: 'lowpass', freq: 1500, gain: 0.5, decay: 0.25 });
    else this._noise(c.out, c.when, 0.07, { type: 'lowpass', freq: 900, gain: 0.6, decay: 0.07 });
  }
  crumble(pos) {
    const c = this._chain(pos, 1.0, 250);
    if (!c) return;
    this._noise(c.out, c.when, 1.0, { type: 'lowpass', freq: 1800, sweepTo: 300, gain: 0.8, decay: 1.0, buffer: this.brown, rate: 1.5 });
    this._noise(c.out, c.when + 0.08, 0.6, { freq: 3000, q: 0.4, gain: 0.15, decay: 0.6 });
  }
  whiz(pos) {
    const c = this._chain(pos, 0.25, 20);
    if (!c) return;
    this._noise(c.out, c.when, 0.12, { freq: 3500, q: 6, gain: 0.6, attack: 0.03, decay: 0.12, sweepTo: 1400 });
  }
  hit(head, kill) {
    const c = this._chain(null, 0.35);
    if (!c) return;
    this._tone(c.out, c.when, 0.05, head ? 2600 : 1800, head ? 2400 : 1600, 0.5, 'triangle');
    if (kill) this._tone(c.out, c.when + 0.07, 0.12, 900, 700, 0.5, 'triangle');
  }
  hurt() {
    const c = this._chain(null, 0.5);
    if (!c) return;
    this._noise(c.out, c.when, 0.18, { type: 'lowpass', freq: 400, gain: 0.9, decay: 0.18, buffer: this.brown });
  }
  click(f = 3000, g = 0.25) {
    const c = this._chain(null, g);
    if (!c) return;
    this._noise(c.out, c.when, 0.03, { freq: f, q: 3, gain: 1, decay: 0.03 });
  }
  reload() { this.click(1800, 0.3); setTimeout(() => this.click(2600, 0.3), 600); setTimeout(() => this.click(1400, 0.35), 1500); }
  step(pos, local, soft) {
    const c = this._chain(local ? null : pos, local ? 0.12 : 0.25, 35);
    if (!c) return;
    this._noise(c.out, c.when, 0.08, { type: 'lowpass', freq: soft ? 500 : 900, gain: 0.8, decay: 0.08 });
  }
  flagTone(good) {
    const c = this._chain(null, 0.25);
    if (!c) return;
    const n = good ? [523, 659, 784] : [392, 330, 262];
    n.forEach((f, i) => this._tone(c.out, c.when + i * 0.11, 0.25, f, f, 0.5, 'triangle'));
  }
  throwSound(pos) {
    const c = this._chain(pos, 0.3, 40);
    if (!c) return;
    this._noise(c.out, c.when, 0.18, { freq: 900, q: 1, gain: 0.5, attack: 0.05, decay: 0.18 });
  }
  startAmbience() {
    const ctx = this.ctx;
    // wind
    const src = ctx.createBufferSource(); src.buffer = this.brown; src.loop = true;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 350; f.Q.value = 0.6;
    const g = ctx.createGain(); g.gain.value = 0.05;
    src.connect(f).connect(g).connect(this.master); src.start();
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.09;
    const lg = ctx.createGain(); lg.gain.value = 120;
    lfo.connect(lg).connect(f.frequency); lfo.start();
    this.wind = { f, g };
    // rain
    const rs = ctx.createBufferSource(); rs.buffer = this.noise; rs.loop = true;
    const rf = ctx.createBiquadFilter(); rf.type = 'lowpass'; rf.frequency.value = 3500;
    const rh = ctx.createBiquadFilter(); rh.type = 'highpass'; rh.frequency.value = 400;
    const rg = ctx.createGain(); rg.gain.value = 0;
    rs.connect(rh).connect(rf).connect(rg).connect(this.master); rs.start();
    this.rainNode = { rf, rg };
    this.engines = new Map();
  }

  setWeather(windSpeed, rain, indoor) {
    if (!this.wind) return;
    const t = this.ctx.currentTime;
    this.wind.g.gain.setTargetAtTime(0.025 + Math.min(25, windSpeed) * 0.009, t, 0.5);
    this.wind.f.frequency.setTargetAtTime(220 + windSpeed * 35, t, 0.5);
    this.rainNode.rg.gain.setTargetAtTime(rain * 0.32, t, 0.5);
    this.rainNode.rf.frequency.setTargetAtTime(indoor ? 700 : 3500, t, 0.3);
  }

  thunder(distance) {
    const c = this._chain(null, Math.max(0.15, 1.6 - distance / 250));
    if (!c) return;
    const when = c.when + distance / 343;
    const lp = Math.max(250, 3000 - distance * 8);
    this._noise(c.out, when, 0.25, { type: 'lowpass', freq: lp, gain: 1.0, attack: 0.005, decay: 0.25 });
    this._noise(c.out, when + 0.1, 3.5, { type: 'lowpass', freq: lp * 0.4, sweepTo: 80, gain: 0.9, attack: 0.3, decay: 3.5, buffer: this.brown });
    this._noise(c.out, when + 0.6, 2.5, { type: 'lowpass', freq: 180, gain: 0.7, attack: 0.4, decay: 2.5, buffer: this.brown });
  }

  cannon(pos, local) {
    const c = this._chain(local ? null : pos, local ? 1.3 : 2.6, 900);
    if (!c) return;
    this._noise(c.out, c.when, 0.5, { type: 'lowpass', freq: 5000, sweepTo: 400, gain: 1.0, attack: 0.002, decay: 0.5 });
    this._noise(c.out, c.when, 1.8, { type: 'lowpass', freq: 300, gain: 1.0, decay: 1.8, buffer: this.brown });
    this._tone(c.out, c.when, 0.5, 90, 28, 1.0);
  }
  mg(pos, local) {
    const c = this._chain(local ? null : pos, local ? 0.5 : 1.0);
    if (!c) return;
    const r = 0.9 + Math.random() * 0.15;
    this._noise(c.out, c.when, 0.14, { freq: 900 * r, q: 0.7, gain: 1.0, decay: 0.14 });
    this._tone(c.out, c.when, 0.08, 110 * r, 40, 0.8);
  }
  vehicleExplosion(pos) {
    this.explosion(pos, true);
    const c = this._chain(pos, 1.2, 700);
    if (c) this._noise(c.out, c.when + 0.15, 1.5, { freq: 1800, q: 2, gain: 0.4, decay: 1.5 }); // metal clatter
  }

  // Continuous engine voices. Call every frame for visible vehicles; stale voices fade out.
  engine(id, type, pos, throttle, speed, frame) {
    if (!this.ctx || this.ctx.state !== 'running' || !this.engines) return;
    const ctx = this.ctx, t = ctx.currentTime;
    let e = this.engines.get(id);
    if (!e) {
      if (this.engines.size >= 8) return;
      const out = ctx.createGain(); out.gain.value = 0;
      const pan = ctx.createPanner(); pan.panningModel = 'equalpower'; pan.distanceModel = 'inverse'; pan.refDistance = 6; pan.rolloffFactor = 1.0;
      out.connect(pan).connect(this.master);
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 600;
      lp.connect(out);
      const osc = ctx.createOscillator(); osc.type = 'sawtooth'; osc.frequency.value = 50;
      const og = ctx.createGain(); og.gain.value = type === 2 ? 0.15 : 0.5;
      osc.connect(og).connect(lp); osc.start();
      const ns = ctx.createBufferSource(); ns.buffer = type === 2 ? this.brown : this.noise; ns.loop = true;
      const nf = ctx.createBiquadFilter(); nf.type = 'bandpass'; nf.frequency.value = type === 2 ? 180 : 300; nf.Q.value = 0.8;
      const am = ctx.createGain(); am.gain.value = 0.5;
      ns.connect(nf).connect(am).connect(lp); ns.start();
      // amplitude modulation: rotor thump / track clatter
      const lfo = ctx.createOscillator(); lfo.type = type === 2 ? 'square' : 'sine'; lfo.frequency.value = 12;
      const lg = ctx.createGain(); lg.gain.value = type === 1 ? 0.05 : 0.45;
      lfo.connect(lg).connect(am.gain); lfo.start();
      e = { out, pan, lp, osc, lfo, ns, nf, type, frame };
      this.engines.set(id, e);
    }
    e.frame = frame;
    if (e.pan.positionX) { e.pan.positionX.setTargetAtTime(pos[0], t, 0.05); e.pan.positionY.setTargetAtTime(pos[1], t, 0.05); e.pan.positionZ.setTargetAtTime(pos[2], t, 0.05); }
    else e.pan.setPosition(pos[0], pos[1], pos[2]);
    const load = Math.min(1, Math.abs(throttle) * 0.6 + speed / 25);
    if (type === 0) { e.osc.frequency.setTargetAtTime(38 + load * 32, t, 0.2); e.lfo.frequency.setTargetAtTime(2 + speed * 1.6, t, 0.2); e.lp.frequency.setTargetAtTime(350 + load * 500, t, 0.2); }
    else if (type === 1) { e.osc.frequency.setTargetAtTime(55 + load * 110, t, 0.15); e.lp.frequency.setTargetAtTime(500 + load * 900, t, 0.15); }
    else { e.osc.frequency.setTargetAtTime(90 + throttle * 30, t, 0.3); e.lfo.frequency.setTargetAtTime(throttle > 0 ? 13 : 4, t, 0.8); e.lp.frequency.setTargetAtTime(800, t, 0.3); }
    e.out.gain.setTargetAtTime((type === 2 ? (throttle > 0 ? 0.9 : 0.15) : 0.25 + load * 0.45), t, 0.25);
  }
  pruneEngines(frame) {
    if (!this.engines) return;
    for (const [id, e] of this.engines) {
      if (e.frame === frame) continue;
      e.out.gain.setTargetAtTime(0, this.ctx.currentTime, 0.2);
      if (frame - e.frame > 30) { try { e.osc.stop(); e.lfo.stop(); e.ns.stop(); } catch { /* ignore */ } e.out.disconnect(); this.engines.delete(id); }
    }
  }
}
