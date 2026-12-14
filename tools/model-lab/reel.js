// The model lab's reel: fixed scenes of soldiers in motion, recorded and measured, to judge animation by.
//
//   http://localhost:8094/?reel=all          every scene            (?reel=jog-past,deaths: those)
//   http://localhost:8094/lab/reel           what was recorded, beside the kept baseline
//   node tools/model-lab/reel-store.js       the numbers, with what changed against the baseline (--keep: keep it)
//
// Each scene is a script: where each soldier is and what it's doing at a time t, and where the camera stands. The
// game draws it through BF.debugSoldiers with its own animation (characters.js animate: the blend of gaits, stances,
// IK and deaths a player sees), at a fixed step of game time (BF.fixedDt) with Math.random seeded, so a scene is the
// same frames on any machine, in view or not, and two builds can be compared frame for frame. Every frame goes to the
// lab's server as a JPEG (reel-store.js makes a video and a contact sheet of each scene with ffmpeg), and every frame
// the posed skeletons (BF.rigs, in world space) are measured: how far a planted foot slides, how fast and how far the
// joints turn, whether anything is under the ground. docs/polish-plan.md, Stage 0.
const { PI, sin, cos, atan, atan2, asin, acos, hypot, max, min, abs, round, sqrt } = Math;
export const FPS = 30, DT = 1 / FPS;
const CLASSES = ['rifleman', 'medic', 'engineer'];
const JOG = 5.0, SPRINT = 7.4, AIMED = 3.0, CROUCH = 2.6, SWIM_PACE = 5.0 * 0.42, WALK_PACE = 1.6;   // (constants.js PLAYER: walk, sprint, adsSpeed, crouchSpeed)
const clamp01 = (x) => max(0, min(1, x)), ease = (x) => { x = clamp01(x); return x * x * (3 - 2 * x); };
const facing = (dx, dz) => atan2(-dx, -dz);   // the yaw that looks along (dx, dz): the game looks along (-sin yaw, -cos yaw)

// ---- scenes. An actor's at(t) gives { x, z } on the stage (metres from its middle) and its state; its velocity is
// taken from its positions, so what the animation is told always matches how it travels
const along = (x0, x1, speed, extra = {}) => ({ at: (t) => ({ x: x0 + (x1 > x0 ? 1 : -1) * speed * t, z: 0, yaw: facing(x1 - x0, 0), ...extra }) });
const still = (x, z, yaw, fn) => ({ at: (t) => ({ x, z, yaw, ...(fn ? fn(t) : null) }) });
const dying = (t, t0, variant) => (t < t0 ? { ads: true } : { dead: min(1, (t - t0) / 0.15), fallVar: variant });
// cam: from / at in metres from the stage's middle, heights over the ground there; fov in radians (1.36: a player's
// 78 degrees). follow: the camera travels with the first actor, so the soldier stays in the middle and the ground
// passes under - a planted foot that slides shows against it
const SIDE = { from: [0, 1.3, 6.5], at: [0, 0.95, 0], fov: 0.62, follow: true };
export const SCENES = [
  { id: 'walk-past', title: 'Walk, from the side', secs: 4.0, cam: SIDE, actors: [along(-3.3, 3.3, WALK_PACE)] },
  { id: 'jog-past', title: 'Jog, from the side', secs: 3.6, cam: SIDE, actors: [along(-9, 9, JOG)] },
  { id: 'sprint-past', title: 'Sprint, from the side', secs: 3.0, cam: SIDE, actors: [along(-11, 11, SPRINT, { sprint: true })] },
  { id: 'aimed-past', title: 'Aimed walk, from the side', secs: 4.0, cam: SIDE, actors: [along(-6, 6, AIMED, { ads: true })] },
  { id: 'crouch-past', title: 'Crouched advance, from the side', secs: 4.0, cam: { ...SIDE, from: [0, 1.0, 6], at: [0, 0.7, 0] }, actors: [along(-5.2, 5.2, CROUCH, { crouch: true })] },
  { id: 'jog-toward', title: 'Jog, from the front', secs: 3.6, cam: { from: [0.9, 1.4, 7], at: [0, 0.95, 0], fov: 0.62, follow: true },
    actors: [{ at: (t) => ({ x: 0, z: -9 + JOG * t, yaw: facing(0, 1) }) }] },
  // swimming (main.js A.swim, forced: p.swim), held up `lift` m so the land doesn't cut the legs: one treading water
  // and turning to look about, one swimming past at the sim's pace (PLAYER.walk x SWIM.speed)
  { id: 'swim', title: 'Treading water and swimming', secs: 4.0, cam: { from: [0, 2.8, 7.5], at: [0, 2.2, 0], fov: 0.8 },
    actors: [{ cls: 0, ...still(-1.6, -1, facing(0.4, 1), (t) => ({ swim: true, lift: 1.3, yaw: facing(0.4, 1) + 1.2 * ease((t - 1.6) / 0.5) })) },
      { cls: 1, at: (t) => ({ x: -4.2 + SWIM_PACE * t, z: 1.2, yaw: facing(1, 0), swim: true, lift: 1.3 }) }] },
  // the parachute (main.js A.chute, A.freefall): one hanging under the canopy, turning (a toggle pulled) and sinking
  // to a flare at the end; one falling free beside him
  { id: 'chute', title: 'Under the canopy, and falling free', secs: 4.0, cam: { from: [0, 6.5, 9.5], at: [0, 7.6, 0], fov: 0.95 },
    actors: [{ cls: 0, at: (t) => ({ x: -1.6, z: 0, yaw: facing(0.3, 1) + 0.9 * ease((t - 1.0) / 0.6) - 0.9 * ease((t - 2.2) / 0.5), chuteYaw: facing(0.3, 1), chute: 1, vy: -5, lift: max(0.6, 9.5 - 2.2 * t) }) },
      { cls: 2, at: (t) => ({ x: 2.2, z: -1, yaw: facing(-0.6, 1), vy: -22, lift: 9.5 }) }] },
  // the push a kill gives the physical fall (main.js KILL_PUSH, p.killPush): four shot from in front, pushed straight
  // back away from the camera - a pistol, a rifle, the marksman rifle, a shotgun up close
  { id: 'deaths-weapons', title: 'Shot by a pistol, a rifle, the marksman rifle and a shotgun', secs: 3.4, cam: { from: [0, 3.6, 9], at: [0, 0.3, -1.5], fov: 0.85 },
    actors: [0.4, 1.0, 2.2, 2.6].map((v, i) => ({ cls: i % 3, team: i === 3 ? 1 : 0, ...still((i - 1.5) * 2.4, 0, facing(0, 1), (t) => ({ ...dying(t, 0.5, 0), ...(t >= 0.5 ? { killPush: { x: 0, z: -1, v } } : null) })) })) },
  // the actions as clips of their own (characters.js animate: the stab, place and repair clips): a knife stab every
  // second, a mine set down every 2 s, an engineer at work (p.repairing, the wrench's strokes at p.toolK)
  { id: 'actions', title: 'Stabbing, setting a mine down, repairing', secs: 4.0, cam: { from: [0, 1.6, 7.5], at: [0, 0.7, 0], fov: 0.85 },
    actors: [
      { cls: 0, ...still(-2.4, 0, facing(1, 0.5), (t) => { const u = (t % 1) / 0.4; return { weapon: 2, ...(u < 1 ? { actK: 2, actU: u } : null) }; }) },
      { cls: 2, ...still(0, 0, facing(0.4, 1), (t) => { const u = (t % 2) / 0.9; return u < 1 ? { actK: 3, actU: u } : {}; }) },
      { cls: 2, team: 1, ...still(2.4, 0, facing(-1, 0.4), (t) => ({ repairing: 1, toolK: (t * 1.4) % 1 })) }] },
  // wounded inside the revive window (main.js woundedLayer: p.wounded, the time since he fell): three shot down, the
  // middle one revived at 6 s and getting up (p.revived)
  { id: 'wounded', title: 'Wounded in the revive window, one revived', secs: 8.0, cam: { from: [0, 1.6, 7.5], at: [0, 0.3, 0], fov: 0.85 },
    actors: [0, 1, 2].map((i) => ({ cls: i, at: (t) => { const t0 = 0.4 + i * 0.15;
      if (i === 1 && t > 6) return { x: (i - 1) * 2.4, z: 0, yaw: facing(0.2, 1), revived: true, revivedAt: 'reel' };
      return { x: (i - 1) * 2.4, z: 0, yaw: facing(0.2, 1), ...dying(t, t0, i), ...(t >= t0 ? { wounded: t - t0 } : null) }; } })).concat(
      // the medic who revives him, walking up and down on a knee at him (soldierAct's 7: actK 3 over REVIVE_SECS)
      [{ cls: 1, team: 0, at: (t) => { const x = 1.1, z0 = -3.2, z1 = -0.9, w = ease((t - 4.2) / 1.6); const k = t > 5.9 && t < 7.5 ? (t - 5.9) / 1.6 : 0;
        return { x, z: z0 + (z1 - z0) * w, yaw: t < 5.9 ? facing(0, 1) : facing(-1, 0.4), ...(k > 0 ? { actK: 3, actU: k } : null) }; } }]) },
  { id: 'jog-by', title: 'Jog past a standing camera at 10 m, as a player sees it', secs: 3.6, cam: { from: [0, 1.62, 10], at: [0, 1.0, 0], fov: 1.36 }, actors: [along(-9, 9, JOG)] },
  { id: 'start-stop', title: 'Start, jog, stop', secs: 4.2, cam: { from: [0, 1.4, 11], at: [0, 0.95, 0], fov: 0.75 },
    // standing 0.6 s, up to pace over 0.35 s, a jog, down to a stop over 0.3 s by 2.9 s, standing on
    actors: [{ at: (t) => { const v = (u) => JOG * (ease((u - 0.6) / 0.35) - ease((u - 2.6) / 0.3)); let x = -5.5; for (let u = 0; u < t; u += DT / 4) x += v(u) * DT / 4; return { x, z: 0, yaw: facing(1, 0) }; } }] },
  { id: 'strafe-ring', title: 'Aimed, travelling every way in turn', secs: 6.0, cam: { from: [0, 1.5, 9], at: [0, 0.95, -1], fov: 0.8 },
    // facing the camera throughout while the way of travel goes once round: a circle of v / w = 2.9 m
    actors: [{ at: (t) => { const w = 2 * PI / 6, r = AIMED / w; return { x: r * cos(w * t), z: r * sin(w * t) - 1, yaw: facing(0, 1), ads: true }; } }] },
  { id: 'stances', title: 'Stand, crouch, prone and back up', secs: 5.6, cam: { from: [3.0, 1.2, 4.4], at: [0, 0.6, 0], fov: 0.62 },
    actors: [still(0, 0, facing(0.5, 1), (t) => ({ crouch: (t >= 0.8 && t < 2.0) || (t >= 3.8 && t < 4.6), prone: t >= 2.0 && t < 3.8 }))] },
  { id: 'turn-spot', title: 'Turning on the spot', secs: 5.0, cam: { from: [0, 1.4, 5.5], at: [0, 0.95, 0], fov: 0.62 },
    actors: [{ at: (t) => ({ x: 0, z: 0, yaw: facing(0, 1) + (PI / 2) * ease((t - 0.6) / 0.25) - PI * ease((t - 2.0) / 0.4) + (PI / 4) * ease((t - 3.4) / 0.2) }) }] },
  { id: 'deaths-standing', title: 'Shot from the front, behind, right and left', secs: 3.4, cam: { from: [0, 1.5, 9.5], at: [0, 0.7, 0], fov: 0.8 },
    actors: [0, 1, 2, 3].map((i) => ({ cls: i % 3, team: i === 3 ? 1 : 0, ...still((i - 1.5) * 2.6, 0, facing(0.25, 1), (t) => dying(t, 0.5 + i * 0.12, i)) })) },
  // killed sprinting (main.js deathFall: he falls the way he ran, clip 1; he stops where he died, as the server holds
  // him) and shot in the head standing (he drops where he stands: death_drop, clip 7)
  { id: 'deaths-momentum', title: 'Killed sprinting, and a headshot standing', secs: 3.2, cam: { from: [0, 1.4, 10], at: [0.5, 0.6, 0], fov: 0.8 },
    actors: [{ cls: 0, at: (t) => { const t0 = 0.9, u = min(t, t0); return { x: -5.5 + SPRINT * u, z: -1, yaw: facing(1, 0), ...(t < t0 ? { sprint: true } : dying(t, t0, 1)) }; } },
      { cls: 1, ...still(3.2, 1, facing(-0.4, 1), (t) => dying(t, 1.1, 7)) }] },
  // on a slope (stage 'slope': +x runs downhill): facing down it, up it and across it; seen from the side
  { id: 'deaths-slope', title: 'Shot on a slope: facing down, up and across', secs: 3.4, stage: 'slope', cam: { from: [0, 1.4, 9], at: [0, 0.4, 0], fov: 0.8 },
    actors: [[facing(1, 0), 0], [facing(-1, 0), 1], [facing(0, 1), 2]].map(([yaw, v], i) => ({ cls: i, ...still((i - 1) * 2.8, 0, yaw, (t) => dying(t, 0.5 + i * 0.12, v)) })) },
  { id: 'deaths-other', title: 'A blast, shot crouched, shot prone', secs: 3.6, cam: { from: [0, 1.4, 8.5], at: [0, 0.5, 0], fov: 0.8 },
    actors: [[4, {}], [5, { crouch: true }], [6, { prone: true }]].map(([v, state], i) => ({ cls: i, ...still((i - 1) * 3, 0, facing(0.25, 1), (t) => (t < 0.6 + i * 0.15 ? state : { ...state, ...dying(t, 0.6 + i * 0.15, v) })) })) },
  { id: 'squad-30m', title: 'Four moving together, at 30 m as a player sees them', secs: 4.0, cam: { from: [0, 1.62, 30], at: [0, 1.0, 0], fov: 1.36 },
    actors: [0, 1, 2, 3].map((i) => ({ cls: i % 3, team: i === 3 ? 1 : 0, at: (t) => ({ x: -6 + JOG * t - i * 2.4, z: (i % 2) * 1.6 - 0.8, yaw: facing(1, 0) }) })) },
];

// ---- measuring a posed skeleton (rig.world: every bone's matrix in the world)
const P = (rig, name) => { const i = rig.index[name]; if (i === undefined) return null; const m = rig.world[i]; return [m[12], m[13], m[14]]; };
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], len = (a) => sqrt(dot(a, a));
const unit = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const between = (a, b) => acos(max(-1, min(1, dot(unit(a), unit(b))))) * 180 / PI;
const LIMBS = [['thigh_l', 'calf_l'], ['thigh_r', 'calf_r'], ['calf_l', 'foot_l'], ['calf_r', 'foot_r'], ['upperarm_l', 'lowerarm_l'], ['upperarm_r', 'lowerarm_r'], ['lowerarm_l', 'hand_l'], ['lowerarm_r', 'hand_r'], ['neck_01', 'head']];
// The limits a finding is raised over (docs/polish-plan.md's rules; a human's fastest joints turn ~1000-1200 deg/s in
// a sprint or a throw, so a limb past that for a frame is a pop). Deaths are exempt from the speed limits while a
// body falls: a limp limb hitting the ground does stop in a frame
export const LIMITS = { slide: 12, knee: 135, hipExt: 20, twist: 40, turn: 1200, under: 0.04, rest: 0.18 };   // (twist: between the hip joints' line and the shoulder joints', which the shoulder girdle adds a few degrees to - the spine's own limit is ~35)
function sample(rig, ground) {
  const o = {};
  for (const n of ['pelvis', 'spine_03', 'head', 'neck_01', 'thigh_l', 'thigh_r', 'calf_l', 'calf_r', 'foot_l', 'foot_r', 'ball_l', 'ball_r', 'upperarm_l', 'upperarm_r', 'lowerarm_l', 'lowerarm_r', 'hand_l', 'hand_r']) o[n] = P(rig, n);
  if (!o.pelvis || !o.foot_l) return null;
  o.gnd = {}; for (const n of ['foot_l', 'foot_r', 'ball_l', 'ball_r', 'hand_l', 'hand_r', 'pelvis', 'head']) if (o[n]) o.gnd[n] = o[n][1] - ground(o[n][0], o[n][2]);   // (bone origins: a joint's middle, a few cm over the sole)
  return o;
}
export class Meter {
  constructor(name) { this.name = name; this.rows = []; }
  add(s, t, fallen) { if (s) this.rows.push({ s, t, fallen }); }
  result() {
    const R = this.rows, peak = { knee: 0, hipExt: 0, twist: 0, turn: 0, turnAt: '', under: 0, underAt: '', accel: 0 }, r1 = (x) => round(x * 10) / 10;
    // A foot is down while its ball stands within 3 cm of the lowest it stood in the scene (the ball: the ankle goes
    // on moving while the foot rolls over it). Its slide is how fast the ball then moves over the ground, between two
    // frames both down; its stance, the share of the upright frames it is down for
    const low = { l: Infinity, r: Infinity };
    for (const { s } of R) for (const k of ['l', 'r']) low[k] = min(low[k], s.gnd['ball_' + k] ?? Infinity);
    for (const k of ['l', 'r']) low[k] = max(low[k], 0);   // (a foot that went under the ground at some point - a finding of its own - doesn't set where the ground is)
    const slide = [], down = { l: 0, r: 0 }; let uprights = 0;
    const runs = { l: [], r: [] }, planted = [];   // each contact's steps, a foot at a time: its middle one is the planted foot's own slide (the first and last straddle the landing and the lift-off)
    const close = (k) => { const r = runs[k]; if (r.length >= 2) { r.sort((x, y) => x - y); planted.push(r[Math.floor((r.length - 1) / 2)]); } runs[k] = []; };
    R.forEach(({ s, t, fallen }, i) => {
      const up = unit(sub(s.spine_03, s.pelvis)), right = unit(sub(s.thigh_r, s.thigh_l)), fwd = cross(up, right), upright = s.gnd.pelvis > 0.45 && up[1] > 0.7, p = i ? R[i - 1].s : null, pp = i > 1 ? R[i - 2].s : null;
      if (upright) uprights++;
      for (const k of ['l', 'r']) {
        const th = sub(s['calf_' + k], s['thigh_' + k]), sh = sub(s['foot_' + k], s['calf_' + k]);
        peak.knee = max(peak.knee, between(th, sh));   // (0 straight .. the knee's flexion)
        if (upright) peak.hipExt = max(peak.hipExt, atan2(-dot(unit(th), fwd), -dot(unit(th), up)) * 180 / PI);   // the thigh behind the trunk's line
        const b = 'ball_' + k, on = upright && s.gnd[b] < low[k] + 0.03;
        if (on) down[k]++;
        if (on && p && p.gnd[b] < low[k] + 0.03) { const v = hypot(s[b][0] - p[b][0], s[b][2] - p[b][2]) * FPS * 100; slide.push(v); runs[k].push(v); } else if (!on) close(k);
      }
      if (upright) { const sh = sub(s.upperarm_r, s.upperarm_l); peak.twist = max(peak.twist, abs(atan2(dot(sh, fwd), dot(sh, right)) * 180 / PI)); }
      for (const [n, g] of Object.entries(s.gnd)) if (-g > peak.under) { peak.under = -g; peak.underAt = `${n} at ${t.toFixed(2)} s`; }
      if (p && !fallen) for (const [a, b] of LIMBS) {
        if (!s[a] || !s[b] || !p[a] || !p[b]) continue;
        const w = between(sub(s[b], s[a]), sub(p[b], p[a])) * FPS;
        if (w > peak.turn) { peak.turn = w; peak.turnAt = `${a} at ${t.toFixed(2)} s`; }
      }
      if (pp && !fallen) peak.accel = max(peak.accel, len([0, 1, 2].map((k) => s.pelvis[k] - 2 * p.pelvis[k] + pp.pelvis[k])) * FPS * FPS);
    });
    close('l'); close('r');
    // how alive the body is, beside whether its feet hold: while upright, how far the hips rise and fall (bob, cm) and
    // swing from side to side of their way (side, cm), how far the shoulders turn against the hips either way of
    // their middle (counter, degrees), how far the trunk nods (nod, degrees) and the head rises and falls (head, cm)
    const U = R.filter(({ s, fallen }) => !fallen && s.gnd.pelvis > 0.45 && unit(sub(s.spine_03, s.pelvis))[1] > 0.7), rng = (v) => (v.length ? Math.max(...v) - Math.min(...v) : 0);
    const a0 = U[0]?.s.pelvis, a1 = U[U.length - 1]?.s.pelvis, wayL = a0 ? hypot(a1[0] - a0[0], a1[2] - a0[2]) : 0, way = wayL > 0.5 ? [(a1[0] - a0[0]) / wayL, (a1[2] - a0[2]) / wayL] : null;
    const alive = { bob: r1(rng(U.map(({ s }) => s.gnd.pelvis)) * 100), head: r1(rng(U.map(({ s }) => s.head[1] - (s.pelvis[1] - s.gnd.pelvis))) * 100),
      side: way ? r1(rng(U.map(({ s }) => (s.pelvis[0] - a0[0]) * -way[1] + (s.pelvis[2] - a0[2]) * way[0])) * 100) : null,
      counter: r1(rng(U.map(({ s }) => { const up = unit(sub(s.spine_03, s.pelvis)), right = unit(sub(s.thigh_r, s.thigh_l)), fwd = cross(up, right), sh = sub(s.upperarm_r, s.upperarm_l); return atan2(dot(sh, fwd), dot(sh, right)) * 180 / PI; })) / 2),
      nod: r1(rng(U.map(({ s }) => { const up = unit(sub(s.spine_03, s.pelvis)); return acos(max(-1, min(1, up[1]))) * 180 / PI; }))) };
    slide.sort((a, b) => a - b);
    const q = (k) => (slide.length ? slide[min(slide.length - 1, Math.floor(slide.length * k))] : 0);
    const m = { rig: this.name, frames: R.length, ...alive, plant: r1(planted.reduce((a, b) => a + b, 0) / (planted.length || 1)), plantMax: r1(planted.length ? Math.max(...planted) : 0), slideMean: r1(slide.reduce((a, b) => a + b, 0) / (slide.length || 1)), slideP95: r1(q(0.95)), stance: uprights ? round((down.l + down.r) / (2 * uprights) * 100) : 0,
      kneeMax: r1(peak.knee), hipExtMax: r1(peak.hipExt), twistMax: r1(peak.twist), turnMax: round(peak.turn), turnAt: peak.turnAt, underMax: round(peak.under * 1000) / 10, underAt: peak.underAt, pelvisAccelMax: r1(peak.accel) };
    // a fallen body at rest: the lowest of its pelvis, head, hands and feet over the ground in its last 0.3 s (a body
    // lying on the ground holds those bones ~5-12 cm up; one floating over a slope's low side, more)
    const F = R.filter((r) => r.fallen), tEnd = F.length ? F[F.length - 1].t : 0;
    const rest = F.filter((r) => r.t > tEnd - 0.3).map(({ s }) => Math.min(...Object.values(s.gnd)));
    m.restMax = rest.length ? r1(Math.max(...rest) * 100) : null;
    // (and how far apart its parts' heights over the ground are: lying flat they're within a few cm; one end held up
    // off a slope, or sunk into it, spreads them)
    const spans = F.filter((r) => r.t > tEnd - 0.3).map(({ s }) => { const v = ['pelvis', 'head', 'foot_l', 'foot_r'].map((n) => s.gnd[n]).filter((g) => g != null); return v.length ? Math.max(...v) - Math.min(...v) : 0; });
    m.restSpan = spans.length ? r1(Math.max(...spans) * 100) : null;
    const flags = [];
    if (m.restMax != null && m.restMax > LIMITS.rest * 100) flags.push(`a fallen body rests ${m.restMax} cm over the ground at its lowest (lying on it: ~5-12)`);
    if (m.plant > LIMITS.slide) flags.push(`a planted foot slides ${m.plant} cm/s through the middle of its contact (the worst contact ${m.plantMax}; over every frame down, landing and lift-off too, ${m.slideMean})`);
    if (m.kneeMax > LIMITS.knee) flags.push(`a knee bends ${m.kneeMax} degrees (a human's: ~${LIMITS.knee})`);
    if (m.hipExtMax > LIMITS.hipExt) flags.push(`a thigh reaches ${m.hipExtMax} degrees behind the trunk (a human's: ~${LIMITS.hipExt})`);
    if (m.twistMax > LIMITS.twist) flags.push(`the shoulders turn ${m.twistMax} degrees against the hips (the limit here: ${LIMITS.twist})`);
    if (m.turnMax > LIMITS.turn) flags.push(`${m.turnAt}: turning ${m.turnMax} degrees/s (a pop: a human's fastest ~${LIMITS.turn})`);
    if (m.underMax > LIMITS.under * 100) flags.push(`${m.underAt}: ${m.underMax} cm under the ground`);
    // (the first soldier's feet frame by frame, to read a gait's timing from: each ball's height over the ground, cm)
    // (and how far each ball stands ahead of the hips along the way they travel: a planted foot falls behind at the pace)
    const go = R.length > 1 ? unit([R[R.length - 1].s.pelvis[0] - R[0].s.pelvis[0], 0, R[R.length - 1].s.pelvis[2] - R[0].s.pelvis[2]]) : [1, 0, 0];
    const trace = { ballL: R.map(({ s }) => round((s.gnd.ball_l ?? 0) * 100)), ballR: R.map(({ s }) => round((s.gnd.ball_r ?? 0) * 100)),
      aheadL: R.map(({ s }) => (s.ball_l ? round(dot(sub(s.ball_l, s.pelvis), go) * 100) : 0)), aheadR: R.map(({ s }) => (s.ball_r ? round(dot(sub(s.ball_r, s.pelvis), go) * 100) : 0)) };
    return { ...m, flags, trace };
  }
}

// Level open ground for the scenes: the 30 x 20 m of the map whose heights differ least, dry, with no tree, bush, prop
// or building on it and away from the depots' vehicles (the lab's own stage is only 14 m of it)
function flatSpot(map) {
  const near = (list, x, z, r) => (list || []).some((t) => abs(t.x - x) < r && abs(t.z - z) < r);
  const built = (x, z, y) => { const h = map.raycast(x, y + 40, z, 0, -1, 0, 60, true); return h && h.kind === 'box'; };
  const lim = (map.playBound || 180) - 30;
  for (const k of [1, 0.7, 0.45]) {   // (a crowded map: the same search with less room round it)
    let best = null;
    for (let x = -lim; x <= lim; x += 8) for (let z = -lim; z <= lim; z += 8) {
      const y = map.heightAt(x, z);
      if (y < 1.5 || near(map.trees, x, z, 20 * k) || near(map.bushes, x, z, 17 * k) || near(map.props, x, z, 18 * k) || near(map.vehicleSpawns, x, z, 45 * k)) continue;
      let lo = Infinity, hi = -Infinity, clear = true;
      for (let dx = -15 * k; dx <= 15 * k && clear; dx += 3) for (let dz = -8 * k; dz <= 12 * k; dz += 4) { const h = map.heightAt(x + dx, z + dz); lo = min(lo, h); hi = max(hi, h); if (h < 1.2 || built(x + dx, z + dz, h)) { clear = false; break; } }
      if (clear && (!best || hi - lo < best.spread)) best = { x, y, z, spread: round((hi - lo) * 100) / 100 };
    }
    if (best) return best;
  }
  return null;
}

// a stage on a slope (a scene's stage: 'slope'): open ground falling 12-24 degrees, evenly over 6 m round it; rot turns
// the scene's own frame so its +x runs downhill
function slopeSpot(map) {
  const near = (list, x, z, r) => (list || []).some((t) => abs(t.x - x) < r && abs(t.z - z) < r);
  const lim = (map.playBound || 180) - 30;
  let best = null;
  for (let x = -lim; x <= lim; x += 6) for (let z = -lim; z <= lim; z += 6) {
    const y = map.heightAt(x, z);
    if (y < 1.5 || near(map.trees, x, z, 9) || near(map.bushes, x, z, 7) || near(map.props, x, z, 9) || near(map.vehicleSpawns, x, z, 25)) continue;
    const gx = (map.heightAt(x + 3, z) - map.heightAt(x - 3, z)) / 6, gz = (map.heightAt(x, z + 3) - map.heightAt(x, z - 3)) / 6, g = hypot(gx, gz);
    if (g < 0.21 || g > 0.45) continue;
    let dev = 0;   // (how far the ground leaves that plane over 6 m round: an even slope, not a bank or a gully)
    for (let dx = -6; dx <= 6; dx += 3) for (let dz = -6; dz <= 6; dz += 3) { const h = map.heightAt(x + dx, z + dz); if (h < 1.2) dev = 9; dev = max(dev, abs(h - (y + gx * dx + gz * dz))); }
    const score = dev + abs(g - 0.32);
    if (!best || score < best.score) best = { x, y, z, rot: atan2(-gz, -gx), score, deg: round(atan(g) * 180 / PI) };
  }
  return best;
}
// a point of a scene's own frame (x, z from the stage's middle) in the world
const toWorld = (st, x, z) => { const c = cos(st.rot || 0), s = sin(st.rot || 0); return [st.x + x * c - z * s, st.z + x * s + z * c]; };

// ---- running. ctx (lab.js): { S, R, BF, useMap() -> the stage's middle on open ground, done() }
let seed = 1;
const seeded = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
export async function runReel(which, ctx) {
  const { S, R, BF } = ctx, list = which === 'all' ? SCENES : which.split(',').map((id) => SCENES.find((s) => s.id === id)).filter(Boolean);
  const note = Object.assign(document.createElement('div'), { style: 'position:fixed;left:12px;top:12px;z-index:99;font:12px ui-monospace,monospace;color:#e8e4d4;background:#0009;padding:6px 10px' });
  document.body.append(note); document.body.classList.add('ml-bare');
  const own = ctx.useMap(), flat = flatSpot(BF.map) || own; let slope = null, stage = flat;
  const ground = (x, z) => BF.map.heightAt(x, z), random = Math.random, run = new Date().toISOString().replace(/[:.]/g, '-');
  const post = (path, body, type) => fetch(`/lab/api/${path}`, { method: 'POST', headers: type ? { 'Content-Type': type } : {}, body }).then((r) => r.json());
  const results = [];
  window.reelDone = false;
  if (new URLSearchParams(location.search).get('life') === '0') BF.life = false;
  if (new URLSearchParams(location.search).get('settle') === '0') BF.settle = false;
  if (new URLSearchParams(location.search).get('ragdoll') === '0') BF.ragdoll = false;   // (&ragdoll=0: the clips' falls, settled)   // (&settle=0: bodies left as their clips lay them, to compare)   // (&life=0: without the layer of life, to compare)
  for (const sc of list) {
    stage = sc.stage === 'slope' ? (slope ||= slopeSpot(BF.map) || flat) : flat;
    const frames = round(sc.secs * FPS), sends = [], meters = new Map();
    const camAt = (t) => {
      const c = sc.cam, o = c.follow ? sc.actors[0].at(t) : { x: 0, z: 0 }, [fx, fz] = toWorld(stage, o.x + c.from[0], o.z + c.from[2]), [ax, az] = toWorld(stage, o.x + c.at[0], o.z + c.at[2]);
      const pos = [fx, ground(fx, fz) + c.from[1], fz], d = sub([ax, ground(ax, az) + c.at[1], az], pos), L = len(d);
      return { pos, yaw: atan2(-d[0], -d[2]), pitch: asin(d[1] / L) };
    };
    const setCam = (t) => { const c = camAt(t); Object.assign(S.reel.cam, c); BF.camOverride = c; };
    const actorsAt = (t) => sc.actors.map((a, i) => {
      const s = a.at(t), b = a.at(t - DT), n = a.at(t + DT), [x, z] = toWorld(stage, s.x, s.z), r = stage.rot || 0;
      const lvx = (n.x - b.x) / (2 * DT), lvz = (n.z - b.z) / (2 * DT), vx = lvx * cos(r) - lvz * sin(r), vz = lvx * sin(r) + lvz * cos(r);
      return { team: a.team ?? 0, cls: a.cls ?? 0, alive: s.dead ? 0 : 1, dead: 0, reload: 0, weapon: 0, prim: 0, pitch: 0, crouch: false, prone: false, ads: false, sprint: false, vy: 0, walk: 0,
        ...s, yaw: (s.yaw ?? 0) - r, x, z, y: ground(x, z) + (s.lift || 0), vx, vz, speed: hypot(vx, vz), key: `reel:${run}:${sc.id}:${i}` };
    });
    seed = 0x9e3779b9; Math.random = seeded;
    S.reel = { cam: {}, fov: sc.cam.fov, drawn: null };
    setCam(0);
    BF.debugVehicles = []; BF.debugMeshes = []; BF.debugSoldiers = actorsAt(0);
    BF.fixedDt = DT;
    let f = -8;   // (a few frames first for the poses to settle from their rest and the camera's cut to pass; not recorded)
    await new Promise((done) => {
      S.reel.drawn = () => {
        if (f >= 0 && f < frames) {
          // the frame just drawn: copied in this task (no preserveDrawingBuffer), sent as a JPEG; and its skeletons measured
          const src = R.canvas, w = R.w || src.width, h = R.h || src.height, ow = 1280, oh = round(ow * h / w / 2) * 2, c = Object.assign(document.createElement('canvas'), { width: ow, height: oh });
          c.getContext('2d').drawImage(src, 0, src.height - h, w, h, 0, 0, ow, oh);
          const n = f;
          sends.push(new Promise((ok) => c.toBlob((blob) => post(`reel-frame?scene=${sc.id}&frame=${n}`, blob, 'image/jpeg').then(ok, ok), 'image/jpeg', 0.9)));
          BF.debugSoldiers.forEach((p, i) => {
            const name = CLASSES[p.cls] + (p.team === 1 ? '_k' : ''), rig = BF.rigs[name] || BF.rigs[CLASSES[p.cls]];
            if (!rig) return;
            // (a rig is shared by every soldier of its class and holds the last one posed: a scene's actors are of
            // different classes where it's to tell them apart; where they aren't, the last of each class is measured)
            if (!meters.has(name)) meters.set(name, new Meter(name));
            if (sc.actors.findLastIndex((a) => (a.cls ?? 0) === p.cls && (a.team ?? 0) === p.team) === i) meters.get(name).add(sample(rig, ground), f / FPS, p.dead > 0);
          });
        }
        f++;
        note.textContent = `reel: ${sc.id}  ${max(0, f)} / ${frames}   (${results.length + 1} of ${list.length})`;
        if (f >= frames) { S.reel.drawn = null; return done(); }
        BF.debugSoldiers = actorsAt(max(0, f) / FPS); setCam(max(0, f) / FPS);
      };
    });
    await Promise.all(sends);
    const soldiers = [...meters.values()].map((m) => m.result());
    results.push(await post(`reel-end?scene=${sc.id}`, JSON.stringify({ id: sc.id, title: sc.title, secs: sc.secs, fps: FPS, frames, at: new Date().toISOString(), stage: { x: stage.x, z: stage.z, spread: stage.spread ?? null }, soldiers }), 'application/json'));
  }
  Math.random = random; BF.fixedDt = 0; S.reel = null; BF.debugSoldiers = [];
  note.textContent = `reel: ${results.filter((r) => r.ok).length} of ${list.length} scenes recorded - see /lab/reel`;
  window.reelDone = true; window.reelResults = results;
  ctx.done?.();
}
