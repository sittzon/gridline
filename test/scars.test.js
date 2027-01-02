// The battle's damage adding up (shared/scars.js, public/js/scars.js): the same for everyone whenever they joined, and nothing that lies
// about high enough to hide anybody
import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
const root = fileURLToPath(new URL('..', import.meta.url)).replace(/\/$/, '');
registerHooks({ resolve: (s, c, next) => next(/^\/(fieldkit|shared)\//.test(s) ? pathToFileURL(root + s).href : s, c) });
const { churnAt } = await import('../shared/scars.js');
const { grassCover } = await import('../shared/grass.js');
const { HIGH, TORN_MOST, BATTER, ChurnField, tornBy, craterBits, stumpBits, batterWalls } = await import('../public/js/scars.js');
const { wallsOf, brokenOf, TORN, HEAP } = await import('../public/js/masonry.js');
const { readSavedMap } = await import('../server/library.js');
const { decodeMap } = await import('../shared/mapfile.js');
const { liveMap, deformCrater } = await import('../shared/map.js');
const log = console.log; console.log = () => {};
const opus = () => Object.assign(liveMap(decodeMap(readSavedMap('map:opus-crossing').bytes)), { level: 'map:opus-crossing' }); console.log = log;
const S = 20;
// the corners of each box in a list (narrowed along its z: BOX_VS)
function* corners(D) { for (let o = 0; o < D.length; o += S) for (let i = 0; i < 8; i++) { const w = i & 4 ? 0.5 : -0.5, k = w > 0 ? 1 - D[o + 3] : 1, u = (i & 1 ? 0.5 : -0.5) * k, v = (i & 2 ? 0.5 : -0.5) * k; yield [0, 1, 2].map((q) => D[o + q] * u + D[o + 4 + q] * v + D[o + 8 + q] * w + D[o + 12 + q]); } }
// a shelled stretch of the map: where it is, its craters
function shelled(map, n = 40) {
  let a = 7; const rnd = () => (a = (a * 16807) % 2147483647) / 2147483647;
  const t = map.trees[200], out = [];
  for (let i = 0; i < n; i++) { const c = [Math.round((t.x + (rnd() - 0.5) * 60) * 64) / 64, Math.round((t.z + (rnd() - 0.5) * 60) * 64) / 64, [2.5, 3.2, 4.2][i % 3], [0.45, 0.8, 0.9][i % 3]]; deformCrater(map, ...c); out.push(c); }
  return out;
}

test('one crater tears up its own ground, two close together what lies between them too', () => {
  assert.equal(churnAt([[0, 0, 3.2]], 5, 0), 0);
  assert.ok(churnAt([[0, 0, 3.2], [10, 0, 3.2]], 5, 0) > 0.6);
  assert.equal(churnAt([[0, 0, 3.2], [22, 0, 3.2]], 11, 0), 0);
});

test('the ground as it is drawn is what the bots go by, in whatever order the craters came', () => {
  const C = [[0, 0, 3.2], [9, 2, 2.5], [4, 9, 4.2], [-7, 5, 3.2]], lay = (list) => { const F = new ChurnField(400), got = new Map(); for (const c of list) { F.add(...c); F.lay((x, z, b) => got.set(`${x},${z}`, b)); } return got; };
  const a = lay(C), b = lay([...C].reverse());
  assert.ok(a.size > 10);
  for (const [k, v] of a) { const [x, z] = k.split(',').map(Number); assert.ok(Math.abs(v - churnAt(C, x, z)) < 0.06, `${k}: ${v}`); assert.ok(Math.abs(v - b.get(k)) < 0.06); }
});

test('no grass to hide in between craters', () => {
  const map = opus(); let n = 0;
  for (let x = -150; x < 150 && n < 5; x += 7) for (let z = -150; z < 150 && n < 5; z += 7) {
    if (grassCover(map, x, z) < 0.5) continue; n++;
    map.craters.push([x - 5, z, 3.2, 0.8], [x + 5, z, 3.2, 0.8]); assert.ok(grassCover(map, x, z) < 0.15, `${x}, ${z}`); map.craters.length = 0;
  }
  assert.equal(n, 5);
});

test('what shells throw about lies low, on the ground, the same each time; a later crater takes what lay in it', () => {
  const map = opus(), C = shelled(map); let n = 0;
  C.forEach((c, i) => {
    const D = craterBits(map, C, i); if (!D) return; n += D.length / S;
    assert.deepEqual(craterBits(map, C, i), D);
    let q = 0; for (const [x, y, z] of corners(D)) { const o = Math.floor(q++ / 8) * S, up = y - Math.max(map.heightAt(x, z), map.heightAt(D[o + 12], D[o + 14])); assert.ok(up < HIGH, `${up} over the ground`); }
    for (let o = 0; o < D.length; o += S) { { const up = D[o + 13] - map.heightAt(D[o + 12], D[o + 14]); assert.ok(up < HIGH && up > -0.01, `${up}`); } for (const d of C.slice(i + 1)) assert.ok(Math.hypot(d[0] - D[o + 12], d[1] - D[o + 14]) > d[2] - 0.01, 'in a later crater'); }
  });
  assert.ok(n > 300 && n < 40 * 120, `${n} pieces`);
  for (const t of map.trees.slice(0, 80)) { const D = stumpBits(map, t); let q = 0; if (D) for (const [x, y, z] of corners(D)) { const o = Math.floor(q++ / 8) * S, up = y - Math.max(map.heightAt(x, z), map.heightAt(D[o + 12], D[o + 14])); assert.ok(up < HIGH + 0.02, `a stump's ${up}`); } }
});

test('crowns are shot thin, never bare', () => {
  const t = { x: 0, z: 0, r: 3 };
  assert.ok(tornBy(t, 2, 0, 3.2) > 0.25 && tornBy(t, 2, 0, 3.2) < TORN_MOST); assert.equal(tornBy(t, 20, 0, 3.2), 0);
  assert.ok(TORN_MOST < 0.7, 'past that the trunk goes too (TREE_VS)');
});

test('walls round a hole are battered, and only those; its roof and floors lie on what is left under them', () => {
  const map = opus(), vis = new Uint8Array(map.boxes.length).fill(1); let fell = 0;
  for (const b of map.buildings) {
    const W = wallsOf(map, b); if (!W) continue;
    assert.ok(!batterWalls(map, b, W, vis, [])); const id = W.find((w) => !w.inner).id; vis[id] = 0;
    const changed = batterWalls(map, b, W, vis, []); vis[id] = 1;
    assert.ok(changed && W.some((w) => w.bat > 0) && W.every((w) => !(w.bat > 3)));
    const g = W.byId.get(id); for (const w of W) if (w.bat) assert.ok([0, 1, 2].reduce((s, q) => s + ((w.lo[q] + w.hi[q] - g.lo[q] - g.hi[q]) / 2) ** 2, 0) < 20);
    assert.ok(batterWalls(map, b, W, vis, [])); assert.ok(W.every((w) => !w.bat));
    assert.equal((0.99 + TORN * (63 + BATTER * 3)) < 2 ** 12, true);
    const roof = (b.roofIds || []).filter((i) => !map.boxes[i].ghost && !map.boxes[i].chimney); if (b.cond === 2 || !roof.length) continue;
    for (const i of roof) vis[i] = 0; const D = brokenOf(map, b, vis); for (const i of roof) vis[i] = 1;
    if (!D) continue; fell++;
    const tops = [b.y0 + 0.05, ...(b.slabIds || []).map((i) => map.boxes[i].max[1])];
    for (let o = 0; o < D.length; o += S) if (D[o + 19] === 18 || D[o + 19] >= 36 && D[o + 19] < 37) assert.ok(tops.some((y) => D[o + 13] - y > -0.5 && D[o + 13] - y < HEAP + 0.05) || D[o + 13] - b.y0 < 1.2);
  }
  assert.ok(fell > 10);
});
