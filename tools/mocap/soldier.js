// The game's soldier drawn on the desk's 3D view: a class from public/models/characters.* (its middle level, skinned
// to the body bones; the half-size albedo) on a WebGL2 canvas laid over the view's, posed by a retargeted clip's frame
// (retarget.js: per bone the offset from rest, location then a quaternion w x y z; world = parent x rest local x it),
// seen from the view's own camera (view3d.js `cam`). Plain lighting: enough to judge a pose, not the game's look.

// the manifest and the bin, once: { manifest, bin }
let files = null;
export function loadCharacterFiles(base = 'models/') {
  files ||= Promise.all([fetch(base + 'characters.json').then((r) => { if (!r.ok) throw new Error('characters.json ' + r.status); return r.json(); }),
    fetch(base + 'characters.bin').then((r) => { if (!r.ok) throw new Error('characters.bin ' + r.status); return r.arrayBuffer(); })])
    .then(([manifest, bin]) => ({ manifest, bin, base }));
  return files;
}
// a class's skeleton as retarget.js takes it ({ bones: [{ name, parent, local, invBind }] })
export const defOf = (manifest, cls) => ({ name: cls, bones: manifest.classes[cls].bones.map((b) => ({ name: b.name, parent: b.parent, local: Float32Array.from(b.local), invBind: Float32Array.from(b.invBind) })) });

const VS = `#version 300 es
in vec3 aPos; in vec4 aNrm; in vec2 aUv; in uvec4 aJ; in vec4 aW;
uniform mat4 uBones[80];
uniform vec3 uEye, uRt, uUp, uFw; uniform vec2 uK;
out vec3 vN; out vec2 vUv; out vec3 vD;
void main() {
  mat4 S = uBones[aJ.x] * aW.x + uBones[aJ.y] * aW.y + uBones[aJ.z] * aW.z + uBones[aJ.w] * aW.w;
  vec3 p = (S * vec4(aPos, 1.0)).xyz;
  vN = mat3(S) * aNrm.xyz; vUv = aUv;
  vec3 d = p - uEye; vD = d;
  float z = dot(d, uFw), n = 0.05, f = 200.0;
  gl_Position = vec4(dot(d, uRt) * uK.x, dot(d, uUp) * uK.y, (z * (f + n) - 2.0 * f * n) / (f - n), z);
}`;
const FS = `#version 300 es
precision highp float;
in vec3 vN; in vec2 vUv; in vec3 vD;
uniform sampler2D uAlb; uniform float uAlpha; uniform vec3 uTint;
out vec4 o;
void main() {
  vec3 n = normalize(vN), v = normalize(-vD);
  if (dot(n, v) < 0.0) n = -n;
  vec3 a = texture(uAlb, vUv).rgb * uTint;
  float key = max(0.0, dot(n, normalize(vec3(0.4, 0.85, 0.35)))), fill = max(0.0, dot(n, normalize(vec3(-0.5, 0.3, -0.6))));
  float rim = pow(1.0 - max(0.0, dot(n, v)), 3.0);
  vec3 c = a * (0.28 + 0.75 * key + 0.25 * fill) + rim * 0.18;
  o = vec4(pow(c, vec3(1.0 / 1.15)) * uAlpha, uAlpha);
}`;

export class SoldierView {
  constructor(canvas) {
    this.cv = canvas;
    const gl = this.gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: true });
    if (!gl) { this.error = 'no WebGL2'; return; }
    const sh = (t, src) => { const s = gl.createShader(t); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
    const p = this.prog = gl.createProgram();
    gl.attachShader(p, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FS));
    for (const [i, n] of ['aPos', 'aNrm', 'aUv', 'aJ', 'aW'].entries()) gl.bindAttribLocation(p, i, n);
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    this.u = Object.fromEntries(['uBones', 'uEye', 'uRt', 'uUp', 'uFw', 'uK', 'uAlb', 'uAlpha', 'uTint'].map((n) => [n, gl.getUniformLocation(p, n)]));
    this.mesh = null; this.cls = null; this.alpha = 1;
  }

  // the class to draw (loaded once per class)
  async use(cls) {
    if (this.error || this.cls === cls) return;
    const { manifest, bin, base } = await loadCharacterFiles(), c = manifest.classes[cls];
    if (!c) throw new Error('no class ' + cls);
    if (c.bones.length > 80) throw new Error('too many bones');
    const gl = this.gl, L = c.lods[Math.min(1, c.lods.length - 1)];
    const img = await new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => rej(new Error('albedo')); im.src = base + (c.albedoSmall || c.albedo); });
    const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
    const vb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, new Uint8Array(bin, L.vo, L.vc * 32), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 32, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.BYTE, true, 32, 12);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 2, gl.UNSIGNED_SHORT, true, 32, 20);
    gl.enableVertexAttribArray(3); gl.vertexAttribIPointer(3, 4, gl.UNSIGNED_BYTE, 32, 24);
    gl.enableVertexAttribArray(4); gl.vertexAttribPointer(4, 4, gl.UNSIGNED_BYTE, true, 32, 28);
    const ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, L.u32 ? new Uint32Array(bin, L.io, L.ic) : new Uint16Array(bin, L.io, L.ic), gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    if (this.mesh) { gl.deleteVertexArray(this.mesh.vao); gl.deleteBuffer(this.mesh.vb); gl.deleteBuffer(this.mesh.ib); gl.deleteTexture(this.mesh.tex); }
    this.mesh = { vao, vb, ib, tex, count: L.ic, type: L.u32 ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT, def: defOf(manifest, cls) };
    this.pal = new Float32Array(c.bones.length * 16);
    this.cls = cls;
  }

  clear() { if (this.gl) { this.fit(); this.gl.clearColor(0, 0, 0, 0); this.gl.clear(this.gl.COLOR_BUFFER_BIT | this.gl.DEPTH_BUFFER_BIT); } }
  fit() {
    const b = this.cv.getBoundingClientRect(), dpr = devicePixelRatio || 1, W = Math.round(b.width * dpr), H = Math.round(b.height * dpr);
    if (this.cv.width !== W || this.cv.height !== H) { this.cv.width = W; this.cv.height = H; }
    return [W, H];
  }

  // one frame of a clip (data: per frame per bone [x y z w qx qy qz]) at root (column-major 4x4: character space to the
  // world), from the view's camera { eye, rt, up, fw, F, W, H }
  draw(cam, clip, frame, root, { tint = [1, 1, 1] } = {}) {
    this.clear();
    if (!this.mesh || !cam || !clip) return;
    const gl = this.gl, [W, H] = this.fit(), m = this.mesh, bones = m.def.bones, nb = bones.length, d = clip.data, o0 = frame * nb * 7;
    const world = this.world ||= [];
    for (let i = 0; i < nb; i++) {
      const o = o0 + i * 7, T = trs(d[o + 3], d[o + 4], d[o + 5], d[o + 6], d[o], d[o + 1], d[o + 2]);
      world[i] = mul(bones[i].parent < 0 ? root : world[bones[i].parent], mul(bones[i].local, T));
      this.pal.set(mul(world[i], bones[i].invBind), i * 16);
    }
    gl.viewport(0, 0, W, H);
    gl.enable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(this.prog);
    gl.uniformMatrix4fv(this.u.uBones, false, this.pal);
    gl.uniform3fv(this.u.uEye, cam.eye); gl.uniform3fv(this.u.uRt, cam.rt); gl.uniform3fv(this.u.uUp, cam.up); gl.uniform3fv(this.u.uFw, cam.fw);
    gl.uniform2f(this.u.uK, (2 * cam.F) / cam.W, (2 * cam.F) / cam.H);
    gl.uniform1f(this.u.uAlpha, this.alpha); gl.uniform3fv(this.u.uTint, tint);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, m.tex); gl.uniform1i(this.u.uAlb, 0);
    gl.bindVertexArray(m.vao);
    if (this.alpha < 1) { gl.colorMask(false, false, false, false); gl.drawElements(gl.TRIANGLES, m.count, m.type, 0); gl.colorMask(true, true, true, true); gl.depthFunc(gl.LEQUAL); }   // (see-through: its nearest surface only)
    gl.drawElements(gl.TRIANGLES, m.count, m.type, 0);
    gl.depthFunc(gl.LESS);
    gl.bindVertexArray(null);
  }
}

// column-major 4x4s
function mul(a, b) {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
  return o;
}
function trs(w, x, y, z, tx, ty, tz) {
  const n = Math.hypot(w, x, y, z) || 1; w /= n; x /= n; y /= n; z /= n;
  return Float32Array.from([1 - 2 * (y * y + z * z), 2 * (x * y + w * z), 2 * (x * z - w * y), 0,
    2 * (x * y - w * z), 1 - 2 * (x * x + z * z), 2 * (y * z + w * x), 0,
    2 * (x * z + w * y), 2 * (y * z - w * x), 1 - 2 * (x * x + y * y), 0, tx, ty, tz, 1]);
}
