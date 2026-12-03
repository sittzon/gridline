// An airship over the battlefield (AIRSHIP): a 110 m rigid airship patrolling high over the map on a wide figure 8 -
// out over one side, back across the middle, out over the other - as an observation ship would loiter, out of reach of
// anything that flies in the battle. Scenery only: where it is comes from the map and the server's clock (airshipAt),
// so every client draws it in the same place; nothing collides with it, the server never thinks about it.

// alt: its height over the map's middle ground (alpine: over the peaks); a: the figure 8's half-length, b: each loop's
// width (m); off: how far its middle may sit from the map's (from the seed); speed (m/s); bank: how far it leans into the turn (radians);
// biomes: where it flies (not the archipelago's, whose sky the carriers' jets have)
export const AIRSHIP = { alt: 240, altAlpine: 330, a: 520, b: 620, off: 100, speed: 9, bank: 0.07, L: 110, biomes: new Set(['countryside', 'desert', 'alpineSummer', 'alpineWinter']) };

// the map's course: the figure 8's middle, how it's turned, which way round it goes and where along it the clock starts,
// all from the seed. -> null (not here), or { ang, cx, cz, y, dir, phase (m along it), len (m a lap), T (s a lap), cum
// (the length along it at each of N steps of its angle: so it goes at an even pace) }
export function airshipCourse(map) {
  const A = AIRSHIP;
  if (!A.biomes.has(map.biome) || !map.size) return null;
  const s = map.seed ?? 0, h = (k) => { const v = Math.sin(s * 12.9898 + k * 78.233) * 43758.5453; return v - Math.floor(v); };
  const ang = h(1) * Math.PI, r = h(2) * A.off, q = h(4) * Math.PI * 2;
  const y = (/^alpine/.test(map.biome) ? A.altAlpine : A.alt) + (map.heightAt ? map.heightAt(0, 0) : 0) * 0.5;
  const N = 720, cum = new Float64Array(N + 1);   // (the length along it at each step of its angle)
  for (let i = 0; i < N; i++) { const th = (i + 0.5) / N * Math.PI * 2; cum[i + 1] = cum[i] + Math.hypot(A.a * Math.sin(th), A.b * Math.cos(2 * th)) * (Math.PI * 2 / N); }
  const len = cum[N];
  return { ang, cx: Math.cos(q) * r, cz: Math.sin(q) * r, y, dir: h(5) < 0.5 ? 1 : -1, phase: h(3) * len, len, T: len / A.speed, cum };
}

// t s into the server's clock -> { x, y, z, yaw (its nose the way it flies: -Z forward), pitch, roll (leaning into the
// turn, and a gentle bob) }
export function airshipAt(C, t, out = {}) {
  const A = AIRSHIP, N = C.cum.length - 1;
  // how far along it, then its angle there (looked up in cum: an even pace); k its angle's rate there
  const d = ((C.phase + C.dir * A.speed * t) % C.len + C.len) % C.len;
  let lo = 0, hi = N;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (C.cum[m] <= d) lo = m; else hi = m; }
  const th = (lo + (d - C.cum[lo]) / (C.cum[lo + 1] - C.cum[lo])) / N * Math.PI * 2;
  const c = Math.cos(th), s = Math.sin(th), c2 = Math.cos(2 * th), s2 = Math.sin(2 * th);
  const k = C.dir * A.speed / Math.hypot(A.a * s, A.b * c2);
  const ca = Math.cos(C.ang), sa = Math.sin(C.ang);
  // the figure 8 (a lemniscate of Gerono): x = a cos, z = b/2 sin 2; its velocity and acceleration along it
  const ex = A.a * c, ez = A.b / 2 * s2, vx = -A.a * s * k, vz = A.b * c2 * k, ax = -A.a * c * k * k, az = -2 * A.b * s2 * k * k;
  out.x = C.cx + ca * ex - sa * ez; out.z = C.cz + sa * ex + ca * ez;
  const dx = ca * vx - sa * vz, dz = sa * vx + ca * vz;
  out.y = C.y + Math.sin(t * 0.07) * 4;
  out.yaw = Math.atan2(-dx, -dz);   // (mat4.compose's: local -Z along (dx, dz))
  out.pitch = Math.sin(t * 0.11) * 0.012;
  // leaning into the turn: which way it turns (the cross of velocity and acceleration) and how hard (the curvature,
  // easing out to level through the crossing in the middle)
  const cross = vx * az - vz * ax, v = Math.hypot(vx, vz), curv = cross / (v * v * v);
  out.roll = -A.bank * Math.max(-1, Math.min(1, curv * 300)) + Math.sin(t * 0.09 + 1) * 0.01;
  return out;
}
