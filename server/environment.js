// Server-authoritative environment: day/night cycle, wind with gusts, weather fronts, lightning.
// Every client renders from the same replicated state, so the battlefield looks identical for everyone.
import { clamp } from '../fieldkit/core/math.js';
import { quantWet } from '../shared/protocol.js';

const MODES = {
  dynamic: null,
  clear: { rain: 0, cloud: 0.2 },
  overcast: { rain: 0, cloud: 0.85 },
  rain: { rain: 0.6, cloud: 0.95 },
  storm: { rain: 1, cloud: 1 },
};

export const WEATHER_MODES = Object.keys(MODES);

// The sun moves slower round sunrise and sunset (06:00 and 18:00, where computeEnv puts it on the horizon): low, its
// shadows are long and sweep visibly across a big map's mountains. The clock runs at `SUN_EASE.slow` of the mean rate
// at the horizon, easing back over `SUN_EASE.width` hours either side, and the rest of the day runs a little faster
// to make up for it, so a whole day still takes `dayMinutes`.
export const SUN_EASE = { slow: 0.25, width: 1.75 };
function rawRate(h) {
  let b = 0;
  for (const c of [6, 18]) {
    const d = Math.abs(h - c);
    if (d < SUN_EASE.width) b = Math.max(b, Math.cos((d / SUN_EASE.width) * Math.PI / 2) ** 2);
  }
  return 1 - (1 - SUN_EASE.slow) * b;
}
const RATE_K = (() => {   // mean of 1 / rawRate over the day: the hours per second at rawRate 1 that keep the day's length
  let s = 0; const n = 2400;
  for (let i = 0; i < n; i++) s += 1 / rawRate(((i + 0.5) / n) * 24);
  return s / n;
})();
export const clockRate = (h) => RATE_K * rawRate(h % 24);   // the clock's speed at hour h, relative to the mean

export class Environment {
  constructor({ dayMinutes = 24, startHour = 15.5, weather = 'dynamic', rng = Math.random } = {}) {
    this.rng = rng;
    this.startHour = startHour % 24;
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

  // A new map: the clock back to the start hour (an admin's time change in progress is dropped)
  resetTime() {
    this.state.time = this.startHour;
    this.timeRush = null;
  }

  // Admin (tools/commander.js): move the clock forward to `hour` over `secs`, eased in and out so the sun speeds up
  // and slows down instead of jumping. Forward only (up to a full day), so the sky never runs backwards.
  setTime(hour, secs = 30) {
    const delta = ((((hour - this.state.time) % 24) + 24) % 24);
    this.timeRush = delta > 0.01 ? { delta, secs, t: 0, done: 0, hour: hour % 24 } : null;
    return delta;
  }
  // Admin: switch to a weather preset (or back to dynamic fronts), blending clouds and rain over ~`secs`
  setWeather(mode, secs = 30) {
    if (!(mode in MODES)) return false;
    this.mode = mode;
    const t = this.target, s = this.state;
    if (MODES[mode]) Object.assign(t, MODES[mode]);
    else this.nextFront = 0;   // dynamic: roll a new front right away
    this.weatherRush = { secs, left: secs, cloud: Math.abs(t.cloud - s.cloud) / secs, rain: Math.abs(t.rain - s.rain) / (secs * 0.4) };   // rain waits for the clouds (rainCap), then catches up
    return true;
  }
  admin() {
    const r = this.timeRush, w = this.weatherRush;
    return { mode: this.mode, timeTarget: r ? r.hour : null, timeLeft: r ? Math.max(0, r.secs - r.t) : 0, weatherLeft: w ? Math.max(0, w.left) : 0 };
  }

  // Returns a lightning strike {x, z} or null
  update(dt) {
    const s = this.state, t = this.target, rng = this.rng;
    if (this.dayMinutes > 0) s.time = (s.time + clockRate(s.time) * (dt * 24) / (this.dayMinutes * 60)) % 24;
    const R = this.timeRush;
    if (R) {   // eased progress p = (1 - cos(pi t / T)) / 2: zero speed at both ends
      R.t = Math.min(R.secs, R.t + dt);
      const p = (1 - Math.cos(Math.PI * R.t / R.secs)) / 2, step = R.delta * p - R.done;
      R.done += step; s.time = (s.time + step) % 24;
      if (R.t >= R.secs) this.timeRush = null;
    }
    const W = this.weatherRush;
    if (W && (W.left -= dt) <= 0) this.weatherRush = null;
    const cloudRate = Math.max(0.006, W ? W.cloud : 0), rainUp = Math.max(0.008, W ? W.rain : 0), rainDown = Math.max(0.01, W ? W.rain : 0);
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
    s.cloud += clamp(t.cloud - s.cloud, -cloudRate * dt, cloudRate * dt);
    // rain only starts once clouds have built up
    const rainCap = clamp((s.cloud - 0.7) / 0.2, 0, 1);
    s.rain += clamp(Math.min(t.rain, rainCap) - s.rain, -rainDown * dt, rainUp * dt);
    s.wet = this.dry ? 0 : clamp(s.wet + (s.rain > 0.05 ? s.rain * 0.025 : -0.0035) * dt, 0, 1);   // (dry: the desert's 'rain' is a sandstorm)
    // wind: slow veer + gusts
    s.windDir = (s.windDir + (rng() - 0.5) * 0.02 * dt + Math.PI * 2) % (Math.PI * 2);
    if ((this.gustT -= dt) <= 0) { this.gust = rng() * t.wind * 0.6; this.gustT = 2 + rng() * 6; }
    const want = t.wind + this.gust;
    s.windSpeed = clamp(s.windSpeed + (want - s.windSpeed) * (1 - Math.exp(-dt * 0.6)), 0, 25);
    // lightning in heavy rain
    if (s.rain > 0.75 && !this.dry && (this.nextLightning -= dt) <= 0) {
      this.nextLightning = 6 + rng() * 18;
      return { x: (rng() - 0.5) * 380, z: (rng() - 0.5) * 380, seed: Math.floor(rng() * 255) };
    }
    return null;
  }

  // physics-relevant values, quantized exactly as clients receive them
  physics() { return { wet: quantWet(this.state.wet) }; }
}
