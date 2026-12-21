// The sound lab page: renders scenes.js through the game's own Audio into an OfflineAudioContext (seeded, so a render
// is repeatable and a change to audio.js is the only difference between two), posts each WAV to the lab server for
// analysis, and lays out current against baseline: players, numbers, spectrograms and a note per scene.
// ?render=all (or ?render=id,id) renders on load; window.labDone is set when it finishes.
import { Audio } from '/js/audio.js';
import { SCENES } from './scenes.js';
import { SampleBank } from '/fieldkit/audio/samples.js';
import { MusicTrack } from '/fieldkit/audio/music.js';
import { LINES } from '/js/voices.js';

const SR = 48000, Q = 128;
// the game's sound files (public/sounds/sounds.json), decoded once and shared by every render; ?samples=0 renders the
// synth alone, to compare
const bank = new SampleBank();
bank.off = new URLSearchParams(location.search).get('samples') === '0';
bank.load('/sounds/sounds.json');
class LabAudio extends Audio {
  ready() { if (this.withAmbience) super.ready(); else this.engines = new Map(); }
}
function mulberry32(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// PRE: the scene starts this far into the render and that much is cut off the front. Chrome's DynamicsCompressor
// starts fully clamped and takes ~200 ms to open, so a sound at t = 0 came out ~10 dB too quiet (in the game the
// context has long been running).
const PRE = 0.4;
export async function renderScene(scene, seed = 1) {
  const len = Math.round(SR * (scene.secs + PRE)), ctx = new OfflineAudioContext(2, len, SR);
  await bank.decode(ctx);   // (before seeding: decoding draws no random numbers, but keep the render's sequence its own)
  const realRandom = Math.random;
  Math.random = mulberry32(seed);
  try {
    const a = new LabAudio();
    a.withAmbience = !!scene.ambience;
    if (!scene.synth) a.useSamples(bank);   // (a synth scene: the fallback without the files)
    a.init(ctx);
    a.setListener(0, 0, 0, 0);
    // jobs by render quantum; a job may add jobs while the render runs (scene.play itself runs at PRE)
    const jobs = new Map(), start = Math.round(PRE * SR / Q) * Q;
    const add = (f, fn) => {
      if (f >= len) return;
      if (jobs.has(f)) return jobs.get(f).push(fn);
      jobs.set(f, [fn]);
      ctx.suspend(f / SR).then(() => { for (const g of jobs.get(f)) g(); ctx.resume(); });
    };
    const at = (t, fn) => { const f = start + Math.round(t * SR / Q) * Q; if (f <= ctx.currentTime * SR + 0.5) fn(); else add(f, fn); };
    const h = { at, every: (dt, from, to, fn) => { for (let t = from; t <= to + 1e-9; t += dt) { const s = t; at(s, () => fn(s)); } } };
    add(start, () => scene.play(a, h));
    const full = await ctx.startRendering(), out = new AudioBuffer({ numberOfChannels: 2, length: len - start, sampleRate: SR });
    for (let c = 0; c < 2; c++) out.copyToChannel(full.getChannelData(c).subarray(start), c);
    return out;
  } finally { Math.random = realRandom; }
}

function wav(buf) {   // 32-bit float, interleaved
  const n = buf.length, nc = buf.numberOfChannels, out = new DataView(new ArrayBuffer(44 + n * nc * 4));
  const str = (o, s) => { for (let i = 0; i < s.length; i++) out.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); out.setUint32(4, 36 + n * nc * 4, true); str(8, 'WAVEfmt ');
  out.setUint32(16, 16, true); out.setUint16(20, 3, true); out.setUint16(22, nc, true); out.setUint32(24, buf.sampleRate, true);
  out.setUint32(28, buf.sampleRate * nc * 4, true); out.setUint16(32, nc * 4, true); out.setUint16(34, 32, true);
  str(36, 'data'); out.setUint32(40, n * nc * 4, true);
  const ch = Array.from({ length: nc }, (_, c) => buf.getChannelData(c));
  for (let i = 0, o = 44; i < n; i++) for (let c = 0; c < nc; c++, o += 4) out.setFloat32(o, ch[c][i], true);
  return out.buffer;
}

// UI
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
let state = { current: {}, baseline: {}, notes: {} };
const FIELDS = [['lufs', 'LUFS', 1], ['truePeakDb', 'true peak dB', 1], ['rmsDb', 'RMS dB', 1], ['centroidHz', 'centroid Hz', 0], ['attackMs', 'attack ms', 0], ['tailMs', 'tail ms', 0], ['lra', 'LRA LU', 1]];

async function refresh() { state = await (await fetch('/api/list')).json(); draw(); drawMusic?.(); drawVoices?.(); }

function statsTable(cur, base) {
  if (!cur) return '<p class="dim">not rendered yet</p>';
  const rows = FIELDS.map(([k, label, dp]) => {
    const v = cur[k], b = base?.[k], d = v != null && b != null ? v - b : null;
    const dd = d == null || Math.abs(d) < (dp ? 0.05 : 0.5) ? '' : `<span class="${d > 0 ? 'up' : 'down'}">${d > 0 ? '+' : ''}${d.toFixed(dp)}</span>`;
    return `<tr><th>${label}</th><td>${v ?? '-'}</td><td>${b ?? ''}</td><td>${dd}</td></tr>`;
  }).join('');
  const bands = Object.entries(cur.bands || {}).map(([f, v]) => `<div class="band" title="${f} Hz: ${v} dB"><i style="height:${Math.max(2, 60 + v)}%"></i><span>${f}</span></div>`).join('');
  const warn = cur.clippedSamples ? `<p class="warn">${cur.clippedSamples} samples at full scale</p>` : '';
  return `<table class="stats"><tr><th></th><td class="dim">now</td><td class="dim">base</td><td></td></tr>${rows}</table><div class="bands">${bands}</div>${warn}`;
}

// changed: rendered since the baseline was kept (a kept baseline is a copy of the render, same timestamp)
const changed = (id) => !!state.current[id] && state.current[id].rendered !== state.baseline[id]?.rendered;
// heard: the note was left on this very render
const heard = (id) => (state.notes[id]?.version ?? -1) === state.current[id]?.version;
let onlyChanged = false;

function card(s) {
  const cur = state.current[s.id], base = state.baseline[s.id], note = state.notes[s.id] || {}, v = cur?.version ?? 0;
  const tag = changed(s.id) ? (heard(s.id) ? '<span class="tag heard">changed · noted</span>' : `<span class="tag new">changed${note.at ? ' since your note' : ''}</span>`) : '';
  const bust = cur ? `?v=${encodeURIComponent(cur.rendered)}` : '', bbust = base ? `?v=${encodeURIComponent(base.rendered)}` : '';
  return `<section class="card${changed(s.id) ? ' changed' : ''}" id="c-${s.id}">
    <header><h3>${s.id}</h3>${tag}<span class="dim">${esc(s.desc)} · ${s.secs} s${cur ? ` · render ${v}` : ''}</span>
      <span class="acts"><button data-render="${s.id}">Render</button><button data-keep="${s.id}" ${cur ? '' : 'disabled'}>Keep as baseline</button></span></header>
    <div class="row">
      <div class="players">
        <label>now ${cur ? `<audio controls preload="none" src="/out/current/${s.id}.wav${bust}"></audio>` : '<span class="dim">-</span>'}</label>
        <label>base ${base ? `<audio controls preload="none" src="/out/baseline/${s.id}.wav${bbust}"></audio>` : '<span class="dim">none</span>'}</label>
        <div class="note">
          <select data-rate="${s.id}">${['rate…', '1 bad', '2 weak', '3 ok', '4 good', '5 great'].map((t, i) => `<option value="${i}" ${note.rating === i && i ? 'selected' : ''}>${t}</option>`).join('')}</select>
          <textarea data-text="${s.id}" placeholder="what you hear: too thin, too long, clicks at the start…">${esc(note.text)}</textarea>
          <button data-note="${s.id}">Save note</button>${note.at ? `<span class="dim">saved ${note.at.slice(0, 16).replace('T', ' ')}${note.version ? ` (render ${note.version})` : ''}</span>` : ''}
        </div>
      </div>
      <div class="nums">${statsTable(cur, base)}</div>
    </div>
    ${cur ? `<details><summary>spectrogram and waveform</summary><div class="pics">
      <figure><figcaption>now</figcaption><img loading="lazy" src="/out/current/${s.id}.spec.png${bust}"><img loading="lazy" src="/out/current/${s.id}.wave.png${bust}"></figure>
      ${base ? `<figure><figcaption>baseline</figcaption><img loading="lazy" src="/out/baseline/${s.id}.spec.png${bbust}"><img loading="lazy" src="/out/baseline/${s.id}.wave.png${bbust}"></figure>` : ''}
    </div></details>` : ''}
  </section>`;
}

function draw() {
  const open = new Set([...document.querySelectorAll('details[open]')].map((d) => d.closest('.card').id));
  const shown = SCENES.filter((s) => !onlyChanged || changed(s.id)), n = SCENES.filter((s) => changed(s.id)).length;
  $('#onlyChanged').textContent = onlyChanged ? 'Show all' : `Show changed only (${n})`;
  const groups = [...new Set(shown.map((s) => s.group))];
  $('#scenes').innerHTML = shown.length ? groups.map((g) => `<h2>${g}</h2>${shown.filter((s) => s.group === g).map(card).join('')}`).join('')
    : '<p class="dim">Nothing changed since the baseline.</p>';
  for (const id of open) $(`#${id} details`)?.setAttribute('open', '');
}

async function render(ids) {
  const seed = +$('#seed').value || 1, status = $('#status');
  for (const [i, id] of ids.entries()) {
    const s = SCENES.find((x) => x.id === id);
    status.textContent = `rendering ${id} (${i + 1}/${ids.length})…`;
    const t0 = performance.now(), buf = await renderScene(s, seed), ms = performance.now() - t0;
    const meta = encodeURIComponent(JSON.stringify({ desc: s.desc, renderMs: Math.round(ms) }));
    const r = await fetch(`/api/render?scene=${id}&seed=${seed}&meta=${meta}`, { method: 'POST', body: wav(buf) });
    if (!r.ok) { status.textContent = `${id}: ${(await r.json()).error}`; return; }
  }
  status.textContent = `rendered ${ids.length} scene${ids.length > 1 ? 's' : ''}`;
  await refresh();
}

document.addEventListener('click', async (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.id === 'all') return render(SCENES.map((s) => s.id));
  if (b.id === 'onlyChanged') { onlyChanged = !onlyChanged; return draw(); }
  if (b.id === 'keepAll') { if (confirm('Replace the whole baseline with the current renders?')) { await fetch('/api/baseline', { method: 'POST' }); await refresh(); } return; }
  if (b.dataset.render) return render([b.dataset.render]);
  if (b.dataset.keep) { await fetch(`/api/baseline?scene=${b.dataset.keep}`, { method: 'POST' }); return refresh(); }
  if (b.dataset.note) {
    const id = b.dataset.note, rating = +$(`[data-rate="${id}"]`).value || null, text = $(`[data-text="${id}"]`).value;
    await fetch(`/api/note?scene=${id}`, { method: 'POST', body: JSON.stringify({ rating, text, version: state.current[id]?.version ?? null }) });
    return refresh();
  }
});

// Music and cues (public/sounds/sounds.json's "music": tools/sound/music.js makes them): each played as the game plays it
// (MusicTrack: the intro once, then the loop round and round, sample-accurate), from the top or from a few seconds
// before the loop's end so the seam is heard, with where it is in the file and its own note (saved as music-<id>)
const MUSIC_USE = {
  battle: 'the score: title full, lobby / deploy / pause menu 0.6, round-end card 0.8, none in live play',
  start: 'sting on the first deploy of a round (0.55)', won: 'round-end card, a round won', lost: 'round-end card, a round lost',
  losing: 'live play: our tickets under 25% and behind (0.4)', last: 'live play: either side nearly out (0.5)',
};
let musicDefs = {}, musicCtx = null, playing = null, posTimer = 0;
async function loadMusic() {
  try { musicDefs = (await (await fetch('/sounds/sounds.json')).json()).music || {}; } catch { musicDefs = {}; }
}
function musicCard(id, d) {
  const nid = `music-${id}`, note = state.notes[nid] || {}, loop = d.loop !== false;
  const len = d.samples ? (d.samples / 48000).toFixed(1) + ' s' : '';
  return `<section class="card" id="c-${nid}">
    <header><h3>${id}</h3><span class="dim">${esc(MUSIC_USE[id] || '')} · ${len}${loop ? ` · loops ${d.loopStart.toFixed(2)}–${d.loopEnd.toFixed(2)} s` : ' · plays once'}</span></header>
    <div class="mrow">
      <button data-mplay="${id}">Play from the top</button>
      ${loop ? `<button data-mseam="${id}">Over the loop seam</button>` : ''}
      <button data-mstop="${id}">Stop</button>
      <span class="pos dim" id="pos-${id}"></span>
    </div>
    <div class="note">
      <select data-rate="${nid}">${['rate…', '1 bad', '2 weak', '3 ok', '4 good', '5 great'].map((t, i) => `<option value="${i}" ${note.rating === i && i ? 'selected' : ''}>${t}</option>`).join('')}</select>
      <textarea data-text="${nid}" placeholder="what you hear: too loud, the seam clicks, wrong mood…">${esc(note.text)}</textarea>
      <button data-note="${nid}">Save note</button>${note.at ? `<span class="dim">saved ${note.at.slice(0, 16).replace('T', ' ')}</span>` : ''}
    </div>
  </section>`;
}
function drawMusic() {
  const ids = Object.keys(musicDefs);
  $('#music').innerHTML = ids.length ? `<h2>Music and cues</h2>${ids.map((id) => musicCard(id, musicDefs[id])).join('')}` : '';
}
function stopMusic() {
  if (playing?.src) { try { playing.src.stop(); } catch { /* over */ } playing.src = null; }
  playing = null; clearInterval(posTimer);
  for (const el of document.querySelectorAll('#music .pos')) el.textContent = '';
}
async function playMusic(id, seam) {
  stopMusic();
  musicCtx ||= new AudioContext();
  await musicCtx.resume();
  const d = musicDefs[id], t = new MusicTrack();
  await t.load(d, '/sounds/', ['ogg', 'm4a']);
  t.attach(musicCtx, musicCtx.destination);
  while (!t.buffer && !t.failed) await new Promise((r) => setTimeout(r, 30));
  if (!t.buffer) return;
  playing = t;
  if (seam) t.resume(Math.max(d.loopStart, d.loopEnd - 6));
  if (d.loop === false) t.play(1); else t.level(1, 0.01);
  const el = $(`#pos-${id}`);
  posTimer = setInterval(() => {
    if (playing !== t) return;
    if (!t.playing) { el.textContent = 'ended'; return; }
    const p = t.position;
    el.textContent = `${p.toFixed(1)} s${d.loop !== false && seam && p < d.loopStart + 6 && p >= d.loopStart ? ' · past the seam' : ''}`;
  }, 100);
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.mplay) playMusic(b.dataset.mplay, false);
  else if (b.dataset.mseam) playMusic(b.dataset.mseam, true);
  else if (b.dataset.mstop) stopMusic();
});

// Voice callouts (public/js/voices.js; sounds.json's vo_n_* / vo_s_*): every line in each of the four voices, played as
// audio.radio plays it - the file's own take through the shared bank, dry - at the game's level (the manifest's gain,
// low under the battle) or full; a voice's whole set one line after another; a note per line (saved as voice-<line>)
const VOICES = [['n', 0, 'Vael 1'], ['n', 1, 'Vael 2'], ['s', 0, 'Kessar 1'], ['s', 1, 'Kessar 2']];   // [team, take, name]
let voiceCtx = null, voiceSrc = null, voiceRun = 0, voiceLoud = false;
function drawVoices() {
  const has = (line, t) => bank.sounds?.has?.(`vo_${t}_${line}`);
  const rows = Object.entries(LINES).map(([line, [cool, prio, chance]]) => {
    const nid = `voice-${line}`, note = state.notes[nid] || {};
    return `<tr><th>${line.replace(/_/g, ' ')}</th><td class="dim">${cool} s · p${prio}${chance < 1 ? ` · ${Math.round(chance * 100)}%` : ''}</td>
      ${VOICES.map(([t, k]) => `<td>${has(line, t) ? `<button data-vo="${t}:${line}:${k}">▶</button>` : '<span class="dim">-</span>'}</td>`).join('')}
      <td class="note"><select data-rate="${nid}">${['rate…', '1 bad', '2 weak', '3 ok', '4 good', '5 great'].map((x, i) => `<option value="${i}" ${note.rating === i && i ? 'selected' : ''}>${x}</option>`).join('')}</select>
        <input data-text="${nid}" value="${esc(note.text)}" placeholder="what you hear…"><button data-note="${nid}">Save</button>${note.at ? `<span class="dim">${note.at.slice(5, 16).replace('T', ' ')}</span>` : ''}</td></tr>`;
  }).join('');
  $('#voices').innerHTML = `<h2>Voice callouts</h2><div class="card">
    <div class="mrow"><label class="dim"><input type="checkbox" id="voLoud" ${voiceLoud ? 'checked' : ''}> full level (the game plays them at the manifest's gain, under the battle)</label>
      <button data-vostop="1">Stop</button><span class="dim" id="voNow"></span></div>
    <table class="vo"><tr><th></th><td class="dim">cooldown · priority · chance</td>${VOICES.map(([t, k, name], i) => `<td><b>${name}</b><br><button data-voall="${i}">Play all</button></td>`).join('')}<td></td></tr>${rows}</table></div>`;
}
function stopVoice() { voiceRun++; if (voiceSrc) { try { voiceSrc.stop(); } catch { /* over */ } voiceSrc = null; } $('#voNow').textContent = ''; }
async function playVoice(team, line, take) {   // resolves when it has played (false: no file)
  voiceCtx ||= new AudioContext();
  await voiceCtx.resume();
  await bank.decode(voiceCtx);
  const g = voiceCtx.createGain(); g.gain.value = voiceLoud ? 1 / (bank.sounds.get(`vo_${team}_${line}`)?.gain || 1) : 1;
  g.connect(voiceCtx.destination);
  const src = bank.play(voiceCtx, g, voiceCtx.currentTime, `vo_${team}_${line}`, { pick: take });
  if (!src) { g.disconnect(); return false; }
  voiceSrc = src;
  $('#voNow').textContent = `${VOICES.find(([t, k]) => t === team && k === take)[2]}: ${line.replace(/_/g, ' ')} · ${src.buffer.duration.toFixed(2)} s`;
  await new Promise((r) => { src.onended = r; });
  g.disconnect();
  return true;
}
document.addEventListener('change', (e) => { if (e.target.id === 'voLoud') voiceLoud = e.target.checked; });
document.addEventListener('click', async (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.vo) { stopVoice(); const [t, line, k] = b.dataset.vo.split(':'); playVoice(t, line, +k); }
  else if (b.dataset.vostop) stopVoice();
  else if (b.dataset.voall) {
    stopVoice();
    const run = voiceRun, [t, k] = VOICES[+b.dataset.voall];
    for (const line of Object.keys(LINES)) {
      if (run !== voiceRun) return;
      if (await playVoice(t, line, k)) await new Promise((r) => setTimeout(r, 350));   // (voices.js's GAP)
    }
  }
});

await loadMusic();
await bank.loaded;   // (the voice grid lists the lines that have files)
await refresh();
if (SCENES.some((x) => changed(x.id))) { onlyChanged = true; draw(); }   // open on what there is to hear
const want = new URLSearchParams(location.search).get('render');
if (want) await render(want === 'all' ? SCENES.map((s) => s.id) : want.split(',').filter((id) => SCENES.some((s) => s.id === id)));
window.labDone = true;
