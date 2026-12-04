// The destroyed convoy (CONVOY): a column of one side's vehicles caught on a road out past the combat area and shot to
// pieces - the lead and the tail knocked out first to trap the rest, the others slewed off into the ditches trying to get
// out, a jeep rolled over, a tank's turret blown off - some still burning, their ammunition cooking off now and then.
// Scenery only: where it lies comes from the map alone (convoySite), so every client sees the same wrecks; it's drawn
// with the game's own vehicles as wrecks, and its fires are the client's (main.js drawConvoy); nothing reaches the fight.

// near / far: the stretch of road it may lie on, m past the square's edge (the combat line is 12 m inside it; the guard's
// 10 s don't reach `near` on foot, and past `far` the skirt ends); gap: from one vehicle to the next along the road (m);
// n: how many vehicles; ditch: how far off the road's line a vehicle that left it lies (m); clear: how far from the
// skirt's farmsteads; slope: the steepest ground (rise over run) it lies on; kinds: the vehicle types it's made of (VT: tank 0, jeep 1, APC 5, AA gun 6)
export const CONVOY = { near: 62, far: 138, gap: [13, 19], n: [5, 7], ditch: [2.5, 5.5], clear: 30, slope: 0.3, kinds: [5, 1, 0, 5, 1, 6, 1, 0] };

// a small seeded stream (the map's seed and a salt): the same numbers on every client
function stream(seed, salt) {
  let a = (Math.floor(seed * 2654435761) ^ (salt * 40503)) >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// the vehicle's tilt on the ground under it (as vehicles.js groundTilt: pitch nose up, roll right side up)
function tilt(map, x, z, yaw, L, W) {
  const fx = -Math.sin(yaw), fz = -Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw);
  const hf = map.heightAt(x + fx * L, z + fz * L), hb = map.heightAt(x - fx * L, z - fz * L);
  const hr = map.heightAt(x + rx * W, z + rz * W), hl = map.heightAt(x - rx * W, z - rz * W);
  return [Math.atan2(hf - hb, 2 * L), Math.atan2(hr - hl, 2 * W), (hf + hb + hr + hl) / 4];
}
const SIZE = { 0: [2.9, 1.6], 1: [1.9, 0.9], 5: [2.7, 1.45], 6: [2.9, 1.6] };   // (half length, half width each type stands on)

// clear(x, z, r): whether a spot is clear of the other showpieces (the client's: main.js builds it from their sites)
// -> null (none: the archipelago, or no road out there long enough), or { team (whose convoy it was), x, z (its middle),
// cars: [{ type, x, y, z, yaw, pitch, roll, turret, fire (0: burnt out; else how big its fire is), cook (whether its
// ammunition cooks off) }] }
export function convoySite(map, clear = () => true) {
  const C = CONVOY, sk = map.skirt;
  if (!sk || !map.hqs || map.hqs.length < 2 || map.biome === 'islands') return null;
  const half = map.half, rnd = stream(map.seed ?? 0, 4243);
  const n = C.n[0] + Math.floor(rnd() * (C.n[1] - C.n[0] + 1)), need = (n - 1) * (C.gap[0] + C.gap[1]) / 2 + 8;
  const out = (x, z) => Math.max(Math.abs(x), Math.abs(z)) - half;
  const steep = (x, z) => Math.hypot(map.heightAt(x + 4, z) - map.heightAt(x - 4, z), map.heightAt(x, z + 4) - map.heightAt(x, z - 4)) / 8 > C.slope;
  const ok = (x, z) => { const d = out(x, z); return d >= C.near && d <= C.far && map.heightAt(x, z) > 0.4 && !steep(x, z) && !(sk.farms || []).some((f) => Math.hypot(f.x - x, f.z - z) < C.clear) && clear(x, z, 10); };
  // every road out there: its stretches lying wholly in the band, the longest of each (cut into metres along it)
  const runs = [];
  for (const r of sk.roads || []) {
    let cur = null;
    for (let i = 0; i + 1 < r.pts.length; i++) {
      const [ax, az] = r.pts[i], [bx, bz] = r.pts[i + 1], L = Math.hypot(bx - ax, bz - az);
      for (let s = 0; s < L; s += 2) {
        const x = ax + (bx - ax) * s / L, z = az + (bz - az) * s / L;
        if (ok(x, z)) { cur ||= []; cur.push([x, z, (bx - ax) / L, (bz - az) / L]); } else { if (cur && cur.length * 2 >= need) runs.push(cur); cur = null; }
      }
    }
    if (cur && cur.length * 2 >= need) runs.push(cur);
  }
  if (!runs.length) return null;
  runs.sort((a, b) => b.length - a.length);
  const run = runs[Math.floor(rnd() * Math.min(2, runs.length))];   // (one of the two longest)
  const dir = rnd() < 0.5 ? 1 : -1;   // which way it was driving
  const pts = dir > 0 ? run : run.slice().reverse();
  let s = rnd() * Math.max(0, pts.length * 2 - need);
  const mx = pts[Math.floor(pts.length / 2)][0], mz = pts[Math.floor(pts.length / 2)][1];
  const team = Math.hypot(map.hqs[0].x - mx, map.hqs[0].z - mz) < Math.hypot(map.hqs[1].x - mx, map.hqs[1].z - mz) ? 0 : 1;
  const k0 = Math.floor(rnd() * 3), cars = [];
  for (let i = 0; i < n; i++) {
    const p = pts[Math.min(pts.length - 1, Math.round(s / 2))], type = C.kinds[(k0 + i) % C.kinds.length];
    const fx = p[2] * dir, fz = p[3] * dir;   // (the way it was driving)
    const last = i === n - 1, first = i === 0;
    // the lead and the tail stopped where they were hit, a little askew; the others ran for the ditches
    const off = first || last ? (rnd() - 0.5) * 1.2 : (rnd() < 0.5 ? -1 : 1) * (C.ditch[0] + rnd() * (C.ditch[1] - C.ditch[0])) * (rnd() < 0.8 ? 1 : 0.2);
    const sl = first || last ? (rnd() - 0.5) * 0.5 : Math.sign(off || 1) * (0.25 + rnd() * 0.6) * (rnd() < 0.2 ? -1 : 1);
    const yaw = Math.atan2(-fx, -fz) - sl;
    const [hl, hw] = SIZE[type] || SIZE[0];
    // (off: to the right of the way; where that side falls away too steeply, the other, else it stopped on the road)
    let x, z, pitch, roll, y;
    for (const o of [off, -off, off * 0.15]) {
      x = p[0] - fz * o; z = p[1] + fx * o;
      [pitch, roll, y] = tilt(map, x, z, yaw, hl, hw);
      if (Math.abs(pitch) < 0.45 && Math.abs(roll) < 0.45) break;
    }
    let rolled = 0;
    if (type === 1 && !first && !last && !cars.some((c) => c.rolled)) { rolled = rnd() < 0.5 ? 1 : -1; roll += rolled * (Math.PI / 2 + 0.15); y += hw + 0.15; }   // (on its side)
    cars.push({ type, x, y: y - 0.12, z, yaw, pitch, roll, rolled,
      turret: yaw + (rnd() - 0.5) * 1.6,
      fire: first || last || rnd() < 0.25 ? 0.6 + rnd() * 0.5 : 0, cook: type !== 1 && rnd() < 0.7 });
    s += C.gap[0] + rnd() * (C.gap[1] - C.gap[0]);
  }
  return { team, x: mx, z: mz, cars };
}
