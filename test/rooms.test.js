// What lies and hangs in the rooms (public/js/rooms.js): the same for everyone, and nothing of it big enough to hide anybody
import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
const root = fileURLToPath(new URL('..', import.meta.url)).replace(/\/$/, '');
registerHooks({ resolve: (s, c, next) => next(/^\/(fieldkit|shared)\//.test(s) ? pathToFileURL(root + s).href : s, c) });
const { roomBits, LOW, OFF } = await import('../public/js/rooms.js');
const { readSavedMap } = await import('../server/library.js');
const { decodeMap } = await import('../shared/mapfile.js');
const { liveMap, createMap } = await import('../shared/map.js').then(async (m) => ({ ...m, ...(await import('../shared/mapgen.js')) }));
const { toLocalX, toLocalZ } = await import('../shared/frames.js');
const log = console.log; console.log = () => {};
const maps = ['map:opus-crossing', 'map:hillside'].map((k) => liveMap(decodeMap(readSavedMap(k).bytes))).concat([createMap(24), createMap(99)]); console.log = log;
const S = 20, TOPS = /table|bed|stove|workbench/;

const inHouse = (map, b) => { const f = b.fr === undefined ? null : map.frames[b.fr]; return (map.props || []).filter((p) => { const x = f ? toLocalX(f, p.x, p.z) : p.x, z = f ? toLocalZ(f, p.x, p.z) : p.z; return x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1; }); };

test('rooms are lived in, the same for everyone; on the floor things lie low, on the walls close', () => {
  let n = 0, houses = 0, most = 0;
  for (const map of maps) for (const b of map.buildings) {
    const vis = new Uint8Array(map.boxes.length).fill(1); for (const id of map.dormant || []) vis[id] = 0;
    const props = inHouse(map, b), D = roomBits(map, b, vis, props); if (!D) continue;
    houses++; n += D.length / S; most = Math.max(most, D.length / S); assert.deepEqual(roomBits(map, b, vis, props), D); assert.ok(D.every(Number.isFinite));
    const f = b.fr === undefined ? null : map.frames[b.fr], t = b.t || 0.4;
    for (let o = 0; o < D.length; o += S) {
      const X = D[o + 12], Y = D[o + 13], Z = D[o + 14], x = f ? toLocalX(f, X, Z) : X, z = f ? toLocalZ(f, X, Z) : Z, tall = Math.abs(D[o + 1]) + Math.abs(D[o + 5]) + Math.abs(D[o + 9]), fl = Math.max(0, Math.floor((Y - b.y0 - 0.2) / 3.2));
      assert.ok(b.rooms.some((R) => x > R.x0 - 0.01 && x < R.x1 + 0.01 && z > R.z0 - 0.01 && z < R.z1 + 0.01), `outside its rooms: ${b.id} ${x} ${z} mat ${D[o + 19]} up ${Y - b.y0} ${JSON.stringify(b.rooms)} ${JSON.stringify(props.filter((p) => Math.hypot(p.x - X, p.z - Z) < 1.5).map((p) => [p.t, p.x, p.z, p.yaw]))}`);
      const up = Y + tall / 2 - (fl ? b.y0 + 3.2 * fl + 0.25 : b.y0 + 0.05), edge = Math.min(x - b.x0 - t, b.x1 - t - x, z - b.z0 - t, b.z1 - t - z, ...(b.rooms || []).filter((R) => x > R.x0 - 0.01 && x < R.x1 + 0.01 && z > R.z0 - 0.01 && z < R.z1 + 0.01).flatMap((R) => [x - R.x0, R.x1 - x, z - R.z0, R.z1 - z]));
      assert.ok(up < LOW || edge < OFF || props.some((p) => TOPS.test(p.t) && Math.hypot(p.x - X, p.z - Z) < 1.3), `${up} up, ${edge} from a wall: ${b.id}`);
    }
  }
  assert.ok(houses > 60 && n / houses > 60 && most < 1200, `${houses} houses, ${n / houses} a house, ${most} the most`);
});

test('a wall shot away takes what hung on it, a floor what lay on it', () => {
  const map = maps[0], b = map.buildings.find((q) => q.cond !== 2 && !q.barn && (q.storeys || 1) > 1 && q.slabIds?.length), vis = new Uint8Array(map.boxes.length).fill(1), props = inHouse(map, b), all = roomBits(map, b, vis, props).length;
  for (const id of b.wallIds) vis[id] = 0; const bare = roomBits(map, b, vis, props).length; assert.ok(bare < all);
  for (const id of b.slabIds) vis[id] = 0; assert.ok(roomBits(map, b, vis, props).length < bare);
});
