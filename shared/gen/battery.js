// The coast's battery (a base map's layout.battery; shared/map.js calls it with its context): heavy guns built into the
// clifftop, modelled on the Atlantic Wall's batteries - Longues-sur-Mer's casemates and its fire-control post on the
// cliff's edge, Batterie Todt's great stepped embrasures under a visor. Each gun stands in a concrete casemate (walls
// 2 m thick, a roof slab 3 m thick reaching out over the embrasure as a visor), on a turntable in its gun room, its
// barrel run out through the embrasure; behind the gun room a corridor and shell rooms, three doors at the back. Earth
// is heaped against its sides up to the roof, so you can walk up onto it. Between the casemates on the cliff's edge a
// two-storey fire-control post with an observation slit under its visor and a rangefinder's cupola; behind them an
// ammunition bunker half in the ground and a flak pit. One casemate was bombed: its visor broken, its gun knocked off
// its line, craters round it.
//
// The concrete is indestructible boxes (surface 'bunker'), each casemate's in a frame turned to face its stretch of
// sea (shared/frames.js); the guns, their shields and barrels and the cupola are the client's (map.battery: drawBattery
// in main.js), over ghost colliders where they're solid. Server-side, deterministic like all generation.
import { smoothstep, clamp } from '../../fieldkit/core/math.js';
import { toWorldX, toWorldZ, toLocalX, toLocalZ } from '../frames.js';

export function buildBattery(ctx, A) {
  const { heightAt, heights, N, CELL, HALF, rects, cb, KIND, boxes } = ctx;
  const { frameOf, fixed, lowestL, keepOut } = cb;
  const out = { team: A.team, guns: [], posts: [] };
  // ground edits: a node grid over the land (heights), each node a world point
  const nodes = (x0, z0, x1, z1, fn) => {
    const i0 = Math.max(0, Math.floor((x0 + HALF) / CELL)), i1 = Math.min(N - 1, Math.ceil((x1 + HALF) / CELL));
    const j0 = Math.max(0, Math.floor((z0 + HALF) / CELL)), j1 = Math.min(N - 1, Math.ceil((z1 + HALF) / CELL));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const o = j * N + i, v = fn(-HALF + i * CELL, -HALF + j * CELL, heights[o]); if (v !== undefined) heights[o] = v; }
  };
  // a frame facing yaw (its -z the way it faces) about (x, z)
  const facing = (x, z, yaw) => frameOf(x, z, Math.cos(yaw), -Math.sin(yaw));   // (local x: (c, s); local -z: (-sin yaw, -cos yaw))
  // the pad a structure stands on: its footprint (local, frame F) and `m` round it levelled to y, easing out over `ease`
  const level = (F, x0, z0, x1, z1, y, m, ease) => {
    const r = Math.hypot(x1 - x0, z1 - z0) / 2 + m + ease + 3, cx = toWorldX(F, (x0 + x1) / 2, (z0 + z1) / 2), cz = toWorldZ(F, (x0 + x1) / 2, (z0 + z1) / 2);
    nodes(cx - r, cz - r, cx + r, cz + r, (x, z, h) => {
      const lx = toLocalX(F, x, z), lz = toLocalZ(F, x, z), d = Math.hypot(Math.max(x0 - m - lx, 0, lx - x1 - m), Math.max(z0 - m - lz, 0, lz - z1 - m));
      if (d >= ease || h < 1) return undefined;
      return h + (y - h) * (1 - smoothstep(0, ease, d));
    });
  };
  // earth heaped against a structure's sides and back (local footprint x0..x1, z0..z1, its front at z0) up to `top`,
  // falling away at `slope` down to its pad's height `base` (its reach: no further); none ahead of its front, none
  // behind it within `gap` of its middle (its doors), and never on the shore or the sea
  const bank = (F, x0, z0, x1, z1, top, slope, gap, base) => {
    const reach = (top - base) / slope + 1, r = Math.hypot(x1 - x0, z1 - z0) / 2 + reach + 2, cx = toWorldX(F, (x0 + x1) / 2, (z0 + z1) / 2), cz = toWorldZ(F, (x0 + x1) / 2, (z0 + z1) / 2);
    nodes(cx - r, cz - r, cx + r, cz + r, (x, z, h) => {
      const lx = toLocalX(F, x, z), lz = toLocalZ(F, x, z), dx = Math.max(x0 - lx, 0, lx - x1), dz = Math.max(z0 - lz, 0, lz - z1), d = Math.hypot(dx, dz);
      if (d <= 0.01 || d > reach || h < 1) return undefined;   // (under it: as levelled; past its foot; the shore and the sea)
      let k = dx <= 0 && lz < z0 ? 0 : smoothstep(z0, z0 + 4, lz);   // none ahead of the front, rising along the sides from it
      if (lz > z1 - 0.5) k *= smoothstep(gap, gap + 1.2, Math.abs(lx - (x0 + x1) / 2));   // the court behind (its retaining walls hold the earth back)
      const t = top - (d - 0.6) * slope, want = h + (t - h) * k;
      return want > h ? want : undefined;
    });
  };
  const crater = (x, z, r, depth) => nodes(x - r, z - r, x + r, z + r, (px, pz, h) => {
    const d = Math.hypot(px - x, pz - z) / r;
    if (d >= 1.3) return undefined;
    return d < 1 ? h - depth * (1 - d * d) : h + depth * 0.25 * (1 - (d - 1) / 0.3);   // (its lip thrown up)
  });
  const C = 'bunker';

  // ---- the casemates: W across, D deep, the front at local z -D/2 facing yaw; walls 2 m, roof underside 6.5 m, top 9.5
  const W = 26, D = 20, T = 2, RU = 6.5, RT = 9.5, VIS = 2.2;
  for (const [ci, G] of A.casemates.entries()) {
    const F = facing(G.x, G.z, G.yaw), y0 = G.y ?? heightAt(G.x, G.z);
    level(F, -W / 2, -D / 2 - VIS, W / 2, D / 2, y0, 4, 12);
    const box = (x0, ya, z0, x1, yb, z1) => fixed(F, x0, ya, z0, x1, yb, z1, C);
    const g = lowestL(F, -W / 2, -D / 2, W / 2, D / 2) - 0.6;
    box(-W / 2, g, -D / 2, W / 2, y0, D / 2);   // the floor slab and footing
    const X = W / 2, Zf = -D / 2, Zb = D / 2, IX = X - T, IZf = Zf + T, IZb = Zb - T;
    // the front: an embrasure stepped back in three, 16 / 14 / 12 m wide, over a sill 1 m high
    for (const [k, half] of [[0, 8], [1, 7], [2, 6]]) {
      const z0 = Zf + k * T / 3, z1 = z0 + T / 3;
      box(-X, y0, z0, -half, y0 + RU, z1); box(half, y0, z0, X, y0 + RU, z1);
      box(-half, y0, z0, half, y0 + 1.0, z1);
    }
    // the sides and back; the back with three doors (2.4 m), at either end of the corridor and in its middle
    box(-X, y0, IZf, -IX, y0 + RU, Zb); box(IX, y0, IZf, X, y0 + RU, Zb);
    const doors = [[-4.4, -3.2], [-0.6, 0.6], [3.2, 4.4]];
    let at = -IX;
    for (const [a, b] of doors) { box(at, y0, IZb, a, y0 + RU, Zb); box(a, y0 + 2.4, IZb, b, y0 + RU, Zb); at = b; }
    box(at, y0, IZb, IX, y0 + RU, Zb);
    // the cross wall between the gun room and the corridor (z 3..4), doors in line with the back ones; the shell rooms
    // either side of the corridor's middle (partitions at x +-5, doors toward the corridor's ends)
    at = -IX;
    for (const [a, b] of doors) { box(at, y0, 3, a, y0 + RU, 4); box(a, y0 + 2.4, 3, b, y0 + RU, 4); at = b; }
    box(at, y0, 3, IX, y0 + RU, 4);
    for (const sx of [-1, 1]) { box(sx * 6 - 0.3, y0, 4, sx * 6 + 0.3, y0 + RU, IZb - 2.1); box(sx * 6 - 0.3, y0 + 2.4, IZb - 2.1, sx * 6 + 0.3, y0 + RU, IZb - 0.9); box(sx * 6 - 0.3, y0, IZb - 0.9, sx * 6 + 0.3, y0 + RU, IZb); }
    // the roof slab, its visor reaching out over the embrasure (broken on the bombed one: a bite out of it)
    if (G.bombed) {   // a V breach bitten through the visor and the roof's front, its edges stepping back
      box(-X, y0 + RU, Zf + 4, X, y0 + RT, Zb);
      box(-X, y0 + RU, Zf, -5, y0 + RT, Zf + 4); box(4.5, y0 + RU, Zf, X, y0 + RT, Zf + 4);
      box(-5, y0 + RU + 1.6, Zf + 2, -2.5, y0 + RT - 0.5, Zf + 4); box(2, y0 + RU + 1.2, Zf + 2.5, 4.5, y0 + RT - 0.8, Zf + 4);
      box(-X, y0 + RU, Zf - VIS, -6, y0 + RT - 0.4, Zf); box(-6, y0 + RU + 1.2, Zf - 0.8, -3, y0 + RT - 1.6, Zf); box(5.5, y0 + RU + 0.9, Zf - VIS * 0.4, X, y0 + RT - 1.3, Zf);
      for (const [x, z, sx, sz, h] of [[-1.5, -6.5, 3.5, 2.6, 1.4], [2.5, -7.2, 2.4, 1.8, 1.0], [5.6, -6.2, 1.6, 1.4, 0.8]]) box(x - sx / 2, y0, z - sz / 2, x + sx / 2, y0 + h, z + sz / 2);   // roof fallen in on the gun platform
      for (const [x, z, s] of [[-1.5, Zf - 4.5, 1.6], [2.2, Zf - 5.6, 2.1], [0.4, Zf - 3.2, 1.2], [5.5, Zf - 6.4, 1.4]]) { const gg = heightAt(toWorldX(F, x, z), toWorldZ(F, x, z)) - 0.4; box(x - s / 2, gg, z - s / 2, x + s / 2, gg + s * 0.7, z + s / 2); }   // the visor's pieces fallen in front
    } else box(-X, y0 + RU, Zf - VIS, X, y0 + RT, Zb);
    // the gun on its turntable in the gun room (the client draws it: map.battery.guns), its shield solid
    const pz = -0.4, px = 0, turn = G.bombed ? 0.47 : 0, elev = G.bombed ? -0.09 : G.elev ?? 0.06;
    fixed(F, px - 2.9, y0, pz - 2.9, px + 2.9, y0 + 0.5, Math.min(pz + 2.9, 2.95), C);   // (the turntable's ring: a step up)
    const sh = boxes[fixed(F, px - 3, y0 + 0.5, pz - 2.8, px + 3, y0 + 4.5, pz + 2.6, C)];
    sh.ghost = true;
    out.guns.push({ x: toWorldX(F, px, pz), y: y0 + 0.5, z: toWorldZ(F, px, pz), yaw: G.yaw + turn, elev, bombed: !!G.bombed });
    const CW = 6.3, CL = 11;   // the sunken court behind: its half width, its length
    for (const sx of [-1, 1]) {   // straight retaining walls the earth stands behind, a coping along their tops
      const a = sx * CW, b = sx * (CW + 0.7);
      box(Math.min(a, b), y0 - 0.5, Zb, Math.max(a, b), y0 + RT - 0.8, Zb + CL);
      box(Math.min(a, b) - 0.2, y0 + RT - 0.8, Zb, Math.max(a, b) + 0.2, y0 + RT - 0.4, Zb + CL + 0.2);
    }
    box(-4.6, y0, Zb + 5.2, 4.6, y0 + 2.4, Zb + 6.0);   // the blast wall before the doors
    for (const [x, z, sx, sy, sz] of [[-8, 2, 0.8, 1.2, 0.8], [8, 2, 0.8, 1.2, 0.8], [3, -4, 0.35, 1.6, 0.35], [-2, 6, 1.6, 0.6, 1.0]]) box(x - sx / 2, y0 + RT, z - sz / 2, x + sx / 2, y0 + RT + sy, z + sz / 2);   // vents, the periscope, a hatch
    bank(F, -X, Zf - VIS, X, Zb, y0 + RT, 0.46, CW + 0.6, y0);
    keepOut(F, -X - 1, Zf - VIS - 1, X + 1, Zb + CL + 1);
    if (G.bombed) for (const [x, z, r, d] of [[-6, Zf - 14, 6, 1.8], [10, Zf - 9, 5, 1.4], [3, Zf - 22, 4.5, 2.2], [16, Zb + 8, 6.5, 2.0], [-12, Zb + 12, 4.5, 1.2]]) crater(toWorldX(F, x, z), toWorldZ(F, x, z), r, d);
  }

  // ---- the fire-control post on the cliff's edge: 12 x 8, two storeys, an observation slit 6 m wide under its visor on
  // the upper floor and an MG slit below, a stair inside, its door at the back, the rangefinder's cupola on the roof
  if (A.post) {
    const P = A.post, F = facing(P.x, P.z, P.yaw), y0 = P.y ?? heightAt(P.x, P.z), X = 6, Zf = -4, Zb = 4, t = 1, U = 3.8;
    level(F, -X, Zf, X, Zb, y0, 2, 7);
    const box = (x0, ya, z0, x1, yb, z1) => fixed(F, x0, ya, z0, x1, yb, z1, C);
    box(-X, lowestL(F, -X, Zf, X, Zb) - 0.6, Zf, X, y0, Zb);
    // the front wall with its two slits (the lower at 1.3-1.7, the upper at 5.2-5.6 over the upper floor)
    const front = (ya, yb, sa, half) => { box(-X, ya, Zf, X, sa, Zf + t); box(-X, sa + 0.4, Zf, X, yb, Zf + t); box(-X, sa, Zf, -half, sa + 0.4, Zf + t); box(half, sa, Zf, X, sa + 0.4, Zf + t); };
    front(y0, y0 + U - 0.3, y0 + 1.3, 1.5); front(y0 + U - 0.3, y0 + 6.6, y0 + 5.2, 5);
    box(-X, y0, Zf + t, -X + t, y0 + 6.6, Zb); box(X - t, y0, Zf + t, X, y0 + 6.6, Zb);
    box(-X + t, y0, Zb - t, 0.8, y0 + 6.6, Zb); box(2.0, y0, Zb - t, X - t, y0 + 6.6, Zb); box(0.8, y0 + 2.4, Zb - t, 2.0, y0 + 6.6, Zb);   // the back, its door
    // the stair along the west wall (from the back, up toward the front), the upper floor open over it
    for (let k = 0; k < 9; k++) box(-X + t, y0, Zb - t - (k + 1) * 0.45 - 0.2, -X + t + 1.2, y0 + (k + 1) * (U / 9), Zb - t - k * 0.45 - 0.2);
    box(-X + t + 1.2, y0 + U - 0.3, Zf + t, X - t, y0 + U, Zb - t); box(-X + t, y0 + U - 0.3, Zf + t, -X + t + 1.2, y0 + U, Zb - t - 9 * 0.45 - 0.2);
    box(-X, y0 + 6.6, Zf - 1.6, X, y0 + 7.6, Zb);   // the roof, its visor out over the slit
    fixed(F, -1.25, y0 + 7.6, -1.85, 1.25, y0 + 8.8, 0.65, C);   // (the cupola: the client draws it)
    out.posts.push({ x: toWorldX(F, 0, -0.6), y: y0 + 7.6, z: toWorldZ(F, 0, -0.6), yaw: P.yaw });
    bank(F, -X, Zf, X, Zb, y0 + 3, 0.6, 3, y0);
    keepOut(F, -X - 1, Zf - 2, X + 1, Zb + 1);
  }
  // ---- the ammunition bunker: 9 x 6, 3 m high, half in the ground, its door at one end
  if (A.ammo) {
    const M = A.ammo, F = facing(M.x, M.z, M.yaw), y0 = heightAt(M.x, M.z), X = 4.5, Z = 3;
    level(F, -X, -Z, X, Z, y0, 2, 6);
    const box = (x0, ya, z0, x1, yb, z1) => fixed(F, x0, ya, z0, x1, yb, z1, C);
    box(-X, lowestL(F, -X, -Z, X, Z) - 0.5, -Z, X, y0, Z);
    box(-X, y0, -Z, -0.7, y0 + 3, -Z + 0.8); box(0.7, y0, -Z, X, y0 + 3, -Z + 0.8); box(-0.7, y0 + 2.3, -Z, 0.7, y0 + 3, -Z + 0.8);   // the front, its door
    box(-X, y0, Z - 0.8, X, y0 + 3, Z); box(-X, y0, -Z + 0.8, -X + 0.8, y0 + 3, Z - 0.8); box(X - 0.8, y0, -Z + 0.8, X, y0 + 3, Z - 0.8);
    box(-X, y0 + 3, -Z, X, y0 + 3.8, Z);
    for (const sd of [-1, 1]) box(sd * 1.6 - 0.3, y0 - 0.3, -Z - 4, sd * 1.6 + 0.3, y0 + 2.2, -Z);   // the entrance's revetted cut
    bank(F, -X, -Z, X, Z, y0 + 3.6, 0.42, 0, y0);
    keepOut(F, -X - 1, -Z - 5, X + 1, Z + 1);
  }
  // ---- the flak pit: a ring of concrete 1.3 m high round an 8 m pit, its ammunition niches, the way in at the back
  if (A.flak) {
    const K = A.flak, y0 = heightAt(K.x, K.z), R = 4.6, n = 16;
    const F0 = facing(K.x, K.z, K.yaw ?? 0);
    level(F0, -R, -R, R, R, y0, 2, 6);
    fixed(F0, -R, lowestL(F0, -R, -R, R, R) - 0.5, -R, R, y0, R, C);
    for (let k = 0; k < n; k++) {
      const a = 2 * Math.PI * k / n;
      if (Math.abs(Math.atan2(Math.sin(a - Math.PI / 2), Math.cos(a - Math.PI / 2))) < 0.25) continue;   // the way in (local +z)
      const lx = Math.cos(a) * R, lz = Math.sin(a) * R, wxp = toWorldX(F0, lx, lz), wzp = toWorldZ(F0, lx, lz);
      const ux = toWorldX(F0, -Math.sin(a), Math.cos(a)) - toWorldX(F0, 0, 0), uz = toWorldZ(F0, -Math.sin(a), Math.cos(a)) - toWorldZ(F0, 0, 0);
      const S = frameOf(wxp, wzp, ux, uz), ch = 2 * R * Math.sin(Math.PI / n) + 0.05;
      fixed(S, -ch / 2, y0, 0, ch / 2, y0 + 1.3, 0.9, C);
    }
    fixed(F0, -0.6, y0, -0.6, 0.6, y0 + 0.9, 0.6, C);   // the gun's pedestal
    bank(F0, -R, -R, R, R, y0 + 1.1, 0.4, 1.5, y0);
    rects.push([K.x - R - 1, K.z - R - 1, K.x + R + 1, K.z + R + 1]);
  }
  return out;
}
