// Daylight in the houses: how much light from outside reaches each part of a room, worked out from its real openings.
// Indoors the sun's shadow is right, but the ambient light was the open field's everywhere, so a room at noon was one
// flat grey. Here every kept-up or weathered building gets a small light map a floor: a grid of CELL m at two heights,
// each cell the daylight from every opening of its room (windows, open doors, holes blown in the walls, a roof gone)
// with the way it comes from, and the warm light thrown back off the patches of sun on the floor.
//
// What stands is read from the blocks themselves, so a wall shot away or a door swung open changes the room by itself:
// step() compares a few buildings a frame with how they stood when last worked out. The sun moving works out the warm
// part again. Look only: nothing here touches the game, and every preset draws it alike (a soldier in a dark corner is
// as dark for everyone).
//
// On the GPU (ROOM_GLSL in shaders.js): `index`, a byte per STEP m of the map saying which building's interior is there
// (0 none), and `data`, RGBA16F, W texels a row: PER texels a building with where it stands (positions as a whole and
// a rest, since a half float holds a metre at 400 but not a centimetre), then the light maps.
import { toWorldX, toWorldZ } from '/shared/frames.js';

export const CELL = 0.4, STEP = 0.5, W = 256, PER = 4, FLOOR = 3.2, LOW = 0.3, HIGH = 2.1, MOST = 254;
const RES = 0.2, HEAD = 3.0;             // the walls are looked over in squares of RES m, from the floor to HEAD m
const SUN_STEP = (1.5 * Math.PI / 180) ** 2;   // the sun turned this far (radians, squared): the warm part again
const SUN_WAIT = 120;                    // steps the warm part alone may be kept waiting by houses that changed

const split = (v) => { const hi = Math.round(v / 4) * 4; return [hi, v - hi]; };
const own = (b, lo) => (b.fr === undefined ? (lo ? b.min : b.max) : (lo ? b.lmin : b.lmax));   // a box in its building's own frame

const F = new Float32Array(1), U = new Uint32Array(F.buffer);
export function half(v) {   // a float as a half float's bits (small numbers to 0, which is all these maps need)
  F[0] = v; const x = U[0], s = (x >>> 16) & 0x8000, e = ((x >>> 23) & 255) - 112;
  if (e <= 0) return s;
  if (e >= 31) return s | 0x7bff;
  const m = (x & 0x7fffff) + 0x1000;
  return m & 0x800000 ? (e + 1 >= 31 ? s | 0x7bff : s | ((e + 1) << 10)) : s | (e << 10) | (m >>> 13);
}

export class RoomLight {
  constructor(map) {
    this.map = map;
    this.houses = [];
    this.n = Math.round(map.size / STEP);
    this.index = new Uint8Array(this.n * this.n);
    this.doors = new Map();
    for (const d of map.doors || []) { const l = this.doors.get(d.building); if (l) l.push(d); else this.doors.set(d.building, [d]); }
    let row = 0;
    const list = [], round = (map.buildings || []).map((b) => {   // the box round every house, in the world
      const f = b.fr === undefined ? null : map.frames[b.fr], X = [], Z = [];
      for (const [x, z] of [[b.x0, b.z0], [b.x1, b.z0], [b.x1, b.z1], [b.x0, b.z1]]) { X.push(f ? toWorldX(f, x, z) : x); Z.push(f ? toWorldZ(f, x, z) : z); }
      return b.cond === 2 ? null : [Math.min(...X) + 0.1, b.y0, Math.min(...Z) + 0.1, Math.max(...X) - 0.1, b.y0 + (b.storeys || 1) * FLOOR + 1, Math.max(...Z) - 0.1];
    });
    const by = (i) => { const a = round[i]; return round.filter((b, k) => b && k !== i && b[0] < a[3] + 40 && b[3] > a[0] - 40 && b[2] < a[5] + 40 && b[5] > a[2] - 40); };
    (map.buildings || []).forEach((b, i) => {
      if (b.cond === 2 || !b.rooms?.length || list.length >= MOST) return;   // (a ruin stands open to the sky)
      let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
      for (const r of b.rooms) { x0 = Math.min(x0, r.x0); z0 = Math.min(z0, r.z0); x1 = Math.max(x1, r.x1); z1 = Math.max(z1, r.z1); }
      const nx = Math.max(2, Math.ceil((x1 - x0) / CELL) + 1), nz = Math.max(2, Math.ceil((z1 - z0) / CELL) + 1);
      if (nx > W) return;
      list.push({ i, b, x0, z0, x1, z1, nx, nz, floors: b.storeys || 1, y: b.y0, t: b.t || 0.4, fr: b.fr === undefined ? null : map.frames[b.fr], near: by(i), u: 0, v: 0, sig: -1, holes: null, dirty: 2, since: 0 });
    });
    // the light maps packed in rows, the tallest first (a building's floors one above the other, two heights a floor)
    row = Math.ceil(list.length * PER / W);
    let u = 0, tall = 0;
    for (const h of [...list].sort((p, q) => q.nz * q.floors - p.nz * p.floors)) {
      const hgt = h.nz * h.floors * 2;
      if (u + h.nx > W) { row += tall; u = 0; tall = 0; }
      h.u = u; h.v = row; u += h.nx; tall = Math.max(tall, hgt);
    }
    this.houses = list; this.h = Math.max(1, row + tall);
    this.data = new Uint16Array(W * this.h * 4);
    list.forEach((h, k) => { this.stand(h, k); this.mark(h, k); });
    this.turn = 0; this.sun = null; this.job = null; this.tick = 0;
  }
  // where building k stands: its interior's middle, turn, half sizes, floor, storeys and its light map's place
  stand(h, k) {
    const f = h.fr, mx = (h.x0 + h.x1) / 2, mz = (h.z0 + h.z1) / 2, x = f ? toWorldX(f, mx, mz) : mx, z = f ? toWorldZ(f, mx, mz) : mz;
    h.cx = x; h.cz = z; h.r = Math.hypot(h.x1 - h.x0, h.z1 - h.z0) / 2;   // (beams.js: how near the camera is)
    const v = [...split(x), ...split(z), f ? f.c : 1, f ? f.s : 0, (h.x1 - h.x0) / 2, (h.z1 - h.z0) / 2, ...split(h.y), h.floors, 0, h.u, h.v, h.nx, h.nz];
    for (let i = 0; i < 16; i++) this.data[k * PER * 4 + i] = half(v[i]);
  }
  mark(h, k) {   // its interior on the index: every square whose middle lies within a square's half diagonal of it
    const { n, map } = this, f = h.fr, hw = (h.x1 - h.x0) / 2, hd = (h.z1 - h.z0) / 2, mx = (h.x0 + h.x1) / 2, mz = (h.z0 + h.z1) / 2;
    const cx = f ? toWorldX(f, mx, mz) : mx, cz = f ? toWorldZ(f, mx, mz) : mz, r = Math.hypot(hw, hd) + STEP, c = f ? f.c : 1, s = f ? f.s : 0, H = map.size / 2;
    const near = STEP * (Math.abs(c) + Math.abs(s)) / 2;
    for (let j = Math.max(0, Math.floor((cz - r + H) / STEP)); j < Math.min(n, (cz + r + H) / STEP); j++)
      for (let i = Math.max(0, Math.floor((cx - r + H) / STEP)); i < Math.min(n, (cx + r + H) / STEP); i++) {
        const dx = (i + 0.5) * STEP - H - cx, dz = (j + 0.5) * STEP - H - cz, ex = Math.abs(c * dx + s * dz) - hw, ez = Math.abs(c * dz - s * dx) - hd;
        if (Math.max(ex, ez) > near + 0.4) continue;   // (out through the wall's thickness: a window's reveal eases out to the open air)
        const o = this.index[j * n + i];   // (two houses' squares: the one it lies further inside)
        if (o && this.depth(this.houses[o - 1], (i + 0.5) * STEP - H, (j + 0.5) * STEP - H) < Math.max(ex, ez)) continue;
        this.index[j * n + i] = k + 1;
      }
  }
  depth(h, x, z) {
    const f = h.fr, mx = (h.x0 + h.x1) / 2, mz = (h.z0 + h.z1) / 2, dx = x - (f ? toWorldX(f, mx, mz) : mx), dz = z - (f ? toWorldZ(f, mx, mz) : mz), c = f ? f.c : 1, s = f ? f.s : 0;
    return Math.max(Math.abs(c * dx + s * dz) - (h.x1 - h.x0) / 2, Math.abs(c * dz - s * dx) - (h.z1 - h.z0) / 2);
  }
  shut(d, alive) { return !d.open && !!alive[d.boxId]; }
  signature(h, alive) {
    const b = h.b; let v = 7;
    for (const id of b.wallIds) v = (v * 31 + alive[id]) | 0;
    for (const id of b.roofIds || []) v = (v * 31 + alive[id]) | 0;
    for (const d of this.doors.get(h.i) || []) v = (v * 31 + (this.shut(d, alive) ? 1 : 2)) | 0;
    return v;
  }
  // The openings of a building as it stands: { f, x, y, z (its own frame), nx, ny, nz (out), area, sky }
  openings(h, alive) {
    const { map } = this, out = [], b = h.b, boxes = [];
    for (const id of b.wallIds) if (alive[id] && !map.boxes[id].inner) boxes.push(map.boxes[id]);
    for (const d of this.doors.get(h.i) || []) if (this.shut(d, alive)) boxes.push(map.boxes[d.boxId]);
    const rows = Math.round(HEAD / RES), wide = 3;   // (an opening is told in pieces of `wide` squares, 0.6 m)
    for (let side = 0; side < 4; side++) {
      const alongX = side < 2, a0 = alongX ? h.x0 : h.z0, a1 = alongX ? h.x1 : h.z1, n = Math.max(1, Math.round((a1 - a0) / RES)), w = (a1 - a0) / n;
      const mid = side === 0 ? h.z0 - h.t / 2 : side === 1 ? h.z1 + h.t / 2 : side === 2 ? h.x0 - h.t / 2 : h.x1 + h.t / 2;
      const A = alongX ? 0 : 2, C = alongX ? 2 : 0, got = new Uint8Array(n * rows * h.floors);
      for (const q of boxes) {
        const lo = own(q, true), hi = own(q, false);
        if (lo[C] > mid || hi[C] < mid) continue;
        const i0 = Math.max(0, Math.round((lo[A] - a0) / w)), i1 = Math.min(n, Math.round((hi[A] - a0) / w));
        for (let f = 0; f < h.floors; f++) {
          const y = h.y + f * FLOOR, r0 = Math.max(0, Math.round((lo[1] - y) / RES)), r1 = Math.min(rows, Math.round((hi[1] - y) / RES));
          for (let r = r0; r < r1; r++) for (let i = i0; i < i1; i++) got[(f * rows + r) * n + i] = 1;
        }
      }
      for (let f = 0; f < h.floors; f++) for (let i = 0; i < n; i += wide) {
        let c = 0, sa = 0, sy = 0;
        for (let k = i; k < Math.min(n, i + wide); k++) for (let r = 0; r < rows; r++) if (!got[(f * rows + r) * n + k]) { c++; sa += k + 0.5; sy += r + 0.5; }
        if (c * w * RES < 0.08) continue;
        const a = a0 + sa / c * w, s = side & 1 ? 1 : -1, o = { f, x: alongX ? a : mid, y: h.y + f * FLOOR + sy / c * RES, z: alongX ? mid : a, nx: alongX ? 0 : s, ny: 0, nz: alongX ? s : 0, area: c * w * RES, sky: 1 };
        o.sky = this.sky(h, o); out.push(o);
      }
    }
    // the roof, where it has gone
    const top = h.floors - 1, y = h.y + h.floors * FLOOR + 0.12, nx = Math.max(1, Math.round(h.x1 - h.x0)), nz = Math.max(1, Math.round(h.z1 - h.z0));
    const roof = (b.roofIds || []).filter((id) => alive[id]).map((id) => map.boxes[id]);
    if ((b.roofIds || []).length && roof.length < b.roofIds.length) for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const x = h.x0 + (i + 0.5) * (h.x1 - h.x0) / nx, z = h.z0 + (j + 0.5) * (h.z1 - h.z0) / nz;
      if (roof.some((q) => { const lo = own(q, true), hi = own(q, false); return lo[0] <= x && hi[0] >= x && lo[2] <= z && hi[2] >= z; })) continue;
      out.push({ f: top, x, y, z, nx: 0, ny: 1, nz: 0, area: 1, sky: 1 });
    }
    return out;
  }
  // nothing in the way from a point of the building's own frame, along a way in it: only the other houses count, by the
  // box round each (the map's own raycast, exact, took 7 ms a house - trees and walls make no odds to a room's light)
  out(h, x, y, z, dx, dy, dz, far) {
    const f = h.fr, X = f ? toWorldX(f, x, z) : x, Z = f ? toWorldZ(f, x, z) : z, DX = f ? f.c * dx - f.s * dz : dx, DZ = f ? f.s * dx + f.c * dz : dz;
    const ix = 1 / (Math.abs(DX) < 1e-6 ? 1e-6 : DX), iy = 1 / (Math.abs(dy) < 1e-6 ? 1e-6 : dy), iz = 1 / (Math.abs(DZ) < 1e-6 ? 1e-6 : DZ);
    for (const b of h.near) {
      const ax = (b[0] - X) * ix, bx = (b[3] - X) * ix, ay = (b[1] - y) * iy, by = (b[4] - y) * iy, az = (b[2] - Z) * iz, bz = (b[5] - Z) * iz;
      const t0 = Math.max(Math.min(ax, bx), Math.min(ay, by), Math.min(az, bz)), t1 = Math.min(Math.max(ax, bx), Math.max(ay, by), Math.max(az, bz));
      if (t1 >= Math.max(t0, 0) && t0 < far) return false;
    }
    return true;
  }
  sky(h, o) {   // how open it is outside a window: a wall a few metres off takes much of its light
    let k = 0;
    for (const e of [0.15, 0.5, 1.0]) { const c = Math.cos(e); if (this.out(h, o.x + o.nx * 0.45, o.y, o.z + o.nz * 0.45, o.nx * c, Math.sin(e), o.nz * c, 30)) k++; }
    return 0.4 + 0.2 * k;
  }
  // the inner wall's gaps, by squares along it (null: none stands)
  inner(h, alive) {
    const p = h.b.partition; if (!p) return null;
    const A = p.alongX ? 2 : 0, a0 = p.a0, n = Math.max(1, Math.round((p.a1 - p.a0) / RES)), w = (p.a1 - p.a0) / n, cover = new Float32Array(n);
    let any = 0;
    for (const id of p.ids) {
      if (!alive[id]) continue;
      const q = this.map.boxes[id], lo = own(q, true), hi = own(q, false); any++;
      for (let i = Math.max(0, Math.round((lo[A] - a0) / w)); i < Math.min(n, Math.round((hi[A] - a0) / w)); i++) cover[i] += (Math.min(hi[1], h.y + 2.2) - Math.min(lo[1], h.y + 2.2)) / 2.2;
    }
    return any ? { x: p.alongX, c: p.c, a0, w, n, cover } : null;
  }
  // The light map of one building into `data`: per cell (daylight, the way it comes from in the building's frame times it, warm)
  // Only the sun moved on: only the warm light again, what comes in from the sky stands as it was (most of the work); false where nothing
  // changed at all, the sun reaching in neither then nor now
  bake(h, alive, sun, whole = false) {   // (whole: all of it, by the openings it has; at once: step() does it in slices)
    const J = this.begin(h, alive, sun, whole); if (!J) return false;
    this.rows(J); return true;
  }
  // The work on one building begun: what it's worked out from, taken as it stands now, for rows() to go on with; null: nothing to do.
  // Its `dirty` is off from here on, so a block that falls while it's under way has it done again after
  begin(h, alive, sun, whole = false) {
    const look = h.dirty > 1 || !h.holes, all = look || whole;
    if (look) { h.sig = this.signature(h, alive); h.holes = this.openings(h, alive); h.wall = this.inner(h, alive); }
    const P = h.wall, f0 = h.fr, S = sun ? [f0 ? f0.c * sun[0] + f0.s * sun[2] : sun[0], sun[1], f0 ? f0.c * sun[2] - f0.s * sun[0] : sun[2]] : [0, -1, 0];
    // the sun through each opening: how much, and where its patch lies on the floor or the wall across
    const spots = [];
    if (S[1] > 0.03) for (const o of h.holes) {
      const into = o.nx * S[0] + o.ny * S[1] + o.nz * S[2];
      if (into < 0.04 || !this.out(h, o.x + o.nx * 0.45, o.y + o.ny * 0.45, o.z + o.nz * 0.45, S[0], S[1], S[2], 90)) continue;
      const y = h.y + o.f * FLOOR + 0.1; let t = (o.y - y) / S[1];
      if (S[0] > 1e-4) t = Math.min(t, (o.x - h.x0) / S[0]); else if (S[0] < -1e-4) t = Math.min(t, (o.x - h.x1) / S[0]);
      if (S[2] > 1e-4) t = Math.min(t, (o.z - h.z0) / S[2]); else if (S[2] < -1e-4) t = Math.min(t, (o.z - h.z1) / S[2]);
      t = Math.max(0, t);
      spots.push({ f: o.f, x: o.x - S[0] * t, y: o.y - S[1] * t, z: o.z - S[2] * t, e: o.area * into });
    }
    const lit = spots.length > 0;
    h.dirty = 0;
    if (!all && !lit && !h.lit) return null;
    h.lit = lit;
    return { h, P, spots, all, row: 0, n: h.floors * 2 * h.nz };
  }
  // Rows of its light map worked out until `until` (performance.now(); one at least): true once it's whole
  rows(J, until = Infinity) {
    const { h, P, all } = J, D = this.data;
    const past = (x, z, x2, z2) => {   // how much of the light between two points of a floor the inner wall lets by
      if (!P) return 1;
      const u = P.x ? x : z, u2 = P.x ? x2 : z2;
      if ((u - P.c) * (u2 - P.c) >= 0) return 1;
      const k = (P.c - u) / (u2 - u), v = P.x ? z + (z2 - z) * k : x + (x2 - x) * k, i = Math.floor((v - P.a0) / P.w);
      return i < 0 || i >= P.n ? 0 : Math.max(0, 1 - P.cover[i]);
    };
    let holes = null, sp = null, of = -1;
    while (J.row < J.n) {
      const j = J.row % h.nz, lv = Math.floor(J.row / h.nz) & 1, f = J.row / (h.nz * 2) | 0, wall = f === 0;
      if (f !== of) { of = f; holes = h.holes.filter((o) => o.f === f); sp = J.spots.filter((o) => o.f === f); }
      const y = h.y + f * FLOOR + (lv ? HIGH : LOW), z = h.z0 + (h.z1 - h.z0) * j / (h.nz - 1);
      for (let i = 0; i < h.nx; i++) {
        const x = h.x0 + (h.x1 - h.x0) * i / (h.nx - 1);
        let e = 0, ex = 0, ez = 0, warm = 0;
        if (all) for (const o of holes) {
          const dx = o.x - x, dy = o.y - y, dz = o.z - z, d2 = dx * dx + dy * dy + dz * dz + 0.05, d = Math.sqrt(d2), c = (dx * o.nx + dy * o.ny + dz * o.nz) / d;
          if (c <= 0) continue;
          const g = o.area * c * o.sky / (Math.PI * d2 + o.area) * (wall ? past(x, z, o.x, o.z) : 1);
          e += g; ex += g * dx / d; ez += g * dz / d;
        }
        for (const o of sp) {
          const dx = o.x - x, dy = o.y - y, dz = o.z - z;
          warm += o.e * 0.35 / (Math.PI * (dx * dx + dy * dy + dz * dz) + 1.5) * (wall ? past(x, z, o.x, o.z) : 1);
        }
        const at = ((h.v + J.row) * W + h.u + i) * 4;
        if (all) { D[at] = half(e); D[at + 1] = half(ex); D[at + 2] = half(ez); } D[at + 3] = half(warm);
      }
      J.row++;
      if (until < Infinity && performance.now() >= until) break;
    }
    return J.row >= J.n;
  }
  // A frame's share: a few buildings looked over for a change, at most `most` worked out again; what was goes to `each`.
  // near: a building to look over every frame (the one the camera is in), and the first to be worked out
  // ms: the time it may take. A building not done by then is gone on with the next frame (`job`): a house half shot away has up to
  // ten times the openings of a whole one, and done in one go it had stopped a hot phone's frame for 27-70 ms, one after the
  // other while houses fell. Till it's whole, what `each` sent before stays on show
  step(alive, sun, most, each, near = -1, ms = Infinity) {
    const n = this.houses.length; if (!n) return 0;
    const until = ms < Infinity ? performance.now() + ms : Infinity, late = () => until < Infinity && performance.now() >= until;
    this.tick++;
    const soil = (h, d) => { if (!h.dirty) h.since = this.tick; h.dirty = Math.max(h.dirty, d); };
    if (sun && (!this.sun || (sun[0] - this.sun[0]) ** 2 + (sun[1] - this.sun[1]) ** 2 + (sun[2] - this.sun[2]) ** 2 > SUN_STEP)) { this.sun = [sun[0], sun[1], sun[2]]; for (const h of this.houses) soil(h, 1); }
    else if (!sun && this.sun) { this.sun = null; for (const h of this.houses) soil(h, 1); }   // (down)
    const look = (h) => { const s = this.signature(h, alive); if (s !== h.sig) { h.sig = s; soil(h, 2); } };
    for (let k = 0; k < Math.min(n, 8); k++) { this.turn = (this.turn + 1) % n; look(this.houses[this.turn]); }
    if (near >= 0 && this.houses[near]) look(this.houses[near]);
    let done = 0;
    while (done < most) {
      if (!this.job) {
        const h = this.next(near); if (!h) break;
        this.job = this.begin(h, alive, this.sun);
        if (!this.job) { if (late()) break; continue; }
      }
      if (!this.rows(this.job, until)) break;
      const h = this.job.h; this.job = null; each?.(h); done++;
      if (late()) break;
    }
    return done;
  }
  // The building to work out next: the one the camera is in, else what has waited longest - one whose blocks or doors changed before
  // one the sun alone moved on for, unless that has waited SUN_WAIT frames (houses may go on falling for minutes)
  next(near) {
    const q = this.houses[near]; if (q?.dirty) return q;
    let best = null, k = Infinity;
    for (const h of this.houses) {
      if (!h.dirty) continue;
      const v = h.since + (h.dirty > 1 ? 0 : SUN_WAIT);
      if (v < k) { k = v; best = h; }
    }
    return best;
  }
  // the house at a point of the world (its number in `houses`), or -1
  at(x, z) {
    const H = this.map.size / 2, i = Math.floor((x + H) / STEP), j = Math.floor((z + H) / STEP);
    return i < 0 || j < 0 || i >= this.n || j >= this.n ? -1 : this.index[j * this.n + i] - 1;
  }
}
