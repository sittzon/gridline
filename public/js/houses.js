// House detailing: the trim that turns the block-built houses (shared/map.js) into buildings. All of it is static
// decoration drawn with the static boxes; each piece names the colliders it hangs off (`deps`) and goes when any of
// them does. Built once per map (houseDetail), filtered by what still stands on every static rebuild.
//
// Outside: a fieldstone plinth, dressed-stone quoins at the corners, a cornice under the eaves (a parapet with coping
// on flat roofs), a string course between storeys, half-timbering on some upper storeys, stone sills and painted
// shutters at the windows, a tiled canopy and a doorstep at the doors, gutters and downpipes on pitched roofs.
// Inside: skirting boards, ceiling joists, and a casing round the doorway in the partition wall.
import { MAT, BOX_STRIDE } from './renderer.js';
import { mat4 } from '/fieldkit/core/math.js';
import { DOOR_W, DOOR_H } from '/shared/map.js';
import { inverse, buildingTo, doorTo, boxTo, matrixTo } from '/shared/placed.js';
import { turnInstance } from '/shared/frames.js';
import { fine, wallColour } from './masonry.js';
import { fineTrim, stoneOf } from './trim.js';
import { bare } from './kinds.js';

const ROWS = [[0, 1.0], [1.0, 2.2], [2.2, 3.2], [3.2, 4.2], [4.2, 5.4], [5.4, 6.4], [6.4, 7.4], [7.4, 8.6], [8.6, 9.6]];
const SHUTTER_COLS = [[0.17, 0.3, 0.2], [0.17, 0.26, 0.38], [0.36, 0.23, 0.13], [0.36, 0.4, 0.34], [0.45, 0.15, 0.1]];
const STONE = [0.42, 0.4, 0.37], DRESSED = [0.66, 0.63, 0.56], TIMBER_DARK = [0.16, 0.11, 0.07], SKIRT = [0.24, 0.17, 0.11];
const IRON = [0.24, 0.25, 0.24];
const EPS = 1e-3;

function houseDetailAt(map) {
  const out = [], m = mat4.create(), seg = new Float32Array(16);
  const put = (deps, x, y, z, sx, sy, sz, col, mat, info = 0) => {
    const a = new Float32Array(BOX_STRIDE); mat4.compose(m, x, y, z, 0, 0, 0, sx, sy, sz); a.set(m); a[11] = info; a.set([...col, mat], 16);
    out.push({ deps, a });
  };
  // axis-aligned box from corner to corner
  const boxAt = (deps, x0, y0, z0, x1, y1, z1, col, mat, info = 0) => put(deps, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0), col, mat, info);
  // a beam from p0 to p1 with a tx x tz section, its x side facing `face`
  const beam = (deps, p0, p1, tx, tz, col, mat, face = null, info = 0) => {
    mat4.between(seg, p0, p1, tx, tz, face);
    const a = new Float32Array(BOX_STRIDE); a.set(seg); a[3] = a[7] = 0; a[11] = info; a.set([...col, mat], 16); out.push({ deps, a });
  };

  for (const b of map.buildings) {
    const { x0, z0, x1, z1, y0, t } = b, H = (b.storeys || 1) * 3.2, nice = b.cond === 0, ruin = b.cond === 2, look = b.look || {};
    const walls = b.wallIds.map((id) => map.boxes[id]);
    // the wall block containing a point (just inside a face)
    const blockAt = (x, y, z) => { const w = walls.find((w) => x >= w.min[0] - EPS && x <= w.max[0] + EPS && y >= w.min[1] - EPS && y <= w.max[1] + EPS && z >= w.min[2] - EPS && z <= w.max[2] + EPS); return w ? w.id : -1; };
    // a point on face wi at distance a along it and height y, `o` metres out from the face (negative: into the wall)
    const facePt = (wi, a, y, o) => wi === 0 ? [a, y, z0 - o] : wi === 1 ? [a, y, z1 + o] : wi === 2 ? [x0 - o, y, a] : [x1 + o, y, a];
    const inside = (wi, a, y) => { const p = facePt(wi, a, y, -0.1); return blockAt(p[0], p[1], p[2]); };
    // a slab lying on face wi: along a0..a1, y0..y1, from `o0` to `o1` out from the face
    const slab = (deps, wi, a0, a1, ya, yb, o0, o1, col, mat, info = 0) => {
      const p = facePt(wi, a0, ya, o0), q = facePt(wi, a1, yb, o1);
      boxAt(deps, p[0], p[1], p[2], q[0], q[1], q[2], col, mat, info);
    };
    // the outer faces of a wall block, as [wall, a0, a1] spans; ext widens a span past the corner to wrap round it
    const faces = (w, ext) => {
      const f = [];
      const ax = (lo, hi, l0, l1) => [lo - (Math.abs(lo - l0) < EPS ? ext : 0), hi + (Math.abs(hi - l1) < EPS ? ext : 0)];
      if (w.min[2] <= z0 + EPS) f.push([0, ...ax(w.min[0], w.max[0], x0, x1)]);
      if (w.max[2] >= z1 - EPS) f.push([1, ...ax(w.min[0], w.max[0], x0, x1)]);
      if (w.min[0] <= x0 + EPS) f.push([2, ...ax(w.min[2], w.max[2], z0, z1)]);
      if (w.max[0] >= x1 - EPS) f.push([3, ...ax(w.min[2], w.max[2], z0, z1)]);
      return f;
    };
    const tint = b.tint || [0.75, 0.72, 0.66], l = (tint[0] + tint[1] + tint[2]) / 3;
    const more = !!map.fine && !b.barn;   // (in more detail: trim.js draws the stonework, the windows' and the roof's edges)
    const wallCol = more ? wallColour(b, true, map.biome) : [(tint[0] * 0.6 + l * 0.4) * 0.8, (tint[1] * 0.6 + l * 0.4) * 0.78, (tint[2] * 0.6 + l * 0.4) * 0.74];
    const trim = wallCol.map((c) => Math.min(1, c * 1.22 + 0.04));   // mouldings: a lighter shade of the render
    const ab = look.annex;   // an annex is lower and plainer

    // ---- outside ----
    for (const w of walls) {
      if (w.inner) continue;
      const deps = [w.id];
      for (const [wi, a0, a1] of faces(w, 0.06)) {
        if (w.min[1] <= y0 + EPS) slab(deps, wi, a0, a1, y0 - 0.45, y0 + 0.5, -0.02, 0.06, STONE, MAT.STONE);   // plinth
        if (ruin) continue;
        if (!more && Math.abs(w.max[1] - (y0 + H)) < EPS) {   // cornice: a deep top member over a small bed moulding
          const [b0, b1] = faces(w, 0.12).find((f) => f[0] === wi).slice(1);
          slab(deps, wi, b0, b1, y0 + H - 0.16, y0 + H, -0.02, 0.12, trim, MAT.CONCRETE);
          const [c0, c1] = faces(w, 0.07).find((f) => f[0] === wi).slice(1);
          slab(deps, wi, c0, c1, y0 + H - 0.26, y0 + H - 0.16, -0.02, 0.07, trim, MAT.CONCRETE);
        }
        for (let fl = 1; fl < (b.storeys || 1); fl++) if (!more && !look.timber && !b.barn && Math.abs(w.max[1] - (y0 + 3.2 * fl)) < EPS) {   // string course at each upper floor
          const [c0, c1] = faces(w, 0.05).find((f) => f[0] === wi).slice(1);
          slab(deps, wi, c0, c1, y0 + 3.2 * fl - 0.12, y0 + 3.2 * fl, -0.02, 0.05, trim, MAT.CONCRETE);
        }
        if (look.timber && w.min[1] >= y0 + 3.2 - EPS) {   // half-timbered upper storey: posts, rails, braces
          const deps2 = deps, ya = w.min[1], yb = w.max[1];   // a post at the start of each block, and at the far corner
          slab(deps2, wi, a0 + 0.02, a0 + 0.17, ya, yb, -0.02, 0.035, TIMBER_DARK, MAT.TIMBER);
          if (Math.abs(a1 - (wi < 2 ? x1 : z1)) < 0.07) slab(deps2, wi, a1 - 0.17, a1 - 0.02, ya, yb, -0.02, 0.035, TIMBER_DARK, MAT.TIMBER);
          slab(deps2, wi, a0, a1, ya, ya + 0.14, -0.02, 0.04, TIMBER_DARK, MAT.TIMBER);
          if (Math.abs(yb - (y0 + 3.2 + 1.0)) < EPS && a1 - a0 > 1.2) {   // sill-height panels get a brace
            const flip = Math.round((a0 - x0 - z0) * 1.7) % 2 === 0, o = 0.016;
            const p = facePt(wi, flip ? a0 + 0.17 : a1 - 0.17, ya + 0.14, o), q = facePt(wi, flip ? a1 - 0.17 : a0 + 0.17, yb, o);
            beam(deps2, p, q, 0.13, 0.035, TIMBER_DARK, MAT.TIMBER, wi < 2 ? [1, 0, 0] : [0, 0, 1]);
          }
        }
      }
    }
    if (look.timber) {   // top plate under the eaves
      for (const w of walls) if (!w.inner && Math.abs(w.max[1] - (y0 + H)) < EPS) for (const [wi, a0, a1] of faces(w, 0.04)) slab([w.id], wi, a0, a1, y0 + H - 0.4, y0 + H - 0.26, -0.02, 0.04, TIMBER_DARK, MAT.TIMBER);
    }
    // quoins: dressed stones up each corner, long and short faces alternating
    if (look.quoins && !ruin && !ab && !more) {
      for (const [cx, cz, wa, wb] of [[x0, z0, 0, 2], [x1, z0, 0, 3], [x0, z1, 1, 2], [x1, z1, 1, 3]]) {
        let k = 0;
        for (let y = y0 + 0.5; y + 0.3 <= y0 + H - 0.28; y += 0.34, k++) {
          const id = blockAt(cx + (cx === x0 ? 0.1 : -0.1), y + 0.17, cz + (cz === z0 ? 0.1 : -0.1));
          if (id < 0) continue;
          const la = k % 2 ? 0.32 : 0.56, lb = k % 2 ? 0.56 : 0.32;   // along wall wa, along wall wb
          slab([id], wa, cx === x0 ? x0 - 0.03 : x1 - la, cx === x0 ? x0 + la : x1 + 0.03, y, y + 0.3, -0.02, 0.03, DRESSED, MAT.CONCRETE);
          slab([id], wb, cz === z0 ? z0 - 0.03 : z1 - lb, cz === z0 ? z0 + lb : z1 + 0.03, y, y + 0.3, -0.02, 0.03, DRESSED, MAT.CONCRETE);
        }
      }
    }
    // windows: a stone sill under each, and painted shutters folded back against the wall
    const sh = SHUTTER_COLS[Math.max(0, look.shutters ?? 0)].map((c) => c * (nice ? 1 : 0.72));
    // a barn: its two cart doors folded back flat against the gable either side of the doorway (planks on a Z of
    // ledges and a brace), the hay door over it hanging open, and a hoist beam out from the apex
    if (b.barnDoor && !ruin) {
      const [wi, a0, a1] = b.barnDoor, plank = b.tint.map((c) => c * 0.75), ledge = b.tint.map((c) => c * 0.55);
      const lw = (a1 - a0) / 2;   // each leaf half the doorway, folded right back against the gable
      for (const sd of [-1, 1]) {
        const s0 = sd < 0 ? a0 - lw - 0.02 : a1 + 0.02, s1 = sd < 0 ? a0 - 0.02 : a1 + lw + 0.02;
        const id = inside(wi, (s0 + s1) / 2, y0 + 1.5);
        if (id < 0) continue;
        slab([id], wi, s0, s1, y0 + 0.08, y0 + 3.1, 0.02, 0.09, plank, MAT.TIMBER);
        for (const yy of [0.35, 1.55, 2.75]) slab([id], wi, s0 + 0.08, s1 - 0.08, y0 + yy - 0.09, y0 + yy + 0.09, 0.09, 0.13, ledge, MAT.TIMBER);
        const lo = facePt(wi, sd < 0 ? s0 + 0.15 : s1 - 0.15, y0 + 0.45, 0.11), hi = facePt(wi, sd < 0 ? s1 - 0.15 : s0 + 0.15, y0 + 1.45, 0.11);
        beam([id], lo, hi, 0.15, 0.04, ledge, MAT.TIMBER, wi < 2 ? [1, 0, 0] : [0, 0, 1]);
        const lo2 = facePt(wi, sd < 0 ? s0 + 0.15 : s1 - 0.15, y0 + 1.65, 0.11), hi2 = facePt(wi, sd < 0 ? s1 - 0.15 : s0 + 0.15, y0 + 2.65, 0.11);
        beam([id], lo2, hi2, 0.15, 0.04, ledge, MAT.TIMBER, wi < 2 ? [1, 0, 0] : [0, 0, 1]);
      }
      for (const [w2, h0, h1] of b.winSpans || []) {
        if (w2 !== wi) continue;
        const id = inside(wi, h1 + 0.5, y0 + 4.8);   // the hay door's leaf, open against the wall beside its hatch
        if (id >= 0) slab([id], wi, h1 + 0.02, h1 + (h1 - h0) - 0.1, y0 + 4.25, y0 + 5.35, 0.02, 0.08, plank, MAT.TIMBER);
        const top = inside(wi, (h0 + h1) / 2, y0 + 6.0);
        if (top >= 0) {   // the hoist beam out over the hatch, a pulley block hanging from its end
          const am = (h0 + h1) / 2;
          slab([top], wi, am - 0.11, am + 0.11, y0 + 6.05, y0 + 6.3, -0.3, 1.0, ledge, MAT.TIMBER);
          slab([top], wi, am - 0.07, am + 0.07, y0 + 5.7, y0 + 6.05, 0.82, 0.96, IRON, MAT.METAL);
        }
      }
    }
    if (more) fineTrim(out, map, b, { slab, beam, boxAt, inside, faces, facePt, walls, blockAt, nice, ruin, look, shutter: sh, caps: map.caps?.get(b.id), ground: map.ground, wallCol });
    else for (const [wi, a0, a1, row] of b.winSpans || []) {
      if (wi === b.shop && row === 1) continue;   // the shop window: under its awning, no sills or shutters
      if (b.barn && row === 4) continue;           // the hay door has its own leaf
      const ya = y0 + ROWS[row][0], yb = y0 + ROWS[row][1], am = (a0 + a1) / 2;
      const ow = nice ? Math.min(1.1, a1 - a0) : a1 - a0, o0 = am - ow / 2, o1 = am + ow / 2;
      const below = inside(wi, am, ya - 0.1);
      if (below >= 0) slab([below], wi, o0 - 0.1, o1 + 0.1, ya - 0.07, ya + 0.01, -0.02, 0.11, DRESSED, MAT.CONCRETE);
      if (ruin || b.barn) continue;   // barns have no shutters
      const hash = Math.abs(Math.sin(am * 12.9898 + ya * 4.1 + wi * 78.2)) * 43758.5453 % 1;
      for (const sd of [-1, 1]) {
        if (!nice && hash < 0.35 && sd === (hash < 0.17 ? -1 : 1)) continue;   // a weathered house has lost the odd shutter
        const s0 = sd < 0 ? o0 - ow / 2 : o1, s1 = sd < 0 ? o0 : o1 + ow / 2;
        const id = inside(wi, (s0 + s1) / 2, (ya + yb) / 2);
        if (id < 0) continue;
        slab([id], wi, s0 + 0.02, s1 - 0.02, ya + 0.03, yb - 0.05, 0.0, 0.045, sh, MAT.TIMBER);
        for (const f of [0.18, 0.5, 0.82]) slab([id], wi, s0 + 0.06, s1 - 0.06, ya + (yb - ya) * f - 0.05, ya + (yb - ya) * f + 0.05, 0.0, 0.065, sh.map((c) => c * 0.82), MAT.TIMBER);
      }
    }
    // a shop: a striped canvas awning on iron arms over the shop window, under a painted fascia board, each 1 m
    // stripe hanging off the lintel block behind it
    if (b.shop !== undefined && !ruin) {
      const wi = b.shop, a0 = (wi < 2 ? x0 : z0) + 0.5, a1 = (wi < 2 ? x1 : z1) - 0.5;
      const AW = [[[0.55, 0.12, 0.1], [0.82, 0.78, 0.68]], [[0.13, 0.3, 0.2], [0.8, 0.77, 0.66]], [[0.16, 0.24, 0.42], [0.82, 0.8, 0.72]], [[0.62, 0.42, 0.12], [0.36, 0.2, 0.12]]][look.awning ?? 0];
      const fade = nice ? 1 : 0.75, ya = y0 + 2.62, yb = y0 + 2.18, dep = 1.35;
      const along = wi < 2 ? [1, 0, 0] : [0, 0, 1];
      for (let a = a0, k = 0; a < a1 - 0.05; a += 0.5, k++) {
        const e = Math.min(a1, a + 0.5), am = (a + e) / 2, lintel = inside(wi, am, y0 + 2.7);
        if (lintel < 0) continue;
        const col = AW[k % 2].map((c) => c * fade);
        beam([lintel], facePt(wi, am, ya, 0.05), facePt(wi, am, yb, dep), e - a, 0.025, col, MAT.CLOTH, along);
        slab([lintel], wi, a, e, yb - 0.24, yb, dep - 0.02, dep, col, MAT.CLOTH);   // the valance
        slab([lintel], wi, a, e, y0 + 2.66, y0 + 3.02, 0, 0.05, [0.13, 0.12, 0.1], MAT.TIMBER);   // fascia board
      }
      for (const a of [a0 + 0.1, a1 - 0.1]) {   // the arms at each end
        const id = inside(wi, a, y0 + 2.7);
        if (id >= 0) beam([id], facePt(wi, a, y0 + 1.95, 0.02), facePt(wi, a, yb + 0.02, dep - 0.04), 0.04, 0.04, IRON, MAT.METAL);
      }
    }
    // doors: a stone step outside, and (most houses) a little tiled canopy on brackets over it
    for (const d of map.doors) {
      if (d.building !== b.id) continue;
      const wi = d.axis === 'x' ? (d.inward > 0 ? 0 : 1) : (d.inward > 0 ? 2 : 3), am = (d.a0 + d.a1) / 2;
      const jamb = d.jambs[0];
      slab([jamb], wi, am - DOOR_W / 2 - 0.2, am + DOOR_W / 2 + 0.2, y0 - 0.5, y0 + 0.04, -0.02, 0.42, (more ? stoneOf(b) : DRESSED).map((c) => c * 0.85), more ? MAT.RUIN : MAT.CONCRETE, more ? 3 : 0);
      if (!look.canopy || ruin) continue;
      const lintel = inside(wi, am, y0 + 2.7);
      if (lintel < 0) continue;
      const yc = y0 + DOOR_H + 0.42, hw = DOOR_W / 2 + 0.32, dep = 0.8;
      slab([lintel], wi, am - hw, am + hw, yc, yc + 0.1, 0, dep, [0.42, 0.2, 0.14], MAT.ROOF, b.cond);
      slab([lintel], wi, am - hw, am + hw, yc - 0.12, yc, dep - 0.05, dep, [0.3, 0.22, 0.15], MAT.TIMBER);   // fascia
      for (const sd of [-1, 1]) {   // brackets: a diagonal strut from the wall up to the front of the canopy
        const a = am + sd * (hw - 0.12);
        beam([lintel], facePt(wi, a, yc - 0.65, 0.02), facePt(wi, a, yc - 0.02, dep - 0.12), 0.07, 0.07, [0.3, 0.22, 0.15], MAT.TIMBER);
        slab([lintel], wi, a - 0.035, a + 0.035, yc - 0.75, yc, 0, 0.07, [0.3, 0.22, 0.15], MAT.TIMBER);
      }
    }
    // flat roofs: a parapet with a coping round the edge, on each roof tile along it
    if (!b.gable && !ruin) {
      for (const id of b.roofIds) {
        const r = map.boxes[id];
        if (r.ghost || r.chimney) continue;
        const yr = r.max[1];
        for (const [wi, a0, a1] of faces(r, 0.0)) {
          slab([id], wi, a0 - (Math.abs(a0 - (wi < 2 ? x0 : z0)) < EPS ? 0.04 : 0), a1 + (Math.abs(a1 - (wi < 2 ? x1 : z1)) < EPS ? 0.04 : 0), r.min[1] - 0.02, yr + 0.42, -0.24, 0.04, bare(b, wallCol), MAT.PLASTER, ((b.cond ?? 1) + 1) * 1000 + y0);
          slab([id], wi, a0 - (Math.abs(a0 - (wi < 2 ? x0 : z0)) < EPS ? 0.1 : 0), a1 + (Math.abs(a1 - (wi < 2 ? x1 : z1)) < EPS ? 0.1 : 0), yr + 0.42, yr + 0.5, -0.28, 0.1, more ? stoneOf(b) : DRESSED, more ? MAT.RUIN : MAT.CONCRETE, more ? 3 : 0);
        }
      }
    }
    // pitched roofs: gutters along the eaves (and round hipped ends), a downpipe at two corners
    if (b.gable && !ruin) {
      const g = b.gable, at = (u, v) => (g.alongX ? [u, v] : [v, u]), party = (sd) => !g.alongX && b.party?.includes(sd < 0 ? 2 : 3);
      for (const s of b.gables) {
        const u0 = s.u0 - (s.end < 0 ? 0.3 : 0), u1 = s.u1 + (s.end > 0 ? 0.3 : 0);
        for (const sd of [-1, 1]) {
          if (party(sd)) continue;
          const v = g.c + sd * (g.span / 2 + 0.4), [xa, za] = at(u0, v - 0.06), [xb, zb] = at(u1, v + 0.06);
          boxAt([s.lo], xa, g.y - 0.14, za, xb, g.y - 0.04, zb, IRON, MAT.METAL);
        }
      }
      if (g.hip) for (const [end, u] of [[-1, g.a0 - 0.4], [1, g.a1 + 0.4]]) {
        const s = b.gables.find((q) => q.end === end) || b.gables[end < 0 ? 0 : b.gables.length - 1];
        const [xa, za] = at(u - 0.06, g.c - g.span / 2 - 0.4), [xb, zb] = at(u + 0.06, g.c + g.span / 2 + 0.4);
        boxAt([s.lo], xa, g.y - 0.14, za, xb, g.y - 0.04, zb, IRON, MAT.METAL);
      }
      for (const [k, sd] of [[0, -1], [b.gables.length - 1, 1]]) {
        if (party(sd)) continue;
        const s = b.gables[k], u = k === 0 ? g.a0 + 0.2 : g.a1 - 0.2;
        const corner = blockAt(...(g.alongX ? [u, y0 + 0.5, g.c + sd * (g.span / 2 - 0.1)] : [g.c + sd * (g.span / 2 - 0.1), y0 + 0.5, u]));
        const deps = corner >= 0 ? [s.lo, corner] : [s.lo];
        const v = g.c + sd * (g.span / 2 + 0.07), [px, pz] = at(u, v), [qx, qz] = at(u, g.c + sd * (g.span / 2 + 0.4));
        boxAt(deps, px - 0.045, y0 + 0.15, pz - 0.045, px + 0.045, g.y - 0.32, pz + 0.045, IRON, MAT.METAL);   // the pipe
        beam(deps, [px, g.y - 0.34, pz], [qx, g.y - 0.1, qz], 0.08, 0.08, IRON, MAT.METAL);                     // swan neck
        boxAt(deps, px - 0.06, y0 + 0.1, pz - 0.06, px + 0.06, y0 + 0.24, pz + 0.06, IRON, MAT.METAL);         // shoe
        for (let y = y0 + 1.2; y < g.y - 0.5; y += 1.4) boxAt(deps, px - 0.06, y, pz - 0.06, px + 0.06, y + 0.04, pz + 0.06, IRON, MAT.METAL);   // brackets
      }
    }

    // ---- inside ----
    const ix0 = x0 + t, ix1 = x1 - t, iz0 = z0 + t, iz1 = z1 - t;
    const floors = [y0 + (b.floorId !== undefined ? 0.05 : 0)];
    for (let fl = 1; fl < (b.storeys || 1) && !b.barn; fl++) floors.push(y0 + 3.2 * fl + 0.25);
    for (const w of walls) {   // skirting boards along the inner faces, on each floor
      for (const fy of floors) {
        if (w.min[1] > fy + 0.05 || w.max[1] < fy + 0.12) continue;
        const ins = [];
        if (w.inner) {
          if (b.partition.alongX) ins.push(['x', w.min[0], -1, w.min[2], w.max[2]], ['x', w.max[0], 1, w.min[2], w.max[2]]);
          else ins.push(['z', w.min[2], -1, w.min[0], w.max[0]], ['z', w.max[2], 1, w.min[0], w.max[0]]);
        } else {
          if (w.min[2] <= z0 + EPS) ins.push(['z', iz0, 1, Math.max(w.min[0], ix0), Math.min(w.max[0], ix1)]);
          if (w.max[2] >= z1 - EPS) ins.push(['z', iz1, -1, Math.max(w.min[0], ix0), Math.min(w.max[0], ix1)]);
          if (w.min[0] <= x0 + EPS) ins.push(['x', ix0, 1, Math.max(w.min[2], iz0), Math.min(w.max[2], iz1)]);
          if (w.max[0] >= x1 - EPS) ins.push(['x', ix1, -1, Math.max(w.min[2], iz0), Math.min(w.max[2], iz1)]);
        }
        for (const [ax, c, dir, a0, a1] of ins) {
          if (a1 - a0 < 0.05) continue;
          if (ax === 'z') boxAt([w.id], a0, fy, c - dir * 0.01, a1, fy + 0.13, c + dir * 0.022, SKIRT, MAT.TIMBER);
          else boxAt([w.id], c - dir * 0.01, fy, a0, c + dir * 0.022, fy + 0.13, a1, SKIRT, MAT.TIMBER);
        }
      }
    }
    if (!ruin) {   // ceiling joists across the short span, every 0.9 m, under each ceiling tile
      const across = (ix1 - ix0) <= (iz1 - iz0) ? 'x' : 'z';   // joists run across the narrower span
      const ceilings = [...b.roofIds.map((id) => map.boxes[id]).filter((r) => !r.ghost && !r.chimney && Math.abs(r.min[1] - (y0 + H)) < EPS)];
      if ((b.storeys || 1) >= 2) ceilings.push(...b.slabIds.map((id) => map.boxes[id]));
      for (const r of ceilings) {
        const yc = r.min[1], [l0, l1] = across === 'x' ? [r.min[2], r.max[2]] : [r.min[0], r.max[0]], base = across === 'x' ? z0 : x0;
        const [s0, s1] = across === 'x' ? [Math.max(r.min[0], ix0), Math.min(r.max[0], ix1)] : [Math.max(r.min[2], iz0), Math.min(r.max[2], iz1)];
        if (s1 - s0 < 0.1) continue;
        for (let u = base + 0.45 + Math.ceil((l0 - base - 0.45) / 0.9 - 1e-6) * 0.9; u < l1 - 0.05; u += 0.9) {
          if ((across === 'x' ? u < iz0 + 0.1 || u > iz1 - 0.1 : u < ix0 + 0.1 || u > ix1 - 0.1)) continue;
          if (across === 'x') boxAt([r.id], s0, yc - 0.17, u - 0.07, s1, yc + 0.01, u + 0.07, [0.27, 0.19, 0.12], MAT.TIMBER);
          else boxAt([r.id], u - 0.07, yc - 0.17, s0, u + 0.07, yc + 0.01, s1, [0.27, 0.19, 0.12], MAT.TIMBER);
        }
      }
    }
    // the fireplace in a chimney breast: a soot-black firebox, a stone hearth out in front, a timber mantel shelf, an
    // iron grate with a couple of logs (standing while the breast does)
    const HB = b.hearth;
    if (HB && HB.kind === 'inside') {
      const deps = HB.ids, u = HB.u, yb = HB.y + (b.floorId !== undefined ? 0.05 : 0);
      const hb = (a0, a1, d0, d1, ya, yc, col, mat) => {
        const p0 = HB.face + HB.inward * d0, p1 = HB.face + HB.inward * d1;
        if (HB.wi < 2) boxAt(deps, a0, ya, Math.min(p0, p1), a1, yc, Math.max(p0, p1), col, mat);
        else boxAt(deps, Math.min(p0, p1), ya, a0, Math.max(p0, p1), yc, a1, col, mat);
      };
      const soot = [0.07, 0.06, 0.055], stone = [0.42, 0.4, 0.37], oak = [0.3, 0.2, 0.12];
      hb(u - 0.4, u + 0.4, -0.01, 0.03, HB.y, HB.y + 1.0, soot, MAT.STONE);                // firebox back
      for (const sd of [-1, 1]) hb(u + sd * 0.4 - 0.02, u + sd * 0.4 + 0.02, 0, 0.55, HB.y, HB.y + 1.0, soot, MAT.STONE);   // sides
      hb(u - 0.4, u + 0.4, 0, 0.55, HB.y + 0.96, HB.y + 1.01, soot, MAT.STONE);             // under the lintel
      hb(u - 0.85, u + 0.85, 0.03, 1.0, yb - 0.02, yb + 0.07, stone, MAT.STONE);            // hearth stone
      hb(u - 0.74, u + 0.74, 0.54, 0.6, HB.y + 0.98, HB.y + 1.14, oak, MAT.TIMBER);         // mantel beam
      hb(u - 0.88, u + 0.88, 0.45, 0.76, HB.y + 1.14, HB.y + 1.22, oak, MAT.TIMBER);        // mantel shelf
      for (const d of [0.18, 0.42]) hb(u - 0.26, u + 0.26, d - 0.015, d + 0.015, yb + 0.07, yb + 0.2, IRON, MAT.METAL);   // grate
      hb(u - 0.26, u + 0.26, 0.18, 0.42, yb + 0.18, yb + 0.21, IRON, MAT.METAL);
      const at = (a, d, y) => { const p = HB.face + HB.inward * d; return HB.wi < 2 ? [a, y, p] : [p, y, a]; };
      beam(deps, at(u - 0.22, 0.27, yb + 0.27), at(u + 0.2, 0.33, yb + 0.27), 0.11, 0.11, [0.2, 0.13, 0.08], MAT.TIMBER);   // logs
      beam(deps, at(u - 0.18, 0.36, yb + 0.36), at(u + 0.24, 0.27, yb + 0.33), 0.09, 0.09, [0.24, 0.16, 0.1], MAT.TIMBER);
    }
    // the partition's doorway: a timber casing on both faces, standing while the wall either side does
    const P = b.partition;
    if (P && P.jambs.length && P.lintel >= 0) {
      const deps = [...P.jambs, P.lintel], col = [0.62, 0.58, 0.5], top = y0 + 2.2;
      for (const sd of [-1, 1]) {
        const c = P.c + sd * 0.115;
        const bx = (u0, u1, ya, yb) => P.alongX ? boxAt(deps, c - 0.015, ya, u0, c + 0.015, yb, u1, col, MAT.TIMBER) : boxAt(deps, u0, ya, c - 0.015, u1, yb, c + 0.015, col, MAT.TIMBER);
        bx(P.d0 - 0.09, P.d1 + 0.09, top - 0.02, top + 0.08);
        bx(P.d0 - 0.09, P.d0 + 0.01, y0, top);
        bx(P.d1 - 0.01, P.d1 + 0.09, y0, top);
      }
    }
  }
  return out;
}

// Trim is seeded by absolute position and built along +x / +z, so a house the level editor moved or turned
// (b.placed: shared/placed.js) gets the trim of where it came from, carried with it: it looks the same wherever it
// stands and whichever way it faces.
export function houseDetail(map) {
  if (!map._houseDetail) { const work = houseDetailWork(map); while (!work.next().done); }
  return map._houseDetail;
}
// the same a house at a time, for a caller that has other things to do in between (main.js layStatic)
export function* houseDetailWork(map) {
  if (map._houseDetail) return;
  const more = fine(map), caps = more ? new Map() : null;
  if (more) for (const c of map.boxes) if (c.chimney && c.cap) { const l = caps.get(c.building); if (l) l.push(c); else caps.set(c.building, [c]); }
  const out = [], own = new Map();   // (each carried house's boxes: looked for among all of the map's, house by house, they were a third of it)
  for (const b of map.buildings) if (b.fr !== undefined || b.placed) own.set(b.id, []);
  for (const box of map.boxes) own.get(box.building)?.push(box);
  for (const b of map.buildings) if (!b.placed && b.fr === undefined) { for (const d of houseDetailAt({ buildings: [b], doors: map.doors, boxes: map.boxes, fine: more, caps, ground: map.heightAt })) out.push(d); yield; }
  for (const b of map.buildings) {
    if (b.fr !== undefined) {   // turned to any angle (shared/frames.js): built in its own frame from its local boxes, then carried out
      const f = map.frames[b.fr], boxes = {};
      for (const box of own.get(b.id)) boxes[box.id] = { ...box, min: box.lmin, max: box.lmax };
      const local = { buildings: [b], doors: map.doors.filter((d) => d.building === b.id), boxes, fine: more, ground: (x, z) => map.heightAt(f.ox + f.c * x - f.s * z, f.oz + f.s * x + f.c * z), caps: more ? new Map([[b.id, (caps.get(b.id) || []).map((c) => boxes[c.id])]]) : null };
      for (const d of houseDetailAt(local)) out.push({ deps: d.deps, a: turnInstance(Float32Array.from(d.a), f) });
    } else if (b.placed) {
      const back = inverse(b.placed), boxes = {};
      for (const box of own.get(b.id)) boxes[box.id] = boxTo(box, back);
      const local = { buildings: [buildingTo(b, back)], doors: map.doors.filter((d) => d.building === b.id).map((d) => doorTo(d, back)), boxes };
      for (const d of houseDetailAt(local)) out.push({ deps: d.deps, a: matrixTo(d.a, b.placed, MAT.PLASTER) });
    } else continue;
    yield;
  }
  map._houseDetail = out;
}
