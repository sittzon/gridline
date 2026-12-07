// The profile code (docs/profile-plan.md): what a player writes down or carries to another device to play as
// themselves there. 64 random bits shown as 13 characters of Crockford's base32 and a check character, in groups:
// K7QM-2XPA-9RTV-HC. The profile's key is made from the code (seedOf: SHA-512 of it, under a label), so the code is
// all there is to carry. Typing is forgiving: case, spaces and dashes don't matter, O reads as 0 and I / L as 1, and a
// typo is caught by the check character (31 in 32 of them) rather than giving someone else's profile.
// The same here, in the page (public/js/profile.js) and in the desktop app (electron/main.cjs).
import { sha512 } from '../fieldkit/core/ed25519.js';

const ALPHA = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';   // Crockford's base32: no I, L, O or U
export const CODE_BYTES = 8;
const enc = new TextEncoder();
const check = (bytes) => ALPHA[sha512(Uint8Array.from([0x67, 0x6c, ...bytes]))[0] & 31];

// 8 bytes -> 'K7QM-2XPA-9RTV-HC'
export function encodeCode(bytes) {
  let v = 0n; for (const b of bytes) v = (v << 8n) | BigInt(b);
  let s = ''; for (let i = 12; i >= 0; i--) s += ALPHA[Number((v >> BigInt(5 * i)) & 31n)];
  s += check(bytes);
  return `${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8, 12)}-${s.slice(12)}`;
}

// whatever was typed or scanned -> the 8 bytes, or null if it isn't a code (or its check character doesn't match)
export function parseCode(text) {
  const s = String(text ?? '').toUpperCase().replace(/[\s\-_.]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  if (s.length !== 14 || [...s].some((c) => !ALPHA.includes(c))) return null;
  let v = 0n; for (const c of s.slice(0, 13)) v = (v << 5n) | BigInt(ALPHA.indexOf(c));
  if (v >> 64n) return null;
  const bytes = new Uint8Array(CODE_BYTES);
  for (let i = CODE_BYTES - 1; i >= 0; i--) { bytes[i] = Number(v & 0xffn); v >>= 8n; }
  return check(bytes) === s[13] ? bytes : null;
}

// the code written the one way it's shown, or null
export const normalCode = (text) => { const b = parseCode(text); return b ? encodeCode(b) : null; };

export function newCode() { const b = new Uint8Array(CODE_BYTES); globalThis.crypto.getRandomValues(b); return encodeCode(b); }

// the profile's 32-byte key seed made from its code
export function seedOf(code) {
  const b = parseCode(code);
  if (!b) throw new Error('not a profile code');
  return sha512(Uint8Array.from([...enc.encode('gridline-profile\n'), ...b])).slice(0, 32);
}
