#!/usr/bin/env node
// Builds the HD texture pack (public/textures/hd/) from Poly Haven's scans (tools/textures/layers.js): the 2K JPEGs
// are downloaded once into tools/textures/cache/ (gitignored), then each layer is
//   - de-lit: its colour divided by a wide blur of itself (wrapping, so it stays seamless) to the power `delight`,
//     times the mean: the scan's light falloff and colour drift, which would show as a pattern where it repeats, go;
//     the game's own fields vary the ground at that scale
//   - given its crevices: the ambient occlusion folded in to the power `ao`
//   - packed: <name>_a (albedo, sRGB) and <name>_n (normal x, y in DirectX's convention - y down the picture, which
//     is +v as the client uploads it, unflipped - and height in blue), as WebP at 2048 and 1024
// and manifest.json lists them with each layer's mean colour (linear), its repeat in metres and the files' sizes.
// Needs ffmpeg and cwebp. `node tools/textures/build.js [--only name,name] [--fresh]` (--fresh: download again).
import { mkdirSync, existsSync, writeFileSync, readFileSync, statSync, unlinkSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { LAYERS } from './layers.js';

const HERE = dirname(fileURLToPath(import.meta.url)), ROOT = join(HERE, '..', '..');
const CACHE = join(HERE, 'cache'), OUT = join(ROOT, 'public', 'textures', 'hd');
const args = process.argv.slice(2), arg = (k) => { const i = args.indexOf(k); return i < 0 ? null : args[i + 1]; };
const only = arg('--only')?.split(','), fresh = args.includes('--fresh');
const N = 2048, SIZES = { '2k': 2048, '1k': 1024 };
const MAPS = { diff: 'Diffuse', nor_dx: 'nor_dx', disp: 'Displacement', ao: 'AO' };

async function download(asset) {
  const dir = join(CACHE, asset);
  mkdirSync(dir, { recursive: true });
  const want = Object.keys(MAPS).map((m) => join(dir, `${m}.jpg`));
  if (!fresh && want.every(existsSync)) return dir;
  const files = await (await fetch(`https://api.polyhaven.com/files/${asset}`, { headers: { 'User-Agent': 'texture-pack-build' } })).json();
  const info = await (await fetch(`https://api.polyhaven.com/info/${asset}`, { headers: { 'User-Agent': 'texture-pack-build' } })).json();
  writeFileSync(join(dir, 'info.json'), JSON.stringify({ name: info.name, authors: info.authors, dimensions: info.dimensions }, null, 1));
  for (const [m, key] of Object.entries(MAPS)) {
    const url = files[key]?.['2k']?.jpg?.url;
    if (!url) throw new Error(`${asset}: no 2K ${key}`);
    const r = await fetch(url);
    if (!r.ok) throw new Error(`${asset}: ${url} ${r.status}`);
    writeFileSync(join(dir, `${m}.jpg`), Buffer.from(await r.arrayBuffer()));
    process.stdout.write('.');
  }
  return dir;
}

// an image as raw bytes at N x N (rgb24 or gray)
const decode = (file, fmt) => execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-vf', `scale=${N}:${N}:flags=lanczos`, '-f', 'rawvideo', '-pix_fmt', fmt, '-'], { maxBuffer: N * N * 4 + 1024 });

// a wide blur that wraps: box blurs three times over, along x and then y (each a running sum)
function blurWrap(src, w, h, ch, r) {
  let a = Float32Array.from(src), b = new Float32Array(a.length);
  const k = 1 / (2 * r + 1);
  for (let pass = 0; pass < 3; pass++) {
    for (let y = 0; y < h; y++) for (let c = 0; c < ch; c++) {   // x
      let s = 0;
      for (let i = -r; i <= r; i++) s += a[(y * w + ((i + w) % w)) * ch + c];
      for (let x = 0; x < w; x++) {
        b[(y * w + x) * ch + c] = s * k;
        s += a[(y * w + ((x + r + 1) % w)) * ch + c] - a[(y * w + ((x - r + w) % w)) * ch + c];
      }
    }
    for (let x = 0; x < w; x++) for (let c = 0; c < ch; c++) {   // y
      let s = 0;
      for (let i = -r; i <= r; i++) s += b[(((i + h) % h) * w + x) * ch + c];
      for (let y = 0; y < h; y++) {
        a[(y * w + x) * ch + c] = s * k;
        s += b[(((y + r + 1) % h) * w + x) * ch + c] - b[(((y - r + h) % h) * w + x) * ch + c];
      }
    }
  }
  return a;
}
const toLin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
const toSrgb = (l) => 255 * (l <= 0.0031308 ? l * 12.92 : 1.055 * l ** (1 / 2.4) - 0.055);

function albedo(dir, L) {
  const rgb = decode(join(dir, 'diff.jpg'), 'rgb24'), ao = decode(join(dir, 'ao.jpg'), 'gray');
  const lin = new Float32Array(N * N * 3);
  for (let i = 0; i < lin.length; i++) lin[i] = toLin(rgb[i]);
  const mean = [0, 0, 0];
  for (let i = 0; i < N * N; i++) for (let c = 0; c < 3; c++) mean[c] += lin[i * 3 + c] / (N * N);
  const blur = blurWrap(lin, N, N, 3, N / 16);
  const out = Buffer.alloc(N * N * 3), m2 = [0, 0, 0];
  for (let i = 0; i < N * N; i++) {
    const occ = (ao[i] / 255) ** L.ao;
    for (let c = 0; c < 3; c++) {
      const v = Math.min(1, lin[i * 3 + c] * (mean[c] / Math.max(blur[i * 3 + c], 1e-4)) ** L.delight * occ);
      m2[c] += v / (N * N);
      out[i * 3 + c] = Math.round(Math.max(0, Math.min(255, toSrgb(v))));
    }
  }
  return { img: out, mean: m2.map((v) => +v.toFixed(4)) };
}

function normal(dir) {
  const nor = decode(join(dir, 'nor_dx.jpg'), 'rgb24'), disp = decode(join(dir, 'disp.jpg'), 'gray');
  // the height stretched over the byte: its 1st to 99th percentile
  const hist = new Uint32Array(256);
  for (const v of disp) hist[v]++;
  let lo = 0, hi = 255, acc = 0;
  for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc < N * N * 0.01) lo = v; if (acc < N * N * 0.99) hi = v + 1; }
  const out = Buffer.alloc(N * N * 3);
  for (let i = 0; i < N * N; i++) {
    out[i * 3] = nor[i * 3]; out[i * 3 + 1] = nor[i * 3 + 1];
    out[i * 3 + 2] = Math.round(Math.max(0, Math.min(255, (disp[i] - lo) / Math.max(1, hi - lo) * 255)));
  }
  return out;
}

// raw rgb24 -> WebP at each size (via a PNG: cwebp reads no raw RGB)
function webp(raw, base, q, sharp) {
  const png = join(CACHE, `${base}.png`), tmp = join(CACHE, `${base}.rgb`);
  writeFileSync(tmp, raw);   // (from a file: piped in, ffmpeg's raw reader took 64 KB of it)
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${N}x${N}`, '-i', tmp, png]);
  unlinkSync(tmp);
  const out = {};
  for (const [k, s] of Object.entries(SIZES)) {
    const f = `${base}_${k}.webp`;
    execFileSync('cwebp', ['-quiet', '-q', String(q), '-m', '6', ...(sharp ? ['-sharp_yuv'] : []), ...(s !== N ? ['-resize', String(s), String(s)] : []), png, '-o', join(OUT, f)]);
    out[k] = { file: f, bytes: statSync(join(OUT, f)).size };
  }
  unlinkSync(png);
  return out;
}

mkdirSync(OUT, { recursive: true });
const manPath = join(OUT, 'manifest.json');
const old = existsSync(manPath) ? JSON.parse(readFileSync(manPath, 'utf8')) : null;
const layers = [], credits = [];
for (const L of LAYERS) {
  const kept = old?.layers.find((x) => x.name === L.name && x.asset === L.asset);
  if (only && !only.includes(L.name) && kept) { layers.push(kept); credits.push(kept.credit); continue; }
  process.stdout.write(`${L.name} (${L.asset}) `);
  const dir = await download(L.asset);
  const info = JSON.parse(readFileSync(join(dir, 'info.json'), 'utf8'));
  const a = albedo(dir, L), n = normal(dir);
  const credit = `${info.name} by ${Object.keys(info.authors || {}).join(', ')}`;
  layers.push({ name: L.name, asset: L.asset, metres: L.metres, mean: a.mean, a: webp(a.img, `${L.name}_a`, 88, true), n: webp(n, `${L.name}_n`, 92, false), credit });
  credits.push(credit);
  console.log(` mean ${a.mean.join(' ')}  scan ${info.dimensions?.map((d) => (d / 1000).toFixed(1)).join(' x ')} m`);
}
const bytes = {};
for (const k of Object.keys(SIZES)) bytes[k] = layers.reduce((s, l) => s + l.a[k].bytes + l.n[k].bytes, 0);
const version = layers.map((l) => `${l.name}:${l.a['2k'].bytes}:${l.n['2k'].bytes}:${l.a['1k'].bytes}`).join('|');
const hash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0; return h.toString(36); };
writeFileSync(manPath, JSON.stringify({ version: hash(version), layers, bytes }, null, 1) + '\n');
writeFileSync(join(OUT, 'CREDITS.md'), `# HD texture pack\n\nScanned surfaces from [Poly Haven](https://polyhaven.com), released under CC0 (public domain). Built by \`tools/textures/build.js\`.\n\n${LAYERS.map((L, i) => `- ${L.name}: ${credits[i]} (https://polyhaven.com/a/${L.asset})`).join('\n')}\n`);
console.log(`2K ${(bytes['2k'] / 1048576).toFixed(1)} MB, 1K ${(bytes['1k'] / 1048576).toFixed(1)} MB`);
