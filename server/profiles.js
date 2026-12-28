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
import { proofMessage, moveMessage } from '../shared/protocol.js';
import { playedOf } from './history.js';
import { isOwnMap } from '../shared/levels.js';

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

// an earlier key's signature handing its record on to the player's new key (shared/protocol.js moveMessage)
export function checkMove(from, to, sig) {
  if (!PID.test(from) || !PID.test(to) || from === to || !sig || sig.length !== 64) return false;
  try { return verify(null, moveMessage(to), createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x: from }, format: 'jwk' }), sig); }
  catch { return false; }
}

// The profile document: what the player has chosen, which follows them between devices through the servers they
// play on (each field with when it was last changed; the newest wins). What a field may hold:
const DOC = {
  name: (v) => typeof v === 'string' && v.length <= 16,
  cls: (v) => Number.isInteger(v) && v >= 0 && v <= 2,
  prim: (v) => Array.isArray(v) && v.length <= 3 && v.every((x) => Number.isInteger(x) && x >= 0 && x < 32),
  att: (v) => Array.isArray(v) && v.length <= 16 && v.every((x) => Number.isInteger(x) && x >= 0 && x < 256),
  hidden: (v) => typeof v === 'boolean',   // appear offline: friends don't see this player on
  // friends (step 3): { pid: [name, time, state] }, state FRIEND (want to be friends: theirs too makes it mutual),
  // NONE (removed, or a request declined) or BLOCKED; merged entry by entry, the newer kept
  friends: (v) => !!v && typeof v === 'object' && !Array.isArray(v),
};
export const FRIEND = 1, NONE = 0, BLOCKED = 2, MAX_FRIENDS = 200;
// the four hex characters shown after a name (Magnus·a3f9): the key's first two bytes, as the client shows them
export const tagOf = (pid) => Buffer.from(pid, 'base64url').subarray(0, 2).toString('hex');
const cleanFriends = (v, now) => {
  const out = {};
  for (const [pid, e] of Object.entries(v || {}).slice(0, MAX_FRIENDS * 2)) {
    if (PID.test(pid) && Array.isArray(e) && e.length === 3 && typeof e[0] === 'string' && e[0].length <= 16 && Number.isFinite(e[1]) && e[1] > 0 && e[1] <= now + 60000 && [NONE, FRIEND, BLOCKED].includes(e[2])) out[pid] = [e[0], e[1], e[2]];
  }
  return out;
};
// one field of two documents together: the newer; friends entry by entry
function mergeField(k, a, b) {
  if (!a) return b; if (!b) return a;
  if (k !== 'friends') return b[1] > a[1] ? b : a;
  const m = { ...a[0] };
  for (const [pid, e] of Object.entries(b[0])) if (!m[pid] || e[1] > m[pid][1]) m[pid] = e;
  return [m, Math.max(a[1], b[1])];
}
// doc, as sent (JSON, or parsed) -> its valid fields as { field: [value, time] } (times past now + a minute refused)
export function cleanDoc(raw, now = Date.now()) {
  let d = raw;
  if (typeof d === 'string') { if (d.length > 4096) return {}; try { d = JSON.parse(d); } catch { return {}; } }
  const out = {};
  if (!d || typeof d !== 'object') return out;
  for (const [k, ok] of Object.entries(DOC)) {
    const f = d[k];
    if (Array.isArray(f) && f.length === 2 && Number.isFinite(f[1]) && f[1] > 0 && f[1] <= now + 60000 && ok(f[0])) out[k] = [k === 'friends' ? cleanFriends(f[0], now) : f[0], f[1]];
  }
  return out;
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
    if (rec && !indexed.has(pid)) index(rec);
    if (cache.size > 2000) cache.delete(cache.keys().next().value);   // (the oldest looked at)
    return rec;
  }
  const fresh = (pid, t) => ({
    pid, first: t, last: t, name: '', names: {}, device: null, form: null,
    sessions: 0, secs: 0, rounds: 0, wins: 0, losses: 0, draws: 0, left: 0,
    kills: 0, deaths: 0, score: 0, medals: 0, classSecs: [0, 0, 0], levels: {}, st: {}, best: { score: 0, kills: 0 },
  });

  // in memory, from every record (the scan at start and each day: prune) and kept up as they change: who asks whom
  // (requests come to a player whatever server the asker played on last), the tags, the invite tokens
  const wants = new Map(), tags = new Map(), called = new Map(), invites = new Map(), indexed = new Map();   // indexed: pid -> what it put in
  const addTo = (m, k, v) => { let s = m.get(k); if (!s) m.set(k, (s = new Set())); s.add(v); };
  function unindex(pid) {
    const was = indexed.get(pid); if (!was) return;
    for (const t of was.wants) wants.get(t)?.delete(pid);
    if (was.tag) tags.get(was.tag)?.delete(pid);
    if (was.name) { const s = called.get(was.name); s?.delete(pid); if (!s?.size) called.delete(was.name); }
    for (const k of was.invites) invites.delete(k);
    indexed.delete(pid);
  }
  function index(p) {
    if (!p?.pid) return;
    unindex(p.pid);
    if (p.movedTo) return;
    const was = { wants: [], tag: tagOf(p.pid), name: nameKey(p.name || p.doc?.name?.[0]), invites: Object.keys(p.invites || {}) };
    for (const [t, e] of Object.entries(p.doc?.friends?.[0] || {})) if (e[2] === FRIEND) { addTo(wants, t, p.pid); was.wants.push(t); }
    addTo(tags, was.tag, p.pid);
    if (was.name) addTo(called, was.name, p.pid);
    for (const k of was.invites) invites.set(k, p.pid);
    indexed.set(p.pid, was);
  }
  const nameKey = (n) => String(n || '').trim().toLowerCase();
  const store = (pid, p) => {
    cache.set(pid, p);
    if (!writable) return;
    try { save(join(players, pid + '.json'), p); }
    catch (e) { log(`[profiles] can't save ${pid} (${e.code || e.message})`); }
  };
  const sum = (a, b) => (a || 0) + (b || 0);

  return {
    get enabled() { return writable; },
    get serverId() { return serverId; },
    // a finished session of the play history (server/history.js): added to its profile's totals
    record(s) {
      if (!s || !PID.test(s.pid ?? '')) return;
      for (let hops = 0; hops < 4 && load(s.pid)?.movedTo; hops++) s = { ...s, pid: load(s.pid).movedTo };   // (a replaced key's play is its new key's)
      const t = s.end ?? now(), p = load(s.pid) ?? fresh(s.pid, s.start ?? t);
      p.first = Math.min(p.first, s.start ?? t); p.last = Math.max(p.last, t);
      if (s.name) {
        p.name = s.name; p.names[s.name] = t;
        const ns = Object.entries(p.names).sort((a, b) => b[1] - a[1]).slice(0, MAX_NAMES);
        p.names = Object.fromEntries(ns);
      }
      if (s.device) { p.device = s.device; p.form = s.form ?? p.form; }
      index(p);   // (the name may be another: byName)
      p.sessions++; p.secs += playedOf(s);   // (the time really played: server/history.js)
      for (const r of s.rounds || []) {
        if (isOwnMap(r.level)) continue;   // (a player's own map: played for the fun of it, server/own-maps.js)
        p.rounds++;
        if (r.result === 'win') p.wins++; else if (r.result === 'loss') p.losses++; else if (r.result === 'draw') p.draws++; else p.left++;
        p.kills += r.kills || 0; p.deaths += r.deaths || 0; p.score += r.score || 0; p.medals += r.medals || 0;
        (r.classSecs || []).forEach((v, i) => { if (i < 3) p.classSecs[i] += v || 0; });
        if (r.level != null) p.levels[r.level] = (p.levels[r.level] || 0) + 1;
        for (const [k, v] of Object.entries(r.st || {})) p.st[k] = r1((p.st[k] || 0) + v);
        p.best.score = Math.max(p.best.score, r.score || 0); p.best.kills = Math.max(p.best.kills, r.kills || 0);
        p.best.longest = Math.max(p.best.longest || 0, r.st?.longest || 0); p.best.streak = Math.max(p.best.streak || 0, r.st?.bestLife || 0);   // (bests kept as bests: st sums them)
      }
      if (!(s.rounds?.length)) { p.kills += s.kills || 0; p.deaths += s.deaths || 0; p.score += s.score || 0; }   // (a session from before rounds were kept)
      store(s.pid, p);
    },
    // the key a replaced one moved to (its record handed on: move), or null
    movedTo(pid) { return this.get(pid)?.movedTo ?? null; },
    // an earlier key's record handed on to the player's new key (checked: checkMove), the old key refused after
    move(from, to) {
      if (!PID.test(from) || !PID.test(to) || from === to) return false;
      const a = load(from);
      if (!a || a.movedTo) return false;
      const t = now(), b = load(to) ?? fresh(to, a.first);
      for (const k of ['sessions', 'secs', 'rounds', 'wins', 'losses', 'draws', 'left', 'kills', 'deaths', 'score', 'medals']) b[k] = sum(b[k], a[k]);
      b.first = Math.min(b.first, a.first); b.last = Math.max(b.last, a.last);
      b.classSecs = b.classSecs.map((v, i) => sum(v, a.classSecs?.[i]));
      for (const [k, v] of Object.entries(a.levels || {})) b.levels[k] = sum(b.levels[k], v);
      for (const [k, v] of Object.entries(a.st || {})) b.st[k] = r1(sum(b.st[k], v));
      b.best = { score: Math.max(b.best.score, a.best?.score || 0), kills: Math.max(b.best.kills, a.best?.kills || 0) };
      b.names = Object.fromEntries(Object.entries({ ...a.names, ...b.names }).sort((x, y) => y[1] - x[1]).slice(0, MAX_NAMES));
      if (a.maps?.length) b.maps = [...(b.maps || []), ...a.maps];
      if (!b.name) b.name = a.name;
      if (!b.device) { b.device = a.device; b.form = a.form; }
      const doc = { ...(a.doc || {}) };   // (each field the newer of the two; friends entry by entry)
      for (const [k, f] of Object.entries(b.doc || {})) doc[k] = mergeField(k, doc[k], f);
      b.doc = doc;
      store(to, b); index(b);
      store(from, { pid: from, movedTo: to, first: a.first, last: t, secs: 0 }); unindex(from);   // (kept: the old key is refused, not made fresh)
      log(`[profiles] ${from.slice(0, 6)}… moved to ${to.slice(0, 6)}…`);
      return true;
    },
    // the marks the player's own maps here carry (server/own-maps.js): one, made with their first, and an earlier key's with its record
    mapMarks(pid) { return this.get(pid)?.maps ?? []; },
    mapMark(pid) {
      const p = load(pid) ?? fresh(pid, now());
      if (!p.maps?.length) { p.maps = [Array.from(randomBytes(10), (b) => 'abcdefghijkmnpqrstuvwxyz23456789'[b & 31]).join('')]; store(pid, p); index(p); }
      return p.maps[0];
    },
    // the profile document as this server has it ({} for none)
    doc(pid) { return this.get(pid)?.doc ?? {}; },
    // a player's document merged in, field by field, the newest kept. -> the merged document
    saveDoc(pid, raw) {
      if (!PID.test(pid ?? '')) return {};
      const incoming = cleanDoc(raw, now()), p = load(pid) ?? fresh(pid, now()), d = { ...(p.doc || {}) };
      let changed = false;
      for (const [k, f] of Object.entries(incoming)) { const m = mergeField(k, d[k], f); if (JSON.stringify(m) !== JSON.stringify(d[k])) { d[k] = m; changed = true; } }
      if (changed) { p.doc = d; store(pid, p); index(p); }
      return d;
    },
    // ---- friends (docs/profile-plan.md step 3, server/friends.js)
    // a player's entry for another set here (their own act: asked, accepted, declined, removed, blocked), as if their
    // document had said so just now. -> the document
    setFriend(pid, other, name, state) {
      if (!PID.test(pid ?? '') || !PID.test(other ?? '') || pid === other) return null;
      const t = now(), p = load(pid) ?? fresh(pid, t), d = { ...(p.doc || {}) };
      const map = { ...(d.friends?.[0] || {}) };
      map[other] = [String(name || map[other]?.[0] || '').slice(0, 16), Math.max(t, (map[other]?.[1] || 0) + 1), state];
      const live = Object.entries(map);
      if (live.length > MAX_FRIENDS * 2) for (const [k] of live.filter(([, e]) => e[2] === NONE).sort((a, b) => a[1][1] - b[1][1]).slice(0, live.length - MAX_FRIENDS * 2)) delete map[k];   // (the oldest removed ones go first)
      d.friends = [map, Math.max(t, d.friends?.[1] || 0)];
      p.doc = d; store(pid, p); index(p);
      return d;
    },
    // a player's friends map ({ pid: [name, time, state] })
    friendsOf(pid) { return this.get(pid)?.doc?.friends?.[0] ?? {}; },
    // every profile this server has a record of (as scanned at start and kept since: server/leaders.js all time)
    pids() { return [...indexed.keys()]; },
    // who has asked to be this player's friend (or is one): the profiles whose map has them as FRIEND
    wanting(pid) { return [...(wants.get(pid) ?? [])]; },
    // the profiles here called this with this tag (Magnus·a3f9)
    byTag(name, tag) { const of = tags.get(String(tag || '').toLowerCase()); return this.byName(name).filter((pid) => of?.has(pid)); },
    // ... or by the name alone: every one with that callsign, as each last played under it
    byName(name) { return [...(called.get(nameKey(name)) ?? [])]; },
    // an invite link's token (a week, a few at a time): whoever redeems it and this player become friends
    invite(pid) {
      if (!PID.test(pid ?? '')) return null;
      const t = now(), p = load(pid) ?? fresh(pid, t), token = randomBytes(9).toString('base64url');
      p.invites = Object.fromEntries(Object.entries(p.invites || {}).filter(([, until]) => until > t).slice(-4));
      p.invites[token] = t + 7 * DAY;
      store(pid, p); index(p);
      return token;
    },
    // the player an invite token was made by (null: no such token, or out of date)
    invitedBy(token) {
      const pid = invites.get(String(token || ''));
      return pid && (load(pid)?.invites?.[token] ?? 0) > now() ? pid : null;
    },
    // the record as this server has it (null: never seen, or not kept here)
    get(pid) { return PID.test(pid ?? '') ? load(pid) : null; },
    // forget the throwaway profiles: little play, not back in a while, no friends, no maps of their own (and index the rest). -> how many
    async prune() {
      if (!writable) return 0;
      const cut = now() - pruneDays * DAY;
      let n = 0;
      try {
        for (const f of await readdir(players)) {
          if (!f.endsWith('.json')) continue;
          try {
            const p = JSON.parse(await readFile(join(players, f), 'utf8'));
            if (!p.movedTo && p.secs < throwaway && p.last < cut && !p.maps?.length && !Object.keys(p.doc?.friends?.[0] || {}).length) { await unlink(join(players, f)); cache.delete(p.pid); unindex(p.pid); n++; }
            else if (!indexed.has(p.pid)) index(cache.get(p.pid) ?? p);
          } catch { /* unreadable: left for a person to look at */ }
        }
      } catch (e) { log(`[profiles] prune failed (${e.code || e.message})`); }
      if (n) log(`[profiles] forgot ${n} throwaway profile(s)`);
      return n;
    },
  };
}
