// The daylight in the houses (public/js/roomlight.js): what each room's openings let in, kept up with what stands and
// which doors are open, and the layout the shader reads it by (ROOM_GLSL in public/js/shaders.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
const root = fileURLToPath(new URL('..', import.meta.url)).replace(/\/$/, '');
registerHooks({ resolve: (s, c, next) => next(/^\/(fieldkit|shared)\//.test(s) ? pathToFileURL(root + s).href : s, c) });   // (the browser's absolute imports)
const { RoomLight, W, PER, FLOOR, STEP, half } = await import('../public/js/roomlight.js');
const { liveMap } = await import('../shared/map.js'), { generateMap } = await import('../shared/mapgen.js');
const { toWorldX, toWorldZ } = await import('../shared/frames.js');

const map = liveMap(generateMap(1337)), turned = liveMap(generateMap(28));
const SUN = [0.3, 0.8, 0.52];
const un = (h) => { const e = (h >> 10) & 31, m = h & 1023, s = h & 0x8000 ? -1 : 1; return e ? s * 2 ** (e - 15) * (1 + m / 1024) : s * m * 2 ** -24; };
// daylight at a cell of a house: [amount, x, z, warm], floor f, height 0 low / 1 high
const cell = (R, h, f, lv, i, j) => { const o = ((h.v + (f * 2 + lv) * h.nz + j) * W + h.u + i) * 4; return [0, 1, 2, 3].map((k) => un(R.data[o + k])); };
const mean = (R, h, f = 0) => { let s = 0; for (let j = 0; j < h.nz; j++) for (let i = 0; i < h.nx; i++) s += cell(R, h, f, 1, i, j)[0]; return s / (h.nx * h.nz); };
const all = (R, alive, sun = SUN) => { for (let k = 0; k < 500 && (k < 40 || R.houses.some((h) => h.dirty)); k++) R.step(alive, sun, 4); };

test('half floats: what the light maps hold comes back to within a thousandth', () => {
  for (const v of [0, 1, -1, 0.5, 0.0123, -3.75, 38, 400, -396, 1.999]) assert.ok(Math.abs(un(half(v)) - v) <= Math.abs(v) / 1000 + 1e-4, `${v}: ${un(half(v))}`);
});

test('every house but the ruins has a light map of its own, inside the texture, none over another', () => {
  for (const m of [map, turned]) {
    const R = new RoomLight(m), used = new Uint8Array(W * R.h);
    assert.equal(R.houses.length, m.buildings.filter((b) => b.cond !== 2 && b.rooms?.length).length);
    used.fill(1, 0, R.houses.length * PER);
    for (const h of R.houses) {
      assert.ok(h.u + h.nx <= W && h.v + h.nz * h.floors * 2 <= R.h, 'inside the texture');
      for (let j = 0; j < h.nz * h.floors * 2; j++) for (let i = 0; i < h.nx; i++) { const o = (h.v + j) * W + h.u + i; assert.equal(used[o], 0, 'a texel used twice'); used[o] = 1; }
    }
  }
});

test('the index names the house at every point of its rooms, turned ones too, and none out in the open', () => {
  let fr = 0;
  for (const m of [map, turned]) {
    const R = new RoomLight(m);
    R.houses.forEach((h, k) => {
      if (h.fr) fr++;
      for (let a = 0.02; a < 1; a += 0.16) for (let b = 0.02; b < 1; b += 0.16) {
        const x = h.x0 + (h.x1 - h.x0) * a, z = h.z0 + (h.z1 - h.z0) * b;
        assert.equal(R.at(h.fr ? toWorldX(h.fr, x, z) : x, h.fr ? toWorldZ(h.fr, x, z) : z), k);
      }
    });
    for (const q of m.hqs) assert.equal(R.at(q.x, q.z), -1);
    assert.equal(R.at(-m.size, 0), -1);
  }
  assert.ok(fr > 0, 'some houses are turned');
});

test('light falls off from a window into the room, and comes from it', () => {
  const R = new RoomLight(map); all(R, map.alive);
  let seen = 0;
  for (const h of R.houses) {   // (each house with all but one of its windows shut)
    const o = h.holes.find((q) => q.f === 0 && q.ny === 0 && q.area > 0.3); if (!o || h.wall || Math.min(h.nx, h.nz) < 12) continue;
    h.holes = [o]; h.dirty = 1; R.bake(h, map.alive, null, true);
    const at = (d) => cell(R, h, 0, 1, Math.min(h.nx - 1, Math.max(0, Math.round((o.x - o.nx * d - h.x0) / (h.x1 - h.x0) * (h.nx - 1)))), Math.min(h.nz - 1, Math.max(0, Math.round((o.z - o.nz * d - h.z0) / (h.z1 - h.z0) * (h.nz - 1)))));
    const near = at(1), far = at(4);
    assert.ok(near[0] > far[0] * 4, `${near[0]} near, ${far[0]} far`);
    assert.ok(far[1] * o.nx + far[2] * o.nz > 0.95 * far[0], 'across the room it comes from the window');
    seen++;
  }
  assert.ok(seen > 5, 'rooms to look at');
});

test('a wall shot away, a roof gone and a door opened each let more in, by themselves; put back, it is as it was', () => {
  const R = new RoomLight(map), alive = map.alive.slice(); all(R, alive);
  const h = R.houses.find((q) => q.floors === 2 && R.doors.get(q.i)?.length && !q.wall), b = h.b, was = mean(R, h), up = mean(R, h, 1), data = R.data.slice();
  const walls = b.wallIds.filter((id) => { const q = map.boxes[id]; return !q.inner && (q.lmin || q.min)[1] < h.y + 2; }).slice(0, 6);
  for (const id of walls) alive[id] = 0;
  all(R, alive); assert.ok(mean(R, h) > was * 1.3, `walls down: ${was} -> ${mean(R, h)}`);
  for (const id of walls) alive[id] = 1;
  for (const id of b.roofIds) alive[id] = 0;
  all(R, alive); assert.ok(mean(R, h, 1) > up * 3, `roof gone: ${up} -> ${mean(R, h, 1)}`);
  assert.ok(Math.abs(mean(R, h) - was) < was * 0.01, 'the floor below is as it was');
  for (const id of b.roofIds) alive[id] = 1;
  const d = R.doors.get(h.i)[0]; d.open = true;
  all(R, alive); assert.ok(mean(R, h) > was * 1.1, `door open: ${was} -> ${mean(R, h)}`);
  d.open = false; all(R, alive); assert.deepEqual(R.data, data);
});

test('an inner wall keeps the light of one room out of the next, but for its doorway', () => {
  const R = new RoomLight(map); all(R, map.alive);
  const h = R.houses.find((q) => q.wall); assert.ok(h);
  const P = h.b.partition, mid = Math.round((P.a0 + P.a1) / 2 * 10) / 10;
  const alive = map.alive.slice(); for (const id of P.ids) alive[id] = 0;
  const was = mean(R, h); all(R, alive);
  assert.ok(h.wall === null && mean(R, h) > was * 1.02, `the wall gone: ${was} -> ${mean(R, h)} (${mid})`);
});

test('the sun coming round warms the room again without looking the walls over; none at night', () => {
  const R = new RoomLight(map); all(R, map.alive, [0.6, 0.35, 0.72]);
  const whole = R.houses.filter((h) => h.holes.every((o) => !o.ny));   // (no holes in the roof: a high sun comes down through those)
  const warm = () => whole.reduce((s, h) => { for (let j = 0; j < h.nz; j++) for (let i = 0; i < h.nx; i++) s += cell(R, h, 0, 0, i, j)[3]; return s; }, 0), low = warm();
  assert.ok(low > 0);
  let looked = 0; const f = R.openings; R.openings = function (...a) { looked++; return f.apply(this, a); };
  all(R, map.alive, [0.02, 0.999, 0.03]);
  assert.ok(warm() < low * 0.5, 'a high sun reaches little of a room'); assert.equal(looked, 0);
  all(R, map.alive, [0.6, 0.35, 0.72]); all(R, map.alive, null); assert.equal(warm(), 0);
});

test('the sun moved on: the warm light worked out alone gives what the whole of it would, and a house it reaches neither then nor now is left', () => {
  for (const m of [map, turned]) {
    const R = new RoomLight(m), Q = new RoomLight(m); all(R, m.alive);
    for (const sun of [[0.6, 0.35, 0.72], [-0.7, 0.2, 0.68], null, [0.1, 0.9, -0.42]]) {
      for (const h of R.houses) { h.dirty = 1; R.bake(h, m.alive, sun); }
      for (const h of Q.houses) { h.dirty = 2; Q.bake(h, m.alive, sun); }
      assert.deepEqual(R.data, Q.data);
    }
    for (const h of R.houses) { h.dirty = 1; R.bake(h, m.alive, null); h.dirty = 1; assert.equal(R.bake(h, m.alive, null), false); assert.equal(h.dirty, 0); }
  }
});

test('worked out a slice a frame it comes to the same as at once, and no frame takes more than its share', () => {
  const R = new RoomLight(map), Q = new RoomLight(map), alive = map.alive.slice();
  R.houses.slice(0, 12).forEach((h, k) => h.b.wallIds.concat(h.b.roofIds || []).forEach((id, i) => { if ((i * 7 + k) % 10 < 6) alive[id] = 0; }));
  const clock = performance.now; let t = 0, rows = 0; const f = R.rows;
  R.rows = function (J, until) { const was = J.row, r = f.call(this, J, until); rows += J.row - was; return r; };
  performance.now = () => (t += 0.1);   // (each look at the clock a tenth of a millisecond on: twenty rows to the 2 ms)
  try {
    let frames = 0, sent = 0;
    for (; frames < 5000 && (frames < 40 || R.job || R.houses.some((h) => h.dirty)); frames++) { rows = 0; sent += R.step(alive, SUN, 1, (h) => assert.ok(R.job === null && h.nx), -1, 2); assert.ok(rows <= 21, `${rows} rows in a frame`); }
    assert.ok(frames < 5000 && sent >= R.houses.length);
  } finally { performance.now = clock; }
  all(Q, alive); assert.deepEqual(R.data, Q.data);
});

test('a block that falls while its house is being worked out has it done again; houses falling on and on keep none waiting', () => {
  const R = new RoomLight(map), Q = new RoomLight(map), alive = map.alive.slice(); all(R, alive);
  const h = R.houses[0], ids = h.b.wallIds, tick = () => R.step(alive, SUN, 1, null, 0, 0);   // (ms 0: a row a frame)
  alive[ids[0]] = 0; tick(); assert.equal(R.job?.h, h); assert.ok(R.job.row < R.job.n);
  alive[ids[1]] = 0; tick(); assert.equal(h.dirty, 2, 'to be done again');
  for (let k = 0; k < 2000 && (R.job || R.houses.some((q) => q.dirty)); k++) tick();
  all(Q, alive); assert.deepEqual(R.data, Q.data);
  // two houses hit again and again, a third once: it gets its turn, and so does the sun's part of the others
  const done = new Set(), a = R.houses[1].b.wallIds, b = R.houses[2].b.wallIds, c = R.houses[R.houses.length - 1];
  alive[c.b.wallIds[0]] = 0;
  for (let k = 0; k < 6000; k++) { alive[a[0]] = k >> 3 & 1; alive[b[0]] = k >> 4 & 1; R.step(alive, [0.6, 0.35, 0.72], 1, (q) => done.add(q), -1, 0); }
  assert.ok(done.has(c)); assert.ok(done.size > 5, `${done.size} houses`);
});

test('the shader reads the layout as it is written', () => {
  const s = readFileSync(`${root}/public/js/shaders.js`, 'utf8'), g = s.slice(s.indexOf('const ROOM_GLSL'), s.indexOf('const HEAD'));
  assert.equal(W, 256); assert.equal(PER, 4); assert.equal(FLOOR, 3.2);
  assert.match(g, /\(id - 1\) \* 4; ivec2 at = ivec2\(k & 255, k >> 8\)/); assert.match(g, /1\.0 \/ 256\.0/); assert.match(g, /\(h - 0\.125\) \/ 3\.2/);
  assert.ok(!/\btexture\(|dFdx|dFdy|fwidth/.test(g), 'no gradient ops: it is called under branches');
  assert.ok(STEP * 2 === 1);
});
