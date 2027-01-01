// A map's fingerprint: a hash over everything generation produces (terrain, every box, props, roads, trees, flags,
// fields, power lines, lamps). Refactors of the generator must keep these identical (test/sim.test.js).
import { createMap } from '../shared/mapgen.js';

function fnv(h, s) { for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } return h; }
const r = (v) => (typeof v === 'number' ? Math.round(v * 1e4) / 1e4 : v);
export function fingerprint(source, more) {
  const m = createMap(source, more);
  let h = 2166136261;
  const add = (tag, list, f) => { h = fnv(h, tag + list.length); for (const it of list) h = fnv(h, JSON.stringify(f(it), (k, v) => r(v))); };
  { let s = 0; for (let i = 0; i < m.heights.length; i += 7) s = (s * 31 + Math.round(m.heights[i] * 1000)) | 0; h = fnv(h, 'H' + s); }
  add('B', m.boxes.filter((b) => !b.showpiece), (b) => [b.kind, b.min, b.max, b.hp, b.building]);   // (not the showpieces' colliders liveMap adds: shared/dam.js, plant.js - not generation's)
  add('P', m.props, (p) => [p.t, p.x, p.y, p.z, p.yaw, p.s, p.boxId, p.support]);
  add('R', m.roads, (q) => [q.from, q.to, q.pts.length, q.pts[0], q.pts[q.pts.length - 1]]);
  add('T', m.trees, (t) => [t.x, t.z, t.h, t.r, t.type]);
  add('U', m.bushes, (t) => [t.x, t.z, t.h]);
  add('F', m.flags, (f) => [f.name, f.x, f.z, f.y, f.title]);
  add('L', m.plots || [], (p) => [p.x, p.z, p.hx, p.hz, p.crop, p.fence]);
  add('W', m.powerSpans || [], (s) => [s.a, s.b]);
  add('M', m.lamps, (l) => [l.kind, l.x, l.y, l.z]);
  add('X', m.buildings, (b) => [b.x0, b.z0, b.x1, b.z1, b.storeys, b.cond, b.rooms?.length]);
  if (m.railways) add('V', m.railways, (rw) => [rw.pts.length, rw.pts[0], rw.pts[rw.pts.length - 1], rw.pieces.length, rw.deck.reduce((a, b) => a + b, 0)]);   // (only a map with a railway: the rest keep their prints)
  if (m.skirt) {   // the land beyond the square (shared/skirt.js)
    let s = 0; for (let i = 0; i < m.skirt.heights.length; i += 5) s = (s * 31 + Math.round(m.skirt.heights[i] * 1000)) | 0; h = fnv(h, 'S' + s);
    add('K', m.skirt.trees, (t) => [t.x, t.y, t.z, t.h, t.type]);
    add('Q', m.skirt.roads, (q) => [q.pts.length, q.pts[0], q.pts[q.pts.length - 1]]);
    add('Y', [...m.skirt.plots, ...m.skirt.farms], (f) => [f.x, f.z]);
  }
  return h.toString(16);
}

// node test/fingerprint.js prints the current fingerprints (to refresh GOLDEN after an intended change)
if (import.meta.url === `file://${process.argv[1]}`) {
  for (const s of [1337, 42, 7, 99, 2024]) console.log(JSON.stringify(s), fingerprint(s));
}
