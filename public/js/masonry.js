// Houses in more detail, on every map. Here what follows from how a house stands and what's been knocked out of it, worked
// out apart from the GPU so it can be tested: each house's limewash, which sides of its wall blocks are torn open (the plaster shader
// lets the render break away along them and shows the brick inside, BOX_FS), the courses of brick left standing out from a torn side and
// the rubble at the wall's foot. The trim is houses.js's (`fine`), the drawing renderer.js's (broken...).
//
// It's drawing alone: walls stop what they stopped and nothing is added that anything could collide with. So bricks stand out over a gap
// by OUT at most and lie at a wall's foot no higher than HEAP: more would hide a soldier behind what a bullet goes through.
import { mat4 } from '/fieldkit/core/math.js';
import { turnInstance } from '/shared/frames.js';

export const OUT = 0.28, HEAP = 0.32;
const EPS = 0.02, S = 20, PLASTER = 0, RUIN = 36;
export const ROWS = [[0, 1.0], [1.0, 2.2], [2.2, 3.2], [3.2, 4.2], [4.2, 5.4], [5.4, 6.4], [6.4, 7.4], [7.4, 8.6], [8.6, 9.6]];   // the heights a house's openings lie between
export const fine = (map) => !!map && map.fine !== false;   // (every map's; false: drawn as they were, to compare)

// a wall's colour as the game has always had it, or a house's own: limewash in the colours of its land (the desert's is mud, each a shade of it)
const WASH = {
  islands: [[0.86, 0.85, 0.8], [0.84, 0.8, 0.7], [0.62, 0.72, 0.78], [0.86, 0.72, 0.6], [0.85, 0.78, 0.56], [0.88, 0.87, 0.84], [0.72, 0.8, 0.76], [0.84, 0.66, 0.6]],
  alpine: [[0.82, 0.78, 0.68], [0.8, 0.7, 0.5], [0.84, 0.81, 0.74], [0.78, 0.66, 0.52], [0.72, 0.72, 0.64], [0.83, 0.74, 0.58]],
};
const LIMEWASH = [[0.8, 0.55, 0.3], [0.76, 0.42, 0.31], [0.82, 0.72, 0.5], [0.58, 0.63, 0.48], [0.84, 0.8, 0.7], [0.52, 0.6, 0.66], [0.8, 0.62, 0.42], [0.78, 0.52, 0.44]];
export function wallColour(b, on, biome) {
  const t = b?.tint || [0.75, 0.72, 0.66], l = (t[0] + t[1] + t[2]) / 3;
  if (on && biome === 'desert' && !b.barn) { const k = 0.9 + 0.16 * hash(b.id, 5, 1), r = 0.97 + 0.06 * hash(b.id, 9, 2); return [(t[0] * 0.6 + l * 0.4) * 0.8 * k * r, (t[1] * 0.6 + l * 0.4) * 0.78 * k, (t[2] * 0.6 + l * 0.4) * 0.74 * k / r]; }
  if (b?.sort === 'works') { const k = b.cond === 1 ? 0.82 : 1; return [0.52 * k, 0.33 * k, 0.24 * k]; }   // (bare brick)
  const L = WASH[biome] || (/^alpine/.test(biome) ? WASH.alpine : LIMEWASH);
  if (on && !b.barn) { const c = L[(b.id * 5 + 2) % L.length], k = b.cond === 2 ? 0.45 : b.cond === 1 ? 0.75 : 1; return c.map((v, i) => (v * k + t[i] * 0.8 * (1 - k)) * 0.95); }
  return [(t[0] * 0.6 + l * 0.4) * 0.8, (t[1] * 0.6 + l * 0.4) * 0.78, (t[2] * 0.6 + l * 0.4) * 0.74];
}

const hash = (a, b = 0, c = 0) => { let h = Math.imul(Math.round(a * 97) ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(Math.round(b * 89) + 0x7f4a7c15, 0xc2b2ae35) ^ Math.imul(Math.round(c * 83) + 1, 0x27d4eb2f); h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

// A house's wall blocks and what lies against each of their four sides (0 back along the wall, 1 on along it, 2 under, 3 over), once a
// map: next [side][{ id, a, z }], a..z the stretch of the side it lies against; gap [side][[a, z]] where nothing ever stood that should have
// (a ruin's); in the house's own frame. null: a house that has none of this (a barn's boards)
export function wallsOf(map, b) {
  const C = map._walls ||= new Map(); let W = C.get(b.id);
  if (W !== undefined) return W;
  if (b.barn || b.station || !b.wallIds?.length) { C.set(b.id, null); return null; }
  const t = b.t || 0.4, box = (id) => { const w = map.boxes[id]; return { id, lo: w.lmin ?? w.min, hi: w.lmax ?? w.max, inner: !!w.inner, max: w.maxHp }; };
  W = b.wallIds.map(box).filter((w) => map.boxes[w.id].surface === undefined);
  for (const w of W) {
    const { lo, hi } = w;
    w.wall = w.inner ? 4 : hi[2] <= b.z0 + t + EPS ? 0 : lo[2] >= b.z1 - t - EPS ? 1 : hi[0] <= b.x0 + t + EPS ? 2 : 3;
    w.x = w.inner ? b.partition.alongX ? 0 : 2 : w.wall < 2 ? 0 : 2;   // the axis it runs along
    if (w.inner) w.x = hi[0] - lo[0] > hi[2] - lo[2] ? 0 : 2;
    w.next = [[], [], [], []]; w.gap = [[], [], [], []];
  }
  const roofs = (b.roofIds || []).map(box).filter((r) => !map.boxes[r.id].ghost && !map.boxes[r.id].chimney);
  // (every pair of a house's blocks: numbers alone, most pairs out at the first test)
  const all = [...W, ...roofs];
  for (const w of W) {
    const u = w.x, v = 2 - u, { lo, hi } = w, lv = lo[v], hv = hi[v], lu = lo[u], hu = hi[u], ly = lo[1], hy = hi[1];
    for (const n of all) {
      const nl = n.lo, nh = n.hi;
      if (Math.min(hv, nh[v]) - Math.max(lv, nl[v]) < EPS || n === w) continue;
      const y0 = Math.max(ly, nl[1]), y1 = Math.min(hy, nh[1]);
      if (y1 - y0 > EPS) { if (Math.abs(nh[u] - lu) < EPS) w.next[0].push({ id: n.id, a: y0, z: y1 }); else if (Math.abs(nl[u] - hu) < EPS) w.next[1].push({ id: n.id, a: y0, z: y1 }); continue; }
      const u0 = Math.max(lu, nl[u]), u1 = Math.min(hu, nh[u]);
      if (u1 - u0 > EPS) { if (Math.abs(nh[1] - ly) < EPS) w.next[2].push({ id: n.id, a: u0, z: u1 }); else if (Math.abs(nl[1] - hy) < EPS) w.next[3].push({ id: n.id, a: u0, z: u1 }); }
    }
  }
  if (b.cond === 2) {
    const open = (w, u, y) => (w.wall === 4 ? !!b.partition && u > b.partition.d0 - EPS && u < b.partition.d1 + EPS && y < b.y0 + 2.2
      : (b.doorSpans || []).some(([wi, a, z]) => wi === w.wall && u > a - EPS && u < z + EPS && y < b.y0 + 2.2) || (b.winSpans || []).some(([wi, a, z, r]) => wi === w.wall && u > a - EPS && u < z + EPS && y > b.y0 + ROWS[r][0] && y < b.y0 + ROWS[r][1]));
    for (const w of W) for (let s = 0; s < 4; s++) {
      const u = w.x, k = s < 2 ? 1 : u, c = s === 0 ? w.lo[u] : s === 1 ? w.hi[u] : s === 2 ? w.lo[1] : w.hi[1];
      if (s < 2 && w.wall < 2 && Math.abs(c - (s ? b.x1 : b.x0)) < EPS) continue;   // (the house's own corner)
      if (s === 2 && c < b.y0 + 0.1) continue;
      let at = w.lo[k]; const cover = [...w.next[s]].sort((p, q) => p.a - q.a); cover.push({ a: w.hi[k], z: w.hi[k] });
      for (const n of cover) {
        if (n.a - at > 0.12) { const m = (at + n.a) / 2, o = s % 2 ? 0.1 : -0.1; if (!(s < 2 ? open(w, c + o, m) : open(w, m, c + o))) w.gap[s].push([at, n.a]); }
        at = Math.max(at, n.z);
      }
    }
  }
  // which walls a block's going tears: by its id, for the whole map
  const by = map._tears ||= new Map(), add = (id, w) => { const l = by.get(id); if (!l) by.set(id, [w]); else if (!l.includes(w)) l.push(w); };
  for (const w of W) { w.b = b; add(w.id, w); for (const side of w.next) for (const n of side) add(n.id, w); }
  W.byId = new Map(W.map((w) => [w.id, w]));
  C.set(b.id, W); return W;
}
// the walls that must be looked at again as block id goes or comes back (itself among them)
export const tearsOf = (map, id) => map._tears?.get(id) || NONE;
const NONE = [];
// a block's torn sides, as the wall shader has them: 1, 2, 4, 8 by side, 16 it runs along z
export function tornSides(w, vis) {
  let e = 0;
  for (let s = 0; s < 4; s++) if (w.gap[s].length || w.next[s].some((n) => !vis[n.id])) e |= 1 << s;
  return e ? e | (w.x === 2 ? 16 : 0) : 0;
}
export const BRICK = 32;   // (and brick all over: what stands out from a tear)
export const TORN = 2;     // how it rides in the instance: its colour's red plus this many times the number

// What stands out from a house's torn sides and lies at the foot of its walls, as instances of the unit box (Float32Array), or null.
// fresh(id): fallen just now, its rubble not down yet
const BRICK_COL = [[0.44, 0.22, 0.14], [0.52, 0.29, 0.19], [0.38, 0.19, 0.13], [0.5, 0.36, 0.27]], DUST = [0.47, 0.42, 0.35];
export function brokenOf(map, b, vis, fresh = () => false) {
  const W = wallsOf(map, b);
  const lost = [...(b.roofIds || []), ...(b.slabIds || [])].filter((id) => !vis[id] && !map.boxes[id].ghost && !map.boxes[id].chimney && !map.boxes[id].flue && !fresh(id));   // (its roof's and floors')
  if (!W || (b.cond !== 2 && !lost.length && W.every((w) => vis[w.id]))) return null;
  const out = [], m = mat4.create(), f = b.fr === undefined ? null : map.frames[b.fr], y0 = b.y0, info = ((b.cond ?? 1) + 1) * 1000 + y0, col = wallColour(b, true, map.biome);
  // (where the shader's brick pattern starts, along x and z: a turned house's is the world's turned back)
  const offX = f ? f.c * f.ox + f.s * f.oz : 0, offZ = f ? -f.s * f.ox + f.c * f.oz : 0;
  const put = (x, y, z, sx, sy, sz, c, mat, inf, yaw = 0, pitch = 0, roll = 0, taper = 0) => {
    const a = new Float32Array(S); mat4.compose(m, x, y, z, yaw, pitch, roll, sx, sy, sz); a.set(m); a[3] = a[7] = taper; a[11] = inf; a[16] = c[0]; a[17] = c[1]; a[18] = c[2]; a[19] = mat;
    if (f) turnInstance(a, f);
    out.push(a); if (taper) { const q = Float32Array.from(a); q[15] = -1; out.push(q); }   // (a tapered box goes in twice: BOX_VS uCorner)
  };
  const bare = [col[0] + TORN * BRICK, col[1], col[2]];
  const brick = (x, y, z, k, yaw, pitch, roll, s = 1) => put(x, y, z, (0.16 + 0.1 * hash(x, z, k)) * s, 0.075 * s, 0.115 * s, BRICK_COL[Math.floor(hash(z, x, k + 1) * 4)], RUIN, 2, yaw, pitch, roll);
  const down = new Map();   // rubble: by stretch of wall, how much has come down there
  for (const w of W) {
    const along = w.x, off = along ? offZ : offX, v0 = w.lo[2 - along] + 0.014, v1 = w.hi[2 - along] - 0.014, vm = (v0 + v1) / 2, vt = v1 - v0;
    const at = (u, y, v, su, sy, sv, c = bare, mat = PLASTER, inf = info) => (along ? put(v, y, u, sv, sy, su, c, mat, inf) : put(u, y, v, su, sy, sv, c, mat, inf));
    if (!vis[w.id]) {
      if (!w.inner && !fresh(w.id)) { const u = (w.lo[along] + w.hi[along]) / 2, k = `${w.wall}:${Math.round(u / 1.2)}`, d = down.get(k) || { w, u: 0, n: 0, v: 0 }; d.u += u; d.n++; d.v += (w.hi[1] - w.lo[1]) * (w.hi[along] - w.lo[along]); down.set(k, d); }
      continue;
    }
    for (let s = 0; s < 4; s++) {
      const spans = [...w.gap[s], ...w.next[s].filter((n) => !vis[n.id] && !(map.boxes[n.id].kind === 1)).map((n) => [n.a, n.z])];
      for (const [a, z] of spans) {
        if (s < 2) {   // up a side: each course ends where its last whole brick does, some of them shot away, some only half the wall's thickness
          const c = s ? w.hi[along] : w.lo[along], dir = s ? 1 : -1;
          for (let row = Math.ceil(a / 0.1 - 0.3), top = Math.floor(z / 0.1 + 0.3); row < top; row++) {
            const p = (c + off) / 0.3 + row * 0.5, end = (dir > 0 ? Math.floor(p) + 1 : Math.ceil(p) - 1), r = hash(c, row, w.wall + 7 * b.id), l = Math.min(OUT, Math.abs((end - row * 0.5) * 0.3 - off - c));
            if (l < 0.03 || r < 0.22) continue;
            const half = r < 0.5 ? (r < 0.36 ? -1 : 1) : 0;
            at(c + dir * l / 2, row * 0.1 + 0.05, vm + half * vt / 4, l, 0.092, half ? vt / 2 : vt);
          }
        } else {       // over a top: a course or two in runs, a loose brick; under what hangs: a few bricks not yet fallen
          const c = s === 3 ? w.hi[1] : w.lo[1], row = s === 3 ? Math.ceil(c / 0.1 + 0.15) : Math.floor(c / 0.1 - 0.15); let q = 0;
          for (let u = a; u < z - 0.05; q++) {
            const l = Math.min(z - u, 0.15 * (1 + Math.floor(hash(u, c, q + b.id) * 3))), r = hash(u, c, q + 40);
            const lev = s === 3 ? (r < 0.34 ? 0 : r < 0.8 ? 1 : 2) : r < 0.62 ? 0 : 1;
            if (lev) {
              const y = s === 3 ? Math.min(c + OUT, (row + lev - 1) * 0.1) : row * 0.1, half = hash(u, c, q + 90) < 0.3 ? (r < 0.6 ? -1 : 1) : 0;
              if (Math.abs(y - c) > 0.02) at(u + l / 2, (c + y) / 2, vm + half * vt / 4, l - 0.008, Math.abs(y - c), half ? vt / 2 : vt);
            } else if (s === 3 && l > 0.2 && r < 0.13) { const uu = u + l / 2, vv = vm + (hash(u, q) - 0.5) * 0.15; brick(along ? vv : uu, c + 0.04, along ? uu : vv, q, hash(u, q, 3) * 3, 0, 0); }
            u += l;
          }
        }
      }
      // what never stood lies at the foot too
      if (s === 3 && !w.inner) for (const [a, z] of w.gap[3]) { const k = `${w.wall}:${Math.round((a + z) / 2.4)}`, d = down.get(k) || { w, u: 0, n: 0, v: 0 }; d.u += (a + z) / 2; d.n++; d.v += (z - a) * 1.4; down.set(k, d); }
    }
  }
  // the rubble: a low bank of dust and mortar, bricks and lumps of wall lying as they fell, on both sides of the wall
  const ground = (x, z) => { if (f) { const X = f.ox + f.c * x - f.s * z, Z = f.oz + f.s * x + f.c * z; return map.heightAt(X, Z); } return map.heightAt(x, z); };
  const fl = y0 + (b.floorId !== undefined ? 0.05 : 0), t = b.t || 0.4;
  for (const [key, d] of down) {
    const u = d.u / d.n, wi = d.w.wall, r = (k) => hash(u, wi + b.id * 3, k), big = Math.min(1, 0.35 + d.v * 0.16), sgn = wi === 0 || wi === 2 ? -1 : 1, face = wi === 0 ? b.z0 : wi === 1 ? b.z1 : wi === 2 ? b.x0 : b.x1;
    const spot = (uu, o) => (wi < 2 ? [uu, face + sgn * o] : [face + sgn * o, uu]);
    if ((b.doorSpans || []).some(([w2, a, z]) => w2 === wi && u > a - 0.2 && u < z + 0.2)) continue;   // (not in a doorway)
    for (const [o, share, id] of [[0.45, 1, 0], [-t - 0.4, 0.7, 50]]) {
      const [x, z] = spot(u, o), g = o > 0 ? ground(x, z) : fl, k = big * share, yaw = wi < 2 ? 0 : Math.PI / 2;
      if (o < 0 && (b.storeys || 1) > 1 && b.cond !== 2 && key.length === 0) continue;
      for (let i = 0; i < 2; i++) { const [px, pz] = spot(u + (r(id + i) - 0.5) * 0.9, o); put(px, g + 0.03 * k, pz, (1.5 + 0.7 * r(id + i + 4)) * k + 0.3, 0.95 * k + 0.2, 0.2 * k, DUST.map((c) => c * (0.85 + 0.25 * r(id + i + 8))), RUIN, 2, yaw + (r(id + i + 2) - 0.5) * 0.5, -Math.PI / 2, 0, 0.6); }
      const n = Math.round((o > 0 ? 13 : 8) * k);
      for (let i = 0; i < n; i++) {
        const q = id + 10 + i * 5, [px, pz] = spot(u + (r(q) - 0.5) * 2.1, o + (r(q + 1) - 0.42) * 0.95 * Math.sign(o)), near = 1 - Math.min(1, Math.abs(r(q) - 0.5) * 2), y = o > 0 ? ground(px, pz) : fl;
        brick(px, y + 0.035 + 0.13 * near * k * r(q + 2), pz, i, r(q + 3) * 6.3, (r(q + 4) - 0.5) * 0.9, (r(q + 2) - 0.5) * 0.9);
      }
      for (let i = 0; i < Math.round(2.4 * k); i++) {   // (a lump of wall with its render still on)
        const q = id + 200 + i * 7, [px, pz] = spot(u + (r(q) - 0.5) * 1.5, o + (r(q + 1) - 0.4) * 0.5 * Math.sign(o)), y = o > 0 ? ground(px, pz) : fl, h = 0.13 + 0.1 * r(q + 2);
        put(px, y + h * 0.42, pz, 0.26 + 0.3 * r(q + 3), h, 0.2 + 0.18 * r(q + 4), r(q + 5) < 0.5 ? bare : col, PLASTER, 0, r(q + 6) * 6.3, (r(q + 5) - 0.5) * 0.35, (r(q + 4) - 0.5) * 0.35);
      }
    }
  }
  // what came down of its roof and floors, on whatever of the house is left under it: shards of tile, boards, a beam here and there, plaster
  const lay = (id) => { const k = map.boxes[id]; return [k.lmin ?? k.min, k.lmax ?? k.max]; }, kept = (b.slabIds || []).filter((id) => vis[id]).map(lay);
  for (const id of lost) {
    const [lo, hi] = lay(id), roof = map.boxes[id].kind === 1, r = (k) => hash(id, k, b.id);
    for (let i = 0; i < (roof ? 5 : 4); i++) {
      const q = i * 9, beam = i === 0 && r(1) < 0.4, l = beam ? 1.1 + 1.1 * r(2) : roof ? 0.28 : 0.4 + 0.8 * r(q + 3), e = t + 0.1 + (beam ? l / 2 : 0.3), keep = (v, a, z) => (a + e < z - e ? Math.min(z - e, Math.max(a + e, v)) : (a + z) / 2);
      const x = keep(lo[0] + (hi[0] - lo[0]) * r(q + 4), b.x0, b.x1), z = keep(lo[2] + (hi[2] - lo[2]) * r(q + 5), b.z0, b.z1); let g = fl;
      for (const [a, c] of kept) if (c[1] < lo[1] && c[1] > g && x > a[0] && x < c[0] && z > a[2] && z < c[2]) g = c[1];
      const yaw = r(q + 6) * 6.28, c = 0.75 + 0.45 * r(q + 7);
      if (beam) put(x, g + 0.09, z, 0.11, 0.13, l, [0.2 * c, 0.145 * c, 0.1 * c], 18, 0, yaw, (r(3) - 0.5) * 0.1, 0);
      else if (i === 1) put(x, g + 0.04, z, 0.2 + 0.25 * r(q + 3), 0.05 + 0.06 * r(q + 8), 0.16 + 0.2 * r(q + 2), DUST.map((v) => v * c), RUIN, 2, yaw, (r(q + 2) - 0.5) * 0.3, (r(q + 8) - 0.5) * 0.3, 0.2);
      else if (roof) put(x, g + 0.03 + 0.05 * r(q + 2), z, 0.2, 0.025, l * (0.5 + 0.5 * r(q + 3)), [0.42 * c, 0.2 * c, 0.13 * c], RUIN, 2, yaw, (r(q + 2) - 0.5) * 0.7, (r(q + 8) - 0.5) * 0.6);
      else put(x, g + 0.035 + 0.05 * r(q + 2), z, 0.13, 0.028, l, [0.34 * c, 0.25 * c, 0.16 * c], 18, 0, yaw, (r(q + 2) - 0.5) * 0.18, (r(q + 8) - 0.5) * 0.3);
    }
  }
  const D = new Float32Array(out.length * S); out.forEach((a, i) => D.set(a, i * S));
  return out.length ? D : null;
}

// Weeds at the foot of the walls, more by a house nobody keeps up: ferns, small, as the map's own are (props of the page's alone, `dress`)
export function weedsOf(map) {
  if (map.biome === 'desert' || map.biome === 'alpineWinter') return [];   // (nothing grows there)
  const out = [], own = (b, X, Z) => { const f = b.fr === undefined ? null : map.frames[b.fr]; return f ? [f.c * (X - f.ox) + f.s * (Z - f.oz), f.c * (Z - f.oz) - f.s * (X - f.ox)] : [X, Z]; };
  const mid = (b) => { const f = b.fr === undefined ? null : map.frames[b.fr], x = (b.x0 + b.x1) / 2, z = (b.z0 + b.z1) / 2; return f ? [f.ox + f.c * x - f.s * z, f.oz + f.s * x + f.c * z] : [x, z]; };
  // (in another house, or anybody's doorway: near, doors - the houses close by and theirs)
  let near = [], doors = []; const at = map.buildings.map(mid);
  const taken = (X, Z) => near.some((b) => { const [x, z] = own(b, X, Z); return x > b.x0 - 0.05 && x < b.x1 + 0.05 && z > b.z0 - 0.05 && z < b.z1 + 0.05; }) ||
    doors.some((d) => { const [x, z] = own(map.buildings[d.building], X, Z), [u, v] = d.axis === 'x' ? [x, z] : [z, x]; return u > d.a0 - 0.35 && u < d.a1 + 0.35 && Math.abs(v - d.c) < 1; });
  for (const b of map.buildings) {
    if (b.barn || b.station) continue;
    { const m = at[b.id]; near = map.buildings.filter((q) => (at[q.id][0] - m[0]) ** 2 + (at[q.id][1] - m[1]) ** 2 < 30 * 30); doors = map.doors.filter((d) => near.includes(map.buildings[d.building])); }
    const f = b.fr === undefined ? null : map.frames[b.fr], gap = b.cond === 2 ? 0.7 : b.cond === 1 ? 1.0 : 2.3;
    for (let wi = 0; wi < 4; wi++) {
      const lo = wi < 2 ? b.x0 : b.z0, hi = wi < 2 ? b.x1 : b.z1, r = (k) => hash(b.id * 5 + wi, k, 3);
      for (let a = lo + gap * r(0), k = 1; a < hi; a += gap * (0.4 + 1.2 * r(k)), k++) {
        const o = 0.12 + 0.2 * r(k + 50), x = wi < 2 ? a : wi === 2 ? b.x0 - o : b.x1 + o, z = wi > 1 ? a : wi === 0 ? b.z0 - o : b.z1 + o;
        const X = f ? f.ox + f.c * x - f.s * z : x, Z = f ? f.oz + f.s * x + f.c * z : z;
        if (taken(X, Z)) continue;
        out.push({ t: 'fern', x: X, y: map.heightAt(X, Z) - 0.02, z: Z, yaw: r(k + 9) * 6.28, s: 0.3 + 0.28 * r(k + 70), boxId: -1, support: -1, dress: true });
      }
    }
  }
  return out;
}
