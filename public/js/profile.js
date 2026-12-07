// The player's profile (docs/profile-plan.md): an Ed25519 key made quietly on this device the first time it's asked
// for. Its public key (the pid) is who the player is to a server, which asks it to sign a challenge at every join
// (shared/protocol.js S.CHALLENGE / C.PROVE); each server keeps its own record of it (server/profiles.js).
//
// Where it's kept: in the desktop app, the app's own key for every server (game-preload.cjs gridlineApp.profile: the
// page gets the public key and signatures, never the key); in a browser, this page's local storage (gl.profile), so
// one per server address, and none that outlives a private tab. With no storage at all, a key for this page's life.
// Signing is fieldkit/core/ed25519.js's plain JavaScript: crypto.subtle has Ed25519 only on secure pages, and a LAN
// game is often plain http.
import { keyPair, publicKey, sign } from '/fieldkit/core/ed25519.js';

const KEY = 'gl.profile';
const b64u = (b) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

class Profile {
  constructor() { this.seed = null; this.pid = ''; this.app = globalThis.gridlineApp?.profile?.pid ? globalThis.gridlineApp.profile : null; }
  // the public key, the profile made if there's none yet
  ensure() {
    if (this.pid) return this.pid;
    if (this.app) return (this.pid = this.app.pid);
    try {
      const j = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (j?.seed) { const seed = unb64u(j.seed); if (seed.length === 32) { this.seed = seed; this.pid = b64u(publicKey(seed)); } }
    } catch { /* none, or unreadable */ }
    if (!this.pid) {
      const k = keyPair();
      this.seed = k.seed; this.pid = b64u(k.publicKey);
      try { localStorage.setItem(KEY, JSON.stringify({ seed: b64u(k.seed), made: Date.now() })); } catch { /* this page's life only */ }
    }
    return this.pid;
  }
  // a signature of bytes, as the server's challenge asks (async: the app's goes through its main process)
  async sign(msg) {
    this.ensure();
    if (this.app) return new Uint8Array(await this.app.sign(msg));
    return sign(this.seed, msg);
  }
  // a short tag from the key, shown beside a name so two of one name can be told apart (Magnus·a3f9)
  get tag() { return [...unb64u(this.ensure()).subarray(0, 2)].map((b) => b.toString(16).padStart(2, '0')).join(''); }
}

export const profile = new Profile();
