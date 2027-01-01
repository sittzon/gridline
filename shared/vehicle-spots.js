// Where the newer vehicles stand (docs/aaa-plan.md Stage 3): the server places them itself when it loads a map, so no
// map file changes (generated, saved and base maps alike, and every map's fingerprint stands). Spawns come after
// the map's own (map.vehicleSpawns, their ids first): per team an IFV-6 APC, a FLAK-2 AA gun and an HC-40 transport on
// clear, level, dry ground near its HQ, and a TOW launcher a little toward the enemy; an HMG nest beside each flag,
// facing out of it (its make the nearer HQ's team; whoever mans it takes it); on a strike round's map two more round
// each AA bunker, facing out of the base. A spot that can't be found is left out.
// Only the server's side (generation keeps its trenches off them, gen/digin.js): it plays them, and clients learn of them from the snapshots.
import { VT, VDEF } from './vehicles.js';
import { WATER_LEVEL } from './map.js';
import { BUNKER } from './constants.js';

const NEED = {   // clear radius (m), how level (m of height spread), how far from HQ (min, max: searched outward, the nearest spot taken)
  [VT.APC]: { r: 4.5, flat: 0.8, from: 18, to: 120 },
  [VT.AA]: { r: 4.5, flat: 0.9, from: 18, to: 120 },
  [VT.TRANSPORT]: { r: 7.5, flat: 1.3, from: 22, to: 200 },   // (the HC-40's 14 m fuselage; a pad that also fits a small home island or a steep alpine valley)
  [VT.ATGUN]: { r: 2.2, flat: 0.6, from: 28, to: 70 },
};

export const NEWER = new Set([VT.APC, VT.AA, VT.TRANSPORT, VT.HMG, VT.ATGUN]);

export function extraVehicleSpawns(map) {
  if (map._extraSpawns) return map._extraSpawns;
  // a map that has them already (put where they stand in the level editor, which writes every one out) gets no more
  if (map.vehicleSpawns.some((sp) => NEWER.has(sp.type))) return (map._extraSpawns = []);
  const taken = map.vehicleSpawns.map((sp) => [sp.x, sp.z, 8]);
  const bound = (map.playBound ?? 180) - 15, out = [];
  const dry = (x, z) => (map.solidAt ? map.solidAt(x, z) : map.heightAt(x, z)) > WATER_LEVEL + 0.4;
  const clear = (x, z, r, flat) => {
    if (Math.abs(x) > bound || Math.abs(z) > bound || !dry(x, z)) return false;
    const h = map.heightAt(x, z);
    for (let k = 0; k < 8; k++) {
      const a = k * Math.PI / 4, px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
      if (!dry(px, pz) || Math.abs(map.heightAt(px, pz) - h) > flat) return false;
    }
    if (map.queryBoxes(x - r, h - 0.5, z - r, x + r, h + 4, z + r, []).length) return false;
    for (const t of map.trees || []) if (Math.abs(t.x - x) < r + 2.5 && Math.abs(t.z - z) < r + 2.5 && Math.hypot(t.x - x, t.z - z) < r + 2.5) return false;   // (out from under the trees: a canopy hides it, a trunk blocks it)
    for (const b of map.bushes || []) if (Math.abs(b.x - x) < r + 2 && Math.abs(b.z - z) < r + 2 && Math.hypot(b.x - x, b.z - z) < r * 0.5 + (b.r ?? 1) * 0.6) return false;   // (nor in a bush: a gun in one can't be seen; a hull may stand in its edge)
    for (const [tx, tz, tr] of taken) if (Math.hypot(tx - x, tz - z) < tr + r) return false;
    if (map.roads?.length && map.roadDist && map.roadDist(x, z) < 2.5) return false;   // (not on a road: it'd block it)
    return true;
  };
  const place = (type, team, cx, cz, need, yaw, toward) => search(type, team, cx, cz, need, yaw, toward)
    || search(type, team, cx, cz, { r: need.r * 0.85, flat: need.flat * 1.6, from: need.from, to: need.to * 1.6 }, yaw, toward);   // (a cramped HQ: a little less level, further out)
  const search = (type, team, cx, cz, need, yaw, toward) => {
    for (let r = need.from; r <= need.to; r += 3) {
      for (let k = 0; k < 24; k++) {
        // (the side toward the enemy first, round from there)
        const a = toward + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (Math.PI / 12), x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
        if (!clear(x, z, need.r, need.flat)) continue;
        taken.push([x, z, need.r + 2]);
        out.push({ type, team, x, z, yaw: yaw ?? Math.atan2(-(Math.cos(toward)), -(Math.sin(toward))), extra: true });
        return true;
      }
    }
    return false;
  };
  for (const team of [0, 1]) {
    const hq = map.hqs?.[team], foe = map.hqs?.[1 - team];
    if (!hq || !foe) continue;
    const toward = Math.atan2(foe.z - hq.z, foe.x - hq.x);   // (in x, z: the angle a spot's offset is laid along)
    const face = Math.atan2(-(foe.x - hq.x), -(foe.z - hq.z));   // (a vehicle's yaw facing the enemy: -z is yaw 0)
    for (const type of [VT.APC, VT.AA, VT.TRANSPORT, VT.ATGUN]) place(type, team, hq.x, hq.z, NEED[type], face, toward);
  }
  // an HMG nest beside each flag, facing out of its square (the nearer HQ's make)
  for (const f of map.flags || []) {
    const d0 = Math.hypot(f.x - (map.hqs?.[0]?.x ?? 0), f.z - (map.hqs?.[0]?.z ?? 0)), d1 = Math.hypot(f.x - (map.hqs?.[1]?.x ?? 0), f.z - (map.hqs?.[1]?.z ?? 0));
    const team = d0 <= d1 ? 0 : 1, foe = map.hqs?.[1 - team] ?? { x: 0, z: 0 };
    const toward = Math.atan2(foe.z - f.z, foe.x - f.x);
    for (let r = 9; r <= 18; r += 1.5) {
      let done = false;
      for (let k = 0; k < 16 && !done; k++) {
        const a = toward + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (Math.PI / 8), x = f.x + Math.cos(a) * r, z = f.z + Math.sin(a) * r;
        if (!clear(x, z, 1.8, 0.5)) continue;
        taken.push([x, z, 3.5]);
        out.push({ type: VT.HMG, team, x, z, yaw: Math.atan2(-(x - f.x), -(z - f.z)), extra: true });   // (its gun outward)
        done = true;
      }
      if (done) break;
    }
  }
  // a strike round's AA bunkers (shared/gen/base.js): two more nests round each, the defenders', facing out from it -
  // spread all round it with the flag's own nest: a third of a turn apart (each as near its bearing as there's room,
  // up to 80 degrees off it), 13-25 m from the bunker's middle, and off the ways in (a corridor along the bunker's long
  // axis at both ends: its front door, a hill bunker's pit)
  const B = map.base;
  for (const b of B?.bunkers || []) {
    const S = BUNKER[b.kind || 'box'];
    const local = (x, z) => {   // (world -> the bunker's frame: shared/gen/base.js frame)
      const dx = x - b.cx, dz = z - b.cz, [a, c] = b.o === 0 ? [dx, dz] : b.o === 1 ? [dz, -dx] : b.o === 2 ? [-dx, -dz] : [-dz, dx];
      return [a + S.W / 2, c + S.D / 2];
    };
    const mine = out.filter((q) => q.type === VT.HMG && Math.hypot(q.x - b.cx, q.z - b.cz) < 26).map((q) => [q.x, q.z]);   // (the flag's own)
    const from = mine.length ? Math.atan2(mine[0][1] - b.cz, mine[0][0] - b.cx) : Math.atan2(b.cz - B.z, b.cx - B.x);
    const bearings = mine.length ? [from + 2 * Math.PI / 3, from - 2 * Math.PI / 3] : [from, from + 2 * Math.PI / 3, from - 2 * Math.PI / 3];
    let added = 0;
    for (const aim of bearings) {
      if (added >= 2) break;
      let spot = null;
      for (let k = 0; k <= 16 && !spot; k++) {
        const a = aim + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (Math.PI / 18);
        for (let r = 13; r <= 25 && !spot; r += 1.5) {
          const x = b.cx + Math.cos(a) * r, z = b.cz + Math.sin(a) * r, [u, v] = local(x, z);
          if (Math.abs(v - S.D / 2) < 4.5 && (u < 2 || u > S.W - 2)) continue;   // (the ways in)
          if (mine.some(([mx, mz]) => Math.hypot(mx - x, mz - z) < 14)) continue;
          if (!clear(x, z, 1.8, 0.5)) continue;
          spot = [x, z];
        }
      }
      if (!spot) continue;
      const [x, z] = spot;
      taken.push([x, z, 3.5]); mine.push(spot); added++;
      out.push({ type: VT.HMG, team: B.team, x, z, yaw: Math.atan2(-(x - b.cx), -(z - b.cz)), extra: true });   // (its gun out, away from the bunker)
    }
  }
  // and by each bunker a tank and a jeep of the defenders', on level ground 16-40 m out between its nests, facing out
  for (const b of B?.bunkers || []) {
    const out0 = Math.atan2(b.cz - B.z, b.cx - B.x);   // (away from the base's middle first)
    for (const [type, need] of [[VT.TANK, { r: 4.5, flat: 1.0 }], [VT.JEEP, { r: 3.2, flat: 0.9 }]]) {
      let spot = null;
      for (let r = 16; r <= 40 && !spot; r += 2) {
        for (let k = 0; k < 24 && !spot; k++) {
          const a = out0 + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (Math.PI / 12), x = b.cx + Math.cos(a) * r, z = b.cz + Math.sin(a) * r;
          if (clear(x, z, need.r, need.flat)) spot = [x, z];
        }
      }
      if (!spot) continue;
      const [x, z] = spot;
      taken.push([x, z, need.r + 2]);
      out.push({ type, team: B.team, x, z, yaw: Math.atan2(-(x - b.cx), -(z - b.cz)), extra: true });
    }
  }
  for (const sp of out) if (!VDEF[sp.type]) throw new Error('vehicle-spots: unknown type ' + sp.type);
  map._extraSpawns = out;
  return out;
}
