// The web commander's map: the battlefield drawn on a canvas from the map file (the colours the terminal commander
// uses, tools/commander-core.js), with flags, HQs, vehicles, soldiers and their names over it. Wheel zooms at the
// pointer, a drag pans; +z is down the screen, as in the terminal view.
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
    this.hover = null; this.selected = null; this.onPick = onPick;
    this.w = 0; this.h = 0; this.dpr = 1;
    new ResizeObserver(() => this.resize()).observe(canvas);
    this.resize();
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      if (!this.view) return;
      const r = canvas.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
      const [wx, wz] = this.toWorld(mx, my), k = Math.exp(-e.deltaY * 0.0015);
      this.view.scale = Math.max(this.minScale() * 0.6, Math.min(12, this.view.scale * k));
      this.view.cx = wx - (mx - this.w / 2) / this.view.scale; this.view.cz = wz - (my - this.h / 2) / this.view.scale;
    }, { passive: false });
    let drag = null;
    canvas.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, moved: false }; canvas.setPointerCapture(e.pointerId); });
    canvas.addEventListener('pointermove', (e) => {
      const r = canvas.getBoundingClientRect();
      this.pointer = [e.clientX - r.left, e.clientY - r.top];
      if (!drag || !this.view) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) < 4) return;
      drag.moved = true; canvas.classList.add('drag');
      this.view.cx -= dx / this.view.scale; this.view.cz -= dy / this.view.scale; drag.x = e.clientX; drag.y = e.clientY;
    });
    canvas.addEventListener('pointerup', () => {
      if (drag && !drag.moved && this.hover) this.onPick?.(this.hover);
      drag = null; canvas.classList.remove('drag');
    });
    canvas.addEventListener('pointerleave', () => { this.pointer = null; });
  }
  resize() {
    const r = this.cv.getBoundingClientRect();
    this.dpr = window.devicePixelRatio || 1; this.w = r.width; this.h = r.height;
    this.cv.width = Math.max(1, Math.round(r.width * this.dpr)); this.cv.height = Math.max(1, Math.round(r.height * this.dpr));
  }
  minScale() { return this.map ? Math.min(this.w, this.h) / this.map.size : 1; }
  fit() { if (this.map) this.view = { cx: 0, cz: 0, scale: this.minScale() * 0.97 }; }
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
    // names: humans always, bots where they don't crowd
    if (this.names) {
      g.textAlign = 'left';
      const taken = [];
      for (const bots of [false, true]) for (const p of st.players.values()) {
        const rp = st.roster.get(p.id); if (!rp || !p.alive || p.veh >= 0 || !!rp.bot !== bots) continue;
        const [x, y] = this.toScreen(p.x, p.z), box = [x + 7, y - 6, x + 7 + rp.name.length * 6.6, y + 6];
        if (bots && taken.some((b) => b[0] < box[2] && b[2] > box[0] && b[1] < box[3] && b[3] > box[1])) continue;
        taken.push(box);
        label(rp.name, x + 7, y, bots ? '#b4b8ac' : '#f0f0e6', bots ? 10 : 11, !bots);
      }
      g.textAlign = 'center';
    }
    // what the pointer is over
    this.hover = null;
    if (this.pointer) {
      let best = null, bd = Infinity;
      for (const hit of hits) { const dd = Math.hypot(hit.x - this.pointer[0], hit.y - this.pointer[1]); if (dd < hit.r && dd < bd) { best = hit; bd = dd; } }
      this.hover = best;
    }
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
