// Buildings turned to any angle (shared/frames.js, docs/rotated-buildings-plan.md): a generated map with one house
// turned 30 degrees about its middle, and what plays on it - the map file and its check, box queries, raycasts,
// soldiers walking, sliding, sprinting and jumping at its walls, its door, craters by it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import { liveMap, deformCrater, doorAt, KIND } from '../shared/map.js';
import { encodeMap, decodeMap } from '../shared/mapfile.js';
import { frameAbout, frameBuilding, toLocalX, toLocalZ, toWorldX, toWorldZ } from '../shared/frames.js';
import { createPlayerState, stepPlayer } from '../shared/sim.js';
import { quantizeInput } from '../shared/protocol.js';
import { PLAYER, DT, BTN } from '../shared/constants.js';
import { checkMap } from '../server/mapcheck.js';
import { saveLevel } from '../tools/save-map.js';

const YAW = Math.PI / 6;
const saved = saveLevel('1337', 'turned');   // (a saved map: what the editor will write, and checkMap reads)

// an intact one-storey house with a door, turned about its middle: the data, the frame, the building
function turned(yaw = YAW) {
  const data = decodeMap(saved.bytes);
  const mid = (b) => [(b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2], apart = (b) => Math.min(...data.buildings.filter((o) => o !== b).map((o) => Math.hypot(mid(o)[0] - mid(b)[0], mid(o)[1] - mid(b)[1])));
  const fits = data.buildings.filter((b) => b.cond === 0 && b.storeys === 1 && !b.barn && !b.look.annex && data.doors.some((d) => d.building === b.id));
  const bi = fits.reduce((p, q) => (apart(q) > apart(p) ? q : p)).id;   // the one standing furthest from the rest: room round it to walk
  const b = data.buildings[bi], f = frameAbout(yaw, (b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2);
  frameBuilding(data, bi, f);
  return { data, f, b, bytes: encodeMap(data) };
}
const fixture = turned();

// a soldier standing at a point given in the house's frame
function soldierAt(map, f, lx, lz) {
  const s = createPlayerState(), x = toWorldX(f, lx, lz), z = toWorldZ(f, lx, lz);
  Object.assign(s, { alive: 1, x, z, y: map.groundAt(x, z, 50), onGround: 1 });
  return s;
}
// walk with the stick at (mx, mz) facing along the frame's local direction (dx, dz)
function walk(map, f, s, dx, dz, ticks, buttons = 0, mx = 0, mz = 1) {
  const wx = f.c * dx - f.s * dz, wz = f.s * dx + f.c * dz, yaw = Math.atan2(-wx, -wz), path = [];
  for (let i = 0; i < ticks; i++) {
    stepPlayer(s, quantizeInput({ seq: i, buttons, yaw, pitch: 0, mx, mz, weapon: 0, renderTick: 0 }), map, DT);
    path.push({ x: s.x, y: s.y, z: s.z, lx: toLocalX(f, s.x, s.z), lz: toLocalZ(f, s.x, s.z) });
  }
  return path;
}
// how deep a soldier's circle is into any of the house's standing walls (0: not at all)
function depth(map, b, x, y, z) {
  let worst = 0;
  for (const id of b.wallIds) {
    const w = map.boxes[id];
    if (!map.alive[id] || y + PLAYER.height <= w.lmin[1] || y >= w.lmax[1] - PLAYER.stepHeight) continue;
    const f = map.frames[w.fr], lx = toLocalX(f, x, z), lz = toLocalZ(f, x, z);
    const qx = Math.max(w.lmin[0], Math.min(w.lmax[0], lx)), qz = Math.max(w.lmin[2], Math.min(w.lmax[2], lz));
    worst = Math.max(worst, PLAYER.radius - Math.hypot(lx - qx, lz - qz));
  }
  return worst;
}

test('frames: a turned house round-trips through the map file and passes the map check', () => {
  const { data, bytes, f } = fixture, back = decodeMap(bytes);
  assert.ok(isDeepStrictEqual(back, data));
  assert.equal(checkMap(() => decodeMap(bytes), saved.key), null);
  assert.equal(liveMap(back).frames[0].c, f.c);
  // its world bounds must be its frame's, and a door in another frame than its house is refused
  const bad = decodeMap(bytes), id = bad.buildings[fixture.b.id].wallIds[0];
  bad.boxes[id].max[0] += 0.5;
  assert.match(checkMap(() => decodeMap(encodeMap(bad)), saved.key), /world bounds/);
  const bad2 = decodeMap(bytes);
  delete bad2.doors.find((d) => d.building === fixture.b.id).fr;
  assert.match(checkMap(() => decodeMap(encodeMap(bad2)), saved.key), /frame/);
});

test('frames: quarter turns are exact', () => {
  for (const [k, c, s] of [[0, 1, 0], [1, 0, -1], [2, -1, 0], [3, 0, 1], [-1, 0, 1]]) {
    const f = frameAbout(k * Math.PI / 2, 10, -4);
    assert.deepEqual([f.c, f.s], [c, s]);
  }
  const f = frameAbout(Math.PI / 2, 0, 0);   // one turn: (x, z) -> (z, -x), as the editor's quarter turns
  assert.deepEqual([toWorldX(f, 3, 5), toWorldZ(f, 3, 5)], [5, -3]);
});

test('frames: box queries and raycasts meet the turned box, not its world bounds', () => {
  const map = liveMap(decodeMap(fixture.bytes)), f = fixture.f;
  const w = map.boxes[fixture.b.wallIds.find((id) => { const q = map.boxes[id]; return q.lmax[0] - q.lmin[0] > 2 * (q.lmax[2] - q.lmin[2]); })];
  const y = (w.lmin[1] + w.lmax[1]) / 2, mx = (w.lmin[0] + w.lmax[0]) / 2, mz = (w.lmin[2] + w.lmax[2]) / 2;
  const find = (x, z) => map.queryBoxes(x - 0.01, y - 0.01, z - 0.01, x + 0.01, y + 0.01, z + 0.01, []).includes(w);
  assert.ok(find(toWorldX(f, mx, mz), toWorldZ(f, mx, mz)), 'inside the wall');
  // a world-bounds corner the turned wall doesn't reach
  const corner = [[w.min[0], w.min[2]], [w.min[0], w.max[2]], [w.max[0], w.min[2]], [w.max[0], w.max[2]]].find(([x, z]) => {
    const lx = toLocalX(f, x, z), lz = toLocalZ(f, x, z);
    return lx < w.lmin[0] - 0.3 || lx > w.lmax[0] + 0.3 || lz < w.lmin[2] - 0.3 || lz > w.lmax[2] + 0.3;
  });
  assert.ok(corner && !find(corner[0] + Math.sign(mx) * 0, corner[1]), 'not in a corner of its world bounds');
  // a ray along the wall's local normal from 3 m out hits its face at 3 m, with the face's normal turned
  const ox = toWorldX(f, mx, w.lmin[2] - 3), oz = toWorldZ(f, mx, w.lmin[2] - 3), dx = -f.s, dz = f.c;   // local +z
  const hit = map.raycast(ox, y, oz, dx, 0, dz, 20);
  assert.equal(hit.box, w);
  assert.ok(Math.abs(hit.t - 3) < 1e-9, `t ${hit.t}`);
  assert.ok(Math.abs(hit.n[0] - f.s) < 1e-9 && Math.abs(hit.n[2] + f.c) < 1e-9, `normal ${hit.n}`);   // local -z, turned
});

test('frames: a soldier walks into a turned wall and stops, slides along it, and never gets in', () => {
  const map = liveMap(decodeMap(fixture.bytes)), { f, b } = fixture, mid = (b.x0 + b.x1) / 2;
  // head on, at the wall's outer face (local z0) from 3 m out
  let s = soldierAt(map, f, mid + 0.7, b.z0 - 3);
  let path = walk(map, f, s, 0, 1, 120);
  for (const p of path) assert.ok(depth(map, b, p.x, p.y, p.z) < 1e-6, `into the wall at ${p.lx.toFixed(3)}, ${p.lz.toFixed(3)}`);
  const end = path.at(-1);
  assert.ok(Math.abs(end.lz - (b.z0 - PLAYER.radius)) < 0.01, `stopped at the face: ${end.lz - b.z0}`);
  // at 45 degrees to it: he slides along it, as fast as the push across it allows
  s = soldierAt(map, f, mid, b.z0 - 1);
  path = walk(map, f, s, 1, 1, 90);
  const last = path.at(-1);
  assert.ok(last.lx - mid > 3, `slid ${last.lx - mid} m along the wall`);
  for (const p of path) assert.ok(depth(map, b, p.x, p.y, p.z) < 1e-6);
});

test('frames: sprinting and jumping at a turned wall', () => {
  const map = liveMap(decodeMap(fixture.bytes)), { f, b } = fixture, mid = (b.x0 + b.x1) / 2;
  const s = soldierAt(map, f, mid + 0.7, b.z0 - 3), ground = s.y;   // (further out stands the next house)
  const run = walk(map, f, s, 0, 1, 120, BTN.SPRINT);   // flat out into it, then jumping while pressed against it
  const jump = walk(map, f, s, 0, 1, 60, BTN.SPRINT | BTN.JUMP);
  for (const p of [...run, ...jump]) assert.ok(depth(map, b, p.x, p.y, p.z) < 1e-6, 'into the wall');
  // (his square's corners reach into a slanted wall: they mustn't stop the jump as if the wall were overhead)
  const open = soldierAt(map, f, mid + 0.7, b.z0 - 2), from = open.y, free = walk(map, f, open, 0, -1, 60, BTN.JUMP, 0, 0);
  const high = (path, y0) => Math.max(...path.map((p) => p.y)) - y0;
  assert.ok(high(free, from) > 0.3, 'a jump in the open');
  assert.ok(high(jump, ground) > 0.9 * high(free, from), `jumped ${high(jump, ground)} by the wall, ${high(free, from)} in the open`);
});

test('frames: the turned house’s door is found from in front of it, and craters keep its foundation', () => {
  const map = liveMap(decodeMap(fixture.bytes)), { f, b } = fixture;
  const d = map.doors.find((q) => q.building === b.id);
  const lx = d.axis === 'x' ? (d.a0 + d.a1) / 2 : d.c, lz = d.axis === 'x' ? d.c : (d.a0 + d.a1) / 2;
  const out = d.axis === 'x' ? [0, -d.inward] : [-d.inward, 0];   // the side the door opens away from: outside
  const s = soldierAt(map, f, lx + out[0] * 1.2, lz + out[1] * 1.2);
  const wx = f.c * -out[0] - f.s * -out[1], wz = f.s * -out[0] + f.c * -out[1];
  s.yaw = Math.atan2(-wx, -wz); s.y = d.y;
  assert.equal(doorAt(map, s), d);
  // a crater on the house's corner: the ground under it (its frame's footprint) doesn't move
  const cx = toWorldX(f, b.x0, b.z0), cz = toWorldZ(f, b.x0, b.z0), N = map.res + 1, H0 = map.heights.slice();
  deformCrater(map, cx, cz, 4, 1.5);
  let inside = 0, moved = 0;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = -map.half + i * map.cell, z = -map.half + j * map.cell, px = toLocalX(f, x, z), pz = toLocalZ(f, x, z);
    if (Math.hypot(x - cx, z - cz) > 5) continue;
    if (px > b.x0 - 1.5 && px < b.x1 + 1.5 && pz > b.z0 - 1.5 && pz < b.z1 + 1.5) { inside++; assert.equal(map.heights[j * N + i], H0[j * N + i]); } else if (map.heights[j * N + i] !== H0[j * N + i]) moved++;
  }
  assert.ok(inside > 0 && moved > 0, `inside ${inside}, moved ${moved}`);
});

test('frames: the same inputs give the same soldier on two copies of the map', () => {
  const run = () => {
    const map = liveMap(decodeMap(fixture.bytes)), { f, b } = fixture, s = soldierAt(map, f, (b.x0 + b.x1) / 2, b.z0 - 2);
    return walk(map, f, s, 0.6, 1, 200, BTN.SPRINT, 0.4, 1).map((p) => [p.x, p.y, p.z]);
  };
  assert.deepEqual(run(), run());
});

test('frames: generated maps carry no frames', () => {
  const map = liveMap(decodeMap(saved.bytes));
  assert.equal(map.frames, undefined);
  assert.ok(map.boxes.every((b) => b.fr === undefined && b.kind !== undefined) && KIND.WALL !== undefined);
});
