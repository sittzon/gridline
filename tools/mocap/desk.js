// The desk page: answers phones' offers (WebRTC: video, keypoints, clock pings), runs webcams on this computer itself,
// shows each camera with its skeleton and timing, lines every camera's frames up on this page's clock and records
// takes (tools/mocap/out/takes/*.json) for the calibration and triangulation to come.
import { drawQr } from './qr.js';
import { ClockSync } from './clock.js';
import { PoseRunner } from './pose.js';
import { drawSkeleton, NAMES } from './skeleton.js';
import { View3D } from './view3d.js';
import { camsFor, liveJoints } from './triangulate.js';
import { camsOf } from './calib.js';
import { TakeRecorder, upload } from './recorder.js';
import { refineTake } from './refine.js';
import { createClipper } from './clipper.js';

const $ = (id) => document.getElementById(id);
const HDR = { 'X-Mocap': '1' };
const COLORS = ['#f2c14e', '#6bc7ff', '#ff8a6b', '#9fe0a8', '#d69cff', '#ffd6e0', '#7df0e0', '#c9c27a'];
const KEEP = 6000;   // ms of frames kept per camera for the view and the chart
const LIVE_KEEP = 45000, LIVE_SECS = 30;   // ms of every camera's frames kept to calibrate from live, and the seconds a live calibration uses
const cams = new Map();   // id -> camera
let colorN = 0, model = 'full', take = null;
let calib = null, lastTake = null, lastTakeName = null, replay = null;
let videos = null;   // the last take's videos: { rec, cams: { id: { state, done, total, error } } }   // replay: { solved, cams, t0, what }
const view = new View3D($('v3'));
const emptyEl = $('empty');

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
    <div class="view"><video muted playsinline autoplay></video><canvas></canvas></div><div class="note"></div><div class="stats"></div>`;
  $('tiles').append(el);
  c.el = el; c.video = el.querySelector('video'); c.canvas = el.querySelector('canvas'); c.statsEl = el.querySelector('.stats'); c.noteEl = el.querySelector('.note');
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
  if (!cams.size) $('tiles').append(emptyEl);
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
    (c.hist ||= []).push({ d: Math.round(d * 100) / 100, t: f.t, n: f.n, src: f.src, ms: f.ms, k: f.k, wk: f.wk });
    while (c.hist[0].d < performance.now() - LIVE_KEEP) c.hist.shift();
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
      ch.onmessage = (m) => { const msg = JSON.parse(m.data); if (msg.type === 'info') { c.info = msg; c.name = msg.name; c.el.querySelector('b').textContent = msg.name; } else if (msg.type === 'recording' || msg.type === 'upload') onVideoMsg(c, msg); };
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
// ----- every camera's own video of a take (recorder.js): phones record and upload theirs, the desk its webcams' -----
function drawVideos() {
  if (!videos) { $('videoInfo').textContent = ''; $('refineBtn').disabled = refining || !$('refineSel').value; return; }
  const parts = Object.entries(videos.cams).map(([id, v]) => {
    const n = esc(cams.get(id)?.name || id);
    return v.state === 'recording' ? `${n} recording` : v.state === 'uploading' ? `${n} sending ${v.total ? Math.round((v.done / v.total) * 100) : 0}%` : v.state === 'saved' ? `${n} ✓` : `${n} <span class="bad">${esc(v.error || 'failed')}</span>`;
  });
  $('videoInfo').innerHTML = parts.length ? `Videos: ${parts.join(' · ')}` : '';
  const ready = lastTake && lastTake.recId === videos.rec && Object.values(videos.cams).some((v) => v.state === 'saved') && !Object.values(videos.cams).some((v) => v.state === 'recording' || v.state === 'uploading');
  $('refineBtn').disabled = refining || !($('refineSel').value || ready);
}
function onVideoMsg(c, m) {
  if (!videos || m.rec !== videos.rec) return;
  const v = videos.cams[c.id] ||= {};
  if (m.type === 'recording') {
    if (m.error) Object.assign(v, { state: 'failed', error: m.error });
    else {
      Object.assign(v, { state: 'recording' });
      const t0 = c.clock?.ready ? c.clock.toDesk(m.t0) : null;   // (when recording began, on the desk's clock: refine.js lines it up exactly)
      const tk = take || lastTake;
      if (tk && t0 != null) (tk.videos ||= {})[c.id] = { t0, type: m.mime };
    }
  } else if (m.ok) Object.assign(v, { state: 'saved', done: m.total, total: m.total });
  else if (m.error) Object.assign(v, { state: 'failed', error: m.error });
  else Object.assign(v, { state: 'uploading', done: m.done, total: m.total });
  drawVideos();
}
async function startVideos(t) {
  videos = { rec: t.recId, cams: {} };
  t.videos = {};
  for (const c of cams.values()) {
    if (c.kind === 'phone' && c.ctlCh?.readyState === 'open') { videos.cams[c.id] = { state: 'recording' }; c.ctlCh.send(JSON.stringify({ type: 'record', on: true, rec: t.recId })); }
    else if (c.stream) {
      try {
        c.recorder = new TakeRecorder(c.stream);
        videos.cams[c.id] = { state: 'recording' };
        const t0 = await c.recorder.start();
        t.videos[c.id] = { t0, type: c.recorder.type };
      } catch (e) { videos.cams[c.id] = { state: 'failed', error: e.message }; c.recorder = null; }
    }
  }
  drawVideos();
}
function stopVideos(t) {
  for (const c of cams.values()) {
    if (c.kind === 'phone' && c.ctlCh?.readyState === 'open') c.ctlCh.send(JSON.stringify({ type: 'record', on: false, rec: t.recId }));
    else if (c.recorder) {
      const r = c.recorder; c.recorder = null;
      const v = videos.cams[c.id];
      r.stop().then((blob) => {
        Object.assign(v, { state: 'uploading', done: 0, total: blob.size }); drawVideos();
        return upload(`api/video?rec=${t.recId}&cam=${encodeURIComponent(c.id)}`, blob, HDR, (done, total) => { Object.assign(v, { done, total }); drawVideos(); });
      }).then(() => { v.state = 'saved'; drawVideos(); }).catch((e) => { Object.assign(v, { state: 'failed', error: e.message }); drawVideos(); });
    }
  }
}

let refining = false;
$('refineSel').onchange = () => drawVideos();
$('refineBtn').onclick = async () => {
  const pick = $('refineSel').value;
  let t = lastTake, from = lastTakeName;
  if (pick) { $('refineInfo').textContent = 'Loading the take…'; t = await api(`api/take?name=${encodeURIComponent(pick)}`).catch(() => null); from = pick; }
  if (!t || !t.recId) { $('refineInfo').textContent = 'That take has no videos to refine.'; return; }
  refining = true; drawVideos();
  const say = (s) => { $('refineInfo').textContent = s; };
  const lines = [];
  try {
    const out = await refineTake(t, {
      name: from,
      fetchVideo: async (id) => { const r = await fetch(`api/video?rec=${t.recId}&cam=${encodeURIComponent(id)}`, { headers: HDR }); return r.ok ? URL.createObjectURL(await r.blob()) : null; },
      onProgress: (id, sec, dur, n) => say(`${cams.get(id)?.name || t.cams[id]?.name || id}: ${sec.toFixed(1)}${dur ? ` of ${dur.toFixed(1)}` : ''} s, ${n} frames…`),
      log: (l) => { lines.push(l); say(l); },
    });
    if (!Object.keys(out.refined.cams).length) { say(`Nothing refined. ${lines.join(' ')}`); return; }
    say('Saving…');
    const r = await api('api/take', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(out) });
    let note = r.solved && !r.solved.error ? `, in 3D: ${Math.round(r.solved.joints * 100)}% of the joints found` : '';
    // the cameras calibrated again from the cleaner keypoints, and the refined take put in 3D with that (on a real
    // two-camera take: the fit 3.7/4.6 -> 3.4/3.9 px, the bones' spread 4.0% -> 2.5%)
    if ($('refineCal').checked) {
      say('Calibrating from the refined keypoints…');
      const lenses = await api('api/lenses').catch(() => null);
      const m = await solveInWorker({ take: out, height: (+$('height').value || 175) / 100, lenses });
      await api('api/calib', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ calib: m.calib }) });
      showCalib(m.calib);
      const again = await api('api/resolve', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: r.name }) });
      note = `, calibrated from it (${m.calib.report.cams.map((x) => `${esc(x.name)} ${x.px.toFixed(1)} px`).join(', ')}) and in 3D with that: ${Math.round(again.joints * 100)}% of the joints found`;
      startReplay(m.solved, m.calib, 'the refined take');
    }
    $('refineInfo').innerHTML = `Refined take saved <code></code>${note}<br>${lines.map(esc).join('<br>')}`;
    $('refineInfo').querySelector('code').textContent = r.file;
    fillTakes();
  } catch (e) { say(`Refining failed: ${e.message}`); }
  finally { refining = false; drawVideos(); }
};

$('rec').onclick = async () => {
  if (!take) {
    take = { version: 1, tool: 'gridline-mocap', started: new Date().toISOString(), deskStart: performance.now(), landmarks: NAMES,
      units: { d: 'ms, this page\'s clock', t: 'ms, the camera\'s own clock', k: 'x, y in 1e-4 of the image, visibility %', wk: 'mm about the hips (MediaPipe world landmarks)' },
      cams: {}, frames: {}, clocks: {}, recId: `rec-${Date.now()}` };
    $('recLabel').textContent = 'Stop'; $('rec').classList.add('recording');
    $('refineInfo').textContent = '';
    startVideos(take);
    return;
  }
  const t = take; take = null;
  stopVideos(t);
  t.deskEnd = performance.now();
  for (const c of cams.values()) if (t.cams[c.id]) Object.assign(t.cams[c.id], { info: c.info, clock: c.clock?.best || null });
  $('recLabel').textContent = 'Record'; $('rec').classList.remove('recording'); $('recState').textContent = ''; $('rec').disabled = true;
  $('takeInfo').textContent = 'Saving…';
  try {
    const r = await api('api/take', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(t) });
    const n = Object.values(t.cams).map((c) => `${c.name}: ${c.frames}`).join(', ');
    lastTake = t; lastTakeName = r.name; drawVideos();
    const s3 = !r.solved ? '' : r.solved.error ? `<br>Not in 3D: ${esc(r.solved.error)}` : `<br>In 3D: ${Math.round(r.solved.joints * 100)}% of the joints found${r.solved.skipped.length ? ` · left out: ${esc(r.solved.skipped.join('; '))}` : ''}`;
    $('takeInfo').innerHTML = `Saved <code></code><br>${((t.deskEnd - t.deskStart) / 1000).toFixed(1)} s · frames ${esc(n) || 'none'}${s3}`;
    $('takeInfo').querySelector('code').textContent = r.file;
    fillTakes();
  } catch (e) { $('takeInfo').textContent = `Not saved: ${e.message}`; }
  $('rec').disabled = false;
};

// how far down the body a camera has seen over the last 2 s: the lowest part visible in most frames with someone in
function coverage(c) {
  const fr = c.frames.filter((f) => f.k && f.d > performance.now() - 2000);
  if (fr.length < 10) return null;
  const parts = [['feet', [27, 28, 29, 30, 31, 32]], ['knees', [25, 26]], ['hips', [23, 24]], ['shoulders', [11, 12]]];
  for (const [name, js] of parts) {
    const ok = fr.filter((f) => js.filter((j) => f.k[j * 3 + 2] >= 50).length >= js.length / 2).length;
    if (ok >= fr.length * 0.6) return { to: name, all: name === 'feet' };
  }
  return { to: 'shoulders', all: false };
}

// ----- calibration -----
const esc = (x) => String(x).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
try { $('height').value = localStorage.getItem('gl.mocap.height') || 175; } catch { /* default */ }
$('height').onchange = () => { try { localStorage.setItem('gl.mocap.height', $('height').value); } catch { /* not kept */ } };

let fillTakes = async function () {
  try {
    const list = await api('api/takes'), sel = $('takeSel'), keep = sel.value;
    // the takes with their cameras' videos (and not refined already), to refine
    const rs = $('refineSel'), rk = rs.value;
    rs.length = 1;
    for (const t of list) if (t.videos && !t.refined) rs.add(new Option(`${t.name.replace(/^take-(\d{4})(\d\d)(\d\d)-(\d\d)(\d\d)(\d\d)\.json$/, '$1-$2-$3 $4:$5:$6')} (${t.videos} video${t.videos > 1 ? 's' : ''})`, t.name));
    rs.value = rk; drawVideos();
    sel.length = 2;
    for (const t of list) sel.add(new Option(`${t.name.replace(/^take-(\d{4})(\d\d)(\d\d)-(\d\d)(\d\d)(\d\d)\.json$/, '$1-$2-$3 $4:$5:$6')} (${(t.size / 1e6).toFixed(1)} MB)`, t.name));
    sel.value = keep;
  } catch { /* the list stays as it was */ }
}
fillTakes();

// the cameras of a calibration report as a small table
function camTable(rows) {
  return `<table><colgroup><col class="c"><col class="n"><col class="n"><col class="n"></colgroup><tr><th>camera</th><th class="num" title="how wide it sees, across">wide</th><th class="num" title="how far from the middle of the floor">away</th><th class="num" title="median pixel error of the fit">px</th></tr>` +
    rows.map((r, i) => `<tr title="${esc(r.name)}: ${r.fov.toFixed(0)}° wide, ${Math.hypot(r.pos[0], r.pos[2]).toFixed(2)} m out, ${r.pos[1].toFixed(2)} m up; fit ${r.px.toFixed(1)} px median, 90% under ${r.px90.toFixed(1)} px${r.remembered ? `; its lens as ${r.remembered} earlier calibration${r.remembered > 1 ? 's' : ''} found it` : ''}${r.k1 || r.k2 ? `; its lens bends lines (k1 ${r.k1.toFixed(3)}, k2 ${r.k2.toFixed(3)})` : ''}"><td><span class="sw" style="background:${cams.get(r.id)?.color || COLORS[i % COLORS.length]}"></span>${esc(r.name)}</td><td class="num"${r.guessed ? ' title="a guess: this take did not pin the lens down"' : ''}>${r.guessed ? '~' : ''}${r.fov.toFixed(0)}°</td><td class="num">${Math.hypot(r.pos[0], r.pos[2]).toFixed(1)} m</td>` +
      `<td class="num ${r.px < 4 ? 'ok' : r.px < 10 ? '' : 'bad'}">${r.px.toFixed(1)}</td></tr>`).join('') + '</table>';
}

function showCalib(c) {
  calib = c;
  $('calClear').classList.toggle('hidden', !c);
  $('stepCal').classList.toggle('done', !!c);
  $('calState').textContent = c ? `${Object.keys(c.cams).length} cameras · ${new Date(c.created).toLocaleDateString()}` : 'not yet';
  $('calInfo').innerHTML = c ? camTable(c.report?.cams || []) : '';
}

function busy(text) { $('calBusy').textContent = text || ''; $('calBusy').classList.toggle('hidden', !text); }

function runSolve(msg, done) {
  const w = new Worker('solve-worker.js', { type: 'module' });
  solving = true;
  $('calBtn').disabled = $('synthBtn').disabled = true;
  $('calLog').textContent = '';
  busy('Working…');
  const lines = [];
  const show = (all) => { $('calLog').textContent = lines.filter((l) => !/^  bundle/.test(l)).concat(all ? [] : lines.filter((l) => /^  bundle/.test(l)).slice(-1)).join('\n'); };
  const end = (err) => { solving = false; w.terminate(); $('calBtn').disabled = $('synthBtn').disabled = false; if (err) { busy(''); $('calBusy').classList.remove('hidden'); $('calBusy').innerHTML = `<span class="bad">${esc(err)}</span>`; $('logBox').open = true; } };
  w.onmessage = (e) => {
    const m = e.data;
    if (m.log) {
      lines.push(...m.log.split('\n')); show(false);
      const last = lines[lines.length - 1];
      busy(/^  bundle/.test(last) ? 'Fitting the cameras…' : /triangulating/.test(last) ? 'Putting the take in 3D…' : 'Working…');
      return;
    }
    show(true);
    if (m.error) return end(m.error);
    end(); busy('');
    done(m);
  };
  w.onerror = (e) => end(e.message);
  w.postMessage(msg);
}

// a calibration in a worker of its own, as a promise (runSolve drives the calibration panel's own controls)
function solveInWorker(msg) {
  return new Promise((resolve, reject) => {
    const w = new Worker('solve-worker.js', { type: 'module' });
    w.onmessage = (e) => { const m = e.data; if (m.log) return; w.terminate(); if (m.error) reject(new Error(m.error)); else resolve(m); };
    w.onerror = (e) => { w.terminate(); reject(new Error(e.message)); };
    w.postMessage(msg);
  });
}

function startReplay(solved, c, what) {
  replay = { solved, cams: camsOf(c).map((x, i) => ({ ...x, color: cams.get(x.id)?.color || COLORS[i % COLORS.length] })), t0: performance.now(), what };
}

// ----- calibrating live: from the last LIVE_SECS of every camera's frames, no recording -----
// the cameras sending now and their frames over the last `secs`, as a take
function liveTake(secs = LIVE_SECS) {
  const since = performance.now() - secs * 1000, out = { version: 1, tool: 'gridline-mocap', live: true, started: new Date().toISOString(), cams: {}, frames: {} };
  for (const c of cams.values()) {
    const fr = (c.hist || []).filter((f) => f.d >= since);
    if (fr.length < 30 || !c.last) continue;
    out.cams[c.id] = { name: c.name, kind: c.kind, w: c.last.w, h: c.last.h, frames: fr.length, info: c.info };
    out.frames[c.id] = fr;
  }
  return out;
}
// how much of the last LIVE_SECS is any use: the seconds with you seen whole enough (a dozen body joints) by two or more
// cameras at once, and by two cameras down to the feet
const BODY_J = [0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28];
function readiness() {
  const now = performance.now(), bins = new Map(), feet = new Map();
  for (const c of cams.values()) {
    for (const f of c.hist || []) {
      if (f.d < now - LIVE_SECS * 1000 || !f.k) continue;
      const b = Math.floor(f.d / 100), seen = BODY_J.filter((j) => f.k[j * 3 + 2] >= 50).length;
      if (seen >= 10) (bins.get(b) || bins.set(b, new Set()).get(b)).add(c.id);
      if (f.k[27 * 3 + 2] >= 50 && f.k[28 * 3 + 2] >= 50) (feet.get(b) || feet.set(b, new Set()).get(b)).add(c.id);
    }
  }
  const two = (m) => [...m.values()].filter((s) => s.size >= 2).length / 10;
  return { secs: two(bins), feet: two(feet) };
}
let solving = false, autoDone = false;
setInterval(() => {
  const r = readiness(), n = [...cams.values()].filter((c) => performance.now() - c.lastMsg < 3000).length;
  const enough = r.secs >= 20, some = r.secs >= 8;
  $('liveReady').innerHTML = n < 2 ? 'Live: needs two or more cameras sending.'
    : `Live: <span class="${enough ? 'ok' : some ? '' : 'bad'}">${r.secs.toFixed(0)} s</span> of the last ${LIVE_SECS} with two or more cameras seeing you${r.feet >= 5 ? ', feet too' : ' <span class="bad">(feet barely seen)</span>'}${enough ? ' - enough' : ' - keep moving round'}`;
  // the first time there's plenty (and nothing calibrated yet): calibrate by itself
  if ($('autoCal').checked && !calib && !solving && !autoDone && enough && n >= 2 && $('takeSel').value === 'live') { autoDone = true; calibrateFrom('live'); }
}, 1000);

$('calBtn').onclick = () => calibrateFrom($('takeSel').value);
async function calibrateFrom(name) {
  const height = (+$('height').value || 175) / 100;
  let t = lastTake;
  if (name === 'live') {
    const r = readiness();
    if (r.secs < 8) { busy(`Not enough yet: ${r.secs.toFixed(0)} s of the last ${LIVE_SECS} with two or more cameras seeing you. Move round in view of them all.`); return; }
    t = liveTake();
  } else if (name) { busy('Loading the take…'); t = await api(`api/take?name=${encodeURIComponent(name)}`).catch((e) => { busy(e.message); return null; }); }
  if (!t) { busy('Record a take first - walk round in view of every camera for 20-30 s - or pick a saved one.'); return; }
  const lenses = await api('api/lenses').catch(() => null);   // (each camera's lens as earlier calibrations found it)
  runSolve({ take: t, height, lenses }, async (m) => {
    try { await api('api/calib', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ calib: m.calib }) }); }
    catch (e) { busy(`Not saved: ${e.message}`); }
    showCalib(m.calib);
    startReplay(m.solved, m.calib, name === 'live' ? 'the last 30 s' : 'the calibration take');
  });
}
$('synthBtn').onclick = () => runSolve({ synthetic: true, height: (+$('height').value || 175) / 100 }, (m) => {
  const px = m.calib.report.cams.map((x) => x.px.toFixed(1)).join(' / ');
  $('calBusy').classList.remove('hidden');
  $('calBusy').innerHTML = `<span class="ok">Synthetic test passed</span>: 3 virtual cameras fitted to ${px} px, replaying in 3D. ${calib ? 'Your calibration is unchanged.' : ''}`;
  startReplay(m.solved, m.calib, 'the synthetic take');
});
$('lensForget').onclick = async () => {
  await api('api/lenses', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ forget: null }) }).catch(() => {});
  busy('Lenses forgotten: the next calibration finds them afresh.');
};
$('calClear').onclick = async () => {
  await api('api/calib', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ calib: null }) }).catch(() => {});
  showCalib(null); replay = null; busy(''); autoDone = false;   // (and live calibration may run by itself again)
};
api('api/calib').then((c) => showCalib(c || null)).catch(() => showCalib(null));

// a camera's keypoints at desk time T, between the frames either side of it
function kAt(c, T) {
  const fr = c.frames;
  let i = fr.length - 1;
  while (i >= 0 && fr[i].d > T) i--;
  const a = fr[i], b = fr[i + 1];
  if (a && b && a.k && b.k && b.d - a.d < 80) {
    const s = (T - a.d) / (b.d - a.d), k = new Array(99);
    for (let x = 0; x < 99; x++) k[x] = x % 3 === 2 ? Math.min(a.k[x], b.k[x]) : a.k[x] + (b.k[x] - a.k[x]) * s;
    return { k, w: a.w, h: a.h };
  }
  const near = [a, b].filter((f) => f && f.k && Math.abs(f.d - T) < 50).sort((x, y) => Math.abs(x.d - T) - Math.abs(y.d - T))[0];
  return near ? { k: near.k, w: near.w, h: near.h } : null;
}

// the 3D view: live when calibrated cameras are sending, else the last calibration's take over and over
let clipper = null;   // (the Clip step: made once the page's helpers are in place, below)
function draw3d() {
  if (clipper?.frame()) { view.draw(); clipper.drawSoldier(); return; }   // a clip open: its take, its soldier, its timeline
  view.color = '#f2c14e';
  let mode = 'not calibrated';
  view.joints = null;
  const live = [];
  if (calib) {
    const T = performance.now() - 120;
    const sizes = {};
    for (const c of cams.values()) if (c.last && performance.now() - c.lastMsg < 1000) sizes[c.id] = { w: c.last.w, h: c.last.h };
    const { cams: cc } = camsFor(calib, sizes);
    for (const cam of cc) { const got = kAt(cams.get(cam.id), T - (cam.dt || 0)); if (got) live.push({ cam, ...got }); }   // (its measured lag taken out)
    view.setCams(camsOf(calib).map((x, i) => ({ ...x, color: cams.get(x.id)?.color || COLORS[i % COLORS.length] })));
    mode = `calibrated · ${cc.length} of ${Object.keys(calib.cams).length} cameras sending`;
  }
  if (live.length >= 2) { view.joints = liveJoints(live, 30, calib.jointW); mode = `live · ${live.length} cameras`; }
  else if (replay) {
    const f = replay.solved.frames, dur = f.length / replay.solved.rate * 1000;
    const i = Math.floor((((performance.now() - replay.t0) % dur) / 1000) * replay.solved.rate);
    view.setCams(replay.cams);
    view.joints = f[Math.min(i, f.length - 1)].joints;
    mode = `replay of ${replay.what} (${(i / replay.solved.rate).toFixed(1)} / ${(f.length / replay.solved.rate).toFixed(0)} s)`;
  }
  $('v3Mode').textContent = `3D: ${mode}`;
  view.draw();
}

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

// ----- the panes: drag a gutter to resize (the sidebar, cameras | 3D, the sync chart, the timeline); double-click for the
// default; kept in gl.mocap.panes. Each one sets a CSS variable on the page, in px or a share
const PANES = {
  gSide: { v: '--side', unit: 'px', def: 272, at: (e) => e.clientX, min: 200, max: () => innerWidth * 0.5 },
  gSplit: { v: '--split', unit: '%', def: 50, at: (e, m) => ((e.clientX - m.left) / m.width) * 100, min: 15, max: () => 85, narrow: { v: '--splitVk', unit: '', def: 0.5, at: (e, m, ch) => (e.clientY - m.top) / Math.max(1, m.height - ch), min: 0.15, max: () => 0.85 } },
  gChart: { v: '--chart', unit: 'px', def: 150, at: (e, m) => m.bottom - e.clientY, min: 40, max: () => innerHeight * 0.6 },
  gTl: { v: '--tl', unit: 'px', def: 62, at: (e) => $('tl').getBoundingClientRect().bottom - e.clientY - 8, min: 30, max: () => innerHeight * 0.5 },
};
const narrow = matchMedia('(max-width: 1100px)');
let paneVals = {};
try { paneVals = JSON.parse(localStorage.getItem('gl.mocap.panes') || '{}'); } catch { /* defaults */ }
const setPane = (p, x) => { if (x == null) document.documentElement.style.removeProperty(p.v); else document.documentElement.style.setProperty(p.v, x + p.unit); };
for (const g of Object.values(PANES)) for (const p of [g, g.narrow].filter(Boolean)) setPane(p, paneVals[p.v]);
for (const [id, g] of Object.entries(PANES)) {
  const el = $(id);
  const pane = () => (narrow.matches && g.narrow) || g;
  el.addEventListener('pointerdown', (e) => {
    e.preventDefault(); el.setPointerCapture(e.pointerId); el.classList.add('drag'); document.body.classList.add('dragging');
    const move = (ev) => {
      const p = pane(), m = document.querySelector('main').getBoundingClientRect(), ch = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--chart')) || (narrow.matches ? 130 : 150);
      const x = Math.max(p.min, Math.min(p.max(), p.at(ev, m, ch)));
      paneVals[p.v] = Math.round(x * 1000) / 1000; setPane(p, paneVals[p.v]);
    };
    const up = () => {
      el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up);
      el.classList.remove('drag'); document.body.classList.remove('dragging');
      try { localStorage.setItem('gl.mocap.panes', JSON.stringify(paneVals)); } catch { /* not kept */ }
    };
    el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  });
  el.addEventListener('dblclick', () => { const p = pane(); delete paneVals[p.v]; setPane(p, null); try { localStorage.setItem('gl.mocap.panes', JSON.stringify(paneVals)); } catch { /* */ } });
}

clipper = createClipper({ $, api, view, glCanvas: $('v3gl'), esc,
  calibCams: () => (calib ? camsOf(calib).map((x, i) => ({ ...x, color: cams.get(x.id)?.color || COLORS[i % COLORS.length] })) : null) });
const fillAllTakes = fillTakes;
fillTakes = async () => { await fillAllTakes(); clipper?.fillTakes(); };   // (a take just saved or put in 3D shows in the Clip step's list too)

(function frame() { drawTiles(); drawChart(); draw3d(); requestAnimationFrame(frame); })();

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
    // what it sees of the body, and its lens (and whether that's the lens it was calibrated with)
    const seen = coverage(c), lens = c.info?.cam?.label || '', was = calib?.cams[c.id]?.lens;
    const notes = [];
    if (seen) notes.push(seen.all ? `<span class="ok">sees all of you</span>` : `<span class="bad">sees head to ${seen.to} only</span> - step back, or move it further off`);
    if (lens) notes.push(`lens: ${esc(lens)}${/dual|triple|ultra|dubbel|trippel|ultravid/i.test(lens) ? ' <span class="bad" title="A multi-lens or ultra-wide camera bends straight lines and may switch lens on its own: pick the plain back camera on the phone">(pick the plain back camera)</span>' : ''}`);
    if (was && lens && was !== lens) notes.push(`<span class="bad">lens changed since calibrating (was ${esc(was)}): calibrate again</span>`);
    c.noteEl.innerHTML = notes.join(' · ');
    Object.assign(st, { frames: 0, found: 0, ms: 0, age: 0, aged: 0, t0: performance.now() });
  }
  const sending = [...cams.values()].filter((c) => performance.now() - c.lastMsg < 3000).length;
  $('camState').textContent = cams.size ? `${sending} sending${sending < cams.size ? ` · ${cams.size - sending} lost` : ''}` : 'none yet';
  $('stepCams').classList.toggle('done', sending >= 2);
  if (take) $('recState').textContent = `● ${((performance.now() - take.deskStart) / 1000).toFixed(0)} s`;
  if (take) $('takeInfo').textContent = `Recording ${((performance.now() - take.deskStart) / 1000).toFixed(0)} s · ${Object.values(take.cams).map((c) => `${c.name}: ${c.frames}`).join(', ') || 'no frames yet'}`;
}, 1000);

// ----- the phone link -----
$('qr').onclick = () => $('qrBig').classList.remove('hidden');
$('qrBig').onclick = () => $('qrBig').classList.add('hidden');
addEventListener('keydown', (e) => { if (e.key === 'Escape') $('qrBig').classList.add('hidden'); });
(async () => {
  try {
    const info = await api('api/link');
    if (!info.ok) { $('url').textContent = info.error; return; }
    drawQr($('qr'), info.url, 4);
    drawQr($('qrLarge'), info.url, 12);
    $('url').textContent = info.url.replace(/#.*/, '#…');
    if (info.urls.length > 1) {
      $('urls').innerHTML = 'If the phone can\'t reach it, this computer\'s other addresses (type one into the phone, token and all):<br>';
      for (const u of info.urls.slice(1)) { const e = document.createElement('div'); e.className = 'mono'; e.textContent = u; $('urls').append(e); }
    }
    pollOffers();
  } catch (e) { $('url').textContent = `The phone link didn't open: ${e.message}`; }
})();
