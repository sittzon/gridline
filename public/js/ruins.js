// The Coast's ruined castle and old watch tower dressed (their colliders: shared/gen/castle.js, boxes of surface 'castle'), and the
// observation tower of the last war on the sea stack. Drawing only: what stops a bullet or a soldier is as it was, so what's laid on
// top of a wall is low wherever somebody may crouch behind it. Every piece hangs off the blocks it lies on and goes with them: a
// column of wall is one source, which works out how high it stands now and lays broken stonework up against its higher neighbours,
// dressed stone round its windows and doors. The stone itself is MAT.RUIN (BOX_FS), its info 1 a single stone.

const LOW = 3;        // m over the ground: under this somebody may stand behind a wall's top
const STONE = [0.56, 0.54, 0.5], DRESSED = [0.6, 0.585, 0.545], DARK = [0.47, 0.455, 0.42], TIMBER = [0.2, 0.155, 0.11], IRON = [0.13, 0.09, 0.07], CONC = [0.46, 0.45, 0.42];

const ruin = (b) => b.surface === 'castle' && !b.ramp && !b.stair;
// a tumbled block: drawn as stones lying as they fell in place of its box (Renderer.boxLook leaves it out)
export const isRubble = (b) => b.surface === 'castle' && b.maxHp === 120;

const hash = (a, b = 0, c = 0) => { let h = Math.imul(Math.round(a * 97) ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(Math.round(b * 89) + 0x7f4a7c15, 0xc2b2ae35) ^ Math.imul(c + 1, 0x27d4eb2f); h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

// The castle's blocks by what they are: columns [{ fr, x0, z0, x1, z1, ids (from the foot up), cx, cz (in the world), next: [{ c, ax (0 along
// local x, 1 along z), sd }] }], rubble, vaults (over a passage), floors (a slab over a room) and the observation tower's footing
export function ruinParts(map) {
  const cols = new Map(), rubble = [], vaults = [], floors = []; let tower = null;
  for (const b of map.boxes) {
    if (b.surface === 'bunker' && b.kind !== 0 && b.fr === undefined && Math.abs(b.max[0] - b.min[0] - 7) < 0.01 && Math.abs(b.max[2] - b.min[2] - 7) < 0.01) tower = b;
    if (!ruin(b)) continue;
    const lo = b.lmin ?? b.min, hi = b.lmax ?? b.max;
    if (isRubble(b)) { rubble.push(b); continue; }
    if (!b.destructible) {
      const sx = hi[0] - lo[0], sz = hi[2] - lo[2], sy = hi[1] - lo[1];
      if (sy > 1 && Math.min(sx, sz) > 3 && Math.min(sx, sz) < 4.2 && Math.max(sx, sz) > 7) vaults.push(b);
      else if (sy < 0.55 && Math.min(sx, sz) > 2) floors.push(b);
      continue;
    }
    const k = [b.fr ?? -1, lo[0], lo[2], hi[0], hi[2]].map((v) => Math.round(v * 50)).join();
    let c = cols.get(k);
    if (!c) cols.set(k, c = { fr: b.fr, x0: lo[0], z0: lo[2], x1: hi[0], z1: hi[2], ids: [], cx: (b.min[0] + b.max[0]) / 2, cz: (b.min[2] + b.max[2]) / 2, next: [] });
    c.ids.push(b.id);
  }
  const list = [...cols.values()];
  for (const c of list) {
    c.ids.sort((p, q) => map.boxes[p].min[1] - map.boxes[q].min[1]);
    c.ground = map.heightAt(c.cx, c.cz);
    const f = c.fr === undefined ? null : map.frames[c.fr], w = Math.max(c.x1 - c.x0, c.z1 - c.z0);
    for (const o of list) {
      const dx = o.cx - c.cx, dz = o.cz - c.cz, d = Math.hypot(dx, dz);
      if (o === c || d > Math.max(w, 2) + 0.7 || d < 0.3) continue;
      const lx = f ? dx * f.c + dz * f.s : dx, lz = f ? dz * f.c - dx * f.s : dz, ax = Math.abs(lx) / (c.x1 - c.x0) >= Math.abs(lz) / (c.z1 - c.z0) ? 0 : 1, l = ax ? lz : lx;
      if (Math.abs(ax ? lx : lz) > 1.2) continue;   // (past a corner)
      c.next.push({ c: o, ax, sd: Math.sign(l) });
    }
    c.along = c.next.filter((n) => n.ax === 0).length >= c.next.filter((n) => n.ax === 1).length ? 0 : 1;
  }
  return { cols: list, rubble, vaults, floors, tower };
}

// src(fr, fn): a source in a frame; A(id): does it stand; put(x, y, z, sx, sy, sz, col, mat, { yaw, pitch, roll, taper, info })
export function dressRuins(map, MAT, src, A, put) {
  const P = ruinParts(map), box = (id) => map.boxes[id];
  const topOf = (c) => { let t = -Infinity; for (const id of c.ids) if (A(id)) t = Math.max(t, box(id).max[1]); return t; };
  const one = (x, y, z, sx, sy, sz, o = {}, col = STONE) => put(x, y, z, sx, sy, sz, col, MAT.RUIN, { info: 1, ...o });

  for (const c of P.cols) src(c.fr, () => {
    const top = topOf(c);
    if (top === -Infinity) return;
    const W = c.x1 - c.x0, D = c.z1 - c.z0, mx = (c.x0 + c.x1) / 2, mz = (c.z0 + c.z1) / 2, r = (k) => hash(c.cx, c.cz, k), high = top - c.ground > LOW;
    // the broken top: stones stepped up against each higher neighbour, a few loose ones between
    let q = 10;
    const taken = [0, 0];
    for (const n of c.next) {
      if (n.ax !== c.along) continue;
      const rise = topOf(n.c) - top;
      if (!(rise > 0.35)) continue;
      taken[n.sd < 0 ? 0 : 1] = 1;
      const len = n.ax ? D : W, wide = n.ax ? W : D, most = Math.min(rise - 0.1, high ? 1.5 : 0.28), tiers = Math.max(1, Math.round(most / 0.48)), h = most / tiers;
      for (let t = 0; t < tiers; t++) {
        const run = len * (0.8 - 0.62 * (t + 0.5 * r(q++)) / tiers), parts = Math.max(1, Math.round(wide / 1.6));
        for (let p = 0; p < parts; p++) {
          const l = Math.max(0.3, run * (0.7 + 0.5 * r(q++))), wp = wide / parts, v = -wide / 2 + (p + 0.5) * wp, u = n.sd * (len / 2 - l / 2), hh = h * (0.86 + 0.24 * r(q++));
          one(mx + (n.ax ? v : u), top + t * h + hh / 2 - 0.03, mz + (n.ax ? u : v), n.ax ? wp * 0.96 : l, hh, n.ax ? l : wp * 0.96, { yaw: (r(q++) - 0.5) * 0.1 }, r(q++) < 0.3 ? DARK : STONE);
        }
      }
    }
    const thick = Math.min(W, D) >= 2.5, loose = high ? 2 + Math.floor(r(1) * 2) : 1;
    for (let k = 0; k < loose; k++) {
      let u = (r(q++) - 0.5) * 0.8, v = (r(q++) - 0.5) * 0.8;
      if (thick) { const e = 0.5 - 0.35 / (c.along ? W : D); if (c.along) u = Math.sign(u) * e; else v = Math.sign(v) * e; }   // (a wall walk: along its edges, not in the way)
      if (taken[(c.along ? v : u) < 0 ? 0 : 1]) continue;
      const s = 0.35 + 0.5 * r(q++), h = high ? 0.16 + 0.26 * r(q++) : 0.08 + 0.1 * r(q++);
      one(mx + u * W, top + h / 2 - 0.05, mz + v * D, s, h, s * (0.6 + 0.4 * r(q++)), { yaw: r(q++) * 3, pitch: (r(q++) - 0.5) * 0.16, taper: 0.2 }, r(q++) < 0.3 ? DARK : STONE);
    }
    // its window and door: a gap between two of its blocks that stand, or under the lowest
    const up = c.ids.filter((id) => A(id)), gaps = [];
    if (box(up[0]).min[1] - c.ground > 1.4 && box(up[0]).min[1] - c.ground < 4) gaps.push([c.ground, box(up[0]).min[1], true]);
    for (let k = 1; k < up.length; k++) { const a = box(up[k - 1]).max[1], b = box(up[k]).min[1]; if (b - a > 1.2 && b - a < 2.9) gaps.push([a, b, false]); }
    const len = c.along ? D : W, deep = c.along ? W : D;
    const at = (u, y, v, su, sy, sv, o, col) => (c.along ? one(mx + v, y, mz + u, sv, sy, su, o && { pitch: -(o.tilt ?? 0) }, col) : one(mx + u, y, mz + v, su, sy, sv, o && { roll: o.tilt ?? 0 }, col));
    for (const [ya, yb, door] of gaps) for (const f of [-1, 1]) {
      const v = f * (deep / 2 - 0.12);
      for (let k = 0; k < 5; k++) { const w = len / 5 + 0.06, s = k - 2; at(s * w, yb + 0.24 + (s ? 0 : 0.05), v, w - 0.025, s ? 0.46 : 0.58, 0.36, { tilt: -s * 0.07 }, s ? DRESSED : STONE); }   // a flat arch, its keystone
      for (const sd of [-1, 1]) {   // the corners under it rounded off, the jambs long and short
        at(sd * (len / 2 - 0.13), yb - 0.13, 0, 0.5, 0.16, deep - 0.1, { tilt: -sd * 0.78 }, DARK);
        const wall = c.next.some((n) => n.ax === c.along && n.sd === sd && n.c.fr === c.fr && topOf(n.c) > yb + 0.4);   // (a round tower's next stretch turns away: the jamb stays inside the opening)
        const rows = Math.max(3, Math.round((yb - ya) / 0.5)), h = (yb - ya) / rows;
        for (let k = 0; k < rows; k++) { const w = k % 2 ? 0.52 : 0.3; at(wall ? sd * (len / 2 + w / 2 - 0.1) : sd * (len / 2 - 0.09), ya + (k + 0.5) * h, v, wall ? w : 0.16, h - 0.02, 0.36, null, k % 3 ? DRESSED : STONE); }
      }
      if (!door) at(0, ya + 0.02, v + f * 0.05, len + 0.5, 0.17, 0.42, null, DRESSED);   // the sill
    }
    // arrow loops, long walled up, in the high blank walls
    if (!gaps.length && top - c.ground > 6.5 && r(3) < 0.24) for (const f of [-1, 1]) {
      const y = c.ground + 3.6 + r(4) * 0.8 + (top - c.ground > 13 && r(5) < 0.6 ? 5.5 : 0), v = f * (deep / 2 + 0.01), dark = (su, sy) => (c.along ? put(mx + v + f * 0.05, y, mz, 0.06, sy, su, [0.02, 0.02, 0.02], MAT.RUIN, { info: 1 }) : put(mx, y, mz + v + f * 0.05, su, sy, 0.06, [0.02, 0.02, 0.02], MAT.RUIN, { info: 1 }));
      for (const sd of [-1, 1]) for (let k = 0; k < 4; k++) at(sd * (0.09 + (k % 2 ? 0.2 : 0.14)), y - 0.6 + k * 0.4, v, k % 2 ? 0.4 : 0.28, 0.38, 0.1, null, DRESSED);
      at(0, y + 0.92, v, 0.74, 0.26, 0.12, null, DRESSED); at(0, y - 0.9, v, 0.7, 0.18, 0.14, null, DRESSED);
      dark(0.15, 1.6); dark(0.4, 0.14);
    }
  });

  // tumbled stones
  for (const b of P.rubble) src(b.fr, () => {
    if (!A(b.id)) return;
    const lo = b.lmin ?? b.min, hi = b.lmax ?? b.max, sx = hi[0] - lo[0], sy = hi[1] - lo[1], sz = hi[2] - lo[2], r = (k) => hash(b.min[0], b.min[2], k + 40), mx = (lo[0] + hi[0]) / 2, my = (lo[1] + hi[1]) / 2, mz = (lo[2] + hi[2]) / 2;
    const nx = sx > 1.1 ? 2 : 1, nz = sz > 1.1 ? 2 : 1; let q = 0;
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
      const w = sx / nx, d = sz / nz, h = sy * (0.88 + 0.14 * r(q++));
      one(lo[0] + (i + 0.5) * w, hi[1] - sy + h / 2, lo[2] + (j + 0.5) * d, w * 1.0, h, d * 1.0, { yaw: (r(q++) - 0.5) * 0.7, pitch: (r(q++) - 0.5) * 0.24, roll: (r(q++) - 0.5) * 0.24, taper: 0.12 + 0.16 * r(q++) }, r(q++) < 0.35 ? DARK : STONE);
    }
    for (let k = 0; k < 2; k++) { const a = r(q++) * 6.28, s = 0.22 + 0.25 * r(q++), R = Math.max(sx, sz) * 0.62; one(mx + Math.cos(a) * R, my - sy * 0.18, mz + Math.sin(a) * R, s, s * 0.7, s * 0.85, { yaw: r(q++) * 3, pitch: r(q++) * 0.5, taper: 0.25 }); }
  });

  // a passage's vault: the arch under it from end to end, a ring of dressed stones on each face, the portcullis stuck in its slot
  for (const b of P.vaults) src(b.fr, () => {
    const lo = b.lmin ?? b.min, hi = b.lmax ?? b.max, az = hi[2] - lo[2] > hi[0] - lo[0], w = (az ? hi[0] - lo[0] : hi[2] - lo[2]), L = az ? hi[2] - lo[2] : hi[0] - lo[0], mx = (lo[0] + hi[0]) / 2, mz = (lo[2] + hi[2]) / 2, y = lo[1];
    const a = Math.min(w, 3.3) / 2, rise = 0.9, R = (a * a + rise * rise) / (2 * rise), cy = y - R, th = Math.asin(a / R), N = 11;
    const on = (u, yy, s, su, sy, sl, t, col, mat = MAT.RUIN, info = 1) => (az ? put(mx + u, yy, mz + s, su, sy, sl, col, mat, { roll: -t, info }) : put(mx + s, yy, mz + u, sl, sy, su, col, mat, { pitch: t, info }));
    for (let k = 0; k < N; k++) {
      const t = -th + 2 * th * (k + 0.5) / N, ring = (rr, d, s, l, col) => on(Math.sin(t) * rr, cy + Math.cos(t) * rr, s, 2 * th * rr / N + 0.03, d, l, t, col);
      ring(R + 0.24, 0.5, 0, L - 0.1, k % 2 ? STONE : DARK);
      for (const e of [-1, 1]) ring(R + 0.27, 0.58, e * (L / 2 - 0.1), 0.42, k % 2 ? DRESSED : STONE);
    }
    const s = L / 2 - 1.3;
    for (let k = -4; k <= 4; k++) on(k * a / 4.6, y - 0.45 - 0.1 * hash(k, L), s, 0.07, 1.0, 0.07, 0, IRON, MAT.PAINT, 0.95);
    for (const yy of [y - 0.3, y - 0.65]) on(0, yy, s, 2 * a - 0.2, 0.07, 0.05, 0, IRON, MAT.PAINT, 0.95);
    for (const e of [-1, 1]) on(0, y + 1.55, e * (L / 2 + 0.02), 1.1, 0.8, 0.14, 0, DRESSED);   // a worn panel over the arch
  });

  // the joists under the floors that are left
  for (const b of P.floors) src(b.fr, () => {
    const lo = b.lmin ?? b.min, hi = b.lmax ?? b.max, sx = hi[0] - lo[0], sz = hi[2] - lo[2], across = sx < sz, long = across ? sz : sx, n = Math.max(2, Math.round(long / 0.85));
    for (let k = 0; k < n; k++) { const u = -long / 2 + (k + 0.5) * long / n; put((lo[0] + hi[0]) / 2 + (across ? 0 : u), lo[1] - 0.1, (lo[2] + hi[2]) / 2 + (across ? u : 0), across ? sx : 0.2, 0.24, across ? 0.2 : sz, TIMBER, MAT.TIMBER, {}); }
  });

  if (P.tower) src(undefined, () => observation(P.tower, MAT, put));
}

// The observation tower (obsTower in shared/gen/castle.js: 7 m square, three levels of 3.6 m, slits 1.35-1.75 m up, the top one's nearly
// the whole face; its door to the west): hoods over the slits, corner piers and bands, a steel door standing open, a rail, ladder and mast on its roof
function observation(b, MAT, put) {
  const W = 7, LV = 3.6, x = b.min[0], z = b.min[2], y = b.max[1], m = W / 2, conc = (...a) => put(...a, CONC, MAT.CONCRETE, {}), steel = [0.2, 0.22, 0.19], iron = (px, py, pz, sx, sy, sz, o = {}) => put(px, py, pz, sx, sy, sz, steel, MAT.PAINT, { info: 0.75, ...o });
  const H = 3 * LV - 0.3;
  for (const sx of [0, 1]) for (const sz of [0, 1]) conc(x + sx * W + (sx ? -0.2 : 0.2), y + H / 2 - 0.4, z + sz * W + (sz ? -0.2 : 0.2), 0.62, H + 0.8, 0.62);
  for (const [px, pz, sx, sz] of [[m, 0, W + 0.5, 0.5], [m, W, W + 0.5, 0.5], [W, m, 0.5, W + 0.5], [0, 1.1, 0.5, 2.4], [0, 5.65, 0.5, 2.9]]) put(x + px, y + 0.1, z + pz, sx, 1.5, sz, [0.36, 0.36, 0.32], MAT.CONCRETE, {});   // a darker plinth, left out at the door
  for (const e of [-1, 1]) for (let k = 0; k < 8; k++) { const u = (k + 0.5) * (W + 1.6) / 8 - 0.8; conc(x + u, y + 3 * LV - 0.45, z + m + e * (W / 2 + 0.3), 0.22, 0.32, 0.56); conc(x + m + e * (W / 2 + 0.3), y + 3 * LV - 0.45, z + u, 0.56, 0.32, 0.22); }   // brackets under the roof's edge
  const face = (s, u, py, out, su, sy, sd, mat = conc) => (s === 'n' ? mat(x + u, py, z - out, su, sy, sd) : s === 's' ? mat(x + u, py, z + W + out, su, sy, sd) : s === 'w' ? mat(x - out, py, z + u, sd, sy, su) : mat(x + W + out, py, z + u, sd, sy, su));
  for (const s of ['n', 'e', 's', 'w']) for (let L = 0; L < 3; L++) {
    const ya = y + L * LV;
    if (L) face(s, m, ya, 0.05, W - 0.6, 0.26, 0.14);
    if (L === 0 && (s === 's' || s === 'w')) continue;
    const w = L === 2 ? W - 1.2 : W - 2.4;
    face(s, m, ya + 1.86, 0.2, w + 0.5, 0.16, 0.5); face(s, m, ya + 1.26, 0.07, w + 0.3, 0.14, 0.22);
    for (const e of [-1, 1]) face(s, m + e * (w / 2 + 0.16), ya + 1.55, 0.08, 0.18, 0.44, 0.24);
  }
  face('w', 3.3, y + 2.42, 0.25, 2.0, 0.2, 0.6);   // the door's canopy, the door swung back against the wall
  face('w', 4.8, y + 1.15, 0.14, 1.36, 2.2, 0.08, iron);
  for (const yy of [0.35, 1.15, 1.95]) face('w', 4.8, y + yy, 0.2, 1.3, 0.09, 0.05, iron);
  const R = y + 3 * LV + 1.2, a = 0.6;
  for (const [px, pz, sx, sz] of [[m, -a, W + 1.2, 0.05], [m, W + a, W + 1.2, 0.05], [-a, m, 0.05, W + 1.2], [W + a, m, 0.05, W + 1.2]]) iron(x + px, R + 0.32, z + pz, sx, 0.05, sz);
  for (let k = 0; k <= 4; k++) for (const [px, pz] of [[-a + k * (W + 1.2) / 4, -a], [-a + k * (W + 1.2) / 4, W + a], [-a, -a + k * (W + 1.2) / 4], [W + a, -a + k * (W + 1.2) / 4]]) iron(x + px, R + 0.15, z + pz, 0.05, 0.36, 0.05);
  const mx = x + W - 0.35, mz = z + W - 0.35;   // the aerial, in the roof's corner
  iron(mx, R + 2.4, mz, 0.09, 6.8, 0.09); iron(mx, R + 4.4, mz, 1.5, 0.04, 0.04); iron(mx, R + 3.6, mz, 0.04, 0.04, 1.1);
  for (const [dx, dz] of [[-0.7, 0], [0.7, 0], [0, 0.55], [0, -0.55]]) iron(mx + dx, R + (dz ? 3.75 : 4.6), mz + dz, 0.03, 0.4, 0.03);
}
