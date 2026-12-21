// Wildfire: lightning sets trees and bushes alight, and fire creeps from one to the next. Server only; the clients
// get each ignition and burn-out as an E.BURN event (and what's burning or burnt in WELCOME) and draw the flames,
// smoke and charring themselves.
//
// Fuel is the map's trees and bushes. Each is unburnt, burning or burnt. A burning one reaches its neighbours within
// its reach (crowns that nearly touch catch quickly; a gap of open ground mostly stops it), more readily downwind
// and in a strong wind, much less once the rain has soaked everything (`wet`). Every catch is a generation further
// from the strike and a little less likely to pass it on, so a fire burns out a patch of woodland, not the map.
// Soldiers on foot in or under the flames get burnt (KW.FIRE).

import { clamp } from '../fieldkit/core/math.js';
import { BOOM } from '../shared/constants.js';

export const FIRE = {
  cell: 8,                 // spatial grid (m)
  step: 0.5,               // spread is rolled this often (s)
  tree: [40, 70],          // burn time (s): a tree, a bush
  bush: [14, 24],
  gap: 3.2,                // reach past the two crowns' edges (m)
  rate: 0.14,              // catches a second between touching crowns at full heat, still air, dry
  wind: 0.85,              // downwind bonus at 8 m/s and up (and as much less upwind)
  wetK: 0.6,               // soaked through (wet 1) takes this much off the spread
  gen: 0.75,               // each generation passes it on this much less readily
  maxBurning: 48,          // at most this many alight at once
  passOn: 2,               // and one burning tree or bush lights at most this many others (a thick forest burns no faster than a wood)
  dps: 12,                 // burn at full heat (hp a second), in 3 hp bites
  strikeTree: 16,          // lightning finds the tallest tree this near (m)...
  strikeBush: 6,           // ...else a bush this near
  igniteTree: 0.35,        // and sets it alight this often
  igniteBush: 0.25,
  // blasts: [reach (m) from the blast to a crown or trunk, chance that the nearest within it catches], dry; the
  // rain takes the chance down like the spread (wetK). Bigger charges reach further and catch more often.
  blast: { [BOOM.GRENADE]: [2.5, 0.03], [BOOM.ROCKET]: [3.5, 0.07], [BOOM.HROCKET]: [3, 0.04], [BOOM.SHELL]: [4.5, 0.1], [BOOM.BOMB]: [6, 0.15], [BOOM.BARREL]: [4, 0.2] },
};

// heat 0..1 over a burn's life: catching over the first 15%, full until 60%, dying down to the end
export function fireHeat(age, dur) {
  if (age < 0 || age >= dur) return 0;
  const u = age / dur;
  return u < 0.15 ? u / 0.15 : u < 0.6 ? 1 : 1 - (u - 0.6) / 0.4;
}

export class Wildfire {
  constructor(map, rng = Math.random) {
    this.rng = rng;
    this.reset(map);
  }

  reset(map) {
    this.map = map;
    this.items = [];
    const add = (kind, i, t) => this.items.push({ kind, i, x: t.x, y: t.y, z: t.z, r: t.r, h: t.h, boxId: kind === 0 ? t.boxId : -1, state: 0, t0: 0, dur: 0, gen: 0, lit: 0 });
    (map.trees || []).forEach((t, i) => add(0, i, t));
    (map.bushes || []).forEach((b, i) => add(1, i, b));
    this.grid = new Map();
    for (const it of this.items) {
      const k = this.key(Math.floor(it.x / FIRE.cell), Math.floor(it.z / FIRE.cell));
      let c = this.grid.get(k); if (!c) this.grid.set(k, (c = [])); c.push(it);
    }
    this.burning = [];
    this.burnt = [];   // burnt out, in the order they went (for WELCOME)
    this.time = 0; this.acc = 0;
  }
  key(cx, cz) { return (cx + 512) * 1024 + (cz + 512); }
  near(x, z, r, fn) {
    const C = FIRE.cell, x0 = Math.floor((x - r) / C), x1 = Math.floor((x + r) / C), z0 = Math.floor((z - r) / C), z1 = Math.floor((z + r) / C);
    for (let cx = x0; cx <= x1; cx++) for (let cz = z0; cz <= z1; cz++) {
      const c = this.grid.get(this.key(cx, cz));
      if (c) for (const it of c) fn(it);
    }
  }
  fuel(it) { return it.state === 0 && (it.kind === 1 || this.map.alive[it.boxId]); }   // (a felled tree lies in the open: no fuel)

  // A lightning strike at (x, z) finds a tall tree near it (or a bush) and lands on it: where it struck and what it
  // hit (null: open ground). `kindle(hit)` then may set that alight (after the bolt's event has gone out).
  strike(x, z) {
    let best = null, score = -Infinity;
    this.near(x, z, FIRE.strikeTree, (it) => {
      if (it.kind !== 0 || !this.map.alive[it.boxId]) return;
      const d = Math.hypot(it.x - x, it.z - z);
      if (d > FIRE.strikeTree) return;
      const s = it.y + it.h - d * 0.6;   // the tallest and nearest: lightning takes the shortest way down
      if (s > score) { score = s; best = it; }
    });
    if (!best) {
      let bd = FIRE.strikeBush;
      this.near(x, z, bd, (it) => { if (it.kind !== 1) return; const d = Math.hypot(it.x - x, it.z - z); if (d < bd) { bd = d; best = it; } });
    }
    return best ? { x: best.x, z: best.z, hit: best } : { x, z, hit: null };
  }
  kindle(it) { return it && this.fuel(it) && this.rng() < (it.kind === 0 ? FIRE.igniteTree : FIRE.igniteBush) ? this.ignite(it, 0) : null; }

  // A blast at (x, y, z): the nearest fuel within its reach (a tree's crown or trunk, a bush) may catch. Returns it, or null.
  blast(x, y, z, boom, wet = 0) {
    const B = FIRE.blast[boom];
    if (!B || this.burning.length >= FIRE.maxBurning) return null;
    const [reach, chance] = B;
    let best = null, bd = reach;
    this.near(x, z, reach + 6, (it) => {
      if (!this.fuel(it)) return;
      const top = it.y + (it.kind === 0 ? it.h : it.h + 0.3);
      const dy = y < it.y - 0.5 ? it.y - 0.5 - y : y > top ? y - top : 0;   // (above the crown or under the ground: no)
      const across = Math.max(0, Math.hypot(it.x - x, it.z - z) - (it.kind === 0 && y < it.y + it.h * 0.35 ? 0.3 : it.r * 0.8));   // low on a tree: its trunk; higher: its crown
      const d = Math.hypot(across, dy);
      if (d < bd) { bd = d; best = it; }
    });
    if (!best || this.rng() >= chance * (1 - FIRE.wetK * clamp(wet, 0, 1)) * (1 - 0.5 * bd / reach)) return null;
    return this.ignite(best, 0);
  }

  ignite(it, gen) {
    if (!this.fuel(it) || this.burning.length >= FIRE.maxBurning) return null;
    const [a, b] = it.kind === 0 ? FIRE.tree : FIRE.bush;
    it.state = 1; it.t0 = this.time; it.gen = gen; it.lit = 0;
    it.dur = Math.round(a + this.rng() * (b - a));   // (whole seconds: the event carries it as a byte)
    this.burning.push(it);
    this.onIgnite?.(it);
    return it;
  }

  // env: { wet, windDir, windSpeed }. Calls onIgnite / onBurnt for what changed.
  update(dt, env) {
    this.time += dt;
    if (!this.burning.length) { this.acc = 0; return; }
    for (let i = this.burning.length - 1; i >= 0; i--) {
      const it = this.burning[i];
      // burnt out, or a tree knocked down while burning (it goes out where it lies: charred)
      if (this.time - it.t0 >= it.dur || (it.kind === 0 && !this.map.alive[it.boxId])) {
        it.state = 2; this.burning.splice(i, 1); this.burnt.push(it);
        this.onBurnt?.(it);
      }
    }
    if ((this.acc += dt) < FIRE.step) return;
    const step = this.acc; this.acc = 0;
    const wx = Math.cos(env.windDir), wz = Math.sin(env.windDir), wk = FIRE.wind * Math.min(1, env.windSpeed / 8);
    const dry = 1 - FIRE.wetK * clamp(env.wet, 0, 1);
    const from = this.burning.slice();
    for (const src of from) {
      const heat = fireHeat(this.time - src.t0, src.dur);
      if (heat <= 0 || src.lit >= FIRE.passOn) continue;
      const k = FIRE.rate * heat * dry * Math.pow(FIRE.gen, src.gen) * (src.kind === 0 ? 1 : 0.6);   // (a bush burns low and briefly)
      const R = src.r + FIRE.gap + 2.5;
      this.near(src.x, src.z, R + 2, (it) => {
        if (!this.fuel(it) || src.lit >= FIRE.passOn) return;
        const dx = it.x - src.x, dz = it.z - src.z, d = Math.hypot(dx, dz) || 0.01;
        const gap = d - src.r - it.r;   // open ground between the crowns
        if (gap > FIRE.gap) return;
        const down = 1 + wk * (dx * wx + dz * wz) / d;
        const p = k * down * clamp(1 - Math.max(0, gap) / FIRE.gap, 0, 1);
        if (this.rng() < 1 - Math.exp(-p * step) && this.ignite(it, src.gen + 1)) src.lit++;
      });
    }
  }

  // The flames round a soldier's feet at (x, y, z): 0 none .. 1 standing in a fire at its height
  heatAt(x, y, z) {
    let h = 0;
    for (const it of this.burning) {
      const R = it.kind === 0 ? it.r * 0.55 + 0.6 : it.r + 0.3;
      const dx = x - it.x, dz = z - it.z;
      if (dx * dx + dz * dz > R * R || y < it.y - 1.5 || y > it.y + (it.kind === 0 ? it.h : it.h + 1)) continue;
      h = Math.max(h, fireHeat(this.time - it.t0, it.dur) * (1 - Math.hypot(dx, dz) / R * 0.5));
    }
    return h;
  }

  // the nearest fire within r of (x, z), for bots to keep away from (null if none)
  nearestBurning(x, z, r) {
    let best = null, bd = r;
    for (const it of this.burning) {
      const d = Math.hypot(it.x - x, it.z - z) - (it.kind === 0 ? it.r * 0.55 : it.r);
      if (d < bd) { bd = d; best = it; }
    }
    return best;
  }

  // WELCOME: what's alight (with how far along) and what's burnt out
  state() {
    return {
      burning: this.burning.map((it) => ({ kind: it.kind, i: it.i, dur: it.dur, age: this.time - it.t0 })),
      burnt: this.burnt.map((it) => ({ kind: it.kind, i: it.i })),
    };
  }
}

