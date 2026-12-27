// Coarse route planning over the same road samples used to build the terrain and bridge decks.
// The graph survives damage. Edges over a missing deck immediately become impassable.
const graphs = new WeakMap();

function roadGraph(map) {
  const nodes = [], junctions = new Map();
  function node(point, junction) {
    if (junction && junctions.has(junction)) return junctions.get(junction);
    const id = nodes.length;
    nodes.push({ point, edges: [] });
    if (junction) junctions.set(junction, id);
    return id;
  }
  for (const road of map.roads) {
    if (road.track) continue;   // the town's farm tracks lead nowhere a bot is going
    const { pts, spans, bridges, infantry } = road;
    let previous = node(pts[0], road.from), first = 0;
    for (let i = 1; i < pts.length; i++) {
      const end = i === pts.length - 1;
      if (!end && i - first < 4) continue;
      const next = node(pts[i], end ? road.to : null);
      const decks = [];
      spans.forEach(([a, b], k) => {
        if (first >= b || i <= a) return;
        const deck = bridges[k].deck;
        const lo = Math.floor(Math.max(0, first - a) / (b - a) * deck.length);
        const hi = Math.ceil(Math.min(b - a, i - a) / (b - a) * deck.length);
        decks.push(...deck.slice(lo, hi));
      });
      const cost = Math.hypot(pts[i][0] - pts[first][0], pts[i][1] - pts[first][1]);
      nodes[previous].edges.push({ to: next, cost, infantry, decks });
      nodes[next].edges.push({ to: previous, cost, infantry, decks });
      first = i; previous = next;
    }
  }
  const graph = { nodes, junctions, parks: new Map() };
  graphs.set(map, graph);
  return graph;
}

// a foot-only flag (flag.foot): driving, the route ends where a vehicle road comes nearest it (parkFor), and the bot
// walks the rest
export function routeToFlag(map, x, z, flag, driving) {
  const { nodes, junctions } = graphs.get(map) ?? roadGraph(map);
  const end = driving && flag.foot ? parkNode(map, flag) : junctions.get(flag.name);
  let start = -1, nearest = Infinity;
  for (let i = 0; i < nodes.length; i++) {
    const { point, edges } = nodes[i];
    if (edges.every((edge) => (driving && edge.infantry) || edge.decks.some((id) => !map.alive[id]))) continue;
    const distance = Math.hypot(x - point[0], z - point[1]);
    if (distance < nearest) { nearest = distance; start = i; }
  }
  if (start < 0 || end === undefined) return null;
  const open = new Set([start]), costs = new Float64Array(nodes.length).fill(Infinity);
  const previous = new Int32Array(nodes.length).fill(-1);
  costs[start] = 0;
  while (open.size) {
    let best = -1;
    for (const i of open) if (best < 0 || costs[i] < costs[best]) best = i;
    if (best === end) {
      const path = [];
      for (let i = end; i >= 0; i = previous[i]) path.push(nodes[i].point);
      return path.reverse();
    }
    open.delete(best);
    for (const edge of nodes[best].edges) {
      if ((driving && edge.infantry) || edge.decks.some((id) => !map.alive[id])) continue;
      const cost = costs[best] + edge.cost;
      if (cost >= costs[edge.to]) continue;
      costs[edge.to] = cost; previous[edge.to] = best; open.add(edge.to);
    }
  }
  return null;
}

// Where the way from (x, z) breaks off, for a map no route is found on: of all the roads that can be got to, the place nearest one
// that can't. { x, z, gap: how far to that one }, or null where nothing's cut off (or no road is there to start on)
export function roadBreak(map, x, z, driving) {
  const { nodes } = graphs.get(map) ?? roadGraph(map), open = (e) => !(driving && e.infantry) && !e.decks.some((id) => !map.alive[id]);
  let start = -1, nearest = Infinity;
  nodes.forEach(({ point, edges }, i) => { const d = Math.hypot(x - point[0], z - point[1]); if (d < nearest && edges.some(open)) { nearest = d; start = i; } });
  if (start < 0) return null;
  const got = new Set([start]), todo = [start];
  while (todo.length) for (const e of nodes[todo.pop()].edges) if (open(e) && !got.has(e.to)) { got.add(e.to); todo.push(e.to); }
  let best = null;
  nodes.forEach(({ point: p, edges }, i) => {
    if (got.has(i) || !edges.some(open)) return;
    for (const k of got) { const q = nodes[k].point, gap = Math.hypot(p[0] - q[0], p[1] - q[1]); if (!best || gap < best.gap) best = { x: q[0], z: q[1], gap }; }
  });
  return best;
}

// the node of a vehicle road (one with an edge vehicles take) nearest a foot-only flag; -1 with none
function parkNode(map, flag) {
  const { nodes, parks } = graphs.get(map) ?? roadGraph(map);
  if (parks.has(flag.name)) return parks.get(flag.name);
  let best = -1, nearest = Infinity;
  nodes.forEach(({ point, edges }, i) => {
    if (!edges.some((edge) => !edge.infantry)) return;
    const d = Math.hypot(point[0] - flag.x, point[1] - flag.z);
    if (d < nearest) { nearest = d; best = i; }
  });
  parks.set(flag.name, best < 0 ? undefined : best);
  return best < 0 ? undefined : best;
}

// where a bot driving to a foot-only flag leaves the vehicle: [x, z], or null
export function parkFor(map, flag) {
  const i = parkNode(map, flag);
  return i === undefined ? null : (graphs.get(map) ?? roadGraph(map)).nodes[i].point;
}
