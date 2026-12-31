// The seed atlas's renderer: one level built as the server builds it, drawn north up from above (the land out to the
// skirt's edge, the combat area's square bright and its line dashed red), and its facts. Used by the atlas's workers
// (tools/atlas/worker.js); node tools/atlas/render.js <level> [out.png] renders one alone.
import { inTrench } from '../../shared/trenches.js';
import { deflateSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { liveMap, WATER_LEVEL, landmarks, SIGNATURE } from '../../shared/map.js';
import { generateMap } from '../../shared/mapgen.js';
import { levelDefinition, levelLabel, isSavedMap, savedMapName } from '../../shared/levels.js';
import { decodeMap, encodeMap } from '../../shared/mapfile.js';
import { strikeLayout } from '../../shared/gen/base.js';
import { STRIKE } from '../../shared/constants.js';
import { readSavedMap } from '../../server/library.js';
import { biome } from '../../shared/biomes.js';

// the big signature props, drawn as diamonds and named on the card
export const BIG = ['lighthouse', 'windmill', 'chapel', 'water_tower', 'ruined_arch', 'summit_cross'];
const PAL = {
  countryside: { lo: [70, 92, 52], hi: [128, 118, 88], rock: [150, 146, 136], shallow: [38, 70, 96], deep: [20, 40, 60], shore: [150, 140, 105], tree: [34, 58, 30], road: [176, 156, 112] },
  alpineWinter: { lo: [214, 220, 228], hi: [240, 243, 248], rock: [112, 112, 116], shallow: [150, 172, 188], deep: [130, 156, 176], shore: [196, 204, 212], tree: [38, 56, 44], road: [176, 168, 152], steep: [0.7, 0.5], snow: true },
  desert: { lo: [206, 172, 120], hi: [186, 146, 98], rock: [150, 96, 64], shallow: [70, 120, 120], deep: [40, 80, 90], shore: [176, 150, 104], tree: [86, 110, 52], road: [214, 190, 146], steep: [0.7, 0.5] },
  alpineSummer: { lo: [76, 112, 52], hi: [112, 126, 78], rock: [128, 126, 122], shallow: [70, 150, 160], deep: [30, 90, 110], shore: [150, 144, 120], tree: [26, 52, 30], road: [176, 156, 112], steep: [0.72, 0.52], snowLine: 62 },
  islands: { lo: [82, 118, 58], hi: [120, 128, 82], rock: [140, 136, 122], shallow: [62, 160, 168], deep: [18, 52, 96], shore: [222, 206, 158], tree: [30, 70, 34], road: [176, 156, 112], sea: true },
};
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * Math.max(0, Math.min(1, t)));

// level key ('42', '1337', 'hillside-base', 'map:hillside') -> { png: Buffer, stats }; a saved map is read from its
// file (checked, its skirt worked out, as the server does), anything else generated
export function renderLevel(key, stamp = '', { dir } = {}) {
  key = String(key);
  const t0 = Date.now(), saved = isSavedMap(key);
  const layout = saved ? null : levelDefinition(key);
  const bytes = saved ? readSavedMap(key, { log: () => {}, ...(dir ? { dir } : {}) }).bytes : encodeMap(generateMap(layout));
  const map = liveMap(decodeMap(bytes));
  // a strike match's base (shared/gen/base.js), on a level it can be played on: each side's, as a round with that side
  // defending lays it out on a fresh copy of the map - its targets and its AA bunkers
  const bases = map.size >= STRIKE.size ? [0, 1].map((team) => { const d = decodeMap(bytes); strikeLayout(d, team); return d.base; }) : [];
  const B = biome(map.biome), P = PAL[B.key] || PAL.countryside;
  // 360 px across the combat area's square, the skirt round it at the same scale
  const S = map.size, half = S / 2, E = half + (map.skirt?.width ?? 0), N = Math.round(360 * E / half), k = 2 * E / N, px = new Uint8Array(N * N * 3), ice = map.iceY != null;
  let hmin = Infinity, hmax = -Infinity, wet = 0, sq = 0;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = i * k - E + k / 2, z = j * k - E + k / 2;
    if (Math.abs(x) > half || Math.abs(z) > half) continue;
    const h = map.heightAt(x, z); hmin = Math.min(hmin, h); hmax = Math.max(hmax, h); sq++; if (h < WATER_LEVEL) wet++;
  }
  const set = (i, j, c) => { if (i >= 0 && j >= 0 && i < N && j < N) { const o = (j * N + i) * 3; px[o] = c[0]; px[o + 1] = c[1]; px[o + 2] = c[2]; } };
  const get = (i, j) => { const o = (Math.min(N - 1, Math.max(0, j)) * N + Math.min(N - 1, Math.max(0, i))) * 3; return [px[o], px[o + 1], px[o + 2]]; };
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = i * k - E + k / 2, z = j * k - E + k / 2, h = map.heightAt(x, z), out = Math.abs(x) > half || Math.abs(z) > half;
    let c;
    if (h < WATER_LEVEL + 0.05) {
      const d = WATER_LEVEL - h;
      c = ice ? mix(P.shallow, P.deep, d / 3) : P.sea ? (d < 1.7 ? mix(P.shallow, mix(P.shallow, P.deep, 0.35), d / 1.7) : mix(mix(P.shallow, P.deep, 0.55), P.deep, (d - 1.7) / 6)) : mix(P.shallow, P.deep, d / 4);
    } else if (h < WATER_LEVEL + 0.6) c = P.shore;
    else {
      const t = (h - Math.max(WATER_LEVEL, hmin)) / Math.max(1, hmax - Math.max(WATER_LEVEL, hmin));
      c = P.snow ? mix(P.lo, P.hi, t) : t < 0.7 ? mix(P.lo, P.hi, t / 0.7) : mix(P.hi, P.rock, (t - 0.7) / 0.3);
      const n = map.normalAt(x, z);
      if (P.steep) c = mix(c, P.rock, (P.steep[0] - n[1]) / (P.steep[0] - P.steep[1]));
      if (P.snowLine && h > P.snowLine && n[1] > 0.6) c = mix(c, [236, 240, 246], (h - P.snowLine) / 10);
      const sh = Math.max(0.55, Math.min(1.25, 0.9 + (-n[0] * 0.6 - n[2] * 0.6) * 1.4));   // lit from the north-west
      c = c.map((v) => Math.min(255, v * sh));
    }
    set(i, j, out ? c.map((v) => v * 0.8) : c);
  }
  const I = (x) => Math.floor((x + E) / k);
  const line = (ax, az, bx, bz, c) => { const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / (k * 0.5))); for (let t = 0; t <= n; t++) set(I(ax + (bx - ax) * t / n), I(az + (bz - az) * t / n), c); };
  const sk = map.skirt;
  if (sk) {   // the skirt's scenery: fields, farmsteads, trees, its roads
    for (const p of sk.plots || []) for (let a = -p.hx; a <= p.hx; a += k * 0.5) for (let b = -p.hz; b <= p.hz; b += k * 0.5) { const x = p.x + p.ux * a - p.uz * b, z = p.z + p.uz * a + p.ux * b; set(I(x), I(z), mix(get(I(x), I(z)), [150, 130, 70], 0.35)); }
    for (const t of sk.trees || []) set(I(t.x), I(t.z), mix(get(I(t.x), I(t.z)), P.tree, 0.55));
    for (const r of sk.roads || []) for (let q = 1; q < r.pts.length; q++) line(...r.pts[q - 1], ...r.pts[q], P.road.map((v) => v * 0.85));
    for (const f of sk.farms || []) for (let a = -5; a <= 5; a += k * 0.5) for (let b = -3.5; b <= 3.5; b += k * 0.5) set(I(f.x + a), I(f.z + b), [70, 58, 52]);
  }
  for (const t of map.trees) set(I(t.x), I(t.z), mix(get(I(t.x), I(t.z)), P.tree, 0.55));
  let roadLen = 0;
  for (const r of map.roads) if (!r.path) for (let s = 1; s < r.pts.length; s++) {
    const [ax, az] = r.pts[s - 1], [bx, bz] = r.pts[s];
    roadLen += Math.hypot(bx - ax, bz - az);
    const w = r.wide ? Math.max(0, Math.min(r.wide[s - 1], r.wide[s]) - k / 2) : 0, L = Math.hypot(bx - ax, bz - az) || 1, ux = (bz - az) / L, uz = (ax - bx) / L;   // (one made wider: across it too)
    for (let o = -w; o <= w; o += k * 0.5) line(ax + ux * o, az + uz * o, bx + ux * o, bz + uz * o, r.infantry ? mix(P.road, P.lo, 0.45) : P.road);
  }
  const fill = (b, c) => { for (let x = b.min[0]; x <= b.max[0]; x += k * 0.5) for (let z = b.min[2]; z <= b.max[2]; z += k * 0.5) set(I(x), I(z), c); };
  for (const b of map.boxes) if (b.outcrop !== undefined) fill(b, [122, 120, 112]);
  for (const b of map.boxes) if (b.trench !== undefined && b.max[1] < map.trenches[b.trench].ground(...inTrench(map.trenches[b.trench], (b.min[0] + b.max[0]) / 2, (b.min[2] + b.max[2]) / 2)) - 0.1) fill(b, [66, 50, 36]);
  for (const b of map.boxes) if (b.building >= 0 && map.alive[b.id] !== 0 && b.max[1] - b.min[1] > 1.5) fill(b, [70, 58, 52]);
  for (const br of map.bridges || []) for (const id of br.deck) fill(map.boxes[id], [120, 90, 62]);
  // the railway along the front (shared/map.js RAIL) and its line on out: a dark line with ties every few metres
  for (const r of [...(map.railways || []).map((rw) => ({ pts: rw.pts.map((q) => [q[0], q[2]]) })), ...(sk?.rails || [])]) for (let q = 1; q < r.pts.length; q++) {
    line(...r.pts[q - 1], ...r.pts[q], [40, 36, 34]);
    if (q % 3 === 0) { const [ax, az] = r.pts[q - 1], [bx, bz] = r.pts[q], l = Math.hypot(bx - ax, bz - az) || 1, nx = -(bz - az) / l * 2.2, nz = (bx - ax) / l * 2.2; line(bx - nx, bz - nz, bx + nx, bz + nz, [40, 36, 34]); }
  }
  for (const L of map.cableLines || []) for (let s = 0; s <= 200; s++) { const f = s / 200, a = L.lo, b = L.hi; if (s % 4 < 2) set(I(a.x + (b.x - a.x) * f), I(a.z + (b.z - a.z) * f), [30, 30, 30]); }
  const dot = (x, z, r, c) => { for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) if (di * di + dj * dj <= r * r) set(I(x) + di, I(z) + dj, c); };
  const ring = (x, z, r, c) => { for (let a = 0; a < 64; a++) set(Math.round(I(x) + Math.cos(a / 10.2) * r), Math.round(I(z) + Math.sin(a / 10.2) * r), c); };
  const diamond = (x, z, r, c) => { for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) if (Math.abs(di) + Math.abs(dj) <= r) set(I(x) + di, I(z) + dj, Math.abs(di) + Math.abs(dj) === r ? [250, 250, 250] : c); };
  // the strike bases: each target's footprint dark in its side's colour, each AA bunker a white-edged square
  const TEAM_RGB = [[40, 100, 200], [214, 120, 40]];
  const rect = (x, z, w, d, c) => { for (let a = -w / 2; a <= w / 2; a += k * 0.5) for (let b = -d / 2; b <= d / 2; b += k * 0.5) set(I(x + a), I(z + b), c); };
  for (const b of bases) {
    const c = TEAM_RGB[b.team], dark = c.map((v) => v * 0.55);
    for (const t of b.targets) { const q = (t.o ?? 0) & 1; rect(t.x, t.z, q ? t.d : t.w, q ? t.w : t.d, dark); }
    for (const u of b.bunkers) { for (let dj = -4; dj <= 4; dj++) for (let di = -4; di <= 4; di++) set(I(u.cx) + di, I(u.cz) + dj, Math.max(Math.abs(di), Math.abs(dj)) === 4 ? [250, 250, 250] : c); }
  }
  map.hqs.forEach((h, t) => dot(h.x, h.z, 5, t ? [214, 120, 40] : [40, 100, 200]));
  for (const f of map.flags) { dot(f.x, f.z, 4, [255, 255, 255]); dot(f.x, f.z, 3, f.town ? [200, 40, 40] : [240, 200, 40]); }
  for (const m of [...landmarks(map.oil), ...landmarks(map.fort), ...landmarks(map.radar)]) ring(m.x, m.z, 9, [20, 20, 20]);
  const sig = map.props.filter((p) => SIGNATURE[p.t]);
  for (const p of sig) if (BIG.includes(p.t)) diamond(p.x, p.z, 4, [150, 60, 200]);
  for (let t = -map.playBound; t <= map.playBound; t += k) if (Math.floor((t + map.playBound) / 6) % 2 === 0)   // the combat area's line
    for (const [x, z] of [[t, -map.playBound], [t, map.playBound], [-map.playBound, t], [map.playBound, t]]) set(I(x), I(z), [225, 50, 40]);

  const hqd = Math.hypot(map.hqs[0].x - map.hqs[1].x, map.hqs[0].z - map.hqs[1].z);
  const stats = {
    key, id: fileId(key), stamp, seed: saved ? map.seed ?? null : Number.isFinite(+key) ? +key : null, kind: saved ? 'saved' : Number.isFinite(+key) ? 'seed' : 'base', shape: layout?.shape ?? {},
    label: saved ? savedMapName(key).toUpperCase() : levelLabel(key).replace(/^\d+ · /, ''), biome: B.key, size: S, flags: map.flags.length, foot: map.flags.filter((f) => f.foot).length,
    buildings: map.buildings.length, farms: (map.farms || []).length, bridges: (map.bridges || []).length, cable: (map.cableLines || []).length, rail: (map.railways || []).length,
    jetties: (map.jetties || []).length, oil: landmarks(map.oil).length, fort: landmarks(map.fort).length, radar: landmarks(map.radar).length, trees: map.trees.length,
    roadKm: +(roadLen / 1000).toFixed(1), relief: Math.round(hmax - Math.max(hmin, WATER_LEVEL)), water: Math.round(wet / Math.max(1, sq) * 100), hqDist: Math.round(hqd),
    settlements: map.flags.filter((f) => f.town).map((f) => ({ title: f.title, inner: f.inner, houses: map.buildings.filter((b) => Math.hypot((b.x0 + b.x1) / 2 - f.x, (b.z0 + b.z1) / 2 - f.z) < f.inner + 2).length })),
    sig: sig.reduce((a, p) => (a[p.t] = (a[p.t] || 0) + 1, a), {}), ms: 0,
    strike: bases.map((b) => ({ team: b.team, targets: b.targets.length, bunkers: b.bunkers.map((u) => u.kind + (u.tunnel ? '+tunnel' : '')) })),
  };
  stats.ms = Date.now() - t0;
  return { png: encodePng(N, N, px), stats };
}

// a level key as a file name ('map:hillside' -> 'map.hillside')
export const fileId = (key) => String(key).replace(':', '.');

// RGB pixels -> a PNG file (zlib from Node itself: no image library)
const CRC = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
const crc32 = (buf) => { let c = -1; for (const b of buf) c = CRC[(c ^ b) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
function chunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0); out.write(type, 4, 'ascii'); data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}
export function encodePng(w, h, rgb) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 3 + 1)] = 0; Buffer.from(rgb.buffer, rgb.byteOffset + y * w * 3, w * 3).copy(raw, y * (w * 3 + 1) + 1); }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;   // 8 bits, RGB
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 6 })), chunk('IEND', Buffer.alloc(0))]);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const key = process.argv[2] ?? '1337', { png, stats } = renderLevel(key, '', { dir: process.env.MAPS_DIR }), out = process.argv[3] ?? `${key}.png`;
  writeFileSync(out, png);
  console.log(`${out} (${(png.length / 1024).toFixed(0)} KB, ${stats.ms} ms)`, JSON.stringify(stats));
}
