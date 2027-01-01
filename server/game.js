// Authoritative game simulation: conquest rules, infantry + vehicles, hit detection with lag
// compensation, projectiles, destruction, terrain deformation, environment, snapshots & events.
import {
  TICK_RATE, DT, SNAPSHOT_EVERY, MAX_PLAYERS, DEFAULT_PLAYERS, LAG_COMP_MAX_TICKS, HISTORY_TICKS, START_TICKETS,
  RESPAWN_TIME, ROUND_END_TIME, PLAYER, WEAPONS, LOADOUTS, primaryFor, weaponIn, attByte, GRENADE, PROJ, FLAG, PROTOCOL_VERSION, BTN, BOOM, KW, CLASS, ABILITY, KIT, SMOKE, MINE, GADGETS, CHUTE, AID, SQUAD_SPAWN, SQUAD_SIZE, SQUAD_NAMES, CALLOUT, SPOT, ORDER, BEACON, BEACON_SPAWN, PASS, AIRDROP_SPAWN, AIRSHIP_SPAWN, SHIP_JUMP, TRAIN_SPAWN, BOMBER_SPAWN, SURFACE, MEDALS, MEDAL_MVP, newStats, TEAM_NAMES,
  BONUS, STRIKE,
  KW_NAMES
} from '../shared/constants.js';
import { WATER_LEVEL, supportCosts, damageBoxesInRadius, damageBox, destroyBox, settleStructures, resetMap, deformCrater, KIND, impactSurface, TOWER, towerFallDir, toppleTower, landTower, doorAt, doorAway, doorMid, doorUsable, setDoor, TOWER_TICKETS, rayLamp, lampHead } from '../shared/map.js';
import { passPath, rampAt, jumpTime } from '../shared/flyover.js';
import { airshipCourse, airshipAt, shipOver, shipWait, shipDoor } from '../shared/airship.js';
import { carrierAt, carrierCourses } from '../shared/carrier.js';
import { cleanDevice } from '../shared/device.js';
import {
  createPlayerState, resetLoadout, stepPlayer, shotDirection, shotSeed, pelletDirection, rayPlayer, weaponDamage, eyeHeight, playerHeight, stanceOf, inWire, WIRE, eyePos, leanShift
} from '../shared/sim.js';
import {
  VT, VW, VDEF, SEATS_MAX, CARGO_ID, isHeli, isPlane, isAir, PLANE, createVehicle, stepVehicle, gondolaCycle, gondolaPlace, stepSeat, newVehEvent, seatWorld, seatMuzzle, seatAim, shotSpread,
  rayVehicle, distToVehicle, groundTilt, toWorld, writeVehFull, heliPush, boatSolid, parkedPush, isParked, wirePose,
  entryOf
} from '../shared/vehicles.js';
import { extraVehicleSpawns } from '../shared/vehicle-spots.js';
import { attackerFor, placeholderTargets, integrityOf, bombPoint, stickPoints, boxVolume, strikeLevel } from './strike.js';
import { trainStart, trainStep, trainPlace, trainSolid, standsOnCar, railCut, TRAIN_CARS, TRAIN } from '../shared/train.js';
import { SLING, liftY, stepFall, containerUnder } from '../shared/sling.js';
import { toLocalX, toLocalZ } from '../shared/frames.js';
import { around, clearOfVehicles, frontYaw, lookOut } from '../shared/lookout.js';
import { C, S, E, HIT, HELLO_FLAG, Writer, Reader, readInput, readHello, writeSelf, writeEnv, readLongStr, writePlacement } from '../shared/protocol.js';
import { clamp, dirFromAngles, wrapAngle, mulberry32, rayAABB } from '../fieldkit/core/math.js';
import { EventQueue, SnapshotSession, createNetStats } from '../fieldkit/server/session.js';
import { BotBrain } from './bots.js';
import { runCommand } from './commands.js';
import { Environment } from './environment.js';
import { Wildfire, FIRE } from './wildfire.js';
import { Barrels } from './barrels.js';
import { BARREL } from '../shared/barrels.js';
import { BASE_MAPS, levelDefinition, parseLevelKey, isSavedMap, isOwnMap } from '../shared/levels.js';
import { MapStore } from './map-store.js';
import { biome } from '../shared/biomes.js';
import { SKIRT, outsideCombat } from '../shared/skirt.js';

const MAX_SPECTATORS = 32;
// what a player's page picks its place up again by: 96 random bits (globalThis.crypto: Node's and a browser's alike)
const newToken = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(12)))).replace(/\+/g, '-').replace(/\//g, '_');
// Message flood guard, a token bucket per connection: MSG_RATE a second, saving up to MSG_BURST. A client sends about
// 85 a second (inputs once a frame, snapshot confirmations, pings); a phone whose Wi-Fi uplink stalls for a few
// seconds (say while it downloads the next map at round end) delivers that backlog at once, which a flat 200 per
// clock second kicked. A real flood is still cut off within seconds.
const MSG_RATE = 200, MSG_BURST = 1000;
const OFFER_SECS = 20;
const HELI_CRASH = { hurt: 6, wreck: 14 };   // m/s into the ground (or water), nobody flying it: from hurt it's damaged (more the harder), from wreck (a ~10 m drop) it blows up
const VOTE = { options: 3, closeAt: 5 };   // the next-map vote: up to this many maps, closed this many seconds before the round-end card ends   // a player offered match command has this long to answer
// spawning: keep this far from enemies (m) and out of sight of those within `seen`; a squadmate is only spawnable
// with no enemy within mateNear and none within mateSeen able to see them
const SPAWN_SAFE = { near: 25, seen: 110, mateNear: 20, mateSeen: 60, view: 120, views: 12 };   // (view: what an open view is worth to a player, in metres from the nearest enemy; one enemy who sees the spot costs 100)
const NEUTRAL_INPUT = { seq: 0, buttons: 0, yaw: 0, pitch: 0, mx: 0, mz: 0, weapon: 0, renderTick: 0 };
export const BOT_NAMES = ['Viper', 'Rook', 'Atlas', 'Kestrel', 'Nomad', 'Grim', 'Hex', 'Echo', 'Talon', 'Mako', 'Brick', 'Saber',
  'Jinx', 'Onyx', 'Raven', 'Dune', 'Flint', 'Ghost', 'Bishop', 'Cobra', 'Sparrow', 'Lynx', 'Vega', 'Wolf', 'Zulu', 'Rex',
  'Kilo', 'Ozzy', 'Pike', 'Quill', 'Shade', 'Torch'];
const RIFLE_VS_VEH = [0.5, 6, 4, 0, 4, 1, 0.6, 4, 5, 5, 0, 0, 2, 0.6, 0.3, 0]; // rifle bullet damage per vehicle type (VT order; a type missing here had made a hit's damage NaN: test/strike.test.js checks every type has one)
const VHIST = 8; // tick, x, y, z, yaw, turret, pitch, roll (the hull's tilt: hullTilt)
const lsTmp = [0, 0, 0], NO_LEAN = [0, 0, 0], eyeTmp = [0, 0, 0], pelletTmp = [0, 0, 0], guideM = [0, 0, 0], guideA = [0, 0, 0];
const PHIST = 8; // a soldier's: tick, x, y, z, stance, alive, lean, yaw

// generated battlefields kept above the seed ceiling (SEED_MAX) because they're liked: 1337, the first default map
export const KEPT_SEEDS = new Set([1337]);

const SESSION_TYPES = { events: S.EVENTS, snapshot: S.SNAPSHOT, delta: S.DELTA };

class Player {
  constructor(id, name, team, token) {
    this.id = id; this.name = name; this.team = team; this.token = token;
    this.conn = null; this.bot = null;
    this.ready = false;   // its client has this map (C.MAP): until then it's sent no world and says nothing about one
    this.skipEvents = null;   // queued world events its WELCOME already held (sendWelcome)
    this.s = createPlayerState();
    this.health = 0; this.lastDamageTick = -9999; this.respawnTick = 0; this.spawnChoice = -1;
    this.cls = CLASS.RIFLEMAN; this.deathTick = -9999; this.deathPos = null; this.healAcc = 0;
    this.kitReady = 0; this.repairing = -1; this.repairAcc = 0; this.aidHeal = 0;   // (class gadgets: updateAbilities, throwKit)
    this.inputs = []; this.lastSeq = 0; this.lastQueuedSeq = 0; this.tokens = 4; this.idleTicks = 0;
    this.lastInput = { ...NEUTRAL_INPUT };
    this.prevButtons = 0;
    this.hist = new Float32Array(HISTORY_TICKS * PHIST);
    this.kills = 0; this.deaths = 0; this.score = 0; this.ping = 0;
    this.st = newStats(); this.medals = 0;   // the round's stats and medals (MEDALS: stat / checkMedals)
    this.lastFireTick = -9999; this.disconnectedAt = 0; this.safeFall = false;
    this.events = new EventQueue(256);   // events for this player alone (fieldkit/server/session.js)
    this.msgBudget = MSG_BURST; this.chatBudget = 3;
    this.joinedAt = Date.now(); this.ip = '';   // (the match commander's queue goes by join order)
    this.heardAt = Date.now();   // the last message from its client (Game.dropSilent)
    this.pid = '';   // the player's profile (server/profiles.js): its public key, proven at the join; '' for none
    this.level = 0;  // their level on this server (shared/ranks.js; server/lobby.js levelOf), 0 for none: in the roster
    this.lastActive = Date.now();   // the last time this human did anything: moved, aimed, pressed, deployed, wrote (IDLE)
    this.playMs = 0;   // the time they've played here: in a round, alive or active within IDLE.play (the play history counts it)
  }
  get alive() { return this.s.alive === 1; }
}

export const START_COUNTDOWN = 5;   // s from the commander's START to the battle (the match lobby)
// the armoured train's cars (shared/train.js), after every other vehicle: wagon, wagon, locomotive on each railway
function trainSpawns(map) {
  const out = [];
  (map.railways || []).forEach((rw, line) => TRAIN_CARS.forEach((type, car) => out.push({ type, team: 0, x: rw.pts[0][0], z: rw.pts[0][2], yaw: 0, line, car })));
  return out;
}
const VT_KEY = Object.fromEntries(Object.entries(VT).map(([name, type]) => [type, name.toLowerCase()]));   // a vehicle type's name in levels.js
const VMASS = [6, 1, 2, 2, 2, 4.5, 6, 2.5, 50, 50, 50, 50, 8, 50, 50, 3];   // relative mass for shoving, by VT (an emplacement doesn't shift)

const AWAY_GRACE = 30000;   // ms a human whose connection dropped keeps their place for (a reload resumes it)
// ms a socket that has the map may go without a message of the game's own (its client pings every second and
// confirms every snapshot) before it's let go as dropped. The socket's own liveness pings aren't enough: a phone's
// browser answers them from its network process with the page suspended (screen locked, app in the background), so
// a phone left on the game had stayed in its match - and in the play history - all night.
const SILENT_MS = 45000;

// A human whose page stays awake but who does nothing - a phone left on the deploy screen, a tab in view that nobody
// touches - keeps pinging and confirming snapshots, so dropSilent never lets them go. So what counts is what they do
// (p.lastActive): their play time (p.playMs, the play history's hours) runs only while they're alive or did something
// within `play` ms, and after `afk` ms of nothing in a round they're taken out of the match (a match lobby waiting for
// its start, and the round-end card, don't count).
export const IDLE = { play: 60000, afk: 300000 };

// the carriers' solid parts in the hull's frame (build_carrier: the hull, its bow narrower, the flight deck, the island)
const CARRIER_SOLID = [[-20, -11, -120, 20, 18.5, 148], [-12, -8, -150, 12, 18.5, -120], [-41, 17.2, -159, 36, 19.6, 153], [26, 19.6, 6, 35, 62, 41]];
const NO_BOXES = [], carrierPose = {}, carrierN = [0, 0, 0], shotN = [0, 0, 0];

export { RIFLE_VS_VEH, VMASS };   // (for test/strike.test.js: every vehicle type has one)
export class Game {
  constructor({ seed = 1337, seeds = null, level, levels, mapRotation = false, maxPlayers = DEFAULT_PLAYERS, bots = 12, botFill = false, log = console.log, dayMinutes = 24, startHour = 15.5, weather = 'dynamic', botDifficulty = 0.25, seedMax = 0, savedMaps = new Map(), maps = null, botsFixed = false, roundsToWin = 0, waitForStart = false, airdrop = false, ferry = false, mode = 'conquest' } = {}) {
    // seedMax (SEED_MAX on the server: 100 unless set): generated maps are seeds 1..seedMax, so the pool of
    // battlefields stays one that can be known and looked after; 0 = any seed. The rotation the server makes up for
    // itself stays inside it, and a seed above it is refused (the start, SEEDS / LEVELS, the commander's map command).
    this.seedMax = seedMax > 0 ? Math.floor(seedMax) : 0;
    const fold = (n) => (this.seedMax ? ((n - 1) % this.seedMax) + 1 : n >>> 0);
    this.savedMaps = savedMaps;   // key -> a saved map, checked (server/library.js)
    const first = this.levelInfo(level ?? levels?.[0] ?? seed);
    const rotation = levels?.length ? levels : seeds?.length ? seeds : [first.key, ...BASE_MAPS.map((l) => l.key), fold(seed + 4211), fold(seed + 9173), fold(seed + 15017)];
    for (const key of [first.key, ...rotation]) if (!this.levelAllowed(key) && !isSavedMap(parseLevelKey(key))) throw new Error(`battlefield ${key}: seeds go up to ${this.seedMax} (SEED_MAX)`);
    this.levels = [...new Set(rotation.map((key) => this.levelInfo(key).key))];
    this.levelIndex = this.levels.indexOf(first.key);
    this.pendingLevel = null;
    this.round = 1;
    this.mapRotation = mapRotation;
    this.maxPlayers = Math.min(maxPlayers, MAX_PLAYERS);
    this.botsBase = bots; this.botFill = botFill;
    this.ferry = ferry;   // bots ferrying vehicles to the front on the HC-40's sling (server/bots.js planFerry; FERRY=0 on the server turns it off; off by default so tests keep their timings)
    this.shipNext = [0, 0];   // (when the next of each side may leave the airship's cabin: spawn)
    this.airdrop = airdrop;   // the transport planes' pass at each round's start (startPasses; AIRDROP=0 on the server turns it off; off by default so tests keep their timings)
    this.botsFixed = botsFixed;
    this.mode = mode === 'strike' ? 'strike' : 'conquest';   // strike: docs/strike-plan.md (player-made matches only); this.strike its round's state (startStrike)
    this.strike = null;
    // a player-made match's series (server/rules.js): rounds won per team; the first to roundsToWin wins the match,
    // and after its card the match is over (onMatchOver: the lobby ends it). 0: no series (house matches, tests)
    this.roundsToWin = Math.max(0, Math.min(5, roundsToWin | 0));
    this.series = [0, 0]; this.matchWinner = -1; this.onMatchOver = null; this.matchDone = false;
    this.onSession = null;   // (kind 'join' | 'away' | 'back' | 'team' | 'leave', player, why): a human's play session (server/history.js, wired by the lobby)
    this.levelOf = null;        // (player) -> their level (server/lobby.js), set at the join
    this.onFriend = null;       // (player or viewer, JSON): an act about friends (server/friends.js, wired by the lobby)
    this.onProfileDoc = null;   // (player, JSON): a profile's document changed (server/profiles.js saveDoc, wired by the lobby)
    this.onRound = null;     // (kind 'start' | 'end' | 'close', info): the rounds played (server/history.js; 'end': { winner, tickets, why })
    // the match commander (server/commands.js; player-made matches only: the lobby sets commandable and matchHooks)
    this.commandable = false; this.commander = -1; this.commandOffer = null; this.handoverDue = false; this.commanderLeft = null;
    this.matchHooks = null; this.heavyAt = 0;
    this.vote = null;   // the next-map vote on the round-end card: { options: [level keys], votes: Map(player id -> option), open }
    this.bans = { tokens: new Set(), ips: new Map(), pids: new Set() };   // kicked by the commander: the token and profile for the match's life, the address a while   // a match's own bot count (server/rules.js): that many bots whoever joins, until the match is full
    this.mutedPids = new Set();   // muted profiles: a rejoin is still muted
    this.squadSeq = 0;   // (assignSquad: who came to their squad first)
    this.kept = new Map();   // profile -> the round so far of a human who left it ({ score, kills, deaths, st, medals, team, squad }): back in the same round, they pick it up (attach)
    this.botDifficulty = Math.max(0, Math.min(1, botDifficulty));
    this.log = log;
    this.maps = maps || new MapStore();   // what this server built, as the clients get it (server/map-store.js; the server's own, server/maps.js, one for every match: server/lobby.js)
    this.loadMap(first.key);
    this.useRules(first);
    this.botTarget = this.levelBots();
    this.spawnDeaths = new Map();
    this.env = new Environment({ dayMinutes, startHour, weather });
    this.env.dry = !!biome(this.map.biome).sand;   // the desert: storms bring sand, not rain (wet stays 0)
    supportCosts(this.map);   // build the structural support graph on the intact map, before the first blast takes blocks out of it
    this.envPhys = this.env.physics();
    this.tick = 0; this.battleTick = 0;   // (battleTick: when this round's battle began)
    this.lastTickTime = performance.now();
    this.players = new Map();
    this.spectators = new Set();   // title-screen viewers: snapshots and world events only, not in the battle
    this.projectiles = [];
    this.smokes = [];   // smoke grenades' clouds: { x, y, z, t0 } (smokeRadius, smokeBlocks)
    this.projId = 1;
    this.flags = this.map.flags.map(() => ({ owner: -1, cap: 0 })); this.holds = (this.map.railways || []).map(() => ({ owner: -1, cap: 0 }));   // (holds: the armoured train on each railway, held as a flag is)
    this.tickets = [this.startTickets, this.startTickets];
    this.bleedAcc = 0;
    this.startStrike();
    // phase: 0 playing, 1 the round-end card, 2 the match lobby - a player-made match waits there until its commander
    // starts it (no bots, no spawning, nothing counted; phaseTimer > 0: the START_COUNTDOWN running), then plays
    this.started = !waitForStart;
    this.phase = this.started ? 0 : 2;
    this.phaseTimer = 0;
    this.winner = -1;
    this.destroyed = []; this.railFix = new Map();   // (railFix: a cut piece of track's id -> how far it's mended, mendRail)
    this.lampsBroken = new Set();   // indices into map.lamps whose glass a shot or a blast broke (dark until the round ends)
    this.wildfire = new Wildfire(this.map);   // trees and bushes lightning set alight, and the fire spreading (server/wildfire.js)
    this.barrels = new Barrels(this.map);   // the red barrels: fuel drums, and those burning (server/barrels.js)
    this.wildfire.onIgnite = (it) => this.evAll().u8(E.BURN).u8(it.kind | 2).u16(it.i).u8(it.dur);
    this.wildfire.onBurnt = (it) => this.evAll().u8(E.BURN).u8(it.kind | 4).u16(it.i).u8(it.dur);
    this.cargo = []; this.looseCheck = false;   // (the containers aloft: liftBox)
    this.trains = null; this.vehicles = [...this.map.vehicleSpawns, ...extraVehicleSpawns(this.map), ...trainSpawns(this.map)].map((sp, i) => this.makeVehicle(i, sp));   // (the map's own, then the newer ones the server places: vehicle-spots.js; then the armoured train's cars, shared/train.js)
    this.events = new EventQueue(1024);   // events for everyone
    this.passes = [];   // the transport planes' passes under way or mustering (startPasses, callPass): { team, tick0, path, next }
    if (this.started) this.startPasses();
    this.parked = []; this.parkedIds = new Uint8Array(256);   // this tick's parked tanks and jeeps (findParked)
    this.common = new Writer(4096);
    this.stats = createNetStats();
    this.balanceBots();
  }

  get seed() { return this.map.seed; }
  // generation happens here and nowhere else in a game: clients play on this map's file, never on one of their own
  loadMap(key, round = this.round) {
    const level = this.levelFor(key, round), { map, file } = level.bytes ? this.maps.open(level.bytes) : this.maps.build(level);
    this.maps.hold(this, [this.mapFile?.hash, file.hash]);   // this round's file and the last one's (a download may still be running)
    this.map = map; this.mapFile = file;
    this.cratersSent = 0;
  }
  // a level the server may play: a base map, or a generated one whose seed is within seedMax (if set) or is
  // one of the KEPT_SEEDS
  levelAllowed(key) {
    const k = parseLevelKey(key);
    if (isSavedMap(k)) return this.savedMaps.has(k) && (!isOwnMap(k) || !!this.levels?.includes(k));   // (a player's own: in the match it was chosen for alone)
    if (!this.seedMax) return true;
    if (k === null) return false;
    const n = typeof k === 'number' ? k : k.includes('@') ? Number(k.split('@')[0]) : null;
    return n === null || (n >= 1 && n <= this.seedMax) || KEPT_SEEDS.has(n);
  }
  get seeds() { return this.levels.map((key) => this.levelInfo(key).seed); }
  // a level's own rules (a saved map's: saved.respawn / tickets / bots, server/library.js): the vehicles' return times
  // (respawnDelay), each team's starting tickets, and its bots where the server fills with them (levelBots)
  useRules(info) {
    this.respawnRule = info.respawn;
    this.startTickets = info.tickets ?? START_TICKETS;
    this.mapBots = info.bots ?? null;
    this.strikeRules = info.strike ?? null;
  }
  // a strike setting as this level has it: a saved map's own (saved.strike, levels.js STRIKE_RULES), else STRIKE's
  strikeRule(k) { return this.strikeRules?.[k] ?? STRIKE[k]; }
  // the level a round is built from: in a strike match, the level with that round's defenders' base laid out on it
  // (shared/gen/base.js: a map of its own, '<key>!strike<team>'; MapFiles.build); else the level itself
  levelFor(key, round = this.round, mode = this.mode) {
    const info = this.levelInfo(key);
    return mode === 'strike' ? strikeLevel(info, round) : info;
  }
  // what the server knows of a level without building it: its definition, or the saved map that was loaded
  levelInfo(value) {
    const key = parseLevelKey(value);
    if (!isSavedMap(key)) return levelDefinition(value);
    const saved = this.savedMaps.get(key);
    if (!saved) throw new Error(`${key}: not loaded (only the saved maps named in LEVEL / LEVELS are)`);
    return saved;
  }
  get nextLevel() {
    if (this.pendingLevel != null) return this.pendingLevel;
    if (!this.mapRotation) return this.map.level;
    // The next in the rotation, but always another biome where the rotation has one: each round a change of scenery.
    // If the next is the same land as this one, the nearest later level of another biome swaps places with it, so
    // the one passed over comes up later instead of being skipped every time. (Idempotent: once swapped, the next
    // is of another biome and nothing moves.)
    const L = this.levels, n = L.length, here = this.map.biome, i = (this.levelIndex + 1) % n;
    const landOf = (key) => biome(this.levelInfo(key).biome).key;
    if (landOf(L[i]) === here) {
      for (let k = 2; k < n; k++) { const j = (this.levelIndex + k) % n; if (landOf(L[j]) !== here) { [L[i], L[j]] = [L[j], L[i]]; break; } }
    }
    return L[i];   // (all one biome: just the next)
  }

  makeVehicle(id, sp) {
    const g = sp.y ?? this.map.heightAt(sp.x, sp.z), y = sp.y != null ? sp.y : VDEF[sp.type].boat ? Math.max(WATER_LEVEL, g + VDEF[sp.type].draft) : g + (isHeli(sp.type) ? 0 : 0.05);   // (a boat: afloat)
    const v = createVehicle(id, sp.type, sp.team, sp.x, y, sp.z, sp.yaw);
    if (VDEF[sp.type].bunker && this.strike) v.team = 1 - this.strike.attacker;   // (a bunker gun comes back the defenders')
    v.spawn = sp; v.occ = Array(SEATS_MAX).fill(-1); v.hist = new Float32Array(HISTORY_TICKS * VHIST); v.tilt = [0, 0]; v.tiltKey = [NaN, 0, 0, 0, 0, 0];
    v.make = sp.team;   // the team it was built for: its model and paint, kept when the other side takes it (v.team follows the crew)
    v.stepTick = -99; v.wreckTick = 0; v.wreckUntil = 0; v.hidden = 0; v.lastDamageTick = -9999; v.lastAttacker = -1; v.emptySince = this.tick || 0;
    v.claim = -1; v.claimUntil = 0;
    if (VDEF[sp.type].cable) {   // a cable car cabin: where the timetable has it now (the other cable's half a cycle on)
      const L = this.map.cableLines[sp.line], c = gondolaCycle(L);
      v.gun = ((this.tick || 0) * DT + sp.track * c.half) % c.period;
      gondolaPlace(v, this.map);
    }
    if (VDEF[sp.type].rail) {   // a car of the armoured train: the train's state as it stands (its middle at the line's middle on a new map or round)
      const T = this.trainOf(sp.line);
      Object.assign(v, { rs: T.rs, rv: T.rv, rd: T.rd, rw: T.rw, car: sp.car, line: sp.line });
      trainPlace(v, this.map); v.turret = v.yaw;   // (a wagon's gun laid ahead)
    }
    return v;
  }
  // the armoured train on railway `line` (shared/train.js): one state the server steps a tick at a time, its cars copying it
  trainOf(line) {
    this.trains ||= [];
    return this.trains[line] ||= trainStart(this.map, this.map.railways[line]);
  }

  // ---------------- player management ----------------
  allocId() {
    for (let i = 0; i < this.maxPlayers; i++) if (!this.players.has(i)) return i;
    return -1;
  }
  teamCounts() {
    const c = [0, 0];
    for (const p of this.players.values()) c[p.team]++;
    return c;
  }
  addPlayer(name, token, bot = false) {
    const id = this.allocId();
    if (id < 0) return null;
    const c = this.teamCounts();
    const team = c[0] <= c[1] ? 0 : 1;
    const p = new Player(id, name, team, token);
    p.respawnTick = this.tick;
    if (bot) { p.bot = new BotBrain(this, p); p.cls = id % 3; p.primChoice = LOADOUTS[p.cls][Math.floor(id / 3) % LOADOUTS[p.cls].length]; p.attChoice = attByte(id % 3, Math.floor(id / 2) % 3, Math.floor(id / 4) % 2); }   // bots spread over the classes, their weapons and attachments
    this.players.set(id, p);   // (counted before a bot makes room for them: assignSquad)
    this.assignSquad(p, team);
    return p;
  }
  // ---- squads. Players come before bots: a squad has room for a player while there's a bot in it (the bot goes where the
  // player came from, or wherever there's room), and squads with players in them are filled up with bots, not left short
  // a side's squads but for one soldier: { n, humans, bot: one that may give up its place, a dead one if there is any }
  squadsOf(team, but = null) {
    const out = SQUAD_NAMES.map(() => ({ n: 0, humans: 0, bot: null }));
    for (const q of this.players.values()) {
      if (q === but || q.team !== team) continue;
      const s = out[q.squad];
      s.n++;
      if (!q.bot) s.humans++; else if (!s.bot || (s.bot.alive && !q.alive)) s.bot = q;
    }
    return out;
  }
  // the squad a newcomer to a side goes to: a player to the players (the squad with the most of them that has room), a
  // bot to a squad short of soldiers with a player in it, else the first with room. -1: none
  squadFor(p, team, squads = this.squadsOf(team, p)) {
    let best = -1;
    squads.forEach((s, i) => {
      if ((p.bot ? s.n : s.humans) >= SQUAD_SIZE) return;
      if (best < 0 || (p.bot ? !!s.humans > !!squads[best].humans : s.humans > squads[best].humans)) best = i;
    });
    return best;
  }
  // into a squad of a side: the one chosen, else the one that suits (squadFor). false: no room there, nothing changed
  assignSquad(p, team, choice) {
    const squads = this.squadsOf(team, p), squad = choice ?? this.squadFor(p, team, squads), to = squads[squad];
    if (!Number.isInteger(squad) || !to || (p.bot ? to.n : to.humans) >= SQUAD_SIZE) return false;
    const out = to.n >= SQUAD_SIZE ? to.bot : null, from = p.team === team ? p.squad : undefined;
    const switched = p.team !== team;
    if (switched) { p.deathPos = null; p.spawnChoice = -1; p.deployment = null; }
    if (!p.bot && (switched || p.squad !== squad || !p.squadAt)) p.squadAt = ++this.squadSeq;   // (who has been in it longest leads: squadLeader)
    p.team = team; p.squad = squad; p.callout = null; p.order = null;
    if (switched && !p.bot) this.onSession?.('team', p);
    if (out && !this.assignSquad(out, team, from ?? this.squadFor(out, team))) this.movePlayer(out, 1 - team);
    this.rosterDirty = true;
    return true;
  }
  // squads with players in them filled up from those without (the last of these first)
  fillSquads() {
    for (const team of [0, 1]) for (let k = 0; k < SQUAD_NAMES.length * SQUAD_SIZE; k++) {
      const squads = this.squadsOf(team), to = squads.findIndex((s) => s.humans && s.n < SQUAD_SIZE), from = squads.findLast((s) => !s.humans && s.bot);
      if (to < 0 || !from) break;
      this.assignSquad(from.bot, team, to);
    }
  }
  // the players in a squad hear who has come to it
  tellSquad(p) { for (const q of this.players.values()) if (q !== p && !q.bot && q.team === p.team && q.squad === p.squad) this.say(q, `${p.name} joined your squad, ${SQUAD_NAMES[p.squad]}`); }
  removePlayer(p, why = 'left') {
    if (!p.bot && p.pid && why !== 'kicked') this.kept.set(p.pid, { score: p.score, kills: p.kills, deaths: p.deaths, st: p.st, medals: p.medals, team: p.team, squad: p.squad });   // (a closed window, a timeout, another device)
    this.leaveVehicle(p, false);
    this.players.delete(p.id);
    if (!p.bot) this.onSession?.('leave', p, why);
    if (p.id === this.commander) { this.commander = -1; this.handoverDue = true; this.commanderLeft = { pid: p.pid }; this.rosterDirty = true; }   // (update starts the offers)
    this.vote?.votes.delete(p.id);
    const o = this.commandOffer;
    if (o && o.queue[o.idx] === p.id) o.until = 0;   // the one being offered left: the next at once
    if (p.conn) { try { p.conn.close(1000, 'removed'); } catch { /* ignore */ } }
  }
  // the humans whose connection dropped and who haven't come back within AWAY_GRACE: out of the match (their play
  // session closed: history.js). Every tick, and also while the match is paused for want of anyone connected (the
  // Lobby's idle pause stops update(): the last one to close their browser had stayed in, away, for good)
  dropAway(now = Date.now()) {
    this.dropSilent(now);
    let n = 0;
    for (const p of [...this.players.values()]) {
      if (!p.bot && p.conn && this.phase === 0 && now - p.lastActive > IDLE.afk) {   // connected but gone (IDLE)
        this.log(`[net] ${p.name} removed for inactivity`);
        this.chat(-1, `${p.name} left (inactive)`);
        try { this.sendKick(p.conn, 'Removed for inactivity'); } catch { /* ignore */ }
        this.removePlayer(p, 'idle');
        n++;
        continue;
      }
      if (p.bot || p.conn || !p.disconnectedAt || now - p.disconnectedAt <= AWAY_GRACE) continue;
      this.log(`[net] ${p.name} timed out`);
      this.chat(-1, `${p.name} left`);
      this.removePlayer(p);
      n++;
    }
    if (n) this.balanceBots();
    return n;
  }
  // sockets whose page has gone quiet (SILENT_MS): closed, so a player is away as if the connection had dropped (the
  // grace still lets a phone woken in time resume) and a title-screen viewer no longer keeps the match unpaused
  dropSilent(now = Date.now()) {
    for (const p of [...this.players.values(), ...this.spectators]) {
      if (p.bot || p.passive || !p.conn || !p.ready || now - p.heardAt <= SILENT_MS) continue;
      this.log(`[net] ${p.spectator ? 'viewer' : p.name} silent ${Math.round((now - p.heardAt) / 1000)} s: let go`);
      try { p.conn.close(4010, 'no response'); } catch { /* ignore */ }   // (its 'close' handler marks it away)
      if (p.conn) { p.conn = null; if (p.spectator) this.spectators.delete(p); else { p.disconnectedAt = now; this.onSession?.('away', p); } }   // (a socket that didn't say so)
    }
  }
  humans() { let n = 0; for (const p of this.players.values()) if (!p.bot) n++; return n; }
  // anyone connected to this battle: a player's or a title-screen viewer's socket (a player away within the resume
  // window has none; a passive viewer - the commander - doesn't count). With nobody, a Lobby with idleMs stops
  // stepping it.
  watched() {
    for (const p of this.spectators) if (!p.passive) return true;
    for (const p of this.players.values()) if (!p.bot && p.conn) return true;
    return false;
  }

  // How many bots the level gets (botFill, the server's default): a bigger level (over 400 m) fills to the player
  // limit; a standard one gets between half of it and all of it, drawn from the level's seed and the round, so the
  // rotation varies. Humans take bots' places as they join (balanceBots). BOTS=0 keeps bots off; without botFill
  // BOTS is the count everywhere.
  levelBots() {
    if (!this.botFill || !this.botsBase) return Math.min(this.botsBase, this.maxPlayers);
    const max = this.maxPlayers;
    if (this.mapBots != null) return Math.min(this.mapBots, max);   // a saved map's own count (saved.bots)
    if ((this.map.size ?? 400) > 400) return max;
    const r = mulberry32(((this.map.seed >>> 0) ^ Math.imul(this.round, 0x9e3779b1)) >>> 0);
    r();
    return Math.round(max * (0.5 + 0.5 * r()));
  }

  // The bot of a side to go, to the other side or out of the match: one waiting to deploy, else the one on the field who
  // is missed least - not beside a player in their squad or their vehicle, and the furthest from any player
  spareBot(team) {
    const all = [...this.players.values()], people = all.filter((q) => !q.bot), field = people.filter((q) => q.alive);
    let best = null, most = -1;
    for (const b of all) {
      if (!b.bot || b.team !== team) continue;
      let v = 1e6;
      if (b.alive) {
        v = Math.min(5e3, ...field.map((q) => Math.hypot(q.s.x - b.s.x, q.s.z - b.s.z)));
        if (people.some((q) => q.team === team && q.squad === b.squad)) v /= 100;
        if (b.s.veh >= 0 && field.some((q) => q.s.veh === b.s.veh)) v /= 1e4;
      }
      if (v > most) { most = v; best = b; }
    }
    return best;
  }

  // The bots' number and sides. They go where the players aren't: with more soldiers on one side than on the other, its
  // bots cross over until the two are level (within one) or it has none left.
  balanceBots() {
    const humans = this.humans();
    let bots = [...this.players.values()].filter((p) => p.bot);
    const want = this.phase === 2 ? 0 : Math.max(0, Math.min(this.botsFixed ? this.botTarget : this.botTarget - humans, this.maxPlayers - humans));   // (the match lobby: humans only, the bots come at the start)
    while (bots.length > want) {
      const c = this.teamCounts();
      const team = c[0] > c[1] ? 0 : 1;
      const victim = this.spareBot(team) || bots[0];
      this.removePlayer(victim);
      bots = bots.filter((b) => b !== victim);
    }
    while (bots.length < want) {
      const used = new Set([...this.players.values()].map((p) => p.name));
      const name = BOT_NAMES.find((n) => !used.has(n)) || `Bot${bots.length}`;
      const b = this.addPlayer(name, null, true);
      if (!b) break;
      bots.push(b);
    }
    for (let i = 0; i < bots.length; i++) {
      const c = this.teamCounts();
      if (Math.abs(c[0] - c[1]) <= 1) break;
      const big = c[0] > c[1] ? 0 : 1, mv = this.spareBot(big);
      if (!mv || !this.movePlayer(mv, 1 - big)) break;
    }
    this.fillSquads();
  }

  // ---------------- connection protocol ----------------
  // A socket for this match. hello: its C.HELLO already read (server/lobby.js read it to choose the match); without
  // one, the socket's first message must be it (tests and tools that talk to a Game directly).
  handleConnection(ws, ip, hello = null) {
    let player = null;
    const helloTimer = hello ? null : setTimeout(() => { if (!player) ws.close(4000, 'handshake timeout'); }, 5000);
    let flooded = false;
    ws.on('message', (data, binary) => {
      if (!binary) return ws.close(1003, 'binary only');
      try {
        const r = new Reader(data);
        const type = r.u8();
        if (player && player.conn === ws) player.heardAt = Date.now();
        if (!player) {
          if (type !== C.HELLO) return ws.close(4001, 'expected hello');
          const h = readHello(r);
          if (h.version !== PROTOCOL_VERSION) { this.sendKick(ws, 'Client out of date — reload the page'); return; }
          player = this.admit(ws, ip, h);
          clearTimeout(helloTimer);
          return;
        }
        if (--player.msgBudget < 0) {
          if (!flooded) { flooded = true; this.log(`[net] rate limit kick ${player.name} (${ip})`); }   // (once: the rest of the burst arrives after the close)
          return ws.close(4008, 'rate limit');
        }
        if (type === C.MAP) { if (player.conn === ws) this.confirmMap(player, r.str()); return; }   // (not from a socket a resume replaced)
        if (player.spectator) { if (type === C.PING || type === C.ACK) this.onMessage(player, type, r); else if (type === C.FRIEND && player.pid) this.onFriend?.(player, readLongStr(r)); return; }   // a viewer can only ping (and confirm snapshots), and with a profile see to its friends
        if (!player.ready && type !== C.PING) return;   // until it has the map, whatever it says is about another world
        this.onMessage(player, type, r);
      } catch (e) {
        this.log(`[net] bad message from ${player ? player.name : ip}: ${e.message}`);
        ws.close(4002, 'bad message');
      }
    });
    ws.on('close', () => {
      clearTimeout(helloTimer);
      if (player?.spectator) { this.spectators.delete(player); return; }
      if (player && player.conn === ws) {
        player.conn = null;
        player.disconnectedAt = Date.now();
        this.onSession?.('away', player);
        this.log(`[net] ${player.name} disconnected (grace period)`);
      }
    });
    if (hello) player = this.admit(ws, ip, hello);
    return player;
  }
  admit(ws, ip, hello) {
    if (!(hello.flags & HELLO_FLAG.VIEWER)) return this.attach(ws, hello.token, hello.name, ip, hello.device, hello.pid, hello.with);
    const v = this.attachSpectator(ws, ip, !!(hello.flags & HELLO_FLAG.PASSIVE));
    if (v && hello.pid) { v.pid = hello.pid; v.name = sanitizeName(hello.name) || ''; }   // (a title screen with a profile: its friends see it on)
    return v;
  }
  // the human this resume token belongs to, if they're in this match (server/lobby.js: a reload lands back in it)
  hasToken(token) {
    if (!token) return false;
    for (const q of this.players.values()) if (!q.bot && q.token === token) return true;
    return false;
  }

  // Admin (tools/commander.js): remove a player. A human gets a message and lands back on the title screen (they can
  // deploy again); a bot is replaced by a fresh one when the teams are rebalanced.
  kick(id, reason = 'Kicked by server admin', { ban = false } = {}) {
    const p = this.players.get(id);
    if (!p) return null;
    if (ban) { if (p.token) this.bans.tokens.add(p.token); if (p.pid) this.bans.pids.add(p.pid); if (p.ip) this.bans.ips.set(p.ip, Date.now() + 10 * 60000); }   // (the address only a while: others may share it)
    if (p.conn) { const ws = p.conn; p.conn = null; try { this.sendKick(ws, reason); } catch { /* socket gone */ } }
    this.removePlayer(p, 'kicked');
    this.log(`[admin] kicked ${p.name}${p.bot ? ' (bot)' : ''}`);
    if (!p.bot) this.chat(-1, `${p.name} was kicked`);
    this.balanceBots();
    this.rosterDirty = true;
    return p.name;
  }

  // the commander's moderation (server/index.js /api/admin): mute a player's chat (on, off, or toggle), move a player
  // to a team whatever the balance (the other one by default; a soldier on the field dies and redeploys there), and
  // even the teams out - bots first, then the humans lowest on the scoreboard, until they're within one
  mute(id, on = null, by = 'the server admin') {
    const p = this.players.get(id);
    if (!p || p.bot) return null;
    p.muted = on === null ? !p.muted : !!on;
    if (p.pid) { if (p.muted) this.mutedPids.add(p.pid); else this.mutedPids.delete(p.pid); }
    this.log(`[admin] ${p.muted ? 'muted' : 'unmuted'} ${p.name}`);
    if (p.conn) this.evTo(p).u8(E.CHAT).u8(255).str(p.muted ? `You are muted by ${by}` : 'You can chat again');
    return { name: p.name, muted: p.muted };
  }
  // to a side (and a squad of it, if there's room there), whatever the balance; a soldier on the field dies and
  // redeploys, no kill credited. false: the side is full of players (its bots make room)
  movePlayer(p, team, squad) {
    if (this.squadFor(p, team) < 0) return false;
    if (p.alive) this.kill(p, null, KW.WORLD, false, true);
    return (squad !== undefined && this.assignSquad(p, team, squad)) || this.assignSquad(p, team);
  }
  // A player's own switch of sides: always, whoever has more. It had been refused, without a word, while the other side
  // had more soldiers: in a match lobby, no bots in yet, four friends couldn't get onto one side.
  switchTeam(p, team) {
    if (team === p.team) return;
    if (!this.movePlayer(p, team)) return this.say(p, `${TEAM_NAMES[team]} is full`);
    this.balanceBots(); this.tellSquad(p); this.onMoved?.(p);
  }
  // A player's own switch of squads, on the field too
  switchSquad(p, squad) {
    if (squad === p.squad || !SQUAD_NAMES[squad]) return;
    if (!this.assignSquad(p, p.team, squad)) return this.say(p, `${SQUAD_NAMES[squad]} is full`);
    this.fillSquads(); this.tellSquad(p); this.sendSquadMarks(p); this.onMoved?.(p);
  }
  moveToTeam(id, team = null) {
    const p = this.players.get(id);
    if (!p) return null;
    const to = team === null ? 1 - p.team : team & 1;
    if (to === p.team) return { name: p.name, team: to, moved: false };
    if (!this.movePlayer(p, to)) return { name: p.name, team: to, moved: false, full: true };
    this.log(`[admin] moved ${p.name} to ${TEAM_NAMES[to].toLowerCase()}`);
    this.chat(-1, `${p.name} was moved to ${TEAM_NAMES[to]}`);
    this.balanceBots();
    return { name: p.name, team: to, moved: true };
  }
  // ... or to another squad of their side
  moveToSquad(id, squad) {
    const p = this.players.get(id);
    if (!p || !SQUAD_NAMES[squad]) return null;
    if (p.squad === squad) return { name: p.name, squad, moved: false };
    if (!this.assignSquad(p, p.team, squad)) return { name: p.name, squad, moved: false, full: true };
    this.fillSquads();
    this.log(`[admin] moved ${p.name} to ${TEAM_NAMES[p.team].toLowerCase()} ${SQUAD_NAMES[squad].toLowerCase()}`);
    if (!p.bot) { this.say(p, `You were moved to ${SQUAD_NAMES[squad]}`); this.tellSquad(p); this.sendSquadMarks(p); }
    return { name: p.name, squad, moved: true };
  }
  rebalanceTeams() {
    const moved = [];
    for (let i = 0; i < 64; i++) {
      const c = this.teamCounts();
      if (Math.abs(c[0] - c[1]) <= 1) break;
      const big = c[0] > c[1] ? 0 : 1, list = [...this.players.values()].filter((q) => q.team === big);
      const p = this.spareBot(big) || list.filter((q) => !q.bot).sort((a, b) => (a.alive - b.alive) || (a.score - b.score))[0];
      if (!p || !this.movePlayer(p, 1 - big)) break;
      if (!p.bot) moved.push(p.name);
    }
    if (moved.length) this.chat(-1, `Teams balanced: ${moved.join(', ')} moved`);
    this.log(`[admin] teams balanced (${moved.length} players moved)`);
    return { counts: this.teamCounts(), moved };
  }

  // A player joining a friend (server/friends.js Join: C.HELLO's friend) goes to their side and into their squad (a bot
  // makes room); with it full of players, onto their side, and told so.
  joinFriend(p, withPid) {
    const friend = withPid && [...this.players.values()].find((q) => q !== p && !q.bot && q.pid === withPid);
    if (!friend || (friend.team === p.team && friend.squad === p.squad)) return;
    if (friend.team !== p.team) this.movePlayer(p, friend.team, friend.squad); else this.assignSquad(p, p.team, friend.squad);
    if (p.team !== friend.team) this.say(p, `${friend.name}’s side is full`);
    else if (p.squad !== friend.squad) this.say(p, `${friend.name}’s squad is full: you’re on their side`);
    this.balanceBots();
  }
  // A party in this match (server/friends.js): mates onto lead's side and into one squad - lead's, or with too many
  // others in it another with places for them all. A mate alive on the other side isn't killed for it. -> those still to
  // come (asked again until they're down)
  gather(lead, mates) {
    const party = new Set([lead, ...mates]), taken = SQUAD_NAMES.map(() => 0), late = [];
    for (const q of this.players.values()) if (!q.bot && q.team === lead.team && !party.has(q)) taken[q.squad]++;
    if (taken[lead.squad] + party.size > SQUAD_SIZE) {
      const i = taken.findIndex((n) => n + party.size <= SQUAD_SIZE);
      if (i >= 0 && this.assignSquad(lead, lead.team, i)) { this.say(lead, `Your party is together in ${SQUAD_NAMES[i]}`); this.sendSquadMarks(lead); }
    }
    let moved = false;
    for (const m of mates) {
      if (m.team === lead.team && m.squad === lead.squad) continue;
      if (m.team !== lead.team && m.alive) { late.push(m); continue; }
      if (m.team !== lead.team) this.movePlayer(m, lead.team, lead.squad); else this.assignSquad(m, m.team, lead.squad);
      const there = m.team === lead.team && m.squad === lead.squad;
      this.say(m, there ? `You’re in ${SQUAD_NAMES[lead.squad]} with your party` : `${lead.name}’s squad is full`);
      this.sendSquadMarks(m); moved = true;
    }
    if (moved) this.balanceBots();
    return late;
  }

  // a line in the chat feed to one player alone (from the server)
  say(p, text) { if (p.conn) this.evTo(p).u8(E.CHAT).u8(255).str(text); }

  // the same profile joined from somewhere else (server/lobby.js takeOver): this one is signed out of the match
  replaced(p) {
    if (p.conn) { const ws = p.conn; p.conn = null; try { this.sendKick(ws, 'You’re playing on another device'); } catch { /* socket gone */ } }
    this.removePlayer(p, 'another device');
    this.log(`[net] ${p.name} is playing on another device`);
    this.balanceBots();
    this.rosterDirty = true;
  }

  sendKick(ws, reason) {
    const w = new Writer(64); w.u8(S.KICK).str(reason);
    ws.send(w.bytes());
    setTimeout(() => ws.close(4003, 'kicked'), 50);
  }

  // device: the JSON its hello ended with (shared/device.js), kept on the player for the play history
  // pid: the profile it proved (server/lobby.js), '' for none
  // withPid: a friend to join (their side and squad, if there's room)
  attach(ws, token, rawName, ip, device = '', pid = '', withPid = '') {
    const name = sanitizeName(rawName) || 'Soldier', dev = cleanDevice(device);
    let p = null;
    if (token) for (const q of this.players.values()) if (!q.bot && q.token === token) { p = q; break; }
    if (p) {
      if (p.conn && p.conn !== ws) { try { p.conn.close(4004, 'replaced by new session'); } catch { /* ignore */ } }
      p.name = name;
      if (dev) p.device = dev;
      if (pid && pid !== p.pid) { p.pid = pid; this.onSession?.('profile', p); }   // (a page reloaded under a new code: what it plays from now on is the new key's)
      this.joinFriend(p, withPid);   // (back within the grace period after leaving, to join a friend: their side and squad all the same)
      if (p.disconnectedAt) this.onSession?.('back', p);
      p.lastActive = Date.now();
      this.log(`[net] ${name} resumed session (${ip})`);
    } else {
      if ((token && this.bans.tokens.has(token)) || (pid && this.bans.pids.has(pid)) || (this.bans.ips.get(ip) ?? 0) > Date.now()) { this.sendKick(ws, 'You were removed from this match'); return null; }
      if (this.humans() >= this.maxPlayers) { this.sendKick(ws, 'Server is full'); return null; }
      if (this.allocId() < 0) {
        const bot = [...this.players.values()].find((q) => q.bot);
        if (bot) this.removePlayer(bot);
      }
      p = this.addPlayer(name, newToken());
      if (!p) { this.sendKick(ws, 'Server is full'); return null; }
      this.balanceBots();
      this.log(`[net] ${name} joined as #${p.id} ${TEAM_NAMES[p.team].toLowerCase()} (${ip})`);
      this.chat(-1, `${name} joined ${TEAM_NAMES[p.team]}`);
      p.fresh = true;
      p.device = dev;
      p.pid = pid || '';
      if (p.pid && this.mutedPids.has(p.pid)) p.muted = true;
      p.level = this.levelOf?.(p) || 0;
      this.restoreKept(p);
      this.joinFriend(p, withPid);
      this.tellSquad(p);
      this.onSession?.('join', p);
    }
    p.conn = ws; p.heardAt = Date.now();
    p.disconnectedAt = 0;
    p.inputs.length = 0;
    p.ip = ip;
    const o = this.commandOffer;
    if (p.fresh && o && !o.voluntary && this.canCommand(p)) o.queue.push(p.id);   // command going round: the newcomer is last in line
    p.fresh = false;
    this.sendMap(p);
    return p;
  }

  // A title-screen viewer: gets the welcome (map, craters, wreckage), snapshots and world events like a dead
  // player would, but has no team, no slot and no say. Id 255 is never a player's. passive: a tool looking on (the
  // commander), which doesn't count as someone watching (watched): it sees a paused match paused.
  attachSpectator(ws, ip, passive = false) {
    if (this.spectators.size >= MAX_SPECTATORS) { this.sendKick(ws, 'Too many viewers'); return null; }
    const p = new Player(255, '', 0, '');
    p.spectator = true; p.passive = passive; p.conn = ws; p.respawnTick = this.tick;
    this.spectators.add(p);
    this.sendMap(p);
    return p;
  }

  // a profile back in the round it left (a closed window reopened, a new tab, the grace run out): its score, kills,
  // deaths, stats and medals as they were, and its side and squad if there's room (else where addPlayer put it)
  restoreKept(p) {
    const k = p.pid && this.kept.get(p.pid);
    if (!k) return;
    this.kept.delete(p.pid);
    p.score = k.score; p.kills = k.kills; p.deaths = k.deaths; p.st = k.st; p.medals = k.medals;
    p.carried = { kills: k.kills, deaths: k.deaths, score: k.score, medals: k.medals, st: { ...k.st } };   // (counted already in the play history: server/history.js leaves it out)
    if (k.team !== p.team || k.squad !== p.squad) { this.assignSquad(p, k.team, k.squad) || this.assignSquad(p, k.team); this.balanceBots(); }
    this.rosterDirty = true;
    this.log(`[net] ${p.name} picked up their round (score ${p.score})`);
  }

  // the first half of a join or a new round: which map this is. Nothing of the world follows until it's confirmed.
  sendMap(p) {
    p.ready = false; p.skipEvents = null;
    p.conn.send(new Writer(40).u8(S.MAP).str(this.mapFile.hash).u32(this.mapFile.size).bytes());
  }
  confirmMap(p, hash) {
    if (p.ready || !p.conn || hash !== this.mapFile.hash) return;   // (a stale one: the round moved on meanwhile)
    p.ready = true; p.heardAt = Date.now();
    this.sendWelcome(p);
    if (this.tick < p.kitReady || this.gadgetsOut(p)) this.sendKits(p);   // (a page loaded afresh: its gadget's cooldown and what's out)
    if (this.strike?.spots && p.team === this.strike.attacker) this.strike.spots.forEach((until, i) => { if (until > this.tick) this.evTo(p).u8(E.SPOT).u8(2).u8(i).u8(Math.min(255, Math.ceil((until - this.tick) / TICK_RATE * 10))); });   // (the base's targets marked for the bombers now)
    // a tool looking on at a battle nobody else is connected to (paused, or about to be: server/lobby.js idleMs) gets
    // one snapshot of it as it stands - the soldiers, tickets and flags - since no tick will send one
    if (p.passive && !this.watched()) this.broadcast();
  }

  sendWelcome(p) {
    const ws = p.conn;
    // craters since the last broadcast are in this welcome and still queued as events; a crater applied twice digs
    // twice. So this client skips what's queued so far (the rest of it - destruction, doors, shoves - is in here too).
    p.skipEvents = this.map.craters.length > this.cratersSent ? { n: this.events.n, at: this.events.bytes().length } : null;
    p.session = new SnapshotSession(ws, { types: SESSION_TYPES, stats: this.stats });   // the client starts over: full snapshots until it confirms one
    const craters = this.map.craters;
    const w = new Writer(512 + this.destroyed.length * 2 + craters.length * 6);
    w.u8(S.WELCOME).u8(p.id).str(p.token).u32(this.seed).str(typeof this.map.level === 'string' ? this.map.level : '')
      .u32(this.round).u32(this.tick).u8(p.team).u8(TICK_RATE);
    w.u32(p.lastSeq);
    writeEnv(w, this.env.state);
    w.u16(craters.length);
    for (const [x, z, r, d] of craters) w.pos(x).pos(z).u8(Math.round(r * 20)).u8(Math.round(d * 100));
    w.u16(this.destroyed.length);
    for (const id of this.destroyed) w.u16(id);
    w.u8(this.map.towers.length);
    for (const t of this.map.towers) w.i8(t.dir).u8(t.landed ? 1 : 0);
    w.u8(Math.round(this.botDifficulty * 100)).u8(1);   // (locked: only the commander sets it)
    const open = this.map.doors.filter((d) => d.open);
    w.ensure(2 + open.length * 2); w.u16(open.length);
    for (const d of open) w.u16(d.id | (d.swing < 0 ? 0x8000 : 0));   // (bit 15: it swung out of the house)
    const shoved = this.map.boxes.filter((b) => b.home && !b.placed);
    w.ensure(2 + shoved.length * 8); w.u16(shoved.length);
    for (const b of shoved) w.u16(b.id).pos(b.min[0]).pos(b.min[1]).pos(b.min[2]);
    const aloft = new Map(this.cargo.map((c) => [c.box, c.id])), moved = this.map.loose.filter((b) => b.placed || aloft.has(b.id));
    w.ensure(2 + moved.length * 17); w.u16(moved.length);   // the containers an HC-40 has moved
    for (const b of moved) { const id = aloft.get(b.id) ?? 255; w.u16(b.id).u8(id); if (id === 255) writePlacement(w, this.placementOf(b)); }
    w.ensure(2 + this.lampsBroken.size * 2); w.u16(this.lampsBroken.size);
    for (const i of this.lampsBroken) w.u16(i);
    const { burning, burnt } = this.wildfire.state();
    w.ensure(4 + burning.length * 5 + burnt.length * 3); w.u16(burning.length);
    for (const f of burning) w.u8(f.kind).u16(f.i).u8(f.dur).u8(Math.min(255, Math.floor(f.age)));
    w.u16(burnt.length);
    for (const f of burnt) w.u8(f.kind).u16(f.i);
    const passes = this.passes.filter((q) => this.passFor(q.team) === q);   // the transport planes still on their way (shared/flyover.js)
    w.ensure(1 + passes.length * 5); w.u8(passes.length);
    for (const q of passes) w.u8(q.team).u32(q.tick0);
    const drums = [...this.barrels.burning.values()].slice(0, 255);
    w.ensure(1 + drums.length * 3); w.u8(drums.length);
    for (const q of drums) w.u16(q.id).u8(this.fuseLeft(q));
    ws.send(w.bytes());
    this.sendRoster(p);
    this.sendSquadMarks(p);
  }

  sendSquadMarks(p) {
    if (p.spectator) return;
    for (const q of this.players.values()) {
      if (q.team !== p.team || q.squad !== p.squad) continue;
      for (const m of [q.callout, q.order, q.beaconMark]) if (m?.expires > this.tick) p.conn.send(m.packet);
    }
  }
  // the squad's leader: the player who has been in it longest, else its first bot - recomputed as people come and go (by id,
  // a newcomer given a lower one had taken the squad over)
  squadLeader(team, squad) {
    let best = null;
    for (const q of this.players.values()) {
      if (q.team !== team || q.squad !== squad) continue;
      if (!best || (best.bot && !q.bot) || (!!best.bot === !!q.bot && ((q.squadAt || 0) - (best.squadAt || 0) || q.id - best.id) < 0)) best = q;
    }
    return best;
  }
  isLeader(p) { return this.squadLeader(p.team, p.squad) === p; }
  // the order standing for p's squad (its leader's): { kind, target, x, z, expires } or null
  squadOrder(p) { const l = this.squadLeader(p.team, p.squad); return l?.order?.expires > this.tick ? l.order : null; }
  // the squad's spawn beacon (a PROJ.BEACON standing), or null
  squadBeacon(team, squad) { for (const pr of this.projectiles) if (pr.type === PROJ.BEACON && pr.team === team && pr.squad === squad) return pr; return null; }
  // spotting (CALLOUT.SPOT): an enemy soldier (vehicle: veh) in sight and near the aim, marked for the spotter's team
  spot(p, target, veh, bot = false) {
    if (!p.alive || this.tick < (p.nextSpotTick ?? 0)) return false;
    const s = p.s, ex = s.x, ey = s.y + eyeHeight(s), ez = s.z;
    let o, tx, ty, tz;
    if (veh) { o = this.vehicles[target]; if (!o?.alive || o.hidden || o.team === p.team || !o.occ.some((q) => q >= 0)) return false; tx = o.x; ty = o.y + VDEF[o.type].cy; tz = o.z; }
    else { o = this.players.get(target); if (!o?.alive || o.team === p.team) return false; tx = o.s.x; ty = o.s.y + 1.1; tz = o.s.z; }
    const dx = tx - ex, dy = ty - ey, dz = tz - ez, d = Math.hypot(dx, dy, dz);
    if (d > SPOT.range || !this.map.visible(ex, ey, ez, tx, ty, tz) || this.smokeBlocks(ex, ey, ez, tx, ty, tz)) return false;
    if (!bot) {   // (aimed at it: the shot direction's angle to it)
      const a = dirFromAngles(s.yaw, s.pitch);
      if (Math.acos(clamp((a[0] * dx + a[1] * dy + a[2] * dz) / d, -1, 1)) > SPOT.cone + 1.2 / d) return false;
    }
    o.spotUntil = this.tick + SPOT.secs * TICK_RATE; o.spotTeam = p.team; o.spotBy = p.id;
    p.nextSpotTick = this.tick + Math.round(SPOT.every * TICK_RATE);
    for (const q of this.players.values()) if (q.team === p.team && q.conn) this.evTo(q).u8(E.SPOT).u8(veh ? 1 : 0).u8(target).u8(SPOT.secs * 10);
    return true;
  }
  // a strike round's bomb bursting (the air war's tally): on a target if within its footprint and the blocks' blast
  // radius of it, standing (S.air, and its bomber's pilot's st.bombsOn)
  bombLanded(x, z, ownerId, reach) {
    const S = this.strike;
    S.air.dropped++;
    S.bomber = ownerId;   // (whose bomb brought down whatever falls now: checkBunkers)
    const on = S.targets.some((t) => {
      const q = (t.o ?? 0) & 1, hw = (q ? t.d : t.w) / 2 + reach, hd = (q ? t.w : t.d) / 2 + reach;
      return Math.abs(x - t.x) <= hw && Math.abs(z - t.z) <= hd && integrityOf(this.map, [t]) > 0;
    });
    if (!on) return;
    S.air.hits++;
    const p = this.players.get(ownerId);
    if (p && p.team === S.attacker) this.stat(p, 'bombsOn');
  }
  // after blocks fall in a strike round: each AA bunker's health is the share (by volume) of its concrete standing
  // (map.base.bunkers[].boxes: only bombs break it, shared/gen/base.js); under STRIKE.bunkerHp.ruin it's a ruin for the
  // round - the pilot whose bomb did it (S.bomber, the last bomb's) paid `score`, its gun and heavy flak wrecked and never
  // back (v.gone), its radar dark (the client: S.bunkers in the snapshot), still a flag. A hill bunker's heavy flak goes
  // as soon as the roof under its turret does.
  checkBunkers() {
    const S = this.strike, list = this.map.base?.bunkers, H = STRIKE.bunkerHp, alive = this.map.alive, boxes = this.map.boxes;
    if (!list || !S?.bunkers || this.phase) return;
    const vol = (id) => { const b = boxes[id]; return (b.max[0] - b.min[0]) * (b.max[1] - b.min[1]) * (b.max[2] - b.min[2]); };
    const p = this.players.get(S.bomber), pilot = p && p.team === S.attacker ? p : null;
    const wreck = (b, test) => {
      for (const v of this.vehicles) {
        if (v.spawn.flag !== b.flag || !VDEF[v.type].bunker || !test(v)) continue;
        if (v.alive) this.destroyVehicle(v, pilot);
        v.gone = true; v.wreckUntil = Infinity;   // (its wreck stays in the ruin; it never comes back this round)
      }
    };
    list.forEach((b, i) => {
      if (!(S.bunkers[i] > 0) || !b.boxes?.length) return;
      if (b.turret != null && !alive[b.turret]) wreck(b, (v) => v.type === VT.HFLAK);
      let all = 0, up = 0;
      for (const id of b.boxes) { const v = vol(id); all += v; if (alive[id]) up += v; }
      S.bunkers[i] = all ? up / all : 1;
      if (S.bunkers[i] >= H.ruin) return;
      S.bunkers[i] = 0;
      if (pilot) { pilot.score += H.score; this.rosterDirty = true; }
      wreck(b, () => true);
      this.log(`[strike] AA bunker ${this.map.flags[b.flag]?.name ?? i} destroyed`);
    });
  }
  // a strike round's base target (S.targets[i]) spotted by an attacker for the bombers: standing, within STRIKE.spot.range,
  // in sight (the ray reaches its own blocks) and near the aim; marked for the attackers STRIKE.spot.secs (S.spots,
  // E.SPOT kind 2) - on their HUDs and in the bombsights, and a bot pilot goes for it first (bots.js thinkBomber)
  spotBase(p, i, bot = false) {
    const S = this.strike, P = STRIKE.spot;
    if (!S || this.phase || !p.alive || p.team !== S.attacker || this.tick < (p.nextSpotTick ?? 0)) return false;
    const t = S.targets[i | 0];
    if (!t || integrityOf(this.map, [t]) <= 0) return false;
    const s = p.s, ex = s.x, ey = s.y + eyeHeight(s), ez = s.z, ty = (t.y ?? this.map.heightAt(t.x, t.z)) + 3;
    const dx = t.x - ex, dy = ty - ey, dz = t.z - ez, d = Math.hypot(dx, dy, dz), r = Math.max(t.w || 8, t.d || 8) / 2 + 2;
    if (d > P.range || d < 1) return false;
    if (this.map.raycast(ex, ey, ez, dx / d, dy / d, dz / d, d, true).t < d - r || this.smokeBlocks(ex, ey, ez, t.x, ty, t.z)) return false;
    if (!bot) { const a = dirFromAngles(s.yaw, s.pitch); if (Math.acos(clamp((a[0] * dx + a[1] * dy + a[2] * dz) / d, -1, 1)) > P.cone + Math.atan(r / d)) return false; }
    (S.spots ||= [])[i | 0] = this.tick + P.secs * TICK_RATE;
    p.nextSpotTick = this.tick + Math.round(P.every * TICK_RATE);
    for (const q of this.players.values()) if (q.team === S.attacker && q.conn) this.evTo(q).u8(E.SPOT).u8(2).u8(i | 0).u8(P.secs * 10);
    return true;
  }
  // points for an order followed (AID.ORDER to whoever followed it)
  orderPaid(q, pts) { q.score += pts; this.aid(q, AID.ORDER, this.squadLeader(q.team, q.squad), pts); this.stat(q, 'orders'); this.rosterDirty = true; }

  onMessage(p, type, r) {
    if (type !== C.INPUT && type !== C.ACK && type !== C.PING) p.lastActive = Date.now();   // (deploying, chat, team, squad, callouts, commands, votes: someone's there)
    switch (type) {
      case C.INPUT: {
        const n = r.u8();
        if (n > 16) throw new Error('too many inputs');
        for (let i = 0; i < n; i++) {
          const inp = readInput(r);
          if (!Number.isFinite(inp.yaw) || !Number.isFinite(inp.pitch) || !Number.isFinite(inp.renderTick)) throw new Error('nan');
          if (inp.seq <= p.lastQueuedSeq) continue;
          inp.buttons &= 0x1fff;   // (the buttons BTN names: up to LEAN_R)
          inp.yaw = wrapAngle(inp.yaw);
          const q = p.inputs[p.inputs.length - 1] || p.lastInput;   // (an idle client's inputs repeat: only a change is someone there)
          if (inp.buttons !== q.buttons || inp.mx !== q.mx || inp.mz !== q.mz || inp.weapon !== q.weapon || Math.abs(inp.yaw - q.yaw) > 1e-3 || Math.abs(inp.pitch - q.pitch) > 1e-3) p.lastActive = Date.now();
          p.lastQueuedSeq = inp.seq;
          p.inputs.push(inp);
        }
        if (p.inputs.length > 30) p.inputs.splice(0, p.inputs.length - 30);
        break;
      }
      case C.ACK: {   // the client has this snapshot: later ones go as deltas against it (0: it lost its baselines)
        p.session?.ack(r.u32());
        break;
      }
      case C.PING: {
        const t = r.f64();
        p.ping = r.u16();
        const w = new Writer(24);
        w.u8(S.PONG).f64(t).f64(this.tick + (performance.now() - this.lastTickTime) / (1000 / TICK_RATE));
        p.conn?.send(w.bytes());
        break;
      }
      case C.SPAWN: { p.spawnChoice = r.u8(); if (p.spawnChoice === AIRDROP_SPAWN && !p.alive) this.callPass(p.team); const c = r.left ? r.u8() : p.cls; if (c <= CLASS.ENGINEER) p.cls = c; p.primChoice = r.left ? r.u8() : p.primChoice; p.attChoice = r.left ? r.u8() : p.attChoice; if (r.left) p.dropAt = r.u8() / 255; this.rosterDirty = true; break; }   // class, primary and attachments bytes optional
      case C.CHAT: {
        const msg = r.str().replace(/[\u0000-\u001f]/g, '').trim().slice(0, 120);
        if (msg && p.muted) { if (p.conn) this.evTo(p).u8(E.CHAT).u8(255).str('You are muted by the server admin'); }   // (only they hear it)
        else if (msg && p.chatBudget-- > 0) this.chat(p.id, msg);
        break;
      }
      case C.TEAM: this.switchTeam(p, r.u8() & 1); this.sendRoster(p); break;
      case C.SQUAD: this.switchSquad(p, r.u8()); this.sendRoster(p); break;
      case C.CALLOUT: this.markSquad(p, r.u8(), r.u8(), r.pos(), r.pos()); break;
      case C.BOTSKILL: r.u8(); break;   // (an old client's difficulty slider: bot difficulty is the commander's now)
      case C.CMD: {   // the match commander's command (server/commands.js); the answer goes to them alone, the deed to everyone
        const text = readLongStr(r);
        if (text.length > 1024) throw new Error('command too long');
        let c; try { c = JSON.parse(text); } catch { c = null; }
        const res = c && typeof c === 'object' ? runCommand(this, c, { by: p, log: this.log }) : { ok: false, error: 'unreadable command' };
        const answer = (res) => {
          if (p.conn?.open) this.evTo(p).u8(E.CHAT).u8(255).str(res.ok ? `✓ ${res.msg}` : `✗ ${res.error}`);
          if (res.ok && res.say) this.chat(-1, `${p.name} [CMD] ${res.say}`);
        };
        if (typeof res.then === 'function') res.then(answer, (e) => answer({ ok: false, error: e.message }));   // (the match lobby's rules: a map built off the loop first)
        else answer(res);
        break;
      }
      case C.OFFER: this.answerOffer(p, r.u8() === 1); break;
      case C.PROFILE: { const text = readLongStr(r); if (p.pid) this.onProfileDoc?.(p, text); break; }
      case C.FRIEND: { const text = readLongStr(r); if (p.pid) this.onFriend?.(p, text); break; }   // (server/friends.js)   // (the player's profile document: server/profiles.js saveDoc)
      case C.VOTE: { const i = r.u8(); if (this.vote?.open && i < this.vote.options.length) this.vote.votes.set(p.id, i); break; }   // (one each; a change replaces it)
      default: throw new Error('unknown message');
    }
  }

  markSquad(p, kind, target, x, z) {
    if (this.phase) return;
    if (kind === CALLOUT.SPOT) { if (x >= 1.5) this.spotBase(p, target, !!p.bot); else this.spot(p, target, x >= 0.5, !!p.bot); return; }   // (x: 1 a vehicle, 2 a strike base's target; its own cooldown)
    if (this.tick < (p.nextMarkTick ?? 0)) return;
    if (kind === CALLOUT.BEACON) { this.placeBeacon(p); return; }
    let y, life = 10;
    const leader = this.isLeader(p), order = leader && (kind === CALLOUT.OBJECTIVE || kind === CALLOUT.GO || kind === CALLOUT.DEFEND);
    if (kind === CALLOUT.REVIVE) {
      if (p.alive || !p.deathPos) return;
      life = ABILITY.reviveWindow - (this.tick - p.deathTick) * DT;
      if (life <= 0) return;
      [x, y, z] = p.deathPos;
    } else {
      if (!p.alive) return;
      if (kind === CALLOUT.OBJECTIVE) {
        const flag = this.map.flags[target];
        if (!flag) return;
        ({ x, y, z } = flag); life = 18;
      } else if (kind === CALLOUT.REPAIR) {
        const v = this.vehicles[target];
        if (!v?.alive || v.team !== p.team || v.hp >= VDEF[v.type].hp ||
            (p.s.veh !== v.id && distToVehicle(v, p.s.x, p.s.y + 1, p.s.z) > ABILITY.radius)) return;
        ({ x, y, z } = v);
      } else if (kind === CALLOUT.DANGER || kind === CALLOUT.GO || kind === CALLOUT.DEFEND) {
        if (Math.abs(x) > this.map.playBound || Math.abs(z) > this.map.playBound || Math.hypot(x - p.s.x, z - p.s.z) > 205) return;
        y = this.map.footing(x, z);
      } else if (kind === CALLOUT.MEDIC || kind === CALLOUT.AMMO) {   // (at the one asking)
        ({ x, y, z } = p.s); target = 0; life = 12;
      } else return;
    }
    if (order) life = ORDER.life;
    const expires = this.tick + Math.ceil(life * TICK_RATE);
    const packet = new Writer(24).u8(S.CALLOUT).u8(p.id).u8(p.team).u8(p.squad).u8(kind).u8(target)
      .pos(x).pos(y).pos(z).u32(expires).bytes();
    if (order) p.order = { kind, target, x, z, expires, packet };   // (an order stands apart from the leader's other pings)
    else p.callout = { kind, target, expires, packet };
    p.nextMarkTick = this.tick + TICK_RATE;
    for (const q of this.players.values()) if (q.team === p.team && q.squad === p.squad) {
      if (q.ready && q.conn?.open) q.conn.send(packet);
      if (q.bot && (kind === CALLOUT.OBJECTIVE || order)) q.bot.nextGoalTick = 0;
    }
  }
  // the squad leader's spawn beacon: set down at their feet (one a squad: a new one replaces the old), marked for the
  // squad (CALLOUT.BEACON, kept as p.beaconMark)
  placeBeacon(p) {
    const s = p.s;
    if (!p.alive || s.veh >= 0 || !s.onGround || !this.isLeader(p) || this.tick < (p.beaconReady ?? 0)) return false;
    const old = this.squadBeacon(p.team, p.squad);
    if (old) this.projectiles.splice(this.projectiles.indexOf(old), 1);
    const fx = -Math.sin(s.yaw), fz = -Math.cos(s.yaw), x = s.x + fx * 0.7, z = s.z + fz * 0.7, y = Math.max(this.map.groundAt(x, z, s.y + 0.5), Math.min(this.map.footing(x, z), s.y + 0.6));
    this.projectiles.push({ id: this.projId++ & 0xffff, type: PROJ.BEACON, owner: p.id, team: p.team, squad: p.squad, veh: -1, born: this.tick,
      x, y: y + 0.02, z, vx: 0, vy: 0, vz: 0, life: BEACON.life, g: 0, rest: true, hp: BEACON.hp });
    const expires = this.tick + BEACON.life * TICK_RATE;
    const packet = new Writer(24).u8(S.CALLOUT).u8(p.id).u8(p.team).u8(p.squad).u8(CALLOUT.BEACON).u8(0).pos(x).pos(y).pos(z).u32(expires).bytes();
    p.beaconMark = { kind: CALLOUT.BEACON, expires, packet };
    p.beaconReady = this.tick + BEACON.cooldown * TICK_RATE; p.nextMarkTick = this.tick + TICK_RATE;
    for (const q of this.players.values()) if (q.team === p.team && q.squad === p.squad && q.ready && q.conn?.open) q.conn.send(packet);
    this.evAll().u8(E.THROW).u8(p.id).u8(6);
    return true;
  }
  // a beacon hit (a bullet of the other team's, a blast): wrecked once its hp is gone
  dropProj(pr) { pr.gone = true; const i = this.projectiles.indexOf(pr); if (i >= 0) this.projectiles.splice(i, 1); }
  hurtBeacon(pr, dmg) { pr.hp -= dmg; if (pr.hp <= 0) { this.dropProj(pr); const o = this.players.get(pr.owner); if (o) o.beaconMark = null; } }
  // enemy beacons along a shot (o along unit dir, up to t): the first one within a hand's breadth of the line
  shootBeacons(p, o, dir, t, dmg) {
    for (const pr of this.projectiles) {
      if (pr.type !== PROJ.BEACON || pr.team === p.team) continue;
      const cx = pr.x - o[0], cy = pr.y + 0.2 - o[1], cz = pr.z - o[2], along = cx * dir[0] + cy * dir[1] + cz * dir[2];
      if (along < 0 || along > t) continue;
      if (Math.hypot(cx - dir[0] * along, cy - dir[1] * along, cz - dir[2] * along) < 0.22) { this.hurtBeacon(pr, dmg); return; }
    }
  }

  setBotDifficulty(d, by = null) {
    d = Math.max(0, Math.min(1, Math.round(d * 100) / 100));
    if (d === this.botDifficulty) return;
    this.botDifficulty = d;
    for (const p of this.players.values()) p.bot?.updateSkill();
    this.evAll().u8(E.BOTSKILL).u8(Math.round(d * 100)).u8(by ? by.id : 255);
    this.log(`[bots] difficulty ${Math.round(d * 100)}%${by ? ` (set by ${by.name})` : ''}`);
  }

  // what the wildfire burns in: the weather, with a winter level's snow-laden boughs as good as soaked
  fireEnv() {
    const s = this.env.state, F = this._fireEnv || (this._fireEnv = { wet: 0, windDir: 0, windSpeed: 0 });
    F.wet = biome(this.map.biome).snow ? Math.max(s.wet, 0.8) : s.wet; F.windDir = s.windDir; F.windSpeed = s.windSpeed;
    return F;
  }

  // ---------------- events ----------------
  evAll() { return this.events.push(); }
  evTo(p) { return p.events.push(); }
  chat(id, text) { this.evAll().u8(E.CHAT).u8(id < 0 ? 255 : id).str(text); }

  // ---------------- simulation ----------------
  update() {
    this.tick++;
    this.lastTickTime = performance.now();
    const now = Date.now();
    const strike = this.env.update(DT);
    if (strike) {   // (the environment's strikes cover +-190 m: spread over the level's own size)
      const k = this.map.half / 200, at = this.wildfire.strike(strike.x * k, strike.z * k);   // it lands on a tall tree near it
      this.evAll().u8(E.LIGHTNING).pos(at.x).pos(at.z).u8(strike.seed);
      this.wildfire.kindle(at.hit);   // and may set it alight
    }
    this.wildfire.update(DT, this.fireEnv());
    this.updateBarrels();
    this.updateTowers();
    this.findParked();

    for (const v of this.spectators) v.msgBudget = Math.min(MSG_BURST, v.msgBudget + MSG_RATE / TICK_RATE);
    this.dropAway(now);
    for (const p of this.players.values()) {
      if (!p.bot && p.conn && this.phase === 0 && (p.alive || now - p.lastActive < IDLE.play)) p.playMs += 1000 / TICK_RATE;
      p.msgBudget = Math.min(MSG_BURST, p.msgBudget + MSG_RATE / TICK_RATE);
      if (this.tick % TICK_RATE === 0) p.chatBudget = Math.min(3, p.chatBudget + 1);
      if (p.bot) p.bot.think();

      p.tokens = Math.min(p.tokens + 1, 6);
      let processed = 0;
      while (p.inputs.length && p.tokens >= 1) {
        const inp = p.inputs.shift();
        p.tokens--;
        this.processInput(p, inp);
        processed++;
      }
      if (processed === 0) {
        if (++p.idleTicks > 8 && p.alive && p.s.veh < 0) {
          const li = p.lastInput;
          this.processInput(p, { ...li, buttons: li.buttons & BTN.CROUCH, mx: 0, mz: 0 }, true);
        }
      } else p.idleTicks = 0;

      // barbed wire cuts whoever pushes through it (more the faster they go); applied in 3 hp bites
      if (p.alive && p.s.veh < 0 && this.phase === 0 && inWire(p.s, this.map)) {
        const sp = Math.hypot(p.s.vx, p.s.vz);
        p.wireCut = (p.wireCut || 0) + WIRE.dps * Math.min(1, 0.25 + sp / 1.75) * DT;
        if (p.wireCut >= 3) { p.wireCut -= 3; this.damage(p, 3, null, KW.WORLD, false); }
      } else p.wireCut = 0;
      // fire burns whoever stands in it or under a burning crown; in 3 hp bites
      const heat = p.alive && p.s.veh < 0 && this.phase === 0 && (this.wildfire.burning.length || this.barrels.burning.size) ? Math.max(this.wildfire.heatAt(p.s.x, p.s.y, p.s.z), this.barrels.heatAt(p.s.x, p.s.y, p.s.z)) : 0;
      if (heat > 0) {
        p.burn = (p.burn || 0) + FIRE.dps * heat * DT;
        if (p.burn >= 3) { p.burn -= 3; this.damage(p, 3, null, KW.FIRE, false); }
      } else p.burn = 0;
      const running = p.s.sprint && Math.hypot(p.s.vx, p.s.vz) > PLAYER.walk * 1.05;   // no catching your breath at a run
      if (p.alive && !running && p.health < PLAYER.maxHealth && this.tick - p.lastDamageTick > PLAYER.regenDelay * TICK_RATE) {
        p.health = Math.min(PLAYER.maxHealth, p.health + PLAYER.regenRate * DT);
      }
      if (!p.alive && this.phase === 0 && this.tick >= p.respawnTick && p.spawnChoice >= 0) this.spawn(p, p.spawnChoice);
    }

    this.updateHandover();
    this.updateVehicles();
    this.updateCargo();
    this.updateGuard();
    this.updateAbilities();
    if (this.tick % 6 === 0) this.botDoors();

    for (const p of this.players.values()) {
      const h = (this.tick % HISTORY_TICKS) * PHIST;
      p.hist[h] = this.tick; p.hist[h + 1] = p.s.x; p.hist[h + 2] = p.s.y; p.hist[h + 3] = p.s.z;
      p.hist[h + 4] = stanceOf(p.s); p.hist[h + 5] = p.s.alive; p.hist[h + 6] = p.s.lean; p.hist[h + 7] = p.s.yaw;
    }

    this.updateProjectiles();
    if (this.phase === 0) { this.updateFlags(); this.updatePasses(); }
    else if (this.phase === 2) { if (this.phaseTimer > 0 && (this.phaseTimer -= DT) <= 0) this.beginMatch(); }   // the match lobby: waiting, or counting down
    else if (this.vote?.open && this.phaseTimer - DT <= VOTE.closeAt) { this.phaseTimer -= DT; this.closeVote(); }
    else if ((this.phaseTimer -= DT) <= 0) {
      if (this.matchWinner < 0) this.resetRound();
      else if (this.onMatchOver) { if (!this.matchDone) { this.matchDone = true; this.onMatchOver(this.matchWinner); } }
      else { this.series = [0, 0]; this.matchWinner = -1; this.resetRound(); }   // (no lobby to end it: a new series)
    }

    if (this.tick % SNAPSHOT_EVERY === 0) this.broadcast();
    if (this.tick % TICK_RATE === 0 || this.rosterDirty) { this.rosterDirty = false; for (const p of this.players.values()) this.sendRoster(p); for (const v of this.spectators) this.sendRoster(v); }
  }

  // The combat area (map.playBound; the land runs on past it, shared/skirt.js): a soldier past its line, on foot or
  // aboard anything, has SKIRT.guard seconds to come back, and the server counts them and kills - the crew of a
  // vehicle and then the vehicle. E.BOUNDS to the soldier as it starts (u8 tenths of a second left) and when it's over
  // (255: back inside, or dead). A vehicle left out there empty is wrecked after the same time, so it comes back
  // to its depot. Cable car cabins never leave it.
  updateGuard() {
    const m = this.map, limit = SKIRT.guard * TICK_RATE, counting = this.phase === 0;
    for (const p of this.players.values()) {
      const v = p.alive && p.s.veh >= 0 ? this.vehicles[p.s.veh] : null;
      const out = counting && p.alive && !(v && isPlane(v.type)) && outsideCombat(m, v ? v.x : p.s.x, v ? v.z : p.s.z);   // (a bomber flies its own zone: STRIKE.air)
      if (!out) {
        if (p.outSince >= 0) { p.outSince = -1; if (p.conn) this.evTo(p).u8(E.BOUNDS).u8(255); }
        continue;
      }
      if (!(p.outSince >= 0)) { p.outSince = this.tick; if (p.conn) this.evTo(p).u8(E.BOUNDS).u8(SKIRT.guard * 10); continue; }
      if (this.tick - p.outSince < limit) continue;
      p.outSince = -1;
      if (v && v.type !== VT.GONDOLA && !VDEF[v.type].rail) this.guardVehicle(v);
      else this.kill(p, null, KW.BOUNDS, false);
    }
    for (const v of this.vehicles) {
      const out = counting && v.alive && v.type !== VT.GONDOLA && !VDEF[v.type].rail && !isPlane(v.type) && outsideCombat(m, v.x, v.z);
      if (!out) { v.outSince = -1; continue; }
      if (!(v.outSince >= 0)) v.outSince = this.tick;
      else if (this.tick - v.outSince >= limit && v.occ.every((id) => id < 0)) this.guardVehicle(v);
    }
  }
  guardVehicle(v) {
    for (const id of v.occ) { const q = id >= 0 && this.players.get(id); if (q && q.alive) { q.outSince = -1; this.kill(q, null, KW.BOUNDS, false); } }
    v.outSince = -1;
    if (v.alive) this.destroyVehicle(v, null);
  }

  processInput(p, inp, synthetic = false) {
    if (!synthetic) { p.lastSeq = inp.seq; p.lastInput = inp; }
    if (this.phase !== 0) inp = { ...inp, buttons: 0 };
    const s = p.s;
    const edge = synthetic ? 0 : inp.buttons & ~p.prevButtons;
    if (!synthetic) p.prevButtons = inp.buttons;
    if (s.alive && (edge & BTN.USE)) { if (s.veh >= 0) this.leaveVehicle(p, true); else if (!this.tryRevive(p) && !this.tryEnter(p)) this.tryDoor(p); }
    if (s.alive && (edge & BTN.SEAT) && s.veh >= 0) this.switchSeat(p);
    if (s.alive && (edge & BTN.GADGET) && s.veh < 0) this.throwGadget(p);   // (the class's: GADGETS - smoke, a first aid kit, an AT mine)

    if (s.veh >= 0) {
      stepPlayer(s, inp, this.map, DT); // stores view angles only
      const v = this.vehicles[s.veh];
      let ev;
      if (s.seat === 0) {
        if (v.type === VT.TRANSPORT) this.slingInput(p, v, inp, edge);   // the pilot's FIRE hooks a vehicle under it, held lets it go
        ev = stepVehicle(v, inp, this.map, DT, this.envPhys, newVehEvent(), this.slungOf(v));
        v.stepTick = this.tick;
        this.afterVehicleStep(v, ev);
      } else ev = stepSeat(v, s.seat, inp, DT, newVehEvent());
      if (ev.fired >= 0) this.vehicleFire(p, v, ev.seat, ev.fired, inp);
      return;
    }
    const ev = stepPlayer(s, inp, this.map, DT);
    if (!s.alive) return;
    for (let i = 0; i < this.parked.length; i++) parkedPush(s, this.parked[i]);   // predicted: here, per input
    if (ev.landed > 13 && !p.safeFall) this.damage(p, (ev.landed - 13) * 9, null, KW.WORLD, false);
    if (ev.landed) p.safeFall = false;
    if (ev.fired >= 0) this.fire(p, inp, ev.fired, ev.spread);
    if (ev.threw) this.throwGrenade(p);
  }

  // ---------------- vehicles ----------------
  // A seat a player can take: an empty one, or - for a real player - one a bot on their own team is sitting in
  // (the bot gives it up: see yieldSeat).
  takeable(p, v, seat) {
    // a strike round's anti-aircraft guns are the defenders' alone (the bunkers' and the FLAK-2s); a bunker's gun only
    // while the attackers don't hold its bunker
    if (this.strike && p.team === this.strike.attacker && (VDEF[v.type].bunker || v.type === VT.AA)) return false;
    if (VDEF[v.type].bunker && this.flags[v.spawn.flag]?.owner === this.strike?.attacker) return false;
    if (VDEF[v.type].rail) {   // the train: its guns its holders' alone, and none of it while the other side holds it (climb aboard to take it)
      const owner = this.holds?.[v.line]?.owner ?? -1;
      if (owner !== p.team && (seat < 2 || owner >= 0)) return false;
    }
    const o = v.occ[seat];
    if (o < 0) return true;
    const q = !p.bot && this.players.get(o);
    return !!q && !!q.bot && q.team === p.team;
  }
  // A bot hands its seat to a real player: it moves to a free seat if the vehicle has one, else climbs out.
  yieldSeat(bot, v) {
    const n = VDEF[v.type].seats.length, free = v.occ.findIndex((o, i) => o < 0 && i < n);
    if (free >= 0) { v.occ[bot.s.seat] = -1; v.occ[free] = bot.id; bot.s.seat = free; this.syncOccupant(bot, v); }
    else this.leaveVehicle(bot, true);
    bot.bot.wantVeh = null; bot.bot.nextGoalTick = 0;
  }

  tryEnter(p) {
    const s = p.s;
    let best = null, bd = Infinity;
    for (const v of this.vehicles) {
      if (!v.alive || v.hidden) continue;
      const D = VDEF[v.type], e = entryOf(v, this._entry || (this._entry = [0, 0, 0]));   // (a remote gun's from its gunner's post)
      const d = Math.hypot(e[0] - s.x, e[2] - s.z);
      if (d > D.enterR || Math.abs(e[1] - s.y) > (D.enterDy ?? 4)) continue;
      const occupied = v.occ.some((o, i) => o >= 0 && i < D.seats.length);
      if (occupied && v.team !== p.team && !D.cable && !D.rail) continue;   // (anyone may ride a cable car; the train's seats: trainSeatOk)
      if (!D.seats.some((_, i) => this.takeable(p, v, i))) continue;
      if (d < bd) { bd = d; best = v; }
    }
    if (!best) return false;
    const D = VDEF[best.type];
    // the first seat that is free or held by a bot: a real player gets to drive a bot-driven vehicle
    const seat = D.seats.findIndex((_, i) => this.takeable(p, best, i));
    if (best.occ[seat] >= 0) this.yieldSeat(this.players.get(best.occ[seat]), best);
    best.occ[seat] = p.id;
    if (!best.occ.some((o, i) => o >= 0 && i !== seat) && !D.cable && !D.rail) best.team = p.team;
    s.veh = best.id; s.seat = seat; s.crouch = 0; s.prone = 0; s.ads = 0; s.reload = 0; s.chute = 0;   // (a canopy packed away: boarded under it, it had stayed open and glided on foot after)
    if (seat === 0) best.stepTick = this.tick;
    this.syncOccupant(p, best);
    return true;
  }

  leaveVehicle(p, place) {
    const s = p.s;
    if (s.veh < 0) return;
    const v = this.vehicles[s.veh];
    if (v.occ[s.seat] === p.id) v.occ[s.seat] = -1;
    if (s.seat === 0 && v.load >= 0) this.releaseLoad(v, 2, p);   // a pilot can't leave a load hanging: it falls (his drop)
    s.veh = -1; s.seat = 0;
    if (!place) return;
    const D = VDEF[v.type], map = this.map, tmp = [];
    const offsets = [[-(D.half[0] + 1.1), 0], [D.half[0] + 1.1, 0], [0, -(D.half[2] + 1.2)], [0, D.half[2] + 1.2]];
    const pos = [v.x, v.y, v.z];
    const clear = (x, y, z) => !map.queryBoxes(x - 0.4, y + 0.05, z - 0.4, x + 0.4, y + 1.8, z + 0.4, tmp).length;
    // something to stand on at height y: the land (or a bridge deck) there, or a box's top just under it
    const floored = (x, y, z) => map.groundAt(x, z, y + 0.3) >= y - 0.6 || map.queryBoxes(x - 0.25, y - 0.6, z - 0.25, x + 0.25, y - 0.02, z + 0.25, tmp).length > 0;
    let found = false, standing = false;
    // a vehicle standing on something - a helicopter set down on a roof, a jeep on a bridge: out beside it at its own
    // level, on whichever side has a floor there (else the terrain's height under it put them down in the street)
    const slung = v.slung >= 0;   // (out of a load hanging under a transport: into the air beside it)
    if (((D.ground && !slung) || v.onGround) && v.y - map.heightAt(v.x, v.z) > 0.5) {   // (on the land itself: as before)
      for (const [ox, oz] of offsets) {
        toWorld(v.x, v.y, v.z, v.yaw, ox, 0, oz, pos);
        const y = Math.max(v.y, map.groundAt(pos[0], pos[2], v.y + 0.3));
        if (floored(pos[0], v.y, pos[2]) && clear(pos[0], y, pos[2])) { pos[1] = y; found = standing = true; break; }
      }
    }
    if (!found) for (const [ox, oz] of offsets) {
      toWorld(v.x, v.y, v.z, v.yaw, ox, 0, oz, pos);
      const g = map.footing(pos[0], pos[2]);
      const y = (D.ground && !slung) || v.onGround ? g : Math.max(g, v.y);
      pos[1] = y;
      if (clear(pos[0], y, pos[2])) break;
    }
    s.x = pos[0]; s.y = pos[1]; s.z = pos[2];
    s.vx = v.vx * 0.4; s.vy = 0; s.vz = v.vz * 0.4; s.onGround = 0;
    const agl = standing ? 0 : pos[1] - map.heightAt(pos[0], pos[2]);   // (on a roof: no fall, no parachute)
    s.chute = ((!D.ground && !D.boat) || slung) && !D.cable && !D.rail && agl > CHUTE.arm ? 3 : 0;   // the parachute (CHUTE): falling free until he opens it
    if ((!D.ground || slung) && agl > 3) p.safeFall = !s.chute;   // (a short drop off an aircraft never hurts; a parachute left shut does)
  }

  switchSeat(p) {
    const s = p.s, v = this.vehicles[s.veh], n = VDEF[v.type].seats.length;
    for (let k = 1; k < n; k++) {
      const seat = (s.seat + k) % n;
      if (v.occ[seat] < 0) { v.occ[s.seat] = -1; v.occ[seat] = p.id; s.seat = seat; if (seat === 0) v.stepTick = this.tick; return; }
      if (this.takeable(p, v, seat)) {   // a bot sits there: swap places with it
        const bot = this.players.get(v.occ[seat]), from = s.seat;
        v.occ[from] = bot.id; bot.s.seat = from; this.syncOccupant(bot, v);
        v.occ[seat] = p.id; s.seat = seat; if (seat === 0 || from === 0) v.stepTick = this.tick;
        return;
      }
    }
  }

  syncOccupant(p, v) {
    const pos = seatWorld(v, p.s.seat, [0, 0, 0]);
    p.s.x = pos[0]; p.s.y = pos[1] - PLAYER.eye + 0.15; p.s.z = pos[2];
  }

  // ---- sling loads (shared/sling.js; docs/sling-plan.md): the HC-40 carries a ground vehicle on a cable ----
  // a load by its id: a vehicle, or a container aloft (CARGO_ID up)
  loadOf(id) { return id >= CARGO_ID ? this.cargo.find((c) => c.id === id) : this.vehicles[id]; }
  // the vehicle a transport carries, if it still does (alive, and still on its cable); else null
  slungOf(v) {
    if (!(v.load >= 0)) return null;
    const L = this.loadOf(v.load);
    return L && L.alive && L.slung === v.id ? L : null;
  }
  // the liftable vehicle (or container: its box) under a transport's hook, nearest it: alive, carried by nobody, not carrying anything, its
  // lift point within SLING.window (sideways and below), the helicopter near a hover - any side's, crewed or not
  slingTarget(v) {
    const W = SLING.window, hy = v.y + SLING.hook;
    if (Math.hypot(v.vx, v.vy, v.vz) > W.speed) return null;
    let best = null, bd = Infinity;
    for (const o of this.vehicles) {
      const D = VDEF[o.type];
      if (o === v || !o.alive || o.hidden || !D.sling || o.slung >= 0 || o.load >= 0) continue;
      const below = hy - (o.y + liftY(D)), d = Math.hypot(o.x - v.x, o.z - v.z);
      if (below < W.lo || below > W.hi || d > W.r) continue;
      if (d < bd) { bd = d; best = o; }
    }
    const b = containerUnder(this.map, v.x, hy, v.z, Math.min(W.r, bd), W.lo, W.hi);
    return b && this.cargo.length < 255 - CARGO_ID ? b : best;
  }
  // the pilot's FIRE: a press with nothing slung hooks what's under it; with a load, held SLING.release s lets it go
  // (a press, while it rests on something); a press that hooked must be let up before it can count toward letting go
  slingInput(p, v, inp, edge) {
    const fire = (inp.buttons & BTN.FIRE) !== 0;
    if (!fire) { v.slingHold = 0; v.slingArmed = true; }
    if (!this.slungOf(v)) {
      if (edge & BTN.FIRE) { let o = this.slingTarget(v); if (o?.shove) o = this.liftBox(o, v.yaw, p.team); if (o) this.hookLoad(v, o, p); }
      return;
    }
    const L = this.slungOf(v);
    if (!fire || !v.slingArmed) return;
    v.slingHold = (v.slingHold || 0) + DT;
    if ((L.onGround && (edge & BTN.FIRE)) || v.slingHold >= SLING.release) this.releaseLoad(v, 0, p);
  }
  hookLoad(v, o, by) {
    v.load = o.id; o.slung = v.id; o.falling = 0; o.fallVy = 0;
    v.slingArmed = false; v.slingHold = 0;
    o.stepTick = this.tick;
    this.evAll().u8(E.SLING).u8(v.id).u8(o.id).u8(1);
    this.log(`[sling] ${by?.name ?? "?"} hooked ${VDEF[o.type].name} #${o.id}`);
  }
  // kind: 0 let go, 2 lost (the helicopter wrecked or left, the load wrecked). by: whose drop it is (the pilot's)
  releaseLoad(v, kind = 0, by = null) {
    const L = this.loadOf(v.load);
    v.load = -1; v.slingHold = 0;
    if (!L || L.slung !== v.id) return;
    L.slung = -1; L.falling = 1; L.fallVy = L.vy;
    const pilot = by || (v.occ[0] >= 0 ? this.players.get(v.occ[0]) : null);
    L.dropBy = pilot ? pilot.id : -1;
    L.stepTick = this.tick;
    this.evAll().u8(E.SLING).u8(v.id).u8(L.id).u8(kind);
  }
  // ---- containers (VT.CONTAINER): boxes of the map, but for while they hang on a sling or fall ----
  // box b off the ground: no more a box anything meets, a load with an id of its own (this.cargo). Its long side comes
  // round to the helicopter's nose the short way (make: which end leads)
  liftBox(b, yaw, team) {
    let id = CARGO_ID;
    while (this.cargo.some((c) => c.id === id)) id++;
    const turn = b.propObj?.yaw ?? 0, flip = Math.cos(turn - Math.PI / 2 - yaw) < 0 ? 1 : 0;
    const c = createVehicle(id, VT.CONTAINER, team, (b.min[0] + b.max[0]) / 2, b.min[1], (b.min[2] + b.max[2]) / 2, wrapAngle(turn + (flip ? 1 : -1) * Math.PI / 2));
    Object.assign(c, { box: b.id, make: flip, occ: Array(SEATS_MAX).fill(-1), hist: new Float32Array(HISTORY_TICKS * VHIST), tilt: [0, 0], onGround: 0, dropBy: -1 });
    this.map.alive[b.id] = 0;
    this.cargo.push(c);
    this.looseCheck = true;   // (one standing on it comes down)
    this.evAll().u8(E.CARGO).u8(0).u8(id).u16(b.id);
    return c;
  }
  placementOf(b) { const f = this.map.frames[b.fr]; return [f.ox, b.lmin[1], f.oz, f.c, f.s]; }
  // box b to stand at (x, y, z) turned by its frame's cos / -sin c, s: quantized to what the wire carries first, so every
  // client has it in exactly the same place. kind: E.CARGO's (1 set down, 2 shoved)
  standBox(b, x, y, z, c, s, kind, id = 255, speed = 0) {
    const q = (v) => Math.round(v * 64) / 64;
    this.map.placeBox(b.id, q(x), q(y), q(z), Math.fround(c), Math.fround(s));
    const w = this.evAll().u8(E.CARGO).u8(kind).u8(id).u16(b.id);
    writePlacement(w, this.placementOf(b)).u8(Math.min(255, Math.round(speed * 8)));
  }
  updateCargo() {
    if (this.looseCheck) { this.looseCheck = false; this.dropLoose(); }
    for (const c of this.cargo.slice()) {
      const by = c.slung >= 0 ? this.vehicles[c.slung] : null;
      if (c.slung >= 0 && !(by && by.alive && by.load === c.id)) { c.slung = -1; c.dropBy = -1; }
      if (c.slung < 0) {
        const speed = Math.max(0, -c.vy);
        this.fellUnder(c);
        stepFall(c, this.map, DT, newVehEvent(), VDEF[c.type]);
        if (c.onGround) { this.landBox(c, speed); continue; }
      }
      c.tilt[0] = c.pitch; c.tilt[1] = c.roll;
      const h = (this.tick % HISTORY_TICKS) * VHIST;
      c.hist[h] = this.tick; c.hist[h + 1] = c.x; c.hist[h + 2] = c.y; c.hist[h + 3] = c.z; c.hist[h + 4] = c.yaw; c.hist[h + 5] = c.yaw; c.hist[h + 6] = c.pitch; c.hist[h + 7] = c.roll;
    }
  }
  // the trees and telephone poles in a falling container's way come down, as under a tank (it had come to rest on a
  // trunk's top, 9 m up)
  fellUnder(c) {
    const map = this.map, [hx, hy, hz] = VDEF[c.type].half, r = hx + hz, fx = -Math.sin(c.yaw), fz = -Math.cos(c.yaw), out = [];
    for (const b of map.queryBoxes(c.x - r, c.y - 1, c.z - r, c.x + r, c.y + 2 * hy, c.z + r, []).slice()) {
      if (!map.alive[b.id] || (b.kind !== KIND.TRUNK && b.prop !== 'tpole')) continue;
      const x = (b.min[0] + b.max[0]) / 2 - c.x, z = (b.min[2] + b.max[2]) / 2 - c.z, w = (b.max[0] - b.min[0]) / 2 + 0.3;
      if (Math.abs(x * fx + z * fz) < hz + w && Math.abs(x * fz - z * fx) < hx + w) destroyBox(map, b.id, out);
    }
    if (out.length) { settleStructures(map, out); this.onDestroyed(out); }
  }
  // down: a box of the map again where it came to rest. On the land, level, as low as its lowest corner's ground (at most
  // 1 m into a slope); on a deck, a roof or another container, on it. Who's under it is crushed, or moved out of the way
  // if it was set down gently (under 6 m/s: a metre's drop); a vehicle hurt by the speed over SLING.drop.safe
  landBox(c, speed) {
    this.cargo.splice(this.cargo.indexOf(c), 1);
    const map = this.map, b = map.boxes[c.box], yaw = c.yaw + (c.make ? -1 : 1) * Math.PI / 2, co = Math.cos(yaw), si = -Math.sin(yaw);
    let y = c.y;
    if (y - map.solidAt(c.x, c.z) < 0.1) {
      for (const [lx, lz] of [[-2.4, -1], [-2.4, 1], [2.4, -1], [2.4, 1]]) y = Math.min(y, map.solidAt(c.x + co * lx - si * lz, c.z + si * lx + co * lz));
      y = Math.max(y, c.y - 1) - 0.03;
    }
    map.alive[c.box] = 1;
    this.standBox(b, c.x, y, c.z, co, si, 1, c.id, speed);
    const by = c.dropBy >= 0 ? this.players.get(c.dropBy) || null : null, f = map.frames[b.fr], y0 = b.min[1], y1 = b.max[1];
    // how far (x, z) must go, and which way, for a circle of r m there to be clear of it (null: it is)
    const out = (pts, r) => {
      let need = null;
      for (const [x, z] of pts) {
        const lx = toLocalX(f, x, z), lz = toLocalZ(f, x, z), ex = b.lmax[0] + r, ez = b.lmax[2] + r;
        if (Math.abs(lx) >= ex || Math.abs(lz) >= ez) continue;
        need ||= [0, 0, 0, 0];
        need[0] = Math.max(need[0], ex - lx); need[1] = Math.max(need[1], ex + lx); need[2] = Math.max(need[2], ez - lz); need[3] = Math.max(need[3], ez + lz);
      }
      if (!need) return null;
      const k = need.indexOf(Math.min(...need)), d = need[k] + 0.02, lx = k === 0 ? d : k === 1 ? -d : 0, lz = k === 2 ? d : k === 3 ? -d : 0;
      return [f.c * lx - f.s * lz, f.s * lx + f.c * lz];
    };
    for (const p of this.players.values()) {
      const s = p.s;
      if (!p.alive || s.veh >= 0 || s.y > y1 - 0.4 || s.y + PLAYER.height < y0) continue;
      const o = out([[s.x, s.z]], PLAYER.radius);
      if (!o) continue;
      if (speed > 6) this.damage(p, 300, by && by.team !== p.team ? by : null, KW.DROP, false);
      else { s.x += o[0]; s.z += o[1]; }
    }
    for (const v of this.vehicles) {
      const D = VDEF[v.type];
      if (!v.alive || v.hidden || D.cable || D.rail || D.plane || D.airproof || v.slung >= 0 || v.y > y1 - 0.4 || v.y + 2 < y0) continue;
      const fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw);
      const o = out((D.circles || [0]).map((k) => [v.x + fx * k, v.z + fz * k]), D.radius);
      if (!o) continue;
      if (!D.fixed) { v.x += o[0]; v.z += o[1]; }
      const foe = by && by.team !== v.team ? by : null;
      if (speed > SLING.drop.safe) this.damageVehicle(v, (speed - SLING.drop.safe) * SLING.crush, foe, KW.DROP, !foe);
    }
  }
  // the containers pilots have set down, once something went (a wall, a crater, one lifted from under another): any with
  // nothing under it any more falls
  dropLoose() {
    const map = this.map, tmp = [];
    for (const b of map.loose) {
      if (!b.placed || !map.alive[b.id] || this.cargo.length >= 255 - CARGO_ID) continue;
      const f = map.frames[b.fr], y = b.min[1];
      let held = false;
      for (const [lx, lz] of [[0, 0], [-2.4, -1], [-2.4, 1], [2.4, -1], [2.4, 1], [-1.2, 0], [1.2, 0]]) {
        const x = f.ox + f.c * lx - f.s * lz, z = f.oz + f.s * lx + f.c * lz;
        if (map.groundAt(x, z, y + 0.5) > y - 0.4 || map.queryBoxes(x - 0.2, y - 0.3, z - 0.2, x + 0.2, y + 0.1, z + 0.2, tmp).some((o) => o !== b)) { held = true; break; }
      }
      if (!held) this.liftBox(b, (b.propObj?.yaw ?? 0) - Math.PI / 2, 0);
    }
  }
  // a dropped load coming down (afterVehicleStep): its speed when it lands is its drop - nothing up to SLING.drop.safe,
  // then damage rising to wrecked at .wreck, its crew hurt in proportion and anyone on foot under it crushed; the
  // pilot who let it go is the one who did it (if it's the enemy's: no credit for one's own side). true while falling.
  dropLanding(v) {
    if (!v.onGround) { v.fallVy = v.vy; return true; }
    const speed = Math.max(0, -(v.fallVy || 0)), S = SLING.drop;
    v.falling = 0; v.fallVy = 0;
    if (speed <= S.safe) return true;
    const k = Math.min(1, (speed - S.safe) / (S.wreck - S.safe));
    const by = v.dropBy >= 0 ? this.players.get(v.dropBy) : null, foe = by && by.team !== v.team ? by : null;
    for (const p of this.players.values()) {   // under it: crushed
      if (!p.alive || p.s.veh >= 0 || Math.abs(p.s.y - v.y) > 2.2 || Math.hypot(p.s.x - v.x, p.s.z - v.z) > 6) continue;
      if (distToVehicle(v, p.s.x, p.s.y + 0.9, p.s.z) < PLAYER.radius + 0.2) this.damage(p, 300, by && by.team !== p.team ? by : null, KW.DROP, false);
    }
    for (const id of v.occ) {   // the crew, shaken or worse
      const q = id >= 0 && this.players.get(id);
      if (q && q.alive) this.damage(q, SLING.crew * k, foe, KW.DROP, false);
    }
    this.damageVehicle(v, k >= 1 ? v.hp + 1 : k * k * VDEF[v.type].hp * 0.8, foe, KW.DROP, !foe);
    return true;
  }

  // unpiloted: nobody at the controls (a helicopter its pilot bailed out of falls like a stone)
  afterVehicleStep(v, ev, unpiloted = false) {
    if (ev.crush.length) {
      const out = [];
      for (const id of ev.crush) {
        const b = this.map.boxes[id];
        if (!this.map.alive[id] || b.bombOnly) continue;   // (never crushable: an older client's word for it is not taken)
        if (b.destructible && !b.rocketOnly) damageBox(this.map, id, 99999, out); else destroyBox(this.map, id, out);   // (a pipe: explosives only, but a tank drives through it)
      }
      if (out.length) { settleStructures(this.map, out); this.onDestroyed(out); }
    }
    if (ev.loadImpact > SLING.swing.hurt && v.load >= 0) { const L = this.slungOf(v); if (L) this.damageVehicle(L, (ev.loadImpact - SLING.swing.hurt) * SLING.swing.k, null, KW.WRECK); }   // a load swung into something
    if (v.slung >= 0) return;   // (carried: its own step moved nothing)
    if (v.falling && this.dropLanding(v)) return;   // (a dropped load: its landing is its damage, not the usual knocks)
    if (isPlane(v.type) && ev.impact >= 99) {   // a bomber into the ground or anything built: lost (stepPlane)
      const by = this.tick - v.lastDamageTick < 30 * TICK_RATE ? this.players.get(v.lastAttacker) || null : null;
      this.destroyVehicle(v, by);
      return;
    }
    if (unpiloted && isHeli(v.type) && ev.impact > HELI_CRASH.hurt) {   // nobody flying it: a hard drop blows it up, a short one hurts it
      const by = this.tick - v.lastDamageTick < 30 * TICK_RATE ? this.players.get(v.lastAttacker) || null : null;
      const D = VDEF[v.type], k = (ev.impact - HELI_CRASH.hurt) / (HELI_CRASH.wreck - HELI_CRASH.hurt);
      this.damageVehicle(v, k >= 1 ? v.hp + 1 : k * k * D.hp * 0.7, by, KW.WRECK, true);
      return;
    }
    if (ev.impact > (VDEF[v.type].ground ? 15 : 9)) {
      const dmg = (ev.impact - (VDEF[v.type].ground ? 15 : 9)) * (VDEF[v.type].ground ? 18 : 45);
      this.damageVehicle(v, dmg, this.players.get(v.lastAttacker) || null, KW.WRECK);
    }
  }

  // The parked tanks and jeeps, posed as the last tick left them: what the newest snapshot a client can have says of
  // them. Found once a tick, before any input, and both halves of the push go by it (parkedPush, updateVehicles).
  findParked() {
    this.parked.length = 0; this.parkedIds.fill(0);
    for (const v of this.vehicles) {
      if (!v.alive || !VDEF[v.type].ground || v.slung >= 0) continue;
      const pose = wirePose(v);
      if (isParked(pose)) { this.parked.push(pose); this.parkedIds[v.id] = 1; }
    }
  }

  updateVehicles() {
    const map = this.map;
    (map.railways || []).forEach((rw, line) => trainStep(this.trainOf(line), map, rw, DT));   // the armoured train: a tick on, then its cars to where it is
    for (const v of this.vehicles) {
      const D = VDEF[v.type];
      if (!v.alive) {
        if (!v.hidden) this.stepWreck(v);
        if (!v.hidden && this.tick >= v.wreckUntil) v.hidden = 1;
        if (!v.spawn.strike && !v.gone && this.tick >= v.wreckTick + this.respawnDelay(v) * TICK_RATE) this.vehicles[v.id] = this.makeVehicle(v.id, v.spawn);   // (a strike round's bomber: its slot waits for the next one off the reserve, launchBomber)
        continue;
      }
      const driver = v.occ[0] >= 0 ? this.players.get(v.occ[0]) : null;
      if (D.rail) {   // (the train's state is the server's own; a gunner's input only lays the gun: processInput)
        const T = this.trainOf(v.line), ox = v.x, oy = v.y, oz = v.z;
        v.rs = T.rs; v.rv = T.rv; v.rd = T.rd; v.rw = T.rw;
        trainPlace(v, map);
        v.vx = (v.x - ox) / DT; v.vy = (v.y - oy) / DT; v.vz = (v.z - oz) / DT;
        for (const p of this.players.values()) if (p.alive && p.s.veh < 0) trainSolid(p.s, v, PLAYER.radius, PLAYER.height, DT);   // (its hull solid, a wagon's deck to ride on)
      } else if (!driver || this.tick - v.stepTick > 8) this.afterVehicleStep(v, stepVehicle(v, null, map, DT, this.envPhys, newVehEvent(), this.slungOf(v)), !driver);
      if (v.load >= 0 && (!driver || !this.slungOf(v))) this.releaseLoad(v, 2);   // (nobody flying it, or the load gone - wrecked, back at its depot: let go)
      if (v.slung >= 0) { const c = this.vehicles[v.slung]; if (!c || !c.alive || c.load !== v.id) { v.slung = -1; v.falling = 1; } }
      // occupants
      let anyone = false;
      for (let i = 0; i < SEATS_MAX; i++) {
        if (v.occ[i] < 0) continue;
        const p = this.players.get(v.occ[i]);
        if (!p || !p.alive || p.s.veh !== v.id) { v.occ[i] = -1; continue; }
        anyone = true;
        this.syncOccupant(p, v);
      }
      if (anyone || v.slung >= 0) v.emptySince = this.tick;   // (carried on a sling: its time alone counts from where it's set down, or it went home as it was let go)
      else if (!D.cable && !D.rail && !D.plane && v.load < 0 && this.tick - v.emptySince > 75 * TICK_RATE && Math.hypot(v.x - v.spawn.x, v.z - v.spawn.z) > 40) {
        this.vehicles[v.id] = this.makeVehicle(v.id, v.spawn); continue; // abandoned: return to depot
      }
      // a boat: swimmers in its way are run down; otherwise its hull is solid and its deck walkable (boatSolid)
      if (D.boat) {
        const sp = Math.hypot(v.vx, v.vz);
        for (const p of this.players.values()) {
          if (!p.alive || p.s.veh >= 0) continue;
          if (sp > 4 && driver && p.team !== v.team && p.s.y < v.y + 0.2 && Math.hypot(p.s.x - v.x, p.s.z - v.z) < 4.6 && distToVehicle(v, p.s.x, p.s.y + 0.9, p.s.z) < PLAYER.radius) { this.damage(p, 300, driver, KW.ROADKILL, false); continue; }
          boatSolid(p.s, v, PLAYER.radius, PLAYER.height, DT);
        }
      } else if (D.ground && !this.parkedIds[v.id] && v.slung < 0) {   // roadkill & pushing infantry (a parked one pushes in processInput: parkedPush; a slung one: its drop, afterVehicleStep)
        const sp = Math.hypot(v.vx, v.vz);
        const fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw);
        for (const p of this.players.values()) {
          if (!p.alive || p.s.veh >= 0 || Math.abs(p.s.y - v.y) > 2.5) continue;
          for (const oz of D.circles) {
            const cx = v.x + fx * oz, cz = v.z + fz * oz;
            const dx = p.s.x - cx, dz = p.s.z - cz, d = Math.hypot(dx, dz), R = D.radius + PLAYER.radius;
            if (d >= R) continue;
            if (sp > 4 && driver && p.team !== v.team) { this.damage(p, 300, driver, KW.ROADKILL, false); break; }
            const k = (R - d) / (d || 1);
            p.s.x += dx * k; p.s.z += dz * k;
            break;
          }
        }
      } else if (!D.ground && v.onGround) {   // a landed helicopter is solid to soldiers on foot
        for (const p of this.players.values()) if (p.alive && p.s.veh < 0) heliPush(p.s, v, PLAYER.radius, PLAYER.height);
      }
      // vehicle vs vehicle: the same chain of hull circles used against walls (jeep 2, tank 3), so long hulls can't
      // overlap end-on; heavier vehicles shove lighter ones, and speed into the other hull is cancelled
      for (const o of this.vehicles) {
        if (o === v || !o.alive || o.id < v.id || D.cable || D.rail || v.slung >= 0 || o.slung >= 0) continue;   // (a slung load: in the air, the carrier's)
        const OD = VDEF[o.type];
        if (OD.cable || OD.rail) continue;
        if (!OD.ground && !OD.boat && !o.onGround) continue;
        if (!D.ground && !D.boat && !v.onGround) continue;
        if (Math.abs(o.y - v.y) > 3 || Math.hypot(o.x - v.x, o.z - v.z) > (D.len || 9) + (OD.len || 9)) continue;
        const ca = D.circles || [0], cb = OD.circles || [0], ra = D.radius, rb = OD.radius;
        const ma = VMASS[v.type], mb = VMASS[o.type], wa = mb / (ma + mb), wb = ma / (ma + mb);
        for (const a of ca) for (const b of cb) {
          const ax = v.x - Math.sin(v.yaw) * a, az = v.z - Math.cos(v.yaw) * a;
          const bx = o.x - Math.sin(o.yaw) * b, bz = o.z - Math.cos(o.yaw) * b;
          let dx = bx - ax, dz = bz - az; const d = Math.hypot(dx, dz), R = ra + rb;
          if (d >= R) continue;
          if (d < 1e-4) { dx = 1; dz = 0; } else { dx /= d; dz /= d; }
          const pen = R - d;
          v.x -= dx * pen * wa; v.z -= dz * pen * wa; o.x += dx * pen * wb; o.z += dz * pen * wb;
          const rel = (o.vx - v.vx) * dx + (o.vz - v.vz) * dz;           // closing speed along the contact normal
          if (rel < 0) {
            v.vx += dx * rel * wa; v.vz += dz * rel * wa; o.vx -= dx * rel * wb; o.vz -= dz * rel * wb;
          }
        }
      }
      // flown or run into one of the archipelago's carriers (out of bounds: carrierBoxes): wrecked on the spot
      if (!D.cable && !D.rail && (Math.abs(v.x) > this.map.playBound || Math.abs(v.z) > this.map.playBound) && this.inCarrier(v.x, v.y + 1, v.z, 1)) { this.destroyVehicle(v, null); continue; }
      // driven into deep water (the archipelago's sea): the engine floods - after two seconds under, it's lost
      if (D.ground && !D.cable && WATER_LEVEL - v.y > (D.tracked ? 1.8 : 1.15)) {
        v.flood = (v.flood || 0) + DT;
        if (v.flood > 2) this.damageVehicle(v, D.hp * 0.6 * DT, this.players.get(v.lastAttacker) || null, KW.WORLD, true);
      } else if (isHeli(v.type) && v.onGround && this.map.groundAt(v.x, v.z, v.y + 0.5) < WATER_LEVEL - 0.3) {
        // a helicopter down on open water (stepHeli's floor) ditches: two seconds and it's lost, as a flooded engine
        v.flood = (v.flood || 0) + DT;
        if (v.flood > 2) this.damageVehicle(v, D.hp * 0.6 * DT, this.players.get(v.lastAttacker) || null, KW.WORLD, true);
      } else v.flood = 0;
      // burning wreck-in-progress & slow self repair
      if (v.hp < D.hp * 0.25) this.damageVehicle(v, D.hp * 0.03 * DT, this.players.get(v.lastAttacker) || null, KW.WRECK, true);
      else if (this.tick - v.lastDamageTick > 10 * TICK_RATE && v.hp < D.hp * 0.6) v.hp += D.hp * 0.02 * DT;
      // lag-comp history (with the hull's tilt, so shots meet the box tilted as the vehicle is drawn)
      this.hullTilt(v);
      const h = (this.tick % HISTORY_TICKS) * VHIST;
      v.hist[h] = this.tick; v.hist[h + 1] = v.x; v.hist[h + 2] = v.y; v.hist[h + 3] = v.z; v.hist[h + 4] = v.yaw; v.hist[h + 5] = v.turret;
      v.hist[h + 6] = v.tilt[0]; v.hist[h + 7] = v.tilt[1];
    }
  }

  vehicleAt(v, rt) {
    const t0 = Math.floor(rt);
    const a = (((t0 % HISTORY_TICKS) + HISTORY_TICKS) % HISTORY_TICKS) * VHIST;
    const H = v.hist;
    if (H[a] !== t0) return v;
    return { ...v, x: H[a + 1], y: H[a + 2], z: H[a + 3], yaw: H[a + 4], turret: H[a + 5], tilt: [H[a + 6], H[a + 7]] };
  }
  // the hull's tilt [pitch, roll] as the clients draw it (groundTilt: the ground's under a tank or jeep, worked out
  // again only when it has moved or the ground changed; the sim's own for a helicopter or boat; level for a cable car
  // or an emplacement), for rayVehicle and distToVehicle
  hullTilt(v) {
    const D = VDEF[v.type], t = v.tilt;
    if (D.cable || D.fixed) { t[0] = 0; t[1] = 0; return t; }
    if (!D.ground || v.slung >= 0) { t[0] = v.pitch || 0; t[1] = v.roll || 0; return t; }   // (a slung load leans with its cable: shared/sling.js)
    const k = v.tiltKey, seq = this.craterSeq || 0, air = v.onGround ? 1e9 : v.vy;   // (in the air the tilt follows vy)
    if (k[0] === v.x && k[1] === v.z && k[2] === v.yaw && k[3] === v.y && k[4] === air && k[5] === seq) return t;
    k[0] = v.x; k[1] = v.z; k[2] = v.yaw; k[3] = v.y; k[4] = air; k[5] = seq;
    groundTilt(this.map, v, t);
    return t;
  }

  damageVehicle(v, amount, attacker, kw, silent = false) {
    amount = Number(amount) || 0;   // (never NaN into hp: a vehicle at NaN can't die or be mended, and engineers mend it for ever)
    if (!v.alive || this.phase !== 0 || VDEF[v.type].invulnerable) return;
    if (VDEF[v.type].airproof && (kw === KW.BOMB || kw === KW.WRECK)) return;   // (a bunker gun: bombs and falling bombers can't silence it)
    const occupied = v.occ.some((o) => o >= 0);
    if (attacker && attacker.team === v.team && occupied && kw !== KW.WRECK) return;
    v.hp -= amount;
    if (!silent) {
      v.lastDamageTick = this.tick;
      if (attacker) v.lastAttacker = attacker.id;
      if (attacker && amount > 0) {
        this.evTo(attacker).u8(E.VHIT).u8(v.id).u16(Math.round(amount)).u8(v.hp <= 0 ? 1 : 0);
        attacker.score += Math.round(amount * 0.15);
        if (attacker.team !== v.team) {
          const h = (v.hurtBy ||= new Map()), was = h.get(attacker.id);
          h.set(attacker.id, { d: (was && this.tick - was.t <= BONUS.vehAssistWindow * TICK_RATE ? was.d : 0) + amount, t: this.tick });   // (for the wreck's assists)
          const dr = this.crewDriver(attacker); if (dr) dr.driverAcc = (dr.driverAcc || 0) + amount * 0.15 * BONUS.driverDamage;
          this.payDriverAcc(dr);
        }
      }
      for (const id of v.occ) {
        const o = id >= 0 && this.players.get(id);
        if (o) { const src = attacker ? attacker.s : o.s; this.evTo(o).u8(E.DAMAGE).u8(attacker ? attacker.id : 255).u8(Math.min(255, Math.round(amount / 8))).pos(src.x).pos(src.z).u8(kw ?? KW.WORLD); }
      }
    }
    if (v.hp <= 0) this.destroyVehicle(v, attacker);
  }

  // seconds a wrecked vehicle takes to be back at its depot, as the tickets stand right now: the type's own time, or
  // on a level with a `respawn` rule (levels.js) eased from it toward the rule's short time as that depot's team falls
  // behind and toward its long one as it pulls ahead (a captured vehicle still counts as its depot's). Asked every
  // tick while the wreck waits, so a turn in the battle counts at once, and the long time is the most it ever waits.
  respawnDelay(v) {
    const R = this.respawnRule, usual = VDEF[v.type].respawn, range = R?.[VT_KEY[v.type]];
    if (!range) return usual;
    const team = v.spawn.team, k = clamp((this.tickets[team] - this.tickets[1 - team]) / R.lead, -1, 1);
    return k < 0 ? usual + (range[0] - usual) * -k : usual + (range[1] - usual) * k;
  }

  destroyVehicle(v, attacker) {
    if (v.load >= 0) this.releaseLoad(v, 2);   // a transport wrecked: its load falls
    if (v.slung >= 0) { const c = this.vehicles[v.slung]; if (c && c.load === v.id) this.releaseLoad(c, 2); }   // a load wrecked: the cable lets go
    v.alive = 0; v.hp = 0; v.wreckLanded = false; v.crashBy = attacker ? attacker.id : -1;
    v.wreckTick = this.tick;
    // the burnt-out wreck (its fire burns in it) stays until the vehicle respawns, but no longer than the type's own time
    v.wreckUntil = this.tick + VDEF[v.type].respawn * TICK_RATE;
    this.evAll().u8(E.VDESTROY).u8(v.id).u8(attacker ? attacker.id : 255);
    if (isPlane(v.type) && this.strike && this.phase === 0) { this.strike.air.downed++; if (attacker && attacker.team !== v.team) this.stat(attacker, 'downed'); }   // (the air war's tally)
    for (let i = 0; i < SEATS_MAX; i++) {
      const p = v.occ[i] >= 0 && this.players.get(v.occ[i]);
      v.occ[i] = -1;
      if (p && p.alive) { p.s.veh = -1; this.kill(p, attacker, KW.WRECK, false); }
    }
    if (attacker && attacker.team !== v.team) {
      attacker.score += 300; if (!VDEF[v.type].invulnerable) this.stat(attacker, 'vehicles');
      for (const [id, h] of v.hurtBy || []) {   // those who'd done their share of wrecking it
        const q = id !== attacker.id && this.players.get(id);
        if (!q || q.team !== attacker.team || h.d < BONUS.vehAssistMin * VDEF[v.type].hp || this.tick - h.t > BONUS.vehAssistWindow * TICK_RATE) continue;
        q.score += BONUS.vehAssist; this.aid(q, AID.VASSIST, attacker, BONUS.vehAssist); this.rosterDirty = true;
      }
      const dr = this.crewDriver(attacker);
      if (dr) { dr.score += BONUS.driverVehicle; this.aid(dr, AID.DRIVER, attacker, BONUS.driverVehicle); this.rosterDirty = true; }
    }
    v.hurtBy?.clear();
    this.explode(v.x, v.y + 1.2, v.z, BOOM.VEHICLE, 8, 95, 220, 4, attacker ? attacker.id : -1, KW.WRECK, [3.6, 0.7], 120, v.id);
  }

  // a wreck keeps its momentum and falls until it lands (a helicopter shot down mid-air spins in and blows up on impact)
  stepWreck(v) {
    const g = this.map.groundAt(v.x, v.z, v.y + 0.5);
    if (v.y <= g + 0.02 && v.vy <= 0) { v.y = g; v.vy = 0; v.vx = 0; v.vz = 0; v.wreckLanded = true; return; }   // resting (re-settles if a crater opens under it)
    const heli = isAir(v.type), plane = isPlane(v.type);
    v.vy -= (heli ? 13 : 18) * DT;
    const drag = 1 - DT * (heli ? 0.4 : 0.8);
    v.vx *= drag; v.vz *= drag;
    { const pb = this.map.hardBound; v.x = clamp(v.x + v.vx * DT, -pb, pb); v.z = clamp(v.z + v.vz * DT, -pb, pb); }
    v.y += v.vy * DT;
    if (plane) { v.yaw = wrapAngle(v.yaw + DT * 0.5); v.roll += DT * 1.2; v.pitch += (-0.7 - v.pitch) * DT * 0.8; }   // (a bomber going down: rolling over, nose down)
    else if (heli) { v.yaw = wrapAngle(v.yaw + DT * 2.6); v.roll += (0.5 - v.roll) * DT * 1.5; v.pitch += (-0.3 - v.pitch) * DT; }
    if (v.wreckLanded) { v.vy = Math.max(v.vy, -2); v.vx = v.vz = 0; }   // come down on water: it sinks slowly to the bottom
    const g1 = this.map.groundAt(v.x, v.z, v.y + 0.5);
    if (heli && !v.wreckLanded && g1 < WATER_LEVEL && v.y <= WATER_LEVEL) {   // a helicopter shot down over water blows up on it
      this.explode(v.x, WATER_LEVEL + 1.0, v.z, BOOM.VEHICLE, 7, 90, 200, 3.5, v.crashBy, KW.WRECK, [3.2, 0.6], 110, v.id);
      v.y = WATER_LEVEL; v.vy = -1; v.vx = v.vz = 0; v.wreckLanded = true; v.pitch = 0; v.roll = 0.35;
      v.wreckUntil = Math.max(v.wreckUntil, this.tick + 8 * TICK_RATE);
      return;
    }
    const g2 = g1;
    if (v.y <= g2) {
      const impact = v.wreckLanded ? 0 : -v.vy;
      v.y = g2; v.vy = 0; v.vx = 0; v.vz = 0; v.wreckLanded = true; v.pitch = 0; v.roll = heli ? 0.35 : 0;
      if (plane && impact > 3) this.explode(v.x, v.y + 1.0, v.z, BOOM.VEHICLE, 14, 160, 480, 7, v.crashBy, KW.WRECK, [5, 1.2], 300, v.id);   // a bomber's crash: as a stick's worth on what it hits
      else if (heli && impact > 6) this.explode(v.x, v.y + 1.0, v.z, BOOM.VEHICLE, 7, 90, 200, 3.5, v.crashBy, KW.WRECK, [3.2, 0.6], 110, v.id);   // crash
      v.wreckUntil = Math.max(v.wreckUntil, this.tick + 8 * TICK_RATE);   // stays visible a while after it comes down
    }
  }

  vehicleFire(p, v, seat, wid, inp) {
    const W = VW[wid];
    p.lastFireTick = this.tick;
    // gunners see their vehicle interpolated in the past: fire from where they saw it
    const rt = p.bot ? this.tick : clamp(inp.renderTick, this.tick - LAG_COMP_MAX_TICKS, this.tick);
    const src = seat === 0 ? v : this.vehicleAt(v, rt);
    const m = seatMuzzle(src, seat, inp.yaw, inp.pitch, [0, 0, 0]);
    const dir = seatAim(src, seat, inp.yaw, inp.pitch, [0, 0, 0]);
    if (W.kind !== 'hitscan') {
      const speed = W.speed;
      this.projectiles.push({
        id: this.projId++ & 0xffff, type: W.proj, owner: p.id, team: p.team, veh: v.id, born: this.tick,
        x: m[0], y: m[1], z: m[2], vx: dir[0] * speed + (isAir(v.type) ? v.vx : 0), vy: dir[1] * speed + (isAir(v.type) ? v.vy : 0),
        vz: dir[2] * speed + (isAir(v.type) ? v.vz : 0), life: W.life ?? 6, g: W.gravity, def: W,
        guide: W.guided ? { seat } : null,   // (a TOW: steered by its gunner's aim while they stay on the sight)
      });
      this.evAll().u8(E.VFIRE).u8(v.id).u8(seat).u8(wid).pos(m[0]).pos(m[1]).pos(m[2]).u8(HIT.NONE).i8(0).i8(0).i8(0);
      return;
    }
    shotSpread(dir, W.spread, shotSeed(p.id, inp.seq));
    const res = this.traceShot(p, m, dir, W.range, rt, v.id);
    this.shootLamps(m, dir, res.t);
    if (res.victim) this.damage(res.victim, weaponDamage({ dmgNear: W.dmg, dmgFar: W.dmg * 0.7, nearRange: 30, farRange: 120, headMul: 1.6 }, res.t, res.head), p, W.kw, res.head);
    else if (res.vehicle) this.damageVehicle(res.vehicle, W.vehDmg * (res.rear ? 1.5 : 1), p, W.kw);
    else if (res.box && res.box.destructible) this.shootBox(res.box.id, W.blockDmg, p);
    this.evAll().u8(E.VFIRE).u8(v.id).u8(seat).u8(wid).pos(res.x).pos(res.y).pos(res.z).u8(res.kind | (res.surface << 3)).i8(res.n[0] * 127).i8(res.n[1] * 127).i8(res.n[2] * 127);
  }

  // bullets cracking past an enemy bot (within ~2.5 m of the shot line) count as being fired upon
  nearMisses(p, ax, ay, az, bx, by, bz) {
    const dx = bx - ax, dy = by - ay, dz = bz - az, L2 = dx * dx + dy * dy + dz * dz || 1;
    for (const q of this.players.values()) {
      if (!q.bot || q.team === p.team || !q.alive || q.s.veh >= 0) continue;
      const qx = q.s.x, qy = q.s.y + 1.2, qz = q.s.z;
      const t = Math.max(0, Math.min(1, ((qx - ax) * dx + (qy - ay) * dy + (qz - az) * dz) / L2));
      if (Math.hypot(ax + dx * t - qx, ay + dy * t - qy, az + dz * t - qz) < 2.5) q.bot.underFire(p);
    }
  }

  // A bullet breaks the first lamp's glass on its way (o along unit dir, up to t: where it hit), and flies on
  shootLamps(o, dir, t) {
    const i = rayLamp(this.map, o[0], o[1], o[2], dir[0], dir[1], dir[2], t, this.lampsBroken);
    if (i >= 0) this.breakLamp(i);
  }
  breakLamp(i) {
    if (this.lampsBroken.has(i)) return;
    this.lampsBroken.add(i);
    this.evAll().u8(E.LAMP).u16(i);
  }

  // Shared hitscan trace: world, then lag-compensated players and vehicles
  traceShot(p, o, dir, range, rt, ignoreVeh = -1) {
    const world = this.map.raycast(o[0], o[1], o[2], dir[0], dir[1], dir[2], range);
    let best = world.t, victim = null, head = false, vehicle = null, rear = false, carrier = false;
    { const ct = this.rayCarrier(o[0], o[1], o[2], dir[0], dir[1], dir[2], best, Math.round(rt), shotN); if (ct < best) { best = ct; carrier = true; } }   // (a carrier, where the shooter saw it)
    for (const q of this.players.values()) {
      if (q === p || q.team === p.team) continue;
      if (q.s.veh >= 0 && !VDEF[this.vehicles[q.s.veh].type].seats[q.s.seat].exposed) continue;
      const hp = this.historyAt(q, rt);
      if (!hp.alive) continue;
      const ls = hp.lean ? leanShift(hp.lean, hp.yaw, lsTmp) : NO_LEAN;
      const hit = rayPlayer(o[0], o[1], o[2], dir[0], dir[1], dir[2], best, hp.x, hp.y, hp.z, hp.crouch, ls[0], ls[1], ls[2]);
      if (hit && hit.t < best) { best = hit.t; victim = q; head = hit.head; }
    }
    for (const v of this.vehicles) {
      if (!v.alive || v.hidden || v.id === ignoreVeh || VDEF[v.type].cable) continue;   // (bullets go through a cable car's windows)
      const h = this.vehicleAt(v, rt);
      const hit = rayVehicle(o[0], o[1], o[2], dir[0], dir[1], dir[2], best, h.x, h.y, h.z, h.yaw, v.type, h.tilt[0], h.tilt[1]);
      if (hit && hit.t < best) { best = hit.t; vehicle = v; rear = hit.rear; victim = null; }
    }
    for (const c of this.cargo) {   // (a container aloft: stopped by it, as by a carrier's side)
      const h = this.vehicleAt(c, rt), hit = rayVehicle(o[0], o[1], o[2], dir[0], dir[1], dir[2], best, h.x, h.y, h.z, h.yaw, c.type, h.tilt[0], h.tilt[1]);
      if (hit && hit.t < best) { best = hit.t; victim = vehicle = null; carrier = true; shotN[0] = -dir[0]; shotN[1] = -dir[1]; shotN[2] = -dir[2]; }
    }
    let kind = world.kind === 'box' ? HIT.BOX : world.kind === 'terrain' ? HIT.TERRAIN : HIT.NONE;
    const x = o[0] + dir[0] * best, y = o[1] + dir[1] * best, z = o[2] + dir[2] * best;
    if (victim) kind = HIT.PLAYER;
    else if (vehicle) kind = HIT.BOX;
    else if (carrier) return { t: best, x, y, z, kind: HIT.BOX, surface: SURFACE.METAL, n: shotN.slice(), victim: null, head: false, vehicle: null, rear: false, box: null };
    if (kind === HIT.TERRAIN && y < 0.05 && this.map.solidAt(x, z) < 0) kind = HIT.WATER;   // (ice is ground)
    const surface = vehicle ? SURFACE.METAL : kind === HIT.BOX ? impactSurface(world.box) : SURFACE.SOFT;
    return { t: best, x, y, z, kind, surface, n: vehicle ? [-dir[0], -dir[1], -dir[2]] : world.n, victim, head, vehicle, rear, box: !victim && !vehicle && world.kind === 'box' ? world.box : null };
  }

  historyAt(p, rt) {
    const t0 = Math.floor(rt), f = rt - t0;
    const a = (((t0 % HISTORY_TICKS) + HISTORY_TICKS) % HISTORY_TICKS) * PHIST;
    const b = (((t0 + 1) % HISTORY_TICKS) + HISTORY_TICKS) % HISTORY_TICKS * PHIST;
    const H = p.hist;
    if (H[a] !== t0) return { x: p.s.x, y: p.s.y, z: p.s.z, crouch: stanceOf(p.s), alive: p.s.alive, lean: p.s.lean, yaw: p.s.yaw };
    if (H[b] !== t0 + 1) return { x: H[a + 1], y: H[a + 2], z: H[a + 3], crouch: H[a + 4], alive: H[a + 5], lean: H[a + 6], yaw: H[a + 7] };
    return {
      x: H[a + 1] + (H[b + 1] - H[a + 1]) * f, y: H[a + 2] + (H[b + 2] - H[a + 2]) * f, z: H[a + 3] + (H[b + 3] - H[a + 3]) * f,
      crouch: f < 0.5 ? H[a + 4] : H[b + 4], alive: H[a + 5] && H[b + 5],
      lean: H[a + 6] + (H[b + 6] - H[a + 6]) * f, yaw: f < 0.5 ? H[a + 7] : H[b + 7],   // (the head's offset from the facing then: near enough by the nearer tick)
    };
  }

  fire(p, inp, wi, spread) {
    const W = weaponIn(p.s, wi), kw = W.kw ?? wi;   // (a primary's or the pistol's kill-feed id: KW)
    const s = p.s;
    p.lastFireTick = this.tick; p.quietFire = !!W.quiet;   // (a suppressor: bots notice it only close by)
    const [ex, ey, ez] = eyePos(s, eyeTmp);   // (leaning: from the leaned eye, as the client predicts)
    const dir = shotDirection(s.yaw, s.pitch, spread, shotSeed(p.id, inp.seq));
    if (W.kind === 'melee') {
      const rt = p.bot ? this.tick : clamp(inp.renderTick, this.tick - LAG_COMP_MAX_TICKS, this.tick);
      const res = this.traceShot(p, [ex, ey, ez], dir, W.range, rt);
      if (res.victim) {
        // from behind (attacker roughly along the victim's facing) the stab is lethal
        const vs = res.victim.s, fx = -Math.sin(vs.yaw), fz = -Math.cos(vs.yaw);
        const back = (dir[0] * fx + dir[2] * fz) / (Math.hypot(dir[0], dir[2]) || 1) > 0.45;
        this.damage(res.victim, back ? W.backstab : W.dmg, p, KW.KNIFE, false);
      }
      this.evAll().u8(E.SHOT).u8(p.id).u8(wi).pos(res.x).pos(res.y).pos(res.z).u8(res.t <= W.range ? res.kind | (res.surface << 3) : HIT.NONE).i8(res.n[0] * 127).i8(res.n[1] * 127).i8(res.n[2] * 127);
      return;
    }
    if (W.kind === 'projectile') {
      this.projectiles.push({
        id: this.projId++ & 0xffff, type: PROJ.ROCKET, owner: p.id, team: p.team, veh: -1, born: this.tick,
        x: ex + dir[0] * 0.9, y: ey + dir[1] * 0.9 - 0.08, z: ez + dir[2] * 0.9,
        vx: dir[0] * W.speed, vy: dir[1] * W.speed, vz: dir[2] * W.speed, life: 6, g: W.gravity,
        def: { ...W, proj: PROJ.ROCKET, boom: BOOM.ROCKET, kw: KW.LAUNCHER },
      });
      this.evAll().u8(E.THROW).u8(p.id).u8(1);
      return;
    }
    const rt = p.bot ? this.tick : clamp(inp.renderTick, this.tick - LAG_COMP_MAX_TICKS, this.tick);
    if (W.pellets) return this.firePellets(p, W, wi, kw, [ex, ey, ez], dir, rt, shotSeed(p.id, inp.seq));
    const res = this.traceShot(p, [ex, ey, ez], dir, W.range, rt);
    this.shootLamps([ex, ey, ez], dir, res.t);
    this.shootBeacons(p, [ex, ey, ez], dir, res.t, weaponDamage(W, res.t, false));
    this.nearMisses(p, ex, ey, ez, res.x, res.y, res.z);
    if (res.victim) this.damage(res.victim, weaponDamage(W, res.t, res.head), p, kw, res.head);
    else if (res.vehicle) this.damageVehicle(res.vehicle, RIFLE_VS_VEH[res.vehicle.type], p, kw);
    else if (res.box && res.box.destructible) this.shootBox(res.box.id, W.blockDmg, p);
    this.evAll().u8(E.SHOT).u8(p.id).u8(wi).pos(res.x).pos(res.y).pos(res.z).u8(res.kind | (res.surface << 3)).i8(res.n[0] * 127).i8(res.n[1] * 127).i8(res.n[2] * 127);
  }

  // A shotgun's shot (PRIMARIES' pellets): each pellet traced on its own (pelletDirection, the client predicts the same),
  // and what they do summed - one hit a victim (head if any pellet took the head), a vehicle a share of a rifle round a
  // pellet, a block a pellet's blockDmg each. Every pellet goes out as an E.SHOT; those after the first set bit 7 of
  // the weapon byte, so clients draw their impacts without another report, flash or casing.
  firePellets(p, W, wi, kw, o, dir, rt, seed) {
    const n = W.pellets, hits = new Map(), cars = new Map(), d = pelletTmp;
    for (let k = 0; k < n; k++) {
      pelletDirection(dir, k, n, W.pelletSpread, seed, d);
      const res = this.traceShot(p, o, d, W.range, rt);
      this.shootLamps(o, d, res.t);
      this.shootBeacons(p, o, d, res.t, weaponDamage(W, res.t, false));
      if (k === 0) this.nearMisses(p, o[0], o[1], o[2], res.x, res.y, res.z);
      if (res.victim) { const h = hits.get(res.victim) || { dmg: 0, head: false }; h.dmg += weaponDamage(W, res.t, res.head); h.head ||= res.head; hits.set(res.victim, h); }
      else if (res.vehicle) cars.set(res.vehicle, (cars.get(res.vehicle) || 0) + RIFLE_VS_VEH[res.vehicle.type] * W.vehMul);
      else if (res.box && res.box.destructible) this.shootBox(res.box.id, W.blockDmg, p);
      this.evAll().u8(E.SHOT).u8(p.id).u8(wi | (k ? 0x80 : 0)).pos(res.x).pos(res.y).pos(res.z).u8(res.kind | (res.surface << 3)).i8(res.n[0] * 127).i8(res.n[1] * 127).i8(res.n[2] * 127);
    }
    for (const [q, h] of hits) this.damage(q, h.dmg, p, kw, h.head);
    for (const [v, dmg] of cars) this.damageVehicle(v, dmg, p, kw);
  }

  throwGrenade(p) {
    const s = p.s;
    const d = dirFromAngles(s.yaw, s.pitch + 0.18);
    const ey = s.y + eyeHeight(s);
    this.projectiles.push({
      id: this.projId++ & 0xffff, type: PROJ.GRENADE, owner: p.id, team: p.team, veh: -1, born: this.tick,
      x: s.x + d[0] * 0.5, y: ey - 0.1, z: s.z + d[2] * 0.5,
      vx: d[0] * GRENADE.speed + s.vx * 0.5, vy: d[1] * GRENADE.speed + 1.5, vz: d[2] * GRENADE.speed + s.vz * 0.5,
      life: GRENADE.fuse, g: GRENADE.gravity, rest: false,
    });
    this.evAll().u8(E.THROW).u8(p.id).u8(2);
  }

  // the class gadget (Q, GADGETS): a rifleman's smoke grenade and a medic's first aid kit lobbed like a grenade, an
  // engineer's AT mine set down a pace ahead; one every cooldown, at most max of a soldier's out at once
  gadgetsOut(p, type = GADGETS[p.cls]?.proj) { let n = 0; for (const pr of this.projectiles) if (pr.type === type && pr.owner === p.id) n++; return n; }
  kitsOut(p) { return this.gadgetsOut(p, PROJ.KIT); }
  throwGadget(p) {
    const s = p.s, G = GADGETS[p.cls];
    if (!G || this.phase !== 0 || this.tick < p.kitReady || this.gadgetsOut(p) >= G.max || s.switchT > 0) return false;
    const mine = G.proj === PROJ.MINE, d = dirFromAngles(s.yaw, mine ? -0.5 : s.pitch + 0.25);
    const ey = s.y + eyeHeight(s);
    this.projectiles.push({
      id: this.projId++ & 0xffff, type: G.proj, owner: p.id, team: p.team, veh: -1, born: this.tick,
      x: s.x + d[0] * 0.5, y: mine ? s.y + 0.6 : ey - 0.15, z: s.z + d[2] * 0.5,
      vx: d[0] * G.speed + s.vx * 0.5, vy: mine ? 0 : d[1] * G.speed + 1.2, vz: d[2] * G.speed + s.vz * 0.5,
      life: G.life, g: G.gravity, rest: false,
    });
    p.kitReady = this.tick + Math.round(G.cooldown * TICK_RATE);
    this.evAll().u8(E.THROW).u8(p.id).u8(G.what);
    this.sendKits(p);
    return true;
  }
  throwKit(p) { return p.cls === CLASS.MEDIC && this.throwGadget(p); }
  // E.KIT to the soldier: how long until their next gadget, and how many are out
  sendKits(p) { if (p.conn) this.evTo(p).u8(E.KIT).u8(clamp(Math.ceil((p.kitReady - this.tick) / TICK_RATE * 10), 0, 255)).u8(this.gadgetsOut(p)); }
  // a smoke grenade's cloud: how big it is now (0 before it pops, growing, full, thinning out), and whether a line of
  // sight from a to b passes through any (bots: scan)
  smokeRadius(c) {
    const age = (this.tick - c.t0) * DT;
    if (age < 0 || age > SMOKE.dur) return 0;
    return SMOKE.radius * Math.min(1, age / SMOKE.grow, (SMOKE.dur - age) / SMOKE.fade + 0.25);
  }
  smokeBlocks(ax, ay, az, bx, by, bz) {
    if (!this.smokes.length) return false;
    const dx = bx - ax, dy = by - ay, dz = bz - az, L2 = dx * dx + dy * dy + dz * dz || 1;
    for (const c of this.smokes) {
      const r = this.smokeRadius(c) * 0.85;
      if (r <= 0) continue;
      const t = clamp(((c.x - ax) * dx + (c.y - ay) * dy + (c.z - az) * dz) / L2, 0, 1);
      const px = ax + dx * t - c.x, py = ay + dy * t - c.y, pz = az + dz * t - c.z;
      if (px * px + py * py * 2 + pz * pz < r * r) return true;   // (a cloud flatter than it is wide)
    }
    return false;
  }
  // the round's stats (newStats in constants.js), and the medals they earn: each once a round, the soldier told as it
  // comes (E.MEDAL), everyone's on the scoreboard (the roster's bits)
  stat(p, key, n = 1) {
    if (!p?.st || this.phase !== 0) return;
    p.st[key] += n;
    this.checkMedals(p);
  }
  checkMedals(p) {
    for (let i = 0; i < MEDALS.length; i++) {
      const M = MEDALS[i];
      if (!M.test || (p.medals & (1 << i)) || !M.test(p.st)) continue;
      p.medals |= 1 << i; this.rosterDirty = true;
      if (p.conn) this.evTo(p).u8(E.MEDAL).u8(i);
    }
  }
  // as a round ends: the top score's MVP, then each soldier their round in numbers (E.SUMMARY, the round-end card)
  roundSummaries() {
    const all = [...this.players.values()];
    const mvp = all.reduce((a, p) => (p.score > 0 && (!a || p.score > a.score) ? p : a), null);
    if (mvp) { mvp.medals |= 1 << MEDAL_MVP; if (mvp.conn) this.evTo(mvp).u8(E.MEDAL).u8(MEDAL_MVP); }
    const u8 = (v) => clamp(Math.round(v), 0, 255), u16 = (v) => clamp(Math.round(v), 0, 65535);
    for (const p of all) {
      if (!p.conn || p.bot) continue;
      const st = p.st || newStats(), place = 1 + all.filter((q) => q.team === p.team && q.score > p.score).length;
      this.evTo(p).u8(E.SUMMARY).u16(u16(Math.max(0, p.score))).u16(u16(p.kills)).u16(u16(p.deaths)).u8(u8(st.heads)).u8(u8(st.bestLife)).u16(u16(st.longest))
        .u8(u8(st.revives)).u16(u16(st.healed)).u16(u16(st.repaired)).u8(u8(st.captures)).u8(u8(st.vehicles)).u8(u8(st.resupplies)).u8(u8(place)).u16(p.medals).u8(u8(st.sorties)).u8(u8(st.bombsOn)).u8(u8(st.downed));
    }
    this.rosterDirty = true;
  }
  aid(q, kind, by, amount) { if (q.conn) this.evTo(q).u8(E.AID).u8(kind).u8(by ? by.id : 255).u8(clamp(Math.round(amount), 0, 255)); }
  // the driver of the vehicle p fights from, when p is its crew and not its driver (the driver's bonus: BONUS)
  crewDriver(p) {
    if (!p || p.s.veh < 0 || p.s.seat === 0) return null;
    const v = this.vehicles[p.s.veh], d = v && v.occ[0] >= 0 ? this.players.get(v.occ[0]) : null;
    return d && d !== p && d.team === p.team ? d : null;
  }
  // a driver's share of the crew's damage points, paid in whole points as it adds up
  payDriverAcc(d) { if (d && d.driverAcc >= 1) { const n = Math.floor(d.driverAcc); d.score += n; d.driverAcc -= n; this.rosterDirty = true; } }
  // the first hurt teammate on foot within reach of a kit takes it (the medic only once it's been out a moment)
  kitPickup(pr) {
    const age = (this.tick - pr.born) * DT;
    for (const q of this.players.values()) {
      if (!q.alive || q.team !== pr.team || q.s.veh >= 0 || q.health >= PLAYER.maxHealth) continue;
      if (q.id === pr.owner && age < KIT.selfAfter) continue;
      const dy = pr.y - q.s.y;
      if (dy < -0.6 || dy > 2.0 || Math.hypot(pr.x - q.s.x, pr.z - q.s.z) > KIT.reach) continue;
      const before = q.health;
      q.health = Math.min(PLAYER.maxHealth, q.health + KIT.heal);
      const medic = this.players.get(pr.owner) || null;
      this.aid(q, AID.KIT, medic, q.health - before);
      if (medic && medic !== q && medic.team === q.team) { const pts = Math.round((q.health - before) * BONUS.heal); medic.score += pts; this.aid(medic, AID.GAVE, q, pts); this.stat(medic, 'healed', q.health - before); this.rosterDirty = true; }
      return true;
    }
    return false;
  }

  // a wire-guided missile (VW guided): while its gunner stays on the launcher's sight it turns (at most W.guided
  // rad/s) toward the point their aim names as far out as it has flown, so it follows the crosshair
  steerGuided(pr, W) {
    const g = this.players.get(pr.owner), v = this.vehicles[pr.veh];
    if (!g || !g.alive || !v || !v.alive || g.s.veh !== v.id || g.s.seat !== pr.guide.seat) { pr.guide = null; return; }
    const m = seatMuzzle(v, pr.guide.seat, g.s.yaw, g.s.pitch, guideM), a = seatAim(v, pr.guide.seat, g.s.yaw, g.s.pitch, guideA);
    const flown = Math.hypot(pr.x - m[0], pr.y - m[1], pr.z - m[2]) + 25;
    const tx = m[0] + a[0] * flown - pr.x, ty = m[1] + a[1] * flown - pr.y, tz = m[2] + a[2] * flown - pr.z, tl = Math.hypot(tx, ty, tz) || 1;
    const sp = Math.hypot(pr.vx, pr.vy, pr.vz) || 1, k = Math.min(1, W.guided * DT);
    let vx = pr.vx / sp + (tx / tl - pr.vx / sp) * k, vy = pr.vy / sp + (ty / tl - pr.vy / sp) * k, vz = pr.vz / sp + (tz / tl - pr.vz / sp) * k;
    const l = Math.hypot(vx, vy, vz) || 1;
    pr.vx = vx / l * sp; pr.vy = vy / l * sp; pr.vz = vz / l * sp;
    pr.vy -= pr.g * DT;   // (the motor holds it up: no drop while it's steered)
  }
  // a flak round within its fuse's reach of an enemy helicopter
  flakNear(pr, W) {
    for (const v of this.vehicles) {
      if (!v.alive || v.hidden || !isAir(v.type) || v.team === pr.team || v.onGround) continue;
      if (isPlane(v.type)) {   // a bomber: bursting within reach of its airframe (31 m of wing, not its middle) - its splinters through the skin, less the further off
        if (Math.hypot(v.x - pr.x, v.z - pr.z) > 30) continue;
        const d = distToVehicle(v, pr.x, pr.y, pr.z, v.tilt?.[0] || 0, v.tilt?.[1] || 0), R = W.radius + STRIKE.flakReach;
        if (d >= R) continue;
        this.damageVehicle(v, W.vehDmg * STRIKE.flakK * (1 - 0.6 * d / R), this.players.get(pr.owner) || null, W.kw);
        return true;
      }
      if (Math.hypot(v.x - pr.x, v.y + VDEF[v.type].cy - pr.y, v.z - pr.z) < W.fuse) return true;
    }
    return false;
  }

  updateProjectiles() {
    const map = this.map;
    if (this.smokes.length && (this.tick - this.smokes[0].t0) * DT > SMOKE.dur) this.smokes.shift();   // (in the order they popped)
    // (over a copy: a blast may take others out of the list as it goes - spawn beacons, hurtBeacon - which, spliced out
    // under a running index, had run it past the end, or handled a rocket twice; each is taken out by itself, dropProj)
    const list = this.projectiles.slice();
    for (let i = list.length - 1; i >= 0; i--) {
      const pr = list[i];
      if (pr.gone) continue;
      pr.life -= DT;
      if (pr.type !== PROJ.GRENADE && pr.type !== PROJ.KIT && pr.type !== PROJ.SMOKE && pr.type !== PROJ.MINE && pr.type !== PROJ.BEACON) {
        const W = pr.def;
        if (pr.guide) this.steerGuided(pr, W);
        if (W.fuse && this.flakNear(pr, W)) {   // a flak round passing a helicopter: it bursts there
          this.explode(pr.x, pr.y, pr.z, W.boom, W.radius, W.dmg, W.blockDmg, W.blockRadius, pr.owner, W.kw, W.crater, W.vehDmg, -1, this.trainShot(pr));
          this.dropProj(pr);
          continue;
        }
        pr.vy += pr.g * DT;
        const sp = Math.hypot(pr.vx, pr.vy, pr.vz), L = sp * DT;
        const dx = pr.vx / sp, dy = pr.vy / sp, dz = pr.vz / sp;
        const hit = map.raycast(pr.x, pr.y, pr.z, dx, dy, dz, L);
        let t = hit.kind ? hit.t : Infinity, hv = null, rear = false;
        for (const o of this.players.values()) {
          if (!o.alive || o.id === pr.owner || o.s.veh >= 0) continue;
          const r = rayPlayer(pr.x, pr.y, pr.z, dx, dy, dz, Math.min(L, t), o.s.x, o.s.y, o.s.z, stanceOf(o.s));
          if (r && r.t < t) t = r.t;
        }
        for (const v of this.vehicles) {
          if (!v.alive || v.hidden || (v.id === pr.veh && this.tick - pr.born < 20)) continue;
          const r = rayVehicle(pr.x, pr.y, pr.z, dx, dy, dz, Math.min(L, t), v.x, v.y, v.z, v.yaw, v.type, v.tilt[0], v.tilt[1]);
          if (r && r.t < t) { t = r.t; hv = v; rear = r.rear; }
        }
        for (const c of this.cargo) {   // a container aloft: it bursts on it
          const r = rayVehicle(pr.x, pr.y, pr.z, dx, dy, dz, Math.min(L, t), c.x, c.y, c.z, c.yaw, c.type, c.tilt[0], c.tilt[1]);
          if (r && r.t < t) { t = r.t; hv = null; }
        }
        { const ct = this.rayCarrier(pr.x, pr.y, pr.z, dx, dy, dz, Math.min(L, t)); if (ct < t) { t = ct; hv = null; } }   // (a carrier's hull: it bursts there)
        if (t <= L || pr.life <= 0 || pr.y < -3) {
          const tt = Number.isFinite(t) ? Math.max(0, t - 0.15) : L;
          const owner = this.players.get(pr.owner) || null;
          if (hv) this.damageVehicle(hv, W.vehDmg * (rear ? 1.5 : 1), owner, W.kw);
          this.explode(pr.x + dx * tt, pr.y + dy * tt, pr.z + dz * tt, W.boom, W.radius, W.dmg, W.blockDmg, W.blockRadius, pr.owner, W.kw, W.crater, W.vehDmg * 0.45, hv ? hv.id : -1, this.trainShot(pr));
          this.dropProj(pr);
          continue;
        }
        pr.x += pr.vx * DT; pr.y += pr.vy * DT; pr.z += pr.vz * DT;
      } else {
        if (!pr.rest) {
          pr.vy += pr.g * DT;
          const sp = Math.hypot(pr.vx, pr.vy, pr.vz);
          if (sp > 1e-3) {
            const L = sp * DT, dx = pr.vx / sp, dy = pr.vy / sp, dz = pr.vz / sp;
            const hit = map.raycast(pr.x, pr.y, pr.z, dx, dy, dz, L + 0.08);
            if (hit.kind) {
              const n = hit.n, t = Math.max(0, hit.t - 0.08);
              pr.x += dx * t; pr.y += dy * t; pr.z += dz * t;
              const vd = pr.vx * n[0] + pr.vy * n[1] + pr.vz * n[2];
              pr.vx = (pr.vx - 2 * vd * n[0]) * GRENADE.restitution;
              pr.vy = (pr.vy - 2 * vd * n[1]) * GRENADE.restitution;
              pr.vz = (pr.vz - 2 * vd * n[2]) * GRENADE.restitution;
              if (n[1] > 0.6 && (pr.type === PROJ.MINE || Math.hypot(pr.vx, pr.vy, pr.vz) < 1.2)) { pr.rest = true; pr.vx = pr.vy = pr.vz = 0; }   // (a mine lies where it lands)
            } else { pr.x += pr.vx * DT; pr.y += pr.vy * DT; pr.z += pr.vz * DT; }
          }
          const g = map.solidAt(pr.x, pr.z);   // (grenades rest on ice)
          if (pr.y < g + 0.06) { pr.y = g + 0.06; if (pr.vy < 0) pr.vy = -pr.vy * GRENADE.restitution; pr.vx *= 0.7; pr.vz *= 0.7; }
        }
        if (pr.type === PROJ.BEACON) {   // stands till wrecked, its life is out, or its leader leaves the squad
          const o = this.players.get(pr.owner);
          if (pr.life <= 0 || !o || o.team !== pr.team || o.squad !== pr.squad) { this.dropProj(pr); if (o) o.beaconMark = null; }
          continue;
        }
        if (pr.type === PROJ.SMOKE) {   // pops after its fuse: the cloud (this.smokes, E.SMOKE); the canister smokes on till its life ends
          if (!pr.popped && (this.tick - pr.born) * DT >= SMOKE.fuse) {
            pr.popped = true;
            const c = { x: pr.x, y: pr.y + SMOKE.rise, z: pr.z, t0: this.tick };
            this.smokes.push(c);
            this.evAll().u8(E.SMOKE).pos(pr.x).pos(pr.y).pos(pr.z);
          }
          if (pr.life <= 0 || pr.y < -3) { this.dropProj(pr); const o = this.players.get(pr.owner); if (o) this.sendKits(o); }
          continue;
        }
        if (pr.type === PROJ.MINE) {   // armed once it lies still: an enemy ground vehicle over it sets it off
          const owner = this.players.get(pr.owner) || null;
          let gone = pr.life <= 0 || pr.y < -3 || !owner;   // (an engineer who left takes their mines)
          if (!gone && pr.rest && (this.tick - pr.born) * DT >= MINE.arm) {
            for (const v of this.vehicles) {
              const D = VDEF[v.type];
              if (!v.alive || v.hidden || !D.ground || v.team === pr.team || Math.abs(v.y - pr.y) > 1.5) continue;
              if (distToVehicle(v, pr.x, v.y + D.cy, pr.z) > MINE.reach) continue;
              this.damageVehicle(v, MINE.vehDmg, owner, KW.MINE);
              this.explode(pr.x, pr.y + 0.15, pr.z, BOOM.ROCKET, MINE.radius, MINE.dmg, MINE.blockDmg, MINE.blockRadius, pr.owner, KW.MINE, MINE.crater, 0, v.id);
              gone = true;
              break;
            }
          }
          if (gone) { this.dropProj(pr); if (owner) this.sendKits(owner); }
          continue;
        }
        if (pr.type === PROJ.KIT) {   // (no fuse: taken, or gone at the end of its life)
          if (this.kitPickup(pr) || pr.life <= 0 || pr.y < -3) {
            this.dropProj(pr);
            const medic = this.players.get(pr.owner);
            if (medic) this.sendKits(medic);
          }
          continue;
        }
        if (pr.life <= 0) {
          this.explode(pr.x, pr.y + 0.1, pr.z, BOOM.GRENADE, GRENADE.radius, GRENADE.dmg, GRENADE.blockDmg, GRENADE.blockRadius, pr.owner, KW.GRENADE, GRENADE.crater, GRENADE.vehDmg);
          this.dropProj(pr);
        }
      }
    }
  }

  // a round striking a block: a red barrel catches fire, anything else is worn down
  shootBox(id, dmg, p) {
    if (this.barrels.fuel.has(id)) return this.lightBarrel(id, p.id);
    const out = damageBox(this.map, id, dmg);
    if (out.length) this.onDestroyed(out);
  }
  lightBarrel(id, by, blast = false) {
    const q = this.barrels.light(id, this.tick, by, blast);
    if (q) this.evAll().u8(E.IGNITE).u16(id).u8(this.fuseLeft(q));
  }
  fuseLeft(q) { return clamp(Math.round((q.at - this.tick) / TICK_RATE * 10), 0, 255); }
  // the red barrels whose fuse is out go up: the kills are whoever lit them's
  updateBarrels() {
    if (!this.barrels.burning.size) return;
    for (const q of this.barrels.due(this.tick)) {
      const out = [];
      destroyBox(this.map, q.id, out);   // (first: it would stand in its own blast's way)
      this.explode(q.x, q.y + 0.5, q.z, BOOM.BARREL, BARREL.radius, BARREL.dmg, BARREL.blockDmg, BARREL.blockRadius, q.by, KW.BARREL, BARREL.crater, BARREL.vehDmg);
      if (out.length) this.onDestroyed(out);
    }
  }

  // a shell fired by the armoured train's own guns (pr.veh a car of it): its blast leaves the railway's track alone
  trainShot(pr) {
    const v = pr.veh >= 0 ? this.vehicles[pr.veh] : null;
    return !!v && !!VDEF[v.type].rail;
  }
  // the railway's track pieces (map.railways[].pieces), as a set of box ids
  trackIds() {
    if (this._track?.map !== this.map) this._track = { map: this.map, ids: new Set((this.map.railways || []).flatMap((rw) => rw.pieces || [])) };
    return this._track.ids;
  }
  // spareTrack: a blast of the train's own (trainShot) - the track it runs on isn't cut by it
  explode(x, y, z, boom, radius, dmg, blockDmg, blockRadius, ownerId, weapon, crater = null, vehDmg = dmg, excludeVeh = -1, spareTrack = false) {
    if (weapon === KW.BOMB && this.strike && this.phase === 0) this.bombLanded(x, z, ownerId, blockRadius);
    for (let i = this.projectiles.length - 1; i >= 0; i--) {   // (spawn beacons in reach: wrecked)
      const pr = this.projectiles[i];
      if (pr.type === PROJ.BEACON && Math.hypot(pr.x - x, pr.y - y, pr.z - z) < Math.max(BEACON.blast, radius * 0.5)) this.hurtBeacon(pr, BEACON.hp);
    }
    const q = (v) => Math.round(v * 64) / 64; // match wire quantization so craters are identical on clients
    x = q(x); y = q(y); z = q(z);
    const owner = this.players.get(ownerId) || null;
    let cr = 0, cd = 0;
    const g = this.map.heightAt(x, z), top = this.map.solidAt(x, z);   // (top: the ice over frozen water)
    if (crater && y - top < 1.6 && (g > -0.8 || top > g)) {   // (on the ice: breaks it, deformCrater)
      cr = Math.round(crater[0] * 20) / 20; cd = Math.round(crater[1] * 100) / 100;
      deformCrater(this.map, x, z, cr, cd); this.craterSeq = (this.craterSeq || 0) + 1;   // (hullTilt: the ground under a vehicle may have changed)
    }
    this.evAll().u8(E.EXPLODE).u8(boom).pos(x).pos(y).pos(z).u8(Math.round(cr * 20)).u8(Math.round(cd * 100));
    for (const o of this.players.values()) {
      if (!o.alive) continue;
      if (o.s.veh >= 0 && !VDEF[this.vehicles[o.s.veh].type].seats[o.s.seat].exposed) continue;
      const cy = o.s.y + playerHeight(o.s) * 0.5;
      const d = Math.hypot(o.s.x - x, cy - y, o.s.z - z);
      if (d >= radius) continue;
      let f = 1 - d / radius;
      if (!this.map.visible(x, y + 0.25, z, o.s.x, cy, o.s.z)) f *= 0.3;
      const amount = dmg * Math.pow(f, 1.3);
      if (amount >= 1) this.damage(o, amount, owner, weapon, false);
    }
    for (const v of this.vehicles) {
      if (!v.alive || v.hidden || v.id === excludeVeh) continue;
      const d = distToVehicle(v, x, y, z, v.tilt[0], v.tilt[1]);
      if (d < radius * 0.8) this.damageVehicle(v, vehDmg * (1 - d / (radius * 0.8)), owner, weapon);
    }
    if (cr) this.looseCheck = true;
    this.blastOwner = owner;   // credited if this brings a mast down on someone
    const track = spareTrack ? this.trackIds() : null, fuel = this.barrels.fuel;   // (a red barrel isn't broken by it but lit: below)
    const out = damageBoxesInRadius(this.map, x, y, z, blockRadius, blockDmg, [], { has: (id) => fuel.has(id) || !!track?.has(id) }, weapon === KW.BOMB);
    for (const [id, p] of fuel) if (Math.hypot(p.x - x, p.y + 0.45 - y, p.z - z) < blockRadius + 0.3) this.lightBarrel(id, ownerId, true);
    if (boom !== BOOM.GRENADE) {
      // big blasts topple nearby trees and lamp posts
      const tr = Math.min(3.2, blockRadius);
      for (const b of this.map.queryBoxes(x - tr, y - 3, z - tr, x + tr, y + 3, z + tr, [])) if (b.kind === KIND.TRUNK || b.prop === 'tpole') destroyBox(this.map, b.id, out);
    }
    if (out.length) this.onDestroyed(out);
    this.wildfire.blast(x, y, z, boom, this.fireEnv().wet);   // a tree or bush beside it may catch fire (server/wildfire.js)
    // the blast wave breaks the lamps' glass round it (one behind a wall too: a rocket's shock is no ray)
    const lamps = this.map.lamps || [], LR = Math.max(2.5, blockRadius * 1.3);
    for (let i = 0; i < lamps.length; i++) {
      if (this.lampsBroken.has(i) || !this.map.alive[lamps[i].boxId]) continue;
      const h = lampHead(lamps[i]);
      if ((h[0] - x) ** 2 + (h[1] - y) ** 2 + (h[2] - z) ** 2 < LR * LR) this.breakLamp(i);
    }
    // containers: too tough to blow apart, but a blast shoves them along the ground
    const SR = boom === BOOM.GRENADE ? 6 : 9;
    for (const b of this.map.queryBoxes(x - SR, y - 4, z - SR, x + SR, y + 4, z + SR, [])) if (b.shove) this.shoveBox(b, x, z, boom);
  }

  // A blast at (x, z) pushes box b straight away from it, up to 1.8 m (a grenade) or 4.2 m (a rocket or shell) when
  // it goes off right against it, sliding until something solid (another box, a soldier) is in the way. The new
  // corner is quantized to wire precision before it's applied, so every client moves it to exactly the same place.
  shoveBox(b, x, z, boom) {
    const grenade = boom === BOOM.GRENADE, R = grenade ? 6 : 9, maxPush = grenade ? 1.8 : 4.2;
    const hx = (b.max[0] - b.min[0]) / 2, hz = (b.max[2] - b.min[2]) / 2, cx = b.min[0] + hx, cz = b.min[2] + hz;
    const d = Math.hypot(clamp(x, b.min[0], b.max[0]) - x, clamp(z, b.min[2], b.max[2]) - z);
    if (d >= R) return;
    if (b.placed && b.min[1] > this.map.heightAt(cx, cz) + 1) return;   // (set down on a roof, a deck or another: it stays there)
    let dx = cx - x, dz = cz - z; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
    const want = maxPush * Math.pow(1 - d / R, 0.8), tmp = [];
    let moved = 0;
    for (let s = 0.2; s <= want + 1e-6; s += 0.2) {
      const nx = cx + dx * s, nz = cz + dz * s, ny = this.map.heightAt(nx, nz);
      if (Math.abs(nx) + hx > this.map.playBound - 2 || Math.abs(nz) + hz > this.map.playBound - 2 || ny < 0.2) break;
      if (this.map.queryBoxes(nx - hx + 0.05, ny + 0.25, nz - hz + 0.05, nx + hx - 0.05, ny + (b.max[1] - b.min[1]), nz + hz - 0.05, tmp).some((o) => o !== b && o.kind !== KIND.FLOOR)) break;
      if ([...this.players.values()].some((p) => p.alive && p.s.veh < 0 && Math.abs(p.s.x - nx) < hx + 0.4 && Math.abs(p.s.z - nz) < hz + 0.4 && p.s.y < ny + 2.6)) break;
      moved = s;
    }
    if (moved < 0.2) return;
    const q = (v) => Math.round(v * 64) / 64;
    const nx = cx + dx * moved, nz = cz + dz * moved;
    const x0 = q(nx - hx), z0 = q(nz - hz), y0 = q(Math.min(this.map.heightAt(nx - hx * 0.8, nz - hz * 0.8), this.map.heightAt(nx + hx * 0.8, nz + hz * 0.8), this.map.heightAt(nx, nz)) - 0.03);
    this.looseCheck = true;
    if (b.placed) { const f = this.map.frames[b.fr]; this.standBox(b, nx, y0, nz, f.c, f.s, 2); return; }   // (carried by an HC-40 before: turned any way)
    this.map.moveBox(b.id, x0, y0, z0);
    this.evAll().u8(E.SHOVE).u16(b.id).pos(x0).pos(y0).pos(z0);
  }

  // ids may carry ids.fell (blocks that lost structural support): sent with bit 15 set so clients animate the fall
  onDestroyed(ids) {
    for (const id of ids) this.destroyed.push(id);
    this.looseCheck = true;
    const w = this.evAll().u8(E.DESTROY).u16(ids.length);
    for (const id of ids) w.u16(id | (ids.fell && ids.fell.has(id) ? 0x8000 : 0));
    this.checkTowers(ids);
    if (this.strike) this.checkBunkers();
  }

  // A mast with two fundaments gone starts to fall now and lands TOWER.fall seconds later (updateTowers), when its
  // fallen colliders switch on and anyone under it is crushed. Both moments go out as TOPPLE events.
  checkTowers(ids) {
    this.map.towers.forEach((t, ti) => {
      if (t.dir >= 0) return;
      for (const id of ids) { const b = this.map.boxes[id]; if (b.tower === ti && b.foot !== undefined && t.firstLost < 0) t.firstLost = b.foot; }
      const dir = towerFallDir(this.map, t);
      if (dir < 0) return;
      toppleTower(this.map, t, dir);
      t.landTick = this.tick + Math.round(TOWER.fall * TICK_RATE);
      t.by = this.blastOwner ?? -1;
      this.evAll().u8(E.TOPPLE).u8(ti).u8(dir).u8(0);
      this.log(`[game] mast ${ti} (${TEAM_NAMES[t.team]?.toLowerCase() ?? "no team"}) toppling (dir ${dir})`);
      // the mast's team loses tickets, the other side gains some (never above the starting count) and whoever
      // brought it down scores
      if (this.phase === 0) {
        const own = t.team, foe = 1 - own;
        if (!this.strike) {   // (a strike round has no tickets of its own: they mirror the base and the bombers)
          this.tickets[own] = Math.max(0, this.tickets[own] - TOWER_TICKETS.lost);
          this.tickets[foe] = Math.min(this.startTickets, this.tickets[foe] + TOWER_TICKETS.gained);
        }
        const by = this.players.get(t.by);
        if (by && by.team === foe) { by.score += TOWER_TICKETS.score; this.stat(by, 'masts'); }
        this.checkRoundEnd();
      }
    });
  }

  updateTowers() {
    this.map.towers.forEach((t, ti) => {
      if (t.dir < 0 || t.landed || this.tick < t.landTick) return;
      landTower(this.map, t);
      this.evAll().u8(E.TOPPLE).u8(ti).u8(t.dir).u8(1);
      const by = this.players.get(t.by) || null, tmp = [];
      for (const p of this.players.values()) {
        if (!p.alive || p.s.veh >= 0) continue;
        const s = p.s, r = PLAYER.radius;
        if (this.map.queryBoxes(s.x - r, s.y, s.z - r, s.x + r, s.y + PLAYER.height, s.z + r, tmp).some((b) => b.tower === ti && b.foot === undefined)) this.kill(p, by && by !== p ? by : null, KW.MAST, false);   // crushed: the mast's kill (whoever brought it down gets the credit)
      }
      for (const v of this.vehicles) {
        if (!v.alive || v.hidden) continue;
        if (this.map.queryBoxes(v.x - 2, v.y, v.z - 2, v.x + 2, v.y + 2, v.z + 2, tmp).some((b) => b.tower === ti && b.foot === undefined)) this.damageVehicle(v, 450, by, KW.WORLD);
      }
    });
  }

  damage(victim, amount, attacker, weapon, head) {
    if (!victim.alive || this.phase !== 0) return;
    if (attacker && attacker !== victim && attacker.team === victim.team) return;
    if (victim.bot && attacker && attacker !== victim) victim.bot.underFire(attacker);
    amount = Math.max(1, Math.round(amount));
    victim.health -= amount;
    victim.lastDamageTick = this.tick;
    const src = attacker ? attacker.s : victim.s;
    this.evTo(victim).u8(E.DAMAGE).u8(attacker ? attacker.id : 255).u8(Math.min(255, amount)).pos(src.x).pos(src.z).u8(weapon ?? KW.WORLD);
    const killed = victim.health <= 0;
    if (attacker && attacker !== victim) {
      this.evTo(attacker).u8(E.HIT).u8(victim.id).u8(Math.min(255, amount)).u8((head ? 1 : 0) | (killed ? 2 : 0) | (((weapon ?? KW.WORLD) & 31) << 2));
      attacker.score += Math.round(amount * 0.5);
      if (attacker.team !== victim.team) {
        const h = (victim.hurtBy ||= new Map()), was = h.get(attacker.id);
        h.set(attacker.id, { d: (was && this.tick - was.t <= BONUS.assistWindow * TICK_RATE ? was.d : 0) + amount, t: this.tick });   // (for the kill's assists)
        const dr = this.crewDriver(attacker); if (dr) dr.driverAcc = (dr.driverAcc || 0) + amount * 0.5 * BONUS.driverDamage;
        this.payDriverAcc(dr);
      }
    }
    if (killed) this.kill(victim, attacker, weapon, head);
  }

  kill(victim, attacker, weapon, head, silent = false) {
    if (!silent && attacker && attacker !== victim && attacker.team !== victim.team) {
      // a kill on an enemy someone else on the team spotted: the spotter's assist
      const spotter = victim.spotUntil > this.tick && victim.spotTeam === attacker.team ? this.players.get(victim.spotBy) : null;
      if (spotter && spotter !== attacker && spotter.team === attacker.team) { spotter.score += SPOT.assist; this.aid(spotter, AID.SPOT, attacker, SPOT.assist); this.stat(spotter, 'spots'); this.rosterDirty = true; }
      // everyone else who'd done their share of the damage lately: an assist
      for (const [id, h] of victim.hurtBy || []) {
        const q = id !== attacker.id && this.players.get(id);
        if (!q || q.team !== attacker.team || h.d < BONUS.assistMin || this.tick - h.t > BONUS.assistWindow * TICK_RATE) continue;
        q.score += BONUS.assist; this.aid(q, AID.ASSIST, victim, BONUS.assist); this.rosterDirty = true;
      }
      // a kill from a vehicle's gun: its driver drove them there
      const dr = this.crewDriver(attacker);
      if (dr) { dr.score += BONUS.driverKill; this.aid(dr, AID.DRIVER, attacker, BONUS.driverKill); this.rosterDirty = true; }
      // a kill near the point the attacker's squad was ordered to
      const ord = this.squadOrder(attacker);
      if (ord && (ord.kind === CALLOUT.GO || ord.kind === CALLOUT.DEFEND || ord.kind === CALLOUT.OBJECTIVE)) {
        const at = ord.kind === CALLOUT.OBJECTIVE ? this.map.flags[ord.target] : ord;
        if (at && Math.hypot(attacker.s.x - at.x, attacker.s.z - at.z) < ORDER.near) this.orderPaid(attacker, ORDER.kill);
      }
    }
    victim.spotUntil = 0; victim.hurtBy?.clear();
    this.leaveVehicle(victim, false);
    victim.s.alive = 0;
    victim.health = 0;
    victim.spawnChoice = victim.bot ? victim.spawnChoice : -1;
    victim.respawnTick = this.tick + (silent ? 1 : RESPAWN_TIME * TICK_RATE);
    if (silent) return;
    victim.deathTick = this.tick; victim.deathPos = [victim.s.x, victim.s.y, victim.s.z];
    const deploy = victim.deployment;
    if (deploy && this.tick - deploy.tick <= 5 * TICK_RATE) {
      const x = 10 * Math.floor(deploy.x / 10), z = 10 * Math.floor(deploy.z / 10);
      const key = `${victim.team}/${x}/${z}`;
      const cell = this.spawnDeaths.get(key) ?? { team: victim.team, x, z, count: 0 };
      cell.count++;
      this.spawnDeaths.set(key, cell);
    }
    victim.deployment = null;
    victim.deaths++;
    if (this.phase === 0 && !this.strike) this.tickets[victim.team] = Math.max(0, this.tickets[victim.team] - 1);
    if (attacker && attacker !== victim) { attacker.kills++; attacker.score += 100 + (head ? 50 : 0); }
    if (victim.st) victim.st.life = 0;
    if (attacker && attacker !== victim && attacker.team !== victim.team && attacker.st) {   // (the round's stats: medals and the summary)
      const st = attacker.st, now = this.tick * DT;
      if (head) st.heads++;
      st.bestLife = Math.max(st.bestLife, ++st.life);
      st.burst = st.burst.filter((t) => now - t <= 4); st.burst.push(now); st.bestBurst = Math.max(st.bestBurst, st.burst.length);
      if (weapon === KW.KNIFE) st.knife++;
      const from = attacker.alive ? attacker.s : null;
      if (from && victim.deathPos) st.longest = Math.max(st.longest, Math.round(Math.hypot(victim.deathPos[0] - from.x, victim.deathPos[1] - from.y, victim.deathPos[2] - from.z)));
      this.checkMedals(attacker);
    }
    if (attacker && attacker !== victim && (!attacker.bot || !victim.bot)) this.logKill(victim, attacker, weapon, head);
    this.evAll().u8(E.KILL).u8(attacker ? attacker.id : 255).u8(victim.id).u8(weapon).u8(head ? 1 : 0);
    this.checkRoundEnd();
  }

  // a kill a human was in (by or of), to the log: who, what with, from how far, from which seat - to check bots' reach
  logKill(victim, attacker, weapon, head) {
    const a = attacker.s, d = victim.deathPos, v = a.veh >= 0 ? this.vehicles[a.veh] : null;
    const vt = v ? Object.keys(VT).find((k) => VT[k] === v.type)?.toLowerCase() : null;
    const dist = d ? Math.round(Math.hypot(d[0] - a.x, d[1] - a.y, d[2] - a.z)) : -1;
    this.log(`[kill] ${attacker.name}${attacker.bot ? ' (bot)' : ''} -> ${victim.name}${victim.bot ? ' (bot)' : ''} ${KW_NAMES[weapon] ?? weapon}${head ? ' head' : ''} ${dist} m${vt ? ` from ${vt} seat ${a.seat}` : ''}${attacker.alive ? '' : ' (dead)'} at ${Math.round(a.x)},${Math.round(a.z)}`);
  }

  // medic revive: USE next to a teammate who fell in the last few seconds brings them back where they lay
  // Doors: USE swings the door the soldier is at and facing (doorAt in map.js picks it, same as the client's prompt).
  // A door won't shut on anyone standing in its opening.
  tryDoor(p) {
    const d = doorAt(this.map, p.s);
    if (!d) return false;
    if (d.open) {
      const b = this.map.boxes[d.boxId];
      for (const q of this.players.values()) {
        if (!q.alive || q.s.veh >= 0) continue;
        const r = PLAYER.radius;
        if (!(q.s.x + r > b.min[0] && q.s.x - r < b.max[0] && q.s.z + r > b.min[2] && q.s.z - r < b.max[2] && q.s.y < b.max[1] && q.s.y + PLAYER.height > b.min[1])) continue;
        if (b.fr === undefined) return true;
        const [nx, nz] = this.map.nearestXZ(b, q.s.x, q.s.z, [0, 0]);   // a turned house's door: the leaf itself, not its world bounds
        if ((nx - q.s.x) ** 2 + (nz - q.s.z) ** 2 < r * r) return true;
      }
    }
    this.swingDoor(d, !d.open, doorAway(this.map, d, p.s.x, p.s.z));
    return true;
  }
  // E.DOOR: 0 shut, 1 open into the house, 2 open out of it (away from whoever opened it)
  swingDoor(d, open, swing = 1) {
    setDoor(this.map, d, open, swing);
    this.evAll().u8(E.DOOR).u16(d.id).u8(open ? (d.swing < 0 ? 2 : 1) : 0);
  }
  // bots don't use the key: a shut door opens for a bot that walks up to it
  botDoors() {
    for (const p of this.players.values()) {
      if (!p.bot || !p.alive || p.s.veh >= 0) continue;
      for (const d of this.map.doors) {
        if (d.open || !this.map.alive[d.boxId]) continue;
        const [cx, cz] = doorMid(this.map, d);
        if (Math.abs(p.s.x - cx) < 1.3 && Math.abs(p.s.z - cz) < 1.3 && Math.abs(p.s.y - d.y) < 1.5 && doorUsable(this.map, d)) this.swingDoor(d, true, doorAway(this.map, d, p.s.x, p.s.z));
      }
    }
  }

  tryRevive(p) {
    if (p.cls !== CLASS.MEDIC || !p.alive || this.phase !== 0) return false;
    let best = null, bd = ABILITY.reviveRange;
    for (const q of this.players.values()) {
      if (q === p || q.team !== p.team || q.alive || !q.deathPos || this.tick - q.deathTick > ABILITY.reviveWindow * TICK_RATE) continue;
      const d = Math.hypot(q.deathPos[0] - p.s.x, q.deathPos[2] - p.s.z);
      if (d < bd && Math.abs(q.deathPos[1] - p.s.y) < 1.6) { bd = d; best = q; }
    }
    if (!best) return false;
    const s = best.s;
    resetLoadout(s, primaryFor(best.cls, best.primChoice), best.attChoice || 0);
    s.x = best.deathPos[0]; s.y = best.deathPos[1]; s.z = best.deathPos[2]; s.pitch = 0; s.alive = 1; s.onGround = 1; s.veh = -1;
    best.health = ABILITY.reviveHealth; best.lastDamageTick = this.tick; best.inputs.length = 0; best.safeFall = false;
    best.spawnChoice = -1; best.deathPos = null; best.callout = null; best.deaths = Math.max(0, best.deaths - 1);
    if (!this.strike) this.tickets[best.team]++;   // a revive refunds the ticket the death cost
    p.score += BONUS.revive; this.stat(p, 'revives'); this.aid(p, AID.REVIVED, best, BONUS.revive);
    if (best.bot) best.bot.onSpawn();
    this.evAll().u8(E.REVIVE).u8(p.id).u8(best.id);
    this.rosterDirty = true;
    return true;
  }

  // class auras, ten times a second: medics heal, riflemen hand out ammo; an engineer standing at a damaged friendly
  // vehicle (on foot, nearly still, neither firing nor aiming) gets the tools out and repairs it (p.repairing: the
  // stance byte's bit 2, so everyone sees the work). Whoever is helped hears of it (E.AID).
  updateAbilities() {
    if (this.tick % 6 !== 0) return;
    const dt = 6 * DT, R = ABILITY.radius;
    for (const p of this.players.values()) {
      const was = p.repairing; p.repairing = -1;
      const moved = Math.hypot(p.s.x - (p.abX ?? p.s.x), p.s.z - (p.abZ ?? p.s.z)) / dt; p.abX = p.s.x; p.abZ = p.s.z;   // (really moved: walking into a hull goes nowhere)
      if (!p.alive || p.s.veh >= 0) continue;
      if (p.cls === CLASS.MEDIC) {
        for (const q of this.players.values()) {
          if (!q.alive || q.team !== p.team || q.health >= PLAYER.maxHealth || Math.hypot(q.s.x - p.s.x, q.s.z - p.s.z) > R) continue;
          const before = q.health;
          q.health = Math.min(PLAYER.maxHealth, q.health + (q === p ? ABILITY.selfHeal : ABILITY.heal) * dt);
          if (q === p) continue;
          q.aidHeal += q.health - before;
          if (q.health > before) { this.stat(p, 'healed', q.health - before); p.healPts = (p.healPts || 0) + (q.health - before) * BONUS.heal; p.healLast = q; }
          if (q.aidHeal >= 10 || q.health >= PLAYER.maxHealth) { this.aid(q, AID.HEAL, p, q.aidHeal); q.aidHeal = 0; }
        }
        if (p.healPts >= BONUS.healStep) { const pts = Math.floor(p.healPts); p.score += pts; p.healPts -= pts; this.aid(p, AID.HEALED, p.healLast, pts); this.rosterDirty = true; }   // (the medic's points: in lumps)
      } else if (p.cls === CLASS.ENGINEER) {
        const v = this.repairTarget(p, was, moved);
        if (!v) { p.repairAcc = 0; this.mendRail(p, moved, dt); this.mendBase(p, moved, dt); continue; }
        const D = VDEF[v.type], add = Math.min(D.hp - v.hp, D.hp * ABILITY.repair * dt);
        v.hp += add; p.repairing = v.id;
        if (add > 0) this.stat(p, 'repaired', add / D.hp * 100);
        // every tenth of the vehicle mended: a little score, and its crew told
        if ((p.repairAcc += add / D.hp) >= 0.1 || v.hp >= D.hp) {
          const pts = Math.round(p.repairAcc * BONUS.repair);
          p.score += pts; p.repairAcc = 0; this.rosterDirty = true; if (pts > 0) this.aid(p, AID.REPAIRED, null, pts);
          for (const id of v.occ) { const q = id >= 0 && this.players.get(id); if (q) this.aid(q, AID.REPAIR, p, v.hp / D.hp * 100); }
        }
      } else if (p.cls === CLASS.RIFLEMAN) {
        if ((p.healAcc += dt) < ABILITY.ammoEvery) continue;
        p.healAcc = 0;
        for (const q of this.players.values()) {
          if (!q.alive || q.team !== p.team || q.squad !== p.squad || q.s.veh >= 0 || Math.hypot(q.s.x - p.s.x, q.s.z - p.s.z) > R) continue;
          const s = q.s, r0 = s.reserve[0];
          s.reserve[0] = Math.min(weaponIn(s, 0).reserve, s.reserve[0] + Math.ceil(weaponIn(s, 0).mag / 3));
          if (Math.random() < 0.15) s.reserve[1] = Math.min(WEAPONS[1].reserve, s.reserve[1] + 1);
          s.reserve[3] = Math.min(WEAPONS[3].reserve, s.reserve[3] + Math.ceil(WEAPONS[3].mag / 3));   // (the pistol too)
          if (Math.random() < 0.1) s.grenades = Math.min(GRENADE.count, s.grenades + 1);
          if (q !== p && s.reserve[0] > r0) { this.aid(q, AID.AMMO, p, s.reserve[0] - r0); this.stat(p, 'resupplies'); }
        }
      }
    }
  }
  // an engineer standing still at a cut in the railway (shared/train.js railCut) mends it: TRAIN.fix.secs of work (two
  // at once, twice as fast), kept if they walk away; once whole, the piece of track is alive again for everyone
  // (E.RESTORE) and the train runs on over it. The engineer is told how far along it is (E.MEND).
  mendRail(p, moved, dt) {
    if (!this.map.railways?.length) return;
    const s = p.s, b = p.lastInput?.buttons || 0;
    if ((b & (BTN.FIRE | BTN.ADS | BTN.SPRINT)) || moved > ABILITY.repairStill || s.switchT > 0 || !s.onGround) return;
    const id = railCut(this.map, s.x, s.y, s.z);
    if (id < 0 || this.map.railways.some((_, line) => this.aboard(p, line))) return;   // (from the track, never from a car's deck over it)
    const k = (this.railFix.get(id) || 0) + dt / TRAIN.fix.secs;
    p.repairing = 1000 + id;
    if (p.conn) this.evTo(p).u8(E.MEND).u8(Math.min(100, Math.round(k * 100)));
    if (k < 1) { this.railFix.set(id, k); return; }
    this.railFix.delete(id);
    this.restoreBox(id);
    p.score += TRAIN.fix.score; this.stat(p, 'repaired', 50); this.rosterDirty = true;
  }
  // a strike round's defending engineer rebuilding the base (STRIKE.mend): standing still by a block of a target
  // that's down, the lowest in reach first (so a wall goes back up course by course and a roof only onto its walls),
  // one block every STRIKE.mend s; never one a soldier is standing in: then another of its course (they had waited for
  // the first of them for good when it was the engineer in its gap)
  mendBase(p, moved, dt) {
    const S = this.strike;
    if (!S || this.phase !== 0 || p.team === S.attacker || p.repairing >= 0) return;
    const s = p.s, b = p.lastInput?.buttons || 0;
    if ((b & (BTN.FIRE | BTN.ADS | BTN.SPRINT)) || moved > ABILITY.repairStill || s.switchT > 0 || !s.onGround) return;
    const R = STRIKE.mendReach;
    const stoodIn = (q) => { for (const o of this.players.values()) if (o.alive && o.s.x > q.min[0] - 0.4 && o.s.x < q.max[0] + 0.4 && o.s.z > q.min[2] - 0.4 && o.s.z < q.max[2] + 0.4 && o.s.y < q.max[1] && o.s.y + 1.8 > q.min[1]) return true; return false; };
    let best = -1, low = Infinity, held = Infinity;   // (held: the lowest one somebody stands in)
    for (const t of S.targets) {
      if (Math.hypot(t.x - s.x, t.z - s.z) > Math.max(t.w, t.d) / 2 + R + 2) continue;
      for (const id of t.boxes) {
        if (this.map.alive[id]) continue;
        const q = this.map.boxes[id], dx = Math.max(q.min[0] - s.x, 0, s.x - q.max[0]), dz = Math.max(q.min[2] - s.z, 0, s.z - q.max[2]);
        if (Math.hypot(dx, dz) > R || q.min[1] > s.y + 4 || q.min[1] >= low) continue;
        if (stoodIn(q)) { held = Math.min(held, q.min[1]); continue; }
        best = id; low = q.min[1];
      }
    }
    if (low > held + 0.1) return;   // (nothing goes up over a gap that's waiting)
    if (best < 0) { p.baseFix = 0; return; }
    p.repairing = 1000 + best;
    p.baseFix = (p.baseFix || 0) + dt / STRIKE.mend;
    if (p.conn) this.evTo(p).u8(E.MEND).u8(Math.min(100, Math.round(p.baseFix * 100)));
    if (p.baseFix < 1) return;
    p.baseFix = 0;
    this.restoreBox(best);
    p.score += STRIKE.mendScore; this.stat(p, 'repaired', 10); this.rosterDirty = true;
  }
  // a destroyed box whole again (a mended piece of track, a rebuilt block of a strike round's base): alive, its hp back, out of the list a joining client is sent
  restoreBox(id) {
    const b = this.map.boxes[id];
    if (!b || this.map.alive[id]) return;
    this.map.alive[id] = 1; b.hp = b.maxHp ?? b.hp;
    const i = this.destroyed.indexOf(id);
    if (i >= 0) this.destroyed.splice(i, 1);
    this.evAll().u8(E.RESTORE).u16(id);
  }
  // the damaged friendly vehicle an engineer is at and can work on now (the one already being worked on first)
  repairTarget(p, was, moved) {
    const s = p.s, b = p.lastInput?.buttons || 0;
    if ((b & (BTN.FIRE | BTN.ADS | BTN.SPRINT)) || moved > ABILITY.repairStill || s.switchT > 0 || !s.onGround) return null;
    let best = null, bd = ABILITY.repairReach;
    for (const v of this.vehicles) {
      const D = VDEF[v.type];
      if (!v.alive || v.hidden || D.cable || D.rail || v.team !== p.team || v.hp >= D.hp || Math.hypot(v.vx, v.vz) > ABILITY.repairVehSpeed) continue;
      const d = distToVehicle(v, s.x, s.y + 1, s.z) - (v.id === was ? 0.4 : 0);
      if (d < bd) { bd = d; best = v; }
    }
    return best;
  }

  spawnPoints(team) {
    // (a strike round's attackers have no HQ to deploy at: bombers, the airdrop, squadmates and any bunker they hold)
    const pts = this.strike && team === this.strike.attacker ? [] : [{ id: 255, ...this.map.hqs[team] }];
    // every flag the team holds, even with enemies on it: spawnSpot still picks ground away from them and out of sight
    this.map.flags.forEach((f, i) => { if (this.flags[i].owner === team) pts.push({ id: i, x: f.x, z: f.z }); });
    return pts;
  }
  // whether p is aboard the armoured train on railway `line`: in one of its cars' seats, or on foot standing in a
  // wagon or on a car (over its footprint, up off the rails)
  aboard(p, line) {
    if (!p.alive) return false;
    const s = p.s;
    if (s.veh >= 0) { const v = this.vehicles[s.veh]; return !!v && !!VDEF[v.type].rail && v.line === line; }
    for (const v of this.vehicles) {
      if (VDEF[v.type].rail && v.line === line && v.alive && standsOnCar(s, v)) return true;
    }
    return false;
  }
  holdContested(line) {
    const h = this.holds[line];
    for (const p of this.players.values()) if (p.team !== h.owner && this.aboard(p, line)) return true;
    return false;
  }
  contested(i) {
    const f = this.map.flags[i];
    for (const p of this.players.values()) {
      if (p.alive && !this.inHeli(p) && p.team !== this.flags[i].owner && Math.hypot(p.s.x - f.x, p.s.z - f.z) < FLAG.radius) return true;
    }
    return false;
  }

  safeSquadMate(p) {
    const s = p.s;
    if (s.veh >= 0) return !!this.mateSeat(p);   // (in a vehicle: a free seat in it - game.js spawn - whatever's outside)
    if (!p.alive || p.disconnectedAt || !s.onGround ||
        this.tick - Math.max(p.lastDamageTick, p.lastFireTick) < ABILITY.squadSafe * TICK_RATE) return false;
    for (const enemy of this.players.values()) {
      if (!enemy.alive || enemy.team === p.team) continue;
      const e = enemy.s, d = Math.hypot(s.x - e.x, s.y - e.y, s.z - e.z);
      if (d < SPAWN_SAFE.mateNear || (d < SPAWN_SAFE.mateSeen && this.map.visible(s.x, s.y + eyeHeight(s), s.z, e.x, e.y + eyeHeight(e), e.z))) return false;
    }
    return true;
  }

  // A squadmate's vehicle with room: alive, not a cable car or the armoured train (they have their own ways in), the
  // squadmate not hurt in the last few seconds (ABILITY.squadSafe), and a free seat - for joiner, one they may take
  // (takeable: the train's guns its holders'), else any. -> the seat, or null
  mateSeat(mate, joiner = null) {
    const v = this.vehicles[mate.s.veh];
    if (!mate.alive || mate.disconnectedAt || !v?.alive || v.hidden || this.tick - mate.lastDamageTick < ABILITY.squadSafe * TICK_RATE) return null;
    const D = VDEF[v.type];
    if (D.cable || D.rail) return null;
    for (let i = 0; i < D.seats.length; i++) if (v.occ[i] < 0 && (!joiner || this.takeable(joiner, v, i))) return i;
    return null;
  }

  // the squadmate picked is still in the squad but no spawn just now (safeSquadMate: in a fight, in the air, down, their
  // vehicle full): the deploy waits for them. Gone from the squad or the match: no wait (the nearest base, spawn)
  waitForMate(p, choice) {
    if (choice < SQUAD_SPAWN || choice === 255) return false;
    const mate = this.players.get(choice - SQUAD_SPAWN);
    return !!mate && mate !== p && mate.team === p.team && mate.squad === p.squad;
  }
  squadAnchor(p, choice) {
    if (choice < SQUAD_SPAWN || choice === 255) return null;
    const mate = this.players.get(choice - SQUAD_SPAWN);
    return mate && mate !== p && mate.team === p.team && mate.squad === p.squad && this.safeSquadMate(mate) ? mate : null;
  }

  // The archipelago's carriers (shared/carrier.js) are the clients' scenery, but solid here: where each is at a tick is
  // the map's and the clock's, and with them only ever sailing along x their hull, flight deck and island are boxes
  // lined up with the world (CARRIER_SOLID: [x0, y0, z0, x1, y1, z1] in the hull's frame, x across, z aft). A vehicle
  // that gets inside one is wrecked (a helicopter flown into it, a boat run into its side), shells and rockets burst
  // on it and bullets stop at it - at the tick the shooter saw, so where they saw it. Out of bounds all of it: no one
  // predicts it, a vehicle may sink a metre in before the wreck comes.
  carrierBoxes(rt = this.tick) {
    if (this.carrierMap !== this.map) { this.carrierMap = this.map; this.carrierList = carrierCourses(this.map); this.carrierAt = null; }
    if (!this.carrierList.length) return NO_BOXES;
    if (this.carrierAt === rt) return this.carrierBox;
    this.carrierAt = rt;
    const out = (this.carrierBox ||= []);
    out.length = 0;
    for (const C of this.carrierList) {
      const o = carrierAt(C, rt / TICK_RATE, carrierPose), s = C.side;   // (local x -> world z * side, local z -> world x * -side: as mat4.compose turns it)
      for (const [x0, y0, z0, x1, y1, z1] of CARRIER_SOLID) {
        const xa = o.x - s * z0, xb = o.x - s * z1, za = o.z + s * x0, zb = o.z + s * x1;
        out.push([Math.min(xa, xb), o.y + y0, Math.min(za, zb), Math.max(xa, xb), o.y + y1, Math.max(za, zb)]);
      }
    }
    return out;
  }
  // inside a carrier (pad m round the point)
  inCarrier(x, y, z, pad = 0) {
    for (const b of this.carrierBoxes()) if (x > b[0] - pad && x < b[3] + pad && y > b[1] - pad && y < b[4] + pad && z > b[2] - pad && z < b[5] + pad) return true;
    return false;
  }
  // where a ray first meets a carrier (Infinity: it doesn't, within maxT); its face's normal into n
  rayCarrier(ox, oy, oz, dx, dy, dz, maxT, rt = this.tick, n = null) {
    let best = Infinity;
    for (const b of this.carrierBoxes(rt)) {
      const t = rayAABB(ox, oy, oz, dx, dy, dz, b[0], b[1], b[2], b[3], b[4], b[5], Math.min(maxT, best), carrierN);
      if (t >= 0 && t < best) { best = t; if (n) { n[0] = carrierN[0]; n[1] = carrierN[1]; n[2] = carrierN[2]; } }
    }
    return best;
  }

  // The transport planes (shared/flyover.js): one a side sets out as a round starts, and its side may jump from its ramp
  // while it's over its drop zone (AIRDROP_SPAWN). After that a plane is on call (callPass): the first of a side to ask
  // for the Airdrop with none on its way starts PASS.muster s of mustering, then it sets out. E.PASS tells everyone the
  // tick it sets out (in the future while it musters); WELCOME the ones still under way.
  startPasses() {
    if (!this.airdrop && !this.strike) { this.passes = []; return; }
    // (a strike round: the attackers' alone, and whatever the server's AIRDROP - they have no HQ to deploy at; the
    // defenders hold their bunkers)
    this.passes = (this.strike ? [this.strike.attacker] : [0, 1]).map((team) => ({ team, tick0: this.tick, path: passPath(this.map, team), next: 0 }));
    for (const q of this.passes) this.evAll().u8(E.PASS).u8(q.team).u32(q.tick0);
  }
  // a side asked for the Airdrop: a plane musters, unless one is on its way already (or over its drop zone)
  callPass(team) {
    if ((this.strike ? team !== this.strike.attacker : !this.airdrop) || this.phase !== 0 || team > 1 || this.airdropOpen(team)) return;
    this.passes = this.passes.filter((q) => this.tick - q.tick0 <= q.path.dur * TICK_RATE);   // (a plane climbing out stays in the sky till it's done)
    const q = { team, tick0: this.tick + Math.round(PASS.muster * TICK_RATE), path: passPath(this.map, team), next: 0 };
    this.passes.push(q);
    this.evAll().u8(E.PASS).u8(q.team).u32(q.tick0);
  }
  updatePasses() {
    if (this.passes.length > 2) this.passes = this.passes.filter((q) => this.tick - q.tick0 <= q.path.dur * TICK_RATE);
  }
  // the side's newest plane, mustering or in the air
  passFor(team) {
    for (let i = this.passes.length - 1; i >= 0; i--) { const q = this.passes[i]; if (q.team === team && this.tick - q.tick0 <= q.path.dur * TICK_RATE) return q; }
    return null;
  }
  // the side's plane is mustering, on its way to its drop zone or over it: a jump can still be waited for
  airdropOpen(team) {
    const q = this.passFor(team);
    return !!q && q.path.drop[1] > q.path.drop[0] && (this.tick - q.tick0) / TICK_RATE < q.path.drop[1];
  }

  // the airship (shared/airship.js): over the combat area, or there within SHIP_JUMP.soon s, either side may deploy from it. With the
  // transport planes (AIRDROP=0 turns both off); never in a strike round, whose sides have their own ways in
  shipCourse() { if (this.ship?.map !== this.map) this.ship = { map: this.map, C: airshipCourse(this.map) }; return this.ship.C; }
  airshipOpen() { return !!this.airdrop && !this.strike && this.phase === 0 && !!this.shipCourse() && shipWait(this.map, this.shipCourse(), this.tick / TICK_RATE) <= SHIP_JUMP.soon; }

  spawn(p, choice) {
    p.callout = null; p.deathPos = null;
    if (choice === AIRDROP_SPAWN) this.callPass(p.team);   // (none on its way: one musters now)
    if (choice === AIRDROP_SPAWN && this.airdropOpen(p.team)) {   // from the plane's ramp: wait for it over the drop zone, then one at a time
      const q = this.passFor(p.team), t = (this.tick - q.tick0) / TICK_RATE;
      if (t < jumpTime(q.path, p.dropAt) || this.tick < q.next) return;   // (where along the drop zone they picked: jumpTime)
      q.next = this.tick + Math.round(PASS.every * TICK_RATE);
      const o = rampAt(q.path, t);
      this.deployAt(p, o.x, o.y, o.z, o.yaw);
      const s = p.s;
      s.onGround = 0; s.chute = 3; s.vx = o.hx * PASS.push; s.vz = o.hz * PASS.push; s.vy = 0;   // out of the door, falling free until he opens his parachute (CHUTE)
      return;
    }
    if (choice === AIRSHIP_SPAWN && this.airshipOpen()) {   // from the airship's cabin, once it's over the battlefield: one at a time
      const t = this.tick / TICK_RATE, o = airshipAt(this.shipCourse(), t);
      if (!shipOver(this.map, o) || this.tick < (this.shipNext[p.team] || 0)) return;   // (on its way: held)
      this.shipNext[p.team] = this.tick + Math.round(SHIP_JUMP.every * TICK_RATE);
      const d = shipDoor(o, p.team);
      this.deployAt(p, d.x, d.y, d.z, o.yaw);
      const s = p.s;
      s.onGround = 0; s.chute = 3; s.vx = d.vx; s.vz = d.vz; s.vy = 0;
      return;
    }
    if (choice === TRAIN_SPAWN && this.holds.some((h) => h.owner === p.team)) {   // aboard the armoured train its side holds: on a wagon's deck, inside its walls
      const line = this.holds.findIndex((h) => h.owner === p.team), wagons = this.vehicles.filter((v) => v.type === VT.TRAIN_CAR && v.line === line && v.alive);
      const v = wagons[Math.floor(Math.random() * wagons.length)];
      if (v) {
        const R = TRAIN.car[v.type], lx = (Math.random() - 0.5) * 1.4, lz = (Math.random() - 0.5) * 3 + 0.5, c = Math.cos(v.yaw), sn = Math.sin(v.yaw);
        const x = v.x + c * lx - sn * lz, z = v.z - sn * lx - c * lz;
        this.deployAt(p, x, v.y + R.deck + lz * Math.tan(v.pitch || 0), z, v.yaw);
        return;
      }
    }
    if (choice === BOMBER_SPAWN && this.strike && p.team === this.strike.attacker) {   // a strike round's attackers: into a bomber in the air
      if (this.boardBomber(p)) return;
      if (this.strike.reserve > 0) return;   // (held until one has a seat or the next takes off)
    }
    const beacon = choice === BEACON_SPAWN ? this.squadBeacon(p.team, p.squad) : null;
    if (beacon) {   // on the squad's beacon: a pace off it, clear ground
      for (let k = 0; k < 8; k++) {
        const a = k * Math.PI / 4 + Math.random() * 0.3, x = beacon.x + Math.cos(a) * 1.3, z = beacon.z + Math.sin(a) * 1.3;
        const y = Math.max(this.map.groundAt(x, z, beacon.y + 0.6), this.map.footing(x, z));
        if (y < -0.3 || Math.abs(y - beacon.y) > 1 || this.map.queryBoxes(x - 0.36, y + 0.04, z - 0.36, x + 0.36, y + PLAYER.height, z + 0.36, []).length) continue;
        this.deployAt(p, x, y, z, Math.atan2(-(x - beacon.x), -(z - beacon.z)) + Math.PI);
        return;
      }
    }
    const mate = this.squadAnchor(p, choice);
    if (!mate && this.waitForMate(p, choice)) return;   // (a squadmate in a firefight, or with no seat free: held until they're clear, not sent elsewhere)
    if (mate && mate.s.veh >= 0) {   // into a free seat of the squadmate's vehicle
      const v = this.vehicles[mate.s.veh], seat = this.mateSeat(mate, p);
      if (seat !== null) {
        this.deployAt(p, v.x, v.y, v.z, v.yaw);
        const s = p.s;
        v.occ[seat] = p.id;
        s.veh = v.id; s.seat = seat; s.crouch = 0; s.prone = 0; s.ads = 0; s.reload = 0; s.chute = 0; s.onGround = 0;
        if (seat === 0) v.stepTick = this.tick;
        this.syncOccupant(p, v);
        return;
      }
    }
    if (mate && mate.s.veh < 0) {
      const ms = mate.s, sin = Math.sin(ms.yaw), cos = Math.cos(ms.yaw);
      for (const [back, side] of [[1.6, 0], [1.4, 1], [1.4, -1], [0.4, 1.4], [0.4, -1.4]]) {
        const x = ms.x + sin * back + cos * side, z = ms.z + cos * back - sin * side;
        if (Math.abs(x) > this.map.playBound || Math.abs(z) > this.map.playBound) continue;
        // Probe the actual floor, including upstairs rooms and surviving bridge decks.
        const floor = this.map.raycast(x, ms.y + 0.55, z, 0, -1, 0, 1.5);
        const y = ms.y + 0.55 - floor.t;
        if (!floor.kind || y < -0.3 || this.map.queryBoxes(x - 0.36, y + 0.04, z - 0.36, x + 0.36, y + PLAYER.height, z + 0.36, []).length) continue;
        this.deployAt(p, x, y, z, ms.yaw);
        return;
      }
    }
    // the chosen base, or (it was lost while we waited, or the squadmate isn't safe) the one
    // still open nearest to it - not all the way back at HQ
    const pts = this.spawnPoints(p.team);
    if (!pts.length) {   // (a strike round's attacker with nowhere on the ground: by the airdrop, waiting for its plane)
      if (choice !== AIRDROP_SPAWN) { p.spawnChoice = AIRDROP_SPAWN; this.spawn(p, AIRDROP_SPAWN); }
      return;
    }
    let pt = pts.find((q) => q.id === choice);
    if (!pt) {
      const want = choice < this.map.flags.length ? this.map.flags[choice] : choice >= SQUAD_SPAWN ? this.players.get(choice - SQUAD_SPAWN)?.s : null;
      pt = want ? pts.reduce((a, q) => (Math.hypot(q.x - want.x, q.z - want.z) < Math.hypot(a.x - want.x, a.z - want.z) ? q : a)) : pts[0];
    }
    const [x, z, yaw = p.team === 0 ? -Math.PI / 2 : Math.PI / 2] = this.spawnSpot(p, pt);
    this.deployAt(p, x, this.map.heightAt(x, z), z, yaw);
  }

  // Where around a base to drop in: clear ground, preferably well away from every enemy (SPAWN_SAFE.near) and out of
  // the sight of any within SPAWN_SAFE.seen - behind a house, over a rise. Failing that, as far from them as it gets.
  // Never in or against a parked vehicle where there's anywhere else; and a player, among spots as safe as each other,
  // where the view toward the front is open (shared/lookout.js; the client turns the view the same way). -> [x, z, yaw]
  spawnSpot(p, pt) {
    const hq = pt.id === 255, enemies = [...this.players.values()].filter((q) => q.alive && q.team !== p.team);
    const A = around(this.map, this.vehicles, pt.x, pt.z), owners = this.flags.map((f) => f.owner);
    const spots = [];
    for (let i = 0; i < 36; i++) {
      const a = Math.random() * Math.PI * 2, r = (hq ? 3 : 5) + Math.random() * (hq ? 11 : 15);
      const x = pt.x + Math.cos(a) * r, z = pt.z + Math.sin(a) * r, y = this.map.heightAt(x, z);
      if (y < -0.3 || Math.abs(x) > this.map.playBound || Math.abs(z) > this.map.playBound || this.map.queryBoxes(x - 0.5, y + 0.05, z - 0.5, x + 0.5, y + 1.9, z + 0.5, []).length) continue;
      let near = Infinity, seen = 0;
      for (const e of enemies) {
        const s = e.s, d = Math.hypot(s.x - x, s.y - y, s.z - z);
        near = Math.min(near, d);
        if (d < SPAWN_SAFE.seen && this.map.visible(x, y + 1.5, z, s.x, s.y + eyeHeight(s), s.z)) seen++;
      }
      spots.push({ x, y, z, score: (near >= SPAWN_SAFE.near ? 1000 : 0) - (clearOfVehicles(A, x, y, z) ? 0 : 500) - seen * 100 + Math.min(near, 200) + Math.random() });
    }
    spots.sort((a, b) => b.score - a.score);
    let best = spots.length ? [spots[0].x, spots[0].z] : null, bestScore = -Infinity;
    // (a view is 21 rays: only the safest few are looked from, and no further once the rest could hardly be better)
    if (!p.bot) for (let i = 0; i < Math.min(spots.length, SPAWN_SAFE.views) && bestScore < spots[i].score + SPAWN_SAFE.view * 0.93; i++) {
      const q = spots[i], view = lookOut(this.map, A, q.x, q.y, q.z, frontYaw(this.map, owners, p.team, q.x, q.z)), score = q.score + view.score * SPAWN_SAFE.view;
      if (score > bestScore) { bestScore = score; best = [q.x, q.z, view.yaw]; }
    }
    return best || [pt.x, pt.z];
  }

  deployAt(p, x, y, z, yaw) {
    const s = p.s;
    resetLoadout(s, primaryFor(p.cls, p.primChoice), p.attChoice || 0);   // (the class's own, if the one asked for isn't; attachments the primary may have: attachFor)
    p.deployment = { x, z, tick: this.tick };
    s.x = x; s.z = z; s.y = y; s.yaw = yaw;
    s.pitch = 0; s.alive = 1; s.onGround = 1; s.chute = 0;
    p.health = PLAYER.maxHealth;
    p.lastDamageTick = -9999;
    p.inputs.length = 0;
    p.safeFall = false;
    p.outSince = -1;
    if (p.bot) p.bot.onSpawn();
  }

  // a flag is taken on the ground: nobody in a helicopter counts, hovering or landed on the square
  inHeli(p) { return p.s.veh >= 0 && isHeli(this.vehicles[p.s.veh]?.type); }
  updateFlags() {
    if (this.tick % (20 * TICK_RATE) === 0) for (const p of this.players.values()) {   // holding an ordered flag of ours, or a point to defend
      const ord = p.alive && this.squadOrder(p);
      if (!ord || (ord.kind !== CALLOUT.OBJECTIVE && ord.kind !== CALLOUT.DEFEND)) continue;
      const at = ord.kind === CALLOUT.OBJECTIVE ? this.map.flags[ord.target] : ord;
      if (!at || (ord.kind === CALLOUT.OBJECTIVE && this.flags[ord.target].owner !== p.team)) continue;
      if (Math.hypot(p.s.x - at.x, p.s.z - at.z) < (ord.kind === CALLOUT.OBJECTIVE ? FLAG.radius : ORDER.near)) this.orderPaid(p, ORDER.hold);
    }
    const counts = this.map.flags.map(() => [0, 0]);
    for (const p of this.players.values()) {
      if (!p.alive || this.inHeli(p)) continue;
      this.map.flags.forEach((f, i) => {
        if (Math.hypot(p.s.x - f.x, p.s.z - f.z) < FLAG.radius && Math.abs(p.s.y - f.y) < 8) counts[i][p.team]++;
      });
    }
    this.flags.forEach((fs, i) => {
      const d = counts[i][1] - counts[i][0];
      if (d === 0) return;
      const prevOwner = fs.owner;
      fs.cap = clamp(fs.cap + Math.sign(d) * Math.min(Math.abs(d), FLAG.maxMul) * FLAG.rate * DT, -1, 1);
      if (fs.cap <= -1) fs.owner = 0;
      else if (fs.cap >= 1) fs.owner = 1;
      else if ((fs.owner === 1 && fs.cap <= 0) || (fs.owner === 0 && fs.cap >= 0)) fs.owner = -1;
      if (fs.owner !== prevOwner) {
        this.evAll().u8(E.FLAG).u8(i).i8(fs.owner);
        if (this.strike && fs.owner === this.strike.attacker) for (const v of this.vehicles) if (VDEF[v.type].bunker && v.spawn.flag === i) {   // a strike round's bunker gun: silenced while the attackers hold its bunker (takeable), its crew put out
          for (const o of v.occ) { const q = o >= 0 && this.players.get(o); if (q) this.leaveVehicle(q); }
        }
        if (fs.owner >= 0) {
          for (const p of this.players.values()) {
            const f = this.map.flags[i];
            if (p.alive && p.team === fs.owner && Math.hypot(p.s.x - f.x, p.s.z - f.z) < FLAG.radius) {
              p.score += 150; this.stat(p, 'captures');
              const ord = this.squadOrder(p);
              if (ord?.kind === CALLOUT.OBJECTIVE && ord.target === i) this.orderPaid(p, ORDER.capture);   // (the flag their squad was ordered to)
            }
          }
        }
      }
    });
    // the armoured train (shared/train.js): taken as a flag is, by the soldiers aboard it
    this.holds.forEach((h, line) => {
      const n = [0, 0];
      for (const p of this.players.values()) if (this.aboard(p, line)) n[p.team]++;
      const d = n[1] - n[0];
      if (d === 0) return;
      const prev = h.owner;
      h.cap = clamp(h.cap + Math.sign(d) * Math.min(Math.abs(d), FLAG.maxMul) * FLAG.rate * DT, -1, 1);
      if (h.cap <= -1) h.owner = 0;
      else if (h.cap >= 1) h.owner = 1;
      else if ((h.owner === 1 && h.cap <= 0) || (h.owner === 0 && h.cap >= 0)) h.owner = -1;
      if (h.owner === prev) return;
      this.evAll().u8(E.HOLD).u8(line).i8(h.owner);
      for (const v of this.vehicles) {   // its cars change hands: whoever of the other side is at its guns gets down
        if (!VDEF[v.type].rail || v.line !== line) continue;
        if (h.owner >= 0) v.team = h.owner;
        for (let i = 0; i < 2; i++) { const q = v.occ[i] >= 0 && this.players.get(v.occ[i]); if (q && q.team !== h.owner) this.leaveVehicle(q, true); }
      }
      if (h.owner >= 0) for (const p of this.players.values()) if (p.team === h.owner && this.aboard(p, line)) { p.score += 150; this.stat(p, 'captures'); }
    });
    const owned = [0, 0];
    for (const fs of [...this.flags, ...this.holds]) if (fs.owner >= 0) owned[fs.owner]++;
    if (this.strike) { this.updateStrike(owned); return; }
    this.bleedAcc += DT;
    if (this.bleedAcc >= 2.5) {
      this.bleedAcc = 0;
      const all = this.flags.length + this.holds.length, half = all / 2;   // (the train counts as a flag)
      if (owned[1] > half) this.tickets[0] = Math.max(0, this.tickets[0] - (owned[1] === all ? 2 : 1));
      if (owned[0] > half) this.tickets[1] = Math.max(0, this.tickets[1] - (owned[0] === all ? 2 : 1));
      this.checkRoundEnd();
    }
  }

  checkRoundEnd() {
    if (this.phase !== 0) return;
    let why = 'tickets';
    if (this.strike) {
      const r = this.strikeResult();
      if (!r) return;
      [this.winner, why] = r; this.strike.why = why;
    } else {
      if (this.tickets[0] > 0 && this.tickets[1] > 0) return;
      this.winner = this.tickets[0] <= 0 ? 1 : 0;
    }
    this.phase = 1;
    this.phaseTimer = ROUND_END_TIME;
    if (this.roundsToWin && ++this.series[this.winner] >= this.roundsToWin) this.matchWinner = this.winner;   // (a round the admin calls doesn't count: endRound)
    this.evAll().u8(E.ROUND).u8(1).i8(this.winner);
    this.roundSummaries();
    this.onRound?.('end', { winner: this.winner, tickets: this.tickets, why });
    if (this.matchWinner < 0) { this.startVote(); this.prepareNext(); }
    this.log(`[game] round over, winner ${TEAM_NAMES[this.winner].toLowerCase()}${this.strike ? ` (${why})` : ''}`);
  }

  // ---------------- strike mode (docs/strike-plan.md) ----------------
  // A strike round's state, as each round (and the match lobby's start) begins: which side attacks (the roles swap
  // every round), the defenders' targets, the attackers' reserve of bombers and the clock. Conquest: none.
  startStrike() {
    if (this.mode !== 'strike') { this.strike = null; return; }
    const attacker = attackerFor(this.round, this.map.seed);
    const base = this.map.base?.team === 1 - attacker ? this.map.base : null;   // (the generated base, shared/gen/base.js; else phase 1's stand-ins)
    const targets = base ? base.targets.map((t) => ({ ...t, vol: t.boxes.reduce((v, id) => v + boxVolume(this.map.boxes[id]), 0) })) : placeholderTargets(this.map, 1 - attacker);
    if (base) this.flags.forEach((fs, i) => { if (this.map.flags[i].bunker) { fs.owner = 1 - attacker; fs.cap = fs.owner ? 1 : -1; } });   // (the defenders start holding their bunkers)
    for (const v of this.vehicles || []) if (VDEF[v.type].bunker) v.team = this.flags[v.spawn.flag]?.owner >= 0 ? this.flags[v.spawn.flag].owner : v.team;
    // air: the round's air war for the round-end card - bombers sent up, bombs dropped and on a target, bombers lost
    // bunkers: each AA bunker's health, the share of its concrete standing (map.base.bunkers' order; checkBunkers), 0 a ruin
    this.strike = { attacker, bunkers: (base?.bunkers || []).map(() => 1), bomber: -1, targets, reserve: this.strikeRule('reserve'), aloft: 0, integ: 1, raw: 1, worn: 0, secs: this.strikeRule('secs'), why: null, air: { sorties: 0, dropped: 0, hits: 0, downed: 0 } };
    this.strikeTickets();
  }
  // an attacker deploying into a bomber: a free seat in one already flying (the pilot's first), else the next one off
  // the reserve as its pilot (launchBomber) -> it boarded
  boardBomber(p) {
    let best = null, seat = 99;
    for (const v of this.vehicles) {
      if (!v.alive || v.hidden || !isPlane(v.type) || v.team !== p.team) continue;
      const n = VDEF[v.type].seats.length, i = v.occ.findIndex((o, k) => o < 0 && k < n);
      if (i >= 0 && i < seat) { best = v; seat = i; }
    }
    let fresh = false;
    if (p.bot && seat > 0) { const nv = this.launchBomber(p.team); if (nv) { best = nv; seat = 0; fresh = true; } }   // (a bot: a bomber of its own sooner than a gunner's seat)
    if (!best) { best = this.launchBomber(p.team); seat = 0; fresh = !!best; }
    if (fresh) this.stat(p, 'sorties');   // (its pilot flies the sortie)
    if (!best) return false;
    this.deployAt(p, best.x, best.y, best.z, best.yaw);
    const s = p.s;
    best.occ[seat] = p.id;
    s.veh = best.id; s.seat = seat; s.crouch = 0; s.prone = 0; s.ads = 0; s.reload = 0; s.chute = 0; s.onGround = 0;
    if (seat === 0) best.stepTick = this.tick;
    this.syncOccupant(p, best);
    return true;
  }
  // the next bomber off the attackers' reserve: one every STRIKE.sortie s, STRIKE.inAir at most in the air, in from
  // the air zone's edge on their own side, at height, flying for the base on a line a little off the straight one.
  // A slot of the vehicles kept for bombers (spawn.strike) is used again once its last bomber's wreck is gone.
  launchBomber(team) {
    const S = this.strike;
    if (!S || team !== S.attacker || S.reserve <= 0 || this.phase !== 0 || this.tick < (S.nextSortie || 0)) return null;
    if (this.vehicles.filter((v) => v.alive && isPlane(v.type)).length >= this.strikeRule('inAir')) return null;
    const hq = this.map.hqs[team], base = this.map.base?.team === 1 - team ? this.map.base : this.map.hqs[1 - team], A = STRIKE.air - 30;
    const ang = Math.atan2(hq.z - base.z, hq.x - base.x) + (Math.random() - 0.5) * 0.9, c = Math.cos(ang), sn = Math.sin(ang);
    const t = Math.min(c ? (Math.sign(c) * A - base.x) / c : Infinity, sn ? (Math.sign(sn) * A - base.z) / sn : Infinity);
    const x = base.x + c * t, z = base.z + sn * t, yaw = Math.atan2(x - base.x, z - base.z);
    let y = 0;
    for (let k = 0; k <= 10; k++) y = Math.max(y, this.map.heightAt(x + (base.x - x) * k / 10, z + (base.z - z) * k / 10));
    y = Math.min(PLANE.ceil - 30, y + 160);
    let id = this.vehicles.findIndex((v) => v.spawn?.strike && !v.alive && v.hidden);
    if (id < 0) id = this.vehicles.length;
    if (id > 250) return null;
    const v = this.makeVehicle(id, { type: VT.BOMBER, team, x, z, yaw, strike: true });
    const sp = (PLANE.min + PLANE.max) / 2;
    Object.assign(v, { y, onGround: 0, throttle: 0.5, vx: -Math.sin(yaw) * sp, vz: -Math.cos(yaw) * sp, vy: 0, emptySince: this.tick });
    this.vehicles[id] = v;
    S.reserve--; S.aloft++; S.air.sorties++; S.nextSortie = this.tick + this.strikeRule('sortie') * TICK_RATE;
    this.strikeTickets();
    return v;
  }
  // the tickets mirror the strike round (so what reads them - the bars of an old client, a vehicle's return time,
  // the war past the edge, the history - follows it): the defenders' the base's integrity, the attackers' the bombers
  strikeTickets() {
    const S = this.strike, att = S.attacker, T = this.startTickets;
    this.tickets[1 - att] = Math.max(0, Math.round(S.integ * T));
    this.tickets[att] = Math.max(0, Math.round((S.reserve + S.aloft) / this.strikeRule('reserve') * T));
  }
  // every tick of a strike round: the clock, and every 2.5 s the integrity, the ground bleed and the end.
  // owned: the flags (phase 4: the bunkers) each side holds
  updateStrike(owned) {
    const S = this.strike;
    if (this.phase !== 0) return;
    S.secs = Math.max(0, S.secs - DT);
    let aloft = 0;
    for (const v of this.vehicles) if (v.alive && isPlane(v.type)) aloft++;
    if (aloft !== S.aloft) { S.aloft = aloft; this.strikeTickets(); }
    this.bleedAcc += DT;
    if (this.bleedAcc < 2.5 && S.secs > 0) return;
    this.bleedAcc = 0;
    const all = this.flags.length + this.holds.length;
    S.raw = integrityOf(this.map, S.targets);
    if (all && owned[S.attacker] > all / 2 && S.raw - S.worn > STRIKE.flatten + STRIKE.floor) S.worn = Math.min(S.raw - STRIKE.flatten - STRIKE.floor, S.worn + STRIKE.bleed);
    S.integ = Math.max(0, S.raw - S.worn);
    this.strikeTickets();
    this.checkRoundEnd();
  }
  // -> [winner, why] once the round is decided, else null
  strikeResult() {
    const S = this.strike, att = S.attacker;
    if (S.integ <= STRIKE.flatten) return [att, 'base'];
    if (S.reserve <= 0 && S.aloft <= 0) return [1 - att, 'reserve'];
    if (S.secs <= 0) return [1 - att, 'time'];
    return null;
  }
  // Phase 1's stand-in for a bomb run (the commander's and admin's `bomb`): a stick of bombs across a target (its
  // index, else the nearest standing one to the base's middle) or a point, along a heading; down: the bomber is shot
  // down after it (an airframe off the reserve). by: the player it counts for (-1 none). -> { ok, msg } | { ok: false, error }
  strikeBomb({ target = null, x = null, z = null, yaw = null, down = false, by = -1 } = {}) {
    const S = this.strike;
    if (!S) return { ok: false, error: 'Not a strike round' };
    if (this.phase !== 0) return { ok: false, error: 'The round isn’t under way' };
    if (S.reserve <= 0) return { ok: false, error: 'No bombers left' };
    let at = null;
    if (x != null && z != null) at = { x: Number(x), z: Number(z) };
    else if (target != null) at = S.targets[target | 0];
    else {   // the standing target nearest the HQ
      const hq = this.map.hqs[1 - S.attacker];
      at = S.targets.filter((t) => integrityOf(this.map, [t]) > 0).sort((a, b) => Math.hypot(a.x - hq.x, a.z - hq.z) - Math.hypot(b.x - hq.x, b.z - hq.z))[0] || S.targets[0];
    }
    if (!at || !Number.isFinite(at.x) || !Number.isFinite(at.z)) return { ok: false, error: 'No such target' };
    const heading = yaw != null && Number.isFinite(Number(yaw)) ? Number(yaw) : Math.random() * Math.PI * 2;
    const B = STRIKE.bomb, owner = this.players.has(by) && this.players.get(by).team === S.attacker ? by : -1;
    for (const [bx, bz] of stickPoints(at.x, at.z, heading)) {
      const y = bombPoint(this.map, bx, bz);
      this.explode(bx, y, bz, BOOM.BOMB, B.radius, B.dmg, B.blockDmg, B.blockRadius, owner, KW.BOMB, B.crater, B.vehDmg);
    }
    if (down) S.reserve--;
    S.raw = integrityOf(this.map, S.targets); S.integ = Math.max(0, S.raw - S.worn);
    this.strikeTickets();
    this.checkRoundEnd();
    return { ok: true, msg: `stick on ${Math.round(at.x)}, ${Math.round(at.z)} · base ${Math.round(S.integ * 100)}% · ${S.reserve} bombers left` };
  }

  // While the round-end card is up: build the next map in a worker (a round change then only decodes it) so its
  // file can be offered to the clients ahead of the change (info().next, fetched by the client during the card).
  prepareNext() {
    try {
      const next = this.nextLevel, info = this.levelFor(next, this.round + 1);
      if (!info.bytes) this.maps.prebuild(info);
    } catch (e) { this.log(`[game] next map not prepared: ${e.message}`); }
  }
  // the file of the next map, once it's ready (round over only)
  nextFile() {
    if (this.phase !== 1) return null;
    const next = this.nextLevel, info = this.levelFor(next, this.round + 1);
    if (next === this.map.level && (info.strike ?? -1) === (this.map.base?.team ?? -1) && !(info.hash && info.hash !== this.mapFile.hash)) return null;   // the same map: the clients have it
    const file = info.bytes ? this.maps.keep(info.bytes) : this.maps.fileFor(info.key);
    return file && { hash: file.hash, size: file.size };
  }

  // Admin (tools/commander.js): end the round now - the usual round-end card (winner on tickets, or a draw) - and,
  // with nextSeed, start the next round on that map instead of the rotation's next one.
  endRound(level = null) {
    this.pendingLevel = level === null ? null : this.levelInfo(level).key;
    if (this.phase === 2) { if (level !== null) { this.round = 0; this.resetRound(); } return; }   // the match lobby: another map at once (no round played; still waiting)
    if (level !== null) this.vote = null;   // a map named: no vote
    if (this.phase !== 0) { this.phaseTimer = Math.min(this.phaseTimer, ROUND_END_TIME); this.prepareNext(); return; }   // already over: the pick applies
    this.phase = 1;
    this.winner = this.strike ? 2 : this.tickets[0] > this.tickets[1] ? 0 : this.tickets[1] > this.tickets[0] ? 1 : 2;   // 2 = draw (a strike round called: a draw, its tickets are only a mirror)
    this.phaseTimer = ROUND_END_TIME;
    this.evAll().u8(E.ROUND).u8(1).i8(this.winner);
    this.roundSummaries();
    this.onRound?.('end', { winner: this.winner, tickets: this.tickets, why: 'admin' });
    if (level === null) this.startVote();
    this.prepareNext();
    this.log(`[admin] round ended, next map ${this.nextLevel}`);
  }

  // Admin (tools/commander.js): start this round over on the same map, now - no round-end card. Tickets, flags,
  // destruction, masts and vehicles all reset and everyone redeploys. The rotation is untouched.
  restartRound() {
    this.pendingLevel = this.map.level;
    this.log('[admin] round restarted');
    this.resetRound();
  }

  resetRound() {
    this.vote = null;
    const next = this.nextLevel;
    this.lastRound = { level: this.map.level, round: this.round, spawnDeaths: [...this.spawnDeaths.values()] };
    if (this.spawnDeaths.size) this.log('[playtest] ' + JSON.stringify(this.lastRound));
    const fresh = this.levelInfo(next).hash;   // (a saved map read again: saved anew since this round began)
    if (next !== this.map.level) this.env.resetTime();   // another map: the day starts over at the start hour
    const side = this.levelFor(next, this.round + 1).strike ?? -1;   // (a strike round: the base on the side defending it)
    if (next !== this.map.level || (fresh && fresh !== this.mapFile.hash) || side !== (this.map.base?.team ?? -1)) { this.loadMap(next, this.round + 1); this.useRules(this.levelInfo(next)); }
    else resetMap(this.map);
    this.env.dry = !!biome(this.map.biome).sand;
    if (!this.map.support) supportCosts(this.map);
    const index = this.levels.indexOf(next);
    if (index >= 0) this.levelIndex = index;
    this.pendingLevel = null;
    this.round++; this.battleTick = this.tick;
    this.bleedAcc = 0;
    this.spawnDeaths.clear();
    // Events queued since the last snapshot refer to the previous world's box and vehicle IDs.
    this.events.reset();
    this.destroyed.length = 0; this.railFix.clear();
    this.lampsBroken.clear();
    this.wildfire.reset(this.map); this.barrels.reset(this.map);
    this.cratersSent = 0;
    this.projectiles.length = 0;
    this.smokes.length = 0;
    this.flags = this.map.flags.map(() => ({ owner: -1, cap: 0 })); this.holds = (this.map.railways || []).map(() => ({ owner: -1, cap: 0 }));   // (holds: the armoured train on each railway, held as a flag is)
    this.tickets = [this.startTickets, this.startTickets];
    this.startStrike();
    this.phase = this.started ? 0 : 2; this.phaseTimer = 0; this.winner = -1;   // (a match lobby's map changed: still waiting, the countdown off)
    this.kept.clear();   // (a new round: nobody's score to pick up)
    for (const p of this.players.values()) {
      p.s.veh = -1; p.s.alive = 0; p.health = 0; p.respawnTick = this.tick + TICK_RATE; p.kills = 0; p.deaths = 0; p.score = 0; p.st = newStats(); p.medals = 0; p.carried = null; p.healPts = 0; p.driverAcc = 0; p.hurtBy?.clear();
      p.spawnChoice = -1; p.deathPos = null; p.callout = null; p.order = null; p.beaconMark = null; p.deployment = null; p.lastDamageTick = p.lastFireTick = -9999;
      p.inputs.length = 0; p.lastInput = { ...NEUTRAL_INPUT }; p.prevButtons = 0; p.hist.fill(0);
      p.events.reset();
    }
    this.cargo = []; this.looseCheck = false;   // (the containers aloft: liftBox)
    this.trains = null; this.vehicles = [...this.map.vehicleSpawns, ...extraVehicleSpawns(this.map), ...trainSpawns(this.map)].map((sp, i) => this.makeVehicle(i, sp));   // (the map's own, then the newer ones the server places: vehicle-spots.js; then the armoured train's cars, shared/train.js)
    this.botTarget = this.levelBots(); this.balanceBots();   // (each level its own number of bots)
    this.evAll().u8(E.ROUND).u8(0).i8(-1);
    this.passes = [];
    if (this.phase === 0) this.startPasses();
    for (const p of [...this.players.values(), ...this.spectators]) if (p.conn?.open) this.sendMap(p);
    if (this.phase === 0) this.onRound?.('start');
    this.log(`[game] new round on ${this.map.name} (${next})`);
  }

  // The match lobby (phase 2): the commander starts the match (server/commands.js 'start'); after START_COUNTDOWN
  // seconds, shown to everyone in it, the battle begins - bots join, and everyone can deploy. -> false: not waiting,
  // or counting down already
  startCountdown() {
    if (this.phase !== 2 || this.phaseTimer > 0) return false;
    this.phaseTimer = START_COUNTDOWN;
    this.log(`[game] match starting in ${START_COUNTDOWN} s`);
    return true;
  }
  beginMatch() {
    this.started = true; this.phase = 0; this.phaseTimer = 0; this.battleTick = this.tick;
    this.tickets = [this.startTickets, this.startTickets]; this.bleedAcc = 0;
    this.flags = this.map.flags.map(() => ({ owner: -1, cap: 0 })); this.holds = (this.map.railways || []).map(() => ({ owner: -1, cap: 0 }));   // (holds: the armoured train on each railway, held as a flag is)
    this.startStrike();
    for (const p of this.players.values()) { p.spawnChoice = -1; p.respawnTick = this.tick; p.kills = p.deaths = p.score = 0; p.st = newStats(); p.medals = 0; p.carried = null; p.healPts = 0; p.driverAcc = 0; p.hurtBy?.clear(); }
    this.kept.clear();
    this.botTarget = this.levelBots(); this.balanceBots();
    this.evAll().u8(E.ROUND).u8(0).i8(-1);
    this.startPasses();
    this.onRound?.('start');
    this.log(`[game] match started on ${this.map.name} (${this.humans()} players)`);
  }

  // ---------------- network output ----------------
  broadcast() {
    this.envPhys = this.env.physics();
    const c = this.common.reset();
    c.u16(this.tickets[0]).u16(this.tickets[1]).u8(this.phase).i8(this.winner).u16(Math.ceil(this.phaseTimer * 10));
    if (this.phase === 1) {   // round over: name the next battlefield (seed, plus the key of a base map)
      const next = this.levelInfo(this.nextLevel);
      c.u32(next.seed).str(typeof next.key === 'string' ? next.key : '');
      const v = this.vote;   // the vote: its maps with their votes, and whether it's still open
      c.u8(v ? v.options.length : 0);
      if (v) {
        const counts = this.voteCounts();
        v.options.forEach((key, i) => { const l = this.levelInfo(key); c.u32(l.seed).str(typeof l.key === 'string' ? l.key : '').u8(counts[i]); });
        c.u8(v.open ? 1 : 0);
      }
    }
    c.u8(this.roundsToWin).u8(this.series[0]).u8(this.series[1]);   // the series (0 rounds to win: none)
    const S = this.strike;   // a strike round (docs/strike-plan.md): attacker, integrity in halves of a percent, reserve, aloft, seconds left
    if (S) c.u8(1).u8(S.attacker).u8(Math.round(S.integ * 200)).u8(S.reserve).u8(S.aloft).u16(Math.ceil(S.secs)).u8(Math.min(255, Math.ceil(Math.max(0, (S.nextSortie || 0) - this.tick) / TICK_RATE))).u8(this.strikeRule('inAir'))
      .u8(Math.min(255, S.air.sorties)).u16(Math.min(65535, S.air.dropped)).u16(Math.min(65535, S.air.hits)).u8(Math.min(255, S.air.downed));
      if (S) { c.u8(S.bunkers.length); for (const h of S.bunkers) c.u8(h > 0 ? Math.max(1, Math.ceil(h * 255)) : 0); }   // (each AA bunker's health, 0 a ruin)   // (then the seconds until the next bomber may take off and how many may be up: the deploy screen's Bomber row; the air war's tally: the round-end card)
    else c.u8(0);
    writeEnv(c, { ...this.env.state, wet: this.envPhys.wet });
    c.u8(this.flags.length);
    this.flags.forEach((f, i) => c.i8(f.owner + (f.owner >= 0 && this.contested(i) ? 4 : 0)).i8(f.cap * 127));   // owner + 4: an enemy is on it (no spawning there)
    c.u8(this.holds.length); this.holds.forEach((h, line) => c.i8(h.owner + (h.owner >= 0 && this.holdContested(line) ? 4 : 0)).i8(h.cap * 127));   // the armoured train's hold on each railway, as a flag's (none: 0)
    c.u8(this.players.size);
    for (const p of this.players.values()) {
      const s = p.s;
      const firing = this.tick - p.lastFireTick <= SNAPSHOT_EVERY ? 1 : 0;
      c.u8(p.id);
      c.u8(s.alive | (p.team << 1) | (s.crouch << 2) | (s.ads << 3) | (firing << 4) | ((s.reload > 0 ? 1 : 0) << 5) | (s.sprint << 6) | ((s.switchT > 0 ? 1 : 0) << 7));
      c.pos(s.x).pos(s.y).pos(s.z);
      c.u16(((wrapAngle(s.yaw) + Math.PI) / (Math.PI * 2)) * 65535).i16(s.pitch * 20000);
      c.u8(Math.ceil(Math.max(0, p.health))).u8(s.weapon | (s.prim << 2));   // (bits 2-7: the primary, PRIMARIES)
      const safe = this.safeSquadMate(p);
      c.u8(s.veh < 0 ? 255 : s.veh).u8(s.seat).u8(s.prone | (safe << 1) | ((p.repairing >= 0 ? 1 : 0) << 2) | ((s.mv & 3) << 3) | ((s.chute === 2 ? 1 : 0) << 5)).i8(Math.round(s.lean * 127)).u8(s.att);   // (bit 2: an engineer at work; bits 3-4: a move under way, MOVE); then the lean, the primary's attachments (attByte)
    }
    const vis = this.vehicles.filter((v) => !v.hidden);
    if (this.cargo.length) vis.push(...this.cargo);
    c.u8(vis.length);
    for (const v of vis) {
      const D = VDEF[v.type];
      let occ = 0;
      for (let i = 0; i < SEATS_MAX; i++) if (v.occ[i] >= 0) occ |= 1 << (i < 4 ? i : i + 1);   // (seats 0-3 in bits 0-3, 4-5 in bits 5-6)
      c.u8(v.id).u8((v.type & 3) | (v.team << 2) | (v.alive << 3) | ((v.hp < D.hp * 0.3 ? 1 : 0) << 4) | (v.onGround << 5) | ((v.w[0].alt & 1) << 6) | ((v.make ?? v.team) << 7));
      c.pos(v.x).pos(v.y).pos(v.z);
      c.u16(((wrapAngle(v.yaw) + Math.PI) / (Math.PI * 2)) * 65535).i8(v.pitch * 100).i8(v.roll * 100);
      c.u16(((wrapAngle(v.turret) + Math.PI) / (Math.PI * 2)) * 65535).i16(v.gun * 10000);
      c.u8(Math.round(clamp(v.hp / D.hp, 0, 1) * 255)).u8(occ | (((v.type >> 2) & 1) << 4) | (((v.type >> 3) & 1) << 7)).i8(v.throttle * 127);   // (occupancy; bit 4: the type's third bit, bit 7 its fourth)
      c.i16(v.vx * 64).i16(v.vy * 64).i16(v.vz * 64);
      c.u8(v.slung >= 0 ? v.slung : 255);   // the transport carrying it on its sling (shared/sling.js), 255 none
    }
    c.u8(this.projectiles.length);
    for (const pr of this.projectiles) c.u16(pr.id).u8(pr.type | (pr.team === 1 ? 0x80 : 0)).pos(pr.x).pos(pr.y).pos(pr.z).i16(pr.vx * 32).i16(pr.vy * 32).i16(pr.vz * 32);
    const common = c.bytes();

    // each client: the events since the last snapshot, then the snapshot (as a delta when it confirmed one)
    for (const p of [...this.players.values(), ...this.spectators]) {
      if (!p.conn || !p.ready) { p.events.reset(); continue; }
      let world = this.events;
      if (p.skipEvents) {
        const { n, at } = p.skipEvents;
        world = { n: this.events.n - n, bytes: () => this.events.bytes().subarray(at) };
        p.skipEvents = null;
      }
      p.session.flush(this.tick, world, p.events, (w) => {
        w.u32(p.lastSeq).u8(p.id);
        writeSelf(w, p.s, p.health, (p.respawnTick - this.tick) / TICK_RATE);
        if (p.s.veh >= 0) { const v = this.vehicles[p.s.veh]; writeVehFull(w, v, this.slungOf(v)); }
      }, common);
    }
    this.events.reset();
    this.cratersSent = this.map.craters.length;
  }

  sendRoster(target) {
    if (!target.conn || !target.ready) return;
    const w = new Writer(64 * this.players.size + 8);
    w.u8(S.ROSTER).u8(this.players.size);
    for (const p of this.players.values()) {
      w.u8(p.id).u8(p.team).str(p.name).u16(p.kills).u16(p.deaths).i16(p.score).u16(p.bot ? 0 : p.ping).u8((p.bot ? 1 : 0) | (p.id === this.commander ? 2 : 0) | (this.isLeader(p) ? 4 : 0)).u8(p.cls).u8(p.squad).u16(p.medals || 0).u8(Math.min(255, p.level || 0));   // (bit 1: the match commander; bit 2: the squad's leader; then the medals' bits, MEDALS; then the level, shared/ranks.js, 0 for none)
    }
    target.conn.send(w.bytes());
  }

  // ---------------- the next-map vote ----------------
  // On the round-end card the players vote on the next map: the rotation's next, and up to two more of the match's
  // own maps (not the one just played; other lands first). It closes VOTE.closeAt s before the card ends: the most
  // votes win, a tie or no votes the rotation's next. A map named by the admin or the commander means no vote.
  startVote() {
    this.vote = null;
    if (!this.mapRotation || this.pendingLevel != null) return;
    const next = this.nextLevel, here = this.map.level, land = (k) => biome(this.levelInfo(k).biome).key;
    const rest = [...new Set(this.levels)].filter((k) => k !== next && k !== here);
    if (!rest.length) return;
    const picks = [next], lands = new Set([land(next), this.map.biome && biome(this.map.biome).key]);
    for (const pass of [0, 1]) for (const k of rest) {   // other lands first, then whatever is left
      if (picks.length >= VOTE.options) break;
      if (picks.includes(k) || (pass === 0 && lands.has(land(k)))) continue;
      picks.push(k); lands.add(land(k));
    }
    this.vote = { options: picks, votes: new Map(), open: true };
  }
  voteCounts() {
    const n = new Array(this.vote.options.length).fill(0);
    for (const [id, i] of this.vote.votes) if (this.players.has(id)) n[i]++;
    return n;
  }
  closeVote() {
    const v = this.vote;
    v.open = false;
    const n = this.voteCounts();
    let best = 0;
    for (let i = 1; i < n.length; i++) if (n[i] > n[best]) best = i;
    const key = v.options[best];
    if (key !== this.nextLevel) { this.pendingLevel = key; this.prepareNext(); }   // (built in a worker in the card's last seconds)
    if (v.votes.size) this.chat(-1, `Next battlefield by vote: ${this.levelInfo(key).name}${n[best] ? ` (${n[best]} of ${v.votes.size})` : ''}`);
    this.log(`[vote] next ${key} · ${v.options.map((k, i) => `${k}:${n[i]}`).join(' ')}`);
  }

  // ---------------- the match commander ----------------
  // Who may command: a connected human (on any device: the Match tab is in the pause menu, which touch screens open too).
  canCommand(p) { return !!p && !p.bot && !p.spectator && !!p.conn; }
  setCommander(p, how = '') {
    const was = this.commander;
    this.commander = p ? p.id : -1; this.commandOffer = null; this.handoverDue = false; this.commanderLeft = null; this.rosterDirty = true;
    if (p && p.id !== was) { this.chat(-1, `${how}${p.name} is now the match commander`); this.log(`[cmd] ${p.name} is the match commander`); }
  }
  // offer command to the players in queue, in turn (each OFFER_SECS to answer). voluntary: the commander handing it
  // on (no answer: they keep it); otherwise the commander has gone, and if nobody takes it, it passes by itself
  // (passCommand): the match goes on as long as somebody's in it
  offerCommand(queue, { voluntary = false } = {}) {
    if (this.commandOffer) this.sendOffer(this.commandOffer.queue[this.commandOffer.idx], 0);
    this.commandOffer = { queue, idx: -1, until: 0, voluntary, declined: new Set() };
    this.nextOffer();
  }
  nextOffer() {
    const o = this.commandOffer;
    while (++o.idx < o.queue.length) {
      const p = this.players.get(o.queue[o.idx]);
      if (!this.canCommand(p)) continue;
      o.until = this.tick + OFFER_SECS * TICK_RATE;
      this.sendOffer(p.id, OFFER_SECS);
      if (!o.voluntary) this.chat(-1, `Match command offered to ${p.name}`);
      return;
    }
    this.commandOffer = null;
    if (o.voluntary) this.chat(-1, 'Command stays where it was');
    else this.passCommand(o.declined, 'Nobody took command: ');
  }
  // command goes to whoever has been in the match longest, before anyone who said no to it; with nobody connected it
  // waits for the next one who is (updateHandover), and the lobby ends a match left empty (emptyMs)
  passCommand(declined = new Set(), how = '') {
    const all = this.commandLine(), p = all.find((q) => !declined.has(q.id)) ?? all[0];
    if (!p) { this.handoverDue = true; return; }
    this.setCommander(p, how);
    this.evTo(p).u8(E.CHAT).u8(255).str(`You command the match${this.phase === 2 ? ': press START when everyone is in' : ''}. The pause menu’s Match tab has the commands, and hands it on`);
  }
  commandLine() { return [...this.players.values()].filter((q) => this.canCommand(q)).sort((a, b) => a.joinedAt - b.joinedAt); }
  sendOffer(id, secs) {
    const p = this.players.get(id);
    if (p?.conn) p.conn.send(new Writer(48).u8(S.OFFER).u8(secs).str(this.commandOffer?.voluntary ? 'The match commander hands command to you' : 'The match commander has left').bytes());
  }
  answerOffer(p, yes) {
    const o = this.commandOffer;
    if (!o || o.queue[o.idx] !== p.id) return;
    if (yes && this.canCommand(p)) { this.sendOffer(p.id, 0); this.setCommander(p); return; }
    this.sendOffer(p.id, 0);
    if (!o.voluntary) { o.declined.add(p.id); this.chat(-1, `${p.name} declined command`); }
    this.nextOffer();
  }
  updateHandover() {
    if (!this.commandable) return;
    const left = this.commanderLeft;
    if (left?.pid && this.commander < 0) {   // back before anyone took it: theirs again
      const back = this.commandLine().find((q) => q.pid === left.pid);
      if (back) {
        const o = this.commandOffer;
        if (o) this.sendOffer(o.queue[o.idx], 0);
        this.setCommander(back); return;
      }
    }
    if (this.handoverDue) {   // the commander has gone (after the reconnect grace): ask the others, by join order
      const line = this.commandLine();
      if (!line.length) return;   // (nobody connected: the first who is gets it)
      this.handoverDue = false;
      if (left && !left.said) { left.said = true; this.chat(-1, 'The match commander has left'); }
      if (line.length === 1 || this.phase === 2) this.passCommand();   // the only one left, or a match lobby (someone must be able to press START): no question
      else this.offerCommand(line.map((q) => q.id));
      return;
    }
    const o = this.commandOffer;
    if (o && this.tick >= o.until) {
      const p = this.players.get(o.queue[o.idx]);
      if (p) this.sendOffer(p.id, 0);
      this.nextOffer();
    }
  }

  // the match is over (server/lobby.js): everyone in it gets the reason and goes back to the title; its map files
  // are let go
  close(reason = 'The match has ended') {
    for (const p of this.players.values()) if (!p.bot) this.onSession?.('leave', p, 'match ended');
    this.onRound?.('close');
    for (const p of [...this.players.values(), ...this.spectators]) {
      if (!p.conn) continue;
      const ws = p.conn; p.conn = null;
      try { this.sendKick(ws, reason); } catch { /* socket gone */ }
    }
    this.players.clear(); this.spectators.clear();
    this.maps.release(this);
  }

  info() {
    const e = this.env.state;
    return {
      seed: this.seed, level: this.map.level, biome: this.map.biome, mapName: this.map.name, mode: this.mode,
      strike: this.strike ? { attacker: this.strike.attacker, integ: Math.round(this.strike.integ * 100) / 100, reserve: this.strike.reserve, aloft: this.strike.aloft } : null, round: this.round, players: this.players.size, humans: this.humans(), tick: this.tick, tickets: this.tickets,
      flags: this.flags.map((f) => f.owner), uptime: Math.round(performance.now() / 1000), version: PROTOCOL_VERSION,
      time: Math.round(e.time * 10) / 10, rain: Math.round(e.rain * 100) / 100, cloud: Math.round(e.cloud * 100) / 100, wind: Math.round(e.windSpeed * 10) / 10,
      vehicles: this.vehicles.filter((v) => v.alive).length, next: this.matchWinner < 0 ? this.nextFile() : null, roundsToWin: this.roundsToWin, series: this.series,
      map: this.mapFile && { hash: this.mapFile.hash, size: this.mapFile.size },   // the map file played now: a page fetches it while its scripts load (public/js/early.js)
    };
  }
}

export function sanitizeName(n) {
  // ([CMD] is the match commander's mark, drawn by the client from the roster: nobody can wear it in their name)
  let s = String(n || '').replace(/[^\p{L}\p{N} _\-.\[\]]/gu, '');
  for (let i = 0; i < 8 && /\[\s*c\s*m\s*d\s*\]/i.test(s); i++) s = s.replace(/\[\s*c\s*m\s*d\s*\]/gi, '');   // ([C[CMD]MD] too)
  return s.replace(/\s+/g, ' ').trim().slice(0, 16);
}
