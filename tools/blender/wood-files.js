#!/usr/bin/env node
// The detailed wood's files as the game loads them (public/js/woodfield.js loadWood), out of what Blender wrote:
//   node tools/blender/wood-files.js <dir>
// <dir>: wood_foliage.bin, wood_foliage.json, wood_leaves.png, bark_<name>_a.png (colour, occlusion), bark_<name>_n.png (.., height) ->
// public/models/wood/: foliage.bin and .json (woodfile.js: its models; how the leaves' coverage holds as they get smaller; how steep each bark's relief is), leaves.webp,
// bark_<name>.webp (colour with the occlusion in it, and the height: the relief is worked out from that), and each picture at half that
// size (_s) for phones and tablets. Needs cwebp and ffmpeg. What isn't in <dir> is left as it is there. (The solid pieces, wd_*, go
// through sheet.py and append-meshes.js like any landmark's.)
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { packFoliage } from '../../public/js/woodfile.js';

const from = process.argv[2], to = fileURLToPath(new URL('../../public/models/wood/', import.meta.url));
if (!from || !existsSync(from)) { console.error('node tools/blender/wood-files.js <dir>'); process.exit(1); }
mkdirSync(to, { recursive: true });
const tmp = mkdtempSync(join(tmpdir(), 'wood-'));
const done = (f) => console.log(`${f} ${(statSync(join(to, f)).size / 1024).toFixed(0)} KB`);
const read = (f) => {   // a PNG's pixels
  const b = readFileSync(f), w = b.readUInt32BE(16), h = b.readUInt32BE(20);
  return { w, h, d: execFileSync('ffmpeg', ['-v', 'error', '-i', f, '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'], { maxBuffer: 1 << 28 }) };
};
const half = ({ w, h, d }) => {
  const W = w >> 1, H = h >> 1, o = Buffer.alloc(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) for (let c = 0; c < 4; c++) { const i = (y * 2 * w + x * 2) * 4 + c; o[(y * W + x) * 4 + c] = (d[i] + d[i + 4] + d[i + w * 4] + d[i + w * 4 + 4] + 2) >> 2; }
  return { w: W, h: H, d: o };
};
const write = (P, name, args) => {
  const f = join(tmp, 'p.pam');
  writeFileSync(f, Buffer.concat([Buffer.from(`P7\nWIDTH ${P.w}\nHEIGHT ${P.h}\nDEPTH 4\nMAXVAL 255\nTUPLTYPE RGB_ALPHA\nENDHDR\n`), P.d]));
  execFileSync('cwebp', ['-quiet', '-mt', '-exact', ...args, f, '-o', join(to, `${name}.webp`)]); done(`${name}.webp`);
};

// ---- the models
const bin = join(from, 'wood_foliage.bin'), json = join(from, 'wood_foliage.json');
let models = existsSync(join(to, 'foliage.json')) ? JSON.parse(readFileSync(join(to, 'foliage.json'))) : {};
if (existsSync(bin) && existsSync(json)) {
  const M = JSON.parse(readFileSync(json)), F = readFileSync(bin), D = new Float32Array(F.buffer.slice(F.byteOffset, F.byteOffset + F.length));
  for (const [name, K] of Object.entries(M)) {   // (what would only show as a tree gone wrong in the game)
    K.levels.forEach((L, i) => {
      if (L.vertices % 3 || L.offset + L.vertices * 10 > D.length) throw new Error(`${name} level ${i}: ${L.vertices} vertices from ${L.offset}`);
      let cards = false; for (let v = 0; v < L.vertices; v++) {
        const o = L.offset + v * 10, part = D[o + 8]; for (let k = 0; k < 10; k++) if (!Number.isFinite(D[o + k])) throw new Error(`${name} level ${i}: vertex ${v} is no number`);
        if (![0, 1, 2, 3].includes(part)) throw new Error(`${name} level ${i}: part ${part}`);
        const card = part === 1 || part === 2; if (!card && cards) throw new Error(`${name} level ${i}: bark after its cards`); cards ||= card;
        if (card && (D[o + 6] < 0 || D[o + 6] > 1 || D[o + 7] < 0 || D[o + 7] > 1)) throw new Error(`${name} level ${i}: a card's uv off the atlas`);
      }
    });
    console.log(`  ${name}: ${K.levels.map((L) => L.vertices / 3).join(' / ')} triangles, ${K.height} m`);
  }
  const P = packFoliage(M, D); writeFileSync(join(to, 'foliage.bin'), P.bytes); models = { ...models, kinds: P.kinds }; done('foliage.bin');
}

// ---- the leaves: data, not colour (r tint, g shade, b wood, a coverage), so lossless - lossy WebP halves the colour's resolution, and the
// wood's share would bleed into the leaves - in as few steps a channel as don't show; what lies under no leaf is only there for its edge
const png = join(from, 'wood_leaves.png');
if (existsSync(png)) {
  const P = read(png), { w, h, d } = P, B = 16;
  if (w !== 2048 || h !== 2048) throw new Error(`leaves: ${w} x ${h}, not 2048 a side`);
  for (let by = 0; by < h; by += B) for (let bx = 0; bx < w; bx += B) {
    let any = false; for (let y = by; y < by + B && !any; y++) for (let x = bx; x < bx + B; x++) if (d[(y * w + x) * 4 + 3]) { any = true; break; }
    if (any) continue;
    const m = [0, 0, 0]; for (let y = by; y < by + B; y++) for (let x = bx; x < bx + B; x++) for (let c = 0; c < 3; c++) m[c] += d[(y * w + x) * 4 + c];
    for (let y = by; y < by + B; y++) for (let x = bx; x < bx + B; x++) for (let c = 0; c < 3; c++) d[(y * w + x) * 4 + c] = m[c] / B / B;
  }
  const steps = (Q) => { const n = [15, 21, 5, 15]; for (let i = 0; i < Q.d.length; i++) { const k = n[i & 3]; Q.d[i] = Math.round(Math.round(Q.d[i] / 255 * k) / k * 255); } return Q; };
  const S = steps(half(P)); steps(P);
  // how much of each spray (16 tiles, 4 x 4) shows as its picture gets smaller: by mip level, what its coverage is multiplied by so that the
  // share of it past the leaves' cut stays what it is full size (needles thinner than a pixel average out to a solid card, or to nothing)
  const CUT = 0.5, cover = Array.from({ length: 16 }, () => []), share = []; let a = Float32Array.from({ length: w * h }, (_, i) => d[i * 4 + 3] / 255), Z = w;
  for (let l = 0; l < 8; l++) {
    const T = Z / 4;
    for (let k = 0; k < 16; k++) {
      const v = new Float32Array(T * T); for (let y = 0; y < T; y++) v.set(a.subarray(((k >> 2) * T + y) * Z + (k & 3) * T, ((k >> 2) * T + y) * Z + (k & 3) * T + T), y * T);
      v.sort(); if (!l) share[k] = v.reduce((n, q) => n + (q > CUT), 0) / v.length;
      const i = Math.max(0, Math.min(v.length - 1, v.length * (1 - share[k]))), q = v[Math.floor(i)] * (1 - (i % 1)) + v[Math.min(v.length - 1, Math.floor(i) + 1)] * (i % 1);
      cover[k].push(l && share[k] > 0 ? +Math.min(4, Math.max(0.5, CUT / Math.max(q, 0.05))).toFixed(3) : 1);
    }
    const n = new Float32Array(Z * Z / 4); for (let y = 0; y < Z / 2; y++) for (let x = 0; x < Z / 2; x++) { const i = y * 2 * Z + x * 2; n[y * Z / 2 + x] = (a[i] + a[i + 1] + a[i + Z] + a[i + Z + 1]) / 4; }
    a = n; Z /= 2;
  }
  models = { ...models, cover };
  write(P, 'leaves', ['-lossless', '-z', '9']); write(S, 'leaves_s', ['-lossless', '-z', '9']);
}

// ---- bark
const lin = Float32Array.from({ length: 256 }, (_, i) => (i / 255) ** 2.2);
for (const b of ['beech', 'oak', 'spruce', 'birch']) {
  const fa = join(from, `bark_${b}_a.png`), fn = join(from, `bark_${b}_n.png`); if (!existsSync(fa) || !existsSync(fn)) continue;
  const A = read(fa), N = read(fn), H = half(N);
  // how steep the relief is for its height a texel on: what the shader multiplies the difference by, fitted to Blender's own normals
  let xx = 0, xy = 0, yy = 0, yx = 0; for (let y = 0; y < H.h - 1; y += 3) for (let x = 0; x < H.w - 1; x += 3) {
    const i = (y * H.w + x) * 4, u = (H.d[i + 3] - H.d[i + 7]) / 255, v = (H.d[i + 3] - H.d[i + H.w * 4 + 3]) / 255, p = H.d[i] / 127.5 - 1, q = H.d[i + 1] / 127.5 - 1; xx += u * u; xy += u * p; yy += v * v; yx += v * q; }
  (models.bark ||= {})[b] = [+(xy / xx).toFixed(2), +(yx / yy).toFixed(2)];
  for (let i = 0; i < A.d.length; i += 4) { const o = 0.25 + 0.75 * A.d[i + 3] / 255; for (let c = 0; c < 3; c++) A.d[i + c] = Math.round((lin[A.d[i + c]] * o) ** (1 / 2.2) * 255); A.d[i + 3] = N.d[i + 3]; }
  const P = half(A); write(P, `bark_${b}`, ['-q', '80', '-alpha_q', '50']); write(half(P), `bark_${b}_s`, ['-q', '78', '-alpha_q', '50']);
}
writeFileSync(join(to, 'foliage.json'), JSON.stringify(models));
rmSync(tmp, { recursive: true });
