#!/usr/bin/env node
// The reel's files (reel.js records it in the lab's page; this keeps it): tools/model-lab/out/reel/
//   current/<scene>.mp4    the scene as a video (30 fps, the frames as drawn)
//   current/<scene>.jpg    a contact sheet: every few frames side by side, to read a motion as stills
//   current/<scene>.json   what it is and what was measured (each soldier's foot slide, joint peaks, findings)
//   baseline/              a kept run to compare with
//
//   node tools/model-lab/reel-store.js            the numbers, each against the baseline's
//   node tools/model-lab/reel-store.js --keep     keep the current run as the baseline
//   node tools/model-lab/reel-store.js --json
// Needs ffmpeg (as the sound lab does).
import { execFile } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, rmSync, mkdirSync, cpSync, writeFileSync, statSync, createReadStream } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { OUT } from './notes.js';

export const REEL = join(OUT, 'reel');
const SCENE = /^[a-z0-9-]{1,40}$/, FRAME_MAX = 4 << 20;
const dir = (which) => join(REEL, which), tmp = (scene) => join(REEL, '.frames', scene);
const ffmpeg = (args) => new Promise((ok, fail) => execFile('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args], { maxBuffer: 8 << 20 }, (e, _o, err) => (e ? fail(new Error(`ffmpeg: ${String(err || e.message).trim().split('\n').pop()}`)) : ok())));

// a frame of a scene being recorded (a JPEG, as drawn); the first frame of a scene clears what an earlier run left
export function saveFrame(scene, n, jpeg) {
  if (!SCENE.test(scene) || !Number.isInteger(n) || n < 0 || n > 9999) return { ok: false, error: 'bad scene or frame' };
  if (jpeg.length < 4 || jpeg.length > FRAME_MAX || jpeg[0] !== 0xff || jpeg[1] !== 0xd8) return { ok: false, error: 'not a JPEG' };
  if (n === 0) rmSync(tmp(scene), { recursive: true, force: true });
  mkdirSync(tmp(scene), { recursive: true });
  writeFileSync(join(tmp(scene), `f${String(n).padStart(4, '0')}.jpg`), jpeg);
  return { ok: true };
}
// the scene's frames are in: the video, the contact sheet (16 stills, 4 x 4) and its numbers
export async function endScene(scene, meta) {
  if (!SCENE.test(scene) || !meta || typeof meta !== 'object') return { ok: false, error: 'bad scene' };
  const src = tmp(scene), n = existsSync(src) ? readdirSync(src).filter((f) => /^f\d{4}\.jpg$/.test(f)).length : 0;
  if (!n) return { ok: false, error: 'no frames' };
  const out = dir('current'), fps = Number(meta.fps) || 30, every = Math.max(1, Math.ceil(n / 16));
  mkdirSync(out, { recursive: true });
  await ffmpeg(['-framerate', String(fps), '-i', join(src, 'f%04d.jpg'), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '22', '-movflags', '+faststart', join(out, `${scene}.mp4`)]);
  await ffmpeg(['-framerate', String(fps), '-i', join(src, 'f%04d.jpg'), '-vf', `select=not(mod(n\\,${every})),scale=480:-2,tile=4x4`, '-frames:v', '1', '-q:v', '3', join(out, `${scene}.jpg`)]);
  writeFileSync(join(out, `${scene}.json`), JSON.stringify({ ...meta, recorded: n, sheetEvery: every }, null, 2));
  rmSync(src, { recursive: true, force: true });
  return { ok: true, scene, frames: n, flags: (meta.soldiers || []).flatMap((s) => s.flags || []) };
}
export function keepBaseline() {
  if (!existsSync(dir('current'))) return { ok: false, error: 'nothing recorded' };
  rmSync(dir('baseline'), { recursive: true, force: true });
  cpSync(dir('current'), dir('baseline'), { recursive: true });
  return { ok: true, scenes: listScenes('baseline').length };
}
export function listScenes(which) {
  const d = dir(which);
  if (!existsSync(d)) return [];
  return readdirSync(d).filter((f) => f.endsWith('.json')).map((f) => { try { return JSON.parse(readFileSync(join(d, f), 'utf8')); } catch { return null; } }).filter(Boolean)
    .sort((a, b) => String(a.at).localeCompare(String(b.at)));
}
// a recorded file to the page (the videos by range, so they can be scrubbed)
export function serveReelFile(req, res, which, name, headers) {
  const m = /^([a-z0-9-]{1,40})\.(mp4|jpg)$/.exec(name), file = m && (which === 'current' || which === 'baseline') ? join(dir(which), name) : null;
  if (!file || !existsSync(file)) { res.writeHead(404, headers); return res.end(); }
  const size = statSync(file).size, type = m[2] === 'mp4' ? 'video/mp4' : 'image/jpeg', r = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  if (r && (r[1] || r[2])) {
    const start = r[1] ? Number(r[1]) : Math.max(0, size - Number(r[2])), end = r[1] && r[2] ? Math.min(size - 1, Number(r[2])) : size - 1;
    if (start > end || start >= size) { res.writeHead(416, { ...headers, 'Content-Range': `bytes */${size}` }); return res.end(); }
    res.writeHead(206, { ...headers, 'Content-Type': type, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': end - start + 1, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store' });
    return createReadStream(file, { start, end }).pipe(res);
  }
  res.writeHead(200, { ...headers, 'Content-Type': type, 'Content-Length': size, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store' });
  createReadStream(file).pipe(res);
}

// ---- the numbers, against the baseline's
const NUMBERS = [['bob', 'hips up-down cm'], ['side', 'side to side cm'], ['counter', 'shoulders v hips deg'], ['nod', 'trunk nod deg'], ['head', 'head up-down cm'], ['plant', 'planted slide cm/s'], ['slideMean', 'all frames down'], ['stance', 'stance %'], ['kneeMax', 'knee deg'], ['hipExtMax', 'hip ext deg'], ['twistMax', 'twist deg'], ['turnMax', 'turn deg/s'], ['underMax', 'under cm'], ['pelvisAccelMax', 'pelvis m/s2']];
export function compare() {
  const base = new Map(listScenes('baseline').map((s) => [s.id, s]));
  return listScenes('current').map((s) => ({ id: s.id, title: s.title, secs: s.secs, at: s.at, baseline: base.get(s.id)?.at ?? null,
    soldiers: (s.soldiers || []).map((m) => { const b = (base.get(s.id)?.soldiers || []).find((x) => x.rig === m.rig); return { ...m, was: b ? Object.fromEntries(NUMBERS.map(([k]) => [k, b[k]])) : null }; }) }));
}
export function summary() {
  const rows = compare();
  if (!rows.length) return 'no reel recorded yet: open http://localhost:8094/?reel=all with the model lab running (npm run model-lab)';
  const out = [];
  for (const s of rows) {
    out.push(`${s.id}  -  ${s.title}  (${s.secs} s${s.baseline ? '' : ', no baseline'})`);
    for (const m of s.soldiers) {
      out.push(`   ${m.rig.padEnd(11)} ${NUMBERS.map(([k, label]) => { const d = m.was && m.was[k] != null && m[k] != null ? m[k] - m.was[k] : 0; return `${label} ${m[k] ?? '-'}${Math.abs(d) >= 0.05 * Math.max(1, Math.abs(m.was?.[k] || 0)) ? ` (${d > 0 ? '+' : ''}${Math.round(d * 10) / 10})` : ''}`; }).join(' | ')}`);
      for (const f of m.flags || []) out.push(`      ! ${f}`);
    }
  }
  const flags = rows.reduce((n, s) => n + s.soldiers.reduce((k, m) => k + (m.flags || []).length, 0), 0);
  out.push(`${rows.length} scenes, ${flags} findings. Videos and contact sheets: tools/model-lab/out/reel/current/ (the page: /lab/reel)`);
  return out.join('\n');
}

// ---- the page: every scene, the baseline's video beside the current one, played together
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
export function reelPage() {
  const rows = compare(), hasBase = new Set(listScenes('baseline').map((s) => s.id));
  const num = (m, k) => { const d = m.was && m.was[k] != null && m[k] != null ? Math.round((m[k] - m.was[k]) * 10) / 10 : 0; return `<td>${m[k] ?? '-'}${d ? ` <i class="${d > 0 ? 'up' : 'dn'}">${d > 0 ? '+' : ''}${d}</i>` : ''}</td>`; };
  return `<!doctype html><meta charset="utf-8"><title>Model lab: the reel</title>
<style>
body{margin:0;background:#14150f;color:#e8e4d4;font:13px/1.45 ui-sans-serif,system-ui,sans-serif}
header{position:sticky;top:0;background:#14150fee;padding:10px 18px;border-bottom:1px solid #3a3b2e;display:flex;gap:14px;align-items:center;z-index:2}
h1{font-size:14px;letter-spacing:.18em;margin:0;font-weight:600} h2{font-size:13px;margin:0 0 6px;font-weight:600}
section{padding:14px 18px;border-bottom:1px solid #2a2b21} .pair{display:grid;grid-template-columns:1fr 1fr;gap:10px}
video,img{width:100%;background:#000;display:block} figure{margin:0} figcaption{font-size:11px;color:#a9a58f;padding:3px 0}
button{background:#f2c14e;border:0;color:#14150f;font:600 12px ui-sans-serif,system-ui;padding:6px 12px;cursor:pointer} button.q{background:#3a3b2e;color:#e8e4d4}
table{border-collapse:collapse;margin-top:8px;font:12px ui-monospace,monospace} td,th{padding:2px 10px 2px 0;text-align:left;font-weight:400} th{color:#a9a58f}
i{font-style:normal} i.up{color:#e0714d} i.dn{color:#8fc07a} .flag{color:#e0714d;font:12px ui-monospace,monospace;margin:2px 0}
details{margin-top:8px} summary{cursor:pointer;color:#a9a58f}
</style>
<header><h1>THE REEL</h1><span>${rows.length} scenes${rows[0] ? ` &middot; recorded ${esc(rows[rows.length - 1].at)}` : ''}</span>
<button class="q" id="rate">speed 1x</button><button id="keep">Keep as baseline</button><span id="msg"></span></header>
${rows.length ? '' : '<section>Nothing recorded yet. Open <a style="color:#f2c14e" href="/?reel=all">/?reel=all</a> and leave it in view until it says it has finished.</section>'}
${rows.map((s) => `<section data-id="${esc(s.id)}"><h2>${esc(s.title)} <span style="color:#a9a58f;font-weight:400">${esc(s.id)} &middot; ${s.secs} s</span> <button class="q play">play both</button></h2>
<div class="pair"><figure>${hasBase.has(s.id) ? `<video src="/lab/reel/baseline/${esc(s.id)}.mp4" loop muted playsinline controls preload="metadata"></video>` : '<div style="aspect-ratio:16/9;display:grid;place-items:center;color:#6f6c5c">no baseline</div>'}<figcaption>baseline</figcaption></figure>
<figure><video src="/lab/reel/current/${esc(s.id)}.mp4" loop muted playsinline controls preload="metadata"></video><figcaption>current</figcaption></figure></div>
<table><tr><th>soldier</th>${NUMBERS.map(([, l]) => `<th>${l}</th>`).join('')}</tr>${s.soldiers.map((m) => `<tr><td>${esc(m.rig)}</td>${NUMBERS.map(([k]) => num(m, k)).join('')}</tr>`).join('')}</table>
${s.soldiers.flatMap((m) => (m.flags || []).map((f) => `<div class="flag">${esc(m.rig)}: ${esc(f)}</div>`)).join('')}
<details><summary>stills</summary><div class="pair">${hasBase.has(s.id) ? `<img loading="lazy" src="/lab/reel/baseline/${esc(s.id)}.jpg">` : '<div></div>'}<img loading="lazy" src="/lab/reel/current/${esc(s.id)}.jpg"></div></details></section>`).join('\n')}
<script>
const rates = [1, 0.5, 0.25]; let ri = 0;
document.getElementById('rate').onclick = (e) => { ri = (ri + 1) % rates.length; e.target.textContent = 'speed ' + rates[ri] + 'x'; document.querySelectorAll('video').forEach((v) => v.playbackRate = rates[ri]); };
document.querySelectorAll('.play').forEach((b) => b.onclick = () => { const vs = b.closest('section').querySelectorAll('video'); const on = [...vs].some((v) => !v.paused); vs.forEach((v) => { if (on) v.pause(); else { v.currentTime = 0; v.playbackRate = rates[ri]; v.play(); } }); });
document.getElementById('keep').onclick = async () => { const r = await (await fetch('/lab/api/reel-keep', { method: 'POST' })).json(); document.getElementById('msg').textContent = r.ok ? 'kept: reload to compare the next run with it' : r.error; };
</script>`;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  if (process.argv.includes('--keep')) { const r = keepBaseline(); console.log(r.ok ? `kept ${r.scenes} scenes as the baseline` : r.error); }
  else if (process.argv.includes('--json')) console.log(JSON.stringify(compare(), null, 2));
  else console.log(summary());
}
