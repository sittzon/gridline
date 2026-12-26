// The alpine maps' hydro dam (shared/dam.js): on every alpine map and no other, across the valley past the combat
// area behind one HQ, its toe out past the line, its crest a valley's width; its reservoir behind it, never toward the map.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMap } from '../shared/mapgen.js';
import { biomeOf } from '../shared/biomes.js';
import { damSite, lakeStrips, DAM } from '../shared/dam.js';

const alpine = [];
for (let s = 1; s <= 100 && alpine.length < 6; s++) if (/^alpine/.test(biomeOf(s))) alpine.push(s);

test('the dam: alpine maps only', () => {
  assert.equal(damSite(createMap(1337)), null, 'none in the countryside');
  assert.equal(damSite(createMap(42)), null, 'none on the archipelago');
});

test('it closes the valley past the combat area, its reservoir behind it', () => {
  for (const seed of alpine) {
    const map = createMap(seed), D = damSite(map);
    assert.ok(D, `${seed}: a dam`);
    const H = D.crest - D.floor, toe = Math.abs(D.x) - (DAM.crestW + DAM.slope * (H - 6));
    assert.ok(H >= DAM.H[0] && H <= DAM.H[1], `${seed}: ${H.toFixed(0)} m tall`);
    assert.ok(toe >= map.playBound + DAM.clear - 0.5, `${seed}: its toe ${toe.toFixed(0)} past the line at ${map.playBound}`);
    assert.ok(D.zR - D.zL >= DAM.wMin && D.zR - D.zL <= DAM.wMax + 2 * DAM.key + DAM.block, `${seed}: ${D.zR - D.zL} m along its crest`);
    // the valley's walls stand at its ends: the ground there reaches the crest
    for (const z of [D.zL + DAM.key, D.zR - DAM.key]) assert.ok(map.heightAt(D.x, z) >= D.crest - 6, `${seed}: its end at ${z} meets the slope`);
    assert.ok(D.blocks.filter((b) => b.spill).length === DAM.spill, `${seed}: a spillway of ${DAM.spill} sections`);
    const S = lakeStrips(map, D);
    assert.ok(S.length > 5, `${seed}: a reservoir`);
    for (const r of S) assert.ok(Math.min(Math.abs(r.x0), Math.abs(r.x1)) >= Math.abs(D.x) - 0.01 && Math.sign(r.x0 + r.x1) === D.side, `${seed}: water only behind the dam`);
  }
});

test('the dam is solid: its colliders stop shots, and soldiers and vehicles with them', () => {
  const map = createMap(alpine[0]), D = map.dam;
  assert.ok(D && map.boxes.some((b) => b.dam), 'its colliders are in the live map');
  // a shot along the valley toward the dam, from its downstream side, at mid-height: stopped at the face
  const mid = (D.crest + D.floor) / 2, x0 = D.x - D.side * 200;
  const hit = map.raycast(x0, mid, D.deepZ, D.side, 0, 0, 400);
  assert.ok(hit.box?.dam, `a shot hits it (${hit.kind})`);
  const face = DAM.crestW + DAM.slope * (D.crest - mid - 6);
  assert.ok(Math.abs(Math.abs(x0 + D.side * hit.t - D.x) - face) < 1.6, 'at its downstream face');
  // a box query at the crest finds it; one well in front of its toe doesn't
  assert.ok(map.queryBoxes(D.x - 1, D.crest - 2, D.deepZ - 1, D.x + 1, D.crest - 1, D.deepZ + 1, []).some((b) => b.dam));
  const toe = D.x - D.side * (DAM.crestW + DAM.slope * (D.crest - D.floor) + 5), zs = D.deepZ + 35;   // (beside the powerhouse, which stands out there)
  assert.ok(!map.queryBoxes(toe - 1, D.floor, zs - 1, toe + 1, D.floor + 2, zs + 1, []).some((b) => b.dam), 'nothing out in front of its toe');
  // the powerhouse is solid too
  assert.ok(map.queryBoxes(D.house.x - 1, D.house.y + 5, D.house.z - 1, D.house.x + 1, D.house.y + 6, D.house.z + 1, []).some((b) => b.dam), 'the powerhouse');
});
