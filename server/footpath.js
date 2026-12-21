// A short way on foot over rough ground (the bots, server/bots.js: an engineer up onto a railway deck from under it):
// A* over a 1 m grid between two points and FOOT.margin m round them. A step costs the time it takes - level ground at a
// run, uphill as SLOPE slows a soldier, down to the slow climb of a cliff - and none goes where a soldier doesn't fit
// (a wall, or something sticking out over the slope he'd come up under), down a drop, up a deck's edge over `lip` m, or into
// deep water.
import { PLAYER, SLOPE, SWIM } from '../shared/constants.js';
import { WATER_LEVEL } from '../shared/map.js';
import { clamp } from '../fieldkit/core/math.js';

export const FOOT = { cell: 1, margin: 24, reach: 60, run: 6, step: 0.45, lip: 0.8, drop: 2.5 };
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
const tmp = [];

// the way from (x0, y0, z0) to (x1, z1) as [x, z] points a metre or so apart; null: none, or too far to look
export function footPath(map, x0, y0, z0, x1, z1) {
  const C = FOOT.cell, r = PLAYER.radius;
  if (Math.hypot(x1 - x0, z1 - z0) > FOOT.reach) return null;
  const ox = Math.min(x0, x1) - FOOT.margin, oz = Math.min(z0, z1) - FOOT.margin;
  const w = Math.ceil((Math.abs(x1 - x0) + 2 * FOOT.margin) / C) + 1, h = Math.ceil((Math.abs(z1 - z0) + 2 * FOOT.margin) / C) + 1;
  const cost = new Float64Array(w * h).fill(Infinity), y = new Float32Array(w * h), from = new Int32Array(w * h).fill(-1), done = new Uint8Array(w * h);
  const cellAt = (x, z) => Math.round((x - ox) / C) + Math.round((z - oz) / C) * w;
  const left = (i) => Math.hypot(ox + (i % w) * C - x1, oz + Math.floor(i / w) * C - z1) / FOOT.run;
  // the open cells: a binary heap of [time so far + the least it can still take, cell]
  const heap = [], less = (a, b) => heap[a][0] < heap[b][0], swap = (a, b) => { const t = heap[a]; heap[a] = heap[b]; heap[b] = t; };
  const push = (f, i) => { let k = heap.push([f, i]) - 1; while (k > 0 && less(k, (k - 1) >> 1)) { swap(k, (k - 1) >> 1); k = (k - 1) >> 1; } };
  const pop = () => {
    const top = heap[0], last = heap.pop();
    if (heap.length) {
      heap[0] = last;
      for (let k = 0; ;) { let m = k; for (const c of [2 * k + 1, 2 * k + 2]) if (c < heap.length && less(c, m)) m = c; if (m === k) break; swap(k, m); k = m; }
    }
    return top[1];
  };
  const fits = (x, g, z) => !map.queryBoxes(x - r, g + FOOT.step, z - r, x + r, g + PLAYER.height, z + r, tmp).length;
  const start = cellAt(x0, z0), goal = cellAt(x1, z1);
  cost[start] = 0; y[start] = y0; push(left(start), start);
  while (heap.length) {
    const i = pop();
    if (done[i]) continue;
    done[i] = 1;
    if (i === goal) break;
    const cx = i % w, cz = Math.floor(i / w);
    for (const [dx, dz] of DIRS) {
      const nx = cx + dx, nz = cz + dz, n = nx + nz * w;
      if (nx < 0 || nz < 0 || nx >= w || nz >= h || done[n]) continue;
      // in two halves: a notch between a bank and a deck's end, or a lip too high to jump onto, falls between two cells
      const run = Math.hypot(dx, dz) * C / 2;
      let g = y[i], c = cost[i], X = 0, Z = 0, ok = true;
      for (let k = 1; k <= 2 && ok; k++) {
        X = ox + (cx + dx * k / 2) * C; Z = oz + (cz + dz * k / 2) * C;
        const g1 = map.groundAt(X, Z, g + FOOT.step), up = g1 - g, t = clamp((up / run - SLOPE.start) / (SLOPE.steep - SLOPE.start), 0, 1);
        ok = up >= -FOOT.drop / 2 && g1 >= WATER_LEVEL - SWIM.depth && !(up > FOOT.lip && g1 > map.solidAt(X, Z) + 0.1);
        c += Math.hypot(run, up) / (FOOT.run + (SLOPE.slow - FOOT.run) * t);
        g = g1;
      }
      if (!ok || c >= cost[n] || !fits(X, g, Z)) continue;
      cost[n] = c; y[n] = g; from[n] = i; push(c + left(n), n);
    }
  }
  if (!done[goal]) return null;
  const pts = [[x1, z1]];
  for (let i = from[goal]; i >= 0 && i !== start; i = from[i]) pts.push([ox + (i % w) * C, oz + Math.floor(i / w) * C]);
  return pts.reverse();
}
