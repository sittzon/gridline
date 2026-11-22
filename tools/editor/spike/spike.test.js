// SPIKE. The question: can one object of a generated map be edited and nothing else change?
//   node --import ./tools/editor/spike/hooks.js --test tools/editor/spike/spike.test.js
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import { createMap, supportCosts, damageBoxesInRadius, setDoor, KIND } from '../../../shared/map.js';
import { createPlayerState, stepPlayer } from '../../../shared/sim.js';
import { mulberry32 } from '../../../engine/core/math.js';
import { BIOMES } from '../../../shared/biomes.js';
import { Game } from '../../../server/game.js';
import { importMap, compile, load, toText, fromText, objects, placer, poseOf, buildHouse, CATALOGUE, NO_EDITS } from './world.js';
import { mapRefs } from './refs.js';
import { point, rect, inverse, buildingTo, boxTo, doorTo } from './transform.js';

// Player physics resolves x, then z, so at a corner a soldier slides a little differently going east than going south.
// A quarter turn swaps the axes: the exact oracle for a house turned 90 or 270 is the same physics resolving z first.
const SIM = new URL('../../../shared/sim.js', import.meta.url);
const inOrder = '  moveAxis(s, map, 0, s.vx * dt, h, canStep);\n  moveAxis(s, map, 2, s.vz * dt, h, canStep);';
const simText = readFileSync(SIM, 'utf8');
assert.ok(simText.includes(inOrder), 'sim.js: the axis order moved');
const { stepPlayer: stepZFirst } = await import(`data:text/javascript,${encodeURIComponent(simText
  .replace(inOrder, inOrder.split('\n').reverse().join('\n'))
  .replace(/from '(\.[^']+)'/g, (_, rel) => `from '${new URL(rel, SIM).href}'`))}`);
const ALL = [...Array.from({ length: 100 }, (_, i) => i + 1), 1337, 'kiln-crossing', 'east-glen'];
const DEEP = ['east-glen', 'kiln-crossing', '99', '42@desert', '18', '133@alpineWinter', '20', '1337@alpineSummer', '42', '15'];
const bases = new Map();
const baseOf = (k) => bases.get(k) || bases.set(k, importMap(createMap(k))).get(k);
const edits = (e) => ({ ...NO_EDITS, ...e });

function unsupported(m) {
  const cost = supportCosts(m);
  return m.support.ids.filter((id) => m.alive[id] && cost[id] === 255).length;
}
// what's on the map, with ids replaced by what they point at: two compiles can be compared whatever the numbering
function content(D, keep = () => true) {
  const box = D.boxes.map((b) => `${b.kind}:${b.min}:${b.max}`), house = D.buildings.map((b) => `${b.x0},${b.z0},${b.x1},${b.z1},${b.y0}`);
  const R = mapRefs(D, (id) => box[id], (id) => house[id]), out = {};
  for (const k of ['boxes', 'buildings', 'doors', 'props', 'lamps', 'trees', 'bushes', 'powerSpans', 'fences', 'posts', 'ammo', 'flags', 'towers', 'bagWalls', 'bridges', 'roads', 'jetties', 'vehicleSpawns', 'plots', 'dormant', 'vehOnly']) {
    const list = [];
    R[k].forEach((e, i) => { if (keep(k, D[k][i])) list.push(JSON.stringify(k === 'doors' ? { ...e, id: 0 } : e)); });
    out[k] = list.sort();
  }
  return out;
}
// somewhere it may stand, nearest first, turned `turns`
function findSpot(o, may, turns, r) {
  const a0 = r() * 6.283;
  for (let d = turns ? 0 : 5; d < 170; d += 3) for (let k = 0; k < 24; k++) {
    const a = a0 + k * 0.2618, at = { dx: Math.round(Math.cos(a) * d), dz: Math.round(Math.sin(a) * d), turns };
    if ((at.dx || at.dz || turns) && !may(o.uid, at)) return at;
  }
  return null;
}
function findFree(base, made, r) {
  const e = edits({ added: [made] }), o = objects({ buildings: made.buildings, boxes: made.boxes }).get(made.uid);
  const may = placer(base, e, load(compile(base).data));
  for (let i = 0; i < 4000; i++) {
    const at = { dx: Math.round((r() * 2 - 1) * base.playBound * 0.85 - o.px), dz: Math.round((r() * 2 - 1) * base.playBound * 0.85 - o.pz), turns: i % 4 };
    if (may(made.uid, at)) continue;
    const c = compile(base, { ...e, at: { [made.uid]: at } });
    if (!c.problems.length) return { at, data: c.data };
  }
  return null;
}

test('every integer field of the stock maps is classified: an id that refs.js renumbers, or known not to be one', () => {
  const NOT_IDS = new Set(('seed size res half playBound level snowDepth routeVersion inward axis x z r town.flag kind hp maxHp k span tower foot bagWall cond storeys doorWalls end colour up steps floor stairWall wi shutters awning shop inner outer id radius team dir firstLost type courses crop fence farm flag approach spans h half side viaducts line track jitter col').split(' '));
  const paths = new Map();
  for (const k of ALL) {
    const D = importMap(createMap(k)), R = mapRefs(D, (id) => id + 0.5, (id) => id + 0.5);
    const walk = (a, b, p) => {
      if (typeof a === 'number') { let e = paths.get(p); if (!e) paths.set(p, e = { int: true, ref: false }); e.int &&= Number.isInteger(a); e.ref ||= a !== b; return; }
      if (!a || typeof a !== 'object' || ArrayBuffer.isView(a)) return;
      if (Array.isArray(a)) a.forEach((e, i) => walk(e, b[i], `${p}[]`)); else for (const q in a) walk(a[q], b[q], p ? `${p}.${q}` : q);
    };
    walk(D, R, '');
  }
  const unknown = [...paths].filter(([p, e]) => e.int && !e.ref && !NOT_IDS.has(p.replaceAll('[]', '').split('.').pop())).map(([p]) => p);
  assert.deepEqual(unknown, []);
});

test('no edits: all 103 maps come back exactly, through JSON too', () => {
  for (const k of ALL) {
    const m = createMap(k), L = load(fromText(toText(compile(importMap(m)).data)));
    for (const p of ['heights', 'trees', 'bushes', 'powerSpans', 'flags', 'wires', 'dormant', 'plots']) assert.ok(isDeepStrictEqual(JSON.stringify(m[p]), JSON.stringify(L[p])), `${k}: ${p}`);
    for (const p of ['boxes', 'buildings', 'doors', 'props', 'lamps']) {
      const bare = (q, v) => (['owner', 'tiles', 'jitter', 'col', 'propObj'].includes(q) ? undefined : v);
      assert.equal(JSON.stringify(L[p], bare), JSON.stringify(m[p], bare), `${k}: ${p}`);
    }
    for (let x = -m.playBound; x < m.playBound; x += 13) for (let z = -m.playBound; z < m.playBound; z += 13) {
      assert.equal(L.heightAt(x, z), m.heightAt(x, z)); assert.equal(L.roadDist(x, z), m.roadDist(x, z)); assert.equal(L.pavedDist(x, z), m.pavedDist(x, z));
    }
  }
});

test('delete any house of any map: every reference holds and nothing falls down', (t) => {
  let n = 0;
  for (const k of ALL) {
    const base = importMap(createMap(k));
    for (const uid of objects(base).keys()) {
      const { data } = compile(base, edits({ gone: [uid] }));   // (throws on a reference to anything removed)
      assert.ok(!data.boxes.some((b) => b.owner === uid) && !data.props.some((p) => p.owner === uid), `${k} ${uid}: left behind`);
      for (const b of data.buildings) for (const id of [...b.wallIds, ...b.roofIds, ...b.slabIds, ...b.stairIds]) assert.equal(data.boxes[id].building, b.id, `${k} ${uid}: a block of another house`);
      for (const d of data.doors) assert.equal(data.boxes[d.boxId].building, d.building, `${k} ${uid}: a door of another house`);
      if (n++ % 4 === 0) assert.equal(unsupported(load(data)), 0, `${k} ${uid}: unsupported`);
    }
  }
  t.diagnostic(`${n} deletions`);
});

test('delete a house: everything else is identical', (t) => {
  let n = 0;
  for (const k of DEEP) {
    const base = baseOf(k), plain = compile(base).data;
    for (const uid of objects(base).keys()) {
      const mine = new Set(plain.boxes.filter((b) => b.owner === uid).map((b) => b.id));
      const want = content(plain, (c, e) => (c === 'powerSpans' ? !e.boxes.some((id) => mine.has(id)) : !(e.owner === uid)));
      const { data } = compile(base, edits({ gone: [uid] })), got = content(data);
      for (const c in want) assert.ok(isDeepStrictEqual(got[c], want[c]), `${k} ${uid}: ${c} changed`);
      assert.deepEqual(data.heights, plain.heights);
      n++;
    }
  }
  t.diagnostic(`${n} deletions compared`);
});

test('move and turn a house: nothing changes away from it, nothing falls, and moving back is exact', (t) => {
  const R = 14, r = mulberry32(5);   // m: the pad, its blend and the scatter that follows them
  let moved = 0, nowhere = 0, refused = 0;
  for (const k of DEEP) {
    const base = baseOf(k), plainC = compile(base), plain = plainC.data, may = placer(base, NO_EDITS, load(plain)), before = content(plain);
    for (const o of objects(base).values()) {
      const at = findSpot(o, may, moved % 4, r);
      if (!at) { nowhere++; continue; }
      const { data, problems } = compile(base, edits({ at: { [o.uid]: at } }));
      if (problems.length) { refused++; continue; }
      const to = rect(o.bounds, poseOf(o, at));
      const far = (x, z) => Math.max(to[0] - x, 0, x - to[2], to[1] - z, z - to[3]) > R;
      const own = (e) => e.owner === o.uid;
      const keep = (D) => {
        const mine = new Set(D.boxes.filter(own).map((b) => b.id));
        return (c, e) => {
          if (c === 'powerSpans') return !e.boxes.some((id) => mine.has(id));
          if (c === 'trees' || c === 'bushes' || c === 'props') return !own(e) && far(e.x, e.z);
          if (c === 'boxes') return !own(e) && far((e.min[0] + e.max[0]) / 2, (e.min[2] + e.max[2]) / 2);
          return !own(e);
        };
      };
      const want = content(plain, keep(plain)), got = content(data, keep(data));
      for (const c in want) assert.ok(isDeepStrictEqual(got[c], want[c]), `${k} ${o.uid}: ${c} changed away from it`);
      const N = base.res + 1;
      for (let i = 0; i < data.heights.length; i++) {
        if (data.heights[i] === plain.heights[i]) continue;
        assert.ok(!far(-base.half + (i % N) * base.cell, -base.half + Math.floor(i / N) * base.cell), `${k} ${o.uid}: ground changed away from it`);
      }
      const m = load(data);
      assert.equal(unsupported(m), 0, `${k} ${o.uid}: unsupported`);
      for (const tr of m.trees) assert.ok(!(tr.x > to[0] && tr.x < to[2] && tr.z > to[1] && tr.z < to[3]), `${k} ${o.uid}: a tree indoors`);
      if (moved % 9 === 0) {
        const back = compile(base, edits({ at: {} })).data, c = content(back);
        for (const q in c) assert.ok(isDeepStrictEqual(c[q], before[q]), `${k} ${o.uid}: moving back changed ${q}`);
        assert.deepEqual(back.heights, plain.heights);
      }
      moved++;
    }
  }
  t.diagnostic(`${moved} moved, ${nowhere} with nowhere to go, ${refused} refused as not levellable`);
  assert.ok(moved > 250);
});

// one house alone on flat ground, as it was and as placed: the same house to bullets, boots and blasts
test('a turned house plays the same: rays, walking, doors, stairs, blasts', (t) => {
  const r = mulberry32(9);
  let houses = 0, rays = 0, rayOff = 0, walks = 0, walkOff = 0, worst = 0, blasts = 0, blastOff = 0;
  for (const k of ['east-glen', '99', '18', '42']) {
    const base = baseOf(k);
    for (const o of objects(base).values()) {
      const others = [...new Set(base.buildings.map((b) => b.owner))].filter((u) => u !== o.uid);
      const only = compile(base, edits({ gone: others })).data;
      // just this house: no other boxes at all, the ground flat at its floor
      const keep = new Map(only.boxes.filter((b) => b.owner === o.uid).map((b, i) => [b.id, i]));
      const id = (i) => keep.get(i) ?? -1;
      const bare = { ...only, boxes: only.boxes.filter((b) => keep.has(b.id)), props: [], wires: [], lamps: [], trees: [], bushes: [], fences: [], posts: [], ammo: [], flags: [], towers: [], bagWalls: [], bridges: [], roads: [], roadPts: [], jetties: [], dormant: [], vehOnly: [], powerSpans: [], heights: new Float32Array(only.heights.length).fill(o.y0) };
      const D = mapRefs(bare, id, (i) => i);
      for (let turns = 1; turns < 4; turns++) {
        const T = { turns, px: o.px, pz: o.pz, dx: 0, dy: 0, dz: 0 };
        const A = load(D), B = load({ ...D, boxes: D.boxes.map((b) => boxTo(b, T)), buildings: D.buildings.map((b) => buildingTo(b, T)), doors: D.doors.map((d) => doorTo(d, T)) });
        for (let i = 0; i < A.doors.length; i += 2) { setDoor(A, A.doors[i], true); setDoor(B, B.doors[i], true); }
        const [x0, z0, x1, z1] = o.bounds, yaw = turns * Math.PI / 2;
        for (let i = 0; i < 60; i++) {
          const x = x0 + r() * (x1 - x0), z = z0 + r() * (z1 - z0), y = o.y0 + 0.2 + r() * (o.height - 0.2), a = r() * 6.283;
          const [bx, bz] = point(x, z, T), dy = (r() - 0.5) * 0.5, l = Math.hypot(1, dy);
          const p = A.raycast(x, y, z, -Math.sin(a) / l, dy / l, -Math.cos(a) / l, 9), q = B.raycast(bx, y, bz, -Math.sin(a + yaw) / l, dy / l, -Math.cos(a + yaw) / l, 9);
          rays++;
          if (Math.abs(p.t - q.t) > 1e-4) rayOff++;
        }
        for (let i = 0; i < 4; i++) {
          const x = x0 + (0.2 + r() * 0.6) * (x1 - x0), z = z0 + (0.2 + r() * 0.6) * (z1 - z0), a = r() * 6.283, [bx, bz] = point(x, z, T), y = o.y0 + 0.06;
          if (A.queryBoxes(x - 0.4, y + 0.05, z - 0.4, x + 0.4, y + 1.8, z + 0.4, []).length) continue;
          const s = Object.assign(createPlayerState(), { x, y, z, yaw: a, alive: 1, onGround: 1 }), u = Object.assign(createPlayerState(), { x: bx, y, z: bz, yaw: a + yaw, alive: 1, onGround: 1 });
          const inp = { buttons: 0, pitch: 0, mx: 0, mz: 1, weapon: 0 };
          for (let n = 0; n < 90; n++) { stepPlayer(s, { ...inp, seq: n, yaw: a }, A, 1 / 60); (turns % 2 ? stepZFirst : stepPlayer)(u, { ...inp, seq: n, yaw: a + yaw }, B, 1 / 60); }
          const [ex, ez] = point(s.x, s.z, T), off = Math.hypot(ex - u.x, ez - u.z, s.y - u.y);
          walks++; worst = Math.max(worst, off);
          if (off > 0.05) walkOff++;
        }
        const bx0 = x0 + r() * (x1 - x0), bz0 = z0 + r() * (z1 - z0), [bx, bz] = point(bx0, bz0, T), by = o.y0 + 1 + r() * 2;
        supportCosts(A); supportCosts(B);
        const hitA = damageBoxesInRadius(A, bx0, by, bz0, 4, 300).slice().sort((a, b) => a - b), hitB = damageBoxesInRadius(B, bx, by, bz, 4, 300).slice().sort((a, b) => a - b);
        blasts++;
        if (String(hitA) !== String(hitB)) blastOff++;
      }
      houses++;
    }
  }
  t.diagnostic(`${houses} houses x 3 turns: rays off ${rayOff}/${rays}, walks off ${walkOff}/${walks} (worst ${worst.toFixed(3)} m), blasts off ${blastOff}/${blasts}`);
  assert.equal(rayOff, 0, 'rays');
  assert.equal(walkOff, 0, 'walking');
  assert.equal(blastOff, 0, 'blasts');
});

test('a transform undone is the house as it was', () => {
  for (const k of DEEP) {
    const base = baseOf(k), os = objects(base), near = (a, b, where) => {
      if (typeof a === 'number') return assert.ok(Math.abs(a - b) < 1e-9, `${where}: ${a} ${b}`);
      if (!a || typeof a !== 'object') return assert.equal(a ?? null, b ?? null, where);
      for (const q in a) near(a[q], b[q], `${where}.${q}`);
    };
    for (const b of base.buildings) for (let turns = 0; turns < 4; turns++) {
      const o = os.get(b.owner), T = { turns, px: o.px, pz: o.pz, dx: 31, dy: 1.25, dz: -17 };
      near(b, buildingTo(buildingTo(b, T), inverse(T)), `${k} building ${b.id} turns ${turns}`);
      for (const d of base.doors) if (d.building === b.id) near({ ...d, hingeHi: false }, doorTo(doorTo(d, T), inverse(T)), `${k} door ${d.id} turns ${turns}`);
    }
  }
});

test('the catalogue: every kind of house in every biome, placed and standing', (t) => {
  const r = mulberry32(11);
  let n = 0;
  for (const [key, level] of [['countryside', 'east-glen'], ['alpineWinter', '18'], ['desert', '99'], ['islands', '42'], ['alpineSummer', '20']]) {
    assert.ok(BIOMES[key]);
    const base = baseOf(level);
    for (const kind in CATALOGUE) {
      const made = buildHouse(kind, 100 + n, key, `n${n}`), spot = findFree(base, made, r);
      assert.ok(spot, `${key} ${kind}: nowhere to put it`);
      const m = load(spot.data);
      assert.equal(unsupported(m), 0, `${key} ${kind}: unsupported`);
      assert.equal(m.buildings.length, base.buildings.length + made.buildings.length);
      if (kind === 'ell') assert.equal(made.buildings.length, 2, 'the annex came too');
      n++;
    }
  }
  t.diagnostic(`${n} houses built and placed`);
});

test('bots fight whole battles on edited maps', (t) => {
  const random = Math.random;
  try {
    for (const k of ['east-glen', '99', '18', '42', '20']) {
      const r = mulberry32(3), base = baseOf(k), os = [...objects(base).values()];
      let e = edits({ gone: [os[0].uid, os[1].uid] });
      for (const o of os.slice(2, 9)) {
        const at = findSpot(o, placer(base, e, load(compile(base, e).data)), Math.floor(r() * 4), r);
        if (!at) continue;
        const tryIt = { ...e, at: { ...e.at, [o.uid]: at } };
        if (!compile(base, tryIt).problems.length) e = tryIt;
      }
      Math.random = mulberry32(4);
      const g = new Game({ level: k, bots: 16, log: () => {}, weather: 'clear' }), m = load(fromText(toText(compile(base, e).data)));
      g.map = m; supportCosts(m);
      g.vehicles = m.vehicleSpawns.map((sp, i) => g.makeVehicle(i, sp));
      let caps = 0, last = g.flags.map((f) => f.owner);
      for (let i = 0; i < 60 * 120; i++) {
        g.update();
        g.flags.forEach((f, j) => { if (f.owner !== last[j]) { last[j] = f.owner; caps++; } });
      }
      for (const p of g.players.values()) assert.ok(Number.isFinite(p.s.x + p.s.y + p.s.z), `${k}: a soldier fell out of the world`);
      assert.ok(caps > 0, `${k}: nobody took a flag`);
      t.diagnostic(`${k}: ${Object.keys(e.at).length} moved, 2 deleted: ${caps} flag changes, ${g.destroyed.length} blocks destroyed`);
    }
  } finally { Math.random = random; }
});
