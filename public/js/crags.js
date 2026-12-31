// The rock an outcrop is drawn as (shared/outcrops.js), made from the very blocks that stop shots and soldiers: a surface laid
// round them - their corners knocked off, their beds standing in and out of the face, all of it roughened - and cut into
// triangles at three sizes (surface nets). And the scree under its face: small broken stones, drawing alone, none higher over
// the ground than LOW. Apart from the page and the GPU: the map's worker makes them (roadtex-worker.js), cragfield.js draws
// them, test/outcrops.test.js holds them to the blocks.
export const LOW = 0.3;
// cell: metres between the surface's points; to: how far off that level is drawn (m)
export const LEVELS = [{ cell: 0.24, to: 26 }, { cell: 0.45, to: 75 }, { cell: 0.95, to: 1e9 }];
const SINK = 1.1;   // m it goes on under the ground (a shell's crater at its foot)
// words of 32 bits a vertex: x, y, z, the normal (3 signed bytes and one spare), and four bytes: occlusion, the shade of its block, height over the
// ground (0-4 m), 1 for a stone
export const STRIDE = 5;

const mix = (a, b, t) => a + (b - a) * t;
const hash = (x, y, z) => { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1274126177); h = Math.imul(h ^ (h >>> 13), 1103515245); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
// smooth noise in space, 0..1
function noise(x, y, z) {
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z), u = x - i, v = y - j, w = z - k, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v), c = w * w * (3 - 2 * w);
  return mix(mix(mix(hash(i, j, k), hash(i + 1, j, k), a), mix(hash(i, j + 1, k), hash(i + 1, j + 1, k), a), b), mix(mix(hash(i, j, k + 1), hash(i + 1, j, k + 1), a), mix(hash(i, j + 1, k + 1), hash(i + 1, j + 1, k + 1), a), b), c);
}

// How far a point is from an outcrop's surface (under 0: inside it). near: which blocks count about there (nearBlocks)
const ROUND = 0.07, BEDS = 0.62;
export function cragField(o) {
  const B = o.blocks.map((b, k) => {
    // its corners knocked off, each its own way and by its own amount (measured along the cut)
    const cuts = [];
    for (let q = 0; q < 4; q++) {
      const sx = q & 1 ? 1 : -1, sz = q & 2 ? 1 : -1, r = (n) => hash(o.seed * 31 + k, q, n);
      const small = Math.min(b.hx, b.hz, 1);
      { const n = [sx * mix(0.35, 0.8, r(0)), mix(0.4, 0.9, r(1)), sz * mix(0.35, 0.8, r(2))], l = Math.hypot(...n); cuts.push([n[0] / l, n[1] / l, n[2] / l, mix(0.08, 0.28, r(3)) * small, sx, sz]); }
      { const n = [sx * mix(0.4, 0.9, r(4)), 0, sz * mix(0.4, 0.9, r(5))], l = Math.hypot(...n); cuts.push([n[0] / l, 0, n[2] / l, mix(0.04, 0.2, r(6)) * small, sx, sz]); }
    }
    return { ...b, k, cuts, r: Math.hypot(b.hx, b.hz) + 0.5, tip: (hash(o.seed, k, 77) - 0.5) * 0.13, tip2: (hash(o.seed, k, 78) - 0.5) * 0.13 };
  });
  const S = o.seed * 13.7;
  let last = 0;   // (the block nearest the point last asked about)
  // the plain blocks' own distance
  const box = (b, x, y, z) => {
    const dx = x - b.x, dz = z - b.z, qx = Math.abs(b.c * dx + b.s * dz) - b.hx, qz = Math.abs(b.c * dz - b.s * dx) - b.hz, qy = Math.max(y - b.y1, b.y0 - y);
    const ox = Math.max(qx, 0), oy = Math.max(qy, 0), oz = Math.max(qz, 0);
    return Math.sqrt(ox * ox + oy * oy + oz * oz) + Math.min(Math.max(qx, qy, qz), 0);
  };
  const plain = (x, y, z, list = B) => { let d = 1e9; for (const b of list) { const e = box(b, x, y, z); if (e < d) d = e; } return d; };
  const at = (x, y, z, list = B) => {
    // well off the surface the plain blocks will do (most of the grid it's asked for)
    let d = plain(x, y, z, list);
    if (d > 0.7 || d < -0.8) return d;
    // the beds: layers of uneven thickness dipping a little, each standing in or out of the face, a groove between them
    const yb = (y + x * 0.07 - z * 0.05) / BEDS + 0.55 * noise(y * 0.7 + S, 3.5, 1.5), bed = Math.floor(yb), f = yb - bed, groove = Math.max(0, 1 - Math.min(f, 1 - f) * 9);
    const n1 = noise(x * 0.85 + S, y * 0.85, z * 0.85) - 0.5, n2 = noise(x * 2.3, y * 2.9 + S, z * 2.3) - 0.5, n3 = noise(x * 0.62 + n2 * 0.5, y * 0.4 + 9.5, z * 0.62 + S) - 0.5;
    d = 1e9;
    for (const b of list) {
      const dx = x - b.x, dz = z - b.z;
      const u = b.c * dx + b.s * dz, w = b.c * dz - b.s * dx, own = hash(bed, b.k, o.seed), inset = (own - 0.42) * 0.2 + groove * 0.1 * (0.4 + own);
      const hx = b.hx - inset, hz = b.hz - inset, top = b.y1 + u * b.tip + w * b.tip2;   // (its top a little tipped)
      const qx = Math.abs(u) - hx + ROUND, qz = Math.abs(w) - hz + ROUND, qy = Math.max(y - top, b.y0 - y) + ROUND;
      const ox = Math.max(qx, 0), oy = Math.max(qy, 0), oz = Math.max(qz, 0);
      let e = Math.sqrt(ox * ox + oy * oy + oz * oz) + Math.min(Math.max(qx, qy, qz), 0) - ROUND;
      if (e < d + 0.4) for (const c of b.cuts) { const g = (u - c[4] * b.hx) * c[0] + (y - b.y1) * c[1] + (w - c[5] * b.hz) * c[2] + c[3]; if (g > e) e = g; }
      if (e < d) { last = b.k; d = e; }
    }
    // flakes broken off the faces: each patch of it (the nearest of the points strewn about) in or out as a whole, their edges sharp
    const X = x * 1.25, Y = y * 1.7, Z = z * 1.25, i = Math.floor(X - 0.5), j = Math.floor(Y - 0.5), k = Math.floor(Z - 0.5); let q = 1e9, flake = 0;
    for (let a = 0; a < 8; a++) { const I = i + (a & 1), J = j + ((a >> 1) & 1), K = k + (a >> 2), r = hash(I, J, K), t = (I + 0.2 + 0.6 * r - X) ** 2 + (J + 0.2 + 0.6 * ((r * 37) % 1) - Y) ** 2 + (K + 0.2 + 0.6 * ((r * 91) % 1) - Z) ** 2; if (t < q) { q = t; flake = (r * 173) % 1; } }
    const crack = Math.max(0, 1 - Math.abs(n3) * 24);   // (and cracks wandering down through it)
    return d - n1 * 0.13 - n2 * 0.07 + (flake - 0.45) * 0.13 + crack * 0.13 - 0.015;
  };
  return { at, box, plain, blocks: B, last: () => last };
}

const F32 = new Float32Array(1), U8 = new Uint8Array(F32.buffer);
const snorm = (v) => Math.round(Math.max(-1, Math.min(1, v)) * 127), unorm = (v) => Math.round(Math.max(0, Math.min(1, v)) * 255);
function packer() {   // (vertices as they grow: floats and bytes in one buffer)
  let buf = new ArrayBuffer(STRIDE * 4 * 1024), f = new Float32Array(buf), i8 = new Int8Array(buf), u8 = new Uint8Array(buf), n = 0;
  return {
    get n() { return n; },
    push(x, y, z, nx, ny, nz, ao, shade, up, stone) {
      if ((n + 1) * STRIDE > f.length) { const b = new ArrayBuffer(buf.byteLength * 2); new Uint8Array(b).set(u8); buf = b; f = new Float32Array(buf); i8 = new Int8Array(buf); u8 = new Uint8Array(buf); }
      const o = n * STRIDE, b = o * 4 + 12; f[o] = x; f[o + 1] = y; f[o + 2] = z;
      i8[b] = snorm(nx); i8[b + 1] = snorm(ny); i8[b + 2] = snorm(nz); i8[b + 3] = 0;
      u8[b + 4] = unorm(ao); u8[b + 5] = unorm(shade); u8[b + 6] = unorm(up / 4); u8[b + 7] = stone ? 255 : 0;
      return n++;
    },
    done: () => u8.slice(0, n * STRIDE * 4),
  };
}

// one level of an outcrop's rock -> { v (bytes, STRIDE words a vertex), idx } (heightAt: the ground it stands in)
export function cragMesh(o, heightAt, cell, field = cragField(o)) {
  let x0 = 1e9, y0 = 1e9, z0 = 1e9, x1 = -1e9, y1 = -1e9, z1 = -1e9;
  for (const b of field.blocks) { const r = b.r; x0 = Math.min(x0, b.x - r); x1 = Math.max(x1, b.x + r); z0 = Math.min(z0, b.z - r); z1 = Math.max(z1, b.z + r); y1 = Math.max(y1, b.y1); y0 = Math.min(y0, heightAt(b.x, b.z)); }
  x0 -= cell; z0 -= cell; y0 -= SINK + 1; x1 += cell * 2; z1 += cell * 2; y1 += 0.4 + cell * 2;
  const nx = Math.ceil((x1 - x0) / cell) + 1, ny = Math.ceil((y1 - y0) / cell) + 1, nz = Math.ceil((z1 - z0) / cell) + 1, sx = 1, sy = nx, sz = nx * ny;
  const D = new Float32Array(nx * ny * nz).fill(1), near = [], close = [];
  // the field over the grid, a column at a time, each asking only the blocks that reach it
  for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) {
    const x = x0 + i * cell, z = z0 + k * cell; near.length = 0; let top = -1e9;
    for (const b of field.blocks) if ((b.x - x) ** 2 + (b.z - z) ** 2 < (b.r + cell) ** 2) { near.push(b); if (b.y1 > top) top = b.y1; }
    if (!near.length) continue;
    const g = heightAt(x, z) - SINK - 2 * cell;
    for (let j = 0; j < ny; j++) { const y = y0 + j * cell; if (y > top + 0.4 + cell) break; if (y > g) D[i + j * sy + k * sz] = field.at(x, y, z, near); else D[i + j * sy + k * sz] = -1; }
  }
  const P = packer(), idx = [], id = new Int32Array(nx * ny * nz).fill(-1), E = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  const corner = [0, sx, sy, sx + sy, sz, sx + sz, sy + sz, sx + sy + sz], v = new Float64Array(8);
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const c = i + j * sy + k * sz; let mask = 0;
    for (let q = 0; q < 8; q++) { v[q] = D[c + corner[q]]; if (v[q] < 0) mask |= 1 << q; }
    if (mask === 0 || mask === 255) continue;
    let px = 0, py = 0, pz = 0, m = 0;   // the middle of where the surface crosses the cell's edges
    for (const [a, b] of E) { if (((mask >> a) & 1) === ((mask >> b) & 1)) continue; const t = v[a] / (v[a] - v[b]); px += mix(a & 1, b & 1, t); py += mix((a >> 1) & 1, (b >> 1) & 1, t); pz += mix(a >> 2, b >> 2, t); m++; }
    const x = x0 + (i + px / m) * cell, y = y0 + (j + py / m) * cell, z = z0 + (k + pz / m) * cell, ground = heightAt(x, z);
    if (y < ground - SINK) continue;
    near.length = close.length = 0; for (const b of field.blocks) if ((b.x - x) ** 2 + (b.z - z) ** 2 < (b.r + 1.4) ** 2) { near.push(b); if (field.box(b, x, y, z) < 0.75) close.push(b); }
    const e = Math.max(0.05, cell * 0.3), f = (a, b, d) => field.at(x + a * e, y + b * e, z + d * e, close);
    const a = f(1, -1, -1), b = f(-1, -1, 1), d = f(-1, 1, -1), g = f(1, 1, 1); let ax = a - b - d + g, ay = -a - b + d + g, az = -a + b - d + g; const l = Math.hypot(ax, ay, az) || 1; ax /= l; ay /= l; az /= l;
    // occlusion: how much sooner than in the open the way out meets rock or ground
    let ao = 1;
    for (const [h, w] of [[0.25, 0.5], [0.7, 0.5], [1.4, 0.35]]) { const X = x + ax * h, Y = y + ay * h, Z = z + az * h, open = Math.min(field.plain(X, Y, Z, near), (Y - ground) * 0.9 + 0.12); ao -= w * Math.max(0, 1 - open / h) * 0.8; }
    field.at(x, y, z, close);
    id[c] = P.push(x, y, z, ax, ay, az, Math.max(ao, 0.12), hash(o.seed, field.last(), 5), y - ground, false);
  }
  const quad = (a, b, c, d, flip) => { if (a < 0 || b < 0 || c < 0 || d < 0) return; if (flip) idx.push(a, c, b, a, d, c); else idx.push(a, b, c, a, c, d); };
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const c = i + j * sy + k * sz, s = D[c] < 0;
    if (s !== D[c + sx] < 0) quad(id[c - sy - sz], id[c - sz], id[c], id[c - sy], !s);
    if (s !== D[c + sy] < 0) quad(id[c - sx - sz], id[c - sx], id[c], id[c - sz], !s);
    if (s !== D[c + sz] < 0) quad(id[c - sx - sy], id[c - sy], id[c], id[c - sx], !s);
  }
  return { v: P.done(), idx: P.n > 65535 ? new Uint32Array(idx) : new Uint16Array(idx) };
}

// the scree under its face: stones strewn downhill, thickest against the rock, most of each in the ground
// -> { v, idx, stones: [x, z, first index, count, ...] }
const ICO = (() => { const t = (1 + Math.sqrt(5)) / 2, V = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].map((p) => p.map((q) => q / Math.hypot(1, t)));
  return { V, F: [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]] }; })();
export function screeOf(o, heightAt, C, S) {
  const P = packer(), idx = [], stones = [], n = Math.round(o.r * 28), inside = (x, z, pad) => o.blocks.some((b) => { const dx = x - b.x, dz = z - b.z; return Math.abs(b.c * dx + b.s * dz) < b.hx + pad && Math.abs(b.c * dz - b.s * dx) < b.hz + pad; });
  for (let k = 0; k < n; k++) {
    const r = (q) => hash(o.seed * 101 + 7, k, q), b = o.blocks[Math.floor(r(0) * o.blocks.length)];
    // out from a block's edge toward the face's side, the nearer the likelier; a few round the rest of it
    const out = r(1) * r(2) * r(12) * 9, side = r(3) < 0.8 ? 1 : -0.4, x = b.x + C * (r(4) - 0.5) * 3 - S * side * (b.hz + out), z = b.z + S * (r(4) - 0.5) * 3 + C * side * (b.hz + out);
    if (inside(x, z, -0.05)) continue;
    const big = r(5) ** 2.2, w = mix(0.05, 0.27, big), h = w * mix(0.9, 1.5, r(6)), g = heightAt(x, z), sunk = h * mix(0.15, 0.5, r(7)), yaw = r(8) * 6.283, cy = Math.cos(yaw), sy = Math.sin(yaw), long = mix(0.65, 1, r(9)), shade = r(10);
    const V = ICO.V.map((p, q) => { const j = mix(0.68, 1.08, hash(o.seed, k * 16 + q, 9)), a = p[0] * w * j, c = p[2] * w * long * j; return [x + a * cy + c * sy, g - sunk + (Math.min(p[1], 0.62) * 0.6 + 0.5) * h * j, z - a * sy + c * cy]; });
    const top = Math.max(...V.map((p) => p[1] - heightAt(p[0], p[2]))); if (top > LOW) for (const p of V) p[1] -= top - LOW;
    const first = idx.length;
    for (const f of ICO.F) {
      const [a, c, d] = f.map((q) => V[q]), e = c.map((q, i) => q - a[i]), m = d.map((q, i) => q - a[i]); let nn = [e[1] * m[2] - e[2] * m[1], e[2] * m[0] - e[0] * m[2], e[0] * m[1] - e[1] * m[0]]; const l = Math.hypot(...nn) || 1; nn = nn.map((q) => q / l);
      if (a[1] < g - 0.1 && c[1] < g - 0.1 && d[1] < g - 0.1) continue;
      for (const p of [a, c, d]) idx.push(P.push(...p, ...nn, 0.45 + 0.55 * Math.max(0, Math.min(1, (p[1] - g) / (h + 0.02) + 0.2)), shade, Math.max(0, p[1] - g), true));
    }
    stones.push(x, z, first, idx.length - first);
  }
  return { v: P.done(), idx: P.n > 65535 ? new Uint32Array(idx) : new Uint16Array(idx), stones: new Float32Array(stones) };
}

// where a round that struck a block at (x, y, z), out of its face along n, meets the rock as it's drawn: [x, y, z, its own way out], for the hole
// it leaves; null where the rock isn't within reach there (a corner knocked off)
export function onRock(field, x, y, z, nx, ny, nz) {
  let t = 0.4;
  for (let k = 0; k < 10; k++) { const d = field.at(x + nx * t, y + ny * t, z + nz * t); if (Math.abs(d) < 0.004) break; t -= d * 0.85; if (t < -0.5) return null; }
  const X = x + nx * t, Y = y + ny * t, Z = z + nz * t, e = 0.05, g = [field.at(X + e, Y, Z) - field.at(X - e, Y, Z), field.at(X, Y + e, Z) - field.at(X, Y - e, Z), field.at(X, Y, Z + e) - field.at(X, Y, Z - e)], l = Math.hypot(...g);
  return Math.abs(field.at(X, Y, Z)) < 0.03 && l > 0 ? [X, Y, Z, g[0] / l, g[1] / l, g[2] / l] : null;
}

// ferns in the angle between rock and ground: props as a house's weeds are (masonry.js weedsOf), drawing alone
export function plantsOf(outcrops, heightAt) {
  const out = [];
  for (const o of outcrops) for (const [k, b] of o.blocks.entries()) {
    if (b.y0 > heightAt(b.x, b.z)) continue;   // (a bed up in the rock)
    const n = Math.round((b.hx + b.hz) * 1.7), r = (q, i) => hash(o.seed * 57 + k, i, q);
    for (let i = 0; i < n; i++) {
      const side = Math.floor(r(1, i) * 4), a = r(2, i) * 2 - 1, off = 0.1 + 0.22 * r(3, i), u = side < 2 ? a * b.hx : (side === 2 ? -1 : 1) * (b.hx + off), v = side < 2 ? (side ? 1 : -1) * (b.hz + off) : a * b.hz;
      const x = b.x + b.c * u - b.s * v, z = b.z + b.s * u + b.c * v;
      if (o.blocks.some((q) => { const dx = x - q.x, dz = z - q.z; return Math.abs(q.c * dx + q.s * dz) < q.hx + 0.04 && Math.abs(q.c * dz - q.s * dx) < q.hz + 0.04; })) continue;
      out.push({ t: 'fern', x, y: heightAt(x, z) - 0.02, z, yaw: r(4, i) * 6.28, s: 0.32 + 0.3 * r(5, i), boxId: -1, support: -1, dress: true });
    }
  }
  return out;
}

// everything that's drawn of a level's outcrops: [{ levels: [{ v, idx } x 3], scree }]. turn: turnOf (shared/outcrops.js)
export function cragsOf(outcrops, heightAt, turn) {
  return outcrops.map((o) => { const f = cragField(o); return { levels: LEVELS.map((L) => cragMesh(o, heightAt, L.cell, f)), scree: screeOf(o, heightAt, ...turn(o.turn)) }; });
}
