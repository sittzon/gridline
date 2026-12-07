// Players' profiles (docs/profile-plan.md): a profile is an Ed25519 key pair made on the player's device; its public
// key (base64url, the `pid`) is who they are to this server, proven at every join by a signature
// (shared/protocol.js proofMessage, checkProof here). This server keeps a record per profile: when it was first and
// last seen, the names used, the device, and running totals summed from every finished session of the play history
// (server/history.js `onFinish` -> record). Each server keeps its own; nothing is sent anywhere else.
//
// On disk: <dir>/server.json (this server's id, which every proof is bound to) and <dir>/players/<pid>.json, each
// written whole to a temporary file and renamed over the old one, so a killed server leaves the old record or the
// new one, never half a file. PROFILES_DIR moves it (default profiles/ in the checkout; a Docker volume, since the
// container's root is read-only), PROFILES=0 turns the records off (proofs are still checked). A folder that can't be
// written turns them off too, loudly, rather than starting an empty store over the real one. A profile with under
// `throwaway` seconds of play that hasn't been back in `pruneDays` is forgotten (private tabs, one-off browsers).
import { readFileSync, writeFileSync, renameSync, mkdirSync, existsSync } from 'node:fs';
import { readdir, readFile, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { randomBytes, createPublicKey, verify } from 'node:crypto';
import { proofMessage } from '../shared/protocol.js';
import { playedOf } from './history.js';

const DAY = 86400000;
export const PID = /^[A-Za-z0-9_-]{43}$/;   // 32 bytes of public key, base64url
const MAX_NAMES = 10;
const r1 = (v) => Math.round(v * 10) / 10;

// a profile's signature of this server's challenge: true when it's theirs
export function checkProof(pid, serverId, nonce, sig) {
  if (!PID.test(pid) || !sig || sig.length !== 64) return false;
  try {
    const key = createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x: pid }, format: 'jwk' });
    return verify(null, proofMessage(serverId, nonce), key, sig);
  } catch { return false; }
}

export function createProfiles({ dir, enabled = true, log = console.log, now = () => Date.now(), pruneDays = 30, throwaway = 600 } = {}) {
  const cache = new Map();   // pid -> record (null: none on disk)
  let writable = enabled && !!dir, serverId = null;
  const players = dir ? join(dir, 'players') : null;
  if (writable) {
    try {
      mkdirSync(players, { recursive: true });
      const f = join(dir, 'server.json');
      if (existsSync(f)) serverId = JSON.parse(readFileSync(f, 'utf8')).id;
      if (typeof serverId !== 'string' || !serverId) { serverId = randomBytes(12).toString('base64url'); save(f, { id: serverId, made: now() }); }
    } catch (e) {
      writable = false; serverId = null;
      log(`[profiles] OFF: can't use ${dir} (${e.code || e.message}) - players' records won't be kept`);
    }
  }
  // (with no store, an id for this run: proofs still hold, bound to it)
  if (!serverId) serverId = randomBytes(12).toString('base64url');

  function save(file, obj) { writeFileSync(file + '.tmp', JSON.stringify(obj)); renameSync(file + '.tmp', file); }
  function load(pid) {
    if (cache.has(pid)) return cache.get(pid);
    let rec = null;
    if (writable) {
      const f = join(players, pid + '.json');
      if (existsSync(f)) {
        try { rec = JSON.parse(readFileSync(f, 'utf8')); }
        catch (e) { log(`[profiles] ${pid}: unreadable (${e.message}), kept as .bad`); try { renameSync(f, f + '.bad'); } catch { /* ignore */ } }
      }
    }
    cache.set(pid, rec);
    if (cache.size > 2000) cache.delete(cache.keys().next().value);   // (the oldest looked at)
    return rec;
  }
  const fresh = (pid, t) => ({
    pid, first: t, last: t, name: '', names: {}, device: null, form: null,
    sessions: 0, secs: 0, rounds: 0, wins: 0, losses: 0, draws: 0, left: 0,
    kills: 0, deaths: 0, score: 0, medals: 0, classSecs: [0, 0, 0], levels: {}, st: {}, best: { score: 0, kills: 0 },
  });

  return {
    get enabled() { return writable; },
    get serverId() { return serverId; },
    // a finished session of the play history (server/history.js): added to its profile's totals
    record(s) {
      if (!s || !PID.test(s.pid ?? '')) return;
      const t = s.end ?? now(), p = load(s.pid) ?? fresh(s.pid, s.start ?? t);
      p.first = Math.min(p.first, s.start ?? t); p.last = Math.max(p.last, t);
      if (s.name) {
        p.name = s.name; p.names[s.name] = t;
        const ns = Object.entries(p.names).sort((a, b) => b[1] - a[1]).slice(0, MAX_NAMES);
        p.names = Object.fromEntries(ns);
      }
      if (s.device) { p.device = s.device; p.form = s.form ?? p.form; }
      p.sessions++; p.secs += playedOf(s);   // (the time really played: server/history.js)
      for (const r of s.rounds || []) {
        p.rounds++;
        if (r.result === 'win') p.wins++; else if (r.result === 'loss') p.losses++; else if (r.result === 'draw') p.draws++; else p.left++;
        p.kills += r.kills || 0; p.deaths += r.deaths || 0; p.score += r.score || 0; p.medals += r.medals || 0;
        (r.classSecs || []).forEach((v, i) => { if (i < 3) p.classSecs[i] += v || 0; });
        if (r.level != null) p.levels[r.level] = (p.levels[r.level] || 0) + 1;
        for (const [k, v] of Object.entries(r.st || {})) p.st[k] = r1((p.st[k] || 0) + v);
        p.best.score = Math.max(p.best.score, r.score || 0); p.best.kills = Math.max(p.best.kills, r.kills || 0);
      }
      if (!(s.rounds?.length)) { p.kills += s.kills || 0; p.deaths += s.deaths || 0; p.score += s.score || 0; }   // (a session from before rounds were kept)
      cache.set(s.pid, p);
      if (!writable) return;
      try { save(join(players, s.pid + '.json'), p); }
      catch (e) { log(`[profiles] can't save ${s.pid} (${e.code || e.message})`); }
    },
    // the record as this server has it (null: never seen, or not kept here)
    get(pid) { return PID.test(pid ?? '') ? load(pid) : null; },
    // forget the throwaway profiles: little play, not back in a while. -> how many
    async prune() {
      if (!writable) return 0;
      const cut = now() - pruneDays * DAY;
      let n = 0;
      try {
        for (const f of await readdir(players)) {
          if (!f.endsWith('.json')) continue;
          try {
            const p = JSON.parse(await readFile(join(players, f), 'utf8'));
            if (p.secs < throwaway && p.last < cut) { await unlink(join(players, f)); cache.delete(p.pid); n++; }
          } catch { /* unreadable: left for a person to look at */ }
        }
      } catch (e) { log(`[profiles] prune failed (${e.code || e.message})`); }
      if (n) log(`[profiles] forgot ${n} throwaway profile(s)`);
      return n;
    },
  };
}
