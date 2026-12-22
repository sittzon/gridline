// The WebGPU test (/gputest.html, opened on the device to be measured; docs/webgpu-plan.md): what drawing through WebGPU
// in place of WebGL 2 would save on this device, before anyone ports a renderer. Two things are timed, each drawn by
// both and checked to give the same picture:
// Calls: one recorded frame of the game's moving objects (drawtest.js: 147 lists, 245 draws, 263k triangles)
//   gl.now      as the renderer does
//   gl.blocks   the quickest WebGL way the draw-call test found on an iPhone
//   gpu.port    today's draws one for one: an upload a list, every buffer and the mesh's box set for every draw
//   gpu.base    the meshes in one buffer, the instances in another: one upload, and nothing set between draws (each
//               names its first index, vertex and instance)
//   gpu.bundle  the same, recorded once and played back; the counts come from a buffer (indirect draws)
//   gpu.fixed   recorded with the counts in it: only for draws whose counts never change, which the game's do
// Pixels: a screen of ground-like shading (the game's own noise, three texture reads, lighting), at 960x540 or,
// where that's too little to time, 2 or 4 times as wide
//   gl.px       WebGL, every number in 32 bits, as all the game's shaders are
//   gl.pxM      the same with colours and light declared mediump
//   gpu.px      WebGPU in 32 bits
//   gpu.pxH     WebGPU with colours and light in 16 bits (shader-f16), where the device has it
// and an empty frame of each, and how long a big shader takes from its source to its first pixels (`compile`). A frame is timed to its end, once alone and then four in a row; each API waits in its own
// way (a readback, a promise), so each way also has its own empty frame taken off (`net`). WebGPU needs a secure page.
import { recorded, build as openGL, median, paired, sleep, inView, refresh, sendResult } from './drawtest.js';
import { cpuProbe } from './telemetry.js';

const W = 512, H = 256, TEX = 512;
let PW = 960, PH = 540;   // (more on a quick GPU: sizePixels)
const texels = () => { const d = new Uint8Array(TEX * TEX * 4); let s = 12345; for (let i = 0; i < d.length; i++) { s = (Math.imul(s, 1103515245) + 12345) >>> 0; d[i] = 90 + (s >>> 16) % 120; } return d; };

// ---- the ground-like shading, in GLSL and in WGSL
const GLSL_PX = (P) => `#version 300 es
precision highp float; precision highp sampler2D;
uniform sampler2D uT; out vec4 o;
#define half4 ${P} vec4
#define half3 ${P} vec3
#define half1 ${P} float
vec4 hash12x4(vec2 i){ vec4 a = fract((i.x + vec4(0, 1, 0, 1)) * .1031), b = fract((i.y + vec4(0, 0, 1, 1)) * .1031);
  vec4 d = a * (b + 33.33) + b * (a + 33.33) + a * (a + 33.33); a += d; return fract((a + (b + d)) * a); }
${P} float vnoise(vec2 p){ vec2 i = floor(p); ${P} vec2 f = fract(p), u = f*f*(3.-2.*f); half4 h = hash12x4(i); return mix(mix(h.x, h.y, u.x), mix(h.z, h.w, u.x), u.y); }
${P} vec3 vnoiseD(vec2 p){ vec2 i = floor(p); ${P} vec2 f = fract(p), u = f*f*(3.-2.*f), du = 6.*f*(1.-f); half4 h = hash12x4(i); half1 a = h.x, b = h.y, c = h.z, d = h.w;
  return vec3(a + (b-a)*u.x + (c-a)*u.y + (a-b-c+d)*u.x*u.y, du * vec2(b-a + (a-b-c+d)*u.y, c-a + (a-b-c+d)*u.x)); }
${P} float fbm2(vec2 p){ half1 s = 0., a = .5; for(int i = 0; i < 4; i++){ s += a * vnoise(p); p = p * 2.03 + 17.1; a *= .5; } return s / .9375; }
void main(){
  vec2 p = gl_FragCoord.xy * .21 + 40.;
  half1 a = fbm2(p * .05), b = fbm2(p * .21 + 9.), c = fbm2(p * .9 + 31.);
  half3 d = vnoiseD(p * 1.7), e = vnoiseD(p * 6.1);
  half3 t0 = textureLod(uT, p * .031, 0.).rgb, t1 = textureLod(uT, p * .0061, 0.).rgb, t2 = textureLod(uT, p.yx * .013, 0.).rgb;
  half3 col = mix(vec3(.16,.22,.08), vec3(.34,.36,.14), a);
  col = mix(col, mix(vec3(.30,.23,.15), vec3(.44,.36,.25), b), smoothstep(.45, .6, b));
  col = mix(col, mix(vec3(.28,.28,.27), vec3(.5,.49,.46), c), smoothstep(.55, .7, c));
  col *= .6 + .8 * t0 * t1 + .2 * t2;
  half3 n = normalize(vec3(-(d.y * .3 + e.y * .12), 1., -(d.z * .3 + e.z * .12)));
  half1 nl = max(dot(n, vec3(.4243, .5657, .7071)), 0.), sp = max(dot(n, vec3(.2357, .8528, .4660)), 0.);
  sp *= sp; sp *= sp; sp *= sp; sp *= sp; sp *= sp;
  col = col * (nl * vec3(1., .93, .8) * 1.6 + vec3(.32, .38, .46)) + sp * .3 * a;
  o = vec4(mix(col, vec3(.6, .68, .75), 1. - exp(-gl_FragCoord.y * .002)), 1.);
}`;
const WGSL_PX = (h) => `${h === 'f16' ? 'enable f16;' : ''}
alias H1 = ${h}; alias H2 = vec2<${h}>; alias H3 = vec3<${h}>; alias H4 = vec4<${h}>;
@group(0) @binding(0) var uT: texture_2d<f32>; @group(0) @binding(1) var uS: sampler;
fn hash12x4(i: vec2f) -> H4 { var a = fract((i.x + vec4f(0, 1, 0, 1)) * .1031); let b = fract((i.y + vec4f(0, 0, 1, 1)) * .1031);
  let d = a * (b + 33.33) + b * (a + 33.33) + a * (a + 33.33); a += d; return H4(fract((a + (b + d)) * a)); }
fn vnoise(p: vec2f) -> H1 { let i = floor(p); let f = H2(p - i); let u = f*f*(3.-2.*f); let h = hash12x4(i); return mix(mix(h.x, h.y, u.x), mix(h.z, h.w, u.x), u.y); }
fn vnoiseD(p: vec2f) -> H3 { let i = floor(p); let f = H2(p - i); let u = f*f*(3.-2.*f); let du = 6.*f*(1.-f); let h = hash12x4(i); let a = h.x; let b = h.y; let c = h.z; let d = h.w;
  return H3(a + (b-a)*u.x + (c-a)*u.y + (a-b-c+d)*u.x*u.y, du * H2(b-a + (a-b-c+d)*u.y, c-a + (a-b-c+d)*u.x)); }
fn fbm2(q: vec2f) -> H1 { var p = q; var s = H1(0.); var a = H1(.5); for (var i = 0; i < 4; i++) { s += a * vnoise(p); p = p * 2.03 + 17.1; a *= .5; } return s / .9375; }
@vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f { return vec4f(f32(i & 1u) * 4. - 1., f32(i >> 1u) * 4. - 1., 0., 1.); }
@fragment fn fs(@builtin(position) q: vec4f) -> @location(0) vec4f {
  let fc = vec2f(q.x, ${PH}. - q.y);   // (WebGL counts rows from the bottom)
  let p = fc * .21 + 40.;
  let a = fbm2(p * .05); let b = fbm2(p * .21 + 9.); let c = fbm2(p * .9 + 31.);
  let d = vnoiseD(p * 1.7); let e = vnoiseD(p * 6.1);
  let t0 = H3(textureSampleLevel(uT, uS, p * .031, 0.).rgb); let t1 = H3(textureSampleLevel(uT, uS, p * .0061, 0.).rgb); let t2 = H3(textureSampleLevel(uT, uS, p.yx * .013, 0.).rgb);
  var col = mix(H3(.16,.22,.08), H3(.34,.36,.14), a);
  col = mix(col, mix(H3(.30,.23,.15), H3(.44,.36,.25), b), smoothstep(H1(.45), H1(.6), b));
  col = mix(col, mix(H3(.28,.28,.27), H3(.5,.49,.46), c), smoothstep(H1(.55), H1(.7), c));
  col *= .6 + .8 * t0 * t1 + .2 * t2;
  let n = normalize(H3(-(d.y * .3 + e.y * .12), 1., -(d.z * .3 + e.z * .12)));
  let nl = max(dot(n, H3(.4243, .5657, .7071)), 0.); var sp = max(dot(n, H3(.2357, .8528, .4660)), 0.);
  sp *= sp; sp *= sp; sp *= sp; sp *= sp; sp *= sp;
  col = col * (nl * H3(1., .93, .8) * 1.6 + H3(.32, .38, .46)) + sp * .3 * a;
  return vec4f(vec3f(mix(col, H3(.6, .68, .75), H1(1. - exp(-fc.y * .002)))), 1.);
}`;

// how big a screen the pixels need to be timed on: ~2 ms of work or 3840x2160
async function sizePixels(gl) {
  PW = 960; PH = 540;
  const { px } = openPixelsGL(gl); await block(px, 200, 4);
  const ms = (await block(px, 200, 4)).ms, k = ms > 1.6 ? 1 : ms > 0.5 ? 2 : 4;
  PW *= k; PH *= k;
}
// the same shading eight times over at different places (~110 noise lookups; the game's buildings have ~200), with a
// number of its own in it so that no cache has it
const GLSL_BIG = (id) => (GLSL_PX('highp').replace('void main(){\n  vec2 p = gl_FragCoord.xy * .21 + 40.;', 'vec4 ground(vec2 fc){ vec4 o;\n  vec2 p = fc * .21 + 40.;').replaceAll('gl_FragCoord.y', 'fc.y').replace(/\}$/, '  return o;\n}')) + (`\nvoid main(){ vec4 s = vec4(0.); ${[0, 1, 2, 3, 4, 5, 6, 7].map((k) => `s += ground(gl_FragCoord.xy * ${k + 1}.${id} + ${k * 37}.);`).join(' ')} o = s * .125; }`);
const WGSL_BIG = (id) => (WGSL_PX('f32').replace('@fragment fn fs(@builtin(position) q: vec4f) -> @location(0) vec4f {', 'fn ground(q: vec2f) -> vec4f {')) + (`\n@fragment fn fs(@builtin(position) q: vec4f) -> @location(0) vec4f { var s = vec4f(0.); ${[0, 1, 2, 3, 4, 5, 6, 7].map((k) => `s += ground(q.xy * ${k + 1}.${id} + ${k * 37}.);`).join(' ')} return s * .125; }`);
const nonce = () => String(1e6 + Math.floor(Math.random() * 9e6));

function openPixelsGL(gl) {
  const program = (P, code = GLSL_PX(P)) => {
    const p = gl.createProgram();
    for (const [t, src] of [[gl.VERTEX_SHADER, '#version 300 es\nvoid main(){ gl_Position = vec4(float(gl_VertexID & 1) * 4. - 1., float(gl_VertexID >> 1) * 4. - 1., 0., 1.); }'], [gl.FRAGMENT_SHADER, code]]) { const s = gl.createShader(t); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(p, s); }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('shader: ' + gl.getAttachedShaders(p).map((s) => gl.getShaderInfoLog(s)).join(' '));
    return p;
  };
  // (two targets in turn, in both APIs: four full screens in a row over one target are one pass in WebGL, and an Apple
  // GPU shades only the last of them)
  const scene = gl.getParameter(gl.FRAMEBUFFER_BINDING), fbos = [0, 1].map(() => {
    const f = gl.createFramebuffer(), rb = gl.createRenderbuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.bindRenderbuffer(gl.RENDERBUFFER, rb); gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA8, PW, PH); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, rb);
    return f;
  });
  let turn = 0;
  const tex = gl.createTexture(); gl.activeTexture(gl.TEXTURE5); gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, TEX, TEX); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, TEX, TEX, gl.RGBA, gl.UNSIGNED_BYTE, texels());
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.activeTexture(gl.TEXTURE0);
  gl.bindFramebuffer(gl.FRAMEBUFFER, scene);
  const px = new Uint8Array(4), way = (P) => {
    const p = program(P); gl.useProgram(p); gl.uniform1i(gl.getUniformLocation(p, 'uT'), 5);
    const draw = () => { gl.bindFramebuffer(gl.FRAMEBUFFER, fbos[turn ^= 1]); gl.viewport(0, 0, PW, PH); gl.disable(gl.DEPTH_TEST); gl.useProgram(p); gl.drawArrays(gl.TRIANGLES, 0, 3); };
    const back = () => { gl.bindFramebuffer(gl.FRAMEBUFFER, scene); gl.viewport(0, 0, W, H); gl.enable(gl.DEPTH_TEST); };
    return { frame: draw, wait: () => { gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); back(); }, size: [PW, PH], picture: () => { const o = new Uint8Array(PW * PH * 4); draw(); gl.readPixels(0, 0, PW, PH, gl.RGBA, gl.UNSIGNED_BYTE, o); back(); return o; } };
  };
  const compile = () => {
    const t = performance.now(), p = program('highp', GLSL_BIG(nonce()));
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbos[0]); gl.viewport(0, 0, 8, 8); gl.disable(gl.DEPTH_TEST); gl.useProgram(p); gl.uniform1i(gl.getUniformLocation(p, 'uT'), 5); gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); const ms = performance.now() - t;
    gl.bindFramebuffer(gl.FRAMEBUFFER, scene); gl.viewport(0, 0, W, H); gl.enable(gl.DEPTH_TEST); gl.deleteProgram(p); return ms;
  };
  return { px: way('highp'), pxM: way('mediump'), compile };
}

// ---- WebGPU
const WGSL_BALLS = (box) => `
struct Box { o: vec4f, s: vec4f };
${box}
struct O { @builtin(position) p: vec4f, @location(0) c: vec4f };
@vertex fn vs(@location(0) aP: vec4f, @location(1) aN: vec4f, @location(2) a: vec4f, @location(3) b: vec4f, @location(4) e: vec4f, @location(5) d: vec4f, @location(6) col: vec4f) -> O {
  let m = BOX; let p = aP.xyz * m.s.xyz + m.o.xyz; let sc = vec3f(length(a.xyz), length(b.xyz), length(e.xyz)); let M = mat3x3f(a.xyz, b.xyz, e.xyz);
  let n = normalize(M * (aN.xyz / max(sc * sc, vec3f(1e-8))));
  let q = M * p + d.xyz;
  var o: O; o.p = vec4f(q.xy, q.z * .5 + .5, 1.); o.c = vec4f(col.rgb * (.55 + .45 * n.y), 1.); return o;   // (WebGPU's depth runs 0 to 1, WebGL's -1 to 1)
}
@fragment fn fs(o: O) -> @location(0) vec4f { return o.c; }`;

export async function openGPU() {
  if (!navigator.gpu) throw new Error(isSecureContext ? 'This browser has no WebGPU.' : 'WebGPU needs a secure page (https), and this address isn\'t one.');
  const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
  if (!adapter) throw new Error('This browser has WebGPU, but no graphics hardware it will use.');
  const has = ['shader-f16', 'timestamp-query', 'indirect-first-instance'].filter((f) => adapter.features.has(f)), dev = await adapter.requestDevice({ requiredFeatures: has }), Q = dev.queue;
  const { lists, draws, meshes, first, total, insts } = recorded(), U = GPUBufferUsage, T = GPUTextureUsage;
  const buffer = (data, usage, size = data.byteLength) => { const b = dev.createBuffer({ size: Math.ceil(size / 4) * 4, usage: usage | U.COPY_DST }); if (data) Q.writeBuffer(b, 0, data.buffer, data.byteOffset, Math.floor(data.byteLength / 4) * 4); return b; };
  const even = (i) => { const o = new Uint16Array(i.length + (i.length & 1)); o.set(i); return o; };   // (writes go in fours of bytes)
  const target = (w, h, format) => dev.createTexture({ size: [w, h], format, usage: T.RENDER_ATTACHMENT | T.COPY_SRC });
  const colour = target(W, H, 'rgba8unorm'), depth = target(W, H, 'depth24plus'), big = [target(PW, PH, 'rgba8unorm'), target(PW, PH, 'rgba8unorm')];
  const passOf = (tw) => ({ colorAttachments: [{ view: colour.createView(), clearValue: [0.04, 0.06, 0.05, 1], loadOp: 'clear', storeOp: 'store' }], depthStencilAttachment: { view: depth.createView(), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'store' }, ...tw });
  const pass0 = passOf(), passPx = big.map((t) => ({ colorAttachments: [{ view: t.createView(), clearValue: [0, 0, 0, 1], loadOp: 'clear', storeOp: 'store' }] }));
  let turn = 0;
  const layouts = [{ arrayStride: 12, attributes: [{ shaderLocation: 0, offset: 0, format: 'snorm16x4' }, { shaderLocation: 1, offset: 8, format: 'snorm8x4' }] },
    { arrayStride: 80, stepMode: 'instance', attributes: [0, 1, 2, 3, 4].map((k) => ({ shaderLocation: 2 + k, offset: k * 16, format: 'float32x4' })) }];
  const pipe = async (code, entry, more, vb = []) => { const module = dev.createShaderModule({ code }); return dev.createRenderPipelineAsync({ layout: more.layout || 'auto', vertex: { module, entryPoint: 'vs', buffers: vb }, fragment: { module, entryPoint: 'fs', targets: [{ format: 'rgba8unorm' }] }, ...more.p }); };
  const zs = { depthStencil: { format: 'depth24plus', depthCompare: 'less', depthWriteEnabled: true } };
  dev.pushErrorScope('validation');

  // port: a buffer a list, everything set for every draw
  const STEP = 256, boxU = new Float32Array(meshes.length * STEP / 4); meshes.forEach((m, l) => { boxU.set(m.o, l * 64); boxU.set(m.s, l * 64 + 4); });
  const bgl = dev.createBindGroupLayout({ entries: [{ binding: 0, visibility: GPUShaderStage.VERTEX, buffer: { type: 'uniform', hasDynamicOffset: true, minBindingSize: 32 } }] });
  const pPort = await pipe(WGSL_BALLS('@group(0) @binding(0) var<uniform> uB: Box;').replace('BOX', 'uB'), 0, { layout: dev.createPipelineLayout({ bindGroupLayouts: [bgl] }), p: zs }, layouts);
  const gPort = dev.createBindGroup({ layout: bgl, entries: [{ binding: 0, resource: { buffer: buffer(boxU, U.UNIFORM), size: 32 } }] });
  const own = meshes.map((m, l) => ({ vb: buffer(m.data, U.VERTEX), ib: buffer(even(m.idx), U.INDEX), inst: buffer(insts[l], U.VERTEX) }));
  const port = (e) => {
    for (let l = 0; l < own.length; l++) Q.writeBuffer(own[l].inst, 0, insts[l]);
    const p = e.beginRenderPass(pass0); p.setPipeline(pPort);
    for (const l of draws) { const o = own[l]; p.setBindGroup(0, gPort, [l * STEP]); p.setVertexBuffer(0, o.vb); p.setVertexBuffer(1, o.inst); p.setIndexBuffer(o.ib, 'uint16'); p.drawIndexed(meshes[l].ni, lists[l][2]); }
    p.end();
  };

  // base: all of it in shared buffers; which mesh's box is in the instance's spare number
  const vAll = new Uint8Array(meshes.reduce((a, m) => a + m.data.length, 0)), iAll = new Uint16Array(meshes.reduce((a, m) => a + m.ni + (m.ni & 1), 0)), at = [];
  let v = 0, i = 0; for (const m of meshes) { vAll.set(m.data, v * 12); iAll.set(m.idx, i); at.push([i, v]); v += m.nv; i += m.ni + (m.ni & 1); }
  const mine = insts.map((a, l) => { const b = a.slice(); for (let k = 0; k < lists[l][2]; k++) b[k * 20 + 15] = l; return b; });
  const boxS = new Float32Array(meshes.length * 8); meshes.forEach((m, l) => { boxS.set(m.o, l * 8); boxS.set(m.s, l * 8 + 4); });
  const pBase = await pipe(WGSL_BALLS('@group(0) @binding(0) var<storage, read> uB: array<Box>;').replace('BOX', 'uB[u32(d.w)]'), 0, { p: zs }, layouts);
  const gBase = dev.createBindGroup({ layout: pBase.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: buffer(boxS, U.STORAGE) } }] });
  const vb = buffer(vAll, U.VERTEX), ib = buffer(iAll, U.INDEX), all = new Float32Array(total * 20), inst = buffer(all, U.VERTEX);
  const set = (p) => { p.setPipeline(pBase); p.setBindGroup(0, gBase); p.setVertexBuffer(0, vb); p.setVertexBuffer(1, inst); p.setIndexBuffer(ib, 'uint16'); };
  const send = () => { for (let l = 0; l < mine.length; l++) all.set(mine[l], first[l] * 20); Q.writeBuffer(inst, 0, all); };
  const base = (e, desc = pass0) => {
    send(); const p = e.beginRenderPass(desc); set(p);
    for (const l of draws) p.drawIndexed(meshes[l].ni, lists[l][2], at[l][0], at[l][1], first[l]);
    p.end();
  };

  // bundle: those draws recorded once, their counts read from a buffer
  let bundle = null, fixed = null;
  if (has.includes('indirect-first-instance')) {
    const args = new Uint32Array(draws.length * 5), fill = () => draws.forEach((l, d) => { const a = d * 5; args[a] = meshes[l].ni; args[a + 1] = lists[l][2]; args[a + 2] = at[l][0]; args[a + 3] = at[l][1]; args[a + 4] = first[l]; });
    fill(); const ab = buffer(args, U.INDIRECT), be = dev.createRenderBundleEncoder({ colorFormats: ['rgba8unorm'], depthStencilFormat: 'depth24plus' });
    set(be); draws.forEach((_, d) => be.drawIndexedIndirect(ab, d * 20));
    const played = [be.finish()], fe = dev.createRenderBundleEncoder({ colorFormats: ['rgba8unorm'], depthStencilFormat: 'depth24plus' });
    set(fe); for (const l of draws) fe.drawIndexed(meshes[l].ni, lists[l][2], at[l][0], at[l][1], first[l]);
    const still = [fe.finish()];
    fixed = (e) => { send(); const p = e.beginRenderPass(pass0); p.executeBundles(still); p.end(); };
    bundle = (e) => { send(); fill(); Q.writeBuffer(ab, 0, args); const p = e.beginRenderPass(pass0); p.executeBundles(played); p.end(); };
  }

  // the ground-like shading
  const tex = dev.createTexture({ size: [TEX, TEX], format: 'rgba8unorm', usage: T.TEXTURE_BINDING | T.COPY_DST }); Q.writeTexture({ texture: tex }, texels(), { bytesPerRow: TEX * 4 }, [TEX, TEX]);
  const smp = dev.createSampler({ addressModeU: 'repeat', addressModeV: 'repeat', magFilter: 'linear', minFilter: 'linear' });
  const ground = async (h) => {
    const p = await pipe(WGSL_PX(h), 0, {}), g = dev.createBindGroup({ layout: p.getBindGroupLayout(0), entries: [{ binding: 0, resource: tex.createView() }, { binding: 1, resource: smp }] });
    return (e) => { const r = e.beginRenderPass(passPx[turn ^= 1]); r.setPipeline(p); r.setBindGroup(0, g); r.draw(3); r.end(); };
  };
  const px = await ground('f32'), pxH = has.includes('shader-f16') ? await ground('f16') : null;

  const once = (f) => { const e = dev.createCommandEncoder(); f(e); Q.submit([e.finish()]); };
  const picture = async (f, t, w, h) => {
    const row = Math.ceil(w * 4 / 256) * 256, out = dev.createBuffer({ size: row * h, usage: U.COPY_DST | U.MAP_READ });
    once((e) => { f(e); e.copyTextureToBuffer({ texture: Array.isArray(t) ? t[turn] : t }, { buffer: out, bytesPerRow: row }, [w, h]); });
    await out.mapAsync(GPUMapMode.READ);
    const s = new Uint8Array(out.getMappedRange()), o = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++) o.set(s.subarray(y * row, y * row + w * 4), (h - 1 - y) * w * 4);   // (upside down to WebGL's)
    out.destroy(); return o;
  };
  const way = (f, t = colour, w = W, h = H) => ({ frame: () => once(f), wait: () => Q.onSubmittedWorkDone(), size: [w, h], picture: () => picture(f, t, w, h) });
  const ways = { empty: way((e) => e.beginRenderPass(pass0).end()), port: way(port), base: way(base) };
  if (bundle) { ways.bundle = way(bundle); ways.fixed = way(fixed); }
  ways.px = way(px, big, PW, PH); if (pxH) ways.pxH = way(pxH, big, PW, PH);
  const bad = await dev.popErrorScope(); if (bad) throw new Error('WebGPU: ' + bad.message);

  const compile = async () => {
    const t = performance.now(), p = await pipe(WGSL_BIG(nonce()), 0, {}), g = dev.createBindGroup({ layout: p.getBindGroupLayout(0), entries: [{ binding: 0, resource: tex.createView() }, { binding: 1, resource: smp }] });
    once((e) => { const r = e.beginRenderPass(passPx[0]); r.setViewport(0, 0, 8, 8, 0, 1); r.setPipeline(p); r.setBindGroup(0, g); r.draw(3); r.end(); });
    await Q.onSubmittedWorkDone(); return performance.now() - t;
  };

  // the GPU's own time for the recorded frame, where the browser gives it
  const gpuTime = async (n = 24) => {
    if (!has.includes('timestamp-query')) return null;
    const qs = dev.createQuerySet({ type: 'timestamp', count: 2 }), rs = dev.createBuffer({ size: 16, usage: U.QUERY_RESOLVE | U.COPY_SRC }), got = [];
    const desc = passOf({ timestampWrites: { querySet: qs, beginningOfPassWriteIndex: 0, endOfPassWriteIndex: 1 } });
    for (let k = 0; k < n; k++) {
      const rb = dev.createBuffer({ size: 16, usage: U.COPY_DST | U.MAP_READ });
      once((e) => { base(e, desc); e.resolveQuerySet(qs, 0, 2, rs, 0); e.copyBufferToBuffer(rs, 0, rb, 0, 16); });
      await rb.mapAsync(GPUMapMode.READ); const t = new BigInt64Array(rb.getMappedRange()); got.push(Number(t[1] - t[0]) / 1e6); rb.destroy();
    }
    return median(got.filter((x) => x > 0));
  };
  const info = adapter.info || {};
  return { dev, ways, has, gpuTime, compile, info: [info.vendor, info.architecture, info.device].filter(Boolean).join(' '), limits: { textures: adapter.limits.maxSampledTexturesPerShaderStage, samplers: adapter.limits.maxSamplersPerShaderStage, buffer: adapter.limits.maxBufferSize } };
}

// one way for `ms`: ms a frame and the page's own part of it, `row` frames sent before each wait
export async function block(way, ms, row) {
  let n = 0, page = 0; const t0 = performance.now(); let t = t0;
  while (t - t0 < ms) {
    for (let k = 0; k < row; k++, n++) way.frame();
    page += performance.now() - t; const w = way.wait(); if (w) await w; t = performance.now();
  }
  return { ms: (t - t0) / n, page: page / n };
}
const differ = (a, b) => { let n = 0; for (let q = 0; q < a.length; q += 4) if (Math.abs(a[q] - b[q]) > 6 || Math.abs(a[q + 1] - b[q + 1]) > 6 || Math.abs(a[q + 2] - b[q + 2]) > 6) n++; return n / (a.length / 4); };

export const BAR = { calls: 2, compile: 0.5 };   // what makes a port worth it: ms a frame over the best WebGL way, or this share of WebGL's compile time (docs/webgpu-plan.md)
// rounds: { 'gl.now': [{ one, page, row }], ... } a round each. Each way's medians, its own API's empty frame off it, and
// what it saves against WebGL as the game draws now (the pixels against gl.px); WebGPU's calls against the best WebGL way
// too (`over`, `overRow`): that one could be built without a second renderer
export function sums(rounds) {
  const ways = {}, net = (k, f) => rounds[k].map((r, i) => r[f] - rounds[k.split('.')[0] + '.empty'][i][f]);
  for (const k of Object.keys(rounds)) {
    const w = ways[k] = { one: median(rounds[k].map((r) => r.one)), page: median(rounds[k].map((r) => r.page)), row: median(rounds[k].map((r) => r.row)) };
    if (k.endsWith('.empty')) continue;
    const from = /\.px/.test(k) ? 'gl.px' : 'gl.now';
    w.net = median(net(k, 'one')); w.netRow = median(net(k, 'row'));
    if (k !== from) { w.saves = paired(net(from, 'one'), net(k, 'one')); w.savesRow = paired(net(from, 'row'), net(k, 'row')); }
    if (/^gpu\.(?!px)/.test(k)) { w.over = paired(net('gl.blocks', 'one'), net(k, 'one')); w.overRow = paired(net('gl.blocks', 'row'), net(k, 'row')); }
  }
  return ways;
}

// the best WebGPU way whose counts may change, by the worse of its two leads over the best WebGL way, and whether it passes
export function judge(ways, compile) {
  const lead = (k) => Math.min(ways[k].over.by, ways[k].overRow.by), best = ['gpu.port', 'gpu.base', 'gpu.bundle'].filter((k) => ways[k]).sort((a, b) => lead(b) - lead(a))[0];
  return { best, lead: lead(best), calls: lead(best) >= BAR.calls, compile: compile.gpu < compile.gl * BAR.compile };
}

export async function open(canvas) {
  const S = openGL(canvas), gl = S.gl; await sizePixels(gl);
  const P = openPixelsGL(gl), G = await openGPU();
  const glWay = (k) => ({ frame: () => { S.clear(); S.ways[k](); }, wait: () => { S.wait(); }, picture: () => S.picture(S.ways[k]) });
  const ways = { 'gl.empty': glWay('empty'), 'gl.now': glWay('now'), 'gl.blocks': glWay('blocks'), 'gl.px': P.px, 'gl.pxM': P.pxM };
  for (const k of Object.keys(G.ways)) ways['gpu.' + k] = G.ways[k];
  return { S, G, P, ways, size: [PW, PH] };
}

export async function run(canvas, { rounds = 8, ms = 220, progress = () => {} } = {}) {
  progress(0, 'Getting ready');
  await inView();
  const fps = await refresh(), { S, G, P, ways, size } = await open(canvas), names = Object.keys(ways), got = Object.fromEntries(names.map((k) => [k, []])), same = {};
  let lost = ''; canvas.addEventListener('webglcontextlost', () => { lost = 'WebGL'; }); G.dev.lost.then((i) => { lost ||= `WebGPU (${i.reason}: ${i.message})`; });
  const errs = []; G.dev.onuncapturederror = (e) => errs.push(e.error.message);
  const ref = { calls: await ways['gl.now'].picture(), px: await ways['gl.px'].picture() };
  for (const k of names) if (!/empty$|gl\.now|gl\.px$/.test(k)) same[k] = differ(/\.px/.test(k) ? ref.px : ref.calls, await ways[k].picture());
  const err = S.gl.getError(); if (err) throw new Error('WebGL error ' + err);
  if (errs.length) throw new Error('WebGPU: ' + errs[0]);
  const quickest = () => Math.min(...Array.from({ length: 6 }, cpuProbe)), probe = [quickest()];
  for (const k of names) { await block(ways[k], 300, 1); await sleep(0); }
  for (let r = 0; r < rounds; r++) {
    for (let i = 0; i < names.length; i++) {
      const k = names[(i + r) % names.length]; let one, row, hid;
      do {
        hid = false; const h = () => { if (document.hidden) hid = true; }; document.addEventListener('visibilitychange', h);
        await inView(); one = await block(ways[k], ms, 1); await sleep(0); row = await block(ways[k], ms, 4); await sleep(0);
        document.removeEventListener('visibilitychange', h);
      } while (hid);
      if (lost) throw new Error(`The browser dropped the graphics: ${lost}`);
      got[k].push({ one: one.ms, page: one.page, row: row.ms });
      progress((r * names.length + i + 1) / (rounds * names.length), `Round ${r + 1} of ${rounds}`);
    }
  }
  probe.push(quickest());
  progress(1, 'Compiling');
  const cg = [], cw = []; for (let k = 0; k < 3; k++) { cg.push(P.compile()); await sleep(0); cw.push(await G.compile()); await sleep(0); }
  const compile = { gl: median(cg), gpu: median(cw) };
  const gpuMs = await G.gpuTime(), dbg = S.gl.getExtension('WEBGL_debug_renderer_info'), gpu = String(S.gl.getParameter(dbg ? dbg.UNMASKED_RENDERER_WEBGL : S.gl.RENDERER));
  if (errs.length) throw new Error('WebGPU: ' + errs[0]);
  S.gl.getExtension('WEBGL_lose_context')?.loseContext(); G.dev.destroy();
  const ways2 = sums(got);
  return { ways: ways2, verdict: judge(ways2, compile), size, rounds, fps, probe, same, gpu, gpuMs, compile, has: G.has, info: G.info, limits: G.limits };
}

const WAY = { 'gl.now': 'WebGL, as now', 'gl.blocks': 'WebGL, best found', 'gpu.port': 'WebGPU, same draws', 'gpu.base': 'WebGPU, shared buffers', 'gpu.bundle': 'WebGPU, recorded', 'gpu.fixed': 'WebGPU, recorded, fixed', 'gl.px': 'WebGL, 32-bit', 'gl.pxM': 'WebGL, mediump', 'gpu.px': 'WebGPU, 32-bit', 'gpu.pxH': 'WebGPU, 16-bit', 'gl.empty': 'Empty, WebGL', 'gpu.empty': 'Empty, WebGPU' };
const f2 = (v) => (Number.isFinite(v) ? v.toFixed(2) : '-');
export function show(el, r) {
  const notes = [], v = r.verdict;
  if (r.fps < 50) notes.push(`The display runs at ${r.fps} frames a second here. If Low Power Mode is on, turn it off and run again.`);
  const off = Object.entries(r.same).filter(([, d]) => d > 0.01); if (off.length) notes.push(`The pictures differ (${off.map(([k, d]) => `${WAY[k]} ${(d * 100).toFixed(1)}%`).join(', ')}), so don't trust these times.`);
  if (!r.has.includes('shader-f16')) notes.push('This device has no 16-bit shader maths in WebGPU.');
  const line = (k) => { const w = r.ways[k]; return w ? `<tr><th>${WAY[k]}</th><td>${f2(w.net ?? w.one)}</td><td>${f2(w.netRow ?? w.row)}</td><td>${w.saves ? f2(Math.min(w.saves.by, w.savesRow.by)) : ''}</td></tr>` : ''; };
  const head = '<thead><tr><th>ms a frame</th><td>Alone</td><td>In a row</td><td>Saves on now</td></tr></thead>', keys = Object.keys(WAY);
  el.innerHTML = `<h2 class="${v.calls || v.compile ? 'yes' : 'no'}">${v.calls || v.compile ? 'WebGPU could be worth it here' : 'Not worth a port here'}</h2>
    <p class="save"><b>${f2(v.lead)} ms</b> a frame quicker than the best WebGL <span>needs ${BAR.calls} ms</span></p>
    <p>A big shader compiles in ${Math.round(r.compile.gpu)} ms against WebGL's ${Math.round(r.compile.gl)}. <span class="dim">Needs half or less.</span></p>
    <table>${head}<tbody>${keys.filter((k) => !/px|empty/.test(k)).map(line).join('')}</tbody></table>
    <table>${head}<tbody>${keys.filter((k) => /px/.test(k)).map(line).join('')}</tbody></table>
    <p class="dim">An empty frame is taken off each time: ${f2(r.ways['gl.empty'].one)} ms in WebGL, ${f2(r.ways['gpu.empty'].one)} in WebGPU.${r.gpuMs ? ` The graphics chip's own work for the recorded frame: ${f2(r.gpuMs)} ms.` : ''}</p>
    ${notes.map((n) => `<p class="note">${n}</p>`).join('')}`;
}

if (typeof document !== 'undefined' && document.getElementById('gputest')) {
  const $ = (id) => document.getElementById(id), go = $('go');
  go.onclick = async () => {
    go.disabled = true; go.textContent = 'Running'; $('out').innerHTML = ''; $('sent').textContent = ''; $('bar').hidden = false;
    let lock = null; try { lock = await navigator.wakeLock?.request('screen'); } catch { /* (refused) */ }
    try {
      const r = await run(document.createElement('canvas'), { progress: (k, what) => { $('fill').style.transform = `scaleX(${k})`; $('step').textContent = what; } });
      window.gpuResult = r; show($('out'), r); $('sent').textContent = await sendResult(r, 'gpu');
    } catch (e) { $('out').innerHTML = '<h2 class="no">The test stopped</h2><p id="why"></p>'; $('why').textContent = e.message; window.gpuResult = { error: e.message }; }
    lock?.release?.(); $('bar').hidden = true; $('step').textContent = ''; go.disabled = false; go.textContent = 'Run again';
  };
}
