// What a map is made of, as things that can be taken away whole: every box and list entry belongs to one object, or
// to a part of the map that isn't one (flags and HQs with their crates and sandbags, bridges: those are edited as
// gameplay points or roads). Worked out on the base, so an object's uid stays what it is however the map is edited.
import { KIND, landmarks } from '../../shared/map.js';

const FURNITURE = new Set(['bed', 'wardrobe', 'shelf', 'dresser', 'stove', 'sofa', 'armchair', 'workbench', 'crate', 'sacks', 'table', 'chair', 'rug', 'picture', 'rubble']);
const TREE = ['Pine', 'Broadleaf', 'Birch', 'Bush', 'Palm', 'Acacia'];
const PROP = { car_wreck: 'Car wreck', rock_a: 'Rock', rock_b: 'Rock', rock_c: 'Rock', tpole: 'Telephone pole', hedgehog: 'Hedgehog', sign: 'Signpost', wire: 'Barbed wire' };
const LISTS = ['trees', 'bushes', 'props', 'lamps', 'fences', 'posts', 'ammo', 'wires', 'bagWalls', 'plots', 'jetties', 'towers', 'cableLines', 'pistes'];
const d2 = (ax, az, bx, bz) => (ax - bx) ** 2 + (az - bz) ** 2;
export const FREE_PROPS = new Set(['container', 'car_wreck', 'wire', 'fence', 'tpole']);   // props that turn to any angle: the big ones' box given a frame of its own, the slim ones as data (things.js)

// fixed: what moves with flags and HQs (from openBase: hq / flag groups)
export function objectsOf(D, fixed) {
  const list = [], ofBox = new Int32Array(D.boxes.length).fill(-1), of = Object.fromEntries(LISTS.map((k) => [k, new Int32Array(D[k].length).fill(-1)]));
  const keep = new Set([...fixed.boxes]);
  const make = (kind, label) => { const o = { uid: '', kind, label, boxes: [], lists: {}, x0: Infinity, z0: Infinity, x1: -Infinity, z1: -Infinity, y0: Infinity, y1: -Infinity }; list.push(o); return o; };
  const box = (o, id) => {
    if (id === undefined || id < 0 || ofBox[id] >= 0 || keep.has(id)) return;
    ofBox[id] = list.indexOf(o); o.boxes.push(id);
  };
  const entry = (o, k, i) => { if (of[k][i] >= 0) return false; of[k][i] = list.indexOf(o); (o.lists[k] ||= []).push(i); return true; };

  // houses: a building and the annex built on to it
  const houseOf = new Int32Array(D.buildings.length).fill(-1);
  let house = null;
  for (const b of D.buildings) {
    if (b.link) {   // (two houses joined up, shared/gen/joined.js: one thing with what joins them - if they have one frame between them)
      const same = b.link.every((i) => D.buildings[i].fr === b.fr), [p, q] = b.link.map((i) => list[houseOf[i]]);
      if (p !== q && same) { for (const i of q.lists.buildings) houseOf[i] = list.indexOf(p); p.lists.buildings.push(...q.lists.buildings); q.lists.buildings = []; p.label = 'Houses joined up'; }
      houseOf[b.id] = list.indexOf(p); p.lists.buildings.push(b.id);
      continue;
    }
    if (b.row !== undefined && b.row !== b.id) { houseOf[b.id] = houseOf[b.row]; list[houseOf[b.row]].lists.buildings.push(b.id); continue; }   // (the row it's one of)
    if (!b.look?.annex || !house) house = make('house', b.sort ? { row: 'Row of houses', inn: 'Inn', works: 'Workshop' }[b.sort] : b.barn ? 'Barn' : b.lodge ? 'Lodge' : b.look?.hall ? 'Hall' : b.shop !== undefined ? 'Shop' : `${b.storeys}-storey house`);
    houseOf[b.id] = list.indexOf(house);
    (house.lists.buildings ||= []).push(b.id);
  }
  if (list.some((o) => !o.lists.buildings.length)) {
    const kept = list.filter((o) => o.lists.buildings.length); houseOf.forEach((h, i) => { houseOf[i] = kept.indexOf(list[h]); }); list.splice(0, list.length, ...kept);
  }
  for (const b of D.boxes) if (b.building >= 0) box(list[houseOf[b.building]], b.id);
  D.doors.forEach((d, i) => { (list[houseOf[d.building]].lists.doors ||= []).push(i); });
  D.lamps.forEach((l, i) => { if (l.boxId >= 0 && ofBox[l.boxId] >= 0) entry(list[ofBox[l.boxId]], 'lamps', i); });
  D.props.forEach((p, i) => {   // what's fixed to a house, and its furniture
    let h = p.support >= 0 ? ofBox[p.support] : -1;
    if (h < 0 && FURNITURE.has(p.t)) {
      const b = D.buildings.find((q) => p.x > q.x0 && p.x < q.x1 && p.z > q.z0 && p.z < q.z1 && p.y > q.y0 - 0.2 && p.y < q.y0 + q.storeys * 3.2);
      if (b) h = houseOf[b.id];
    }
    if (h >= 0 && list[h].kind === 'house' && entry(list[h], 'props', i)) { box(list[h], p.boxId); box(list[h], p.postId); }
  });

  D.towers.forEach((t, i) => {
    const o = make('mast', `${['Vael', 'Kessar'][t.team]}’s radio mast`);
    o.free = true;   // turns to any angle, as a house does (things.js builds it again turned)
    entry(o, 'towers', i);
    for (const id of [...t.feet, ...t.parts, ...t.fallen.flat()]) box(o, id);
  });
  D.jetties.forEach((j, i) => { const o = make('jetty', 'Jetty'); entry(o, 'jetties', i); for (const id of [...j.deck, ...j.posts]) box(o, id); });

  // the desert's and the mountains' structures, whole
  const near = (o, test) => { for (const b of D.boxes) if (ofBox[b.id] < 0 && !keep.has(b.id) && b.building < 0 && b.tower === undefined && (b.kind === KIND.LANDMARK || /^fort/.test(b.surface ?? '')) && test((b.min[0] + b.max[0]) / 2, (b.min[2] + b.max[2]) / 2)) box(o, b.id); };
  // (each oil field, fort and radar station its own object: o.special names the data field, o.index its place in it -
  // the field is one or a list, shared/map.js landmarks)
  landmarks(D.oil).forEach((O, i) => {
    const o = make('oil', 'Oil field'), pts = [...O.derricks, ...O.tanks, ...O.pumps].map((p) => [p.x, p.z, 10]).concat(O.pipes.flatMap((p) => p.pts.map(([x, , z]) => [x, z, 2])));
    near(o, (x, z) => pts.some(([px, pz, r]) => d2(x, z, px, pz) < r * r));
    o.special = 'oil'; o.index = i;
  });
  landmarks(D.fort).forEach((F, i) => { const o = make('fort', 'Fort'); near(o, (x, z) => Math.abs(x - F.x) < F.half + 8 && Math.abs(z - F.z) < F.half + 8); o.special = 'fort'; o.index = i; });
  landmarks(D.radar).forEach((R, i) => {
    const o = make('radar', 'Radar station'), pts = [R.dome, R.dish, ...R.aerials].filter(Boolean);
    near(o, (x, z) => pts.some((p) => d2(x, z, p.x, p.z) < 12 * 12));
    o.special = 'radar'; o.index = i;
  });
  D.cableLines.forEach((L, i) => {
    const o = make('cable', `${['Vael', 'Kessar'][L.team]}’s cable car`), pts = [...L.stations.map((s) => [s.x, s.z, 11]), ...L.pylons.map((p) => [p.x, p.z, 3]), ...L.wheels.map((w) => [w.x, w.z, 4]), ...L.gantries.map((g) => [g.x, g.z, 4])];
    near(o, (x, z) => pts.some(([px, pz, r]) => d2(x, z, px, pz) < r * r));
    entry(o, 'cableLines', i);
    D.pistes.forEach((p, k) => { if (p.cable && L.wheels.every((w) => p.pts.some(([x, z]) => d2(x, z, w.x, w.z) < 1))) entry(o, 'pistes', k); });
  });

  // the small things
  D.bagWalls.forEach((w, i) => { if (w.segs.some((s) => keep.has(s.id))) return; const o = make('bags', 'Sandbags'); o.free = true; entry(o, 'bagWalls', i); for (const s of w.segs) box(o, s.id); });
  D.ammo.forEach((a, i) => { if (keep.has(a.boxId) || of.ammo[i] >= 0) return; const o = make('prop', 'Ammo crate'); entry(o, 'ammo', i); box(o, a.boxId); });
  D.lamps.forEach((l, i) => { if (of.lamps[i] >= 0) return; const o = make('lamp', l.kind === 'street' ? 'Street light' : 'Lamp post'); o.free = true; entry(o, 'lamps', i); box(o, l.boxId); });
  D.trees.forEach((t, i) => { const o = make('tree', TREE[t.type] ?? 'Tree'); entry(o, 'trees', i); box(o, t.boxId); });
  const byBox = new Map();
  D.props.forEach((p, i) => {
    if (of.props[i] >= 0) return;
    const shared = p.boxId >= 0 ? byBox.get(p.boxId) : null;
    const o = shared ?? make('prop', PROP[p.t] ?? p.t[0].toUpperCase() + p.t.slice(1).replace(/_/g, ' '));
    entry(o, 'props', i); box(o, p.boxId); box(o, p.postId);
    if (p.boxId >= 0) byBox.set(p.boxId, o);
    if (FREE_PROPS.has(p.t) && !shared) o.free = true;   // turns to any angle, as a house does (things.js frames it)
  });
  for (const k of ['fences', 'posts']) D[k].forEach((f, i) => { const o = list[ofBox[f.boxId]] ?? make('prop', 'Fence'); entry(o, k, i); box(o, f.boxId); });
  D.bushes.forEach((b, i) => { entry(make('bush', 'Bush'), 'bushes', i); });
  // (the strips that slow and cut, one a coil: laid again under the coils as they stand as the map is compiled, wiresOf in model.js, and
  // picked with their coils. Objects of their own still, so every uid in an older project stays what it was; nothing done to one counts)
  D.wires.forEach((w, i) => { entry(make('wire', 'Barbed wire'), 'wires', i); });
  D.pistes.forEach((p, i) => { if (of.pistes[i] < 0) entry(make('piste', p.cable ? 'Cleared line' : 'Ski piste'), 'pistes', i); });
  D.plots.forEach((p, i) => { const o = make('field', ['Ploughed field', 'Young crop', 'Stubble', 'Wheat'][p.crop]); o.free = true; entry(o, 'plots', i); });

  // what's left: whatever touches, together (landmarks, crate stacks)
  const dormant = new Set(D.dormant), rest = D.boxes.filter((b) => ofBox[b.id] < 0 && !keep.has(b.id) && !dormant.has(b.id));
  const touch = (a, b) => a.min[0] <= b.max[0] + 0.05 && b.min[0] <= a.max[0] + 0.05 && a.min[1] <= b.max[1] + 0.05 && b.min[1] <= a.max[1] + 0.05 && a.min[2] <= b.max[2] + 0.05 && b.min[2] <= a.max[2] + 0.05;
  for (const b of rest) {
    if (ofBox[b.id] >= 0) continue;
    const o = make('structure', b.kind === KIND.CRATE ? 'Crates' : 'Structure'), todo = [b];
    box(o, b.id);
    while (todo.length) { const a = todo.pop(); for (const c of rest) if (ofBox[c.id] < 0 && touch(a, c)) { box(o, c.id); todo.push(c); } }
  }

  // ids and extents
  const at = (o, x, y, z, r = 0.5) => { o.x0 = Math.min(o.x0, x - r); o.x1 = Math.max(o.x1, x + r); o.z0 = Math.min(o.z0, z - r); o.z1 = Math.max(o.z1, z + r); o.y0 = Math.min(o.y0, y); o.y1 = Math.max(o.y1, y + 2 * r); };
  const counts = {};
  for (const o of list) {
    counts[o.kind] = (counts[o.kind] ?? -1) + 1;
    o.uid = `${o.kind}:${counts[o.kind]}`;
    for (const id of o.boxes) { const b = D.boxes[id]; o.x0 = Math.min(o.x0, b.min[0]); o.x1 = Math.max(o.x1, b.max[0]); o.z0 = Math.min(o.z0, b.min[2]); o.z1 = Math.max(o.z1, b.max[2]); o.y0 = Math.min(o.y0, b.min[1]); o.y1 = Math.max(o.y1, b.max[1]); }
    for (const i of o.lists.bushes ?? []) { const e = D.bushes[i]; at(o, e.x, e.y, e.z, e.r); }
    for (const i of o.lists.props ?? []) { const e = D.props[i]; at(o, e.x, e.y, e.z, 0.4); }
    for (const i of o.lists.wires ?? []) { const e = D.wires[i]; at(o, e.x, e.y, e.z, 2); }
    for (const i of o.lists.plots ?? []) { const p = D.plots[i], r = Math.hypot(p.hx, p.hz); at(o, p.x, 0, p.z, r); o.y0 = o.y1 = null; }
    if (o.lists.plots) { const p = D.plots[o.lists.plots[0]]; o.y0 = 0; o.y1 = 0.5; o.rect = [p.x, p.z, p.ux, p.uz, p.hx, p.hz]; }
  }
  return { list, ofBox, of, byUid: new Map(list.map((o) => [o.uid, o])) };
}

// Takes the gone objects out of map data D (decoded from the base, so list indices are the base's). Their boxes are
// returned to be buried; lists lose their entries; buildings and doors lose theirs too, and everything after keeps
// the look its old place gave it (b.tiles, d.col: public/js/renderer.js, main.js).
export function takeAway(D, objects, gone, keep = {}) {
  const bury = new Set(), drop = Object.fromEntries([...LISTS, 'buildings', 'doors'].map((k) => [k, new Set()]));
  const lost = { oil: new Set(), fort: new Set(), radar: new Set() };   // (landmarks by their index in the field)
  for (const uid of gone) {
    const o = objects.byUid.get(uid);
    for (const id of o.boxes) bury.add(id);
    for (const [k, idx] of Object.entries(o.lists)) for (const i of idx) drop[k].add(i);
    if (o.special) lost[o.special].add(o.index);
  }
  return {
    bury, drop,
    // after everything else is placed: the lists themselves
    apply() {
      // the landmarks left: none, one (as the generator writes it) or a list - an untouched field stays as it was
      for (const k of ['oil', 'fort', 'radar']) {
        if (!lost[k].size) continue;
        const left = landmarks(D[k]).filter((_, i) => !lost[k].has(i));
        D[k] = left.length === 0 ? null : left.length === 1 ? left[0] : left;
      }
      // a wire hung on something gone comes down
      D.powerSpans = D.powerSpans.filter((s) => !s.boxes.some((id) => bury.has(id)) && !(s.into !== undefined && drop.buildings.has(s.into)));
      const towerTo = new Map(), lineTo = new Map();
      D.towers.forEach((_, i) => { if (!drop.towers.has(i)) towerTo.set(i, towerTo.size); });
      D.cableLines.forEach((_, i) => { if (!drop.cableLines.has(i)) lineTo.set(i, lineTo.size); });
      const wallTo = new Map();
      D.bagWalls.forEach((_, i) => { if (!drop.bagWalls.has(i)) wallTo.set(i, wallTo.size); });
      for (const b of D.boxes) {
        if (b.tower !== undefined && towerTo.has(b.tower)) b.tower = towerTo.get(b.tower);
        if (b.bagWall !== undefined && wallTo.has(b.bagWall)) b.bagWall = wallTo.get(b.bagWall);
      }
      D.vehicleSpawns = D.vehicleSpawns.filter((v) => v.line === undefined || lineTo.has(v.line)).map((v) => (v.line === undefined || lineTo.get(v.line) === v.line ? v : { ...v, line: lineTo.get(v.line) }));
      for (const k of LISTS) if (drop[k].size && k !== 'ammo') D[k] = D[k].filter((_, i) => !drop[k].has(i));
      if (drop.ammo.size) keep.ammo?.(drop.ammo);
      if (drop.buildings.size) {
        const to = new Int32Array(D.buildings.length).fill(-1);
        let n = 0;
        D.buildings.forEach((b, i) => { if (!drop.buildings.has(i)) to[i] = n++; });
        D.buildings = D.buildings.filter((b, i) => {
          if (to[i] < 0) return false;
          if (to[i] !== i && b.tiles === undefined) b.tiles = !b.barn && (i * 7919 % 3) === 0;   // its floor as it was
          b.id = to[i]; if (b.link) b.link = b.link.map((h) => to[h]); if (b.row !== undefined) b.row = to[b.row];
          return true;
        });
        for (const b of D.boxes) if (b.building >= 0) b.building = to[b.building];
        for (const s of D.powerSpans) if (s.into !== undefined) s.into = to[s.into];
        D.doors = D.doors.filter((d) => to[d.building] >= 0);
        D.doors.forEach((d, i) => { if (d.id !== i && d.col === undefined) d.col = d.id; d.id = i; d.building = to[d.building]; });
      }
    },
  };
}
