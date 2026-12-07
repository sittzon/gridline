// fieldkit/core/ed25519.js against Node's own crypto: SHA-512 digests, public keys and signatures byte for byte
// (Ed25519 signatures are deterministic), and Node verifying what it signs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, createPrivateKey, createPublicKey, sign as nodeSign, verify, randomBytes } from 'node:crypto';
import { sha512, publicKey, sign, keyPair } from '../core/ed25519.js';

const PKCS8 = Buffer.from('302e020100300506032b657004220420', 'hex');   // an Ed25519 private key's DER, before its seed
const nodeKey = (seed) => createPrivateKey({ key: Buffer.concat([PKCS8, Buffer.from(seed)]), format: 'der', type: 'pkcs8' });
const rawPublic = (key) => Buffer.from(createPublicKey(key).export({ format: 'jwk' }).x, 'base64url');

test('sha512 matches Node at every padding boundary', () => {
  for (const n of [0, 1, 55, 111, 112, 127, 128, 129, 239, 240, 1000]) {
    const b = randomBytes(n);
    assert.equal(Buffer.from(sha512(b)).toString('hex'), createHash('sha512').update(b).digest('hex'), `${n} bytes`);
  }
});

test('RFC 8032 test vector 1', () => {
  const seed = Buffer.from('9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60', 'hex');
  assert.equal(Buffer.from(publicKey(seed)).toString('hex'), 'd75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a');
  assert.equal(Buffer.from(sign(seed, new Uint8Array(0))).toString('hex'),
    'e5564300c360ac729086e2cc806e828a84877f1eb8e5d974d873e065224901555fb8821590a33bacc61e39701cf9b46bd25bf5f0595bbe24655141438e7a100b');
});

test('keys and signatures match Node, and Node verifies them', () => {
  for (let i = 0; i < 12; i++) {
    const { seed, publicKey: pub } = keyPair(), key = nodeKey(seed), msg = randomBytes(i * 37);
    assert.deepEqual(Buffer.from(pub), rawPublic(key));
    const sig = sign(seed, msg);
    assert.deepEqual(Buffer.from(sig), nodeSign(null, msg, key));
    assert.ok(verify(null, msg, createPublicKey(key), sig));
  }
});
