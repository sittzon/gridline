// Server-authoritative environment: day/night cycle, wind with gusts, weather fronts, lightning.
// Every client renders from the same replicated state, so the battlefield looks identical for everyone.
import { clamp } from '../shared/math.js';
import { quantWet } from '../shared/protocol.js';

const MODES = {
  dynamic: null,
  clear: { rain: 0, cloud: 0.2 },
  overcast: { rain: 0, cloud: 0.85 },
  rain: { rain: 0.6, cloud: 0.95 },
  storm: { rain: 1, cloud: 1 },
};

export class Environment {
  constructor({ dayMinutes = 24, startHour = 15.5, weather = 'dynamic', rng = Math.random } = {}) {
    this.rng = rng;
    this.dayMinutes = Math.max(0, dayMinutes); // 0 = frozen time
    this.mode = MODES[weather] !== undefined ? weather : 'dynamic';
    this.state = { time: startHour % 24, windDir: rng() * Math.PI * 2, windSpeed: 4, rain: 0, cloud: 0.3, wet: 0 };
    this.target = { rain: 0, cloud: 0.3, wind: 4 };
    this.nextFront = 60 + rng() * 120;
    this.gust = 0; this.gustT = 0;
    this.nextLightning = 10;
    const fixed = MODES[this.mode];
    if (fixed) { Object.assign(this.target, fixed); this.state.rain = fixed.rain; this.state.cloud = fixed.cloud; this.state.wet = fixed.rain; }
  }

  // Returns a lightning strike {x, z} or null
  update(dt) {
    const s = this.state, t = this.target, rng = this.rng;
    if (this.dayMinutes > 0) s.time = (s.time + (dt * 24) / (this.dayMinutes * 60)) % 24;
    // weather fronts
    if (this.mode === 'dynamic' && (this.nextFront -= dt) <= 0) {
      const r = rng();
      if (r < 0.5) { t.rain = 0; t.cloud = 0.15 + rng() * 0.35; t.wind = 2 + rng() * 5; }
      else if (r < 0.7) { t.rain = 0; t.cloud = 0.75 + rng() * 0.2; t.wind = 5 + rng() * 5; }
      else if (r < 0.88) { t.rain = 0.45 + rng() * 0.25; t.cloud = 0.92; t.wind = 6 + rng() * 5; }
      else { t.rain = 1; t.cloud = 1; t.wind = 10 + rng() * 6; }
      this.nextFront = 150 + rng() * 210;
    }
    if (this.mode !== 'dynamic') t.wind = t.rain > 0.8 ? 13 : t.rain > 0 ? 8 : 4;
    s.cloud += clamp(t.cloud - s.cloud, -0.006 * dt, 0.006 * dt);
    // rain only starts once clouds have built up
    const rainCap = clamp((s.cloud - 0.7) / 0.2, 0, 1);
    s.rain += clamp(Math.min(t.rain, rainCap) - s.rain, -0.01 * dt, 0.008 * dt);
    s.wet = clamp(s.wet + (s.rain > 0.05 ? s.rain * 0.025 : -0.0035) * dt, 0, 1);
    // wind: slow veer + gusts
    s.windDir = (s.windDir + (rng() - 0.5) * 0.02 * dt + Math.PI * 2) % (Math.PI * 2);
    if ((this.gustT -= dt) <= 0) { this.gust = rng() * t.wind * 0.6; this.gustT = 2 + rng() * 6; }
    const want = t.wind + this.gust;
    s.windSpeed = clamp(s.windSpeed + (want - s.windSpeed) * (1 - Math.exp(-dt * 0.6)), 0, 25);
    // lightning in heavy rain
    if (s.rain > 0.75 && (this.nextLightning -= dt) <= 0) {
      this.nextLightning = 6 + rng() * 18;
      return { x: (rng() - 0.5) * 380, z: (rng() - 0.5) * 380, seed: Math.floor(rng() * 255) };
    }
    return null;
  }

  // physics-relevant values, quantized exactly as clients receive them
  physics() { return { wet: quantWet(this.state.wet) }; }
}
