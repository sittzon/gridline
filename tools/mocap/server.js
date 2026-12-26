#!/usr/bin/env node
// Motion capture, the spike: npm run mocap   (port 8096, 127.0.0.1 only; or mocap.localhost:8097 behind npm run tools)
//
// The desk page (this machine) pairs phones by a QR code and webcams on this machine, runs 2D pose detection on every
// camera (MediaPipe's pose landmarker, on the device that films), keeps each phone's clock lined up with its own and
// records takes of timestamped keypoints into tools/mocap/out/takes/ for the calibration and triangulation to come.
//
// Phones only give a page the camera over https, so a second listener serves the phone page on this machine's LAN
// address with a self-signed certificate (cert.js: Node's crypto only), opened only once the desk page asks for the
// QR code. The phone accepts the certificate once. Only a phone that has the QR code's token may hand in a connection
// offer; the phone and the desk page then talk WebRTC directly (video, keypoints and clock pings on data channels) and
// this server only passes the offers and answers between them, by long polls: no secure web socket, which iOS Safari
// won't open to a self-signed host. The same way as the laser-hunt project's phone camera.
import http from 'node:http';
import https from 'node:https';
import { networkInterfaces } from 'node:os';
import { readFile, writeFile, mkdir, readdir, stat, rm, rename } from 'node:fs/promises';
import { createWriteStream, createReadStream } from 'node:fs';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { join, extname, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeCert } from './cert.js';
import { solveTake } from './triangulate.js';
import { learnLens, lensMemory } from './calib.js';
import { clipError } from './retarget.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, 'out'), ROOT = join(HERE, '../..');
// the game's soldiers, drawn on the 3D view (soldier.js): read from public/models, nothing else of it served
const MODELS = join(ROOT, 'public/models'), MODEL_FILE = /^(characters\.(json|bin)|[a-z_]+_albedo(_1k)?\.webp)$/;
// a take cut to a clip for the character build (retarget.js clipFile), as the model lab writes them
const CLIPS = process.env.MOCAP_CLIPS || join(ROOT, 'tools/blender/mocap');
const PORT = Number(process.env.PORT || 8096), LINK_PORT = Number(process.env.LINK_PORT || 8448);
const LONG_POLL_MS = 15000, OFFER_LIFE = 30000, MAX_BODY = 64 * 1024, MAX_TAKE = 256 * 1024 * 1024;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json' };
const DESK_FILES = new Set(['desk.html', 'desk.js', 'pose.js', 'clock.js', 'qr.js', 'skeleton.js', 'linalg.js', 'calib.js', 'triangulate.js', 'synth.js', 'view3d.js', 'solve-worker.js', 'recorder.js', 'refine.js', 'fitskel.js', 'retarget.js', 'soldier.js', 'clipper.js']);
const TAKE_NAME = /^take-\d{8}-\d{6}\.json$/;
// each camera's own video of a take (recorded on the device while the desk records, uploaded when it stops), to run
// the heavy pose model over afterwards: out/videos/<rec>--<camera>.<mp4|webm>
const REC_ID = /^rec-\d{10,16}$/, CAM_ID = /^(phone|local):[\w-]{1,80}$/, VIDEO_MAX = 1024 * 1024 * 1024;
const camFile = (cam) => cam.replace(/[^\w-]/g, '_');
async function saveVideo(dir, rec, cam, req) {
  const type = String(req.headers['content-type'] || '');
  if (!/^video\/(mp4|webm|quicktime)/.test(type)) throw Object.assign(new Error('not a video'), { code: 415 });
  await mkdir(join(dir, 'videos'), { recursive: true });
  const name = `${rec}--${camFile(cam)}.${/webm/.test(type) ? 'webm' : 'mp4'}`, part = join(dir, 'videos', name + '.part');
  await new Promise((resolve, reject) => {
    let size = 0;
    const out = createWriteStream(part);
    req.on('data', (c) => { size += c.length; if (size > VIDEO_MAX) { req.destroy(); out.destroy(); reject(Object.assign(new Error('too large'), { code: 413 })); } });
    req.pipe(out);
    out.on('finish', resolve); out.on('error', reject); req.on('error', reject);
  });
  await rename(part, join(dir, 'videos', name));
  return name;
}
async function videosOf(dir, rec) {
  let names = [];
  try { names = (await readdir(join(dir, 'videos'))).filter((n) => n.startsWith(rec + '--') && !n.endsWith('.part')); } catch { /* none yet */ }
  return Promise.all(names.map(async (n) => ({ file: n, cam: n.slice(rec.length + 2).replace(/\.(mp4|webm)$/, ''), size: (await stat(join(dir, 'videos', n))).size })));
}
const CAM_FILES = new Set(['cam.html', 'cam.js', 'pose.js', 'skeleton.js', 'recorder.js']);   // all the phone page needs
const NOSNIFF = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' };

// this machine's addresses a phone on the same network could reach, likeliest first
export function lanAddresses() {
  const out = [];
  for (const [name, list] of Object.entries(networkInterfaces())) {
    for (const a of list || []) {
      if (a.family !== 'IPv4' || a.internal || /^(169\.254|198\.1[89]\.)/.test(a.address)) continue;
      const priv = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a.address);
      const virt = /^(utun|tun|tap|vbox|vmnet|docker|br-|bridge|veth|zt|tailscale|wg)/i.test(name);
      out.push({ address: a.address, score: (priv ? 2 : 0) + (virt ? 0 : 1) + (name === 'en0' ? 0.5 : 0) });
    }
  }
  return out.sort((a, b) => b.score - a.score).map((a) => a.address);
}

function readBody(req, max = MAX_BODY) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > max) { reject(Object.assign(new Error('too large'), { code: 413 })); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch (e) { reject(e); } });
    req.on('error', reject);
  });
}
const json = (res, code, obj) => {
  if (res.headersSent) return res.end();
  res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...NOSNIFF });
  res.end(JSON.stringify(obj));
};
const QR = fileURLToPath(new URL('../../fieldkit/client/qr.js', import.meta.url));   // (the QR code's drawing: the engine's own)
async function sendFile(res, name) {
  const body = await readFile(name === 'qr.js' ? QR : join(HERE, name));
  res.writeHead(200, { 'Content-Type': TYPES[extname(name)], 'Cache-Control': 'no-store', ...NOSNIFF });
  res.end(body);
}

// Resolves with get() as soon as it is truthy, or with undefined after LONG_POLL_MS (or when the request goes away).
function waitFor(get, waiters, res) {
  const now = get();
  if (now) return Promise.resolve(now);
  return new Promise((resolve) => {
    let finished = false;
    const done = () => { if (finished) return; finished = true; clearTimeout(timer); waiters.delete(done); resolve(get()); };
    const timer = setTimeout(done, LONG_POLL_MS);
    waiters.add(done);
    res.on('close', done);
  });
}
const wake = (set) => { for (const w of [...set]) w(); };

// The phones' side: the https listener on the LAN and the offers and answers passed through it.
export class Link {
  constructor({ stateDir = OUT, port = LINK_PORT, log = console.log } = {}) {
    Object.assign(this, { stateDir, port, log });
    this.server = null; this.starting = null; this.token = null;
    this.offers = new Map();    // id -> { id, dev, name, sdp, at }
    this.answers = new Map();   // id -> sdp
    this.nextId = 1;
    this.offerWaiters = new Set(); this.answerWaiters = new Set();
  }

  // certificate, key and token kept, so a phone accepts the certificate once; made again if this machine's address
  // isn't in it any more or it's near its end
  async loadState() {
    const file = join(this.stateDir, 'link.json'), ips = lanAddresses();
    try {
      const s = JSON.parse(await readFile(file, 'utf8'));
      if (s.cert && s.key && s.token && s.expires > Date.now() + 7 * 86400e3 && (!ips[0] || s.ips?.includes(ips[0]))) return s;
    } catch { /* make a new one */ }
    const { cert, key } = makeCert(ips);
    const s = { cert, key, ips, token: randomBytes(15).toString('base64url'), expires: Date.now() + 360 * 86400e3 };
    await mkdir(this.stateDir, { recursive: true });
    await writeFile(file, JSON.stringify(s), { mode: 0o600 });
    return s;
  }

  ensureStarted() {
    if (this.server) return Promise.resolve();
    this.starting ||= this.start().catch((e) => { this.starting = null; throw e; });
    return this.starting;
  }

  async start() {
    const state = await this.loadState();
    this.token = state.token;
    const server = https.createServer({ cert: state.cert, key: state.key }, (req, res) => this.handlePhone(req, res));
    await new Promise((resolve, reject) => {
      let port = this.port;
      server.on('error', (e) => { if (e.code === 'EADDRINUSE' && port < this.port + 20) server.listen(++port, '0.0.0.0'); else reject(e); });
      server.once('listening', resolve);
      server.listen(port, '0.0.0.0');
    });
    this.server = server;
    this.port = server.address().port;
    this.log(`mocap: phone link listening on https port ${this.port} (local network)`);
  }

  close() { if (this.server) { this.server.closeAllConnections(); this.server.close(); } }

  checkToken(t) {
    if (typeof t !== 'string' || !this.token) return false;
    const a = Buffer.from(t), b = Buffer.from(this.token);
    return a.length === b.length && timingSafeEqual(a, b);
  }

  urls() { return lanAddresses().map((ip) => `https://${ip}:${this.port}/cam.html#${this.token}`); }

  live() {
    const now = Date.now();
    for (const [id, o] of this.offers) if (now - o.at > OFFER_LIFE) { this.offers.delete(id); this.answers.delete(id); }
  }

  // a phone's offer: replaces any earlier one from the same phone
  offer({ dev, name, sdp }) {
    this.live();
    for (const [id, o] of this.offers) if (o.dev === dev) { this.offers.delete(id); this.answers.delete(id); }
    const id = this.nextId++;
    this.offers.set(id, { id, dev, name, sdp, at: Date.now() });
    wake(this.offerWaiters);
    return id;
  }

  answer(id, sdp) {
    if (!this.offers.has(id)) return false;
    this.answers.set(id, sdp);
    wake(this.answerWaiters);
    return true;
  }

  // the oldest offer after `after` still alive (the desk page asks again with the id it got)
  nextOffer(after) {
    this.live();
    for (const o of this.offers.values()) if (o.id > after) return { id: o.id, dev: o.dev, name: o.name, sdp: o.sdp };
    return null;
  }

  async handlePhone(req, res) {
    const url = new URL(req.url, 'https://x'), p = url.pathname;
    try {
      if (req.method === 'GET' && (p === '/' || p === '/cam')) return await sendFile(res, 'cam.html');
      if (req.method === 'GET' && CAM_FILES.has(p.slice(1))) return await sendFile(res, p.slice(1));
      if (req.method === 'POST' && p === '/link/video') {   // the phone's own video of a take
        if (!this.checkToken(url.searchParams.get('token'))) return json(res, 403, { error: 'bad token' });
        const rec = url.searchParams.get('rec') || '', dev = url.searchParams.get('dev') || '';
        if (!REC_ID.test(rec) || !/^[\w-]{1,64}$/.test(dev)) return json(res, 400, { error: 'bad take or camera' });
        const file = await saveVideo(this.stateDir, rec, `phone:${dev}`, req);
        this.log(`mocap: video ${file}`);
        return json(res, 200, { ok: true, file });
      }
      if (req.method === 'POST' && p === '/link/offer') {
        const b = await readBody(req);
        if (!this.checkToken(b.token)) return json(res, 403, { error: 'This link is out of date. Scan the QR code on the desk page again.' });
        if (typeof b.sdp !== 'string' || typeof b.dev !== 'string' || b.dev.length > 64) return json(res, 400, { error: 'bad offer' });
        return json(res, 200, { id: this.offer({ dev: b.dev, name: String(b.name || 'Phone').slice(0, 40), sdp: b.sdp }) });
      }
      if (req.method === 'GET' && p === '/link/answer') {
        if (!this.checkToken(url.searchParams.get('token'))) return json(res, 403, { error: 'bad token' });
        const id = +url.searchParams.get('id');
        const sdp = await waitFor(() => this.answers.get(id), this.answerWaiters, res);
        return sdp ? json(res, 200, { sdp }) : json(res, 204, {});
      }
      res.writeHead(404, NOSNIFF).end();
    } catch (e) {
      if (e.code === 'ENOENT') { res.writeHead(404).end(); return; }
      json(res, typeof e.code === 'number' ? e.code : 400, { error: e.message });
    }
  }
}

// the desk's routes (loopback, our own page: the X-Mocap header can't be sent cross-site without a preflight we never grant)
async function readJsonFile(path, fallback) {
  try { return JSON.parse(await readFile(path, 'utf8')); } catch { return fallback; }
}
async function readCalib(dir) {
  try { return JSON.parse(await readFile(join(dir, 'calib.json'), 'utf8')); } catch { return null; }
}
const rel = (dir) => (dir === OUT ? 'tools/mocap/out' : dir);

async function deskApi(link, dir, req, res, url, log, clipsDir = CLIPS) {
  if (req.headers['x-mocap'] !== '1') return json(res, 403, { error: 'forbidden' });
  const p = url.pathname;
  if (p === '/api/video' || p === '/api/videos') {
    const rec = url.searchParams.get('rec') || '', cam = url.searchParams.get('cam') || '';
    if (!REC_ID.test(rec)) return json(res, 400, { error: 'bad take' });
    if (req.method === 'GET' && p === '/api/videos') return json(res, 200, await videosOf(dir, rec));
    if (!CAM_ID.test(cam)) return json(res, 400, { error: 'bad camera' });
    if (req.method === 'POST') { const file = await saveVideo(dir, rec, cam, req); log(`mocap: video ${file}`); return json(res, 200, { ok: true, file }); }
    if (req.method === 'GET') {   // (byte ranges: a video element asks for them)
      const v = (await videosOf(dir, rec)).find((x) => x.cam === camFile(cam));
      if (!v) return json(res, 404, { error: 'no video' });
      const path = join(dir, 'videos', v.file), type = v.file.endsWith('webm') ? 'video/webm' : 'video/mp4';
      const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
      if (m && (m[1] || m[2])) {
        const a = m[1] ? +m[1] : Math.max(0, v.size - +m[2]), b = m[1] && m[2] ? Math.min(+m[2], v.size - 1) : v.size - 1;
        if (a > b || a >= v.size) { res.writeHead(416, { 'Content-Range': `bytes */${v.size}` }); return res.end(); }
        res.writeHead(206, { 'Content-Type': type, 'Content-Range': `bytes ${a}-${b}/${v.size}`, 'Content-Length': b - a + 1, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store', ...NOSNIFF });
        return createReadStream(path, { start: a, end: b }).pipe(res);
      }
      res.writeHead(200, { 'Content-Type': type, 'Content-Length': v.size, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store', ...NOSNIFF });
      return createReadStream(path).pipe(res);
    }
  }
  if (req.method === 'GET' && p === '/api/link') {
    await link.ensureStarted();
    const urls = link.urls();
    return json(res, 200, { ok: urls.length > 0, url: urls[0], urls, port: link.port, error: urls.length ? '' : 'This computer is not on a network.' });
  }
  if (req.method === 'GET' && p === '/api/offer') {
    const after = +url.searchParams.get('after') || 0;
    const o = await waitFor(() => link.nextOffer(after), link.offerWaiters, res);
    return o ? json(res, 200, o) : json(res, 204, {});
  }
  if (req.method === 'POST' && p === '/api/answer') {
    const b = await readBody(req);
    if (typeof b.sdp !== 'string' || !link.answer(b.id, b.sdp)) return json(res, 409, { error: 'stale' });
    return json(res, 200, { ok: true });
  }
  if (req.method === 'POST' && p === '/api/take') {
    const take = await readBody(req, MAX_TAKE);
    if (!take || typeof take !== 'object' || !take.cams || !take.frames) return json(res, 400, { error: 'not a take' });
    const d = new Date(), z = (n) => String(n).padStart(2, '0');
    const name = `take-${d.getFullYear()}${z(d.getMonth() + 1)}${z(d.getDate())}-${z(d.getHours())}${z(d.getMinutes())}${z(d.getSeconds())}.json`;
    await mkdir(join(dir, 'takes'), { recursive: true });
    await writeFile(join(dir, 'takes', name), JSON.stringify(take));
    // (which recording's videos go with it, for the list: reading every take to find out would be slow)
    if (REC_ID.test(take.recId || '')) await writeFile(join(dir, 'takes', name.replace(/\.json$/, '.meta.json')), JSON.stringify({ recId: take.recId, refined: !!take.refined }));
    log(`mocap: saved ${name}`);
    // with a calibration, the take in 3D beside it
    let solved = null;
    const calib = await readCalib(dir);
    if (calib) {
      try {
        const s3 = solveTake(take, calib);
        const n3 = name.replace(/\.json$/, '.3d.json');
        await writeFile(join(dir, 'takes', n3), JSON.stringify(s3));
        const got = s3.frames.reduce((a, f) => a + f.joints.filter(Boolean).length, 0);
        solved = { file: `${rel(dir)}/takes/${n3}`, frames: s3.frames.length, joints: got / Math.max(1, s3.frames.length * 33), skipped: s3.skipped };
      } catch (e) { solved = { error: e.message }; }
    }
    return json(res, 200, { ok: true, name, file: `${rel(dir)}/takes/${name}`, solved });
  }
  if (req.method === 'POST' && p === '/api/resolve') {   // { name }: a saved take put in 3D again with the calibration as it is now
    const b = await readBody(req), name = String(b.name || '');
    if (!TAKE_NAME.test(name)) return json(res, 400, { error: 'bad name' });
    const calib = await readCalib(dir);
    if (!calib) return json(res, 409, { error: 'not calibrated' });
    const take = JSON.parse(await readFile(join(dir, 'takes', name), 'utf8')), s3 = solveTake(take, calib);
    const n3 = name.replace(/\.json$/, '.3d.json');
    await writeFile(join(dir, 'takes', n3), JSON.stringify(s3));
    log(`mocap: ${n3} again with the calibration as it is`);
    return json(res, 200, { ok: true, file: `${rel(dir)}/takes/${n3}`, frames: s3.frames.length, joints: s3.frames.reduce((a, f) => a + f.joints.filter(Boolean).length, 0) / Math.max(1, s3.frames.length * 33) });
  }
  if (req.method === 'GET' && p === '/api/takes') {
    let names = [];
    try { names = (await readdir(join(dir, 'takes'))).filter((n) => TAKE_NAME.test(n)); } catch { /* none yet */ }
    const list = await Promise.all(names.map(async (n) => {
      let meta = null;
      try { meta = JSON.parse(await readFile(join(dir, 'takes', n.replace(/\.json$/, '.meta.json')), 'utf8')); } catch { /* a take without videos */ }
      let has3d = true;
      try { await stat(join(dir, 'takes', n.replace(/\.json$/, '.3d.json'))); } catch { has3d = false; }
      return { name: n, size: (await stat(join(dir, 'takes', n))).size, has3d, ...(meta ? { rec: meta.recId, refined: meta.refined, videos: (await videosOf(dir, meta.recId)).length } : {}) };
    }));
    return json(res, 200, list.sort((a, b) => (a.name < b.name ? 1 : -1)));
  }
  if (req.method === 'GET' && p === '/api/take3d') {   // a take in 3D (written beside it when it was saved or put in 3D again)
    const n = url.searchParams.get('name') || '';
    if (!TAKE_NAME.test(n)) return json(res, 400, { error: 'bad name' });
    let body;
    try { body = await readFile(join(dir, 'takes', n.replace(/\.json$/, '.3d.json'))); } catch { return json(res, 404, { error: 'not in 3D: calibrate, then put it in 3D' }); }
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...NOSNIFF });
    return res.end(body);
  }
  if (req.method === 'POST' && p === '/api/clip') {   // a stretch of a take as a clip for the build: tools/blender/mocap/<name>.json
    const c = await readBody(req, 16 << 20), bad = clipError(c);
    if (bad) return json(res, 400, { ok: false, error: bad });
    await mkdir(clipsDir, { recursive: true });
    const file = join(clipsDir, `${c.name}.json`);
    let was = true;
    try { await stat(file); } catch { was = false; }
    await writeFile(file, JSON.stringify(c));
    log(`mocap: clip ${c.name}, ${c.data.length} frames -> ${file}`);
    return json(res, 200, { ok: true, file: relative(ROOT, file), replaced: was });
  }
  if (req.method === 'GET' && p === '/api/take') {
    const n = url.searchParams.get('name') || '';
    if (!TAKE_NAME.test(n)) return json(res, 400, { error: 'bad name' });
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...NOSNIFF });
    return res.end(await readFile(join(dir, 'takes', n)));
  }
  if (req.method === 'GET' && p === '/api/lenses') return json(res, 200, lensMemory(await readJsonFile(join(dir, 'lenses.json'), {})));
  if (req.method === 'POST' && p === '/api/lenses') {   // { forget: a camera's name, or null for all }
    const b = await readBody(req), mem = await readJsonFile(join(dir, 'lenses.json'), {});
    if (b.forget == null) await rm(join(dir, 'lenses.json'), { force: true }); else { delete mem[b.forget]; await writeFile(join(dir, 'lenses.json'), JSON.stringify(mem)); }
    log(`mocap: lenses forgotten (${b.forget ?? 'all'})`);
    return json(res, 200, { ok: true });
  }
  if (req.method === 'GET' && p === '/api/calib') {
    const c = await readCalib(dir);
    return c ? json(res, 200, c) : json(res, 204, {});
  }
  if (req.method === 'POST' && p === '/api/calib') {
    const b = await readBody(req, 4 * 1024 * 1024);
    if (b.calib === null) { await rm(join(dir, 'calib.json'), { force: true }); log('mocap: calibration cleared'); return json(res, 200, { ok: true }); }
    const c = b.calib;
    if (!c || typeof c !== 'object' || !c.cams || !Object.values(c.cams).every((x) => x && Array.isArray(x.R) && x.R.length === 9 && Array.isArray(x.t) && x.f > 0 && x.w > 0 && x.h > 0)) return json(res, 400, { error: 'not a calibration' });
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, 'calib.json'), JSON.stringify(c, null, 1));
    // what it found of each camera's lens, remembered for the next calibration (calib.js learnLens)
    if (b.learn !== false) await writeFile(join(dir, 'lenses.json'), JSON.stringify(learnLens(await readJsonFile(join(dir, 'lenses.json'), {}), c)));
    log(`mocap: calibration saved (${Object.keys(c.cams).length} cameras)`);
    return json(res, 200, { ok: true, file: `${rel(dir)}/calib.json` });
  }
  return json(res, 404, { error: 'no such route' });
}

// the desk's server on port (0: any free one); resolves { port, url, link, close } once it listens
export function createMocap({ port = PORT, linkPort = LINK_PORT, stateDir = OUT, clipsDir = CLIPS, log = console.log } = {}) {
  const link = new Link({ stateDir, port: linkPort, log });
  const server = http.createServer(async (req, res) => {
    try {
      // loopback only, our own host name (no DNS rebinding) and our own page (no other origin)
      const host = req.headers.host || '';
      if (!/^(127\.0\.0\.1|localhost|\[::1\]):\d+$/.test(host)) { res.writeHead(403); return res.end(); }
      const origin = req.headers.origin;
      if (origin && origin !== `http://${host}`) { res.writeHead(403); return res.end(); }
      const url = new URL(req.url, `http://${host}`);
      if (url.pathname.startsWith('/api/')) return await deskApi(link, stateDir, req, res, url, log, clipsDir);
      if (url.pathname.startsWith('/models/')) {
        const f = url.pathname.slice(8);
        if (req.method !== 'GET' || !MODEL_FILE.test(f)) { res.writeHead(404); return res.end(); }
        const body = await readFile(join(MODELS, f)).catch(() => null);
        if (!body) { res.writeHead(404); return res.end(); }
        res.writeHead(200, { 'Content-Type': f.endsWith('.json') ? 'application/json' : f.endsWith('.webp') ? 'image/webp' : 'application/octet-stream', 'Cache-Control': 'no-cache', ...NOSNIFF });
        return res.end(body);
      }
      const name = url.pathname === '/' ? 'desk.html' : url.pathname.slice(1);
      if (req.method !== 'GET' || !DESK_FILES.has(name)) { res.writeHead(404); return res.end(); }
      await sendFile(res, name);
    } catch (e) {
      console.error(e); json(res, typeof e.code === 'number' ? e.code : 500, { error: String(e.message || e) });
    }
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      const at = server.address().port;
      resolve({ port: at, url: `http://127.0.0.1:${at}/`, link, close: () => new Promise((r) => { link.close(); server.closeAllConnections(); server.close(r); }) });
    });
  });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const m = await createMocap();
  console.log(`motion capture: http://localhost:${m.port}/  (takes in tools/mocap/out/takes)`);
}
