// What stands loose on a generated map stands where somebody would have put it: no fence, foxhole, tank trap or wire
// in the middle of a wood, nothing in the road, nothing hanging over the ground or sunk into it (SEEDED in mapgen.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMap } from '../shared/mapgen.js';
import { bagWallPoint, KIND, ROAD_HALF } from '../shared/map.js';
import { mat4 } from '../fieldkit/core/math.js';
import { registerHooks } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
const root = fileURLToPath(new URL('..', import.meta.url)).replace(/\/$/, '');
registerHooks({ resolve: (s, c, next) => next(/^\/(fieldkit|shared)\//.test(s) ? pathToFileURL(root + s).href : s, c) });   // (the browser's absolute imports)
globalThis.window ??= globalThis;
const { Renderer } = await import('../public/js/renderer.js');

const near = (m, x, z) => { let b = 99; for (const r of m.roads) for (let i = 1; i < r.pts.length; i++) { const [ax, az] = r.pts[i - 1], [bx, bz] = r.pts[i], dx = bx - ax, dz = bz - az, u = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1))); b = Math.min(b, Math.hypot(x - ax - dx * u, z - az - dz * u)); } return b; };
// the eighths of the way round with a tree within 12 m
const treesRound = (m, x, z) => { const on = new Set(); for (const t of m.trees) if (Math.hypot(t.x - x, t.z - z) < 12) on.add(Math.floor((Math.atan2(t.z - z, t.x - x) + Math.PI) / (Math.PI / 4) % 8)); return on.size; };

for (const key of [18, 42, 20, 3, 'coast-base']) test(`placing: loose things on map ${key} stand where they would`, () => {
  const m = createMap(key), of = (t) => m.props.filter((p) => p.t === t && !(p.support >= 0)), at = (p) => `${key}: ${p.t ?? 'sandbags'} at (${p.x.toFixed(0)}, ${p.z.toFixed(0)})`;
  const walls = m.bagWalls.map((w) => { const [x, z] = bagWallPoint(w, w.L / 2, 0); return { x, z, w }; });
  assert.ok(of('fence').length > 5 && of('wire').length > 5 && walls.length > 12, 'there still are some');
  for (const p of of('fence')) { assert.ok(near(m, p.x, p.z) > ROAD_HALF + 0.8, `${at(p)} clear of the road`); assert.ok(treesRound(m, p.x, p.z) < 7, `${at(p)} not in a wood`); }
  for (const p of of('wire')) assert.ok(treesRound(m, p.x, p.z) < 6, `${at(p)} not in a wood`);
  const deep = [...walls, ...of('hedgehog').filter((p) => near(m, p.x, p.z) > 9)].filter((p) => treesRound(m, p.x, p.z) > 6);
  assert.ok(deep.length <= 1, `in a wood: ${deep.map(at)}`);
  for (const { x, z, w } of walls) for (const u of [0, 0.5, 1]) { const q = bagWallPoint(w, u * w.L, 0); assert.ok(w.y - m.heightAt(q[0], q[1]) < 0.35, `${at({ x, z })} on the ground`); }
  for (const p of [...of('barrel'), ...of('container')]) assert.ok(Math.abs(p.y - m.heightAt(p.x, p.z)) < 0.6, `${at(p)} on the ground`);
  for (const b of m.boxes) if (b.kind === KIND.CRATE && b.building === -1 && b.fr === undefined) {
    const x = (b.min[0] + b.max[0]) / 2, z = (b.min[2] + b.max[2]) / 2;
    if (m.buildings.some((q) => Math.hypot((q.x0 + q.x1) / 2 - x, (q.z0 + q.z1) / 2 - z) < 14) || m.boxes.some((q) => q !== b && q.kind === KIND.CRATE && Math.abs(q.max[1] - b.min[1]) < 0.05 && x > q.min[0] && x < q.max[0] && z > q.min[2] && z < q.max[2])) continue;   // (in a house, or on another)
    assert.ok(b.min[1] - m.heightAt(x, z) < 0.5, `${key}: a crate at (${x.toFixed(0)}, ${z.toFixed(0)}) on the ground`);
  }
});

test('placing: a fence and a coil of wire are drawn along the slope, their posts upright', () => {
  const R = Object.create(Renderer.prototype), m = mat4.create(), end = (x, z) => m[1] * x + m[9] * z + m[13];
  R.map = { heightAt: (x, z) => 0.3 * x + 0.1 * z };
  R.propMatrix({ t: 'fence', x: 10, y: 3, z: 0, yaw: Math.PI / 2, s: 1 }, m);   // (its length along its own z: here the world's x)
  assert.ok(Math.abs(end(0, 1.5) - 3.45) < 1e-6 && Math.abs(end(0, -1.5) - 2.55) < 1e-6);
  assert.deepEqual([m[4], m[5], m[6]].map((v) => Math.round(v * 1e6) / 1e6), [0, 1, 0], 'upright');
  R.propMatrix({ t: 'wire', x: 10, y: 3, z: 0, yaw: 0, s: 1 }, m);
  assert.ok(Math.abs(end(1.9, 0) - 3.57) < 1e-6);
  R.propMatrix({ t: 'barrel', x: 10, y: 3, z: 0, yaw: 0, s: 1 }, m);
  assert.equal(end(1, 0), 3, 'a barrel stands level');
});
