// The archipelago's container port (shared/port.js): behind one HQ past the skirt, out of reach; its cranes' spreaders
// work ship to quay on the clock without jumping.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMap } from '../shared/mapgen.js';
import { portSite, spreaderAt, PORT } from '../shared/port.js';

test('a port on the archipelago, behind an HQ, out of reach, stacked', () => {
  for (const seed of [42, 1, 5, 8]) {
    const map = createMap(seed), Q = portSite(map);
    assert.ok(Q, `${seed}: a port`);
    assert.ok(Math.abs(Q.shipX) - 16 > map.hardBound, `${seed}: its ship out of reach`);
    assert.ok(map.hqs.some((h) => Math.sign(h.x) === Q.side), `${seed}: behind an HQ`);
    assert.ok(Q.stacks.length > 1000 && Q.deck.length > 100, `${seed}: containers (${Q.stacks.length} + ${Q.deck.length})`);
  }
  assert.equal(portSite(createMap(1337)), null, 'none in the countryside');
});

test('a crane spreader: along its boom and down smoothly, loaded one way', () => {
  let prev = spreaderAt(0, 0), loaded = 0;
  for (let t = 0.25; t < PORT.cycle * 2; t += 0.25) {
    const s = spreaderAt(t, 0);
    assert.ok(Math.abs(s.out - prev.out) < 0.03 && Math.abs(s.down - prev.down) < 0.1, `smooth at ${t}`);
    if (s.load) loaded++;
    prev = s;
  }
  assert.ok(loaded > 0 && loaded < PORT.cycle * 2 * 4, 'loaded part of the time');
});
