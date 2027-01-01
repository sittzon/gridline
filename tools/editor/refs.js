// Every field of a map that holds a box id or a building id. This list is the whole contract for deleting,
// inserting and renumbering; the test checks it against every integer field of the stock maps.
const opt = (o, key, f) => { if (o[key] !== undefined) o[key] = f(o[key]); };

// a copy of the map data with every box id through box(), every building id through house(). -1 (none) stays.
export function mapRefs(D, box, house) {
  const B = (id) => (id < 0 ? id : box(id)), H = (id) => (id < 0 ? id : house(id)), L = (ids) => ids.map(B);
  const bridge = (br) => ({ ...br, deck: L(br.deck), piers: L(br.piers) });
  const out = { ...D };
  out.boxes = D.boxes.map((b) => {
    const o = { ...b, id: B(b.id), building: H(b.building) };
    delete o.propObj;
    opt(o, 'sillId', B); opt(o, 'lintelId', B); opt(o, 'rails', L); opt(o, 'carries', L);
    return o;
  });
  out.buildings = D.buildings.map((b) => {
    const o = { ...b, id: H(b.id) };
    for (const k of ['topIds', 'roofIds', 'wallIds', 'slabIds', 'stairIds', 'glassIds', 'stackIds', 'breastIds', 'postIds', 'dividerIds', 'sills', 'machineIds']) opt(o, k, L);
    opt(o, 'floorId', B); opt(o, 'thresholdId', B); opt(o, 'paveId', B); opt(o, 'row', H);
    if (b.saw) o.saw = { ...b.saw, teeth: b.saw.teeth.map((q) => ({ ...q, lo: B(q.lo), hi: B(q.hi) })) };
    opt(o, 'link', (l) => l.map(H));
    if (b.gables) o.gables = b.gables.map((g) => ({ ...g, lo: B(g.lo), hi: B(g.hi) }));
    if (b.stair) o.stair = { ...b.stair, ids: L(b.stair.ids) };
    if (b.stair2) o.stair2 = { ...b.stair2, ids: L(b.stair2.ids) };
    if (b.partition) o.partition = { ...b.partition, ids: L(b.partition.ids), jambs: L(b.partition.jambs), lintel: B(b.partition.lintel) };
    if (b.chimney) o.chimney = { ...b.chimney, id: B(b.chimney.id) };
    if (b.hearth) o.hearth = { ...b.hearth, ids: L(b.hearth.ids) };
    return o;
  });
  out.doors = D.doors.map((d) => ({ ...d, boxId: B(d.boxId), building: H(d.building), jambs: L(d.jambs) }));
  out.props = D.props.map((p) => { const o = { ...p, boxId: B(p.boxId), support: B(p.support) }; opt(o, 'postId', B); return o; });
  for (const k of ['lamps', 'trees', 'fences', 'posts', 'ammo']) out[k] = D[k].map((e) => { const o = { ...e }; opt(o, 'boxId', B); return o; });
  out.flags = D.flags.map((f) => ({ ...f, baseId: B(f.baseId), poleId: B(f.poleId) }));
  out.towers = D.towers.map((t) => ({ ...t, feet: L(t.feet), parts: L(t.parts), fallen: t.fallen.map(L) }));
  out.bagWalls = D.bagWalls.map((w) => ({ ...w, segs: w.segs.map((s) => ({ ...s, id: B(s.id) })) }));
  out.bridges = D.bridges.map(bridge);
  out.roads = D.roads.map((r) => ({ ...r, bridges: r.bridges.map(bridge) }));
  out.jetties = D.jetties.map((j) => ({ ...j, deck: L(j.deck), posts: L(j.posts) }));
  out.dormant = L(D.dormant); out.vehOnly = L(D.vehOnly);
  out.powerSpans = D.powerSpans.map((s) => { const o = { ...s, boxes: L(s.boxes) }; opt(o, 'into', H); return o; });
  return out;
}
