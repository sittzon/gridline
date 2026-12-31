// The outcrops (shared/outcrops.js, public/js/crags.js; a trial on Opus Crossing): solid the same for the server and every browser, standing
// clear of everything else, drawn where they stop a shot, with nothing drawn round them that a soldier could hide behind
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readSavedMap } from '../server/library.js';
import { decodeMap, encodeMap } from '../shared/mapfile.js';
import { liveMap, KIND } from '../shared/map.js';
import { OUTCROPS, SIZES, TURN_COUNT, outcropsOn, turnOf } from '../shared/outcrops.js';
import { LEVELS, LOW, STRIDE, cragField, cragMesh, onRock, plantsOf, screeOf } from '../public/js/crags.js';
import { pastRock } from '../server/bots.js';
const log = console.log; console.log = () => {};
const bytes = readSavedMap('map:opus-crossing').bytes, map = liveMap(decodeMap(bytes)); console.log = log;
const rnd = (() => { let a = 7; return () => { a = (Math.imul(a, 1103515245) + 12345) >>> 0; return a / 4294967296; }; })();
const reach = (b, x, z) => { const dx = x - b.x, dz = z - b.z; return Math.hypot(Math.max(0, Math.abs(b.c * dx + b.s * dz) - b.hx), Math.max(0, Math.abs(b.c * dz - b.s * dx) - b.hz)); };
const near = map.outcrops.map((o) => cragMesh(o, map.heightAt, LEVELS[0].cell)), floats = (m) => new Float32Array(m.v.buffer);

test('they stand on the map named alone, as many on each side', () => {
  assert.equal(map.outcrops.length, 14);
  assert.equal(map.outcrops.filter((o) => o.x < 0).length, 7);
  for (const l of [18, 1337, '42@desert', 'map:coast', 'map:opus-crossing~ab12']) assert.equal(outcropsOn(l, () => 0).length, 0, String(l));
  assert.equal(new Set(OUTCROPS['map:opus-crossing'].map((o) => o.seed)).size, 14, 'each its own shape');
});

test('the same on every engine: nothing in them that engines round differently', () => {
  const src = readFileSync(new URL('../shared/outcrops.js', import.meta.url), 'utf8');
  assert.ok(!/Math\.(sin|cos|tan|atan2?|hypot|exp|pow|log)|\*\*|^import/m.test(src));
  for (let t = 0; t < TURN_COUNT; t++) { const [c, s] = turnOf(t), a = Math.atan2(s, c), d = (a - t / TURN_COUNT * Math.PI * 2 + Math.PI * 3) % (Math.PI * 2) - Math.PI; assert.ok(Math.abs(c * c + s * s - 1) < 1e-15 && Math.abs(d) < 0.05, `turn ${t}`); }
});

test('solid: a box a block, turned as it is, after the map\'s own; the map\'s file is as it was', () => {
  const back = decodeMap(bytes), own = back.boxes.length, was = back.frames.length, m = liveMap(back), rock = m.boxes.filter((b) => b.outcrop !== undefined);
  assert.equal(rock.length, m.outcrops.reduce((n, o) => n + o.blocks.length, 0));
  assert.ok(rock.every((b) => b.id >= own && b.kind === KIND.LANDMARK && !b.destructible && b.ghost && m.frames[b.fr]), 'each with a frame the live map has');
  assert.equal(back.boxes.length, own); assert.equal(back.frames.length, was);
  assert.deepEqual(Buffer.from(encodeMap(back)), Buffer.from(encodeMap(decodeMap(bytes))));
  for (const o of m.outcrops) for (const b of o.blocks) {   // (a shot straight down on each block's middle)
    const r = m.raycast(b.x, b.y1 + 20, b.z, 0, -1, 0, 60); assert.ok(r.kind === 'box' && r.box.outcrop !== undefined && b.y1 + 20 - r.t >= b.y1 - 1e-6);
  }
});

test('clear of trunks, buildings, roads, flags, HQs and vehicles, inside the combat area', () => {
  for (const o of map.outcrops) for (const b of o.blocks) {
    const at = `${o.size} ${o.seed}`;
    for (const t of map.trees) assert.ok(reach(b, t.x, t.z) > 0.6, `${at}: a trunk`);
    for (const f of map.flags) assert.ok(reach(b, f.x, f.z) > 15, `${at}: a flag`);
    for (const h of map.hqs) assert.ok(reach(b, h.x, h.z) > 35, `${at}: an HQ`);
    for (const v of map.vehicleSpawns) assert.ok(reach(b, v.x, v.z) > 6, `${at}: a vehicle`);
    assert.ok(map.roadDist(b.x, b.z) > 4 + Math.max(b.hx, b.hz), `${at}: a road`);
    assert.ok(Math.max(Math.abs(b.x), Math.abs(b.z)) < map.playBound - 5 && map.heightAt(b.x, b.z) > 0.5, `${at}: dry, inside`);
    for (const q of map.queryBoxes(b.x - b.hx - 1, b.y0, b.z - b.hz - 1, b.x + b.hx + 1, b.y1 + 2, b.z + b.hz + 1, [])) assert.ok(q.outcrop !== undefined || q.kind === KIND.TRUNK, `${at}: something built (${q.kind})`);
  }
});

// a ray against a mesh: how far, or Infinity
function hits(m, F, o, d) {
  let best = Infinity;
  for (let i = 0; i < m.idx.length; i += 3) {
    const a = m.idx[i] * STRIDE, b = m.idx[i + 1] * STRIDE, c = m.idx[i + 2] * STRIDE, ax = F[a], ay = F[a + 1], az = F[a + 2], e1 = F[b] - ax, e2 = F[b + 1] - ay, e3 = F[b + 2] - az, f1 = F[c] - ax, f2 = F[c + 1] - ay, f3 = F[c + 2] - az;
    const px = d[1] * f3 - d[2] * f2, py = d[2] * f1 - d[0] * f3, pz = d[0] * f2 - d[1] * f1, det = e1 * px + e2 * py + e3 * pz; if (det < 1e-9) continue;   // (its front alone: so the way its triangles are wound is tried too)
    const tx = o[0] - ax, ty = o[1] - ay, tz = o[2] - az, u = (tx * px + ty * py + tz * pz) / det; if (u < 0 || u > 1) continue;
    const qx = ty * e3 - tz * e2, qy = tz * e1 - tx * e3, qz = tx * e2 - ty * e1, v = (d[0] * qx + d[1] * qy + d[2] * qz) / det; if (v < 0 || u + v > 1) continue;
    const t = (f1 * qx + f2 * qy + f3 * qz) / det; if (t > 0 && t < best) best = t;
  }
  return best;
}
test('what is drawn is what stops a shot: rays from all round, at a soldier\'s heights', () => {
  let n = 0, open = 0, shut = 0; const off = [];
  map.outcrops.forEach((o, k) => {
    const F = floats(near[k]), ids = new Set(map.boxes.filter((b) => b.outcrop === k).map((b) => b.id));
    for (let i = 0; i < 90; i++) {
      const a = rnd() * 6.283, D = o.r + 4 + rnd() * 10, x = o.x + Math.cos(a) * D, z = o.z + Math.sin(a) * D, y = map.heightAt(x, z) + 0.4 + rnd() * 1.3, b = o.blocks[Math.floor(rnd() * o.blocks.length)], g = map.heightAt(b.x, b.z);
      const to = [b.x + (rnd() - 0.5) * 2 * b.hx, g + rnd() * (b.y1 - g) * 1.1, b.z + (rnd() - 0.5) * 2 * b.hz], l = Math.hypot(to[0] - x, to[1] - y, to[2] - z), d = [(to[0] - x) / l, (to[1] - y) / l, (to[2] - z) / l];
      const r = map.raycast(x, y, z, ...d, l + 8), seen = hits(near[k], F, [x, y, z], d);
      const solid = r.kind === 'box' && ids.has(r.box.id) ? r.t : Infinity; if (r.kind !== 'none' && solid === Infinity && seen > r.t - 0.3) continue;   // (the hillside, or a trunk, before it)
      if (solid === Infinity && seen === Infinity) continue;
      n++; if (seen === Infinity) open++; else if (solid === Infinity) shut++; else off.push(Math.abs(seen - solid) * Math.abs(d[0] * r.n[0] + d[1] * r.n[1] + d[2] * r.n[2]));   // (square to the face: along a ray that grazes it a few cm are half a metre)
    }
  });
  off.sort((a, b) => a - b); const q = (p) => off[Math.floor(off.length * p)];
  if (process.env.FIGURES) console.log({ n, open, shut, median: q(0.5), p90: q(0.9), p97: q(0.97) });
  assert.ok(n > 700); assert.ok(q(0.5) < 0.1 && q(0.9) < 0.35, `off by ${q(0.5).toFixed(2)} m, a tenth over ${q(0.9).toFixed(2)}`);
  assert.ok(open / n < 0.03, `stopped by nothing seen: ${open} of ${n}`); assert.ok(shut / n < 0.03, `through rock that's seen: ${shut} of ${n}`);
});

test('each level lies along the blocks, the far ones too, and its normals point out', () => {
  for (const o of map.outcrops.slice(0, 5)) for (const L of LEVELS) {
    const f = cragField(o), m = cragMesh(o, map.heightAt, L.cell, f), F = floats(m), I = new Int8Array(m.v.buffer); let worst = 0, wrong = 0;
    for (let i = 0; i < m.v.length / 4 / STRIDE; i++) { const a = i * STRIDE, d = Math.abs(f.plain(F[a], F[a + 1], F[a + 2])); if (d > worst) worst = d; }
    for (let i = 0; i < m.idx.length; i += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => m.idx[i + k] * STRIDE), u = [0, 1, 2].map((k) => F[b + k] - F[a + k]), v = [0, 1, 2].map((k) => F[c + k] - F[a + k]), n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      if ([a, b, c].reduce((s, p) => s + n[0] * I[p * 4 + 12] + n[1] * I[p * 4 + 13] + n[2] * I[p * 4 + 14], 0) < 0) wrong++;
    }
    if (process.env.FIGURES) console.log(o.size, L.cell, 'worst', worst.toFixed(2), 'in', wrong, 'of', m.idx.length / 3);
    assert.ok(worst < 0.62, `${o.size} at ${L.cell}: ${worst.toFixed(2)} m off`); assert.ok(wrong / (m.idx.length / 3) < 0.05, `${wrong} triangles face in`);
  }
});

test('scree and ferns stay low: nothing to lie down behind but the rock', () => {
  for (const o of map.outcrops) {
    const s = screeOf(o, map.heightAt, ...turnOf(o.turn)), F = floats(s); let top = 0;
    for (let i = 0; i < F.length; i += STRIDE) top = Math.max(top, F[i + 1] - map.heightAt(F[i], F[i + 2]));
    assert.ok(top <= LOW + 0.02 && s.stones.length > 100, `${o.size} ${o.seed}: ${top.toFixed(2)} m`);
  }
  const P = plantsOf(map.outcrops, map.heightAt); assert.ok(P.length > 100 && P.length < 900 && P.every((p) => p.dress && p.s < 0.65), `${P.length} ferns`);
});

test('a bullet\'s hole lies on the rock as it\'s drawn', () => {
  let on = 0, all = 0;
  map.outcrops.forEach((o, k) => {
    const f = cragField(o), F = floats(near[k]);
    for (let i = 0; i < 12; i++) {
      const a = rnd() * 6.283, x = o.x + Math.cos(a) * (o.r + 6), z = o.z + Math.sin(a) * (o.r + 6), y = map.heightAt(x, z) + 1.5, dx = o.x - x, dy = o.y + 0.8 - y, dz = o.z - z, l = Math.hypot(dx, dy, dz), r = map.raycast(x, y, z, dx / l, dy / l, dz / l, 40);
      if (r.kind !== 'box' || r.box.outcrop !== k) continue;
      all++; const p = [x + dx / l * r.t, y + dy / l * r.t, z + dz / l * r.t], q = onRock(f, ...p, ...r.n); if (!q) continue;
      on++; assert.ok(Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]) < 0.75); let d = Infinity; for (let j = 0; j < F.length; j += STRIDE) d = Math.min(d, Math.hypot(F[j] - q[0], F[j + 1] - q[1], F[j + 2] - q[2])); assert.ok(d < 0.3, `${d.toFixed(2)} m from the mesh`);
    }
  });
  assert.ok(on / all > 0.85, `${on} of ${all}`);
});

test('bots go round: from anywhere to beyond a rock, each stretch clear of it', () => {
  for (const o of map.outcrops) for (let i = 0; i < 24; i++) {
    const a = (i / 24) * 6.283, D = o.r + 10; let x = o.x + Math.cos(a) * D, z = o.z + Math.sin(a) * D; const gx = o.x - Math.cos(a + 0.3) * D, gz = o.z - Math.sin(a + 0.3) * D; let steps = 0, least = Infinity;
    while (Math.hypot(gx - x, gz - z) > 0.5 && steps++ < 400) { const p = pastRock({ outcrops: [o] }, x, z, gx, gz, 0.9) || [gx, gz], l = Math.hypot(p[0] - x, p[1] - z); x += (p[0] - x) / l * Math.min(0.4, l); z += (p[1] - z) / l * Math.min(0.4, l); for (const b of o.blocks) if (!b.loose) least = Math.min(least, reach(b, x, z)); }
    assert.ok(steps < 200, `${o.size} ${o.seed}: got there`); assert.ok(least > 0.3, `${o.size} ${o.seed}: ${least.toFixed(2)} m from it`);
  }
  { const o = map.outcrops[0]; assert.equal(pastRock({ outcrops: [o] }, o.x + 20, o.z, o.x, o.z, 0.9), null, 'to the rock itself: straight there'); }
  assert.equal(pastRock({}, 0, 0, 10, 0, 1), null);
});
test('sizes', () => { for (const k in SIZES) assert.ok(map.outcrops.some((o) => o.size === k)); });
