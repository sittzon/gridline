// SHA-256 (FIPS 180-4) in plain JavaScript, answered at once: crypto.subtle's is a promise and exists only on secure pages
// (https, localhost). In 32-bit integers, so a file of a few megabytes takes some tens of milliseconds.
//
//   sha256(bytes)      Uint8Array -> its 32-byte digest
//   sha256Hex(bytes)   the same in lower-case hex

// the constants worked out rather than typed in: the first 32 bits of the fractional parts of the square roots of the first 8 primes
// and the cube roots of the first 64 (a double holds them exactly enough: checked against Node's own in the test)
const PRIMES = []; for (let n = 2; PRIMES.length < 64; n++) if (PRIMES.every((p) => n % p)) PRIMES.push(n);
const frac = (x) => ((x - Math.floor(x)) * 4294967296) | 0;
const H0 = Int32Array.from(PRIMES.slice(0, 8), (p) => frac(Math.sqrt(p)));
// (engines' cube roots differ in the last digit: one Newton step from any of them lands on the same 32 bits)
const K = Int32Array.from(PRIMES, (p) => { let x = p ** (1 / 3); x -= (x * x * x - p) / (3 * x * x); return frac(x); });

export function sha256(msg) {
  const len = msg.length, H = H0.slice(), W = new Int32Array(64);
  const block = (d, o) => {
    for (let i = 0; i < 16; i++, o += 4) W[i] = (d[o] << 24) | (d[o + 1] << 16) | (d[o + 2] << 8) | d[o + 3];
    for (let i = 16; i < 64; i++) {
      const a = W[i - 15], b = W[i - 2];
      W[i] = (W[i - 16] + W[i - 7] + (((a >>> 7) | (a << 25)) ^ ((a >>> 18) | (a << 14)) ^ (a >>> 3)) + (((b >>> 17) | (b << 15)) ^ ((b >>> 19) | (b << 13)) ^ (b >>> 10))) | 0;
    }
    let a = H[0], b = H[1], c = H[2], e = H[4], f = H[5], g = H[6], h = H[7], p = H[3];
    for (let i = 0; i < 64; i++) {
      const t = (h + (((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7))) + ((e & f) ^ (~e & g)) + K[i] + W[i]) | 0;
      const u = ((((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10))) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      h = g; g = f; f = e; e = (p + t) | 0; p = c; c = b; b = a; a = (t + u) | 0;
    }
    H[0] += a; H[1] += b; H[2] += c; H[3] += p; H[4] += e; H[5] += f; H[6] += g; H[7] += h;
  };
  let o = 0;
  for (; o + 64 <= len; o += 64) block(msg, o);
  const rest = len - o, end = new Uint8Array(rest + 9 > 64 ? 128 : 64), bits = len * 8;
  end.set(msg.subarray(o)); end[rest] = 0x80;
  const dv = new DataView(end.buffer);
  dv.setUint32(end.length - 8, Math.floor(bits / 4294967296)); dv.setUint32(end.length - 4, bits >>> 0);
  for (let i = 0; i < end.length; i += 64) block(end, i);
  const out = new Uint8Array(32), od = new DataView(out.buffer);
  for (let i = 0; i < 8; i++) od.setInt32(i * 4, H[i]);
  return out;
}
export const sha256Hex = (bytes) => { let s = ''; for (const b of sha256(bytes)) s += (b < 16 ? '0' : '') + b.toString(16); return s; };
