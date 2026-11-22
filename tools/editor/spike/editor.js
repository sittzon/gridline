// SPIKE. Editing houses in 3D: the game draws the world, this flies the camera, picks with the map's own raycast and
// turns gestures into edits. Every edit compiles and loads the whole map again (world.js): no incremental paths.
import { importMap, compile, load, objects, placer, poseOf, buildHouse, CATALOGUE, NO_EDITS } from '/spike/world.js';
import { rect } from '/spike/transform.js';
import { liveMap } from '/shared/map.js';
import { decodeMap } from '/shared/mapfile.js';

const el = (tag, props = {}, parent = document.body) => parent.appendChild(Object.assign(document.createElement(tag), props));
const until = (cond) => new Promise((done) => { const t = setInterval(() => { if (cond()) { clearInterval(t); done(); } }, 100); });

const view = el('div', { id: 'ed-view' });
const lines = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); lines.id = 'ed-lines'; document.body.append(lines);
const path = (cls) => { const p = document.createElementNS(lines.namespaceURI, 'path'); p.setAttribute('class', cls); lines.append(p); return p; };
const hoverLine = path('hover'), pickLine = path('pick');
const panel = el('div', { id: 'ed-panel', className: 'reg' });
const title = el('h1', { textContent: 'LOADING…' }, panel);
el('div', { className: 'sect', textContent: 'Place' }, panel);
const shelf = el('div', { className: 'grid' }, panel);
el('div', { className: 'sect', textContent: 'Selected' }, panel);
const tools = el('div', { className: 'grid' }, panel);
const info = el('div', { className: 'info' }, panel);
el('div', { className: 'sect', textContent: 'Keys' }, panel);
el('div', { className: 'keys', innerHTML: 'Drag a house: move<br>Right-drag: look · Wheel: forward<br><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> fly · <kbd>Q</kbd><kbd>E</kbd> down, up<br>Shift: faster · Arrows: nudge 1 m<br><kbd>R</kbd> turn · <kbd>F</kbd> frame · Del<br>Ctrl/Cmd Z undo, Shift to redo<br>Esc cancel' }, panel);
const note = el('div', { id: 'ed-note', className: 'reg', hidden: true });
let noteT = 0;
function say(text, bad = false) {
  note.textContent = text; note.classList.toggle('bad', bad); note.hidden = !text;
  clearTimeout(noteT);
  if (text) noteT = setTimeout(() => { note.hidden = true; }, 2600);
}

await until(() => window.BF?.map && window.BF.renderer && window.SPIKE);
const { BF, SPIKE } = window, renderer = BF.renderer;
const base = importMap(liveMap(decodeMap(BF.net.files.get(BF.map.hash))));   // the server's map, not this engine's

// ---------------- state: the edits are the whole document ----------------
let edits = NO_EDITS, map, objs, may, timing = {};
let picked = null, hover = null, drag = null, placing = null;
const past = [], future = [];
let serial = 0;

function show(next, data) {
  const t0 = performance.now(), compiled = data || compile(base, next).data;
  const t1 = performance.now(), live = load(compiled);
  const t2 = performance.now();
  SPIKE.load(live);
  BF.G.mapImageDue = false;   // the HUD's map image: not seen here
  const t3 = performance.now();
  edits = next; map = live;
  objs = objects({ buildings: [...base.buildings, ...edits.added.flatMap((g) => g.buildings)], boxes: [...base.boxes, ...edits.added.flatMap((g) => g.boxes)] });
  may = placer(base, edits, map);
  timing = { compile: t1 - t0, load: t2 - t1, world: t3 - t2, total: t3 - t0 };
  if (picked && (!objs.has(picked) || edits.gone.includes(picked))) picked = null;
  refresh();
}
function commit(next, uid = null) {
  const t0 = performance.now(), c = compile(base, next), ms = performance.now() - t0;
  const mine = uid && c.problems.find((p) => p.uid === uid);
  if (mine || c.problems.length) { say((mine || c.problems[0]).why, true); return false; }
  past.push(edits); future.length = 0;
  show(next, c.data);
  timing.compile = ms; timing.total += ms;
  refresh();
  return true;
}
function withPose(from, uid, at) {
  const next = { ...from, at: { ...from.at } };
  if (!at.dx && !at.dz && !at.turns && !next.added.some((g) => g.uid === uid)) delete next.at[uid];   // home: not an edit
  else next.at[uid] = at;
  return next;
}
// why it can't go there, or null: the outline and the drop both ask this, so they always agree. The whole edit is
// compiled (the ground must level), which is quick enough to do for each metre the pointer crosses.
function checker(from, uid, fits) {
  let key = '', why = null;
  return (at) => {
    const k = `${at.dx},${at.dz},${at.turns}`;
    if (k === key) return why;
    key = k;
    return (why = fits(uid, at) || compile(base, withPose(from, uid, at)).problems[0]?.why || null);
  };
}
function put(uid, at, from = edits) {
  const why = (from === edits ? may : placer(base, from, map))(uid, at);
  if (why) { say(`Can’t stand there: ${why}`, true); return false; }
  return commit(withPose(from, uid, at), uid);
}
const atOf = (uid) => edits.at[uid] || { dx: 0, dz: 0, turns: 0 };
function remove() {
  if (!picked) return;
  const uid = picked, at = { ...edits.at };
  delete at[uid];
  const mine = edits.added.some((g) => g.uid === uid);
  commit({ at, added: edits.added.filter((g) => g.uid !== uid), gone: mine ? edits.gone : [...edits.gone, uid] });
}
function turn() {
  if (placing) { placing.turns = (placing.turns + 1) % 4; return aimPlacing(); }
  if (picked) { const a = atOf(picked); put(picked, { ...a, turns: (a.turns + 1) % 4 }, edits); }
}
function undo() { if (past.length) { future.push(edits); show(past.pop()); } }
function redo() { if (future.length) { past.push(edits); show(future.pop()); } }

// ---------------- panel ----------------
const kinds = new Map();
for (const [kind, c] of Object.entries(CATALOGUE)) kinds.set(kind, el('button', { textContent: c.name, onclick: () => startPlacing(kind) }, shelf));
const turnBtn = el('button', { textContent: 'Turn', onclick: turn }, tools), delBtn = el('button', { textContent: 'Delete', onclick: remove }, tools);
const undoBtn = el('button', { textContent: 'Undo', onclick: undo }, tools), redoBtn = el('button', { textContent: 'Redo', onclick: redo }, tools);
function refresh() {
  title.textContent = String(map?.name ?? '').toUpperCase();
  for (const [kind, b] of kinds) b.classList.toggle('on', placing?.made.kind === kind);
  turnBtn.disabled = !picked && !placing; delBtn.disabled = !picked; undoBtn.disabled = !past.length; redoBtn.disabled = !future.length;
  const b = picked && map.buildings.find((q) => q.owner === picked);
  info.textContent = `${b ? `${picked} · ${b.x1 - b.x0} x ${b.z1 - b.z0} m · ${b.storeys} fl` : 'nothing selected'}\n${timing.total ? `rebuilt in ${timing.total.toFixed(0)} ms` : ''}`;
}

// ---------------- camera, rays ----------------
const cam = { pos: [0, 0, 0], yaw: 0, pitch: -0.5, fov: 1.2 };
const render = renderer.render.bind(renderer);
renderer.render = (f) => { cam.fov = f.cam.fov; render(f); drawLines(); };
const forward = () => [-Math.sin(cam.yaw) * Math.cos(cam.pitch), Math.sin(cam.pitch), -Math.cos(cam.yaw) * Math.cos(cam.pitch)];
function ray(cx, cy) {
  const c = renderer.canvas, k = Math.tan(cam.fov / 2), nx = (cx / c.clientWidth * 2 - 1) * k * (c.clientWidth / c.clientHeight), ny = (1 - cy / c.clientHeight * 2) * k;
  const f = forward(), r = [Math.cos(cam.yaw), 0, -Math.sin(cam.yaw)];
  const u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
  const d = [0, 1, 2].map((i) => f[i] + r[i] * nx + u[i] * ny), l = Math.hypot(...d);
  return d.map((v) => v / l);
}
function pickAt(cx, cy) {
  const [dx, dy, dz] = ray(cx, cy), hit = map.raycast(...cam.pos, dx, dy, dz, 600, true);
  if (!hit.kind) return null;
  return { uid: hit.box?.owner ?? null, at: [cam.pos[0] + dx * hit.t, cam.pos[1] + dy * hit.t, cam.pos[2] + dz * hit.t] };
}
function groundAt(cx, cy) {   // the ground under the pointer, through whatever stands on it
  const [dx, dy, dz] = ray(cx, cy);
  for (let t = 1; t < 600; t += 0.5) {
    const x = cam.pos[0] + dx * t, z = cam.pos[2] + dz * t;
    if (cam.pos[1] + dy * t <= map.heightAt(x, z)) return [x, z];
  }
  return null;
}
function onPlane(cx, cy, y) {
  const [dx, dy, dz] = ray(cx, cy), t = (y - cam.pos[1]) / dy;
  return t > 0 && t < 600 ? [cam.pos[0] + dx * t, cam.pos[2] + dz * t] : null;
}
function frame(uid, back = 26) {
  const o = objs.get(uid);
  if (!o) return;
  const [x0, z0, x1, z1] = rect(o.bounds, poseOf(o, edits.at[uid])), x = (x0 + x1) / 2, z = (z0 + z1) / 2;
  const target = [x, map.heightAt(x, z) + 3, z], yaw0 = cam.yaw;
  // from this side if it's in the open, else round it and then from higher up
  for (const pitch of [-0.5, -0.8, -1.15, -1.45]) for (const turned of [0, 0.8, -0.8, 1.6, -1.6, 2.4, -2.4, Math.PI]) {
    cam.yaw = yaw0 + turned; cam.pitch = pitch;
    const f = forward();
    cam.pos = target.map((v, i) => v - f[i] * back);
    if (cam.pos[1] < map.heightAt(cam.pos[0], cam.pos[2]) + 1.2) continue;
    // buried in something (a radome's box, a tree), or something between it and the house
    const e = cam.pos;
    if (map.queryBoxes(e[0] - 1, e[1] - 1, e[2] - 1, e[0] + 1, e[1] + 1, e[2] + 1, []).length) continue;
    const hit = map.raycast(...e, ...f, back);
    if (!hit.kind || hit.box?.owner === uid) return;
  }
}
function lookAt(from, to) {
  cam.pos = from.slice();
  const dx = to[0] - from[0], dy = to[1] - from[1], dz = to[2] - from[2];
  cam.yaw = Math.atan2(-dx, -dz); cam.pitch = Math.atan2(dy, Math.hypot(dx, dz));
}

// ---------------- outlines ----------------
function outline(o, at) {
  const T = poseOf(o, at), r = rect(o.bounds, T);
  let y = map.heightAt((r[0] + r[2]) / 2, (r[1] + r[3]) / 2);
  const here = map.buildings.find((b) => b.owner === o.uid);
  if (here && at === edits.at[o.uid]) y = here.y0;
  const c = [[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]].flatMap(([x, z]) => [y, y + o.height].map((h) => renderer.project(x, h, z, {})));
  let d = '';
  const seg = (a, b) => { if (a && b) d += `M${a.x.toFixed(1)} ${a.y.toFixed(1)}L${b.x.toFixed(1)} ${b.y.toFixed(1)}`; };
  for (let i = 0; i < 4; i++) { seg(c[i * 2], c[i * 2 + 1]); seg(c[i * 2], c[(i * 2 + 2) % 8]); seg(c[i * 2 + 1], c[(i * 2 + 3) % 8]); }
  return d;
}
function drawLines() {
  if (!map) return;
  let d = '', bad = false;
  if (placing?.at) { d = outline(placing.o, placing.at); bad = !!placing.why; }
  else if (drag?.moved) { d = outline(objs.get(drag.uid), drag.at); bad = !!drag.why; }
  else if (picked && objs.has(picked)) d = outline(objs.get(picked), edits.at[picked]);
  pickLine.setAttribute('d', d); pickLine.setAttribute('class', bad ? 'bad' : 'pick');
  hoverLine.setAttribute('d', hover && hover !== picked && !drag && !placing && objs.has(hover) ? outline(objs.get(hover), edits.at[hover]) : '');
}

// ---------------- pointer and keys ----------------
function startPlacing(kind) {
  const seed = (++serial * 2654435761) >>> 0, made = buildHouse(kind, seed, base.biome, `n${serial}`);
  placing = { made, o: objects({ buildings: made.buildings, boxes: made.boxes }).get(made.uid), turns: 0, p: null, at: null, why: null };
  placing.next = { ...edits, added: [...edits.added, made] };
  placing.check = checker(placing.next, made.uid, placer(base, placing.next, map));
  picked = null;
  refresh();
}
function aimPlacing() {
  const P = placing;
  if (!P.p) return;
  P.at = { dx: Math.round(P.p[0] - P.o.px), dz: Math.round(P.p[1] - P.o.pz), turns: P.turns };
  P.why = P.check(P.at);
  say(P.why ? `Can’t stand there: ${P.why}` : '', true);
}
function cancel() { placing = null; drag = null; refresh(); }

let look = null;
view.addEventListener('contextmenu', (e) => e.preventDefault());
view.addEventListener('pointerdown', (e) => {
  try { view.setPointerCapture(e.pointerId); } catch { /* a synthetic pointer */ }
  if (e.button === 2) { look = [e.clientX, e.clientY]; return; }
  if (e.button !== 0) return;
  if (placing) {
    placing.p = groundAt(e.clientX, e.clientY); aimPlacing();
    if (!placing.at) return;
    const { made, at, next } = placing;
    if (put(made.uid, at, next)) { placing = null; picked = made.uid; refresh(); }
    return;
  }
  const hit = pickAt(e.clientX, e.clientY);
  picked = hit?.uid ?? null;
  if (picked) drag = { uid: picked, x: e.clientX, y: e.clientY, plane: hit.at[1], grab: [hit.at[0], hit.at[2]], from: atOf(picked), at: atOf(picked), moved: false, check: checker(edits, picked, may) };
  refresh();
});
view.addEventListener('pointermove', (e) => {
  if (look) {
    cam.yaw -= (e.clientX - look[0]) * 0.004; cam.pitch = Math.max(-1.5, Math.min(1.5, cam.pitch - (e.clientY - look[1]) * 0.004));
    look = [e.clientX, e.clientY];
  } else if (placing) {
    placing.p = groundAt(e.clientX, e.clientY); aimPlacing();
  } else if (drag) {
    if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 4) return;
    drag.moved = true;
    const p = onPlane(e.clientX, e.clientY, drag.plane);
    if (!p) return;
    drag.at = { turns: drag.from.turns, dx: drag.from.dx + Math.round(p[0] - drag.grab[0]), dz: drag.from.dz + Math.round(p[1] - drag.grab[1]) };
    drag.why = drag.check(drag.at);
    say(drag.why ? `Can’t stand there: ${drag.why}` : '', true);
  } else hover = pickAt(e.clientX, e.clientY)?.uid ?? null;
});
view.addEventListener('pointerup', () => {
  look = null;
  if (!drag) return;
  const d = drag;
  drag = null;
  if (d.moved && (d.at.dx !== d.from.dx || d.at.dz !== d.from.dz)) put(d.uid, d.at);
});
view.addEventListener('pointercancel', () => { look = null; drag = null; });
view.addEventListener('wheel', (e) => {
  e.preventDefault();
  const d = ray(e.clientX, e.clientY);
  cam.pos = cam.pos.map((v, i) => v - d[i] * e.deltaY * 0.04);
}, { passive: false });

const held = new Set();
addEventListener('keydown', (e) => {
  e.stopImmediatePropagation();
  const mod = e.metaKey || e.ctrlKey;
  if (['Tab', 'Space', 'Backspace', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
  if (mod && e.code === 'KeyZ') { e.preventDefault(); return e.shiftKey ? redo() : undo(); }
  if (mod) return;
  held.add(e.code);
  if (e.repeat) return;
  if (e.code === 'KeyR') turn();
  else if (e.code === 'KeyF' && picked) frame(picked);
  else if (e.code === 'Delete' || e.code === 'Backspace') remove();
  else if (e.code === 'Escape') cancel();
  else if (picked && e.code.startsWith('Arrow')) {
    // along whichever world axis is nearest the screen's
    const q = Math.round(cam.yaw / (Math.PI / 2)), fx = -Math.round(Math.sin(q * Math.PI / 2)), fz = -Math.round(Math.cos(q * Math.PI / 2));
    const [mx, mz] = { ArrowUp: [fx, fz], ArrowDown: [-fx, -fz], ArrowRight: [-fz, fx], ArrowLeft: [fz, -fx] }[e.code], a = atOf(picked);
    put(picked, { ...a, dx: a.dx + mx, dz: a.dz + mz });
  }
}, true);
addEventListener('keyup', (e) => { e.stopImmediatePropagation(); held.delete(e.code); }, true);
addEventListener('blur', () => { held.clear(); look = null; });

let last = performance.now();
(function fly(now) {
  requestAnimationFrame(fly);
  const dt = Math.min(0.1, Math.max(0, (now - last) / 1000)); last = now;
  const k = (c) => (held.has(c) ? 1 : 0), v = (held.has('ShiftLeft') || held.has('ShiftRight') ? 70 : 22) * dt;
  const f = forward(), side = k('KeyD') - k('KeyA'), go = k('KeyW') - k('KeyS'), up = k('KeyE') - k('KeyQ');
  cam.pos[0] += (f[0] * go + Math.cos(cam.yaw) * side) * v; cam.pos[1] += (f[1] * go + up) * v; cam.pos[2] += (f[2] * go - Math.sin(cam.yaw) * side) * v;
  if (!map) return;
  cam.pos[1] = Math.max(cam.pos[1], map.heightAt(cam.pos[0], cam.pos[2]) + 1.2);
  BF.camOverride = { pos: cam.pos.slice(), yaw: cam.yaw, pitch: cam.pitch };
})(last);

show(NO_EDITS);
SPIKE.quality('high');
{ const f = map.flags.find((q) => q.town) || map.flags[0]; lookAt([f.x + 28, f.y + 24, f.z + 38], [f.x, f.y + 2, f.z]); }
// for scripted checks from the console
window.ED = { base, get map() { return map; }, get edits() { return edits; }, get objs() { return objs; }, get picked() { return picked; }, get placing() { return placing; }, get timing() { return timing; }, get may() { return may; },
  cam, lookAt, frame, show, put, commit, undo, redo, startPlacing, pick: (uid) => { picked = uid; refresh(); }, renderer };
