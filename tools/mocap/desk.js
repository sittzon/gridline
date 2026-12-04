// The desk page: answers phones' offers (WebRTC: video, keypoints, clock pings), runs webcams on this computer itself,
// shows each camera with its skeleton and timing, lines every camera's frames up on this page's clock and records
// takes (tools/mocap/out/takes/*.json) for the calibration and triangulation to come.
import { drawQr } from './qr.js';
import { ClockSync } from './clock.js';
import { PoseRunner } from './pose.js';
import { drawSkeleton, NAMES } from './skeleton.js';

const $ = (id) => document.getElementById(id);
const HDR = { 'X-Mocap': '1' };
const COLORS = ['#f2c14e', '#6bc7ff', '#ff8a6b', '#9fe0a8', '#d69cff', '#ffd6e0', '#7df0e0', '#c9c27a'];
const KEEP = 6000;   // ms of frames kept per camera for the view and the chart
const cams = new Map();   // id -> camera
let colorN = 0, model = 'full', take = null;

async function api(path, opts = {}) {
  const r = await fetch(path, { cache: 'no-store', ...opts, headers: { ...HDR, ...(opts.headers || {}) } });
  if (r.status === 204) return null;
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body.error || `HTTP ${r.status}`);
  return body;
}
const iceDone = (p) => new Promise((resolve) => {
  if (p.iceGatheringState === 'complete') return resolve();
  const t = setTimeout(resolve, 3000);
  p.addEventListener('icegatheringstatechange', () => { if (p.iceGatheringState === 'complete') { clearTimeout(t); resolve(); } });
});

// ----- a camera's tile -----
function addCam(id, kind, name) {
  $('empty')?.remove();
  const c = { id, kind, name, color: COLORS[colorN++ % COLORS.length], clock: kind === 'phone' ? new ClockSync() : null, frames: [], last: null, lastMsg: performance.now(),
    info: null, st: { frames: 0, found: 0, ms: 0, age: 0, aged: 0, t0: performance.now() }, shown: '', pc: null, runner: null, stream: null };
  const el = document.createElement('div');
  el.className = 'tile';
  el.innerHTML = `<header><span class="sw" style="background:${c.color}"></span><b></b><span class="dim small">${kind}</span><button title="Remove">×</button></header>
    <div class="view"><video muted playsinline autoplay></video><canvas></canvas></div><div class="stats"></div>`;
  $('tiles').append(el);
  c.el = el; c.video = el.querySelector('video'); c.canvas = el.querySelector('canvas'); c.statsEl = el.querySelector('.stats');
  el.querySelector('b').textContent = name;
  el.querySelector('button').onclick = () => removeCam(c);
  cams.set(id, c);
  return c;
}

function removeCam(c) {
  if (c.pc) c.pc.close();
  if (c.runner) c.runner.stop();
  if (c.stream) c.stream.getTracks().forEach((t) => t.stop());
  c.el.remove(); cams.delete(c.id);
  fillLocal();
}

// a frame from any camera: its time put on this page's clock
function onFrame(c, f) {
  c.lastMsg = performance.now();
  if (f.hb) return;   // a phone's heartbeat
  const d = c.clock ? (c.clock.ready ? c.clock.toDesk(f.t) : null) : f.t;
  const fr = { d, t: f.t, n: f.n, k: f.k, wk: f.wk, ms: f.ms, w: f.w, h: f.h, src: f.src };
  c.last = fr;
  if (d != null) {
    c.frames.push(fr);
    while (c.frames.length && c.frames[0].d < performance.now() - KEEP) c.frames.shift();
    c.st.age += performance.now() - d; c.st.aged++;
  }
  c.st.frames++; if (f.k) c.st.found++; c.st.ms += f.ms;
  if (take && d != null) {
    const tc = take.cams[c.id] ||= { name: c.name, kind: c.kind, frames: 0 };
    tc.w = f.w; tc.h = f.h; tc.frames++;
    (take.frames[c.id] ||= []).push({ d: Math.round(d * 100) / 100, t: f.t, n: f.n, src: f.src, ms: f.ms, k: f.k, wk: f.wk });
  }
}

// ----- phones -----
async function pollOffers() {
  let after = 0;
  for (;;) {
    try {
      const o = await api(`api/offer?after=${after}`);
      if (o) { after = o.id; accept(o).catch((e) => console.warn('mocap: answer failed', e)); }
    } catch (e) { console.warn('mocap: offers', e); await new Promise((r) => setTimeout(r, 2000)); }
  }
}

async function accept(o) {
  const id = `phone:${o.dev}`;
  let c = cams.get(id);
  if (c && c.pc) c.pc.close();
  if (!c) c = addCam(id, 'phone', o.name);
  c.clock = new ClockSync();   // a new page on the phone: a new clock
  const pc = c.pc = new RTCPeerConnection();
  pc.ontrack = (e) => {
    try { if ('jitterBufferTarget' in e.receiver) e.receiver.jitterBufferTarget = 0; else e.receiver.playoutDelayHint = 0; } catch { /* optional */ }
    c.video.srcObject = e.streams[0] || new MediaStream([e.track]);
  };
  pc.ondatachannel = (e) => {
    const ch = e.channel;
    if (ch.label === 'pose') ch.onmessage = (m) => { if (pc === c.pc) onFrame(c, JSON.parse(m.data)); };
    else if (ch.label === 'sync') { c.syncCh = ch; ch.onmessage = (m) => { const r = JSON.parse(m.data), b = performance.now(); c.clock.add(r.a, r.c, b); if (take) (take.clocks[c.id] ||= []).push([Math.round(b * 100) / 100, Math.round(r.a * 100) / 100, Math.round(r.c * 100) / 100]); }; }
    else if (ch.label === 'ctl') {
      c.ctlCh = ch;
      ch.onopen = () => ch.send(JSON.stringify({ type: 'config', model }));
      ch.onmessage = (m) => { const msg = JSON.parse(m.data); if (msg.type === 'info') { c.info = msg; c.name = msg.name; c.el.querySelector('b').textContent = msg.name; } };
    }
  };
  await pc.setRemoteDescription({ type: 'offer', sdp: o.sdp });
  await pc.setLocalDescription(await pc.createAnswer());
  await iceDone(pc);
  await api('api/answer', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: o.id, sdp: pc.localDescription.sdp }) });
}

// clock pings, four a second to each phone
setInterval(() => { for (const c of cams.values()) if (c.syncCh && c.syncCh.readyState === 'open') c.syncCh.send(JSON.stringify({ a: performance.now() })); }, 250);

// ----- webcams on this computer -----
async function fillLocal() {
  const sel = $('localSel');
  let devs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
  sel.length = 1;
  devs.forEach((d, i) => { if (!cams.has(`local:${d.deviceId}`)) sel.add(new Option(d.label || `Camera ${i + 1} (labels once allowed)`, d.deviceId || `#${i}`)); });
}
$('localAdd').onclick = async () => {
  let deviceId = $('localSel').value;
  try {
    const s = await navigator.mediaDevices.getUserMedia({ video: { ...(deviceId && !deviceId.startsWith('#') ? { deviceId: { exact: deviceId } } : {}), width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } }, audio: false });
    const tr = s.getVideoTracks()[0];
    deviceId = tr.getSettings().deviceId || deviceId || 'default';
    if (cams.has(`local:${deviceId}`)) { s.getTracks().forEach((t) => t.stop()); return; }
    const c = addCam(`local:${deviceId}`, 'webcam', tr.label || 'Webcam');
    c.stream = s; c.video.srcObject = s;
    const st = tr.getSettings();
    c.info = { name: c.name, model, cam: { width: st.width, height: st.height, frameRate: st.frameRate, label: tr.label } };
    c.runner = new PoseRunner(c.video, (f) => onFrame(c, f));
    c.runner.setModel(model).then(() => { c.info.delegate = c.runner.delegate; }).catch((e) => { c.statsEl.textContent = `Pose model failed to load: ${e.message}`; });
    c.runner.start();
    fillLocal();
  } catch (e) { alert(`Camera: ${e.message}`); }
};
navigator.mediaDevices.addEventListener?.('devicechange', fillLocal);
fillLocal();

$('model').onchange = () => {
  model = $('model').value;
  for (const c of cams.values()) {
    if (c.runner) c.runner.setModel(model).then(() => { c.info.model = model; c.info.delegate = c.runner.delegate; });
    if (c.ctlCh && c.ctlCh.readyState === 'open') c.ctlCh.send(JSON.stringify({ type: 'config', model }));
  }
};

// ----- takes -----
$('rec').onclick = async () => {
  if (!take) {
    take = { version: 1, tool: 'gridline-mocap', started: new Date().toISOString(), deskStart: performance.now(), landmarks: NAMES,
      units: { d: 'ms, this page\'s clock', t: 'ms, the camera\'s own clock', k: 'x, y in 1e-4 of the image, visibility %', wk: 'mm about the hips (MediaPipe world landmarks)' },
      cams: {}, frames: {}, clocks: {} };
    $('rec').textContent = 'Stop'; $('rec').className = 'rec';
    return;
  }
  const t = take; take = null;
  t.deskEnd = performance.now();
  for (const c of cams.values()) if (t.cams[c.id]) Object.assign(t.cams[c.id], { info: c.info, clock: c.clock?.best || null });
  $('rec').textContent = 'Record'; $('rec').className = 'primary'; $('rec').disabled = true;
  $('takeInfo').textContent = 'Saving…';
  try {
    const r = await api('api/take', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(t) });
    const n = Object.values(t.cams).map((c) => `${c.name}: ${c.frames}`).join(', ');
    $('takeInfo').innerHTML = `Saved <code></code><br>${((t.deskEnd - t.deskStart) / 1000).toFixed(1)} s · frames ${n || 'none'}`;
    $('takeInfo').querySelector('code').textContent = r.file;
  } catch (e) { $('takeInfo').textContent = `Not saved: ${e.message}`; }
  $('rec').disabled = false;
};

// ----- drawing -----
function fit(canvas) {
  const b = canvas.getBoundingClientRect(), dpr = devicePixelRatio || 1;
  const W = Math.round(b.width * dpr), H = Math.round(b.height * dpr);
  if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
  return [W, H, dpr];
}

function drawTiles() {
  for (const c of cams.values()) {
    const [W, H] = fit(c.canvas), ctx = c.canvas.getContext('2d');
    ctx.clearRect(0, 0, W, H);
    const f = c.last;
    if (f && f.k && performance.now() - c.lastMsg < 500) {
      const s = Math.min(W / f.w, H / f.h);
      drawSkeleton(ctx, f.k, f.w, f.h, (W - f.w * s) / 2, (H - f.h * s) / 2, s, c.color);
    }
    c.el.classList.toggle('lost', performance.now() - c.lastMsg > 3000);
  }
}

function drawChart() {
  const cv = $('chart'), [W, H, dpr] = fit(cv), ctx = cv.getContext('2d'), j = +$('joint').value;
  ctx.clearRect(0, 0, W, H);
  const now = performance.now(), span = 5000, x = (d) => ((d - (now - span)) / span) * W, top = 34 * dpr, bot = H - 10 * dpr;
  ctx.strokeStyle = '#2c322b'; ctx.lineWidth = 1;
  for (let s = 0; s <= 5; s++) { const X = x(now - s * 1000); ctx.beginPath(); ctx.moveTo(X, top); ctx.lineTo(X, bot); ctx.stroke(); }
  for (const c of cams.values()) {
    const pts = c.frames.filter((f) => f.k && f.k[j * 3 + 2] > 40 && f.d > now - span);
    if (pts.length < 2) continue;
    let lo = Infinity, hi = -Infinity;
    for (const f of pts) { const y = f.k[j * 3 + 1]; lo = Math.min(lo, y); hi = Math.max(hi, y); }
    const r = Math.max(hi - lo, 200);
    ctx.strokeStyle = c.color; ctx.lineWidth = 2 * dpr; ctx.beginPath();
    pts.forEach((f, i) => { const Y = top + ((f.k[j * 3 + 1] - lo) / r) * (bot - top); i ? ctx.lineTo(x(f.d), Y) : ctx.moveTo(x(f.d), Y); });
    ctx.stroke();
  }
}

(function frame() { drawTiles(); drawChart(); requestAnimationFrame(frame); })();

// the numbers under each camera, once a second
setInterval(() => {
  for (const c of cams.values()) {
    const s = (performance.now() - c.st.t0) / 1000, st = c.st, f = c.last, i = c.info || {};
    const lines = [
      `${(st.frames / s).toFixed(1)} fps · pose ${st.frames ? (st.ms / st.frames).toFixed(1) : '-'} ms · seen ${st.frames ? Math.round((st.found / st.frames) * 100) : 0}% · ${f ? `${f.w}×${f.h}` : '-'} · ${i.model || model}${i.delegate ? ` ${i.delegate}` : ''}`,
      c.clock ? (c.clock.ready ? `clock ${c.clock.offset >= 0 ? '+' : ''}${c.clock.offset.toFixed(1)} ms ±${(c.clock.best.spread / 2).toFixed(1)} · ping ${c.clock.best.rtt.toFixed(1)} ms` : 'clock: syncing…') : 'clock: this computer',
      `capture → here ${st.aged ? (st.age / st.aged).toFixed(0) : '-'} ms · frame time from ${f ? ({ cap: 'the capture', cb: 'the frame callback', raf: 'animation frames' })[f.src] || f.src : '-'}`,
    ];
    if (performance.now() - c.lastMsg > 3000) lines.unshift(c.kind === 'phone' ? 'LOST: is the phone page still open?' : 'no frames');
    c.statsEl.textContent = lines.join('\n');
    Object.assign(st, { frames: 0, found: 0, ms: 0, age: 0, aged: 0, t0: performance.now() });
  }
  if (take) $('takeInfo').textContent = `Recording ${((performance.now() - take.deskStart) / 1000).toFixed(0)} s · ${Object.values(take.cams).map((c) => `${c.name}: ${c.frames}`).join(', ') || 'no frames yet'}`;
}, 1000);

// ----- the phone link -----
(async () => {
  try {
    const info = await api('api/link');
    if (!info.ok) { $('url').textContent = info.error; return; }
    drawQr($('qr'), info.url, 6);
    $('url').textContent = info.url.replace(/#.*/, '#…');
    if (info.urls.length > 1) $('urls').textContent = `If the phone can't reach that address, try one of this computer's others: ${info.urls.slice(1).join('  ')}`;
    pollOffers();
  } catch (e) { $('url').textContent = `The phone link didn't open: ${e.message}`; }
})();
