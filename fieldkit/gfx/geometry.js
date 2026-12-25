// Unit primitives for instanced drawing: interleaved pos3 normal3 vertices and u16 indices, each in a unit box
// centred on the origin (round ones revolved about Z by lathe()).
export function cubeGeometry() {
  const faces = [
    [[1, 0, 0], [0, 0, -1], [0, 1, 0]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]],
    [[0, 1, 0], [1, 0, 0], [0, 0, -1]], [[0, -1, 0], [1, 0, 0], [0, 0, 1]],
    [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [-1, 0, 0], [0, 1, 0]],
  ];
  const v = [], idx = [];
  faces.forEach(([n, u, w], f) => {
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      v.push((n[0] + u[0] * a + w[0] * b) * 0.5, (n[1] + u[1] * a + w[1] * b) * 0.5, (n[2] + u[2] * a + w[2] * b) * 0.5, n[0], n[1], n[2]);
    }
    const o = f * 4; idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
  });
  return { verts: new Float32Array(v), idx: new Uint16Array(idx) };
}

// The cube's three faces on its + sides, as a drawing that never shows the others needs them: of a box no more than three
// faces are turned to an eye or a light, and a vertex shader can turn this corner to whichever they are (mirrored on each
// axis; two axes swapped where that reverses the winding), so a box costs half the triangles and vertices, the picture
// the same. shared: its 7 corners once each, the normals left out of it (a depth pass), else 4 a face (12)
export function cornerGeometry(shared = false) {
  const h = 0.5, faces = [[[h, -h, -h], [h, h, -h], [h, h, h], [h, -h, h]], [[-h, h, -h], [-h, h, h], [h, h, h], [h, h, -h]], [[-h, -h, h], [h, -h, h], [h, h, h], [-h, h, h]]];
  const v = [], idx = [], at = new Map();
  faces.forEach((f, k) => {
    const o = f.map((p) => {
      const key = p.join();
      if (shared && at.has(key)) return at.get(key);
      const i = v.length / 6; at.set(key, i);
      v.push(...p, ...(shared ? [0, 1, 0] : [0, 1, 2].map((q) => (q === k ? 1 : 0))));
      return i;
    });
    idx.push(o[0], o[1], o[2], o[0], o[2], o[3]);
  });
  return { verts: new Float32Array(v), idx: new Uint16Array(idx) };
}

// round primitives: vertex = pos3 normal3
export function lathe(profile, seg) {
  // profile: [[r, z, nr, nz], ...] revolved around Z
  const v = [], idx = [];
  const rows = profile.length;
  for (const [r, z, nr, nz] of profile) for (let i = 0; i <= seg; i++) {
    const a = (i / seg) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
    v.push(c * r, s * r, z, c * nr, s * nr, nz);
  }
  // (none without area: two rows in one place - a corner, there twice for its two normals - and a row at the axis had
  // given a cylinder 72 of its 120 triangles)
  for (let j = 0; j < rows - 1; j++) {
    const [r0, z0] = profile[j], [r1, z1] = profile[j + 1];
    if (r0 === r1 && z0 === z1) continue;
    for (let i = 0; i < seg; i++) {
      const a = j * (seg + 1) + i, b = a + seg + 1;   // counter-clockwise seen from outside (front faces survive back-face culling)
      if (r0 > 1e-9) idx.push(a, a + 1, b);
      if (r1 > 1e-9) idx.push(a + 1, b + 1, b);
    }
  }
  return { verts: new Float32Array(v), idx: new Uint16Array(idx) };
}
export function cylGeometry(seg = 12) {
  return lathe([[0, -0.5, 0, -1], [0.5, -0.5, 0, -1], [0.5, -0.5, 1, 0], [0.5, 0.5, 1, 0], [0.5, 0.5, 0, 1], [0, 0.5, 0, 1]], seg);
}
export function sphereGeometry(seg = 14, rings = 9) {
  const p = [];
  for (let j = 0; j <= rings; j++) { const t = -Math.PI / 2 + (j / rings) * Math.PI; p.push([Math.cos(t) * 0.5, Math.sin(t) * 0.5, Math.cos(t), Math.sin(t)]); }
  return lathe(p, seg);
}
export function capsuleGeometry(seg = 10, rings = 4) {
  // straight middle from z=-0.25..0.25, squashed hemispheres to +-0.5
  const p = [];
  for (let j = 0; j <= rings; j++) { const t = -Math.PI / 2 + (j / rings) * (Math.PI / 2); p.push([Math.cos(t) * 0.5, -0.25 + Math.sin(t) * 0.25, Math.cos(t), Math.sin(t) * 0.5]); }
  for (let j = 0; j <= rings; j++) { const t = (j / rings) * (Math.PI / 2); p.push([Math.cos(t) * 0.5, 0.25 + Math.sin(t) * 0.25, Math.cos(t), Math.sin(t) * 0.5]); }
  return lathe(p, seg);
}
export function domeGeometry(seg = 14, rings = 6) {
  // hemisphere bulging toward +Z with a flat base at z=-0.5 (base radius 0.5, height 1)
  const p = [[0, -0.5, 0, -1], [0.5, -0.5, 0, -1]];
  for (let j = 0; j <= rings; j++) { const t = (j / rings) * (Math.PI / 2); p.push([Math.cos(t) * 0.5, -0.5 + Math.sin(t), Math.cos(t), Math.sin(t) * 0.5]); }
  return lathe(p, seg);
}
// rounded-box "pillow" (superellipsoid) for individual sandbags: flat-ish faces, soft rounded edges, in a unit cube
export function pillowGeometry(seg = 12, rings = 8, e = 0.5) {
  const verts = [], idx = [];
  const sp = (c, k) => Math.sign(c) * Math.pow(Math.abs(c), k);
  for (let j = 0; j <= rings; j++) {
    const v = -Math.PI / 2 + (j / rings) * Math.PI;
    for (let i = 0; i <= seg; i++) {
      const u = (i / seg) * Math.PI * 2;
      const x = 0.5 * sp(Math.cos(v), e) * sp(Math.cos(u), e), y = 0.5 * sp(Math.sin(v), e), z = 0.5 * sp(Math.cos(v), e) * sp(Math.sin(u), e);
      const k = 2 / e - 1, g = (c) => Math.sign(c) * Math.pow(Math.abs(2 * c), k);   // gradient of |2x|^(2/e) + ...
      let nx = g(x), ny = g(y), nz = g(z); const l = Math.hypot(nx, ny, nz) || 1;
      verts.push(x, y, z, nx / l, ny / l, nz / l);
    }
  }
  for (let j = 0; j < rings; j++) for (let i = 0; i < seg; i++) {
    const a = j * (seg + 1) + i, b = a + seg + 1;
    idx.push(a, b, a + 1, a + 1, b, b + 1);
  }
  return { verts: new Float32Array(verts), idx: new Uint16Array(idx) };
}
