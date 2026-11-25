// Client netcode timing: records what a server sends one player over a seeded battle (snapshots, mostly as deltas,
// events, rosters), then feeds that stream through a checkout's public/js/net.js - delta rebuild, ack, clock and
// jitter tracking, dispatch, the interpolation buffer - and times it. Runs on any checkout, so a branch can be
// compared with an older commit checked out beside it (git worktree):
//   node tools/bench-client.js [--root dir] [--ticks 6000] [--reps 15] [--json]
// The browser-only globals net.js touches (sessionStorage, document, addEventListener) are stubbed, and its
// absolute imports (/shared/, /fieldkit/, /js/) are mapped onto the checkout.
import { register } from 'node:module';
import { EventEmitter } from 'node:events';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const root = resolve(arg('root', resolve(import.meta.dirname, '..')));
const here = resolve(import.meta.dirname, '..');
const TICKS = Number(arg('ticks', 6000)), REPS = Number(arg('reps', 15));
const url = (r, p) => pathToFileURL(resolve(r, p)).href;

register('data:text/javascript,' + encodeURIComponent(`
  const ROOT = ${JSON.stringify(pathToFileURL(root + '/').href)};
  export async function resolve(spec, ctx, next) {
    // (a checkout from before the rename has the engine at engine/, imported as /engine/)
    for (const [p, d] of [['/shared/', 'shared/'], ['/fieldkit/', 'fieldkit/'], ['/engine/', 'engine/'], ['/js/', 'public/js/']])
      if (spec.startsWith(p)) return { url: ROOT + d + spec.slice(p.length), shortCircuit: true };
    return next(spec, ctx);
  }`));
globalThis.addEventListener = () => {};
globalThis.document = { addEventListener() {}, hidden: false };
globalThis.sessionStorage = { getItem: () => '', setItem() {} };

// ---- record the stream (the server of the checkout this tool lives in: the bytes are the same on every checkout)
let a = 1234567;
Math.random = () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const { Game } = await import(url(here, 'server/game.js'));
const P = await import(url(here, 'shared/protocol.js'));
const { PROTOCOL_VERSION, BTN } = await import(url(here, 'shared/constants.js'));
const msgs = [];
const rec = new P.SnapshotBaselines(), acks = [];
const ws = Object.assign(new EventEmitter(), { open: true, bufferedAmount: 0, close() {}, terminate() {},
  send(b) { const u = new Uint8Array(b).slice(); msgs.push(u); if (u[0] === P.S.SNAPSHOT || u[0] === P.S.DELTA) { const x = rec.expand(u); if (x) acks.push(x.tick); } } });
const game = new Game({ seed: 7, bots: 31, log: () => {} });
game.handleConnection(ws, 'bench');
const recv = (bytes) => ws.emit('message', Buffer.from(bytes), true);
recv(new P.Writer().u8(P.C.HELLO).u16(PROTOCOL_VERSION).str('').str('bench').u8(0).bytes());
if (game.mapFile) recv(P.mapReady(game.mapFile.hash));
recv(new P.Writer().u8(P.C.SPAWN).u8(255).u8(0).bytes());
let seq = 0;
for (let t = 0; t < TICKS; t++) {
  const inp = P.quantizeInput({ seq: ++seq, buttons: BTN.SPRINT | (t % 300 > 250 ? BTN.FIRE : 0), yaw: Math.sin(t * 0.004) * 3, pitch: 0.05, mx: Math.sin(t * 0.011), mz: 1, weapon: 0, renderTick: game.tick - 6 });
  const w = new P.Writer().u8(P.C.INPUT).u8(1); P.writeInput(w, inp); recv(w.bytes());
  while (acks.length > 3) recv(P.ackMessage(acks.shift()));
  game.update();
}
const buffers = msgs.map((u) => u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength));   // as a browser hands them over
const S = P.S;

// ---- feed it through the checkout's Net
const { Net } = await import(url(root, 'public/js/net.js'));
let sink = 0;
const handlers = {
  welcome() {}, status() {}, disconnected() {}, kicked() {}, callout() {},
  snapshot(r) { const tick = r.u32(); sink += r.u32(); net.pushSnapshot({ tick }); },
  events(r) { sink += r.u32() + r.u16(); },
  roster(r) { sink += r.u8(); },
};
const net = new Net(handlers);
const sock = { readyState: 1, bufferedAmount: 0, sent: 0, send(b) { this.sent += b.byteLength; }, close() {} };
let best = Infinity, snaps = 0;
for (let k = 0; k < REPS; k++) {
  net.ws = sock; net.state = 'open'; net.baselines.clear(); net.snaps.length = 0;
  net.lastSnapAt = 0; net.offset = 0;
  const t0 = performance.now();
  snaps = 0;
  for (const b of buffers) {
    const ty = new Uint8Array(b)[0];
    if (ty === S.WELCOME || ty === S.MAP) continue;   // (the handshake downloads and starts ping timers: not part of the steady state)
    net.onMessage(b);
    if (ty === S.SNAPSHOT || ty === S.DELTA) { snaps++; const s = net.snaps; if (s.length) net.sample(s[s.length - 1].tick - 4.5); }
  }
  best = Math.min(best, performance.now() - t0);
}
clearInterval(net.pingTimer); clearInterval(net.quickTimer);
const out = { root, messages: buffers.length, snapshots: snaps, usPerMessage: +(best / buffers.length * 1000).toFixed(3), usPerSnapshot: +(best / snaps * 1000).toFixed(3), sink: sink > 0 };
if (process.argv.includes('--json')) console.log(JSON.stringify(out));
else console.log(out);
