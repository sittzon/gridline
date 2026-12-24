// Gridline's sounds, synthesised on the engine's audio core (fieldkit/audio/core.js: the graph, the voice limit and the
// positional chains): gunfire, explosions, impacts, UI, footsteps, engines, weather and ambience.
import { SURFACE } from '/shared/constants.js';
import { AudioCore } from '/fieldkit/audio/core.js';
// the recorded bullet hit for each SURFACE (sounds.json)
// the distant one-shots' budget: perMin a minute on average, up to burst at once; near: metres under which one counts half
const FAR_BOOMS = { perMin: 36, burst: 6, near: 700 };
const ROCKETS = 6;   // rockets in flight heard at once (rocketFlight)
const FIRES = 3;   // fires with a voice of their own (fires)
// its layers' levels, with the recorded fire and without (fitted, band by band, to the bursts it was before)
const FIRE_MIX = { recorded: { roar: 0.058, hiss: 0.028, pops: 0.72, rec: 0.57 }, synth: { roar: 0.19, hiss: 0.043, pops: 0.64 } };
const IMPACTS = ['impact_dirt', 'impact_wood', 'impact_stone', 'impact_metal', 'impact_glass'];

// the least time between two of one interface sound (Audio.ui), by kind
const UI_GAP = { hover: 0.045, press: 0.06, back: 0.08, tab: 0.08, error: 0.25, deploy: 0.5, tick: 0.3, go: 0.5, promote: 1, count: 0.035 };

export class Audio extends AudioCore {
  ready() { this.startAmbience(); this._warmBuffers(); }
  // the looping voices playing now (vehicles' engines, planes, rockets, the slide): each takes a one-shot's place (AudioCore)
  loopLoad() { return (this.engines?.size || 0) + (this.planes?.size || 0) + (this.rockets?.size || 0) + (this.skidNode && !this._skidQuiet ? 1 : 0); }
  // a context made again (AudioCore.rebuild): every node and voice of the old one dropped, and the times on its clock;
  // the buffers made from the synthesis (_pulses, _squeal...) play in any context and are kept
  forget() {
    this._uiBus = null; this.weatherGain = this.wind = this.rainNode = this.leaves = this.amb = null;
    this.engines = null; this.planes = null; this.rockets = null; this.burning = null; this.skidNode = null; this._skidQuiet = false;
    this._wxWind = this._wxRain = this._wxIn = undefined; this.isUnder = false;
    this.lastLoud = 0; this._farT = undefined; this._far = undefined; this._ambT = undefined; this._uiLast = null;
  }
  // The vehicles' sample buffers, made ahead: built the first time a vehicle came within earshot, they took that
  // frame 10-30 ms on an M1 and 100+ on an iPhone (the tank's squeal and track clank most of it) - a hitch in the
  // middle of a fight. The context starts at Play / Deploy, so these run while the menus are up, one short task each.
  // (Not offline: the sound lab seeds Math.random for its renders.) Until the last one is made no engine voice starts
  // (engine()): a vehicle within earshot on the deploy screen had built them in its frame anyway - 65 ms on an iPhone.
  _warmBuffers() {
    if (this.offline) return;
    const jobs = [() => this._pulseBuffer('jeep'), () => this._pulseBuffer('tank'), () => this._pulseBuffer('boat'), () => this._gurgleBuffer(), () => this._squealBuffer(), () => this._clankBuffer(), () => this._gravelBuffer(), () => this._slapBuffer()];
    const next = () => { const job = jobs.shift(); if (!job) { this._warmed = true; return; } job(); setTimeout(next, 30); };
    setTimeout(next, 30);
  }
  setUnderwater(on) {
    if (!this.muffler || this.isUnder === on) return;
    this.isUnder = on;
    this.muffle(on ? 420 : 20000, on ? 0.04 : 0.12);
    if (on) this.splash(null);
  }
  // something going into the water: a low plunk as the cavity it punches closes (a sine bending sharply up), the
  // churning wash (overlapping grains of low-passed noise, never a steady hiss), a few gloopy bubbles and drops
  // falling back
  splash(pos) {
    const c = this._chain(pos, 0.7, 60);
    if (!c) return;
    const o = c.out, t = c.when;
    // a recorded splash (sounds.json) under the synthesised plunk, which keeps its weight; its wash and drops are the
    // fallback
    const rec = this._sample(o, t, 'splash', { gain: 0.65 });
    this._noise(o, t, 0.04, { type: 'lowpass', freq: 1500, gain: 0.8, attack: 0.002, decay: 0.04 });
    this._noise(o, t, 0.2, { type: 'lowpass', freq: 350, gain: 0.7, attack: 0.004, decay: 0.2, buffer: this.brown });
    this._tone(o, t + 0.03, 0.09, 170, 520, 0.35);
    if (rec) return;
    for (let i = 0; i < 22; i++) {
      const w = t + 0.01 + 0.6 * Math.pow(Math.random(), 1.5), k = 1 - (w - t) / 0.7, d = 0.04 + Math.random() * 0.05;
      this._noise(o, w, d, { type: 'lowpass', freq: 700 + Math.random() * 1500, q: 1.5, gain: (0.25 + Math.random() * 0.35) * k + 0.05, attack: d * 0.3, decay: d });
    }
    for (let i = 0; i < 6; i++) {
      const w = t + 0.08 + Math.random() * 0.45, f = 140 + Math.random() * 300;
      this._tone(o, w, 0.05 + Math.random() * 0.04, f, f * (1.8 + Math.random()), 0.12 + Math.random() * 0.1);
    }
    for (let i = 0; i < 8; i++) this._noise(o, t + 0.3 + Math.random() * 0.6, 0.02, { type: 'lowpass', freq: 1800 + Math.random() * 1500, gain: 0.06 + Math.random() * 0.06 });
  }

  _loud(k = 1) { if (this.ctx) this.lastLoud = Math.max(this.lastLoud || 0, this.ctx.currentTime + 4 * k); }   // birds go quiet after gunfire

  // rifle (0) and launcher (1). The rifle is built from a supersonic crack, a mid bark, a knock, a chest thump and a
  // short gas tail; close by you also get the action cycling and brass landing. With distance the crack thins out and
  // the report comes back off the terrain.
  // With sound files (sounds.json) the rifle is recordings made at three ranges (_rifleShot); what follows here is the
  // fallback. The launcher has its own, _launcherShot, for both.
  // snd: a primary's voice (PRIMARIES' sound: { rate, weight }) - the rifle's recordings slower and heavier for a
  // bigger gun, quicker and lighter for a small one
  shot(pos, weapon, local, snd = null) {
    if (snd?.quiet && weapon !== 1) return this._suppressed(pos, local, snd);
    const rec = this._hasSample(weapon === 1 ? 'launcher' : 'rifle_close');
    const c = this._chain(local ? null : pos, local ? 0.42 : 0.85, 500, local ? 0.22 : 0.45, false, rec ? 4 : 1);
    if (!c) return;
    this._loud();
    const o = c.out, t = c.when, r = 0.94 + Math.random() * 0.12, near = Math.max(0, 1 - c.d / 130);
    if (weapon === 1) { this._launcherShot(o, t, c.d, local, rec); return; }
    if (rec) { this._rifleShot(o, t, c.d, local, r, snd?.weight ?? 1, snd?.rate ?? 1); return; }
    if (near > 0) this._noise(o, t, 0.02, { type: 'highpass', freq: 3200 * r, gain: (local ? 1.5 : 1.3) * (0.3 + 0.7 * near), attack: 0.0004, decay: 0.02 });
    this._noise(o, t, 0.11, { freq: 1150 * r, q: 0.7, gain: 2.4, decay: 0.11 });
    this._noise(o, t, 0.05, { freq: 420 * r, q: 1.2, gain: 1.2, decay: 0.05 });
    this._tone(o, t, 0.1, 170 * r, 48, local ? 0.55 : 0.4);
    this._noise(o, t + 0.015, 0.3, { type: 'bandpass', freq: 800, q: 0.5, sweepTo: 350, gain: local ? 0.3 : 0.4, decay: 0.3 });
    if (local) {
      this._noise(o, t + 0.045, 0.018, { freq: 2400, q: 3, gain: 0.22, decay: 0.018 });        // bolt back...
      this._noise(o, t + 0.07, 0.02, { freq: 1300, q: 2.5, gain: 0.18, decay: 0.02 });         // ...and home
    }
  }
  // the rocket launcher, and the rockets fired from vehicles: the launch charge's crack at the very start (without it the
  // shot swelled in like a gust), the blast and its shove in the chest, the back-blast's gas behind, and the motor's
  // tearing rush as the rocket leaves (its flight from there is rocketFlight's). rec: the sound files are there -
  // launcher_blast (the charge, close by), launcher (the motor's rush) and launcher_far (the report from a few hundred
  // metres, its echo in it), blended by distance d; else all of it synthesised.
  // The level falls with distance here (k): the reverb's send grows with it and isn't panned, so at one level a launcher
  // 400 m off had come out louder than one at 40.
  _launcherShot(o, t, d, local, rec) {
    const close = local ? 1 : Math.max(0, 1 - d / 170), far = local ? 0 : Math.min(1, Math.max(0, (d - 60) / 140));
    const k = local ? 1 : 1 / (1 + Math.pow(d / 280, 1.8)), kk = k * (1 - 0.6 * far);   // (kk: the shove's, less of it far off, where only what's over ~250 Hz carries on small speakers)
    // the crack: a hard broadband edge, gone in 40 ms; the air takes it with distance
    if (close > 0) {
      this._noise(o, t, 0.045, { type: 'highpass', freq: 2300, gain: 1.7 * close, attack: 0.0004, decay: 0.045 });
      this._noise(o, t, 0.09, { freq: 1000, q: 0.5, gain: 1.8 * close, attack: 0.0006, decay: 0.09 });
    }
    // the shove: held shorter than the blast over it, so it doesn't pump the compressor through the motor's rush
    this._kick(o, t, { f0: 170, f1: 55, f2: 46, drop: 0.04, hold: 0.05, dur: 0.5, gain: 1.0 * kk, drive: 2.2 });
    this._kick(o, t, { f0: 75, f1: 58, f2: 40, drop: 0.05, hold: 0.1, dur: 0.8, gain: 0.55 * kk, drive: 1.3 });
    if (rec) {
      if (close > 0.05) this._sample(o, t, 'launcher_blast', { gain: 2.0 * close });
      this._sample(o, t + 0.05, 'launcher', { gain: (local ? 2.4 : 2.6) * k * (1 - 0.3 * far) });
      if (far > 0.05) this._sample(o, t, 'launcher_far', { gain: 4.5 * far * k });
    } else {
      this._noise(o, t, 0.4, { freq: 230, q: 0.6, gain: 1.6 * k, attack: 0.002, decay: 0.4 });                                                     // body
      this._noise(o, t, 1.1, { type: 'lowpass', freq: 3200, sweepTo: 300, gain: 1.5 * k, attack: 0.003, decay: 1.1 });                             // back-blast
      this._noise(o, t + 0.02, 1.9, { type: 'lowpass', freq: 240, sweepTo: 90, gain: 0.8 * k, attack: 0.03, decay: 1.9, buffer: this.brown });     // boom and rumble
      // the motor: two broad bands falling as it goes (broad: a narrow sweep here had sounded like a tube)
      this._noise(o, t + 0.03, 2.4, { freq: 1700, q: 0.4, sweepTo: 420, gain: 1.5 * k, attack: 0.07, decay: 2.4 });
      this._noise(o, t + 0.05, 1.7, { type: 'highpass', freq: 3000, gain: 0.3 * k, attack: 0.09, decay: 1.7 });
    }
  }
  // a suppressed shot (MUZZLES' suppressor): no boom - the gas out of the can as a hard, short thup, the round's
  // fainter crack, one's own bolt clattering; heard to ~90 m, and it doesn't duck the mix as a gunshot does
  _suppressed(pos, local, snd) {
    const c = this._chain(local ? null : pos, local ? 0.42 : 0.7, 90, local ? 0.12 : 0.3);
    if (!c) return;
    const o = c.out, t = c.when, r = 0.9 + Math.random() * 0.2, rate = snd?.rate ?? 1, w = snd?.weight ?? 1;
    this._noise(o, t, 0.045, { freq: 1300 * rate * r, q: 0.9, gain: 1.3, attack: 0.0008, decay: 0.045 });             // thup
    this._noise(o, t, 0.09, { type: 'lowpass', freq: 520 * rate, gain: 0.8 * w, decay: 0.09 });                       // its body
    this._noise(o, t + 0.004, 0.018, { type: 'highpass', freq: 4500, gain: local ? 0.3 : 0.2, decay: 0.018 });        // the round's crack
    if (local) {
      this._noise(o, t + 0.03, 0.02, { freq: 2600, q: 3, gain: 0.32, decay: 0.02 });                                   // bolt back...
      this._noise(o, t + 0.058, 0.022, { freq: 1500, q: 2.5, gain: 0.28, decay: 0.022 });                               // ...and home
    }
  }
  // a gun from recordings (sounds.json): takes made close by, at ~80 m and a few hundred metres, each with its own crack
  // and echo, blended by distance (d); under a close one the synthesised chest thump (no cases landing: their ring
  // after a burst read as dripping water). weight: the thump's share (the MG's is heavier; 1.8 and up, the shotgun, adds a kick); rate below 1 makes a bigger gun of the rifle.
  _rifleShot(o, t, d, local, r, weight = 1, rate = 1) {
    const close = local ? 1 : Math.max(0, 1 - d / 110), far = Math.min(1, Math.max(0, (d - 140) / 200)), mid = Math.max(0, 1 - close - far);
    if (close > 0.05) this._sample(o, t, 'rifle_close', { gain: (local ? 1.4 : 2.1) * close, rate });
    if (mid > 0.05) this._sample(o, t, 'rifle_mid', { gain: 1.9 * mid, rate });
    if (far > 0.05) this._sample(o, t, 'rifle_far', { gain: 0.8 * far, rate });
    if (close > 0) this._tone(o, t, 0.1, 170 * r * rate, 48, (local ? 0.4 : 0.3) * close * weight);
    if (close > 0.05 && weight >= 1.8) this._kick(o, t, { f0: 150, f1: 58, f2: 46, drop: 0.03, hold: 0.05, dur: 0.4, gain: (local ? 0.38 : 0.3) * close, drive: 1.6 });   // a 12 gauge's shove (the shotgun)
  }

  // a kick in the chest, the way a kick drum does it: a sine whose pitch falls fast from f0 to f1 over `drop` seconds,
  // then sags to f2 while it dies over dur; through a soft clipper (drive) whose harmonics let small speakers carry it.
  // It holds full level for `hold` seconds, falls to a quarter over the next 0.12 s and dies by dur: a plain
  // exponential fade to silence over the whole length is down 20 dB within 0.1 s, too short to feel.
  _kick(dst, when, { f0 = 160, f1 = 55, f2 = 45, drop = 0.04, hold = 0.06, dur = 0.5, gain = 1, drive = 2 }) {
    const ctx = this.ctx;
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(f0, when);
    o.frequency.exponentialRampToValueAtTime(f1, when + drop);
    o.frequency.exponentialRampToValueAtTime(f2, when + dur);
    const g = ctx.createGain();                     // envelope, peaking at 1: the clipper's full range
    g.gain.setValueAtTime(0.0001, when);
    g.gain.exponentialRampToValueAtTime(1, when + 0.002);
    g.gain.setValueAtTime(1, when + hold);
    g.gain.exponentialRampToValueAtTime(0.25, when + hold + 0.12);
    g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
    const sh = ctx.createWaveShaper();
    this._kickCurves ||= {};
    sh.curve = this._kickCurves[drive] ||= Float32Array.from({ length: 1024 }, (_, i) => { const x = i / 511.5 - 1; return Math.tanh(drive * x) / Math.tanh(drive); });
    const out = ctx.createGain(); out.gain.value = gain;
    o.connect(g).connect(sh).connect(out).connect(dst);
    o.start(when); o.stop(when + dur + 0.05);
  }

  // knife swing (whoosh), plus a thud / scrape if it connected
  knife(pos, hitKind = 0) {
    const c = this._chain(pos, pos ? 0.5 : 0.35, 30);
    if (!c) return;
    if (hitKind === 3 && this._sample(c.out, c.when, 'knife', { gain: 0.7 })) return;   // swing and stab, recorded
    this._noise(c.out, c.when, 0.16, { type: 'bandpass', freq: 900, q: 1.4, gain: 0.8, attack: 0.05, decay: 0.16, sweepTo: 2600 });
    if (hitKind === 3) this._noise(c.out, c.when + 0.08, 0.12, { type: 'lowpass', freq: 500, gain: 0.9, decay: 0.12, buffer: this.brown });
    else if (hitKind) this._noise(c.out, c.when + 0.08, 0.06, { freq: 3200, q: 2, gain: 0.5, decay: 0.06 });
  }

  explosion(pos, big = true) {
    const c = this._chain(pos, big ? 3.0 : 2.4, 900, 0.6);
    if (!c) return;
    this._loud(2);
    this._noise(c.out, c.when, 2.2, { type: 'lowpass', freq: 3500, sweepTo: 120, gain: 1.0, attack: 0.004, decay: 2.2 });
    this._noise(c.out, c.when, 1.6, { type: 'lowpass', freq: 400, gain: 1.0, attack: 0.01, decay: 1.6, buffer: this.brown });
    this._tone(c.out, c.when, 0.9, 70, 25, 1.0);
    this._noise(c.out, c.when + 0.05, 1.2, { type: 'bandpass', freq: 5000, q: 0.5, gain: 0.08, decay: 1.2 }); // debris rattle
  }

  // bullet: a round's hit (kind is then a HIT: terrain, box, player, water); others are debris, props and poles landing.
  // A round into the ground or something built plays a recording of that surface (sounds.json) where there is one.
  impact(pos, kind, surface = kind === 2 ? SURFACE.STONE : SURFACE.SOFT, bullet = false) {
    const c = this._chain(pos, 0.35, 60);
    if (!c) return;
    if (bullet && (kind === 1 || kind === 2) && this._sample(c.out, c.when, IMPACTS[kind === 1 ? SURFACE.SOFT : surface] || 'impact_dirt', { gain: 2.0 })) return;
    if (surface === SURFACE.METAL) {
      this._noise(c.out, c.when, 0.025, { type: 'highpass', freq: 2200, gain: 1.2 });
      this._metal(c.out, c.when, [1120, 2350, 3280], 0.14, 0.65);
    } else if (surface === SURFACE.WOOD) {
      this._noise(c.out, c.when, 0.08, { type: 'lowpass', freq: 1300, sweepTo: 450, gain: 1.2 });
      this._tone(c.out, c.when, 0.055, 260, 165, 0.36, 'triangle');
    } else if (surface === SURFACE.GLASS) this._metal(c.out, c.when, [2900, 4100], 0.11, 0.55);
    else if (surface === SURFACE.STONE) this._noise(c.out, c.when, 0.08, { freq: 2600, q: 1.2, gain: 0.7, decay: 0.08 });
    else if (kind === 4) this._noise(c.out, c.when, 0.25, { type: 'lowpass', freq: 1500, gain: 0.5, decay: 0.25 });
    else this._noise(c.out, c.when, 0.07, { type: 'lowpass', freq: 900, gain: 0.6, decay: 0.07 });
  }
  // a door: the handle's click and the bolt drawing (a dull clack, not a ring), the hinge creaking as it swings (a
  // pitched, gliding stick-slip squeak), and on shutting a wooden thud into the frame with the latch catching
  door(pos, open) {
    const c = this._chain(pos, 0.55, 45);
    if (!c) return;
    const o = c.out, t = c.when, k = 0.85 + Math.random() * 0.3;
    if (this._sample(o, t, open ? 'door_open' : 'door_close', { gain: 0.4 })) return;   // recorded (sounds.json)
    this._noise(o, t, 0.018, { freq: 1700, q: 1.6, gain: 0.9, decay: 0.018 });
    this._noise(o, t + 0.035, 0.025, { freq: 1100, q: 1.4, gain: 0.6, decay: 0.025 });
    this._metal(o, t + 0.035, [1350, 2150], 0.04, 0.06);
    this._creak(o, t + (open ? 0.08 : 0), open ? 0.6 : 0.42, { rate0: (open ? 300 : 430) * k, rate1: (open ? 520 : 260) * k, res: [420 * k, 950 * k, 1900 * k], q: 4, jitter: 0.06, gain: 3.2 });
    if (!open) {
      const th = t + 0.44;
      this._noise(o, th, 0.12, { type: 'lowpass', freq: 700, sweepTo: 200, gain: 1.3 });
      this._tone(o, th, 0.1, 120, 75, 0.5, 'triangle');
      this._noise(o, th + 0.006, 0.02, { freq: 1900, q: 2, gain: 0.6 });
    }
  }
  // something creaking: stick-slip, a train of small ticks whose rate (the pitch) glides from rate0 to rate1 with a
  // little wander and jitter, in uneven bursts as it sticks and slips, rung through the material's resonances (res,
  // bandpasses of Q q), swelling and dying over dur. Fast (hundreds a second) is a hinge's squeak; slow (tens) is a
  // groan or a croak.
  _creak(dst, when, dur, { rate0 = 300, rate1 = 450, res = [450, 1000], q = 5, gain = 1, jitter = 0.06 } = {}) {
    const ctx = this.ctx, sr = ctx.sampleRate, n = Math.round(dur * sr), buf = ctx.createBuffer(1, n, sr), d = buf.getChannelData(0);
    let wander = 1, burst = 1, nextBurst = 0;
    for (let tt = 0; tt < dur;) {
      const u = tt / dur, i0 = Math.round(tt * sr);
      if (tt >= nextBurst) { burst = 0.35 + 0.65 * Math.random(); nextBurst = tt + 0.03 + Math.random() * 0.06; }
      wander += (1 - wander) * 0.02 + (Math.random() - 0.5) * 0.02;
      const amp = Math.pow(Math.sin(Math.PI * Math.min(1, u * 1.1)), 0.6) * burst;
      for (let k = 0; k < 40 && i0 + k < n; k++) d[i0 + k] += (k === 0 ? 1 : (Math.random() * 2 - 1) * 0.3) * amp * Math.exp(-k / 6);
      tt += (1 / (rate0 * Math.pow(rate1 / rate0, u) * wander)) * (1 + jitter * (Math.random() * 2 - 1));
    }
    const src = ctx.createBufferSource(); src.buffer = buf;
    const g = ctx.createGain(); g.gain.value = gain;
    res.forEach((f, i) => {
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = f; bp.Q.value = q;
      const bg = ctx.createGain(); bg.gain.value = 1 / (1 + i * 0.7);
      src.connect(bp).connect(bg).connect(g);
    });
    g.connect(dst); src.start(when);
  }
  // masonry coming down: the break, then chunks hitting and tumbling (thick at first, thinning out) over the weight
  // landing, and grit trickling after
  crumble(pos) {
    const c = this._chain(pos, 1.0, 250);
    if (!c) return;
    const o = c.out, t = c.when;
    if (this._sample(o, t, 'crumble', { gain: 0.9 })) { this._noise(o, t, 0.8, { type: 'lowpass', freq: 300, gain: 0.5, attack: 0.03, decay: 0.8, buffer: this.brown }); return; }
    this._noise(o, t, 0.06, { freq: 1400, q: 0.6, gain: 0.9, attack: 0.001, decay: 0.06 });
    this._noise(o, t, 0.8, { type: 'lowpass', freq: 300, gain: 0.6, attack: 0.03, decay: 0.8, buffer: this.brown });
    for (let i = 0; i < 16; i++) {
      const w = t + 0.02 + 1.1 * Math.pow(Math.random(), 2), k = 1 - (w - t) / 1.3;
      if (Math.random() < 0.4) {
        const f = 90 + Math.random() * 120;
        this._noise(o, w, 0.07, { type: 'lowpass', freq: 900 + Math.random() * 700, gain: 0.7 * k + 0.1 });
        this._tone(o, w, 0.08, f, f * 0.7, 0.35 * k + 0.05, 'triangle');
      } else this._noise(o, w, 0.02 + Math.random() * 0.03, { freq: 1800 + Math.random() * 2500, q: 1.5 + Math.random() * 2, gain: 0.35 * k + 0.08 });
    }
    for (let i = 0; i < 8; i++) this._noise(o, t + 0.3 + Math.random() * 1.2, 0.012, { freq: 3000 + Math.random() * 3000, q: 2, gain: 0.08 });
  }
  // a radio mast under strain as it leans: the steel's slow, low stick-slip groan (tens of ticks a second rung
  // through the lattice's low resonances) with a higher creak over it, sometimes a bolt shearing with a short ping
  // (k: 0..1 how far over it is)
  mastGroan(pos, k = 0) {
    const c = this._chain(pos, 0.9, 700, 0.4);
    if (!c) return;
    if (this._sample(c.out, c.when, 'mast_groan', { gain: 1.2 + k })) return;   // recorded steel under strain (sounds.json)
    const dur = 1.2 + Math.random() * 1.2, r = 0.85 + Math.random() * 0.3;
    this._creak(c.out, c.when, dur, { rate0: (45 + k * 20) * r, rate1: 30 * r, res: [170 * r, 380 * r, 820 * r], q: 3, jitter: 0.3, gain: 2.2 + k * 1.5 });
    this._creak(c.out, c.when + 0.15, dur * 0.7, { rate0: 140 * r, rate1: 210 * r, res: [700 * r, 1500 * r], q: 5, jitter: 0.15, gain: 0.5 + k * 0.4 });
    if (Math.random() < 0.35 + k * 0.4) this._metal(c.out, c.when + Math.random() * dur, [1650 + Math.random() * 300, 2700, 4100], 0.1, 0.08);
  }
  // the moment it goes: concrete cracking under the lost fundaments, bolts shearing, the steel starting to groan
  mastSnap(pos) {
    const c = this._chain(pos, 3.2, 1500, 1.2);
    if (!c) return;
    this._loud(1);
    this._noise(c.out, c.when, 0.9, { type: 'lowpass', freq: 2400, sweepTo: 200, gain: 2.0, decay: 0.9, buffer: this.brown, rate: 1.6 });
    this._noise(c.out, c.when, 0.25, { freq: 2600, q: 0.7, gain: 0.5, decay: 0.25 });
    for (let i = 0; i < 6; i++) {
      const w = c.when + 0.04 + Math.random() * 0.5;
      this._noise(c.out, w, 0.02, { freq: 2200 + Math.random() * 1500, q: 2, gain: 0.4 });
      this._metal(c.out, w, [1500 + Math.random() * 900, 2700 + Math.random() * 500], 0.08, 0.1);
    }
    if (!this._sample(c.out, c.when + 0.2, 'mast_groan', { gain: 1.6 })) this._creak(c.out, c.when + 0.2, 2.2, { rate0: 60, rate1: 35, res: [160, 360, 760], q: 3, jitter: 0.3, gain: 3 });
  }
  // ...and the crash when it comes down, as big as it looks: the ground blow and a sub-bass thump, each section of the
  // lattice slamming down in turn from the base out to the tip, a long screech of tearing steel, debris rattling and
  // settling for seconds, and a rumble rolling back off the hills. pts: points along the fallen mast (base first).
  mastCrash(pos, pts = null) {
    const c = this._chain(pos, 2.4, 2500, 2);
    if (!c) return;
    this._loud(3);
    const t = c.when, ctx = this.ctx;
    // a recorded crash (sounds.json: the slam, the sections, tearing steel, debris) over the synthesised sub thump and
    // the rumble rolling off the hills; the rest is the fallback
    const rec = this._sample(c.out, t, 'mast_crash', { gain: 1.3 });
    if (!rec) this._noise(c.out, t, 4.5, { type: 'lowpass', freq: 1400, sweepTo: 60, gain: 3.0, decay: 4.5, buffer: this.brown, rate: 1.1 });
    this._tone(c.out, t, 1.4, 52, 26, 1.4);                                                       // sub thump
    // the rumble rolling on and back off the hills: swells, holds, then dies away slowly (a plain exponential decay
    // would be lost under the wind within a few seconds)
    for (const [f, peak, hold, end, rate] of [[320, 1.5, 2.2, 11, 0.6], [170, 1.0, 3.2, 13, 0.4]]) {
      const src = ctx.createBufferSource(); src.buffer = this.brown; src.loop = true; src.playbackRate.value = rate;
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = f;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + 0.4);
      g.gain.setValueAtTime(peak, t + hold); g.gain.exponentialRampToValueAtTime(peak * 0.25, t + hold + 3.5);
      g.gain.exponentialRampToValueAtTime(0.0001, t + end);
      src.connect(lp).connect(g).connect(c.out); src.start(t, Math.random() * 1.5, end + 0.1);
    }
    if (rec) return;
    this._noise(c.out, t + 0.02, 2.4, { freq: 1100, q: 0.5, gain: 0.7, decay: 2.4 });          // dirt and gravel thrown up
    const scr = ctx.createBiquadFilter(); scr.type = 'bandpass'; scr.frequency.value = 900; scr.Q.value = 3; scr.connect(c.out);
    this._tone(scr, t + 0.1, 2.2, 640, 210, 0.45, 'sawtooth');                                    // tearing steel
    this._tone(scr, t + 0.25, 1.8, 455, 160, 0.3, 'sawtooth');
    for (let i = 0; i < 5; i++) {                                                                // the sections hit, base to tip
      const w = t + i * 0.13 + Math.random() * 0.04, k = 1 - i * 0.08;
      const p = pts && pts[Math.min(pts.length - 1, Math.floor((i + 0.5) / 5 * pts.length))];
      const cc = p ? this._chain([p[0], p[1] + 1, p[2]], 1.8, 2500, 1) : c;
      if (!cc) continue;
      this._noise(cc.out, w, 0.9, { type: 'lowpass', freq: 900, sweepTo: 120, gain: 1.3 * k, decay: 0.9, buffer: this.brown, rate: 1.4 });
      this._metal(cc.out, w, [140 + Math.random() * 50, 390 + Math.random() * 80, 720, 1190, 1870].map((f) => f * (0.9 + Math.random() * 0.2)), 0.5, 0.3 * k);
    }
    for (let k = 0; k < 2; k++) {                                                                // the wreck settling: a sag and a last slam
      const w = t + 2.2 + k * 1.6 + Math.random() * 0.6;
      this._noise(c.out, w, 0.08, { freq: 500 + Math.random() * 400, q: 1.5, gain: 0.6 });                     // a dull clank, no ring
      this._noise(c.out, w, 0.7, { type: 'lowpass', freq: 700, sweepTo: 120, gain: 0.7, decay: 0.7, buffer: this.brown, rate: 1.3 });
    }
    for (let i = 0; i < 40; i++) {                                                               // debris raining down and settling
      const w = t + 0.4 + 6 * Math.pow(Math.random(), 1.6);
      this._noise(c.out, w, 0.03 + Math.random() * 0.1, { freq: 900 + Math.random() * 2500, q: 1 + Math.random() * 1.5, gain: 0.08 + Math.random() * 0.12 });   // (noise only: rung tones here were a chime)
    }
  }
  // a round passing close: a soft snap of its shock wave, then a whoosh that falls in pitch as it goes by (Doppler)
  // and moves across from one ear to the other
  whiz(pos) {
    this.duckWeather();
    const c = this._chain(pos, 0.45, 20, 0, true);
    if (!c) return;
    const t = c.when, s = Math.random() < 0.5 ? 1 : -1;
    const o = this.ctx.createStereoPanner();
    o.pan.setValueAtTime(-0.7 * s, t); o.pan.linearRampToValueAtTime(0.7 * s, t + 0.3);
    o.connect(c.out);
    this._noise(o, t, 0.012, { type: 'highpass', freq: 3500, gain: 0.7, attack: 0.0003, decay: 0.012 });
    this._noise(o, t, 0.32, { freq: 3200, q: 1.6, sweepTo: 650, gain: 1.4, attack: 0.09, decay: 0.32 });
    this._noise(o, t + 0.02, 0.3, { type: 'lowpass', freq: 900, sweepTo: 300, gain: 0.5, attack: 0.08, decay: 0.3 });
  }
  // a hit landing, as if heard from where it struck: the distant smack of a round into a body (a short, dull mid
  // slap and a little weight under it, softened by the distance). A head: a sharper crack off the helmet. A kill:
  // the body's heavier slump after it (killSting adds the whoosh).
  hit(head, kill) {
    const c = this._chain(null, 0.9);
    if (!c) return;
    const o = c.out, t = c.when, r = 0.9 + Math.random() * 0.2;
    if (this._hasSample('hit')) {   // recorded (sounds.json): a dry tick, a ping off the helmet, the body going down
      this._sample(o, t, 'hit', { gain: 0.22 });
      if (head) this._sample(o, t, 'hit_head', { gain: 0.14 });
      if (kill) this._sample(o, t + 0.06, 'bodyfall', { gain: 0.18 });
      return;
    }
    this._noise(o, t, 0.03, { freq: 750 * r, q: 1.3, gain: 1.2, attack: 0.001, decay: 0.03 });
    this._noise(o, t, 0.05, { type: 'lowpass', freq: 400 * r, gain: 0.6, decay: 0.05, buffer: this.brown });
    this._noise(o, t, 0.006, { type: 'bandpass', freq: 2200, q: 1, gain: 0.3, decay: 0.006 });
    if (head) {
      this._noise(o, t, 0.015, { freq: 1900 * r, q: 2.5, gain: 0.9, decay: 0.015 });
      this._metal(o, t + 0.001, [1900 * r, 3050 * r], 0.035, 0.035);
    }
    if (kill) this._noise(o, t + 0.07, 0.12, { type: 'lowpass', freq: 500, gain: 0.5, attack: 0.01, decay: 0.12, buffer: this.brown });
  }
  // over a wall or up onto a ledge (docs/aaa-plan.md 1d): a hand slapping onto the top, the kit and webbing jolting,
  // cloth dragged over the edge; a mantle a heavier scrabble. pos null: one's own.
  vault(pos, mantle = false) {
    const c = this._chain(pos, pos ? 0.4 : 0.28, 40);   // (over a footstep, under the battle)
    if (!c) return;
    const o = c.out, t = c.when, r = 0.92 + Math.random() * 0.16;
    this._noise(o, t, 0.05, { type: 'lowpass', freq: 900 * r, gain: 0.7, decay: 0.05, buffer: this.brown });           // the hand on the top
    this._noise(o, t + 0.004, 0.018, { freq: 2600 * r, q: 1.2, gain: 0.35, decay: 0.018 });
    this._metal(o, t + 0.05, [1480 * r, 2290 * r, 3180 * r], 0.06, 0.05);                                               // buckles and the sling's swivel
    this._noise(o, t + 0.06, mantle ? 0.45 : 0.28, { freq: 1700 * r, q: 0.7, gain: 0.3, attack: 0.03, decay: mantle ? 0.45 : 0.28, sweepTo: 900 });   // cloth over the edge
    if (mantle) this._noise(o, t + 0.22, 0.08, { type: 'lowpass', freq: 600, gain: 0.55, decay: 0.08, buffer: this.brown });   // the knee onto it
  }
  // the parachute opening (CHUTE): the pack's flap, then the canopy cracking full of air - a deep whump with a
  // fabric snap on top - and the lines and harness taking the weight; then a flutter as it settles. pos null: one's own
  chute(pos) {
    const c = this._chain(pos, pos ? 0.5 : 0.42, 120);
    if (!c) return;
    const o = c.out, t = c.when;
    this._noise(o, t, 0.25, { freq: 1500, q: 0.8, gain: 0.25, attack: 0.04, decay: 0.25, sweepTo: 2600 });                    // pulled out of the pack, streaming
    this._noise(o, t + 0.22, 0.32, { type: 'lowpass', freq: 220, gain: 1, attack: 0.008, decay: 0.32, buffer: this.brown });  // the canopy filling: whump
    this._noise(o, t + 0.22, 0.07, { freq: 2100, q: 0.9, gain: 0.55, attack: 0.002, decay: 0.07 });                          // the cloth's crack
    this._metal(o, t + 0.27, [1250, 1980, 2870], 0.08, 0.06);                                                                 // harness buckles taking the weight
    this._noise(o, t + 0.45, 1.4, { freq: 700, q: 0.7, gain: 0.12, attack: 0.15, decay: 1.4, sweepTo: 380 });                  // the canopy fluttering as it settles
  }
  // a slide: boots and hip grinding over the ground, a gritty rush slowing as it slows, a scatter of grit at the start
  slide(pos) {
    const c = this._chain(pos, pos ? 0.4 : 0.3, 45);
    if (!c) return;
    const o = c.out, t = c.when;
    this._noise(o, t, 0.8, { freq: 1300, q: 0.6, gain: 0.5, attack: 0.02, decay: 0.8, sweepTo: 500 });
    this._noise(o, t, 0.7, { type: 'lowpass', freq: 420, gain: 0.45, attack: 0.03, decay: 0.7, buffer: this.brown });
    this._noise(o, t, 0.12, { freq: 3800, q: 1.4, gain: 0.25, decay: 0.12 });
  }
  // a hit on a vehicle, heard by whoever made it (the hit marker's sound for vehicles): on a tank's armour a heavy
  // dull clank, or - when it did nothing (glance) - a ricochet's bright ping and whine; on a thin-skinned vehicle
  // (jeep, helicopter, boat) a tinny bang. dead: the kill's thud after it.
  vehicleHit(armour, glance, dead) {
    const c = this._chain(null, 0.55);   // (a few dB over a soldier's hit tick: heard again and again under an MG)
    if (!c) return;
    const o = c.out, t = c.when, r = 0.94 + Math.random() * 0.12;
    if (armour && this._sample(o, t, 'vehicle-hits', { gain: 0.9 })) {}   // recorded: a bullet on a tank's armour (a rifle's always glances), the synth below without the file
    else if (glance) {
      this._metal(o, t, [2450 * r, 3720 * r, 5150 * r], 0.09, 0.2);
      this._tone(o, t + 0.012, 0.2, 3300 * r, 1700 * r, 0.05);
      this._noise(o, t, 0.012, { freq: 4200, q: 1.5, gain: 0.5, decay: 0.012 });
    } else if (armour) {
      this._metal(o, t, [305 * r, 515 * r, 790 * r, 1135 * r], 0.32, 0.42);
      this._noise(o, t, 0.12, { type: 'lowpass', freq: 320, gain: 0.8, decay: 0.12, buffer: this.brown });
      this._noise(o, t, 0.02, { freq: 1700 * r, q: 1.4, gain: 0.6, decay: 0.02 });
    } else {
      this._metal(o, t, [790 * r, 1270 * r, 1960 * r, 2880 * r], 0.15, 0.28);
      this._noise(o, t, 0.05, { freq: 2300 * r, q: 1.2, gain: 0.7, decay: 0.05 });
    }
    if (dead) this._noise(o, t + 0.08, 0.2, { type: 'lowpass', freq: 380, gain: 0.7, attack: 0.01, decay: 0.2, buffer: this.brown });
  }
  // breaking glass: the pane flexing and cracking, the frame taking the blow and a crunch as it gives way, a dense
  // shower of shards (narrow noise bands, not pure tones: tones alone sound like a cricket) thinning out, and the
  // bigger pieces landing a moment later
  glass(pos) {
    const c = this._chain(pos, 0.6);
    if (!c) return;
    const o = c.out, t = c.when;
    if (this._sample(o, t, 'glass', { gain: 0.65 })) { this._tone(o, t, 0.05, 230, 140, 0.3, 'triangle'); return; }   // recorded, over the frame's knock
    this._noise(o, t, 0.035, { type: 'highpass', freq: 1500, gain: 1.1, attack: 0.0005, decay: 0.035 });
    this._tone(o, t, 0.05, 230, 140, 0.3, 'triangle');
    this._noise(o, t, 0.07, { freq: 500, q: 0.9, gain: 1.0, decay: 0.07 });
    this._noise(o, t, 0.05, { type: 'lowpass', freq: 350, gain: 0.6, decay: 0.05, buffer: this.brown });
    for (let i = 0; i < 14; i++) {
      const w = t + 0.12 * Math.random();
      this._noise(o, w, 0.03, { freq: 700 + Math.random() * 1500, q: 2.5, gain: 0.7 + Math.random() * 0.5, decay: 0.03 });
    }
    for (let i = 0; i < 30; i++) {
      const w = t + 0.005 + 0.45 * Math.pow(Math.random(), 1.8), d = 0.02 + Math.random() * 0.05;
      this._noise(o, w, d, { freq: 1300 + Math.random() * 4700, q: 6 + Math.random() * 8, gain: 0.45 + Math.random() * 0.5, decay: d });
    }
    for (let i = 0; i < 6; i++) {
      const w = t + 0.25 + Math.random() * 0.5, f = 800 + Math.random() * 1300;
      this._noise(o, w, 0.03, { freq: f, q: 2, gain: 0.45 });
      this._metal(o, w, [f * 1.6, f * 2.35], 0.06, 0.06);
    }
  }
  // a lamp shot out: a small, bright pop of thin glass (the bulb or lantern pane, not a window: no frame giving
  // way, no crunch), a light tinkle of shards and a couple of bits landing below
  lampBreak(pos) {
    const c = this._chain(pos, 0.35);
    if (!c) return;
    const o = c.out, t = c.when;
    this._noise(o, t, 0.02, { type: 'highpass', freq: 2500, gain: 0.9, attack: 0.0005, decay: 0.02 });
    this._noise(o, t, 0.03, { freq: 1200, q: 1.2, gain: 0.5, decay: 0.03 });
    for (let i = 0; i < 12; i++) {
      const w = t + 0.004 + 0.22 * Math.pow(Math.random(), 1.6), d = 0.015 + Math.random() * 0.035;
      this._noise(o, w, d, { freq: 2200 + Math.random() * 5000, q: 7 + Math.random() * 8, gain: 0.3 + Math.random() * 0.35, decay: d });
    }
    for (let i = 0; i < 3; i++) {
      const w = t + 0.3 + Math.random() * 0.35, f = 1400 + Math.random() * 1600;
      this._noise(o, w, 0.02, { freq: f, q: 3, gain: 0.25 });
      this._metal(o, w, [f * 1.6, f * 2.35], 0.04, 0.035);
    }
  }
  // the fires within earshot (main.js wildfire, burnDrums; every frame, [] when there are none): list of { id, x, y, z,
  // k: how fiercely, 0..1 }. The FIRES nearest each have a looping voice of their own - a breath of low roar, a hiss and
  // the recorded fire (fire_burn) under a scatter of dry pops and sap spits (_popsBuffer) - and the nearest carries the
  // rest of a burning wood, a little louder for it. Their loudness follows the fire a few times a second; nothing is
  // made while they burn. (A burst of a dozen nodes per fire every quarter second had been a fourteenth of a frame's
  // CPU near a wood alight, for every tree of it.) Background: they never take a voice from the fighting (loopLoad)
  fires(list, frame) {
    if (!this._live() || !this.brown || (!list.length && !this.burning?.size)) return;
    const ctx = this.ctx, t = ctx.currentTime, L = this.listener, V = this.burning ||= new Map();
    let all = 0, near = 0;
    for (const f of list) {
      f.d = Math.sqrt((f.x - L.x) ** 2 + (f.y - L.y) ** 2 + (f.z - L.z) ** 2);
      f.rank = f.d * (V.has(f.id) ? 0.8 : 1);   // (one with a voice keeps it against one hardly nearer)
      all += (f.k / Math.max(4, f.d)) ** 2;
    }
    list.sort((a, b) => a.rank - b.rank);
    const n = Math.min(FIRES, list.length);
    for (let i = 0; i < n; i++) near += (list[i].k / Math.max(4, list[i].d)) ** 2;
    const swell = near > 0 ? Math.min(1.6, Math.sqrt(1 + (all - near) / near)) : 1;
    for (let i = 0; i < n; i++) {
      const f = list[i];
      let e = V.get(f.id);
      if (!e) {
        const { out, pan } = this._voiceOut(4); pan.rolloffFactor = 1.1;
        const air = ctx.createBiquadFilter(); air.type = 'lowpass'; air.Q.value = 0.5; air.connect(out);
        const via = (gain, type, freq, q) => {
          const g = ctx.createGain(); g.gain.value = gain; g.connect(air);
          if (!type) return g;
          const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = freq; b.Q.value = q; b.connect(g);
          return b;
        };
        const M = this._hasSample('fire_burn') ? FIRE_MIX.recorded : FIRE_MIX.synth;
        const far = ctx.createGain(); far.gain.value = 0; out.connect(far).connect(this.reverb);   // (the land's answer to it, which doesn't fall away with distance as the fire itself does: _chain's send)
        e = { out, pan, air, far, at: -1, fresh: true, sources: [this._loop(this.brown, via(M.roar, 'lowpass', 330, 0.8)), this._loop(this.noise, via(M.hiss, 'bandpass', 900, 0.5)), this._loop(this._popsBuffer(), via(M.pops))] };
        for (let k = 0; M.rec && k < 2; k++) {   // (both its takes at once: one alone, as loud as the two, snapped harder)
          const rec = this.samples.play(ctx, via(M.rec), t, 'fire_burn', { loop: true, pick: k, rate: 0.95 + Math.random() * 0.1 });
          if (rec) e.sources.push(rec);
        }
        V.set(f.id, e);
      }
      e.frame = frame; e.end = undefined;   // (back in reach while it was dying away)
      if (t - e.at < 0.15 && t >= e.at) continue;
      e.at = t;
      const pan = e.pan, set = (p, v, tau) => { if (e.fresh) p.setValueAtTime(v, t); else p.setTargetAtTime(v, t, tau); };
      if (pan.positionX) { set(pan.positionX, f.x, 0.05); set(pan.positionY, f.y, 0.05); set(pan.positionZ, f.z, 0.05); } else pan.setPosition(f.x, f.y, f.z);
      set(e.air.frequency, Math.max(700, 18000 * Math.exp(-f.d / 70)), 0.1);
      set(e.far.gain, Math.min(0.9, 0.15 + f.d / 120), 0.1);
      e.fresh = false;
      const g = e.out.gain;   // (and it dies away by itself if the frames stop, as a rocket's does)
      g.cancelScheduledValues(t); g.setTargetAtTime(Math.max(0.08, f.k) * (i === 0 ? swell : 1), t, 0.25); g.setTargetAtTime(0, t + 0.8, 0.2);
    }
    for (const [id, e] of V) {   // burnt out, or out of reach: a second's fade, then gone
      if (e.frame === frame) continue;
      if (e.end === undefined) { e.end = t + 1.2; e.out.gain.cancelScheduledValues(t); e.out.gain.setTargetAtTime(0, t, 0.25); }
      if (t < e.end) continue;
      for (const s of e.sources) { try { s.stop(); } catch { /* already stopped */ } }
      e.out.disconnect(); e.pan.disconnect(); e.far.disconnect(); V.delete(id);
    }
  }
  // seven seconds of a fire's pops, made once: dry ticks and sap spits (noise through a resonance of its own, gone in
  // 5-25 ms) in flurries and lulls, and now and then a knot bursting, lower and longer
  _popsBuffer() {
    const sr = this.ctx.sampleRate;
    if (this._pops?.sampleRate === sr) return this._pops;
    const len = Math.round(sr * 7), buf = this.ctx.createBuffer(1, len, sr), d = buf.getChannelData(0);
    const pop = (at, dur, freq, q, gain) => {   // (a two-pole band-pass as the synth's _noise has it, straight into the samples)
      const w = 2 * Math.PI * freq / sr, al = Math.sin(w) / (2 * q), a0 = 1 + al, b0 = al / a0, a1 = -2 * Math.cos(w) / a0, a2 = (1 - al) / a0, n = Math.round(dur * sr), s = Math.round(at * sr);
      let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
      for (let i = 0; i < n; i++) { const x = Math.random() * 2 - 1, y = b0 * (x - x2) - a1 * y1 - a2 * y2; x2 = x1; x1 = x; y2 = y1; y1 = y; d[(s + i) % len] += y * gain * Math.exp(-7 * i / n); }   // (round its end: the loop has no seam)
    };
    for (let t = 0; t < 7;) {
      const busy = 0.5 + 0.5 * Math.sin(t * 2 * Math.PI * 3 / 7) * Math.sin(t * 2 * Math.PI * 5 / 7 + 1);
      pop(t, 0.006 + Math.random() * 0.02, 1200 + Math.random() * 3800, 1.5 + Math.random() * 3, 0.35 + Math.random() * 0.5);
      if (Math.random() < 0.04) pop(t + 0.02, 0.04, 600 + Math.random() * 500, 1, 0.7);
      t += -Math.log(1 - Math.random()) / (6 + 26 * busy);
    }
    return (this._pops = buf);
  }
  // kill confirmed: a short, soft low whoosh - a breath out, felt more than heard; a streak makes it a little
  // longer and fuller, a headshot a little airier
  killSting(multi = 1, head = false) {
    const c = this._chain(null, 0.3);
    if (!c) return;
    const o = c.out, t = c.when + 0.1, m = Math.min(4, multi) - 1, d = 0.45 + m * 0.06;
    this._noise(o, t, d, { freq: 420, q: 0.7, sweepTo: 170, gain: 0.9 + m * 0.15, attack: 0.12, decay: d, buffer: this.brown });
    this._noise(o, t, d, { type: 'lowpass', freq: 900, sweepTo: 300, gain: 0.25 + (head ? 0.15 : 0), attack: 0.1, decay: d });
  }
  hurt(angle = null, armor = false) {
    this.duckWeather();
    const l = this.listener;
    const pos = angle === null ? null : [l.x - 2 * Math.sin(angle), l.y, l.z - 2 * Math.cos(angle)];
    const c = this._chain(pos, 0.5, 10, 0, true);
    if (!c) return;
    if (armor) this._metal(c.out, c.when, [210, 420, 790], 0.18, 0.65);
    // the hit in the body: a recorded thud (sounds.json), else a burst of low brown noise
    if (!this._sample(c.out, c.when, 'hurt', { gain: armor ? 1.1 : 2.0 })) this._noise(c.out, c.when, 0.18, { type: 'lowpass', freq: 400, gain: 0.9, decay: 0.18, buffer: this.brown });
  }
  click(f = 3000, g = 0.25) {
    const c = this._chain(null, g);
    if (!c) return;
    this._noise(c.out, c.when, 0.03, { freq: f, q: 3, gain: 1, decay: 0.03 });
  }
  // magazine change, kept light and crisp: the catch clicking and the empty scraping out; the fresh one sliding in
  // and seating with a sharp click-clack; the charging handle drawn back and the bolt snapping home
  reload(stage) {
    const c = this._chain(null, 0.8);
    if (!c) return;
    const o = c.out, t = c.when;
    // recorded foley where there is some (sounds.json: mag_out, mag_in, bolt); the synthesised version otherwise. The
    // bolt keeps the synthesised draw, and the recording is the bolt going home
    if (stage === 'release') {
      if (this._sample(o, t, 'mag_out')) return;
      this._noise(o, t, 0.015, { freq: 2600, q: 2.2, gain: 0.9 });
      for (let i = 0; i < 6; i++) this._noise(o, t + 0.03 + i * 0.022, 0.025, { freq: 1700 - i * 90, q: 2.4, gain: 0.25 - i * 0.025 });
      this._noise(o, t + 0.03, 0.14, { freq: 1500, q: 1.2, sweepTo: 900, gain: 0.18 });
    } else if (stage === 'seat') {
      if (this._sample(o, t + 0.04, 'mag_in')) { this._noise(o, t, 0.06, { freq: 1300, q: 1.2, sweepTo: 1900, gain: 0.12, attack: 0.04 }); return; }
      this._noise(o, t, 0.06, { freq: 1300, q: 1.2, sweepTo: 1900, gain: 0.2, attack: 0.04 });
      const s = t + 0.06;
      this._noise(o, s, 0.012, { freq: 2800, q: 2.5, gain: 1.0 });
      this._noise(o, s + 0.004, 0.025, { freq: 1500, q: 1.8, gain: 0.55 });
      this._metal(o, s + 0.004, [2100, 3300], 0.04, 0.06);
      this._noise(o, s + 0.045, 0.01, { freq: 3200, q: 3, gain: 0.45 });
    } else {
      this._noise(o, t, 0.06, { freq: 1300, q: 1.6, sweepTo: 2200, gain: 0.3, attack: 0.01 });
      this._noise(o, t + 0.06, 0.012, { freq: 2600, q: 2.5, gain: 0.6 });
      const s = t + 0.12;
      if (this._sample(o, s - 0.01, 'bolt')) return;
      this._noise(o, s, 0.015, { freq: 2600, q: 1.8, gain: 1.0 });
      this._noise(o, s, 0.03, { freq: 1200, q: 1.2, gain: 0.4 });
      this._metal(o, s + 0.002, [1900, 3000, 4300], 0.08, 0.12);
    }
  }
  // the HC-40's sling (main.js, E.SLING): hooked (1) - the cable paying out off its drum in a ratcheting run, then the
  // hook snapping shut on the lift ring and the load's weight coming on with a groan; let go (0) or lost (2) - the
  // hook's release clunk and the cable whipping free
  sling(pos, kind) {
    const c = this._chain(pos, 0.7);
    if (!c) return;
    const o = c.out, t = c.when;
    if (kind === 1) {
      for (let i = 0; i < 9; i++) this._noise(o, t + i * 0.07, 0.02, { freq: 2600 - i * 60, q: 2, gain: 0.28, decay: 0.02 });
      const s = t + 0.72;
      this._metal(o, s, [610, 1020, 1530, 2240], 0.22, 0.45);
      this._noise(o, s, 0.04, { freq: 1900, q: 1.4, gain: 0.6, decay: 0.04 });
      this._tone(o, s + 0.08, 0.6, 140, 95, 0.18, 'sawtooth');
      this._noise(o, s + 0.06, 0.4, { type: 'lowpass', freq: 380, gain: 0.5, attack: 0.05, decay: 0.35, buffer: this.brown });
    } else {
      this._metal(o, t, [480, 830, 1290], 0.18, 0.4);
      this._noise(o, t, 0.06, { type: 'lowpass', freq: 600, gain: 0.7, decay: 0.06, buffer: this.brown });
      this._noise(o, t + 0.03, 0.35, { freq: 2400, q: 0.8, gain: 0.25, attack: 0.02, decay: 0.3, sweepTo: 900 });
    }
  }
  // a container coming down (main.js cargoShown), k 0.08 set down gently .. 1 dropped from high up: the hollow steel box's
  // boom, its panels ringing, and the ground's thud under it
  cargoLand(pos, k) {
    const c = this._chain(pos, 0.5 + 0.9 * k);
    if (!c) return;
    const o = c.out, t = c.when;
    this._noise(o, t, 0.12 + 0.2 * k, { type: 'lowpass', freq: 420 + 500 * k, gain: 0.9, decay: 0.12 + 0.25 * k, buffer: this.brown });
    this._tone(o, t, 0.25 + 0.4 * k, 105, 62, 0.3 + 0.3 * k);
    this._metal(o, t + 0.005, [310, 520, 870, 1390], 0.16 + 0.2 * k, 0.35 + 0.7 * k);
    this._noise(o, t + 0.01, 0.1, { freq: 1500, q: 0.9, gain: 0.3 + 0.4 * k, decay: 0.09 });
  }
  // the tank gun loaded: the breech block slamming shut - a heavy clank with weight under it and low, dense steel
  // ringing briefly
  breechReady() {
    const c = this._chain(null, 0.5);
    if (!c) return;
    const o = c.out, t = c.when;
    if (this._sample(o, t, 'breech', { gain: 1.5 })) { this._kick(o, t, { f0: 140, f1: 70, f2: 55, drop: 0.025, hold: 0.015, dur: 0.25, gain: 0.4, drive: 1.6 }); return; }
    this._noise(o, t, 0.03, { freq: 1500, q: 1.2, gain: 0.8, decay: 0.03 });
    this._kick(o, t, { f0: 140, f1: 70, f2: 55, drop: 0.025, hold: 0.015, dur: 0.25, gain: 0.7, drive: 1.6 });
    this._noise(o, t, 0.18, { type: 'lowpass', freq: 450, gain: 0.9, decay: 0.18, buffer: this.brown });
    this._noise(o, t + 0.005, 0.06, { freq: 650, q: 1.3, gain: 0.8, decay: 0.06 });
    this._metal(o, t + 0.004, [235, 410, 655, 980, 1470], 0.38, 0.4);
  }
  duckWeather() {
    if (!this.weatherGain) return;
    const t = this.ctx.currentTime, g = this.weatherGain.gain;
    g.cancelScheduledValues(t);
    g.setTargetAtTime(0.38, t, 0.018);
    g.setTargetAtTime(1, t + 0.19, 0.24);
  }
  // surface: what the foot lands on (main.js footSurface: grass, dirt, wood, stone, metal, snow, sand, water) - its
  // recorded step (step_<surface>, a few takes, pitched a little apart), or the synthesised one without the files
  step(pos, local, soft, snow = false, surface = null) {
    const c = this._chain(local ? null : pos, local ? 0.12 : 0.25, 35);
    if (!c) return;
    if (surface && this._sample(c.out, c.when, `step_${surface}`, { gain: (soft ? 0.55 : 1) * (local ? 0.9 : 1), rate: soft ? 0.94 : 1 })) return;
    if (snow) {   // snow: the squeaky crunch of packed crystals - a crisp high burst and a softer second one over a dull thud
      const f = 1900 + Math.random() * 900;
      this._noise(c.out, c.when, 0.11, { type: 'bandpass', freq: f, q: 1.3, gain: soft ? 0.45 : 0.7, attack: 0.008, decay: 0.1 });
      this._noise(c.out, c.when + 0.035, 0.09, { type: 'bandpass', freq: f * 0.7, q: 1.1, gain: soft ? 0.25 : 0.4, attack: 0.01, decay: 0.08 });
      this._noise(c.out, c.when, 0.07, { type: 'lowpass', freq: 320, gain: 0.45, decay: 0.06 });
      return;
    }
    this._noise(c.out, c.when, 0.08, { type: 'lowpass', freq: soft ? 500 : 900, gain: 0.8, decay: 0.08 });
  }
  // a flag won or lost: two soft mallet notes, low and dry, up a fourth (G to C) or down a minor third (E flat to C),
  // under the action rather than over it (the brass calls were "too bombastic, should be subtle")
  flagTone(good) {
    const c = this._chain(null, 0.25);
    if (!c) return;
    (good ? [196, 262] : [311, 262]).forEach((f, i) => this._mallet(c.out, c.when + i * 0.16, f, i ? 1 : 0.75));
  }
  // a medal earned: three quick mallet notes rising (C, E, G), a touch brighter than a flag's, as quiet
  medal() {
    const c = this._chain(null, 0.22);
    if (!c) return;
    [262, 330, 392].forEach((f, i) => this._mallet(c.out, c.when + i * 0.09, f, i === 2 ? 1 : 0.7));
  }
  // The interface's own sounds (docs/polish-plan.md 4c): the flag tones' felt mallet, small and dry, one family -
  //   hover   a breath of the bar's top mode          press   one short note (C)       back   the note falling a fourth
  //   tab     a pair, quick, a step apart              error   a low double knock       deploy C, G, C rising, the felt heard
  //   tick    a countdown second (high, short)         go     its last: the octave below, longer
  // They go past the world's gate (audio.world shuts the battle the title watches) into the mix, so they're heard on
  // every screen at the player's volume; each kind spaced at least UI_GAP s from its last (a pointer run along a list
  // isn't a drum roll). uiLevel 0 turns them off (Settings > Audio, gl.uiSound).
  ui(kind) {
    if (!this._live() || !(this.uiLevel ?? 1)) return;
    const ctx = this.ctx, now = ctx.currentTime, last = (this._uiLast ||= {});
    if (now - (last[kind] ?? -9) < (UI_GAP[kind] ?? 0.05)) return;
    last[kind] = now;
    if (!this._uiBus) { this._uiBus = ctx.createGain(); this._uiBus.connect(this.mix); }
    this._uiBus.gain.value = 0.32 * (this.uiLevel ?? 1);
    const o = this._uiBus, t = now + 0.005, m = (f, dt, g) => this._mallet(o, t + dt, f, g);
    switch (kind) {
      case 'hover': this._tone(o, t, 0.06, 1046, 1044, 0.035); this._noise(o, t, 0.012, { type: 'highpass', freq: 3000, gain: 0.03, decay: 0.012 }); break;
      case 'press': m(523, 0, 0.5); break;
      case 'back': m(523, 0, 0.42); m(392, 0.07, 0.42); break;
      case 'tab': m(659, 0, 0.32); m(587, 0.05, 0.28); break;
      case 'error': m(185, 0, 0.6); m(175, 0.09, 0.6); this._noise(o, t, 0.05, { type: 'lowpass', freq: 600, gain: 0.25, decay: 0.05 }); break;
      case 'deploy': m(262, 0, 0.42); m(392, 0.08, 0.46); m(523, 0.16, 0.6); break;
      case 'tick': this._tone(o, t, 0.12, 1318, 1316, 0.18); this._noise(o, t, 0.015, { type: 'lowpass', freq: 1600, gain: 0.08, decay: 0.015 }); break;
      case 'go': m(659, 0, 0.7); this._tone(o, t, 0.5, 1318, 1316, 0.06); break;
      case 'promote': [392, 523, 659, 784].forEach((f, i) => m(f, i * 0.11, i === 3 ? 0.9 : 0.6)); break;
      case 'count': this._tone(o, t, 0.03, 1760 + Math.random() * 60, 1760, 0.025); break;
    }
  }
  // a felt mallet on a wooden bar: the fundamental rings, the bar's fourth-harmonic mode dies fast (it carries the
  // note on a phone's speaker), a faint tenth and a soft knock for the felt
  _mallet(o, t, f, g) {
    this._tone(o, t, 0.75, f, f * 0.998, 0.55 * g);
    this._tone(o, t, 0.28, f * 3.98, f * 3.97, 0.12 * g);
    this._tone(o, t, 0.07, f * 9.9, f * 9.9, 0.025 * g);
    this._noise(o, t, 0.025, { type: 'lowpass', freq: 1400, gain: 0.18 * g, decay: 0.025 });
  }

  // an engineer's wrench on the hull: a short ringing knock (soft: under the battle, heard close by)
  toolClank(pos, k = 1) {
    const c = this._chain(pos, 0.32 * k, 35);
    if (!c) return;
    const f = 1 + (Math.random() - 0.5) * 0.12;
    this._metal(c.out, c.when, [1180 * f, 1730 * f, 2610 * f, 3390 * f], 0.22, 0.5);
    this._noise(c.out, c.when, 0.03, { freq: 2400 * f, q: 1.5, gain: 0.7, decay: 0.03 });
  }
  // help arriving (E.AID, to the one helped): a first aid kit's velcro and a soft rising pair; healing, a breath of it;
  // ammo, a rattle of rounds; repairs, a ratchet
  // a voice callout over the squad radio (public/js/voices.js; sounds.json's vo_*): flat and dry - no reverb send, no
  // distance - and never counted against the voice limit. Returns its length in seconds (0: not played).
  radio(id, pick, gain = 1) {
    if (!this._live() || !this._hasSample(id)) return 0;
    const g = this.ctx.createGain(); g.gain.value = gain; g.connect(this.master);
    const src = this.samples.play(this.ctx, g, this.ctx.currentTime, id, { pick });
    if (!src) { g.disconnect(); return 0; }
    src.onended = () => g.disconnect();
    return src.buffer.duration;
  }
  aidSound(kind) {
    const c = this._chain(null, 0.22);
    if (!c) return;
    if (kind === 1) {
      this._noise(c.out, c.when, 0.16, { freq: 3800, q: 0.7, gain: 0.6, attack: 0.01, decay: 0.16, sweepTo: 2200 });
      this._tone(c.out, c.when + 0.12, 0.22, 660, 660, 0.35, 'triangle');
      this._tone(c.out, c.when + 0.22, 0.3, 880, 880, 0.35, 'triangle');
    } else if (kind === 0) this._tone(c.out, c.when, 0.25, 600, 760, 0.18, 'triangle');
    else if (kind === 2) for (let i = 0; i < 3; i++) this._noise(c.out, c.when + i * 0.05, 0.03, { freq: 2800 + i * 300, q: 3, gain: 0.6, decay: 0.03 });
    else for (let i = 0; i < 4; i++) this._noise(c.out, c.when + i * 0.06, 0.025, { freq: 3600, q: 4, gain: 0.5, decay: 0.025 });
  }
  // a smoke grenade popping (E.SMOKE): the fuze's sharp pop, then the canister hissing out its smoke, dying away
  smokePop(pos) {
    const c = this._chain(pos, 0.5, 70);
    if (!c) return;
    this._noise(c.out, c.when, 0.05, { type: 'highpass', freq: 1800, gain: 0.9, attack: 0.001, decay: 0.05 });          // pop
    this._noise(c.out, c.when, 0.12, { freq: 380, q: 0.8, gain: 0.7, decay: 0.12 });                                   // its body
    this._noise(c.out, c.when + 0.04, 6, { freq: 3200, q: 0.6, sweepTo: 2200, gain: 0.32, attack: 0.15, decay: 6 });   // hiss
    this._noise(c.out, c.when + 0.06, 4, { type: 'lowpass', freq: 700, gain: 0.18, attack: 0.3, decay: 4 });           // the rush of it
  }
  throwSound(pos) {
    const c = this._chain(pos, 0.3, 40);
    if (!c) return;
    this._noise(c.out, c.when, 0.18, { freq: 900, q: 1, gain: 0.5, attack: 0.05, decay: 0.18 });
  }
  startAmbience() {
    const ctx = this.ctx;
    this.weatherGain = ctx.createGain(); this.weatherGain.connect(this.master);
    // wind
    const src = ctx.createBufferSource(); src.buffer = this.brown; src.loop = true;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 350; f.Q.value = 0.6;
    const g = ctx.createGain(); g.gain.value = 0.05;
    src.connect(f).connect(g).connect(this.weatherGain); src.start();
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.09;
    const lg = ctx.createGain(); lg.gain.value = 120;
    lfo.connect(lg).connect(f.frequency); lfo.start();
    this.wind = { f, g }; this._wxWind = undefined;   // (new nodes: setWeather sets them whatever it set before)
    // rain
    const rs = ctx.createBufferSource(); rs.buffer = this.noise; rs.loop = true;
    const rf = ctx.createBiquadFilter(); rf.type = 'lowpass'; rf.frequency.value = 3500;
    const rh = ctx.createBiquadFilter(); rh.type = 'highpass'; rh.frequency.value = 400;
    const rg = ctx.createGain(); rg.gain.value = 0;
    rs.connect(rh).connect(rf).connect(rg).connect(this.weatherGain); rs.start();
    // rain's weight: a low wash under the hiss
    const rl = ctx.createBufferSource(); rl.buffer = this.brown; rl.loop = true;
    const rlf = ctx.createBiquadFilter(); rlf.type = 'lowpass'; rlf.frequency.value = 420;
    const rlg = ctx.createGain(); rlg.gain.value = 0;
    rl.connect(rlf).connect(rlg).connect(this.weatherGain); rl.start(0, 0.7);
    this.rainNode = { rf, rg, rlg };
    // leaves: a bright rustle that comes and goes in gusts
    const ls = ctx.createBufferSource(); ls.buffer = this.noise; ls.loop = true;
    const lh = ctx.createBiquadFilter(); lh.type = 'highpass'; lh.frequency.value = 2600;
    const ll = ctx.createBiquadFilter(); ll.type = 'lowpass'; ll.frequency.value = 7500;
    const lgn = ctx.createGain(); lgn.gain.value = 0;
    ls.connect(lh).connect(ll).connect(lgn).connect(this.weatherGain); ls.start(0, 1.1);
    this.leaves = { g: lgn, f: ll };
    this.amb = { gust: 0, bird: 2 + Math.random() * 4, cricket: 0, owl: 20 + Math.random() * 30, crow: 15 + Math.random() * 30, drop: 0, spots: [] };
    this.engines = new Map();
  }

  // a spot somewhere around the listener for a creature to call from
  _around(rMin, rMax, yMin = 3, yMax = 9) {
    const a = Math.random() * Math.PI * 2, r = rMin + Math.random() * (rMax - rMin);
    return [this.listener.x + Math.cos(a) * r, this.listener.y + yMin + Math.random() * (yMax - yMin), this.listener.z + Math.sin(a) * r];
  }
  // one bird note: a pitch path through f0 -> fMid -> f1, warbled by a fast vibrato (fm: depth as a fraction, at
  // fmRate Hz), a touch of second harmonic, and a smooth rise and fall. The opposite of a water drop, which is a
  // clean sine flicking upward out of a click and dying away.
  _chirp(dst, when, dur, f0, fMid, f1, gain, fm = 0.06, fmRate = 38) {
    const ctx = this.ctx, g = ctx.createGain(), mod = ctx.createOscillator(), mg = ctx.createGain();
    mod.frequency.value = fmRate; mod.start(when); mod.stop(when + dur + 0.05);
    g.gain.setValueAtTime(0, when);
    g.gain.linearRampToValueAtTime(gain, when + Math.min(0.025, dur * 0.3));
    g.gain.setValueAtTime(gain, when + dur * 0.65);
    g.gain.linearRampToValueAtTime(0, when + dur);
    g.connect(dst);
    for (const [k, level] of [[1, 1], [2, 0.18]]) {
      const o = ctx.createOscillator(), og = ctx.createGain(); og.gain.value = level;
      o.frequency.setValueAtTime(f0 * k, when);
      o.frequency.linearRampToValueAtTime(fMid * k, when + dur * 0.4);
      o.frequency.linearRampToValueAtTime(f1 * k, when + dur);
      const depth = ctx.createGain(); depth.gain.value = fMid * k * fm; mod.connect(depth).connect(o.frequency);
      o.connect(og).connect(g); o.start(when); o.stop(when + dur + 0.05);
    }
  }
  birdsong(pos) {
    const c = this._chain(pos, 0.7, 120, 0, true);   // (held notes carry more than the old pings did: kept as quiet overall)
    if (!c) return;
    const o = c.out, t = c.when, kind = Math.floor(Math.random() * 4), f = 2600 + Math.random() * 1800;
    if (kind === 0) {            // a twitter: quick notes, each swooping down
      const n = 4 + Math.floor(Math.random() * 5), gap = 0.07 + Math.random() * 0.03;
      for (let i = 0; i < n; i++) this._chirp(o, t + i * gap, gap * 0.8, f * 1.3, f * 1.15, f * 0.85, 0.22, 0.05, 45);
    } else if (kind === 1) {     // a two-note whistle, up then down, with a slight vibrato
      this._chirp(o, t, 0.22, f * 0.78, f * 0.92, f * 0.95, 0.24, 0.015, 9);
      this._chirp(o, t + 0.3, 0.3, f * 0.75, f * 0.7, f * 0.62, 0.22, 0.015, 9);
    } else if (kind === 2) {     // a warble: one long note rolling up and down
      this._chirp(o, t, 0.55 + Math.random() * 0.3, f, f * 1.12, f * 0.94, 0.2, 0.11, 14 + Math.random() * 6);
    } else {                     // a falling phrase, repeated
      for (let k = 0; k < 2; k++) for (let i = 0; i < 3; i++) {
        const fi = f * (1.15 - i * 0.12);
        this._chirp(o, t + k * 0.55 + i * 0.13, 0.11, fi * 1.08, fi, fi * 0.9, 0.22, 0.04, 30);
      }
    }
  }
  crow(pos) {
    const c = this._chain(pos, 1.4, 220, 0, true);
    if (!c) return;
    const n = 2 + Math.floor(Math.random() * 2);
    for (let i = 0; i < n; i++) {
      const t = c.when + i * 0.34;
      this._tone(c.out, t, 0.2, 640, 470, 0.22, 'sawtooth');
      this._noise(c.out, t, 0.2, { freq: 1500, q: 1.5, gain: 0.3, attack: 0.02, decay: 0.2 });
    }
  }
  cricket(pos) {
    const c = this._chain(pos, 0.3, 60, 0, true);
    if (!c) return;
    const f = 4300 + Math.random() * 700;
    for (let i = 0; i < 3; i++) this._tone(c.out, c.when + i * 0.038, 0.016, f, f, 0.5);
  }
  owl(pos) {
    const c = this._chain(pos, 1.2, 260, 0, true);
    if (!c) return;
    this._tone(c.out, c.when, 0.32, 345, 320, 0.4); this._tone(c.out, c.when + 0.55, 0.2, 340, 325, 0.3); this._tone(c.out, c.when + 0.85, 0.5, 335, 300, 0.4);
  }
  // living backdrop, driven once a frame from setWeather: gusts in the leaves, birds by day (a chorus at dawn, quiet
  // in rain, wind or after gunfire), a crow now and then, crickets and an owl at night, drops on the helmet in rain
  _ambientTick(dt, wind, rain, indoor, hour) {
    const A = this.amb, t = this.ctx.currentTime;
    if (!A || dt <= 0) return;
    if ((A.gust -= dt) <= 0) {
      A.gust = 0.6 + Math.random() * 1.6;
      const w = Math.min(1, wind / 14);
      this.leaves.g.gain.setTargetAtTime((indoor ? 0.2 : 1) * w * (0.012 + 0.05 * Math.random() * Math.random()), t, 0.7);
      this.leaves.f.frequency.setTargetAtTime(5000 + Math.random() * 3500, t, 0.8);
    }
    const day = Math.max(0, Math.min(1, (hour - 4.8) / 1.2)) * Math.max(0, Math.min(1, (21 - hour) / 1.5));
    const night = 1 - Math.max(0, Math.min(1, (hour - 4.3) / 1.2)) * Math.max(0, Math.min(1, (21.5 - hour) / 1.2));
    const calm = (1 - Math.min(1, rain * 1.6)) * (1 - Math.min(1, wind / 22)) * (t > (this.lastLoud || 0) ? 1 : 0) * (indoor ? 0.35 : 1);
    if ((A.bird -= dt * day * calm * (hour < 8.5 ? 2.6 : hour > 18 ? 1.5 : 1)) <= 0) { A.bird = 1.5 + Math.random() * 5; this.birdsong(this._around(14, 60)); }
    if ((A.crow -= dt * day * calm) <= 0) { A.crow = 25 + Math.random() * 50; this.crow(this._around(60, 170, 10, 30)); }
    if (night * calm > 0.3) {
      if (A.spots.length < 3 || Math.random() < dt * 0.03) { if (A.spots.length >= 3) A.spots.shift(); A.spots.push(this._around(8, 35, -1.5, 0)); }
      if ((A.cricket -= dt) <= 0) { A.cricket = 0.28 + Math.random() * 0.3; this.cricket(A.spots[Math.floor(Math.random() * A.spots.length)]); }
      if ((A.owl -= dt) <= 0) { A.owl = 30 + Math.random() * 60; this.owl(this._around(50, 160, 6, 14)); }
    }
    if (rain > 0.15 && !indoor && (A.drop -= dt) <= 0) {      // drops on the helmet and kit
      A.drop = (0.05 + Math.random() * 0.25) / rain;
      const c = this._chain(null, 0.05 + Math.random() * 0.05, 400, 0, true);
      if (c) this._noise(c.out, c.when, 0.02, { freq: 1800 + Math.random() * 2600, q: 2, gain: 1, decay: 0.02 });
    }
  }

  setWeather(windSpeed, rain, indoor, hour = 12) {
    if (!this.wind) return;
    const t = this.ctx.currentTime;
    if (this._live()) { this._ambientTick(Math.min(0.2, t - (this._ambT ?? t)), windSpeed, rain, indoor, hour); this._ambT = t; }
    // (the targets only when they change: wind steps a few times a minute, rain and indoors now and then)
    if (windSpeed === this._wxWind && rain === this._wxRain && indoor === this._wxIn) return;
    this._wxWind = windSpeed; this._wxRain = rain; this._wxIn = indoor;
    this.wind.g.gain.setTargetAtTime(0.025 + Math.min(25, windSpeed) * 0.009, t, 0.5);
    this.wind.f.frequency.setTargetAtTime(220 + windSpeed * 35, t, 0.5);
    this.rainNode.rg.gain.setTargetAtTime(rain * 0.32, t, 0.5);
    // under a roof the rain is a little duller and drums a little more - a hint, not a different world
    this.rainNode.rf.frequency.setTargetAtTime(indoor ? 1600 : 3500, t, 0.6);
    this.rainNode.rlg.gain.setTargetAtTime(rain * (indoor ? 0.21 : 0.16), t, 0.7);
  }

  thunder(distance) {
    const c = this._chain(null, Math.max(0.15, 1.6 - distance / 250));
    if (!c) return;
    const when = c.when + distance / 343;
    if (this._hasSample('thunder')) {   // recorded (sounds.json), duller the further it is
      const f = this.ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = Math.max(400, 9000 - distance * 8); f.connect(c.out);
      this._sample(f, when, 'thunder', { gain: 0.65 });
      return;
    }
    const lp = Math.max(250, 3000 - distance * 8);
    this._noise(c.out, when, 0.25, { type: 'lowpass', freq: lp, gain: 1.0, attack: 0.005, decay: 0.25 });
    this._noise(c.out, when + 0.1, 3.5, { type: 'lowpass', freq: lp * 0.4, sweepTo: 80, gain: 0.9, attack: 0.3, decay: 3.5, buffer: this.brown });
    this._noise(c.out, when + 0.6, 2.5, { type: 'lowpass', freq: 180, gain: 0.7, attack: 0.4, decay: 2.5, buffer: this.brown });
  }

  // tank main gun. Near: the crack of the shot, the blast, a long sub-bass push and ground rumble. Inside the tank
  // (local): less crack, then the gun's own machinery - breech and case, bore fume hiss, the loader ramming the next
  // round. Far away the crack is gone and it arrives late as a thump with a rolling tail.
  cannon(pos, local) {
    const c = this._chain(local ? null : pos, local ? 1.25 : 3.0, 1200, local ? 0.45 : 0.7);
    if (!c) return;
    this._loud(2);
    const o = c.out, t = c.when, near = Math.max(0, 1 - c.d / 180);
    if (!local) o.gain.value *= 1 + 0.4 * Math.max(0, 1 - c.d / 200);   // (someone else's, nearer: the reverb's send grows with distance, and one at 60 m had come out quieter than one at 600)
    // the blast recorded (sounds.json) over the synthesised sub-bass push; the synthesised blast is the fallback
    if (!this._sample(o, t, 'cannon', { gain: 0.8 })) {
      if (near > 0) this._noise(o, t, 0.035, { type: 'highpass', freq: 1700, gain: (local ? 1.0 : 2.0) * near, attack: 0.0005, decay: 0.035 });
      this._noise(o, t, 0.75, { type: 'lowpass', freq: 6000, sweepTo: 240, gain: 1.5, attack: 0.002, decay: 0.75 });
      this._noise(o, t, 0.3, { type: 'bandpass', freq: 480, q: 0.6, gain: 1.6, attack: 0.002, decay: 0.3 });
      this._noise(o, t + 0.03, 2.8, { type: 'lowpass', freq: 230, gain: 0.9, attack: 0.05, decay: 2.8, buffer: this.brown });
      this._noise(o, t + 0.4, 2.3, { type: 'lowpass', freq: 520, sweepTo: 110, gain: 0.3, attack: 0.25, decay: 2.3, buffer: this.brown });
    }
    this._tone(o, t, 1.1, 78, 20, 1.0);
    this._tone(o, t + 0.008, 0.5, 135, 38, 0.65, 'triangle');
    if (local) {
      this._metal(o, t + 0.14, [310, 517, 843, 1290], 0.32, 0.3);                                             // breech opens, the case drops
      this._noise(o, t + 0.14, 0.09, { type: 'lowpass', freq: 900, gain: 0.5, decay: 0.09, buffer: this.brown });
      this._noise(o, t + 0.22, 0.9, { type: 'bandpass', freq: 2600, q: 0.6, gain: 0.07, attack: 0.1, decay: 0.9 });   // fume extractor
      this._noise(o, t + 0.9, 0.35, { freq: 1700, q: 1.8, gain: 0.06, attack: 0.05, decay: 0.35 });                  // loader: a round drawn from the rack...
      this._metal(o, t + 1.25, [520, 870, 1340], 0.12, 0.08);                                                  // ...knocking on the tray
      this._noise(o, t + 1.25, 0.08, { type: 'lowpass', freq: 500, gain: 0.35, decay: 0.08, buffer: this.brown });
      this._noise(o, t + 1.6, 0.55, { freq: 900, q: 1.2, sweepTo: 600, gain: 0.07, attack: 0.15, decay: 0.55 });    // pushed up to the breech
      if (!this._sample(o, t + 2.2, 'breech', { gain: 0.5 })) {                                                // ram home, breech shut
        this._metal(o, t + 2.2, [240, 410, 690], 0.26, 0.26);
        this._noise(o, t + 2.2, 0.1, { type: 'lowpass', freq: 600, gain: 0.6, decay: 0.1, buffer: this.brown });
      }
    }
  }
  // heavy machine gun: slower and deeper than the rifle - crack, a boxy mid bark, a chest thump, the action
  // hammering and links falling when it is yours
  // Someone else's, with sound files (sounds.json): the rifle's recordings by range, played slower for the heavier gun
  mg(pos, local) {
    const rec = !local && this._hasSample('rifle_mid');
    const c = this._chain(local ? null : pos, local ? 0.45 : 0.9, 600, local ? 0.3 : 0.5, false, rec ? 4 : 1);
    if (!c) return;
    this._loud();
    const o = c.out, t = c.when, r = 0.92 + Math.random() * 0.14, near = Math.max(0, 1 - c.d / 140);
    if (rec) { this._rifleShot(o, t, c.d, false, r, 1.4, 0.82); return; }
    if (near > 0) this._noise(o, t, 0.022, { type: 'highpass', freq: 2400, gain: (local ? 1.2 : 1.6) * near, attack: 0.0004, decay: 0.022 });
    this._noise(o, t, 0.13, { freq: 720 * r, q: 0.8, gain: 2.2, decay: 0.13 });
    this._noise(o, t, 0.06, { freq: 300 * r, q: 1.1, gain: 1.3, decay: 0.06 });
    this._tone(o, t, 0.11, 125 * r, 38, 0.6);
    this._noise(o, t + 0.02, 0.4, { type: 'lowpass', freq: 520, gain: 0.28, decay: 0.4, buffer: this.brown });
    if (local) {
      this._noise(o, t + 0.035, 0.025, { freq: 1800, q: 2, gain: 0.25, decay: 0.025 });
    }
  }
  // the blast, and the vehicle itself going up: a recorded fuel whoomp, tearing panels and debris (sounds.json), heard
  // close and present; else a synthesised metal clatter
  vehicleExplosion(pos) {
    this.explosion(pos, true);
    const rec = this._hasSample('vehicle_boom');
    const c = this._chain(pos, 1.2, 700, rec ? 0.4 : 0, false, rec ? 3 : 1);
    if (!c) return;
    if (!this._sample(c.out, c.when, 'vehicle_boom', { gain: 2.5 })) this._noise(c.out, c.when + 0.15, 1.5, { freq: 1800, q: 2, gain: 0.4, decay: 1.5 }); // metal clatter
  }

  // ---------------- vehicle engines ----------------
  // Engines are synthesised from looped buffers of individual firing pulses (with cycle-to-cycle
  // variation and uneven cylinders), pitched by a simulated RPM with a gearbox, then shaped by a
  // load-dependent muffler filter and distortion. Extra layers: tyre roar (jeep), track clatter
  // (tank), blade slap + turbine whine (helicopter).
  static ENGINE = [
    // tank: big diesel, slow revving, 4 gears
    { idle: 620, red: 2500, gears: [2.6, 5.2, 8.6, 13], pulsesPerRev: 3, muffler: [340, 1500], body: 95, shelf: 150, gain: 0.42, drive: 1.8, sub: 0.3, cut: 44, growl: [250, 1.6], rasp: [950, 1.0], turbo: [900, 2100, 0.022] },
    // jeep: 4-cylinder turbo diesel, 5 gears
    { idle: 760, red: 3400, gears: [4.5, 8.5, 13.5, 19.5, 27], pulsesPerRev: 2, muffler: [440, 2300], body: 140, shelf: 190, gain: 0.4, drive: 1.4, sub: 0.3, cut: 58, growl: [340, 1.4], rasp: [1500, 0.9], turbo: [1500, 5200, 0.03] },
    null, null,   // (the helicopter and the cable car have their own voices, or none)
    // patrol boat: twin petrol outboards, high revving, a low range off the plane and a high one on it: its own even,
    // buzzy V6 pulses (not the jeep's lumpy diesel), little sub, the lower unit's gear whine, the exhaust bubbling
    // out through the prop at low speed, the hull slapping the waves; the hull's hiss through the water rides the road layer
    { idle: 850, red: 5600, gears: [7, 22], pulsesPerRev: 3, muffler: [700, 3800], body: 210, shelf: 260, gain: 0.38, drive: 1.0, sub: 0.06, cut: 80, growl: [560, 1.0], rasp: [2600, 0.6], turbo: [1500, 3000, 0] },
  ];
  _pulseBuffer(kind) {
    this._pulses ||= {};
    if (this._pulses[kind]) return this._pulses[kind];
    const ctx = this.ctx, sr = ctx.sampleRate, F0 = 25;                 // buffer authored at 25 pulses/s
    const period = sr / F0, count = 32, len = Math.round(period * count);
    const buf = ctx.createBuffer(1, len, sr), d = buf.getChannelData(0);
    // cylinder imbalance pattern gives the characteristic idle "burble"
    const boat = kind === 'boat';   // (a petrol V6: even cylinders, short sharp pulses, little combustion noise)
    const pattern = kind === 'tank' ? [1, 0.82, 0.93, 0.78, 0.97, 0.85] : boat ? [1, 0.95, 0.98, 0.93, 0.97, 0.95] : [1, 0.74, 0.9, 0.7];
    let lp = 0;
    for (let i = 0; i < count; i++) {
      const start = i * period + (Math.random() - 0.5) * period * (kind === 'tank' ? 0.05 : boat ? 0.02 : 0.07);
      const amp = pattern[i % pattern.length] * (boat ? 0.95 + Math.random() * 0.1 : 0.85 + Math.random() * 0.3);
      const tau = period * (kind === 'tank' ? 0.42 : boat ? 0.16 : 0.3);
      for (let k = 0; k < period * 1.6; k++) {
        const j = Math.round(start + k) % len;
        const env = k < 12 ? k / 12 : Math.exp(-(k - 12) / tau);
        // pressure pulse: a damped low "thump" plus a little combustion noise
        const thump = Math.sin(2 * Math.PI * k / (period * 0.9)) * 0.75;
        lp += ((Math.random() * 2 - 1) - lp) * 0.25;
        d[j] += amp * env * (thump + lp * (boat ? 0.3 : 0.55));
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
    // track links slapping the sprocket, authored at 10 links/s. Each link is a dull knock (a short low thud) under
    // a burst of dark noise with a faint ring from one fixed, inharmonic set of steel modes. No clean sine pings at a
    // fresh random pitch per tick: a run of those, slowed down at crawling speed, is the sound of dripping water.
    const ctx = this.ctx, sr = ctx.sampleRate, F0 = 10, count = 20, len = Math.round(sr / F0 * count);
    const buf = ctx.createBuffer(1, len, sr), d = buf.getChannelData(0);
    const modes = [[610, 1], [1415, 0.55], [2360, 0.35], [3520, 0.2]];
    for (let i = 0; i < count; i++) {
      const start = (i + (Math.random() - 0.5) * 0.3) * sr / F0, amp = 0.55 + Math.random() * 0.45, thud = 150 + Math.random() * 40;
      const ring = 0.12 + Math.random() * 0.1, ph = modes.map(() => Math.random() * 6.28);
      let lp = 0;
      for (let k = 0; k < sr * 0.03; k++) {
        const tt = k / sr;
        lp += ((Math.random() * 2 - 1) - lp) * 0.35;
        let v = lp * Math.exp(-tt / 0.0025) * 0.9 + Math.sin(2 * Math.PI * thud * tt) * Math.exp(-tt / 0.009) * 0.6;
        modes.forEach(([f, g], m) => { v += ring * g * Math.sin(2 * Math.PI * f * tt + ph[m]) * Math.exp(-tt / 0.0018); });
        d[Math.max(0, Math.round(start + k)) % len] += amp * v;
      }
    }
    return (this._clank = { buf, F0 });
  }
  _squealBuffer() {
    if (this._squeal) return this._squeal;
    // dry track pins squealing: stick-slip friction - a steady pitch buzzed by the slip pulses (a rough, harmonic-rich
    // rasp, with grit), each lasting a fraction of a second at uneven intervals (4 s loop). Not smooth sine glides
    // under a bell envelope: those read as drops of water.
    const ctx = this.ctx, sr = ctx.sampleRate, len = sr * 4, buf = ctx.createBuffer(1, len, sr), d = buf.getChannelData(0);
    for (let i = 0; i < 9; i++) {
      const dur = sr * (0.14 + Math.random() * 0.26), start = Math.floor(Math.random() * (len - dur));
      const f = 1600 + Math.random() * 900, slip = 45 + Math.random() * 40, amp = 0.35 + Math.random() * 0.5;
      let ph = 0, sp = 0, lp = 0;
      for (let k = 0; k < dur; k++) {
        const u = k / dur, env = Math.min(1, u / 0.08, (1 - u) / 0.12);
        ph += 2 * Math.PI * f * (1 + 0.004 * Math.sin(sp * 0.7)) / sr; sp += 2 * Math.PI * slip / sr;
        const stick = Math.pow(0.5 + 0.5 * Math.sin(sp), 3);                           // slip pulses
        const tone = Math.sin(ph) + 0.6 * Math.sin(2 * ph + 1.1) + 0.35 * Math.sin(3.02 * ph + 0.4);
        lp += ((Math.random() * 2 - 1) - lp) * 0.5;
        d[start + k] += amp * env * (tone * stick * 0.55 + lp * 0.25 * (0.4 + stick));
      }
    }
    return (this._squeal = buf);
  }
  _gravelBuffer() {
    if (this._gravel) return this._gravel;
    // stones thrown up under a wheeled vehicle: sparse sharp ticks and a few heavier knocks (3 s loop)
    const ctx = this.ctx, sr = ctx.sampleRate, len = sr * 3, buf = ctx.createBuffer(1, len, sr), d = buf.getChannelData(0);
    for (let i = 0; i < 110; i++) {
      const start = Math.floor(Math.random() * (len - sr * 0.03)), heavy = Math.random() < 0.15, tau = sr * (heavy ? 0.004 : 0.0012), amp = (heavy ? 0.9 : 0.25 + Math.random() * 0.5);
      let lp = 0;
      for (let k = 0; k < tau * 6; k++) { lp += ((Math.random() * 2 - 1) - lp) * (heavy ? 0.15 : 0.7); d[start + k] += amp * lp * Math.exp(-k / tau); }
    }
    return (this._gravel = buf);
  }
  _gurgleBuffer() {
    if (this._gurgle) return this._gurgle;
    // an outboard's exhaust coming out under water through the prop hub: dense, uneven low blubs (a dark noise burst
    // each, with a little pitch for the bubble), 3 s loop; played through a low-pass, so no clean bright bloops
    const ctx = this.ctx, sr = ctx.sampleRate, len = sr * 3, buf = ctx.createBuffer(1, len, sr), d = buf.getChannelData(0);
    for (let i = 0; i < 70; i++) {
      const start = Math.floor(Math.random() * (len - sr * 0.08)), dur = sr * (0.03 + Math.random() * 0.05), f = 90 + Math.random() * 160, amp = 0.3 + Math.random() * 0.7;
      let lp = 0;
      for (let k = 0; k < dur; k++) {
        const u = k / dur, env = Math.sin(Math.PI * u) ** 2;
        lp += ((Math.random() * 2 - 1) - lp) * 0.08;
        d[start + k] += amp * env * (lp * 1.5 + 0.5 * Math.sin(2 * Math.PI * f * (1 + 0.6 * u) * k / sr));
      }
    }
    let peak = 0;
    for (let i = 0; i < len; i++) peak = Math.max(peak, Math.abs(d[i]));
    for (let i = 0; i < len; i++) d[i] /= peak;
    return (this._gurgle = buf);
  }
  _driveCurve(k) {   // (made once per k: every engine voice takes two; WaveShaperNode copies the curve it's given)
    this._curves ||= new Map();
    let c = this._curves.get(k);
    if (c) return c;
    const n = 1024; c = new Float32Array(n);
    for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1; c[i] = Math.tanh(x * k) / Math.tanh(k); }
    this._curves.set(k, c);
    return c;
  }

  // Continuous engine voices. Call every frame for audible vehicles; stale voices fade out.
  // type 0 tank, 1 jeep, 2 heli; throttle -1..1; speed m/s; rotor = rotor angular speed (heli)
  // tyres sliding over dirt (jeep handbrake turns): one positional voice for the loudest slide nearby; level 0..1
  skid(pos, level) {
    if (!this._live() || !this.master) return;
    if (level <= 0 && this._skidQuiet) return;   // (asked every frame; nothing to change while nothing skids)
    this._skidQuiet = level <= 0;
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

  // aux: the tank's turret angle (its traverse motor whines while it turns)
  engine(id, type, pos, throttle, speed, frame, rotor = 0, aux = 0) {
    if (!this._live() || !this.engines) return;
    const ctx = this.ctx, t = ctx.currentTime;
    let e = this.engines.get(id);
    // a new map's vehicles take the last one's numbers: the voice under this one may be another kind's, with other parts
    // (a jeep heard through a helicopter's threw every frame, and never fell silent long enough to be given up)
    if (e && e.type !== type) {
      e.out.gain.cancelScheduledValues(t); e.out.gain.setTargetAtTime(0, t, 0.04);
      for (const s of e.sources) { try { s.stop(t + 0.25); } catch { /* already stopped */ } }
      const out = e.out; e.sources[0].onended = () => out.disconnect();
      this.engines.delete(id); e = null;
    }
    if (!e) {
      if (this.engines.size >= 8 || (!this._warmed && !this.offline)) return;   // (its buffers not made yet: _warmBuffers)
      e = type === 2 || type === 7 ? this._makeHeli(type === 7) : this._makeEngine(type);   // (7: the HC-40's two rotors)
      e.type = type; e.rpm = type === 2 || type === 7 ? 0 : Audio.ENGINE[type].idle; e.gear = 0; e.load = 0; e.last = t; e.shiftT = 0; e.boost = 0; e.prevLoad = 0; e.slew = 0; e.slewWas = 0;
      this.engines.set(id, e);
    }
    e.frame = frame;
    const pan = e.pan;
    if (pan.positionX) { pan.positionX.setTargetAtTime(pos[0], t, 0.05); pan.positionY.setTargetAtTime(pos[1], t, 0.05); pan.positionZ.setTargetAtTime(pos[2], t, 0.05); }
    else pan.setPosition(pos[0], pos[1], pos[2]);
    const dt = Math.min(0.1, Math.max(0, t - e.last)); e.last = t;
    if (type === 2 || type === 7) return this._updateHeli(e, throttle, rotor, t);
    const D = Audio.ENGINE[type];
    const thr = Math.abs(throttle), v = Math.abs(speed);
    e.load += (thr - e.load) * Math.min(1, dt * (thr > e.load ? 6 : 3));
    // gearbox with hysteresis; a short throttle lift while shifting
    const G = D.gears;
    const gear0 = e.gear;
    if (throttle < -0.1) e.gear = 0;   // reverse uses first-gear ratio, and doesn't shift (it had shifted up and been put back
                                        // every frame past first gear's speed: a clunk every other frame, a buzz, and the load cut)
    else if (e.gear < G.length - 1 && v > G[e.gear] * 0.94) { e.gear++; e.shiftT = 0.22; }
    else if (e.gear > 0 && v < G[e.gear - 1] * 0.62) { e.gear--; e.shiftT = 0.15; }
    if (e.gear !== gear0) this._noise(e.out, t, 0.07, { type: 'bandpass', freq: 260, q: 1, gain: 0.5, decay: 0.07 });   // the box clunks into gear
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
    e.pre.gain.setTargetAtTime(1.0 + L * D.drive, t, 0.05);
    e.intakeF.frequency.setTargetAtTime(500 + fire * 3, t, 0.05);
    e.intake.gain.setTargetAtTime(0.003 + L * 0.04 * (0.3 + rpmN), t, 0.08);
    e.road.gain.setTargetAtTime(Math.min(1, v / 18) * (type === 1 ? 0.35 : type === 4 ? 0.6 : 0.2), t, 0.15);
    e.roadF.frequency.setTargetAtTime(type === 4 ? 420 + v * 40 : 160 + v * 12, t, 0.2);   // (a boat: the hull hissing through the water)
    if (e.clank) {
      e.clank.playbackRate.setTargetAtTime(Math.max(0.05, v * 2.2 / e.clankF0), t, 0.05);
      // the recorded tracks (tank_tracks: links, pins and sprocket, recorded near walking pace) over the synthesised knock,
      // which drops back under them
      const rec = this._engineLoop(e, 'tank_tracks', Math.min(1, v / 2.5) * 1.3, 0.55 + Math.min(1, v / 8) * 0.6, t);
      e.clankG.gain.setTargetAtTime(Math.min(1, v / 2.5) * 0.8 * (rec ? 0.35 : 1), t, 0.1);   // (the knock buffer is quieter than the old pinged one)
    }
    // exhaust rasp: the same pulses, but only their hard edges, opening up under load
    e.rasp.playbackRate.setTargetAtTime(fire / e.F0, t, 0.03);
    e.raspG.gain.setTargetAtTime((0.3 + 0.7 * L) * (0.45 + 0.55 * rpmN) * D.rasp[1], t, 0.06);   // a diesel clatters even at idle
    e.growlG.gain.setTargetAtTime(D.growl[1] * (0.5 + 0.5 * L), t, 0.06);
    // turbocharger: spools up behind the throttle, sighs off when it is lifted (the jeep's dumps audibly)
    e.boost += ((L * (0.35 + 0.65 * rpmN)) - e.boost) * Math.min(1, dt * (L > e.boost ? 1.6 : 3.5));
    const tf = D.turbo[0] + (D.turbo[1] - D.turbo[0]) * e.boost;
    e.turbo.frequency.setTargetAtTime(tf, t, 0.08); e.turboF.frequency.setTargetAtTime(tf * 1.02, t, 0.08);
    e.turboG.gain.setTargetAtTime(e.boost * e.boost * D.turbo[2], t, 0.1);
    if (type === 1 && e.prevLoad > 0.6 && L < e.prevLoad - 0.012 && e.boost > 0.45 && t - (e.lastDump || 0) > 1.2) {
      e.lastDump = t;
      this._noise(e.out, t, 0.3, { type: 'bandpass', freq: 3400, q: 1.2, sweepTo: 1500, gain: 0.16 * e.boost, attack: 0.01, decay: 0.3 });
    }
    e.prevLoad = L;
    if (e.squealG) {
      // tracks: pins squeal as the links work, more in a turn (heard through the throttle fighting the speed)
      e.squealG.gain.setTargetAtTime(Math.min(1, v / 3) * (0.08 + 0.11 * Math.min(1, Math.abs(L - Math.min(1, v / 9)))), t, 0.2);
      e.squeal.playbackRate.setTargetAtTime(0.75 + Math.min(1, v / 11) * 0.5, t, 0.2);
      // turret traverse: an electric whine that rises with the slew rate, a clunk as the drive stops
      let dA = aux - (e.auxPrev ?? aux); e.auxPrev = aux;
      dA = Math.atan2(Math.sin(dA), Math.cos(dA));
      const rate = dt > 0 ? Math.abs(dA) / dt : 0;
      e.slew += (Math.min(1, rate / 0.5) - e.slew) * Math.min(1, dt * 8);
      e.trav.frequency.setTargetAtTime(170 + e.slew * 190, t, 0.05);
      e.travG.gain.setTargetAtTime(e.slew > 0.03 ? 0.012 + e.slew * 0.035 : 0, t, 0.06);
      if (e.slewWas > 0.25 && e.slew < 0.06) this._metal(e.out, t, [220, 370], 0.12, 0.08);
      e.slewWas = e.slewWas > 0.25 && e.slew >= 0.06 ? e.slewWas : e.slew;
    }
    if (e.gw) {
      // boat: the gear whine at the pinion's mesh rate (14 teeth a crank turn), the bubbling is loudest idling and off the plane, and the
      // hull slaps the swell more often and harder the faster it goes
      const gf = fire / D.pulsesPerRev * 14;
      e.gw.frequency.setTargetAtTime(gf, t, 0.03); e.gwF.frequency.setTargetAtTime(gf * 1.5, t, 0.05);
      e.gearG.gain.setTargetAtTime((0.004 + 0.022 * L) * (0.3 + 0.7 * rpmN), t, 0.08);
      e.bubG.gain.setTargetAtTime(0.5 * Math.max(0, 1 - v / 10) * (0.6 + 0.4 * L), t, 0.15);
      // the recorded hull (boat_hull: water rushing past, slaps and spray, planing): in with speed
      this._engineLoop(e, 'boat_hull', Math.min(1, Math.max(0, v - 1.5) / 12) * 3, 0.8 + Math.min(1, v / 24) * 0.4, t);
      e.bub.playbackRate.setTargetAtTime(0.8 + 0.6 * rpmN, t, 0.1);
      if (v > 3 && t >= e.slapAt) {
        const k = Math.min(1, v / 20);
        e.slapAt = t + (0.9 - 0.55 * k) * (0.6 + Math.random() * 0.8);
        this._noise(e.out, t, 0.12, { type: 'lowpass', freq: 260 + 200 * k, gain: (0.25 + 0.5 * k) * (0.6 + Math.random() * 0.4), attack: 0.004, decay: 0.12, buffer: this.brown });
        this._noise(e.out, t + 0.01, 0.18, { type: 'bandpass', freq: 1800, q: 0.6, gain: 0.08 * k, attack: 0.01, decay: 0.18 });   // spray off the chine
      }
    }
    if (e.whine) {
      // jeep: transfer-case whine with road speed, stones thrown up off the dirt
      e.whine.frequency.setTargetAtTime(280 + v * 42, t, 0.08);
      e.whineG.gain.setTargetAtTime(Math.min(1, v / 9) * (0.006 + 0.01 * L), t, 0.1);
      e.gravelG.gain.setTargetAtTime(Math.min(1, v / 14) * 0.16, t, 0.2);
      e.gravel.playbackRate.setTargetAtTime(0.6 + Math.min(1, v / 20) * 0.9, t, 0.2);
    }
    e.out.gain.setTargetAtTime(D.gain * (0.45 + 0.35 * L + 0.2 * rpmN), t, 0.1);
  }
  _makeEngine(type) {
    const ctx = this.ctx, D = Audio.ENGINE[type];
    const { out, pan } = this._voiceOut(type === 0 ? 8 : 6);
    const kind = type === 0 ? 'tank' : type === 4 ? 'boat' : 'jeep';
    const { buf, F0 } = this._pulseBuffer(kind);
    // exhaust: pulses -> drive -> muffler lowpass -> body resonance
    const pre = ctx.createGain(); pre.gain.value = 1;
    const shaper = ctx.createWaveShaper(); shaper.curve = this._driveCurve(2.5); shaper.oversample = '2x';
    const muffler = ctx.createBiquadFilter(); muffler.type = 'lowpass'; muffler.Q.value = 0.9;
    // (the firing rate itself is 30-60 Hz: left alone it is nearly all sub-bass, which small speakers cannot play
    // and which used up the whole mix's headroom. Cut it steeply and let the harmonics carry the engine.)
    const body = ctx.createBiquadFilter(); body.type = 'peaking'; body.frequency.value = D.body; body.Q.value = 1.2; body.gain.value = 1;
    const shelf = ctx.createBiquadFilter(); shelf.type = 'lowshelf'; shelf.frequency.value = D.shelf; shelf.gain.value = 0;
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = D.cut; hp.Q.value = 0.7;
    const hp2 = ctx.createBiquadFilter(); hp2.type = 'highpass'; hp2.frequency.value = D.cut; hp2.Q.value = 0.7;
    const mainG = ctx.createGain(); mainG.gain.value = 0.22;   // the fundamental, kept under the growl and clatter
    pre.connect(shaper).connect(muffler).connect(body).connect(shelf).connect(hp).connect(hp2).connect(mainG).connect(out);
    const src = this._loop(buf, pre);
    // growl: the driven pulses again through a low-mid band - the part of the engine a small speaker can play
    const growlBp = ctx.createBiquadFilter(); growlBp.type = 'bandpass'; growlBp.frequency.value = D.growl[0]; growlBp.Q.value = 0.9;
    const growlG = ctx.createGain(); growlG.gain.value = D.growl[1] * 0.5;
    const growlHp = ctx.createBiquadFilter(); growlHp.type = 'highpass'; growlHp.frequency.value = D.growl[0] * 0.8; growlHp.Q.value = 0.7;   // keep the fundamental out of it
    const growlHp2 = ctx.createBiquadFilter(); growlHp2.type = 'highpass'; growlHp2.frequency.value = D.growl[0] * 0.8; growlHp2.Q.value = 0.7;
    shaper.connect(growlHp).connect(growlHp2).connect(growlBp).connect(growlG).connect(out);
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
    // rasp: the pulse train's edges through a hard clipper and a narrow band
    const raspHp = ctx.createBiquadFilter(); raspHp.type = 'highpass'; raspHp.frequency.value = 500;
    const raspSh = ctx.createWaveShaper(); raspSh.curve = this._driveCurve(5);
    const raspBp = ctx.createBiquadFilter(); raspBp.type = 'bandpass'; raspBp.frequency.value = D.rasp[0]; raspBp.Q.value = 0.7;
    const raspG = ctx.createGain(); raspG.gain.value = 0;
    raspHp.connect(raspSh).connect(raspBp).connect(raspG).connect(out);
    const rasp = this._loop(buf, raspHp);
    // turbo: a thin whistle (tone + a sliver of noise at the same pitch)
    const turbo = ctx.createOscillator(); turbo.type = 'sine'; turbo.frequency.value = D.turbo[0];
    const turboF = ctx.createBiquadFilter(); turboF.type = 'bandpass'; turboF.frequency.value = D.turbo[0]; turboF.Q.value = 9;
    const turboN = ctx.createGain(); turboN.gain.value = 6;
    const turboG = ctx.createGain(); turboG.gain.value = 0;
    turbo.connect(turboG); turboF.connect(turboN).connect(turboG); turboG.connect(out); turbo.start();
    const tn = this._loop(this.noise, turboF);
    const e = { out, pan, src, sub, F0, pre, muffler, intakeF, intake, roadF, road, rasp, raspG, growlG, turbo, turboF, turboG, sources: [src, sub, ns, rs, rasp, tn, turbo] };
    if (type === 1) {
      const whine = ctx.createOscillator(); whine.type = 'triangle'; whine.frequency.value = 300;
      const whineG = ctx.createGain(); whineG.gain.value = 0;
      whine.connect(whineG).connect(out); whine.start();
      const gHp = ctx.createBiquadFilter(); gHp.type = 'highpass'; gHp.frequency.value = 1400;
      const gravelG = ctx.createGain(); gravelG.gain.value = 0;
      gHp.connect(gravelG).connect(out);
      const gravel = this._loop(this._gravelBuffer(), gHp);
      Object.assign(e, { whine, whineG, gravel, gravelG }); e.sources.push(whine, gravel);
    }
    if (type === 4) {
      // the lower unit's gears: a nasal whine at a fixed ratio to the crank, through a narrow band
      const gw = ctx.createOscillator(); gw.type = 'sawtooth'; gw.frequency.value = 400;
      const gwF = ctx.createBiquadFilter(); gwF.type = 'bandpass'; gwF.frequency.value = 900; gwF.Q.value = 4;
      const gearG = ctx.createGain(); gearG.gain.value = 0;
      gw.connect(gwF).connect(gearG).connect(out); gw.start();
      // the exhaust bubbling out under water
      const bubF = ctx.createBiquadFilter(); bubF.type = 'lowpass'; bubF.frequency.value = 520; bubF.Q.value = 0.7;
      const bubG = ctx.createGain(); bubG.gain.value = 0;
      bubF.connect(bubG).connect(out);
      const bub = this._loop(this._gurgleBuffer(), bubF);
      Object.assign(e, { gw, gwF, gearG, bub, bubG, slapAt: 0 }); e.sources.push(gw, bub);
    }
    if (type === 0) {
      const sqF = ctx.createBiquadFilter(); sqF.type = 'bandpass'; sqF.frequency.value = 2300; sqF.Q.value = 0.6;
      const squealG = ctx.createGain(); squealG.gain.value = 0;
      sqF.connect(squealG).connect(out);
      const squeal = this._loop(this._squealBuffer(), sqF);
      const trav = ctx.createOscillator(); trav.type = 'sawtooth'; trav.frequency.value = 170;
      const travF = ctx.createBiquadFilter(); travF.type = 'bandpass'; travF.frequency.value = 950; travF.Q.value = 3;
      const travG = ctx.createGain(); travG.gain.value = 0;
      trav.connect(travF).connect(travG).connect(out); trav.start();
      Object.assign(e, { squeal, squealG, trav, travG }); e.sources.push(squeal, trav);
      const ck = this._clankBuffer();
      const clankG = ctx.createGain(); clankG.gain.value = 0;
      const cf = ctx.createBiquadFilter(); cf.type = 'highpass'; cf.frequency.value = 400;
      cf.connect(clankG).connect(out);
      e.clank = this._loop(ck.buf, cf); e.clankF0 = ck.F0; e.clankG = clankG; e.sources.push(e.clank);
    }
    return e;
  }
  // tandem: the HC-40 - two big three-bladed rotors turning slower, so a deeper, heavier chop, the second rotor's beat
  // a hair off the first's so the two drift in and out of step (the tandem's "whup-whup"); no tail rotor
  _makeHeli(tandem = false) {
    const ctx = this.ctx;
    const { out, pan } = this._voiceOut(tandem ? 16 : 12);
    const { buf, F0 } = this._slapBuffer();
    const slapF = ctx.createBiquadFilter(); slapF.type = 'lowpass'; slapF.frequency.value = 900;
    const slapG = ctx.createGain(); slapG.gain.value = 0;
    slapF.connect(slapG).connect(out);
    const src = this._loop(buf, slapF);
    const src2 = tandem ? this._loop(buf, slapF) : null;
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
    return { out, pan, src, src2, tandem, F0, slapG, slapF, tur, tur2, turG, hissG, tail, tailG, sources: [src, hs, tur, tur2, tail, ...(src2 ? [src2] : [])] };
  }
  _updateHeli(e, throttle, rotor, t) {
    const spin = Math.max(0, rotor) / 30;                     // 0..1 of full rotor speed
    const T = e.tandem, bladePass = rotor / (Math.PI * 2) * (T ? 2.2 : 4);   // 4 blades; the tandem's three, turning ~3/4 as fast
    e.src.playbackRate.setTargetAtTime(Math.max(0.02, bladePass / e.F0), t, 0.08);
    if (e.src2) e.src2.playbackRate.setTargetAtTime(Math.max(0.02, bladePass * 1.018 / e.F0), t, 0.08);   // (the rear rotor, a hair off: they beat)
    // the recorded blades (heli_blades: their slap and chop at a hover, played faster and slower with the rotor) over the
    // synthesised slap, which drops back under them
    const rec = this._engineLoop(e, 'heli_blades', spin * spin * (1.2 + Math.max(0, throttle) * 0.6) * (T ? 0.8 : 1), Math.max(0.2, spin) * (T ? 0.62 : 1), t);
    e.slapG.gain.setTargetAtTime(spin * spin * (0.7 + throttle * 0.5) * (rec ? 0.45 : 1) * (T ? 1.1 : 1), t, 0.1);
    e.slapF.frequency.setTargetAtTime((T ? 380 + spin * 620 : 500 + spin * 900) + throttle * 600, t, 0.1);
    e.tur.frequency.setTargetAtTime(250 + spin * 1500, t, 0.3);
    e.tur2.frequency.setTargetAtTime(380 + spin * 2400, t, 0.3);
    e.turG.gain.setTargetAtTime(0.02 + spin * 0.03, t, 0.3);
    e.hissG.gain.setTargetAtTime(spin * 0.12, t, 0.3);
    e.tail.frequency.setTargetAtTime(Math.max(5, bladePass * 4.5), t, 0.1);
    e.tailG.gain.setTargetAtTime(T ? 0 : spin * 0.1, t, 0.2);
    e.out.gain.setTargetAtTime(Math.min(1, 0.15 + spin) * 1.1, t, 0.2);
  }
  // a recorded loop playing inside an engine's voice (the manifest's loop sounds: tank_tracks, heli_blades, boat_hull):
  // made the first time it's wanted and the file is there, then held at this gain and playback rate; stopped with the
  // voice (e.sources). false while there's no file (the synth alone carries the sound)
  _engineLoop(e, id, gain, rate, t) {
    let L = e.loops?.[id];
    if (!L) {
      if (!this._hasSample(id)) return false;
      const g = this.ctx.createGain(); g.gain.value = 0; g.connect(e.out);
      const src = this.samples.play(this.ctx, g, t, id, { loop: true, rate });
      if (!src) { g.disconnect(); return false; }
      e.sources.push(src);
      L = (e.loops ||= {})[id] = { g, src };
    }
    L.g.gain.setTargetAtTime(gain, t, 0.12);
    L.src.playbackRate.setTargetAtTime(rate, t, 0.1);
    return true;
  }
  // The transport plane of a round start's pass (main.js drawPlanes): four turboprops heard from far off. Each propeller's
  // blade-pass tone (~68 Hz and its harmonics) a little off the others, so they beat - the drone throbs - over a broad
  // roar and a faint turbine whine; the air takes the top off with distance, and `doppler` (the speed toward us over
  // sound's) bends every pitch. id: the side's; called every frame it's in the air, pruned with the engines
  plane(id, pos, doppler, dist, frame, level = 1.1) {   // (level: the airship's quieter engines, main.js drawAirship)
    if (!this._live() || !this.brown) return;
    const ctx = this.ctx, t = ctx.currentTime;
    this.planes ||= new Map();
    let e = this.planes.get(id);
    if (!e) {
      const { out, pan } = this._voiceOut(70);
      const air = ctx.createBiquadFilter(); air.type = 'lowpass'; air.frequency.value = 4000; air.Q.value = 0.5;
      air.connect(out);
      const props = [], sources = [];
      const pf = ctx.createBiquadFilter(); pf.type = 'lowpass'; pf.frequency.value = 520; pf.Q.value = 0.9;
      const pg = ctx.createGain(); pg.gain.value = 0.22; pf.connect(pg).connect(air);
      for (const det of [0, 0.011, -0.008, 0.019]) {   // (each propeller a hair off the others: they beat)
        const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 68; o.connect(pf); o.start(); props.push({ o, det }); sources.push(o);
      }
      const hum = ctx.createOscillator(); hum.type = 'sine'; hum.frequency.value = 136;
      const humG = ctx.createGain(); humG.gain.value = 0.12; hum.connect(humG).connect(air); hum.start(); sources.push(hum);
      const roarF = ctx.createBiquadFilter(); roarF.type = 'bandpass'; roarF.frequency.value = 240; roarF.Q.value = 0.6;
      const roarG = ctx.createGain(); roarG.gain.value = 0.9; roarF.connect(roarG).connect(air);
      sources.push(this._loop(this.brown, roarF));
      const whine = ctx.createOscillator(); whine.type = 'triangle'; whine.frequency.value = 1900;
      const whineG = ctx.createGain(); whineG.gain.value = 0.006; whine.connect(whineG).connect(air); whine.start(); sources.push(whine);
      e = { out, pan, air, props, hum, roarF, whine, sources };
      this.planes.set(id, e);
    }
    e.frame = frame;
    const pan = e.pan;
    if (pan.positionX) { pan.positionX.setTargetAtTime(pos[0], t, 0.05); pan.positionY.setTargetAtTime(pos[1], t, 0.05); pan.positionZ.setTargetAtTime(pos[2], t, 0.05); }
    else pan.setPosition(pos[0], pos[1], pos[2]);
    const k = doppler;
    for (const p of e.props) p.o.frequency.setTargetAtTime(68 * (1 + p.det) * k, t, 0.05);
    e.hum.frequency.setTargetAtTime(136 * k, t, 0.05);
    e.whine.frequency.setTargetAtTime(1900 * k, t, 0.05);
    e.roarF.frequency.setTargetAtTime(240 * k, t, 0.1);
    e.air.frequency.setTargetAtTime(Math.max(350, 6000 * Math.exp(-dist / 350)), t, 0.1);   // the air dulls it far off
    e.out.gain.setTargetAtTime(level, t, 0.3);
  }
  // the air war's fighters going over (main.js drawAirWar): a jet's roar - the low rumble, the tearing edge over it, a
  // turbine's whine - shifted by its approach (doppler), its top taken off by the distance. Called every frame a pair is
  // near, pruned with the engines
  jetRoar(id, pos, doppler, dist, frame) {
    if (!this._live() || !this.brown) return;
    const ctx = this.ctx, t = ctx.currentTime;
    this.planes ||= new Map();
    let e = this.planes.get(id);
    if (!e) {
      const { out, pan } = this._voiceOut(90);
      const air = ctx.createBiquadFilter(); air.type = 'lowpass'; air.frequency.value = 5000; air.Q.value = 0.5; air.connect(out);
      const lowF = ctx.createBiquadFilter(); lowF.type = 'bandpass'; lowF.frequency.value = 280; lowF.Q.value = 0.5;
      const lowG = ctx.createGain(); lowG.gain.value = 1.1; lowF.connect(lowG).connect(air);
      const tearF = ctx.createBiquadFilter(); tearF.type = 'bandpass'; tearF.frequency.value = 1500; tearF.Q.value = 0.6;
      const tearG = ctx.createGain(); tearG.gain.value = 0.35; tearF.connect(tearG).connect(air);
      const whine = ctx.createOscillator(); whine.type = 'triangle'; whine.frequency.value = 2600;
      const whineG = ctx.createGain(); whineG.gain.value = 0.012; whine.connect(whineG).connect(air); whine.start();
      e = { out, pan, air, lowF, tearF, whine, sources: [this._loop(this.brown, lowF), this._loop(this.noise, tearF), whine] };
      this.planes.set(id, e);
    }
    e.frame = frame;
    const pan = e.pan;
    if (pan.positionX) { pan.positionX.setTargetAtTime(pos[0], t, 0.05); pan.positionY.setTargetAtTime(pos[1], t, 0.05); pan.positionZ.setTargetAtTime(pos[2], t, 0.05); }
    else pan.setPosition(pos[0], pos[1], pos[2]);
    e.lowF.frequency.setTargetAtTime(280 * doppler, t, 0.08);
    e.tearF.frequency.setTargetAtTime(1500 * doppler, t, 0.08);
    e.whine.frequency.setTargetAtTime(2600 * doppler, t, 0.08);
    e.air.frequency.setTargetAtTime(Math.max(300, 7000 * Math.exp(-dist / 500)), t, 0.1);
    e.out.gain.setTargetAtTime(1.6, t, 0.3);
  }
  // the alpine dam's spillway (main.js drawDam): water pouring down its chute and crashing at its foot - a steady
  // roar, heard far up the valley, its top taken off by the distance. Called every frame it's drawn, pruned with the engines
  spillway(pos, dist, frame, key = 'dam') {   // (key: its voice's own - the alpine summer maps' waterfall roars beside the dam)
    if (!this._live() || !this.brown) return;
    const ctx = this.ctx, t = ctx.currentTime;
    this.planes ||= new Map();
    let e = this.planes.get(key);
    if (!e) {
      const { out, pan } = this._voiceOut(40);
      const air = ctx.createBiquadFilter(); air.type = 'lowpass'; air.frequency.value = 3000; air.connect(out);
      const lowF = ctx.createBiquadFilter(); lowF.type = 'lowpass'; lowF.frequency.value = 420;
      const lowG = ctx.createGain(); lowG.gain.value = 1.0; lowF.connect(lowG).connect(air);
      const hissF = ctx.createBiquadFilter(); hissF.type = 'bandpass'; hissF.frequency.value = 1500; hissF.Q.value = 0.5;
      const hissG = ctx.createGain(); hissG.gain.value = 0.25; hissF.connect(hissG).connect(air);
      e = { out, pan, air, sources: [this._loop(this.brown, lowF), this._loop(this.noise, hissF)] };
      this.planes.set(key, e);
    }
    e.frame = frame;
    const pan = e.pan;
    if (pan.positionX) { pan.positionX.setTargetAtTime(pos[0], t, 0.2); pan.positionY.setTargetAtTime(pos[1], t, 0.2); pan.positionZ.setTargetAtTime(pos[2], t, 0.2); }
    else pan.setPosition(pos[0], pos[1], pos[2]);
    e.air.frequency.setTargetAtTime(Math.max(300, 6000 * Math.exp(-dist / 300)), t, 0.3);
    e.out.gain.setTargetAtTime(0.9, t, 0.5);
  }
  // an avalanche past the skirt (main.js drawAvalanche): the deep roar of the snow pouring down and a hiss of powder
  // over it, k: how hard it's running (0..1); kept to something over ~250 Hz at a distance, so a laptop's speakers carry
  // it. Called every frame it runs, pruned with the engines
  avalanche(pos, dist, frame, k) {
    if (!this._live() || !this.brown) return;
    const ctx = this.ctx, t = ctx.currentTime;
    this.planes ||= new Map();
    let e = this.planes.get('avalanche');
    if (!e) {
      const { out, pan } = this._voiceOut(90);
      const air = ctx.createBiquadFilter(); air.type = 'lowpass'; air.frequency.value = 3000; air.connect(out);
      const lowF = ctx.createBiquadFilter(); lowF.type = 'lowpass'; lowF.frequency.value = 260;
      const lowG = ctx.createGain(); lowG.gain.value = 1.3; lowF.connect(lowG).connect(air);
      const midF = ctx.createBiquadFilter(); midF.type = 'bandpass'; midF.frequency.value = 520; midF.Q.value = 0.6;
      const midG = ctx.createGain(); midG.gain.value = 0.7; midF.connect(midG).connect(air);
      const hissF = ctx.createBiquadFilter(); hissF.type = 'bandpass'; hissF.frequency.value = 1800; hissF.Q.value = 0.5;
      const hissG = ctx.createGain(); hissG.gain.value = 0.18; hissF.connect(hissG).connect(air);
      e = { out, pan, air, sources: [this._loop(this.brown, lowF), this._loop(this.brown, midF), this._loop(this.noise, hissF)] };
      e.out.gain.value = 0;
      this.planes.set('avalanche', e);
    }
    e.frame = frame;
    const pan = e.pan;
    if (pan.positionX) { pan.positionX.setTargetAtTime(pos[0], t, 0.3); pan.positionY.setTargetAtTime(pos[1], t, 0.3); pan.positionZ.setTargetAtTime(pos[2], t, 0.3); }
    else pan.setPosition(pos[0], pos[1], pos[2]);
    e.air.frequency.setTargetAtTime(Math.max(750, 5000 * Math.exp(-dist / 900)), t, 0.3);
    e.out.gain.setTargetAtTime(2.2 * k, t, 0.8);
  }
  // the freight train on the viaduct past the skirt (main.js drawRailway): wheels drumming on the rail joints, the diesel's
  // low thrum, its top taken off by the distance. Called every frame the train's near, pruned with the engines.
  // key: a voice of its own (the armoured train's locomotive: 'atrain' + its id); run: { speed m/s, brake 0..1 } - the
  // joints' beat and the diesel following the speed, a squeal of brakes as it comes to a stop
  train(pos, dist, frame, key = 'train', run = null) {
    if (!this._live() || !this.brown) return;
    const ctx = this.ctx, t = ctx.currentTime;
    this.planes ||= new Map();
    let e = this.planes.get(key);
    if (!e) {
      const { out, pan } = this._voiceOut(60);
      const air = ctx.createBiquadFilter(); air.type = 'lowpass'; air.frequency.value = 2500; air.connect(out);
      const lowF = ctx.createBiquadFilter(); lowF.type = 'lowpass'; lowF.frequency.value = 180;
      const lowG = ctx.createGain(); lowG.gain.value = 0.9; lowF.connect(lowG).connect(air);
      const clackF = ctx.createBiquadFilter(); clackF.type = 'bandpass'; clackF.frequency.value = 700; clackF.Q.value = 0.8;
      const clackG = ctx.createGain(); clackG.gain.value = 0.0; clackF.connect(clackG).connect(air);
      const lfo = ctx.createOscillator(); lfo.type = 'square'; lfo.frequency.value = 1.6;   // (the wheels over the joints)
      const lfoG = ctx.createGain(); lfoG.gain.value = 0.22; lfo.connect(lfoG).connect(clackG.gain); lfo.start();
      const eng = ctx.createOscillator(); eng.type = 'sawtooth'; eng.frequency.value = 46;
      const engF = ctx.createBiquadFilter(); engF.type = 'lowpass'; engF.frequency.value = 160;
      const engG = ctx.createGain(); engG.gain.value = 0.18; eng.connect(engF).connect(engG).connect(air); eng.start();
      const sqF = ctx.createBiquadFilter(); sqF.type = 'bandpass'; sqF.frequency.value = 3100; sqF.Q.value = 14;   // (brakes on the wheels)
      const sqG = ctx.createGain(); sqG.gain.value = 0; sqF.connect(sqG).connect(air);
      e = { out, pan, air, lfo, lfoG, eng, engG, clackG, sqG, sources: [this._loop(this.brown, lowF), this._loop(this.noise, clackF), this._loop(this.noise, sqF), lfo, eng] };
      this.planes.set(key, e);
    }
    if (run) {   // (the armoured train's: under way or standing)
      const k = Math.min(1, run.speed / 7);
      e.lfo.frequency.setTargetAtTime(Math.max(0.3, run.speed / 4.5), t, 0.3);
      e.lfoG.gain.setTargetAtTime(0.25 * k, t, 0.3);
      e.eng.frequency.setTargetAtTime(38 + 16 * k, t, 0.6);
      e.engG.gain.setTargetAtTime(0.14 + 0.12 * k, t, 0.5);
      e.sqG.gain.setTargetAtTime(2 * (run.brake || 0), t, 0.15);   // (a narrow band of noise: it needs the gain to be heard)
    }
    e.frame = frame;
    const pan = e.pan;
    if (pan.positionX) { pan.positionX.setTargetAtTime(pos[0], t, 0.2); pan.positionY.setTargetAtTime(pos[1], t, 0.2); pan.positionZ.setTargetAtTime(pos[2], t, 0.2); }
    else pan.setPosition(pos[0], pos[1], pos[2]);
    e.air.frequency.setTargetAtTime(Math.max(250, 5000 * Math.exp(-dist / 300)), t, 0.3);
    e.out.gain.setTargetAtTime(0.8, t, 0.5);
  }
  // a jet going off a carrier's catapult at full afterburner, far off (main.js drawCarrier: played once the sound has
  // come that far): a tearing roar that swells and rolls away, its top taken off by the distance
  // the artillery duel's guns and bursts past the skirt (main.js drawArtillery): a boom from far off - played when its
  // sound arrives (the caller waits the distance's time) - its top taken off by the air between. kind: 'gun' (a sharp
  // report over the thump) or 'burst' (a deeper thud, the earth falling back)
  // the distant one-shots' budget (distantBoom, chatter, rocketRipple): a bucket of FAR_BOOMS.burst refilled at
  // FAR_BOOMS.perMin a minute - the war past the edge had sent 75-135 a minute, more at night, and masked the fight's
  // own explosions, which tell a player something; past the budget the farther ones are dropped first
  _farOk(dist, cost = 1) {
    const now = this.ctx.currentTime, B = FAR_BOOMS;
    this._farT ??= now; this._far = Math.min(B.burst, (this._far ?? B.burst) + (now - this._farT) * B.perMin / 60); this._farT = now;
    const need = cost * (dist > B.near ? 1 : 0.5);   // (a nearer one, past the skirt, takes half a token: it's what's seen)
    if (this._far < need) return false;
    this._far -= need; return true;
  }
  // A strike round's bomb falling (main.js, once a bomb as it's first seen near): the shriek of its fins, falling in pitch
  // as it comes down and swelling toward the end - dur s, its fall left - over a rush of air; heard within ~450 m
  bombWhistle(pos, dur) {
    const c = this._chain(pos, 0.8, 450, 0, false, 2);
    if (!c) return;
    const ctx = this.ctx, w = c.when, end = w + Math.max(0.6, dur);
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(1500, w); o.frequency.exponentialRampToValueAtTime(380, end);
    const v = ctx.createOscillator(); v.frequency.value = 7;   // (a little warble: the fins aren't steady)
    const vg = ctx.createGain(); vg.gain.value = 14; v.connect(vg).connect(o.frequency);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, w); g.gain.exponentialRampToValueAtTime(0.05, w + 0.3);
    g.gain.exponentialRampToValueAtTime(0.32, end - 0.05); g.gain.exponentialRampToValueAtTime(0.0001, end);
    o.connect(g).connect(c.out); o.start(w); o.stop(end + 0.05); v.start(w); v.stop(end + 0.05);
    this._noise(c.out, w, end - w, { type: 'bandpass', freq: 3200, sweepTo: 900, q: 1.4, gain: 0.12, attack: end - w - 0.1, decay: end - w });
  }
  // A strike round's bomb let go from the bay (main.js bombFirstSeen): the shackle's release - a dry steel clack, the
  // bay's skin ringing a little - and the rush of air as it drops away; heard from in the bomber and near it
  bombRelease(pos) {
    const c = this._chain(pos, 0.9, 160);
    if (!c) return;
    const o = c.out, t = c.when;
    this._noise(o, t, 0.03, { type: 'bandpass', freq: 2300, q: 1.6, gain: 1.4, attack: 0.001, decay: 0.03 });   // the clack
    this._metal(o, t + 0.004, [610, 1380, 2470], 0.18, 0.32);   // the bay ringing
    this._tone(o, t, 0.12, 140, 70, 0.5, 'triangle');   // its weight leaving the airframe
    this._noise(o, t + 0.05, 0.9, { type: 'bandpass', freq: 900, sweepTo: 300, q: 0.9, gain: 0.35, attack: 0.08, decay: 0.85 });   // the air
  }
  // A strike round's bomb going off (BOOM.BOMB): far heavier than a shell - a sharp crack over the range a laptop's
  // speakers play, a long rolling crump, the ground's thud and earth raining back - and heard across the map
  bombBlast(pos) {
    const c = this._chain(pos, 3.6, 1800, 0.8);
    if (!c) return;
    this._loud(3);
    const o = c.out, t = c.when;
    this._noise(o, t, 0.18, { type: 'bandpass', freq: 1400, q: 0.6, gain: 1.2, attack: 0.002, decay: 0.18 });   // the crack
    this._noise(o, t, 3.2, { type: 'lowpass', freq: 2600, sweepTo: 90, gain: 1.1, attack: 0.004, decay: 3.2 });
    this._noise(o, t + 0.02, 2.6, { type: 'bandpass', freq: 380, q: 0.7, gain: 0.9, attack: 0.01, decay: 2.6 });   // the crump
    this._noise(o, t, 2.4, { type: 'lowpass', freq: 300, gain: 1.2, attack: 0.012, decay: 2.4, buffer: this.brown });
    this._tone(o, t, 1.3, 55, 22, 1.2);   // the ground's thud
    this._noise(o, t + 0.5, 2.0, { type: 'bandpass', freq: 3800, q: 0.5, gain: 0.07, attack: 0.3, decay: 1.7 });   // earth raining back
  }
  // A strike round's air-raid siren (main.js: the defenders' radar picking up enemy bombers): a hand-cranked wail
  // rising, holding and falling twice over ~16 s - two detuned saws a fifth apart through a soft low-pass, off in the
  // distance (flat, with a good share of reverb), level its loudness
  airRaidSiren(level = 1) {
    const c = this._chain(null, 0.1 * level, 0, 0, true);
    if (!c) return;
    const ctx = this.ctx, w = c.when;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1600; lp.Q.value = 0.7;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, w);
    lp.connect(g).connect(c.out);
    for (const [k, det] of [[1, 0], [1.5, 6], [1, -5]]) {
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.detune.value = det;
      const f = o.frequency; f.setValueAtTime(140 * k, w);
      for (let n = 0, t = w; n < 2; n++, t += 8) {
        f.exponentialRampToValueAtTime(560 * k, t + 3.2); f.setValueAtTime(560 * k, t + 5); f.exponentialRampToValueAtTime(150 * k, t + 8);
      }
      const og = ctx.createGain(); og.gain.value = k > 1 ? 0.5 : 0.7;
      o.connect(og).connect(lp); o.start(w); o.stop(w + 16.2);
    }
    for (let n = 0, t = w; n < 2; n++, t += 8) {
      g.gain.exponentialRampToValueAtTime(1, t + 2.5); g.gain.setValueAtTime(1, t + 5); g.gain.exponentialRampToValueAtTime(n ? 0.0001 : 0.25, t + 8);
    }
  }
  distantBoom(pos, dist, kind = 'gun') {
    if (!this._live() || !this.brown || !this._farOk(dist)) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const { out, pan } = this._voiceOut(kind === 'flak' ? 150 : 250);   // (a gun's or a shell's: heavy, it carries further)
    if (pan.positionX) { pan.positionX.value = pos[0]; pan.positionY.value = pos[1]; pan.positionZ.value = pos[2]; } else pan.setPosition(pos[0], pos[1], pos[2]);
    // (the air takes the top off with distance; flak's sharp crack bursting high in the open keeps more of it - dulled as
    // hard as the guns' booms, it was all thump under 150 Hz, which a laptop's or phone's speakers can't play)
    const flak = kind === 'flak', air = ctx.createBiquadFilter(); air.type = 'lowpass';
    // (the guns' and bursts' too: dulled to 220 Hz by 1 km, a burst had been all thump, 3 dB over the wind on a laptop's
    // speakers at 1.2 km - a report and a crump in the middle of the range now carry them, 6-8 dB more over 250 Hz)
    air.frequency.value = flak ? Math.max(700, 4200 * Math.exp(-dist / 1000)) : Math.max(520, 4200 * Math.exp(-dist / 700)); air.connect(out);
    out.gain.value = kind === 'gun' ? 1.6 : flak ? 1.3 : 1.9;   // (flak: the air war's bursts, smaller and higher)
    // (the middle of the range kept ~5 dB under what the fight's own blasts have there: at the report's 2.0 and the
    // crump's 2.0 a burst 600 m off had been as loud over 250 Hz as a grenade at 100 m; the weight stays in the low end,
    // which reads as far off)
    if (kind === 'gun') {
      this._noise(air, t, 0.25, { type: 'bandpass', freq: 700, q: 0.7, gain: 0.55, attack: 0.002, decay: 0.25 });   // the report
      this._noise(air, t + 0.02, 0.6, { type: 'bandpass', freq: 380, q: 0.8, gain: 0.4, attack: 0.004, decay: 0.6 });   // its crump
    }
    if (kind === 'burst') {
      this._noise(air, t, 0.14, { type: 'bandpass', freq: 900, q: 0.8, gain: 0.3, attack: 0.002, decay: 0.14 });   // the shell's crack
      this._noise(air, t + 0.01, 0.8, { type: 'bandpass', freq: 420, q: 0.7, gain: 0.5, attack: 0.004, decay: 0.8 });   // the crump of it, earth thrown up
    }
    if (flak) { this._noise(air, t, 0.2, { type: 'bandpass', freq: 650, q: 0.9, gain: 1.6, attack: 0.002, decay: 0.2 }); this._noise(air, t, 0.5, { type: 'bandpass', freq: 380, q: 0.7, gain: 0.8, attack: 0.004, decay: 0.5 }); }   // its crack, and the crump after it
    this._noise(air, t, 1.6, { type: 'lowpass', freq: kind === 'gun' ? 200 : 180, gain: 1.0, attack: 0.01, decay: 1.6, buffer: this.brown });   // the thump
    this._tone(air, t, 0.8, kind === 'gun' ? 62 : kind === 'flak' ? 85 : 46, 24, 0.9);
    this._noise(air, t + 0.15, 3.2, { type: 'lowpass', freq: 320, sweepTo: 90, gain: 0.45, attack: 0.3, decay: 3.2, buffer: this.brown });   // the rumble rolling round the hills
    setTimeout(() => out.disconnect(), 4000);
  }
  // a burst of anti-aircraft fire behind the lines at night (main.js drawNightWar): rapid muffled pops, played when the
  // sound arrives, the air taking their top off
  chatter(pos, dist, n = 8, gap = 0.09) {
    if (!this._live() || !this.brown || !this._farOk(dist)) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const { out, pan } = this._voiceOut(120);
    if (pan.positionX) { pan.positionX.value = pos[0]; pan.positionY.value = pos[1]; pan.positionZ.value = pos[2]; } else pan.setPosition(pos[0], pos[1], pos[2]);
    const air = ctx.createBiquadFilter(); air.type = 'lowpass'; air.frequency.value = Math.max(750, 3800 * Math.exp(-dist / 900)); air.connect(out);
    out.gain.value = 2.2;
    for (let i = 0; i < n; i++) {   // (each pop's bark in the middle of the range, where any speaker plays it: at 1 km they had sat at the wind's level)
      this._noise(air, t + i * gap, 0.1, { type: 'bandpass', freq: 680, q: 1.0, gain: 1.5, attack: 0.002, decay: 0.1 });
      this._noise(air, t + i * gap, 0.35, { type: 'lowpass', freq: 200, gain: 0.6, attack: 0.004, decay: 0.35, buffer: this.brown });
    }
    setTimeout(() => out.disconnect(), (n * gap + 1.5) * 1000);
  }
  jetLaunch(pos, dist) {
    if (!this._live() || !this.brown) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const { out, pan } = this._voiceOut(120);
    if (pan.positionX) { pan.positionX.value = pos[0]; pan.positionY.value = pos[1]; pan.positionZ.value = pos[2]; } else pan.setPosition(pos[0], pos[1], pos[2]);
    const air = ctx.createBiquadFilter(); air.type = 'lowpass'; air.frequency.value = Math.max(300, 5000 * Math.exp(-dist / 400)); air.connect(out);
    out.gain.value = 1.4;
    this._noise(air, t, 7, { type: 'lowpass', freq: 380, q: 0.5, gain: 0.9, attack: 0.9, decay: 7, sweepTo: 160, buffer: this.brown });   // the rumble
    this._noise(air, t + 0.1, 5, { type: 'bandpass', freq: 1300, q: 0.6, gain: 0.22, attack: 0.5, decay: 5, sweepTo: 700 });            // the tearing edge
    setTimeout(() => out.disconnect(), 8500);
  }
  // a rocket in flight (main.js writeProjectiles, every frame it's drawn): its motor burning - a tearing hiss and a rough
  // roar under it, shifted by its approach (vel: m/s), the air dulling it far off - so one is heard leaving, crossing or
  // coming in. Stopped by pruneEngines a moment after its last frame; at most ROCKETS at once, none past 350 m
  rocketFlight(id, pos, vel, frame) {
    if (!this._live() || !this.brown) return;
    const ctx = this.ctx, t = ctx.currentTime, L = this.listener;
    const dx = pos[0] - L.x, dy = pos[1] - L.y, dz = pos[2] - L.z, d = Math.hypot(dx, dy, dz);
    this.rockets ||= new Map();
    let e = this.rockets.get(id);
    if (!e) {
      if (d > 350 || this.rockets.size >= ROCKETS) return;
      const { out, pan } = this._voiceOut(9);
      const air = ctx.createBiquadFilter(); air.type = 'lowpass'; air.Q.value = 0.5; air.connect(out);
      const hiss = ctx.createBiquadFilter(); hiss.type = 'bandpass'; hiss.Q.value = 0.45; hiss.connect(air);
      const roar = ctx.createBiquadFilter(); roar.type = 'bandpass'; roar.Q.value = 0.6;
      const roarG = ctx.createGain(); roarG.gain.value = 2.2; roar.connect(roarG).connect(air);
      e = { out, pan, air, hiss, roar, sources: [this._loop(this.noise, hiss), this._loop(this.brown, roar)], fresh: true };
      this.rockets.set(id, e);
    }
    e.frame = frame;
    const toward = d > 0.5 ? -(dx * vel[0] + dy * vel[1] + dz * vel[2]) / d : 0, k = 343 / (343 - Math.max(-200, Math.min(200, toward)));
    const set = (p, v, tau) => { if (e.fresh) p.setValueAtTime(v, t); else p.setTargetAtTime(v, t, tau); };
    const pan = e.pan;
    if (pan.positionX) { set(pan.positionX, pos[0], 0.02); set(pan.positionY, pos[1], 0.02); set(pan.positionZ, pos[2], 0.02); }
    else pan.setPosition(pos[0], pos[1], pos[2]);
    set(e.hiss.frequency, 1900 * k * k, 0.04); set(e.roar.frequency, 420 * k * k, 0.04);   // (squared: noise needs more shift than a tone to be heard falling)
    set(e.air.frequency, Math.max(900, 14000 * Math.exp(-d / 110)), 0.05);
    e.fresh = false;
    const g = e.out.gain;   // (and it fades by itself if the frames stop: a stalled or hidden page had left it hissing in the air)
    g.cancelScheduledValues(t); g.setTargetAtTime(0.5, t, 0.05); g.setTargetAtTime(0, t + 0.35, 0.05);
  }
  // the desert's rocket lifting off (main.js drawRocket): a long low rumble swelling as it climbs, the roar over it and the
  // crackle of the exhaust, all arriving as late as sound takes to cover the distance
  // a rocket-artillery rocket leaving its pod (main.js drawMlrs): the motor's roar tearing off, a thump under it - a
  // ripple of them one after another; played when the sound arrives (the caller waits), the air taking the top off but
  // keeping it over ~250 Hz so any speaker plays it
  rocketRipple(pos, dist) {
    if (!this._live() || !this.brown || !this._farOk(dist, 0.2)) return;   // (a salvo's twelve: a fifth each)
    const ctx = this.ctx, t = ctx.currentTime;
    const { out, pan } = this._voiceOut(150);
    if (pan.positionX) { pan.positionX.value = pos[0]; pan.positionY.value = pos[1]; pan.positionZ.value = pos[2]; } else pan.setPosition(pos[0], pos[1], pos[2]);
    const air = ctx.createBiquadFilter(); air.type = 'lowpass'; air.frequency.value = Math.max(800, 6000 * Math.exp(-dist / 900)); air.connect(out);
    out.gain.value = 1.8;
    this._noise(air, t, 1.4, { type: 'bandpass', freq: 1100, q: 0.7, gain: 1.2, attack: 0.02, decay: 1.4, sweepTo: 420 });   // the roar tearing away
    this._noise(air, t, 0.5, { type: 'lowpass', freq: 220, gain: 0.9, attack: 0.005, decay: 0.5, buffer: this.brown });     // the thump
    setTimeout(() => out.disconnect(), 2500);
  }
  rocketLaunch(pos, dist) {
    if (!this._live() || !this.brown) return;
    const ctx = this.ctx, t = ctx.currentTime + dist / 343, D = 30;
    const { out, pan } = this._voiceOut(300);
    if (pan.positionX) { pan.positionX.value = pos[0]; pan.positionY.value = pos[1]; pan.positionZ.value = pos[2]; } else pan.setPosition(pos[0], pos[1], pos[2]);
    const air = ctx.createBiquadFilter(); air.type = 'lowpass'; air.frequency.value = Math.max(400, 6000 * Math.exp(-dist / 500)); air.connect(out);
    out.gain.value = 1.6;
    this._noise(air, t, D, { type: 'lowpass', freq: 140, q: 0.6, gain: 1.4, attack: 2.5, decay: D, buffer: this.brown });            // the rumble
    this._noise(air, t + 0.3, D - 4, { type: 'bandpass', freq: 520, q: 0.5, gain: 0.45, attack: 2, decay: D - 6, sweepTo: 260 });    // the roar
    for (let i = 0; i < 90; i++) {                                                                                                  // the crackle
      const at = t + 1.5 + Math.pow(Math.random(), 1.3) * 20;
      this._noise(air, at, 0.05 + Math.random() * 0.08, { type: 'bandpass', freq: 900 + Math.random() * 1600, q: 1.2, gain: 0.25 + Math.random() * 0.35, attack: 0.003, decay: 0.08 });
    }
    setTimeout(() => out.disconnect(), (D + dist / 343 + 2) * 1000);
  }
  pruneEngines(frame) {
    if (this.rockets) for (const [id, e] of this.rockets) {
      if (e.frame === frame) continue;
      e.out.gain.cancelScheduledValues(this.ctx.currentTime); e.out.gain.setTargetAtTime(0, this.ctx.currentTime, 0.02);   // (it has gone off: the motor stops dead under the blast)
      if (frame - e.frame > 12) { for (const s of e.sources) { try { s.stop(); } catch { /* already stopped */ } } e.out.disconnect(); this.rockets.delete(id); }
    }
    if (this.planes) for (const [id, e] of this.planes) {
      if (e.frame === frame) continue;
      e.out.gain.setTargetAtTime(0, this.ctx.currentTime, 0.5);
      if (frame - e.frame > 90) { for (const s of e.sources) { try { s.stop(); } catch { /* already stopped */ } } e.out.disconnect(); this.planes.delete(id); }
    }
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
