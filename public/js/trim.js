// The trim of a house in more detail (masonry.js fine): stone round the windows and doors, bevelled quoins, a cornice with dentils or
// joist ends, louvred shutters not quite folded back, the roof's edges - eaves tiles, ridge tiles, rafter ends, barge boards, chimney
// pots - and a lantern or a hanging sign. As houses.js's (which hands over its helpers): each piece names the blocks it hangs off and
// goes with them, and none stands out from a wall by more than masonry.js OUT below 2.4 m, since bullets pass through it.
import { MAT, BOX_STRIDE } from './renderer.js';
import { mat4 } from '/fieldkit/core/math.js';
import { DOOR_W, DOOR_H } from '/shared/map.js';
import { ROWS } from './masonry.js';
import { gableFront, kindTrim } from './kinds.js';

const STONES = [[0.74, 0.68, 0.56], [0.62, 0.58, 0.5], [0.7, 0.55, 0.42], [0.72, 0.7, 0.65]], CUT = 3;   // (CUT: the stone shader's cut stone, BOX_FS)
const TIMBER = [0.2, 0.14, 0.09], IRON = [0.09, 0.09, 0.09], POT = [0.5, 0.25, 0.16], EPS = 1e-3;
export const TILE_COLS = [[0.47, 0.21, 0.13], [0.25, 0.26, 0.29], [0.38, 0.25, 0.17]];
export const stoneOf = (b) => STONES[b.id % STONES.length];
const rnd = (a, b = 0) => { const v = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453; return v - Math.floor(v); };
const YAW = [Math.PI, 0, -Math.PI / 2, Math.PI / 2];   // (a piece's +z out from each wall)

// What stands and lies against a house's walls on the street: stones at their foot, planks leaning, a ladder on its side, roof tiles in
// stacks, posters, flower boxes on the sills. Nothing in a doorway, and nothing a soldier could hide behind (masonry.js OUT, HEAP)
const PAPER = [[0.72, 0.66, 0.52], [0.62, 0.58, 0.48], [0.7, 0.6, 0.4]], INK = [[0.5, 0.1, 0.07], [0.1, 0.16, 0.3], [0.12, 0.12, 0.11], [0.14, 0.26, 0.16]], BLOOM = [[0.62, 0.07, 0.06], [0.72, 0.3, 0.36], [0.75, 0.66, 0.6], [0.7, 0.42, 0.08]];
function street(b, h, { slab, beam, raw, stone, facePt, inside, map, y0, x0, z0, x1, z1 }) {
  const doors = map.doors.filter((d) => d.building === b.id).map((d) => [d.axis === 'x' ? (d.inward > 0 ? 0 : 1) : (d.inward > 0 ? 2 : 3), d.a0 - 0.5, d.a1 + 0.5]);
  const free = (wi, a, z) => !doors.some(([w, p, q]) => w === wi && z > p && a < q);
  const windowed = (wi, a, z, ya, yb) => (b.winSpans || []).some(([w, p, q, r]) => w === wi && z > p - 0.75 && a < q + 0.75 && yb > y0 + ROWS[r][0] - 0.3 && ya < y0 + ROWS[r][1] + 0.35);
  for (let wi = 0; wi < 4; wi++) {
    if (b.party?.includes(wi)) continue;   // (the next house in the row stands against it)
    const lo = wi < 2 ? x0 : z0, hi = wi < 2 ? x1 : z1, r = (k) => rnd(b.id * 4.1 + wi, k * 1.37 + 0.5), foot = (a, o) => { const p = facePt(wi, a, 0, o); return h.ground(p[0], p[2]); };
    for (let a = lo + 0.2, k = 0; a < hi - 0.1; a += 0.35 + 1.1 * r(k), k++) {   // stones and crumbs of render
      if (!free(wi, a, a)) continue;
      const id = inside(wi, a, y0 + 0.3), o = 0.1 + 0.32 * r(k + 60) ** 2, p = facePt(wi, a, foot(a, o) + 0.015, o), s = 0.05 + 0.1 * r(k + 90) ** 2;
      if (id >= 0) raw([id], p[0], p[1], p[2], r(k + 30) * 6, (r(k + 40) - 0.5) * 0.6, s * 1.4, s * 0.8, s, r(k + 20) < 0.3 ? [0.44, 0.25, 0.17] : r(k + 20) < 0.7 ? [0.5, 0.47, 0.4] : [0.36, 0.34, 0.31], MAT.RUIN, 2);
    }
    // one thing or another against the wall
    const a = lo + 0.9 + (hi - lo - 3) * r(3), pick = r(7), id = inside(wi, a + 0.5, y0 + 0.4);
    if (id >= 0 && free(wi, a - 0.2, a + 1.9)) {
      const g = foot(a + 0.5, 0.2), deps = [id];
      if (pick < 0.2 && !windowed(wi, a, a + 0.9, g, g + 2)) for (let i = 0; i < 3 + Math.floor(r(9) * 3); i++) {   // planks
        const t = a + i * 0.2 + 0.04 * r(i + 11), hh = 1.5 + 0.7 * r(i + 15);
        beam(deps, facePt(wi, t, g - 0.02, 0.27 - 0.04 * r(i)), facePt(wi, t + (r(i + 21) - 0.5) * 0.25, g + hh, 0.035), 0.16, 0.03, [0.42, 0.34, 0.23].map((c) => c * (0.7 + 0.5 * r(i + 25))), MAT.TIMBER, wi < 2 ? [1, 0, 0] : [0, 0, 1]);
      } else if (pick < 0.36) {   // a ladder on its side
        for (const y of [0.03, 0.3]) slab(deps, wi, a, a + 1.75, g + y, g + y + 0.05, 0.1, 0.15, [0.4, 0.31, 0.2], MAT.TIMBER);
        for (let t = a + 0.14; t < a + 1.7; t += 0.27) slab(deps, wi, t, t + 0.035, g + 0.06, g + 0.32, 0.11, 0.14, [0.4, 0.31, 0.2], MAT.TIMBER);
      } else if (pick < 0.54) for (let q = 0; q < 2 + (r(31) < 0.5 ? 1 : 0); q++) for (let i = 0, n = 3 + Math.floor(3 * r(q + 33)); i < n; i++)   // roof tiles
        stone(deps, wi, a + q * 0.36 + 0.02 * r(i + q * 9), a + q * 0.36 + 0.3 + 0.02 * r(i + q * 9), g + i * 0.055, g + i * 0.055 + 0.05, 0.08 + 0.03 * r(i + 5), 0.28, 0, TILE_COLS[b.gable?.colour ?? 0]);
    }
    // posters, one to three side by side, their edges curling
    const pa = lo + 0.75 + (hi - lo - 2.2) * r(41), n = 1 + Math.floor(3 * r(43)), py = y0 + 1.15 + 0.2 * r(44);
    if (r(42) < 0.4 && free(wi, pa, pa + n * 0.55) && !windowed(wi, pa, pa + n * 0.55, py, py + 0.7)) for (let i = 0; i < n; i++) {
      const t = pa + i * (0.5 + 0.06 * r(i + 45)), id2 = inside(wi, t + 0.22, py + 0.3), pap = PAPER[Math.floor(r(i + 47) * 3)], ink = INK[Math.floor(r(i + 51) * 4)], y = py + 0.08 * r(i + 54);
      if (id2 < 0) continue;
      slab([id2], wi, t, t + 0.44, y, y + 0.62, 0, 0.006, pap, MAT.RUIN, CUT);
      if (r(i + 57) < 0.6) { slab([id2], wi, t + 0.04, t + 0.4, y + 0.2, y + 0.58, 0, 0.0075, ink, MAT.RUIN, CUT); slab([id2], wi, t + 0.13, t + 0.31, y + 0.27, y + 0.5, 0, 0.009, pap, MAT.RUIN, CUT); }
      else slab([id2], wi, t + 0.04, t + 0.4, y + 0.46, y + 0.57, 0, 0.0075, ink, MAT.RUIN, CUT);
      for (let q = 0; q < 3; q++) slab([id2], wi, t + 0.05, t + 0.39 - 0.12 * r(q + i), y + 0.15 - q * 0.045, y + 0.17 - q * 0.045, 0, 0.0075, [0.2, 0.18, 0.15], MAT.RUIN, CUT);
    }
  }
  if (h.nice && b.sort !== 'works') for (const [wi, a0, a1, row] of b.winSpans || []) {   // a box of flowers on the sill, no higher than its plants are
    if ((wi === b.shop && row === 1) || rnd(a0 + b.id, row + wi) > 0.38) continue;
    const y = y0 + ROWS[row][0] + 0.012, am = (a0 + a1) / 2, w = Math.min(1.1, a1 - a0) / 2 - 0.06, id = inside(wi, am, y - 0.1), c = BLOOM[(b.id + row) % 4];
    if (id < 0) continue;
    slab([id], wi, am - w, am + w, y, y + 0.12, -0.03, 0.13, [0.36, 0.2, 0.13], MAT.TIMBER);
    for (let i = 0; i < 26; i++) {
      const q = rnd(i * 3.3, a0 + row), v = rnd(i, a1 + wi), bloom = i > 13, sz = bloom ? 0.035 + 0.02 * v : 0.07 + 0.05 * v, p = facePt(wi, am + (q - 0.5) * 2 * w, y + 0.12 + (bloom ? 0.045 + 0.05 * v : 0.02 * v), 0.05 + (v - 0.4) * 0.17);
      raw([id], p[0], p[1], p[2], q * 6, v * 2 - 1, sz, sz * (bloom ? 0.8 : 0.35), sz, bloom ? shadeOf(c, q) : shadeOf([0.13, 0.24, 0.08], v), MAT.CLOTH);
    }
  }
}
const shadeOf = (c, k) => c.map((v) => v * (0.75 + 0.45 * k));

export function fineTrim(out, map, b, h) {
  const { x0, z0, x1, z1, y0 } = b, { slab, beam, boxAt, inside, faces, facePt, walls, blockAt, nice, ruin, look, shutter } = h, works = b.sort === 'works';
  const H = (b.storeys || 1) * 3.2, m = mat4.create(), col = stoneOf(b), S = BOX_STRIDE;
  const shade = (c, k) => c.map((v) => v * (0.84 + 0.26 * k));
  const raw = (deps, x, y, z, yaw, pitch, sx, sy, sz, c, mat, info = 0, tx = 0, ty = 0) => {
    const a = new Float32Array(S); mat4.compose(m, x, y, z, yaw, pitch, 0, sx, sy, sz); a.set(m); a[3] = tx; a[7] = ty; a[11] = info; a.set([...c, mat], 16); out.push({ deps, a });
  };
  // a dressed stone on face wi, its outer edges bevelled by `bev` m (0: square)
  const stone = (deps, wi, a0, a1, ya, yb, o0, o1, bev = 0.018, c = col) => {
    const p = facePt(wi, (a0 + a1) / 2, (ya + yb) / 2, (o0 + o1) / 2), L = a1 - a0, V = yb - ya;
    raw(deps, p[0], p[1], p[2], YAW[wi], 0, L, V, o1 - o0, shade(c, rnd(a0 * 3.1 + ya, a1 + wi)), MAT.RUIN, CUT, bev ? 2 * bev / L : 0, bev ? 2 * bev / V : 0);
  };
  const gone = (share, a, y) => rnd(a * 1.7 + b.id, y * 2.3) < share;
  const lost = nice ? 0 : ruin ? 0.4 : 0.14;

  for (const w of walls) {
    if (w.inner) continue;
    const deps = [w.id], top = Math.abs(w.max[1] - (y0 + H)) < EPS;
    const span = (wi, ext) => faces(w, ext).find((f) => f[0] === wi).slice(1);
    for (const [wi, f0, f1] of faces(w, 0)) {
      if (w.min[1] <= y0 + EPS && !ruin) { const [a, z] = span(wi, 0.09); stone(deps, wi, a, z, y0 + 0.47, y0 + 0.56, -0.02, 0.085, 0, shade(col, 0.1)); }   // the plinth's top course
      if (ruin) continue;
      if (top) {
        const [c0, c1] = span(wi, 0.17), [d0, d1] = span(wi, 0.06);
        stone(deps, wi, c0, c1, y0 + H - 0.1, y0 + H, -0.02, 0.17, 0); { const [e0, e1] = span(wi, 0.13); stone(deps, wi, e0, e1, y0 + H - 0.15, y0 + H - 0.1, -0.02, 0.13, 0); }
        if (look.timber || (b.id % 3 === 1 && !b.gable)) for (let a = Math.ceil(f0 / 0.56) * 0.56; a < f1 - 0.06; a += 0.56) slab(deps, wi, a, a + 0.12, y0 + H - 0.31, y0 + H - 0.15, -0.02, 0.2, TIMBER, MAT.TIMBER);
        else for (let a = Math.ceil(f0 / 0.26) * 0.26; a < f1 - 0.05; a += 0.26) if (!gone(lost * 0.5, a, wi)) slab(deps, wi, a, a + 0.13, y0 + H - 0.26, y0 + H - 0.15, -0.02, 0.085, shade(col, rnd(a, wi)), MAT.RUIN, CUT);
        stone(deps, wi, d0, d1, y0 + H - 0.36, y0 + H - 0.31, -0.02, 0.05, 0);
      }
      for (let fl = 1; fl < (b.storeys || 1); fl++) if (!look.timber && Math.abs(w.max[1] - (y0 + 3.2 * fl)) < EPS) {
        const [c0, c1] = span(wi, 0.08), [d0, d1] = span(wi, 0.045);
        stone(deps, wi, c0, c1, y0 + 3.2 * fl - 0.09, y0 + 3.2 * fl, -0.02, 0.08, 0); stone(deps, wi, d0, d1, y0 + 3.2 * fl - 0.17, y0 + 3.2 * fl - 0.09, -0.02, 0.045, 0);
      }
    }
  }
  if (look.quoins && !ruin && !look.annex) for (const [cx, cz, wa, wb] of [[x0, z0, 0, 2], [x1, z0, 0, 3], [x0, z1, 1, 2], [x1, z1, 1, 3]]) {
    let k = 0;
    for (let y = y0 + 0.57; y + 0.3 <= y0 + H - 0.36; y += 0.34, k++) {
      const id = blockAt(cx + (cx === x0 ? 0.1 : -0.1), y + 0.17, cz + (cz === z0 ? 0.1 : -0.1));
      if (id < 0 || gone(lost * 0.7, cx + cz, y)) continue;
      const la = k % 2 ? 0.32 : 0.56, lb = k % 2 ? 0.56 : 0.32, O = 0.045;
      stone([id], wa, cx === x0 ? x0 - O : x1 - la, cx === x0 ? x0 + la : x1 + O, y, y + 0.328, -0.02, O);
      stone([id], wb, cz === z0 ? z0 - O : z1 - lb, cz === z0 ? z0 + lb : z1 + O, y, y + 0.328, -0.02, O);
    }
  }

  // stones up both sides of an opening (long and short in turn), from ya to yb
  const jambs = (wi, a0, a1, ya, yb, o1) => {
    for (const sd of [-1, 1]) {
      const n = Math.max(1, Math.round((yb - ya) / 0.29)), dy = (yb - ya) / n;
      for (let i = 0; i < n; i++) {
        const y = ya + i * dy, w = i % 2 ? 0.17 : 0.27, e = sd < 0 ? a0 : a1, id = inside(wi, e + sd * 0.1, y + dy / 2);
        if (id < 0 || gone(lost, e, y)) continue;
        stone([id], wi, sd < 0 ? e - w : e, sd < 0 ? e : e + w, y, y + dy - 0.012, -0.02, o1);
      }
    }
  };
  const flatArch = (wi, a0, a1, y, o1) => {   // a lintel of three stones, the middle one standing proud
    const id = inside(wi, (a0 + a1) / 2, y + 0.12), L = a1 - a0 + 0.44;
    if (id < 0 || gone(lost, a0, y)) return;   // (all of it or none: no stone hangs by itself)
    for (let i = 0; i < 3; i++) stone([id], wi, a0 - 0.22 + [0, 0.42, 0.58][i] * L + 0.006, a0 - 0.22 + [0.42, 0.58, 1][i] * L - 0.006, y + (i === 1 ? -0.03 : 0), y + (i === 1 ? 0.33 : 0.27), -0.02, o1 + (i === 1 ? 0.035 : 0));
  };
  for (const [wi, a0, a1, row] of b.winSpans || []) {
    if (wi === b.shop && row === 1) continue;
    const ya = y0 + ROWS[row][0], yb = y0 + ROWS[row][1], am = (a0 + a1) / 2, ow = nice && !works ? Math.min(1.1, a1 - a0) : a1 - a0, o0 = am - ow / 2, o1 = am + ow / 2;
    const below = inside(wi, am, ya - 0.1);
    if (below >= 0 && !gone(lost * 0.6, am, ya)) {
      stone([below], wi, o0 - 0.2, o1 + 0.2, ya - 0.1, ya + 0.012, -0.03, 0.15, 0);
      for (const sd of [-1, 1]) stone([below], wi, am + sd * (ow / 2 + 0.04) - 0.06, am + sd * (ow / 2 + 0.04) + 0.06, ya - 0.25, ya - 0.1, -0.02, 0.09, 0.012);
    }
    if (nice) jambs(wi, o0, o1, ya + 0.012, yb - Math.min(0.5, ow * 0.42), 0.05);   // (its arch: main.js, with the pane's)
    else {
      jambs(wi, a0, a1, ya + 0.012, yb, 0.045); flatArch(wi, a0, a1, yb, 0.045);
      // what's left of its frame
      if (below >= 0 && rnd(am, ya) < 0.75) {
        const c = [0.42, 0.4, 0.35], r = rnd(ya, am + 3);
        for (const sd of [-1, 1]) slab([below], wi, am + sd * (ow / 2 - 0.035) - 0.035, am + sd * (ow / 2 - 0.035) + 0.035, ya, yb - (sd < 0 ? 0 : r * 0.5), -0.24, -0.16, c, MAT.TIMBER);
        slab([below], wi, a0, a1, ya + 0.01, ya + 0.08, -0.25, -0.15, c, MAT.TIMBER);
        if (r > 0.35) slab([below], wi, am - 0.025, am + 0.025, ya, ya + 0.3 + r * 0.7, -0.225, -0.175, c, MAT.TIMBER);
      }
    }
    if (ruin || b.barn || (look.shutters ?? 0) < 0) continue;
    const k = rnd(am + wi * 3, ya);
    for (const sd of [-1, 1]) {   // louvred shutters: hinged at the opening's side, standing a hand off the wall
      if (!nice && k < 0.35 && sd === (k < 0.17 ? -1 : 1)) continue;
      const W = Math.min(ow / 2, 0.68), hinge = (sd < 0 ? o0 : o1) + sd * 0.03, id = inside(wi, hinge + sd * W / 2, (ya + yb) / 2);
      if (id < 0) continue;
      const th = Math.min(0.05 + (nice ? 0.16 : 0.32) * rnd(am + sd, ya + wi), Math.asin(0.16 / Math.max(W, 0.2))), off = 0.075, V = yb - ya - 0.05, tilt = !nice && k > 0.8 && sd > 0 ? 0.1 : 0;
      const A = wi < 2 ? [1, 0] : [0, 1], O = [[0, -1], [0, 1], [-1, 0], [1, 0]][wi], dx = A[0] * sd * Math.cos(th) + O[0] * Math.sin(th), dz = A[1] * sd * Math.cos(th) + O[1] * Math.sin(th);
      const yaw = Math.atan2(-dz, dx), base = facePt(wi, hinge, (ya + yb) / 2, off);
      const part = (u, v, w2, v2, d, c, info) => {
        const a = new Float32Array(S); mat4.compose(m, base[0] + dx * u, base[1] + v - tilt * u, base[2] + dz * u, yaw, 0, -tilt, w2, v2, d); a.set(m); a[11] = info; a.set([...c, MAT.TIMBER], 16); out.push({ deps: [id], a });
      };
      const dark = shutter.map((v) => v * 0.8);
      part(W / 2, 0, W - 0.03, V - 0.02, 0.022, shutter, 5);
      for (const u of [0.035, W - 0.035]) part(u, 0, 0.07, V, 0.045, dark, 0);
      for (const v of [-V / 2 + 0.05, 0.02, V / 2 - 0.05]) part(W / 2, v, W - 0.13, 0.09, 0.042, dark, 0);
    }
  }
  for (const d of map.doors) {
    if (d.building !== b.id) continue;
    const wi = d.axis === 'x' ? (d.inward > 0 ? 0 : 1) : (d.inward > 0 ? 2 : 3), top = d.y - 0.05 + DOOR_H;
    jambs(wi, d.a0, d.a1, y0 + 0.04, top, 0.055); flatArch(wi, d.a0, d.a1, top, 0.055);
    if (nice) {   // a lantern beside it
      const a = d.a1 + 0.62, y = y0 + 2.55, id = inside(wi, a, y);
      if (id >= 0 && inside(wi, a, y0 + 2.4) >= 0) {
        slab([id], wi, a - 0.05, a + 0.05, y - 0.14, y + 0.14, -0.01, 0.02, IRON, MAT.METAL); slab([id], wi, a - 0.014, a + 0.014, y + 0.08, y + 0.108, 0, 0.27, IRON, MAT.METAL);
        const p = facePt(wi, a, y - 0.06, 0.24);
        raw([id], p[0], p[1], p[2], YAW[wi], 0, 0.13, 0.2, 0.13, [0.62, 0.55, 0.36], MAT.WINDOW);
        for (const u of [-0.065, 0.065]) for (const v of [-0.065, 0.065]) { const q = facePt(wi, a + u, y - 0.06, 0.24 + v); raw([id], q[0], q[1], q[2], 0, 0, 0.016, 0.21, 0.016, IRON, MAT.METAL); }
        raw([id], p[0], y + 0.085, p[2], 0, -Math.PI / 2, 0.19, 0.19, 0.09, IRON, MAT.METAL, 0, 0.8, 0.8); raw([id], p[0], y - 0.17, p[2], 0, 0, 0.15, 0.022, 0.15, IRON, MAT.METAL);
      }
    }
  }
  if (b.shop !== undefined && !ruin) {   // a board on an iron arm over the street, over everyone's head
    const wi = b.shop, a = (wi < 2 ? x0 : z0) + 0.3, y = y0 + 3.62, id = inside(wi, a, y), c = [[0.42, 0.1, 0.08], [0.1, 0.24, 0.16], [0.12, 0.18, 0.34], [0.48, 0.32, 0.1]][look.awning ?? 0];
    if (id >= 0) {
      slab([id], wi, a - 0.02, a + 0.02, y, y + 0.04, 0, 1.0, IRON, MAT.METAL); beam([id], facePt(wi, a, y + 0.42, 0.01), facePt(wi, a, y + 0.03, 0.62), 0.022, 0.022, IRON, MAT.METAL);
      for (const o of [0.3, 0.86]) slab([id], wi, a - 0.008, a + 0.008, y - 0.12, y, o, o + 0.016, IRON, MAT.METAL);
      slab([id], wi, a - 0.02, a + 0.02, y - 0.62, y - 0.12, 0.2, 0.97, c, MAT.TIMBER);
      for (const [v0, v1] of [[-0.62, -0.58], [-0.16, -0.12]]) slab([id], wi, a - 0.03, a + 0.03, y + v0, y + v1, 0.18, 0.99, [0.6, 0.46, 0.2], MAT.TIMBER);
      for (const o of [0.18, 0.95]) slab([id], wi, a - 0.03, a + 0.03, y - 0.62, y - 0.12, o, o + 0.04, [0.6, 0.46, 0.2], MAT.TIMBER);
    }
  }
  if (!ruin) street(b, h, { slab, beam, raw, stone, facePt, inside, map, y0, x0, z0, x1, z1 });
  if (b.sort) kindTrim(map, b, { slab, beam, boxAt, raw, stone, inside, facePt, jambs, boxes: map.boxes, wallCol: h.wallCol, stoneCol: col, tile: TILE_COLS[b.gable?.colour ?? 0] });
  if (!b.gable || ruin) return;

  // the roof's edges
  const g = b.gable, half = g.span / 2 + 0.35, rise = g.rise + 0.12, at = (u, y, v) => (g.alongX ? [u, y, g.c + v] : [g.c + v, y, u]), U = g.alongX ? [1, 0, 0] : [0, 0, 1];
  const tile = TILE_COLS[g.colour], len = Math.hypot(half, rise), cv = half / len, cy = rise / len, tiles = b.cond === 1 ? 0.1 : 0.015;
  const lo = g.hip ? g.a0 + g.span / 2 : g.a0 - gableFront(b), hi = g.hip ? g.a1 - g.span / 2 : g.a1 + 0.3;
  const front = gableFront(b);
  for (const s of b.gables) {
    const u0 = s.u0 - (s.end < 0 ? front : 0), u1 = s.u1 + (s.end > 0 ? 0.3 : 0);
    for (const sd of [-1, 1]) {
      if (!g.alongX && b.party?.includes(sd < 0 ? 2 : 3)) continue;   // (it runs into the next house's wall, or its roof)
      for (let u = Math.ceil(u0 / 0.27) * 0.27; u < u1 - 0.1; u += 0.27) {   // the lowest course, tile by tile
        const r = rnd(u * 2.1 + sd, b.id); if (r < tiles) continue;
        const e = 0.05 + 0.03 * rnd(u, sd) + (r < tiles * 2 ? 0.08 : 0), y = g.y + 0.012 + 0.012 * r, p = (k) => at(u + 0.13, y + cy * k, sd * (half - cv * k));
        beam([s.lo], p(-e), p(0.3), 0.245, 0.04, shade(tile, r), MAT.ROOF, U, 10 + b.cond);
      }
      for (let u = Math.ceil(u0 / 0.52) * 0.52 + 0.1; u < u1 - 0.1; u += 0.52) beam([s.lo], at(u, g.y - 0.07, sd * (g.span / 2 - 0.02)), at(u, g.y - 0.09, sd * (g.span / 2 + 0.31)), 0.09, 0.11, TIMBER, MAT.TIMBER, U);   // rafter ends
      if (s.end && !g.hip && !(s.end < 0 && front < -0.1)) { const u = s.end < 0 ? g.a0 - Math.max(front, 0.02) - 0.01 : g.a1 + 0.31; beam([s.lo, s.hi], at(u, g.y - 0.07, sd * half), at(u, g.y + rise - 0.07, 0), 0.045, 0.2, TIMBER, MAT.TIMBER, U); }   // barge boards
    }
    for (let u = Math.max(lo, Math.ceil(u0 / 0.36) * 0.36); u < Math.min(hi, u1) - 0.08; u += 0.36) {   // ridge tiles, each over the end of the last
      const r = rnd(u, b.id + 9); if (r < tiles) continue;
      const k = Math.SQRT1_2, y = g.y + rise - 0.055 + 0.012 * r;
      beam([s.lo, s.hi], at(u - 0.03, y + 0.02, 0), at(Math.min(u + 0.36, hi), y, 0), 0.17, 0.17, shade(tile, r * 0.8), MAT.ROOF, g.alongX ? [0, k, k] : [k, k, 0], 10 + b.cond);
    }
  }
  if (g.hip) for (const [end, uc, ue] of [[-1, lo, g.a0 - 0.35], [1, hi, g.a1 + 0.35]]) {   // the hips, from the ridge's end to each corner
    const s = b.gables.find((q) => q.end === end) || b.gables[end < 0 ? 0 : b.gables.length - 1], under = b.gables.filter((q) => (end < 0 ? q.u0 < uc : q.u1 > uc)).flatMap((q) => [q.lo, q.hi]);
    for (const sd of [-1, 1]) {
      const p = at(uc, g.y + rise - 0.05, 0), q = at(ue, g.y - 0.03, sd * half), n = Math.round(Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) / 0.36), mix = (t, up) => p.map((v, i) => v + (q[i] - v) * t + (i === 1 ? up : 0));
      for (let i = 0; i < n; i++) { const r = rnd(i + sd * 7, b.id + end); if (r >= tiles) beam(under, mix(i / n, 0), mix(Math.min(1, (i + 1.08) / n), 0.022), 0.17, 0.15, shade(tile, r * 0.8), MAT.ROOF, null, 10 + b.cond); }
      if (sd > 0) for (let v = -half + 0.05; v < half - 0.2; v += 0.27) {   // the eaves round the end
        const r = rnd(v * 3.3, b.id + end); if (r < tiles) continue;
        const P = (k) => at(ue - end * cv * k, g.y + 0.012 + 0.012 * r + cy * k, v + 0.13);
        beam([s.lo], P(-0.06), P(0.3), 0.245, 0.04, shade(tile, r), MAT.ROOF, g.alongX ? [0, 0, 1] : [1, 0, 0], 10 + b.cond);
      }
    }
  }
  for (const c of h.caps || []) {
    const sx = c.max[0] - c.min[0], sz = c.max[2] - c.min[2], n = Math.max(sx, sz) > 1 ? 2 : 1;
    for (let i = 0; i < n; i++) { const o = n > 1 ? (i - 0.5) * 0.42 : 0, hh = 0.34 + 0.1 * rnd(i, b.id); raw([c.id], (c.min[0] + c.max[0]) / 2 + (sx >= sz ? o : 0), c.max[1] + hh / 2, (c.min[2] + c.max[2]) / 2 + (sx >= sz ? 0 : o), 0, -Math.PI / 2, 0.26, 0.26, hh, shade(POT, rnd(i, b.id + 4)), MAT.RUIN, 2, 0.22, 0.22); }
  }
}
