// The detailed wood (wood.js) on the GPU: its trees and plants as foliage groups of their own, beside the renderer's six, drawn by the
// trees' own shader in a WOOD variant (bark and leaves out of pictures); and the roots, stones and fallen wood on its floor, meshes on
// the `wd` sheet. Nothing of it is made or fetched on a map without such a wood, and until its files are in, or without them, the wood
// is drawn as any other. Files: /models/wood/ (foliage.json, foliage.bin, leaves.webp, bark_<name>.webp), the
// pieces in models.json's pack show-wood.
import { mat4 } from '/fieldkit/core/math.js';
import { straightPicture } from '/fieldkit/assets/picture.js';
import { PLANTS } from './wood.js';
import { openFoliage } from './woodfile.js';

const DIR = '/models/wood/', BARKS = ['beech', 'oak', 'spruce', 'birch'];
export const WOOD_PROGRAMS = ['treeW', 'treeWD', 'treeWV', 'treeWBake'];
const SHARE = { high: 1, medium: 0.6, low: 0.3 };   // of the pieces lying about, by preset (wood.js: rank)
const PIECE_PX = [170, 55, 7];   // px across: the full mesh over the first, the far one under the second, nothing under the last

// what's in the files: { kinds: name -> { near, low } (vertices, 10 floats each), leaves, bark: [{ a, n }] }
export async function loadWood(small = false) {
  const get = async (f) => { const r = await fetch(DIR + f); if (!r.ok) throw new Error(`${f}: ${r.status}`); return r; };
  const px = small ? '_s' : '', pic = async (f) => straightPicture(await (await get(f)).blob());
  const [M, bin, leaves, ...bark] = await Promise.all([get('foliage.json').then((r) => r.json()), get('foliage.bin').then((r) => r.arrayBuffer()), pic(`leaves${px}.webp`), ...BARKS.map((b) => pic(`bark_${b}${px}.webp`).catch(() => null))]);
  const kinds = openFoliage(M.kinds, bin); for (const n in kinds) if (!PLANTS[n]) delete kinds[n];
  return { kinds, leaves, cover: M.cover, bark, steep: BARKS.map((b) => M.bark?.[b] || [2, 2]) };
}

export class WoodField {
  // R: the renderer; D: loadWood's; make(geo, first): a foliage mesh of the renderer's (its buffers and vertex arrays)
  constructor(R, D, make, billboardOf) {
    this.R = R; this.plan = null; this.lists = null; this.items = null;
    const gl = R.gl;
    this.leaves = this.picture(D.leaves);
    const last = 5 + Math.round(Math.log2(2048 / D.leaves.width));   // (the last level there is of it, counted from the full size)
    this.cover = new Float32Array(D.cover.flatMap((c) => c.map((_, l) => c[Math.min(l, last, 7)])));
    this.bark = this.barks(D.bark);
    const had = D.bark.map((b, i) => (b ? i : -1)), any = Math.max(0, had.find((i) => i >= 0) ?? 0);
    // the models that are here, a foliage group each; those tall enough to be seen far off have a picture (up to six: the atlas's rows)
    this.groups = []; let row = 0;
    for (const [name, K] of Object.entries(D.kinds)) {
      const P = PLANTS[name], b = BARKS.indexOf(P.bark), card = P.low ? null : cardAround(K.near);
      if (card && row > 5) continue;
      this.groups.push({ type: P.low ? 3 : 1, name, wood: true, low: !!P.low, far: P.far || 0, ref: { h: P.h, r: P.r }, col: P.col, bark: [had[b] >= 0 ? b : any, ...D.steep[had[b] >= 0 ? b : any]], tall: K.height / P.h, row: card ? row++ : -1, card, near: K.near, list: [],
        meshes: [make(K.near), make(K.low), card ? make(billboardOf(card, row - 1)) : null] });
    }
    this.byName = new Map(this.groups.map((g) => [g.name, g]));
    this.pictures = null;
    this.matrix = mat4.create();
  }
  picture(img) {
    const gl = this.R.gl, t = gl.createTexture(), w = img.width, h = img.height;
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texStorage2D(gl.TEXTURE_2D, Math.min(6, Math.floor(Math.log2(w)) + 1), gl.RGBA8, w, h);   // (to 16 texels a tile: smaller, and its neighbours would be in it)
    this.unpack(() => gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, img));
    gl.generateMipmap(gl.TEXTURE_2D);
    this.sampler(gl.TEXTURE_2D, gl.CLAMP_TO_EDGE); (this.R.anisoTex ||= []).push(t);
    return t;
  }
  barks(list) {
    const gl = this.R.gl, first = list.find(Boolean), t = gl.createTexture(), w = first?.width || 1, h = first?.height || 1;
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, t);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, Math.floor(Math.log2(Math.max(w, h))) + 1, gl.SRGB8_ALPHA8, w, h, BARKS.length);
    this.unpack(() => list.forEach((b, i) => b && b.width === w && b.height === h && gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, i, w, h, 1, gl.RGBA, gl.UNSIGNED_BYTE, b)));
    gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
    this.sampler(gl.TEXTURE_2D_ARRAY, gl.REPEAT);
    const A = gl.getExtension('EXT_texture_filter_anisotropic'); if (A) gl.texParameteri(gl.TEXTURE_2D_ARRAY, A.TEXTURE_MAX_ANISOTROPY_EXT, 4);
    return t;
  }
  unpack(fn) {
    const gl = this.R.gl;
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    fn();
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.BROWSER_DEFAULT_WEBGL);
  }
  sampler(target, wrap) {
    const gl = this.R.gl;
    for (const [p, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, wrap], [gl.TEXTURE_WRAP_T, wrap]]) gl.texParameteri(target, p, v);
  }
  // the group a tree of the map's is drawn in, or null for its usual one
  // (a model that isn't there: its first make, if that is)
  named(n) { return this.byName.get(n) || this.byName.get(n.replace(/_b$/, '_a')) || null; }
  groupOf(t) { const n = this.plan?.look.get(t); return n ? this.named(n) : null; }

  // the uniforms and pictures the WOOD programs share; group g's own
  bind(p) {
    const gl = this.R.gl;
    gl.activeTexture(gl.TEXTURE7); gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.bark);
    gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, this.leaves);
    p.i('uLeafTex', 3).i('uBarkT', 7); this.R.gl.uniform4fv(p.u('uCover[0]'), this.cover);
  }
  setGroup(p, g) { p.v3('uLeafColor', g.col[0]).v3('uLeafColor2', g.col[1]).v3('uBark', g.bark); }
  draw(p, shadow) {
    const R = this.R, gl = R.gl, picture = [];
    this.bind(p);
    for (const g of this.groups) {
      const n0 = shadow ? 0 : g.meshes[0].count, n1 = shadow ? g.meshes[1].scount : g.meshes[1].count;
      if (!shadow && g.meshes[2]?.count) picture.push(g);
      if (!n0 && !n1) continue;
      this.setGroup(p, g);
      for (const [m, n] of [[g.meshes[0], n0], [g.meshes[1], n1]]) if (n) {
        gl.bindVertexArray(shadow ? m.shadow.vao : m.vao); gl.drawArraysInstanced(gl.TRIANGLES, 0, m.verts, n);
        R.stats.draws++; R.stats.tris += (m.verts / 3) * n;
      }
    }
    if (!picture.length || !this.pictures) return;
    gl.bindTexture(gl.TEXTURE_2D, this.pictures);
    for (const g of picture) { const m = g.meshes[2]; gl.bindVertexArray(m.vao); gl.drawArraysInstanced(gl.TRIANGLES, 0, m.verts, m.count); R.stats.draws++; R.stats.tris += 2 * m.count; }
  }

  // ---------------- the pieces on the floor ----------------
  // each one's instance, laid out once a map (shapes: name -> its three meshes' shape ids, or null where they aren't here)
  layPieces(stride, shapes, mat) {
    this.lay = [stride, shapes, mat];
    this.items = new Map(); this.buckets = [];
    for (const t of this.plan?.tiles.values() || []) this.layTile(t);
  }
  // (a tile's as a cell: its pieces, and a sphere round them)
  layTile(t) {
    const list = this.itemsOf(t.pieces);
    if (!list.length) { this.items.delete(t); return; }
    let x = 0, y = 0, z = 0, r = 0, d = 0;
    for (const q of list) { x += q.x; y += q.y; z += q.z; d = Math.max(d, q.d); }
    x /= list.length; y /= list.length; z /= list.length;
    for (const q of list) r = Math.max(r, Math.hypot(q.x - x, q.y - y, q.z - z) + q.r);
    this.items.set(t, { list, x, y, z, r, d });
  }
  crater(tiles) { if (this.items) for (const t of tiles) this.layTile(t); }
  itemsOf(pieces) {
    const [stride, shapes, mat] = this.lay, out = [], m = this.matrix, r = this.R.shapeRadius;
    for (const p of pieces) {
      const ids = shapes(p.name);
      if (!ids) continue;
      const D = new Float32Array(stride), cy = Math.cos(p.yaw), sy = Math.sin(p.yaw), n = p.n || [0, 1, 0], s = p.s;
      // along the slope: up the ground's normal, x turned by its yaw and laid flat on it
      let x = [cy, 0, -sy]; const k = x[0] * n[0] + x[2] * n[2]; x = [x[0] - n[0] * k, -n[1] * k, x[2] - n[2] * k]; const l = 1 / Math.hypot(...x); x = x.map((v) => v * l);
      const z = [x[1] * n[2] - x[2] * n[1], x[2] * n[0] - x[0] * n[2], x[0] * n[1] - x[1] * n[0]];
      for (let i = 0; i < 3; i++) { m[i] = x[i] * s; m[4 + i] = n[i] * s; m[8 + i] = z[i] * s; }
      m[3] = m[7] = m[11] = 0; m[12] = p.x; m[13] = p.y; m[14] = p.z; m[15] = 1;
      D.set(m); D[16] = D[17] = D[18] = 1; D[19] = mat;
      out.push({ D, ids, x: p.x, y: p.y, z: p.z, r: (r[ids[0]] || 1) * s, d: p.d, rank: p.rank });
    }
    return out;
  }
  // those in view and big enough to see, each at the level its size on screen calls for, into lists by mesh
  cullPieces(stride, preset, pk) {
    const R = this.R, e = R.cullPos || R.camPos, share = SHARE[preset] ?? 1, B = this.buckets;
    for (const b of B) if (b) b.n = 0;
    for (const C of this.items.values()) {
     const D = Math.hypot(C.x - e[0], C.y - e[1], C.z - e[2]);
     if (D > C.d + C.r || (D > C.r && !R.sphereVisible(C.x, C.y, C.z, C.r))) continue;
     for (const q of C.list) {
      if (q.rank > share) continue;
      const d2 = (q.x - e[0]) ** 2 + (q.y - e[1]) ** 2 + (q.z - e[2]) ** 2;
      if (d2 > q.d * q.d || (d2 > 9 && !R.sphereVisible(q.x, q.y, q.z, q.r))) continue;
      const px = (q.r * 2 * pk) / Math.max(1, Math.sqrt(d2));
      if (px < PIECE_PX[2]) continue;
      const id = q.ids[px > PIECE_PX[0] ? 0 : px > PIECE_PX[1] ? 1 : 2], b = B[id] ||= { data: new Float32Array(stride * 16), n: 0 };
      if ((b.n + 1) * stride > b.data.length) { const a = new Float32Array(b.data.length * 2); a.set(b.data); b.data = a; }
      b.data.set(q.D, b.n++ * stride);
     }
    }
    return B;
  }
  dispose() { const gl = this.R.gl; for (const t of [this.leaves, this.bark, this.pictures]) if (t) gl.deleteTexture(t); }
}
// the square a tree's picture fills (renderer.js treeCard)
function cardAround(geo) {
  let r = 0, top = 0;
  for (let i = 0; i < geo.length; i += 10) { r = Math.max(r, Math.hypot(geo[i], geo[i + 2])); top = Math.max(top, geo[i + 1]); }
  return { mid: top / 2, half: Math.max(r + top * 0.035, top / 2) * 1.04 };
}
