// Skinned soldiers (tools/blender/build_characters.py -> public/models/characters.*): loading, animation blending,
// arm IK onto the held weapon, and the per-instance bone palette the renderer skins with.
//
// Animation per soldier, every frame:
//   1. locomotion: idle / walk / run / sprint sampled at one shared gait phase (stride-matched to ground speed),
//      each speed's forward, diagonal, strafe and backpedal gaits blended by the way of travel (gaitDirs), crouch & crouched
//      gaits likewise, prone & crawl, cross-faded by smoothed stance weights; jump while airborne; death; seated
//   2. aim: pitch spread over the spine and neck; an aim stance blends in while aiming down sights
//   3. both arms reach the weapon by 2-bone IK (hands match the grip orientation), fingers take the grip clip
import { mat4, springTo } from '/fieldkit/core/math.js';
import { faceOf, faceCfg, lookWorld, faceImpulse } from './faces.js';
import { fetchEtc2 } from './texcompress.js';
import { openPack } from '/fieldkit/assets/meshpack.js';
import { straightPicture } from '/fieldkit/assets/picture.js';
import { armCut, apartMesh, eyeCentres, skinVerts } from '/shared/charpack.js';

// pre: responses already requested ({ json, bin }: fetch promises), so the download can start before the parsing.
// small: the half-size maps (albedoSmall / normalSmall, 1024: build_characters.py write_small), for phones and tablets,
// where a soldier is never drawn big enough to read the 2048 ones; files from before them have none (the full ones)
// over: the characters already loaded, when this is a pack of further meshes for their classes (the model lab's
// Original level, /lab/original/<class>/): each of its classes is a mesh on its base class's skeleton (c.base, else
// its own name), and plays that class's clips (its own tracks and paces too) and first-person arms
// packed: the soldiers as the server packs them (shared/charpack.js): characters-core.pk, which has everything but the
// full-detail level; that one is left for loadFullLevel (`at` marks it), which a desktop asks for as soon as the
// soldiers are in and a phone or tablet only if one is wanted (main.js wantFullLevel): most of the download, where a
// phone at the low preset never draws it. pre.core: that request, already made. Where there's no pack (a server or a
// folder without them) the plain characters.bin, full level and all
// lean: no full-detail level kept from a plain file either: what's read from it - the stand-in first-person arms, the
// eyes' centres - is taken at load, the arms as a small mesh of their own; the other levels and the clips are copied
// out, so the file's buffer goes; loadFullLevel brings the full levels when one is wanted
// etc2: the half-size maps as the build compressed them (tools/blender/etc2-maps.js: <map>_1k.etc2, ETC2 + EAC with
// their mips), for a device that takes the format (main.js etc2Maps): uploaded as they are, a quarter of the memory;
// any that fails to load is the WebP as before
// maps: the maps by way of its worker (charmaps.js: compressed there, and kept for the next load); failing that the WebP
// due: a promise: the soldiers come in on the half-size maps (3.6 MB), and the full-size ones (9 MB) are fetched only
// once it resolves (main.js bigMapsDue: in a match, everything else down), each swapped in as it's ready (img.finish,
// renderer.finishCharMaps). Those the browser keeps from an earlier load are used at once, nothing fetched for them
// Each class's albedo and normal are { take() }: the map loaded here, given to whoever uploads it and then let go of
// (the build's compressed ones had stayed in the page's memory after going to the GPU, 16 MB on a phone, and decoded
// pictures 16 MB each on a desktop); taken again - a lost context rebuilt - it's loaded again, from the browser's cache
export async function loadCharacters(base = '/models/', pre = null, { small = false, over = null, packed = false, lean = false, etc2 = false, maps = null, due = null } = {}) {
  const get = (f, p) => (p || fetch(base + f)).then((r) => { if (!r.ok) throw new Error(f + ' ' + r.status); return r; });
  const core = packed ? get('characters-core.pk', pre?.core).then((r) => r.arrayBuffer()).then(openPack).catch((e) => { console.warn('packed soldiers:', e.message, '- the plain file'); return null; }) : null;
  const [manifest, pack] = await Promise.all([get('characters.json', pre?.json).then((r) => r.json()), core]);
  const bin = pack ? null : await get('characters.bin', pre?.bin).then((r) => r.arrayBuffer());
  const floats = (off, n) => (pack ? new Float32Array(pack.raw.buffer, pack.raw.byteOffset + pack.head.at[off], n) : new Float32Array(bin, off, n));   // (a clip's or a track's, by its place in the plain file)
  const level = (name, l, k) => {
    const more = { count: l.ic, u32: l.u32, body: !!l.body };   // body: skinned to the body bones alone (Rig.body)
    if (!pack) return { verts: new Uint8Array(bin, l.vo, l.vc * 32), idx: l.u32 ? new Uint32Array(bin, l.io, l.ic) : new Uint16Array(bin, l.io, l.ic), ...more };
    const m = pack.meshes[`${name}:${k}`];
    return m ? { verts: skinVerts(m), idx: m.idx(), ...more } : { ...more, at: { packed: true } };
  };
  const nb = over ? over.nb : manifest.boneNames.length;
  const clips = over ? over.clips : {};
  const apart = (a) => (lean || pack ? a.slice() : a);   // (lean: a copy of its own, not a view holding the whole file)
  if (!over) for (const [name, c] of Object.entries(manifest.clips)) clips[name] = { ...c, data: apart(floats(c.off, c.frames * nb * 7)) };
  // decoded off the main thread (createImageBitmap), so uploading them is a copy rather than a decode that holds up
  // the title screen; no colour conversion - normal maps must arrive as they were authored
  const loadImg = (src) => fetch(base + src).then((r) => { if (!r.ok) throw new Error(src + ' ' + r.status); return r.blob(); }).then(straightPicture);
  const etcOf = (f) => (etc2 && small && f ? base + f.replace(/\.webp$/, '.etc2') : null);
  const loadMap = (f, small_) => {
    const e = etcOf(small_), src = (small && small_) || f;
    if (e) return fetchEtc2(e).catch(() => loadImg(small_));
    const half = due && small_ && src !== small_ ? small_ : null;   // (drawn with until `due`)
    if (maps) return maps.load(base + src, { small: half && base + half, hash: pack?.head.maps?.[src] }).catch((err) => { console.warn('soldier maps:', err.message); return loadImg(src); });
    return half ? loadImg(half).then((img) => Object.assign(img, { finish: () => loadImg(src) }), () => loadImg(src)) : loadImg(src);
  };
  const mapOf = async (f, small_) => { let img = await loadMap(f, small_); return { take: async () => { const m = img || await loadMap(f, small_); img = null; return m; } }; };
  const classes = {};
  for (const [name, c] of Object.entries(manifest.classes)) {
    const [albedo, normal] = await Promise.all([mapOf(c.albedo, c.albedoSmall), mapOf(c.normal, c.normalSmall)]);
    classes[name] = {
      name, scale: c.scale, albedo, normal, made: !!c.made,   // (made: levels made by hand, their sockets shaded in the bake: SKIN_FS uFaceMade)
      bones: c.bones.map((b) => ({ name: b.name, parent: b.parent, local: new Float32Array(b.local), invBind: new Float32Array(b.invBind) })),
      lods: c.lods.map((l, k) => level(name, l, k)),
    };
    // first-person arms: the full level's triangles that hang off the arm bones; from a pack, the middle level's, on
    // vertices of their own (the arms' own mesh, below, takes over as soon as it's in)
    const packArms = pack?.meshes[`${name}:arms`], from = pack ? 1 : 0, L = classes[name].lods[from];
    const cut = packArms ? { keep: null, used: [] } : armCut(c.bones, L.verts, L.idx), info = pack?.head.classes[name];
    classes[name].arms = packArms ? { verts: skinVerts(packArms), idx: packArms.idx(), count: packArms.ic, u32: !!packArms.u32 }
      : lean || pack ? apartMesh(L.verts, cut.keep)
        : { idx: L.u32 ? new Uint32Array(cut.keep) : new Uint16Array(cut.keep), count: cut.keep.length, u32: L.u32 };
    // the first-person arms' own mesh (build_characters.py 4d: smoothed hands and gloves, a knuckle panel, seams, the
    // watch, on maps of their own, fetched only when that class is first drawn in first person: renderer.fpArms); the
    // cut above draws meanwhile, and for a manifest from before them
    const FP = c.fp && c.fp.file && { file: base + c.fp.file, vc: c.fp.vc, io: c.fp.io, count: c.fp.ic, u32: c.fp.u32, bones: c.fp.bones || [],
      albedo: base + ((small && c.fp.albedoSmall) || c.fp.albedo), normal: base + ((small && c.fp.normalSmall) || c.fp.normal),
      albedoEtc: etcOf(c.fp.albedoSmall), normalEtc: etcOf(c.fp.normalSmall), packed: !!pack };   // (its mesh a file of its own, fetched with the maps; etc2: compressed, renderer.fpArms)
    const baseDef = over && over.classes[c.base || name];
    if (over && !baseDef) throw new Error(`${name}: no class ${c.base || name} to play it as`);
    if (FP) classes[name].fp = FP; else if (baseDef?.fp) classes[name].fp = baseDef.fp;   // (over a base class: its first-person arms)
    // the bones those triangles' vertices are weighted to at all, and every bone above them (forward kinematics runs
    // down from the root): the first-person arms are animated on these alone (animate's p.arms), ~half the skeleton -
    // legs, neck, head and face had been posed every frame for a mesh that never reads them
    const used = new Uint8Array(c.bones.length);
    for (const j of cut.used) used[j] = 1;
    for (const j of info?.used || []) used[j] = 1;
    for (const j of classes[name].fp?.bones || []) used[j] = 1;   // (and the first-person mesh's, from the manifest)
    for (let i = c.bones.length - 1; i >= 0; i--) if (used[i]) for (let j = c.bones[i].parent; j >= 0 && !used[j]; j = c.bones[j].parent) used[j] = 1;
    classes[name].armBones = Int16Array.from(c.bones.flatMap((b, i) => (used[i] ? [i] : [])));
    // the eyeballs' centres in the rest pose, for the skin shader (shared/charpack.js eyeCentres)
    classes[name].eyes = (info ? info.eyes : eyeCentres(L.verts)).map((e) => new Float32Array(e));
    if (lean && !pack) {   // (the full level left for loadFullLevel - where it lies in the file - and the others copied out)
      const l = c.lods[0];
      classes[name].lods = classes[name].lods.map((L, k) => (k ? { ...L, verts: L.verts.slice(), idx: L.idx.slice() } : { count: L.count, u32: L.u32, body: L.body, at: { vo: l.vo, vc: l.vc, io: l.io, ic: l.ic } }));
    }
    // the class's own tracks laid over the shared clips (build_characters.py CLASS_TRACKS: the hips and limbs put on the
    // ground on this class's skeleton), once here; a manifest from before them has none
    classes[name].clips = clips;
    if (baseDef) { classes[name].clips = baseDef.clips; continue; }   // (over a base class: its clips, tracks and paces)
    if (c.clips) {
      const own = { ...clips };
      for (const [cn, t] of Object.entries(c.clips)) {
        const g = clips[cn]; if (!g || g.frames !== t.frames) continue;
        const d = g.data.slice(), nt = t.bones.length, src = floats(t.off, t.frames * nt * 7);
        for (let f = 0; f < t.frames; f++) for (let k = 0; k < nt; k++) d.set(src.subarray((f * nt + k) * 7, (f * nt + k) * 7 + 7), (f * nb + t.bones[k]) * 7);
        own[cn] = { ...g, data: d };
      }
      classes[name].clips = own;
    }
    // the class's own pace for each gait (tools/model-lab/gait.js --write, run by the build): the clips are keyed on the
    // first class's legs, and shorter legs carry a planted foot less far - played at one pace for all, the others' slid
    if (c.speeds) {
      const own = classes[name].clips === clips ? { ...clips } : classes[name].clips;
      for (const [cn, v] of Object.entries(c.speeds)) if (own[cn] && v > 0) own[cn] = { ...own[cn], speed: v };
      classes[name].clips = own;
    }
  }
  return { boneNames: manifest.boneNames, nb, clips, classes, lean: lean || !!pack, base, maps, due };
}

// The full-detail level of characters loaded without it (from a pack, or lean): characters-full.pk, or the plain file
// again. onClass(name) as each class's is in (awaited: the renderer uploads one a frame). Gives the classes it filled
export async function loadFullLevel(chars, onClass = null) {
  const want = Object.entries(chars.classes).filter(([, C]) => C.lods[0]?.at && !C.lods[0].verts), done = [];
  if (!want.length) return done;
  const packed = !!want[0][1].lods[0].at.packed, file = packed ? 'characters-full.pk' : 'characters.bin';
  const r = await fetch((chars.base || '/models/') + file);
  if (!r.ok) throw new Error(`${file} ${r.status}`);
  const bin = await r.arrayBuffer(), P = packed ? openPack(bin) : null;
  for (const [name, C] of want) {
    const L = C.lods[0], { vo, vc, io, ic } = L.at, m = P?.meshes[`${name}:0`], rest = { count: L.count, u32: L.u32, body: L.body };
    if (P && !m) continue;
    C.lods[0] = P ? { verts: skinVerts(m), idx: m.idx(), ...rest }
      : { verts: new Uint8Array(bin, vo, vc * 32).slice(), idx: (L.u32 ? new Uint32Array(bin, io, ic) : new Uint16Array(bin, io, ic)).slice(), ...rest };
    done.push(name);
    if (onClass) await onClass(name);
  }
  return done;
}
// a class's first-person arms' own mesh (fp: classes[c].fp) -> { verts, idx, count, u32 }
export async function loadArmsMesh(fp) {
  const get = async (f) => { const r = await fetch(f); if (!r.ok) throw new Error(f + ' ' + r.status); return r.arrayBuffer(); }, rest = { count: fp.count, u32: fp.u32 };
  if (fp.packed) {
    try { const m = openPack(await get(fp.file.replace(/\.bin$/, '.pk'))).meshes.fp; return { verts: skinVerts(m), idx: m.idx(), ...rest }; } catch (e) { console.warn('packed arms:', e.message, '- the plain file'); }
  }
  const buf = await get(fp.file);
  return { verts: new Uint8Array(buf, 0, fp.vc * 32), idx: fp.u32 ? new Uint32Array(buf, fp.io, fp.count) : new Uint16Array(buf, fp.io, fp.count), ...rest };
}

// ---------------------------------------------------------------- small math (column-major 4x4, quats [x,y,z,w])
const M = () => new Float32Array(16);
function mul(out, a, b) { return mat4.multiply(out, a, b); }
// rotation q[qo..qo+3] and translation t[to..to+2] (read in place: a rig's arrays, no per-bone copies)
function fromRT(out, q, qo, t, to) {
  const x = q[qo], y = q[qo + 1], z = q[qo + 2], w = q[qo + 3], x2 = x + x, y2 = y + y, z2 = z + z;
  const xx = x * x2, xy = x * y2, xz = x * z2, yy = y * y2, yz = y * z2, zz = z * z2, wx = w * x2, wy = w * y2, wz = w * z2;
  out[0] = 1 - (yy + zz); out[1] = xy + wz; out[2] = xz - wy; out[3] = 0;
  out[4] = xy - wz; out[5] = 1 - (xx + zz); out[6] = yz + wx; out[7] = 0;
  out[8] = xz + wy; out[9] = yz - wx; out[10] = 1 - (xx + yy); out[11] = 0;
  out[12] = t[to]; out[13] = t[to + 1]; out[14] = t[to + 2]; out[15] = 1;
  return out;
}
const v3 = (x = 0, y = 0, z = 0) => [x, y, z];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len = (a) => Math.sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2]);   // (not Math.hypot: slower, and its result boxed: the IK calls it thousands of times a frame)
const norm = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const col = (m, i) => [m[i * 4], m[i * 4 + 1], m[i * 4 + 2]];
const pos = (m) => [m[12], m[13], m[14]];
const xf = (m, x, y, z) => [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]];
// the same into `o` (alias-safe: each reads all it needs before writing)
const subTo = (o, a, b) => { o[0] = a[0] - b[0]; o[1] = a[1] - b[1]; o[2] = a[2] - b[2]; return o; };
const normTo = (o, a) => { const l = len(a) || 1; o[0] = a[0] / l; o[1] = a[1] / l; o[2] = a[2] / l; return o; };
const crossTo = (o, a, b) => { const x = a[1] * b[2] - a[2] * b[1], y = a[2] * b[0] - a[0] * b[2], z = a[0] * b[1] - a[1] * b[0]; o[0] = x; o[1] = y; o[2] = z; return o; };
const colTo = (o, m, i) => { o[0] = m[i * 4]; o[1] = m[i * 4 + 1]; o[2] = m[i * 4 + 2]; return o; };
const scaleTo = (o, a, k) => { o[0] = a[0] * k; o[1] = a[1] * k; o[2] = a[2] * k; return o; };
const V = () => [0, 0, 0];
// rotation (3x3 in a 4x4) taking unit vector a onto unit vector b
const _ax = [0, 0, 0];
function rotBetween(a, b, out) {
  const c = dot(a, b);
  const ax = crossTo(_ax, a, b), s = len(ax);   // (scratch: the foot IK calls this four times a soldier a frame)
  if (s < 1e-6) { mat4.identity(out); if (c < 0) { out[0] = -1; out[5] = -1; } return out; }
  const t = 1 - c, x = ax[0] / s, y = ax[1] / s, z = ax[2] / s;
  out[0] = t * x * x + c; out[1] = t * x * y + s * z; out[2] = t * x * z - s * y; out[3] = 0;
  out[4] = t * x * y - s * z; out[5] = t * y * y + c; out[6] = t * y * z + s * x; out[7] = 0;
  out[8] = t * x * z + s * y; out[9] = t * y * z - s * x; out[10] = t * z * z + c; out[11] = 0;
  out[12] = out[13] = out[14] = 0; out[15] = 1;
  return out;
}
// 2-bone IK: shoulder S, wrist target H, segment lengths a, b, pole direction P -> elbow position
const _ed = V(), _ep = V();
function solveElbow(S, H, a, b, P, out) {
  const d = subTo(_ed, H, S), L = len(d);
  const Lc = Math.min(Math.max(L, Math.abs(a - b) + 1e-3), a + b - 1e-4);
  d[0] /= L || 1; d[1] /= L || 1; d[2] /= L || 1;
  const x = (a * a - b * b + Lc * Lc) / (2 * Lc), h = Math.sqrt(Math.max(0, a * a - x * x));
  const pd = dot(P, d), p = normTo(_ep, subTo(_ep, P, scaleTo(_ep, d, pd)));
  out[0] = S[0] + d[0] * x + p[0] * h; out[1] = S[1] + d[1] * x + p[1] * h; out[2] = S[2] + d[2] * x + p[2] * h;
  return out;
}

// ---------------------------------------------------------------- per-class rig
export class Rig {
  constructor(def, data) {
    this.def = def; this.data = data;
    const nb = this.nb = def.bones.length;
    this.parent = def.bones.map((b) => b.parent);
    this.index = Object.fromEntries(def.bones.map((b, i) => [b.name, i]));
    this.world = Array.from({ length: nb }, M);
    this.loc = new Float32Array(nb * 3); this.rot = new Float32Array(nb * 4);
    this.tmp = M(); this.tmp2 = M(); this.R = M();
    // rest-pose lengths for IK (world-space, includes the class scale)
    const restW = Array.from({ length: nb }, M);
    def.bones.forEach((b, i) => { if (b.parent < 0) restW[i].set(b.local); else mul(restW[i], restW[b.parent], b.local); });
    const L = (a, b) => len(sub(pos(restW[this.index[b]]), pos(restW[this.index[a]])));
    this.armLen = { l: [L('upperarm_l', 'lowerarm_l'), L('lowerarm_l', 'hand_l')], r: [L('upperarm_r', 'lowerarm_r'), L('lowerarm_r', 'hand_r')] };
    this.legLen = { l: [L('thigh_l', 'calf_l'), L('calf_l', 'foot_l')], r: [L('thigh_r', 'calf_r'), L('calf_r', 'foot_r')] };
    this.restW = restW;
    const sl = pos(restW[this.index.upperarm_l]), sr = pos(restW[this.index.upperarm_r]);
    this.shoulderRest = [(sl[0] + sr[0]) / 2, (sl[1] + sr[1]) / 2, (sl[2] + sr[2]) / 2];
    // which way each arm bone's local X points relative to the elbow's natural bend plane (forearm swinging forward):
    // the IK keeps that relation, so the arm never twists into a candy wrapper
    this.bendSign = {};
    for (const side of ['l', 'r']) {
      const S = pos(restW[this.index['upperarm_' + side]]), E = pos(restW[this.index['lowerarm_' + side]]);
      const n = norm(cross(norm(sub(E, S)), [0, 0, -1]));
      this.bendSign['upperarm_' + side] = Math.sign(dot(n, norm(col(restW[this.index['upperarm_' + side]], 0)))) || 1;
      this.bendSign['lowerarm_' + side] = Math.sign(dot(n, norm(col(restW[this.index['lowerarm_' + side]], 0)))) || 1;
    }
    // face bones (jaw, lips, eyes, lids, brows): driven procedurally about the character's own axes (+X right, +Y up,
    // -Z forward), so keep each one's rest orientation to turn those axes into its local frame
    this.face = {};
    for (const name of FACE_BONES) {
      const i = this.index[name]; if (i === undefined) continue;
      const W = restW[i], sx = len(col(W, 0)) || 1, sy = len(col(W, 1)) || 1, sz = len(col(W, 2)) || 1;
      this.face[name] = { i, r: [W[0] / sx, W[1] / sx, W[2] / sx, W[4] / sy, W[5] / sy, W[6] / sy, W[8] / sz, W[9] / sz, W[10] / sz] };
    }
    this.hasFace = Object.keys(this.face).length === FACE_BONES.length;
    // the body bones: all but the fingers and the face (46 of 67). A level built with `body` (the mid and far meshes:
    // build_characters.py bakes the grip into the fingers and gives them and the face to the hand and head) is
    // skinned to these alone, so a soldier drawn with one is animated on them alone (animate's p.body); the others
    // keep whatever they held and are never read for it
    this.body = Int16Array.from(def.bones.flatMap((b, i) => (/^(index|middle|ring|pinky|thumb)_/.test(b.name) || FACE_BONES.includes(b.name) ? [] : [i])));
    this.reduced = false;   // (the last animate's p.body: armIK and writePalette follow it)
  }
  // rotate a face bone by `ang` about a character-space axis / shift it by a character-space offset (metres)
  faceRot(name, ax, ay, az, ang) {
    const f = this.face[name], r = f.r, o = f.i * 4, s = Math.sin(ang / 2);
    this.rot[o] = (r[0] * ax + r[1] * ay + r[2] * az) * s; this.rot[o + 1] = (r[3] * ax + r[4] * ay + r[5] * az) * s;
    this.rot[o + 2] = (r[6] * ax + r[7] * ay + r[8] * az) * s; this.rot[o + 3] = Math.cos(ang / 2);
  }
  faceMove(name, x, y, z) {
    const f = this.face[name], r = f.r, o = f.i * 3;
    this.loc[o] = r[0] * x + r[1] * y + r[2] * z; this.loc[o + 1] = r[3] * x + r[4] * y + r[5] * z; this.loc[o + 2] = r[6] * x + r[7] * y + r[8] * z;
  }
}
const NO_FACE = Object.freeze({});
const FACE_SIDES = ['l', 'r'].map((s) => ({ eye: 'eye_' + s, lidUp: 'lid_up_' + s, lidLo: 'lid_lo_' + s, brow: 'brow_' + s, mouth: 'mouth_' + s, cheek: 'cheek_' + s }));
const FACE_BONES = ['jaw', 'lip_up', 'mouth_l', 'mouth_r', 'cheek_l', 'cheek_r', 'eye_l', 'eye_r', 'lid_up_l', 'lid_up_r', 'lid_lo_l', 'lid_lo_r', 'brow_l', 'brow_r'];

// the face: blinks, darting eyes, a shooter's squint, open-mouthed breathing after a run, a slack jaw in death; each
// soldier's own face (faces.js: its rest shape under every expression, how often it blinks, how restless its eyes are)
// and eyes that settle on something - the player close by, a soldier near - rather than only on points at random.
// p.face (dev) overrides: { blink, jaw, gazeX, gazeY, squint, brow, snarl } each 0..1 / -1..1; p.faceId picks the face
const LOOK_NEAR = 14;   // metres: whoever is nearer may be looked at
function lookAt(F, p, st, key, me, social) {
  // the head roughly where it is (standing, crouched, prone), forward / right from the facing
  const hy = p.y + 1.62 - (st.crouchT || 0) * 0.55 - (st.proneT || 0) * 1.2;
  const fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw), rx = Math.cos(p.yaw), rz = -Math.sin(p.yaw);
  let best = null, bestS = 0;
  const consider = (x, y, z, w) => {
    const dx = x - p.x, dy = y - hy, dz = z - p.z, d = Math.hypot(dx, dz);
    if (d < 0.6 || d > LOOK_NEAR) return;
    const yaw = Math.atan2(dx * rx + dz * rz, dx * fx + dz * fz);
    if (Math.abs(yaw) > 0.6) return;                                   // (only what the eyes reach without the head)
    const s = w * (1 - d / LOOK_NEAR) * (1 - Math.abs(yaw)) * (0.6 + Math.random() * 0.8);
    if (s > bestS) { bestS = s; best = [yaw, Math.atan2(dy, d)]; }
  };
  const E = lookWorld.eye;
  if (E && !me) consider(E[0], E[1], E[2], 1.6);                    // the player's eyes: looked at most
  for (const [k, h] of lookWorld.heads) if (k !== key && lookWorld.frame - h.f < 3) consider(h.x, h.y, h.z, 1);
  if (!best || Math.random() > social) return false;
  // (gaze yaw: + looks left; the head carries the aim pitch)
  F.tx = Math.max(-0.42, Math.min(0.42, -best[0])); F.ty = Math.max(-0.22, Math.min(0.22, best[1] - (p.pitch || 0)));
  return true;
}
// The face at rest: the mesh's neutral has the lips a little apart (the teeth showing: every soldier looked to be
// about to speak), the upper lip full and forward, and the upper lids low over the irises (dull, half asleep).
// Closed by a small turn of the jaw, the upper lip a little down and back, the upper lids raised to just touch the
// iris; what opens the mouth (talking, panting, a wince, death) or closes the eyes (blinks, squints, heavy lids)
// works from there. Exported to tune from the console (await import('/js/characters.js')).MOUTH_REST
// The face's life between expressions (animateFace): m of drift for brows, mouth corners, cheeks and the upper lip;
// rad of the jaw's give with the breath; the tension a fight sets (brow, lips pressed); rate of the drifts
export const FACE_TONE = { brow: 0.0007, mouth: 0.0005, cheek: 0.0005, lip: 0.0003, breath: 0.012, tenseBrow: 0.45, tensePress: 1, rate: 1 };
export const MOUTH_REST = { jaw: 0.065, lipY: -0.0014, lipZ: -0.0028, lidOpen: 0.2 };
// a face sculpted with its mouth shut and its lids where they belong keeps them so: its class's own rest in place of
// MOUTH_REST (closed as the built heads' are, its lower lip was crushed under the upper; its lids raised, it stared)
export const FACE_REST = {
  rifleman_k: { jaw: 0.012, lipY: -0.0002, lipZ: 0, lidOpen: 0.03 },
  medic: { jaw: 0.024, lipY: -0.0005, lipZ: 0, lidOpen: 0.05 },
  medic_k: { jaw: 0.012, lipY: -0.0002, lipZ: 0, lidOpen: 0.05 },
  engineer_k: { jaw: 0.012, lipY: -0.0002, lipZ: 0, lidOpen: 0.03 },
  engineer: { jaw: 0.012, lipY: -0.0002, lipZ: 0, lidOpen: 0.05 },
};
function animateFace(rig, p, st, dt) {
  const key = p.faceId ?? p.id, look = faceOf(key ?? 0), me = key != null && key === lookWorld.me, L0 = look;
  const F = (st.face ||= { blinkIn: 1 + Math.random() * 3, blink: 0, gx: 0, gy: 0, tx: 0, ty: 0, look: 0.5, exert: 0, breath: Math.random() * 6, mx: 0, my: 0, micro: 0 });
  const dead = p.dead || 0, alive = 1 - dead, old = faceCfg.off;
  if (!old && key != null) {   // (where this head is, for the others' eyes)
    const h = lookWorld.heads.get(key) || {}; h.x = p.x; h.y = p.y + 1.62 - (st.crouchT || 0) * 0.55 - (st.proneT || 0) * 1.2; h.z = p.z; h.f = lookWorld.frame;
    lookWorld.heads.set(key, h);
  }
  // blink: a quick close and a slower open every few seconds, sometimes doubled
  F.blinkIn -= dt;
  if (F.blinkIn <= 0) { F.blink = 1e-3; F.blinkIn = (Math.random() < 0.15 ? 0.35 : (2 + Math.random() * 4.5) / look.blink) * (st.aimT > 0.5 ? 1.6 : 1); }
  if (F.blink > 0) { F.blink += dt / 0.19; if (F.blink >= 1) F.blink = 0; }
  const bl = F.blink > 0 ? (F.blink < 0.35 ? F.blink / 0.35 : 1 - (F.blink - 0.35) / 0.65) : 0;
  // gaze: saccades between resting points, or onto someone near; eyes front when aiming
  F.look -= dt;
  if (F.look <= 0) {
    if (!old && alive > 0.5 && lookAt(F, p, st, key, me, look.social)) F.look = 0.8 + Math.random() * 2.2;
    else {
      F.look = (0.5 + Math.random() * 2.2) / look.restless;
      const wide = Math.random() < 0.3 ? 1 : 0.4;
      F.tx = (Math.random() * 2 - 1) * 0.3 * wide; F.ty = (Math.random() * 2 - 1) * 0.12 * wide;
    }
    if (Math.random() < 0.3 && F.blink === 0) F.blink = 1e-3;     // people blink as they shift their gaze
  }
  // fixation: the eyes are never quite still on a point (tiny drifts and flicks, a few times a second)
  F.micro -= dt;
  if (F.micro <= 0 && !old) { F.micro = 0.15 + Math.random() * 0.35; F.mx = (Math.random() * 2 - 1) * 0.012; F.my = (Math.random() * 2 - 1) * 0.008; }
  const calm = (1 - (st.aimT || 0)) * alive;
  F.gx = smooth(F.gx, (F.tx + F.mx) * calm, 28, dt); F.gy = smooth(F.gy, (F.ty + F.my) * calm, 28, dt);
  // exertion: builds while sprinting, fades in a few seconds; drives breathing through the mouth
  F.exert = Math.max(0, Math.min(1, F.exert + dt * (p.sprint ? 0.25 : (p.speed || 0) > 4 ? 0.06 : -0.14)));
  F.breath += dt * (2.2 + F.exert * 5.5);
  const pant = F.exert * (0.5 + 0.5 * Math.sin(F.breath));
  const o = p.face || NO_FACE;
  const aim = (st.aimT || 0) * alive;
  // what just happened (faces.js faceEvent): a wince when hit, a startle at a blast, a set jaw firing, talking
  const X = !old && key != null && alive > 0.5 ? faceImpulse(key) : null;
  const wince = X ? X.wince : 0, startle = X ? X.startle : 0, fire = X ? X.fire : 0;
  let talk = 0;
  if (X && X.talk) {   // syllables: the jaw drops and closes four or five times a second, unevenly, with pauses
    const u = X.talkT * 4.6, syl = Math.max(0, Math.sin(u * Math.PI * 2 + Math.sin(u * 1.7) * 1.3)), gap = Math.sin(X.talkT * 2.1 + 1) > -0.75 ? 1 : 0.2;
    talk = X.talk * (0.25 + 0.75 * syl * gap);
  }
  if (wince > 0.6 && F.lastWince !== X?.wince) { F.tx = (Math.random() * 2 - 1) * 0.25; F.ty = -0.08; }   // (the eyes jerk away)
  F.lastWince = X?.wince;
  // now and then, at rest, something small: the lips pressed, the brows lifted, a sniff
  F.idleIn = (F.idleIn ?? 3 + Math.random() * 8) - dt;
  if (F.idleIn <= 0 && !old) { F.idleIn = (5 + Math.random() * 10) / L0.restless; F.idleK = Math.floor(Math.random() * 3); F.idleT = 0; F.idleLen = 0.7 + Math.random() * 0.9; }
  let press = 0, lift = 0, sniff = 0;
  if (F.idleT != null && F.idleT < F.idleLen) {
    F.idleT += dt;
    const e = Math.sin(Math.PI * Math.min(1, F.idleT / F.idleLen)) * (1 - aim) * alive * (1 - talk);
    if (F.idleK === 0) press = e; else if (F.idleK === 1) lift = e; else sniff = e * (1 - Math.abs(Math.sin(F.idleT * 9)) * 0.5);
  }
  // tension: firing, being hit or a blast close by set the face - brows drawn down, lips pressed - and it eases off
  // over ~15 s; a soldier in a fight doesn't wear the face of one standing about
  F.tense = Math.min(1, Math.max(0, (F.tense || 0) - dt / 15) + (fire * 0.6 + wince + startle * 0.8) * dt * 3) * alive;
  // muscle tone: never quite still between expressions - each brow, mouth corner and cheek and the upper lip drift a
  // fraction of a millimetre on slow rhythms of their own (each soldier his own), and the jaw eases with the breath.
  // Without it every face held a mask between its blinks (the user: 'very stiff')
  const tone = FACE_TONE, tt = (F.toneT = (F.toneT ?? Math.random() * 100) + dt * tone.rate) * (st.toneK ||= 0.75 + Math.random() * 0.5);
  const drift = (a, b) => (Math.sin(tt * a + b) * 0.6 + Math.sin(tt * a * 2.31 + b * 1.7) * 0.4) * alive * (1 - talk * 0.6);
  const breathJaw = (0.5 + 0.5 * Math.sin(F.breath)) * tone.breath * alive * (1 - F.exert);
  const tenseBrow = F.tense * tone.tenseBrow, tensePress = F.tense * tone.tensePress;
  const blink = o.blink ?? Math.max(bl * alive, dead * 0.72, startle, wince > 0.5 ? 1 : wince * 1.6);
  const squintL = o.squint ?? Math.max(aim * 0.7, F.exert * 0.12) + fire * 0.25 + wince * 0.4, squintR = o.squint ?? Math.max(aim * 0.22, F.exert * 0.12) + fire * 0.25 + wince * 0.4;
  const jaw = o.jaw ?? Math.max(0, pant * 0.3 + dead * 0.55 + wince * 0.3 + startle * 0.12 + talk * 0.34 - press * 0.1);
  const gx = o.gazeX ?? F.gx, gy = o.gazeY ?? (F.gy + dead * 0.25);
  const brow = o.brow ?? (aim * 0.8 + F.exert * 0.4 - (1 - aim) * Math.max(0, F.gy) * 2.5 * alive + wince * 1.1 + startle * 0.7 + fire * 0.35 - lift * 0.9 - talk * 0.25);
  const snarl = o.snarl ?? (aim * 0.25 + pant * 0.35 + wince * 0.9 + fire * 0.3 + sniff * 0.6 + talk * 0.15 - press * 0.45);
  const MR = FACE_REST[rig.def.name] || MOUTH_REST;
  // this soldier's own face at rest (millimetres; faces.js): fading with death's slack
  const L = look, k0 = alive * 0.6 + 0.4;
  for (let k = 0; k < 2; k++) {   // (the bones' names from a table: no strings put together per soldier per frame)
    const N = FACE_SIDES[k], left = k === 0, sq = left ? squintL : squintR;
    const cl = Math.min(1, blink + sq + L.lid * 0.22 * alive);
    rig.faceRot(N.eye, 0, 1, 0, 0);
    // eye: yaw about up, then pitch about right (small angles: compose as one axis-angle)
    const ay = -gx, ap = gy, an = Math.hypot(ay, ap);
    if (an > 1e-4) rig.faceRot(N.eye, ap / an, ay / an, 0, an);
    rig.faceRot(N.lidUp, 1, 0, 0, -(cl * 0.52 - gy * 0.5) + MR.lidOpen * (1 - cl));
    rig.faceRot(N.lidLo, 1, 0, 0, cl * 0.16 + sq * 0.1);
    const bw = (L.brow + (left ? 1 : -1) * L.browTilt * 0.4) * 0.004 * k0;
    const sd = left ? 0 : 2.4;   // (each side its own phase)
    rig.faceMove(N.brow, (left ? 1 : -1) * (brow + tenseBrow) * 0.0012, -(brow + tenseBrow) * 0.0035 + bw + drift(0.37, sd) * tone.brow, 0);
    rig.faceMove(N.mouth, (left ? -1 : 1) * snarl * 0.002, snarl * 0.003 - jaw * 0.004 + L.mouth * 0.0025 * k0 + drift(0.29, sd + 1.1) * tone.mouth - tensePress * 0.0008, 0);
    rig.faceMove(N.cheek, 0, (snarl * 0.5 + sq) * 0.003 + L.cheek * 0.003 * k0 + drift(0.23, sd + 3.3) * tone.cheek, L.cheek * 0.002 * k0);
  }
  rig.faceRot('jaw', 1, 0, 0, -jaw * 0.42 + MR.jaw - breathJaw + tensePress * 0.02);
  rig.faceMove('jaw', 0, -Math.max(0, L.chin) * 0.0035 * k0, L.chin * 0.0045 * k0);
  rig.faceMove('lip_up', 0, snarl * 0.0022 + L.lipUp * 0.001 * k0 + MR.lipY + drift(0.31, 5.2) * tone.lip - tensePress * 0.0006, MR.lipZ);
}

// ---------------------------------------------------------------- clip sampling & blending
function sampleInto(rig, clip, u, w, mask, list = null) {   // (list: only those bones - the body's)
  if (w <= 1e-4) return;
  const nb = rig.nb, fr = clip.frames, d = clip.data, n = list ? list.length : nb;
  let f = u * (clip.loop ? fr : fr - 1);
  if (clip.loop) f = ((f % fr) + fr) % fr; else f = Math.max(0, Math.min(fr - 1, f));
  const f0 = Math.floor(f), f1 = clip.loop ? (f0 + 1) % fr : Math.min(fr - 1, f0 + 1), t = f - f0;
  const L = rig.loc, R = rig.rot;
  for (let k = 0; k < n; k++) {
    const i = list ? list[k] : k;
    if (mask && !mask[i]) continue;
    const a = (f0 * nb + i) * 7, b = (f1 * nb + i) * 7;
    L[i * 3] += w * (d[a] + (d[b] - d[a]) * t);
    L[i * 3 + 1] += w * (d[a + 1] + (d[b + 1] - d[a + 1]) * t);
    L[i * 3 + 2] += w * (d[a + 2] + (d[b + 2] - d[a + 2]) * t);
    // file quats are (w, x, y, z); accumulate as (x, y, z, w) on the hemisphere of identity
    let qw = d[a + 3], qx = d[a + 4], qy = d[a + 5], qz = d[a + 6];
    let pw = d[b + 3], px = d[b + 4], py = d[b + 5], pz = d[b + 6];
    if (qw * pw + qx * px + qy * py + qz * pz < 0) { pw = -pw; px = -px; py = -py; pz = -pz; }
    qw += (pw - qw) * t; qx += (px - qx) * t; qy += (py - qy) * t; qz += (pz - qz) * t;
    if (qw < 0) { qw = -qw; qx = -qx; qy = -qy; qz = -qz; }
    R[i * 4] += w * qx; R[i * 4 + 1] += w * qy; R[i * 4 + 2] += w * qz; R[i * 4 + 3] += w * qw;
  }
}

const smooth = (cur, target, rate, dt) => cur + (target - cur) * Math.min(1, dt * rate);
const CROUCH_W = 11;
// braking and pushing off (animate): m/s² of slowing or pick-up that sets the dip off, the pace (m/s) a stop starts
// from or a start from under, the dip's size per m/s² and at most, and the m/s² under which it re-arms
const ONE_SHOT = { brake: 0.45, push: 0.4 };
// each one-shot's feet down, [left, right]: [from, to] of the clip (0..1), null when that foot moves throughout
// turning on the spot in steps (animate): each step turns the feet up to `most` (rad) over `dur` s (`fast` for a
// turn of over 80 degrees still to go), the stepping foot lifted `lift` m at its middle; `first` the foot that opens a
// turn toward + yaw (0 left, 1 right); a foot within `home` m of its place under the facing counts as home
// swimming: the legs' cycle (cycles a second, treading + more at full pace `full` m/s), the walk's share of the legs,
// the lean forward (rad, treading + more at full pace) about a point `pivot` m over the feet
export const SWIM_POSE = { rate: [0.55, 0.65], full: 1.2, legs: 0.5, lean: [0.12, 0.55], pivot: 1.25 };
// the parachute: the seat's share in the hanging pose, the lean back (rad) in the harness; falling free, the prone
// pose raised fallUp m
export const CHUTE_POSE = { seat: 0.35, lean: 0.1, fallUp: 0.9 };
export const TURN = { most: 1.0, dur: 0.3, fast: 0.24, lift: 0.07, first: 0, home: 0.03 };
const ONE_SHOT_PLANT = { brake: [[0.18, 1], [0.78, 1]], push: [[0, 0.55], [0, 0.2]] };   // (s: the braking step's and the push-off's length, their clips' 14 and 12 frames at ~30 a second)
const BRAKE = { stop: 4.5, pace: 2.2, start: 5, slow: 1.2, stopK: 0.035, startK: 0.02, most: 0.42, settle: 1.2 };   // the crouch spring's rate (1/s): ~95% of the way in 0.43 s
const wrapPi = (a) => { a = (a + Math.PI) % (Math.PI * 2); if (a < 0) a += Math.PI * 2; return a - Math.PI; };
const tri = (v, a, b, c) => (v <= a || v >= c ? 0 : v < b ? (v - a) / (b - a) : (c - v) / (c - b));

// grip correction frames, in the weapon's space (+X right, +Y up, -Z forward): hand bone Y = wrist -> knuckles,
// hand bone Z = palm normal
// (the right hand wraps a pistol grip square to it: knuckles forward round the front, palm against its side, the
// thumb side up. Its axis had pointed a third of the way down the grip, so the fist hung 10 cm under the wrist and
// the wrist folded 90-130 degrees on every weapon)
const GRIP_R = { y: norm([-0.08, 0.05, -1]), z: norm([-1, 0.1, 0]) };
const GRIP_L = { y: norm([0.45, 0.15, -0.88]), z: norm([0.25, 1, 0.05]) };
// the first-person arms keep the frame they were tuned with up close (viewModel's hands sit on it), the wrist unlimited
export const FP_GRIP = { r: { y: norm([-0.15, -0.55, -0.82]), z: norm([-1, 0.1, 0]) }, l: GRIP_L, exact: true };
// a long gun's hands in first person (the user: the right hand "awfully twisted", "clips the gun", "should relax around
// the grip"; the left arm "looked better before" a fit that swung its elbow out to the side). Twist is counted against
// the rest pose (`restTwist`: armSide's roll less the hand's own ~30 degree turn about the forearm in the bind pose,
// which had twisted every first-person wrist that much), and `roll` gives the forearm 0.83 of the hand's turn, so the
// wrists hardly twist and the forearms stay inside their range. The firing hand is fitted to the AR-7's grip (models.js
// FP_SUPPORT.fire its wrist): eased `open` 15% from the grip clip's fist - drawn 1.2x round a gun at its own size it had
// closed through the grip - its wrist and frame searched against the grip, lower receiver and magazine well as shapes,
// every finger joint, fingertip and the palm (no more than 1 mm into the gun, the fingers resting on the grip), the wrist
// ~45 degrees bent and ~3 twisted, the forearm ~54 (it had been ~96 bent and 59 twisted). The support hand is the
// foregrip's (GRIP_L) on the gun's front handle (models.js FP_SUPPORT). `lean` (each elbow toward the forearm's line into
// its hand) is the search's 0.15
export const FP_GRIP_LONG = { r: { y: norm([-0.3654, 0.3907, -0.8449]), z: norm([-0.8402, 0.3764, 0.3904]) }, l: GRIP_L, exact: true, restTwist: true, lean: 0.15, roll: 0.829, open: 0.15 };

// hands on a steering wheel, in the wheel's frame (+X right, +Y up the rim, +Z toward the driver)
export const WHEEL_GRIP = { r: { y: norm([0, 0.3, -0.95]), z: norm([-1, 0, 0]) }, l: { y: norm([0, 0.3, -0.95]), z: norm([1, 0, 0]) } };

// the death clips by p.deathVar (main.js deathFall): backwards, onto the face, down on the left side (the first three
// also the fallback pick by id), down on the right side, thrown back by a blast, folding from a crouch, going limp prone
// the move clips by p.mv (MOVE in constants.js: 1 vault, 2 mantle, 3 slide), played at p.mvU (0..1 of the move) over
// everything but a death; faded in and out in a few hundredths of a second
const MOVE_CLIPS = [null, 'vault', 'mantle', 'slide'];
// the gaits by the way they travel, per speed band, every 45 degrees from ahead round to the right: [ahead, ahead
// right, right, back right, back, back left, left, ahead left] (build_characters.py path_gait: the strafes, diagonals
// and backpedals travel that way with the shoulders square - on the diagonals the legs turn at the hips and the pelvis
// a few degrees, the spine turning it back - laid so the left foot is planted at the same point of the cycle as in the
// band's forward gait, GAIT_MID); a file without one plays the band's forward gait that way
const GAIT_DIRS = {
  walk: ['walk', 'diag_fr', 'strafe_r', 'diag_br', 'back', 'diag_bl', 'strafe_l', 'diag_fl'],
  run: ['run', 'run_diag_fr', 'strafe_r_run', 'run_diag_br', 'back_run', 'run_diag_bl', 'strafe_l_run', 'run_diag_fl'],
  sprint: ['sprint', 'run_diag_fr', 'strafe_r_run', 'run_diag_br', 'back_run', 'run_diag_bl', 'strafe_l_run', 'run_diag_fl'],
  crouch: ['crouch_walk', 'crouch_diag_fr', 'crouch_strafe_r', 'crouch_diag_br', 'crouch_back', 'crouch_diag_bl', 'crouch_strafe_l', 'crouch_diag_fl'],
};
const OCT = Math.PI / 4, SIN_OCT = Math.SQRT1_2;
// a band's clips and weights for travel at `a` radians off the facing (+ right): the two gaits either side of it,
// weighted so the blend's stride points exactly that way - each by the sine of the angle to the other over its own
// stride (m a cycle), since a strafe's stride is shorter than a run's - and the blend's stride (m a cycle), so the
// phase can keep a planted foot planted. out: { c: [clip, clip], w: [w, w], stride }
function gaitDirs(C, band, a, out) {
  const names = GAIT_DIRS[band], u = ((a % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  const k = Math.min(7, Math.floor(u / OCT)), al = u - k * OCT;
  const fwd = C[names[0]], c0 = C[names[k]] || fwd, c1 = C[names[(k + 1) % 8]] || fwd;
  const s0 = Math.max(0.05, c0.speed * c0.frames / c0.fps), s1 = Math.max(0.05, c1.speed * c1.frames / c1.fps);
  const w0 = Math.max(0, Math.sin(OCT - al)) / s0, w1 = Math.max(0, Math.sin(al)) / s1, n = w0 + w1;
  out.c[0] = c0; out.c[1] = c1; out.w[0] = w0 / n; out.w[1] = w1 / n;
  const x = out.w[0] * s0 + out.w[1] * s1 * SIN_OCT, y = out.w[1] * s1 * SIN_OCT;   // (the blend's stride, along the first gait's way and across it)
  out.stride = Math.hypot(x, y);
  return out;
}
const _gd = { walk: { c: [null, null], w: [0, 0], stride: 1 }, run: { c: [null, null], w: [0, 0], stride: 1 },
  sprint: { c: [null, null], w: [0, 0], stride: 1 }, crouch: { c: [null, null], w: [0, 0], stride: 1 } };
const TWIST_MAX = 0.7;   // radians the trunk may turn from the feet, standing (animate: turning on the spot)
// ...and less the way a long gun's stance already turns the shoulders (p.blade, the same way as a negative twist): the
// spine takes three quarters of the twist and all of the blade, and the two together stay inside its 35 degrees
const twistMax = (p, way) => (way < 0 && p.blade ? Math.min(TWIST_MAX, Math.max(0.3, (0.61 - p.blade) / 0.75)) : TWIST_MAX);
export const DEATHS = ['death', 'death_fwd', 'death_side', 'death_side_r', 'death_blast', 'death_crouch', 'death_prone', 'death_drop'];   // (7: a headshot standing, main.js deathFall)
// p: { x, y, z, yaw, pitch, speed, vx, vz, vy, crouch, prone, ads, sprint, dead (0..1), seated, drive, airborne, recoil (0..1), deathVar }
// st: persistent per-soldier state. dt in seconds. Returns world bone matrices in rig.world.
export function animate(rig, p, st, dt, aimOut) {
  const C = rig.def.clips || rig.data.clips, nb = rig.nb, I = rig.index;   // (the class's own: its tracks over the shared clips)
  // --- smoothed state
  // (crouching on a critically damped spring: the first-order ease went from still to its fastest in one frame - the
  // pelvis jerked at ~140 m/s² - and a body gathers itself and settles. Down in ~0.45 s, as the ease was)
  { const w = CROUCH_W, x = st.crouchT ?? 0, v = st.crouchV ?? 0, h = Math.min(dt, 0.05), tgt = p.crouch && !p.prone ? 1 : 0;
    const nv = (v + h * w * w * (tgt - x)) / (1 + 2 * h * w + h * h * w * w); st.crouchV = nv; st.crouchT = Math.min(1, Math.max(0, x + h * nv)); }
  if (st.slowUp && (p.prone || (st.proneT ?? 0) < 0.02)) st.slowUp = false;   // (revived: getting up slower, main.js)
  st.proneT = smooth(st.proneT ?? 0, p.prone ? 1 : 0, st.slowUp ? REVIVE_UP : 4, dt);
  st.airT = smooth(st.airT ?? 0, p.airborne ? 1 : 0, p.airborne ? 10 : 7, dt);
  st.aimT = smooth(st.aimT ?? 0, p.ads && !p.sprint ? 1 : 0, 8, dt);
  st.sitT = smooth(st.sitT ?? 0, p.seated ? 1 : 0, 10, dt);
  st.mvW = smooth(st.mvW ?? 0, p.mv ? 1 : 0, p.mv ? 18 : 10, dt);
  if (p.mv) { st.mvK = p.mv; st.mvU = p.mvU || 0; }   // (held while it fades out)
  const v = p.speed || 0;
  const vWas = st.v ?? 0;
  st.v = smooth(st.v ?? 0, v, 8, dt);
  // starting and stopping: the trunk leans into a pick-up of pace and back against a stop (st.acc: m/s², smoothed)
  st.acc = smooth(st.acc ?? 0, dt > 1e-4 ? (st.v - vWas) / dt : 0, 6, dt);
  // a stop is braked and a start pushed off (docs/polish-plan.md 1b): a hard slowing from pace bends the knees to take
  // the body's way, harder the harder it stops; a hard pick-up from little pace loads them a moment before the drive.
  // Once each (st.brake: armed again when the pace has settled), played as the landing's dip
  const A = BRAKE, onFoot = !p.airborne && !p.prone && !p.seated && !p.mv;
  const Cl = rig.def.clips || rig.data.clips, upright = onFoot && !p.crouch;
  if (onFoot && !st.brake && st.acc < -A.stop && vWas > A.pace) {
    st.brake = 1;
    if (upright && Cl.brake) st.os = { c: 'brake', t: 0, d: ONE_SHOT.brake };   // (the braking step: the dip is in the clip)
    else { st.land = Math.max(st.landK || 0, Math.min(A.most, -st.acc * A.stopK)); st.landT = 0; }
  } else if (onFoot && !st.brake && st.acc > A.start && vWas < A.slow) {
    st.brake = 1;
    if (upright && Cl.push) st.os = { c: 'push', t: 0, d: ONE_SHOT.push };
    else { st.land = Math.max(st.landK || 0, Math.min(A.most * 0.6, st.acc * A.startK)); st.landT = 0; }
  }
  else if (st.brake && Math.abs(st.acc) < A.settle) st.brake = 0;
  // landing: a fall's speed kept while in the air, then a dip at the knees on touching down that sinks and recovers
  // over ~0.4 s, deeper the harder the landing (st.landK 0..1, played as a share of the crouch)
  if (p.airborne) { st.fallV = Math.min(st.fallV ?? 0, p.vy || 0); st.inAir = true; }
  else if (st.inAir) { st.inAir = false; st.land = Math.min(1, Math.max(0.2, -(st.fallV ?? 0) / 9)); st.landT = 0; st.fallV = 0; }
  if (st.land) { st.landT += dt; const t = st.landT; st.landK = st.land * (t < 0.07 ? t / 0.07 : Math.max(0, 1 - (t - 0.07) / 0.38) ** 2); if (t > 0.45) st.land = st.landK = 0; }
  // turning on the spot: standing still the feet stay planted while the aim turns (the trunk twists to it); past
  // ~32 degrees, or once the aim has settled 20 degrees or more off, the feet step round to it (a couple of short
  // steps from the walk, quicker the further there is to go). Moving, the feet follow the aim at once. st.footYaw is
  // what the root faces. The trunk never turns more than 40 degrees from the feet (TWIST_MAX: 30 of it through the
  // spine, a spine's own range): they had waited until 54 and been dragged only from 74 - the reel measured the
  // shoulders 74 degrees round from the hips on a quarter turn, a corkscrew
  const canPlant = !p.root && !p.seated && !p.prone && !p.swim && !p.mv && !p.airborne && !(p.dead > 0) && !p.clip && (st.v ?? 0) < 0.4;
  const reset = st.footYaw === undefined || !!p.root || !!p.seated || !!p.clip;
  const TS = st.ts || (st.ts = { on: false, j: 0, u: 0, dur: TURN.dur, from: 0, to: 0, k: 0, home: false });
  if (reset || !canPlant) { st.footYaw = reset ? p.yaw : st.footYaw + wrapPi(p.yaw - st.footYaw) * Math.min(1, dt * 12); st.turnStep = false; TS.on = false; }
  else {
    const off = wrapPi(p.yaw - st.footYaw), turning = Math.abs(wrapPi(p.yaw - (st.lastYaw ?? p.yaw))) > dt * 0.35;
    st.aimStill = turning ? 0 : (st.aimStill || 0) + dt;
    if (!st.turnStep && (Math.abs(off) > Math.min(0.56, twistMax(p, off) - 0.05) || (Math.abs(off) > 0.35 && st.aimStill > 0.45))) st.turnStep = true;
    // the turn taken in steps (TURN): each one foot lifted and set down round to the new facing while the other
    // stays where it stands, the root turning with the step, the feet taking turns until the facing is reached and
    // both are home under it (animate's end holds them: rig.footLock)
    if (TS.on) {
      TS.u += dt / TS.dur;
      const e = Math.min(1, TS.u), es = e * e * (3 - 2 * e);
      st.footYaw = TS.from + (TS.to - TS.from) * es;
      if (TS.u >= 1) { TS.on = false; st.footYaw = TS.to; TS.j = 1 - TS.j; }
    }
    if (!TS.on && st.turnStep) {
      const o2 = wrapPi(p.yaw - st.footYaw);
      if (Math.abs(o2) > 0.03 || !TS.home) {   // (another step: on round, or the last foot brought home)
        const big = Math.abs(o2) > 1.4;
        if (TS.k < 0.05) TS.j = o2 > 0 ? TURN.first : 1 - TURN.first;   // (a new turn: the foot on the side it turns to first)
        TS.on = true; TS.u = 0; TS.id = (TS.id || 0) + 1; TS.dur = big ? TURN.fast : TURN.dur; TS.from = st.footYaw;
        TS.to = st.footYaw + Math.sign(o2) * Math.min(Math.abs(o2), TURN.most);
      } else st.turnStep = false;
    }
  }
  st.lastYaw = p.yaw;
  let twist = reset ? 0 : wrapPi(p.yaw - st.footYaw);
  const tMax = twistMax(p, twist);
  if (Math.abs(twist) > tMax) { twist = Math.sign(twist) * tMax; st.footYaw = p.yaw - twist; }   // (a snap turn: the feet carried round with it)
  st.twist = twist;
  // travel direction relative to facing (st.dir, radians: 0 ahead, + to the right, ±π behind): the gaits are blended
  // by it (gaitDirs: ahead, the diagonals, to the side, backing off), each stepping that way with the shoulders square.
  // (The hips used to turn toward the travel and the spine back against them while the forward gait played: 47
  // degrees of twist through the spine at a sideways strafe, and the feet slid sideways)
  const fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw), rx = Math.cos(p.yaw), rz = -Math.sin(p.yaw);
  if (v > 0.4 && (p.vx || p.vz)) {
    const d = Math.atan2(p.vx * rx + p.vz * rz, p.vx * fx + p.vz * fz);
    st.dir = st.dir === undefined ? d : wrapPi(st.dir + wrapPi(d - st.dir) * Math.min(1, dt * 10));
  }
  st.lean = smooth(st.lean ?? 0, Math.max(-0.1, Math.min(0.1, -((p.vx || 0) * rx + (p.vz || 0) * rz) * 0.022)), 5, dt);
  // gait phase: one cycle covers a stride that grows with speed (walk, run and sprint by speed; each band's gaits
  // by the way the soldier travels, gaitDirs), the phase run at the blend's own stride so that a
  // planted foot stays planted
  const landC = (st.landK || 0) * 0.65 * (1 - st.crouchT) * (1 - st.proneT);   // (the landing's dip: a share of the crouch)
  // Going to ground and getting up follow a clip of their own (to_prone: from the crouch onto the knees, the legs out
  // behind, the chest down), a frame of it for each share of the way down (proneT). The lying pose takes over only at
  // its end, and the upright ones give way to it within the first third: cross-faded with the lying pose all the way,
  // the legs hung straight down from hips half-way to the ground and the feet went 36 cm into it
  const tp = st.proneT, TP = C.to_prone, going = !!TP && tp > 0.002 && tp < 0.998;
  // (proneT closes on its end like a spring let go - an eighth of the way in the first frame: the clip's own time eases
  // out of the crouch, tpU, and the upright poses hand over across the first third, or the shins whipped round at 1300 degrees/s)
  const pk = Math.min(1, tp / 0.3), tpU = tp * tp * (3 - 2 * tp);
  const pf = going ? pk * pk * (3 - 2 * pk) : tp, pe = going ? Math.max(0, Math.min(1, (tp - 0.88) / 0.12)) : 1;
  // swimming (p.swim, st.swimT): treading water - slow cycling legs (the walk at half weight over the stance, on a
  // clock of its own, SWIM_POSE.rate) - and leaning into a head-up stroke as he moves (the root, below; the hands:
  // main.js, swimHands)
  st.swimT = smooth(st.swimT ?? 0, p.swim && !(p.dead > 0) ? 1 : 0, 5, dt);
  const swT = st.swimT;
  if (swT > 1e-3) st.swimPh = ((st.swimPh ?? Math.random()) + dt * (SWIM_POSE.rate[0] + SWIM_POSE.rate[1] * Math.min(1, st.v / SWIM_POSE.full))) % 1;
  const sv = st.v, stand = Math.max(0, (1 - st.crouchT) * (1 - pf) - landC) * (1 - swT), cr = (st.crouchT * (1 - pf) + landC) * (1 - swT), pr = going ? pf * pe * pe * (3 - 2 * pe) : tp, prT = pf - pr;
  const wWalk = sv <= 1.6 ? 1 : tri(sv, 0, 1.6, 5.0);
  const wRun = tri(sv, 1.6, 5.0, 7.4), wSpr = sv >= 7.4 ? 1 : tri(sv, 5.0, 7.4, 99);
  const wsum = Math.max(1e-3, wWalk + wRun + wSpr);
  const gW = gaitDirs(C, 'walk', st.dir || 0, _gd.walk), gR = gaitDirs(C, 'run', st.dir || 0, _gd.run), gS = gaitDirs(C, 'sprint', st.dir || 0, _gd.sprint), gC = gaitDirs(C, 'crouch', st.dir || 0, _gd.crouch);
  const stride = (gW.stride * wWalk + gR.stride * wRun + gS.stride * wSpr) / wsum;
  const rate = sv > 0.05 ? sv / Math.max(0.3, stride) : 0;
  const crRate = sv / Math.max(0.3, gC.stride);
  const pnRate = sv / C.crawl.speed / (C.crawl.frames / C.crawl.fps);
  const pace = stand * rate + cr * crRate + pr * pnRate;
  st.phase = ((st.phase ?? Math.random()) + pace * dt) % 1;
  st.clock = (st.clock ?? Math.random() * 8) + dt;
  const still = (clip) => (st.clock / (clip.frames / clip.fps)) % 1;        // the still poses breathe and shift on their own loops
  // a body goes down in its own time (about a second), one of the DEATHS ways (a clip a file lacks: the plain one);
  // the caller's `dead` only fades it in
  if (p.dead > 0) {
    if (!st.deadT) st.deathClip = C[DEATHS[p.deathVar ?? Math.floor(Math.random() * 3)]] || C.death;
    st.deadT = (st.deadT || 0) + dt;
  } else st.deadT = 0;
  // --- blend (p.body: the body bones alone, for a mesh skinned to them - Rig.body)
  // (p.arms: the first-person arms' bones alone, def.armBones - their fingers' grip pass included)
  const armsOnly = !!(p.arms && rig.def.armBones), only = armsOnly ? rig.def.armBones : p.body ? rig.body : null;
  rig.reduced = !!only && !armsOnly; rig.armsOnly = armsOnly;
  rig.loc.fill(0); rig.rot.fill(0);
  const ph = st.phase, k = Math.min(1, sv / 0.6);
  const dead = p.dead || 0, alive = 1 - dead, mvClip = st.mvW > 0.001 && C[MOVE_CLIPS[st.mvK]];
  // a one-shot (the braking step, the push-off: st.os, set above): in over 60 ms, out over its last 30%; the stance
  // blend gives way to it while it plays. Dropped if he leaves his feet, goes down or a move takes over
  let osClip = null, osW = 0, osU = 0;
  if (st.os) {
    const O = st.os; O.t += dt; osU = O.t / O.d;
    if (osU >= 1 || p.airborne || p.prone || p.crouch || p.seated || mvClip || alive < 0.5) st.os = null;
    else { osClip = C[O.c]; osW = osClip ? Math.min(1, O.t / 0.12) * Math.min(1, (1 - osU) / 0.3) : 0; }   // (in over 0.06 s, the trail leg had whipped round at ~1350 deg/s)
  }
  // an action as a clip of its own (docs/polish-plan.md 1e): the knife's stab (p.act 2) and setting something down or
  // kneeling at a casualty (p.act 3) from the act's own timing (p.actU), and an engineer's repair (p.working, a loop at
  // the wrench strokes' phase, p.toolK), each over the stance; the hands stay the IK's (the knife, the thing set down,
  // the wrench). Clips a file lacks: the procedural lean and bow below, the crouch for the work
  const AC = p.act === 2 ? C.stab : p.act === 3 ? C.place : null, acU = p.actU || 0;
  const acW = AC && alive > 0.5 && !p.seated && !p.prone && !mvClip ? Math.max(0, Math.min(1, acU / 0.08, (1 - acU) / 0.12)) : 0;
  st.workT = smooth(st.workT ?? 0, p.working && C.repair && !p.seated && !p.prone && alive > 0.5 ? 1 : 0, 6, dt);
  const wkT = C.repair ? st.workT : 0;
  const free = (mvClip ? 1 - st.mvW : 1) * (1 - osW) * (1 - acW) * (1 - wkT);
  const ground = (1 - st.airT) * alive * (1 - st.sitT) * free;
  if (p.clip && C[p.clip]) sampleInto(rig, C[p.clip], p.clipU || 0, 1, null, only);   // dev (the model lab): one clip alone at 0..1 of its length
  else {
  sampleInto(rig, C.idle, still(C.idle), ground * stand * (1 - k) * (1 - st.aimT), null, only);
  sampleInto(rig, C.aim, still(C.aim), ground * stand * (1 - k) * st.aimT, null, only);
  if (swT > 1e-3) { sampleInto(rig, C.idle, still(C.idle), ground * swT * (1 - SWIM_POSE.legs), null, only); sampleInto(rig, C.walk, st.swimPh, ground * swT * SWIM_POSE.legs, null, only); }
  // (the walk, run and sprint written out: a loop over [[g, w], ...] made four arrays and an iterator a soldier a frame)
  const gk = ground * stand * k / wsum;
  let w = gk * wWalk; if (w > 1e-4) { sampleInto(rig, gW.c[0], ph, w * gW.w[0], null, only); sampleInto(rig, gW.c[1], ph, w * gW.w[1], null, only); }
  w = gk * wRun; if (w > 1e-4) { sampleInto(rig, gR.c[0], ph, w * gR.w[0], null, only); sampleInto(rig, gR.c[1], ph, w * gR.w[1], null, only); }
  w = gk * wSpr; if (w > 1e-4) { sampleInto(rig, gS.c[0], ph, w * gS.w[0], null, only); sampleInto(rig, gS.c[1], ph, w * gS.w[1], null, only); }
  const kc = Math.min(1, sv / 0.5);
  sampleInto(rig, C.crouch, still(C.crouch), ground * cr * (1 - kc), null, only);
  sampleInto(rig, gC.c[0], ph, ground * cr * kc * gC.w[0], null, only);
  sampleInto(rig, gC.c[1], ph, ground * cr * kc * gC.w[1], null, only);
  const kp = Math.min(1, sv / 0.3);
  if (prT > 1e-4) sampleInto(rig, TP, tpU, ground * prT, null, only);
  sampleInto(rig, C.prone, still(C.prone), ground * pr * (1 - kp), null, only);
  sampleInto(rig, C.crawl, ph, ground * pr * kp, null, only);
  // the parachute (p.chute, st.chuteT): hanging in the harness - the stance with a third of the seat's, the legs
  // hanging a little forward - and falling free (p.freefall, st.fallT): spread out belly down, the prone pose in the air
  const chT = st.chuteT = smooth(st.chuteT ?? 0, p.chute ? 1 : 0, p.chute ? 4 : 6, dt), ffT = st.fallT = smooth(st.fallT ?? 0, p.freefall ? 1 : 0, p.freefall ? 3 : 6, dt);
  const airW = Math.max(0, 1 - chT - ffT);
  sampleInto(rig, C.jump, Math.max(0, Math.min(1, 0.45 - (p.vy || 0) * 0.07)), st.airT * alive * (1 - st.sitT) * free * airW, null, only);
  if (chT > 1e-3) { const w = chT * alive * free; sampleInto(rig, C.idle, still(C.idle), w * (1 - CHUTE_POSE.seat), null, only); if (C.sit) sampleInto(rig, C.sit, 0, w * CHUTE_POSE.seat, null, only); }
  if (ffT > 1e-3 && C.prone) sampleInto(rig, C.prone, 0, ffT * alive * free, null, only);
  if (mvClip) sampleInto(rig, mvClip, Math.min(1, st.mvU), st.mvW * alive * (1 - st.sitT), null, only);
  if (acW > 1e-3) sampleInto(rig, AC, Math.min(0.999, acU), acW * alive * (1 - st.sitT), null, only);
  if (wkT > 1e-3) sampleInto(rig, C.repair, (p.toolK || 0) % 1, wkT * alive * (1 - st.sitT), null, only);
  if (osClip && osW > 1e-3) sampleInto(rig, osClip, osU, osW * alive * (1 - st.sitT), null, only);
  const sit = p.drive && C.drive ? C.drive : C.sit;
  sampleInto(rig, sit, still(sit), st.sitT * alive, null, only);
  if (dead > 0) { const dc = st.deathClip || C.death; st.deathU = Math.min(1, st.deadT / (0.95 * dc.frames / 40)); sampleInto(rig, dc, st.deathU, dead, null, only); }   // (0.95 s for a 40-frame clip, the others in proportion)
  }
  // fingers: grip pose on top of everything (weights there are zero in every other clip; a body mesh has it baked in)
  if (!only || armsOnly) {
    if (!rig.fingerMask) { rig.fingerMask = rig.def.bones.map((b) => /^(index|middle|ring|pinky|thumb)/.test(b.name)); rig.fingers = Int16Array.from(rig.fingerMask.flatMap((f, i) => (f ? [i] : []))); }
    for (let k = 0, F = rig.fingers; k < F.length; k++) { const i = F[k], a = i * 3, b = i * 4; rig.loc[a] = rig.loc[a + 1] = rig.loc[a + 2] = 0; rig.rot[b] = rig.rot[b + 1] = rig.rot[b + 2] = rig.rot[b + 3] = 0; }
    sampleInto(rig, C.grip, 0, 1, rig.fingerMask);
    // a hand opened (p.openR / openL 0..1: cupped round a grenade, spread as it's thrown): its fingers eased from
    // the grip toward their rest pose, which is the flat hand (the quats are normalised below)
    for (let h = 0; h < 2; h++) {
      const o = (h ? p.openL : p.openR) || 0, side = h ? 'l' : 'r';
      if (o <= 0.001) continue;
      const F = (rig.fingerSide ||= { l: rig.fingers.filter((i) => rig.def.bones[i].name.endsWith('_l')), r: rig.fingers.filter((i) => rig.def.bones[i].name.endsWith('_r')) })[side];
      for (let k = 0; k < F.length; k++) { const b = F[k] * 4, R = rig.rot; R[b] *= 1 - o; R[b + 1] *= 1 - o; R[b + 2] *= 1 - o; R[b + 3] = R[b + 3] * (1 - o) + o; }
    }
  }
  // normalise quats (bones no clip touched stay at identity)
  for (let k = 0, R = rig.rot, n = only ? only.length : nb; k < n; k++) {
    const i = only ? only[k] : k, o = i * 4, l = Math.sqrt(R[o] * R[o] + R[o + 1] * R[o + 1] + R[o + 2] * R[o + 2] + R[o + 3] * R[o + 3]);
    if (l < 1e-6) { R[o] = R[o + 1] = R[o + 2] = 0; R[o + 3] = 1; }
    else { const k = 1 / l; R[o] *= k; R[o + 1] *= k; R[o + 2] *= k; R[o + 3] *= k; }
  }
  if (rig.hasFace && !p.noFace && !only) animateFace(rig, p, st, dt);
  // --- forward kinematics
  const root = rig.tmp;
  const backOff = st.proneT * 0.62 * (1 - dead);           // lying down the body extends forward from the hips: keep the head over the player
  if (p.root) root.set(p.root);   // a root given whole: first-person arms fixed to the camera, a rider tilted with the vehicle
  else {
    // (swimming: the body leaned forward about a point at the chest, SWIM_POSE.pivot m up, which the sim holds at the
    // surface - the head stays out and the legs swing back - more the faster he swims)
    // (the parachute: leaning back a little in the harness; falling free, the prone pose raised to the body's middle)
    const a = st.swimA = swT * (SWIM_POSE.lean[0] + SWIM_POSE.lean[1] * Math.min(1, sv / SWIM_POSE.full)) * (1 - dead) - (st.chuteT || 0) * CHUTE_POSE.lean, h = SWIM_POSE.pivot;
    const sa = Math.sin(a), up = h * (1 - Math.cos(a)) + (st.fallT || 0) * CHUTE_POSE.fallUp, yw = p.yaw - twist;
    mat4.compose(root, p.x - fx * backOff + Math.sin(yw) * h * sa, p.y + up, p.z - fz * backOff + Math.cos(yw) * h * sa, yw, -a, 0, 1, 1, 1);
  }
  const bones = rig.def.bones;
  const T = rig.tmp2, Rm = rig.R;
  // (the trunk's procedural layers, hoisted: the same for every bone)
  const body = alive * (1 - st.proneT) * (1 - st.sitT), pitch = (p.pitch || 0) * alive * (1 - st.proneT * 0.5);
  const iPel = I.pelvis, iS1 = I.spine_01, iS2 = I.spine_02, iS3 = I.spine_03, iNeck = I.neck_01, iHead = I.head;
  // the layers on top of the clips, worked out once (all about world axes through each bone):
  // - twist: the feet planted, the trunk turned to the aim (pelvis 0.25, the spine 0.2 / 0.25 / 0.3: their sum is the whole)
  // - acc: leaning into a start, back against a stop
  // - flinch (p.flinch 0..1, p.flinchX / Z the way the hit pushes, p.flinchSide its turn): the chest knocked back and
  //   round, the head lagging, a little give at the knees (st.landK's dip)
  // - act (p.act: 1 throw, 2 knife, 3 set down; p.actU 0..1): a throw's wind-up (turned away, leaning back) and release
  //   (turned through, leaning in); the knife's lunge; setting a mine down, bowed over
  const accLean = Math.max(-0.2, Math.min(0.17, -(st.acc || 0) * 0.02)) * body;   // (±0.13 / 0.11 at 0.016 a m/s² had read as no lean at all on the reel's stop)
  // - life (lifeLayer): what a body does on top of any clip because it's a body - the trunk folding a little under each
  //   footfall, the shoulders turning against the hips, sway over the standing foot, breath, a head that leads a turn,
  //   no two strides alike; and for whoever holds the weapon (st.life.gun*: main.js lays them on the aim) its weight
  if (p.unseen && st.life) st.life.yaw = p.yaw;   // (kept up while unseen: back in view, its turn is measured from here, not from where it was last seen)
  const life = !p.root && !p.arms && !p.seated && !p.clip && !p.unseen && alive > 0.5 && globalThis.BF?.life !== false ? lifeLayer(st, p, dt, body, k) : null;   // (BF.life = false: without it, to compare; p.unseen: a soldier drawn into the shadows alone, whose breath and sway nobody sees)
  const fl = (p.flinch || 0) * alive, flx = p.flinchX || 0, flz = p.flinchZ || 0, flS = (p.flinchSide || 0) * fl;
  // - duck (p.duck 0..1, main.js nearMiss): a round passing close - the trunk and head bowed, the head turned away
  //   from the side it passed (p.duckSide +1: his right), and a dip at the knees (st.landK's, as a landing's)
  const dk = (p.duck || 0) * alive * (1 - st.proneT) * (1 - (st.sitT || 0)), dkS = (p.duckSide || 0) * dk;
  if (p.duckAt !== undefined && p.duckAt !== st.duckSeen) { st.duckSeen = p.duckAt; if (alive > 0.5 && !st.proneT) { st.land = Math.max(st.landK || 0, (p.duck || 0.5) * 0.35 + 0.15); st.landT = 0; } }
  let actYaw = 0, actPitch = 0;
  if (p.act && alive > 0.5) {
    const u = p.actU || 0;
    if (p.act === 1) {   // throw: wind-up to 0.3, release at ~0.42, follow-through to 0.7, back
      const wind = u < 0.3 ? Math.sin(u / 0.3 * Math.PI / 2) : u < 0.45 ? 1 - (u - 0.3) / 0.15 * 2 : u < 0.7 ? -1 : -1 + (u - 0.7) / 0.3;
      actYaw = -0.55 * wind; actPitch = u < 0.3 ? 0.18 * wind : u < 0.7 ? -0.28 * Math.sin((u - 0.3) / 0.4 * Math.PI) : 0;
    } else if (p.act === 2 && !C.stab) {   // knife: a short lunge, turned into the stab (the stab clip's, where there is one)
      const e = Math.sin(Math.min(1, u * 1.6) * Math.PI);
      actYaw = 0.3 * e; actPitch = -0.32 * e;
    } else if (p.act === 3 && !C.place) {   // setting something down: bowed over it (the place clip's, where there is one)
      const e = Math.sin(Math.min(1, u) * Math.PI);
      actPitch = -0.75 * e;
    }
    actYaw *= body; actPitch *= body;
  }
  const cheek = p.blade ? (p.cheek || 0) * (st.aimT || 0) * body : 0;
  for (let k = 0, n = only ? only.length : nb; k < n; k++) {   // (the body's list is in bone order too: parents first)
    const i = only ? only[k] : k;
    fromRT(Rm, rig.rot, i * 4, rig.loc, i * 3);
    mul(T, bones[i].local, Rm);
    if (bones[i].parent < 0) mul(rig.world[i], root, T); else mul(rig.world[i], rig.world[bones[i].parent], T);
    if (i > iHead && i > iNeck && i > iS3 && i > iPel) continue;   // (the layers below touch only the trunk and head)
    // the trunk leans into a sidestep, and rocks back under recoil
    if (i === iS1 && st.lean) preRotateWorld(rig, i, fx, 0, fz, st.lean * body);
    // leaning round a corner (p.leanSide -1..1, LEAN): the spine bends to that side, most low down, the head kept nearer level
    if (p.leanSide && (i === iS1 || i === iS2 || i === iS3 || i === iNeck)) preRotateWorld(rig, i, fx, 0, fz, -p.leanSide * body * (i === iS1 ? 0.34 : i === iS2 ? 0.26 : i === iS3 ? 0.16 : -0.15));
    if (i === iS3 && p.recoil) preRotateWorld(rig, i, rx, 0, rz, p.recoil * 0.035 * alive);
    if (twist) preRotateWorld(rig, i, 0, 1, 0, twist * (i === iPel ? 0.25 : i === iS1 ? 0.2 : i === iS2 ? 0.25 : i === iS3 ? 0.3 : 0));
    // holding a long gun the shoulders turn a little toward it (p.blade, radians: + the left shoulder forward), spread
    // over the whole spine: the left hand reaches the handguard across the chest, which square on it could not
    if (p.blade && (i === iS1 || i === iS2 || i === iS3)) preRotateWorld(rig, i, 0, 1, 0, -p.blade * body * (i === iS1 ? 0.3 : 0.35));
    // (and the head turned back, so he looks where he faces, not where his chest does: 13 degrees off it, aiming)
    if (p.blade && (i === iNeck || i === iHead)) preRotateWorld(rig, i, 0, 1, 0, p.blade * body * 0.5);
    // (aimed, the cheek down on the stock: the neck forward and over to the right, the face kept level and ahead; models.js SHOULDER.cheek)
    if (cheek > 0.002 && (i === iNeck || i === iHead)) { preRotateWorld(rig, i, rx, 0, rz, cheek * (i === iNeck ? -0.42 : 0.34)); preRotateWorld(rig, i, fx, 0, fz, cheek * (i === iNeck ? 0.2 : 0.06)); }
    if (accLean && (i === iS1 || i === iS2)) preRotateWorld(rig, i, rx, 0, rz, accLean * 0.5);
    if (life) {
      if (i === iS1 || i === iS2) { preRotateWorld(rig, i, rx, 0, rz, life.fold * 0.5); preRotateWorld(rig, i, fx, 0, fz, life.sway * 0.5); }
      else if (i === iS3) preRotateWorld(rig, i, 0, 1, 0, life.counter);
      else if (i === iNeck) preRotateWorld(rig, i, rx, 0, rz, -life.fold * 0.45);          // (the head keeps its own level: half the trunk's nod taken back out)
      else if (i === iHead) { preRotateWorld(rig, i, rx, 0, rz, -life.fold * 0.35 + life.nod); preRotateWorld(rig, i, 0, 1, 0, life.lead - life.counter * 0.6); }
    }
    if (actYaw && (i === iS1 || i === iS2 || i === iS3)) preRotateWorld(rig, i, 0, 1, 0, actYaw * (i === iS3 ? 0.4 : 0.3));
    if (actPitch && (i === iS1 || i === iS2 || i === iS3)) preRotateWorld(rig, i, rx, 0, rz, actPitch * (i === iS1 ? 0.45 : i === iS2 ? 0.35 : 0.2));
    if (dk > 0.002) {
      if (i === iS2 || i === iS3) preRotateWorld(rig, i, rx, 0, rz, -dk * (i === iS2 ? 0.09 : 0.12));
      else if (i === iNeck) preRotateWorld(rig, i, rx, 0, rz, -dk * 0.16);
      else if (i === iHead) { preRotateWorld(rig, i, rx, 0, rz, -dk * 0.12); preRotateWorld(rig, i, 0, 1, 0, dkS * 0.3); }
    }
    if (fl > 0.002) {
      // (about the axis that tips the top of the bone along the push: up x push)
      if (i === iS2 || i === iS3) preRotateWorld(rig, i, flz, 0, -flx, fl * (i === iS2 ? 0.16 : 0.12));
      if (i === iS3) preRotateWorld(rig, i, 0, 1, 0, flS * 0.32);
      if (i === iHead) preRotateWorld(rig, i, flz, 0, -flx, -fl * 0.1);
    }
    if (st.swimA > 1e-3 && (i === iNeck || i === iHead)) preRotateWorld(rig, i, rx, 0, rz, st.swimA * (i === iNeck ? 0.45 : 0.4));   // (swimming: the head held up out of the lean)
    // aim pitch: spread over the chest, neck and head (about the soldier's right axis)
    const share = i === iS2 ? 0.22 : i === iS3 ? 0.28 : i === iNeck ? 0.2 : i === iHead ? 0.3 : 0;
    if (share) preRotateWorld(rig, i, rx, 0, rz, pitch * share);
  }
  // a one-shot's planted feet held where they came down (footIK reads rig.footLock): the clips play in place while
  // the sim moves him at whatever pace he's slowing from or picking up, so keyed angles alone left the planted foot
  // sliding (the reel: 158 cm/s). Each foot's window of its clip (ONE_SHOT_PLANT) records the foot's place on its
  // first frame and holds it, eased in and out
  const FL = rig.footLock || (rig.footLock = [{ k: 0 }, { k: 0 }]), win = osClip && osW > 0 ? ONE_SHOT_PLANT[st.os?.c] : null;
  const locks = st.locks || (st.locks = [{ on: false, x: 0, z: 0 }, { on: false, x: 0, z: 0 }]);
  // turning on the spot (st.ts): the standing foot held where it was set down, the stepping one carried from there to
  // its place under the new facing in an arc, lifted TURN.lift at the middle; once the turn is done both are home
  // and the hold eases off
  const turnOn = !win && TS && (TS.on || st.turnStep) && !(p.dead > 0);
  TS && (TS.k = Math.max(0, Math.min(1, TS.k + (turnOn ? dt / 0.08 : -dt / 0.15))));
  if (!win && TS && TS.k > 0) {
    const tl = st.tlocks || (st.tlocks = [{ x: 0, z: 0, sx: 0, sz: 0 }, { x: 0, z: 0, sx: 0, sz: 0 }]);
    let home = true;
    for (let j = 0; j < 2; j++) {
      const W = rig.world[I[j ? 'foot_r' : 'foot_l']], T = tl[j], F = FL[j];
      if (TS.fresh !== false) { T.x = W[12]; T.z = W[14]; }   // (a turn starting: each foot from where it stands)
      if (TS.on && TS.j === j) {
        if (T.su !== TS.id) { T.sx = T.x; T.sz = T.z; T.su = TS.id; }   // (the step's start)
        const e = Math.min(1, TS.u), es = e * e * (3 - 2 * e);
        T.x = T.sx + (W[12] - T.sx) * es; T.z = T.sz + (W[14] - T.sz) * es;
        F.lift = TURN.lift * Math.sin(Math.PI * e) * (TS.dur === TURN.fast ? 1.3 : 1);
      } else F.lift = 0;
      if (Math.hypot(T.x - W[12], T.z - W[14]) > TURN.home) home = false;
      F.x = T.x; F.z = T.z; F.k = TS.k;
    }
    TS.home = home; TS.fresh = false;
    if (TS.k <= 0) TS.fresh = true;
    return rig.world;
  }
  if (TS) TS.fresh = true;
  for (let j = 0; j < 2; j++) {
    const w = win && win[j], L = locks[j], F = FL[j];
    if (!w || osU < w[0] || osU > w[1]) { L.on = false; F.k = 0; F.lift = 0; continue; }
    const fi = I[j ? 'foot_r' : 'foot_l'], W = rig.world[fi];
    if (!L.on) { L.on = true; L.x = W[12]; L.z = W[14]; }
    // (given way once the hips are well past it: still travelling, he'd have stretched the leg out behind him, the
    // thigh 36 degrees back)
    const Pw = rig.world[I.pelvis], far = Math.hypot(L.x - Pw[12], L.z - Pw[14]);
    F.x = L.x; F.z = L.z; F.k = osW * Math.min(1, (osU - w[0]) / 0.08, (w[1] - osU) / 0.08 + (w[1] >= 1 ? 1 : 0)) * Math.max(0, Math.min(1, (0.5 - far) / 0.12));
  }
  return rig.world;
}

// ---- the layer of life (docs/polish-plan.md, "The broad view"; figures: docs/human-motion.md). The clips carry the
// legs and the hips; this is everything else a living body adds, worked out once a soldier a frame from its speed, its
// stride's phase and its own slow clocks, the same for every clip. All of it is for whoever looks at the soldier: none
// of it is the player's aim, which stays exactly theirs in their own view.
//   fold     the trunk tips forward as each foot takes the weight and comes back (twice a stride), radians (- forward)
//   counter  the shoulders turn against the hips' swing (once a stride): less with a long gun in both hands than
//            with free arms, but never none
//   sway     the trunk leans over the standing foot; standing still, the slow sway of someone keeping their balance
//   nod      the head's own small lag;  lead: the head turns into a turn before the body has got there
//   gunP / gunY / gunZ  the weapon's weight, for main.js: it dips and rises a beat behind the trunk at each footfall,
//            trails a turn and swings past it (a spring), wanders off the aim and is brought back, rides the breath
//   low      0..1: carried at the low ready (nothing to shoot at this second) - the muzzle down and across, up to the
//            shoulder at once to aim or fire, down again a moment after
//   wind     0..1: out of breath after sprinting - deeper, faster breathing, a looser hold
const TAU = Math.PI * 2;
function lifeLayer(st, p, dt, body, k) {
  const L = st.life || (st.life = { s: Math.random() * 1000, wind: 0, hot: 0, low: 1, wy: 0, wyv: 0, wp: 0, wpv: 0, yaw: p.yaw, breath: Math.random() * TAU, bias: Math.random() - 0.5,
    fold: 0, counter: 0, sway: 0, nod: 0, lead: 0, gunP: 0, gunY: 0, gunZ: 0 });
  const sv = st.v || 0, t = (st.clock || 0) + L.s, ph = st.phase || 0, up = body, mv = k * up;
  // slow noise: three sines that never line up, -1..1 (its own for each soldier: L.s)
  const n = (f, o) => (Math.sin(t * f + o) + 0.6 * Math.sin(t * f * 1.93 + o * 2.1 + 1.3) + 0.4 * Math.sin(t * f * 3.17 + o * 0.7 + 4.1)) * 0.5;
  // out of breath: builds over ~6 s of sprinting, goes in ~12
  const sprinting = sv > 6.2;
  L.wind = Math.max(0, Math.min(1, L.wind + dt * (sprinting ? 1 / 6 : -1 / 12)));
  L.breath = (L.breath + dt * TAU * (0.25 + 0.45 * L.wind)) % TAU;   // 15 breaths a minute at rest, ~40 winded
  const breath = Math.sin(L.breath) * (1 + 1.8 * L.wind);
  // a stride is never the last one over again: its reach varies a tenth, and each soldier favours a side a little
  const vary = 1 + 0.1 * n(0.83, 1.7), pace = Math.min(1.5, sv / 4);
  const foot = Math.sin(2 * TAU * (ph - 0.06)), step = Math.sin(TAU * (ph - 0.2)), lean = 1 + L.bias * 0.3 * Math.sign(step);
  L.fold = -mv * (0.01 + 0.02 * pace) * vary * Math.max(-0.5, foot) + up * (0.006 * breath + 0.008 * n(0.31, 0.4) * (1 - k));
  L.counter = mv * (0.035 + 0.05 * pace) * (p.blade ? 0.7 : 1) * vary * lean * Math.sin(TAU * (ph - 0.2) - Math.PI / 2);
  L.sway = mv * 0.035 * lean * step + up * (1 - k) * (0.012 * n(0.23, 2.9) + 0.006 * n(0.71, 5.3));
  L.nod = up * (0.01 * n(0.47, 7.7) + 0.004 * breath);
  // the head leads a turn; the weapon trails it and swings a little past (a spring let go: ~2.6 Hz, half damped)
  const w = dt > 1e-4 ? wrapPi(p.yaw - L.yaw) / dt : 0; L.yaw = p.yaw;
  L.lead += (Math.max(-0.22, Math.min(0.22, w * 0.07)) * up - L.lead) * Math.min(1, dt * 9);
  const tgtY = Math.max(-0.2, Math.min(0.2, -w * 0.05)), tgtP = Math.max(-0.1, Math.min(0.1, (st.acc || 0) * 0.006));
  // (worked out exactly for the time gone by, however long: a soldier far off or out of view is posed only 2.5-7.5 times
  // a second on a phone or tablet. Stepped three times a pose, the spring gained on itself past ~0.23 s between poses:
  // within a second the gun and the arms on it spun, on and on after he'd come near, and in the end were not a number: gone)
  springTo(L, 'wy', 'wyv', tgtY, dt, 260, 16); springTo(L, 'wp', 'wpv', tgtP, dt, 260, 16);
  // low ready: up when aiming, firing or reloading and for a moment after (hot: set by whoever knows a shot was fired)
  if (p.ads || p.recoil > 0.05 || p.act) L.hot = 1.4; else L.hot -= dt;
  const want = L.hot > 0 || p.prone ? 0 : 1;
  L.low += (want - L.low) * Math.min(1, dt * (want ? 3 : 14));   // (up in a snap, down at ease)
  // the weapon: a beat behind the trunk at each footfall, wandering off the aim (more at the low ready, moving and
  // winded; least aimed and still), and on the breath
  const loose = (0.35 + 0.65 * L.low) * (1 + 1.5 * L.wind) * (1 + 0.6 * k);
  const bounce = mv * (0.014 + 0.03 * pace) * (1 - 0.5 * (st.crouchT || 0)) * vary * Math.sin(2 * TAU * (ph - 0.06) - 0.9);
  L.gunP = -bounce + L.wp + 0.011 * loose * n(0.9, 3.3) + 0.0035 * breath;
  L.gunY = L.wy + 0.012 * loose * n(0.67, 9.1) + mv * 0.02 * step;
  L.gunZ = -mv * (0.006 + 0.012 * pace) * Math.sin(2 * TAU * (ph - 0.06) - 0.5) + 0.002 * breath;
  return L;
}

// rotate bone i's world matrix about a world axis through its own origin (children are computed after, so they follow)
const _r = M(), _w = M();
function preRotateWorld(rig, i, ax, ay, az, ang) {
  if (Math.abs(ang) < 1e-5) return;
  const W = rig.world[i];
  const l = Math.sqrt(ax * ax + ay * ay + az * az); ax /= l; ay /= l; az /= l;
  const s = Math.sin(ang), c = Math.cos(ang), t = 1 - c;
  _r[0] = t * ax * ax + c; _r[1] = t * ax * ay + s * az; _r[2] = t * ax * az - s * ay; _r[3] = 0;
  _r[4] = t * ax * ay - s * az; _r[5] = t * ay * ay + c; _r[6] = t * ay * az + s * ax; _r[7] = 0;
  _r[8] = t * ax * az + s * ay; _r[9] = t * ay * az - s * ax; _r[10] = t * az * az + c; _r[11] = 0;
  _r[12] = _r[13] = _r[14] = 0; _r[15] = 1;
  const px = W[12], py = W[13], pz = W[14];
  W[12] = W[13] = W[14] = 0;
  mul(W, _r, W);   // (in place: mat4.multiply is alias-safe)
  W[12] = px; W[13] = py; W[14] = pz;
}

// bone i and everything under it turned rigidly about a world axis through i's origin (whatever posed them: the
// clips, the ragdoll)
function rotateSubtree(rig, i, ax, ay, az, ang) {
  if (Math.abs(ang) < 1e-5) return;
  const l = Math.sqrt(ax * ax + ay * ay + az * az); if (l < 1e-6) return;
  ax /= l; ay /= l; az /= l;
  const s = Math.sin(ang), c = Math.cos(ang), t = 1 - c, R = _w;
  R[0] = t * ax * ax + c; R[1] = t * ax * ay + s * az; R[2] = t * ax * az - s * ay; R[3] = 0;
  R[4] = t * ax * ay - s * az; R[5] = t * ay * ay + c; R[6] = t * ay * az + s * ax; R[7] = 0;
  R[8] = t * ax * az + s * ay; R[9] = t * ay * az - s * ax; R[10] = t * az * az + c; R[11] = 0;
  R[12] = R[13] = R[14] = 0; R[15] = 1;
  const P = rig.world[i], px = P[12], py = P[13], pz = P[14], list = descendants(rig, i);
  for (let k = -1; k < list.length; k++) {
    const W = rig.world[k < 0 ? i : list[k]], x = W[12] - px, y = W[13] - py, z = W[14] - pz;
    W[12] = W[13] = W[14] = 0; mul(W, R, W);
    W[12] = px + R[0] * x + R[4] * y + R[8] * z; W[13] = py + R[1] * x + R[5] * y + R[9] * z; W[14] = pz + R[2] * x + R[6] * y + R[10] * z;
  }
}
// The wounded (docs/polish-plan.md 1e): inside the revive window a body isn't a corpse yet. Over whatever posed it
// (the fall, the ragdoll), worked out a soldier a frame from the time since he fell (t) and his own seed: laboured
// breath through the chest, the head rolling slowly side to side, now and then a hand raised off the ground (the
// upper arm swung up toward the sky, the elbow bent after it; the arms in turn) and a knee drawn up, weaker as the
// window runs on. k: how much (eased in after the fall, out at the window's end)
const REVIVE_UP = 1.8;   // (1/s: a revived soldier getting up off the ground, against 4 for getting up from prone)
// the pose a moment ago (from, a Float32Array of nb x 16 kept by the caller) laid over the pose now by k (1: all of
// it): each bone's place eased and its turn slerped - a revived body handed from where it lay to getting up
const _qa = [0, 0, 0, 1], _qb = [0, 0, 0, 1];
function m2q(m, o, q) {
  const a = m[o], b = m[o + 5], c = m[o + 10], t = a + b + c;
  if (t > 0) { const s = 0.5 / Math.sqrt(t + 1); q[3] = 0.25 / s; q[0] = (m[o + 6] - m[o + 9]) * s; q[1] = (m[o + 8] - m[o + 2]) * s; q[2] = (m[o + 1] - m[o + 4]) * s; }
  else if (a > b && a > c) { const s = 2 * Math.sqrt(1 + a - b - c); q[3] = (m[o + 6] - m[o + 9]) / s; q[0] = 0.25 * s; q[1] = (m[o + 4] + m[o + 1]) / s; q[2] = (m[o + 8] + m[o + 2]) / s; }
  else if (b > c) { const s = 2 * Math.sqrt(1 + b - a - c); q[3] = (m[o + 8] - m[o + 2]) / s; q[0] = (m[o + 4] + m[o + 1]) / s; q[1] = 0.25 * s; q[2] = (m[o + 9] + m[o + 6]) / s; }
  else { const s = 2 * Math.sqrt(1 + c - a - b); q[3] = (m[o + 1] - m[o + 4]) / s; q[0] = (m[o + 8] + m[o + 2]) / s; q[1] = (m[o + 9] + m[o + 6]) / s; q[2] = 0.25 * s; }
  return q;
}
export function blendFromPose(rig, from, k) {
  if (k <= 0) return;
  for (let i = 0; i < rig.nb; i++) {
    const W = rig.world[i], o = i * 16;
    m2q(from, o, _qa); m2q(W, 0, _qb);
    let d = _qa[0] * _qb[0] + _qa[1] * _qb[1] + _qa[2] * _qb[2] + _qa[3] * _qb[3];
    const sg = d < 0 ? -1 : 1; d *= sg;
    let x = _qb[0] + (_qa[0] * sg - _qb[0]) * k, y = _qb[1] + (_qa[1] * sg - _qb[1]) * k, z = _qb[2] + (_qa[2] * sg - _qb[2]) * k, w = _qb[3] + (_qa[3] * sg - _qb[3]) * k;
    const l = Math.sqrt(x * x + y * y + z * z + w * w) || 1; x /= l; y /= l; z /= l; w /= l;   // (nlerp: near enough over a third of a second)
    W[0] = 1 - 2 * (y * y + z * z); W[1] = 2 * (x * y + z * w); W[2] = 2 * (x * z - y * w);
    W[4] = 2 * (x * y - z * w); W[5] = 1 - 2 * (x * x + z * z); W[6] = 2 * (y * z + x * w);
    W[8] = 2 * (x * z + y * w); W[9] = 2 * (y * z - x * w); W[10] = 1 - 2 * (x * x + y * y);
    W[12] += (from[o + 12] - W[12]) * k; W[13] += (from[o + 13] - W[13]) * k; W[14] += (from[o + 14] - W[14]) * k;
  }
}
export const WOUNDED = { breath: 0.05, rate: 0.6, head: 0.32, headRate: 0.19, reach: 0.8, elbow: 0.7, every: 4.6, knee: 0.45, kneeEvery: 7.3, fade: 0.55 };
const _wv = [0, 0, 0];
function raise(rig, a, b, ang) {   // bone a's subtree swung so a -> b turns toward the sky by ang
  const A = rig.world[a], B = rig.world[b];
  _wv[0] = B[12] - A[12]; _wv[2] = B[14] - A[14];
  rotateSubtree(rig, a, -_wv[2], 0, _wv[0], ang);   // (about the bone's way crossed with up: the turn takes it toward the sky)
}
const wBump = (u, rise, hold, fall) => (u < 0 ? 0 : u < rise ? (u /= rise, u * u * (3 - 2 * u)) : u < rise + hold ? 1 : u < rise + hold + fall ? (u = 1 - (u - rise - hold) / fall, u * u * (3 - 2 * u)) : 0);
export function woundedLayer(rig, k, t, seed) {
  const I = rig.index, W = WOUNDED, weak = 1 - W.fade * Math.min(1, t / 10);
  const S2 = rig.world[I.spine_02];
  rotateSubtree(rig, I.spine_02, S2[0], S2[1], S2[2], W.breath * k * Math.sin(t * Math.PI * 2 * W.rate) * weak);
  const N = rig.world[I.neck_01];
  rotateSubtree(rig, I.neck_01, N[4], N[5], N[6], W.head * k * Math.sin(t * Math.PI * 2 * W.headRate + seed * 1.7));
  const ra = (t + seed * 3.1) / W.every, side = (Math.floor(ra) + seed) & 1 ? 'l' : 'r', b = wBump((ra % 1) * W.every - 0.4, 0.7, 0.6, 1.1) * k * weak;
  if (b > 0.002) { raise(rig, I['upperarm_' + side], I['lowerarm_' + side], W.reach * b); raise(rig, I['lowerarm_' + side], I['hand_' + side], W.elbow * b); }
  const rk = (t + seed * 1.7) / W.kneeEvery, leg = (Math.floor(rk) + seed + 1) & 1 ? 'l' : 'r', c = wBump((rk % 1) * W.kneeEvery - 2, 0.9, 1.2, 1.3) * k * weak;
  if (c > 0.002) { raise(rig, I['thigh_' + leg], I['calf_' + leg], W.knee * c); raise(rig, I['calf_' + leg], I['foot_' + leg], -W.knee * 1.3 * c); }
}

// the descendants of bone `from` in bone order (parents before children), leaving out those under `skip`'s children
// (skip itself kept): worked out once per rig
function descendants(rig, from, skip = -1) {
  const key = from * 1000 + skip + 1, D = (rig.desc ||= new Map());
  let list = D.get(key);
  if (!list) {
    const bones = rig.def.bones, out = [];
    const under = (i, r) => { for (let a = bones[i].parent; a >= 0; a = bones[a].parent) if (a === r) return true; return false; };
    for (let i = from + 1; i < rig.nb; i++) if (under(i, from) && !(skip >= 0 && under(i, skip))) out.push(i);
    D.set(key, list = Int16Array.from(out));
  }
  return list;
}
// re-run FK for the descendants of bone `from` after its world matrix changed (not those under `skip`: they are
// worked out again later anyway - the arm IK's hand and fingers)
function refreshChildren(rig, from, skip = -1) {
  const bones = rig.def.bones, T = rig.tmp2, Rm = rig.R, list = descendants(rig, from, skip);
  for (let k = 0; k < list.length; k++) {
    const i = list[k];
    fromRT(Rm, rig.rot, i * 4, rig.loc, i * 3);
    mul(T, bones[i].local, Rm);
    mul(rig.world[i], rig.world[bones[i].parent], T);
  }
}

// point a bone (its local +Y = towards its child) at a world target, keeping its origin
const _aCur = [0, 0, 0], _aWant = [0, 0, 0];
function aimBone(rig, i, target) {
  const W = rig.world[i];
  const cur = normTo(_aCur, colTo(_aCur, W, 1));
  _aWant[0] = target[0] - W[12]; _aWant[1] = target[1] - W[13]; _aWant[2] = target[2] - W[14];
  const want = normTo(_aWant, _aWant);
  rotBetween(cur, want, _r);
  const px = W[12], py = W[13], pz = W[14];
  W[12] = W[13] = W[14] = 0; mul(_w, _r, W); W.set(_w); W[12] = px; W[13] = py; W[14] = pz;
}

// set a bone's world orientation from Y (bone direction) and Z axes, keeping origin and scale
const _oX = V(), _oY = V(), _oZ = V(), _oc = V();
function orientBone(rig, i, y, z) {
  const W = rig.world[i];
  const s = len(colTo(_oc, W, 1));
  const Y = normTo(_oY, y), X = normTo(_oX, crossTo(_oX, Y, z)), Z = crossTo(_oZ, X, Y);
  W[0] = X[0] * s; W[1] = X[1] * s; W[2] = X[2] * s;
  W[4] = Y[0] * s; W[5] = Y[1] * s; W[6] = Y[2] * s;
  W[8] = Z[0] * s; W[9] = Z[1] * s; W[10] = Z[2] * s;
}

// set a bone's world orientation from its Y (bone direction) and an X hint, keeping origin and scale
function orientXY(rig, i, y, xh) {
  const W = rig.world[i], sc = len(colTo(_oc, W, 1));
  const Y = normTo(_oY, y);
  const X = normTo(_oX, subTo(_oX, xh, scaleTo(_oX, Y, dot(xh, Y))));
  const Z = crossTo(_oZ, X, Y);
  W[0] = X[0] * sc; W[1] = X[1] * sc; W[2] = X[2] * sc;
  W[4] = Y[0] * sc; W[5] = Y[1] * sc; W[6] = Y[2] * sc;
  W[8] = Z[0] * sc; W[9] = Z[1] * sc; W[10] = Z[2] * sc;
}

// both arms onto the weapon: wrist targets & grip frames are world matrices (gun space: +X right, +Y up, -Z fwd).
// Upper arm and forearm keep the elbow hinge in the bend plane; the forearm takes half the wrist's roll so the
// skin twists along the forearm instead of pinching at the wrist; unreachable targets are clamped (no stretching).
export function armIK(rig, gripR, gripL, wristR, wristL, frames = null) {
  armExact = !!frames?.exact;   // (the hand on the grip's frame exactly, the elbow as it was: FP_GRIP)
  armLean = frames?.lean ?? (armExact ? 0.25 : ELBOW_TO_HAND); armWrist = frames?.wrist ?? (armExact ? Infinity : WRIST_MAX); armRoll = frames?.roll ?? 0.5;   // (frames.lean / .wrist / .roll: a set's own, FP_GRIP_LONG's)
  armRest = !!frames?.restTwist;   // (restTwist: the forearm's roll counted from the hand's own turn against it at rest)
  if (gripR) armSide(rig, 'r', gripR, wristR, frames?.r || GRIP_R);   // (a weapon's own frames may give one hand only)
  if (gripL) armSide(rig, 'l', gripL, wristL, frames?.l || GRIP_L);
}
let armExact = false, armLean = 0.3, armWrist = Math.PI, armRoll = 0.5, armRest = false;
// one arm (every soldier, every frame: its bone indices are worked out once per rig, its vectors are scratch)
const _S = V(), _l = V(), _up = V(), _fw = V(), _P = V(), _d = V(), _wr = V(), _E = V(), _u = V(), _f = V(), _n = V(), _t = V(), _xh = V();
const ELBOW_TO_HAND = 0.3;
const _wa = V(), _rt = V();
// v turned by ang about the unit axis k (Rodrigues), in place
function rotAbout(v, k, ang) {
  const c = Math.cos(ang), s = Math.sin(ang), d = dot(k, v);
  const cx = k[1] * v[2] - k[2] * v[1], cy = k[2] * v[0] - k[0] * v[2], cz = k[0] * v[1] - k[1] * v[0];
  _rt[0] = v[0] * c + cx * s + k[0] * d * (1 - c); _rt[1] = v[1] * c + cy * s + k[1] * d * (1 - c); _rt[2] = v[2] * c + cz * s + k[2] * d * (1 - c);
  v[0] = _rt[0]; v[1] = _rt[1]; v[2] = _rt[2];
}
// the most the wrist bends off the forearm's line (any way: flexion, extension, toward the thumb or the little finger):
// past it the hand is turned back toward the forearm and sits a little off the grip, rather than the wrist folding
// to match the grip exactly (it had bent 90-130 degrees round a pistol grip)
const WRIST_MAX = 30 * Math.PI / 180;
// the hand's turn about the forearm's long axis at rest (bind pose), from the forearm's X axis, signed about its Y; per rig and side
function restTwist(rig, side, A) {
  const R = (rig.restTwist ||= {});
  if (R[side] !== undefined) return R[side];
  const F = rig.restW[A.la], H = rig.restW[A.ha], col = (M, k) => { const v = [M[k * 4], M[k * 4 + 1], M[k * 4 + 2]]; const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
  const fx = col(F, 0), fy = col(F, 1), hx = col(H, 0), d = hx[0] * fy[0] + hx[1] * fy[1] + hx[2] * fy[2];
  const p = [hx[0] - fy[0] * d, hx[1] - fy[1] * d, hx[2] - fy[2] * d], c = [fx[1] * p[2] - fx[2] * p[1], fx[2] * p[0] - fx[0] * p[2], fx[0] * p[1] - fx[1] * p[0]];
  return (R[side] = Math.atan2(c[0] * fy[0] + c[1] * fy[1] + c[2] * fy[2], fx[0] * p[0] + fx[1] * p[1] + fx[2] * p[2]));
}
const _gy = V(), _gz = V(), _ny = V(), _nz = V(), _hx = V(), _x0 = V(), _hxp = V(), _k = V(), _xr = V();
function armSide(rig, side, grip, wrist0, G) {
  const I = rig.index, A = (rig.arm ||= {})[side] || (rig.arm[side] = {
    ua: I['upperarm_' + side], la: I['lowerarm_' + side], ha: I['hand_' + side], su: rig.bendSign['upperarm_' + side], sl: rig.bendSign['lowerarm_' + side] });
  const { ua, la, ha } = A;
  const W = rig.world[ua], S = _S; S[0] = W[12]; S[1] = W[13]; S[2] = W[14];
  const chest = rig.world[I.spine_03];
  const left = normTo(_l, colTo(_l, chest, 0)), up = normTo(_up, colTo(_up, chest, 1)), fwdC = normTo(_fw, colTo(_fw, chest, 2));
  const out = side === 'r' ? -1 : 1;                       // chest X points to the character's left
  const P = _P; P[0] = left[0] * out * 0.9 - up[0] - fwdC[0] * 0.3; P[1] = left[1] * out * 0.9 - up[1] - fwdC[1] * 0.3; P[2] = left[2] * out * 0.9 - up[2] - fwdC[2] * 0.3;
  if (G.pole) { const q = G.pole; for (let i = 0; i < 3; i++) P[i] = left[i] * out * q[0] + up[i] * q[1] + fwdC[i] * q[2]; }   // (a hold's own way for the elbow, in the chest's frame: models.js CARRY)
  const ks = rig.ikScale || 1, AL = rig.armLen[side], a = AL[0] * ks, b = AL[1] * ks;   // ikScale: a rig drawn scaled (first-person arms)
  const d = subTo(_d, wrist0, S), L = len(d);
  const reach = Math.min(L, a + b - 0.002);
  d[0] /= L || 1; d[1] /= L || 1; d[2] /= L || 1;
  const wrist = _wr; wrist[0] = S[0] + d[0] * reach; wrist[1] = S[1] + d[1] * reach; wrist[2] = S[2] + d[2] * reach;
  // the hand's own axis (wrist to knuckles) as the grip holds it
  const gy = _gy, Gy = G.y;
  gy[0] = grip[0] * Gy[0] + grip[4] * Gy[1] + grip[8] * Gy[2]; gy[1] = grip[1] * Gy[0] + grip[5] * Gy[1] + grip[9] * Gy[2]; gy[2] = grip[2] * Gy[0] + grip[6] * Gy[1] + grip[10] * Gy[2];
  normTo(gy, gy);
  // the elbow leans a little from its usual way (out, down) toward where the forearm would run straight on into the
  // hand: a forearm's length back from the wrist along the hand's axis (most of the way, it rose above the shoulder
  // with a pistol or launcher held high); the wrist's range (WRIST_MAX, below) does the rest
  { const ex = wrist[0] - gy[0] * b - S[0], ey = wrist[1] - gy[1] * b - S[1], ez = wrist[2] - gy[2] * b - S[2];
    const pd = ex * d[0] + ey * d[1] + ez * d[2], px = ex - d[0] * pd, py = ey - d[1] * pd, pz = ez - d[2] * pd, pl = Math.hypot(px, py, pz);
    const ql = Math.hypot(P[0], P[1], P[2]) || 1;
    const k = G.lean ?? armLean;
    if (pl > 1e-4) { P[0] = P[0] / ql * (1 - k) + px / pl * k; P[1] = P[1] / ql * (1 - k) + py / pl * k; P[2] = P[2] / ql * (1 - k) + pz / pl * k; } }
  const E = solveElbow(S, wrist, a, b, P, _E);
  const u = normTo(_u, subTo(_u, E, S)), f = normTo(_f, subTo(_f, wrist, E));
  let n = crossTo(_n, u, f);
  if (len(n) < 1e-3) n = crossTo(_n, u, P);
  n = normTo(_n, n);
  orientXY(rig, ua, u, scaleTo(_xh, n, A.su));
  refreshChildren(rig, ua, la);   // (the forearm's scale is read below; the hand and fingers are worked out last)
  const LW = rig.world[la]; LW[12] = E[0]; LW[13] = E[1]; LW[14] = E[2];
  // hand frame from the grip
  const gz = _gz, Gz = G.z;
  gy[0] = grip[0] * Gy[0] + grip[4] * Gy[1] + grip[8] * Gy[2]; gy[1] = grip[1] * Gy[0] + grip[5] * Gy[1] + grip[9] * Gy[2]; gy[2] = grip[2] * Gy[0] + grip[6] * Gy[1] + grip[10] * Gy[2];
  gz[0] = grip[0] * Gz[0] + grip[4] * Gz[1] + grip[8] * Gz[2]; gz[1] = grip[1] * Gz[0] + grip[5] * Gz[1] + grip[9] * Gz[2]; gz[2] = grip[2] * Gz[0] + grip[6] * Gz[1] + grip[10] * Gz[2];
  // the wrist within its range: the hand's axis turned back toward the forearm's line by whatever it bends past
  // WRIST_MAX (the palm turned with it), about the axis square to both
  { normTo(gy, gy); normTo(gz, gz);
    const cb = Math.max(-1, Math.min(1, dot(gy, f))), bend = Math.acos(cb);
    if (bend > armWrist) {
      const ax = crossTo(_wa, gy, f), al = len(ax);
      if (al > 1e-5) { ax[0] /= al; ax[1] /= al; ax[2] /= al; rotAbout(gy, ax, bend - armWrist); rotAbout(gz, ax, bend - armWrist); }
    } }
  const hx = normTo(_hx, crossTo(_hx, normTo(_ny, gy), normTo(_nz, gz)));
  // forearm: hinge axis, rolled halfway toward the hand's roll about the forearm
  const x0 = scaleTo(_x0, n, A.sl);
  const hxp = normTo(_hxp, subTo(_hxp, hx, scaleTo(_hxp, f, dot(hx, f))));
  // (restTwist: less the hand's own turn about the forearm at rest, so a share of 1 leaves the wrist as untwisted as the
  // bind pose - counted from the forearm's axes, the rig's ~30 degrees of it had twisted every wrist that much)
  const rest = armRest ? restTwist(rig, side, A) : 0;
  let rr = Math.atan2(dot(crossTo(_t, x0, hxp), f), dot(x0, hxp)) - rest;
  rr = Math.atan2(Math.sin(rr), Math.cos(rr));
  const roll = rr * armRoll;
  const c = Math.cos(roll), sn = Math.sin(roll), k = crossTo(_k, f, x0);
  const xr = _xr; xr[0] = x0[0] * c + k[0] * sn; xr[1] = x0[1] * c + k[1] * sn; xr[2] = x0[2] * c + k[2] * sn;
  orientXY(rig, la, f, xr);
  refreshChildren(rig, la, ha);
  const H = rig.world[ha];
  H[12] = wrist[0]; H[13] = wrist[1]; H[14] = wrist[2];
  orientBone(rig, ha, gy, gz);   // (gy, gz: the grip's frame, kept within the wrist's range above)
  if (!rig.reduced) refreshChildren(rig, ha);   // (the fingers: none on a body mesh)
}

// Feet on the ground (live soldiers up close: main.js): the clips stand on flat ground, so on a slope, a kerb or a
// stair one foot hung in the air and the other went into it. Each ankle is moved by how far the ground under it is
// from the ground at the soldier's own point (ground(x, z, y) -> height), the hips lowered by the lower foot's share
// so the legs can reach, the knees solved by two-bone IK in the plane they bend in, and each foot tipped toward the
// slope under it (normal(x, z) -> [nx, ny, nz], or null). k: how much (0..1, faded in and out by the caller).
const _hip = V(), _knee = V(), _ank = V(), _tg = V(), _pole = V(), _fr = M(), _nrm = [V(), V()], _off = [0, 0];
const FLOOR = { ankle: 0.045, ball: 0.012 };   // (m: the least the ankle and the ball of the foot stand over the ground)
export function footIK(rig, y0, ground, normal, k) {
  if (k <= 0.001) return;
  const I = rig.index, off = _off;
  // (each leg's bones looked up once a rig: 'thigh_' + s and the like had been ~8 strings built a soldier a frame)
  const legs = rig.legBones || (rig.legBones = ['l', 'r'].map((s) => [s, I['thigh_' + s], I['calf_' + s], I['foot_' + s], I['ball_' + s]]));
  for (let j = 0; j < 2; j++) {
    const A = rig.world[legs[j][3]];
    off[j] = Math.max(-0.42, Math.min(0.42, ground(A[12], A[14], y0) - y0));
    const n = normal && normal(A[12], A[14]), N = _nrm[j];   // (asked right after its ground: whether it stands on a box)
    if (n) { N[0] = n[0]; N[1] = n[1]; N[2] = n[2]; } else { N[0] = 0; N[1] = 1; N[2] = 0; }
  }
  const drop = Math.max(-0.42, Math.min(0.08, Math.min(off[0], off[1]))) * k;
  if (Math.abs(drop) > 1e-4) {   // (the whole body down with the hips: a translation of every bone below the root)
    if (rig.reduced) { for (let q = 0, B = rig.body; q < B.length; q++) { const i = B[q]; if (rig.parent[i] >= 0 || i === I.pelvis) rig.world[i][13] += drop; } }   // (a body mesh reads no other bone)
    else for (let i = 0; i < rig.nb; i++) if (rig.parent[i] >= 0 || i === I.pelvis) rig.world[i][13] += drop;
  }
  for (let j = 0; j < 2; j++) {
    const [s, iT, iC, iF, iB] = legs[j];
    const T = rig.world[iT], Cm = rig.world[iC], F = rig.world[iF];
    _hip[0] = T[12]; _hip[1] = T[13]; _hip[2] = T[14];
    _knee[0] = Cm[12]; _knee[1] = Cm[13]; _knee[2] = Cm[14];
    _ank[0] = F[12]; _ank[1] = F[13]; _ank[2] = F[14];
    let lift = off[j] * k - drop;
    const FLk = rig.footLock && rig.footLock[j], lockK = FLk && FLk.k > 0 ? FLk.k : 0;   // (a one-shot's planted foot held in place: animate)
    // and never into the ground: blending two clips' joint turns (standing into a crouch) can carry a foot under it
    // mid-way though neither clip does (the reel: the ball 9 cm under at 0.8 s); the ankle and the ball held over it
    const gy = y0 + off[j] * k, ballY = iB !== undefined ? rig.world[iB][13] : Infinity;
    lift += Math.max(0, gy + FLOOR.ankle - (_ank[1] + lift), gy + FLOOR.ball - (ballY + lift)) * k;
    if (Math.abs(lift) < 0.004 && _nrm[j][1] > 0.9995 && !lockK) continue;
    _tg[0] = _ank[0] + (lockK ? (FLk.x - _ank[0]) * lockK : 0); _tg[1] = _ank[1] + lift + (lockK && FLk.lift ? FLk.lift * lockK : 0); _tg[2] = _ank[2] + (lockK ? (FLk.z - _ank[2]) * lockK : 0);
    // the knee's way: where it points now, off the hip-ankle line
    const mx = (_hip[0] + _ank[0]) / 2, my = (_hip[1] + _ank[1]) / 2, mz = (_hip[2] + _ank[2]) / 2;
    _pole[0] = _knee[0] - mx; _pole[1] = _knee[1] - my; _pole[2] = _knee[2] - mz;
    if (len(_pole) < 1e-3) { _pole[0] = -Math.sin(0); _pole[2] = -1; }
    normTo(_pole, _pole);
    _fr.set(F);   // (the foot's world turn, kept: the legs move, the foot stays as the clip set it, then meets the slope)
    const L = rig.legLen[s], E = solveElbow(_hip, _tg, L[0], L[1], _pole, _E);
    aimBone(rig, iT, E);
    refreshChildren(rig, iT, iC);
    const CW = rig.world[iC]; CW[12] = E[0]; CW[13] = E[1]; CW[14] = E[2];
    aimBone(rig, iC, _tg);
    const FW = rig.world[iF];
    for (let q = 0; q < 12; q++) if (q % 4 !== 3) FW[q] = _fr[q];
    const reach = Math.min(len(subTo(_d, _tg, _hip)), L[0] + L[1] - 1e-4) / (len(subTo(_d, _tg, _hip)) || 1);
    FW[12] = _hip[0] + (_tg[0] - _hip[0]) * reach; FW[13] = _hip[1] + (_tg[1] - _hip[1]) * reach; FW[14] = _hip[2] + (_tg[2] - _hip[2]) * reach;
    const n = _nrm[j];
    if (n[1] < 0.9995) {   // tipped toward the ground's slope (most of the way: a foot doesn't lie flat on a steep one)
      const ax = n[2], az = -n[0], al = Math.hypot(ax, az);
      if (al > 1e-5) preRotateWorld(rig, iF, ax / al, 0, az / al, Math.acos(Math.min(1, n[1])) * 0.75 * k);
    }
    refreshChildren(rig, iF);
  }
}

// A body settled on what's under it (docs/polish-plan.md 1d.1; main.js, once a death's fall is mostly played): the
// death clips lie on flat ground, so on a slope, a kerb or stairs a body floated over the low side and sank into the
// high one. Turned about its pelvis to the slope under it (normal), raised if its trunk or head would still be in the
// ground, then each foot and hand set by two-bone IK onto the ground under it where that leaves the slope's plane
// (ground(x, z, y) -> height: the land or a box's top, as for footIK). k: how much (0..1, eased in by the caller)
const SETTLE = { most: 0.35, trunk: 0.08 };   // (m: the most a limb is moved off its plane; how far the trunk keeps over the ground)
const _st = { p: V(), q: V(), m: M() };
export function settleBody(rig, y0, ground, normal, k) {
  if (k <= 0.001) return;
  const I = rig.index, P = rig.world[I.pelvis], px = P[12], pz = P[14];
  const list = rig.reduced ? rig.body : null, nb = list ? list.length : rig.nb;
  const each = (fn) => { for (let q = 0; q < nb; q++) fn(list ? list[q] : q); };
  // 1. turned to the slope: about the axis up x normal through the ground under the pelvis
  const n = normal(px, pz) || [0, 1, 0], ax = n[2], az = -n[0], al = Math.hypot(ax, az), ang = Math.acos(Math.min(1, Math.max(-1, n[1]))) * k;
  if (al > 1e-5 && ang > 1e-4) {
    const ux = ax / al, uz = az / al, c = Math.cos(ang), s = Math.sin(ang), t = 1 - c;
    // (the rotation about (ux, 0, uz): rows of its 3x3)
    const r00 = t * ux * ux + c, r01 = -s * uz, r02 = t * ux * uz, r10 = s * uz, r11 = c, r12 = -s * ux, r20 = t * ux * uz, r21 = s * ux, r22 = t * uz * uz + c;
    each((i) => {
      const W = rig.world[i];
      for (let col = 0; col < 3; col++) {
        const o = col * 4, x = W[o], y = W[o + 1], z = W[o + 2];
        W[o] = r00 * x + r01 * y + r02 * z; W[o + 1] = r10 * x + r11 * y + r12 * z; W[o + 2] = r20 * x + r21 * y + r22 * z;
      }
      const x = W[12] - px, y = W[13] - y0, z = W[14] - pz;
      W[12] = px + r00 * x + r01 * y + r02 * z; W[13] = y0 + r10 * x + r11 * y + r12 * z; W[14] = pz + r20 * x + r21 * y + r22 * z;
    });
  }
  const plane = (x, z) => y0 - (n[0] * (x - px) + n[2] * (z - pz)) / Math.max(0.3, n[1]) * k;
  // 2. raised if the trunk or head is still in the ground (the slope's curve, a kerb under the chest)
  let up = 0;
  for (const name of ['pelvis', 'spine_02', 'spine_03', 'head']) {
    const W = rig.world[I[name]]; if (!W) continue;
    up = Math.max(up, ground(W[12], W[14], W[13]) + SETTLE.trunk - W[13]);
  }
  up = Math.min(0.5, up) * k;
  if (up > 1e-4) each((i) => { rig.world[i][13] += up; });
  // 3. each limb's end onto the ground under it, where that leaves the plane it was laid on
  const limbs = rig.settleLimbs || (rig.settleLimbs = [['thigh_l', 'calf_l', 'foot_l'], ['thigh_r', 'calf_r', 'foot_r'], ['upperarm_l', 'lowerarm_l', 'hand_l'], ['upperarm_r', 'lowerarm_r', 'hand_r']].map((b) => b.map((x) => I[x])));
  for (const [iA, iB, iC] of limbs) {
    if (iA === undefined || iB === undefined || iC === undefined) continue;
    const A = rig.world[iA], B = rig.world[iB], C = rig.world[iC];
    const pl = plane(C[12], C[14]);
    if (C[13] - pl > 0.25) continue;   // (a limb not lying on the ground - an arm flung up over the body - is left as it fell)
    const g = ground(C[12], C[14], C[13]), d = Math.max(-SETTLE.most, Math.min(SETTLE.most, g - pl)) * k;
    if (Math.abs(d) < 0.01) continue;
    _hip[0] = A[12]; _hip[1] = A[13]; _hip[2] = A[14]; _knee[0] = B[12]; _knee[1] = B[13]; _knee[2] = B[14];
    _tg[0] = C[12]; _tg[1] = C[13] + d; _tg[2] = C[14];
    const la = Math.hypot(B[12] - A[12], B[13] - A[13], B[14] - A[14]), lb = Math.hypot(C[12] - B[12], C[13] - B[13], C[14] - B[14]);
    const mx = (A[12] + C[12]) / 2, my = (A[13] + C[13]) / 2, mz = (A[14] + C[14]) / 2;
    _pole[0] = B[12] - mx; _pole[1] = B[13] - my; _pole[2] = B[14] - mz;
    if (len(_pole) < 1e-3) { _pole[0] = 0; _pole[1] = 1; _pole[2] = 0; }
    normTo(_pole, _pole);
    _fr.set(C);
    const E = solveElbow(_hip, _tg, la, lb, _pole, _E);
    aimBone(rig, iA, E); refreshChildren(rig, iA, iB);
    const BW = rig.world[iB]; BW[12] = E[0]; BW[13] = E[1]; BW[14] = E[2];
    aimBone(rig, iB, _tg);
    const CW = rig.world[iC];
    for (let q = 0; q < 12; q++) if (q % 4 !== 3) CW[q] = _fr[q];
    const reach = Math.min(len(subTo(_d, _tg, _hip)), la + lb - 1e-4) / (len(subTo(_d, _tg, _hip)) || 1);
    CW[12] = _hip[0] + (_tg[0] - _hip[0]) * reach; CW[13] = _hip[1] + (_tg[1] - _hip[1]) * reach; CW[14] = _hip[2] + (_tg[2] - _hip[2]) * reach;
    refreshChildren(rig, iC);
  }
}

// world position of a bone (e.g. for the weapon anchor)
export function bonePos(rig, name) { return pos(rig.world[rig.index[name]]); }
export function boneMat(rig, name) { return rig.world[rig.index[name]]; }

// skinning palette: per bone the top 3 rows of world * invBind (12 floats) into out at offset
export function writePalette(rig, out, off) {   // (straight into out: only the 12 products kept, row by row)
  const bones = rig.def.bones, only = rig.reduced ? rig.body : rig.armsOnly ? rig.def.armBones : null;   // (a body mesh reads no other bone, nor the arms' mesh: theirs are left as they were)
  for (let k = 0, n = only ? only.length : rig.nb; k < n; k++) {
    const i = only ? only[k] : k, W = rig.world[i], B = bones[i].invBind, o = off + i * 12;
    for (let r = 0; r < 3; r++) {
      const w0 = W[r], w1 = W[4 + r], w2 = W[8 + r], w3 = W[12 + r], q = o + r * 4;
      out[q] = w0 * B[0] + w1 * B[1] + w2 * B[2] + w3 * B[3];
      out[q + 1] = w0 * B[4] + w1 * B[5] + w2 * B[6] + w3 * B[7];
      out[q + 2] = w0 * B[8] + w1 * B[9] + w2 * B[10] + w3 * B[11];
      out[q + 3] = w0 * B[12] + w1 * B[13] + w2 * B[14] + w3 * B[15];
    }
  }
}
export { xf };
