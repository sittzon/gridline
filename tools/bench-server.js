// Server timing benchmark: a seeded battle (bots plus connected clients that confirm snapshots like real ones, plus
// title-screen viewers) stepped as fast as it goes, timing game.update() and the snapshot broadcast inside it.
// Runs on any checkout (it only needs server/game.js and shared/protocol.js), so a branch can be compared with an
// older commit checked out beside it (git worktree):
//   node tools/bench-server.js [--root dir] [--ticks 3000] [--clients 16] [--viewers 4] [--bots 16] [--matches 1] [--json]
// --matches N: N such battles side by side in one process (server/lobby.js: one loop, one map store), each with its own
// clients; the times are then for all of them together per tick (what the loop's budget sees), plus the mean per match.
// Each run is one process; compare medians of several runs, alternating the two checkouts.
import { EventEmitter } from 'node:events';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const root = resolve(arg('root', resolve(import.meta.dirname, '..')));
const TICKS = Number(arg('ticks', 3000)), WARM = 600, CLIENTS = Number(arg('clients', 16)), VIEWERS = Number(arg('viewers', 4)), BOTS = Number(arg('bots', 16)), MATCHES = Math.max(1, Number(arg('matches', 1)));
const { Game } = await import(pathToFileURL(resolve(root, 'server/game.js')).href);
const P = await import(pathToFileURL(resolve(root, 'shared/protocol.js')).href);
const { PROTOCOL_VERSION, BTN } = await import(pathToFileURL(resolve(root, 'shared/constants.js')).href);

// the same battle every run: Math.random seeded (bots, spawn spots, weather)
let a = 1234567;
Math.random = () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

class FakeWS extends EventEmitter {
  constructor() { super(); this.open = true; this.bufferedAmount = 0; this.baselines = new P.SnapshotBaselines(); this.acks = []; this.bytes = 0; }
  send(b) {
    const u = b instanceof Uint8Array ? b : new Uint8Array(b);
    this.bytes += u.length;
    if (u[0] === P.S.SNAPSHOT || u[0] === P.S.DELTA) { const x = this.baselines.expand(u); if (x) this.acks.push(x.tick); }
  }
  close() { this.open = false; }
  terminate() { this.open = false; }
  recv(bytes) { this.emit('message', Buffer.from(bytes), true); }
}

let maps = null;   // one map store for every battle, as the lobby has (a checkout from before it has none)
try { maps = new (await import(pathToFileURL(resolve(root, 'server/maps.js')).href)).MapFiles(); } catch { /* none */ }
let bcast = 0;
function battle() {
  const game = new Game({ seed: 7, bots: BOTS, maxPlayers: 32, log: () => {}, ...(maps && MATCHES > 1 ? { maps } : {}) });
  const conns = [];
  for (let i = 0; i < CLIENTS + VIEWERS; i++) {
    const ws = new FakeWS(), viewer = i >= CLIENTS;
    game.handleConnection(ws, 'bench' + i);
    ws.recv(new P.Writer().u8(P.C.HELLO).u16(PROTOCOL_VERSION).str('').str(viewer ? '' : 'p' + i).u8(viewer ? 1 : 0).bytes());
    if (game.mapFile) ws.recv(P.mapReady(game.mapFile.hash));   // (an older checkout, --root, has no handshake)
    if (!viewer) ws.recv(new P.Writer().u8(P.C.SPAWN).u8(255).u8(0).bytes());
    conns.push({ ws, viewer, seq: 0, k: i });
  }
  // time the broadcast inside update()
  const orig = game.broadcast;
  game.broadcast = function () { const t = performance.now(); orig.call(this); bcast += performance.now() - t; };
  return { game, conns };
}
const battles = Array.from({ length: MATCHES }, battle);
const { game, conns } = battles[0];

let total = 0, worst = 0;
const per = [];
for (let t = 0; t < WARM + TICKS; t++) {
  for (const { game, conns } of battles) for (const c of conns) {
    if (!c.viewer && t % 2 === c.k % 2) {
      const inp = P.quantizeInput({ seq: ++c.seq, buttons: ((t + c.k * 37) % 300 > 250 ? BTN.FIRE : 0) | BTN.SPRINT, yaw: Math.sin(t * 0.004 + c.k) * 3, pitch: 0.05,
        mx: Math.sin(t * 0.011 + c.k), mz: 1, weapon: 0, renderTick: game.tick - 6 });
      const w = new P.Writer().u8(P.C.INPUT).u8(1); P.writeInput(w, inp); c.ws.recv(w.bytes());
    }
    while (c.ws.acks.length > 3) c.ws.recv(P.ackMessage(c.ws.acks.shift()));   // confirm ~150 ms late
  }
  if (t === WARM) { bcast = 0; }
  const t0 = performance.now();
  for (const { game } of battles) game.update();
  const d = performance.now() - t0;
  if (t >= WARM) { total += d; per.push(d); if (d > worst) worst = d; }
}
per.sort((x, y) => x - y);
const out = {
  root, ticks: TICKS, players: game.players.size, viewers: game.spectators.size, ...(MATCHES > 1 ? { matches: MATCHES } : {}),
  updateMs: +(total / TICKS).toFixed(4), broadcastMsPerSnapshot: +(bcast / (TICKS / 3)).toFixed(4),   // (all matches' broadcasts in a snapshot tick)
  p99Ms: +per[Math.floor(per.length * 0.99)].toFixed(3), maxMs: +worst.toFixed(3),
  kbPerClientSec: +(conns[0].ws.bytes / 1024 / ((WARM + TICKS) / 60)).toFixed(2),
  // the average over every player client (client 0 alone, above, may happen to stay close to the fighting)
  ...(MATCHES > 1 ? { updateMsPerMatch: +(total / TICKS / MATCHES).toFixed(4), heapMB: Math.round(process.memoryUsage().heapUsed / 1048576) } : {}),
  kbAvgClientSec: +(conns.filter((c) => !c.viewer).reduce((a, c) => a + c.ws.bytes, 0) / CLIENTS / 1024 / ((WARM + TICKS) / 60)).toFixed(2),
  // interest management (where the game has it): the share of soldier / vehicle records sent fresh, the rest held
  ...(game.interestStats ? { freshShare: +(game.interestStats.fresh / Math.max(1, game.interestStats.records)).toFixed(3) } : {}),
};
if (process.argv.includes('--json')) console.log(JSON.stringify(out));
else console.log(out);
