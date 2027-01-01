// The trenches' earth and the shell holes' water (trenchmesh.js) on the GPU, drawn by a program of their own (MUD_FS: a scan of mud laid
// on from the sides, paler where it has dried on the spoil, dark and wet in the trench). What's solid is never not drawn: until all of
// it is here the solid columns are drawn as plain boxes.
// Files: /models/mud/mud_a.webp (colour) and mud_n.webp (normal x, y and height), _s the small ones; cut down from the HD pack's
// mud_forest (public/textures/hd/CREDITS.md).
import { mat4 } from '/fieldkit/core/math.js';
import { STRIDE } from './trenchmesh.js';
import { bagsOf } from './trenchwork.js';

export const BAGS_TO = 40;   // m past a trench's own reach its sandbags are bags to
export const MUD_PROGRAMS = ['mud', 'mudD'];
export async function loadMud(small = false) {
  const pic = async (k) => { const r = await fetch(`/models/mud/mud_${k}${small ? '_s' : ''}.webp`); if (!r.ok) throw new Error(`mud_${k}: ${r.status}`); return createImageBitmap(await r.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }); };
  const [a, n] = await Promise.all([pic('a'), pic('n')]);
  return { a, n };
}
export class TrenchField {
  constructor(R, map, mat, stride, bagMat) {
    this.R = R; this.map = map; this.list = null; this.tex = null; this.on = true; this.old = null;   // (old: cragfield.js)
    const n = map.trenches.reduce((k, t) => k + t.blocks.length, 0), D = new Float32Array(n * stride), m = mat4.create(); let i = 0;
    this.boxes = R.makeBoxSet(Math.max(1, n));   // (none: shell holes alone)
    for (const t of map.trenches) for (const [u0, v0, u1, v1, y0, y1] of t.blocks) {
      const hu = u1 - u0, hv = v1 - v0, u = (u0 + u1) / 2, v = (v0 + v1) / 2;
      m.fill(0); m[0] = t.c * hu; m[2] = t.s * hu; m[5] = y1 - y0; m[8] = -t.s * hv; m[10] = t.c * hv; m[12] = t.X(u, v); m[13] = (y0 + y1) / 2; m[14] = t.Z(u, v); m[15] = 1;
      D.set(m, i * stride); D.set([0.2, 0.15, 0.1, mat], i++ * stride + 16);
    }
    R.uploadInstances(this.boxes, D, n);
    // the sandbags on the parapets, drawn near (writeTrench: slabs further off)
    this.bags = map.trenches.map((t) => {
      const l = []; bagsOf(t, (q, col) => { const a = new Float32Array(stride); a.set(q); a.set([...col, bagMat], 16); l.push(a); });
      const B = new Float32Array(l.length * stride), set = R.makeBoxSet(l.length, 1, null, R.lowPillow); l.forEach((a, k) => B.set(a, k * stride)); R.uploadInstances(set, B, l.length);
      return { set, fine: Object.assign(R.makeBoxSet(l.length, 1, set.ib, R.pillow), { count: l.length, parts: set.parts }) };   // (fine: round ones, for who's in the trench)
    });
  }
  get up() { return !!(this.list && this.tex && this.R.programs.mud); }
  takeMeshes({ lines, pools }) {
    const gl = this.R.gl, put = ({ v, idx }, x, y, z, r, water) => {
      const vao = gl.createVertexArray(), vb = gl.createBuffer(), ib = gl.createBuffer(), S = STRIDE * 4;
      gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, v, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, S, 0);
      gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.BYTE, true, S, 12);
      gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.UNSIGNED_BYTE, true, S, 16);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW); gl.bindVertexArray(null);
      vao.layout = 'crag';   // (fieldkit/gfx/rehearse.js: the outcrops' own)
      return { vao, vb, ib, n: idx.length, type: idx instanceof Uint32Array ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT, x, y, z, r, water };
    };
    this.list = this.map.trenches.map((t, k) => put(lines[k], t.x, t.ground(0, 0), t.z, t.r + 1.5, false));
    this.list.push(put(pools, 0, 0, 0, 1e4, true));
    this.R.shadowStaticDirty = true;
  }
  takePictures({ a, n }) {
    const gl = this.R.gl, make = (img, srgb) => {
      const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texStorage2D(gl.TEXTURE_2D, Math.floor(Math.log2(img.width)) + 1, srgb ? gl.SRGB8_ALPHA8 : gl.RGBA8, img.width, img.height);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, img.width, img.height, gl.RGBA, gl.UNSIGNED_BYTE, img); gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      (this.R.anisoTex ||= []).push(t); this.R.setAniso(16, t); img.close?.();
      return t;
    };
    this.tex = { a: make(a, true), n: make(n, false) };
  }
  mesh(m) { const gl = this.R.gl; gl.bindVertexArray(m.vao); gl.drawElements(gl.TRIANGLES, m.n, m.type, 0); this.R.stats.draws++; this.R.stats.tris += m.n / 3; }
  draw() {
    const R = this.R, gl = R.gl, P = R.programs; if (!this.on) return;
    if (!this.up) { if (this.old) this.old.draw(); else R.drawBoxes(P.box, this.boxes); return; }
    if (this.old) { this.old.dispose(); this.old = null; R.shadowStaticDirty = true; }
    const e = R.cullPos || R.camPos; let used = false;
    for (const q of this.list) {
      if (!q.water && Math.hypot(q.x - e[0], q.z - e[2]) > q.r + 4 && !R.sphereVisible(q.x, q.y, q.z, q.r)) continue;
      if (!used) {
        used = true; const p = P.mud.use(); R.setCommon(p, R.viewProj); p.i('uRockA', 7).i('uRockN', 8).v2('uMask', 0, 0).v3('uSandCol', R.biomePal().ground.slice(15, 18));
        gl.activeTexture(gl.TEXTURE7); gl.bindTexture(gl.TEXTURE_2D, this.tex.a); gl.activeTexture(gl.TEXTURE8); gl.bindTexture(gl.TEXTURE_2D, this.tex.n); gl.activeTexture(gl.TEXTURE0);
      }
      this.mesh(q);
    }
    if (used) P.box.use();
    this.map.trenches.forEach((t, k) => { if (Math.hypot(t.x - e[0], t.z - e[2]) < t.r + BAGS_TO && R.sphereVisible(t.x, t.ground(0, 0), t.z, t.r + 2)) R.drawBoxes(P.box, Math.hypot(t.x - e[0], t.z - e[2]) < t.r + 4 ? this.bags[k].fine : this.bags[k].set); });
  }
  cast(viewProj) {
    const R = this.R, P = R.programs; if (!this.on) return;
    if (!this.up) { if (this.old) this.old.cast(viewProj); else R.drawBoxes(P.boxD, this.boxes); return; }
    P.mudD.use().m4('uViewProj', viewProj);
    for (const q of this.list) if (!q.water && R.castsNow(q.x, q.y, q.z, q.r)) this.mesh(q);
    P.boxD.use().m4('uViewProj', viewProj);
    this.map.trenches.forEach((t, k) => { if (R.castsNow(t.x, t.ground(0, 0), t.z, t.r)) R.drawBoxes(P.boxD, this.bags[k].set); });
  }
  dispose() {
    const gl = this.R.gl; this.old?.dispose(); this.old = null;
    for (const m of this.list || []) { gl.deleteVertexArray(m.vao); gl.deleteBuffer(m.vb); gl.deleteBuffer(m.ib); }
    if (this.tex) for (const t of [this.tex.a, this.tex.n]) { this.R.anisoTex = this.R.anisoTex.filter((q) => q !== t); gl.deleteTexture(t); }
    this.list = this.tex = null;
  }
}
