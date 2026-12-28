// Gridline's connection to its server: the engine's session (fieldkit/client/connection.js: reconnect, resume, clock
// sync, delta snapshots, the interpolation buffer) with Gridline's message formats and senders on top.
//
// The map handshake is here too: the server names the map it built (S.MAP), this downloads that file (or has it
// already) and confirms (C.MAP), and only then come WELCOME and the world. The client never generates the map.
import { Connection } from '/fieldkit/client/connection.js';
import { C, S, Writer, writeInput, writeJoin, readMatch, readWelcome, ackMessage, readMapOffer, mapReady, mapPath, sceneryPath, writeLongStr, readLongStr, proofMessage } from '/shared/protocol.js';
import { profile } from './profile.js';
import { PROTOCOL_VERSION, TICK_RATE, SNAPSHOT_EVERY } from '/shared/constants.js';

const KEEP_MAPS = 2;       // files kept in memory: the title screen's is the join's, a round restarts on the same one
const SCENERY_MS = 2500;   // the scenery's places not here by then are worked out on the page
const STALL_MS = 15000;    // a download with nothing arriving for this long is started over
const RETRY_MS = [1000, 2000, 4000, 8000];

export class Net extends Connection {
  constructor(handlers) {
    super(handlers, {
      types: { welcome: S.WELCOME, snapshot: S.SNAPSHOT, delta: S.DELTA, pong: S.PONG },
      tickMs: 1000 / TICK_RATE, snapshotEvery: SNAPSHOT_EVERY, tokenKey: 'bf.token',
    });
    this.name = 'Soldier';
    this.files = new Map();        // hash -> the file's bytes
    this.sceneries = new Map();    // hash -> where that map's scenery stands, as the server worked it out (sceneryOf)
    this.downloads = new Map();    // hash -> the download under way (the title screen's and the join's are one)
    this.offer = null;             // the map the server named last
    this.loading = false;          // between S.MAP and WELCOME: the world stands still
    this.join = null;              // which match to join (shared/protocol.js JOIN; null: the house match)
    this.match = null;             // the match the server put us in (S.MATCH)
    this.local = null;             // a server in this page itself: { socket(), map(hash) -> its file } (the level editor, tools/editor/browser.js)
  }

  // ---- the engine's hooks: Gridline's message formats
  openSocket() { return this.local ? this.local.socket() : super.openSocket(); }
  // (a player's hello says what device it's on, as the telemetry describes it - handlers.device(): the history's sessions)
  hello() {
    const w = writeJoin(new Writer(1200).u8(C.HELLO).u16(PROTOCOL_VERSION).str(this.spectate ? '' : this.token).str(this.name).u8(this.spectate ? 1 : 0), this.join);
    let device = '';
    if (!this.spectate) try { device = JSON.stringify(this.h.device?.() ?? null); } catch { /* none */ }
    writeLongStr(w, device === 'null' ? '' : device);
    // the player's profile - the title screen's too, for its friends: the server asks it to prove itself (S.CHALLENGE);
    // its earlier keys hand their records on; then the friend to join, if any (their side and squad)
    w.str(profile.ensure());
    const moves = profile.moves().slice(0, 4);
    w.u8(moves.length);
    for (const m of moves) w.str(m.from).raw(m.sig);
    w.str(this.spectate ? '' : this.withPid || '');
    return w.bytes();
  }
  // the server's challenge to the profile in the hello: its signature of the server's id and nonce (C.PROVE)
  async prove(serverId, nonce) {
    const ws = this.ws;
    try {
      const sig = await profile.sign(proofMessage(serverId, nonce));
      if (ws === this.ws && ws.readyState === 1) ws.send(new Writer(72).u8(C.PROVE).raw(sig).bytes());
    } catch (e) { console.warn(`[net] profile: ${e.message}`); }
  }
  // the profile document to the server (C.PROFILE): at every welcome, and when it changes while playing (it keeps
  // the newest of each field)
  sendDoc() {
    if (this.spectate || !Object.keys(profile.doc).length || this.ws?.readyState !== 1) return;
    this.ws.send(writeLongStr(new Writer(512).u8(C.PROFILE), JSON.stringify(profile.doc)).bytes());
  }
  // an act about friends (server/friends.js)
  sendFriend(op) { if (this.ws?.readyState === 1) this.ws.send(writeLongStr(new Writer(256).u8(C.FRIEND), JSON.stringify(op)).bytes()); }
  readWelcome(r) {
    this.loading = false;
    if (!this.spectate) this.withPid = '';   // (the friend was joined: the next join is the player's own choice)
    this.sendDoc();
    if (!this.spectate) try { localStorage.setItem('gl.profile.joined', '1'); } catch { /* none */ }   // (the title's "Played before?" is for a profile that never joined)
    const { hash, scenery } = this.offer;
    return { ...readWelcome(r), map: { hash, bytes: this.files.get(hash), scenery } };
  }
  ackMessage(tick) { return ackMessage(tick); }
  pingMessage() { return new Writer(16).u8(C.PING).f64(performance.now()).u16(Math.round(this.rtt)).bytes(); }
  message(type, r) {
    switch (type) {
      case S.MATCH: this.match = readMatch(r); this.h.match?.(this.match); break;
      case S.CHALLENGE: this.prove(r.str(), r.str()); break;
      case S.FRIENDS: { let d = null; try { d = JSON.parse(readLongStr(r)); } catch { /* not ours */ } if (d) this.h.friends?.(d); break; }
      case S.PROFILE: { let doc = null; try { doc = JSON.parse(readLongStr(r)); } catch { /* not ours */ } if (doc) profile.merge(doc); break; }
      case S.OFFER: { const secs = r.u8(); this.h.offer?.(secs, r.str()); break; }
      case S.MAP: this.takeMap(readMapOffer(r)); break;
      case S.EVENTS: this.h.events(r); break;
      case S.CALLOUT:
        this.h.callout({ id: r.u8(), team: r.u8(), squad: r.u8(), kind: r.u8(), target: r.u8(),
          x: r.pos(), y: r.pos(), z: r.pos(), expires: r.u32() });
        break;
      case S.ROSTER: this.h.roster(r); break;
      case S.KICK: {
        const reason = r.str();
        const retry = /restart|full/i.test(reason);
        if (!retry) this.fail();
        this.h.kicked?.(reason, retry);
        break;
      }
    }
  }

  // ---- the map
  async takeMap(offer) {
    const ws = this.ws;
    this.offer = offer; this.loading = true;
    const wanted = () => this.offer === offer && this.ws === ws;   // not overtaken by a round change or a new socket
    const scenery = this.sceneryOf(offer.hash);
    for (let fails = 0; !this.files.has(offer.hash); fails++) {
      try {
        await this.download(offer);
      } catch (e) {
        if (!wanted()) return;
        console.warn(`[net] map download failed: ${e.message}`);
        this.h.mapLoading?.(0, true);
        await new Promise((done) => setTimeout(done, RETRY_MS[Math.min(fails, RETRY_MS.length - 1)]));
      }
      if (!wanted()) return;
    }
    // the page may hold its world back a moment more (main.js: the shaders still compiling - building the renderer
    // meanwhile would freeze the page behind them); the server sends nothing of the world until the confirmation
    this.h.mapArrived?.(offer.hash, this.files.get(offer.hash));   // (the page can start on it: main.js paints its road texture in a worker)
    if (this.h.mapHold) { await this.h.mapHold(offer.hash); if (!wanted()) return; }
    offer.scenery = await scenery; if (!wanted()) return;   // (it left with the map, a hundredth of its size: here long before)
    const bytes = this.files.get(offer.hash);
    this.files.delete(offer.hash); this.files.set(offer.hash, bytes);   // the newest
    while (this.files.size > KEEP_MAPS) this.files.delete(this.files.keys().next().value);
    if (ws?.readyState === 1) ws.send(mapReady(offer.hash));   // straight to the socket: the session only opens at WELCOME
  }
  // the map public/js/early.js began fetching before the modules loaded (the one the server's status named): taken as
  // that map's download, so the handshake's S.MAP finds it here or under way. A failed or short early fetch falls
  // back to the usual download at once.
  adoptEarly(early) {
    early?.status?.then((s) => {
      const m = s?.map;
      if (!m?.hash || !(m.size > 0) || this.files.has(m.hash) || this.downloads.has(m.hash)) return;
      const job = early.map
        .then((f) => (f?.hash === m.hash && f.bytes.length === m.size ? this.files.set(m.hash, f.bytes) : this.fetchMap(m)))
        .finally(() => this.downloads.delete(m.hash));
      job.catch(() => {});
      this.sceneryOf(m.hash, early.scenery);
      this.downloads.set(m.hash, job);
    }).catch(() => {});
  }
  // a map named ahead of its round (the next battlefield, during the round-end card): downloaded quietly, so the
  // round change finds it here and only builds the world
  prefetchMap(offer) { if (offer?.hash && !this.files.has(offer.hash)) this.download(offer).catch(() => {}); }
  // Where a map's scenery stands, as the server worked it out (shared/placement.js): asked for beside the map, a few KB. A promise of its
  // bytes, or null - no answer in SCENERY_MS, or a server without it - and the page works it out itself (main.js initWorld)
  sceneryOf(hash, asked) {   // (asked: the request under way, early.js)
    if (this.h.ownScenery) return Promise.resolve(null);
    let job = this.sceneries.get(hash);
    if (!job) {
      const late = new Promise((done) => setTimeout(done, SCENERY_MS, null)), sent = (asked || fetch(sceneryPath(hash), { cache: 'no-store' })).then((r) => (r.ok ? r.arrayBuffer() : null)).then((b) => b && new Uint8Array(b)).catch(() => null);
      job = Promise.race([sent, late]);
      this.sceneries.set(hash, job);
      job.then((b) => { if (!b && this.sceneries.get(hash) === job) this.sceneries.delete(hash); });   // (asked again the next time)
      while (this.sceneries.size > KEEP_MAPS) this.sceneries.delete(this.sceneries.keys().next().value);
    }
    return job;
  }
  download(offer) {
    this.sceneryOf(offer.hash);
    let job = this.downloads.get(offer.hash);
    if (!job) {
      job = this.fetchMap(offer).finally(() => this.downloads.delete(offer.hash));
      this.downloads.set(offer.hash, job);
    }
    return job;
  }
  async fetchMap({ hash, size }) {
    if (this.local) {
      const bytes = await this.local.map(hash);
      if (!bytes) throw new Error('another map has taken its place');
      return void this.files.set(hash, bytes);
    }
    const stop = new AbortController();
    let timer = setTimeout(() => stop.abort(), STALL_MS);
    const report = (done) => { if (this.offer?.hash === hash) this.h.mapLoading?.(done / size, false); };
    try {
      report(0);
      const res = await fetch(mapPath(hash), { signal: stop.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const out = new Uint8Array(size);
      let n = 0;
      const add = (part) => {
        if (n + part.length > size) throw new Error('longer than the server said');
        out.set(part, n); n += part.length;
        report(n);
      };
      if (res.body?.getReader) {
        const reader = res.body.getReader();
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          clearTimeout(timer); timer = setTimeout(() => stop.abort(), STALL_MS);
          add(value);
        }
      } else add(new Uint8Array(await res.arrayBuffer()));   // (no streamed bodies: no progress either)
      if (n !== size) throw new Error('cut short');
      this.files.set(hash, out);
    } finally { clearTimeout(timer); }
  }

  // ---- what the client says
  sendInputs(list) {
    for (let i = 0; i < list.length; i += 16) {
      const chunk = list.slice(i, i + 16);
      const w = new Writer(8 + chunk.length * 26);
      w.u8(C.INPUT).u8(chunk.length);
      for (const inp of chunk) writeInput(w, inp);
      this.send(w.bytes());
    }
  }
  sendSpawn(point, cls = 0, prim = 0, att = 0, drop = 0.75) { this.send(new Writer(6).u8(C.SPAWN).u8(point).u8(cls).u8(prim).u8(att).u8(Math.round(Math.min(1, Math.max(0, drop)) * 255)).bytes()); }   // (prim: the primary weapon, PRIMARIES; att: its attachments, attByte; drop: where along the drop zone to jump, 0..1 - jumpTime)
  sendCmd(command) { this.send(writeLongStr(new Writer(600).u8(C.CMD), JSON.stringify(command)).bytes()); }   // the match commander's (server/commands.js)
  sendVote(i) { this.send(new Writer(4).u8(C.VOTE).u8(i).bytes()); }   // the next map, on the round-end card
  sendOffer(yes) { this.send(new Writer(4).u8(C.OFFER).u8(yes ? 1 : 0).bytes()); }
  sendChat(text) { this.send(new Writer(130).u8(C.CHAT).str(text).bytes()); }
  sendTeam(team) { this.send(new Writer(4).u8(C.TEAM).u8(team).bytes()); }
  sendSquad(squad) { this.send(new Writer(2).u8(C.SQUAD).u8(squad).bytes()); }
  sendCallout(kind, target = 0, x = 0, z = 0) { this.send(new Writer(8).u8(C.CALLOUT).u8(kind).u8(target).pos(x).pos(z).bytes()); }
}
