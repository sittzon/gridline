// Two houses joined together in the editor (edits.joins: [[uid, uid], ...]): the generator's own work (shared/gen/joined.js), done again each
// time the map is compiled, where the two stand by then. Joined they move as one; to turn one or to move it alone they're taken apart.
import { mulberry32 } from '../../fieldkit/core/math.js';
import { ROAD_HALF } from '../../shared/map.js';
import { joinTwo, JOIN } from '../../shared/gen/joined.js';
import { toLocalX, toLocalZ, toWorldX, toWorldZ } from '../../shared/frames.js';
import { ground } from './brush.js';
import { frameOf, quadsMeet, degOf } from './houses.js';

const SMALL = new Set(['fern', 'log', 'stump', 'rock_a', 'rock_b', 'rock_c']);
const HOME = { dx: 0, dz: 0, deg: 0 };

// everything a house is joined to, itself among them
export function joinedTo(joins, uid) {
  const all = new Set([uid]);
  for (let n = 0; n !== all.size;) { n = all.size; for (const [a, b] of joins ?? []) if (all.has(a) || all.has(b)) { all.add(a); all.add(b); } }
  return all;
}

// D: the map being compiled, its houses where they stand, its lists done; homes: uid -> its buildings; bury: what's taken away (dead, holding
// its id); own(box, uid): whose a new box is
export function placeJoins(D, joins, { homes, bury, dead, roadDist, pavedDist, refuse, named, own }) {
  const held = new Set([...D.props.filter((p) => p.support >= 0 && p.boxId >= 0).map((p) => p.support), ...D.lamps.filter((l) => l.boxId >= 0).map((l) => l.boxId), ...D.powerSpans.flatMap((s) => s.boxes || [])]);
  const whose = new Map(), used = new Set(), built = [];
  for (const [uid, list] of homes) for (const b of list) whose.set(b, uid);
  const quadOf = (F, x0, z0, x1, z1) => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]].map(([x, z]) => [toWorldX(F, x, z), toWorldZ(F, x, z)]), ONE = { ox: 0, oz: 0, c: 1, s: 0 };
  for (const [p, q] of joins) {
    const As = homes.get(p), Bs = homes.get(q), name = 'the two houses';
    if (!As || !Bs) refuse(`${name}: one of them is gone`);
    const F = As[0].fr === undefined ? ONE : D.frames[As[0].fr], Fb = Bs[0].fr === undefined ? ONE : D.frames[Bs[0].fr];
    const mids = [[F, As[0]], [Fb, Bs[0]]].map(([f, b]) => [toWorldX(f, (b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2), toWorldZ(f, (b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2)]), far = Math.hypot(mids[0][0] - mids[1][0], mids[0][1] - mids[1][1]) + 40;
    const close = D.boxes.filter((b) => !dead.has(b.id) && !bury.has(b.id) && Math.hypot((b.min[0] + b.max[0]) / 2 - mids[0][0], (b.min[2] + b.max[2]) / 2 - mids[0][1]) < far), n0 = D.boxes.length;
    const trees = new Set(D.trees.map((t) => t.boxId)), G = ground(D), at = (f) => (r, ya, yb) => {
      const quad = quadOf(f, ...r), x0 = Math.min(...quad.map((c) => c[0])), x1 = Math.max(...quad.map((c) => c[0])), z0 = Math.min(...quad.map((c) => c[1])), z1 = Math.max(...quad.map((c) => c[1]));
      return [...close, ...D.boxes.slice(n0)].filter((b) => !bury.has(b.id) && b.min[1] < yb && b.max[1] > ya && b.min[0] < x1 && b.max[0] > x0 && b.min[2] < z1 && b.max[2] > z0
        && quadsMeet(b.fr === undefined ? quadOf(ONE, b.min[0], b.min[2], b.max[0], b.max[2]) : quadOf(D.frames[b.fr], b.lmin[0], b.lmin[2], b.lmax[0], b.lmax[2]), quad));
    };
    let h = D.seed >>> 0; for (const c of `${p}|${q}`) h = Math.imul(h ^ c.charCodeAt(0), 0x01000193) >>> 0;
    const made = joinTwo(D, {
      R: mulberry32(h), held, used, built, at, heightAt: G.at, roadDist, pavedDist, named, kill: (id) => bury.add(id), soft: (b) => trees.has(b.id) || SMALL.has(b.prop),
      own: (box, b) => own(box, whose.get(b) ?? p),
      // the ground in the gap let down to the floor or brought up to it, where it isn't far off
      level: (f, r, y) => {
        const quad = quadOf(f, r[0] - D.cell, r[1] - D.cell, r[2] + D.cell, r[3] + D.cell), xs = quad.map((c) => c[0]), zs = quad.map((c) => c[1]), set = [];
        G.verts([Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)], (k, x, z) => {
          const lx = toLocalX(f, x, z), lz = toLocalZ(f, x, z); if (Math.max(r[0] - lx, lx - r[2], r[1] - lz, lz - r[3]) >= D.cell) return;
          const v = Math.min(y, Math.max(y - 0.3, D.heights[k])); if (Math.abs(v - D.heights[k]) > 0.01) set.push([k, v, x, z]);
        });
        if (set.some(([k, v, x, z]) => Math.abs(v - D.heights[k]) > 1 || (Math.abs(v - D.heights[k]) > 0.15 && roadDist(x, z) < ROAD_HALF + 0.5))) return 'the ground between them isn’t level';
        for (const [k, v] of set) D.heights[k] = v;
        return null;
      },
    }, As, Bs);
    if (typeof made === 'string') refuse(`${name}: ${made}`);
    whose.set(made, p);
    for (const k of ['trees', 'fences', 'posts']) D[k] = D[k].filter((e) => !(e.boxId >= 0 && bury.has(e.boxId)));
  }
}

// Where a house could be brought to stand beside another, their walls in line, the best first: poses. o, at: its shape and pose; to: the
// other's
export function beside(o, at, to, most = 16) {
  const a = at ?? HOME, F = frameOf(to.o, to.at ?? HOME), turn = (F.yaw - frameOf(o, a).yaw) * 180 / Math.PI, deg = (((Math.round(degOf(a) + turn - Math.round(turn / 90) * 90)) % 360) + 360) % 360;
  const local = (f, r) => { const p = [[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]].map(([x, z]) => { const X = toWorldX(f, x, z), Z = toWorldZ(f, x, z); return [toLocalX(F, X, Z), toLocalZ(F, X, Z)]; }), xs = p.map((q) => q[0]), zs = p.map((q) => q[1]); return [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)]; };
  const A = to.o.rects, grow = to.o.bounds, out = [], R = 26, mx = (f, r) => local(f, r);
  const [tx, tz] = (() => { const f = frameOf(o, { ...a, deg }), b = mx(f, o.bounds), x = (b[0] + b[2]) / 2 - (grow[0] + grow[2]) / 2, z = (b[1] + b[3]) / 2 - (grow[1] + grow[3]) / 2; return [-(F.c * x - F.s * z), -(F.s * x + F.c * z)]; })();   // (onto the other: from there out)
  for (let i = -R; i <= R; i++) for (let j = -R; j <= R; j++) {
    const pose = { dx: Math.round(a.dx + tx) + i, dz: Math.round(a.dz + tz) + j, deg }, f = frameOf(o, pose), b = mx(f, o.bounds);
    if (b[0] < grow[2] + 0.45 && b[2] > grow[0] - 0.45 && b[1] < grow[3] + 0.45 && b[3] > grow[1] - 0.45) continue;   // (their trim and steps clear of each other)
    let best = Infinity;
    for (const r of o.rects) { const q = mx(f, r); for (const s of A) for (const k of [0, 1]) {
      const g = Math.max(q[k] - s[k + 2], s[k] - q[k + 2]), m = 1 - k, face = Math.min(q[m + 2], s[m + 2]) - Math.max(q[m], s[m]);
      if (g < 0.5 || g > 3.5 || face < JOIN.least + 0.4) continue;
      best = Math.min(best, Math.abs(g - 1.4) + 0.25 * Math.abs((q[m] + q[m + 2] - s[m] - s[m + 2]) / 2));
    } }
    if (best < Infinity) out.push({ pose, score: best + 0.12 * Math.hypot(pose.dx - a.dx, pose.dz - a.dz) });
  }
  out.sort((p, q) => p.score - q.score);
  const some = [];   // (not the same place over and over)
  for (const c of out) { if (some.length >= most) break; if (some.every((s) => Math.hypot(s.dx - c.pose.dx, s.dz - c.pose.dz) > 1.9)) some.push(c.pose); }
  return some;
}
