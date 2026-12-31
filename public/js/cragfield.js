// The outcrops (shared/outcrops.js) on the GPU: each one's rock and scree as crags.js made them, drawn by a program of their own
// (CRAG_FS: a scan of a rock face laid on from the sides, grey, with moss, stains and earth by where it lies). They're solid, so
// they are never not drawn: until the meshes, the pictures and the program are here their blocks are drawn as plain boxes of rock.
// Files: /models/rock/rock_a.webp (colour) and rock_n.webp (normal x, y and height), _s the small ones; both cut down from the HD
// pack's rock_face_03 (public/textures/hd/CREDITS.md).
import { mat4 } from '/fieldkit/core/math.js';
import { LEVELS, STRIDE } from './crags.js';

export const CRAG_PROGRAMS = ['crag', 'cragD'];
const COARSE = [11, 8.5];      // px: a level gives way to the next where that one's points lie closer than this on screen
const SCREE = 62, KEEP = 1.12;   // m the scree is drawn to; a level is kept a little past where it was picked (no flicker between two)
const ROCK = [0.5, 0.48, 0.43];

export async function loadRock(small = false) {
  const pic = async (k) => { const r = await fetch(`/models/rock/rock_${k}${small ? '_s' : ''}.webp`); if (!r.ok) throw new Error(`rock_${k}: ${r.status}`); return createImageBitmap(await r.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }); };
  const [a, n] = await Promise.all([pic('a'), pic('n')]);
  return { a, n };
}

export class CragField {
  // R: the renderer; map: a map with outcrops; mat: MAT.ROCK
  constructor(R, map, mat, stride) {
    this.R = R; this.map = map; this.list = null; this.tex = null; this.on = true; this.old = null;   // (old: the field before it, of the same map: drawn till this one's rock is made - the level editor has a new map at every step)
    const n = map.outcrops.reduce((k, o) => k + o.blocks.length, 0), D = new Float32Array(n * stride), m = mat4.create(); let i = 0;
    this.boxes = R.makeBoxSet(n);
    for (const o of map.outcrops) for (const b of o.blocks) {
      m.fill(0); m[0] = b.c * b.hx * 2; m[2] = b.s * b.hx * 2; m[5] = b.y1 - b.y0; m[8] = -b.s * b.hz * 2; m[10] = b.c * b.hz * 2; m[12] = b.x; m[13] = (b.y0 + b.y1) / 2; m[14] = b.z; m[15] = 1;
      D.set(m, i * stride); D.set([...ROCK, mat], i++ * stride + 16);
    }
    R.uploadInstances(this.boxes, D, n);
  }
  // everything here: its rock itself from now on
  get up() { return !!(this.list && this.tex && this.R.programs.crag); }
  // meshes: cragsOf's, one for each outcrop
  takeMeshes(meshes) {
    const gl = this.R.gl, put = ({ v, idx }) => {
      const vao = gl.createVertexArray(), vb = gl.createBuffer(), ib = gl.createBuffer(), S = STRIDE * 4;
      gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, v, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, S, 0);
      gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.BYTE, true, S, 12);
      gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.UNSIGNED_BYTE, true, S, 16);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW); gl.bindVertexArray(null);
      vao.layout = 'crag';   // (fieldkit/gfx/rehearse.js: a vertex layout of its own)
      return { vao, vb, ib, n: idx.length, type: idx instanceof Uint32Array ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT, size: idx.BYTES_PER_ELEMENT };
    };
    this.list = this.map.outcrops.map((o, k) => {
      const top = Math.max(...o.blocks.map((b) => b.y1)), low = Math.min(...o.blocks.map((b) => b.y0 + 1.5)), y = (top + low) / 2;
      return { x: o.x, y, z: o.z, r: Math.hypot(o.r, (top - low) / 2), levels: meshes[k].levels.map(put), scree: { ...put(meshes[k].scree), stones: meshes[k].scree.stones }, at: -1 };
    });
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
  // the level an outcrop is drawn at: by how close together the next one's points would be on screen
  level(q, d, pk) {
    let l = 0;
    for (let i = 1; i < LEVELS.length; i++) if (LEVELS[i].cell * pk / d < COARSE[i - 1] * (q.at >= i ? KEEP : 1)) l = i;
    return q.at = l;
  }
  draw() {
    const R = this.R, gl = R.gl, P = R.programs;
    if (!this.on) return;
    if (!this.up) { if (this.old) this.old.draw(); else R.drawBoxes(P.box, this.boxes); return; }
    if (this.old) { this.old.dispose(); this.old = null; R.shadowStaticDirty = true; }
    const e = R.cullPos || R.camPos, pk = R.h / (2 * Math.tan((R.cam?.fov || 1.2) / 2)) * (R.qualityName === 'low' ? 0.8 : 1); let used = false;
    for (const q of this.list) {
      const d = Math.hypot(q.x - e[0], q.y - e[1], q.z - e[2]);
      if (d > q.r + 4 && !R.sphereVisible(q.x, q.y, q.z, q.r)) continue;
      if (!used) {
        used = true; const p = P.crag.use(); R.setCommon(p, R.viewProj); p.i('uRockA', 7).i('uRockN', 8).v2('uMask', 0, 0);
        gl.activeTexture(gl.TEXTURE7); gl.bindTexture(gl.TEXTURE_2D, this.tex.a); gl.activeTexture(gl.TEXTURE8); gl.bindTexture(gl.TEXTURE_2D, this.tex.n); gl.activeTexture(gl.TEXTURE0);
      }
      const near = Math.max(2, d - q.r * 0.7);
      this.mesh(q.levels[this.level(q, near, pk)]);
      if (near < SCREE * Math.min(1, pk / 500)) this.mesh(q.scree);
    }
    if (used) P.box.use();
  }
  mesh(m) { const gl = this.R.gl; gl.bindVertexArray(m.vao); gl.drawElements(gl.TRIANGLES, m.n, m.type, 0); this.R.stats.draws++; this.R.stats.tris += m.n / 3; }
  // into the kept shadow map (boxD in use, the light's view set): the middle level, which lies within a few cm of the nearest one
  cast(viewProj) {
    const R = this.R, P = R.programs;
    if (!this.on) return;
    if (!this.up) { if (this.old) this.old.cast(viewProj); else R.drawBoxes(P.boxD, this.boxes); return; }
    P.cragD.use().m4('uViewProj', viewProj);
    for (const q of this.list) if (R.castsNow(q.x, q.y, q.z, q.r)) this.mesh(q.levels[1]);
    P.boxD.use();
  }
  // a crater: the stones that lay there are gone
  crater(x, z, r) {
    const gl = this.R.gl;
    for (const q of this.list || []) {
      if (Math.hypot(q.x - x, q.z - z) > q.r + 8 + r) continue;
      const S = q.scree.stones;
      for (let i = 0; i < S.length; i += 4) {
        if (!S[i + 3] || Math.hypot(S[i] - x, S[i + 1] - z) > r + 0.4) continue;
        gl.bindVertexArray(null); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, q.scree.ib); gl.bufferSubData(gl.ELEMENT_ARRAY_BUFFER, S[i + 2] * q.scree.size, new Uint8Array(S[i + 3] * q.scree.size)); S[i + 3] = 0;
      }
    }
  }
  dispose() {
    const gl = this.R.gl; this.old?.dispose(); this.old = null;
    for (const q of this.list || []) for (const m of [...q.levels, q.scree]) { gl.deleteVertexArray(m.vao); gl.deleteBuffer(m.vb); gl.deleteBuffer(m.ib); }
    if (this.tex) for (const t of [this.tex.a, this.tex.n]) { this.R.anisoTex = this.R.anisoTex.filter((q) => q !== t); gl.deleteTexture(t); }
    this.list = this.tex = null;
  }
}
