// Runs on a phone: films, finds the pose in every frame itself, and sends the keypoints (and a smaller video for the
// desk's view) to the desk page over a direct WebRTC link. The server only passes the connection's offer and answer.
// Channels: 'pose' a frame's keypoints each (unordered, never resent: a late one is no use), 'sync' the desk's clock
// pings answered at once, 'ctl' settings from the desk and what this camera is.
import { PoseRunner } from './pose.js';
import { drawSkeleton } from './skeleton.js';
import { TakeRecorder, upload } from './recorder.js';

const $ = (id) => document.getElementById(id);
const token = decodeURIComponent(location.hash.slice(1));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const store = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch { return null; } };

const dev = store('gl.mocap.dev') || (() => { const d = Math.random().toString(36).slice(2, 12); store('gl.mocap.dev', d); return d; })();
const guessName = () => { const ua = navigator.userAgent; return /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : (/Android[^;]*;\s*([^;)]+)/.exec(ua)?.[1] || 'Phone').trim(); };
$('name').value = store('gl.mocap.name') || `${guessName()} ${dev.slice(0, 3)}`;
$('name').addEventListener('change', () => { store('gl.mocap.name', $('name').value); sendInfo(); });

let stream = null, track = null, pc = null, session = 0, wakeLock = null;
let poseCh = null, syncCh = null, ctlCh = null;
const runner = new PoseRunner($('preview'), onPose);
let last = null, lastSend = 0;
const st = { frames: 0, found: 0, ms: 0, t0: performance.now() };

function status(text, kind = '') { $('status').textContent = text; $('status').className = kind; }

if (!token) status('This page needs the link from the QR code on the desk page.', 'bad');
else if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) status('The camera is blocked on this connection. Open the link from the QR code (it starts with https).', 'bad');

$('startBtn').addEventListener('click', async () => {
  $('startBtn').disabled = true;
  try {
    await openCamera();
    $('startBtn').classList.add('hidden');
    keepAwake();
    status('Loading the pose model…');
    runner.setModel('full').then(() => { sendInfo(); }).catch((e) => status(`Pose model failed to load: ${e.message}. Is the phone online?`, 'bad'));
    runner.start();
    connect();
  } catch (e) {
    console.error(e);
    status(e.name === 'NotAllowedError' ? 'Camera permission was refused. Allow it in the browser settings and reload.' : `Camera error: ${e.message}`, 'bad');
    $('startBtn').disabled = false;
  }
});

async function openCamera(deviceId) {
  const video = { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } };
  if (deviceId) video.deviceId = { exact: deviceId }; else video.facingMode = { ideal: 'environment' };
  const s = await navigator.mediaDevices.getUserMedia({ video, audio: false });
  if (stream) stream.getTracks().forEach((t) => t.stop());
  stream = s; track = s.getVideoTracks()[0];
  $('preview').srcObject = s;
  const cams = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
  const sel = $('camSelect'), cur = track.getSettings().deviceId;
  sel.innerHTML = '';
  cams.forEach((c, i) => { const o = new Option(c.label || `Camera ${i + 1}`, c.deviceId); o.selected = c.deviceId === cur; sel.add(o); });
  $('camRow').classList.toggle('hidden', cams.length < 2);
  if (pc) { const snd = pc.getSenders().find((x) => x.track && x.track.kind === 'video'); if (snd) await snd.replaceTrack(track); }
  sendInfo();
}
$('camSelect').addEventListener('change', (e) => openCamera(e.target.value).catch((err) => status(`Camera error: ${err.message}`, 'bad')));

async function keepAwake() {
  try { if ('wakeLock' in navigator && document.visibilityState === 'visible') wakeLock = await navigator.wakeLock.request('screen'); } catch { /* the page says to keep it open */ }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && stream) { keepAwake(); if (!pc || pc.connectionState !== 'connected') connect(); }
});
addEventListener('pagehide', () => { session++; if (pc) pc.close(); });

function onPose(f) {
  last = f;
  st.frames++; if (f.k) st.found++; st.ms += f.ms;
  if (poseCh && poseCh.readyState === 'open' && poseCh.bufferedAmount < 256 * 1024) { poseCh.send(JSON.stringify(f)); lastSend = performance.now(); }
}
// a heartbeat when no frames go (model loading, nobody in view is still a frame): the desk notices a page gone quickly
setInterval(() => { if (poseCh && poseCh.readyState === 'open' && performance.now() - lastSend > 400) { poseCh.send('{"hb":1}'); lastSend = performance.now(); } }, 250);

setInterval(() => {
  const s = (performance.now() - st.t0) / 1000;
  if (runner.lm) $('stats').textContent = `${(st.frames / s).toFixed(0)} frames/s · pose ${st.frames ? (st.ms / st.frames).toFixed(0) : '-'} ms (${runner.model}, ${runner.delegate}) · someone seen in ${st.frames ? Math.round((st.found / st.frames) * 100) : 0}% · ${last ? `${last.w}×${last.h}` : ''}`;
  Object.assign(st, { frames: 0, found: 0, ms: 0, t0: performance.now() });
}, 1000);

function sendInfo() {
  if (!ctlCh || ctlCh.readyState !== 'open') return;
  const s = track ? track.getSettings() : {};
  ctlCh.send(JSON.stringify({ type: 'info', name: $('name').value, model: runner.model, delegate: runner.delegate, ua: navigator.userAgent,
    cam: { width: s.width, height: s.height, frameRate: s.frameRate, facingMode: s.facingMode, label: track?.label } }));
}

function onControl(m) {
  if (m.type === 'config' && m.model && m.model !== runner.model) {
    status(`Loading the ${m.model} pose model…`);
    runner.setModel(m.model).then(() => { sendInfo(); showConnected(); }).catch((e) => status(`Pose model failed: ${e.message}`, 'bad'));
  }
  if (m.type === 'record') (m.on ? startRec(m.rec) : stopRec()).catch((e) => { tell({ type: 'recording', rec: m.rec, error: e.message }); status(`Recording failed: ${e.message}`, 'bad'); });
}

// the desk records a take: this phone records its own video of it at the camera's full size, and sends it to the desk
// when the take stops (the heavy pose model runs over it there afterwards: refine.js)
let recorder = null;
const tell = (m) => { if (ctlCh && ctlCh.readyState === 'open') ctlCh.send(JSON.stringify(m)); };
async function startRec(rec) {
  if (recorder || !stream) return;
  const r = recorder = new TakeRecorder(stream);
  r.id = rec;
  const t0 = await r.start();
  tell({ type: 'recording', rec, t0, mime: r.type, size: track.getSettings() });
  status('Recording this camera\'s video too…', 'ok');
}
async function stopRec() {
  const r = recorder; recorder = null;
  if (!r) return;
  const blob = await r.stop();
  status(`Sending the video to the desk (${(blob.size / 1e6).toFixed(1)} MB)…`);
  let last = 0;
  await upload(`link/video?token=${encodeURIComponent(token)}&rec=${encodeURIComponent(r.id)}&dev=${encodeURIComponent(dev)}`, blob, {}, (done, total) => {
    if (performance.now() - last > 300) { last = performance.now(); tell({ type: 'upload', rec: r.id, done, total }); }
  });
  tell({ type: 'upload', rec: r.id, done: blob.size, total: blob.size, ok: true });
  showConnected();
}

function showConnected() {
  if (pc && pc.connectionState === 'connected') status('Connected to the desk. Keep this page open.', 'ok');
}

// the skeleton over the preview, as the desk sees it
const over = $('over'), octx = over.getContext('2d');
(function draw() {
  const v = $('preview'), box = v.getBoundingClientRect(), dpr = devicePixelRatio || 1;
  const W = Math.round(box.width * dpr), H = Math.round(box.height * dpr);
  if (over.width !== W || over.height !== H) { over.width = W; over.height = H; }
  octx.clearRect(0, 0, W, H);
  if (last && last.k && v.videoWidth && performance.now() - last.t < 500) {
    const s = Math.min(W / v.videoWidth, H / v.videoHeight);
    drawSkeleton(octx, last.k, v.videoWidth, v.videoHeight, (W - v.videoWidth * s) / 2, (H - v.videoHeight * s) / 2, s);
  }
  requestAnimationFrame(draw);
})();

async function api(path, opts = {}) {
  const r = await fetch(path, { cache: 'no-store', ...opts });
  if (r.status === 204) return null;
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(body.error || `HTTP ${r.status}`), { status: r.status });
  return body;
}
const iceDone = (p) => new Promise((resolve) => {
  if (p.iceGatheringState === 'complete') return resolve();
  const t = setTimeout(resolve, 3000);
  p.addEventListener('icegatheringstatechange', () => { if (p.iceGatheringState === 'complete') { clearTimeout(t); resolve(); } });
});

async function connect() {
  const my = ++session;
  if (pc) pc.close();
  status('Connecting to the desk…');
  const p = pc = new RTCPeerConnection();   // same network: no STUN or TURN servers needed
  const sender = p.addTrack(track, stream);
  poseCh = p.createDataChannel('pose', { ordered: false, maxRetransmits: 0 });
  syncCh = p.createDataChannel('sync', { ordered: false, maxRetransmits: 0 });
  ctlCh = p.createDataChannel('ctl');
  syncCh.onmessage = (e) => { const m = JSON.parse(e.data); syncCh.send(JSON.stringify({ a: m.a, c: performance.now() })); };
  ctlCh.onopen = sendInfo;
  ctlCh.onmessage = (e) => onControl(JSON.parse(e.data));
  p.addEventListener('connectionstatechange', () => {
    if (my !== session) return;
    const s = p.connectionState;
    if (s === 'connected') showConnected();
    else if (s === 'failed' || s === 'closed') { status('Lost the connection. Retrying…', 'bad'); setTimeout(() => my === session && connect(), 1500); }
    else if (s === 'disconnected') { status('Connection interrupted…', 'bad'); setTimeout(() => my === session && p.connectionState === 'disconnected' && connect(), 4000); }
  });
  try {
    await p.setLocalDescription(await p.createOffer());
    await iceDone(p);
    // the video is only the desk's view of it (the keypoints come from full frames here): keep it light on the phone
    try {
      const params = sender.getParameters();
      if (params.encodings && params.encodings[0]) {
        params.encodings[0].maxBitrate = 1_500_000;
        const w = track.getSettings().width || 1280;
        if (w > 960) params.encodings[0].scaleResolutionDownBy = w / 640;
      }
      await sender.setParameters(params);
    } catch { /* optional */ }
    const { id } = await api('link/offer', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token, dev, name: $('name').value, sdp: p.localDescription.sdp }) });
    status('Waiting for the desk to answer… (is the desk page open?)');
    let answer = null;
    const giveUp = Date.now() + 20000;   // then a fresh offer, so the desk never gets a stale one
    while (!answer && my === session && Date.now() < giveUp) answer = await api(`link/answer?id=${id}&token=${encodeURIComponent(token)}`);
    if (my !== session) return;
    if (!answer) { connect(); return; }
    await p.setRemoteDescription({ type: 'answer', sdp: answer.sdp });
  } catch (e) {
    if (my !== session) return;
    console.error(e);
    if (e.status === 403) { status(e.message, 'bad'); return; }
    status('Could not reach the desk. Retrying…', 'bad');
    await sleep(2000);
    if (my === session) connect();
  }
}
