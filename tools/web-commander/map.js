// The web commander's map: the battlefield drawn on a canvas from the map file (the colours the terminal commander
// uses, tools/commander-core.js), with flags, HQs, vehicles, soldiers and their names over it. Wheel zooms at the
// pointer, a drag pans, two fingers pinch; +z is down the screen, as in the terminal view.
import { buildBackground, VEHICLE_LETTERS, VEHICLE_NAMES } from './core.js';
import { CLASS_NAMES, FLAG, TEAM_NAMES } from '../shared/constants.js';

export const TEAM = ['#5aa0ff', '#ff8a3d'];
const TEAM_DIM = ['#36557e', '#7e5236'];
const NEUTRAL = '#e1e1d7';

export class MapView {
  constructor(canvas, { onPick } = {}) {
    this.cv = canvas; this.ctx = canvas.getContext('2d');
    this.view = null;   // { cx, cz, scale: pixels per metre }
    this.bg = null; this.bgKey = '';
    this.names = true; this.trees = true;
    this.hover = null; this.selected = null; this.selectedVeh = null; this.onPick = onPick; this.hits = [];
    this.w = 0; this.h = 0; this.dpr = 1;
    new ResizeObserver(() => this.resize()).observe(canvas);
    this.resize();
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      if (!this.view) return;
      const r = canvas.getBoundingClientRect();
      this.zoomAt(e.clientX - r.left, e.clientY - r.top, Math.exp(-e.deltaY * 0.0015));
    }, { passive: false });
    // one pointer drags (a mouse, or a finger), two pinch; a press that didn't move picks what's under it
    const pts = new Map();   // pointerId -> [x, y] in the canvas
    let drag = null, pinch = null;
    const at = (e) => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    const spread = () => { const [a, b] = [...pts.values()]; return { d: Math.hypot(a[0] - b[0], a[1] - b[1]), m: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] }; };
    canvas.addEventListener('pointerdown', (e) => {
      canvas.setPointerCapture(e.pointerId);
      const p = at(e); pts.set(e.pointerId, p);
      this.pointerType = e.pointerType; this.pointer = e.pointerType === 'mouse' ? p : null;
      if (pts.size === 1) drag = { p, moved: false };
      else if (pts.size === 2) { pinch = spread(); if (drag) drag.moved = true; }   // (a pinch is never a tap)
    });
    canvas.addEventListener('pointermove', (e) => {
      const p = at(e);
      this.pointerType = e.pointerType;
      if (e.pointerType === 'mouse') this.pointer = p;
      if (!pts.has(e.pointerId) || !this.view) return;
      pts.set(e.pointerId, p);
      if (pinch && pts.size >= 2) {
        const now = spread();
        if (pinch.d > 0) this.zoomAt(now.m[0], now.m[1], now.d / pinch.d);
        this.view.cx -= (now.m[0] - pinch.m[0]) / this.view.scale; this.view.cz -= (now.m[1] - pinch.m[1]) / this.view.scale;
        pinch = now; return;
      }
      if (!drag) return;
      const dx = p[0] - drag.p[0], dy = p[1] - drag.p[1];
      if (!drag.moved && Math.hypot(dx, dy) < (e.pointerType === 'mouse' ? 4 : 8)) return;
      drag.moved = true; canvas.classList.add('drag'); this.fitted = false;
      this.view.cx -= dx / this.view.scale; this.view.cz -= dy / this.view.scale; drag.p = p;
    });
    const up = (e) => {
      if (!pts.has(e.pointerId)) return;
      pts.delete(e.pointerId);
      if (pts.size < 2) pinch = null;
      if (pts.size === 1) { drag = { p: [...pts.values()][0], moved: true }; return; }   // (the finger left after a pinch pans on, never taps)
      if (e.type === 'pointerup' && drag && !drag.moved && this.view) {
        const [x, y] = at(e);
        this.onPick?.(this.hitAt(x, y, e.pointerType === 'mouse' ? 0 : 14));
      }
      drag = null; canvas.classList.remove('drag');
    };
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    canvas.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse' || !pts.size) this.pointer = null; });
  }
  zoomAt(mx, my, k) {
    this.fitted = false;
    const [wx, wz] = this.toWorld(mx, my);
    this.view.scale = Math.max(this.minScale() * 0.6, Math.min(12, this.view.scale * k));
    this.view.cx = wx - (mx - this.w / 2) / this.view.scale; this.view.cz = wz - (my - this.h / 2) / this.view.scale;
  }
  // the map at (x, z), zoomed in to at least `scale` pixels a metre
  centerOn(x, z, scale = 2) { if (!this.view) return; this.fitted = false; this.view.cx = x; this.view.cz = z; this.view.scale = Math.max(this.view.scale, Math.min(12, scale)); }
  // what was drawn at a point of the canvas (`slop` more pixels of reach, for a finger), nearest first
  hitAt(px, py, slop = 0) {
    let best = null, bd = Infinity;
    for (const hit of this.hits || []) { const dd = Math.hypot(hit.x - px, hit.y - py); if (dd < hit.r + slop && dd < bd) { best = hit; bd = dd; } }
    return best;
  }
  resize() {
    const r = this.cv.getBoundingClientRect();
    this.dpr = window.devicePixelRatio || 1; this.w = r.width; this.h = r.height;
    this.cv.width = Math.max(1, Math.round(r.width * this.dpr)); this.cv.height = Math.max(1, Math.round(r.height * this.dpr));
    if (this.fitted && r.width > 0 && r.height > 0) this.fit();   // (still as fitted: fitted again to the new size)
  }
  minScale() { return this.map ? Math.min(this.w, this.h) / this.map.size : 1; }
  fit() { if (this.map) { this.view = { cx: 0, cz: 0, scale: this.minScale() * 0.97 }; this.fitted = true; } }
  toScreen(x, z) { return [this.w / 2 + (x - this.view.cx) * this.view.scale, this.h / 2 + (z - this.view.cz) * this.view.scale]; }
  toWorld(sx, sy) { return [this.view.cx + (sx - this.w / 2) / this.view.scale, this.view.cz + (sy - this.h / 2) / this.view.scale]; }

  // the map's picture, made again for a new map or the trees switched
  background(map, hash = '') {
    const N = map.size > 450 ? 900 : 640, key = `${hash}:${N}:${this.trees}`;
    if (this.bgKey === key && this.map === map) return;
    if (this.map?.size !== map.size || !this.view) { this.map = map; this.fit(); }
    this.map = map; this.bgKey = key;
    const px = buildBackground(map, N, this.trees), img = new ImageData(N, N);
    for (let i = 0; i < N * N; i++) { const c = px[i]; img.data[i * 4] = c[0]; img.data[i * 4 + 1] = c[1]; img.data[i * 4 + 2] = c[2]; img.data[i * 4 + 3] = 255; }
    const off = document.createElement('canvas'); off.width = N; off.height = N;
    off.getContext('2d').putImageData(img, 0, 0);
    this.bg = off;
  }

  draw(st) {
    const g = this.ctx, d = this.dpr;
    g.setTransform(d, 0, 0, d, 0, 0);
    g.fillStyle = '#0b0c0a'; g.fillRect(0, 0, this.w, this.h);
    if (!st.map) { this.hover = null; return; }
    this.background(st.map, st.mapFile?.hash);
    const map = st.map, half = map.size / 2, s = this.view.scale;
    const [x0, y0] = this.toScreen(-half, -half);
    g.imageSmoothingEnabled = s * map.size / this.bg.width < 2.5;
    g.drawImage(this.bg, x0, y0, map.size * s, map.size * s);
    // the combat area's line
    if (map.playBound) {
      const [a, b] = this.toScreen(-map.playBound, -map.playBound);
      g.setLineDash([6, 5]); g.strokeStyle = '#e6463caa'; g.lineWidth = 1.5; g.strokeRect(a, b, map.playBound * 2 * s, map.playBound * 2 * s); g.setLineDash([]);
    }
    const label = (text, x, y, col, size = 11, bold = false) => { g.font = `${bold ? 'bold ' : ''}${size}px ui-monospace, Menlo, monospace`; g.lineWidth = 3; g.strokeStyle = '#000a'; g.strokeText(text, x, y); g.fillStyle = col; g.fillText(text, x, y); };
    g.textAlign = 'center'; g.textBaseline = 'middle';
    // HQs
    for (const [i, h] of (map.hqs || []).entries()) {   // (indexed by team)
      const [x, y] = this.toScreen(h.x, h.z);
      g.fillStyle = '#0008'; g.strokeStyle = TEAM[i] ?? NEUTRAL; g.lineWidth = 2;
      g.beginPath(); g.rect(x - 13, y - 9, 26, 18); g.fill(); g.stroke();
      label('HQ', x, y + 1, TEAM[i] ?? NEUTRAL, 10, true);
    }
    // flags: owner's colour, the capture's progress as an arc
    map.flags.forEach((f, i) => {
      const fs = st.flags[i] || { owner: -1, cap: 0 }, [x, y] = this.toScreen(f.x, f.z), col = fs.owner < 0 ? NEUTRAL : TEAM[fs.owner];
      const r = Math.max(9, FLAG.radius * s);
      g.fillStyle = (fs.owner < 0 ? '#e1e1d7' : TEAM[fs.owner]) + '22'; g.strokeStyle = col + '88'; g.lineWidth = 1;
      g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); g.stroke();
      if (Math.abs(fs.cap) > 0.02 && Math.abs(fs.cap) < 0.98) {
        g.strokeStyle = fs.cap > 0 ? TEAM[0] : TEAM[1]; g.lineWidth = 3;
        g.beginPath(); g.arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.abs(fs.cap)); g.stroke();
      }
      if (fs.contested) { g.strokeStyle = '#e8c45a'; g.lineWidth = 1.5; g.setLineDash([3, 3]); g.beginPath(); g.arc(x, y, r + 4, 0, Math.PI * 2); g.stroke(); g.setLineDash([]); }
      label(f.name || 'ABCDEFG'[i], x, y, col, 14, true);
      if (f.title && s > 0.9) label(f.title, x, y + r + 10, '#cdd0c6', 10);
    });
    // projectiles
    g.fillStyle = '#e8c45a';
    for (const p of st.projs) { const [x, y] = this.toScreen(p.x, p.z); g.fillRect(x - 1.5, y - 1.5, 3, 3); }
    const hits = [];
    // vehicles
    for (const v of st.vehicles) {
      const [x, y] = this.toScreen(v.x, v.z);
      if (!v.alive) { label('×', x, y, '#8c3c32', 13, true); continue; }
      const col = v.burning ? '#e6463c' : v.occ ? TEAM[v.team] : TEAM_DIM[v.team];
      const fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw);
      g.strokeStyle = col; g.lineWidth = 2; g.beginPath(); g.moveTo(x + fx * 9, y + fz * 9); g.lineTo(x + fx * 15, y + fz * 15); g.stroke();
      g.fillStyle = '#000b'; g.beginPath(); g.rect(x - 8, y - 8, 16, 16); g.fill(); g.lineWidth = 1.5; g.stroke();
      label(VEHICLE_LETTERS[v.type] || '?', x, y + 1, col, 11, true);
      if (this.selectedVeh === v.id) { g.strokeStyle = '#e8c45a'; g.lineWidth = 2; g.beginPath(); g.rect(x - 12, y - 12, 24, 24); g.stroke(); }
      hits.push({ kind: 'vehicle', v, x, y, r: 10 });
    }
    // soldiers on foot
    for (const p of st.players.values()) {
      if (!p.alive || p.veh >= 0) continue;
      const [x, y] = this.toScreen(p.x, p.z), col = TEAM[p.team], fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw);
      if (p.firing) { g.fillStyle = col + '55'; g.beginPath(); g.arc(x, y, 7, 0, Math.PI * 2); g.fill(); }
      g.strokeStyle = col; g.lineWidth = 1.5; g.beginPath(); g.moveTo(x, y); g.lineTo(x + fx * 8, y + fz * 8); g.stroke();
      g.fillStyle = col; g.strokeStyle = '#000'; g.lineWidth = 1;
      g.beginPath(); g.arc(x, y, 3.6, 0, Math.PI * 2); g.fill(); g.stroke();
      if (this.selected === p.id) { g.strokeStyle = '#e8c45a'; g.lineWidth = 2; g.beginPath(); g.arc(x, y, 8, 0, Math.PI * 2); g.stroke(); }
      hits.push({ kind: 'player', p, x, y, r: 7 });
    }
    // names: humans always, bots where they don't crowd; a vehicle's crew beside it (its humans, then +N more)
    if (this.names) {
      g.textAlign = 'left';
      const tags = [], crews = new Map();   // { x, y, text, bot }; vehicle id -> [roster entries]
      for (const p of st.players.values()) {
        const rp = st.roster.get(p.id); if (!rp || !p.alive) continue;
        if (p.veh >= 0) { if (!crews.has(p.veh)) crews.set(p.veh, []); crews.get(p.veh).push(rp); continue; }
        const [x, y] = this.toScreen(p.x, p.z);
        tags.push({ x: x + 7, y, text: rp.name, bot: !!rp.bot });
      }
      for (const hit of hits) {
        const crew = hit.kind === 'vehicle' && crews.get(hit.v.id); if (!crew) continue;
        const humans = crew.filter((rp) => !rp.bot).map((rp) => rp.name), shown = humans.length ? humans : [crew[0].name], more = crew.length - shown.length;
        tags.push({ x: hit.x + 12, y: hit.y, text: shown.join(', ') + (more ? ` +${more}` : ''), bot: !humans.length });
      }
      const taken = [];
      for (const bots of [false, true]) for (const t of tags) {
        if (t.bot !== bots) continue;
        const box = [t.x, t.y - 6, t.x + t.text.length * 6.6, t.y + 6];
        if (bots && taken.some((b) => b[0] < box[2] && b[2] > box[0] && b[1] < box[3] && b[3] > box[1])) continue;
        taken.push(box);
        label(t.text, t.x, t.y, bots ? '#b4b8ac' : '#f0f0e6', bots ? 10 : 11, !bots);
      }
      g.textAlign = 'center';
    }
    // what the pointer is over
    this.hits = hits;
    this.hover = this.pointer ? this.hitAt(this.pointer[0], this.pointer[1]) : null;
  }

  // the tooltip's text for what the pointer is over
  tipFor(st, hit) {
    if (hit.kind === 'player') {
      const rp = st.roster.get(hit.p.id);
      return `${rp?.name ?? '#' + hit.p.id} · ${(CLASS_NAMES[rp?.cls] || '').toLowerCase()} · ${hit.p.health} hp${rp?.bot ? ' · bot' : ''}`;
    }
    const v = hit.v, crew = [...st.players.values()].filter((p) => p.veh === v.id).map((p) => st.roster.get(p.id)?.name ?? '#' + p.id);
    return `${VEHICLE_NAMES[v.type] || 'vehicle'} · ${TEAM_NAMES[v.team ? 1 : 0]} · ${Math.round(v.hp * 100)}%${v.burning ? ' · burning' : ''}${crew.length ? ' · ' + crew.join(', ') : ' · empty'}`;
  }
}
