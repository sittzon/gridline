#!/usr/bin/env node
// The soldiers' half-size maps (build_characters.py write_small: <stem>_<kind>_1k.webp, the bodies' and the first-person
// arms') as ETC2 + EAC blocks with their mips, for phones and tablets: <stem>_<kind>_1k.etc2 beside each (the format:
// writeEtc2File in public/js/texcompress.js, gzipped). Encoded by the game's own encoder, the one desktops run at load
// for BC7: on a phone it had held a core at ~90% for a minute at every load, so phones had kept the maps as RGBA8 - four
// times the memory (~67 MB for the twelve body maps with their mips, ~17 MB compressed). Made again only where the WebP
// changed (its SHA-256 in the file). write_small runs it on each map it writes.
//
//   node tools/blender/etc2-maps.js [dir | map_1k.webp ...] [--check]
// dir (default public/models): every half-size map characters.json names. --check: list what's missing or stale and
// exit 1, writing nothing. Needs dwebp (libwebp's tools, as cwebp for the build: `brew install webp`).
import { readFileSync, writeFileSync, existsSync, statSync, mkdtempSync, rmSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { gzipSync, gunzipSync } from 'node:zlib';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { mipChain, encodeLevel, writeEtc2File, readEtc2File } from '../../public/js/texcompress.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

// the half-size maps characters.json names in dir, and the vehicles' texture sheets'
export function smallMaps(dir) {
  const man = JSON.parse(readFileSync(join(dir, 'characters.json'), 'utf8')), out = [];
  for (const c of Object.values(man.classes)) for (const m of [c, c.fp || {}]) for (const k of ['albedoSmall', 'normalSmall']) if (m[k]) out.push(join(dir, m[k]));
  const models = join(dir, 'models.json');   // (and the vehicles' texture sheets', models.json `sheets`)
  if (existsSync(models)) for (const s of Object.values(JSON.parse(readFileSync(models, 'utf8')).sheets || {})) out.push(join(dir, s.albedoSmall), join(dir, s.normalSmall));
  return [...new Set(out)];
}
export const etc2Of = (webp) => webp.replace(/\.webp$/, '.etc2');
export const sha256 = (buf) => createHash('sha256').update(buf).digest();

// whether a map's .etc2 is there and made from the WebP as it is now
export function upToDate(webp) {
  const out = etc2Of(webp);
  if (!existsSync(out)) return false;
  try { return readEtc2File(gunzipSync(readFileSync(out))).src === sha256(readFileSync(webp)).toString('hex'); } catch { return false; }
}

// a PAM (dwebp -pam: RGBA, or RGB) as RGBA8 texels
function readPam(buf) {
  const hdr = {}; let o = 0;
  for (;;) { const e = buf.indexOf(10, o), line = buf.subarray(o, e).toString(); o = e + 1; if (line === 'ENDHDR') break; const [k, v] = line.split(' '); hdr[k] = v; }
  const w = +hdr.WIDTH, h = +hdr.HEIGHT, d = +hdr.DEPTH, px = buf.subarray(o, o + w * h * d);
  if (d === 4) return { w, h, data: new Uint8Array(px) };
  const rgba = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) { rgba[i * 4] = px[i * d]; rgba[i * 4 + 1] = px[i * d + 1]; rgba[i * 4 + 2] = px[i * d + 2]; rgba[i * 4 + 3] = 255; }
  return { w, h, data: rgba };
}

export function encodeMap(webp) {
  const src = readFileSync(webp), tmp = mkdtempSync(join(tmpdir(), 'etc2-'));
  try {
    const pam = join(tmp, 'map.pam'), r = spawnSync('dwebp', ['-quiet', '-pam', webp, '-o', pam]);
    if (r.status !== 0) throw new Error(`dwebp ${webp}: ${r.error?.message || r.stderr}`);
    const img = readPam(readFileSync(pam));
    const levels = mipChain(img.data, img.w, img.h).map((l) => ({ w: l.w, h: l.h, data: encodeLevel('etc2', l.data, l.w, l.h) }));
    writeFileSync(etc2Of(webp), gzipSync(writeEtc2File(img.w, img.h, levels, sha256(src)), { level: 9 }));
  } finally { rmSync(tmp, { recursive: true, force: true }); }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2), check = args.includes('--check'), rest = args.filter((a) => !a.startsWith('--'));
  const maps = rest.length && rest.every((a) => a.endsWith('.webp')) ? rest.map((a) => resolve(a)) : smallMaps(resolve(rest[0] || join(ROOT, 'public', 'models')));
  const stale = maps.filter((m) => !upToDate(m));
  if (check) {
    for (const m of stale) console.log(`stale or missing: ${etc2Of(m)}`);
    process.exit(stale.length ? 1 : 0);
  }
  for (const m of stale) {
    const t0 = Date.now(); encodeMap(m);
    console.log(`${etc2Of(m).split('/').pop()}: ${(statSync(etc2Of(m)).size / 1e6).toFixed(2)} MB, ${Date.now() - t0} ms`);
  }
  if (!stale.length) console.log(`${maps.length} maps up to date`);
}
