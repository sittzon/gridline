// Where a jetty would stand from where the pointer is: its shore end drawn to the water's edge, out over the water (the page
// aims with it, tests too; pieces.js builds it). No imports: the page loads it as it is.
const BANK = 0.7, FLOAT = -2.4;   // (metres: the beach it starts from; the water a boat lies in: mapgen.js's own jetties)
const REACH = 30, MOST = 34, LEAST = 6, STEP = 0.5;

// h(x, z): the ground. at [x, z]; to: where a drag has come to (its way and length), or null; deg: its front's turn if given,
// or null for the nearest deep water. -> [x, z, deg, len], or null with no shore in reach
export function jettyAt(h, at, to = null, deg = null, range = [4, 60]) {
  const [x, z] = at, turn = (dx, dz) => ((Math.round(Math.atan2(-dx, -dz) * 180 / Math.PI) % 360) + 360) % 360;
  const along = (d) => {   // the way d: from the shore out to water deep enough, else to the deepest in reach
    const ux = -Math.sin(d * Math.PI / 180), uz = -Math.cos(d * Math.PI / 180), g = (s) => h(x + ux * s, z + uz * s);
    let s = 0;
    if (g(0) > BANK) { while (s < REACH && g(s) > BANK) s += STEP; } else while (s > -REACH && g(s) <= BANK) s -= STEP;
    if (Math.abs(s) >= REACH) return null;
    for (let b = 0; b < 4 && g(s) < 1.2; b++) s -= STEP;   // its end a little way up the beach
    let len = LEAST, best = LEAST;
    while (len < MOST && g(s + len) > FLOAT) { len += STEP; if (g(s + len) < g(s + best) - 0.05) best = len; }
    const deep = g(s + len) <= FLOAT;
    if (!deep) len = best;
    return { spot: [x + ux * s, z + uz * s, d, len], s, ux, uz, cost: 2 * Math.abs(s) + len + (deep ? 0 : 40 + 10 * g(s + len)) };
  };
  if (to) {
    const q = along(deg ?? turn(to[0] - x, to[1] - z));
    if (!q) return null;
    const L = (to[0] - q.spot[0]) * q.ux + (to[1] - q.spot[1]) * q.uz;
    return [q.spot[0], q.spot[1], q.spot[2], Math.round(Math.min(Math.max(L, range[0]), range[1]) * 2) / 2];
  }
  if (deg !== null) return along(deg)?.spot ?? null;
  let best = null;
  for (let d = 0; d < 360; d += 15) { const q = along(d); if (q && (!best || q.cost < best.cost)) best = q; }
  return best?.spot ?? null;
}

// a piece's outline seen from above about where it's put, its front at -z (pieces.js PIECES: rect, or by its size; here since the page
// is given this file and not that one)
export const pieceRect = (piece, rect, len) => (piece === 'trench' ? [-4 * len - 1.2, -2, 4 * len + 1.2, 9.2] : piece === 'link' ? [-len / 2, -1.6, len / 2, 1.6] : piece === 'wall' ? [-len / 2, -0.25, len / 2, 0.25] : piece === 'hole' ? [-len, -len, len, len] : len ? [rect[0], -len, rect[2], 0] : rect);

// a turned piece's u axis, its front (-z) on +v; and a trench as the map keeps it (shared/trenches.js), from a piece
export const turnTo = (deg) => { const a = deg * Math.PI / 180, y = Math.atan2(Math.sin(a), Math.cos(a)), to0 = (v) => (Math.abs(v) < 1e-12 ? 0 : v); return [to0(-Math.cos(y)), to0(Math.sin(y))]; };   // (shared/gen/digin.js has the same)
export const isTrench = (piece) => piece === 'trench' || piece === 'link';
export const asTrench = (piece, x, z, deg, len) => { const [c, s] = turnTo(deg); return piece === 'link' ? { x, z, c, s, bays: 0, len } : { x, z, c, s, bays: len }; };
