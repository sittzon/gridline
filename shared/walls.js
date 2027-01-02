// Garden walls: low walls of fieldstone laid dry, round the yards and along the roads. Part of the fight: cover for a
// man crouched, vaulted over, knocked down a length at a time by blasts and by tanks. A map's own data says where each runs
// (walls: [{ x, z, c, s, len, seed }], its middle, its turn, its length along u); liveMap (map.js) lays the lengths on the ground, on the
// server and every client alike. Whole numbers, + - * / and comparisons only: every engine gets the same to the bit.
export const GARDEN = { high: 1.0, half: 0.22, piece: 1.6, len: [3, 24], step: 0.5, rise: 0.7, hp: 220, most: 90 };
export const hashOf = (a, b) => { let h = Math.imul((a | 0) + 0x9e37, 0x85ebca6b) ^ Math.imul((b | 0) + 0x79b9, 0xc2b2ae35); h ^= h >>> 13; h = Math.imul(h, 0x27d4eb2f); return ((h ^ (h >>> 15)) >>> 0) / 4294967296; };

// each wall with its lengths: blocks [[u0, u1, y0, y1], ...] in its own frame. One here and there is broken down, or gone
export function wallsOn(list, heightAt) {
  return (list || []).map((w, k) => {
    const n = Math.max(1, Math.round(w.len / GARDEN.piece)), l = w.len / n, blocks = [];
    for (let i = 0; i < n; i++) {
      const u0 = i * l - w.len / 2, u1 = u0 + l, r = hashOf(w.seed * 31 + i, 7), end = i === 0 || i === n - 1;
      if (!end && r < 0.07) continue;
      let lo = Infinity, hi = -Infinity;
      for (const u of [u0, (u0 + u1) / 2, u1]) for (const v of [-GARDEN.half, GARDEN.half]) { const y = heightAt(w.x + w.c * u - w.s * v, w.z + w.s * u + w.c * v); if (y < lo) lo = y; if (y > hi) hi = y; }
      const high = r < 0.2 ? 0.45 + r : GARDEN.high - 0.08 + 0.16 * hashOf(w.seed * 31 + i, 11);
      blocks.push([u0, u1, lo - 0.3, Math.max(hi + 0.3, (lo + hi) / 2 + high)]);
    }
    return { ...w, k, blocks };
  });
}
// why one can't run there, or null: too steep along its length
export function wallFault(w, heightAt) {
  let was = null;
  for (const u of [-0.5, -0.25, 0, 0.25, 0.5]) { const y = heightAt(w.x + w.c * u * w.len, w.z + w.s * u * w.len); if (was !== null && Math.abs(y - was) > GARDEN.rise * w.len / 4) return 'too steep'; was = y; }
  return null;
}
