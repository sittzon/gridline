// Server-side AI soldiers. Bots produce the exact same input structures as human clients,
// so they go through the same authoritative simulation path (infantry and vehicles).
import { BARREL } from '../shared/barrels.js';
import { concealment } from '../shared/grass.js';
import { BTN, TICK_RATE, FLAG, WEAPONS, weaponIn, CALLOUT, CLASS, ABILITY, KIT, GADGETS, BEACON_SPAWN, PASS, AIRDROP_SPAWN, AIRSHIP_SPAWN, SHIP_JUMP, CHUTE, TRAIN_SPAWN, BOMBER_SPAWN, STRIKE, PLAYER } from '../shared/constants.js';
import { KIND, WATER_LEVEL } from '../shared/map.js';
import { eyeHeight } from '../shared/sim.js';
import { VT, VW, VDEF, seatWorld, entryOf, toWorld, distToVehicle, isHeli, isAir, bombFall, PLANE, HELI_CEILING } from '../shared/vehicles.js';
import { SLING, liftY } from '../shared/sling.js';

// Strike mode's bots (docs/strike-plan.md, phase 5): attackers take a bomber share of the time (air), a bot pilot's
// bomb run (run: the bombsight within on m of its target lets the stick go; extend: flies out until the bombs' throw
// plus out m lies between it and the target, then turns in again; alt: the height it holds over the ground, climbing
// over what's ahead within look m), a flak gunner's reach at aircraft (flak m: radar-guided, no field of view) and
// its lead (lead: the share of the target's travel it leads by, plus up to leadSkill more with skill, so poorer
// gunners trail), a defender at a bunker crewing its gun (gun: the chance on spawning there), engineers to the base
// from mend m
// crew: with a player at the bombsight - `crewOut` m more run-in, straight and level, so the stick's line settles on the
// target well before the release; the target nearest that player's line of sight (within `cone` rad of it: by angle,
// since a ray to the ground from far off stops short on whatever stands in front) is flown at, rechecked every `every`
// ticks while the release is more than `hold` m off
// Ferrying (docs/sling-plan.md, phase 5): a bot spawning within `reach` m of a free HC-40 now and then (chance) flies a
// friendly ground vehicle standing empty within `idle` m of it to the front on the sling (`trip` m at least): to the held flag nearest a
// flag it doesn't hold (`far` m or more from the vehicle), set down `near` m from it on the side away from that flag, where spawners there take it -
// or, holding none forward, `short` m short of the flag it doesn't hold. It climbs to `clear` m over the highest ground
// along each leg (plus the load hanging under it), never over the ceiling less `margin`, sets it down, lets go, flies
// home and lands; `secs` s and it gives up and goes home; shot under `hurt` of its health it sets the load down where it is. A bot in a vehicle slung under an enemy transport bails out
// over `bail` m up (its parachute armed)
export const BOT_FERRY = { chance: 0.3, reach: 90, idle: 130, far: 150, trip: 120, near: [25, 40], short: [90, 130], clear: 18, margin: 4, secs: 200, bail: 15, cruise: 26, hurt: 0.5 };
// The enemy's radio mast (tryMast): left alone the first `wait` s of a round and up to `spread` s more, each mast its own -
// bots down by parachute near one had felled it 15 s in, before anyone could stand guard
export const BOT_MAST = { wait: 180, spread: 60 };
export const BOT_CREW = { crewOut: 140, cone: 0.14, every: 20, hold: 260 };
export const BOT_STRIKE = { bunker: 1.2, air: 0.4, on: 10, out: 380, alt: 150, look: 260, flak: 900, lead: 0.8, leadSkill: 0.2, gun: 0.75, mend: 160 };

// Bots hopping into a helicopter a human flies (heliLift): within reach of it on foot, it no more than alt metres over
// the ground and slower than speed m/s; each bot rolls chance once per helicopter, again after reroll seconds.
export const HELI_BOARD = { reach: 25, alt: 3, speed: 4, chance: 0.4, reroll: 20 };
import { wrapAngle, clamp } from '../fieldkit/core/math.js';
import { routeToFlag, parkFor } from './routes.js';
import { footPath, FOOT } from './footpath.js';
import { inTrench } from '../shared/trenches.js';
import { TACTICS, flagScore, flankSpot, stepNear, threatTo, trenchPost, postAt, moveFacing, walkable } from './tactics.js';
import { railCut, railPieceAt, railMendGoal, onRail, TRAIN } from '../shared/train.js';

// how far bots fight (m): on foot foot + skill * footSkill, at vehicles veh + skill * vehSkill; whoever shot them they
// answer to avenge (avengeVeh at a vehicle); mounted guns to gun. Their aim's wander grows past steady m, one more
// time over every wobble m (100 m: about 2.3 times) - long shots spray instead of picking players off across the map
export const BOT_REACH = { foot: 45, footSkill: 40, veh: 70, vehSkill: 40, avenge: 100, avengeVeh: 110, gun: 115, steady: 35, wobble: 50 };
// the launcher at a vehicle: held in its sights lock s (plus more the further and the poorer the shot, lockPer m a
// skill step) before it fires; off by err + (1 - skill) * errSkill rad of range; and the team's bots take turns: gap s
// (+-20%) between rockets at the same vehicle
export const BOT_ROCKET = { lock: 1.3, lockPer: 50, err: 0.012, errSkill: 0.03, gap: 3.5 };
// where a bot looks for a soldier's body: chest high standing, lower crouched, just off the ground prone
const bodyY = (st) => (st.prone ? 0.35 : st.crouch ? 0.9 : 1.3);

// an outcrop (shared/outcrops.js) standing across the straight way to (gx, gz) within ROCK_AHEAD m: the point beside it to make for
// first, on the side that's less of a way round; null: nothing in the way (or it's to the rock itself). pad: room to pass it by
const ROCK_AHEAD = 28;
export function pastRock(map, x, z, gx, gz, pad, driving = false) {
  const dx = gx - x, dz = gz - z, l = Math.hypot(dx, dz); let best = null, near = Infinity;
  if (!(map.outcrops?.length || map.trenches?.length) || l < 1) return null;
  const ux = dx / l, uz = dz / l;
  for (const o of driving && map.trenches?.length ? [...map.outcrops, ...map.trenches] : map.outcrops || []) {   // (a trench stops what drives; on foot it's crossed)
    const ox = o.x - x, oz = o.z - z, along = ox * ux + oz * uz, off = ox * uz - oz * ux, R = (o.ridge ?? o.r) + pad;
    if (along <= 0 || along - R > Math.min(l, ROCK_AHEAD) || along >= near || Math.abs(off) >= R || Math.hypot(gx - o.x, gz - o.z) < R) continue;
    near = along; const s = (off > 0 ? -1.15 : 1.15) * R; best = [o.x + uz * s, o.z - ux * s];
  }
  return best;
}

// down in a trench (shared/trenches.js) with its wall ahead the way he's going: time to climb
export function walledIn(map, s, yaw) {
  for (const t of map.trenches || []) {
    if (Math.abs(s.x - t.x) > t.r || Math.abs(s.z - t.z) > t.r) continue;
    const [u, v] = inTrench(t, s.x, s.z); if (t.at(u, v) === null || s.y > t.ground(u, v)) continue;
    for (const d of [0.5, 0.8]) { const [a, b] = inTrench(t, s.x - Math.sin(yaw) * d, s.z - Math.cos(yaw) * d), y = t.at(a, b); if (y === null ? t.earth(a, b) > s.y + PLAYER.stepHeight : y > s.y + PLAYER.stepHeight) return true; }
  }
  return false;
}

export class BotBrain {
  constructor(game, player) {
    this.g = game; this.p = player;
    this.seq = 0;
    this.yaw = 0; this.pitch = 0;
    this.target = null; this.targetVeh = null; this.reactUntil = 0; this.aimErr = 0.1;
    this.goal = null; this.goalFlag = -1; this.nextGoalTick = 0;
    this.strafe = 1; this.nextStrafe = 0;
    this.lastPos = [0, 0, 0]; this.stuckCheck = 0; this.detourUntil = 0; this.detourYaw = 0; this.reverseUntil = 0;
    this.burst = 0; this.pauseUntil = 0;
    this.personal = Math.random() - 0.5; // per-bot talent around the server-wide difficulty
    this.updateSkill();
    this.crouchShoot = Math.random() < 0.4;
    this.nextNade = 0;
    this.weapon = 0;
    this.rocketFor = null; this.lockT = 0; this.rocketErr = [0, 0];   // the launcher at a vehicle: its target, ticks held, aim offset
    this.wantVeh = null;
    this.lastUse = false;
    this.suppressedUntil = 0; this.holdFireUntil = 0; this.cover = null; this.threat = null;
    this.mast = null; this.mastCalmUntil = 0; this.mastChance = 0.4;
    this.job = null;   // class work (pickJob): { kind: 'revive' | 'kit' | 'repair', ... }
    this.avenge = null;   // { id, until }: who last shot at it - first in line once it's out of cover   // chance per objective pick, when a mast is in reach
  }

  // skill 0..1 drives reaction time, aim error, turn speed, awareness and fire discipline
  updateSkill() {
    this.skill = clamp(this.g.botDifficulty + this.personal * 0.3, 0, 1);
    this.ads = this.skill > 0.25 || Math.random() < 0.5;
  }

  onSpawn() {
    this.yaw = this.p.s.yaw; this.pitch = 0; this.target = null; this.targetVeh = null; this.nextGoalTick = 0; this.weapon = 0;
    this.wantVeh = null; this.route = null; this.goal = null; this.ferry = null;
    this.cover = null; this.suppressedUntil = 0; this.detourUntil = 0; this.reverseUntil = 0;
    this.dropMast(); this.avenge = null; this.job = null; this.run = null;
    this.goalFlag = -1; this.flank = null; this.flankFor = -1; this.lost = null; this.round = 0; this.look = null;
    // a defending engineer deployed by a downed part of the base: that first, no vehicle
    if (this.g.strike && this.p.cls === CLASS.ENGINEER && this.p.team !== this.g.strike.attacker) { this.pickJob(); if (this.job) return; }
    // a strike round's defender at a bunker: its gun first, if it's free (or a bot's of ours: game.js takeable)
    if (this.g.strike && Math.random() < BOT_STRIKE.gun) {
      const g = this.g, s = this.p.s;
      for (const v of g.vehicles) {
        if (!v.alive || !VDEF[v.type].bunker || !g.takeable(this.p, v, 0) || v.occ[0] >= 0 || Math.hypot(v.x - s.x, v.z - s.z) > 45) continue;
        if (v.claim >= 0 && v.claim !== this.p.id && g.tick < v.claimUntil) continue;
        v.claim = this.p.id; v.claimUntil = g.tick + TICK_RATE * (VDEF[v.type].remote ? 40 : 20); this.wantVeh = v; return;   // (a remote gun: the walk in to its post is longer)
      }
    }
    // a ferry: a free HC-40 here and an idle vehicle of ours to fly to the front on its sling (BOT_FERRY)
    if (this.g.ferry && Math.random() < BOT_FERRY.chance && this.planFerry()) return;
    // grab a free ground vehicle at the depot
    if (Math.random() < 0.55) {
      const g = this.g, s = this.p.s;
      for (const v of g.vehicles) {
        if (!v.alive || v.hidden || isHeli(v.type) || VDEF[v.type].plane || v.type === VT.GONDOLA || VDEF[v.type].rail || v.type === VT.BOAT || VDEF[v.type].fixed || v.occ[0] >= 0 || v.slung >= 0) continue;   // (nor one hanging under a transport)
        if (v.team !== this.p.team && v.occ.some((o) => o >= 0)) continue;
        if (v.claim >= 0 && v.claim !== this.p.id && g.tick < v.claimUntil) continue;
        if (Math.hypot(v.x - s.x, v.z - s.z) > 40) continue;
        v.claim = this.p.id; v.claimUntil = g.tick + TICK_RATE * 15;
        this.wantVeh = v; break;
      }
    }
    // or a seat in a friendly APC that has a driver (a ride to the front)
    if (!this.wantVeh && Math.random() < 0.6) {
      const g = this.g, s = this.p.s;
      for (const v of g.vehicles) {
        if (!v.alive || v.hidden || v.type !== VT.APC || v.team !== this.p.team || v.occ[0] < 0 || !v.occ.some((o, i) => o < 0 && i < VDEF[v.type].seats.length)) continue;
        if (Math.hypot(v.x - s.x, v.z - s.z) > 30) continue;
        this.wantVeh = v; break;
      }
    }
    // or a boat at the jetty (the archipelago): a longer walk down to it, so a little time to get there
    if (!this.wantVeh && Math.random() < 0.4) {
      const g = this.g, s = this.p.s;
      for (const v of g.vehicles) {
        if (!v.alive || v.hidden || v.type !== VT.BOAT || v.occ[0] >= 0) continue;
        if (v.team !== this.p.team && v.occ.some((o) => o >= 0)) continue;
        if ((v.claim >= 0 && v.claim !== this.p.id && g.tick < v.claimUntil) || Math.hypot(v.x - s.x, v.z - s.z) > 150) continue;
        v.claim = this.p.id; v.claimUntil = g.tick + TICK_RATE * 30;
        this.wantVeh = v; break;
      }
    }
  }

  // ---- boats: the water nearest the objective, deep enough to float, to run in to and land from (per goal) ----
  landingFor(goal) {
    if (this.landing && this.landing.goal === goal) return this.landing.at;
    const map = this.g.map, pb = (map.playBound ?? 188) - 8;
    let at = null;
    for (let r = 6; r <= 160 && !at; r += 4) {
      let bd = Infinity;
      for (let k = 0; k < 32; k++) {
        const a = (k / 32) * Math.PI * 2, x = goal[0] + Math.cos(a) * r, z = goal[1] + Math.sin(a) * r;
        if (Math.abs(x) > pb || Math.abs(z) > pb || map.heightAt(x, z) > -1.3) continue;
        const h = map.heightAt(x, z);
        if (h < bd) { bd = h; at = [x, z]; }
      }
    }
    this.landing = { goal, at, since: this.g.tick };
    return at;
  }

  // ---- the enemy's radio mast: a nearby bot with a rocket may go for one of its fundaments ----
  // Kept within bounds so it can be defended: not in a round's first minutes (BOT_MAST), one bot per mast at a time, at most 40 s a try, then the mast is left
  // alone for a minute or more; the bot has to get in range with a clear shot and takes its time to aim. Being shot
  // at, or seeing an enemy, always comes first (think): under fire it drops the try and leaves masts be for a while.
  tryMast() {
    const g = this.g, p = this.p, s = p.s;
    if (s.veh >= 0 || this.wantVeh || g.tick < this.mastCalmUntil || s.mag[1] + s.reserve[1] < 1) return false;   // (on its way to a vehicle: that first)
    if (g.mastSince !== g.battleTick) { g.mastSince = g.battleTick; g.mastClaims = []; g.mastNextTry = g.map.towers.map(() => g.battleTick + TICK_RATE * (BOT_MAST.wait + Math.random() * BOT_MAST.spread)); }   // a new round
    const claims = g.mastClaims, next = g.mastNextTry;
    for (const [ti, t] of g.map.towers.entries()) {
      if (t.dir >= 0 || t.team === p.team || Math.hypot(t.x - s.x, t.z - s.z) > 75) continue;
      if ((claims[ti] && claims[ti].until > g.tick && claims[ti].id !== p.id) || (next[ti] || 0) > g.tick) continue;
      if (Math.random() > this.mastChance) continue;
      const foot = this.mastFoot(ti);
      if (!foot) continue;
      claims[ti] = { id: p.id, until: g.tick + TICK_RATE * 40 };
      next[ti] = g.tick + TICK_RATE * (60 + Math.random() * 40);   // a breather for the defenders after every try
      this.mast = { ti, foot, until: g.tick + TICK_RATE * 40, aimSince: -1 };
      this.goalFlag = -1; this.goal = [foot.x, foot.z]; this.nextGoalTick = this.mast.until; this.route = null;
      return true;
    }
    return false;
  }
  mastFoot(ti) {   // the nearest fundament of mast ti still standing
    const map = this.g.map, s = this.p.s;
    let best = null, bd = Infinity;
    for (const b of map.boxes) {
      if (b.tower !== ti || b.foot === undefined || !map.alive[b.id]) continue;
      const x = (b.min[0] + b.max[0]) / 2, z = (b.min[2] + b.max[2]) / 2, d = Math.hypot(x - s.x, z - s.z);
      if (d < bd) { bd = d; best = { id: b.id, x, y: b.max[1] - 0.25, z }; }
    }
    return best;
  }
  dropMast() {
    const m = this.mast; if (!m) return;
    const c = this.g.mastClaims?.[m.ti];
    if (c && c.id === this.p.id) c.until = 0;
    this.mast = null; this.nextGoalTick = 0;
  }
  thinkMast(turnRate) {
    const g = this.g, s = this.p.s, m = this.mast, t = g.map.towers[m.ti];
    if (!t || t.dir >= 0 || g.tick > m.until || s.mag[1] + s.reserve[1] < 1) { this.dropMast(); return false; }
    if (!g.map.alive[m.foot.id]) { m.foot = this.mastFoot(m.ti); m.aimSince = -1; if (!m.foot) { this.dropMast(); return false; } }
    const f = m.foot, [ex, ey, ez] = this.eye(), dist = Math.hypot(f.x - ex, f.z - ez);
    let buttons = 0, mz = 0;
    // in range with a clear shot at the fundament?
    let clear = false;
    if (dist < 30) {
      const dx = f.x - ex, dy = f.y - ey, dz = f.z - ez, l = Math.hypot(dx, dy, dz);
      const hit = g.map.raycast(ex, ey, ez, dx / l, dy / l, dz / l, l + 1, true);
      clear = hit.box ? hit.box.id === f.id : hit.t >= l - 0.6;
    }
    if (!clear) {   // walk in (the goal is the fundament itself; it stops short once it has the shot)
      this.weapon = 0; m.aimSince = -1;
      const [gx, gz] = this.waypoint(s.x, s.z, false);
      this.yaw += clamp(wrapAngle(Math.atan2(-(gx - s.x), -(gz - s.z)) - this.yaw), -turnRate, turnRate);
      this.pitch += clamp(-this.pitch, -turnRate, turnRate);
      mz = 1; if (dist > 35) buttons |= BTN.SPRINT;
      if (dist < 6) { this.dropMast(); return false; }   // right under it with no shot: give up
      this.push(buttons | this.use(false), 0, mz);
      return true;
    }
    // aim and take the shot - a deliberate one, which a defender has time to answer
    this.weapon = 1;
    const a = this.aimAt(f.x, f.y, f.z, turnRate * 0.8, 0.0006);
    if (a.err < 0.05) { if (m.aimSince < 0) m.aimSince = g.tick; } else m.aimSince = -1;
    const ready = m.aimSince >= 0 && g.tick - m.aimSince > TICK_RATE * (1.3 - this.skill * 0.5);
    if (s.weapon === 1 && s.mag[1] > 0 && ready && g.tick > this.reactUntil) { buttons |= BTN.FIRE; m.aimSince = -1; }
    if (s.mag[1] === 0 && s.reserve[1] > 0) buttons |= BTN.RELOAD;
    if (this.crouchShoot) buttons |= BTN.CROUCH;
    this.push(buttons | this.use(false), 0, 0);
    return true;
  }

  // the nearest flag of ours (within reach) the enemy is standing on, or -1
  flagUnderAttack(reach = 150) {
    const g = this.g, s = this.p.s; let best = -1, bd = reach;
    g.map.flags.forEach((f, i) => { const d = Math.hypot(f.x - s.x, f.z - s.z); if (d < bd && g.flags[i].owner === this.p.team && g.contested(i)) { bd = d; best = i; } });
    return best;
  }
  pickGoal() {
    const g = this.g, p = this.p, flags = g.map.flags;
    if (this.mast && this.flagUnderAttack() >= 0) this.dropMast();   // a flag of ours being taken comes before a mast
    this.trench = null;
    if (this.mast || (this.flagUnderAttack() < 0 && this.tryMast())) return;
    // the flag that needs him most (tactics.js: how many of ours go there already, how many of theirs are known there); a bot
    // leading its squad looks for one with room for all four, and the others keep to its flag unless another needs them more
    const lead = g.squadLeader(p.team, p.squad), leads = lead === p, with4 = !leads && lead?.bot && lead.alive ? lead.bot.goalFlag : -1;
    let best = -1, bestScore = -Infinity;
    flags.forEach((f, i) => {
      const score = flagScore(g, p.team, i, p.s.x, p.s.z, this, leads ? p.squad : -1) + Math.random() * 1.2 + (i === with4 ? TACTICS.squad : 0);
      if (score > bestScore) { bestScore = score; best = i; }
    });
    this.goalFlag = best;
    // the armoured train (shared/train.js), weighed as a flag: not ours, go and board it (riding it is taking it); ours
    // with an enemy aboard, go and hold it; ours, now and then man its guns
    (g.holds || []).forEach((h, line) => {
      const car = g.vehicles.find((v) => VDEF[v.type].rail && v.line === line && v.alive && VDEF[v.type].seats.some((_, i) => g.takeable(p, v, i)));
      if (!car) return;
      const d = Math.hypot(car.x - p.s.x, car.z - p.s.z);
      let score = -d * 0.02 + Math.random() * 1.5 + (h.owner !== p.team ? 3.5 : 0) + (h.owner === p.team && g.holdContested(line) ? 12 : 0) + (h.owner === p.team && car.type === VT.TRAIN_CAR ? 1 : 0);
      if (d > 140) score -= 4;
      if (score > bestScore) { bestScore = score; this.goalFlag = -1; this.wantVeh = car; }
    });
    if (this.goalFlag < 0 && this.wantVeh) { this.goal = [this.wantVeh.x, this.wantVeh.z]; this.nextGoalTick = g.tick + TICK_RATE * 20; return; }
    const nf = flags.length;   // (an order or callout from another round may name a flag this map hasn't got)
    const order = [...g.players.values()].find((mate) => mate.team === p.team && mate.squad === p.squad &&
      mate.callout?.kind === CALLOUT.OBJECTIVE && mate.callout.expires > g.tick);
    if (order && order.callout.target < nf) this.goalFlag = order.callout.target;
    // the squad leader's order comes first: its flag, or the point to move to or hold
    // (a bot follows it most of the time, not always: a whole team on one flag never meets the other)
    const ord = g.squadOrder(p), obey = Math.random() < 0.7;
    if (ord && ord.kind === CALLOUT.OBJECTIVE) { if (obey && ord.target < nf && !lead.bot) this.goalFlag = ord.target; }   // (a bot leader's flag is weighed above)
    else if (ord && obey && !leads) {
      const a = Math.random() * Math.PI * 2, r = 1.5 + Math.random() * 5;
      this.goalFlag = -1; this.goal = [ord.x + Math.cos(a) * r, ord.z + Math.sin(a) * r];
      this.nextGoalTick = g.tick + TICK_RATE * (8 + Math.random() * 6);
      return;
    }
    // a bot leading a squad of bots gives its goal as the squad's order (not too often, and not the flag another squad
    // of the team is already sent to)
    const taken = this.goalFlag >= 0 && [...g.players.values()].some((q) => q !== p && q.team === p.team && q.squad !== p.squad && q.order?.kind === CALLOUT.OBJECTIVE && q.order.target === this.goalFlag && q.order.expires > g.tick);
    if (!taken && Math.random() < 0.5 && g.isLeader(p) && this.goalFlag >= 0 && (!p.order || p.order.target !== this.goalFlag || p.order.expires < g.tick) && g.tick > (this.orderedAt || -1e9) + 40 * TICK_RATE &&
        ![...g.players.values()].some((q) => !q.bot && q.team === p.team && q.squad === p.squad)) {
      this.orderedAt = g.tick; p.nextMarkTick = 0;
      g.markSquad(p, CALLOUT.OBJECTIVE, this.goalFlag, 0, 0);
    }
    // low on ammo: detour to the nearest ammo crate first
    if (p.s.reserve[0] < weaponIn(p.s, 0).mag * 2 && g.map.ammo.length) {
      let crate = null, cd = Infinity;
      for (const a of g.map.ammo) { const d = Math.hypot(a.x - p.s.x, a.z - p.s.z); if (d < cd) { cd = d; crate = a; } }
      if (crate && cd < 120) { this.goalFlag = -1; this.goal = [crate.x + 1.2, crate.z + 1.2]; this.nextGoalTick = g.tick + TICK_RATE * 12; return; }
    }
    const f = flags[this.goalFlag];
    // a quiet flag of ours a trench covers: to its fire step (tactics.js trenchPost)
    this.trench = p.s.veh < 0 ? trenchPost(g, this, this.goalFlag) : null;
    if (this.trench) { this.goal = this.trench.at; this.post = { flag: this.goalFlag, at: this.goal }; this.look = threatTo(g, p.team, this.goalFlag); this.nextGoalTick = this.trench.until; return; }
    // on foot: somewhere in its circle to stand with cover toward the enemy, kept to once he's there
    const near = p.s.veh < 0 && Math.hypot(f.x - p.s.x, f.z - p.s.z) < 60, had = near && this.post?.flag === this.goalFlag && Math.hypot(this.post.at[0] - p.s.x, this.post.at[1] - p.s.z) < 3 && Math.random() < 0.7;
    const at = had ? this.post.at : near ? postAt(g, this, this.goalFlag) : null;
    this.post = at ? { flag: this.goalFlag, at } : null;
    this.look = near ? threatTo(g, p.team, this.goalFlag) : null;
    const a = Math.random() * Math.PI * 2, r = 2.5 + Math.random() * (FLAG.radius - 6.5);   // not into the (solid) flagpole base
    this.goal = at || [f.x + Math.cos(a) * r, f.z + Math.sin(a) * r];
    this.nextGoalTick = g.tick + TICK_RATE * (6 + Math.random() * 6);
  }

  // in the trench he holds? There, he stays a while (once), unless the flag is lost or an enemy is on it
  manning() {
    const h = this.trench, s = this.p.s; if (!h || s.veh >= 0) return false;
    if (Math.hypot(h.at[0] - s.x, h.at[1] - s.z) > 2.2) return false;
    if (!h.there && !h.quick) { const [a, b] = TACTICS.trench.secs; h.there = true; this.nextGoalTick = h.until = this.g.tick + TICK_RATE * (a + Math.random() * (b - a)); }
    return true;
  }
  holds() { const g = this.g; return !!this.trench && !this.trench.quick && g.tick < this.trench.until && g.flags[this.goalFlag]?.owner === this.p.team && !g.contested(this.goalFlag); }
  // on the fire step: back to his place on it, never out over the top
  onStep() { const s = this.p.s, [x, z] = this.trench.at, d = Math.hypot(x - s.x, z - s.z); if (d < 0.35) return [0, 0]; const m = moveFacing(Math.atan2(-(x - s.x), -(z - s.z)), this.yaw), k = Math.min(1, d); return [m[0] * k, m[1] * k]; }

  // on the way to a flag that isn't ours: some come in from the side, off the road, half a squad one way and half the other
  // (tactics.js flankSpot). The point to walk to first, or null
  comeRound() {
    const g = this.g, s = this.p.s, F = TACTICS.flank, i = this.goalFlag;
    if (i < 0 || g.flags[i].owner === this.p.team) return this.flank = null;
    const f = g.map.flags[i], d = Math.hypot(f.x - s.x, f.z - s.z);
    if (this.flankFor !== i) {
      this.flank = null;
      if (d > F.from[1]) return null;
      this.flankFor = i;   // (one roll a flag)
      if (d > F.from[0] && Math.random() < F.chance + F.skill * this.skill) {
        const at = flankSpot(g, i, s.x, s.z, this.p.id & 1 ? 1 : -1);
        if (at) this.flank = { at, until: g.tick + TICK_RATE * F.secs };
      }
    }
    if (this.flank && (g.tick > this.flank.until || Math.hypot(this.flank.at[0] - s.x, this.flank.at[1] - s.z) < 5)) this.flank = null;
    return this.flank && this.flank.at;
  }

  waypoint(x, z, driving) {
    const at = this.nextPoint(x, z, driving);
    return pastRock(this.g.map, x, z, at[0], at[1], driving ? 2.6 : 0.9, driving) || at;
  }
  nextPoint(x, z, driving) {
    const map = this.g.map, flag = map.flags[this.goalFlag];
    if (!flag || Math.hypot(x - flag.x, z - flag.z) < FLAG.radius) return this.goal;
    // to a trench: straight across to it from where that can be walked (looked at every other second)
    const h = driving ? null : this.trench;
    if (h && this.goal === h.at) {
      if (this.g.tick >= (h.look || 0)) { h.look = this.g.tick + TICK_RATE * 2; h.straight = Math.hypot(h.at[0] - x, h.at[1] - z) < 30 || walkable(map, x, z, ...h.at); }
      if (h.straight) return this.goal;
    }
    let route = this.route;
    if (!route || route.map !== map || route.version !== map.routeVersion || route.flag !== flag || route.driving !== driving) {
      const points = routeToFlag(map, x, z, flag, driving);
      this.route = route = { map, flag, driving, version: map.routeVersion, points, at: 0 };
    }
    if (!route.points) return this.goal;   // no road left (bridge down): head straight across, as before roads
    while (route.at < route.points.length) {
      const point = route.points[route.at];
      if (Math.hypot(x - point[0], z - point[1]) > (driving ? 6 : 3)) return point;
      route.at++;
    }
    return this.goal;
  }

  // a free ground vehicle within 35 m (any side's, as at the depot) worth driving: where it would take us (the goal flag, or the road's end below a
  // foot-only one) at least 120 m off. Claimed, so two bots don't make for it.
  fieldVehicle() {
    const g = this.g, s = this.p.s, f = g.map.flags[this.goalFlag];
    if (!f) return null;
    const to = (f.foot && parkFor(g.map, f)) || [f.x, f.z];
    for (const v of g.vehicles) {
      const D = VDEF[v.type];
      if (!v.alive || v.hidden || !D.ground || D.fixed || v.occ.some((o) => o >= 0)) continue;
      if (v.claim >= 0 && v.claim !== this.p.id && g.tick < v.claimUntil) continue;
      if (Math.hypot(v.x - s.x, v.z - s.z) > 35 || Math.hypot(to[0] - v.x, to[1] - v.z) < 120) continue;
      v.claim = this.p.id; v.claimUntil = g.tick + TICK_RATE * 15;
      return v;
    }
    return null;
  }

  chooseSpawn() {
    const S = this.g.strike, g = this.g;
    if (S && this.p.team === S.attacker) {   // a strike round's attacker: a bomber some of the time - only one it can board now (else it'd wait dead)
      const planes = g.vehicles.filter((v) => v.alive && !v.hidden && VDEF[v.type].plane && v.team === this.p.team);
      const now = planes.some((v) => v.occ.some((o, i) => o < 0 && i < VDEF[v.type].seats.length)) || (S.reserve > 0 && planes.length < g.strikeRule('inAir') && g.tick >= (S.nextSortie || 0));
      if (this.p.spawnChoice === BOMBER_SPAWN && now) return;
      if (now && Math.random() < BOT_STRIKE.air) { this.p.spawnChoice = BOMBER_SPAWN; return; }
      if (this.p.spawnChoice === BOMBER_SPAWN) this.p.spawnChoice = -1;
    }
    const drop = this.g.airdropOpen(this.p.team) && this.g.passFor(this.p.team);
    if (drop && this.p.spawnChoice === AIRDROP_SPAWN) return;   // (waiting for the plane: keep to it)
    if (drop && this.dropRoll !== drop.tick0) {   // (once a pass, a dead bot thinks about jumping: some do)
      this.dropRoll = drop.tick0;
      if (Math.random() < PASS.bots) { this.p.spawnChoice = AIRDROP_SPAWN; this.p.dropAt = Math.random(); return; }   // (anywhere along the drop zone)
    }
    if (this.g.airshipOpen()) {   // (the airship over the battlefield, or nearly: some jump from it)
      if (this.shipRoll !== this.p.respawnTick) { this.shipRoll = this.p.respawnTick; this.byShip = Math.random() < SHIP_JUMP.bots; }   // (once a death)
      if (this.byShip) { this.p.spawnChoice = AIRSHIP_SPAWN; return; }
    }
    const pts = this.g.spawnPoints(this.p.team);
    if (!pts.length) {   // (a strike round's attacker with no bunker held: the airdrop, or the squad's beacon)
      this.p.spawnChoice = AIRDROP_SPAWN; this.p.dropAt = Math.random();
      if (this.g.squadBeacon(this.p.team, this.p.squad) && Math.random() < 0.45) this.p.spawnChoice = BEACON_SPAWN;
      return;
    }
    const flagPts = pts.filter((q) => q.id !== 255);
    // the held flag nearest where he's needed (as pickGoal weighs it), a quarter of the time the HQ, for its vehicles
    let pick = pts[0], most = -Infinity;
    if (flagPts.length && Math.random() < 0.75) for (const q of flagPts) {
      let k = -Infinity; this.g.map.flags.forEach((_, i) => { k = Math.max(k, flagScore(this.g, this.p.team, i, q.x, q.z)); });
      k += Math.random() * 2; if (k > most) { most = k; pick = q; }
    }
    this.p.spawnChoice = pick.id;
    if (this.g.squadBeacon(this.p.team, this.p.squad) && Math.random() < 0.45) this.p.spawnChoice = BEACON_SPAWN;   // (the squad's beacon)
    if ((this.g.holds || []).some((h) => h.owner === this.p.team) && Math.random() < 0.2) this.p.spawnChoice = TRAIN_SPAWN;   // (aboard the armoured train its side holds)
  }

  eye() {
    const s = this.p.s;
    if (s.veh >= 0) {
      const v = this.g.vehicles[s.veh], T = VDEF[v.type].turret;
      if (VDEF[v.type].remote) return toWorld(v.x, v.y, v.z, v.turret, T.pivot[0], T.pivot[1] + 0.6, T.pivot[2], [0, 0, 0]);   // (a remote gun: as through its periscope, at the turret)
      return seatWorld(v, s.seat, [0, 0, 0]);
    }
    return [s.x, s.y + eyeHeight(s), s.z];
  }

  scan() {
    const g = this.g, p = this.p;
    const [ex, ey, ez] = this.eye();
    const sk = this.skill;
    const range = BOT_REACH.foot + sk * BOT_REACH.footSkill, fov = 0.75 + sk * 0.45;
    let best = null, bestVeh = null, bestD = range;
    for (const o of g.players.values()) {
      if (!o.alive || o.team === p.team || (o.s.veh >= 0 && g.vehicles[o.s.veh]?.type !== VT.GONDOLA && !VDEF[g.vehicles[o.s.veh]?.type]?.rail)) continue;   // (a cable car's riders: through its windows; the train's: they stand exposed)
      const dx = o.s.x - ex, dz = o.s.z - ez;
      const d = Math.hypot(dx, dz);
      if (d > bestD) continue;
      const ang = Math.abs(wrapAngle(Math.atan2(-dx, -dz) - this.yaw));
      const loud = g.tick - o.lastFireTick < TICK_RATE && d < (o.quietFire ? 10 : 30 + sk * 40);   // (suppressed: heard only close by)
      const spotted = o.spotUntil > g.tick && o.spotTeam === p.team;   // (spotted by the team: known wherever it faces)
      if (ang > fov && d > 6 + sk * 8 && !loud && !spotted) continue;
      // lying (or crouched) in long grass: only seen from much closer (one it's already fighting it keeps a little longer)
      const conc = this.concealOf(o);
      if (conc > 0.05 && d > Math.max(4, range * (1 - conc * (o === this.target ? 0.6 : 0.88)))) continue;
      if (!g.map.visible(ex, ey, ez, o.s.x, o.s.y + bodyY(o.s), o.s.z) || g.smokeBlocks(ex, ey, ez, o.s.x, o.s.y + bodyY(o.s), o.s.z)) continue;   // (nor through smoke)
      best = o; bestD = d;
    }
    for (const v of g.vehicles) {
      if (!v.alive || v.hidden || v.type === VT.GONDOLA || VDEF[v.type].rail || v.team === p.team || !v.occ.some((o) => o >= 0)) continue;
      const d = Math.hypot(v.x - ex, v.z - ez);
      if (d > Math.min(bestD + 15, BOT_REACH.veh + sk * BOT_REACH.vehSkill)) continue;
      // seen in its field of view, as a soldier is; else heard - its engine close by (further with a better bot),
      // its guns firing - or spotted by the team
      const ang = Math.abs(wrapAngle(Math.atan2(-(v.x - ex), -(v.z - ez)) - this.yaw));
      const engine = d < 15 + sk * 15;
      const loud = d < 40 + sk * 40 && v.occ.some((id) => id >= 0 && g.tick - (g.players.get(id)?.lastFireTick ?? -9999) < TICK_RATE);
      const spotted = v.spotUntil > g.tick && v.spotTeam === p.team;
      if (ang > fov && !engine && !loud && !spotted) continue;
      if (!g.map.visible(ex, ey, ez, v.x, v.y + VDEF[v.type].cy + 0.8, v.z) || g.smokeBlocks(ex, ey, ez, v.x, v.y + VDEF[v.type].cy + 0.8, v.z)) continue;
      bestVeh = v; best = null; bestD = d;
    }
    // whoever shot at it comes first while it can see them - it knows where the shots came from, so no field of view
    const av = this.avenge && g.tick < this.avenge.until ? g.players.get(this.avenge.id) : null;
    let avenging = false;
    if (av && av.alive && av.team !== p.team) {
      if (av.s.veh >= 0 && g.vehicles[av.s.veh]?.type !== VT.GONDOLA && !VDEF[g.vehicles[av.s.veh]?.type]?.rail) {
        const v = g.vehicles[av.s.veh];
        if (v && v.alive && Math.hypot(v.x - ex, v.z - ez) < BOT_REACH.avengeVeh && g.map.visible(ex, ey, ez, v.x, v.y + VDEF[v.type].cy + 0.8, v.z)) { bestVeh = v; best = null; avenging = true; }
      } else if (Math.hypot(av.s.x - ex, av.s.z - ez) < BOT_REACH.avenge * (1 - this.concealOf(av) * 0.7) && g.map.visible(ex, ey, ez, av.s.x, av.s.y + bodyY(av.s), av.s.z) && !g.smokeBlocks(ex, ey, ez, av.s.x, av.s.y + bodyY(av.s), av.s.z)) { best = av; bestVeh = null; avenging = true; }
    }
    const newTarget = bestVeh || best;
    if (newTarget && newTarget !== (this.targetVeh || this.target)) {
      // already facing the shooter from cover: it answers quicker than it picks up someone new
      this.reactUntil = g.tick + Math.round(TICK_RATE * (0.95 - sk * 0.72 + Math.random() * (0.35 - sk * 0.15)) * (avenging ? 0.5 : 1));
      this.aimErr = 0.05 + (1 - sk) * 0.22;
    }
    // gone out of sight: he keeps his gun on where that was a while (think)
    const had = this.target;
    if (best || bestVeh) this.lost = null;
    else if (had && had.alive) this.lost = { x: had.s.x, y: had.s.y + 1.2, z: had.s.z, until: g.tick + TICK_RATE * TACTICS.lost };
    // two or more of ours at the same enemy: every other one works round to the side while the rest hold him
    if (best && best !== had) {
      let n = 0; for (const q of g.players.values()) if (q !== p && q.team === p.team && q.alive && q.bot?.target === best) n++;
      this.round = n % 2 && Math.random() < 0.3 + sk * 0.6 ? (p.id & 2 ? 1 : -1) : 0;
    }
    this.target = bestVeh ? null : best;
    this.targetVeh = bestVeh;
    // what it fights it spots for the team, now and then (the better the bot, the more often)
    if ((best || bestVeh) && g.tick > (this.nextSpot || 0)) {
      this.nextSpot = g.tick + Math.round(TICK_RATE * (3 + Math.random() * 4));
      if (Math.random() < 0.25 + sk * 0.5) g.spot(p, bestVeh ? bestVeh.id : best.id, !!bestVeh, true);
    }
    // an attacker on foot in a strike round marks the base's nearest standing target it can see for the bombers, now and then
    const S = g.strike, s = p.s;
    if (S && p.team === S.attacker && s.veh < 0 && g.tick > (this.nextBaseSpot || 0)) {
      this.nextBaseSpot = g.tick + Math.round(TICK_RATE * (10 + Math.random() * 15));   // (seldom: what a player marks should stand out)
      let bi = -1, bd = STRIKE.spot.range;
      S.targets.forEach((t, i) => { const d = Math.hypot(t.x - s.x, t.z - s.z); if (d < bd && !(S.spots?.[i] > g.tick + TICK_RATE * 10)) { bd = d; bi = i; } });
      if (bi >= 0 && Math.random() < 0.15 + sk * 0.25) g.spotBase(p, bi, true);
    }
  }

  // where the next rocket goes, off the aim point: across (yaw) and up, per metre of range
  newRocketErr() {
    const k = BOT_ROCKET.err + (1 - this.skill) * BOT_ROCKET.errSkill;
    this.rocketErr = [(Math.random() * 2 - 1) * k, (Math.random() * 2 - 1) * k * 0.6];
  }

  // how hidden soldier o is in the grass right now (worked out once a tick per soldier, shared by every bot)
  concealOf(o) {
    const g = this.g;
    if (o._concTick !== g.tick) { o._concTick = g.tick; o._conc = concealment(g.map, o.s, !o.quietFire && g.tick - o.lastFireTick < TICK_RATE * 1.5); }
    return o._conc;
  }

  aimAt(tx, ty, tz, turnRate, ballistic = 0) {
    const [ex, ey, ez] = this.eye();
    const dx = tx - ex, dz = tz - ez, dist = Math.hypot(dx, dz);
    // (the wander grows past BOT_REACH.steady m: a bot's long shots spray rather than pick off from across the map)
    const wob = this.aimErr * (1 + Math.max(0, dist - BOT_REACH.steady) / BOT_REACH.wobble);
    const wantYaw = Math.atan2(-dx, -dz) + Math.sin(this.g.tick * 0.07 + this.p.id) * wob;
    const wantPitch = Math.atan2(ty - ey, dist) + dist * ballistic + Math.cos(this.g.tick * 0.05 + this.p.id) * wob * 0.6;
    this.yaw += clamp(wrapAngle(wantYaw - this.yaw), -turnRate, turnRate);
    this.pitch += clamp(wantPitch - this.pitch, -turnRate, turnRate);
    // error settles over time; poor shooters settle slower and never get as steady
    this.aimErr = Math.max(0.005 + (1 - this.skill) ** 1.5 * 0.045, this.aimErr * (0.996 - this.skill * 0.012));
    return { dist, err: Math.abs(wrapAngle(wantYaw - this.yaw)), wantYaw };
  }

  // past (or at) the combat area's line: a point well inside it to make for (bots never go out of it: the guard,
  // game.js updateGuard, would kill them), else null
  homeward(x, z, m = 2) {
    const pb = this.g.map.playBound;
    if (Math.abs(x) < pb - m && Math.abs(z) < pb - m) return null;
    return [clamp(x, -(pb - 25), pb - 25), clamp(z, -(pb - 25), pb - 25)];
  }
  push(buttons, mx, mz) {
    const s0 = this.p.s, home = s0.veh < 0 && s0.alive ? this.homeward(s0.x, s0.z) : null;
    if (home) { this.yaw = Math.atan2(-(home[0] - s0.x), -(home[1] - s0.z)); mx = 0; mz = 1; buttons &= ~(BTN.CROUCH | BTN.PRONE); }   // (on foot at the line: straight back in)
    this.yaw = wrapAngle(this.yaw);
    if (s0.chute && s0.chute !== 2) {   // falling free: his parachute opened at a height of his own
      this.openAt ??= CHUTE.bot[0] + Math.random() * (CHUTE.bot[1] - CHUTE.bot[0]);
      buttons &= ~BTN.JUMP;
      if (s0.chute === 1 && s0.y - this.g.map.groundAt(s0.x, s0.z, s0.y) < this.openAt) buttons |= BTN.JUMP;
    } else this.openAt = null;
    // in a trench, making for somewhere past its wall: up over it (a press, let go of between tries)
    if (s0.veh < 0 && s0.onGround && mz > 0.3 && this.g.tick % 30 < 4 && this.g.map.trenches?.length && walledIn(this.g.map, s0, this.yaw)) buttons = buttons & ~(BTN.CROUCH | BTN.PRONE) | BTN.JUMP;
    // at an ammo crate and short of anything: reload to resupply (crates only refill on the reload button)
    const s = this.p.s;
    if (s.reserve[0] < weaponIn(s, 0).reserve || s.reserve[1] < WEAPONS[1].reserve) {
      for (const a of this.g.map.ammo) if (Math.abs(a.y - s.y) < 2 && Math.hypot(a.x - s.x, a.z - s.z) < 2.2) { buttons |= BTN.RELOAD; break; }
    }
    this.p.inputs.push({ seq: ++this.seq, buttons, yaw: this.yaw, pitch: clamp(this.pitch, -1.4, 1.4), mx, mz, weapon: this.weapon, renderTick: this.g.tick });
  }

  // press USE on a rising edge only
  use(want) { const press = want && !this.lastUse; this.lastUse = want; return press ? BTN.USE : 0; }

  // ---- under fire: break off, run for cover on the far side from the shooter, then pop back out ----
  underFire(attacker) {
    const g = this.g, s = this.p.s;
    if (!this.p.alive || s.veh >= 0 || !attacker) return;
    if (this.mast) this.dropMast();                          // being shot at comes first; masts can wait
    this.mastCalmUntil = g.tick + TICK_RATE * 20;
    if (attacker !== this.p) this.avenge = { id: attacker.id, until: g.tick + TICK_RATE * 10 };
    const fresh = g.tick > this.suppressedUntil;
    this.threat = [attacker.s.x, attacker.s.y + 1.4, attacker.s.z];
    this.suppressedUntil = Math.max(this.suppressedUntil, g.tick + Math.round(TICK_RATE * (1.4 + Math.random() * 1.4) * (1.15 - this.skill * 0.35)));
    this.holdFireUntil = this.suppressedUntil - Math.round(TICK_RATE * 0.3 * this.skill);
    if (fresh || !this.cover) this.cover = this.findCover();
  }
  findCover() {
    const g = this.g, s = this.p.s, map = g.map, T = this.threat;
    if (this.manning()) return this.trench.at;   // (down behind his parapet)
    let best = null, bestScore = Infinity;
    const R = 14, tmp = [];
    const step = stepNear(g, this.p, T[0], T[2], R); if (step) return step;   // (a trench close by that faces the shooter: down into it)
    for (const b of map.queryBoxes(s.x - R, s.y - 2, s.z - R, s.x + R, s.y + 3, s.z + R, [])) {
      if (b.kind === KIND.ROOF || b.trench !== undefined || b.max[1] - Math.max(b.min[1], map.heightAt((b.min[0] + b.max[0]) / 2, (b.min[2] + b.max[2]) / 2)) < 0.85) continue;
      const cx = (b.min[0] + b.max[0]) / 2, cz = (b.min[2] + b.max[2]) / 2;
      let dx = cx - T[0], dz = cz - T[2]; const dl = Math.hypot(dx, dz) || 1; dx /= dl; dz /= dl;
      // just past its far face from the shooter: how far the box reaches that way (its half extents along the way out),
      // not half its longest side - which put a bot metres past the end of a long wall (a fence, a cabin's side) shot
      // at from across it
      const r = Math.abs(dx) * (b.max[0] - b.min[0]) * 0.5 + Math.abs(dz) * (b.max[2] - b.min[2]) * 0.5 + 0.75;
      const x = cx + dx * r, z = cz + dz * r, y = map.heightAt(x, z);
      if (map.queryBoxes(x - 0.35, y + 0.1, z - 0.35, x + 0.35, y + 1.2, z + 0.35, tmp).length) continue;   // spot must be free
      if (map.visible(T[0], T[1], T[2], x, y + 0.9, z)) continue;                                            // and hidden when crouched
      const d = Math.hypot(x - s.x, z - s.z);
      const toward = Math.hypot(x - T[0], z - T[2]) < Math.hypot(s.x - T[0], s.z - T[2]) - 4 ? 6 : 0;    // don't charge the shooter
      if (d + toward < bestScore) { bestScore = d + toward; best = [x, z]; }
    }
    return best;
  }
  thinkSuppressed() {
    const g = this.g, s = this.p.s;
    const turnRate = (2.5 + this.skill * 5) / TICK_RATE;
    let buttons = 0, mx = 0, mz = 0;
    const T = this.threat;
    if (this.cover) {
      const dx = this.cover[0] - s.x, dz = this.cover[1] - s.z, d = Math.hypot(dx, dz);
      if (d > 0.7) {
        this.yaw += clamp(wrapAngle(Math.atan2(-dx, -dz) - this.yaw), -turnRate * 2, turnRate * 2);
        mz = 1; if (d > 3) buttons |= BTN.SPRINT;
        if (g.tick > this.stuckCheck) {   // can't get there: give up on this spot
          if (Math.hypot(s.x - this.lastPos[0], s.z - this.lastPos[1]) < 0.4) this.cover = null;
          this.lastPos[0] = s.x; this.lastPos[1] = s.z; this.lastPos[2] = s.y; this.stuckCheck = g.tick + TICK_RATE;
        }
      } else {
        buttons |= BTN.CROUCH;   // in cover: crouch and watch the threat
        this.yaw += clamp(wrapAngle(Math.atan2(-(T[0] - s.x), -(T[2] - s.z)) - this.yaw), -turnRate, turnRate);
      }
    } else {
      // nothing to hide behind: get low and sidestep
      buttons |= this.skill > 0.45 ? BTN.PRONE : BTN.CROUCH;
      if (g.tick > this.nextStrafe) { this.strafe = Math.random() < 0.5 ? -1 : 1; this.nextStrafe = g.tick + TICK_RATE * (0.6 + Math.random() * 0.6); }
      if (!(buttons & BTN.PRONE)) mx = this.strafe * 0.8;
    }
    this.pitch += clamp(-this.pitch, -turnRate, turnRate);
    this.push(buttons | this.use(false), mx, mz);
  }

  think() {
    const g = this.g, p = this.p, s = p.s;
    if (!p.alive) { if (p.spawnChoice < 0 || g.tick % 30 === 0) this.chooseSpawn(); return; }
    if (g.tick % 10 === p.id % 10) this.scan();
    if (!this.goal || g.tick > this.nextGoalTick || (this.goalFlag >= 0 && g.flags[this.goalFlag]?.owner === p.team && !g.contested(this.goalFlag) && Math.random() < 0.01 && !this.holds())) this.pickGoal();
    else if (g.tick % TICK_RATE === p.id % TICK_RATE) {   // once a second: a flag of ours nearby being taken? go now, not at the next re-think
      const f = this.flagUnderAttack();
      if (f >= 0 && f !== this.goalFlag) this.pickGoal();
    }
    if (s.veh >= 0) return this.thinkVehicle();
    if (g.tick < this.suppressedUntil) return this.thinkSuppressed();
    const turnRate = (1.8 + this.skill * 5.2) / TICK_RATE;
    // in or at the edge of a fire (burning bushes, a burning tree overhead): get out of it first, whatever else
    if (g.wildfire.burning.length && g.tick % 10 === p.id % 10) {
      const f = g.wildfire.nearestBurning(s.x, s.z, 2.5);
      if (f) { this.fleeFireUntil = g.tick + TICK_RATE * 1.4; this.fleeYaw = Math.atan2(-(s.x - f.x), -(s.z - f.z)); }
    }
    if (g.barrels.burning.size && g.tick % 10 === p.id % 10) {   // a red barrel alight: about to go up
      const f = g.barrels.nearest(s.x, s.z, BARREL.flee);
      if (f && Math.abs(f.y - s.y) < 4) { this.fleeFireUntil = g.tick + TICK_RATE * 0.5; this.fleeYaw = Math.atan2(-(s.x - f.x), -(s.z - f.z)); }
    }
    if (g.tick < (this.fleeFireUntil || 0)) {
      this.yaw += clamp(wrapAngle(this.fleeYaw - this.yaw), -turnRate * 2, turnRate * 2);
      return this.push(BTN.SPRINT | this.use(false), 0, 1);
    }
    // class work: a medic to a teammate who just fell (revive) or one hurt nearby (a kit), an engineer to a damaged
    // vehicle of ours (repair). Fighting comes first unless the work is right there.
    if (g.tick % 15 === p.id % 15) this.pickJob();
    if (this.job && this.thinkJob(turnRate)) return;
    if (g.tick < this.holdFireUntil + TICK_RATE) this.reactUntil = Math.max(this.reactUntil, this.holdFireUntil);  // re-acquire after breaking off

    // an empty ground vehicle of ours (or nobody's) close by, left out in the field, that would take us nearer the goal:
    // take it - on a map with foot-only flags, where vehicles are left where the road ends below a hill (other maps'
    // bots keep their old ways)
    if (!this.wantVeh && !this.target && !this.targetVeh && g.tick % 30 === p.id % 30 && g.map.flags.some((f) => f.foot)) this.wantVeh = this.fieldVehicle();
    // a friendly helicopter a human flies, set down (or hovering at the ground) close by: hop aboard, now and then
    if (!this.wantVeh && !this.target && !this.targetVeh && g.tick % 15 === p.id % 15) this.wantVeh = this.heliLift();
    // walking to a vehicle we want
    if (this.wantVeh) {
      const v = this.wantVeh;
      const heli = VDEF[v.type].heli;
      const ride = heli ? this.heliBoardable(v, 35)
        : VDEF[v.type].rail ? VDEF[v.type].seats.some((_, i) => g.takeable(p, v, i))   // (the armoured train: any seat it may take)
        : v.type === VT.APC && v.team === p.team && v.occ.some((o, i) => o < 0 && i > 0 && i < VDEF[v.type].seats.length);   // (a passenger's seat)
      if (!v.alive || (v.occ[0] >= 0 && !ride) || (!ride && g.tick > v.claimUntil + TICK_RATE * 10) || this.target || this.targetVeh) this.wantVeh = null;
      else {
        // (a remote gun - the hill bunker's heavy flak - from its gunner's post inside, by the way in: its spawn's `via`)
        const en = entryOf(v, this.entryP || (this.entryP = [0, 0, 0])), via = v.spawn?.via;
        if (this.viaFor !== v) { this.viaFor = v; this.viaK = 0; if (via) { let bd = Infinity; via.forEach(([x, z], k) => { const dd = Math.hypot(x - s.x, z - s.z); if (dd < bd) { bd = dd; this.viaK = k; } }); } }   // (from the nearest point on the way in)
        let tx = en[0], tz = en[2];
        if (via) {
          while (this.viaK < via.length && Math.hypot(via[this.viaK][0] - s.x, via[this.viaK][1] - s.z) < 1.3) this.viaK++;
          if (this.viaK < via.length) [tx, tz] = via[this.viaK];
        }
        const dx = tx - s.x, dz = tz - s.z, d = Math.hypot(en[0] - s.x, en[2] - s.z);
        // (a long walk - down to a boat at the jetty - meets houses and trees: sidestep when stuck, as on foot)
        let wantYaw = Math.atan2(-dx, -dz), jump = 0;
        if (g.tick < this.detourUntil) wantYaw = this.detourYaw;
        if (g.tick > this.stuckCheck) {
          if (Math.hypot(dx, dz) > 2 && this.stuckOnFoot()) jump = this.sidestep();
          this.lastPos[0] = s.x; this.lastPos[1] = s.z; this.lastPos[2] = s.y;
          this.stuckCheck = g.tick + TICK_RATE;
        }
        this.yaw += clamp(wrapAngle(wantYaw - this.yaw), -turnRate, turnRate);
        const b = d < VDEF[v.type].enterR - 0.8 ? this.use(true) : this.use(false);
        const go = Math.hypot(dx, dz);
        return this.push(b | jump | (go > 10 ? BTN.SPRINT : 0), 0, go > (via ? 0.4 : 1) ? 1 : 0);
      }
    }

    let buttons = 0, mx = 0, mz = 0;
    const t = this.target, tv = this.targetVeh;
    if (tv && tv.alive) {
      const D = VDEF[tv.type], sk = this.skill;
      // the launcher's reach: 55 m for a poor shot to 90 m for the best (it doesn't lead, and the rocket's slow, so a
      // vehicle on the move is hard to hit even inside it); the aim off by a little each shot, more for a poor one
      const reach = 55 + sk * 35, rockets = s.mag[1] > 0 || s.reserve[1] > 0;
      if (this.rocketFor !== tv) { this.rocketFor = tv; this.lockT = 0; this.newRocketErr(); }
      const r = Math.min(reach, Math.hypot(tv.x - s.x, tv.z - s.z)), ex = this.rocketErr[0] * r, ey = this.rocketErr[1] * r;
      const a = this.aimAt(tv.x + Math.cos(this.yaw) * ex, tv.y + D.cy + ey, tv.z - Math.sin(this.yaw) * ex, turnRate, 0.0006);
      this.weapon = rockets && a.dist < reach + 45 ? 1 : 0;
      // the rocket only once it's held the vehicle in its sights a while: longer the further, and the poorer the shot
      this.lockT = s.weapon === 1 && a.err < 0.04 ? this.lockT + 1 : 0;
      const locked = this.lockT > TICK_RATE * (BOT_ROCKET.lock + (1.3 - sk) * a.dist / BOT_ROCKET.lockPer);
      // one rocket at a time at a vehicle from the whole team: the crew gets BOT_ROCKET.gap s to answer, back off or
      // pop smoke between hits, rather than a volley from every bot in sight at once
      const clear = g.tick >= (tv.botRocketUntil?.[p.team] ?? 0);
      // (a semi-automatic primary, the DMR: a pull per shot, released between them)
      if (s.weapon === this.weapon && g.tick > this.reactUntil && a.err < 0.04 && (this.weapon === 0 ? weaponIn(s, 0).auto || g.tick % 16 < 8 : locked && clear && a.dist < reach)) {
        buttons |= BTN.FIRE;
        if (this.weapon === 1) {
          this.lockT = 0; this.newRocketErr();
          (tv.botRocketUntil ||= [0, 0])[p.team] = g.tick + Math.round(TICK_RATE * BOT_ROCKET.gap * (0.8 + Math.random() * 0.4));
        }
      }
      if (this.weapon === 1 && s.mag[1] === 0) buttons |= BTN.RELOAD;
      // out of reach with a rocket in hand: close in on it
      if (this.weapon === 1 && a.dist > reach - 5) { mz = 1; mx = 0; }
      else mx = this.strafe * 0.6;
      if (g.tick > this.nextStrafe) { this.strafe = -this.strafe; this.nextStrafe = g.tick + TICK_RATE * (0.8 + Math.random()); }
      if (this.manning()) { [mx, mz] = this.onStep(); if (s.weapon === 1 && s.mag[1] === 0) buttons |= BTN.CROUCH; }
    } else if (t && t.alive) {
      this.weapon = 0;
      // a target down in the grass is a guess: the aim keeps wandering (a little under a degree to ~4 degrees)
      const conc = this.concealOf(t);
      if (conc > 0.1) this.aimErr = Math.max(this.aimErr, conc * 0.075);
      const a = this.aimAt(t.s.x, t.s.y + (t.s.prone ? 0.3 : t.s.crouch ? 0.9 : 1.25), t.s.z, turnRate);
      const dist = a.dist;
      if (g.tick > this.nextStrafe) { this.strafe = Math.random() < 0.5 ? -1 : 1; this.nextStrafe = g.tick + TICK_RATE * (0.6 + Math.random()); }
      mx = this.strafe * (dist < 50 ? 0.9 : 0.4);
      mz = dist > 40 ? 0.6 : dist < 8 ? -0.5 : 0;
      if (dist > 25 && this.ads) buttons |= BTN.ADS;
      if (this.round && dist > 14 && dist < 65) { mx = this.round; mz = 0.5; buttons &= ~BTN.ADS; }   // (round to his side: scan)
      else if (this.crouchShoot && dist > 30) { buttons |= BTN.CROUCH; mx = 0; }
      if (g.tick > this.reactUntil && a.err < 0.06 && g.tick > this.pauseUntil) {
        buttons |= BTN.FIRE;
        if (++this.burst > 3 + this.skill * 6 + Math.random() * 6) { this.burst = 0; this.pauseUntil = g.tick + Math.round(TICK_RATE * (0.2 + Math.random() * 0.3) * (1.8 - this.skill)); }
      }
      // a semi-automatic primary (the DMR, the shotgun): a pull per shot, let go between; a shotgun closes in, and holds
      // its fire past where its pellets still tell
      // the primary dry: the pistol, while it has rounds
      const dry = s.mag[0] === 0 && s.reserve[0] === 0, pistol = s.mag[3] + s.reserve[3] > 0;
      if (this.weapon === 0 && dry && pistol) this.weapon = 3;
      else if (this.weapon === 3 && !dry) this.weapon = 0;   // (topped up again: back to the primary)
      const W0 = weaponIn(s, this.weapon);
      if ((this.weapon === 0 || this.weapon === 3) && !W0.auto && g.tick % 10 >= 5) buttons &= ~BTN.FIRE;
      if (W0.pellets && this.weapon === 0) { if (dist > 10) mz = 1; if (dist > W0.farRange * 1.2) buttons &= ~BTN.FIRE; }
      // a hurt rifleman in a fight at range: smoke between them and the enemy, now and then (the throw follows the aim)
      if (p.cls === CLASS.RIFLEMAN && this.weapon === 0 && dist > 15 && dist < 60 && p.health < 60 && this.gadgetReady() && Math.random() < 0.01) buttons |= BTN.GADGET;
      // up close, or with nothing left to shoot: knife
      if (dist < 2.3 || (dry && !pistol)) {
        this.weapon = 2; mz = dist > 1.6 ? 1 : 0; mx *= 0.3;
        buttons &= ~BTN.ADS;
        if (a.err < 0.25 && dist < 2.1 && g.tick % 8 < 4) buttons |= BTN.FIRE; else buttons &= ~BTN.FIRE;
      }
      if (g.tick > this.nextNade && dist > 12 && dist < 28 && s.grenades > 0 && Math.random() < 0.0015 + this.skill * 0.003) {
        buttons |= BTN.GRENADE; this.nextNade = g.tick + TICK_RATE * 8;
      }
      if (s.weapon !== this.weapon) buttons &= ~BTN.FIRE;
      // on a fire step: he keeps his place, and is down behind the parapet between bursts when he's been hit
      // (or makes for one close by, with somebody to shoot at beyond it)
      if ((!this.trench || this.trench.quick) && dist > 22 && g.tick % 20 === p.id % 20) { const at = stepNear(g, p, t.s.x, t.s.z, this.trench ? 3 : TACTICS.trench.step); this.trench = at && { at, quick: true }; }
      if (this.trench?.quick && dist > 14 && !this.manning()) { [mx, mz] = moveFacing(Math.atan2(-(this.trench.at[0] - s.x), -(this.trench.at[1] - s.z)), this.yaw); buttons &= ~BTN.CROUCH; }
      if (this.manning() && dist > 5) { [mx, mz] = this.onStep(); buttons &= ~BTN.CROUCH; if (g.tick < this.pauseUntil && (p.health < 70 || (g.tick + p.id * 31) % 240 < 90)) buttons |= BTN.CROUCH; }
    } else if (this.mast && this.thinkMast(turnRate)) {
      return;
    } else {
      if (this.trench?.quick) this.trench = null;   // (nobody left to shoot: on his way again)
      this.weapon = 0;
      const side = this.comeRound(), [gx, gz] = side ? pastRock(g.map, s.x, s.z, side[0], side[1], 0.9) || side : this.waypoint(s.x, s.z, false);
      const dx = gx - s.x, dz = gz - s.z, dist = Math.hypot(dx, dz);
      let wantYaw = Math.atan2(-dx, -dz);
      if (g.tick < this.detourUntil) wantYaw = this.detourYaw;
      const post = this.post && this.goal === this.post.at, there = dist < (post ? 0.8 : 2.5), L = this.lost && g.tick < this.lost.until ? this.lost : null;
      let face = wantYaw, up = 0;
      if (L) { face = Math.atan2(-(L.x - s.x), -(L.z - s.z)); up = Math.atan2(L.y - s.y - eyeHeight(s), Math.hypot(L.x - s.x, L.z - s.z)); }   // the gun where he last saw one, whichever way he walks
      else if (there && this.look) face = Math.atan2(-(this.look[0] - s.x), -(this.look[1] - s.z)) + Math.sin(g.tick * 0.012 + p.id) * 0.6;   // holding a flag: watching where they'd come from
      this.yaw += clamp(wrapAngle(face - this.yaw), -turnRate, turnRate);
      this.pitch += clamp(up - this.pitch, -turnRate, turnRate);
      if (!there) {
        mz = 1;
        if (L) [mx, mz] = moveFacing(wantYaw, this.yaw);
        else if (Math.hypot(this.goal[0] - s.x, this.goal[1] - s.z) > 18) buttons |= BTN.SPRINT;
      } else if (this.manning()) { [mx, mz] = this.onStep(); if (!L && (g.tick + p.id * 97) % 420 < 100) buttons |= BTN.CROUCH; }   // (up on the step, looking over; down now and then)
      else if (post && this.skill > 0.25 && !L) buttons |= BTN.CROUCH;
      // a grenade over whatever he went behind
      if (L && s.grenades > 0 && g.tick > this.nextNade && Math.abs(wrapAngle(face - this.yaw)) < 0.12) {
        const d = Math.hypot(L.x - s.x, L.z - s.z);
        if (d > 12 && d < 28 && Math.random() < 0.004 + this.skill * 0.012) { buttons |= BTN.GRENADE; this.nextNade = g.tick + TICK_RATE * 8; }
      }
      // asking: hurt with no medic about, or short of ammo - now and then, to the squad
      if (g.tick > (this.nextAsk || 0)) {
        this.nextAsk = g.tick + TICK_RATE * (8 + Math.random() * 8);
        if (p.health < 45 && Math.random() < 0.5) g.markSquad(p, CALLOUT.MEDIC, 0, 0, 0);
        else if (s.reserve[0] < weaponIn(s, 0).mag && Math.random() < 0.5) g.markSquad(p, CALLOUT.AMMO, 0, 0, 0);
      }
      // near its goal flag, a free gun nest there: man it now and then
      if (this.goalFlag >= 0 && Math.random() < (g.strike ? 0.04 : 0.01) && !this.wantVeh) {
        const f = g.map.flags[this.goalFlag];
        for (const v of g.vehicles) {
          if (!v.alive || v.hidden || !VDEF[v.type].fixed || v.occ[0] >= 0 || (v.team !== p.team && v.occ.some((o) => o >= 0)) || !g.takeable(p, v, 0)) continue;
          if (Math.hypot(v.x - f.x, v.z - f.z) > 30 || Math.hypot(v.x - s.x, v.z - s.z) > 25) continue;
          this.wantVeh = v; v.claim = p.id; v.claimUntil = g.tick + TICK_RATE * 15; break;
        }
      }
      // a bot squad leader near its goal: the squad's spawn beacon there, if there's none
      if (this.goalFlag >= 0 && Math.random() < 0.004 && g.isLeader(p) && !g.squadBeacon(p.team, p.squad)) {
        const f = g.map.flags[this.goalFlag], fd = Math.hypot(f.x - s.x, f.z - s.z);
        if (fd > 25 && fd < 90) g.placeBeacon(p);
      }
      // an engineer on the move: a mine on the road now and then, out of its own HQ's reach (where enemy armour drives)
      if (p.cls === CLASS.ENGINEER && dist > 2.5 && this.gadgetReady() && Math.random() < 0.004 && g.map.roadDist && g.map.roadDist(s.x, s.z) < 2.5) {
        const hq = g.map.hqs?.[p.team];
        if (!hq || Math.hypot(hq.x - s.x, hq.z - s.z) > 70) buttons |= BTN.GADGET;
      }
      else if (!this.holds() && Math.random() < 0.01) this.pickGoal();
      if (s.mag[0] < weaponIn(s, 0).mag * 0.4 && s.reserve[0] > 0) buttons |= BTN.RELOAD;
      if (g.tick > this.stuckCheck) {
        if ((mz > 0 || mx) && this.stuckOnFoot()) { buttons |= this.sidestep(wantYaw); this.flank = this.lost = null; }
        this.lastPos[0] = s.x; this.lastPos[1] = s.z; this.lastPos[2] = s.y;
        this.stuckCheck = g.tick + TICK_RATE;
      }
      if (g.tick < this.detourUntil && Math.random() < 0.05) buttons |= BTN.JUMP;
    }
    buttons |= this.use(false);
    this.push(buttons, mx, mz);
  }

  pickJob() {
    const g = this.g, p = this.p, s = p.s, busy = !!(this.target || this.targetVeh);
    if (this.job || this.wantVeh || s.veh >= 0) return;
    // a squadmate asking for a medic (a medic) or ammo (a rifleman) within reach: go to them
    const ask = p.cls === CLASS.MEDIC ? CALLOUT.MEDIC : p.cls === CLASS.RIFLEMAN ? CALLOUT.AMMO : -1;
    if (ask >= 0 && !busy) for (const q of g.players.values()) {
      if (q === p || q.team !== p.team || q.squad !== p.squad || !q.alive || q.callout?.kind !== ask || q.callout.expires < g.tick) continue;
      const d = Math.hypot(q.s.x - s.x, q.s.z - s.z);
      if (d < 60 && d > 3) { this.job = { kind: 'reach', q, then: ask, until: g.tick + TICK_RATE * 25 }; return; }
    }
    if (p.cls === CLASS.MEDIC) {
      let best = null, bd = busy ? 15 : 35;
      for (const q of g.players.values()) {
        if (q === p || q.team !== p.team || q.alive || !q.deathPos) continue;
        const left = ABILITY.reviveWindow - (g.tick - q.deathTick) / TICK_RATE;
        const d = Math.hypot(q.deathPos[0] - s.x, q.deathPos[2] - s.z);
        if (left > 1 + d / 6 && d < bd && Math.abs(q.deathPos[1] - s.y) < 6) { bd = d; best = q; }
      }
      if (best) { this.job = { kind: 'revive', q: best, until: g.tick + TICK_RATE * ABILITY.reviveWindow }; return; }
      if (busy || g.tick < p.kitReady || g.kitsOut(p) >= KIT.max) return;
      for (const q of g.players.values()) {
        if (q === p || q.team !== p.team || !q.alive || q.s.veh >= 0 || q.health > 60) continue;
        const d = Math.hypot(q.s.x - s.x, q.s.z - s.z);
        if (d > 3 && d < 9) { this.job = { kind: 'kit', q, until: g.tick + TICK_RATE * 1.5 }; return; }
      }
    } else if (p.cls === CLASS.ENGINEER) {
      let best = null, bd = busy ? 12 : 60;
      for (const v of g.vehicles) {
        const D = VDEF[v.type];
        if (!v.alive || v.hidden || D.cable || v.team !== p.team || v.hp > D.hp * 0.85 || Math.hypot(v.vx, v.vz) > ABILITY.repairVehSpeed) continue;
        if (v.type === VT.BOAT && v.y > s.y + 3) continue;
        const d = Math.hypot(v.x - s.x, v.z - s.z) - (p.callout?.kind === CALLOUT.REPAIR ? 30 : 0);
        if (d < bd) { bd = d; best = v; }
      }
      if (best) { this.job = { kind: 'repair', v: best, until: g.tick + TICK_RATE * 40 }; return; }
      // a cut in the railway (shared/train.js): the side holding the train goes to mend it from further off, anyone near
      let md = Infinity;
      (g.map.railways || []).forEach((rw, line) => {
        const ours = g.holds?.[line]?.owner === p.team;
        for (const id of rw.pieces) {
          if (g.map.alive[id]) continue;
          const at = railPieceAt(g.map, id), d = Math.hypot(at[0] - s.x, at[2] - s.z);
          if (d < (busy ? 12 : ours ? 120 : 40) && d < md) { md = d; best = id; }
        }
      });
      if (typeof best === 'number') { this.job = { kind: 'mend', id: best, until: g.tick + TICK_RATE * 45 }; return; }
      // a strike round's base: a defender to the nearest downed block of it (mendBase in game.js)
      const S = g.strike;
      if (S && p.team !== S.attacker && !busy) {
        let bd = BOT_STRIKE.mend, id = -1;
        for (const t of S.targets) {
          if (Math.hypot(t.x - s.x, t.z - s.z) > bd + 20) continue;
          for (const b of t.boxes) {
            if (g.map.alive[b]) continue;
            const q = g.map.boxes[b], d = Math.hypot((q.min[0] + q.max[0]) / 2 - s.x, (q.min[2] + q.max[2]) / 2 - s.z) + q.min[1] - s.y;   // (low first: what's above rests on it)
            if (d < bd) { bd = d; id = b; }
          }
        }
        if (id >= 0) this.job = { kind: 'base', id, until: g.tick + TICK_RATE * 60 };
      }
    }
  }
  // the next point of job j's way on foot to (x, z) (footPath): looked for once, again when it's strayed off it or got
  // no further along it for 6 s; straight there if there's none
  footTo(j, x, z) {
    const g = this.g, s = this.p.s;
    let w = j.way;
    if (!w || w.x !== x || w.z !== z || g.tick > w.until || (w.pts && Math.hypot(w.pts[w.k][0] - s.x, w.pts[w.k][1] - s.z) > 5)) {
      w = j.way = { x, z, k: 0, until: g.tick + TICK_RATE * 6, pts: footPath(g.map, s.x, s.y, s.z, x, z) };
    }
    if (!w.pts) return [x, z];
    while (w.k < w.pts.length - 1 && Math.hypot(w.pts[w.k][0] - s.x, w.pts[w.k][1] - s.z) < 1.2) { w.k++; w.until = g.tick + TICK_RATE * 6; }
    return w.pts[w.k];
  }
  // the spots beside box q a soldier fits at, a step out from the middle of each of its sides, the nearest first
  besideBox(q) {
    const map = this.g.map, s = this.p.s, r = PLAYER.radius, out = [];
    const cx = (q.min[0] + q.max[0]) / 2, cz = (q.min[2] + q.max[2]) / 2, hx = (q.max[0] - q.min[0]) / 2 + 1.1, hz = (q.max[2] - q.min[2]) / 2 + 1.1;
    for (const [x, z] of [[cx - hx, cz], [cx + hx, cz], [cx, cz - hz], [cx, cz + hz]]) {
      const y = map.groundAt(x, z, s.y + 1);
      if (!map.queryBoxes(x - r, y + FOOT.step, z - r, x + r, y + PLAYER.height, z + r, []).length) out.push([x, z]);
    }
    return out.sort((a, b) => Math.hypot(a[0] - s.x, a[1] - s.z) - Math.hypot(b[0] - s.x, b[1] - s.z));
  }
  // stuck: off to one side for a second or so, with a hop -> the button for it
  sidestep(from = this.yaw) {   // (from: the way he walks, where that isn't the way he looks)
    this.detourUntil = this.g.tick + TICK_RATE * (0.8 + Math.random());
    this.detourYaw = from + (Math.random() < 0.5 ? 1 : -1) * (1.0 + Math.random() * 1.2);
    return BTN.JUMP;
  }
  // walking, but hardly anywhere since the last look a second ago (lastPos). Climbing is getting somewhere: up steep
  // ground (SLOPE) a soldier gains ~0.6 m of height a second and only ~0.5 m along, and taken for stuck a bot turned
  // off half-way up a bank and slid back down, over and over
  stuckOnFoot() {
    const s = this.p.s, L = this.lastPos;
    return Math.hypot(s.x - L[0], s.z - L[1]) < 1.0 && !(s.onGround && s.y - L[2] > 0.3);
  }
  // the class gadget (GADGETS) can go now: off cooldown, and fewer than its cap out
  gadgetReady() { const G = GADGETS[this.p.cls]; return !!G && this.g.tick >= this.p.kitReady && this.g.gadgetsOut(this.p) < G.max; }
  engineerComing(v) {
    for (const q of this.g.players.values()) {
      if (!q.alive || q.team !== this.p.team || q.s.veh >= 0) continue;
      if (q.repairing === v.id || (q.bot?.job?.v === v && Math.hypot(q.s.x - v.x, q.s.z - v.z) < 30)) return true;
    }
    return false;
  }
  // the job's walking and work; false hands the tick back to the usual thinking (and drops a job that's over)
  thinkJob(turnRate) {
    const g = this.g, p = this.p, s = p.s, j = this.job;
    const drop = (why) => { j.why = why; this.job = null; return false; };   // (why: for tests and tools)
    if (g.tick > j.until) return drop('time');
    let tx, tz, d, near;
    if (j.kind === 'revive') {
      if (j.q.alive || !j.q.deathPos || j.q.team !== p.team) return drop(j.q.alive ? 'up' : 'gone');
      [tx, , tz] = j.q.deathPos; d = Math.hypot(tx - s.x, tz - s.z); near = d < ABILITY.reviveRange - 0.7;
      if (this.target && d > 15) return drop('fight');
    } else if (j.kind === 'reach') {   // to a squadmate who asked: a medic then lobs a kit, a rifleman stays by them a while (ammo)
      const q = j.q;
      if (!q.alive || q.callout?.kind !== j.then || this.target) return drop('over');
      tx = q.s.x; tz = q.s.z; d = Math.hypot(tx - s.x, tz - s.z);
      if (j.then === CALLOUT.MEDIC && d < 8) { this.job = { kind: 'kit', q, until: g.tick + TICK_RATE * 1.5 }; return this.thinkJob(turnRate); }
      near = d < ABILITY.radius - 2;
      if (near && !j.arrived) { j.arrived = true; j.until = Math.min(j.until, g.tick + TICK_RATE * 4); }
    } else if (j.kind === 'kit') {
      const q = j.q;
      if (!q.alive || q.health > 75 || g.tick < p.kitReady || this.target) return drop('kit');
      tx = q.s.x; tz = q.s.z; d = Math.hypot(tx - s.x, tz - s.z);
      if (d > 11) return drop('far');
      // lob it to their feet: the pitch for the range (the throw adds 0.25 rad and a little lift)
      const want = Math.atan2(-(tx - s.x), -(tz - s.z));
      this.yaw += clamp(wrapAngle(want - this.yaw), -turnRate * 2, turnRate * 2);
      const theta = Math.asin(Math.min(1, d * -KIT.gravity / (KIT.speed * KIT.speed))) / 2;
      this.pitch = clamp(theta - 0.4, -0.6, 0.6);
      const aimed = Math.abs(wrapAngle(want - this.yaw)) < 0.12;
      if (aimed) this.job = null;
      this.push((aimed ? BTN.GADGET : 0) | this.use(false), 0, 0);
      return true;
    } else if (j.kind === 'mend') {   // a cut in the railway: stand at it until it's whole (mendRail in game.js)
      if (g.map.alive[j.id]) return drop('done');
      const at = railPieceAt(g.map, j.id), go = railMendGoal(g.map, j.id, s.x, s.y, s.z, g.vehicles.filter((v) => VDEF[v.type].rail).map((v) => [v.x, v.z]));   // (a cut in the deck: up onto it first)
      const to = go !== at && onRail(g.map, s.x, s.y, s.z) && Math.hypot(at[0] - s.x, at[2] - s.z) < FOOT.reach ? at : go;   // (up on it: along it to the cut)
      [tx, tz] = go !== at ? this.footTo(j, to[0], to[2]) : [go[0], go[2]];
      d = Math.hypot(at[0] - s.x, at[2] - s.z);
      if ((this.target || this.targetVeh) && d > 12) return drop('fight');
      near = railCut(g.map, s.x, s.y, s.z, TRAIN.fix.reach - 0.5) === j.id;
    } else if (j.kind === 'base') {   // a downed block of the base: stand beside it, still, until it's back (then the next)
      if (g.map.alive[j.id] || !g.strike) { this.job = null; this.pickJob(); return this.job ? this.thinkJob(turnRate) : false; }
      const q = g.map.boxes[j.id], cx = (q.min[0] + q.max[0]) / 2, cz = (q.min[2] + q.max[2]) / 2;
      const ex = Math.max(q.min[0] - s.x, 0, s.x - q.max[0]), ez = Math.max(q.min[2] - s.z, 0, s.z - q.max[2]);
      d = Math.hypot(ex, ez);
      if ((this.target || this.targetVeh) && d > 12) return drop('fight');
      const inside = s.x > q.min[0] - 0.4 && s.x < q.max[0] + 0.4 && s.z > q.min[2] - 0.4 && s.z < q.max[2] + 0.4;
      // (to its middle, but out of its own footprint: a soldier standing where it goes keeps it from coming back)
      tx = inside ? s.x + (s.x - cx) * 4 : cx; tz = inside ? s.z + (s.z - cz) * 4 : cz;
      near = !inside && d < STRIKE.mendReach - 0.8;
      // (straight at it until something's in the way - mostly the house it belongs to - then round by a way to a spot beside it)
      if (j.spots?.length && !inside) { [tx, tz] = this.footTo(j, ...j.spots[0]); if (!j.way.pts) j.spots.shift(); }
    } else {
      const v = j.v, D = VDEF[v.type];
      if (!v.alive || v.team !== p.team) return drop('lost');
      if (v.hp >= D.hp) return drop('done');
      if (Math.hypot(v.x - s.x, v.z - s.z) > 70) return drop('moved');   // (driven off; a short move it waits out)
      tx = v.x; tz = v.z; d = distToVehicle(v, s.x, s.y + 1, s.z);
      if ((this.target || this.targetVeh) && d > 12) return drop('fight');   // (at it, the work goes on: the hull is cover)
      near = d < ABILITY.repairReach - 0.3;
    }
    const want = Math.atan2(-(tx - s.x), -(tz - s.z));
    if (near) {   // there: face it and work (crouched over a fallen teammate; still at a vehicle, tools out)
      this.yaw += clamp(wrapAngle(want - this.yaw), -turnRate, turnRate);
      this.pitch += clamp(-0.35 - this.pitch, -turnRate, turnRate);
      if (j.kind === 'revive') { this.push(BTN.CROUCH | this.use(!this.lastUse), 0, 0); return true; }
      this.push(this.use(false), 0, 0);
      return true;
    }
    let wantYaw = want, jump = 0;
    // (up on the railway's deck: never a sidestep, which ran off its edge - a jump, straight on, over the slab's lip)
    const up = j.kind === 'mend' && onRail(g.map, s.x, s.y, s.z);
    if (up) this.detourUntil = 0;
    if (g.tick < this.detourUntil) wantYaw = this.detourYaw;
    if (g.tick > this.stuckCheck) {
      if (up && this.stuckOnFoot()) jump = BTN.JUMP;
      else if (j.kind === 'base' && !j.spots && this.stuckOnFoot()) j.spots = this.besideBox(g.map.boxes[j.id]);
      else if (this.stuckOnFoot()) jump = this.sidestep();
      this.lastPos[0] = s.x; this.lastPos[1] = s.z; this.lastPos[2] = s.y;
      this.stuckCheck = g.tick + TICK_RATE;
    }
    this.yaw += clamp(wrapAngle(wantYaw - this.yaw), -turnRate * 1.5, turnRate * 1.5);
    this.pitch += clamp(-this.pitch, -turnRate, turnRate);
    this.push(jump | (d > 4 ? BTN.SPRINT : 0) | this.use(false), 0, 1);
    return true;
  }

  // A friendly helicopter flown by a human, low and slow enough to climb into, with a seat behind the pilot free.
  heliBoardable(v, reach) {
    const g = this.g, p = this.p, s = p.s, D = VDEF[v.type];
    if (!v.alive || v.hidden || !D.heli || v.team !== p.team) return false;
    const pilot = v.occ[0] >= 0 && g.players.get(v.occ[0]);
    if (!pilot || pilot.bot) return false;
    if (v.y - g.map.heightAt(v.x, v.z) > HELI_BOARD.alt || Math.hypot(v.vx, v.vz) > HELI_BOARD.speed) return false;
    if (!v.occ.some((o, i) => o < 0 && i > 0 && i < D.seats.length)) return false;
    return Math.hypot(v.x - s.x, v.z - s.z) < reach;
  }
  // Whether to run for one: a roll per helicopter per landing (heliRolls: vehicle id -> the tick the roll holds to),
  // so a bot near a waiting helicopter decides once rather than every check.
  heliLift() {
    const g = this.g;
    this.heliRolls ??= new Map();
    for (const v of g.vehicles) {
      if (!this.heliBoardable(v, HELI_BOARD.reach)) continue;
      const until = this.heliRolls.get(v.id);
      if (until !== undefined && g.tick < until) continue;
      const yes = Math.random() < HELI_BOARD.chance;
      this.heliRolls.set(v.id, g.tick + TICK_RATE * HELI_BOARD.reroll);
      if (yes) return v;
    }
    return null;
  }

  // ---- ferrying a vehicle on the HC-40's sling (BOT_FERRY) ----
  // The plan, made at the HQ on spawning: the transport, the load, where to set it down. false: none to be had
  planFerry() {
    const g = this.g, p = this.p, s = p.s, F = BOT_FERRY;
    if (g.strike) return false;
    const heli = g.vehicles.find((v) => v.type === VT.TRANSPORT && v.alive && !v.hidden && v.team === p.team && v.onGround && v.load < 0
      && !v.occ.some((o) => o >= 0) && !(v.claim >= 0 && v.claim !== p.id && g.tick < v.claimUntil) && Math.hypot(v.x - s.x, v.z - s.z) < F.reach);
    if (!heli) return false;
    const held = (i) => g.flags[i]?.owner === p.team;
    const open = g.map.flags.map((_, i) => i).filter((i) => !held(i) && !g.map.flags[i].bunker);
    if (!open.length) return false;
    for (const L of g.vehicles) {
      const LD = VDEF[L.type];
      if (!L.alive || L.hidden || !LD.sling || LD.boat || L.team !== p.team || L.slung >= 0 || L.load >= 0 || L.occ.some((o) => o >= 0) || !L.onGround) continue;
      if ((L.claim >= 0 && L.claim !== p.id && g.tick < L.claimUntil) || Math.hypot(L.x - heli.x, L.z - heli.z) > F.idle) continue;
      // where to: the held flag nearest a flag we don't hold, else short of the nearest one we don't hold
      let best = null, bd = Infinity;
      g.map.flags.forEach((f, i) => {
        if (!held(i) || f.bunker || Math.hypot(f.x - L.x, f.z - L.z) < F.far) return;
        for (const j of open) { const o = g.map.flags[j], d = Math.hypot(o.x - f.x, o.z - f.z); if (d < bd) { bd = d; best = { f, toward: { x: 2 * f.x - o.x, z: 2 * f.z - o.z }, k: F.near }; } }   // (on its side away from the fight)
      });
      if (!best) {
        for (const j of open) { const o = g.map.flags[j], d = Math.hypot(o.x - L.x, o.z - L.z); if (d >= F.far && d < bd) { bd = d; best = { f: o, toward: L, k: F.short }; } }
      }
      if (!best) continue;
      const drop = this.dropSpot(best.f, best.toward, best.k, LD);
      if (!drop || Math.hypot(drop[0] - L.x, drop[1] - L.z) < F.trip) continue;
      const lm = LD.sling.mass, ceil = HELI_CEILING - SLING.ceil * lm - F.margin;
      const hang = SLING.len + liftY(LD) - SLING.hook;
      if (this.legClear(heli.x, heli.z, L.x, L.z) + F.clear > ceil || this.legClear(L.x, L.z, drop[0], drop[1]) + F.clear + hang > ceil) continue;   // (too high to carry it over)
      heli.claim = L.claim = p.id; heli.claimUntil = L.claimUntil = g.tick + TICK_RATE * F.secs;
      this.ferry = { heli: heli.id, load: L.id, drop, stage: 'pick', until: g.tick + TICK_RATE * F.secs, home: [heli.x, heli.z], fire: 0 };
      this.wantVeh = heli;
      return true;
    }
    return false;
  }
  // a level, dry spot clear of what's built, k[0]-k[1] m from flag f on the side toward `toward`
  dropSpot(f, toward, k, LD) {
    const map = this.g.map, r = (LD.half ? Math.max(LD.half[0], LD.half[2]) : 2) + 1.5, pb = (map.playBound ?? 188) - 10;
    const a0 = Math.atan2(toward.x - f.x, toward.z - f.z), tmp = [];
    for (let t = 0; t < 24; t++) {
      const d = k[0] + (k[1] - k[0]) * ((t * 7) % 24) / 23, a = a0 + (t % 2 ? 1 : -1) * Math.floor(t / 2) * 0.35;
      const x = f.x + Math.sin(a) * d, z = f.z + Math.cos(a) * d;
      if (Math.abs(x) > pb || Math.abs(z) > pb) continue;
      const h = map.heightAt(x, z);
      if (h < WATER_LEVEL + 0.4) continue;
      if (Math.max(...[[r, 0], [-r, 0], [0, r], [0, -r]].map(([ox, oz]) => Math.abs(map.heightAt(x + ox, z + oz) - h))) > 1.2) continue;
      if (map.queryBoxes(x - r, h - 1, z - r, x + r, h + 30, z + r, tmp).some((b) => !map.alive || map.alive[b.id])) continue;
      return [x, z];
    }
    return null;
  }
  // the highest ground along a leg (every 8 m, and 20 m either side of its line)
  legClear(x0, z0, x1, z1) {
    const map = this.g.map, d = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.ceil(d / 8)), ux = (x1 - x0) / (d || 1), uz = (z1 - z0) / (d || 1);
    let top = -Infinity;
    for (let i = 0; i <= n; i++) {
      const x = x0 + (x1 - x0) * i / n, z = z0 + (z1 - z0) * i / n;
      for (const o of [0, 20, -20]) top = Math.max(top, map.heightAt(x - uz * o, z + ux * o));
    }
    return Math.max(top, WATER_LEVEL);
  }
  // Flying the HC-40 on a ferry: up to the load, hooked; over to the drop spot, lowered until it rests, let go; home,
  // landed, out. Steered by the velocity the flight model asks for: the nose at the target from afar, sideways and fore
  // and aft over it close in, the height by climbing (JUMP), sinking (CROUCH) or holding
  thinkFerry(v, D) {
    const g = this.g, F = this.ferry, B = BOT_FERRY;
    const L = g.vehicles[F.load], LD = L && VDEF[L.type];
    if (g.tick > F.until && F.stage !== 'home') F.stage = v.load >= 0 ? 'lower' : 'home';
    if (F.stage === 'pick' && v.load === F.load) F.stage = 'carry';
    if (F.stage === 'pick' && (!L || !L.alive || L.slung >= 0 || L.occ[0] >= 0)) F.stage = 'home';
    if ((F.stage === 'carry' || F.stage === 'lower') && v.load < 0) F.stage = 'home';
    if (F.stage === 'carry' && v.hp < D.hp * B.hurt) { F.drop = [v.x, v.z]; F.stage = 'lower'; }   // (shot up: set it down here)
    // resting on something over the ground (a roof, a wall it swung onto): lift it off again before letting go
    const perched = F.stage === 'lower' && L && L.onGround && L.y - g.map.heightAt(L.x, L.z) > 1.2;
    if (perched) F.lift = g.tick + TICK_RATE * 3;
    let tx, tz, ty, close = 8;
    const hang = LD ? SLING.len + liftY(LD) - SLING.hook : 0;
    if (F.stage === 'pick') {
      tx = L.x; tz = L.z;
      const over = L.y + liftY(LD) + 10 - SLING.hook, d = Math.hypot(tx - v.x, tz - v.z);
      ty = d > 25 ? Math.max(over, this.legClear(v.x, v.z, tx, tz) + B.clear) : over;
      close = 2.5;
    } else if (F.stage === 'carry' || F.stage === 'lower') {
      [tx, tz] = F.drop;
      const d = Math.hypot(tx - v.x, tz - v.z), gy = g.map.heightAt(tx, tz);
      if (F.stage === 'carry' && d < 6 && Math.hypot(v.vx, v.vz) < 2.5) F.stage = 'lower';
      ty = F.stage === 'lower' ? gy + hang - 1.5 + (g.tick < (F.lift || 0) ? 7 : 0) : Math.max(gy + hang + 6, this.legClear(v.x, v.z, tx, tz) + B.clear + hang);
      close = 2.5;
    } else {
      [tx, tz] = F.home;
      const d = Math.hypot(tx - v.x, tz - v.z);
      ty = d > 12 ? this.legClear(v.x, v.z, tx, tz) + B.clear : g.map.heightAt(tx, tz) - 2;
      if (v.onGround && d < 20) { this.ferry = null; return this.push(this.use(true), 0, 0); }   // landed: out
    }
    // the nose at the target while it's far; close in, fore and aft and sideways at it on the heading it has
    const dx = tx - v.x, dz = tz - v.z, d = Math.hypot(dx, dz);
    if (d > close * 3) this.yaw = Math.atan2(-dx, -dz);
    else this.yaw = v.yaw;
    const fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw), ahead = dx * fx + dz * fz, right = dx * -fz + dz * fx;
    const va = v.vx * fx + v.vz * fz, vr = v.vx * -fz + v.vz * fx;
    const want = Math.min(B.cruise, d * 0.45 + 0.5), facing = Math.abs(wrapAngle(Math.atan2(-dx, -dz) - v.yaw)) < 0.5;
    let mz, mx;
    if (d > close * 3) { mz = clamp(facing ? (want - va) / 4 : -va / 4, -1, 1); mx = clamp(-vr / 3, -1, 1); }
    else { mz = clamp(ahead * 0.25 - va * 0.6, -1, 1); mx = clamp(right * 0.35 - vr * 0.6, -1, 1); }
    // the height: never with the load (or itself) lower than 6 m over the ground under it on the way
    const under = g.map.heightAt(v.x, v.z), low = v.y - under < (F.stage === 'carry' ? hang + 6 : 4) && !(F.stage === 'lower' || (F.stage === 'home' && d < 12));
    let buttons = 0;
    if (low || v.y < ty - 0.6) buttons |= BTN.JUMP;
    else if (v.y > ty + 0.8 && v.vy > (F.stage === 'lower' ? -1.5 : F.stage === 'pick' && d < 6 ? -2 : -5)) buttons |= BTN.CROUCH;
    if (d > close * 3 && v.y < ty - 4) mz = Math.min(mz, 0.4);   // (climb before running at it)
    // FIRE as an edge, every other half second: hook when over it, let go once it rests
    const ready = F.stage === 'pick' ? d < close && Math.abs(v.y - ty) < 2.5 && Math.hypot(v.vx, v.vy, v.vz) < SLING.window.speed * 0.8
      : F.stage === 'lower' ? L && L.onGround && !perched && g.tick >= (F.lift || 0) : false;
    if (ready && g.tick >= F.fire) { buttons |= BTN.FIRE; F.fire = g.tick + TICK_RATE / 2; if (F.stage === 'lower') F.let = true; }
    if (F.stage === 'lower' && F.let && v.load < 0) { F.stage = 'home'; if (L) L.claim = -1; }
    this.use(false);
    return this.push(buttons, mx, mz);
  }

  // Riding in a helicopter someone else flies: a gunner fights from its seat; anyone gets off once it has set down
  // near the objective or sat on the ground a while, or (by parachute, if aloft) when it's badly hit or its pilot has gone.
  thinkHeliRider(v, D) {
    const g = this.g, p = this.p, s = p.s;
    const low = v.y - g.map.heightAt(v.x, v.z) < 2.5 && Math.hypot(v.vx, v.vz) < 2;
    if (v.hp < D.hp * 0.15 || v.occ[0] < 0) return this.push(this.use(true), 0, 0);
    this.groundT = low ? (this.groundT || 0) + 1 / TICK_RATE : 0;
    const f = g.map.flags[this.goalFlag], near = f && Math.hypot(f.x - v.x, f.z - v.z) < 60;
    if (this.groundT > (near ? 1.5 : 10)) { this.groundT = 0; return this.push(this.use(true), 0, 0); }
    this.use(false);
    const t = this.targetVeh || this.target;
    if (!t || D.seats[s.seat].w < 0) return this.push(0, 0, 0);
    const turnRate = (1.5 + this.skill * 2) / TICK_RATE;
    const tx = this.targetVeh ? t.x : t.s.x, ty = this.targetVeh ? t.y + VDEF[t.type].cy : t.s.y + 1.1, tz = this.targetVeh ? t.z : t.s.z;
    const a = this.aimAt(tx, ty, tz, turnRate * 2, 0);
    let buttons = 0;
    if (a.err < 0.06 && g.tick > this.reactUntil && a.dist < BOT_REACH.gun && g.tick > this.pauseUntil) {
      buttons = BTN.FIRE;
      if (++this.burst > 20) { this.burst = 0; this.pauseUntil = g.tick + TICK_RATE; }
    }
    return this.push(buttons, 0, 0);
  }

  thinkVehicle() {
    const g = this.g, p = this.p, s = p.s, v = g.vehicles[s.veh];
    const D = VDEF[v.type];
    let buttons = 0, mx = 0, mz = 0;
    if (D.heli && s.seat !== 0) return this.thinkHeliRider(v, D);
    if (D.plane) return this.thinkBomber(v, D);
    if (v.type === VT.TRANSPORT && s.seat === 0 && this.ferry && this.ferry.heli === v.id && v.hp >= D.hp * 0.15) return this.thinkFerry(v, D);
    if (v.hp < D.hp * 0.12 || (!D.ground && !D.boat && !D.fixed && !D.rail)) return this.push(this.use(true), 0, 0); // bail out
    // hanging under a transport (shared/sling.js): nothing to drive; out if it's the enemy's and high enough for the
    // parachute, else sit tight (a gun still fights)
    const hung = v.slung >= 0;
    if (hung) {
      const c = g.vehicles[v.slung];
      if (c && c.team !== p.team && v.y - g.map.heightAt(v.x, v.z) > BOT_FERRY.bail) return this.push(this.use(true), 0, 0);
      if (D.seats[s.seat].w < 0) return this.push(this.use(false), 0, 0);
    }
    // aboard the armoured train without a gun (shared/train.js): riding it is taking it; off once it's held a while
    if (D.rail && D.seats[s.seat].w < 0) {
      const h = g.holds[v.line];
      this.heldT = h.owner === p.team && !g.holdContested(v.line) ? (this.heldT || 0) + 1 / TICK_RATE : 0;
      if (this.heldT > 8) { this.heldT = 0; this.nextGoalTick = 0; return this.push(this.use(true), 0, 0); }
      return this.push(this.use(false), 0, 0);
    }
    // a passenger (no gun of its own): out once it's near the objective, or the ride has stopped a while
    if (D.seats[s.seat].w < 0 && s.seat !== 0) {
      const f = g.map.flags[this.goalFlag], near = f && Math.hypot(f.x - v.x, f.z - v.z) < 40;
      this.stillT = Math.hypot(v.vx, v.vz) < 0.8 ? (this.stillT || 0) + 1 / TICK_RATE : 0;
      if (near || this.stillT > 6 || v.occ[0] < 0) { this.stillT = 0; return this.push(this.use(true), 0, 0); }
      return this.push(this.use(false), 0, 0);
    }
    // a boat with nobody at the helm, lying still (beached, or the driver jumped off): everyone else gets off too
    if (D.boat && s.seat !== 0 && v.occ[0] < 0 && Math.hypot(v.vx, v.vz) < 1.5) return this.push(this.use(true), 0, 0);
    this.use(false);
    const turnRate = (1.5 + this.skill * 2) / TICK_RATE;
    const W = VW[D.seats[s.seat].w], flak = W?.fuse > 0;
    if (flak) { const air = this.airTarget(v); if (air) { this.targetVeh = air; this.target = null; } }   // (a flak gun: aircraft first, by radar)
    const t = this.targetVeh || this.target;
    const hasGun = D.seats[s.seat].w >= 0;
    // aim (turret / mounted gun)
    if (t && hasGun) {
      let tx = this.targetVeh ? t.x : t.s.x, ty = this.targetVeh ? t.y + VDEF[t.type].cy : t.s.y + 1.1, tz = this.targetVeh ? t.z : t.s.z;
      const airborne = this.targetVeh && isAir(t.type) && !t.onGround;
      if (airborne && W?.speed) {   // leading an aircraft: where it'll be when the round gets there (the fuse does the rest)
        const [ex, ey, ez] = this.eye(), T = Math.hypot(tx - ex, ty - ey, tz - ez) / W.speed, k = BOT_STRIKE.lead + this.skill * BOT_STRIKE.leadSkill;
        tx += t.vx * T * k; ty += t.vy * T * k + 0.5 * Math.abs(W.gravity || 0) * T * T; tz += t.vz * T * k;
      }
      const turret = D.turret && s.seat === D.turret.seat;
      const ballistic = turret ? (v.type === VT.TANK ? 0.00022 : 0.00008) : 0;   // (the tank's shell drops most)
      // the TOW: its missile follows the gunner's aim, so a bot's steady aim would never miss - it opens up only
      // within 70-120 m (by skill) and its aim keeps wandering a little while the missile flies
      const tow = D.seats[s.seat].w === 5;
      if (tow) this.aimErr = Math.max(this.aimErr, 0.008 + (1 - this.skill) * 0.02);
      const a = this.aimAt(tx, ty, tz, turnRate * 2, ballistic);
      const maxR = tow ? 70 + this.skill * 50 : airborne && flak ? BOT_STRIKE.flak : BOT_REACH.gun;
      const aligned = turret ? Math.abs(wrapAngle(v.turret - a.wantYaw)) < (D.turret.arc ? 0.08 : 0.05) : a.err < 0.06;
      if (aligned && g.tick > this.reactUntil && a.dist < maxR && g.tick > this.pauseUntil) {
        buttons |= BTN.FIRE;
        if (++this.burst > 20) { this.burst = 0; this.pauseUntil = g.tick + TICK_RATE; }
      }
    } else if (s.seat === 0) {
      this.yaw += clamp(wrapAngle(v.yaw - this.yaw), -turnRate, turnRate);
      this.pitch += clamp(0.02 - this.pitch, -turnRate, turnRate);
    }
    if (s.seat !== 0 || hung) return this.push(buttons, 0, 0);
    if (D.fixed || D.rail) {   // an emplacement (or the train's guns): fight from it; leave it after a quiet while
      this.quietT = t ? 0 : (this.quietT || 0) + 1 / TICK_RATE;
      if (this.quietT > (D.bunker ? 120 : 25)) { this.quietT = 0; return this.push(this.use(true), 0, 0); }   // (a bunker gun waits out the gap between raids)
      return this.push(buttons, 0, 0);
    }
    if (D.boat) return this.steerBoat(v, buttons);
    // damaged, with an engineer of ours coming to fix it (or at work on it): hold still for them (the guns still fight)
    if (v.hp < D.hp && this.engineerComing(v)) return this.push(buttons | BTN.JUMP, 0, 0);
    // a foot-only flag (flag.foot): drive to where a vehicle road comes nearest it; there armour (a gun at the wheel:
    // tank, IFV, AA) holds and fights from the floor, anything else lets its crew out to walk up
    const goalF = g.map.flags[this.goalFlag], park = goalF?.foot && parkFor(g.map, goalF);
    if (park && Math.hypot(park[0] - v.x, park[1] - v.z) < 12) return this.push(hasGun ? buttons : this.use(true), 0, 0);
    // drive toward the objective, park on it
    const [gx, gz] = this.homeward(v.x, v.z, 6) ?? this.waypoint(v.x, v.z, true);
    const dx = gx - v.x, dz = gz - v.z, dist = Math.hypot(dx, dz);
    const diff = wrapAngle(Math.atan2(-dx, -dz) - v.yaw);
    if (g.tick < this.reverseUntil) { mz = -1; mx = this.strafe; }
    else if (dist > 3) {
      mx = -clamp(diff * 2.2, -1, 1);
      mz = Math.abs(diff) < 1.1 ? 1 : 0.3;
      if (t && D.turret && Math.hypot(this.goal[0] - v.x, this.goal[1] - v.z) < 60) mz *= 0.4;   // (a turret fighting near the goal: slow, to shoot)
    }
    if (g.tick > this.stuckCheck) {
      const moved = Math.hypot(v.x - this.lastPos[0], v.z - this.lastPos[1]);
      if (mz > 0 && moved < 1.5) { this.reverseUntil = g.tick + TICK_RATE * 1.6; this.strafe = Math.random() < 0.5 ? -1 : 1; }
      this.lastPos[0] = v.x; this.lastPos[1] = v.z;
      this.stuckCheck = g.tick + TICK_RATE * 1.5;
    }
    this.push(buttons, mx, mz);
  }

  // a flak gunner's air target: the nearest enemy aircraft in the air within BOT_STRIKE.flak that it can see (radar:
  // no field of view), else null
  airTarget(v) {
    const g = this.g, [ex, ey, ez] = this.eye();
    let best = null, bd = BOT_STRIKE.flak;
    for (const a of g.vehicles) {
      if (!a.alive || a.hidden || !isAir(a.type) || a.team === this.p.team || a.onGround || !a.occ.some((o) => o >= 0)) continue;
      const d = Math.hypot(a.x - ex, a.y - ey, a.z - ez);
      if (d < bd && g.map.visible(ex, ey, ez, a.x, a.y + VDEF[a.type].cy, a.z)) { bd = d; best = a; }
    }
    return best;
  }

  // a bomber: its pilot flies a bomb run at the base (BOT_STRIKE); its gunners fight what they can; nobody bails out
  // of it but its crew when it's going down
  thinkBomber(v, D) {
    const g = this.g, p = this.p, s = p.s, S = g.strike;
    if (v.hp < D.hp * 0.15 && v.y - g.map.heightAt(v.x, v.z) > 40) return this.push(this.use(true), 0, 0);   // (going down: out, under the canopy)
    this.use(false);
    if (s.seat !== 0) {   // a gunner (or the bombardier): its turret at whatever it can reach; the pilot drops the bombs
      if (s.seat >= 2) {
        const t = this.targetVeh || this.target;
        if (t) {
          const a = this.aimAt(this.targetVeh ? t.x : t.s.x, this.targetVeh ? t.y + 1 : t.s.y + 1.1, this.targetVeh ? t.z : t.s.z, (1.5 + this.skill * 2) / TICK_RATE);
          return this.push(a.err < 0.06 && a.dist < BOT_REACH.gun ? BTN.FIRE : 0, 0, 0);
        }
      }
      return this.push(0, 0, 0);
    }
    // the target: the standing part of the base worth most, kept until it's mostly down
    // what it may bomb: the base's targets, then the AA bunkers still standing (STRIKE.bunkerHp: a ruin's flak is silenced
    // for the round), each by what it's worth as it stands
    const aims = S ? [...S.targets, ...(g.map.base?.bunkers || []).map((b, k) => ({ x: b.cx, z: b.cz, bunker: k, value: BOT_STRIKE.bunker }))] : [];
    const standing = (t) => (t.bunker != null ? S.bunkers[t.bunker] : t.boxes.reduce((n, id) => n + (g.map.alive[id] ? 1 : 0), 0) / t.boxes.length);
    let run = this.run;
    if (!run || run.veh !== v.id || !S || !aims[run.t] || standing(aims[run.t]) < (aims[run.t].bunker != null ? 1e-3 : 0.3)) {
      if (!S) return this.push(0, 0, 0.5);
      let bt = 0, bv = -1;
      // (its value as it stands, by how much a stick breaks: a heavy block soaks bombs up; a bunker standing counts whole)
      const soft = (t) => { if (t.bunker != null) return 1; let hp = 0, n = 0; for (const id of t.boxes) if (g.map.alive[id]) { hp += g.map.boxes[id].maxHp || 160; n++; } return n ? 160 / (hp / n) : 0; };
      aims.forEach((t, i) => { const w = t.value * (t.bunker != null ? Math.ceil(standing(t)) : standing(t)) * soft(t) * (S.spots?.[i] > g.tick ? STRIKE.spot.pick : 1) * (0.7 + Math.random() * 0.6); if (w > bv) { bv = w; bt = i; } });   // (one spotted for the bombers: first)
      run = this.run = { veh: v.id, t: bt, mode: 'run', stick: 0 };
    }
    const f = bombFall(v, g.map), throwD = Math.hypot(f[0] - v.x, f[2] - v.z);
    const W = v.w[0], loaded = W.mag > 0 && W.reload <= 0;
    const aimer = v.occ[1] >= 0 ? g.players.get(v.occ[1]) : null, humanBomb = !!aimer && !aimer.bot;   // (a player at the bombsight drops them: the bot just flies the run)
    // with a player at the bombsight: fly at the target they look at (BOT_CREW), so they pick it and the run lines up on it
    if (humanBomb && g.tick % BOT_CREW.every === 0) {
      const a = aimer.s, cp = Math.cos(a.pitch), dx = -Math.sin(a.yaw) * cp, dy = Math.sin(a.pitch), dz = -Math.cos(a.yaw) * cp;
      const cur = aims[run.t], toRel = cur ? Math.hypot(cur.x - (f[0] - v.x) - v.x, cur.z - (f[2] - v.z) - v.z) : Infinity;
      if (dy < -0.05 && toRel > BOT_CREW.hold) {
        let bi = -1, bd = BOT_CREW.cone;
        aims.forEach((t, i) => {
          const tx = t.x - v.x, tz = t.z - v.z, ty = (t.y ?? g.map.heightAt(t.x, t.z)) - v.y, l = Math.hypot(tx, ty, tz) || 1;
          const ang = Math.acos(Math.min(1, (tx * dx + ty * dy + tz * dz) / l));
          if (ang < bd && standing(t) > (t.bunker != null ? 1e-3 : 0.05)) { bd = ang; bi = i; }
        });
        if (bi >= 0 && bi !== run.t) { run.t = bi; run.mode = 'run'; run.dropped = false; }
      }
    }
    const T = aims[run.t], dist = Math.hypot(T.x - v.x, T.z - v.z);
    // round again: out over the middle of the map (the attackers' side of the target, away from the edge behind the
    // base), to a point the bombs' throw plus BOT_STRIKE.out from it, then in
    const ox = -T.x, oz = -T.z, ol = Math.hypot(ox, oz) || 1, side = run.side ?? (run.side = Math.random() < 0.5 ? -0.5 : 0.5);
    const ux = (ox * Math.cos(side) - oz * Math.sin(side)) / ol, uz = (ox * Math.sin(side) + oz * Math.cos(side)) / ol;
    const out = BOT_STRIKE.out + (humanBomb ? BOT_CREW.crewOut : 0), Ex = T.x + ux * (throwD + out), Ez = T.z + uz * (throwD + out);
    if (run.mode === 'extend' && Math.hypot(Ex - v.x, Ez - v.z) < 70 && loaded) run.mode = 'run';
    if (run.mode === 'run' && dist < throwD - 40) { run.mode = 'extend'; run.side = -side; run.dropped = false; }   // (overshot: out and round again, the other side)
    // on the run: for the release point - the target less the bombs' throw - so the sight comes onto the target
    const Rx = T.x - (f[0] - v.x), Rz = T.z - (f[2] - v.z), toR = Math.hypot(Rx - v.x, Rz - v.z);
    const runYaw = toR > 40 ? Math.atan2(-(Rx - v.x), -(Rz - v.z)) : Math.atan2(-(T.x - v.x), -(T.z - v.z));
    let want = run.mode === 'run' && (loaded || humanBomb) ? runYaw : Math.atan2(-(Ex - v.x), -(Ez - v.z));   // (empty: out there, out of the flak, until the bay's full)
    this.yaw = want; this.pitch = 0;
    let buttons = 0;
    // the stick centred on the target: let go as the sight comes within half a stick's length short of it, on its line
    const sp0 = Math.hypot(v.vx, v.vz) || 1, ax = v.vx / sp0, az = v.vz / sp0, half = sp0 * VW[7].interval * W.mag / 2;
    const along = (T.x - f[0]) * ax + (T.z - f[2]) * az, across = Math.abs((T.x - f[0]) * az - (T.z - f[2]) * ax);
    if (run.mode === 'run' && loaded && !humanBomb && !run.dropped && across < BOT_STRIKE.on && along < half && along > -half) run.dropped = true, run.stick = g.tick + Math.round(TICK_RATE * VW[7].interval * (W.mag + 0.5));
    if (g.tick < run.stick && loaded) buttons |= BTN.FIRE;
    // height: BOT_STRIKE.alt over the ground, and over whatever rises ahead
    const fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw);
    let ground = 0;
    for (let k = 0; k <= 4; k++) ground = Math.max(ground, g.map.heightAt(v.x + fx * BOT_STRIKE.look * k / 4, v.z + fz * BOT_STRIKE.look * k / 4));
    const want_y = Math.min(PLANE.ceil - 10, ground + BOT_STRIKE.alt);
    if (v.y < want_y - 8) buttons |= BTN.JUMP; else if (v.y > want_y + 15) buttons |= BTN.CROUCH;
    const sp = Math.hypot(v.vx, v.vz), mz = sp < (PLANE.min + PLANE.max) / 2 - 2 ? 1 : sp > (PLANE.min + PLANE.max) / 2 + 2 ? -1 : 0;
    return this.push(buttons, 0, mz);
  }

  // at a boat's helm: for the water nearest the objective, picking the heading closest to it that has deep water for
  // 30 m ahead (round headlands and over no shallows); close in, or run aground near it, everyone gets off and goes on
  // foot. Stuck (or out too long): back off and try another way, then give up and land wherever it is.
  steerBoat(v, buttons) {
    const g = this.g, map = g.map, s = this.p.s;
    const goal = this.goal, at = goal && this.landingFor(goal);
    const since = this.landing ? g.tick - this.landing.since : 0;
    if (!at) return this.push(this.use(true), 0, 0);
    const back = this.homeward(v.x, v.z, 6), to = back || at;   // (drifted to the line: back in first)
    const dx = to[0] - v.x, dz = to[1] - v.z, dist = Math.hypot(dx, dz);
    // aground a while (backing off didn't free it), or there, or out too long: everyone off
    this.agroundT = v.onGround ? (this.agroundT || 0) + 1 / TICK_RATE : 0;   // (seconds aground)
    if (dist < 9 || (v.onGround && Math.hypot(goal[0] - v.x, goal[1] - v.z) < 80) || this.agroundT > 8 || since > TICK_RATE * 120) { this.agroundT = 0; return this.push(this.use(true), 0, 0); }
    // no nearer in 25 s (a bay it can't find its way out of): run for the nearest shore instead and land there
    const L = this.landing;
    if (L.best === undefined || dist < L.best - 10) { L.best = dist; L.bestTick = g.tick; }
    else if (g.tick - L.bestTick > TICK_RATE * 25) {
      let near = null;
      for (let r = 8; r <= 90 && !near; r += 6) for (let k = 0; k < 24 && !near; k++) {
        const x = v.x + Math.cos(k * 0.2618) * r, z = v.z + Math.sin(k * 0.2618) * r, h = map.heightAt(x, z);
        if (h > -1.6 && h < -0.9 && !this.homeward(x, z, 6)) near = [x, z];
      }
      if (near) { L.at = near; L.best = Math.hypot(near[0] - v.x, near[1] - v.z); L.bestTick = g.tick; }
    }
    const want = Math.atan2(-dx, -dz);
    let best = want, bs = -Infinity;
    for (const off of [0, -0.35, 0.35, -0.7, 0.7, -1.1, 1.1, -1.6, 1.6, -2.2, 2.2]) {
      const a = want + off, fx = -Math.sin(a), fz = -Math.cos(a);
      let clear = 0;
      for (const r of [6, 12, 20, 30]) { if (r > dist + 4) { clear++; continue; } const qx = v.x + fx * r, qz = v.z + fz * r; if (map.heightAt(qx, qz) > -1.0 || Math.abs(qx) > map.playBound - 4 || Math.abs(qz) > map.playBound - 4) break; clear++; }   // (shallows, or out of the combat area: blocked)
      const sc = clear * 10 - Math.abs(off) * 3;
      if (sc > bs) { bs = sc; best = a; }
    }
    let mx = 0, mz = 0;
    if (g.tick < this.reverseUntil) { mz = -1; mx = this.strafe; }
    else {
      const diff = wrapAngle(best - v.yaw);
      mx = -clamp(diff * 2, -1, 1);
      mz = Math.abs(diff) < 1.2 ? (dist < 45 ? 0.55 : 1) : 0.4;
      if (bs < 20) mz = Math.min(mz, 0.4);   // shallows close ahead every way: feel along slowly
    }
    if (g.tick > this.stuckCheck) {
      const moved = Math.hypot(v.x - this.lastPos[0], v.z - this.lastPos[1]);
      if (mz > 0 && moved < 2) { this.reverseUntil = g.tick + TICK_RATE * 2.5; this.strafe = Math.random() < 0.5 ? -1 : 1; }
      this.lastPos[0] = v.x; this.lastPos[1] = v.z;
      this.stuckCheck = g.tick + TICK_RATE * 1.5;
    }
    this.yaw += clamp(wrapAngle(v.yaw - this.yaw), -0.1, 0.1);
    return this.push(buttons | (mz > 0.9 && dist > 60 ? BTN.SPRINT : 0), mx, mz);
  }
}
