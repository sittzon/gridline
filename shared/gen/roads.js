// Roads over the land and the bridges that carry them: the map generator's (shared/mapgen.js), and the level editor's for the
// roads drawn in it (tools/editor/roads.js), so a new road or bridge is the same thing to the game as a generated one.
// land: { size, res, cell, half, playBound, seed, heights, heightAt, islands (an archipelago), seas (open sea about: its bridges
// let boats under), dry (its river is a dry bed), boxes, addBox, bridges } - what each function needs of it.
import { KIND, BRIDGE_HALF, ROAD_HALF, WATER_LEVEL } from '../map.js';
import { fbm, smoothstep, lerp, clamp } from '../../fieldkit/core/math.js';

export const BRIDGE_CLEAR = 2.3;   // bridge decks arch to at least this height above the water mid-span
export const BOAT_CLEAR = { under: 2.6, ramp: 0.15, water: -0.4 };   // the archipelago: over water a boat floats on (bottom below `water`), a deck's underside stands `under` above it (a boat passes under 1.2 m; the helm stands), climbing to it at most `ramp` per metre
export const BRIDGE_DECK = 0.5;    // deck section thickness (thick enough that stepped neighbours still overlap)
// a pier that would stand taller than STRUT.h under its deck leans out to the gorge's wall instead: a raking strut
// from under the deck down toward the nearer bank, at the angle off the vertical nearest STRUT.lean that lands on the
// wall (its foot at least STRUT.wall of the pier's height up off the floor), no longer than STRUT.long x that height;
// its collider is a chain of STRUT.step-high boxes, each resting on the one below
export const STRUT = { h: 12, lean: 40, angles: [40, 35, 45, 30, 50, 55], wall: 0.25, long: 1.5, step: 1 };
// The strut for a pier over section k of n (s: { cx, cz, g: the ground under it, low: the deck's underside + BRIDGE_DECK }),
// the bridge running ux, uz from a to b along its main axis (alongX): from the middle of the deck's underside down
// toward the nearer end at the first of STRUT.angles that lands on the wall, above the water, as boxes STRUT.step high,
// top first, each resting on the next ({ min, max, strut: its piece of the centreline - top x, y, z, bottom x, y, z -
// top, foot }), or null when no angle reaches a wall. heightAt: the ground's height.
export function strutPieces(heightAt, s, k, n, alongX, ux, uz) {
  const out = k < (n - 1) / 2 ? -1 : 1, ox = ux * out, oz = uz * out;
  const ty = s.low - BRIDGE_DECK, h = ty - s.g;
  if (!(h > STRUT.h)) return null;
  let foot = null;
  for (const deg of STRUT.angles) {
    const a = (deg * Math.PI) / 180, sx = Math.sin(a), cy = Math.cos(a), most = STRUT.long * h;
    for (let t = 0.5; t <= most; t += 0.25) {
      const x = s.cx + ox * sx * t, z = s.cz + oz * sx * t, y = ty - cy * t;
      if (heightAt(x, z) < y) continue;
      if (y >= s.g + STRUT.wall * h && y > WATER_LEVEL + 0.3) foot = [x, y, z];
      break;
    }
    if (foot) break;
  }
  if (!foot) return null;
  const drop = ty - foot[1], m = Math.max(1, Math.ceil(drop / STRUT.step)), dy = drop / m;
  const at = (y) => { const f = (ty - y) / drop; return [s.cx + (foot[0] - s.cx) * f, s.cz + (foot[2] - s.cz) * f]; };
  const hx = alongX ? 0.45 : 1.1, hz = alongX ? 1.1 : 0.45;   // (a pier's slab: half along, half across)
  const pieces = [];
  for (let i = 0; i < m; i++) {
    const y1 = ty - i * dy, y0 = i === m - 1 ? foot[1] : ty - (i + 1) * dy, [x1, z1] = at(y1), [x0, z0] = at(y0);
    pieces.push({ min: [Math.min(x0, x1) - hx, i === m - 1 ? foot[1] - 0.6 : y0, Math.min(z0, z1) - hz], max: [Math.max(x0, x1) + hx, y1, Math.max(z0, z1) + hz], strut: [x1, y1, z1, x0, y0, z0], top: i === 0, foot: i === m - 1 });
  }
  return pieces;
}
// a strut's piece as a pier of its bridge (pier, k; carries is set with the other piers')
export function strutBox(b, q, k, concrete) {
  b.pier = true; b.k = k; b.strut = q.strut;
  if (q.top) b.strutTop = true;
  if (q.foot) b.strutFoot = true;
  if (concrete) b.surface = 'concrete';
}
// After the ground has changed under them (a road graded out of a bridge's end, filling a gorge's lip): a strut
// whose lower end is buried meets the ground higher up, so its foot (the footing the client draws) is the first piece
// whose lower end is in the ground, the pieces below it left as they are, out of sight; and the piece that ends in
// the ground reaches down into it.
export function settleStruts(boxes, bridges, heightAt) {
  for (const br of bridges) {
    let top = -1;
    br.piers.forEach((pid, i) => {
      const b = boxes[pid];
      if (b.strutTop) top = i;
      if (!b.strut || top < 0 || heightAt(b.strut[3], b.strut[5]) < b.strut[4]) return;
      const foot = br.piers.slice(i).find((id) => boxes[id].strutFoot);
      if (foot !== pid) { delete boxes[foot].strutFoot; b.strutFoot = true; }
      top = -1;   // (this strut's foot found: on to the next one)
    });
    for (const pid of br.piers) {
      const b = boxes[pid];
      if (!b.strut || heightAt(b.strut[3], b.strut[5]) < b.strut[4] - 0.05) continue;   // (up in the air)
      const g = heightAt(b.strut[3], b.strut[5]) - 0.6;
      if (g < b.min[1]) b.min[1] = g;
    }
  }
}

// A road between two places is the cheapest path over the terrain (A* on a 5 m grid, 16 headings, so it isn't
// stuck to 45-degree steps). A step costs its length times a toll for its grade, read at both ends and the middle:
// gentle slopes are almost free, past ~12% they get dear (what remains is cut and filled by the grading below). So roads wind round hills along the contours and
// take valleys and saddles, as tracks do. The search state includes the heading and turning costs extra, so a
// climb is taken in real bends (switchbacks where it must) rather than in grid-cell zigzags that the spline would
// straighten back into a steep line. Water is dear (a river is crossed where it's narrow; bridges come later), and
// a slow noise field adds a little meander on level ground. Returns the path's grid points, ends included.
// Plain arithmetic and a heap with a fixed tie-break: the same route in every engine.
// net: a cell of that grid with a road on it already (Uint8Array), or null; soft: how dear steep ground is; avoid(x, z):
// ground a route must not cross.
export function contourRoute(land, x0, z0, x1, z1, net = null, soft = 1, avoid = null) {
  const { size, half: HALF, playBound, seed, heightAt, islands: IS, seas: SEAS, dry: DRY } = land;
  const R = 5, M = Math.round(size / R), D = 16;
  const lim = Math.floor((playBound - 20 + HALF) / R), lo = M - lim;   // not along the edge
  const toI = (v) => clamp(Math.round((v + HALF) / R), lo, lim);
  const wx = (i) => -HALF + i * R;
  const si = toI(x0), sj = toI(z0), ti = toI(x1), tj = toI(z1), W = M + 1;
  const DIRS = [[1, 0], [2, 1], [1, 1], [1, 2], [0, 1], [-1, 2], [-1, 1], [-2, 1], [-1, 0], [-2, -1], [-1, -1], [-1, -2], [0, -1], [1, -2], [1, -1], [2, -1]];
  const DLEN = DIRS.map(([p, q]) => Math.sqrt(p * p + q * q) * R), DANG = DIRS.map(([p, q]) => Math.atan2(q, p));
  const TURN = [];
  for (let d = 0; d < D; d++) for (let e = 0; e < D; e++) {
    let t = Math.abs(DANG[e] - DANG[d]); if (t > Math.PI) t = 2 * Math.PI - t;
    const k = t / (Math.PI / 4);
    TURN.push(t > 2.4 ? Infinity : 8 * k * k);   // 45 deg: 8 m, 90 deg: 32 m, a hairpin (135 deg): 72 m
  }
  // (the archipelago: water counts as level for the grade - a bridge carries the road over it - so the drop off a
  // shelf to the sea floor isn't a cliff to route round; water's own cost still sends it the short way across)
  // Where rivers run, ground below 1 m counts as level too: that much of a river bank is the bridge's (its run-out
  // goes on to 1 m), so the steep carved bank doesn't push the road to slant down it - a crossing goes straight
  // over. (Not the desert's wadi: dry, never bridged, driven through.)
  const FLOOR = SEAS ? 0.3 : DRY ? -Infinity : 1.0, WET = SEAS || DRY ? 0.5 : 1.0;
  const rAt = new Float64Array(W * W).fill(NaN), R0 = (i, j) => { const o = j * W + i; if (rAt[o] !== rAt[o]) rAt[o] = heightAt(wx(i), wx(j)); return rAt[o]; };
  const H = (i, j) => Math.max(FLOOR, R0(i, j));
  const tollAt = new Float64Array(W * W).fill(-1);
  const toll = (i, j) => { const o = j * W + i; if (tollAt[o] < 0) tollAt[o] = 0.85 + 0.3 * fbm(wx(i) * 0.018 + 5.3, wx(j) * 0.018 - 2.1, seed + 77, 2); return tollAt[o]; };
  const NS = W * W * (D + 1), g = new Float64Array(NS).fill(Infinity), from = new Int32Array(NS).fill(-1), done = new Uint8Array(NS);
  const edge = new Float64Array(W * W * D), edgeWet = new Uint8Array(W * W * D), edgeNet = new Uint8Array(W * W * D), edgeDone = new Uint8Array(W * W);
  // a binary heap in typed arrays, ordered by f, then state (a strict order: the same pops as any other heap, so
  // the same routes); no per-entry arrays - those, and collecting them, were half the map's build time on a phone
  let hf = new Float64Array(4096), hs = new Int32Array(4096), hn = 0;
  const less = (i, j) => hf[i] < hf[j] || (hf[i] === hf[j] && hs[i] < hs[j]);
  const swap = (i, j) => { const f = hf[i]; hf[i] = hf[j]; hf[j] = f; const t = hs[i]; hs[i] = hs[j]; hs[j] = t; };
  const push = (f, st) => {
    if (hn === hf.length) { const nf = new Float64Array(hn * 2), ns = new Int32Array(hn * 2); nf.set(hf); ns.set(hs); hf = nf; hs = ns; }
    hf[hn] = f; hs[hn] = st; let i = hn++;
    while (i > 0) { const pa = (i - 1) >> 1; if (!less(i, pa)) break; swap(i, pa); i = pa; }
  };
  const pop = () => {   // returns the state with the least f
    const top = hs[0]; hn--;
    if (hn > 0) {
      hf[0] = hf[hn]; hs[0] = hs[hn]; let i = 0;
      for (;;) { const l = i * 2 + 1, r = l + 1; let m = i; if (l < hn && less(l, m)) m = l; if (r < hn && less(r, m)) m = r; if (m === i) break; swap(i, m); i = m; }
    }
    return top;
  };
  const hEst = (i, j) => Math.sqrt((i - ti) * (i - ti) + (j - tj) * (j - tj)) * R * (IS ? 2.2 : 0.85);   // (the archipelago: a greedier search - the sea's cost would otherwise have it flood both islands)
  const S = (sj * W + si) * (D + 1) + D;   // the start has no heading yet
  g[S] = 0; push(hEst(si, sj), S);
  let goal = -1;
  while (hn > 0) {
    const st = pop();
    if (done[st]) continue;
    done[st] = 1;
    const d = st % (D + 1), o = (st - d) / (D + 1), i = o % W, j = (o - i) / W;
    if (i === ti && j === tj) { goal = st; break; }
    if (!edgeDone[o]) {   // a node's 16 step costs (grade, water, road) don't depend on the heading: worked out once
      edgeDone[o] = 1;
      const h0 = H(i, j);
      for (let e = 0; e < D; e++) {
        const ni = i + DIRS[e][0], nj = j + DIRS[e][1];
        if (ni < lo || nj < lo || ni > lim || nj > lim || (avoid && (avoid(wx(ni), wx(nj)) || avoid((wx(i) + wx(ni)) / 2, (wx(j) + wx(nj)) / 2)))) { edge[o * D + e] = Infinity; continue; }   // (a step's middle too: a long one may cut a corner)
        const r1 = R0(ni, nj), rm = heightAt((wx(i) + wx(ni)) / 2, (wx(j) + wx(nj)) / 2), h1 = Math.max(FLOOR, r1), hm = Math.max(FLOOR, rm), len = DLEN[e];
        const gr = Math.max(Math.abs(hm - h0), Math.abs(h1 - hm)) / (len / 2);
        edge[o * D + e] = len * (1 + soft * (30 * gr * gr + (gr > 0.12 ? 60 * (gr - 0.12) : 0))) * toll(ni, nj);
        edgeWet[o * D + e] = r1 < WET || rm < WET ? (IS ? 2 : 1) : 0;   // (and costs as water: a road doesn't run along a bank the bridge would span)
        edgeNet[o * D + e] = net && net[nj * W + ni] && net[o] ? 1 : 0;   // along a road already there: join it rather than run beside it
      }
    }
    for (let e = 0; e < D; e++) {
      const base = edge[o * D + e];
      if (base === Infinity) continue;
      const turn = d === D ? 0 : TURN[d * D + e];
      if (turn === Infinity) continue;
      const ni = i + DIRS[e][0], nj = j + DIRS[e][1], ns = (nj * W + ni) * (D + 1) + e;
      if (done[ns]) continue;
      let c = base + turn;   // in this order, as always: the factors below take the turn with them
      if (edgeWet[o * D + e]) c *= edgeWet[o * D + e] === 2 ? 2.4 : 12;   // water: crossed, not followed (a road along a river bed got bridged lengthwise); open sea 2.4x with the greedier search
      if (edgeNet[o * D + e]) c *= 0.3;
      const ng = g[st] + c;
      if (ng < g[ns]) { g[ns] = ng; from[ns] = st; push(ng + hEst(ni, nj), ns); }
    }
  }
  if (goal < 0) return [];
  const path = [];
  for (let st = goal; st !== -1; st = from[st]) { const o = Math.floor(st / (D + 1)); path.push([wx(o % W), wx(Math.floor(o / W))]); }
  path.reverse();
  // a hilltop town can need a long way round; past 2.2 times the straight line, take a steeper line instead (the
  // grading cuts it down) rather than a serpentine across the map
  let L = 0;
  for (let k = 1; k < path.length; k++) { const dx = path[k][0] - path[k - 1][0], dz = path[k][1] - path[k - 1][1]; L += Math.sqrt(dx * dx + dz * dz); }
  if (soft === 1 && L > 2.2 * Math.sqrt((x1 - x0) * (x1 - x0) + (z1 - z0) * (z1 - z0)) + 20) return contourRoute(land, x0, z0, x1, z1, net, 0.6);
  return path;
}

// which of a road's points keep the ground they're on: wet or built ground, and what it's told to (via)
export function gradePins(pts, ground, via, free) { return pts.map(([x, z], i) => ground[i] < 1.2 || free(x, z, ground[i]) < 0.5 || via[i]); }
// the steepest even grade between two pins along a road (neighbouring pins both keep the ground: not counted)
export function pinGrade(pts, ground, pinned) {
  let last = -1, run = 0, g = 0;
  for (let i = 0; i < pts.length; i++) {
    if (i) run += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    if (!pinned[i]) continue;
    if (last >= 0 && i > last + 1) g = Math.max(g, Math.abs(ground[i] - ground[last]) / run);
    last = i; run = 0;
  }
  return g;
}
// Grades roads (list: [{ pts, pin }]) into the land: each road's height profile is held to a maximum grade by taking the
// mean of its lower envelope (cut down from the peaks) and upper envelope (filled up from the hollows), both of which keep
// to the grade, so a track climbs a hill in a sunken cutting and crosses a dip on a low embankment. The banks blend back
// into the hillside. free(x, z, h): how freely the land there, height h, may be graded (0: not at all). A road's pin: which
// of its points keep the ground and are neither cut nor filled (a deck carries them, or they're its ends).
// Options (the gorge tracks): relax - smoothing passes over the profile (fewer: it keeps closer to the ground); cone -
// the profile leaves each pin (a road's own `pin` points) within the grade, so it starts at a deck's end
// and meets the road it joins at their heights rather than half way to the envelopes.
export function gradeRoads(land, list, maxGrade, free, { relax = 160, cone = false } = {}) {
  const { res: MAP_RES, cell: CELL, half: HALF, heights, heightAt } = land, N = MAP_RES + 1;
  const weight = new Float32Array(N * N), target = new Float32Array(N * N), near = cone ? new Float32Array(N * N).fill(Infinity) : null;
  for (const { pts, pin } of list) {
    const n = pts.length, ground = pts.map(([x, z]) => heightAt(x, z));
    // pads and banks are pinned to the ground; the profile between pins follows the graded envelopes, then is
    // relaxed so a climb the grade can't absorb (pad to hilltop) is spread along the lane instead of piling up
    const via = pts.map((_, i) => !!pin?.[i]);
    const pinned = gradePins(pts, ground, via, free);
    const grade = cone ? Math.max(maxGrade, pinGrade(pts, ground, pinned) * 1.02) : maxGrade;   // (a drop the grade can't absorb: an even, steeper grade, never a step)
    const step = (i) => Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]) * grade;
    const lo = ground.slice(), hi = ground.slice();
    for (let i = 1; i < n; i++) if (!pinned[i]) { lo[i] = Math.min(lo[i], lo[i - 1] + step(i)); hi[i] = Math.max(hi[i], hi[i - 1] - step(i)); }
    for (let i = n - 2; i >= 0; i--) if (!pinned[i]) { lo[i] = Math.min(lo[i], lo[i + 1] + step(i + 1)); hi[i] = Math.max(hi[i], hi[i + 1] - step(i + 1)); }
    if (cone) {
      const cl = pts.map((_, i) => (pinned[i] ? ground[i] : -Infinity)), ch = pts.map((_, i) => (pinned[i] ? ground[i] : Infinity));
      for (let i = 1; i < n; i++) if (!pinned[i]) { cl[i] = Math.max(cl[i], cl[i - 1] - step(i)); ch[i] = Math.min(ch[i], ch[i - 1] + step(i)); }
      for (let i = n - 2; i >= 0; i--) if (!pinned[i]) { cl[i] = Math.max(cl[i], cl[i + 1] - step(i + 1)); ch[i] = Math.min(ch[i], ch[i + 1] + step(i + 1)); }
      for (let i = 0; i < n; i++) { lo[i] = Math.max(lo[i], cl[i]); hi[i] = Math.min(hi[i], ch[i]); }
    }
    const prof = lo.map((h, i) => (h + hi[i]) / 2);
    for (let pass = 0; pass < relax; pass++) for (let i = 1; i < n - 1; i++) if (!pinned[i]) prof[i] = (prof[i - 1] + prof[i] * 2 + prof[i + 1]) / 4;
    for (let i = 0; i < n; i++) {
      if (ground[i] < 1.2 || via[i]) continue;
      const h = Math.max(prof[i], 0.8), shift = Math.abs(ground[i] - h);
      if (shift < 0.05 && !cone) continue;   // (the gorge tracks: a point on its own ground still holds its road against a bank)
      const core = ROAD_HALF + 1, reach = core + 2 + shift * 2.4, [px, pz] = pts[i];   // banks about 1:2.4
      const i0 = Math.max(0, Math.floor((px - reach + HALF) / CELL)), i1 = Math.min(MAP_RES, Math.ceil((px + reach + HALF) / CELL));
      const j0 = Math.max(0, Math.floor((pz - reach + HALF) / CELL)), j1 = Math.min(MAP_RES, Math.ceil((pz + reach + HALF) / CELL));
      for (let j = j0; j <= j1; j++) for (let k = i0; k <= i1; k++) {
        const d = Math.hypot(-HALF + k * CELL - px, -HALF + j * CELL - pz), w = smoothstep(reach, core, d), o = j * N + k;
        if (w > weight[o] || (cone && w === weight[o] && d < near[o])) { weight[o] = w; target[o] = h; if (near) near[o] = d; }   // (cone: of two legs of a hairpin, the nearer holds the ground)
      }
    }
  }
  for (let j = 0; j < N; j++) for (let k = 0; k < N; k++) {
    const o = j * N + k;
    if (weight[o] > 0) heights[o] = lerp(heights[o], target[o], weight[o] * free(-HALF + k * CELL, -HALF + j * CELL, heights[o]));
  }
}

// the hit points of a bridge's pieces, a concrete one's times as much
export const BRIDGE_HP = { deck: 240, rail: 80, pier: 420, concrete: 1.6 };
// Where a road dips into the river it is straightened into a timber bridge: deck sections (destructible blocks
// sliced along the bridge's main axis so neighbours share faces and can hold each other up) on piers standing on
// the riverbed. Vehicles drive on the decks (groundAt); knock out piers or sections and the spans drop.
// A bridge's ends, from the first wet point i of a road: on over the water, then out to the rim on each side,
// going on while the ground still climbs, so a river in a ravine is spanned top to top and the road never dips
// down to the water.
export function bridgeRun(heightAt, pts, i, prevEnd, wet = (q) => heightAt(q[0], q[1]) < 0.5) {
  let i0 = i, i1 = i;
  while (i1 + 1 < pts.length && wet(pts[i1 + 1])) i1++;
  const hAt = (k) => heightAt(pts[k][0], pts[k][1]);
  while (i0 > prevEnd + 1 && i - i0 < 30 && (hAt(i0) < 1.0 || hAt(i0 - 1) > hAt(i0) + 0.3)) i0--;   // steeper than ~15%: still the ravine wall
  const wetEnd = i1;   // (the far bank's run-out counts from where the water ends: a long crossing doesn't use it up)
  while (i1 + 1 < pts.length && i1 - wetEnd < 50 && (hAt(i1) < 1.0 || hAt(i1 + 1) > hAt(i1) + 0.3)) i1++;
  return [i0, i1];
}
// over: gaps besides the water that this road is carried over (a predicate on a point), or null; concrete: whatever its
// length; stone: masonry arches on stout piers. ends(i0, i1, L): called with a crossing's points before it's built, to refuse it.
// Pushes what it builds onto land.bridges (its boxes by land.addBox, which returns an id) and returns the spans [[i0, i1]...].
export function buildBridges(land, pts, { over = null, solid = false, stone = false, ends = null } = {}) {
  const { res: MAP_RES, cell: CELL, half: HALF, heights, heightAt, boxes, addBox, bridges, islands: IS, seas: SEAS } = land, N = MAP_RES + 1;
  const wet = (q) => heightAt(q[0], q[1]) < 0.5 || (!!over && over(q)), spans = [];
  for (let i = 0; i < pts.length; i++) {
    if (!wet(pts[i])) continue;
    const [i0, i1] = bridgeRun(heightAt, pts, i, spans.length ? spans[spans.length - 1][1] : 0, wet);   // (never back over the bridge before it)
    i = i1;
    const A = pts[i0], B = pts[i1], dx = B[0] - A[0], dz = B[1] - A[1], L = Math.hypot(dx, dz);
    if (L < 4) continue;
    ends?.(i0, i1);
    for (let k = i0 + 1; k < i1; k++) { const t = (k - i0) / (i1 - i0); pts[k] = [A[0] + dx * t, A[1] + dz * t]; }   // straight span
    const alongX = Math.abs(dx) >= Math.abs(dz);
    const ua = alongX ? A[0] : A[1], ub = alongX ? B[0] : B[1], va = alongX ? A[1] : A[0], vb = alongX ? B[1] : B[0];
    const slope = (vb - va) / (ub - ua), half = BRIDGE_HALF * Math.hypot(1, slope);
    // deck line: bank to bank, arched so the middle clears the water by >= BRIDGE_CLEAR, with every step between
    // neighbouring sections small enough to walk/drive up: enough (shorter) sections that a climbing span rises
    // <= 0.25 m per section
    let hA = heightAt(A[0], A[1]) + 0.05, hB = heightAt(B[0], B[1]) + 0.05;
    const n = Math.max(2, Math.ceil(Math.abs(ub - ua) / 1.5), Math.ceil(Math.abs(hB - hA) / 0.25)), step = (ub - ua) / n;
    const arch = Math.max(0, BRIDGE_CLEAR - (hA + hB) / 2);
    const tops = [], secs = [];
    for (let k = 0; k < n; k++) { const t = (k + 0.5) / n; tops.push(hA + (hB - hA) * t + arch * Math.sin(Math.PI * t)); }
    if (SEAS) {   // boats pass under: a hump over the navigable water, ramped up from the banks (end sections raised: the end embankments meet them)
      const run = Math.abs(step) * Math.hypot(1, slope), rise = BOAT_CLEAR.ramp * run;
      const need = tops.map((_, k) => { const t = (k + 0.5) / n; return heightAt(A[0] + dx * t, A[1] + dz * t) < BOAT_CLEAR.water ? BOAT_CLEAR.under + BRIDGE_DECK : -Infinity; });
      for (let k = 1; k < n; k++) need[k] = Math.max(need[k], need[k - 1] - rise);
      for (let k = n - 2; k >= 0; k--) need[k] = Math.max(need[k], need[k + 1] - rise);
      for (let k = 0; k < n; k++) tops[k] = Math.max(tops[k], need[k]);
      hA = Math.max(hA, need[0] - rise / 2); hB = Math.max(hB, need[n - 1] - rise / 2);
    }
    for (let pass = 0; pass < 30; pass++) for (let k = 1; k < n; k++) {   // cap the step between sections
      const d = tops[k] - tops[k - 1];
      if (Math.abs(d) > 0.3) { const mid = (tops[k] + tops[k - 1]) / 2; tops[k] = mid + Math.sign(d) * 0.15; tops[k - 1] = mid - Math.sign(d) * 0.15; }
    }
    // section boundary heights: the banks at the ends, halfway between neighbouring sections inside
    const edge = [hA, ...tops.slice(1).map((t, k) => (tops[k] + t) / 2), hB];
    // long spans are concrete (tougher, they ring like stone); short ones are timber trestle bridges
    const concrete = L >= 38 || solid, hpK = concrete ? BRIDGE_HP.concrete : 1;   // (a base map may want its own viaducts' bridges stone: the coast's castle)
    const bridge = { a: A, b: B, deck: [], piers: [], tops, edge, concrete, ...(stone ? { stone: true } : {}) };
    spans.push([i0, i1]);
    for (let k = 0; k < n; k++) {
      const u0 = ua + step * k, u1 = u0 + step, um = (u0 + u1) / 2, vm = va + slope * (um - ua);
      const vlo = vm - half - Math.abs(slope * step) / 2, vhi = vm + half + Math.abs(slope * step) / 2;
      const [x0, x1, z0, z1] = alongX ? [Math.min(u0, u1), Math.max(u0, u1), vlo, vhi] : [vlo, vhi, Math.min(u0, u1), Math.max(u0, u1)];
      const ya = edge[k], yb = edge[k + 1], top = Math.max(ya, yb), low = Math.min(ya, yb);
      const id = addBox(x0, low - BRIDGE_DECK, z0, x1, top, z1, KIND.BRIDGE, BRIDGE_HP.deck * hpK);
      if (concrete) boxes[id].surface = 'concrete';
      boxes[id].u = [um, vm]; boxes[id].alongX = alongX; boxes[id].k = k;
      boxes[id].ramp = { alongX, ua: u0, ub: u1, ya, yb };
      bridge.deck.push(id);
      // railings: solid 1 m barriers along both edges of the section (they rest on it and fall with it)
      const rt = 0.12 + Math.abs(slope * step) * 0.5, reach = BRIDGE_HALF * Math.hypot(1, slope);
      for (const sd of [-1, 1]) {
        const e = vm + sd * reach, r0 = sd < 0 ? e - 0.04 : e - rt + 0.04, r1 = r0 + rt;
        const [rx0, rx1, rz0, rz1] = alongX ? [Math.min(u0, u1), Math.max(u0, u1), r0, r1] : [r0, r1, Math.min(u0, u1), Math.max(u0, u1)];
        const rid = addBox(rx0, top, rz0, rx1, top + 1.0, rz1, KIND.BRIDGE, BRIDGE_HP.rail * hpK);   // rests on the section (support check)
        if (concrete) boxes[rid].surface = 'concrete';
        boxes[rid].rail = true; (boxes[id].rails || (boxes[id].rails = [])).push(rid);   // [left, right] of the heading
      }
      const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
      secs.push({ cx, cz, g: heightAt(cx, cz), low });
    }
    // a few piers (one per ~11 m, 2-4 a bridge) spread evenly over the gap, standing on the riverbed or the valley floor
    const np = stone ? Math.max(1, Math.round(L / 15) - 1) : Math.max(2, Math.min(12, Math.round(L / 11)));   // (a long viaduct: as many as it needs; arches ~15 m across)
    for (let i = 0; i < np; i++) {
      let k = Math.round(((i + 1) / (np + 1)) * (n - 1));
      if (IS && secs[k].g < -0.5) {   // (the archipelago: not in a channel too narrow to leave a boat room beside it - to its edge)
        let a = k, b = k;
        while (a > 0 && secs[a - 1].g < -0.5) a--;
        while (b < n - 1 && secs[b + 1].g < -0.5) b++;
        if ((b - a + 1) * Math.abs(step) < 10) k = clamp(k - a <= b - k ? a - 1 : b + 1, 0, n - 1);
        if (bridge.piers.some((pid) => boxes[pid].k === k)) continue;
      }
      const s = secs[k];
      if (!(s.g + 0.15 < s.low - BRIDGE_DECK)) continue;   // on the bank: the ground carries it there
      const ha = stone ? 1.4 : 0.45, hc = stone ? BRIDGE_HALF + 0.3 : 1.1;   // pier: a slab across the deck (half along, half across); a masonry one stout
      const strut = IS || stone ? null : strutPieces(heightAt, s, k, n, alongX, dx / L, dz / L);   // (high up: a raking strut to the wall, each piece one of the bridge's piers)
      if (strut) {
        for (const q of strut) { const id = addBox(q.min[0], q.min[1], q.min[2], q.max[0], q.max[1], q.max[2], KIND.BRIDGE, BRIDGE_HP.pier * hpK); strutBox(boxes[id], q, k, concrete); bridge.piers.push(id); }
        continue;
      }
      const pid = addBox(s.cx - (alongX ? ha : hc), s.g - 0.6, s.cz - (alongX ? hc : ha), s.cx + (alongX ? ha : hc), s.low - BRIDGE_DECK, s.cz + (alongX ? hc : ha), KIND.BRIDGE, BRIDGE_HP.pier * hpK);
      boxes[pid].pier = true; boxes[pid].k = k; bridge.piers.push(pid);
      if (concrete) boxes[pid].surface = 'concrete';
    }
    // the deck spans from support to support: each section may hang as far as the nearest pier or bank section,
    // plus one (the support check's per-box span)
    const held = secs.map((s, k) => bridge.piers.some((pid) => boxes[pid].k === k) || s.low - BRIDGE_DECK <= s.g + 0.15);
    let reach = 2;
    for (let k = 0; k < n; k++) { let d = Infinity; held.forEach((h, j) => { if (h) d = Math.min(d, Math.abs(j - k)); }); if (d < Infinity) reach = Math.max(reach, d + 1); }
    for (const id of bridge.deck) boxes[id].span = Math.min(250, reach);
    // each pier carries the section it stands under and its two neighbours: lose the pier and they come down
    for (const pid of bridge.piers) { const k = boxes[pid].k; boxes[pid].carries = bridge.deck.slice(Math.max(0, k - 1), k + 2); }
    // earth embankments at both ends: the bank is built up flush with the deck under the end section, the road ramps
    // down from it along the approach, and the fill slopes off to the sides, so the deck grows out of the ground
    // instead of standing on it as a slab. Fill only (never cuts), done here so everything placed later sees it.
    const ux = dx / L, uz = dz / L, sec = Math.abs(step) * Math.hypot(1, slope);
    for (const [E, out, top, grade] of [[A, -1, edge[0], (edge[0] - edge[1]) / sec], [B, 1, edge[n], (edge[n] - edge[n - 1]) / sec]]) {
      const T = top - 0.01, ox = ux * out, oz = uz * out;   // grade: the deck's slope carried on outward
      const rise = Math.max(0, T - heightAt(E[0] + ox * 4, E[1] + oz * 4));
      const ramp = Math.max(6, rise * 7), core = BRIDGE_HALF + 0.7, R = ramp + core + 8;
      const i0 = Math.max(0, Math.floor((E[0] - R + HALF) / CELL)), i1 = Math.min(MAP_RES, Math.ceil((E[0] + R + HALF) / CELL));
      const j0 = Math.max(0, Math.floor((E[1] - R + HALF) / CELL)), j1 = Math.min(MAP_RES, Math.ceil((E[1] + R + HALF) / CELL));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const x = -HALF + i * CELL, z = -HALF + j * CELL, rx = x - E[0], rz = z - E[1];
        const sAlong = rx * ox + rz * oz, w = Math.abs(rx * oz - rz * ox);   // along the approach (out from the bridge), across it
        if (sAlong < -sec * 1.2) continue;                                   // over the water: leave the river alone
        // the road leaves the deck at the deck's own grade, then blends into the natural ground over the ramp
        const sa = Math.max(0, sAlong), h0 = heights[j * N + i];
        let t = T + grade * sa + (h0 - T - grade * sa) * smoothstep(0, ramp, sa);
        if (w <= core) {   // the roadbed itself: fill or trim; under the end section, tucked just below the deck
          heights[j * N + i] = sAlong >= 0 ? t : T + grade * sAlong - 0.12 * smoothstep(0, sec, -sAlong);
          continue;
        }
        t -= Math.max(0, w - core) * 0.7;                                   // embankment sides
        if (sAlong < 0) t -= Math.max(0, w - core) * 0.6;                   // and a little steeper where it meets the river
        if (t > h0) heights[j * N + i] = t;
      }
    }
    bridges.push(bridge);
  }
  return spans;
}

// A bridge made wider (or back) where it stands, its boxes keeping their ids: half its deck's width, BRIDGE_HALF..BRIDGE_WIDEST
// (m, square to its heading; kept as br.half, absent at the usual width). The deck's sections and railings are moved out, the
// piers and struts grown across with it, and the ground made to suit: the banks at both ends built up or cut down to the deck
// over its new width, narrowing back to the road over a flare, and nothing left standing up through the deck between them.
// A section's height goes by its place along the main axis alone, so across a bridge that runs aslant everything is laid
// along the other axis, not square to its heading: the ends, the banks and the piers (and what's drawn, main.js).
// Returns whether there was room: false where another bridge's end, higher up, is in the way of its bank.
// held: grid vertices beside it to leave as they are (1: under something standing); free(x, z): 0 where the ground is a square's.
export const BRIDGE_WIDEST = 8;
export const bridgeFlare = (half) => 4 + Math.max(0, half - BRIDGE_HALF) * 2;   // how far out along the road a wider deck's bank narrows back to it
export function bridgeFrame(br) {
  const [ax, az] = br.a, dx = br.b[0] - ax, dz = br.b[1] - az, L = Math.hypot(dx, dz), alongX = Math.abs(dx) >= Math.abs(dz), n = br.deck.length;
  const slope = alongX ? dz / dx : dx / dz;
  return {
    L, alongX, slope, skew: Math.hypot(1, slope), ux: dx / L, uz: dz / L,
    // a place against it: t along the deck (0 at a, 1 at b, past them outside), w how far off its middle line
    at: (x, z) => ({ t: alongX ? (x - ax) / dx : (z - az) / dz, w: Math.abs((x - ax) * dz - (z - az) * dx) / L }),
    y: (t) => { const f = clamp(t, 0, 1) * n, k = Math.min(n - 1, Math.floor(f)); return lerp(br.edge[k], br.edge[k + 1], f - k); },
  };
}
export function widenBridge(land, br, half, { held = null, free = () => 1 } = {}) {
  const { res: MAP_RES, cell: CELL, half: HALF, heights, heightAt, boxes } = land, N = MAP_RES + 1;
  const F = bridgeFrame(br), { L, alongX, slope, skew } = F, ax = alongX ? 2 : 0, base = br.stone ? BRIDGE_HALF + 0.3 : 1.1;
  const more = half - BRIDGE_HALF, usual = more < 0.01, was = br.half === undefined ? base : (base + br.half - BRIDGE_HALF) * skew, now = usual ? base : (base + more) * skew;
  for (const id of br.deck) {
    const b = boxes[id], v = b.u[1], run = Math.abs(slope * (b.ramp.ub - b.ramp.ua)), rt = 0.12 + run * 0.5;
    b.min[ax] = v - half * skew - run / 2; b.max[ax] = v + half * skew + run / 2;
    (b.rails ?? []).forEach((rid, i) => { const r = boxes[rid]; r.min[ax] = i === 0 ? v - half * skew - 0.04 : v + half * skew - rt + 0.04; r.max[ax] = r.min[ax] + rt; });
  }
  for (const id of br.piers) {
    const b = boxes[id];
    b.min[ax] += was - now; b.max[ax] += now - was;
    if (b.strut || usual) continue;
    const mid = (b.min[2 - ax] + b.max[2 - ax]) / 2;   // (down to the ground at its ends too)
    for (const v of [b.min[ax], b.max[ax]]) b.min[1] = Math.min(b.min[1], (alongX ? heightAt(mid, v) : heightAt(v, mid)) - 0.6);
  }
  if (usual) { delete br.half; return true; }
  br.half = half;
  const old = heights.slice(), core0 = BRIDGE_HALF + 0.7, flare = bridgeFlare(half), sec = L / br.deck.length, under = Math.max(sec * 1.2, CELL * 1.45), reach = flare + half + 14;
  const H0 = (x, z) => {   // (the ground as it was, as heightAt reads it)
    const gx = clamp((x + HALF) / CELL, 0, MAP_RES - 1e-4), gz = clamp((z + HALF) / CELL, 0, MAP_RES - 1e-4), i = Math.floor(gx), j = Math.floor(gz), fx = gx - i, fz = gz - j;
    const a = old[j * N + i], b = old[j * N + i + 1], c = old[(j + 1) * N + i], d = old[(j + 1) * N + i + 1];
    return fx + fz <= 1 ? a + (b - a) * fx + (c - a) * fz : d + (c - d) * (1 - fx) + (b - d) * (1 - fz);
  };
  const n = br.edge.length - 1, ends = [{ E: br.a, o: -1, T: br.edge[0], g: (br.edge[0] - br.edge[1]) / sec }, { E: br.b, o: 1, T: br.edge[n], g: (br.edge[n] - br.edge[n - 1]) / sec }];
  const decks = land.bridges.filter((q) => q !== br).flatMap((q) => q.deck.map((id) => boxes[id]));
  // (another bridge close by: never cut from under a section resting on it, nor heaped over its deck)
  const beside = (x, z, h, h0) => {
    for (const b of decks) if (x > b.min[0] - CELL && x < b.max[0] + CELL && z > b.min[2] - CELL && z < b.max[2] + CELL) h = h < h0 ? Math.max(h, Math.min(h0, b.min[1] + 0.1)) : Math.min(h, Math.max(h0, b.min[1] + 0.35));
    return h;
  };
  const i0 = Math.max(0, Math.floor((Math.min(br.a[0], br.b[0]) - reach + HALF) / CELL)), i1 = Math.min(MAP_RES, Math.ceil((Math.max(br.a[0], br.b[0]) + reach + HALF) / CELL));
  const j0 = Math.max(0, Math.floor((Math.min(br.a[1], br.b[1]) - reach + HALF) / CELL)), j1 = Math.min(MAP_RES, Math.ceil((Math.max(br.a[1], br.b[1]) + reach + HALF) / CELL));
  let clear = true;
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const x = -HALF + i * CELL, z = -HALF + j * CELL, k = j * N + i, { t, w } = F.at(x, z), h0 = heights[k];
    const { E, o, T, g } = ends[t < 0.5 ? 0 : 1], s = t < 0 ? -t * L : t > 1 ? (t - 1) * L : -Math.min(t, 1 - t) * L;   // s: out past that end along the road (under the deck: minus)
    if (s > flare + 4 || w > half + 14 || (held?.[k] && w > (s > 2 ? BRIDGE_HALF : half + (h0 > F.y(t) ? 1.5 : 2.5)))) continue;
    if (s < -under) {   // between the banks: only what would stand up into the deck is cut (never from under a section that rests on it: buildSupport)
      const top = F.y(t) - 0.12 - 0.28 * smoothstep(under, under + sec * 2, -s), off = Math.max(0, w - half - 1.5);
      if (h0 > top + off * 0.9) heights[k] = beside(x, z, top + off * 0.9, h0);
      continue;
    }
    // the bank: at the deck's height along its end, carried on at its grade into the road's own; as wide as the deck and a shoulder (the
    // grid's vertices are CELL apart: with none past the edge, a drop beside it would pull the bank down with it), then the road
    const core = core0 + (more + CELL * 0.7) * (1 - smoothstep(1.5, flare, s)), p = Math.max(0, s);
    const y = s <= 0 ? F.y(t) - 0.12 * smoothstep(0, sec, -s) : lerp(T + g * p, H0(E[0] + F.ux * o * p, E[1] + F.uz * o * p), smoothstep(0, 4, p)) - 0.01;
    const fade = (w <= core0 ? 1 - smoothstep(flare * 0.4, flare, s) : 1 - smoothstep(flare, flare + 4, s)) * (s > 0 ? free(x, z) : 1);
    const off = Math.max(0, w - core), deep = Math.max(0, y - h0);
    let h = h0;
    if (off === 0) h = y;
    else if (h0 < y) h = Math.max(h0, y - off * Math.max(s < 0 ? 1.3 : 0.7, deep / 6));   // the fill's sides: steeper over a drop, so it never runs down a gorge's wall
    else h = Math.min(h0, y + off * 0.9);                                                    // and the cutting's
    if (held?.[k]) h = Math.max(h, h0 - 0.35);   // (what stands by the end keeps its footing)
    heights[k] = beside(x, z, lerp(h0, h, fade), h0);
    if (w > BRIDGE_HALF && w < half && s < 1 && heights[k] > y + 0.6) clear = false;
  }
  for (const other of land.bridges) for (const id of other.piers) {   // (a pier of the next bridge along may have had its ground cut from under it)
    const b = boxes[id], x = (b.min[0] + b.max[0]) / 2, z = (b.min[2] + b.max[2]) / 2;
    if (!b.strut && F.at(x, z).w < half + 14) b.min[1] = Math.min(b.min[1], heightAt(x, z) - 0.6);
  }
  return clear;
}
