import { SURFACE } from '/shared/constants.js';
// CPU particle + rigid debris simulation with effect recipes (muzzle flashes, tracers,
// impacts, explosions, destruction). Output: packed instance arrays for the renderer.
import { PART_STRIDE, BOX_STRIDE, MAT } from './renderer.js';
import { mat4 } from '/fieldkit/core/math.js';

const BRASS_CASE = [0.78, 0.56, 0.22];   // (a spent case's brass, MAT.BRASS)
const P_TYPE = { SMOKE: 0, GLOW: 1, STAR: 2, STREAK: 3, FLAKE: 4, LEAF: 5, BEAM: 6 };   // FLAKE: a tumbling scrap (paper, grit) carried by the wind; LEAF: the same, leaf-shaped; BEAM: a searchlight's shaft (a cone along its velocity, PART_VS / PART_FS)
// the muzzle flash's colours (constants: spawn copies them) and the one options object its particles go through (part)
const MZ_STAR = [9, 5.2, 1.7], MZ_STAR1 = [3.5, 1.2, 0.25], MZ_GLOW = [0.42, 0.21, 0.06], MZ_FIRE = [[8, 4.4, 1.3], [5.5, 2.4, 0.5], [3.5, 1.2, 0.2]], MZ_FIRE1 = [1.2, 0.3, 0.04], MZ_HOT = [6, 3.2, 0.9], MZ_PETAL = [4.5, 2, 0.45];
const CN_STAR = [12, 7, 2.4], CN_GLOW = [1.1, 0.55, 0.16], CN_FIRE = [9, 4.2, 1.1], CN_FIRE1 = [1.6, 0.4, 0.05];
const RUBBLE = [0, 0, 0], MZ_HALO = [0, 0, 0];
const MZ_BRAKE = [5.5, 2.6, 0.7], MZ_BRAKE_GLOW = [3.5, 1.5, 0.35], MZ_SMOKE_BIG = [0.35, 0.34, 0.33], MZ_SMOKE = [0.34, 0.34, 0.35];
const FX_O = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, type: 0, add: 0, s0: 1, s1: undefined, life: 1, c0: null, c1: null, a: 1, drag: 0, stretch: 0,
  keep: false, scene: false, weather: false, uncapped: false, rot: undefined, rv: undefined, grav: 0, fadeIn: 0, ground: false };
export const LEAF = P_TYPE.LEAF;
// fallen-leaf colours: dead brown, ochre, rust, faded green
export const LEAF_COLS = [[0.36, 0.22, 0.09], [0.55, 0.4, 0.12], [0.5, 0.2, 0.07], [0.24, 0.27, 0.08], [0.3, 0.2, 0.1]];
const rnd = (a, b) => a + Math.random() * (b - a);

const WHITE = [1, 1, 1];
// The particles alive lie in one table, a row each in the order they were spawned (Effects.rows), and these are its columns: as objects of
// their own, thousands in a fight, every number of theirs lay somewhere else in memory, and moving them was among the dearest
// things a frame did on an older processor (1-2 ms on a GTX 1080 PC)
const X = 0, Y = 1, Z = 2, VX = 3, VY = 4, VZ = 5, LIFE = 6, MAX = 7, S0 = 8, S1 = 9, A0 = 10, TYPE = 11, ADD = 12, ROT = 13, RV = 14, DRAG = 15, GRAV = 16, SEED = 17, STRETCH = 18, FADE = 19, C0 = 20, C1 = 23, ROW = 26;
const WEATHER = 1, KEEP = 2, SCENE = 4, GONE = 8;   // (Effects.flags)
// a particle's row (S at q) as the renderer draws it (D at o)
function pack(S, q, D, o) {
  const t = S[q + LIFE] / S[q + MAX], u = 1 - t, type = S[q + TYPE];
  D[o] = S[q + X]; D[o + 1] = S[q + Y]; D[o + 2] = S[q + Z];
  D[o + 3] = S[q + S0] + (S[q + S1] - S[q + S0]) * (type === P_TYPE.SMOKE ? 1 - u * u : t);
  D[o + 4] = S[q + C0] + (S[q + C1] - S[q + C0]) * t; D[o + 5] = S[q + C0 + 1] + (S[q + C1 + 1] - S[q + C0 + 1]) * t; D[o + 6] = S[q + C0 + 2] + (S[q + C1 + 2] - S[q + C0 + 2]) * t;
  let a = S[q + A0];
  if (type === P_TYPE.SMOKE) a *= Math.min(1, t / Math.max(0.02, S[q + FADE] || 0.08)) * u * (1 - t * 0.3);
  else if (type === P_TYPE.FLAKE || type === P_TYPE.LEAF) a *= Math.min(1, u * 5, t * 12);
  else if (type !== P_TYPE.BEAM) a *= u;   // (a beam's laid again every frame: its strength mustn't depend on how far through its one frame it is)
  D[o + 7] = a;
  D[o + 8] = S[q + VX]; D[o + 9] = S[q + VY]; D[o + 10] = S[q + VZ]; D[o + 11] = S[q + STRETCH];
  D[o + 12] = type; D[o + 13] = S[q + ROT]; D[o + 14] = S[q + SEED]; D[o + 15] = S[q + ADD];
}
export class Effects {
  constructor(map, max = 5000, maxDebris = 700) {
    this.landed = []; // falling blocks that hit the ground this frame (main.js plays sound/shake)
    this.map = map;
    this.max = max; this.budget = max; this.ambient = 1;   // ambient: the share of wind-blown debris and rain splashes spawned
    this.flashEye = null; this.flashSeen = null; this.flashLite = false;   // (a muzzle flash's detail: flashLod, set by main.js each frame)
    this.weatherBudget = max; this.weatherCount = 0;
    this.rows = new Float32Array(max * ROW); this.flags = new Uint8Array(max); this.end = 0; this.n = 0;   // (n particles alive, in rows 0..end in the order they were spawned; a spent one's row stands empty till close())
    this.data = new Float32Array(max * PART_STRIDE);
    this.vmData = new Float32Array(64 * PART_STRIDE);
    this.vmCount = 0;
    this.count = 0;
    this.debris = [];
    this.maxDebris = maxDebris;
    this.lights = [];
    this.craters = new Float32Array(24 * 4);
    this.craterIdx = 0;
    this.m = mat4.create();
  }
  get weatherSlots() { return Math.max(0, Math.min(this.weatherBudget - this.weatherCount, this.max - this.n)); }

  spawn(o) {
    const weather = !!o.weather;
    if (weather && !this.weatherSlots) return false;
    // relief (renderer.q.smokeK, set each frame in main.js): fewer smoke and dust puffs; flashes, sparks and streaks stay
    if (this.density < 1 && !o.add && !o.type && !o.keep && Math.random() > this.density) return false;   // (keep: a smoke screen, gameplay - never thinned)
    // Weather has its own budget so it cannot displace smoke or spend the CPU level's smoke allowance.
    if (!weather && !o.add && !o.type && !o.keep && this.n - this.weatherCount >= this.budget) return false;
    // keepMax (a phone's): the kept ones - smoke screens - have a ceiling of their own there (an iPhone's fights had
    // 4,000+ alive); counted by update(), and here as they're added. Scenery that's kept (o.scene: rocket trails, an
    // avalanche's powder) counts against sceneMax instead, never against the smoke screens' room, and never takes a
    // live particle's slot: sharing the one ceiling, a rocket salvo past the edge had left a phone's smoke grenade thin
    // or missing - soldiers it hid from everyone else in plain sight there
    const scene = !!o.scene;
    if (scene) {
      if (this.sceneMax && this.sceneN >= this.sceneMax) return false;
      this.sceneN = (this.sceneN || 0) + 1;
    } else if (o.keep) {
      if (this.keepMax && this.keepN >= this.keepMax) return false;
      this.keepN = (this.keepN || 0) + 1;
    }
    if (this.n >= this.max) {
      if (scene) return false;
      const F = this.flags, first = (is) => { let i = 0; while (i < this.end && (F[i] & GONE || !is(F[i]))) i++; return i; };
      let i = this.weatherCount ? first((f) => f & WEATHER) : this.end;
      // (no weather to give way: the oldest that isn't gameplay smoke does - a smoke screen's puff only when there's nothing else)
      if (i >= this.end) i = first((f) => (f & (KEEP | SCENE)) !== KEEP);
      if (i >= this.end) i = first(() => true);
      if (F[i] & WEATHER) this.weatherCount--;
      F[i] = GONE; this.n--; this.stale = true;   // (its picture is packed already, if update() is under way)
    }
    if (this.end >= this.max) this.close();
    const i = this.end++, q = i * ROW, S = this.rows;
    this.n++;
    this.flags[i] = (weather ? WEATHER : 0) | (o.keep || scene ? KEEP : 0) | (scene ? SCENE : 0);
    if (weather) this.weatherCount++;
    S[q + X] = o.x; S[q + Y] = o.y; S[q + Z] = o.z;
    S[q + VX] = o.vx || 0; S[q + VY] = o.vy || 0; S[q + VZ] = o.vz || 0;
    S[q + LIFE] = 0; S[q + MAX] = o.life || 1;
    S[q + S0] = o.s0 ?? 1; S[q + S1] = o.s1 ?? S[q + S0];
    // (colours copied: a particle keeps nothing of the caller's, so callers may pass constants)
    const c0 = o.c0 || WHITE, c1 = o.c1 || c0;
    for (let k = 0; k < 3; k++) { S[q + C0 + k] = c0[k]; S[q + C1 + k] = c1[k]; }
    S[q + A0] = o.a ?? 1; S[q + TYPE] = o.type || 0; S[q + ADD] = o.add ? 1 : 0;
    S[q + ROT] = o.rot ?? Math.random() * 6.28; S[q + RV] = o.rv ?? rnd(-1, 1);
    S[q + DRAG] = o.drag || 0; S[q + GRAV] = o.grav || 0; S[q + SEED] = Math.random(); S[q + STRETCH] = o.uncapped ? -1 : o.stretch || 0; S[q + FADE] = o.fadeIn || 0;   // (stretch -1: a smoke screen's puff, never shrunk near the camera - PART_VS uPartCap)
    return true;
  }
  // the one just spawned put somewhere in its life, carried on the wind (vx, vy, vz) as far as it would be by then: a column of
  // smoke that has stood a while (main.js drawPlumes, drawConvoy ...)
  hung(vx, vy, vz) {
    const S = this.rows, q = (this.end - 1) * ROW, age = Math.random() * S[q + MAX] * 0.95;
    S[q + LIFE] = age; S[q + VX] = vx; S[q + VY] = vy; S[q + VZ] = vz; S[q + X] += vx * age; S[q + Y] += vy * age; S[q + Z] += vz * age;
  }
  // the empty rows closed up, the rest in their order (smoke draws in the order it was spawned)
  close() {
    const S = this.rows, F = this.flags, end = this.end;
    let to = 0; this.stale = true;
    for (let i = 0; i < end;) {
      if (F[i] & GONE) { i++; continue; }
      let e = i + 1; while (e < end && !(F[e] & GONE)) e++;   // (a run of them at a time)
      if (to !== i) { S.copyWithin(to * ROW, i * ROW, e * ROW); F.copyWithin(to, i, e); }
      to += e - i; i = e;
    }
    this.end = to;
  }

  light(x, y, z, r, cr, cg, cb, intensity, life) {
    this.lights.push({ x, y, z, r, cr, cg, cb, i: intensity, i0: intensity, life, max: life });
    if (this.lights.length > 24) this.lights.shift();
  }

  crater(x, z, radius) {
    const i = this.craterIdx++ % 24;
    this.craters.set([x, z, radius, 1], i * 4);
  }
  clearCraters() { this.craters.fill(0); }

  // ---------------- recipes ----------------
  // a gun's flash at its muzzle (x, y, z) firing along (dx, dy, dz); big: a heavy gun's (the autocannon, the flak, the
  // vehicles' machine guns) - larger, with its muzzle brake's jets out to the sides and a cloud of smoke
  // a gun's flash's detail, from what main.js sets each frame: flashEye (the eye), flashSeen(x, y, z, r) (the view's
  // frustum) and flashLite (the lighter steps: relief 5+, the CPU's C3+, the low preset). Full: as described below.
  // Lite: the star, the glow and the hottest tongue of flame (a heavy gun's two puffs of smoke). A shooter over 120 m
  // off or out of view: the light alone - every shot on the map had spawned its 11 particles (18 a heavy gun's), and on
  // an Intel laptop on Direct3D bursts of them in view cost 3.4 ms a frame, five frames over 50 ms (the shot test)
  flashLod(x, y, z) {
    const e = this.flashEye;
    if (e) {
      const ex = x - e[0], ey = y - e[1], ez = z - e[2], d2 = ex * ex + ey * ey + ez * ez;
      if (d2 > 14400 || (d2 > 9 && this.flashSeen && !this.flashSeen(x, y, z, 2))) return 2;
    }
    return this.flashLite ? 1 : 0;
  }
  // one particle of a recipe through a single options object, every field set (spawn copies them and keeps nothing):
  // the flash had made an object and a colour array or two for each of its particles, every shot
  part(x, y, z, vx, vy, vz, type, add, s0, s1, life, c0, c1, a, drag, stretch) {
    const o = FX_O;
    o.x = x; o.y = y; o.z = z; o.vx = vx; o.vy = vy; o.vz = vz; o.type = type; o.add = add; o.s0 = s0; o.s1 = s1; o.life = life;
    o.c0 = c0; o.c1 = c1; o.a = a; o.drag = drag; o.stretch = stretch;
    return this.spawn(o);
  }
  // ---------------- recipes ----------------
  // a gun's flash at its muzzle (x, y, z) firing along (dx, dy, dz); big: a heavy gun's (the autocannon, the flak, the
  // vehicles' machine guns) - larger, with its muzzle brake's jets out to the sides and a cloud of smoke
  muzzle(x, y, z, dx, dy, dz, big = false) {
    const s = big ? 1.8 : 1, lod = this.flashLod(x, y, z);
    if (lod < 2) {
      let sx = -dz, sz = dx; const h = Math.hypot(sx, sz) || 1; sx /= h; sz /= h;   // (across the barrel, level)
      const ux = -sz * dy, uy = sz * dx - sx * dz, uz = sx * dy;   // (and up across it)
      const f = s * (0.72 + 0.5 * Math.random());   // (no two shots alike: a burst flickers)
      // the core: a hot ragged burst just out of the muzzle, a soft halo round it (a bright glow alone clipped to a white ball)
      this.part(x + dx * 0.07 * s, y + dy * 0.07 * s, z + dz * 0.07 * s, 0, 0, 0, P_TYPE.STAR, 1, 0.2 * f, 0.36 * f, 0.05, MZ_STAR, MZ_STAR1, 1, 0, 0);
      // (the halo grows with the distance, so that far off a shooter's flash shows as well as it always has: measured at 20 and 50 m, day and night)
      const e = this.flashEye, far = e ? Math.min(1, Math.max(0, (Math.hypot(x - e[0], y - e[1], z - e[2]) - 8) / 12)) : 0, wide = 1 + far * 0.25, g = 1 + far * 0.55, G = MZ_HALO;
      G[0] = MZ_GLOW[0] * g; G[1] = MZ_GLOW[1] * g; G[2] = MZ_GLOW[2] * g;
      this.part(x, y, z, 0, 0, 0, P_TYPE.GLOW, 1, 0.72 * s * wide, 0.4 * s * wide, 0.07, G, null, 1, 0, 0);
      // the flame: ragged billows of it out along the barrel, each smaller, redder and quicker than the last (lite: the first)
      for (let i = 0, n = lod ? 1 : 3; i < n; i++) {
        const k = (0.1 + i * 0.13) * f, v = (3 + i * 3) * s;
        this.part(x + dx * k, y + dy * k, z + dz * k, dx * v + rnd(-0.6, 0.6), dy * v + rnd(-0.4, 0.6), dz * v + rnd(-0.6, 0.6), P_TYPE.SMOKE, 1, (0.13 - i * 0.03) * f, (0.2 - i * 0.035) * f, 0.055 + i * 0.008, MZ_FIRE[i], MZ_FIRE1, 1, 0, 0);
      }
      if (!lod) {
        // the gas jet down the middle, and short petals across it through the flash hider's slots, of uneven length
        this.part(x + dx * 0.08, y + dy * 0.08, z + dz * 0.08, dx * 20 * f, dy * 20 * f, dz * 20 * f, P_TYPE.STREAK, 1, 0.032 * s, undefined, 0.035, MZ_HOT, null, 1, 0, 0.2 * f);
        const a0 = Math.random() * 6.28;
        for (let i = 0; i < 3; i++) {
          const a = a0 + i * 2.09 + rnd(-0.4, 0.4), l = rnd(0.4, 1.3), c = Math.cos(a) * 4 * s, n = Math.sin(a) * 4 * s;
          this.part(x + dx * 0.06, y + dy * 0.06, z + dz * 0.06, sx * c + ux * n + dx * 3, uy * n + dy * 3, sz * c + uz * n + dz * 3, P_TYPE.STREAK, 1, 0.026 * s, undefined, 0.025, MZ_PETAL, null, 1, 0, 0.07 * s * l);
        }
      }
      if (big) {   // the muzzle brake: jets of flame and smoke out to either side
        if (!lod) for (let sd = -1; sd <= 1; sd += 2) {
          this.part(x + dx * 0.05, y + dy * 0.05, z + dz * 0.05, sx * sd * 9 + dx * 3, dy * 3, sz * sd * 9 + dz * 3, P_TYPE.STREAK, 1, 0.08, undefined, 0.05, MZ_BRAKE, null, 1, 0, 0.35);
          this.part(x + sx * sd * 0.3, y, z + sz * sd * 0.3, 0, 0, 0, P_TYPE.SMOKE, 1, 0.16, 0.3, 0.06, MZ_BRAKE_GLOW, MZ_FIRE1, 1, 0, 0);
        }
        for (let i = 0, n = lod ? 2 : 5; i < n; i++) {
          const sd = i < 2 ? (i ? 1 : -1) * rnd(2, 4) : rnd(-0.6, 0.6), v = i < 2 ? rnd(0.5, 1.5) : rnd(3, 7);
          this.part(x, y, z, dx * v + sx * sd, dy * v + rnd(0.2, 0.7), dz * v + sz * sd, P_TYPE.SMOKE, 0, 0.2, rnd(1.0, 1.6), rnd(1.0, 1.8), MZ_SMOKE_BIG, null, 0.36, 3, 0);
        }
      } else if (!lod) for (let i = 0; i < 2; i++) {
        this.part(x, y, z, dx * rnd(1, 3) + rnd(-0.3, 0.3), dy * 2 + rnd(0.2, 0.6), dz * rnd(1, 3) + rnd(-0.3, 0.3), P_TYPE.SMOKE, 0, 0.08, 0.5, rnd(0.6, 1.1), MZ_SMOKE, null, 0.22, 2.5, 0);
      }
    }
    this.light(x + dx * 0.3, y + dy * 0.3, z + dz * 0.3, 7 * s, 1, 0.68, 0.32, big ? 9 : 5, big ? 0.07 : 0.06);
  }

  tracer(x0, y0, z0, x1, y1, z1, bright = 1) {
    const dx = x1 - x0, dy = y1 - y0, dz = z1 - z0, L = Math.hypot(dx, dy, dz);
    if (L < 2) return;
    const sp = 520, ux = dx / L, uy = dy / L, uz = dz / L;
    const off = Math.min(1.5, L * 0.2);
    this.spawn({ x: x0 + ux * off, y: y0 + uy * off, z: z0 + uz * off, vx: ux * sp, vy: uy * sp, vz: uz * sp, type: P_TYPE.STREAK, add: 1,
      s0: 0.035, life: Math.max(0.01, (L - off) / sp), stretch: Math.min(5, L * 0.25), c0: [7 * bright, 4.5 * bright, 1.6 * bright] });
  }

  impact(x, y, z, nx, ny, nz, kind, color, surface = SURFACE.SOFT) {
    if (kind === 3) { // flesh
      for (let i = 0; i < 6; i++) this.spawn({ x, y, z, vx: nx * rnd(0.5, 2) + rnd(-1, 1), vy: rnd(-0.5, 1.2), vz: nz * rnd(0.5, 2) + rnd(-1, 1), type: P_TYPE.SMOKE, s0: 0.08, s1: 0.35, life: rnd(0.25, 0.45), c0: [0.35, 0.02, 0.02], a: 0.75, drag: 4, grav: -3 });
      return;
    }
    if (kind === 4) { // water
      for (let i = 0; i < 10; i++) this.spawn({ x, y: 0.02, z, vx: rnd(-1, 1), vy: rnd(2, 5), vz: rnd(-1, 1), type: P_TYPE.SMOKE, s0: 0.06, s1: 0.12, life: rnd(0.4, 0.8), c0: [0.8, 0.88, 0.9], a: 0.7, grav: -14 });
      this.spawn({ x, y: 0.05, z, type: P_TYPE.SMOKE, s0: 0.2, s1: 1.0, life: 0.6, c0: [0.85, 0.9, 0.92], a: 0.4 });
      return;
    }
    if (surface === SURFACE.WOOD) color = [0.53, 0.38, 0.22];
    else if (surface === SURFACE.METAL) color = [0.37, 0.38, 0.36];
    const of = kind === 2 ? (color || [0.72, 0.68, 0.62]) : [0.42, 0.35, 0.25], dust = [of[0] * 0.55, of[1] * 0.56, of[2] * 0.58];   // (a puff takes about twice the light the surface it came off does: in its full colour it was near white at noon, orange off wood)
    // the dust: a tight jet straight off the surface, gone in a third of a second, then what it leaves hanging and
    // spreading; off the ground it's thrown up as a small spout of earth
    const up = kind === 1 ? 1.5 : 0;
    for (let i = 0; i < 2; i++) { const v = rnd(4, 9) * (1 - i * 0.35);
      this.spawn({ x, y, z, vx: nx * v + rnd(-0.5, 0.5), vy: ny * v + up + rnd(-0.3, 0.6), vz: nz * v + rnd(-0.5, 0.5), type: P_TYPE.SMOKE, s0: 0.05, s1: rnd(0.26, 0.42), life: rnd(0.28, 0.45), c0: dust, a: 0.8, drag: 7, grav: kind === 1 ? -5 : 0 }); }
    for (let i = 0; i < 2; i++) {
      this.spawn({ x: x + nx * 0.12, y: y + ny * 0.12, z: z + nz * 0.12, vx: nx * rnd(0.5, 1.6) + rnd(-0.4, 0.4), vy: ny * rnd(0.5, 1.6) + rnd(0, 0.5), vz: nz * rnd(0.5, 1.6) + rnd(-0.4, 0.4),
        type: P_TYPE.SMOKE, s0: 0.12, s1: rnd(0.55, 0.95), life: rnd(0.9, 1.7), c0: dust, a: 0.42, drag: 3, grav: 0.15 });
    }
    const sparks = surface === SURFACE.METAL ? 6 : surface === SURFACE.STONE ? 2 : 0;
    for (let i = 0; i < sparks; i++) {
      const v = rnd(4, 10);
      this.spawn({ x, y, z, vx: (nx + rnd(-0.6, 0.6)) * v, vy: (ny + rnd(-0.3, 0.8)) * v, vz: (nz + rnd(-0.6, 0.6)) * v, type: P_TYPE.STREAK, add: 1, s0: 0.012, life: rnd(0.08, 0.2), stretch: 0.12, c0: [6, 3.5, 1.2], grav: -9 });
    }
    // chips: a few crumbs and now and then a bigger one, flat and skewed (chunk's `skew`: a shard, not a cube); splinters off wood
    for (let i = 0; i < 4; i++) {
      const s = 0.009 + 0.032 * Math.random() ** 2.2, wood = surface === SURFACE.WOOD;
      this.chunk(x + nx * 0.05, y + ny * 0.05, z + nz * 0.05, (nx + rnd(-0.6, 0.6)) * rnd(1.5, 5), ny * rnd(1, 3) + rnd(0.6, 3.4), (nz + rnd(-0.6, 0.6)) * rnd(1.5, 5), wood ? s * 0.4 : s * rnd(0.9, 1.6), s * rnd(0.4, 0.8), wood ? s * rnd(2.5, 4.5) : s * rnd(0.7, 1.2), kind === 2 ? (color || [0.7, 0.66, 0.6]) : [0.3, 0.24, 0.16], MAT.CONCRETE, rnd(1, 2), wood ? 0.25 : 0.7);
    }
  }

  explosion(x, y, z, big = true) {
    const k = big ? 1 : 0.8;
    this.light(x, y + 1, z, 30 * k, 1, 0.55, 0.22, 40, 0.5);
    this.spawn({ x, y: y + 0.5, z, type: P_TYPE.GLOW, add: 1, s0: 9 * k, s1: 4, life: 0.14, c0: [12, 9, 6] });
    for (let i = 0; i < 18; i++) {
      const a = Math.random() * Math.PI * 2, e = rnd(0.1, 1.2), v = rnd(3, 9) * k;
      this.spawn({ x, y: y + 0.4, z, vx: Math.cos(a) * Math.cos(e) * v, vy: Math.sin(e) * v + 1, vz: Math.sin(a) * Math.cos(e) * v, type: i & 1 ? P_TYPE.SMOKE : P_TYPE.GLOW, add: 1,
        s0: rnd(1.0, 1.8) * k, s1: rnd(2.5, 4) * k, life: rnd(0.35, 0.8), c0: i & 1 ? [9, 3.6, 0.8] : [14, 6.5, 2], c1: [1.2, 0.3, 0.05], drag: 3.5, grav: 2 });   // (every other one ragged-edged: a fireball of glows alone was a soft ball)
    }
    // the smoke comes as the fire goes: a few puffs thrown out with it, the rest thickening over the next half second out of
    // where it burnt - all there at once, they'd hidden the fireball in the first fifth of a second
    for (let i = 0; i < 22; i++) {
      const a = Math.random() * Math.PI * 2, v = rnd(0.5, 4), late = i > 4;
      const g = rnd(0.07, 0.16);
      this.spawn({ x: x + rnd(-1, 1), y: y + rnd(0.3, 1.8), z: z + rnd(-1, 1), vx: Math.cos(a) * v, vy: rnd(1.5, 4.5), vz: Math.sin(a) * v, type: P_TYPE.SMOKE,
        s0: rnd(1.2, 2.2) * k, s1: rnd(5, 9) * k, life: rnd(3.5, 7.5), c0: [g, g * 0.95, g * 0.9], c1: [g * 2.4, g * 2.3, g * 2.2], a: 0.85, drag: 1.2, grav: 0.6, fadeIn: late ? rnd(0.11, 0.17) : 0.05 });
    }
    for (let i = 0; i < 40; i++) {
      const a = Math.random() * Math.PI * 2, e = rnd(0.15, 1.4), v = rnd(10, 30);
      this.spawn({ x, y: y + 0.4, z, vx: Math.cos(a) * Math.cos(e) * v, vy: Math.sin(e) * v, vz: Math.sin(a) * Math.cos(e) * v, type: P_TYPE.STREAK, add: 1,
        s0: 0.03, life: rnd(0.3, 1.1), stretch: 0.5, c0: [10, 5, 1.5], c1: [2, 0.5, 0.1], grav: -12, drag: 0.6 });
    }
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2, v = rnd(9, 14);
      this.spawn({ x, y: y + 0.2, z, vx: Math.cos(a) * v, vy: 0.3, vz: Math.sin(a) * v, type: P_TYPE.SMOKE, s0: 0.8, s1: 3, life: rnd(1.2, 2.2), c0: [0.42, 0.36, 0.27], a: 0.55, drag: 2.8 });
    }
    for (let i = 0; i < 14; i++) {
      const s = rnd(0.06, 0.18);
      this.chunk(x, y + 0.3, z, rnd(-7, 7), rnd(5, 14), rnd(-7, 7), s, s * rnd(0.5, 1), s, [0.22, 0.18, 0.13], MAT.CONCRETE, rnd(2, 4));
    }
    const g = this.map.heightAt(x, z);
    if (y - g < 1.5) this.crater(x, z, big ? 4.2 : 3.2);
  }

  splashExplosion(x, z, flash = true) {   // (flash false: something heavy dropped in, no blast)
    for (let i = 0; i < 40; i++) this.spawn({ x: x + rnd(-1, 1), y: 0.1, z: z + rnd(-1, 1), vx: rnd(-3, 3), vy: rnd(6, 16), vz: rnd(-3, 3), type: P_TYPE.SMOKE, s0: 0.3, s1: 1.2, life: rnd(0.9, 1.8), c0: [0.85, 0.9, 0.95], a: 0.65, grav: -15, drag: 0.4 });
    if (flash) this.light(x, 1, z, 20, 1, 0.6, 0.3, 15, 0.3);
  }

  // A radio mast hitting the ground. pts: [x, groundY, z, halfWidth] along the fallen lattice, dir: [dx, dz] it fell
  // along. Snapped beams and bracing (red and white) thrown up all along it, clods of earth, a low rolling wall of
  // dust spreading out to both sides, and thicker columns where the heavy top sections struck.
  mastCollapse(pts, dir, cols) {
    const [dx, dz] = dir, px = -dz, pz = dx;
    pts.forEach(([x, y, z, hw], i) => {
      const k = i / (pts.length - 1), hit = 0.6 + k * 0.8;   // the top lands hardest
      for (let n = 0; n < 5; n++) {
        const side = rnd(-1, 1), len = rnd(0.5, 2.2);
        this.chunk(x + px * side * hw, y + rnd(0.2, 1.4) * hw, z + pz * side * hw, px * side * rnd(1, 4) + dx * rnd(-1, 3), rnd(2, 8) * hit, pz * side * rnd(1, 4) + dz * rnd(-1, 3),
          rnd(0.06, 0.12), rnd(0.06, 0.12), len, cols[(i + n) % cols.length], MAT.METAL, rnd(25, 40));
      }
      for (let n = 0; n < 2; n++) this.chunk(x + rnd(-1, 1) * hw, y + 0.2, z + rnd(-1, 1) * hw, rnd(-3, 3), rnd(3, 7) * hit, rnd(-3, 3), rnd(0.2, 0.45), rnd(0.15, 0.3), rnd(0.2, 0.45), [0.32, 0.27, 0.2], MAT.ROCK, rnd(8, 14));
      for (let n = 0; n < 9; n++) {
        const side = n % 2 ? 1 : -1, out = rnd(0.5, 3.5) * hit;
        this.spawn({ x: x + px * side * rnd(0, hw + 1) + rnd(-1, 1), y: y + rnd(0.2, 1.5), z: z + pz * side * rnd(0, hw + 1) + rnd(-1, 1),
          vx: px * side * out + dx * rnd(-0.5, 1.5), vy: rnd(0.4, 2.2), vz: pz * side * out + dz * rnd(-0.5, 1.5), type: P_TYPE.SMOKE,
          s0: rnd(1.2, 2.5), s1: rnd(7, 12), life: rnd(8, 16), c0: [0.52, 0.47, 0.39], c1: [0.62, 0.59, 0.53], a: rnd(0.4, 0.6), drag: 0.35, fadeIn: 0.05 });
      }
      if (i % 4 === 3 || i === pts.length - 1) for (let n = 0; n < 7; n++) {
        this.spawn({ x: x + rnd(-2, 2), y: y + rnd(0.5, 3), z: z + rnd(-2, 2), vx: rnd(-0.6, 0.6), vy: rnd(2.5, 5.5), vz: rnd(-0.6, 0.6), type: P_TYPE.SMOKE,
          s0: 2, s1: rnd(9, 14), life: rnd(10, 18), c0: [0.36, 0.33, 0.29], c1: [0.55, 0.53, 0.5], a: 0.55, drag: 0.5 });
      }
    });
  }
  // Something snapping off a leaning mast: a bolt or a strip of bracing dropping, with a puff of rust.
  mastShed(x, y, z, col) {
    this.chunk(x, y, z, rnd(-1.5, 1.5), rnd(-0.5, 1), rnd(-1.5, 1.5), rnd(0.04, 0.08), rnd(0.04, 0.08), rnd(0.15, 0.9), col, MAT.METAL, rnd(15, 25));
    this.spawn({ x, y, z, vx: rnd(-0.4, 0.4), vy: rnd(-0.2, 0.4), vz: rnd(-0.4, 0.4), type: P_TYPE.SMOKE, s0: 0.3, s1: rnd(1.2, 2.2), life: rnd(1.5, 3), c0: [0.45, 0.3, 0.22], a: 0.35, drag: 1 });
  }

  // A block that lost its support: falls intact (tipping a little), then shatters where it lands.
  // of: the middle of what's coming down (collapseOf), which its dust rolls out from
  fallBlock(b, blast, yaw = 0, of = null) {   // yaw: a turned building's (shared/frames.js), whose block keeps its own size
    const cx = (b.min[0] + b.max[0]) / 2, cy = (b.min[1] + b.max[1]) / 2, cz = (b.min[2] + b.max[2]) / 2;
    const lo = b.lmin || b.min, hi = b.lmax || b.max, sx = hi[0] - lo[0], sy = hi[1] - lo[1], sz = hi[2] - lo[2];
    const bridge = b.kind === 11;   // KIND.BRIDGE: plank deck sections and railings
    const col = bridge ? (b.surface === 'concrete' ? [0.5, 0.49, 0.46] : [0.34, 0.26, 0.18]) : b.kind === 1 ? [0.38, 0.2, 0.15] : b.kind === 2 ? [0.5, 0.36, 0.2] : b.kind === 3 ? [0.56, 0.5, 0.35] : (b.color || [0.75, 0.72, 0.66]);
    const mat = bridge ? (b.surface === 'concrete' ? MAT.CONCRETE : MAT.TIMBER) : b.kind === 2 ? MAT.WOOD : b.kind === 3 ? MAT.SANDBAG : b.kind === 1 ? MAT.ROOF : MAT.PLASTER;
    let px = 0, pz = 0;
    if (blast) { const dx = cx - blast[0], dz = cz - blast[1], l = Math.hypot(dx, dz) || 1; if (l < 20) { px = dx / l * (1.2 - l / 20); pz = dz / l * (1.2 - l / 20); } }
    if (this.debris.length >= this.maxDebris) this.debris.shift();
    this.debris.push({ x: cx, y: cy, z: cz, vx: px + rnd(-0.3, 0.3), vy: rnd(-0.5, 0), vz: pz + rnd(-0.3, 0.3), sx, sy, sz, color: col, mat, life: 30, max: 30,
      yaw, pitch: 0, roll: 0, wy: rnd(-0.4, 0.4), wp: rnd(-1.4, 1.4), wr: rnd(-1.4, 1.4), rest: false, falling: true, kind: b.kind, of });
  }
  // the middle and reach of the blocks that fall together ([x, z, r]): null for a few loose ones
  collapseOf(boxes) {
    if (boxes.length < 6) return null;
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (const b of boxes) { x0 = Math.min(x0, b.min[0]); x1 = Math.max(x1, b.max[0]); z0 = Math.min(z0, b.min[2]); z1 = Math.max(z1, b.max[2]); }
    return [(x0 + x1) / 2, (z0 + z1) / 2, Math.max(2, Math.hypot(x1 - x0, z1 - z0) / 2)];
  }
  // broken masonry's dust: mostly the grey of the mortar and plaster in it, a little of the block's own colour (in its
  // full colour a house came down in a white cloud under a pink one, off its roof tiles), k its light
  rubbleDust(col, k = 1) {
    const g = 0.13 + 0.2 * (col[0] * 0.3 + col[1] * 0.59 + col[2] * 0.11), o = RUBBLE;
    o[0] = (g * 1.04 + col[0] * 0.09) * k; o[1] = (g * 0.98 + col[1] * 0.09) * k; o[2] = (g * 0.88 + col[2] * 0.09) * k;
    return o;
  }
  // a block come down with what it's part of (of: collapseOf): its dust squeezed out along the ground, away from the
  // middle, a wall of it that rolls out, slows and hangs; a loose block's just puffs up where it lies
  landDust(d, floor) {
    const of = d.of, s = Math.min(1, Math.sqrt(d.sx * d.sy * d.sz) / 0.8);
    let ox = 0, oz = 0, k = 1;
    if (of) { ox = d.x - of[0]; oz = d.z - of[1]; const l = Math.hypot(ox, oz) || 1, r = l / of[2]; k = this.puffLight(ox, 1, oz, of[2]); ox *= (0.35 + r) / l; oz *= (0.35 + r) / l; }
    const c = this.rubbleDust(d.color, k);
    for (let i = 0; i < 2; i++) {
      const v = of ? rnd(3, 8) : 0;
      this.spawn({ x: d.x + rnd(-1, 1) * d.sx * 0.5, y: floor + rnd(0.3, 0.9), z: d.z + rnd(-1, 1) * d.sz * 0.5, vx: ox * v + rnd(-1.5, 1.5), vy: rnd(0.2, 0.9), vz: oz * v + rnd(-1.5, 1.5),
        type: P_TYPE.SMOKE, s0: 0.9 * s + 0.3, s1: (of ? rnd(3.6, 5.6) : rnd(2.4, 3.6)) * (0.5 + 0.5 * s), life: of ? rnd(4, 8) : rnd(2, 3.5), c0: c, a: 0.62, drag: 1.3, grav: 0.05, fadeIn: 0.04 });
    }
  }

  destroyBlock(b, dust = 5) {   // (dust: its puffs; landing, landDust's are enough)
    const cx = (b.min[0] + b.max[0]) / 2, cy = (b.min[1] + b.max[1]) / 2, cz = (b.min[2] + b.max[2]) / 2;
    const sx = b.max[0] - b.min[0], sy = b.max[1] - b.min[1], sz = b.max[2] - b.min[2];
    const col = b.kind === 1 ? [0.5, 0.22, 0.15] : b.kind === 2 ? [0.5, 0.36, 0.2] : b.kind === 3 ? [0.56, 0.5, 0.35] : (b.color || [0.75, 0.72, 0.66]);
    const mat = b.kind === 2 ? MAT.WOOD : b.kind === 3 ? MAT.SANDBAG : b.kind === 1 ? MAT.ROOF : MAT.PLASTER;
    const n = Math.min(10, 3 + Math.round(sx * sy * sz * 4));
    for (let i = 0; i < n; i++) {
      const fx = rnd(0.15, 0.45), fy = rnd(0.15, 0.45), fz = rnd(0.15, 0.45);
      this.chunk(cx + rnd(-sx, sx) * 0.35, cy + rnd(-sy, sy) * 0.35, cz + rnd(-sz, sz) * 0.35, rnd(-3, 3), rnd(0, 4), rnd(-3, 3),
        Math.max(0.08, sx * fx), Math.max(0.08, sy * fy), Math.max(0.08, sz * fz), col, mat, rnd(6, 10));
    }
    const dc = this.rubbleDust(b.kind === 1 ? [0.5, 0.3, 0.24] : col);
    for (let i = 0; i < dust; i++) {
      this.spawn({ x: cx + rnd(-sx, sx) * 0.5, y: cy + rnd(-sy, sy) * 0.4, z: cz + rnd(-sz, sz) * 0.5, vx: rnd(-1, 1), vy: rnd(0.2, 1.2), vz: rnd(-1, 1), type: P_TYPE.SMOKE,
        s0: 0.8, s1: rnd(2.5, 4), life: rnd(2, 4), c0: dc, a: 0.68, drag: 1.5 });
    }
  }

  // A sandbag wall section driven through. A jeep bursts it: the bags fly out of the line and tumble away in its
  // direction (pushed ahead and thrown aside), spilling sand. A tank rolls over it: the bags burst and are pressed flat
  // where they lay. Both raise a low dust puff. (vx, vz): the vehicle's velocity.
  sandbagBurst(b, vx, vz, flatten = false) {
    const cx = (b.min[0] + b.max[0]) / 2, cy = (b.min[1] + b.max[1]) / 2, cz = (b.min[2] + b.max[2]) / 2;
    const sx = b.max[0] - b.min[0], sy = b.max[1] - b.min[1], sz = b.max[2] - b.min[2];
    const sp = Math.hypot(vx, vz), fx = sp > 0.5 ? vx / sp : 0, fz = sp > 0.5 ? vz / sp : 0, push = Math.min(9, 2 + sp * 0.55);
    const n = Math.max(3, Math.min(9, Math.round((sx * sz) / 0.16 * Math.max(1, sy / 0.4))));
    if (flatten) {   // under the tracks: burst bags squashed into the ground, a little sand squirting out to the sides
      const g = b.min[1] + 0.04;
      for (let i = 0; i < n; i++) {
        const shade = rnd(0.78, 0.98);
        this.chunk(cx + rnd(-sx, sx) * 0.45, g + 0.05, cz + rnd(-sz, sz) * 0.45, fx * 0.4 + rnd(-0.3, 0.3), 0.3, fz * 0.4 + rnd(-0.3, 0.3),
          rnd(0.5, 0.62), rnd(0.05, 0.07), rnd(0.32, 0.4), [0.5 * shade, 0.45 * shade, 0.32 * shade], MAT.SANDBAG, rnd(24, 32));
      }
      for (let i = 0; i < 10; i++) {
        const a = rnd(0, 6.283), v = rnd(1, 2.5);
        this.chunk(cx + rnd(-sx, sx) * 0.4, g + 0.1, cz + rnd(-sz, sz) * 0.4, Math.cos(a) * v, rnd(0.5, 1.5), Math.sin(a) * v, 0.05, 0.05, 0.05, [0.62, 0.55, 0.4], MAT.SANDBAG, rnd(3, 6));
      }
      for (let i = 0; i < 6; i++) this.spawn({ x: cx + rnd(-sx, sx) * 0.5, y: g + 0.2, z: cz + rnd(-sz, sz) * 0.5, vx: rnd(-1.5, 1.5), vy: rnd(0.1, 0.6), vz: rnd(-1.5, 1.5),
        type: P_TYPE.SMOKE, s0: 0.7, s1: rnd(2.5, 3.6), life: rnd(1.5, 3), c0: [0.6, 0.54, 0.4], a: 0.55, drag: 1.6 });
      return;
    }
    for (let i = 0; i < n; i++) {
      const side = rnd(-1, 1), shade = rnd(0.85, 1.08);
      const col = [0.56 * shade, 0.5 * shade, 0.35 * shade];
      const bvx = fx * push * rnd(0.55, 1.1) - fz * side * push * 0.6 + rnd(-0.6, 0.6);
      const bvz = fz * push * rnd(0.55, 1.1) + fx * side * push * 0.6 + rnd(-0.6, 0.6);
      this.chunk(cx + rnd(-sx, sx) * 0.4, cy + rnd(-sy, sy) * 0.3, cz + rnd(-sz, sz) * 0.4, bvx, rnd(1.5, 3.5) + sp * 0.12, bvz,
        rnd(0.42, 0.52), rnd(0.13, 0.17), rnd(0.26, 0.32), col, MAT.SANDBAG, rnd(18, 26));   // one bag, lying where it lands a while
    }
    for (let i = 0; i < 14; i++) {   // spilt sand: small grains thrown with the bags
      this.chunk(cx + rnd(-sx, sx) * 0.4, cy, cz + rnd(-sz, sz) * 0.4, fx * push * rnd(0.2, 0.8) + rnd(-1.5, 1.5), rnd(1, 3), fz * push * rnd(0.2, 0.8) + rnd(-1.5, 1.5),
        0.05, 0.05, 0.05, [0.62, 0.55, 0.4], MAT.SANDBAG, rnd(3, 6));
    }
    const dc = [0.6, 0.54, 0.4];
    for (let i = 0; i < 7; i++) {
      this.spawn({ x: cx + rnd(-sx, sx) * 0.5, y: b.min[1] + rnd(0.1, 0.5), z: cz + rnd(-sz, sz) * 0.5, vx: fx * push * 0.3 + rnd(-1.2, 1.2), vy: rnd(0.2, 1), vz: fz * push * 0.3 + rnd(-1.2, 1.2),
        type: P_TYPE.SMOKE, s0: 0.6, s1: rnd(2.2, 3.4), life: rnd(1.5, 3), c0: dc, a: 0.55, drag: 1.6 });
    }
  }

  // a wrench striking steel: a few short sparks off the hull (dx, dz: the way the engineer faces)
  workSparks(x, y, z, dx, dz) {
    for (let i = 0; i < 4; i++) {
      const v = rnd(2, 5);
      this.spawn({ x, y, z, vx: (-dx + rnd(-0.8, 0.8)) * v, vy: rnd(0.2, 1.4) * v, vz: (-dz + rnd(-0.8, 0.8)) * v, type: P_TYPE.STREAK, add: 1, s0: 0.008, life: rnd(0.06, 0.16), stretch: 0.08, c0: [6, 3.5, 1.2], grav: -9 });
    }
  }
  rocketTrail(x, y, z, vx, vy, vz) {
    const sp = Math.hypot(vx, vy, vz) || 1;
    this.spawn({ x, y, z, vx: -vx / sp * 2 + rnd(-0.3, 0.3), vy: -vy / sp * 2 + rnd(-0.3, 0.3), vz: -vz / sp * 2 + rnd(-0.3, 0.3), type: P_TYPE.SMOKE, s0: 0.25, s1: 1.4, life: rnd(1.2, 2.2), c0: [0.6, 0.6, 0.6], a: 0.5, drag: 1.5 });
    this.spawn({ x, y, z, type: P_TYPE.GLOW, add: 1, s0: 0.45, s1: 0.1, life: 0.05, c0: [10, 5, 1.5] });
  }

  shell(x, y, z, rx, rz, vx, vz) {
    this.chunk(x, y, z, rx * rnd(1.5, 2.5) + vx, rnd(1.5, 2.5), rz * rnd(1.5, 2.5) + vz, 0.012, 0.012, 0.035, BRASS_CASE, MAT.BRASS, 1.4);
  }
  // our own case, thrown from the gun's ejection port at (vx, vy, vz): spinning fast end over end, as one leaves a rifle
  ejectCase(x, y, z, vx, vy, vz, small) {
    const k = small ? 0.7 : 1;
    this.chunk(x, y, z, vx, vy, vz, 0.0095 * k, 0.0095 * k, 0.045 * k, BRASS_CASE, MAT.BRASS, 1.6);
    const d = this.debris[this.debris.length - 1]; d.wp = rnd(18, 30) * (Math.random() < 0.5 ? -1 : 1); d.wy = rnd(-6, 6);
  }

  chunk(x, y, z, vx, vy, vz, sx, sy, sz, color, mat, life, skew = 0) {   // (skew: its box leant over by up to that much of its width each way, a shard)
    if (this.debris.length >= this.maxDebris) this.debris.shift();
    this.debris.push({ x, y, z, vx, vy, vz, sx, sy, sz, color, mat, life, max: life, yaw: Math.random() * 6, pitch: Math.random() * 6, roll: 0, wy: rnd(-8, 8), wp: rnd(-8, 8), rest: false, kx: skew && rnd(-skew, skew), kz: skew && rnd(-skew, skew) });
  }

  clearDebris() { this.debris.length = 0; }

  clearParticles() {
    this.n = this.end = this.weatherCount = this.count = 0;
    this.clears = (this.clears || 0) + 1;   // (what lays out standing smoke - main.js drawPlumes - does it again)
  }

  // ---------------- weather & vehicle recipes ----------------
  rainSplash(x, y, z) {
    if (this.ambient < 1 && Math.random() >= this.ambient) return;
    this.spawn({ x, y: y + 0.03, z, vx: rnd(-0.4, 0.4), vy: rnd(0.6, 1.4), vz: rnd(-0.4, 0.4), type: P_TYPE.SMOKE, s0: 0.03, s1: 0.09, life: rnd(0.15, 0.3), c0: [0.7, 0.75, 0.8], a: 0.5, grav: -9, weather: true });
  }
  wheelSpray(x, y, z, vx, vz, wet, heavy) {
    if (wet > 0.35) {
      this.spawn({ x, y: y + 0.15, z, vx: -vx * 0.15 + rnd(-1, 1), vy: rnd(1.5, 3.5), vz: -vz * 0.15 + rnd(-1, 1), type: P_TYPE.SMOKE, s0: 0.06, s1: 0.12, life: rnd(0.4, 0.8), c0: [0.12, 0.09, 0.06], a: 0.9, grav: -12 });
      if (Math.random() < 0.3) { const s = rnd(0.04, 0.08); this.chunk(x, y + 0.2, z, -vx * 0.1 + rnd(-1.5, 1.5), rnd(2, 4), -vz * 0.1 + rnd(-1.5, 1.5), s, s * 0.6, s, [0.1, 0.075, 0.05], MAT.CONCRETE, 1.5); }
    } else {
      this.spawn({ x, y: y + 0.2, z, vx: -vx * 0.1 + rnd(-0.5, 0.5), vy: rnd(0.3, 1.2), vz: -vz * 0.1 + rnd(-0.5, 0.5), type: P_TYPE.SMOKE, s0: heavy ? 0.8 : 0.5, s1: heavy ? 3.5 : 2.2, life: rnd(1.2, 2.4), c0: [0.48, 0.42, 0.32], a: 0.32, drag: 1.2 });
    }
  }
  // a boat under way: spray thrown off the bow to either side (rx, rz: the hull's right), and white churn from the
  // props astern that lies on the water and spreads (k: 0..1 with speed)
  boatWake(bx, bz, sx, sz, rx, rz, vx, vz, k) {
    for (const sd of [-1, 1]) if (Math.random() < 0.6 + k * 0.4) {
      const out = rnd(1.5, 3.5) * (0.4 + k);
      this.spawn({ x: bx + rx * sd * 0.9, y: 0.25, z: bz + rz * sd * 0.9, vx: vx * 0.55 + rx * sd * out, vy: rnd(1.2, 3) * (0.3 + k), vz: vz * 0.55 + rz * sd * out, type: P_TYPE.SMOKE, s0: 0.12, s1: 0.5 + k * 0.7, life: rnd(0.5, 0.9), c0: [0.82, 0.86, 0.87], a: 0.25 + k * 0.25, grav: -9, drag: 0.6 });
    }
    this.spawn({ x: sx + rnd(-0.6, 0.6), y: 0.08, z: sz + rnd(-0.6, 0.6), vx: rnd(-0.4, 0.4) + rx * rnd(-0.6, 0.6), vy: rnd(0.05, 0.3), vz: rnd(-0.4, 0.4) + rz * rnd(-0.6, 0.6), type: P_TYPE.SMOKE, s0: 0.5, s1: 1.3 + k * 1.5, life: rnd(1.6, 2.8), c0: [0.86, 0.9, 0.9], a: 0.12 + k * 0.14, drag: 1.5 });
  }
  // a big ship's wake (the archipelago's carrier, ~700 m off): white water thrown off the bow either side, and the
  // churned trail astern that lies on the sea for a while as the ship draws away. n: how many to throw now
  shipWake(bx, bz, sx, sz, rx, rz, vx, vz, n) {
    for (let i = 0; i < n; i++) {
      for (const sd of [-1, 1]) this.spawn({ x: bx + rx * sd * rnd(3, 7), y: rnd(0.5, 2), z: bz + rz * sd * rnd(3, 7), vx: vx * 0.5 + rx * sd * rnd(3, 6), vy: rnd(1.5, 4), vz: vz * 0.5 + rz * sd * rnd(3, 6), type: P_TYPE.SMOKE, s0: 3, s1: rnd(9, 14), life: rnd(2, 3.5), c0: [0.86, 0.9, 0.92], a: 0.35, grav: -6, drag: 0.4 });
      this.spawn({ x: sx + rx * rnd(-14, 14), y: 0.3, z: sz + rz * rnd(-14, 14), vx: rx * rnd(-1, 1), vy: rnd(0.05, 0.2), vz: rz * rnd(-1, 1), type: P_TYPE.SMOKE, s0: 10, s1: rnd(22, 32), life: rnd(10, 16), c0: [0.85, 0.9, 0.9], a: 0.28, drag: 0.2 });
    }
  }
  // a cooling tower's plume: a great soft billow welling up out of the rim and drifting off downwind, growing and
  // thinning as it goes (wx, wz: the wind's travel, m/s). chimney: a chimney's thin grey trail instead
  plume(x, y, z, wx, wz, chimney = false, size = 1) {   // (size: the station's scale - its puffs with it)
    const k = (chimney ? 0.3 : 1) * size, ox = rnd(-9, 9) * k, oz = rnd(-9, 9) * k, q = chimney ? 1 : this.puffLight(ox * 1.6, 0, oz * 1.6, 9 * k);
    this.spawn({ x: x + ox, y: y + rnd(0, 4) * k, z: z + oz, vx: wx * 0.7 + rnd(-0.6, 0.6), vy: rnd(3, 5) * (chimney ? 0.8 : 1), vz: wz * 0.7 + rnd(-0.6, 0.6),
      type: P_TYPE.SMOKE, s0: (chimney ? 4 : 18) * size, s1: (chimney ? rnd(18, 26) : rnd(55, 75)) * size, life: rnd(16, 24), c0: chimney ? [0.55, 0.55, 0.54] : [0.36 * q, 0.375 * q, 0.4 * q], c1: chimney ? [0.6, 0.6, 0.59] : [0.5 * q, 0.51 * q, 0.52 * q], a: chimney ? 0.3 : 0.7, fadeIn: 0.1, drag: 0.15 });   // (greyer where it wells up, whitening as it spreads: against bright cloud it reads as a plume)
  }
  // a refinery's flare burning at its stack's tip: tongues of flame a few metres long licking up and leaning off downwind,
  // and dark smoke rolling off above them (wx, wz: the wind's travel, m/s). n: how many to throw now
  flare(x, y, z, wx, wz, n) {
    for (let i = 0; i < n; i++) {
      this.spawn({ x: x + rnd(-0.6, 0.6), y: y + rnd(0, 1), z: z + rnd(-0.6, 0.6), vx: wx * 0.4 + rnd(-0.8, 0.8), vy: rnd(5, 8), vz: wz * 0.4 + rnd(-0.8, 0.8),
        type: P_TYPE.SMOKE, add: 1, s0: rnd(3, 4.5), s1: 0.8, stretch: rnd(2.2, 3.6), life: rnd(0.6, 1.0), c0: [3.4, 1.4, 0.25], c1: [0.9, 0.12, 0.02], a: 0.95, drag: 0.5, fadeIn: 0.08 });
      if (Math.random() < 0.35) this.spawn({ x: x + wx * 0.5, y: y + 5, z: z + wz * 0.5, vx: wx * 0.8 + rnd(-0.5, 0.5), vy: rnd(2.5, 4), vz: wz * 0.8 + rnd(-0.5, 0.5),
        type: P_TYPE.SMOKE, s0: 3, s1: rnd(14, 20), life: rnd(8, 12), c0: [0.12, 0.11, 0.1], c1: [0.3, 0.29, 0.28], a: 0.55, drag: 0.2, fadeIn: 0.1 });
    }
  }
  // the desert's rocket (main.js drawRocket): boil-off venting off its upper stage while it stands, drifting downwind
  vent(x, y, z, wx, wz, smoke = false) {   // (smoke: a wreck's grey wisp, rising, instead)
    if (smoke) { this.spawn({ x, y, z, vx: wx * 0.4 + rnd(-0.3, 0.3), vy: rnd(0.8, 1.6), vz: wz * 0.4 + rnd(-0.3, 0.3), type: P_TYPE.SMOKE, s0: 0.8, s1: rnd(4, 7), life: rnd(5, 8), c0: [0.25, 0.24, 0.23], c1: [0.45, 0.44, 0.43], a: 0.35, drag: 0.3, fadeIn: 0.15 }); return; }
    this.spawn({ x, y, z, vx: wx * 0.5 + rnd(0.4, 1.2), vy: rnd(-0.6, 0.2), vz: wz * 0.5 + rnd(-0.4, 0.4), type: P_TYPE.SMOKE, s0: 0.8, s1: rnd(5, 8), life: rnd(2.5, 4), c0: [0.95, 0.96, 0.97], a: 0.5, drag: 0.6, fadeIn: 0.1 });
  }
  // its exhaust at launch: dust and steam billowing out of the flame trench and rolling off the pad (k: size)
  launchSmoke(x, y, z, vx, vy, vz, k = 1) {
    this.spawn({ x, y, z, vx: vx * rnd(0.6, 1.2), vy: vy * rnd(0.5, 1.4), vz: vz * rnd(0.6, 1.2), type: P_TYPE.SMOKE, s0: 6 * k, s1: rnd(30, 46) * k, life: rnd(9, 15), c0: [0.86, 0.8, 0.7], c1: [0.9, 0.88, 0.84], a: 0.8, drag: 0.55, fadeIn: 0.05 });
    if (Math.random() < 0.3) this.spawn({ x, y: y + 1, z, vx: vx * 0.5, vy: vy + 2, vz: vz * 0.5, type: P_TYPE.SMOKE, add: 1, s0: 5 * k, s1: 9 * k, life: rnd(0.4, 0.8), c0: [5, 2.6, 0.8], c1: [1.2, 0.3, 0.05], a: 0.9, drag: 0.8 });   // (the flame's glow in it)
  }
  // the trail behind it in flight: flame licking off the bells, then smoke left hanging, spreading and drifting (k: 0..1, how
  // high it's got: the thinner air spreads it wider)
  launchTrail(x, y, z, vx, vy, vz, wx, wz, k = 0) {
    this.spawn({ x, y, z, vx: vx * 0.6, vy: vy * 0.6, vz: vz * 0.6, type: P_TYPE.SMOKE, add: 1, s0: 4.5, s1: 1.5, stretch: 3, life: rnd(0.15, 0.3), c0: [6, 4, 1.6], c1: [2, 0.6, 0.1], a: 1, drag: 0.4 });
    this.spawn({ x: x + rnd(-1, 1), y: y - rnd(2, 8), z: z + rnd(-1, 1), vx: vx * 0.05 + wx * 0.6 + rnd(-1, 1), vy: vy * 0.05 + rnd(-0.5, 0.5), vz: vz * 0.05 + wz * 0.6 + rnd(-1, 1),
      type: P_TYPE.SMOKE, s0: 5, s1: rnd(22, 30) * (1 + k), life: rnd(25, 40), c0: [0.92, 0.9, 0.86], c1: [0.95, 0.95, 0.95], a: 0.75, drag: 0.3, fadeIn: 0.03 });
  }
  // steam off a carrier's catapult as a jet goes: a puff along the track
  // a great column of dark smoke off a fire burning out past the skirt (shared/plumes.js): puffs welling up out of
  // the fire's front, buoyant (they keep climbing at ~5 m/s), drifting off downwind as the wind takes them, growing
  // and greying as they thin. k: the fire's size. -> the puff (main.js ages a new column's)
  warSmoke(x, y, z, k = 1) {
    const r = 22 * k;
    return this.spawn({ x: x + rnd(-r, r), y: y + rnd(2, 10), z: z + rnd(-r, r), vx: rnd(-0.8, 0.8), vy: rnd(5, 8), vz: rnd(-0.8, 0.8),
      type: P_TYPE.SMOKE, s0: rnd(14, 20) * k, s1: rnd(80, 120) * k, life: rnd(70, 95), c0: [0.06, 0.055, 0.05], c1: [0.17, 0.165, 0.16], a: 0.85, drag: 0.06, grav: 0.3, fadeIn: 0.04 });
  }
  // its fire: tongues of flame and glow along the front, a horizon's red at night
  warFire(x, y, z, k = 1) {
    const r = 20 * k;
    this.spawn({ x: x + rnd(-r, r), y: y + rnd(0, 4), z: z + rnd(-r, r), vy: rnd(3, 6), type: P_TYPE.SMOKE, add: 1, s0: rnd(8, 14) * k, s1: rnd(3, 6) * k, life: rnd(1.2, 2.2), c0: [3.2, 1.3, 0.25], c1: [1.1, 0.25, 0.04], a: 0.8, drag: 0.4, fadeIn: 0.15 });
  }
  // sand and dust thrown up where a bucket-wheel excavator's wheel cuts (main.js drawExcavator), drifting off downwind
  digDust(x, y, z) {
    this.spawn({ x: x + rnd(-3, 3), y: y + rnd(0, 3), z: z + rnd(-3, 3), vx: rnd(-1.5, 1.5), vy: rnd(1.5, 3.5), vz: rnd(-1.5, 1.5),
      type: P_TYPE.SMOKE, s0: rnd(5, 8), s1: rnd(22, 34), life: rnd(8, 13), c0: [0.66, 0.56, 0.42], c1: [0.8, 0.73, 0.62], a: 0.7, drag: 0.5, fadeIn: 0.08 });
  }
  // a waterfall's spray (main.js drawWaterfall): white water torn off the fall, pouring down its course (dx, dy, dz: the
  // way down there, a unit vector); mist: rising off the pool at its foot
  fallSpray(x, y, z, dx, dy, dz) {
    const v = rnd(6, 10);
    this.spawn({ x: x + rnd(-2, 2), y: y + rnd(0, 1.5), z: z + rnd(-2, 2), vx: dx * v + rnd(-0.8, 0.8), vy: dy * v + rnd(-0.5, 0.5), vz: dz * v + rnd(-0.8, 0.8),
      type: P_TYPE.SMOKE, s0: rnd(2.5, 4), s1: rnd(8, 12), life: rnd(1.4, 2.2), c0: [0.95, 0.97, 0.98], c1: [0.9, 0.93, 0.95], a: 0.55, drag: 0.6, grav: -3, fadeIn: 0.05 });
  }
  fallMist(x, y, z) {
    this.spawn({ x: x + rnd(-6, 6), y: y + rnd(0, 2), z: z + rnd(-6, 6), vx: rnd(-0.8, 0.8), vy: rnd(1, 2.5), vz: rnd(-0.8, 0.8),
      type: P_TYPE.SMOKE, s0: rnd(4, 6), s1: rnd(14, 20), life: rnd(4, 6), c0: [0.88, 0.91, 0.93], a: 0.3, drag: 0.4, fadeIn: 0.1 });
  }
  // the artillery duel past the skirt (main.js drawArtillery), sized to be seen from ~1 km. gunFlash: a howitzer's shot
  // at (x, y, z), its muzzle along (dx, dy, dz) - the flash, smoke rolling out ahead, dust kicked up round the gun
  gunFlash(x, y, z, dx, dy, dz) {
    this.light(x, y, z, 60, 1, 0.7, 0.35, 30, 0.12);
    this.spawn({ x, y, z, type: P_TYPE.GLOW, add: 1, s0: 7, s1: 3, life: 0.12, c0: [16, 11, 5] });
    for (let i = 0; i < 6; i++) {
      const v = rnd(6, 14);
      this.spawn({ x: x + dx * 2, y: y + dy * 2, z: z + dz * 2, vx: dx * v + rnd(-1.5, 1.5), vy: dy * v + rnd(0, 1.5), vz: dz * v + rnd(-1.5, 1.5), type: P_TYPE.SMOKE,
        s0: rnd(2.5, 4), s1: rnd(12, 18), life: rnd(6, 9), c0: [0.55, 0.53, 0.5], c1: [0.7, 0.69, 0.67], a: 0.6, drag: 0.9, fadeIn: 0.03 });
    }
    for (let i = 0; i < 4; i++) {
      const a = Math.random() * Math.PI * 2;
      this.spawn({ x: x + Math.cos(a) * 2, y: y - 1.2, z: z + Math.sin(a) * 2, vx: Math.cos(a) * rnd(3, 6), vy: rnd(0.5, 1.5), vz: Math.sin(a) * rnd(3, 6), type: P_TYPE.SMOKE,
        s0: 2, s1: rnd(8, 12), life: rnd(3, 5), c0: [0.55, 0.47, 0.36], a: 0.45, drag: 1.4 });
    }
  }
  // a shell bursting on the far ground: the flash, a fireball, a dark column of earth thrown up and falling back, dust
  // a strike round's bomb (BOOM.BOMB): a blinding flash, a fireball rolling up, a column of earth and smoke ~40 m tall
  // that hangs for a while, and a ring of dust racing out - big and dark enough to read from a bomber 150 m up
  bombBurst(x, y, z) {
    this.light(x, y + 4, z, 120, 1, 0.6, 0.25, 90, 0.6);
    this.spawn({ x, y: y + 2, z, type: P_TYPE.GLOW, add: 1, s0: 26, s1: 10, life: 0.22, c0: [20, 13, 5] });
    for (let i = 0; i < 14; i++) {   // the fireball
      const a = Math.random() * Math.PI * 2, r = rnd(0, 1);
      this.spawn({ x: x + Math.cos(a) * r * 3, y: y + rnd(0.5, 3), z: z + Math.sin(a) * r * 3, vx: Math.cos(a) * r * 6, vy: rnd(4, 11), vz: Math.sin(a) * r * 6, type: P_TYPE.SMOKE, add: 1,
        s0: rnd(5, 8), s1: rnd(11, 16), life: rnd(0.6, 1.1), c0: [10, 4.5, 1.1], c1: [1.4, 0.35, 0.06], a: 0.95, drag: 1.6 });
    }
    for (let i = 0; i < 22; i++) {   // the column of earth and smoke
      const a = Math.random() * Math.PI * 2, r = rnd(0, 0.6);
      this.spawn({ x: x + rnd(-3, 3), y: y + rnd(0, 3), z: z + rnd(-3, 3), vx: Math.cos(a) * r * 8, vy: rnd(14, 34), vz: Math.sin(a) * r * 8, type: P_TYPE.SMOKE,
        s0: rnd(8, 12), s1: rnd(26, 38), life: rnd(9, 14), c0: [0.07, 0.06, 0.05], c1: [0.24, 0.22, 0.19], a: 0.95, drag: 0.9, grav: -2.2, fadeIn: 0.02 });
    }
    for (let i = 0; i < 50; i++) {   // clods and sparks flung out
      const a = Math.random() * Math.PI * 2, e = rnd(0.4, 1.4), v = rnd(14, 34);
      this.spawn({ x, y: y + 0.8, z, vx: Math.cos(a) * Math.cos(e) * v, vy: Math.sin(e) * v, vz: Math.sin(a) * Math.cos(e) * v, type: P_TYPE.STREAK, add: 1,
        s0: 0.05, life: rnd(0.5, 1.6), stretch: 0.6, c0: [10, 5, 1.5], c1: [2, 0.5, 0.1], grav: -12, drag: 0.5 });
    }
    for (let i = 0; i < 24; i++) {   // the dust ring
      const a = (i / 24) * Math.PI * 2 + rnd(-0.1, 0.1), v = rnd(16, 24);
      this.spawn({ x: x + Math.cos(a) * 1.5, y: y + 0.4, z: z + Math.sin(a) * 1.5, vx: Math.cos(a) * v, vy: rnd(0.3, 1.5), vz: Math.sin(a) * v, type: P_TYPE.SMOKE,
        s0: 2, s1: rnd(9, 14), life: rnd(3, 5.5), c0: [0.5, 0.44, 0.34], a: 0.6, drag: 2.2 });
    }
  }
  shellBurst(x, y, z) {
    this.light(x, y + 3, z, 80, 1, 0.6, 0.25, 40, 0.25);
    this.spawn({ x, y: y + 2, z, type: P_TYPE.GLOW, add: 1, s0: 14, s1: 6, life: 0.18, c0: [18, 11, 4] });
    for (let i = 0; i < 6; i++) this.spawn({ x: x + rnd(-2, 2), y: y + rnd(1, 4), z: z + rnd(-2, 2), vx: rnd(-3, 3), vy: rnd(2, 6), vz: rnd(-3, 3), type: P_TYPE.SMOKE, add: 1,
      s0: rnd(4, 6), s1: rnd(9, 13), life: rnd(0.4, 0.7), c0: [8, 3.6, 0.9], c1: [1.2, 0.3, 0.05], a: 0.9, drag: 2 });
    for (let i = 0; i < 16; i++) {   // the earth thrown up: rising fast, slowing, sagging back - dark and big enough to read from a kilometre
      const a = Math.random() * Math.PI * 2, r = rnd(0, 0.5);
      this.spawn({ x: x + rnd(-3, 3), y: y + rnd(0, 3), z: z + rnd(-3, 3), vx: Math.cos(a) * r * 9, vy: rnd(12, 30), vz: Math.sin(a) * r * 9, type: P_TYPE.SMOKE,
        s0: rnd(10, 14), s1: rnd(30, 44), life: rnd(7, 11), c0: [0.08, 0.07, 0.06], c1: [0.22, 0.2, 0.17], a: 0.95, drag: 0.85, grav: -2.5, fadeIn: 0.02 });   // (soon over 15 m: half the haze, PART_VS - small, the haze washed the dark earth out)
    }
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      this.spawn({ x, y: y + 0.5, z, vx: Math.cos(a) * rnd(8, 14), vy: rnd(0.5, 2), vz: Math.sin(a) * rnd(8, 14), type: P_TYPE.SMOKE, s0: 3, s1: rnd(12, 18), life: rnd(4, 7), c0: [0.5, 0.43, 0.33], a: 0.5, drag: 1.6 });
    }
  }
  // a flak burst in the sky (main.js drawAirWar): a flash and a black puff that hangs and drifts, slowly greying
  flakBurst(x, y, z) {
    this.spawn({ x, y, z, type: P_TYPE.GLOW, add: 1, s0: 5, s1: 2, life: 0.09, c0: [16, 10, 4] });
    for (let i = 0; i < 4; i++) this.spawn({ x: x + rnd(-2, 2), y: y + rnd(-2, 2), z: z + rnd(-2, 2), vx: rnd(-2, 2), vy: rnd(-1, 1.5), vz: rnd(-2, 2), type: P_TYPE.SMOKE,
      s0: rnd(6, 9), s1: rnd(16, 22), life: rnd(8, 12), c0: [0.05, 0.05, 0.05], c1: [0.2, 0.2, 0.2], a: 0.9, drag: 1.2, fadeIn: 0.02 });
  }
  // the night war (main.js drawNightWar). beam: a searchlight's beam from (x, y, z) along (dx, dy, dz) for len m - two
  // stretched glowing layers (a narrow bright core, a wide faint spill) that hold still and last a frame (life), laid
  // again every frame; tracerRound: an anti-aircraft round, a glowing streak arcing up and falling away
  beam(x, y, z, dx, dy, dz, len, life, k = 1) {
    const h = len / 2, cx = x + dx * h, cy = y + dy * h, cz = z + dz * h;
    this.spawn({ x: cx, y: cy, z: cz, vx: dx * 1e-3, vy: dy * 1e-3, vz: dz * 1e-3, type: P_TYPE.BEAM, add: 1, s0: len / 70, s1: len / 70, stretch: h, life, c0: [0.3 * k, 0.3 * k, 0.27 * k], a: 1 });
    this.spawn({ x: cx, y: cy, z: cz, vx: dx * 1e-3, vy: dy * 1e-3, vz: dz * 1e-3, type: P_TYPE.BEAM, add: 1, s0: len / 15.5, s1: len / 15.5, stretch: h, life, c0: [0.16 * k, 0.16 * k, 0.15 * k], a: 1 });
  }
  // a lighthouse's lantern, laid again each frame (main.js drawLighthouses): lit, and glaring as a beam swings past the eye
  // (glint 0..1); s: larger far off, so it stays a light and not a pixel
  lantern(x, y, z, k, glint, s, life) {
    const g = k * (0.5 + 2.5 * glint), w = 0.8 * k * glint;
    this.spawn({ x, y, z, type: P_TYPE.GLOW, add: 1, s0: 2.2 * s, s1: 2.2 * s, life, c0: [2.4 * g, 2.1 * g, 1.5 * g] });
    if (glint > 0.01) this.spawn({ x, y, z, type: P_TYPE.GLOW, add: 1, s0: 9 * s, s1: 9 * s, life, c0: [w, w * 0.94, w * 0.75] });
  }
  // an illumination flare (main.js drawFlares), laid again each frame (life: a frame's): its hard white core and the
  // glow round it in the night air (k: how bright); flareSmoke: the trail it leaves hanging over it
  flareGlow(x, y, z, k, life) {
    this.spawn({ x, y, z, type: P_TYPE.GLOW, add: 1, s0: 2.2, s1: 2.2, life, c0: [40 * k, 37 * k, 30 * k] });
    this.spawn({ x, y, z, type: P_TYPE.GLOW, add: 1, s0: 14, s1: 14, life, c0: [1.1 * k, 1.0 * k, 0.8 * k] });
  }
  flareSmoke(x, y, z, rising) {
    this.spawn({ x: x + rnd(-0.5, 0.5), y, z: z + rnd(-0.5, 0.5), vx: rnd(-0.3, 0.3), vy: rising ? 0 : rnd(0.3, 0.8), vz: rnd(-0.3, 0.3), type: P_TYPE.SMOKE,
      s0: rising ? 1.2 : 2, s1: rising ? 5 : rnd(9, 13), life: rising ? rnd(6, 9) : rnd(18, 26), c0: [0.55, 0.55, 0.56], a: rising ? 0.45 : 0.4, drag: 0.6, fadeIn: 0.05 });
  }
  tracerRound(x, y, z, vx, vy, vz, col) {
    this.spawn({ x, y, z, vx, vy, vz, type: P_TYPE.STREAK, add: 1, s0: 0.7, stretch: 7, life: rnd(3, 4), c0: col, c1: [col[0] * 0.3, col[1] * 0.3, col[2] * 0.3], grav: -9.8, drag: 0.05 });
  }
  // vapour off a fighter's wingtip in a hard turn (main.js drawDogfight): a thin white wisp, gone in a moment
  vapour(x, y, z) {
    this.spawn({ x, y, z, vx: rnd(-0.3, 0.3), vy: rnd(-0.3, 0.3), vz: rnd(-0.3, 0.3), type: P_TYPE.SMOKE, s0: 0.8, s1: rnd(4, 6), life: rnd(1.2, 1.8), c0: [0.95, 0.96, 0.98], a: 0.45, drag: 1.5, fadeIn: 0.05 });
  }
  // a fighter shot down (main.js drawAirWar): the fire streaming off it and the black smoke it trails as it falls
  jetTrail(x, y, z) {
    this.spawn({ x, y, z, type: P_TYPE.SMOKE, add: 1, s0: rnd(2.5, 4), s1: 0.8, life: rnd(0.25, 0.45), c0: [5, 2.2, 0.5], c1: [1.2, 0.25, 0.04], a: 0.9, drag: 1.5, fadeIn: 0.05 });
    this.spawn({ x, y, z, vx: rnd(-0.6, 0.6), vy: rnd(-0.3, 0.6), vz: rnd(-0.6, 0.6), type: P_TYPE.SMOKE, s0: rnd(2, 3), s1: rnd(10, 15), life: rnd(8, 12), c0: [0.05, 0.045, 0.04], c1: [0.22, 0.21, 0.2], a: 0.8, drag: 0.9, fadeIn: 0.03 });
  }
  // the winner's flypast (main.js drawFlypast): smoke in its colours laid behind each jet, spreading and hanging
  colourSmoke(x, y, z, col) {
    this.spawn({ x, y, z, vx: rnd(-0.5, 0.5), vy: rnd(-0.6, 0.2), vz: rnd(-0.5, 0.5), type: P_TYPE.SMOKE, s0: rnd(1.6, 2.4), s1: rnd(9, 13), life: rnd(7, 10), c0: col, c1: [col[0] * 0.8 + 0.15, col[1] * 0.8 + 0.15, col[2] * 0.8 + 0.15], a: 0.85, drag: 0.8, fadeIn: 0.03 });
  }
  // rocket artillery (main.js drawMlrs): a rocket's motor burning, laid again every frame (life: a frame's), and the
  // smoke trail it leaves - puffs drawn out along its way, spreading and hanging in the air a while
  mlrsHead(x, y, z, life, k = 1) {
    this.spawn({ x, y, z, type: P_TYPE.GLOW, add: 1, s0: 2.2 * k, s1: 2.2 * k, life, c0: [14, 7, 2], a: 1 });
  }
  mlrsTrail(x, y, z, vx, vy, vz, k = 1) {   // (k: how much longer each puff, laid that much further apart - a lower effect level thins it evenly: dropped at random, its ribbon fell into dashes)
    this.spawn({ keep: true, scene: true, x, y, z, vx: vx * 0.04 + rnd(-0.4, 0.4), vy: vy * 0.04 + rnd(-0.2, 0.5), vz: vz * 0.04 + rnd(-0.4, 0.4), type: P_TYPE.SMOKE, s0: rnd(2.6, 3.4), s1: rnd(9, 13), stretch: 4 * k, life: rnd(5, 7), c0: [0.62, 0.6, 0.57], c1: [0.78, 0.78, 0.77], a: 0.5, drag: 0.5, fadeIn: 0.02 });   // (stretch: drawn 8 m long along the rocket's way, one every ~6 m, so they run together)
  }
  // a smoke grenade popped to mark a landing zone (main.js drawMedevac): thick green smoke welling up and drifting off
  // with the wind (wx, wz)
  markerSmoke(x, y, z, wx, wz) {
    this.spawn({ x, y, z, vx: wx + rnd(-0.4, 0.4), vy: rnd(1.2, 2.2), vz: wz + rnd(-0.4, 0.4), type: P_TYPE.SMOKE, s0: rnd(0.5, 0.9), s1: rnd(5, 8), life: rnd(6, 9), c0: [0.32, 0.6, 0.24], c1: [0.55, 0.68, 0.48], a: 0.85, drag: 0.6, fadeIn: 0.04 });
  }
  // the naval duel (main.js drawWarships): a shell falling into the sea - a tall white column of water thrown up and
  // falling back, spray flung out round its foot, a low drift of mist left on the water
  shellSplash(x, y, z) {
    for (let i = 0; i < 14; i++) this.spawn({ x: x + rnd(-1.2, 1.2), y: y + rnd(0, 2), z: z + rnd(-1.2, 1.2), vx: rnd(-0.8, 0.8), vy: 6 + i * 2 + rnd(0, 2), vz: rnd(-0.8, 0.8), type: P_TYPE.SMOKE,
      s0: rnd(3, 4.5), s1: rnd(7, 10), life: rnd(2.6, 3.6), c0: [0.9, 0.93, 0.95], c1: [0.8, 0.85, 0.88], a: 0.8, grav: -9.8, drag: 0.15, fadeIn: 0.02 });
    for (let i = 0; i < 8; i++) { const a = Math.random() * Math.PI * 2, v = rnd(6, 12); this.spawn({ x, y: y + 0.5, z, vx: Math.cos(a) * v, vy: rnd(4, 9), vz: Math.sin(a) * v, type: P_TYPE.SMOKE,
      s0: rnd(2, 3), s1: rnd(6, 9), life: rnd(1.5, 2.4), c0: [0.88, 0.92, 0.94], a: 0.6, grav: -9.8, drag: 0.5 }); }
    for (let i = 0; i < 3; i++) this.spawn({ x: x + rnd(-6, 6), y: y + 1, z: z + rnd(-6, 6), vx: rnd(-1, 1), vy: rnd(0.2, 0.8), vz: rnd(-1, 1), type: P_TYPE.SMOKE,
      s0: rnd(8, 12), s1: rnd(18, 26), life: rnd(6, 9), c0: [0.85, 0.89, 0.9], a: 0.35, drag: 0.4, fadeIn: 0.1 });
  }
  // an avalanche (main.js drawAvalanche): the powder cloud boiling up off its front as it races down the slope (k: how
  // fast it's going, 0..1; tower: a billow that climbs well over the ridges and treetops, so it's seen from the fight
  // ~500 m off through the alpine haze - a snow cloud is the haze's own colour, so it's opaque, a: past 1, where smoke
  // isn't), and the snow dust settling along its track behind it
  powder(x, y, z, vx, vz, k, tower = false) {
    if (tower)   // a billow boiling up off the front and climbing over the ridges, lightening as it rises into the sun
      return this.spawn({ x: x + rnd(-8, 8), y: y + rnd(2, 8), z: z + rnd(-8, 8), vx: vx * rnd(0.3, 0.6) + rnd(-2, 2), vy: rnd(10, 18) * (0.5 + k * 0.6), vz: vz * rnd(0.3, 0.6) + rnd(-2, 2),
        type: P_TYPE.SMOKE, s0: rnd(20, 30), s1: rnd(90, 130) * (0.7 + k * 0.4), life: rnd(22, 30), c0: [0.36, 0.4, 0.5], c1: [0.86, 0.88, 0.92], a: 2.3, drag: 0.25, grav: 1.1, fadeIn: 0.03, keep: true, scene: true });
    // the body of it hugging the slope: shadowed, blue-grey
    return this.spawn({ x: x + rnd(-6, 6), y: y + rnd(0, 3), z: z + rnd(-6, 6), vx: vx * rnd(0.5, 0.9) + rnd(-3, 3), vy: rnd(4, 9) * (0.4 + k), vz: vz * rnd(0.5, 0.9) + rnd(-3, 3),
      type: P_TYPE.SMOKE, s0: rnd(14, 22), s1: rnd(45, 70) * (0.7 + k * 0.4), life: rnd(14, 20), c0: [0.3, 0.34, 0.42], c1: [0.68, 0.72, 0.8], a: 1.8, drag: 0.35, grav: 0.5, fadeIn: 0.03, keep: true, scene: true });
  }
  snowDust(x, y, z) {
    this.spawn({ x: x + rnd(-10, 10), y: y + rnd(0, 2), z: z + rnd(-10, 10), vx: rnd(-1, 1), vy: rnd(0.3, 1.2), vz: rnd(-1, 1), type: P_TYPE.SMOKE,
      s0: rnd(8, 12), s1: rnd(20, 30), life: rnd(10, 16), c0: [0.78, 0.81, 0.88], a: 0.5, drag: 0.6, fadeIn: 0.1 });
  }
  // the destroyed convoy (main.js drawConvoy): a burning wreck's smoke, a dark column climbing ~150 m and leaning off
  // downwind; its ammunition cooking off - a flash, sparks and burning fragments flung up, a puff
  convoySmoke(x, y, z, k = 1) {
    return this.spawn({ x: x + rnd(-1, 1), y: y + rnd(0.5, 1.5), z: z + rnd(-1, 1), vx: rnd(-0.4, 0.4), vy: rnd(3, 5), vz: rnd(-0.4, 0.4),
      type: P_TYPE.SMOKE, s0: rnd(3, 4.5) * k, s1: rnd(24, 34) * k, life: rnd(32, 44), c0: [0.05, 0.045, 0.04], c1: [0.2, 0.19, 0.18], a: 0.85, drag: 0.1, grav: 0.25, fadeIn: 0.05 });
  }
  wreckFire(x, y, z) {   // (flames licking up off the hull: low, tight, deep orange)
    this.spawn({ x: x + rnd(-1.2, 1.2), y: y + rnd(-0.2, 0.6), z: z + rnd(-1.2, 1.2), vx: rnd(-0.3, 0.3), vy: rnd(1.5, 3), vz: rnd(-0.3, 0.3), type: P_TYPE.SMOKE, add: 1,
      s0: rnd(1.2, 2.1), s1: rnd(0.3, 0.6), life: rnd(0.6, 1.1), c0: [3.0, 1.05, 0.16], c1: [0.9, 0.14, 0.02], a: 0.9, drag: 0.5, fadeIn: 0.12 });
  }
  // a burning house in the village on the front (main.js drawVillage): tongues of flame licking up out of its shell, r
  // m round its middle - tall and narrow, deep orange, so a street on fire doesn't read as a row of explosions
  houseFire(x, y, z, r) {
    this.spawn({ x: x + rnd(-r, r), y: y + rnd(-0.5, 1), z: z + rnd(-r, r), vx: rnd(-0.3, 0.3), vy: rnd(2.5, 4.5), vz: rnd(-0.3, 0.3), type: P_TYPE.SMOKE, add: 1,
      s0: rnd(1.6, 2.6), s1: rnd(0.4, 0.8), life: rnd(0.7, 1.3), c0: [2.4, 0.75, 0.1], c1: [0.8, 0.12, 0.02], a: 0.85, drag: 0.4, fadeIn: 0.15 });
  }
  // a tank round missing (main.js drawClash): earth and dust thrown up off the ground by its target, smaller than a shell's
  tankMiss(x, y, z) {
    this.spawn({ x, y: y + 1, z, type: P_TYPE.GLOW, add: 1, s0: 4, s1: 2, life: 0.1, c0: [10, 6, 2] });
    for (let i = 0; i < 8; i++) this.spawn({ x: x + rnd(-1.5, 1.5), y: y + rnd(0, 1.5), z: z + rnd(-1.5, 1.5), vx: rnd(-2.5, 2.5), vy: rnd(6, 16), vz: rnd(-2.5, 2.5), type: P_TYPE.SMOKE,
      s0: rnd(4, 6), s1: rnd(14, 20), life: rnd(4, 7), c0: [0.2, 0.17, 0.13], c1: [0.42, 0.37, 0.3], a: 0.85, drag: 0.9, grav: -2.5, fadeIn: 0.02 });
  }
  cookOff(x, y, z) {
    this.light(x, y + 1, z, 30, 1, 0.6, 0.25, 22, 0.15);
    this.spawn({ x, y: y + 0.5, z, type: P_TYPE.GLOW, add: 1, s0: 6, s1: 2.5, life: 0.12, c0: [16, 9, 3] });
    for (let i = 0; i < 14; i++) this.spawn({ x, y: y + 0.5, z, vx: rnd(-7, 7), vy: rnd(6, 18), vz: rnd(-7, 7), type: P_TYPE.STREAK, add: 1, s0: 0.25, stretch: 1.2, life: rnd(0.8, 1.8), c0: [5, 2.4, 0.6], c1: [1.2, 0.3, 0.05], grav: -9.8, drag: 0.3 });
    for (let i = 0; i < 4; i++) this.spawn({ x: x + rnd(-1, 1), y: y + rnd(1, 3), z: z + rnd(-1, 1), vx: rnd(-1.5, 1.5), vy: rnd(2, 4), vz: rnd(-1.5, 1.5), type: P_TYPE.SMOKE,
      s0: rnd(2.5, 4), s1: rnd(9, 14), life: rnd(5, 8), c0: [0.08, 0.075, 0.07], c1: [0.24, 0.23, 0.22], a: 0.8, drag: 0.9, fadeIn: 0.02 });
  }
  catSteam(x, y, z) {
    this.spawn({ x: x + rnd(-1, 1), y: y + 0.3, z: z + rnd(-1, 1), vx: rnd(-1, 1), vy: rnd(1.5, 3.5), vz: rnd(-1, 1), type: P_TYPE.SMOKE, s0: 1.5, s1: rnd(6, 9), life: rnd(1.5, 2.5), c0: [0.92, 0.93, 0.94], a: 0.45, drag: 0.8 });
  }
  // a window pane bursting: glinting shards tumbling out and a puff of glitter
  glassShatter(b) {
    const cx = (b.min[0] + b.max[0]) / 2, cy = (b.min[1] + b.max[1]) / 2, cz = (b.min[2] + b.max[2]) / 2;
    const sx = b.max[0] - b.min[0], sy = b.max[1] - b.min[1], sz = b.max[2] - b.min[2];
    for (let i = 0; i < 16; i++) {
      const x = cx + (Math.random() - 0.5) * sx, y = cy + (Math.random() - 0.5) * sy, z = cz + (Math.random() - 0.5) * sz;
      const s = rnd(0.03, 0.09);
      this.chunk(x, y, z, rnd(-1.5, 1.5) * (sz > sx ? 1 : 0.3), rnd(-0.5, 1.2), rnd(-1.5, 1.5) * (sx > sz ? 1 : 0.3), s, s * rnd(0.6, 1.2), 0.008, [0.6, 0.7, 0.68], MAT.METAL, rnd(1.5, 3));
    }
    for (let i = 0; i < 10; i++) this.spawn({ x: cx + (Math.random() - 0.5) * sx, y: cy + (Math.random() - 0.5) * sy, z: cz + (Math.random() - 0.5) * sz, vx: rnd(-0.8, 0.8), vy: rnd(-1.5, 0.3), vz: rnd(-0.8, 0.8), type: P_TYPE.STAR, add: 1, s0: 0.05, s1: 0.02, life: rnd(0.2, 0.5), c0: [2, 2.2, 2.2], grav: -6 });
  }
  // a lamp's glass shot out: a few small shards dropping from it, a glitter, and (lit) the filament's last spark
  lampShatter(x, y, z, lit) {
    for (let i = 0; i < 7; i++) {
      const s = rnd(0.02, 0.05);
      this.chunk(x + rnd(-0.1, 0.1), y + rnd(-0.06, 0.06), z + rnd(-0.1, 0.1), rnd(-1, 1), rnd(-0.6, 0.8), rnd(-1, 1), s, s * rnd(0.6, 1.2), 0.006, [0.6, 0.7, 0.68], MAT.METAL, rnd(1.2, 2.4));
    }
    for (let i = 0; i < 6; i++) this.spawn({ x: x + rnd(-0.1, 0.1), y, z: z + rnd(-0.1, 0.1), vx: rnd(-0.7, 0.7), vy: rnd(-1.2, 0.4), vz: rnd(-0.7, 0.7), type: P_TYPE.STAR, add: 1, s0: 0.04, s1: 0.015, life: rnd(0.2, 0.45), c0: [2, 2.2, 2.2], grav: -6 });
    if (lit) for (let i = 0; i < 5; i++) this.spawn({ x, y, z, vx: rnd(-2, 2), vy: rnd(-0.5, 1.5), vz: rnd(-2, 2), type: P_TYPE.STAR, add: 1, s0: 0.05, s1: 0.01, life: rnd(0.15, 0.35), c0: [3, 2.4, 1.2], grav: -9 });
  }
  // ground-hugging dust ring pushed out by a blast wave
  blastRing(x, y, z, k = 1) {
    const n = Math.round(18 * k);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + rnd(-0.1, 0.1), v = rnd(9, 14) * k;
      this.spawn({ x: x + Math.cos(a) * 0.8, y: y + 0.25, z: z + Math.sin(a) * 0.8, vx: Math.cos(a) * v, vy: rnd(0.2, 0.8), vz: Math.sin(a) * v, type: P_TYPE.SMOKE,
        s0: 0.6 * k, s1: rnd(2.5, 3.8) * k, life: rnd(0.9, 1.5), c0: [0.5, 0.44, 0.34], a: 0.45, drag: 3.2 });
    }
  }
  // sideways-sliding tyres throw a fan of dust
  skidDust(x, y, z, vx, vz, k) {
    this.spawn({ x, y: y + 0.15, z, vx: vx * 0.25 + rnd(-0.8, 0.8), vy: rnd(0.4, 1.4), vz: vz * 0.25 + rnd(-0.8, 0.8), type: P_TYPE.SMOKE, s0: 0.5, s1: 2.6 + k, life: rnd(1.2, 2.2), c0: [0.5, 0.44, 0.34], a: 0.4 * k, drag: 1.4 });
  }
  // how much light a puff gets by where it lies in its cloud (its offset from the middle, r the cloud's reach): the side
  // toward the sun and the top bright, the far side and the foot in the cloud's own shade. Its puffs alone, each shaded
  // as a ball (PART_VS), average out to a flat white shape. sun: toward it, set each frame (main.js)
  puffLight(ox, oy, oz, r) {
    const S = this.sun, d = S ? (ox * S[0] + oy * S[1] + oz * S[2]) / r : 0;
    return 0.78 + 0.34 * Math.max(-1, Math.min(1, d + (oy / r) * 0.5));
  }
  // a smoke grenade's screen (SMOKE): one big slow puff somewhere in the cloud of radius r round (x, y, z) - flatter
  // than wide, drifting with the wind - kept whatever the effect level (keep: it hides soldiers from everyone alike), and
  // full size however near the camera (uncapped: relief's size cap had left a struggling machine seeing through it)
  smokeScreen(x, y, z, r, wind) {
    const a = Math.random() * Math.PI * 2, d = Math.sqrt(Math.random()) * r * 0.9, ox = Math.cos(a) * d, oy = rnd(-0.55, 0.45) * r * 0.5, oz = Math.sin(a) * d;
    const k = this.puffLight(ox, oy, oz, r * 0.9);
    this.spawn({ x: x + ox, y: y + oy, z: z + oz, vx: (wind?.[0] || 0) * 0.1 + rnd(-0.2, 0.2), vy: rnd(0.02, 0.2), vz: (wind?.[2] || 0) * 0.1 + rnd(-0.2, 0.2),
      type: P_TYPE.SMOKE, keep: true, uncapped: true, s0: r * 0.8, s1: r * 1.35, life: rnd(5, 7), c0: [0.4 * k, 0.41 * k, 0.41 * k], c1: [0.36 * k, 0.37 * k, 0.37 * k], a: 1.6, drag: 0.6 });   // (few and big: see smokeScreens. a past 1: denser at the edges - measured, a soldier behind one or two puffs shows as little as through the brighter smoke before it; darker at 0.95 he had shown 2-3 times as well)
  }
  // the canister hissing it out: a thick jet from the ground
  smokeJet(x, y, z) {
    this.spawn({ x, y: y + 0.1, z, vx: rnd(-0.6, 0.6), vy: rnd(1.5, 2.8), vz: rnd(-0.6, 0.6), type: P_TYPE.SMOKE, keep: true, s0: 0.3, s1: 2.4, life: rnd(1.2, 2), c0: [0.4, 0.41, 0.41], a: 0.7, drag: 1.2 });
  }
  // a hurt engine: oily dark smoke, thicker as damage grows
  damageSmoke(x, y, z, k) {
    this.spawn({ x, y, z, vx: rnd(-0.3, 0.3), vy: rnd(1.4, 2.6), vz: rnd(-0.3, 0.3), type: P_TYPE.SMOKE, s0: 0.4, s1: 2.2 + k * 2, life: rnd(1.8, 3.2), c0: [0.06, 0.055, 0.05], c1: [0.2, 0.19, 0.18], a: 0.35 + k * 0.3, drag: 0.8 });
  }
  exhaust(x, y, z, k) {
    this.spawn({ x, y, z, vx: rnd(-0.3, 0.3), vy: rnd(1, 2), vz: rnd(-0.3, 0.3), type: P_TYPE.SMOKE, s0: 0.25, s1: 1.4, life: rnd(1, 2), c0: [0.12, 0.12, 0.12], a: 0.3 * k, drag: 1 });
  }
  // rotor downwash hitting the ground: a dust ring blasting outward (spray over water), grit and leaves flung
  // out when the helicopter is low
  downwash(x, y, z, strength, water = false, wet = 0) {
    const a = Math.random() * Math.PI * 2, r = rnd(1.5, 5.5), sp = rnd(7, 13) * strength;
    const c = water ? [0.75, 0.8, 0.82] : wet > 0.5 ? [0.32, 0.28, 0.22] : [0.52, 0.46, 0.36];
    this.spawn({ x: x + Math.cos(a) * r, y: y + 0.25, z: z + Math.sin(a) * r, vx: Math.cos(a) * sp, vy: rnd(0.3, 1.6) * (water ? 1.6 : 1), vz: Math.sin(a) * sp, type: P_TYPE.SMOKE,
      s0: 0.6 + strength * 0.6, s1: rnd(2.5, 4.5) * (0.6 + strength * 0.6), life: rnd(1.0, 2.2), c0: c, a: (water ? 0.3 : 0.42) * (0.4 + strength * 0.6), drag: 1.5 });
    if (!water && strength > 0.55 && Math.random() < 0.35 * strength) {   // grit, dry grass and leaves
      const g = rnd(0.02, 0.06), col = Math.random() < 0.5 ? [0.3, 0.27, 0.15] : [0.36, 0.3, 0.2];
      this.chunk(x + Math.cos(a) * r, y + 0.1, z + Math.sin(a) * r, Math.cos(a) * sp * 0.9, rnd(1.5, 4), Math.sin(a) * sp * 0.9, g, g * 0.3, g, col, MAT.CLOTH, rnd(1, 2));
    }
  }
  cannonBlast(x, y, z, dx, dy, dz) {
    this.light(x + dx, y + dy, z + dz, 25, 1, 0.6, 0.3, 30, 0.12);
    let sx = -dz, sz = dx; const h = Math.hypot(sx, sz) || 1; sx /= h; sz /= h;   // (across the barrel, level)
    this.part(x + dx * 0.3, y + dy * 0.3, z + dz * 0.3, 0, 0, 0, P_TYPE.STAR, 1, 0.9, 1.7, 0.08, CN_STAR, CN_FIRE1, 1, 0, 0);
    this.part(x + dx, y + dy, z + dz, 0, 0, 0, P_TYPE.GLOW, 1, 3.4, 2, 0.11, CN_GLOW, null, 1, 0, 0);
    // a ragged ball of burning gas driven out ahead, reddening as it goes, and a jet of it out of each side of the brake
    for (let i = 0; i < 8; i++) {
      const k = i / 7, v = 5 + k * 22 + rnd(-2, 2), side = i < 4 ? 0 : (i & 1 ? 1 : -1) * rnd(3, 7);
      this.part(x + dx * (0.3 + k * 1.2), y + dy * (0.3 + k * 1.2), z + dz * (0.3 + k * 1.2), dx * v + sx * side + rnd(-1.5, 1.5), dy * v + rnd(-1, 2), dz * v + sz * side + rnd(-1.5, 1.5), P_TYPE.SMOKE, 1, rnd(0.45, 0.7), rnd(0.9, 1.4), rnd(0.09, 0.17), CN_FIRE, CN_FIRE1, 1, 4, 0);
    }
    for (let i = 0; i < 14; i++) {
      const a = Math.random() * Math.PI * 2, v = rnd(2, 6);
      this.spawn({ x: x + dx * 0.4, y: y + dy * 0.4, z: z + dz * 0.4, vx: dx * rnd(4, 14) + Math.cos(a) * v, vy: dy * 6 + Math.sin(a) * v * 0.5, vz: dz * rnd(4, 14) + Math.sin(a) * v,
        type: P_TYPE.SMOKE, s0: 0.6, s1: rnd(2.5, 4), life: rnd(1.5, 3), c0: [0.4, 0.38, 0.35], a: 0.55, drag: 2.5 });
    }
  }
  // Fire: layered additive flame tongues (shrinking as they rise, yellow -> orange -> deep red),
  // a hot core at the base, drifting embers and a flickering firelight. Call every frame; k = size/intensity.
  fire(x, y, z, k, dt, light = true) {
    if (k <= 0.02) return;
    const spread = 0.25 + 0.5 * k;
    let n = 18 * k * dt + Math.random();
    for (; n >= 1; n--) {   // flame tongues: narrow, fast-rising, shrinking, yellow -> orange -> deep red
      const r = Math.sqrt(Math.random()) * spread, a = Math.random() * Math.PI * 2;
      this.spawn({ x: x + Math.cos(a) * r, y: y + Math.random() * 0.2, z: z + Math.sin(a) * r, vx: rnd(-0.15, 0.15), vy: rnd(0.9, 1.6) * (0.75 + 0.4 * k), vz: rnd(-0.15, 0.15),
        type: P_TYPE.SMOKE, add: 1, s0: rnd(0.16, 0.26) * (0.7 + 0.4 * k), s1: 0.03, stretch: rnd(0.16, 0.28) * (0.7 + 0.4 * k), life: rnd(0.35, 0.6),
        c0: [2.6, 0.95, 0.16], c1: [0.55, 0.06, 0.01], a: 0.85, drag: 0.6, grav: 1.4, fadeIn: 0.1 });
    }
    let c = 8 * k * dt + Math.random();
    for (; c >= 1; c--) {   // hot core at the base
      this.spawn({ x: x + rnd(-0.2, 0.2) * k, y: y + 0.05, z: z + rnd(-0.2, 0.2) * k, vy: rnd(0.8, 1.4), type: P_TYPE.SMOKE, add: 1,
        s0: rnd(0.25, 0.4) * (0.7 + 0.3 * k), s1: 0.12, life: rnd(0.25, 0.4), c0: [3.6, 1.9, 0.5], c1: [1.2, 0.3, 0.05], a: 0.75, drag: 1, fadeIn: 0.1 });
    }
    if (Math.random() < 5 * k * dt) {   // embers riding the heat
      this.spawn({ x: x + rnd(-0.5, 0.5) * k, y: y + 0.6, z: z + rnd(-0.5, 0.5) * k, vx: rnd(-0.7, 0.7), vy: rnd(2.5, 5), vz: rnd(-0.7, 0.7), type: P_TYPE.STREAK, add: 1,
        s0: 0.01, stretch: 0.025, life: rnd(1, 2.2), c0: [4, 1.5, 0.3], c1: [0.8, 0.1, 0.01], a: 0.9, grav: 0.4, drag: 0.4 });
    }
    if (light && Math.random() < dt * 20) {
      const f = 0.75 + 0.25 * Math.sin(performance.now() * 0.02 + x) + rnd(-0.15, 0.15);
      this.light(x, y + 1.2, z, 9 + 5 * k, 1, 0.5, 0.16, (1.6 + 1.4 * k) * f, 0.08);
    }
  }
  lightningBolt(x, z, groundY, seed) {
    let px = x + (seed % 7 - 3) * 6, py = 160, pz = z + ((seed >> 3) % 7 - 3) * 6;
    const segs = 22;
    for (let i = 0; i < segs; i++) {
      const ny = py - (py - groundY) / (segs - i);
      const nx = px + rnd(-6, 6) * (1 - i / segs) + (x - px) * 0.15, nz = pz + rnd(-6, 6) * (1 - i / segs) + (z - pz) * 0.15;
      const cx = (px + nx) / 2, cy = (py + ny) / 2, cz = (pz + nz) / 2;
      const len = Math.hypot(nx - px, ny - py, nz - pz);
      this.spawn({ x: cx, y: cy, z: cz, vx: (nx - px) * 1e-3, vy: (ny - py) * 1e-3, vz: (nz - pz) * 1e-3, type: P_TYPE.STREAK, add: 1, s0: 0.35, life: 0.22, stretch: len * 0.55, c0: [30, 32, 45] });
      if (Math.random() < 0.25 && i < segs - 4) {
        const bx = nx + rnd(-10, 10), by = ny - rnd(5, 15), bz = nz + rnd(-10, 10);
        this.spawn({ x: (nx + bx) / 2, y: (ny + by) / 2, z: (nz + bz) / 2, vx: (bx - nx) * 1e-3, vy: (by - ny) * 1e-3, vz: (bz - nz) * 1e-3, type: P_TYPE.STREAK, add: 1, s0: 0.15, life: 0.18, stretch: Math.hypot(bx - nx, by - ny, bz - nz) * 0.55, c0: [15, 16, 25] });
      }
      px = nx; py = ny; pz = nz;
    }
    this.light(x, groundY + 20, z, 140, 0.8, 0.85, 1.0, 25, 0.35);
  }
  shellTrail(x, y, z) {
    this.spawn({ x, y, z, type: P_TYPE.GLOW, add: 1, s0: 0.35, s1: 0.1, life: 0.06, c0: [12, 8, 4] });
  }

  // ---------------- update ----------------
  // Storm debris: leaves, scraps of paper and grit swept along by the wind (k = 0..1 storm strength). Spawned upwind
  // of the viewer so it streams across the view; heavy rain adds sheets of spray blowing low over the ground.
  windDebris(dt, eye, wind, k, rain) {
    if (k <= 0 || !this.ambient || !this.weatherSlots) return;
    const ws = wind[2], dx = wind[0], dz = wind[1];
    let n = k * 80 * dt * this.ambient; this._wdAcc = (this._wdAcc || 0) + n - Math.floor(n); n = Math.floor(n);
    if (this._wdAcc >= 1) { n++; this._wdAcc -= 1; }
    n = Math.min(n, this.weatherSlots);
    for (let i = 0; i < n; i++) {
      const along = rnd(-28, 16), across = rnd(-20, 20);
      const x = eye[0] + dx * along - dz * across, z = eye[2] + dz * along + dx * across;
      const g = this.map.heightAt(x, z);
      if (g < -0.2) continue;
      const r = Math.random(), lo = Math.random() < 0.6;
      const y = Math.max(g, 0) + (lo ? rnd(0.05, 1.5) : rnd(1.5, 9));
      const v = ws * rnd(0.6, 1.05);
      let o;
      let type = P_TYPE.FLAKE;
      if (r < 0.6) {        // leaves: fresh green torn off and autumn ones swept up off the ground
        const c = Math.random() < 0.35 ? [rnd(0.16, 0.26), rnd(0.22, 0.3), 0.07] : LEAF_COLS[Math.floor(Math.random() * LEAF_COLS.length)];
        o = { s0: rnd(0.07, 0.12), c0: c, grav: -1.6, life: rnd(5, 8) }; type = P_TYPE.LEAF;
      } else if (r < 0.66) { // paper and cloth scraps
        const t = rnd(0.62, 0.8);
        o = { s0: rnd(0.09, 0.17), c0: [t, t * 0.97, t * 0.88], grav: -1.1, life: rnd(4, 8) };
      } else {              // grit and twigs: small, dark, quick to fall
        const t = rnd(0.16, 0.3);
        o = { s0: rnd(0.025, 0.05), c0: [t, t * 0.85, t * 0.65], grav: -4, life: rnd(2, 4) };
      }
      this.spawn({ x, y, z, vx: dx * v, vy: rnd(-0.5, 1.5), vz: dz * v, type, a: 1, rv: rnd(-14, 14), ...o, s1: o.s0, weather: true });
    }
    if (rain > 0.3 && this.weatherSlots > 0 && Math.random() < k * rain * dt * 5 * this.ambient) {   // wind-driven spray sheets
      const along = rnd(-35, -10), across = rnd(-20, 20);
      const x = eye[0] + dx * along - dz * across, z = eye[2] + dz * along + dx * across;
      const g = Math.max(this.map.heightAt(x, z), 0);
      this.spawn({ x, y: g + rnd(0.5, 2.5), z, vx: dx * ws * 1.05, vy: 0.2, vz: dz * ws * 1.05, type: P_TYPE.SMOKE, s0: rnd(2, 3.5), s1: rnd(7, 11), life: rnd(2.5, 3.5),
        c0: [0.62, 0.65, 0.68], a: 0.07 * rain, fadeIn: 0.35, weather: true });
    }
  }

  update(dt, wind = null) {
    const map = this.map;
    const wx = wind ? wind[0] * wind[2] : 0, wz = wind ? wind[1] * wind[2] : 0;
    const wk = 1 - Math.exp(-dt * 0.6), fk = 1 - Math.exp(-dt * 2.2);
    const T = (this.t = (this.t || 0) + dt), ws = wind ? wind[2] : 0;
    const S = this.rows, F = this.flags, D = this.data, end = this.end;
    let excessWeather = Math.max(0, this.weatherCount - this.weatherBudget), keepN = 0, sceneN = 0, o = 0, drag = 0, dr = 1;
    for (let i = 0; i < end; i++) {
      const f = F[i];
      if (f & GONE) continue;
      const q = i * ROW, life = S[q + LIFE] + dt;
      if (life >= S[q + MAX] || (f & WEATHER && excessWeather > 0)) {
        if (f & WEATHER) { this.weatherCount--; if (excessWeather > 0) excessWeather--; }
        F[i] = GONE; this.n--;
        continue;
      }
      S[q + LIFE] = life;
      if (f & KEEP) { if (f & SCENE) sceneN++; else keepN++; }
      const type = S[q + TYPE];
      let x = S[q + X], y = S[q + Y], z = S[q + Z], vx = S[q + VX], vy = S[q + VY], vz = S[q + VZ];
      if (type === P_TYPE.FLAKE || type === P_TYPE.LEAF) {
        // carried by a gusty, swirling wind; settles, skids along the ground and gets picked up again
        const ph = S[q + SEED] * 6.283;
        const gust = 0.75 + 0.35 * Math.sin(T * 0.9 + x * 0.05 + ph) * Math.sin(T * 0.37 + z * 0.04);
        const tx = wx * gust + Math.sin(z * 0.35 + T * 1.7 + ph) * ws * 0.28;
        const tz = wz * gust + Math.cos(x * 0.31 - T * 1.3 + ph) * ws * 0.28;
        const ty = Math.sin(x * 0.2 + z * 0.23 + T * 2.1 + ph) * ws * 0.14;
        vx += (tx - vx) * fk; vz += (tz - vz) * fk; vy += (ty - vy) * fk * 0.5 + S[q + GRAV] * dt;
        x += vx * dt; y += vy * dt; z += vz * dt;
        S[q + ROT] += S[q + RV] * dt;
        const g = Math.max(map.heightAt(x, z), 0) + 0.02;
        if (y < g) {
          y = g; vy = Math.abs(vy) * 0.15; vx *= 0.9; vz *= 0.9; S[q + RV] *= 0.9;
          if (Math.random() < dt * ws * 0.12) { vy = rnd(1.5, 4.5); S[q + RV] = rnd(-16, 16); }
        }
      } else {
        if (S[q + DRAG] !== drag) { drag = S[q + DRAG]; dr = Math.exp(-drag * dt); }   // (those beside each other mostly come of one recipe)
        const grav = S[q + GRAV];
        vx *= dr; vy *= dr; vz *= dr;
        if (type === P_TYPE.SMOKE && !S[q + ADD]) { vx += (wx - vx) * wk * 0.7; vz += (wz - vz) * wk * 0.7; }
        vy += grav * dt;
        x += vx * dt; y += vy * dt; z += vz * dt;
        S[q + ROT] += S[q + RV] * dt;
        if (grav < -1 && type === P_TYPE.STREAK) { const g = map.heightAt(x, z); if (y < g) { y = g; vy *= -0.3; vx *= 0.5; vz *= 0.5; } }
      }
      S[q + X] = x; S[q + Y] = y; S[q + Z] = z; S[q + VX] = vx; S[q + VY] = vy; S[q + VZ] = vz;
      pack(S, q, D, o); o += PART_STRIDE;   // (while its row is at hand)
    }
    this.stale = false; this.keepN = keepN; this.sceneN = sceneN;
    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i];
      d.life -= dt;
      if (d.life <= 0) { this.debris.splice(i, 1); continue; }
      if (d.falling) {
        d.vy -= 9.81 * dt;
        d.x += d.vx * dt; d.y += d.vy * dt; d.z += d.vz * dt;
        d.yaw += d.wy * dt; d.pitch += d.wp * dt; d.roll += d.wr * dt;
        // land on terrain or on anything still standing beneath the block's footprint
        const hx = d.sx * 0.45, hz = d.sz * 0.45, bottom = d.y - d.sy * 0.5;
        let floor = Math.max(map.heightAt(d.x - hx, d.z - hz), map.heightAt(d.x + hx, d.z + hz), map.heightAt(d.x, d.z));
        const hits = map.queryBoxes(d.x - hx, bottom - 0.3, d.z - hz, d.x + hx, d.y, d.z + hz, this._tmp || (this._tmp = []));
        for (const b of hits) if (b.kind !== 5 && map.alive[b.id] && b.max[1] <= bottom + 0.35) floor = Math.max(floor, b.max[1]);
        if (bottom <= floor) {
          const hb = { min: [d.x - d.sx / 2, floor, d.z - d.sz / 2], max: [d.x + d.sx / 2, floor + d.sy, d.z + d.sz / 2], kind: d.kind, color: d.color };
          this.destroyBlock(hb, 0); this.landDust(d, floor);
          this.landed.push({ x: d.x, y: floor, z: d.z, k: Math.min(1, -d.vy / 8) });
          this.debris.splice(i, 1);
        }
        continue;
      }
      if (d.rest) continue;
      d.vy -= 18 * dt;
      d.x += d.vx * dt; d.y += d.vy * dt; d.z += d.vz * dt;
      d.yaw += d.wy * dt; d.pitch += d.wp * dt;
      let floor = map.heightAt(d.x, d.z);
      const hits = map.queryBoxes(d.x - 0.02, d.y - 0.02, d.z - 0.02, d.x + 0.02, d.y + 0.02, d.z + 0.02, this._tmp || (this._tmp = []));
      for (const b of hits) if (b.kind !== 5) floor = Math.max(floor, b.max[1]);
      const hh = Math.min(d.sx, d.sy, d.sz) * 0.5;
      const spinDrag = Math.exp(-dt * 0.6); d.wy *= spinDrag; d.wp *= spinDrag;   // tumbling slows in the air too
      if (d.y - hh < floor) {
        d.y = floor + hh;
        d.bounces = (d.bounces || 0) + 1;
        // settled: slow enough to stay down (what one frame of gravity adds doesn't count: a long frame would otherwise
        // bounce it in place for ever, spinning), or it has bounced enough
        if (Math.abs(d.vy) < 1.2 + 18 * dt || d.bounces > 6) {
          d.vy = 0; d.vx *= 0.6; d.vz *= 0.6; d.wy *= 0.5; d.wp *= 0.5;
          if (Math.hypot(d.vx, d.vz) < 0.2 || d.bounces > 12) { d.rest = true; d.wy = d.wp = 0; d.pitch = Math.round(d.pitch / (Math.PI / 2)) * (Math.PI / 2); }
        } else { d.vy = -d.vy * 0.3; d.vx *= 0.65; d.vz *= 0.65; d.wy *= 0.6; d.wp *= 0.6; }
      }
    }
    for (let i = this.lights.length - 1; i >= 0; i--) {
      const L = this.lights[i];
      L.life -= dt;
      if (L.life <= 0) { this.lights.splice(i, 1); continue; }
      L.i = L.i0 * (L.life / L.max);
    }
    // craters slowly fade
    for (let i = 0; i < 24; i++) if (this.craters[i * 4 + 3] > 0.25) this.craters[i * 4 + 3] -= dt * 0.004;

    // pack
    // the rubble's dust, spawned since; all of them again where one had to give way to it, or the rows were closed up under it
    if (this.stale) o = 0;
    for (let i = this.stale ? 0 : end; i < this.end; i++) if (!(F[i] & GONE)) { pack(S, i * ROW, D, o); o += PART_STRIDE; }
    this.count = this.n;
    if (this.end - this.n > 64 + (this.n >> 2)) this.close();
  }

  // Debris instances written into dyn box array; returns new count
  writeDebris(arr, n, cap) {
    const m = this.m;
    for (const d of this.debris) {
      if (n >= cap) break;
      const s = d.life < 1 ? d.life : 1, o = n++ * BOX_STRIDE;
      if (d.lies && s === 1) { arr.set(d.lies, o); continue; }   // (come to rest: worked out once)
      mat4.compose(m, d.x, d.y - (1 - s) * 0.1, d.z, d.yaw, d.pitch, d.roll, d.sx, d.sy, d.sz);
      if (d.kx) for (let k = 0; k < 3; k++) m[4 + k] += m[k] * d.kx + m[8 + k] * d.kz;
      arr.set(m, o);
      arr[o + 16] = d.color[0]; arr[o + 17] = d.color[1]; arr[o + 18] = d.color[2]; arr[o + 19] = d.mat;
      if (d.rest && s === 1) d.lies = arr.slice(o, o + BOX_STRIDE);
    }
    return n;
  }
}
