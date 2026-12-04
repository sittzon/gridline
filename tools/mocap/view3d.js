// The desk's 3D view: the floor, the calibrated cameras and the skeleton, drawn on a 2D canvas. Drag to turn round,
// wheel to come closer.
import { BONES } from './skeleton.js';
import { mv3, tr3, sub, cross, dot, unit, add, scale } from './linalg.js';

export class View3D {
  constructor(canvas) {
    this.cv = canvas; this.ctx = canvas.getContext('2d');
    this.yaw = 0.6; this.pitch = 0.45; this.dist = 7; this.target = [0, 0.9, 0];
    this.cams = []; this.joints = null; this.color = '#f2c14e'; this.note = '';
    let drag = null;
    canvas.addEventListener('pointerdown', (e) => { drag = [e.clientX, e.clientY]; canvas.setPointerCapture(e.pointerId); });
    canvas.addEventListener('pointermove', (e) => {
      if (!drag) return;
      this.yaw -= (e.clientX - drag[0]) * 0.008;
      this.pitch = Math.max(-0.2, Math.min(1.5, this.pitch + (e.clientY - drag[1]) * 0.006));
      drag = [e.clientX, e.clientY];
    });
    canvas.addEventListener('pointerup', () => { drag = null; });
    canvas.addEventListener('wheel', (e) => { e.preventDefault(); this.dist = Math.max(1.5, Math.min(30, this.dist * Math.exp(e.deltaY * 0.001))); }, { passive: false });
  }

  // cameras of a calibration: [{ name, color, R, t, f, w, h, cx, cy }]
  setCams(cams) {
    const key = cams.map((c) => c.id).join();
    if (key !== this.camKey) {   // a new set: stand back far enough to see all of them
      this.camKey = key;
      const r = Math.max(2, ...cams.map((c) => { const o = mv3(tr3(c.R), c.t); return Math.hypot(o[0], o[2]); }));
      this.dist = Math.min(30, r * 2.3);
    }
    this.cams = cams;
  }

  draw() {
    const cv = this.cv, b = cv.getBoundingClientRect(), dpr = devicePixelRatio || 1;
    const W = Math.round(b.width * dpr), H = Math.round(b.height * dpr);
    if (!W || !H) return;
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    const ctx = this.ctx;
    ctx.clearRect(0, 0, W, H);
    const eye = add(this.target, scale([Math.cos(this.pitch) * Math.sin(this.yaw), Math.sin(this.pitch), Math.cos(this.pitch) * Math.cos(this.yaw)], this.dist));
    const fw = unit(sub(this.target, eye)), rt = unit(cross(fw, [0, 1, 0])), up = cross(rt, fw), F = H / (2 * Math.tan(0.45));
    this.cam = { eye, rt, up, fw, F, W, H };   // (the soldier's GL layer draws from the same camera)
    const P = (p) => { const d = sub(p, eye), z = dot(d, fw); return z > 0.05 ? [W / 2 + (F * dot(d, rt)) / z, H / 2 - (F * dot(d, up)) / z] : null; };
    const line = (a, c) => { const A = P(a), B = P(c); if (A && B) { ctx.beginPath(); ctx.moveTo(A[0], A[1]); ctx.lineTo(B[0], B[1]); ctx.stroke(); } };
    // the floor: 6 x 6 m in half metres, the axes from the origin
    ctx.lineWidth = dpr; ctx.strokeStyle = '#2c322b';
    for (let k = -3; k <= 3.001; k += 0.5) { line([k, 0, -3], [k, 0, 3]); line([-3, 0, k], [3, 0, k]); }
    ctx.lineWidth = 2 * dpr;
    ctx.strokeStyle = '#c0504d'; line([0, 0, 0], [0.5, 0, 0]);
    ctx.strokeStyle = '#6fb05b'; line([0, 0, 0], [0, 0.5, 0]);
    ctx.strokeStyle = '#4d8fd6'; line([0, 0, 0], [0, 0, 0.5]);
    // the cameras: where each stands and what it sees
    ctx.font = `${11 * dpr}px system-ui`;
    for (const c of this.cams) {
      const Rt = tr3(c.R), o = scale(mv3(Rt, c.t), -1), depth = 0.35;
      const corner = (u, v) => add(o, scale(mv3(Rt, [(u - c.cx) / c.f, (v - c.cy) / c.f, 1]), depth));
      const k = [corner(0, 0), corner(c.w, 0), corner(c.w, c.h), corner(0, c.h)];
      ctx.strokeStyle = c.color || '#9aa094'; ctx.lineWidth = 1.5 * dpr;
      for (let i = 0; i < 4; i++) { line(o, k[i]); line(k[i], k[(i + 1) % 4]); }
      const L = P(o);
      if (L) { ctx.fillStyle = c.color || '#9aa094'; ctx.fillText(c.name || '', L[0] + 6 * dpr, L[1] - 6 * dpr); }
    }
    // the skeleton
    const J = this.joints;
    if (J) {
      ctx.strokeStyle = this.color; ctx.fillStyle = this.color; ctx.lineWidth = 3 * dpr;
      for (const [a, c] of BONES) if (J[a] && J[c]) line(J[a], J[c]);
      for (const p of J) { const S = p && P(p); if (S) { ctx.beginPath(); ctx.arc(S[0], S[1], 2.5 * dpr, 0, Math.PI * 2); ctx.fill(); } }
      // its shadow on the floor
      ctx.strokeStyle = 'rgba(242,193,78,0.18)'; ctx.lineWidth = 2 * dpr;
      for (const [a, c] of BONES) if (J[a] && J[c]) line([J[a][0], 0, J[a][2]], [J[c][0], 0, J[c][2]]);
    }
    if (this.note) { ctx.fillStyle = '#9aa094'; ctx.font = `${11 * dpr}px system-ui`; ctx.fillText(this.note, 10 * dpr, H - 10 * dpr); }
  }
}
