// The desk's Clip step: a take in 3D put on one of the game's soldiers (retarget.js) and drawn over the performer in
// the 3D view (soldier.js), a timeline under it to pick the frames that go into the clip - in and out, and frames left
// out (glitches: bridged from the kept frames either side, bridgeFrames) - and the clip written for the character
// build (tools/blender/mocap/<name>.json, as the model lab writes them; the build's --stage mocap puts it in the game).
//
// The timeline: drag to scrub, drag the yellow handles to move in and out, shift-drag to leave a stretch out (starting
// on a frame left out: to keep it again). Under it each frame's soundness: the share of the body found in 3D (green
// to red) and the largest turn a bone makes into it (the line; a spike is a glitch); flagged frames get a tick.
// Keys while a clip is open: space plays, ← → a frame (shift: 10), I and O in and out here, X leaves this frame out or
// keeps it, Home / End to in / out.
import { retarget, bridgeFrames, cutClip, clipFile, travelSpeed, frameQuality, worldOfClip } from './retarget.js';
import { SoldierView, loadCharacterFiles, defOf } from './soldier.js';

const FLAG = { found: 0.6, step: 30 };   // a frame is flagged with under 60% of the body found, or a bone turning over 30 degrees into it
const NAME = /^[a-z][a-z0-9_]{1,39}$/;
const stamp = (n) => n.replace(/^take-(\d{4})(\d\d)(\d\d)-(\d\d)(\d\d)(\d\d)\.json$/, '$1-$2-$3 $4:$5:$6');

export function createClipper({ $, api, view, glCanvas, calibCams, esc }) {
  const soldier = new SoldierView(glCanvas);
  let S = null;   // the clip open: { take, solved, cls, def, full, shown, world, q, from, to, drop: Set, f, playing, ... }
  let manifest = null, busy = false;

  // ----- the side panel -----
  async function fillTakes() {
    try {
      const list = await api('api/takes'), sel = $('clipTake'), keep = S?.take || sel.value;
      sel.length = 1;
      for (const t of list) if (t.has3d) sel.add(new Option(`${stamp(t.name)}${t.refined ? ' (refined)' : ''}`, t.name));
      sel.value = [...sel.options].some((o) => o.value === keep) ? keep : '';
    } catch { /* as it was */ }
  }
  async function fillClasses() {
    try {
      ({ manifest } = await loadCharacterFiles());
      const sel = $('clipCls'), keep = localStorage.getItem('gl.mocap.cls');
      sel.length = 0;
      for (const c of Object.keys(manifest.classes)) sel.add(new Option(c.replace(/_k$/, ' (Kessar)'), c));
      if (keep && manifest.classes[keep]) sel.value = keep;
    } catch (e) { $('clipStatus').textContent = `The soldiers aren't there: ${e.message}`; }
  }
  fillClasses(); fillTakes();
  try { $('clipSkel').checked = localStorage.getItem('gl.mocap.skel') !== '0'; $('clipGhost').checked = localStorage.getItem('gl.mocap.ghost') === '1'; } catch { /* defaults */ }

  const saved = (take) => { try { return JSON.parse(localStorage.getItem('gl.mocap.cut.' + take) || 'null'); } catch { return null; } };
  function remember() {
    if (!S) return;
    try { localStorage.setItem('gl.mocap.cut.' + S.take, JSON.stringify({ from: S.from, to: S.to, drop: [...S.drop], name: S.name, loop: S.loop, ground: S.ground, inPlace: S.inPlace })); } catch { /* not kept */ }
  }

  async function open(take) {
    if (!take) { close(); return; }
    status(`Opening ${stamp(take)}…`);
    try {
      const solved = await api('api/take3d?name=' + encodeURIComponent(take)), n = solved.frames.length;
      if (n < 2) throw new Error('the take has no frames');
      const was = saved(take) || {};
      S = { take, solved, n, rate: solved.rate || 30, from: Math.min(was.from ?? 0, n - 2), to: Math.min(was.to ?? n - 1, n - 1), drop: new Set((was.drop || []).filter((f) => f < n)),
        name: was.name || 'mocap_' + take.replace(/^take-\d{8}-(\d{6})\.json$/, '$1'), loop: !!was.loop, ground: was.ground ?? '', inPlace: !!was.inPlace, f: was.from ?? 0, playing: false, last: performance.now() };
      await solve();
      $('clipBody').classList.remove('hidden'); $('tlBox').classList.remove('hidden');
      syncPanel();
      status(`${n} frames (${(n / S.rate).toFixed(1)} s) on the ${S.cls}. Pick the frames on the timeline under the view.`);
    } catch (e) { S = null; status(`Not opened: ${e.message}`); $('clipTake').value = ''; }
  }
  function close() {
    S = null; soldier.clear();
    $('clipBody').classList.add('hidden'); $('tlBox').classList.add('hidden'); $('clipTake').value = ''; status('');
  }
  // the take on the class picked (again when the class or in place changes)
  async function solve() {
    const cls = $('clipCls').value || Object.keys(manifest.classes)[0];
    await soldier.use(cls);
    S.cls = cls; S.def = soldier.mesh.def; S.nb = S.def.bones.length;
    const inPlace = S.inPlace || S.loop;
    S.full = retarget(S.def, S.solved, { inPlace });
    S.world = worldOfClip(S.solved, S.full, { inPlace });
    S.q = frameQuality(S.solved, S.full, S.def);
    S.flagged = S.q.map((q) => q.found < FLAG.found || q.step > FLAG.step);
    rebridge();
  }
  function rebridge() { S.shown = S.drop.size ? bridgeFrames(S.full, S.nb, [...S.drop]) : S.full; }

  function syncPanel() {
    if (!S) return;
    $('clipFrom').value = S.from; $('clipTo').value = S.to; $('clipFrom').max = $('clipTo').max = S.n - 1;
    $('clipName').value = S.name; $('clipLoop').checked = S.loop; $('clipGround').value = S.ground; $('clipInPlace').checked = S.inPlace || S.loop; $('clipInPlace').disabled = S.loop;
    const inside = [...S.drop].filter((f) => f >= S.from && f <= S.to).length, flagged = S.flagged.slice(S.from, S.to + 1).filter(Boolean).length;
    const kept = S.to - S.from + 1;
    $('clipLen').textContent = `${kept} frames · ${(kept / S.rate).toFixed(2)} s`;
    $('clipDrops').innerHTML = `${inside ? `<b>${inside}</b> left out (bridged)` : 'none left out'} · ${flagged ? `<span class="bad">${flagged} flagged</span>` : 'none flagged'}`;
    $('clipState').textContent = `${S.name} · ${kept} frames`;
    remember();
  }
  const status = (t) => { $('clipStatus').textContent = t; };

  $('clipTake').addEventListener('focus', fillTakes);
  $('clipTake').addEventListener('change', (e) => open(e.target.value));
  $('clipClose').addEventListener('click', close);
  $('clipCls').addEventListener('change', async (e) => { try { localStorage.setItem('gl.mocap.cls', e.target.value); } catch { /* */ } if (S) { await solve(); status(`On the ${S.cls}.`); } });
  $('clipSkel').addEventListener('change', (e) => { try { localStorage.setItem('gl.mocap.skel', e.target.checked ? '1' : '0'); } catch { /* */ } });
  $('clipGhost').addEventListener('change', (e) => { try { localStorage.setItem('gl.mocap.ghost', e.target.checked ? '1' : '0'); } catch { /* */ } });
  $('clipInPlace').addEventListener('change', async (e) => { if (!S) return; S.inPlace = e.target.checked; await solve(); syncPanel(); });
  $('clipLoop').addEventListener('change', async (e) => { if (!S) return; const was = S.inPlace || S.loop; S.loop = e.target.checked; if ((S.inPlace || S.loop) !== was) await solve(); syncPanel(); });
  $('clipFrom').addEventListener('change', (e) => { if (S) { setIn(+e.target.value | 0); } });
  $('clipTo').addEventListener('change', (e) => { if (S) { setOut(+e.target.value | 0); } });
  $('clipName').addEventListener('change', (e) => { if (S) { S.name = e.target.value.trim(); syncPanel(); } });
  $('clipGround').addEventListener('change', (e) => { if (S) { S.ground = e.target.value; syncPanel(); } });
  $('clipDropFlagged').addEventListener('click', () => { if (!S) return; for (let f = S.from; f <= S.to; f++) if (S.flagged[f]) S.drop.add(f); rebridge(); syncPanel(); });
  $('clipKeepAll').addEventListener('click', () => { if (!S) return; for (let f = S.from; f <= S.to; f++) S.drop.delete(f); rebridge(); syncPanel(); });
  $('clipExport').addEventListener('click', () => exportClip());

  function setIn(f) { S.from = Math.max(0, Math.min(f, S.to - 1)); syncPanel(); }
  function setOut(f) { S.to = Math.min(S.n - 1, Math.max(f, S.from + 1)); syncPanel(); }
  function toggleDrop(a, b, keep) {
    for (let f = Math.min(a, b); f <= Math.max(a, b); f++) if (keep) S.drop.delete(f); else S.drop.add(f);
    rebridge(); syncPanel();
  }

  async function exportClip() {
    if (!S || busy) return;
    if (!NAME.test(S.name)) return status('A clip name is lower-case letters, digits and _ (2-40), starting with a letter.');
    busy = true; status('Writing…');
    try {
      // the build's clips are solved on its first class (the model lab's way too): put on it, then cut as picked
      const first = Object.keys(manifest.classes)[0], def = first === S.cls ? S.def : defOf(manifest, first), nb = def.bones.length;
      const full = first === S.cls ? S.full : retarget(def, S.solved, { inPlace: S.inPlace || S.loop });
      const drop = [...S.drop].sort((a, b) => a - b), bridged = drop.length ? bridgeFrames(full, nb, drop) : full;
      const cut = cutClip(bridged, nb, S.from, S.to, { loop: S.loop });
      if (S.loop && cut.blended < 4) throw new Error('a loop needs to start 8 frames or more into the take (they are what its end eases into)');
      const speed = S.loop ? travelSpeed(S.solved, cut.from, cut.to, full.legScale) : 0;
      const file = clipFile(def, cut, { name: S.name, speed, ground: S.ground || null, source: { take: S.take, from: cut.from, to: cut.to, drop: drop.filter((f) => f >= cut.from && f <= cut.to) } });
      const r = await api('api/clip', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(file) });
      if (!r.ok) throw new Error(r.error);
      status(`Wrote ${r.file}${r.replaced ? ' (over the one before)' : ''}: ${cut.frames} frames${S.loop ? `, a loop at ${speed.toFixed(2)} m/s` : ''}. Into the game (every other clip kept): blender -b --python tools/blender/build_characters.py -- public/models --stage mocap`);
    } catch (e) { status(`Not written: ${e.message}`); }
    busy = false;
  }

  // ----- the timeline -----
  const tl = $('tl'), PAD = 10;
  const geom = () => { const b = tl.getBoundingClientRect(), dpr = devicePixelRatio || 1; return { W: b.width * dpr, H: b.height * dpr, dpr, left: b.left, width: b.width }; };
  const frameAt = (clientX) => { const g = geom(), u = (clientX - g.left - PAD) / (g.width - 2 * PAD); return Math.max(0, Math.min(S.n - 1, Math.round(u * (S.n - 1)))); };
  const xOf = (f, g) => (PAD * g.dpr) + (f / Math.max(1, S.n - 1)) * (g.W - 2 * PAD * g.dpr);
  let drag = null;
  tl.addEventListener('pointerdown', (e) => {
    if (!S) return;
    tl.setPointerCapture(e.pointerId);
    const f = frameAt(e.clientX), g = geom(), px = (fr) => Math.abs(xOf(fr, g) / g.dpr - (e.clientX - g.left));
    S.playing = false;
    if (e.shiftKey) drag = { kind: 'drop', a: f, b: f, keep: S.drop.has(f) };
    else if (px(S.from) < 7 && px(S.from) <= px(S.to)) drag = { kind: 'in' };
    else if (px(S.to) < 7) drag = { kind: 'out' };
    else { drag = { kind: 'scrub' }; S.f = f; }
  });
  tl.addEventListener('pointermove', (e) => {
    if (!S) return;
    const f = frameAt(e.clientX);
    tl.style.cursor = drag?.kind === 'in' || drag?.kind === 'out' ? 'ew-resize' : (() => { const g = geom(), px = (fr) => Math.abs(xOf(fr, g) / g.dpr - (e.clientX - g.left)); return px(S.from) < 7 || px(S.to) < 7 ? 'ew-resize' : 'pointer'; })();
    if (!drag) return;
    if (drag.kind === 'in') { setIn(f); S.f = S.from; }
    else if (drag.kind === 'out') { setOut(f); S.f = S.to; }
    else if (drag.kind === 'drop') { drag.b = f; S.f = f; }
    else S.f = f;
  });
  tl.addEventListener('pointerup', () => { if (S && drag?.kind === 'drop') toggleDrop(drag.a, drag.b, drag.keep); drag = null; });

  $('tlPlay').addEventListener('click', () => play());
  $('tlBack').addEventListener('click', () => step(-1));
  $('tlFwd').addEventListener('click', () => step(1));
  $('tlIn').addEventListener('click', () => { if (S) setIn(Math.round(S.f)); });
  $('tlOut').addEventListener('click', () => { if (S) setOut(Math.round(S.f)); });
  $('tlDrop').addEventListener('click', () => { if (S) { const f = Math.round(S.f); toggleDrop(f, f, S.drop.has(f)); } });
  function play() { if (!S) return; S.playing = !S.playing; if (S.playing && (S.f < S.from || S.f >= S.to)) S.f = S.from; S.last = performance.now(); }
  function step(k) { if (!S) return; S.playing = false; S.f = Math.max(0, Math.min(S.n - 1, Math.round(S.f) + k)); }
  addEventListener('keydown', (e) => {
    if (!S || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
    const k = e.key.toLowerCase();
    if (k === ' ') play();
    else if (k === 'arrowleft' || k === 'arrowright') step((k === 'arrowleft' ? -1 : 1) * (e.shiftKey ? 10 : 1));
    else if (k === 'i') setIn(Math.round(S.f));
    else if (k === 'o') setOut(Math.round(S.f));
    else if (k === 'x') { const f = Math.round(S.f); toggleDrop(f, f, S.drop.has(f)); }
    else if (k === 'home') { S.playing = false; S.f = S.from; }
    else if (k === 'end') { S.playing = false; S.f = S.to; }
    else return;
    e.preventDefault();
  });

  function drawTimeline() {
    const g = geom(), W = Math.round(g.W), H = Math.round(g.H), dpr = g.dpr;
    if (!W || !H) return;
    if (tl.width !== W || tl.height !== H) { tl.width = W; tl.height = H; }
    const ctx = tl.getContext('2d'), x = (f) => xOf(f, g), fw = Math.max(1, (W - 2 * PAD * dpr) / S.n);
    ctx.clearRect(0, 0, W, H);
    const top = 4 * dpr, bot = H - 14 * dpr, mid = top + (bot - top) * 0.45;
    // each frame's soundness: found (the bar's colour), flagged (a tick), left out (red)
    for (let f = 0; f < S.n; f++) {
      const q = S.q[f], X = x(f) - fw / 2;
      const h = Math.round(120 * Math.max(0, Math.min(1, (q.found - 0.4) / 0.6)));   // 0 red .. 120 green
      ctx.fillStyle = S.drop.has(f) ? '#7a2a22' : `hsl(${h} 45% 30%)`;
      ctx.fillRect(X, mid, fw + 0.5, bot - mid);
      if (S.flagged[f]) { ctx.fillStyle = '#ff8a6b'; ctx.fillRect(X, top, Math.max(fw, 1.5 * dpr), 4 * dpr); }
    }
    // the largest turn into each frame, 0..45 degrees over the bars
    ctx.strokeStyle = 'rgba(232,234,226,.75)'; ctx.lineWidth = dpr; ctx.beginPath();
    for (let f = 1; f < S.n; f++) { const Y = bot - (Math.min(45, S.q[f].step) / 45) * (bot - mid); f === 1 ? ctx.moveTo(x(f), Y) : ctx.lineTo(x(f), Y); }
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,138,107,.5)'; ctx.setLineDash([3 * dpr, 3 * dpr]); ctx.beginPath();
    const Yf = bot - (FLAG.step / 45) * (bot - mid); ctx.moveTo(x(0), Yf); ctx.lineTo(x(S.n - 1), Yf); ctx.stroke(); ctx.setLineDash([]);
    // a stretch being marked
    if (drag?.kind === 'drop') { ctx.fillStyle = drag.keep ? 'rgba(159,224,168,.35)' : 'rgba(255,138,107,.35)'; ctx.fillRect(x(Math.min(drag.a, drag.b)) - fw / 2, top, x(Math.max(drag.a, drag.b)) - x(Math.min(drag.a, drag.b)) + fw, bot - top); }
    // outside in..out dimmed, the handles
    ctx.fillStyle = 'rgba(16,19,16,.72)';
    ctx.fillRect(0, 0, x(S.from) - fw / 2, H); ctx.fillRect(x(S.to) + fw / 2, 0, W, H);
    ctx.fillStyle = ctx.strokeStyle = '#f2c14e'; ctx.lineWidth = 2 * dpr;
    for (const f of [S.from, S.to]) {
      const X = x(f) + (f === S.from ? -fw / 2 : fw / 2);
      ctx.beginPath(); ctx.moveTo(X, top); ctx.lineTo(X, bot); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(X, bot); ctx.lineTo(X - 5 * dpr, bot + 7 * dpr); ctx.lineTo(X + 5 * dpr, bot + 7 * dpr); ctx.fill();
    }
    // the playhead
    const P = x(S.f);
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5 * dpr; ctx.beginPath(); ctx.moveTo(P, 0); ctx.lineTo(P, bot); ctx.stroke();
    // seconds
    ctx.fillStyle = '#9aa094'; ctx.font = `${10 * dpr}px system-ui`;
    const secs = S.n / S.rate, every = secs > 60 ? 10 : secs > 20 ? 5 : secs > 8 ? 2 : 1;
    for (let t = 0; t <= secs; t += every) ctx.fillText(`${t}s`, x(t * S.rate) + 2 * dpr, H - 2 * dpr);
  }

  // ----- each frame: the 3D view shows the clip (called in place of the desk's live / replay) -----
  function frame() {
    if (!S) return false;
    const now = performance.now(), dt = Math.min(0.1, (now - S.last) / 1000);
    S.last = now;
    if (S.playing) { S.f += dt * S.rate; if (S.f > S.to + 0.999) S.f = S.from; }
    const f = Math.max(0, Math.min(S.n - 1, Math.floor(S.f))), q = S.q[f], gone = S.drop.has(f);
    const cams = calibCams();
    if (cams) view.setCams(cams);
    view.joints = $('clipSkel').checked ? S.solved.frames[f].joints : null;
    view.color = gone ? '#ff8a6b' : '#f2c14e';
    view.note = '';
    $('v3Mode').textContent = `3D: ${esc(stamp(S.take))} on the ${S.cls}`;
    $('tlInfo').innerHTML = `frame <b>${f}</b> / ${S.n - 1} · ${(f / S.rate).toFixed(2)} s · ${Math.round(q.found * 100)}% found · ${q.step.toFixed(0)}° turn${gone ? ' · <span class="bad">left out (bridged)</span>' : S.flagged[f] ? ' · <span class="bad">flagged</span>' : ''}`;
    $('tlPlay').textContent = S.playing ? '❚❚' : '▶';
    $('tlDrop').textContent = gone ? 'keep frame' : 'leave out';
    return true;
  }
  function drawSoldier() {
    if (!S || !soldier.mesh || soldier.cls !== S.cls) { soldier.clear(); return; }
    const f = Math.max(0, Math.min(S.n - 1, Math.floor(S.f)));
    soldier.alpha = $('clipGhost').checked ? 0.55 : 1;
    soldier.draw(view.cam, S.shown, f, S.world[f], { tint: S.drop.has(f) ? [1.25, 0.75, 0.7] : [1, 1, 1] });
    drawTimeline();
  }
  return { frame, drawSoldier, fillTakes, active: () => !!S, error: soldier.error };
}
