// The draw-call test (/drawtest.html, opened on a phone; docs/client-perf-plan.md, Phase 2's gate): what drawing the
// moving objects from shared buffers would save on this device, before anyone builds it. The page draws one recorded
// frame of the game's moving objects over and over, five ways that give the same picture:
//   now     as the renderer does: per list a buffer of its own, uploaded and bound, two uniforms and a draw
//   shared  every mesh in one vertex and one index buffer, every instance in one float texture, a uniform a draw
//   turns   the same with four textures used in turn, so none is written while the GPU may still read it
//   onebuf  today's draws, but every list's instances in one buffer: one upload in place of 147
//   blocks  the shared meshes, the instances in uniform blocks: one upload, and a draw binds its own stretch of it
// and an empty frame. WebGL's calls run in a process of the browser's own, which a page can't time, so each way is
// timed whole, to a readback: one frame at a time (the page's work, WebGL's and the GPU's one after another, as an
// iPhone's game frames were traced), then four in a row waited for once (they overlap, as when the GPU is behind). A way
// must win at both: on an iPhone 12 mini `shared` saved 1.39 ms alone and lost 0.5 in a row. The ways take turns in short
// blocks and are compared within a round, so a phone warming up slows them alike. `judge` says what it comes to.
// Results go to the server as telemetry (kind 'draws'); `npm run telemetry` prints them.
import { cpuProbe, deviceFacts, telemetryWanted } from './telemetry.js';

// One frame in a 32-bot battle on the Coast at a phone's settings (2026-12-22): each list's vertices, indices and
// instances (147 lists, 2,887 instances drawn), then the lists in the order they were drawn (245 draws, 263k triangles)
const LISTS = `
  24,36,569 78,360,64 150,756,5 110,540,2 22,36,3 2128,3117,2 1767,2613,2 48,264,2 1181,1767,1 880,1272,1 338,480,1 276,372,1 89,177,102 836,1272,14
  22,72,44 109,375,55 1026,1590,5 2496,3660,5 218,324,5 614,798,13 70,114,5 48,108,5 567,843,6 1947,2817,6 170,252,6 80,216,6 690,990,8 2105,3141,3
  1563,2196,3 80,216,3 865,1524,2 705,987,2 184,252,2 314,450,2 1225,2040,1 1017,1461,1 194,408,1 460,684,1 172,252,1 142,204,1 24,36,4 155,231,4
  164,252,4 120,324,4 504,720,4 218,324,8 305,393,66 168,288,5 48,72,3 100,180,6 236,330,36 78,108,4 192,288,4 528,744,4 212,318,4 520,714,2
  264,396,2 24,36,2 582,822,2 194,288,2 24,36,2 212,318,2 436,540,2 96,264,2 568,720,3 144,210,3 39,96,6 175,450,8 897,1374,1 1482,2124,1 722,1020,1
  648,972,1 204,300,1 677,990,1 574,840,1 405,549,1 180,276,1 950,1368,6 321,459,6 549,807,6 274,384,1 390,546,1 1054,1515,1 1198,1740,1 262,384,1
  424,630,1 282,426,1 393,636,1 839,1167,1 746,912,1 262,426,1 1630,2706,1 1227,1761,1 291,702,1 343,507,2 46,108,6 70,102,1 323,483,1 24,36,47
  150,756,3 2128,3117,1 1767,2613,1 48,264,1 1181,1767,1 880,1272,1 338,480,1 276,372,1 89,177,16 836,1272,2 614,798,4 1037,1890,1 984,1632,1
  538,786,1 48,108,4 222,324,1 305,393,16 148,216,1 140,210,1 568,720,1 1249,2427,1 1462,2106,1 349,720,1 274,384,1 390,546,1 343,507,2 46,108,6
  70,102,1 323,483,1 24,36,281 78,360,46 135,672,1 162,420,1 1680,4224,2 174,426,2 590,1332,1 62,156,1 116,234,1 668,1092,1 150,756,1 88,150,1
  9190,15501,1 653,1410,1 4283,7431,1 325,615,1 2420,3516,1 2692,5196,1 1766,3336,1`;
const DRAWS = `
  0 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 20 21 22 23 24 25 26 27 28 29 30 31 32 33 34 35 36 37 38 39 40 41 42 43 44 45 46 47 48 49 50 51
  52 53 54 55 56 57 58 59 60 61 62 63 64 65 66 67 68 69 70 71 72 73 74 75 76 77 78 79 80 81 82 83 84 85 86 87 88 89 90 91 92 93 94 95 96 97 98 99 100
  101 102 103 104 105 106 107 108 109 110 111 112 113 114 115 116 117 118 119 120 121 122 123 124 125 126 127 0 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15
  16 17 18 19 20 21 22 23 24 25 26 27 28 29 30 31 32 33 34 35 36 37 38 39 40 41 42 43 44 45 46 47 48 49 50 51 52 53 54 55 56 57 58 59 60 61 62 63 64
  65 66 67 68 69 70 71 72 73 74 75 76 77 78 79 80 81 82 83 84 85 86 87 88 89 90 91 92 93 94 95 96 97 128 129 130 131 132 133 134 135 136 137 138 139
  140 141 142 143 144 145 146`;
const TURNS = 4, BLOCK_N = 200;   // (as many textures as frames in a row; instances a uniform block holds: 16 KB, what WebGL promises)

export const GATE = { save: 1, slowProbe: 4 };   // ms a frame it must save to be worth building; a cpuProbe over this: scripts run unusually slowly here
export const median = (a) => { const s = [...a].sort((x, y) => x - y), h = s.length >> 1; return s.length ? (s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2) : NaN; };
// the middle of a set of differences and half the range its middle half covers
export function paired(a, b) {
  const d = a.map((v, i) => v - b[i]).sort((x, y) => x - y), at = (p) => d[Math.min(d.length - 1, Math.max(0, Math.round(p * (d.length - 1))))];
  return { by: median(d), spread: (at(0.75) - at(0.25)) / 2 };
}
// rounds: { now: [{ one, page, row }], shared, ..., empty }, a round each (ms a frame: one at a time, the page's own
// part of that, four in a row). `probe`: cpuProbe's ms. A page over plain http from a computer nearby had an iPhone's
// scripts run ~14x slower than the same page from the real server: there the page's own part says nothing about play,
// so the verdict leaves it out.
export function judge(rounds, probe) {
  const slow = probe > GATE.slowProbe, col = (k, f) => rounds[k].map(f), out = { slow, ways: {} };
  for (const k of Object.keys(rounds)) out.ways[k] = { one: median(col(k, (r) => r.one)), page: median(col(k, (r) => r.page)), row: median(col(k, (r) => r.row)) };
  // each way's two savings, and the less of them: the best way is the one whose worse case is best
  let best = null;
  for (const k of Object.keys(rounds)) {
    if (k === 'now' || k === 'empty') continue;
    const f = slow ? (r) => r.one - r.page : (r) => r.one, w = out.ways[k];
    w.saves = paired(col('now', f), col(k, f)); w.savesRow = paired(col('now', (r) => r.row), col(k, (r) => r.row));
    if (!best || Math.min(w.saves.by, w.savesRow.by) > Math.min(out.ways[best].saves.by, out.ways[best].savesRow.by)) best = k;
  }
  const { saves: a, savesRow: b } = out.ways[best];
  out.best = best;
  // yes: at least the gate alone, and no slower in a row; mixed: the one without the other
  out.verdict = a.by + a.spread < GATE.save ? 'no' : a.by - a.spread < GATE.save ? 'close' : b.by + b.spread < 0 ? 'mixed' : 'yes';
  return out;
}

const V_HEAD = `precision highp float;
layout(location=0) in vec3 aP; layout(location=1) in vec3 aN;
out vec4 vC;
void put(vec4 a, vec4 b, vec4 e, vec4 d, vec4 col, vec3 o, vec3 s) {
  vec3 p = aP * s + o, sc = vec3(length(a.xyz), length(b.xyz), length(e.xyz)); mat3 M = mat3(a.xyz, b.xyz, e.xyz);
  vec3 n = normalize(M * (aN / max(sc * sc, vec3(1e-8))));
  gl_Position = vec4(M * p + d.xyz, 1.0); vC = vec4(col.rgb * (0.55 + 0.45 * n.y), 1.0);
}`;
const V_NOW = `#version 300 es
${V_HEAD}
layout(location=2) in vec4 iA; layout(location=3) in vec4 iB; layout(location=4) in vec4 iE; layout(location=5) in vec4 iD; layout(location=6) in vec4 iC;
uniform vec3 uO; uniform vec3 uS;
void main() { put(iA, iB, iE, iD, iC, uO, uS); }`;
const TEX_W = 1280, TEXELS = 5;   // (256 instances a row)
const V_SHARED = `#version 300 es
${V_HEAD}
precision highp sampler2D;
uniform sampler2D uInst; uniform sampler2D uDraw; uniform int uAt;
vec4 at(int k) { return texelFetch(uInst, ivec2(k % ${TEX_W}, k / ${TEX_W}), 0); }
void main() {
  vec4 o = texelFetch(uDraw, ivec2(0, uAt), 0), s = texelFetch(uDraw, ivec2(1, uAt), 0);
  int k = (int(o.w) + gl_InstanceID) * ${TEXELS};
  put(at(k), at(k + 1), at(k + 2), at(k + 3), at(k + 4), o.xyz, s.xyz);
}`;
const V_BLOCK = `#version 300 es
${V_HEAD}
layout(std140) uniform List { vec4 uO; vec4 uS; vec4 uI[${BLOCK_N * TEXELS}]; };
void main() { int k = gl_InstanceID * ${TEXELS}; put(uI[k], uI[k + 1], uI[k + 2], uI[k + 3], uI[k + 4], uO.xyz, uS.xyz); }`;
const FS = `#version 300 es
precision mediump float; in vec4 vC; out vec4 o; void main() { o = vC; }`;

// the recorded frame as data, for whichever API draws it: { lists, draws, meshes, first (a list's first instance), total, insts }
export function recorded() {
  const lists = LISTS.trim().split(/\s+/).map((l) => l.split(',').map(Number)), draws = DRAWS.trim().split(/\s+/).map(Number);
  // the meshes: a ribbon wound round a ball, 12 bytes a vertex as the game's (int16 position, int8 normal and occlusion)
  const meshes = lists.map(([nv, ni], l) => {
    const data = new ArrayBuffer(nv * 12), P = new Int16Array(data), N = new Int8Array(data), idx = new Uint16Array(ni), tris = ni / 3;
    for (let i = 0; i < nv; i++) {
      const y = 1 - 2 * (i + 0.5) / nv, r = Math.sqrt(1 - y * y), a = i * 0.9 + l, n = [r * Math.cos(a), y, r * Math.sin(a)];
      for (let k = 0; k < 3; k++) { P[i * 6 + k] = n[k] * 32767; N[i * 12 + 8 + k] = n[k] * 127; }
      N[i * 12 + 11] = 127;
    }
    for (let t = 0; t < tris; t++) { const b = Math.floor(t * Math.max(0, nv - 3) / tris); idx[t * 3] = b; idx[t * 3 + 1] = b + 1; idx[t * 3 + 2] = Math.min(nv - 1, b + 2); }
    return { nv, ni, data: new Uint8Array(data), idx, o: new Float32Array([0, 0.001 * (l % 7), 0]), s: new Float32Array([1, 0.6 + 0.1 * (l % 9), 1]) };
  });
  // the instances: each list's own array, as the game's writers fill them
  const first = []; let total = 0;
  const insts = lists.map(([, , n], l) => {
    const a = new Float32Array(n * 20); first.push(total);
    for (let i = 0; i < n; i++) {
      const g = total + i, t = g * 2.399963, r = Math.sqrt((g + 0.5) / 1700) * 0.95, c = Math.cos(t * 3) * 0.022, s = Math.sin(t * 3) * 0.022;
      a.set([c, 0, s, 0, 0, 0.04, 0, 0, -s, 0, c, 0, r * Math.cos(t), r * Math.sin(t), (g % 97) / 97 * 0.8 - 0.4, 0, 0.35 + 0.6 * ((l * 7) % 10) / 10, 0.45 + 0.05 * (l % 9), 0.4 + 0.05 * (i % 9), 1], i * 20);
    }
    total += n; return a;
  });
  return { lists, draws, meshes, first, total, insts };
}

// the scene and its ways of being drawn: { ways: { name: draw }, gl, clear, wait, diff }
export function build(canvas) {
  const { lists, draws, meshes, first, total, insts } = recorded();
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, powerPreference: 'high-performance' });
  if (!gl) throw new Error('no WebGL 2 here');
  const W = 512, H = 256;
  const program = (vs) => {
    const p = gl.createProgram();
    for (const [t, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, FS]]) { const s = gl.createShader(t); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(p, s); }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('shader: ' + (gl.getProgramInfoLog(p) || gl.getAttachedShaders(p).map((s) => gl.getShaderInfoLog(s)).join(' ')));
    return p;
  };
  const buffer = (target, data, use) => { const b = gl.createBuffer(); gl.bindBuffer(target, b); gl.bufferData(target, data, use); return b; };
  // a target of its own, colour and depth, as the game's scene has
  const rb = (fmt, at) => { const r = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, r); gl.renderbufferStorage(gl.RENDERBUFFER, fmt, W, H); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, at, gl.RENDERBUFFER, r); };
  gl.bindFramebuffer(gl.FRAMEBUFFER, gl.createFramebuffer()); rb(gl.RGBA8, gl.COLOR_ATTACHMENT0); rb(gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT);
  gl.viewport(0, 0, W, H); gl.enable(gl.DEPTH_TEST); gl.clearColor(0.04, 0.06, 0.05, 1);

  const layout = () => { gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.SHORT, true, 12, 0); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.BYTE, true, 12, 8); };

  // now
  const pn = program(V_NOW), uO = gl.getUniformLocation(pn, 'uO'), uS = gl.getUniformLocation(pn, 'uS');
  const own = meshes.map((m, l) => {
    const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
    buffer(gl.ARRAY_BUFFER, m.data, gl.STATIC_DRAW); layout();
    const ib = buffer(gl.ARRAY_BUFFER, insts[l].byteLength, gl.DYNAMIC_DRAW);
    for (let k = 0; k < 5; k++) { gl.enableVertexAttribArray(2 + k); gl.vertexAttribPointer(2 + k, 4, gl.FLOAT, false, 80, k * 16); gl.vertexAttribDivisor(2 + k, 1); }
    buffer(gl.ELEMENT_ARRAY_BUFFER, m.idx, gl.STATIC_DRAW);
    return { vao, ib };
  });
  gl.bindVertexArray(null);
  const now = () => {
    for (let l = 0; l < own.length; l++) { gl.bindBuffer(gl.ARRAY_BUFFER, own[l].ib); gl.bufferSubData(gl.ARRAY_BUFFER, 0, insts[l], 0, insts[l].length); }
    gl.useProgram(pn);
    for (const l of draws) {
      const m = meshes[l];
      gl.uniform3fv(uO, m.o); gl.uniform3fv(uS, m.s); gl.bindVertexArray(own[l].vao);
      gl.drawElementsInstanced(gl.TRIANGLES, m.ni, gl.UNSIGNED_SHORT, 0, lists[l][2]);
    }
    gl.bindVertexArray(null);
  };

  // one buffer: a VAO a list as now, each reading its own stretch of one instance buffer
  const packed0 = new Float32Array(total * 20), bigIb = buffer(gl.ARRAY_BUFFER, packed0.byteLength, gl.DYNAMIC_DRAW);
  const pack = (to) => { for (let l = 0; l < insts.length; l++) to.set(insts[l], first[l] * 20); };
  const part = meshes.map((m, l) => {
    const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
    buffer(gl.ARRAY_BUFFER, m.data, gl.STATIC_DRAW); layout();
    gl.bindBuffer(gl.ARRAY_BUFFER, bigIb);
    for (let k = 0; k < 5; k++) { gl.enableVertexAttribArray(2 + k); gl.vertexAttribPointer(2 + k, 4, gl.FLOAT, false, 80, first[l] * 80 + k * 16); gl.vertexAttribDivisor(2 + k, 1); }
    buffer(gl.ELEMENT_ARRAY_BUFFER, m.idx, gl.STATIC_DRAW);
    return vao;
  });
  gl.bindVertexArray(null);
  const onebuf = () => {
    pack(packed0); gl.bindBuffer(gl.ARRAY_BUFFER, bigIb); gl.bufferSubData(gl.ARRAY_BUFFER, 0, packed0);
    gl.useProgram(pn);
    for (const l of draws) {
      const m = meshes[l];
      gl.uniform3fv(uO, m.o); gl.uniform3fv(uS, m.s); gl.bindVertexArray(part[l]);
      gl.drawElementsInstanced(gl.TRIANGLES, m.ni, gl.UNSIGNED_SHORT, 0, lists[l][2]);
    }
    gl.bindVertexArray(null);
  };

  // shared
  const vs = new Uint8Array(meshes.reduce((a, m) => a + m.data.length, 0)), is = new Uint32Array(meshes.reduce((a, m) => a + m.ni, 0)), off = [];
  let v = 0, i = 0;
  for (const m of meshes) { vs.set(m.data, v * 12); off.push(i * 4); for (let k = 0; k < m.ni; k++) is[i + k] = m.idx[k] + v; v += m.nv; i += m.ni; }
  const all = gl.createVertexArray(); gl.bindVertexArray(all); buffer(gl.ARRAY_BUFFER, vs, gl.STATIC_DRAW); layout(); buffer(gl.ELEMENT_ARRAY_BUFFER, is, gl.STATIC_DRAW); gl.bindVertexArray(null);
  const texture = (unit, w, h) => {
    const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, w, h);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST);
    return t;
  };
  const rows = Math.ceil(total * TEXELS / TEX_W), packed = new Float32Array(rows * TEX_W * 4), per = new Float32Array(draws.length * 8);
  const sets = Array.from({ length: TURNS }, () => [texture(0, TEX_W, rows), texture(1, 2, draws.length)]);
  const send = ([tInst, tDraw]) => {   // everything the frame needs in two uploads, the lists copied together first
    pack(packed);
    for (let d = 0; d < draws.length; d++) { const l = draws[d], m = meshes[l], a = d * 8; per[a] = m.o[0]; per[a + 1] = m.o[1]; per[a + 2] = m.o[2]; per[a + 3] = first[l]; per[a + 4] = m.s[0]; per[a + 5] = m.s[1]; per[a + 6] = m.s[2]; }
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, tDraw); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 2, draws.length, gl.RGBA, gl.FLOAT, per);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tInst); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, TEX_W, rows, gl.RGBA, gl.FLOAT, packed);
  };
  const at = (p) => { gl.useProgram(p); gl.uniform1i(gl.getUniformLocation(p, 'uInst'), 0); gl.uniform1i(gl.getUniformLocation(p, 'uDraw'), 1); return gl.getUniformLocation(p, 'uAt'); };
  const ps = program(V_SHARED), atS = at(ps);
  const fromTexture = (set) => {
    send(set); gl.useProgram(ps); gl.bindVertexArray(all);
    for (let d = 0; d < draws.length; d++) { const l = draws[d]; gl.uniform1i(atS, d); gl.drawElementsInstanced(gl.TRIANGLES, meshes[l].ni, gl.UNSIGNED_INT, off[l], lists[l][2]); }
    gl.bindVertexArray(null);
  };
  let turn = 0;

  // blocks: each list's stretch is its mesh's box and its instances, at most BLOCK_N of them (a longer list takes more)
  const pb = program(V_BLOCK), size = (2 + BLOCK_N * TEXELS) * 16, step = Math.max(256, gl.getParameter(gl.UNIFORM_BUFFER_OFFSET_ALIGNMENT)), parts = [];
  gl.uniformBlockBinding(pb, gl.getUniformBlockIndex(pb, 'List'), 0);
  let end = 0;
  const stretches = lists.map(([, , n], l) => {
    const out = [];
    for (let i0 = 0; i0 < n; i0 += BLOCK_N) { const k = Math.min(BLOCK_N, n - i0); out.push([end, k]); parts.push([l, i0, k, end / 4]); end += Math.ceil((32 + k * 80) / step) * step; }
    return out;
  });
  const blockData = new Float32Array((end + size) / 4), ub = buffer(gl.UNIFORM_BUFFER, blockData.byteLength, gl.DYNAMIC_DRAW);   // (a bound range is a whole block: room after the last)
  const blocks = () => {
    for (const [l, i0, k, a] of parts) { const m = meshes[l]; blockData.set(m.o, a); blockData.set(m.s, a + 4); blockData.set(i0 || k < lists[l][2] ? insts[l].subarray(i0 * 20, (i0 + k) * 20) : insts[l], a + 8); }
    gl.bindBuffer(gl.UNIFORM_BUFFER, ub); gl.bufferSubData(gl.UNIFORM_BUFFER, 0, blockData);
    gl.useProgram(pb); gl.bindVertexArray(all);
    for (const l of draws) for (const [o, k] of stretches[l]) { gl.bindBufferRange(gl.UNIFORM_BUFFER, 0, ub, o, size); gl.drawElementsInstanced(gl.TRIANGLES, meshes[l].ni, gl.UNSIGNED_INT, off[l], k); }
    gl.bindVertexArray(null);
  };
  const ways = { empty: () => {}, now, shared: () => fromTexture(sets[0]), turns: () => fromTexture(sets[turn = (turn + 1) % TURNS]), onebuf, blocks };
  const px = new Uint8Array(4), picture = (f) => { const o = new Uint8Array(W * H * 4); clear(); f(); gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, o); return o; };
  const clear = () => gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  return {
    gl, ways, clear, picture, size: [W, H], wait: () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px),
    // the share of the picture's pixels that differ from today's way by more than 2 of 255
    diff(k) { const a = picture(now), b = picture(ways[k]); let n = 0; for (let q = 0; q < a.length; q += 4) if (Math.abs(a[q] - b[q]) > 2 || Math.abs(a[q + 1] - b[q + 1]) > 2 || Math.abs(a[q + 2] - b[q + 2]) > 2) n++; return n / (W * H); },
  };
}

// one way for `ms`: ms a frame, and the page's own part of it
function block(S, draw, ms, row) {
  let n = 0, page = 0; const t0 = performance.now(); let t = t0;
  while (t - t0 < ms) {
    for (let k = 0; k < row; k++, n++) { S.clear(); draw(); }
    page += performance.now() - t; S.wait(); t = performance.now();
  }
  return { ms: (t - t0) / n, page: page / n };
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const inView = async () => { while (document.hidden) await sleep(200); };
export async function refresh() {   // the display's callbacks a second (a phone saving power gives 30)
  const iv = []; let last = 0;
  await new Promise((done) => requestAnimationFrame(function f(t) { if (last) iv.push(t - last); last = t; if (iv.length < 40) requestAnimationFrame(f); else done(); }));
  return Math.round(1000 / median(iv));
}

export async function run(canvas, { rounds = 12, ms = 320, progress = () => {} } = {}) {
  progress(0, 'Getting ready');
  await inView();
  const fps = await refresh(), S = build(canvas), names = Object.keys(S.ways), got = Object.fromEntries(names.map((k) => [k, []]));
  let lost = false; canvas.addEventListener('webglcontextlost', () => { lost = true; });
  const same = Object.fromEntries(names.filter((k) => k !== 'empty' && k !== 'now').map((k) => [k, S.diff(k)]));
  const err = S.gl.getError(); if (err) throw new Error('WebGL error ' + err);
  const quickest = () => Math.min(...Array.from({ length: 6 }, cpuProbe)), probe = [quickest()];   // (the first ones run before the browser has compiled it: 7 ms, then 4, in WebKit)
  for (const k of names) { block(S, S.ways[k], 400, 1); await sleep(0); }   // (warm: the clocks up, every program used)
  for (let r = 0; r < rounds; r++) {
    for (let i = 0; i < names.length; i++) {   // each round starts one way further on
      const k = names[(i + r) % names.length]; let one, row, hid;
      do {   // (a block the page was put away in is run again)
        hid = false; const h = () => { if (document.hidden) hid = true; }; document.addEventListener('visibilitychange', h);
        await inView(); one = block(S, S.ways[k], ms, 1); await sleep(0); row = block(S, S.ways[k], ms, 4); await sleep(0);
        document.removeEventListener('visibilitychange', h);
      } while (hid);
      if (lost) throw new Error('the browser dropped the graphics');
      got[k].push({ one: one.ms, page: one.page, row: row.ms });
      progress((r * names.length + i + 1) / (rounds * names.length), `Round ${r + 1} of ${rounds}`);
    }
  }
  probe.push(quickest());
  const dbg = S.gl.getExtension('WEBGL_debug_renderer_info'), gpu = String(S.gl.getParameter(dbg ? dbg.UNMASKED_RENDERER_WEBGL : S.gl.RENDERER));
  S.gl.getExtension('WEBGL_lose_context')?.loseContext();
  return { ...judge(got, Math.min(...probe)), rounds, fps, probe, same, gpu };
}

const r2 = (v) => Math.round(v * 100) / 100;
const round = (o) => (typeof o === 'number' ? r2(o) : Array.isArray(o) ? o.map(round) : o && typeof o === 'object' ? Object.fromEntries(Object.entries(o).map(([k, v]) => [k, round(v)])) : o);
export async function sendResult(r, kind = 'draws') {
  if (!telemetryWanted()) return 'Telemetry is off on this device, so nothing was sent.';
  const device = { ...deviceFacts({ gpuName: () => r.gpu }), css: [innerWidth, innerHeight], cores: navigator.hardwareConcurrency ?? null, memory: null };
  const session = [...crypto.getRandomValues(new Uint8Array(8))].map((b) => b.toString(16).padStart(2, '0')).join('');
  try {
    const res = await fetch('/api/telemetry', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ session, kind: 'bench', t: Math.round(performance.now() / 1000), device, bench: { source: kind === 'draws' ? 'drawtest' : 'gputest', kind, [kind]: round(r) } }) });
    return res.ok ? 'Sent to the server.' : `Not sent: the server answered ${res.status}. Take a screenshot instead.`;
  } catch { return 'Not sent: no answer from the server. Take a screenshot instead.'; }
}

const VERDICT = { yes: 'Worth building', mixed: 'Mixed: faster alone, slower in a row', no: 'Not worth building', close: 'Too close to call' };
const WAY = { now: 'As now', shared: 'One texture', turns: 'Four textures', onebuf: 'One buffer', blocks: 'Uniform blocks', empty: 'Empty frame' };
const f1 = (v) => (Number.isFinite(v) ? v.toFixed(2) : '-');
export function show(el, r) {
  const { saves: s, savesRow: q } = r.ways[r.best], notes = [];
  if (r.fps < 50) notes.push(`The display runs at ${r.fps} frames a second here. If Low Power Mode is on, turn it off and run again.`);
  if (r.slow) notes.push(`Scripts run slowly at this address (${f1(Math.min(...r.probe))} ms; about 1 is normal), so the page's own share is left out of the saving.`);
  const off = Object.entries(r.same).filter(([, d]) => d > 0.005);
  if (off.length) notes.push(`The pictures differ (${off.map(([k, d]) => `${WAY[k]} ${(d * 100).toFixed(1)}%`).join(', ')}), so don't trust these times.`);
  const row = (k) => { const w = r.ways[k]; return w ? `<tr><th>${WAY[k]}</th><td>${f1(w.one)}</td><td>${f1(w.page)}</td><td>${f1(w.row)}</td></tr>` : ''; };
  el.innerHTML = `<h2 class="${r.verdict}">${VERDICT[r.verdict]}</h2>
    <p class="save"><b>${f1(s.by)} ms</b> a frame saved alone <span>&plusmn;${f1(s.spread)}, needs ${GATE.save} ms</span></p>
    <p class="save"><b>${f1(q.by)} ms</b> saved in a row <span>&plusmn;${f1(q.spread)}, must not be slower</span></p>
    <p>Best way: ${WAY[r.best].toLowerCase()}.</p>
    <table><thead><tr><th>ms a frame</th><td>Alone</td><td>of it, page</td><td>In a row</td></tr></thead><tbody>${Object.keys(WAY).map(row).join('')}</tbody></table>
    ${notes.map((n) => `<p class="note">${n}</p>`).join('')}`;
}

if (typeof document !== 'undefined' && document.getElementById('go') && !document.getElementById('gputest')) {
  const $ = (id) => document.getElementById(id), go = $('go');
  go.onclick = async () => {
    go.disabled = true; go.textContent = 'Running'; $('out').innerHTML = ''; $('sent').textContent = ''; $('bar').hidden = false;
    let lock = null; try { lock = await navigator.wakeLock?.request('screen'); } catch { /* (not over plain http, or refused) */ }
    const canvas = document.createElement('canvas');
    try {
      const r = await run(canvas, { progress: (k, what) => { $('fill').style.transform = `scaleX(${k})`; $('step').textContent = what; } });
      window.drawResult = r; show($('out'), r); $('sent').textContent = await sendResult(r);
    } catch (e) { $('out').innerHTML = '<h2 class="no">The test stopped</h2><p id="why"></p>'; $('why').textContent = e.message; window.drawResult = { error: e.message }; }
    lock?.release?.(); $('bar').hidden = true; $('step').textContent = ''; go.disabled = false; go.textContent = 'Run again';
  };
}
