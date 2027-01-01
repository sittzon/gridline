// The earth of a trench (shared/trenches.js) as it's drawn: the spoil round it as one lumpy surface over the same heights the solid
// columns have, its walls, floor and steps, and the water standing in the shell holes about. Made in the map's worker
// (roadtex-worker.js), so nothing is imported here. The woodwork: trenchwork.js.
//
// words of 32 bits a vertex: x, y, z, the normal (3 signed bytes and one spare), and four bytes: how open to the sky, what it is
// (0 spoil, 1/3 wall, 2/3 floor, 1 water), how far under the ground's own height (0-2 m; on the
// spoil how far out it is), how thin it lies (it runs out in patches there)
export const STRIDE = 5;
export const BAGS = 0.2;   // m the earth lies lower where sandbags lie on it (trenchwork.js), so they come up to the solid earth

function packer() {
  let cap = 4096, n = 0, buf = new ArrayBuffer(cap * STRIDE * 4), f = new Float32Array(buf), i8 = new Int8Array(buf), u8 = new Uint8Array(buf);
  const s8 = (v) => Math.max(-127, Math.min(127, Math.round(v * 127))), un = (v) => Math.max(0, Math.min(255, Math.round(v * 255)));
  return {
    push(x, y, z, nx, ny, nz, open, what, under, out) {
      if (n === cap) { const old = u8; cap *= 2; buf = new ArrayBuffer(cap * STRIDE * 4); f = new Float32Array(buf); i8 = new Int8Array(buf); u8 = new Uint8Array(buf); u8.set(old); }
      const a = n * STRIDE, b = a * 4; f[a] = x; f[a + 1] = y; f[a + 2] = z; i8[b + 12] = s8(nx); i8[b + 13] = s8(ny); i8[b + 14] = s8(nz);
      u8[b + 16] = un(open); u8[b + 17] = un(what / 3); u8[b + 18] = un(under / 2); u8[b + 19] = un(out); return n++;
    },
    done: () => new Uint32Array(buf.slice(0, n * STRIDE * 4)), get n() { return n; },
  };
}
const ease = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// one trench's earth -> { v, idx }
export function earthMesh(t, CELL, deep) {
  // (drawn further than what's solid: past every cell where the ground was let down, since where it climbs back it's as steep as a
  // cliff and drawn as rock; there the earth lies a hair over it, fraying into the grass at last)
  const { u0, v0, nu, nv, way, low, left } = t.grid, top = Float64Array.from(t.grid.top), thin = Float32Array.from(t.grid.thin), PAST = 6;
  for (let j = 1; j < nv - 1; j++) for (let i = 1; i < nu - 1; i++) {
    const k = j * nu + i; let d = 99; if (way[k] || left[k]) continue;
    for (let b = Math.max(0, j - PAST); b <= Math.min(nv - 1, j + PAST); b++) for (let a = Math.max(0, i - PAST); a <= Math.min(nu - 1, i + PAST); a++) if (low[b * nu + a]) d = Math.min(d, Math.hypot(a - i, b - j));
    if (d > PAST) continue;
    const f = ease(PAST - 2.5, PAST - 0.5, d); thin[k] = top[k] > -1e9 ? Math.min(thin[k], f) : f; if (!(top[k] > -1e9)) top[k] = 0;
  }
  const P = packer(), idx = [], fr = (c, s, a, b) => [c * a - s * b, s * a + c * b];
  const has = (i, j) => i >= 0 && j >= 0 && i < nu && j < nv && top[j * nu + i] > -1e9, trench = (i, j) => i >= 0 && j >= 0 && i < nu && j < nv && way[j * nu + i] === 1, gone = (i, j) => i >= 0 && j >= 0 && i < nu && j < nv && left[j * nu + i] === 1;
  // the spoil: a vertex at each corner of the cells that aren't trench, sinking into the ground at its ragged edge
  const at = new Int32Array((nu + 1) * (nv + 1)).fill(-1), W = nu + 1;
  const front = (u, v) => { for (const r of t.plan) if (r[4] === 'step' && u > r[0] - 0.05 && u < r[2] + 0.05 && v > r[3] - 0.05 && v < r[3] + 0.85) return true; return false; };
  const high = (u, v) => { return t.earth(u, v) - (front(u, v) ? BAGS : 0); };
  const corner = (i, j) => {
    const k = j * W + i; if (at[k] >= 0) return at[k];
    const u = u0 + i * CELL, v = v0 + j * CELL, d = t.near(u, v), ours = [[0, 0], [-1, 0], [0, -1], [-1, -1]].filter(([a, b]) => !gone(i + a, j + b)), edge = ours.some(([a, b]) => !has(i + a, j + b));   // (what's left to a mate is no edge)
    const y = high(u, v), e = 0.3, a = -(high(u + e, v) - high(u - e, v)) / (2 * e), b = -(high(u, v + e) - high(u, v - e)) / (2 * e), l = Math.hypot(a, 1, b), [nx, nz] = fr(t.c, t.s, a / l, b / l);
    return at[k] = P.push(t.X(u, v), y - (edge ? 0.06 : 0) + 0.015, t.Z(u, v), nx, 1 / l, nz, 0.75 + 0.25 * ease(0, 0.6, d), 0, ease(1.8, 5.2, d) * 2, Math.min(...ours.map(([a, b]) => (has(i + a, j + b) ? thin[(j + b) * nu + i + a] : 1))));   // (never frayed over ground let down: it'd show the hole)
  };
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) if (has(i, j) && !trench(i, j)) { const a = corner(i, j), b = corner(i + 1, j), c = corner(i + 1, j + 1), d = corner(i, j + 1); idx.push(a, d, c, a, c, b); }
  // clods lying on it: a squashed lump of six sides each
  let seed = Math.round(t.x * 7 + t.z * 3) >>> 0; const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  for (let n = 0; n < 420; n++) {
    const i = Math.floor(rnd() * nu), j = Math.floor(rnd() * nv), k = j * nu + i; if (!(top[k] > -1e9) || trench(i, j) || thin[k] > 0.5) continue;
    const u = u0 + (i + rnd()) * CELL, v = v0 + (j + rnd()) * CELL, d = t.near(u, v); if (d < 0.25 || front(u, v) || rnd() < ease(1.5, 6, d)) continue;
    const r = 0.05 + rnd() * rnd() * 0.17, y = high(u, v), turn = rnd() * 6.28, tall = r * (0.5 + rnd() * 0.5), tip = P.push(t.X(u, v), y + tall, t.Z(u, v), 0, 1, 0, 1, 0, 0.3, 0), at0 = P.n;
    for (let q = 0; q < 6; q++) { const a = turn + q * Math.PI / 3, w = r * (0.75 + rnd() * 0.5), x = Math.cos(a), z = Math.sin(a), h = y + tall * (0.35 + rnd() * 0.3); P.push(t.X(u, v) + x * w, h, t.Z(u, v) + z * w, x * 0.75, 0.66, z * 0.75, 0.9, 0, 0.3, 0); P.push(t.X(u, v) + x * w * 1.1, y - 0.08, t.Z(u, v) + z * w * 1.1, x, 0.1, z, 0.5, 0, 0.3, 0); }
    for (let q = 0; q < 6; q++) { const a = at0 + q * 2, b = at0 + (q + 1) % 6 * 2; idx.push(tip, b, a, a, b, a + 1, b, b + 1, a + 1); }
  }
  // the trench: each cell's floor, and an upright face wherever the next cell stands higher
  const quad = (p, n, open, what, under) => { const k = p.map(([u, y, v], q) => P.push(t.X(u, v), y, t.Z(u, v), ...n, open[q], what, under[q], 0)); idx.push(k[0], k[1], k[2], k[0], k[2], k[3]); };
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
    if (!trench(i, j)) continue;
    const a = u0 + i * CELL, b = v0 + j * CELL, A = a + CELL, B = b + CELL, m = top[j * nu + i], uc = a + CELL / 2, vc = b + CELL / 2, g = t.ground(uc, vc);
    const base = m - t.floor(uc, vc), y = (u, v) => t.floor(u, v) + base, dark = (u, v) => { let s = 0; for (const [p, q] of [[0.3, 0], [-0.3, 0], [0, 0.3], [0, -0.3]]) if (t.at(u + p, v + q) === null) s++; return 0.62 - s * 0.13; };
    const under = Math.max(0, g - m);
    quad([[a, y(a, b), b], [a, y(a, B), B], [A, y(A, B), B], [A, y(A, b), b]], [0, 1, 0], [dark(a, b), dark(a, B), dark(A, B), dark(A, b)], 2, [under, under, under, under]);
    for (const [di, dj, p, q, nu1, nv1] of [[1, 0, [A, b], [A, B], -1, 0], [-1, 0, [a, B], [a, b], 1, 0], [0, 1, [A, B], [a, B], 0, -1], [0, -1, [a, b], [A, b], 0, 1]]) {
      const out = !trench(i + di, j + dj); if (out && gone(i + di, j + dj)) continue;   // (on into a mate's; strips there, with sides of their own)
      const k = (j + dj) * nu + i + di, up = out ? null : top[k] - m; if (!out && up < 0.03) continue;
      const h1 = out ? high(...p) + 0.015 : y(...p) + up, h2 = out ? high(...q) + 0.015 : y(...q) + up, [nx, nz] = fr(t.c, t.s, nu1, nv1), y1 = y(...p) - 0.02, y2 = y(...q) - 0.02;
      quad([[p[0], y1, p[1]], [q[0], y2, q[1]], [q[0], h2, q[1]], [p[0], h1, p[1]]], [nx, 0, nz], [0.42, 0.42, 0.8, 0.8], 1, [under, under, Math.max(0, g - h2), Math.max(0, g - h1)]);
    }
  }
  for (const [a, b, A, B, floor] of t.grid.strips) {   // the earth's edge where a mate's way cuts through it at an angle: strips, their tops and sides
    const y = (u, v) => high(u, v) + 0.015, low = t.floor((a + A) / 2, (b + B) / 2) - 0.02, [ux, uz] = fr(t.c, t.s, 1, 0), [vx, vz] = fr(t.c, t.s, 0, 1), top = Math.max(0, t.ground(a, b) - low);
    if (floor) { quad([[a, low + 0.02, b], [a, low + 0.02, B], [A, low + 0.02, B], [A, low + 0.02, b]], [0, 1, 0], [0.55, 0.55, 0.55, 0.55], 2, [top, top, top, top]); continue; }
    quad([[a, y(a, b), b], [a, y(a, B), B], [A, y(A, B), B], [A, y(A, b), b]], [0, 1, 0], [0.8, 0.8, 0.8, 0.8], 0, [0, 0, 0, 0]);
    for (const [p, q, nx, nz] of [[[A, B], [A, b], ux, uz], [[a, b], [a, B], -ux, -uz], [[a, B], [A, B], vx, vz], [[A, b], [a, b], -vx, -vz]]) quad([[p[0], low, p[1]], [q[0], low, q[1]], [q[0], y(...q), q[1]], [p[0], y(...p), p[1]]], [nx, 0, nz], [0.42, 0.42, 0.8, 0.8], 1, [top, top, 0, 0]);
  }
  return { v: P.done(), idx: P.n > 65535 ? new Uint32Array(idx) : new Uint16Array(idx) };
}

// the shell holes: the mud thrown up in and round each, a hair over the ground, and the water standing in it, a disc the ground cuts
// off at its shore -> { v, idx }
const bowl = (h, q) => h.was + (q < 1 ? -h.deep * (1 - q * q) * (1 - q * q) : q < 1.4 ? h.deep * 0.8 * ((q - 1) / 0.4) * (1 - (q - 1) / 0.4) : 0);   // (as shared/trenches.js digs it, without its triangles)
export const DRY = { desert: true, alpineWinter: true };   // the biomes whose shell holes have no water in them: none there, or snow lies over it
// Out past the rim it comes down onto the ground it lies on (on a slope the bowl, level all round, had stood 12 cm over it to the last
// ring: a sheet with a torn edge)
export function pools(holes, ground, dry = false) {
  const P = packer(), idx = [];
  for (const h of holes) {
    const N = 32, rings = [0, 0.2, 0.4, 0.6, 0.78, 0.92, 1.04, 1.16, 1.28, 1.46, 1.7], a0 = P.n, e = 0.4, K = rings.length;
    const px = (q, s) => h.x + Math.cos(s / N * Math.PI * 2) * q * h.r, pz = (q, s) => h.z + Math.sin(s / N * Math.PI * 2) * q * h.r;
    const Y = rings.map((q) => Array.from({ length: N }, (_, s) => { const g = ground(px(q, s), pz(q, s)), out = ease(1, 1.28, q), low = 0.045 - 0.03 * out; return Math.max(g + low, Math.min(g + 0.12 - 0.1 * out, bowl(h, q) * (1 - out) + (g + low) * out)); })), up = Y.map((l) => l.map(() => 0));
    // where the ground between its corners stands over the face they'd make (along the rim, mostly), those corners go up by as much (hardly out past it: what shows through
    // there is the grass the earth runs out into)
    for (let k = 1; k < K; k++) for (let s = 0; s < N; s++) { const n = (s + 1) % N; for (const [f, g] of [[0, 0.5], [0.5, 0], [0.5, 0.5], [1, 0.5], [0.25, 0.25], [0.75, 0.75]]) {
      const q = rings[k - 1] + (rings[k] - rings[k - 1]) * f, y = (Y[k - 1][s] * (1 - g) + Y[k - 1][n] * g) * (1 - f) + (Y[k][s] * (1 - g) + Y[k][n] * g) * f, over = ground(px(q, s + g), pz(q, s + g)) + 0.015 - y;
      if (over > 0) for (const [a, b] of [[k - 1, s], [k - 1, n], [k, s], [k, n]]) up[a][b] = Math.max(up[a][b], Math.min(0.25 - 0.19 * ease(1, 1.28, rings[a]), over));
    } }
    up[0].fill(Math.max(...up[0]));   // (one point, the middle)
    rings.forEach((q, k) => { for (let s = 0; s < N; s++) {
      const x = px(q, s), z = pz(q, s), sx = ground(x - e, z) - ground(x + e, z), sz = ground(x, z - e) - ground(x, z + e), l = Math.hypot(sx, 2 * e, sz);
      P.push(x, Y[k][s] + up[k][s], z, sx / l, 2 * e / l, sz / l, 0.85 + 0.15 * Math.min(1, q), 0.42 * (1 - ease(0.5, 1.2, q)), 1.8 * ease(0.95, 1.6, q), ease(0.95, 1.68, q));
    } if (k) for (let s = 0; s < N; s++) { const n = (s + 1) % N, i0 = a0 + (k - 1) * N, i1 = a0 + k * N; idx.push(i0 + s, i0 + n, i1 + n, i0 + s, i1 + n, i1 + s); } });
    if (dry) continue;
    // the water: under the lowest place on its rim (on a hillside it had stood out over the low side), and out each way as far as the
    // earth comes up through it
    let lip = Infinity, low = Infinity; for (let s = 0; s < N; s++) { let top = -Infinity; for (let q = 0; q < 1.15; q += 0.1) { const g = ground(px(q, s), pz(q, s)); top = Math.max(top, g); low = Math.min(low, g); } lip = Math.min(lip, top); }
    const y = Math.min(h.y, lip - 0.08), shore = (s) => { for (let q = 0.1; q < 1.15; q += 0.05) if (ground(px(q, s), pz(q, s)) > y) return q + 0.03; return 0; };
    if (y < low + 0.1) continue;
    const m = P.push(h.x, y, h.z, 0, 1, 0, 1, 3, 0, 0);
    for (let s = 0; s < N; s++) { const q = shore(s); P.push(px(q, s), y, pz(q, s), 0, 1, 0, 1, 3, 0, 1); idx.push(m, m + 1 + (s + 1) % N, m + 1 + s); }
  }
  return { v: P.done(), idx: new Uint16Array(idx) };
}
export const mudOf = (dug, ground, CELL, deep, dry = false) => ({ lines: dug.list.map((t) => earthMesh(t, CELL, deep)), pools: pools(dug.holes, ground, dry) });
