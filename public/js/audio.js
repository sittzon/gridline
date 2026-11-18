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
    // underwater muffling: everything passes a low-pass that closes when the listener is submerged
    this.uw = ctx.createBiquadFilter(); this.uw.type = 'lowpass'; this.uw.frequency.value = 20000; this.uw.Q.value = 0.5;
    this.master.connect(this.uw).connect(comp).connect(ctx.destination);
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
  setUnderwater(on) {
    if (!this.uw || this.isUnder === on) return;
    this.isUnder = on;
    const t = this.ctx.currentTime;
    this.uw.frequency.cancelScheduledValues(t);
    this.uw.frequency.setTargetAtTime(on ? 420 : 20000, t, on ? 0.04 : 0.12);
    if (on) this.splash(null);
  }
  splash(pos) {
    const c = this._chain(pos, 0.5, 60);
    if (!c) return;
    this._noise(c.out, c.when, 0.5, { type: 'lowpass', freq: 1400, sweepTo: 300, gain: 0.8, attack: 0.01, decay: 0.5 });
    this._noise(c.out, c.when + 0.05, 0.9, { type: 'bandpass', freq: 600, q: 2, gain: 0.25, decay: 0.9, buffer: this.brown });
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

  // knife swing (whoosh), plus a thud / scrape if it connected
  knife(pos, hitKind = 0) {
    const c = this._chain(pos, pos ? 0.5 : 0.35, 30);
    if (!c) return;
    this._noise(c.out, c.when, 0.16, { type: 'bandpass', freq: 900, q: 1.4, gain: 0.8, attack: 0.05, decay: 0.16, sweepTo: 2600 });
    if (hitKind === 3) this._noise(c.out, c.when + 0.08, 0.12, { type: 'lowpass', freq: 500, gain: 0.9, decay: 0.12, buffer: this.brown });
    else if (hitKind) this._noise(c.out, c.when + 0.08, 0.06, { freq: 3200, q: 2, gain: 0.5, decay: 0.06 });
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
  // breaking glass: a bright crack and a shower of high tinkles
  glass(pos) {
    const c = this._chain(pos, 0.55);
    if (!c) return;
    this._tone(c.out, c.when, 0.05, 3200, 1800, 0.5, 'square');
    for (let i = 0; i < 6; i++) { const f = 2600 + Math.random() * 3200; this._tone(c.out, c.when + 0.03 + Math.random() * 0.35, 0.04 + Math.random() * 0.05, f, f * 0.96, 0.18, 'triangle'); }
  }
  // kill confirmed: a short rising sting, one note higher per multi-kill step, brighter for headshots
  killSting(multi = 1, head = false) {
    const c = this._chain(null, 0.28);
    if (!c) return;
    const base = 520 * Math.pow(1.19, Math.min(4, multi) - 1);
    this._tone(c.out, c.when + 0.02, 0.08, base, base, 0.45, 'square');
    this._tone(c.out, c.when + 0.1, 0.16, base * 1.5, base * (head ? 1.62 : 1.5), 0.4, 'triangle');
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

  // ---------------- vehicle engines ----------------
  // Engines are synthesised from looped buffers of individual firing pulses (with cycle-to-cycle
  // variation and uneven cylinders), pitched by a simulated RPM with a gearbox, then shaped by a
  // load-dependent muffler filter and distortion. Extra layers: tyre roar (jeep), track clatter
  // (tank), blade slap + turbine whine (helicopter).
  static ENGINE = [
    // tank: big diesel, slow revving, 4 gears
    { idle: 620, red: 2500, gears: [2.6, 5.2, 8.6, 13], pulsesPerRev: 3, muffler: [240, 800], body: 75, shelf: 140, gain: 0.95, drive: 1.8, sub: 0.7 },
    // jeep: 4-cylinder turbo diesel, 5 gears
    { idle: 760, red: 3400, gears: [4.5, 8.5, 13.5, 19.5, 27], pulsesPerRev: 2, muffler: [300, 1250], body: 125, shelf: 180, gain: 0.85, drive: 1.4, sub: 0.8 },
  ];
  _pulseBuffer(kind) {
    this._pulses ||= {};
    if (this._pulses[kind]) return this._pulses[kind];
    const ctx = this.ctx, sr = ctx.sampleRate, F0 = 25;                 // buffer authored at 25 pulses/s
    const period = sr / F0, count = 32, len = Math.round(period * count);
    const buf = ctx.createBuffer(1, len, sr), d = buf.getChannelData(0);
    // cylinder imbalance pattern gives the characteristic idle "burble"
    const pattern = kind === 'tank' ? [1, 0.82, 0.93, 0.78, 0.97, 0.85] : [1, 0.74, 0.9, 0.7];
    let lp = 0;
    for (let i = 0; i < count; i++) {
      const start = i * period + (Math.random() - 0.5) * period * (kind === 'tank' ? 0.05 : 0.07);
      const amp = pattern[i % pattern.length] * (0.85 + Math.random() * 0.3);
      const tau = period * (kind === 'tank' ? 0.42 : 0.3);
      for (let k = 0; k < period * 1.6; k++) {
        const j = Math.round(start + k) % len;
        const env = k < 12 ? k / 12 : Math.exp(-(k - 12) / tau);
        // pressure pulse: a damped low "thump" plus a little combustion noise
        const thump = Math.sin(2 * Math.PI * k / (period * 0.9)) * 0.75;
        lp += ((Math.random() * 2 - 1) - lp) * 0.25;
        d[j] += amp * env * (thump + lp * 0.55);
      }
    }
    let peak = 0;
    for (let i = 0; i < len; i++) peak = Math.max(peak, Math.abs(d[i]));
    for (let i = 0; i < len; i++) d[i] /= peak;
    return (this._pulses[kind] = { buf, F0 });
  }
  _slapBuffer() {
    if (this._slap) return this._slap;
    // one rotor revolution of 4 blade passes, each a short broadband "whop"
    const ctx = this.ctx, sr = ctx.sampleRate, F0 = 20, period = sr / F0, count = 16, len = Math.round(period * count);
    const buf = ctx.createBuffer(1, len, sr), d = buf.getChannelData(0);
    let lp = 0;
    for (let i = 0; i < count; i++) {
      const amp = (i % 4 === 0 ? 1 : 0.8) * (0.9 + Math.random() * 0.2);
      for (let k = 0; k < period; k++) {
        const env = Math.exp(-k / (period * 0.12)) * Math.min(1, k / 30);
        lp += ((Math.random() * 2 - 1) - lp) * 0.12;
        d[Math.round(i * period + k) % len] += amp * env * (lp * 1.6 + Math.sin(2 * Math.PI * k / (period * 0.5)) * 0.5);
      }
    }
    return (this._slap = { buf, F0 });
  }
  _clankBuffer() {
    if (this._clank) return this._clank;
    // track links slapping the sprocket: irregular metallic ticks, authored at 10 links/s
    const ctx = this.ctx, sr = ctx.sampleRate, F0 = 10, count = 20, len = Math.round(sr / F0 * count);
    const buf = ctx.createBuffer(1, len, sr), d = buf.getChannelData(0);
    for (let i = 0; i < count; i++) {
      const start = (i + (Math.random() - 0.5) * 0.3) * sr / F0, f = 900 + Math.random() * 1400, amp = 0.5 + Math.random() * 0.5;
      for (let k = 0; k < sr * 0.04; k++) {
        const env = Math.exp(-k / (sr * 0.006));
        d[Math.max(0, Math.round(start + k)) % len] += amp * env * (Math.sin(2 * Math.PI * f * k / sr) * 0.6 + (Math.random() * 2 - 1) * 0.5);
      }
    }
    return (this._clank = { buf, F0 });
  }
  _loop(buffer, dst) {
    const s = this.ctx.createBufferSource(); s.buffer = buffer; s.loop = true;
    s.loopStart = 0; s.loopEnd = buffer.duration;
    s.connect(dst); s.start(this.ctx.currentTime, Math.random() * buffer.duration);
    return s;
  }
  _driveCurve(k) {
    const n = 1024, c = new Float32Array(n);
    for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1; c[i] = Math.tanh(x * k) / Math.tanh(k); }
    return c;
  }

  // Continuous engine voices. Call every frame for audible vehicles; stale voices fade out.
  // type 0 tank, 1 jeep, 2 heli; throttle -1..1; speed m/s; rotor = rotor angular speed (heli)
  // tyres sliding over dirt (jeep handbrake turns): one positional voice for the loudest slide nearby; level 0..1
  skid(pos, level) {
    if (!this.ctx || this.ctx.state !== 'running' || !this.master) return;
    const ctx = this.ctx, t = ctx.currentTime;
    if (!this.skidNode) {
      const src = ctx.createBufferSource(); src.buffer = this.noise; src.loop = true;
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 900; bp.Q.value = 0.9;
      const gr = ctx.createBufferSource(); gr.buffer = this.brown; gr.loop = true;               // gravel crunch underneath
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 500;
      const g = ctx.createGain(); g.gain.value = 0;
      const pan = ctx.createPanner(); pan.panningModel = 'HRTF'; pan.distanceModel = 'inverse'; pan.refDistance = 6; pan.rolloffFactor = 1.2;
      src.connect(bp).connect(g); gr.connect(lp).connect(g); g.connect(pan).connect(this.master);
      src.start(); gr.start();
      this.skidNode = { g, bp, pan };
    }
    const k = this.skidNode, p = k.pan;
    if (p.positionX) { p.positionX.setTargetAtTime(pos[0], t, 0.05); p.positionY.setTargetAtTime(pos[1], t, 0.05); p.positionZ.setTargetAtTime(pos[2], t, 0.05); }
    else p.setPosition(pos[0], pos[1], pos[2]);
    k.g.gain.setTargetAtTime(level * 0.55, t, level > 0.05 ? 0.06 : 0.18);
    k.bp.frequency.setTargetAtTime(700 + level * 600, t, 0.1);
  }

  engine(id, type, pos, throttle, speed, frame, rotor = 0) {
    if (!this.ctx || this.ctx.state !== 'running' || !this.engines) return;
    const ctx = this.ctx, t = ctx.currentTime;
    let e = this.engines.get(id);
    if (!e) {
      if (this.engines.size >= 8) return;
      e = type === 2 ? this._makeHeli() : this._makeEngine(type);
      e.type = type; e.rpm = type === 2 ? 0 : Audio.ENGINE[type].idle; e.gear = 0; e.load = 0; e.last = t; e.shiftT = 0;
      this.engines.set(id, e);
    }
    e.frame = frame;
    const pan = e.pan;
    if (pan.positionX) { pan.positionX.setTargetAtTime(pos[0], t, 0.05); pan.positionY.setTargetAtTime(pos[1], t, 0.05); pan.positionZ.setTargetAtTime(pos[2], t, 0.05); }
    else pan.setPosition(pos[0], pos[1], pos[2]);
    const dt = Math.min(0.1, Math.max(0, t - e.last)); e.last = t;
    if (type === 2) return this._updateHeli(e, throttle, rotor, t);
    const D = Audio.ENGINE[type];
    const thr = Math.abs(throttle), v = Math.abs(speed);
    e.load += (thr - e.load) * Math.min(1, dt * (thr > e.load ? 6 : 3));
    // gearbox with hysteresis; a short throttle lift while shifting
    const G = D.gears;
    if (e.gear < G.length - 1 && v > G[e.gear] * 0.94) { e.gear++; e.shiftT = 0.22; }
    else if (e.gear > 0 && v < G[e.gear - 1] * 0.62) { e.gear--; e.shiftT = 0.15; }
    if (throttle < -0.1) e.gear = 0; // reverse uses first-gear ratio
    const lo = e.gear ? G[e.gear - 1] * 0.55 : 0, hi = G[e.gear];
    let target = D.idle + Math.max(0, (v - lo) / (hi - lo)) * (D.red - D.idle) * (e.gear ? 0.75 : 1) + (e.gear ? (D.red - D.idle) * 0.12 : 0);
    if (v < 1.5) target = D.idle + e.load * (D.red - D.idle) * 0.45;   // clutch slipping / revving on the spot
    if (e.shiftT > 0) { e.shiftT -= dt; e.load *= 0.85; }
    target = Math.min(D.red, target);
    e.rpm += (target - e.rpm) * Math.min(1, dt * (target > e.rpm ? 5 : 9));
    const fire = e.rpm / 60 * D.pulsesPerRev;
    const L = e.load, rpmN = (e.rpm - D.idle) / (D.red - D.idle);
    e.src.playbackRate.setTargetAtTime(fire / e.F0, t, 0.03);
    e.sub.playbackRate.setTargetAtTime(fire * 0.5 / e.F0, t, 0.03);
    e.muffler.frequency.setTargetAtTime(D.muffler[0] + (D.muffler[1] - D.muffler[0]) * (0.25 * rpmN + 0.75 * L * (0.4 + 0.6 * rpmN)), t, 0.05);
    e.pre.gain.setTargetAtTime(0.5 + L * D.drive, t, 0.05);
    e.intakeF.frequency.setTargetAtTime(500 + fire * 3, t, 0.05);
    e.intake.gain.setTargetAtTime(0.003 + L * 0.04 * (0.3 + rpmN), t, 0.08);
    e.road.gain.setTargetAtTime(Math.min(1, v / 18) * (type === 1 ? 0.35 : 0.2), t, 0.15);
    e.roadF.frequency.setTargetAtTime(160 + v * 12, t, 0.2);
    if (e.clank) {
      e.clank.playbackRate.setTargetAtTime(Math.max(0.05, v * 2.2 / e.clankF0), t, 0.05);
      e.clankG.gain.setTargetAtTime(Math.min(1, v / 2.5) * 0.45, t, 0.1);
    }
    e.out.gain.setTargetAtTime(D.gain * (0.45 + 0.35 * L + 0.2 * rpmN), t, 0.1);
  }
  _voiceOut(ref = 6) {
    const ctx = this.ctx;
    const out = ctx.createGain(); out.gain.value = 0;
    const pan = ctx.createPanner(); pan.panningModel = 'equalpower'; pan.distanceModel = 'inverse'; pan.refDistance = ref; pan.rolloffFactor = 1.0;
    out.connect(pan).connect(this.master);
    const send = ctx.createGain(); send.gain.value = 0.15; pan.connect(send).connect(this.reverb);
    return { out, pan };
  }
  _makeEngine(type) {
    const ctx = this.ctx, D = Audio.ENGINE[type];
    const { out, pan } = this._voiceOut(type === 0 ? 8 : 6);
    const kind = type === 0 ? 'tank' : 'jeep';
    const { buf, F0 } = this._pulseBuffer(kind);
    // exhaust: pulses -> drive -> muffler lowpass -> body resonance
    const pre = ctx.createGain(); pre.gain.value = 1;
    const shaper = ctx.createWaveShaper(); shaper.curve = this._driveCurve(2.5); shaper.oversample = '2x';
    const muffler = ctx.createBiquadFilter(); muffler.type = 'lowpass'; muffler.Q.value = 0.9;
    const body = ctx.createBiquadFilter(); body.type = 'peaking'; body.frequency.value = D.body; body.Q.value = 1.2; body.gain.value = 7;
    const shelf = ctx.createBiquadFilter(); shelf.type = 'lowshelf'; shelf.frequency.value = D.shelf; shelf.gain.value = 7;
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 28;
    pre.connect(shaper).connect(muffler).connect(body).connect(shelf).connect(hp).connect(out);
    const src = this._loop(buf, pre);
    // half-order layer: a second, half-speed pulse stream through a dark filter adds weight and lope
    const subF = ctx.createBiquadFilter(); subF.type = 'lowpass'; subF.frequency.value = 220; subF.Q.value = 0.7;
    const subG = ctx.createGain(); subG.gain.value = D.sub;
    subF.connect(subG).connect(shelf);
    const sub = this._loop(buf, subF);
    // intake / mechanical rattle tracking the firing frequency
    const intakeF = ctx.createBiquadFilter(); intakeF.type = 'bandpass'; intakeF.Q.value = 0.5;
    const intake = ctx.createGain(); intake.gain.value = 0;
    intakeF.connect(intake).connect(out);
    const ns = this._loop(this.noise, intakeF);
    // tyre / ground roar
    const roadF = ctx.createBiquadFilter(); roadF.type = 'lowpass'; roadF.frequency.value = 300;
    const road = ctx.createGain(); road.gain.value = 0;
    roadF.connect(road).connect(out);
    const rs = this._loop(this.brown, roadF);
    const e = { out, pan, src, sub, F0, pre, muffler, intakeF, intake, roadF, road, sources: [src, sub, ns, rs] };
    if (type === 0) {
      const ck = this._clankBuffer();
      const clankG = ctx.createGain(); clankG.gain.value = 0;
      const cf = ctx.createBiquadFilter(); cf.type = 'highpass'; cf.frequency.value = 400;
      cf.connect(clankG).connect(out);
      e.clank = this._loop(ck.buf, cf); e.clankF0 = ck.F0; e.clankG = clankG; e.sources.push(e.clank);
    }
    return e;
  }
  _makeHeli() {
    const ctx = this.ctx;
    const { out, pan } = this._voiceOut(12);
    const { buf, F0 } = this._slapBuffer();
    const slapF = ctx.createBiquadFilter(); slapF.type = 'lowpass'; slapF.frequency.value = 900;
    const slapG = ctx.createGain(); slapG.gain.value = 0;
    slapF.connect(slapG).connect(out);
    const src = this._loop(buf, slapF);
    // turbine whine + compressor hiss
    const tur = ctx.createOscillator(); tur.type = 'triangle'; tur.frequency.value = 400;
    const tur2 = ctx.createOscillator(); tur2.type = 'sine'; tur2.frequency.value = 600;
    const turG = ctx.createGain(); turG.gain.value = 0;
    tur.connect(turG); tur2.connect(turG); turG.connect(out); tur.start(); tur2.start();
    const hissF = ctx.createBiquadFilter(); hissF.type = 'bandpass'; hissF.frequency.value = 3500; hissF.Q.value = 0.7;
    const hissG = ctx.createGain(); hissG.gain.value = 0;
    hissF.connect(hissG).connect(out);
    const hs = this._loop(this.noise, hissF);
    // tail rotor buzz
    const tail = ctx.createOscillator(); tail.type = 'sawtooth'; tail.frequency.value = 60;
    const tailF = ctx.createBiquadFilter(); tailF.type = 'lowpass'; tailF.frequency.value = 500;
    const tailG = ctx.createGain(); tailG.gain.value = 0;
    tail.connect(tailF).connect(tailG).connect(out); tail.start();
    return { out, pan, src, F0, slapG, slapF, tur, tur2, turG, hissG, tail, tailG, sources: [src, hs, tur, tur2, tail] };
  }
  _updateHeli(e, throttle, rotor, t) {
    const spin = Math.max(0, rotor) / 30;                     // 0..1 of full rotor speed
    const bladePass = rotor / (Math.PI * 2) * 4;              // 4 blades
    e.src.playbackRate.setTargetAtTime(Math.max(0.02, bladePass / e.F0), t, 0.08);
    e.slapG.gain.setTargetAtTime(spin * spin * (0.7 + throttle * 0.5), t, 0.1);
    e.slapF.frequency.setTargetAtTime(500 + spin * 900 + throttle * 600, t, 0.1);
    e.tur.frequency.setTargetAtTime(250 + spin * 1500, t, 0.3);
    e.tur2.frequency.setTargetAtTime(380 + spin * 2400, t, 0.3);
    e.turG.gain.setTargetAtTime(0.02 + spin * 0.03, t, 0.3);
    e.hissG.gain.setTargetAtTime(spin * 0.12, t, 0.3);
    e.tail.frequency.setTargetAtTime(Math.max(5, bladePass * 4.5), t, 0.1);
    e.tailG.gain.setTargetAtTime(spin * 0.1, t, 0.2);
    e.out.gain.setTargetAtTime(Math.min(1, 0.15 + spin) * 1.1, t, 0.2);
  }
  pruneEngines(frame) {
    if (!this.engines) return;
    for (const [id, e] of this.engines) {
      if (e.frame === frame) continue;
      e.out.gain.setTargetAtTime(0, this.ctx.currentTime, 0.2);
      if (frame - e.frame > 30) {
        for (const s of e.sources) { try { s.stop(); } catch { /* already stopped */ } }
        e.out.disconnect(); this.engines.delete(id);
      }
    }
  }
}
