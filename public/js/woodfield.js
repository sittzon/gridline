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
  // R: the renderer; D: loadWood's; list(vertices): a foliage mesh of the renderer's without a shape of its own (its instances' buffers)
  constructor(R, D, list, billboardOf) {
    this.R = R; this.plan = null; this.lists = null; this.items = null;
    const gl = R.gl;
    this.leaves = this.picture(D.leaves);
    const last = 5 + Math.round(Math.log2(2048 / D.leaves.width));   // (the last level there is of it, counted from the full size)
    this.cover = new Float32Array(D.cover.flatMap((c) => c.map((_, l) => c[Math.min(l, last, 7)])));
    this.bark = this.barks(D.bark);
    const had = D.bark.map((b, i) => (b ? i : -1)), any = Math.max(0, had.find((i) => i >= 0) ?? 0);
    // the kinds that are here, the trees first; those tall enough to be seen far off have a picture (up to six: the atlas's rows)
    const here = Object.entries(D.kinds).filter(([n]) => PLANTS[n]), trees = here.filter(([n]) => !PLANTS[n].low).slice(0, 6), low = here.filter(([n]) => PLANTS[n].low);
    this.kinds = [...trees, ...low].map(([name, K], i) => {
      const P = PLANTS[name], b = BARKS.indexOf(P.bark), card = P.low ? null : cardAround(K.near);
      return { name, i, ref: { h: P.h, r: P.r }, col: P.col, bark: [had[b] >= 0 ? b : any, ...D.steep[had[b] >= 0 ? b : any]], far: P.far || 0, low: !!P.low, row: card ? i : -1, card, near: K.near, less: K.low, flat: card && billboardOf(card, i), group: null };
    });
    // **One list of instances a level for all the kinds of a size**, drawn in one go (TREE_VS, KINDS): a list and a draw a kind, in the
    // depth pass, the shading and the shadows, had been most of what the woods asked of a Windows PC's processor
    this.meshes = []; const parts = [];
    const level = (kinds, of) => {
      const V = Math.max(...kinds.map((k) => k[of].length / 10)), first = parts.reduce((n, q) => n + q.V, 0);
      for (const k of kinds) parts.push({ V, geo: k[of] });   // (a smaller one's last triangles have no size)
      const m = Object.assign(list(V), { mesh: [first - kinds[0].i * V, V], picture: of === 'flat' }); this.meshes.push(m); return m;
    };
    const T = this.kinds.filter((k) => !k.low), L = this.kinds.filter((k) => k.low), of = [T.length ? [level(T, 'near'), level(T, 'less'), level(T, 'flat')] : null, L.length ? [level(L, 'near'), level(L, 'less'), null] : null];
    this.meshes.sort((a, b) => a.picture - b.picture);   // (the pictures last: another texture)
    this.meshT = this.vertices(parts);
    // and a foliage group for those drawn alike: as far off, as large
    this.groups = [];
    for (const k of this.kinds) k.group = this.groups.find((g) => g.low === k.low && g.far === k.far) || (this.groups.push({ type: k.low ? 3 : 1, wood: true, low: k.low, far: k.far, ref: k.ref, list: [], meshes: of[k.low ? 1 : 0] }), this.groups.at(-1));
    this.table = new Float32Array(this.kinds.flatMap((k) => [...k.col[0], ...k.col[1], ...k.bark]));
    this.byName = new Map(this.kinds.map((k) => [k.name, k]));
    this.pictures = null;
    this.matrix = mat4.create();
  }
  // the kinds' vertices as a picture, three texels each, 256 a row ({ V: room for so many, geo: 10 floats each })
  vertices(parts) {
    const gl = this.R.gl, W = 256 * 3, n = parts.reduce((s, q) => s + q.V, 0), D = new Float32Array(Math.ceil(n / 256) * W * 4); let at = 0;
    for (const { V, geo } of parts) {
      for (let v = 0, g = 0, o = at * 12; g < geo.length; v++, g += 10, o += 12) { D[o] = geo[g]; D[o + 1] = geo[g + 1]; D[o + 2] = geo[g + 2]; D[o + 3] = geo[g + 8]; D[o + 4] = geo[g + 3]; D[o + 5] = geo[g + 4]; D[o + 6] = geo[g + 5]; D[o + 7] = geo[g + 9]; D[o + 8] = geo[g + 6]; D[o + 9] = geo[g + 7]; }
      at += V;
    }
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, W, D.length / 4 / W);
    this.unpack(() => gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, W, D.length / 4 / W, gl.RGBA, gl.FLOAT, D));
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST);
    return t;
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
  // the kind a tree of the map's is drawn as, or null for its usual one
  // (a model that isn't there: its first make, if that is)
  named(n) { return this.byName.get(n) || this.byName.get(n.replace(/_b$/, '_a')) || null; }
  kindOf(t) { const n = this.plan?.look.get(t); return n ? this.named(n) : null; }

  // the uniforms and pictures the WOOD programs share; kind k's own, for its picture (treeWBake)
  bind(p) {
    const gl = this.R.gl;
    gl.activeTexture(gl.TEXTURE7); gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.bark);
    gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, this.leaves);
    gl.activeTexture(gl.TEXTURE8); gl.bindTexture(gl.TEXTURE_2D, this.meshT); gl.activeTexture(gl.TEXTURE3);
    p.i('uLeafTex', 3).i('uBarkT', 7).i('uMeshT', 8); gl.uniform4fv(p.u('uCover[0]'), this.cover); if (p.u('uKinds[0]')) gl.uniform3fv(p.u('uKinds[0]'), this.table);
  }
  setKind(p, k) { p.v3('uLeafColor', k.col[0]).v3('uLeafColor2', k.col[1]).v3('uBark', k.bark); }
  draw(p, shadow) {
    const R = this.R, gl = R.gl;
    this.bind(p);
    for (const m of this.meshes) {
      const n = shadow ? m.scount : m.count;
      if (!n || m.picture && !this.pictures) continue;
      if (m.picture) gl.bindTexture(gl.TEXTURE_2D, this.pictures);
      p.i2('uMesh', m.mesh[0], m.mesh[1]);
      gl.bindVertexArray(shadow ? m.shadow.vao : m.vao); gl.drawArraysInstanced(gl.TRIANGLES, 0, m.verts, n);
      R.stats.draws++; R.stats.tris += (m.verts / 3) * n;
    }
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
  dispose() { const gl = this.R.gl; for (const t of [this.leaves, this.bark, this.pictures, this.meshT]) if (t) gl.deleteTexture(t); }
}
// the square a tree's picture fills (renderer.js treeCard)
function cardAround(geo) {
  let r = 0, top = 0;
  for (let i = 0; i < geo.length; i += 10) { r = Math.max(r, Math.hypot(geo[i], geo[i + 2])); top = Math.max(top, geo[i + 1]); }
  return { mid: top / 2, half: Math.max(r + top * 0.035, top / 2) * 1.04 };
}
