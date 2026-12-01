// Verifies client-side prediction matches the authoritative server simulation exactly,
// using the real server, the real wire format and the shared sim code.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { saveLevel } from '../tools/save-map.js';
import { C, S, Writer, Reader, writeInput, readSelf, quantizeInput, readMapOffer, mapReady, mapPath } from '../shared/protocol.js';
import { PROTOCOL_VERSION, DT, BTN } from '../shared/constants.js';
import { createPlayerState, copyPlayerState, stepPlayer } from '../shared/sim.js';
import { liveMap } from '../shared/map.js';
import { decodeMap } from '../shared/mapfile.js';
import { parkedPush } from '../shared/vehicles.js';
import { snapshotVehicles } from './snapshot.js';

const BASE = 19000 + Math.floor(Math.random() * 990), procs = [];
// the same land twice: generated, and saved as a map file
const SERVERS = [{ what: 'a generated map', env: { SEED: '1337', SEED_MAX: '0' } }, { what: 'a saved map', env: { LEVELS: 'map:proving-ground,7' } }];
let dir;
before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'gridline-prediction-'));
  writeFileSync(join(dir, 'proving-ground.glmap'), saveLevel('1337', 'proving-ground').bytes);
  await Promise.all(SERVERS.map(({ env }, i) => {
    const proc = spawn(process.execPath, ['server/index.js'], { env: { ...process.env, HISTORY: '0', PORT: String(BASE + i), HOST: '127.0.0.1', BOTS: '0', BOT_FILL: '0', MAPS_DIR: dir, ADMIN_TOKEN: 'prediction-test-only-token', ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
    procs.push(proc);
    return new Promise((res, rej) => { proc.stdout.on('data', (d) => { if (String(d).includes('listening')) res(); }); proc.on('exit', (c) => rej(new Error(`server exited ${c}`))); });
  }));
});
after(() => { for (const proc of procs) proc.kill('SIGTERM'); rmSync(dir, { recursive: true, force: true }); });

for (const [n, { what, env }] of SERVERS.entries()) test(`prediction + reconciliation converges to server state on ${what}`, async () => {
  const PORT = BASE + n;
  let map = null;   // the server's, from its file: what a client predicts on
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`);
  ws.binaryType = 'arraybuffer';
  const snaps = [];
  let resolveSnap, vehicles = [];
  // as the client predicts: the step, then out of any parked vehicle (the spawn is at random round the HQ's depot)
  const step = (s, inp) => { stepPlayer(s, inp, map, DT); for (const v of vehicles) parkedPush(s, v); };
  ws.onmessage = (e) => {
    const r = new Reader(e.data); const t = r.u8();
    if (t === S.MAP) {
      const { hash } = readMapOffer(r);
      fetch(`http://127.0.0.1:${PORT}${mapPath(hash)}`).then((res) => res.arrayBuffer()).then((b) => {
        map = liveMap(decodeMap(b));
        if (env.LEVELS) assert.equal(map.level, 'map:proving-ground');
        ws.send(mapReady(hash));
        ws.send(new Writer().u8(C.SPAWN).u8(255).bytes());
      });
      return;
    }
    if (t === S.SNAPSHOT) { const tick = r.u32(), ack = r.u32(); r.u8(); const s = createPlayerState(); readSelf(r, s); if (s.veh < 0) vehicles = snapshotVehicles(r); snaps.push({ tick, ack, s }); resolveSnap?.(); }
  };
  await new Promise((r) => (ws.onopen = r));
  ws.send(new Writer().u8(C.HELLO).u16(PROTOCOL_VERSION).str('').str('pred').bytes());
  const waitAlive = async () => { for (;;) { await new Promise((r) => (resolveSnap = r)); const l = snaps[snaps.length - 1]; if (l.s.alive) return l; } };
  const spawnSnap = await waitAlive();

  // predict locally from the authoritative spawn state
  const pred = createPlayerState(); copyPlayerState(pred, spawnSnap.s);
  const pending = [];
  let seq = spawnSnap.ack;
  let maxErr = 0;
  for (let i = 0; i < 240; i++) {
    const inp = quantizeInput({
      seq: ++seq, buttons: (i % 50 === 10 ? BTN.JUMP : 0) | (i > 120 ? BTN.SPRINT : 0) | (i > 200 ? BTN.FIRE : 0),
      yaw: -Math.PI / 2 + Math.sin(i * 0.03) * 0.8, pitch: 0.05, mx: i % 90 < 45 ? 0.3 : -0.3, mz: 1, weapon: 0, renderTick: 0,
    });
    step(pred, inp);
    pending.push(inp);
    const w = new Writer(); w.u8(C.INPUT).u8(1); writeInput(w, inp); ws.send(w.bytes());
    if (i % 4 === 3) await new Promise((r) => setTimeout(r, 66));
    // reconcile on each new snapshot
    while (snaps.length) {
      const sn = snaps.shift();
      if (!sn.s.alive) continue;
      while (pending.length && pending[0].seq <= sn.ack) pending.shift();
      const re = createPlayerState(); copyPlayerState(re, sn.s);
      for (const p of pending) step(re, p);
      maxErr = Math.max(maxErr, Math.hypot(re.x - pred.x, re.y - pred.y, re.z - pred.z));
      copyPlayerState(pred, re);
    }
  }
  // wait for final ack
  for (let k = 0; k < 40 && (!snaps.length || snaps[snaps.length - 1].ack < seq); k++) await new Promise((r) => setTimeout(r, 50));
  const last = snaps[snaps.length - 1];
  assert.equal(last.ack, seq);
  const err = Math.hypot(last.s.x - pred.x, last.s.y - pred.y, last.s.z - pred.z);
  console.log({ maxReconcileErr: maxErr, finalErr: err, moved: Math.hypot(pred.x - spawnSnap.s.x, pred.z - spawnSnap.s.z), ammo: last.s.mag[0], predAmmo: pred.mag[0] });
  assert.ok(maxErr < 0.01, `prediction drifted ${maxErr}`);
  assert.ok(err < 0.01, `final error ${err}`);
  assert.equal(last.s.mag[0], pred.mag[0]);
  ws.close();
});
