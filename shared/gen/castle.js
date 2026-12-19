// The coast's ruined castle (a base map's layout.castle; shared/map.js calls these with its context): built of stone
// blocks in courses, like the desert fort's walls but stone and broken down - each wall a row of 2 m columns standing
// to its own height (some whole with merlons on the wall walk, some worn low, a few breached down to rubble you can
// climb over), square corner towers and a keep as hollow shells with a doorway, a gatehouse whose passage takes a jeep
// but not a tank, stone stairs up the inner face of the walls. Its barbican - two towers either side of the road at
// the bridge's mainland end, wing walls along the chasm's edge - and the outlook's tower on its sea stack the same way.
// Blocks have no building: each course rests on the one below (span 0), so a column comes down when its base goes;
// lintels over doorways and the gate are indestructible. Everything is boxes the renderer draws as fieldstone
// (surface 'castle'), so the client needs nothing of its own. Server-side, deterministic like all generation.
import { mulberry32, fbm, clamp } from '../../fieldkit/core/math.js';

export const CASTLE_STONE = [0.56, 0.54, 0.5];
const COURSE = 1.2, COL = 2, HP = { block: 300, merlon: 110, step: 0 };

export function castleBuilder(ctx) {
  const { addBox, boxes, heightAt, KIND, rects, seed } = ctx;
  const rr = mulberry32((seed ^ 0x27d4eb2f) >>> 0);   // (the rubble's own stream)
  const clear = [];   // [x0, z0, x1, z1]: passages and doorways no rubble falls in
  const inClear = (x0, z0, x1, z1) => clear.some((r) => x0 < r[2] && x1 > r[0] && z0 < r[3] && z1 > r[1]);
  const stone = (id, landmark = false) => { const b = boxes[id]; b.surface = 'castle'; if (!landmark) b.span = 0; return id; };
  const block = (x0, y0, z0, x1, y1, z1, hp = HP.block) => stone(addBox(Math.min(x0, x1), y0, Math.min(z0, z1), Math.max(x0, x1), y1, Math.max(z0, z1), KIND.WALL, hp));
  const fixed = (x0, y0, z0, x1, y1, z1) => stone(addBox(Math.min(x0, x1), y0, Math.min(z0, z1), Math.max(x0, x1), y1, Math.max(z0, z1), KIND.LANDMARK, 0), true);
  const lowest = (x0, z0, x1, z1) => {
    let g = Infinity;
    for (const fx of [0, 0.5, 1]) for (const fz of [0, 0.5, 1]) g = Math.min(g, heightAt(x0 + (x1 - x0) * fx, z0 + (z1 - z0) * fz));
    return g;
  };
  // A column of stone from the ground up to y1: its first course from below the ground to the first course line over
  // y0, then courses of COURSE m (the top one to y1)
  // (where the ground under its middle has fallen away - a cliff's edge - it's gone with it)
  const column = (x0, z0, x1, z1, y0, y1, hp = HP.block) => {
    if (heightAt((x0 + x1) / 2, (z0 + z1) / 2) < y0 - 2.5) return;
    const g = Math.max(lowest(x0, z0, x1, z1), y0 - 3) - 0.4;
    if (y1 <= g + 0.3) return;
    let y = g;
    for (let c = Math.max(y0 + COURSE, g + 0.6); y < y1 - 0.05; c += COURSE) {
      const top = Math.min(y1, c > y1 - 0.5 ? y1 : c);
      block(x0, y, z0, x1, top, z1, hp);
      y = top;
    }
  };

  // A straight wall from (ax, az) to (bx, bz) along x or z, `t` thick on the side `inward` points to (+1 / -1 across),
  // its outer face on the line; standing H over y0 where whole. ruin(u) 0..1 for each column along it (1 whole); gaps:
  // [u0, u1] along it left open (a gate, a doorway: lintel over them at `lintel` m if given); merlons on the outer edge
  // of whole columns
  const wall = ({ ax, az, bx, bz, t, inward, y0, H, ruin = () => 1, gaps = [], merlons = true, lintel = 0 }) => {
    const alongX = Math.abs(bx - ax) >= Math.abs(bz - az), L = alongX ? Math.abs(bx - ax) : Math.abs(bz - az), sgn = Math.sign(alongX ? bx - ax : bz - az) || 1;
    const u0w = alongX ? ax : az, c0 = alongX ? az : ax, c1 = c0 + inward * t;
    const P = (u0, u1, v0, v1, y0_, y1_, f) => (alongX ? f(u0, y0_, v0, u1, y1_, v1) : f(v0, y0_, u0, v1, y1_, u1));
    const n = Math.max(1, Math.round(L / COL)), cw = L / n;
    for (let k = 0; k < n; k++) {
      const s0 = k * cw, s1 = s0 + cw;
      const g = gaps.find(([a, b]) => s1 > a + 0.01 && s0 < b - 0.01);
      const u0 = u0w + sgn * s0, u1 = u0w + sgn * s1;
      if (g) {   // the opening: whatever of the column lies beside it stands; over it the lintel
        for (const [p0, p1] of [[s0, Math.min(s1, g[0])], [Math.max(s0, g[1]), s1]]) if (p1 - p0 > 0.15) {
          P(u0w + sgn * p0, u0w + sgn * p1, c0, c1, 0, 0, (x0, _a, z0, x1, _b, z1) => column(x0, z0, x1, z1, y0, y0 + H * ruin((p0 + p1) / 2 / L)));
        }
        continue;
      }
      const r = ruin((s0 + s1) / 2 / L), h = r >= 0.999 ? H : Math.max(COURSE, Math.round(H * r / COURSE) * COURSE);
      P(u0, u1, c0, c1, 0, 0, (x0, _a, z0, x1, _b, z1) => column(x0, z0, x1, z1, y0, y0 + h));
      if (h < H - 0.1) {   // what fell off it lies at its foot, either side: tumbled stones
        const lost = (H - h) / H, n = Math.floor(lost * 3 + rr());
        for (let q = 0; q < n; q++) {
          const sz = 0.45 + rr() * 0.6, um = u0 + sgn * cw * rr(), side = rr() < 0.5 ? -1 : 1, vm = (side < 0 ? Math.min(c0, c1) : Math.max(c0, c1)) + side * (0.4 + rr() * 2.2);
          P(um - sz / 2, um + sz / 2, vm - sz / 2, vm + sz / 2, 0, 0, (x0, _a, z0, x1, _b, z1) => { const g = lowest(x0, z0, x1, z1) - 0.15, k = 0.6 + rr() * 0.4; if (!inClear(x0, z0, x1, z1)) block(x0, g, z0, x1, g + sz * k, z1, 120); });
        }
      }
      if (merlons && r >= 0.999) {   // a merlon on the outer edge, a crenel either side of it
        const m0 = u0 + sgn * cw * 0.22, m1 = u1 - sgn * cw * 0.22;
        P(m0, m1, c0, c0 + inward * 0.6, 0, 0, (x0, _a, z0, x1, _b, z1) => block(x0, y0 + H, z0, x1, y0 + H + 1.0, z1, HP.merlon));
      }
    }
    if (lintel) for (const [a, b] of gaps) {
      const p0 = u0w + sgn * (a - 0.3), p1 = u0w + sgn * (b + 0.3);
      P(p0, p1, c0, c1, 0, 0, (x0, _a, z0, x1, _b, z1) => fixed(x0, y0 + lintel, z0, x1, y0 + lintel + 1.0, z1));
    }
    rects.push(alongX ? [Math.min(ax, bx) - 0.5, Math.min(c0, c1) - 0.5, Math.max(ax, bx) + 0.5, Math.max(c0, c1) + 0.5] : [Math.min(c0, c1) - 0.5, Math.min(az, bz) - 0.5, Math.max(c0, c1) + 0.5, Math.max(az, bz) + 0.5]);
  };
  // the ruin profile along a wall: a slow wander from worn low to whole, with now and then a breach down to rubble
  const profile = (salt, whole = 0.22, breach = 0.2) => (u) => {
    const n = fbm(u * 3.1 + salt * 7.3, salt * 1.7, seed + 301, 2), b = fbm(u * 6.7 - salt * 2.9, salt * 3.1 + 5, seed + 303, 2);
    if (b < breach) return 0.18;
    return n > 1 - whole ? 1 : clamp(0.25 + (n - 0.25) * 1.5, 0.22, 0.85);
  };
  // A square tower, hollow, `s` across with walls `t` thick, H tall where whole (broken lower here and there), a
  // doorway (1.4 m wide, lintel at 2.4) in the side facing `door` ('n', 's', 'e', 'w') unless null
  const tower = ({ x, z, s, t = 1.2, y0, H, salt, door = null, whole = 0.25 }) => {
    const h = s / 2, x0 = x - h, x1 = x + h, z0 = z - h, z1 = z + h, rf = profile(salt, whole, 0.06);
    const gapMid = s / 2, dg = [[gapMid - 0.7, gapMid + 0.7]];
    if (door === 'n' || door === 's') clear.push([x - 1.2, (door === 'n' ? z0 : z1) - 2.5, x + 1.2, (door === 'n' ? z0 : z1) + 2.5]);
    else if (door) clear.push([(door === 'w' ? x0 : x1) - 2.5, z - 1.2, (door === 'w' ? x0 : x1) + 2.5, z + 1.2]);
    wall({ ax: x0, az: z0, bx: x1, bz: z0, t, inward: 1, y0, H, ruin: (u) => rf(u * 0.25), gaps: door === 'n' ? dg : [], lintel: 2.4 });
    wall({ ax: x0, az: z1, bx: x1, bz: z1, t, inward: -1, y0, H, ruin: (u) => rf(0.5 + u * 0.25), gaps: door === 's' ? dg : [], lintel: 2.4 });
    wall({ ax: x0, az: z0 + t, bx: x0, bz: z1 - t, t, inward: 1, y0, H, ruin: (u) => rf(0.25 + u * 0.25), gaps: door === 'w' ? [[gapMid - t - 0.7, gapMid - t + 0.7]] : [], lintel: 2.4 });
    wall({ ax: x1, az: z0 + t, bx: x1, bz: z1 - t, t, inward: -1, y0, H, ruin: (u) => rf(0.75 + u * 0.25), gaps: door === 'e' ? [[gapMid - t - 0.7, gapMid - t + 0.7]] : [], lintel: 2.4 });
  };
  // stone stairs up a wall's inner face: `n` steps of 0.4 m along it from (x, z) heading (ux, uz), `w` wide
  // toward the inside (wx, wz)
  const stairs = ({ x, z, ux, uz, wx, wz, n, y0, w = 1.2, run = 0.62 }) => {
    for (let k = 0; k < n; k++) {
      const a = k * run, b = a + run, px0 = x + ux * a, pz0 = z + uz * a, px1 = x + ux * b + wx * w, pz1 = z + uz * b + wz * w;
      const top = y0 + 0.4 * (k + 1), g = lowest(Math.min(px0, px1), Math.min(pz0, pz1), Math.max(px0, px1), Math.max(pz0, pz1));
      if (g > top - 0.05) continue;   // (the ground stands that high there already)
      fixed(Math.min(px0, px1), g - 0.3, Math.min(pz0, pz1), Math.max(px0, px1), top, Math.max(pz0, pz1));
    }
  };

  // The castle round its flag: C = { x, z, hx, hz (the bailey's half sizes to the walls' outer faces), keep: 'ne' ...,
  // gate: x of the gate in the south wall }
  function castle(f, C) {
    const cr = mulberry32((seed ^ 0x5bd1e995) >>> 0), y0 = f.y, H = 6.0, T = 2.0, TS = 7, x0 = C.x - C.hx, x1 = C.x + C.hx, z0 = C.z - C.hz, z1 = C.z + C.hz;
    const out = { flag: f.id, x: C.x, z: C.z, hx: C.hx, hz: C.hz };
    // the curtain walls between the towers (their outer faces on the bailey's line)
    const ti = TS - 1.5;   // (a wall runs from one tower's side to the next: the towers stand 1.5 m out past the walls' line)
    const gx = C.gate ?? C.x, gw = 1.5;   // the gate: a 3 m passage (a jeep's 2 m goes through, a tank's 3.5 doesn't)
    clear.push([gx - gw - 0.5, z1 - 6, gx + gw + 0.5, z1 + 7]);
    wall({ ax: x0 + ti, az: z0, bx: x1 - ti, bz: z0, t: T, inward: 1, y0, H, ruin: profile(1) });                       // north
    const gt = gw + 4.8;   // (the gatehouse's towers either side of the passage stand in the south wall's place)
    wall({ ax: x0 + ti, az: z1, bx: x1 - ti, bz: z1, t: T, inward: -1, y0, H, ruin: profile(2, 0.3, 0.1), gaps: [[gx - gt - (x0 + ti), gx + gt - (x0 + ti)]] });   // south, the gate
    wall({ ax: x0, az: z0 + ti, bx: x0, bz: z1 - ti, t: T, inward: 1, y0, H, ruin: profile(3) });                        // west
    wall({ ax: x1, az: z0 + ti, bx: x1, bz: z1 - ti, t: T, inward: -1, y0, H, ruin: profile(4) });                       // east
    // the corner towers, square shells; one fallen to a stump
    const stump = Math.floor(cr() * 4);
    [[x0, z0, 'e'], [x1, z0, 'w'], [x0, z1, 'e'], [x1, z1, 'w']].forEach(([cx, cz, door], i) => {
      const tx = cx + Math.sign(C.x - cx) * (TS / 2 - 1.5), tz = cz + Math.sign(C.z - cz) * (TS / 2 - 1.5);
      tower({ x: tx, z: tz, s: TS, y0, H: i === stump ? 3.6 : 10.8, salt: 10 + i, door: cz > C.z ? 'n' : 's', whole: i === stump ? 0 : 0.25 });
    });
    // the gatehouse: two towers either side of the passage, a little out from the wall
    for (const sd of [-1, 1]) tower({ x: gx + sd * (gw + 2.4), z: z1 + 0.6, s: 4.8, t: 1.0, y0, H: 9.6, salt: 20 + sd, door: 'n', whole: 0.35 });
    fixed(gx - gw - 0.3, y0 + 4.2, z1 - 1.8, gx + gw + 0.3, y0 + 5.2, z1 + 3.0);   // the arch over the passage
    out.gate = { x: gx, z: z1 + 0.6, half: gw };
    // the keep: a big shell in one corner of the bailey, its doorway toward the middle
    const kx = C.x + (C.keep?.includes('e') ? 1 : -1) * (C.hx - TS - 8), kz = C.z + (C.keep?.includes('n') ? -1 : 1) * (C.hz - TS - 5.5);
    tower({ x: kx, z: kz, s: 11, t: 1.6, y0, H: 13.2, salt: 30, door: kz < C.z ? 's' : 'n', whole: 0.2 });
    out.keep = { x: kx, z: kz, s: 11 };
    // stairs up the inner faces of the west and east walls, to the wall walk
    const n = Math.round(H / 0.4) - 1;
    stairs({ x: x0 + T, z: z0 + ti + 1.5, ux: 0, uz: 1, wx: 1, wz: 0, n, y0 });
    stairs({ x: x1 - T, z: z1 - ti - 1.5, ux: 0, uz: -1, wx: -1, wz: 0, n, y0 });
    return out;
  }

  // The barbican at the bridge's mainland end: B = { x, z (the passage's middle), gw (its half width), axis 'x' |
  // 'z' (the road's way through), wing: how far the wing walls run out along the chasm's edge }
  function barbican(B) {
    const y0 = Math.max(heightAt(B.x, B.z), 1), s = 4.6, off = B.gw + s / 2;
    const along = B.axis === 'z';
    clear.push(along ? [B.x - B.gw - 0.5, B.z - 8, B.x + B.gw + 0.5, B.z + 8] : [B.x - 8, B.z - B.gw - 0.5, B.x + 8, B.z + B.gw + 0.5]);
    for (const sd of [-1, 1]) {
      const tx = along ? B.x + sd * off : B.x, tz = along ? B.z : B.z + sd * off;
      tower({ x: tx, z: tz, s, t: 1.0, y0, H: 8.4, salt: 40 + sd, door: null, whole: 0.5 });
      // a wing wall on out from the tower along the chasm's edge
      const e = off + s / 2, L = B.wing ?? 6;
      if (along) wall({ ax: B.x + sd * e, az: B.z - 1, bx: B.x + sd * (e + L), bz: B.z - 1, t: 1.4, inward: 1, y0, H: 2.4, ruin: profile(45 + sd, 0.7, 0), merlons: false });
      else wall({ ax: B.x - 1, az: B.z + sd * e, bx: B.x - 1, bz: B.z + sd * (e + L), t: 1.4, inward: 1, y0, H: 2.4, ruin: profile(45 + sd, 0.7, 0), merlons: false });
    }
    const lo = along ? [B.x - B.gw - 0.3, B.z - s / 2, B.x + B.gw + 0.3, B.z + s / 2] : [B.x - s / 2, B.z - B.gw - 0.3, B.x + s / 2, B.z + B.gw + 0.3];
    fixed(lo[0], y0 + 4.2, lo[1], lo[2], y0 + 5.2, lo[3]);
  }

  // The outlook's ruined tower on its flag: O = { x, z, s, door }
  // round it a low broken parapet along the stack's edge (`wall` its half size), open on the side the bridge comes in (`open`)
  function outlook(f, O) {
    tower({ x: O.x, z: O.z, s: O.s ?? 8, t: 1.2, y0: f.y, H: 12, salt: 50, door: O.door ?? 'w', whole: 0.3 });
    const h = O.wall ?? 11, y0 = f.y, x0 = O.x - h, x1 = O.x + h, z0 = O.z - h, z1 = O.z + h;
    const sides = { n: [x0, z0, x1, z0, 1], s: [x0, z1, x1, z1, -1], w: [x0, z0 + 1.2, x0, z1 - 1.2, 1], e: [x1, z0 + 1.2, x1, z1 - 1.2, -1] };
    for (const [k, [ax, az, bx, bz, inward]] of Object.entries(sides)) if (k !== (O.open ?? 's')) wall({ ax, az, bx, bz, t: 1.2, inward, y0, H: 2.4, ruin: profile(55 + ax * 0.01 + az * 0.013, 0.3, 0.3), merlons: true });
  }

  // a row of stone bollards across a footway from (x, z) heading (ux, uz), `half` across: a gap in the middle a
  // soldier passes, too narrow for a jeep
  function bollards(x, z, ux, uz, half) {
    const px = -uz, pz = ux;
    for (const o of [0.85, 1.75, 2.65, 3.55]) for (const sd of [-1, 1]) {
      if (o > half + 0.4) continue;
      const bx = x + px * o * sd, bz = z + pz * o * sd, g = heightAt(bx, bz);
      fixed(bx - 0.18, g - 0.4, bz - 0.18, bx + 0.18, g + 1.0, bz + 0.18);
    }
  }
  return { castle, barbican, outlook, bollards };
}
