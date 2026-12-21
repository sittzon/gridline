// The leaf atlas's sprays (renderer.bakeLeafAtlas, LEAFGEN_VS / LEAFGEN_FS): each broadleaf tile is a shoot - a twig
// from the middle of the tile's foot (where foliageGeometry fixes a card to its bough), side twigs off it, and the
// leaves on their stalks along those - laid out here as quads the bake draws: twigs, then stalks, then leaves over them.
// The leaves are shaped (LEAFGEN_FS leafWidth): their outline, teeth or lobes, midrib and veins by species.
//
// Tiles (columns of the atlas's first row; the second row is the needles, NEEDLEGEN_FS):
//   0 broadleaf: ovate leaves with a drawn-out tip and fine teeth, alternate along spreading side twigs (beech, elm)
//   1 oak: lobed leaves crowded toward the ends of short shoots
//   2 birch: small triangular, doubly toothed leaves on a slender twig with short spurs
//   3 acacia: bipinnate leaves - each a rachis with pairs of pinnae, each pinna with pairs of tiny leaflets
// A broadleaf tree draws tile 0 or 1 by its seed; birch and acacia cards name theirs (TREE_FS foliageMask).
//
// quad: x0 y0 x1 y1 (in the tile's uv, y up from its foot), a b (a twig's radii at each end; a leaf's half width as a
// share of its length and its midrib's bend), kind (KIND), species (the tile), column, row, tint, seed
export const KIND = { TWIG: 0, STALK: 1, LEAF: 2 };
export const SPRAY_STRIDE = 12;

const rngOf = (seed) => { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; };
const lerp = (a, b, t) => a + (b - a) * t;

// a bending line from (x, y) setting out at angle ang (0 straight up the tile, positive to the right), its length
// in n steps, turning by `bend` over it: its points as [x, y, angle]
function path(x, y, ang, len, n, bend) {
  const pts = [[x, y, ang]];
  let a = ang;
  for (let i = 0; i < n; i++) {
    a += bend / n;
    x += Math.sin(a) * len / n; y += Math.cos(a) * len / n;
    pts.push([x, y, a]);
  }
  return pts;
}
// the point and heading a share t of the way along a path
function along(pts, t) {
  const f = Math.min(pts.length - 1 - 1e-6, Math.max(0, t * (pts.length - 1))), i = Math.floor(f), u = f - i;
  const a = pts[i], b = pts[i + 1];
  return [lerp(a[0], b[0], u), lerp(a[1], b[1], u), Math.atan2(b[0] - a[0], b[1] - a[1])];
}

function layout(col, rnd) {
  const twigs = [], stalks = [], leaves = [];
  const seg = (list, x0, y0, x1, y1, a, b, kind) => list.push([x0, y0, x1, y1, a, b, kind, col, 0, 0.5, rnd()]);
  const twig = (pts, r0, r1) => { for (let i = 0; i < pts.length - 1; i++) seg(twigs, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], lerp(r0, r1, i / (pts.length - 1)), lerp(r0, r1, (i + 1) / (pts.length - 1)), KIND.TWIG); };
  // a leaf from (x, y) heading ang: on a stalk `st` long (none if 0), `L` long, half width W of its length
  const leaf = (x, y, ang, st, L, W, bend = (rnd() - 0.5) * 0.12) => {
    const sx = Math.sin(ang), sy = Math.cos(ang);
    if (st > 0) { seg(stalks, x, y, x + sx * st, y + sy * st, 0.0028, 0.0022, KIND.STALK); x += sx * st; y += sy * st; }
    leaves.push([x, y, x + sx * L, y + sy * L, W, bend, KIND.LEAF, col, 0, rnd(), rnd()]);
  };
  if (col === 0) {
    // broadleaf: a main twig leaning a little, seven alternate side twigs spreading and curving back up, leaves
    // alternate along each and one at its tip
    const main = path(0.5, 0.0, (rnd() - 0.5) * 0.2, 0.88, 7, (rnd() - 0.5) * 0.35);
    twig(main, 0.011, 0.0035);
    const n = 8, first = rnd() < 0.5 ? 1 : -1;
    for (let i = 0; i < n; i++) {
      const t = 0.12 + 0.72 * (i + 0.3 + rnd() * 0.4) / n, side = i % 2 ? -first : first;
      const [x, y, a] = along(main, t);
      const sp = side * lerp(1.05, 0.6, t) + (rnd() - 0.5) * 0.2, len = (0.42 - 0.25 * t) * (0.85 + rnd() * 0.3);
      const br = path(x, y, a + sp, len, 3, -side * (0.35 + rnd() * 0.2));
      twig(br, 0.006, 0.0025);
      const m = 5 + (len > 0.28 ? 2 : 0);
      for (let j = 0; j < m; j++) {
        const u = 0.16 + 0.76 * (j + 0.5) / m, [lx, ly, la] = along(br, u), s = j % 2 ? 1 : -1;
        leaf(lx, ly, la + s * (0.75 + rnd() * 0.35), 0.011, (0.07 + rnd() * 0.02) * lerp(1, 0.82, u), 0.36);
      }
      const [tx, ty, ta] = along(br, 1);
      leaf(tx, ty, ta + (rnd() - 0.5) * 0.3, 0.01, 0.085 + rnd() * 0.015, 0.36);
    }
    for (const t of [0.2, 0.36, 0.52, 0.68, 0.82]) { const [x, y, a] = along(main, t + (rnd() - 0.5) * 0.05); leaf(x, y, a + (rnd() < 0.5 ? -1 : 1) * (0.5 + rnd() * 0.3), 0.01, 0.075 + rnd() * 0.02, 0.36); }
    const [x, y, a] = along(main, 1);
    leaf(x, y, a, 0.01, 0.09, 0.36);
  } else if (col === 1) {
    // oak: a crooked twig, short shoots off it, each ending in a rosette of lobed leaves (and one at the main tip)
    const main = path(0.5, 0.0, (rnd() - 0.5) * 0.3, 0.78, 6, (rnd() - 0.5) * 0.7);
    twig(main, 0.012, 0.0045);
    const rosette = (x, y, a, k, L) => {
      for (let j = 0; j < k; j++) leaf(x, y, a + (j - (k - 1) / 2) * (2.2 / k) + (rnd() - 0.5) * 0.25, 0.008, L * (0.85 + rnd() * 0.3), 0.36);
    };
    const n = 7, first = rnd() < 0.5 ? 1 : -1;
    for (let i = 0; i < n; i++) {
      const t = 0.16 + 0.68 * (i + 0.3 + rnd() * 0.4) / n, side = i % 2 ? -first : first;
      const [x, y, a] = along(main, t);
      const br = path(x, y, a + side * (0.75 + rnd() * 0.35), (0.25 - 0.1 * t) * (0.8 + rnd() * 0.4), 3, (rnd() - 0.5) * 0.8);
      twig(br, 0.0072, 0.0038);
      const [tx, ty, ta] = along(br, 1);
      rosette(tx, ty, ta, 4 + (rnd() < 0.5 ? 1 : 0), 0.095);
      for (const u of [0.35, 0.65]) { const [mx, my, ma] = along(br, u); leaf(mx, my, ma - side * (0.9 + rnd() * 0.3) * (u > 0.5 ? -1 : 1), 0.007, 0.08, 0.36); }
    }
    const [x, y, a] = along(main, 1);
    rosette(x, y, a, 5, 0.1);
  } else if (col === 2) {
    // birch: a long slender twig with short spurs, one or two small leaves to each; long stalks
    const main = path(0.5, 0.0, (rnd() - 0.5) * 0.3, 0.9, 8, (rnd() - 0.5) * 0.6);
    twig(main, 0.008, 0.0025);
    const n = 15;
    for (let i = 0; i < n; i++) {
      const t = 0.08 + 0.86 * (i + 0.3 + rnd() * 0.4) / n, side = i % 2 ? 1 : -1;
      const [x, y, a] = along(main, t);
      const sl = (0.05 + rnd() * 0.05) * lerp(1.2, 0.6, t), sa = a + side * (0.7 + rnd() * 0.4);
      const sx = x + Math.sin(sa) * sl, sy = y + Math.cos(sa) * sl;
      seg(twigs, x, y, sx, sy, 0.0042, 0.003, KIND.TWIG);
      for (let k = 0; k < (rnd() < 0.7 ? 2 : 1); k++) leaf(sx, sy, sa + side * (0.25 + rnd() * 0.4) * (k ? -1 : 1), 0.022, (0.066 + rnd() * 0.016) * lerp(1, 0.85, t), 0.58);
      if (rnd() < 0.6) leaf(x, y, a - side * (0.6 + rnd() * 0.4), 0.02, 0.058 + rnd() * 0.012, 0.58);
    }
    const [x, y, a] = along(main, 1);
    leaf(x, y, a, 0.018, 0.065, 0.62);
  } else {
    // acacia: four bipinnate leaves off a twig, each a rachis with pairs of pinnae, each pinna lined with pairs of
    // tiny leaflets
    const main = path(0.5, 0.0, (rnd() - 0.5) * 0.25, 0.7, 6, (rnd() - 0.5) * 0.5);
    twig(main, 0.009, 0.004);
    const bipinnate = (x, y, a, len) => {
      const rach = path(x, y, a, len, 4, (rnd() - 0.5) * 0.3);
      for (let i = 0; i < rach.length - 1; i++) seg(stalks, rach[i][0], rach[i][1], rach[i + 1][0], rach[i + 1][1], 0.0026, 0.002, KIND.STALK);
      const pairs = 5;
      for (let i = 0; i < pairs; i++) {
        const t = 0.22 + 0.74 * i / (pairs - 1);
        const [px, py, pa] = along(rach, t);
        for (const s of [-1, 1]) {
          const pin = path(px, py, pa + s * (1.05 + (rnd() - 0.5) * 0.2), (0.15 - 0.04 * t) * (0.85 + rnd() * 0.3), 2, -s * 0.2);
          for (let j = 0; j < pin.length - 1; j++) seg(stalks, pin[j][0], pin[j][1], pin[j + 1][0], pin[j + 1][1], 0.0018, 0.0015, KIND.STALK);
          const k = 9;
          for (let j = 0; j < k; j++) {
            const [lx, ly, la] = along(pin, 0.1 + 0.88 * j / (k - 1));
            for (const q of [-1, 1]) leaf(lx, ly, la + q * 1.0, 0, 0.026 + rnd() * 0.006, 0.3, 0);
          }
        }
      }
    };
    for (const [t, s] of [[0.15, 1], [0.38, -1], [0.6, 1], [0.82, -1]]) {
      const [x, y, a] = along(main, t);
      bipinnate(x, y, a + s * (0.6 + rnd() * 0.3), 0.36 - 0.12 * t);
    }
    const [x, y, a] = along(main, 1);
    bipinnate(x, y, a, 0.24);
  }
  return [...twigs, ...stalks, ...leaves];
}

// every broadleaf tile's quads, in drawing order
export function leafSprays() {
  const out = [];
  for (let col = 0; col < 4; col++) {
    const rnd = rngOf(0x51a7 + col * 7919);
    for (const q of layout(col, rnd)) {
      // (fitted inside the tile: whatever reaches past its sides is left to the shader's clip)
      out.push(q[0], q[1], q[2], q[3], q[4], q[5], q[6], col, q[7], q[8], q[9], q[10]);
    }
  }
  return new Float32Array(out);
}
