// The houses in more detail (public/js/masonry.js, trim.js, every map's): torn walls where blocks are gone and only there,
// nothing drawn that a soldier could hide behind (a bullet passes through all of it), the same every time
import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
const root = fileURLToPath(new URL('..', import.meta.url)).replace(/\/$/, '');
registerHooks({ resolve: (s, c, next) => next(/^\/(fieldkit|shared)\//.test(s) ? pathToFileURL(root + s).href : s, c) });
const { OUT, HEAP, TORN, BRICK, fine, wallColour, wallsOf, tearsOf, tornSides, brokenOf, weedsOf } = await import('../public/js/masonry.js');
const { houseDetail } = await import('../public/js/houses.js');
const { readSavedMap } = await import('../server/library.js');
const { decodeMap } = await import('../shared/mapfile.js');
const { liveMap } = await import('../shared/map.js');
const log = console.log; console.log = () => {};
const opus = () => Object.assign(liveMap(decodeMap(readSavedMap('map:opus-crossing').bytes)), { level: 'map:opus-crossing' }), map = opus(); console.log = log;
const S = 20, all = () => new Uint8Array(map.boxes.length).fill(1);
const homes = map.buildings.filter((b) => wallsOf(map, b));
// a piece's box in its house's own frame: [min, max]
const inFrame = (b, x, z) => { const f = b.fr === undefined ? null : map.frames[b.fr]; return f ? [f.c * (x - f.ox) + f.s * (z - f.oz), f.c * (z - f.oz) - f.s * (x - f.ox)] : [x, z]; };
function reach(b, a, o = 0) {
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  for (let i = 0; i < 8; i++) {
    const u = i & 1 ? 0.5 : -0.5, v = i & 2 ? 0.5 : -0.5, w = i & 4 ? 0.5 : -0.5, k = (q) => a[o + q] * u + a[o + 4 + q] * v + a[o + 8 + q] * w + a[o + 12 + q], [x, z] = inFrame(b, k(0), k(2));
    [x, k(1), z].forEach((c, q) => { lo[q] = Math.min(lo[q], c); hi[q] = Math.max(hi[q], c); });
  }
  return [lo, hi];
}

test('each land its own colours, and no weeds where nothing grows', () => {
  const b = map.buildings.find((q) => !q.barn);
  for (const biome of ['countryside', 'alpineSummer', 'alpineWinter', 'islands', 'desert']) for (const h of map.buildings) for (const c of wallColour(h, true, biome)) assert.ok(c > 0 && c < 1, biome);
  const mud = wallColour({ ...b, tint: [0.74, 0.6, 0.44] }, true, 'desert'); assert.ok(mud[0] > mud[1] && mud[1] > mud[2], 'mud brick'); assert.notDeepEqual(wallColour(b, true, 'islands'), wallColour(b, true, 'alpineWinter'));
  assert.equal(weedsOf({ ...map, biome: 'desert' }).length, 0); assert.ok(weedsOf(map).length > 50);
});

test('every map has them, but where they are switched off', () => {
  assert.ok(fine(map)); assert.ok(fine({ level: 18 })); assert.ok(!fine(null)); assert.ok(!fine({ level: map.level, fine: false }));
  const b = map.buildings[0]; assert.deepEqual(wallColour(b, false).length, 3);
  for (const h of map.buildings) for (const c of wallColour(h, true)) assert.ok(c > 0 && c < 1, 'under 1: the torn sides ride over it');
});

test('a whole house is not torn, a ruin is; a block gone tears what it stood against, and back it mends', () => {
  const vis = all();
  for (const b of homes) {
    const W = wallsOf(map, b);
    if (b.cond === 2) { assert.ok(W.some((w) => tornSides(w, vis)), `ruin ${b.id}`); assert.ok(brokenOf(map, b, vis).length > 40 * S); }
    else { assert.ok(W.every((w) => !tornSides(w, vis)), `house ${b.id}`); assert.equal(brokenOf(map, b, vis), null); }
  }
  let torn = 0;
  for (const b of homes) for (const w of wallsOf(map, b)) {
    const was = wallsOf(map, b).map((q) => tornSides(q, vis)); vis[w.id] = 0;
    wallsOf(map, b).forEach((q, i) => { const now = tornSides(q, vis); assert.ok(now < BRICK); if (now !== was[i]) { torn++; assert.ok(tearsOf(map, w.id).includes(q), 'looked at again when it goes'); } });
    vis[w.id] = 1;
  }
  assert.ok(torn > 3000, `${torn}`); assert.deepEqual(tearsOf(map, 1e9), []);
});

test('what is left standing out or lying about hides nobody, wherever a house is hit', () => {
  let r = 7; const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647; let n = 0, most = 0;
  for (const b of homes) for (const share of [0, 0.15, 0.5, 0.9]) {
    const vis = all(), W = wallsOf(map, b); for (const w of W) if (rnd() < share) vis[w.id] = 0;
    const data = brokenOf(map, b, vis); if (!data) continue;
    const up = W.filter((w) => vis[w.id]), f = b.fr === undefined ? null : map.frames[b.fr], g = (x, z) => (f ? map.heightAt(f.ox + f.c * x - f.s * z, f.oz + f.s * x + f.c * z) : map.heightAt(x, z));
    most = Math.max(most, data.length / S);
    for (let o = 0; o < data.length; o += S, n++) {
      assert.ok(data.subarray(o, o + S).every(Number.isFinite));
      const [lo, hi] = reach(b, data, o);
      const near = up.some((w) => [0, 1, 2].every((k) => lo[k] > w.lo[k] - OUT - 0.02 && hi[k] < w.hi[k] + OUT + 0.02));
      const x = (lo[0] + hi[0]) / 2, z = (lo[2] + hi[2]) / 2, floor = Math.max(g(x, z), g(lo[0], lo[2]), g(hi[0], hi[2]), x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1 ? b.y0 + 0.05 : -1e9);
      assert.ok(near || hi[1] < floor + HEAP + 0.05, `house ${b.id}: ${(hi[1] - floor).toFixed(2)} m up at ${x.toFixed(1)}, ${z.toFixed(1)}`);
    }
  }
  assert.ok(n > 20000 && most < 3000, `${n} pieces, ${most} at most a house`);
});

test('rubble waits until what fell is down', () => {
  const b = map.buildings[0], vis = all(), W = wallsOf(map, b).filter((w) => !w.inner).slice(3, 9); for (const w of W) vis[w.id] = 0;
  const gone = new Set(W.map((w) => w.id)), a = brokenOf(map, b, vis, (id) => gone.has(id)), z = brokenOf(map, b, vis);
  assert.ok(z.length > a.length + 10 * S, `${a.length / S} and then ${z.length / S}`);
  assert.deepEqual(brokenOf(map, b, vis), z);
});

test('the trim keeps close to the walls where soldiers stand, and hangs off blocks there are', () => {
  const D = houseDetail(map), again = houseDetail(opus());
  assert.equal(D.length, again.length); assert.ok(D.every((d, i) => d.a.every((v, k) => v === again[i].a[k])));
  let seen = 0;
  for (const d of D) {
    assert.ok(d.a.every(Number.isFinite)); assert.ok(d.deps.length && d.deps.every((id) => map.boxes[id]));
    const b = map.buildings[map.boxes[d.deps[0]].building]; if (!b || b.barn || (b.shop !== undefined && (d.a[19] | 0) !== 36)) continue;   // (a shop's awning was there before)
    const [lo, hi] = reach(b, d.a), out = Math.max(b.x0 - lo[0], hi[0] - b.x1, b.z0 - lo[2], hi[2] - b.z1);
    if (hi[1] < b.y0 + 0.45 || lo[1] > b.y0 + 1.85) continue;   // (up to a door's canopy, there before)
    seen++; assert.ok(out < OUT + 0.03, `house ${b.id}: ${out.toFixed(2)} m out, ${(lo[1] - b.y0).toFixed(2)}-${(hi[1] - b.y0).toFixed(2)} up`);
  }
  assert.ok(seen > 2000, `${seen}`);
});

test('the houses as they were, where they are not wanted', () => {
  const m = opus(); m.fine = false; const old = houseDetail(m).length, now = houseDetail(map).length;
  assert.ok(now > old * 1.5 && now < 32000, `${old} pieces, ${now}`);
  assert.ok(houseDetail(m).every((d) => (d.a[19] | 0) !== 36));
});

test('weeds: low, outside, never in a doorway', () => {
  const W = weedsOf(map); assert.ok(W.length > 400 && W.length < 2000, `${W.length}`); assert.deepEqual(weedsOf(map), W);
  for (const p of W) {
    assert.ok(p.dress && p.t === 'fern' && p.s < 0.6);
    for (const b of map.buildings) { const [x, z] = inFrame(b, p.x, p.z); assert.ok(!(x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1), `in house ${b.id}`); }
    for (const d of map.doors) { const b = map.buildings[d.building], [x, z] = inFrame(b, p.x, p.z), [u, v] = d.axis === 'x' ? [x, z] : [z, x]; assert.ok(!(u > d.a0 - 0.3 && u < d.a1 + 0.3 && Math.abs(v - d.c) < 0.7), `in the doorway of ${b.id}`); }
  }
});

test("what lies against a house's wall blocks: every pair of them compared, by the plain rule", () => {
  const EPS = 0.02, near = (a, b) => Math.abs(a - b) < EPS; let n = 0;
  for (const b of homes) {
    const W = wallsOf(map, b), box = (id) => { const w = map.boxes[id]; return { id, lo: w.lmin ?? w.min, hi: w.lmax ?? w.max }; };
    const all = [...W, ...(b.roofIds || []).map(box).filter((r) => !map.boxes[r.id].ghost && !map.boxes[r.id].chimney)];
    for (const w of W) {
      const want = [[], [], [], []], u = w.x, over = (q, k) => [Math.max(w.lo[k], q.lo[k]), Math.min(w.hi[k], q.hi[k])];
      for (const q of all) {
        if (q === w) continue;
        const [v0, v1] = over(q, 2 - u), [y0, y1] = over(q, 1), [u0, u1] = over(q, u); if (v1 - v0 < EPS) continue;
        if (y1 - y0 > EPS) { if (near(q.hi[u], w.lo[u])) want[0].push({ id: q.id, a: y0, z: y1 }); else if (near(q.lo[u], w.hi[u])) want[1].push({ id: q.id, a: y0, z: y1 }); }
        else if (u1 - u0 > EPS) { if (near(q.hi[1], w.lo[1])) want[2].push({ id: q.id, a: u0, z: u1 }); else if (near(q.lo[1], w.hi[1])) want[3].push({ id: q.id, a: u0, z: u1 }); }
      }
      assert.deepEqual(w.next, want, `house ${b.id}, block ${w.id}`); n += want.flat().length;
    }
  }
  assert.ok(n > 5000, `${n} neighbours`);
});

test("a roof's own colour is known to both of Windows' box shaders: the first picture's simple one and the full one", async () => {
  const { BOX_FS } = await import('../public/js/shaders.js'), at = BOX_FS.indexOf('#ifdef B_LITE'), lite = BOX_FS.slice(at, BOX_FS.indexOf('#else', at)), full = BOX_FS.slice(BOX_FS.indexOf('#else', at));
  for (const [name, src] of [['simple', lite], ['full', full]]) assert.match(src, /vInfo > 9\.5[^;]*vColor\.rgb/, `the ${name} one: every roof the same red`);   // (they turned grey 40 s in)
});
