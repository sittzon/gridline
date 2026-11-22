// SPIKE. The few changes the game will need for saved, edited maps, applied to the source as it's loaded (by the spike's
// server and its Node hook) so that no game file changes until the real phase does them. An anchor that has moved is
// an error, never a silent no-op.
const once = (src, from, to, n = 1) => {
  const got = src.split(from).length - 1;
  if (got !== n) throw new Error(`spike patch: ${got} of ${n} "${from.slice(0, 70)}"`);
  return src.split(from).join(to);
};
const cut = (src, a, b, from = 0) => {
  const i = src.indexOf(a, from), j = src.indexOf(b, i + a.length);
  if (i < 0 || j < 0) throw new Error(`spike patch: no "${a.slice(0, 70)}"`);
  return src.slice(i, j);
};

// phase 1's split, by text: generation hands over its data (roadPts: the road-distance index, which map.roads alone
// doesn't give), and thaw() makes a live map from such data without generating
function map(src) {
  const at = src.indexOf('export function createMap');
  const heights = cut(src, '  const heightAt = (x, z) => {', '  // ---------- Structures', at);
  const runtime = cut(src, '  // ---------- Spatial hash', '  return {\n    level: layout.key', at);
  src = once(src, '  return {\n    level: layout.key', '  return {\n    roadPts: [...roadGrid.values()].flat(),\n    level: layout.key');
  return `${src}
export function thaw(D) {
  const MAP_RES = D.res, CELL = D.cell, HALF = D.half, HASH_DIM = Math.ceil(D.size / HASH_CELL), N = MAP_RES + 1;
  const B = biome(D.biome), { boxes, dormant, bridges, heights } = D;
${heights}
${runtime}
  const index = new Map(), key = (cx, cz) => (cx + 64) * 256 + cz + 64;
  for (const p of D.roadPts) { const k = key(Math.floor(p[0] / 8), Math.floor(p[1] / 8)); (index.get(k) || index.set(k, []).get(k)).push(p); }
  const roadDist = (x, z) => {
    let best = Infinity; const cx = Math.floor(x / 8), cz = Math.floor(z / 8);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const cell = index.get(key(cx + a, cz + b)); if (cell) for (const q of cell) best = Math.min(best, Math.hypot(q[0] - x, q[1] - z)); }
    return best;
  };
  const streets = D.town?.streets || [];
  const pavedDist = (x, z) => {
    let best = Infinity;
    for (const st of streets) {
      const P = st.pts; let d = P.length === 1 ? Math.hypot(x - P[0][0], z - P[0][1]) : Infinity;
      for (let i = 1; i < P.length; i++) d = Math.min(d, segDist(x, z, P[i - 1], P[i]));
      best = Math.min(best, d - st.half);
    }
    return best;
  };
  return { ...D, origHeights: heights.slice(), craters: [], alive, heightAt, normalAt, solidAt, roadDist, pavedDist, moveBox, queryBoxes, raycast, visible, groundAt };
}
`;
}

// looks that came from an index, which shifts when something before it is deleted: the object carries them instead
const renderer = (src) => once(once(src,
  '(b.building * 7919 % 3) === 0', '(bld?.tiles ?? (b.building * 7919 % 3) === 0)'),
  'Math.sin((b.id * 131.7', 'Math.sin(((b.jitter ?? b.id) * 131.7', 2);

// trim is seeded by absolute position and built along +x / +z: a placed house's is built where it came from, then
// carried with it, so it looks the same wherever it stands and whichever way it faces
function houses(src) {
  return `${once(src, 'export function houseDetail(map) {', 'function houseDetailAt(map) {')}
import { inverse, buildingTo, doorTo, boxTo, matrixTo } from '/spike/transform.js';
export function houseDetail(map) {
  if (map._houseDetail) return map._houseDetail;
  const out = houseDetailAt({ buildings: map.buildings.filter((b) => !b.placed), doors: map.doors, boxes: map.boxes }).slice();
  for (const b of map.buildings) {
    if (!b.placed) continue;
    const back = inverse(b.placed), boxes = {};
    for (const box of map.boxes) if (box.building === b.id) boxes[box.id] = boxTo(box, back);
    const local = { buildings: [buildingTo(b, back)], doors: map.doors.filter((d) => d.building === b.id).map((d) => doorTo(d, back)), boxes };
    for (const d of houseDetailAt(local)) out.push({ deps: d.deps, a: matrixTo(d.a, b.placed, MAT.PLASTER) });
  }
  return (map._houseDetail = out);
}
`;
}

function main(src) {
  src = once(src, '  map = createMap(level);\n  MAP_SIZE', '  map = level?.heightAt ? level : createMap(level);\n  MAP_SIZE');
  src = once(src, "$('#sheetName').textContent = `SHEET ${levelLabel(level)}`;", "$('#sheetName').textContent = `SHEET ${levelLabel(map.level)}`;");
  // the editor holds the world: a reconnect's welcome mustn't put the generated one back
  src = once(src, '    if (!map || newRound) initWorld(w.level);\n    else resetWorldState();', '    if (!map) initWorld(w.level);');
  src = once(src, 'DOOR_COLS[d.id % DOOR_COLS.length]', 'DOOR_COLS[(d.col ?? d.id) % DOOR_COLS.length]');
  src = once(src, 'registerWorker({ onUpdate', 'if (false) registerWorker({ onUpdate');   // no worker over an editor
  // a door turned so that its hinge is at the high end of its wall span
  src = once(src, 'const dx = d.axis === \'x\' ? 1 : 0, dz = d.axis === \'x\' ? 0 : 1, y0 = Math.atan2(-dz, dx);',
    'const dx = d.axis === \'x\' ? 1 : 0, dz = d.axis === \'x\' ? 0 : 1, y0 = Math.atan2(-dz, dx) + (d.hingeHi ? Math.PI : 0), hinge = d.hingeHi ? d.a1 - 0.02 : d.a0 + 0.02;');
  src = once(src, "const hx = d.axis === 'x' ? d.a0 + 0.02 : d.c, hz = d.axis === 'x' ? d.c : d.a0 + 0.02;", "const hx = d.axis === 'x' ? hinge : d.c, hz = d.axis === 'x' ? d.c : hinge;");
  return `${src}
window.SPIKE = {
  load(m) { initWorld(m); G.staticDirty = true; },
  quality(q) { renderer.setQuality(q, false); G.staticDirty = true; },
  get extraStatic() { return extraStatic; },
};
`;
}

export const PATCHES = { '/shared/map.js': map, '/js/renderer.js': renderer, '/js/houses.js': houses, '/js/main.js': main };
