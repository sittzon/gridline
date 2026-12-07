// The player's profile (docs/profile-plan.md): made quietly on this device the first time it's asked for. It is a
// profile code (shared/profile-code.js: K7QM-2XPA-9RTV-HC), and its Ed25519 key is made from the code, so the code is
// all a player carries to another device or server. The key's public half (the pid) is who the player is to a
// server, which asks it to sign a challenge at every join (shared/protocol.js S.CHALLENGE / C.PROVE); each server
// keeps its own record of it (server/profiles.js).
//
// Where it's kept: in a browser, this page's local storage (gl.profile), so one per server address and none that
// outlives a private tab; with no storage at all, a profile for this page's life. In the desktop app, the app's own,
// one for every server (game-preload.cjs gridlineApp.profile: a page gets the public key and signatures; only the
// app's own pages - its home, the server on this computer - may see or change the code).
// Earlier keys (a code replaced by New code, or a profile from before codes) are kept to hand their records on: each
// signs the new key once per join (moves), and a server that has a record for one moves it across and from then on
// refuses the old key. The profile document (name, class, loadouts, attachments, each with when it was changed)
// follows the player through the servers they play on (S.PROFILE / C.PROFILE).
// Signing is fieldkit/core/ed25519.js's plain JavaScript: crypto.subtle has Ed25519 only on secure pages, and a LAN
// game is often plain http.
import { publicKey, sign } from '/fieldkit/core/ed25519.js';
import { newCode, normalCode, seedOf } from '/shared/profile-code.js';
import { moveMessage } from '/shared/protocol.js';

const KEY = 'gl.profile', DOC_KEY = 'gl.profile.doc', KEEP_OLD = 3;
const b64u = (b) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const read = (k) => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch { return null; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };

class Profile {
  constructor() {
    const app = globalThis.gridlineApp?.profile;
    this.app = app?.key ? app : null;
    this.appKey = null;     // the app's { pid, moves } (asked again after a change)
    this.state = null;      // { code, old: [seed b64u...], made } (a browser's)
    this.seed = null; this.pid = ''; this.moveList = null;
    this.doc = read(DOC_KEY) || {};   // { field: [value, time] }
    this.onDoc = null;      // (fields) => apply what came from a server (public/js/main.js)
    this.onChange = null;   // the profile changed (a code used, a new code): the next join is as it
  }
  // what's kept in this browser, made if there's none (a profile from before codes moves to one: its seed kept as old)
  load() {
    if (this.state) return this.state;
    let s = read(KEY);
    if (s && !s.code && s.seed) s = { code: newCode(), old: [s.seed], made: s.made || Date.now() };
    if (!s?.code || !normalCode(s.code)) s = { code: newCode(), old: [], made: Date.now() };
    s.old = (s.old || []).slice(0, KEEP_OLD);
    write(KEY, s);
    return (this.state = s);
  }
  // the public key, the profile made if there's none yet
  ensure() {
    if (this.pid) return this.pid;
    if (this.app) { this.appKey = this.app.key(); return (this.pid = this.appKey.pid); }
    this.seed = seedOf(this.load().code);
    return (this.pid = b64u(publicKey(this.seed)));
  }
  // the earlier keys' hand-overs to this one: [{ from: pid, sig }] (in the hello: shared/protocol.js)
  moves() {
    if (this.app) { this.ensure(); return this.appKey.moves || []; }
    if (this.moveList) return this.moveList;
    const to = this.ensure();
    return (this.moveList = (this.load().old || []).map((s) => { const seed = unb64u(s); return { from: b64u(publicKey(seed)), sig: sign(seed, moveMessage(to)) }; }));
  }
  // a signature of bytes, as the server's challenge asks (async: the app's goes through its main process)
  async sign(msg) {
    this.ensure();
    if (this.app) return new Uint8Array(await this.app.sign(msg));
    return sign(this.seed, msg);
  }
  // a short tag from the key, shown beside a name so two of one name can be told apart (Magnus·a3f9)
  get tag() { return [...unb64u(this.ensure()).subarray(0, 2)].map((b) => b.toString(16).padStart(2, '0')).join(''); }
  // whether this page may see and change the code (always in a browser; in the app, only its own pages)
  get canSeeCode() { if (!this.app) return true; this.ensure(); return !!this.appKey.trusted; }
  async code() { return this.app ? (this.canSeeCode ? this.app.code() : null) : this.load().code; }

  // play as the profile a code belongs to, from the next join. -> false: not a code
  async use(text) {
    const code = normalCode(text);
    if (!code) return false;
    if (this.app) { if (!(await this.app.use(code))) return false; }
    else {
      if (code === this.load().code) return true;
      this.state = { code, old: [], made: Date.now() };   // (the profile this device had stays its own: no records move)
      write(KEY, this.state);
    }
    this.reset();
    return true;
  }
  // a new code for this profile: the old one stops working on each server once this device plays there
  async renew() {
    if (this.app) { if (!(await this.app.renew())) return false; }
    else {
      const s = this.load();
      this.ensure();
      this.state = { code: newCode(), old: [b64u(this.seed), ...(s.old || [])].slice(0, KEEP_OLD), made: s.made };
      write(KEY, this.state);
    }
    this.reset();
    return true;
  }
  reset() { this.pid = ''; this.seed = null; this.moveList = null; this.appKey = null; this.onChange?.(); }

  // ---- the profile document: what the player has chosen, which follows them between devices
  // a field set here (now)
  touch(field, value) {
    const cur = this.doc[field];
    if (cur && JSON.stringify(cur[0]) === JSON.stringify(value)) return;
    this.doc[field] = [value, Date.now()];
    write(DOC_KEY, this.doc);
    this.onTouch?.();
  }
  // a server's copy: what's newer there is taken (and applied: onDoc), what's newer here is kept. -> true if this
  // device has anything the server hasn't (send it back)
  merge(theirs) {
    const taken = {};
    let ours = false;
    for (const [k, f] of Object.entries(theirs || {})) {
      if (!Array.isArray(f) || f.length !== 2) continue;
      const mine = this.doc[k];
      if (!mine || f[1] > mine[1]) { this.doc[k] = f; taken[k] = f[0]; }
    }
    for (const [k, f] of Object.entries(this.doc)) if (!theirs?.[k] || f[1] > theirs[k][1]) ours = true;
    if (Object.keys(taken).length) { write(DOC_KEY, this.doc); this.onDoc?.(taken); }
    return ours;
  }
}

export const profile = new Profile();

// A profile handed over in the address (Play on another device's QR code: #profile=K7QM-2XPA-9RTV-HC, after the #, so
// it never reaches the server): this device plays as it, and the code leaves the address bar at once
export function takeCodeFromAddress() {
  const m = /(?:^#|&)profile=([^&]+)/.exec(location.hash);
  if (!m) return null;
  const rest = location.hash.replace(/(^#|&)profile=[^&]+/, '').replace(/^#&/, '#');
  try { history.replaceState(null, '', location.pathname + location.search + (rest === '#' ? '' : rest)); } catch { /* ignore */ }
  return decodeURIComponent(m[1]);
}
