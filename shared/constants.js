// Game-wide constants shared by client and server.
export const PROTOCOL_VERSION = 159; // 159: garden walls (the map's `walls`: shared/walls.js). 158: trenches join up, and a connecting trench (earthworks.trenches' len; their floors where they meet). 157: a map's trenches, shell holes and outcrops are in its own data (earthworks, outcrops). 156: and trenches, dug into its ground (shared/trenches.js). 155: Opus Crossing has outcrops of rock, solid (shared/outcrops.js). 154: a level may be a player's own map, map:<slug>~<mark> (shared/levels.js isOwnMap), which an older page can't name. 153: a road may be wider than the usual (road.wide, shared/map.js: where deep snow lets go of the wheels, roadDist). 152: the transport planes curve in past the middle of the map, and a map's own route may bend (via, shared/flyover.js). 151: a map's own airdrop routes (saved.airdrop, shared/flyover.js). 150: the parachute opens when its soldier says so (CHUTE), not by itself; deploying from the airship (AIRSHIP_SPAWN); the transport's drop zone flown higher (PASS.agl). 149: the crashed airliner's cabins sit by the highest ground under their floors (shared/wreck.js). 148: an armoured wagon's 30 mm and its gunner turn about the gun's own ring (turretPoint in shared/vehicles.js), not the wagon's middle. 147: the HC-40 slings containers too (shared/sling.js; VT.CONTAINER 15, ids from CARGO_ID in the snapshot's vehicles while aloft): E.CARGO, and WELCOME lists those lifted or set down after the shoved boxes. 146: a load is hooked from 2.5-22 m up, and wound in when that's more than its cable (SLING.window / reel, predicted). 145: red barrels burn and go up (shared/barrels.js): E.IGNITE (u16 box, u8 tenths of a second left), WELCOME ends with those burning (u8 count, then the same), BOOM.BARREL, KW.BARREL 27. 144: a jump at a fence vaults it (shared/sim.js fenceAhead / vaultFence: a hand on its top rail) instead of hopping it. 143: a slung load tugs its helicopter only sideways (never down: shared/sling.js stepSling) and its swing dies away relative to it (SLING.damp). 142: sling loads (shared/sling.js) - the HC-40's pilot hooks a vehicle under it and carries it on a cable: a u8 per vehicle in the snapshot after its velocity, the transport carrying it (255 none); the full vehicle state ends with u8 load, u8 slung and, carrying one, the load's state (u8 type, u8 team, f32 x y z vx vy vz yaw pitch roll, u8 onGround | alive << 1); E.SLING (u8 helicopter, u8 load, u8 kind); KW.DROP 26. 141: the transport helicopter is the HC-40 tandem-rotor heavy lift (VDEF[7]: its hull a chain of spheres against structures, hullSpheres; new hitboxes and seats, the sixth a ramp gunner, door 2). 140: soldiers on foot slow down walking up steep ground (SLOPE, shared/sim.js), down to a crawl up a cliff. 139: the bomb bay reloads in 20 s (VW[7], predicted); an AA bunker's bombOnly blocks no longer crushable by a tank (crushable). 138: E.EXPLODE's BOOM.BOMB (a bomber's bomb's own burst). 137: a strike round's base targets spotted for the bombers (C.CALLOUT SPOT with x 2: target is the index in map.base.targets; E.SPOT kind 2 to the attackers); the strike part ends with how many bombers may be up (a saved map's saved.strike). 136: 136: merged main - a vault reaches over walls up to MOVE.depth 1.4 m thick (was 1.1), the far side looked for with a thin column (sim.js FAR_PROBE): a sandbag wall running at an angle is vaulted, not climbed onto. 135: 135: vehicle type 14, a hill bunker's heavy flak on its roof (KW 25, 88MM); 134: 134: the strike round's part ends with u8 seconds until the next bomber can take off; a strike round's attackers deploy from no HQ (bombers, the airdrop, squadmates, bunkers they hold). 133: the strike round's AA bunkers (its map's flags, shared/gen/base.js) and their guns (VT.FLAKPIT 13). 132: the strike round's bomber (VT.BOMBER 12, VDEF[12], stepPlane in shared/vehicles.js: predicted for its pilot) and its bombs (VW 7, PROJ.BOMB 9). 131: strike mode (docs/strike-plan.md, phase 1): the snapshot's strike part after the series (u8 0 none, or 1 then u8 attacker, u8 integrity * 200, u8 reserve, u8 aloft, u16 seconds left); KW.BOMB 24; S.MATCH's rules end with u8 mode (1 strike). 130: 130: the armoured train's locomotive at one end (TRAIN_CARS wagon, wagon, locomotive; both wagons face away from it, the inner wagon's 30 mm holding its fire over the outer one: wagonGunMasked), the wagon's hit boxes open above its walls (soldiers on its deck shot over them), no seat in a train the other side holds, a jeep at every flag (FLAG_JEEP: generation), under an open canopy crouch and prone held sink faster (CHUTE.spill) and leave the stance standing. 129: AID kinds 7-12, the bonus points paid (ASSIST, VASSIST, DRIVER, HEALED, REVIVED, REPAIRED). 128: C.SPAWN's optional fifth byte, where along the drop zone to jump (u8, 0..255 of it: PASS.jumpAt, jumpTime in shared/flyover.js); the transport plane sets out PASS.lead 300 m behind its HQ (was 600), so its path - which the clients work out themselves - moved. 127: ranks (docs/profile-plan.md step 4): a u8 level after each roster entry's medals (0 for none). 126: friends (docs/profile-plan.md step 3): C.FRIEND / S.FRIENDS, a title-screen viewer's hello may carry its profile, C.HELLO's last str a friend to join. 125: profile codes (docs/profile-plan.md step 2): C.HELLO's moves after the key (an earlier key's record handed on), S.PROFILE / C.PROFILE (the profile document: name, class, loadouts). 124: player profiles (docs/profile-plan.md): C.HELLO may end with the profile's public key, answered by S.CHALLENGE and C.PROVE (a signature). 123: the armoured train's leading wagon turned round (both guns at its ends), a wagon's gun carried round the curves with it, its machine gun kept off the locomotive (shared/train.js trainPlace, seatAim). 122: the railway's cuts mended by engineers (E.RESTORE: a piece of track alive again; E.MEND: the work's progress to the engineer). 121: the armoured train taken as a flag is (by the soldiers aboard): the snapshot carries each railway's hold after the flags (u8 count, then i8 owner + 4 if contested, i8 cap * 127 each), E.HOLD (u8 line, i8 owner) as it changes hands, spawn id TRAIN_SPAWN 97 (aboard a wagon of the train its side holds); only its holders take its guns, and it counts as a flag in the bleed. 120: the armoured train (shared/train.js): VT.TRAIN_LOCO 10 and VT.TRAIN_CAR 11 on a map with a railway (map.railways), its state after the seats in a train car's full vehicle state (f32 rs, rv, i8 rd, f32 rw, u8 car, u8 line). 119: C.HELLO ends with the device it's sent from (a long str of JSON, shared/device.js; empty from a viewer): the play history keeps it per session. 118: the two sides' transport planes pass ~200 m apart (PASS.side 100) and the second one 35 m higher (PASS.stack): the server's jumpers and the clients' planes agree on the new path. 117: a crashed airliner inside the combat area on generated countryside and desert maps (shared/wreck.js: liveMap adds its colliders - cabins to walk into, the tail, wing and engine as cover). 116: the desert maps' rocket launch site is solid (shared/rocket.js: liveMap adds its colliders after the refinery's). 115: the dam's powerhouse beside its spillway on the flattest ground, the refinery at the oil field's export line with each part on a plinth to the highest ground under it (their colliders moved). 114: the desert maps' refinery is solid (shared/refinery.js: liveMap adds its colliders, as the power station's). 113: the countryside maps' power station is solid (shared/plant.js: liveMap adds its colliders, as the dam's). 112: the alpine maps' hydro dam is solid (shared/dam.js: liveMap adds its colliders after the map's own boxes, so movement near it is predicted against them). 111: open water is a floor for helicopters (stepHeli): they no longer fly under it. 110: the transport plane's pass at a round's start (PASS, shared/flyover.js): E.PASS (u8 team, u32 the tick it set out) and the passes under way at the end of WELCOME (u8 count, then u8 team, u32 tick each); the deploy screen's Airdrop (spawn id AIRDROP_SPAWN 98) jumps from its ramp while it's over its drop zone. 109: the parachute (CHUTE, shared/sim.js): s.chute in the self state (u8 after the lean), the stance byte's bit 5 a soldier under an open canopy. 108: medals and the round summary - E.MEDAL (to the soldier: u8 medal, MEDALS), E.SUMMARY (to each soldier as a round ends: their round's numbers), a u16 of medal bits per player at the end of each roster entry. 107: emplacements (HMG nest, TOW) aren't pushed out of by prediction any more: the server never did (findParked takes ground vehicles), so the client fought it at every nest. 106: a vehicle on a bridge deck passes the piers under it (a steep deck had raised the next pier's top into the hull's band). 105: the HMG nest's and TOW's gunner stands behind the gun and goes round with it (seat onTurret). 104: the UH-12 transport flies heavier (VDEF fly: slower response, climb, sidestep, lean; turn 0.8). 103: new vehicles - VT APC 5, AA 6, TRANSPORT 7, HMG 8, ATGUN 9 (their type's bit 3 in bit 7 of the snapshot's occupancy byte, seats 4-5 in its bits 5-6; six seats of weapon state in the full vehicle state), weapons 30MM, FLAK, TOW, HMG (KW 20-23). 102: squad play - callouts GO, DEFEND, MEDIC, AMMO, SPOT, BEACON; E.SPOT to the team (u8 kind, u8 id, u8 tenths); the roster's bit 2 the squad leader; PROJ.BEACON and its spawn (BEACON_SPAWN 99); AID SPOT, ORDER. 101: attachments (OPTICS, GRIPS, MUZZLES; attByte): C.SPAWN's optional fourth byte, u8 in the self state after the primary, u8 per soldier in the snapshot after the weapon byte. 100: class gadgets for every class on Q (GADGETS): a rifleman's smoke grenade (PROJ.SMOKE 6; E.SMOKE when it pops), an engineer's AT mine (PROJ.MINE 7, KW 19); E.THROW what 4 smoke, 5 mine; E.KIT is any class's gadget state; a projectile's type byte in the snapshot carries its thrower's team in bit 7. 99: the P-9 pistol, a fourth weapon slot (3; WEAPONS[3], KW 18): its magazine (u8) and reserve (u16) in the self state after the launcher's. 98: the M-12 shotgun (PRIMARIES[5], an engineer's; KW 17): a shot is pellets, each its own E.SHOT, those after the first with bit 7 of the weapon byte set (impact only). 97: class loadouts - a primary per soldier (PRIMARIES, LOADOUTS): C.SPAWN's optional third byte, u8 in the self state after the weapon, bits 2-7 of the snapshot's weapon byte; kills by the new ones are KW 13-16. 96: lean (BTN.LEAN_L / LEAN_R, LEAN): f32 in the self state, i8 per soldier in the snapshot after the stance byte; shots come from the leaned eye and the head's hitbox leans. 95: vault, mantle and slide (MOVE, shared/sim.js): the move in the owner's self state (u8 kind, then its clock and path) and in the stance byte (bits 3-4). 94: E.HIT's flags carry the weapon (bits 2-6, KW), so the hit marker shows what hit. 93: class gadgets and support feedback: BTN.GADGET (Q) throws a medic's first aid kit (PROJ.KIT, E.THROW what 3), the stance byte's bit 2 an engineer repairing (tools out), E.AID to whoever was helped (AID kinds); repair needs the engineer at the vehicle. 92: a door opens away from whoever opens it (E.DOOR 2: out of the house; an open door in WELCOME with bit 15 set swung out). 91: a player-made match is made with the default rules and its commander sets them in the match lobby (C.CMD rules, now a long string: u16 length; S.MATCH carries the rules, MATCH_FLAG.RULES). 90: land beyond the combat area (map.skirt, shared/skirt.js): the hard limit moves out into it (map.hardBound), E.BOUNDS warns a soldier outside the line and KW.BOUNDS kills after 10 s. 89: the match lobby: a player-made match waits in phase 2 (no bots, no spawning; phaseTimer the countdown once its commander starts it, C.CMD start). 88: blasts on frozen water break the ice (map.iceHoles: solidAt lets things through). 87: the next-map vote: on the round-end card the snapshot lists the maps (u32 seed, str key, u8 votes) and whether the vote is open; C.VOTE. 86: the match commander: the roster's commander bit, C.CMD, C.OFFER / S.OFFER, HELLO's touch flag. 85: a match's series in the snapshot (u8 rounds to win, u8 series won per team, after the round state). 84: several matches on one server: C.HELLO says which to join (JOIN), S.MATCH names it. 83: tanks climb logs and boulders (slowed while on them; trackSupport / trackRest) instead of stopping against them. 82: lightning lands on trees and may set them alight; fire spreads through the foliage (E.BURN; what's burning and burnt in WELCOME; KW.FIRE). 81: lamps break when shot or blasted (E.LAMP; broken lamps in WELCOME). 80: the oil field's pipes break: colliders in 3 m pieces, explosives (rocketOnly) and tanks driving through (crushable). 79: tanks and jeeps pass over ammo crates (no collision). 78: a lamp post run over costs a tank little speed and barely bumps it (it was a tree trunk to the sim). 77: buildings may be turned to any angle (map.frames, a box's fr / lmin / lmax: shared/frames.js); soldiers meet a turned box as a circle and slide along it. 76: roads may be bot paths (road.path: routed along, never drawn). 75: a map's buildings and doors may carry their own looks (b.tiles, d.col: the level editor took one before them away). 74: saved maps as levels (keys map:<slug>, which an older client can't label). 73: parked tanks and jeeps push soldiers per input, predicted (parkedPush). 72: the server sends the map it built (S.MAP / C.MAP, /maps/<hash>.glmap): clients no longer generate it. 71: the authored East Glen (east-glen: seed 1337 by hand), first in the default rotation. 70: the alpine summer biome; a treeline in both alpine biomes. 69: more boats on the archipelago (four a team: home jetty, main island, an islet). 68: bridges as shortcuts across gaps (map.viaducts), roads cross water rather than follow it, steep decks ride as ramps. 67: boats faster (24 m/s); their deck walkable and hull solid to soldiers (boatSolid). 66: patrol boats (VT.BOAT 4: stepBoat; the snapshot carries the type's third bit in the occupancy byte), moored at jetties on the archipelago's home islands. 65: the archipelago biome (islands in open sea, bridges across the straits, sandbars); soldiers swim in deep water (SWIM: afloat, slow, no firing); ground vehicles flood in it. 64: bigger levels add a tank and a jeep to each depot and a jeep parked by a building in each team's half (spawn.field). 63: a mountain range down the middle of the alpine valley (passes), bridges over the gorge, no fishing huts on the ice. 62: levels choose their size (map.size; alpine winter 600 m with taller ranges). 61: the fort rebuilt (whole adobe walls, round towers, two gatehouses with doors, rock stairs) and the cable car stations as their own building. 60: timber-clad cable car stations (their tint changes the alpine maps). 59: radar station and cable car steelwork from Blender models (their colliders hidden; map.radar / cableLines carry the positions). 58: the oil field from Blender models; its pipes as joined paths (map.oil.pipes) with ghost colliders. 57: desert fort (mud-brick curtain walls, corner towers) and radar station on their flags. 56: the desert biome (dunes, buttes, a dry wadi with an oasis, mud-brick town, oil field); biomeOf picks biome by biome so adding one only takes seeds over. 55: rideable cable cars (VT.GONDOLA cabins on map.cableLines), one per team up to its mast on a summit; pylons placed to keep the cabins clear of the mountain. 54: frozen water carries soldiers, vehicles and bullets (map.iceY, solidAt); fishing huts, a bigger cable car with a summit plateau, ski lodge and piste. 53: biomes (alpine winter: deep snow slows vehicles off the roads, map.roadDist). 52: three-storey town houses (two flights, a top floor); a lamp in every room sized to it. 51: barns: 6 m doorway, aisle posts, stall dividers, a track to the doors. 50: E.SHOVE (blasts shove containers) and shoved boxes in WELCOME; power lines laid as a network ending at buildings; tanks fell telephone poles. 49: farm barns by the fields (cart doorway, posts), field-edge tracks, turning circles. 48: helicopter fuel in the full vehicle state (f32 after throttle); a landed helicopter pushes soldiers out of its fuselage. 47: every map has a town flag: paved lanes, houses fronting them, shops and halls. 46: vehicle snapshots carry the make (bit 7): a captured vehicle keeps its model. 45: helicopter ceiling 80 m (was 140), climb fading over the last 12 m. 44: KW.MAST, a falling radio mast as the cause of death. 43: E.DAMAGE carries the weapon kind (u8, KW). 42: roads share one track and fork at junctions instead of running side by side; a radio mast for each team on every map. 41: ridged and broken terrain, forest logs and boulder outcrops (colliders), 8 heli rockets a load, slower heli (34 m/s, climbs 6.5) that lands on roofs, roads routed along the contours, firmer jeep handbrake, wire placed by roads and open approaches
export const TICK_RATE = 60;
export const DT = 1 / TICK_RATE;
export const SNAPSHOT_EVERY = 3; // ticks between snapshots -> 20 Hz
export const MAX_PLAYERS = 64;     // the most a match can hold (a player-made match may pick up to it)
export const DEFAULT_PLAYERS = 32; // a match's size unless set: the house matches (MAX_PLAYERS env), a new player-made match, the Game default
export const LAG_COMP_MAX_TICKS = 18; // 300 ms rewind cap
export const HISTORY_TICKS = 64;

// The two armies: the Vael Federation (team 0, blue) and the Kessar Republic (team 1, orange) - their names on every
// screen (TEAM_NAMES), their flags on the capture poles, HQ banners and vehicle pennants (FLAG_FS's emblems), their
// kit (build_characters.py KESSAR) and camouflage (the skin shader). The admin tools still say north / south.
export const FACTIONS = [
  { key: 'vael', name: 'VAEL', full: 'VAEL FEDERATION', army: 'Vael Federal Army' },
  { key: 'kessar', name: 'KESSAR', full: 'KESSAR REPUBLIC', army: 'Army of the Kessar Republic' },
];
export const TEAM_NAMES = FACTIONS.map((f) => f.name);
// a side named in a command (the commanders' and the match commander's `team <who> [side]`): vael / kessar, or the
// old north / south still taken; the words to offer, and the pattern a command's last word is read by
export const TEAM_WORDS = FACTIONS.map((f) => f.key);
export const TEAM_WORD_RE = /\s+(vael|kessar|north|south)$/i;
export const teamOfWord = (w) => (/^(kessar|south)$/i.test(w) ? 1 : 0);
export const START_TICKETS = 250;
export const RESPAWN_TIME = 5;
export const ROUND_END_TIME = 15;

export const PLAYER = {
  radius: 0.34,
  height: 1.8,
  crouchHeight: 1.25,
  eye: 1.62,
  crouchEye: 1.1,
  walk: 5.0,
  sprint: 7.4,
  crouchSpeed: 2.6,
  proneHeight: 0.6,
  proneEye: 0.38,
  proneSpeed: 1.15,
  adsSpeed: 3.0,
  jump: 5.6,
  gravity: -19,
  groundAccel: 70,
  airAccel: 12,
  stepHeight: 0.55,
  maxHealth: 100,
  regenDelay: 6,
  regenRate: 11,   // HP/s once regenDelay has passed since the last hit; paused while sprinting
};
// Deep water (deeper than SWIM.depth under the surface): a soldier swims, floating with his feet SWIM.depth down and
// his head clear - slowly, no sprint, crouch or prone, weapons held up out of the water (no firing, aiming or
// throwing) until he finds his feet again
export const SWIM = { depth: 1.3, speed: 0.42 };
// Steep ground on foot (shared/sim.js moveOnFoot): walking uphill steeper than `start` (rise over run, ~24 degrees)
// slows a soldier, until from `steep` on (~50 degrees) he climbs at `slow` m/s up the slope itself (a 16 m cliff ~20 s);
// downhill and across a slope don't. probe: how far ahead the grade is read
export const SLOPE = { start: 0.45, steep: 1.2, slow: 0.8, probe: 0.8 };
// bot difficulty by name (0-100 %), set from the commander (tools/commander.js `bots`) and shown in chat
export const BOT_SKILL_NAMES = [[15, 'Recruit'], [35, 'Rookie'], [60, 'Regular'], [85, 'Veteran'], [101, 'Elite']];
export const botSkillName = (v) => BOT_SKILL_NAMES.find(([max]) => v < max)[1];

// Input button bits
// Moves (shared/sim.js stepMove; docs/aaa-plan.md 1d): a jump at a low wall in front vaults it (thin enough to go over,
// landing on the far side, a drop of up to `drop` below) or mantles onto it (room to stand on top); crouching from a
// sprint slides. Heights are from the feet; `reach` how far ahead (from the soldier's middle) a wall is looked for.
// While vaulting or mantling the path is scripted (no input, no firing) and the soldier is crouch-sized.
export const MOVE = {
  NONE: 0, VAULT: 1, MANTLE: 2, SLIDE: 3,
  reach: [0.5, 0.75, 1.0], vaultMax: 1.2, mantleMax: 1.9, depth: 1.4, drop: 2.5, clear: 0.12,
  vaultDur: 0.5, mantleDur: [0.45, 0.85], vaultCarry: 4.2,
  slideMin: 6.6, slideSpeed: 8.6, slideDur: 0.85, slideEnd: 3.0, slideTurn: 1.2,
};

export const BTN = {
  JUMP: 1, SPRINT: 2, CROUCH: 4, FIRE: 8, ADS: 16, RELOAD: 32, GRENADE: 64, USE: 128, SEAT: 256, PRONE: 512,
  GADGET: 1024,   // the class's own item (Q; the server's alone, never predicted): the medic throws a first aid kit
  LEAN_L: 2048, LEAN_R: 4096,   // lean round a corner (Alt + A / D): shared/sim.js, LEAN
};
// Leaning (docs/aaa-plan.md 1d): the head and shoulders out to one side by up to `side` m (and down `drop`), eased at
// `rate` a second; only standing or crouched, on the ground, not sprinting, sliding or climbing; as far as there's room
// (a probe at the shoulder, `probe` m wide, in steps of a third). The eye moves with it (shots come from there) and so
// does the head's hitbox; moving while leaning is at `speed` of the pace. `roll`: the camera's and the body's tilt.
// the parachute: bailing out of an aircraft more than `arm` m above the ground arms it (s.chute 1: falling free; 3: so
// too, jump still held from before, as a pilot climbing holds it). It opens (2) when its soldier presses jump, never by
// itself: a fall left too long is a death. Open, it's a hard brake toward `sink` (the speed eases over 1 / brake s, so ~5 m
// from full speed to a landing that doesn't hurt), then a glide steered at up to `glide` m/s; touching down (or the water) packs it
// away. low: how far off the ground the page starts to warn; bot: a bot opens its own somewhere between these heights.
// spill: the sink (m/s) under the canopy with crouch or prone held (the risers pulled down, air spilled)
export const CHUTE = { arm: 8, low: 70, bot: [30, 60], sink: 5, spill: 8.5, brake: 8, glide: 7, accel: 5 };
export const LEAN = { side: 0.38, drop: 0.07, rate: 5, speed: 0.6, roll: 0.24, probe: 0.14 };

// Soldier classes (server-side abilities): rifleman tops up nearby squadmates' ammo, medic heals, revives and throws
// first aid kits (KIT), engineer repairs a friendly vehicle they stand at, tools out (repairReach; still, not firing or aiming). SQUAD_SPAWN: spawn ids >= this are "on teammate (id - SQUAD_SPAWN)".
export const CLASS = { RIFLEMAN: 0, MEDIC: 1, ENGINEER: 2 };
export const CLASS_NAMES = ['RIFLEMAN', 'MEDIC', 'ENGINEER'];
export const ABILITY = { radius: 6, heal: 6, selfHeal: 2, repair: 0.06, repairReach: 2.2, repairStill: 1.2, repairVehSpeed: 2, reviveWindow: 10, reviveRange: 2.6, reviveHealth: 45, ammoEvery: 1.5, squadSafe: 4 };
// a medic's first aid kit (PROJ.KIT): thrown with Q (BTN.GADGET), lies where it lands; the first hurt teammate within
// reach (in flight too) is healed by `heal` at once. One every `cooldown` s, at most `max` of a medic's out at once.
export const KIT = { speed: 12, gravity: -16, life: 30, heal: 50, reach: 1.3, cooldown: 6, max: 2, selfAfter: 1.5 };
// E.AID kinds (to the soldier helped: u8 kind, u8 who, u8 amount)
// Medals (docs/aaa-plan.md Stage 5): earned once a round each, by what a soldier did in it (the server keeps the
// round's stats, newStats; game.js stat / checkMedals): E.MEDAL tells the soldier as one comes, the roster carries
// everyone's as a u16 of bits (the scoreboard's ribbons), and MVP is given as the round ends (the top score).
// Their looks (ribbon, medallion, emblem) are the client's: public/js/medals.js MEDAL_LOOK.
export const MEDALS = [
  { id: 'headhunter', name: 'HEADHUNTER', desc: '5 kills with a headshot', test: (s) => s.heads >= 5 },
  { id: 'rampage', name: 'RAMPAGE', desc: '5 kills in one life', test: (s) => s.bestLife >= 5 },
  { id: 'unstoppable', name: 'UNSTOPPABLE', desc: '10 kills in one life', test: (s) => s.bestLife >= 10 },
  { id: 'triple', name: 'TRIPLE KILL', desc: '3 kills within 4 seconds', test: (s) => s.bestBurst >= 3 },
  { id: 'marksman', name: 'MARKSMAN', desc: 'a kill at 150 m or more', test: (s) => s.longest >= 150 },
  { id: 'blade', name: 'COLD STEEL', desc: '2 knife kills', test: (s) => s.knife >= 2 },
  { id: 'buster', name: 'TANK BUSTER', desc: '2 enemy vehicles destroyed', test: (s) => s.vehicles >= 2 },
  { id: 'lifesaver', name: 'LIFESAVER', desc: '5 revives', test: (s) => s.revives >= 5 },
  { id: 'medic', name: 'FIELD MEDIC', desc: '300 health given to others', test: (s) => s.healed >= 300 },
  { id: 'mechanic', name: 'MECHANIC', desc: 'three whole vehicles mended', test: (s) => s.repaired >= 300 },
  { id: 'supplier', name: 'SUPPLIER', desc: '8 ammunition top-ups to squadmates', test: (s) => s.resupplies >= 8 },
  { id: 'runner', name: 'FLAG RUNNER', desc: '3 flags captured', test: (s) => s.captures >= 3 },
  { id: 'spotter', name: 'SPOTTER', desc: '5 kills on enemies you spotted', test: (s) => s.spots >= 5 },
  { id: 'teamplayer', name: 'TEAM PLAYER', desc: '3 squad orders followed', test: (s) => s.orders >= 3 },
  { id: 'demolition', name: 'DEMOLITION', desc: 'a radio mast brought down', test: (s) => s.masts >= 1 },
  { id: 'mvp', name: 'MVP', desc: 'the round\'s top score', test: null },
];
export const MEDAL_MVP = MEDALS.length - 1;
// the round's stats a soldier's medals and round summary are worked out from (life: kills since the last death;
// burst: kill times within the last few seconds)
export const newStats = () => ({ heads: 0, life: 0, bestLife: 0, burst: [], bestBurst: 0, longest: 0, knife: 0, vehicles: 0, revives: 0, healed: 0, repaired: 0, resupplies: 0, captures: 0, spots: 0, orders: 0, masts: 0, sorties: 0, bombsOn: 0, downed: 0 });   // (sorties, bombsOn, downed: a strike round's air war)
export const AID = { HEAL: 0, KIT: 1, AMMO: 2, REPAIR: 3, GAVE: 4, SPOT: 5, ORDER: 6, ASSIST: 7, VASSIST: 8, DRIVER: 9, HEALED: 10, REVIVED: 11, REPAIRED: 12 };
// bonus points beyond the kill (server/game.js; each told to whoever earned it, E.AID, and shown in the HUD's bonus
// feed): a kill assist - assistMin damage or more on a soldier in the assistWindow s before someone else killed them;
// a vehicle assist - vehAssistMin of its hit points in vehAssistWindow s before someone else wrecked it; the driver
// of a vehicle whose crew kills (driverKill), wrecks a vehicle (driverVehicle) or just hits (driverDamage of the
// gunner's damage points, not told); a medic heal points a hit point healed on a teammate (the aura or a kit taken),
// told in lumps of healStep; a revive; an engineer repair points a whole vehicle mended (told every tenth)
export const BONUS = { assist: 50, assistMin: 20, assistWindow: 10, vehAssist: 100, vehAssistMin: 0.15, vehAssistWindow: 20, driverKill: 50, driverVehicle: 100, driverDamage: 0.25, heal: 1, healStep: 10, revive: 100, repair: 100 };   // (SPOT: a kill on what you spotted; ORDER: an order followed, its points)   // (GAVE: to the medic, a kit of theirs taken: who, hp)
export const SQUAD_SPAWN = 100;
export const SQUAD_SIZE = 4;
export const SQUAD_NAMES = ['Able', 'Baker', 'Charlie', 'Dog', 'Echo', 'Fox', 'George', 'How'];
// Squad callouts (C.CALLOUT -> S.CALLOUT to the squad; B, and the ping wheel held on B): a flag, danger at a point, a
// revive or repair asked for, go here, defend here, a medic or ammo wanted (at the one asking), an enemy spotted (to
// the whole team, E.SPOT: SPOT), the squad leader's spawn beacon (BEACON). The squad leader's flag, go and defend
// callouts are orders (ORDER): they last, bots follow them, and following one pays.
export const CALLOUT = { OBJECTIVE: 0, DANGER: 1, REVIVE: 2, REPAIR: 3, GO: 4, DEFEND: 5, MEDIC: 6, AMMO: 7, SPOT: 8, BEACON: 9 };
export const CALLOUT_LABELS = ['Objective', 'Danger', 'Revive', 'Repair', 'Move here', 'Defend here', 'Need medic', 'Need ammo', 'Spotted', 'Squad beacon'];
// 3D spotting (CALLOUT.SPOT, aimed at an enemy within `range` and `cone` rad of the aim, in sight): marked for the
// spotter's whole team for `secs`; a kill on it by a teammate pays the spotter `assist`. Bots spot what they fight.
export const SPOT = { range: 180, cone: 0.09, secs: 7, assist: 10, every: 1.5 };
// a squad leader's order: how long it stands, and what following it pays (capturing or holding its flag with the squad
// there, a kill near its point) - AID.ORDER to whoever followed it
export const ORDER = { life: 300, near: 25, capture: 25, hold: 10, kill: 5 };
// the squad leader's spawn beacon (PROJ.BEACON, CALLOUT.BEACON): one a squad, set down at the leader's feet; the squad
// may deploy on it (spawn id BEACON_SPAWN) while it stands; enemy fire or a blast within `blast` m wrecks it (hp)
export const BEACON = { hp: 60, blast: 3, life: 600, cooldown: 20 };
export const BEACON_SPAWN = 99;
// the transport plane's pass (shared/flyover.js): at a round's start each side's plane flies in `lead` m behind its HQ,
// `side` m to the right of the line to the enemy's HQ, at `speed` m/s, and curves in to pass the middle of the map `mid` m
// to its own right (swinging in by `swing` of the way there, least and most; a middle over `wide` m off that line is taken as that far); it holds its height over its drop zone (from
// `behind` m short of its HQ to `dropTo` of the way to the other, inside the combat area less `inside` m) - `clear` m
// over the highest ground on its way, `agl` over the drop zone's, at least `under` m under the airship - then `runOn` m on
// it banks (`bank` rad, eased over `ease` m) into a turn of `turn` rad, radius `R`, the way it was curving, climbing to
// `climb` m a metre over `climbIn` m, and flies `out` m on. While it's over the drop zone its side may deploy from its ramp (`ramp` m behind its middle, `drop`
// under it; spawn id AIRDROP_SPAWN), one jumper every `every` s, falling free with their parachute armed (CHUTE) and
// `push` m/s of the plane's way; a dead bot takes the jump `bots` of the time (once a pass). aglLeast / aglMost: how low and
// high a map's own route may lie over its drop zone; unseen: such a plane sets out this far past where anyone can go; viaMost,
// apart, bendR: how many points it may bend through, how near each other (m), and its sharpest bend (radius, m); bankMost: rad
export const PASS = { speed: 45, lead: 300, side: 100, mid: 50, wide: 125, swing: [0.15, 0.3], stack: 35, minDrop: 120, behind: 40, dropTo: 0.7, inside: 15, clear: 50, agl: 150, runOn: 60, R: 230, turn: Math.PI / 2,
  bank: 0.55, ease: 90, climb: 0.14, climbIn: 160, out: 1100, ramp: 13, drop: 1.4, every: 0.3, push: 10, bots: 0.4,
  muster: 5, jumpAt: 0.75, jumpEnd: 0.75,
  aglLeast: 100, aglMost: 250, unseen: 60, under: 50, viaMost: 6, apart: 25, bendR: 90, bankMost: 0.8 };   // (jumpAt: where along the drop zone a soldier jumps unless they pick (0 its start, 1 its end), never later than `jumpEnd` s before it ends - room for a few in line)   // (after the round's first pass, a plane is on call: the first soldier of a side to pick the Airdrop with
// none on its way starts `muster` s of mustering - anyone else may pick it too meanwhile - and then the plane sets out)
export const AIRDROP_SPAWN = 98;
// the armoured train (shared/train.js): its holders deploy aboard one of its wagons (server/game.js spawn)
export const TRAIN_SPAWN = 97;
// the airship (shared/airship.js): while it's over the combat area either side may deploy from its cabin's doors, falling free
// with their parachute armed. inside: that far inside the combat line; under / ahead / side: the doors, from the ship's middle (m);
// every: s between two of a side; soon: it's listed, and a deploy held for it, this long before it's there; bots: how often a dead
// bot takes it while it's over
export const AIRSHIP_SPAWN = 95, SHIP_JUMP = { inside: 15, under: 16.6, ahead: 16, side: 3.4, every: 0.4, soon: 30, bots: 0.12 };
export const BOMBER_SPAWN = 96;   // (a strike round's attackers: into a bomber in the air - one with a free seat, else a new one off the reserve: game.js spawn, launchBomber)

export const RIFLE_HANDLING = { raise: 0.16, magOut: 0.25, magIn: 0.51, seated: 0.72 };
// Progress runs from the release to the end of recovery. A seated magazine has zero displacement.
export function rifleMagazineDrop(progress) {
  const { magOut, magIn, seated } = RIFLE_HANDLING;
  return Math.max(0, Math.min(1, progress / magOut, (seated - progress) / (seated - magIn)));
}
export const SURFACE = { SOFT: 0, WOOD: 1, STONE: 2, METAL: 3, GLASS: 4 };
export const WEAPONS = [
  {
    name: 'AR-7 Rifle', kind: 'hitscan', interval: 60 / 650, mag: 30, reserve: 180, reload: 2.1,
    dmgNear: 25, dmgFar: 17, nearRange: 22, farRange: 70, range: 350, headMul: 2.0,
    spreadHip: 0.03, spreadAds: 0.0035, spreadMove: 0.035, bloom: 0.007, bloomMax: 0.05, bloomDecay: 0.12,
    recoil: 0.012, auto: true, blockDmg: 6,
  },
  {
    name: 'RL-2 Launcher', kind: 'projectile', interval: 0.8, mag: 1, reserve: 1, reload: 2.8,   // 2 rockets carried; ammo crates restock
    speed: 75, gravity: -3, radius: 6.5, dmg: 120, blockDmg: 260, blockRadius: 4.2, vehDmg: 280, crater: [3.2, 0.8],
    spreadHip: 0.01, spreadAds: 0.002, spreadMove: 0.02, bloom: 0, bloomMax: 0, bloomDecay: 1,
    recoil: 0.06, auto: false,
  },
  {
    // always available; no ammo. A stab from behind is lethal.
    name: 'KNIFE', kind: 'melee', interval: 0.6, mag: 0, reserve: 0, reload: 0, range: 2.1, dmg: 55, backstab: 120,
    spreadHip: 0, spreadAds: 0, spreadMove: 0, bloom: 0, bloomMax: 0, bloomDecay: 1, recoil: 0, auto: false, blockDmg: 0,
  },
  {
    // the sidearm, slot 3 (key 4): every soldier's, a quick draw when the primary runs dry. kw: its kill-feed id; sound
    // and muzzle as PRIMARIES' (audio.js _rifleShot: a lighter, sharper crack; vmMuzzle)
    name: 'P-9 Pistol', id: 'pistol', short: 'P-9', kind: 'hitscan', interval: 0.15, mag: 15, reserve: 60, reload: 1.6,
    dmgNear: 24, dmgFar: 13, nearRange: 10, farRange: 40, range: 160, headMul: 2.0,
    spreadHip: 0.018, spreadAds: 0.006, spreadMove: 0.016, bloom: 0.012, bloomMax: 0.045, bloomDecay: 0.22,
    recoil: 0.022, auto: false, blockDmg: 3, kw: 18, sound: { rate: 1.3, weight: 0.45 }, muzzle: -0.135,
  },
];
// the weapon slots: 0 the primary, 1 the launcher, 2 the knife, 3 the pistol (keys 1, 2, 3, 4; SLOT_ORDER is the order
// the wheel, the pad's Y and the touch button step through them)
export const SLOT = { PRIMARY: 0, LAUNCHER: 1, KNIFE: 2, PISTOL: 3 };
export const SLOT_ORDER = [0, 3, 1, 2];
// Primary weapons (docs/aaa-plan.md Stage 2, class loadouts): what fills slot 0, picked on the deploy screen from the
// class's LOADOUTS and carried as s.prim (weaponIn: slot 0 is PRIMARIES[s.prim], the others WEAPONS). 0 is the AR-7
// itself. sound: how its shot is made from the rifle's recordings (audio.js _rifleShot: rate below 1 a bigger gun,
// weight the chest thump's share); kw: its kill-feed id (KW_NAMES); fore: the support hand's place along the
// gun (its handguard or
// foregrip), muzzle: the muzzle's (gun space, -z ahead); adsSpeed: of the aiming pace; zoom: the field of view aimed (0.62).
export const PRIMARIES = [
  { ...WEAPONS[0], id: 'ar7', short: 'AR-7', role: 'Rifle', kw: 0, sound: { rate: 1, weight: 1 }, fore: -0.3, muzzle: -0.64, under: -0.018 },
  {
    name: 'C-5 Carbine', id: 'carbine', short: 'C-5', role: 'Carbine', kind: 'hitscan', interval: 60 / 720, mag: 30, reserve: 180, reload: 1.9,
    dmgNear: 23, dmgFar: 14, nearRange: 16, farRange: 55, range: 300, headMul: 2.0,
    spreadHip: 0.024, spreadAds: 0.0045, spreadMove: 0.028, bloom: 0.0075, bloomMax: 0.05, bloomDecay: 0.14,
    recoil: 0.011, auto: true, blockDmg: 5, kw: 13, sound: { rate: 1.08, weight: 0.9 }, fore: -0.27, muzzle: -0.5, under: -0.016, fixedGrip: true,
  },
  {
    name: 'KM-9 LMG', id: 'lmg', short: 'KM-9', role: 'Light machine gun', kind: 'hitscan', interval: 60 / 720, mag: 100, reserve: 300, reload: 4.6,
    dmgNear: 24, dmgFar: 18, nearRange: 25, farRange: 75, range: 350, headMul: 1.8,
    spreadHip: 0.045, spreadAds: 0.0055, spreadMove: 0.05, bloom: 0.006, bloomMax: 0.06, bloomDecay: 0.1,
    recoil: 0.013, auto: true, blockDmg: 8, adsSpeed: 0.8, kw: 14, sound: { rate: 0.88, weight: 1.4 }, fore: -0.36, muzzle: -0.76, under: -0.023,
  },
  {
    name: 'SR-3 DMR', id: 'dmr', short: 'SR-3', role: 'Marksman rifle', kind: 'hitscan', interval: 0.24, mag: 10, reserve: 70, reload: 2.4,
    dmgNear: 44, dmgFar: 38, nearRange: 40, farRange: 140, range: 450, headMul: 2.3,
    spreadHip: 0.05, spreadAds: 0.0012, spreadMove: 0.05, bloom: 0.02, bloomMax: 0.05, bloomDecay: 0.18,
    recoil: 0.032, auto: false, blockDmg: 10, zoom: 0.4, kw: 15, sound: { rate: 0.82, weight: 1.25 }, fore: -0.34, muzzle: -0.86, under: -0.017, fixedOptic: true,
  },
  {
    name: 'PX-9 SMG', id: 'smg', short: 'PX-9', role: 'Submachine gun', kind: 'hitscan', interval: 60 / 900, mag: 32, reserve: 192, reload: 1.7,
    dmgNear: 21, dmgFar: 10, nearRange: 10, farRange: 35, range: 200, headMul: 1.8,
    spreadHip: 0.02, spreadAds: 0.006, spreadMove: 0.018, bloom: 0.006, bloomMax: 0.045, bloomDecay: 0.16,
    recoil: 0.009, auto: true, blockDmg: 4, zoom: 0.72, kw: 16, sound: { rate: 1.22, weight: 0.7 }, fore: -0.2, muzzle: -0.335, under: -0.02, fixedGrip: true,
  },
  {
    // a semi-automatic, magazine-fed 12 gauge: pellets (8) fly in a cone of pelletSpread round the aimed (and bloomed)
    // line, each its own trace (pelletDirection in sim.js), every one's damage summed into a single hit on whoever they
    // reach; dmgNear / dmgFar and blockDmg are a pellet's, vehicles take vehMul of a rifle round per pellet
    name: 'M-12 Shotgun', id: 'shotgun', short: 'M-12', role: 'Combat shotgun', kind: 'hitscan', interval: 0.26, mag: 8, reserve: 40, reload: 2.6,
    pellets: 8, pelletSpread: 0.042, dmgNear: 15, dmgFar: 3, nearRange: 7, farRange: 30, range: 70, headMul: 1.4, vehMul: 0.2,
    spreadHip: 0.01, spreadAds: 0.004, spreadMove: 0.02, bloom: 0.004, bloomMax: 0.02, bloomDecay: 0.2,
    recoil: 0.045, auto: false, blockDmg: 3, zoom: 0.74, kw: 17, sound: { rate: 0.72, weight: 1.9 }, fore: -0.3, muzzle: -0.64, under: -0.033,
  },
];
// Attachments (docs/aaa-plan.md Stage 2): an optic, a grip and a muzzle device on the primary, picked per primary on the
// deploy screen (gl.att.<prim>) and carried in C.SPAWN's fourth byte, the self state and each soldier's snapshot entry
// as one byte (attByte: optic bits 0-1, grip 2-3, muzzle 4). Each changes the gun's numbers (primaryWith): zoom and how
// quickly the sights come up (aim: main.js's G.adsT), recoil, moving while aimed (adsSpeed), damage far off; a
// suppressor (quiet) makes the report quiet, keeps the shooter off enemies' minimaps and lets bots notice it only close
// by. A primary with its own optic (fixedOptic: the DMR's scope) or grip (fixedGrip: the carbine's and SMG's) takes none
// of that kind. Meshes: build_attachments in build_models.py (models.js drawAttachments).
export const OPTICS = [
  { id: 'holo', name: 'Holo sight', mesh: 'att_holo' },
  { id: 'reflex', name: 'Reflex', mesh: 'att_reflex', zoom: 0.72, aim: 1.25 },
  { id: 'scope3', name: '3x scope', mesh: 'att_scope3', zoom: 0.38, aim: 0.8, adsSpeed: 0.85 },
];
export const GRIPS = [
  { id: 'none', name: 'No grip' },
  { id: 'vgrip', name: 'Vertical grip', mesh: 'att_vgrip', recoil: 0.8, spreadHip: 1.08 },
  { id: 'agrip', name: 'Angled grip', mesh: 'att_agrip', recoil: 0.9, adsSpeed: 1.12, aim: 1.1 },
];
export const MUZZLES = [
  { id: 'none', name: 'No muzzle device' },
  { id: 'supp', name: 'Suppressor', mesh: 'att_supp', len: 0.175, dmgFar: 0.88, quiet: true },
];
export const attByte = (optic, grip, muzzle) => (optic & 3) | ((grip & 3) << 2) | ((muzzle & 1) << 4);
export const attParts = (a) => [a & 3, (a >> 2) & 3, (a >> 4) & 1];
// the attachments a primary may have (anything else falls back to none / the holo)
export function attachFor(prim, a) {
  const P = PRIMARIES[prim] || PRIMARIES[0];
  let [o, g, m] = attParts(a || 0);
  if (!OPTICS[o] || P.fixedOptic) o = 0;
  if (!GRIPS[g] || P.fixedGrip) g = 0;
  if (!MUZZLES[m]) m = 0;
  return attByte(o, g, m);
}
// the primary with its attachments: the numbers the sim, the server and the client all use (weaponIn), worked out once
const withAtt = new Map();
export function primaryWith(prim, a) {
  const k = (prim << 5) | (a & 31);
  let W = withAtt.get(k);
  if (W) return W;
  const P = PRIMARIES[prim] || PRIMARIES[0], [oi, gi, mi] = attParts(attachFor(prim, a)), O = OPTICS[oi], Gr = GRIPS[gi], M = MUZZLES[mi];
  W = { ...P, att: attByte(oi, gi, mi), optic: P.fixedOptic ? null : O, grip: P.fixedGrip ? null : Gr, muzzleDev: M,
    zoom: P.fixedOptic ? P.zoom : O.zoom ?? P.zoom, aim: (O.aim ?? 1) * (Gr.aim ?? 1),
    adsSpeed: (P.adsSpeed ?? 1) * (O.adsSpeed ?? 1) * (Gr.adsSpeed ?? 1),
    recoil: P.recoil * (Gr.recoil ?? 1), spreadHip: P.spreadHip * (Gr.spreadHip ?? 1),
    dmgFar: P.dmgFar * (M.dmgFar ?? 1), quiet: !!M.quiet, muzzle: P.muzzle - (M.len ?? 0),
    sound: M.quiet ? { ...P.sound, quiet: true } : P.sound };
  withAtt.set(k, W);
  return W;
}
// which primaries each class may carry (CLASS order: rifleman, medic, engineer), the first the default
export const LOADOUTS = [[0, 2, 3], [0, 1, 4], [1, 4, 5, 0]];
export const primaryFor = (cls, prim) => { const L = LOADOUTS[cls] || LOADOUTS[0]; return L.includes(prim) ? prim : L[0]; };
// the weapon in a slot: slot 0 the soldier's primary, the others the shared kit
export const weaponIn = (s, slot) => (slot === 0 ? (s.att ? primaryWith(s.prim || 0, s.att) : PRIMARIES[s.prim || 0]) : WEAPONS[slot]);   // (with its attachments: primaryWith)

// resupply: standing next to an ammo crate tops up reserve ammo and grenades
export const AMMO_CRATE = { radius: 2.4 };

export const GRENADE = {
  count: 2, cooldown: 1.0, speed: 17, fuse: 3.0, radius: 7.5, dmg: 125, blockDmg: 170, blockRadius: 3.6, vehDmg: 150, crater: [2.5, 0.45],
  restitution: 0.35, gravity: -18,
};

export const PROJ = { ROCKET: 1, GRENADE: 2, SHELL: 3, HROCKET: 4, KIT: 5, SMOKE: 6, MINE: 7, BEACON: 8, BOMB: 9 };
// a rifleman's smoke grenade (PROJ.SMOKE): thrown with Q like a grenade, it pops after `fuse` s and pours out a cloud
// for `dur` s, `radius` m round a point `rise` m over the canister - grown in `grow` s, thinning out over the last
// `fade` - that bots can't see through (Game.smokeBlocks) and clients draw (E.SMOKE). One every `cooldown` s, `max` out.
export const SMOKE = { speed: 15, gravity: -18, fuse: 1.2, dur: 18, radius: 6, rise: 1.6, grow: 3, fade: 4, cooldown: 20, max: 1 };
// an engineer's AT mine (PROJ.MINE): set down with Q a pace ahead, armed after `arm` s; an enemy ground vehicle
// within `reach` m of it (its hull) sets it off: `vehDmg` to that vehicle (a tank takes two, a jeep one), a blast of
// `dmg` over `radius` round it. Lies until then or `life` s; `max` of an engineer's down at once, one every `cooldown` s.
export const MINE = { speed: 3.5, gravity: -16, arm: 1.5, life: 300, reach: 0.35, vehDmg: 800, dmg: 90, radius: 3.5, blockDmg: 60, blockRadius: 2, crater: [1.8, 0.4], cooldown: 2, max: 3 };
// the class gadget on Q (BTN.GADGET), by CLASS: what it throws or sets down, its cooldown and how many may be out
export const GADGETS = [
  { proj: PROJ.SMOKE, name: 'SMOKE', cooldown: SMOKE.cooldown, max: SMOKE.max, life: SMOKE.fuse + SMOKE.dur, speed: SMOKE.speed, gravity: SMOKE.gravity, what: 4 },
  { proj: PROJ.KIT, name: 'KIT', cooldown: KIT.cooldown, max: KIT.max, life: KIT.life, speed: KIT.speed, gravity: KIT.gravity, what: 3 },
  { proj: PROJ.MINE, name: 'MINE', cooldown: MINE.cooldown, max: MINE.max, life: MINE.life, speed: MINE.speed, gravity: MINE.gravity, what: 5 },
];
// explosion visual classes
export const BOOM = { ROCKET: 1, GRENADE: 2, SHELL: 3, VEHICLE: 4, HROCKET: 5, BOMB: 6, BARREL: 7 };   // (BOMB: a strike round's bomber's - a bigger burst, seen and heard from the air: main.js)
// kill-feed weapon ids (0..1 infantry slots, 2 grenade, 3 world)
export const KW = { RIFLE: 0, LAUNCHER: 1, GRENADE: 2, WORLD: 3, CANNON: 4, ROADKILL: 5, MG: 6, HROCKETS: 7, WRECK: 8, KNIFE: 9, MAST: 10, FIRE: 11, BOUNDS: 12, CARBINE: 13, LMG: 14, DMR: 15, SMG: 16, SHOTGUN: 17, PISTOL: 18, MINE: 19, AUTOCANNON: 20, FLAK: 21, TOW: 22, HMG: 23, BOMB: 24, HFLAK: 25, DROP: 26, BARREL: 27 };   // (DROP: a vehicle dropped from a transport's sling - its crew, or those it landed on: shared/sling.js)
export const KW_NAMES = ['AR-7', 'RL-2', 'GRENADE', '✝', 'CANNON', 'ROADKILL', 'MG', 'ROCKETS', 'WRECK', 'KNIFE', 'MAST', 'FIRE', 'DESERTED', 'C-5', 'KM-9', 'SR-3', 'PX-9', 'M-12', 'P-9', 'AT MINE', '30MM', 'FLAK', 'TOW', 'HMG', 'BOMB', '88MM', 'DROP', 'BARREL'];
// a gunshot from any infantry primary or the pistol (KW 0, 13-18) or a vehicle's MG: for the hit feedback that treats bullets alike
export const isGunKW = (k) => k === 0 || k === 6 || (k >= 13 && k <= 18) || k === 23;   // (23: the emplaced HMG)
export const SWITCH_TIME = 0.45;

export const FLAG = { radius: 12, rate: 0.12, maxMul: 3 };

// Strike mode (docs/strike-plan.md): a player-made match's second mode. One side attacks from the air (a reserve of
// bombers), the other defends its base; the roles swap each round. Played on 600 m levels only (`size`).
//   reserve   the attackers' bombers for the round; a bomber lost costs one, and none left (and none aloft) loses
//   inAir     bombers in the air at once        sortie   s between take-offs
//   flatten   the base's integrity at or under which the attackers win (a share, 0..1)
//   secs      the round's clock: the defenders win when it runs out
//   bleed     integrity lost a 2.5 s step while the attackers hold a majority of the bunkers (the flags until
//             phase 4), never below flatten + floor: the last stretch must come from the air
//   targets   the base's targets (phase 1: the buildings nearest the defenders' HQ, within reach m)
//   bomb      one bomb's blast (Game.explode's numbers) and a stick: n bombs gap m apart along the run
export const STRIKE = {
  modes: ['conquest', 'strike'], size: 600,
  reserve: 7, inAir: 3, sortie: 20,
  flatten: 0.25, secs: 900, bleed: 0.004, floor: 0.10,
  targets: 8, reach: 160,
  bomb: { radius: 11, dmg: 160, blockDmg: 320, blockRadius: 5, crater: [4.2, 0.9], vehDmg: 300 },
  stick: { n: 6, gap: 9 },
  air: 490,   // (the bombers' zone: x and z within this of the middle - inside the wire's 512 m positions; shared/vehicles.js stepPlane)
  // an AA bunker's concrete breaks as a building's does, but only to bombs (shared/gen/base.js: each block `block` hp,
  // bombOnly - ground explosives and bullets can't hurt it); with under `ruin` of it (by volume) standing it's a ruin for
  // the round - its gun and heavy flak wrecked and never back, its radar dark, still a flag to take (game.js
  // checkBunkers); `score` to the pilot whose bomb did it
  bunkerHp: { block: 450, ruin: 0.55, score: 400 },
  bunkers: 3, bunkerSpread: 1.25, bunkerR: [70, 220], bunkerSky: 22, bunkerThin: 40, radar: 280,   // (the AA bunkers round the base, each a flag of the strike map: shared/gen/base.js; radar: the holders see bombers within it of one, hud.js)
  flakK: 1.7, flakReach: 3,   // (a flak round bursting within its radius + flakReach m of a bomber's airframe: vehDmg x flakK, less the further off - game.js flakNear)
  // an attacker spotting a base target for the bombers (B at it: game.js spotBase): within range m and in sight, marked
  // on every attacker's HUD and in the bombsights for secs, a spot every `every` s; a bot pilot weighs a marked one pick times
  spot: { range: 320, cone: 0.1, secs: 40, every: 3, pick: 1.6 },
  mend: 5, mendReach: 3.5, mendScore: 10,   // (a defending engineer rebuilds a downed block of the base every mend s within mendReach m: server/game.js mendBase)
};
// a strike round's AA bunkers come in three kinds (shared/gen/base.js lays out their colliders, main.js writeBunker dresses
// them), each in a frame of its own: u along it (0 its pillbox's end), v across, W x D m. `box`: the 8 m square pillbox
// and its square pit. `round`: a bigger round pillbox (`R` m out, `T` thick walls `H` tall under a domed roof, its middle
// at `c`) and a round pit (`pitR` out, `pitT` thick, its gun at `pit`); rows of `row` m make up its colliders (hidden:
// drawn by the client), its doors `door` m either side of the middle. `hill`: the box's layout dug into a slope, its back
// (u 0) uphill and no door there, an entry through its pit's far wall; earth heaped over its back and sides (`mound`: an
// ellipsoid's cap, its middle at u, v, `ru` x `rv` m round, `h` tall, its foot `sink` m under the floor) - laid out
// where the ground behind it stands `rise` m over its pit's within `back` m. Colliders under the mound in `cell` m columns.
export const BUNKER = {
  box: { W: 15, D: 9, terrace: 3.6, berm: { h: 1.3, r: 4.5, ph: 0.9, pr: 3.2 } },   // (terrace: the most its ground may rise and fall over its footprint - levelSite cuts it into the slope)
  round: { W: 22, D: 13, terrace: 3.8, c: [6.5, 6.5], R: 6, T: 1, H: 2.8, pit: [17.5, 6.5], pitR: 3.9, pitT: 0.6, row: 0.35, door: 0.7, flag: [13, 1.8], berm: { h: 1.3, r: 5, ph: 0.9, pr: 3.5 } },
  hill: { W: 15, D: 9, terrace: 3.6, rise: 2.0, back: 6, buried: 5.2, mound: { u: -1.5, v: 4.5, ru: 10, rv: 9.5, h: 7.5, sink: 2.6 }, cell: 1,
    // its tunnel (shared/gen/base.js digTunnel): from a door in the pillbox's back (u 0) back into the slope between walls
    // at v w[0]..w[1] (`wall` thick), flat for `flat` m, then stairs of `tread` x `rise` up to where its floor meets the
    // ground - at most `most` of them (else no tunnel) - and a landing `land` m long out onto the hillside; `head` m of
    // headroom under a `slab` thick roof. Its way kept clear `room` m back from the pillbox
    tunnel: { w: [3, 5], wall: 0.6, flat: 3, tread: 0.3, rise: 0.2, most: 40, land: 1.4, head: 2.3, slab: 0.4, room: 17 } },
  // where one stands (siteScore in shared/gen/base.js): nothing built within near m of it (else half that), the others
  // apart m; scored by how far what's built is (to far m), how far it stands over the ground ring m round it (over) and
  // how much that ground rises and falls (slope: a hillside), less the trees within trees m (tree each), how far off
  // its aim (aim a radian) and how far out on the ring (out)
  site: { near: 28, far: 70, apart: 60, ring: 45, trees: 30, built: 2.2, over: 0.14, slope: 0.04, tree: 0.04, aim: 0.5, out: 0.3 },
};
// the earth banked against a box or round bunker's walls (BUNKER[kind].berm): h m up the pillbox's walls - under its slit -
// easing away to nothing r m out, ph and pr round its gun pit, petering out round the pillbox's front (its door), none on
// the way between the pillbox and the pit. The ground is shaped to it (shared/gen/base.js shapeBank) -> its height over
// the floor at (u, v) of the bunker's frame, <= 0 off it or inside
export function bermAt(kind, u, v) {
  const S = BUNKER[kind], B = S.berm;
  if (!B) return -1;
  let dp, dq, f;
  if (kind === 'round') {
    const [cu, cv] = S.c, [pu, pv] = S.pit;
    dp = Math.hypot(u - cu, v - cv) - S.R; dq = Math.hypot(u - pu, v - pv) - S.pitR;
    if (u > cu + S.R - 1 && u < pu - S.pitR + 1 && Math.abs(v - cv) < 1.6) return -1;   // (between the pillbox and the pit)
    f = Math.min(1, Math.max(0, (u - (cu - S.R - 1)) / 4));
  } else {
    const out = (u0, v0, u1, v1) => Math.hypot(Math.max(u0 - u, 0, u - u1), Math.max(v0 - v, 0, v - v1));
    dp = out(0, 0, 8, 8); dq = out(8, 1.5, 15, 7.5);   // (the pillbox; the pit and the way to it)
    f = Math.min(1, Math.max(0, (u + 1) / 3));
  }
  if (dp <= 0 || dq <= 0) return -1;
  const ease = (d, r) => (d >= r ? 0 : 0.5 + 0.5 * Math.cos(Math.PI * d / r));   // (a rounded shoulder at the wall, a soft foot)
  return Math.max(B.h * f * ease(dp, B.r), B.ph * ease(dq, B.pr));
}
// the mound's height over a hill bunker's floor at (u, v) of its frame (BUNKER.hill.mound; <= 0 off it)
export function moundAt(u, v) {
  const M = BUNKER.hill.mound, q = ((u - M.u) / M.ru) ** 2 + ((v - M.v) / M.rv) ** 2;
  return q >= 1 ? -M.sink : M.h * Math.sqrt(1 - q) - M.sink;
}

// Environment defaults (server may override via env vars)
export const ENV = { dayMinutes: 24, startHour: 15.5 };
