// Thumbnails for the editor's shelves, drawn in the page from what the game itself draws: the props', vehicles' and
// boats' Blender meshes (models.bin, the game's own pack), a catalogue house's boxes, and for trees, bushes and the
// flag a few plain shapes. One small WebGL2 canvas, a three-quarter view from the south-east, daylight with the
// meshes' baked occlusion; each picture is drawn once and kept as an image URL.
import { loadMeshes } from '/fieldkit/assets/meshes.js';
import { KIND } from '/shared/map.js';
import { blocksOn } from '/shared/outcrops.js';
import { PROP_LOOK } from '/js/renderer.js';

const SIZE = 144;
const VS = `#version 300 es
layout(location = 0) in vec3 aPos; layout(location = 1) in vec3 aNor; layout(location = 2) in float aAo;
uniform mat4 uM, uVP; uniform mat3 uN;
out vec3 vN; out float vAo; out float vY;
void main() { vec4 w = uM * vec4(aPos, 1.0); vN = normalize(uN * aNor); vAo = aAo; vY = w.y; gl_Position = uVP * w; }`;
const FS = `#version 300 es
precision highp float;
in vec3 vN; in float vAo; in float vY; uniform vec3 uC; out vec4 o;
void main() {
  vec3 n = normalize(vN), sun = normalize(vec3(-0.45, 0.8, 0.4));
  float d = max(dot(n, sun), 0.0), sky = 0.5 + 0.5 * n.y;
  vec3 c = uC * (0.30 * sky + 0.85 * d) * mix(0.55, 1.0, vAo) + uC * 0.06 * max(-n.y, 0.0);
  o = vec4(pow(c, vec3(1.0 / 1.15)), 1.0);
}`;

let gl = null, prog = null, loc = null, meshes = null, meshesP = null;
const geo = new Map();   // name -> { vao, count, min, max }
const cache = new Map();

function context() {
  if (gl) return gl;
  const c = document.createElement('canvas');
  c.width = c.height = SIZE;
  gl = c.getContext('webgl2', { alpha: true, premultipliedAlpha: false, preserveDrawingBuffer: true, antialias: true });
  const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
  prog = gl.createProgram();
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(prog);
  loc = { M: gl.getUniformLocation(prog, 'uM'), VP: gl.getUniformLocation(prog, 'uVP'), N: gl.getUniformLocation(prog, 'uN'), C: gl.getUniformLocation(prog, 'uC') };
  return gl;
}
// a mesh into a vertex array: interleaved f32 [pos3 normal3 ao1] and u16 (or u32) indices, as the game's pack has them
function upload(name, verts, idx, min, max, floats = 7) {   // (floats a vertex: 9 where it has a place on a texture sheet)
  const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
  const vb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, verts, gl.STATIC_DRAW);
  for (const [i, n, o] of [[0, 3, 0], [1, 3, 12], [2, 1, 24]]) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, floats * 4, o); }
  const ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
  gl.bindVertexArray(null);
  const g = { vao, count: idx.length, type: idx instanceof Uint32Array ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT, min, max };
  geo.set(name, g);
  return g;
}
// plain shapes, unit sized round the origin: a box, a cylinder and a cone (y up), a sphere
function shape(name) {
  if (geo.has(name)) return geo.get(name);
  const V = [], I = [], vert = (p, n, ao = 1) => { V.push(...p, ...n, ao); return V.length / 7 - 1; };
  if (name === '#box') {
    for (const [n, u, v] of [[[1, 0, 0], [0, 1, 0], [0, 0, 1]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]], [[0, 1, 0], [0, 0, 1], [1, 0, 0]], [[0, -1, 0], [1, 0, 0], [0, 0, 1]], [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [0, 1, 0], [1, 0, 0]]]) {
      const c = (a, b) => [0, 1, 2].map((k) => n[k] * 0.5 + u[k] * a * 0.5 + v[k] * b * 0.5), s = V.length / 7;
      vert(c(-1, -1), n); vert(c(1, -1), n); vert(c(1, 1), n); vert(c(-1, 1), n);
      I.push(s, s + 1, s + 2, s, s + 2, s + 3);
    }
  } else if (name === '#cyl' || name === '#cone') {
    const N = 18, top = name === '#cone' ? 0 : 0.5;
    for (let i = 0; i <= N; i++) {
      const a = (i / N) * Math.PI * 2, x = Math.cos(a), z = Math.sin(a), ny = name === '#cone' ? 0.45 : 0;
      vert([x * 0.5, -0.5, z * 0.5], [x, ny, z], 0.75); vert([x * top, 0.5, z * top], [x, ny, z], 1);
      if (i) { const s = V.length / 7 - 4; I.push(s, s + 2, s + 1, s + 1, s + 2, s + 3); }
    }
    const b = vert([0, -0.5, 0], [0, -1, 0]);
    for (let i = 0; i < N; i++) { const a0 = (i / N) * Math.PI * 2, a1 = ((i + 1) / N) * Math.PI * 2; const p = vert([Math.cos(a0) * 0.5, -0.5, Math.sin(a0) * 0.5], [0, -1, 0]), q = vert([Math.cos(a1) * 0.5, -0.5, Math.sin(a1) * 0.5], [0, -1, 0]); I.push(b, q, p); }
    if (name === '#cyl') { const t = vert([0, 0.5, 0], [0, 1, 0]); for (let i = 0; i < N; i++) { const a0 = (i / N) * Math.PI * 2, a1 = ((i + 1) / N) * Math.PI * 2; const p = vert([Math.cos(a0) * 0.5, 0.5, Math.sin(a0) * 0.5], [0, 1, 0]), q = vert([Math.cos(a1) * 0.5, 0.5, Math.sin(a1) * 0.5], [0, 1, 0]); I.push(t, p, q); } }
  } else {   // '#ball'
    const R = 12, C = 18;
    for (let j = 0; j <= R; j++) for (let i = 0; i <= C; i++) {
      const th = (j / R) * Math.PI, ph = (i / C) * Math.PI * 2, n = [Math.sin(th) * Math.cos(ph), Math.cos(th), Math.sin(th) * Math.sin(ph)];
      vert(n.map((v) => v * 0.5), n, 0.7 + 0.3 * (n[1] * 0.5 + 0.5));
      if (i && j) { const s = V.length / 7 - 1; I.push(s - C - 2, s - 1, s - C - 1, s - C - 1, s - 1, s); }
    }
  }
  return upload(name, new Float32Array(V), new Uint16Array(I), [-0.5, -0.5, -0.5], [0.5, 0.5, 0.5]);
}
async function mesh(name) {
  if (name.startsWith('#')) return shape(name);
  if (geo.has(name)) return geo.get(name);
  meshesP ||= loadMeshes('/models/');
  meshes ||= await meshesP;
  const m = meshes[name];
  if (!m) return null;
  return upload(name, m.verts, m.idx, m.min, m.max, m.floats);
}

// a part: { m: mesh or #shape, t: [x, y, z], s: [x, y, z] (scale), yaw, pitch (radians), c: [r, g, b] }
function model(p) {
  const s = p.s ?? [1, 1, 1], cy = Math.cos(p.yaw ?? 0), sy = Math.sin(p.yaw ?? 0), cp = Math.cos(p.pitch ?? 0), sp = Math.sin(p.pitch ?? 0), t = p.t ?? [0, 0, 0];
  // R = Ry(yaw) * Rx(pitch), then scale: columns
  const R = [[cy, 0, -sy], [sy * sp, cp, cy * sp], [sy * cp, -sp, cy * cp]];
  return [R[0][0] * s[0], R[0][1] * s[0], R[0][2] * s[0], 0, R[1][0] * s[1], R[1][1] * s[1], R[1][2] * s[1], 0, R[2][0] * s[2], R[2][1] * s[2], R[2][2] * s[2], 0, t[0], t[1], t[2], 1];
}
const apply = (M, p) => [M[0] * p[0] + M[4] * p[1] + M[8] * p[2] + M[12], M[1] * p[0] + M[5] * p[1] + M[9] * p[2] + M[13], M[2] * p[0] + M[6] * p[1] + M[10] * p[2] + M[14]];
function normalMat(M) {   // inverse transpose of the upper 3x3
  const a = M[0], b = M[1], c = M[2], d = M[4], e = M[5], f = M[6], g = M[8], h = M[9], i = M[10];
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g, det = a * A + b * B + c * C || 1;
  return [A / det, B / det, C / det, -(b * i - c * h) / det, (a * i - c * g) / det, -(a * h - b * g) / det, (b * f - c * e) / det, -(a * f - c * d) / det, (a * e - b * d) / det];
}

// The picture of a list of parts, fitted to the frame. key: what it's kept under.
export async function thumb(key, parts, { yaw = 0.62, pitch = 0.5, pad = 1.08 } = {}) {
  if (cache.has(key)) return cache.get(key);
  const job = (async () => {
    context();
    const items = [];
    for (const p of parts) { const g = await mesh(p.m); if (g) items.push({ g, M: model(p), c: p.c ?? [0.6, 0.6, 0.6] }); }
    if (!items.length) return null;
    // the view: turned by yaw, tipped by pitch, orthographic, fitted to the corners of every part
    const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
    const V = (q) => { const x = cy * q[0] - sy * q[2], z = sy * q[0] + cy * q[2]; return [x, cp * q[1] - sp * z, sp * q[1] + cp * z]; };
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const { g, M } of items) for (let k = 0; k < 8; k++) {
      const q = V(apply(M, [k & 1 ? g.max[0] : g.min[0], k & 2 ? g.max[1] : g.min[1], k & 4 ? g.max[2] : g.min[2]]));
      x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); y0 = Math.min(y0, q[1]); y1 = Math.max(y1, q[1]); z0 = Math.min(z0, q[2]); z1 = Math.max(z1, q[2]);
    }
    const half = Math.max(x1 - x0, y1 - y0) / 2 * pad, mx = (x0 + x1) / 2, my = (y0 + y1) / 2, dz = Math.max(1e-3, z1 - z0);
    // clip = P * V: x' = (x - mx) / half, y' = (y - my) / half, depth from z
    const VP = new Float32Array(16), col = (q) => V(q);
    const ex = col([1, 0, 0]), ey = col([0, 1, 0]), ez = col([0, 0, 1]);
    for (let k = 0; k < 3; k++) { const e = [ex, ey, ez][k]; VP[k * 4] = e[0] / half; VP[k * 4 + 1] = e[1] / half; VP[k * 4 + 2] = -(e[2] - 0) * 2 / (dz + 2); }
    VP[12] = -mx / half; VP[13] = -my / half; VP[14] = ((z0 + z1) / 2) * 2 / (dz + 2); VP[15] = 1;
    gl.viewport(0, 0, SIZE, SIZE);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE);
    gl.useProgram(prog);
    gl.uniformMatrix4fv(loc.VP, false, VP);
    for (const { g, M, c } of items) {
      gl.uniformMatrix4fv(loc.M, false, new Float32Array(M));
      gl.uniformMatrix3fv(loc.N, false, new Float32Array(normalMat(M)));
      gl.uniform3fv(loc.C, c);
      gl.bindVertexArray(g.vao);
      gl.drawElements(gl.TRIANGLES, g.count, g.type, 0);
    }
    gl.bindVertexArray(null);
    return gl.canvas.toDataURL('image/png');
  })();
  cache.set(key, job);
  return job;
}

// ---------------- what each thing looks like ----------------
const OLIVE = [0.36, 0.40, 0.25], OLIVE_B = [0.52, 0.45, 0.30], DARK = [0.16, 0.17, 0.15], RUBBER = [0.12, 0.12, 0.12], GLASS = [0.25, 0.33, 0.38], STEEL = [0.42, 0.43, 0.42];
const P = (m, c, t, s, yaw, pitch) => ({ m, c, t, s, yaw, pitch });
// the vehicles from the meshes the game draws (models.js), in their side's paint: the pictures don't read the sheets
export function vehicleParts(type, team) {
  const b = team === 1, paint = b ? OLIVE_B : OLIVE, k = b ? 'b' : '';
  const wheels = (m, n, x, y, z0, dz) => [-1, 1].flatMap((sx) => Array.from({ length: n }, (_, i) => P(m, DARK, [sx * x, y, z0 + i * dz], undefined, sx > 0 ? 0 : Math.PI)));   // (a wheel's outer face is +X)
  const tracks = (x, len) => [-1, 1].map((sx) => P('#box', RUBBER, [sx * x, 0.5, 0], [0.5, 0.85, len]));
  const tank = () => [P(`mbt${k}_hull`, paint), ...(b ? wheels('mbtb_wheel', 6, 1.45, 0.42, -2.35, 0.92) : wheels('mbt_wheel', 7, 1.45, 0.38, -2.45, 0.82)), ...tracks(1.45, 6.3)];
  if (type === 0) return [...tank(), P(`mbt${k}_turret`, paint, [0, 1.48, -0.1]), P(`mbt${k}_gun`, paint, [0, 1.88, -1.7]), P(`mbt${k}_barrel`, STEEL, [0, 1.88, -1.7])];
  if (type === 1) return [P(`jp${k}_body`, paint), P(`jp${k}_glass`, GLASS), P(`jp${k}_gun`, DARK, [0, 2.3, 0.25]), ...[-1.38, 1.35].flatMap((z) => wheels('jp_wheel', 1, 0.98, 0.43, z, 0))];
  if (type === 2) return [P(`ah${k}_body`, paint), P(`ah${k}_glass`, GLASS), P(`ah${k}_gun`, DARK, [0, 0.8, -3.2])];
  if (type === 5) return [P(`ifv${k}_hull`, paint), P(`ifv${k}_turret`, paint, [0, 1.75, -0.7]), P(`ifv${k}_gun`, STEEL, [0, 2.1, -1.5]), P(`ifv${k}_barrel`, STEEL, [0, 2.1, -1.5]), ...wheels(`ifv${k}_wheel`, 6, 1.35, 0.36, -2.1, 0.84), ...tracks(1.35, 5.8)];
  if (type === 6) return [...tank(), P(`flak${k}_turret`, paint, [0, 1.48, -0.1]), P(`flak${k}_gun`, STEEL, [0, 2.08, -0.4]), P(`flak${k}_radar`, DARK, [0, 2.83, 0.9])];
  if (type === 7) return [P(`hc${k}_body`, paint), P(`hc${k}_glass`, GLASS), P('hc_hub', DARK, [0, 3.75, -4.9]), P('hc_hub', DARK, [0, 4.85, 5.2])];   // (the HC-40: models.js HC)
  if (type === 8) return [P('gn_nest', [0.55, 0.49, 0.36]), P(`jp${k}_gun`, DARK, [0, 1.0, 0])];
  if (type === 9) return [P('gn_stand', DARK), P('gn_tow', paint, [0, 1.05, 0])];
  return [P('pb_body', paint), P('pb_glass', GLASS), P('pb_gun', DARK, [0, 1.9, -2.95]), ...[-0.48, 0.48].map((x) => P('pb_motor', DARK, [x, 0.55, 4.0]))];
}
const PROP = {
  barrel: [P('barrel', [0.30, 0.38, 0.52]), P('barrel', [0.62, 0.17, 0.10], [0.75, 0, 0.35]), P('barrel', [0.33, 0.40, 0.24], [-0.1, 0, 0.8])], car_wreck: [P('car_wreck', [0.45, 0.30, 0.20])], hedgehog: [P('hedgehog', [0.30, 0.29, 0.26])],
  container: [P('container', [0.24, 0.42, 0.52])], hay: [P('hay', [0.78, 0.66, 0.38])], rock_a: [P('rock_a', [0.55, 0.54, 0.50])],
  rock_b: [P('rock_b', [0.52, 0.51, 0.47])], rock_c: [P('rock_c', [0.55, 0.54, 0.50])], log: [P('log', [0.42, 0.31, 0.20])],
  stump: [P('stump', [0.45, 0.33, 0.22])], fern: [P('fern', [0.30, 0.48, 0.22])],
  well: [P('well', [0.60, 0.57, 0.52]), P('well_wood', [0.42, 0.30, 0.19]), P('well_water', [0.2, 0.3, 0.35])],
};
const TRUNK = [0.36, 0.26, 0.18], PINE = [0.18, 0.34, 0.20], LEAF = [0.30, 0.48, 0.22];
const TREE = {
  0: [P('#cyl', TRUNK, [0, 1.5, 0], [0.5, 3, 0.5]), P('#cone', PINE, [0, 3.5, 0], [4.2, 4, 4.2]), P('#cone', PINE, [0, 5.6, 0], [3.2, 3.4, 3.2]), P('#cone', PINE, [0, 7.5, 0], [2.0, 2.8, 2.0])],
  1: [P('#cyl', TRUNK, [0, 1.8, 0], [0.6, 3.6, 0.6]), P('#ball', LEAF, [0, 5.2, 0], [5, 4.4, 5]), P('#ball', LEAF, [1.4, 4.4, 0.6], [3.2, 3, 3.2]), P('#ball', LEAF, [-1.2, 4.6, -0.8], [3, 2.8, 3])],
  2: [P('#cyl', [0.88, 0.86, 0.80], [0, 2.6, 0], [0.4, 5.2, 0.4]), P('#ball', [0.48, 0.62, 0.28], [0, 6.2, 0], [3, 4.4, 3]), P('#ball', [0.48, 0.62, 0.28], [0.6, 5, 0.3], [2, 2.6, 2])],
  4: [P('#cyl', [0.50, 0.40, 0.28], [0.4, 3, 0], [0.45, 6.2, 0.45], 0, 0, ), ...[0, 1, 2, 3, 4, 5].map((k) => P('#ball', [0.32, 0.50, 0.22], [0.8 + Math.cos(k) * 1.6, 6.1, Math.sin(k) * 1.6], [3.4, 0.5, 1.1], -k, 0.35))],
  5: [P('#cyl', [0.42, 0.32, 0.22], [0, 1.6, 0], [0.45, 3.2, 0.45]), P('#ball', [0.44, 0.52, 0.26], [0, 3.8, 0], [6.4, 1.4, 6.4])],
};
const IRON = [0.22, 0.24, 0.23], GLOW = [1, 0.93, 0.72];
const PIECE = {   // (pieces.js: the lamps have no mesh, the game draws them from boxes)
  street: [P('#box', [0.5, 0.49, 0.45], [0, 0.35, 0], [0.3, 0.7, 0.3]), P('#box', IRON, [0, 2.7, 0], [0.16, 5.4, 0.16]), P('#box', IRON, [0, 5.35, 0.75], [0.12, 0.12, 1.5]), P('#box', IRON, [0, 5.4, 1.5], [0.36, 0.16, 0.6]), P('#box', GLOW, [0, 5.28, 1.5], [0.3, 0.1, 0.5])],
  ammo: [P('#box', [0.30, 0.34, 0.22], [0, 0.28, 0], [1, 0.55, 0.6]), P('#box', [0.75, 0.62, 0.15], [0, 0.26, 0], [0.2, 0.08, 0.61]), P('#box', [0.16, 0.17, 0.12], [0, 0.43, 0], [1.02, 0.03, 0.62]), P('#box', [0.32, 0.36, 0.24], [0.15, 0.68, 0.02], [0.45, 0.26, 0.3])],
  jetty: [0, 1, 2, 3].flatMap((k) => [P('#box', k % 2 ? [0.44, 0.34, 0.23] : [0.39, 0.30, 0.20], [0, 0.66, 3 - k * 2], [2.2, 0.18, 1.94]), ...[-0.95, 0.95].map((x) => P('#box', [0.30, 0.22, 0.15], [x, 0.1, 3 - k * 2], [0.26, 1.2, 0.26]))]).concat([-0.9, 0.9].map((x) => P('#box', [0.30, 0.22, 0.15], [x, 0.98, -3.5], [0.24, 0.45, 0.24])), P('#box', [0.20, 0.36, 0.44], [0, -0.4, 0], [5, 0.1, 9])),
  link: [P('#box', [0.42, 0.31, 0.2], [0, 0, 0], [9, 0.5, 4]), P('#box', [0.17, 0.12, 0.08], [0, 0.26, 0], [8.6, 0.06, 1.5]), P('#box', [0.5, 0.4, 0.27], [0, 0.34, -0.85], [8.6, 0.4, 0.14]), P('#box', [0.45, 0.36, 0.24], [0, 0.34, 0.85], [8.6, 0.4, 0.14]), ...[-3.6, -2.4, -1.2, 0, 1.2, 2.4, 3.6].map((x) => P('#box', [0.55, 0.45, 0.31], [x, 0.31, 0], [0.8, 0.05, 1]))],
  trench: [P('#box', [0.42, 0.31, 0.2], [0, 0, 0], [9, 0.5, 6]), P('#box', [0.17, 0.12, 0.08], [0, 0.26, -0.2], [7.4, 0.06, 1.7]), P('#box', [0.5, 0.4, 0.27], [0, 0.34, -1.1], [7.4, 0.5, 0.14]), P('#box', [0.45, 0.36, 0.24], [0, 0.32, 0.7], [7.4, 0.34, 0.14]), ...[-3, -1.8, -0.6, 0.6, 1.8, 3].map((x) => P('#box', [0.62, 0.53, 0.38], [x, 0.5, -1.5], [1.1, 0.36, 0.6])), ...[-3, -1.5, 0, 1.5, 3].map((x) => P('#box', [0.55, 0.44, 0.3], [x, 0.32, -0.1], [1.1, 0.06, 0.9]))],
  hole: [P('#cyl', [0.42, 0.31, 0.2], [0, 0.1, 0], [6, 0.4, 6]), P('#cyl', [0.27, 0.2, 0.13], [0, 0.18, 0], [4.6, 0.3, 4.6]), P('#cyl', [0.36, 0.42, 0.45], [0, 0.32, 0], [3.4, 0.06, 3.4])],
  wall: [-2.4, -0.8, 0.8, 2.4].map((x, i) => P('#box', [0.56 - i % 2 * 0.06, 0.53 - i % 2 * 0.06, 0.47 - i % 2 * 0.05], [x, 0.5, 0], [1.56, 1 + 0.07 * (i % 3), 0.44])),
  ...Object.fromEntries(['tor', 'ledge', 'knoll'].map((size) => [size, blocksOn({ x: 0, z: 0, c: 1, s: 0, size, seed: 8 }, () => 0).map((b, i) => P('#box', [0.6, 0.57, 0.5].map((v) => v * (0.86 + i % 4 * 0.05)), [b.x, (Math.max(0, b.y0) + b.y1) / 2, b.z], [b.hx * 2, b.y1 - Math.max(0, b.y0), b.hz * 2], -Math.atan2(b.s, b.c)))])),
  post: [P('#box', IRON, [0, 2.1, 0], [0.16, 4.2, 0.16]), P('#box', IRON, [0, 4.15, 0.35], [0.12, 0.12, 0.8]), P('#box', GLOW, [0, 4.0, 0.7], [0.34, 0.2, 0.34])],
};
export const pieceParts = (key) => PIECE[key] ?? paintParts(key === 'pole' ? 'tpole' : key);
export function paintParts(key) {
  if (key.startsWith('barrel:')) return [P('barrel', [[0.33, 0.40, 0.24], [0.62, 0.17, 0.10], [0.24, 0.36, 0.52], [0.48, 0.45, 0.39]][Number(key.slice(7))])];
  if (key === 'bush') return [P('#ball', LEAF, [0, 0.6, 0], [2, 1.4, 2]), P('#ball', LEAF, [0.9, 0.5, 0.4], [1.4, 1.1, 1.4]), P('#ball', [0.26, 0.42, 0.2], [-0.7, 0.45, -0.3], [1.3, 1, 1.3])];
  if (key.startsWith('tree:')) return TREE[Number(key.slice(5))] ?? TREE[1];
  return PROP[key] ?? lookParts(key) ?? [P('#box', [0.5, 0.5, 0.5])];
}
// any other prop as the game colours it (PROP_LOOK in renderer.js: its mesh in its first colour, and the meshes drawn with it)
function lookParts(key) {
  const L = PROP_LOOK[key];
  if (!L) return null;
  const lift = (c) => c.map((v) => Math.min(1, v * 1.15));   // (no sky, sun or wear here: a touch lighter reads as the game's)
  return [P(key, lift(L.cols[0])), ...(L.with ?? []).map(([n, c]) => P(n, n.endsWith('_water') ? [0.2, 0.3, 0.35] : lift(c)))];
}
export function flagParts() {
  return [P('#box', [0.55, 0.53, 0.48], [0, 0.2, 0], [3, 0.4, 3]), P('#cyl', [0.75, 0.75, 0.72], [0, 4.4, 0], [0.16, 8, 0.16]), P('#box', [0.95, 0.76, 0.31], [0, 7.4, 1.0], [0.06, 1.2, 2.0])];
}
// a catalogue house from its boxes (the server's catalogue sends them: [x0, y0, z0, x1, y1, z1, kind])
const WALL = [0.84, 0.80, 0.72], ROOF = [0.62, 0.30, 0.22];
export function houseParts(boxes, barn) {
  const tint = (k) => (k === KIND.ROOF ? (barn ? [0.40, 0.38, 0.36] : ROOF) : k === KIND.GLASS ? GLASS : k === KIND.DOOR ? [0.36, 0.25, 0.16] : barn ? [0.58, 0.24, 0.18] : WALL);
  return boxes.map(([x0, y0, z0, x1, y1, z1, k]) => P('#box', tint(k), [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2], [x1 - x0, y1 - y0, z1 - z0]));
}
