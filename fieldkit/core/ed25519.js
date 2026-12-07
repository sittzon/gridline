// Ed25519 signatures (RFC 8032) and SHA-512 (FIPS 180-4) in plain JavaScript, for a page that can't use
// crypto.subtle: it exists only on secure pages (https, localhost), and a game on a LAN is often served over plain
// http. Signing only: verifying is the server's, which has Node's crypto. BigInt throughout - slow next to native
// code (a signature takes a few milliseconds on a desktop, some tens on a phone), fine for one per connection.
// Not constant-time: a key on a player's own device signing their own logins, not a server's secret.
//
//   publicKey(seed)          32-byte seed -> 32-byte public key
//   sign(seed, msg)          -> 64-byte signature of msg (Uint8Array)
//   sha512(bytes)            -> 64-byte digest
//   keyPair(seed?)           { seed, publicKey } (a fresh seed from crypto.getRandomValues, which every page has)

// ---- SHA-512: its constants worked out rather than typed in (the first 64 bits of the fractional parts of the
// square roots of the first 8 primes and the cube roots of the first 80)
const M64 = (1n << 64n) - 1n;
function iroot(n, k) {   // floor of n's k-th root, by Newton's method
  let x = 1n << (BigInt(n.toString(2).length) / k + 1n);
  for (;;) { const y = ((k - 1n) * x + n / x ** (k - 1n)) / k; if (y >= x) return x; x = y; }
}
const PRIMES = []; for (let n = 2; PRIMES.length < 80; n++) if (PRIMES.every((p) => n % p)) PRIMES.push(n);
const H0 = PRIMES.slice(0, 8).map((p) => iroot(BigInt(p) << 128n, 2n) & M64);
const K = PRIMES.map((p) => iroot(BigInt(p) << 192n, 3n) & M64);
const rotr = (x, n) => ((x >> n) | (x << (64n - n))) & M64;

export function sha512(msg) {
  const len = msg.length, padded = new Uint8Array(((len + 17 + 127) >> 7) << 7);
  padded.set(msg); padded[len] = 0x80;
  const bits = BigInt(len) * 8n;
  for (let i = 0; i < 16; i++) padded[padded.length - 1 - i] = Number((bits >> BigInt(8 * i)) & 0xffn);
  const H = H0.slice(), W = new Array(80);
  const dv = new DataView(padded.buffer);
  for (let o = 0; o < padded.length; o += 128) {
    for (let t = 0; t < 16; t++) W[t] = (BigInt(dv.getUint32(o + t * 8)) << 32n) | BigInt(dv.getUint32(o + t * 8 + 4));
    for (let t = 16; t < 80; t++) {
      const s0 = rotr(W[t - 15], 1n) ^ rotr(W[t - 15], 8n) ^ (W[t - 15] >> 7n);
      const s1 = rotr(W[t - 2], 19n) ^ rotr(W[t - 2], 61n) ^ (W[t - 2] >> 6n);
      W[t] = (W[t - 16] + s0 + W[t - 7] + s1) & M64;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let t = 0; t < 80; t++) {
      const S1 = rotr(e, 14n) ^ rotr(e, 18n) ^ rotr(e, 41n), ch = (e & f) ^ (~e & M64 & g);
      const t1 = (h + S1 + ch + K[t] + W[t]) & M64;
      const S0 = rotr(a, 28n) ^ rotr(a, 34n) ^ rotr(a, 39n), maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) & M64;
      h = g; g = f; f = e; e = (d + t1) & M64; d = c; c = b; b = a; a = (t1 + t2) & M64;
    }
    const v = [a, b, c, d, e, f, g, h];
    for (let i = 0; i < 8; i++) H[i] = (H[i] + v[i]) & M64;
  }
  const out = new Uint8Array(64);
  for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) out[i * 8 + j] = Number((H[i] >> BigInt(56 - 8 * j)) & 0xffn);
  return out;
}

// ---- the curve: twisted Edwards, a = -1, over p = 2^255 - 19, points in extended coordinates (X, Y, Z, T)
const P = (1n << 255n) - 19n;
const L = (1n << 252n) + 27742317777372353535851937790883648493n;
const mod = (a, m = P) => { const r = a % m; return r < 0n ? r + m : r; };
function pow(b, e) { let r = 1n; b = mod(b); while (e > 0n) { if (e & 1n) r = r * b % P; b = b * b % P; e >>= 1n; } return r; }
const inv = (a) => pow(a, P - 2n);
const D = mod(-121665n * inv(121666n));
const D2 = mod(2n * D);
const BX = 15112221349535400772501151409588531511454012693041857206046113283949847762202n;
const BY = 46316835694926478169428394003475163141307993866256225615783033603165251855960n;
const BASE = [BX, BY, 1n, mod(BX * BY)];

function add([X1, Y1, Z1, T1], [X2, Y2, Z2, T2]) {
  const A = mod((Y1 - X1) * (Y2 - X2)), B = mod((Y1 + X1) * (Y2 + X2)), C = mod(T1 * D2 * T2), Dd = mod(2n * Z1 * Z2);
  const E = B - A, F = Dd - C, G = Dd + C, H = B + A;
  return [mod(E * F), mod(G * H), mod(F * G), mod(E * H)];
}
function mul(n, pt) {   // double and add over the bits of n
  let r = [0n, 1n, 1n, 0n];
  for (let q = pt; n > 0n; n >>= 1n, q = add(q, q)) if (n & 1n) r = add(r, q);
  return r;
}
function encode([X, Y, Z]) {
  const zi = inv(Z), x = mod(X * zi), y = mod(Y * zi);
  const out = leBytes(y, 32);
  if (x & 1n) out[31] |= 0x80;
  return out;
}
function leBytes(n, len) { const out = new Uint8Array(len); for (let i = 0; i < len; i++) { out[i] = Number(n & 0xffn); n >>= 8n; } return out; }
function leNum(b) { let n = 0n; for (let i = b.length - 1; i >= 0; i--) n = (n << 8n) | BigInt(b[i]); return n; }
const cat = (...parts) => { const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0)); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out; };

function expand(seed) {
  if (!(seed instanceof Uint8Array) || seed.length !== 32) throw new Error('an Ed25519 seed is 32 bytes');
  const h = sha512(seed), a = h.slice(0, 32);
  a[0] &= 248; a[31] &= 127; a[31] |= 64;
  const s = leNum(a);
  return { s, prefix: h.slice(32), A: encode(mul(s, BASE)) };
}

export function publicKey(seed) { return expand(seed).A; }

export function sign(seed, msg) {
  const { s, prefix, A } = expand(seed);
  const r = mod(leNum(sha512(cat(prefix, msg))), L);
  const R = encode(mul(r, BASE));
  const k = mod(leNum(sha512(cat(R, A, msg))), L);
  return cat(R, leBytes(mod(r + k * s, L), 32));
}

export function keyPair(seed = null) {
  if (!seed) { seed = new Uint8Array(32); globalThis.crypto.getRandomValues(seed); }
  return { seed, publicKey: publicKey(seed) };
}
