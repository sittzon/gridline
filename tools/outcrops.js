#!/usr/bin/env node
// Finds where a saved map's outcrops can stand (shared/outcrops.js OUTCROPS): node tools/outcrops.js <map:slug> <x,z,size[,seed]> ...
// For each wish it looks at every place within REACH of (x, z), along the slope with its face downhill, and prints the one that
// fits best as a line for the list: its blocks clear of trunks, what's built, roads, water, flags, HQs and vehicles' places,
// and on as few bushes as can be. Without wishes it checks the list as it is.
import { readSavedMap } from '../server/library.js';
import { decodeMap } from '../shared/mapfile.js';
import { liveMap, KIND } from '../shared/map.js';
import { OUTCROPS, TURN_COUNT, turnOf, blocksOn } from '../shared/outcrops.js';

const REACH = 9, CLEAR = { trunk: 0.7, box: 1.6, road: 4.2, flag: 17, hq: 38, spawn: 7, wire: 1.5, dry: 0.6 };
const [key, ...wishes] = process.argv.slice(2), saved = readSavedMap(key), data = decodeMap(saved.bytes);
const map = liveMap(data), solid = map.boxes.filter((b) => b.outcrop === undefined && b.kind !== KIND.TRUNK);
const reach = (b, x, z) => { const dx = x - b.x, dz = z - b.z, u = Math.max(0, Math.abs(b.c * dx + b.s * dz) - b.hx), v = Math.max(0, Math.abs(b.c * dz - b.s * dx) - b.hz); return Math.hypot(u, v); };   // (from a block's edge)

// what stands near a place, once a wish (every box on the map at every place tried took a second a wish)
let near = null;
const around = (x, z) => {
  const R = 16 + REACH, by = (l, at) => l.filter((q) => { const [a, b, r = 0] = at(q); return Math.hypot(a - x, b - z) < R + r; }), p = (q) => [q.x, q.z];
  near = { trees: by(map.trees, p), bushes: by(map.bushes, p), wires: by(map.wires || [], p), solid: by(solid, (q) => [(q.min[0] + q.max[0]) / 2, (q.min[2] + q.max[2]) / 2, Math.hypot(q.max[0] - q.min[0], q.max[2] - q.min[2]) / 2]) };
};

// why it can't stand there, or null; soft: how many bushes it stands on
function fault(o, count = {}) {
  const B = blocksOn(o, map.heightAt); count.bushes = 0;
  for (const t of near.trees) for (const b of B) if (reach(b, t.x, t.z) < CLEAR.trunk) return 'a trunk';
  for (const q of near.solid) {
    const cx = (q.min[0] + q.max[0]) / 2, cz = (q.min[2] + q.max[2]) / 2, hx = (q.max[0] - q.min[0]) / 2, hz = (q.max[2] - q.min[2]) / 2;
    if (Math.hypot(cx - o.x, cz - o.z) > 14 + hx + hz) continue;
    for (const b of B) { const nx = Math.max(-hx, Math.min(hx, b.x - cx)) + cx, nz = Math.max(-hz, Math.min(hz, b.z - cz)) + cz; if (reach(b, nx, nz) < CLEAR.box) return `something built (box ${q.id}, kind ${q.kind})`; }
  }
  for (const b of B) {
    if (map.roadDist(b.x, b.z) < CLEAR.road + Math.max(b.hx, b.hz)) return 'a road';
    if (map.heightAt(b.x, b.z) < CLEAR.dry) return 'water';
    if (Math.max(Math.abs(b.x), Math.abs(b.z)) > map.playBound - 6) return 'the edge';
    for (const f of map.flags) if (reach(b, f.x, f.z) < CLEAR.flag) return 'a flag';
    for (const h of map.hqs) if (reach(b, h.x, h.z) < CLEAR.hq) return 'an HQ';
    for (const v of map.vehicleSpawns) if (reach(b, v.x, v.z) < CLEAR.spawn) return 'a vehicle';
    for (const w of near.wires) if (reach(b, w.x, w.z) < CLEAR.wire) return 'wire';
  }
  for (const b of near.bushes) if (B.some((q) => reach(q, b.x, b.z) < 0.1)) count.bushes++;
  return null;
}
if (!wishes.length) {
  for (const o of OUTCROPS[key] || []) { around(o.x, o.z); const n = {}, f = fault(o, n); console.log(f ? `FAULT ${f}` : 'ok', JSON.stringify(o), `${n.bushes} bushes, ${blocksOn(o, map.heightAt).length} blocks`); }
}
for (const w of wishes) {
  const [x0, z0, size, seed = '1'] = w.split(','); let best = null; const why = {}; around(+x0, +z0);
  for (let dz = -REACH; dz <= REACH; dz += 1) for (let dx = -REACH; dx <= REACH; dx += 1) {
    const x = +x0 + dx, z = +z0 + dz, e = 4, gx = map.heightAt(x + e, z) - map.heightAt(x - e, z), gz = map.heightAt(x, z + e) - map.heightAt(x, z - e), g = Math.hypot(gx, gz) || 1e-6;
    // the face (+v: (-s, c)) turned downhill, as near as the turns come, and a little either side
    const ways = [...Array(TURN_COUNT).keys()].map((t) => { const [c, s] = turnOf(t); return [t, (s * gx - c * gz) / g]; }).sort((a, b) => b[1] - a[1]).slice(0, 7);
    for (const [turn, k] of ways) {
      const o = { x, z, turn, size, seed: +seed }, n = {}, f = fault(o, n);
      if (f) { why[f] = (why[f] || 0) + 1; continue; }
      const s = k * 2 - n.bushes * 0.5 - Math.hypot(dx, dz) * 0.08;
      if (!best || s > best.s) best = { s, o, n: n.bushes, slope: g / 8 };
    }
  }
  console.log(best ? `    { x: ${best.o.x}, z: ${best.o.z}, turn: ${best.o.turn}, size: '${size}', seed: ${seed} },   // ${best.n} bushes, slope ${best.slope.toFixed(2)}` : `    // ${w}: no room (${JSON.stringify(why)})`);
}
