// Deterministic vehicle simulation shared by server (authority) and client (driver prediction).
// Local frame: x = right, y = up, z = forward. World: right = (cos yaw, 0, -sin yaw), fwd = (-sin yaw, 0, -cos yaw).
import { atEdge } from './trenches.js';
import { BTN, PROJ, KW, BOOM, PLAYER, STRIKE } from './constants.js';
import { clamp, wrapAngle, dirFromAngles, mulberry32, smoothstep } from '../fieldkit/core/math.js';
import { PLAY_BOUND, WATER_LEVEL, KIND, boxTop, ROAD_HALF, CABLE, cablePoint } from './map.js';
import { trainPlace, wagonGunMasked, pushOff } from './train.js';
import { SLING, stepSling, slungMass, loadedFly } from './sling.js';

export const VT = { TANK: 0, JEEP: 1, HELI: 2, GONDOLA: 3, BOAT: 4, APC: 5, AA: 6, TRANSPORT: 7, HMG: 8, ATGUN: 9, TRAIN_LOCO: 10, TRAIN_CAR: 11, BOMBER: 12, FLAKPIT: 13, HFLAK: 14, CONTAINER: 15 };
// a container on a sling, or falling off one, is a load with an id from here up (the server's this.cargo, never in
// this.vehicles; 255 is none), sent among the snapshot's vehicles; standing on the ground it is a box of the map
export const CARGO_ID = 240;
export const SEATS_MAX = 6;   // (the snapshot's occupancy bits: 0-3 and 5-6)
export const isHeli = (type) => !!VDEF[type]?.heli;   // (the attack helicopter and the transport fly alike: stepHeli)
export const isPlane = (type) => !!VDEF[type]?.plane;   // (a strike round's bomber: stepPlane)
export const isAir = (type) => isHeli(type) || isPlane(type);   // (anything that flies: flak bursts by it, it spins in when shot down)

// Vehicle weapons (ids index into VW)
export const VW = [
  { name: 'CANNON', kind: 'shell', interval: 3.4, speed: 165, gravity: -9.8, radius: 6, dmg: 125, vehDmg: 360, blockDmg: 320, blockRadius: 4.8, crater: [4.2, 1.1], kw: KW.CANNON, proj: PROJ.SHELL, boom: BOOM.SHELL, shake: 0.5 },
  { name: 'MG', kind: 'hitscan', interval: 60 / 720, dmg: 17, vehDmg: 6, blockDmg: 9, spread: 0.011, heat: 0.028, cool: 0.38, lock: 2.2, range: 400, kw: KW.MG, shake: 0.03 },
  { name: 'ROCKETS', kind: 'rocket', interval: 0.17, mag: 8, reload: 6, speed: 120, gravity: -2, radius: 4.2, dmg: 75, vehDmg: 170, blockDmg: 170, blockRadius: 3.2, crater: [2.8, 0.6], kw: KW.HROCKETS, proj: PROJ.HROCKET, boom: BOOM.HROCKET, shake: 0.08 },
  // 3: the APC's 30 mm autocannon: quick, small high-explosive rounds in bursts of a belt (mag), then a reload
  { name: '30MM', kind: 'shell', interval: 0.22, mag: 20, reload: 3.5, speed: 240, gravity: -6, radius: 2.4, dmg: 55, vehDmg: 85, blockDmg: 110, blockRadius: 1.8, crater: [1.3, 0.3], kw: KW.AUTOCANNON, proj: PROJ.SHELL, boom: BOOM.GRENADE, shake: 0.12 },
  // 4: the AA gun's twin flak cannons: fast rounds that burst near a helicopter (fuse: within that many metres of
  // one) or at the end of their flight, the two barrels in turn (alt)
  { name: 'FLAK', kind: 'shell', interval: 0.11, mag: 40, reload: 5, speed: 440, gravity: -4, radius: 3.6, dmg: 30, vehDmg: 70, blockDmg: 30, blockRadius: 1.2, crater: null, life: 2.4, fuse: 7, kw: KW.FLAK, proj: PROJ.SHELL, boom: BOOM.HROCKET, shake: 0.06 },
  // 5: the TOW: a wire-guided anti-tank missile that follows the gunner's aim while it flies (guided: rad/s)
  { name: 'TOW', kind: 'rocket', interval: 1, mag: 1, reload: 5, speed: 85, gravity: -1, radius: 4, dmg: 110, vehDmg: 480, blockDmg: 280, blockRadius: 3.5, crater: [2.6, 0.6], kw: KW.TOW, proj: PROJ.ROCKET, boom: BOOM.ROCKET, shake: 0.2, guided: 2.4 },
  // 6: the emplaced heavy machine gun
  { name: 'HMG', kind: 'hitscan', interval: 60 / 550, dmg: 30, vehDmg: 12, blockDmg: 14, spread: 0.008, heat: 0.024, cool: 0.35, lock: 2.4, range: 500, kw: KW.HMG, shake: 0.05 },
  // 7: a strike round's bombs (the bomber's pilot or bombardier: one load between them, `shared` - seat 0's), let go
  // one after another while the trigger's held (a stick: interval apart), falling from the bay with the plane's own
  // way on them; the bay's empty for `reload` s (the run home and back, in the air: arcade)
  { name: 'BOMBS', kind: 'bomb', interval: 0.22, mag: 8, reload: 20, speed: 0, gravity: -9.8, life: 30, ...STRIKE.bomb, kw: KW.BOMB, proj: PROJ.BOMB, boom: BOOM.BOMB, shake: 0.4, shared: true },
  // 8: a hill bunker's heavy flak (88 mm): a big round now and then, its fuse bursting it by an aircraft it passes (or at
  // the end of its flight) - further and harder than the twin flak, slow to lay and to load
  { name: '88MM', kind: 'shell', interval: 2.2, speed: 560, gravity: -6, radius: 9, dmg: 45, vehDmg: 340, blockDmg: 60, blockRadius: 1.8, crater: null, life: 4.2, fuse: 13, kw: KW.HFLAK, proj: PROJ.SHELL, boom: BOOM.SHELL, shake: 0.45 },
];

export const VDEF = [
  {
    name: 'MBT-4 TANK', hp: 1300, tracked: true, ground: true, len: 6.4, circles: [-2.05, 0, 2.05], radius: 1.85,
    maxSpeed: 11, reverse: 5, accel: 4.5, brake: 9, turn: 0.85, grip: 14, mudLoss: 0.15, crush: 2,
    half: [1.75, 1.15, 3.3], cy: 1.15, enterR: 5.2, respawn: 45, armour: true,
    // turret: the seat that lays it, its pivot (hull frame, about the turret's yaw), the barrel from there to the
    // muzzle, traverse and elevation rates (rad/s) and limits (twin: two barrels that far either side, fired in turn;
    // arc: traverse limited to that either side of the hull)
    turret: { seat: 0, pivot: [0, 2.0, 0.2], barrel: 5.9, rate: 1.05, pitchRate: 0.7, minPitch: -0.14, maxPitch: 0.32 },
    seats: [
      { w: 0, pos: [0, 2.0, 0.2], exposed: false, cam: 'turret' },
      { w: 1, pos: [-0.62, 2.45, -0.35], exposed: true, cam: 'gun', onTurret: true, sit: 1.3 },   // head and shoulders out of the loader's hatch
    ],
  },
  {
    name: 'LRV JEEP', hp: 380, tracked: false, ground: true, len: 4.2, circles: [-1.0, 1.0], radius: 1.12,
    maxSpeed: 20, reverse: 7, accel: 8, brake: 16, turn: 1.7, grip: 7, mudLoss: 0.3, crush: 1,
    half: [1.0, 0.85, 2.2], cy: 0.95, enterR: 3.8, respawn: 20,
    seats: [
      { w: -1, pos: [-0.45, 1.05, -0.15], exposed: true, cam: 'orbit' },
      { w: 1, pos: [0, 1.75, -0.95], exposed: true, cam: 'gun', sit: 0.9 },   // stands on the bed floor
      { w: -1, pos: [0.45, 1.05, -0.15], exposed: true, cam: 'orbit' },
      { w: -1, pos: [0.5, 1.15, -1.25], exposed: true, cam: 'orbit', sit: 0.37 },   // sit: how far below `pos` a rider's feet-origin is drawn (visual only; default 0.27 seated, 1.5 standing)
    ],
  },
  {
    name: 'AH-9 HELICOPTER', hp: 650, ground: false, heli: true, rotor: 1, radius: 2.5, maxSpeed: 34, turn: 1.25,
    half: [1.3, 1.25, 4.4], cy: 1.5, enterR: 5.5, respawn: 50,
    // hitboxes fitted to both makes' fuselages (heli_* and helib_*: the same shape within a few cm), in place of the
    // one half / cy box: [x0, y0, z0, x1, y1, z1, rear] in the hull's frame (x right, y up, z ahead; rear: a hit there
    // counts as from behind). The cabin from the nose to the engine deck, the stub wings with their pods, the tail
    // boom, the fin with the tail rotor, the stabiliser.
    hit: [
      [-0.95, 0.55, -1.75, 0.95, 3.0, 3.75, 0],
      [-1.8, 0.8, -0.55, 1.8, 1.4, 1.2, 0],
      [-0.55, 1.45, -5.5, 0.55, 2.75, -1.75, 1],
      [-0.2, 1.5, -7.05, 0.35, 3.95, -5.5, 1],
      [-1.15, 2.05, -6.05, 1.15, 2.25, -5.5, 1],
    ],
    seats: [
      { w: 2, pos: [0, 1.75, 1.1], exposed: false, cam: 'heli' },
      { w: 1, pos: [0, 1.25, 2.3], exposed: false, cam: 'chin' },
      { w: -1, pos: [-0.55, 1.5, -0.5], exposed: false, cam: 'orbit' },
      { w: -1, pos: [0.55, 1.5, -0.5], exposed: false, cam: 'orbit' },
    ],
  },
  {
    // a cable car cabin (alpine; map.cableLines): rides its haul cable between the valley and the summit stations on
    // a fixed timetable (stepGondola), whoever is aboard. Anyone can ride; it can't be destroyed, but the riders can be
    // shot through its windows. Origin: the middle of its floor.
    name: 'CABLE CAR', hp: 1000, ground: false, cable: true, invulnerable: true, radius: 1.5,
    half: [1.1, 1.25, 1.15], cy: 1.25, enterR: 3.6, respawn: 5,
    seats: [
      { w: -1, pos: [-0.5, 0.72, 0.35], exposed: true, cam: 'orbit' },
      { w: -1, pos: [0.5, 0.72, 0.35], exposed: true, cam: 'orbit' },
      { w: -1, pos: [-0.5, 0.72, -0.6], exposed: true, cam: 'orbit' },
      { w: -1, pos: [0.5, 0.72, -0.6], exposed: true, cam: 'orbit' },
    ],
  },
  {
    // a patrol boat (the archipelago; stepBoat): an 8 m rigid-hulled launch with a centre console, a machine gun on
    // the bow and room for two aft. Origin: the waterline amidships (afloat, v.y is the sea's surface). It planes at
    // speed (bow up), heels into its turns, runs aground in the shallows (and backs off them), and passes under a
    // bridge's deck where there's headroom.
    name: 'PB-8 PATROL BOAT', hp: 520, ground: false, boat: true, len: 8, circles: [-2.6, 0, 2.6], radius: 1.25,
    maxSpeed: 24, reverse: 4, accel: 5.5, turn: 0.9, draft: 0.45,
    half: [1.3, 0.9, 4.0], cy: 0.45, enterR: 4.6, respawn: 30,
    seats: [
      { w: -1, pos: [0, 1.4, 0.15], exposed: true, cam: 'orbit', sit: 0.95, stand: true },   // at the console's wheel, standing on the deck (0.45)
      { w: 1, pos: [0, 1.35, 2.25], exposed: true, cam: 'gun', sit: 0.9 },          // the bow gun (its pivot 0.55 above, 0.7 ahead), standing
      { w: -1, pos: [-0.72, 1.07, -1.7], exposed: true, cam: 'orbit', sit: 0.47 },             // aft, on the side benches
      { w: -1, pos: [0.72, 1.07, -1.7], exposed: true, cam: 'orbit', sit: 0.47 },
    ],
  },
  {
    // 5: the IFV-6 APC: a tracked troop carrier (the tank's running gear, its own hull), the driver laying a 30 mm
    // autocannon in a small turret, five troops inside (unseen, safe from bullets)
    name: 'IFV-6 APC', hp: 900, tracked: true, ground: true, armour: true, len: 6.0, circles: [-1.9, 0, 1.9], radius: 1.75,
    maxSpeed: 13, reverse: 6, accel: 5.5, brake: 10, turn: 1.0, grip: 14, mudLoss: 0.15, crush: 2,
    half: [1.6, 1.0, 3.05], cy: 1.0, enterR: 5, respawn: 40,
    turret: { seat: 0, pivot: [0, 2.1, 1.5], barrel: 2.25, rate: 1.6, pitchRate: 1.2, minPitch: -0.15, maxPitch: 0.55 },
    seats: [
      { w: 3, pos: [0, 2.0, 0.7], exposed: false, cam: 'turret' },
      { w: -1, pos: [-0.55, 1.2, -0.8], exposed: false, cam: 'orbit' }, { w: -1, pos: [0.55, 1.2, -0.8], exposed: false, cam: 'orbit' },
      { w: -1, pos: [-0.55, 1.2, -1.6], exposed: false, cam: 'orbit' }, { w: -1, pos: [0.55, 1.2, -1.6], exposed: false, cam: 'orbit' },
      { w: -1, pos: [0, 1.2, -2.3], exposed: false, cam: 'orbit' },
    ],
  },
  {
    // 6: the FLAK-2 self-propelled AA gun on the tank's hull: twin flak cannons with radar, for helicopters
    name: 'FLAK-2 AA', hp: 1000, tracked: true, ground: true, armour: true, len: 6.4, circles: [-2.05, 0, 2.05], radius: 1.85,
    maxSpeed: 10.5, reverse: 5, accel: 4.5, brake: 9, turn: 0.85, grip: 14, mudLoss: 0.15, crush: 2,
    half: [1.75, 1.15, 3.3], cy: 1.15, enterR: 5.2, respawn: 50,
    turret: { seat: 0, pivot: [0, 2.08, 0.4], barrel: 2.9, twin: 1.15, rate: 1.9, pitchRate: 1.6, minPitch: -0.05, maxPitch: 1.35 },
    seats: [
      { w: 4, pos: [0, 2.1, 0], exposed: false, cam: 'flak' },
      { w: -1, pos: [0.6, 1.6, -1.2], exposed: false, cam: 'orbit' },
    ],
  },
  {
    // 7: the HC-40 HAULER, a tandem-rotor heavy-lift transport (after the CH-47): a pilot, two door gunners (the crew door
    // forward on the right, the escape hatch opposite), two troops on the cabin's benches and a gunner on the loading
    // ramp, which is down on the ground and level in flight while he's there (the client's own). Its hull meets
    // structures as a chain of spheres along it (hullSpheres: z ahead of the middle, r), not the one round its middle,
    // which a 14 m fuselage had poked out of at both ends. Origin: the ground under its middle (the wheels' bottoms).
    name: 'HC-40 HAULER', hp: 1100, ground: false, heli: true, rotor: 1.3, radius: 1.75, maxSpeed: 32, turn: 0.7,
    hullSpheres: [-5.6, -2.8, 0, 2.8, 5.6], circles: [-5.6, -2.8, 0, 2.8, 5.6], len: 14,   // (circles: other vehicles meet it parked along its length)
    // heavier than the AH-9: slower to pick up and lose speed, to climb, to sidestep and to lean (stepHeli's defaults are the AH-9's)
    fly: { resp: 0.5, vresp: 1.5, climb: 4.8, strafe: 9, tilt: 2.0 },
    half: [1.9, 1.55, 6.7], cy: 1.85, enterR: 7.5, respawn: 50,
    // hitboxes fitted to both makes ([x0, y0, z0, x1, y1, z1, rear]: x right, y up, z ahead): the cabin from the nose to
    // the ramp's hinge, the aft fuselage over the ramp, the aft pylon with the engines beside it, the forward pylon,
    // the sponsons with the wheels. Everything aft of the cabin counts as from behind.
    hit: [
      [-1.45, 0.6, -4.4, 1.45, 3.1, 7.05, 0],
      [-1.44, 1.05, -6.2, 1.44, 3.1, -4.4, 1],
      [-0.75, 3.0, -6.9, 0.75, 4.75, -3.1, 1],
      [-1.5, 2.8, -5.85, 1.5, 3.5, -2.95, 1],
      [-0.65, 3.0, 3.4, 0.65, 3.65, 6.0, 0],
      [-1.9, 0.0, -3.7, 1.9, 1.35, 3.8, 0],
    ],
    seats: [
      { w: -1, pos: [0.55, 1.8, 5.4], exposed: false, cam: 'heli' },
      { w: 1, pos: [-1.0, 1.75, 3.95], exposed: true, cam: 'gun', door: -1, stand: true, sit: 0.95 },
      { w: 1, pos: [1.0, 1.75, 3.95], exposed: true, cam: 'gun', door: 1, stand: true, sit: 0.95 },
      { w: -1, pos: [-1.1, 1.62, 0.6], exposed: true, cam: 'orbit' }, { w: -1, pos: [1.1, 1.62, -0.6], exposed: true, cam: 'orbit' },
      { w: 1, pos: [0, 1.8, -5.1], exposed: true, cam: 'gun', door: 2, stand: true, sit: 0.95 },   // (door 2: out of the back, doorFacing)
    ],
  },
  {
    // 8: an emplaced heavy machine gun behind sandbags (at the flags): it doesn't move, the gun traverses an arc
    name: 'HMG NEST', hp: 300, fixed: true, ground: false, circles: [0], radius: 1.3, half: [1.3, 0.6, 1.3], cy: 0.55, enterR: 2.2, respawn: 30,
    turret: { seat: 0, pivot: [0, 1.08, 0], barrel: 1.15, rate: 3, pitchRate: 2, minPitch: -0.3, maxPitch: 0.6, arc: 1.3 },
    seats: [{ w: 6, pos: [0, 1.25, -0.75], exposed: true, cam: 'gun', onTurret: true, stand: true, sit: 1.25 }],   // (standing at the gun, behind it: carried round with it)
  },
  {
    // 9: an emplaced TOW anti-tank launcher (near each HQ): the missile follows the gunner's aim
    name: 'TOW LAUNCHER', hp: 300, fixed: true, ground: false, circles: [0], radius: 1.0, half: [1.0, 0.6, 1.0], cy: 0.55, enterR: 2.2, respawn: 40,
    turret: { seat: 0, pivot: [0, 1.17, 0], barrel: 0.9, rate: 1.2, pitchRate: 1, minPitch: -0.2, maxPitch: 0.35, arc: 1.4 },
    seats: [{ w: 5, pos: [0, 1.3, -0.85], exposed: true, cam: 'gun', onTurret: true, stand: true, sit: 1.3 }],
  },
  {
    // 10: the armoured train's locomotive (shared/train.js: it runs on its own along the railway; nobody drives it).
    // It can't be destroyed; a rider stands in its cab door. Origin: on the rails under its middle.
    name: 'ARMOURED LOCOMOTIVE', hp: 5000, ground: false, rail: true, invulnerable: true, radius: 1.6,
    half: [1.5, 1.8, 6.0], cy: 1.8, enterR: 4.5, respawn: 5,
    seats: [{ w: -1, pos: [0.85, 2.3, -3.6], exposed: true, cam: 'orbit', stand: true, sit: 1.0 }],
  },
  {
    // 11: an armoured wagon: armoured walls round an open deck (soldiers ride in it, trainSolid), a 30 mm gun in a shielded
    // mount on a raised ring at its front end and a machine gun at its back; it can't be destroyed, but its gunners
    // stand exposed. Origin: on the rails under its middle.
    name: 'ARMOURED WAGON', hp: 5000, ground: false, rail: true, invulnerable: true, radius: 1.6,
    half: [1.5, 1.2, 6.0], cy: 1.2, enterR: 5.5, respawn: 5,
    // what shots meet (x right, y up, z ahead): its underframe and floor to the deck (1.15), the side and end walls to
    // their tops (2.0), the gun's raised ring - open above the walls, so soldiers standing on the deck can be shot over
    // them (its one box had reached 2.4 m, past their chests)
    hit: [[-1.5, 0, -6, 1.5, 1.15, 6, 0], [-1.5, 1.15, -6, -1.25, 2.05, 6, 0], [1.25, 1.15, -6, 1.5, 2.05, 6, 0],
      [-1.25, 1.15, 5.75, 1.25, 2.0, 6, 0], [-1.25, 1.15, -6, 1.25, 2.0, -5.75, 0], [-0.9, 1.15, 2.3, 0.9, 2.45, 4.1, 0]],
    turret: { seat: 0, pivot: [0, 2.75, 3.2], barrel: 2.6, rate: 1.3, pitchRate: 1.0, minPitch: -0.14, maxPitch: 0.55, arc: 2.4, ring: 3.2 },   // (arc: not back over its own train; ring: how far ahead of the hull's middle it turns, turretPoint)
    seats: [
      { w: 3, pos: [0, 2.35, 2.0], exposed: true, cam: 'turret', onTurret: true, stand: true, sit: 1.2 },
      { w: 1, pos: [0, 2.15, -4.6], exposed: true, cam: 'gun', stand: true, sit: 1.0 },
      { w: -1, pos: [-0.8, 1.6, 0], exposed: true, cam: 'orbit', stand: true, sit: 0.45 },
      { w: -1, pos: [0.8, 1.6, -1.6], exposed: true, cam: 'orbit', stand: true, sit: 0.45 },
    ],
  },
  {
    // 12: a strike round's heavy bomber (docs/strike-plan.md; the scenery raids' model, bb_*: 31.6 m span, its nose
    // toward the model's -Z, the hull frame's +z). Flies on stepPlane in the air zone (STRIKE.air) at 36-58 m/s; the pilot
    // steers with the view, the throttle on forward / back, climb and dive as a helicopter's; the bay's bombs (VW 7)
    // the pilot's or the bombardier's; two machine guns, the dorsal turret and the tail's (face: which way their arc
    // looks from the hull, arc either side of it). Hitboxes: fuselage, wings, the tailplane and fin.
    name: 'HB-4 BOMBER', hp: 1600, ground: false, plane: true, radius: 3, half: [15.8, 1.8, 11.5], cy: 0.6, enterR: 14, respawn: 30, armour: true,
    // (the hull's frame has z ahead; the model's nose is toward its -Z, so these are the model's z turned round)
    hit: [
      [-1.5, -1.1, -11.0, 1.5, 1.9, 11.5, 0],
      [-15.8, -0.3, -1.2, 15.8, 0.9, 3.6, 0],
      [-5.6, 0.7, -11.2, 5.6, 1.3, -8.3, 1],
      [-0.35, 1.0, -11.2, 0.35, 6.3, -7.0, 1],
    ],
    seats: [
      { w: 7, pos: [0, 1.4, 7.4], exposed: false, cam: 'plane' },
      { w: 7, pos: [0, 0.2, 10.2], exposed: false, cam: 'bombsight' },
      { w: 1, pos: [0, 2.6, 3.2], exposed: false, cam: 'gun', face: 0, arc: Math.PI },
      { w: 1, pos: [0, 1.0, -10.9], exposed: false, cam: 'gun', face: Math.PI, arc: 1.2 },
    ],
  },
  {
    // 13: a strike round's AA bunker gun (shared/gen/base.js: in each bunker's open pit): the FLAK-2's turret on a
    // concrete pedestal. Its seat is its bunker's holders' alone (game.js takeable: the flag spawn.flag); bombs can't
    // hurt it (airproof) - it's silenced by killing its crew or taking its bunker.
    name: 'FLAK PIT', hp: 700, fixed: true, ground: false, airproof: true, bunker: true, circles: [0], radius: 1.6, half: [1.5, 1.1, 1.5], cy: 1.0, enterR: 4.6,   // (enterR: from the pillbox's pit door, 3-3.5 m off - its body and the pit's walls keep a soldier past 3.2)
    respawn: 40,
    turret: { seat: 0, pivot: [0, 1.75, 0.5], barrel: 2.9, twin: 1.15, rate: 1.9, pitchRate: 1.6, minPitch: -0.05, maxPitch: 1.35 },
    seats: [{ w: 4, pos: [0, 1.75, 0], exposed: false, cam: 'flak' }],
  },
  {
    // 14: a hill bunker's heavy flak (shared/gen/base.js): an armoured turret on its pillbox's roof, laid from a post in the
    // pillbox under it (remote: its gunner's seat down there - taken only standing at it, within enterR and enterDy - and
    // the gunner's eye, a bot's, at the turret); its bunker's holders' alone, as the pit gun is, and bombproof
    name: 'HEAVY FLAK', hp: 1200, fixed: true, ground: false, airproof: true, bunker: true, remote: true, circles: [0], radius: 1.6, half: [1.45, 0.95, 1.45], cy: 0.95, enterR: 1.5, enterDy: 1.2,
    respawn: 60,
    turret: { seat: 0, pivot: [0, 1.3, 0.25], barrel: 5.6, rate: 0.75, pitchRate: 0.6, minPitch: 0.04, maxPitch: 1.45 },
    seats: [{ w: 8, pos: [1.6, -3.25, 0], exposed: true, stand: true, cam: 'flak' }],
  },
  {
    // 15: a shipping container while an HC-40 carries it or it falls (shared/sling.js; CARGO_ID): no crew, nothing hurts it
    name: 'CONTAINER', hp: 100, cargo: true, ground: false, invulnerable: true, len: 6.1, circles: [-1.83, -0.61, 0.61, 1.83], radius: 1.22, half: [1.22, 1.295, 3.05], cy: 1.295, enterR: 0, respawn: 0,
    seats: [],
  },
];
// what a transport can carry on its sling (shared/sling.js), and its mass against the helicopter (1: as heavy as it
// gets: half the climb, a big swing). Gameplay before realism: a real heavy-lift helicopter lifts ~12 t, a tank ~60.
for (const [t, mass] of [[VT.JEEP, 0.25], [VT.BOAT, 0.3], [VT.APC, 0.6], [VT.AA, 0.9], [VT.TANK, 1.0], [VT.CONTAINER, 0.4]]) VDEF[t].sling = { mass };
// where a soldier takes a vehicle's seat from (and a bot walks to): its middle, or - a remote gun's (VDEF.remote) - its
// gunner's post, seat 0
export const entryOf = (v, out = [0, 0, 0]) => VDEF[v.type].remote ? seatWorld(v, 0, out) : (out[0] = v.x, out[1] = v.y, out[2] = v.z, out);

// ---------- cable car cabins ----------
// Each line carries two cabins, one on each haul cable, on one timetable: a wait at the valley station, the ride up
// (easing in and out), a wait at the top, the ride down; the cabin on the other cable runs half a cycle behind, so one
// goes up as the other comes down and they pass mid-way. A cabin's state is just where it is in the cycle (v.gun,
// seconds), so it moves the same on the server and in a rider's prediction. Its line and cable: map.vehicleSpawns.
// Speeds are along the cable (a steep span is ridden at the same pace as a level one): run = cable metres between
// the two stops, and alongAt maps cable metres to the line's horizontal metres (span by span, along the chords).
export const GONDOLA = { speed: 6, ramp: 3, dwell: 14, stop: 3 };
function cableLen(L) {
  if (!L.c3) {
    L.c3 = [0];
    for (let i = 1; i < L.pts.length; i++) L.c3.push(L.c3[i - 1] + Math.hypot(L.cum[i] - L.cum[i - 1], L.pts[i][1] - L.pts[i - 1][1]));
  }
  return L.c3;
}
function alongAt(L, d) {   // cable metres from the valley wheel -> horizontal metres
  const c3 = cableLen(L);
  let i = 1;
  while (i < c3.length - 1 && c3[i] < d) i++;
  const u = clamp((d - c3[i - 1]) / (c3[i] - c3[i - 1]), 0, 1);
  return L.cum[i - 1] + (L.cum[i] - L.cum[i - 1]) * u;
}
export function gondolaCycle(L) {
  const run = cableLen(L).at(-1) - 2 * GONDOLA.stop, T = run / GONDOLA.speed + GONDOLA.ramp;
  return { run, T, half: T + GONDOLA.dwell, period: 2 * (T + GONDOLA.dwell) };
}
// metres along the line (horizontal, from the valley wheel) at cycle time t
export function gondolaAlong(L, t) {
  const { run, T, half, period } = gondolaCycle(L), G = GONDOLA, a = G.speed / G.ramp;
  let tau = ((t % period) + period) % period, up = true;
  if (tau >= half) { tau -= half; up = false; }
  tau -= G.dwell;
  let d;
  if (tau <= 0) d = 0;
  else if (tau < G.ramp) d = 0.5 * a * tau * tau;
  else if (tau < T - G.ramp) d = 0.5 * a * G.ramp * G.ramp + G.speed * (tau - G.ramp);
  else d = run - 0.5 * a * Math.max(0, T - tau) ** 2;
  d = Math.min(run, d);
  return alongAt(L, G.stop + (up ? d : run - d));
}
const gp = [0, 0, 0];
// place cabin v at its cycle time (v.gun), on cable `track` (0 left, 1 right of the line going up)
export function gondolaPlace(v, map, dt = 0) {
  const sp = map.vehicleSpawns[v.id], L = sp && map.cableLines?.[sp.line];
  if (!L) return;
  const { period } = gondolaCycle(L);
  v.gun = (v.gun + dt) % period;
  const s = gondolaAlong(L, v.gun), side = (sp.track ? 1 : -1) * CABLE.spread;
  cablePoint(L, s, gp);
  const x = gp[0] + L.right[0] * side, y = gp[1] - CABLE.hang, z = gp[2] + L.right[1] * side;
  if (dt > 0) { v.vx = (x - v.x) / dt; v.vy = (y - v.y) / dt; v.vz = (z - v.z) / dt; } else { v.vx = v.vy = v.vz = 0; }
  v.x = x; v.y = y; v.z = z; v.yaw = L.yaw; v.pitch = 0; v.roll = 0; v.onGround = 0;
  v.throttle = Math.hypot(v.vx, v.vz) > 0.2 ? 1 : 0;
}

export function createVehicle(id, type, team, x, y, z, yaw) {
  const v = {
    id, type, team, x, y, z, vx: 0, vy: 0, vz: 0, yaw, pitch: 0, roll: 0, turret: yaw, gun: 0,
    hp: VDEF[type].hp, onGround: 1, alive: 1, throttle: 0, fuel: 1, w: [],
    rs: 0, rv: 0, rd: 1, rw: 0, car: 0, line: 0,   // (a train car's: shared/train.js)
    load: -1, slung: -1,   // (a sling load, shared/sling.js: the vehicle a transport carries; the transport carrying this one)
  };
  for (let i = 0; i < SEATS_MAX; i++) { const S = VDEF[type].seats[i]; v.w.push({ cd: 0, heat: 0, lock: 0, mag: S && S.w >= 0 ? VW[S.w].mag ?? 0 : 0, reload: 0, alt: 0 }); }
  return v;
}

const VF = ['x', 'y', 'z', 'vx', 'vy', 'vz', 'yaw', 'pitch', 'roll', 'turret', 'gun', 'hp', 'onGround', 'alive', 'throttle', 'fuel', 'team', 'type', 'id', 'rs', 'rv', 'rd', 'rw', 'car', 'line', 'load', 'slung'];
const WF = ['cd', 'heat', 'lock', 'mag', 'reload', 'alt'];
export function copyVehicle(dst, src) {
  for (const f of VF) dst[f] = src[f];
  // boxes this vehicle has already run over (so each is crushed once, even before the server's DESTROY arrives)
  dst.crushed = src.crushed && src.crushed.size ? new Set(src.crushed) : null;
  if (!dst.w) dst.w = [];
  for (let i = 0; i < SEATS_MAX; i++) { dst.w[i] = dst.w[i] || {}; for (const f of WF) dst.w[i][f] = src.w[i][f]; }
  return dst;
}

// Full state for the occupant's own vehicle (prediction/reconciliation); load: the vehicle it carries on its sling
// (v.load), whose state follows so the pilot predicts it too
export function writeVehFull(w, v, load = null) {
  w.u8(v.id).u8(v.type).u8(v.team);
  for (const f of ['x', 'y', 'z', 'vx', 'vy', 'vz', 'yaw', 'pitch', 'roll', 'turret', 'gun', 'hp', 'throttle', 'fuel']) w.f32(v[f]);
  w.u8(v.onGround | (v.alive << 1));
  for (let i = 0; i < SEATS_MAX; i++) { const s = v.w[i]; w.f32(s.cd).f32(s.heat).f32(s.lock).u8(s.mag).f32(s.reload).u8(s.alt); }
  if (VDEF[v.type].rail) w.f32(v.rs).f32(v.rv).i8(v.rd).f32(v.rw).u8(v.car).u8(v.line);   // (a train car: the train's state, which car, which line)
  const L = v.load >= 0 && load && load.id === v.load ? load : null;
  w.u8(L ? L.id : 255).u8(v.slung >= 0 ? v.slung : 255);   // the sling (shared/sling.js): what it carries, what carries it
  if (L) { w.u8(L.type).u8(L.team); for (const f of SLUNG_F) w.f32(L[f]); w.u8(L.onGround | (L.alive << 1)); }
}
const SLUNG_F = ['x', 'y', 'z', 'vx', 'vy', 'vz', 'yaw', 'pitch', 'roll'];
export function readVehFull(r, v) {
  v.id = r.u8(); v.type = r.u8(); v.team = r.u8();
  for (const f of ['x', 'y', 'z', 'vx', 'vy', 'vz', 'yaw', 'pitch', 'roll', 'turret', 'gun', 'hp', 'throttle', 'fuel']) v[f] = r.f32();
  const b = r.u8(); v.onGround = b & 1; v.alive = (b >> 1) & 1;
  if (!v.w) v.w = [];
  for (let i = 0; i < SEATS_MAX; i++) { const s = v.w[i] || (v.w[i] = {}); s.cd = r.f32(); s.heat = r.f32(); s.lock = r.f32(); s.mag = r.u8(); s.reload = r.f32(); s.alt = r.u8(); }
  if (VDEF[v.type].rail) { v.rs = r.f32(); v.rv = r.f32(); v.rd = r.i8(); v.rw = r.f32(); v.car = r.u8(); v.line = r.u8(); }
  const ld = r.u8(), sl = r.u8();
  v.load = ld === 255 ? -1 : ld; v.slung = sl === 255 ? -1 : sl;
  if (v.load >= 0) {   // the load's state, for the pilot's prediction (v.loadV: a vehicle of its own)
    const L = v.loadV || (v.loadV = createVehicle(v.load, 0, 0, 0, 0, 0, 0));
    L.id = v.load; L.type = r.u8(); L.team = r.u8();
    for (const f of SLUNG_F) L[f] = r.f32();
    const lb = r.u8(); L.onGround = lb & 1; L.alive = (lb >> 1) & 1; L.slung = v.id; L.load = -1;
  }
  return v;
}

// ---------- local -> world helpers ----------
export function toWorld(x, y, z, yaw, lx, ly, lz, out = [0, 0, 0]) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  out[0] = x + c * lx - s * lz;
  out[1] = y + ly;
  out[2] = z - s * lx - c * lz;
  return out;
}

export function seatWorld(v, seat, out = [0, 0, 0]) {
  const S = VDEF[v.type].seats[seat];
  if (S.onTurret) return turretPoint(v, S.pos[0], S.pos[1], S.pos[2], out);
  return toWorld(v.x, v.y, v.z, v.yaw, S.pos[0], S.pos[1], S.pos[2], out);
}
// a point on the turret, given in the hull's frame as it lies laid straight ahead, turned with it: about the hull's middle,
// or about its own ring where that stands ahead of it (turret.ring: the armoured wagon's 30 mm, 3.2 m - turned about the
// middle, its shells had left up to 6 m from the gun and its gunner was hit where nobody stood)
export function turretPoint(v, lx, ly, lz, out = [0, 0, 0]) {
  const r = VDEF[v.type].turret?.ring || 0;
  toWorld(v.x, v.y, v.z, v.turret, lx, ly, lz - r, out);
  if (r) { out[0] -= Math.sin(v.yaw) * r; out[2] -= Math.cos(v.yaw) * r; }
  return out;
}

// The tank's roof MG can't depress far enough to fire into its own hull (~6 deg below level: ground ~20 m out)
export const TANK_MG_MIN_PITCH = -0.1;
// A door gun's reach: either side of straight out of its door, and up and down (the client keeps the view to it too)
export const DOOR_GUN = { arc: 1.3, minPitch: -1.1, maxPitch: 0.4 };
// an armoured wagon's machine gun (seat 1) on a ring mount round its gunner: `at` the ring's middle (local x, z, toWorld's
// z: the gunner's place), its pintle `ring` m out from it the way the gun's laid and `y` up (the gun's pivot), the barrel
// ahead of that, so the gun is in front of its gunner whichever way it points; the arc it keeps off the car behind it -
// the other wagon or the locomotive (rad either side of straight back) and its pitch
export const WAGON_MG = { at: [0, -4.6], ring: 0.6, y: 2.35, barrel: 1.0, clear: 0.9, minPitch: -0.45, maxPitch: 0.6 };
// where the wagon's machine gun pivots laid along aim d (world) -> out
export function wagonMgPivot(v, d, out = [0, 0, 0]) {
  const M = WAGON_MG, h = Math.sqrt(d[0] * d[0] + d[2] * d[2]) || 1;
  toWorld(v.x, v.y, v.z, v.yaw, M.at[0], M.y, M.at[1], out);
  out[0] += (d[0] / h) * M.ring; out[2] += (d[2] / h) * M.ring;
  return out;
}
export function doorFacing(v, S) { return wrapAngle(v.yaw - S.door * Math.PI / 2); }
// Aim direction for a seat's weapon
export function seatAim(v, seat, yaw, pitch, out = [0, 0, 0]) {
  const T = VDEF[v.type].turret;
  if (T && seat === T.seat) return dirFromAngles(v.turret, v.gun, out);   // (a turret's gun points where the turret has got to)
  if (v.type === VT.TANK && seat === 1) return dirFromAngles(yaw, Math.max(pitch, TANK_MG_MIN_PITCH), out);
  if (v.type === VT.HELI && seat === 0) return dirFromAngles(v.yaw, v.pitch * 0.7 - 0.11, out);   // (follows the nose: v.pitch < 0 is nose down, as drawn - the minus had swung the aim up as it dipped)
  if (VDEF[v.type].rail && seat === 1) {   // an armoured wagon's machine gun: anywhere but back over the car beside it
    const back = wrapAngle(v.yaw + Math.PI), rel = wrapAngle(yaw - back);
    return dirFromAngles(Math.abs(rel) < WAGON_MG.clear ? wrapAngle(back + Math.sign(rel || 1) * WAGON_MG.clear) : yaw, clamp(pitch, WAGON_MG.minPitch, WAGON_MG.maxPitch), out);
  }
  const S = VDEF[v.type].seats[seat];
  if (S && S.w >= 0 && VW[S.w].kind === 'bomb') { out[0] = 0; out[1] = -1; out[2] = 0; return out; }   // (the bay: straight down)
  if (S?.face !== undefined) {   // a bomber's turret: its own arc about the way it faces from the hull
    const f = wrapAngle(v.yaw + S.face);
    return dirFromAngles(wrapAngle(f + clamp(wrapAngle(yaw - f), -S.arc, S.arc)), clamp(pitch, -1.2, 1.2), out);
  }
  if (S?.door) {   // a door gun: out of its own side, a half-turn's arc
    const out0 = doorFacing(v, S);
    return dirFromAngles(out0 + clamp(wrapAngle(yaw - out0), -DOOR_GUN.arc, DOOR_GUN.arc), clamp(pitch, DOOR_GUN.minPitch, DOOR_GUN.maxPitch), out);
  }   // rockets: ~6 deg below the nose (the pilot's reticle follows)
  return dirFromAngles(yaw, pitch, out);
}

// Muzzle position (world) for a seat's weapon
export function seatMuzzle(v, seat, yaw, pitch, out = [0, 0, 0]) {
  const d = seatAim(v, seat, yaw, pitch, [0, 0, 0]), T = VDEF[v.type].turret;
  if (T && seat === T.seat) {   // from the pivot out along the barrel (a twin's barrels in turn: alt)
    const P = T.pivot, side = T.twin ? (v.w?.[seat]?.alt ? T.twin : -T.twin) : 0;   // (v.w: a vehicle's state just resumed into may not carry it yet)
    turretPoint(v, P[0] + side, P[1], P[2], out);
    out[0] += d[0] * T.barrel; out[1] += d[1] * T.barrel; out[2] += d[2] * T.barrel;
    return out;
  }
  if (v.type === VT.HELI && seat === 0) {
    const side = v.w?.[0]?.alt ? 1.35 : -1.35;   // (v.w: a vehicle just got into or resumed into may not carry it yet, as above)
    return toWorld(v.x, v.y, v.z, v.yaw, side, 0.9 + v.pitch * 0.5, 0.6, out);   // from the bottom of the pods (a little ahead: down as the nose dips)
  }
  if (VDEF[v.type].rail && seat === 1) {   // from the wagon's machine gun on its ring
    wagonMgPivot(v, d, out);
    out[0] += d[0] * WAGON_MG.barrel; out[1] += d[1] * WAGON_MG.barrel; out[2] += d[2] * WAGON_MG.barrel;
    return out;
  }
  if (v.type === VT.BOMBER && seat < 2) return toWorld(v.x, v.y, v.z, v.yaw, 0, -1.4, -0.5, out);   // (the bomb bay, under the wing)
  if (v.type === VT.HELI && seat === 1) {
    toWorld(v.x, v.y, v.z, v.yaw, 0, 0.75 + v.pitch * 3.4, 3.5, out);   // (the chin, 3.5 m ahead: down as the nose dips)
    out[0] += d[0] * 0.6; out[1] += d[1] * 0.6; out[2] += d[2] * 0.6;
    return out;
  }
  seatWorld(v, seat, out);
  out[1] += 0.25;
  out[0] += d[0] * 1.1; out[1] += d[1] * 1.1; out[2] += d[2] * 1.1;
  return out;
}

export function shotSpread(dir, spread, seed, out = dir) {
  if (!spread) return out;
  const rng = mulberry32(seed);
  const a = rng() * Math.PI * 2, r = Math.sqrt(rng()) * spread;
  // perturb with two orthogonal vectors
  const ux = -dir[2], uz = dir[0], ul = Math.hypot(ux, uz) || 1;
  const px = ux / ul, pz = uz / ul;
  const qx = dir[1] * pz, qy = dir[2] * px - dir[0] * pz, qz = -dir[1] * px;
  out[0] = dir[0] + (px * Math.cos(a) + qx * Math.sin(a)) * r;
  out[1] = dir[1] + qy * Math.sin(a) * r;
  out[2] = dir[2] + (pz * Math.cos(a) + qz * Math.sin(a)) * r;
  const l = Math.hypot(out[0], out[1], out[2]);
  out[0] /= l; out[1] /= l; out[2] /= l;
  return out;
}

// Visual hull tilt for ground vehicles from terrain under the chassis
const tiltTmp = [0, 0, 0, 0];
export function groundTilt(map, v, out = [0, 0]) {
  const D = VDEF[v.type];
  if (D.fixed) { out[0] = 0; out[1] = 0; return out; }   // (an emplacement stands level: the snapshot carries no tilt for it)
  if (!D.ground) { out[0] = v.pitch; out[1] = v.roll; return out; }
  const L = D.len * 0.45, W = D.half[0] * 0.9;
  const fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw), rx = Math.cos(v.yaw), rz = -Math.sin(v.yaw);
  const gy = v.y + 0.5;   // bridge decks count as ground (groundAt)
  const hf = map.groundAt(v.x + fx * L, v.z + fz * L, gy), hb = map.groundAt(v.x - fx * L, v.z - fz * L, gy);
  const hr = map.groundAt(v.x + rx * W, v.z + rz * W, gy), hl = map.groundAt(v.x - rx * W, v.z - rz * W, gy);
  // a tank over a log or a boulder: each corner lifted by what's under that quarter of its tracks
  const q = D.tracked ? trackSupport(map, v, tiltTmp) : null;
  let dp = 0, dr = 0;
  if (q) {
    const fr = Math.max(0, q[0] - hf), fl = Math.max(0, q[1] - hf), rr = Math.max(0, q[2] - hb), rl = Math.max(0, q[3] - hb);
    dp = (fr + fl - rr - rl) * 0.5; dr = (fr + rr - fl - rl) * 0.5;
  }
  out[0] = v.onGround ? Math.atan2(hf - hb + dp, 2 * L) : clamp(v.vy * 0.03, -0.4, 0.4);
  out[1] = v.onGround ? Math.atan2(hr - hl + dr, 2 * W) : 0; // positive = right side raised (matches mat4.compose roll)
  return out;
}

// The hull box (VDEF half, its middle cy over the vehicle's origin) turns with the vehicle as it is drawn: yaw, then
// pitch (positive: the front up) and roll (positive: the right side up) about the origin - mat4.compose's Ry Rx Rz.
// The tilt is groundTilt's: the ground's under a tank or jeep, the sim's own for a helicopter or boat; none for an
// emplacement. HULL holds the turn into the hull's frame (rows: right, up, forward).
const HULL = new Float64Array(9);
function hullFrame(yaw, pitch, roll) {
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch), cr = Math.cos(roll), sr = Math.sin(roll);
  // the columns of R = Ry Rx Rz (the model's axes in the world); forward is the model's -z
  HULL[0] = cy * cr + sy * sp * sr; HULL[1] = cp * sr; HULL[2] = -sy * cr + cy * sp * sr;
  HULL[3] = -cy * sr + sy * sp * cr; HULL[4] = cp * cr; HULL[5] = sy * sr + cy * sp * cr;
  HULL[6] = -sy * cp; HULL[7] = sp; HULL[8] = -cy * cp;
  return HULL;
}
// the boxes shots meet, in the hull's frame (x right, y up, z ahead): a type's own `hit` list (the helicopter's
// fuselage, boom and fin), else its one half / cy box, whose back 22.5% counts as rear (-1: worked out from where it's hit)
const HIT_BOXES = VDEF.map((D) => (D.hit || (D.half ? [[-D.half[0], D.cy - D.half[1], -D.half[2], D.half[0], D.cy + D.half[1], D.half[2], -1]] : [])));
export const hitBoxes = (type) => HIT_BOXES[type];
const LO = [0, 0, 0], LD = [0, 0, 0];
// Ray vs the vehicle's hitboxes, turned and tilted with it. Returns {t, rear} or null.
export function rayVehicle(ox, oy, oz, dx, dy, dz, maxT, vx, vy, vz, yaw, type, pitch = 0, roll = 0) {
  const H = hullFrame(yaw, pitch, roll);
  const rx = ox - vx, ry = oy - vy, rz = oz - vz;
  // local: x = along right, y = along up, z = along forward
  LO[0] = H[0] * rx + H[1] * ry + H[2] * rz; LO[1] = H[3] * rx + H[4] * ry + H[5] * rz; LO[2] = H[6] * rx + H[7] * ry + H[8] * rz;
  LD[0] = H[0] * dx + H[1] * dy + H[2] * dz; LD[1] = H[3] * dx + H[4] * dy + H[5] * dz; LD[2] = H[6] * dx + H[7] * dy + H[8] * dz;
  let best = null;
  for (const b of HIT_BOXES[type]) {
    let tmin = 0, tmax = best ? best.t : maxT, ok = true;
    for (let i = 0; i < 3 && ok; i++) {
      const lo = b[i], hi = b[i + 3];
      if (Math.abs(LD[i]) < 1e-9) { if (LO[i] < lo || LO[i] > hi) ok = false; continue; }
      let t1 = (lo - LO[i]) / LD[i], t2 = (hi - LO[i]) / LD[i];
      if (t1 > t2) { const t = t1; t1 = t2; t2 = t; }
      if (t1 > tmin) tmin = t1;
      if (t2 < tmax) tmax = t2;
      if (tmin > tmax) ok = false;
    }
    if (!ok || (best && tmin >= best.t)) continue;
    const rear = b[6] < 0 ? LO[2] + LD[2] * tmin < b[2] + (b[5] - b[2]) * 0.225 : b[6] === 1;
    best = { t: tmin, rear };
  }
  return best;
}

// distance from a point to the vehicle's nearest hitbox (for explosions; tilted as rayVehicle's when given)
export function distToVehicle(v, x, y, z, pitch = 0, roll = 0) {
  const H = hullFrame(v.yaw, pitch, roll);
  const rx = x - v.x, ry = y - v.y, rz = z - v.z;
  const l0 = H[0] * rx + H[1] * ry + H[2] * rz, l1 = H[3] * rx + H[4] * ry + H[5] * rz, l2 = H[6] * rx + H[7] * ry + H[8] * rz;
  let best = Infinity;
  for (const b of HIT_BOXES[v.type]) {
    const e0 = Math.max(0, b[0] - l0, l0 - b[3]), e1 = Math.max(0, b[1] - l1, l1 - b[4]), e2 = Math.max(0, b[2] - l2, l2 - b[5]);
    best = Math.min(best, e0 * e0 + e1 * e1 + e2 * e2);
  }
  return Math.sqrt(best);
}
// the hitboxes' corners in the world, for drawing them: one array of 8 x [x, y, z] (bottom four, then top four) a box,
// with its rear flag
export function hullBoxes(v, type, pitch = 0, roll = 0) {
  const H = hullFrame(v.yaw, pitch, roll);
  return HIT_BOXES[type].map((b) => {
    const pts = [];
    for (const y of [b[1], b[4]]) for (const [x, z] of [[b[0], b[2]], [b[3], b[2]], [b[3], b[5]], [b[0], b[5]]])   // (local right, up, forward: world = its transpose)
      pts.push(v.x + H[0] * x + H[3] * y + H[6] * z, v.y + H[1] * x + H[4] * y + H[7] * z, v.z + H[2] * x + H[5] * y + H[8] * z);
    return { pts, rear: b[6] === 1 };
  });
}

// ---------- simulation ----------
const tmp = [], near = [0, 0], edge = [0, 0, 0];
const NEUTRAL = { buttons: 0, mx: 0, mz: 0, yaw: 0, pitch: 0 };

function crushable(D, b) {
  if (b.surface === 'pipe' && b.rocketOnly) return D.crush >= 2;   // the oil field's pipework: a tank drives through it (a jeep stops against it)
  if (b.kind === KIND.BRIDGE || b.rocketOnly || b.bombOnly) return false;   // (bombOnly: an AA bunker's concrete - a bomber's bombs alone break it, a tank stops against it)   // mast fundaments: explosives only. Decks are driven on, piers and railings hold: only explosives take a bridge down
  if (b.barrel || b.hay) return true;   // oil barrels and hay bales: anything on wheels or tracks knocks them loose
  if (b.prop === 'tpole') return D.crush >= 2;   // a tank snaps a telephone pole like a tree (a jeep stops against it)
  if (D.crush >= 2) return b.destructible || b.kind === KIND.TRUNK;
  if (D.crush >= 1) return b.kind === KIND.CRATE || (b.kind === KIND.SANDBAG && b.destructible && b.max[1] - b.min[1] < 1.2);   // a jeep bursts through low bag walls
  return false;
}

// ---- a tank climbs logs and boulders ----
// They stay solid (it rides up over them, never through), but stop it no more than a kerb would: the tracks' sloped
// ends ramp onto them (CLIMB_RAMP: the last stretch of the hull lifts less, CLIMB_SLOPE per metre further out, so the
// climb starts gently), and the hull rests on its four corners: each the higher of the ground and whatever is under
// that quarter of the tracks, the hull's middle on the higher diagonal pair (one end on a log: halfway up; a rock
// under one track: tipped onto it).
const CLIMB_RAMP = 1.5, CLIMB_SLOPE = 1.0, CLIMB_MAX = 1.8, CLIMB_REACH = 0.3;
// a log or a boulder standing at most CLIMB_MAX over the ground it lies on (its own ground, not the tank's: up on one
// rock, a taller one beside it is no nearer to climbable); anything taller stays a wall
const climbable = (b, map) => b.kind === KIND.PROP && (b.prop === 'log' || (b.prop !== undefined && b.prop.startsWith('rock_')))
  && b.max[1] - map.heightAt((b.min[0] + b.max[0]) * 0.5, (b.min[2] + b.max[2]) * 0.5) <= CLIMB_MAX;
const tmpC = [];
// what lies under the tracks: [front right, front left, rear right, rear left] obstacle heights (-Infinity: none),
// for a tracked vehicle; null when nothing is under it
export function trackSupport(map, v, out = [0, 0, 0, 0]) {
  const D = VDEF[v.type];
  if (!D.tracked) return null;
  const L = D.len * 0.5, W = D.half[0], reach = L + CLIMB_REACH;
  const fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw), rx = Math.cos(v.yaw), rz = -Math.sin(v.yaw);
  const ex = Math.abs(fx) * reach + Math.abs(rx) * W, ez = Math.abs(fz) * reach + Math.abs(rz) * W;
  const hits = map.queryBoxes(v.x - ex, v.y - 3, v.z - ez, v.x + ex, v.y + CLIMB_MAX + 0.5, v.z + ez, tmpC);
  let any = false;
  out[0] = out[1] = out[2] = out[3] = -Infinity;
  for (const b of hits) {
    if (!climbable(b, map)) continue;
    // the box against the hull's axes: along (t) and across (u), as intervals about the hull's middle
    const cx = (b.min[0] + b.max[0]) * 0.5 - v.x, cz = (b.min[2] + b.max[2]) * 0.5 - v.z, hx = (b.max[0] - b.min[0]) * 0.5, hz = (b.max[2] - b.min[2]) * 0.5;
    const tc = cx * fx + cz * fz, te = hx * Math.abs(fx) + hz * Math.abs(fz), uc = cx * rx + cz * rz, ue = hx * Math.abs(rx) + hz * Math.abs(rz);
    const t0 = tc - te, t1 = tc + te, u0 = uc - ue, u1 = uc + ue;
    if (t1 <= -reach || t0 >= reach || u1 <= -W || u0 >= W) continue;
    const top = b.max[1];
    const front = t1 > 0 ? top - CLIMB_SLOPE * Math.max(0, Math.max(t0, 0) - (L - CLIMB_RAMP)) : -Infinity;
    const rear = t0 < 0 ? top - CLIMB_SLOPE * Math.max(0, -Math.min(t1, 0) - (L - CLIMB_RAMP)) : -Infinity;
    if (u1 > 0) { if (front > out[0]) out[0] = front; if (rear > out[2]) out[2] = rear; }
    if (u0 < 0) { if (front > out[1]) out[1] = front; if (rear > out[3]) out[3] = rear; }
    any = true;
  }
  return any ? out : null;
}
// the hull's height over ground g with what's under its tracks (g itself when nothing is)
const supTmp = [0, 0, 0, 0];
function trackRest(map, v, g) {
  const q = trackSupport(map, v, supTmp);
  if (!q) return g;
  const fr = Math.max(g, q[0]), fl = Math.max(g, q[1]), rr = Math.max(g, q[2]), rl = Math.max(g, q[3]);
  return Math.max((fr + rl) * 0.5, (fl + rr) * 0.5);
}

// jeep vertical: how much of the ground's rise the hull keeps (over a crest it carries on up), and how much of a
// hard landing's speed (relative to the ground) comes back as a bounce
const CARRY = 0.85, BOUNCE = 0.25;

function moveGround(v, map, dt, D, ev, speed) {
  if (v.crushed && v.crushed.size > 24) for (const id of v.crushed) if (!map.alive[id]) v.crushed.delete(id);
  v.x += v.vx * dt; v.z += v.vz * dt;
  const fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw);
  const r = D.radius;
  let onDeck = -1;   // (worked out when first needed: is the hull riding on a bridge deck?)
  for (const oz of D.circles) {
    const cx = v.x + fx * oz, cz = v.z + fz * oz;
    const hits = map.queryBoxes(cx - r, v.y + 0.35, cz - r, cx + r, v.y + 2.2, cz + r, tmp).slice();
    for (const b of hits) {
      if (b.trench !== undefined) continue;   // a trench's earth is driven on (groundAt), the trench itself stops it (below)
      if (b.kind === KIND.AMMO) continue;   // ammo crates: tanks and jeeps drive over them (low, and a resupply point, not an obstacle)
      if (D.tracked && climbable(b, map)) continue;   // logs and boulders: a tank climbs them (trackRest)
      // a bridge deck edge within reach is a ramp, not a wall: the ground sampling (groundAt) lifts the hull onto it
      // (a steep deck's sections further along the hull circle stand higher: allowed for by how far ahead they are).
      // A pier under the deck the hull rides on is passed the same way: on a steep deck the next pier's top, under
      // the deck ahead, rises into the hull's band (a 26% editor bridge on Opus Crossing stopped tanks on it); from
      // below the deck (the river bed) a pier is still a wall
      if (b.kind === KIND.BRIDGE && !b.rail && b.max[1] <= v.y + 0.9 + 0.3 * Math.max(0, ((b.min[0] + b.max[0]) / 2 - v.x) * fx + ((b.min[2] + b.max[2]) / 2 - v.z) * fz)) {
        if (!b.pier) continue;
        if (onDeck < 0) onDeck = map.groundAt(v.x, v.z, v.y + 0.5) > map.solidAt(v.x, v.z) + 0.05 ? 1 : 0;
        if (onDeck) continue;
      }
      const [px, pz] = map.nearestXZ ? map.nearestXZ(b, cx, cz, near) : [clamp(cx, b.min[0], b.max[0]), clamp(cz, b.min[2], b.max[2])];   // (a turned building's box: shared/frames.js)
      let dx = cx - px, dz = cz - pz;
      let d = Math.hypot(dx, dz);
      if (d >= r) continue;
      if (crushable(D, b) && Math.abs(speed) > 1.0) {
        if (!(v.crushed && v.crushed.has(b.id))) {
          (v.crushed || (v.crushed = new Set())).add(b.id);
          ev.crush.push(b.id);
          // running something over costs speed and bumps the hull up
          const lamp = b.kind === KIND.TRUNK && b.max[0] - b.min[0] < 0.3;   // a lamp post (0.14-0.16 m; tree trunks are 0.5): a thin steel tube, not a trunk
          const keep = b.barrel ? 0.95 : b.hay ? (D.crush >= 2 ? 0.93 : 0.8) : lamp ? 0.94 : b.surface === 'pipe' ? 0.9 : b.kind === KIND.TRUNK || b.prop === 'tpole' ? 0.72 : b.kind === KIND.CRATE ? 0.88 : b.kind === KIND.SANDBAG ? (D.crush >= 2 ? 0.9 : 0.7) : 0.62;
          v.vx *= keep; v.vz *= keep;
          if (!b.barrel && !b.hay) v.vy = Math.max(v.vy, lamp ? 0.3 : b.surface === 'pipe' ? 0.5 : b.kind === KIND.TRUNK || b.prop === 'tpole' ? 1.6 : 0.8);
        }
        continue;
      }
      if (d < 1e-6) { dx = cx - (b.min[0] + b.max[0]) / 2; dz = cz - (b.min[2] + b.max[2]) / 2; d = Math.hypot(dx, dz) || 1; }
      const nx = dx / d, nz = dz / d;
      const push = r - Math.min(d, r);
      v.x += nx * push; v.z += nz * push;
      const vn = v.vx * nx + v.vz * nz;
      if (vn < 0) { v.vx -= vn * nx; v.vz -= vn * nz; ev.impact = Math.max(ev.impact, -vn); }
    }
    if (map.trenches?.length && atEdge(map.trenches, v.x + fx * oz, v.z + fz * oz, r + 0.2, edge)) {
      v.x += edge[0] * edge[2]; v.z += edge[1] * edge[2];
      const vn = v.vx * edge[0] + v.vz * edge[1]; if (vn < 0) { v.vx -= vn * edge[0]; v.vz -= vn * edge[1]; }
    }
  }
  // fences (vehicle-only colliders): driving through one smashes it and costs a little speed
  if (map.vehOnly && map.vehOnly.length && Math.abs(speed) > 1.0) {
    for (const id of map.vehOnly) {
      if (!map.alive[id] || (v.crushed && v.crushed.has(id))) continue;
      const b = map.boxes[id];
      if (b.min[0] > v.x + 5 || b.max[0] < v.x - 5 || b.min[2] > v.z + 5 || b.max[2] < v.z - 5 || v.y + 1 < b.min[1] || v.y > b.max[1]) continue;
      let hit = false;
      for (const oz of D.circles) {
        const cx = v.x + fx * oz, cz = v.z + fz * oz;
        if (Math.hypot(cx - clamp(cx, b.min[0], b.max[0]), cz - clamp(cz, b.min[2], b.max[2])) < r * 0.85) { hit = true; break; }
      }
      if (!hit) continue;
      (v.crushed || (v.crushed = new Set())).add(id);
      ev.crush.push(id);
      const keep = D.tracked ? 0.93 : 0.8;
      v.vx *= keep; v.vz *= keep;
      v.vy = Math.max(v.vy, D.tracked ? 0.3 : 0.6);
    }
  }
  { const pb = map.hardBound ?? map.playBound ?? PLAY_BOUND; v.x = clamp(v.x, -pb, pb); v.z = clamp(v.z, -pb, pb); }   // (the level's own size)
}

function stepGround(v, inp, map, dt, env, ev, driven) {
  const D = VDEF[v.type];
  let fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw), rx = Math.cos(v.yaw), rz = -Math.sin(v.yaw);
  let f = v.vx * fx + v.vz * fz, l = v.vx * rx + v.vz * rz;
  const thr = driven ? clamp(inp.mz, -1, 1) : 0, steer = driven ? clamp(-inp.mx, -1, 1) : 0;
  const boost = driven && (inp.buttons & BTN.SPRINT) && thr > 0 ? 1.18 : 1;
  const inWater = v.y < WATER_LEVEL - 0.5;
  // deep snow (a winter biome: map.snowDepth) drags at the wheels and tracks off the ploughed roads: a jeep much
  // slower and sluggish, a tank less so; on a road (or just off its edge) none of it
  const snow = map.snowDepth ? map.snowDepth * smoothstep(ROAD_HALF + 0.4, ROAD_HALF + 2.5, map.roadDist(v.x, v.z)) : 0;
  // a tank climbing a log or a boulder (its hull lifted off the ground by them): slower and sluggish while it's on them
  let climb = 0;
  if (D.tracked && v.onGround) { const g0 = map.groundAt(v.x, v.z, v.y + 0.5); climb = clamp((trackRest(map, v, g0) - g0) / 0.4, 0, 1); }
  const vmax = D.maxSpeed * boost * (inWater ? 0.45 : 1) * (1 - env.wet * D.mudLoss) * (1 - snow * (D.tracked ? 0.25 : 0.45)) * (1 - 0.45 * climb);
  const target = thr >= 0 ? thr * vmax : thr * D.reverse;
  // handbrake (Space, wheeled vehicles): rear wheels lock - no drive, hard drag, little side grip, and the body
  // swings round without dragging its momentum along, so the jeep slides and the tail steps out
  const hb = driven && !D.tracked && (inp.buttons & BTN.JUMP) !== 0;
  if (v.onGround) {
    if (hb) { const a = D.brake * 0.4 * dt; f -= clamp(f, -a, a); }
    else if (thr !== 0) {
      const a = (Math.abs(f) > 0.5 && Math.sign(target) !== Math.sign(f) ? D.brake : D.accel * (1 - snow * (D.tracked ? 0.2 : 0.4)) * (1 - 0.4 * climb)) * dt;
      f += clamp(target - f, -a, a);
    } else f *= Math.exp(-dt * 1.3);
    const L = D.len * 0.5;
    const hf = map.groundAt(v.x + fx * L, v.z + fz * L, v.y + 0.5), hb2 = map.groundAt(v.x - fx * L, v.z - fz * L, v.y + 0.5);
    // parking brake: a slow vehicle with no throttle (parked, or the driver let go) holds on anything but a steep
    // slope instead of creeping downhill forever; the handbrake does the same
    const slopeAcc = ((hf - hb2) / (2 * L)) * 9.8 * 0.5;
    const holding = (hb || thr === 0) && Math.abs(f) < 1.2 && Math.abs(slopeAcc) < 3.5;
    if (holding) { const a = D.brake * 0.5 * dt; f -= clamp(f, -a, a); }
    else f -= slopeAcc * dt;
    l *= Math.exp(-dt * D.grip * (1 - env.wet * 0.45) * (hb ? 0.16 : 1));
    if (holding && Math.abs(l) < 0.4) l = 0;   // no sideways creep while parked
    const steerScale = D.tracked ? 1 : clamp(Math.abs(f) / 4, 0, 1) * (f < -0.2 ? -1 : 1) * (hb ? 1.4 : 1);
    v.yaw = wrapAngle(v.yaw + steer * D.turn * steerScale * dt);
    if (hb) { v.vx = fx * f + rx * l; v.vz = fz * f + rz * l; }       // world velocity keeps its heading: the slide
    fx = -Math.sin(v.yaw); fz = -Math.cos(v.yaw); rx = Math.cos(v.yaw); rz = -Math.sin(v.yaw);
    if (!hb) { v.vx = fx * f + rx * l; v.vz = fz * f + rz * l; }
  }
  v.throttle = thr;
  // wheeled: the ground under the hull is the mean of the front and rear axles (the wheelbase rides over the terrain's
  // facet edges instead of flicking up at each one)
  const axles = (y) => { const ax = -Math.sin(v.yaw) * 1.3, az = -Math.cos(v.yaw) * 1.3; return (map.groundAt(v.x + ax, v.z + az, y) + map.groundAt(v.x - ax, v.z - az, y)) * 0.5; };
  const gBefore = D.tracked ? 0 : axles(v.y + 0.5);   // the ground under the hull before it moves
  v.vy += -18 * dt;
  moveGround(v, map, dt, D, ev, f);
  v.y += v.vy * dt;
  const g = D.tracked ? trackRest(map, v, map.groundAt(v.x, v.z, v.y + 0.5)) : axles(v.y + 0.5);
  if (D.tracked) {   // a tank is heavy and low: it stays on the ground
    if (v.y <= g) { if (v.vy < -9) ev.impact = Math.max(ev.impact, -v.vy * 0.6); v.y = g; v.vy = 0; v.onGround = 1; }
    else if (v.onGround && v.vy <= 0 && v.y - g < 0.35) { v.y = g; v.vy = 0; }
    else v.onGround = 0;
    return;
  }
  // wheeled: the hull moves with the ground under it (gv: how fast that ground rises or falls as the jeep drives over
  // it), so it follows smooth slopes up and down. Where the slope eases off - a crest, a bump - the ground falls away
  // faster than gravity pulls and the jeep leaves it for a moment. Landing hard (relative to the ground) bounces back
  // a little.
  const gv = clamp((g - gBefore) / dt, -14, 7);
  if (v.y <= g) {
    const rel = v.vy - gv;
    if (rel < -9) ev.impact = Math.max(ev.impact, -rel * 0.6);
    v.vy = rel < -3 ? gv - rel * BOUNCE : gv > 0 ? gv * CARRY : gv;
    v.y = g; v.onGround = 1;   // in contact (steering and drive work); airborne once it rises off the ground
  } else if (v.onGround && v.vy <= gv && v.y - g < 0.03) { v.y = g; v.vy = gv; }
  else v.onGround = v.y - g < 0.05 ? 1 : 0;   // skimming the ground (a few cm over a facet edge): the wheels still steer and drive
}

// ---------- boats ----------
// Afloat the hull sits at the surface (WATER_LEVEL): thrust along the keel, water drag, a keel that turns most of the
// sideways slip into forward way (less at speed: it skids out in a hard turn), a rudder that bites with speed (and
// the prop wash: a little turn even from a standstill). The bow rises as it comes onto the plane and settles off it;
// the hull heels into a turn. Where the bottom comes up within the draft it's aground: dragged to a stop, carried
// up on the beach by its own way, and only backing off (or the slope) gets it moving again. Box colliders as a
// ground vehicle's circles - but a bridge's deck high enough overhead is passed under.
const BOAT_HEAD = 1.6;   // headroom it needs under a deck (the console and a standing crew duck)
function stepBoat(v, inp, map, dt, ev, driven) {
  const D = VDEF[VT.BOAT];
  let fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw), rx = Math.cos(v.yaw), rz = -Math.sin(v.yaw);
  let f = v.vx * fx + v.vz * fz, l = v.vx * rx + v.vz * rz;
  const thr = driven ? clamp(inp.mz, -1, 1) : 0, steer = driven ? clamp(-inp.mx, -1, 1) : 0;
  const boost = driven && (inp.buttons & BTN.SPRINT) && thr > 0 ? 1.15 : 1;
  const g0 = map.heightAt(v.x, v.z), gBow = map.heightAt(v.x + fx * D.len * 0.42, v.z + fz * D.len * 0.42);
  const aground = Math.max(g0, gBow) > WATER_LEVEL - D.draft;
  const target = thr >= 0 ? thr * D.maxSpeed * boost : thr * D.reverse;
  if (!aground) {
    f += clamp(target - f, -D.accel * dt * (thr === 0 ? 0.25 : 1), D.accel * dt);
    f *= Math.exp(-dt * 0.12);
    l *= Math.exp(-dt * (2.4 - 1.2 * smoothstep(6, 18, Math.abs(f))));
  } else {
    // run up on the bottom: hard drag; the prop still pulls it off astern (or ahead, if the bow is the deep end)
    const deepAhead = gBow < g0;
    const push = (thr < 0 || deepAhead) && g0 < WATER_LEVEL + 0.1 ? clamp(target - f, -3 * dt, 3 * dt) : 0;   // (while its middle is still in the water)
    f = f * Math.exp(-dt * 2) + push;
    l *= Math.exp(-dt * 5);
  }
  const rudder = (clamp(Math.abs(f) / 7, 0, 1) + (driven && thr !== 0 ? 0.25 : 0)) * (f < -0.3 ? -1 : 1);
  if (!aground || Math.abs(f) > 0.5) v.yaw = wrapAngle(v.yaw + steer * D.turn * rudder * dt);
  fx = -Math.sin(v.yaw); fz = -Math.cos(v.yaw); rx = Math.cos(v.yaw); rz = -Math.sin(v.yaw);
  v.vx = fx * f + rx * l; v.vz = fz * f + rz * l;
  v.throttle = thr;
  // structures: the hull's circles against piers, jetties, rocks and walls (a bridge deck with headroom is skipped)
  const prevX = v.x, prevZ = v.z;
  v.x += v.vx * dt; v.z += v.vz * dt;
  const r = D.radius;
  for (const oz of D.circles) {
    const cx = v.x + fx * oz, cz = v.z + fz * oz;
    for (const b of map.queryBoxes(cx - r, v.y - 0.3, cz - r, cx + r, v.y + 1.2, cz + r, tmp).slice()) {
      if (b.min[1] > v.y + BOAT_HEAD - 0.4 && b.kind === KIND.BRIDGE && !b.pier) continue;   // (overhead: under the deck)
      const [px, pz] = map.nearestXZ ? map.nearestXZ(b, cx, cz, near) : [clamp(cx, b.min[0], b.max[0]), clamp(cz, b.min[2], b.max[2])];   // (a turned building's box: shared/frames.js)
      let dx = cx - px, dz = cz - pz, d = Math.hypot(dx, dz);
      if (d >= r) continue;
      if (d < 1e-6) { dx = cx - (b.min[0] + b.max[0]) / 2; dz = cz - (b.min[2] + b.max[2]) / 2; d = Math.hypot(dx, dz) || 1; }
      const nx = dx / d, nz = dz / d, push = r - Math.min(d, r);
      v.x += nx * push; v.z += nz * push;
      const vn = v.vx * nx + v.vz * nz;
      if (vn < 0) { v.vx -= vn * nx; v.vz -= vn * nz; ev.impact = Math.max(ev.impact, -vn); }
    }
  }
  // dry land: the bow can ride up a beach only as far as the water's edge (a bank or rock stops it dead)
  const gN = map.heightAt(v.x + fx * D.len * 0.5, v.z + fz * D.len * 0.5), gS = map.heightAt(v.x - fx * D.len * 0.5, v.z - fz * D.len * 0.5);
  if (Math.max(gN, gS) > WATER_LEVEL + 0.35) {
    const into = (gN > gS ? 1 : -1) * ((v.x - prevX) * fx + (v.z - prevZ) * fz);
    if (into > 0) { v.x = prevX; v.z = prevZ; ev.impact = Math.max(ev.impact, Math.abs(f) * 0.6); v.vx = v.vz = 0; }
  }
  { const pb = map.hardBound ?? map.playBound ?? PLAY_BOUND; v.x = clamp(v.x, -pb, pb); v.z = clamp(v.z, -pb, pb); }
  // height and attitude: afloat at the surface, or resting on the bottom where it comes up within the draft
  const g = map.heightAt(v.x, v.z), y = Math.max(WATER_LEVEL, g + D.draft);
  v.vy = (y - v.y) / Math.max(dt, 1e-3) * 0.5;
  v.y += (y - v.y) * Math.min(1, dt * 6);
  v.onGround = aground ? 1 : 0;
  const plane = smoothstep(4, 11, f) * (1 - 0.6 * smoothstep(17, 27, f));   // (flatter again at full speed)
  const pitchT = aground ? clamp(Math.atan2(gN - gS, D.len), -0.25, 0.25) : 0.11 * plane + 0.03 * smoothstep(0, 4, f) - 0.02 * smoothstep(0, 3, -f);   // (bow up: positive)
  const rollT = aground ? 0 : clamp(steer * rudder * Math.abs(f) * 0.012, -0.22, 0.22);   // (heeling into the turn: the inside low)
  v.pitch += (pitchT - v.pitch) * Math.min(1, dt * 2.5);
  v.roll += (rollT - v.roll) * Math.min(1, dt * 2.5);
}

// helicopter ceiling (m above the water): the play area peaks at ~44 m, so some 36 m over the highest hill and ~70 m
// over most ground - high enough to clear everything, low enough to stay in the fight
export const HELI_CEILING = 80;
// Fuel (0-1): a full load is HELI_FUEL.time seconds of level flight. It burns whenever a pilot has the rotors turning:
// HELI_FUEL.idle of that rate sitting on the ground or descending, HELI_FUEL.climb of it climbing. It refills on the ground near the crew's own HQ (refill seconds from empty). Run dry, the
// engine dies: the helicopter autorotates down (steerable, slower forward, no climb; holding climb flares the
// descent) and can't lift off again until it's refuelled. A respawned helicopter comes back full.
export const HELI_FUEL = { time: 200, refill: 15, low: 0.2, hqR: 50, idle: 0.35, climb: 1.6 };   // rates: idle (on the ground, or descending), climb
const HULL_ONE = [0];   // (a hull met as one sphere round its middle)
const HELI_FLY = { resp: 0.85, vresp: 2.2, climb: 6.5, strafe: 15, tilt: 3 };   // the AH-9's handling; a VDEF's fly overrides
const FLY_LOADED = {};
// load: the vehicle slung under it (v.load its id; shared/sling.js), stepped with it after its own step
function stepHeli(v, inp, map, dt, ev, driven, load = null) {
  const D = VDEF[v.type], lm = slungMass(load, load && VDEF[load.type]), F = lm ? loadedFly(D.fly || HELI_FLY, lm, FLY_LOADED) : D.fly || HELI_FLY;
  const ceiling = HELI_CEILING - SLING.ceil * lm;
  let tvx = 0, tvz = 0, tvy = 0, tp = 0, tr = 0;
  if (driven) {
    // sitting on its skids the helicopter stays put and the pilot just looks around; it turns toward the view once
    // it's lifting off or in the air
    if (!v.onGround || (inp.buttons & BTN.JUMP)) v.yaw = wrapAngle(v.yaw + clamp(wrapAngle(inp.yaw - v.yaw), -D.turn * dt, D.turn * dt));
    const fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw), rx = Math.cos(v.yaw), rz = -Math.sin(v.yaw);
    const sp = (inp.buttons & BTN.SPRINT ? D.maxSpeed * 1.25 : D.maxSpeed) * (1 - SLING.speed * lm);
    const mz = clamp(inp.mz, -1, 1), mx = clamp(inp.mx, -1, 1);
    tvx = fx * mz * sp + rx * mx * F.strafe; tvz = fz * mz * sp + rz * mx * F.strafe;
    tvy = (inp.buttons & BTN.JUMP ? F.climb : 0) - (inp.buttons & BTN.CROUCH ? 8 : 0);   // climbs slower than it can drop
    if (tvy > 0) tvy *= clamp((ceiling - v.y) / 12, 0, 1);   // thin air: the climb fades over the last 12 m (lower with a load)
    tp = -mz * 0.26; tr = -mx * 0.3;
    const climbing = tvy > 0, sinking = tvy < 0;
    if (v.onGround && tvy <= 0) { tvx = 0; tvz = 0; tp = 0; tr = 0; }
    // the rotors are turning whenever there's a pilot: idling on the ground or letting down costs least, flying level
    // (or hovering) the normal rate, climbing most
    if (v.fuel > 0) v.fuel = Math.max(0, v.fuel - dt / HELI_FUEL.time * (climbing ? HELI_FUEL.climb : sinking || v.onGround ? HELI_FUEL.idle : 1) * (1 + lm));
    else if (!(v.onGround && tvy <= 0)) {   // engine out: autorotation
      tvx *= 0.5; tvz *= 0.5;
      tvy = v.onGround ? 0 : inp.buttons & BTN.JUMP ? -4.5 : -7.5;
    }
  }
  if (v.onGround && v.fuel < 1) {   // on the ground at its own HQ: the bowser tops it up
    const h = map.hqs && map.hqs[v.team];
    if (h && Math.hypot(v.x - h.x, v.z - h.z) < HELI_FUEL.hqR) v.fuel = Math.min(1, v.fuel + dt / HELI_FUEL.refill);
  }
  const k = 1 - Math.exp(-dt * F.resp);
  v.vx += (tvx - v.vx) * k; v.vz += (tvz - v.vz) * k;
  if (driven) v.vy += (tvy - v.vy) * (1 - Math.exp(-dt * F.vresp));
  else { v.vy -= 9.8 * dt; tr = Math.sin(v.y) * 0.2; }
  v.pitch += (tp - v.pitch) * (1 - Math.exp(-dt * F.tilt));
  v.roll += (tr - v.roll) * (1 - Math.exp(-dt * F.tilt));
  v.throttle = driven ? (v.fuel > 0 ? 1 : -1) : 0;   // -1: a pilot aboard but the engine dead (others' rotors stop on the ground)
  v.x += v.vx * dt; v.y += v.vy * dt; v.z += v.vz * dt;
  if (v.y > HELI_CEILING) { v.y = HELI_CEILING; if (v.vy > 0) v.vy = 0; }
  // hull spheres vs structures (one round the middle, or a chain along a long hull: hullSpheres, their z ahead); what's
  // under the skids or wheels (a roof, a wall top) is ground instead, below
  const r = D.radius, hfx = -Math.sin(v.yaw), hfz = -Math.cos(v.yaw);
  let deck = -Infinity;
  for (const oz of D.hullSpheres || HULL_ONE) {
    let sx = v.x + hfx * oz, sz = v.z + hfz * oz;
    const cy = v.y + D.cy;
    const hits = map.queryBoxes(sx - r, cy - r, sz - r, sx + r, cy + r, sz + r, tmp).slice();
    for (const b of hits) {
      // below the skids: only the skids can meet it, so it's something to land on (within the skids' reach), not a wall
      const [qx, qz] = map.nearestXZ ? map.nearestXZ(b, sx, sz, near) : [clamp(sx, b.min[0], b.max[0]), clamp(sz, b.min[2], b.max[2])], t = boxTop(b, qx, qz);
      if (t <= v.y + 0.5) { if (Math.hypot(qx - sx, qz - sz) < 1.2 && t > deck) deck = t; continue; }
      const px = qx, py = clamp(cy, b.min[1], b.max[1]), pz = qz;
      let dx = sx - px, dy = cy - py, dz = sz - pz;
      const d = Math.hypot(dx, dy, dz);
      if (d >= r || d < 1e-6) continue;
      dx /= d; dy /= d; dz /= d;
      v.x += dx * (r - d); v.y += dy * (r - d); v.z += dz * (r - d);
      sx += dx * (r - d); sz += dz * (r - d);   // (the sphere goes with the hull)
      const vn = v.vx * dx + v.vy * dy + v.vz * dz;
      if (vn < 0) { v.vx -= vn * dx; v.vy -= vn * dy; v.vz -= vn * dz; ev.impact = Math.max(ev.impact, -vn); }
    }
  }
  // landed on a roof: on the ground there too (rotors stop); open water is a floor as well - it never flies under it
  // (sitting on it, the server floods it: updateVehicles)
  const g = Math.max(map.groundAt(v.x, v.z, v.y + 0.5), deck, WATER_LEVEL);
  if (v.y <= g) {
    ev.impact = Math.max(ev.impact, -v.vy + Math.abs(v.pitch) * 20);
    v.y = g; if (v.vy < 0) v.vy = 0; v.vx *= 0.9; v.vz *= 0.9; v.onGround = 1;
  } else v.onGround = v.y - g < 0.05 ? 1 : 0;
  { const pb = map.hardBound ?? map.playBound ?? PLAY_BOUND; v.x = clamp(v.x, -pb, pb); v.z = clamp(v.z, -pb, pb); }   // (the level's own size)
  if (load) stepSling(v, load, map, dt, ev, VDEF[load.type]);   // its load swings under it, and pulls on it
}

// A strike round's bomber (VT.BOMBER): an arcade flight model, heavy and wide-turning. Always flying: its speed between
// PLANE.min and PLANE.max by the throttle (forward / back move it; v.throttle 0..1), its heading turned toward the
// view no faster than its speed over PLANE.R allows (banked into the turn as far as it turns), climbing and diving
// on JUMP / CROUCH (a climb costs speed, a dive gains it). Nobody at the controls, it holds its heading and sinks.
// Near the air zone's edge (STRIKE.air) it turns back toward the middle by itself, and it never leaves the zone. It
// meets the ground, the water, anything built or the ceiling: the ground and what's built wreck it (ev.impact, the
// server's afterVehicleStep). Its bombs' clocks (seat 0's: the load is shared) run here, once a tick.
export const PLANE = { min: 36, max: 58, accel: 3.5, R: 190, bank: 0.75, climb: 8, dive: 13, ceil: 340, edge: 110, trade: 0.35 };
function stepPlane(v, inp, map, dt, ev, driven) {
  const P = PLANE, A = STRIKE.air, st = v.w[0], W = VW[VDEF[v.type].seats[0].w];
  if (st.cd > 0) st.cd -= dt;
  if (st.reload > 0) { st.reload -= dt; if (st.reload <= 0) { st.reload = 0; st.mag = W.mag; } }
  let sp = Math.hypot(v.vx, v.vz);
  if (sp < P.min * 0.5) sp = P.min;
  let want = v.yaw, tvy = -4;
  if (driven) {
    v.throttle = clamp(v.throttle + clamp(inp.mz, -1, 1) * dt * 0.45, 0, 1);
    want = inp.yaw;
    tvy = (inp.buttons & BTN.JUMP ? P.climb : 0) - (inp.buttons & BTN.CROUCH ? P.dive : 0);
  }
  // the edge of the zone: heading out, it turns for the middle
  const fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw);
  if ((Math.abs(v.x) > A - P.edge || Math.abs(v.z) > A - P.edge) && fx * v.x + fz * v.z > -0.3 * Math.hypot(v.x, v.z)) want = Math.atan2(v.x, v.z);
  const rate = sp / P.R, yr = clamp(wrapAngle(want - v.yaw) * 1.4, -1, 1) * rate;
  v.yaw = wrapAngle(v.yaw + yr * dt);
  v.roll += (yr / rate * P.bank - v.roll) * (1 - Math.exp(-dt * 1.8));
  if (v.y > P.ceil && tvy > 0) tvy = 0;
  v.vy += (tvy - v.vy) * (1 - Math.exp(-dt * 0.9));
  const target = P.min + (P.max - P.min) * v.throttle - v.vy * P.trade * 2;
  sp += clamp(target - sp, -P.accel * dt, P.accel * dt);
  sp = clamp(sp, P.min * 0.8, P.max * 1.25);
  v.vx = -Math.sin(v.yaw) * sp; v.vz = -Math.cos(v.yaw) * sp;
  v.pitch = Math.atan2(v.vy, sp);
  v.x += v.vx * dt; v.y += v.vy * dt; v.z += v.vz * dt;
  if (v.y > P.ceil + 20) { v.y = P.ceil + 20; if (v.vy > 0) v.vy = 0; }
  v.x = clamp(v.x, -A, A); v.z = clamp(v.z, -A, A);
  // what it flies into: the ground (or the sea), or anything built round its fuselage
  const g = Math.max(map.groundAt ? map.groundAt(v.x, v.z, v.y) : map.heightAt(v.x, v.z), WATER_LEVEL);
  v.onGround = 0;
  if (v.y - 1.2 <= g) { ev.impact = Math.max(ev.impact, 99); v.y = g + 1.2; if (v.vy < 0) v.vy = 0; v.onGround = 1; }
  else if (v.y - g < 40) {
    const r = VDEF[v.type].radius;
    for (const b of map.queryBoxes(v.x - r, v.y - r, v.z - r, v.x + r, v.y + r, v.z + r, tmp)) if (map.alive[b.id]) { ev.impact = Math.max(ev.impact, 99); break; }
  }
}

// Where a bomb let go now would land (the bombsight's mark, the bots' release): from the bay with the plane's way on
// it, falling as the server steps it (VW 7: gravity only), to the ground or the water -> out [x, y, z, seconds]
export function bombFall(v, map, out = [0, 0, 0, 0]) {
  const W = VW[7], m = seatMuzzle(v, 0, 0, 0, [0, 0, 0]), h = 1 / 30;
  let x = m[0], y = m[1], z = m[2], vy = v.vy, t = 0;
  while (t < W.life) {
    vy += W.gravity * h; x += v.vx * h; y += vy * h; z += v.vz * h; t += h;
    const g = Math.max(map.heightAt(x, z), WATER_LEVEL);
    if (y <= g) { out[0] = x; out[1] = g; out[2] = z; out[3] = t; return out; }
  }
  out[0] = x; out[1] = y; out[2] = z; out[3] = t;
  return out;
}

// A parked ground vehicle (tank, jeep) is solid to a soldier on foot, and that's predicted, so both sides must work
// it out alike (the server's findParked takes only ground vehicles, so an emplacement - HMG nest, TOW - is walked
// through on both: pushing out of one here alone had the client fight the server at every nest): right after each input's stepPlayer (never once a tick: a tick can hold two inputs or none), from
// the vehicle's pose as the snapshot carries it (wirePose on the server, the newest snapshot's on the client). One
// that's moving is the server's alone (updateVehicles): the client only knows where it was.
const PARKED_SPEED = 0.5;   // m/s
const PARKED_REACH = 6;     // m from its middle: past any hull
export const isParked = (pose) => pose.vx * pose.vx + pose.vz * pose.vz < PARKED_SPEED * PARKED_SPEED;
// what a client reads of a vehicle in a snapshot (broadcast in game.js, onSnapshot in main.js), to the bit
export function wirePose(v) {
  const i16 = (x) => (Math.max(-32768, Math.min(32767, Math.round(x * 64))) + 0) / 64;   // (+ 0: the wire has no -0)
  const turn = Math.max(0, Math.min(65535, (((wrapAngle(v.yaw) + Math.PI) / (Math.PI * 2)) * 65535) | 0));
  return { type: v.type, alive: v.alive, x: i16(v.x), y: i16(v.y), z: i16(v.z), yaw: (turn / 65535) * Math.PI * 2 - Math.PI, vx: i16(v.vx), vz: i16(v.vz) };
}
// Out to the nearest point outside the hull's circles, taken together: once out, a second push does nothing (going
// out of one circle at a time could land inside the next, and the two sides would push a different number of times).
export function parkedPush(s, pose) {
  if (Math.abs(s.x - pose.x) >= PARKED_REACH || Math.abs(s.z - pose.z) >= PARKED_REACH) return false;   // (asked for every input: distance first)
  if (!pose.alive || !VDEF[pose.type].ground || s.veh >= 0 || Math.abs(s.y - pose.y) > 2.5 || !isParked(pose)) return false;
  const D = VDEF[pose.type], C = D.circles, R = D.radius + PLAYER.radius;
  const fx = -Math.sin(pose.yaw), fz = -Math.cos(pose.yaw), rx = -fz, rz = fx;
  const ox = s.x - pose.x, oz = s.z - pose.z, lx = ox * rx + oz * rz, lz = ox * fx + oz * fz;
  let i = 0;
  for (let k = 1; k < C.length; k++) if (Math.abs(lz - C[k]) < Math.abs(lz - C[i])) i = k;   // the nearest circle is the deepest
  const dz = lz - C[i], d = Math.hypot(lx, dz);
  if (d >= R - 1e-9) return false;
  let nx = d > 1e-6 ? lx * R / d : R, nz = d > 1e-6 ? dz * R / d : 0;
  const next = C[i + Math.sign(nz)];
  if (nz && next !== undefined) {
    const mid = Math.abs(next - C[i]) / 2;
    if (Math.abs(nz) > mid && mid < R) { nx = (lx < 0 ? -1 : 1) * Math.sqrt(R * R - mid * mid); nz = Math.sign(nz) * mid; }   // the notch between two circles
  }
  const mx = nx - lx, mz = C[i] + nz - lz;
  s.x += rx * mx + fx * mz; s.z += rz * mx + fz * mz;
  return true;
}

// A helicopter sitting on its skids is solid: a soldier on foot (s) is pushed out of its fuselage (the hull box at
// its real heading) the shortest way. The server does it for everyone, the client for its own predicted soldier, so
// walking into one doesn't rubber-band. Returns true if s was moved.
export function heliPush(s, v, radius = 0.35, height = 1.8) {
  if (!isHeli(v.type) || !v.alive || !v.onGround) return false;
  const D = VDEF[v.type];
  if (s.y > v.y + D.cy + D.half[1] - 0.3 || s.y + height < v.y) return false;
  const fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw), rx = Math.cos(v.yaw), rz = -Math.sin(v.yaw);
  const dx = s.x - v.x, dz = s.z - v.z, lx = dx * rx + dz * rz, lz = dx * fx + dz * fz;
  const ox = D.half[0] + radius - Math.abs(lx), oz = D.half[2] + radius - Math.abs(lz);
  if (ox <= 0 || oz <= 0) return false;
  if (ox < oz) pushOff(s, rx, rz, Math.sign(lx || 1) * ox); else pushOff(s, fx, fz, Math.sign(lz || 1) * oz);
  return true;
}

// A patrol boat's hull is solid to soldiers on foot, and its deck can be walked on: someone over the deck at about
// deck height stands on it (stepping down from a jetty, or up over the collar) and rides along as it moves; anyone
// lower - swimming, wading - is pushed out of the hull the shortest way. The server does it for everyone, the client
// for its own predicted soldier (as heliPush). dt: the tick, for riding along. Returns true if s was moved.
export const BOAT_DECK = 0.47;
export function boatSolid(s, v, radius = 0.35, height = 1.8, dt = 0) {
  if (v.type !== VT.BOAT || !v.alive || s.veh >= 0) return false;
  if (s.y > v.y + 2.6 || s.y + height < v.y - 0.5) return false;
  const fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw), rx = Math.cos(v.yaw), rz = -Math.sin(v.yaw);
  const dx = s.x - v.x, dz = s.z - v.z, lx = dx * rx + dz * rz, lz = dx * fx + dz * fz;
  const hw = 1.36 * clamp((4.0 - lz) / 2.2, 0.12, 1);   // the beam over the collar, narrowing to the bow
  const ox = hw + radius - Math.abs(lx), ozF = 4.0 + radius - lz, ozA = 3.9 + radius + lz;
  if (ox <= 0 || ozF <= 0 || ozA <= 0) return false;
  const deck = v.y + BOAT_DECK;
  if (s.y >= deck - 0.55) {   // aboard (or stepping aboard): the deck carries him
    if (Math.abs(lx) > hw || lz > 4.0 || lz < -3.9) return false;   // (his edge over the side: not yet on it)
    if (s.y > deck + 0.06 && s.vy > 0) return false;   // jumping
    if (s.y > deck + 0.3) return false;                // still falling onto it
    s.y = deck; if (s.vy < 0) s.vy = 0; s.onGround = 1;
    s.x += (v.vx || 0) * dt; s.z += (v.vz || 0) * dt;
    return true;
  }
  if (ox < Math.min(ozF, ozA)) pushOff(s, rx, rz, Math.sign(lx || 1) * ox); else pushOff(s, fx, fz, ozF < ozA ? ozF : -ozA);
  return true;
}

// Seat weapon state machine (aiming, cooldown, heat, magazines)
export function stepSeat(v, seat, inp, dt, ev) {
  const S = VDEF[v.type].seats[seat];
  // (the bombs: one load for the pilot and the bombardier - seat 0's - whose clocks stepPlane runs, once a tick)
  const shared = !!(S && S.w >= 0 && VW[S.w].shared), st = shared ? v.w[0] : v.w[seat];
  if (!shared && st.cd > 0) st.cd -= dt;
  if (!S || S.w < 0) return ev;
  const W = VW[S.w];
  const T = VDEF[v.type].turret;
  if (T && seat === T.seat) {   // the turret follows the view at its own pace, within its limits (and arc)
    let want = inp.yaw;
    if (T.arc) want = wrapAngle(v.yaw + clamp(wrapAngle(inp.yaw - v.yaw), -T.arc, T.arc));
    v.turret = wrapAngle(v.turret + clamp(wrapAngle(want - v.turret), -T.rate * dt, T.rate * dt));
    v.gun += clamp(clamp(inp.pitch, T.minPitch, T.maxPitch) - v.gun, -T.pitchRate * dt, T.pitchRate * dt);
  }
  const fire = (inp.buttons & BTN.FIRE) !== 0 && !(VDEF[v.type].rail && T && seat === T.seat && wagonGunMasked(v));   // (the inner wagon's 30 mm, laid over the outer wagon: held)
  // heat: builds while the trigger is held (~3 s of fire overheats), bleeds off when released;
  // overheating locks the gun while the barrel cools all the way back down
  if (W.heat) {
    if (st.lock > 0) { st.lock = Math.max(0, st.lock - dt); st.heat = st.lock / W.lock; }
    else if (!fire) st.heat = Math.max(0, st.heat - W.cool * dt);
  }
  if (W.mag && st.reload > 0 && !shared) { st.reload -= dt; if (st.reload <= 0) { st.reload = 0; st.mag = W.mag; } }
  if (fire && st.cd <= 0 && !(st.lock > 0) && !(W.mag && st.reload > 0)) {
    st.cd += W.interval;
    if (st.cd < 0) st.cd = W.interval * 0.5;
    if (W.heat) { st.heat += W.heat; if (st.heat >= 1) { st.heat = 1; st.lock = W.lock; } }
    if (W.mag) { st.mag--; if (st.mag <= 0) st.reload = W.reload; }
    st.alt ^= 1;
    ev.fired = S.w; ev.seat = seat;
  }
  if (!fire && st.cd < 0) st.cd = 0;
  return ev;
}

export function newVehEvent() { return { fired: -1, seat: 0, crush: [], impact: 0, loadImpact: 0 }; }

// Driver step: physics + driver weapon. env = { wet }
// load: the vehicle a transport carries (v.load its id), for stepHeli to swing under it; a vehicle that is slung
// (v.slung >= 0) isn't moved by its own step - its carrier's moves it - but its gun still lays and fires
export function stepVehicle(v, inp, map, dt, env, ev = newVehEvent(), load = null) {
  if (!v.alive) return ev;
  const driven = inp !== null;
  const i = inp || NEUTRAL;
  if (v.slung >= 0) { if (driven) stepSeat(v, 0, i, dt, ev); return ev; }
  if (VDEF[v.type].cable) { gondolaPlace(v, map, dt); return ev; }
  if (VDEF[v.type].rail) { trainPlace(v, map, dt); if (driven) stepSeat(v, 0, i, dt, ev); return ev; }   // (the armoured train: shared/train.js; seat 0 lays a wagon's gun)
  if (VDEF[v.type].fixed) { v.vx = v.vy = v.vz = 0; v.onGround = 1; v.throttle = 0; }   // (an emplacement: only its gun moves)
  else if (VDEF[v.type].ground) stepGround(v, i, map, dt, env, ev, driven);
  else if (VDEF[v.type].boat) stepBoat(v, i, map, dt, ev, driven);
  else if (VDEF[v.type].plane) stepPlane(v, i, map, dt, ev, driven);
  else stepHeli(v, i, map, dt, ev, driven, v.load >= 0 && load && load.id === v.load && load.alive ? load : null);
  if (driven) stepSeat(v, 0, i, dt, ev);
  return ev;
}
