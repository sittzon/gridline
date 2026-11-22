// SPIKE. The few client changes the editor needs, applied to the source as the spike's server sends it, so that no game
// file changes until the real phase does them. An anchor that has moved is an error, never a silent no-op.
const once = (src, from, to, n = 1) => {
  const got = src.split(from).length - 1;
  if (got !== n) throw new Error(`spike patch: ${got} of ${n} "${from.slice(0, 70)}"`);
  return src.split(from).join(to);
};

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
  src = once(src, '  map = file ? liveMap(decodeMap(file.bytes)) : createMap(level);', '  map = level?.heightAt ? level : file ? liveMap(decodeMap(file.bytes)) : createMap(level);');
  src = once(src, "$('#sheetName').textContent = `SHEET ${levelLabel(level)}`;", "$('#sheetName').textContent = `SHEET ${levelLabel(map.level)}`;");
  // the editor holds the world: a reconnect's welcome mustn't put the generated one back
  src = once(src, '    if (!map || newRound) initWorld(w.level, w.map);\n    else resetWorldState();', '    if (!map) initWorld(w.level, w.map);');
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

export const PATCHES = { '/js/renderer.js': renderer, '/js/houses.js': houses, '/js/main.js': main };
