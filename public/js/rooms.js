// What people left in their rooms: tables laid, curtains, pans, coats and tools on the walls, beds made up, books and papers on the floor,
// plaster fallen from the ceiling where a house has been through something. Over the furniture the map has (mapgen.js, Furnishing) and by what
// each room is for (room.kind). Made by the page from the house alone, so every player finds the same things in the same places.
//
// It's drawing alone: nobody and no shot meets any of it. So on a floor nothing is higher than LOW and off a wall nothing stands out further
// than OFF, and a curtain hangs beside its window, never over it: what a bullet goes through may not hide a soldier.
import { mat4 } from '/fieldkit/core/math.js';
import { turnInstance, toLocalX, toLocalZ } from '/shared/frames.js';
import { ROWS, wallsOf } from './masonry.js';

export const LOW = 0.24, OFF = 0.16;
const S = 20, CLOTH = 4, METAL = 5, TIMBER = 18, RUIN = 36, CUT = 3;
const WOOD = [[0.36, 0.26, 0.16], [0.28, 0.19, 0.11], [0.44, 0.34, 0.22]], PAPER = [[0.76, 0.72, 0.6], [0.7, 0.64, 0.5], [0.8, 0.78, 0.7]];
const CHINA = [[0.82, 0.8, 0.74], [0.74, 0.78, 0.8], [0.8, 0.74, 0.62]], BOOK = [[0.4, 0.12, 0.09], [0.14, 0.22, 0.32], [0.16, 0.26, 0.15], [0.42, 0.31, 0.14], [0.22, 0.17, 0.13]];
const CURTAIN = [[0.55, 0.2, 0.14], [0.3, 0.38, 0.46], [0.62, 0.54, 0.38], [0.36, 0.42, 0.28], [0.7, 0.66, 0.56]], COAT = [[0.2, 0.19, 0.17], [0.28, 0.22, 0.15], [0.18, 0.22, 0.26]], QUILT = [[0.5, 0.2, 0.16], [0.28, 0.34, 0.44], [0.56, 0.5, 0.38], [0.34, 0.38, 0.26]];
const IRON = [0.11, 0.11, 0.11], COPPER = [0.5, 0.26, 0.14], GLASS = [0.1, 0.19, 0.11], PLASTER = [0.62, 0.59, 0.52];
const hash = (a, b = 0, c = 0) => { let h = Math.imul(Math.round(a * 97) ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(Math.round(b * 89) + 0x7f4a7c15, 0xc2b2ae35) ^ Math.imul(Math.round(c * 83) + 1, 0x27d4eb2f); h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const shade = (c, k) => [c[0] * k, c[1] * k, c[2] * k], of = (l, r) => l[Math.floor(r * l.length) % l.length];

// House b's rooms as instances of the unit box (Float32Array), or null. vis: which blocks stand; props: the furniture in it
export function roomBits(map, b, vis, props) {
  if (b.barn || b.station || !b.rooms?.length) return null;
  const W = wallsOf(map, b); if (!W) return null;
  const out = [], m = mat4.create(), f = b.fr === undefined ? null : map.frames[b.fr], t = b.t || 0.4, ix0 = b.x0 + t, iz0 = b.z0 + t, ix1 = b.x1 - t, iz1 = b.z1 - t, P = b.partition;
  const put = (x, y, z, sx, sy, sz, c, mat, yaw = 0, pitch = 0, roll = 0, info = mat === RUIN ? CUT : 0) => { const a = new Float32Array(S); mat4.compose(m, x, y, z, yaw, pitch, roll, sx, sy, sz); a.set(m); a[11] = info; a[16] = c[0]; a[17] = c[1]; a[18] = c[2]; a[19] = mat; if (f) turnInstance(a, f); out.push(a); };
  // (something round: strips across each other, eight sides; two do for what's small)
  const round = (x, y, z, d, h, c, mat, yaw = 0) => { const n = d > 0.1 ? 4 : 2; for (let k = 0; k < n; k++) put(x, y + h / 2, z, d, h * (1 - k * 0.004), d * (n === 4 ? 0.414 : 0.62), c, mat, yaw + k * Math.PI / n); };
  const slabs = (b.slabIds || []).map((id) => { const k = map.boxes[id]; return [id, k.lmin ?? k.min, k.lmax ?? k.max]; });
  const mine = (props || []).filter((p) => !p.tilt && !(p.support >= 0 && !vis[p.support])).map((p) => ({ t: p.t, y: p.y, x: f ? toLocalX(f, p.x, p.z) : p.x, z: f ? toLocalZ(f, p.x, p.z) : p.z, yaw: f ? p.yaw - f.yaw : p.yaw }));
  b.rooms.forEach((R, ri) => {
    const fl = R.floor, y = fl ? b.y0 + 3.2 * fl + 0.25 : b.y0 + (b.floorId !== undefined ? 0.05 : 0), sy = b.y0 + 3.2 * fl, row = fl * 3 + 1, worn = b.cond === 1, ruin = b.cond === 2, kind = R.kind;
    const r = (k) => hash(b.id * 7 + ri, k, 3), W0 = R.x1 - R.x0, D0 = R.z1 - R.z0;
    const floorAt = (x, z) => {
      if (x < R.x0 + 0.1 || x > R.x1 - 0.1 || z < R.z0 + 0.1 || z > R.z1 - 0.1) return false;
      if (fl) return slabs.some(([id, lo, hi]) => vis[id] && Math.abs(lo[1] - sy) < 0.05 && x > lo[0] && x < hi[0] && z > lo[2] && z < hi[2]);
      const q = b.stairRect; return b.floorId !== undefined && !(q && x > q[0] - 0.1 && x < q[2] + 0.1 && z > q[1] - 0.1 && z < q[3] + 0.1);
    };
    const here = mine.filter((p) => Math.abs(p.y - y) < 0.5 && p.x > R.x0 && p.x < R.x1 && p.z > R.z0 && p.z < R.z1);
    // ---- the floor: what fell and what was dropped ----
    const scatter = (n, k0, lay, wall = 0) => { for (let i = 0; i < n; i++) { const u = (k) => r(k0 + i * 7 + k); let x = R.x0 + 0.2 + u(0) * (W0 - 0.4), z = R.z0 + 0.2 + u(1) * (D0 - 0.4); if (u(2) < wall) { if (u(3) < 0.5) x = u(4) < 0.5 ? R.x0 + 0.15 + 0.25 * u(0) : R.x1 - 0.15 - 0.25 * u(0); else z = u(4) < 0.5 ? R.z0 + 0.15 + 0.25 * u(1) : R.z1 - 0.15 - 0.25 * u(1); } if (floorAt(x, z)) lay(x, z, u); } };
    const size = Math.min(1.6, W0 * D0 / 22);
    if (worn || ruin) {
      scatter(Math.round(44 * size), 1000, (x, z, u) => { const s = 0.03 + 0.1 * u(5) ** 2; put(x, y + s * 0.2, z, s * 1.5, s * 0.5, s, shade(PLASTER, 0.75 + 0.3 * u(6)), RUIN, u(4) * 6.3, (u(3) - 0.5) * 0.4, 0, 2); }, 0.55);
      scatter(3, 1300, (x, z, u) => { for (let i = 0; i < 4; i++) put(x + (hash(x, i) - 0.5) * 0.25, y + 0.008, z + (hash(z, i) - 0.5) * 0.25, 0.05, 0.008, 0.035 + 0.02 * hash(i, x), CHINA[i % 3], RUIN, u(5) * 6 + i * 2); });
    }
    scatter(Math.round((worn ? 14 : ruin ? 4 : 2) * size), 1400, (x, z, u) => put(x, y + 0.006 + 0.002 * u(6), z, 0.21, 0.003, 0.29, shade(of(PAPER, u(5)), 0.8 + 0.2 * u(6)), RUIN, u(4) * 6.3, 0, (u(3) - 0.5) * 0.04));
    if (worn) scatter(2, 1600, (x, z, u) => { put(x, y + 0.035, z, 0.07, 0.07, 0.19, GLASS, METAL, u(5) * 6.3); put(x + Math.sin(u(5) * 6.3) * 0.13, y + 0.035, z + Math.cos(u(5) * 6.3) * 0.13, 0.03, 0.03, 0.08, GLASS, METAL, u(5) * 6.3); });
    if (ruin) return;
    if (worn) scatter(Math.round(5 * size), 1900, (x, z, u) => put(x, y + 0.014, z, 0.05 + 0.05 * u(5), 0.022, 0.3 + 0.5 * u(6), shade(of(WOOD, u(5)), 0.9), TIMBER, u(4) * 6.3));   // (laths and bits of board)
    if (kind === 'store') scatter(Math.round(16 * size), 2000, (x, z, u) => put(x, y + 0.006, z, 0.012, 0.006, 0.14 + 0.16 * u(5), [0.56, 0.47, 0.26], CLOTH, u(4) * 6.3));   // (straw)
    if (kind === 'living' || kind === 'bed' || kind === 'cottage') scatter(worn ? 5 : 1, 1700, (x, z, u) => { const c = of(BOOK, u(5)), a = u(4) * 6.3; put(x, y + 0.02, z, 0.15, 0.036, 0.21, c, CLOTH, a); put(x + 0.006, y + 0.02, z, 0.146, 0.028, 0.204, PAPER[0], RUIN, a); });
    // ---- on the furniture ----
    for (const p of here) {
      const cy = Math.cos(p.yaw), si = Math.sin(p.yaw), q = (k) => hash(p.x, p.z, k), on = (lx, lz) => [p.x + cy * lx + si * lz, p.z - si * lx + cy * lz];
      if (p.t === 'table') {
        const top = p.y + 0.771;
        if (kind === 'living') {
          for (let i = 0; i < 3; i++) { const [x, z] = on(-0.3 + i * 0.3, (q(i) - 0.5) * 0.3); if (q(i + 5) < 0.5) put(x, top + 0.004 + i * 0.002, z, 0.3, 0.004, 0.42, of(PAPER, q(i + 9)), RUIN, p.yaw + (q(i + 11) - 0.5)); else for (let j = 0; j < 1 + Math.floor(q(i + 13) * 3); j++) put(x, top + 0.018 + j * 0.037, z, 0.15, 0.034, 0.21, of(BOOK, q(i * 3 + j + 15)), CLOTH, p.yaw + q(i + j + 19)); }
        } else {
          if (q(1) < 0.55) { put(p.x, top + 0.003, p.z, 1.34, 0.005, 0.8, of(CHINA, q(2)), CLOTH, p.yaw); for (const s of [-1, 1]) { const [x, z] = on(0, s * 0.398); put(x, top - 0.09, z, 1.34, 0.19, 0.008, shade(of(CHINA, q(2)), 0.92), CLOTH, p.yaw); } }   // a cloth over it
          for (const [i, lx, lz] of [[0, -0.35, 0.22], [1, 0.33, 0.2], [2, -0.3, -0.21], [3, 0.36, -0.2]]) {
            if (q(i + 20) < (worn ? 0.5 : 0.2)) continue;
            const [x, z] = on(lx + 0.06 * (q(i + 24) - 0.5), lz), c = of(CHINA, q(3)); round(x, top + 0.005, z, 0.21, 0.014, c, RUIN, p.yaw); round(x, top + 0.019, z, 0.15, 0.003, shade(c, 0.8), RUIN, p.yaw);
            const [cx, cz] = on(lx + 0.19, lz * 0.75); if (q(i + 28) < 0.6) round(cx, top + 0.005, cz, 0.075, 0.075, c, RUIN, 0.4);
            const [kx, kz] = on(lx + 0.14, lz); put(kx, top + 0.008, kz, 0.018, 0.004, 0.19, [0.5, 0.5, 0.48], METAL, p.yaw);
          }
          const [x, z] = on(0.02, 0.02), [x2, z2] = on(-0.1, 0.05); round(x, top + 0.005, z, 0.075, 0.19, GLASS, METAL); round(x, top + 0.19, z, 0.03, 0.08, GLASS, METAL);
          if (q(33) < 0.6) { put(x2, top + 0.014, z2, 0.3, 0.02, 0.18, WOOD[2], TIMBER, p.yaw + 0.3); put(x2, top + 0.06, z2, 0.2, 0.08, 0.1, [0.5, 0.32, 0.15], RUIN, p.yaw + 0.4); }
        }
      } else if (p.t === 'bed') {
        const c = of(QUILT, q(1)), [x, z] = on(0, 0.68), [x2, z2] = on(0, -0.3), rum = worn ? 0.12 : 0.02;
        put(x, p.y + 0.5, z, 0.62, 0.11, 0.36, [0.78, 0.76, 0.7], CLOTH, p.yaw + (q(2) - 0.5) * 0.4, -0.12);
        put(x2, p.y + 0.475, z2, 1.0, 0.05, 1.25, c, CLOTH, p.yaw + (q(3) - 0.5) * rum); const [x3, z3] = on(0, 0.36); put(x3, p.y + 0.5, z3, 1.0, 0.055, 0.2, shade(c, 1.35), CLOTH, p.yaw + (q(3) - 0.5) * rum);   // (turned down at the top)
        for (const s of [-1, 1]) { const [X, Z] = on(s * 0.498, -0.3); put(X, p.y + 0.36, Z, 0.012, 0.25, 1.25, shade(c, 0.85), CLOTH, p.yaw + (q(3) - 0.5) * rum); }
        const [sx, sz] = on(0.72, -0.5); if (floorAt(sx, sz)) for (const d of [0, 0.13]) put(sx + cy * d, y + 0.045, sz - si * d, 0.09, 0.09, 0.27, [0.13, 0.09, 0.06], CLOTH, p.yaw + 0.2 * d);   // boots
      } else if (p.t === 'stove') {
        const [x, z] = on(-0.22, -0.03); round(x, p.y + 0.935, z, 0.24, 0.17, q(1) < 0.5 ? COPPER : IRON, METAL); round(x, p.y + 1.1, z, 0.25, 0.012, IRON, METAL);
      } else if (p.t === 'workbench') {
        for (let i = 0; i < 4; i++) { const [x, z] = on(-0.45 + i * 0.28, -0.05 + 0.3 * (q(i) - 0.5)); if (q(i + 4) < 0.5) { put(x, p.y + 0.925, z, 0.03, 0.03, 0.3, WOOD[2], TIMBER, q(i + 8) * 6); } else put(x, p.y + 0.935, z, 0.07, 0.07, 0.2, of([IRON, WOOD[1]], q(i + 12)), q(i + 12) < 0.5 ? METAL : TIMBER, q(i + 8) * 6); }
      }
    }
    // ---- the walls: [side][stretches taken] ----
    const outer = (s) => (s === 0 && Math.abs(R.z0 - iz0) < 1e-3 ? 0 : s === 1 && Math.abs(R.z1 - iz1) < 1e-3 ? 1 : s === 2 && Math.abs(R.x0 - ix0) < 1e-3 ? 2 : s === 3 && Math.abs(R.x1 - ix1) < 1e-3 ? 3 : -1);
    const HB = b.hearth, taken = [0, 1, 2, 3].map((s) => {
      const wi = outer(s), l = [];
      if (wi >= 0) { if (!fl) for (const [w, a, z] of b.doorSpans || []) if (w === wi) l.push([a - 0.25, z + 0.25]); for (const [w, a, z, q] of b.winSpans || []) if (w === wi && q === row) l.push([a - 0.3, z + 0.3]); if (HB && HB.wi === wi) l.push([HB.u - 0.9, HB.u + 0.9]); }
      else if (P && !fl) l.push([P.d0 - 0.25, P.d1 + 0.25]);
      for (const p of here) { const a = s < 2 ? p.x : p.z, d = s === 0 ? p.z - R.z0 : s === 1 ? R.z1 - p.z : s === 2 ? p.x - R.x0 : R.x1 - p.x; if (d < 0.6 && /wardrobe|shelf|dresser|stove|workbench|picture/.test(p.t)) l.push([a - 0.85, a + 0.85]); }
      for (const q of [b.stairRect, b.stairRect2]) if (q) l.push(s < 2 ? [q[0] - 0.2, q[2] + 0.2] : [q[1] - 0.2, q[3] + 0.2]);
      return l;
    });
    // a place at u along side s, o out from it: [x, z, yaw] with +z into the wall
    const at = (s, u, o) => (s === 0 ? [u, R.z0 + o, Math.PI] : s === 1 ? [u, R.z1 - o, 0] : s === 2 ? [R.x0 + o, u, -Math.PI / 2] : [R.x1 - o, u, Math.PI / 2]);
    const behind = (s, u, yy) => { const [x, z] = at(s, u, -0.06); return W.some((w) => vis[w.id] && x > w.lo[0] - 0.01 && x < w.hi[0] + 0.01 && z > w.lo[2] - 0.01 && z < w.hi[2] + 0.01 && yy > w.lo[1] && yy < w.hi[1]); };
    const hang = (s, u, yy, o, sx, h, d, c, mat, roll = 0) => { const [x, z, a] = at(s, u, o + d / 2); put(x, yy, z, sx, h, d, c, mat, a, 0, roll); };
    const wall = (k, wide, yy, lay) => {   // somewhere free for a thing this wide: once, on the first side with room
      for (let i = 0; i < 4; i++) {
        const s = (Math.floor(r(k) * 4) + i) % 4, lo = (s < 2 ? R.x0 : R.z0) + wide / 2 + 0.15, hi = (s < 2 ? R.x1 : R.z1) - wide / 2 - 0.15;
        for (let j = 0; j < 9 && hi > lo; j++) {
          const u = lo + (hi - lo) * ((r(k + 1) + j * 0.382) % 1); if (taken[s].some(([a, z]) => u + wide / 2 > a && u - wide / 2 < z)) continue;
          if (!behind(s, u - wide * 0.45, y + yy) || !behind(s, u + wide * 0.45, y + yy)) continue;
          taken[s].push([u - wide / 2 - 0.1, u + wide / 2 + 0.1]); lay(s, u); return;
        }
      }
    };
    for (const [wi, a, z, q] of b.winSpans || []) {   // curtains, drawn back to both sides of their window
      const s = [0, 1, 2, 3].find((k) => outer(k) === wi); if (q !== row || s === undefined || (a + z) / 2 < (s < 2 ? R.x0 : R.z0) || (a + z) / 2 > (s < 2 ? R.x1 : R.z1) || kind === 'store' || wi === b.shop && !fl) continue;
      const c = of(CURTAIN, hash(b.id, fl, 7)), top = b.y0 + ROWS[q][1] + 0.1, in0 = (s < 2 ? R.x0 : R.z0) + 0.05, in1 = (s < 2 ? R.x1 : R.z1) - 0.05, ra = Math.max(in0, a - 0.27), rz = Math.min(in1, z + 0.27); if (!behind(s, a - 0.15, top) || !behind(s, z + 0.15, top)) continue;
      hang(s, (ra + rz) / 2, top + 0.02, 0.05, rz - ra, 0.022, 0.022, [0.3, 0.22, 0.12], TIMBER);
      for (const e of [-1, 1]) {
        if (worn && hash(a, wi, e + 5) < 0.45) continue;
        const long = worn ? 0.5 + 0.8 * hash(z, wi, e) : 1.5;
        for (let i = 0; i < 4; i++) { const u = (e < 0 ? a : z) + e * (0.2 - i * 0.075); if (u > in0 && u < in1) hang(s, u, top - long / 2 - (worn ? 0.04 * i * hash(a, i) : 0), 0.035 + 0.025 * (i % 2), 0.085, long, 0.03, shade(c, i % 2 ? 1.05 : 0.8), CLOTH, worn ? e * 0.03 : 0); }
      }
    }
    if (kind === 'kitchen' || kind === 'cottage') wall(50, 1.2, 1.7, (s, u) => {   // pans on a rail
      hang(s, u, y + 1.75, 0.03, 1.15, 0.03, 0.02, IRON, METAL);
      for (let i = 0; i < 5; i++) { if (worn && r(60 + i) < 0.4) continue; const v = u - 0.46 + i * 0.23, d = 0.13 + 0.07 * r(65 + i), c = r(70 + i) < 0.5 ? COPPER : IRON; hang(s, v, y + 1.66, 0.03, 0.02, 0.17, 0.012, IRON, METAL); for (let k = 0; k < 4; k++) hang(s, v, y + 1.57 - d / 2, 0.02, d, d * 0.414, 0.045 + k * 0.0005, c, METAL, k * 0.785); }
    });
    if (kind === 'kitchen' || kind === 'store' || kind === 'cottage') wall(80, 1.0, 1.5, (s, u) => {   // a shelf of jars and boxes
      hang(s, u, y + 1.45, 0, 1.0, 0.025, OFF - 0.005, WOOD[1], TIMBER); for (const e of [-0.4, 0.4]) hang(s, u + e, y + 1.38, 0, 0.025, 0.12, 0.1, WOOD[1], TIMBER);
      for (let i = 0; i < 8; i++) { if (r(90 + i) < (worn ? 0.5 : 0.15)) continue; const h = 0.1 + 0.1 * r(100 + i), [x, z] = at(s, u - 0.42 + i * 0.12, 0.085); round(x, y + 1.463, z, 0.085, h, of([CHINA[2], GLASS, [0.45, 0.28, 0.16], CHINA[0]], r(110 + i)), r(110 + i) < 0.5 ? RUIN : METAL); }
    });
    if (kind === 'store') wall(120, 1.3, 1.6, (s, u) => {   // tools on a board
      hang(s, u, y + 1.55, 0, 1.3, 0.7, 0.02, WOOD[0], TIMBER);
      hang(s, u - 0.42, y + 1.6, 0.02, 0.5, 0.11, 0.008, [0.42, 0.42, 0.4], METAL, 1.2); hang(s, u - 0.5, y + 1.35, 0.02, 0.12, 0.1, 0.03, WOOD[1], TIMBER, 1.2);   // a saw
      hang(s, u - 0.05, y + 1.5, 0.02, 0.028, 0.34, 0.028, WOOD[2], TIMBER); hang(s, u - 0.05, y + 1.69, 0.02, 0.13, 0.04, 0.04, IRON, METAL);   // a hammer
      for (let i = 0; i < 4; i++) { hang(s, u + 0.15 + i * 0.1, y + 1.7, 0.02, 0.03, 0.12, 0.03, WOOD[2], TIMBER); hang(s, u + 0.15 + i * 0.1, y + 1.56, 0.02, 0.016, 0.17, 0.01, [0.4, 0.4, 0.39], METAL); }   // chisels
    });
    if ((kind === 'bed' || kind === 'kitchen' || kind === 'cottage') && r(130) < 0.75) wall(131, 0.9, 1.6, (s, u) => {   // coats on their hooks
      hang(s, u, y + 1.72, 0, 0.9, 0.09, 0.02, WOOD[1], TIMBER);
      for (let i = 0; i < 4; i++) { hang(s, u - 0.33 + i * 0.22, y + 1.71, 0.02, 0.018, 0.03, 0.06, IRON, METAL); if (r(140 + i) < (worn ? 0.3 : 0.5)) { const c = of(COAT, r(145 + i)); hang(s, u - 0.33 + i * 0.22, y + 1.27, 0.02, 0.24, 0.84, 0.07, c, CLOTH); hang(s, u - 0.33 + i * 0.22, y + 1.2, 0.085, 0.07, 0.68, 0.045, shade(c, 0.85), CLOTH, 0.03); } }
    });
    if (kind === 'living' || kind === 'bed' || kind === 'cottage') {
      wall(150, 0.95, 1.6, (s, u) => { for (let i = 0; i < 3; i++) { const yy = y + 1.55 + [0.05, 0.16, -0.04][i], h = [0.24, 0.3, 0.2][i], tilt = worn ? (r(160 + i) - 0.5) * 0.35 : 0; if (worn && r(165 + i) < 0.3) continue; hang(s, u - 0.32 + i * 0.32, yy, 0, 0.21, h, 0.02, WOOD[1], TIMBER, tilt); hang(s, u - 0.32 + i * 0.32, yy, 0.018, 0.155, h - 0.06, 0.006, of([[0.42, 0.37, 0.28], [0.3, 0.28, 0.25], [0.55, 0.5, 0.4]], r(168 + i)), RUIN, tilt); } });   // family photographs
      if (kind !== 'bed') wall(170, 0.4, 1.8, (s, u) => { hang(s, u, y + 1.8, 0, 0.26, 0.42, 0.11, WOOD[1], TIMBER); hang(s, u, y + 1.88, 0.11, 0.18, 0.18, 0.004, CHINA[0], RUIN); hang(s, u, y + 1.91, 0.114, 0.01, 0.07, 0.003, IRON, METAL, 0.5); hang(s, u + 0.02, y + 1.875, 0.114, 0.05, 0.01, 0.003, IRON, METAL, 0.2); hang(s, u, y + 1.69, 0.11, 0.05, 0.05, 0.006, [0.55, 0.42, 0.2], METAL, 0.785); });   // a clock
    }
  });
  if (!out.length) return null;
  const D = new Float32Array(out.length * S); out.forEach((a, i) => D.set(a, i * S)); return D;
}
