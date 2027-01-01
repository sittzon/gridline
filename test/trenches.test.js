// The trenches (shared/trenches.js, public/js/trenchmesh.js, trenchwork.js; a trial on Opus Crossing): dug the same for the server and
// every browser, walked, fought and climbed out of, never opened by a shell, never driven into, and drawn where they're solid.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { readSavedMap } from '../server/library.js';
import { decodeMap } from '../shared/mapfile.js';
import { deformCrater, liveMap, WATER_LEVEL } from '../shared/map.js';
import { fineGround } from '../shared/ground.js';
import { CELL, MOST, TRENCH, inTrench, trenchFault, trenchOn, trenchesOn } from '../shared/trenches.js';
import { createPlayerState, stepPlayer } from '../shared/sim.js';
import { createVehicle, stepVehicle, VT } from '../shared/vehicles.js';
import { quantizeInput } from '../shared/protocol.js';
import { BTN, DT, PROTOCOL_VERSION } from '../shared/constants.js';
import { pastRock, walledIn } from '../server/bots.js';
import { mudOf } from '../public/js/trenchmesh.js';

const root = fileURLToPath(new URL('..', import.meta.url));
registerHooks({ resolve: (s, c, next) => next(/^\/(fieldkit|shared)\//.test(s) ? pathToFileURL(root + s).href : s, c) });   // (the browser's absolute imports)
const { bagsOf, wallsOf, writeTrench } = await import('../public/js/trenchwork.js');

const data = decodeMap(readSavedMap('map:opus-crossing').bytes), map = liveMap(data), before = fineGround(data.heights, data.size, data.res);
const input = (yaw, buttons = 0) => quantizeInput({ buttons, yaw, pitch: 0, mx: 0, mz: 1, weapon: 0 });
const put = (t, u, v) => { const x = t.X(u, v), z = t.Z(u, v); return Object.assign(createPlayerState(), { alive: 1, x, z, y: map.footing(x, z), onGround: 1 }); };
function go(s, t, u, v, secs, jump = false) {
  const x = t.X(u, v), z = t.Z(u, v);
  for (let k = 0; k < 60 * secs; k++) { if (Math.hypot(x - s.x, z - s.z) < 0.35) return true; stepPlayer(s, input(Math.atan2(-(x - s.x), -(z - s.z)), jump && k % 50 < 4 ? BTN.JUMP : 0), map, DT); }
  return false;
}

test('trenches: a map\'s own, in its data, dug with arithmetic every engine does alike; as many fire bays a side on Opus Crossing', () => {
  assert.ok(PROTOCOL_VERSION >= 157);
  const bays = (side) => map.trenches.filter((t) => Math.sign(t.x) === side).reduce((n, t) => n + t.bays, 0);
  assert.equal(map.trenches.length, 4); assert.equal(bays(-1), bays(1));
  assert.equal(map.shellHoles.length, 20); assert.equal(map.shellHoles.filter((h) => h.x < 0).length, 8);
  for (const none of [undefined, { trenches: [], holes: [] }]) assert.equal(trenchesOn(none, data.heights, data.size, data.res, fineGround), null);
  const holes = trenchesOn({ trenches: [], holes: data.earthworks.holes }, data.heights, data.size, data.res, fineGround); assert.equal(holes.list.length, 0); assert.equal(holes.holes.length, 20);
  const src = readFileSync(new URL('../shared/trenches.js', import.meta.url), 'utf8');
  assert.ok(!/^import /m.test(src)); assert.ok(!/Math\.(sin|cos|tan|atan2?|hypot|pow|exp)\b/.test(src));
  for (const t of map.trenches) assert.equal(trenchFault(t), null);
});

test('trenches: of any length', () => {
  const g = () => 10;
  for (let bays = 1; bays <= MOST.bays; bays++) {
    const t = trenchOn({ x: 0, z: 0, c: 1, s: 0, bays }, g); assert.equal(trenchFault(t), null); assert.equal(t.plan.filter((r) => r[4] === 'step').length, bays); assert.equal(t.plan.filter((r) => r[4] === 'up').length, 3);
    // all of it one piece: from its first bay to every rectangle by ones that touch
    const seen = new Set([0]), q = [0]; while (q.length) { const a = t.plan[q.pop()]; t.plan.forEach((b, k) => { if (!seen.has(k) && Math.min(a[2], b[2]) - Math.max(a[0], b[0]) > -1e-6 && Math.min(a[3], b[3]) - Math.max(a[1], b[1]) > -1e-6) { seen.add(k); q.push(k); } }); } assert.equal(seen.size, t.plan.length);
  }
  assert.match(trenchFault(trenchOn({ x: 0, z: 0, c: 1, s: 0, bays: 2 }, (x, z) => 10 + z * 0.4)), /too steeply/);
});

test('trenches: the map file is as it was, what a round restores is the dug ground, and the earth fills all that was let down', () => {
  assert.deepEqual(map.origHeights, map.heights); assert.notDeepEqual(map.heights, data.heights);
  assert.equal(data.boxes.some((b) => b.trench !== undefined), false); map.boxes.forEach((b, i) => assert.equal(b.id, i));
  for (const t of map.trenches) {
    const G = t.grid;
    for (let j = 1; j < G.nv - 1; j++) for (let i = 1; i < G.nu - 1; i++) {
      const u = G.u0 + (i + 0.5) * CELL, v = G.v0 + (j + 0.5) * CELL, x = t.X(u, v), z = t.Z(u, v);
      if (!(G.top[j * G.nu + i] > -1e9)) assert.ok(t.ground(u, v) - map.heightAt(x, z) < 0.06, 'let down and left open');
      else if (!G.way[j * G.nu + i]) { const y = map.footing(x, z); assert.ok(y > t.ground(u, v) - 0.12 && y < t.ground(u, v) + 1.9, `earth ${(y - t.ground(u, v)).toFixed(2)} m over the ground`); }
    }
  }
});

test('trenches: no house stands where the ground was let down', () => {
  const N = map.res + 1;
  for (const b of map.buildings) {
    const q = map.boxes[b.floorId] ?? map.boxes.find((o) => o.building === map.buildings.indexOf(b)); if (!q) continue;
    for (let z = Math.ceil((q.min[2] + map.half) / map.cell); z <= (q.max[2] + map.half) / map.cell; z++) for (let x = Math.ceil((q.min[0] + map.half) / map.cell); x <= (q.max[0] + map.half) / map.cell; x++) assert.ok(Math.abs(map.heights[z * N + x] - data.heights[z * N + x]) < 0.01, `house at ${q.min[0].toFixed(0)}, ${q.min[2].toFixed(0)}`);
  }
  for (const t of map.trenches) for (const h of map.shellHoles) { const [u, v] = inTrench(t, h.x, h.z); assert.ok(t.near(u, v) > h.r + 2, 'a shell hole in it'); }
});

test('trenches: clear of roads, flags, trunks, vehicles and water', () => {
  for (const t of map.trenches) {
    for (const q of map.trees) { const [u, v] = inTrench(t, q.x, q.z); assert.ok(t.near(u, v) > 1, 'a tree in it'); }
    for (const q of [...map.flags, ...map.vehicleSpawns]) { const [u, v] = inTrench(t, q.x, q.z); assert.ok(t.near(u, v) > 8); }
    for (const r of t.plan) for (const [u, v] of [[r[0], r[1]], [r[2], r[3]]]) { const x = t.X(u, v), z = t.Z(u, v); assert.ok(map.roadDist(x, z) > 8); assert.ok(before(x, z) - TRENCH.deep > WATER_LEVEL); }
  }
  for (const h of map.shellHoles) { assert.ok(map.roadDist(h.x, h.z) > h.r + 3); assert.ok(h.y < before(h.x, h.z) - 0.2, 'over its lip'); }
});

test('trenches: a soldier walks in by the steps and all along it, is hidden on the floor and sees over from the fire step', () => {
  for (const t of map.trenches) {
    const n = t.bays, c0 = -4 * (n - 1), way = [];
    for (let q = 0; q < n; q++) { const c = c0 + 8 * q; way.push([c, 0.6]); if (q < n - 1) way.push([c + 2, 0.4], [c + 2, -2], [c + 6, -2], [c + 6, 0.6]); }
    way.push([c0 + 8 * (n - 1) + 6.5, 0.6]);
    const s = put(t, c0 - 6.5, 0.6); for (const [u, v] of way) assert.ok(go(s, t, u, v, 5), `stuck on the way to ${u}, ${v}`);
    const back = put(t, c0 + 4, -11); assert.ok(go(back, t, c0 + 4, -2, 8), 'in from the back');
    for (const r of t.plan) if (r[4] === 'step') for (let u = r[0] + 0.5; u < r[2]; u += 0.5) {
      const lip = Math.max(...[2.3, 2.7, 3.1].map((v) => map.footing(t.X(u, v), t.Z(u, v)))), floor = map.footing(t.X(u, 0.6), t.Z(u, 0.6)), step = map.footing(t.X(u, 1.6), t.Z(u, 1.6));
      assert.ok(floor + 1.62 < lip + 0.06, `his eyes ${(floor + 1.62 - lip).toFixed(2)} m over it standing on the floor`);
      assert.ok(step + 1.62 > lip + 0.12 && step + 1.1 < lip, 'over it from the step, under it crouched there');
    }
  }
});

test('trenches: climbed out of nearly anywhere, and bots cross them', () => {
  let ways = 0, out = 0;
  for (const t of map.trenches) for (const r of t.plan) if (r[4] !== 'up') for (const [du, dv] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const u = (r[0] + r[2]) / 2, v = (r[1] + r[3]) / 2; let q = 1;
    while (t.near(u + du * q, v + dv * q) <= 0 && q < 14) q += 0.4;
    q += 1; if (t.near(u + du * q, v + dv * q) <= 0 || q > 4) continue;
    ways++; if (go(put(t, u, v), t, u + du * q, v + dv * q, 7, true)) out++;
  }
  assert.ok(ways > 100 && out > ways * 0.95, `${out} of ${ways}`);
  for (const t of map.trenches) for (const u of [-2, t.bays === 3 ? 3 : 1]) {   // (a bot making for the far side: walledIn says when to jump)
    const s = put(t, u, 5), x = t.X(u, -5.5), z = t.Z(u, -5.5), past = () => { const [a, b] = inTrench(t, s.x, s.z); return b < -3.4 && t.at(a, b) === null; }; let k = 0;
    for (; k < 60 * 15 && !past(); k++) { const yaw = Math.atan2(-(x - s.x), -(z - s.z)); stepPlayer(s, input(yaw, s.onGround && k % 30 < 4 && walledIn(map, s, yaw) ? BTN.JUMP : 0), map, DT); }
    assert.ok(k < 60 * 15, `a bot stuck in trench at ${t.x}, ${t.z}`);
  }
  const t = map.trenches[0]; assert.ok(pastRock(map, t.x + 24, t.z, t.x - 24, t.z, 2.6, true), 'what drives goes round'); assert.equal(pastRock({ outcrops: [], trenches: map.trenches }, t.x + 24, t.z, t.x - 24, t.z, 0.9), null);
});

test('trenches: a tank and a jeep are stopped at the edge and back off', () => {
  let held = 0;
  for (const type of [VT.TANK, VT.JEEP]) for (const t of map.trenches) for (let q = 0; q < 12; q++) {
    const a = q / 12 * Math.PI * 2, r = t.r + 5, x = t.x + Math.cos(a) * r, z = t.z + Math.sin(a) * r, y = map.heightAt(x, z);
    if (map.queryBoxes(x - 4, y + 0.6, z - 4, x + 4, y + 3, z + 4, []).some((b) => b.trench === undefined)) continue;
    const v = createVehicle(200, type, 0, x, y, z, Math.atan2(-(t.x - x), -(t.z - z))), drive = (mz, secs) => { for (let i = 0; i < 60 * secs; i++) stepVehicle(v, { ...input(0), mz }, map, DT, { wet: 0 }); };
    drive(1, 6); const [u, w] = inTrench(t, v.x, v.z); if (Math.hypot(v.x - x, v.z - z) < 3) continue;   // (a tree or a house in the way)
    assert.ok(t.near(u, w) > 0.3, 'in the trench'); assert.ok(v.y > t.earth(u, w) - 0.5 ||   /* (astride its crest, on both axles) */ t.near(u, w) > 6, 'sunk in its earth'); held++;
    const x1 = v.x, z1 = v.z, tight = map.queryBoxes(x1 - 5, v.y + 0.35, z1 - 5, x1 + 5, v.y + 2.2, z1 + 5, []).some((b) => b.trench === undefined);   // (a house right behind)
    drive(-1, 4); if (t.near(u, w) < 6 && !tight) assert.ok(Math.hypot(v.x - x1, v.z - z1) > 3, 'stuck at its edge');
  }
  assert.ok(held > 25, `${held} driven at them`);
});

test('trenches: no crater opens one', () => {
  const m = liveMap(decodeMap(readSavedMap('map:opus-crossing').bytes)), was = m.heights.slice(), N = m.res + 1;
  for (const t of m.trenches) for (const [u, v] of [[0, 1], [4, 3], [-4, -3], [8, 5]]) deformCrater(m, t.X(u, v), t.Z(u, v), 5, 1.2);
  m.heights.forEach((h, k) => { if (m.firm[k]) assert.equal(h, was[k]); }); assert.notDeepEqual(m.heights, was);
  for (const t of m.trenches) for (const r of t.plan) { const x = t.X((r[0] + r[2]) / 2, (r[1] + r[3]) / 2), z = t.Z((r[0] + r[2]) / 2, (r[1] + r[3]) / 2); assert.ok(m.firm[Math.round((z + m.half) / m.cell) * N + Math.round((x + m.half) / m.cell)]); }
});

test('trenches: the earth as it\'s drawn faces out, lies on what\'s solid, and is light enough', () => {
  const M = mudOf({ list: map.trenches, holes: map.shellHoles }, map.heightAt, CELL, TRENCH.deep); let tris = 0;
  [...M.lines, M.pools].forEach((q, k) => {
    const F = new Float32Array(q.v.buffer), I = new Int8Array(q.v.buffer), U = new Uint8Array(q.v.buffer), t = map.trenches[k]; tris += q.idx.length / 3;
    for (let i = 0; i < q.idx.length; i += 3) {
      const [A, B, C] = [0, 1, 2].map((n) => q.idx[i + n] * 5), u = [0, 1, 2].map((n) => F[B + n] - F[A + n]), v = [0, 1, 2].map((n) => F[C + n] - F[A + n]);
      const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      assert.ok(n[0] * I[A * 4 + 12] + n[1] * I[A * 4 + 13] + n[2] * I[A * 4 + 14] >= 0, 'a face turned in');
    }
    if (t) for (let i = 0; i < q.v.length; i += 5) if (U[i * 4 + 17] > 160) assert.ok(F[i + 1] - t.floor(...inTrench(t, F[i], F[i + 2])) > -0.4 && F[i + 1] - t.earth(...inTrench(t, F[i], F[i + 2])) < 0.3, 'floor out of its place');
  });
  assert.ok(tris < 60000, `${tris} triangles`);
  // the sandbags: on the lip, none standing higher over it than hides a head more
  for (const t of map.trenches) { let n = 0; bagsOf(t, (m) => { n++; const [u, v] = inTrench(t, m[12], m[14]); assert.ok(v > 2 && Math.abs(m[13] + 0.145 - t.earth(u, v)) < 0.12); }); assert.equal(n, t.bays * 21); }
  // the woodwork: every piece finite, none standing over the parapet's bags by more than a hand
  for (const t of map.trenches) for (const lod of [0, 1]) {
    let n = 0; writeTrench({ box: (m, ...r) => { n++; assert.ok([...m, ...r.flat()].every(Number.isFinite)); const [u, v] = inTrench(t, m[12], m[14]); assert.ok(m[13] < t.earth(u, v) + 0.6, `${m[13] - t.earth(u, v)} at ${u}, ${v}`); } }, t, lod, { WOOD: 2, TIMBER: 18, SANDBAG: 3 }, 0);
    assert.ok(lod ? n < 200 : n > 250 && n < 1200, `${n} pieces`); assert.ok(wallsOf(t).length > 10);
  }
});

test('trenches: boards lie on the earth from end to end, no post stands in a stairway, and no water in the snow or the sand', async () => {
  const { DRY, pools } = await import('../public/js/trenchmesh.js');
  for (const t of map.trenches) {
    let boards = 0; const ups = t.plan.filter((r) => r[4] === 'up');
    writeTrench({ box: (m, x, y, z, sx, sy, sz) => {
      const [u, v] = inTrench(t, m[12], m[14]), r = ups.find((q) => u > q[0] - 0.02 && u < q[2] + 0.02 && v > q[1] - 0.02 && v < q[3] + 0.02); if (!r) return;
      if (sy > 0.3 && sx < 0.12 && sz < 0.12) { const out = Math.abs((r[5] ? v : u) - r[(r[6] > 0 ? 2 : 0) + r[5]]), mid = Math.abs(r[5] ? u - (r[0] + r[2]) / 2 : v - (r[1] + r[3]) / 2); assert.ok(out > 0.2 || mid > 0.3, 'a post in the middle of the top step'); }
      if (sy !== 0.05 || sx < 0.8) return;
      boards++; for (const k of [-0.42, 0.42]) { const [a, b] = inTrench(t, m[12] + m[0] * sx * k, m[14] + m[2] * sx * k), at = t.at(a, b); if (at !== null) assert.ok(Math.abs(m[13] + m[1] * sx * k - at) < 0.09, `an end ${(m[13] + m[1] * sx * k - at).toFixed(2)} m off the step`); }
    } }, t, 0, { WOOD: 2, TIMBER: 2, SANDBAG: 1 }, 0);
    assert.ok(boards >= ups.length * 4, `${boards} boards`);
  }
  assert.ok(DRY.alpineWinter && DRY.desert && !DRY.countryside);
  const water = (dry) => { const P = pools(map.shellHoles, map.heightAt, dry), U = new Uint8Array(P.v.buffer); let n = 0; for (let i = 0; i < P.v.length; i += 5) n += U[i * 4 + 17] === 255; return n; };
  assert.equal(water(true), 0); assert.ok(water(false) >= map.shellHoles.length * 21);
  // the water in a hole ends where the earth comes up through it, on a hillside too: nowhere a shelf over the low side. And the earth
  // round it comes down to the ground
  for (const slope of [0, 0.2, 0.5]) {
    const h = { x: 0, z: 0, r: 3.4, deep: 1.22, was: 0, y: -0.5 }, q = (x, z) => Math.hypot(x, z) / h.r, land = (x, z) => x * slope + (q(x, z) < 1 ? -h.deep * (1 - q(x, z) ** 2) ** 2 : q(x, z) < 1.4 ? h.deep * 0.8 * ((q(x, z) - 1) / 0.4) * (1 - (q(x, z) - 1) / 0.4) : 0);
    const P = pools([h], land), F = new Float32Array(P.v.buffer), U = new Uint8Array(P.v.buffer); let n = 0;
    for (let i = 0; i < F.length; i += 5) { const over = F[i + 1] - land(F[i], F[i + 2]); if (U[i * 4 + 17] === 255) { n++; if (U[i * 4 + 19]) assert.ok(over < 0.03, `slope ${slope}: water ${over.toFixed(2)} m over the ground at its edge`); } else if (q(F[i], F[i + 2]) > 1.27) assert.ok(over < 0.09, `slope ${slope}: earth ${over.toFixed(2)} m over the ground out there`); }
    assert.ok(slope > 0.4 || n > 20, `slope ${slope}: water`);
  }
  // (the holes' earth over the ground wherever a face of it lies, or the old ground shows through)
  const P = pools(map.shellHoles, map.heightAt, true), F = new Float32Array(P.v.buffer); let under = 0, n = 0;
  for (let i = 0; i < P.idx.length; i += 3) { const q = [0, 1, 2].map((k) => P.idx[i + k] * 5), at = (c) => (F[q[0] + c] + F[q[1] + c] + F[q[2] + c]) / 3; n++; if (at(1) < map.heightAt(at(0), at(2)) - 0.005) under++; }
  assert.ok(under < n * 0.005, `${under} of ${n} faces under the ground`);
});

// ---- joined ----
function facesOut(M) {
  for (const q of M.lines) { const F = new Float32Array(q.v.buffer), I = new Int8Array(q.v.buffer);
    for (let i = 0; i < q.idx.length; i += 3) { const [A, B, C] = [0, 1, 2].map((n) => q.idx[i + n] * 5), u = [0, 1, 2].map((n) => F[B + n] - F[A + n]), v = [0, 1, 2].map((n) => F[C + n] - F[A + n]), n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      assert.ok(n[0] * I[A * 4 + 12] + n[1] * I[A * 4 + 13] + n[2] * I[A * 4 + 14] >= -1e-4, 'a face turned in'); } }
}
const flat = (trenches, h = () => 10) => {   // a map of nothing but these
  const D = decodeMap(readSavedMap('map:opus-crossing').bytes), N = D.res + 1; for (let k = 0; k < D.heights.length; k++) D.heights[k] = h((k % N) * D.cell - D.half, Math.floor(k / N) * D.cell - D.half);
  for (const k of ['boxes', 'buildings', 'props', 'trees', 'bushes', 'doors', 'lamps', 'dormant', 'fences', 'wires', 'posts', 'powerSpans', 'bagWalls', 'ammo', 'towers', 'jetties', 'vehicleSpawns', 'viaducts', 'plots', 'farms', 'roads', 'roadPts']) if (D[k]) D[k] = [];
  delete D.outcrops; delete D.frames; D.town = null; D.earthworks = { trenches, holes: [] }; return liveMap(D);
};
const PI = Math.PI, on = (o, u, v) => [o.x + o.c * u - o.s * v, o.z + o.s * u + o.c * v];
// one whose end `e` (u, v in it) lies at a place, turned by a
const from = ([x, z], a, o, [u, v]) => { const c = Math.cos(a), s = Math.sin(a); return { x: x - c * u + s * v, z: z - s * u - c * v, c, s, ...o }; };
const walk = (m, pts, secs = 6) => {
  const s = Object.assign(createPlayerState(), { alive: 1, x: pts[0][0], z: pts[0][1], y: m.footing(...pts[0]), onGround: 1 }); let top = -99;
  for (const [x, z] of pts.slice(1)) { let k = 0; for (; k < 60 * secs && Math.hypot(x - s.x, z - s.z) > 0.35; k++) { stepPlayer(s, input(Math.atan2(-(x - s.x), -(z - s.z))), m, DT); top = Math.max(top, s.y); } if (k === 60 * secs) return null; }
  return top;
};
test('trenches: joined end to end at any angle, and by connecting trenches: walked through without a step up, open to nothing, no earth in the way', () => {
  const A = { x: 0, z: 0, c: 1, s: 0, bays: 2 }, E = 4 + 5.2, end = on(A, E, 0.6);
  for (let q = -6; q <= 6; q++) {
    const a = q * PI / 12, B = from(end, a, { bays: 2 }, [-E, 0.6]), m = flat([A, B]), [t, o] = m.trenches;
    assert.equal(t.joints.length, 1); assert.equal(t.plan.filter((r) => r[4] === 'up').length, 2);
    const top = walk(m, [on(A, 4, 0.6), end, on(B, -4, 0.6)]), back = walk(m, [on(B, -4, 0.6), end, on(A, 4, 0.6)]);
    assert.ok(top !== null && back !== null, `stuck at a joint of ${q * 15} degrees`); assert.ok(top < 10 - TRENCH.deep + 0.35, `up to ${top}`);
    for (const p of [t, o]) assert.equal(trenchFault(p), null);
    facesOut(mudOf({ list: m.trenches, holes: [] }, m.heightAt, CELL, TRENCH.deep));
    // hidden there from the enemy's side, and nothing let down left open
    for (const p of [t, o]) for (let v = -14; v < 14; v += 0.23) for (let u = -14; u < 14; u += 0.23) { const x = p.X(u, v), z = p.Z(u, v), y = m.footing(x, z); if (t.at(...inTrench(t, x, z)) === null) assert.ok(y > 9.7 && y < 11.2, `a hole of ${(y - 10).toFixed(2)} at a joint of ${q * 15}`); }
  }
  // two lines, one behind the other, and a connecting trench from the first's back into the second's front
  const back = on(A, 0, -9.2), L = from(back, -PI / 2, { bays: 0, len: 9.6 }, [-4.8, 0]), F = on(L, 4.8, 0), B = { x: F[0] - 2, z: F[1] - 2, c: 1, s: 0, bays: 2 };
  L.c = 0; L.s = -1; const C = { ...B, x: back[0] - 4, z: back[1] - 9.6 - 2 }, m = flat([A, L, C]); assert.equal(m.trenches[1].joints.length, 2);
  assert.ok(walk(m, [on(A, 0, -2), back, [back[0], back[1] - 9.6], [back[0], back[1] - 11]], 8) !== null);
  const M = mudOf({ list: m.trenches, holes: [] }, m.heightAt, CELL, TRENCH.deep); assert.ok(M.lines.every((l) => l.idx.length > 300)); facesOut(M);
});

test('trenches: bots stand sentry in one, go down into one when shot at, and use one to fight from', async () => {
  const { Game } = await import('../server/game.js'), { TACTICS, stepNear, stepsOf, trenchPost, trenchesFor } = await import('../server/tactics.js');
  const key = 'map:opus-crossing', f = readSavedMap(key), g = new Game({ levels: [key], savedMaps: new Map([[key, { key, name: data.name, seed: data.seed, biome: data.biome, bytes: f.bytes, hash: f.hash }]]), bots: 8, log() {} });
  for (let i = 0; i < 900 && [...g.players.values()].some((p) => !p.alive); i++) g.update();
  g.map.flags.forEach((q, i) => { g.flags[i].owner = q.x < 0 ? 0 : 1; }); g._tactics = null;
  const i = g.map.flags.findIndex((q, k) => q.x < 0 && trenchesFor(g, 0, k).length); assert.ok(i >= 0, 'no trench covers a flag');
  const t = trenchesFor(g, 0, i)[0], ours = [...g.players.values()].filter((p) => p.team === 0), [p, q] = ours, away = (o, u, v) => Object.assign(o.s, { x: t.X(u, v), z: t.Z(u, v), y: g.map.footing(t.X(u, v), t.Z(u, v)), vx: 0, vy: 0, vz: 0, veh: -1 });
  assert.equal(stepsOf(t).length, 2 * t.bays);
  for (const o of g.players.values()) if (o !== p) o.bot.think = () => {};
  for (const o of ours) away(o, 40, -40); away(p, 0, -14); p.bot.goalFlag = i;
  const h = trenchPost(g, p.bot, i); assert.ok(h, 'no post for him'); p.bot.trench = h; q.bot.goalFlag = i; assert.equal(trenchPost(g, q.bot, i), null, 'one sentry is enough while it is quiet');
  Object.assign(p.bot, { goal: h.at, post: { flag: i, at: h.at }, look: [t.X(0, 90), t.Z(0, 90)], nextGoalTick: h.until, wantVeh: null, target: null, targetVeh: null }); p.bot.pickJob = p.bot.scan = () => {};
  let k = 0; for (; k < 60 * 15 && !h.there; k++) g.update(); assert.ok(h.there, 'never got to it');
  for (let n = 0; n < 60 * 12; n++) g.update(); assert.ok(p.alive && p.bot.trench === h && Math.hypot(p.s.x - h.at[0], p.s.z - h.at[1]) < 1.2, 'he left it'); assert.ok(p.s.y > t.floor(0, 0.6) + 0.2 && p.s.y < t.ground(0, 1), 'on its step');
  // shot at from before it: into it; from behind it: not
  away(p, 0, -4); p.bot.trench = null; p.bot.threat = [t.X(0, 40), 12, t.Z(0, 40)]; assert.ok(stepsOf(t).includes(p.bot.findCover())); assert.equal(stepNear(g, p, t.X(0, -40), t.Z(0, -40), 14), null);
  TACTICS.trench.side = 1; assert.equal(stepNear(g, p, t.X(0, 40), t.Z(0, 40), 14), null); TACTICS.trench.side = null;
});
