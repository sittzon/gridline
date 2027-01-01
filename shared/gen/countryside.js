// European countryside: the town and the farms. The map generator (shared/map.js) calls these with its
// context (ctx: the terrain, the roads and their spatial grid, placement checks, house builder, and the lists they
// add to); they must stay deterministic and engine-independent like the rest of map generation.
import { mulberry32, smoothstep, lerp, clamp, fbm } from '../../fieldkit/core/math.js';
import { pickKinds } from './kinds.js';

// The town: a village grown along its lanes rather than laid out: a paved square of overlapping round patches round
// the flag, lanes winding out of it between the roads into town (themselves paved inside it), a back lane or two
// linking them, and the houses packed along both sides of every street, fronts (and doors) to it, at staggered
// setbacks and gaps. A classic town's houses are axis-aligned, so along a bending lane they stand at odd angles to it,
// as old villages do; a seeded level's turn to face it (ctx.placeTurned). Fills ctx.streets ({ pts, half } paved polylines; a single point is a round patch of the square); returns the
// town ({ flag, x, z, r, lamps, streets }). Own stream.
export function buildTown(ctx, f, salt = 0) {   // (salt: a second or third settlement's own stream; the first's is as it always was)
  const { seed, roads, heightAt, contourRoute, MAP_SIZE, PLAY_BOUND, ROAD_HALF, rgKey, roadGrid, roadDist, overlaps, pavedDist, streets, townKind, again } = ctx;
  // a seeded shape's kind (levels.js): a village has no square and a dozen houses or so; a large town more lanes and
  // houses (its site is bigger too: placeTown); none - the town every map once had
  const village = townKind === 'village', large = townKind === 'large';
  const tr = mulberry32((seed ^ 0x3c6ef372 ^ 0x1f83d9ab ^ Math.imul(salt, 0x2545f491)) >>> 0), PI2 = Math.PI * 2, mine0 = streets.length;   // (its own streets: from mine0 on)
  const R = f.inner - 3, cx = f.x, cz = f.z;
  const town = { flag: f.id, x: cx, z: cz, r: R + 4 };
  const smooth = (pts) => {   // Chaikin corner cutting, twice: a hand-drawn bend through the control points
    for (let it = 0; it < 2; it++) {
      const o = [pts[0]];
      for (let i = 0; i + 1 < pts.length; i++) {
        const [ax, az] = pts[i], [bx, bz] = pts[i + 1];
        o.push([ax * 0.75 + bx * 0.25, az * 0.75 + bz * 0.25], [ax * 0.25 + bx * 0.75, az * 0.25 + bz * 0.75]);
      }
      o.push(pts[pts.length - 1]); pts = o;
    }
    return pts;
  };
  // the square (a village has none: its lanes meet at the flag, the houses keep this far from it)
  const sq = village ? 5 : 8.5 + tr() * 3;
  if (!village) {
    streets.push({ pts: [[cx, cz]], half: sq });
    for (let k = 0; k < 2; k++) { const a = tr() * PI2, o = sq * (0.45 + tr() * 0.3); streets.push({ pts: [[cx + Math.cos(a) * o, cz + Math.sin(a) * o]], half: sq * (0.5 + tr() * 0.25) }); }
  }
  // the roads through town: their stretch inside it, and the way each leaves (a spoke)
  const spokes = [], fronts = [];
  for (const r of roads) {
    if (r.infantry) continue;
    const inside = r.pts.filter(([x, z]) => Math.hypot(x - cx, z - cz) < R + 6);
    if (inside.length < 3) continue;
    fronts.push({ pts: inside, half: ROAD_HALF + 0.5 });
    const far = inside.reduce((a, q) => (Math.hypot(q[0] - cx, q[1] - cz) > Math.hypot(a[0] - cx, a[1] - cz) ? q : a));
    if (Math.hypot(far[0] - cx, far[1] - cz) > R * 0.6) spokes.push({ a: Math.atan2(far[1] - cz, far[0] - cx), pts: inside });
  }
  // lanes out of the square, where no road already goes, bending as they go
  const angGap = (a, b) => { const d = Math.abs(((a - b) % PI2 + PI2) % PI2); return Math.min(d, PI2 - d); };
  const nLanes = village ? 1 + Math.floor(tr() * 1.8) : large ? 3 + Math.floor(tr() * 2.4) : 2 + Math.floor(tr() * 2.6), lanes = [];
  for (let k = 0, tries = 0; k < nLanes && tries < 40; tries++) {
    const a0 = tr() * PI2;
    if (spokes.some((sp) => angGap(sp.a, a0) < 0.8)) continue;
    let a = a0, d = sq * 0.6;
    const ctrl = [[cx + Math.cos(a) * d, cz + Math.sin(a) * d]];
    while (d < R + 2) { d += 7 + tr() * 5; a += (tr() - 0.5) * 0.9; ctrl.push([cx + Math.cos(a) * d, cz + Math.sin(a) * d]); }
    const pts = smooth(ctrl).filter(([x, z]) => Math.abs(heightAt(x, z) - f.y) < 1.2 && Math.hypot(x - cx, z - cz) < R + 3);
    if (pts.length < 4) continue;
    const lane = { pts, half: 1.7 + tr() * 0.6 };
    streets.push(lane); fronts.push(lane); lanes.push(lane);
    spokes.push({ a: a0, pts }); k++;
  }
  // every lane runs on out of town as a dirt track, never into a field edge: to the nearest road ahead within reach
  // (routed over the land like the roads), or else out into the fields as a farm track. The dirt starts under the
  // last metres of the paving, where the setts give out (the terrain shader breaks them up toward the town's edge).
  const W = Math.round(MAP_SIZE / 5) + 1, noNet = new Uint8Array(W * W);
  const dry = (pts) => pts.every(([x, z]) => heightAt(x, z) > 0.4 && Math.abs(x) < PLAY_BOUND - 12 && Math.abs(z) < PLAY_BOUND - 12);
  lanes.forEach((lane, li) => {
    const P = lane.pts, end = P[P.length - 1], prev = P[Math.max(0, P.length - 5)];
    let dx = end[0] - prev[0], dz = end[1] - prev[1]; const dl = Math.hypot(dx, dz) || 1; dx /= dl; dz /= dl;
    const tail = P.filter(([x, z]) => Math.hypot(x - cx, z - cz) > R - 7);
    const start = [end[0] + dx * 7, end[1] + dz * 7];
    let tgt = null, td = 100;
    for (const r of roads) if (!r.infantry) for (const q of r.pts) {
      if (Math.hypot(q[0] - cx, q[1] - cz) < R + 14) continue;
      const d = Math.hypot(q[0] - start[0], q[1] - start[1]);
      if ((q[0] - start[0]) * dx + (q[1] - start[1]) * dz < 0.15 * d) continue;   // ahead, not doubling back
      if (d < td) { td = d; tgt = q; }
    }
    let ext = null;
    if (tgt) {
      const path = contourRoute(start[0], start[1], tgt[0], tgt[1], noNet);
      if (path.length) ext = smooth([end, start, ...path.slice(1, -1), tgt]);
      if (ext && (!dry(ext) || ext.some(([x, z], i) => i > 2 && Math.hypot(x - cx, z - cz) < R))) ext = null;
    }
    if (!ext) {   // a farm track: on out, bending a little, as far as the land allows
      let a = Math.atan2(dz, dx), x = end[0], z = end[1];
      const ctrl = [[x, z]];
      for (let k = 0; k < 4; k++) {
        a += (tr() - 0.5) * 0.6; x += Math.cos(a) * 11; z += Math.sin(a) * 11;
        if (!dry([[x, z]]) || Math.abs(heightAt(x, z) - heightAt(ctrl[ctrl.length - 1][0], ctrl[ctrl.length - 1][1])) > 2.2) break;
        ctrl.push([x, z]);
      }
      if (ctrl.length > 2) ext = smooth(ctrl);
    }
    const pts = ext ? [...tail.slice(0, -1), ...ext] : [];
    if (pts.length < 4) {   // a lane that can't run on into a road isn't laid
      for (const list of [streets, fronts]) list.splice(list.indexOf(lane), 1);
      spokes.splice(spokes.findIndex((sp) => sp.pts === lane.pts), 1);
      return;
    }
    const road = { from: `~T${li}`, to: `~T${li}e`, pts, spans: [], infantry: false, bridges: [], track: true };
    roads.push(road);
    for (const q of pts) { const k = rgKey(q[0], q[1]); (roadGrid.get(k) || roadGrid.set(k, []).get(k)).push(q); }
  });
  // back lanes: a curve linking neighbouring spokes part way out, where they're far enough apart
  spokes.sort((p, q) => p.a - q.a);
  const at = (pts, r) => pts.reduce((b, q) => (Math.abs(Math.hypot(q[0] - cx, q[1] - cz) - r) < Math.abs(Math.hypot(b[0] - cx, b[1] - cz) - r) ? q : b));
  let backs = 0;
  for (let i = 0; i < spokes.length && backs < (village ? 0 : large ? 3 : 2); i++) {
    const p = spokes[i], q = spokes[(i + 1) % spokes.length], gap = ((q.a - p.a) % PI2 + PI2) % PI2;
    if (spokes.length < 2 || gap < 1.0 || gap > 2.4 || tr() < 0.3) continue;
    const r0 = R * (0.55 + tr() * 0.15), A = at(p.pts, r0), B = at(q.pts, r0), am = p.a + gap / 2, rm = r0 * (1.05 + tr() * 0.15);
    const pts = smooth([A, [cx + Math.cos(am) * rm, cz + Math.sin(am) * rm], B]).filter(([x, z]) => Math.abs(heightAt(x, z) - f.y) < 1.2);
    if (pts.length < 4) continue;
    const lane = { pts, half: 1.5 + tr() * 0.4 };
    streets.push(lane); fronts.push(lane); backs++;
  }
  // the square's edge is a frontage too
  if (!village) {
    const ring = [];
    for (let k = 0; k <= 24; k++) ring.push([cx + Math.cos(k / 24 * PI2) * sq, cz + Math.sin(k / 24 * PI2) * sq]);
    fronts.unshift({ pts: ring, half: 0, square: true });
  }
  const frontDist = (x, z) => Math.min(pavedDist(x, z), roadDist(x, z) - ROAD_HALF - 0.5);
  // (every house is noted as it's laid, for the other kinds of building that take some of their places: below)
  const laid = [], start = again?.mark(); let front = -1;
  const note = (t, at, fn) => { if (!again) return fn(); laid.push({ t, front, ...at, ...again.record(fn) }); };
  const QUARTER = [0, Math.PI, Math.PI / 2, -Math.PI / 2];   // (the turn that puts a door wall 0 where each of the four is)
  const placeHouse = (x0, z0, w, d, y, plan, annex = null, fits = null) => note(plan.hall ? 'hall' : plan.shop ? 'shop' : 'house', { square: [x0, z0, w, d, y, plan, annex], cx: x0 + w / 2, cz: z0 + d / 2, yaw: QUARTER[plan.doorWall], w: plan.doorWall < 2 ? w : d, d: plan.doorWall < 2 ? d : w }, () => ctx.placeHouse(x0, z0, w, d, y, plan, annex, fits));
  const placeTurned = ctx.placeTurned && ((hx, hz, w, d, y, plan, yaw) => note(plan.hall ? 'hall' : plan.shop ? 'shop' : 'house', { aslant: [hx, hz, w, d, y, plan, yaw], cx: hx, cz: hz, yaw, w, d }, () => ctx.placeTurned(hx, hz, w, d, y, plan, yaw)));
  // houses along every street, both sides
  let built = 0;
  const MAX = village ? 10 + Math.floor(tr() * 7) : large ? 62 : 40, YARD = village ? 3 : large ? 22 : 14;
  for (const st of fronts) for (const side of st.square ? [-1] : [-1, 1]) {
    const P = st.pts, cum = [0]; front++;
    for (let i = 1; i < P.length; i++) cum.push(cum[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
    const L = cum[cum.length - 1];
    for (let s = tr() * 3; s < L && built < MAX;) {
      let i = 1; while (i < P.length - 1 && cum[i] < s) i++;
      const u = (s - cum[i - 1]) / Math.max(1e-6, cum[i] - cum[i - 1]);
      const px = P[i - 1][0] + (P[i][0] - P[i - 1][0]) * u, pz = P[i - 1][1] + (P[i][1] - P[i - 1][1]) * u;
      const tx = P[i][0] - P[i - 1][0], tz = P[i][1] - P[i - 1][1], tl = Math.hypot(tx, tz) || 1;
      const nx = -tz / tl * side, nz = tx / tl * side;   // away from the street, toward the plot
      const facesX = Math.abs(nx) > Math.abs(nz);       // the house turns the wall nearest the street to it
      const near = Math.hypot(px - cx, pz - cz) < R * 0.5;
      const r = tr();
      const kind = r < (near ? 0.5 : 0.12) ? 'shop' : !near && r > 0.9 ? 'hall' : 'house';
      let wAlong = kind === 'hall' ? 12 : kind === 'shop' ? 8 + 2 * Math.floor(tr() * 2) : 6 + 2 * Math.floor(tr() * 3.4), depth = kind === 'hall' ? 10 : 6 + 2 * Math.floor(tr() * 2.5);
      const [w, d] = facesX ? [depth, wAlong] : [wAlong, depth];
      // step back from the street until the whole house is clear of it, plus a setback of its own
      const sb = 0.4 + tr() * (near ? 0.6 : 1.4);
      // a seeded town's house where the street runs at an angle: turned square to it (its door wall toward it), not
      // left square to the map. (Off by less than 10 degrees from a quarter turn: built square, as always.)
      const yaw = Math.round(Math.atan2(nx, nz) * 180 / Math.PI) * Math.PI / 180, quarter = Math.round(yaw / (Math.PI / 2)) * (Math.PI / 2);
      if (placeTurned && !st.square && Math.abs(yaw - quarter) > 10 * Math.PI / 180) {
        const c = Math.cos(yaw), sn = -Math.sin(yaw), wx = (x, z) => [c * x - sn * z, sn * x + c * z];   // local (door toward -z) to world offset
        let hcx = px + nx * (st.half + sb + depth / 2), hcz = pz + nz * (st.half + sb + depth / 2), ok = false, pts = null;
        for (let k = 0; k < 14; k++) {
          pts = [[-wAlong / 2, -depth / 2], [wAlong / 2, -depth / 2], [-wAlong / 2, depth / 2], [wAlong / 2, depth / 2], [0, -depth / 2], [0, depth / 2], [-wAlong / 2, 0], [wAlong / 2, 0]]
            .map(([x, z]) => { const [ox, oz] = wx(x, z); return [hcx + ox, hcz + oz]; });
          const m = Math.min(...pts.map(([qx, qz]) => frontDist(qx, qz)));
          if (m >= 0.45) { ok = m < 3.2; break; }
          hcx += nx * 0.5; hcz += nz * 0.5;
        }
        const corners = pts.slice(0, 4), xs = corners.map((q) => q[0]), zs = corners.map((q) => q[1]);
        const bx0 = Math.min(...xs), bx1 = Math.max(...xs), bz0 = Math.min(...zs), bz1 = Math.max(...zs);
        hcx = Math.round(hcx * 4) / 4; hcz = Math.round(hcz * 4) / 4;
        if (ok && corners.every(([x, z]) => Math.hypot(x - cx, z - cz) <= R && Math.abs(heightAt(x, z) - f.y) < 0.7) && Math.hypot(hcx - cx, hcz - cz) >= sq + depth / 2
          && !overlaps(bx0, bz0, bx1, bz1, 0.5)) {
          const cr = tr(), cond = kind === 'shop' ? (cr < 0.7 ? 0 : 1) : cr < 0.42 ? 0 : cr < 0.86 ? 1 : 2;
          const storeys = kind === 'hall' ? 1 : Math.hypot(px - cx, pz - cz) < R * 0.7 && wAlong >= 10 && tr() < 0.6 ? 3 : tr() < (near ? 0.7 : 0.45) ? 2 : 1;
          const plan = { doorWall: 0, cond, storeys };
          if (kind === 'shop') plan.shop = true;
          if (kind === 'hall') Object.assign(plan, { hall: true, noPartition: true, chimney: false, roof: 'gable' });
          placeTurned(hcx, hcz, wAlong, depth, f.y, plan, yaw);
          built++;
          s += wAlong + 0.9 + tr() * 1.6;
        } else s += 1;
        continue;
      }
      let hx = px + nx * (st.half + sb), hz = pz + nz * (st.half + sb), x0 = 0, z0 = 0, ok = false;
      for (let k = 0; k < 14; k++) {
        const fx = facesX ? (nx > 0 ? hx : hx - w) : hx - w / 2, fz = facesX ? hz - d / 2 : (nz > 0 ? hz : hz - d);
        x0 = Math.round(fx * 2) / 2; z0 = Math.round(fz * 2) / 2;
        let m = Infinity;
        for (const [qx, qz] of [[x0, z0], [x0 + w, z0], [x0, z0 + d], [x0 + w, z0 + d], [x0 + w / 2, z0], [x0 + w / 2, z0 + d], [x0, z0 + d / 2], [x0 + w, z0 + d / 2]]) m = Math.min(m, frontDist(qx, qz));
        if (m >= 0.45) { ok = m < 3.2; break; }
        hx += nx * 0.5; hz += nz * 0.5;
      }
      const corners = [[x0, z0], [x0 + w, z0], [x0, z0 + d], [x0 + w, z0 + d]];
      if (ok && corners.every(([x, z]) => Math.hypot(x - cx, z - cz) <= R && Math.abs(heightAt(x, z) - f.y) < 0.7)
        && Math.hypot(clamp(cx, x0, x0 + w) - cx, clamp(cz, z0, z0 + d) - cz) >= sq && !overlaps(x0, z0, x0 + w, z0 + d, 0.9)) {
        const doorWall = facesX ? (nx > 0 ? 2 : 3) : (nz > 0 ? 0 : 1);
        const cr = tr(), cond = kind === 'shop' ? (cr < 0.7 ? 0 : 1) : cr < 0.42 ? 0 : cr < 0.86 ? 1 : 2;
        // round the square, now and then a tall town house of three storeys (always kept up: makeBuilding)
        const storeys = kind === 'hall' ? 1 : Math.hypot(px - cx, pz - cz) < R * 0.7 && Math.max(w, d) >= 10 && tr() < 0.6 ? 3 : tr() < (near ? 0.7 : 0.45) ? 2 : 1;
        const plan = { doorWall, cond, storeys };
        if (kind === 'shop') plan.shop = true;
        if (kind === 'hall') Object.assign(plan, { hall: true, noPartition: true, chimney: false, roof: 'gable' });
        // now and then an annex at the back or the side, if the plot has room
        let annex = null;
        if (kind === 'house' && w % 2 === 0 && w >= 8 && tr() < 0.3) {
          const aw = 6, ox = 2 * Math.floor(tr() * ((w - aw) / 2 + 1));
          annex = { side: !facesX ? (nz > 0 ? 's' : 'n') : tr() < 0.5 ? 'n' : 's', ox, w: aw, d: 4 };
        }
        const fits = (ax0, az0, ax1, az1) => [[ax0, az0], [ax1, az0], [ax0, az1], [ax1, az1]].every(([x, z]) => Math.hypot(x - cx, z - cz) <= R + 2 && frontDist(x, z) > 0.45)
          && !overlaps(ax0, az0, ax1, az1, 0.9);
        placeHouse(x0, z0, w, d, f.y, plan, annex, fits);
        built++;
        s += wAlong + 0.9 + tr() * 1.6;
      } else s += 1;
    }
  }
  front = -1;
  // and behind the fronts, in the yards: cottages, sheds and workshops, wherever there's room
  for (let i = 0; i < 700 && built < MAX + YARD; i++) {
    const a = tr() * PI2, r = Math.sqrt(tr()) * (R + 1), hall = tr() < 0.3;
    let w = hall ? 10 + 2 * Math.floor(tr() * 2) : 6 + 2 * Math.floor(tr() * 2), d = hall ? 8 : 6 + 2 * Math.floor(tr() * 2);
    if (tr() < 0.5) [w, d] = [d, w];
    const x0 = Math.round(cx + Math.cos(a) * r - w / 2), z0 = Math.round(cz + Math.sin(a) * r - d / 2);
    const pts = [[x0, z0], [x0 + w, z0], [x0, z0 + d], [x0 + w, z0 + d]];
    if (!pts.every(([x, z]) => Math.hypot(x - cx, z - cz) <= R + 2 && Math.abs(heightAt(x, z) - f.y) < 0.7)) continue;
    const fd = Math.min(...pts.map(([x, z]) => frontDist(x, z)));
    if (fd < 1 || fd > 13 || overlaps(x0, z0, x0 + w, z0 + d, 1.1)) continue;
    // the door on the side nearest a street
    const sides = [[x0 + w / 2, z0 - 1], [x0 + w / 2, z0 + d + 1], [x0 - 1, z0 + d / 2], [x0 + w + 1, z0 + d / 2]].map(([x, z]) => frontDist(x, z));
    const doorWall = sides.indexOf(Math.min(...sides));
    const cr = tr();
    placeHouse(x0, z0, w, d, f.y, hall ? { doorWall, cond: cr < 0.4 ? 0 : cr < 0.85 ? 1 : 2, storeys: 1, hall: true, noPartition: true, chimney: false, roof: 'gable' }
      : { doorWall, cond: cr < 0.35 ? 0 : cr < 0.8 ? 1 : 2, storeys: tr() < 0.25 ? 2 : 1 });
    built++;
  }
  // a row of narrow houses, an inn, a workshop in the place of some of them (kinds.js): all of it taken up and laid again, the rest as it was
  if (again) {
    const kr = mulberry32((seed ^ 0x517cc1b7 ^ Math.imul(salt + 1, 0x2545f491)) >>> 0), had = start.buildings + laid.reduce((n, l) => n + l.nos.length, 0);
    const picked = pickKinds(laid, { kind: village ? 'village' : large ? 'large' : 'town', R: kr, others: again.rects().slice(0, start.rects), flat: ctx.flatRoofs,
      street: frontDist, free: (x, z) => frontDist(x, z) > 0.4 && Math.abs(heightAt(x, z) - f.y) < 0.7 && Math.hypot(x - cx, z - cz) <= R + 3 && Math.hypot(x - cx, z - cz) >= sq - 0.5 });
    if (picked.length) {
      again.back(start);
      const by = new Map(picked.flatMap((p) => p.take.map((i, k) => [i, k ? null : p])));
      laid.forEach((l, i) => {
        const p = by.get(i);
        if (p === undefined) again.replay(l, () => (l.square ? ctx.placeHouse(...l.square.slice(0, 6), l.got ? l.square[6] : null) : ctx.placeTurned(...l.aslant)));
        else if (p) again.fresh(kr, 9000 + i * 8 + salt * 4000, () => { const put = () => again.placeKind(p.x0, p.z0, f.y, p.parts); if (p.yaw) again.turnedAs(p.cx, p.cz, p.yaw, put); else put(); });
      });
      again.done(had);
    }
  }
  // street lamps along the lanes, on alternate sides
  town.lamps = [];
  for (const st of streets.slice(mine0)) {
    if (st.pts.length < 2) continue;
    let run = 4 + tr() * 4, side = tr() < 0.5 ? 1 : -1;
    for (let i = 1; i < st.pts.length; i++) {
      const [ax, az] = st.pts[i - 1], [bx, bz] = st.pts[i], l = Math.hypot(bx - ax, bz - az) || 1;
      run += l; if (run < 13) continue;
      run = 0; side = -side;
      const x = bx - (bz - az) / l * side * (st.half + 0.45), z = bz + (bx - ax) / l * side * (st.half + 0.45);
      town.lamps.push([x, z]);
    }
  }
  town.streets = streets;
  // the streets keep trees, bushes, props and wire off them like the roads do
  for (const st of streets.slice(mine0)) {
    const add = (x, z) => { const k = rgKey(x, z); (roadGrid.get(k) || roadGrid.set(k, []).get(k)).push([x, z]); };
    if (st.pts.length === 1) {
      const [x, z] = st.pts[0];
      for (let gx = -st.half; gx <= st.half; gx += 2) for (let gz = -st.half; gz <= st.half; gz += 2) if (Math.hypot(gx, gz) <= st.half - 1) add(x + gx, z + gz);
    } else for (const q of st.pts) add(q[0], q[1]);
  }
  return town;
}

// The farms (sites picked in shared/map.js before the terrain is levelled): fields, the barn by them with its tracks,
// the farmhouse round the yard, the access track and turning circle. Fills ctx.plots and ctx.roads.
export function buildFarms(ctx) {
  const { seed, farms, farmR, farmsWanted, roads, heightAt, heights, N, CELL, HALF, MAP_RES, MAP_SIZE, PLAY_BOUND, ROAD_HALF, contourRoute, rgKey, roadGrid, roadDist,
    overlaps, rectNearRoad, rects, sites, buildings, placeHouse, plots, inPlot, chaikin, BARN_TINTS, town } = ctx;
  const towns = ctx.settlements?.length ? ctx.settlements : town ? [town] : [];   // (every settlement: farms keep clear of them all)
  const inTown = (x, z, m) => towns.some((t) => Math.hypot(x - t.x, z - t.z) < t.r + m);
farms.forEach((fm, fi) => {
  const { x: cx, z: cz, y, flag } = fm, lim = flag ? 27 : 22, RING = 6.5;
  if (farms.slice(0, fi).filter((q) => !q.dropped).length >= farmsWanted) { fm.dropped = true; return; }   // the spare wasn't needed
  // a farm out on its own has a track to the nearest road
  if (!flag) {
    let tgt = null, td = 150;
    for (const r of roads) if (!r.infantry) for (const q of r.pts) {
      const d = Math.hypot(q[0] - cx, q[1] - cz);
      if (d > fm.r + 6 && d < td && !inTown(q[0], q[1], 0)) { td = d; tgt = q; }
    }
    if (tgt) {
      const W = Math.round(MAP_SIZE / 5) + 1, a = Math.atan2(tgt[1] - cz, tgt[0] - cx);
      const st = [cx + Math.cos(a) * RING, cz + Math.sin(a) * RING];   // it ends in the yard's turning circle
      const path = contourRoute(st[0], st[1], tgt[0], tgt[1], new Uint8Array(W * W));
      const pts = path.length ? chaikin([st, ...path.slice(1, -1), tgt]) : [];
      if (pts.length > 3 && pts.every(([x, z]) => heightAt(x, z) > 0.4)) {
        fm.track = { from: `~F${fi}`, to: `~F${fi}e`, pts, spans: [], infantry: false, bridges: [], track: true };
        roads.push(fm.track);
        for (const q of pts) { const k = rgKey(q[0], q[1]); (roadGrid.get(k) || roadGrid.set(k, []).get(k)).push(q); }
        // the turning circle: a gravel ring round a grassy island with a tree in it
        const ring = [];
        for (let k = 0; k <= 28; k++) ring.push([cx + Math.cos(a + k / 28 * Math.PI * 2) * RING, cz + Math.sin(a + k / 28 * Math.PI * 2) * RING]);
        fm.ring = { from: `~R${fi}`, to: `~R${fi}e`, pts: ring, spans: [], infantry: false, bridges: [], track: true, ring: true };
        roads.push(fm.ring);
        for (const q of ring) { const k = rgKey(q[0], q[1]); (roadGrid.get(k) || roadGrid.set(k, []).get(k)).push(q); }
      }
    }
  }
  // the fields, along the grain of the nearest road (or the farm's own)
  let th = farmR() * Math.PI;
  { let bd = 70;
    for (const r of roads) if (!r.infantry) for (let i = 1; i < r.pts.length; i++) { const q = r.pts[i], d = Math.hypot(q[0] - cx, q[1] - cz); if (d < bd) { bd = d; th = Math.atan2(q[1] - r.pts[i - 1][1], q[0] - r.pts[i - 1][0]); } } }
  th += (farmR() - 0.5) * 0.25;
  const ux = Math.cos(th), uz = Math.sin(th), R0 = flag ? 33 : fm.r + 6;
  const want = 1 + Math.floor(farmR() * 2.6), mine = [];
  const ok = (px, pz, hx, hz) => {
    let lo = Infinity, hi = -Infinity, wooded = 0, n = 0;
    for (let a = -hx; a <= hx + 0.01; a += hx / Math.ceil(hx / 3)) for (let b = -hz; b <= hz + 0.01; b += hz / Math.ceil(hz / 3)) {
      const x = px + a * ux - b * uz, z = pz + a * uz + b * ux, h = heightAt(x, z);
      if (h < 0.6 || Math.abs(x) > PLAY_BOUND - 8 || Math.abs(z) > PLAY_BOUND - 8) return false;
      if (roadDist(x, z) < ROAD_HALF + 1.6 || inPlot(x, z, 4) || overlaps(x - 0.1, z - 0.1, x + 0.1, z + 0.1, 2)) return false;
      if (inTown(x, z, 8)) return false;
      for (const st of sites) { const own = Math.hypot(st.x - cx, st.z - cz) < 1, dd = Math.hypot(x - st.x, z - st.z); if (dd < (own ? st.inner + 1 : st.inner + 8)) return false; }   // on another site's levelled skirt is fine, not its middle
      lo = Math.min(lo, h); hi = Math.max(hi, h); n++;
      if (fbm(x * 0.011, z * 0.011, seed + 99, 3) > 0.5) wooded++;
    }
    return hi - lo < Math.max(4, hx * 0.22) && wooded <= n * 0.2;   // gently rolling at most (the hummocks get smoothed)
  };
  // candidates: round the yard, or (once there's one) beside a field already laid, sharing its headland track
  const tries = flag ? 320 : 160;
  for (let t = 0; t < tries && mine.length < want; t++) {
    const k = t < tries * 0.4 ? 1 : t < tries * 0.7 ? 0.75 : 0.55;   // a smaller field where a big one won't go
    const hx = (17 + farmR() * 13) * k, hz = Math.max(7, (10 + farmR() * 7) * k);
    let px, pz;
    if (mine.length && farmR() < 0.6) {
      const q = mine[Math.floor(farmR() * mine.length)], along = farmR() < 0.5, sd = farmR() < 0.5 ? -1 : 1;
      const da = along ? sd * (q.hx + hx + 5) : (farmR() - 0.5) * 6, db = along ? (farmR() - 0.5) * 6 : sd * (q.hz + hz + 5);
      px = q.x + da * ux - db * uz; pz = q.z + da * uz + db * ux;
    } else {
      const a = farmR() * Math.PI * 2, d = R0 + Math.max(hx, hz) * (0.7 + farmR() * 0.6);
      px = cx + Math.cos(a) * d; pz = cz + Math.sin(a) * d;
    }
    const fits = ok(px, pz, hx, hz);
    if (!fits) continue;
    // years of ploughing: the hummocks of broken ground smoothed out of the field (fading out over its margin)
    { const pad = 4, rx = Math.abs(ux) * (hx + pad) + Math.abs(uz) * (hz + pad), rz = Math.abs(uz) * (hx + pad) + Math.abs(ux) * (hz + pad);
      const i0 = Math.max(1, Math.floor((px - rx + HALF) / CELL)), i1 = Math.min(MAP_RES - 1, Math.ceil((px + rx + HALF) / CELL));
      const j0 = Math.max(1, Math.floor((pz - rz + HALF) / CELL)), j1 = Math.min(MAP_RES - 1, Math.ceil((pz + rz + HALF) / CELL));
      for (let pass = 0; pass < 3; pass++) {
        const src = heights.slice();
        for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
          const x = -HALF + i * CELL, z = -HALF + j * CELL, dx = x - px, dz = z - pz;
          const ea = hx + pad - Math.abs(dx * ux + dz * uz), eb = hz + pad - Math.abs(-dx * uz + dz * ux);
          const wgt = smoothstep(0, pad, Math.min(ea, eb));
          if (wgt <= 0) continue;
          let sum = 0;
          for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) sum += src[clamp(j + b, 0, MAP_RES) * N + clamp(i + a, 0, MAP_RES)];
          heights[j * N + i] = lerp(src[j * N + i], sum / 25, wgt);
        }
      } }
    const fr = farmR();
    const plot = { x: px, z: pz, ux, uz, hx, hz, crop: Math.floor(farmR() * 4), fence: fr < 0.35 ? 0 : fr < 0.65 ? 1 : 2, farm: fi, seed: farmR() };
    plots.push(plot); mine.push(plot);
  }
  // a farm out on its own with no room for a field isn't a farm: nothing is built (its track goes too)
  if (flag && !mine.length && flag.title === 'Farm') flag.title = '';   // a farmstead without fields isn't called a farm
  if (!flag && !mine.length) { fm.dropped = true; for (const r of [fm.track, fm.ring]) if (r) roads.splice(roads.indexOf(r), 1); fm.ring = null; return; }
  // the barn: by the field nearest the yard, its cart doorway facing the field across a farm track that runs the
  // length of the field's edge, with a spur back to the yard. Axis-aligned like every building; its gable end (the
  // short side, 12 m) is the doorway wall. The ground under it is levelled.
  if (mine.length) {
    const yardPt = fm.ring ? null : [cx, cz];
    const p = mine.reduce((a, q) => (Math.hypot(q.x - cx, q.z - cz) < Math.hypot(a.x - cx, a.z - cz) ? q : a));
    const vx = -p.uz, vz = p.ux, edges = [];
    for (const sd of [-1, 1]) {
      edges.push({ nx: p.ux * sd, nz: p.uz * sd, off: p.hx, tx: vx, tz: vz, L: p.hz });
      edges.push({ nx: vx * sd, nz: vz * sd, off: p.hz, tx: p.ux, tz: p.uz, L: p.hx });
    }
    for (const e of edges) { e.cx = p.x + e.nx * e.off; e.cz = p.z + e.nz * e.off; e.d = Math.hypot(e.cx - cx, e.cz - cz); }
    edges.sort((a, b) => a.d - b.d);
    const TR = 5;   // the track's centre line, out from the field edge (margin, fence, verge)
    let done = false;
    for (const e of edges) {
      if (done) break;
      const proj = clamp((cx - e.cx) * e.tx + (cz - e.cz) * e.tz, -e.L + 6, e.L - 6);
      for (const sa of [proj, proj - 9, proj + 9, proj - 18, proj + 18, -e.L - 4, e.L + 4]) {
        const long = 16 + 2 * Math.floor(farmR() * 2);
        const xFace = Math.abs(e.nx) > Math.abs(e.nz);   // the doorway faces back toward the field along x (or z)
        const doorWall = xFace ? (e.nx > 0 ? 2 : 3) : (e.nz > 0 ? 0 : 1);
        const w = xFace ? long : 14, d = xFace ? 14 : long;
        const lineD = (x, z) => (x - e.cx) * e.nx + (z - e.cz) * e.nz;   // out from the field edge
        let bx = e.cx + e.tx * sa + e.nx * (TR + 3.5 + (xFace ? w : d) / 2), bz = e.cz + e.tz * sa + e.nz * (TR + 3.5 + (xFace ? w : d) / 2);
        let x0 = 0, z0 = 0;
        for (let k = 0; k < 16; k++) {
          x0 = Math.round(bx - w / 2); z0 = Math.round(bz - d / 2);
          if (Math.min(...[[x0, z0], [x0 + w, z0], [x0, z0 + d], [x0 + w, z0 + d]].map(([x, z]) => lineD(x, z))) >= TR + ROAD_HALF + 1.4) break;
          bx += e.nx * 0.5; bz += e.nz * 0.5;
        }
        const corners = [[x0, z0], [x0 + w, z0], [x0, z0 + d], [x0 + w, z0 + d], [x0 + w / 2, z0 + d / 2]];
        const hs = corners.map(([x, z]) => heightAt(x, z));
        if (Math.max(...hs) - Math.min(...hs) > 3 || Math.min(...hs) < 0.7) continue;
        if (corners.some(([x, z]) => Math.abs(x) > PLAY_BOUND - 10 || Math.abs(z) > PLAY_BOUND - 10 || inPlot(x, z, 3) || inTown(x, z, 4))) continue;
        if (corners.some(([x, z]) => sites.some((st) => Math.hypot(st.x - cx, st.z - cz) > 1 && Math.hypot(x - st.x, z - st.z) < st.inner + 2))) continue;
        if (flag && corners.some(([x, z]) => Math.hypot(x - cx, z - cz) < 14)) continue;   // clear of the capture centre
        if (overlaps(x0, z0, x0 + w, z0 + d, 2.5) || rectNearRoad(x0, z0, x0 + w, z0 + d, 1.5)) continue;
        // the track along the field's edge, a little past both ends
        const tr = [];
        for (let a = -e.L - 5; a <= e.L + 5.01; a += 2.5) tr.push([e.cx + e.tx * a + e.nx * TR, e.cz + e.tz * a + e.nz * TR]);
        if (tr.some(([x, z]) => heightAt(x, z) < 0.4 || inPlot(x, z, 0.5))) continue;
        // and the spur back to the yard (its turning circle, or the flag), from the end nearer it
        const goal = fm.ring ? (() => { const a = Math.atan2(tr[0][1] - cz, tr[0][0] - cx); return [cx + Math.cos(a) * RING, cz + Math.sin(a) * RING]; })() : yardPt;
        let spur = null;
        // it leaves the field track where that passes nearest the yard (a T), or else from an end
        const near = tr.reduce((a, q) => (Math.hypot(q[0] - cx, q[1] - cz) < Math.hypot(a[0] - cx, a[1] - cz) ? q : a));
        for (const E of [near, ...[tr[0], tr[tr.length - 1]].sort((a, b) => Math.hypot(a[0] - goal[0], a[1] - goal[1]) - Math.hypot(b[0] - goal[0], b[1] - goal[1]))]) {
          // a farm on a flag: the nearest road (the ones into the flag) rather than the flag itself, among the cover
          let g2 = goal;
          if (fm.ring) { const a = Math.atan2(E[1] - cz, E[0] - cx); g2 = [cx + Math.cos(a) * RING, cz + Math.sin(a) * RING]; }
          else {
            let bd = 70;
            for (const r of roads) if (!r.infantry && !r.ring) for (const q of r.pts) { const dd = Math.hypot(q[0] - E[0], q[1] - E[1]); if (dd < bd && Math.hypot(q[0] - cx, q[1] - cz) > 10) { bd = dd; g2 = q; } }
          }
          const mx = (E[0] + g2[0]) / 2 + (farmR() - 0.5) * 4, mz = (E[1] + g2[1]) / 2 + (farmR() - 0.5) * 4;
          const sp = chaikin([E, [mx, mz], g2]);
          const segs = [];
          for (let i = 1; i < sp.length; i++) for (let u = 0; u < 1; u += 0.25) segs.push([sp[i - 1][0] + (sp[i][0] - sp[i - 1][0]) * u, sp[i - 1][1] + (sp[i][1] - sp[i - 1][1]) * u]);
          if (segs.every(([x, z]) => heightAt(x, z) > 0.4 && !inPlot(x, z, 0.5) && !overlaps(x - 1, z - 1, x + 1, z + 1, 0) && !(x > x0 - 2.5 && x < x0 + w + 2.5 && z > z0 - 2.5 && z < z0 + d + 2.5))) { spur = sp; break; }
        }
        // level the barn's floor, fading into the land round it
        const y0 = hs.reduce((a, b) => a + b, 0) / hs.length, pad = 3;
        { const i0 = Math.max(0, Math.floor((x0 - 1 - pad + HALF) / CELL)), i1 = Math.min(MAP_RES, Math.ceil((x0 + w + 1 + pad + HALF) / CELL));
          const j0 = Math.max(0, Math.floor((z0 - 1 - pad + HALF) / CELL)), j1 = Math.min(MAP_RES, Math.ceil((z0 + d + 1 + pad + HALF) / CELL));
          for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
            const x = -HALF + i * CELL, z = -HALF + j * CELL;
            const out = Math.max(x0 - 1 - x, x - (x0 + w + 1), z0 - 1 - z, z - (z0 + d + 1), 0);
            heights[j * N + i] = lerp(heights[j * N + i], y0, smoothstep(pad, 0, out));
          } }
        // the apron in front of the cart doorway stays clear (no bush or tree in the way)
        { const ax = doorWall === 2 ? [x0 - 6, x0] : doorWall === 3 ? [x0 + w, x0 + w + 6] : [x0 + w / 2 - 3, x0 + w / 2 + 3];
          const az = doorWall === 0 ? [z0 - 6, z0] : doorWall === 1 ? [z0 + d, z0 + d + 6] : [z0 + d / 2 - 3, z0 + d / 2 + 3];
          rects.push([ax[0], az[0], ax[1], az[1]]); }
        placeHouse(x0, z0, w, d, y0, { doorWall, cond: farmR() < 0.55 ? 0 : 1, storeys: 2, barn: true, noPartition: true, chimney: false, roof: 'gable', ridge: xFace ? 'x' : 'z', tint: BARN_TINTS[Math.floor(farmR() * BARN_TINTS.length)] });
        // a short track from the field (its edge: the fence leaves a gateway where a track crosses it) across the
        // field-edge track and straight in at the cart doorway
        let stub = null;
        { const bn = buildings[buildings.length - 1], [, da0, da1] = bn.barnDoor, am = (da0 + da1) / 2;
          const ox = doorWall === 2 ? -1 : doorWall === 3 ? 1 : 0, oz = doorWall === 0 ? -1 : doorWall === 1 ? 1 : 0;
          const D = doorWall < 2 ? [am, doorWall === 0 ? z0 : z0 + d] : [doorWall === 2 ? x0 : x0 + w, am];
          const D1 = [D[0] + ox * 4, D[1] + oz * 4];
          const along = (q) => (q[0] - e.cx) * e.tx + (q[1] - e.cz) * e.tz;
          const M = [e.cx + e.tx * along(D1) + e.nx * TR, e.cz + e.tz * along(D1) + e.nz * TR];
          const F = [e.cx + e.tx * along(D1) + e.nx * 0.3, e.cz + e.tz * along(D1) + e.nz * 0.3];
          if (Math.abs(along(D1)) < e.L - 1) stub = chaikin([[D[0] - ox * 0.5, D[1] - oz * 0.5], D1, M, F]);
          else stub = chaikin([[D[0] - ox * 0.5, D[1] - oz * 0.5], D1, M]);   // the doorway is past the field's end: just to the track
        }
        for (const [k, pts] of [['b', tr], ['s', spur], ['d', stub]]) if (pts) {
          const road = { from: `~B${fi}${k}`, to: `~B${fi}${k}e`, pts, spans: [], infantry: false, bridges: [], track: true };
          roads.push(road);
          for (const q of pts) { const g = rgKey(q[0], q[1]); (roadGrid.get(g) || roadGrid.set(g, []).get(g)).push(q); }
        }
        done = true; break;
      }
    }
  }
  // the yard: the farmhouse (and a shed at some), round the turning circle
  const specs = ['house'];
  if (farmR() < 0.5) specs.push('shed');
  for (const kind of specs) for (let t = 0; t < 150; t++) {
    let w = kind === 'house' ? 8 + 2 * Math.floor(farmR() * 2) : 6;
    let d = kind === 'house' ? 6 + 2 * Math.floor(farmR() * 2) : 6;
    if (farmR() < 0.5) [w, d] = [d, w];
    const ang = farmR() * Math.PI * 2, dist = (flag ? 12 : 10) + farmR() * (flag ? 12 : 8);
    const x0 = Math.round(cx + Math.cos(ang) * dist - w / 2), z0 = Math.round(cz + Math.sin(ang) * dist - d / 2);
    if ([[x0, z0], [x0 + w, z0], [x0, z0 + d], [x0 + w, z0 + d]].some(([x, z]) => Math.hypot(x - cx, z - cz) > lim)) continue;
    if (flag && Math.hypot(clamp(cx, x0, x0 + w) - cx, clamp(cz, z0, z0 + d) - cz) < 7) continue;   // the capture centre stays open
    if (overlaps(x0, z0, x0 + w, z0 + d, flag ? 3 : 2.5) || rectNearRoad(x0, z0, x0 + w, z0 + d, 1.2)) continue;
    const dx = cx - (x0 + w / 2), dz = cz - (z0 + d / 2), doorWall = Math.abs(dx) > Math.abs(dz) ? (dx > 0 ? 3 : 2) : (dz > 0 ? 1 : 0);
    const cr = farmR(), cond = cr < 0.35 ? 0 : cr < 0.85 ? 1 : 2;
    placeHouse(x0, z0, w, d, y, kind === 'house' ? { doorWall, cond, storeys: farmR() < 0.5 ? 2 : 1 }
      : { doorWall, cond: Math.min(cond, 1), storeys: 1, hall: true, noPartition: true, chimney: false, roof: 'gable', tint: BARN_TINTS[Math.floor(farmR() * BARN_TINTS.length)] });
    break;
  }
});
}
