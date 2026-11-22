// The secret behind /api/admin and /api/stats. A loopback address doesn't prove who's asking: behind a proxy on the
// same machine every player has one. It's ADMIN_TOKEN, else the file .admin-token in the checkout (gitignored,
// readable by its owner only), which the server makes on its first start and the commander reads.
import { readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const TOKEN_FILE = fileURLToPath(new URL('../.admin-token', import.meta.url));
const usable = (t) => /^[\w.~+/=-]{16,256}$/.test(t);   // long enough, and fit for a header

// the secret as it stands, or null
export function readAdminToken({ env = process.env, file = TOKEN_FILE } = {}) {
  let token = env.ADMIN_TOKEN;
  if (!token) try { token = readFileSync(file, 'utf8').trim(); } catch { return null; }
  return usable(token) ? token : null;
}

// the server's: made if there is none. null: there's nowhere to keep one (a read-only container), so admin is off.
export function ensureAdminToken({ env = process.env, file = TOKEN_FILE, log = console.log } = {}) {
  if (env.ADMIN_TOKEN && !usable(env.ADMIN_TOKEN)) throw new Error('ADMIN_TOKEN: 16-256 letters, digits or . _ ~ + / = -');
  if (!env.ADMIN_TOKEN) {
    try { writeFileSync(file, `${randomBytes(32).toString('base64url')}\n`, { flag: 'wx', mode: 0o600 }); }
    catch (e) { if (e.code !== 'EEXIST') { log(`[admin] off: can't write ${file} (${e.code}); set ADMIN_TOKEN to turn it on`); return null; } }
  }
  const token = readAdminToken({ env, file });
  if (!token) log(`[admin] off: no usable secret in ${file}; delete it and restart`);
  return token;
}
