// The grass round the player: rings of clumps, each ring twice as sparse as the one inside it and its clumps as much
// wider, so the field runs on out to ~110 m for about what one ring costs (docs/polish-plan.md 3d).
//
// What a clump is - where it stands, how tall, its kind, the ground's colour under it - is worked out once, on the GPU,
// into a small texture a ring (GRASS_BAKE_FS: 16 bytes a clump, RGBA32UI, which every WebGL2 device can draw into).
// A ring's texture is a window on the map's own grid of cells that wraps round as the player moves: only the tiles
// that come into it are worked out, and those whose ground changes (a crater, ruts, a felled tree: dirty()). Before,
// every vertex of every blade worked its whole clump out again each frame - some 25 texture reads and a dozen noises,
// 16 of the reads the smooth ground's under the near field - where one read does now.
// The wind's gusts and the clouds' shadow, the same for a whole clump, come from a map of their own (GRASS_GUST_FS,
// 2 m a texel, drawn each frame for the next).
// Only the clumps there are go to the GPU: a tile worked out is read back in the background (ClumpList) and its bare cells - road,
// rock, snow, flag squares - left out from then on, and of the rest those its ring's edge leaves nothing of. Drawn whole, nine in ten
// of the grass's vertices came to nothing (in the winter 99 of 100): 700,000 of a frame's 1.3 million on an Intel laptop's settings.

const T = 16;              // cells a tile's side: what's culled, worked out and drawn at once
const GUST = { n: 128, m: 256 };   // the gust map: texels and metres a side (past the last ring's reach either way)
export const GRASS_HIGH = 70;      // m over the ground from which no grass is drawn (under 3 px tall: the overviews)

// The rings, from the inside out: `spacing` m between clumps, reach = cells a side (q.grassNear the first's, q.grass the
// others') x spacing / 2, thinning out over the outer half of it as the next one grows in. wide: clumps spread so far
// that each blade stands on the slope's own height; tall: the blades' height against the near field's - kept lower than
// it, since these stand thicker than the grass once did past ~8 m: measured, a soldier 15-80 m off, standing, crouched
// or lying, shows as clearly against them as against that.
export const RINGS = [
  { spacing: 0.17, near: true, geos: ['near', 'nearMid', 'nearLo'], at: [2.5, 5.5] },   // at: tiles starting nearer than these get the fuller clumps
  { spacing: 0.34, geos: ['mid'], tall: 0.8 },
  { spacing: 0.72, geos: ['far'], wide: true, tall: 0.85 },
  { spacing: 1.5, geos: ['edge'], wide: true, tall: 0.8 },
];
// The floor of grass: where a preset and its relief draw no field (the low preset, relief 7 and on), two light rings,
// ~18 and ~38 m out, in the lite program (G_LITE). Grass hides soldiers lying or crouched in it from bots
// (shared/grass.js), and on high from players: on low they had lain in plain sight. Not removed by relief
// (BF.renderer.grassFloor = 0 to compare)
export const FLOOR = { n: 64, rings: [{ spacing: 0.55, geos: ['floor'] }, { spacing: 1.2, geos: ['floorFar'], wide: true }] };

// clumps by name (grassGeometry)
export const CLUMPS = {
  near: { blades: 11, spread: 0.11, wMin: 0.007, wMax: 0.016, segs: 3, hMin: 0.45, hMax: 1.05, lean: [0.05, 0.3], seed: 11 },
  nearMid: { blades: 8, spread: 0.11, wMin: 0.008, wMax: 0.018, segs: 3, hMin: 0.45, hMax: 1.05, lean: [0.05, 0.3], seed: 11 },
  nearLo: { blades: 6, spread: 0.11, wMin: 0.014, wMax: 0.03, segs: 2, hMin: 0.45, hMax: 1.05, lean: [0.05, 0.3], seed: 11 },
  mid: { blades: 6, spread: 0.19, wMin: 0.014, wMax: 0.026, segs: 2, hMin: 0.5, hMax: 1.0, lean: [0.05, 0.28], seed: 5 },
  far: { blades: 6, spread: 0.42, wMin: 0.03, wMax: 0.055, segs: 1, hMin: 0.55, hMax: 1.0, lean: [0.05, 0.22], seed: 9 },
  edge: { blades: 6, spread: 0.85, wMin: 0.07, wMax: 0.12, segs: 1, hMin: 0.55, hMax: 1.0, lean: [0.05, 0.2], seed: 15 },
  floor: { blades: 3, spread: 0.13, wMin: 0.035, wMax: 0.06, segs: 1, hMin: 0.6, hMax: 1.0, lean: [0.05, 0.2], seed: 7 },
  floorFar: { blades: 4, spread: 0.6, wMin: 0.06, wMax: 0.1, segs: 1, hMin: 0.6, hMax: 1.0, lean: [0.05, 0.2], seed: 7 },
};

// grass clump: curved, tapering blades. vertex = pos3 + (u across blade -1..1, t along blade 0..1, side dir xz) + half-width
export function grassGeometry({ blades = 4, spread = 0.09, wMin = 0.03, wMax = 0.05, segs = 2, hMin = 0.75, hMax = 1.0, lean = [0.04, 0.12], seed = 3 } = {}) {
  let s = seed * 9301 + 49297;
  const rnd = () => { s = (s * 9301 + 49297) % 233280; return s / 233280; };
  const v = [];
  for (let b = 0; b < blades; b++) {
    const r = Math.sqrt(rnd()) * spread, oa = rnd() * Math.PI * 2;
    const ox = Math.cos(oa) * r, oz = Math.sin(oa) * r;
    const a = rnd() * Math.PI, sx = Math.cos(a), sz = Math.sin(a);          // width direction
    const lx = -sz, lz = sx, ln = (lean[0] + rnd() * (lean[1] - lean[0])) * (rnd() < 0.5 ? -1 : 1);
    const h = hMin + rnd() * (hMax - hMin), w = wMin + rnd() * (wMax - wMin);
    const row = (t) => {
      const cx = ox + lx * ln * t * t * h, cz = oz + lz * ln * t * t * h, hw = w * (1 - t * 0.8);
      return [[cx - sx * hw, t * h, cz - sz * hw, -1, t, sx, sz, hw], [cx + sx * hw, t * h, cz + sz * hw, 1, t, sx, sz, hw]];
    };
    const tip = [ox + lx * ln * h, h, oz + lz * ln * h, 0, 1, sx, sz, 0];
    for (let k = 0; k < segs; k++) {
      const [a0, a1] = row(k / segs);
      if (k === segs - 1) { v.push(...a0, ...a1, ...tip); continue; }
      const [b0, b1] = row((k + 1) / segs);
      v.push(...a0, ...a1, ...b0, ...a1, ...b1, ...b0);
    }
  }
  return new Float32Array(v);
}

const mod = (a, n) => ((a % n) + n) % n;

// Which tiles of a ring's window need working out, as runs of slots to draw: pure, so it can be tested (test/grass.test.js).
// A window is W x W tiles of the map's grid; tile (tx, tz) always lives in slot (tx mod W, tz mod W).
export class TileWindow {
  constructor(W) { this.W = W; this.tx = new Int32Array(W * W); this.tz = new Int32Array(W * W); this.ok = new Uint8Array(W * W); this.x0 = 0; this.z0 = 0; }
  slot(tx, tz) { return mod(tz, this.W) * this.W + mod(tx, this.W); }
  clear() { this.ok.fill(0); }
  // the tiles from (tx0, tz0) to (tx1, tz1), those in the window, to be worked out again
  dirty(tx0, tz0, tx1, tz1) {
    const W = this.W;
    for (let z = Math.max(tz0, this.z0); z <= Math.min(tz1, this.z0 + W - 1); z++) for (let x = Math.max(tx0, this.x0); x <= Math.min(tx1, this.x0 + W - 1); x++) this.ok[this.slot(x, z)] = 0;
  }
  // the window moved to start at tile (x0, z0): the runs of tiles missing from it, [first slot x, slot z, how many], each
  // within one row of slots; every one taken as worked out from here on. onTile(slot, tx, tz) is told of each
  move(x0, z0, onTile) {
    const W = this.W, runs = [];
    this.x0 = x0; this.z0 = z0;
    for (let j = 0; j < W; j++) {
      const tz = z0 + mod(j - z0, W); let run = null;
      for (let i = 0; i < W; i++) {
        const tx = x0 + mod(i - x0, W), s = j * W + i;
        if (this.ok[s] && this.tx[s] === tx && this.tz[s] === tz) { run = null; continue; }
        this.ok[s] = 1; this.tx[s] = tx; this.tz[s] = tz; onTile?.(s, tx, tz);
        if (run) run[2]++; else runs.push(run = [i, j, 1]);
      }
    }
    return runs;
  }
}

// A ring's clumps by tile, as read back from its texture: for each tile's slot the cells that have one, where it stands, how large it is
// and when it drops out at the ring's edges (GRASS_VS works all of it out again; this only says which are worth asking about)
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export class ClumpList {
  constructor(W) {
    const n = W * W;
    this.n = new Int16Array(n).fill(-1);   // how many (-1: not known, all its cells)
    this.asked = new Uint8Array(n); this.unread = n;   // being read back; how many are neither known nor asked for (at most)
    this.cell = new Int32Array(n * T * T); this.at = new Float32Array(n * T * T * 4);   // x and z on the map's grid, 16 bits each (cellOf); x, z (m), threshold, size
    // those of them the ring's edges leave anything of, seen from (cx, cz) or up to `slack` m from there: how many (-1: to be worked out)
    this.kept = new Int16Array(n).fill(-1); this.keep = new Int32Array(n * T * T); this.cx = new Float32Array(n); this.cz = new Float32Array(n);
  }
  forget(s) { this.n[s] = this.kept[s] = -1; this.asked[s] = 0; this.unread++; }
  // slot s holds tile (tx, tz): its clumps out of `px`, four numbers a cell, a row of cells `row` of them after the last, the first at `o`
  take(s, tx, tz, px, o, row, def) {
    const C = this.cell, A = this.at, m = def.spacing; let k = s * T * T;
    for (let j = 0; j < T; j++) for (let i = 0; i < T; i++) {
      const q = o + (j * row + i) * 4, size = (px[q + 3] & 1023) * (1.6 / 1023);
      if (size < 0.0099) continue;
      const y = px[q + 1], r1 = (y & 255) / 255, r2 = def.wide ? (r1 * 37.7 + (y >>> 8 & 255) / 255 * 11.3) % 1 : (y >>> 16 & 255) / 255, gx = tx * T + i, gz = tz * T + j;
      C[k] = cellOf(gx, gz); A[k * 4] = (gx + r1) * m; A[k * 4 + 1] = (gz + r2) * m; A[k * 4 + 2] = 0.2 + (px[q + 2] >>> 24) / 255 * 0.799; A[k * 4 + 3] = size; k++;
    }
    this.n[s] = k - s * T * T; this.kept[s] = -1; this.asked[s] = 0;
  }
  // slot s's cells that may show, of the tile (tx, tz) between d0 and d1 m from the field's centre (cx, cz), put into `out` from k on:
  // where to go on from
  put(s, tx, tz, band, slack, d0, d1, cx, cz, out, k) {
    const n = this.n[s], o = s * T * T;
    if (n < 0) return cellsOf(tx, tz, out, k);
    if (d1 < band[2] && !(band[1] > 0 && d0 < band[1])) { const C = this.cell; for (let q = o, e = o + n; q < e; q++) out[k++] = C[q]; return k; }
    const mx = cx - this.cx[s], mz = cz - this.cz[s];
    if (this.kept[s] < 0 || mx * mx + mz * mz > slack * slack) this.trim(s, band, slack, cx, cz);
    const K = this.keep; for (let q = o, e = o + this.kept[s]; q < e; q++) out[k++] = K[q];
    return k;
  }
  trim(s, band, slack, cx, cz) {
    const A = this.at, C = this.cell, K = this.keep, o = s * T * T, b0 = band[0], b1 = band[1], b2 = band[2], b3 = band[3]; let w = o;
    for (let q = o, e = o + this.n[s]; q < e; q++) {
      const dx = A[q * 4] - cx, dz = A[q * 4 + 1] - cz, d = Math.sqrt(dx * dx + dz * dz), th = A[q * 4 + 2], ft = smooth(b2, b3, d - slack);
      let size = A[q * 4 + 3] * (1 - ft * 0.4) * smooth(0, 0.2, th - ft + 0.001);
      if (b1 > 0) size *= smooth(0, 0.2, smooth(b0, b1, d + slack) * 1.2 - 1 + th + 0.001);
      if (size >= 0.008) K[w++] = C[q];   // (the shader leaves out what's under 0.01)
    }
    this.kept[s] = w - o; this.cx[s] = cx; this.cz[s] = cz;
  }
}
const cellOf = (x, z) => x & 0xffff | z << 16;   // (two shorts, as the vertex array reads them)
const cellsOf = (tx, tz, out, k) => { for (let j = 0; j < T; j++) for (let i = 0; i < T; i++) out[k++] = cellOf(tx * T + i, tz * T + j); return k; };   // (all of a tile's)
const LOT = 32, EVERY = 6;   // tiles read back at a time, and in how many frames: a read costs the page by the call more than by its size

class Ring {
  constructor(gl, def, n) {
    this.gl = gl; this.def = def; this.cap = 0; this.grow(n);
  }
  // room for n cells a side (never less than before: a quality step down keeps the bigger one)
  grow(n) {
    if (n <= this.cap) return;
    const gl = this.gl, W = Math.ceil(n / T) + 1;
    this.free(); this.cap = n; this.win = new TileWindow(W); this.N = W * T;
    this.list = new ClumpList(W);
    this.lo = new Float32Array(W * W); this.hi = new Float32Array(W * W);   // each tile's ground, lowest and highest
    this.tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32UI, this.N, this.N);
    for (const [p, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, p, v);
    this.fbo = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.tex, 0);
    gl.bindTexture(gl.TEXTURE_2D, null);
  }
  free() { if (this.tex) { this.gl.deleteTexture(this.tex); this.gl.deleteFramebuffer(this.fbo); this.tex = null; } }
}

export class GrassField {
  constructor(gl) {
    this.gl = gl; this.geo = {}; this.sets = {}; this.key = null; this.baked = 0;   // (baked: tiles worked out in the last frame)
    this.gusts = [0, 1, 2].map(() => {
      const g = { tex: gl.createTexture(), fbo: gl.createFramebuffer(), o: [1e9, 0, 1 / GUST.m, 0] };
      gl.bindTexture(gl.TEXTURE_2D, g.tex); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, GUST.n, GUST.n);
      for (const [p, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, p, v);
      gl.bindFramebuffer(gl.FRAMEBUFFER, g.fbo); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, g.tex, 0);
      return g;
    });
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.bindTexture(gl.TEXTURE_2D, null);
  }
  // a clump's mesh: indexed (the triangle list's shared corners become one vertex each: a quad shades 4 vertices, not 6)
  mesh(name) {
    if (this.geo[name]) return this.geo[name];
    const gl = this.gl, geo = grassGeometry(CLUMPS[name]), seen = new Map(), verts = [], idx = [];
    for (let i = 0; i < geo.length; i += 8) {
      const key = Array.prototype.join.call(geo.subarray(i, i + 8), ',');
      let k = seen.get(key);
      if (k === undefined) { k = verts.length / 8; seen.set(key, k); for (let j = 0; j < 8; j++) verts.push(geo[i + j]); }
      idx.push(k);
    }
    const o = this.geo[name] = { vao: gl.createVertexArray(), count: idx.length, verts: verts.length / 8 };
    gl.bindVertexArray(o.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(verts), gl.STATIC_DRAW);
    for (const [loc, size, off] of [[0, 3, 0], [1, 4, 12], [2, 1, 28]]) { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 32, off); }
    gl.enableVertexAttribArray(3); gl.vertexAttribDivisor(3, 1);   // (the clump's cell: draw)
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(idx), gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    return o;
  }
  remake(name, opts) { Object.assign(CLUMPS[name], opts); delete this.geo[name]; }   // (dev: a clump changed from the console, BF.renderer.grassField.remake('far', { blades: 8 }))
  // a target of the clumps' own kind, a texel big, to draw with their program for the first time (renderer.prewarm)
  warmFbo() { this.warm ||= new Ring(this.gl, { spacing: 1 }, 1); this.warm.win.clear(); return this.warm.fbo; }
  // the ground changed: within the box given (m), or anywhere (a new map, new roads)
  dirty(x0, z0, x1, z1) {
    for (const k in this.sets) for (const r of this.sets[k]) {
      if (x0 === undefined) { r.win.clear(); continue; }
      const m = r.def.spacing * T;   // (a clump stands up to one cell over from its own)
      r.win.dirty(Math.floor((x0 - r.def.spacing) / m), Math.floor((z0 - r.def.spacing) / m), Math.floor(x1 / m), Math.floor(z1 / m));
    }
  }

  // The rings this frame draws, with what they need worked out: called before the scene pass (switching targets inside it
  // would make a tiled GPU write the multisampled scene out and read it back). R: the renderer; c: the field's centre
  // (x, z); high: the camera's height over the ground; near / n: cells a side, the first ring's and the others'
  // reads: whether to ask the GPU for the tiles' clumps (not while the driver is building programs: it would wait for them)
  prepare(R, c, { high = 0, near = 0, n = 0, floor = 0, reads = true } = {}) {
    const lite = !(n > 0), size = lite ? floor : n;
    this.active = null; this.baked = 0;
    if (!(size > 0) || high > GRASS_HIGH) return;
    const gl = this.gl, defs = lite ? FLOOR.rings : RINGS, set = this.sets[lite ? 'floor' : 'field'] ||= defs.map((d) => new Ring(gl, d, d.near ? Math.max(near, T) : size));
    // what the clumps depend on besides the ground's own textures (dirty): a map's flags, fields and palette
    const key = R.grassKey();
    if (key !== this.key) { this.key = key; this.dirty(); }
    const active = []; let inner = null, P = null;
    for (const r of set) {
      const cells = r.def.near ? near : size;
      if (!(cells > 0)) continue;
      r.grow(cells);
      r.reach = cells * r.def.spacing / 2;
      r.band = [inner ? inner[0] : 0, inner ? inner[1] : 0, r.reach * 0.48, r.reach];
      inner = [r.reach * 0.48, r.reach * 0.86];   // the next grows in as this one thins out
      active.push(r);
      const m = r.def.spacing * T, x0 = Math.floor((c[0] - r.reach) / m), z0 = Math.floor((c[1] - r.reach) / m), W = r.win.W;
      const runs = r.win.move(x0, z0, (s, tx, tz) => {
        this.baked++;
        let lo = Infinity, hi = -Infinity; const S = r.def.wide ? 4 : 2;
        for (let j = 0; j <= S; j++) for (let i = 0; i <= S; i++) { const y = R.map.heightAt((tx + i / S) * m, (tz + j / S) * m); if (y < lo) lo = y; if (y > hi) hi = y; }
        r.lo[s] = lo; r.hi[s] = hi; r.list.forget(s);
      });
      if (!runs.length) continue;
      if (!P) { P = R.programs.grassBake; R.grassBakeSetup(P); gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE); gl.bindVertexArray(R.fsTri); }
      gl.bindFramebuffer(gl.FRAMEBUFFER, r.fbo); gl.viewport(0, 0, r.N, r.N);
      P.f('uSpacing', r.def.spacing).i('uGridN', r.N).i2('uOrigin', x0 * T, z0 * T).f('uNear', r.def.near ? 1 : 0).f('uWide', r.def.wide ? 1 : 0);
      if (runs.length === W && runs.every((q) => q[2] === W)) { gl.drawArrays(gl.TRIANGLES, 0, 3); continue; }
      gl.enable(gl.SCISSOR_TEST);
      for (const [i, j, k] of runs) { gl.scissor(i * T, j * T, k * T, T); gl.drawArrays(gl.TRIANGLES, 0, 3); }
      gl.disable(gl.SCISSOR_TEST);
    }
    if (reads) this.read(active);
    // the gusts and the clouds' shadow round the field, on whole texels of the map (so they don't swim). Drawn for the
    // next frame, this one reading the last one's: read by the vertices of the frame that drew it, a tiled GPU can't
    // start on the scene's vertices until every pass before it is done (~1 ms on an M1 Pro)
    const [last, before, g] = this.gusts, st = GUST.m / GUST.n, G = R.programs.grassGust.use();
    g.o[0] = Math.round(c[0] / st) * st; g.o[1] = Math.round(c[1] / st) * st; g.o[3] = Math.round(R.map.heightAt(c[0], c[1]));
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.bindVertexArray(R.fsTri);
    gl.bindFramebuffer(gl.FRAMEBUFFER, g.fbo); gl.viewport(0, 0, GUST.n, GUST.n);
    R.setCommon(G, R.viewProj); G.v4('uGustO', g.o).v2('uGrassWind', R.grassPhase, R.windEase);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    this.gusts = [g, last, before];   // (the one just drawn, this frame's, last frame's: TAA asks where the blades stood)
    this.gust = Math.abs(last.o[0] - g.o[0]) + Math.abs(last.o[1] - g.o[1]) < 12 && R.frameNo - this.gustAt < 3 ? last : g;   // (a camera that jumped, or grass just switched on: this one)
    this.gustP = this.gust === last && Math.abs(last.o[0] - before.o[0]) + Math.abs(last.o[1] - before.o[1]) < 12 ? before : this.gust;
    this.gustAt = R.frameNo;
    gl.bindVertexArray(null); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.active = active; this.lite = lite; this.c = [c[0], c[1]];
  }

  // The tiles worked out and not known yet, asked back from the GPU into a buffer, one lot at a time, the nearest ring's first; looked at
  // once it's there, so nobody waits
  read(active) {
    const gl = this.gl, J = this.job;
    if (J) {
      if (gl.getSyncParameter(J.sync, gl.SYNC_STATUS) !== gl.SIGNALED) return;
      gl.deleteSync(J.sync); this.job = null;
      const px = this.px?.length >= J.size ? this.px : this.px = new Uint32Array(LOT * T * T * 4);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.pbo); gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, px, 0, J.size); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      for (const [r, i, j, k, o] of J.runs) for (let q = 0, W = r.win.W, L = r.list; q < k; q++) { const s = j * W + i + q; if (J.lists.get(r) === L && L.asked[s]) L.take(s, r.win.tx[s], r.win.tz[s], px, o + q * T * 4, k * T, r.def); }   // (worked out again meanwhile, or the ring made larger: asked for again)
    }
    if ((this.turn = (this.turn || 0) + 1) < EVERY || !active.some((r) => r.list.unread)) return;
    this.turn = 0;
    const runs = [], lists = new Map(); let size = 0, left = LOT;
    for (const r of active) {
      const L = r.list, W = r.win.W; if (!L.unread) continue;
      L.unread = 0; lists.set(r, L);
      for (let j = 0; j < W; j++) for (let i = 0, run = null; i < W; i++) {
        const s = j * W + i;
        if (L.n[s] >= 0 || L.asked[s] || !r.win.ok[s]) { run = null; continue; }
        if (!left) { L.unread++; continue; }
        L.asked[s] = 1; left--;
        if (run) run[3]++; else runs.push(run = [r, i, j, 1, 0]);
      }
    }
    if (!runs.length) return;
    for (const q of runs) { q[4] = size; size += q[3] * T * T * 4; }
    if (!this.pbo) { gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.pbo = gl.createBuffer()); gl.bufferData(gl.PIXEL_PACK_BUFFER, LOT * T * T * 16, gl.STREAM_READ); }
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.pbo);
    let on = null;
    for (const [r, i, j, k, o] of runs) { if (on !== r) gl.bindFramebuffer(gl.FRAMEBUFFER, (on = r).fbo); gl.readPixels(i * T, j * T, k * T, T, gl.RGBA_INTEGER, gl.UNSIGNED_INT, o * 4); }
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    if (sync) this.job = { sync, runs, lists, size };   // (none: the context is lost)
  }
  // The clumps to draw, ring by ring and each ring's meshes in turn (r.from: where each one's begin), from the tiles in view, the row the
  // player's in first and then one behind and one ahead in turn; sent in one go, into three buffers used in turn (the last frames' may still
  // be drawn from)
  gather(R) {
    const gl = this.gl, [cx, cz] = this.c, B = this.cells ||= { at: 0, ib: [], size: [0, 0, 0], data: new Int32Array(1 << 14), on: null }, tiles = this.tiles ||= [], all = !!R.skip?.clumpLists;   // (all: every cell, to compare)
    let n = 0;
    for (const r of this.active) {
      const { win, def, list } = r, W = win.W, m = def.spacing * T, half = m / 2, at = def.at || [], G = def.geos.length, zc = Math.floor(cz / m), from = r.from ||= new Int32Array(G + 1);
      let nt = 0;
      const wrap = (win.x0 % W + W) % W;
      for (let q = 0; q < 2 * W + 1; q++) {
        const tz = zc + (q & 1 ? -((q + 1) >> 1) : q >> 1);
        if (tz < win.z0 || tz >= win.z0 + W) continue;
        const row = win.slot(win.x0, tz) - wrap;
        for (let i = 0; i < W; i++) {
          const tx = win.x0 + i, s = row + (wrap + i) % W;
          if (!all && !list.n[s] || !(r.hi[s] > 0.6)) continue;   // (bare; under water)
          const mx = tx * m + half, mz = tz * m + half, ax = Math.abs(mx - cx), az = Math.abs(mz - cz), dx = Math.max(ax - half, 0), dz = Math.max(az - half, 0), d0 = Math.sqrt(dx * dx + dz * dz);
          const fx = ax + half, fz = az + half, d1 = Math.sqrt(fx * fx + fz * fz);
          if (!(d0 < r.reach && d1 > r.band[0])) continue;   // (past the ring's reach, or wholly inside the ring before it)
          const vy = (r.hi[s] - r.lo[s]) / 2 + 0.7;
          if (d0 >= 0.5 && !R.sphereVisible(mx, (r.lo[s] + r.hi[s]) / 2 + 0.5, mz, Math.sqrt(half * half * 2 + vy * vy) + 0.5 + def.spacing)) continue;
          tiles[nt++] = s; tiles[nt++] = tx; tiles[nt++] = tz; tiles[nt++] = d0; tiles[nt++] = d1; tiles[nt++] = d0 < at[0] ? 0 : d0 < at[1] ? 1 : G - 1;
        }
      }
      if (B.data.length < n + nt / 6 * T * T) { const d = new Int32Array((n + nt / 6 * T * T) * 2); d.set(B.data.subarray(0, n)); B.data = d; }
      for (let k = 0; k < G; k++) { from[k] = n; for (let t = 0; t < nt; t += 6) if (tiles[t + 5] === k) n = all ? cellsOf(tiles[t + 1], tiles[t + 2], B.data, n) : list.put(tiles[t], tiles[t + 1], tiles[t + 2], r.band, def.spacing * 3, tiles[t + 3], tiles[t + 4], cx, cz, B.data, n); }
      from[G] = n;
    }
    B.at = (B.at + 1) % 3;
    gl.bindBuffer(gl.ARRAY_BUFFER, B.on = B.ib[B.at] ||= gl.createBuffer());
    if (B.size[B.at] < n) gl.bufferData(gl.ARRAY_BUFFER, (B.size[B.at] = Math.max(8192, n * 2)) * 4, R.often || gl.DYNAMIC_DRAW);
    if (n) gl.bufferSubData(gl.ARRAY_BUFFER, 0, B.data, 0, n);
    this.drawn = n;
  }
  // The rings, the nearest first (what stands behind near grass is never shaded on a GPU that tests depth early), each
  // its clumps in the tiles in view (gather), the nearest row's first, one instanced draw a mesh
  draw(R, p, mark) {
    if (!this.active) return;
    const gl = this.gl, [cx, cz] = this.c;
    this.gather(R);
    gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, this.gust.tex); p.i('uGust', 4).v4('uGustO', this.gust.o).i('uClumps', 3);
    if (R.velOn) { gl.activeTexture(gl.TEXTURE6); gl.bindTexture(gl.TEXTURE_2D, this.gustP.tex); p.i('uGustP', 6).v4('uGustOP', this.gustP.o); }
    gl.activeTexture(gl.TEXTURE3);
    for (const r of this.active) {
      if (r !== this.active[0] || !r.def.near) mark?.('grass'); else mark?.('grassNear');
      gl.bindTexture(gl.TEXTURE_2D, r.tex);
      const def = r.def;
      p.i('uGridN', r.N).f('uSpacing', def.spacing).f('uNear', def.near ? 1 : 0).f('uWide', def.wide ? 1 : 0).f('uTall', def.tall || 1).v4('uBand', r.band);
      for (let k = 0; k < def.geos.length; k++) {
        const at = r.from[k], n = r.from[k + 1] - at; if (!n) continue;
        const g = this.mesh(def.geos[k]);
        gl.bindVertexArray(g.vao); gl.bindBuffer(gl.ARRAY_BUFFER, this.cells.on); gl.vertexAttribIPointer(3, 2, gl.SHORT, 4, at * 4);
        gl.drawElementsInstanced(gl.TRIANGLES, g.count, gl.UNSIGNED_SHORT, 0, n);
        R.stats.draws++; R.stats.tris += (g.count / 3) * n;
      }
    }
    gl.bindVertexArray(null);
    gl.bindTexture(gl.TEXTURE_2D, null); gl.activeTexture(gl.TEXTURE0);   // (an integer texture left on a unit fails any draw whose sampler there is another kind)
  }
}
