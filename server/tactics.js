// What the bots know of the battle as a side, and what they make of it (bots.js calls these): which flags have somebody
// going already and which nobody, which are held thinly, where a squad comes in from the side, where a soldier holding a
// flag stands, and how he moves while a fight has gone out of sight.
import { TICK_RATE, FLAG, SQUAD_SIZE } from '../shared/constants.js';
import { WATER_LEVEL } from '../shared/map.js';
import { clamp } from '../fieldkit/core/math.js';

// want    soldiers a flag that isn't ours is worth sending: a capture goes no faster with more than FLAG.maxMul over
//         the enemy's, so that many and one, and one for each enemy known there, at most `most`
// spare   what each one more than wanted takes off a flag (its score, beside `far` a metre of the way)
// thin    what a flag nobody is going to, and with no enemy known there, gains
// stay    what the flag he's already going to gains, so he doesn't turn round half-way
// near    m round a flag within which an enemy counts as there
// squad   what the flag his squad's bot leader goes to gains, so they come as four and not one by one
// flank   from the side: m out from the flag, how far round (rad), the chance (more with skill), from how far off
// lost    s the gun stays on where an enemy went out of sight
// trench  a flag of ours with a trench near it (within `from` m) that faces the trouble (its front within acos(front) of the way there):
//         while it's quiet `sentries` stand on its fire step in place of the flag's guard, for secs (from, to), within `walk` m of it; with an
//         enemy known within `fight` m before it, whoever is within `close`. (More of them in quiet times lost their side the battle: 5
//         rounds won of 16.) step: m to a fire step from which he'd rather fight someone far off than in the open. side: only that side
//         does any of it (a trial of old against new; null both)
export const TACTICS = {
  want: FLAG.maxMul + 1, most: 7, spare: 2.2, far: 0.02, thin: 2, stay: 1.5, near: 40, squad: 2.5,
  flank: { out: 42, turn: [0.9, 1.5], chance: 0.15, skill: 0.5, from: [60, 170], secs: 25 }, lost: 3,
  trench: { from: 85, walk: 70, front: 0.35, sentries: 1, fight: 80, close: 45, secs: [25, 45], get: 25, step: 12, side: null },
};

// ---- the flags as a side sees them, worked out twice a second for each side ----
// per flag: bound (ours making for it or on it, by squad too), on (ours in its circle), foes (enemies known there: spotted,
// fought by one of ours, or on a flag of ours, which the HUD shows as contested - never one nobody has seen)
export function sideView(g, team) {
  const V = g._tactics ||= [null, null], was = V[team];
  if (was && was.map === g.map && g.tick - was.tick < TICK_RATE / 2 && g.tick >= was.tick) return was;
  const flags = g.map.flags, n = flags.length;
  const v = V[team] = { map: g.map, tick: g.tick, bound: new Array(n).fill(0), on: new Array(n).fill(0), foes: new Array(n).fill(0), squads: flags.map(() => new Map()), front: -1, known: new Set() };
  for (const p of g.players.values()) if (p.team === team && p.alive && p.bot?.target?.alive) v.known.add(p.bot.target);
  for (const p of g.players.values()) {
    if (!p.alive) continue;
    if (p.team === team) {
      let to = p.bot ? p.bot.goalFlag : -1;
      for (let i = 0; i < n; i++) {
        const d = Math.hypot(p.s.x - flags[i].x, p.s.z - flags[i].z);
        if (d < FLAG.radius) { v.on[i]++; if (!p.bot) to = i; }
        else if (!p.bot && to < 0 && d < TACTICS.near) to = i;   // (a player says nothing of where they're going: the flag they're at)
      }
      if (to >= 0 && to < n) { v.bound[to]++; v.squads[to].set(p.squad, (v.squads[to].get(p.squad) || 0) + 1); }
    } else {
      const seen = v.known.has(p) || (p.spotUntil > g.tick && p.spotTeam === team);
      for (let i = 0; i < n; i++) {
        const d = Math.hypot(p.s.x - flags[i].x, p.s.z - flags[i].z);
        if (seen ? d < TACTICS.near : d < FLAG.radius && g.flags[i].owner === team) v.foes[i]++;
      }
    }
  }
  // the flag of ours nearest to one that isn't: where the next attack comes
  let bd = Infinity;
  for (let i = 0; i < n; i++) if (g.flags[i].owner === team) for (let k = 0; k < n; k++) {
    if (g.flags[k].owner === team) continue;
    const d = Math.hypot(flags[i].x - flags[k].x, flags[i].z - flags[k].z);
    if (d < bd) { bd = d; v.front = i; }
  }
  return v;
}

// how many of ours flag i is worth, as things stand
export function wanted(g, team, v, i) {
  const T = TACTICS;
  if (g.flags[i].owner !== team) return Math.min(T.most, T.want + v.foes[i]);
  return v.foes[i] ? Math.min(T.most, v.foes[i] + 2) : i === v.front ? 1 : 0;
}

// flag i to a soldier (or, as its leader, a squad) of `team` standing at (x, z): higher is better. `brain` leaves himself out
// of the count, `squad` his whole squad too (they go where he goes)
export function flagScore(g, team, i, x, z, brain = null, squad = -1) {
  const T = TACTICS, v = sideView(g, team), f = g.map.flags[i], own = g.flags[i].owner, want = wanted(g, team, v, i);
  let others = v.bound[i];
  if (squad >= 0) others -= v.squads[i].get(squad) || 0;
  else if (brain && brain.goalFlag === i) others--;
  const more = squad >= 0 ? SQUAD_SIZE : 1;
  let s = -Math.hypot(f.x - x, f.z - z) * T.far;
  if (own === team) s += v.foes[i] ? 8 : i === v.front && others < want ? 1.5 : -2;   // being taken; the front's guard; quiet
  else {
    s += 3 + (own < 0 ? 1 : 0);
    if (!v.foes[i] && others <= 0) s += T.thin;                      // nobody of ours going, nobody of theirs seen there
    else if (v.on[i] && others < want) s += 1.5;                     // a capture under way, short of hands
    s -= v.foes[i] * 0.4;
  }
  s -= Math.max(0, others + more - Math.max(want, more)) * T.spare / more ** 0.5;
  if (brain && brain.goalFlag === i) s += T.stay;
  return s;
}

// ---- from the side ----
// a point `out` m from flag i, well round it from the way (x, z) comes, that can be walked to: dry, no cliff, nothing built
// there. null where there's none
export function flankSpot(g, i, x, z, side) {
  const F = TACTICS.flank, map = g.map, f = map.flags[i], from = Math.atan2(x - f.x, z - f.z);
  for (const sd of [side, -side]) for (const turn of F.turn) {
    const a = from + sd * turn, fx = f.x + Math.sin(a) * F.out, fz = f.z + Math.cos(a) * F.out;
    if (Math.abs(fx) > map.playBound - 12 || Math.abs(fz) > map.playBound - 12) continue;
    const y = map.heightAt(fx, fz);
    if (map.queryBoxes(fx - 0.6, y + 0.2, fz - 0.6, fx + 0.6, y + 1.8, fz + 0.6, []).length) continue;
    if (walkable(map, x, z, fx, fz) && walkable(map, fx, fz, f.x, f.z)) return [fx, fz];
  }
  return null;
}
// straight across country from a to b: no water over the knees, nothing steeper than a man runs up
export function walkable(map, ax, az, bx, bz) {
  const L = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(L / 4));
  let was = map.heightAt(ax, az);
  for (let k = 1; k <= n; k++) {
    const y = map.heightAt(ax + (bx - ax) * k / n, az + (bz - az) * k / n);
    if (y < WATER_LEVEL - 0.6 || Math.abs(y - was) > 0.55 * L / n) return false;
    was = y;
  }
  return true;
}

// ---- holding a flag ----
// which way the trouble comes from at flag i: the nearest enemy known, else the nearest flag that isn't ours, else their HQ
export function threatTo(g, team, i) {
  const f = g.map.flags[i], v = sideView(g, team);
  let best = null, bd = 90;
  for (const o of v.known) if (o.alive) { const d = Math.hypot(o.s.x - f.x, o.s.z - f.z); if (d < bd) { bd = d; best = [o.s.x, o.s.z]; } }
  if (best) return best;
  bd = Infinity;
  g.map.flags.forEach((q, k) => { if (k === i || g.flags[k].owner === team) return; const d = Math.hypot(q.x - f.x, q.z - f.z); if (d < bd) { bd = d; best = [q.x, q.z]; } });
  const hq = g.map.hqs[1 - team];
  return best || [hq.x, hq.z];
}
// the trenches (shared/trenches.js) that cover flag i for `team`: near it, their fire steps toward where the trouble comes from
export function trenchesFor(g, team, i) {
  const T = TACTICS.trench, all = g.map.trenches; if (!all?.length || (T.side !== null && T.side !== team)) return [];
  const v = sideView(g, team); if (v.trenches?.[i]) return v.trenches[i];
  const f = g.map.flags[i], [tx, tz] = threatTo(g, team, i);
  return (v.trenches ||= [])[i] = all.filter((t) => t.bays && Math.hypot(t.x - f.x, t.z - f.z) < T.from && facing(t, tx, tz) > T.front);
}
// how squarely a trench's front lies toward a place: 1 straight at it, -1 with its back to it
export const facing = (t, x, z) => { const dx = x - t.x, dz = z - t.z; return (dz * t.c - dx * t.s) / (Math.hypot(dx, dz) || 1); };
// the places on its fire steps, [x, z] each, two a bay
export const stepsOf = (t) => (t.posts ||= t.plan.filter((r) => r[4] === 'step').flatMap((r) => [r[0] + 1.5, r[2] - 1.5].map((u) => [t.X(u, 1.6), t.Z(u, 1.6)])));
// one of them for him, near and nobody's yet, or null: { at, trench, until }
export function trenchPost(g, brain, i) {
  const T = TACTICS.trench, p = brain.p, s = p.s; let best = null, bd = T.walk;
  const v = sideView(g, p.team), others = [...g.players.values()].filter((o) => o !== p && o.team === p.team && o.alive), quiet = others.filter((o) => o.bot?.trench && !o.bot.trench.quick && o.bot.goalFlag === i).length < T.sentries;
  if (g.flags[i].owner !== p.team || g.contested(i)) return null;
  for (const t of trenchesFor(g, p.team, i)) {
   const foe = [...v.known].some((o) => o.alive && Math.hypot(o.s.x - t.x, o.s.z - t.z) < T.fight && facing(t, o.s.x, o.s.z) > T.front); if (!foe && !quiet) continue;
   for (const at of stepsOf(t)) {
    const d = Math.hypot(at[0] - s.x, at[1] - s.z); if (d >= bd || (!quiet && d > T.close)) continue;
    if (others.some((o) => (Math.hypot(o.s.x - at[0], o.s.z - at[1]) < 1.6 || o.bot?.trench?.at === at))) continue;
    bd = d; best = { at, trench: t };
   }
  }
  return best && { ...best, until: g.tick + TICK_RATE * (T.get + bd / 5) };
}
// the nearest free place on a fire step within `r` m of him that faces (x, z), or null
export function stepNear(g, p, x, z, r) {
  const T = TACTICS.trench, s = p.s; if (!g.map.trenches?.length || (T.side !== null && T.side !== p.team)) return null;
  let best = null, bd = r;
  for (const t of g.map.trenches) if (t.bays && Math.hypot(t.x - s.x, t.z - s.z) < t.r + r && facing(t, x, z) > T.front) for (const at of stepsOf(t)) {
    const d = Math.hypot(at[0] - s.x, at[1] - s.z); if (d < bd && ![...g.players.values()].some((o) => o !== p && o.alive && Math.hypot(o.s.x - at[0], o.s.z - at[1]) < 1.4)) { bd = d; best = at; }
  }
  return best;
}
// a place in flag i's circle to stand: of a few tried at random, one with something to crouch behind toward the trouble and a
// view over it, away from the others of ours there
export function postAt(g, brain, i) {
  const map = g.map, f = map.flags[i], [tx, tz] = threatTo(g, brain.p.team, i);
  let best = null, bs = -Infinity;
  for (let k = 0; k < 7; k++) {
    const a = Math.random() * Math.PI * 2, r = 2.5 + Math.random() * (FLAG.radius - 5), x = f.x + Math.cos(a) * r, z = f.z + Math.sin(a) * r, y = map.groundAt(x, z, f.y + 1);
    if (Math.abs(y - f.y) > 4 || map.queryBoxes(x - 0.45, y + 0.15, z - 0.45, x + 0.45, y + 1.7, z + 0.45, []).length) continue;
    const L = Math.hypot(tx - x, tz - z) || 1, ux = (tx - x) / L, uz = (tz - z) / L, far = Math.min(L, 22), hx = x + ux * 2.6, hz = z + uz * 2.6;
    let s = Math.random();
    if (!map.visible(x, y + 0.6, z, hx, Math.max(y, map.heightAt(hx, hz)) + 0.6, hz)) s += 2;                                 // low cover ahead
    if (map.visible(x, y + 1.6, z, x + ux * far, map.heightAt(x + ux * far, z + uz * far) + 1.4, z + uz * far)) s += 2;     // and a view past it
    for (const o of g.players.values()) if (o !== brain.p && o.alive && o.team === brain.p.team && Math.hypot(o.s.x - x, o.s.z - z) < 4) s -= 1.5;
    if (s > bs) { bs = s; best = [x, z]; }
  }
  return best;
}

// ---- moving one way, looking another ----
// the stick for walking the way `want` (yaw) while facing `yaw`
export function moveFacing(want, yaw) { const r = want - yaw; return [clamp(-Math.sin(r), -1, 1), clamp(Math.cos(r), -1, 1)]; }
