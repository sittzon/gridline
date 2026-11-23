// Arena in the browser: fieldkit's input devices (keyboard, mouse without pointer lock, gamepad, touch), the
// predicted player from client/net.js, others interpolated from snapshots, shots played on the interpolated timeline,
// synthesised sound on AudioCore, the quality governor (frame rate and resolution), and the PWA worker with the
// version-mismatch reload.
import { ArenaClient } from '../client/net.js';
import { InputDevices } from '../../../input/devices.js';
import { AudioCore } from '../../../audio/core.js';
import { registerWorker, reloadForUpdate } from '../../../client/pwa.js';
import { QualityGovernor, deviceProfile } from '../../../quality/index.js';
import { renderSize, deviceClass } from '../../../gfx/device.js';
import { FrameProfiler } from '../../../devtools/profiler.js';
import { lerp, lerpAngle } from '../../../core/math.js';
import { TICK_MS, SNAPSHOT_EVERY, E, BTN, ARENA, BLOCKS, rayBlocks } from '../shared/game.js';

const $ = (s) => document.querySelector(s);
const canvas = $('#view'), g = canvas.getContext('2d');

// ---- input: no pointer lock (a top-down game aims at the pointer); the right stick or a touch drag aims too ----
class ArenaInput extends InputDevices {
  constructor() { super(canvas, { pointerLock: false, preventKeys: ['Space', 'ArrowUp', 'ArrowDown'] }); this.padAim = null; this.padFire = false; if (this.isTouch) this.setupTouch($('#touch')); }
  padGame(gp, b) {
    const x = gp.axes[2] || 0, y = gp.axes[3] || 0;
    if (Math.hypot(x, y) > 0.4) this.padAim = Math.atan2(x, -y);
    this.padFire = b(7);
  }
}
const input = new ArenaInput();

// ---- sound: a shot, from the engine's noise and tone voices, placed in the world ----
class ArenaAudio extends AudioCore {
  shot(x, z, own) {
    const c = this._chain(own ? null : [x, 0, z], own ? 0.35 : 0.5, 80, 0.4);
    if (!c) return;
    this._noise(c.out, c.when, 0.12, { type: 'bandpass', freq: 1800, q: 0.7, gain: 1, decay: 0.12 });
    this._tone(c.out, c.when, 0.09, 180, 60, 0.6);
  }
  hit() { const c = this._chain(null, 0.25); if (c) this._tone(c.out, c.when, 0.06, 1400, 900, 0.4, 'triangle'); }
}
const audio = new ArenaAudio();

// ---- the match ----
const feed = [];
const client = new ArenaClient({
  name: 'Player',
  onKick: (reason) => { if (/out of date/.test(reason)) reloadForUpdate({ key: 'arena.reload' }); },
  onEvent: (e) => { if (e.kind === E.KILL) { const n = (id) => client.last?.players.get(id)?.name || '?'; feed.unshift(`${n(e.killer)} ✕ ${n(e.victim)}`); feed.length = Math.min(feed.length, 5); if (e.killer === client.id) audio.hit(); } },
});
$('#name').value = localStorage.getItem('arena.name') || '';
$('#join form').addEventListener('submit', (ev) => {
  ev.preventDefault();
  const name = $('#name').value.trim() || 'Player';
  localStorage.setItem('arena.name', name);
  client.name = name; client.connect(); audio.init(); audio.setVolume(0.7);
  $('#join').hidden = true;
});
registerWorker({ onUpdate: () => { if (client.net.state !== 'open') location.reload(); } });

// ---- quality: the canvas renders at the engine's pixel budget times the governor's scale. Arena's only GPU track is
// resolution (no effects, no CPU levels), and the governor paces frames to an even divisor of the refresh ----
const view = { dynScale: 1 };
const quality = new QualityGovernor({
  device: deviceClass(),
  policy: { steps: [[1, 0], [0.85, 0], [0.7, 0], [0.5, 0]], keep: 2, trial: 1, start: 0 },
  profile: deviceProfile({ storage: localStorage, key: 'arena.quality', id: deviceClass() }),
  apply: ({ gpu }) => { view.dynScale = gpu[0]; },
});
function resize() {
  const d = devicePixelRatio || 1, [w, h] = renderSize(Math.round(innerWidth * d), Math.round(innerHeight * d), view.dynScale);
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
}

// ---- the frame ----
const tracers = [];
let acc = 0, last = performance.now(), cooldown = 0;
const prof = new FrameProfiler();
window.ARENA = { client, input, quality, prof: (s) => prof.run(s) };
function aimNow() {
  if (input.padAim !== null && input.device === 'pad') return input.padAim;
  if (input.isTouch) return -input.yaw;
  const cx = innerWidth / 2, cy = innerHeight / 2;   // the player is drawn in the middle
  return Math.atan2(input.pointer.x - cx, -(input.pointer.y - cy));
}
function frame(now) {
  requestAnimationFrame(frame);
  quality.tick(now);
  if (!quality.shouldDraw(now)) return;
  const raw = now - last, dt = Math.min(0.1, raw / 1000); last = now;
  prof.frame(now);
  input.pollGamepad(dt);
  // fixed 60 Hz input ticks, whatever the display rate
  acc += dt * 1000;
  while (acc >= TICK_MS) {
    acc -= TICK_MS;
    const k = input.keys, t = input.touch;
    let mx = (k.has('KeyD') ? 1 : 0) - (k.has('KeyA') ? 1 : 0), mz = (k.has('KeyS') ? 1 : 0) - (k.has('KeyW') ? 1 : 0);
    if (t.move) { mx = t.mx; mz = -t.mz; }
    if (input.gp.mx || input.gp.mz) { mx = input.gp.mx; mz = -input.gp.mz; }
    const fire = input.mouse.l || input.padFire || !!t.look || k.has('Space');
    const i = client.input({ mx, mz, aim: aimNow(), buttons: fire ? BTN.FIRE : 0 });
    if (i) {   // the own shot, drawn and heard at once (the server decides what it hit)
      if (cooldown > 0) cooldown--;
      if (fire && cooldown === 0) { cooldown = ARENA.fireTicks; tracers.push({ x: client.self.x, z: client.self.z, aim: i.aim, dist: rayBlocks(client.self.x, client.self.z, i.aim), t: 0 }); audio.shot(client.self.x, client.self.z, true); }
    }
  }
  prof.mark('input');
  client.frame(dt);
  const net = client.net, renderTick = net.serverTick() - net.interpDelay();
  for (let e; (e = client.events.next(renderTick, renderTick - 30));) if (e.kind === E.SHOT) { tracers.push({ ...e, t: 0 }); audio.shot(e.x, e.z, false); }
  audio.setListener(client.self.x, 3, client.self.z, 0);
  prof.mark('net');
  resize();
  draw(renderTick, dt);
  prof.mark('draw');
  quality.frame(raw, performance.now() - now, { hold: document.hidden });
  input.endFrame();
}

function draw(renderTick, dt) {
  const W = canvas.width, H = canvas.height, ppm = Math.min(W, H) / 24;
  const me = client.self, ox = me.x + client.offset[0], oz = me.z + client.offset[2];
  const X = (x) => W / 2 + (x - ox) * ppm, Y = (z) => H / 2 + (z - oz) * ppm;
  g.fillStyle = '#14181c'; g.fillRect(0, 0, W, H);
  g.fillStyle = '#1d2329'; g.fillRect(X(-ARENA.half), Y(-ARENA.half), ARENA.half * 2 * ppm, ARENA.half * 2 * ppm);
  g.strokeStyle = '#262d34'; g.lineWidth = 1;
  for (let v = -ARENA.half; v <= ARENA.half; v += 2) { g.beginPath(); g.moveTo(X(v), Y(-ARENA.half)); g.lineTo(X(v), Y(ARENA.half)); g.moveTo(X(-ARENA.half), Y(v)); g.lineTo(X(ARENA.half), Y(v)); g.stroke(); }
  g.fillStyle = '#3a434c';
  for (const [bx, bz, hw, hd] of BLOCKS) g.fillRect(X(bx - hw), Y(bz - hd), hw * 2 * ppm, hd * 2 * ppm);
  // tracers fade over 0.15 s
  for (let i = tracers.length - 1; i >= 0; i--) {
    const s = tracers[i]; s.t += dt; if (s.t > 0.15) { tracers.splice(i, 1); continue; }
    g.strokeStyle = `rgba(242, 193, 78, ${1 - s.t / 0.15})`; g.lineWidth = Math.max(1, ppm * 0.06);
    g.beginPath(); g.moveTo(X(s.x), Y(s.z)); g.lineTo(X(s.x + Math.sin(s.aim) * s.dist), Y(s.z - Math.cos(s.aim) * s.dist)); g.stroke();
  }
  // everyone else, each interpolated between its own samples (the far ones are refreshed less often)
  for (const [pa, pb, t] of client.others(renderTick)) {
    if (!pa.alive) continue;
    body(X(lerp(pa.x, pb.x, t)), Y(lerp(pa.z, pb.z, t)), lerpAngle(pa.aim, pb.aim, t), ppm, pa.bot ? '#c0564a' : '#d08a3c', pa.name, pa.hp);
  }
  if (me.alive) body(W / 2, H / 2, aimNow(), ppm, '#7fb2d8', null, client.last?.players.get(client.id)?.hp ?? 100);
  const mine = client.last?.players.get(client.id);
  $('#hud').textContent = client.net.state !== 'open' ? client.net.state : `${me.alive ? `HP ${mine?.hp ?? 100}` : 'respawning…'}   SCORE ${mine?.score ?? 0}\nping ${Math.round(client.net.rtt)} ms · ${Math.round(1 / Math.max(1e-3, dt))} fps · ${canvas.width}x${canvas.height}`;
  $('#feed').textContent = feed.join('\n');
}
function body(x, y, aim, ppm, color, name, hp) {
  const r = ARENA.radius * ppm;
  g.fillStyle = color; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  g.strokeStyle = '#e8e4da'; g.lineWidth = Math.max(1, ppm * 0.08);
  g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.sin(aim) * r * 1.6, y - Math.cos(aim) * r * 1.6); g.stroke();
  if (name) { g.fillStyle = '#8b9096'; g.font = `${Math.round(ppm * 0.4)}px system-ui`; g.textAlign = 'center'; g.fillText(`${name} ${hp}`, x, y - r - ppm * 0.25); }
}
requestAnimationFrame(frame);   // (the governor's pacer learns the refresh from the first second of frames)
