// The coast's ruined castle and the outlook (a base map's layout.castle / layout.outlook; shared/map.js calls these with
// its context). Modelled on the great headland castles - Tantallon's single landward front across the neck, Dunluce's
// bridge over the chasm, Dunstanburgh's twin-towered gatehouse: a high, thick curtain facing the land with round
// towers at its ends and a gatehouse of two round towers over a passage a jeep takes but a tank doesn't; on the sea
// sides only a low curtain along the cliff's edge (a stretch of it gone with the cliff); a tower house keep split open
// down one side, with a floor still in it; the hall's foundations and one gable standing. Ruined as real ruins are:
// the corners and the towers stand longest, the middle of a wall face comes down in long sloping runs, two breaches
// down to rubble, tumbled stones at the feet of what fell, hardly a merlon left.
//
// Everything is stone blocks in courses with no building (span 0: each rests on the one below, a column comes down
// when its base goes). A wall can run any way: its blocks share a frame turned to it (shared/frames.js), so a round
// tower is a ring of turned wall segments and the sea curtain follows the cliff. Lintels, floors, stairs and the
// gate's vault are indestructible. The boxes are drawn as fieldstone (surface 'castle'); the client needs nothing of
// its own. Server-side, deterministic like all generation.
import { mulberry32, fbm, clamp, smoothstep } from '../../fieldkit/core/math.js';
import { frameAbout, worldBounds, toWorldX, toWorldZ } from '../frames.js';

const COL = 2, HP = { block: 320, merlon: 110, rubble: 120 };

export function castleBuilder(ctx) {
  const { addBox, boxes, heightAt, KIND, rects, seed, frames, heights, N, CELL, HALF, lowered } = ctx;   // (lowered: [node, by] the ground to let down once everything's been put down)
  const rr = mulberry32((seed ^ 0x27d4eb2f) >>> 0);   // (the rubble's own stream)
  const clear = [];   // [x0, z0, x1, z1] in the world: passages, doorways and stairs no rubble falls in
  const inClear = (x, z) => clear.some((r) => x > r[0] && x < r[2] && z > r[1] && z < r[3]);

  // ---- frames: a local frame with x along (ux, uz) from (ox, oz), z across to its left ((-uz, ux)); an axis-aligned
  // one carries no frame (fr -1)
  const frameOf = (ox, oz, ux, uz) => {
    const L = Math.hypot(ux, uz); ux /= L; uz /= L;
    if (Math.abs(ux - 1) < 1e-12) return { ox, oz, c: 1, s: 0, fr: -1 };
    const f = frameAbout(Math.atan2(-uz, ux), 0, 0, ox, oz), fr = frames.length;
    frames.push({ ox: f.ox, oz: f.oz, c: f.c, s: f.s, yaw: f.yaw });
    return { ox: f.ox, oz: f.oz, c: f.c, s: f.s, fr };
  };
  const wx = (F, x, z) => toWorldX(F, x, z), wz = (F, x, z) => toWorldZ(F, x, z);
  // a box in a frame, local corners
  const lbox = (F, x0, y0, z0, x1, y1, z1, kind, hp, surface = 'castle') => {
    if (x1 < x0) [x0, x1] = [x1, x0];
    if (z1 < z0) [z0, z1] = [z1, z0];
    let id;
    if (F.fr < 0) id = addBox(F.ox + x0, y0, F.oz + z0, F.ox + x1, y1, F.oz + z1, kind, hp);
    else {
      const lmin = [x0, y0, z0], lmax = [x1, y1, z1], [mn, mx] = worldBounds(F, lmin, lmax);
      id = addBox(mn[0], mn[1], mn[2], mx[0], mx[1], mx[2], kind, hp);
      Object.assign(boxes[id], { fr: F.fr, lmin, lmax });
    }
    const b = boxes[id];
    b.surface = surface;
    if (kind === KIND.WALL) b.span = 0;
    return id;
  };
  const block = (F, x0, y0, z0, x1, y1, z1, hp = HP.block) => lbox(F, x0, y0, z0, x1, y1, z1, KIND.WALL, hp);
  const fixed = (F, x0, y0, z0, x1, y1, z1, surface = 'castle') => lbox(F, x0, y0, z0, x1, y1, z1, KIND.LANDMARK, 0, surface);
  const groundL = (F, x, z) => heightAt(wx(F, x, z), wz(F, x, z));
  const lowestL = (F, x0, z0, x1, z1) => {
    let g = Infinity;
    for (const fx of [0, 0.5, 1]) for (const fz of [0, 0.5, 1]) g = Math.min(g, groundL(F, x0 + (x1 - x0) * fx, z0 + (z1 - z0) * fz));
    return g;
  };
  const boundsL = (F, x0, z0, x1, z1) => (F.fr < 0 ? [[F.ox + Math.min(x0, x1), 0, F.oz + Math.min(z0, z1)], [F.ox + Math.max(x0, x1), 0, F.oz + Math.max(z0, z1)]] : worldBounds(F, [Math.min(x0, x1), 0, Math.min(z0, z1)], [Math.max(x0, x1), 0, Math.max(z0, z1)]));   // a local rectangle's in the world
  const keepOut = (F, x0, z0, x1, z1, m = 0.5) => {   // its footprint into rects (world bounds)
    const [mn, mx] = boundsL(F, x0, z0, x1, z1);
    rects.push([mn[0] - m, mn[2] - m, mx[0] + m, mx[2] + m]);
  };
  const clearL = (F, x0, z0, x1, z1) => {
    const [mn, mx] = boundsL(F, x0, z0, x1, z1);
    clear.push([mn[0], mn[2], mx[0], mx[2]]);
  };

  // A column of stone in frame F over the local rectangle, from below the ground up to y1, in courses of `course` m
  // (the first from below the ground to the first course line over y0); holes: [ya, yb] left open (windows, doors -
  // what's over a hole stands on a lintel). Where the ground under its middle has fallen far below y0 (the cliff's
  // edge), it's gone with it.
  const column = (F, x0, z0, x1, z1, y0, y1, { hp = HP.block, course = 1.2, holes = null, lintels = true } = {}) => {
    const gm = groundL(F, (x0 + x1) / 2, (z0 + z1) / 2);
    if (gm < y0 - 3) return;
    const g = Math.max(lowestL(F, x0, z0, x1, z1), y0 - 4) - 0.4;
    if (y1 <= g + 0.3) return;
    const cuts = [];
    for (let c = Math.max(y0 + course, g + 0.6); c < y1 - 0.4; c += course) cuts.push(c);
    for (const [a, b] of holes ?? []) cuts.push(a, b);
    cuts.push(y1);
    for (let i = cuts.length - 1; i >= 0; i--) if (cuts[i] > y1) cuts.splice(i, 1);
    cuts.sort((p, q) => p - q);
    let y = g;
    for (const c of cuts) {
      if (c <= y + 0.05) continue;
      const mid = (y + c) / 2, hole = holes?.find(([a, b]) => mid > a && mid < b);
      if (hole) {
        if (lintels && hole[1] < y1 - 0.3) { fixed(F, x0, hole[1], z0, x1, Math.min(y1, hole[1] + 0.6), z1); y = Math.min(y1, hole[1] + 0.6); continue; }
      } else block(F, x0, y, z0, x1, c, z1, hp);
      y = c;
    }
  };

  // Tumbled stones at a wall's foot (frame F; along u0..u1 at its outer face z 0 and inner face z t), as many as `lost`
  // (0..1) of it fell; a breach (`heap`) gets a slope of blocks over its gap you can climb, a course a step
  const tumble = (F, u0, u1, t, y0, lost, heap = 0) => {
    const n = Math.floor(lost * 3 + rr() * 0.8);
    for (let q = 0; q < n; q++) {
      const sz = 0.5 + rr() * 0.8, um = u0 + (u1 - u0) * rr(), side = rr() < 0.5 ? -1 : 1, vm = (side < 0 ? 0 : t) + side * (0.3 + rr() * 1.2);
      const x = wx(F, um, vm), z = wz(F, um, vm);
      if (inClear(x, z)) continue;
      const g = lowestL(F, um - sz / 2, vm - sz / 2, um + sz / 2, vm + sz / 2) - 0.15;
      block(F, um - sz / 2, g, vm - sz / 2, um + sz / 2, g + sz * (0.55 + rr() * 0.4), vm + sz / 2, HP.rubble);
    }
    if (heap > 0) {   // a breach's rubble slope: rising from the ground either side to `heap` m over the gap's middle
      for (const side of [-1, 1]) for (let s = 0; s < 4; s++) {
        const v0 = side < 0 ? -0.9 * (s + 1) : t + 0.9 * s, v1 = v0 + 0.9, h = heap * (1 - s / 4);
        for (let u = u0 + 0.4; u < u1 - 0.4; u += 1.6) {
          const g = lowestL(F, u, v0, u + 1.5, v1) - 0.2, top = y0 + h * (0.75 + 0.25 * rr()) * (1 - Math.abs((u + 0.8 - (u0 + u1) / 2) / ((u1 - u0) / 2 + 1)) * 0.5);
          if (top > g + 0.4) block(F, u, g, v0, Math.min(u1 - 0.4, u + 1.5), top, v1, HP.rubble);
        }
      }
      for (let u = u0 + 0.3; u < u1 - 0.3; u += 1.6) {   // and over the wall's own line
        const g = lowestL(F, u, 0, u + 1.5, t) - 0.2, top = y0 + heap * (0.9 + 0.2 * rr());
        if (top > g + 0.4) block(F, u, g, 0, Math.min(u1 - 0.3, u + 1.5), top, t, HP.rubble);
      }
    }
  };

  // A ruin profile along a wall, u 0..1 over its length L: height share 0..1. Its ends stand (the corners are the
  // strongest part), its face comes down in long sloping runs (a wander ~`span` m long); `breaches`: [[u0, u1]] down
  // to rubble; `floor`: the lowest share it falls to outside them
  const profile = ({ salt, L, span = 16, floor = 0.35, ends = 0.1, breaches = [], low = 1 }) => (u) => {
    if (breaches.some(([a, b]) => u > a && u < b)) return 0;
    const n = fbm(u * L / span + salt * 7.3, salt * 1.7, seed + 301, 3);   // ~0.2..0.8
    let k = clamp(floor + (1 - floor) * smoothstep(0.32, 0.68, n), floor, 1) * low;
    const e = Math.min(u, 1 - u) * L;
    k = Math.max(k, 1 - smoothstep(0, Math.max(2, ends * L), e) * (1 - k));   // (the corners: full height, easing down off them)
    for (const [a, b] of breaches) {   // (a breach's sides break down toward it)
      const d = Math.min(Math.abs(u - a), Math.abs(u - b)) * L;
      if (d < 3.5) k = Math.min(k, 0.3 + 0.7 * d / 3.5);
    }
    return k;
  };

  // A straight wall from (ax, az) to (bx, bz), `t` thick on the side of `inside` (a point within), its outer face on
  // the line, H over y0 where whole. ruin(u) its height share; gaps: [[s0, s1]] in metres along it, left open with a
  // lintel or vault over them at `lintel` m if given; holes(s) -> [[ya, yb]] (windows); merlons where whole if
  // `merlons`; `course`. Returns its frame and length.
  const wall = ({ ax, az, bx, bz, t, inside, y0, H, ruin = () => 1, gaps = [], lintel = 0, holes = null, merlons = false, course = 1.2, rubble = true, parapet = 0 }) => {
    let ux = bx - ax, uz = bz - az;
    const L = Math.hypot(ux, uz);
    ux /= L; uz /= L;
    if (inside && (inside[0] - ax) * -uz + (inside[1] - az) * ux < 0) return wall({ ax: bx, az: bz, bx: ax, bz: az, t, inside, y0, H, ruin: (u) => ruin(1 - u), gaps: gaps.map(([a, b]) => [L - b, L - a]), lintel, holes: holes && ((s) => holes(L - s)), merlons, course, rubble, parapet });
    const F = frameOf(ax, az, ux, uz), n = Math.max(1, Math.round(L / COL)), cw = L / n;
    for (let k = 0; k < n; k++) {
      const s0 = k * cw, s1 = s0 + cw, r = ruin((s0 + s1) / 2 / L);
      const jag = (rr() - 0.5) * Math.min(3, H * 0.25) + (rr() < 0.1 ? -Math.min(5, H * 0.35) : rr() < 0.08 ? Math.min(2.5, H * 0.2) : 0);
      const h = r >= 0.999 ? H : r <= 0 ? 0 : clamp(H * r + jag, 0.6, H);
      const pieces = [];
      let at = s0;
      for (const [a, b] of [...gaps].sort((p, q) => p[0] - q[0])) {
        if (b <= s0 || a >= s1) continue;
        if (a > at) pieces.push([at, a]);
        at = Math.max(at, b);
      }
      if (at < s1) pieces.push([at, s1]);
      for (const [p0, p1] of pieces) if (p1 - p0 > 0.15) column(F, p0, 0, p1, t, y0, y0 + h, { course, holes: holes?.((p0 + p1) / 2) });
      if (h >= H - 0.01 && parapet && pieces.length) for (const [p0, p1] of pieces) {   // a parapet on the outer edge of the wall walk (where whole: rarely)
        if (merlons) block(F, p0 + (p1 - p0) * 0.22, y0 + H, 0, p1 - (p1 - p0) * 0.22, y0 + H + parapet, 0.9, HP.merlon);
        else block(F, p0, y0 + H, 0, p1, y0 + H + parapet, 0.9, HP.merlon);
      }
      if (rubble && h < H - 0.1) tumble(F, s0, s1, t, y0, (H - h) / H * Math.min(1, H / 6), r === 0 ? Math.min(3, H * 0.3) : 0);
    }
    if (lintel) for (const [a, b] of gaps) fixed(F, a - 0.3, y0 + lintel, 0, b + 0.3, y0 + lintel + 1.0, t);
    keepOut(F, 0, 0, L, t);
    return { F, L };
  };

  // A round tower: a ring of `n` wall segments (each turned to face out), radius R to its outer face, walls t thick,
  // standing H over y0 where whole; broken diagonally - full height toward angle `hi` (radians from +x toward +z),
  // `low` of it on the far side; `split`: [a0, a1] an arc of it fallen down to `splitLow` m; a doorway toward angle
  // `door` (2.4 m high); windows (holes) at `win` heights in segments toward `winAt` angles
  const roundTower = ({ x, z, R, t, y0, H, n = 14, hi = 0, low = 0.6, split = null, splitLow = 2, door = null, win = null, course = 1.2 }) => {
    const chord = 2 * R * Math.sin(Math.PI / n) + 0.06;
    const near = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
    let doorK = -1;
    if (door !== null) { let bd = 9; for (let k = 0; k < n; k++) { const d = near(2 * Math.PI * k / n, door); if (d < bd) { bd = d; doorK = k; } } }
    const lossK = Math.round(n * (0.5 + (hi + Math.PI) / (2 * Math.PI))) % n;   // (the loss: three segments on the far side of the high one)
    for (let k = 0; k < n; k++) {
      const a = 2 * Math.PI * k / n, ca = Math.cos(a), sa = Math.sin(a);
      const F = frameOf(x + R * ca, z + R * sa, -sa, ca);   // (local x along the tangent, local z inward: (-uz, ux) = (-ca, -sa))
      let h = H * (low + (1 - low) * (0.5 + 0.5 * Math.cos(a - hi))) + (rr() - 0.5) * 1.8 + (((k - lossK + n) % n) < 3 ? -4 - (k % 2) * 1.5 : 0);
      if (split && near(a, (split[0] + split[1]) / 2) <= Math.abs(split[1] - split[0]) / 2) h = splitLow + rr() * 1.5;
      h = clamp(h, course, H + 1);
      const holes = [];
      if (k === doorK) holes.push([y0 - 2, y0 + 2.4]);
      if (win && win.at.some((w) => near(a, w) < Math.PI / n)) for (const wy of win.y) holes.push([y0 + wy, y0 + wy + 1.6]);
      column(F, -chord / 2, 0, chord / 2, t, y0, y0 + h, { course, holes: holes.length ? holes : null });
      if (h < H * 0.7) tumble(F, -chord / 2, chord / 2, t, y0, 0.6);
      if (k === doorK) { const xw = wx(F, 0, t / 2), zw = wz(F, 0, t / 2); clear.push([xw - 2.5, zw - 2.5, xw + 2.5, zw + 2.5]); }
    }
    rects.push([x - R - 0.5, z - R - 0.5, x + R + 0.5, z + R + 0.5]);
  };

  // stone stairs in frame F: n steps of `rise` from (x, z) along +x, w wide across +z; each from the ground up to its
  // tread (skipped where the ground stands that high already)
  const stairs = (F, { x, z, n, y0, w = 1.3, run = 0.55, rise = 0.42, dir = 1 }) => {
    for (let k = 0; k < n; k++) {
      const a = x + dir * k * run, b = a + dir * run, top = y0 + rise * (k + 1), g = lowestL(F, Math.min(a, b), z, Math.max(a, b), z + w);
      if (g > top - 0.05) continue;
      fixed(F, a, g - 0.3, z, b, top, z + w);
    }
    clearL(F, x, z - 0.5, x + dir * n * run, z + w + 0.5);
  };

  // ---- the castle round its flag. C: { front: { z, x0, x1 } the landward curtain's outer face (it faces +z, the
  // land), gate: x of the gatehouse's passage, sea: [[x, z]...] the sea curtain's outer face from the front's west end
  // round to its east end, gone: [i] sea legs fallen with the cliff, breach: [{ leg, at, w }], postern: { leg, at },
  // keep: { x0, z0, x1, z1 }, hall: { x0, z0, x1, z1, gable: 'w' | 'e' } }
  function castle(f, C) {
    const y0 = f.y, FZ = C.front.z, inside = [f.x, f.z];
    const out = { flag: f.id, x: f.x, z: f.z };
    // the landward front: a curtain 3 m thick and 12 m high, a wall walk on it; round towers at its ends; the
    // gatehouse - two round towers before the passage, rooms either side of it behind, a floor over them
    const HF = 12, TF = 3, RT = 5.5, gx = C.gate, gw = 1.6, RG = 4.6;
    const ends = [[C.front.x0, FZ], [C.front.x1, FZ]];
    for (const [i, [ex, ez]] of ends.entries()) roundTower({ x: ex, z: ez, R: RT, t: 2.2, y0: heightAt(ex, ez), H: 16, hi: i ? -2.2 : -0.9, low: i ? 0.55 : 0.75, split: i ? [0.6, 1.5] : null, splitLow: 3, door: -Math.PI / 2 + (i ? -0.7 : 0.7), win: { at: [Math.PI / 2], y: [6, 10.5] } });
    // the gate's towers stand forward of the front (+z), either side of the passage
    for (const sd of [-1, 1]) roundTower({ x: gx + sd * (gw + RG), z: FZ + 1.2, R: RG, t: 1.9, y0, H: 18, hi: -Math.PI / 2 + sd * 0.4, low: 0.7, door: -Math.PI / 2, win: { at: [Math.PI / 2, Math.PI / 2 + sd * 0.9], y: [7.5, 12] } });
    // the curtain either side of the gatehouse, from tower to tower (the gatehouse block's width left to it)
    const GB = gw + 2 * RG + 0.4;   // the gatehouse block's half width
    const brk = C.front.breach;   // a breach in the curtain: [x0, x1]
    for (const [a, b, salt] of [[C.front.x0 + RT - 1.5, gx - GB, 11], [gx + GB, C.front.x1 - RT + 1.5, 12]]) {
      const L = b - a, br = brk && brk[0] > a && brk[1] < b ? [[(brk[0] - a) / L, (brk[1] - a) / L]] : [];
      wall({ ax: a, az: FZ, bx: b, bz: FZ, t: TF, inside, y0, H: HF, course: 1.5, parapet: 1.4, ruin: profile({ salt, L, span: 20, floor: 0.72, breaches: br }), holes: (s) => (Math.round(s) % 7 === 3 ? [[y0 + 7, y0 + 8.6]] : null) });
    }
    // a stair up the curtain's inner face to the wall walk (west of the gate), its top beside the gatehouse
    {
      const n = Math.round(HF / 0.42), F = frameOf(0, 0, 1, 0), x1 = gx - GB - 0.3;
      stairs(F, { x: x1 - n * 0.55, z: FZ - TF - 1.4, n, y0, w: 1.4 });
    }
    // the gatehouse block behind the towers: the passage (gw each side of gx) through it to the bailey, a room each
    // side (doors to the bailey), a vault over the passage and a floor over the rooms at 6 m, its walls to 15 m
    {
      const F = frameOf(0, 0, 1, 0), zb = FZ - 11, H = 15, T = 1.6;
      const z0 = zb, z1 = FZ + 1.2;   // (back wall's outer face .. the towers' middles)
      clearL(F, gx - gw - 0.5, z0 - 6, gx + gw + 0.5, FZ + 12);
      const rooms = [[gx - GB, gx - gw - 1.2], [gx + gw + 1.2, gx + GB]];
      // the passage's walls
      for (const [p0, p1] of [[gx - gw - 1.2, gx - gw], [gx + gw, gx + gw + 1.2]]) for (let zz = z0; zz < z1 - 0.1; zz += 2) column(F, p0, zz, p1, Math.min(z1, zz + 2), y0, y0 + H - 1.2 - rr() * 1.2, { course: 1.5 });
      fixed(F, gx - gw, y0 + 4.4, z0, gx + gw, y0 + 6, z1);   // the vault over the passage
      for (const [r0, r1] of rooms) {
        // the back wall (to the bailey) with a door; the outer end wall
        const door = (r0 + r1) / 2;
        for (let xx = r0; xx < r1 - 0.1; xx += 2) {
          const xe = Math.min(r1, xx + 2), hasDoor = door > xx && door < xe;
          column(F, xx, z0, xe, z0 + T, y0, y0 + H - rr() * 2.4, { course: 1.5, holes: hasDoor ? [[y0 - 2, y0 + 2.4]] : xx % 4 < 2 ? [[y0 + 8, y0 + 9.6]] : null });
          if (hasDoor) clearL(F, xx - 0.5, z0 - 3, xe + 0.5, z0 + 3);
        }
        const ox = r0 < gx ? r0 : r1 - T;
        for (let zz = z0 + T; zz < FZ - 0.2; zz += 2) column(F, ox, zz, ox + T, Math.min(FZ, zz + 2), y0, y0 + H - 1.5 - rr() * 3, { course: 1.5 });
        fixed(F, r0 + (r0 < gx ? T : 0), y0 + 5.6, z0 + T, r1 - (r0 < gx ? 0 : T), y0 + 6.1, FZ);   // the first floor
      }
      // a stair in the west room up to its floor
      stairs(F, { x: rooms[0][0] + 1.7, z: z0 + T + 0.1, n: 13, y0, w: 1.3 });
      keepOut(F, gx - GB, z0, gx + GB, z1 + RG);
      out.gate = { x: gx, z: FZ, half: gw };
    }
    // the sea curtain: low (5 m), 1.8 m thick, along the cliff's edge, from the front's west tower round to its east
    // one; a leg in `gone` fell with the cliff (stubs at its ends), breaches as given, a postern for the footbridge
    const S = C.sea;
    for (let i = 0; i + 1 < S.length; i++) {
      const [ax, az] = S[i], [bx, bz] = S[i + 1], L = Math.hypot(bx - ax, bz - az);
      if (C.gone?.includes(i)) {   // only stubs either end
        for (const [px, pz, qx, qz] of [[ax, az, ax + (bx - ax) * 2.5 / L, az + (bz - az) * 2.5 / L], [bx - (bx - ax) * 2.5 / L, bz - (bz - az) * 2.5 / L, bx, bz]]) wall({ ax: px, az: pz, bx: qx, bz: qz, t: 1.8, inside, y0: heightAt((px + qx) / 2, (pz + qz) / 2), H: 3.6, ruin: () => 0.6 });
        continue;
      }
      const br = (C.breach ?? []).filter((b) => b.leg === i).map((b) => [(b.at - b.w / 2) / L, (b.at + b.w / 2) / L]);
      const gaps = C.postern?.leg === i ? [[C.postern.at - 1.1, C.postern.at + 1.1]] : [];
      wall({ ax, az, bx, bz, t: 1.8, inside, y0: heightAt((ax + bx) / 2, (az + bz) / 2), H: 5.4, ruin: profile({ salt: 20 + i, L, span: 11, floor: 0.3, breaches: br }), gaps, lintel: gaps.length ? 2.6 : 0 });
      if (gaps.length) { const px = ax + (bx - ax) * C.postern.at / L, pz = az + (bz - az) * C.postern.at / L; clear.push([px - 3, pz - 3, px + 3, pz + 3]); }
    }
    // the keep: a tower house, walls 3 m thick, 22 m high, split open down its south face; a floor at 6 m on a stair
    // along its north wall; a doorway to the bailey, windows on every floor
    {
      const K = C.keep, F = frameOf(0, 0, 1, 0), ky = heightAt((K.x0 + K.x1) / 2, (K.z0 + K.z1) / 2), H = 22, T = 3;
      const kprof = (salt) => profile({ salt, L: 14, span: 8, floor: 0.82, ends: 0.3, breaches: [] });
      const wins = (s) => (Math.round(s) % 4 === 2 ? [[ky + 7, ky + 8.8], [ky + 12, ky + 13.8], [ky + 17, ky + 18.6]] : null);
      wall({ ax: K.x0, az: K.z0, bx: K.x1, bz: K.z0, t: T, inside: [(K.x0 + K.x1) / 2, (K.z0 + K.z1) / 2], y0: ky, H, course: 1.5, ruin: kprof(31), holes: wins });   // north
      wall({ ax: K.x0, az: K.z1, bx: K.x1, bz: K.z1, t: T, inside: [(K.x0 + K.x1) / 2, (K.z0 + K.z1) / 2], y0: ky, H, course: 1.5, holes: wins,
        ruin: (u) => { const e = Math.abs(u - 0.5) * 14; return e < 1.2 ? 0.28 : e < 3.2 ? 0.45 + (e - 1.2) * 0.2 : kprof(32)(u); } });   // south: a V-shaped gash down to 6 m
      const dz = (K.z0 + K.z1) / 2;
      wall({ ax: K.x0, az: K.z0 + T, bx: K.x0, bz: K.z1 - T, t: T, inside: [(K.x0 + K.x1) / 2, dz], y0: ky, H, course: 1.5, ruin: kprof(33), holes: wins });   // west
      wall({ ax: K.x1, az: K.z0 + T, bx: K.x1, bz: K.z1 - T, t: T, inside: [(K.x0 + K.x1) / 2, dz], y0: ky, H, course: 1.5, ruin: kprof(34),
        holes: (s) => (Math.abs(s - (K.z1 - K.z0 - 2 * T) / 2) < 1.1 ? [[ky - 2, ky + 2.6]] : wins(s)) });   // east: the door
      const ix0 = K.x0 + T, ix1 = K.x1 - T, iz0 = K.z0 + T, iz1 = K.z1 - T;
      stairs(F, { x: ix0 + 0.2, z: iz0, n: 14, y0: ky, w: 1.3 });
      fixed(F, ix0, ky + 5.9, iz0 + 1.3, ix1, ky + 6.4, iz1);   // the first floor (its vault below)
      clearL(F, K.x1 - 1, dz - 1.5, K.x1 + 3, dz + 1.5);
      out.keep = K;
    }
    // the hall: its foundations a metre high, one gable end standing 12 m with a window and its fireplace's flue
    {
      const Hh = C.hall, F = frameOf(0, 0, 1, 0), hy = heightAt((Hh.x0 + Hh.x1) / 2, (Hh.z0 + Hh.z1) / 2), mid = [(Hh.x0 + Hh.x1) / 2, (Hh.z0 + Hh.z1) / 2];
      const low = (salt) => profile({ salt, L: 20, span: 6, floor: 0.15, ends: 0.05 });
      wall({ ax: Hh.x0, az: Hh.z0, bx: Hh.x1, bz: Hh.z0, t: 1.2, inside: mid, y0: hy, H: 4, ruin: low(41), rubble: false });
      wall({ ax: Hh.x0, az: Hh.z1, bx: Hh.x1, bz: Hh.z1, t: 1.2, inside: mid, y0: hy, H: 4, ruin: low(42), rubble: false, gaps: [[(Hh.x1 - Hh.x0) / 2 - 1, (Hh.x1 - Hh.x0) / 2 + 1]] });
      const gxw = Hh.gable === 'e' ? Hh.x1 : Hh.x0, oxw = Hh.gable === 'e' ? Hh.x0 : Hh.x1, Dz = Hh.z1 - Hh.z0;
      wall({ ax: oxw, az: Hh.z0 + 1.2, bx: oxw, bz: Hh.z1 - 1.2, t: 1.2, inside: mid, y0: hy, H: 4, ruin: low(43), rubble: false });
      // the gable: a pitched end, its middle 12 m, a window high in it, the flue's breast inside
      const n = Math.round(Dz / 1.5), cw = Dz / n, sgn = Hh.gable === 'e' ? -1 : 1;
      for (let k = 0; k < n; k++) {
        const zz = Hh.z0 + k * cw, um = (k + 0.5) / n, h = 5.5 + 6.5 * (1 - Math.abs(um - 0.5) * 2) + (rr() - 0.5) * 0.6;
        const x0 = sgn > 0 ? gxw : gxw - 1.4, x1 = x0 + 1.4;
        column(F, x0, zz, x1, zz + cw, hy, hy + h, { course: 1.2, holes: Math.abs(um - 0.5) < 0.12 ? [[hy + 6.5, hy + 8.8]] : null });
      }
      fixed(F, gxw + sgn * 1.4, hy - 0.3, (Hh.z0 + Hh.z1) / 2 - 1.2, gxw + sgn * 2.2, hy + 9, (Hh.z0 + Hh.z1) / 2 + 1.2);   // the chimney breast
      keepOut(F, Hh.x0, Hh.z0, Hh.x1, Hh.z1);
    }
    return out;
  }

  // The barbican at the bridge's mainland end: a gate tower the road passes through (B.gw each side of its middle),
  // a room over the passage, ruined; a short wall stub out either side along the chasm's edge
  function barbican(B) {
    const y0 = Math.max(heightAt(B.x, B.z), 1), s = 8, along = B.axis === 'z', F = along ? frameOf(B.x, B.z, 1, 0) : frameOf(B.x, B.z, 0, 1);
    // local: x across the road, z along it
    clearL(F, -B.gw - 0.5, -9, B.gw + 0.5, 9);
    for (const sd of [-1, 1]) {
      const a = sd * B.gw, b = sd * (s / 2);
      for (let zz = -s / 2; zz < s / 2 - 0.1; zz += 2) column(F, Math.min(a, b), zz, Math.max(a, b), zz + 2, y0, y0 + 12 * (sd < 0 ? (zz > 1 ? 0.55 : 1) : 0.92) - rr() * 1.2, { course: 1.2, holes: zz > 0 && zz < 2 ? [[y0 + 6.2, y0 + 7.6]] : null });
      // the wing walls along the chasm's edge
      wall({ ax: B.x + (along ? sd * s / 2 : -1), az: B.z + (along ? -1 : sd * s / 2), bx: B.x + (along ? sd * (s / 2 + (B.wing ?? 6)) : -1), bz: B.z + (along ? -1 : sd * (s / 2 + (B.wing ?? 6))), t: 1.4, inside: null, y0, H: 4.2, ruin: profile({ salt: 45 + sd, L: B.wing ?? 6, span: 5, floor: 0.4, ends: 0.3 }) });
    }
    fixed(F, -B.gw - 0.2, y0 + 4.4, -s / 2, B.gw + 0.2, y0 + 5.6, s / 2);   // the vault over the passage, the room's floor
    for (const zs of [-s / 2, s / 2 - 1]) for (let xx = -B.gw; xx < B.gw - 0.1; xx += 1.6) column(F, xx, zs, Math.min(B.gw, xx + 1.6), zs + 1, y0 + 5.6, y0 + 5.6 + 1.2 + rr() * 2.4, { course: 1.2 });
    keepOut(F, -s / 2, -s / 2, s / 2, s / 2);
  }

  // ---- the outlook on its sea stack. O: { x, z (the old tower), R, door (angle), obs: { x, z, yaw? } the
  // observation tower, stair: { x, z, dir, n } the rock-cut stair from the landing, landing: { x, z, ax, az, L } the
  // jetty from the rock shelf out to sea, hut: { x, z } }
  function outlook(f, O) {
    // the old round watch tower, broken diagonally, its door toward the bridge
    roundTower({ x: O.x, z: O.z, R: O.R ?? 4.5, t: 1.9, y0: heightAt(O.x, O.z), H: 12, hi: O.hi ?? 0.8, low: 0.55, door: O.door ?? Math.PI * 0.75, win: { at: [O.hi ?? 0.8], y: [6] } });
    // an observation tower of the last war built onto the stack's seaward side (after Pleinmont's MP3): concrete,
    // three levels and a roof, a stair round its inside, a slit across each seaward face on every level
    if (O.obs) obsTower(O.obs);
    if (O.stair) switchStair(O.stair);
    if (O.landing) landing(O.landing, O.hut, O.crane);
  }

  function obsTower(T) {
    const F = frameOf(T.x - 3.5, T.z - 3.5, 1, 0), y0 = heightAt(T.x, T.z) + 0.2, W = 7, t = 0.6, LV = 3.6, levels = 3, conc = 'bunker';
    const box = (x0, ya, z0, x1, yb, z1) => fixed(F, x0, ya, z0, x1, yb, z1, conc);
    const g = lowestL(F, 0, 0, W, W) - 0.5;
    box(0, g, 0, W, y0, W);   // its footing
    // each face, level by level: solid but for a slit (seaward faces: north and east) or the door (west, ground)
    const face = (side, ya, yb, slit, door) => {
      const along = side === 'n' || side === 's', c0 = side === 'n' || side === 'w' ? 0 : W - t, c1 = c0 + t;
      const P = (a0, a1, y_0, y_1) => (along ? box(a0, y_0, c0, a1, y_1, c1) : box(c0, y_0, a0, c1, y_1, a1));
      if (door) { P(0, 2.6, ya, yb); P(4, W, ya, yb); P(2.6, 4, ya + 2.3, yb); return; }
      if (!slit) { P(0, W, ya, yb); return; }
      const e = slit === 'band' ? 0.6 : 1.2;   // (the top level's observation band: nearly the whole face)
      P(0, W, ya, ya + 1.35); P(0, W, ya + 1.75, yb); P(0, e, ya + 1.35, ya + 1.75); P(W - e, W, ya + 1.35, ya + 1.75);
    };
    for (let L = 0; L < levels; L++) {
      const ya = y0 + L * LV, yb = ya + LV;
      const top = L === levels - 1 ? 'band' : true;
      face('n', ya, yb, top); face('e', ya, yb, top); face('s', ya, yb, L > 0 && top); face('w', ya, yb, L > 0 && top, L === 0);
    }
    // the stair: flight 0 along the south wall (+x), 1 along the east wall (-z), 2 along the north wall (-x) up to the
    // roof; each step solid from its level's floor
    const I0 = t, I1 = W - t, sw = 1.2, n = 9, rise = LV / n, run = 0.5, sl = 0.3;
    for (let k = 0; k < n; k++) {
      box(I0 + 0.2 + k * run, y0, I1 - sw, I0 + 0.2 + (k + 1) * run, y0 + (k + 1) * rise, I1);
      box(I1 - sw, y0 + LV, I1 - sw - (k + 1) * run, I1, y0 + LV + (k + 1) * rise, I1 - sw - k * run);
      box(I1 - sw - 0.2 - (k + 1) * run, y0 + 2 * LV, I0, I1 - sw - 0.2 - k * run, y0 + 2 * LV + (k + 1) * rise, I0 + sw);
    }
    // the floors (each open over the flight that comes up to it) and the roof, its hatch over flight 2's top
    box(I0, y0 + LV - sl, I0, I1, y0 + LV, I1 - sw); box(I1 - sw, y0 + LV - sl, I1 - sw, I1, y0 + LV, I1);
    box(I0, y0 + 2 * LV - sl, I0, I1 - sw, y0 + 2 * LV, I1); box(I1 - sw, y0 + 2 * LV - sl, I1 - sw, I1, y0 + 2 * LV, I1);
    box(-0.8, y0 + 3 * LV - sl, I0 + sw, W + 0.8, y0 + 3 * LV + 0.2, W + 0.8); box(I1 - sw - 0.2, y0 + 3 * LV - sl, -0.8, W + 0.8, y0 + 3 * LV + 0.2, I0 + sw); box(-0.8, y0 + 3 * LV - sl, -0.8, 0.4, y0 + 3 * LV + 0.2, I0 + sw);
    const R = y0 + 3 * LV + 0.2;
    for (const [x0, z0, x1, z1] of [[-0.8, -0.8, W + 0.8, -0.4], [-0.8, W + 0.4, W + 0.8, W + 0.8], [-0.8, -0.4, -0.4, W + 0.4], [W + 0.4, -0.4, W + 0.8, W + 0.4]]) box(x0, R, z0, x1, R + 1.0, z1);
    keepOut(F, 0, 0, W, W, 1);
    clearL(F, -3, 1.5, 0.5, 5.5);
  }

  // The stair up the stack's face from the landing (S: OUTLOOK_STAIR in shared/levels.js): flights to and fro along x, each
  // one band further in than the last, a landing at each turn. Its frame: a along x from the foot, b into the cliff from
  // the first parapet's outer face.
  // **Nothing stands in the way:** a wall runs only where a side is open - each flight's outer edge, the landings' outer
  // sides - and is left out across every turn. A flight is walked as one smooth slope through the middle of its treads
  // (`ramp` over the whole flight, so its sections agree: boxTop in map.js), as a bridge's deck is; the client draws the
  // treads on it and the parapets' slanting tops (drawStair in main.js); a box is only its bound
  function switchStair(S) {
    const { L, H, band: B, wall: W, land: D, dir, into } = S, rise = H / S.steps, run = L / S.steps, last = S.flights - 1;
    const X = (a) => S.x + dir * a, Z = (b) => S.z + into * b, F = { ox: 0, oz: 0, c: 1, s: 0, fr: -1 };
    const box = (a0, b0, a1, b1, y0, y1) => boxes[fixed(F, X(a0), y0, Z(b0), X(a1), y1, Z(b1))];
    const yOf = (k) => S.y + k * H, foot = -(S.sunk + 0.5) * run;
    // the slope of flight k: its height at a, level past its ends (the first flight's runs on down into the ground)
    const line = (k) => {
      const up = k % 2 === 0, s0 = k === 0 ? foot : -run / 2, s1 = L - run / 2, y0 = k === 0 ? S.y - S.sunk * rise : yOf(k), y1 = yOf(k + 1);
      return { a0: up ? s0 : L - s0, a1: up ? s1 : L - s1, y0, y1, at: (a) => y0 + (y1 - y0) * clamp(((up ? a : L - a) - s0) / (s1 - s0), 0, 1) };
    };
    const ramp = (b, Q, dy) => {
      const u0 = X(Q.a0), u1 = X(Q.a1), y0 = Q.y0 + dy, y1 = Q.y1 + dy;
      b.ramp = u0 < u1 ? { alongX: true, ua: u0, ub: u1, ya: y0, yb: y1 } : { alongX: true, ua: u1, ub: u0, ya: y1, yb: y0 };
      return b;
    };
    // The rock where it comes up through the way is let down just enough: of the nodes round a spot, those over it
    // alone, each by its share. Only noted here (`lowered`) and done when everything else has been put down (generateMap's
    // end), so that nothing else on the map stands anywhere new for it
    const down = new Map(), nodes = [0, 0, 0, 0], share = [0, 0, 0, 0];
    const cell = (x, z) => {
      const u = (x + HALF) / CELL, v = (z + HALF) / CELL, i = Math.floor(u), j = Math.floor(v), fu = u - i, fv = v - j;
      nodes[0] = j * N + i; nodes[1] = nodes[0] + 1; nodes[2] = nodes[0] + N; nodes[3] = nodes[2] + 1;
      if (fu + fv <= 1) { share[0] = 1 - fu - fv; share[1] = fu; share[2] = fv; share[3] = 0; } else { share[0] = 0; share[1] = 1 - fv; share[2] = 1 - fu; share[3] = fu + fv - 1; }   // (the ground's own triangles: shared/ground.js)
    };
    const ground = (x, z) => { cell(x, z); let h = heightAt(x, z); for (let q = 0; q < 4; q++) h -= (down.get(nodes[q]) ?? 0) * share[q]; return h; };
    const under = [];
    for (let k = 0; k <= last; k++) {
      const Q = line(k), a0 = k % 2 ? -D : L, y = yOf(k + 1);
      for (let b = k * B; b <= (k + 1) * B + 0.01; b += 0.2) for (let a = 0; a <= L + 0.01; a += 0.2) under.push([X(a), Z(b), Q.at(a) - 0.12]);
      for (let b = k * B; b <= Math.min(k + 2, S.flights) * B + 0.01; b += 0.2) for (let a = a0; a <= a0 + D + 0.01; a += 0.2) under.push([X(a), Z(b), y - 0.08]);
    }
    for (let pass = 0, over = true; over && pass < 200; pass++) {
      over = false;
      for (const [x, z, top] of under) {
        const e = ground(x, z) - top;
        if (e <= 0.002) continue;
        over = true;
        let sum = 0;
        const up = nodes.map((n, q) => { const h = heights[n] - (down.get(n) ?? 0) - top, w = h > 0 ? share[q] * h : 0; sum += w * share[q]; return w; });
        up.forEach((w, q) => { if (w) down.set(nodes[q], (down.get(nodes[q]) ?? 0) + e * w / sum); });
      }
    }
    for (const [n, d] of down) lowered.push([n, d]);
    const low = (a0, b0, a1, b1) => { let g = Infinity; for (const p of [0, 0.5, 1]) for (const q of [0, 0.5, 1]) g = Math.min(g, ground(X(a0 + (a1 - a0) * p), Z(b0 + (b1 - b0) * q))); return g - 0.4; };
    // how far in from b the way's floor runs until the rock stands over it (at most `most` m)
    const inTo = (a0, a1, b, y, most) => { let e = b; while (e < b + most && Math.min(ground(X(a0), Z(e)), ground(X((a0 + a1) / 2), Z(e)), ground(X(a1), Z(e))) < y) e += 0.1; return e; };
    const TOP = 0.95;
    // what's level - a landing's floor, a wall along it, a square post at a corner - has a flat slope, so it's drawn as the flights
    // are. Walls and posts are flush on the side people walk, so nobody catches on them; a post stands proud on the outer sides alone
    const level = (b, stair) => { b.ramp = { alongX: true, ua: b.min[0], ub: b.max[0], ya: b.max[1], yb: b.max[1] }; if (stair) b.stair = true; };
    const wall = (a0, b0, a1, b1, y) => level(box(a0, b0, a1, b1, low(a0, b0, a1, b1), y + TOP));
    const post = (a0, b0, a1, b1, y) => level(box(a0, b0, a1, b1, low(a0, b0, a1, b1), y + 1.2));
    const P = 0.12;
    for (let k = 0; k <= last; k++) {
      const Q = line(k), up = k % 2 === 0, b0 = k * B, b1 = b0 + B, from = up ? (k === 0 ? foot + run / 2 : 0) : L - (k === 0 ? foot + run / 2 : 0), to = up ? L : 0, way = up ? 1 : -1;
      const n = Math.round(Math.abs(to - from) / run / 2);   // (sections of two treads)
      for (let i = 0; i < n; i++) {
        const p = from + (to - from) * i / n, q = from + (to - from) * (i + 1) / n, y = Math.max(Q.at(p), Q.at(q));
        const deep = k === last ? inTo(p, q, b1, y + 0.1, 1.2) : b1;
        const t = ramp(box(p, b0 + W, q, deep, Math.min(low(p, b0 + W, q, deep), y - 0.6), y), Q, 0); t.stair = true;
        ramp(box(p, b0, q, b0 + W, Math.min(low(p, b0, q, b0 + W), y - 0.6), y + TOP), Q, TOP);
      }
      // the landing past its top: the floor under this band and the next one's, walls on its open sides
      const y = yOf(k + 1), l0 = up ? L : -D, l1 = l0 + D, inner = k === last ? b1 : b1 + B, end = up ? l1 : l0 - W, e0 = up ? end : end - P, e1 = e0 + W + P, p0 = k ? b0 : b0 - P;   // (the upper ones stand over the flight below: flush there too)
      const back = k === last ? inTo(l0, l1, inner, y - 0.12, 1.6) : k % 2 ? inTo(l0, l1, inner, y + 0.1, 1.2) : inner;
      for (let b = b0 + W; b < back - 0.01; b += 1.3) for (let a = l0; a < l1 - 0.01; a += D / 2) level(box(a, b, a + D / 2, Math.min(back, b + 1.3), low(a, b, a + D / 2, Math.min(back, b + 1.3)), y), true);
      wall(l0, b0, l1, b0 + W, y);
      wall(end, b0 + W, end + W, back, y);
      post(e0, p0, e1, b0 + W, y);   // the outer corner, where the slope meets the level, the far end of the end wall
      post(to - 0.2, p0, to + 0.2, b0 + W, y);
      if (k % 2 || k === last) post(e0, back - 0.2, e1, back + 0.2, y);
      if (k < last) post(to - (up ? 0.1 : 0.3), b1, to + (up ? 0.3 : 0.1), b1 + W, y);   // the newel: where the next flight's parapet starts, at the turn
      if (k % 2 && ground(X(l0 + D / 2), Z(back + 0.3)) < y + 0.5) wall(l0, back, l1, back + W, y);
      if (k === 0) post(from - 0.4, b0 - P, from, b0 + W, S.y - 0.35);
    }
    clearL(F, X(-D - 1), Z(-1), X(L + D + 1), Z((last + 1) * B + 1.5));
    keepOut(F, X(-D), Z(0), X(L + D), Z((last + 1) * B + 0.6));
  }

  // the landing: a concrete jetty from the rock shelf out to sea (deck 1.5 m over the water, a solid mole down to the
  // bottom, its sides faced), tide steps down its inner side, bollards; a hut on the shelf at its root; a hand crane
  function landing(J, hut, crane) {
    const L = Math.hypot(J.ax, J.az), ux = J.ax / L, uz = J.az / L, W = 4, deck = 1.5;
    const F = frameOf(J.x + uz * W / 2, J.z - ux * W / 2, ux, uz);   // (local x out along it, z across: its middle at z W/2)
    for (let a = 0; a < J.L; a += 2) {
      const b = Math.min(J.L, a + 2), g = lowestL(F, a, 0, b, W);
      if (g < deck - 0.05) fixed(F, a, g - 0.5, 0, b, deck, W, 'bunker');
    }
    // the tide steps: down its left side at the outer end, into the water
    for (let k = 0; k < 5; k++) fixed(F, J.L - 7 + k * 0.6, lowestL(F, J.L - 7, -1.4, J.L - 3, 0) - 0.5, -1.4, J.L - 6.4 + k * 0.6, deck - 0.35 * (5 - k), 0, 'bunker');
    for (const [a, z] of [[J.L - 1, 0.35], [J.L - 1, W - 0.35], [J.L * 0.5, W - 0.35], [J.L * 0.5, 0.35]]) fixed(F, a - 0.2, deck, z - 0.2, a + 0.2, deck + 0.55, z + 0.2, 'metal');   // bollards
    if (J.apron) { const [ax, az, bx, bz] = J.apron, A = frameOf(ax, az, bx - ax, bz - az), La = Math.hypot(bx - ax, bz - az); for (let a = 0; a < La; a += 2) { const g = lowestL(A, a, -1.6, Math.min(La, a + 2), 1.6); if (g < deck - 0.05) fixed(A, a, g - 0.5, -1.6, Math.min(La, a + 2), deck, 1.6, 'bunker'); } }
    for (let a = 3; a < J.L - 1; a += 4) for (const z of [W, -0.25]) if (!(z < 0 && a > J.L - 7.5)) fixed(F, a - 0.35, deck - 1.1, z, a + 0.35, deck - 0.2, z + 0.25, 'metal');   // fenders
    fixed(F, J.L - 0.15, -1.5, 1.2, J.L + 0.08, deck, 1.25, 'metal'); fixed(F, J.L - 0.15, -1.5, 1.75, J.L + 0.08, deck, 1.8, 'metal');   // a ladder down its end
    keepOut(F, 0, -1.6, J.L, W);
    if (hut) {   // a concrete hut, its door toward the jetty
      const H = frameOf(hut.x, hut.z, ux, uz), hy = Math.max(heightAt(hut.x, hut.z), deck), w = 5, d = 4, t = 0.35;
      const g = lowestL(H, -w / 2, -d / 2, w / 2, d / 2) - 0.4;
      fixed(H, -w / 2, g, -d / 2, w / 2, hy, d / 2, 'bunker');
      const bx = (x0, z0, x1, z1, ya = hy, yb = hy + 2.8) => fixed(H, x0, ya, z0, x1, yb, z1, 'bunker');
      bx(-w / 2, -d / 2, w / 2, -d / 2 + t); bx(-w / 2, d / 2 - t, w / 2, d / 2);
      bx(-w / 2, -d / 2 + t, -w / 2 + t, d / 2 - t);
      bx(w / 2 - t, -d / 2 + t, w / 2, -0.6); bx(w / 2 - t, 0.6, w / 2, d / 2 - t); bx(w / 2 - t, -0.6, w / 2, 0.6, hy + 2.2, hy + 2.8);   // the door toward the sea
      fixed(H, -w / 2 - 0.3, hy + 2.8, -d / 2 - 0.3, w / 2 + 0.3, hy + 3.1, d / 2 + 0.3, 'bunker');
      keepOut(H, -w / 2, -d / 2, w / 2, d / 2, 1);
    }
    if (crane) {   // a hand crane on its post near the jetty's end: the post, its jib reaching out over the water
      const px = wx(F, J.L - 2.5, W - 0.5), pz = wz(F, J.L - 2.5, W - 0.5), C = frameOf(px, pz, ux, uz);
      fixed(C, -0.25, deck, -0.25, 0.25, deck + 4.2, 0.25, 'metal');
      fixed(C, -0.15, deck + 3.6, -0.15, 0.15, deck + 3.9, 3.6, 'metal');
      fixed(C, -0.12, deck + 2.3, 0.2, 0.12, deck + 2.5, 1.6, 'metal');
    }
  }

  // a row of stone bollards across a footway from (x, z) heading (ux, uz), `half` across: a gap in the middle a
  // soldier passes, too narrow for a jeep
  function bollards(x, z, ux, uz, half) {
    const px = -uz, pz = ux, F = { ox: 0, oz: 0, c: 1, s: 0, fr: -1 };
    for (const o of [0.85, 1.75, 2.65, 3.55]) for (const sd of [-1, 1]) {
      if (o > half + 0.4) continue;
      const bx = x + px * o * sd, bz = z + pz * o * sd, g = heightAt(bx, bz);
      fixed(F, bx - 0.18, g - 0.4, bz - 0.18, bx + 0.18, g + 1.0, bz + 0.18);
    }
  }
  return { castle, barbican, outlook, bollards, frameOf, lbox, fixed, wall, column, roundTower, lowestL, keepOut, clear };
}
