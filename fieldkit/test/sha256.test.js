// SHA-256 in plain JavaScript (fieldkit/core/sha256.js) against Node's own, at every length round a block's edge and on something large
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { sha256, sha256Hex } from '../core/sha256.js';

const theirs = (b) => createHash('sha256').update(b).digest('hex');
test('sha256: the same as Node’s, at every length to 200 bytes and at 3 MB', () => {
  const some = Uint8Array.from({ length: 3e6 }, (_, i) => (i * 2654435761) >>> 13);
  for (let n = 0; n <= 200; n++) assert.equal(sha256Hex(some.subarray(n, 2 * n)), theirs(some.subarray(n, 2 * n)), `${n} bytes`);
  assert.equal(sha256Hex(some), theirs(some));
  assert.equal(sha256(new Uint8Array(0)).length, 32);
});
