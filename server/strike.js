// Strike mode (docs/strike-plan.md): the server's side of a strike round - the defenders' targets, the base's
// integrity, and (phase 1) bombs dropped by command, before anything flies. The server's alone: clients get the
// integrity, reserve and clock in the snapshot's strike part.
import { STRIKE } from '../shared/constants.js';

// which side attacks this round: the roles swap every round, and the first round's attacker comes from the seed
export const attackerFor = (round, seed) => ((round - 1) + (seed & 1)) % 2;

// the level a strike round is built from: the level with that round's defenders' base laid out on it
// (shared/gen/base.js; MapFiles.build), a map of its own under '<key>!strike<team>' - a saved map's with its hash, or one saved again
// had been played as it was before (MapStore keeps what it built by key)
export function strikeLevel(info, round) {
  const team = 1 - attackerFor(round, info.seed);
  return { key: `${info.key}!strike${team}${info.hash ? `@${info.hash.slice(0, 12)}` : ''}`, strike: team, def: info, seed: info.seed, name: info.name, biome: info.biome, size: info.size };
}

// Phase 1's targets: the buildings nearest the defenders' HQ (STRIKE.targets of them within STRIKE.reach m; at
// least three whatever the distance, so a bare HQ still has something to bomb). Each { building, boxes: [box ids],
// vol: the boxes' volume, value, x, z }. Phase 2 puts a generated base here (shared/gen/base.js).
export function placeholderTargets(map, team) {
  const hq = map.hqs[team];
  const rows = [];
  for (const b of map.buildings) {
    const ids = [...new Set([...(b.wallIds || []), ...(b.topIds || []), ...(b.roofIds || []), ...(b.slabIds || []), ...(b.stairIds || [])])]
      .filter((id) => map.boxes[id]?.destructible);
    if (!ids.length) continue;
    const x = (b.x0 + b.x1) / 2, z = (b.z0 + b.z1) / 2;
    rows.push({ building: b.id, boxes: ids, x, z, d: Math.hypot(x - hq.x, z - hq.z) });
  }
  rows.sort((a, b) => a.d - b.d);
  const near = rows.filter((r) => r.d <= STRIKE.reach).slice(0, STRIKE.targets);
  const picked = near.length >= 3 ? near : rows.slice(0, 3);
  return picked.map((r) => {
    let vol = 0;
    for (const id of r.boxes) vol += boxVolume(map.boxes[id]);
    return { building: r.building, boxes: r.boxes, vol, value: 1, x: r.x, z: r.z };
  });
}

export const boxVolume = (b) => { const lo = b.lmin || b.min, hi = b.lmax || b.max; return Math.max(0, hi[0] - lo[0]) * Math.max(0, hi[1] - lo[1]) * Math.max(0, hi[2] - lo[2]); };

// what's left of the targets: the value-weighted share of their volume still standing (0..1)
export function integrityOf(map, targets) {
  let sum = 0, left = 0;
  for (const t of targets) {
    if (!t.vol) continue;
    let up = 0;
    for (const id of t.boxes) if (map.alive[id]) up += boxVolume(map.boxes[id]);
    sum += t.value; left += t.value * (up / t.vol);
  }
  return sum ? left / sum : 1;
}

// where a bomb falling straight down at (x, z) bursts: the first box or the ground under it
export function bombPoint(map, x, z) {
  const top = 400, hit = map.raycast(x, top, z, 0, -1, 0, top + 200);
  const y = hit.kind ? top - hit.t : map.heightAt(x, z);
  return Math.max(y, map.heightAt(x, z)) + 0.3;
}

// a stick of bombs along a run through (x, z) heading yaw: n of them gap m apart, the middle of the stick on the point
export function stickPoints(x, z, yaw, n = STRIKE.stick.n, gap = STRIKE.stick.gap) {
  const dx = Math.sin(yaw), dz = Math.cos(yaw), out = [];
  for (let i = 0; i < n; i++) { const k = (i - (n - 1) / 2) * gap; out.push([x + dx * k, z + dz * k]); }
  return out;
}
