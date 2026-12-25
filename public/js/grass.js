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

class Ring {
  constructor(gl, def, n) {
    this.gl = gl; this.def = def; this.cap = 0; this.grow(n);
  }
  // room for n cells a side (never less than before: a quality step down keeps the bigger one)
  grow(n) {
    if (n <= this.cap) return;
    const gl = this.gl, W = Math.ceil(n / T) + 1;
    this.free(); this.cap = n; this.win = new TileWindow(W); this.N = W * T;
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
  prepare(R, c, { high = 0, near = 0, n = 0, floor = 0 } = {}) {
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
        r.lo[s] = lo; r.hi[s] = hi;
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

  // The rings, the nearest first (what stands behind near grass is never shaded on a GPU that tests depth early), each
  // its tiles in view: runs of them, row by row from the nearest row out, go out as one instanced draw (uRect)
  draw(R, p, mark) {
    if (!this.active) return;
    const gl = this.gl, loc = p.u('uRect'), [cx, cz] = this.c;
    gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, this.gust.tex); p.i('uGust', 4).v4('uGustO', this.gust.o).i('uClumps', 3);
    if (R.velOn) { gl.activeTexture(gl.TEXTURE6); gl.bindTexture(gl.TEXTURE_2D, this.gustP.tex); p.i('uGustP', 6).v4('uGustOP', this.gustP.o); }
    gl.activeTexture(gl.TEXTURE3);
    for (const r of this.active) {
      if (r !== this.active[0] || !r.def.near) mark?.('grass'); else mark?.('grassNear');
      gl.bindTexture(gl.TEXTURE_2D, r.tex);
      const { win, def } = r, W = win.W, m = def.spacing * T, half = m / 2, at = def.at || [];
      p.i('uGridN', r.N).f('uSpacing', def.spacing).f('uNear', def.near ? 1 : 0).f('uWide', def.wide ? 1 : 0).f('uTall', def.tall || 1).v4('uBand', r.band);
      const zc = Math.floor(cz / m), geos = def.geos.map((g) => this.mesh(g));
      for (let q = 0; q < 2 * W + 1; q++) {
        const tz = zc + (q & 1 ? -((q + 1) >> 1) : q >> 1);   // (the row the player's in, then one behind and one ahead in turn)
        if (tz < win.z0 || tz >= win.z0 + W) continue;
        let x0 = 0, k0 = -1;
        for (let i = 0; i <= W; i++) {
          const tx = win.x0 + i; let k = -1;
          if (i < W) {
            const s = win.slot(tx, tz), mx = tx * m + half, mz = tz * m + half, dx = Math.max(Math.abs(mx - cx) - half, 0), dz = Math.max(Math.abs(mz - cz) - half, 0), d0 = Math.sqrt(dx * dx + dz * dz);
            const far = Math.hypot(Math.abs(mx - cx) + half, Math.abs(mz - cz) + half);
            // (none under water; past the ring's reach; or wholly inside the ring before it)
            if (r.hi[s] > 0.6 && d0 < r.reach && far > r.band[0]) {
              const vy = (r.hi[s] - r.lo[s]) / 2 + 0.7;
              if (d0 < 0.5 || R.sphereVisible(mx, (r.lo[s] + r.hi[s]) / 2 + 0.5, mz, Math.sqrt(half * half * 2 + vy * vy) + 0.5 + def.spacing)) k = d0 < at[0] ? 0 : d0 < at[1] ? 1 : geos.length - 1;
            }
          }
          if (k === k0) continue;
          if (k0 >= 0) {
            const g = geos[k0], w = (tx - x0) * T;
            gl.bindVertexArray(g.vao); gl.uniform4i(loc, x0 * T, tz * T, w, T);
            gl.drawElementsInstanced(gl.TRIANGLES, g.count, gl.UNSIGNED_SHORT, 0, w * T);
            R.stats.draws++; R.stats.tris += (g.count / 3) * w * T;
          }
          x0 = tx; k0 = k;
        }
      }
    }
    gl.bindVertexArray(null);
    gl.bindTexture(gl.TEXTURE_2D, null); gl.activeTexture(gl.TEXTURE0);   // (an integer texture left on a unit fails any draw whose sampler there is another kind)
  }
}
