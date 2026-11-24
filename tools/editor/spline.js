// Catmull-Rom through a road's control points, sampled every ~2 m, ending exactly on the last (as the generator's).
// The model lays new roads with it and the editor's page draws a road being dragged with it, so both agree.
export function spline(ctrl) {
  const cr = (a0, a1, a2, a3, t) => 0.5 * (2 * a1 + (-a0 + a2) * t + (2 * a0 - 5 * a1 + 4 * a2 - a3) * t * t + (-a0 + 3 * a1 - 3 * a2 + a3) * t * t * t);
  const pts = [];
  for (let i = 0; i < ctrl.length - 1; i++) {
    const c0 = ctrl[Math.max(0, i - 1)], c1 = ctrl[i], c2 = ctrl[i + 1], c3 = ctrl[Math.min(ctrl.length - 1, i + 2)];
    const n = Math.max(2, Math.ceil(Math.hypot(c2[0] - c1[0], c2[1] - c1[1]) / 2));
    for (let k = 0; k < n; k++) { const t = k / n; pts.push([cr(c0[0], c1[0], c2[0], c3[0], t), cr(c0[1], c1[1], c2[1], c3[1], t)]); }
  }
  pts.push(ctrl[ctrl.length - 1].slice());
  return pts;
}
