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
