// Arena server: an authoritative 60 Hz game on fieldkit's server parts - the static host with a generated service
// worker, the WebSocket endpoint, per-client snapshot sessions (deltas against what each client confirmed, events,
// backpressure) and the fixed-step loop.
//
//   node examples/arena/server.js            (PORT, BOTS; then open http://localhost:8090)
//   createArenaServer({ port: 0, bots: 2 })  (tests: resolves once listening, with close())
import http from 'node:http';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';
import { Reader, Writer } from '../../wire/codec.js';
import { mulberry32, wrapAngle } from '../../core/math.js';
import { createStaticHost } from '../../server/static.js';
import { attachWebSockets } from '../../server/sockets.js';
import { EventQueue, SnapshotSession, createNetStats } from '../../server/session.js';
import { Interest, RecordFrame, RecordView } from '../../server/interest.js';
import { startLoop } from '../../server/loop.js';
import { sendJson, requestPath } from '../../server/http.js';
import { VERSION, TICK_RATE, SNAPSHOT_EVERY, C, S, E, BTN, ARENA, SPAWNS, INTEREST, step, rayBlocks, readInput, writeSelf, writePlayer } from './shared/game.js';

const HERE = dirname(fileURLToPath(import.meta.url)), ENGINE = join(HERE, '..', '..');
const TYPES = { events: S.EVENTS, snapshot: S.SNAPSHOT, delta: S.DELTA };
const EMPTY = new Uint8Array(0);
const BOT_NAMES = ['Ada', 'Bram', 'Cleo', 'Dag', 'Edda', 'Finn', 'Gro', 'Hal'];

export class Arena {
  constructor({ bots = 3, seed = 1 } = {}) {
    this.rng = mulberry32(seed);
    this.tick = 0; this.players = new Map(); this.nextId = 1;
    this.events = new EventQueue(512); this.stats = createNetStats();
    this.interest = new Interest({ tiers: INTEREST }); this.frame = new RecordFrame({ stampAt: 2 }); this.refreshed = 0; this.records = 0;
    for (let i = 0; i < bots; i++) this.add(BOT_NAMES[i % BOT_NAMES.length], null);
  }
  add(name, conn) {
    const id = this.nextId++;
    const p = { id, name, conn, bot: !conn, x: 0, z: 0, aim: 0, alive: false, hp: 0, score: 0, lastSeq: 0, cooldown: 0, respawn: 1, token: randomBytes(8).toString('hex'), events: new EventQueue(64) };
    if (conn) { p.session = new SnapshotSession(conn, { types: TYPES, stats: this.stats }); p.view = new RecordView(); }
    this.players.set(id, p);
    return p;
  }
  spawn(p) {
    const s = SPAWNS[Math.floor(this.rng() * SPAWNS.length)];
    Object.assign(p, { x: Math.fround(s[0]), z: Math.fround(s[1]), alive: true, hp: ARENA.hp, cooldown: 0 });
  }
  // one input, in order: move (shared, the client predicts it), then fire (the server's call)
  apply(p, input) {
    if (!p.alive) return;
    step(p, input);
    if (p.cooldown > 0) p.cooldown--;
    if ((input.buttons & BTN.FIRE) && p.cooldown === 0) { p.cooldown = ARENA.fireTicks; this.fire(p); }
  }
  fire(p) {
    const dx = Math.sin(p.aim), dz = -Math.cos(p.aim);
    let dist = rayBlocks(p.x, p.z, p.aim), victim = null;
    for (const q of this.players.values()) {   // nearest player the ray passes within a radius of, short of a wall
      if (q === p || !q.alive) continue;
      const t = (q.x - p.x) * dx + (q.z - p.z) * dz;
      if (t <= 0 || t >= dist) continue;
      if (Math.hypot(p.x + dx * t - q.x, p.z + dz * t - q.z) < ARENA.radius) { dist = t; victim = q; }
    }
    this.events.push().u8(E.SHOT).u8(p.id).pos(p.x).pos(p.z).u16(Math.round(wrapAngle(p.aim) / (2 * Math.PI) * 65535) & 65535).pos(dist);
    if (victim && (victim.hp -= ARENA.damage) <= 0) {
      victim.alive = false; victim.respawn = ARENA.respawnTicks; p.score++;
      this.events.push().u8(E.KILL).u8(p.id).u8(victim.id);
    }
  }
  // a bot: walks toward its goal, aims at the nearest player it can see and fires now and then
  think(p) {
    if (!p.goal || Math.hypot(p.goal[0] - p.x, p.goal[1] - p.z) < 1 || this.rng() < 0.004) p.goal = [(this.rng() * 2 - 1) * 17, (this.rng() * 2 - 1) * 17];
    let target = null, best = 14;
    for (const q of this.players.values()) {
      if (q === p || !q.alive) continue;
      const d = Math.hypot(q.x - p.x, q.z - p.z), a = Math.atan2(q.x - p.x, -(q.z - p.z));
      if (d < best && rayBlocks(p.x, p.z, a, d) >= d) { best = d; target = a; }
    }
    const gx = p.goal[0] - p.x, gz = p.goal[1] - p.z, gl = Math.hypot(gx, gz) || 1;
    const aim = target !== null ? target + (this.rng() - 0.5) * 0.25 : Math.atan2(gx, -gz);
    return { seq: 0, mx: gx / gl, mz: gz / gl, aim: (aim + 2 * Math.PI) % (2 * Math.PI), buttons: target !== null && this.rng() < 0.3 ? BTN.FIRE : 0 };
  }
  update() {
    this.tick++;
    for (const p of this.players.values()) {
      if (!p.alive) { if (--p.respawn <= 0) this.spawn(p); continue; }
      if (p.bot) this.apply(p, this.think(p));
    }
    if (this.tick % SNAPSHOT_EVERY === 0) this.broadcast();
  }
  // Every client gets every player, the far ones refreshed less often (INTEREST): a held record repeats the bytes
  // that client was sent last, so it costs next to nothing in the delta.
  broadcast() {
    const list = [...this.players.values()], frame = this.frame.begin(this.tick), tick = this.tick, snap = tick / SNAPSHOT_EVERY;
    for (const p of list) frame.add(p.id, (w) => writePlayer(w, p));
    for (const p of list) {
      if (!p.session) continue;
      p.session.flush(tick, this.events, p.events, (w) => {
        writeSelf(w, p);
        w.u8(frame.count);
        this.refreshed += p.view.write(w, frame, (id) => { const q = this.players.get(id); const dx = q.x - p.x, dz = q.z - p.z; return id === p.id || this.interest.dueSq(dx * dx + dz * dz, id, snap); }, tick, p.session.ackTick);
        this.records += frame.count;
      }, EMPTY);
    }
    this.events.reset();
  }
  // a client's message
  message(p, data, conn) {
    const r = new Reader(data), type = r.u8();
    if (type === C.INPUT) {
      for (let n = r.u8(); n > 0; n--) { const i = readInput(r); if (i.seq > p.lastSeq) { p.lastSeq = i.seq; this.apply(p, i); } }
    } else if (type === C.ACK) p.session.ack(r.u32());
    else if (type === C.PING) conn.send(new Writer(17).u8(S.PONG).f64(r.f64()).f64(this.tick).bytes());
  }
  connect(conn) {
    let p = null;
    conn.on('message', (data, binary) => {
      if (!binary) return conn.close(1003, 'binary only');
      try {
        if (p) return this.message(p, data, conn);
        const r = new Reader(data);
        if (r.u8() !== C.HELLO) return conn.close(4001, 'expected hello');
        if (r.u8() !== VERSION) { conn.send(new Writer(32).u8(S.KICK).str('out of date').bytes()); return conn.close(4002, 'version'); }
        const token = r.str(), name = r.str().slice(0, 16) || 'Player';
        p = [...this.players.values()].find((q) => q.token === token && !q.bot) || null;
        if (p) { p.conn = conn; p.session = new SnapshotSession(conn, { types: TYPES, stats: this.stats }); p.view = new RecordView(); }   // a resume
        else p = this.add(name, conn);
        conn.send(new Writer(64).u8(S.WELCOME).u8(p.id).u32(this.tick).str(p.token).bytes());
      } catch { conn.close(4000, 'bad message'); }
    });
    conn.on('close', () => { if (p && p.conn === conn) { const gone = p; setTimeout(() => { if (gone.conn === conn) this.players.delete(gone.id); }, 10000).unref?.(); } });   // a dropped player has 10 s to resume
  }
}

export function createArenaServer({ port = 8090, bots = 3, seed = 1, log = () => {} } = {}) {
  const game = new Arena({ bots, seed });
  const statics = createStaticHost({
    // the URL tree mirrors the file tree, so the same relative imports work in Node and in the browser
    mounts: [...['core', 'wire', 'client', 'input', 'audio', 'gfx', 'quality', 'devtools'].map((d) => [`/${d}/`, join(ENGINE, d)]),
      ...['shared', 'client', 'public'].map((d) => [`/examples/arena/${d}/`, join(HERE, d)]), ['/', join(HERE, 'public')]],
    dev: !!process.env.DEV, log,
    sw: { name: 'arena', bypass: ['/ws', '/api'] },
  });
  const server = http.createServer((req, res) => {
    const pathname = requestPath(req);
    if (pathname === null) { res.writeHead(400); return res.end(); }
    if (pathname === '/api/stats') return sendJson(res, 200, { tick: game.tick, players: game.players.size, ...game.stats, loop: loop.live() });
    statics.serve(req, res, pathname);
  });
  const sockets = attachWebSockets(server, { path: '/ws', onConnection: (ws) => game.connect(ws) });
  const loop = startLoop({ rate: TICK_RATE, step: () => game.update(), bytes: () => game.stats.bytesTotal, log });
  return new Promise((resolve) => server.listen(port, () => resolve({
    game, server, sockets, port: server.address().port,
    close: () => new Promise((done) => { loop.stop(); for (const c of sockets.conns) c.terminate(); server.close(done); }),
  })));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const port = Number(process.env.PORT) || 8090;
  createArenaServer({ port, bots: process.env.BOTS === undefined ? 3 : Number(process.env.BOTS), log: console.log })
    .then(({ port: p }) => console.log(`[arena] http://localhost:${p}`));
}
