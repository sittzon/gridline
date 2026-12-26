// Where the scenery past the edge stands (shared/placement.js): worked out once by the server and sent beside the map
// (server/maps.js, /maps/<hash>.scenery). The page must play the same on what it's sent as on what it works out itself.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { liveMap } from '../shared/map.js';
import { decodeMap, encodeMap } from '../shared/mapfile.js';
import { levelDefinition } from '../shared/levels.js';
import { mapPath, sceneryPath } from '../shared/protocol.js';
import { placeScenery, settleScenery, skyHeight } from '../shared/placement.js';
import { MapFiles } from '../server/maps.js';
import { armourBout, tankAt } from '../shared/armour.js';
import { carrierAt } from '../shared/carrier.js';
import { craftAt, troopAt } from '../shared/landing.js';
import { flaresAt } from '../shared/flares.js';
import { fightKill, fightPlan, jetIn } from '../shared/dogfight.js';

const files = new MapFiles();   // (one map a biome, each built once)
const maps = ['1337', '18', '42', '99', '20'].map((lv) => files.build(levelDefinition(lv)).file);

test('the places are data alone, and come out of the file as they went in', () => {
  for (const f of maps) {
    const map = liveMap(decodeMap(f.bytes)), trees = map.skirt.trees, S = placeScenery(map);
    assert.equal(map.skirt.trees, trees, 'the map is left as it was');
    const sent = encodeMap(S);   // (throws for anything that isn't data: a function, the map itself)
    assert.ok(sent.length < 80000, `${sent.length} bytes`);
    assert.deepStrictEqual(decodeMap(sent), S);
  }
});

test('put to use on the map, what was sent moves as what was worked out there', () => {
  for (const f of maps) {
    const a = liveMap(decodeMap(f.bytes)), b = liveMap(decodeMap(f.bytes)), A = placeScenery(a), B = decodeMap(encodeMap(placeScenery(b)));
    settleScenery(a, A); settleScenery(b, B);
    assert.deepStrictEqual(b.skirt.trees, a.skirt.trees);
    assert.equal(skyHeight(b, B), skyHeight(a, A));
    // every rule that looks at the ground as its piece moves finds it
    for (const t of [40, 200, 333]) {
      if (A.armour) assert.deepEqual(tankAt(B.armour, 0, 1, t, armourBout(B.armour, 2)), tankAt(A.armour, 0, 1, t, armourBout(A.armour, 2)));
      assert.deepEqual(flaresAt(B.flares, t), flaresAt(A.flares, t));
      const fight = (F) => { const P = fightPlan(F, 3), K = fightKill(F, P, () => true); return [K, jetIn(F, P, K, 0, t / 4), jetIn(F, P, K, 1, t / 4)]; };
      assert.deepEqual(fight(B.dogfight), fight(A.dogfight));
      A.carriers.forEach((C, i) => assert.deepEqual(carrierAt(B.carriers[i], t), carrierAt(C, t)));
      A.landing.forEach((L, i) => L && assert.deepEqual([craftAt(B.landing[i], 0, t), troopAt(B.landing[i], 0, 1, t)], [craftAt(L, 0, t), troopAt(L, 0, 1, t)]));
    }
  }
});

test('places that could not be worked out are tried again, but not at every request', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1e12 });
  t.mock.method(console, 'warn', () => {});
  const file = { bytes: new Uint8Array(8) };   // (no map: the worker throws)
  const first = files.scenery(file);
  assert.equal(await first, null);
  t.mock.timers.tick(29000);
  assert.equal(files.scenery(file), first, 'the same answer for a while');
  file.bytes = maps.at(-1).bytes;
  t.mock.timers.tick(1000);
  assert.ok((await files.scenery(file))?.bytes.length > 1000, 'then worked out');
});

test('the server sends them beside the map, worked out once for everyone', async () => {
  const f = maps.at(-1), server = createServer((req, res) => files.serve(req, res, new URL(req.url, 'http://x').pathname, {}));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const at = `http://127.0.0.1:${server.address().port}`;
  try {
    const [one, two] = await Promise.all([fetch(at + sceneryPath(f.hash)), fetch(at + sceneryPath(f.hash))]);
    assert.equal(one.status, 200); assert.equal(one.headers.get('cache-control'), 'no-store', 'named by its map, not by its contents');
    const bytes = new Uint8Array(await one.arrayBuffer());
    assert.deepEqual(new Uint8Array(await two.arrayBuffer()), bytes);
    assert.equal(files.scenery(f), files.scenery(f), 'one worker');
    assert.deepStrictEqual(decodeMap(bytes), placeScenery(liveMap(decodeMap(f.bytes))));
    assert.match((await fetch(at + mapPath(f.hash))).headers.get('cache-control'), /immutable/);
    assert.equal((await fetch(at + sceneryPath('0'.repeat(24)))).status, 404);
  } finally { server.close(); }
});
