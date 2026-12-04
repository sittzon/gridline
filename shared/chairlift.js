// A chairlift on the alpine winter maps (CHAIRLIFT): beside the ski jump past the skirt, from a valley station below its
// landing hill up the mountainside to a top station over its start - steel towers carrying the haul rope, chairs going
// up one side and coming down the other. Scenery only, out of anyone's reach: the clients work it out from the map and
// the ski jump's site (chairliftSite) and move the chairs on the server's clock (chairAt), so every client sees the
// same; nothing collides with it.

import { drawnGround } from './skirt.js';
import { SKIJUMP } from './skijump.js';

// sides: where across the ski jump's hill (m to its right; its masts stand at +-24, its judges at +28) the line may run; foot / head: where its stations stand along
// the hill (m from the inrun's top: down the hill past the landing, up the hill behind the start); span: the most
// between towers; tower: a tower's height over the ground; clear: how far a hanging chair's seat keeps over the snow;
// gauge: the ropes' half spacing; hang: the seat under the rope; spacing: between chairs; speed: the rope's (m/s);
// station: the rope's height in a station (its wheel; the chairs turn round it under the shed's roof); out: how far past
// where anyone can go (hardBound) all of it stays
export const CHAIRLIFT = { sides: [-52, -70, 52, 70], foot: SKIJUMP.run + 85, head: -30, span: 38, tower: 9, clear: 3, gauge: 2.4, hang: 2.6, spacing: 16, speed: 2.4, station: 7, out: 22 };

// jump: skijumpSite's. -> null (none), or { pts: [{ x, y (the rope's height), z, g (the ground) }] from the valley station
// to the top one (towers between), len (m along the line in plan), cum (each point's distance in plan), dx, dz (the
// way up the line in plan), N (chairs a rope) }
export function chairliftSite(map, jump) {
  if (!jump || !map.skirt) return null;
  const C = CHAIRLIFT, E = map.half + map.skirt.width;
  let mean = 0, n0 = 0;
  for (let u = -E; u < E; u += 10) for (const [x, z] of [[u, -E], [E, u], [-u, E], [-E, -u]]) { mean += map.heightAt(x, z); n0++; }
  mean /= n0;
  const g = (x, z) => drawnGround(map, x, z, mean);
  const at = (u, v) => [jump.x + jump.dx * u + jump.dz * v, jump.z + jump.dz * u - jump.dx * v];
  // a line from (x0, z0) up to (x1, z1): towers every `span` m, raised where a chair hanging under either rope would come
  // near the snow between them (a span ending at a station, which stays put, lifts its tower by the shortfall over how
  // far along the span it is)
  const build = (x0, z0, x1, z1) => {
    const len = Math.hypot(x1 - x0, z1 - z0), n = Math.max(2, Math.ceil(len / C.span)), rx = (z1 - z0) / len, rz = -(x1 - x0) / len;
    const pts = [];
    for (let i = 0; i <= n; i++) { const t = i / n, x = x0 + (x1 - x0) * t, z = z0 + (z1 - z0) * t, gg = g(x, z); pts.push({ x, z, g: gg, y: gg + (i === 0 || i === n ? C.station : C.tower) }); }
    for (let pass = 0; pass < 40; pass++) {
      let moved = false;
      for (let i = 0; i < n; i++) {
        const a = pts[i], b = pts[i + 1], fa = i === 0, fb = i + 1 === n;
        let lift = 0;
        for (let k = 1; k < 16; k++) {
          const t = k / 16, px = a.x + (b.x - a.x) * t, pz = a.z + (b.z - a.z) * t, gg = Math.max(g(px + rx * C.gauge, pz + rz * C.gauge), g(px - rx * C.gauge, pz - rz * C.gauge)), seat = a.y + (b.y - a.y) * t - C.hang - 0.5, need = gg + C.clear - seat;
          if (need > 0.01) lift = Math.max(lift, fa ? need / t : fb ? need / (1 - t) : need);
        }
        if (lift > 0.01) { if (!fa) a.y += Math.min(lift, 40); if (!fb) b.y += Math.min(lift, 40); moved = true; }
      }
      if (!moved) break;
    }
    return { pts, len, x0, z0, x1, z1, tall: Math.max(...pts.slice(1, -1).map((p) => p.y - p.g)) };
  };
  // to either side of the jump's hill (clear of its floodlight masts and judges' tower): the top station on the highest
  // ground in reach behind the jump's start, the valley one below its landing (the lower end the valley station either
  // way); the side whose tallest tower is lowest (not across a gully), then the one that climbs most
  let best = null;
  for (const v of C.sides) {
    let head = C.head, hiG = -Infinity;
    for (let u = C.head - 100; u <= C.head + 30; u += 5) { const [x, z] = at(u, v), h = g(x, z); if (h > hiG) { hiG = h; head = u; } }
    // (its stations and towers out of everyone's reach: the end nearer the map pulled in along the line till it is)
    let foot = C.foot;
    const reach = (u) => { const [x, z] = at(u, v); return Math.max(Math.abs(x), Math.abs(z)) - C.out - (map.hardBound ?? E); };
    while (foot > head + 60 && reach(foot) < 0) foot -= 5;
    if (reach(foot) < 0 || reach(head) < 0) continue;
    const [ax, az] = at(foot, v), [bx, bz] = at(head, v), ga = g(ax, az), gb = g(bx, bz);
    const L = ga <= gb ? build(ax, az, bx, bz) : build(bx, bz, ax, az), score = L.tall - Math.abs(gb - ga) * 0.05;
    if (!best || score < best.score) { best = L; best.score = score; }
  }
  if (!best) return null;
  const { pts, len, x0, z0, x1, z1 } = best;
  const cum = pts.map((p, i) => (i ? Math.hypot(p.x - pts[i - 1].x, p.z - pts[i - 1].z) : 0));
  for (let i = 1; i < cum.length; i++) cum[i] += cum[i - 1];
  return { pts, len, cum, dx: (x1 - x0) / len, dz: (z1 - z0) / len, N: Math.floor(2 * len / C.spacing) };
}

// chair k (0 .. 2N-1, alternating ropes as it goes round) t s into the server's clock -> { x, y (the seat), z, yaw
// (mat4.compose's: facing the way it travels) }. Up the right-hand rope (looking up the line), down the left; each
// turns round its station's wheel at the ends
export function chairAt(L, k, t, o = {}) {
  const C = CHAIRLIFT, loop = 2 * L.len + 2 * Math.PI * C.gauge;
  let s = ((k * C.spacing + t * C.speed) % loop + loop) % loop;
  const rx = L.dz, rz = -L.dx;   // (right of the way up, in plan)
  const along = (d) => {   // the rope's point d m up the line in plan
    let i = 0;
    while (i < L.cum.length - 2 && L.cum[i + 1] < d) i++;
    const a = L.pts[i], b = L.pts[i + 1], f = Math.max(0, Math.min(1, (d - L.cum[i]) / (L.cum[i + 1] - L.cum[i])));
    return [a.x + (b.x - a.x) * f, a.y + (b.y - a.y) * f, a.z + (b.z - a.z) * f];
  };
  let p, side, up;
  const turn = Math.PI * C.gauge;
  if (s < L.len) { p = along(s); side = 1; up = true; }
  else if ((s -= L.len) < turn) {   // round the top wheel
    const a = s / turn * Math.PI, q = along(L.len);
    o.x = q[0] + rx * Math.cos(a) * C.gauge + L.dx * Math.sin(a) * C.gauge; o.z = q[2] + rz * Math.cos(a) * C.gauge + L.dz * Math.sin(a) * C.gauge; o.y = q[1] - C.hang;
    const hx = -rx * Math.sin(a) + L.dx * Math.cos(a), hz = -rz * Math.sin(a) + L.dz * Math.cos(a); o.yaw = Math.atan2(-hx, -hz);
    return o;
  } else if ((s -= turn) < L.len) { p = along(L.len - s); side = -1; up = false; }
  else {   // round the bottom wheel
    s -= L.len;
    const a = s / turn * Math.PI, q = along(0);
    o.x = q[0] - rx * Math.cos(a) * C.gauge - L.dx * Math.sin(a) * C.gauge; o.z = q[2] - rz * Math.cos(a) * C.gauge - L.dz * Math.sin(a) * C.gauge; o.y = q[1] - C.hang;
    const hx = rx * Math.sin(a) - L.dx * Math.cos(a), hz = rz * Math.sin(a) - L.dz * Math.cos(a); o.yaw = Math.atan2(-hx, -hz);
    return o;
  }
  o.x = p[0] + rx * side * C.gauge; o.y = p[1] - C.hang; o.z = p[2] + rz * side * C.gauge;
  o.yaw = up ? Math.atan2(-L.dx, -L.dz) : Math.atan2(L.dx, L.dz);
  return o;
}
