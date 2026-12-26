// The alpine maps' radio telescope (shared/telescope.js): up on a summit past the skirt, out of anyone's reach; it
// slews between targets on the clock, holding each a while, always above the horizon.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMap } from '../shared/mapgen.js';
import { telescopeSite, pointing, TELESCOPE } from '../shared/telescope.js';

test('a telescope on every alpine map, high up past the skirt', () => {
  for (const seed of [18, 20]) {
    const map = createMap(seed), S = telescopeSite(map);
    assert.ok(S, `${seed}: a telescope`);
    assert.ok(Math.abs(S.z) > map.hardBound + 20, `${seed}: out of reach`);
    assert.ok(S.y > S.foot && S.y - S.foot < 40, `${seed}: its pad no taller than 40 m`);
    assert.ok(S.y > map.hqs.reduce((m, h) => Math.max(m, h.y), 0) + 30, `${seed}: up on high ground`);
  }
  assert.equal(telescopeSite(createMap(1337)), null, 'none in the countryside');
});

test('its pointing: held, then eased to the next target, above the horizon', () => {
  const T = TELESCOPE;
  assert.deepEqual(pointing(1), pointing(T.hold - 1), 'held');
  let last = pointing(0);
  for (let t = 0.5; t < 3 * (T.hold + T.slew); t += 0.5) {
    const p = pointing(t);
    assert.ok(p.el > 0.3 && p.el < 1.35, `above the horizon at ${t}`);
    let da = Math.abs(p.az - last.az) % (Math.PI * 2); if (da > Math.PI) da = Math.PI * 2 - da;
    assert.ok(da < 0.35 && Math.abs(p.el - last.el) < 0.1, `no jump at ${t}`);
    last = p;
  }
});
