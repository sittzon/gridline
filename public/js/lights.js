import { smoothstep } from '../../fieldkit/core/math.js';

// Which lights the picture gets, `cap` at most: those marked `keep` (the player's own beam, his vehicle's), then flashes, then the lamps
// that show most. Only what reaches into the view: any light at all, even one that lights nothing in it, puts the ground into its variant
// with the lamps and every lit pixel through the light grid, ~6% of a frame at a phone's size - and in a fight guns go off behind the
// player all the time.
export function selectLights(lights, flashes, cap, cam, aspect) {
  const selected = lights.filter((light) => light.keep).slice(0, cap);
  // Reserve flash slots even between shots so the same lamps stay lit when firing.
  const flashBudget = cap >= 12 ? 4 : 2;
  const budget = cap - selected.length - flashBudget;

  const [ex, ey, ez] = cam.pos;
  const cp = Math.cos(cam.pitch);
  const fx = -Math.sin(cam.yaw) * cp, fy = Math.sin(cam.pitch), fz = -Math.cos(cam.yaw) * cp;
  // The cone around the view's diagonal contains the whole viewport at any camera roll.
  const tan = Math.tan(cam.fov * 0.5) * Math.hypot(1, aspect);
  const cos = 1 / Math.hypot(1, tan), sin = tan * cos;
  // how far a light's reach comes into the view (m; 0 or less: not at all), its distance left in `distance`
  let distance = 0;
  const reach = (light) => {
    const dx = light.x - ex, dy = light.y - ey, dz = light.z - ez;
    const dist2 = dx * dx + dy * dy + dz * dz;
    const depth = dx * fx + dy * fy + dz * fz;
    if (depth <= -light.r) return 0;
    const side = Math.sqrt(Math.max(0, dist2 - depth * depth));
    distance = Math.sqrt(dist2);
    const outside = depth * cos + side * sin < 0 ? distance : side * cos - depth * sin;
    return light.r - outside;
  };

  // The flashes: those whose light comes nearest the eye, the newest first among equals
  const shown = [];
  for (let i = flashes.length - 1; i >= 0; i--) if (reach(flashes[i]) > 0) { flashes[i].score = distance - flashes[i].r; shown.push(flashes[i]); }
  const flashCount = Math.min(flashBudget, cap - selected.length);
  if (shown.length > flashCount) shown.sort((a, b) => a.score - b.score);
  for (let i = 0; i < Math.min(flashCount, shown.length); i++) selected.push(shown[i]);
  if (budget <= 0 || !lights.length) return selected;

  const candidates = [];
  for (const light of lights) {
    if (light.keep) continue;
    const overlap = reach(light);
    if (overlap <= 0) continue;
    // A light grazing the view only contributes its faint outer falloff. Let it
    // drop down the list smoothly as it leaves, so it can't displace a visible lamp.
    const edge = Math.min(1, overlap / 4);
    light.viewWeight = smoothstep(0, 1, edge);
    light.score = distance - (light.dir ? 0 : light.r * 0.25) + 4 * (1 / edge - 1);
    candidates.push(light);
  }
  candidates.sort((a, b) => a.score - b.score);
  const cut = candidates[budget]?.score ?? Infinity;
  for (let i = 0; i < Math.min(budget, candidates.length); i++) {
    const light = candidates[i];
    light.i = (light.i0 ?? light.i) * light.viewWeight * smoothstep(0, 8, cut - light.score);
    if (light.i > 0.002) selected.push(light);
  }
  return selected;
}

export function stampLightGrid(grid, bit, x, z, r, cellSize) {
  r += 0.01;   // cover rounding at the CPU/GPU boundary
  const r2 = r * r;
  const cell = (v) => Math.min(7, Math.max(0, Math.floor(v / cellSize)));
  const x0 = cell(x - r), x1 = cell(x + r), z0 = cell(z - r), z1 = cell(z + r);
  // The shader clamps to the grid, so the outer cells extend to infinity on their outer edges.
  for (let cz = z0; cz <= z1; cz++) {
    const dz = Math.max(0, cz > 0 ? cz * cellSize - z : 0, cz < 7 ? z - (cz + 1) * cellSize : 0);
    for (let cx = x0; cx <= x1; cx++) {
      const dx = Math.max(0, cx > 0 ? cx * cellSize - x : 0, cx < 7 ? x - (cx + 1) * cellSize : 0);
      if (dx * dx + dz * dz <= r2) grid[cz * 8 + cx] |= bit;
    }
  }
}
