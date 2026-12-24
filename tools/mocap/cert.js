// Makes a self-signed certificate with Node's crypto only (no openssl needed). From the laser-hunt project.
// Phones only allow camera access on https pages, so the phone page is served over https with this.
import { generateKeyPairSync, randomBytes, sign } from 'node:crypto';

const len = (n) => {
  if (n < 128) return Buffer.from([n]);
  const b = [];
  for (; n > 0; n >>= 8) b.unshift(n & 255);
  return Buffer.from([0x80 | b.length, ...b]);
};
const tlv = (tag, ...parts) => { const body = Buffer.concat(parts); return Buffer.concat([Buffer.from([tag]), len(body.length), body]); };
const seq = (...p) => tlv(0x30, ...p);
const set = (...p) => tlv(0x31, ...p);
const int = (buf) => tlv(0x02, buf[0] & 0x80 ? Buffer.concat([Buffer.from([0]), buf]) : buf);
const oid = (s) => {
  const [a, b, ...rest] = s.split('.').map(Number);
  const out = [a * 40 + b];
  for (let v of rest) {
    const enc = [v & 127];
    for (v >>= 7; v > 0; v >>= 7) enc.unshift(0x80 | (v & 127));
    out.push(...enc);
  }
  return tlv(0x06, Buffer.from(out));
};
const time = (d) => tlv(0x17, Buffer.from(d.toISOString().replace(/[-:T]/g, '').slice(2, 14) + 'Z'));

/** @param {string[]} ips addresses to list in subjectAltName */
export function makeCert(ips = []) {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const ecdsaSha256 = seq(oid('1.2.840.10045.4.3.2'));
  const name = seq(set(seq(oid('2.5.4.3'), tlv(0x0c, Buffer.from('Gridline mocap (local)')))));
  const serial = randomBytes(12); serial[0] = serial[0] & 0x7f | 0x40;   // positive, and never a leading zero: DER forbids the padding, and OpenSSL refused one certificate in 256
  const now = Date.now();
  const san = seq(
    tlv(0x82, Buffer.from('localhost')),
    ...ips.map((ip) => tlv(0x87, Buffer.from(ip.split('.').map(Number)))),
  );
  const tbs = seq(
    tlv(0xa0, int(Buffer.from([2]))),
    int(serial),
    ecdsaSha256,
    name,
    seq(time(new Date(now - 86400e3)), time(new Date(now + 365 * 86400e3))),
    name,
    publicKey.export({ type: 'spki', format: 'der' }),
    tlv(0xa3, seq(seq(oid('2.5.29.17'), tlv(0x04, san)))),
  );
  const sig = sign('sha256', tbs, privateKey);
  const der = seq(tbs, ecdsaSha256, tlv(0x03, Buffer.from([0]), sig));
  const pem = `-----BEGIN CERTIFICATE-----\n${der.toString('base64').match(/.{1,64}/g).join('\n')}\n-----END CERTIFICATE-----\n`;
  return { cert: pem, key: privateKey.export({ type: 'pkcs8', format: 'pem' }) };
}
