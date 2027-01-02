// Gridline client entry point.
import { warmUi } from './warmui.js';
import { cloudBytes } from './cloudmap.js';
import { GrassField } from './grass.js';
import { Renderer, FIRST_STEPS, STEP_WORK, QUANT_MESHES, startShaders, shadersSettled, fxBase, timePrograms, MAT, BOX_STRIDE, SHAPE, DECAL_MAX, MESH, PROP_LOOK, FUEL_INFO, PAD_KIND, QUALITY, withRelief, titlePreset, renderSize, deviceClass, resScale, absDpr, RES_TARGET } from './renderer.js';
import { Effects, LEAF, LEAF_COLS } from './particles.js';
import { streamMeshes, loadPack } from '/fieldkit/assets/meshes.js';
import { RELOAD_KEYS, ShapeWriter, fitBucket, takePennants, writeSoldier, writeViewModel, vmMuzzle, soldierMuzzle, writeVehicle, writeHeldWeapon, holdFrame, carryOf, carryPace, holdBlade, SHOULDER, JEEP_MG, JEEP_WHEEL, BOAT_MG, BOAT_WHEEL, trainGun, trainSheet, writeTrainCar, TRAIN_LIT, tankMg, TANK_TURRET, rocketMesh, grenadeMesh, kitMesh, smokeCanMesh, mineMesh, beaconMesh, THELI_DOOR, HC, writePlane, writeCarrier, writeCarrierJet, writeDam, writePlant, writePlantLamps, writeRefinery, writeRefineryLive, writeRocket, writeRocketLamps, writeWreck, WRECK_MIDS, writeTurbine, writeTurbineHead, writeTelescope, writeFreighter, writeAirship, writeViaduct, writeTrain, writePortYard, writePortCranes, writeSkijump, writeSolarTower, writeSolarField, writeCastle, writeParaglider, writeOilrig, writeExcavator, writeChairliftStill, writeChairs, writeYacht, YT_COLS, writeWaterfall, writeBalloon, writeBatteryStill, writeBarrels, muzzleOf, writeFighter, writeWarship, warshipMuzzle, writeMedevac, writeHospitalShip, writeLandingCraft, writeMlrs, writeTruck, writeBomber, writeKiteBalloon, KB_CABLE, meshesChanged, VM_THROW_GO } from './models.js';
import { Ragdoll, ragPoints } from './ragdoll.js';
import { loadCharacters, loadFullLevel, Rig, animate, armIK, footIK, settleBody, woundedLayer, blendFromPose, writePalette, boneMat, WHEEL_GRIP, FP_GRIP, FP_GRIP_LONG, sub as sub3, norm as unit3, cross as cross3, dot as dot3, xf as xformPt } from './characters.js';
import { CharMaps, charMapFormat } from './charmaps.js';
import { Sheets } from './sheets.js';
import { faceOf, faceCfg, lookFrame, faceEvent } from './faces.js';
import { Audio } from './audio.js';
import { Voices } from './voices.js';
import { houseDetail, houseDetailWork } from './houses.js';
import { fine, wallColour, wallsOf, weedsOf } from './masonry.js';
import { woodPlan } from './wood.js';
import { bare, gableFront } from './kinds.js';
import { TILE_COLS, stoneOf } from './trim.js';
import { dressRuins } from './ruins.js';
import { CONES } from './beams.js';
import { selectLights } from './lights.js';
import { runBench, runStepBench, runReport, runLightTest, measureHere, testViews, FLOOR_CONFIGS, runWatch, LIGHT_PASSES, LIGHT_ENVS, BENCH_PASSES, SUB_TESTS  } from './bench.js';
import { startTelemetry, telemetryWanted, deviceFacts } from './telemetry.js';
import { cssSize } from './layout.js';
import { HdTextures } from './hdtex.js';
import { Input, CONTROLS } from './input.js';
import { Net } from './net.js';
import { LobbyScreen } from './lobby.js';
import { CommandUi } from './command.js';
import { SquadUi } from './squads.js';
import { MatchRules } from './match-rules.js';
import { InputQueue, absorbError, decayError } from '/fieldkit/client/predict.js';
import { EventTimeline } from '/fieldkit/client/timeline.js';
import { registerWorker, reloadForUpdate, updateFirst, installPrompt, pinned } from '/fieldkit/client/pwa.js';
import { PadMenu, VirtualCursor, SelectPicker } from '/fieldkit/input/menu.js';
import { FrameProfiler, BootLog } from '/fieldkit/devtools/profiler.js';
import { Program, earlyReady, earlyProgress, earlyBusy } from '/fieldkit/gfx/program.js';
import { QualityGovernor, deviceProfile, gpuName } from '/fieldkit/quality/index.js';
import { Hud, TEAM_CSS, gridRef, setKeyLabel, kbd, groundLooks } from './hud.js';
import { renderProfileCards, openCodeEntry } from './profile-card.js';
import { FrameGuard, retryWhenBack } from './guard.js';
import { around, frontYaw, lookOut } from '/shared/lookout.js';
import { profile as playerProfile, takeCodeFromAddress } from './profile.js';
import { FriendsUI, takeInviteFromAddress } from './friends.js';
import { LeadersUI } from './leaders.js';
import { trainSolid, standsOnCar, railCut, railPieceAt, TRAIN } from '/shared/train.js';
import { BARREL, propSeed, isFuel } from '/shared/barrels.js';
import { PIPE, RAIL, pipeProfile, liveMap, resetMap, deformCrater, doorAt, doorMid as mapDoorMid, setDoor, DOOR_W, DOOR_H, WATER_LEVEL, KIND, impactSurface, BRIDGE_HALF, TOWER, TOWER_FEET, TOWER_BREAKS, towerHalf, towerDirVec, towerLay, toppleTower, landTower, TOWER_TICKETS, lampHead, boxTop, treadsOf, treadTop } from '/shared/map.js';
import { toWorldX, toWorldZ, toLocalX, toLocalZ, turnInstance } from '/shared/frames.js';
if (self.GL_EARLY) self.GL_EARLY.ran = true;   // the module graph linked: early.js no longer takes a SyntaxError for a stale cache
// the current level's size and play bounds (levels can differ in size; set by initWorld)
let MAP_SIZE = 400, PLAY_BOUND = 188;
import { createPlayerState, copyPlayerState, stepPlayer, shotDirection, shotSeed, pelletDirection, rayPlayer, eyePos, leanShift, fenceAhead } from '/shared/sim.js';
import { readSelf, readEnv, readRosterEntry, readPlacement, quantizeInput, E, HIT, JOIN } from '/shared/protocol.js';
import { SWIM, PROTOCOL_VERSION, botSkillName, DT, TICK_RATE, WEAPONS, PRIMARIES, LOADOUTS, primaryFor, primaryWith, attachFor, attByte, attParts, OPTICS, GRIPS, MUZZLES, weaponIn, isGunKW, START_TICKETS, FLAG, PROJ, SNAPSHOT_EVERY, PLAYER, BOOM, KW, KW_NAMES, BTN, AMMO_CRATE, CLASS, CLASS_NAMES, ABILITY, KIT, SMOKE, GADGETS, AID, GRENADE, CALLOUT, CALLOUT_LABELS, SPOT, PASS, AIRDROP_SPAWN, AIRSHIP_SPAWN, SHIP_JUMP, CHUTE, RIFLE_HANDLING, SURFACE, TEAM_NAMES, SQUAD_NAMES, FACTIONS, MOVE, LEAN, SWITCH_TIME, STRIKE, BUNKER, moundAt  } from '/shared/constants.js';
import {
  VT, VW, VDEF, isHeli, copyVehicle, readVehFull, stepVehicle, stepSeat, newVehEvent, seatWorld, turretPoint, seatMuzzle, seatAim, shotSpread, TANK_MG_MIN_PITCH,
  groundTilt, rayVehicle, distToVehicle, toWorld, bombFall, heliPush, boatSolid, parkedPush, DOOR_GUN, doorFacing, WAGON_MG, wagonMgPivot,
  entryOf,
  CARGO_ID
} from '/shared/vehicles.js';
import { SLING as CARGO, liftY, containerUnder } from '/shared/sling.js';
import { writeTarget, writeRadarHead, targetSig, floorOf } from './targets.js';
import { lerp, lerpAngle, clamp, mat4, wrapAngle, dirFromAngles, smoothstep, springTo } from '/fieldkit/core/math.js';
import { levelLabel, isOwnMap } from '/shared/levels.js';
import { devFlag, hasDevFlag } from './devflags.js';
import { passPath, jumpTime, dropLine } from '/shared/flyover.js';
import { writeCanopy, canopyMeshes, CANOPY_DOWN } from './canopy.js';
import { loadWood } from './woodfield.js';
import { loadRock } from './cragfield.js';
import { cragField, cragsOf, onRock, plantsOf } from './crags.js';
import { SIZES } from '/shared/outcrops.js';
import { hashOf } from '/shared/walls.js';
import { CELL as DUG_CELL, TRENCH } from '/shared/trenches.js';
import { mudOf, DRY } from './trenchmesh.js';
import { BAGS_TO, loadMud } from './trenchfield.js';
import { writeTrench } from './trenchwork.js';
import { carrierAt, carrierCourses, carrierJet, CARRIER, CARRIER_CAT } from '/shared/carrier.js';
import { DAM } from '/shared/dam.js';
import { ROCKET } from '/shared/rocket.js';
import { TURBINES } from '/shared/turbines.js';
import { wreckPieces, wreckCovers, WRECK } from '/shared/wreck.js';
import { pointing } from '/shared/telescope.js';
import { airshipAt, shipOver, shipWait } from '/shared/airship.js';
import { trainAt, RAILWAY } from '/shared/railway.js';
import { PORT } from '/shared/port.js';
import { SOLAR } from '/shared/solar.js';
import { gliderAt } from '/shared/paragliders.js';
import { excavatorPose } from '/shared/excavator.js';
import { yachtAt } from '/shared/regatta.js';
import { balloonAt } from '/shared/balloons.js';
import { salvo, ARTY } from '/shared/artillery.js';
import { jetAt, AIRWAR, downing, fallAt, downRate } from '/shared/airwar.js';
import { lightAim, NIGHT } from '/shared/searchlights.js';
import { LIGHTHOUSE, lighthouses, beamOf } from '/shared/lighthouse.js';
import { passStart, passPlan, shipOf, chargeOf, boatOf, SEACONVOY } from '/shared/seaconvoy.js';
import { fightPlan, fightKill, jetIn, fightStart, DOGFIGHT } from '/shared/dogfight.js';
import { armourBout, tankAt, ARMOUR } from '/shared/armour.js';
import { villageSalvo, houseFire, VILLAGE } from '/shared/village.js';
import { truckAt, columnStart, columnTime, SUPPLY } from '/shared/supply.js';
import { mlrsSalvo, rocketAt, MLRS } from '/shared/mlrs.js';
import { craftAt, troopAt, waveStart, waveTime, LANDING } from '/shared/landing.js';
import { paradropField, raid as paraRaid, planeAt as raidPlaneAt, jumperAt, PARADROP } from '/shared/paradrop.js';
import { bomberField, bomberRaid, bomberAt, bombAt, BOMBERS } from '/shared/bombers.js';
import { kiteStart, kiteAt, fighterAt as kiteFighterAt, observerAt, KITE } from '/shared/kiteballoon.js';
import { avalancheStart, siteOf, along as avalancheAlong, avalancheAt, shellAt as avalancheShell, AVALANCHE } from '/shared/avalanche.js';
import { sortieAt, sortieStart, sortieTime, medevacRate, MEDEVAC } from '/shared/medevac.js';
import { shipAt, navalSalvo, WARSHIPS } from '/shared/warships.js';
import { lead as ticketLead, pressRate, burnRate, goes } from '/shared/momentum.js';
import { placeScenery, settleScenery, skyHeight, SCENERY_V } from '/shared/placement.js';
import { flaresAt } from '/shared/flares.js';
import { drawnGround } from '/shared/skirt.js';
import { decodeMap } from '/shared/mapfile.js';
import { CpuDetail, soldierPoseDue } from './detail.js';
import { gpuStepsFor, uselessSteps, estimateFrame, GpuSeen, DrawWait, SHARP_MORE, PHONE_60, Sixty } from './quality-steps.js';
import { stateOf } from '/fieldkit/gfx/state.js';
import { biome, skyWord as biomeSkyWord } from '/shared/biomes.js';
import { SampleBank } from '/fieldkit/audio/samples.js';
import { MusicTrack } from '/fieldkit/audio/music.js';
import { icon, iconSheet } from './icons.js';
import { wireUiSounds } from './uisound.js';
import { xpOf } from '/shared/ranks.js';
import { esc, $ } from './page.js';

const canvas = $('#gl');
const hud = new Hud();
const audio = new Audio();
// the interface's sounds (uisound.js, audio.ui): hover, press, back, tab, refusal and deploy on every control
const uiSound = wireUiSounds(audio);
try { audio.uiLevel = Number(localStorage.getItem('gl.uiSound') ?? 1); } catch { /* no storage */ }
// a phone's reverb tail shorter: the 2.8 s stereo convolution ran all the time, and Safari's audio thread used ~40% of
// an iPhone 12 mini's core in play (its Web Inspector recording)
if (deviceClass() !== 'desktop') audio.reverbSecs = 1.2;
// a phone's or tablet's audio thread kept from running dry: weaker devices crackled more and more in a fight and then
// fell silent (an iPad, 2026-12-19). A bigger buffer ('playback': more latency, room for a slow render quantum), fewer
// sounds at once - the engines and other loops taking places from them (Audio.loopLoad) - and background one-shots
// (rain drops, birds) capped too. ?audiolatency=interactive|balanced|playback to try another
if (deviceClass() !== 'desktop') { audio.latencyHint = 'playback'; audio.maxVoices = { placed: 22, flat: 28, amb: 10 }; }
{ const h = devFlag('audiolatency'); if (['interactive', 'balanced', 'playback'].includes(h)) audio.latencyHint = h; }
const voices = new Voices(audio, { off: devFlag('voices') === '0' });   // squad radio callouts (voices.js)
// sound files layered over the synthesised sounds (public/sounds/sounds.json): requested once the world is up
// (streamDetail), decoded when the audio context starts; until then, or with ?samples=0, the synth plays alone
const sampleBank = new SampleBank();
sampleBank.off = devFlag('samples') === '0';
audio.useSamples(sampleBank);
// the score (sounds.json's music.battle, tools/sound/music.js): downloaded at page load, played from the title on:
// the audio context is made as the page loads (a browser that allows sound without a click - Chrome for a site played often,
// an installed app - starts it then) and started by the first click, key or tap anywhere (startSound); full on the
// title, dimmer on the lobby, deploy screen, round-end card and pause menu, none in live play (musicLevel); its slider is Settings > Music (gl.music),
// ?music=0 or BF.music.off = true mutes it, and so does <meta name="gl-music" content="off"> (the level editor's and the
// model lab's pages: no score in the tools)
const music = new MusicTrack();
music.off = devFlag('music') === '0' || document.querySelector('meta[name="gl-music"]')?.content === 'off';
// the cues (docs/aaa-plan.md 1e; sounds.json's music.*, tools/sound/music.js): a sting on the round's first deploy,
// a won or lost cue on the round-end card (the score waits for it), and in live play two quiet beds - losing (our side
// under 25% of its tickets and behind) and the last tickets (either side nearly out) - which also stand in for the
// score on the deploy screen while that holds (musicLevel). Fetched once the world is up (they aren't on the title).
const cues = { start: new MusicTrack(), won: new MusicTrack(), lost: new MusicTrack(), losing: new MusicTrack(), last: new MusicTrack() };
// on a phone or tablet the looping ones let go of their decoded audio (the score's 44 MB, the beds' 25) once they've been
// silent this long: a life in the field, most of the time; dying sooner than that decodes nothing
if (deviceClass() !== 'desktop') for (const t of [music, cues.losing, cues.last]) t.release = 45;
const soundManifest = fetch('/sounds/sounds.json').then((r) => (r.ok ? r.json() : Promise.reject(new Error(r.status))));
soundManifest.then((m) => { if (!music.off) music.load(m.music?.battle, '/sounds/', m.formats).then(() => boot('music downloaded')); }, () => {});
function loadCues() {
  if (loadCues.done || music.off) return;
  loadCues.done = true;
  soundManifest.then((m) => { for (const [k, t] of Object.entries(cues)) { t.load(m.music?.[k], '/sounds/', m.formats); if (audio.ctx) t.attach(audio.ctx, audio.mix); } }, () => {});
}
// The gesture listeners stay until the context really runs (resume() settles later), and come back whenever it stops
// running (suspended, or Safari's 'interrupted'), so the next click, key or tap starts the sound again; a music file
// whose download or decode failed is tried again then too.
let watchedCtx = null;
function startSound(e) {
  audio.init(); audio.setVolume(settings.volume);
  const ctx = audio.ctx;
  if (!ctx) return;
  music.attach(ctx, audio.mix); music.retry();
  if (loadCues.done) for (const t of Object.values(cues)) t.attach(ctx, audio.mix);
  if (watchedCtx !== ctx) { watchedCtx = ctx; ctx.addEventListener('statechange', () => soundGestures()); }
  if (e?.isTrusted) audioGesture = true;
  soundGestures();
}
// An overloaded context Safari has given up on says it's running with its clock stopped, and nothing sounds again:
// the clock is watched once a second with the page in view, and a stuck one replaced with a new context (at most
// three times in two minutes; the music goes on from where it was; on iOS the new one waits for the next tap)
const audioDeaths = [];
setInterval(() => {
  if (document.hidden) { audio._clk = null; return; }   // (a hidden page's clock may rest: watched afresh once back)
  if (!audio.clockStuck(performance.now())) return;
  const now = performance.now();
  while (audioDeaths.length && now - audioDeaths[0] > 120000) audioDeaths.shift();
  if (audioDeaths.length >= 3) return;
  audioDeaths.push(now);
  telemetry?.event('audioDead', { secs: Math.round(now / 1000), rebuilds: audio.rebuilds, health: audio.health(now) });
  music.detach(); for (const t of Object.values(cues)) t.detach();
  audio.rebuild();
  startSound();
}, 1000);
let audioGesture = false;   // (a click, key or tap has asked for the sound: a later 'running' is the gesture's)
function soundGestures() {
  const on = audio.ctx?.state !== 'running';
  for (const k of SOUND_GESTURES) (on ? addEventListener : removeEventListener)(k, startSound, true);
  noteAudioStart(audioGesture);
  soundHint();
}
// how the sound started on this page load (the boot telemetry event's audio, npm run telemetry's 'sound'): the state the
// context was made in (running: the browser let it play without a click), and when and how it came to run - at once,
// by the browser on its own (a tab back in view) or by a click, key or tap. A browser decides that page load by page
// load: Safari and installed apps on iPhone never without a gesture; Chrome on the desktop after a reload or same-site
// page that had one, or for a site its media engagement score trusts (which Web Audio alone never builds up)
const audioStart = { state: null, running: null, how: null };
function noteAudioStart(gesture = false) {
  const st = audio.ctx?.state;
  if (!st) return;
  if (audioStart.state === null) { audioStart.state = st; boot(`audio ${st}`); }
  if (st === 'running' && audioStart.running === null) {
    audioStart.running = Math.round(performance.now());
    audioStart.how = audioStart.state === 'running' ? 'autoplay' : gesture ? 'gesture' : 'browser';
    if (audioStart.how !== 'autoplay') boot('audio running');
  }
}
// the title's 'click for sound' line, while the browser holds the sound back for a gesture (not with the music off)
function soundHint() {
  const el = document.getElementById('soundHint');
  if (!el) return;
  const show = !!audio.ctx && audio.ctx.state !== 'running' && audio.ctx.state !== 'closed' && !music.off && settings.music > 0;
  if (show && !el.dataset.set) { el.dataset.set = '1'; el.lastChild.textContent = matchMedia('(pointer: coarse)').matches ? ' Tap anywhere for sound' : ' Click or press any key for sound'; }
  el.hidden = !show;
}
const SOUND_GESTURES = ['pointerdown', 'keydown', 'touchend'];
for (const k of SOUND_GESTURES) addEventListener(k, startSound, true);
// back in view: a context the browser stopped while hidden is resumed where it allows it without a gesture
document.addEventListener('visibilitychange', () => { if (!document.hidden && audio.ctx && audio.ctx.state !== 'running') audio.init(); });
// the HUD's changing parts on compositor layers of their own (style.css, html.hudLayers); ?hudlayers=0 to compare
document.documentElement.classList.toggle('hudLayers', devFlag('hudlayers') !== '0');
const input = new Input(canvas, $('#touch'));
let renderer = null, fx = null, map = null;

const G = {
  kit: { readyAt: 0, out: 0, max: KIT.max }, kitThrowT: -9, toolT: 0, toolK: 0,   // (a medic's kits: E.KIT; an engineer's tools: the stance bit)
  myId: -1, team: 0, squad: -1, marks: new Map(), seed: 0, round: null,
  rebuilds: {},   // static rebuilds since telemetry last looked: { patched: n, <why a full one ran>: n }
  raid: null,   // a strike round's destruction since telemetry last looked: { blasts, blocks } (a raid's cost on a phone)
  titleHoldGaveUp: hasDevFlag('slowWarm'),   // (?slowWarm: the title's warm-up as after a hold that gave up, one program a frame)
  pred: createPlayerState(), prev: createPlayerState(), server: createPlayerState(),
  serverVeh: { w: [] }, predVeh: null, prevVeh: null, vehVisOff: [0, 0, 0], predLoad: null, prevLoad: null, loadVisOff: [0, 0, 0], slingHold: 0, slingArmed: true,
  health: 100, respawn: 0, alive: false, deployRequested: false,
  pending: new InputQueue(180), outbox: [], seq: 0, acc: 0,   // pending: inputs the server hasn't confirmed (replayed on each snapshot)
  visOff: [0, 0, 0],
  flags: [], holds: [], tickets: [START_TICKETS, START_TICKETS], startTickets: START_TICKETS, phase: 0, roundSeq: 1, stingRound: 0, lobbyWait: null, winner: -1, phaseTimer: 0, roundsToWin: 0, series: [0, 0], strike: null, matchWon: 0,
  env: { time: 15.5, windDir: 0.6, windSpeed: 4, rain: 0, cloud: 0.3, wet: 0 },
  roster: new Map(), remote: new Map(), vehicles: new Map(), events: new EventTimeline({ lead: SNAPSHOT_EVERY, max: 400 }), projs: [],   // events: world events waiting for the interpolated timeline
  visAlive: null, staticDirty: true, movedBoxes: new Set(), cargo: new Map(), lampsOn: false, lampsBroken: new Set(),   // (lamps shot out: indices into map.lamps; movedBoxes: shoved containers, for the next static patch)
  shake: 0, flash: 0, damageFx: 0, aberr: 0, lightning: 0, flickers: [],
  recoil: 0, recoilV: 0, swayX: 0, swayY: 0, bob: 0, bobAmt: 0, adsT: 0, crouchT: 0, lastStepDist: 0,
  time: 0, deathCam: 0, spawnT: 99, killer: -1, streak: 0, lastKillT: -99, multi: 0, revived: false, suppress: 0, shocks: [], heat: [], inGame: false, scoreHeld: false, frame: 0, menuOpen: false,
  frameTimes: [], netTextT: 0, indoor: false, indoorT: 0,
  passes: [null, null], passOut: [null, null], airdrop: null, airshipJump: null, dropFrac: Math.min(1, Math.max(0, Number(localStorage.getItem('gl.dropAt') ?? PASS.jumpAt) || 0)),   // (dropFrac: where along the drop zone we jump, 0 its start - 1 its end: jumpTime)   // the transport planes' passes ({ tick0 }; drawPlanes; a side's last one still climbing out as the next musters) and our side's jump (airdropState)
};
const dyn = new ShapeWriter([8000, 4000, 4000, 4000, 4000], 4096), vm = new ShapeWriter([256, 160, 160, 160, 160], 8), vmGlass = new ShapeWriter([16, 16, 16, 16, 16], 1);   // (vmGlass: the first-person optics' glass, blended after the weapon)
// objects outside the view frustum are written here instead: drawn into the shadow map only (their shadows can still
// fall into view), never in the main pass. Beyond the shadow range they are skipped altogether.
const dynShadow = new ShapeWriter([2000, 1000, 1000, 1000, 1000], 2048);   // (a mesh's most: a tank has ~180 track links, and at 512 the third near one had lost most of its tracks)
function writerFor(x, y, z, r) {
  if (!renderer || !renderer.planes || renderer.sphereVisible(x, y, z, r + 1.5)) return dyn;   // +1.5 m: the frustum is last frame's
  const e = G.camEye || [x, y, z];
  return Math.hypot(x - e[0], z - e[2]) < 90 ? dynShadow : null;
}
// Something that moves (o keeps the answer), LAND_FAR m off or more, wholly behind the hills from where the camera is:
// nothing of it over `top`, within r m of (x, z). Only the ground hides here, never a house or a tree, and only by 2 m or
// more of it (renderer.landHidesMover)
const LAND_FAR = 30;
function behindHill(o, x, top, z, r) {
  const e = G.camEye;
  return !!e && !!renderer?.map && (x - e[0]) ** 2 + (z - e[2]) ** 2 > LAND_FAR * LAND_FAR && renderer.landHidesMover(o, e, x, top, z, r);
}
// writerFor, for a thing behind a hill as for one out of view: its shadow at most
function writerForMover(o, x, y, z, r, top) {
  const w = writerFor(x, y, z, r), e = G.camEye;
  return w === dyn && behindHill(o, x, top, z, r) ? (Math.hypot(x - e[0], z - e[2]) < 90 ? dynShadow : null) : w;
}
// Instance caches: what only changes now and then (flag poles, masts at rest, the fort, the oil field's pipework and
// tanks, cable-car steelwork, doors at rest) is worked out once and then copied into the frame's writer while its key
// holds - a block copy instead of hundreds of matrix products and short-lived arrays a frame (a phone's CPU, and the
// garbage collector). The key names everything the instances depend on: a state, a distance band, the craters
// (G.craterSeq) for what lies on the ground. key null: draw it directly and drop the cache (it's moving).
// still: (with w = dyn) the group stands still while its key holds (the fort, the oil field's, radar's and cable cars'
// standing parts, flag poles, masts at rest). Its instances then go to the main pass only where the view frustum holds
// them (dynView, instance by instance, drawn in the main pass alone), and into the cached shadow map with the static
// boxes (stillW: uploaded, and the cache re-cast, only when what's in it changes) instead of into the shadow map every
// frame and again in each fade. Drawn every frame, an Intel laptop on Copper Pines (fort, oil field, radar) spent 3-5 ms
// a frame on the dynamic pass and ~2 more on its shadows.
const instCache = new Map();
const dynView = new ShapeWriter([8000, 4000, 4000, 4000, 4000], 4096), stillW = new ShapeWriter([8000, 4000, 4000, 4000, 4000], 512);
const stillFrame = { w: stillW, version: 0 };
let stillSeen = [], stillLast = [], stillCast = [];
const PRIM_R = 0.87, FROB = [0, 1, 2, 4, 5, 6, 8, 9, 10];   // the unit primitives' reach from their origin; the basis entries of an instance
function cachedDraw(id, key, w, fn, still = false) {
  if (key === null) { instCache.delete(id); fn(w); return; }
  let c = instCache.get(id);
  if (c && c.key === key && !still) {
    for (let pi = 0; pi < c.parts.length; pi++) {
      const k = c.parts[pi][0], d = c.parts[pi][1], b = w.bucket(k), n = d.length / BOX_STRIDE;
      if (b.n + n > b.cap) continue;
      fitBucket(b, b.n + n).data.set(d, b.n * BOX_STRIDE); b.n += n;
    }
    return;
  }
  if (!c || c.key !== key) {
    const before = w.buckets.map((b) => b.n);
    fn(w);
    const parts = [];
    w.buckets.forEach((b, k) => {
      const n0 = before[k] ?? 0;
      if (b.n > n0) parts.push([k, b.data.slice(n0 * BOX_STRIDE, b.n * BOX_STRIDE)]);
      if (still) b.n = n0;   // (taken back out of the frame's dynamic instances)
    });
    const spheres = still ? instSpheres(parts) : null;
    instCache.set(id, c = { key, parts, spheres, sphere: spheres ? groupSphere(spheres) : null });
    if (!still) return;
  }
  stillSeen.push(c);
  copyVisible(c);
}
// a bounding sphere per instance: its origin, and the mesh's reach from its origin through the instance's basis
// (the Frobenius norm bounds how far the basis stretches it)
function instSpheres(parts) {
  return parts.map(([k, d]) => {
    const n = d.length / BOX_STRIDE, s = new Float32Array(n * 4), R = renderer?.shapeRadius?.[k] ?? PRIM_R;
    for (let i = 0; i < n; i++) {
      const o = i * BOX_STRIDE;
      let f2 = 0;
      for (const j of FROB) f2 += d[o + j] * d[o + j];
      s[i * 4] = d[o + 12]; s[i * 4 + 1] = d[o + 13]; s[i * 4 + 2] = d[o + 14]; s[i * 4 + 3] = R * Math.sqrt(f2) + 1.5;   // +1.5 m: the frustum is last frame's
    }
    return s;
  });
}
// one sphere round all of a still group's instance spheres (castsHere)
function groupSphere(spheres) {
  let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
  for (const s of spheres) for (let i = 0; i < s.length; i += 4) {
    const r = s[i + 3];
    x0 = Math.min(x0, s[i] - r); x1 = Math.max(x1, s[i] + r); y0 = Math.min(y0, s[i + 1] - r); y1 = Math.max(y1, s[i + 1] + r); z0 = Math.min(z0, s[i + 2] - r); z1 = Math.max(z1, s[i + 2] + r);
  }
  if (!(x1 >= x0)) return null;
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, cz = (z0 + z1) / 2;
  return [cx, cy, cz, Math.sqrt((x1 - cx) ** 2 + (y1 - cy) ** 2 + (z1 - cz) ** 2)];
}
// whether a still group can cast into the shadow map: the light's view is an orthographic projection along the sun, so a
// group whose sphere lies outside the shadow camera's square, in the light's x and y, casts nothing into it (with the
// square's last frame's place: it moves in 64-texel steps, and a re-cast follows each)
function castsHere(c) {
  const SR = renderer?.shadowRect, lv = renderer?.lightView, s = c.sphere;
  if (!SR || !lv || !s) return true;
  const x = lv[0] * s[0] + lv[4] * s[1] + lv[8] * s[2] + lv[12], y = lv[1] * s[0] + lv[5] * s[1] + lv[9] * s[2] + lv[13], m = SR[2] + s[3] + 8;
  return Math.abs(x - SR[0]) < m && Math.abs(y - SR[1]) < m;
}
// a still group's instances in the view frustum into dynView, in runs (one copy per run of visible ones)
function copyVisible(c) {
  const all = !renderer || !renderer.planes;
  for (let pi = 0; pi < c.parts.length; pi++) {
    const k = c.parts[pi][0], d = c.parts[pi][1], b = dynView.bucket(k), s = c.spheres[pi], n = d.length / BOX_STRIDE;
    let run = -1;
    for (let i = 0; i <= n; i++) {
      if (i < n && (all || renderer.sphereVisible(s[i * 4], s[i * 4 + 1], s[i * 4 + 2], s[i * 4 + 3]))) { if (run < 0) run = i; continue; }
      if (run < 0) continue;
      const m = Math.min(i - run, b.cap - b.n);   // (the run up to here, as far as the bucket holds)
      if (m > 0) { copyF32(fitBucket(b, b.n + m).data, b.n * BOX_STRIDE, d, run * BOX_STRIDE, (run + m) * BOX_STRIDE); b.n += m; }
      run = -1;
    }
  }
}
// once a frame, after everything is drawn: the still groups this frame drew, as the shadow cache's instances - built
// again (and a new version for the renderer) only when they differ from last frame's
// Only the groups that can cast into the shadow map (castsHere) are in it: the power station, castle and wind farm, hundreds
// of metres off, had come and gone from the list as the player turned past them or their distance band changed, each
// time a full re-cast of the terrain, every building, prop and still group for nothing in the map
function endStill() {
  let nc = 0;
  for (const c of stillSeen) if (castsHere(c)) stillCast[nc++] = c;
  stillCast.length = nc;
  let same = stillCast.length === stillLast.length;
  for (let i = 0; same && i < stillCast.length; i++) same = stillCast[i] === stillLast[i];
  if (!same) {
    // where the set changed, the cached shadow map is drawn again: round each instance of the groups that came or went (one that
    // came with the shadow camera's move lies in the strip that came in: hardly anything of it is left to mark)
    const now = new Set(stillCast), was = new Set(stillLast);
    for (const [A, B] of [[stillCast, was], [stillLast, now]]) for (const c of A) if (!B.has(c)) for (const s of c.spheres) for (let i = 0; i < s.length; i += 4) renderer.shadowMark(s[i], s[i + 1], s[i + 2], s[i + 3] - 1.5, true);
    stillW.reset();
    for (const c of stillCast) for (const [k, d] of c.parts) {
      const b = stillW.bucket(k), n = Math.min(d.length / BOX_STRIDE, b.cap - b.n);
      if (n > 0) { fitBucket(b, b.n + n).data.set(d.subarray(0, n * BOX_STRIDE), b.n * BOX_STRIDE); b.n += n; }
    }
    stillFrame.version++;
  }
  [stillLast, stillCast] = [stillCast, stillLast];
  stillSeen.length = 0;
}
// craters so far (x, z, radius), for the keys of what lies on the ground: cratersNear counts those that reach within
// r of a point, so a crater elsewhere on the map doesn't redo it
const craterPts = [];
function noteCrater(x, z, r) { renderer?.woodCrater(x, z, r); craterPts.push(x, z, r); G.craterSeq = (G.craterSeq || 0) + 1; bloodCrater(x, z, r + 0.5); }
function cratersNear(x, z, r) {
  let n = 0;
  for (let i = 0; i < craterPts.length; i += 3) { const R = r + craterPts[i + 2]; if ((craterPts[i] - x) ** 2 + (craterPts[i + 1] - z) ** 2 < R * R) n++; }
  return n;
}
// the camera's cell, for the key of a group whose pieces each have their own draw distance: the group is cut again
// when the camera moves into another cell (the cut-offs move in steps of `step` m)
const eyeCell = (eye, step = 16) => `${Math.round(eye[0] / step)},${Math.round(eye[2] / step)}`;
// the desert structures' detail levels (fort, oil field, radar: their _l1 / _l2 meshes, build_models.py) by distance,
// sooner on the lighter presets and CPU levels as vehicles' (vehLod); the shadows always take _l2. The fort's stairs
// alone were 8208 triangles each, four of them, drawn whole at any distance.
const meshK = () => cpu.c.lodK * (renderer?.q?.lean ? 0.7 : 1);   // (lean: renderer.js RELIEF_TOUCH 9)
const structK = () => { const q = viewQuality(); return (q === 'low' ? 0.55 : q === 'medium' ? 0.8 : 1) * meshK(); };
const LOD_SUF = ['', '_l1', '_l2'];
const structLod = (x, z, eye, k) => { const d = Math.hypot(x - eye[0], z - eye[2]); return d < 45 * k ? 0 : d < 130 * k ? 1 : 2; };
const sm = (name, lod) => MESH[name + LOD_SUF[lod]] ?? MESH[name];
// During the round-end card the server names the next map's file once it's built (/api/status next): fetch it then,
// so the new round starts from a map already here, not from a download after the card.
let nextPollAt = 0;
function prefetchNextMap() {
  if (G.nextPrefetched || performance.now() < nextPollAt) return;
  nextPollAt = performance.now() + 2000;
  const m = net.match, q = m ? `?match=${m.id}${m.code ? `&code=${encodeURIComponent(m.code)}` : ''}` : '';   // (this match's next map, not the house match's)
  fetch(`/api/status${q}`, { cache: 'no-store' }).then((r) => r.json())
    .then((s) => { if (s.next && G.phase === 1 && !G.nextPrefetched && (!G.vote || !G.vote.open)) { G.nextPrefetched = true; net.prefetchMap(s.next); } })
    .catch(() => {});
}
// startup timeline (BF.boot): ms since the page started, per step - to see what the title screen waits on
const bootLog = new BootLog();
const boot = (step) => { bootLog.step(step); loadingStep(); };
// the title's loading line (#loading, shown by early.js after 2 s): what the first frame still waits on, in order
function loadingStep() {
  const el = document.querySelector('#loading span');
  if (!el || G.posterGone) return;
  const h = (s) => bootLog.has(s);
  const text = updating ? 'Updating to the new version' : !h('socket open') ? 'Connecting' : !h('world ready') ? 'Loading the map'
    : !h('shaders ready') ? 'Preparing the graphics' : 'Warming up';
  if (el.textContent !== text) el.textContent = text;
}
let updating = false;
boot('main.js running');
// the shaders compile while the socket opens and the map builds (the Renderer takes them over) - but not an older build's, whose page is
// about to be replaced (early.js `stale`): begun and left, they had held the whole browser still on Windows for 40 s
{
  // (the second counted from here: from the page's start it was over, on a slow machine, before this ran)
  const stale = self.GL_EARLY?.stale, fresh = stale && Promise.race([stale, new Promise((r) => setTimeout(r, 1000, false))]).then(async (old) => { if (!old) return; updating = true; boot('older build'); await updateFirst(); updating = false; }).catch(() => { updating = false; });
  startShaders(canvas, false, fresh || null);
  if (fresh) fresh.then(() => boot('shaders started')); else boot('shaders started');
}
// no WebGL2, or a lost context that never comes back: say so and offer a reload, never a black screen or an endless
// "Connecting…". A lost context that's restored is rebuilt in place (glLoss below).
let glRetry = false;   // (asking for it again: once a page)
function graphicsFailed(msg) {
  const waiting = glRetry ||= retryWhenBack({ store: sessionStorage, reload: () => location.reload(),
    probe: () => { const c = document.createElement('canvas').getContext('webgl2'); c?.getExtension('WEBGL_lose_context')?.loseContext(); return !!c; } });
  const el = $('#fatal'); el.querySelector('p').textContent = waiting ? `${msg.replace(/[^.]$/, '$&.')} This page tries again by itself.` : msg; el.hidden = false;
  $('#play').disabled = true;
}
$('#fatalReload').addEventListener('click', () => location.reload());
if (!canvas.getContext('webgl2')) graphicsFailed('This browser or device can’t run WebGL2, which Gridline needs. Try an up-to-date Chrome, Edge, Firefox or Safari.');
// ---- a lost WebGL context, rebuilt in place ----
// A phone short of memory, a GPU reset or a driver update takes the context away (telemetry's 'contextLost'). The page
// had shown a reload button and reloaded when it came back: the match, the map and everything downloaded gone. Now the
// frame stops drawing while it's lost (frameBody: the socket, snapshots and events go on underneath), the card says
// RESTORING GRAPHICS, and when the browser gives it back (preventDefault on the loss asks for that) the renderer is made
// again on the map in hand: the shaders handed to the driver again, the mesh packs installed again (from the HTTP or
// service worker's cache), the characters from the data kept in CHARS, the HD textures from what hdtex prepared, the
// governor's step, and the static instances rebuilt in full. What lived only on the GPU - decals, scorch, particles'
// buffers - starts clean. Not restored within GL_LOSS.wait, or lost again too often (GL_LOSS.most in GL_LOSS.window),
// the old reload card. BF.loseContext(ms) loses it and gives it back after ms to try it.
const GL_LOSS = { wait: 8000, most: 3, window: 300000 };
const glLoss = { down: false, at: 0, times: [], timer: 0, rebuilding: false };
canvas.addEventListener('webglcontextlost', (e) => {
  e.preventDefault();   // (asks the browser for a restore)
  const now = performance.now();
  glLoss.times = glLoss.times.filter((t) => now - t < GL_LOSS.window); glLoss.times.push(now);
  telemetry?.event('contextLost', { inGame: !!G.inGame, size: renderer ? `${renderer.w}x${renderer.h}` : null, n: glLoss.times.length });
  if (!renderer || glLoss.times.length > GL_LOSS.most) { graphicsFailed('The graphics were reset by the device.'); return; }   // (before the world: nothing to keep; too often: something's wrong)
  glLoss.down = true; glLoss.at = now;
  hud.setConn({ kind: 'graphics', detail: 'The device reset the graphics · picking up where you were…' });
  clearTimeout(glLoss.timer);
  glLoss.timer = setTimeout(() => { if (glLoss.down) graphicsFailed('The graphics were reset by the device and didn’t come back.'); }, GL_LOSS.wait);
});
canvas.addEventListener('webglcontextrestored', () => {
  clearTimeout(glLoss.timer);
  if (!glLoss.down || !renderer || !map) { location.reload(); return; }
  rebuildGraphics().catch((e) => { console.error(e); graphicsFailed('The graphics couldn’t be restored: ' + (e?.message || e)); });
});
async function rebuildGraphics() {
  glLoss.rebuilding = true;
  const old = renderer, t0 = performance.now();
  // the old one's soldier maps still being encoded are given up: the new one's had waited behind them, ~3 s a map, with the
  // picture gone meanwhile (26 s, a loss in a browser's first half minute), and were uploaded to textures long lost
  old.gone = true; CHARS?.maps?.stop();
  startShaders(canvas, G.inGame);   // (handed to the driver again, compiling side by side while the rest is made; in a match every one of them)
  for (const k of Object.keys(MESH)) delete MESH[k];   // (the names point at the old renderer's shape ids)
  // (a renderer given a map stands every tree up, unburnt: those felled, charred or alight are put back as they were -
  // with its fire gone and the tree still in burns, wildfire had thrown every frame from then on and the picture stood)
  const trees = [...map.trees, ...map.bushes].filter((t) => t.fallTarget || t.burn || t.fire).map((t) => [t, { fallTarget: t.fallTarget, fall: t.fallTarget, fallDir: t.fallDir, burn: t.burn, fire: t.fire }]);
  renderer = new Renderer(canvas, map, settings.quality, !G.inGame && settings.gfx === 'auto');
  for (const [t, was] of trees) Object.assign(t, was);
  renderer.titleLight = old.titleLight; renderer.setPostFx(settings.post); renderer.stageMark = pm;
  if (gov) { renderer.maxScale = targetScale(gpuPolicy()); gov.apply(gov.state); } else { renderer.maxScale = old.maxScale; renderer.absScale = old.absScale; }
  renderer.resize(true);
  instCache.clear(); meshesChanged();
  depotPads();   // (the ground splats under depots and the wreck: the terrain's own, made again)
  hdtex.attach(renderer);
  G.staticDirty = true; G.staticFull = 'context'; G.mapImageDue = true;
  // the meshes: every pack again, the scenery's for this biome after the far levels (loadShowMeshes)
  showMeshes.asked.clear(); showMeshes.far = false;
  installing = Promise.resolve();
  const packs = streamMeshes(undefined, async (meshes, pack, k) => { await installPack(meshes); if (k === 0) { showMeshes.far = true; loadShowMeshes(); loadSheets(); } }, undefined, { packed: QUANT_MESHES, onManifest: (m) => { showMeshes.manifest = m; } });
  if (CHARS) await renderer.initCharacters(CHARS);
  glLoss.down = false; glLoss.rebuilding = false;   // (drawing again: what's still streaming in draws as it arrives, as at a page load)
  hud.setConn('');
  askCrags(); askMud();
  await packs.catch((e) => console.warn('meshes after a context loss:', e?.message || e));
  telemetry?.event('contextRestored', { ms: Math.round(performance.now() - t0), lostMs: Math.round(t0 - glLoss.at) });
}
// the big downloads (the meshes' first pack ~2.4 MB, characters ~9 MB + textures) are requested now, alongside building
// the map and compiling the shaders, not after them; they're only read and parsed once the world is up (streamDetail),
// so the work doesn't hold up the welcome and the first frame. The meshes come in packs (tools/blender/model-packs.js):
// the far levels and small meshes first - the whole battlefield at the title's distances - then the held weapons, the
// middle levels and the rest at full detail, one after another; each is drawn with as it arrives
const prefetch = (f) => { const p = fetch('/models/' + f); p.catch(() => {}); return p; };
const FAR_PACK = QUANT_MESHES ? 'models-far.pk' : 'models-far.bin';   // (packed: fieldkit meshpack.js, server/packs.js)
const detailFiles = { meshes: { json: prefetch('models.json'), packs: { [FAR_PACK]: prefetch(FAR_PACK) } }, chars: { json: prefetch('characters.json'), core: prefetch('characters-core.pk') } };
let CHARS = null;
const charFrame = { list: [], rows: 0, palette: null };
// CPU detail (detail.js): C0 on a desktop, C3 on a phone or tablet; BF.cpu(level) sets it by hand (the governor of a
// later phase will move it)
const cpu = new CpuDetail(input.isTouch ? 3 : 0);
async function streamDetail() {
  // The world, controls and deployment are already live when either download starts.
  soundManifest.then((m) => {
    if (!sampleBank.off) sampleBank.load(m, '/sounds/').then(() => boot('sounds downloaded'));
  }).catch((e) => console.warn('sound files unavailable:', e?.message || e));
  // the mesh packs, each installed as it arrives (the names pointing at the best level here so far: installMeshes); the
  // characters go in once the first is (the rest stream on behind them)
  let firstPack;
  const gear = new Promise((res) => { firstPack = res; });
  streamMeshes(undefined, async (meshes, pack, k) => {
    boot(`meshes ${pack.name} downloaded`);
    await installPack(meshes);
    boot(`meshes ${pack.name} installed`);
    if (k === 0) { firstPack(); showMeshes.far = true; loadShowMeshes(); loadSheets(); }   // (the biome's scenery and the vehicles' sheets after the far levels: the battlefield first)
    if (pack.name === devFlag('meshes')) await new Promise(() => {});   // dev: ?meshes=far stops after that pack (what a slow connection shows meanwhile)
  }, detailFiles.meshes, { packed: QUANT_MESHES, onManifest: (m) => { showMeshes.manifest = m; } }).then(() => boot('meshes all installed'), (e) => console.warn('battlefield meshes unavailable:', e?.message || e)).finally(() => { firstPack(); bigMaps.meshes(); });
  try {
    const [, characters] = await Promise.all([gear, loadCharacters(undefined, detailFiles.chars, { packed: true, small: smallMaps(), lean: leanChars(), etc2: etc2Maps(), maps: texMaps(), due: smallMaps() || TOOL_PAGE ? null : bigMaps.due })
      .then((c) => { boot('characters downloaded'); return c; })]);
    await renderer.initCharacters(characters);
    boot('characters installed');
    charFrame.palette = new Float32Array(64 * characters.nb * 12);
    CHARS = characters;
    if (!leanChars()) wantFullLevel();   // (a desktop: the full level now, behind everything else)
    Promise.resolve(fullLevel).then(bigMaps.level);
    renderer.finishing.then(() => boot('soldiers\' maps full size'));
  } catch (error) { console.warn('Optional battlefield models unavailable', error); }
  // the startup timeline, once a page load (npm run telemetry prints it as 'startup', per device; warm = from the
  // service worker's cache)
  const held = await self.GL_EARLY?.held?.();   // (what held a slow start up: early.js)
  telemetry?.event('boot', { warm: !!navigator.serviceWorker?.controller, steps: Object.fromEntries(bootLog.map(([k, t]) => [k.replace(/ \(.*\)/, ''), t])), firstFrame: G.firstStages, audio: { ...audioStart }, ...(held ? { held: { ...held, wait: G.shaderWait } } : {}) });
}
// installs a pack's meshes, one pack at a time (the streamed ones and the scenery's lazy ones share the queue)
let installing = Promise.resolve();
function installPack(meshes) {
  installing = installing.then(async () => meshesMoved(await renderer.installMeshes(MESH.chute_cell === undefined ? { ...meshes, ...canopyMeshes() } : meshes)));   // (the parachute's, made here, go in with the first)
  return installing;
}
// meshes moved to better levels (installMeshes' names): what was cached with the old ones is redone. The buildings'
// static instances don't use meshes - only whether a prop has any (a container is a box until its mesh comes) - so a
// full static rebuild (the cell sort: 30-50 ms on an iPhone) runs only when a prop's first mesh arrived; otherwise only
// the prop sets, which installMeshes made again at their new meshes, are refilled. Every pack had forced a full one
// (~160 a week in telemetry, each one 4-5 of them at a page load)
function meshesMoved(moved) {
  if (!moved.length) return moved;
  instCache.clear(); meshesChanged();
  const L = renderer.boxLooks;
  if (!L || L.props !== Object.keys(renderer.propSets).length) { G.staticDirty = true; G.staticFull = 'meshes'; }
  else renderer.refreshProps();
  return moved;
}
// The scenery past the edge comes in packs of its own (tools/blender/model-packs.js SHOW_GROUPS: lazy, left out of the
// stream), fetched for the biome being played once the far levels are in - every biome's had cost every client ~2 MB
// at load, a quarter of the far levels. The model lab's page (meta gl-meshes all) takes them all.
const SHOW_PACKS = { countryside: ['all', 'land', 'countryside'], desert: ['all', 'land', 'desert'], alpineWinter: ['all', 'land', 'alpine'], alpineSummer: ['all', 'land', 'alpine'], islands: ['all', 'islands'] };
const showMeshes = { manifest: null, far: false, asked: new Set(), all: document.querySelector('meta[name="gl-meshes"]')?.content === 'all' };
function loadShowMeshes() {
  const M = showMeshes.manifest;
  if (map) for (const [name, has] of Object.entries(LAND_SHEET)) if (has(map)) askSheet(name);
  askWood();
  if (!M || !showMeshes.far || !map || !renderer) return;
  const want = showMeshes.all ? Object.values(SHOW_PACKS).flat().concat('wreck', 'wood') : (SHOW_PACKS[map.biome] || SHOW_PACKS.countryside).concat(map.cableLines?.length ? 'alpine' : [], map.radars?.length || map.oils?.length ? 'desert' : [], map.wreck ? 'wreck' : [], renderer.woodland ? 'wood' : []);   // (a cable car's in the Alps' pack, a radar station's and an oil field's in the desert's, wherever a map has one; the crashed airliner's alone)
  for (const g of want) {
    const name = 'show-' + g;
    if (showMeshes.asked.has(name) || !M.packs?.some((p) => p.name === name)) continue;
    showMeshes.asked.add(name);
    loadPack(undefined, M, name, { packed: QUANT_MESHES }).then((meshes) => meshes && installPack(meshes)).then(() => boot(`meshes ${name} installed`), (e) => { showMeshes.asked.delete(name); console.warn('scenery meshes unavailable:', e?.message || e); });
  }
}
// the soldiers' maps at 1024 (phones and tablets) or 2048; ?smallmaps=1 / =0 picks either on any device (to compare)
function smallMaps() { const q = devFlag('smallmaps'); return q === null ? deviceClass() !== 'desktop' : q !== '0'; }
// the soldiers without their full-detail level on phones and tablets: 4 MB less to download and ~19 MB less memory,
// where a phone at the low preset never draws it; fetched if one is ever wanted (wantFullLevel: soldierLod draws the
// middle level meanwhile). A desktop fetches it as soon as the rest is in. ?l0=1 has it on any device, ?l0=0 leaves it
// out on a desktop too
// the half-size maps compressed at build time (characters.js etc2: ETC2 + EAC, ~17 MB for the twelve body maps
// against ~67 as RGBA8) where they're used (phones and tablets: smallMaps) and the GPU takes them; ?etc2=0 keeps the
// WebPs, ?etc2=1 takes them on a desktop too (with ?smallmaps=1, where the GPU has ETC2: Apple's)
function etc2Maps() {
  const q = devFlag('etc2');
  return q !== '0' && smallMaps() && (q === '1' || deviceClass() !== 'desktop') && typeof DecompressionStream === 'function' && !!renderer?.gl?.getExtension('WEBGL_compressed_texture_etc');
}
// the soldiers' maps compressed by a worker and kept for the next load, where the device wants that (charmaps.js: desktops)
function charMaps() { const fmt = !etc2Maps() && renderer && charMapFormat(renderer.gl); return fmt ? new CharMaps(fmt) : null; }
let texMaps_;
function texMaps() { return texMaps_ === undefined ? (texMaps_ = charMaps()) : texMaps_; }   // (one worker, one store: the soldiers' and the vehicles')
// the vehicles' texture sheets (sheets.js), asked for once the far levels are in; again after a lost context
let sheets = null;
// those few rounds need are fetched once one of their vehicles is there (askSheet: the snapshots hold every vehicle on the
// map, wherever it stands): 2.5 of a phone's 16 MB in most rounds. The rest are on nearly every map
const OWN_SHEET = { [VT.BOAT]: 'pb', [VT.BOMBER]: 'sb', [VT.HFLAK]: 'sb', [VT.TRAIN_LOCO]: 'atr', [VT.TRAIN_CAR]: 'atr' }, sheetsAsked = new Set();
const LAND_SHEET = { wd: () => renderer?.woodland, cable: (m) => m.cableLines?.length, radar: (m) => m.radars?.length, aw: (m) => m.wreck, oil: (m) => m.oils?.length };   // (and a landmark's, on the maps that have it: loadShowMeshes)
// the outcrops' rock, on a map that has them (cragfield.js), once the first picture is up: its meshes the worker's, or worked out here.
// (not before: its programs and the trenches' had been compiled beside those the first picture waits for, which on Windows came 0.6 s later for it)
function askCrags() {
  const R = renderer, m = map, job = mapJobs.get(m.hash);
  if (!R?.crags || R.crags.asked || !G.firstFrame) return;
  R.crags.asked = true;
  const rock = Promise.resolve(job?.crags).then((v) => { if (job) job.crags = null; return v || cragsOf(m.outcrops, m.heightAt); });
  R.takeCrags(rock, loadRock(smallMaps())).then((ok) => ok && boot('outcrops in'), (e) => console.warn('the outcrops\' rock unavailable:', e?.message || e));
}
// the trenches' earth, on a map that has them (trenchfield.js), the same way
function askMud() {
  const R = renderer, m = map, job = mapJobs.get(m.hash);
  if (!R?.mud || R.mud.asked || !G.firstFrame) return;
  R.mud.asked = true;
  const earth = Promise.resolve(job?.mud).then((v) => { if (job) job.mud = null; return v || mudOf({ list: m.trenches, holes: m.shellHoles }, m.heightAt, DUG_CELL, TRENCH.deep, DRY[m.biome]); });
  R.takeMud(earth, loadMud(smallMaps())).then((ok) => ok && boot('trenches in'), (e) => console.warn('the trenches\' earth unavailable:', e?.message || e));
}
// and their woodwork
function drawTrenches(eye) {
  map.trenches?.forEach((t, k) => {
    const d = lookNear(Math.hypot(t.x - eye[0], t.z - eye[2]));
    if (d > 260 || !renderer.mud?.on) return;
    const lod = d < t.r + BAGS_TO ? 0 : 1; if (!writerFor(t.x, t.ground(0, 0), t.z, t.r + 2)) return;
    cachedDraw('trench' + k, `${map.hash}|${lod}`, dyn, (w) => writeTrench(w, t, lod, MAT, SHAPE.BOX), true);
  });
}
// the detailed woods' trees (wood.js), once the far levels are in; without its files it's a wood as any other.
// `made`: the renderer that has them (graphics made again after a lost context want them again)
const wood = { made: null };
function askWood() {
  if (!showMeshes.far || !renderer?.woodland || wood.made === renderer) return;
  const R = wood.made = renderer;
  loadWood(smallMaps()).then((D) => renderer === R && R.takeWood(D)).then((ok) => ok && boot('wood in'), (e) => console.warn('the wood\'s files unavailable:', e?.message || e));
}
function askSheet(name) {
  if (!name || sheetsAsked.has(name)) return;
  sheetsAsked.add(name);
  const S = showMeshes.manifest?.sheets?.[name];
  if (sheets && S && renderer) sheets.load(renderer, { [name]: S });   // (not loading yet: loadSheets takes it with the others)
}
function loadSheets() {
  const all = showMeshes.manifest?.sheets;
  if (!all || !renderer) return;
  const own = new Set([...Object.values(OWN_SHEET), ...Object.keys(LAND_SHEET)]), list = Object.fromEntries(Object.entries(all).filter(([k]) => TOOL_PAGE || !own.has(k) || sheetsAsked.has(k)));
  sheets ||= new Sheets({ small: smallMaps(), etc2: etc2Maps(), maps: texMaps(), due: TOOL_PAGE ? bigMapsOn.level : bigMaps.due });   // (the tools' pages: once the soldiers are in, who share the worker)
  for (const S of Object.values(all)) for (const h of Object.values(S.hash || {})) texMaps()?.hashes.add(h);   // (kept from another session's rounds: not pruned for being left out of this one)
  const p = sheets.load(renderer, list).then(() => boot('vehicle sheets in'));
  texMaps()?.waits.push(p);
}
function leanChars() { const q = devFlag('l0'); return q === null ? deviceClass() !== 'desktop' : q === '0'; }
// the soldiers' full-size maps on a desktop, the largest download left (9 MB): not before the player is in a match - the
// title's view never shows a soldier big enough to tell, and someone who only looks in never pays for them - and the
// meshes and the soldiers' full level are down (or failed): characters.js due
const EDITOR = !!self.GL_EARLY?.editor;   // (the level editor in this page, /?editor: early.js; the battle it's looked at on runs in a worker, BF.watchLocal)
const TOOL_PAGE = document.querySelector('meta[name="gl-music"]')?.content === 'off';   // (the level editor's and the model lab's: at once)
// the deploy screen, the HUD and the menus drawn once behind the poster (warmui.js): their fonts and Chrome's own drawing programs loaded as a match
// was joined had stopped it for most of a second on Windows
if (deviceClass() === 'desktop' && !TOOL_PAGE) warmUi({ stop: () => G.inGame || G.posterGone || lobby.isOpen || updating, done: (ms) => boot(`interface warmed in ${Math.round(ms)}`) });
const bigMaps = {};
const bigMapsOn = Object.fromEntries(['joined', 'meshes', 'level'].map((k) => [k, new Promise((r) => { bigMaps[k] = r; })]));
bigMaps.due = Promise.all(Object.values(bigMapsOn));
let fullLevel = null;
function wantFullLevel() {
  if (fullLevel || !CHARS?.lean) return;
  fullLevel = loadFullLevel(CHARS, async (n) => {   // (a class a frame)
    renderer?.addCharLevel(n, 0, CHARS.classes[n].lods[0]);
    await new Promise(requestAnimationFrame);
  }).then(() => {
    CHARS.lean = false; boot('characters full level');
  }).catch((e) => { console.warn('the soldiers\' full level:', e?.message || e); });
}
// what a soldier is doing with its hands, besides holding the gun (animate's act): 1 a throw (grenade, smoke, first aid
// kit: E.THROW), 3 setting something down (a mine, the squad beacon), 2 the knife's stab; u 0..1 through it
const THROW_SECS = 0.7, PLACE_SECS = 0.9, REVIVE_SECS = 1.6, actOut = { k: 0, u: 0 };
function soldierAct(p) {
  actOut.k = 0; actOut.u = 0; actOut.open = 0;
  if (p.actK) { actOut.k = p.actK; actOut.u = p.actU || 0; actOut.open = p.actK === 3 ? handOpen(actOut.u, 0.5, 0.7) : p.actK === 1 ? handOpen(actOut.u, 0.42, 0.72) : 0; return actOut; }   // dev (BF.debugSoldiers): an act frozen at a point
  if (p.throwAt !== undefined && !(p.dead > 0)) {
    const place = p.throwWhat >= 5, u = (G.time - p.throwAt) / (p.throwWhat === 7 ? REVIVE_SECS : place ? PLACE_SECS : THROW_SECS);   // (7: a medic's revive, down on a knee at the body)
    // (the event comes as the thing leaves the hand: the arm starts most of the way into its wind-up)
    if (u < 1) { actOut.k = place ? 3 : 1; actOut.u = place ? u : 0.22 + u * 0.78; actOut.open = place ? handOpen(actOut.u, 0.5, 0.7) : handOpen(actOut.u, 0.42, 0.72); return actOut; }
  }
  if (p.stabT > 0 && p.weapon === 2) { actOut.k = 2; actOut.u = 1 - p.stabT; }
  return actOut;
}
// the throwing arm (in the aim frame: +x right, +y up, -z ahead, from between the shoulders): back over the shoulder,
// over the top and through, following through low, then back to the gun; the grenade or canister in the hand until
// it's let go. Setting down: the hand down to the ground ahead and back.
// (the last number: the hand frame's pitch, as the rifle grip's frame takes it - -0.32 the grip's rake, the knuckles
// ahead and down; 2.6 pointing up and back over the shoulder; 1.2 up and ahead as it lets go; -1 straight down)
const THROW_PATH = [[0, 0.1, -0.12, -0.25, -0.32], [0.3, 0.26, 0.24, 0.16, 2.6], [0.42, 0.16, 0.3, -0.3, 1.2], [0.62, 0.02, -0.08, -0.5, -0.3], [1, 0.1, -0.12, -0.25, -0.32]];
const PLACE_PATH = [[0, 0.1, -0.12, -0.25, -0.32], [0.45, 0.14, -0.78, -0.5, -0.98], [0.6, 0.14, -0.8, -0.5, -0.98], [1, 0.1, -0.12, -0.25, -0.32]];
// how open the throwing hand is (animate's openR / openL: 0 the grip clip's fist, 1 flat): cupped round the thing
// while it's held, spread as it's let go, closing back onto the gun
const FP_THROW_HOLD = 0.5;   // (first person: how open the left hand is round the thing it lobs - a near fist had stood it on the knuckles)
function handOpen(u, release, back, hold = 0.22) {
  return u < release ? hold : u < release + 0.07 ? 0.22 + 0.78 * (u - release) / 0.07 : u < back ? 1 : u < back + 0.2 ? 1 - (u - back) / 0.2 : 0;
}
const throwM = mat4.create(), throwT = mat4.create(), throwW = [0, 0, 0], throwP = [0, 0, 0, 0];
function throwHand(w, hw, act, mx, my, mz, p, far) {
  const K = act.k === 3 ? PLACE_PATH : THROW_PATH, u = act.u;
  let i = 0; while (i < K.length - 2 && u > K[i + 1][0]) i++;
  const A = K[i], B = K[i + 1], t = clamp((u - A[0]) / (B[0] - A[0]), 0, 1), e = t * t * (3 - 2 * t);
  for (let j = 0; j < 4; j++) throwP[j] = A[j + 1] + (B[j + 1] - A[j + 1]) * e;
  // a level frame facing the soldier's way (not its aim's pitch: a throw goes over the top whatever the aim)
  mat4.compose(throwT, mx, my, mz, p.yaw, 0, 0, 1, 1, 1);
  mat4.compose(throwM, throwP[0], throwP[1], throwP[2], 0, throwP[3], 0, 1, 1, 1);
  mat4.multiply(throwM, throwT, throwM);
  const blend = u > 0.85 ? (1 - u) / 0.15 : u < 0.08 ? u / 0.08 : 1;   // (from the gun and back to it)
  if (blend < 1) for (let j = 0; j < 16; j++) throwM[j] = hw.grip[j] + (throwM[j] - hw.grip[j]) * blend;
  hw.grip = throwM;
  mat4.transformPoint(throwM, 0.03, 0.05, 0.06, throwW); hw.wristR = throwW;
  const held = act.k === 1 ? u < 0.42 : u < 0.5;
  if (held && !far && p.throwWhat < 6) {   // (6 a beacon, 7 a revive: nothing in the hand)
    mat4.compose(throwT, 0, -0.005, -0.012, 0, 0, 0, 0.7, 0.7, 0.7); mat4.multiply(throwT, throwM, throwT);   // (in the cupped palm, at life size: the meshes are drawn half again over it to read in flight)
    if (p.throwWhat === 3) kitMesh(w, throwT); else if (p.throwWhat === 4) smokeCanMesh(w, throwT); else if (p.throwWhat === 5) mineMesh(w, throwT, p.team || 0); else grenadeMesh(w, throwT);
  }
}
// the ground under a foot for footIK: the land, or the top of a box it stands on (a step, a kerb, a floor) - not one
// over the knee (a wall the foot is beside); over a drop, as if level
const fgTmp = [], FOOT_UP = [0, 1, 0], footN = [0, 1, 0];
let footOnBox = false;
function footGround(x, z, y) {
  let g = map.groundAt ? map.groundAt(x, z, y) : map.heightAt(x, z);
  footOnBox = false;
  for (const b of map.queryBoxes(x - 0.03, y - 0.7, z - 0.03, x + 0.03, y + 0.5, z + 0.03, fgTmp)) {
    if (b.fr !== undefined) continue;
    const top = !b.ramp ? b.max[1] : b.stair ? treadTop(b, x, z) : boxTop(b, x, z);
    if (top > y + 0.5) continue;
    if (top > g) { g = top; footOnBox = true; }
  }
  return g < y - 0.45 ? y : g;
}
function footNormal(x, z) { return footOnBox ? FOOT_UP : map.normalAt(x, z, footN); }
const charState = new Map(), charRigs = {}, soldierArgs = new WeakMap();
// A soldier's animation state (charState: what animate and drawSoldier keep between frames), every field in one order.
// Added as they came up, 31 states had 14 shapes and animate, the largest function a frame runs, was megamorphic
// throughout. undefined where animate tells "not yet" apart: footYaw, dir, phase, clock, lastYaw
function newCharState(posePhase) {
  return {
    posePhase, poseInterval: 0, poseTick: 0, seen: 0, dtAcc: 0, state: 0, def: null, pal: null, at: null, aim: null, wk: null, armed: false, ikK: 0, runT: 0, reloadT0: 0,
    crouchT: 0, proneT: 0, airT: 0, aimT: 0, sitT: 0, mvW: 0, mvK: 0, mvU: 0, v: 0, acc: 0, fallV: 0, inAir: false, land: 0, landT: 0, landK: 0,
    footYaw: undefined, turnStep: false, ts: null, tlocks: null, slowUp: false, revSeen: undefined, revT: undefined, lastPose: null, lastPoseAt: 0, aimStill: 0, lastYaw: undefined, twist: 0, dir: undefined, lean: 0,
    phase: undefined, clock: undefined, deathClip: null, deadT: 0,
  };
}
const aimM = mat4.create();
// what moves on its own, for TAA (renderer.taaResolve): each soldier's and vehicle's place and heading this frame and how
// it got there since the last, the nearest MOVERS.most of those that moved (one that stands still needs none: its pixels
// go back by the camera's motion alone)
const MOVERS = { most: 32, far: 160, last: new Map(), list: [], out: { n: 0, data: new Float32Array(256) } };
function noteMover(key, x, y, z, yaw, r) {
  let q = MOVERS.last.get(key);
  if (!q) MOVERS.last.set(key, q = { x, y, z, yaw, f: -9, m: [0, 0, 0, 0, 0, 0, 0, 0], d: 0, moved: false });
  if (q.f === G.frame) return;
  const M = q.m, live = q.f === G.frame - 1 && Math.abs(x - q.x) + Math.abs(z - q.z) + Math.abs(y - q.y) < 4;   // (one that jumped, or wasn't drawn last frame, has no way back)
  if (live) { M[0] = x; M[1] = y; M[2] = z; M[3] = r; M[4] = q.x - x; M[5] = q.y - y; M[6] = q.z - z; M[7] = Math.atan2(Math.sin(q.yaw - yaw), Math.cos(q.yaw - yaw)); }
  if (live && Math.abs(M[4]) + Math.abs(M[5]) + Math.abs(M[6]) + Math.abs(M[7]) > 1e-4) { const e = G.camEye; q.d = e ? Math.hypot(x - e[0], y - e[1], z - e[2]) : 0; if (q.d < MOVERS.far) MOVERS.list.push(q); }
  q.x = x; q.y = y; q.z = z; q.yaw = yaw; q.f = G.frame;
}
function moversOut() {   // (called once a frame, as it's handed to the renderer)
  const { list, out, last } = MOVERS;
  if (list.length > MOVERS.most) list.sort((a, b) => a.d - b.d);
  out.n = Math.min(list.length, MOVERS.most);
  for (let i = 0; i < out.n; i++) out.data.set(list[i].m, i * 8);
  list.length = 0;
  if (last.size > 300) for (const [k, q] of last) if (q.f < G.frame - 60) last.delete(k);
  return out;
}
const moverReach = (type) => { const h = VDEF[type]?.half; return h ? Math.hypot(h[0], h[2]) * 1.15 + 0.6 : 5; };
function drawSoldier(p, key) {
  if (renderer?.taaOn && !p.portrait && !p.shadowOnly) noteMover(key, p.x, p.y + 0.9, p.z, p.yaw || 0, 0.95);
  if (!CHARS || charFrame.rows >= 63 || window.BF?.primitiveSoldiers) {   // row 63: first-person arms
    if (p.shadowOnly) return;   // (these meshes can't be kept to the shadow map: our own stood in front of our eyes)
    // the primitive soldier (before the characters have loaded, or past 63 in a frame): its meshes' level by distance,
    // as the characters' (soldierLod's bands; it had been 13k triangles at any distance)
    const e = G.camEye || [p.x, p.y, p.z], d = Math.hypot(p.x - e[0], p.y - e[1], p.z - e[2]), k = cpu.c.lodK;
    return writeSoldier(dyn, p, p.lod ?? (d < 7 * k ? 0 : d < (viewQuality() === 'high' ? 34 : 24) * k ? 1 : 2));
  }
  const cls = p.cls ?? 0;
  const def = (p.char && CHARS.classes[p.char]) || classDef(cls, p.team);   // (p.char, dev - BF.debugSoldiers: the model lab's Original, a character of its own name)
  const rig = charRigs[def.name] || (charRigs[def.name] = new Rig(def, CHARS));
  let st = charState.get(key);
  if (!st) { st = newCharState(((charState.size + 1) * 0.37) % 1); charState.set(key, st); }
  st.seen = G.time;
  const dead = p.dead || 0;
  // Animation detail (the CPU level, detail.js): a full skeleton (clips, IK, weapon) at the full rate up close; further
  // off, or out of view (shadows only), a few times a second, staggered between soldiers, and in between the last
  // pose carried along with the soldier. (14 soldiers fully animated were most of a phone's frame; on a desktop the
  // reduced rates read as a stutter in the gaits, so C0 animates every soldier every frame.) A dying soldier always
  // animates every frame. Out of view beyond the shadows' reach, nothing at all.
  const eye0 = G.camEye || [p.x, p.y, p.z], dist = p.portrait ? 3 : Math.hypot(p.x - eye0[0], p.y - eye0[1], p.z - eye0[2]);   // (the deploy screen's soldier: as if 3 m off, in view)
  // (one's own shadow, shadowOnly: never "seen" - the camera inside his sphere had posed him at the full rate every frame on
  // any device and given him one of the full-detail slots, which his level 1 then threw away: one enemy fewer drawn whole)
  const hid = st.hid = !p.shadowOnly && !p.portrait && behindHill(st, p.x, p.y + 2.2, p.z, 1);   // (wholly behind a hill: as out of view)
  const seen = !p.shadowOnly && !hid && (p.portrait || !renderer || !renderer.planes || renderer.sphereVisible(p.x, p.y + 1, p.z, 2.5));
  if (!seen && dist > cpu.c.shadowCast) return;
  const iv = (dead > 0 && dead < 1) || (st.rag && !st.rag.asleep) || window.BF?.fixedDt > 0 ? 0 : cpu.animInterval(dist, seen, charFrame.fullRate);   // (the lab's reel, BF.fixedDt: every soldier every frame, whatever level the governor is at - it measures the skeletons as posed)
  if (iv === 0 && seen && dist < cpu.c.anim.near) charFrame.fullRate++;
  const dtF = G.frameDt || 0.016;
  st.dtAcc = (st.dtAcc || 0) + dtF;
  // its detail level now, before it's animated: a mid or far mesh built skinned to the body bones alone (the fingers'
  // grip baked in, the face on the head: build_characters.py) is animated on those 21 of 67 bones
  const lod = soldierLod(p, dist, key, seen, def.lods?.length), body = !!def.lods?.[lod]?.body;
  const state = (dead >= 0.5 ? 1 : 0) | (p.seated ? 2 : 0) | (p.wheel ? 4 : 0) | ((p.weapon || 0) << 3) | (body ? 1 << 12 : 0);   // (with the class: st.def; body: a palette for a body mesh has no fingers or face)
  const due = soldierPoseDue(st, G.time, iv);
  // a body come to rest (st.lying, set below as its pose is worked out): its last pose carried as it lies, not worked
  // out again at the CPU level's rate for as long as it's in view - until its state, whether it's within the settling's
  // reach, or the craters change
  const lying = st.lying === state && st.lyingNear === dist < 60 && st.lyingCraters === (G.craterSeq || 0);
  const fresh = (due && !lying) || !st.pal || st.state !== state || st.def !== def;
  if (!fresh) { carryPose(p, st, rig, def, dist, lod); return; }
  st.state = state; st.def = def;
  const animDt = st.dtAcc; st.dtAcc = 0;
  const recoil = p.shotAt ? Math.max(0, 1 - (G.time - p.shotAt) / 0.14) ** 2 : 0;   // a kick on every shot, gone in a few frames
  const A = animArgs;   // (one object for every soldier, every field set each time: animate keeps none of it)
  A.x = p.x; A.y = p.y; A.z = p.z; A.yaw = p.yaw; A.pitch = p.pitch || 0; A.speed = p.speed || 0; A.vx = p.vx || 0; A.vz = p.vz || 0; A.vy = p.vy || 0;
  const working = !!p.repairing && dead < 0.5 && !p.seated && !p.prone;   // an engineer at a vehicle: crouched over the work, tools out
  const ownClips = def?.clips || CHARS?.clips;   // (the actions' clips, where the characters have them: animate's place / stab / repair)
  A.crouch = p.crouch || (working && !ownClips?.repair); A.working = working; A.toolK = p.toolK || 0; A.prone = p.prone; A.ads = p.ads && !p.reload && !working; A.sprint = p.sprint || (p.speed || 0) > 6.6; A.dead = dead; A.seated = p.seated;
  A.airborne = ((p.vy || 0) > 2.6 || (p.vy || 0) < -3.2) && !p.seated; A.drive = !!p.wheel && !!p.seated; A.recoil = recoil;
  A.root = p.root || null;
  A.leanSide = p.alive !== 0 ? p.lean || 0 : 0;
  A.blade = dead < 0.5 && !p.seated && !p.bare && !p.wheel && !p.repairing && ((p.weapon || 0) === 0 || p.weapon === 1) ? holdBlade(0.26, st.carry || 0, (p.weapon || 0) === 0 ? st.aimT || 0 : 0, Math.max(st.crouchT || 0, Math.min(1, st.v || 0))) : 0; A.cheek = (p.weapon || 0) === 0 ? SHOULDER.cheek : 0;   // (a long gun in both hands: the shoulders turned 15 degrees toward it; carried across the chest, squarer)
  A.mv = p.mv || 0; A.mvU = A.mv ? (G.time - (p.mvAt ?? G.time)) / MOVE_SECS[A.mv] : 0;
  A.deathVar = p.fallVar ?? (typeof p.id === 'number' ? (p.id + Math.floor((p.deadAt || 0) * 7)) % 3 : undefined); A.face = p.face;
  A.id = p.id; A.faceId = p.faceId;   // (whose face: faces.js - its shape, habits and expressions)
  A.clip = p.clip || null; A.clipU = p.clipU || 0;   // dev (the model lab, BF.debugSoldiers): one clip at a point of it
  // knocked by a hit (flinchBody): up in 60 ms, eased out by 0.45 s
  const fT = p.flinchAt !== undefined ? G.time - p.flinchAt : 9;
  A.flinch = fT < 0.45 ? (p.flinchK ?? 0.8) * (fT < 0.06 ? fT / 0.06 : (1 - (fT - 0.06) / 0.39) ** 2) : 0;
  A.flinchX = p.flinchX || 0; A.flinchZ = p.flinchZ || 0; A.flinchSide = p.flinchSide || 0;
  // ducking a near miss (nearMiss): down in 80 ms, held a moment, eased out by 0.6 s
  const dT = p.duckAt !== undefined ? G.time - p.duckAt : 9;
  A.duck = dT < 0.6 ? (p.duckK || 0) * (dT < 0.08 ? dT / 0.08 : (1 - (dT - 0.08) / 0.52) ** 1.5) : 0; A.duckSide = p.duckSide || 0; A.duckAt = p.duckAt;
  const act = soldierAct(p);
  A.act = act.k; A.actU = act.u; A.openR = act.open; A.openL = 0;
  if (act.k === 3 && act.u < 0.85 && !ownClips?.place) A.crouch = true;   // (down on a knee to set a mine or beacon: the place clip's, where there is one)
  // afloat in deep water (as the sim's isSwimming: the ground or a box under him deeper than SWIM.depth and him at
  // the surface): swimming, the rifle stowed (p.swim, dev: forced)
  A.swim = dead < 0.5 && !p.seated && !p.root && !!map && (p.swim ?? ((map.solidAt ? map.solidAt(p.x, p.z) : map.heightAt(p.x, p.z)) < WATER_LEVEL - SWIM.depth && p.y < WATER_LEVEL - SWIM.depth + 0.15));
  // under an open canopy (p.chute: hanging in the harness, the hands on the toggles) or falling free (falling fast
  // and well off the ground: belly down, arms out) - the rifle stowed either way
  const agl = map ? p.y - map.heightAt(p.x, p.z) : 99;
  A.chute = dead < 0.5 && !p.seated && !!p.chute; A.freefall = dead < 0.5 && !p.seated && !p.chute && !A.swim && (p.vy || 0) < FREEFALL.vy && agl > FREEFALL.agl;
  // revived: up off the ground (the going-to-ground clip played back, as from lying prone) the first time he's drawn
  // alive after it
  if (p.revivedAt && st.revSeen !== p.revivedAt && dead === 0) { st.revSeen = p.revivedAt; if (p.revived || G.time - p.revivedAt < 2) { st.proneT = 1; st.slowUp = true; st.revT = 0; } }   // (p.revived, dev: the reel's)
  A.body = body && !window.BF?.fullRigs;   // (BF.fullRigs, dev: every soldier on all 67 bones, to compare)
  A.unseen = !seen && !p.portrait;   // (out of view, in the shadows alone: animate leaves the life layer out)
  animate(rig, A, st, animDt);
  // feet on the ground (footIK): standing, walking or crouched up close, faded in and out
  const ikOn = dead < 0.5 && !p.seated && !p.prone && !A.swim && !A.mv && !A.airborne && !p.root && !p.clip && dist < 28 && !!map;
  st.ikK = (st.ikK || 0) + ((ikOn ? 1 : 0) - (st.ikK || 0)) * Math.min(1, animDt * 8);
  if (st.ikK > 0.01 && map) footIK(rig, p.y, footGround, footNormal, st.ikK);
  // the fall: a physical one (ragdoll.js) for the nearest few on a desktop, handed over after the hit's opening;
  // else the clip's, settled on what's under it as it ends (settleBody: turned to the slope, its limbs onto the ground)
  if (dead > 0 && map && !p.seated) {
    const ragOn = ragdollOn() && ragMost() > 0;
    for (const r of ragAwake) if (G.time - r.seen > 1) ragAwake.delete(r);   // (one no longer drawn - out of view, its soldier gone - frees its place)
    if (!st.rag && st.deadT >= RAGDOLL.after && st.deadT < RAGDOLL.until && dist < RAGDOLL.reach && ragOn && map.heightAt(p.x, p.z) > WATER_LEVEL - SWIM.depth && ragAwake.size < ragMost()) { st.rag = new Ragdoll(rig, st.ragPrev); ragAwake.add(st.rag); const kp = p.killPush; if (kp && kp.v > 0 && window.BF?.killPush !== false) st.rag.push(kp.x, kp.z, kp.v); }
    if (st.rag) st.rag.seen = G.time;
    if (st.rag) {
      if (!st.rag.asleep) { st.rag.step(Math.min(animDt, 0.05), map, ragPoints(rig, ragPose)); if (st.rag.asleep) ragAwake.delete(st.rag); }   // (the clip's pose, followed a while)
      st.rag.apply(rig);
    } else {
      if (ragOn) st.ragPrev = ragPoints(rig, st.ragPrev);   // (where its joints were this frame: the physical fall's speed, if it takes over - not kept where none can)
      if (dead > 0.5 && dist < 60 && window.BF?.settle !== false) settleBody(rig, A.y, footGround, footNormal, smoothstep(0.45, 1, st.deathU || 0));
    }
  } else if (st.rag || st.ragPrev) { if (st.rag) ragAwake.delete(st.rag); st.rag = null; st.ragPrev = null; }
  // wounded, not dead yet (woundedLayer): inside the revive window (ABILITY.reviveWindow) the body breathes, rolls its
  // head and now and then raises a hand or a knee, after the fall and fading out at the window's end; never one shot
  // in the head (p.wounded, dev: the time since he fell)
  const wAge = p.wounded !== undefined ? p.wounded : !p.alive && p.deadAt ? G.time - p.deadAt : -1;
  if (dead > 0.5 && wAge >= 0 && wAge < ABILITY.reviveWindow && dist < WOUND_REACH && !p.seated && A.deathVar !== 7 && window.BF?.wounded !== false) {
    const wk = smoothstep(1.1, 2.2, wAge) * clamp(ABILITY.reviveWindow - wAge, 0, 1);
    if (wk > 0.01) woundedLayer(rig, wk, wAge, typeof p.id === 'number' ? p.id : (p.key || '').length);
  }
  let armHow = dead >= 0.5 ? 'dead' : p.wheel ? 'wheel' : A.swim ? 'swim' : A.chute ? 'chute' : A.freefall ? 'freefall' : p.bare ? 'bare' : 'gun';   // (armTrap's note of what the arms were doing)
  if (p.wheel && dead < 0.5) armIK(rig, p.wheel.m, p.wheel.m, p.wheel.r, p.wheel.l, WHEEL_GRIP);   // driving: both hands on the wheel, rifle stowed
  else if (A.swim) { swimHands(rig, p, st, animDt); armIK(rig, swimM, swimM, swimR, swimL, SWIM_GRIP); st.armed = false; }
  else if (A.chute) { chuteHands(p, agl); armIK(rig, chuteM, chuteM, chuteR, chuteL, WHEEL_GRIP); st.armed = false; }   // on the toggles
  else if (A.freefall) { fallHands(rig, p); armIK(rig, chuteM, chuteM, chuteR, chuteL, FALL_GRIP); st.armed = false; }   // spread out   // swimming: the rifle stowed, the hands sculling
  else if (dead < 0.5 && !p.bare) {   // (bare, dev: the clip's own arms, no weapon)
    // weapon on an aim frame between the shoulders; arms reach it by IK
    const Lm = boneMat(rig, 'upperarm_l'), Rm = boneMat(rig, 'upperarm_r'), mx = (Lm[12] + Rm[12]) / 2, my = (Lm[13] + Rm[13]) / 2, mz = (Lm[14] + Rm[14]) / 2;
    const run = (p.sprint || (p.speed || 0) > 6.6) && !p.ads ? 1 : 0;
    st.runT = (st.runT || 0) + (run - (st.runT || 0)) * Math.min(1, animDt * 8);
    // a rifle reload plays out in full (reloadPose): timed from when this soldier's reload flag came on
    let reloadP = -1;
    if (p.reload && ((p.weapon || 0) === 0 || p.weapon === 3)) { if (!st.reloadT0) st.reloadT0 = G.time; reloadP = clamp((G.time - st.reloadT0) / (p.weapon === 3 ? WEAPONS[3] : PRIMARIES[p.prim || 0] || PRIMARIES[0]).reload, 0, 1); } else st.reloadT0 = 0;
    if (p.reloadAt !== undefined) reloadP = p.reloadAt;   // dev (BF.debugSoldiers): a reload frozen at that point
    const reloadDip = reloadP >= 0 ? 0.3 : p.reload ? 0.5 : 0;
    const carried = st.carry || 0; st.carry = 0;   // (seated, at work: none; set below when he's on his feet)
    let readyK = 0;   // (at rest, not aimed or running: models.js holds a pistol at low ready by it)
    if (p.seated && p.root) {   // riding: rifle upright between the knees (on the seat's tilt)
      const R = p.root;
      mat4.compose(aimM, 0, 0, 0, 0.3, 1.05, 0.15, 1, 1, 1); mat4.multiply(aimM, R, aimM);
      aimM[12] = mx + R[0] * 0.06 - R[4] * 0.36; aimM[13] = my + R[1] * 0.06 - R[5] * 0.36; aimM[14] = mz + R[2] * 0.06 - R[6] * 0.36;
    } else if (p.seated) mat4.compose(aimM, mx + Math.cos(p.yaw) * 0.06, my - 0.36, mz - Math.sin(p.yaw) * 0.06, p.yaw + 0.3, 1.05, 0.15, 1, 1, 1);   // riding: rifle upright between the knees
    else if (working) mat4.compose(aimM, mx, my, mz, p.yaw, -0.2, 0, 1, 1, 1);   // (the wrench works low in front: toolPose)
    else {
      // (models.js holdFrame: where a weapon is held, aimed, at the low ready or carried across the chest)
      const H = holdArg, L = window.BF?.life === false ? null : st.life, off = off0(act);
      H.mx = mx; H.my = my; H.mz = mz; H.yaw = p.yaw; H.pitch = p.pitch || 0; H.recoil = recoil; H.aimT = st.aimT || 0; H.runT = st.runT; H.crouchT = st.crouchT || 0; H.off = off; H.dip = reloadDip; H.life = L;
      H.low = L && ((p.weapon || 0) === 0 || p.weapon === 1) && !p.reload ? L.low * (1 - st.runT) * (1 - off) : 0;
      H.carry = st.carry = (p.weapon || 0) === 0 && !A.airborne && L ? carryOf(p.reload ? 0 : L.low * (1 - off), st.crouchT || 0, carried, animDt, st.os?.c === 'brake') : 0;
      readyK = (1 - H.aimT) * (1 - st.runT);
      holdFrame(aimM, H);
    }
    const ww = p.portrait ? dyn : p.shadowOnly || st.hid ? dynShadow : writerFor(p.x, p.y + 1, p.z, 1.2), hwW = ww || dynShadow, hargs = heldArgs(p, reloadP, !ww || ww === dynShadow || dist > 30, dist > 9, working, readyK, st);
    // what it writes, kept: the frames between this soldier's updates move it along (carryPose). Not where there are none: alive,
    // at the CPU levels that pose every soldier in view every frame (a desktop's)
    const keep = dead > 0 || iv > 0 || cpu.c.anim.near !== Infinity, mark = keep ? instMark(hwW) : null;
    const hw = writeHeldWeapon(hwW, aimM, hargs);
    if (keep) instKeep(st, hwW, mark, hargs); else if (st.wk) st.wk.w = null;
    if ((act.k === 1 || act.k === 3) && !p.seated && !working) throwHand(ww || dynShadow, hw, act, mx, my, mz, p, dist > 30);
    armIK(rig, hw.grip, hw.fore, hw.wristR, hw.wristL, hw.frames);
    if ((p.weapon || 0) === 0 && ww === dyn && dist < SLING.reach && !working && window.BF?.sling !== false) writeSling(rig, hw.gun, p, st, animDt);   // (the rifle's sling: near, in view)
    (st.aim ||= new Float32Array(16)).set(aimM); st.armed = true;
  } else st.armed = false;
  if (window.BF?.charCheck) {   // dev: flag skeletons with a bone far from the soldier (stretched skin)
    let far = 0;
    for (const W of rig.world) far = Math.max(far, Math.hypot(W[12] - p.x, W[13] - p.y, W[14] - p.z));
    if (far > 2.6) (window.BF.charWarn ||= []).push({ key, far: +far.toFixed(2), speed: p.speed, crouch: p.crouch, prone: p.prone, dead, seated: p.seated, vy: p.vy });
  }
  // a body in the revive window keeps its pose as last drawn (st.lastPose); revived, he's eased from it into getting
  // up over REVIVE_BLEND s (else the pose jumped from where he lay to the prone one in a frame: a forearm at 4260 deg/s)
  if (dead > 0.5 && wAge >= 0 && wAge < ABILITY.reviveWindow + 1 && dist < WOUND_REACH) {
    const lp = st.lastPose && st.lastPose.length === rig.nb * 16 ? st.lastPose : (st.lastPose = new Float32Array(rig.nb * 16));
    for (let i = 0; i < rig.nb; i++) lp.set(rig.world[i], i * 16);
    st.lastPoseAt = G.time;
  } else if (st.revT !== undefined && st.revT < REVIVE_BLEND && st.lastPose && dead === 0) {
    st.revT += animDt; const u = clamp(st.revT / REVIVE_BLEND, 0, 1);
    blendFromPose(rig, st.lastPose, 1 - u * u * (3 - 2 * u));
  }
  // come to rest: the fall's clip played out and settled (settleBody's blend complete), no ragdoll awake, past the revive
  // window (the wounded's movements) - nothing more changes its pose (dev poses and the reel's fixed steps excepted)
  st.lying = dead >= 1 && (st.deathU || 0) >= 1 && !(st.rag && !st.rag.asleep) && !(wAge >= 0 && wAge < ABILITY.reviveWindow) && !p.clip && !p.portrait && !(window.BF?.fixedDt > 0) ? state : -1;
  st.lyingNear = dist < 60; st.lyingCraters = G.craterSeq || 0;
  if (seen && window.BF?.armTrap !== false && dist < ARM_TRAP.reach && !p.portrait && !p.clip && key !== 'self') armTrap(p, st, rig, A, key, dist, lod, armHow, agl);   // (only what can be seen: not one's own shadow, nor a soldier out of view)
  { const len = CHARS.nb * 12, pal = st.pal && st.pal.length === len ? st.pal : (st.pal = new Float32Array(len));   // kept for the frames in between
    writePalette(rig, pal, 0); charFrame.palette.set(pal, charFrame.rows * len);
    const at = (st.at ||= [0, 0, 0]); at[0] = p.x; at[1] = p.y; at[2] = p.z; }
  pushSoldierRow(p, def, lod, st.hid);
}
// a frame between full updates: the last skinning palette and weapon frame, moved by how far the soldier has gone
// The arms trap (soldiers drawn with their arms gone or spinning, seen in play 2026-12-21 and 25: the weapon's spring in
// characters.js lifeLayer, blown up at a phone's or tablet's few poses a second; kept for whatever comes next): after each full pose of a soldier near the camera, the arms are checked, and what's wrong is kept with
// what the soldier was doing - BF.armLog (the latest 40), a console warning (each soldier's fault at most once every 5 s) and a
// telemetry event ('armTrap', at most ARM_TRAP.send a page load; npm run telemetry lists them). Faults: 'broken' - an
// arm bone not a number or torn from the shoulder (the hand over `reach` m from the upper arm's root: the arm stretched
// out of sight); 'deadPose' - alive but posed as dead (the weapon and the arms on it are left out then); 'spin' - the
// firing hand turned over (its axis reversed against the chest's) `spins` times within `window` s on consecutive
// poses (up to `gap` s apart: 2.5 a second out of view at C5 - at 0.12 the poses it was caused by weren't looked at). BF.armTrap = false turns it off.
const ARM_TRAP = { reach: 60, arm: 0.95, spins: 4, window: 2, gap: 0.45, send: 10 }, armLog = [];
let armSent = 0;
const notFinite = (M) => { if (!M) return false; for (let k = 0; k < 16; k++) if (!Number.isFinite(M[k])) return true; return false; };
function armTrap(p, st, rig, A, key, dist, lod, how, agl) {
  const I = rig.index, W = rig.world, ua = W[I.upperarm_l], ub = W[I.upperarm_r], ha = W[I.hand_l], hb = W[I.hand_r], sp = W[I.spine_03];
  if (!ua || !ub || !ha || !hb || !sp) return;
  let why = null, info = null;
  if (notFinite(ua) || notFinite(ub) || notFinite(ha) || notFinite(hb) || notFinite(W[I.lowerarm_l]) || notFinite(W[I.lowerarm_r])) { why = 'broken'; info = 'not a number'; }   // (no array of them made each pose)
  if (!why) {
    const dl = Math.hypot(ha[12] - ua[12], ha[13] - ua[13], ha[14] - ua[14]), dr = Math.hypot(hb[12] - ub[12], hb[13] - ub[13], hb[14] - ub[14]);
    if (Math.max(dl, dr) > ARM_TRAP.arm) { why = 'broken'; info = `hand ${Math.max(dl, dr).toFixed(2)} m from the shoulder (${dl > dr ? 'left' : 'right'})`; }
  }
  if (!why && p.alive !== 0 && p.alive !== false && (p.dead || 0) >= 0.5 && !p.seated) { why = 'deadPose'; info = `dead ${(+p.dead).toFixed(2)} while alive`; }
  if (!why && how === 'gun') {   // the firing hand's axis in the chest's frame, against the last full pose's
    const v = st.trapV || (st.trapV = [0, 0, 0, -1]), x = hb[0] * sp[0] + hb[1] * sp[1] + hb[2] * sp[2], y = hb[0] * sp[4] + hb[1] * sp[5] + hb[2] * sp[6], z = hb[0] * sp[8] + hb[1] * sp[9] + hb[2] * sp[10];
    if (v[3] >= 0 && G.time - v[3] < ARM_TRAP.gap && x * v[0] + y * v[1] + z * v[2] < 0) {
      const f = st.trapFlips || (st.trapFlips = []); f.push(G.time); while (f.length && G.time - f[0] > ARM_TRAP.window) f.shift();
      if (f.length >= ARM_TRAP.spins) { why = 'spin'; info = `${f.length} turnovers in ${ARM_TRAP.window} s`; f.length = 0; }
    }
    v[0] = x; v[1] = y; v[2] = z; v[3] = G.time;
  } else if (st.trapV) st.trapV[3] = -1;
  if (!why) return;
  if (st.trapWhy === why && G.time - st.trapAt < 5) return;   // (a soldier stuck in one fault: kept once every 5 s)
  st.trapWhy = why; st.trapAt = G.time;
  const name = G.roster?.get?.(p.id)?.name;
  const e = { why, info, t: +G.time.toFixed(2), id: p.id, name, key, cls: rig.def.name, lod, dist: +dist.toFixed(1), how,
    weapon: p.weapon || 0, prim: p.prim || 0, seat: p.seated ? p.seat ?? -1 : null, veh: p.veh ?? -1, alive: p.alive, dead: +(p.dead || 0).toFixed(2),
    crouch: !!p.crouch, prone: !!p.prone, ads: !!p.ads, sprint: !!A.sprint, reload: !!p.reload, mv: p.mv || 0, act: A.act, actU: +(A.actU || 0).toFixed(2), working: !!A.working,
    airborne: !!A.airborne, chute: p.chute || 0, speed: +(p.speed || 0).toFixed(1), vy: +(p.vy || 0).toFixed(1), agl: +agl.toFixed(1), pitch: +(p.pitch || 0).toFixed(2), lean: +(p.lean || 0).toFixed(2),
    pos: [Math.round(p.x), Math.round(p.y), Math.round(p.z)], cpu: cpu.level, map: map?.name };
  armLog.push(e); if (armLog.length > 40) armLog.shift();
  console.warn('armTrap:', why, info, e);
  if (armSent < ARM_TRAP.send) { armSent++; telemetry?.event('armTrap', e); }
}
function carryPose(p, st, rig, def, dist, lod) {
  const dx = p.x - st.at[0], dy = p.y - st.at[1], dz = p.z - st.at[2], len = st.pal.length, o = charFrame.rows * CHARS.nb * 12, out = charFrame.palette;
  out.set(st.pal, o);
  for (let k = o; k < o + len; k += 12) { out[k + 3] += dx; out[k + 7] += dy; out[k + 11] += dz; }
  if (st.armed && p.weapon !== undefined) {
    const ww = p.portrait ? dyn : p.shadowOnly || st.hid ? dynShadow : writerFor(p.x, p.y + 1, p.z, 1.2), hwW = ww || dynShadow, far = !ww || ww === dynShadow || dist > 30, mid = dist > 9;
    // the weapon as the last full update wrote it, moved along (its instances copied, the soldier's travel added): it
    // had been put together again every frame - a dozen meshes, joints and mesh names a soldier - just to move it
    if (!instReplay(st, hwW, p, far, mid, dx, dy, dz)) {
      const m = carryAim; m.set(st.aim); m[12] += dx; m[13] += dy; m[14] += dz;
      writeHeldWeapon(hwW, m, heldArgs(p, -1, far, mid, undefined, 0, st));   // (no reload pose between full updates, as before)
    }
  }
  pushSoldierRow(p, def, lod, st.hid);
}
// a soldier's held weapon kept between its full updates (instKeep after writeHeldWeapon, instReplay in carryPose): its
// instances by mesh, and what they were written for (the writer, the weapon, its attachments, the detail)
const MARK = { n: new Int32Array(64), len: 0 };
function instMark(w) {
  if (MARK.n.length < w.buckets.length) MARK.n = new Int32Array(w.buckets.length * 2);
  for (let k = 0; k < w.buckets.length; k++) MARK.n[k] = w.buckets[k].n;
  MARK.len = w.buckets.length;
  return MARK;
}
// src[s0, s1) into dst at d: a few instances' floats, a soldier at a time - set(subarray()) made a view object for each
function copyF32(dst, d, src, s0, s1) { for (let i = s0; i < s1; i++, d++) dst[d] = src[i]; }
function instKeep(st, w, mark, h) {
  const K = st.wk || (st.wk = { data: new Float32Array(64 * BOX_STRIDE), parts: [], np: 0, w: null });
  let used = 0; K.np = 0;
  for (let k = 0; k < w.buckets.length; k++) {
    const b = w.buckets[k], n0 = k < mark.len ? mark.n[k] : 0, m = b.n - n0;
    if (m <= 0) continue;
    if (K.data.length < (used + m) * BOX_STRIDE) { const d = new Float32Array((used + m) * BOX_STRIDE * 2); d.set(K.data.subarray(0, used * BOX_STRIDE)); K.data = d; }
    copyF32(K.data, used * BOX_STRIDE, b.data, n0 * BOX_STRIDE, b.n * BOX_STRIDE);
    const P = K.parts[K.np] || (K.parts[K.np] = [0, 0, 0]); P[0] = k; P[1] = used; P[2] = m; K.np++;
    used += m;
  }
  K.w = w; K.weapon = h.weapon; K.prim = h.prim; K.att = h.att; K.far = h.far; K.mid = h.mid; K.tool = h.tool;
  K.plain = h.reloadP < 0 && !(h.stabT > 0) && h.tool < 0;   // (a reload, a stab or a tool at work moves the gun: drawn again then)
}
function instReplay(st, w, p, far, mid, dx, dy, dz) {
  const K = st.wk;
  if (!K || !K.plain || K.w !== w || K.far !== far || K.mid !== mid || K.weapon !== p.weapon || K.prim !== (p.prim || 0) || K.att !== (p.att || 0) || p.stabT > 0 || p.reload) return false;
  for (let j = 0; j < K.np; j++) {
    const P = K.parts[j], k = P[0], at = P[1], m = P[2], b = w.bucket(k);
    if (b.n + m > b.cap) continue;
    const d = fitBucket(b, b.n + m).data, src = K.data;
    let o = b.n * BOX_STRIDE;
    for (let i = at; i < at + m; i++, o += BOX_STRIDE) {
      const s0 = i * BOX_STRIDE;
      for (let q = 0; q < BOX_STRIDE; q++) d[o + q] = src[s0 + q];
      d[o + 12] += dx; d[o + 13] += dy; d[o + 14] += dz;
    }
    b.n += m;
  }
  return true;
}
const carryAim = new Float32Array(16), rowPool = [], classDefs = [], animArgs = {}, heldArg = {};
// a class's character for a side: the Kessar Republic's (team 1) is its own build, <class>_k (build_characters.py
// KESSAR), where the file has it; else the class as the Vael Federation wears it
function classDef(cls, team) {
  const k = cls + (team === 1 ? 8 : 0);
  if (classDefs[k]) return classDefs[k];
  const name = (CLASS_NAMES[cls] || 'RIFLEMAN').toLowerCase();
  return (classDefs[k] = (team === 1 && CHARS.classes[name + '_k']) || CHARS.classes[name] || CHARS.classes.rifleman || Object.values(CHARS.classes)[0]);
}
// writeHeldWeapon's few inputs, in one object reused (it keeps none of it)
const holdArg = {};   // (holdFrame's arguments: one object for every soldier)
const off0 = (act) => (act.k === 1 || act.k === 3 ? Math.sin(Math.PI * Math.min(1, act.u / 0.9)) : 0);   // (a throw or setting down has the gun already: no low ready under it)
function heldArgs(p, reloadP, far, mid, working = !!p.repairing && !p.seated && !p.prone, ready = 0, st = null) { const h = heldArg; h.ready = ready; h.carry = st?.carry || 0; h.pace = st ? carryPace(st.v || 0) : 0; h.aimT = st?.aimT || 0; h.crouchT = st?.crouchT || 0; h.proneT = st?.proneT || 0; h.seated = !!p.seated; h.weapon = p.weapon; h.prim = p.prim || 0; h.att = p.att || 0; h.stabT = p.stabT; h.reload = p.reload; h.reloadP = reloadP; h.far = far; h.mid = mid; h.tool = working ? (p.toolK ?? 0) : -1; return h; }
// a soldier's mesh detail this frame: full only for the few right in front of the camera (the low preset never uses
// it); worked out before it's animated (drawSoldier: a mid or far mesh may need only the body bones)
// The deploy screen's soldier (docs/polish-plan.md 4a): the one you're about to play - your side's make of the class,
// its chosen primary and attachments - standing at ease in the gap between the map sheet and the panel, studio-lit
// (renderer.drawPortrait). Drawn by drawSoldier like any other (the life layer, the low ready) out past the map, ~2 km
// off, then taken out of the frame: his rows are drawn only by the portrait pass, his weapon's instances moved from
// the frame's writer to the portrait's (pw). Turns slowly about a three-quarter view. Only where there's room: a
// landscape window with ~150 px between the sheet and the panel (16:9 and wider), none on a phone. Off unless switched
// on (Settings > Graphics, gl.deploySoldier): whether it helps the screen is undecided
const pw = new ShapeWriter([256, 160, 160, 160, 160], 8), PT = { args: [{}, {}, {}], line: null };
function portraitRoom() {
  if (!settings.deploySoldier || !G.inGame || hud.el.deploy.hidden || G.phase === 1 || !CHARS || !hud.sheetRight || innerHeight > innerWidth || deviceClass() === 'phone') return null;
  const panel = cssSize(hud.el.deployPanel || (hud.el.deployPanel = $('#deploy .panel')));
  const left = innerWidth - 16 - panel.w, gap = left - hud.sheetRight - 24;
  if (gap < 150 || !panel.w) return null;
  const w = Math.min(gap, 300), h = Math.min(innerHeight * 0.86, w * 2.6);
  return { x: hud.sheetRight + 12 + (gap - w) / 2, y: (innerHeight - h) / 2, w, h };
}
// The round's end (docs/polish-plan.md 4a): the winning side's top three by score (a draw: the field's) standing in a
// line to the left of the card - the MVP in front, second and third behind either side - each in his side's make of
// his class with its first primary (the player's own: as chosen), their names, scores and medals under them
// (hud.lineup). Where the card leaves ~320 px beside it; off unless switched on (Settings > Graphics, gl.lineup): the
// soldiers aren't yet a look to show off
const LINE_AT = [[0, 0.55, Math.PI - 0.15], [-0.95, -0.35, Math.PI + 0.3], [0.95, -0.35, Math.PI - 0.45]];   // x, z, facing
function lineupRoom() {
  if (!settings.lineup || !G.inGame || G.phase !== 1 || G.winner == null || G.winner < 0 || !CHARS || innerHeight > innerWidth || deviceClass() === 'phone') return null;
  const card = cssSize(hud.el.round), left = (innerWidth - card.w) / 2 - 24;
  if (!card.w || left - 24 < 320) return null;
  const ps = [...G.roster.values()].filter((p) => G.winner === 2 || p.team === G.winner).sort((a, b) => b.score - a.score).slice(0, 3);
  if (!ps.length) return null;
  const w = Math.min(left - 24, 620), h = Math.min(innerHeight * 0.8, w * 1.05);
  return { rect: { x: 24 + (left - 24 - w) / 2, y: (innerHeight - h) / 2, w, h }, ps };
}
function portraitSoldier() {
  renderer.portraitReq = null; hud.portraitRect = null; pw.reset();
  const one = portraitRoom(), line = one ? null : lineupRoom();
  hud.lineup(line ? line.ps : null, renderer.portraitTags);
  if (!one && !line) return;
  const half = (map.half || 200) + (map.skirt?.width || 150), X = 0, Z = -(half + 2000), sway = Math.sin(G.time * 0.25);
  // (30 m over the land out there, as the model lab's studio: the feet are planted on whatever ground is in reach, and
  // the alpine maps' land there stands ~110 m up)
  const Y = PT.y?.map === map ? PT.y.v : (PT.y = { map, v: Math.ceil(Math.max(...[-3, 0, 3].flatMap((dx) => [-3, 0, 3].map((dz) => map.heightAt(X + dx, Z + dz))))) + 30 }).v;
  const who = one ? [{ id: G.myId, team: G.team, cls: settings.cls ?? 0 }] : line.ps;
  const before = dyn.buckets.map((b) => b.n), rows = charFrame.list.length, tags = [];
  who.forEach((q, i) => {
    const a = PT.args[i], cls = q.cls ?? 0, prim = q.id === G.myId ? settings.prim?.[cls] ?? 0 : LOADOUTS[cls]?.[0] ?? 0;
    const [ox, oz, face] = one ? [0, 0, Math.PI - 0.5 + sway * 0.35] : LINE_AT[i];
    Object.assign(a, { id: q.id, portrait: true, lod: 0, x: X + ox, y: Y, z: Z + oz, yaw: face + (one ? 0 : sway * 0.06), pitch: 0,
      team: q.team, cls, alive: 1, dead: 0, weapon: 0, prim, att: q.id === G.myId ? settings.att?.[prim] ?? 0 : 0, crouch: 0, prone: 0, ads: 0, sprint: 0, reload: 0,
      speed: 0, vx: 0, vz: 0, vy: 0, walk: 0, seated: false, far: false, faceId: q.id, markN: 0, mud: 0 });
    drawSoldier(a, 'portrait' + i);
    tags.push([a.x, Y - 0.02, a.z]);
  });
  if (charFrame.list.length === rows) return;
  dyn.buckets.forEach((b, k) => {   // (their weapons' instances: the portrait's, not the frame's)
    const n0 = before[k] ?? 0;
    if (b.n <= n0) return;
    const t = pw.bucket(k), n = Math.min(b.n - n0, t.cap);
    fitBucket(t, n).data.set(b.data.subarray(n0 * BOX_STRIDE, (n0 + n) * BOX_STRIDE)); t.n = n; b.n = n0;
  });
  const rect = one || line.rect;
  renderer.portraitReq = { rect, shapes: pw, tags: line ? tags : null,
    frame: one ? { at: [X, Y + 0.98, Z], halfH: 1.1, halfW: 0.45 } : { at: [X, Y + 0.92, Z + 0.1], halfH: 1.08, halfW: 1.4 } };
  hud.portraitRect = one ? rect : null;
}
// The full model goes by size on screen (docs/polish-plan.md 2e): each soldier drawn in view records how near it
// looks this frame - its distance over the view's zoom (a scope's narrow field brings a far one near) - and at the
// next frame's start the nearest-looking few within the full model's reach get it (fullFrame), as the trees' near
// budget is spent on the largest; it had gone to whichever were drawn first. One frame late, as a tree's is
const fullPick = { keys: [], near: [], set: new Set() };
function fullFrame() {
  const F = fullPick, n = F.keys.length, roomy = viewQuality() === 'high' && deviceClass() === 'desktop', max = viewQuality() === 'low' ? 0 : roomy ? 4 : 2;
  F.set.clear();
  if (max && n) {
    const order = [...Array(n).keys()].sort((i, j) => F.near[i] - F.near[j]);
    for (let i = 0; i < n && F.set.size < max; i++) F.set.add(F.keys[order[i]]);
  }
  F.keys.length = 0; F.near.length = 0;
}
// how near a soldier at d looks: d over the zoom (the player's own field of view against the one drawn now)
function lookNear(d) {
  const c = renderer?.cam, base = (settings.fov * Math.PI) / 180;
  return c && c.fov && c.fov < base ? d * Math.tan(c.fov / 2) / Math.tan(base / 2) : d;
}
const TINY_PX = 14;   // (and the height under which a soldier is drawn with his lightest level, ~500 triangles, where his class has one)
const SOLDIER_H = 1.8, MID_PX = [35, 50];   // (soldierLod: the height on screen, px, down to which the middle level is drawn - high, other presets)
function soldierLod(p, d, key, seen, levels = 3) {
  const k = cpu.c.lodK, vq = viewQuality();
  // (on a desktop at high the full model reaches a little further and to four soldiers at once: a room's worth of a
  // close fight had shown two of them whole and the rest a level down)
  const roomy = vq === 'high' && deviceClass() === 'desktop', dz = lookNear(d);
  const reach = (roomy ? 9 : 7) * k;
  if (seen && !p.portrait && dz < reach && key != null) { fullPick.keys.push(key); fullPick.near.push(dz); }
  // the middle level within the old bands (34 m on high, 24 m below) and only while the soldier stands at least MID_PX
  // tall on screen (at the render height and field of view: a 1080p view at the default 78 degrees is the bands
  // exactly; at an Intel laptop's 1056x567 they'd drawn soldiers 22 px tall with the middle level's 13.5-15k triangles,
  // at a phone's 678x313 17 px tall). Never further than the bands: a taller render doesn't draw more
  const c = renderer?.cam, px = c?.fov && renderer.h ? (SOLDIER_H * renderer.h) / (2 * Math.tan(c.fov / 2) * Math.max(d, 0.1)) : 0;
  const mid = dz < (vq === 'high' ? 34 : 24) * k && (!px || px * k >= MID_PX[vq === 'high' ? 0 : 1]);
  let lod = dz < reach && fullPick.set.has(key) ? 0 : mid ? 1 : px && px < TINY_PX && levels > 3 ? 3 : 2;
  if (window.BF?.forceLod != null) lod = window.BF.forceLod;
  if (p.lod != null) lod = p.lod;   // dev (BF.debugSoldiers): this soldier's level, whatever the distance
  if (lod === 0 && CHARS?.lean) { wantFullLevel(); lod = 1; }   // (a phone without the full level: the middle one until it's in)
  if (lod === 0) charFrame.full++;
  return lod;
}
function pushSoldierRow(p, def, lod, hid = false) {
  const e = rowPool[charFrame.list.length] || (rowPool[charFrame.list.length] = {});   // (the renderer reads the list this frame)
  e.cls = def.name; e.lod = lod; e.row = charFrame.rows; e.team = p.team || 0; e.x = p.x; e.y = p.y; e.z = p.z; e.face = faceOf(p.faceId ?? p.id ?? 0);   // (faces.js: this soldier's skin and paint)
  e.mud = p.mud || 0; e.marks = p.markN ? p.marks : null; e.portrait = !!p.portrait; e.shadowOnly = !!p.shadowOnly || hid;   // (the world on him: mud from lying in the wet, where he was hit)
  charFrame.list.push(e);
  charFrame.rows++;
}
// vehicle mesh detail by distance (0 full, 1 mid, 2 far); the low preset steps down sooner
// the title screen draws lighter than the setting (titlePreset: low, medium on a desktop), soldiers and vehicles too
const viewQuality = () => (G.inGame || settings.gfx !== 'auto' ? renderer?.stepPreset || settings.quality : titlePreset(settings.quality));   // (a preset picked by hand shows on the title too)
// A vehicle's detail level, by its distance and its size on screen, as a soldier's middle level is (soldierLod): the
// bands (20 m and 56 m on high, sooner on medium and low) are a 1080-line view's at the default 78 degrees, and a
// smaller render or a wider view takes a vehicle's level as though it stood that much further off, never nearer
// (an Intel laptop at 806x433 had drawn the HQ yard's tanks, jeeps and helicopters 8-33 m off at full detail and the
// middle level: ~120k of the moving-objects pass's ~150k triangles); aimed through a scope it counts as near
// (lookNear). BF.vehPx = false: by distance alone, as before
const VEH_REF_H = 1080, VEH_REF_T = Math.tan((78 * Math.PI) / 360);
const vehClose = (d) => lookNear(d) < 9 && viewQuality() === 'high';   // right beside it: a sheet vehicle's track links in full (models.js writeSheetTank)
const vehLod = (d) => {
  const q = viewQuality(), k = (q === 'low' ? 0.55 : q === 'medium' ? 0.8 : 1) * meshK(), c = renderer?.cam;
  const px = window.BF?.vehPx !== false && c?.fov && renderer.h ? d * (VEH_REF_H / renderer.h) * (Math.tan(c.fov / 2) / VEH_REF_T) : 0;
  const dd = window.BF?.vehPx === false ? d : Math.max(lookNear(d), px);
  return dd < 20 * k ? 0 : dd < 56 * k ? 1 : 2;
};
const VM_PARTS = new Float32Array(64 * 16), VM_MUZZLE = [0, 0, 0];
let vmPartCount = 0;
const flagUniform = new Float32Array(24);   // up to 6 flags (map.js places 4-6); see uFlags in shaders.js
const benders = new Float32Array(16);
let extraStatic = [];

// ---------------- settings ----------------
// Settings > Post effects: each control's id, its key in settings.post (renderer.postFx for the renderer's own; lens,
// distort, aberr and mini are applied to the frame's post values in main.js) and its gl.post.* storage key. Selects
// keep their value, checkboxes on unless switched off. Film grain keeps its own key (gl.grain).
const POST_FX = [
  ['fxAa', 'aa', 'select'], ['fxGrade', 'grade', 'select'], ['fxSharpen', 'sharpen'], ['fxAo', 'ao'], ['fxBeams', 'beams'], ['fxReflect', 'reflect'], ['fxBloom', 'bloom'], ['fxDirt', 'dirt'], ['fxRays', 'rays'],
  ['fxFlare', 'flare'], ['fxVignette', 'vignette'], ['fxMotion', 'motion'], ['fxDof', 'dof'], ['fxLens', 'lens'], ['fxDistort', 'distort'], ['fxAberr', 'aberr'], ['fxMini', 'mini'],
];
// no TAA to pick where the renderer has none (renderer.js noTaa: Windows); one picked before is Auto there
function withoutTaa() {
  for (const o of [...$('#fxAa').options]) if (/^taa/.test(o.value)) o.remove();
  if (/^taa/.test(settings.post.aa)) { settings.post.aa = 'both'; $('#fxAa').value = 'both'; }
}
const POST_CHOICES = { aa: ['both', 'fxaa', 'msaa', 'taa', 'taaUp', 'off'], grade: ['gritty', 'vivid', 'neutral'] };   // (the first is the default)
function postFxStored() {
  const o = {};
  for (const [, k, kind] of POST_FX) {
    const v = localStorage.getItem('gl.post.' + k);
    o[k] = kind === 'select' ? (POST_CHOICES[k].includes(v) ? v : POST_CHOICES[k][0]) : v !== '0';
  }
  return o;
}
// Scenery tiers (docs/showpieces-review.md): 0 the solid ones, always drawn (they're met in play); 1 what's seen from
// the fight most - the landmarks on the horizon and the war past the edge as three pieces (the artillery duel, the air
// war, the burning village); 2 the rest that's often in sight; 3 what's rarely seen from where anyone fights, and the
// war's pieces that repeat the others (kite balloons, paradrops, supply columns, medevac, the destroyed convoy).
// Settings > Graphics > Scenery: full 3, standard 2 (a desktop's Auto), reduced 1 (a phone's or tablet's Auto: the
// fight comes first there), off 0 (landmarks only)
const SCENERY_TIER = { carrier: 0, dam: 0, plant: 0, refinery: 0, rocket: 0, wreck: 0,
  airship: 1, turbines: 1, castle: 1, plumes: 1, artillery: 1, airwar: 1, village: 1,
  telescope: 2, railway: 2, solar: 2, freighter: 2, oilrig: 2, excavator: 2, warships: 2, landing: 2, mlrs: 2, bombers: 2, clash: 2, dogfight: 2, avalanche: 2, nightwar: 2, flares: 2,
  port: 3, skijump: 3, chairlift: 3, waterfall: 3, gliders: 3, balloons: 3, regatta: 3, seaconvoy: 3, convoy: 3, medevac: 3, paradrop: 3, supply: 3, kites: 3 };
const SCENERY_LEVEL = { off: 0, reduced: 1, standard: 2, full: 3 };
function sceneryChoice() { return settings.scenery === 'auto' || !(settings.scenery in SCENERY_LEVEL) ? (deviceClass() === 'desktop' ? 'standard' : 'reduced') : settings.scenery; }
const settings = {
  name: localStorage.getItem('bf.name') || `Recruit${Math.floor(Math.random() * 900 + 100)}`,
  // Graphics, frame rate and resolution are Auto unless the player pinned one (gl.auto.*, written only when that
  // control is changed; the old bf.quality / gl.fps / bf.resMode were written on every join, so they say nothing
  // and are not read). quality is then the renderer's base preset: the one pinned, or for Auto the device's (its
  // sandbag style; the governor's steps carry their own preset)
  gfx: ['auto', 'low', 'medium', 'high'].includes(localStorage.getItem('gl.auto.gfx')) ? localStorage.getItem('gl.auto.gfx') : 'auto',
  quality: 'high',
  fov: Number(localStorage.getItem('bf.fov') || 78),
  volume: Number(localStorage.getItem('bf.vol') ?? 0.8),
  music: Number(localStorage.getItem('gl.music') ?? 0.6),   // the score's level, times Volume
  grain: localStorage.getItem('gl.grain') !== '0',
  deploySoldier: localStorage.getItem('gl.deploySoldier') === '1', simpleGround: { 0: 'off', 1: 'on' }[localStorage.getItem('gl.simpleGround')] || 'auto',
  lineup: localStorage.getItem('gl.lineup') === '1',   // the round end's line-up of the winners' top three (portraitSoldier: off unless switched on)   // the soldier beside the deploy panel (portraitSoldier: off unless switched on)   // film grain in the final image (on unless switched off)
  post: postFxStored(),   // the post effects on (Settings > Post effects, POST_FX)
  // Auto (the governor: the fastest even divisor of the refresh it holds, at most 60), or pinned at 30, 40 (offered
  // where the display runs at 120 or 240 Hz, whatever the device: every third refresh, halfway to 60 in frame time;
  // on 60 Hz it alternates one and two refreshes - fps40Offer) or 60
  fpsCap: ((v) => (v === '30' || v === '40' || v === '60' ? Number(v) : 'auto'))(localStorage.getItem('gl.auto.fps')),
  // a share of the display's own size (100% native), or 1080p; gl.auto.resNative (gl.auto.res, from before, was a share
  // of the device class's pixel budget: read through nativeMode until the player picks again)
  resMode: localStorage.getItem('gl.auto.resNative') || nativeMode(localStorage.getItem('gl.auto.res')),
  // what Auto leans to: balanced, smooth (frame rate first), sharp (resolution first), battery (30 fps, lighter)
  prefer: ['balanced', 'smooth', 'sharp', 'battery'].includes(localStorage.getItem('gl.auto.prefer')) ? localStorage.getItem('gl.auto.prefer') : 'balanced',
  // the scenery past the edge (showOff, SCENERY_TIER): auto (standard on a desktop, reduced on a phone or tablet), full,
  // standard, reduced or off (the landmarks alone)
  scenery: ['auto', 'full', 'standard', 'reduced', 'off'].includes(localStorage.getItem('gl.scenery')) ? localStorage.getItem('gl.scenery') : 'auto',
};
settings.quality = settings.gfx === 'auto' ? (input.isTouch ? 'low' : 'high') : settings.gfx;
$('#name').value = settings.name;
$('#quality').value = settings.gfx;
$('#prefer').value = settings.prefer;
$('#sens').value = input.sens;
$('#fov').value = settings.fov;
$('#vol').value = settings.volume;
$('#music').value = settings.music;
$('#uiSound').value = audio.uiLevel;
// the context in the first lull: running where the browser allows sound before a click, else waiting for one (a click makes it at once).
// The first one has the browser start its sound service, and the page stands still till that's up - 120 ms on a Mac, in the middle
// of getting the first picture under way
{ const go = () => { if (!audio.ctx) startSound(); }; if (self.requestIdleCallback) requestIdleCallback(go, { timeout: 2500 }); else setTimeout(go, 400); }
$('#invert').checked = input.invertY;
$('#toggleAim').checked = input.toggleAim;
$('#toggleRun').checked = input.toggleRun;
$('#grain').checked = settings.grain; $('#deploySoldier').checked = settings.deploySoldier; $('#simpleGround').value = settings.simpleGround; groundChoice(); $('#lineupOpt').checked = settings.lineup;
$('#scenery').value = settings.scenery;
// what the scenery choice draws, said under it (Auto names the level it picked)
function sceneryNote() {
  const c = sceneryChoice(), tiers = Object.values(SCENERY_TIER), n = tiers.filter((t) => t > 0 && t <= SCENERY_LEVEL[c]).length, all = tiers.filter((t) => t > 0).length;
  $('#sceneryNote').textContent = `${settings.scenery === 'auto' ? `Auto: ${c} · ` : ''}${n} of ${all} pieces of scenery and the war past the edge${c === 'reduced' ? ' (the fight comes first)' : ''}; the landmarks you can walk into always show`;
}
sceneryNote();
for (const [id, k, kind] of POST_FX) $('#' + id)[kind === 'select' ? 'value' : 'checked'] = settings.post[k];
// 40 fps is offered only where the display paces it evenly, a 120 or 240 Hz one (the pacer's refresh, once frames
// have come: checked each time the settings open), or where it's already the setting
const fps40Opt = $('#fpsCap option[value="40"]');
function fps40Offer() {
  let hz = 0;
  try { hz = gov ? 1000 / gov.pacer.vsync : 0; } catch { /* (the governor is made further down: not yet) */ }
  const want = [120, 240].some((r) => Math.abs(hz - r) < 3) || settings.fpsCap === 40;
  if (want && !fps40Opt.isConnected) $('#fpsCap option[value="60"]').before(fps40Opt);
  else if (!want && fps40Opt.isConnected) fps40Opt.remove();
  $('#fpsCap').value = String(settings.fpsCap);
}
fps40Offer();
$('#resMode').value = settings.resMode;
// The resolution setting as an absolute render scale (renderer.absScale: the device class's pixel budget at up to 2
// device pixels per CSS pixel, a phone 3 - absDpr). The setting is a share of the display's own size at that density
// (100% native, on each side), or a named resolution ('1080p': that many lines' worth of pixels, in the display's
// shape; a phone's ceiling); the governor's steps stay in units of the budget, so a share is turned into one here
function nativeBase() {   // the budget's share of the display (renderSize at scale 1), 1 where the display is smaller
  const d = absDpr(), [tw, th] = RES_TARGET[deviceClass()];
  return Math.min(1, Math.sqrt((tw * th) / (Math.round(innerWidth * d) * Math.round(innerHeight * d))));
}
// Settings > Graphics > Simple ground, as the renderers take it (once as the page starts, before there is one); under a preset picked by hand Auto
// leaves the ground as chosen
function groundChoice() {
  const g = settings.simpleGround === 'auto' && settings.gfx !== 'auto' ? 'off' : settings.simpleGround;
  if (Renderer.simpleGround !== g) { Renderer.simpleGround = g; if (renderer?.q) renderer.applyQuality(); }
}
function modeScale(mode) {
  if (/p$/.test(mode)) { const d = absDpr(); return resScale(mode, Math.round(innerWidth * d), Math.round(innerHeight * d)); }
  return (Number(mode) || 1) / nativeBase();
}
// an old gl.auto.res (a share of the budget) as the nearest of the choices now (shares of the display)
function nativeMode(old) {
  if (!old || old === 'auto' || /p$/.test(old)) return old || 'auto';
  const f = (Number(old) || 1) * nativeBase(), opts = [...document.querySelectorAll('#resMode option')].map((o) => o.value).filter((v) => /^[\d.]+$/.test(v));
  return opts.reduce((a, b) => (Math.abs(b - f) < Math.abs(a - f) ? b : a), opts[0] || '1');
}
// the render-resolution choices name the size they render at on this display (100% = its native resolution)
function resLabels() {
  const d = absDpr(), cw = Math.round(innerWidth * d), ch = Math.round(innerHeight * d), at = (s) => renderSize(cw, ch, s).join('×');
  const top = Math.max(...gpuStepsFor(deviceClass()).steps.map((st) => st[0]));
  for (const o of $('#resMode').options) {
    const s = modeScale(o.value);
    o.textContent = o.value === 'auto' ? `Auto · up to ${at(top)} (${Math.round(Math.min(1, top * nativeBase()) * 100)}%)` : /p$/.test(o.value) ? `${o.value} · ${at(s)}` : `${Math.round(o.value * 100)}% · ${at(s)}`;
  }
  $('#resMode').title = `100% is this display’s own resolution (${at(1 / nativeBase())})`;
}
resLabels();
addEventListener('resize', resLabels);

// the settings panel lives in the menu, and moves into the pause overlay while in game
const settingsEl = $('#settings');
settingsEl.addEventListener('toggle', () => { if (settingsEl.open) fps40Offer(); });
function placeSettings(inPause) {
  fps40Offer();
  const host = inPause ? $('#pauseSettings') : $('#menu .panel');
  if (settingsEl.parentElement !== host) {
    if (inPause) { settingsEl._titleOpen = settingsEl._target ?? settingsEl.open; host.appendChild(settingsEl); }   // (the title's fold remembered: the pause menu opens it)
    else { host.insertBefore(settingsEl, $('#install')); settingsEl.open = !!settingsEl._titleOpen; }   // back on the title as it was there
  }
  if (inPause) { settingsEl._anim?.cancel(); settingsEl._target = undefined; settingsEl.open = true; }
}
// The title's settings unfold and fold quickly instead of jumping (the summary's click, the pad's Y): the panel's
// height eased in and out from what it is now to the open or folded height, ~220 ms (the UI's --t in style.css). With reduced motion asked for (Windows
// reports it whenever "Animation effects" is off) it still slides, shorter and without the ease: a list growing in
// place moves nothing across the screen. A toggle during one turns it round from where it is.
const SETTINGS_MS = 220, reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
const FINE_POINTER = matchMedia('(pointer: fine)');   // (a mouse or trackpad: the open M map softens the world behind it there)
function toggleSettings(open = !(settingsEl._target ?? settingsEl.open)) {
  const d = settingsEl;
  if (!d.animate) { d.open = open; return; }
  const from = d.getBoundingClientRect().height;   // (mid-fold, too)
  d._anim?.cancel();
  d._target = open;
  if (open) d.open = true;
  const cs = getComputedStyle(d), edge = ['paddingTop', 'paddingBottom', 'borderTopWidth', 'borderBottomWidth'].reduce((a, k) => a + parseFloat(cs[k]), 0);
  const to = open ? d.getBoundingClientRect().height : d.querySelector('summary').getBoundingClientRect().height + edge;
  d.style.overflow = 'hidden';
  const calm = reduceMotion.matches;
  const anim = d._anim = d.animate([{ height: `${from}px` }, { height: `${to}px` }], { duration: calm ? 120 : SETTINGS_MS, easing: calm ? 'linear' : 'cubic-bezier(.45, 0, .55, 1)' });
  const end = () => { if (d._anim !== anim) return; d._anim = null; d._target = undefined; d.style.overflow = ''; if (!open) d.open = false; };
  anim.onfinish = end; anim.oncancel = () => { if (d._anim === anim) { d._anim = null; d.style.overflow = ''; } };
}
settingsEl.querySelector('summary').addEventListener('click', (e) => { e.preventDefault(); toggleSettings(); });
// What each control saves when the player changes it. Nothing is saved unless changed, so a saved value is a choice
// (and a new default reaches everyone who never made one).
const SAVE = {
  quality: () => localStorage.setItem('gl.auto.gfx', settings.gfx), fpsCap: () => localStorage.setItem('gl.auto.fps', String(settings.fpsCap)),
  resMode: () => localStorage.setItem('gl.auto.resNative', settings.resMode), prefer: () => localStorage.setItem('gl.auto.prefer', settings.prefer), fov: () => localStorage.setItem('bf.fov', settings.fov),
  vol: () => localStorage.setItem('bf.vol', settings.volume), music: () => localStorage.setItem('gl.music', settings.music), uiSound: () => localStorage.setItem('gl.uiSound', String(audio.uiLevel)), sens: () => localStorage.setItem('bf.sens', input.sens),
  invert: () => localStorage.setItem('bf.invert', input.invertY ? '1' : '0'), toggleAim: () => localStorage.setItem('gl.toggleAim', input.toggleAim ? '1' : '0'),
  toggleRun: () => localStorage.setItem('gl.runToggle', input.toggleRun ? '1' : '0'), grain: () => localStorage.setItem('gl.grain', settings.grain ? '1' : '0'),
  scenery: () => localStorage.setItem('gl.scenery', settings.scenery), deploySoldier: () => localStorage.setItem('gl.deploySoldier', settings.deploySoldier ? '1' : '0'), simpleGround: () => (settings.simpleGround === 'auto' ? localStorage.removeItem('gl.simpleGround') : localStorage.setItem('gl.simpleGround', settings.simpleGround === 'on' ? '1' : '0')), lineupOpt: () => localStorage.setItem('gl.lineup', settings.lineup ? '1' : '0'),
};
for (const [id, k, kind] of POST_FX) SAVE[id] = () => localStorage.setItem('gl.post.' + k, kind === 'select' ? settings.post[k] : settings.post[k] ? '1' : '0');
// changed: the control the player just changed (null: read them all, save nothing)
function applySettings(changed = null) {
  settings.gfx = $('#quality').value; settings.fov = Number($('#fov').value); settings.volume = Number($('#vol').value); settings.music = Number($('#music').value); audio.uiLevel = Number($('#uiSound').value); settings.grain = $('#grain').checked; settings.deploySoldier = $('#deploySoldier').checked; settings.lineup = $('#lineupOpt').checked; settings.scenery = $('#scenery').value; sceneryNote(); soundHint();
  for (const [id, k, kind] of POST_FX) settings.post[k] = kind === 'select' ? $('#' + id).value : $('#' + id).checked;
  settings.simpleGround = $('#simpleGround').value;
  renderer?.setPostFx(settings.post);
  groundChoice();
  settings.quality = settings.gfx === 'auto' ? (input.isTouch ? 'low' : 'high') : settings.gfx;
  settings.fpsCap = $('#fpsCap').value === 'auto' ? 'auto' : Number($('#fpsCap').value); settings.resMode = $('#resMode').value; settings.prefer = $('#prefer').value;
  resLabels();
  $('#preferRow').hidden = settings.gfx !== 'auto' && settings.fpsCap !== 'auto' && settings.resMode !== 'auto';   // (nothing left to prefer)
  input.sens = Number($('#sens').value); input.invertY = $('#invert').checked;
  if (input.toggleAim !== $('#toggleAim').checked) { input.toggleAim = $('#toggleAim').checked; input.adsLatch = false; }
  if (input.toggleRun !== $('#toggleRun').checked) { input.toggleRun = $('#toggleRun').checked; input.runLatch = false; }
  SAVE[changed]?.(); note('setting: ' + changed);
  audio.setVolume(settings.volume);
  if (renderer) renderer.titleLight = settings.gfx === 'auto';   // (the title's light view is Auto's; a preset picked by hand shows there as chosen)
  if (renderer && renderer.qualityName !== settings.quality) { renderer.setQuality(settings.quality, !G.inGame); G.staticDirty = true; }   // (a patch: the static instances read only the sandbag style from the preset, and patchStatic rebuilds in full itself when that flips - 'looks changed'; medium to high had forced a full one for nothing)
  if (gov && ['quality', 'fpsCap', 'resMode', 'prefer'].includes(changed)) { const P = gpuPolicy(); renderer.maxScale = targetScale(P); gov.setPolicy(P); }   // (and its step over whatever setQuality reset)
  else if (gov && changed) gov.apply(gov.state);
}
for (const id of Object.keys(SAVE)) $('#' + id).addEventListener('change', () => applySettings(id));
// HD textures (hdtex.js): downloaded in the background, switched on when complete. Auto takes the 1K set on a desktop
// at the high preset while the governor's step draws the terrain in full (from the lite terrain down the photos are
// one tap a pixel for a picture already cut back, on a GPU with nothing to spare), where the GPU has a compressed
// format for it (uncompressed they're four times the memory) and the browser isn't saving data. Not on the tools'
// pages: the lab and the reel compare frames
const HD_AUTO = !TOOL_PAGE;
const hdtex = new HdTextures();
hdtex.autoOk = () => HD_AUTO && deviceClass() === 'desktop' && settings.quality === 'high' && !!gov && !G.benching && !G.benchHook
  && (renderer.stepPreset || settings.quality) === 'high' && (renderer.relief || 0) < 5 && !renderer.stepTerrainLite
  && renderer.hdFormat() !== null && renderer.hdFormat() !== 'rgba8' && !navigator.connection?.saveData;
function hdUi() {
  const sel = $('#hdTex'), m = hdtex.manifest;
  if (m) for (const o of sel.options) if (m.bytes[o.value]) o.textContent = `On · ${o.value.toUpperCase()}${o.value === '1k' ? ' (lighter)' : ''} · ${Math.round(m.bytes[o.value] / 1048576)} MB`;
  sel.value = hdtex.choice;
  $('#hdNote').textContent = hdtex.note();
  $('#hdRemove').hidden = hdtex.state.phase === 'downloading' || !(hdtex.cachedBytes['2k'] || hdtex.cachedBytes['1k']);
}
hdtex.onChange = hdUi;
hdtex.busy = () => !!G.inGame && !!G.alive;   // (in live play: one file at a time)
$('#hdTex').addEventListener('change', (e) => hdtex.choose(e.target.value));
$('#hdRemove').addEventListener('click', () => hdtex.remove());
hdtex.resume();
hdUi();

const envPhys = () => ({ wet: G.env.wet });
// what is drawn: the server's environment, or BF.env({ time, rain, cloud, wet }) over it (dev: compare night and storm
// with a clear day on the same views; physics keeps the server's wetness)
// What the HUD is handed each frame: the game state with a few extras over it. A copy of G ({ ...G, ... }: well over
// a hundred fields) was made 3-5 times a frame; a view per call has G as its prototype, so reads fall through to the
// live state and only the extras are set (the HUD keeps none of it). One view per call: their extras differ.
const hudViews = {}, hudGrenades = [], hudVehicles = [];
function hudView(name, extras) { return Object.assign(hudViews[name] ||= Object.create(G), extras); }
// The sun's hour as drawn. Snapshots carry the hour in hundredths (`readEnv`): a step every 0.6 s of a 24-minute day,
// ~2 s round dawn and dusk where the server's clock slows (`clockRate` in server/environment.js). A low sun hopped at
// each one: the terminator and the long shadows across a mountainside jumped, and the shadow map's re-cast fades
// (`turn` in renderer.js) could only start at a hop and then stood still till the next. This clock runs on at the rate
// the hundredths have been coming and eases onto the server's hour; a jump it can't follow (a new round, an admin
// `time` racing faster than it adapts) it takes at once. Physics never reads the hour. It runs on the real clock, not
// G.time: a frame's dt is capped, so G.time falls behind whenever frames come slowly (a busy or hidden page).
const sunClock = { t: -1, srv: -1, at: 0, rate: 0, last: 0 };
const wrapHour = (h) => ((h % 24) + 36) % 24 - 12;   // a difference of hours, in [-12, 12)
function tickSunClock() {
  const c = sunClock, s = G.env.time, now = performance.now() / 1000;
  const dt = c.last ? Math.min(now - c.last, 2) : 0; c.last = now;
  if (s !== c.srv) {
    const d = wrapHour(s - c.srv), el = now - c.at;
    // (a hundredth or a few: the rate it came at, eased over the snapshots' jitter; a rate far off - an admin's `time`
    // speeding up or slowing down - is taken at once)
    const r = d / el;
    if (c.srv >= 0 && d > 0 && d < 0.5 && el > 0.05 && el < 10) c.rate = c.rate > 0 && r > c.rate * 0.6 && r < c.rate * 1.6 ? c.rate + (r - c.rate) * 0.25 : r;
    else if (c.srv >= 0) c.rate = 0;
    c.srv = s; c.at = now;
  }
  if (c.t < 0) c.t = s;
  // where the server's hour is now: it reads `s` from the moment it was rounded up to it (half a hundredth before)
  const want = s - 0.005 + Math.min(c.rate * (now - c.at), 0.01);
  const err = wrapHour(want - c.t);
  if (Math.abs(err) > 0.25) { c.t = ((want % 24) + 24) % 24; return; }   // (a new round, a jump: taken at once)
  // never backwards, and never past where the server's hour can be yet (s + 0.005): there it waits for the next
  let step = Math.max(0, c.rate * dt + err * (1 - Math.exp(-dt / 2.5)));
  step = Math.min(step, Math.max(0, wrapHour(s + 0.005 - c.t)));
  c.t = (c.t + step) % 24;
}
const visEnvLive = {};
const visEnv = () => {
  const e = Object.assign(visEnvLive, G.env);
  if (sunClock.t >= 0) e.time = sunClock.t;
  return G.envOverride ? Object.assign(e, G.envOverride) : e;
};

// ---------------- networking ----------------
// What a worker can do on a map file as it arrives, while the shaders compile or the last round's card is up (roadtex-worker.js): what
// the ground is drawn from (`land`: groundwork.js, which the renderer takes in setMap), its road texture (`roads`: roadtex.js; the
// renderer finds it done or under way, Renderer.roadJob) and the ground under the minimap (`picture`: mapimage.js, hud.buildMapImage)
const mapJobs = new Map();   // map hash -> { land, roads, picture: promises of each (null: the page's to do), landed: land once it's here }
const LAND_WAIT = 3000;      // ms a map waits for its `land` at most before it's set up without
const TITLE_WARM_MAX = 1500;   // ms the title holds at most after that, warming the programs before its first frame
const TITLE_HOLD_MAX = 6000;   // ms the title holds its frames for the shaders and roads at most (frame(): cold loads took up to ~6 s)
const GFX_HOLD_MAX = 90000;     // past TITLE_HOLD_MAX the title holds on while the programs still come in: at most this long in all
const GFX_STALL_MAX = 40000;    // and while the last one reported done within this (ANGLE on Direct3D 11: `box` alone ~20-30 s cold)
const gfx = { pending: -1, at: 0 };   // the programs still compiling, and when that last changed
// whether the title should go on holding for the programs: some still compiling, the last done not long ago, and not
// held too long in all (a driver that never reports, should one, still gets drawn: frozen for what's left, as before)
function gfxStillComing(now) {
  const n = renderer.pendingPrograms().length;
  if (n !== gfx.pending) { gfx.pending = n; gfx.at = now; }
  return n > 0 && now - G.titleHold < GFX_HOLD_MAX && now - gfx.at < GFX_STALL_MAX;
}
// the graphics ready to play on: the renderer's programs reported compiled (or, before it is made, the early table)
const gfxReady = () => (renderer ? renderer.programsReady() || G.titleHoldGaveUp : earlyReady());
// the loading line while the title holds for the programs: how many are done, and after a while that a first start
// on this device (no shader cache yet) takes its time
function gfxLoadingLine(now) {
  const el = document.querySelector('#loading span');
  if (!el || G.posterGone) return;
  const all = Object.values(renderer.programs).filter((p) => p.begun).length, left = gfx.pending;   // (those handed over: the rest come after the first picture)
  const text = left ? `Preparing the graphics · ${all - left}/${all}` : 'Painting the roads';
  if (el.textContent !== text) el.textContent = text;
  document.documentElement.classList.toggle('slowGfx', left > 0 && now - G.titleHold > 8000);
}
// the same before there's a renderer: the shaders are waited for first, handed over as the driver takes them (fieldkit/gfx/handover.js)
function earlyLine() {
  const p = !renderer && earlyProgress(), el = document.querySelector('#loading span');
  if (!p || !el) return;
  if (p.done < p.all && performance.now() > 1500) el.textContent = `Preparing the graphics · ${p.done}/${p.all}`;
  document.documentElement.classList.toggle('slowGfx', p.done < p.all && performance.now() > 8000);
  setTimeout(earlyLine, 100);
}
let roadWorker;
const jobsHeld = [];
function restOfJobs() { for (const id of jobsHeld.splice(0)) roadWorker.postMessage({ op: 'rest', id }); }
function startMapJobs(hash, bytes) {
  if (!hash || !bytes || mapJobs.has(hash) || typeof Worker === 'undefined') return;
  try { roadWorker ||= new Worker(pinned('/js/roadtex-worker.js'), { type: 'module' }); } catch { return; }
  while (mapJobs.size >= 2) mapJobs.delete(mapJobs.keys().next().value);
  const job = {}, done = {};
  for (const k of ['kind', 'land', 'roads', 'picture', 'mud', 'crags']) job[k] = new Promise((r) => { done[k] = r; });
  const take = ({ data }) => { if (data.id !== hash || !done[data.key]) return; done[data.key](data.v);   // (no key: an answer about the grass, grassJob's)
    if (data.key === 'crags') roadWorker.removeEventListener('message', take); };
  roadWorker.addEventListener('message', take);
  roadWorker.addEventListener('error', () => { for (const k in done) done[k](null); }, { once: true });   // (no module workers: all of it on the page)
  job.land.then((v) => { job.landed = v; });
  job.kind.then((v) => { if (v && renderer && !renderer.light && renderer.map) renderer.landAhead(v); });
  mapJobs.set(hash, job);
  // (the first picture's: the earth and the rock, which it's drawn without, wait till its shaders are compiled: a second and more of a core on
  // a PC, which the browser wants for those. Not till it's up: who joined at once had grey blocks for rock in the first seconds of play)
  const hold = !G.firstFrame && !TOOL_PAGE && !EDITOR; if (hold) jobsHeld.push(hash);
  roadWorker.postMessage({ hold, id: hash, bytes, base: fxBase(), water: WATER_LEVEL, looks: groundLooks(), edit: EDITOR || TOOL_PAGE });
}
// (the grass's clumps: grass.js. Not in the tools: their maps' ground is brushed and built on)
let grassJob = null, grassNo = 0;
if (!TOOL_PAGE) GrassField.source = (R, want, T) => new Promise((done) => {
  const m = R.map; if (!mapJobs.has(m.hash)) { done(null); return; }
  grassJob?.(null); grassJob = done;
  roadWorker.onmessage = ({ data }) => { if ('grass' in data && data.no === grassNo) { grassJob(data.grass); grassJob = null; } };   // (one overtaken by another map's: dropped)
  roadWorker.postMessage({ op: 'grass', no: ++grassNo, id: m.hash, key: R.grassKey(), flags: Float32Array.from(R.grassFlags), plots: R.plotData(), dens: R.biomePal().grass, want, T });
});
Renderer.roadJob = (m, S) => mapJobs.get(m.hash)?.roads.then((r) => (r && r.S === S ? r.v : null)) ?? null;
// (taken once: play digs into the arrays)
Renderer.groundJob = (m) => { const job = mapJobs.get(m.hash), v = job?.landed || null; if (v) job.land = job.landed = null; return v; };
const landReady = (hash) => { const job = mapJobs.get(hash); return job && Promise.race([job.land, new Promise((done) => setTimeout(done, LAND_WAIT))]); };
// The map unpacked and made live in a turn of its own, just before the server is told it's here: a third of the stop when its world
// comes in (~45 of 130 ms on a slow laptop). Taken once (initWorld): play digs into it
let unpacked = null, unpacking = null;
function unpackAhead(hash) {
  const bytes = net.files.get(hash); if (!bytes || map?.hash === hash) return;   // (the map being played: Deploy, a reconnect - it's kept as it is)
  if (unpacking?.hash === hash && (!unpacking.done || unpacked)) return unpacking.job;
  const u = unpacking = { hash, done: false, job: null };
  return (u.job = new Promise((done) => setTimeout(done)).then(() => {
    try { const data = decodeMap(bytes); unpacked = { hash, data, map: liveMap(data) }; } catch { unpacked = null; }   // (initWorld says what's wrong with it)
    u.done = true;
  }));
}
// work in short tasks one after another, whatever the page has to do itself in between: no frame waited for
const soon = (() => { const c = new MessageChannel(), q = []; c.port1.onmessage = () => q.shift()?.(); return (f) => { q.push(f); c.port2.postMessage(0); }; })();
// The first map's: unpacked the moment it's in, while the page only waits for its shaders, and what its woods, walls and houses' trim
// are drawn from worked out then, AHEAD_SLICE ms a task - of the map alone, as it was built: the same whoever does it when. What isn't
// done by the time it's wanted is done then (planWood, extrasWork). After the shaders it had been most of a second of a Windows PC's first visit
const AHEAD_SLICE = 8;
const ahead = { map: null, work: null };
function* aheadWork(m) {
  if (m.woodland === undefined) m.woodland = woodPlan(m);
  yield;
  if (fine(m)) for (const b of m.buildings) { wallsOf(m, b); yield; }
  yield* houseDetailWork(m);
}
function firstAhead(hash) {
  Promise.resolve(unpackAhead(hash)).then(() => { earlyBusy(); if (renderer || unpacked?.hash !== hash) return; ahead.map = unpacked.map; ahead.work = aheadWork(ahead.map); soon(workAhead); });
}
function workAhead() {
  if (!ahead.work || unpacked?.map !== ahead.map) return;
  const t0 = performance.now();
  try { while (performance.now() - t0 < AHEAD_SLICE) if (ahead.work.next().done) { ahead.work = null; break; } } catch { ahead.work = null; }
  earlyBusy();
  if (ahead.work) soon(workAhead);
}
const net = new Net({
  mapArrived: startMapJobs,
  ownScenery: TOOL_PAGE,   // (the level editor's map is another after every edit: quicker placed here than asked for)
  friends: (d) => { friendsUI.update(d); G.friendIds = friendsUI.ids; if (G.inGame) squads.update(); },   // (public/js/friends.js)
  device: () => deviceFacts({ gpuName: () => (renderer ? gpuName(renderer.gl) : ''), deviceClass }),   // (the play history's sessions: shared/device.js)
  // the first world waits for the shaders (see shadersSettled): the socket and the map download go on meanwhile, the
  // menu stays live, and the renderer then starts without stalling behind the compiles
  mapHold: (hash) => Promise.all([landReady(hash), renderer ? lobbyMapHold(hash) : (earlyLine(), firstAhead(hash), shadersSettled()).then((w) => { restOfJobs(); if (!bootLog.has('shaders compiled')) { boot('shaders compiled'); G.shaderWait = w; } })]).then(() => unpackAhead(hash)),
  status(state, attempt) {
    if (state === 'open') { updates.check(); loadNewBuild(); hud.setConn(''); if (!bootLog.has('socket open')) boot('socket open'); }
    else if (state === 'connecting' && net.spectate && !G.inGame) return;   // the title's own viewer opening (the lobby switching matches): nothing to say; a lost server still is
    else if (state === 'reconnecting') hud.setConn({ kind: 'reconnecting', detail: `Reconnecting${attempt > 1 ? ` · attempt ${attempt}` : ''}…` });
    else if (state === 'connecting') hud.setConn({ kind: 'connecting', detail: 'Reaching the server…' });
  },
  welcome(w) {
    if (!map) boot('welcome received');
    if (!w.spectate) { $('#playedBefore').hidden = true; askXpBase(); }   // (joined: no longer a new profile here)
    const keepSpec = w.spectate && G.holdView ? G.spec : null;   // after Leave match: the title watches on from the shot it flew to
    const newRound = G.round !== w.round || map?.hash !== w.map.hash;   // (by what the map is: a restarted server may build another under the same key)
    if (!map || newRound) initWorld(w.level, w.map);
    else resetWorldState();
    if (newRound || G.myId !== w.id) {
      G.pred = createPlayerState(); G.prev = createPlayerState(); G.server = createPlayerState();
      G.alive = G.deployRequested = G.revived = false;
      G.lobbyWait = null;
      G.phase = G.respawn = G.acc = G.streak = G.damageFx = G.suppress = 0; G.winner = G.killer = -1; G.killFocus = null; G.summary = null;
      G.tickets = [G.startTickets, G.startTickets]; G.death = G.deathPos = G.camTrans = null;
      G.visOff.fill(0); G.vehVisOff.fill(0); G.shocks.length = G.heat.length = G.flickers.length = 0;
      G.recoil = G.recoilV = G.aimRecovery = G.adsT = G.adsV = 0; G.cannonCycle = null; G.lastKillT = -99; G.multi = 0;
      G.prevVeh = null; input.inVehicle = false; input.mouse.l = input.mouse.r = false;
      hud.selectedSpawn = 255; hud.cache.spawnList = ''; hud.deathCard(null);
      hud.damageArcs.length = hud.noticeQ.length = 0; hud.noticeT = 0; hud.el.notice.classList.remove('on'); hud.noticePrio = -1;
      hud.roundEnd(-1); charState.clear();
    }
    G.round = w.round; G.myId = w.id; G.team = w.team;
    endWatch(); G.snapA = G.snapB = G.spec = null; G.remote.clear(); G.vehicles.clear(); G.projs.length = 0; G.smokes.length = 0;
    G.roster.clear(); G.marks.clear(); G.squad = -1;
    Object.assign(G.env, w.env);
    for (const [x, z, r, d] of w.craters) {
      deformCrater(map, x, z, r, d); noteCrater(x, z, r);
      renderer.splat(x, z, r * 1.25, r * 1.25, 0, 0, 0.85, 0); renderer.splat(x, z, r, r, 0, 0, 0, 0.9);
    }
    if (w.craters.length || !newRound) renderer.updateTerrain(null);
    for (const id of w.destroyed) {
      map.alive[id] = 0; G.visAlive[id] = 0;
      if (map.boxes[id].kind === KIND.TRUNK) renderer.fellTree(id, (id * 2.399) % 6.283, true);
      const sg = map.boxes[id].sign && map.props.find((p) => p.postId === id);   // signposts already run down: lying flat
      if (sg) { sg.fallYaw = (id * 2.399) % 6.283; sg.tilt = -Math.PI / 2 + 0.06; }
      const tp = map.boxes[id].prop === 'tpole' && map.props.find((p) => p.t === 'tpole' && p.boxId === id);   // telephone poles already down
      if (tp) { tp.fallYaw = (id * 2.399) % 6.283; tp.tilt = -Math.PI / 2 + 0.06; }
    }
    for (const raw of w.openDoors || []) { const d = map.doors[raw & 0x7fff]; if (d) { setDoor(map, d, true, raw & 0x8000 ? -1 : 1); d.ang = 1; } }   // (bit 15: swung out of the house)
    for (const { propObj: p } of map.loose) if (p) p.h ??= propSeed(p);   // (its colour goes by where the map had it: before any is moved)
    for (const [id, x0, y0, z0] of w.shoved || []) if (map.boxes[id]) { map.moveBox(id, x0, y0, z0); G.movedBoxes.add(id); }   // containers blasts have moved
    G.cargo.clear();   // containers transports have moved: aloft now, or standing where they were set down
    for (const c of w.cargo || []) {
      if (!map.boxes[c.box]) continue;
      if (c.at) { map.placeBox(c.box, ...c.at); G.movedBoxes.add(c.box); } else { map.alive[c.box] = 0; G.visAlive[c.box] = 0; G.cargo.set(c.id, c.box); }
    }
    G.lampsBroken.clear(); for (const i of w.brokenLamps || []) if (map.lamps[i]) { G.lampsBroken.add(i); extras.redo.add(i); }   // lamps already shot out
    for (const f of w.burnt || []) charred(f.kind, f.i);                     // trees and bushes the fire has been through
    for (const f of w.burning || []) catchFire(f.kind, f.i, f.dur, f.age);   // and those burning now
    G.passes = [null, null]; G.passOut = [null, null]; for (const q of w.passes || []) G.passes[q.team] = { tick0: q.tick0 };   // transport planes still on their way (or mustering)
    for (const f of w.drums || []) igniteDrum(f.id, f.left);   // red barrels alight
    renderer.refreshProps?.();
    w.towers.forEach(({ dir, landed }, i) => {   // masts already down (or coming down) when we arrive
      const t = map.towers[i]; if (!t || dir < 0) return;
      toppleTower(map, t, dir); if (landed) landTower(map, t);
      t.anim = { dir, t0: landed ? -1e9 : G.time };
    });
    G.staticDirty = true; if (newRound) G.staticFull = 'welcome';   // (a new map is rebuilt in full; the same one - Deploy from the title, a reconnect - patched: resetWorldState)
    G.pending.clear(); G.outbox.length = 0;
    G.seq = Math.max(G.seq, w.lastSeq);
    G.events.clear();
    G.predVeh = null;
    if (!G.inGame) { G.flags.forEach((f) => { f.owner = -1; f.cap = 0; }); fx.clearDebris(); fx.clearParticles(); }
    clearDecals();
    G.deathCam = 0;
    if (!w.spectate) { G.welcomeFrame = G.frame; G.welcomes = (G.welcomes || 0) + 1; }   // (the match lobby's push waits for it too)
    if (w.spectate) { G.spectating = true; G.spec = newRound ? null : keepSpec; G.viewerBack = !!G.holdView; G.welcomeFrame = G.frame; G.welcomes = (G.welcomes || 0) + 1; return; }   // title screen: watch, stay on the menu
    G.spectating = false; G.holdView = 0;
    G.inGame = true; bigMaps.joined();
    input.pressed.clear();   // (what was pressed on the title or in the match list: the Enter that joined had opened the chat too)
    // from the title's view of the battle: fly up from its last shot to the overview, then the deploy screen
    const tc = G.titleCam; G.titleCam = null;
    // (not from the lobby: its camera is at the overview already, and the flight - made for a shot near the ground -
    // would hold the overview's fog at ground level all the way: the map washed out to white)
    G.fromTitle = tc && tc.map === map && performance.now() - tc.at < 1500 && !G.pred.alive && !(tc.overhead > 0.5) ? { cam: tc, k: 0 } : null;
    if (!G.pred.alive && !G.fromTitle) hud.showDeploy(true);
    $('#menu').hidden = true; if (lobbySwap.scene !== 'match' || lobbySwap.state !== 'waiting') endLobbySwap(); closeLobby(true);   // (a match lobby's new map: its push goes on)
    G.waitLoading = false;
    hud.show(true);
    if (!newRound && !w.resumed && G.alive) hud.notice(`JOINED THE ${FACTIONS[G.team]?.full ?? TEAM_NAMES[G.team]}`, TEAM_CSS[G.team], 2.5, 1);
  },
  snapshot: onSnapshot,
  events: onEvents,
  roster(r) {
    const n = r.u8(), was = { team: G.team, squad: G.squad };
    const seen = new Set();
    for (let i = 0; i < n; i++) {
      const p = readRosterEntry(r);
      seen.add(p.id); G.roster.set(p.id, p);
      if (p.id === G.myId) { G.team = p.team; G.squad = p.squad; }
    }
    for (const id of G.roster.keys()) if (!seen.has(id)) G.roster.delete(id);
    for (const [id, mark] of G.marks) {
      const owner = G.roster.get(mark.id);
      if (mark.team !== G.team || mark.squad !== G.squad || owner?.team !== G.team || owner.squad !== G.squad) G.marks.delete(id);
    }
    if (G.inGame) squads.update();
    if (G.team !== was.team && G.deployRequested && !G.alive) G.spawnWant = null;   // (changed sides while waiting to deploy: asked for again on the new side, or the wait would never end)
    if (G.inGame && was.squad >= 0 && (G.squad !== was.squad || G.team !== was.team)) hud.notice(`${TEAM_NAMES[G.team]} · ${SQUAD_NAMES[G.squad].toUpperCase()} SQUAD`, '#5dff7a', 2.5, 2);
    if (G.scoreHeld) hud.showScore(true, G);
    command.update();   // (the Match tab: only the match commander's)
  },
  callout(mark) {
    if (!G.inGame || mark.team !== G.team || mark.squad !== G.squad) return;
    const leader = !!G.roster.get(mark.id)?.leader;
    mark.order = leader && (mark.kind === CALLOUT.OBJECTIVE || mark.kind === CALLOUT.GO || mark.kind === CALLOUT.DEFEND);
    // (one mark an owner; the leader's order and the squad's beacon stand apart from their other pings)
    mark.seenAt = G.time;
    G.marks.set(mark.kind === CALLOUT.BEACON ? 'beacon' : mark.order ? 'order' : mark.id, mark);
    const flagName = mark.kind === CALLOUT.OBJECTIVE ? map.flags[mark.target].name : '';
    const label = mark.order ? 'Order · ' + (mark.kind === CALLOUT.OBJECTIVE ? (G.flags[mark.target]?.owner === G.team ? 'Defend ' : 'Take ') + flagName : CALLOUT_LABELS[mark.kind])
      : mark.kind === CALLOUT.OBJECTIVE ? 'Objective ' + flagName : CALLOUT_LABELS[mark.kind];
    hud.notice(((G.roster.get(mark.id)?.name || 'Squad') + ' · ' + label).toUpperCase(), mark.order ? '#f2c14e' : '#5dff7a', mark.order ? 3 : 2, 2);
    if (mark.order) audio.flagTone(true);
    const line = { [CALLOUT.MEDIC]: 'need_medic', [CALLOUT.AMMO]: 'need_ammo', [CALLOUT.GO]: 'moving_up' }[mark.kind];
    if (line && mark.id !== G.myId) say(line, mark.id);
  },
  disconnected() { G.pending.clear(); },
  offer(secs, why) { if (G.inGame) command.offer(secs, why); },   // (S.OFFER: the match commander left, or hands it on: command.js's card)
  match(m) {   // the match this socket is in (S.MATCH): a viewer's is the one the lobby and the title watch
    // a reconnect (or the title after Leave match) goes back to this match: never "create" again, nor a code typed
    net.join = m.public ? { kind: JOIN.ID, id: m.id } : { kind: JOIN.CODE, code: m.code };
    if (net.spectate) G.watchJoin = net.join;
    else matchLine(m);
    if (lobby?.isOpen) lobby.render();
  },
  mapLoading(done, failed) {   // the server's map on its way (net.js): nothing is streamed until it's here
    const text = failed ? 'Battlefield download failed — retrying…' : `Loading the battlefield… ${Math.floor(done * 100)}%`;
    if (!(net.spectate && lobby.isOpen && !failed) && !(lobbyScene() === 'match' && !failed)) hud.setConn(failed ? { kind: 'reconnecting', title: 'DOWNLOAD FAILED', detail: 'Retrying…' } : { kind: 'loading', detail: `${Math.floor(done * 100)}%`, progress: done });   // (the lobby's row says LOADING already; the match lobby's panel says it)
    if (lobbyScene() === 'match') G.waitLoading = !failed && done < 1;
    if (!G.inGame && !net.spectate) $('#menuMsg').textContent = text;   // Deploy was pressed
  },
  kicked(reason, retry) {
    telemetry?.event('kicked', { reason: String(reason).slice(0, 80), retry: !!retry });
    if (/out of date/i.test(reason) && protocolReload()) return;   // a new build is up: fetch it and reload (title screen or in game)
    if (!net.spectate || G.inGame) audio.ui('error');
    if (!G.inGame && net.spectate) {   // the viewer: the title just goes back to its own scenery; if the match it watched is over, it watches the house match
      G.spectating = false;
      if (lobby.isOpen) lobby.message(reason, true);
      if (net.join) { net.join = null; G.watchJoin = null; setTimeout(() => { if (!G.inGame && net.state === 'fatal') { net.close(); startSpectating(); } }, 300); }
      return;
    }
    if (!G.inGame && lobby.isOpen && !retry) {   // a join from the lobby refused (a wrong code, full, a match that couldn't be made): stay, and watch on
      lobby.message(reason, true); hud.setConn(''); $('#play').disabled = false;
      net.join = G.watchJoin; net.close(); startSpectating();
      return;
    }
    hud.setConn(reason);
    if (!retry) {
      const was = G.inGame;
      if (was) clearGameScreen();
      $('#menu').hidden = false; $('#menuMsg').textContent = reason; hud.show(false); G.inGame = false; G.alive = false; G.deployRequested = false; document.exitPointerLock?.();
      if (was) { net.join = null; setTimeout(() => { if (!G.inGame && net.state === 'fatal' && !loadNewBuild(true)) { hud.setConn(''); net.close(); startSpectating(); } }, 300); }   // the title watches the open battle again
    }
  },
});

function depotPads() {
  // the crashed airliner (shared/wreck.js): the furrow it ploughed churned and scorched, and no grass up through its pieces
  const W = map.wreck;
  if (W) {
    const ang = Math.atan2(-W.s, W.c), pt = (u, v) => [W.x + W.c * u + W.s * v, W.z - W.s * u + W.c * v];
    { const [x, z] = pt(30, -1); renderer.splat(x, z, 40, 7, ang, 0, 0.35, 0.9); }   // (the furrow, from short of the tail on past the nose)
    for (const [, u0, u1, v0, v1] of wreckPieces()) { const [x, z] = pt((u0 + u1) / 2, (v0 + v1) / 2); renderer.splat(x, z, (u1 - u0) / 2 + 1.5, (v1 - v0) / 2 + 1.5, ang, 0.9, 0.6, 1); }
  }
  for (const sp of map.vehicleSpawns) if (sp.type !== VT.GONDOLA && !sp.field) renderer.splat(sp.x, sp.z, PAD_KIND[sp.type] === 2 ? 5.8 : PAD_KIND[sp.type] === 0 ? 5.5 : 4.1, PAD_KIND[sp.type] === 2 ? 5.8 : PAD_KIND[sp.type] === 0 ? 3.8 : 2.9, 0, 0, 0, 0.8);   // depots face along x   // no grass on the pads (drawn by the terrain shader)
  for (const c of map.ammo) renderer.splat(c.x, c.z, 3.2, 3.2, 0, 0, 0, 0.75);
  // the outcrops: broken ground under the face, where the scree lies, and no grass up through the rock
  for (const o of map.outcrops) {
    const { c: C, s: S } = o, Z = SIZES[o.size], ang = Math.atan2(S, C), v = Z.deep / 2 + 1.2;
    renderer.splat(o.x - S * v, o.z + C * v, Z.long / 2 + 1.5, 3.2, ang, 0, 0, 0.5);
    for (const b of o.blocks) if (b.y0 < map.heightAt(b.x, b.z)) renderer.splat(b.x, b.z, Math.max(0.2, b.hx - 0.12), Math.max(0.2, b.hz - 0.12), Math.atan2(b.s, b.c), 1.85, 0, 0);
  }
  // the trenches: churned mud about them and round the shell holes, no grass through the spoil
  for (const t of map.trenches) for (const r of t.plan) {
    const u = (r[0] + r[2]) / 2, v = (r[1] + r[3]) / 2, a = Math.atan2(t.s, t.c), hu = (r[2] - r[0]) / 2, hv = (r[3] - r[1]) / 2;
    renderer.splat(t.X(u, v), t.Z(u, v), hu + 5.5, hv + 5.5, a, 0, 0, 0.6); const e = r[4] === 'up' ? 0 : 1.2; renderer.splat(t.X(u, v), t.Z(u, v), hu + e, hv + e, a, 1.85, 0, 0);   // (only where earth lies over it: it draws the ground dark)
  }
  for (const h of map.shellHoles) renderer.splat(h.x, h.z, h.r * 1.5, h.r * 1.5, h.x, 0, 0, 0.7); for (const h of map.shellHoles) renderer.splat(h.x, h.z, h.r * 0.75, h.r * 0.75, 0, 1.85, 0, 0);
  for (const w of map.wires || []) renderer.splat(w.x, w.z, 2.9, 1.8, Math.atan2(w.uz, w.ux), 0, 0, 0.8);   // trampled strip: wire you can see before you walk into it
  // no grass growing up through building floors (rectangular rut-channel splat covers the footprint), nor on the trodden earth of the
  // houses without one (one in seven); a ruin without a floor stands open to the sky, and grass grows in it
  for (const b of map.buildings) if (b.floorId !== undefined || b.cond !== 2) {
    const f = b.fr === undefined ? null : map.frames[b.fr], cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2;   // (a turned house: its floor turned with it)
    const X = f ? toWorldX(f, cx, cz) : cx, Z = f ? toWorldZ(f, cx, cz) : cz, A = f ? Math.atan2(f.s, f.c) : 0;
    renderer.splat(X, Z, (b.x1 - b.x0) * 0.62, (b.z1 - b.z0) * 0.62, A, 0.85, 0, 0);
    for (const [wi, a0, a1] of b.ways || []) {   // (nor where carts go in and out)
      const a = (a0 + a1) / 2, o = wi % 2 ? 1 : -1, x = wi < 2 ? a : (wi === 3 ? b.x1 : b.x0) + o * 1.5, z = wi < 2 ? (wi ? b.z1 : b.z0) + o * 1.5 : a, h = (a1 - a0) / 2;
      for (const k of [1.25, 0]) renderer.splat(f ? toWorldX(f, x, z) : x, f ? toWorldZ(f, x, z) : z, wi < 2 ? h + 0.3 * k : 2 + k, wi < 2 ? 2 + k : h + 0.3 * k, A, k ? 0.85 : 1.5, 0, 0);
    }
    renderer.splat(X, Z, (b.x1 - b.x0) / 2 + 0.2, (b.z1 - b.z0) / 2 + 0.2, A, 1.85, 0, 0);   // (and the floor itself to its edges, 1 + how much: the soft one fades before the walls, and grass stood along them indoors)
  }
  for (const b of map.base?.bunkers || []) {   // nor through a strike round's bunkers' floors and pits (squares, so turned or not)
    const S = BUNKER[b.kind || 'box'], round = b.kind === 'round';
    const at = (u, v) => { const a = u - S.W / 2, c = v - S.D / 2; return b.o === 0 ? [b.cx + a, b.cz + c] : b.o === 1 ? [b.cx - c, b.cz + a] : b.o === 2 ? [b.cx - a, b.cz - c] : [b.cx + c, b.cz - a]; };
    for (const [u, v, r] of round ? [[S.c[0], S.c[1], S.R], [S.pit[0], S.pit[1], S.pitR]] : [[4, 4, 4.2], [12, 4.5, 3.2]]) { const [x, z] = at(u, v); renderer.splat(x, z, r, r, 0, 0.85, 0, 0); }
  }
  for (const b of map.buildings) if (b.thresholdId !== undefined) {   // the doorway joining a house and its annex
    const t = map.boxes[b.thresholdId];
    renderer.splat((t.min[0] + t.max[0]) / 2, (t.min[2] + t.max[2]) / 2, 2.2, 2.2, 0, 0.85, 0, 0);
  }
  battleScars();
}

// ---------------- battlefield dressing (client-side visuals only, seeded so every client agrees) ----------------
function seededRng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
// timed fire & smoke plumes: { x, y, z, t0, dur, k } — wrecks, collapsed buildings, a few already burning at round start
let plumes = [];
// veh: the wreck it burns in - when the wreck is cleared away (or the vehicle respawns) the fire goes out
// Burnt hulks that outlive their server wreck: the server frees the vehicle slot when the vehicle respawns at its
// depot (jeep 20 s, tank 45 s, heli 50 s), but the wreck's fire burns 70-110 s. The client keeps a copy of the hulk
// where it died, still burning, until its fire and smoke are done. Visual only (no collision once the real one is gone).
let hulks = [];
function leaveHulk(rv) {
  const pl = plumes.find((p) => p.veh === rv.id);
  if (!pl) return;
  pl.veh = -1;   // the fire carries on in the hulk
  if (map.vehicleSpawns.some((sp) => Math.hypot(sp.x - rv.x, sp.z - rv.z) < 7)) return;   // died on its pad: the new one needs the room
  hulks.push({ v: { ...rv, id: -1, alive: 0, burning: 0, occ: 0, occupied: false, lights: false, rotorSpeed: 0, susp: rv.susp ? { ...rv.susp } : null }, until: pl.t0 + pl.dur + 20 });
  if (hulks.length > 8) hulks.shift();
}
function addPlume(x, y, z, dur, k, veh = -1, on = -1) { plumes.push({ x, y, z, t0: G.time, dur, k, veh, on }); if (plumes.length > 24) plumes.shift(); }
function battleScars() {
  const rnd = seededRng((G.seed || 1) * 7919 + 13), F = map.flags;
  const onLand = (x, z) => Math.abs(x) < 190 && Math.abs(z) < 190 && map.heightAt(x, z) > 0.4;
  // old shell craters, thickest along the lines between objectives
  for (let i = 0; i < 110; i++) {
    const a = F[Math.floor(rnd() * F.length)], b = F[Math.floor(rnd() * F.length)], t = rnd();
    const x = a.x + (b.x - a.x) * t + (rnd() - 0.5) * 50, z = a.z + (b.z - a.z) * t + (rnd() - 0.5) * 50;
    if (!onLand(x, z)) continue;
    const r = 1.2 + rnd() * 2.6;
    renderer.splat(x, z, r * 1.35, r * 1.35, 0, 0, 0.55 + rnd() * 0.3, 0);
    renderer.splat(x, z, r, r, 0, 0, 0, 0.8);
  }
  // tank & truck ruts criss-crossing the fields
  for (let i = 0; i < 26; i++) {
    let x = (rnd() - 0.5) * 340, z = (rnd() - 0.5) * 340, h = rnd() * Math.PI * 2;
    const steps = 12 + Math.floor(rnd() * 22), w = rnd() < 0.5 ? 1.45 : 0.98;
    for (let k = 0; k < steps; k++) {
      h += (rnd() - 0.5) * 0.25;
      const dx = -Math.sin(h), dz = -Math.cos(h), rx = Math.cos(h), rz = -Math.sin(h);
      x += dx * 3; z += dz * 3;
      if (!onLand(x, z)) break;
      for (const sd of [-1, 1]) renderer.splat(x + rx * w * sd, z + rz * w * sd, w > 1 ? 0.3 : 0.16, 1.7, Math.PI - h, 0.5, 0, 0);
    }
  }
  // fires already burning when the round starts, always in something: a burnt-out car, a rubble heap or a ruin;
  // each burns out at its own time
  plumes = []; hulks = []; flyProps = [];
  const fuel = [];
  for (const p of map.props) if (p.t === 'car_wreck' || p.t === 'rubble') fuel.push([p.x, p.y + (p.t === 'car_wreck' ? 0.7 : 0.3), p.z, p.t === 'car_wreck' ? 0.8 : 0.6]);
  for (const b of map.buildings) if (b.cond === 2) { const f = b.fr === undefined ? null : map.frames[b.fr], cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2; fuel.push([f ? toWorldX(f, cx, cz) : cx, b.y0 + 0.2, f ? toWorldZ(f, cx, cz) : cz, 0.75]); }
  for (let tries = 0, made = 0; made < 3 && fuel.length && tries < 60; tries++) {
    const [x, y, z, k] = fuel.splice(Math.floor(rnd() * fuel.length), 1)[0];
    if (!onLand(x, z)) continue;
    const dur = 40 + rnd() * 80;
    plumes.push({ x, z, y, t0: G.time - rnd() * dur * 0.5, dur, k: k + rnd() * 0.3 });
    made++;
  }
}
function battleAmbience(eye, dt) {
  for (let i = plumes.length - 1; i >= 0; i--) {
    const s = plumes[i];
    if (s.veh >= 0) {   // burning wreck gone: no fire left to burn (smoke clears over the usual ~20 s)
      const rv = G.vehicles.get(s.veh);
      if (!rv || rv.alive || Math.hypot(rv.x - s.x, rv.z - s.z) > 4) { s.dur = Math.min(s.dur, G.time - s.t0); s.veh = -1; }
    }
    if (s.on >= 0 && !G.visAlive[s.on]) { s.dur = Math.min(s.dur, G.time - s.t0); s.on = -1; }   // (a collapse's fire on a floor that has gone since: out, its smoke clearing)
    const age = G.time - s.t0;
    // fire ramps up over ~3 s, burns, dies down over the last 40% of its life; smoke lingers ~20 s after
    const fire = age < 3 ? age / 3 : 1 - clamp((age - s.dur * 0.6) / (s.dur * 0.4), 0, 1);
    const smoke = age < s.dur ? 1 : 1 - clamp((age - s.dur) / 20, 0, 1);
    if (smoke <= 0) { plumes.splice(i, 1); continue; }
    const d = Math.hypot(s.x - eye[0], s.z - eye[2]);
    if (d > 520) continue;
    if (Math.random() < dt * 2.2 * s.k * (0.35 + 0.65 * smoke)) {
      const g = 0.05 + Math.random() * 0.05;
      fx.spawn({ x: s.x + (Math.random() - 0.5) * 3, y: s.y + 1, z: s.z + (Math.random() - 0.5) * 3, vx: (Math.random() - 0.5) * 0.6, vy: 2.5 + Math.random() * 2, vz: (Math.random() - 0.5) * 0.6,
        type: 0, s0: 2.5 * s.k, s1: (12 + Math.random() * 8) * s.k * (0.5 + 0.5 * smoke), life: 16 + Math.random() * 8, c0: [g, g * 0.95, g * 0.9], c1: [g * 3, g * 2.8, g * 2.6], a: 0.55 * smoke, drag: 0.15, fadeIn: 0.08 });
    }
    if (d < 260 && fire > 0) fx.fire(s.x, s.y + 0.3, s.z, s.k * fire, dt, d < 90);
  }
}
// ---- wildfire (server/wildfire.js): lightning sets trees and bushes alight and the fire creeps on through them ----
// The server says when each catches (E.BURN, with its burn time) and goes out; the client plays the flames, smoke,
// firelight and crackle from that, chars the ground under it and burns the foliage away (t.burn 0..1: the leaves
// brown, thin and drop, the bark blackens: renderer.cullFoliage packs it into the instance for TREE_VS).
const burns = [];   // trees and bushes alight, or gone out and still smoking: each carries .fire = { kind, t0, dur, out, heat, puff }
const fuelOf = (kind, i) => (kind === 0 ? map.trees : map.bushes)[i];
// heat 0..1 over a burn's life, as server/wildfire.js has it: catching over the first 15%, full to 60%, dying down
const fireHeat = (age, dur) => (age < 0 || age >= dur ? 0 : age / dur < 0.15 ? age / dur / 0.15 : age / dur < 0.6 ? 1 : 1 - (age / dur - 0.6) / 0.4);
function scorchUnder(t, kind) { renderer.splat(t.x, t.z, t.r * (kind === 0 ? 1.1 : 1.2), t.r * (kind === 0 ? 1.1 : 1.2), (t.seed || 0) * 6.28, 0, 0.75, 0.2); }
function catchFire(kind, i, dur, age = 0) {
  const t = fuelOf(kind, i);
  if (!t || t.fire) return;
  t.fire = { kind, t0: G.time - age, dur, out: 0, heat: 0, puff: 0 };
  t.burn = Math.max(t.burn || 0, Math.min(1, age / dur * 1.15)); renderer.treeTouched(t);
  burns.push(t);
  scorchUnder(t, kind);
}
function burnOut(kind, i) {
  const t = fuelOf(kind, i);
  if (!t) return;
  if (!t.fire) return charred(kind, i);
  t.fire.out = G.time;
}
function charred(kind, i) {   // burnt out before we came: black and bare, the ground scorched, no smoke left
  const t = fuelOf(kind, i);
  if (!t) return;
  t.burn = 1; renderer.treeTouched(t);
  scorchUnder(t, kind);
}
// the fires within earshot this frame ({ id, x, y, z, k: how fiercely, 0..1 }), for audio.fires; the records reused
const fireList = [], firePool = [];
function hearFire(id, x, y, z, k) {
  const o = firePool[fireList.length] || (firePool[fireList.length] = {});
  o.id = id; o.x = x; o.y = y; o.z = z; o.k = k; fireList.push(o);
}
function wildfire(eye, dt) {
  let lights = 0;
  for (let n = burns.length - 1; n >= 0; n--) {
    const t = burns[n], f = t.fire, age = G.time - f.t0, tree = f.kind === 0;
    f.heat = f.out ? 0 : fireHeat(age, f.dur);
    // charring follows the flames (a little ahead: the leaves are gone before the fire dies down)
    t.burn = f.out ? Math.min(1, (t.burn || 0) + dt * 0.5) : Math.max(t.burn || 0, Math.min(1, age / f.dur * 1.15));
    const since = f.out ? G.time - f.out : age - f.dur, smoke = since <= 0 ? 1 : 1 - since / 25;   // smouldering ~25 s after
    if (smoke <= 0 && t.burn >= 1) { burns.splice(n, 1); t.fire = null; continue; }
    const d = Math.hypot(t.x - eye[0], t.z - eye[2]);
    if (d > 480) continue;
    // smoke: grey-white from green wood (thicker the more is alight), drifting thinner after it's out
    const sk = Math.max(f.heat, smoke * 0.35) * (tree ? 1 : 0.5);
    if ((f.puff += dt * (tree ? 2 : 1.2) * sk) >= 1) {
      f.puff -= 1;
      const g = 0.12 + Math.random() * 0.08, top = t.y + (tree ? t.h * (0.6 + Math.random() * 0.3) : t.h);
      fx.spawn({ x: t.x + (Math.random() - 0.5) * t.r, y: top, z: t.z + (Math.random() - 0.5) * t.r, vx: (Math.random() - 0.5) * 0.6, vy: 1.8 + Math.random() * 1.6, vz: (Math.random() - 0.5) * 0.6,
        type: 0, s0: (tree ? 2 : 1.2), s1: (tree ? 10 + Math.random() * 6 : 5 + Math.random() * 3), life: 14 + Math.random() * 8, c0: [g, g * 0.97, g * 0.93], c1: [g * 2.6, g * 2.55, g * 2.5], a: 0.5 * Math.max(0.3, sk), drag: 0.15, fadeIn: 0.1 });
    }
    if (f.heat <= 0.02 || d > 260) continue;
    const light = d < 90 && lights < 3;
    if (light) lights++;
    if (tree) {   // a crown fire: flames all through the boughs, from low in the crown to its tip (a palm's at the top), and the foot of the trunk
      const k = f.heat * (t.type === 0 ? 2.1 : 1.8), n = d < 120 ? 7 : 3, low = t.type === 4 ? 0.8 : 0.3, crownR = t.type === 4 ? t.r * 0.5 : t.r * 0.6;
      for (let j = 0; j < n; j++) {
        const u = (j + 0.5) / n, a = (t.seed || 0) * 20 + j * 2.4, rr = crownR * (1 - u * (t.type === 0 ? 0.75 : 0.35)) * (0.4 + 0.6 * ((j * 0.618) % 1));
        fx.fire(t.x + Math.cos(a) * rr, t.y + t.h * (low + (0.92 - low) * u), t.z + Math.sin(a) * rr, k * (1 - 0.35 * u) * (n === 3 ? 1.3 : 1), dt, light && j === 1);
      }
      if (f.heat > 0.4) fx.fire(t.x, t.y + 0.1, t.z, 0.5 * f.heat, dt, false);
    } else fx.fire(t.x, t.y + t.h * 0.25, t.z, 0.6 * f.heat * Math.min(1.3, t.r), dt, light);
    if (d < 70) hearFire(t, t.x, t.y + (tree ? t.h * 0.5 : 0.5), t.z, f.heat * (tree ? 1 : 0.6));
  }
}

// ---- red barrels alight (shared/barrels.js, server/barrels.js) ----
// The server says when one catches and how long it has (E.IGNITE; again, sooner, when a blast reaches it); the client
// burns it harder and harder until the blast's own event takes it: flames up its side and off its lid, black smoke,
// its paint charring, a roar in the last second.
const drums = new Map();   // box id -> { p: its prop, t0, end, crack, puff }
function igniteDrum(id, left) {
  const d = drums.get(id);
  if (d) { d.end = G.time + left; return; }
  const p = map.props.find((q) => q.t === 'barrel' && q.boxId === id);
  if (p && map.alive[id]) drums.set(id, { p, t0: G.time - Math.max(0, BARREL.fuse[0] - left) * 0.5, end: G.time + left, puff: 0 });
}
function clearDrums() { for (const d of drums.values()) d.p.char = 0; drums.clear(); for (const p of map.props) if (p.char) p.char = 0; }
const drumHeat = (d) => clamp((G.time - d.t0) / 1.5, 0.35, 1) + clamp(1 - (d.end - G.time) / 1.2, 0, 1) * 0.8;
function burnDrums(eye, dt) {
  if (!drums.size) return;
  let lights = 0, charred = null;
  for (const d of drums.values()) {
    const p = d.p, k = drumHeat(d), far = Math.hypot(p.x - eye[0], p.z - eye[2]);
    const char = Math.round(clamp((G.time - d.t0) / Math.max(1, d.end - d.t0), 0, 1) * 6) / 6 * 0.85;
    if (char > (p.char || 0)) { p.char = char; (charred ||= []).push(p); }
    if (far > 300) continue;
    fx.fire(p.x, p.y + 0.85, p.z, 1.5 * k, dt, far < 90 && lights++ < 3);
    const a = d.t0 * 7 + 2.1;   // (where it was holed: burning fuel down one side)
    if (far < 120) fx.fire(p.x + Math.cos(a) * 0.36, p.y + 0.1, p.z + Math.sin(a) * 0.36, 0.7 * k, dt, false);
    if ((d.puff += dt * 9 * k) >= 1) {
      d.puff -= 1;
      fx.spawn({ x: p.x, y: p.y + 1.5, z: p.z, vx: (Math.random() - 0.5) * 0.5, vy: 2.2 + Math.random(), vz: (Math.random() - 0.5) * 0.5, type: 0, s0: 0.9, s1: 3.5 + Math.random() * 2, life: 3.5 + Math.random() * 2,
        c0: [0.04, 0.038, 0.035], c1: [0.14, 0.135, 0.13], a: 0.85, drag: 0.3, fadeIn: 0.1 });
    }
    if (far < 80) hearFire(d, p.x, p.y + 0.6, p.z, 0.25 + 0.25 * k);
  }
  if (charred) renderer.patchProps(charred, false);
}

// ---- screen-space heat shimmer & shockwaves for the composite pass ----
const heatU = new Float32Array(24), shockU = new Float32Array(12), projTmp = { x: 0, y: 0, d: 0 };
// the boats afloat, for the foam round their hulls in the water shader (renderer.hulls: [x, z, yaw, speed], 8 at most)
const hullPool = [];
function waterHulls() {
  const out = renderer.hulls || (renderer.hulls = []);
  out.length = 0;
  for (const rv of G.vehicles.values()) {
    if (rv.type !== VT.BOAT || !rv.alive || rv.onGround || out.length >= 8) continue;
    const cp = renderer.camPos; if (cp && Math.hypot(rv.x - cp[0], rv.z - cp[2]) > 300) continue;   // (its foam can't be seen from further)
    const h = hullPool[out.length] || (hullPool[out.length] = [0, 0, 0, 0]);
    h[0] = rv.x; h[1] = rv.z; h[2] = rv.yaw; h[3] = Math.hypot(rv.vx || 0, rv.vz || 0); out.push(h);
  }
}
// dev (the model lab's effects, BF.fxRate): the particles, blasts' shockwaves and heat haze run at this share of time -
// slow motion, or 0 to hold a frame (the game's own clock and sounds run on)
const fxRate = () => (window.BF?.fxRate >= 0 ? window.BF.fxRate : 1);
function screenFx(eye, fov, dt) {
  heatU.fill(0); shockU.fill(0);
  const cs = cssSize(renderer.canvas), W = cs.w || 1, H = cs.h || 1, tf = 2 * Math.tan(fov / 2);
  const toScreen = (x, y, z) => renderer.project(x, y, z, projTmp) ? [projTmp.x / W, 1 - projTmp.y / H, projTmp.d] : null;
  // heat sources: burning plumes, burning vehicles, fresh blasts, running tank engines; nearest few win
  const src = [];
  for (const t of burns) if (t.fire.heat > 0.05) src.push([t.x, t.y + (t.fire.kind === 0 ? t.h * 0.6 : t.h * 0.5), t.z, t.fire.kind === 0 ? 4 : 2.5, t.fire.heat]);
  for (const d of drums.values()) src.push([d.p.x, d.p.y + 1.5, d.p.z, 1.8, Math.min(1, drumHeat(d))]);
  for (const p of plumes) { const age = G.time - p.t0; const fire = age < 3 ? age / 3 : 1 - clamp((age - p.dur * 0.6) / (p.dur * 0.4), 0, 1); if (fire > 0.05) src.push([p.x, p.y + 2.5, p.z, 3.5 * p.k, fire]); }
  for (const rv of G.vehicles.values()) {
    if (rv.burning && rv.alive) src.push([rv.x, rv.y + 2.6, rv.z, 2.5, 0.8]);
    else if (rv.alive && VDEF[rv.type].tracked && (rv.occ & 1)) { const p = toWorld(rv.x, rv.y, rv.z, rv.yaw, 0, 2.2, -2.6, [0, 0, 0]); src.push([p[0], p[1], p[2], 1.8, 0.62, 0.55]); }   // engine deck haze (light, however near: grown as a fire's, it bent the whole turret in its driver's own view)
  }
  for (let i = G.heat.length - 1; i >= 0; i--) { const h = G.heat[i]; h.t += dt * fxRate(); if (h.t > h.life) { G.heat.splice(i, 1); continue; } src.push([h.x, h.y, h.z, h.r, 1 - h.t / h.life]); }
  let n = 0;
  const vh = G.vmHeatPt, vp = vh && toScreen(vh[0], vh[1], vh[2]);
  if (vp) heatU.set([vp[0], vp[1], 0.16, vh[3]], n++ * 4);   // (the first-person barrel's: a band rising off it)
  src.map((q) => [q, Math.hypot(q[0] - eye[0], q[1] - eye[1], q[2] - eye[2])]).filter(([, d]) => d < 140).sort((a, b) => a[1] - b[1]).slice(0, 6 - n).forEach(([q, d]) => {
    const p = toScreen(q[0], q[1], q[2]); if (!p) return;
    // stronger the closer you are: full at 25 m, still building as you walk up to it (~3.5x within a few metres)
    heatU.set([p[0], p[1], q[3] / (d * tf), q[4] * Math.min(q[5] || 3.5, Math.pow(25 / Math.max(d, 1), 0.85))], n++ * 4);
  });
  // shockwaves expand at ~340 m/s for a third of a second
  let m = 0;
  for (let i = G.shocks.length - 1; i >= 0; i--) {
    const sh = G.shocks[i]; sh.t += dt * fxRate();
    if (sh.t > 0.35) { G.shocks.splice(i, 1); continue; }
    if (m >= 3) continue;
    const p = toScreen(sh.x, sh.y, sh.z); if (!p) continue;
    const d = Math.max(3, p[2]);
    shockU.set([p[0], p[1], (sh.t * 90) / (d * tf), sh.k * (1 - sh.t / 0.35) * Math.min(1, 40 / d)], m++ * 4);
  }
  G.suppress = Math.max(0, G.suppress - dt * 0.55);
}

// ---- ambient life: bird flocks circling the treetops (scatter at gunfire), leaves drifting from broadleaf trees ----
const birds = { flocks: [], m: mat4.create(), w: mat4.create() };
function initBirds() {
  const rnd = seededRng((map.seed ^ 0x51ed) >>> 0);
  birds.flocks = [];
  for (let i = 0; i < 3; i++) {
    const cx = (rnd() - 0.5) * 300, cz = (rnd() - 0.5) * 300;
    const f = { cx, cz, hx: cx, hz: cz, alt: 22 + rnd() * 12, r: 14 + rnd() * 10, dir: rnd() < 0.5 ? -1 : 1, fleeT: 0, vx: 0, vz: 0, vy: 0, oy: 0, birds: [] };
    for (let k = 0; k < 7 + Math.floor(rnd() * 5); k++) f.birds.push({ a: rnd() * 6.283, dr: (rnd() - 0.5) * 6, dy: (rnd() - 0.5) * 4, ph: rnd() * 6.283, sp: 0.85 + rnd() * 0.3 });
    birds.flocks.push(f);
  }
}
function scareBirds(x, z, r = 70) {
  for (const f of birds.flocks) {
    const d = Math.hypot(f.cx - x, f.cz - z);
    if (d > r || f.fleeT > 0) continue;
    const l = d || 1; f.fleeT = 9 + Math.random() * 6;
    f.vx = ((f.cx - x) / l) * 14; f.vz = ((f.cz - z) / l) * 14; f.vy = 4;
  }
}
const BIRD_COL = [0.05, 0.05, 0.055];
function updateBirds(dt, eye) {
  if (!birds.flocks.length) initBirds();
  for (const f of birds.flocks) {
    if (f.fleeT > 0) { f.fleeT -= dt; f.cx += f.vx * dt; f.cz += f.vz * dt; f.oy += f.vy * dt; f.vy *= 1 - dt * 0.3; }
    else { f.cx += (f.hx - f.cx) * dt * 0.05; f.cz += (f.hz - f.cz) * dt * 0.05; f.oy *= 1 - dt * 0.1; }   // drift home, settle lower
    if (Math.hypot(f.cx - eye[0], f.cz - eye[2]) > 260) continue;
    const g = Math.max(map.heightAt(f.cx, f.cz), 0) + f.alt + f.oy, flee = f.fleeT > 0;
    // out of view: not drawn at all (shadows from 20-30 m up aren't worth it; they had been drawn in both passes
    // wherever the camera looked) - still flown, so a flock doesn't freeze while no one looks
    const out = writerFor(f.cx, g, f.cz, f.r + 8) === dyn ? dyn : null;
    for (const b of f.birds) {
      b.a += dt * f.dir * (flee ? 1.6 : 0.55) * b.sp;
      const r = f.r + b.dr, x = f.cx + Math.cos(b.a) * r, z = f.cz + Math.sin(b.a) * r, y = g + b.dy + Math.sin(G.time * 0.7 + b.ph) * 1.2;
      const yaw = Math.atan2(Math.sin(b.a) * f.dir, Math.cos(b.a) * f.dir) ;   // tangent to the circle
      mat4.compose(birds.m, x, y, z, yaw, 0, f.dir * -0.25, 1, 1, 1);
      if (!out) continue;
      out.box(birds.m, 0, 0, 0, 0.09, 0.07, 0.3, BIRD_COL, MAT.CLOTH);
      const flap = Math.sin(G.time * (flee ? 16 : 9) * b.sp + b.ph) * (flee ? 0.9 : 0.6);
      for (const sd of [-1, 1]) {
        mat4.compose(birds.w, x, y, z, yaw, 0, f.dir * -0.25 + sd * flap, 1, 1, 1);
        out.box(birds.w, sd * 0.2, 0, 0.02, 0.34, 0.015, 0.13, BIRD_COL, MAT.CLOTH);
      }
    }
  }
}
// ---- furniture gets bumped: soldiers walking into a chair, table or bed shove it a little (client-side, visual) ----
const FURN = { chair: [0.22, 0.22, 1.0], table: [0.65, 0.38, 0.45], bed: [0.48, 1.0, 0.15], armchair: [0.45, 0.43, 0.35], sofa: [0.95, 0.43, 0.12], crate: [0.31, 0.31, 0.3] };   // half extents x/z, how easily it moves
let furniture = null;
const furnMovers = [], furnQ = [];
function nudgeFurniture(dt, eye) {
  if (!furniture) furniture = map.props.filter((p) => FURN[p.t]);
  const movers = furnMovers;
  movers.length = 0;
  if (G.alive && G.pred.veh < 0) movers.push(G.pred);
  for (const p of G.remote.values()) if (p.alive && p.veh < 0 && (p.x - eye[0]) ** 2 + (p.z - eye[2]) ** 2 < 625) movers.push(p);
  const moved = propsMoved; moved.length = 0;
  if (!movers.length) return;
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;   // (the ground they stand on: most pieces are nowhere near it)
  for (const s of movers) { if (s.x < x0) x0 = s.x; if (s.x > x1) x1 = s.x; if (s.z < z0) z0 = s.z; if (s.z > z1) z1 = s.z; }
  x0 -= 2.5; x1 += 2.5; z0 -= 2.5; z1 += 2.5;
  for (const f of furniture) {
    if (f.x < x0 || f.x > x1 || f.z < z0 || f.z > z1) continue;
    const F = FURN[f.t], hx = F[0], hz = F[1], give = F[2];
    for (const s of movers) {
      if (Math.abs(s.y - f.y) > 1.2 || Math.abs(s.x - f.x) > 2.5 || Math.abs(s.z - f.z) > 2.5) continue;
      // soldier circle vs the piece's footprint, in the piece's frame
      const c = Math.cos(f.yaw), sn = Math.sin(f.yaw), dx = s.x - f.x, dz = s.z - f.z;
      const lx = dx * c - dz * sn, lz = dx * sn + dz * c;
      const qx = clamp(lx, -hx, hx), qz = clamp(lz, -hz, hz), ex = lx - qx, ez = lz - qz, d = Math.hypot(ex, ez), R = PLAYER.radius;
      if (d >= R || d < 1e-5) continue;
      const pen = Math.min(0.05, (R - d) * give), nx = -ex / d, nz = -ez / d;   // push away from the soldier
      const wx = nx * c + nz * sn, wz = -nx * sn + nz * c;
      const tx = f.x + wx * pen, tz = f.z + wz * pen;
      const ext = Math.max(hx, hz) * 0.7;
      let wall = false;
      for (const b of map.queryBoxes(tx - ext, f.y + 0.3, tz - ext, tx + ext, f.y + 1.0, tz + ext, furnQ)) if (b.kind === KIND.WALL || b.kind === KIND.PROP) { wall = true; break; }
      if (wall) continue;   // never through walls
      f.x = tx; f.z = tz;
      f.yaw += (qx * nz - qz * nx) * pen * 0.6 / Math.max(hx, hz);            // off-centre bumps turn it a little
      if (!moved.includes(f)) moved.push(f);
    }
  }
  if (moved.length) renderer.patchProps(moved);   // (only the pieces bumped, and their part of the cached shadow map)
}

// ---- telephone wires: sagging spans that sway in the wind, whip under a helicopter's downwash and swing from blasts ----
const wireKicks = [], wireHelis = [];   // { x, z, t, k } recent explosions
let wireSpans = null;
const wireM = mat4.create(), WIRE_COL = [0.05, 0.05, 0.05], GUY_STAKE = [0.22, 0.2, 0.18];
function drawWires(dt, eye) {
  if (!wireSpans) {
    // map.powerSpans: pole to pole, pole to a house's eaves, house to house; each end held up by a box (the pole's
    // collider, the wall block the insulator is fixed to) and gone with it
    // what doesn't change is worked out once a span (its middle, length, sag, the line across it, each wire's ends);
    // it had been again every frame for hundreds of spans
    wireSpans = (map.powerSpans || []).map((sp) => {
      const a = sp.a, b = sp.b, span = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1e-3, ends = [];
      for (let side = -1; side <= 1; side += 2) {   // two wires, spread by each end's crossarm (0.55 m) or wall insulators
        const sa = side * (a[4] ?? 0.55), sb = side * (b[4] ?? 0.55);
        ends.push([a[0] + Math.cos(a[3]) * sa, a[1] + 0.17, a[2] - Math.sin(a[3]) * sa, b[0] + Math.cos(b[3]) * sb, b[1] + 0.17, b[2] - Math.sin(b[3]) * sb]);
      }
      return { a, b, boxes: sp.boxes, ph: Math.random() * 6.28, kick: 0, cable: !!sp.cable, guy: !!sp.guy,
        mx: (a[0] + b[0]) / 2, my: (a[1] + b[1]) / 2, mz: (a[2] + b[2]) / 2, span, sag: span * 0.035, nx: -(b[2] - a[2]) / span, nz: (b[0] - a[0]) / span, ends };
    });
  }
  for (let i = wireKicks.length - 1; i >= 0; i--) if ((wireKicks[i].t += dt) > 0.2) wireKicks.splice(i, 1);
  const wind = (G.env.windSpeed || 0) * (0.5 + G.env.rain * 0.8);
  wireHelis.length = 0;   // helicopters with their rotors up to speed (their downwash shakes the wires), once a frame
  for (const v of G.vehicles.values()) if (isHeli(v.type) && v.rotorSpeed > 10) wireHelis.push(v);
  const reach = 170 * cpu.c.dressK, reach2 = reach * reach;
  // the cable cars' haul cables are taut and still: drawn once and kept (still: culled to the view instance by
  // instance and cast into the cached shadow), made again only when one of their ends goes or comes back
  let cableKey = 0, cables = 0;
  for (let i = 0; i < wireSpans.length; i++) { const sp = wireSpans[i]; if (sp.cable) { cables++; if (G.visAlive[sp.boxes[0]] && G.visAlive[sp.boxes[1]]) cableKey += i + 1; } }
  if (cables) cachedDraw('wires.cable', cableKey, dyn, (w) => {
    for (const sp of wireSpans) {
      if (!sp.cable || !G.visAlive[sp.boxes[0]] || !G.visAlive[sp.boxes[1]]) continue;
      for (let j = 0; j < 2; j++) {
        const E = sp.ends[j], x0 = E[0], y0 = E[1], z0 = E[2], x1 = E[3], y1 = E[4], z1 = E[5];
        let px = x0, py = y0, pz = z0;
        for (let k = 1; k <= 8; k++) {
          const t = k / 8, shape = 4 * t * (1 - t), cx = x0 + (x1 - x0) * t, cy = y0 + (y1 - y0) * t - sp.sag * shape, cz = z0 + (z1 - z0) * t;
          w.rod((cx + px) / 2, (cy + py) / 2, (cz + pz) / 2, cx - px, cy - py, cz - pz, 0.04, WIRE_COL, MAT.METAL);
          px = cx; py = cy; pz = cz;
        }
      }
    }
  }, true);
  for (const sp of wireSpans) {
    if (sp.cable || !G.visAlive[sp.boxes[0]] || !G.visAlive[sp.boxes[1]]) continue;   // a felled pole or a shot-away wall drops its spans (the cables: above)
    const mx = sp.mx, mz = sp.mz, ex = mx - eye[0], ez = mz - eye[2];
    if (ex * ex + ez * ez > (sp.cable ? 420 * 420 : reach2)) continue;   // the cable car's haul cables carry far
    if (sp.guy) {   // a line's end: one taut guy wire from under the crossarm to its stake (both held by the pole)
      const out = writerFor(mx, sp.my, mz, 5); if (!out) continue;
      const dx = sp.b[0] - sp.a[0], dy = sp.b[1] - sp.a[1], dz = sp.b[2] - sp.a[2];
      out.rod(mx, sp.my, mz, dx, dy, dz, 0.014, WIRE_COL, MAT.METAL);
      mat4.compose(wireM, sp.b[0], sp.b[1] + 0.06, sp.b[2], Math.atan2(-dx, -dz), 0, 0, 1, 1, 1);   // the stake's head
      out.box(wireM, 0, 0, 0, 0.09, 0.12, 0.09, GUY_STAKE, MAT.METAL);
      continue;
    }
    for (const k of wireKicks) { const dx = k.x - mx, dz = k.z - mz, d2 = dx * dx + dz * dz; if (d2 < 2025) sp.kick = Math.max(sp.kick, k.k * (1 - Math.sqrt(d2) / 45)); }
    let heli = 0;
    for (const v of wireHelis) { const dx = v.x - mx, dz = v.z - mz, d2 = dx * dx + dz * dz, alt = v.y - sp.a[1]; if (d2 < 900 && alt < 25) heli = Math.max(heli, (1 - Math.sqrt(d2) / 30) * (1 - Math.max(0, alt) / 25)); }
    sp.kick *= Math.exp(-dt * 0.9);
    const amp = sp.cable ? 0 : 0.012 * wind + heli * 0.6 + sp.kick * 0.9;   // (the haul cables are taut under their cabins)
    const sag = sp.sag, nx = sp.nx, nz = sp.nz, r = sp.cable ? 0.04 : 0.018;
    // out of view: none (near ones still cast their shadows); each segment written straight from its direction (rod)
    const out = writerFor(mx, sp.my, mz, sp.span / 2 + 1); if (!out) continue;
    const sw2 = amp ? Math.sin(G.time * 3.1 + sp.ph * 2) * amp * 0.25 : 0;   // (the faster sway, the same on both wires)
    for (let w = 0; w < 2; w++) {
      const side = w ? 1 : -1;
      const swing = amp ? Math.sin(G.time * (1.2 + heli * 6) + sp.ph + side) * amp + sw2 : 0, drop = sag + Math.abs(swing) * 0.3;
      out.wire(sp.ends[w], nx * swing, drop, nz * swing, 8, r, WIRE_COL, MAT.METAL);
    }
  }
}

// ---- the oil fields (desert; map.oils), from the Blender models (tools/blender/landmarks/oil.py; colours on their sheet):
// derricks, storage tanks, pumpjacks working their wells - the walking beam rocks on its samson post, driven by the
// turning cranks through the pitman arms (the beam's angle solved so the arms keep their length), and the horsehead
// lifts the polished rod - and the pipe network: straight runs joined by elbows, a tee where each branch meets the
// header, flanges, a valve on each branch, support stands under the pipe where it clears the ground
const oilM = mat4.create(), oilB = mat4.create(), oilC = mat4.create(), pipeM = new Float32Array(16);
const PJ_DARK = [0.2, 0.2, 0.19], PIPE_COL = [0.42, 0.4, 0.36];
// a matrix from basis vectors (columns X, Y, Z) and an origin
function basis(out, X, Y, Z, T) {
  out[0] = X[0]; out[1] = X[1]; out[2] = X[2]; out[3] = 0; out[4] = Y[0]; out[5] = Y[1]; out[6] = Y[2]; out[7] = 0;
  out[8] = Z[0]; out[9] = Z[1]; out[10] = Z[2]; out[11] = 0; out[12] = T[0]; out[13] = T[1]; out[14] = T[2]; out[15] = 1;
  return out;
}
const scale3 = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
// a frame whose Z runs along d (any X square to it)
function along(d) { const Z = unit3(d), ref = Math.abs(Z[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], X = unit3(cross3(ref, Z)); return [X, cross3(Z, X), Z]; }
const RD_X = [0, 0, 0], RD_Y = [0, 0, 0], RD_Z = [0, 0, 0], RD_T = [0, 0, 0];
function rod(a, b, r, col, mat = MAT.METAL, wear = 0) {   // a cylinder from a to b (wear: MAT.PAINT's)
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], L = Math.hypot(dx, dy, dz);
  if (L < 1e-3) return;
  // along(d), in scratch vectors: the pumpjacks' arms and the cable lines' rods call this every frame
  const zl = L || 1, zx = dx / zl, zy = dy / zl, zz = dz / zl;
  const up = Math.abs(zy) < 0.9, cx = up ? zz : 0, cy = up ? 0 : -zz, cz = up ? -zx : zy;   // cross(ref, Z): ref [0, 1, 0] or [1, 0, 0]
  const xl = Math.hypot(cx, cy, cz) || 1, xx = cx / xl, xy = cy / xl, xz = cz / xl;
  RD_X[0] = xx; RD_X[1] = xy; RD_X[2] = xz; RD_Z[0] = zx; RD_Z[1] = zy; RD_Z[2] = zz;
  RD_Y[0] = zy * xz - zz * xy; RD_Y[1] = zz * xx - zx * xz; RD_Y[2] = zx * xy - zy * xx;
  RD_T[0] = (a[0] + b[0]) / 2; RD_T[1] = (a[1] + b[1]) / 2; RD_T[2] = (a[2] + b[2]) / 2;
  basis(pipeM, RD_X, RD_Y, RD_Z, RD_T);
  dyn.box(pipeM, 0, 0, 0, r * 2, r * 2, L, col, mat, SHAPE.CYL, 0, 0, wear);
}
function fitting(mesh, X, Z, T, sy = 1) {   // a pipe fitting with its local Z along Z and X along X
  const Y = cross3(Z, X);
  basis(pipeM, X, [Y[0] * sy, Y[1] * sy, Y[2] * sy], Z, T);
  dyn.box(pipeM, 0, 0, 0, 1, 1, 1, BAKED, MAT.CONCRETE, mesh);
}
// The pipes' colliders (shared/map.js pipeBoxes): a stretch in pieces of at most PIPE.piece along it (a sloping
// one's boxes hold its rise), a riser in one. Per path and stretch, its pieces as intervals [s0, s1] along it from its
// first point (worked out once a map); where one is gone (a rocket, a shell, a tank driven through) the pipe is drawn
// with a gap there, torn at the ends. (every oil field's pipes in one list: pipeBase is where each field's first pipe is in it)
let pipeSegs = null, pipeIds = null, pipeBase = null;
function pipePieces() {
  if (pipeSegs) return pipeSegs;
  pipeSegs = []; pipeIds = []; pipeBase = new Map();
  const R = PIPE.r + 0.04, all = map.boxes.filter((bx) => bx.surface === 'pipe' && bx.rocketOnly);   // (standing or not: map.queryBoxes sees only the standing)
  for (const O of map.oils) pipeBase.set(O, pipeSegs.length);
  for (const pp of map.oils.flatMap((O) => O.pipes)) {
    const P = pp.pts, segs = [];
    for (let i = 1; i < P.length; i++) {
      const a = P[i - 1], b = P[i], ax = Math.abs(b[0] - a[0]) > 1e-6 ? 0 : Math.abs(b[2] - a[2]) > 1e-6 ? 2 : 1, sg = b[ax] > a[ax] ? 1 : -1, L = Math.abs(b[ax] - a[ax]);
      const k3 = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) / (L || 1);   // (along the axis to along the pipe)
      const pcs = [];
      for (const bx of all) {
        if (bx.max[0] < Math.min(a[0], b[0]) - R - 1e-3 || bx.min[0] > Math.max(a[0], b[0]) + R + 1e-3 || bx.max[2] < Math.min(a[2], b[2]) - R - 1e-3 || bx.min[2] > Math.max(a[2], b[2]) + R + 1e-3 || bx.max[1] < Math.min(a[1], b[1]) - R - 1e-3 || bx.min[1] > Math.max(a[1], b[1]) + R + 1e-3) continue;
        let on = true;   // its cross-section centred on this stretch's line (a sloping stretch's: its height there, give or take the end piece's overhang)
        for (let k = 0; k < 3; k++) {
          if (k === ax) continue;
          const c = (bx.min[k] + bx.max[k]) / 2;
          if (k === 1 && ax !== 1) { const u = ((bx.min[ax] + bx.max[ax]) / 2 - a[ax]) / (b[ax] - a[ax]); if (Math.abs(c - (a[1] + (b[1] - a[1]) * u)) > 0.1) on = false; }
          else if (Math.abs(c - a[k]) > 1e-3) on = false;
        }
        if (!on) continue;
        const u0 = (bx.min[ax] - a[ax]) * sg, u1 = (bx.max[ax] - a[ax]) * sg, s0 = Math.max(0, Math.min(u0, u1)), s1 = Math.min(L, Math.max(u0, u1));
        if (s1 - s0 > 0.05) { pcs.push({ id: bx.id, s0: s0 * k3, s1: s1 * k3 }); pipeIds.push(bx.id); }
      }
      pcs.sort((p, r) => p.s0 - r.s0);
      segs.push(pcs);
    }
    pipeSegs.push(segs);
  }
  pipeIds = [...new Set(pipeIds)];
  return pipeSegs;
}
// the export line carried on past the combat area to the land's far edge (visual only: nothing out there collides),
// as the map's own pipes are laid (shared/map.js pipeLine, pipeProfile): over the highest ground near each point,
// smoothed; then down into the ground at the end. null for a header that stops short of the
// edge (a field put down in the level editor without its export line).
const pipeOuts = new WeakMap();
function pipeOut(O) {
  if (pipeOuts.has(O)) return pipeOuts.get(O);
  let out = null;
  const H = O.pipes.find((p) => p.cap), P = H && H.pts, e = P && P[P.length - 1], f = P && P[P.length - 2];
  const dx = e ? e[0] - f[0] : 0, dz = e ? e[2] - f[2] : 0, dl = Math.hypot(dx, dz);
  if (e && dl > 0.5 && Math.max(Math.abs(e[0]), Math.abs(e[2])) > (map.playBound ?? map.half - 12) - 10) {
    const ux = dx / dl, uz = dz / dl, along = Math.abs(ux) > Math.abs(uz) ? e[0] * Math.sign(ux) : e[2] * Math.sign(uz);
    // to the refinery's inlet, where the desert's refinery stands at its end (shared/refinery.js), else on out past the skirt
    const inlet = map.refinery?.inlet && Math.abs(uz) > Math.abs(ux) && Math.abs(map.refinery.inlet[0] - e[0]) < 0.5 ? map.refinery.inlet : null;
    const far = inlet ? Math.abs(inlet[2]) : map.half + (map.skirt ? map.skirt.width - 8 : 0);
    const L = far - along;
    if (L > 6) {
      const n = Math.ceil(L / 3), du = L / n, at = (s) => [e[0] + ux * s, e[2] + uz * s], ys = [e[1]];
      for (let i = 1; i <= n; i++) {
        let g = WATER_LEVEL + 0.2;
        for (let s = (i - 1) * du; s <= Math.min(n, i + 1) * du + 1e-6; s += 0.5) { const [x, z] = at(s); g = Math.max(g, map.heightAt(x, z)); }
        ys.push(g + PIPE.lift);
      }
      const [xe, ze] = at(L); ys[n] = inlet ? inlet[1] : map.heightAt(xe, ze) - 1.5;   // (into the refinery's inlet; else into the ground, out where no one goes)
      pipeProfile(ys, ys.map((_, i) => i === 0 || i === n));
      out = { pts: [e.slice()] };
      for (let i = 1, k0 = 0; i < n; i++) {
        let keep = false;
        for (let j = k0 + 1; j <= i && !keep; j++) keep = Math.abs(ys[k0] + (ys[i + 1] - ys[k0]) * (j - k0) / (i + 1 - k0) - ys[j]) > 0.04;
        if (keep) { const [x, z] = at(i * du); out.pts.push([x, ys[i], z]); k0 = i; }
      }
      out.pts.push([xe, ys[n], ze]);
    }
  }
  pipeOuts.set(O, out);
  return out;
}
// which pipe pieces are gone, as a cache key for the pipework
function pipeKey() {
  if (!map.oils.length) return 0;
  pipePieces();
  let n = 0, h = 0;
  for (const id of pipeIds) if (!G.visAlive[id]) { n++; h = (h * 31 + id) >>> 0; }
  return n ? `${n}.${h}` : 0;
}
// is the stretch's pipe there at s along it (a stretch with no colliders - buried under a road - always is)
function pipeThere(pcs, s) {
  if (!pcs.length) return true;
  for (const p of pcs) if (s >= p.s0 - 1e-4 && s <= p.s1 + 1e-4) return !!G.visAlive[p.id];
  return true;
}
// the stretch's intervals still standing, as [from, to, torn at from, torn at to]
function pipeRuns(pcs, L) {
  if (!pcs.length || pcs.every((p) => G.visAlive[p.id])) return [[0, L, false, false]];
  const out = [];
  let cur = null;
  for (const p of pcs) {
    if (G.visAlive[p.id]) { if (cur) cur[1] = p.s1; else cur = [p === pcs[0] ? 0 : p.s0, p.s1, p !== pcs[0], false]; }
    else if (cur) { cur[3] = true; out.push(cur); cur = null; }
  }
  if (cur) { cur[1] = L; out.push(cur); }
  return out;
}
const PIPE_TORN = [0.1, 0.09, 0.08];
const NO_PIECES = [];
function drawPipes(O, eye, k) {
  const B = PIPE.bend, segs = pipePieces(), base = pipeBase.get(O), fm = (name, p) => sm(name, structLod(p[0], p[2], eye, k));
  const H = O.pipes.find((p) => p.cap), ext = pipeOut(O), list = ext ? [...O.pipes, ext] : O.pipes;
  // a bend sharp enough for an elbow fitting (the 90-degree ones: a riser, a cut pipe's drop); a gentler change of
  // grade, as the pipes follow the ground, is a coupling sleeve over the joint
  const elbowAt = (P, j) => j > 0 && j < P.length - 1 && dot3(unit3(sub3(P[j], P[j - 1])), unit3(sub3(P[j + 1], P[j]))) < 0.5;
  list.forEach((pp, j) => {
    const P = pp.pts, n = P.length, S = pp === ext ? null : segs[base + j];
    for (let i = 1; i < n; i++) {
      const a = P[i - 1], b = P[i], d = unit3(sub3(b, a)), L = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), pcs = S ? S[i - 1] : NO_PIECES;
      if (Math.hypot((a[0] + b[0]) / 2 - eye[0], (a[2] + b[2]) / 2 - eye[2]) > 260 + L / 2) continue;
      const t0 = elbowAt(P, i - 1) ? B : 0, t1 = elbowAt(P, i) ? B : i === n - 1 && pp.tee ? 0.42 : 0, at = (s) => [a[0] + d[0] * s, a[1] + d[1] * s, a[2] + d[2] * s];
      for (const [r0, r1, torn0, torn1] of pipeRuns(pcs, L)) {   // the pipe, with a gap where a piece is gone
        const u0 = Math.max(t0, r0 + (torn0 ? 0.08 : 0)), u1 = Math.min(L - t1, r1 - (torn1 ? 0.08 : 0));
        if (u1 - u0 < 0.05) continue;
        rod(at(u0), at(u1), PIPE.r, PIPE_COL);
        if (torn0) rod(at(u0 - 0.05), at(u0 + 0.04), PIPE.r + 0.015, PIPE_TORN);   // the torn end, blackened
        if (torn1) rod(at(u1 - 0.04), at(u1 + 0.05), PIPE.r + 0.015, PIPE_TORN);
      }
      // flanges every 6 m; support stands every 4 m along runs out of the ground (upright, whatever the grade); a valve near the header
      const X0 = Math.abs(d[1]) > 0.5 ? [1, 0, 0] : [0, 1, 0];
      for (let s = 6; s < L - 2; s += 6) if (pipeThere(pcs, s)) { const q = at(s); fitting(fm('oil_flange', q), unit3(cross3(X0, d)), d, q); }
      if (Math.abs(d[1]) < 0.5) {
        const dh = unit3([d[0], 0, d[2]]), side = [dh[2], 0, -dh[0]];   // (so the fittings' Y - bonnets, stands - points up)
        for (let s = t0 + 1.2; s < L - t1 - 0.6; s += 4) {
          const q = at(s), g = map.heightAt(q[0], q[2]), h = q[1] - PIPE.r - g;
          if (h > 0.12 && pipeThere(pcs, s)) fitting(fm('oil_support', q), side, dh, [q[0], g - 0.05, q[2]], h + 0.05);
        }
        if (pp.tee && i === n - 1 && L > 3.2 && pipeThere(pcs, L - 1.7)) { const q = at(L - 1.7); fitting(fm('oil_valve', q), side, dh, q); }
      }
    }
    for (let j = 1; j < n - 1; j++) {   // the elbows and couplings (gone with both pieces that meet there)
      if (Math.hypot(P[j][0] - eye[0], P[j][2] - eye[2]) > 260) continue;
      const d1 = unit3(sub3(P[j], P[j - 1])), d2 = unit3(sub3(P[j + 1], P[j]));
      const Lj = Math.hypot(P[j][0] - P[j - 1][0], P[j][1] - P[j - 1][1], P[j][2] - P[j - 1][2]);
      if (S && !pipeThere(S[j - 1], Lj) && !pipeThere(S[j], 0)) continue;
      if (elbowAt(P, j)) { fitting(fm('oil_elbow', P[j]), d2, d1, P[j]); continue; }
      const m = unit3([d1[0] + d2[0], d1[1] + d2[1], d1[2] + d2[2]]), q = P[j];
      rod([q[0] - m[0] * 0.13, q[1] - m[1] * 0.13, q[2] - m[2] * 0.13], [q[0] + m[0] * 0.13, q[1] + m[1] * 0.13, q[2] + m[2] * 0.13], PIPE.r + 0.028, PIPE_COL);
    }
    if (pp === ext) return;
    const e = P[n - 1], f = P[n - 2], out = unit3(sub3(f, e));
    if (pp.tee) {   // the branch meets the header, along the header's grade there
      let hz = [0, 0, 1];
      for (let i = 1; H && i < H.pts.length; i++) { const p0 = H.pts[i - 1], p1 = H.pts[i]; if ((e[2] - p0[2]) * (e[2] - p1[2]) <= 0 && Math.abs(p1[2] - p0[2]) > 1e-6) { hz = unit3(sub3(p1, p0)); break; } }
      const ox = unit3(sub3(out, scale3(hz, dot3(out, hz))));
      fitting(fm('oil_tee', e), ox, hz, e);
    }
    const s0 = P[0], s1 = P[1], din = unit3(sub3(s1, s0)), Xs = Math.abs(din[1]) > 0.5 ? [1, 0, 0] : [0, 1, 0];
    if (!pipeThere(S[0], 0)) return;
    fitting(fm('oil_flange', s0), unit3(cross3(Xs, din)), din, s0);
    if (pp.cap) rod([s0[0] - din[0] * 0.05, s0[1] - din[1] * 0.05, s0[2] - din[2] * 0.05], [s0[0] + din[0] * 0.03, s0[1] + din[1] * 0.03, s0[2] + din[2] * 0.03], PIPE.r + 0.08, PIPE_COL);   // blind flange
  });
}
// a pipe piece breaks: torn steel thrown off, a spurt of black crude, sparks and a clang; blown apart by a blast
// (not run over), the spilt oil may catch and smoke a while
function pipeBurst(b, v = null, fire = false) {
  const x = (b.min[0] + b.max[0]) / 2, y = (b.min[1] + b.max[1]) / 2, z = (b.min[2] + b.max[2]) / 2;
  const vx = v ? v.vx || 0 : 0, vz = v ? v.vz || 0 : 0;
  for (let k = 0; k < 4; k++) {
    const u = Math.random(), px = b.min[0] + (b.max[0] - b.min[0]) * u, pz = b.min[2] + (b.max[2] - b.min[2]) * u;
    fx.chunk(px, y, pz, vx * 0.5 + (Math.random() - 0.5) * 4, 1.5 + Math.random() * 3, vz * 0.5 + (Math.random() - 0.5) * 4, 0.3, 0.3, 0.5 + Math.random() * 0.7, PIPE_COL, MAT.METAL, 8 + Math.random() * 4);
  }
  fx.impact(x, y, z, 0, 1, 0, 2, [0.06, 0.05, 0.04]);   // crude
  fx.impact(x, y, z, 0, 1, 0, 2, [0.1, 0.09, 0.07], SURFACE.METAL);
  audio.impact([x, y, z], 2, SURFACE.METAL);
  if (fire && map.heightAt(x, z) > WATER_LEVEL + 0.1) addPlume(x, map.heightAt(x, z) + 0.2, z, 20 + Math.random() * 20, 0.45);
}
// The walking beam's angle for a crank angle: the one that keeps the pitman arms their length. A pumpjack's frame turns
// and moves its cranks, pivot and arms alike, so it's the same for every one: solved once (the bisection it had run on
// every pumpjack every frame, ~38 matrices and points apiece) for PJ_STEPS crank angles, and read between them
const PJ_STEPS = 256, PJ_SIDE = [-0.62, 0.62], PJ_PINS = [[0, 0, 0], [0, 0, 0]], PJ_V = [0, 0, 0], PJ_HEAD = [0, 0, 0], PJ_ROD = [0.66, 0.66, 0.64];
const xformTo = (o, m, x, y, z) => { o[0] = m[0] * x + m[4] * y + m[8] * z + m[12]; o[1] = m[1] * x + m[5] * y + m[9] * z + m[13]; o[2] = m[2] * x + m[6] * y + m[10] * z + m[14]; return o; };
let pjBeam = null;
function solveBeam(ang) {
  const M0 = mat4.create(), C = mat4.create(), B = mat4.create();
  mat4.compose(M0, 0, 0, 0, 0, 0, 0, 1, 1, 1);
  mat4.compose(C, ...xformPt(M0, 0.62, 0.95, -1.9), 0, ang, 0, 1, 1, 1);
  const pin = xformPt(C, 0.06, 0, -0.85), piv = xformPt(M0, 0, 3.35, 0);
  const f = (th) => { mat4.compose(B, piv[0], piv[1], piv[2], 0, th, 0, 1, 1, 1); const e = xformPt(B, 0.62, -0.18, -2.15); return Math.hypot(e[0] - pin[0], e[1] - pin[1], e[2] - pin[2]) - 2.2; };
  let lo = -0.55, hi = 0.55, th = 0;
  if (f(lo) * f(hi) < 0) { for (let it = 0; it < 18; it++) { th = (lo + hi) / 2; if (f(lo) * f(th) <= 0) hi = th; else lo = th; } }
  return th;
}
function pumpBeam(ang) {
  if (!pjBeam) { pjBeam = new Float32Array(PJ_STEPS + 1); for (let i = 0; i <= PJ_STEPS; i++) pjBeam[i] = solveBeam((i / PJ_STEPS) * Math.PI * 2); }
  let u = (ang / (Math.PI * 2)) % 1; if (u < 0) u += 1;
  u *= PJ_STEPS; const i = Math.min(PJ_STEPS - 1, Math.floor(u)), t = u - i;
  return pjBeam[i] + (pjBeam[i + 1] - pjBeam[i]) * t;
}
// a pitman arm from its crank's pin to the equaliser's (the mesh along +Z from the pin, its X the pumpjack's: oilM)
function pitman(a, b, mesh) {
  let zx = b[0] - a[0], zy = b[1] - a[1], zz = b[2] - a[2]; const l = Math.hypot(zx, zy, zz) || 1; zx /= l; zy /= l; zz /= l;
  let yx = zy * oilM[2] - zz * oilM[1], yy = zz * oilM[0] - zx * oilM[2], yz = zx * oilM[1] - zy * oilM[0]; const m = Math.hypot(yx, yy, yz) || 1; yx /= m; yy /= m; yz /= m;
  RD_X[0] = yy * zz - yz * zy; RD_X[1] = yz * zx - yx * zz; RD_X[2] = yx * zy - yy * zx;
  RD_Y[0] = yx; RD_Y[1] = yy; RD_Y[2] = yz; RD_Z[0] = zx; RD_Z[1] = zy; RD_Z[2] = zz;
  basis(pipeM, RD_X, RD_Y, RD_Z, a);
  dyn.box(pipeM, 0, 0, 0, 1, 1, 1, BAKED, MAT.CONCRETE, mesh);
}
function drawOil(eye) {
  if (!map.oils.length || MESH.oil_derrick === undefined) return;   // (until the models are in)
  const k = structK();
  for (let i = 0; i < map.oils.length; i++) {
    const O = map.oils[i], of = map.flags.find((f) => f.id === O.flag) || map.flags[0];   // (the field lies round its flag: within 150 m)
    cachedDraw('oil' + i, `${eyeCell(eye)}|${k}|${cratersNear(of.x, of.z, 150)}|${pipeKey()}`, dyn, () => drawOilStill(O, eye, k), true);   // derricks, tanks, pumpjack frames, pipework (its stands reach the ground: again after a crater; and when a pipe piece goes)
    for (const pj of O.pumps) {   // the pumpjacks' moving parts
      if (Math.hypot(pj.x - eye[0], pj.z - eye[2]) > 380) continue;
      const ang = G.time * 1.15 + pj.ph, lod = structLod(pj.x, pj.z, eye, k);
      mat4.compose(oilM, pj.x, pj.y, pj.z, pj.yaw, 0, 0, 1, 1, 1);
      // the cranks turn; the beam's angle is the one that keeps the pitman arms their length (pumpBeam)
      for (let n = 0; n < 2; n++) {
        const c = xformTo(PJ_V, oilM, PJ_SIDE[n], 0.95, -1.9);
        mat4.compose(oilC, c[0], c[1], c[2], pj.yaw, ang, 0, 1, 1, 1);
        dyn.box(oilC, 0, 0, 0, 1, 1, 1, BAKED, MAT.CONCRETE, sm('oil_crank', lod));
        xformTo(PJ_PINS[n], oilC, 0.06, 0, -0.85);
      }
      const piv = xformTo(PJ_V, oilM, 0, 3.35, 0);
      mat4.compose(oilB, piv[0], piv[1], piv[2], pj.yaw, pumpBeam(ang), 0, 1, 1, 1);
      dyn.box(oilB, 0, 0, 0, 1, 1, 1, BAKED, MAT.CONCRETE, sm('oil_beam', lod));
      for (let n = 0; n < 2; n++) pitman(PJ_PINS[n], xformTo(PJ_V, oilB, PJ_SIDE[n], -0.18, -2.15), sm('oil_pitman', lod));
      // the bridle hangs plumb where the horsehead's arc is level with the bearing (its radius reaches to over the
      // well); the carrier bar under it goes up and down with the head, the polished rod from it into the well
      const bar = 2.2 + 0.79 * (xformTo(PJ_HEAD, oilB, 0, 0, 2.4)[1] - pj.y - 3.35);
      for (let n = lod === 0 ? -1 : 0; n < 2; n += 2) rod(xformTo(PJ_HEAD, oilM, n * 0.055, 3.35, 2.4), xformTo(PJ_V, oilM, n * 0.055, bar, 2.4), lod === 0 ? 0.017 : 0.03, PJ_DARK);
      if (lod === 0) dyn.box(oilM, 0, bar, 2.4, 0.2, 0.06, 0.08, PJ_DARK, MAT.METAL);
      rod(xformTo(PJ_HEAD, oilM, 0, bar, 2.4), xformTo(PJ_V, oilM, 0, 1.25, 2.4), 0.022, PJ_ROD);
    }
  }
}
// what of the oil field stands still, within each piece's draw distance from `eye`
function drawOilStill(O, eye, k) {
  for (const d of O.derricks) {
    if (Math.hypot(d.x - eye[0], d.z - eye[2]) > 600) continue;
    const lod = structLod(d.x, d.z, eye, k);
    mat4.compose(oilM, d.x, d.y, d.z, 0, 0, 0, 1, 1, 1);
    dyn.box(oilM, 0, 0, 0, 1, 1, 1, BAKED, MAT.CONCRETE, sm('oil_derrick', lod));
  }
  for (const t of O.tanks) {
    if (Math.hypot(t.x - eye[0], t.z - eye[2]) > 520) continue;
    const lod = structLod(t.x, t.z, eye, k);
    mat4.compose(oilM, t.x, t.y + 0.2, t.z, 0, 0, 0, 1, 1, 1);
    dyn.box(oilM, 0, 0, 0, 1, 1, 1, BAKED, MAT.CONCRETE, sm('oil_tank', lod));
  }
  for (const pj of O.pumps) {
    if (Math.hypot(pj.x - eye[0], pj.z - eye[2]) > 380) continue;
    const lod = structLod(pj.x, pj.z, eye, k);
    mat4.compose(oilM, pj.x, pj.y, pj.z, pj.yaw, 0, 0, 1, 1, 1);
    dyn.box(oilM, 0, 0, 0, 1, 1, 1, BAKED, MAT.CONCRETE, sm('oil_pump', lod));
  }
  drawPipes(O, eye, k);
}

// ---- the radar stations (desert; map.radars): the radome - a white geodesic-panelled sphere on its tower - and the
// search radar's open antenna turning on its mast (a curved lattice reflector with its feed horn), a red beacon on top
const radM = mat4.create();
// (all of it on one texture sheet: tools/blender/landmarks/radar.py)
function drawRadar(eye, lights) {
  if (!map.radars.length || MESH.radar_head === undefined) return;   // (until the models are in)
  const k = structK(), lit = renderer.E.night > 0.4;
  for (let i = 0; i < map.radars.length; i++) {
    const R = map.radars[i];
    cachedDraw('radar' + i, `${eyeCell(eye)}|${k}|${lit}`, dyn, () => drawRadarStill(R, eye, k, lit), true);   // tower, radome, mast, aerials
    // the beacon and the turning antenna: in view, or near enough to cast into it (writerFor)
    const D = R.dome, bw = D && Math.hypot(D.x - eye[0], D.z - eye[2]) < 700 && writerFor(D.x, D.y + D.r * 1.85, D.z, 1);
    if (bw) {
      const on = Math.sin(G.time * 3) > 0.4 ? 1 : 0.15;
      mat4.compose(radM, D.x, D.y + D.r * 1.85, D.z, 0, 0, 0, 1, 1, 1);
      bw.box(radM, 0, 0, 0, 0.3, 0.3, 0.3, [1.2 * on + 0.1, 0.08, 0.05], MAT.EMISSIVE);
    }
    const A = R.dish, aw = A && Math.hypot(A.x - eye[0], A.z - eye[2]) < 500 && writerFor(A.x, A.y, A.z, 4);
    if (aw) {
      mat4.compose(radM, A.x, A.y, A.z, G.time * 0.8 + A.ph, 0, 0, 1, 1, 1);   // the head and antenna turn together
      aw.box(radM, 0, 0, 0, 1, 1, 1, BAKED, MAT.CONCRETE, sm('radar_head', structLod(A.x, A.z, eye, k)));
    }
    if (lit && D && Math.hypot(D.x - eye[0], D.z - eye[2]) < 120) lights.push({ x: D.x, y: D.base + 2.5, z: D.z + 3.1, r: 8, cr: 1, cg: 0.86, cb: 0.62, i: 1.1 });   // (the lamp over its door)
  }
}
function drawRadarStill(R, eye, k, lit) {
  const D = R.dome, A = R.dish;
  if (D && Math.hypot(D.x - eye[0], D.z - eye[2]) < 700) {
    const lod = structLod(D.x, D.z, eye, k);
    mat4.compose(radM, D.x, D.base, D.z, 0, 0, 0, 1, 1, 1);
    dyn.box(radM, 0, 0, 0, 1, 1, 1, BAKED, MAT.CONCRETE, sm('radar_tower', lod));   // the shaft, its gallery, the dome
    if (MESH.radar_lamps !== undefined && lod < 2) dyn.box(radM, 0, 0, 0, 1, 1, 1, lit ? [1.6, 1.35, 0.95] : [0.5, 0.5, 0.47], lit ? MAT.EMISSIVE : MAT.GLASS, sm('radar_lamps', lod));
  }
  if (A && Math.hypot(A.x - eye[0], A.z - eye[2]) < 500) {
    mat4.compose(radM, A.x, A.base, A.z, 0, 0, 0, 1, 1, 1);
    dyn.box(radM, 0, 0, 0, 1, 1, 1, BAKED, MAT.CONCRETE, sm('radar_mast', structLod(A.x, A.z, eye, k)));
  }
  for (const a of R.aerials || []) {
    if (Math.hypot(a.x - eye[0], a.z - eye[2]) > 400) continue;
    mat4.compose(radM, a.x, a.g, a.z, 0, 0, 0, 1, a.h / 10, 1);
    dyn.box(radM, 0, 0, 0, 1, 1, 1, BAKED, MAT.CONCRETE, sm('radar_aerial', structLod(a.x, a.z, eye, k)));
  }
}

// ---- the railway along the front (shared/map.js RAIL; map.railways): ballast, sleepers and two rails along its line,
// on its decks over the gaps; where a piece of it is cut (a rocket, a shell, a mine: its box gone) a gap with the rails
// torn up at the ends. Carried on past the edge (map.skirt.rails) on the land as drawn. In stretches of RAIL.piece * 6 m,
// each cached (still) by its cuts and how near the eye is (sleepers within 260 m)
const RAIL_BALLAST = [0.4, 0.38, 0.35], RAIL_SLEEPER = [0.22, 0.17, 0.12], RAIL_STEEL = [0.34, 0.31, 0.28], RAIL_GAUGE = 0.72;
const rlM = mat4.create();
const RAIL_DECK = [0.49, 0.47, 0.42];   // (the deck's concrete: a LANDMARK box's own)
function railSeg(w, a, b, sleepers, torn, slab) {   // one stretch of track from point a to b ([x, y, z]); slab: on its deck
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], L = Math.hypot(dx, dz) || 1, yaw = Math.atan2(-dx, -dz), pitch = Math.atan2(dy, L);
  mat4.compose(rlM, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2, yaw, pitch, 0, 1, 1, 1);
  // the deck under it, turned along the line (its colliders, generateMap's slabs, stand along the axes and aren't drawn:
  // railDeck), a hair longer than the step so the joints close on a curve
  if (slab) w.box(rlM, 0, -0.51, 0, 2 * RAIL.half + 1.2, 0.78, L + 0.12, RAIL_DECK, MAT.CONCRETE);
  // (whole, its top 6 cm over the rails' line, so the sleepers sit in it - level with the ground as graded, they had
  // looked laid on the bare earth; cut, it's churned down level. Info 7.5: no moss on it)
  if (torn) w.box(rlM, 0, -0.22, 0, 3.2, 0.44, L + 0.05, [0.24, 0.22, 0.2], MAT.ROCK, undefined, 0, 0, 7.5);
  else { w.box(rlM, 0, -0.19, 0, 2.9, 0.5, L + 0.05, RAIL_BALLAST, MAT.ROCK, undefined, 0, 0, 7.5); w.box(rlM, 0, -0.24, 0, 3.6, 0.36, L + 0.05, RAIL_BALLAST, MAT.ROCK, undefined, 0, 0, 7.5); }
  if (torn) return;
  if (sleepers) for (let s = -L / 2 + 0.32; s < L / 2; s += 0.65) w.box(rlM, 0, 0.05, s, 2.4, 0.13, 0.22, RAIL_SLEEPER, MAT.WOOD);
  for (const sd of [-1, 1]) w.box(rlM, sd * RAIL_GAUGE, 0.18, 0, 0.08, 0.14, L + 0.02, RAIL_STEEL, MAT.METAL);
}
function railTorn(w, a, b, sd) {   // a rail torn up at a cut's edge: bent up and out of line
  const dx = b[0] - a[0], dz = b[2] - a[2], yaw = Math.atan2(-dx, -dz);
  mat4.compose(rlM, a[0], a[1], a[2], yaw + sd * 0.25, 0.35, 0, 1, 1, 1);
  for (const s of [-1, 1]) w.box(rlM, s * RAIL_GAUGE, 0.45, -0.9, 0.08, 0.14, 1.9, RAIL_STEEL, MAT.METAL);
}
function drawTrack(eye) {
  const RW = map.railways;
  if (!RW?.length || window.BF?.track === false) return;
  const alive = G.visAlive || map.alive, P = Math.round(RAIL.piece / RAIL.step), CH = P * 6;
  RW.forEach((rw, ri) => {
    const pts = rw.pts, n = pts.length;
    for (let c0 = 0; c0 < n - 1; c0 += CH) {
      const c1 = Math.min(n - 1, c0 + CH), m = pts[(c0 + c1) >> 1], d = Math.hypot(m[0] - eye[0], m[2] - eye[2]);
      if (d > 1500) continue;
      let cuts = '';
      for (let k = Math.floor(c0 / P); k * P < c1; k++) cuts += alive[rw.pieces[k]] ? '1' : '0';
      const near = d < 260;
      cachedDraw(`rail${ri}:${c0}`, `${map.hash || 'rail'}|${cuts}|${near ? 1 : 0}`, dyn, (ww) => {
        for (let i = c0; i < c1; i++) {
          const k = Math.floor(i / P), cut = !alive[rw.pieces[k]];
          railSeg(ww, pts[i], pts[i + 1], near, cut, rw.slab?.[i]);
          if (!cut) continue;
          if (i % P === 0 && k > 0 && alive[rw.pieces[k - 1]]) railTorn(ww, pts[i], pts[i + 1], 1);   // (torn up where the cut begins and ends)
          if (i % P === P - 1 && alive[rw.pieces[k + 1]]) railTorn(ww, pts[i + 1], pts[i], -1);
        }
      }, true);
    }
    // its buffer stops, where the train runs to (inside the combat line), and the line on out past the edge
    const stop = (map.playBound ?? map.half - 12) - RAIL.end;
    if (rw.stopsAt !== stop) { rw.stopsAt = stop; rw.stops = [pts.find((p) => p[2] > -stop), pts.findLast((p) => p[2] < stop)]; }   // (once a map: the line had been copied and reversed every frame to find them)
    for (const q of rw.stops) {
      if (!q || Math.hypot(q[0] - eye[0], q[2] - eye[2]) > 900) continue;
      mat4.compose(rlM, q[0], q[1], q[2], 0, 0, 0, 1, 1, 1);
      dyn.box(rlM, 0, 0.75, 0, 2.6, 0.7, 0.5, [0.45, 0.1, 0.08], MAT.PAINT, undefined, 0, 0, 0.4);
      dyn.box(rlM, 0, 0.35, 0, 2.2, 0.7, 1.0, [0.2, 0.19, 0.18], MAT.METAL);
    }
  });
  (map.skirt?.rails || []).forEach((r, ri) => {
    const m = r.pts[r.pts.length >> 1];
    if (Math.hypot(m[0] - eye[0], m[1] - eye[2]) > 1600) return;
    cachedDraw(`railOut${ri}`, map.hash || 'railout', dyn, (ww) => {
      for (let i = 0; i + 1 < r.pts.length; i++) {
        const [ax, az] = r.pts[i], [bx, bz] = r.pts[i + 1];
        railSeg(ww, [ax, map.heightAt(ax, az) + 0.1, az], [bx, map.heightAt(bx, bz) + 0.1, bz], false, false);
      }
    }, true);
  });
}
// ---- the farmsteads out in the land beyond the combat area (map.skirt.farms, shared/skirt.js): scenery only, no
// colliders - a house and often a barn, plain boxes under a pitched roof (flat, the desert's), seen from afar
const skM = mat4.create(), skR = mat4.create(), skT = mat4.create();
function drawSkirtFarms(eye) {
  const farms = map.skirt?.farms;
  if (!farms?.length) return;
  farms.forEach((f, i) => {
    if (Math.hypot(f.x - eye[0], f.z - eye[2]) > 1100) return;
    cachedDraw('skfarm' + i, map.hash || 'farm', dyn, () => drawSkirtFarm(f), true);
  });
}
function drawSkirtFarm(f) {
  const B = biome(map.biome), dry = !!B.terrain?.desert, alp = !!B.terrain?.alpine;
  const wall = dry ? [0.7, 0.56, 0.4] : alp ? [0.46, 0.33, 0.21] : [[0.8, 0.76, 0.68], [0.74, 0.68, 0.58], [0.78, 0.77, 0.73]][Math.floor(f.seed * 3)];
  const roof = alp ? [0.27, 0.27, 0.29] : [0.47, 0.22, 0.15], wm = dry ? MAT.ADOBE : alp ? MAT.TIMBER : MAT.PLASTER;
  const building = (ox, oz, L, D, H, col, mat, rcol, pitch) => {   // a block L along its ridge, D deep, H to the eaves
    mat4.compose(skM, f.x, f.y, f.z, f.yaw, 0, 0, 1, 1, 1);
    dyn.box(skM, ox, H / 2 - 0.4, oz, L, H + 0.8, D, col, mat, undefined, 0, 0, 1000 + f.y);   // (info: a kept-up house, its floor at f.y - the plaster shader's)
    if (dry) { dyn.box(skM, ox, H + 0.25, oz, L + 0.2, 0.5, D + 0.2, col, mat); return; }   // (a flat roof and its parapet)
    const over = alp ? 1.1 : 0.4, run = D / 2 + over, rise = Math.tan(pitch) * D / 2, slab = run / Math.cos(pitch);
    for (const side of [-1, 1]) {
      mat4.compose(skR, f.x, f.y, f.z, f.yaw, 0, 0, 1, 1, 1);
      const lx = ox, lz = oz + side * (D / 4 + over / 2), ly = H + rise / 2 - Math.tan(pitch) * over / 2;
      mat4.compose(skM, 0, 0, 0, 0, side * pitch, 0, 1, 1, 1);
      mat4.compose(skT, lx, ly, lz, 0, 0, 0, 1, 1, 1);
      mat4.multiply(skT, skR, skT); mat4.multiply(skT, skT, skM);   // (the house's place, the slab's, then its tilt)
      dyn.box(skT, 0, 0, 0, L + over * 2, 0.22, slab, rcol, MAT.ROOF);
    }
    mat4.compose(skM, f.x, f.y, f.z, f.yaw, 0, 0, 1, 1, 1);
    for (const side of [-1, 1]) dyn.box(skM, ox + side * (L / 2 - 0.02), H + rise / 2 - 0.05, oz, 0.1, rise, D * 0.55, col, mat);   // (gable ends, roughly)
  };
  building(0, 0, 10, 7, 5.2, wall, wm, roof, alp ? 0.42 : 0.62);
  if (alp) { mat4.compose(skM, f.x, f.y, f.z, f.yaw, 0, 0, 1, 1, 1); dyn.box(skM, 0, 0.7, 0, 10.3, 1.6, 7.3, [0.55, 0.53, 0.5], MAT.STONE); }   // (a chalet's stone storey)
  if (f.barn) building(15, -3, 13, 9, 6, dry ? [0.62, 0.5, 0.36] : [0.4, 0.21, 0.15], dry ? MAT.ADOBE : MAT.WOOD, dry ? wall : [0.3, 0.3, 0.32], 0.55);
}

// ---- the ruined forts (desert; map.forts): its round towers, gatehouses with their doors standing open, and the rock
// stairs up the walls, from the Blender models (the curtain walls are the destructible blocks, in adobe)
const fortM = mat4.create(), FORT_MUD = [0.62, 0.48, 0.33], FORT_WOOD = [0.24, 0.16, 0.1], FORT_DOOR = [0.34, 0.24, 0.15], FORT_IRON = [0.11, 0.1, 0.1], FORT_ROCK = [0.5, 0.41, 0.31];
// ---- a strike round's AA bunkers, dressed (shared/gen/base.js lays out their colliders: the pillbox, u 0..8 v 0..8, its
// gun pit u 9..15 v 1.5..7.5, in a frame of their own - map.base.bunkers: cx, cz, o a quarter turn each, y0 the floor).
// Drawn from primitives over them and cached still: the concrete's footing, formwork joints and the hoods over its firing
// slits, steel doors standing open, camouflage paint by the biome, a sandbag parapet and a camouflage net on the roof with
// a periscope, a radio mast, a searchlight and vents; the pit's sandbagged rim, duckboards, ready racks of shells, crates,
// spare barrels and spent cases. None of it is solid (the colliders are the server's): small, or flush on what is.
const bkR = mat4.create(), bkL = mat4.create(), bkT = mat4.create();
const BK = { concrete: [0.36, 0.355, 0.34], steel: [0.2, 0.22, 0.19], door: [0.25, 0.28, 0.2], bag: [0.47, 0.42, 0.31], bagDry: [0.6, 0.54, 0.4], net: [0.24, 0.27, 0.17], netB: [0.3, 0.26, 0.17],
  wood: [0.38, 0.3, 0.2], crate: [0.27, 0.3, 0.19], brass: [0.75, 0.58, 0.27], shell: [0.32, 0.34, 0.27], white: [0.78, 0.77, 0.72], red: [0.6, 0.08, 0.06], lamp: [1.6, 1.25, 0.7] };
function bunkerPaint() {   // camouflage by the land: winter whitewash, desert sand and ochre, else olive and brown
  const B = biome(map.biome);
  return B.snow ? [[0.74, 0.75, 0.74], [0.56, 0.57, 0.56]] : B.terrain?.desert || B.sand ? [[0.6, 0.5, 0.34], [0.45, 0.36, 0.24]] : [[0.3, 0.32, 0.21], [0.34, 0.27, 0.19]];
}
function drawBunkers(eye) {
  const list = map.base?.bunkers;
  if (!list) return;
  const night = renderer.E.night > 0.5 ? 1 : 0;
  list.forEach((b, i) => {
    const d = Math.hypot(b.cx - eye[0], b.cz - eye[2]);
    if (d > 900) return;
    const lod = d < 70 ? 0 : d < 240 ? 1 : 2;
    if (!writerFor(b.cx, b.y0 + 2, b.cz, b.kind === 'hill' ? 20 : b.kind === 'round' ? 16 : 14)) return;
    const sig = b.boxes ? targetSig(b, map) : '';   // (which of its blocks stand: bombs break it as a building, shared/gen/base.js)
    cachedDraw('bunker' + i, `${map.hash}|${lod}|${night}|${sig}`, dyn, (w) => writeBunker(w, b, lod, night), true);
  });
}
function drawTargets(eye) {
  const list = map.base?.targets;
  if (!list) return;
  const night = renderer.E.night > 0.5 ? 1 : 0, team = MAST_TEAM[map.base.team], t0 = performance.now() / 1000;
  list.forEach((t, i) => {
    const d = Math.hypot(t.x - eye[0], t.z - eye[2]);
    if (d > 1100) return;
    const lod = d < 80 ? 0 : d < 260 ? 1 : 2, w = writerFor(t.x, floorOf(t, map) + 5, t.z, Math.max(t.w, t.d) * 0.75 + 5);
    if (!w) return;
    cachedDraw('target' + i, `${map.hash}|${lod}|${night}|${targetSig(t, map)}`, dyn, (wr) => writeTarget(wr, t, { map, lod, night, team }), true);
    if (t.kind === 'radar' && d < 700) writeRadarHead(w, t, map, t0);
  });
}
// the pieces drawn over a bunker that's been bombed hang off its blocks (b.boxes; as a target's do, public/js/targets.js):
// a piece goes with any of them it's part of, and one resting on nothing standing (a roof's net, mast and periscope, a
// hood over a slit) with one under it. bunkerBlocks: the bunker's blocks gone and standing as world boxes, null if whole
function bunkerBlocks(b) {
  if (!b.boxes) return null;
  const dead = [], live = [];
  for (const id of b.boxes) { const q = map.boxes[id]; if (!q) continue; (map.alive[id] ? live : dead).push(q.min[0], q.min[1], q.min[2], q.max[0], q.max[1], q.max[2]); }
  return dead.length ? { dead, live } : null;
}
function bunkerPieceGone(K, M, cx, cy, cz, sx, sy, sz) {
  const x = M[0] * cx + M[4] * cy + M[8] * cz + M[12], y = M[1] * cx + M[5] * cy + M[9] * cz + M[13], z = M[2] * cx + M[6] * cy + M[10] * cz + M[14];
  const ex = (Math.abs(M[0]) * sx + Math.abs(M[4]) * sy + Math.abs(M[8]) * sz) / 2, ey = (Math.abs(M[1]) * sx + Math.abs(M[5]) * sy + Math.abs(M[9]) * sz) / 2, ez = (Math.abs(M[2]) * sx + Math.abs(M[6]) * sy + Math.abs(M[10]) * sz) / 2;
  const x0 = x - ex, x1 = x + ex, y0 = y - ey, y1 = y + ey, z0 = z - ez, z1 = z + ez, e = 0.02;
  const inside = (L) => { for (let k = 0; k < L.length; k += 6) if (Math.min(x1, L[k + 3]) - Math.max(x0, L[k]) > e && Math.min(y1, L[k + 4]) - Math.max(y0, L[k + 1]) > e && Math.min(z1, L[k + 5]) - Math.max(z0, L[k + 2]) > e) return true; return false; };
  if (inside(K.dead)) return true;
  if (inside(K.live)) return false;
  const D = K.dead;
  for (let k = 0; k < D.length; k += 6) if (Math.min(x1, D[k + 3]) - Math.max(x0, D[k]) > e && Math.min(z1, D[k + 5]) - Math.max(z0, D[k + 2]) > e && D[k + 4] <= y0 + 0.05 && D[k + 4] >= y0 - 8) return true;
  return false;
}
function writeBunker(w, b, lod, night) {
  const kind = b.kind || 'box', hw = BUNKER[kind].W / 2, hd = BUNKER[kind].D / 2, hill = kind === 'hill';
  mat4.compose(bkR, b.cx, b.y0, b.cz, -b.o * Math.PI / 2, 0, 0, 1, 1, 1);
  let seed = (Math.round(b.cx * 13 + b.cz * 7) >>> 0) || 1;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  // an axis-aligned box in the bunker's frame, by its corners (u, v along the frame, y over the floor)
  const K = bunkerBlocks(b);   // (bombed: what's drawn follows its blocks)
  const box = K ? (M, cx, cy, cz, sx, sy, sz, ...r) => { if (!bunkerPieceGone(K, M, cx, cy, cz, sx, sy, sz)) w.box(M, cx, cy, cz, sx, sy, sz, ...r); } : (...a) => w.box(...a);
  const BX = (u0, v0, y0, u1, v1, y1, col, mat, shape = SHAPE.BOX, info = 0) => box(bkR, (u0 + u1) / 2 - hw, (y0 + y1) / 2, (v0 + v1) / 2 - hd, u1 - u0, y1 - y0, v1 - v0, col, mat, shape, 0, 0, info);
  // a turned one, by its middle and size
  const RB = (u, v, y, yaw, pitch, roll, sx, sy, sz, col, mat, shape = SHAPE.BOX, info = 0) => {
    mat4.compose(bkL, u - hw, y, v - hd, yaw, pitch, roll, 1, 1, 1); mat4.multiply(bkT, bkR, bkL);
    box(bkT, 0, 0, 0, sx, sy, sz, col, mat, shape, 0, 0, info);
  };
  // (the mound and tunnel are earth: drawn whole)
  const BX0 = (u0, v0, y0, u1, v1, y1, col, mat, shape = SHAPE.BOX, info = 0) => w.box(bkR, (u0 + u1) / 2 - hw, (y0 + y1) / 2, (v0 + v1) / 2 - hd, u1 - u0, y1 - y0, v1 - v0, col, mat, shape, 0, 0, info);
  const RB0 = (u, v, y, yaw, pitch, roll, sx, sy, sz, col, mat, shape = SHAPE.BOX, info = 0) => {
    mat4.compose(bkL, u - hw, y, v - hd, yaw, pitch, roll, 1, 1, 1); mat4.multiply(bkT, bkR, bkL);
    w.box(bkT, 0, 0, 0, sx, sy, sz, col, mat, shape, 0, 0, info);
  };
  // a course of sandbags along a line (u0, v0) -> (u1, v1) at y, each a little askew
  const bags = (u0, v0, u1, v1, y, col = BK.bag) => {
    const L = Math.hypot(u1 - u0, v1 - v0), n = Math.max(1, Math.round(L / 0.6)), yaw = Math.atan2(-(v1 - v0), u1 - u0);
    for (let k = 0; k < n; k++) { const t = (k + 0.5) / n; RB(u0 + (u1 - u0) * t, v0 + (v1 - v0) * t, y + 0.12, yaw + (rnd() - 0.5) * 0.12, 0, (rnd() - 0.5) * 0.06, L / n * 0.97, 0.24, 0.36, rnd() < 0.3 ? BK.bagDry : col, MAT.SANDBAG, SHAPE.BOX); }
  };
  if (kind === 'round') return writeRoundBunker(w, lod, night, BX, RB, bags, rnd, b.team ?? map.base.team, !!K);
  const [paintA, paintB] = bunkerPaint(), H = 2.6, top = 3.3;
  if (hill) writeMound(lod, RB0, rnd);
  if (hill && b.tunnel) writeTunnel(w, b.tunnel, lod, night, BX0, RB0, hw, hd);
  // ---- the pillbox's concrete: a footing round it (open at the doors), the hoods over its firing slits, the drip edge
  BX(-0.14, -0.14, -0.4, 0, 3.2, 0.32, BK.concrete, MAT.CONCRETE); BX(-0.14, 4.8, -0.4, 0, 8.14, 0.32, BK.concrete, MAT.CONCRETE);
  BX(8, -0.14, -0.4, 8.14, 3.2, 0.32, BK.concrete, MAT.CONCRETE); BX(8, 4.8, -0.4, 8.14, 8.14, 0.32, BK.concrete, MAT.CONCRETE);
  BX(0, -0.14, -0.4, 8, 0, 0.32, BK.concrete, MAT.CONCRETE); BX(0, 8, -0.4, 8, 8.14, 0.32, BK.concrete, MAT.CONCRETE);
  BX(0.5, -0.42, 1.9, 7.5, 0, 2.02, BK.concrete, MAT.CONCRETE); BX(0.5, 8, 1.9, 7.5, 8.42, 2.02, BK.concrete, MAT.CONCRETE);   // (the hoods)
  for (const [v0, v1] of [[1.5, 3.2], [4.8, 6.5]]) { BX(-0.42, v0, 1.9, 0, v1, 2.02, BK.concrete, MAT.CONCRETE); BX(8, v0, 1.9, 8.42, v1, 2.02, BK.concrete, MAT.CONCRETE); }
  BX(0.5, -0.05, 1.48, 7.5, 0, 1.55, BK.steel, MAT.METAL); BX(0.5, 8, 1.48, 7.5, 8.05, 1.55, BK.steel, MAT.METAL);   // (the slits' steel sills)
  for (const [v0, v1] of [[1.5, 3.2], [4.8, 6.5]]) { BX(-0.05, v0, 1.48, 0, v1, 1.55, BK.steel, MAT.METAL); BX(8, v0, 1.48, 8.05, v1, 1.55, BK.steel, MAT.METAL); }
  BX(-0.32, -0.32, H - 0.06, 8.32, 8.32, H, [0.27, 0.27, 0.26], MAT.CONCRETE);   // (the slab's drip edge, darker)
  if (lod < 2) {
    // formwork joints: a line every 2 m up the walls and one along them under the slits
    for (let s = 2; s < 8; s += 2) {   // (each on its wall's face, centred on its line)
      BX(s - 0.025, -0.015, 0.32, s + 0.025, 0, 1.48, BK.concrete, MAT.CONCRETE); BX(s - 0.025, 8, 0.32, s + 0.025, 8.015, 1.48, BK.concrete, MAT.CONCRETE);
      if (Math.abs(s - 4) < 1) continue;   // (the doors)
      BX(-0.015, s - 0.025, 0.32, 0, s + 0.025, 1.48, BK.concrete, MAT.CONCRETE); BX(8, s - 0.025, 0.32, 8.015, s + 0.025, 1.48, BK.concrete, MAT.CONCRETE);
    }
    for (const [u0, v0, u1, v1] of [[0, -0.015, 8, 0], [0, 8, 8, 8.015], [-0.015, 0, 0, 3.2], [-0.015, 4.8, 0, 8], [8, 0, 8.015, 3.2], [8, 4.8, 8.015, 8]]) BX(u0, v0, 0.86, u1, v1, 0.9, BK.concrete, MAT.CONCRETE);
    // camouflage paint: worn blotches in the land's two colours over the walls, clear of the slits and doors
    const walls = [[0, -0.03, 1, 0], [0, 8.0, 1, 0], [-0.03, 0, 0, 1], [8.0, 0, 0, 1]];
    for (const [u, v, du, dv] of walls) for (let k = 0; k < 5; k++) {
      const s0 = 0.3 + rnd() * 6.4, len = 0.8 + rnd() * 1.6, y0 = 0.35 + rnd() * 0.7, h = 0.25 + rnd() * 0.5, upper = rnd() < 0.35;
      const s1 = Math.min(7.8, s0 + len), ya = upper ? 2.16 + k * 0.004 : y0, yb = upper ? 2.16 + Math.min(0.36, h) - k * 0.004 : Math.min(1.45 - k * 0.004, y0 + h);   // (k: no two at one height either)
      if (dv && ((s0 < 4.9 && s1 > 3.1) || (s0 < 2.1 && s1 > 0.8 && !upper))) continue;   // (the doors - their steel lintels too - and the plaque beside the door)
      const col = rnd() < 0.5 ? paintA : paintB, o = (v + u < 4 ? -1 : 1) * k * 0.006;   // (each blotch a layer of its own, 6 mm apart: two that overlap never share a plane)
      if (du) BX(s0, v + o, ya, s1, v + o + 0.03, yb, col, MAT.PAINT, SHAPE.BOX, 0.6); else BX(u + o, s0, ya, u + o + 0.03, s1, yb, col, MAT.PAINT, SHAPE.BOX, 0.6);
    }
  }
  // ---- its doors: steel frames, each leaf standing open against the wall beside its doorway, hinges
  for (const [u, out] of hill && !b.tunnel ? [[8, 1]] : [[0, -1], [8, 1]]) {   // (a hill bunker's back is in the slope: its tunnel's door there, if any)
    const f = u + (out > 0 ? 0 : -0.04), g = u + (out > 0 ? 0.04 : 0);
    BX(f, 3.12, 0, g, 3.22, 2.12, BK.steel, MAT.METAL); BX(f, 4.78, 0, g, 4.88, 2.12, BK.steel, MAT.METAL); BX(f, 3.12, 2.05, g, 4.88, 2.14, BK.steel, MAT.METAL);
    const lu = u + out * 0.07;
    if (hill && u === 0) continue;   // (the tunnel's: a doorway in its frame, the corridor's walls either side)
    RB(lu, 2.42, 1.03, 0, 0, 0, 0.06, 2.0, 1.5, BK.door, MAT.PAINT, SHAPE.BOX, 0.55);
    if (lod < 2) { for (const y of [0.35, 1.0, 1.65]) RB(lu + out * 0.035, 2.42, y, 0, 0, 0, 0.03, 0.06, 1.3, BK.steel, MAT.METAL); for (const y of [0.4, 1.7]) RB(u + out * 0.06, 3.15, y, 0, 0, 0, 0.1, 0.18, 0.1, BK.steel, MAT.METAL); }
  }
  // the front's sandbags beside its door, a plaque with the side's colour, a lamp over the door; a field telephone's box
  // and its cable by the pit door
  if (!hill) for (let c = 0; c < 3; c++) bags(-0.35, 5.0 + c * 0.1, -0.35, 7.6 - c * 0.1, c * 0.25);
  if (lod < 2) {   // (a hill bunker's on the face toward its pit: its only door)
    const fu = hill ? 8 : 0, o = hill ? 1 : -1, F = (d) => fu + o * d;
    BX(Math.min(F(0), F(0.04)), 0.9, 0.95, Math.max(F(0), F(0.04)), 2.0, 1.4, BK.white, MAT.PAINT, SHAPE.BOX, 0.4);
    BX(Math.min(F(0.04), F(0.05)), 0.95, 1.27, Math.max(F(0.04), F(0.05)), 1.95, 1.35, MAST_TEAM[b.team ?? map.base.team], MAT.PAINT);
    for (let k = 0; k < 3; k++) BX(Math.min(F(0.04), F(0.05)), 1.05, 1.0 + k * 0.08, Math.max(F(0.04), F(0.05)), 1.4 + (k % 2) * 0.35, 1.04 + k * 0.08, [0.1, 0.1, 0.1], MAT.PAINT);
    RB(F(0.25), 4.0, 2.3, 0, 0, 0, 0.32, 0.05, 0.08, BK.steel, MAT.METAL);
    RB(F(0.38), 4.0, 2.2, 0, 0, 0, 0.18, 0.22, 0.18, night ? BK.lamp : [0.55, 0.5, 0.35], night ? MAT.EMISSIVE : MAT.GLASS, SHAPE.CYL);
    BX(8, 5.6, 0.9, 8.16, 6.0, 1.4, [0.33, 0.36, 0.28], MAT.PAINT, SHAPE.BOX, 0.5);
    BX(8.16, 5.75, 0.05, 8.2, 5.85, 0.9, BK.steel, MAT.RUBBER); BX(8.16, 5.75, 0.02, 9.0, 5.85, 0.06, BK.steel, MAT.RUBBER);
    RB(8.45, 6.4, 0.3, 0, 0, 0, 0.18, 0.6, 0.18, BK.red, MAT.PAINT, SHAPE.CYL, 0.3);   // (an extinguisher)
  }
  // ---- the roof: two courses of sandbags round its edge, a camouflage net on a pole over the middle, its garnish
  // (a hill bunker's back half is under its mound: sandbags along its front and the front of its sides, the net over the
  // front half, the periscope and vents where the roof shows)
  for (let c = 0; c < 2; c++) {
    const e = c * 0.08, s0 = hill ? 5.2 : -0.1 + e;
    bags(s0, -0.05 + e, 8.1 - e, -0.05 + e, top + c * 0.24); bags(8.1 - e, 8.05 - e, s0, 8.05 - e, top + c * 0.24); bags(8.05 - e, 7.5, 8.05 - e, 0.5, top + c * 0.24);
    if (!hill) bags(-0.05 + e, 0.5, -0.05 + e, 7.5, top + c * 0.24);
  }
  // (a hill bunker's roof carries its heavy flak's turret instead: VT.HFLAK, drawn by models.js)
  if (!hill) {
    const nu = hill ? 6.2 : 4;
    RB(nu, 4, top + 0.55, 0, 0, 0, 0.1, 1.1, 0.1, BK.wood, MAT.WOOD, SHAPE.CYL);
    BX(nu - 1.8, 2.2, top + 1.06, nu + 1.8, 5.8, top + 1.1, BK.net, MAT.CLOTH);
    for (const [du, dv] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) RB(nu + du * 2.55, 4 + dv * 2.55, top + 0.8 + (hill && du < 0 ? 0.25 : 0), Math.atan2(-dv, du), 0, hill && du < 0 ? -0.1 : -0.32, 1.9, 0.04, 3.6, BK.net, MAT.CLOTH);
    if (lod < 2) for (let k = 0; k < 26; k++) { const a = rnd() * 6.28, r = rnd() * 3.2; RB(nu + Math.cos(a) * r, 4 + Math.sin(a) * r, top + 1.14 - Math.max(0, r - 1.8) * 0.33, rnd() * 6.28, (rnd() - 0.5) * 0.6, (rnd() - 0.5) * 0.6, 0.5 + rnd() * 0.5, 0.05, 0.25 + rnd() * 0.3, rnd() < 0.5 ? BK.net : BK.netB, MAT.CLOTH); }
  }
  // a periscope, two vent cowls, a radio mast with its aerial and guys, a searchlight facing out over the pit
  const [pu, pv] = hill ? [7.3, 6.9] : [1.6, 6.4];
  RB(pu, pv, top + 0.55, 0, 0, 0, 0.18, 1.1, 0.18, BK.steel, MAT.METAL, SHAPE.CYL);
  RB(pu, pv, top + 1.15, 0, 0, 0, 0.32, 0.24, 0.22, BK.steel, MAT.METAL);
  for (const [u, v] of hill ? [[5.8, 1.3], [5.8, 7.2]] : [[2.2, 1.6], [6.0, 6.6]]) { RB(u, v, top + 0.3, 0, 0, 0, 0.26, 0.6, 0.26, BK.concrete, MAT.CONCRETE, SHAPE.CYL); RB(u, v, top + 0.62, 0, 0, 0, 0.5, 0.25, 0.5, BK.steel, MAT.METAL, SHAPE.DOME); }
  RB(6.9, 1.1, top + 3.0, 0, 0, 0, 0.1, 6, 0.1, BK.steel, MAT.METAL, SHAPE.CYL);
  RB(6.9, 1.1, top + 7.0, 0, 0, 0, 0.03, 2.2, 0.03, [0.1, 0.1, 0.1], MAT.METAL, SHAPE.CYL);
  if (lod < 2) for (const [u, v] of [[hill ? 7.9 : 6.9, hill ? 7.6 : 6.3], [1.7, 1.1], [7.6, 0.3]]) {   // (the guys: from 5 m up the mast down to the roof's corners - a hill bunker's past its turret)
    const du = u - 6.9, dv = v - 1.1, L = Math.hypot(du, dv, 5);
    const dir = [du / L, -5 / L, dv / L], pitch = Math.asin(dir[1]), yaw = Math.atan2(-dir[0], -dir[2]);   // (down from the mast to the corner: along the box's z, as writeProjectiles lays a bomb)
    mat4.compose(bkL, 6.9 + du / 2 - 7.5, top + 2.5, 1.1 + dv / 2 - 4.5, yaw, pitch, 0, 1, 1, 1); mat4.multiply(bkT, bkR, bkL);
    box(bkT, 0, 0, 0, 0.025, 0.025, L, BK.steel, MAT.METAL);
  }
  const [lu, lv] = hill ? [4.9, 7.0] : [6.9, 4.0];   // (the searchlight: a hill bunker's clear of its turret)
  RB(lu, lv, top + 0.45, 0, 0, 0, 0.16, 0.9, 0.16, BK.steel, MAT.METAL, SHAPE.CYL);
  RB(lu, lv, top + 1.05, Math.PI / 2, Math.PI / 2, 0, 0.7, 0.75, 0.7, [0.26, 0.29, 0.22], MAT.PAINT, SHAPE.CYL, 0.4);
  RB(lu + 0.38, lv, top + 1.05, Math.PI / 2, Math.PI / 2, 0, 0.6, 0.04, 0.6, night ? [2.4, 2.3, 1.9] : [0.7, 0.72, 0.7], night ? MAT.EMISSIVE : MAT.GLASS, SHAPE.CYL);
  // ---- the gun pit: sandbags along the top of its walls, duckboards, ready racks of shells, crates, spare barrels, cases
  for (const [u0, v0, u1, v1] of [[9, 1.8, 15, 1.8], [9, 7.2, 15, 7.2], ...(hill ? [[14.7, 2.1, 14.7, 3.6], [14.7, 5.4, 14.7, 6.9]] : [[14.7, 2.1, 14.7, 6.9]]), [9.3, 2.1, 9.3, 3.6], [9.3, 5.4, 9.3, 6.9]]) bags(u0, v0, u1, v1, 1.1);
  if (lod < 2) for (let k = 0; k < 9; k++) BX(9.7 + k * 0.52, 2.15, 0.0, 10.12 + k * 0.52, 5.95, 0.05, BK.wood, MAT.WOOD);   // (short of the crate and trestles along the wall: they stand on the ground)
  for (const v of [2.5, 6.5]) {   // (the ready racks: wooden, against the far wall either side of the gun, a row of clips each)
    BX(13.8, v - 0.6, 0, 14.4, v + 0.6, 0.75, BK.wood, MAT.WOOD);
    if (lod < 2) for (let k = 0; k < 6; k++) for (let r = 0; r < 2; r++) RB(13.95 + r * 0.3, v - 0.5 + k * 0.2, 0.95, 0, 0, 0, 0.11, 0.42, 0.11, BK.brass, MAT.METAL, SHAPE.CAP);
  }
  BX(9.7, 6.0, 0, 10.6, 6.85, 0.5, BK.crate, MAT.WOOD); BX(9.75, 6.05, 0.5, 10.5, 6.8, 0.95, BK.crate, MAT.WOOD);
  if (lod < 2) { BX(9.68, 6.3, 0.15, 9.7, 6.55, 0.35, [0.75, 0.7, 0.2], MAT.PAINT); BX(9.73, 6.3, 0.6, 9.75, 6.55, 0.8, [0.75, 0.7, 0.2], MAT.PAINT); }
  BX(13.3, 6.4, 0, 13.7, 6.85, 0.12, BK.wood, MAT.WOOD); BX(10.6, 6.4, 0, 11.0, 6.85, 0.12, BK.wood, MAT.WOOD);   // (trestles)
  for (const dz of [0, 0.18]) RB(12.15, 6.55 + dz, 0.22, Math.PI / 2, Math.PI / 2, 0, 0.12, 3.0, 0.12, BK.shell, MAT.METAL, SHAPE.CYL);   // (spare barrels)
  if (lod === 0) for (let k = 0; k < 28; k++) {   // spent cases round the gun, lying where they fell
    const a = rnd() * 6.28, r = 1.75 + rnd() * 0.7;
    RB(12 + Math.cos(a) * r, 4.5 + Math.sin(a) * r, 0.07, rnd() * 6.28, Math.PI / 2, 0, 0.07, 0.3, 0.07, BK.brass, MAT.METAL, SHAPE.CYL);
  }
}
// the earth heaped over a hill bunker's back and sides (BUNKER.hill.mound, moundAt: an ellipsoid's cap, which the server's
// colliders follow), lumpy with smaller heaps where it doesn't reach into the pillbox, boulders, the land's own colour
const UP = -Math.PI / 2;   // (a dome or cylinder's axis, local Z, turned up)
function earthCol() {
  const B = biome(map.biome);
  return B.snow ? [0.66, 0.67, 0.68] : B.terrain?.desert || B.sand ? [0.5, 0.41, 0.28] : [0.22, 0.22, 0.13];
}
// a hill bunker's tunnel (BUNKER.hill.tunnel; its walls, floor, stairs and roof are the server's boxes, drawn as the
// pillbox's are): the earth over and beside it put back (b.tunnel.cover: each cell a box sheared to the ground's slope),
// lamps along its ceiling, a handrail up the stairs, and the way out at the top - a steel frame, a lamp, sandbags
const tnS = mat4.create(), tnM = mat4.create();
function writeTunnel(w, t, lod, night, BX, RB, hw, hd) {
  const TN = BUNKER.hill.tunnel, [va, vb] = TN.w, earth = earthCol(), mid = (va + vb) / 2;
  for (const [u0, v0, u1, v1, a, b, c, d, foot] of t.cover) {
    const su = u1 - u0, sv = v1 - v0, gu = (b + d - a - c) / 2 / su, gv = (c + d - a - b) / 2 / sv, tc = (a + b + c + d) / 4, f = foot - 0.4;
    const xc = (u0 + u1) / 2 - hw, zc = (v0 + v1) / 2 - hd;
    mat4.identity(tnS); tnS[1] = gu; tnS[9] = gv;
    mat4.multiply(tnM, bkR, tnS);
    w.box(tnM, xc, (tc + f) / 2 - gu * xc - gv * zc, zc, su * 1.01, tc - f, sv * 1.01, earth, MAT.ROCK, SHAPE.BOX);
  }
  const floor = (q) => q >= -TN.flat ? 0.05 : q <= t.exit ? t.top : (t.steps.find(([a, b]) => q >= a - 1e-6 && q <= b + 1e-6)?.[2] ?? t.top);
  // lamps under the roof, every few metres (lit: there's no daylight down there), cables between them
  const lamp = night ? BK.lamp : [0.95, 0.85, 0.6];
  for (let q = -1.2; q > t.exit + 0.4; q -= 2.6) {
    const y = floor(q) + TN.head;
    RB(q, mid, y - 0.05, 0, 0, 0, 0.16, 0.1, 0.16, BK.steel, MAT.METAL, SHAPE.CYL);
    RB(q, mid, y - 0.16, 0, 0, 0, 0.12, 0.12, 0.12, lamp, MAT.EMISSIVE, SHAPE.SPH);
  }
  if (lod < 2) {
    // the handrail along the stairs, on posts
    const r0 = -TN.flat, r1 = t.exit, y0r = 0.95, y1r = t.top + 0.95, v = vb - 0.08;
    const L = Math.hypot(r1 - r0, y1r - y0r), p = Math.atan2(y1r - y0r, r0 - r1);
    RB((r0 + r1) / 2, v, (y0r + y1r) / 2, Math.PI / 2, p, 0, 0.05, 0.05, L, BK.steel, MAT.PAINT, SHAPE.CYL, 0.4);
    for (let k = 0; k <= 4; k++) { const q = r0 + (r1 - r0) * k / 4; RB(q, v, floor(q) + 0.47, 0, 0, 0, 0.04, 0.95, 0.04, BK.steel, MAT.PAINT, SHAPE.CYL, 0.4); }
  }
  // the way out: a steel frame where the roof ends, a lamp over it, the landing's sandbags on its walls
  const e = t.exit, ty = t.top;
  BX(e - 0.04, va + 0.02, ty, e, va + 0.12, ty + 2.12, BK.steel, MAT.METAL); BX(e - 0.04, vb - 0.12, ty, e, vb - 0.02, ty + 2.12, BK.steel, MAT.METAL);
  BX(e - 0.04, va, ty + 2.05, e, vb, ty + TN.head, BK.steel, MAT.METAL);
  RB(e - 0.3, mid, ty + TN.head + 0.1, 0, 0, 0, 0.18, 0.2, 0.18, night ? BK.lamp : [0.55, 0.5, 0.35], night ? MAT.EMISSIVE : MAT.GLASS, SHAPE.CYL);
  if (lod < 2) for (const v of [va - TN.wall / 2, vb + TN.wall / 2]) for (let k = 0; k < 2; k++) RB(e - TN.land / 2, v, ty + 0.9 + 0.12 + k * 0.24, Math.PI / 2 + (k ? 0.05 : -0.04), 0, 0, TN.land * 0.95, 0.24, 0.36, BK.bag, MAT.SANDBAG);
}
function writeMound(lod, RB, rnd) {
  const M = BUNKER.hill.mound, earth = earthCol();
  RB(M.u, M.v, M.h / 2 - M.sink, 0, UP, 0, 2 * M.ru, 2 * M.rv, M.h, earth, MAT.ROCK, SHAPE.DOME);
  for (let k = 0, tries = 0; k < (lod < 2 ? 11 : 5) && tries < 80; tries++) {
    const a = rnd() * Math.PI * 2, f = 0.25 + rnd() * 0.65, u = M.u + Math.cos(a) * M.ru * f, v = M.v + Math.sin(a) * M.rv * f, r = 1.6 + rnd() * 2.2;
    const mh = moundAt(u, v);
    if (mh < 0.4) continue;
    const roof = u > -0.6 && u < 8.6 && v > -0.6 && v < 8.6;
    if (roof ? mh < 3.6 : u + r > -0.5 && v + r > -0.5 && v - r < 8.5) continue;   // (over the roof, or clear of the pillbox's walls)
    const h = 0.7 + rnd() * 0.6;
    RB(u, v, mh - 0.55 * h + h / 2, rnd() * 6.28, UP, 0, 2 * r, 2 * r * (0.7 + rnd() * 0.3), h, earth, MAT.ROCK, SHAPE.DOME);
    k++;
  }
  if (lod < 2) for (let k = 0; k < 7; k++) {   // boulders half sunk in it
    const a = Math.PI * (0.5 + rnd()), f = 0.55 + rnd() * 0.35, u = M.u + Math.cos(a) * M.ru * f, v = M.v + Math.sin(a) * M.rv * f, s = 0.5 + rnd() * 0.9;
    const mh = moundAt(u, v);
    if (mh < 0.2 || (u > -1.2 && v > -1.2 && v < 9.2)) continue;
    RB(u, v, mh, rnd() * 6.28, rnd(), rnd(), s * 1.3, s * 0.8, s, [0.42, 0.41, 0.38], MAT.ROCK, SHAPE.SPH);
  }
}
// a round bunker (BUNKER.round): its pillbox a 24-sided ring of concrete under a slab and a shallow dome, a cupola on
// top, a door at either end; its round pit open toward it. The colliders are the server's rows (shared/gen/base.js)
function writeRoundBunker(w, lod, night, BX, RB, bags, rnd, team, broken = false) {
  const S = BUNKER.round, [cu, cv] = S.c, R = S.R, T = S.T, H = S.H, [paintA, paintB] = bunkerPaint();
  // (bombed - broken: some of its blocks gone - the ring is drawn in 72 narrower segments and the roof in pieces, so what
  // stands follows its blocks; whole, as it was built)
  const n = broken ? 72 : 24, step = 2 * Math.PI / n, seg = 2 * R * Math.sin(step / 2) * 1.03, roof = H + 0.7;
  const at = (a, r, u = cu, v = cv) => [u + Math.cos(a) * r, v + Math.sin(a) * r];
  const ty = (a) => Math.atan2(-Math.cos(a), -Math.sin(a));   // (a box's local x along the ring's tangent at a, its z inward: a pitch of -t tips its outer edge down t)
  const RA = (a, r, y, sx, sy, sz, col, mat, shape = SHAPE.BOX, info = 0, u = cu, v = cv) => { const [pu, pv] = at(a, r, u, v); RB(pu, pv, y, ty(a), 0, 0, sx, sy, sz, col, mat, shape, info); };
  const conc = BK.concrete;
  // ---- the ring: two courses with the slit between, a lintel over each door; its footing, the hoods over the slit, the
  // slit's steel sill, formwork joints, camouflage paint
  for (let k = 0; k < n; k++) {
    const a = k * step, rm = R - T / 2, door = Math.abs(Math.sin(a)) * rm < 0.8;   // (the doors at either end, along u)
    if (door) RA(a, rm, (2.15 + H) / 2, seg, H - 2.15, T, conc, MAT.CONCRETE);
    else {
      RA(a, rm, 0.6, seg, 2.0, T, conc, MAT.CONCRETE);
      RA(a, rm, (1.95 + H) / 2, seg, H - 1.95, T, conc, MAT.CONCRETE);
      RA(a, R + 0.07, -0.04, seg * 1.02, 0.72, 0.16, conc, MAT.CONCRETE);
      RA(a, R + 0.02, 1.56, seg, 0.07, 0.05, BK.steel, MAT.METAL);
    }
    RA(a, R + 0.2, 2.01, seg * 1.07, 0.12, 0.42, conc, MAT.CONCRETE);
    if (lod < 2) {
      if (!door) RA(a + step / 2, R + 0.01, 0.9, 0.05, 1.16, 0.03, conc, MAT.CONCRETE);
      if (!door) RA(a, R + 0.012, 0.88, seg, 0.04, 0.03, conc, MAT.CONCRETE);
      if (rnd() < 0.8 && !door && k !== n / 2 - 1) {   // (none under the plaque beside the front door)
        const upper = rnd() < 0.35, h = upper ? 0.3 + rnd() * 0.25 : 0.3 + rnd() * 0.6, y = upper ? 2.08 + h / 2 : 0.35 + rnd() * 0.5 + h / 2;
        RA(a + (rnd() - 0.5) * step * 0.5, R + 0.025, y, seg * (0.4 + rnd() * 0.6), h, 0.03, rnd() < 0.5 ? paintA : paintB, MAT.PAINT, SHAPE.BOX, 0.6);
      }
    }
  }
  // ---- the roof: its slab (a drip edge under it), the shallow dome, camouflage netting draped over it, a cupola on top
  const dome = (r) => roof + 1.9 * Math.sqrt(Math.max(0, 1 - (r / 6.2) ** 2));
  if (!broken) {
    RB(cu, cv, H + 0.35, 0, UP, 0, 2 * (R + 0.3) * 1.04, 2 * (R + 0.3) * 1.04, 0.7, conc, MAT.CONCRETE, SHAPE.CYL);
    RB(cu, cv, H - 0.03, 0, UP, 0, 2 * (R + 0.34) * 1.04, 2 * (R + 0.34) * 1.04, 0.06, [0.27, 0.27, 0.26], MAT.CONCRETE, SHAPE.CYL);
    RB(cu, cv, roof + 0.92, 0, UP, 0, 12.4, 12.4, 1.9, conc, MAT.CONCRETE, SHAPE.DOME);   // (its rim 3 cm into the slab, not lying on its top)
  } else {   // the slab and dome in pieces: rings of sectors, each a piece of the slab and of the dome over it, its top laid
    // along the dome's curve (pitched to its slope, reaching down into the slab), so it reads as the dome until pieces go
    const bands = [[0, 0.9, 6], [0.9, 1.8, 10], [1.8, 2.7, 14], [2.7, 3.6, 18], [3.6, 4.4, 22], [4.4, 5.1, 26], [5.1, 5.7, 28], [5.7, R + 0.3, 30]];
    for (const [r0, r1, m] of bands) {
      const rc = (r0 + r1) / 2, tw = 2 * r1 * Math.sin(Math.PI / m) * 1.06, d = r1 - r0;
      const h0 = dome(Math.min(r0, 6.2)), h1 = dome(Math.min(r1, 6.2)), hc = (h0 + h1) / 2, slope = Math.atan2(h0 - h1, d), len = Math.hypot(d, h0 - h1) * 1.04;
      const th = Math.max(0.3, hc - roof + 0.25);
      for (let k = 0; k < m; k++) {
        const a = (k + 0.5) * 2 * Math.PI / m, [u, v] = at(a, rc), yaw = ty(a);
        RB(u, v, H + 0.35, yaw, 0, 0, tw, 0.7, d * 1.02, conc, MAT.CONCRETE);
        if (hc > roof + 0.05) RB(u, v, hc - th / 2 * Math.cos(slope), yaw, -slope, 0, tw, th, len, conc, MAT.CONCRETE);   // (-: its outer edge down, ty)
      }
    }
  }
  for (const [r, m, sz, tilt] of [[2.7, 6, 2.6, 0.14], [5.0, 11, 2.0, 0.42]]) for (let k = 0; k < m; k++) {   // (the netting, in panels lying on the dome)
    const a = (k + rnd() * 0.4) * 2 * Math.PI / m, [u, v] = at(a, r);
    RB(u, v, dome(r) + 0.06, ty(a), -tilt, 0, sz * 1.1, 0.04, sz, rnd() < 0.5 ? BK.net : BK.netB, MAT.CLOTH);
  }
  if (lod < 2) for (let k = 0; k < 30; k++) { const a = rnd() * 6.28, r = 1 + rnd() * 4.6, [u, v] = at(a, r); RB(u, v, dome(r) + 0.1, rnd() * 6.28, (rnd() - 0.5) * 0.5, (rnd() - 0.5) * 0.5, 0.5 + rnd() * 0.5, 0.05, 0.3 + rnd() * 0.3, rnd() < 0.5 ? BK.net : BK.netB, MAT.CLOTH); }
  const ct = roof + 1.85;
  RB(cu, cv, ct + 0.35, 0, UP, 0, 1.3, 1.3, 0.7, BK.steel, MAT.PAINT, SHAPE.CYL, 0.5);   // the cupola, its vision slits, its hatch
  for (let k = 0; k < 6; k++) RA(k * Math.PI / 3, 0.63, ct + 0.48, 0.3, 0.07, 0.04, [0.05, 0.05, 0.05], MAT.METAL);
  RB(cu, cv, ct + 0.75, 0, UP, 0, 1.0, 1.0, 0.1, BK.steel, MAT.PAINT, SHAPE.CYL, 0.6);
  if (lod < 2) RB(cu + 0.42, cv, ct + 0.86, 0, 0, 0, 0.12, 0.12, 0.3, BK.steel, MAT.METAL);
  // a periscope and vent cowls on the dome, the radio mast at the slab's edge with its guys, the searchlight over the pit
  RB(cu - 2.6, cv + 1.6, dome(3.05) + 0.5, 0, 0, 0, 0.18, 1.0, 0.18, BK.steel, MAT.METAL, SHAPE.CYL);
  RB(cu - 2.6, cv + 1.6, dome(3.05) + 1.05, 0, 0, 0, 0.32, 0.24, 0.22, BK.steel, MAT.METAL);
  for (const a of [2.2, 4.1]) { const [u, v] = at(a, 4.2); RB(u, v, dome(4.2) + 0.25, 0, 0, 0, 0.26, 0.6, 0.26, conc, MAT.CONCRETE, SHAPE.CYL); RB(u, v, dome(4.2) + 0.58, 0, UP, 0, 0.5, 0.5, 0.25, BK.steel, MAT.METAL, SHAPE.DOME); }
  const [mu, mv] = at(-1.15, R - 0.1), mb = dome(R - 0.1);
  RB(mu, mv, mb + 3, 0, 0, 0, 0.1, 6, 0.1, BK.steel, MAT.METAL, SHAPE.CYL);
  RB(mu, mv, mb + 7, 0, 0, 0, 0.03, 2.2, 0.03, [0.1, 0.1, 0.1], MAT.METAL, SHAPE.CYL);
  if (lod < 2) for (const a of [-0.1, -2.2, 1.0]) {   // (the guys: from 5 m up the mast down to the dome)
    const [gu, gv] = at(a, 4.6), du = gu - mu, dv = gv - mv, dy = dome(4.6) - (mb + 5), L = Math.hypot(du, dv, dy);
    const pitch = Math.asin(dy / L), yaw = Math.atan2(-du / L, -dv / L);
    RB(mu + du / 2, mv + dv / 2, mb + 5 + dy / 2, yaw, pitch, 0, 0.025, 0.025, L, BK.steel, MAT.METAL);
  }
  const [lu, lv] = at(0.5, 3.6);
  RB(lu, lv, dome(3.6) + 0.45, 0, 0, 0, 0.16, 0.9, 0.16, BK.steel, MAT.METAL, SHAPE.CYL);
  RB(lu, lv, dome(3.6) + 1.05, Math.PI / 2, Math.PI / 2, 0, 0.7, 0.75, 0.7, [0.26, 0.29, 0.22], MAT.PAINT, SHAPE.CYL, 0.4);
  RB(lu + 0.38, lv, dome(3.6) + 1.05, Math.PI / 2, Math.PI / 2, 0, 0.6, 0.04, 0.6, night ? [2.4, 2.3, 1.9] : [0.7, 0.72, 0.7], night ? MAT.EMISSIVE : MAT.GLASS, SHAPE.CYL);
  // ---- inside: the floor, the column under the dome, a map board and a radio on a shelf, a lamp
  RB(cu, cv, 0.025, 0, UP, 0, 2 * (R - T) + 0.3, 2 * (R - T) + 0.3, 0.05, [0.3, 0.3, 0.29], MAT.CONCRETE, SHAPE.CYL);
  RB(cu, cv, H / 2, 0, UP, 0, 0.8, 0.8, H, conc, MAT.CONCRETE, SHAPE.CYL);
  if (lod === 0) {
    RA(Math.PI / 2, R - T - 0.03, 1.5, 1.6, 1.0, 0.04, [0.62, 0.6, 0.5], MAT.PAINT, SHAPE.BOX, 0.2);
    RA(Math.PI / 2, R - T - 0.05, 1.5, 1.3, 0.75, 0.02, [0.45, 0.52, 0.38], MAT.PAINT);
    RA(-Math.PI / 2, R - T - 0.18, 1.0, 1.4, 0.05, 0.35, BK.wood, MAT.WOOD);
    RA(-Math.PI / 2 + 0.06, R - T - 0.2, 1.2, 0.5, 0.35, 0.3, [0.24, 0.27, 0.2], MAT.PAINT, SHAPE.BOX, 0.4);
    RA(-Math.PI / 2 - 0.1, R - T - 0.2, 1.1, 0.25, 0.15, 0.2, BK.crate, MAT.WOOD);
    RB(cu + 1.8, cv, H - 0.1, 0, 0, 0, 0.3, 0.12, 0.3, night ? BK.lamp : [0.55, 0.5, 0.35], night ? MAT.EMISSIVE : MAT.GLASS, SHAPE.CYL);
  }
  // ---- its doors: frames, each steel leaf standing open against the ring beside its doorway, hinges
  for (const [a, out] of [[Math.PI, -1], [0, 1]]) {
    const du = cu + Math.cos(a) * R;
    for (const dv of [-0.76, 0.76]) BX(Math.min(du, du + out * 0.04), cv + dv - 0.05, 0, Math.max(du, du + out * 0.04), cv + dv + 0.05, 2.15, BK.steel, MAT.METAL);
    BX(Math.min(du, du + out * 0.04), cv - 0.8, 2.08, Math.max(du, du + out * 0.04), cv + 0.8, 2.16, BK.steel, MAT.METAL);
    const la = a + 0.3;
    RA(la, R + 0.07, 1.03, 1.3, 2.0, 0.06, BK.door, MAT.PAINT, SHAPE.BOX, 0.55);
    if (lod < 2) for (const y of [0.35, 1.0, 1.65]) RA(la, R + 0.11, y, 1.15, 0.06, 0.03, BK.steel, MAT.METAL);
  }
  // the front's sandbags either side of its door, its plaque and lamp; a field telephone and an extinguisher by the other
  for (const s of [-1, 1]) for (let c = 0; c < 3; c++) {
    const [u0, v0] = at(Math.PI + s * 0.42, R + 0.45), [u1, v1] = at(Math.PI + s * (1.05 - c * 0.12), R + 0.45);
    bags(u0, v0, u1, v1, c * 0.25);
  }
  if (lod < 2) {
    RA(Math.PI - 0.24, R + 0.03, 1.17, 1.1, 0.45, 0.04, BK.white, MAT.PAINT, SHAPE.BOX, 0.4);
    RA(Math.PI - 0.24, R + 0.055, 1.31, 1.0, 0.08, 0.01, MAST_TEAM[team], MAT.PAINT);
    for (let k = 0; k < 3; k++) RA(Math.PI - 0.24, R + 0.055, 1.02 + k * 0.08, 0.5 + (k % 2) * 0.3, 0.04, 0.01, [0.1, 0.1, 0.1], MAT.PAINT);
    RB(cu - R - 0.25, cv, 2.3, 0, 0, 0, 0.32, 0.05, 0.08, BK.steel, MAT.METAL);
    RB(cu - R - 0.38, cv, 2.2, 0, 0, 0, 0.18, 0.22, 0.18, night ? BK.lamp : [0.55, 0.5, 0.35], night ? MAT.EMISSIVE : MAT.GLASS, SHAPE.CYL);
    RA(-0.32, R + 0.08, 1.15, 0.4, 0.5, 0.16, [0.33, 0.36, 0.28], MAT.PAINT, SHAPE.BOX, 0.5);
    const [eu, ev] = at(-0.55, R + 0.45);
    RB(eu, ev, 0.3, 0, 0, 0, 0.18, 0.6, 0.18, BK.red, MAT.PAINT, SHAPE.CYL, 0.3);
  }
  // ---- the pit: a 16-sided ring of concrete (open toward the pillbox) under two courses of sandbags, duckboards, ready
  // racks, crates, spare barrels on trestles, spent cases round the gun
  const [pu, pv] = S.pit, pm = S.pitR - S.pitT / 2, pn = 16, ps = 2 * Math.PI / pn, pl = 2 * S.pitR * Math.sin(ps / 2) * 1.04;
  for (let k = 0; k < pn; k++) {
    if (k === pn / 2) continue;
    const a = k * ps;
    RA(a, pm, 0.35, pl, 1.5, S.pitT, conc, MAT.CONCRETE, SHAPE.BOX, 0, pu, pv);
    for (let c = 0; c < 2; c++) { const [u0, v0] = at(a - ps / 2, pm - c * 0.05, pu, pv), [u1, v1] = at(a + ps / 2, pm - c * 0.05, pu, pv); bags(u0, v0, u1, v1, 1.1 + c * 0.24); }
  }
  if (lod < 2) for (let k = -3; k <= 3; k++) { const u = pu + k * 0.5, L = 2 * Math.sqrt(3.2 ** 2 - (k * 0.5) ** 2); BX(u - 0.21, pv - L / 2, 0, u + 0.21, pv + L / 2, 0.05, BK.wood, MAT.WOOD); }
  for (const a of [-0.85, 0.85]) {
    RA(a, 2.85, 0.37, 1.2, 0.75, 0.6, BK.wood, MAT.WOOD, SHAPE.BOX, 0, pu, pv);
    if (lod < 2) for (let k = 0; k < 6; k++) for (let r = 0; r < 2; r++) { const [u, v] = at(a + (k - 2.5) * 0.065, 2.72 + r * 0.28, pu, pv); RB(u, v, 0.95, 0, 0, 0, 0.11, 0.42, 0.11, BK.brass, MAT.METAL, SHAPE.CAP); }
  }
  for (const a of [Math.PI - 0.75, Math.PI + 0.8]) { RA(a, 2.7, 0.25, 0.85, 0.5, 0.85, BK.crate, MAT.WOOD, SHAPE.BOX, 0, pu, pv); RA(a, 2.7, 0.72, 0.7, 0.45, 0.7, BK.crate, MAT.WOOD, SHAPE.BOX, 0, pu, pv); }
  for (const dz of [-0.09, 0.09]) RA(-Math.PI / 2, 2.75 + dz, 0.22, 3.0, 0.12, 0.12, BK.shell, MAT.METAL, SHAPE.BOX, 0, pu, pv);
  for (const s of [-1.2, 1.2]) { const [u, v] = at(-Math.PI / 2, 2.75, pu, pv); BX(u + s - 0.2, v - 0.25, 0, u + s + 0.2, v + 0.25, 0.12, BK.wood, MAT.WOOD); }
  if (lod === 0) for (let k = 0; k < 28; k++) {
    const a = rnd() * 6.28, r = 1.75 + rnd() * 0.7;
    RB(pu + Math.cos(a) * r, pv + Math.sin(a) * r, 0.07, rnd() * 6.28, Math.PI / 2, 0, 0.07, 0.3, 0.07, BK.brass, MAT.METAL, SHAPE.CYL);
  }
}
function drawFort(eye) {
  if (MESH.fort_tower === undefined) return;
  const k = structK();
  map.forts.forEach((F, i) => {
    if (Math.hypot(F.x - eye[0], F.z - eye[2]) > 650) return;
    cachedDraw('fort' + i, `${eyeCell(eye)}|${k}`, dyn, () => drawFortParts(F, eye, k), true);   // (nothing of it moves: again for its detail levels)
  });
}
function drawFortParts(F, eye, k) {
  for (const t of F.towers) {
    mat4.compose(fortM, t.x, t.y, t.z, t.yaw, 0, 0, 1, 1, 1);
    dyn.box(fortM, 0, 0, 0, 1, 1, 1, FORT_MUD, MAT.ADOBE, sm('fort_tower', structLod(t.x, t.z, eye, k)));
    dyn.box(fortM, 0, 0, 0, 1, 1, 1, FORT_WOOD, MAT.WOOD, MESH.fort_timber);
  }
  for (const g of F.gates) {
    mat4.compose(fortM, g.x, g.y, g.z, g.yaw, 0, 0, 1, 1, 1);
    const lod = structLod(g.x, g.z, eye, k);
    dyn.box(fortM, 0, 0, 0, 1, 1, 1, FORT_MUD, MAT.ADOBE, sm('fort_gate', lod));
    dyn.box(fortM, 0, 0, 0, 1, 1, 1, FORT_WOOD, MAT.WOOD, MESH.fort_gate_timber);
    for (const d of g.doors) {
      mat4.compose(fortM, d.x, g.y, d.z, d.yaw, 0, 0, 1, 1, 1);
      dyn.box(fortM, 0, 0, 0, 1, 1, 1, FORT_DOOR, MAT.WOOD, sm('fort_door', lod));
      dyn.box(fortM, 0, 0, 0, 1, 1, 1, FORT_IRON, MAT.METAL, sm('fort_door_iron', lod));
    }
  }
  for (const st of F.stairs) {
    mat4.compose(fortM, st.x, st.y, st.z, st.yaw, 0, 0, 1, 1, 1);
    dyn.box(fortM, 0, 0, 0, 1, 1, 1, FORT_ROCK, MAT.ROCK, sm('fort_stairs', structLod(st.x, st.z, eye, k)));
  }
}

// is cabin rv at (or nearer) its line's top station?
function cableTop(rv) {
  const L = map.cableLines?.[map.vehicleSpawns[rv.id]?.line];
  return !!L && Math.hypot(rv.x - L.hi.x, rv.z - L.hi.z) < Math.hypot(rv.x - L.lo.x, rv.z - L.lo.z);
}
// ---- the armoured train's cars (shared/train.js; VT.TRAIN_LOCO, VT.TRAIN_CAR): from primitives until its models come
// (local -Z ahead along the line; the vehicle's z-ahead offsets drawn at -z). A wagon: bogies, a floor, armoured walls
// round its deck, a raised ring at its front end with the 30 mm gun in its shield laid where its gunner aims (rv.turret,
// rv.gun), a machine gun on a post at its back. The locomotive: bogies, its long armoured hood and the cab at one end,
// lamps at both ends, its engine's voice. Paint: armour grey-olive, worn
const TR_ARMOUR = [0.29, 0.3, 0.25], TR_DARK = [0.11, 0.11, 0.1], TR_STEEL = [0.2, 0.2, 0.19];
const TRAIN_TAIL = [2.4, 0.15, 0.08];   // (its lamps astern: red)
const trM = mat4.create(), trG = mat4.create(), trP = [0, 0, 0];
const trAim = [0, 0, 0], trS = mat4.create();
// a wagon's 30 mm gunner (writeRider): he stands `back` m behind the gun's pivot (2.75 m up over z -3.2) on a firing step
// that goes round with the gun, its tread `step` m up (0.3 over the deck), his hands on grips at the breech's rear
// (`grip`, in the gun's frame). He had stood on the deck 1.6 m under the pivot, the gun towering over him and his arms
// reaching up and out to handles 0.58 m ahead at his shoulders
const RAIL_GUNNER = { back: 1.2, step: 1.45, grip: [0.22, -0.05, 0.8] };
// trG: a wagon's machine gun on its ring, laid as its gunner aims (rv.mgYaw / mgPitch: the vehicle loop; wagonMgPivot)
function wagonMg(rv) {
  const yaw = rv.mgYaw ?? rv.yaw, cp = Math.cos(rv.mgPitch || 0);
  trAim[0] = -Math.sin(yaw) * cp; trAim[1] = Math.sin(rv.mgPitch || 0); trAim[2] = -Math.cos(yaw) * cp;
  wagonMgPivot(rv, trAim, trP);
  mat4.compose(trG, trP[0], trP[1], trP[2], yaw, rv.mgPitch || 0, 0, 1, 1, 1);
}
function drawTrainCar(rv, eye, night, lights, keep, w) {
  const d = Math.hypot(rv.x - eye[0], rv.y - eye[1], rv.z - eye[2]);
  if (d > 1400 || !w) return;
  const wagon = rv.type === VT.TRAIN_CAR, far = d > 300;
  mat4.compose(trM, rv.x, rv.y, rv.z, rv.yaw, rv.pitch || 0, 0, 1, 1, 1);
  const sheet = trainSheet();   // (the cars modelled in full: writeTrainCar in models.js; what follows until they're in)
  if (sheet) {
    rv.wheel = (rv.wheel || 0) - ((rv.x - (rv.rolledX ?? rv.x)) * Math.sin(rv.yaw) + (rv.z - (rv.rolledZ ?? rv.z)) * Math.cos(rv.yaw)) / 0.42;   // (its wheels turn as far as it has run)
    rv.rolledX = rv.x; rv.rolledZ = rv.z;
  } else {   // (until the models have loaded: boxes)
    for (const bz of [-4.2, 4.2]) {   // the bogies and their wheels
      w.box(trM, 0, 0.5, bz, 2.3, 0.6, 2.9, TR_DARK, MAT.METAL);
      if (!far) for (const ax of [-0.85, 0.85]) for (const sd of [-0.75, 0.75]) w.box(trM, sd, 0.42, bz + ax, 0.14, 0.84, 0.84, TR_STEEL, MAT.METAL);
    }
    w.box(trM, 0, 0.95, 0, 2.9, 0.3, 12, TR_DARK, MAT.METAL);   // the frame
    if (wagon) {
      w.box(trM, 0, 1.08, 0, 2.9, 0.14, 11.6, [0.25, 0.22, 0.18], MAT.WOOD);   // its deck (1.15)
      for (const sd of [-1, 1]) w.box(trM, sd * 1.375, 1.575, 0, 0.25, 0.85, 12, TR_ARMOUR, MAT.PAINT, undefined, 0, 0, 0.45);
      for (const ez of [-5.875, 5.875]) w.box(trM, 0, 1.575, ez, 2.5, 0.85, 0.25, TR_ARMOUR, MAT.PAINT, undefined, 0, 0, 0.45);
      w.box(trM, 0, 1.75, -3.2, 1.9, 1.2, 1.9, TR_ARMOUR, MAT.PAINT, undefined, 0, 0, 0.4);   // the gun's raised ring
      // the gun in its shield, laid where it's aimed
      toWorld(rv.x, rv.y, rv.z, rv.yaw, 0, 2.75, 3.2, trP);
      mat4.compose(trG, trP[0], trP[1], trP[2], rv.turret ?? rv.yaw, rv.gun || 0, 0, 1, 1, 1);
      w.box(trG, 0, -0.25, 0, 1.3, 0.25, 1.3, TR_DARK, MAT.METAL);
      w.box(trG, 0, 0.2, -0.55, 1.5, 1.0, 0.12, TR_ARMOUR, MAT.PAINT, undefined, 0, 0, 0.45);
      for (const sd of [-0.62, 0.62]) w.box(trG, sd, 0.2, -0.1, 0.1, 0.9, 1.0, TR_ARMOUR, MAT.PAINT, undefined, 0, 0, 0.45);
      w.box(trG, 0, 0.05, -1.75, 0.13, 0.13, 2.6, TR_STEEL, MAT.METAL);
      // the machine gun on its post at the back, laid where its gunner aims (rv.mgYaw / mgPitch: the vehicle loop)
      const M = WAGON_MG;
      for (let k = 0; k < 10; k++) { const a = k * Math.PI / 5; w.box(trM, M.at[0] + Math.sin(a) * M.ring, 2.1, -M.at[1] + Math.cos(a) * M.ring, 0.06, 0.06, 0.4, TR_DARK, MAT.METAL); }   // (its ring, roughly)
      wagonMg(rv);
      w.box(trG, 0, 0, -0.1, 0.12, 0.16, 0.7, TR_DARK, MAT.METAL);   // (its receiver)
      w.box(trG, 0, 0.01, -0.75, 0.05, 0.05, 0.8, TR_STEEL, MAT.METAL);   // (its barrel)
      w.box(trG, 0, -0.02, 0.33, 0.24, 0.12, 0.08, TR_DARK, MAT.METAL);   // (its spade grips)
      w.box(trG, 0, 0.06, -0.2, 0.32, 0.36, 0.04, TR_ARMOUR, MAT.PAINT, undefined, 0, 0, 0.45);   // (its shield)
    } else {
      w.box(trM, 0, 2.05, -1.4, 2.4, 1.9, 8.6, TR_ARMOUR, MAT.PAINT, undefined, 0, 0, 0.45);   // the armoured hood
      w.box(trM, 0, 3.05, -1.4, 2.0, 0.12, 8.0, TR_DARK, MAT.METAL);   // (its louvred top)
      w.box(trM, 0, 2.35, 4.1, 3.0, 2.5, 3.4, TR_ARMOUR, MAT.PAINT, undefined, 0, 0, 0.45);   // the cab
      w.box(trM, 0, 3.0, 2.38, 2.2, 0.3, 0.06, TR_DARK, MAT.GLASS);   // (its slit)
      w.box(trM, 0.6, 3.35, -4.6, 0.35, 0.7, 0.35, TR_DARK, MAT.METAL);   // the exhaust stack
    }
  }
  if (wagon && !sheet) {   // the 30 mm gunner's firing step and the gun's grips at the breech's rear, going round with it
    toWorld(rv.x, rv.y, rv.z, rv.yaw, 0, 2.75, 3.2, trP);
    const t = rv.turret ?? rv.yaw, G2 = RAIL_GUNNER.grip;
    mat4.compose(trS, trP[0], trP[1], trP[2], t, 0, 0, 1, 1, 1);
    w.box(trS, 0, (RAIL_GUNNER.step + 1.15) / 2 - 2.75, RAIL_GUNNER.back, 0.8, RAIL_GUNNER.step - 1.15, 0.6, TR_DARK, MAT.METAL);   // (the step, deck to tread)
    w.box(trS, 0, RAIL_GUNNER.step - 2.75 - 0.015, RAIL_GUNNER.back, 0.84, 0.03, 0.64, TR_STEEL, MAT.METAL);   // (its tread plate)
    mat4.compose(trS, trP[0], trP[1], trP[2], t, rv.gun || 0, 0, 1, 1, 1);
    w.box(trS, 0, G2[1], (0.6 + G2[2]) / 2, 2 * G2[0] + 0.04, 0.04, 0.04, TR_STEEL, MAT.METAL);   // (the grips' bar, out from the breech)
    for (const sd of [-1, 1]) {
      w.box(trS, sd * (G2[0] - 0.08), G2[1], (0.6 + G2[2]) / 2, 0.035, 0.035, G2[2] - 0.55, TR_STEEL, MAT.METAL);   // (its arms back from the cradle)
      w.box(trS, sd * G2[0], G2[1], G2[2], 0.05, 0.05, 0.13, TR_DARK, MAT.RUBBER);   // (the grips)
    }
  }
  // lamps at the train's two ends (wagon, wagon, locomotive: TRAIN_CARS) - the outer wagon's front (-z: the wagons face
  // away from the locomotive) and the locomotive's (its front, -z, the other end): a pair of headlamps lit white the way
  // it runs, throwing its light ahead, red markers the other; the lamps between the cars stay dark. (The outer wagon by the ids, a train's cars following one
  // another: rv.car is a gunner's own wagon's alone, and by it the outer one had never lit)
  const on = night > 0.4 ? 1 : 0, ahead = (rv.vx || 0) * -Math.sin(rv.yaw) + (rv.vz || 0) * -Math.cos(rv.yaw);
  const end = wagon ? G.vehicles.get(rv.id + 1)?.type === VT.TRAIN_CAR : true, head = ahead > 0.2, lit = head ? TRAIN_LIT : TRAIN_TAIL, off = [0.6, 0.6, 0.55];
  if (sheet) { rv.lod = structLod(rv.x, rv.z, eye, structK()); rv.lit = on && end ? lit : null; writeTrainCar(w, rv); }
  else if (wagon) for (const sd of [-0.95, 0.95]) w.box(trM, sd, 1.75, -6.07, 0.24, 0.24, 0.08, on && end ? lit : off, on && end ? MAT.EMISSIVE : MAT.GLASS);   // (up on its end wall: its buffers stand out to 6.45 m below)
  else for (const ez of [-5.9, 5.9]) for (const sd of [-0.9, 0.9]) w.box(trM, sd, 1.55, ez, 0.25, 0.25, 0.06, on && ez < 0 ? lit : off, on && ez < 0 ? MAT.EMISSIVE : MAT.GLASS);
  if (on && end && head && d < 220) { const p = toWorld(rv.x, rv.y, rv.z, rv.yaw, 0, 1.2, 9, [0, 0, 0]); lights.push({ x: p[0], y: p[1], z: p[2], r: 20, cr: 1, cg: 0.92, cb: 0.75, i: 1.4, keep }); }
  if (!wagon) {
    // its diesel and its wheels over the joints (audio.train: the freight train's voice, following its speed), the brakes
    // squealing as it slows to a stop; its exhaust
    const sp = Math.hypot(rv.vx || 0, rv.vz || 0), slowing = sp < (rv.lastSp ?? sp) - 0.002 && sp < 2.5 && sp > 0.15;
    rv.lastSp = sp;
    if (d < 320) audio.train([rv.x, rv.y + 2, rv.z], d, G.frame, 'atrain' + rv.id, { speed: sp, brake: slowing ? 1 - sp / 2.5 : 0 });
    if (!G.benchFreeze && d < 600 && Math.random() < 0.25 + sp * 0.08) { const p = toWorld(rv.x, rv.y, rv.z, rv.yaw, 0.6, 3.8, 4.6, [0, 0, 0]); fx.convoySmoke(p[0], p[1], p[2], 0.25); }
  }
}
// ---- the cable cars' cabins (alpine; vehicles, VT.GONDOLA): a red cabin with a yellow band and a white roof, open
// windows all round (the riders sit in view), hung from its grip on the haul cable by a hanger that swings out round
// the pylons' crossheads; a beacon on the roof, and a lamp inside after dark. Origin: the middle of its floor.
const gondM = mat4.create(), hangM = mat4.create(), cableM = mat4.create();
const BAKED = [1, 1, 1];   // (a texture sheet's own colours)
function drawCabin(rv, eye, night, lights, keep, writer) {
  const d = Math.hypot(rv.x - eye[0], rv.y - eye[1], rv.z - eye[2]);
  if (d > 650 || MESH.cable_cabin === undefined) return;
  const sp = map.vehicleSpawns[rv.id], out = sp?.track ? 1 : -1;
  const moving = Math.hypot(rv.vx || 0, rv.vz || 0);
  // a little sway on the cable: more while it's moving
  rv.swayT = (rv.swayT || 0) + 0.016 * (0.6 + moving * 0.1);
  const roll = Math.sin(rv.swayT * 1.4 + rv.id) * 0.012 * (0.4 + moving * 0.12), pitch = Math.sin(rv.swayT * 1.1 + rv.id * 2) * 0.01;
  rv.swayP = pitch; rv.swayR = roll;   // (its riders sway with it: vehicleBody)
  mat4.compose(gondM, rv.x, rv.y, rv.z, rv.yaw, pitch, roll, 1, 1, 1);
  const lod = structLod(rv.x, rv.z, eye, structK());   // (its levels, as the desert structures')
  writer?.box(gondM, 0, 0, 0, 1, 1, 1, BAKED, MAT.CONCRETE, sm('cable_cabin', lod));
  if (night > 0.4) writer?.box(gondM, 0, 2.358, 0, 0.46, 0.012, 0.15, [1.5, 1.35, 1.05], MAT.EMISSIVE);   // (the lamp in its ceiling)
  // the hanger reaches out away from the line's middle (the model reaches to +X: turned about Y for the other cable)
  mat4.compose(hangM, rv.x, rv.y, rv.z, rv.yaw + (out > 0 ? 0 : Math.PI), 0, 0, 1, 1, 1);
  writer?.box(hangM, 0, 0, 0, 1, 1, 1, BAKED, MAT.CONCRETE, sm('cable_hanger', lod));
  // the beacon: steady by day, blinking after dark - easy to pick out against the snow
  const blink = night > 0.3 ? (Math.sin(G.time * 5 + rv.id) > 0.3 ? 1 : 0.15) : 0.8;
  writer?.box(gondM, 0, 2.86, 0.3, 0.18, 0.18, 0.18, [1.0 * blink + 0.1, 0.55 * blink + 0.05, 0.08], MAT.EMISSIVE);
  if (night > 0.4 && d < 200) { const p = toWorld(rv.x, rv.y, rv.z, rv.yaw, 0, 2.1, 0, [0, 0, 0]); lights.push({ x: p[0], y: p[1], z: p[2], r: 7, cr: 1, cg: 0.9, cb: 0.72, i: 1.2, keep }); }
}
// the cable cars' steelwork and stations (map.cableLines): the pylons' columns, their crossheads and sheaves, the bull
// wheels, the stations, the hold-down gantries; all on one texture sheet with the cabins (tools/blender/landmarks/cable.py)
function drawCableCars(eye, lights) {
  if (!map.cableLines || MESH.cable_station === undefined) return;
  const lit = renderer.E.night > 0.4;
  map.cableLines.forEach((L, li) => {
    // the rope's travel: how far along the line one of its cabins is (the bull wheels turn with it, still while the
    // cabins wait at the stations)
    let rope = 0;
    for (const rv of G.vehicles.values()) if (rv.type === VT.GONDOLA && map.vehicleSpawns[rv.id]?.line === li) { rope = Math.hypot(rv.x - L.pts[0][0], rv.z - L.pts[0][2]); break; }
    const k = structK();
    cachedDraw('cable' + li, `${eyeCell(eye)}|${k}|${lit}`, dyn, () => drawCableStill(L, eye, k, lit), true);   // pylons, wheel frames, stations, gantries
    for (const w of L.wheels) {   // the bull wheels turn with the rope
      if (Math.hypot(w.x - eye[0], w.z - eye[2]) > 600) continue;
      mat4.compose(cableM, w.x, w.base, w.z, rope / 1.9, 0, 0, 1, 1, 1);
      cablePart('wheel', structLod(w.x, w.z, eye, k));
    }
    for (const st of L.stations || []) {   // the lamps inside, lit by day too, and after dark those over its doors
      const d = Math.hypot(st.x - eye[0], st.z - eye[2]);
      if (d < 40) lights.push({ x: st.x, y: st.y + 3.5, z: st.z, r: 8, cr: 1, cg: 0.84, cb: 0.6, i: 0.9 });
      if (lit && d < 120) for (const e of [-5.1, 5.1]) lights.push({ x: st.x + Math.sin(st.yaw) * e, y: st.y + 4.1, z: st.z + Math.cos(st.yaw) * e, r: 8, cr: 1, cg: 0.86, cb: 0.62, i: 1.1 });
    }
  });
}
// one of its meshes where cableM stands (x, y, z, and how it's stretched, in its own space)
function cablePart(name, lod, x = 0, y = 0, z = 0, w = 1, h = 1) { dyn.box(cableM, x, y, z, w, h, w, BAKED, MAT.CONCRETE, sm('cable_' + name, lod)); }
// a tube of flanged sections, 3 m or so each, standing at x (from cableM) h tall: its radius r0 at the foot, r1 at the top
function cableTube(x, h, r0, r1, lod) {
  const n = Math.max(1, Math.min(lod === 2 ? 3 : 99, Math.round(h / 3)));
  for (let i = 0; i < n; i++) cablePart('column', lod, x, h * i / n, 0, 2 * (r0 + (r1 - r0) * i / n), h / n / 3);
  return n;
}
// what of a cable car line stands still, within each piece's draw distance, at its detail level (structLod: a pylon's
// crosshead and sheaves were ~1k triangles whole at any distance, and the line reaches across the map)
function drawCableStill(L, eye, k, lit) {
  const R0 = 0.62, R1 = 0.42;   // a pylon's column
  for (const p of L.pylons) {
    if (Math.hypot(p.x - eye[0], p.z - eye[2]) > 600) continue;
    const lod = structLod(p.x, p.z, eye, k), h = p.y1 - p.y0;
    mat4.compose(cableM, p.x, p.y0, p.z, L.yaw, 0, 0, 1, 1, 1);
    const n = cableTube(0, h, R0, R1, lod);
    cablePart('foot', lod);
    if (lod < 2) {   // the ladder, leaning in with the column
      const z = R0 + 0.2, lean = Math.atan2(R0 - R1, h);
      mat4.compose(cableM, p.x + Math.sin(L.yaw) * z, p.y0, p.z + Math.cos(L.yaw) * z, L.yaw, -lean, 0, 1, 1, 1);
      for (let i = 0; i < n; i++) cablePart('ladder', lod, 0, h * i / n, 0, 1, h / n / 3);
    }
    mat4.compose(cableM, p.x, p.y1, p.z, L.yaw, 0, 0, 1, 1, 1);
    cablePart('crosshead', lod);
  }
  for (const w of L.wheels) {
    if (Math.hypot(w.x - eye[0], w.z - eye[2]) > 600) continue;
    mat4.compose(cableM, w.x, w.base, w.z, L.yaw, 0, 0, 1, 1, 1);
    cablePart('frame', structLod(w.x, w.z, eye, k));
  }
  for (const st of L.stations || []) {   // the stations: their own building
    if (Math.hypot(st.x - eye[0], st.z - eye[2]) > 650) continue;
    const lod = structLod(st.x, st.z, eye, k);
    mat4.compose(cableM, st.x, st.y, st.z, st.yaw, 0, 0, 1, 1, 1);
    cablePart('station', lod);
    if (MESH.cable_lamps !== undefined && lod < 2) dyn.box(cableM, 0, 0, 0, 1, 1, 1, lit ? [1.6, 1.35, 0.95] : [1.0, 0.86, 0.6], MAT.EMISSIVE, sm('cable_lamps', lod));
  }
  for (const g of L.gantries) {
    if (Math.hypot(g.x - eye[0], g.z - eye[2]) > 500) continue;
    const lod = structLod(g.x, g.z, eye, k);
    mat4.compose(cableM, g.x, g.beam, g.z, L.yaw, 0, 0, 1, 1, 1);
    cablePart('gantry', lod);
    for (const q of g.posts) {
      mat4.compose(cableM, q[0], q[1], q[2], L.yaw, 0, 0, 1, 1, 1);
      cableTube(0, g.beam - 0.05 - q[1], 0.2, 0.2, lod); cablePart('foot', lod, 0, 0.3, 0, 0.36, 0.36);
    }
  }
}

// ---- shelves stand against a wall: when that wall is shot away, the shelf tips over backwards through the gap
// (books facing up). Only a wall the shelf really had on the intact map counts (ruins may lack one from the start).
let shelvesChecked = false;
const toppling = new Set();
// the tall pieces that stand against a wall and can topple through it: back panel's distance from the origin
const TALL = { shelf: 0.18, wardrobe: 0.3, dresser: 0.25 };
const wallBehind = (p) => {
  const k = TALL[p.t] + 0.24, bx = p.x + Math.sin(p.yaw) * k, bz = p.z + Math.cos(p.yaw) * k;   // just behind its back panel
  return map.queryBoxes(bx - 0.18, p.y + 0.4, bz - 0.18, bx + 0.18, p.y + 1.7, bz + 0.18, []).filter((b) => b.kind === KIND.WALL).map((b) => b.id);
};
function markShelfWalls() { for (const p of map.props) if (TALL[p.t] && !p.tilt) p.wall = wallBehind(p); }   // on the pristine map: the blocks' ids, so a destruction looks at those alone
function checkShelves(initial) {
  for (const p of map.props) {
    if (!TALL[p.t] || !p.wall?.length || p.tilt || toppling.has(p) || p.wall.some((id) => map.alive[id])) continue;
    p.pivot = -TALL[p.t];   // tip about the back bottom edge
    if (initial) p.tilt = Math.PI / 2;   // its wall was already gone when we joined
    else { p.fallV = 0.3; p.tilt = 0.001; toppling.add(p); }
  }
}
function updateToppling(dt) {
  if (!shelvesChecked && G.inGame) { checkShelves(true); shelvesChecked = true; renderer.refreshProps(); }
  if (!toppling.size) return;
  const moved = propsMoved; moved.length = 0;
  for (const p of toppling) {
    moved.push(p);
    p.fallV += dt * (2 + 9 * Math.abs(Math.sin(p.tilt)));   // slow start, then it goes
    p.tilt += p.fallV * dt;
    if (p.tilt >= Math.PI / 2) {
      p.tilt = Math.PI / 2; toppling.delete(p);
      audio.crumble([p.x, p.y, p.z]); fx.impact(p.x + Math.sin(p.yaw) * 1.5, p.y + 0.1, p.z + Math.cos(p.yaw) * 1.5, 0, 1, 0, 2, [0.45, 0.4, 0.33]);
    }
  }
  renderer.patchProps(moved);   // (only those moving: renderer.patchProps)
}
const propsMoved = [];

// ---- vehicles flatten signposts: a sign hit by a moving vehicle falls over in the direction it was struck ----
let signs = null;
const signsFalling = new Set();
// The server decides (the post's vehicle-only collider is crushed, like a fence); the sign falls the way the vehicle
// that hit it was going
function knockSign(b, v = null) {
  if (!signs) signs = map.props.filter((p) => p.t === 'sign');
  const sg = signs.find((p) => p.postId === b.id);
  if (!sg || sg.fallYaw !== undefined) return;
  if (!v) { let bd = 9; for (const rv of G.vehicles.values()) { const d = Math.hypot(rv.x - sg.x, rv.z - sg.z); if (d < bd) { bd = d; v = rv; } } }
  const sp = v ? Math.hypot(v.vx || 0, v.vz || 0) || v.speed || 4 : 4;
  const vx = v ? (v.vx ?? -Math.sin(v.yaw) * sp) : 1, vz = v ? (v.vz ?? -Math.cos(v.yaw) * sp) : 0;
  sg.fallYaw = Math.atan2(-vx, -vz); sg.tilt = -0.01; sg.fallV = 1.5 + Math.min(4, sp * 0.25);
  signsFalling.add(sg);
  fx_impactSign(sg);
}
// a telephone pole snapped at its foot (a tank, or a blast): it topples like a felled tree, away from whatever hit it,
// slowly at first (it's tall), and lies where it fell; its wires come down with it (drawWires)
function knockPole(b, v = null) {
  const p = map.props.find((q) => q.t === 'tpole' && q.boxId === b.id);
  if (!p || p.fallYaw !== undefined) return;
  let dir = (b.id * 2.399) % 6.283;
  if (!v) { let bd = 9; for (const rv of G.vehicles.values()) { const d = Math.hypot(rv.x - p.x, rv.z - p.z); if (d < bd) { bd = d; v = rv; } } }
  if (v) dir = Math.atan2(-(v.vx ?? -Math.sin(v.yaw)), -(v.vz ?? -Math.cos(v.yaw)));
  else if (G.lastBlast) dir = Math.atan2(G.lastBlast[0] - p.x, G.lastBlast[1] - p.z);
  p.fallYaw = dir; p.tilt = -0.01; p.fallV = 0.25; p.grav = 2.2; p.len = 7.2;
  signsFalling.add(p);
  fx.impact(p.x, p.y + 0.4, p.z, 0, 1, 0, 2, [0.3, 0.22, 0.14]);
  audio.crumble([p.x, p.y + 0.5, p.z]);
}
// a lamp post or street lamp run down by a tank (or blown over): it topples away from whatever hit it, the way it was
// going, and lies where it fell, its lamp dark. Drawn here each frame (a few boxes each); the standing one is gone
// from the static extras (its source reads visAlive).
const lampsDown = new Map();
const lampM = mat4.create(), lampR = mat4.create(), lampY = mat4.create();
function knockLamp(boxId, v = null) {
  const l = map.lamps.find((q) => q.boxId === boxId && (q.kind === 'post' || q.kind === 'street'));
  if (!l || lampsDown.has(boxId)) return;
  if (!v) { let bd = 9; for (const rv of G.vehicles.values()) { const d = Math.hypot(rv.x - l.x, rv.z - l.z); if (d < bd) { bd = d; v = rv; } } }
  let dx, dz;
  if (v) { const vx = v.vx ?? 0, vz = v.vz ?? 0, sp = Math.hypot(vx, vz); if (sp > 0.5) { dx = vx / sp; dz = vz / sp; } else { dx = -Math.sin(v.yaw); dz = -Math.cos(v.yaw); } }
  else if (G.lastBlast) { const ex = l.x - G.lastBlast[0], ez = l.z - G.lastBlast[1], e = Math.hypot(ex, ez) || 1; dx = ex / e; dz = ez / e; }
  else { const a = boxId * 2.399; dx = Math.sin(a); dz = Math.cos(a); }
  lampsDown.set(boxId, { l, dx, dz, phi: 0.03, w: v ? 0.9 : 1.4, landed: false });
  fx.impact(l.x, l.y + 0.5, l.z, 0, 1, 0, 2, [0.35, 0.35, 0.33]);
  audio.impact([l.x, l.y + 1, l.z], 0);
}
function drawFallenLamps(dt) {
  if (!lampsDown.size) return;
  const iron = [0.12, 0.12, 0.12], green = [0.17, 0.2, 0.18], dark = [0.3, 0.29, 0.26];
  for (const f of lampsDown.values()) {
    const l = f.l, top = l.kind === 'street' ? 5.4 : 4.2, rest = Math.PI / 2 - 0.05;
    if (!f.landed) {   // a tipped pole: gravity pulls harder the further it leans
      f.w += dt * (2.6 * Math.sin(f.phi) + 0.4); f.phi += f.w * dt;
      if (f.phi >= rest) {
        f.phi = rest; f.landed = true;
        const hx = l.x + f.dx * top, hz = l.z + f.dz * top;
        fx.impact(hx, l.y + 0.2, hz, 0, 1, 0, 3, [0.4, 0.37, 0.3]);
        if (!G.lampsBroken.has(map.lamps.indexOf(l))) audio.glass([hx, l.y + 0.3, hz]);   // (a lamp shot out has no glass left to break)
      }
    }
    // the fall: a turn of phi about the horizontal axis k = up x d (it takes up toward d), about the post's foot
    const kx = f.dz, kz = -f.dx, c = Math.cos(f.phi), s = Math.sin(f.phi), t = 1 - c;
    const R = lampR;
    R[0] = c + t * kx * kx; R[1] = s * kz;  R[2] = t * kx * kz;     R[3] = 0;
    R[4] = -s * kz;         R[5] = c;       R[6] = s * kx;          R[7] = 0;
    R[8] = t * kx * kz;     R[9] = -s * kx; R[10] = c + t * kz * kz; R[11] = 0;
    R[12] = l.x; R[13] = l.y; R[14] = l.z; R[15] = 1;
    mat4.compose(lampY, 0, 0, 0, Math.atan2(l.ax, l.az), 0, 0, 1, 1, 1);   // the lamp's own facing: local +z toward (ax, az)
    mat4.multiply(lampM, R, lampY);
    const w = writerFor(l.x + f.dx * top * 0.5, l.y + 1, l.z + f.dz * top * 0.5, top * 0.6);
    if (!w) continue;
    if (l.kind === 'post') {
      w.box(lampM, 0, 2.1, 0, 0.14, 4.2, 0.14, iron, MAT.METAL);
      w.box(lampM, 0, 4.15, 0.35, 0.1, 0.1, 0.8, iron, MAT.METAL);
      w.box(lampM, 0, 4.05, 0.7, 0.3, 0.12, 0.3, dark, MAT.METAL);
    } else {
      w.box(lampM, 0, 0.35, 0, 0.3, 0.7, 0.3, [0.32, 0.31, 0.29], MAT.CONCRETE);
      w.box(lampM, 0, 2.7, 0, 0.15, 5.4, 0.15, green, MAT.METAL);
      w.box(lampM, 0, 5.36, 0.75, 0.08, 0.08, 1.5, green, MAT.METAL);
      w.box(lampM, 0, 5.4, 1.5, 0.32, 0.14, 0.5, [0.15, 0.17, 0.15], MAT.METAL);
      w.box(lampM, 0, 5.3, 1.5, 0.24, 0.06, 0.4, dark, MAT.METAL);
    }
  }
}
function knockSigns(dt) {
  if (!signsFalling.size) return;
  const moved = propsMoved; moved.length = 0;
  for (const sg of signsFalling) {
    moved.push(sg);
    sg.fallV += dt * (sg.grav || 9) * Math.cos(sg.tilt);   // gravity pulls harder the further it leans
    sg.tilt -= sg.fallV * dt;
    if (sg.tilt <= -Math.PI / 2 + 0.06) {
      sg.tilt = -Math.PI / 2 + 0.06; signsFalling.delete(sg);
      const L = sg.len || 1.6;
      fx.impact(sg.x - Math.sin(sg.fallYaw) * L, sg.y + 0.1, sg.z - Math.cos(sg.fallYaw) * L, 0, 1, 0, sg.len ? 4 : 2, [0.4, 0.35, 0.28]);
      if (sg.len) { audio.impact([sg.x - Math.sin(sg.fallYaw) * L * 0.6, sg.y, sg.z - Math.cos(sg.fallYaw) * L * 0.6], 0); G.shake = Math.min(1.2, (G.shake || 0) + 0.15 * Math.max(0, 1 - Math.hypot(sg.x - G.pred.x, sg.z - G.pred.z) / 25)); }
    }
  }
  renderer.patchProps(moved);   // (a pole that isn't a prop: patchProps does the full refresh)
}
// ---- containers shoved by blasts: the collider moves at once (map.moveBox), the prop skids there, rocking ----
const shoved = [];
function shoveProp(id, move) {   // move: puts its collider in its new place (map.moveBox, or placeBox)
  const b = map.boxes[id], p = b.propObj;
  const from = p ? [p.x, p.y, p.z] : null;   // where it's drawn now (mid-slide, if it was already moving)
  move();
  G.movedBoxes.add(id); G.staticDirty = true;   // (patched in place: renderer.patchStatic's `moved`; a full rebuild cost 6-25 ms)
  if (!p) return;
  const to = [p.x, p.y, p.z], dist = Math.hypot(to[0] - from[0], to[2] - from[2]);
  stopSlide(p);
  p.x = from[0]; p.y = from[1]; p.z = from[2];
  shoved.push({ p, from, to, t: 0, dur: 0.35 + dist * 0.12, yaw0: p.yaw, kick: (Math.random() - 0.5) * 0.12 * Math.min(1, dist / 3) });
  audio.impact([from[0], from[1] + 1.2, from[2]], 3);
  fx.impact(from[0], from[1] + 0.3, from[2], 0, 1, 0, 3, [0.36, 0.32, 0.26]);
}
function stopSlide(p) { const i = shoved.findIndex((sv) => sv.p === p); if (i >= 0) shoved.splice(i, 1); }
// ---- containers on a transport's sling (shared/sling.js; E.CARGO) ----
// The colliders follow the events as they arrive (cargoEvent), as the pilot's predicted load does; what's seen follows the
// interpolated timeline (cargoShown): lifted, the prop stands there until its load is first drawn (G.cargo: load id ->
// box, updateVehiclesRender), and set down it's shown again as the load goes, easing onto the ground over a moment
function cargoEvent(kind, box, at) {
  const b = map?.boxes[box];
  if (!b) return;
  if (kind === 2) { shoveProp(box, () => map.placeBox(box, ...at)); return; }
  if (b.propObj) stopSlide(b.propObj);
  if (kind === 0) { map.alive[box] = 0; return; }
  map.placeBox(box, ...at); map.alive[box] = 1;
}
function cargoShown(e, quiet) {
  const b = map.boxes[e.box], rv = G.vehicles.get(e.id);
  if (!b) return;
  if (e.kind === 0) { G.cargo.set(e.id, e.box); if (rv) rv.gone = false; return; }
  if (G.cargo.get(e.id) === e.box) G.cargo.delete(e.id);
  G.visAlive[e.box] = 1; G.movedBoxes.add(e.box); G.staticDirty = true;
  if (rv) rv.gone = true;
  const p = b.propObj, [x, y, z] = e.at;
  if (rv && p && map.alive[e.box] && !quiet && Math.hypot(rv.x - x, rv.y - y, rv.z - z) < 4) {
    const to = [p.x, p.y, p.z];
    stopSlide(p);
    p.x = rv.x; p.y = rv.y; p.z = rv.z;
    shoved.push({ p, from: [rv.x, rv.y, rv.z], to, t: 0, dur: 0.18, yaw0: p.yaw, kick: 0, still: true });
  }
  if (quiet) return;
  const k = clamp(e.speed / 20, 0.08, 1), wet = y < WATER_LEVEL - 0.3 && !(map.iceY != null && y >= map.iceY - 0.3);
  audio.cargoLand([x, y + 1, z], k);
  if (wet) { fx.splashExplosion(x, z, false); return; }
  for (let i = 0; i < 6; i++) { const a = i * 1.05; fx.impact(x + Math.cos(a) * 2.4, y + 0.15, z + Math.sin(a) * 2.4, 0, 1, 0, 1 + 3 * k, [0.36, 0.32, 0.26]); }
  if (k > 0.3) G.shake = Math.min(1.2, (G.shake || 0) + 0.6 * k * Math.max(0, 1 - Math.hypot(x - G.pred.x, z - G.pred.z) / 40));
}
function updateShoved(dt) {
  if (!shoved.length) return;
  const moved = propsMoved; moved.length = 0;
  for (let i = shoved.length - 1; i >= 0; i--) {
    const sv = shoved[i], p = sv.p;
    moved.push(p);
    sv.t += dt;
    const u = Math.min(1, sv.t / sv.dur), e = 1 - (1 - u) * (1 - u);   // fast off the mark, grinding to a stop
    p.x = sv.from[0] + (sv.to[0] - sv.from[0]) * e; p.z = sv.from[2] + (sv.to[2] - sv.from[2]) * e;
    p.y = sv.from[1] + (sv.to[1] - sv.from[1]) * e + (sv.still ? 0 : Math.sin(u * Math.PI) * 0.12);
    p.yaw = sv.yaw0 + sv.kick * e;
    if (!sv.still && Math.random() < dt * 14 && u < 0.9) fx.impact(p.x, p.y + 0.1, p.z, 0, 1, 0, 1, [0.36, 0.32, 0.26]);   // dust along the drag
    if (u >= 1) shoved.splice(i, 1);
  }
  renderer.patchProps(moved);
}
// ---- props knocked loose by vehicles (client-side visuals; the collider is gone on both sides) ----
// Oil barrels fly along the vehicle's path, bounce with a clang and roll onto their side. Round hay bales are shoved
// ahead, tumble over and roll on along the ground on their curved side until they run out of speed.
let flyProps = [];
const bTmp = new Float32Array(16);
const LOOSE = {
  barrel: { cy: 0.445, r: 0.3, sound: 3 },   // r: centre height lying at rest
  hay: { cy: 0.7, r: 0.7, sound: 0 },
};
function launchProp(b, vx, vz) {
  const p = map.props.find((q) => (q.t === 'barrel' || q.t === 'hay') && q.boxId === b.id);
  if (!p) return;
  const L = LOOSE[p.t], s = p.s || 1, hay = p.t === 'hay';
  if (p.h === undefined) p.h = propSeed(p);   // same look as the standing one
  const look = PROP_LOOK[p.t], base = look.cols[Math.floor(p.h * look.cols.length)], k = 0.85 + p.h * 0.3;
  const sp = Math.hypot(vx, vz), fx2 = sp > 0.3 ? vx / sp : Math.sin(p.yaw), fz2 = sp > 0.3 ? vz / sp : Math.cos(p.yaw), side = Math.random() * 2 - 1;
  const push = hay ? 1.5 + sp * 0.8 : 2.5 + sp * 0.95, lat = hay ? 0.15 : 0.35;
  // a bale turns to roll the way it's pushed (its axis across the path); a barrel keeps its heading and tumbles
  const yaw = hay ? Math.atan2(fx2, fz2) : p.yaw;   // local +z (where the top rolls to) = the push direction
  flyProps.push({
    kind: p.t, s, x: p.x, y: p.y + L.cy * s, z: p.z, yaw, pitch: 0, roll: 0,
    vx: fx2 * push - fz2 * side * sp * lat, vy: hay ? 1.2 + sp * 0.12 : 3 + sp * 0.28 + Math.random() * 1.5, vz: fz2 * push + fx2 * side * sp * lat,
    wy: (Math.random() - 0.5) * (hay ? 1.5 : 6), wp: hay ? push / (L.r * s) : (4 + sp * 0.5) * (Math.random() < 0.5 ? -1 : 1), wr: (Math.random() - 0.5) * (hay ? 1.2 : 5),
    col: [base[0] * k, base[1] * k, base[2] * k], mat: look.mat, t: 0, rest: false, bounced: 0,
    info: !hay && isFuel(p) ? FUEL_INFO + (p.char || 0) : 0, fire: 0,
  });
  if (flyProps.length > 16) flyProps.shift();
  if (L.sound) audio.impact([p.x, p.y + 0.5, p.z], L.sound);
  fx.impact(p.x, p.y + 0.5, p.z, fx2, 0.5, fz2, 2, hay ? [0.62, 0.52, 0.28] : [0.3, 0.28, 0.24]);   // a puff of chaff / a scrape of rust
}
// a ground vehicle's hull (its collision circles) shoves a loose prop it runs into again: pushed clear and set moving
function pushLoose(f, L, hay) {
  const pr = L.r * f.s * (hay ? 1 : 1.4);   // footprint radius (a barrel on its side is longer than it is tall)
  for (const rv of G.vehicles.values()) {
    const D = VDEF[rv.type];
    if (!rv.alive || !D.ground || Math.abs(rv.y - f.y) > 3) continue;
    const vvx = rv.vx || 0, vvz = rv.vz || 0, fx = -Math.sin(rv.yaw), fz = -Math.cos(rv.yaw);
    for (const oz of D.circles) {
      const cx = rv.x + fx * oz, cz = rv.z + fz * oz, dx = f.x - cx, dz = f.z - cz, d = Math.hypot(dx, dz), minD = D.radius + pr;
      if (d >= minD) continue;
      const nx = d > 1e-3 ? dx / d : fx, nz = d > 1e-3 ? dz / d : fz;
      f.x = cx + nx * minD; f.z = cz + nz * minD;                       // out of the hull
      const closing = (vvx - f.vx) * nx + (vvz - f.vz) * nz;              // how fast the hull is coming at it
      if (closing > 0.2) {
        f.vx += nx * closing * 1.25 + vvx * 0.15; f.vz += nz * closing * 1.25 + vvz * 0.15;
        f.vy = Math.max(f.vy, hay ? 0.6 + closing * 0.08 : 1.5 + closing * 0.2);
        if (!hay) { f.wp += (Math.random() - 0.5) * 8; f.wy += (Math.random() - 0.5) * 4; }
        else if (closing > 3) fx_chaff(f);
        f.rest = false; f.t = Math.min(f.t, 8);                          // kicked around: it stays a while longer
      }
    }
  }
}
function fx_chaff(f) { fx.impact(f.x, f.y, f.z, 0, 0.6, 0, 1, [0.62, 0.52, 0.28]); }
function updateLooseProps(dt) {
  for (let i = flyProps.length - 1; i >= 0; i--) {
    const f = flyProps[i], L = LOOSE[f.kind], hay = f.kind === 'hay';
    f.t += dt;
    if (f.t > (hay ? 40 : 26)) { flyProps.splice(i, 1); continue; }
    pushLoose(f, L, hay);
    if (f.fire > 0) { f.fire -= dt; fx.fire(f.x, f.y, f.z, 0.5 * Math.min(1, f.fire / 2), dt, false); }   // (a red one blown up: burning still)
    if (f.rest) continue;
    f.vy -= 9.8 * dt;
    f.x += f.vx * dt; f.y += f.vy * dt; f.z += f.vz * dt;
    f.yaw += f.wy * dt; f.pitch += f.wp * dt; f.roll += f.wr * dt;
    const g = map.groundAt(f.x, f.z, f.y) + L.r * f.s;
    if (f.y < g) {
      f.y = g;
      if (f.vy < -1.5 - 9.8 * dt) {   // bounce, losing most of its speed (one frame of gravity is not a bounce)
        f.vy = -f.vy * (hay ? 0.2 : 0.32); const keep = hay ? 0.8 : 0.62; f.vx *= keep; f.vz *= keep; f.wr *= 0.4; f.wy *= 0.6; f.bounced++;
        if (!hay) { f.wp *= 0.5; if (f.bounced < 4) audio.impact([f.x, f.y, f.z], 1); }
      } else {
        f.vy = 0;
        const sp = Math.hypot(f.vx, f.vz), fr = Math.exp(-dt * (hay ? 0.9 : 2.2));
        f.vx *= fr; f.vz *= fr; f.wy *= fr; f.wr = 0;
        f.roll += (Math.round(f.roll / Math.PI) * Math.PI - f.roll) * Math.min(1, dt * 6);
        if (hay) {   // rolling on its curved side: turns to roll the way it's going, spin matches the ground speed
          if (sp > 0.4) {
            const want = Math.atan2(f.vx, f.vz);
            let dy = wrapAngle(want - f.yaw); if (Math.abs(dy) > Math.PI / 2) dy = wrapAngle(dy + Math.PI);   // a bale rolls either way round
            f.yaw += dy * Math.min(1, dt * 4);
          }
          const fwd = f.vx * Math.sin(f.yaw) + f.vz * Math.cos(f.yaw);   // along the bale's rolling direction
          f.wp = fwd / (L.r * f.s);
        } else {     // a barrel settles onto its side
          const tp = Math.round((f.pitch - Math.PI / 2) / Math.PI) * Math.PI + Math.PI / 2;
          f.pitch += (tp - f.pitch) * Math.min(1, dt * 6);
        }
        if (sp < 0.15) { f.rest = true; f.wp = 0; }
      }
    }
  }
}
function drawLooseProps() {
  for (const f of flyProps) {
    const mesh = MESH[f.kind]; if (mesh === undefined) continue;
    mat4.compose(bTmp, f.x, f.y, f.z, f.yaw, f.pitch, f.roll, f.s, f.s, f.s);
    dyn.box(bTmp, 0, -LOOSE[f.kind].cy, 0, 1, 1, 1, f.col, f.mat, mesh, 0, 0, f.info);   // mesh origin is its base
  }
}

// fence destroyed (by a vehicle driving through): the nearest moving vehicle sets which way the planks fly
function fenceSmashed(b, v = null) {
  const fe = map.props.find((p) => p.t === 'fence' && p.boxId === b.id);
  if (!fe) return;
  if (!v) { let bd = 9; for (const rv of G.vehicles.values()) { const d = Math.hypot(rv.x - fe.x, rv.z - fe.z); if (d < bd) { bd = d; v = rv; } } }
  const vx = v ? (v.vx || -Math.sin(v.yaw) * 6) : 0, vz = v ? (v.vz || -Math.cos(v.yaw) * 6) : 0;
  smashFence(fe, vx, vz);   // the prop itself disappears with its box (visibility), and comes back when the round resets
}
// a smashed fence section: rails and posts fly off as planks in the direction the vehicle was going
function smashFence(fe, vx, vz) {
  const ax = Math.sin(fe.yaw), az = Math.cos(fe.yaw);   // the section runs along its local z
  const sp = Math.hypot(vx, vz) || 1, k = Math.min(1.4, sp / 8);
  const wood = [0.36, 0.3, 0.22];
  const plank = (t, y, len, thick, tall) => {
    const px = fe.x + ax * t, pz = fe.z + az * t;
    fx.chunk(px, fe.y + y, pz, vx * (0.5 + Math.random() * 0.5) * k + (Math.random() - 0.5) * 2, 2 + Math.random() * 3 * k, vz * (0.5 + Math.random() * 0.5) * k + (Math.random() - 0.5) * 2,
      tall ? thick : len, tall ? len : thick, thick, wood, MAT.TIMBER, 5 + Math.random() * 3);
  };
  for (const t of [-0.75, 0.75]) { plank(t, 0.95, 1.5, 0.08, false); plank(t, 0.5, 1.5, 0.08, false); }   // rails, snapped in two
  for (const t of [-1.5, 1.5]) plank(t, 0.6, 1.2, 0.12, true);                                         // posts
  fx.impact(fe.x, fe.y + 0.6, fe.z, vx / sp, 0.4, vz / sp, 2, wood);
  audio.impact([fe.x, fe.y + 0.6, fe.z], 2);
}
function fx_impactSign(sg) {   // splinters where the post snaps
  fx.impact(sg.x, sg.y + 0.4, sg.z, 0, 1, 0, 2, [0.34, 0.27, 0.18]);
  audio.impact([sg.x, sg.y + 0.5, sg.z], 2);
}

let leafAcc = 0;
// leaves shed by the broadleaf and birch crowns near the viewer: a few drifting down on a calm day, a stream torn off
// and carried away in a storm (the leaf particle rides the wind like the storm debris, flutters down when it's calm)
function driftLeaves(dt, eye) {
  const ws = G.env.windSpeed, storm = clamp((ws - 7.5) / 4.5, 0, 1);
  leafAcc += dt * (2 + ws * 0.25 + storm * 30) * fx.ambient;
  const wx = Math.cos(G.env.windDir), wz = Math.sin(G.env.windDir);
  for (let guard = 0; leafAcc >= 1 && guard < 8 && fx.weatherSlots > 0; guard++) {
    leafAcc -= 1;
    const F = renderer.foliage, n1 = F[1].list.length, n2 = F[2].list.length;   // (foliage is indexed by tree type)
    if (!n1 && !n2) return;
    const f = Math.random() * (n1 + n2) < n1 ? F[1] : F[2];
    for (let tries = 0; tries < 6; tries++) {
      const t = f.list[Math.floor(Math.random() * f.list.length)];
      if (!t || t.fall || Math.hypot(t.x - eye[0], t.z - eye[2]) > 28 + storm * 12) continue;
      const a = Math.random() * 6.283, rr = Math.random() * (t.r || 2), v = ws * (0.12 + storm * 0.5);
      const c = Math.random() < storm * 0.5 ? [0.16 + Math.random() * 0.1, 0.24 + Math.random() * 0.06, 0.07]   // torn off green
        : f.type === 2 ? [0.62, 0.55, 0.2] : LEAF_COLS[Math.floor(Math.random() * LEAF_COLS.length)];
      fx.spawn({ x: t.x + Math.cos(a) * rr, y: t.y + t.h * (0.55 + Math.random() * 0.3), z: t.z + Math.sin(a) * rr, vx: wx * v, vy: -0.6, vz: wz * v,
        type: LEAF, s0: 0.06 + Math.random() * 0.04, life: 6 + Math.random() * 4, c0: c, a: 1, grav: -1.2, rv: (Math.random() - 0.5) * 10, weather: true });
      break;
    }
  }
  leafAcc %= 1;   // drop missed emissions when the weather budget is full
}

// The static instances are patched afterwards, not rebuilt (renderer.patchStatic; buildExtraStatic finds the boxes that
// came back): on Deploy the welcome restates the map the title was watching, and a rebuild in full there was the
// deploy screen's hitch (68 ms of the page's own work on an M1, up to 435). So what a patch can't see is handed to it:
// the shoved containers resetMap puts back, and the lamps it mends (their sources drawn again).
function resetWorldState() {   // (the ground itself is drawn anew by whoever calls: once, with the craters it has by then)
  for (const b of map.loose) if (b.orig) G.movedBoxes.add(b.id);   // (carried off by a transport)
  for (const b of map.boxes) if (b.home && (b.min[0] !== b.home[0] || b.min[1] !== b.home[1] || b.min[2] !== b.home[2])) G.movedBoxes.add(b.id);
  for (const i of G.lampsBroken) extras.redo.add(i);
  resetMap(map);
  G.visAlive.set(map.alive);   // fallen-mast colliders stay hidden
  for (const t of map.towers) t.anim = null;
  for (const d of map.doors) d.ang = 0;
  for (const p of map.props) if (p.t === 'sign' || p.t === 'tpole') { delete p.fallYaw; delete p.tilt; delete p.fallV; }   // signs and poles stand again
  signsFalling.clear(); renderer.refreshProps?.();
  renderer.clearGroundFx();
  depotPads();
  renderer.resetTrees();
  fx.clearDebris();
  G.lampsBroken.clear();
  burns.length = 0;   // (renderer.resetTrees above took the charring off)
  clearDrums();
  G.staticDirty = true;   // (patched where it can be: updateStatic falls back to a rebuild in full when it can't)
}

// file: the map the server built, as it sent it. Without one (the title screen's scenery while the server's offline,
// offlineWorld) the level is generated here, and nothing is ever played on that.
function initWorld(level, file = null, createMap = null) {
  const first = !renderer;
  const had = file && unpacked?.hash === file.hash ? unpacked : null; unpacked = null;
  const data = had ? had.data : file ? decodeMap(file.bytes) : null;
  map = had ? had.map : data ? liveMap(data) : createMap(level);
  map.hash = file?.hash ?? null;
  G.startTickets = data?.saved?.tickets ?? START_TICKETS;   // (a saved map's own: the ticket bars fill from it)
  MAP_SIZE = map.size; PLAY_BOUND = map.playBound;
  if (first) boot('map built');
  G.seed = map.seed;
  furniture = wireSpans = signs = pipeSegs = null; shelvesChecked = false;
  toppling.clear(); signsFalling.clear(); lampsDown.clear(); G.lampsBroken.clear(); burns.length = 0; drums.clear(); birds.flocks.length = 0; instCache.clear(); craterPts.length = 0; beamCache.length = 0;
  $('#sheetName').textContent = `SHEET ${levelLabel(level)}`;
  G.visAlive = map.alive.slice();
  G.flags = map.flags.map(() => ({ owner: -1, cap: 0 }));
  G.holds = (map.railways || []).map(() => ({ owner: -1, cap: 0, contested: false }));   // (the armoured train's, on each railway)
  // Where the scenery past the edge stands (shared/placement.js): as the server worked it out and sent it beside the map, else here
  let S = null;
  if (file?.scenery) try { S = decodeMap(file.scenery); } catch (e) { console.warn('Gridline: the scenery sent with the map', e); }
  if (S?.v !== SCENERY_V) S = placeScenery(map);
  settleScenery(map, S);
  if (map.wreck) map.bushes = map.bushes.filter((b) => !wreckCovers(map.wreck, b.x, b.z, 1.5));   // (the crashed airliner flattened the bushes it came down on)
  // the solid showpieces (liveMap found them)
  dam.D = map.dam; if (dam.D) dam.D.strips = S.strips;   // (its reservoir's water)
  plant.P = map.plant; refinery.Q = map.refinery;
  rocket.Q = map.rocket; rocket.t0 = null;   // (its rocket back on the mount)
  // and the rest, each piece's state as a round finds it
  port.Q = S.port; regatta.Q = S.regatta; oilrig.Q = S.oilrig; oilrig.acc = 0; digger.Q = S.excavator; digger.acc = 0;
  rail.Q = S.railway; horizon.list = S.plumes.map((p) => ({ ...p, acc: 0, fire: 0, warm: -1 }));
  balloons.F = S.balloons; gliders.F = S.gliders; airship.C = S.airship; wreckShip.Q = S.freighter; scope.S = S.telescope;
  jump.Q = S.skijump; lift.L = S.chairlift; farm.list = S.turbines; falls.Q = S.waterfall; falls.acc = 0; castle.Q = S.castle; solar.Q = S.solar;
  arty.A = S.artillery; arty.prev = null; aval.S = S.avalanches; aval.prev = null;
  navy.C = S.warships; navy.prev = null; pulse.d.clear(); flypast.t0 = null; air.down.clear(); air.prev = null;
  convoy.Q = S.convoy; convoy.V = null; convoy.warm = -1;
  carriers.map = map; carriers.list = S.carriers.map((C) => ({ C, pose: {}, jet: {}, args: {}, launched: -1, wakeAcc: 0 }));
  med.S = S.medevac; med.hist.length = 0; med.prev = null; med.amb.length = 0; med.boat.length = 0;
  rkt.S = S.mlrs; rkt.prev = null; rkt.acc.clear();
  sup.S = S.supply; sup.fire = 0;
  kite.S = S.kites; kite.prev = null; kite.lorry = [null, null];
  vil.Q = S.village; vil.prev = null; vil.fire.length = 0; vil.acc.length = 0; vil.fl.length = 0; vil.next = 0;
  clash.Q = S.armour; clash.plans.clear(); clash.prev = null; clash.v.length = 0; clash.acc.length = 0; clash.fl.length = 0;
  sea.L = S.seaLane; sea.n = -1; sea.prev = null;
  dog.F = S.dogfight; dog.n = -1; dog.prev = null;
  night.P = S.night; night.next = null; flare.F = S.flares;
  const sky = skyHeight(map, S);
  air.W = S.airwar; air.flak = 0;
  surf.S = S.landing; surf.fire = 0;
  drop.F = paradropField(map, sky); drop.flak = 0;
  // (never a bomb on a hospital)
  bmb.F = bomberField(map, sky, (x, z) => med.S.some((M) => M && (M.sea ? Math.abs(x - M.ship.x) < 60 && Math.abs(z - M.ship.z) < 110
    : Math.hypot(x - M.pad.x, z - M.pad.z) < 110 || Math.hypot(x - M.lz.x, z - M.lz.z) < 50))); bmb.prev = null; bmb.flak = 0;
  if (fine(map) && !map._weeds) { map._weeds = true; map.props.push(...weedsOf(map)); }
  if (map.outcrops.length && !map._ferns) { map._ferns = true; map.props.push(...plantsOf(map.outcrops, map.heightAt)); }
  try {
    if (renderer) renderer.setMap(map);
    else { renderer = new Renderer(canvas, map, settings.quality, !G.inGame && settings.gfx === 'auto'); renderer.titleLight = settings.gfx === 'auto'; if (renderer.noTaa) withoutTaa(); renderer.setPostFx(settings.post); renderer.stageMark = pm; hdtex.attach(renderer); boot('renderer created (shaders compiled)'); if (renderer.light && renderer.beside) { if (!gov) startGovernor(); renderer.moreShaders(false, true); }   /* (the next programs begun while the world is made: the driver had stood idle) */ requestAnimationFrame(streamDetail); }   // (stageMark: the parts of a static rebuild in BF.prof and telemetry)
  }
  catch (e) { graphicsFailed('Graphics init failed: ' + e.message); throw e; }
  fx = new Effects(map);
  depotPads();
  G.mapImageDue = true;   // the minimap / deploy-map image: built just after the first frame, not before it
  markShelfWalls();
  hud.initFlags(map);
  drawContours();
  loadShowMeshes();   // (the new biome's scenery, if not here yet)
  askCrags(); askMud();
  if (first) boot('world ready');
}

// static decor: flag poles/bases and town lamp posts (lamps glow at night)
// The static pieces drawn over the colliders (bridge decks and trestles, staircases, roofs, window and door frames,
// house trim, ammo crates, lamps), as sources: each source draws one thing and reads which boxes still stand through
// A(id), so a rebuild runs again only the sources whose boxes changed since the last one (a destroyed block re-ran
// every source on the map: ~6 ms of a ~9 ms rebuild). Lamp sources also run again when the lamps go on or off.
const extras = { map: null, srcs: [], byBox: new Map(), vis: null, lampsOn: null, cur: null, lampSrc: [], redo: new Set() };   // (lampSrc: each lamp's source; redo: lamps shot out since)
const extraA = (id) => {   // does box id stand? (and the running source depends on it)
  const cur = extras.cur;
  if (!cur.deps.has(id)) { cur.deps.add(id); let l = extras.byBox.get(id); if (!l) extras.byBox.set(id, l = []); l.push(cur); }
  return G.visAlive[id];
};
const extraPush = (a) => extras.cur.items.push(a);
// Works out again the extra sources whose boxes changed, and says what changed: { full: every source was run (a new
// map), boxes: the ids whose visibility changed, srcs: the indices of the sources run again } - for renderer.patchStatic
function runExtra(s) {
  extras.cur = s; s.items.length = 0; s.fn(); extras.cur = null;
  for (let i = 0, n = s.items.length; i < n; i++) { const a = s.items[i]; if (a[3] || a[7]) { const b = Float32Array.from(a); b[15] = -1; s.items.push(b); } }   // (a tapered box goes in twice: BOX_VS uCorner)
}
const extrasStale = () => extras.map !== map || !extras.vis || extras.vis.length !== G.visAlive.length;
// a new map's sources, all of them, some at a time. What falls meanwhile is a difference from `vis` like any later one
function* extrasWork() {
  if (ahead.map === map && ahead.work) { const w = ahead.work; ahead.work = null; yield* w; }   // (begun while the shaders compiled: on from there)
  ahead.map = null;
  yield* houseDetailWork(map);
  Object.assign(extras, { map, srcs: [], byBox: new Map(), vis: G.visAlive.slice(), lampsOn: G.lampsOn, lampSrc: [], fresh: false });
  extras.redo.clear();
  defineExtraSources((fn, lamp = false) => { const s = { fn, lamp, deps: new Set(), items: [] }; extras.srcs.push(s); return s; }, extraA, extraPush);
  yield;
  for (const s of extras.srcs) { runExtra(s); yield; }
  extras.fresh = true;   // (all of them new: the next build says so)
}
// A new map's buildings laid out ahead of its first frame, a slice a refresh with the picture before it left standing: at once, they
// were most of the longest stop at a change of map (~270 ms of 450 on a slow laptop), every button dead for it. True while it goes on. Never while
// one's soldier is alive; if anything throws, that frame does it all at once as before
const LAY_SLICE = 11;
const lay = { map: null, work: null };
function layStatic() {
  if (!map || !renderer || renderer.map !== map || G.alive || (lay.map === map && !lay.work)) return false;
  if (lay.map !== map) { lay.map = map; lay.work = extrasStale() ? (function* () { yield* extrasWork(); yield* renderer.looksWork(G.visAlive); yield true; if (G.staticDirty) { updateStatic(true); yield true; renderer.propsNow(); } })() : null; note('map laid out'); }
  if (!lay.work) return false;
  laySlice();
  if (lay.work && !G.firstFrame) soon(layOn);
  return true;
}
function laySlice() {
  const t0 = performance.now();
  try { while (lay.work && performance.now() - t0 < LAY_SLICE) { const q = lay.work.next(); if (q.done) lay.work = null; else if (q.value) break; } }   // (sorted into cells and handed to the GPU in a refresh of its own)
  catch (e) { lay.work = null; extras.cur = null; extras.map = null; guard.fail('map laid out', e); }
}
// (before the first picture there's nothing to leave the rest of a frame to: on at once)
function layOn() { if (!lay.work || G.firstFrame || G.alive || lay.map !== map || renderer?.map !== map) return; laySlice(); if (lay.work) soon(layOn); }
function buildExtraStatic() {
  const changed = { full: false, boxes: [], srcs: [] };
  if (lay.work && !extras.fresh) { lay.work = null; extras.map = null; }   // (wanted now, half done: all of it at once)
  if (extrasStale()) { const w = extrasWork(); while (!w.next().done); }
  if (extras.fresh) changed.full = true;
  {
    const dirty = new Set(), vis = extras.vis;
    for (let i = 0; i < vis.length; i++) if (vis[i] !== G.visAlive[i]) { vis[i] = G.visAlive[i]; changed.boxes.push(i); for (const s of extras.byBox.get(i) || []) dirty.add(s); }
    if (extras.lampsOn !== G.lampsOn) { extras.lampsOn = G.lampsOn; for (const s of extras.srcs) if (s.lamp) dirty.add(s); }
    for (const i of extras.redo) if (extras.lampSrc[i]) dirty.add(extras.lampSrc[i]);
    extras.redo.clear();
    for (const s of dirty) runExtra(s);
    if (!changed.full) for (const s of dirty) changed.srcs.push(extras.srcs.indexOf(s));
  }
  extras.fresh = false;
  return changed;
}
// the extra pieces as one list, and how many each source gave (renderer.updateStatic's groups)
function extraStaticList() {
  extraStatic.length = 0;   // (the same list refilled: the renderer reads it in updateStatic and keeps none of it)
  for (const s of extras.srcs) for (const a of s.items) extraStatic.push(a);
  return extraStatic;
}
const extraGroups = () => extras.srcs.map((s) => s.items.length);
// After a destruction the renderer patches its static instances in place (renderer.patchStatic: the boxes that went or
// came back and the extra sources run again); a rebuild in full (the sort into cells: 30-50 ms a destruction on an
// iPhone) only when it can't, or when G.staticFull says so (a new map or round, the looks changed, a box moved).
// the daylight in the houses, kept up with what stands and which doors are open (public/js/roomlight.js)
function updateRooms() { renderer.updateRooms(G.visAlive); pm('rooms'); }
function updateStatic(propsLater = false) {
  const ch = buildExtraStatic(); pm('static.extra');
  const patched = !G.staticFull && !ch.full && renderer.patchStatic(G.visAlive, ch.boxes, ch.srcs.map((g) => ({ g, items: extras.srcs[g].items })), G.movedBoxes);
  G.movedBoxes.clear();   // (a full rebuild finds moved boxes itself: updateStatic re-looks a box whose instance isn't where it is)
  if (!patched) {
    renderer.updateStatic(G.visAlive, extraStaticList(), extraGroups(), propsLater); pm('static.update');
    const why = G.staticFull || (ch.full ? 'new map' : renderer.patchFail || 'unknown');   // (telemetry: why a full rebuild ran)
    G.rebuilds[why] = (G.rebuilds[why] || 0) + 1; note('static rebuild: ' + why);
  } else { G.rebuilds.patched = (G.rebuilds.patched || 0) + 1; note('static patch'); }
  G.staticDirty = false; G.staticFull = false;
  return true;
}
// A masonry bridge (map.js: a base map's viaduct marked 'arch', br.stone): round arches between its stout piers and
// the banks, each a ring of voussoirs with the spandrels filled up to a stone deck, solid parapets; a deck section
// destroyed takes its slab, parapets and the masonry under it with it, a pier its shaft
const BR_STONE = [0.55, 0.53, 0.49], BR_DARK = [0.47, 0.45, 0.42];
function stoneBridge(br, A, push, m, dx, dz, yaw, L, seg, w, rx, rz, lay) {
  const ux = dx / L, uz = dz / L, n = br.deck.length;
  const at = (s, y, sx, sy, sz, col, pitch = 0) => { const a = new Float32Array(BOX_STRIDE); mat4.compose(m, br.a[0] + ux * s, y, br.a[1] + uz * s, yaw, pitch, 0, sx, sy, sz); lay(sx); a.set(m); a.set([...col, MAT.RUIN], 16); push(a); };
  const topAt = (s) => { const k = Math.max(0, Math.min(n - 1, Math.floor(s / seg))); return br.tops[k]; };
  const alive = (s) => A(br.deck[Math.max(0, Math.min(n - 1, Math.floor(s / seg)))]);
  // the supports along it: the banks and each pier's faces
  const sup = [[-1.5, 0.5]];
  for (const pid of [...br.piers].sort((p, q) => map.boxes[p].k - map.boxes[q].k)) { const sp = (map.boxes[pid].k + 0.5) * seg; sup.push([sp - 1.4, sp + 1.4, pid]); }
  sup.push([L - 0.5, L + 1.5]);
  const RING = 0.9, W = w + 0.4;
  for (let i = 0; i + 1 < sup.length; i++) {
    const s0 = sup[i][1], s1 = sup[i + 1][0], R = (s1 - s0) / 2, sc = (s0 + s1) / 2;
    let top = Infinity;
    for (let s = s0; s <= s1; s += 1) top = Math.min(top, topAt(s));
    const yS = top - 1.0 - RING - R;   // the springing: the crown's ring a metre under the deck
    const N = Math.max(10, Math.round(R * 1.6)), rr = R + RING / 2;
    for (let j = 0; j < N; j++) {   // the ring of voussoirs
      const t = Math.PI * (j + 0.5) / N, s = sc - rr * Math.cos(t), y = yS + rr * Math.sin(t);
      if (!alive(s)) continue;
      at(s, y, W, RING, Math.PI * rr / N + 0.06, j % 2 ? BR_STONE : BR_DARK, Math.PI / 2 - t);
    }
    for (let s = s0 + 0.5; s < s1; s += 1) {   // the spandrels: walling from the ring up to the deck
      if (!alive(s)) continue;
      const yArch = yS + Math.sqrt(Math.max(0, R * R - (s - sc) * (s - sc))) + RING - 0.15, yDeck = topAt(s) - 0.7;
      if (yDeck - yArch > 0.1) at(s, (yArch + yDeck) / 2, W, yDeck - yArch, 1.02, BR_STONE);
    }
    // under the springings: the pier's shaft or the bank's abutment down to the ground
    for (const [s, pid] of [[s0 - (i === 0 ? 1 : 1.4), sup[i][2]], [s1 + (i + 1 === sup.length - 1 ? 1 : 1.4), sup[i + 1][2]]]) {
      if (pid !== undefined && !A(pid)) continue;
      const g = map.heightAt(br.a[0] + ux * s, br.a[1] + uz * s), y1 = topAt(s) - 0.7, y0 = Math.min(g, yS + 1) - 1;
      if (y1 - y0 > 0.2) at(s, (y0 + y1) / 2, pid !== undefined ? W + 0.4 : W, y1 - y0, pid !== undefined ? 2.8 : 3, BR_DARK);
      if (pid !== undefined) at(s, g + 0.4, W + 1.4, 2.2, 3.8, BR_DARK);   // the pier's footing
    }
  }
  br.deck.forEach((id, k) => {   // the deck: a stone slab, solid parapets with a coping
    if (!A(id)) return;
    const b = map.boxes[id], R2 = b.ramp, yMid = (R2.ya + R2.yb) / 2, pitch = Math.atan2(R2.yb - R2.ya, seg), s = (k + 0.5) * seg, len = (seg + 0.02) / Math.cos(pitch);
    at(s, yMid - 0.35, W, 0.7, len, BR_STONE, pitch);
    for (const sd of [-1, 1]) {
      const rid = b.rails && b.rails.find((r) => { const rb = map.boxes[r], mx = (rb.min[0] + rb.max[0]) / 2 - (br.a[0] + ux * s), mz = (rb.min[2] + rb.max[2]) / 2 - (br.a[1] + uz * s); return (mx * rx + mz * rz) * sd > 0; });
      if (rid !== undefined && !A(rid)) continue;
      const a = new Float32Array(BOX_STRIDE), o = sd * (w / 2 - 0.05);
      mat4.compose(m, br.a[0] + ux * s + rx * o, yMid + 0.5, br.a[1] + uz * s + rz * o, yaw, pitch, 0, 0.55, 1.0, len); lay(0.55); a.set(m); a.set([...BR_STONE, MAT.RUIN], 16); push(a);
      const c = new Float32Array(BOX_STRIDE);
      mat4.compose(m, br.a[0] + ux * s + rx * o, yMid + 1.05, br.a[1] + uz * s + rz * o, yaw, pitch, 0, 0.7, 0.12, len); lay(0.7); c.set(m); c.set([...BR_DARK, MAT.RUIN], 16); push(c);
    }
  });
}
// one section of a stair from its collider (switchStair in shared/gen/castle.js): a flight's or a landing's (b.stair), or a wall's or
// post's beside it - masonry under dressed stone: treads and floors, a coping, a course along the foot of the parapet
const ST_STONE = [0.56, 0.54, 0.5], ST_DRESSED = [0.43, 0.41, 0.37];
function drawStair(b, m, push) {
  const R = b.ramp, i = R.alongX ? 0 : 2, j = 2 - i, u0 = b.min[i], u1 = b.max[i], v0 = b.min[j], v1 = b.max[j], y0 = b.min[1], cv = (v0 + v1) / 2, lu = u1 - u0, lv = v1 - v0;
  const slope = (R.yb - R.ya) / (R.ub - R.ua), pitch = Math.atan(slope), cos = Math.cos(pitch), yaw = i ? Math.PI : -Math.PI / 2;
  const put = (u, y, su, sy, sv, col, mat, lean = false) => {
    const a = new Float32Array(BOX_STRIDE), x = i ? cv : u, z = i ? u : cv;
    if (lean) mat4.compose(m, x, y, z, yaw, pitch, 0, sv, sy * cos, su / cos + 0.02); else mat4.compose(m, x, y, z, 0, 0, 0, i ? sv : su, sy, i ? su : sv);
    a.set(m); a.set([...col, mat], 16); push(a);
  };
  const stone = (u, yTop, w) => { if (yTop - y0 > 0.05) put(u, (y0 + yTop) / 2, w, yTop - y0, lv, ST_STONE, MAT.RUIN); };
  if (b.stair) {
    const n = treadsOf(b), w = lu / n, nose = slope ? 0.025 : 0;
    for (let k = 0; k < n; k++) {
      const u = u0 + (k + 0.5) * w, y = boxTop(b, u, u);
      stone(u, y - 0.07, w);
      put(u - Math.sign(slope) * nose, y - 0.035, w + 2 * nose, 0.07, lv, ST_DRESSED, MAT.CONCRETE);   // (its nose out over the one below)
    }
    return;
  }
  const um = (u0 + u1) / 2, top = boxTop(b, um, um), post = Math.max(lu, lv) < 0.7, course = 0.98;   // (the course: this far under the top, at the floor's height)
  if (!slope) {
    stone(um, top - 0.1, lu);
    const along = lu > lv, o = 0.12;
    put(um, top - 0.05, lu + (post || !along ? o : 0), 0.1, lv + (post || along ? o : 0), ST_DRESSED, MAT.CONCRETE);
    if (!post && top - course - 0.1 > y0) put(um, top - course, lu + (along ? 0 : 0.1), 0.14, lv + (along ? 0.1 : 0), ST_DRESSED, MAT.CONCRETE);
    return;
  }
  stone(um, Math.min(boxTop(b, u0, u0), boxTop(b, u1, u1)) - 0.3, lu);   // the wall under it, up into the slanting course
  put(um, top - 0.475, lu, 0.75, lv + 0.02, ST_STONE, MAT.RUIN, true);
  put(um, top - 0.05, lu, 0.1, lv + 0.12, ST_DRESSED, MAT.CONCRETE, true);
  put(um, top - course, lu, 0.14, lv + 0.1, ST_DRESSED, MAT.CONCRETE, true);
}
// A bridge that can't be destroyed (set in the level editor; its boxes' surface 'metal') is a steel one, and only such a one is: timber and
// concrete go down, steel doesn't. Plate girders along its sides with stiffeners, cross beams, a dark steel deck, lattice railings
// as high as any bridge's; solid concrete piers under steel caps, or steel legs down to a gorge's walls. No deeper under the deck than a concrete one
const ST_STEEL = [0.17, 0.23, 0.24], ST_EDGE = [0.22, 0.29, 0.3], ST_DECK = [0.095, 0.1, 0.1], ST_WEAR = 0.38;
function steelBridge(br, push, m, dx, dz, yaw, L, seg, w, rx, rz, lay, more, posts) {
  const ux = dx / L, uz = dz / L, out = (col, mat, info) => { const a = new Float32Array(BOX_STRIDE); a.set(m); a[3] = a[7] = 0; a[11] = info; a.set([...col, mat], 16); push(a); };
  const bar = (p0, p1, tx, tz, col = ST_STEEL, mat = MAT.PAINT) => { mat4.between(m, p0, p1, tx, tz); out(col, mat, mat === MAT.PAINT ? ST_WEAR : 0); };
  br.deck.forEach((id, k) => {
    const b = map.boxes[id], c = b.alongX ? [b.u[0], b.u[1]] : [b.u[1], b.u[0]], R = b.ramp, yMid = (R.ya + R.yb) / 2, slope = (R.yb - R.ya) / seg, pitch = Math.atan(slope), len = (seg + 0.02) / Math.cos(pitch);
    const at = (o, s, y) => [c[0] + rx * o + ux * s, yMid + slope * s + y, c[1] + rz * o + uz * s];
    const put = (o, y, sx, sy, col = ST_STEEL, s = 0, sz = len, wear = ST_WEAR) => { const p = at(o, s, y); mat4.compose(m, p[0], p[1], p[2], yaw, pitch, 0, sx, sy, sz); lay(sx); out(col, MAT.PAINT, wear); };
    put(0, -0.1, w - 0.1, 0.2, ST_DECK, 0, len, 0.6);   // the deck's plates, and a rib across them at every joint
    put(0, 0.012, w - 0.5, 0.03, ST_EDGE, -seg / 2 + 0.06, 0.1, 0.7);
    put(0, -0.42, w - 0.3, 0.44, ST_STEEL, 0, 0.16);   // a cross beam
    for (const sd of [-1, 1]) {
      const e = sd * (w / 2 - 0.02), f = sd * (w / 2 + 0.04);
      put(e, -0.42, 0.08, 1.0);   // the girder's web, its flanges, a stiffener
      put(e, 0.09, 0.34, 0.07, ST_EDGE); put(e, -0.92, 0.38, 0.07, ST_EDGE);
      put(f, -0.42, 0.14, 0.94, ST_EDGE, 0, 0.07);
      const r = sd * (w / 2 - 0.06), h = seg / 2, pt = (s, y) => at(r, s, y);   // the railing: chords, a post, a cross of flats with a plate where they meet
      put(r, 0.9, 0.14, 0.1, ST_EDGE); put(r, 0.24, 0.07, 0.24);
      put(r, 0.52, 0.1, 0.84, ST_EDGE, -h, 0.1);
      bar(pt(-h, 0.34), pt(h, 0.86), 0.05, 0.08); bar(pt(-h, 0.86), pt(h, 0.34), 0.05, 0.08);
      put(r, 0.6, 0.075, 0.2, ST_EDGE, 0, 0.2);
    }
  });
  const conc = [0.47, 0.46, 0.43], foot = [0.42, 0.42, 0.38];
  for (const pid of br.piers) {
    const p = map.boxes[pid];
    if (p.strut) {   // (a raking strut in pieces, as the timber and concrete ones are)
      const [tx, ty, tz, fx, fy, fz] = p.strut, len = Math.hypot(fx - tx, fy - ty, fz - tz) || 1, lx = (fx - tx) / len, ly = (fy - ty) / len, lz = (fz - tz) / len;
      if (map.heightAt(tx, tz) > ty + 0.2) continue;
      const ext = (o, y, t, s = 0) => [tx + rx * o + lx * t + ux * s, ty + ly * t + y, tz + rz * o + lz * t + uz * s], a1 = len + (p.strutFoot ? 0.6 : 0.2);
      for (const o of [posts[0], posts.at(-1)]) bar(ext(o, 0, -0.2), ext(o, 0, a1), 0.46, 0.46);
      if (Math.floor(ty / 3.2) !== Math.floor(fy / 3.2)) {
        const s = Math.floor(ty / 3.2) % 2 ? 1 : -1;
        bar(ext(posts[0] * s, 0, 0), ext(-posts[0] * s, 0, len), 0.14, 0.2, ST_EDGE); bar(ext(posts[0], 0, len / 2), ext(posts.at(-1), 0, len / 2), 0.2, 0.26, ST_EDGE);
      }
      if (p.strutTop) bar(ext(-w / 2 + 0.1, -0.35, 0), ext(w / 2 - 0.1, -0.35, 0), 0.5, 0.6, ST_EDGE);
      if (p.strutFoot) { const q = ext(0, 0, len); mat4.compose(m, q[0], q[1], q[2], yaw, 0, 0, 2.9 + 2 * more, 1.4, 1.6); lay(2.9 + 2 * more); out(foot, MAT.CONCRETE, 0); }
      continue;
    }
    const cx = (p.min[0] + p.max[0]) / 2, cz = (p.min[2] + p.max[2]) / 2, y0 = p.min[1], y1 = p.max[1], base = Math.max(y0 + 0.5, WATER_LEVEL + 0.45), W = 2.2 + 2 * more;
    const slab = (yA, yB, sx, sz, col, mat = MAT.CONCRETE) => { if (yB - yA < 0.05) return; mat4.compose(m, cx, (yA + yB) / 2, cz, yaw, 0, 0, sx, yB - yA, sz); lay(sx); out(col, mat, mat === MAT.PAINT ? ST_WEAR : 0); };
    slab(y0, base, W + 0.9, 1.5, foot); slab(base, y1 - 1.0, W, 0.9, conc); slab(y1 - 1.05, y1 - 0.75, W + 0.5, 1.15, [0.5, 0.49, 0.46]);   // footing, a solid wall of a pier, its cap
    slab(y1 - 0.75, y1 - 0.2, w - 0.2, 0.5, ST_STEEL, MAT.PAINT);   // the bearing beam out to both girders
  }
}
const EARTH_FLOOR = [0.5, 0.35, 0.2];
function defineExtraSources(src, A, push) {
  const m = mat4.create();
  // a turned building's pieces (shared/frames.js): drawn in its own frame from its local boxes, then carried out
  const turned = (fr, fn) => (fr === undefined ? fn : () => { const items = extras.cur.items, k = items.length, f = map.frames[fr]; fn(); for (let i = k; i < items.length; i++) turnInstance(items[i], f); });
  const add = (x, y, z, sx, sy, sz, col, mat) => { const a = new Float32Array(BOX_STRIDE); mat4.compose(m, x, y, z, 0, 0, 0, sx, sy, sz); a.set(m); a.set([...col, mat], 16); push(a); };
  // a stair (the outlook's: switchStair in shared/gen/castle.js), section by section from its colliders: what's walked as a slope
  // is drawn as treads of dressed stone on the masonry, its parapets with slanting tops under a coping
  for (const b of map.boxes) if (b.ramp && b.kind === KIND.LANDMARK) src(() => { if (A(b.id)) drawStair(b, m, push); });
  // the Coast's castle and outlook (ruins.js)
  if (map.coast) dressRuins(map, MAT, (fr, fn) => src(turned(fr, fn)), A, (x, y, z, sx, sy, sz, col, mat, o) => {
    const a = new Float32Array(BOX_STRIDE); mat4.compose(m, x, y, z, o.yaw ?? 0, o.pitch ?? 0, o.roll ?? 0, sx, sy, sz); a.set(m); a[3] = a[7] = o.taper ?? 0; a[11] = o.info ?? 0; a.set([...col, mat], 16); push(a);
  });
  // garden walls (shared/walls.js): coping stones set on edge along the top, a few stones rolled off at the foot, each with the length it's on
  for (const w of map.walls) w.blocks.forEach(([u0, u1, y0, y1], i) => src(() => {
    if (!A(w.ids[i])) return;
    const yaw = Math.atan2(-w.s, w.c), put = (u, y, v, sx, sy, sz, k, tilt = 0, taper = 0) => { const a = new Float32Array(BOX_STRIDE), q = 0.8 + 0.4 * hashOf(k, 5); mat4.compose(m, w.x + w.c * u - w.s * v, y, w.z + w.s * u + w.c * v, yaw + (hashOf(k, 1) - 0.5) * 0.12, 0, tilt, sx, sy, sz); a.set(m); a[3] = a[7] = taper; a[11] = 1; a.set([0.66 * q, 0.62 * q, 0.55 * q, MAT.RUIN], 16); push(a); };
    const id = w.seed * 64 + i * 31;
    for (let u = u0 + 0.02, k = 0; u < u1 - 0.08; k++) { const l = Math.min(u1 - u, 0.13 + 0.15 * hashOf(id, k)), h = 0.13 + 0.1 * hashOf(id + 1, k); if (hashOf(id + 2, k) > 0.06) put(u + l / 2, y1 + h / 2 - 0.05, (hashOf(id + 3, k) - 0.5) * 0.05, l * 0.94, h, 0.4 + 0.1 * hashOf(id + 4, k), id + k, (hashOf(id + 5, k) - 0.5) * 0.3); u += l; }
    for (let k = 0; k < 7; k++) {   // stones standing proud of its faces, and some at its foot
      const u = u0 + (u1 - u0) * (0.1 + 0.8 * hashOf(id + 6, k)), sd = k % 2 ? 1 : -1, l = 0.2 + 0.25 * hashOf(id + 7, k), h = 0.12 + 0.12 * hashOf(id + 8, k);
      if (k < 5) put(u, y0 + 0.45 + (y1 - y0 - 0.65) * hashOf(id + 9, k), sd * 0.215, l, h, 0.07, id + 40 + k);
      else { const v = sd * (0.35 + 0.35 * hashOf(id + 10, k)), x = w.x + w.c * u - w.s * v, z = w.z + w.s * u + w.c * v; put(u, map.heightAt(x, z) + h * 0.3, v, l * 0.8, h, 0.2, id + 50 + k, (hashOf(id + 11, k) - 0.5) * 0.5); }
    }
  }));
  // the houses without a floor (one in seven): trodden earth, a hair over the ground, which lies level under a house whatever falls on it.
  // The ground itself knows no daylight indoors (roomLight) and grass grew on it (depotPads clears it); a ruin's is left to the weather
  for (const b of map.buildings) if (b.floorId === undefined && b.cond !== 2) src(turned(b.fr, () => {
    const t = b.t ?? 0.4; add((b.x0 + b.x1) / 2, b.y0 - 0.038, (b.z0 + b.z1) / 2, b.x1 - b.x0 - 2 * t, 0.1, b.z1 - b.z0 - 2 * t, EARTH_FLOOR, MAT.ADOBE);
  }));
  // bridges: each deck section (an axis-aligned collider) is drawn as a plank slab turned to the bridge's heading,
  // with handrails and posts; a destroyed section takes its slab and rail with it
  for (const br of map.bridges || []) src(() => {
    const dx = br.b[0] - br.a[0], dz = br.b[1] - br.a[1], yaw = Math.atan2(-dx, -dz), L = Math.hypot(dx, dz);
    let rx = Math.cos(yaw), rz = -Math.sin(yaw);
    const wide = br.half !== undefined, more = wide ? br.half - BRIDGE_HALF : 0, w = 2 * (BRIDGE_HALF + more - 0.05);
    // a wider one (set in the level editor: widenBridge in shared/gen/roads.js) running aslant is laid across along the other
    // axis, as its colliders are, not square to its heading: a section's height is the same all the way across that way
    if (wide) { const alongX = Math.abs(dx) >= Math.abs(dz), k = L / (alongX ? dx : dz); if (alongX) { rx = 0; rz = k; } else { rx = -k; rz = 0; } }
    const lay = (sx) => { if (wide) { m[0] = rx * sx; m[1] = 0; m[2] = rz * sx; } };
    const evenly = (n, reach) => Array.from({ length: n }, (_, i) => -reach + 2 * reach * i / (n - 1));
    // girders and stringers under the deck, posts and columns under the cap beams: more of them the wider it is
    const girders = wide ? evenly(Math.max(2, Math.round(w / 3.1)), w * 0.27 + more * 0.42) : [-w * 0.27, w * 0.27], stringers = wide ? evenly(Math.max(3, Math.round(w / 2.1)), w / 2 - 1.26) : [-0.3 * w, 0, 0.3 * w];
    const outer = 0.95 + more, posts = wide ? evenly(2 * Math.max(1, Math.round(outer / 1.5)) + 1, outer) : [-0.95, 0, 0.95], columns = wide ? evenly(Math.max(2, Math.round((0.8 + more) / 1.3) + 1), 0.8 + more) : [-0.8, 0.8];
    const seg = L / br.deck.length;
    if (br.stone) { stoneBridge(br, A, push, m, dx, dz, yaw, L, seg, w, rx, rz, lay); return; }
    if (map.boxes[br.deck[0]].surface === 'metal') { steelBridge(br, push, m, dx, dz, yaw, L, seg, w, rx, rz, lay, more, posts); return; }
    br.deck.forEach((id, k) => {
      if (!A(id)) return;
      const b = map.boxes[id], c = b.alongX ? [b.u[0], b.u[1]] : [b.u[1], b.u[0]];
      // the section is a ramp from its A-side edge height to its B-side one (b.ramp): the slab lies on that slope
      const R = b.ramp, yMid = (R.ya + R.yb) / 2, pitch = Math.atan2(R.yb - R.ya, seg);
      // info (vInfo): the deck's distance along the bridge, so its planks run on across sections; 3 = bridge timber
      const put = (ox, y, sx, sy, sz, col, mat, p = pitch, info = 3) => { const a2 = new Float32Array(BOX_STRIDE); mat4.compose(m, c[0] + rx * ox, y, c[1] + rz * ox, yaw, p, 0, sx, sy, sz); lay(sx); a2.set(m); a2[11] = info; a2.set([...col, mat], 16); push(a2); };
      const len = (seg + 0.02) / Math.cos(pitch);
      if (br.concrete) {   // a cast slab on two box girders, solid parapets with a steel rail along the top
        put(0, yMid - 0.15 / Math.cos(pitch), w + 0.3, 0.3, len, [0.5, 0.49, 0.46], MAT.CONCRETE, pitch, 0);
        for (const o of girders) put(o, yMid - 0.62, 0.8, 0.66, len + 0.02, [0.44, 0.43, 0.4], MAT.CONCRETE, pitch, 0);
      } else {
        put(0, yMid - 0.15 / Math.cos(pitch), w, 0.3, len, [0.36, 0.28, 0.19], MAT.DECK, pitch, k * seg);   // deck planks
        for (const o of stringers) put(o, yMid - 0.46, 0.34, 0.32, len + 0.02, [0.2, 0.15, 0.1], MAT.TIMBER);   // stringers under the planks
      }
      for (const sd of [-1, 1]) {
        // each side's rail is drawn while its collider stands (which side is which depends on the heading)
        const rid = b.rails && b.rails.find((r) => { const rb = map.boxes[r], mx = (rb.min[0] + rb.max[0]) / 2 - c[0], mz = (rb.min[2] + rb.max[2]) / 2 - c[1]; return (mx * rx + mz * rz) * sd > 0; });
        if (rid !== undefined && !A(rid)) continue;
        if (br.concrete) {
          put(sd * (w / 2 - 0.05), yMid + 0.4, 0.26, 0.8, len + 0.01, [0.53, 0.52, 0.49], MAT.CONCRETE, pitch, 0);   // parapet
          put(sd * (w / 2 - 0.05), yMid + 0.86, 0.08, 0.06, len + 0.02, [0.3, 0.32, 0.3], MAT.METAL, pitch, 0);      // rail
          continue;
        }
        put(sd * (w / 2 - 0.08), yMid + 0.85, 0.09, 0.09, (seg + 0.04) / Math.cos(pitch), [0.3, 0.22, 0.15], MAT.TIMBER);   // handrail
        if (k % 2 === 0) put(sd * (w / 2 - 0.08), yMid + 0.45, 0.1, 0.9, 0.1, [0.28, 0.2, 0.14], MAT.TIMBER, 0);   // post
      }
    });
    // piers: the collider is one slab; what's drawn is a timber trestle on a stone footing - three posts, X-bracing
    // between the outer ones, a cap beam the width of the deck with knee braces out to its ends
    const across = (o, y, along, cx, cz) => [cx + rx * o + (dx / L) * along, y, cz + rz * o + (dz / L) * along];
    const timber = (p0, p1, th, col) => { const a2 = new Float32Array(BOX_STRIDE); mat4.between(segM, p0, p1, th, th); a2.set(segM); a2[3] = a2[7] = 0; a2[11] = 3; a2.set([...col, MAT.TIMBER], 16); push(a2); };
    for (const pid of br.piers) {
      if (!A(pid)) continue;
      const p = map.boxes[pid], cx = (p.min[0] + p.max[0]) / 2, cz = (p.min[2] + p.max[2]) / 2, y0 = p.min[1], y1 = p.max[1];
      if (p.strut) {   // a raking strut down to the gorge's wall (map.js strutPier): each collider draws its piece of it
        const [tx, ty, tz, fx, fy, fz] = p.strut, len = Math.hypot(fx - tx, fy - ty, fz - tz) || 1;
        if (map.heightAt(tx, tz) > ty + 0.2) continue;   // (a piece in the ground: a track's fill buried the strut's lower end)
        const lx = (fx - tx) / len, ly = (fy - ty) / len, lz = (fz - tz) / len;   // (down the strut)
        const ext = (o, y, t, along = 0) => [tx + rx * o + lx * t + (dx / L) * along, ty + ly * t + y, tz + rz * o + lz * t + (dz / L) * along];
        const a0 = -0.2, a1 = len + (p.strutFoot ? 0.6 : 0.2);   // (pieces overlap their neighbours; the foot runs into the rock)
        if (br.concrete) {
          const conc = (p0, p1, sx, sz, col) => { const a2 = new Float32Array(BOX_STRIDE); mat4.between(segM, p0, p1, sx, sz); a2.set(segM); a2[3] = a2[7] = 0; a2.set([...col, MAT.CONCRETE], 16); push(a2); };
          for (const o of columns) conc(ext(o, 0, a0), ext(o, 0, a1), 0.7, 0.7, [0.47, 0.46, 0.43]);
          if (Math.floor(ty / 6) !== Math.floor(fy / 6)) conc(ext(columns[0], 0, len / 2), ext(columns.at(-1), 0, len / 2), 0.4, 0.5, [0.45, 0.44, 0.41]);   // a tie between the columns every 6 m of height
          if (p.strutTop) conc(ext(-w / 2 + 0.2, -0.45, 0), ext(w / 2 - 0.2, -0.45, 0), 0.6, 1.0, [0.5, 0.49, 0.46]);   // cap beam under the deck
          if (p.strutFoot) conc(ext(-1.3 - more, 0, len - 0.3), ext(1.3 + more, 0, len - 0.3), 1.4, 1.4, [0.42, 0.42, 0.38]);   // footing block in the rock
          continue;
        }
        const dark = [0.2, 0.15, 0.1], mid = [0.24, 0.18, 0.12];
        for (const o of posts) timber(ext(o, 0, a0), ext(o, 0, a1), 0.3, o ? dark : mid);   // the legs
        if (Math.floor(ty / 3.2) !== Math.floor(fy / 3.2)) {   // X-bracing and a girt every 3.2 m of height
          const s = Math.floor(ty / 3.2) % 2 ? 1 : -1;
          for (let i = 0; i + 2 < posts.length; i += 2) timber(ext(posts[s > 0 ? i : i + 2], 0, 0, 0.2), ext(posts[s > 0 ? i + 2 : i], 0, len, 0.2), 0.16, mid);
          timber(ext(-1.1 - more, 0, len / 2), ext(1.1 + more, 0, len / 2), 0.18, dark);
        }
        if (p.strutTop) timber(ext(-w / 2, -0.15, 0), ext(w / 2, -0.15, 0), 0.32, dark);   // cap beam under the deck
        if (p.strutFoot) { const a2 = new Float32Array(BOX_STRIDE), q = ext(0, 0, len); mat4.compose(m, q[0], q[1], q[2], yaw, 0, 0, 2.7 + 2 * more, 1.2, 1.3); lay(2.7 + 2 * more); a2.set(m); a2.set([0.42, 0.42, 0.38, MAT.STONE], 16); push(a2); }   // stone footing on the wall
        continue;
      }
      const foot = Math.max(y0 + 0.5, WATER_LEVEL + 0.45);
      { const a2 = new Float32Array(BOX_STRIDE); mat4.compose(m, cx, (y0 + foot) / 2, cz, yaw, 0, 0, 2.7 + 2 * more, foot - y0, 1.3); lay(2.7 + 2 * more); a2.set(m); a2.set([0.42, 0.42, 0.38, MAT.STONE], 16); push(a2); }
      if (br.concrete) {   // two cast columns under a cap beam the width of the deck, chamfered by a narrower top course
        const conc = (p0, p1, tx, tz, col) => { const a2 = new Float32Array(BOX_STRIDE); mat4.between(segM, p0, p1, tx, tz); a2.set(segM); a2[3] = a2[7] = 0; a2.set([...col, MAT.CONCRETE], 16); push(a2); };
        for (const o of columns) conc(across(o, foot - 0.1, 0, cx, cz), across(o, y1 - 0.75, 0, cx, cz), 0.7, 0.7, [0.47, 0.46, 0.43]);
        conc(across(-w / 2 + 0.2, y1 - 0.45, 0, cx, cz), across(w / 2 - 0.2, y1 - 0.45, 0, cx, cz), 0.6, 1.0, [0.5, 0.49, 0.46]);
        conc(across(-1.4 - more, y1 - 0.85, 0, cx, cz), across(1.4 + more, y1 - 0.85, 0, cx, cz), 0.25, 0.85, [0.47, 0.46, 0.43]);
        continue;
      }
      const dark = [0.2, 0.15, 0.1], mid = [0.24, 0.18, 0.12];
      for (const o of posts) timber(across(o, foot, 0, cx, cz), across(o, y1 - 0.3, 0, cx, cz), 0.3, o ? dark : mid);   // posts
      for (let y = foot + 0.4, alt = 0; y + 1.2 < y1 - 0.5; y += 3.2, alt ^= 1) {                                                // X-bracing and girts
        const yt = Math.min(y + 3.0, y1 - 0.6), s = alt ? 1 : -1;
        for (let i = 0; i + 2 < posts.length; i += 2) {
          const [o0, o1] = s > 0 ? [posts[i], posts[i + 2]] : [posts[i + 2], posts[i]];
          timber(across(o0, y, 0.2, cx, cz), across(o1, yt, 0.2, cx, cz), 0.16, mid);
          timber(across(o1, y, -0.2, cx, cz), across(o0, yt, -0.2, cx, cz), 0.16, mid);
        }
        timber(across(-1.1 - more, yt, 0, cx, cz), across(1.1 + more, yt, 0, cx, cz), 0.18, dark);
      }
      timber(across(-w / 2, y1 - 0.15, 0, cx, cz), across(w / 2, y1 - 0.15, 0, cx, cz), 0.32, dark);                            // cap beam
      if (y1 - foot > 2.4) for (const sd of [-1, 1]) timber(across(sd * outer, y1 - 1.9, 0, cx, cz), across(sd * (w / 2 - 0.3), y1 - 0.3, 0, cx, cz), 0.16, mid);   // knee braces
    }
  });
  // (telephone wires are drawn per frame so they can sway: see drawWires)
  // staircases: the step colliders are solid blocks; what's drawn is a joinery staircase over them - oak treads with
  // a nosing, recessed painted risers, a panelled side under the flight, a sloped stringer, handrail on balusters
  // and a newel post
  for (const b of map.buildings) for (const st of [b.stair, b.stair2]) if (st) src(turned(b.fr, () => {   // (a three-storey house has a second flight)
    const W = (u, v) => (st.along === 'x' ? [u, v] : [v, u]);
    const box3 = (u0, u1, y0, y1, v0, v1, col, mat) => { const [xa, za] = W(Math.min(u0, u1), Math.min(v0, v1)), [xb, zb] = W(Math.max(u0, u1), Math.max(v0, v1)); add((xa + xb) / 2, (y0 + y1) / 2, (za + zb) / 2, xb - xa, y1 - y0, zb - za, col, mat); };
    const vo = st.vOpen, vw = st.vWall, inward = Math.sign(vo - vw), oak = [0.38, 0.26, 0.15], paint = [0.78, 0.75, 0.68], dark = [0.3, 0.21, 0.13];
    const uAt = (k) => st.s0 + st.up * k * st.run, topAt = (k) => st.y + st.rise * (k + 1);
    // each step is its own destructible collider: a blown-out step takes its tread, riser, side panel, stringer and
    // handrail piece and baluster with it; neighbours get an end board so the flight never shows a hollow inside
    const alive = (k) => k >= 0 && k < st.steps && (!(st.ids || b.stairIds) || A((st.ids || b.stairIds)[k]));
    const pitch = Math.atan2(st.rise, st.run), seg = Math.hypot(st.run, st.rise) + 0.02;
    const [dx, dz] = W(st.up, 0), yaw = Math.atan2(-dx, -dz);
    const sloped = (k, v, yOff, sy, sz, col) => {   // a piece of the line through the nosings, over step k
      const um = uAt(k) + st.up * st.run / 2, [x, z] = W(um, v), a2 = new Float32Array(BOX_STRIDE);
      mat4.compose(m, x, st.y + st.rise + (k + 0.5) * st.rise + yOff, z, yaw, pitch, 0, sz, sy, seg);
      a2.set(m); a2.set([...col, MAT.TIMBER], 16); push(a2);
    };
    for (let k = 0; k < st.steps; k++) {
      if (!alive(k)) continue;
      box3(uAt(k) - st.up * 0.035, uAt(k + 1), topAt(k) - 0.05, topAt(k) + 0.005, vw + inward * 0.02, vo, oak, MAT.TIMBER);              // tread with nosing
      box3(uAt(k) + st.up * 0.015, uAt(k) + st.up * 0.04, alive(k - 1) ? topAt(k - 1) : st.y, topAt(k) - 0.05, vw + inward * 0.03, vo - inward * 0.02, paint, MAT.TIMBER);   // riser
      if (k < st.steps - 1 && !alive(k + 1)) box3(uAt(k + 1) - st.up * 0.03, uAt(k + 1), st.y, topAt(k) - 0.05, vw + inward * 0.03, vo - inward * 0.02, dark, MAT.TIMBER);   // exposed back board
      box3(uAt(k), uAt(k + 1), st.y, topAt(k) - 0.05, vo - inward * 0.035, vo + inward * 0.005, paint, MAT.TIMBER);   // panelled side
      box3(uAt(k) + st.up * 0.06, uAt(k + 1) - st.up * 0.06, st.y + 0.12, topAt(k) - 0.16, vo + inward * 0.004, vo + inward * 0.018, [0.68, 0.65, 0.58], MAT.TIMBER);   // raised panel
      sloped(k, vo + inward * 0.01, -0.02, 0.26, 0.05, dark);   // stringer
      sloped(k, vo - inward * 0.05, 0.9, 0.07, 0.09, oak);      // handrail
      const u = uAt(k) + st.up * st.run * 0.5, yt = st.y + st.rise + (k + 0.5) * st.rise + 0.86;   // baluster
      box3(u - 0.02, u + 0.02, topAt(k), yt, vo - inward * 0.07, vo - inward * 0.03, paint, MAT.TIMBER);
    }
    if (alive(0)) box3(uAt(0) - st.up * 0.12, uAt(0) - st.up * 0.02, st.y, st.y + st.rise + 1.05, vo - inward * 0.11, vo + inward * 0.0, dark, MAT.TIMBER);   // newel post
  }));
  // pitched roofs: each 2 m section is a roof prism (a box tapered to the ridge) over its two invisible colliders,
  // overhanging the walls a little, with plastered gable triangles at the ends. A section that lost its upper course
  // shows the lower half as a truncated prism; one that lost the lower course has fallen in.
  const more = fine(map);   // (the houses in more detail: masonry.js, trim.js)
  const ROOF_COLS = more ? TILE_COLS : [[0.47, 0.22, 0.15], [0.25, 0.26, 0.29], [0.36, 0.26, 0.19]], roofInfo = (b) => (more ? 10 : 0) + (b.cond ?? 1);
  for (const b of map.buildings) if (b.gable) src(turned(b.fr, () => {
    const g = b.gable;
    const yaw = g.alongX ? Math.PI / 2 : 0, col = ROOF_COLS[g.colour], wallCol = more && !b.barn ? wallColour(b, true, map.biome).map((c) => c / 0.8) : b.tint || [0.75, 0.72, 0.66];
    const at = (u, v) => (g.alongX ? [u, v] : [v, u]);
    const prism = (u, len, y, width, h, taper, colour, mat, info) => {
      const [x, z] = at(u, g.c), a2 = new Float32Array(BOX_STRIDE);
      mat4.compose(m, x, y + h / 2, z, yaw, -Math.PI / 2, 0, width, len, h);
      a2.set(m); a2[3] = taper; a2[11] = info; a2.set([...colour, mat], 16); push(a2);
    };
    // hipped roofs: the ridge prism stops half a span short of each end, where a pyramid over the end square slopes
    // the roof down on all four sides (its inner half lies hidden inside the prism)
    const hipLo = g.hip ? g.a0 + g.span / 2 : -Infinity, hipHi = g.hip ? g.a1 - g.span / 2 : Infinity;
    if (g.hip) for (const [uc, ua, ub] of [[hipLo, g.a0, g.a0 + g.span], [hipHi, g.a1 - g.span, g.a1]]) {
      const under = b.gables.filter((s) => s.u1 > ua + 0.01 && s.u0 < ub - 0.01);
      if (!under.every((s) => A(s.lo))) continue;
      const full = under.every((s) => A(s.hi)), h = full ? g.rise : g.rise / 2, [x, z] = at(uc, g.c), a2 = new Float32Array(BOX_STRIDE);
      mat4.compose(m, x, g.y - 0.02 + (h + 0.12) / 2, z, yaw, -Math.PI / 2, 0, g.span + 0.7, g.span + 0.7, h + 0.12);
      a2.set(m); a2[3] = full ? 1 : 0.5; a2[7] = full ? 1 : 0.5; a2[11] = roofInfo(b); a2.set([...col, MAT.ROOF], 16); push(a2);
    }
    for (const s of b.gables) {
      if (!A(s.lo)) continue;
      const full = A(s.hi), over = !s.end || g.hip ? 0 : s.end < 0 ? gableFront(b) : 0.3;
      const u0 = Math.max(hipLo, s.u0 - (s.end < 0 ? over : 0)), u1 = Math.min(hipHi, s.u1 + (s.end > 0 ? over : 0));
      const h = full ? g.rise : g.rise / 2;
      if (u1 - u0 > 0.01) prism((u0 + u1) / 2, u1 - u0 + 0.02, g.y - 0.02, g.span + 0.7, h + 0.12, full ? 1 : 0.5, col, MAT.ROOF, roofInfo(b));
      if (s.end && !g.hip) {   // gable end wall, flush with the wall face below
        const u = s.end < 0 ? g.a0 + 0.2 : g.a1 - 0.2;
        prism(u, 0.4, g.y - 0.02, g.span - 0.02, h, full ? 1 : 0.5, wallCol.map((c) => c * 0.8), MAT.PLASTER, ((b.cond ?? 1) + 1) * 1000 + b.y0);
      }
    }
  }));
  // window frames in glazed (kept-up) houses: casing all round plus a cross bar; they stay when the pane is shot out
  for (const b of map.boxes) if (b.kind === KIND.GLASS) src(turned(b.fr, () => {
    if (b.sillId >= 0 && !A(b.sillId)) return;
    const lo = b.lmin || b.min, hi = b.lmax || b.max;   // (a turned house's pane: its own box)
    const cx = (lo[0] + hi[0]) / 2, cy = (lo[1] + hi[1]) / 2, cz = (lo[2] + hi[2]) / 2;
    const along = b.frameAxis === 'x', L = along ? hi[0] - lo[0] : hi[2] - lo[2], H = hi[1] - lo[1], T = 0.07, D = 0.16;
    const col = [0.82, 0.8, 0.74];
    const bar = (ox, oy, lx, ly) => add(cx + (along ? ox : 0), cy + oy, cz + (along ? 0 : ox), along ? lx : D, ly, along ? D : lx, col, MAT.TIMBER);
    // arched head: the opening's top corners are filled in with wall in thin courses, under an elliptical arch of
    // rise ra, and the frame follows the curve (drawn while the lintel above stands)
    const arched = b.lintelId >= 0 && A(b.lintelId), ra = Math.min(0.5, L * 0.42), spring = H / 2 - ra;
    bar(0, -H / 2 + T / 2, L, T);                                                        // sill
    if (!arched) { bar(0, H / 2 - T / 2, L, T); bar(-L / 2 + T / 2, 0, T, H); bar(L / 2 - T / 2, 0, T, H); }
    else {
      const bld = map.buildings[b.building], tint = bld?.tint || [0.75, 0.72, 0.66], l = (tint[0] + tint[1] + tint[2]) / 3;
      const wallCol = more && bld ? wallColour(bld, true, map.biome) : [(tint[0] * 0.6 + l * 0.4) * 0.8, (tint[1] * 0.6 + l * 0.4) * 0.78, (tint[2] * 0.6 + l * 0.4) * 0.74], info = ((bld?.cond ?? 0) + 1) * 1000 + (bld?.y0 ?? 0);
      const N = 14;   // courses spaced by angle round the arch, so the steps stay small at the crown too
      for (let i = 0; i < N; i++) {
        const t0 = (i / N) * Math.PI / 2, t1 = ((i + 1) / N) * Math.PI / 2, h0 = ra * Math.sin(t0), h1 = ra * Math.sin(t1);
        const fill = L / 2 - (L / 2) * Math.cos((t0 + t1) / 2) + 0.01;
        for (const sd of [-1, 1]) {
          const ox = sd * (L / 2 - fill / 2), a2 = new Float32Array(BOX_STRIDE);
          mat4.compose(m, cx + (along ? ox : 0), cy + spring + (h0 + h1) / 2, cz + (along ? 0 : ox), 0, 0, 0, along ? fill : 0.42, h1 - h0 + 0.004, along ? 0.42 : fill);
          a2.set(m); a2[11] = info; a2.set([...bare(bld, wallCol), MAT.PLASTER], 16); push(a2);
        }
      }
      const pt = (u) => { const ang = Math.PI * u, x = -Math.cos(ang) * (L / 2 - T / 2), y = spring + Math.sin(ang) * (ra - T / 2); return [cx + (along ? x : 0), cy + y, cz + (along ? 0 : x)]; };
      for (let i = 0; i < 10; i++) { const a2 = new Float32Array(BOX_STRIDE); mat4.between(segM, pt(i / 10), pt((i + 1) / 10), 0.11, 0.11); a2.set(segM); a2[3] = a2[7] = 0; a2.set([...col, MAT.TIMBER], 16); push(a2); }
      // a moulded surround in the house's own render on both faces of the wall, following the arch down to the
      // springing: a shade lighter than the wall, like a painted architrave (not a brick arch on a plaster house)
      const nrm = along ? [0, 0, 1] : [1, 0, 0], arc = (u, sd) => { const ang = Math.PI * u, x = -Math.cos(ang) * (L / 2 + 0.05), y = spring + Math.sin(ang) * (ra + 0.05);
        return [cx + (along ? x : 0) + nrm[0] * sd * 0.215, cy + y, cz + (along ? 0 : x) + nrm[2] * sd * 0.215]; };
      const outer = more && bld ? (along ? (cz < (bld.z0 + bld.z1) / 2 ? -1 : 1) : (cx < (bld.x0 + bld.x1) / 2 ? -1 : 1)) : 0;
      if (outer) {   // (in more detail: the arch in cut stones on the face outside, its keystone proud; trim.js the jambs)
        const st = stoneOf(bld), K = 9;
        for (let i = 0; i < K; i++) {
          const key = i === (K >> 1), deep = key ? 0.3 : i % 2 ? 0.2 : 0.25, o = key ? 0.1 : 0.05, am = Math.PI * (i + 0.5) / K, e = 0.47 / K * Math.PI;
          const p = (a) => { const r1 = L / 2 + deep / 2 - 0.01, r2 = ra + deep / 2 - 0.01, x = -Math.cos(a) * r1, y = spring + Math.sin(a) * r2; return [cx + (along ? x : 0) + nrm[0] * outer * (0.18 + o / 2), cy + y, cz + (along ? 0 : x) + nrm[2] * outer * (0.18 + o / 2)]; };
          const a2 = new Float32Array(BOX_STRIDE), s0 = 0.86 + 0.22 * ((i * 7 + b.id * 3) % 5) / 5; mat4.between(segM, p(am - e), p(am + e), o + 0.04, deep, nrm); a2.set(segM); a2[3] = a2[7] = 0; a2[11] = 3; a2.set([st[0] * s0, st[1] * s0, st[2] * s0, MAT.RUIN], 16); push(a2);
        }
      }
      for (const sd of outer ? [-outer] : [-1, 1]) for (let i = 0; i < 28; i++) {
        const a2 = new Float32Array(BOX_STRIDE); mat4.between(segM, arc(i / 28, sd), arc((i + 1) / 28, sd), 0.05, 0.16, nrm); a2.set(segM); a2[3] = a2[7] = 0;
        a2[11] = 1000 + (bld?.y0 ?? 0); a2.set([Math.min(1, wallCol[0] * 1.18), Math.min(1, wallCol[1] * 1.18), Math.min(1, wallCol[2] * 1.18), MAT.PLASTER], 16); push(a2);
      }
      const jh = spring + H / 2;                                                          // jambs up to the springing
      bar(-L / 2 + T / 2, -H / 2 + jh / 2, T, jh); bar(L / 2 - T / 2, -H / 2 + jh / 2, T, jh);
    }
    bar(0, 0, T * 0.8, H); bar(0, Math.min(H * 0.08, spring - 0.05), L, T * 0.8);       // mullion & transom
  }));
  // door casings: a timber frame round each doorway on both faces, standing while the jambs do
  for (const d of map.doors) src(turned(d.fr, () => {
    if (!d.jambs.every(A)) return;
    const ax = d.axis === 'x', m0 = (d.a0 + d.a1) / 2, top = d.y - 0.05 + DOOR_H, col = [0.78, 0.75, 0.68];
    const put = (u, v, y, lu, lv, ly) => add(ax ? u : v, y, ax ? v : u, ax ? lu : lv, ly, ax ? lv : lu, col, MAT.TIMBER);
    for (const sd of more ? [Math.sign(d.inward)] : [-1, 1]) {   // (in more detail its outside is stone: trim.js)
      const v = d.c + sd * 0.215;
      put(m0, v, top + 0.05, DOOR_W + 0.24, 0.03, 0.1);                                  // head
      for (const e of [d.a0 - 0.05, d.a1 + 0.05]) put(e, v, d.y - 0.05 + DOOR_H / 2, 0.1, 0.03, DOOR_H);   // sides
    }
    put(m0, d.c, d.y - 0.02, DOOR_W, 0.44, 0.06);                                        // threshold
  }));
  // house trim inside and out (houses.js): each piece stands while the blocks it hangs off do
  for (const d of houseDetail(map)) src(() => { if (d.deps.every(A)) push(d.a); });
  // ammo crates: lid seam, latches, carry handles, stencil band, and a small case stacked on top
  for (const c of map.ammo) src(turned(map.boxes[c.boxId].fr, () => {   // (one turned to any angle: laid out in its own frame)
    const b = map.boxes[c.boxId], lo = b.lmin ?? b.min, hi = b.lmax ?? b.max, a = b.lmin ? { x: (lo[0] + hi[0]) / 2, z: (lo[2] + hi[2]) / 2 } : c, sx = hi[0] - lo[0], sz = hi[2] - lo[2], top = hi[1];
    const long = sx > sz;
    add(a.x, top - 0.12, a.z, sx + 0.012, 0.02, sz + 0.012, [0.12, 0.13, 0.09], MAT.METAL);
    add(a.x, top - 0.3, a.z, long ? 0.2 : sx + 0.01, 0.07, long ? sz + 0.01 : 0.2, [0.75, 0.62, 0.15], MAT.CLOTH);
    for (const sd of [-1, 1]) {
      add(a.x + (long ? sd * sx * 0.32 : 0), top - 0.1, a.z + (long ? 0 : sd * sz * 0.32), long ? 0.06 : sx + 0.03, 0.06, long ? sz + 0.03 : 0.06, [0.1, 0.1, 0.09], MAT.METAL);
      add(a.x + (long ? sd * (sx / 2 + 0.02) : 0), top - 0.2, a.z + (long ? 0 : sd * (sz / 2 + 0.02)), long ? 0.03 : 0.18, 0.03, long ? 0.18 : 0.03, [0.1, 0.1, 0.09], MAT.METAL);
    }
    add(a.x + (long ? 0.15 : 0.02), top + 0.13, a.z + (long ? 0.02 : 0.15), long ? 0.45 : 0.3, 0.26, long ? 0.3 : 0.45, [0.22, 0.25, 0.16], MAT.AMMO);
  }));
  const glowLit = (c) => (G.lampsOn ? c : [0.35, 0.33, 0.3]), glowLitM = () => (G.lampsOn ? MAT.EMISSIVE : MAT.METAL), iron = [0.12, 0.12, 0.12];
  map.lamps.forEach((l, li) => extras.lampSrc[li] = src(() => {   // (lit or not: re-run when the lamps go on or off, or it's shot out)
    if (!A(l.boxId)) return;   // (as this client sees it: the driver who ran it down sees it gone at once; knockLamp draws it falling)
    const at = lampHead(l), out = G.lampsBroken.has(li);
    const glow = (c) => (out ? [0.06, 0.06, 0.055] : glowLit(c)), glowM = () => (out ? MAT.METAL : glowLitM());   // shot out: an empty, sooty socket
    if (l.kind === 'post') {
      add(l.x, l.y + 2.1, l.z, 0.14, 4.2, 0.14, iron, MAT.METAL);
      const arm = new Float32Array(BOX_STRIDE); mat4.between(segM, [l.x - l.ax * 0.05, l.y + 4.15, l.z - l.az * 0.05], [l.x + l.ax * 0.75, l.y + 4.15, l.z + l.az * 0.75], 0.1, 0.1); arm.set(segM); arm[3] = arm[7] = 0; arm.set([...iron, MAT.METAL], 16); push(arm);
      add(at[0], at[1] + 0.15, at[2], 0.3, 0.12, 0.3, glow([3.0, 2.8, 2.25]), glowM());
    } else if (l.kind === 'street') {   // tall post, a swan-neck arm out over the road, a flat lantern
      add(l.x, l.y + 0.35, l.z, 0.3, 0.7, 0.3, [0.32, 0.31, 0.29], MAT.CONCRETE);
      add(l.x, l.y + 2.7, l.z, 0.15, 5.4, 0.15, [0.17, 0.2, 0.18], MAT.METAL);
      const a2 = new Float32Array(BOX_STRIDE); mat4.between(segM, [l.x, l.y + 5.3, l.z], [at[0], at[1] + 0.35, at[2]], 0.08, 0.08); a2.set(segM); a2[3] = a2[7] = 0; a2.set([0.17, 0.2, 0.18, MAT.METAL], 16); push(a2);
      add(at[0], at[1] + 0.3, at[2], 0.5, 0.14, 0.32, [0.15, 0.17, 0.15], MAT.METAL);
      add(at[0], at[1] + 0.2, at[2], 0.4, 0.06, 0.24, glow([3.2, 3.05, 2.6]), glowM());
    } else if (l.kind === 'wall') {   // bracket lamp beside the door
      add(l.x - l.ax * 0.07, l.y, l.z - l.az * 0.07, l.az ? 0.12 : 0.04, 0.2, l.ax ? 0.12 : 0.04, iron, MAT.METAL);
      add(at[0], at[1] + 0.12, at[2], 0.2, 0.06, 0.2, iron, MAT.METAL);
      add(at[0], at[1], at[2], 0.13, 0.17, 0.13, glow([2.0, 1.75, 0.7]), glowM());
    } else {   // room: cord from the ceiling, an enamel shade, the bulb
      add(l.x, l.y + 0.33, l.z, 0.015, 0.55, 0.015, [0.1, 0.1, 0.1], MAT.CLOTH);
      add(l.x, l.y + 0.06, l.z, 0.36, 0.08, 0.36, [0.62, 0.6, 0.52], MAT.METAL);
      add(l.x, l.y - 0.04, l.z, out ? 0.05 : 0.12, out ? 0.05 : 0.12, out ? 0.05 : 0.12, glow([2.2, 1.9, 0.75]), glowM());
    }
  }, true));
}

// Spot lights (headlights, the searchlight, the flashlight) have no shadows: the renderer blocks each with up to two
// buildings its beam meets, found by five rays fanned across the beam. A building the lamp is inside never blocks it.
const BEAM_FAN = [0, -0.28, 0.28, -0.55, 0.55];
function beamTop(b) {
  if (b.top === undefined) { b.top = b.y0; for (const id of [...b.wallIds, ...(b.roofIds || [])]) b.top = Math.max(b.top, map.boxes[id].max[1]); }
  return b.top;
}
// A damaged house no longer blocks a beam with its whole footprint: only the run of wall the beam hit does - the
// unbroken columns either side of it that still stand at the hit's height, up to the lowest of their tops - so light
// gets through the gaps and past the walls that are down.
const houseDamaged = (b) => b.wallIds.some((id) => !G.visAlive[id]) || (b.roofIds || []).some((id) => !G.visAlive[id]);
function wallRun(b, h) {
  const thinX = h.max[0] - h.min[0] < h.max[2] - h.min[2], ax = thinX ? 2 : 0, th = thinX ? 0 : 2;   // along-axis, thin axis
  const cols = new Map();   // column start (along) -> its live blocks in this wall plane
  for (const id of b.wallIds) {
    const w = map.boxes[id];
    if (!G.visAlive[id] || Math.abs(w.min[th] - h.min[th]) > 0.01 || Math.abs(w.max[th] - h.max[th]) > 0.01) continue;
    const k = Math.round(w.min[ax] * 100);
    (cols.get(k) || cols.set(k, []).get(k)).push(w);
  }
  const yMid = (h.min[1] + h.max[1]) / 2;
  const colTop = (list) => {   // the top of the unbroken stack through the hit's height, or -1 if that row is gone
    if (!list) return -1;
    const at = list.find((w) => w.min[1] <= yMid && w.max[1] >= yMid);
    if (!at) return -1;
    let top = at.max[1];
    for (let grew = true; grew;) { grew = false; for (const w of list) if (Math.abs(w.min[1] - top) < 0.02) { top = w.max[1]; grew = true; } }
    return top;
  };
  let a0 = h.min[ax], a1 = h.max[ax], top = colTop(cols.get(Math.round(a0 * 100)));
  if (top < 0) top = h.max[1];
  for (let t; (t = colTop([...cols.values()].find((l) => Math.abs(l[0].max[ax] - a0) < 0.01))) >= 0;) { a0 = [...cols.values()].find((l) => Math.abs(l[0].max[ax] - a0) < 0.01)[0].min[ax]; top = Math.min(top, t); }
  for (let t; (t = colTop(cols.get(Math.round(a1 * 100)))) >= 0;) { a1 = cols.get(Math.round(a1 * 100))[0].max[ax]; top = Math.min(top, t); }
  return thinX ? [h.min[0], a0, h.max[0], a1, top] : [a0, h.min[2], a1, h.max[2], top];
}
function beamBlockers(L) {
  const out = [], d = L.dir, hl = Math.hypot(d[0], d[2]) || 1;
  for (const a of BEAM_FAN) {
    const c = Math.cos(a), s = Math.sin(a), dx = (d[0] * c - d[2] * s) / hl, dz = (d[0] * s + d[2] * c) / hl;
    const dy = Math.max(-0.3, Math.min(0.3, d[1])), k = 1 / Math.hypot(dx, dy, dz);
    const hit = map.raycast(L.x, L.y, L.z, dx * k, dy * k, dz * k, Math.min(L.r, 60), true);
    const bi = hit.box ? hit.box.building : -1;
    if (bi === undefined || bi < 0) continue;
    const b = map.buildings[bi];
    if (b.fr !== undefined) {   // a turned house (shared/frames.js): blocks with the world bounds of its footprint, damaged or not
      const f = map.frames[b.fr], lx = toLocalX(f, L.x, L.z), lz = toLocalZ(f, L.x, L.z);
      if (lx > b.x0 && lx < b.x1 && lz > b.z0 && lz < b.z1) continue;
      if (out.some((o) => o.bi === bi)) continue;
      const xs = [], zs = [];
      for (const [x, z] of [[b.x0, b.z0], [b.x1, b.z0], [b.x1, b.z1], [b.x0, b.z1]]) { xs.push(toWorldX(f, x, z)); zs.push(toWorldZ(f, x, z)); }
      out.push(Object.assign([Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs), beamTop(b)], { bi, t: hit.t }));
      continue;
    }
    if (L.x > b.x0 && L.x < b.x1 && L.z > b.z0 && L.z < b.z1) continue;
    if (!houseDamaged(b)) {
      if (out.some((o) => o.bi === bi)) continue;
      out.push(Object.assign([b.x0, b.z0, b.x1, b.z1, beamTop(b)], { bi, t: hit.t }));
    } else if (hit.box.kind === KIND.WALL) {
      if (out.some((o) => o.box === hit.box.id)) continue;
      out.push(Object.assign(wallRun(b, hit.box), { bi, box: hit.box.id, t: hit.t }));
    }
  }
  return out.sort((p, q) => p.t - q.t).slice(0, 2);
}
// The same, kept a moment: a spot light within 0.4 m and ~2 degrees of one worked out in the last quarter second
// gets that answer (5 raycasts a light a frame otherwise: the flashlight, two per vehicle with its lights on). A
// building shot away shows in its beam within the quarter second.
const beamCache = [];
function beamBlockersCached(L) {
  const d = L.dir;
  for (const c of beamCache) {
    if (G.time - c.at < 0.25 && G.time >= c.at && Math.abs(c.x - L.x) < 0.4 && Math.abs(c.y - L.y) < 0.4 && Math.abs(c.z - L.z) < 0.4 &&
      c.dx * d[0] + c.dy * d[1] + c.dz * d[2] > 0.9994 * Math.hypot(d[0], d[1], d[2])) return c.occ;
  }
  const occ = beamBlockers(L), l = Math.hypot(d[0], d[1], d[2]) || 1;
  beamCache.push({ x: L.x, y: L.y, z: L.z, dx: d[0] / l, dy: d[1] / l, dz: d[2] / l, at: G.time, occ });
  if (beamCache.length > 8) beamCache.shift();
  return occ;
}
// The buildings a street lamp's cone in the air stops at (beams.js): the nearest two footprints within its reach, looked
// up once and again each second (a wall of theirs gone, light gets in: they no longer block it). A list like beamBlockers'
const CONE_LAMPS = [];
function houseBounds(b) {   // a building's footprint in the world, worked out once: [x0, z0, x1, z1] (a turned one's bounds)
  if (b.worldXZ) return b.worldXZ;
  if (b.fr === undefined) return (b.worldXZ = [b.x0, b.z0, b.x1, b.z1]);
  const f = map.frames[b.fr], c = [[b.x0, b.z0], [b.x1, b.z0], [b.x1, b.z1], [b.x0, b.z1]], xs = c.map(([x, z]) => toWorldX(f, x, z)), zs = c.map(([x, z]) => toWorldZ(f, x, z));
  return (b.worldXZ = [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)]);
}
function lampBlockers(o) {
  if (o.occ && G.time - o.occAt < 1 && G.time >= o.occAt) return o.occ;
  o.occAt = G.time;
  if (!o.near) {
    o.near = [];
    for (const b of map.buildings) {
      const [x0, z0, x1, z1] = houseBounds(b), d = Math.hypot(Math.max(x0 - o.x, 0, o.x - x1), Math.max(z0 - o.z, 0, o.z - z1));
      if (d > 0 && d < o.haze.r) o.near.push({ b, d, box: [x0, z0, x1, z1, beamTop(b)] });   // (d 0: over the lamp - a turned house's bounds - it blocks nothing)
    }
    o.near.sort((p, q) => p.d - q.d);
  }
  return o.near.filter((n) => !houseDamaged(n.b)).slice(0, 2).map((n) => n.box);
}
// A lamp's light (where it is: lampHead in shared/map.js): [reach (m), strength, green, blue]: house lamps are dim, warm incandescent bulbs - a glow that falls off across the
// room, not a floodlight
const LAMP_LIGHT = { post: [17, 2.6, 0.9, 0.74], street: [20, 2.8, 0.93, 0.82], wall: [7.5, 0.95, 0.86, 0.42], room: [5.5, 0.72, 0.84, 0.4] };   // houses: warm yellow; street lights: near white

// The round-end card's next battlefield: "KILN CROSSING", or "4211 · HIDDEN MILL" for a generated one.
function nextLevelLabel() {
  if (G.nextLevel == null) return '';
  try { return levelLabel(G.nextLevel); } catch { return typeof G.nextLevel === 'number' ? String(G.nextLevel) : ''; }   // a level this build doesn't know
}

// ---------------- snapshots & reconciliation ----------------
function onSnapshot(r) {
  if (G.benchFreeze) return;   // (a benchmark holds the world still: confirmed by the connection, not applied)
  const tick = r.u32(), ack = r.u32(); r.u8();
  const s = G.server;
  const info = readSelf(r, s);
  if (s.veh >= 0) readVehFull(r, G.serverVeh);
  G.health = info.health; G.respawn = info.respawn;
  G.tickets[0] = r.u16(); G.tickets[1] = r.u16();
  const phaseWas = G.phase;
  G.phase = r.u8(); G.winner = r.i8(); G.phaseTimer = r.u16() / 10;
  if (G.phase === 0 && phaseWas !== 0) G.roundSeq = (G.roundSeq || 0) + 1;
  if (G.phase === 1 && phaseWas === 0) { launchRocket(); startFlypast(G.winner); }   // (the desert's rocket goes as the round ends; the winner's fighters fly over)
  else if (G.phase === 0 && phaseWas === 1) rocket.t0 = null;   // (and stands on the mount again for the next)   // (a round under way: the music's sting is once per round)
  if (G.phase === 2) {   // a match lobby: waiting for its commander's START
    G.lobbyWait = net.match?.id ?? -1;
    // (DEPLOY pressed before the page had heard it's a lobby: the server lets it lapse as the match starts, so it's no deploy under
    // way here either - left standing, it had kept Enter from working in the lobby and its player out when the battle began)
    if (!s.alive) G.deployRequested = false;
  }
  else if (G.lobbyWait !== null) { const was = G.lobbyWait; G.lobbyWait = null; if (G.inGame && was === (net.match?.id ?? -1)) matchBegins(); }
  if (G.phase === 1) {
    const seed = r.u32(), next = r.str() || seed;
    if (next !== G.nextLevel) G.nextPrefetched = false;   // (the vote moved it: fetch that one)
    G.nextLevel = next;
    const n = r.u8();   // the next-map vote (server/game.js startVote): its maps and votes, open or closed
    if (n) {
      const v = G.vote ||= { options: [], open: 0, mine: -1, round: G.round };
      if (v.round !== G.round) { v.mine = -1; v.round = G.round; }
      v.options.length = n;
      for (let i = 0; i < n; i++) { const sd = r.u32(), key = r.str() || sd; v.options[i] = { level: key, votes: r.u8() }; }
      v.open = r.u8();
    } else G.vote = null;
  } else { G.nextLevel = null; G.vote = null; }
  G.roundsToWin = r.u8(); G.series[0] = r.u8(); G.series[1] = r.u8();   // a match's series (0 rounds to win: none)
  if (r.u8()) {   // a strike round (docs/strike-plan.md): attacker, integrity, the bombers in reserve and aloft, the clock
    const S = G.strike ||= {}; askSheet('sb');   // (before the first bomber is up)
    S.attacker = r.u8(); S.integ = r.u8() / 200; S.reserve = r.u8(); S.aloft = r.u8(); S.secs = r.u16(); S.sortie = r.u8(); S.inAir = r.u8();
    S.air = { sorties: r.u8(), dropped: r.u16(), hits: r.u16(), downed: r.u8() };   // (the round's air war: the round-end card)
    const nb = r.u8(), was = S.bunkers;
    S.bunkers = [];
    for (let i = 0; i < nb; i++) S.bunkers.push(r.u8() / 255);   // (each AA bunker's health, 0 a ruin: drawBunkers, the flag row, the radar)
    if (was?.length === nb) S.bunkers.forEach((h, i) => { if (h <= 0 && was[i] > 0) bunkerFell(i); });
  } else G.strike = null;
  G.matchWon = G.roundsToWin && G.phase === 1 && G.winner >= 0 && G.winner < 2 && G.series[G.winner] >= G.roundsToWin ? 1 : 0;
  if (G.phase === 1 && !G.matchWon) prefetchNextMap(); else G.nextPrefetched = false;
  readEnv(r, G.env);
  const nf = r.u8();
  for (let i = 0; i < nf; i++) { const o = r.i8(), c = r.i8() / 127; if (G.flags[i]) { G.flags[i].owner = o >= 3 ? o - 4 : o; G.flags[i].contested = o >= 3; G.flags[i].cap = c; } }
  const nh = r.u8();   // the armoured train's hold on each railway (shared/train.js), as a flag's
  for (let i = 0; i < nh; i++) { const o = r.i8(), c = r.i8() / 127, h = G.holds[i] ||= { owner: -1, cap: 0 }; h.owner = o >= 3 ? o - 4 : o; h.contested = o >= 3; h.cap = c; }
  // the snapshot, its maps and their entries: reused from the one the interpolation buffer last let go of (snapPool),
  // each entry with every field in one order. Decoded afresh, ~70 objects 20 times a second lived the buffer's two
  // seconds - long enough to be promoted, the largest share of what the major GC had to sweep
  // (its maps aren't cleared - clear() makes a new table - but set again key by key, and what this one lacks deleted
  // after: dropStale)
  const S = snapPool.pop() || { tick: 0, players: new Map(), vehicles: new Map(), projs: new Map(), pp: [], vp: [], jp: [], nv: 0 };
  S.tick = tick;
  const np = r.u8();
  for (let i = 0; i < np; i++) {
    const id = r.u8(), bits = r.u8();
    const p = S.pp[i] || (S.pp[i] = { id: 0, alive: 0, team: 0, crouch: 0, ads: 0, firing: 0, reload: 0, sprint: 0, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, health: 0, weapon: 0,
      prim: 0, veh: -1, seat: 0, prone: 0, spawnSafe: false, repairing: 0, mv: 0, chute: 0, lean: 0, att: 0 });
    p.id = id; p.alive = bits & 1; p.team = (bits >> 1) & 1; p.crouch = (bits >> 2) & 1; p.ads = (bits >> 3) & 1; p.firing = (bits >> 4) & 1; p.reload = (bits >> 5) & 1; p.sprint = (bits >> 6) & 1;
    p.x = r.pos(); p.y = r.pos(); p.z = r.pos(); p.yaw = (r.u16() / 65535) * Math.PI * 2 - Math.PI; p.pitch = r.i16() / 20000; p.health = r.u8();
    const w = r.u8(); p.prim = w >> 2; p.weapon = w & 3;   // (the primary in bits 2-7: PRIMARIES)
    const veh = r.u8(); p.veh = veh === 255 ? -1 : veh; p.seat = r.u8(); const stance = r.u8(); p.prone = stance & 1; p.spawnSafe = !!(stance & 2); p.repairing = (stance >> 2) & 1; p.mv = (stance >> 3) & 3; p.chute = (stance >> 5) & 1; p.lean = r.i8() / 127; p.att = r.u8();
    S.players.set(id, p);
  }
  dropStale(S.players, S.pp, np);
  const nv = r.u8();
  for (let i = 0; i < nv; i++) {
    const id = r.u8(), b = r.u8();
    const v = S.vp[i] || (S.vp[i] = { id: 0, type: 0, team: 0, alive: 0, burning: 0, onGround: 0, alt: 0, make: 0, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0,
      turret: 0, gun: 0, hp: 0, occ: 0, throttle: 0, vx: 0, vy: 0, vz: 0, slung: -1 });
    v.id = id; v.type = b & 3; v.team = (b >> 2) & 1; v.alive = (b >> 3) & 1; v.burning = (b >> 4) & 1; v.onGround = (b >> 5) & 1; v.alt = (b >> 6) & 1; v.make = (b >> 7) & 1;
    v.x = r.pos(); v.y = r.pos(); v.z = r.pos(); v.yaw = (r.u16() / 65535) * Math.PI * 2 - Math.PI; v.pitch = r.i8() / 100; v.roll = r.i8() / 100;
    v.turret = (r.u16() / 65535) * Math.PI * 2 - Math.PI; v.gun = r.i16() / 10000; v.hp = r.u8() / 255; v.occ = r.u8(); v.throttle = r.i8() / 127;
    v.vx = r.i16() / 64; v.vy = r.i16() / 64; v.vz = r.i16() / 64;
    { const c = r.u8(); v.slung = c === 255 ? -1 : c; }   // (the transport carrying it on its sling: shared/sling.js)
    v.type |= (((v.occ >> 4) & 1) << 2) | (((v.occ >> 7) & 1) << 3); v.occ = (v.occ & 15) | (((v.occ >> 5) & 3) << 4);   // (the type's third and fourth bits ride in the occupancy byte, bits 4 and 7; seats 4-5 in bits 5-6: rv.occ is then a plain bit per seat)
    S.vehicles.set(id, v);
  }
  dropStale(S.vehicles, S.vp, nv); S.nv = nv;
  const npr = r.u8();
  for (let i = 0; i < npr; i++) {
    const id = r.u16(), tb = r.u8();   // (bit 7: the thrower's team - a mine's band)
    const q = S.jp[i] || (S.jp[i] = { id: 0, type: 0, team: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 });
    q.id = id; q.type = tb & 0x7f; q.team = tb >> 7; q.x = r.pos(); q.y = r.pos(); q.z = r.pos(); q.vx = r.i16() / 32; q.vy = r.i16() / 32; q.vz = r.i16() / 32;
    S.projs.set(id, q);
  }
  dropStale(S.projs, S.jp, npr);
  const gone = net.pushSnapshot(S);
  if (gone && gone !== G.snapA && gone !== G.snapB && snapPool.length < 4) snapPool.push(gone);   // (one still drawn from is left to the GC)
  reconcile(ack);
}
const snapPool = [];
// a reused snapshot's map after decoding into it: the first n of `pool` are this snapshot's entries; any key whose
// value isn't one of them under its own id is left over from the snapshot it was before, and goes
function dropStale(m, pool, n) {
  if (m.size === n) return;   // (every key set this time: the n entries' ids are distinct)
  for (const [k, v] of m) { const i = pool.indexOf(v); if (i < 0 || i >= n || v.id !== k) m.delete(k); }
}

// a landed helicopter is solid (the server pushes everyone out of it too; doing it here keeps our own soldier from
// rubber-banding against it)
// the biome turns rain to snow (shared/biomes.js: snow cover > 0)
function snowing() { return !!map && (biome(map.biome).snow || 0) > 0; }
function sandy() { return !!map && (biome(map.biome).sand || 0) > 0; }   // the desert: its storms are sand, not rain
// out on the snow (or the snowy ice) or the sand: not on a road, not indoors or on a floor, on ground that holds it
function snowyGround(x, y, z) {
  if (!(snowing() || sandy()) || G.indoor) return false;
  const g = map.solidAt ? map.solidAt(x, z) : map.heightAt(x, z);
  if (y > g + 0.25 || map.normalAt(x, z)[1] < 0.8) return false;   // on something, or on bare rock
  return map.roadDist(x, z) > 2.6;
}
// what a foot lands on, for its step's sound (audio.step: step_<surface>): the top of a box under it (a floor, a deck,
// a step, a roof: by its make, impactSurface), shallow water, snow or sand (snowyGround), a road or track (dirt), or
// grass; ice and bare rock as stone
const fsTmp = [];
function footSurface(x, y, z) {
  if (!map) return null;
  const land = map.solidAt ? map.solidAt(x, z) : map.heightAt(x, z);
  if (y > land + 0.12) {
    let top = null;
    for (const b of map.queryBoxes(x - 0.15, y - 0.35, z - 0.15, x + 0.15, y + 0.05, z + 0.15, fsTmp)) if ((b.ramp ? boxTop(b, x, z) : b.max[1]) <= y + 0.06 && (!top || b.max[1] > top.max[1])) top = b;
    if (top) { const k = impactSurface(top); return k === SURFACE.WOOD ? 'wood' : k === SURFACE.METAL ? 'metal' : k === SURFACE.SOFT ? 'dirt' : 'stone'; }
  }
  if (map.heightAt(x, z) < WATER_LEVEL - 0.05 && y < WATER_LEVEL + 0.4 && !(map.iceY != null && y >= map.iceY - 0.05)) return 'water';   // wading
  if (snowyGround(x, y, z)) return snowing() ? 'snow' : 'sand';
  if (map.iceY != null && Math.abs(y - map.iceY) < 0.1) return 'stone';   // on the ice
  if (map.normalAt(x, z)[1] < 0.8) return 'stone';   // bare rock
  if (map.roadDist(x, z) < 2.6) return sandy() ? 'sand' : 'dirt';
  return sandy() ? 'sand' : snowing() ? 'snow' : 'grass';
}
// footprints in the snow: a pair of prints per step, left and right, fading over a minute and a half (a pool)
const prints = [], printM = mat4.create(), PRINT_LIFE = 90, PRINT_COL = [0.36, 0.39, 0.45], PRINT_SAND = [0.38, 0.28, 0.17];   // (in the desert: in the sand)
function footprint(x, y, z, yaw, side) {
  if (prints.length >= 600) prints.shift();
  const sx = Math.cos(yaw) * 0.12 * side, sz = -Math.sin(yaw) * 0.12 * side;
  prints.push({ x: x + sx, z: z + sz, y: (map.solidAt ? map.solidAt(x + sx, z + sz) : map.heightAt(x + sx, z + sz)) + 0.006, yaw, t: G.time });
}
function drawPrints(eye) {
  if (!prints.length) return;
  while (prints.length && G.time - prints[0].t > PRINT_LIFE) prints.shift();
  for (const p of prints) {
    if (Math.abs(p.x - eye[0]) > 60 || Math.abs(p.z - eye[2]) > 60) continue;
    const fade = 1 - (G.time - p.t) / PRINT_LIFE, k = 0.82 + 0.18 * (1 - fade);   // filling in with snow as it fades
    mat4.compose(printM, p.x, p.y, p.z, p.yaw, 0, 0, 1, 1, 1);
    const pc = sandy() ? PRINT_SAND : PRINT_COL;
    dyn.box(printM, 0, 0, 0, 0.13, 0.012, 0.3, [pc[0] / k, pc[1] / k, pc[2] / k], MAT.RUBBER);
  }
}

function solidVehiclesPred(p) {
  if (p.veh >= 0 || !p.alive) return;
  // parked tanks and jeeps: exactly as the server does it, from the newest snapshot's pose (not the drawn one, which is interpolated)
  const latest = net.snaps[net.snaps.length - 1];   // (its vehicles in the order the wire has them: vp, nv - a reused snapshot's map keeps its old keys' order)
  if (latest) for (let i = 0; i < latest.nv; i++) parkedPush(p, latest.vp[i]);
  for (const rv of G.vehicles.values()) {
    if (isHeli(rv.type)) heliPush(p, rv, PLAYER.radius, PLAYER.height);
    else if (rv.type === VT.BOAT) boatSolid(p, rv, PLAYER.radius, PLAYER.height, DT);   // (its deck to stand on, its hull to bump into)
    else if (VDEF[rv.type].rail) trainSolid(p, rv, PLAYER.radius, PLAYER.height, DT);   // (the armoured train: a wagon's deck to ride, its hulls)
  }
}

function replayInput(inp) {
  const p = G.pred;
  stepPlayer(p, inp, map, DT);
  solidVehiclesPred(p);
  if (p.veh >= 0 && G.predVeh) {
    if (p.seat === 0) stepVehicle(G.predVeh, inp, map, DT, envPhys(), undefined, predLoadFor(G.predVeh));
    else stepSeat(G.predVeh, p.seat, inp, DT, newVehEvent());
  }
}

// The load slung under the pilot's own transport (shared/sling.js), predicted with it so the cable between them stays
// taut: G.predLoad, from the full state's v.loadV; null for anyone else, and when nothing is slung
function predLoadFor(v) { return v && G.predLoad && v.load >= 0 && G.predLoad.id === v.load ? G.predLoad : null; }
function syncPredLoad(seat) {
  const sv = G.serverVeh, L = seat === 0 && sv.load >= 0 && sv.loadV ? sv.loadV : null;
  if (!L) { G.predLoad = null; return false; }
  const fresh = !G.predLoad || G.predLoad.id !== L.id;
  G.predLoad = copyVehicle(fresh ? {} : G.predLoad, L);
  if (fresh) { G.prevLoad = copyVehicle({}, L); G.loadVisOff = [0, 0, 0]; }
  return fresh;
}

// The way a fresh soldier looks: from a base, a squadmate or a beacon toward the front, past what's parked in the way
// (shared/lookout.js, which the server picked the spot by); out of a plane or into a vehicle, toward the enemy's half
function firstLook(s) {
  if (G.revived || s.chute || s.veh >= 0) return G.team === 0 ? -Math.PI / 2 : Math.PI / 2;
  const front = frontYaw(map, G.flags.map((f) => f.owner), G.team, s.x, s.z);
  return lookOut(map, around(map, [...G.vehicles.values()], s.x, s.z), s.x, s.y, s.z, front).yaw;
}

function reconcile(ack) {
  const s = G.server, p = G.pred;
  G.pending.ack(ack);
  if (!s.alive) {
    if (p.alive) onSelfDeath();
    copyPlayerState(p, s); copyPlayerState(G.prev, s);
    G.alive = false; G.predVeh = null;
    return;
  }
  if (!p.alive) {
    copyPlayerState(p, s); copyPlayerState(G.prev, s);
    input.yaw = firstLook(s); input.pitch = 0;
    G.visOff = [0, 0, 0];
    // a fresh soldier stands up, hip-firing, rifle in hand: no stance, run or aim toggle carried over from the last life,
    // and no weapon choice either (the server deployed it with the rifle; the old choice would switch straight back).
    // A revived soldier keeps the weapon it fell with.
    if (!G.revived) input.weapon = 0;
    input.crouchToggle = input.proneToggle = input.adsLatch = input.runLatch = false; input.mouse.r = false;
    endWatch();
    G.firstDraw = G.revived ? -1 : 0;   // (a fresh life: the gun comes up and its handle is racked once - FIRST_DRAW; not after a revive)
    G.alive = true; G.deployRequested = false; G.deathCam = 0; G.spawnT = G.revived ? SPAWN_DUR : 0; G.spawnedAt = G.time;   // starts the drop from the overview (not after a revive)
    G.revived = false;
    G.adsT = G.adsV = G.aimRecovery = 0;
    onSpawned();
    // the flag we picked was lost before we dropped in: the server used the nearest base we still hold
    const want = G.spawnWant ?? -1; G.spawnWant = -1;
    if (want >= 0 && want < map.flags.length) {
      const f = map.flags[want];
      if (Math.hypot(s.x - f.x, s.z - f.z) > 45) hud.notice(`${f.name} WAS LOST · DEPLOYED AT THE NEAREST SPAWN POINT`, '#ff9271', 3.5, 2);
    }
    if (!input.locked && document.activeElement !== hud.el.chatInput) input.requestLock();   // back in the fight: grab the mouse (the Deploy click still counts as a user gesture)
    hud.showDeploy(false);
    if (input.cursor && !G.menuOpen) input.stopCursor();
    G.predVeh = null;
    G.pending.replay(replayInput);
    copyPlayerState(G.prev, p);
    return;
  }
  const wasVeh = p.veh;
  const ox = p.x, oy = p.y, oz = p.z;
  copyPlayerState(p, s);
  if (s.veh >= 0) {
    const fresh = !G.predVeh || wasVeh !== s.veh;
    const old = G.predVeh ? [G.predVeh.x, G.predVeh.y, G.predVeh.z] : null;
    if (fresh) {
      G.predVeh = copyVehicle({}, G.serverVeh); G.prevVeh = copyVehicle({}, G.serverVeh); G.vehVisOff = [0, 0, 0]; input.inVehicle = true; input.adsLatch = false; G.lastSeat = s.seat;
      // climbed in from on foot: look where the vehicle points (the enter animation turns the view there too), so
      // the mouse/stick starts from the vehicle's heading instead of wherever the soldier was facing
      if (wasVeh < 0) { hintUsed('enter'); input.yaw = G.serverVeh.yaw; input.pitch = isHeli(G.serverVeh.type) ? -0.05 : -0.08; }
    }
    else if (s.seat !== G.lastSeat) { hintUsed('seat'); G.lastSeat = s.seat; }
    else copyVehicle(G.predVeh, G.serverVeh);
    input.vehSeat = seatTouch(G.serverVeh.type, s.seat);   // (which touch buttons show, and what jump and crouch are called)
    const oldL = G.predLoad && G.predLoad.id === G.serverVeh.load ? [G.predLoad.x, G.predLoad.y, G.predLoad.z] : null;
    const freshL = syncPredLoad(s.seat);
    G.pending.replay(replayInput);
    if (!fresh && s.seat === 0 && old) {
      absorbError(G.vehVisOff, old[0] - G.predVeh.x, old[1] - G.predVeh.y, old[2] - G.predVeh.z, 5);
    }
    if (G.predLoad && oldL && !freshL) absorbError(G.loadVisOff, oldL[0] - G.predLoad.x, oldL[1] - G.predLoad.y, oldL[2] - G.predLoad.z, 5);
    if (G.predLoad && freshL) copyVehicle(G.prevLoad, G.predLoad);
    if (fresh) copyVehicle(G.prevVeh, G.predVeh);
  } else {
    G.predVeh = null; input.inVehicle = false; input.vehSeat = null;
    G.pending.replay(replayInput);
    if (wasVeh >= 0) { G.visOff = [0, 0, 0]; copyPlayerState(G.prev, p); hintUsed('exit'); }
    else {
      absorbError(G.visOff, ox - p.x, oy - p.y, oz - p.z, 4);
    }
  }
  G.alive = true;
}

// ---------------- killcam ----------------
// The last moments before a death, replayed from over the killer's shoulder once the fall has played (the death cam
// then rises to the overview as before): who shot from where, and how they saw us. Client only: every 50 ms the
// soldiers near us are kept as drawn (on the interpolated timeline, by server tick: G.renderTick), our own soldier
// by the tick it's predicted at, and the shots by their event's tick; the replay draws those, the world as it is now.
// Only a killer on foot we have a record of: in a vehicle, a mast, a fall or ourselves the death cam is as before.
const KC = { keep: 7, every: 3, fly: 1.15, flyFar: 0.55, before: 2.4, after: 0.35, slowFrom: 0.55, slow: 0.35, rise: 1.3, start: 0.78 };   // (start: in the death cam's time less DEATH_EXTRA - the fall's end)   // s; every in ticks
const kcRing = [], kcSelf = [], kcShots = [];
let kcLastTick = -1;
function kcRecord(eye) {
  if (!G.inGame || net.spectate || (G.kc && !G.kc.over)) return;   // (not while a replay plays: it reads what's kept)
  const rt = G.renderTick ?? 0;
  if (rt - kcLastTick < KC.every) return;
  kcLastTick = rt;
  // what falls out of the window is kept for reuse (kcFrames, kcSoldiers, kcSelves): seven seconds of copies, made
  // afresh, were all promoted to the old generation before they went (the second largest share of a major GC's sweep)
  const keep = KC.keep * TICK_RATE, cut = rt - keep;
  while (kcRing.length && kcRing[0].tick < cut) { const f = kcRing.shift(); for (const o of f.list) kcSoldiers.push(o); f.list.length = 0; kcFrames.push(f); }
  while (kcSelf.length && kcSelf[0].tick < net.serverTick() - keep) kcSelves.push(kcSelf.shift());
  while (kcShots.length && kcShots[0].tick < cut) kcShots.shift();
  const f = kcFrames.pop() || { tick: 0, list: [] };
  f.tick = rt;
  for (const p of G.remote.values()) {
    if (p.id === G.myId || (p.x - eye[0]) ** 2 + (p.z - eye[2]) ** 2 > 260 * 260) continue;
    const o = kcSoldiers.pop() || kcSoldier();
    o.id = p.id; o.cls = G.roster.get(p.id)?.cls ?? 0;
    o.x = p.x; o.y = p.y; o.z = p.z; o.yaw = p.yaw; o.pitch = p.pitch; o.speed = p.speed; o.vx = p.vx; o.vz = p.vz; o.vy = p.vy;
    o.crouch = p.crouch; o.prone = p.prone; o.weapon = p.weapon; o.prim = p.prim; o.att = p.att; o.alive = p.alive; o.veh = p.veh; o.lean = p.lean;
    o.ads = p.ads; o.sprint = p.sprint; o.reload = p.reload; o.team = p.team; o.mv = p.mv; o.mvAt = p.mvAt;
    f.list.push(o);
  }
  kcRing.push(f);
  if (G.alive) {
    const s = G.pred, o = kcSelves.pop() || { tick: 0, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, crouch: 0, prone: 0, weapon: 0, prim: 0, att: 0, speed: 0, vx: 0, vz: 0, vy: 0, veh: -1, alive: 1, team: 0, lean: 0, cls: 0 };
    o.tick = net.serverTick(); o.x = s.x; o.y = s.y; o.z = s.z; o.yaw = input.yaw; o.pitch = input.pitch; o.crouch = s.crouch; o.prone = s.prone; o.weapon = s.weapon; o.prim = s.prim || 0; o.att = s.att || 0;
    o.speed = Math.sqrt(s.vx * s.vx + s.vz * s.vz); o.vx = s.vx; o.vz = s.vz; o.vy = s.vy; o.veh = s.veh; o.alive = 1; o.team = G.team; o.lean = s.lean || 0; o.cls = settings.cls ?? 0;
    kcSelf.push(o);
  }
}
const kcFrames = [], kcSoldiers = [], kcSelves = [];
// a kept soldier (what the replay draws a soldier from), its fields in one order
const kcSoldier = () => ({ id: 0, cls: 0, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, speed: 0, vx: 0, vz: 0, vy: 0, crouch: 0, prone: 0, weapon: 0, prim: 0, att: 0,
  alive: 0, veh: -1, lean: 0, ads: 0, sprint: 0, reload: 0, team: 0, mv: 0, mvAt: undefined });
// a soldier at replay tick R: between the two kept samples either side (angles the short way round)
const kcOut = new Map();
function kcAt(ring, R, id, out) {
  let i = 0; while (i < ring.length - 1 && ring[i + 1].tick <= R) i++;
  const A = ring[i], B = ring[Math.min(ring.length - 1, i + 1)];
  const a = id === null ? A : A?.list.find((q) => q.id === id), b = id === null ? B : B?.list.find((q) => q.id === id);
  if (!a) return null;
  const t = b && B.tick > A.tick ? clamp((R - A.tick) / (B.tick - A.tick), 0, 1) : 0;
  Object.assign(out, a);
  if (b && t > 0) {
    for (const k of ['x', 'y', 'z', 'speed', 'vx', 'vz', 'vy', 'pitch', 'lean']) if (typeof a[k] === 'number' && typeof b[k] === 'number') out[k] = a[k] + (b[k] - a[k]) * t;
    out.yaw = lerpAngle(a.yaw, b.yaw, t);
    if (t > 0.5) { out.alive = b.alive; out.weapon = b.weapon; out.crouch = b.crouch; out.prone = b.prone; out.veh = b.veh; }
  }
  return out;
}
// worked out once the fall has played: the replay, if there's one to show
// the killcam's frame report (telemetry event 'killcam', once it ends): per part - the fall before it, the flight to
// the killer, the replay - how many frames, their intervals' mean / max and how many over 50 and 33 ms, the page's own
// work, and how often the static shadow map was re-cast. Phones stutter there below the hitch log's 100 ms: this says
// which part, and whether the page or the GPU
const kcStat = { on: false, at: 0, parts: {}, shadow: 0 };
function kcReport(part) {
  const now = performance.now();
  if (!part) {
    if (kcStat.on && kcStat.parts.flight) {
      for (const q of Object.values(kcStat.parts)) { q.mean = Math.round(q.sum / q.n * 10) / 10; q.max = Math.round(q.max); delete q.sum; }
      telemetry?.event('killcam', { parts: kcStat.parts, size: renderer ? `${renderer.w}x${renderer.h}` : null, relief: renderer?.relief || 0, skipped: !!G.kc?.skipped, far: G.kc?.view && G.kc?.cam ? Math.round(Math.hypot(G.kc.view.pos[0] - G.kc.cam.pos[0], G.kc.view.pos[2] - G.kc.cam.pos[2])) : null });
    }
    kcStat.on = false; return;
  }
  const sh = renderer?.stats.shadowStatic || 0;
  if (!kcStat.on) { kcStat.on = true; kcStat.parts = {}; kcStat.at = now; kcStat.shadow = sh; return; }
  const q = kcStat.parts[part] ||= { n: 0, sum: 0, max: 0, over50: 0, over33: 0, shadow: 0 };
  const iv = now - kcStat.at;
  q.n++; q.sum += iv; if (iv > q.max) q.max = iv;
  if (iv > 50) q.over50++; if (iv > 33) q.over33++;
  q.shadow += sh - kcStat.shadow; kcStat.shadow = sh; kcStat.at = now;
}
function makeKillcam() {
  if (G.killFocus || G.killer < 0 || G.killer === G.myId || G.killTick == null || !kcRing.length) return null;
  const K = G.killTick, to = K + Math.round(KC.after * TICK_RATE);
  if (kcRing[0].tick > K - TICK_RATE || kcRing[kcRing.length - 1].tick < K) return null;   // (not enough kept either side: a second of lead-up at least - a slow device's fall can outlast the rest)
  const k = kcAt(kcRing, K, G.killer, {});
  if (!k || k.veh >= 0) return null;
  // the flight in from where the death cam lies (G.deathView): longer the further off the killer is, and the replay
  // starts that much earlier, so the lead-up plays under it and the moments before the kill are seen from the shoulder
  const dv = G.deathView, dist = dv ? Math.hypot(dv.pos[0] - k.x, dv.pos[2] - k.z) : 0;
  const fly = dv ? KC.fly + KC.flyFar * Math.min(1, dist / 150) : 0;
  const from = Math.max(kcRing[0].tick, K - Math.round((KC.before + fly) * TICK_RATE));
  const ro = G.roster.get(G.killer);
  hud.killcam?.({ name: ro?.name || '', team: ro?.team ?? -1, weapon: KW_NAMES[G.killW] || '', kw: G.killW, head: !!G.killHead });
  return { K, from, to, R: from, t: 0, shot: kcShots.findIndex((e) => e.tick >= from), cam: null, over: false, riseT: 0, fly, flyT: 0, view: dv && { pos: dv.pos.slice(), yaw: dv.yaw, pitch: dv.pitch, roll: dv.roll, fov: dv.fov }, inK: dv ? 0 : 1 };
}
// the replay's clock: real time until slowFrom s before the kill, slowed after; returns the camera
const kcKiller = {}, kcEye = [0, 0, 0];
function killcamStep(kc, dt) {
  const slowAt = kc.K - KC.slowFrom * TICK_RATE;
  kc.R = Math.min(kc.to, kc.R + dt * TICK_RATE * (kc.R >= slowAt ? KC.slow : 1));
  const k = kcAt(kcRing, kc.R, G.killer, kcKiller);
  if (!k) return null;
  // over the killer's shoulder: back along the aim, to the right and a little up, looking where they look
  const h = k.prone ? 0.45 : k.crouch ? 1.15 : PLAYER.eye, cy = Math.cos(k.yaw), sy = Math.sin(k.yaw), cp = Math.cos(k.pitch || 0), sp = Math.sin(k.pitch || 0);
  const ax = -sy * cp, ay = sp, az = -cy * cp, rx = cy, rz = -sy;   // (the aim: not fx, which is the effects)
  kcEye[0] = k.x - ax * 1.5 + rx * 0.5; kcEye[1] = k.y + h + 0.28 - ay * 1.5; kcEye[2] = k.z - az * 1.5 + rz * 0.5;
  const g = map ? map.heightAt(kcEye[0], kcEye[2]) + 0.4 : -1e9;
  if (kcEye[1] < g) kcEye[1] = g;
  // the shots fired by the replayed moment: their flash and tracer (no sound: the replay is silent but for the kill)
  while (kc.shot >= 0 && kc.shot < kcShots.length && kcShots[kc.shot].tick <= kc.R) {
    const e = kcShots[kc.shot++], who = e.id === G.killer ? k : kcAt(kcRing, e.tick, e.id, kcOut.get(e.id) || (kcOut.set(e.id, {}), kcOut.get(e.id)));
    if (!who) continue;
    const m = [0, 0, 0]; soldierMuzzle(who, m);
    const d = [e.x - m[0], e.y - m[1], e.z - m[2]], l = Math.hypot(...d) || 1;
    fx.muzzle(m[0], m[1], m[2], d[0] / l, d[1] / l, d[2] / l, e.w === 1);
    if (e.w !== 1) fx.tracer(m[0], m[1], m[2], e.x, e.y, e.z, 1.1);
  }
  if (kc.R >= kc.to) kc.over = true;
  return { pos: kcEye, yaw: k.yaw, pitch: (k.pitch || 0) - 0.06, k };
}
// ---------------- parachutes (CHUTE in constants.js, shared/sim.js) ----------------
// An open canopy over each soldier under one, ours too (so in first person it's overhead and its lines run up past the
// edges of the view): a ram-air wing of nine cells in an arc, flying the way the soldier last looked when it opened and
// turning after where they look, with its lines down to the shoulders. It bursts open over ~0.35 s from a streamer,
// then breathes a little. Olive and sand cells, the centre one in the side's colour.
const chM = new Float32Array(16);
// The transport planes' passes (shared/flyover.js): each side's flies in over its HQ as a round starts, and while it's over
// its drop zone the side may deploy from its ramp (AIRDROP_SPAWN). Its path is the map's; only when it set out is sent.
// passAt(team, tick) -> { P, t } while that side's plane is in the air at that server tick (early: or still mustering, t < 0)
function passAt(team, tick, early = false, q = G.passes[team]) {
  if (!q || !map?.hqs) return null;
  if (q.map !== map) { q.P = passPath(map, team); q.map = map; }
  const t = (tick - q.tick0) / TICK_RATE;
  return (t >= 0 || early) && t <= q.P.dur ? { P: q.P, t } : null;
}
// our side's jump: where the plane is (or will be when the ramp opens) and how long until it does. The Airdrop is always
// there to pick: with no plane on its way it's on call (call: picking it musters one, PASS.muster s, then it sets out)
function airdropState() {
  if (!(G.inGame && G.team >= 0 && G.team < 2 && map?.hqs) || (G.strike && G.strike.attacker !== G.team)) return (G.airdrop = null);   // (a strike round: the attackers' alone - game.js startPasses)
  const n = passAt(G.team, net.serverTick(), true);
  let P = n?.P, t = n?.t, call = false;
  if (!P || P.drop[1] <= P.drop[0] || t > P.drop[1]) {
    if (G.callPath?.map !== map || G.callPath.team !== G.team) G.callPath = { map, team: G.team, P: passPath(map, G.team) };
    P = G.callPath.P; t = -PASS.muster; call = true;
  }
  if (P.drop[1] <= P.drop[0]) {   // (no drop zone on this map)
    G.airdrop = null;
    if (hud.selectedSpawn === AIRDROP_SPAWN) { hud.selectedSpawn = hud.nearestSpawn({ ...G, map }, G.deathPos); hud.cache.spawnList = ''; }
    return null;
  }
  const jt = jumpTime(P, G.dropFrac);   // (where along the drop zone we jump: picked on the deploy map, hud.pickSpawnAt)
  const o = P.at(clamp(Math.max(t, jt), P.drop[0], P.drop[1]), G.airdrop?.at || {});
  P.line ??= dropLine(P);   // (the drop zone along its track, for the deploy map)
  return (G.airdrop = { x: o.x, y: o.y, z: o.z, wait: Math.max(0, jt - t), at: o, line: P.line, call, muster: !call && t < 0 });
}
// the airship over the battlefield, or there within SHIP_JUMP.soon s: either side may deploy from it (game.js airshipOpen) -> where it is,
// how long until it's there (0: it is) and how long it stays
const shipSeen = {};
function airshipJump() {
  const C = airship.C;
  if (!C || !G.inGame || G.phase !== 0 || G.strike || showOff('airship')) return (G.airshipJump = null);
  const t = net.serverTick() / TICK_RATE, S = shipSeen, o = airshipAt(C, t, S.o ||= {});
  if (S.C !== C || !(Math.abs(t - S.at) < 1)) {   // (looked ahead once a second; counted down between)
    S.C = C; S.at = t; S.wait = shipWait(map, C, t); S.left = S.wait ? 0 : shipWait(map, C, t, true, 200);
  }
  const wait = shipOver(map, o) ? 0 : Math.max(0.1, S.wait - (t - S.at));
  if (!(S.wait <= SHIP_JUMP.soon)) return (G.airshipJump = null);
  return (G.airshipJump = { x: o.x, y: o.y, z: o.z, wait, left: Math.max(0, S.left - (t - S.at)) });
}
// the deploy screen's line under the spawn points: our jump's countdown once we've asked for it, else (the plane on its way,
// another point picked) that it's coming - in the accent colour, as the Airdrop row flashes (hud.spawnListDom)
function airdropWait() {
  const a = airdropState(), mine = G.deployRequested && G.spawnWant === AIRDROP_SPAWN, ship = airshipJump();
  const hint = !!a && !a.call && !G.deployRequested && a.wait > 0.05;
  if (G.dropHint !== hint) { G.dropHint = hint; hud.el.deployInfo.classList.toggle('drop', hint); }
  if (a && mine && a.wait > 0.05) return `Jumping in ${Math.ceil(a.wait)} s`;
  if (ship && hud.selectedSpawn === AIRSHIP_SPAWN) return ship.wait > 0.05 ? `Airship over the battlefield in ${Math.ceil(ship.wait)} s` : `Jump, then ${input.label('Space').text} opens your parachute`;
  if (a && !G.deployRequested && hud.selectedSpawn === AIRDROP_SPAWN) return 'Click along the drop zone to pick where you jump';
  return hint ? `${a.muster ? 'Transport mustering' : 'Transport inbound'} · airdrop in ${Math.ceil(a.wait)} s` : undefined;
}
const planePose = {}, planeArgs = {}, planeVel = [0, 0, 0];
function drawPlanes(eye, dt) {
  const rt = G.renderTick ?? 0;
  for (let j = 0; j < 4; j++) {
    const team = j & 1, n = passAt(team, rt, false, j < 2 ? G.passes[team] : G.passOut[team]);
    if (!n) continue;
    const o = n.P.at(n.t, planePose), d = Math.hypot(o.x - eye[0], o.y - eye[1], o.z - eye[2]);
    // the ramp opens over the 3 s before the drop zone and shuts over the 3 s after it
    const P = n.P, k = P.drop[1] > P.drop[0] ? clamp(Math.min((n.t - P.drop[0] + 3) / 3, (P.drop[1] + 3 - n.t) / 3), 0, 1) : 0;
    planeArgs.x = o.x; planeArgs.y = o.y; planeArgs.z = o.z; planeArgs.yaw = o.yaw; planeArgs.pitch = o.pitch; planeArgs.roll = o.roll;
    planeArgs.team = team; planeArgs.lod = d < 120 ? 0 : d < 420 ? 1 : 2; planeArgs.ramp = k * k * (3 - 2 * k);
    planeArgs.prop = n.t * Math.PI * 2 * 4.3; planeArgs.beacon = (n.t % 1.2) < 0.12;
    const w = writerFor(o.x, o.y, o.z, 22);
    if (w) writePlane(w, planeArgs);
    // its four turboprops, heard from far off: the speed toward us bends their pitch (Doppler)
    planeVel[0] = o.vx; planeVel[1] = o.vy; planeVel[2] = o.vz;
    const toward = d > 1 ? -((o.x - eye[0]) * o.vx + (o.y - eye[1]) * o.vy + (o.z - eye[2]) * o.vz) / d : 0;
    if (d < 3200) audio.plane?.(j < 2 ? team : 'out' + team, [o.x, o.y, o.z], 343 / (343 - clamp(toward, -200, 200)), d, G.frame);   // (out of hearing past 3.2 km: the bombers' gate)
  }
  for (const b of window.BF?.debugPlanes || []) {   // (dev: BF.debugPlanes = [{ x, y, z, yaw, pitch, roll, team, ramp, lod }])
    writePlane(dyn, { prop: G.time * 27, beacon: (G.time % 1.2) < 0.12, ...b, lod: b.lod ?? 0 });
  }
}
// The archipelago's aircraft carriers (shared/carrier.js), one each side of the map: where each is is the map's and the
// server clock's, so they need nothing from the server. Their wakes, the jet on each catapult, the launches' steam,
// afterburners and roar (heard late: sound takes ~1-2 s to come that far)
const carriers = { map: null, list: [] };
function drawCarrier(eye, dt) {
  if (carriers.map !== map) {
    carriers.map = map;
    carriers.list = (map?.hqs ? carrierCourses(map) : []).map((C) => ({ C, pose: {}, jet: {}, args: {}, launched: -1, wakeAcc: 0 }));
  }
  if (showOff('carrier')) return;
  const t = window.BF?.carrierT ?? (G.renderTick ?? 0) / TICK_RATE;   // (BF.carrierT: a fixed moment, to look at them anywhere along their lines or at a launch)
  for (const K of carriers.list) drawOneCarrier(K, t, eye, dt);
}
function drawOneCarrier(K, t, eye, dt) {
  const C = K.C, o = carrierAt(C, t, K.pose);
  const d = Math.hypot(o.x - eye[0], o.z - eye[2]);
  if (d > 1700) return;   // (past the far plane)
  const a = K.args;
  a.x = o.x; a.y = o.y; a.z = o.z; a.yaw = o.yaw; a.pitch = o.pitch; a.roll = o.roll;
  a.lod = d < 550 ? 0 : d < 1100 ? 1 : 2; a.lights = renderer.E.night > 0.35;
  const w = writerFor(o.x, 25, o.z, 165);
  if (w) writeCarrier(w, a);
  // the wake: a few throws a second, so its trail is the same at any frame rate
  if (w === dyn && d < 1300 && !G.benchFreeze) {
    K.wakeAcc += dt * 3;
    const n = Math.floor(K.wakeAcc); K.wakeAcc -= n;
    if (n) fx.shipWake(o.x + o.hx * 146, o.z + o.hz * 146, o.x - o.hx * 150, o.z - o.hz * 150, -o.hz, o.hx, o.vx, o.vz, n);   // (the bow is ahead along its heading, the stern behind)
  }
  // the jet: on the catapult, shot off it, climbing away
  const j = carrierJet(C, t, K.jet);
  if (!j) return;
  const k = Math.floor((t + C.jetOff + CARRIER.hold) / CARRIER.every);
  const jd = Math.hypot(j.x - eye[0], j.y - eye[1], j.z - eye[2]);
  const burner = j.tau < -1.5 ? 0 : clamp(Math.min((j.tau + 1.5) / 1.5, (16 - j.tau) / 4), 0, 1);
  const jw = writerFor(j.x, j.y + 2, j.z, 10);
  if (jw) writeCarrierJet(jw, j, jd < 700 ? 1 : 2, burner * (0.8 + Math.random() * 0.2));
  if (j.tau >= 0 && j.tau < 2.4 && jw === dyn && Math.random() < dt * 20) {   // steam along the track behind it
    const s = 0.5 * CARRIER.accel * j.tau * j.tau * Math.random(), cy = Math.cos(o.yaw), sy = Math.sin(o.yaw), cz = CARRIER_CAT[2] - s;
    fx.catSteam(o.x + cy * CARRIER_CAT[0] + sy * cz, o.y + CARRIER_CAT[1], o.z - sy * CARRIER_CAT[0] + cy * cz);
  }
  if (j.tau >= 0 && K.launched !== k) {   // the launch: its roar, heard as late as the sound takes to get here
    K.launched = k;
    if (j.tau < 1 && jd < 2500) setTimeout(() => audio.jetLaunch?.([j.x, j.y, j.z], jd), jd / 343 * 1000);
  }
}
// The alpine maps' hydro dam (shared/dam.js): where it stands is the map's (damSite, worked out in initWorld). Its
// spillway throws up mist at its foot and roars, heard from across the valley
const dam = { D: null, mistAcc: 0 }, damFoot = [0, 0, 0];
function drawDam(eye, dt) {
  const D = dam.D;
  if (!D || showOff('dam')) return;
  const d = Math.hypot(D.x - eye[0], D.deepZ - eye[2]);
  if (d > 1700) return;
  const w = writerFor(D.x + D.side * 500, D.crest - 30, (D.zL + D.zR) / 2, 950);   // (one sphere round the wall, its foot and the reservoir out into the haze)
  // (drawn once a level of detail and kept, still: up to ~200 instances with its lake had been worked out every frame)
  const lod = d < 300 ? 0 : d < 700 ? 1 : 2, lit = renderer.E.night > 0.35;
  if (w) cachedDraw('dam', `${lod}|${lit}|${w === dyn ? 'd' : 's'}`, w, (ww) => writeDam(ww, D, lod, lit), w === dyn);
  // the spillway's foot: where its water meets the valley floor, toward the map
  const depth = D.crest - D.floor, foot = 3 + DAM.slope * Math.max(0, depth - 6.5);
  damFoot[0] = D.x - D.side * foot; damFoot[1] = D.floor + 1; damFoot[2] = D.deepZ;
  if (w === dyn && d < 1300 && !G.benchFreeze) {
    dam.mistAcc += dt * 6;
    const n = Math.floor(dam.mistAcc); dam.mistAcc -= n;
    for (let i = 0; i < n; i++) fx.catSteam(damFoot[0] + (Math.random() - 0.5) * 12, damFoot[1] + Math.random() * 3, damFoot[2] + (Math.random() - 0.5) * 14);
  }
  audio.spillway?.(damFoot, d, G.frame);
}
// The countryside maps' power station (shared/plant.js): steam welling out of both towers and drifting off downwind,
// a thin trail off the chimney, its warning lamps blinking
const plant = { P: null, acc: 0 };
function drawPlant(eye, dt) {
  const P = plant.P;
  if (!P || showOff('plant')) return;
  const d = Math.hypot(P.x - eye[0], P.z - eye[2]);
  if (d > 1700) return;
  const w = writerFor(P.x, 60, P.z, 200);
  const blink = (G.time % 1.6) < 0.5;
  const lod = d < 350 ? 0 : d < 800 ? 1 : 2, lit = renderer.E.night > 0.35;
  if (w) { cachedDraw('plant', `${lod}|${lit}|${w === dyn ? 'd' : 's'}`, w, (ww) => writePlant(ww, P, lod, lit, false), w === dyn); if (blink) writePlantLamps(w, P); }   // (kept; only its lamps blink)
  if (d < 1400 && !G.benchFreeze && !(window.BF?.plantSteam === false)) {   // (the plumes stand high: seen from far, so drawn whether the station is in view or not)
    plant.acc += dt * 3;
    const n = Math.floor(plant.acc); plant.acc -= n;
    const ws = G.env.windSpeed || 0, wx = Math.cos(G.env.windDir) * ws, wz = Math.sin(G.env.windDir) * ws;
    for (let i = 0; i < n; i++) for (const p of P.parts) {
      if (p.kind === 'tower') fx.plume(p.x, p.y + p.h + 3, p.z, wx, wz, false, P.scale);
      else if (p.kind === 'chimney' && Math.random() < 0.5) fx.plume(p.x, p.y + p.h + 4, p.z, wx, wz, true, P.scale);
    }
  }
}
// The desert maps' refinery (shared/refinery.js): its flare burning - flame and smoke off downwind - and its warning lamps
const refinery = { Q: null, acc: 0 };
function drawRefinery(eye, dt) {
  const Q = refinery.Q;
  if (!Q || showOff('refinery')) return;
  const d = Math.hypot(Q.x - eye[0], Q.z - eye[2]);
  if (d > 1700) return;
  const flick = 0.5 + 0.5 * Math.sin(G.time * 13.1) * Math.sin(G.time * 7.3 + 1.1);
  const w = writerFor(Q.x, 40, Q.z, 200);
  const lod = d < 350 ? 0 : d < 800 ? 1 : 2, lit = renderer.E.night > 0.35;
  if (w) { cachedDraw('refinery', `${lod}|${lit}|${w === dyn ? 'd' : 's'}`, w, (ww) => writeRefinery(ww, Q, lod, lit, false, null), w === dyn); writeRefineryLive(w, Q, (G.time % 1.6) < 0.5, flick); }   // (kept; its lamps and flame live)
  if (d < 1400 && !G.benchFreeze) {   // (the flame stands high: seen from far)
    refinery.acc += dt * 26;
    const n = Math.floor(refinery.acc); refinery.acc -= n;
    const ws = G.env.windSpeed || 0, f = Q.flame;
    if (n) fx.flare(f[0], f[1], f[2], Math.cos(G.env.windDir) * ws, Math.sin(G.env.windDir) * ws, n);
  }
}
// The alpine winter maps' ski jump (shared/skijump.js): its floodlights lit at night
const jump = { Q: null };
function drawSkijump(eye) {
  const Q = jump.Q;
  if (!Q || showOff('skijump')) return;
  const mx = Q.x + Q.dx * 80, mz = Q.z + Q.dz * 80, d = Math.hypot(mx - eye[0], mz - eye[2]);
  if (d > 1700) return;
  const w = writerFor(mx, Q.y - 30, mz, 140);
  const lod = d < 350 ? 0 : d < 800 ? 1 : 2, lit = renderer.E.night > 0.35;
  if (w) cachedDraw('skijump', `${lod}|${lit}|${w === dyn ? 'd' : 's'}`, w, (ww) => writeSkijump(ww, Q, lod, lit), w === dyn);
}
// The destroyed convoy (shared/convoy.js): one side's column shot to pieces on a road past the combat area - the game's
// own vehicles drawn as wrecks, the burning ones' fire and smoke (a column laid out as it would stand, as the horizon's
// plumes are), now and then a round cooking off in one, its pop heard as late as sound takes
const convoy = { Q: null, V: null, warm: -1 };
function drawConvoy(eye, dt) {
  const Q = convoy.Q;
  if (!Q || showOff('convoy')) return;
  if (Math.hypot(Q.x - eye[0], Q.z - eye[2]) > 1600) return;
  convoy.V ||= Q.cars.map((c) => ({ id: -1, type: c.type, x: c.x, y: c.y, z: c.z, yaw: c.yaw, pitch: c.pitch, roll: c.roll, team: Q.team, make: Q.team, alive: 0,
    turret: c.turret, gun: 0, wheel: 0, steer: 0, mgYaw: c.yaw, mgPitch: 0, bob: 0, lights: false, rotor: 0, rotorSpeed: 0, susp: null, occ: 0,
    fire: c.fire, cook: c.cook, top: c.rolled ? 0.9 : c.type === 1 ? 1.1 : 1.8, acc: Math.random(), fl: 0, next: 10 + Math.random() * 50 }));
  const ws = G.env.windSpeed || 0, wx = Math.cos(G.env.windDir) * ws * 0.6, wz = Math.sin(G.env.windDir) * ws * 0.6;
  const warm = convoy.warm !== (fx.clears || 0) && !G.benchFreeze;
  if (warm) convoy.warm = fx.clears || 0;
  for (const v of convoy.V) {
    const d = Math.hypot(v.x - eye[0], v.y - eye[1], v.z - eye[2]);
    v.lod = vehLod(d); v.far = v.lod >= 2;
    const w = writerFor(v.x, v.y + 1.5, v.z, 4.5);
    if (w) writeVehicle(w, v);
    if (!v.fire || G.benchFreeze) continue;
    if (warm) for (let i = 0; i < 40 * v.fire; i++) {   // (burning a while already)
      if (fx.convoySmoke(v.x, v.y + v.top, v.z, v.fire)) fx.hung(wx, 3.5, wz);
    }
    v.acc += dt * 1.1 * v.fire;
    for (; v.acc >= 1; v.acc--) fx.convoySmoke(v.x, v.y + v.top, v.z, v.fire);
    if (d < 900) { v.fl += dt * 26 * v.fire; for (; v.fl >= 1; v.fl--) fx.wreckFire(v.x, v.y + v.top, v.z); }   // (its flames, out of the top of the hull)
    if (v.cook && (v.next -= dt) <= 0) {   // a round cooking off
      v.next = 20 + Math.random() * 60;
      fx.cookOff(v.x, v.y + v.top, v.z);
      boomLater(v.x, v.y + 2, v.z, d, 'flak');
    }
  }
}
// Casualty evacuation (shared/medevac.js): each side's medevac helicopter flying from its field hospital past the skirt
// to the landing zone behind its HQ and back, its rotor wash, a smoke marker popped at the landing zone as it comes in,
// its sound; the hospital's helipad and ward tents, the ambulances. Where it is from the server's clock, so every
// client sees the same flights; how often it flies from the tickets its side lost of late (med.hist, medevacRate)
const med = { S: [null, null], o: [{}, {}], v: [null, null], hist: [], prev: null, amb: [], boat: [], smoke: [0, 0], wash: [0, 0] };
function medWorld(S, a, b) { return [S.pad.x - S.dz * a + S.dx * b, S.pad.z + S.dx * a + S.dz * b]; }
function medLost(team) {   // the tickets a side lost over the last two minutes (as the snapshots have it)
  const h = med.hist;
  if (!h.length || !G.tickets) return 0;
  return Math.max(0, h[0][1 + team] - G.tickets[team]);
}
const MEDIC_WHITE = [0.86, 0.86, 0.83], MEDIC_RED = [0.72, 0.06, 0.05], MEDIC_PAINT = [0.85, 0.85, 0.82];
const MED_TENTS = [20, 28.5, 37, 45.5], MED_CANVAS = [0.3, 0.32, 0.22], MED_DESERT = [0.55, 0.48, 0.34];
function writeHospital(w, S, lod) {
  const B = biome(map.biome), canvas = B.terrain?.desert ? MED_DESERT : MED_CANVAS, night = renderer.E.night > 0.5, g = (x, z) => drawnGround(map, x, z, S.mean);
  // the helipad: a concrete slab, its white H and ring of markers
  mat4.compose(skM, S.pad.x, S.pad.y - 0.3, S.pad.z, S.yaw, 0, 0, 1, 1, 1);   // (pad.y: its slab's top)
  w.box(skM, 0, -0.9, 0, 18, 2.4, 18, [0.42, 0.41, 0.39], MAT.CONCRETE);
  w.box(skM, -2.4, 0.31, 0, 1.2, 0.03, 7, MEDIC_PAINT, MAT.CLOTH);
  w.box(skM, 2.4, 0.31, 0, 1.2, 0.03, 7, MEDIC_PAINT, MAT.CLOTH);
  w.box(skM, 0, 0.31, 0, 3.6, 0.03, 1.2, MEDIC_PAINT, MAT.CLOTH);
  for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4; w.box(skM, Math.cos(a) * 7.8, 0.34, Math.sin(a) * 7.8, 0.5, night ? 0.12 : 0.08, 0.5, night ? [0.4, 1.4, 0.5] : [0.8, 0.75, 0.2], night ? MAT.EMISSIVE : MAT.PAINT); }
  // the windsock on its pole
  w.box(skM, -12, 3, -6, 0.14, 6, 0.14, [0.6, 0.6, 0.58], MAT.METAL);
  w.box(skM, -12, 5.6, -7.1, 0.5, 0.5, 2.2, [0.95, 0.45, 0.1], MAT.CLOTH);
  // the ward tents in a row beside it, each on its own ground, a red cross on a white square on its roof
  for (const a of MED_TENTS) {
    const [x, z] = medWorld(S, a, 0), y = g(x, z);
    mat4.compose(skM, x, y, z, S.yaw, 0, 0, 1, 1, 1);
    w.box(skM, 0, 0.3, 0, 6.4, 2.6, 12, canvas, MAT.CLOTH);   // (its walls, 1.6 m over the ground)
    for (const side of [-1, 1]) {
      mat4.compose(skR, x, y, z, S.yaw, 0, 0, 1, 1, 1);
      mat4.compose(skT, side * 1.6, 2.35, 0, 0, 0, -side * 0.55, 1, 1, 1);
      mat4.multiply(skT, skR, skT);
      w.box(skT, 0, 0, 0, 3.75, 0.08, 12.4, canvas, MAT.CLOTH);
      for (const e of [-1, 1]) w.box(skT, 0, -1.04, e * 5.97, 3.75, 2, 0.06, canvas, MAT.CLOTH);   // (the gable ends: under the roof's slope, their lower part inside the walls)
      if (lod < 2) { w.box(skT, 0, 0.06, 0, 2.2, 0.02, 2.2, MEDIC_WHITE, MAT.CLOTH); w.box(skT, 0, 0.08, 0, 1.6, 0.02, 0.5, MEDIC_RED, MAT.CLOTH); w.box(skT, 0, 0.08, 0, 0.5, 0.02, 1.6, MEDIC_RED, MAT.CLOTH); }
    }
    w.box(skM, 0, 0.85, -6.05, 1.6, 1.7, 0.04, night ? [1.1, 0.8, 0.45] : [0.08, 0.08, 0.07], night ? MAT.EMISSIVE : MAT.CLOTH);   // (its open door, lit at night)
  }
}
function drawMedevac(eye, dt) {
  if ((!med.S[0] && !med.S[1]) || showOff('medevac')) return;
  const t = window.BF?.medevacT ?? (G.renderTick ?? net.serverTick?.() ?? 0) / TICK_RATE, M = MEDEVAC;
  // the tickets of late: a sample every 2 s over the last two minutes (cleared when a new round fills them again)
  const h = med.hist, last = h[h.length - 1];
  if (G.tickets && (!last || G.time - last[0] >= 2)) {
    if (last && (G.tickets[0] > last[1] || G.tickets[1] > last[2])) h.length = 0;
    h.push([G.time, G.tickets[0], G.tickets[1]]);
    while (h.length > 1 && G.time - h[0][0] > 120) h.shift();
  }
  for (const S of med.S) {
    if (!S) continue;
    const team = S.team, n = Math.floor((t - team * M.every / 2) / M.every);
    let tau = t - sortieStart(team, n);
    if (tau > sortieTime(S) || G.benchFreeze || !goesOn(5, team, n, window.BF?.medevacGo ? 1 : medevacRate(medLost(team), G.startTickets))) tau = -1;
    const o = sortieAt(S, tau, med.o[team]);
    const v = med.v[team] ||= { id: -1, type: VT.TRANSPORT, team, make: team, alive: 1, wheel: 0, steer: 0, bob: 0, lights: false, rotor: 0, rotorSpeed: 0, susp: null, occ: 0, roll: 0 };
    v.x = o.x; v.y = o.y; v.z = o.z; v.yaw = o.yaw; v.pitch = o.pitch; v.rotorSpeed = o.rotor * 30;
    v.rotor = (v.rotor + dt * v.rotorSpeed) % (Math.PI * 2);
    const d = Math.hypot(o.x - eye[0], o.y - eye[1], o.z - eye[2]);
    v.lod = vehLod(d); v.far = v.lod >= 2; v.lights = renderer.E.night > 0.5;
    if (d < 2200) { const w = writerFor(o.x, o.y + 2, o.z, 9); if (w) writeMedevac(w, v); }
    // its rotor wash on the ground under it, the dust thrown out as it lifts and sets down
    if (o.rotor > 0.4 && o.up < 20 && d < 700 && !G.benchFreeze) {
      const gy = o.stage === 'pad' ? S.pad.y : o.stage === 'lz' ? S.lz.y - o.up : o.y - o.up, k = o.rotor * (1 - o.up / 20), sea = S.sea && gy < 1;   // (at sea: spray off the water)
      med.wash[team] += dt * 30 * k;
      for (; med.wash[team] >= 1; med.wash[team]--) fx.downwash(o.x, gy, o.z, Math.min(1, k + 0.15), sea);
    }
    // at sea, hovering over the boat: the wounded winched up on a stretcher, two lifts
    if (S.sea && o.stage === 'lz' && d < 1500) {
      const u = o.u, lift = u < 0.12 ? 1 - u / 0.12 : u < 0.2 ? 0 : u < 0.45 ? (u - 0.2) / 0.25 : u < 0.57 ? 1 - (u - 0.45) / 0.12 : u < 0.65 ? 0 : u < 0.9 ? (u - 0.65) / 0.25 : 1;
      const cx = Math.cos(o.yaw), sz = -Math.sin(o.yaw), dx = THELI_DOOR[0] + 0.6, top = o.y + 2.6;
      const wx = o.x + cx * dx, wz = o.z + sz * dx, bot = 0.5 + (top - 1.8 - 0.5) * lift, w = writerFor(wx, (top + bot) / 2, wz, 8);
      if (w) {
        mat4.compose(skM, wx, 0, wz, o.yaw, 0, 0, 1, 1, 1);
        w.box(skM, 0, (top + bot) / 2, 0, 0.04, top - bot, 0.04, [0.1, 0.1, 0.1], MAT.METAL);
        if (u < 0.9) { w.box(skM, 0, bot - 0.2, 0, 0.6, 0.12, 2.0, [0.3, 0.32, 0.22], MAT.CLOTH); if (u > 0.2 && u < 0.45 || u > 0.65) w.box(skM, 0, bot - 0.05, 0, 0.42, 0.22, 1.7, [0.22, 0.24, 0.2], MAT.CLOTH); }
      }
    }
    // a smoke marker popped at the landing zone as it comes in, until it's down
    const marking = (o.stage === 'out' && o.u > 0.3) || (o.stage === 'lz' && o.u < 0.4);
    if (marking && d < 1500 && !G.benchFreeze) {
      const ws = G.env.windSpeed || 0;
      med.smoke[team] += dt * 7;
      const mx = S.sea ? S.lz.x - S.dx * 4 : S.lz.x + 9, my = S.sea ? 1.2 : S.lz.y + 0.2, mz = S.sea ? S.lz.z - S.dz * 4 : S.lz.z - 4;   // (at sea: off the boat's stern)
      for (; med.smoke[team] >= 1; med.smoke[team]--) fx.markerSmoke(mx, my, mz, Math.cos(G.env.windDir) * ws * 0.5, Math.sin(G.env.windDir) * ws * 0.5);
    }
    if (o.rotor > 0.05 && d < 450 && sceneEngine('medevac' + team)) audio.engine('medevac' + team, VT.TRANSPORT, [o.x, o.y + 2, o.z], o.up > 1 ? 1 : 0.3, 0, G.frame, v.rotorSpeed);
    // the hospital (still: cached) and the ambulances
    const dh = Math.hypot(S.pad.x - eye[0], S.pad.z - eye[2]);
    if (S.sea) {   // the hospital ship (still: cached) and the boat bringing the wounded out, rising and falling on the swell
      const Q = S.ship, ds = Math.hypot(Q.x - eye[0], Q.z - eye[2]);
      if (ds < 2600) {
        const lod = ds < 350 ? 0 : ds < 900 ? 1 : 2, w = writerFor(Q.x, 10, Q.z, 75);
        if (w === dyn) cachedDraw('hospship' + team, `${map.hash || 'med'}|${lod}|${renderer.E.night > 0.5 ? 1 : 0}`, dyn, (ww) => writeHospitalShip(ww, Q, lod, renderer.E.night > 0.5), true);
      }
      const db = Math.hypot(S.lz.x - eye[0], S.lz.z - eye[2]);
      if (db < 2000) {
        const a = med.boat[team] ||= { x: S.lz.x + Math.cos(S.yaw) * (THELI_DOOR[0] + 0.6), z: S.lz.z - Math.sin(S.yaw) * (THELI_DOOR[0] + 0.6), yaw: S.yaw + 0.5, ramp: 0 };   // (under the helicopter's door, where the stretchers come down)
        a.y = Math.sin(t * 1.2 + team) * 0.12 - 0.05; a.pitch = Math.sin(t * 0.9 + team) * 0.02; a.roll = Math.sin(t * 1.1 + team * 2) * 0.035;
        const w = writerFor(a.x, 1, a.z, 7);
        if (w) writeLandingCraft(w, a, team, db < 300 ? 0 : db < 900 ? 1 : 2);
      }
      continue;
    }
    if (dh < 1800) {
      const lod = dh < 250 ? 0 : dh < 700 ? 1 : 2, w = writerFor(S.pad.x, S.pad.y + 3, S.pad.z + 0, 60);
      if (w === dyn) cachedDraw('hospital' + team, `${map.hash || 'med'}|${lod}|${renderer.E.night > 0.5 ? 1 : 0}`, dyn, (ww) => writeHospital(ww, S, lod), true);
    }
    const amb = med.amb[team] ||= [[20, 12], [37, 12], null].map((p, i) => {   // (two at the hospital, by its tents' doors; one at the landing zone)
      const [x, z] = p ? medWorld(S, p[0], p[1]) : [S.lz.x - S.dz * 13, S.lz.z + S.dx * 13], y = p ? drawnGround(map, x, z, S.mean) : map.heightAt(x, z);
      return { id: -1, type: VT.JEEP, team, make: team, alive: 1, x, y, z, yaw: S.yaw + (i === 2 ? 0.6 : 0), pitch: 0, roll: 0, wheel: 0, steer: 0, turret: 0, gun: 0, mgYaw: 0, mgPitch: 0, bob: 0, lights: false, rotor: 0, rotorSpeed: 0, susp: null, occ: 0 };
    });
    for (const a of amb) {
      const da = Math.hypot(a.x - eye[0], a.z - eye[2]);
      if (da > 1200) continue;
      a.lod = vehLod(da); a.far = a.lod >= 2; a.lights = renderer.E.night > 0.5;
      const w = writerFor(a.x, a.y + 1, a.z, 3);
      if (w) writeVehicle(w, a);
    }
  }
}
// The paradrop raids (shared/paradrop.js): a side's transport high over the battlefield, the enemy's flak bursting round
// it over the enemy's half, its stick of paratroopers leaving the ramp past the enemy's edge - falling free, their
// canopies bursting open, drifting down onto the horizon and gathered in - all from the server's clock, so every
// client sees the same raid; whether a raid goes follows the score (goesOn, kind 6: the side ahead raids more)
const drop = { F: null, flak: 0, p: {}, j: {}, args: {} };
const PARA_BODY = [[0.2, 0.22, 0.16], [0.38, 0.33, 0.24]];
function drawParadrop(eye, dt) {
  const F = drop.F;
  if (!F || showOff('paradrop')) return;
  const t = window.BF?.paradropT ?? (G.renderTick ?? net.serverTick?.() ?? 0) / TICK_RATE, P = PARADROP;
  for (let team = 0; team < 2; team++) {
    const n = Math.floor((t - team * P.every / 2) / P.every);
    for (const m of [n - 1, n]) {
      if (!window.BF?.paradropGo && !goesOn(6, team, m)) continue;
      const R = paraRaid(F, team, m);
      if (!R) continue;
      const s = t - R.t0;
      if (s < 0 || s > R.end) continue;
      const o = raidPlaneAt(R, s, drop.p);
      if (!o.gone) {
        const d = Math.hypot(o.x - eye[0], o.y - eye[1], o.z - eye[2]), a = drop.args;
        if (d < 2600) {
          a.x = o.x; a.y = o.y; a.z = o.z; a.yaw = o.yaw; a.pitch = 0; a.roll = 0; a.team = team; a.ramp = o.ramp;
          a.lod = d < 120 ? 0 : d < 420 ? 1 : 2; a.prop = s * Math.PI * 2 * 4.3; a.beacon = (s % 1.2) < 0.12;
          const w = writerFor(o.x, o.y, o.z, 22);
          if (w) writePlane(w, a);
          const toward = d > 1 ? -((o.x - eye[0]) * o.vx) / d : 0;
          audio.plane?.('raid' + team, [o.x, o.y, o.z], 343 / (343 - clamp(toward, -200, 200)), d, G.frame);
        }
        // the enemy's flak while it's over the enemy's half, out to its last jumper: bursts round and ahead of it
        if (o.x * R.dir > -40 && Math.abs(o.x) < F.hb + 420 && !G.benchFreeze) {
          drop.flak += dt * 4;
          for (; drop.flak >= 1; drop.flak--) {
            const ahead = Math.random() * 2, x = o.x + o.vx * ahead + (Math.random() - 0.5) * 110, y = o.y + (Math.random() - 0.4) * 60, z = o.z + (Math.random() - 0.5) * 110;
            flakAt(x, y, z, eye, 0.6);
          }
        }
      }
      // the stick
      const yaw = R.dir > 0 ? -Math.PI / 2 : Math.PI / 2;
      for (let k = 0; k < P.n; k++) {
        const j = jumperAt(F, R, k, s, drop.j);
        if (!j) continue;
        const d = Math.hypot(j.x - eye[0], j.y - eye[1], j.z - eye[2]);
        if (d > 2400) continue;
        const body = PARA_BODY[team];
        if (j.down >= 0) {   // down: the canopy collapsed on the ground beside him as he gathers it in
          if (j.down < CANOPY_DOWN) drawCanopy(j.x, j.y, j.z, yaw, 99, team, CH_NONE, j.down);
          if (j.down < P.stay - 6) { mat4.compose(chM, j.x, j.y + 0.9, j.z, yaw, Math.PI / 2, 0, 1, 1, 1); dyn.box(chM, 0, 0, 0, 0.5, 0.45, 1.75, body, MAT.CLOTH, SHAPE.CAP); }
          continue;
        }
        if (j.open < 0) {   // falling free, spread out belly down
          mat4.compose(chM, j.x, j.y, j.z, yaw, 0, 0, 1, 1, 1);
          dyn.box(chM, 0, 0, 0, 0.5, 0.4, 1.75, body, MAT.CLOTH, SHAPE.CAP);
          dyn.box(chM, 0, 0, -0.2, 1.5, 0.15, 0.2, body, MAT.CLOTH);
          continue;
        }
        mat4.compose(chM, j.x, j.y + 0.9, j.z, yaw, Math.PI / 2, 0, 1, 1, 1);
        dyn.box(chM, 0, 0, 0, 0.5, 0.45, 1.75, body, MAT.CLOTH, SHAPE.CAP);
        drawCanopy(j.x, j.y, j.z, yaw + Math.sin(s * 0.3 + k) * 0.4, j.open, team);
      }
    }
  }
}
// The bomber raids (shared/bombers.js): a side's heavy bombers in two vics high over the battlefield, the enemy's flak
// bursting round them as they come over, their bombs falling away from the bays and arcing down ahead of them onto the
// enemy's rear past the edge, a carpet of bursts walking across the ground (or columns of water at sea) - from the
// server's clock, so every client sees the same raid; whether a raid goes follows the score (goesOn, kind 10)
const bmb = { F: null, o: {}, b: {}, prev: null, flak: 0 };
const BOMB_COL = [0.16, 0.17, 0.14];
function drawBombers(eye, dt) {
  const F = bmb.F;
  if (!F || showOff('bombers')) return;
  const t = window.BF?.bombersT ?? (G.renderTick ?? net.serverTick?.() ?? 0) / TICK_RATE, B = BOMBERS, prev = bmb.prev;
  bmb.prev = t;
  const jump = prev === null || t < prev || t - prev > 2, night = renderer.E.night > 0.5;   // (a jump of the clock plays no bursts)
  for (let team = 0; team < 2; team++) {
    const n = Math.floor((t - team * B.every / 2) / B.every);
    for (const m of [n - 1, n]) {
      const R = bomberRaid(F, team, m);
      if (!R) continue;
      const s = t - R.t0;
      if (s < 0 || s > R.end + 15 || (!window.BF?.bombersGo && !goesOn(10, team, m))) continue;
      // the formation
      let cx = 0, cy = 0, cz = 0, cn = 0;
      for (let k = 0; k < B.vic.length; k++) {
        const o = bomberAt(R, k, s, bmb.o);
        if (o.gone) continue;
        cx += o.x; cy += o.y; cz += o.z; cn++;
        const d = Math.hypot(o.x - eye[0], o.y - eye[1], o.z - eye[2]);
        if (d > 3000) continue;
        o.pitch = 0; o.roll = Math.sin(s * 0.3 + k * 2.1) * 0.03;
        const w = writerFor(o.x, o.y, o.z, 18);
        if (w) writeBomber(w, o, team, d < 150 ? 0 : d < 600 ? 1 : 2, AIRWAR.colors[team], s * 26 + k, night);
      }
      if (cn) {
        cx /= cn; cy /= cn; cz /= cn;
        const d = Math.hypot(cx - eye[0], cy - eye[1], cz - eye[2]), vx = R.dir * B.speed;
        if (d < 3200) { const toward = d > 1 ? -((cx - eye[0]) * vx) / d : 0; audio.plane?.('bombers' + team, [cx, cy, cz], 343 / (343 - clamp(toward, -200, 200)), d, G.frame, 1.6); }
        // the enemy's flak while they're over the enemy's half, out past their bombs' last
        if (cx * R.dir > -60 && Math.abs(cx) < F.hb + 320 && !G.benchFreeze) {
          bmb.flak += dt * 6;
          for (; bmb.flak >= 1; bmb.flak--) {
            const ahead = Math.random() * 2.5, x = cx + vx * ahead + (Math.random() - 0.5) * 150, y = cy + (Math.random() - 0.4) * 70, z = cz + (Math.random() - 0.5) * 130;
            flakAt(x, y, z, eye, 0.5);
          }
        }
      }
      // the bombs falling, each along its way
      const yaw = R.dir > 0 ? -Math.PI / 2 : Math.PI / 2;
      for (let k = 0; k < B.vic.length; k++) for (let j = 0; j < B.bombs; j++) {
        const b = bombAt(R, k, j, s, bmb.b);
        if (!b || Math.hypot(b.x - eye[0], b.y - eye[1], b.z - eye[2]) > 1800) continue;
        mat4.compose(chM, b.x, b.y, b.z, yaw, Math.atan2(b.vy, B.speed), 0, 1, 1, 1);
        dyn.box(chM, 0, 0, 0, 0.38, 0.38, 1.8, BOMB_COL, MAT.METAL, SHAPE.CAP);
      }
      // where they land as the clock passes them: a burst (at sea a column of water), its boom as late as sound takes
      if (!jump && !G.benchFreeze) for (const h of R.hits) {
        const at = R.t0 + h[3];
        if (at <= prev || at > t) continue;
        const [x, y, z, , sea, , j] = h, d = Math.hypot(x - eye[0], y - eye[1], z - eye[2]);
        if (d < 3000) { if (sea) fx.shellSplash(x, 0, z); else fx.shellBurst(x, y, z); }
        if (d < 2600 && j % 2 === 0) boomLater(x, y, z, d, 'burst');
      }
    }
  }
}
// The observation balloons (shared/kiteballoon.js): each side's kite balloon on its cable over its rear, the winch lorry
// under it; now and then an enemy fighter's run on it - tracer hammering into it, the envelope bursting into flame,
// coming down burning with its observers jumping and drifting down under their canopies - and a new one winched up
// later. From the server's clock, so every client sees the same; whether the enemy strikes follows the score (goesOn,
// kind 11: the side ahead strikes more)
const kite = { S: [null, null], o: {}, f: {}, j: {}, prev: null, lorry: [null, null], fire: [0, 0], shot: [0, 0], aim: [0, 0, 0] };
const KITE_TRACER = [[12, 5, 1.4], [3, 11, 3.5]];
function drawKites(eye, dt) {
  if ((!kite.S[0] && !kite.S[1]) || showOff('kites')) return;
  const t = window.BF?.kitesT ?? (G.renderTick ?? net.serverTick?.() ?? 0) / TICK_RATE, K = KITE, prev = kite.prev;
  kite.prev = t;
  const jump = prev === null || t < prev || t - prev > 2, night = renderer.E.night > 0.5;
  for (const S of kite.S) {
    if (!S) continue;
    const team = S.team, n = Math.floor((t - team * K.every / 2) / K.every), tau = t - kiteStart(team, n), W = S.winch;
    const attacked = !G.benchFreeze && (window.BF?.kitesGo || goesOn(11, 1 - team, n));
    const o = kiteAt(S, tau, attacked, kite.o);
    // the winch lorry under it, its drum; the cable up to the balloon's bridle
    const dl = Math.hypot(W.x - eye[0], W.z - eye[2]);
    if (dl < 1500) {
      const a = kite.lorry[team] ||= { x: W.x - S.wx * 4, y: W.y, z: W.z - S.wz * 4, yaw: S.yaw };
      const w = writerFor(a.x, a.y + 1.5, a.z, 6);
      if (w) {
        writeTruck(w, a, team, dl < 120 ? 0 : dl < 400 ? 1 : 2, night);
        mat4.compose(chM, W.x, W.y, W.z, S.yaw, 0, 0, 1, 1, 1);
        w.box(chM, 0, 2.2, 0, 1.6, 1.3, 1.3, [0.12, 0.12, 0.11], MAT.METAL, SHAPE.CYL);
      }
    }
    if (o.cable && !o.gone) {
      mat4.compose(chM, o.x, o.y, o.z, o.yaw, o.pitch, 0, 1, 1, 1);
      mat4.transformPoint(chM, KB_CABLE[0], KB_CABLE[1], KB_CABLE[2], kite.aim);
      const x0 = W.x, y0 = W.y + 2.6, z0 = W.z, x1 = kite.aim[0], y1 = kite.aim[1], z1 = kite.aim[2], L = Math.hypot(x1 - x0, y1 - y0, z1 - z0);
      const w = writerFor((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, L / 2 + 2);
      if (w && Math.hypot((x0 + x1) / 2 - eye[0], (z0 + z1) / 2 - eye[2]) < 1600) {
        mat4.compose(chM, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, Math.atan2(-(x1 - x0), -(z1 - z0)), Math.asin((y1 - y0) / L), 0, 1, 1, 1);
        w.box(chM, 0, 0, 0, 0.06, 0.06, L, [0.08, 0.08, 0.08], MAT.METAL);
      }
    }
    // the balloon, burning as it comes down; its wreck smoking on the ground
    const d = Math.hypot(o.x - eye[0], o.y - eye[1], o.z - eye[2]);
    if (!o.gone && d < 2600) {
      const w = writerFor(o.x, o.y, o.z, 18);
      if (w) writeKiteBalloon(w, o, team, d < 200 ? 0 : d < 700 ? 1 : 2, o.burn >= 0 ? o.burn / 3.5 : 0);
    }
    if (o.burn >= 0 && !jump && !G.benchFreeze && d < 2600) {
      const big = o.down < 0 ? Math.max(0.35, 1 - o.burn / 6) : 0, flames = o.down < 0 ? 18 + 60 * big : Math.max(0, 6 * (1 - o.down / K.burn)), smoke = o.down < 0 ? 8 + 10 * big : 2.5 * (1 - o.down / K.burn);   // (the hydrogen going up in the first seconds)
      kite.fire[team] += dt * flames;
      for (; kite.fire[team] >= 1; kite.fire[team]--) { const u = (Math.random() - 0.5) * (o.down < 0 ? 8 + 18 * big : 10); fx.flare(o.x - Math.sin(o.yaw) * u, o.y + (o.down < 0 ? 2 : 0), o.z - Math.cos(o.yaw) * u, 0, 0, 1); }
      kite.shot[team] += dt * smoke;
      for (; kite.shot[team] >= 1; kite.shot[team]--) fx.jetTrail(o.x + (Math.random() - 0.5) * 8, o.y + 2, o.z + (Math.random() - 0.5) * 8);
    }
    if (!attacked) continue;
    // the moment it's hit: the hydrogen going up, heard as late as sound takes
    const hit = kiteStart(team, n) + K.at;
    if (!jump && prev < hit && t >= hit && d < 2600) {
      mat4.compose(chM, o.x, o.y, o.z, o.yaw, o.pitch, 0, 1, 1, 1);
      fx.cookOff(o.x, o.y - 2, o.z); fx.shellBurst(o.x, o.y, o.z);
      boomLater(o.x, o.y, o.z, d, 'burst');
    }
    // the fighter's run, its guns
    const f = kiteFighterAt(S, tau, kite.f);
    if (f) {
      const df = Math.hypot(f.x - eye[0], f.y - eye[1], f.z - eye[2]);
      if (df < 3000) {
        const w = writerFor(f.x, f.y, f.z, 10);
        if (w) writeFighter(w, f, df < 200 ? 0 : df < 700 ? 1 : 2, AIRWAR.colors[1 - team]);
        const toward = df > 1 ? -((f.x - eye[0]) * f.vx + (f.y - eye[1]) * f.vy) / df : 0;
        audio.jetRoar?.('kite' + team, [f.x, f.y, f.z], 343 / (343 - clamp(toward, -250, 250)), df, G.frame);
      }
      if (f.firing && !jump && !G.benchFreeze && df < 2600) {
        const bx = W.x + S.wx * K.lean, by = W.y + K.alt, bz = W.z + S.wz * K.lean;
        const ax = bx - f.x, ay = by - f.y, az = bz - f.z, al = Math.hypot(ax, ay, az) || 1;
        for (let i = 0; i < 2; i++) if (Math.random() < dt * 14) fx.tracerRound(f.x, f.y - 0.5, f.z, ax / al * 700 + f.vx * 0.2 + (Math.random() - 0.5) * 12, ay / al * 700 + (Math.random() - 0.5) * 12, az / al * 700 + (Math.random() - 0.5) * 12, KITE_TRACER[1 - team]);
        const start = kiteStart(team, n) + K.at - K.fire;
        if (prev < start && t >= start) { const pos = [f.x, f.y, f.z]; setTimeout(() => audio.chatter?.(pos, df, 24, 0.07), df / 343 * 1000); }
      }
    }
    // the observers bailing out
    const yaw = S.yaw;
    for (let j = 0; j < 2; j++) {
      const q = observerAt(S, j, tau, kite.j);
      if (!q || Math.hypot(q.x - eye[0], q.y - eye[1], q.z - eye[2]) > 2000) continue;
      const body = PARA_BODY[team];
      if (q.down >= 0) {
        if (q.down < CANOPY_DOWN) drawCanopy(q.x, q.y, q.z, yaw, 99, team, CH_NONE, q.down);
        mat4.compose(chM, q.x, q.y + 0.9, q.z, yaw, Math.PI / 2, 0, 1, 1, 1); dyn.box(chM, 0, 0, 0, 0.5, 0.45, 1.75, body, MAT.CLOTH, SHAPE.CAP);
        continue;
      }
      mat4.compose(chM, q.x, q.y + 0.9, q.z, yaw, q.open < 0 ? 0 : Math.PI / 2, 0, 1, 1, 1);
      dyn.box(chM, 0, 0, 0, 0.5, 0.45, 1.75, body, MAT.CLOTH, SHAPE.CAP);
      if (q.open >= 0) drawCanopy(q.x, q.y, q.z, yaw + Math.sin(tau * 0.3 + j) * 0.4, q.open, team);
    }
  }
}
// The alpine winter maps' avalanches (shared/avalanche.js): shells bursting high on a snow slope past the skirt, then the
// powder avalanche racing down its fall line - a boiling white cloud off its front, snow dust settling along its track,
// the rumble rolling across the valley - from the server's clock, so every client sees the same
const aval = { S: [], prev: null, n: -1, ls: 0, dust: 0, o: {}, at: [0, 0, 0, 0, 0], q: [0, 0, 0, 0, 0], sh: [0, 0, 0] };
function drawAvalanche(eye, dt) {
  if (!aval.S.length || showOff('avalanche')) return;
  const t = window.BF?.avalancheT ?? (G.renderTick ?? net.serverTick?.() ?? 0) / TICK_RATE, A = AVALANCHE, prev = aval.prev;
  aval.prev = t;
  const jump = prev === null || t < prev || t - prev > 2, n = Math.floor(t / A.every), t0 = avalancheStart(n), S = siteOf(aval.S, n, map.seed ?? 0);
  if (!S || G.benchFreeze) return;
  if (!jump) for (let k = 0; k < A.shells.length; k++) {   // the shells that bring it down, each boom as late as sound takes
    const at = t0 + A.shells[k];
    if (prev >= at || t < at) continue;
    const p = avalancheShell(map, S, n, k, aval.sh), d = Math.hypot(p[0] - eye[0], p[1] - eye[1], p[2] - eye[2]);
    if (d < 3500) fx.shellBurst(p[0], p[1], p[2]);
    if (d < 3000) boomLater(p[0], p[1], p[2], d, 'burst');
  }
  const o = avalancheAt(S, t - t0, aval.o);
  if (o.stage === 'flow') {
    const p = avalancheAlong(S, o.s, aval.at), k = o.v / A.vmax, d = Math.hypot(p[0] - eye[0], p[1] - eye[1], p[2] - eye[2]);
    if (aval.n !== n || t < prev) { aval.n = n; aval.ls = 0; }   // (a new run, or the clock set back)
    if (d < 3500 && !jump) {
      // the powder off its front: laid along the way it went since the last frame, a pair every `step` m, so a slow
      // frame lays the same cloud (spawned only where the front was each frame, it had thinned to nothing at a low rate)
      for (let i = 0; aval.ls + 1.6 <= o.s && i < 40; i++) {
        aval.ls += 1.6;
        const q = avalancheAlong(S, aval.ls, aval.q);
        fx.powder(q[0], q[1], q[2], q[3] * o.v, q[4] * o.v, k);
        if ((Math.round(aval.ls / 1.6) & 1) && k > 0.3) fx.powder(q[0], q[1], q[2], q[3] * o.v, q[4] * o.v, k, true);   // (every other step a billow that towers over the ridges)
      }
      aval.dust += dt * 5;
      for (; aval.dust >= 1; aval.dust--) { const q = avalancheAlong(S, Math.random() * o.s, aval.q); fx.snowDust(q[0], q[1], q[2]); }
    }
    audio.avalanche?.([p[0], p[1], p[2]], d, G.frame, 0.45 + 0.55 * k);
  } else if (o.stage === 'settle') {
    const p = avalancheAlong(S, S.L, aval.at), d = Math.hypot(p[0] - eye[0], p[1] - eye[1], p[2] - eye[2]);
    const fade = 1 - (t - t0 - A.release - o.T) / 6;
    if (fade > 0) audio.avalanche?.([p[0], p[1], p[2]], d, G.frame, 0.45 * fade);
  }
}
// The archipelago's amphibious landings (shared/landing.js): each side's landing craft running in abreast to the
// outlying island's beach, grounding, their ramps down and the troops ashore, backing off and heading out again; the
// enemy's shells throwing up columns of water round them on the way in (on the beach, bursts in the sand) - the
// craft and the troops from the server's clock (every client sees the same), the shellfire the client's own; whether
// a wave goes follows the score (goesOn, kind 7: the side ahead lands more)
const surf = { S: [null, null], c: {}, tr: {}, fire: 0, wake: [0, 0, 0, 0, 0, 0], args: {} };
function drawLanding(eye, dt) {
  if ((!surf.S[0] && !surf.S[1]) || showOff('landing')) return;
  const t = window.BF?.landingT ?? (G.renderTick ?? net.serverTick?.() ?? 0) / TICK_RATE, L = LANDING;
  for (const S of surf.S) {
    if (!S) continue;
    const team = S.team, n = Math.floor((t - team * L.every / 2) / L.every);
    for (const m of [n - 1, n]) {
      const tau = t - waveStart(team, m);
      if (tau < 0 || tau > waveTime(S) || (!window.BF?.landingGo && !goesOn(7, team, m))) continue;
      let under = null;   // (a craft coming in under the enemy's guns, for the shellfire)
      for (let k = 0; k < S.boats.length; k++) {
        const o = craftAt(S, k, tau, surf.c);
        if (!o) continue;
        const d = Math.hypot(o.x - eye[0], o.z - eye[2]);
        if (o.stage === 'in' && o.out < 450 || o.stage === 'beach') under = under || { x: o.x, z: o.z, beach: o.stage === 'beach' };
        if (d > 2400) continue;
        const a = surf.args, sp = Math.abs(o.v);
        a.x = o.x; a.z = o.z; a.yaw = o.yaw; a.ramp = o.ramp;
        a.y = o.stage === 'beach' ? 0.1 : Math.sin(t * 1.3 + k * 2 + team) * 0.12 - 0.05;
        a.pitch = o.stage === 'beach' ? 0.05 : Math.min(0.09, sp / L.vFar * 0.09) + Math.sin(t * 0.9 + k) * 0.015;
        a.roll = o.stage === 'beach' ? 0 : Math.sin(t * 1.1 + k * 3) * 0.03;
        const w = writerFor(o.x, 1, o.z, 7);
        if (w) writeLandingCraft(w, a, team, d < 300 ? 0 : d < 900 ? 1 : 2);
        if (sp > 1.5 && d < 900 && !G.benchFreeze) {   // its wake: spray off the bow, churn astern
          const fx2 = -Math.sin(o.yaw), fz2 = -Math.cos(o.yaw), rx = Math.cos(o.yaw), rz = -Math.sin(o.yaw), kk = clamp(sp / 18, 0, 1), vx = fx2 * o.v, vz = fz2 * o.v;
          const i = team * 3 + k;
          surf.wake[i] += dt * (6 + 22 * kk);
          for (; surf.wake[i] >= 1; surf.wake[i]--) fx.boatWake(o.x + fx2 * 5, o.z + fz2 * 5, o.x - fx2 * 5.5, o.z - fz2 * 5.5, rx * 1.6, rz * 1.6, vx, vz, kk);
        }
        if (k === 1 && d < 320 && sceneEngine('landing' + team)) audio.engine('landing' + team, VT.BOAT, [o.x, 1, o.z], o.stage === 'beach' ? 0.15 : 0.4 + sp / L.vFar * 0.6, sp, G.frame);
        // its section ashore
        for (let j = 0; j < L.troops; j++) {
          const q = troopAt(S, k, j, tau, surf.tr);
          if (!q || Math.hypot(q.x - eye[0], q.z - eye[2]) > 1500) continue;
          if (q.prone) { mat4.compose(chM, q.x, q.y + 0.25, q.z, q.yaw, 0, 0, 1, 1, 1); dyn.box(chM, 0, 0, 0, 0.5, 0.4, 1.75, PARA_BODY[team], MAT.CLOTH, SHAPE.CAP); }
          else { mat4.compose(chM, q.x, q.y + 0.9, q.z, q.yaw, Math.PI / 2 - 0.25, 0, 1, 1, 1); dyn.box(chM, 0, 0, 0, 0.5, 0.45, 1.75, PARA_BODY[team], MAT.CLOTH, SHAPE.CAP); }
        }
      }
      // the enemy's shellfire on them: columns of water round the craft coming in, bursts in the sand round the beach
      if (under && !G.benchFreeze) {
        surf.fire += dt * 0.6;
        for (; surf.fire >= 1; surf.fire--) {
          const a = Math.random() * Math.PI * 2, r = 14 + Math.random() * 40, x = under.x + Math.cos(a) * r, z = under.z + Math.sin(a) * r * 1.6;
          const y = drawnGround(map, x, z, S.mean), fd = Math.hypot(x - eye[0], z - eye[2]);
          if (fd > 2400) continue;
          if (y > 0.2) fx.shellBurst(x, y, z); else fx.shellSplash(x, 0, z);
          if (fd < 2000) boomLater(x, Math.max(0, y), z, fd, 'burst');
        }
      }
    }
  }
}
// Rocket artillery (shared/mlrs.js): each side's two launchers behind its HQ ripple-firing salvos into the enemy's
// rear - each rocket's flash and backblast off its pod as the clock passes its launch, its motor glowing and its smoke
// trail laid along its arc high over the battlefield, a burst where it comes down; every sound as late as sound takes.
// From the server's clock and the seed, so every client sees the same salvos; whether a salvo goes follows the score
// (goesOn, kind 8: the side ahead fires more). A jump of over 2 s (a hidden tab back) plays no flashes or bursts
const rkt = { S: [null, null], prev: null, sv: { at: [], unit: [], to: [] }, o: {}, q: {}, acc: new Map(), mz: [0, 0, 0] };
function mlrsMuzzle(S, unit, k, out) {   // (where rocket k leaves unit's pod: its face, a tube's mouth by k)
  const e = MLRS.elev, c = Math.cos(S.yaw), sn = Math.sin(S.yaw), u = S.units[unit];
  const lx = ((k >> 1) % 3 - 1) * 0.6, ly = 1.75 + Math.sin(e) * 4.25 + Math.cos(e) * (0.6 + ((k >> 1) % 2 - 0.5) * 0.4), lz = 3.2 - Math.cos(e) * 4.25 + Math.sin(e) * 0.6;
  out[0] = u.x + lx * c + lz * sn; out[1] = u.y + ly; out[2] = u.z - lx * sn + lz * c;
  return out;
}
function drawMlrs(eye, dt) {
  if ((!rkt.S[0] && !rkt.S[1]) || showOff('mlrs')) return;
  const t = window.BF?.mlrsT ?? (G.renderTick ?? net.serverTick?.() ?? 0) / TICK_RATE, prev = rkt.prev, M = MLRS, seed = map.seed ?? 0;
  rkt.prev = t;
  const live = prev !== null && t > prev && t - prev < 2 && !G.benchFreeze;
  for (const S of rkt.S) {
    if (!S) continue;
    const E = rkt.S[1 - S.team] || { x: -S.x, z: S.z }, n = Math.floor((t - S.team * M.every / 2) / M.every);
    for (const m of [n - 1, n]) {
      if (!window.BF?.mlrsGo && !goesOn(8, S.team, m)) continue;
      const V = mlrsSalvo(S, E, m, seed, rkt.sv);
      for (let k = 0; k < V.at.length; k++) {
        const s = t - V.at[k];
        if (s < -0.1 || s > 30) continue;
        const mz = mlrsMuzzle(S, V.unit[k], k, rkt.mz), [lx, lz] = V.to[k], ly = Math.max(0, drawnGround(map, lx, lz, S.mean));
        const o = rocketAt(mz[0], mz[1], mz[2], lx, ly, lz, s, rkt.o);
        if (live && prev < V.at[k] && V.at[k] <= t) {   // it leaves the pod
          const d = Math.hypot(mz[0] - eye[0], mz[2] - eye[2]);
          if (d < 2400) { const c = Math.cos(S.yaw), sn = Math.sin(S.yaw); fx.gunFlash(mz[0], mz[1], mz[2], -sn * 0.6, 0.8, -c * 0.6); }
          const pos = [mz[0], mz[1], mz[2]];
          if (d < 3000) setTimeout(() => audio.rocketRipple?.(pos, d), d / 343 * 1000);
        }
        if (o) {   // in the air: its motor and its trail
          const d = Math.hypot(o.x - eye[0], o.y - eye[1], o.z - eye[2]);
          if (d < 3000 && !G.benchFreeze) {
            fx.mlrsHead(o.x, o.y, o.z, dt * 1.2, Math.min(2.5, 1 + d / 900));
            // its trail: a puff every 6 m of its way (further apart and longer far off or at a lower effect level),
            // laid along its own path from the last one - whatever the frame rate, never in dashes
            const key = S.team * 1e5 + m * 16 + k, sk = (d < 1500 ? 1 : 2) / Math.max(0.35, fx.density ?? 1), step = 6 * sk / Math.hypot(o.vx, o.vy, o.vz);
            let last = rkt.acc.get(key) ?? Math.max(0, s - 0.5);
            if (s - last > 2) last = s - 2;
            const q = rkt.q;
            for (; last + step <= s; last += step) if (rocketAt(mz[0], mz[1], mz[2], lx, ly, lz, last + step, q)) fx.mlrsTrail(q.x, q.y, q.z, q.vx, q.vy, q.vz, sk);
            rkt.acc.set(key, last);
          }
        } else if (rkt.o.landed && live && prev < V.at[k] + rkt.o.T && V.at[k] + rkt.o.T <= t) {   // it comes down
          shellLands(lx, ly, lz, eye);
        }
      }
    }
    if (rkt.acc.size > 120) for (const key of [...rkt.acc.keys()].slice(0, 60)) rkt.acc.delete(key);
    for (const u of S.units) {
      const d = Math.hypot(u.x - eye[0], u.z - eye[2]);
      if (d > 1800) continue;
      const w = writerFor(u.x, u.y + 2, u.z, 6);
      if (w) writeMlrs(w, u, S.yaw, S.team, M.elev, d < 500 ? 0 : 2);
    }
  }
}
// The supply columns (shared/supply.js): each side's trucks coming in across country from far behind its HQ to the
// dump just past the combat area, stopping to unload, swinging round and heading back out - their dust, headlamps at
// night and engines; the dump (crates, fuel drums, a camouflage net: cached, still). Where each truck is from the
// server's clock, so every client sees the same column; whether a column comes up is a draw from the seed (goesOn,
// kind 9, at SUPPLY.go); the enemy's shells that fall round it now and then are the client's own, more of them the
// further ahead the enemy is (pressRate)
const sup = { S: [null, null], o: {}, args: {}, fire: 0, dust: new Float32Array(16) }, IDM = mat4.create();
const SUP_CRATE = [0.36, 0.31, 0.2], SUP_DRUM = [[0.2, 0.26, 0.17], [0.42, 0.3, 0.14]], SUP_NET = [[0.24, 0.27, 0.17], [0.45, 0.39, 0.27]];
function writeDump(w, S) {
  const g = (x, z) => drawnGround(map, x, z, S.mean), side = S.side, x0 = S.dump.x, z0 = S.dump.z, dz = 9;
  // stacks of crates and drums beside the way, a little out from the loop, under a camouflage net on poles
  for (let i = 0; i < 6; i++) {
    const x = x0 + side * (6 + i * 3.2), z = z0 - dz - (i % 2) * 2.4, y = g(x, z), h = 1 + (i % 3);
    for (let j = 0; j < h; j++) w.box(IDM, x, y + 0.45 + j * 0.9, z, 2.2, 0.9, 1.6, SUP_CRATE, MAT.WOOD);
  }
  for (let i = 0; i < 8; i++) {
    const x = x0 + side * (8 + (i % 4) * 1.0), z = z0 - dz - 6 - Math.floor(i / 4) * 1.0, y = g(x, z);
    mat4.compose(chM, x, y + 0.45, z, 0, Math.PI / 2, 0, 1, 1, 1);
    w.box(chM, 0, 0, 0, 0.6, 0.6, 0.9, SUP_DRUM[S.team] || SUP_DRUM[0], MAT.PAINT, SHAPE.CYL, 0, 0, 0.6);
  }
  const nx = x0 + side * 13, nz = z0 - dz - 2, ny = g(nx, nz);
  w.box(IDM, nx, ny + 3.0, nz, 18, 0.06, 12, SUP_NET[S.team] || SUP_NET[0], MAT.CLOTH);   // the net
  for (const a of [-1, 1]) for (const b of [-1, 1]) w.box(IDM, nx + a * 8.5, ny + 1.5, nz + b * 5.5, 0.12, 3, 0.12, [0.25, 0.2, 0.14], MAT.WOOD);
}
function drawSupply(eye, dt) {
  if ((!sup.S[0] && !sup.S[1]) || showOff('supply')) return;
  const t = window.BF?.supplyT ?? (G.renderTick ?? net.serverTick?.() ?? 0) / TICK_RATE, U = SUPPLY, night = renderer.E.night > 0.5;
  const dusty = map.biome !== 'alpineWinter' && (G.env.wet ?? 0) < 0.4;
  for (const S of sup.S) {
    if (!S) continue;
    const dd = Math.hypot(S.dump.x - eye[0], S.dump.z - eye[2]);
    if (dd < 1600) { const w = writerFor(S.dump.x, S.dump.y + 2, S.dump.z, 30); if (w === dyn) cachedDraw('dump' + S.team, map.hash || 'dump', dyn, (ww) => writeDump(ww, S), true); }
    const team = S.team, n = Math.floor((t - team * U.every / 2) / U.every), tau = t - columnStart(team, n);
    if (tau < 0 || tau > columnTime(S) || (!window.BF?.supplyGo && !goesOn(9, team, n, U.go))) continue;
    let near = null, nearD = Infinity, under = 0;
    for (let k = 0; k < U.trucks; k++) {
      const o = truckAt(S, k, tau, sup.o);
      if (!o) continue;
      const d = Math.hypot(o.x - eye[0], o.z - eye[2]);
      if (Math.abs(o.s - S.S1) < 400) under++;
      if (d > 2200) continue;
      // on the ground as drawn, tilted to it
      const fx2 = -Math.sin(o.yaw), fz2 = -Math.cos(o.yaw), rx = Math.cos(o.yaw), rz = -Math.sin(o.yaw), g = (x, z) => drawnGround(map, x, z, S.mean);
      const hf = g(o.x + fx2 * 3, o.z + fz2 * 3), hb = g(o.x - fx2 * 3, o.z - fz2 * 3), hr = g(o.x + rx * 1.2, o.z + rz * 1.2), hl = g(o.x - rx * 1.2, o.z - rz * 1.2);
      const a = sup.args;
      a.x = o.x; a.z = o.z; a.y = (hf + hb + hr + hl) / 4; a.yaw = o.yaw; a.pitch = Math.atan2(hf - hb, 6); a.roll = Math.atan2(hr - hl, 2.4);
      if (o.v > 0.5) a.y += Math.sin(t * 9 + k * 2) * 0.03;
      const w = writerFor(o.x, a.y + 1.5, o.z, 5);
      if (w) writeTruck(w, a, team, d < 400 ? 0 : 2, night);
      // its dust, thrown up behind it while it moves (none on snow or wet ground)
      if (dusty && o.v > 1.5 && d < 1200 && !G.benchFreeze) {
        const i = team * 8 + k;
        sup.dust[i] += dt * (4 + o.v * 0.5);
        for (; sup.dust[i] >= 1; sup.dust[i]--) fx.skidDust(o.x - fx2 * 3.6, a.y, o.z - fz2 * 3.6, fx2 * o.v, fz2 * o.v, Math.min(1.5, 0.5 + o.v / 10));
      }
      if (d < nearD) { nearD = d; near = { x: o.x, y: a.y, z: o.z, v: o.v }; }
    }
    if (near && nearD < 260 && sceneEngine('supply' + team)) audio.engine('supply' + team, VT.JEEP, [near.x, near.y + 1.5, near.z], near.v > 0.5 ? 0.6 : 0.1, near.v, G.frame);
    // the enemy's shells now and then round the column near the dump: more of them the further ahead the enemy is
    if (under && !G.benchFreeze) {
      sup.fire += dt * 0.12 * pressRate(sideLead(1 - team));
      for (; sup.fire >= 1; sup.fire--) {
        const o = truckAt(S, Math.floor(Math.random() * U.trucks), tau, {});
        if (!o) continue;
        const a = Math.random() * Math.PI * 2, r = 18 + Math.random() * 45, x = o.x + Math.cos(a) * r, z = o.z + Math.sin(a) * r;
        if (Math.max(Math.abs(x), Math.abs(z)) < map.half + 60) continue;   // (never near where anyone can go: nothing there may look like a hit in play)
        shellLands(x, Math.max(0, drawnGround(map, x, z, S.mean)), z, eye);
      }
    }
  }
}
const night = { P: null, next: null, aim: [0, 0, 0], jet: {}, jet2: {}, col: [0, 0, 0] };
// Illumination flares at night (shared/flares.js): going up all round out past the combat area, hanging burning under
// their parachutes and drifting down, the same for every client; each laid again every frame (a frame's life: the
// particles update after this), its smoke left hanging over it
const flare = { F: null, list: [], acc: new Map() };
function drawFlares(eye, dt) {
  const F = flare.F, kN = Math.max(0, Math.min(1, (renderer.E.night - 0.45) / 0.3));
  if (!F || kN <= 0 || showOff('flares') || G.benchFreeze) return;
  const t = window.BF?.flaresT ?? (G.renderTick ?? net.serverTick?.() ?? 0) / TICK_RATE;
  for (const f of flaresAt(F, t, flare.list)) {
    const d = Math.hypot(f.x - eye[0], f.y - eye[1], f.z - eye[2]);
    if (d > 2400) continue;
    if (f.rising) fx.flareGlow(f.x, f.y, f.z, 0.12 * kN, dt * 1.2);   // (the streak climbing: a spark)
    else if (f.light > 0) fx.flareGlow(f.x, f.y, f.z, f.light * kN * (0.85 + 0.15 * Math.sin(t * 23 + f.k * 3.1) * Math.sin(t * 7.3 + f.k)), dt * 1.2);
    const a = (flare.acc.get(f.k) || 0) + dt * (f.rising ? 14 : 2.5);   // (its smoke: a streak below it climbing, a hanging trail above it burning)
    let n = Math.floor(a);
    flare.acc.set(f.k, a - n);
    for (; n > 0; n--) fx.flareSmoke(f.x, f.y + (f.rising ? 0 : 1.5), f.z, f.rising);
  }
  if (flare.acc.size > 40) flare.acc.delete(flare.acc.keys().next().value);
}
// The islands' lighthouses at night (shared/lighthouse.js): the lantern lit and its two beams turning, brighter as one
// swings past the eye
const LH = { map: null, L: [], d: [0, 0, 0] };
function drawLighthouses(eye, dt) {
  if (LH.map !== map) { LH.map = map; LH.L = lighthouses(map); }
  const k = LH.L.length ? smoothstep(0.35, 0.65, renderer.E.night) : 0;
  if (k <= 0 || window.BF?.lighthouse === false || G.benchFreeze) return;
  const t = window.BF?.lighthouseT ?? (G.renderTick ?? net.serverTick?.() ?? 0) / TICK_RATE, life = dt * 1.2, Q = LIGHTHOUSE;
  for (const L of LH.L) {
    const ex = eye[0] - L.x, ey = eye[1] - L.y, ez = eye[2] - L.z, dist = Math.hypot(ex, ey, ez);
    if (dist > Q.far) continue;
    const thin = k * (1 - smoothstep(Q.far * 0.7, Q.far, dist));
    let glint = 0;
    for (let i = 0; i < 2; i++) {
      const d = beamOf(L, i, t, LH.d);
      fx.beam(L.x + d[0] * 1.2, L.y, L.z + d[2] * 1.2, d[0], d[1], d[2], Q.len, life, Q.k * thin);
      glint = Math.max(glint, smoothstep(0.985, 1, (d[0] * ex + d[2] * ez) / Math.max(1, Math.hypot(ex, ez))));
    }
    const out = 1.4 / Math.max(1.4, dist);   // (before the lantern's glass, which is solid)
    fx.lantern(L.x + ex * out, L.y + ey * out, L.z + ez * out, thin, glint, 1 + dist * 0.004, life);
  }
}
// The night war behind the lines (shared/searchlights.js): at night each side's searchlights sweep the sky on the
// server's clock (every client sees the same sweeps) - onto the enemy's fighters while they're over its half - and its
// guns send up bursts of tracer, at the enemy's jets when they're over, else into the dark; each burst's chatter heard
// as late as sound takes. Nothing in daylight (it fades in and out with the dusk)
function drawNightWar(eye, dt) {
  const P = night.P, k = Math.max(0, Math.min(1, (renderer.E.night - 0.45) / 0.3));
  if (!P || k <= 0 || showOff('nightwar') || G.benchFreeze) return;
  const t = window.BF?.nightwarT ?? (G.renderTick ?? net.serverTick?.() ?? 0) / TICK_RATE;
  if (!night.next) night.next = P.map((p) => p.guns.map((g, i) => t + 1 + ((p.team * 7 + i * 3) % 5)));
  for (const p of P) {
    // the enemy's fighters, if they're over this side's half now
    // (the first light on the leader, the third on the wingman, each hunting round it in its own way: on the one plane
    // they had moved as one)
    const jet = air.W ? jetAt(air.W, 1 - p.team, 0, t, night.jet) : null, target = jet && jet.over ? jet : null;
    const jet2 = target ? jetAt(air.W, 1 - p.team, 1, t, night.jet2) : null, target2 = jet2 && jet2.over ? jet2 : target;
    for (let i = 0; i < p.lights.length; i++) {
      const L = p.lights[i];
      if (Math.hypot(L.x - eye[0], L.z - eye[2]) > 2200) continue;
      let d = lightAim(p.side, i, t, night.aim);
      if (target && i !== 1) {   // (two of the three swing onto the fighters; one keeps sweeping)
        const T = i === 0 ? target : target2, w = t * (0.9 + i * 0.35) + p.team * 2.3 + i;
        const ex = T.x + Math.sin(w * 1.3) * 22 - L.x, ey = T.y + Math.sin(w * 0.9 + 1) * 14 - L.y, ez = T.z + Math.cos(w * 1.1) * 22 - L.z, el = Math.hypot(ex, ey, ez);
        d = night.aim; d[0] = ex / el; d[1] = ey / el; d[2] = ez / el;
      }
      fx.beam(L.x, L.y + 1.5, L.z, d[0], d[1], d[2], NIGHT.len, dt * 1.2, k);
    }
    for (let i = 0; i < p.guns.length; i++) {
      if (t < night.next[p.team][i]) continue;
      const g = p.guns[i], dist = Math.hypot(g.x - eye[0], g.z - eye[2]);
      night.next[p.team][i] = t + NIGHT.every[0] + Math.random() * (NIGHT.every[1] - NIGHT.every[0]);
      if (dist > 2400) continue;
      // where to: the enemy's jets if they're over (aimed a little ahead), else up into the dark over the enemy's side
      let ax, ay, az;
      if (target) { ax = target.x + target.vx * 1.5 - g.x; ay = target.y - g.y; az = target.z + target.vz * 1.5 - g.z; }
      else { const a = (Math.random() - 0.5) * 1.6, e = 0.6 + Math.random() * 0.6; ax = -p.side * Math.cos(a) * Math.cos(e); ay = Math.sin(e); az = Math.sin(a) * Math.cos(e); }
      const al = Math.hypot(ax, ay, az), col = NIGHT.colors[p.team], S = NIGHT.speed;
      for (let r = 0; r < NIGHT.burst; r++) {
        const delay = r * NIGHT.rate * 1000, sp = (Math.random() - 0.5) * 0.04;
        setTimeout(() => fx.tracerRound(g.x, g.y + 2, g.z, (ax / al + sp) * S, (ay / al) * S, (az / al - sp) * S, col), delay);
      }
      const pos = [g.x, g.y + 2, g.z];
      setTimeout(() => audio.chatter?.(pos, dist, NIGHT.burst, NIGHT.rate), dist / 343 * 1000);
    }
  }
}
// The air war (shared/airwar.js): each side's pair of fighters on its sorties, where the server's clock has them (every
// client sees the same), its roar following it; while a pair is over the enemy's half the enemy's flak bursts round and
// ahead of it (the client's own: where each burst opens isn't shared), each crump heard as late as sound takes
const air = { W: null, flak: 0, o: [{}, {}], v: [0, 0, 0], prev: null, down: new Map(), f: {}, trail: 0 };
// whether team's sortie n loses its wingman to the enemy's flak (more often the further ahead the flak's side is on
// tickets), and if so where and when (shared/airwar.js downing): decided once, kept
function downed(team, n) {
  const key = team + ':' + n;
  if (air.down.has(key)) return air.down.get(key);
  const W = air.W, D = goesOn(4, team, n, downRate(sideLead(1 - team))) ? downing(W, team, n, (x, z) => drawnGround(map, x, z, W.mean)) : null;
  air.down.set(key, D);
  if (air.down.size > 16) air.down.delete(air.down.keys().next().value);
  return D;
}
function drawAirWar(eye, dt) {
  const W = air.W;
  if (!W || showOff('airwar')) return;
  const t = window.BF?.airwarT ?? (G.renderTick ?? net.serverTick?.() ?? 0) / TICK_RATE, prev = air.prev;
  air.prev = t;
  const live = prev !== null && t > prev && t - prev < 2 && !G.benchFreeze;
  for (const team of [0, 1]) {
    const n = Math.floor((t - team * AIRWAR.every / 2) / AIRWAR.every);
    // a wingman shot down: falling burning from where the flak hit it (this sortie's, or the last's still coming down)
    for (const m of [n - 1, n]) {
      if (!goesOn(3, team, m)) continue;
      const D = downed(team, m);
      if (!D || t < D.tHit - 0.5 || t > D.tCrash + 0.5) continue;
      if (live && prev < D.tHit && D.tHit <= t) {   // the hit: a burst on it, a fireball
        const hd = Math.hypot(D.x - eye[0], D.y - eye[1], D.z - eye[2]);
        if (hd < 2600) { fx.flakBurst(D.x + 6, D.y + 3, D.z); fx.cookOff(D.x, D.y - 1, D.z); }
      }
      if (t >= D.tHit && t < D.tCrash) {
        const o = fallAt(D, t, air.f), fd = Math.hypot(o.x - eye[0], o.y - eye[1], o.z - eye[2]);
        if (fd < 2600) {
          const w = writerFor(o.x, o.y, o.z, 10);
          if (w) writeFighter(w, o, fd < 300 ? 0 : fd < 900 ? 1 : 2, AIRWAR.colors[team]);
          if (!G.benchFreeze) { air.trail += dt * 30; for (; air.trail >= 1; air.trail--) { const b = Math.random() * dt; fx.jetTrail(o.x - o.vx * b, o.y - o.vy * b, o.z - o.vz * b); } }
        }
      }
      if (live && prev < D.tCrash && D.tCrash <= t) {   // down: a fireball where it hits, its wreck burning a while on the horizon
        const [cx, cy, cz] = D.crash;
        shellLands(cx, cy, cz, eye);
        horizon.list.push({ x: cx, y: cy, z: cz, k: 0.45, acc: 0, fire: 0, warm: fx.clears || 0, until: G.time + 150, boost: 4, from: G.time });
      }
    }
    const lead = jetAt(W, team, 0, t, air.o[0]);
    if (!lead) continue;
    if (!goesOn(3, team, n)) continue;   // (the side behind on tickets flies fewer sorties)
    const Dn = downed(team, n);
    const d = Math.hypot(lead.x - eye[0], lead.y - eye[1], lead.z - eye[2]);
    for (let k = 0; k < 2; k++) {
      if (k && Dn && t >= Dn.tHit) continue;   // (the wingman's gone: drawn falling above)
      const o = k ? jetAt(W, team, 1, t, air.o[1]) : lead;
      if (!o) continue;
      const dk = Math.hypot(o.x - eye[0], o.y - eye[1], o.z - eye[2]);
      if (dk > 2500) continue;
      const w = writerFor(o.x, o.y, o.z, 10);
      if (w) writeFighter(w, o, dk < 300 ? 0 : dk < 900 ? 1 : 2, AIRWAR.colors[team]);
    }
    if (d < 2600) {   // its roar: shifted by how fast it closes on the listener
      const ux = (eye[0] - lead.x) / d, uy = (eye[1] - lead.y) / d, uz = (eye[2] - lead.z) / d, closing = lead.vx * ux + lead.vz * uz;
      air.v[0] = lead.x; air.v[1] = lead.y; air.v[2] = lead.z;
      audio.jetRoar?.('fighters' + team, air.v, 343 / Math.max(120, 343 - closing), d, G.frame);
    }
    if (lead.over && !G.benchFreeze) {   // the enemy's flak: bursts round and ahead of the pair, ~5 a second
      air.flak += dt * 5;
      for (; air.flak >= 1; air.flak--) {
        const ahead = Math.random() * 1.6, x = lead.x + lead.vx * ahead + (Math.random() - 0.5) * 90, y = lead.y + (Math.random() - 0.5) * 50, z = lead.z + lead.vz * ahead + (Math.random() - 0.5) * 90;
        flakAt(x, y, z, eye, 0.6);
      }
    }
  }
}
// The artillery duel (shared/artillery.js): each side's battery cached (it stands still) but for its barrels, which
// recoil as they fire; every gun's shot and every shell's burst played as the server's clock passes its moment (the
// same for every client), each boom heard as late as sound takes to come. A jump of over two seconds (a hidden tab
// back) plays nothing: the guns just carry on
const arty = { A: [null, null], prev: null, recoil: [0, 0, 0, 0], sv: { at: [], land: [], t: [] }, mz: [0, 0, 0, 0, 0, 0] };
function drawArtillery(eye) {
  const [A0, A1] = arty.A;
  if ((!A0 && !A1) || showOff('artillery')) return;
  const t = window.BF?.artilleryT ?? (G.renderTick ?? net.serverTick?.() ?? 0) / TICK_RATE, prev = arty.prev;
  arty.prev = t;
  const live = prev !== null && t > prev && t - prev < 2 && !G.benchFreeze, seed = map.seed ?? 0;
  for (const A of arty.A) {
    if (!A) continue;
    const E = arty.A[1 - A.team], target = E || { x: -A.x * 1.0, z: A.z };
    const keep = (map.hardBound ?? map.half) + 40, n = Math.floor((t - A.team * ARTY.every / 2) / ARTY.every);
    for (let k = 0; k < A.guns.length; k++) arty.recoil[k] = 0;
    for (const m of [n - 1, n]) {   // (this salvo and the last: a shell fired in the last may still be in the air)
      if (!goesOn(1, A.team, m)) continue;   // (the side behind on tickets holds some back)
      const S = salvo(A.team, m, { x: target.x, z: target.z, keep }, seed, arty.sv);
      for (let k = 0; k < S.at.length; k++) {
        const since = t - S.at[k];
        if (since >= 0 && since < 1.6) arty.recoil[k] = since < 0.08 ? since / 0.08 * 0.9 : 0.9 * Math.max(0, 1 - (since - 0.08) / 1.4);
        if (live && prev < S.at[k] && S.at[k] <= t) {   // a gun fires
          gunFires(muzzleOf(A, k, arty.mz), eye);
        }
        if (live && prev < S.t[k] && S.t[k] <= t) {   // a shell lands
          const [lx, lz] = S.land[k];
          shellLands(lx, Math.max(0, drawnGround(map, lx, lz, A.mean)), lz, eye);
        }
      }
    }
    const d = Math.hypot(A.x - eye[0], A.z - eye[2]);
    if (d > 1800) continue;
    const half = ARTY.guns * ARTY.gap / 2 + 8, w = writerFor(A.x, A.y + 2, A.z, half);
    if (w === dyn) cachedDraw('battery' + A.team, `${map.hash || 'arty'}|${d < 350 ? 0 : d < 800 ? 1 : 2}`, dyn, (ww) => writeBatteryStill(ww, A, d < 350 ? 0 : d < 800 ? 1 : 2), true);
    if (w) writeBarrels(w, A, arty.recoil);
  }
}
// A base map's coastal battery inside the combat area (map.battery: the coast's, shared/gen/battery.js): the heavy
// guns in their casemates - each on its turntable, its gun house and a 16 m barrel run out through the embrasure (the
// bombed one knocked off its line) - and the rangefinder's cupola on the fire-control post. The concrete is the map's
// boxes; this is the steel, still, so cached
const batM = mat4.create(), batB = mat4.create(), batT = mat4.create();
const BAT_PAINT = [0.33, 0.34, 0.29], BAT_DARK = [0.16, 0.17, 0.16], BAT_STEEL = [0.22, 0.23, 0.22];
function writeCoastGuns(w, A, lod) {
  for (const g of A.guns) {
    const wear = g.bombed ? 0.85 : 0.45;
    mat4.compose(batM, g.x, g.y, g.z, g.yaw, 0, 0, 1, 1, 1);
    mat4.multiply(batT, batM, mat4.compose(batB, 0, 0.15, 0, 0, Math.PI / 2, 0, 1, 1, 1));
    w.box(batT, 0, 0, 0, 5.8, 5.8, 0.3, BAT_STEEL, MAT.PAINT, SHAPE.CYL, 0, 0, wear);   // the turntable
    w.box(batM, 0, 0.75, 0.2, 3.0, 1.2, 4.6, BAT_PAINT, MAT.PAINT, SHAPE.BOX, 0, 0, wear);   // the carriage
    // the gun house round the breech: its sides and back, a sloped front plate with the gun's port, a roof
    w.box(batM, 0, 2.5, 0.4, 6.0, 4.0, 4.4, BAT_PAINT, MAT.PAINT, SHAPE.BOX, 0, 0, wear);
    w.box(batM, 0, 2.45, -2.2, 6.0, 3.9, 0.7, BAT_PAINT, MAT.PAINT, SHAPE.BOX, 0.12, 0.2, wear);
    w.box(batM, 0, 4.6, 0.1, 6.3, 0.25, 5.4, BAT_PAINT, MAT.PAINT, SHAPE.BOX, 0, 0, wear);
    if (lod < 2) {
      w.box(batM, 1.9, 4.9, 0.9, 0.9, 0.4, 0.9, BAT_DARK, MAT.PAINT, SHAPE.BOX, 0, 0, wear);   // the layer's hood
      w.box(batM, -3.03, 1.6, 1.4, 0.08, 2.0, 0.9, BAT_DARK, MAT.METAL);                      // the side door
      w.box(batM, 0, 2.6, -2.58, 1.9, 1.9, 0.1, BAT_DARK, MAT.METAL);                         // the gun's port
      for (const z of [-1.4, 1.6]) w.box(batM, 0, 0.62, z, 5.4, 0.25, 0.4, BAT_STEEL, MAT.METAL);
    }
    // the barrel: from inside the house out 14 m, 1.4 m across at the breech to 0.72 at the muzzle, on its pivot
    mat4.multiply(batT, batM, mat4.compose(batB, 0, 2.6, -1.9, 0, g.elev ?? 0.06, 0, 1, 1, 1));
    w.box(batT, 0, 0, -7.0, 0.72, 0.72, 14, BAT_STEEL, MAT.PAINT, SHAPE.CYL, -0.95, -0.95, wear * 0.7);
    w.box(batT, 0, 0, -0.6, 1.6, 1.6, 2.6, BAT_STEEL, MAT.PAINT, SHAPE.CYL, 0, 0, wear);   // the breech ring
    w.box(batT, 0, 0, -13.8, 0.9, 0.9, 0.6, BAT_DARK, MAT.METAL, SHAPE.CYL);              // the muzzle's swell
    if (lod < 2) w.box(batT, 0, 0.72, -2.6, 0.5, 0.5, 3.4, BAT_STEEL, MAT.PAINT, SHAPE.CYL, 0, 0, wear);   // the recuperator
  }
  for (const P of A.posts ?? []) {   // the rangefinder's cupola: a steel drum and its dome, the rangefinder's arms out either side
    mat4.compose(batM, P.x, P.y, P.z, P.yaw, 0, 0, 1, 1, 1);
    mat4.multiply(batT, batM, mat4.compose(batB, 0, 0.6, 0, 0, Math.PI / 2, 0, 1, 1, 1));
    w.box(batT, 0, 0, 0, 2.6, 2.6, 1.2, BAT_PAINT, MAT.PAINT, SHAPE.CYL, 0, 0, 0.6);
    w.box(batM, 0, 1.2, 0, 2.6, 1.0, 2.6, BAT_PAINT, MAT.PAINT, SHAPE.DOME, 0, 0, 0.6);
    w.box(batM, 0, 0.8, 0, 5.2, 0.3, 0.3, BAT_DARK, MAT.METAL);   // the rangefinder's arms
    for (const sx of [-2.6, 2.6]) w.box(batM, sx, 0.8, 0, 0.4, 0.46, 0.46, BAT_DARK, MAT.METAL);
    w.box(batM, 0, 0.75, -1.31, 1.4, 0.14, 0.05, [0.04, 0.04, 0.04], MAT.GLASS);   // its slit
    if (lod < 2) for (const sx of [-0.7, 0.9]) w.box(batM, sx, 2.6, 0.6, 0.04, 2.6, 0.04, BAT_DARK, MAT.METAL);   // its aerials
  }
}
function drawBattery(eye) {
  const A = map?.battery;
  if (!A?.guns) return;
  const all = [...A.guns, ...(A.posts ?? [])], n = all.length, cx = all.reduce((a, g) => a + g.x, 0) / n, cz = all.reduce((a, g) => a + g.z, 0) / n, cy = all[0].y;
  const d = Math.hypot(cx - eye[0], cz - eye[2]), half = Math.max(...all.map((g) => Math.hypot(g.x - cx, g.z - cz))) + 20;
  if (d > 1400) return;
  const w = writerFor(cx, cy + 3, cz, half), lod = d < 160 ? 0 : d < 450 ? 1 : 2;
  if (w === dyn) cachedDraw('mapBattery', `${map.hash || 'battery'}|${lod}`, dyn, (ww) => writeCoastGuns(ww, A, lod), true);
  else if (w) writeCoastGuns(w, A, lod);
}
// The archipelago's naval duel (shared/warships.js): each side's destroyers steaming round their patrol offshore,
// trading salvos - each gun's flash and smoke as the clock passes its shot (its turrets trained on the ship it's firing
// at), a column of water where each shell falls round the target as it passes its landing, every boom as late as sound
// takes; their wakes. All from the server's clock, so every client sees the same
const navy = { C: null, prev: null, o: [{}, {}, {}, {}], aims: [[0, 0], [0, 0], [0, 0], [0, 0]], recoil: [[0, 0], [0, 0], [0, 0], [0, 0]], wake: [0, 0, 0, 0],
  sv: { at: [], t: [], off: [] }, tq: {}, mz: [0, 0, 0, 0, 0, 0] };
function drawWarships(eye, dt) {
  const Cs = navy.C;
  if (!Cs || showOff('warships')) return;
  const t = window.BF?.warshipsT ?? (G.renderTick ?? net.serverTick?.() ?? 0) / TICK_RATE, prev = navy.prev;
  navy.prev = t;
  const live = prev !== null && t > prev && t - prev < 2 && !G.benchFreeze, seed = map.seed ?? 0, W = WARSHIPS;
  // where each ship is now (j: team * ships + i)
  for (const C of Cs) if (C) for (let i = 0; i < W.ships; i++) {
    const o = shipAt(C, i, t, navy.o[C.team * W.ships + i]);
    o.y = Math.sin(t * 0.4 + i * 2 + C.team) * 0.25 - 0.3;
  }
  for (const C of Cs) {
    if (!C) continue;
    const E = Cs[1 - C.team], n = Math.floor((t - C.team * W.every / 2) / W.every);
    for (let i = 0; i < W.ships; i++) navy.recoil[C.team * W.ships + i][0] = navy.recoil[C.team * W.ships + i][1] = 0;
    for (const m of [n - 1, n]) {   // (this salvo and the last: a shell fired in the last may still be in the air)
      if (!goesOn(2, C.team, m)) continue;   // (the side behind on tickets holds some back)
      const S = navalSalvo(C.team, m, seed, navy.sv), j = C.team * W.ships + S.ship, o = navy.o[j];
      // its turrets trained on its target as it is now (the enemy's ship, else a point across the map)
      const tq = E ? navy.o[E.team * W.ships + S.target] : { x: -C.x, z: C.z };
      const want = Math.atan2(-(tq.x - o.x), -(tq.z - o.z)) - o.yaw;
      for (let k = 0; k < 2; k++) {
        let a = want - (k ? Math.PI : 0);
        a = Math.atan2(Math.sin(a), Math.cos(a));
        navy.aims[j][k] = Math.max(-2.5, Math.min(2.5, a));
      }
      for (let k = 0; k < S.at.length; k++) {
        const g = k % 2, since = t - S.at[k];
        if (since >= 0 && since < 1.2) navy.recoil[j][g] = since < 0.06 ? since / 0.06 * 1.2 : 1.2 * Math.max(0, 1 - (since - 0.06) / 1.0);
        if (live && prev < S.at[k] && S.at[k] <= t) {   // a gun fires
          gunFires(warshipMuzzle(o, g, navy.aims[j][g], navy.mz), eye);
        }
        if (live && prev < S.t[k] && S.t[k] <= t) {   // a shell falls into the sea round its target, where that is as it lands
          const q = E ? shipAt(E, S.target, S.t[k], navy.tq) : { x: -C.x, z: C.z };
          shellLands(q.x + S.off[k][0], 0, q.z + S.off[k][1], eye, true);
        }
      }
    }
  }
  for (const C of Cs) if (C) for (let i = 0; i < W.ships; i++) {
    const j = C.team * W.ships + i, o = navy.o[j], d = Math.hypot(o.x - eye[0], o.z - eye[2]);
    if (d > 1800) continue;
    const w = writerFor(o.x, 10, o.z, 64);
    if (w) writeWarship(w, o, C.team, d < 450 ? 0 : d < 1000 ? 1 : 2, navy.aims[j], navy.recoil[j]);
    if (w === dyn && d < 1400 && !G.benchFreeze) {   // its wake (the bow ahead along its heading, the stern behind)
      navy.wake[j] += dt * 2;
      const nw = Math.floor(navy.wake[j]); navy.wake[j] -= nw;
      const hx = o.vx / W.speed, hz = o.vz / W.speed;
      if (nw) fx.shipWake(o.x + hx * 58, o.z + hz * 58, o.x - hx * 60, o.z - hz * 60, -hz, hx, o.vx, o.vz, nw);
    }
  }
}
// The alpine summer maps' hot-air balloons (shared/balloons.js): drifting up the valley on the server's clock (every
// client sees the same), their burners flaring now and then
const balloons = { F: [], o: {} };
function drawBalloons(eye) {
  if (!balloons.F.length || showOff('balloons')) return;
  const t = window.BF?.balloonsT ?? (G.renderTick ?? net.serverTick?.() ?? 0) / TICK_RATE, o = balloons.o;
  for (const F of balloons.F) {
    if (!balloonAt(F, t, o)) continue;
    const d = Math.hypot(o.x - eye[0], o.y - eye[1], o.z - eye[2]);
    if (d > 1700) continue;
    const w = writerFor(o.x, o.y + 13, o.z, 14);
    if (w) writeBalloon(w, o, F.col, d < 250 ? 0 : d < 700 ? 1 : 2);
  }
}
// The alpine summer maps' waterfall (shared/waterfall.js): its ribbon and pool cached (they stand still), spray pouring
// down its course and mist off its pool, its roar (audio.spillway, a voice of its own)
const falls = { Q: null, acc: 0, mid: [0, 0, 0] };
function drawWaterfall(eye, dt) {
  const Q = falls.Q;
  if (!Q || showOff('waterfall')) return;
  const P = Q.pts, m = P[P.length >> 1], d = Math.hypot(m[0] - eye[0], m[2] - eye[2]);
  if (d > 1700) return;
  if (writerFor(m[0], m[1], m[2], 60) === dyn) cachedDraw('waterfall', map.hash || 'falls', dyn, (ww) => writeWaterfall(ww, Q), true);
  if (d < 1300 && !G.benchFreeze) {
    falls.acc += dt * 30;
    for (; falls.acc >= 1; falls.acc--) {
      const i = Math.min(P.length - 2, Math.floor(Math.pow(Math.random(), 1.6) * (P.length - 1))), a = P[i], b = P[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) || 1, u = Math.random();
      fx.fallSpray(a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u + 0.8, a[2] + (b[2] - a[2]) * u, (b[0] - a[0]) / L, (b[1] - a[1]) / L, (b[2] - a[2]) / L);
      if (Math.random() < 0.2) fx.fallMist(Q.foot[0], Q.foot[1], Q.foot[2]);
    }
  }
  if (d < 900) { falls.mid[0] = m[0]; falls.mid[1] = m[1]; falls.mid[2] = m[2]; audio.spillway?.(falls.mid, Math.hypot(m[0] - eye[0], m[1] - eye[1], m[2] - eye[2]), G.frame, 'falls'); }
}
// The archipelago's sailing regatta (shared/regatta.js): the yachts round the course on the server's clock (every client
// sees the same race); each heels to leeward in the wind as it blows now and trims its sails out that way, its spinnaker
// set going downwind (visual only: the wind is the client's eased one)
const regatta = { Q: null, o: {} };
function drawRegatta(eye) {
  const Q = regatta.Q;
  if (!Q || showOff('regatta')) return;
  if (Math.hypot(Q.cx - eye[0], Q.cz - eye[2]) > 2000) return;
  const t = window.BF?.regattaT ?? (G.renderTick ?? net.serverTick?.() ?? 0) / TICK_RATE, o = regatta.o;
  const ws = Math.max(2, G.env.windSpeed || 0), wx = Math.cos(G.env.windDir), wz = Math.sin(G.env.windDir);
  for (let i = 0; i < Q.yachts.length; i++) {
    yachtAt(Q, i, t, o);
    const d = Math.hypot(o.x - eye[0], o.z - eye[2]);
    if (d > 1600) continue;
    const w = writerFor(o.x, 8, o.z, 12);
    if (!w) continue;
    const fx = -Math.sin(o.yaw), fz = -Math.cos(o.yaw), rx = Math.cos(o.yaw), rz = -Math.sin(o.yaw);
    const down = fx * wx + fz * wz, across = rx * wx + rz * wz;   // (the wind from astern: + ; blowing toward its right: +)
    const heel = -Math.min(0.32, (0.08 + ws * 0.022) * across * (1 - Math.max(0, down) * 0.7)) - o.turn * 0.05;
    const trim = Math.sign(across || 1) * (0.25 + 0.75 * Math.max(0, down + 0.2));
    writeYacht(w, o, d < 200 ? 0 : d < 600 ? 1 : 2, heel, Math.min(1.3, trim), down > 0.35, YT_COLS[Q.yachts[i].col % YT_COLS.length]);
  }
}
// The alpine winter maps' chairlift (shared/chairlift.js): its towers, ropes and stations cached (they stand still), the
// chairs going round on the server's clock (every client sees the same)
const lift = { L: null };
function drawChairlift(eye) {
  const L = lift.L;
  if (!L || showOff('chairlift')) return;
  const m = L.pts[L.pts.length >> 1], d = Math.hypot(m.x - eye[0], m.z - eye[2]);
  if (d > 1700) return;
  if (writerFor(m.x, m.y, m.z, L.len / 2 + 20) === dyn) cachedDraw('chairlift', map.hash || 'lift', dyn, (ww) => writeChairliftStill(ww, L), true);
  const t = window.BF?.chairliftT ?? (G.renderTick ?? net.serverTick?.() ?? 0) / TICK_RATE;
  if (d < 900) writeChairs(dyn, L, t, eye, 800);
}
// The desert maps' bucket-wheel excavator (shared/excavator.js): slewing to and fro and its wheel turning on the server's
// clock (every client sees the same), dust thrown up where it cuts
const digger = { Q: null, acc: 0, pose: {} };
function drawExcavator(eye, dt) {
  const Q = digger.Q;
  if (!Q || showOff('excavator')) return;
  const d = Math.hypot(Q.x - eye[0], Q.z - eye[2]);
  if (d > 1800) return;
  const t = window.BF?.excavatorT ?? (G.renderTick ?? net.serverTick?.() ?? 0) / TICK_RATE, pose = excavatorPose(t, digger.pose);
  const w = writerFor(Q.x, Q.y + 20, Q.z, 75);
  const bite = w ? writeExcavator(w, Q, d < 350 ? 0 : d < 800 ? 1 : 2, pose, renderer.E.night > 0.35, (G.time % 1.6) < 0.5) : null;
  if (bite && d < 1300 && !G.benchFreeze) {
    digger.acc += dt * 6;
    for (; digger.acc >= 1; digger.acc--) fx.digDust(bite[0], bite[1], bite[2]);
  }
}
// The archipelago's offshore oil platform (shared/oilrig.js): its flare burning at the boom's tip, leaning off downwind
// (fx.flare, as the refinery's), lamps and lit windows at night
const oilrig = { Q: null, acc: 0 };
function drawOilrig(eye, dt) {
  const Q = oilrig.Q;
  if (!Q || showOff('oilrig')) return;
  const d = Math.hypot(Q.x - eye[0], Q.z - eye[2]);
  if (d > 1800) return;
  const flick = 0.5 + 0.5 * Math.sin(G.time * 11.7) * Math.sin(G.time * 6.9 + 0.4);
  const w = writerFor(Q.x, 35, Q.z, 80);
  if (w) writeOilrig(w, Q, d < 350 ? 0 : d < 800 ? 1 : 2, renderer.E.night > 0.35, (G.time % 1.6) < 0.5, flick);
  if (d < 1500 && !G.benchFreeze) {   // (the flame stands high over the sea: seen from far)
    oilrig.acc += dt * 26;
    const n = Math.floor(oilrig.acc); oilrig.acc -= n;
    const ws = G.env.windSpeed || 0, f = Q.flare;
    if (n) fx.flare(f[0], f[1], f[2], Math.cos(G.env.windDir) * ws, Math.sin(G.env.windDir) * ws, n);
  }
}
// Smoke on the horizon (shared/plumes.js): each fire's dark column welling up and leaning off downwind, its glow at the
// foot. Fed whether it's in view or not (it stands hundreds of metres tall: seen from anywhere), not while benchmarking
// every showpiece's BF switch (BF.showTest): each draw function returns early when its own is false
// On a phone or tablet at the low preset, the war past the edge and the moving scenery are left out: they spawn smoke,
// fire, dust and sounds every frame for specks in the haze on a small screen, and a phone's CPU had no room to spare
// in a fight (an iPhone 12 mini at 3-22 fps, the showpieces 3-11 ms of each frame). The landmarks stay - and the
// solid ones always do (dam, power station, refinery, launch site, the wreck, the carriers). BF.<name> = true draws
// one anyway, false hides it everywhere.
const PHONE_LOW_OFF = new Set(['gliders', 'plumes', 'regatta', 'balloons', 'artillery', 'airwar', 'nightwar', 'flares', 'convoy', 'warships', 'medevac', 'paradrop', 'landing', 'mlrs', 'supply', 'bombers', 'kites', 'avalanche', 'village', 'clash', 'dogfight', 'seaconvoy', 'excavator', 'chairlift', 'waterfall']);
function showOff(name) {
  const v = window.BF?.[name];
  if (v === false) return true;
  if (v === true) return false;
  if ((SCENERY_TIER[name] ?? 0) > SCENERY_LEVEL[sceneryChoice()]) return true;
  return settings.scenery === 'auto' && PHONE_LOW_OFF.has(name) && deviceClass() !== 'desktop' && renderer?.qualityName === 'low';
}
const SHOWPIECES = ['carrier', 'dam', 'plant', 'refinery', 'rocket', 'wreck', 'turbines', 'telescope', 'freighter', 'airship', 'railway', 'port', 'skijump', 'solar', 'castle', 'gliders', 'plumes', 'oilrig', 'excavator', 'chairlift', 'regatta', 'waterfall', 'balloons', 'artillery', 'airwar', 'nightwar', 'flares', 'convoy', 'warships', 'medevac', 'paradrop', 'landing', 'mlrs', 'supply', 'bombers', 'kites', 'avalanche', 'village', 'clash', 'dogfight', 'seaconvoy'];
const horizon = { list: [] };
// The winner's flypast as a round ends: four of its fighters in a diamond, low over the battlefield from beyond its own
// edge across to the enemy's and away, trailing smoke in its colours over the fighting. The client's own, from the
// round's end (as the rocket's launch is)
const FLY = { delay: 2.5, speed: 150, over: 95, out: 900, smoke: [[0.08, 0.22, 0.95], [1.0, 0.4, 0.04]],
  wing: [[0, 0, 0], [32, -30, -4], [32, 30, -4], [64, 0, -8]] };   // (each jet's place: back, across, down)
const flypast = { t0: null, team: -1, side: 1, z: 0, y: 0, L: 0, o: {}, acc: 0, v: [0, 0, 0] };
function startFlypast(team) {
  if (!(team === 0 || team === 1) || !map?.hqs || map.hqs.length < 2) return;
  const E = map.half + (map.skirt?.width ?? 0), z = (map.hqs[0].z + map.hqs[1].z) / 2;
  let hi = 0;
  for (let x = -E; x <= E; x += 20) for (const dz of [-40, 0, 40]) hi = Math.max(hi, map.heightAt(x, z + dz));
  Object.assign(flypast, { t0: G.time + FLY.delay, team, side: Math.sign(map.hqs[team].x) || 1, z, y: hi + FLY.over, L: E + FLY.out, acc: 0 });
}
function drawFlypast(eye, dt) {
  const F = flypast;
  if (F.t0 === null || G.time < F.t0) return;
  const run = (G.time - F.t0) * FLY.speed;
  if (run > 2 * F.L + 120) { F.t0 = null; return; }
  const o = F.o, E = map.half + (map.skirt?.width ?? 0), col = AIRWAR.colors[F.team];
  o.yaw = F.side * Math.PI / 2; o.pitch = 0; o.roll = 0; o.vx = -F.side * FLY.speed; o.vz = 0;
  F.acc += dt * 18;
  const n = Math.floor(F.acc); F.acc -= n;
  for (const [back, across, down] of FLY.wing) {
    o.x = F.side * (F.L - run + back); o.z = F.z + across; o.y = F.y + down;
    const d = Math.hypot(o.x - eye[0], o.y - eye[1], o.z - eye[2]);
    if (d > 2500) continue;
    const w = writerFor(o.x, o.y, o.z, 10);
    if (w) writeFighter(w, o, d < 300 ? 0 : d < 900 ? 1 : 2, col);
    if (Math.abs(o.x) < E && !G.benchFreeze) for (let i = 0; i < n; i++) fx.colourSmoke(o.x + F.side * (6 + Math.random() * FLY.speed * dt), o.y - 0.5, o.z, FLY.smoke[F.team]);
  }
  const x = F.side * (F.L - run), d = Math.hypot(x - eye[0], F.y - eye[1], F.z - eye[2]);
  if (d < 2600) {   // its roar, shifted by how fast it closes on the listener
    const closing = o.vx * (eye[0] - x) / d;
    F.v[0] = x; F.v[1] = F.y; F.v[2] = F.z;
    audio.jetRoar?.('flypast', F.v, 343 / Math.max(120, 343 - closing), d * 0.7, G.frame);
  }
}
// The war past the edge seen and heard: a boom from (x, y, z), d off, as late as sound takes (far: heard as though that much
// further off); a shell or a wreck coming down (a burst, a column of water at sea); a gun going off (mz: its muzzle, then
// the way it points)
function boomLater(x, y, z, d, kind, far = 1) {
  const pos = [x, y, z];
  setTimeout(() => audio.distantBoom?.(pos, d * far, kind), d / 343 * 1000);
}
function shellLands(x, y, z, eye, sea = false) {
  const d = Math.hypot(x - eye[0], z - eye[2]);
  if (d < 2400) { if (sea) fx.shellSplash(x, 0, z); else fx.shellBurst(x, y, z); }
  if (d < 3000) boomLater(x, y, z, d, 'burst');
}
function flakAt(x, y, z, eye, heard) {   // (heard: the share of the bursts whose crump is played)
  const d = Math.hypot(x - eye[0], y - eye[1], z - eye[2]);
  if (d < 2400) fx.flakBurst(x, y, z);
  if (d < 1800 && Math.random() < heard) boomLater(x, y, z, d, 'flak');
}
function gunFires(mz, eye) {
  const d = Math.hypot(mz[0] - eye[0], mz[2] - eye[2]);
  if (d < 2400) fx.gunFlash(mz[0], mz[1], mz[2], mz[3], mz[4], mz[5]);
  if (d < 3000) boomLater(mz[0], mz[1], mz[2], d, 'gun');
}
// The war past the edge follows the score (shared/momentum.js): each side's lead on tickets (BF.momentum(l) forces team
// 0's, -l team 1's), and whether a side goes on a salvo or sortie - decided once, the first time it's asked (a shell in
// the air still lands if the score turns), kept a while
const pulse = { d: new Map(), force: null };
function sideLead(team) { return pulse.force !== null ? (team ? -pulse.force : pulse.force) : ticketLead(G.tickets, G.startTickets, team); }
function goesOn(kind, team, n, rate = null) {   // (rate: else the side's pressRate)
  const key = kind + ':' + team + ':' + n;
  let v = pulse.d.get(key);
  if (v === undefined) {
    v = goes(map.seed ?? 0, kind, team, n, rate ?? pressRate(sideLead(team)));
    pulse.d.set(key, v);
    if (pulse.d.size > 64) pulse.d.delete(pulse.d.keys().next().value);
  }
  return v;
}
function drawPlumes(eye, dt) {
  if (!horizon.list.length || showOff('plumes') || G.benchFreeze) return;
  const ws = G.env.windSpeed || 0, wx = Math.cos(G.env.windDir) * ws * 0.7, wz = Math.sin(G.env.windDir) * ws * 0.7;
  for (let i = horizon.list.length - 1; i >= 0; i--) if (horizon.list[i].until && G.time > horizon.list[i].until) horizon.list.splice(i, 1);   // (a downed jet's wreck burnt out)
  for (const p of horizon.list) {
    if (Math.hypot(p.x - eye[0], p.z - eye[2]) > 2200) continue;
    if (p.warm !== (fx.clears || 0)) {   // (a fire that's been burning a while: its column laid out as it would stand, not growing up from nothing each round - and again after the particles are cleared)
      p.warm = fx.clears || 0;
      for (let i = 0; i < 120 * p.k; i++) {
        if (fx.warSmoke(p.x, p.y, p.z, p.k)) fx.hung(wx, 5, wz);
      }
    }
    const hot = map.hqs?.length > 1 ? burnRate(sideLead(Math.sign(p.x) === Math.sign(map.hqs[1].x) ? 1 : 0)) : 1;   // (behind a side losing on tickets the fires burn harder)
    const fresh = p.boost ? 1 + (p.boost - 1) * Math.max(0, 1 - (G.time - p.from) / 60) : 1;   // (a downed jet's wreck: fiercest as it hits, settling over a minute)
    p.acc += dt * 1.4 * p.k * hot * fresh;
    for (; p.acc >= 1; p.acc--) fx.warSmoke(p.x, p.y, p.z, p.k);
    p.fire += dt * 5 * hot * fresh;
    for (; p.fire >= 1; p.fire--) fx.warFire(p.x, p.y, p.z, p.k);
  }
}
// The alpine summer maps' paragliders (shared/paragliders.js): soaring from thermal to thermal on the server's clock
const gliders = { F: [], o: {} };
function drawGliders(eye) {
  if (!gliders.F.length || showOff('gliders')) return;
  const t = window.BF?.glidersT ?? (G.renderTick ?? net.serverTick?.() ?? 0) / TICK_RATE, o = gliders.o;
  for (const F of gliders.F) {
    gliderAt(F, t, o);
    const d = Math.hypot(o.x - eye[0], o.y - eye[1], o.z - eye[2]);
    if (d > 1600) continue;
    const w = writerFor(o.x, o.y + 4, o.z, 8);
    if (w) writeParaglider(w, o, F.col, d < 160 ? 0 : 1);
  }
}
// The countryside maps' castle on a hill past the skirt (shared/castle.js): its windows lit at night
// The burning village on the front (shared/village.js): the front line runs on past the north or south edge and through
// a village fought over until little is left - houses gutted to their walls, some broken down to a corner or a heap,
// the church's tower shot through. Both sides still shell it, a salvo every half minute or so (more from the side ahead:
// goesOn kind 12), each burst and its boom as late as sound takes; a house a shell strikes catches and burns a few
// minutes, its flames in the empty windows and its smoke climbing over the front. All from the map and the server's
// clock, so every client sees the same
const vil = { Q: null, prev: null, fire: [], acc: [], fl: [], next: 0, warm: -1, sv: [], buf: [] };
const VIL_TIMBER = [0.07, 0.055, 0.045], VIL_GLOW = [2.4, 0.62, 0.1];
const vM = mat4.create(), vR = mat4.create(), vT = mat4.create();
function vilRnd(seed) { let a = Math.floor(seed * 4294967295) >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
// a piece in house H's frame turned by (yaw, pitch, roll) about its own middle at (lx, ly, lz)
function vilPiece(w, H, lx, ly, lz, yaw, pitch, roll, sx, sy, sz, col, mat, info = 0) {
  mat4.compose(vR, H.x, H.y, H.z, H.yaw, 0, 0, 1, 1, 1);
  mat4.compose(vT, lx, ly, lz, yaw, pitch, roll, 1, 1, 1);
  mat4.multiply(vT, vR, vT);
  w.box(vT, 0, 0, 0, sx, sy, sz, col, mat, undefined, 0, 0, info);
}
// one wall of a ruin, in cells (piers and window openings) along it: (cx, cz) its middle, alongX its way, W long, th
// thick; top(u) its broken top at u (-0.5..0.5 along it); win: [sill, head] of the openings over each storey's floor
// (null: none, solid); sh: a storey's height
function vilWall(w, H, cx, cz, alongX, W, th, top, sh, floors, win, col, mat, info, solid) {
  const n = solid ? Math.max(1, Math.round(W / 3)) : Math.max(3, Math.round(W / 1.6) | 1), cw = W / n;
  for (let j = 0; j < n; j++) {
    const u = (j + 0.5) / n - 0.5, t = top(u), pier = solid || !win || j % 2 === 0 || j === n - 1;
    const runs = [];
    if (pier) runs.push([0, t]);
    else for (let f = 0; f < floors; f++) { const b = f * sh; runs.push([b, b + win[0]], [b + win[1], b + sh]); }
    if (!pier && floors * sh < t) runs.push([floors * sh, t]);
    for (const [a, b0] of runs) {
      const b = Math.min(b0, t);
      if (b - a < 0.15) continue;
      const x = alongX ? cx + u * W : cx, z = alongX ? cz : cz + u * W;
      mat4.compose(vM, H.x, H.y, H.z, H.yaw, 0, 0, 1, 1, 1);
      w.box(vM, x, (a + b) / 2, z, alongX ? cw + 0.02 : th, b - a, alongX ? th : cw + 0.02, col, mat, undefined, 0, 0, info);
    }
  }
}
function writeVillage(w, Q, lod) {
  const B = biome(map.biome), dry = !!B.terrain?.desert, far = lod > 0;
  const wallCol = dry ? [0.68, 0.55, 0.4] : [0.74, 0.7, 0.62], wm = dry ? MAT.ADOBE : MAT.PLASTER;
  const stone = dry ? [0.66, 0.56, 0.42] : [0.58, 0.56, 0.52], roofCol = dry ? [0.5, 0.4, 0.3] : [0.42, 0.22, 0.16];
  for (const H of Q.houses) {
    const r = vilRnd(H.seed), info = dry ? 0 : (H.seed < 0.5 ? 2000 : 3000) + H.y, th = 0.45, L = H.L, D = H.D;
    mat4.compose(vM, H.x, H.y, H.z, H.yaw, 0, 0, 1, 1, 1);
    w.box(vM, 0, -H.rise / 2 - 0.15, 0, L + 0.5, H.rise + 0.9, D + 0.5, stone, MAT.STONE);   // (its footing, down to the lowest ground under it)
    if (H.church) {   // the nave's walls with their tall windows, roofless; the tower at its end, its top shot away
      const top = (u) => 7.5 - (r() < 0.25 ? r() * 3 : r() * 0.6);
      vilWall(w, H, 0, -D / 2, true, L, 0.8, top, 7.5, 1, [1.6, 5.8], stone, MAT.STONE, 0, far);
      vilWall(w, H, 0, D / 2, true, L, 0.8, top, 7.5, 1, [1.6, 5.8], stone, MAT.STONE, 0, far);
      vilWall(w, H, L / 2, 0, false, D, 0.8, (u) => 7.5 + (0.5 - Math.abs(u)) * 7 * (1 - r() * 0.3), 7.5, 1, [2.5, 6.5], stone, MAT.STONE, 0, far);   // (the east gable, its window)
      const tx = -L / 2 - 2.6, tw = 5.6, broken = (u) => u < -0.3 ? 22 : u > 0.3 ? 19.5 - r() * 2 : 17 + r() * 2;
      for (const [cx, cz, ax] of [[tx, -tw / 2, true], [tx, tw / 2, true], [tx - tw / 2, 0, false], [tx + tw / 2, 0, false]])
        vilWall(w, H, cx, cz, ax, tw + 0.9, 0.9, broken, 5.5, 3, [3.6, 5.2], stone, MAT.STONE, 0, far);
      for (let k = 0; k < 7; k++) vilPiece(w, H, (r() - 0.5) * (L - 3), 7.2 - r() * 4, (r() - 0.5) * (D - 2), (r() - 0.5) * 0.6, (r() - 0.5) * 1.2, (r() - 0.5) * 0.5, 0.3, 0.3, D + 0.6, VIL_TIMBER, MAT.TIMBER);   // (its roof's charred trusses, some fallen in)
      for (let k = 0; k < 6; k++) { const s = 1 + r() * 2; vilPiece(w, H, (r() - 0.5) * L, s * 0.3, (r() - 0.5) * D, r() * 6, (r() - 0.5) * 0.8, (r() - 0.5) * 0.8, s * 1.4, s * 0.8, s, stone, MAT.STONE); }
      continue;
    }
    const sh = 3.2, full = H.floors * sh + 0.4;
    // how broken: gutted to its ragged walls; broken down toward one corner; or a heap with a stub of wall and its chimney
    const cu = r() < 0.5 ? -0.5 : 0.5, cv = r() < 0.5 ? -0.5 : 0.5;
    const top = (wall, u) => {
      if (H.ruin === 2) return 0.6 + r() * 1.4;
      let t = full - r() * 0.9 - (r() < 0.12 ? 1.5 + r() * 2.5 : 0);
      if (H.ruin === 1) { const [x, z] = wall < 2 ? [u, wall ? 0.5 : -0.5] : [wall === 2 ? -0.5 : 0.5, u], dd = Math.hypot(x - cu, z - cv); t = Math.min(t, full * Math.min(1, 0.1 + dd * 0.9) + r() * 0.8); }
      return t;
    };
    vilWall(w, H, 0, -D / 2, true, L, th, (u) => top(0, u), sh, H.floors, [1.0, 2.4], wallCol, wm, info, far);
    vilWall(w, H, 0, D / 2, true, L, th, (u) => top(1, u), sh, H.floors, [1.0, 2.4], wallCol, wm, info, far);
    vilWall(w, H, -L / 2, 0, false, D, th, (u) => top(2, u) + (H.ruin === 0 && !dry ? (0.5 - Math.abs(u)) * 2.6 : 0), sh, H.floors, [1.0, 2.4], wallCol, wm, info, far);
    vilWall(w, H, L / 2, 0, false, D, th, (u) => top(3, u) + (H.ruin === 0 && !dry ? (0.5 - Math.abs(u)) * 2.6 : 0), sh, H.floors, [1.0, 2.4], wallCol, wm, info, far);
    if (H.ruin === 2 || H.ruin === 1) {   // the rubble: a mound and broken blocks over and round it, its chimney stub
      vilPiece(w, H, (cu || 0) * L * 0.3, 0.5, (cv || 0) * D * 0.3, r(), 0.12, 0.08, L * 0.7, 1.6 + (H.ruin === 2 ? 1 : 0), D * 0.7, wallCol, wm, info);
      for (let k = 0; k < (far ? 4 : 10); k++) { const s = 0.5 + r() * 1.3; vilPiece(w, H, (r() - 0.5) * (L + 3), 0.4 + r() * 1.2, (r() - 0.5) * (D + 3), r() * 6, (r() - 0.5) * 1.2, (r() - 0.5) * 1.2, s * 1.5, s * 0.6, s, r() < 0.5 ? wallCol : stone, r() < 0.5 ? wm : MAT.STONE, info); }
      if (H.ruin === 2) vilPiece(w, H, L * 0.3, 2.6, D * 0.2, 0, 0, 0, 0.9, 5, 0.9, stone, MAT.STONE);
    }
    if (H.ruin === 0) {   // gutted: its charred joists and rafters across the walls and fallen in, a scrap of roof left at one end
      for (let k = 0; k < (far ? 3 : 7); k++) {
        const fell = r() < 0.45, x = (r() - 0.5) * (L - 1.5);
        vilPiece(w, H, x, fell ? 1.6 : full - 0.6 - r() * 0.8, (r() - 0.5) * (fell ? D * 0.6 : 0.6), (r() - 0.5) * 0.3, fell ? (r() - 0.5) * 0.9 : 0, fell ? (r() - 0.5) * 0.7 : 0, 0.22, 0.22, D + (fell ? -0.5 : 0.4), VIL_TIMBER, MAT.TIMBER);
      }
      if (!dry && r() < 0.5) {   // (a slope of roof hanging on at one end, holed)
        const e = r() < 0.5 ? -1 : 1, len = L * (0.25 + r() * 0.2);
        for (const side of [-1, 1]) if (r() < 0.75) vilPiece(w, H, e * (L / 2 - len / 2), full + 1.0, side * D / 4, 0, side * 0.6, 0, len, 0.2, D / 2 / Math.cos(0.6) + 0.3, roofCol, MAT.ROOF, 2);
      }
      if (H.floors > 1 && !far) vilPiece(w, H, (r() - 0.5) * L * 0.4, sh - 0.6, 0, 0, (r() - 0.5) * 0.2, (r() < 0.5 ? -1 : 1) * (0.25 + r() * 0.3), L * 0.45, 0.25, D - 1.2, VIL_TIMBER, MAT.TIMBER);   // (a floor fallen in at one end)
    }
  }
}
function drawVillage(eye, dt) {
  const Q = vil.Q;
  if (!Q || showOff('village')) return;
  const t = window.BF?.villageT ?? (G.renderTick ?? net.serverTick?.() ?? 0) / TICK_RATE, prev = vil.prev, V = VILLAGE;
  vil.prev = t;
  const live = prev !== null && t > prev && t - prev < 2 && !G.benchFreeze;
  const go = (team, n) => !!(window.BF?.villageGo || goesOn(12, team, n));
  // the shells: each side's salvo in its turn, each burst as the clock passes it, its boom as late as sound takes
  if (live) for (let team = 0; team < 2; team++) {
    const n = Math.floor((t - team * V.every) / (2 * V.every));
    for (const m of [n - 1, n]) {
      if (m < 0 || !go(team, m)) continue;
      for (const s of villageSalvo(Q, team, m, vil.sv)) {
        if (!(prev < s.t && s.t <= t)) continue;
        const H = s.house >= 0 ? Q.houses[s.house] : null, y = H ? H.y + 0.5 + Math.random() * 3 : Math.max(0, drawnGround(map, s.x, s.z, Q.mean));
        shellLands(s.x, y, s.z, eye);
      }
    }
  }
  // what burns: worked out again twice a second
  if ((vil.next -= dt) <= 0 || vil.fire.length !== Q.houses.length) {
    vil.next = 0.5;
    Q.houses.forEach((H, i) => { vil.fire[i] = houseFire(Q, i, t, go, vil.buf); vil.acc[i] ??= Math.random(); vil.fl[i] ??= 0; });
  }
  const d0 = Math.hypot(Q.x - eye[0], Q.z - eye[2]);
  if (d0 > 2400) return;
  const lod = d0 < 600 ? 0 : 1, w = writerFor(Q.x, Q.y + 8, Q.z, V.street / 2 + 20);
  if (w === dyn) cachedDraw('village', `${map.hash || 'village'}|${lod}`, dyn, (ww) => writeVillage(ww, Q, lod), true);
  const ws = G.env.windSpeed || 0, wx = Math.cos(G.env.windDir) * ws * 0.6, wz = Math.sin(G.env.windDir) * ws * 0.6;
  const warm = vil.warm !== (fx.clears || 0) && !G.benchFreeze;
  if (warm) vil.warm = fx.clears || 0;
  Q.houses.forEach((H, i) => {
    const f = vil.fire[i];
    if (!f) return;
    const top = H.church ? 6 : H.ruin === 2 ? 1.5 : H.floors * 3.2 - 0.8, k = 0.8 + f * 0.9;
    if (w && f > 0.3) {   // the fire inside, through its empty windows
      const fl = 0.85 + 0.15 * Math.sin(G.time * 13 + i * 3) * Math.sin(G.time * 7.3 + i), g = Math.min(1, f) * fl;
      mat4.compose(vM, H.x, H.y, H.z, H.yaw, 0, 0, 1, 1, 1);
      w.box(vM, 0, Math.min(top, 3) * 0.45, 0, H.L - 1.3, Math.min(top, 3) * 0.9, H.D - 1.3, [VIL_GLOW[0] * g, VIL_GLOW[1] * g, VIL_GLOW[2] * g], MAT.EMISSIVE);
    }
    if (G.benchFreeze) return;
    if (warm) for (let j = 0; j < 30 * f; j++) {   // (burning a while already)
      if (fx.convoySmoke(H.x, H.y + top, H.z, k)) fx.hung(wx, 3.5, wz);
    }
    vil.acc[i] += dt * 1.2 * f;
    for (; vil.acc[i] >= 1; vil.acc[i]--) fx.convoySmoke(H.x + (Math.random() - 0.5) * H.L * 0.5, H.y + top, H.z, k);
    if (d0 < 1400 && f > 0.15) { vil.fl[i] += dt * 30 * f; for (; vil.fl[i] >= 1; vil.fl[i]--) fx.houseFire(H.x, H.y + top - 1 + Math.random() * 1.5, H.z, Math.min(H.L, H.D) * 0.35); }
  });
}
// The tank clash on the front (shared/armour.js): each side's tanks rolling up out of the haze past the edge, shooting
// and scooting either side of the front's line - each shot's flash and boom as late as sound takes, a miss throwing up
// earth by its target, a glancing hit's sparks, a kill brewing the tank up - the knocked-out ones burning on, the
// survivors pulling back as the bout runs down. Which side hits more follows the score (goesOn kind 13). From the map,
// the seed and the server's clock, so every client sees the same
const clash = { Q: null, plans: new Map(), prev: null, o: {}, e: {}, v: [], acc: [], fl: [], warm: -1 };
function clashPlan(b) {
  let P = clash.plans.get(b);
  if (!P) {
    P = armourBout(clash.Q, b, [0, 1].map((team) => !!(window.BF?.clashGo || goesOn(13, team, b))));
    clash.plans.set(b, P);
    if (clash.plans.size > 4) clash.plans.delete(clash.plans.keys().next().value);
  }
  return P;
}
function clashTank(i, team) {
  return clash.v[i] ||= { id: -1, type: VT.TANK, team, make: team, alive: 1, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, turret: 0, gun: 0, wheel: 0, steer: 0,
    mgYaw: 0, mgPitch: 0, bob: 0, lights: false, rotor: 0, rotorSpeed: 0, susp: null, occ: 0, tiltX: NaN, tiltZ: NaN, tiltYaw: NaN, tiltMap: null };
}
function drawClash(eye, dt) {
  const Q = clash.Q;
  if (!Q || showOff('clash')) return;
  const A = ARMOUR, t = window.BF?.clashT ?? (G.renderTick ?? net.serverTick?.() ?? 0) / TICK_RATE, prev = clash.prev;
  clash.prev = t;
  const live = prev !== null && t > prev && t - prev < 2 && !G.benchFreeze;
  const b = Math.floor(t / A.every), tau = t - b * A.every, P = clashPlan(b), o = clash.o, e = clash.e;
  if (Math.hypot(Q.x - eye[0], Q.z - eye[2]) > 2600) return;
  // each shot: its flash and boom; where it lands, a flight later
  if (live) {
    const p0 = prev - b * A.every;
    for (let j = 0; j < P.shots.length; j++) {
      const s = P.shots[j];
      if (p0 < s.t && s.t <= tau) {
        tankAt(Q, s.team, s.k, s.t, P, o);
        const dx = Q.lanes[s.team][s.k].dir;
        gunFires([o.x + dx * 6.1, o.y + 2.2, o.z, dx, 0.02, 0], eye);
      }
      const ta = s.t + A.flight;
      if (p0 < ta && ta <= tau) {
        tankAt(Q, 1 - s.team, s.tk, ta, P, e);
        const off = s.hit ? 0 : 6 + hash01(b, s.t) * 14, side = hash01(s.t, b) < 0.5 ? -1 : 1;
        const x = e.x + Q.lanes[s.team][s.k].dir * (s.hit ? -1.5 : off * 0.4), z = e.z + (s.hit ? 0 : side * off), y = s.hit ? e.y + 1.6 : drawnGround(map, x, z, Q.mean), d = Math.hypot(x - eye[0], z - eye[2]);
        if (d < 2400) {
          if (s.kill) { fx.cookOff(x, y, z); fx.shellBurst(x, y, z); }
          else if (s.hit) fx.cookOff(x, y, z);
          else fx.tankMiss(x, y, z);
        }
        if (d < 3000 && (s.hit || d < 1200)) boomLater(x, y, z, d, s.kill ? 'burst' : 'flak');
      }
    }
  }
  // the tanks: this bout's, and the last one's wrecks still burning
  const warm = clash.warm !== (fx.clears || 0) && !G.benchFreeze;
  if (warm) clash.warm = fx.clears || 0;
  const ws = G.env.windSpeed || 0, wx = Math.cos(G.env.windDir) * ws * 0.6, wz = Math.sin(G.env.windDir) * ws * 0.6;
  let i = 0;
  for (let bout = 0; bout < 2; bout++) {   // the last bout's (its wrecks), then this one's
    const pb = bout ? b : b - 1, Pl = bout ? P : b > 0 ? clashPlan(b - 1) : null, at = bout ? tau : A.every;
    if (!Pl) { i += 2 * A.tanks; continue; }
    for (let team = 0; team < 2; team++) for (let k = 0; k < A.tanks; k++, i++) {
      tankAt(Q, team, k, at, Pl, o);
      if (o.gone || (pb < b && o.dead < 0)) continue;
      const v = clashTank(i, team), d = Math.hypot(o.x - eye[0], o.y - eye[1], o.z - eye[2]);
      // its gun on the tank it last shot at (else straight ahead)
      let aim = null;
      const upTo = o.dead >= 0 && at - o.dead < at ? at - o.dead : at, shots = Pl.shots;
      for (let j = 0; j < shots.length; j++) { const s = shots[j]; if (s.t > upTo) break; if (s.team === team && s.k === k) aim = s.tk; }
      let turret = o.yaw;
      if (aim !== null) { tankAt(Q, 1 - team, aim, at, Pl, e); turret = Math.atan2(-(e.x - o.x), -(e.z - o.z)); }
      v.wheel += o.speed * dt * (pb === b ? 1 : 0);
      v.x = o.x; v.y = o.y; v.z = o.z; v.yaw = o.yaw; v.turret = turret; v.alive = o.dead < 0 ? 1 : 0;
      if (v.tiltX !== o.x || v.tiltZ !== o.z || v.tiltYaw !== o.yaw || v.tiltMap !== map) {   // the ground's tilt under it: again only once it has moved (most of the time a wreck)
        v.tiltX = o.x; v.tiltZ = o.z; v.tiltYaw = o.yaw; v.tiltMap = map;
        const sy = Math.sin(o.yaw) * 3, mean = Q.mean;
        v.pitch = Math.atan2(drawnGround(map, o.x - sy, o.z, mean) - drawnGround(map, o.x + sy, o.z, mean), 6);
        v.roll = Math.atan2(drawnGround(map, o.x, o.z + 3, mean) - drawnGround(map, o.x, o.z - 3, mean), 6) * Math.sign(-Math.sin(o.yaw));
      }
      v.lod = vehLod(d); v.far = v.lod >= 2;
      const w = d < 2400 ? writerFor(v.x, v.y + 1.5, v.z, 4.5) : null;
      if (w) writeVehicle(w, v);
      if (G.benchFreeze) continue;
      if (Math.abs(o.speed) > 0.5 && d < 1500 && Math.random() < dt * 14) fx.skidDust(o.x + Math.sin(o.yaw) * 3 * Math.sign(o.speed), o.y, o.z, -Math.sin(o.yaw) * o.speed, 0, 1.4);
      if (o.dead >= 0) {   // brewed up: burning hard, then on and on lower
        const age = pb < b ? A.every - (Pl.dead[team][k]) + tau : o.dead, k2 = Math.max(0.35, 1.2 - age / 200);
        if (warm && age > 30) for (let j = 0; j < 30 * k2; j++) {
          if (fx.convoySmoke(v.x, v.y + 1.8, v.z, k2)) fx.hung(wx, 3.5, wz);
        }
        clash.acc[i] = (clash.acc[i] ?? Math.random()) + dt * 1.1 * k2;
        for (; clash.acc[i] >= 1; clash.acc[i]--) fx.convoySmoke(v.x, v.y + 1.8, v.z, k2);
        if (d < 1400) { clash.fl[i] = (clash.fl[i] ?? 0) + dt * 26 * k2; for (; clash.fl[i] >= 1; clash.fl[i]--) fx.wreckFire(v.x, v.y + 1.8, v.z); }
      }
    }
  }
}
function hash01(a, b) { const v = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453; return v - Math.floor(v); }
// The dogfight over the edge (shared/dogfight.js): a fighter of each side turning circles round the other out past the
// north or south edge - vapour off its wingtips in the hard turns, the one behind firing tracer in bursts, the chatter
// of its guns as late as sound takes - until one is shot down (a burst on it, fire and black smoke as it falls rolling,
// a fireball where it hits and its wreck burning a while on the horizon) or both break off. Whether a side gets its
// kill follows the score (goesOn kind 14). From the map, the seed and the server's clock, so every client sees the same
const dog = { F: null, n: -1, P: null, K: null, prev: null, o: [{}, {}], fire: [false, false], trail: [0, 0], tr: [0, 0], vap: [0, 0], v: [0, 0, 0] };
const DOG_TRACER = [[12, 5, 1.4], [3, 11, 3.5]];
function drawDogfight(eye, dt) {
  const F = dog.F;
  if (!F || showOff('dogfight')) return;
  const D = DOGFIGHT, t = window.BF?.dogfightT ?? (G.renderTick ?? net.serverTick?.() ?? 0) / TICK_RATE, prev = dog.prev;
  dog.prev = t;
  const live = prev !== null && t > prev && t - prev < 2 && !G.benchFreeze;
  const n = Math.floor(t / D.every), tau = t - fightStart(n);
  if (n !== dog.n) { dog.n = n; dog.P = fightPlan(F, n); dog.K = fightKill(F, dog.P, (team) => !!(window.BF?.dogfightGo || goesOn(14, team, n))); }
  const P = dog.P, K = dog.K, ptau = prev - fightStart(n);
  if (tau > D.entry + D.fight + D.exit + 1) return;
  if (K && live) {
    const th = D.entry + K.uHit, tc = D.entry + K.uCrash;
    if (ptau < th && th <= tau) {   // the hit: a burst on it
      const [x, y, z] = K.hit, d = Math.hypot(x - eye[0], y - eye[1], z - eye[2]);
      if (d < 2600) { fx.flakBurst(x, y, z); fx.cookOff(x, y - 1, z); }
    }
    if (ptau < tc && tc <= tau) {   // down: a fireball where it hits (a column of water at sea), its wreck burning on the horizon
      const [x, y, z] = K.crash;
      shellLands(x, y, z, eye, K.sea);
      if (!K.sea) horizon.list.push({ x, y, z, k: 0.4, acc: 0, fire: 0, warm: fx.clears || 0, until: G.time + 150, boost: 4, from: G.time });
    }
  }
  let near = null, nd = Infinity;
  for (const team of [0, 1]) {
    const o = jetIn(F, P, K, team, tau, dog.o[team]);
    if (!o) { dog.fire[team] = false; continue; }
    const d = Math.hypot(o.x - eye[0], o.y - eye[1], o.z - eye[2]);
    if (d > 3000) continue;
    if (d < nd && o.hit < 0) { nd = d; near = o; }
    const w = writerFor(o.x, o.y, o.z, 10);
    if (w) writeFighter(w, o, d < 300 ? 0 : d < 900 ? 1 : 2, AIRWAR.colors[team]);
    if (G.benchFreeze) continue;
    const sp = Math.hypot(o.vx, o.vy, o.vz) || 1, fx0 = o.vx / sp, fy0 = o.vy / sp, fz0 = o.vz / sp;
    if (o.hit >= 0) {   // falling: fire and black smoke streaming off it
      dog.trail[team] += dt * 30;
      for (; dog.trail[team] >= 1; dog.trail[team]--) { const b = Math.random() * dt; fx.jetTrail(o.x - o.vx * b, o.y - o.vy * b, o.z - o.vz * b); }
      continue;
    }
    if (Math.abs(o.roll) > 0.6 && d < 1800) {   // vapour off its wingtips in the hard turns
      dog.vap[team] += dt * 16;
      const rx = Math.cos(o.yaw), rz = -Math.sin(o.yaw), cr = Math.cos(o.roll) * 5, sr = Math.sin(o.roll) * 5;
      for (; dog.vap[team] >= 1; dog.vap[team]--) for (const s of [-1, 1]) fx.vapour(o.x + rx * cr * s, o.y - sr * s, o.z + rz * cr * s);
    }
    if (o.firing) {   // its guns: tracer at where the other will be, the chatter as late as sound takes
      if (!dog.fire[team] && d < 2800) { const pos = [o.x, o.y, o.z]; setTimeout(() => audio.chatter?.(pos, d, 10, 0.07), d / 343 * 1000); }
      dog.tr[team] += dt * 18;
      for (; dog.tr[team] >= 1; dog.tr[team]--) {
        const ax = o.at[0] - o.x, ay = o.at[1] - o.y, az = o.at[2] - o.z, al = Math.hypot(ax, ay, az) || 1, S = 800, j = 0.03;
        fx.tracerRound(o.x + fx0 * 7, o.y + fy0 * 7, o.z + fz0 * 7, (ax / al + (Math.random() - 0.5) * j) * S + o.vx, (ay / al + (Math.random() - 0.5) * j) * S + o.vy, (az / al + (Math.random() - 0.5) * j) * S + o.vz, DOG_TRACER[team]);
      }
    }
    dog.fire[team] = o.firing;
  }
  if (near && nd < 2600) {   // the nearer one's roar, shifted by how fast it closes on the listener
    const closing = (near.vx * (eye[0] - near.x) + near.vy * (eye[1] - near.y) + near.vz * (eye[2] - near.z)) / nd;
    dog.v[0] = near.x; dog.v[1] = near.y; dog.v[2] = near.z;
    audio.jetRoar?.('dogfight', dog.v, 343 / Math.max(120, 343 - closing), nd * 0.7, G.frame);
  }
}
// The convoy at sea (shared/seaconvoy.js; the archipelago): one side's freighters under escort steaming past far out,
// their wakes; now and then one torpedoed as it passes the map - a column of water and a fireball at its side, its boom
// as late as sound takes, burning as it loses its way, lists and settles, its boats pulling away, then its bow rising as
// it slides under - and the escorts' depth charges. Whether it's attacked follows the score (goesOn kind 15). From the
// map, the seed and the server's clock, so every client sees the same
const sea = { L: null, n: -1, P: null, prev: null, o: {}, b: {}, wake: [0, 0, 0, 0, 0], fire: 0, smoke: 0, warm: -1 };
const SC_HULLS = [[0.2, 0.12, 0.09], [0.12, 0.16, 0.2], [0.22, 0.2, 0.17]];
function drawSeaConvoy(eye, dt) {
  const L = sea.L;
  if (!L || showOff('seaconvoy')) return;
  const S = SEACONVOY, t = window.BF?.seaconvoyT ?? (G.renderTick ?? net.serverTick?.() ?? 0) / TICK_RATE, prev = sea.prev;
  sea.prev = t;
  const live = prev !== null && t > prev && t - prev < 2 && !G.benchFreeze;
  const n = Math.floor(t / S.every), tau = t - passStart(n), ptau = prev - passStart(n);
  if (n !== sea.n) { sea.n = n; sea.P = passPlan(L, n, (enemy) => !!(window.BF?.seaconvoyGo || goesOn(15, enemy, n))); }
  const P = sea.P, H = P.hit, o = sea.o;
  if (Math.abs(L.z - eye[2]) > 2600) return;
  if (H && live) {
    if (ptau < H.tau && H.tau <= tau) {   // the torpedo strikes: a column of water at its side, fire
      const q = shipOf(L, P, H.ship, H.tau + 0.01, o), x = q.x, z = q.z - L.side * 10, d = Math.hypot(x - eye[0], z - eye[2]);
      if (d < 2600) { fx.shellSplash(x, 0, z); fx.shellSplash(x + 8, 0, z); fx.shellBurst(x, 4, q.z); fx.cookOff(x, 8, q.z); }
      if (d < 3200) boomLater(x, 0, z, d, 'burst');
    }
    for (let i = 0; i < S.charges; i++) {   // the escorts' depth charges: a hump of white water and a dull boom
      const c = chargeOf(L, P, i);
      if (!(ptau < c.tau && c.tau <= tau)) continue;
      const d = Math.hypot(c.x - eye[0], c.z - eye[2]);
      if (d < 2600) fx.shellSplash(c.x, -1.5, c.z);
      if (d < 3000 && i % 2 === 0) boomLater(c.x, 0, c.z, d, 'burst', 1.3);
    }
  }
  const warm = sea.warm !== (fx.clears || 0) && !G.benchFreeze;
  if (warm) sea.warm = fx.clears || 0;
  const ws = G.env.windSpeed || 0, wx = Math.cos(G.env.windDir) * ws * 0.6, wz = Math.sin(G.env.windDir) * ws * 0.6;
  for (let k = 0; k < 5; k++) {
    const q = shipOf(L, P, k, tau, o);
    if (!q) continue;
    const d = Math.hypot(q.x - eye[0], q.z - eye[2]);
    if (d > 2400) continue;
    const lod = d < 400 ? 0 : d < 1000 ? 1 : 2, w = writerFor(q.x, 8, q.z, 72);
    if (w) {
      if (k < 3) writeFreighter(w, { x: q.x, y: q.y, z: q.z, yaw: q.yaw, trim: q.pitch, list: q.roll }, lod, SC_HULLS[k]);
      else writeWarship(w, { x: q.x, y: q.y - 0.3, z: q.z, yaw: q.yaw, roll: q.roll }, P.team, lod, [0, 0], [0, 0]);
    }
    if (G.benchFreeze || w !== dyn) continue;
    const hx = q.vx / S.speed, hz = q.vz / S.speed, half = k < 3 ? 64 : 58;
    if (q.hit < 0 || q.hit < S.coast) {   // its wake while it has way on
      sea.wake[k] += dt * 1.5 * Math.hypot(hx, hz);
      const nw = Math.floor(sea.wake[k]); sea.wake[k] -= nw;
      if (nw) fx.shipWake(q.x + hx * half, q.z + hz * half, q.x - hx * half, q.z - hz * half, -hz, hx, q.vx, q.vz, nw);
    }
    if (q.hit >= 0) {   // burning: flames along its deck, a column of black smoke, fiercest early on
      const k2 = Math.max(0.4, 1.4 - q.hit / 150) * (1 - Math.max(0, (q.lost - 0.85) / 0.15));
      if (warm && q.hit > 20) for (let j = 0; j < 40 * k2; j++) {
        if (fx.convoySmoke(q.x, 12, q.z, 1.5 * k2)) fx.hung(wx, 3.5, wz);
      }
      sea.smoke += dt * 2.2 * k2;
      for (; sea.smoke >= 1; sea.smoke--) fx.convoySmoke(q.x + (Math.random() - 0.5) * 60 * Math.cos(q.yaw), 10 + q.y, q.z, 1.5 * k2);
      if (d < 1800) { sea.fire += dt * 40 * k2; for (; sea.fire >= 1; sea.fire--) fx.houseFire(q.x + (Math.random() - 0.5) * 70 * Math.sin(-q.yaw) * -1, 8 + q.y, q.z, 5); }
    }
  }
  if (H && tau > H.tau) for (let j = 0; j < 2; j++) {   // its boats pulling away
    const b = boatOf(L, P, j, tau - H.tau, sea.b);
    if (!b) continue;
    const d = Math.hypot(b.x - eye[0], b.z - eye[2]), w = d < 1800 ? writerFor(b.x, 1, b.z, 6) : null;
    if (!w) continue;
    mat4.compose(skM, b.x, 0, b.z, b.yaw, 0, Math.sin(G.time * 1.3 + j) * 0.05, 1, 1, 1);
    w.box(skM, 0, 0.3, 0, 2.6, 1.2, 7.5, [0.95, 0.45, 0.1], MAT.PAINT, undefined, 0, 0, 0.3);
    w.box(skM, 0, 1.05, 0, 2.2, 0.5, 5.5, [0.88, 0.86, 0.8], MAT.CLOTH);
  }
}
const castle = { Q: null };
function drawCastle(eye) {
  const Q = castle.Q;
  if (!Q || showOff('castle')) return;
  const d = Math.hypot(Q.x - eye[0], Q.z - eye[2]);
  if (d > 1700) return;
  const w = writerFor(Q.x, Q.y, Q.z, 50);
  if (w) writeCastle(w, Q, d < 300 ? 0 : d < 700 ? 1 : 2, renderer.E.night > 0.35);
}
// The desert maps' solar power tower (shared/solar.js): its heliostats turned to the sun as it moves (worked out again
// each step of it: cachedDraw), its receiver glowing while the sun is up
const solar = { Q: null };
function drawSolar(eye) {
  const Q = solar.Q;
  if (!Q || showOff('solar')) return;
  const d = Math.hypot(Q.x - eye[0], Q.z - eye[2]);
  if (d > 1800) return;
  const sun = renderer.E.sun, glow = Math.max(0, Math.min(1, (sun[1] - 0.02) / 0.15)) * (1 - (G.env.rain || 0) * 0.6);
  const w = writerFor(Q.x, Q.y + 70, Q.z, 80);
  if (w) writeSolarTower(w, Q, d < 350 ? 0 : d < 800 ? 1 : 2, glow, renderer.E.night > 0.35 && (G.time % 2) < 0.6);
  const fw = writerFor(Q.x, Q.y + 10, Q.z, SOLAR.r1 + 10);
  if (!fw) return;
  // the sun in steps of ~0.03 rad (each a re-cast of the cached shadow map, every ~7 s of a 24-minute day; at 0.01 it
  // had been every ~2 s. A mirror turned 0.015 rad off its aim is no difference anyone sees from the fight)
  const near = d < 500 ? 260 : 0, key = `${Math.round(Math.atan2(sun[0], sun[2]) * 33)}|${Math.round(sun[1] * 33)}|${near ? eyeCell(eye) : '-'}|${fw === dyn ? 'd' : 's'}`;
  cachedDraw('solar', key, fw, (ww) => writeSolarField(ww, Q, sun, eye, near), fw === dyn);
}
// The archipelago's container port (shared/port.js): the yard, its stacks and the ship worked out once a level of
// detail (cachedDraw), the cranes' spreaders working on the server's clock
const port = { Q: null };
function drawPort(eye) {
  const Q = port.Q;
  if (!Q || showOff('port')) return;
  const mx = Q.x + Q.side * PORT.D / 2, d = Math.hypot(mx - eye[0], eye[2]);
  if (d > 1700) return;
  const lod = d < 350 ? 0 : d < 800 ? 1 : 2;
  const w = writerFor(mx, 20, 0, PORT.L / 2 + 30);
  if (!w) return;
  cachedDraw('port', `${lod}${w === dyn ? 'd' : 's'}`, w, (ww) => writePortYard(ww, Q, lod), w === dyn);   // (still: ~1,900 containers culled to the view and in the cached shadow, not copied whole every frame)
  const t = window.BF?.portT ?? (G.renderTick ?? net.serverTick?.() ?? 0) / TICK_RATE;
  writePortCranes(w, Q, lod, t, renderer.E.night > 0.35 && (G.time % 2) < 0.6);
}
// The railway viaduct past the skirt (shared/railway.js): its spans in 100 m stretches culled to the view, and the
// freight train crossing it on the server's clock (every client sees it in the same place), its rumble
const rail = { Q: null, T: { cars: [] } };
function drawRailway(eye) {
  const Q = rail.Q;
  if (!Q || showOff('railway')) return;
  const dx = Math.abs(Q.x - eye[0]);
  if (dx > 1700) return;
  // the track lies between parapets 1.1 m high, 3.1 m out from its middle: hidden from anywhere under one in five up from them (13,000 triangles
  // of rails and sleepers in a view of it, seen by nobody on the ground)
  const R = RAILWAY, per = 4, n = Q.spans.length, track = eye[1] - Q.y - 1.1 > 0.2 * (dx - 3.1);
  for (let i = 0; i < n; i += per) {
    const zc = (Q.spans[i].z + Q.spans[Math.min(n, i + per) - 1].z) / 2, d = Math.hypot(dx, zc - eye[2]);
    if (d > 1600) continue;
    const w = writerFor(Q.x, Q.y - 20, zc, 60);
    if (w) writeViaduct(w, Q, i, Math.min(n, i + per), d < 300 ? 0 : d < 750 ? 1 : 2, track);
  }
  const t = window.BF?.trainT ?? (G.renderTick ?? net.serverTick?.() ?? 0) / TICK_RATE, T = trainAt(t, map.seed ?? 0, rail.T);
  if (!T) return;
  const mid = T.cars[Math.floor(T.cars.length / 2)].z, d = Math.hypot(dx, mid - eye[2], Q.y - eye[1]);
  if (d > 1600) return;
  const w = writerFor(Q.x, Q.y + 2, mid, (R.loco + R.cars * R.car) / 2 + 4);
  if (w) writeTrain(w, Q, T, d < 300 ? 0 : d < 750 ? 1 : 2);
  if (d < 1100) audio.train?.([Q.x, Q.y, T.z - T.dir * 30], d, G.frame);
}
// The airship (shared/airship.js): circling its oval on the server's clock, so every client sees it in the same place; its
// propellers turning, its navigation lights at night, its engines' drone heard faint and far
const airship = { C: null, o: {}, spin: 0 };
function drawAirship(eye, dt) {
  const C = airship.C;
  if (!C || showOff('airship')) return;
  const t = window.BF?.airshipT ?? (G.renderTick ?? net.serverTick?.() ?? 0) / TICK_RATE, o = airshipAt(C, t, airship.o);
  const d = Math.hypot(o.x - eye[0], o.y - eye[1], o.z - eye[2]);
  if (d > 1800) return;
  airship.spin = (airship.spin + dt * 14) % (Math.PI * 2);
  const w = writerFor(o.x, o.y, o.z, 60);
  if (w) writeAirship(w, o, d < 250 ? 0 : d < 700 ? 1 : 2, airship.spin, renderer.E.night > 0.35);
  if (d < 1300) audio.plane?.('airship', [o.x, o.y - 10, o.z], 0.78, d, G.frame, 0.3);
}
// The archipelago's freighter run aground (shared/freighter.js): rust and a little swell breaking along its seaward side
const wreckShip = { Q: null, acc: 0 };
function drawFreighter(eye, dt) {
  const Q = wreckShip.Q;
  if (!Q || showOff('freighter')) return;
  const d = Math.hypot(Q.x - eye[0], Q.z - eye[2]);
  if (d > 1700) return;
  const w = writerFor(Q.x, 8, Q.z, 72);
  if (w) writeFreighter(w, Q, d < 350 ? 0 : d < 800 ? 1 : 2);
  if (w === dyn && d < 1100 && !G.benchFreeze) {   // (the swell breaking on it)
    Q.acc = (Q.acc || 0) + dt * 3;
    for (; Q.acc >= 1; Q.acc--) { const u = (Math.random() - 0.5) * 120, c = Math.cos(Q.yaw), s = Math.sin(Q.yaw); fx.catSteam(Q.x + s * u + c * 10.5 * Math.sign(Q.list || 1), 0.2, Q.z + c * u - s * 10.5 * Math.sign(Q.list || 1)); }
  }
}
// The alpine maps' radio telescope (shared/telescope.js): slewing from target to target on the server's clock, so every
// client sees it pointing the same way; its lamps blinking at night
const scope = { S: null };
function drawTelescope(eye) {
  const S = scope.S;
  if (!S || showOff('telescope')) return;
  const d = Math.hypot(S.x - eye[0], S.z - eye[2]);
  if (d > 1700) return;
  const w = writerFor(S.x, S.y + 30, S.z, 32);
  if (!w) return;
  const t = window.BF?.telescopeT ?? (G.renderTick ?? net.serverTick?.() ?? 0) / TICK_RATE, p = pointing(t);
  writeTelescope(w, S, d < 300 ? 0 : d < 700 ? 1 : 2, p.az, p.el, renderer.E.night > 0.35 && (G.time % 2) < 0.6);
}
// The wind farms on the horizon (shared/turbines.js): the nacelles easing round to face the wind, the rotors turning
// with it (stopped in a calm, a little apart from each other), their red lamps blinking at night
const farm = { list: [], yaw: null, spin: 0, rate: 0 };
function drawTurbines(eye, dt) {
  if (!farm.list.length || showOff('turbines')) return;
  const ws = G.env.windSpeed || 0, wd = G.env.windDir || 0;
  const want = Math.atan2(Math.cos(wd), Math.sin(wd));   // (the hub upwind: the wind's travel is (cos, sin) of its direction)
  farm.yaw = farm.yaw === null ? want : lerpAngle(farm.yaw, want, Math.min(1, dt * 0.05));
  const rpm = ws < 2.5 ? 0 : Math.min(15, 4 + ws * 1.1);   // (cut in at 2.5 m/s, rated at ~10)
  farm.rate += (rpm * Math.PI / 30 - farm.rate) * Math.min(1, dt * 0.2);
  if (!G.benchFreeze) farm.spin = (farm.spin + farm.rate * dt) % (Math.PI * 2);
  const night = renderer.E.night > 0.35, lamp = night ? (G.time % 2) < 0.6 : false;
  farm.i = 0;
  for (const t of farm.list) {
    const d = Math.hypot(t.x - eye[0], t.z - eye[2]), i = farm.i++;
    if (d > 1700) continue;
    const w = writerFor(t.x, (t.sea ? TURBINES.deck : t.y) + TURBINES.hub, t.z, TURBINES.R + 6);
    if (!w) continue;
    const lod = d < 250 ? 0 : d < 600 ? 1 : 2;
    cachedDraw('turbine' + i, `${lod}|${w === dyn ? 'd' : 's'}`, w, (ww) => writeTurbine(ww, t, lod, null), w === dyn);   // (the tower and its pile kept, still)
    writeTurbineHead(w, t, lod, farm.yaw + t.phase * 0.08, farm.spin + t.phase, lamp);   // (the head turning with the wind, the rotor with it)
  }
}
// The crashed airliner (shared/wreck.js): its pieces, and smoke still curling off the forward section's torn end now and then
const wreck = { acc: 0 };
function drawWreck(eye, dt) {
  const W = map.wreck;
  if (!W || showOff('wreck')) return;
  const mx = W.x + W.c * 28, mz = W.z - W.s * 28, d = Math.hypot(mx - eye[0], mz - eye[2]);
  if (d > 900) return;
  const w = writerFor(mx, (W.y.aft || 0) + 3, mz, 40);
  if (w) {   // (each piece at its own level: the wreck is 56 m long)
    const k = structK(), L = WRECK_MIDS.map(([u, v]) => structLod(W.x + W.c * u + W.s * v, W.z - W.s * u + W.c * v, eye, k));
    cachedDraw('wreck', `${L.join('')}|${w === dyn ? 'd' : 's'}`, w, (ww) => writeWreck(ww, W, L), w === dyn);
  }
  if (w === dyn && d < 500 && !G.benchFreeze) {
    wreck.acc += dt * 0.8;
    const ws = G.env.windSpeed || 0, wx = Math.cos(G.env.windDir) * ws, wz = Math.sin(G.env.windDir) * ws;
    for (; wreck.acc >= 1; wreck.acc--) {   // (a thin wisp off the engine and the forward section's torn end)
      const [u, v] = Math.random() < 0.5 ? WRECK.engine : [WRECK.fwd[0] + 0.5, WRECK.fwd[2]];
      const x = W.x + W.c * u + W.s * v, z = W.z - W.s * u + W.c * v;
      fx.vent(x, (u === WRECK.engine[0] ? W.y.engine + 2 : W.y.fwd + 2.5), z, wx, wz, true);
    }
  }
}
// The desert maps' rocket launch site (shared/rocket.js): boil-off venting from the rocket while it stands; as a round
// ends (launchRocket) ignition, the hold-down's release and the climb away downrange - the flame and its light, smoke
// billowing out of the flame trench and round the pad, the trail behind it, the roar arriving as late as sound takes
const rocket = { Q: null, t0: null, acc: 0, trail: 0, heard: false, light: null };
function launchRocket(delay = ROCKET.ignite) {   // (t0: when it's released, ROCKET.hold after ignition)
  if (!rocket.Q || rocket.t0 !== null) return;
  rocket.t0 = G.time + delay + ROCKET.hold; rocket.heard = false;
}
// may scenery take an engine voice? (audio.engine has 8, the players' vehicles' too: scenery takes one only while 3 stay
// free - a medevac, landing craft and supply column had taken three of them from the fight)
function sceneEngine(key) { return !audio.engines || audio.engines.has(key) || audio.engines.size < 5; }
function drawRocket(eye, dt) {
  const Q = rocket.Q;
  rocket.light = null;
  if (!Q || showOff('rocket')) return;
  const t = window.BF?.rocketT ?? (rocket.t0 === null ? null : G.time - rocket.t0);
  const d = Math.hypot(Q.x - eye[0], Q.z - eye[2]);
  if (d > 1800 && t === null) return;
  const flick = 0.5 + 0.5 * Math.sin(G.time * 31.7) * Math.sin(G.time * 17.3 + 0.7);
  const w = writerFor(Q.x, 60, Q.z, t !== null && t > 0 ? 6000 : 140);   // (in flight: wherever it's got to)
  const R = ROCKET, [dx, dz] = Q.down;
  const lod = d < 350 ? 0 : d < 800 ? 1 : 2, lit = renderer.E.night > 0.35, blink = (G.time % 1.6) < 0.5;
  let out = null;
  if (w && t === null) {   // (standing: the site and its rocket drawn once and kept, still; only the lamps blink)
    cachedDraw('rocketsite', `${lod}|${lit}|${w === dyn ? 'd' : 's'}`, w, (ww) => writeRocket(ww, Q, lod, lit, false, null, 1), w === dyn);
    if (blink) writeRocketLamps(w, Q);
  } else if (w) out = writeRocket(w, Q, lod, lit, blink, t, flick);
  if (G.benchFreeze) return;
  const ws = G.env.windSpeed || 0, wx = Math.cos(G.env.windDir) * ws, wz = Math.sin(G.env.windDir) * ws, [x0, y0, z0] = Q.deck;
  if (t === null || t < -R.hold) {   // standing: boil-off off the upper stage's vent, drifting downwind
    if (d < 1200) { rocket.acc += dt * 2.5; for (; rocket.acc >= 1; rocket.acc--) fx.vent(x0 + 1.9, y0 + 45 + Math.random() * 8, z0, wx, wz); }
    return;
  }
  if (!rocket.heard) { rocket.heard = true; audio.rocketLaunch?.([x0, y0, z0], d); }
  if (t > R.gone) return;
  const L = out && t > 0 ? out : null, n = out ? out.nozzle : [x0, y0, z0];
  // the light of the flame, on the pad and the ground round it
  if (out) rocket.light = { x: n[0], y: n[1] - 6, z: n[2], r: 160 + Math.min(200, out.up), cr: 1, cg: 0.72, cb: 0.4, i: 6 * (0.85 + 0.15 * flick) * Math.min(1, (t + R.hold) / 0.8), keep: true };
  // the exhaust: in the first seconds down the trench and out of its mouth, then round the pad, then a trail behind -
  // laid only while the rocket is within the far plane (it leaves it ~25 s up; laid on to R.gone, ~2,700 puffs a
  // round had gone up out of anyone's sight); nothing left to lay once it's past and the pad's smoke is done
  const trailSeen = Math.hypot(n[0] - eye[0], n[1] - eye[1], n[2] - eye[2]) < 1450;
  if (!trailSeen && t >= 8) return;
  rocket.trail += dt * (t < 6 ? 40 : 22);
  for (; rocket.trail >= 1; rocket.trail--) {
    if (t < 8) {
      const mouth = R.trench + Math.random() * 10, s = (Math.random() - 0.5) * 2;
      fx.launchSmoke(x0 + dx * mouth + -dz * s * 6, y0 - R.deck + 2, z0 + dz * mouth + dx * s * 6, dx * 26 + -dz * s * 6, 6, dz * 26 + dx * s * 6, 1);   // (out of the trench's mouth, downrange)
      if (Math.random() < 0.5) { const a = Math.random() * Math.PI * 2; fx.launchSmoke(x0 + Math.cos(a) * 16, y0 - 4, z0 + Math.sin(a) * 16, Math.cos(a) * 9, 3, Math.sin(a) * 9, 0.8); }   // (rolling off the pad all round)
    }
    if (L && L.up > 6 && trailSeen) fx.launchTrail(n[0], n[1], n[2], -out.dir[0] * 30, -out.dir[1] * 30, -out.dir[2] * 30, wx, wz, Math.min(1, L.up / 300));
  }
}
function drawChutes(dt) {
  for (const [id, r] of G.remote) {
    if (id === G.myId || !r.alive || !r.chute || r.veh >= 0) continue;
    r.chuteYaw = lerpAngle(r.chuteYaw ?? r.yaw, r.yaw, Math.min(1, dt * 1.2));
    drawCanopy(r.x, r.y, r.z, r.chuteYaw, G.time - (r.chuteAt || 0), r.team ?? 0, chutePull(r.yawDraw ?? r.yaw, r.chuteYaw, r.y - (map ? map.heightAt(r.x, r.z) : 0)));
    chuteSeen(id, r.x, r.y, r.z, r.chuteYaw, G.time - (r.chuteAt || 0), r.team ?? 0);
  }
  const s = G.pred;
  if (G.inGame && G.alive && s.alive && s.chute === 2 && s.veh < 0) {
    G.chuteYaw = lerpAngle(G.chuteYaw ?? input.yaw, input.yaw, Math.min(1, dt * 1.2));
    // where the camera has us (infantryEye: between the last two ticks, plus the error being absorbed), not the
    // predicted tick itself: falling at 5-24 m/s, the tick's own position put the canopy a different fraction of a
    // tick off the eye every frame, and the lines and handles in view shook
    const a = clamp(G.acc / DT, 0, 1), p = G.prev;
    const cy0 = lerp(p.y, s.y, a) + G.visOff[1], cx0 = lerp(p.x, s.x, a) + G.visOff[0], cz0 = lerp(p.z, s.z, a) + G.visOff[2];
    drawCanopy(cx0, cy0, cz0, G.chuteYaw, G.time - (G.chuteAt ?? -9), G.team, chutePull(input.yaw, G.chuteYaw, cy0 - (map ? map.heightAt(cx0, cz0) : 0)));
    chuteSeen('me', cx0, cy0, cz0, G.chuteYaw, G.time - (G.chuteAt ?? -9), G.team);
  }
  drawChutesDown();
  for (const d of window.BF?.debugSoldiers || []) if (d.chute && !(d.dead > 0)) {   // (dev: a debug soldier under one - the model lab's reel; chuteYaw its canopy's heading, chuteAt when it opened)
    drawCanopy(d.x, d.y, d.z, d.chuteYaw ?? d.yaw ?? 0, d.chuteAt === undefined ? 99 : G.time - d.chuteAt, d.team || 0, chutePull(d.yaw ?? 0, d.chuteYaw ?? d.yaw ?? 0, d.y - (map ? map.heightAt(d.x, d.z) : 0)));
  }
  for (const d of window.BF?.debugChutes || []) {   // (dev: BF.debugChutes = [{ x, y, z, yaw, team, at }] - at: G.time it opened, else open; age, pull, down: held at that)
    if (d.at === undefined) d.at = -99;
    drawCanopy(d.x, d.y, d.z, d.yaw || 0, d.age ?? (d.at < 0 ? 99 : G.time - d.at), d.team || 0, d.pull ?? chutePull(d.look ?? d.yaw ?? 0, d.yaw || 0, d.y - (map ? map.heightAt(d.x, d.z) : 0)), d.down ?? -1);
  }
}
// the steering toggles' pull (m, [left, right]): the one on the side he's turning to (the canopy follows where he
// looks, chuteYaw after yaw), and both as he flares over the last few metres (agl: his height over the ground)
const CH_PULL = { turn: 0.5, most: 0.32, flare: 5, flareMost: 0.42 }, chPull = [0, 0], CH_NONE = [0, 0];
function chutePull(yaw, chuteYaw, agl, out = chPull) {
  const d = wrapAngle(yaw - chuteYaw), f = clamp(1 - (agl - 1) / CH_PULL.flare, 0, 1) * CH_PULL.flareMost;
  out[0] = Math.min(0.5, clamp(d / CH_PULL.turn, 0, 1) * CH_PULL.most + f); out[1] = Math.min(0.5, clamp(-d / CH_PULL.turn, 0, 1) * CH_PULL.most + f);
  return out;
}
// The canopy itself (canopy.js) of whoever hangs under it at x, y, z (their feet). o: down, s since they touched down (it falls over)
const CH = {};
function drawCanopy(x, y, z, yaw, age, team, pull = CH_NONE, down = -1) {
  const cam = renderer.camPos, fov = G.camFov || 1.36, d = cam ? Math.hypot(x - cam[0], y + 4 - cam[1], z - cam[2]) * Math.tan(fov / 2) / 0.81 : 0;   // (through a scope: as near as it looks)
  CH.x = x; CH.y = y; CH.z = z; CH.yaw = yaw; CH.age = age; CH.team = team; CH.pull = pull; CH.d = d * (1 + cpu.level * 0.15); CH.px = d * 1.62 / (renderer.h || 1080); CH.down = down; CH.ground = down >= 0 && map ? chuteGround : null;
  CH.deck = down >= 0 && map && y - map.heightAt(x, z) > 0.8 ? y : 0;   // (come down on a roof or a deck: it settles level with him there; in water, on the water)
  const w = writerFor(x, y + 3, z, 9);
  if (w) writeCanopy(w, CH);
}
const chuteGround = (x, z) => Math.max(CH.deck, map.heightAt(x, z));
// those let go of as their soldiers touched down: over behind them and gathered in (`seen`: who hung under one a moment ago, by id)
const chutesDown = [], chutesSeen = new Map();
function chuteSeen(id, x, y, z, yaw, age, team) {
  let q = chutesSeen.get(id); if (!q) chutesSeen.set(id, q = {});
  q.x = x; q.y = y; q.z = z; q.yaw = yaw; q.age = age; q.team = team; q.at = G.time;
}
function drawChutesDown() {
  for (const [id, q] of chutesSeen) if (q.at !== G.time) {   // (not under it this frame)
    chutesSeen.delete(id);
    if (G.time - q.at < 0.4 && q.age > 0.6 && map && q.y - map.heightAt(q.x, q.z) < 12) { q.t0 = q.at; chutesDown.push(q); if (chutesDown.length > (cpu.level >= 3 ? 3 : 8)) chutesDown.shift(); }
  }
  for (let i = chutesDown.length - 1; i >= 0; i--) {
    const q = chutesDown[i], t = G.time - q.t0;
    if (t > CANOPY_DOWN || t < 0) { chutesDown.splice(i, 1); continue; }
    drawCanopy(q.x, q.y, q.z, q.yaw, q.age + t, q.team, CH_NONE, t);
  }
}
// the soldiers as they were at the replay's moment (drawn in place of the live ones), and us
const kcSelfArgs = {};
function drawKillcamSoldiers(kc, eye) {
  let i = 0; while (i < kcRing.length - 1 && kcRing[i + 1].tick <= kc.R) i++;
  const frame = kcRing[i];
  if (frame) for (const q of frame.list) {
    if (q.veh >= 0) continue;
    const a = kcAt(kcRing, kc.R, q.id, kcOut.get(q.id) || (kcOut.set(q.id, {}), kcOut.get(q.id)));
    if (!a) continue;
    a.dead = a.alive ? 0 : 1; a.seated = false; a.far = Math.hypot(a.x - eye[0], a.z - eye[2]) > 55;
    drawSoldier(a, 'kc' + q.id);
  }
  const me = kcAt(kcSelf, kc.R, null, kcSelfArgs);
  if (me && me.veh < 0) {
    me.id = G.myId; me.dead = kc.R >= kc.K ? Math.min(1, (kc.R - kc.K) / (0.15 * TICK_RATE)) : 0; me.alive = me.dead ? 0 : 1; me.seated = false; me.far = false;
    me.fallVar = 0;
    drawSoldier(me, 'kcself');
  }
}
const DEATH_EXTRA = 0.7;   // s: how much longer the first-person collapse takes (the whole death cam shifts by this)
function onSelfDeath() {
  G.deathCam = 0.0001; note('death');
  const ds = G.pred;
  G.deathPos = [ds.x, ds.z]; G.deathTick = net.serverTick();
  hud.selectedSpawn = hud.nearestSpawn({ ...G, map }, G.deathPos);   // default: the closest base to where you fell
  G.death = { x: ds.x, y: ds.y, z: ds.z, yaw: input.yaw, pitch: input.pitch, yaw0: input.yaw, side: Math.random() < 0.5 ? -1 : 1 }; G.deathView = null;
  // killed in a vehicle: no fall, jolt or roll; the kill cam starts from the vehicle view
  if (ds.veh >= 0 && G.camEye) Object.assign(G.death, { inVeh: true, eye: G.camEye.slice(), cyaw: G.camYawPrev ?? input.yaw, cpitch: G.camPitchPrev ?? input.pitch });
  if (G.death.inVeh) { G.death.yaw = G.death.cyaw; G.death.pitch = G.death.cpitch; }
  if (!G.death.inVeh) G.shake = Math.min(1, G.shake + 0.6);
  G.aberr = Math.min(1, G.aberr + 0.8); G.damageFx = 1;
  G.alive = false; G.outUntil = 0;
  input.inVehicle = false;
  input.adsLatch = false;
  // the mouse stays captured through the death cam and the deploy screen (the game's pointer works the deploy map),
  // so respawning needs no new capture: Safari would show its "pointer is hidden" banner for each one
  const death = G.death;
  G.kc = null; G.kcTried = false;
  setTimeout(() => { if (G.death === death && !G.pred.alive && G.inGame && !G.kc) hud.showDeploy(true); }, ((G.killer >= 0 && G.killer !== G.myId) || G.killFocus ? 4000 : 2400) + DEATH_EXTRA * 1000);   // as the death cam reaches the overview
}

// ---------------- events ----------------
function onEvents(r) {
  const tick = r.u32(), n = r.u16();
  for (let i = 0; i < n; i++) {
    const type = r.u8();
    switch (type) {
      case E.SHOT:
      case E.VFIRE: {
        const source = type === E.SHOT ? { id: r.u8() } : { veh: r.u8(), seat: r.u8() };
        const wb = r.u8(), x = r.pos(), y = r.pos(), z = r.pos(), hit = r.u8();
        const pellet = type === E.SHOT && wb >= 0x80, w = type === E.SHOT ? wb & 0x7f : wb;   // (bit 7: a shotgun's pellet after the first - its impact alone)
        G.events.push({ tick, type, ...source, w, pellet, x, y, z, kind: hit & 7, surface: hit >> 3,
          nx: r.i8() / 127, ny: r.i8() / 127, nz: r.i8() / 127 });
        break;
      }
      case E.KILL: {
        const k = r.u8(), v = r.u8(), w = r.u8(), head = r.u8();
        const killer = G.roster.get(k), victim = G.roster.get(v);
        const vrp = v !== G.myId && G.remote.get(v);
        if (vrp) vrp.fallVar = deathFall(vrp, k, v, w, head);
        if (victim) hud.killfeed(killer && k !== v ? killer : null, victim, w, head, G.myId);
        if (k === G.myId && v !== G.myId) killConfirmed(victim, head);
        if (v === G.myId) {
          G.streak = 0; G.killer = k; G.killTick = tick; G.killW = w; G.killHead = head;
          const kr = G.remote.get(k), me = G.pred;
          G.killFocus = w === KW.MAST ? mastFocus(me) : null;   // crushed by a mast: the death cam looks at the mast
          if (G.killFocus) hud.deathCard({ name: 'MAST', team: -1, weapon: killer && k !== v ? `brought down by ${killer.name}` : '', head: 0, dist: null });
          else if (w === KW.BOUNDS) hud.deathCard({ name: 'DESERTED', team: -1, weapon: 'out of the combat area too long', head: 0, dist: null });
          else hud.deathCard(killer && k !== v ? { name: killer.name, team: killer.team, weapon: KW_NAMES[w] || '', kw: w, head, dist: kr ? Math.hypot(kr.x - me.x, kr.y - me.y, kr.z - me.z) : null } : { self: true });
        }
        if (victim && victim.team === G.team && v !== G.myId && killer && killer.team !== G.team) {
          const vr = G.remote.get(v), near = vr && Math.hypot(vr.x - G.pred.x, vr.z - G.pred.z) < 60;
          if (near || victim.squad === G.squad) say('man_down', v ^ 1);
        }
        G.events.push({ tick, type, k, v, w });
        break;
      }
      case E.HIT: { const victim = r.u8(), dmg = r.u8(), f = r.u8(); faceEvent(victim, 'hit', f & 1 ? 1 : Math.min(1, 0.5 + dmg / 60)); hud.hitmarker(f & 1, f & 2, BLAST_KW.has(f >> 2), dmg); audio.hit(f & 1, f & 2); break; }
      case E.VHIT: { const vt = G.vehicles.get(r.u8())?.type, dmg = r.u16(), dead = r.u8(); hud.hitmarker(false, dead); hud.vehicleHit(dmg); audio.vehicleHit(!!VDEF[vt]?.armour, dmg <= 1, dead); if (dead) hud.notice(`${VDEF[vt]?.fixed ? VDEF[vt].name : 'VEHICLE'} DESTROYED  +300`, '#f2c14e', 2.5, 2); break; }   // (an emplacement by its name: HMG NEST, TOW LAUNCHER - not a vehicle)
      case E.DAMAGE: {
        const a = r.u8(), dmg = r.u8(), x = r.pos(), z = r.pos(), kind = r.u8();
        // any damage flashes the screen's edges red, a wire cut as much as a bullet; bullets and blasts also jolt
        // the view a little (wire, falls and the like don't)
        G.damageFx = Math.min(1, G.damageFx + Math.max(0.45, dmg / 50));
        const blast = BLAST_KW.has(kind);
        if (blast || isGunKW(kind)) G.shake = Math.min(1.2, G.shake + Math.min(0.4, (blast ? 0.18 : 0.08) + dmg / 150));
        const origin = G.predVeh || G.pred;
        const angle = a === G.myId || a === 255 ? null : Math.atan2(origin.x - x, origin.z - z);
        if (angle !== null) hud.damageFrom(angle, dmg, blast);
        if (blast || isGunKW(kind) || kind === KW.KNIFE) viewKick(origin.x - x, origin.z - z, dmg, blast, !!G.predVeh);
        audio.hurt(angle, !!VDEF[G.predVeh?.type]?.armour);
        if (angle !== null && (blast || isGunKW(kind)) && G.alive) say('taking_fire', G.myId);
        break;
      }
      case E.EXPLODE: {
        const e = { tick, type, t: r.u8(), x: r.pos(), y: r.pos(), z: r.pos(), cr: r.u8() / 20, cd: r.u8() / 100 };
        recentBlasts[blastNext] = { x: e.x, z: e.z, at: G.time }; blastNext = (blastNext + 1) % recentBlasts.length;
        if (G.strike) (G.raid ||= { blasts: 0, blocks: 0 }).blasts++;
        // terrain deformation is physics: apply immediately, in server order
        if (e.cr > 0 && map) { e.rect = deformCrater(map, e.x, e.z, e.cr, e.cd); noteCrater(e.x, e.z, e.cr); }
        G.events.push(e);
        break;
      }
      case E.DESTROY: {
        const cnt = r.u16(), ids = [], fell = new Set();
        for (let j = 0; j < cnt; j++) { const raw = r.u16(), id = raw & 0x7fff; ids.push(id); if (raw & 0x8000) fell.add(id); if (map) map.alive[id] = 0; }
        if (G.strike) (G.raid ||= { blasts: 0, blocks: 0 }).blocks += cnt;
        G.events.push({ tick, type, ids, fell });
        break;
      }
      case E.RESTORE: {   // a cut piece of the railway's track mended (shared/train.js): the train's way is open again at once, the track shown whole on the timeline
        const id = r.u16();
        if (map) map.alive[id] = 1;
        G.events.push({ tick, type, id });
        break;
      }
      case E.MEND: G.mend = { k: r.u8() / 100, t: G.time }; break;
      case E.SLING: G.events.push({ tick, type, heli: r.u8(), load: r.u8(), kind: r.u8() }); break;   // a load hooked (1), let go (0) or lost (2): shared/sling.js   // (to us: how far our work on a cut has got, ownRepair)
      case E.DOOR: {   // collision follows at once, and the leaf starts to swing
        const di = r.u16(), how = r.u8(), open = how > 0, d = map?.doors[di];   // (1: into the house, 2: out of it)
        if (d) { setDoor(map, d, open, how === 2 ? -1 : 1); audio.door(doorMid(d), open); }
        break;
      }
      case E.BOUNDS: {   // past the combat area's line: the seconds the server gives to come back (255: back in, or over)
        const t = r.u8();
        G.outUntil = t === 255 ? 0 : performance.now() / 1000 + t / 10;
        if (t !== 255) { hud.notice('RETURN TO THE COMBAT AREA', '#ff4a3a', 2.5, 2); audio.hit?.(false, true); }
        break;
      }
      case E.AID: { const kind = r.u8(), by = r.u8(), n = r.u8(); onAid(kind, by, n); break; }   // help arriving (to us)
      case E.PASS: {   // a side's transport plane set out (shared/flyover.js: its path is the map's)
        const team = r.u8(), tick0 = r.u32();
        if (team < 2) {
          const was = G.passes[team];   // (its last plane, still climbing out: drawn till it's gone)
          if (was && was.tick0 !== tick0 && passAt(team, net.serverTick(), false, was)) G.passOut[team] = was;
          G.passes[team] = { tick0 };
        }
        // told in a line of text to those in the battle (ours: when its ramp opens; theirs: that it's coming); on the deploy
        // screen a cue, and the Airdrop flashes with its countdown (airdropWait)
        if (team < 2 && G.inGame && !net.spectate) {
          const n = passAt(team, net.serverTick(), true), lead = n && n.P.drop[1] > n.P.drop[0] ? Math.ceil(n.P.drop[0] - n.t) : 0;   // (a plane mustering sets out PASS.muster s on)
          if (G.alive) hud.chat(null, 0, team === G.team ? (lead ? `Transport inbound · airdrop in ${lead} s` : 'Transport inbound') : 'Enemy transport inbound');
          else if (team === G.team && lead) { audio.click(1300, 0.3); setTimeout(() => audio.click(1700, 0.3), 140); }
        }
        break;
      }
      case E.MEDAL: { const i = r.u8(); if (G.inGame && !net.spectate) hud.medal(i); break; }   // a medal earned (the toast plays its two notes: hud.onMedalShown)
      case E.SUMMARY: {   // our round in numbers, as it ends (the round-end card)
        G.summary = { score: r.u16(), kills: r.u16(), deaths: r.u16(), heads: r.u8(), bestLife: r.u8(), longest: r.u16(), revives: r.u8(), healed: r.u16(), repaired: r.u16(), captures: r.u8(), vehicles: r.u8(), resupplies: r.u8(), place: r.u8(), medals: r.u16(), sorties: r.u8(), bombsOn: r.u8(), downed: r.u8() };
        break;
      }
      case E.SPOT: {   // an enemy spotted by our team (SPOT): marked over its head and on the map
        const k = r.u8(), id = r.u8(), t = r.u8() / 10;
        if (k === 2) {   // a strike base's target, spotted for our bombers (game.js spotBase): marked on the HUD and in the bombsight
          const B = baseSpots(), fresh = !(B.until[id] > G.time);
          B.until[id] = G.time + t;
          if (fresh) hud.notice(`${(map.base?.targets?.[id]?.kind || 'target').toUpperCase()} MARKED FOR THE BOMBERS`, '#ff8a3d', 2, 1);
          break;
        }
        const o = k ? G.vehicles.get(id) : G.remote.get(id);
        if (o) {
          const fresh = !(o.spotted > G.time);
          o.spotted = Math.max(o.spotted || 0, t);
          if (fresh) say(!k ? 'enemy_spotted' : isHeli(o.type) ? 'enemy_heli' : VDEF[o.type]?.armour ? 'enemy_tank' : 'enemy_spotted', id * 7 + 1);   // (who saw it isn't sent: a teammate's voice)
        }
        break;
      }
      case E.KIT: {   // our first aid kits: the time to the next and how many are out (sent on a throw and when one goes)
        const t = r.u8(), out = r.u8(), threw = out > G.kit.out || t >= (GADGETS[settings.cls ?? 0]?.cooldown ?? KIT.cooldown) * 10 - 2;
        G.kit.readyAt = G.time + t / 10; G.kit.out = out;
        if (threw && t > 0) { G.kitThrowT = G.time; G.kitWhat = GADGETS[settings.cls ?? 0]?.what ?? 3; audio.throwSound(null); hintUsed('kit'); }
        break;
      }
      case E.BURN: {   // a tree or bush caught fire, or burnt out: on the interpolated timeline (the bolt that lit it is too)
        const what = r.u8(), i = r.u16(), dur = r.u8();
        G.events.push({ tick, type, kind: what & 1, i, dur, out: (what >> 1) === 2 });
        break;
      }
      case E.IGNITE: G.events.push({ tick, type, id: r.u16(), left: r.u8() / 10 }); break;   // a red barrel alight
      case E.LAMP: {   // a lamp's glass shot out: it goes dark, with a tinkle, on the interpolated timeline
        G.events.push({ tick, type, i: r.u16() });
        break;
      }
      case E.SHOVE: {   // a container a blast moved: its collider at once, the prop slides there over half a second
        const id = r.u16(), x0 = r.pos(), y0 = r.pos(), z0 = r.pos();
        if (map && map.boxes[id]) shoveProp(id, () => map.moveBox(id, x0, y0, z0));
        break;
      }
      case E.CARGO: {   // a container lifted, set down or shoved: its collider at once, the rest on the timeline
        const kind = r.u8(), id = r.u8(), box = r.u16(), at = kind ? readPlacement(r) : null, speed = kind ? r.u8() / 8 : 0;
        cargoEvent(kind, box, at);
        if (kind !== 2) G.events.push({ tick, type, kind, id, box, at, speed });
        break;
      }
      case E.TOPPLE: {   // collision follows at once; the fall itself plays on the interpolated timeline
        const ti = r.u8(), dir = r.u8(), phase = r.u8(), t = map?.towers[ti];
        if (t) { if (phase === 0) toppleTower(map, t, dir); else landTower(map, t); }
        G.events.push({ tick, type, ti, dir, phase });
        break;
      }
      case E.VDESTROY: {
        const vid = r.u8(), att = r.u8();
        const a = G.roster.get(att);
        G.events.push({ tick, type, vid });
        if (a) { const what = ['tank', 'jeep', 'helicopter', 'cable car', 'boat', 'IFV', 'AA gun', 'transport helicopter', 'HMG nest', 'TOW launcher'][G.vehicles.get(vid)?.type ?? 0] ?? 'vehicle';   // (VT order)
          hud.chat(null, 0, `${a.name} destroyed ${/^[AEIOU]/i.test(what) ? 'an' : 'a'} ${what}`); }
        break;
      }
      case E.BOTSKILL: {
        const v = r.u8(); r.u8();   // (who: always the server's commander now)
        hud.chat(null, -1, `Server set bot skill to ${botSkillName(v)} (${v}%)`);
        break;
      }
      case E.LIGHTNING: { const x = r.pos(), z = r.pos(), seed = r.u8(); onLightning(x, z, seed); break; }
      case E.REVIVE: {
        const m = r.u8(), v = r.u8(), medic = G.roster.get(m), vic = G.roster.get(v);
        if (v === G.myId) { G.revived = true; hud.deathCard(null); hud.notice(`REVIVED BY ${medic ? medic.name : 'A MEDIC'}`, '#8fd28a', 2.5, 2); }
        if (m === G.myId) { hintUsed('revive'); hud.notice(`REVIVED ${vic ? vic.name : 'TEAMMATE'}  +50`, '#8fd28a', 2, 2); audio.flagTone(true); }
        if (medic?.team === G.team && m !== G.myId) say('reviving', m);
        if (G.marks.get(v)?.kind === CALLOUT.REVIVE) G.marks.delete(v);
        const rp = G.remote.get(v); if (rp) { rp.deadAt = 0; rp.revivedAt = G.time; }
        const mp = G.remote.get(m); if (mp && m !== G.myId) { mp.throwAt = G.time; mp.throwWhat = 7; }   // (the medic down on a knee at the body: soldierAct)   // (revivedAt: drawSoldier has him get up off the ground)
        break;
      }
      case E.FLAG: {
        const fi = r.u8(), owner = r.i8();
        const f = map?.flags[fi];
        if (f) {
          if (owner === G.team) { hud.notice(`FLAG ${f.name} CAPTURED`, TEAM_CSS[G.team], 2.5, 3); audio.flagTone(true); say('flag_taken', fi * 3); }
          else if (owner >= 0) { hud.notice(`FLAG ${f.name} LOST`, TEAM_CSS[owner], 2.5, 3); audio.flagTone(false); say('flag_lost', fi * 3 + 1); }
          else hud.notice(`FLAG ${f.name} NEUTRALISED`, '#ddd', 1.6, 3);
        }
        break;
      }
      case E.HOLD: {   // the armoured train changed hands (shared/train.js)
        const line = r.u8(), owner = r.i8();
        if (G.holds[line]) G.holds[line].owner = owner;
        if (owner === G.team) { hud.notice('TRAIN CAPTURED', TEAM_CSS[G.team], 2.5, 3); audio.flagTone(true); say('flag_taken', 90 + line); }
        else if (owner >= 0) { hud.notice('TRAIN LOST', TEAM_CSS[owner], 2.5, 3); audio.flagTone(false); say('flag_lost', 91 + line); }
        else hud.notice('TRAIN NEUTRALISED', '#ddd', 1.6, 3);
        break;
      }
      case E.ROUND: { const ph = r.u8(), win = r.i8(); if (ph === 1) { G.winner = win; if (win !== 2 && !(win === G.team ? cues.won : cues.lost).play((music.off ? 0 : settings.music) * CUE_AT.end)) audio.flagTone(win === G.team); } break; }   // (the cue, or the old two notes while it isn't loaded)
      case E.CHAT: { const id = r.u8(), text = r.str(); const p = G.roster.get(id); hud.chat(id === 255 ? null : p?.name || '?', p?.team, text); break; }
      case E.THROW: {
        const id = r.u8(), what = r.u8(), thrower = G.roster.get(id);
        if (thrower?.team === G.team) { const line = { 2: 'grenade', 4: 'smoke_out', 5: 'mine_down' }[what]; if (line) say(line, id); }
        G.events.push({ tick, type, id, what });
        break;
      }
      case E.SMOKE: G.events.push({ tick, type, x: r.pos(), y: r.pos(), z: r.pos() }); break;   // a smoke grenade popped (its cloud: smokeScreens)
      case E.RESET: {
        if (map) { resetWorldState(); renderer.updateTerrain(null); }
        G.events.remove((e) => e.type === E.DESTROY || e.type === E.EXPLODE || e.type === E.RESTORE || e.type === E.IGNITE || e.type === E.CARGO);
        break;
      }
      default: console.warn('unknown event', type); return;
    }
  }
}

// an engineer's work: strokes a second, and what each stroke does (pos null: our own)
const TOOL_RATE = 1.4;
function workStroke(x, y, z, yaw, pos) {
  audio.toolClank(pos, pos ? 1 : 0.8);
  if (Math.random() < 0.45) fx.workSparks(x - Math.sin(yaw) * 0.55 + Math.cos(yaw) * 0.12, y + 0.65, z - Math.cos(yaw) * 0.55 - Math.sin(yaw) * 0.12, -Math.sin(yaw), -Math.cos(yaw));
}
// E.AID: someone helped us (or a teammate took our kit): a line above the health, and a sound
// a callout from our own team over the squad radio (voices.js): only in play, never on the title's view of the battle
function say(line, who) { if (G.inGame && !net.spectate && G.team >= 0 && voices.say(line, G.team, who)) faceEvent(who, 'talk', voices.lastSecs || 1); }
// faces (faces.js): the soldier a round struck at (x, y, z) winces; soldiers near a blast are startled
// (dx, dy, dz: the way the round went, when known: the body flinches along it - flinchBody)
function faceHitAt(x, y, z, k = 0.8, dx = 0, dy = 0, dz = 0) {
  let best = null, bd = 0.8;
  for (const p of G.remote.values()) { if (!p.alive) continue; const d = Math.hypot(p.x - x, p.z - z); if (d < bd && y > p.y - 0.2 && y < p.y + 2.1) { bd = d; best = p; } }
  if (best) { faceEvent(best.id, 'hit', k); flinchBody(best, x, z, dx || best.x - x, dz || best.z - z, k); hitMark(best, x, y, z, dx, dz, k); }
}
// where a round struck a soldier: a dark patch on the torso for the rest of that life (up to four, the skin shader's
// uMarks), placed in the character's rest frame - across from where it struck, front or back by the round's way,
// its height on the chest or belly - since a hit point on a moving limb can't be followed through the pose
function hitMark(p, x, y, z, dx, dz, k) {
  const fx = -Math.sin(p.yaw || 0), fz = -Math.cos(p.yaw || 0), rx = -fz, rz = fx;   // (forward; to his right)
  const ox = x - p.x, oz = z - p.z, side = ox * rx + oz * rz;
  const back = dx || dz ? (dx * fx + dz * fz > 0) : (ox * fx + oz * fz < 0);   // (a round going his way struck his back)
  const up = p.prone ? 0.25 : p.crouch ? 0.7 : 1;
  const m = p.marks || (p.marks = new Float32Array(16)), i = (p.markN || 0) % 4;
  m[i * 4] = clamp(side, -0.13, 0.13); m[i * 4 + 1] = clamp(0.95 + Math.max(0, y - p.y) / up * 0.3, 0.98, 1.42);
  m[i * 4 + 2] = back ? 0.12 : -0.12; m[i * 4 + 3] = clamp(0.55 + k * 0.45, 0, 1);
  p.markN = (p.markN || 0) + 1;
}
function faceBlast(x, y, z, reach = 14) {
  for (const p of G.remote.values()) {
    if (!p.alive) continue;
    const d = Math.hypot(p.x - x, p.y - y, p.z - z);
    if (d < reach) { faceEvent(p.id, d < 4 ? 'hit' : 'flinch', d < 4 ? 0.7 : 1 - d / reach); if (d < 9) flinchBody(p, x, z, p.x - x, p.z - z, Math.min(1, 1.3 - d / 9)); }
  }
}
// a round passing close (docs/polish-plan.md 1f): a soldier on foot it went by within NEAR_MISS m of the head,
// without hitting him, ducks for half a second - the trunk and head bowed, the head turned away from the side it
// passed, a little give at the knees (animate's duck); harder the closer. Visual only, as the flinch is
const NEAR_MISS = 1.6;
function nearMiss(m, e, shooter) {
  const dx = e.x - m[0], dy = e.y - m[1], dz = e.z - m[2], L2 = dx * dx + dy * dy + dz * dz;
  if (L2 < 1) return;
  for (const p of G.remote.values()) {
    if (!p.alive || p.veh >= 0 || p.id === shooter || p.id === G.myId) continue;
    const hy = p.y + (p.prone ? 0.35 : p.crouch ? 1.05 : 1.5);
    const t = ((p.x - m[0]) * dx + (hy - m[1]) * dy + (p.z - m[2]) * dz) / L2;
    if (t <= 0.02 || t >= 1.1) continue;   // (behind the muzzle, or it stopped well short of him)
    const cx = m[0] + dx * t - p.x, cy = m[1] + dy * t - hy, cz = m[2] + dz * t - p.z, d = Math.hypot(cx, cy, cz);
    if (d > NEAR_MISS || Math.hypot(e.x - p.x, e.y - hy, e.z - p.z) < 0.7) continue;   // (a hit is the flinch's)
    const k = Math.min(1, 1.25 - d / NEAR_MISS) * (p.ads ? 0.5 : 1);
    if (G.time - (p.duckAt ?? -9) < 0.3 && (p.duckK || 0) >= k) continue;
    const fx = -Math.sin(p.yaw || 0), fz = -Math.cos(p.yaw || 0);
    p.duckAt = G.time; p.duckK = k; p.duckSide = Math.sign(cx * -fz + cz * fx) || 1;   // (+1: it passed on his right)
  }
}
// a soldier's body knocked by a hit (animate's flinch): the chest pushed along the shot (dx, dz) and turned by where
// it struck (x, z) against the middle of the body, a little give at the knees; ~0.45 s
function flinchBody(p, x, z, dx, dz, k) {
  const l = Math.hypot(dx, dz);
  if (l < 1e-4) return;
  const px = dx / l, pz = dz / l, ox = x - p.x, oz = z - p.z;
  p.flinchAt = G.time; p.flinchK = Math.min(1, k); p.flinchX = px; p.flinchZ = pz;
  p.flinchSide = clamp((oz * px - ox * pz) / 0.22, -1, 1);
}

function onAid(kind, by, n) {
  const who = G.roster.get(by)?.name || '';
  if (kind === AID.HEAL) hud.aid(`+${n} HP`, who && `medic ${who}`, 'var(--good)', true);
  else if (kind === AID.KIT) { hud.aid(`+${n} HP · first aid kit`, who && by !== G.myId ? who : '', 'var(--good)', true); }
  else if (kind === AID.AMMO) hud.aid(`+${n} rounds`, who, 'var(--fg)');
  else if (kind === AID.REPAIR) hud.aid(`Repaired · ${n}%`, who && `engineer ${who}`, 'var(--fg)');
  // bonus points of ours: a line each in the bonus feed under the kill banner
  else if (kind === AID.GAVE) hud.bonus(n, 'First aid kit', who);
  else if (kind === AID.SPOT) hud.bonus(n, 'Spot assist', who);
  else if (kind === AID.ORDER) hud.bonus(n, 'Squad order', who && `leader ${who}`);
  else if (kind === AID.ASSIST) hud.bonus(n, 'Kill assist', who);
  else if (kind === AID.VASSIST) hud.bonus(n, 'Vehicle assist', who);
  else if (kind === AID.DRIVER) hud.bonus(n, 'Driver bonus', who && `gunner ${who}`);
  else if (kind === AID.HEALED) hud.bonus(n, 'Heal', who);
  else if (kind === AID.REVIVED) hud.bonus(n, 'Revive', who);
  else if (kind === AID.REPAIRED) hud.bonus(n, 'Repair');
  if (kind <= AID.REPAIR) audio.aidSound(kind);
  if (kind === AID.AMMO && by !== G.myId) say('ammo_here', by);
  else if ((kind === AID.HEAL || kind === AID.KIT) && by !== G.myId) say('thanks', G.myId);
}

function onLightning(x, z, seed) {
  const g = map ? map.heightAt(x, z) : 0;
  fx.lightningBolt(x, z, g, seed);
  G.flickers.push([0, 1], [0.07, 0.3], [0.12, 0.9], [0.25, 0.5]);
  G.flickerT = 0;
  const eye = camEye();
  audio.thunder(Math.hypot(x - eye[0], z - eye[2]));
}

// play world events when the interpolated timeline reaches them (in sync with remote bodies)
function processEvents(renderTick) {
  const stale = net.serverTick() - TICK_RATE;
  for (let e; (e = G.events.next(renderTick, stale));) {   // (a binding per event, as with the old const)
    // played only for being over a second old (a hidden tab coming back, a stalled timeline, a benchmark let go): what
    // lasts (craters, scorch, holes, destruction, lamps) still happens, but no particles, sounds or shake - a tab back
    // from the background had ~860 shots, 40 blasts and 2600 particles go off in one frame (a 300-370 ms hitch)
    const quiet = G.events.past(e, renderTick, stale);   // (the clock had jumped on by the time a page was back, so none had counted as old: a phone's first frame played 131 shots)
    note(`${quiet ? 'stale ' : ''}${EVENT_NAME[e.type] || 'event'}`);
    if (quiet && (e.type === E.SHOT || e.type === E.VFIRE || e.type === E.THROW)) {
      if (e.kind === HIT.BOX && (e.type === E.SHOT ? e.w === 0 || e.w === 3 : VW[e.w]?.kind === 'hitscan')) addHitDecal(e.x, e.y, e.z, e.nx, e.ny, e.nz);
      continue;
    }
    if (e.type === E.SHOT) {
      if (e.id === G.myId) continue;
      const rp = G.remote.get(e.id);
      const m = [0, 0, 0];
      if (rp) soldierMuzzle(rp, m); else { m[0] = e.x; m[1] = e.y; m[2] = e.z; }
      if (e.pellet) {   // a shotgun's other pellets: where each lands (the first pellet's event made the report)
        roundStruck(m, e, 0.6, 0.5);
        continue;
      }
      if (e.w === 2) {   // knife stab
        if (rp) rp.stabT = 1;
        audio.knife([e.x, e.y, e.z], e.kind);
        if (e.kind) fx.impact(e.x, e.y, e.z, e.nx, e.ny, e.nz, e.kind, null, e.surface);
        if (e.kind === HIT.PLAYER) { bloodSpray(e.x, e.y, e.z, -e.nx, -e.ny, -e.nz, 0.7); faceHitAt(e.x, e.y, e.z, 1, -e.nx, -e.ny, -e.nz); }
        continue;
      }
      kcShots.push({ tick: e.tick, id: e.id, w: e.w, x: e.x, y: e.y, z: e.z });   // (the killcam's replay)
      const quiet = e.w === 0 && !!rp && primaryWith(rp.prim || 0, rp.att || 0).quiet;   // (a suppressor: a faint flash, no minimap mark, heard only close by)
      if (!quiet) fx.muzzle(m[0], m[1], m[2], ...dirTo(m, e), e.w === 1);
      if (rp) { rp.shotAt = G.time; faceEvent(e.id, 'fire'); }
      if (e.w === 0 || e.w === 3) nearMiss(m, e, e.id);   // (others the round passed close to duck)
      scareBirds(m[0], m[2], e.w === 1 ? 110 : 60);
      if (e.w === 0 || e.w === 3) {   // a primary or the pistol
        const GW = e.w === 3 ? WEAPONS[3] : primaryWith(rp?.prim || 0, rp?.att || 0);
        if (rp) rp.shotN = (rp.shotN || 0) + 1;
        if ((!rp || rp.shotN % 4 === 1) && e.w === 0 && !GW?.pellets) fx.tracer(m[0], m[1], m[2], e.x, e.y, e.z, 1.1);   // every 4th round is a tracer (no shot: pellets)
        roundStruck(m, e);
        audio.shot(m, 0, false, GW?.sound);
        if (e.kind) audio.impact([e.x, e.y, e.z], e.kind, e.surface, true);
        const eye = camEye();
        if (rp && Math.hypot(m[0] - eye[0], m[2] - eye[2]) < 25) fx.shell(m[0], m[1] - 0.05, m[2], Math.cos(rp.yaw), -Math.sin(rp.yaw), 0, 0);   // casings
        const miss = playNearMiss(eye, m, [e.x, e.y, e.z], 2.5);
        if (miss < 4 && rp && rp.team !== G.team && G.alive) G.suppress = Math.min(1, G.suppress + 0.22 * (1 - miss / 4) + 0.06);
      } else audio.shot(m, 1, false);
      if (rp && !quiet) rp.spotted = 2.5;
    } else if (e.type === E.VFIRE) {
      if (e.veh === G.pred.veh && e.seat === G.pred.seat) continue; // predicted locally
      const rv = G.vehicles.get(e.veh);
      if (!rv) continue;
      rv.spotted = 3;
      const W = VW[e.w];
      if (W.kind === 'hitscan') {
        // (the gun's own muzzle, seatMuzzle - a wagon's machine gun out on its ring - aimed at where the shot landed; it
        // had been put 1.1 m out from the seat, off the gun)
        const base = seatWorld(rv, e.seat, [0, 0, 0]); base[1] += 0.25;
        const d0 = dirTo(base, e), m = seatMuzzle(rv, e.seat, Math.atan2(-d0[0], -d0[2]), Math.asin(clamp(d0[1], -1, 1)), [0, 0, 0]), d = dirTo(m, e);
        fx.muzzle(m[0], m[1], m[2], d[0], d[1], d[2], false);
        rv.shotN = (rv.shotN || 0) + 1; scareBirds(m[0], m[2], 80);
        if (rv.shotN % 3 === 1) fx.tracer(m[0], m[1], m[2], e.x, e.y, e.z, 1.3);   // MG belts: every 3rd round
        if (e.kind) fx.impact(e.x, e.y, e.z, e.nx, e.ny, e.nz, e.kind, null, e.surface);
        if (e.kind === HIT.BOX) addHitDecal(e.x, e.y, e.z, e.nx, e.ny, e.nz);
        if (e.kind === HIT.PLAYER) { bloodSpray(e.x, e.y, e.z, d[0], d[1], d[2], 1.2); faceHitAt(e.x, e.y, e.z, 1, ...d); }
        audio.mg(m, false);
        if (e.kind) audio.impact([e.x, e.y, e.z], e.kind, e.surface, true);
        const eye = camEye();
        const miss = playNearMiss(eye, m, [e.x, e.y, e.z], 3);
        if (miss < 5 && rv.team !== G.team && G.alive) G.suppress = Math.min(1, G.suppress + 0.18 * (1 - miss / 5) + 0.05);
      } else {
        const d = seatAim(rv, e.seat, 0, 0, [0, 0, 0]);
        if (W.kind === 'bomb') { /* (let go from the bay: nothing to see or hear but the bomb itself) */ }
        else if (e.w === 8) { fx.muzzle(e.x, e.y, e.z, d[0], d[1], d[2], true); fx.muzzle(e.x, e.y, e.z, d[0], d[1], d[2], true); audio.cannon([e.x, e.y, e.z], false); rv.recoil = 1; }   // (the heavy flak: a cannon's boom, a flash - firing up every 2 s, the tank's blast of smoke had buried its bunker)
        else if (W.proj === PROJ.SHELL && e.w !== 0) { fx.muzzle(e.x, e.y, e.z, d[0], d[1], d[2], true); audio.shot([e.x, e.y, e.z], 0, false, VSHOT[e.w]); rv.recoil = 0.4; }   // (the autocannon, the flak: a heavy gun, not the tank's cannon)
        else if (W.proj === PROJ.SHELL) { fx.cannonBlast(e.x, e.y, e.z, d[0], d[1], d[2]); audio.cannon([e.x, e.y, e.z], false); rv.recoil = 1; }
        else { fx.muzzle(e.x, e.y, e.z, d[0], d[1], d[2], true); audio.shot([e.x, e.y, e.z], 1, false); }
      }
    } else if (e.type === E.TOPPLE) {
      const t = map.towers[e.ti]; if (!t) continue;
      if (e.phase === 0) {
        t.anim = { dir: e.dir, t0: G.time }; audio.mastSnap([t.x, t.y + 2, t.z]);
        if (G.inGame) {
          if (t.team === G.team) { hud.notice(`OUR MAST IS DOWN  −${TOWER_TICKETS.lost} TICKETS`, '#ff5a4a', 4, 3); audio.flagTone(false); }
          else { hud.notice(`ENEMY MAST DOWN  +${TOWER_TICKETS.gained} TICKETS`, TEAM_CSS[G.team], 4, 3); audio.flagTone(true); }
        }
      }
      else mastLanded(t);
    } else if (e.type === E.EXPLODE && quiet) {   // (only what it leaves behind)
      const water = map.solidAt(e.x, e.z) < WATER_LEVEL && e.y < 0.6;
      blastMarks(e, water);
      G.lastBlast = [e.x, e.z];
      if (e.t === BOOM.BOMB) bombHit(e);
    } else if (e.type === E.EXPLODE) {
      const bomb = e.t === BOOM.BOMB;
      if (bomb) bombHit(e);
      faceBlast(e.x, e.y, e.z);
      const water = map.solidAt(e.x, e.z) < WATER_LEVEL && e.y < 0.6;   // (on ice its crater broke it first: a splash through the hole)
      for (const t of map.towers) if (t.dir < 0 && t.team === G.team && Math.hypot(e.x - t.x, e.z - t.z) < TOWER.half + 9) mastAlert({ tower: map.towers.indexOf(t), foot: 0 }, false);
      if (water) { fx.splashExplosion(e.x, e.z); if (bomb) fx.shellSplash(e.x, WATER_LEVEL, e.z); }
      else if (bomb) { fx.bombBurst(e.x, e.y, e.z); fx.explosion(e.x, e.y, e.z, true); fx.blastRing(e.x, map.heightAt(e.x, e.z), e.z, 1.8); }
      else {
        fx.explosion(e.x, e.y, e.z, e.t !== BOOM.GRENADE);
        if (e.y - map.heightAt(e.x, e.z) < 2.5) fx.blastRing(e.x, map.heightAt(e.x, e.z), e.z, e.t === BOOM.GRENADE ? 0.7 : 1);
        if (e.t === BOOM.BARREL) fx.cookOff(e.x, e.y + 0.6, e.z);   // (its fuel: a fireball and burning drops flung out)
        if (e.t === BOOM.VEHICLE) { fx.explosion(e.x, e.y + 1, e.z, true); fx.light(e.x, e.y + 2, e.z, 40, 1, 0.5, 0.2, 60, 0.8); }
      }
      blastMarks(e, water);
      if (bomb) audio.bombBlast([e.x, e.y, e.z]); else if (e.t === BOOM.VEHICLE) audio.vehicleExplosion([e.x, e.y, e.z]); else audio.explosion([e.x, e.y, e.z], e.t !== BOOM.GRENADE);
      const eye = camEye();
      const d = Math.hypot(e.x - eye[0], e.y - eye[1], e.z - eye[2]);
      G.shake = Math.min(1.6, G.shake + Math.max(0, 1.4 - d / (bomb ? 70 : 30)));
      G.aberr = Math.min(1, G.aberr + Math.max(0, 1 - d / 25));
      if (d < 12) G.flash = Math.max(G.flash, (1 - d / 12) * 0.6);
      G.lastBlast = [e.x, e.z];
      scareBirds(e.x, e.z, 150);
      wireKicks.push({ x: e.x, z: e.z, t: 0, k: e.t === BOOM.GRENADE ? 0.6 : 1 });
      if (!water) {
        if (G.alive && d < 30) G.suppress = Math.min(1, G.suppress + (1 - d / 30) * 0.7);
        if (d < 160) G.shocks.push({ x: e.x, y: e.y + 1, z: e.z, t: 0, k: e.t === BOOM.GRENADE ? 0.6 : 1 });
        G.heat.push({ x: e.x, y: e.y + 1.5, z: e.z, r: 4, t: 0, life: 2.2 });
      }
    } else if (e.type === E.BURN) {
      if (e.out) burnOut(e.kind, e.i); else catchFire(e.kind, e.i, e.dur, 0);
    } else if (e.type === E.IGNITE) {
      igniteDrum(e.id, e.left);
    } else if (e.type === E.LAMP) {
      const l = map.lamps[e.i];
      if (!l || G.lampsBroken.has(e.i)) continue;
      G.lampsBroken.add(e.i);
      extras.redo.add(e.i); G.staticDirty = true;   // (its source drawn again, the glass dark)
      if (G.visAlive[l.boxId] && !quiet) {
        const h = lampHead(l), g = l.kind === 'post' ? 0.15 : l.kind === 'street' ? 0.2 : 0;
        fx.lampShatter(h[0], h[1] + g, h[2], G.lampsOn);
        audio.lampBreak([h[0], h[1] + g, h[2]]);
      }
    } else if (e.type === E.SLING) {   // a load hooked (1), let go (0) or lost (2) under an HC-40 (shared/sling.js)
      const H = G.vehicles.get(e.heli), L = G.vehicles.get(e.load), name = VDEF[L?.type ?? (e.load >= CARGO_ID ? VT.CONTAINER : -1)]?.name?.toUpperCase() ?? 'LOAD';
      if (!quiet && H) audio.sling([H.x, H.y, H.z], e.kind);
      const mine = G.pred.veh === e.heli && G.pred.seat === 0, inLoad = G.pred.veh === e.load && G.alive;
      if (mine) hud.notice(e.kind === 1 ? `${name} HOOKED` : e.kind === 0 ? (L?.onGround ? `${name} SET DOWN` : `${name} DROPPED`) : `${name} LOST`, e.kind === 2 ? '#ff9271' : '#f2c14e', 2.2, 2);
      else if (inLoad && e.kind === 1) hud.notice(H && H.team !== G.team ? 'LIFTED BY AN ENEMY TRANSPORT · BAIL OUT' : 'IN THE SLING', H && H.team !== G.team ? '#ff6b5b' : '#f2c14e', 3.5, 2);
      else if (inLoad && !L?.onGround) hud.notice('DROPPED', '#ff9271', 2, 2);
    } else if (e.type === E.CARGO) { if (map) cargoShown(e, quiet);
    } else if (e.type === E.RESTORE) {   // the mended track shown whole (drawTrack keys on visAlive), a last knock on it
      G.visAlive[e.id] = 1;
      const b = map.boxes[e.id], at = railPieceAt(map, e.id) || (b && [(b.min[0] + b.max[0]) / 2, b.min[1], (b.min[2] + b.max[2]) / 2]);
      G.staticDirty = true;   // (a block of a strike round's base rebuilt: patched back into the static instances; a track piece: nothing to patch)
      if (at && !quiet) workStroke(at[0], at[1], at[2], 0, [at[0], at[1] + 0.3, at[2]]);
    } else if (e.type === E.DESTROY) {
      for (const id of e.ids) mastAlert(map.boxes[id], true);
      let pipeFire = false;
      let cx = 0, cy = 0, cz = 0, n = 0;
      const down = e.fell && !quiet ? fx.collapseOf([...e.fell].map((id) => map.boxes[id]).filter(Boolean)) : null;
      for (const id of e.ids) {
        if (!G.visAlive[id]) continue;
        G.visAlive[id] = 0;
        const b = map.boxes[id], drum = drums.delete(id);   // (drum: a red barrel gone up)
        const bx = (b.min[0] + b.max[0]) / 2, bz = (b.min[2] + b.max[2]) / 2;
        if (b.kind === KIND.TRUNK) {
          // pushed over by a vehicle, or blown away from the last blast
          let dir = (id * 2.399) % 6.283;
          let best = 8;
          for (const v of G.vehicles.values()) { const d = Math.hypot(v.x - bx, v.z - bz); if (d < best) { best = d; dir = v.yaw + Math.PI; } }
          if (best >= 8 && G.lastBlast) dir = Math.atan2(bx - G.lastBlast[0], bz - G.lastBlast[1]);
          if (!renderer.fellTree(id, dir, false, best < 8 ? 1.1 : 1.6)) { G.staticDirty = true; knockLamp(id); } // lamp post
          fx.impact(bx, b.min[1] + 0.5, bz, 0, 1, 0, 2, [0.3, 0.22, 0.14]);
          continue;
        }
        if (quiet && !(b.sign || b.prop === 'tpole' || b.surface === 'pipe' || b.kind === KIND.FENCE)) continue;   // gone without the show (signs, poles, pipes and fences still fall: they stay down)
        if (b.kind === KIND.GLASS) { fx.glassShatter(b); audio.glass([bx, (b.min[1] + b.max[1]) / 2, bz]); continue; }   // a pane bursts
        if (b.sign) { knockSign(b); continue; }                                                                          // signpost run down
        if (b.prop === 'tpole') { knockPole(b); continue; }                                                             // telephone pole felled
        if (b.surface === 'pipe') { const veh = [...G.vehicles.values()].find((rv) => VDEF[rv.type].crush >= 2 && Math.hypot(rv.x - bx, rv.z - bz) < 6); pipeBurst(b, veh, !veh && !pipeFire); pipeFire = pipeFire || !veh; continue; }   // a pipe broken: run over, or blown apart (one fire an event)
        if (b.kind === KIND.FENCE) { fenceSmashed(b); G.staticDirty = true; continue; }                                 // driven through
        if (drum) {   // thrown up by its own blast, black and still burning
          const a = Math.random() * 6.283;
          launchProp(b, Math.cos(a) * 2, Math.sin(a) * 2);
          const f = flyProps[flyProps.length - 1];
          if (f) { f.vy = 8 + Math.random() * 3; f.fire = 7; f.info = FUEL_INFO + 0.85; }
          continue;
        }
        if (b.barrel || b.hay) {   // knocked loose by a vehicle (the nearest moving one), or burst by a blast
          let veh = null, best = 6;
          for (const v of G.vehicles.values()) { const d = Math.hypot(v.x - bx, v.z - bz); if (v.alive && d < best && Math.hypot(v.vx || 0, v.vz || 0) > 1) { best = d; veh = v; } }
          if (veh) { launchProp(b, veh.vx, veh.vz); continue; }
        }
        if (b.kind === KIND.SANDBAG && !(e.fell && e.fell.has(id))) {   // driven through: bags thrown along the vehicle's path
          let veh = null, best = 6;
          for (const v of G.vehicles.values()) { const d = Math.hypot(v.x - bx, v.z - bz); if (v.alive && d < best && Math.hypot(v.vx || 0, v.vz || 0) > 1) { best = d; veh = v; } }
          if (veh) { fx.sandbagBurst(b, veh.vx, veh.vz, VDEF[veh.type].crush >= 2); cx += bx; cy += b.min[1]; cz += bz; n++; G.staticDirty = true; continue; }
        }
        if (e.fell && e.fell.has(id)) { fx.fallBlock(b, G.lastBlast, b.fr === undefined ? 0 : map.frames[b.fr].yaw, down); continue; } // lost support: drops intact, breaks on landing
        fx.destroyBlock(b);
        cx += bx; cy += b.min[1]; cz += bz; n++;
      }
      if (n) audio.crumble([cx / n, cy / n, cz / n]);
      // a big collapse sometimes leaves the ruin burning
      // (not a bridge: its timbers drop into the river). The pile goes on whatever the debris lands on below.
      const building = e.fell && [...e.fell].some((id) => map.boxes[id].kind !== KIND.BRIDGE);
      let fx_ = 0, fz = 0, fy = Infinity, gy = -Infinity, under = -1;
      if (building && e.fell.size >= 6 && Math.random() < 0.5) {
        for (const id of e.fell) { const b = map.boxes[id]; fx_ += (b.min[0] + b.max[0]) / 2; fz += (b.min[2] + b.max[2]) / 2; fy = Math.min(fy, b.min[1]); }
        fx_ /= e.fell.size; fz /= e.fell.size;
        const hit = map.raycast(fx_, fy + 0.2, fz, 0, -1, 0, 60, true);   // fallen blocks are already gone from the map
        gy = hit && hit.t < 60 ? fy + 0.2 - hit.t : map.heightAt(fx_, fz);
        if (hit && hit.kind === 'box' && hit.box) under = hit.box.id;   // (what it lies on: a floor or slab that goes in the next collapse takes it with it - left, it hung in the air)
      }
      if (gy > WATER_LEVEL + 0.1) {
        const heap = { t: 'rubble', x: fx_, y: gy, z: fz, yaw: Math.random() * 6.28, s: 1.2 + Math.random() * 0.4, boxId: -1, support: under };   // what's burning
        map.props.push(heap); renderer.addProp(heap);
        addPlume(fx_, gy + 0.3, fz, 40 + Math.random() * 40, 0.75, -1, under);
      }
      G.staticDirty = true;
    } else if (e.type === E.VDESTROY) {
      const rv = G.vehicles.get(e.vid);
      if (rv) {
        rv.destroyedAt = G.time;
        if (isHeli(rv.type)) rv.plumeOnLanding = true;   // shot down: it burns where it comes down, not where it was hit
        else addPlume(rv.x, rv.y + 1.2, rv.z, 70 + Math.random() * 40, rv.type === VT.JEEP ? 0.8 : 1.1, e.vid);
      }
    } else if (e.type === E.THROW) {
      const rp = G.remote.get(e.id);
      if (rp && e.what !== 1) { rp.throwAt = G.time; rp.throwWhat = e.what; }   // (its arm: soldierAct; 1 is a launcher's rocket)
      if (rp && e.id !== G.myId) audio.throwSound([rp.x, rp.y + 1.5, rp.z]);
    } else if (e.type === E.SMOKE) {   // a smoke grenade's cloud, on the timeline with the throw (smokeScreens draws it)
      G.smokes.push({ x: e.x, y: e.y, z: e.z, tick: e.tick });
      if (!quiet) audio.smokePop([e.x, e.y, e.z]);
    } else if (e.type === E.KILL) {
      const rp = G.remote.get(e.v);
      if (rp) rp.deadAt = G.time;
      if (rp && POOL_KW.has(e.w)) bloodPool(rp, quiet);   // (lasting: played even when stale)
    }
  }
  return true;
}
const dirTo = (a, e) => { const dx = e.x - a[0], dy = e.y - a[1], dz = e.z - a[2], l = Math.hypot(dx, dy, dz) || 1; return [dx / l, dy / l, dz / l]; };
function playNearMiss(p, a, b, radius) {
  const abx = b[0] - a[0], aby = b[1] - a[1], abz = b[2] - a[2];
  const t = clamp(((p[0] - a[0]) * abx + (p[1] - a[1]) * aby + (p[2] - a[2]) * abz) / (abx * abx + aby * aby + abz * abz || 1), 0, 1);
  const x = a[0] + abx * t, y = a[1] + aby * t, z = a[2] + abz * t;
  const miss = Math.hypot(x - p[0], y - p[1], z - p[2]);
  if (miss < radius && t > 0) {
    const offset = 1.5 / (Math.hypot(abx, aby, abz) || 1);
    audio.whiz([x - abx * offset, y - aby * offset, z - abz * offset]);
  }
  return miss;
}

// ---------------- local simulation tick ----------------
function clientTick(renderTick) {
  // tank MG gunner: the view stops where the gun stops depressing (it can't fire into its own hull)
  if (G.pred.veh >= 0 && G.pred.seat === 1 && G.predVeh && G.predVeh.type === VT.TANK) input.pitch = Math.max(input.pitch, TANK_MG_MIN_PITCH);
  const smp = input.sample();
  // typing, or still climbing into a vehicle (the enter animation): no driving, flying or firing until it's done.
  // Zeroing the sent input keeps prediction exact; the server just sees a driver who isn't pressing anything yet.
  const frozen = document.activeElement === hud.el.chatInput || (G.camTrans?.kind === 'enter' && G.pred.veh >= 0);
  const buttons = G.phase !== 0 || frozen ? 0 : smp.buttons;
  // the HC-40 pilot's FIRE held with a load slung (as the server's slingInput counts it; shown by the sling sight)
  if (G.alive && G.pred.seat === 0 && predLoadFor(G.predVeh)) {
    if (!(buttons & BTN.FIRE)) { G.slingHold = 0; G.slingArmed = true; }
    else if (G.slingArmed) G.slingHold = Math.min(CARGO.release, G.slingHold + DT);
  } else { G.slingHold = 0; G.slingArmed = !(buttons & BTN.FIRE); }
  G.aimHeld = !!(buttons & BTN.ADS);   // (in a tank: the view zooms)
  // dry rifle: pulling the trigger with nothing left in it (or in reserve) draws the pistol (the knife once it too is dry). Not the launcher: an
  // empty launcher stays in hand (switching is the player's call)
  { const s0 = G.pred, w0 = input.weapon;
    if ((buttons & BTN.FIRE) && (w0 === 0 || w0 === 3) && s0.veh < 0 && s0.weapon === w0 && s0.switchT <= 0 && s0.reload <= 0 && s0.mag[w0] === 0 && s0.reserve[w0] === 0) input.weapon = w0 === 0 && s0.mag[3] + s0.reserve[3] > 0 ? 3 : 2; }
  const inp = quantizeInput({ seq: ++G.seq, buttons, yaw: input.yaw, pitch: input.pitch, mx: frozen ? 0 : smp.mx, mz: frozen ? 0 : smp.mz, weapon: input.weapon, renderTick });
  copyPlayerState(G.prev, G.pred);
  const ev = stepPlayer(G.pred, inp, map, DT);
  solidVehiclesPred(G.pred);
  let vev = null;
  if (G.cannonCycle !== null && G.cannonCycle !== undefined) {
    if (G.pred.veh !== G.cannonCycle || G.pred.seat !== 0 || !G.pred.alive) G.cannonCycle = null;
    else if (G.predVeh?.w[0].cd <= DT) { audio.breechReady(); G.cannonCycle = null; }
  }
  if (G.pred.veh >= 0 && G.predVeh) {
    if (G.pred.seat === 0) {
      copyVehicle(G.prevVeh, G.predVeh);
      const L = predLoadFor(G.predVeh);
      if (L) copyVehicle(G.prevLoad, L);
      vev = stepVehicle(G.predVeh, inp, map, DT, envPhys(), undefined, L);
    }
    else vev = stepSeat(G.predVeh, G.pred.seat, inp, DT, newVehEvent());
  }
  G.pending.push(inp);
  G.outbox.push(inp);
  if (!G.pred.alive) return;
  if (vev) { if (vev.fired >= 0) onLocalVehicleFire(vev, inp); if (vev.crush.length) onLocalCrush(vev.crush, G.predVeh); }
  else onLocalEvents(ev, inp);
}

// The driver sees what they run over react immediately; the server's DESTROY then finds it already gone.
function onLocalCrush(ids, v) {
  for (const id of ids) {
    if (!G.visAlive[id]) continue;
    const b = map.boxes[id];
    G.visAlive[id] = 0;
    if (b.sign) { knockSign(b, v); continue; }
    if (b.prop === 'tpole') { knockPole(b, v); continue; }
    if (b.surface === 'pipe') { pipeBurst(b, v); continue; }
    if (b.kind === KIND.FENCE) { fenceSmashed(b, v); G.staticDirty = true; continue; }
    if (b.barrel || b.hay) { launchProp(b, v.vx, v.vz); continue; }
    if (b.kind === KIND.SANDBAG) { fx.sandbagBurst(b, v.vx, v.vz, VDEF[v.type].crush >= 2); audio.crumble([(b.min[0] + b.max[0]) / 2, b.min[1], (b.min[2] + b.max[2]) / 2]); G.staticDirty = true; continue; }
    if (b.kind === KIND.TRUNK) {
      if (!renderer.fellTree(id, v.yaw + Math.PI, false, 1.1)) { G.staticDirty = true; knockLamp(id, v); }
      fx.impact((b.min[0] + b.max[0]) / 2, b.min[1] + 0.5, (b.min[2] + b.max[2]) / 2, 0, 1, 0, 2, [0.3, 0.22, 0.14]);
    } else { fx.destroyBlock(b); audio.crumble([(b.min[0] + b.max[0]) / 2, b.min[1], (b.min[2] + b.max[2]) / 2]); G.staticDirty = true; }
  }
}

// the vehicles' quicker guns voiced from the rifle's recordings (audio.js _rifleShot: slower and heavier, with a kick)
const VSHOT = { 3: { rate: 0.6, weight: 2 }, 4: { rate: 0.72, weight: 1.8 } };   // (VW: the 30 mm, the flak)
function onLocalVehicleFire(ev, inp) {
  const W = VW[ev.fired];
  const rv = myVehicleRender();
  if (!rv) return;
  const src = G.pred.seat === 0 ? G.predVeh : rv;
  const m = seatMuzzle(src, ev.seat, inp.yaw, inp.pitch, [0, 0, 0]);
  const d = seatAim(src, ev.seat, inp.yaw, inp.pitch, [0, 0, 0]);
  G.shake = Math.min(1.2, G.shake + W.shake);
  if (W.kind !== 'hitscan') {
    if (W.kind === 'bomb') { G.shake = Math.max(0, G.shake - W.shake + 0.06); audio.doorThud?.(null); }   // (a bomb away: a small jolt)
    else if (ev.fired === 8) { fx.muzzle(m[0], m[1], m[2], d[0], d[1], d[2], true); fx.muzzle(m[0], m[1], m[2], d[0], d[1], d[2], true); audio.cannon(null, true); rv.recoil = 1; G.recoilV += 0.8; }
    else if (W.proj === PROJ.SHELL && ev.fired !== 0) { fx.muzzle(m[0], m[1], m[2], d[0], d[1], d[2], true); audio.shot(null, 0, true, VSHOT[ev.fired]); rv.recoil = 0.4; G.recoilV += 0.25; }
    else if (W.proj === PROJ.SHELL) { fx.cannonBlast(m[0], m[1], m[2], d[0], d[1], d[2]); audio.cannon(null, true); rv.recoil = 1; G.recoilV += 1.5; G.cannonCycle = rv.id; }
    else { fx.muzzle(m[0], m[1], m[2], d[0], d[1], d[2], true); audio.shot(null, 1, true); }
    return;
  }
  shotSpread(d, W.spread, shotSeed(G.myId, inp.seq));
  const hit = traceLocal(m, d, W.range, G.pred.veh);
  fx.muzzle(m[0], m[1], m[2], d[0], d[1], d[2], false);
  G.vShotN = (G.vShotN || 0) + 1;
  if (G.vShotN % 3 === 1) fx.tracer(m[0], m[1], m[2], hit.x, hit.y, hit.z, 1.2);   // MG belts: every 3rd round
  if (hit.kind) fx.impact(hit.x, hit.y, hit.z, hit.n[0], hit.n[1], hit.n[2], hit.kind, hit.color, hit.surface);
  if (hit.kind === HIT.BOX) addHitDecal(hit.x, hit.y, hit.z, hit.n[0], hit.n[1], hit.n[2]);
  if (hit.kind && hit.t < 40) audio.impact([hit.x, hit.y, hit.z], hit.kind, hit.surface);
  audio.mg(null, true);
}

// ---------------- decals: bullet holes & scorch on structures (client-side, ring buffer) ----------------
const decals = { data: new Float32Array(DECAL_MAX * 12), box: new Int32Array(DECAL_MAX).fill(-1), n: 0, next: 0, dirty: false };
// colliders whose box isn't what's drawn (trees, poles, bags, prop meshes, bridge decks): a decal on one would float in
// the air beside the visible object
const DECAL_SKIP = new Set([KIND.TRUNK, KIND.POLE, KIND.SANDBAG, KIND.PROP, KIND.BRIDGE, KIND.GLASS, KIND.DOOR]);
function addDecal(x, y, z, nx, ny, nz, size, kind, boxId) {
  const i = decals.next, o = i * 12;
  const D = decals.data;   // (in place: an array literal a hole had been garbage)
  D[o] = x; D[o + 1] = y; D[o + 2] = z; D[o + 3] = size; D[o + 4] = nx; D[o + 5] = ny; D[o + 6] = nz; D[o + 7] = kind;
  D[o + 8] = Math.random(); D[o + 9] = 1; D[o + 10] = 0; D[o + 11] = 0;
  decals.box[i] = boxId;
  decals.next = (i + 1) % DECAL_MAX; decals.n = Math.min(DECAL_MAX, decals.n + 1); decals.dirty = true;
}
// structure under a surface point (the hit point backed into the surface along its normal)
function boxUnder(x, y, z, nx, ny, nz) {
  const r = map.raycast(x + nx * 0.06, y + ny * 0.06, z + nz * 0.06, -nx, -ny, -nz, 0.25);
  return r.kind === 'box' && r.box && !DECAL_SKIP.has(r.box.kind) ? r.box : null;
}
// ---------------- the shot test (BF.shotTest(), or ?shottest in the address: runs once, 6 s after deploying) --------
// What a burst of someone else's shots costs this device, part by part. In live play on an iPhone and in Safari the
// frames with shots in them took 100-1000 ms while the page's own work stayed at a few ms: the time went to the
// browser or the GPU. So the frames here run free (no wait for the GPU, as a benchmark's would: that would hide a
// stall on a buffer still in use) and the gaps between them are what's timed. Each part alone - the flash's light,
// the flash's particles, the tracer, the impact's particles, the bullet hole (its decal upload), the sounds - then
// all of them, then none, twice over; bursts of four shots 7 m in front, every third frame. Sent as telemetry.
// ---------------- where the device tests stand ------------------------------------------------------------------------
// Run from the address (?shottest, ?blasttest, ?passtest, ?frametest, ?phonetest, ?tracetest; `fixed: true` from the console) a test
// stands the camera in a view of its own worked out from the map (testViews in bench.js: a meadow looking across trees
// to houses, or 19 m off a house's wall), holds the battle still (G.benchFreeze) and draws a clear noon
// (LIGHT_ENVS.day), so it times the same scene on every run wherever the tester stood - at an HQ the grass had cost
// nothing and the blast test found no house to bring down. Its result says where it stood (`spot`).
let testViewsMap = null, testViewsGot = null;
async function testSpot(kind) {
  if (testViewsMap !== map) { const { grassCover } = await import('/shared/grass.js'); testViewsGot = testViews(map, grassCover); testViewsMap = map; }
  const V = testViewsGot, m = V.meadow;
  if (kind === 'house') {   // (the first of the best houses still standing whole: the fight may have broken the best)
    const whole = (h) => { const b = map.buildings[h.b]; return [...b.wallIds, ...b.roofIds].every((id) => map.alive[id] && G.visAlive[id]); };
    const i = V.houses.findIndex(whole), h = V.houses[Math.max(i, 0)];
    if (h) return { name: 'house', cam: h.cam, blast: h.blast, b: h.b, rank: i, whole: i >= 0 };
  }
  return { name: 'meadow', cam: { pos: m.pos, yaw: m.yaw, pitch: m.pitch }, grass: m.grass };
}
function stageTest(spot, freeze = 'battle') {   // gives back the function that lets it all go
  const B = window.BF, was = { cam: B.camOverride, env: G.envOverride, freeze: G.benchFreeze };
  B.camOverride = { pos: [...spot.cam.pos], yaw: spot.cam.yaw, pitch: spot.cam.pitch };
  G.envOverride = { ...LIGHT_ENVS.day.env }; G.benchFreeze = freeze;
  return Object.assign(() => { B.camOverride = was.cam; G.envOverride = was.env; G.benchFreeze = was.freeze; }, { env: was.env });
}
const drawnPreset = () => renderer.viewPreset || renderer.stepPreset || renderer.qualityName;   // (the preset drawn: a governor's step's, not the player's own - 'high' under Auto on a desktop)
const spotInfo = (spot) => {   // (for a result: where it ran)
  const c = spot ? spot.cam : renderer.cam, r = (v) => Math.round(v);
  return { name: spot?.name ?? 'here', x: r(c.pos[0]), y: r(c.pos[1]), z: r(c.pos[2]), yaw: Math.round(c.yaw * 100) / 100, ...(spot?.b != null ? { house: spot.b, rank: spot.rank, whole: spot.whole } : {}), ...(spot?.grass != null ? { grass: spot.grass } : {}) };
};
const SHOT_PARTS = ['none', 'all', 'light', 'muzzle', 'tracer', 'impact', 'decal', 'audio'];
let shotTest = null;
function shotTestFire(part, n) {
  const c = renderer.cam, eye = window.BF.camOverride ? c.pos : camEye(), yaw = window.BF.camOverride ? c.yaw : input.yaw, fx_ = -Math.sin(yaw), fz = -Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw);
  const all = part === 'all', light = fx.light;
  for (let i = 0; i < n; i++) {
    const side = (i % 2 ? 1 : -1) * (1.5 + i * 0.4), d = 12 + ((i * 3.7) % 8);
    const m = [eye[0] + fx_ * 7 + rx * side, eye[1] - 0.1, eye[2] + fz * 7 + rz * side];
    const tx = eye[0] + fx_ * d + rx * side * 0.5, tz = eye[2] + fz * d + rz * side * 0.5, ty = map.heightAt(tx, tz) + 0.02;
    let dx = tx - m[0], dy = ty - m[1], dz = tz - m[2]; const L = Math.hypot(dx, dy, dz) || 1; dx /= L; dy /= L; dz /= L;
    if (all || part === 'muzzle') { if (!all) fx.light = () => {}; try { fx.muzzle(m[0], m[1], m[2], dx, dy, dz, false); } finally { fx.light = light; } }
    if (part === 'light') fx.light(m[0] + dx * 0.3, m[1] + dy * 0.3, m[2] + dz * 0.3, 7, 1, 0.68, 0.32, 5, 0.06);
    if (all || part === 'tracer') fx.tracer(m[0], m[1], m[2], tx, ty, tz, 1.1);
    if (all || part === 'impact') fx.impact(tx, ty, tz, 0, 1, 0, HIT.TERRAIN, null, SURFACE.SOFT);
    if (all || part === 'decal') addDecal(tx, ty, tz, 0, 1, 0, 0.08, 0, -1);
    if (all || part === 'audio') { audio.shot(m, 0, false, primaryWith(0, 0).sound); audio.impact([tx, ty, tz], HIT.TERRAIN, SURFACE.SOFT, true); }
  }
}
// ---------------- what the tests on the device share ----------------
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function testReady(why) {
  if (!G.inGame || !G.alive) throw new Error(`deploy first${why ? `: ${why}` : ''}`);
  if (G.benchHook || shotTest) throw new Error('a benchmark is already running');
}
const r1 = (v) => Math.round(v * 10) / 10;
const noFrames = (parts) => Object.fromEntries(parts.map((p) => [p, []]));
// a part's frames (ms each) summed up
function frameStat(a) {
  const s = [...a].sort((x, y) => x - y), at = (q) => r1(s[Math.floor(s.length * q)] || 0);
  return { mean: r1(s.reduce((x, y) => x + y, 0) / (s.length || 1)), p50: at(0.5), p95: at(0.95), max: r1(s[s.length - 1] || 0), over50: s.filter((v) => v > 50).length, n: s.length };
}
// Each part drawn for `secs` s, after `warm` s to settle, `rounds` times over (every other round backwards, unless `back` is
// false), its frames' lengths into got[part]. The frames run free of the pacer (paced, a part's cost under the slot's slack never
// showed: at 30 an iPhone's every part read 33.3 ms) and the parts by time, not frames (an iPhone draws ~20 a second: by frames
// it took minutes). before(part), each(part, s into it) every frame, end(part) as it ends, after(round) between rounds.
async function runParts(parts, got, { secs, warm, rounds, rest = 0, back = true, progress, before, each, end, after }) {
  let step = 0;
  shotTest = { part: null, free: true };
  try {
    for (let round = 0; round < rounds; round++) {
      for (const part of back && round % 2 ? [...parts].reverse() : parts) {
        shotTest.part = part; progress?.(++step, rounds * parts.length, part); before?.(part);
        let last = 0;
        const t0 = performance.now();
        await new Promise((res) => {
          G.benchHook = () => {
            const t = performance.now(), el = (t - t0) / 1000;
            if (el > warm && last) got[part].push(t - last);
            last = t;
            each?.(part, el);
            if (el >= warm + secs) { G.benchHook = null; res(); }
          };
        });
        end?.(part);
        if (rest) await sleep(rest * 1000);
      }
      if (round < rounds - 1) after?.(round + 1);
    }
  } finally { G.benchHook = null; shotTest = null; }
}
async function runShotTest({ secs = 2.5, warm = 0.5, every = 3, burst = 4, rounds = 2, rest = 1, progress = null, partial = null, fixed = false } = {}) {
  testReady('the shot test fires in front of the soldier');
  const spot = fixed ? await testSpot('meadow') : null, unstage = spot ? stageTest(spot) : null;
  // each part runs for a time, not a count of frames (an iPhone draws ~20 a second: by frames it took minutes)
  const got = noFrames(SHOT_PARTS);
  const summary = (done) => {
    const parts = Object.fromEntries(SHOT_PARTS.map((p) => [p, frameStat(got[p])])), base = parts.none.mean;
    for (const p of SHOT_PARTS) parts[p].extra = r1(parts[p].mean - base);
    return { size: `${renderer.w}x${renderer.h}`, preset: drawnPreset(), relief: renderer.relief || 0, burst, every, secs, done, free: true, spot: spotInfo(spot), parts };
  };
  let k = 0;
  try {
    if (spot) await sleep(2000);   // (the view settles: culling, the cached shadow, what streams in)
    await runParts(SHOT_PARTS, got, { secs, warm, rounds, rest, progress,   // (the rest: the particles and the flash die down before the next part)
      before: () => { k = 0; }, each: (part) => { if (part !== 'none' && k++ % every === 0) shotTestFire(part, burst); },
      after: (round) => partial?.(summary(`${round}/${rounds}`)) });
  } finally { unstage?.(); }
  return summary('all');
}
// the shot test's own box on screen (the game's notices come and go with the fight's)
function shotTestBox(text, wait = false) {
  let el = document.getElementById('shotTestBox');
  if (!el) {
    el = document.createElement('div'); el.id = 'shotTestBox';
    el.style.cssText = 'position:fixed;left:50%;top:18%;transform:translateX(-50%);z-index:9999;padding:10px 16px;background:rgba(8,10,9,.82);color:#f2c14e;font:600 13px/1.4 system-ui,sans-serif;letter-spacing:.08em;text-align:center;border:1px solid rgba(242,193,78,.5);pointer-events:none;max-width:86vw';
    document.body.appendChild(el);
  }
  el.textContent = text; el.hidden = !text; el.dataset.wait = wait ? '1' : '';
}
// ---------------- the tests run from the address -----------------------------------------------------------------------
// ?shottest, ?blasttest, ?passtest, ?frametest: once, 6 s into play; given seconds, after that much play, once for each
// (?passtest=0,180: at once and again after three minutes - an Intel laptop's GPU ran ~3x slower after its first minute
// of play, so a test run at once timed its burst). Played time counts from first deploying, dead or alive; the box
// counts down to the next run when nothing else is in it. Each result says when it ran (`played`, seconds).
let playedFrom = null, addressBusy = false;
function addressTest(name, label, start) {
  if (!hasDevFlag(name)) return;
  const waits = (devFlag(name) || '').split(',').map((v) => Math.max(6, Number(v) || 0)).sort((a, b) => a - b);
  let i = 0;
  const t = setInterval(() => {
    if (G.inGame && G.alive) playedFrom ??= performance.now();
    if (playedFrom == null || addressBusy) return;
    const played = (performance.now() - playedFrom) / 1000, left = Math.ceil(waits[i] - played), box = document.getElementById('shotTestBox');
    if (left > 0) {
      if (waits[i] > 6 && (!box || box.hidden || box.dataset.wait)) shotTestBox(`${label}${waits.length > 1 ? ` ${i + 1}/${waits.length}` : ''} IN ${left} S · KEEP PLAYING`, true);
      return;
    }
    if (!G.inGame || !G.alive || G.benchHook || shotTest) return;
    if (++i >= waits.length) clearInterval(t);
    addressBusy = true;
    Promise.resolve(start(Math.round(played))).finally(() => { addressBusy = false; });
  }, 1000);
}
// a test's end in the box (say(r): what it found, in a line) and in the console
function testDone(label, run, say, secs = 15) {
  return run.then((r) => {
    shotTestBox(`${label} DONE · ${say(r)}`);
    setTimeout(() => shotTestBox(''), secs * 1000);
    console.log(label.toLowerCase(), r);
  }).catch((e) => { shotTestBox(`${label} FAILED: ${e.message}`); console.warn(label.toLowerCase(), e); });
}
const dearest = (r) => Object.entries(r.parts).filter(([p]) => p !== 'none').sort((a, b) => b[1].extra - a[1].extra).slice(0, 3).map(([p, v]) => `${p} +${v.extra} ms`).join(' · ');
addressTest('shottest', 'SHOT TEST', (played) => {
  shotTestBox('SHOT TEST: ABOUT A MINUTE · THE CAMERA GOES TO ITS OWN SPOT');
  const send = (r) => telemetry?.bench({ source: 'shottest', kind: 'shots', result: { ...r, played } });
  return testDone('SHOT TEST', runShotTest({ fixed: true, progress: (i, n, part) => shotTestBox(`SHOT TEST ${i}/${n} · ${part}`), partial: send }), (r) => { send(r); return dearest(r); });
});
// ---------------- the blast test (BF.blastTest(), or ?blasttest in the address: once, 6 s after deploying) ----------
// The shot test's counterpart for what an explosion and a building's collapse cost the frame, part by part: in play an
// iPhone's frames over 100 ms came with explosions, blocks destroyed, a static patch and the shadow re-cast together
// (893 ms once), while shots alone cost it nothing. Each part's blasts go off 15 m ahead every `every` s for `secs` s,
// the frames running free: particles (the burst and the blast ring), terrain (the crater's terrain update - over ground
// left as it is), splat (the scorch on the ground), sound, post (shake, flash, the shockwave, heat haze), destroy (up to
// six blocks of the buildings near it hidden and shown again - visually only, the map's colliders untouched: the static
// patch both ways and their debris), shadow (the cached shadow map cast again), all. The scorch it leaves stays.
const BLAST_PARTS = ['none', 'all', 'particles', 'terrain', 'splat', 'sound', 'post', 'destroy', 'collapse', 'shadow'];
let blastHidden = null, blastBlocks = 0, blastFell = 0;   // (the blocks the destroy part has hidden: shown again by its next blast, and at the end; how many it found, for the result)
function blastTestFire(part, spot) {
  const eye = camEye(), yaw = input.yaw, all = part === 'all';
  const x = spot?.blast ? spot.blast[0] : eye[0] - Math.sin(yaw) * 15, z = spot?.blast ? spot.blast[1] : eye[2] - Math.cos(yaw) * 15, h = map.heightAt(x, z), y = h + 0.3;
  if (all || part === 'particles') { fx.explosion(x, y, z, true); fx.blastRing(x, h, z, 1); }
  if (all || part === 'terrain') {
    const c = map.size / map.res, r = Math.ceil(3 / c), i = Math.round((x + map.size / 2) / c), j = Math.round((z + map.size / 2) / c);
    renderer.updateTerrain([i - r, j - r, i + r, j + r]);
  }
  if (all || part === 'splat') { renderer.splat(x, z, 3.5, 3.5, Math.random() * 6, 0, 0.9, 0); renderer.splat(x, z, 2.4, 2.4, 0, 0, 0, 1); }
  if (all || part === 'sound') audio.explosion([x, y, z], true);
  if (all || part === 'post') {
    G.shake = Math.min(1.6, G.shake + 0.9); G.aberr = Math.min(1, G.aberr + 0.4);
    G.shocks.push({ x, y: y + 1, z, t: 0, k: 1 }); G.heat.push({ x, y: y + 1.5, z, r: 4, t: 0, life: 2.2 });
  }
  if (all || part === 'destroy') {
    if (blastHidden) { for (const id of blastHidden) G.visAlive[id] = 1; blastHidden = null; G.staticDirty = true; }
    else {
      const ids = [], hb = spot?.b != null ? map.buildings[spot.b] : null;   // (the test's house's own walls and roof first)
      for (const id of [...(hb ? [...hb.wallIds, ...hb.roofIds] : []), ...map.boxes.keys()]) {
        if (ids.length >= 6) break;
        const b = map.boxes[id];
        if (!b || ids.includes(id) || !G.visAlive[id] || !map.alive[id] || (b.kind !== KIND.WALL && b.kind !== KIND.ROOF && b.kind !== KIND.SLAB)) continue;
        const bx = (b.min[0] + b.max[0]) / 2, by = (b.min[1] + b.max[1]) / 2, bz = (b.min[2] + b.max[2]) / 2;
        if ((bx - x) ** 2 + (bz - z) ** 2 > 900 || !renderer.sphereVisible(bx, by, bz, 2)) continue;
        ids.push(id);
      }
      for (const id of ids) { G.visAlive[id] = 0; fx.destroyBlock(map.boxes[id]); }
      blastBlocks = Math.max(blastBlocks, ids.length);
      if (ids.length) { blastHidden = ids; G.staticDirty = true; audio.crumble([x, y, z]); }
    }
  }
  if (part === 'collapse') {   // (not in 'all': every block of the house at once, as a real collapse plays them - E.DESTROY's)
    if (blastHidden) { for (const id of blastHidden) G.visAlive[id] = 1; blastHidden = null; G.staticDirty = true; }
    else {
      let hb = spot?.b != null ? map.buildings[spot.b] : null;
      if (!hb) {   // (from the console, where the camera is: the house nearest the blast)
        let best = 30;
        for (const b of map.buildings) {
          if (b.fr !== undefined || b.cond === 2) continue;
          const d = Math.hypot((b.x0 + b.x1) / 2 - x, (b.z0 + b.z1) / 2 - z); if (d < best) { best = d; hb = b; }
        }
      }
      const ids = hb ? [...hb.wallIds, ...hb.roofIds, ...hb.slabIds, ...hb.topIds, ...hb.stairIds].filter((id, i, a) => a.indexOf(id) === i && map.alive[id] && G.visAlive[id]) : [];
      const down = fx.collapseOf(ids.map((id) => map.boxes[id]));
      for (const id of ids) {   // (the blocks near the blast break, the rest lose their support and drop whole)
        const b = map.boxes[id]; G.visAlive[id] = 0;
        if (Math.hypot((b.min[0] + b.max[0]) / 2 - x, (b.min[2] + b.max[2]) / 2 - z) < 4) fx.destroyBlock(b);
        else fx.fallBlock(b, [x, z], b.fr === undefined ? 0 : map.frames[b.fr].yaw, down);
      }
      blastFell = Math.max(blastFell, ids.length);
      if (ids.length) { blastHidden = ids; G.staticDirty = true; audio.crumble([x, y, z]); }
    }
  }
  if (all || part === 'shadow') { renderer.shadowStaticDirty = true; renderer.shadowMoved = true; }
}
async function runBlastTest({ secs = 3, warm = 0.5, every = 0.6, rounds = 2, rest = 1.5, progress = null, partial = null, fixed = false } = {}) {
  testReady('the blast test sets blasts off in front of the soldier');
  const got = noFrames(BLAST_PARTS), spot = fixed ? await testSpot('house') : null, unstage = spot ? stageTest(spot) : null;
  const showAgain = () => { if (blastHidden) { for (const id of blastHidden) G.visAlive[id] = 1; blastHidden = null; G.staticDirty = true; } };   // (the blocks the destroy part hid)
  const summary = (done) => {
    const parts = Object.fromEntries(BLAST_PARTS.map((p) => [p, frameStat(got[p])])), base = parts.none.mean;
    for (const p of BLAST_PARTS) parts[p].extra = r1(parts[p].mean - base);
    // (where it ran, and how many blocks the destroy part found there: none in a bare HQ yard)
    return { size: `${renderer.w}x${renderer.h}`, preset: drawnPreset(), relief: renderer.relief || 0, every, secs, done, free: true, blocks: blastBlocks, fell: blastFell, spot: spotInfo(spot), parts };
  };
  let fired = -1;
  blastBlocks = 0; blastFell = 0;
  try {
    if (spot) await sleep(2000);   // (the view settles: culling, the cached shadow, what streams in)
    await runParts(BLAST_PARTS, got, { secs, warm, rounds, rest, progress,   // (the rest: the particles, smoke and shake die down before the next part)
      before: () => { fired = -1; }, end: showAgain, after: (round) => partial?.(summary(`${round}/${rounds}`)),
      each: (part, el) => { if (part !== 'none' && el > warm * 0.5 && Math.floor(el / every) !== fired) { fired = Math.floor(el / every); blastTestFire(part, spot); } } });
  } finally { unstage?.(); showAgain(); }
  return summary('all');
}
addressTest('blasttest', 'BLAST TEST', (played) => {
  shotTestBox('BLAST TEST: ABOUT A MINUTE AND A HALF · THE CAMERA GOES TO ITS OWN SPOT');
  const send = (r) => telemetry?.bench({ source: 'blasttest', kind: 'blasts', result: { ...r, played } });
  return testDone('BLAST TEST', runBlastTest({ fixed: true, progress: (i, n, part) => shotTestBox(`BLAST TEST ${i}/${n} · ${part}`), partial: send }), (r) => { send(r); return dearest(r); });
});
// ---------------- the pass test (BF.passTestHere(), or ?passtest in the address: once, 6 s after deploying) ----------
// What each render pass costs at a view - run from the address the meadow of the tests' own views (stageTest: the same
// scene every run, at a clear noon), from the console the view in front of the soldier - at the render size and
// quality the governor has chosen here - what the full Benchmark's 1920x1080 views take an iPhone ten minutes or more to say. The battle held
// still (G.benchFreeze), each frame drawn four times back to back and waited for once (a phone's GPU clocks down
// between frames waited for one by one), the passes switched off in turn (measureHere's round-robin). Sent as
// telemetry (kind 'passes', with blocks: 'paired' and each pass's spread); the box on screen shows the dearest.
const PASS_TEST = [...BENCH_PASSES.filter((p) => p !== 'composite2'), 'viewmodel', 'grassNear', 'lights', 'terrainShade', 'staticShade'];
async function runPassTest({ frames = 4, warm = 2, repeat = 4, blocks = 'paired', rounds = 3, fixed = false } = {}) {
  testReady('the pass test times the view in front of the soldier');
  const c = renderer.cam, spot = fixed ? await testSpot('meadow') : null;
  const unstage = stageTest(spot || { cam: { pos: c.pos, yaw: c.yaw, pitch: c.pitch } }, true);
  if (!spot) G.envOverride = unstage.env;   // (here: the hour and weather as they are)
  renderer.benchSync = true; renderer.benchRepeat = repeat; renderer.skip = {};
  try {
    if (spot) await sleep(2000);   // (the view settles: culling, the cached shadow, what streams in)
    const row = (await measureHere({ G, renderer, setEnv: () => {} }, { here: null }, PASS_TEST, frames, warm, blocks, rounds)).here;   // (paired blocks: each pass off beside the whole frame, measureHere)
    return { ...row, preset: drawnPreset(), own: renderer.qualityName, relief: renderer.relief || 0, step: renderer.stepPreset ?? null, repeat, blocks, spot: spotInfo(spot) };
  } finally {
    G.benchHook = null; renderer.skip = {}; renderer.benchSync = false; renderer.benchRepeat = 1; unstage();
  }
}
addressTest('passtest', 'PASS TEST', (played) => {
  shotTestBox('PASS TEST: ABOUT 90 S · THE CAMERA GOES TO ITS OWN SPOT');
  return testDone('PASS TEST', runPassTest({ fixed: true }), (r) => {
    telemetry?.bench({ source: 'passtest', kind: 'passes', result: { ...r, played } });
    return `frame ${r.frame} ms · ${Object.entries(r.cost).filter(([p]) => !p.endsWith('Shade')).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([p, v]) => `${p} ${v}`).join(' · ')}`;
  }, 20);
});
// ---------------- the frame test (BF.frameTest(), or ?frametest in the address: once, 6 s after deploying) ---------
// Where a phone's frame goes outside the game's code and the 3D drawing: the pass test had an iPhone's GPU drawing a
// whole frame in ~12 ms and the page's own work ~4 ms, yet in play its frames came 33-66 ms apart. Free-running frames
// (none waited for) are timed with the full-screen marker canvas (#overlay) not drawn and hidden, the minimap hidden,
// the whole HUD hidden, the 3D drawing all but switched off (the benchmark's floor), and the floor without the HUD -
// each 3 s, twice over. Sent as telemetry (kind 'frames').
// Then what the 3D drawing's parts cost as played (the pass test's back-to-back timing is coarse on an iPhone: nearly
// every pass read 2.3-3.6 ms, the sky and the rain too): half and a quarter of the pixels (the governor's absScale
// times 0.707 / 0.5 a side: the targets kept, nothing allocated; pixel-bound if the frame follows), and with groups of
// passes off - the terrain on a trivial shader (its pixel shading), foliage and grass, the dynamic pass (vehicles and
// moving pieces), the soldiers, the point lights, buildings and props, the shadow map, the post effects.
const FRAME_GROUPS = {
  px50: null, px25: null,
  noTerrainShade: { terrainShade: true }, noFoliage: { foliage: true, grass: true, grassNear: true },
  noDynamic: { dynamic: true }, noChars: { chars: true }, noLights: { lights: true },
  noStatic: { static: true, props: true }, noShadow: { shadow: true }, noPost: { post: true },
  noPrepass: { noPrepass: true },   // (the trace test's: the buildings' depth pre-pass, on a tile-based GPU maybe only vertex work twice)
  noTerrain: { terrain: true },   // (the trace test's: the ground not drawn at all, its triangles too)
  noParticles: { particles: true },   // (the trace test's: smoke, dust, flashes, tracers - with bots up to ~2000 on a phone)
};
const FRAME_PX = { px50: Math.SQRT1_2, px25: 0.5 };
const FRAME_TEST = ['normal', 'noOverlay', 'noMinimap', 'noHud', 'floor', 'floorNoHud', ...Object.keys(FRAME_GROUPS)];
async function runFrameTest({ secs = 3, warm = 0.6, rounds = 2, rest = 0.4, progress = null, fixed = false } = {}) {
  testReady();
  const spot = fixed ? await testSpot('meadow') : null, unstage = spot ? stageTest(spot) : null;
  if (spot) await sleep(2000);   // (the view settles)
  const got = noFrames(FRAME_TEST);
  const ov = hud.el.overlay, mini = hud.el.mini, hudEl = document.getElementById('hud'), drawOverlay = hud.drawOverlay;
  const baseScale = renderer.absScale, sizes = {};
  const set = (c) => {
    const k = FRAME_PX[c] || 1, want = baseScale != null ? baseScale * k : null;
    if (want != null && renderer.absScale !== want) { renderer.absScale = want; renderer.resize(); }
    if (FRAME_PX[c]) sizes[c] = baseScale != null ? `${renderer.w}x${renderer.h}` : 'n/a (no absScale)';
    const noOv = c === 'noOverlay' || c === 'noHud' || c === 'floorNoHud', noHud = c === 'noHud' || c === 'floorNoHud';
    hud.drawOverlay = noOv ? () => {} : drawOverlay;
    if (noOv) { const x = hud.overlayCtx; x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, ov.width, ov.height); }
    ov.style.visibility = noOv ? 'hidden' : '';
    mini.style.visibility = c === 'noMinimap' || noHud ? 'hidden' : '';
    hudEl.style.visibility = noHud ? 'hidden' : '';
    renderer.skip = c === 'floor' || c === 'floorNoHud' ? { ...FLOOR_CONFIGS.all } : FRAME_GROUPS[c] ? { ...FRAME_GROUPS[c] } : {};
  };
  try { await runParts(FRAME_TEST, got, { secs, warm, rounds, rest, progress, before: set }); } finally { set('normal'); unstage?.(); }
  return { size: `${renderer.w}x${renderer.h}`, canvas: `${renderer.gl.canvas.width}x${renderer.gl.canvas.height}`, css: [innerWidth, innerHeight], dpr: devicePixelRatio, preset: drawnPreset(), relief: renderer.relief || 0, terrainLite: !!renderer.q?.terrainLite, pace: gov?.state?.fps ?? null, hz: gov ? Math.round(1000 / gov.pacer.vsync) : null, sizes, spot: spotInfo(spot), parts: Object.fromEntries(FRAME_TEST.map((c) => [c, frameStat(got[c])])) };
}
addressTest('frametest', 'FRAME TEST', (played) => {
  shotTestBox('FRAME TEST: ABOUT 2 MIN · THE CAMERA GOES TO ITS OWN SPOT');
  return testDone('FRAME TEST', runFrameTest({ fixed: true, progress: (i, n, c) => shotTestBox(`FRAME TEST ${i}/${n} · ${c}`) }), (r) => {
    telemetry?.bench({ source: 'frametest', kind: 'frames', result: { ...r, played } });
    return Object.entries(r.parts).map(([c, v]) => `${c} ${v.mean}`).join(' · ');
  }, 20);
});
// ---------------- the phone test (BF.phoneTest(), or ?phonetest in the address: once, 6 s after deploying) ---------
// Why an iPhone 12 mini stayed at ~47 fps with a frame it draws in ~9 ms back to back and ~3.5 ms of the page's own work, at any
// picture size: the browser takes the steps of a frame one after another, or the chips slow down as they wait for each other. At
// the lightest step (PHONE_60's), in a view of its own, frames running free:
//   normal, normal2    as in play, first and last in the list: how far apart they come is the noise
//   early              the GPU given each pass as it's called for (stateOf(gl).eager)
//   ahead, aheadEarly  a frame worked out and drawn right after the browser has taken the last one, not when it asks for the next (drawAhead)
//   sharp, sharpEarly  at 1218x563 in place of 848x391: what pixels cost
//   twice              the frame drawn twice: what a whole frame costs once everything is under way
//   spin               the page kept busy 4 ms more, and
//   busy               the GPU given ~2 ms more: where the frames don't grow by it, the chip had been waiting or running slowly
// 30 December: normal 18.5-19 ms, early 17.9, ahead 16.7 (every refresh), sharp 22.6, twice 24.7, spin 21.5, busy 22.9 - one after another it is
const PHONE_TEST = ['normal', 'early', 'ahead', 'aheadEarly', 'sharp', 'sharpEarly', 'twice', 'spin', 'busy', 'normal2'];
const PHONE_SPIN = 4, PHONE_LOAD = 400;
// work for the GPU that shows nowhere: a small target gone over `n` steps a pixel
function gpuLoad() {
  const gl = renderer.gl, sh = (type, src) => { const x = gl.createShader(type); gl.shaderSource(x, src); gl.compileShader(x); return x; };
  const p = gl.createProgram(), vs = sh(gl.VERTEX_SHADER, '#version 300 es\nvoid main() { gl_Position = vec4(vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4.0 - 1.0, 0.0, 1.0); }');
  const fs = sh(gl.FRAGMENT_SHADER, '#version 300 es\nprecision highp float; uniform int uN; out vec4 o;\nvoid main() { vec2 a = gl_FragCoord.xy * 0.01; for (int i = 0; i < uN; i++) a = fract(a * 1.37 + a.yx * 0.71 + 0.13); o = vec4(a, 0.0, 1.0); }');
  gl.attachShader(p, vs); gl.attachShader(p, fs); gl.linkProgram(p);
  const n = gl.getUniformLocation(p, 'uN'), rb = gl.createRenderbuffer(), fbo = gl.createFramebuffer();
  gl.bindRenderbuffer(gl.RENDERBUFFER, rb); gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA8, 512, 512); gl.bindRenderbuffer(gl.RENDERBUFFER, null);
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, rb); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return {
    draw() {
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.viewport(0, 0, 512, 512); gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE);
      gl.useProgram(p); gl.uniform1i(n, PHONE_LOAD); gl.bindVertexArray(null); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    },
    end() { gl.useProgram(null); gl.deleteProgram(p); gl.deleteShader(vs); gl.deleteShader(fs); gl.deleteFramebuffer(fbo); gl.deleteRenderbuffer(rb); },
  };
}
async function runPhoneTest({ secs = 2.5, warm = 0.6, rounds = 2, rest = 0.2, progress = null, fixed = false } = {}) {
  testReady();
  const [scale, preset, relief] = PHONE_60.steps[PHONE_60.steps.length - 1], big = PHONE_60.steps[0][0], got = noFrames(PHONE_TEST), sizes = {}, A = drawAhead;
  shotTest = { part: null, free: true };   // (Auto stands by from here on)
  const spot = fixed ? await testSpot('meadow').catch((e) => { shotTest = null; throw e; }) : null, unstage = spot ? stageTest(spot) : null;
  let load = null;
  const size = (k) => { if (renderer.absScale !== k) { renderer.absScale = k; if (renderer.maxScale < k) renderer.maxScale = k; renderer.resize(); } };
  const set = (c) => {
    size(/^sharp/.test(c) ? big : scale); sizes[c] = `${renderer.w}x${renderer.h}`;
    A.test = { ahead: /^ahead/.test(c), early: /early/i.test(c) }; renderer.benchRepeat = c === 'twice' ? 2 : 1;
  };
  try {
    load = gpuLoad();
    renderer.maxScale = Math.max(renderer.maxScale || 0, big); renderer.setStep(preset, relief); size(scale);   // (the targets made once, at the larger size: no part pays for that)
    for (let t = 0; t < 40 && renderer.q.lean && !(renderer.ground?.whole && !renderer.ground.todo.length); t++) await sleep(150);   // (the ground's pictures)
    await sleep(1500);
    await runParts(PHONE_TEST, got, { secs, warm, rounds, rest, progress, before: set, each: (c) => {
      if (c === 'busy') load.draw();
      if (c === 'spin') { const t = performance.now(); while (performance.now() - t < PHONE_SPIN); }
    } });
  } finally {
    set('normal'); A.test = null; load?.end(); unstage?.(); shotTest = null;
    if (gov) { renderer.maxScale = targetScale(gpuPolicy()); gov.apply(gov.state); } renderer.resize();
  }
  return { sizes, css: [innerWidth, innerHeight], dpr: devicePixelRatio, preset, relief, ground: !!renderer.ground?.whole, spot: spotInfo(spot), parts: Object.fromEntries(PHONE_TEST.map((c) => [c, frameStat(got[c])])) };
}
addressTest('phonetest', 'PHONE TEST', (played) => {
  shotTestBox('PHONE TEST: ABOUT 80 S · THE CAMERA GOES TO ITS OWN SPOT');
  return testDone('PHONE TEST', runPhoneTest({ fixed: true, progress: (i, n, c) => shotTestBox(`PHONE TEST ${i}/${n} · ${c}`) }), (r) => {
    telemetry?.bench({ source: 'phonetest', kind: 'phone', result: { ...r, played } });
    return Object.entries(r.parts).map(([c, v]) => `${c} ${v.mean}`).join(' · ');
  }, 25);
});
// ---------------- the wood's, the houses' and the outcrops' tests (BF.woodTest() / BF.houseTest() / BF.rockTest() / BF.trenchTest(), or ?woodtest / ?housetest / ?rocktest / ?trenchtest in the address: once, 6 s after deploying) -----------
// What the detailed wood (wood.js), the detailed houses (masonry.js) or the outcrops (cragfield.js) cost this device: as it is and as it was in turn, from three places,
// at each of WOOD_STEPS - a phone's 60 fps picture and its 30 fps one. First frames running free, as in play; then each frame drawn four
// times back to back and waited for once: what it costs where the screen's refresh hides it. Sent as telemetry (kind 'wood').
const OLD_NEW = {   // (views: x, z, degrees; show(on): as it is, or as it was)
  wood: { get views() { const { x, z } = renderer.woodland?.banks[0] || { x: 0, z: 0 };   // (the thick of the largest)
    return { inside: [x, z + 13, 20], through: [x - 10, z - 5, 200], edge: [x + 25, z + 25, 60] }; }, ready: () => renderer.wood && renderer.woodland, show: (on) => renderer.showWood(on) },
  // (the rock drawn or not: its blocks stop shots and soldiers either way)
  rocks: { views: { face: [131, 59, -118], back: [158, 52, 62], hill: [-88, -138, 183] }, ready: () => renderer.crags?.up, show: (on) => renderer.showCrags(on) },
  // (the earth, water and woodwork drawn or not: over the ground let down for them, so 'old' shows holes)
  mud: { views: { bay: [-139.5, 104.3, -3], over: [-149, 108, -36], front: [94, -116, -81] }, ready: () => renderer.mud?.up, show: (on) => { if (renderer.mud) { renderer.mud.on = on; renderer.shadowStaticDirty = true; } } },
  houses: { views: { street: [-46, -74, 61], square: [-76, -62, 48], ruin: [-29, -57, 45] }, ready: () => map.buildings.length > 0, show: (on) => { if ((map.fine !== false) !== on) window.BF.fineHouses(on); } },
};
const WOOD_STEPS = { fast: PHONE_60.steps[0], full: [0.8625, 'medium', 0] };
async function runOldNew(kind, { secs = 2.5, warm = 1, rounds = 2, rest = 0.1, progress = null } = {}) {
  testReady();
  const { ready, show } = OLD_NEW[kind];
  let views = OLD_NEW[kind].views; const names = Object.keys(views);
  for (let t = 0; t < (kind === 'houses' ? 1 : 120) && !ready(); t++) await sleep(250);
  views = OLD_NEW[kind].views;   // (the wood's: known once it's there)
  if (!ready() || (kind !== 'wood' && map.level !== 'map:opus-crossing')) throw new Error(kind !== 'wood' && map.level !== 'map:opus-crossing' ? `it looks from places on Opus Crossing: run it there` : `no detailed ${kind} on this map to look at from`);   // (the others' places are Opus Crossing's)
  const A = drawAhead, keys = Object.keys(WOOD_STEPS).flatMap((s) => ['old', 'new'].flatMap((w) => names.map((v) => `${s} ${v} ${w}`))), got = noFrames(keys), ms = noFrames(keys), cpu = {}, sizes = {};
  const cam = (v) => { const [x, z, deg] = views[v]; return { pos: [x, map.groundAt(x, z, 1e3) + 1.62, z], yaw: deg * Math.PI / 180, pitch: -0.05 }; };
  const unstage = stageTest({ cam: cam(names[0]) });
  const at = (k) => { const [, v, w] = k.split(' '), c = cam(v); Object.assign(window.BF.camOverride, c); show(w === 'new'); };
  shotTest = { part: null, free: true };   // (Auto stands by from here on)
  try {
    let n = 0; const all = keys.length * rounds + keys.length * 3;
    for (const [step, [scale, preset, relief]] of Object.entries(WOOD_STEPS)) {
      const mine = keys.filter((k) => k.startsWith(`${step} `));
      renderer.absScale = scale; renderer.maxScale = Math.max(renderer.maxScale || 0, scale); renderer.setStep(preset, relief); renderer.resize(); sizes[step] = `${renderer.w}x${renderer.h}`;
      for (let t = 0; t < 40 && renderer.q.lean && !(renderer.ground?.whole && !renderer.ground.todo.length); t++) await sleep(150);   // (the ground's pictures)
      await sleep(1500);
      A.test = { ahead: step === 'fast', early: step === 'fast' };
      await runParts(mine, got, { secs, warm, rounds, rest, progress: (i, m, k) => progress?.(++n, all, k), before: at });
      A.test = { ahead: false, early: false }; shotTest = { part: null, free: true };
      for (let r = 0; r < 3; r++) for (const k of r % 2 ? [...mine].reverse() : mine) {
        progress?.(++n, all, k); at(k); await sleep(750);
        renderer.benchSync = true; renderer.benchRepeat = 4;
        await new Promise((res) => { let i = -2; const a = []; G.benchHook = (t) => { if (i >= 0) a.push(t); if (++i >= 6) { G.benchHook = null; a.sort((x, y) => x - y); ms[k].push((a[1] + a[2] + a[3]) / 3); cpu[k] = r1(renderer.benchCpuMs); res(); } }; });
        renderer.benchSync = false; renderer.benchRepeat = 1;
      }
    }
  } finally {
    G.benchHook = null; renderer.benchSync = false; renderer.benchRepeat = 1; A.test = null; show(true); unstage(); shotTest = null;
    if (gov) { renderer.maxScale = targetScale(gpuPolicy()); gov.apply(gov.state); } renderer.resize();
  }
  const mid = (a) => Math.round([...a].sort((x, y) => x - y)[a.length >> 1] * 100) / 100;
  return { sizes, css: [innerWidth, innerHeight], dpr: devicePixelRatio, parts: Object.fromEntries(keys.map((k) => [k, { ...frameStat(got[k]), ms: mid(ms[k]), cpu: cpu[k] }])) };
}
for (const [flag, kind, title, where] of [['woodtest', 'wood', 'WOOD TEST', 'WOOD'], ['housetest', 'houses', 'HOUSE TEST', 'TOWN'], ['rocktest', 'rocks', 'ROCK TEST', 'OUTCROPS'], ['trenchtest', 'mud', 'TRENCH TEST', 'TRENCHES']]) addressTest(flag, title, (played) => {
  shotTestBox(`${title}: ABOUT 2 MIN · THE CAMERA GOES TO THE ${where}`);
  return testDone(title, runOldNew(kind, { progress: (i, n, k) => shotTestBox(`${title} ${i}/${n} · ${k}`) }), (r) => {
    telemetry?.bench({ source: flag, kind, result: { ...r, played } });
    return Object.keys(r.parts).filter((k) => k.endsWith('new')).map((k) => { const o = r.parts[k.replace(/new$/, 'old')], v = r.parts[k]; return `${k.slice(0, -4)} ${o.mean} > ${v.mean} ms (${o.ms} > ${v.ms})`; }).join(' · ');
  }, 60);
});
// ---------------- the trace test (?tracetest in the address: once, 6 s after deploying) ----------------------------
// For a GPU trace taken from outside the page (Instruments' Metal System Trace on an iPhone): the same switches as the
// frame test - groups of passes off, fewer pixels, the floor - and then the HUD's parts hidden one at a time (the
// marker canvas, the minimap, the touch controls, each of #hud's children, all of it), each held `secs`, `rounds`
// times. Every frame is tagged on the GPU with which setting drew it: after the frame, a command buffer of its own
// (flushed apart) holding `TAG_BASE` + the setting's index tiny clears, alternating between two 1x1 targets so each
// is a render pass of its own - in the trace a command buffer of N encoders a few microseconds each, right after the
// frame's. So the trace alone says what each frame cost the GPU and what Safari's GPU process repainted with each
// part of the HUD gone. The settings and their indices are in the box at the start, the console and telemetry.
const TRACE_GPU = ['normal', 'floor', 'noShadow', 'noPost', 'noTerrainShade', 'noFoliage', 'noStatic', 'noDynamic', 'noChars', 'noLights', 'px50', 'px25'];
const TRACE_TAG_BASE = 2;
const traceTag = { fbo: null, n: 0, zero: new Float32Array(4) };
function traceTagFrame() {
  const gl = renderer.gl, T = traceTag;
  if (!T.fbo) {   // (renderbuffers, not textures: binding a texture here would change what a unit the renderer left bound holds)
    T.fbo = [0, 1].map(() => {
      const rb = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, rb); gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA8, 1, 1);
      const fbo = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, rb);
      return fbo;
    });
    gl.bindRenderbuffer(gl.RENDERBUFFER, null);
  }
  gl.flush();   // (the frame's own command buffer ends here)
  for (let i = 0; i < T.n; i++) { gl.bindFramebuffer(gl.FRAMEBUFFER, T.fbo[i & 1]); gl.clearBufferfv(gl.COLOR, 0, T.zero); }
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.flush();
}
async function runTraceTest({ secs = 4, warm = 0.5, rounds = 2, only = null, progress = null, fixed = false } = {}) {
  testReady();
  const spot = fixed ? await testSpot('meadow') : null, unstage = spot ? stageTest(spot) : null;
  if (spot) await sleep(2000);   // (the view settles)
  const ov = hud.el.overlay, drawOverlay = hud.drawOverlay, hudEl = document.getElementById('hud'), touchEl = document.getElementById('touch');
  const kids = [...hudEl.children].filter((e) => e.id && !e.hidden && getComputedStyle(e).display !== 'none').map((e) => e.id);
  const HUD = ['noOverlay', 'noMinimap', 'noTouch', 'noHud', 'noHudAll', ...kids.map((id) => `hide:${id}`)];
  const all = [...TRACE_GPU, 'noPrepass', 'noTerrain', 'noParticles', ...HUD], list = only ? only.filter((c) => all.includes(c)) : all, baseScale = renderer.absScale, got = Object.fromEntries(list.map((c) => [c, []]));
  const hidden = [];
  const show = (el, on) => { if (el) { el.style.visibility = on ? '' : 'hidden'; if (!on) hidden.push(el); } };
  const set = (c) => {
    for (const el of hidden.splice(0)) el.style.visibility = '';
    const k = FRAME_PX[c] || 1;
    if (baseScale != null && renderer.absScale !== baseScale * k) { renderer.absScale = baseScale * k; renderer.resize(); }
    const noOv = c === 'noOverlay' || c === 'noHudAll';
    hud.drawOverlay = noOv ? () => {} : drawOverlay;
    if (noOv) { const x = hud.overlayCtx; x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, ov.width, ov.height); show(ov, false); }
    if (c === 'noMinimap') show(hud.el.mini, false);
    if (c === 'noTouch' || c === 'noHudAll') show(touchEl, false);
    if (c === 'noHud' || c === 'noHudAll') show(hudEl, false);
    if (c.startsWith('hide:')) show(document.getElementById(c.slice(5)), false);
    renderer.skip = c === 'floor' ? { ...FLOOR_CONFIGS.all } : FRAME_GROUPS[c] ? { ...FRAME_GROUPS[c] } : {};
    traceTag.n = TRACE_TAG_BASE + all.indexOf(c);   // (a setting's tag is its place in the whole list, whichever are run)
  };
  const legend = list.map((c) => `${TRACE_TAG_BASE + all.indexOf(c)}=${c}`).join(' ');
  console.log('trace test tags', legend);
  try {
    await runParts(list, got, { secs, warm, rounds, back: false, before: set, each: traceTagFrame, progress: (n, of, c) => progress?.(n, of, c, TRACE_TAG_BASE + all.indexOf(c)) });
  } finally { set('normal'); traceTag.n = 0; unstage?.(); }
  return { tagBase: TRACE_TAG_BASE, tags: Object.fromEntries(list.map((c) => [TRACE_TAG_BASE + all.indexOf(c), c])), size: `${renderer.w}x${renderer.h}`, css: [innerWidth, innerHeight], dpr: devicePixelRatio, preset: drawnPreset(), relief: renderer.relief || 0, pace: gov?.state?.fps ?? null, parts: Object.fromEntries(list.map((c) => [c, frameStat(got[c])])) };
}
// ?tracetest runs every setting twice, 4 s each; ?tracetest=normal,noPrepass&hold=2&rounds=40 only those, in turn
if (hasDevFlag('tracetest')) {
  const only = devFlag('tracetest') ? devFlag('tracetest').split(',') : null;
  const opts = { only, ...(devFlag('hold') ? { secs: +devFlag('hold') } : {}), ...(devFlag('rounds') ? { rounds: +devFlag('rounds') } : {}) };
  const t = setInterval(() => {
    if (!G.inGame || !G.alive || G.benchHook || shotTest || G.time - (G.spawnedAt ?? G.time) < 6) return;
    clearInterval(t);
    runTraceTest({ fixed: true, ...opts, progress: (i, n, c, tag) => shotTestBox(`TRACE TEST ${i}/${n} · ${tag} ${c}`) }).then((r) => {
      telemetry?.bench({ source: 'tracetest', kind: 'trace', result: r });
      shotTestBox('TRACE TEST DONE'); setTimeout(() => shotTestBox(''), 10000);
      console.log('trace test', r);
    }).catch((e) => { shotTestBox(`TRACE TEST FAILED: ${e.message}`); console.warn('trace test', e); });
  }, 1000);
}
function addHitDecal(x, y, z, nx, ny, nz) {
  const b = boxUnder(x, y, z, nx, ny, nz);
  if (!b) return;
  if (b.outcrop !== undefined) { const F = (map._cragFields ||= [])[b.outcrop] ||= cragField(map.outcrops[b.outcrop]), q = onRock(F, x, y, z, nx, ny, nz); if (!q) return; [x, y, z, nx, ny, nz] = q; }   // (on the rock as it's drawn, not the block in it)
  // (in a trench: on its boards, a hand's breadth out from the earth; none on the loose earth itself)
  if (b.trench !== undefined) { if (Math.abs(ny) > 0.5) return; x += nx * 0.062; z += nz * 0.062; }
  addDecal(x, y, z, nx, ny, nz, 0.07 + Math.random() * 0.03, 0, b.id);
}
// where a round from m struck (e: an E.SHOT): dust and chips, the hole, or blood and the face of whoever it hit
function roundStruck(m, e, blood = 1, wince = 0.8) {
  if (e.kind) fx.impact(e.x, e.y, e.z, e.nx, e.ny, e.nz, e.kind, null, e.surface);
  if (e.kind === HIT.BOX) addHitDecal(e.x, e.y, e.z, e.nx, e.ny, e.nz);
  if (e.kind === HIT.PLAYER) { const d = dirTo(m, e); bloodSpray(e.x, e.y, e.z, ...d, blood); faceHitAt(e.x, e.y, e.z, wince, ...d); }
}
// what an explosion leaves on the ground: its crater, the earth churned round it and the scorch
function blastMarks(e, water) {
  if (e.rect) renderer.updateTerrain(e.rect);
  if (e.cr > 0) { renderer.splat(e.x, e.z, e.cr * 1.3, e.cr * 1.3, Math.random() * 6, 0, 0.9, 0); renderer.splat(e.x, e.z, e.cr * 0.9, e.cr * 0.9, 0, 0, 0, 1); }
  else if (!water && e.y - map.heightAt(e.x, e.z) < 2) renderer.splat(e.x, e.z, 1.6, 1.6, 0, 0, 0.6, 0);
  if (!water) scorchAround(e.x, e.y, e.z, e.t === BOOM.GRENADE ? 2.4 : e.t === BOOM.VEHICLE || e.t === BOOM.BOMB ? 4.5 : 3.6);
}
// soot on walls around a blast: rays fanned out horizontally and down
function scorchAround(x, y, z, R) {
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + Math.random() * 0.3, dy = i % 3 === 0 ? -0.5 : 0.05;
    const l = Math.hypot(1, dy), dx = Math.cos(a) / l, dz = Math.sin(a) / l;
    const r = map.raycast(x, y + 0.3, z, dx, dy / l, dz, R * 1.2);
    if (r.kind !== 'box' || !r.box || r.box.outcrop !== undefined || DECAL_SKIP.has(r.box.kind)) continue;   // (nor on an outcrop: a flat metre of soot on broken rock)
    const px = x + dx * r.t, py = y + 0.3 + (dy / l) * r.t, pz = z + dz * r.t;
    addDecal(px, py, pz, r.n[0], r.n[1], r.n[2], R * (0.35 + 0.25 * (1 - r.t / (R * 1.2))), 1, r.box.id);
  }
}
// blood (docs/aaa-plan.md 1b; decal kinds 2 spatter, 3 pool): where a bullet or blade hits a soldier, a spatter on a
// wall up to 2.5 m on along the shot and a few drops on the floor or ground below; under a body, a pool that
// spreads over a few seconds (the decal's birth time, data[10], against the renderer's clock). Not in water. A
// decal on the ground has no box (-1): a crater nearby takes it away (bloodCrater).
function decalOn(r, x, y, z, size, kind, born = 0) {
  if (r.t < 1e-3 || Math.abs(r.n[0]) + Math.abs(r.n[1]) + Math.abs(r.n[2]) < 0.5) return;   // (a ray that began inside a box: no surface)
  if (r.kind === 'box' && r.box && !DECAL_SKIP.has(r.box.kind)) addDecal(x, y, z, r.n[0], r.n[1], r.n[2], size, kind, r.box.id);
  else if (r.kind === 'terrain' && y > WATER_LEVEL + 0.05) addDecal(x, y, z, r.n[0], r.n[1], r.n[2], size, kind, -1);
  else return;
  decals.data[((decals.next + DECAL_MAX - 1) % DECAL_MAX) * 12 + 10] = born;
}
function dropBlood(x, y, z, size, kind = 2, born = 0) {   // straight down from (x, y, z) onto whatever is under it
  const r = map.raycast(x, y, z, 0, -1, 0, 3);
  if (r.kind) decalOn(r, x, y - r.t, z, size, kind, born);
}
function bloodSpray(x, y, z, dx, dy, dz, k = 1) {
  if (!map) return;
  const r = map.raycast(x + dx * 0.25, y + dy * 0.25, z + dz * 0.25, dx, dy, dz, 2.5);
  if (r.kind === 'box') { const t = r.t + 0.25; decalOn(r, x + dx * t, y + dy * t, z + dz * t, (0.16 + 0.22 * (1 - r.t / 2.5)) * k, 2); }
  const d = 0.3 + Math.random() * 0.5;
  dropBlood(x + dx * d, y, z + dz * d, (0.07 + Math.random() * 0.07) * k);
}
// the torso's rest point from the soldier's position by fall (characters.js DEATHS), in its frame: [forward, right] m
const POOL_AT = [[-0.7, 0], [0.7, 0], [0, -0.6], [0, 0.6], [-1.5, 0], [0.5, 0], [0.4, 0]];
function bloodPool(rp, stale = false) {
  if (!map || rp.veh >= 0) return;
  const [f, r] = POOL_AT[rp.fallVar ?? 0] || POOL_AT[0], sy = Math.sin(rp.yaw || 0), cy = Math.cos(rp.yaw || 0);
  dropBlood(rp.x - sy * f + cy * r, rp.y + 0.6, rp.z - cy * f - sy * r, 0.55 + Math.random() * 0.25, 3, stale ? 0 : (renderer.time || 0) + 0.4);   // (stale: already spread)
}
function bloodCrater(x, z, R) {   // a crater takes the ground's blood with it
  for (let i = 0; i < decals.n; i++) {
    const o = i * 12;
    if (decals.box[i] === -1 && decals.data[o + 7] >= 2 && decals.data[o + 9] > 0 && (decals.data[o] - x) ** 2 + (decals.data[o + 2] - z) ** 2 < R * R) { decals.data[o + 9] = 0; decals.dirty = true; }
  }
}
// decals on blocks that are gone fade out; upload when anything changed
function syncDecals() {
  if (G.staticDirty) for (let i = 0; i < decals.n; i++) if (decals.box[i] >= 0 && !G.visAlive[decals.box[i]] && decals.data[i * 12 + 9] > 0) { decals.data[i * 12 + 9] = 0; decals.dirty = true; }
  if (decals.dirty) { renderer.setDecals(decals.data, decals.n); decals.dirty = false; }
}
function clearDecals() { decals.n = 0; decals.next = 0; decals.box.fill(-1); decals.dirty = true; }

// predicted hitscan against world + interpolated enemies & vehicles (what the server lag-compensates)
function traceLocal(o, d, range, ignoreVeh = -1) {
  const hit = map.raycast(o[0], o[1], o[2], d[0], d[1], d[2], range);
  let best = hit.t, kind = hit.kind === 'box' ? HIT.BOX : hit.kind === 'terrain' ? HIT.TERRAIN : HIT.NONE, n = hit.n, color = hit.box?.color, surface = impactSurface(hit.box);
  for (const p of G.remote.values()) {
    if (!p.alive || p.team === G.team || p.id === G.myId || (p.veh >= 0 && !p.exposed)) continue;
    const ls = p.lean ? leanShift(p.lean, p.yaw, leanTmp2) : leanTmp2.fill(0);
    const h = rayPlayer(o[0], o[1], o[2], d[0], d[1], d[2], best, p.x, p.y, p.z, p.prone ? 2 : p.crouch, ls[0], ls[1], ls[2]);
    if (h && h.t < best) { best = h.t; kind = HIT.PLAYER; surface = SURFACE.SOFT; n = [-d[0], -d[1], -d[2]]; }
  }
  for (const v of G.vehicles.values()) {
    if (!v.alive || v.id === ignoreVeh || VDEF[v.type].cable) continue;
    const h = rayVehicle(o[0], o[1], o[2], d[0], d[1], d[2], best, v.x, v.y, v.z, v.yaw, v.type, v.pitch || 0, v.roll || 0);   // (tilted as drawn, as the server tests it)
    if (h && h.t < best) { best = h.t; kind = HIT.BOX; surface = SURFACE.METAL; n = [-d[0], -d[1], -d[2]]; color = [0.3, 0.3, 0.28]; }
  }
  const x = o[0] + d[0] * best, y = o[1] + d[1] * best, z = o[2] + d[2] * best;
  if (kind === HIT.TERRAIN && y < 0.05 && map.solidAt(x, z) < 0) kind = HIT.WATER;   // (ice is ground)
  return { x, y, z, kind, surface, n, color, t: best };
}


// our own spent case, out of the first-person gun's ejection port (gun space: x right, y up, -z ahead; `EJECT`) to the
// right, up and a little back, spinning end over end. The view model is drawn with a field of view of its own, so the
// case starts where the port is on screen: its offset across the view scaled from the gun's lens to the camera's
const EJECT = { rifle: [0.029, 0.03, -0.035], shotgun: [0.025, 0.022, -0.055], pistol: [0.016, 0.02, -0.012] };
function ejectOwnCase(s, weapon, eye) {
  const g = G.vmGun; if (!g) return;
  const P = PRIMARIES[s.prim || 0] || PRIMARIES[0], pistol = weapon === 3, shot = !pistol && P.id === 'shotgun';
  const q = pistol ? EJECT.pistol : shot ? EJECT.shotgun : EJECT.rifle;
  const px = g[12] + g[0] * q[0] + g[4] * q[1] + g[8] * q[2], py = g[13] + g[1] * q[0] + g[5] * q[1] + g[9] * q[2], pz = g[14] + g[2] * q[0] + g[6] * q[1] + g[10] * q[2];
  const a = (pistol ? 1.6 : shot ? 1.4 : 2.2) * (0.85 + Math.random() * 0.3), u = 0.9 + Math.random() * 0.6, b = 0.2 + Math.random() * 0.5;   // (gun space: out, up, back)
  const vx = g[0] * a + g[4] * u + g[8] * b + s.vx, vy = g[1] * a + g[5] * u + g[9] * b, vz = g[2] * a + g[6] * u + g[10] * b + s.vz;
  const w = vmOnScreen(px, py, pz, eye, s.yaw, s.pitch, EJECT_AT);
  fx.ejectCase(w[0], w[1], w[2], vx, vy, vz, pistol);
}
const EJECT_AT = [0, 0, 0];
// a magnified scope's shadow (hud #scope --sx / --sy, vmin): the eye drifting off the scope's axis - turning (the sway,
// from how fast the view turns), the kick of a shot, walking, the breath - so the window's dark ring slides off centre
// and a crescent closes in on the other side; eased (a spring), so a flick swings it and it settles back
const SCOPE_SHADOW = { turn: 6, kick: 55, walk: 0.9, breath: 0.5, max: 7, rate: 9 }, SCOPE_AT = [0, 0];
function scopeShift(s, dt) {
  const S = SCOPE_SHADOW, sp = Math.hypot(s.vx || 0, s.vz || 0), t = G.time;
  const tx = G.swayX / 0.04 * S.turn + Math.sin(t * 7.5) * sp * S.walk + Math.sin(t * 0.9) * S.breath;
  const ty = G.swayY / 0.04 * S.turn - G.recoil * S.kick + Math.abs(Math.cos(t * 7.5)) * sp * S.walk * 0.6 + Math.sin(t * 1.3) * S.breath;
  const k = Math.min(1, dt * S.rate);
  SCOPE_AT[0] += (clamp(tx, -S.max, S.max) - SCOPE_AT[0]) * k; SCOPE_AT[1] += (clamp(ty, -S.max, S.max) - SCOPE_AT[1]) * k;
  return SCOPE_AT;
}
// the barrel's heat (G.barrelHeat 0..1: each round of a long gun adds to it, the LMG's most - ~70 rounds in a burst
// heat it through - and it cools over ~15 s): past a third of it the air over the first-person barrel shimmers
// (screenFx, uHeat), rising off its middle, less aimed (the picture down the sights kept steady)
const BARREL_HEAT = { lmg: 0.014, rifle: 0.006, cool: 0.065, from: 0.3 }, HEAT_AT = [0, 0, 0, 0];
function vmHeat(s, eye, yaw, pitch, dt) {
  G.barrelHeat = Math.max(0, (G.barrelHeat || 0) - dt * BARREL_HEAT.cool);
  const h = G.barrelHeat, g = G.vmGun;
  if (h <= BARREL_HEAT.from || !g || s.weapon !== 0 || s.reload > 0) return;
  const P = PRIMARIES[s.prim || 0] || PRIMARIES[0], z = (P.muzzle ?? -0.5) * 0.6;
  const px = g[12] + g[4] * 0.02 + g[8] * z, py = g[13] + g[5] * 0.02 + g[9] * z, pz = g[14] + g[6] * 0.02 + g[10] * z;
  vmOnScreen(px, py, pz, eye, yaw, pitch, HEAT_AT);
  HEAT_AT[3] = (h - BARREL_HEAT.from) / (1 - BARREL_HEAT.from) * 1.3 * (1 - (G.adsT || 0) * 0.75);
  G.vmHeatPt = HEAT_AT;
}
// a point of the view model (drawn through its own lens, cam.vmFov) to the world point the camera's lens shows at the
// same place on screen: its offset across the view scaled by the ratio of the two lenses
function vmOnScreen(px, py, pz, eye, yaw, pitch, out) {
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
  const rx = cy, rz = -sy, fx0 = -sy * cp, fy = sp, fz = -cy * cp;
  const ux = -rz * fy, uy = rz * fx0 - rx * fz, uz = rx * fy;   // (right x forward: up)
  const dx = px - eye[0], dy = py - eye[1], dz = pz - eye[2], k = Math.tan((G.camFov || 1.2) / 2) / Math.tan((G.camVmFov || 1.12) / 2);
  const ar = dx * rx + dz * rz, au = dx * ux + dy * uy + dz * uz, af = dx * fx0 + dy * fy + dz * fz;
  out[0] = eye[0] + fx0 * af + (rx * ar + ux * au) * k; out[1] = eye[1] + fy * af + uy * au * k; out[2] = eye[2] + fz * af + (rz * ar + uz * au) * k;
  return out;
}

function onLocalEvents(ev, inp) {
  const s = G.pred;
  if (ev.resupplied) { hintUsed('resupply'); hud.notice('AMMO RESUPPLIED', '#cfe3a0', 1.6, 1); audio.click(1500, 0.35); setTimeout(() => audio.click(2400, 0.3), 120); }
  if (ev.fired === 2) {   // knife
    G.stabT = 1;
    const eye = eyePos(s);
    const dir = shotDirection(s.yaw, s.pitch, 0, 0);
    const hit = traceLocal(eye, dir, WEAPONS[2].range);
    audio.knife(null, hit.kind && hit.t <= WEAPONS[2].range ? hit.kind : 0);
    if (hit.kind && hit.t <= WEAPONS[2].range) { fx.impact(hit.x, hit.y, hit.z, hit.n[0], hit.n[1], hit.n[2], hit.kind, hit.color, hit.surface); G.shake = Math.min(1, G.shake + 0.08); }
    return;
  }
  if (ev.fired >= 0) {
    const W = weaponIn(s, ev.fired);
    const eye = eyePos(s);   // (leaned, as the server fires from)
    const dir = shotDirection(s.yaw, s.pitch, ev.spread, shotSeed(G.myId, inp.seq));
    const mz = vmMuzzle(G.vmGun || mat4.create(), ev.fired, [0, 0, 0], s.prim || 0, s.att || 0);
    G.vmFlashT = 0.05; G.vmFlashSeed = Math.random(); G.vmFlashBig = ev.fired === 1;
    audio.shot(null, ev.fired, true, ev.fired === 0 || ev.fired === 3 ? W.sound : null);
    G.recoilV += W.recoil * 28;
    const recoilRand = seededRng(shotSeed(G.myId, inp.seq));
    const kick = W.recoil * (0.75 + recoilRand() * 0.5) * (s.ads ? 0.6 : 1);
    const raised = clamp(input.pitch + kick, -1.45, 1.45);
    if (ev.fired === 0 || ev.fired === 3) G.aimRecovery = Math.min(0.055, (G.aimRecovery || 0) + (raised - input.pitch) * 0.7);
    input.pitch = raised;
    input.yaw += (recoilRand() - 0.5) * W.recoil * 0.6;
    G.shake = Math.min(1, G.shake + (ev.fired === 1 ? 0.35 : 0.04));
    scareBirds(s.x, s.z, 60);
    if (W.kind === 'hitscan') {
      if (W.pellets) {   // a shotgun: every pellet where the server traces it (pelletDirection); the first one's sound is the shot's
        const seed = shotSeed(G.myId, inp.seq);
        for (let k = 0; k < W.pellets; k++) {
          const d = pelletDirection(dir, k, W.pellets, W.pelletSpread, seed, pelletTmp), h = traceLocal(eye, d, W.range);
          if (h.kind) fx.impact(h.x, h.y, h.z, h.n[0], h.n[1], h.n[2], h.kind, h.color, h.surface);
          if (h.kind === HIT.BOX) addHitDecal(h.x, h.y, h.z, h.n[0], h.n[1], h.n[2]);
          if (h.kind === HIT.PLAYER) bloodSpray(h.x, h.y, h.z, d[0], d[1], d[2], 0.6);
          if (h.kind && h.t < 40 && k < 3) audio.impact([h.x, h.y, h.z], h.kind, h.surface);
        }
      }
      const hit = W.pellets ? null : traceLocal(eye, dir, W.range);
      G.shotN = (G.shotN || 0) + 1;
      if (hit && G.shotN % 4 === 1) fx.tracer(mz[0], mz[1], mz[2], hit.x, hit.y, hit.z, 0.7);   // every 4th round is a tracer
      if (hit?.kind) fx.impact(hit.x, hit.y, hit.z, hit.n[0], hit.n[1], hit.n[2], hit.kind, hit.color, hit.surface);
      if (hit?.kind === HIT.BOX) addHitDecal(hit.x, hit.y, hit.z, hit.n[0], hit.n[1], hit.n[2]);
      if (hit?.kind === HIT.PLAYER) bloodSpray(hit.x, hit.y, hit.z, dir[0], dir[1], dir[2]);
      if (hit?.kind && hit.t < 40) audio.impact([hit.x, hit.y, hit.z], hit.kind, hit.surface);
      if (ev.fired !== 1) ejectOwnCase(s, ev.fired, eye);
      if (ev.fired === 0) G.barrelHeat = Math.min(1, (G.barrelHeat || 0) + (W.id === 'lmg' ? BARREL_HEAT.lmg : BARREL_HEAT.rifle));   // (the barrel warming: vmHeat)
    }
  }
  if (ev.threw) { audio.throwSound(null); G.throwT = G.time; G.throwWhat = 2; }   // (the left hand's lob: the viewmodel)
  if (ev.reloadStarted) { audio.reload('release'); G.reloadTac = (s.mag[s.weapon] || 0) > 0; }   // (rounds left in it: a tactical reload, the charging handle left alone - the viewmodel)
  if (ev.magSeated) audio.reload('seat');
  if (ev.reloaded && !G.reloadTac) audio.reload('ready');   // (the bolt: only when it ran dry)
  if (ev.jumped) audio.step(null, true, false);
  if (ev.climbed) moveSound(ev.climbed, null);
  if (ev.slid) moveSound(MOVE.SLIDE, null);
  if (ev.landed > 4) { audio.step(null, true, false); G.recoilV -= 0.4; G.shake += Math.min(0.4, ev.landed / 30); }
  if (ev.chute) { G.chuteAt = G.time; G.chuteYaw = input.yaw; audio.chute(null); kick.vp -= 2.2; G.shake += 0.45; G.recoilV -= 0.9; }   // the canopy opening: the harness yanks the view down, hard
}

// ---------------- camera helpers ----------------
G.eyeH = PLAYER.eye;
// where the mast that fell on us lies: the nearest one down, a third of the way along its fall, on the ground
function mastFocus(me) {
  let best = null, bd = Infinity;
  for (const t of map.towers) { if (t.dir < 0) continue; const d = Math.hypot(t.x - me.x, t.z - me.z); if (d < bd) { bd = d; best = t; } }
  if (!best) return null;
  const [dx, dz] = towerDirVec(best.dir, best.yaw), x = best.x + dx * TOWER.height * 0.33, z = best.z + dz * TOWER.height * 0.33;
  return { x, y: map.heightAt(x, z) + 1, z };
}
const leanTmp = [0, 0, 0], leanTmp2 = [0, 0, 0], pelletTmp = [0, 0, 0], doorTmp = [0, 0, 0];
function camEye() {
  if (G.camEye) return G.camEye;
  const p = G.pred;
  return [p.x, p.y + G.eyeH, p.z];
}
function infantryEye() {
  const a = clamp(G.acc / DT, 0, 1);
  const p = G.prev, q = G.pred;
  const ls = leanShift(lerp(p.lean || 0, q.lean || 0, a), q.yaw, leanTmp);   // (leaning: the eye out to the side, eyePos)
  return [lerp(p.x, q.x, a) + G.visOff[0] + ls[0], lerp(p.y, q.y, a) + G.visOff[1] + G.eyeH + ls[1], lerp(p.z, q.z, a) + G.visOff[2] + ls[2]];
}
// a gun that traverses an arc (the HMG nest, the TOW, the transport's door guns): the view keeps to what the gun reaches, so its gunner can't
// look round past it (the sim clamps the gun, stepSeat; the excess is dropped, so turning back answers at once)
function arcView() {
  const v = G.predVeh;
  if (!v || !G.alive || G.pred.veh < 0) return;
  const T = VDEF[v.type].turret, S = VDEF[v.type].seats[G.pred.seat];
  let mid, arc, lo, hi;
  if (T?.arc && G.pred.seat === T.seat) { mid = v.yaw; arc = T.arc; lo = T.minPitch; hi = T.maxPitch; }
  else if (S?.door) { mid = doorFacing(v, S); arc = DOOR_GUN.arc; lo = DOOR_GUN.minPitch; hi = DOOR_GUN.maxPitch; }
  else if (S?.face !== undefined) { mid = wrapAngle(v.yaw + S.face); arc = S.arc; lo = -1.2; hi = 1.2; }   // (a bomber's turrets: shared/vehicles.js seatAim)   // the transport's door guns: out of their own side (turning with the helicopter)
  else if (VDEF[v.type].rail && G.pred.seat === 1) { mid = v.yaw; arc = Math.PI - WAGON_MG.clear; lo = WAGON_MG.minPitch; hi = WAGON_MG.maxPitch; }   // an armoured wagon's machine gun: not back over the locomotive
  else return;
  const d = wrapAngle(input.yaw - mid);
  input.yaw += clamp(d, -arc, arc) - d;
  input.pitch = clamp(input.pitch, lo, hi);
}
function myVehicleRender() { return G.pred.veh >= 0 ? G.vehicles.get(G.pred.veh) : null; }

const camSeatA = [0, 0, 0], camSeatB = [0, 0, 0];
const HELI_CAM = { back: 13, up: 3.2 };
const PLANE_CAM = { back: 42, up: 9 };
const BOW_CAM = { back: 1.75, up: 0.85 }, TAIL_CAM = [0, 1.35, 11.75];   // (from the bow gun's pivot; in the bomber's frame, z aft)
const FLAK_CAM = { back: 5.5, close: 2.5, up: 1.9, rise: 2.4 }, PIT_CAM = { back: 2.6, close: 1.2, up: 2.1, rise: 1.2 }, HFLAK_CAM = { back: 8, close: 3.5, up: 2.2, rise: 2.6 };   // (HFLAK_CAM: a hill bunker's heavy flak, over its turret on the roof)   // (PIT_CAM: a bunker's gun - over the gunner's shoulder, inside its pit: further back the pillbox's roof stood behind it, its sandbags and net filling the view)   // (an AA gun's view: m behind it, and less looking straight up; m over its pivot, and more)   // (a strike round's bomber: its pilot's chase view)   // a helicopter's chase view (m behind, over its base): the pilot's, and its door gunners'
// How far behind a machine gun its gunner's eye stands, along the aim: `back`, closing in as he aims up so the eye never
// sinks more than GUN_DROP. At a helicopter overhead it had gone down into the gunner's back, the tank's turret, the deck:
// black. Kept on the gun's line, not held up level behind it, which put the crosshair 2 m (a wagon's 6 m) over the rounds.
const GUN_DROP = 0.35, TURRET_DROP = { [VT.TANK]: 2.2, [VT.APC]: 0.9, [VT.TRAIN_CAR]: 0.9 };   // (the tank's hardly closes in: only out of the grass)
const PENNANT_NEAR = 2;   // m from the eye: a pennant nearer than this isn't drawn
const gunBack = (back, pitch, drop = GUN_DROP) => (pitch > 0 ? Math.min(back, drop / Math.sin(pitch)) : back);
function vehicleCamera(rv, yaw, pitch, seat = G.pred.seat) {
  const S = VDEF[rv.type].seats[seat];
  const cp = Math.cos(pitch), d = [-Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp];
  let eye;
  if (S.cam === 'turret') {   // over the turret, behind it (the tank's, the APC's, the AA gun's)
    // (closing in as the gun goes up, as behind a machine gun: a 30 mm's had gone down behind the hull or under the wagon, the
    // tank's into the grass; past the gun's own limit only the view goes on up, from where it stood there)
    const T = VDEF[rv.type].turret, P = T.pivot, p = Math.min(pitch, T.maxPitch), c = Math.cos(p);
    const back = gunBack(rv.type === VT.APC ? 7 : 8.5, p, TURRET_DROP[rv.type]), pv = turretPoint(rv, P[0], P[1], P[2]);
    eye = [pv[0] + Math.sin(yaw) * c * back, pv[1] + 1.7 - Math.sin(p) * back, pv[2] + Math.cos(yaw) * c * back];
  } else if (S.cam === 'flak') {   // an anti-aircraft gun (the FLAK-2, a bunker's pit gun): behind it on the level, rising and closing in as it
    // elevates, so the sky fills the view with the gun low in it - along the aim, as the turret's, it went under the gun,
    // into the pit and the pillbox behind it - and pulled in short of anything built between it and the gun
    const T = VDEF[rv.type].turret, pv = toWorld(rv.x, rv.y, rv.z, rv.turret, T.pivot[0], T.pivot[1], T.pivot[2], [0, 0, 0]);
    const C = rv.type === VT.HFLAK ? HFLAK_CAM : VDEF[rv.type].bunker ? PIT_CAM : FLAK_CAM, up = Math.max(0, Math.sin(pitch)), back = C.back - C.close * up, lift = C.up + C.rise * up;
    const hx = -Math.sin(yaw), hz = -Math.cos(yaw), o = [pv[0], pv[1] + 1.2, pv[2]];
    eye = [pv[0] - hx * back, pv[1] + lift, pv[2] - hz * back];
    const ex = eye[0] - o[0], ey = eye[1] - o[1], ez = eye[2] - o[2], L = Math.hypot(ex, ey, ez);
    const hit = map.raycast(o[0], o[1], o[2], ex / L, ey / L, ez / L, L, true);
    if (hit.t < L) { const k = Math.max(0.15, (hit.t - 0.35) / L); eye = [o[0] + ex * k, o[1] + ey * k, o[2] + ez * k]; }
  } else if (S.cam === 'gun') {
    if (rv.type === VT.JEEP) {
      // jeep gunner: over the standing gunner's helmet, looking along the gun (which turns under the view)
      const g = mat4.transformPoint(vehicleBody(rv, riderBody), JEEP_MG[0], JEEP_MG[1], JEEP_MG[2]);   // (the gun as drawn: on the tilted hull)
      const back = gunBack(2.5, pitch);
      eye = [g[0] - d[0] * back, g[1] + 0.85 - d[1] * back, g[2] - d[2] * back];
    } else if (rv.type === VT.BOAT) {
      // the boat's bow gunner: over his shoulder, on the hull as drawn (3.4 m back, as the others', was inside the helmsman)
      const g = mat4.transformPoint(vehicleBody(rv, riderBody), BOAT_MG[0], BOAT_MG[1], BOAT_MG[2]), back = gunBack(BOW_CAM.back, pitch);
      eye = [g[0] - d[0] * back, g[1] + BOW_CAM.up - d[1] * back, g[2] - d[2] * back];
    } else if (rv.type === VT.BOMBER && S.face) {
      // a bomber's tail gunner: from just over the guns, clear of the tail - behind them along the aim lay the fin and tailplane
      const g = mat4.transformPoint(vehicleBody(rv, riderBody), TAIL_CAM[0], TAIL_CAM[1], TAIL_CAM[2]);
      eye = [g[0], g[1], g[2]];
    } else if (VDEF[rv.type].heli && S.door) {
      // a helicopter's door gun: as far out and as high as the pilot's view, behind the gun along the aim - close in, the
      // cabin had filled the screen. (The crosshair's a little over the gun's line: aimMarker shows where it hits)
      const m = seatMuzzle(rv, seat, yaw, pitch, [0, 0, 0]);
      eye = [m[0] - d[0] * HELI_CAM.back, rv.y + HELI_CAM.up - d[1] * HELI_CAM.back, m[2] - d[2] * HELI_CAM.back];
    } else {
      const m = seatMuzzle(rv, seat, yaw, pitch, [0, 0, 0]);
      { const sp = VDEF[rv.type].seats[seat].pos, lv = seatWorld(rv, seat, camSeatA), tl = seatPointDrawn(rv, seat, sp[0], sp[1], sp[2], camSeatB);
        m[0] += tl[0] - lv[0]; m[1] += tl[1] - lv[1]; m[2] += tl[2] - lv[2]; }   // the seat as drawn, on the tilted hull (the sim's muzzle is level)
      const top = rv.type === VT.BOMBER;   // (the bomber's top gunner: ahead of the aerial's mast, a little over his dome - 3.4 m behind the guns the mast stood in his view ahead)
      const lift = top ? 0.4 * clamp(1 - pitch / 0.6, 0, 1) : rv.type === VT.TANK ? 0.85 : VDEF[rv.type].rail ? 2.0 : VDEF[rv.type].fixed ? 1.1 : 0;   // tank MG: sit higher so the turret roof doesn't fill the view; an emplacement's: over the gunner's helmet
      // (an armoured wagon's machine gun: further back and up, nearer the 30 mm's view over its turret - 3.4 m behind it the
      // gunner and the wagon's wall filled the view)
      const reach = VDEF[rv.type].rail ? WAGON_MG.barrel : 1.1, back = reach + gunBack((VDEF[rv.type].rail ? 7 : top ? 2.3 : 3.4) - reach, pitch);   // (reach: from the seat, or the wagon gun's pivot, to the muzzle)
      eye = [m[0] - d[0] * back, m[1] - d[1] * back + lift, m[2] - d[2] * back];
    }
  } else if (S.cam === 'chin') {
    const m = seatMuzzle(rv, seat, yaw, pitch, [0, 0, 0]);
    eye = [m[0] - d[0] * 0.9, m[1] - d[1] * 0.9 + 0.1, m[2] - d[2] * 0.9];
  } else if (S.cam === 'heli') {
    eye = [rv.x - d[0] * HELI_CAM.back, rv.y + HELI_CAM.up - d[1] * HELI_CAM.back, rv.z - d[2] * HELI_CAM.back];
  } else if (S.cam === 'plane') {   // a bomber's pilot: a chase view well back and over it (31 m of wing)
    eye = [rv.x - d[0] * PLANE_CAM.back, rv.y + PLANE_CAM.up - d[1] * PLANE_CAM.back, rv.z - d[2] * PLANE_CAM.back];
  } else if (S.cam === 'bombsight') {   // the bombardier: from the glazed nose, looking where they look (down, mostly)
    eye = toWorld(rv.x, rv.y, rv.z, rv.yaw, 0, -0.6, 10.6, [0, 0, 0]);
  } else {
    eye = [rv.x - d[0] * 7.5, rv.y + 2.6 - d[1] * 7.5, rv.z - d[2] * 7.5];
  }
  eye[1] = Math.max(eye[1], map.heightAt(eye[0], eye[2]) + 0.5);
  return eye;
}

// ---------------- frame ----------------
let lastFrame = performance.now();
// BF.prof(seconds): where a frame's CPU time goes, by stage (pm marks below) and by render pass (renderer.pmark).
// Off unless asked for; the marks then cost a clock read (frameStages, below).
const prof = new FrameProfiler();
const guard = new FrameGuard();   // (guard.js: a stage of the frame that throws is left out, the picture goes on)
// Every frame also times its own stages, outside the profiler (a clock read per mark), so a hitch in telemetry's log
// says where its time went (frameStages, notes()): the profiler runs a few seconds in twenty, and the slowest frames
// phones sent from a party session - 100-1500 ms of the page's own work - fell outside it with nothing to say.
// (cur: label -> { v: ms this frame, seq: the frame it's from }, kept: a Map cleared each frame makes a new table, and
// a number set as a Map's value is boxed - ~50 of each a frame, for nothing most frames)
const frameStages = { t: 0, seq: 0, cur: new Map() };
// telemetry is gathering (public/js/telemetry.js onLive): while it isn't - off on this device, or paused by the admin -
// frames neither time their stages nor note what they did, so switching it shows what it costs
let telLive = false;
// a showpiece's own CPU in BF.prof, as 'sp.<name>' (while profiling with BF.profShow = true - telemetry's samples set it, showMs; their sum is
// then the 'showpieces' stage, which keeps only what's after the last of them)
function spm(label) { if (prof.on && window.BF?.profShow) prof.mark('sp.' + label); }
function stageAdd(label, ms) {
  const fs = frameStages;
  let h = fs.cur.get(label);
  if (!h) fs.cur.set(label, h = { v: 0, seq: -1 });
  if (h.seq !== fs.seq) { h.seq = fs.seq; h.v = 0; }
  h.v += ms;
}
function pm(label) {
  if (telLive) { const t = performance.now(), fs = frameStages; stageAdd(label, t - fs.t); fs.t = t; }
  if (prof.on) prof.mark(label);
}
// a frame's stages of 3 ms or more, slowest first, for a hitch's entry (the time after the last mark: 'unmarked')
function slowStages() {
  const fs = frameStages, out = {}, tail = performance.now() - fs.t;
  if (tail >= 3) stageAdd('unmarked', tail);
  const now = [...fs.cur].filter(([, h]) => h.seq === fs.seq).map(([k, h]) => [k, h.v]);
  for (const [k, v] of now.sort((x, y) => y[1] - x[1])) { if (v < 3) break; out[k] = Math.round(v * 10) / 10; }
  return out;
}
const profile = (seconds = 5) => prof.run(seconds, { start: (acc) => { renderer.prof = acc; }, stop: () => { renderer.prof = null; } });

// What each frame did, for telemetry's hitch log: a frame over 100 ms is sent with its own notes and the frame
// before's (a long gap is usually the previous frame's GPU work or a task between them): world events played,
// static patch or full rebuild, first use of a shader program, render targets reallocated, a burst of particles.
const frameNotes = { cur: new Map(), prev: new Map(), parts: 0, reallocs: 0, shadow: 0 };
function note(k, n = 1) { if (telLive) frameNotes.cur.set(k, (frameNotes.cur.get(k) || 0) + n); }
const EVENT_NAME = Object.fromEntries(Object.entries(E).map(([k, v]) => [v, k.toLowerCase()]));
Program.onFirstUse = (p) => note('first use: ' + (p.name || 'program'));
// The GPU's time for a whole frame, where the browser has no GPU timer (Safari, iPhones): a few frames each drawn four
// times back to back and waited for once (the benchmark's method, bench.js), the time divided. Never in live play:
// only on the title's view of the battle, the deploy screen or the pause menu, where a short stall costs nothing (the
// four-fold frames take ~half a second) - on the deploy screen's still overhead view, not the death cam. Resolves { ms, cpu, frames, size, preset, mode } (medians), or null.
function gpuProbe({ frames = 6, warm = 2, repeat = 4, timeout = 4000 } = {}) {
  // (not over the death cam or the killcam either - dead, but a moving camera the player is watching: the probe's
  // half second of four-fold frames had landed on the killcam's flight once a minute, the stutter phones saw there.
  // Dead, only once the camera has settled on the overview, G.overhead 1)
  const live = G.inGame && !G.menuOpen && (G.alive || G.overhead < 1);
  if (!renderer || live || G.benchHook || G.benching || G.mapOpen || document.hidden || (!G.inGame && !G.spectating)) return Promise.resolve(null);   // (the title's offline scenery draws no hook)
  const mode = !G.inGame ? 'title' : G.menuOpen ? 'menu' : 'deploy';
  return new Promise((resolve) => {
    const ms = [], cpu = [];
    let i = -warm;
    const done = (r) => { clearTimeout(guard); if (G.benchHook === hook) G.benchHook = null; renderer.benchSync = false; renderer.benchRepeat = 1; if (r) probeSeen = { ms: r.ms - r.cpu, px: renderer.w * renderer.h, preset: r.preset, relief: r.relief, at: performance.now() }; resolve(r); };
    const med = (a) => { const s = [...a].sort((x, y) => x - y); return Math.round(s[s.length >> 1] * 100) / 100; };
    const hook = (t) => {
      if (i >= 0) { ms.push(t); cpu.push(renderer.benchCpuMs); }
      if (++i >= frames) done({ ms: med(ms), cpu: med(cpu), frames: ms.length, repeat, size: `${renderer.w}x${renderer.h}`, preset: renderer.viewPreset || renderer.stepPreset || renderer.qualityName, relief: renderer.relief || 0, mode });   // (preset: the one drawn - the title's and the deploy map's are lighter)
    };
    const guard = setTimeout(() => done(null), timeout);   // (the title's own scenery draws no hook: nothing to time)
    renderer.benchSync = true; renderer.benchRepeat = repeat; G.benchHook = hook;
  });
}
// each frame's own work (the callback from start to end) and how late it started after the frame's timestamp, for
// telemetry: beside the interval between frames they say whether a slow frame is this page's work or a wait on the
// browser and the GPU
function frame(now) {
  requestAnimationFrame(frame);
  const A = drawAhead, on = A.test ? A.test.ahead : aheadNow();
  if (renderer) stateOf(renderer.gl).eager = A.test ? A.test.early : on;
  if (A.waiting) return;   // (the last one is still to be drawn)
  if (on) A(now); else frameNow(now);
}
// Drawn ahead: Safari on an iPhone takes a frame's steps one after another - the page's work, its own handing over, the GPU -
// and asks for the next once all are done, so ~12 ms of work came out as frames of 19-21. Worked out and drawn in a task right after
// the browser has taken the last one, a frame is under way while that is shown, and is there when it asks. What the 60 fps list
// asks for (PHONE_60's `ahead`), on the title too once the poster's gone; the GPU given each pass as it's called for with it
const aheadNow = () => !!(gov?.P?.ahead && renderer?.apple && G.posterGone && !renderer.benchSync);
function drawAhead(now) {
  const A = drawAhead;
  if (!A.port) { const c = new MessageChannel(); c.port1.onmessage = (e) => { A.waiting = false; frameNow(e.data); }; A.port = c.port2; }
  A.waiting = true; A.port.postMessage(now);
}
function frameNow(now) {
  const t0 = performance.now(), tl = telLive;
  if (tl) {
    { const n = frameNotes, c = n.prev; n.prev = n.cur; n.cur = c; if (c.size) c.clear(); }   // (an empty Map isn't cleared: clear() makes it a new table)
    frameStages.seq++; frameStages.t = t0;
  }
  drew = false;
  try { guard.at('frame'); frameBody(now); } catch (e) {   // (thrown outside every stage: the camera's own code, say)
    guard.fail('frame', e); guard.run('spare frame', spareFrame);
    input.endFrame();   // (a key's press spent: kept, it could bring on the same error every frame)
  } finally {
    if (tl) frameEnd(t0, now);
  }
}
// The frame when frameBody threw before it drew: the world as it was last written, from the player's own eyes on foot (they
// still see where they look and walk; no weapon: it was posed for the last frame's camera), else from the last camera
let drew = false, lastDrawn = null, drawMs = 0;   // (drawMs: how long the last frame's drawing calls took)
const drawWait = new DrawWait();
const drawFrame = (f) => { drew = true; renderer.draw(f); };
// the title's first picture on an Apple device a step at a time (renderer.js FIRST_STEPS), the menu live in between: true while there
// are steps to go. Drawn by whichever comes first, the live battle or the scenery that stands in for it (renderMenu). How long each took goes with the boot telemetry's first frame (`step n`)
function firstSteps(f) {
  if (!renderer.apple || G.inGame) return false;
  const S = G.firstStep ||= { n: 0, ms: {} }, pace = renderer.pace;
  if (!pace.done()) return true;   // (each waits till the one before is done: queued all at once, they stop the page as one)
  if (!S.n && renderer.learnSome(30)) return true;
  if (S.n) S.ms[`step ${S.n}`] = Math.round(pace.ms);
  if (S.n >= FIRST_STEPS.length) return false;
  renderer.skip = FIRST_STEPS[S.n++];
  try { renderer.draw(f); } finally { renderer.skip = {}; }
  pace.begin(STEP_WORK[S.n - 1], true);   // (the menu isn't in yet)
  const el = document.querySelector('#loading span'); if (el && !G.posterGone) el.textContent = `Preparing the picture · ${S.n}/${FIRST_STEPS.length}`;
  return true;
}
// The rest of the shaders, once that first picture is whole: built behind the poster, which stays up over it - the menu's in - for as
// long as that takes, with nothing drawn meanwhile. Built one a frame with the battle running, each had stopped the picture: the
// title's first five seconds on an iPhone were 0.4-1.2 s apiece of standing still. True while it goes on; the match list
// opened, a match joined or REST_MAX passed, the picture comes at once and warmShaders goes on with what's left
const REST_MAX = 8000;
function restBehindPoster(f) {
  const S = G.firstStep;
  if (!S || S.over) return false;
  const now = performance.now();
  if (!S.rest) { S.rest = now; S.over = renderer.pace.quick(); if (S.over) return false; renderer.gentle = true; }   // (kept from the last visit: the picture at once)
  if (!G.inGame && !lobby.isOpen && !G.posterGone && now - S.rest < REST_MAX) {
    if (renderer.buildSome() || !renderer.allWarm() || renderer.rehearseSome(f)) return true;
  }
  S.over = true; S.ms.rest = Math.round(now - S.rest); renderer.gentle = false; renderer.letIn();
  if (renderer.allWarm()) boot('all shaders built');
  return false;
}
// The shaders left for later compiled, and off live play (`calm`) drawn with once (renderer.prewarm), so play never meets one for the
// first time: only those reported compiled, never a frame blocked on one still compiling; cheap once all are warm (programs made
// later join them)
function warmShaders(calm) {
  if (renderer.oneByOne && calm && renderer.prewarm(true)) return;   // (first what is in, then the next: asked for anything while that is being built, the page stops: Firefox)
  renderer.moreShaders(false, calm);
  if (calm && !renderer.oneByOne) renderer.prewarm(true);
}
// What the first frame would otherwise do on top of drawing, done in the frames before it that only wait for the shaders: the clouds'
// shadow, then a house's daylight a frame
let aheadAt = 0;
function meanwhile() {
  if (!aheadAt++) cloudBytes(); else if (map && renderer) renderer.updateRooms(G.visAlive, true);
}
function spareFrame() {
  if (drew || !map || !renderer || !lastDrawn || glLoss.down) return;
  let cam = lastDrawn.cam;
  if (G.alive && G.inGame && !(G.pred.veh >= 0)) {
    cam = { ...cam, pos: infantryEye(), yaw: input.yaw, pitch: input.pitch, roll: 0 };
    vm.reset(); vmGlass.reset(); vmPartCount = 0; charFrame.vm = null; G.camEye = cam.pos;
  }
  drawFrame({ ...lastDrawn, cam, time: G.time, vmParts: { data: VM_PARTS, count: vmPartCount } });
}
function frameEnd(t0, now) {   // (telemetry's notes for the frame just drawn, and its own work: only while telemetry gathers)
  if (renderer && renderer.reallocs !== frameNotes.reallocs) { note('render targets reallocated'); frameNotes.reallocs = renderer.reallocs; }
  if (fx) { const d = fx.count - frameNotes.parts; if (d > 150) note('particles +', d); frameNotes.parts = fx.count; }
  if (renderer && (renderer.stats.shadowStatic || 0) !== frameNotes.shadow) { note('shadow re-cast'); frameNotes.shadow = renderer.stats.shadowStatic || 0; }   // (the static shadow cache drawn again: the camera's moved a step, the sun or the world changed)
  telemetry?.work(performance.now() - t0, t0 - now);
}
// the score's level for what's on screen: full on the title, dimmer in the title's lobby, on the deploy screen, the
// round-end card and the pause menu, none in live play (fading out over a few seconds, back when play stops); it skips
// the world's sounds' gate and muffling (audio.mix), and the title plays no sound of the battle it watches
const MUSIC_AT = { title: 1, lobby: 0.6, deploy: 0.6, roundEnd: 0.8, menu: 0.6, play: 0 };
// the beds' and cues' levels (times Settings > Music): quiet under the battle, the compressor ducking them further
const CUE_AT = { start: 0.55, end: 0.9, losing: 0.4, last: 0.5, bedOff: 0.75 };   // bedOff: a bed on the deploy screen or menu, of its level
function musicLevel() {
  const at = !G.inGame ? (lobby?.isOpen ? 'lobby' : 'title') : G.phase === 1 ? 'roundEnd' : G.menuOpen ? 'menu' : !G.alive || !hud.el.deploy.hidden ? 'deploy' : 'play';
  if (G.inGame) loadCues();
  const k = music.off ? 0 : settings.music;
  // how the round stands for us: the last tickets (either side nearly out) or losing (ours under a quarter, behind)
  const st = G.startTickets || START_TICKETS, ours = G.tickets?.[G.team] ?? st, theirs = G.tickets?.[1 - G.team] ?? st;
  const pressure = !G.inGame || G.phase !== 0 ? null : Math.min(ours, theirs) <= Math.max(8, st * 0.06) ? 'last' : ours <= st * 0.25 && ours < theirs ? 'losing' : null;
  const bedOn = pressure && (at === 'play' || at === 'deploy' || at === 'menu');
  for (const b of ['losing', 'last']) {
    const bv = bedOn && pressure === b ? k * CUE_AT[b] * (at === 'play' ? 1 : CUE_AT.bedOff) : 0;
    if (bv !== cues[b].target) cues[b].level(bv, bv > cues[b].target ? 2.5 : 1.5);
  }
  // the sting: the first time in a round we're on the ground (on joining, too)
  // (only just after spawning: a cue still loading by then is skipped this round rather than played late)
  if (at === 'play' && G.stingRound !== G.roundSeq && (G.time - (G.spawnedAt ?? G.time) > 6 || cues.start.play(k * CUE_AT.start))) G.stingRound = G.roundSeq;
  const cueOn = cues.won.playing || cues.lost.playing;
  const v = music.off || cueOn || bedOn ? 0 : MUSIC_AT[at] * settings.music;   // (the score waits for a round-end cue, and gives way to a bed)
  if (v !== music.target) music.level(v, v > music.target ? 1.5 : 1.2);
  audio.world(G.inGame ? 1 : 0, G.inGame ? 0.4 : 0.15);
}
// The smoke and dust a device class may have alive at once, before the CPU level's share of it (fx.budget): an iPhone's
// fights on Quiet Bend had 4,100-4,400 particles alive and spent 21-23 ms of CPU a frame on them (the pool's 5,000
// had been every device's budget, C3's share being all of it). Smoke screens (keep) have their own room, keepMax.
const PART_CAP = { phone: 1500, tablet: 2000 };
const flashSeen = (x, y, z, r) => renderer.sphereVisible(x, y, z, r);   // (fx.flashSeen: the view's frustum, last frame's)
const stepFx = (dt) => fx.update(dt * fxRate(), renderer.E.wind);
function frameBody(now) {
  if (glLoss.down) { lastFrame = now; musicLevel(); return; }   // (the context lost: nothing drawn until it's rebuilt; the network goes on underneath)
  if (prof.on) prof.t = performance.now();   // (every frame restarts the profiler's clock, the menu's too: a mark there - the static rebuild's - mustn't count the time since the last game frame; prof.frame() below counts the frame)
  const raw = now - lastFrame;
  if (renderer && !gov) startGovernor();
  try { gov?.tick(now); } catch (e) { guard.fail('governor', e); }
  if (layStatic()) { input.endFrame(); return; }
  // frame pacing: the governor skips refreshes to hold its frame rate (an even divisor of the refresh)
  // dev (the model lab's reel, BF.fixedDt = seconds): every frame is that step of game time, however fast or slowly
  // frames come, and none is paced away - so a recorded scene is the same frames on any machine, in view or not
  const fixed = window.BF?.fixedDt > 0 ? window.BF.fixedDt : 0;
  if (gov && !shotTest?.free && !fixed && !gov.shouldDraw(now)) return;   // (the frame test lets frames run as fast as they come)
  // a benchmark freezes the battle (G.benchFreeze, bench.js): snapshots and world events are held, the timeline stays
  // where it was and the world steps a hair's breadth, so every frame of every configuration draws the same scene
  // (soldiers, smoke and shots don't walk in and out of view between configurations); let go, held shots are dropped
  // and the other events play as stale ones do
  // (G.benchFreeze 'battle', the device tests': the battle held as well, but the frame's own time runs, so the test's
  // own blasts and shots play out and die down)
  const freeze = !!G.benchFreeze;
  if (!freeze && G.frozenTick != null) { G.frozenTick = null; G.events.remove((e) => e.type === E.SHOT || e.type === E.VFIRE); }
  const dt = freeze && G.benchFreeze !== 'battle' ? 1e-4 : fixed || Math.min(0.1, raw / 1000);
  lastFrame = now;
  telemetry?.frame(raw);
  musicLevel();   // (the title's, before the map is in too)
  if (!map || !renderer) return;   // (no renderer: the browser refused WebGL, graphicsFailed's card is up)
  G.frame++;
  const spectating = !G.inGame && G.spectating && net.state !== 'idle' && (net.snaps.length > 1 || !!G.snapA);   // title screen watching the live battle (keeps rolling while Deploy reconnects)
  if (G.toTitle) G.alive = false;   // Leave match: the soldier's snapshots still say alive until the socket goes; out of play all the same (no rifle, no vitals)
  input.blockGame = G.menuOpen || !G.inGame;   // a menu (pause or title) has the pad, not the soldier
  input.driveType = G.alive && G.predVeh && G.pred.seat === 0 ? G.predVeh.type : -1;   // (a pad drives a jeep on the triggers)
  input.pollGamepad(dt);
  arcView();
  if (input.device === 'pad') {   // the pad works whichever menu is up
    if (G.menuOpen) padMenu.update($('#pause .panel'), $('#resume'));
    else if (!G.inGame && !$('#menu').hidden) {   // the title: Menu / Options deploys, Y opens or folds the settings
      if (APP_HOME) { if (input.consume('KeyP') && !$('#play').disabled) $('#play').click(); padMenu.update($('#menu .panel'), $('#play')); }
      else {
        if (input.consume('KeyP') && !$('#play').disabled) $('#play').click();
        if (input.consume('PadY')) { toggleSettings(); padMenu.setFocus(settingsEl.querySelector('summary')); }
        padMenu.update($('#menu .panel'), $('#play'));
      }
    }
    else if (!G.inGame && lobby.isOpen) {   // the title's match list: Y makes a match (its button's badge)
      if (input.consume('PadY') && !selPicker.isOpen) $('#createMatch').click();
      padMenu.update($('#lobby .panel'), $('#lobbyJoin'));
    }
    else if (G.inGame && G.phase === 2 && !hud.el.deploy.hidden) padMenu.update(hud.el.deploy.querySelector('.panel'), hud.el.deployBtn);   // the match lobby: its settings, team, class, squad and START (nobody spawns yet)
    else padMenu.update(null);
  }
  // the title waits for the shaders without freezing: a frame that used a program still compiling would block the page
  // (menu, typing, the contours) until the driver finished it; until then nothing is drawn but the menu. So with the
  // road texture still in its worker: the land without roads isn't shown first
  // The wait has a limit, though: on a cold load (no driver shader cache) some drivers never report a program done
  // (ANGLE on Direct3D 11, Safari - telemetry had title screens black for good, while Deploy, which doesn't wait,
  // drew at once), so past TITLE_HOLD_MAX it draws anyway, freezing for whatever is left to compile rather than show
  // nothing for ever; each held frame flushes, for a driver that only gets on with queued work then
  // That "never" was mostly a long compile: telemetry from every Windows load (Intel and NVIDIA alike) had ANGLE report
  // all but `box` (and at times `terrain`) at 6 s and finish it 20-30 s later, the give-up then freezing the page for
  // all of that in the first draw's link check. So the hold goes on while the programs still come in (the last one
  // reported within GFX_STALL_MAX), up to GFX_HOLD_MAX in all, the menu live and the loading line saying how far along
  if (!G.inGame && (!renderer.programsReady() || renderer.roadPending)) {
    const now = performance.now();
    G.titleHold ||= now;
    const coming = gfxStillComing(now);
    if (!G.titleHoldGaveUp && (now - G.titleHold < TITLE_HOLD_MAX || coming)) { gfxLoadingLine(now); renderer.gl.flush(); guard.run('ahead', meanwhile); input.endFrame(); return; }
    if (!G.titleHoldGaveUp) {
      G.titleHoldGaveUp = true;
      const waiting = renderer.pendingPrograms();
      boot('title stopped waiting');
      console.warn(`[startup] drawing the title without waiting any longer: ${waiting.join(', ') || 'no programs'} not reported compiled${renderer.roadPending ? ', roads still painting' : ''}`);
      telemetry?.event('titleHold', { ms: Math.round(now - G.titleHold), waiting, roads: !!renderer.roadPending });
    }
  } else if (G.titleHold) { G.titleHold = 0; document.documentElement.classList.remove('slowGfx'); }
  if (!G.shadersReady) { G.shadersReady = true; boot('shaders ready'); }
  // then, before the title's first frame, the programs are drawn with once (renderer.prewarm), two a held frame while
  // the menu shows: Safari finished every program the first frame used inside its present (telemetry: a 270-330 ms
  // frame at +0.6 s on every load, the page's own work 5-27 ms of it). After the hold gave up it goes on, one program a
  // frame and with no time limit: ANGLE on Direct3D 11 compiles a program at its first draw whatever it reported, and
  // a cold load on an Intel ThinkPad drew ~25 programs for the first time in one frame that froze the page for 50 s;
  // one a frame, the menu still answers between them. Each one's time to the next frame goes out as telemetry
  // (`titleWarm`), so the dear ones can be found
  const slow = G.titleHoldGaveUp || renderer.light;   // (light: the driver's slow with them, renderer.js LIGHT)
  if (!G.inGame && !G.firstFrame && !G.titleWarmed && !renderer.apple && (slow || renderer.programsReady())) {   // (Apple's: firstSteps)
    const now = performance.now();
    G.titleWarm ||= now;
    renderer.resize();   // (the scene target the prewarm draws into, as the first frame will have it)
    if (slow) {
      const w = G.slowWarm ||= { ms: {}, name: null, at: now };
      if (!renderer.pace.done()) { input.endFrame(); return; }   // (the last one still being built: asked for anything now, the page would stand still)
      if (w.name) w.ms[w.name] = Math.round(now - w.at);
      w.name = renderer.prewarm(true) || renderer.prewarm(); w.at = performance.now();   // (the ones reported done first: a still-compiling one blocks its frame)
      if (w.name) { renderer.pace.begin(1, true); input.endFrame(); return; }
      telemetry?.event('titleWarm', { ms: Math.round(now - G.titleWarm), programs: w.ms });
    } else {
      let k = 0; while (k < 2 && renderer.prewarm()) k++;
      if (k && now - G.titleWarm < TITLE_WARM_MAX) { renderer.gl.flush(); guard.run('ahead', meanwhile); input.endFrame(); return; }
    }
    G.titleWarmed = true; boot('shaders warmed');
  }
  if (!G.firstFrame && !G.firstProf) {   // the first frame drawn, stage by stage (the boot telemetry's firstFrame): what it costs a phone
    prof.acc.clear(); prof.max.clear(); prof.on = true; prof.t = performance.now(); renderer.prof = prof.acc; G.firstProf = 1;
  } else if (G.firstProf === 1 && !G.firstFrame) { prof.acc.clear(); prof.t = performance.now(); }   // (a frame that drew nothing: start again)
  if (!G.inGame && !spectating) {
    // between connections after a live view (Deploy pressed, or the viewer coming back after Leave match): hold the
    // last frame rather than flash the offline scenery
    if (G.holdView && performance.now() - G.holdView < 8000 && net.state !== 'idle') { input.endFrame(); return; }
    renderMenu(dt); posterOut(performance.now()); input.endFrame(); return;
  }
  if (spectating && G.holdView && G.viewerBack && G.snapA) G.holdView = G.viewerBack = 0;   // the viewer's world is up again
  G.time += dt;
  tickSunClock();
  input.adsAmount = G.adsT;
  if (!spectating) guard.run('keys', handleUiKeys);
  const perfT0 = performance.now();
  prof.frame(perfT0);

  const renderTick = freeze ? (G.frozenTick ??= net.serverTick() - net.interpDelay()) : net.serverTick() - net.interpDelay();
  G.renderTick = renderTick;   // (what's drawn now, on the server's clock: smoke clouds age by it)
  if (net.state === 'open' && !net.loading) {   // (not while the next round's map downloads: the server isn't listening)
    G.acc += dt;
    if (G.acc > 0.25) G.acc = 0.25;
    while (G.acc >= DT) { G.acc -= DT; guard.run('sim', clientTick, renderTick); }
    if (G.outbox.length) { if (!spectating) net.sendInputs(G.outbox); G.outbox.length = 0; }
  }
  pm('sim');
  decayError(G.visOff, Math.exp(-dt * 12)); decayError(G.vehVisOff, Math.exp(-dt * 8)); decayError(G.loadVisOff, Math.exp(-dt * 8));

  guard.run('rooms', updateRooms);
  guard.run('remote', updateRemote, renderTick, dt);
  guard.run('remote vehicles', updateVehiclesRender, renderTick, dt);
  if (!freeze) for (let k = 0; k < 50 && !guard.run('events', processEvents, renderTick); k++);   // (an event that throws is spent: on with those after it)
  guard.run('lightning', updateLightning, dt);
  pm('remote+events');
  const night = renderer.E.night;
  const ve = visEnv(), lampsOn = night > 0.35 || ve.cloud > 0.9 && ve.rain > 0.5;
  if (lampsOn !== G.lampsOn) { G.lampsOn = lampsOn; G.staticDirty = true; }
  if (G.staticDirty && shelvesChecked) guard.run('shelves', checkShelves, false);
  guard.run('decals', syncDecals);
  pm('lamps+decals');
  if (G.staticDirty && !guard.run('static', updateStatic)) { G.staticDirty = false; G.staticFull ||= 'after an error'; }   // (left as it stands till the next change, then whole: a failing rebuild every frame would crawl)

  const s = G.pred;
  const inVeh = s.veh >= 0 && G.alive && myVehicleRender();
  // aiming down sights: a reload takes the weapon off the shoulder, so the view eases out of ADS for the reload and
  // back in once it's done (if aim is still held). Those two moves run on a critically damped spring (smooth start
  // and settle); ordinary aim in/out stays snappy. Visual only: the sim's ADS state (spread, speed) is untouched.
  const reloading = s.reload > 0 && s.alive;
  const adsWant = s.ads && s.alive && !inVeh && !reloading ? 1 - s.raise / RIFLE_HANDLING.raise : 0;
  if (reloading) G.adsReloadT = 0.45; else if (G.adsReloadT > 0) G.adsReloadT -= dt;
  if (G.adsReloadT > 0) {
    const rate = reloading ? 10.5 : 9, delta = G.adsT - adsWant;
    const slope = (G.adsV || 0) + rate * delta, decay = Math.exp(-rate * dt);
    G.adsT = clamp(adsWant + (delta + slope * dt) * decay, 0, 1);
    G.adsV = ((G.adsV || 0) - rate * slope * dt) * decay;
  } else {
    G.adsV = 0;
    G.adsT += (adsWant - G.adsT) * Math.min(1, dt * 14 * (s.weapon === 0 ? weaponIn(s, 0).aim ?? 1 : 1));   // (an optic or grip that comes up quicker or slower: aim)
  }
  const climbing = s.mv === MOVE.VAULT || s.mv === MOVE.MANTLE;
  G.crouchT += ((s.crouch || climbing ? 1 : 0) - G.crouchT) * Math.min(1, dt * 12);
  // a move's camera: over a wall the view rolls and dips a little with the body; in a slide it leans back and rolls
  // into the lead leg's side, the field of view a touch wider (eased in and out)
  const mvU = s.mv && s.mvDur ? s.mvT / s.mvDur : 0;
  G.mvCam = (G.mvCam || 0) + ((s.mv ? 1 : 0) - (G.mvCam || 0)) * Math.min(1, dt * (s.mv ? 14 : 6));
  if (s.mv) G.mvKind = s.mv;
  G.mvDip = climbing ? 0.85 * Math.sin(Math.PI * Math.min(1, mvU * 1.15)) : 0;
  G.mvRoll = G.mvKind === MOVE.SLIDE ? 0.07 * G.mvCam : climbing ? 0.09 * Math.sin(Math.PI * mvU) : (G.mvRoll || 0) * Math.max(0, 1 - dt * 8);
  G.mvPitch = G.mvKind === MOVE.SLIDE ? 0.05 * G.mvCam : climbing ? -0.06 * Math.sin(Math.PI * Math.min(1, mvU * 1.6)) : (G.mvPitch || 0) * Math.max(0, 1 - dt * 8);
  G.proneT = (G.proneT || 0) + ((s.prone ? 1 : 0) - (G.proneT || 0)) * Math.min(1, dt * 6);   // getting down/up takes ~0.4 s
  G.eyeH = lerp(lerp(PLAYER.eye, PLAYER.crouchEye, G.crouchT), PLAYER.proneEye, G.proneT);
  const hs = Math.hypot(s.vx, s.vz);
  G.bobAmt += ((s.onGround && hs > 0.5 && !inVeh ? Math.min(1.6, hs / PLAYER.walk) : 0) - G.bobAmt) * Math.min(1, dt * 8);
  G.bob += dt * hs * 1.9;
  const sprinting = !!(s.sprint && hs > 3 && G.alive);   // boolean: compared with the previous state below
  G.sprintT = (G.sprintT || 0) + ((sprinting ? 1 : 0) - (G.sprintT || 0)) * Math.min(1, dt * 5);
  // tiny head nudge on walk<->run: lean in and dip when pushing off, settle back up when easing off
  if (!Number.isFinite(G.sprintKick) || !Number.isFinite(G.sprintKickV)) { G.sprintKick = 0; G.sprintKickV = 0; }
  if (sprinting !== !!G.wasSprinting) { G.sprintKickV += sprinting ? -0.22 : 0.16; G.wasSprinting = sprinting; }
  springTo(G, 'sprintKick', 'sprintKickV', 0, dt, 90, 13);
  // landing: a dip through the knees on the eye and the gun (G.landKick, a spring), deeper the harder the fall
  if (!Number.isFinite(G.landKick)) { G.landKick = 0; G.landKickV = 0; }
  if (!s.onGround && G.alive && !inVeh) G.fallVy = Math.min(G.fallVy || 0, s.vy);
  else if (s.onGround && G.wasOnGround === false && G.alive && !inVeh && (G.fallVy || 0) < -2.5) G.landKickV -= Math.min(1, -(G.fallVy || 0) / 10) * LAND_KICK;
  if (s.onGround) G.fallVy = 0;
  G.wasOnGround = !!s.onGround;
  springTo(G, 'landKick', 'landKickV', 0, dt, 110, 15);
  if (s.onGround && G.alive && !inVeh) {
    G.lastStepDist += hs * dt;
    if (G.lastStepDist > (s.sprint ? 2.6 : 2.0)) {
      const onSnow = snowyGround(s.x, s.y, s.z);   // (or sand: soft, muffled steps)
      G.lastStepDist = 0; audio.step(null, true, s.crouch || G.env.wet > 0.4 || (onSnow && sandy()), onSnow && snowing() && s.y > (map.iceY ?? -9) + 0.05, footSurface(s.x, s.y, s.z));
      if (onSnow) footprint(s.x, s.y, s.z, Math.atan2(-s.vx, -s.vz), G.stepSide = -(G.stepSide || 1));
      if (G.env.wet > 0.4 && s.sprint) fx.wheelSpray(s.x, s.y, s.z, s.vx * 0.3, s.vz * 0.3, G.env.wet, false);
    }
  }
  G.stabT = Math.max(0, (G.stabT || 0) - dt / 0.38);
  const recoilRate = 13, slope = G.recoilV + recoilRate * G.recoil, decay = Math.exp(-recoilRate * dt);
  G.recoil = (G.recoil + slope * dt) * decay;
  G.recoilV = (G.recoilV - recoilRate * slope * dt) * decay;
  if (G.aimRecovery > 0 && G.alive && !inVeh) {
    const recovery = G.aimRecovery * (1 - Math.exp(-7 * dt));
    input.pitch = clamp(input.pitch - recovery, -1.45, 1.45); G.aimRecovery -= recovery;
  }
  const sx = clamp(input.lookDX * 1.5, -0.04, 0.04), sy = clamp(input.lookDY * 1.5, -0.04, 0.04);
  input.lookDX = 0; input.lookDY = 0;
  G.swayX += (sx - G.swayX) * Math.min(1, dt * 10); G.swayY += (sy - G.swayY) * Math.min(1, dt * 10);
  G.shake = Math.max(0, G.shake - dt * 2.2);
  G.flash = Math.max(0, G.flash - dt * 2.5);
  G.damageFx = Math.max(0, G.damageFx - dt * 1.4);
  G.aberr = Math.max(0, G.aberr - dt * 1.5);

  // ---- camera ----
  let eye = infantryEye();
  { // stairs: a step-up lifts the soldier a whole riser in one tick (shared/sim.js). The view starts that much lower
    // and catches up in ~60 ms - each stair still a distinct little rise, unlike the steady glide up a slope (which
    // climbs a few cm a frame and never builds any lag). Visual only: the predicted position is untouched.
    const y = eye[1] - G.eyeH, dy = G.stepPrevY === undefined ? 0 : y - G.stepPrevY;
    G.stepPrevY = y;
    if (G.pred.onGround && G.pred.veh < 0 && dy > 0.08 && dy < 0.7) G.stepLag = Math.max(-0.45, (G.stepLag || 0) - dy);
    else if (Math.abs(dy) > 0.7 || G.pred.veh >= 0) G.stepLag = 0;   // a respawn or a seat: no carry-over
    G.stepLag = (G.stepLag || 0) * Math.exp(-dt * 16);
    eye[1] += G.stepLag;
  }
  let yaw = input.yaw, pitch = input.pitch, roll = 0;
  if (G.deathPreview > 0) { G.deathPreview -= dt; G.alive = G.deathPreview <= 0; if (G.alive) G.deathCam = 0; }   // dev hook BF.previewDeath
  if (G.alive && (G.kc || G.kcTried)) { G.kc = null; G.kcTried = false; hud.killcamShow?.(false); }
  if (G.alive) kcReport(null); else if (!G.kc) kcReport('fall');   // (the killcam's frame report: the fall before it, for comparison)
  let deathFov = 0; G.overhead = 0;
  if (!G.alive && G.deathCam >= KC.start + DEATH_EXTRA && !G.kcTried) { G.kcTried = true; G.kc = makeKillcam(); }
  const kc = !G.alive && G.deathCam ? G.kc : null;
  // skipped (straight on to the rise) by jump as the overlay says - Space, a pad's A, or the touch screen's JUMP - on a
  // fresh press: a jump held as the soldier fell had skipped it unseen (the touch button wasn't asked at all)
  const kcJump = input.keys.has('Space') || !!(input.gp.buttons & BTN.JUMP) || !!input.touch?.jump;
  if (kc && kcJump && !G.kcJumpHeld && !kc.over) { kc.over = true; kc.skipped = true; }
  G.kcJumpHeld = kcJump;
  G.kcFocus = null;   // (the killcam's depth of field: on the killer - set below while it plays)
  if (!G.alive && !G.deathCam) {
    const oc = overheadCam(); eye = oc.pos; yaw = oc.yaw; pitch = oc.pitch; deathFov = oc.fov; G.overhead = 1;
  } else if (kc) {
    // the killcam (makeKillcam), then up to the overview from where it ended
    G.deathCam += dt;
    let kk = null;
    if (!kc.over) { const c = killcamStep(kc, dt); if (c) { kc.cam = { pos: c.pos.slice(), yaw: c.yaw, pitch: c.pitch }; kk = c.k; } else kc.over = true; }
    if (!kc.over) note(!kc.noted ? 'killcam start' : kc.view && kc.flyT < kc.fly ? 'killcam flight' : 'killcam');   // (the telemetry's hitch log: which part of it a slow frame was)
    kc.noted = true;
    kcReport(kc.over ? null : kc.view && kc.flyT < kc.fly ? 'flight' : 'replay');
    const baseFov = (settings.fov * Math.PI) / 180, oc = overheadCam();
    if (!kc.cam) { eye = oc.pos; yaw = oc.yaw; pitch = oc.pitch; deathFov = oc.fov; G.overhead = 1; }
    else if (!kc.over && kc.view && kc.flyT < kc.fly && kk) {
      // the flight in: from the ground where we fell, out and round the killer at a closing radius, looking at them,
      // over to their shoulder; the roll of the fall levels out first, the colour comes back on the way
      kc.flyT += dt;
      const u = clamp(kc.flyT / kc.fly, 0, 1), sm = (a, b, x) => { const v = clamp((x - a) / (b - a), 0, 1); return v * v * v * (v * (v * 6 - 15) + 10); };
      const a = kc.view, c = kc.cam, hx = kk.x, hz = kk.z, hy = kk.y + (kk.prone ? 0.4 : kk.crouch ? 1.0 : 1.45);
      const r0 = Math.max(0.5, Math.hypot(a.pos[0] - hx, a.pos[2] - hz)), r1 = Math.max(0.5, Math.hypot(c.pos[0] - hx, c.pos[2] - hz));
      const t0 = Math.atan2(a.pos[0] - hx, a.pos[2] - hz), t1 = Math.atan2(c.pos[0] - hx, c.pos[2] - hz);
      let dA = t1 - t0; dA -= Math.round(dA / (2 * Math.PI)) * 2 * Math.PI;   // the short way round
      const er = sm(0, 0.8, u), ea = sm(0.25, 1, u), eh = sm(0, 1, u);
      const rad = Math.exp(Math.log(r0) + (Math.log(r1) - Math.log(r0)) * er), ang = t0 + dA * ea;
      const lift = Math.sin(Math.PI * Math.min(1, u * 1.1)) * Math.min(10, 1.5 + r0 * 0.08);   // up out of the grass and over the cover
      eye = [hx + Math.sin(ang) * rad, lerp(a.pos[1], c.pos[1], eh) + lift, hz + Math.cos(ang) * rad];
      const g = map ? map.heightAt(eye[0], eye[2]) + Math.min(0.5, 0.1 + u * 2) : -1e9; if (eye[1] < g) eye[1] = g;   // (from the fallen eye's own height)
      const ly = Math.atan2(-(hx - eye[0]), -(hz - eye[2])), lp = Math.atan2(hy - eye[1], Math.max(0.5, Math.hypot(hx - eye[0], hz - eye[2])));
      const look = sm(0, 0.3, u), toShoulder = sm(0.62, 1, u);
      yaw = lerpAngle(lerpAngle(a.yaw, ly, look), c.yaw, toShoulder); pitch = lerp(lerp(a.pitch, lp, look), c.pitch, toShoulder);
      roll = (a.roll || 0) * (1 - sm(0, 0.45, u));
      deathFov = lerp(a.fov || baseFov, baseFov * 0.9, sm(0, 0.7, u));
      kc.inK = sm(0.1, 0.75, u); G.overhead = 0;
    }
    else if (!kc.over) { eye = kc.cam.pos; yaw = kc.cam.yaw; pitch = kc.cam.pitch; deathFov = baseFov * 0.9; G.overhead = 0; kc.inK = 1; }
    if (kc.cam && !kc.over) kc.last = { pos: eye.slice(), yaw, pitch, roll, fov: deathFov };   // (the rise starts from what was drawn: skipped mid-flight, too)
    else if (kc.cam) {
      kc.riseT += dt;
      const r = clamp(kc.riseT / KC.rise, 0, 1), e = r * r * (3 - 2 * r), rh = e * e * (1.6 - 0.6 * e), c = kc.last || kc.cam;
      roll = (c.roll || 0) * (1 - e);
      eye = [lerp(c.pos[0], oc.pos[0], e), lerp(c.pos[1], oc.pos[1], rh), lerp(c.pos[2], oc.pos[2], e)];
      yaw = lerpAngle(c.yaw, oc.yaw, clamp(e * 1.4, 0, 1)); pitch = lerp(c.pitch, oc.pitch, clamp(e * 2, 0, 1)); deathFov = lerp(c.fov ?? baseFov * 0.9, oc.fov, e);
      G.overhead = e;
      if (r >= 1 && !kc.deployed) { kc.deployed = true; if (!G.pred.alive && G.inGame) hud.showDeploy(true); }
    }
    hud.killcamShow?.(!kc.over && kc.inK > 0.5, kc.R >= kc.K - KC.slowFrom * TICK_RATE);
    if (kc.cam && !kc.over && kk) G.kcFocus = { d: Math.hypot(kk.x - eye[0], kk.y + 1.3 - eye[1], kk.z - eye[2]), k: kc.inK || 0 };
  } else if (!G.alive) {
    // death cam: hit jolt -> knocked back -> collapse sideways with a bounce -> find the killer and zoom in on them
    // -> pull out and up to the battlefield overview the deploy screen is drawn over
    G.deathCam += dt;
    // the collapse (hit -> on the ground, 0.68 s of script time) plays out over 0.68 + DEATH_EXTRA s; everything after
    // it runs at normal speed, just later
    const FALL = 0.68, T = G.deathCam < FALL + DEATH_EXTRA ? G.deathCam * FALL / (FALL + DEATH_EXTRA) : G.deathCam - DEATH_EXTRA, D = G.death || (G.death = { x: s.x, y: s.y, z: s.z, yaw: input.yaw, pitch: input.pitch, yaw0: input.yaw, side: 1 });
    const sm = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
    const killer = G.killFocus || (G.killer !== G.myId ? G.remote.get(G.killer) : null);   // a falling mast, or whoever shot us
    let ax = Math.sin(D.yaw0), az = Math.cos(D.yaw0);                  // knocked back away from the killer (else backwards)
    if (killer) { const dx = D.x - killer.x, dz = D.z - killer.z, l = Math.hypot(dx, dz); if (l > 0.5) { ax = dx / l; az = dz / l; } }
    D.kyaw = Math.atan2(ax, az);                                       // facing the killer
    // fall: gravity-eased drop to the ground, a little bounce on impact
    const f = clamp((T - 0.06) / 0.62, 0, 1), land = T - 0.68;
    let h = lerp(PLAYER.eye, 0.3, f * f);
    if (land > 0) h += Math.abs(Math.sin(land * 15)) * 0.08 * Math.exp(-land * 7);
    const push = 0.45 * (1 - Math.exp(-T * 9)) + 0.85 * f * f;
    const bodyY = fallingBody(D, dt);   // killed in mid-air: the view goes down with the body
    const ground = D.inVeh ? D.eye : [D.x + ax * push, bodyY + h, D.z + az * push];   // in a vehicle: no fall, start from the vehicle view
    // head: snaps back on the hit, then turns to find the killer
    const kick = D.inVeh ? 0 : 0.3 * Math.sin(Math.min(1, T / 0.18) * Math.PI) * Math.exp(-T * 2.6);
    let ty = D.yaw0, tp = -0.15;
    if (killer) { ty = Math.atan2(-(killer.x - ground[0]), -(killer.z - ground[2])); tp = Math.atan2(killer.y + 1.3 - ground[1], Math.hypot(killer.x - ground[0], killer.z - ground[2])); }
    const follow = 1 - Math.exp(-dt * 4 * sm(0.2, 0.8, T));
    D.yaw = lerpAngle(D.yaw, ty, follow); D.pitch = lerp(D.pitch, tp, follow);
    const gRoll = D.side * 1.2 * sm(0.08, 0.72, T) + (land > 0 ? Math.sin(land * 15) * 0.05 * Math.exp(-land * 7) * D.side : 0);
    // kill cam: lift out of the grass and glide in an arc to just in front of the killer, hold on them,
    // then rise to the battlefield overview
    const fly = killer ? sm(0.85, 1.75, T) : 0;
    let cam = ground, cyaw = D.yaw, cpitch = D.pitch + kick;
    if (killer) {
      const kd = Math.max(1, Math.hypot(killer.x - ground[0], killer.z - ground[2]));
      const ux = (ground[0] - killer.x) / kd, uz = (ground[2] - killer.z) / kd, stand = Math.min(8, kd * 0.5);
      const K = [killer.x + ux * stand, killer.y + 3.4, killer.z + uz * stand];     // above the cover they shoot from
      const arc = Math.sin(fly * Math.PI) * Math.min(14, 2 + kd * 0.12);
      cam = [lerp(ground[0], K[0], fly), lerp(ground[1], K[1], fly) + arc, lerp(ground[2], K[2], fly)];
      const ly = Math.atan2(-(killer.x - cam[0]), -(killer.z - cam[2]));
      const lp = Math.atan2(killer.y + 1.2 - cam[1], Math.max(0.5, Math.hypot(killer.x - cam[0], killer.z - cam[2])));
      const lk = sm(0.0, 0.3, fly);
      cyaw = lerpAngle(cyaw, ly, lk); cpitch = lerp(cpitch, lp, lk);
    }
    if (D.inVeh && !killer) { cyaw = D.cyaw; cpitch = D.cpitch; }   // vehicle death with no killer: hold the view, then rise
    const t0 = killer ? 3.05 : 1.2, r = sm(t0, t0 + 1.3, T);   // hold on the killer ~1.3 s before rising
    const oc = overheadCam();
    const rh = r * r * (1.6 - 0.6 * r);                                 // tilt down first, then climb away
    eye = [lerp(cam[0], oc.pos[0], r), lerp(cam[1], oc.pos[1], rh), lerp(cam[2], oc.pos[2], r)];
    yaw = lerpAngle(cyaw, oc.yaw, sm(0.1, 0.8, r)); pitch = lerp(cpitch, oc.pitch, sm(0.0, 0.45, r)); roll = D.inVeh ? 0 : gRoll * (1 - Math.max(sm(0, 0.4, fly), sm(0, 0.4, r)));
    const baseFov = (settings.fov * Math.PI) / 180;
    deathFov = lerp(lerp(baseFov, baseFov * 0.75, fly), oc.fov, sm(0, 0.5, r));
    G.overhead = r;
    G.deathView = { pos: eye, yaw, pitch, roll, fov: deathFov };   // (where the killcam's flight in starts)
  } else if (inVeh) {
    eye = vehicleCamera(inVeh, yaw, pitch);
    // ride the jeep's springs a little: the body's heave and pitch reach the camera (softened)
    const S = inVeh.susp;
    if (S && inVeh.type === VT.JEEP) { eye = [eye[0], eye[1] + S.h * 0.7, eye[2]]; pitch += S.p * 0.35; roll += S.r * 0.4; }
  }
  // from the overview (k 0) down to the shot c (k 1): altitude falls along a log curve, the ground point closing in with it
  // -> how far along it is, eased
  const dive = (c, k, fov) => {
    const sm = (a, b, x) => { const u = clamp((x - a) / (b - a), 0, 1); return u * u * u * (u * (u * 6 - 15) + 10); };
    const u = sm(0, 1, k), hi = eye, a0 = Math.max(1, hi[1] - c.pos[1]), K = 6;
    const alt = Math.pow(a0 + K, 1 - u) * Math.pow(K, u) - K, f = alt / a0;   // a0 -> 0, f 1 -> 0
    eye = [c.pos[0] + (hi[0] - c.pos[0]) * f, c.pos[1] + alt, c.pos[2] + (hi[2] - c.pos[2]) * f];
    yaw = lerpAngle(yaw, c.yaw, sm(0.3, 0.95, u)); pitch = lerp(pitch, c.pitch, sm(0.45, 1, u));
    deathFov = lerp(deathFov || fov, c.fov, sm(0.2, 0.9, u));
    G.overhead = Math.min(G.overhead, clamp(alt / 400, 0, 1));
    return u;
  };
  // ---- just joined from the title screen: rise from the title's last shot to the overview (the watch flight's curve, backwards) ----
  if (!G.alive && G.inGame && G.fromTitle) {
    const T = G.fromTitle, c = T.cam;
    T.k = Math.min(1, T.k + dt / TITLE_DUR);
    dive(c, 1 - T.k, c.fov);   // (1 at the title's shot, 0 at the overview)
    if (T.k >= 1) { G.fromTitle = null; if (!G.deployRequested && !G.watching) hud.showDeploy(true); }   // over the overview: the deploy screen
  } else G.fromTitle = null;
  // ---- dead, spectating from the deploy screen: fly from the overview down to the spectator camera and back ----
  // (the deploy dive's curve: altitude falls along a log curve, the ground point closing in with it)
  if (!G.alive && G.inGame && (G.watching || G.watchK > 0)) {
    G.watchK = clamp((G.watchK || 0) + (G.watching ? dt : -dt) / WATCH_DUR, 0, 1);
    roll *= 1 - dive(spectateCam(dt, G.team), G.watchK, (settings.fov * Math.PI) / 180);
    if (!G.watching && G.watchK === 0) hud.showDeploy(true);   // back over the overview: the deploy screen again
  }
  if (spectating) {
    let c = spectateCam(dt);
    if (G.toTitle) c = leaveFlight(c, dt);   // Leave match: from the game's last view to the title's
    G.lobbyK = clamp((G.lobbyK || 0) + (lobby.isOpen ? dt : -dt) / LOBBY_DUR, 0, 1);
    if (G.lobbyK > 0) c = lobbyFlight(c, G.lobbyK);   // the lobby: up to the overview the deploy screen has
    eye = c.pos; yaw = c.yaw; pitch = c.pitch; roll = 0; deathFov = c.fov; G.overhead = c.overhead || 0; G.titleCam = { ...c, at: performance.now(), map };   // (kept: Deploy flies on from this shot)
  }   // (kept: Deploy flies on from this shot)
  { // spectating, or the camera flying between screens: no soldier to steer, so no touch controls (style.css)
    const away = !!(G.watching || G.watchK > 0 || G.fromTitle || G.toTitle);
    if (away !== G.awayCls) { G.awayCls = away; document.body.classList.toggle('camAway', away); }
  }
  // ---- deploy: dive from the battlefield overview down to the spawn point and into the soldier's eyes ----
  // One eased progress value drives everything (zero speed at both ends). Altitude falls along a log curve, so the
  // apparent speed stays even from 500 m down to head height, and the camera closes in on the spawn point in step
  // with its altitude (the point stays put on screen, like zooming straight at it). Near the ground it levels out from
  // a little behind the soldier into their view.
  let spawnK = 1;
  if (G.alive && G.spawnT < SPAWN_DUR) {
    G.spawnT += dt;
    const sm = (a, b, x) => { const u = clamp((x - a) / (b - a), 0, 1); return u * u * u * (u * (u * 6 - 15) + 10); };
    const u = sm(0, 1, G.spawnT / SPAWN_DUR), oc = overheadCam();
    const a0 = oc.pos[1] - eye[1], K = 2;                             // start altitude above the eye, log offset
    const alt = Math.pow(a0 + K, 1 - u) * Math.pow(K, u) - K;        // a0 -> 0
    const f = alt / a0;                                                 // 1 -> 0
    const wp = sm(0.5, 1, u), wy = sm(0.3, 0.95, u);
    const back = Math.min(alt, 6) * 0.7 * wp;                            // swoop in from behind the soldier
    const bx = Math.sin(yaw) * back, bz = Math.cos(yaw) * back;
    eye = [eye[0] + (oc.pos[0] - eye[0]) * f + bx, eye[1] + alt, eye[2] + (oc.pos[2] - eye[2]) * f + bz];
    G.overhead = clamp(alt / 400, 0, 1);
    yaw = lerpAngle(oc.yaw, yaw, wy); pitch = lerp(oc.pitch, pitch, wp); roll = 0;
    spawnK = wp;
    if (G.spawnT >= SPAWN_DUR) G.shake = Math.min(1, G.shake + 0.15);  // settle onto the boots
  }
  const shk = G.shake * G.shake;
  stepKick(dt); yaw += kick.yaw; pitch += kick.pitch;
  if (G.alive && !inVeh) { roll += G.mvRoll || 0; pitch += G.mvPitch || 0; roll += (G.pred.lean || 0) * LEAN.roll; }   // leaning tilts the view with the head (right: the view's right side dips)   // a vault, mantle or slide (G.mvRoll / mvPitch)
  yaw += (Math.sin(G.time * 37) * 0.012 + Math.sin(G.time * 23) * 0.008) * shk;
  pitch += (Math.cos(G.time * 31) * 0.012) * shk + (inVeh ? 0 : G.recoil * 0.02);
  roll += Math.sin(G.time * 29) * 0.01 * shk;
  if (G.alive && !inVeh) {
    eye[1] += -Math.abs(Math.cos(G.bob)) * 0.03 * G.bobAmt * (1 - G.adsT);
    // local-only head sway: the weight shifts from foot to foot (one cycle per two steps), stronger when sprinting
    const k = G.bobAmt * (1 + G.sprintT * 1.0) * (1 - G.adsT * 0.85), side = Math.sin(G.bob);
    const lat = side * 0.02 * k;
    eye[0] += Math.cos(yaw) * lat; eye[2] -= Math.sin(yaw) * lat;
    roll += side * 0.009 * k;
    pitch += G.sprintKick; eye[1] += G.sprintKick * 0.6 + (G.landKick || 0) * 0.55; pitch += (G.landKick || 0) * 0.35;
    yaw += Math.sin(G.bob + 0.6) * 0.004 * k;
  }
  const fovBase = (settings.fov * Math.PI) / 180;
  let fov = lerp(fovBase, s.weapon === 0 ? fovBase * (weaponIn(s, 0).zoom ?? 0.62) : fovBase * 0.8, G.adsT)   // (zoom: a primary's sight - the DMR's scope)
    * (1 + 0.06 * G.sprintT + (G.mvKind === MOVE.SLIDE ? 0.05 * (G.mvCam || 0) : 0));
  if (inVeh && VDEF[inVeh.type].seats[s.seat].cam === 'chin') fov = fovBase * 0.85;
  // in a tank, aim zooms the view a little (the cannon and the roof gun alike); eased, visual only
  G.vehZoomT = (G.vehZoomT || 0) + ((inVeh && VDEF[inVeh.type].turret?.seat === G.pred.seat && G.aimHeld ? 1 : 0) - (G.vehZoomT || 0)) * Math.min(1, dt * 10);   // (a turret's sight zooms: the tank, APC, AA, the gun nests)
  if (G.vehZoomT > 0.001) fov *= lerp(1, 0.72, G.vehZoomT);
  if (deathFov) fov = deathFov;
  if (spawnK < 1) fov = lerp(OVERHEAD_FOV, fov, spawnK);
  // ---- entering / leaving a vehicle, switching seats: one continuous move from where the camera was to where it
  // belongs now (the live target, so nothing jumps when it ends), lifted over the sill with a little sway; no fade ----
  const camVeh = G.alive ? s.veh : -1;
  if (G.camVehPrev === undefined) { G.camVehPrev = camVeh; G.camSeatPrev = s.seat; }
  const fromNow = (kind, dur, lift) => ({ kind, t: 0, dur, lift, from: (G.camEye || eye).slice(), fromYaw: G.camYawPrev ?? yaw, fromPitch: G.camPitchPrev ?? pitch });
  if (G.alive && G.camWasAlive) {
    if (camVeh !== G.camVehPrev) {
      if (camVeh >= 0) input.adsLatch = false;
      // (board: one's own soldier drawn climbing in from where they stood, or out from the seat - boardingSoldier)
      if (camVeh >= 0 && G.camVehPrev < 0) { G.camTrans = fromNow('enter', 0.65, 0.22); if (G.selfFoot) G.camTrans.board = { t0: G.time, from: { pos: G.selfFoot.pos.slice(), yaw: G.selfFoot.yaw } }; }
      else if (camVeh < 0 && G.camVehPrev >= 0) { G.camTrans = fromNow('exit', 0.55, 0.3); if (G.selfSeat) G.camTrans.board = { t0: G.time, from: G.selfSeat, veh: G.selfSeat.veh, seat: G.selfSeat.seat }; }
      else G.camTrans = fromNow('seat', 0.4, 0.12);   // straight from one vehicle to another
    } else if (camVeh >= 0 && s.seat !== G.camSeatPrev) G.camTrans = fromNow('seat', 0.4, 0.12);   // seat switch
  }
  G.camVehPrev = camVeh; G.camSeatPrev = s.seat; G.camWasAlive = G.alive;
  const CT = G.camTrans;
  if (CT) {
    CT.t += dt;
    if (CT.t >= CT.dur || !G.alive) G.camTrans = null;
    else {
      const p = CT.t / CT.dur, e = p * p * (3 - 2 * p);
      const ty = yaw, tp = pitch, te = eye;
      yaw = lerpAngle(CT.fromYaw, ty, e);
      pitch = lerp(CT.fromPitch, tp, e);
      // the body's weight shifting while climbing: side to side, a step-bob, a little roll, lifted over the sill
      const sway = Math.sin(e * Math.PI * 2) * 0.05 * (1 - e);
      eye = [lerp(CT.from[0], te[0], e) + Math.cos(yaw) * sway, lerp(CT.from[1], te[1], e) + Math.sin(Math.PI * e) * CT.lift - Math.abs(Math.sin(e * Math.PI * 3)) * 0.025 * (1 - e), lerp(CT.from[2], te[2], e) - Math.sin(yaw) * sway];
      roll = lerp(roll, Math.sin(e * Math.PI * 2) * 0.05, 1 - e);
    }
  }
  G.camYawPrev = yaw; G.camPitchPrev = pitch;   // (what a transition starts from)
  if (window.BF?.camOverride?.pos) ({ pos: eye, yaw = 0, pitch = 0 } = window.BF.camOverride);   // (dev; one without a place is no camera)
  G.camEye = eye;
  audio.setListener(eye[0], eye[1], eye[2], yaw);

  // indoor (under a roof) check for rain
  if ((G.indoorT -= dt) <= 0) {
    G.indoorT = 0.25;
    const up = map.raycast(eye[0], eye[1] + 0.1, eye[2], 0, 1, 0, 12, true);
    G.indoor = up.kind === 'box' && !inVeh;
  }
  audio.setWeather(G.env.windSpeed * (snowing() ? 1.25 : sandy() ? 1.15 + G.env.rain * 0.9 : 1), snowing() || sandy() ? 0 : G.env.rain, G.indoor || (inVeh && inVeh.type !== VT.JEEP && inVeh.type !== VT.BOAT), G.env.time);   // snow falls silently; the wind carries it
  guard.run('weather', weatherEffects, eye, dt);
  guard.run('ambience', battleAmbience, eye, dt);
  guard.run('wildfire', wildfire, eye, dt); guard.run('barrels', burnDrums, eye, dt); audio.fires(fireList, G.frame); fireList.length = 0;

  pm('camera+fx');
  // ---- dynamic instances ----
  dyn.reset(); dynShadow.reset(); dynView.reset();
  fullFrame(); charFrame.list.length = 0; charFrame.rows = 0; charFrame.full = 0; charFrame.fullRate = 0; charFrame.vm = null; G.frameDt = dt;
  lookFrame(G.inGame || window.BF?.debugSoldiers ? eye : null, G.myId);   // (faces.js: the soldiers' eyes may settle on the player close by - or the model lab's camera)
  guard.run('killcam record', kcRecord, eye);
  const kcPlaying = !G.alive && G.kc && !G.kc.over && G.kc.cam;
  if (kcPlaying) guard.run('killcam', drawKillcamSoldiers, G.kc, eye);
  guard.run('chutes', drawChutes, dt);
  pm('dyn.setup');
  // the showpieces (their CPU: BF.prof's 'showpieces', one by one with BF.profShow = true - spm; their frame cost one by
  // one: BF.showTest)
  guard.run('Planes', drawPlanes, eye, dt); spm('Planes');
  guard.run('Carrier', drawCarrier, eye, dt); spm('Carrier');
  guard.run('Dam', drawDam, eye, dt); spm('Dam');
  guard.run('Plant', drawPlant, eye, dt); spm('Plant');
  guard.run('Refinery', drawRefinery, eye, dt); spm('Refinery');
  guard.run('Rocket', drawRocket, eye, dt); spm('Rocket');
  guard.run('Wreck', drawWreck, eye, dt); spm('Wreck');
  guard.run('Turbines', drawTurbines, eye, dt); spm('Turbines');
  guard.run('Telescope', drawTelescope, eye); spm('Telescope');
  guard.run('Freighter', drawFreighter, eye, dt); spm('Freighter');
  guard.run('Airship', drawAirship, eye, dt); spm('Airship');
  guard.run('Railway', drawRailway, eye); spm('Railway');
  guard.run('Port', drawPort, eye); spm('Port');
  guard.run('Skijump', drawSkijump, eye); spm('Skijump');
  guard.run('Solar', drawSolar, eye); spm('Solar');
  guard.run('Castle', drawCastle, eye); spm('Castle');
  guard.run('Gliders', drawGliders, eye); spm('Gliders');
  guard.run('Plumes', drawPlumes, eye, dt); spm('Plumes');
  guard.run('Oilrig', drawOilrig, eye, dt); spm('Oilrig');
  guard.run('Excavator', drawExcavator, eye, dt); spm('Excavator');
  guard.run('Chairlift', drawChairlift, eye); spm('Chairlift');
  guard.run('Regatta', drawRegatta, eye); spm('Regatta');
  guard.run('Waterfall', drawWaterfall, eye, dt); spm('Waterfall');
  guard.run('Balloons', drawBalloons, eye); spm('Balloons');
  guard.run('Artillery', drawArtillery, eye); spm('Artillery');
  guard.run('Battery', drawBattery, eye);
  guard.run('Warships', drawWarships, eye, dt); spm('Warships');
  guard.run('AirWar', drawAirWar, eye, dt); spm('AirWar');
  guard.run('Flypast', drawFlypast, eye, dt); spm('Flypast');
  guard.run('NightWar', drawNightWar, eye, dt); spm('NightWar');
  guard.run('Lighthouses', drawLighthouses, eye, dt);
  guard.run('Flares', drawFlares, eye, dt); spm('Flares');
  guard.run('Convoy', drawConvoy, eye, dt); spm('Convoy');
  guard.run('Medevac', drawMedevac, eye, dt); spm('Medevac');
  guard.run('Paradrop', drawParadrop, eye, dt); spm('Paradrop');
  guard.run('Bombers', drawBombers, eye, dt); spm('Bombers');
  guard.run('Kites', drawKites, eye, dt); spm('Kites');
  guard.run('Avalanche', drawAvalanche, eye, dt); spm('Avalanche');
  guard.run('Village', drawVillage, eye, dt); spm('Village');
  guard.run('Clash', drawClash, eye, dt); spm('Clash');
  guard.run('Dogfight', drawDogfight, eye, dt); spm('Dogfight');
  guard.run('SeaConvoy', drawSeaConvoy, eye, dt); spm('SeaConvoy');
  guard.run('Landing', drawLanding, eye, dt); spm('Landing');
  guard.run('Mlrs', drawMlrs, eye, dt); spm('Mlrs');
  guard.run('Supply', drawSupply, eye, dt); spm('Supply');
  pm('showpieces');
  const others = [];
  for (const p of G.remote.values()) try {   // (one that throws leaves the others)
    guard.at('soldier');
    if (p.id === G.myId) continue;
    if (kcPlaying) { if (!(p.veh >= 0)) continue; }   // (the replay draws the soldiers on foot as they were; riders stay live)
    const ro = G.roster.get(p.id);
    p.name = ro ? ro.name : '';
    others.push(p);
    if (p.spotted > 0) p.spotted -= dt;
    if (p.stabT > 0) p.stabT = Math.max(0, p.stabT - dt / 0.38);
    if (p.veh >= 0) {
      if (p.rideVeh !== p.veh) { p.board = p.alive && p.foot && G.time - p.foot.t < 0.3 && G.vehicles.get(p.veh) ? { t0: G.time, from: { t: p.foot.t, pos: p.foot.pos.slice(), yaw: p.foot.yaw } } : null; p.rideVeh = p.veh; }   // (a copy: p.foot is filled in place)
      if (p.board && boardingSoldier(p, ro, true)) continue;
      p.board = null;
      writeRider(p, p.yaw, p.pitch);
      const rv = G.vehicles.get(p.veh);
      if (rv && rv.alive) { const q = p.seatAt || (p.seatAt = { t: 0, pos: [0, 0, 0], yaw: 0, veh: 0, seat: 0 }); q.t = G.time; riderFeet(rv, p.seat, q.pos); q.yaw = rv.yaw; q.veh = p.veh; q.seat = p.seat; }   // (in place: the board's copy takes pos.slice())
      continue;
    }
    if (p.rideVeh >= 0) { p.board = p.alive && p.seatAt && G.time - p.seatAt.t < 0.3 ? { t0: G.time, from: { pos: p.seatAt.pos.slice(), yaw: p.seatAt.yaw }, veh: p.seatAt.veh, seat: p.seatAt.seat } : null; p.rideVeh = -1; }
    if (p.board && p.alive && boardingSoldier(p, ro, false)) continue;
    p.board = null;
    if (p.alive) { const f = p.foot || (p.foot = { t: 0, pos: [0, 0, 0], yaw: 0 }); f.t = G.time; f.pos[0] = p.x; f.pos[1] = p.y; f.pos[2] = p.z; f.yaw = p.yaw; }   // (in place: two new objects a soldier a frame had gone to the garbage)
    // (cut into the fall: the death clip opens on the hit itself, which a 0.45 s fade had kept to a tenth of its size)
    const dead = p.alive ? 0 : Math.min(1, (G.time - (p.deadAt || G.time - 1)) / 0.15);
    // the server keeps a dead player where they died: a body killed mid-air (jumping, falling, bailing out of a
    // helicopter) drops to whatever is below it here, client-side
    let by = p.y;
    if (!p.alive) { by = fallingBody(p, dt); } else p.body = null;
    const a = soldierArgs.get(p) || (soldierArgs.set(p, {}), soldierArgs.get(p));   // (each player's own: no field carried over from another)
    Object.assign(a, p); a.yaw = p.yawDraw ?? p.yaw; a.pitch = p.pitchDraw ?? p.pitch; a.y = by; a.dead = dead; a.seated = false; a.cls = ro ? ro.cls : 0; a.far = (p.x - eye[0]) ** 2 + (p.z - eye[2]) ** 2 > 3025;   // (seated: boardingSoldier shares this object, and a ride ended by death, with no climb-out, left it seated)
    drawSoldier(a, p.id);
  } catch (e) { guard.fail('soldier', e); }
  // dev hook: BF.debugSoldiers / BF.debugVehicles render posed models (used for model work)
  const labT = window.BF?.labTally ? dyn.buckets.map((b) => b.n) : null, labRows = charFrame.list.length;   // (the model lab: what these add, below)
  if (window.BF?.debugSoldiers) window.BF.debugSoldiers.forEach((d, i) => drawSoldier(d, d.key || 'dbg' + i));
  // the class picked on the deploy screen: its first-person arms fetched and uploaded now (renderer.fpArms: once a class),
  // not on the first frame of play, in the middle of the drop (nor on the deploy screen's own first)
  if (!hud.el.deploy.hidden && renderer.chars && CHARS && G.team != null && G.frame - G.welcomeFrame > 8) renderer.fpArms(renderer.chars.classes[classDef(settings.cls ?? 0, G.team).name]);
  guard.run('portrait', portraitSoldier);   // (key: a pose state of its own - the lab's reel starts each scene's soldiers afresh)
  if (window.BF?.debugVehicles) for (const d of window.BF.debugVehicles) { askSheet(OWN_SHEET[d.type]); const D = Math.hypot(d.x - eye[0], d.y - eye[1], d.z - eye[2]); d.lod = d.forceLod ?? vehLod(D); d.close = d.lod === 0 && vehClose(D); if (renderer.taaOn) noteMover(d, d.x, d.y + 1.2, d.z, d.yaw || 0, moverReach(d.type)); writeVehicle(dyn, d); }
  // dev (the model lab): a strike bunker dressed as drawBunkers does, { b: a map.base.bunkers entry with its cx, y0, cz
  // where it's to stand (o may be fractional: turned) and its side in team, lod }, written every frame
  if (window.BF?.debugBunkers) for (const d of window.BF.debugBunkers) writeBunker(dyn, d.b, d.lod ?? 0, renderer.E.night > 0.5 ? 1 : 0);
  // dev (the model lab): any mesh alone, { m: 4x4 world matrix, shape: MESH[name], col, mat, wear }
  if (window.BF?.debugMeshes) for (const d of window.BF.debugMeshes) if (d.shape !== undefined) dyn.box(d.m, 0, 0, 0, 1, 1, 1, d.col, d.mat, d.shape, 0, 0, d.wear || 0);
  // the model lab's triangle count (BF.labTally): the instances its posed models wrote, by shape - a vehicle's wheels,
  // links and guns, a soldier's held weapon - and the soldiers' rows (class, level)
  if (labT) { const sh = []; dyn.buckets.forEach((b, k) => { const n = b.n - (labT[k] ?? 0); if (n > 0) sh.push([k, n]); }); window.BF.labTally.world = { shapes: sh, rows: charFrame.list.slice(labRows).map((e) => [e.cls, e.lod]) }; }
  if (window.BF?.debugRiders) window.BF.debugRiders.forEach((d, i) => writeRider({ id: 'dbg' + i, team: 0, ...d }, d.yaw, d.pitch));   // a soldier posed in a live vehicle's seat
  // dev: BF.debugBoard = [{ veh, seat, u: 0..1, from: [x, y, z], out }]: a soldier frozen that far along a closed seat's way in (or out)
  if (window.BF?.debugBoard) window.BF.debugBoard.forEach((d, i) => {
    const rv = G.vehicles.get(d.veh), E = rv && entryFor(rv.type, d.seat ?? 0);
    if (!E) return;
    const p = { id: 'dbgb' + i, team: 0, alive: 1, weapon: 0, x: d.from[0], y: d.from[1], z: d.from[2], yaw: 0, board: { from: { pos: d.from } } };
    const uu = d.u ?? 0.5, e = Math.min(0.999, Math.max(0, uu));
    closedBoarding(p, null, !d.out, d.out ? e : e, rv, d.seat ?? 0, E, null);
  });
  // one's own soldier: climbing in or out while the camera makes its move (drawn once the camera is clear of the
  // head), else in the seat; where they stand and sit is kept for the next move
  const CTb = G.camTrans, boarding = CTb && CTb.board && (CTb.kind === 'enter' || CTb.kind === 'exit') && G.alive;
  try { guard.at('own soldier');
  if (boarding) {
    const me = G.selfBoardArgs || (G.selfBoardArgs = {});
    Object.assign(me, { id: G.myId, board: CTb.board, veh: s.veh, seat: s.seat, x: s.x, y: s.y, z: s.z, yaw: input.yaw, pitch: 0, alive: 1, team: G.team, weapon: s.weapon, reload: 0, ads: false, sprint: false, prone: false });
    boardingSoldier(me, G.roster.get(G.myId), CTb.kind === 'enter', CTb.dur, eye);
  } else if (inVeh) writeRider({ id: G.myId, veh: s.veh, seat: s.seat, team: G.team, alive: 1 }, input.yaw, input.pitch);
  if (G.alive && !inVeh && s.veh < 0) { const f = G.selfFoot || (G.selfFoot = { pos: [0, 0, 0], yaw: 0 }); f.pos[0] = s.x; f.pos[1] = s.y; f.pos[2] = s.z; f.yaw = input.yaw; }
  // one's own shadow: in first person only the weapon and arms are drawn, so on foot one's own soldier, posed as others
  // see him from what's predicted, is drawn into the shadow map alone (shadowOnly: no row in the view, the weapon into
  // dynShadow) - a body and a rifle on the ground under the sun. BF.selfShadow = false to compare
  if (G.alive && G.inGame && !inVeh && s.veh < 0 && !boarding && G.spawnT >= SPAWN_DUR && !kcPlaying && window.BF?.selfShadow !== false && (!window.BF?.camOverride || window.BF?.selfShadow === true)) {   // (true: drawn under a dev camera too)
    const me = G.selfShadow || (G.selfShadow = { id: G.myId, shadowOnly: true, lod: 1, dead: 0, alive: 1, seated: false });
    const a = clamp(G.acc / DT, 0, 1), pv = G.prev;   // (where the camera has him: infantryEye's own interpolation)
    me.x = lerp(pv.x, s.x, a) + G.visOff[0]; me.y = lerp(pv.y, s.y, a) + G.visOff[1]; me.z = lerp(pv.z, s.z, a) + G.visOff[2];
    me.yaw = input.yaw; me.pitch = input.pitch; me.vx = s.vx; me.vz = s.vz; me.vy = s.vy; me.speed = Math.hypot(s.vx, s.vz);
    me.crouch = !!s.crouch; me.prone = !!s.prone; me.ads = G.adsT > 0.5; me.sprint = !!s.sprint; me.weapon = s.weapon || 0; me.prim = s.prim || 0; me.att = s.att || 0;
    me.reload = s.reload > 0 ? 1 : 0; me.team = G.team; me.cls = settings.cls ?? 0; me.lean = s.lean || 0; me.mv = s.mv || 0; me.mvAt = G.selfMvAt; me.chute = s.chute === 2 ? 1 : 0; me.chuteYaw = G.chuteYaw;
    if (me.mv && me.mvPrev !== me.mv) G.selfMvAt = me.mvAt = G.time - (s.mvT || 0);
    me.mvPrev = me.mv;
    drawSoldier(me, 'selfShadow');
  }
  else if (inVeh) G.selfSeat = { pos: riderFeet(inVeh, s.seat, G.selfSeat?.pos || [0, 0, 0]), yaw: inVeh.yaw, veh: s.veh, seat: s.seat };
  // own body, once the death cam pulls away from it
  if (!G.alive && G.deathCam > 1.8 + DEATH_EXTRA && G.death && !G.death.inVeh && !kcPlaying) {
    const D = G.death;
    drawSoldier({ id: G.myId, x: D.x, y: D.body ? D.body.y : D.y, z: D.z, yaw: D.kyaw ?? D.yaw0, pitch: 0, crouch: 0, team: G.team, walk: 0, speed: 0, dead: 1, weapon: s.weapon || 0, reload: 0, alive: 0, cls: settings.cls }, 'self');
  }
  } catch (e) { guard.fail('own soldier', e); }
  pm('soldiers');
  const lights = [];
  if (rocket.light) lights.push(rocket.light);   // (the rocket's flame: drawRocket)
  guard.run('vehicles', writeVehicles, dt, night, lights, inVeh);
  pm('vehicles');
  guard.run('projectiles', writeProjectiles, dt); guard.run('siren', strikeSiren); pm('w.projectiles');
  guard.run('flags', writeFlags);
  guard.run('doors', writeDoors, dt, eye);
  guard.run('towers', writeTowers, eye); pm('w.flags+doors+towers');
  if (cpu.c.dressing) guard.run('birds', updateBirds, dt, eye);
  pm('w.birds');
  guard.run('signs', knockSigns, dt); guard.run('fallen lamps', drawFallenLamps, dt);
  guard.run('toppling', updateToppling, dt); guard.run('shoved', updateShoved, dt); pm('w.signs+toppling');
  guard.run('wires', drawWires, dt, eye); pm('w.wires'); guard.run('trenches', drawTrenches, eye); guard.run('prints', drawPrints, eye); pm('w.prints'); guard.run('oil', drawOil, eye); pm('w.oil'); guard.run('radar', drawRadar, eye, lights); guard.run('cablecars', drawCableCars, eye, lights); guard.run('fort', drawFort, eye); guard.run('bunkers', drawBunkers, eye); guard.run('targets', drawTargets, eye); guard.run('skirt farms', drawSkirtFarms, eye); guard.run('track', drawTrack, eye); pm('w.structures');
  guard.run('furniture', nudgeFurniture, dt, eye); pm('w.furniture');
  guard.run('banner', updateBanner, dt);
  if (cpu.c.dressing) guard.run('leaves', driftLeaves, dt, eye);
  guard.run('loose props', updateLooseProps, dt); guard.run('loose props drawn', drawLooseProps); pm('w.leaves+loose');
  dyn.n = fx.writeDebris(fitBucket(dyn.buckets[0], dyn.n + fx.debris.length).data, dyn.n, dyn.cap);

  pm('world');
  // ---- viewmodel ----
  vm.reset(); vmGlass.reset(); vmPartCount = 0; G.vmHeatPt = null;
  // aimed through a magnified scope (a primary's zoom under 0.5: the DMR): the HUD's scope view in place of the gun
  G.scoped = G.alive && G.inGame && !inVeh && s.weapon === 0 && (weaponIn(s, 0).zoom ?? 1) < 0.5 && G.adsT > 0.85 && s.reload <= 0 && !window.BF?.camOverride;
  // dev (the model lab's first person): BF.debugViewModel = { weapon, prim, att, ads 0..1, reload (-1, or 0..1 along
  // it), sprint 0..1, cls, team } draws the first-person weapon and arms at the debug camera (BF.camOverride) as a player
  // holding it would see them - no bob, sway or switch
  // (dv.at: { eye: [x, y, z], yaw, pitch } - held as at that eye while the camera looks on from elsewhere: the hands on
  // the gun seen from the side or below)
  const dv = window.BF?.camOverride && window.BF?.debugViewModel;
  try { guard.at('view model');
  if (dv) {
    const vEye = dv.at?.eye || eye, vYaw = dv.at?.yaw ?? yaw, vPitch = dv.at?.pitch ?? pitch;
    const vmIn = { glass: vmGlass, tactical: !!dv.tactical, land: dv.land || 0, lean: dv.lean || 0, wall: dv.wall || 0, camPos: vEye, yaw: vYaw, pitch: vPitch, weapon: dv.weapon ?? 0, prim: dv.prim ?? 0, att: dv.att ?? 0, ads: dv.ads ?? 0, bob: 0, bobAmt: 0, sway: [0, 0], stab: 0, recoil: 0,
      reload: dv.reload ?? -1, switchT: 0, stowK: 0, stowW: dv.weapon ?? 0, drawing: false, sprint: dv.sprint ?? 0, team: dv.team ?? 0, hasRocket: true,
      skinArms: !!CHARS && !window.BF?.primitiveSoldiers, tool: -1, toolDip: 0, throwU: dv.throwU ?? -1, throwWhat: dv.throwWhat ?? 2 };   // (throwU 0..1: a throw scrubbed, vmThrow)
    G.vmGun = writeViewModel(vm, vmIn);
    // (dv.vault: { u: 0..1 of a vault, top: the wall's top's height under the eye in m } - the left hand planted on it)
    if (vmIn.hands && dv.vault) {
      const V = dv.vault, fx = -Math.sin(yaw), fz = -Math.cos(yaw);
      if (!V.s) { V.s = { mv: MOVE.VAULT, mvT: 0, mvDur: 1, mvX0: eye[0], mvZ0: eye[2], mvX1: eye[0] + fx * 2, mvZ1: eye[2] + fz * 2, mvTop: eye[1] - (V.top ?? 0.7) + MOVE.clear }; G.plant = null; }
      V.s.mvT = V.u; vaultHand(vmIn.hands, V.s);
    }
    if (vmIn.hands) firstPersonArms(vmIn.hands, vEye, vYaw, vPitch, { cls: dv.cls ?? 0, team: dv.team ?? 0 });
    if (window.BF?.labTally) window.BF.labTally.fp = { shapes: vm.buckets.map((b, k) => [k, b.n]).filter((x) => x[1] > 0), arms: vmIn.hands ? (CLASS_NAMES[dv.cls ?? 0] || 'RIFLEMAN').toLowerCase() : null };   // (the model lab's count)
  } else if (G.alive && G.inGame && !inVeh && !window.BF?.camOverride && !G.camTrans && G.spawnT >= SPAWN_DUR * 0.9 && !G.scoped) {
    const W = weaponIn(s, s.weapon);
    const reloadP = window.BF?.reloadAt ?? (s.reload > 0 ? 1 - s.reload / W.reload : -1);   // BF.reloadAt (dev): pose the reload at that point
    // a weapon switch (SWITCH_TIME): the one put away goes down its own way for the first 45%, then the new one comes
    // up its own way (the viewmodel's stow poses); s.weapon is already the new one, so the old is kept here
    if (G.vmWeapon === undefined) G.vmWeapon = s.weapon;
    if (s.weapon !== G.vmWeapon) { G.vmPrevWeapon = G.vmWeapon; G.vmWeapon = s.weapon; }
    const swU = s.switchT > 0 ? 1 - s.switchT / SWITCH_TIME : 1, holster = swU < 0.45 && G.vmPrevWeapon !== undefined;
    const showW = holster ? G.vmPrevWeapon : s.weapon;
    const stowK = swU >= 1 ? 0 : holster ? Math.sin(swU / 0.45 * Math.PI / 2) : 1 - Math.sin((swU - 0.45) / 0.55 * Math.PI / 2);
    const vmIn = {
      glass: vmGlass,
      camPos: eye, yaw, pitch, weapon: showW, prim: s.prim || 0, att: s.att || 0, ads: G.adsT, bob: G.bob, bobAmt: G.bobAmt, sway: [G.swayX, G.swayY],
      stab: G.stabT || 0, recoil: G.recoil, reload: holster ? -1 : reloadP, switchT: 0, stowK, stowW: showW, drawing: !holster && stowK > 0, sprint: G.sprintT, team: G.team,
      hasRocket: s.mag[1] > 0, skinArms: !!CHARS && !window.BF?.primitiveSoldiers,
      tool: G.toolT >= 0.5 ? G.toolK : -1, toolDip: G.toolT >= 0.5 ? (1 - G.toolT) * 2 : 0, throwU: -1, throwWhat: 2,
      land: G.landKick || 0, lean: s.lean || 0, wall: G.vmWall || 0, tactical: !!G.reloadTac,
    };
    // a wall close ahead (the eye's ray out to VM_WALL m: the first-person gun drawn back from it, VM_BODY.wall*)
    if (map && showW !== 2) {
      const d = dirFromAngles(yaw, pitch, vmDir), hit = map.raycast(eye[0], eye[1], eye[2], d[0], d[1], d[2], VM_WALL, true);
      const want = hit && hit.kind ? clamp((VM_WALL - hit.t) / (VM_WALL - 0.25), 0, 1) : 0;
      G.vmWall = (G.vmWall || 0) + (want - (G.vmWall || 0)) * Math.min(1, dt * 9); vmIn.wall = G.vmWall;
    }
    // the first draw of a life (G.firstDraw: 0 waiting for the deploy's drop to end, then when it began): the gun up
    // into view, then the left hand over to the charging handle and racking it, as the reload's last keys do;
    // given up the moment he aims, fires, switches or reloads
    if (G.firstDraw === 0 && G.spawnT >= SPAWN_DUR * 0.9) G.firstDraw = G.time;
    if (G.firstDraw > 0) {
      const u = G.time - G.firstDraw, F = FIRST_DRAW;
      if (u > F.up + F.rack || s.weapon !== 0 || reloadP >= 0 || G.adsT > 0.15 || G.recoil > 0.04 || holster) G.firstDraw = -1;
      else if (u < F.up) { const e = u / F.up; vmIn.stowK = Math.max(vmIn.stowK, 1 - e * e * (3 - 2 * e)); vmIn.stowW = 0; vmIn.drawing = true; }
      else {
        const e = (u - F.up) / F.rack; vmIn.reload = F.from + (1 - F.from) * e; vmIn.tactical = false;
        if (!G.firstDrawRack && vmIn.reload > F.sound) { G.firstDrawRack = true; audio.reload('ready'); }
      }
      if (u < F.up) G.firstDrawRack = false;
    }
    if (G.toolT > 0 && G.toolT < 0.5) vmIn.switchT = Math.max(vmIn.switchT, G.toolT * 2);   // the gun dips out before the wrench comes up
    if (G.mvDip > 0) vmIn.switchT = Math.max(vmIn.switchT, G.mvDip);   // over a wall the gun swings down out of the way
    // a throw: the left hand lobs it (a grenade, smoke, a kit) while the gun dips a little; a mine is set down: the gun drops a moment
    const kitT = G.time - G.kitThrowT, nadeT = G.time - (G.throwT ?? -9);
    if (kitT < 0.55 && G.kitWhat !== 5 && s.weapon !== 2 && s.weapon !== 1) { vmIn.throwU = kitT / 0.55; vmIn.throwWhat = G.kitWhat ?? 3; vmIn.switchT = Math.max(vmIn.switchT, Math.sin(kitT / 0.55 * Math.PI) * 0.25); }
    else if (kitT < 0.5) vmIn.switchT = Math.max(vmIn.switchT, Math.sin(kitT / 0.5 * Math.PI) * 0.8);
    if (nadeT < 0.55 && s.weapon !== 2 && s.weapon !== 1) { vmIn.throwU = nadeT / 0.55; vmIn.throwWhat = G.throwWhat ?? 2; vmIn.switchT = Math.max(vmIn.switchT, Math.sin(nadeT / 0.55 * Math.PI) * 0.25); }
    else if (nadeT < 0.5) vmIn.switchT = Math.max(vmIn.switchT, Math.sin(nadeT / 0.5 * Math.PI) * 0.8);
    G.vmGun = writeViewModel(vm, vmIn); pm('v.weapon');
    vmHeat(s, eye, yaw, pitch, dt);
    if (vmIn.hands) { if (s.mv === MOVE.VAULT || s.mv === MOVE.MANTLE) vaultHand(vmIn.hands, s); else G.plant = null; firstPersonArms(vmIn.hands, eye, yaw, pitch); }
    pm('v.arms');
    if (G.vmFlashT > 0) {
      G.vmFlashT -= dt;
      const m = vmMuzzle(G.vmGun, s.weapon, VM_MUZZLE, s.prim || 0, s.att || 0);
      const big = G.vmFlashBig ? 1.7 : s.weapon === 0 && weaponIn(s, 0).quiet ? 0.35 : 1;   // (a suppressor: a faint flash at its end)
      const u = Math.max(0, G.vmFlashT / 0.05), sd = G.vmFlashSeed, F = G.vmGun, fl = Math.hypot(F[8], F[9], F[10]) || 1;   // (one shape a shot, dying away: a new one each frame had read as static)
      const put = (type, size, r, g2, b, a, add, on = 0, k = 0) => {   // (on: m along the barrel. Written in place: a 16-number array a particle had been garbage)
        if (vmPartCount >= 64) return;
        const o = vmPartCount++ * 16, V = VM_PARTS;
        V[o] = m[0] - F[8] / fl * on; V[o + 1] = m[1] - F[9] / fl * on; V[o + 2] = m[2] - F[10] / fl * on; V[o + 3] = size; V[o + 4] = r; V[o + 5] = g2; V[o + 6] = b; V[o + 7] = a;
        V[o + 8] = 0; V[o + 9] = 0; V[o + 10] = 0; V[o + 11] = 0; V[o + 12] = type; V[o + 13] = (sd + k * 0.37) * 6; V[o + 14] = (sd + k * 0.37) % 1; V[o + 15] = add;
      };
      const f = big * (0.75 + 0.5 * ((sd * 7.3) % 1)), g = 0.35 + 0.65 * u;
      put(2, 0.1 * f, 9 * g, 5.2 * g, 1.7 * g, 1, 1);
      put(1, 0.2 * big, 0.5 * g, 0.26 * g, 0.08 * g, 1, 1);
      put(0, 0.05 * f, 7 * g, 3.4 * g, 0.9 * g, 1, 1, 0.035 * f, 1); put(0, 0.035 * f, 4.5 * g, 1.7 * g, 0.3 * g, 1, 1, 0.085 * f, 2);
      fx.light(m[0], m[1], m[2], 8 * big, 1, 0.65, 0.3, 6, 0.05);
    }
  }
  } catch (e) { guard.fail('view model', e); vm.reset(); vmGlass.reset(); vmPartCount = 0; charFrame.vm = null; }   // (no gun rather than half of one)

  pm('v.rest');
  fx.sun = renderer.E.light; fx.density = renderer.q.smokeK ?? 1; fx.budget = Math.round(Math.min(fx.max, PART_CAP[deviceClass()] ?? fx.max) * cpu.c.budget);
  // muzzle flashes (fx.flashLod): culled to their light beyond 120 m or out of view, lighter on the lighter steps
  fx.flashEye = G.camEye || null; fx.flashSeen = renderer?.planes ? flashSeen : null; fx.flashLite = (renderer?.relief || 0) >= 5 || cpu.level >= 3 || viewQuality() === 'low';
  fx.keepMax = deviceClass() === 'desktop' ? 0 : Math.max(330, Math.round(450 * cpu.c.budget));   // (a phone's kept particles: room for ~6 smoke screens at once - smoke hides soldiers from a phone's player as from anyone's)
  fx.sceneMax = deviceClass() === 'desktop' ? 0 : Math.round(500 * cpu.c.budget);   // (the scenery's kept particles - rocket trails, powder - a ceiling of their own, apart from the smoke screens')
  guard.run('particles', stepFx, dt);
  pm('v.particles');
  // falling building blocks that hit the ground
  for (const l of fx.landed.splice(0)) {
    audio.crumble([l.x, l.y, l.z]);
    const d = Math.hypot(l.x - eye[0], l.y - eye[1], l.z - eye[2]);
    G.shake = Math.min(1.6, G.shake + Math.max(0, 0.6 - d / 25) * l.k);
  }
  for (let i = 0; i < 6; i++) { const f = map.flags[i]; flagUniform.set(f ? [f.x, f.z, G.flags[i].owner, G.flags[i].cap] : [1e5, 1e5, -1, 0], i * 4); }   // unused slots far off the map, not at its centre

  // ---- lights: player's beam, flashes, then lamps and other vehicle lights ----
  const cam = { pos: eye, yaw, pitch, roll, fov, vmFov: 1.12 - G.adsT * 0.25 };
  G.camFov = fov; G.camVmFov = cam.vmFov;   // (ejectOwnCase: where the view model's ejection port is on screen)
  // flashlight: automatic at dusk/dawn; F toggles it any time (the manual choice lasts until the next dusk or dawn)
  const autoLight = night > 0.45;
  if (autoLight !== G.flashAuto) { G.flashAuto = autoLight; G.flashUser = null; }
  if (G.flashToggle) { G.flashToggle = false; G.flashUser = !(G.flashUser ?? autoLight); audio.click(G.flashUser ? 2600 : 1900, 0.25); }
  const flashlightOn = G.flashUser ?? autoLight;
  if ((G.alive && G.inGame && !inVeh && flashlightOn) || G.benchFlash) {   // (benchFlash: the Benchmark's lamps phase, from its camera)
    const cp = Math.cos(pitch), d = [-Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp];
    // weapon light: origin just past the muzzle so it lights the world, not the viewmodel
    lights.push({ x: eye[0] + d[0] * 0.9 + Math.cos(yaw) * 0.15, y: eye[1] + d[1] * 0.9 - 0.15, z: eye[2] + d[2] * 0.9 - Math.sin(yaw) * 0.15, r: 32, cr: 1, cg: 0.95, cb: 0.85, i: 2.0 * Math.max(night, 0.6), dir: d, cos: 0.9, keep: true, haze: CONES.flash });   // (haze: its cone in the air, beams.js)
  }
  const coneLamps = CONE_LAMPS, conesOn = renderer.conesOn(); coneLamps.length = 0;   // (the street lamps lit near enough for a cone in the air under them, where any are drawn: beams.js)
  if (G.lampsOn) for (let li = 0; li < map.lamps.length; li++) {
    const l = map.lamps[li];
    if (!G.visAlive[l.boxId] || G.lampsBroken.has(li)) continue;   // (goes dark as the post goes down, as this client sees it, or when shot out)
    let o = l._light;   // a standing lamp never moves, and the selector fades from its original strength
    if (!o) {
      const at = lampHead(l), L = LAMP_LIGHT[l.kind];
      const k = l.size ? clamp(Math.sqrt(l.size / 20), 0.7, 1.6) : 1;   // a room's light fills the room: reach and brightness with its size (20 m2 = 1)
      o = l._light = { x: at[0], y: at[1] - 0.15, z: at[2], r: L[0] * k, cr: 1, cg: L[2], cb: L[3], i: 0, i0: L[1] * Math.sqrt(k) };
      o.haze = CONES[l.kind];   // (the street lamps alone have one)
    }
    lights.push(o);
    if (conesOn && o.haze && Math.abs(o.x - eye[0]) < CONES.far[1] && Math.abs(o.z - eye[2]) < CONES.far[1]) { o.occ = lampBlockers(o); coneLamps.push(o); }
  }
  const allLights = selectLights(lights, fx.lights, renderer.q.lights || 12, cam, renderer.w / renderer.h);
  for (const L of allLights) if (L.dir) L.occ = beamBlockersCached(L);
  pm('v.lights');

  const underwater = eye[1] < WATER_LEVEL - 0.05 && map.heightAt(eye[0], eye[2]) < WATER_LEVEL;
  audio.setUnderwater(underwater);
  if (underwater && Math.random() < dt * 6) {   // a few bubbles drifting up past the camera
    const a = Math.random() * Math.PI * 2, r = 0.6 + Math.random() * 2.5;
    fx.spawn({ x: eye[0] + Math.cos(a) * r, y: eye[1] - 0.5 - Math.random(), z: eye[2] + Math.sin(a) * r, vx: 0, vy: 0.9 + Math.random() * 0.6, vz: 0,
      type: 1, s0: 0.02 + Math.random() * 0.03, s1: 0.03, life: 2.5, c0: [0.6, 0.75, 0.7], a: 0.5, drag: 0.4 });
  }
  const outside = !G.indoor && (!inVeh || inVeh.type === VT.JEEP || inVeh.type === VT.BOAT);
  { // rain on the lens: wets in about a second out in the rain (fewer drops looking down), dries over a few seconds
    const want = outside && G.alive && !snowing() && !sandy() ? visEnv().rain * smoothstep(-0.7, 0.15, pitch) : 0;   // (snow doesn't run down the lens)
    G.lensWet = (G.lensWet || 0) + (want - (G.lensWet || 0)) * (1 - Math.exp(-dt * (want > (G.lensWet || 0) ? 1.5 : 0.35)));
  }
  guard.run('screen effects', screenFx, eye, fov, dt);
  if (G.inGame) G.gameCam = { pos: eye.slice(), yaw, pitch, fov };   // (Leave match flies on from this view)
  pm('viewmodel+lights');
  const perfT1 = performance.now();
  endStill();
  // the world softened behind the open M map (COMPOSITE_FS uSoft), eased in and out with the sheet - on a fine pointer, as the
  // CSS backdrop blur it replaces was (it had cost ~2.5 ms a frame at 4K: the browser blurring the whole 3D view behind the
  // map every frame); ~2 CSS px, in render pixels
  G.mapSoft = (G.mapSoft || 0) + ((G.mapOpen && FINE_POINTER.matches ? 1 : 0) - (G.mapSoft || 0)) * Math.min(1, dt * 10);
  if (G.mapSoft < 0.01 && !G.mapOpen) G.mapSoft = 0;
  const frameArgs = {
    time: G.time, dt, env: visEnv(), lightning: G.lightning, indoor: G.indoor, overhead: G.overhead || 0, title: !G.inGame && !G.benching,
    grassCenter: inVeh ? [inVeh.x, inVeh.z] : null,   // dense grass around the vehicle, not the chase camera
    cam,
    dyn, dynShadow, dynView, still: stillFrame, vm, vmGlass, chars: charFrame, movers: renderer.taaOn ? moversOut() : null,
    vmParts: { data: VM_PARTS, count: vmPartCount },
    parts: { data: fx.data, count: fx.count },
    lights: allLights, lamps: coneLamps, flags: flagUniform, benders, cloths: flagCloths,
    post: {
      underDepth: underwater ? WATER_LEVEL - eye[1] : 0, fade: 0, damage: G.damageFx * 0.8, aberration: settings.post.aberr ? G.aberr * 0.06 + G.damageFx * 0.02 : 0, flash: G.flash, underwater,
      health: G.alive ? G.health / 100 : G.kc && G.kc.cam && G.deathCam ? (G.kc.over ? 1 : G.kc.inK) : G.deathCam ? Math.min(1, (G.overhead || 0) * 2.5) : 1,   // (the killcam in colour)
      rainLens: settings.post.lens ? G.lensWet : 0,
      suppress: G.alive ? G.suppress : 0, heat: settings.post.distort ? heatU : null, shocks: settings.post.distort ? shockU : null,
      mini: settings.post.mini && spectating && !window.BF?.camOverride ? 1 - smoothstep(0, 1, G.lobbyK || 0) : 0,   // (the title's tilt-shift, faded out on the way up to the lobby's map)
      grain: settings.grain ? 1 : 0,
      soft: G.mapSoft, softPx: renderer ? 2 * renderer.w / Math.max(1, innerWidth) : 0,
      // edge motion blur: none through a scope, over the overview maps or under the title's tilt-shift; the clear
      // middle narrows while sprinting on foot
      motion: G.scoped || (G.overhead || 0) > 0.01 || (spectating && !window.BF?.camOverride && (G.lobbyK || 0) < 1 && settings.post.mini) ? 0 : 1,
      run: G.alive && !inVeh ? G.sprintT || 0 : 0,
      // depth of field (3g): aimed on foot, the weapon's rear and the sight's housing (not through a magnified scope: its
      // window is all there is); the killcam, the world about the killer. Settings > Post effects > Depth of field
      dof: window.BF?.dofForce || (settings.post.dof ? { aim: window.BF?.debugViewModel ? smoothstep(0.35, 1, window.BF.debugViewModel.ads || 0) : G.alive && !inVeh && !G.scoped ? smoothstep(0.35, 1, G.adsT || 0) : 0, world: G.kcFocus ? G.kcFocus.k : 0, focus: G.kcFocus?.d || 10, max: G.kcFocus ? 0.008 : 0.009 } : null),   // (BF.dofForce = { aim, world, focus, max }: forced, to look at one)
    },
  };
  // a benchmark's back-to-back frames (renderer.benchRepeat, bench.js): the same frame drawn that many times in a row
  // and waited for once, so the GPU never idles between them (a phone's GPU clocks down when it does)
  const repeat = G.benchHook ? Math.max(1, renderer.benchRepeat | 0) : 1;
  guard.run('hulls', waterHulls);
  lastDrawn = frameArgs;
  const calm = TOOL_PAGE || offPlay(); renderer.calm = calm && !G.benchHook && !G.benching; renderer.shown = !!G.firstFrame;   // (off live play; the title's first picture up)
  if (G.firstFrame ? restBehindPoster(frameArgs) : firstSteps(frameArgs)) { input.endFrame(); return; }
  if (!G.benchHook) { const t = performance.now(); guard.run('render', drawFrame, frameArgs); drawMs = performance.now() - t; }
  else for (let r = 0; r < repeat; r++) { renderer.benchHold = r < repeat - 1; renderer.render(frameArgs); }
  renderer.benchHold = false;
  if (G.captureNext) { const f = G.captureNext; G.captureNext = null; f(); }   // (the frame just drawn, read before it's composited: the lobby's swap)
  if (renderer.rehearsal?.took) note('built for edges');
  if (G.firstFrame && !G.benchHook) warmShaders(offPlay() && !G.benching);
  pm('render');
  if (G.firstStep?.over && !G.posterGone) posterOut();   // (the live picture is under it)
  if (!G.firstFrame) {
    G.firstFrame = true; boot('first frame rendered'); restOfJobs();
    askCrags(); askMud();
    if (G.firstStep) menuIn(); else posterOut();   // (restBehindPoster: the poster stays)
    if (G.firstProf === 1) {
      pm('rest'); G.firstProf = 2; prof.on = false; renderer.prof = null;
      G.firstStages = Object.fromEntries([...prof.acc].filter(([, v]) => v >= 0.5).sort((a, b) => b[1] - a[1]).slice(0, 16).map(([k, v]) => [k, Math.round(v * 10) / 10]));
      Object.assign(G.firstStages, G.firstStep?.ms);
    }
  }
  if (G.mapImageDue) { G.mapImageDue = false; const m = map, job = mapJobs.get(m.hash); Promise.resolve(job?.picture).then((px) => { if (job) job.picture = null; if (m === map) { note('map image'); hud.buildMapImage(m, px); } }); }
  perfOverlay(dt, perfT1 - perfT0, performance.now() - perfT1);
  if (G.benchHook) G.benchHook((performance.now() - perfT1) / repeat);   // BF.bench(): one sample per rendered frame (back to back: the mean of its frames)
  if (lobbySwap.state === 'waiting') stepLobbySwap();
  if (spectating && lobby.isOpen) {   // the lobby's (empty) sheet over the watched match: live play only, the flags wait for deploy
    const k = clamp((G.lobbyK - 0.6) / 0.4, 0, 1);
    if (lobbyMap.style.opacity !== String(k)) { lobbyMap.style.opacity = String(k); lobbyBlur.style.opacity = String(k); }
    if (k > 0) hud.drawLobby(lobbyMap, renderer, lobbyBlur);
  }
  if (spectating) { titleLine(dt); adaptResolution(dt, performance.now() - perfT0); input.endFrame(); return; }   // title screen: no HUD

  // the HUD's parts, each its own stage: a line that throws takes neither the map nor the deploy screen with it
  try { guard.at('hud');
  for (const [id, mark] of G.marks) {
    if (mark.expires <= net.serverTick()) { G.marks.delete(id); continue; }
    if (mark.kind === CALLOUT.BEACON && G.time - (mark.seenAt ?? G.time) > 1.5 && !G.projs.some((q) => q.type === PROJ.BEACON && Math.abs(q.x - mark.x) < 1.5 && Math.abs(q.z - mark.z) < 1.5)) { G.marks.delete(id); continue; }   // (wrecked)
    if (mark.kind === CALLOUT.REPAIR) {
      const v = G.vehicles.get(mark.target);
      if (v && (!v.alive || v.hp >= 1)) G.marks.delete(id);
      else if (v) { mark.x = v.x; mark.y = v.y; mark.z = v.z; }
    }
  }
  // ---- HUD ----
  const capture = currentCapture(s);
  const spreadPx = inVeh ? 6 : estimateSpreadPx(s, fov);
  G.netTextT -= dt;
  if (G.netTextT <= 0) {
    G.netTextT = 0.5;
    const hh = Math.floor(G.env.time), mm = Math.floor((G.env.time % 1) * 60);
    const wx = G.env.rain > 0.75 ? '⛈' : G.env.rain > 0.1 ? '🌧' : G.env.cloud > 0.7 ? '☁' : night > 0.5 ? '☾' : '☀';
    G.netText = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')} ${wx}  ·  wind ${Math.round(G.env.windSpeed)} m/s  ·  ping ${Math.round(net.rtt)} ms  ·  ${Math.round(1 / avgFrame())} fps  ·  ${renderer.w}×${renderer.h}${renderer.relief ? `  ·  fx −${renderer.relief}` : ''}${cpu.level ? `  ·  C${cpu.level}` : ''}`;
  }
  const prompt = promptText(s, inVeh);
  input.useTarget = prompt.some((a) => a.key === 'E');   // (a pad's Y uses it instead of swapping weapons)
  const gadget = GADGETS[settings.cls ?? 0];
  input.gadget = !!gadget && G.alive && !inVeh;   // (Q, D-pad down and the gadget button: the class's - smoke, a first aid kit, an AT mine)
  if (input.isTouch) { const kb = input.touchRoot?.querySelector('.b-kit'), cool = G.kit.readyAt > G.time || G.kit.out >= gadget.max; if (kb && kb._cool !== cool) { kb._cool = cool; kb.classList.toggle('cooling', cool); } if (kb && kb._name !== gadget.name) { kb._name = gadget.name; kb.textContent = gadget.name; } }
  const repair = ownRepair(s, inVeh, dt);
  const outLeft = G.outUntil > 0 && G.alive ? Math.max(0, G.outUntil - performance.now() / 1000) : -1;   // (E.BOUNDS)
  const outS = outLeft >= 0 ? Math.ceil(outLeft) : -1;   // the guard's countdown ticks each second (audio.ui)
  if (outS !== G.outTick) { if (outS > 0) audio.ui('tick'); G.outTick = outS; }
  hud.update(hudView('update', { self: s, dt, spreadPx, ads: G.adsT, capture, startTickets: G.startTickets, netText: G.netText || '', vehicle: inVeh ? vehicleHudInfo(inVeh) : null, prompt, outLeft, kit: gadget && G.alive ? { ...G.kit, max: gadget.max, name: gadget.name } : null, repair, scoped: !!G.scoped, scopeShift: G.scoped ? scopeShift(s, dt) : null }));
  if (!((squadT -= dt) > 0)) { squadT = 0.25; squads.drawPanel(net.serverTick(), cam.pos); }
  } catch (e) { guard.fail('hud', e); }
  pm('hud');   // (its parts told apart, for a long frame's entry: the page's own elements, the overlay's canvas, the maps', the quality governor)
  const grenades = hudGrenades, vehList = hudVehicles;   // (kept lists, filled again each frame: the HUD only reads them)
  grenades.length = 0; vehList.length = 0;
  for (const pr of G.projs) if (pr.type === PROJ.GRENADE) grenades.push(pr);
  for (const v of G.vehicles.values()) if (!VDEF[v.type].cargo) vehList.push(v);
  try { guard.at('overlay');
  // the HC-40 pilot's touch FIRE button is the sling's (input.js touchState): HOOK over a vehicle, DROP or UNHOOK
  // with one slung, HOOK dimmed with nothing in reach
  const slingNow = inVeh ? slingSight(inVeh) : null;
  input.slingBtn = !slingNow ? '' : slingNow.carry ? (slingNow.rest ? 'UNHOOK' : 'DROP') : slingNow.ready ? 'HOOK' : 'HOOK-';
  hud.drawOverlay(hudView('overlay', { map, pos: eye, yaw, others, grenades, dt, vehiclesList: vehList, aimMarker: inVeh ? aimMarker(inVeh) : null, bombSight: inVeh ? bombSight(inVeh) : null, slingSight: slingNow }), renderer);
  } catch (e) { guard.fail('overlay', e); }
  pm('hud.overlay');
  try { guard.at('minimap'); if (cpu.due('minimap', cpu.c.miniHz, dt) && !(G.frame - G.welcomeFrame < 4)) hud.drawMinimap(hudView('minimap', { map, pos: eye, yaw, others, vehiclesList: vehList }));
  } catch (e) { guard.fail('minimap', e); }
  pm('hud.minimap');
  // the M map marks us where we are and the way we face: in a vehicle that's the vehicle, not the (chase) camera
  try { guard.at('map'); if (G.mapOpen) hud.drawBigMap(hudView('bigmap', { map, pos: inVeh ? [inVeh.x, inVeh.y, inVeh.z] : eye, yaw: inVeh ? inVeh.yaw : yaw, others, vehiclesList: vehList })); } catch (e) { guard.fail('map', e); }
  try { guard.at('deploy');
  if (!hud.el.deploy.hidden) {
    hud.hide($('#requestRevive'), !canRequestRevive());
    if (G.deployRequested && G.phase === 0 && (hud.selectedSpawn !== G.spawnWant || G.dropSent !== G.dropFrac)) deployNow();   // (another point picked while waiting - for a squadmate, the plane: that one instead)
    const waitInfo = waitingPanel() ?? airdropWait();
    hud.drawDeploy(hudView('deploy', { map, others, waitInfo, vehiclesList: vehList }), renderer);
    if (input.locked && !input.cursor && !G.deployRequested) input.startCursor(innerWidth / 2, innerHeight / 2);   // captured: the game's pointer works the map
  }
  watchBar();
  } catch (e) { guard.fail('deploy', e); }
  try { guard.at('round end');
  if (G.phase === 1) {
    if (G.vote?.open && !G.chatting) for (let i = 0; i < G.vote.options.length; i++) if (input.consume(`Digit${i + 1}`)) castVote(i);   // 1 / 2 / 3 vote on the card
    hud.roundEnd(G.winner, G.team, G.phaseTimer, G.roster, map.name.toUpperCase(), nextLevelLabel(), G.roundsToWin ? { to: G.roundsToWin, wins: G.series, over: !!G.matchWon } : null, G.vote ? voteView() : null, G.summary, G.strike, roundXp());
  } else hud.roundEnd(-1);   // (the labels only while the card is up)
  } catch (e) { guard.fail('round end', e); }
  if (input.locked && !input.cursor && performance.now() - (G.menuAt || 0) > 500) { if (G.menuOpen) closeMenu(true); }   // re-captured (clicked back in); dying leaves an open menu open
  if (G.deadCls !== !G.alive) { G.deadCls = !G.alive; document.body.classList.toggle('dead', !G.alive); }   // hides the aiming HUD for the death cam & deploy view
  const freeMouse = !input.isTouch && input.device !== 'pad' && !input.locked && G.alive && document.activeElement !== hud.el.chatInput;
  const wantPause = G.menuOpen && G.inGame && document.activeElement !== hud.el.chatInput && (!input.locked || !!input.cursor);
  if (pauseEl.hidden === wantPause) showPause(wantPause);
  const wantHint = freeMouse && !G.menuOpen && hud.el.deploy.hidden && G.phase !== 1;   // (not over the round-end card: its vote buttons are there)
  if (unlockHint.hidden === wantHint) unlockHint.hidden = !wantHint;
  audio.pruneEngines(G.frame);
  pm('hud.screens');
  adaptResolution(dt, performance.now() - perfT0);
  pm('quality');
  input.endFrame();
}

function updateLightning(dt) {
  if (!G.flickers.length) { G.lightning = Math.max(0, G.lightning - dt * 6); return; }
  G.flickerT += dt;
  while (G.flickers.length && G.flickers[0][0] <= G.flickerT) G.lightning = Math.max(G.lightning, G.flickers.shift()[1]);
  G.lightning = Math.max(0, G.lightning - dt * 6);
}

function weatherEffects(eye, dt) {
  const limited = (gov?.cpuFloor ?? 0) > 0;
  fx.weatherBudget = limited ? 72 : fx.max;
  fx.ambient = Math.min(cpu.c.ambient, limited ? 0.35 : 1);
  if (!fx.ambient || !fx.weatherSlots) return;
  const rain = visEnv().rain;
  if (rain > 0.05 && !G.indoor) {
    const n = Math.min(12, rain * 220 * dt, fx.weatherSlots);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, r = 1.5 + Math.random() * 12;
      const x = eye[0] + Math.cos(a) * r, z = eye[2] + Math.sin(a) * r;
      const g = map.heightAt(x, z);
      if (g < 0) continue;
      fx.rainSplash(x, Math.max(g, 0), z);
    }
  }
  // blowing dust & leaves in strong wind
  const w = G.env.windSpeed;
  if (w > 9 && G.env.wet < 0.3 && fx.weatherSlots > 0 && Math.random() < (w - 9) * dt * 2 * fx.ambient) {
    const wx = Math.cos(G.env.windDir), wz = Math.sin(G.env.windDir);
    const x = eye[0] - wx * 15 + (Math.random() - 0.5) * 30, z = eye[2] - wz * 15 + (Math.random() - 0.5) * 30;
    fx.spawn({ x, y: map.heightAt(x, z) + 0.3, z, vx: wx * w, vy: 0.5, vz: wz * w, type: 0, s0: 1, s1: 4, life: 3, c0: [0.5, 0.45, 0.35], a: 0.12, drag: 0.2, weather: true });
  }
  // storms: leaves, scraps and grit tumbling past on the wind (fewer on the low preset)
  fx.windDebris(dt, eye, renderer.E.wind, clamp((w - 7.5) / 4.5, 0, 1) * Math.min(1, renderer.q.rain / 3000), G.env.rain);
}

// cinematic flyover behind the main menu
// the title's poster (#poster, faded in by early.js) gives way to the battle once a frame of it is drawn: the live view's
// first frame, or the offline scenery's (renderMenu) when no live view comes within a few seconds. Faded out two frames
// on, so the frame under it is on screen, not still being presented, then removed
function menuIn() {   // (the menu's panel, which waits for the first picture: style.css)
  document.documentElement.classList.remove('poster');
  if (G.posterGone || document.getElementById('poster')) document.documentElement.classList.remove('loading');   // (the level editor has no poster: the line stays while restBehindPoster holds the picture still)
  document.documentElement.classList.add('ready');
}
function posterOut(now = 0) {
  const p = document.getElementById('poster');
  if (G.posterGone) return;
  if (now && (G.posterSince ||= now) && now - G.posterSince < 4000) return;   // (the offline scenery: give the live view its chance)
  G.posterGone = true;
  menuIn();
  if (!p) return;
  if (!p.classList.contains('in')) { p.remove(); return; }
  requestAnimationFrame(() => requestAnimationFrame(() => {
    p.classList.add('out');
    p.addEventListener('transitionend', () => p.remove(), { once: true });
    setTimeout(() => p.remove(), 2500);
  }));
}

function renderMenu(dt) {
  G.time += dt;
  G.env.time = ((G.menuHour ?? 15.5) + G.time * 0.0005) % 24;   // the server's hour (from /api/status), drifting slowly
  const t = G.time * 0.035;
  // (round the third flag - or the last one, or the middle on a map with none: a map with fewer than three had thrown here
  // every frame, the title's picture standing still - QA telemetry, 'c.x' at main.js:8226)
  const c = map.flags[Math.min(2, map.flags.length - 1)] || { x: 0, y: map.heightAt(0, 0), z: 0 };
  const eye = [c.x + Math.cos(t) * 75, c.y + 26 + Math.sin(t * 0.7) * 6, c.z + Math.sin(t) * 75];
  const dx = c.x - eye[0], dz = c.z - eye[2];
  const yaw = Math.atan2(-dx, -dz), pitch = Math.atan2(c.y + 4 - eye[1], Math.hypot(dx, dz));
  if (G.staticDirty) { buildExtraStatic(); renderer.updateStatic(G.visAlive, extraStaticList(), extraGroups()); G.staticDirty = false; G.staticFull = false; }
  dyn.reset(); dynView.reset(); writeFlags(); writeTowers(eye); endStill();
  if (Math.random() < dt * 0.5) {
    const f = map.flags[Math.floor(Math.random() * map.flags.length)];
    const x = f.x + (Math.random() - 0.5) * 50, z = f.z + (Math.random() - 0.5) * 50;
    fx.explosion(x, map.heightAt(x, z), z, true);
    renderer.splat(x, z, 4, 4, 0, 0, 0.8, 0.6);
  }
  fx.update(dt, renderer.E.wind);
  dyn.n = fx.writeDebris(fitBucket(dyn.buckets[0], dyn.n + fx.debris.length).data, dyn.n, dyn.cap);
  map.flags.forEach((f, i) => { flagUniform.set([f.x, f.z, G.flags[i].owner, G.flags[i].cap], i * 4); });
  const f = {
    time: G.time, dt, env: G.env, cam: { pos: eye, yaw, pitch, roll: 0, fov: 1.0 },
    dyn, dynView, still: stillFrame, vm: { buckets: [] }, vmParts: { data: VM_PARTS, count: 0 },
    parts: { data: fx.data, count: fx.count }, lights: fx.lights.slice(-12), flags: flagUniform, benders, cloths: flagCloths,
    post: { damage: 0, aberration: 0, flash: 0, health: 1, underwater: false, grain: settings.grain ? 1 : 0 },
  };
  if (G.firstFrame || !firstSteps(f)) renderer.draw(f);
}

let remoteStamp = 0;
// A soldier as the client keeps it (G.remote): every field it ever gets, in one order, so all of them share one hidden
// class. Added as they came up (a throw, a flinch, a ride, a fall), 24 soldiers had 20 shapes, and everything that
// reads them - drawing, animating, the HUD, the killcam - ran megamorphic and was thrown away for it ('wrong map').
// undefined where a reader tells "never" apart (flinchAt, throwAt, mvAt, foot, rideVeh, flinchK, fallVar)
function newRemote(id, pa) {
  return {
    id, walk: Math.random() * 6, speed: 0, spotted: 0, deadAt: 0, x: pa.x, y: pa.y, z: pa.z, alive: pa.alive, seenStamp: 0,
    vx: 0, vz: 0, vy: 0, yaw: 0, pitch: 0, lean: 0, team: 0, crouch: 0, prone: 0, weapon: 0, prim: 0, att: 0, reload: 0, health: 0, ads: 0, sprint: 0,
    veh: -1, seat: 0, spawnSafe: false, repairing: 0, squad: undefined, exposed: false, name: '', mv: 0, mvAt: undefined, chute: 0, chuteAt: 0, chuteYaw: 0, revivedAt: 0, killPush: null,
    stepAcc: 0, stepSide: 0, toolK: 0, stabT: 0, shotAt: 0, shotN: 0, throwAt: undefined, throwWhat: undefined,
    flinchAt: undefined, flinchK: undefined, flinchX: 0, flinchZ: 0, flinchSide: 0, fallVar: undefined,
    board: null, rideVeh: undefined, seatAt: null, foot: undefined, body: null,
  };
}
const projPool = [];
// the drawn turn's spring (1/s) and the fastest it turns (rad/s): a person turns half round in ~0.4 s, looks up or
// down quicker; tune from the console (BF.turnDraw)
const TURN_DRAW = { k: 14, yaw: 8, pitch: 6 };
const src0Alive = (pa, pb) => pa.alive && pb.alive;
function updateRemote(renderTick, dt) {
  const smp = net.sample(renderTick);
  if (!smp) return;
  const a = smp[0], b = smp[1], t = smp[2];
  const stamp = (remoteStamp = (remoteStamp + 1) % 1e9);   // (which players this frame saw: a stamp on each, not a new Set)
  for (const pa of a.players.values()) {
    const id = pa.id, pb = b.players.get(id) || pa;
    let r = G.remote.get(id);
    if (!r) { r = newRemote(id, pa); G.remote.set(id, r); }
    r.seenStamp = stamp;
    const jx = pb.x - pa.x, jz = pb.z - pa.z;
    const teleport = jx * jx + jz * jz > 64 || pa.alive !== pb.alive || pa.veh !== pb.veh;
    const tt = teleport ? (t < 0.5 ? 0 : 1) : t;
    const nx = lerp(pa.x, pb.x, tt), ny = lerp(pa.y, pb.y, tt), nz = lerp(pa.z, pb.z, tt);
    const mx = nx - r.x, mz = nz - r.z, sp = dt > 0 ? Math.sqrt(mx * mx + mz * mz) / dt : 0;
    r.speed += ((sp > 20 ? 0 : sp) - r.speed) * Math.min(1, dt * 10);
    r.walk += dt * r.speed * 1.9;
    const wasAlive = r.alive;
    if (dt > 0 && !teleport) {
      const kv = Math.min(1, dt * 10);
      r.vx = lerp(r.vx || 0, (nx - r.x) / dt, kv); r.vz = lerp(r.vz || 0, (nz - r.z) / dt, kv); r.vy = lerp(r.vy || 0, (ny - r.y) / dt, kv);
    } else { r.vx = r.vz = r.vy = 0; }
    r.x = nx; r.y = ny; r.z = nz;
    r.yaw = lerpAngle(pa.yaw, pb.yaw, tt); r.pitch = lerp(pa.pitch, pb.pitch, tt); r.lean = lerp(pa.lean || 0, pb.lean || 0, tt);
    // the turn as drawn (docs/polish-plan.md 1f): eased toward the real one on a spring, no faster than a person
    // turns (TURN_DRAW) - most soldiers on screen are bots, whose input snaps (instant half turns, a jerk at every
    // aim). What others see only: shots, hitboxes and lag compensation keep r.yaw / r.pitch
    if (teleport || !src0Alive(pa, pb) || r.yawDraw == null || dt <= 0) { r.yawDraw = r.yaw; r.pitchDraw = r.pitch; }
    else {
      const T = TURN_DRAW, ky = 1 - Math.exp(-dt * T.k), dy = wrapAngle(r.yaw - r.yawDraw), dp = r.pitch - r.pitchDraw;
      r.yawDraw = wrapAngle(r.yawDraw + clamp(dy * ky, -T.yaw * dt, T.yaw * dt));
      r.pitchDraw += clamp(dp * ky, -T.pitch * dt, T.pitch * dt);
    }
    const src = tt < 0.5 ? pa : pb;
    const mv = src.alive && src.veh < 0 ? src.mv || 0 : 0;
    if (mv !== (r.mv || 0)) { if (mv) { r.mvAt = G.time; if (id !== G.myId) moveSound(mv, [r.x, r.y, r.z]); } r.mv = mv; }
    const ch = src.alive && src.veh < 0 ? src.chute || 0 : 0;   // under an open canopy (CHUTE): drawChutes
    if (ch !== (r.chute || 0)) { if (ch) { r.chuteAt = G.time; r.chuteYaw = r.yaw; if (id !== G.myId) audio.chute([r.x, r.y, r.z]); } r.chute = ch; }
    r.alive = src.alive; r.team = src.team; r.crouch = src.crouch; r.prone = src.prone; r.weapon = src.weapon; r.prim = src.prim; r.att = src.att; r.reload = src.reload; r.health = src.health; r.ads = src.ads; r.sprint = src.sprint;
    r.veh = src.veh; r.seat = src.seat; r.spawnSafe = src.spawnSafe; r.repairing = src.alive && src.veh < 0 ? src.repairing : 0; r.squad = G.roster.get(id)?.squad;
    if (wasAlive && !r.alive && !r.deadAt) r.deadAt = G.time;
    if (r.alive) { r.deadAt = 0; if (!wasAlive) { r.fallVar = null; r.killPush = null; r.markN = 0; r.mud = 0; } }   // (fallVar: set by E.KILL, which arrives before the interpolated snapshot shows the death; a new life comes clean)
    // mud down the front: lying on wet ground builds it (soaked through in ~15 s of rain), and it dries and flakes off
    // over a few minutes (the skin shader's uDirt.x)
    if (dt > 0) { const wet = renderer.E?.wet || 0, pal = renderer.map && renderer.biomePal(), bio = !pal || !(pal.snow > 0 || pal.sand > 0); r.mud = clamp((r.mud || 0) + (r.prone && r.alive && bio ? wet * dt / 15 : -dt / 240), 0, 1); }
    if (src.firing && id !== G.myId && !(src.weapon === 0 && primaryWith(src.prim || 0, src.att || 0).quiet)) r.spotted = Math.max(r.spotted, 1.5);   // (firing shows on the map; suppressed, it doesn't)
    if (r.repairing && dt > 0) {   // an engineer's strokes: a knock on the hull at the end of each, now and then a spark
      const k0 = r.toolK || 0; r.toolK = (k0 + dt * TOOL_RATE) % 1;
      if (k0 < 0.25 && r.toolK >= 0.25 && id !== G.myId) workStroke(r.x, r.y, r.z, r.yaw, [r.x, r.y + 0.8, r.z]);
    }
    if (r.alive && r.speed > 2 && id !== G.myId && r.veh < 0) {
      r.stepAcc = (r.stepAcc || 0) + r.speed * dt;
      if (r.stepAcc > 2.2) {
        r.stepAcc = 0;
        const onSnow = snowyGround(r.x, r.y, r.z);
        audio.step([r.x, r.y, r.z], false, r.crouch || G.env.wet > 0.4 || (onSnow && sandy()), onSnow && snowing() && r.y > (map.iceY ?? -9) + 0.05, footSurface(r.x, r.y, r.z));
        if (onSnow) footprint(r.x, r.y, r.z, r.yaw || 0, r.stepSide = -(r.stepSide || 1));
      }
    }
  }
  for (const r of G.remote.values()) if (r.seenStamp !== stamp) G.remote.delete(r.id);
  // the projectiles drawn this frame: kept objects, filled in place (a new list and an object each a frame had been garbage)
  const P = G.projs;
  P.length = 0;
  for (const pa of a.projs.values()) {
    const pb = b.projs.get(pa.id), p = projPool[P.length] || (projPool[P.length] = { type: 0, team: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, id: 0 });
    p.type = pa.type; p.team = pa.team; p.id = pa.id;
    if (pb) { p.x = lerp(pa.x, pb.x, t); p.y = lerp(pa.y, pb.y, t); p.z = lerp(pa.z, pb.z, t); p.vx = pb.vx; p.vy = pb.vy; p.vz = pb.vz; }
    else { const k = (renderTick - a.tick) * DT; p.x = pa.x + pa.vx * k; p.y = pa.y + pa.vy * k; p.z = pa.z + pa.vz * k; p.vx = pa.vx; p.vy = pa.vy; p.vz = pa.vz; }
    P.push(p);
  }
  G.snapA = a; G.snapB = b; G.snapT = t;
}

let vehStamp = 0;
// A vehicle as the client keeps it (G.vehicles): every field it gets, in one order, as newRemote's soldiers (26
// vehicles had 7 shapes). It starts where the snapshot has it; alive stays undefined until the first frame sets it
// (leaveHulk's test), and the fields read with ?? stay undefined (mgYaw, mgPitch, lod, _kv)
function newVehicle(id, va) {
  return {
    id, wheel: 0, rotor: 0, rotorSpeed: 0, recoil: 0, spotted: 0, lastSplat: null, steer: 0, seenStamp: 0,
    x: va.x, y: va.y, z: va.z, yaw: va.yaw, turret: 0, gun: 0, vx: 0, vy: 0, vz: 0, pitchS: 0, rollS: 0,
    type: va.type, team: 0, make: 0, alive: undefined, burning: 0, onGround: 0, hp: 0, occ: 0, throttle: 0,
    tiltAt: null, tilt: null, pitch: 0, roll: 0, bob: 0, speed: 0, susp: null, hb: false, wheelRear: 0, radar: 0, occupied: false,
    mgYaw: undefined, mgPitch: undefined, doorAims: null, lights: false, lod: undefined, far: false, _kk: null, _kv: undefined, _miss: 0,
    skidPrev: null, slip: 0, skidW: null, destroyedAt: 0, shotN: 0, slung: -1, slingT: 0,
  };
}
function updateVehiclesRender(renderTick, dt) {
  const a = G.snapA, b = G.snapB, t = G.snapT;
  if (!a) return;
  const stamp = (vehStamp = (vehStamp + 1) % 1e9);   // (which vehicles this frame saw: a stamp on each, not a new Set a frame)
  for (const va of a.vehicles.values()) {
    const id = va.id, vb = b.vehicles.get(id) || va;
    let rv = G.vehicles.get(id);
    if (!rv || rv.type !== va.type) { rv = newVehicle(id, va); G.vehicles.set(id, rv); }
    rv.seenStamp = stamp;
    const jx = vb.x - va.x, jz = vb.z - va.z;
    const jump = jx * jx + jz * jz > 625 || va.alive !== vb.alive;
    const tt = jump ? (t < 0.5 ? 0 : 1) : t;
    // respawned in the same snapshot its wreck went: leave the hulk (rv still holds last frame's wreck pose)
    if (rv.alive === 0 && (tt < 0.5 ? va : vb).alive && rv.x !== undefined) leaveHulk(rv);
    const prevYaw = rv.yaw ?? va.yaw;
    rv.x = lerp(va.x, vb.x, tt); rv.y = lerp(va.y, vb.y, tt); rv.z = lerp(va.z, vb.z, tt);
    rv.yaw = lerpAngle(va.yaw, vb.yaw, tt); rv.turret = lerpAngle(va.turret, vb.turret, tt); rv.gun = lerp(va.gun, vb.gun, tt);
    rv.vx = lerp(va.vx, vb.vx, tt); rv.vy = lerp(va.vy, vb.vy, tt); rv.vz = lerp(va.vz, vb.vz, tt);
    rv.pitchS = lerp(va.pitch, vb.pitch, tt); rv.rollS = lerp(va.roll, vb.roll, tt);
    const src = tt < 0.5 ? va : vb;
    rv.type = src.type; rv.team = src.team; rv.make = src.make; rv.alive = src.alive; rv.burning = src.burning; rv.onGround = src.onGround; rv.hp = src.hp; rv.occ = src.occ; rv.throttle = src.throttle;
    rv.slung = src.slung ?? -1;
    // own vehicle as driver: render the predicted state (no interpolation delay) - not while it hangs under a transport,
    // whose pilot moves it (its crew see it as everyone does)
    if (G.pred.veh === id && G.pred.seat === 0 && G.predVeh && G.alive && !(G.predVeh.slung >= 0)) {
      const al = clamp(G.acc / DT, 0, 1), P = G.prevVeh, Q = G.predVeh, o = G.vehVisOff;
      rv.x = lerp(P.x, Q.x, al) + o[0]; rv.y = lerp(P.y, Q.y, al) + o[1]; rv.z = lerp(P.z, Q.z, al) + o[2];
      rv.yaw = lerpAngle(P.yaw, Q.yaw, al); rv.turret = lerpAngle(P.turret, Q.turret, al); rv.gun = lerp(P.gun, Q.gun, al);
      rv.vx = Q.vx; rv.vy = Q.vy; rv.vz = Q.vz; rv.pitchS = lerp(P.pitch, Q.pitch, al); rv.rollS = lerp(P.roll, Q.roll, al);
      rv.onGround = Q.onGround; rv.throttle = Q.throttle;
    }
    // the load under our own transport: from the prediction, as the transport is (shared/sling.js)
    const myLoad = G.alive && G.pred.seat === 0 && predLoadFor(G.predVeh);
    if (myLoad && myLoad.id === id) {
      const al = clamp(G.acc / DT, 0, 1), P = G.prevLoad, Q = myLoad, o = G.loadVisOff;
      rv.x = lerp(P.x, Q.x, al) + o[0]; rv.y = lerp(P.y, Q.y, al) + o[1]; rv.z = lerp(P.z, Q.z, al) + o[2];
      rv.yaw = lerpAngle(P.yaw, Q.yaw, al); rv.vx = Q.vx; rv.vy = Q.vy; rv.vz = Q.vz;
      rv.pitchS = lerp(P.pitch, Q.pitch, al); rv.rollS = lerp(P.roll, Q.roll, al); rv.onGround = Q.onGround; rv.slung = G.pred.veh;
    }
    const cargo = VDEF[rv.type].cargo;   // (a container aloft: the box it was is out of sight from its first frame on)
    if (cargo) { const bx = G.cargo.get(id); if (bx !== undefined && G.visAlive[bx]) { G.visAlive[bx] = 0; G.staticDirty = true; } }
    const hung = rv.slung >= 0;   // (slung: its lean is the sim's, not the ground's)
    if (hung && !rv.slingT) { rv.slingT = G.time; rv.slungBy = rv.slung; }   // (hooked: the cables pay out, drawSlings)
    else if (!hung && rv.slingT) {   // let go: its carrier reels the cables back in
      const h = G.vehicles.get(rv.slungBy);
      if (h && h.alive) { h.reelT = G.time; h.reelType = rv.type; }
      rv.slingT = 0; rv.slungBy = -1;
    }
    rv.steer += (clamp(wrapAngle(rv.yaw - prevYaw) / Math.max(dt, 1e-3) * 0.5, -0.5, 0.5) - rv.steer) * Math.min(1, dt * 8);
    if (hung || cargo || isHeli(rv.type) || VDEF[rv.type].plane || rv.type === VT.GONDOLA || VDEF[rv.type].rail) { rv.pitch = rv.pitchS; rv.roll = rv.rollS; }
    else if (rv.type === VT.BOAT) {   // afloat: its own trim from the sim, plus a little swell (visual only, calmer under way)
      const sw = rv.onGround ? 0 : (0.35 + G.env.windSpeed * 0.06) * (1 - 0.6 * Math.min(1, Math.hypot(rv.vx, rv.vz) / 10)), t = G.time + id * 1.7;
      rv.pitch = rv.pitchS + Math.sin(t * 1.1) * 0.025 * sw; rv.roll = rv.rollS + Math.sin(t * 0.83 + 1) * 0.04 * sw;
      rv.bob = Math.sin(t * 1.3) * 0.06 * sw;   // (drawn only: the deck soldiers stand on stays at the sim's height)
    }
    else {   // the ground's tilt under it (four ground samples): again only when it has moved (most stand parked) or a crater landed
      const tk = rv.tiltAt || (rv.tiltAt = [NaN, 0, 0, -1, 0, 0, 0, 0, 0, -1]);
      if (tk[0] !== rv.x || tk[1] !== rv.z || tk[2] !== rv.yaw || tk[3] !== (G.craterSeq || 0) || tk[6] !== rv.y || tk[7] !== rv.onGround || tk[8] !== rv.vy || tk[9] !== rv.type) {
        tk[0] = rv.x; tk[1] = rv.z; tk[2] = rv.yaw; tk[3] = G.craterSeq || 0; tk[6] = rv.y; tk[7] = rv.onGround; tk[8] = rv.vy; tk[9] = rv.type;
        const tl = groundTilt(map, rv, rv.tilt || (rv.tilt = [0, 0])); tk[4] = tl[0]; tk[5] = tl[1];
      }
      rv.pitch = tk[4]; rv.roll = tk[5];
    }
    const fwdSpeed = -Math.sin(rv.yaw) * rv.vx - Math.cos(rv.yaw) * rv.vz;
    rv.speed = Math.hypot(rv.vx, rv.vz);
    if (!hung && !cargo && !isHeli(rv.type) && !VDEF[rv.type].plane && rv.type !== VT.GONDOLA && rv.type !== VT.BOAT && !VDEF[rv.type].fixed && !VDEF[rv.type].rail) updateSuspension(rv, fwdSpeed, dt);
    const spin = fwdSpeed * dt / (VDEF[rv.type].tracked ? 0.3 : 0.42) * -1;
    rv.wheel += spin;
    // jeep handbrake locks the rear wheels dead (our own Space as driver; other jeeps when they slide hard)
    rv.hb = rv.type === VT.JEEP && ((G.pred.veh === id && G.pred.seat === 0 && input.keys.has('Space')) || (rv.slip || 0) > 0.35);
    rv.wheelRear = (rv.wheelRear ?? rv.wheel) + (rv.hb ? 0 : spin);
    // rotors turn under power, in the air (autorotating with the engine dead), or with a pilot aboard - unless the tank
    // is dry and it's on the ground (throttle -1: pilot aboard, engine dead)
    const spinTarget = rv.alive && (rv.throttle > 0 || !rv.onGround || ((rv.occ & 1) && rv.throttle >= 0)) ? 30 : 0;
    rv.rotorSpeed += (spinTarget - rv.rotorSpeed) * Math.min(1, dt * 0.6);
    rv.rotor += rv.rotorSpeed * dt;
    rv.recoil = Math.max(0, rv.recoil - dt * 2.5);
    if (rv.type === VT.TRANSPORT) {   // the HC-40's loading ramp: down on the ground, level in flight with its gunner there (seat 5), else shut
      const want = !rv.alive || rv.onGround ? HC.down : rv.occ & 32 ? HC.level : HC.shut;
      rv.ramp = rv.ramp ?? want;
      rv.ramp += clamp(want - rv.ramp, -dt * 0.4, dt * 0.4);   // (~3 s from down to shut, as a real one's hydraulics)
    }
    if (rv.type === VT.AA || rv.type === VT.FLAKPIT) rv.radar = ((rv.radar || 0) + dt * (rv.alive && rv.occ ? 4 : 0.6)) % (Math.PI * 2);   // (the search radar turns, quicker crewed)
    if (rv.spotted > 0) rv.spotted -= dt;
    rv.occupied = rv.occ !== 0;
  }
  for (const rv of G.vehicles.values()) if (rv.seenStamp !== stamp) { if (!rv.alive) leaveHulk(rv); G.vehicles.delete(rv.id); }   // wreck hidden ahead of the respawn
  // riders' exposure for local hit prediction
  for (const p of G.remote.values()) {
    if (p.veh < 0) { p.exposed = false; continue; }
    const rv = G.vehicles.get(p.veh);
    p.exposed = rv ? VDEF[rv.type].seats[p.seat]?.exposed : false;
  }
}

// Visual suspension for ground vehicles: spring-damper pitch, roll and heave of the body, driven by acceleration
// (squat / dive), cornering (body roll to the outside), bumps and landings (changes in vertical speed) and, for the
// jeep, small knocks from rough ground that grow with speed. The jeep is soft and lightly damped (it bounces and
// settles over a couple of cycles); the tank is stiff and well damped. Client-only: physics and netcode untouched.
function updateSuspension(rv, fwdSpeed, dt) {
  if (!dt) return;
  const jeep = rv.type === VT.JEEP;
  const S = rv.susp || (rv.susp = { p: 0, pv: 0, r: 0, rv: 0, h: 0, hv: 0, f: fwdSpeed, yaw: rv.yaw, y: rv.y, vy: 0 });
  if (!rv.alive) { S.p = S.r = S.h = S.pv = S.rv = S.hv = 0; return; }
  const w = jeep ? 8 : 13, z = jeep ? 0.24 : 0.7, K = w * w, C = 2 * z * w;
  const aF = clamp((fwdSpeed - S.f) / dt, -40, 40); S.f = fwdSpeed;
  const yawRate = wrapAngle(rv.yaw - S.yaw) / dt; S.yaw = rv.yaw;
  const aL = clamp(fwdSpeed * yawRate, -40, 40);                       // yawRate > 0 = turning left
  const vy = (rv.y - S.y) / dt; S.y = rv.y;
  const vyS = S.vy + (vy - S.vy) * Math.min(1, dt * 14);                // smoothed: interpolation steps aren't bumps
  const jolt = vyS - S.vy; S.vy = vyS;
  if (rv.onGround) {
    S.hv -= clamp(jolt, -5, 5) * (jeep ? 0.55 : 0.2);
    S.pv -= clamp(jolt, -5, 5) * (jeep ? 0.05 : 0.015) * Math.sign(fwdSpeed || 1);   // the front meets the bump first
    if (jeep && Math.abs(fwdSpeed) > 2.5 && Math.random() < dt * Math.abs(fwdSpeed) * 0.6) {   // rough ground
      const q = Math.min(1, Math.abs(fwdSpeed) / 16);
      S.hv += (Math.random() - 0.5) * 0.7 * q; S.pv += (Math.random() - 0.5) * 0.5 * q; S.rv += (Math.random() - 0.5) * 0.45 * q;
    }
  }
  const pT = clamp(aF * (jeep ? 0.0065 : 0.0025), -0.09, 0.09);       // + nose up when accelerating
  const rT = clamp(-aL * (jeep ? 0.0075 : 0.0025), -0.08, 0.08);      // lean to the outside of the turn
  const n = Math.ceil(dt / 0.02), h = dt / n;                           // substeps keep the stiff spring stable
  for (let i = 0; i < n; i++) {
    S.pv += (K * (pT - S.p) - C * S.pv) * h; S.p += S.pv * h;
    S.rv += (K * (rT - S.r) - C * S.rv) * h; S.r += S.rv * h;
    S.hv += (K * (0 - S.h) - C * S.hv) * h; S.h += S.hv * h;
  }
  S.p = clamp(S.p, -0.12, 0.12); S.r = clamp(S.r, -0.1, 0.1); S.h = clamp(S.h, -0.14, 0.12);
}

// First-person arms: the player's class character, its root fixed to the camera (shoulders just below and behind
// the eye, turning and pitching with the view), arms reaching the view-model grips by the same IK as third person.
// Only the arm triangles are drawn (renderer view-model pass), from bone-palette row 63.
const fpRoot = mat4.create(), fpOff = mat4.create(), fpState = {};
// the body behind a long gun stands bladed - turned right about its shoulders' middle, the left shoulder forward toward
// the handguard: square, the support arm was ~7 cm short of the AR-7's (4-11 cm on the LMG's and the DMR's), and the
// hand stopped under and behind it, a fist in the air. Each frame it's turned the least (from `min`, in `step`s to
// `max`) that brings the support hand's wrist within `slack` of the arm's full length, so the elbow keeps a bend, and
// eased there (`rate`). The pistol's stance is square (h.reach). Dev: BF.fpBody
const FP_BODY = { min: 0.25, max: 0.9, step: 0.05, slack: 0.93, rate: 6, adsBack: 0.3, adsDown: 0.05 };   // (adsBack / adsDown: m, the shoulders aimed)
const fpMid = mat4.create(), fpTry = mat4.create(), fpSh = [0, 0, 0];
let fpBlade = FP_BODY.min;
let fpReach = 0;
const fpArgs = { root: null, noFace: true, arms: true, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, speed: 0, openL: 0 }, fpWl = [0, 0, 0], fpGrip = new Float32Array(16), fpFore = new Float32Array(16), fpFrames = { r: null, l: null, exact: true }, fpVm = { cls: '', row: 63, team: 0 };
function firstPersonArms(h, eye, yaw, pitch, who = null) {   // (who, dev: { cls, team } - the model lab's first-person view)
  const def = classDef(who?.cls ?? settings.cls ?? 0, who?.team ?? G.team);   // (the side's own build: classDef)
  if (!def) return;
  const key = def.fpKey || (def.fpKey = 'fp_' + def.name), rig = charRigs[key] || (charRigs[key] = new Rig(def, CHARS));
  const sh = rig.shoulderRest, K = 1.2;                     // first-person arms are drawn 20 % up (the view model sits far forward)
  rig.ikScale = K;
  mat4.compose(fpRoot, eye[0], eye[1], eye[2], yaw, pitch, 0, 1, 1, 1);
  // shoulders low and a little ahead: elbows and upper arms drop out of view; with the pistol (h.reach), held out at
  // arm's length, they go back behind the eye so the arms reach out nearly straight - with them ahead, the arm's slack
  // swung the elbow out to the side and the forearm came in across to the grip, the wrist bent hard
  fpReach += ((h.reach || 0) - fpReach) * Math.min(1, (G.frameDt || 0.016) * 8);
  const ak = h.long ? h.ads || 0 : 0;   // (aimed, a long gun comes ~21 cm nearer the eye: the shoulders go back behind its stock, or the arms, drawn 1.2x, folded the elbows back past the shoulders and wrung the forearms round)
  let want = FP_BODY.min;
  if (h.wristL && !h.reach) {   // (the least turn that lets the support arm reach its wrist with a bend left)
    const R0 = rig.restW[rig.index.upperarm_l], lx = (R0[12] - sh[0]) * K, ly = (R0[13] - sh[1]) * K, lz = (R0[14] - sh[2]) * K;
    const arm = (rig.armLen.l[0] + rig.armLen.l[1]) * K * FP_BODY.slack, w = h.wristL;
    for (want = FP_BODY.min; want < FP_BODY.max; want += FP_BODY.step) {
      mat4.compose(fpTry, 0, -0.32 - ak * FP_BODY.adsDown, -0.1 + ak * FP_BODY.adsBack, -want, 0, 0, 1, 1, 1); mat4.multiply(fpMid, fpRoot, fpTry);
      mat4.transformPoint(fpMid, lx, ly, lz, fpSh);
      if (Math.hypot(w[0] - fpSh[0], w[1] - fpSh[1], w[2] - fpSh[2]) <= arm) break;
    }
  }
  fpBlade += (want - fpBlade) * Math.min(1, (G.frameDt || 0.016) * FP_BODY.rate);
  mat4.compose(fpOff, 0, -0.32 + fpReach * 0.04 - ak * FP_BODY.adsDown, -0.1 + fpReach * 0.26 + ak * FP_BODY.adsBack, -fpBlade * (1 - fpReach), 0, 0, 1, 1, 1);   // (the shoulders' middle, turned)
  mat4.multiply(fpRoot, fpRoot, fpOff);
  mat4.compose(fpOff, -sh[0] * K, -sh[1] * K, -sh[2] * K, 0, 0, 0, K, K, K);
  mat4.multiply(fpRoot, fpRoot, fpOff);
  const tu = h.throwU ?? -1;   // (the left hand lobbing: cupped round it (FP_THROW_HOLD open), spread as it goes, closing on the gun again)
  // (its arguments, the IK's inputs and the frame's note in objects of their own, filled in place: they had been
  // eight new objects and arrays a frame)
  const A = fpArgs; A.root = fpRoot; A.x = eye[0]; A.y = eye[1]; A.z = eye[2]; A.yaw = yaw; A.openL = tu >= 0 && tu < 1 ? handOpen(tu, VM_THROW_GO, 0.6, FP_THROW_HOLD) : 0;
  A.openR = h.long ? FP_GRIP_LONG.open || 0 : 0;   // (the firing hand eased open round a long gun's grip: the grip clip's fist, drawn 1.2x, closed through it)
  animate(rig, A, fpState, G.frameDt || 0.016);
  // knife: no left-hand grip, so the left arm hangs down out of view
  let wl = h.wristL;
  if (!wl) { wl = fpWl; wl[0] = fpRoot[12] - fpRoot[0] * 0.25 - fpRoot[4] * 0.6; wl[1] = fpRoot[13] - fpRoot[1] * 0.25 - fpRoot[5] * 0.6; wl[2] = fpRoot[14] - fpRoot[2] * 0.25 - fpRoot[6] * 0.6; }
  fpGrip.set(h.grip); fpFore.set(h.fore || fpRoot);
  let fr = h.long ? FP_GRIP_LONG : FP_GRIP;   // (a long gun's: the firing hand fitted to its grip, the support hand on its front handle)
  if (h.frames) { fr = fpFrames; fr.r = h.frames.r; fr.l = h.frames.l; fr.lean = h.long ? FP_GRIP_LONG.lean : undefined; fr.roll = h.long ? FP_GRIP_LONG.roll : undefined; fr.restTwist = !!h.long; }
  armIK(rig, fpGrip, fpFore, h.wristR, wl, fr);   // (the view model's hands as tuned, FP_GRIP; the pistol's fitted frames, its own)
  writePalette(rig, charFrame.palette, 63 * CHARS.nb * 12);
  const vm = fpVm; vm.cls = def.name; vm.row = 63; vm.team = who?.team ?? G.team; charFrame.vm = vm;
}

// a dead body falls under gravity until it lands on a floor, a deck or the ground below where it died
function fallingBody(o, dt) {
  let B = o.body;
  if (!B || B.x !== o.x || B.z !== o.z) {
    const hit = map.raycast(o.x, o.y + 0.3, o.z, 0, -1, 0, 400, true);
    B = o.body = { x: o.x, z: o.z, y: o.y, vy: 0, floor: o.y + 0.3 - hit.t };
  }
  if (B.y > B.floor) { B.vy -= 19 * dt; B.y = Math.max(B.floor, B.y + B.vy * dt); }
  else B.y = B.floor;
  return B.y;
}

// soldiers sitting in or standing at exposed seats
const riderPos = [0, 0, 0], riderMg = [0, 0, 0], wheelM1 = mat4.create(), wheelM = mat4.create(), wheelR = [0, 0, 0], wheelL = [0, 0, 0];
const riderBody = mat4.create(), riderRoot = mat4.create(), riderTmp = mat4.create();
// The hull as writeVehicle draws it (the model's frame: forward is -z): its ground tilt, the tank's suspension, the
// jeep body on its springs, the boat's bob and roll, a cabin's sway. Riders, their hands and the gun cameras go
// through it, so they stay on the tilted floor and on the controls.
function vehicleBody(rv, out) {
  const S = rv.susp;
  if (rv.type === VT.GONDOLA) return mat4.compose(out, rv.x, rv.y, rv.z, rv.yaw, rv.swayP || 0, rv.swayR || 0, 1, 1, 1);
  if (VDEF[rv.type].tracked && S) return mat4.compose(out, rv.x, rv.y + S.h, rv.z, rv.yaw, (rv.pitch || 0) + S.p, (rv.roll || 0) + S.r, 1, 1, 1);
  mat4.compose(out, rv.x, rv.y + (rv.bob || 0), rv.z, rv.yaw, rv.pitch || 0, rv.roll || 0, 1, 1, 1);
  if (rv.type === VT.JEEP && S && !rv.far) {   // (writeVehicle's vBody: pivoting about the axle line)
    mat4.compose(riderTmp, 0, 0.6 + S.h, 0, 0, S.p, S.r, 1, 1, 1); mat4.multiply(out, out, riderTmp);
    mat4.compose(riderTmp, 0, -0.6, 0, 0, 0, 0, 1, 1, 1); mat4.multiply(out, out, riderTmp);
  }
  return out;
}
// a point given in seat terms (seatWorld's: +z ahead) on the hull as drawn, turned with the turret for a turret seat
function seatPointDrawn(rv, seat, lx, ly, lz, out) {
  const S = VDEF[rv.type].seats[seat], B = vehicleBody(rv, riderBody);
  if (S.onTurret) { const r = VDEF[rv.type].turret.ring || 0; mat4.compose(riderTmp, 0, 0, -r, rv.turret - rv.yaw, 0, 0, 1, 1, 1); mat4.multiply(riderTmp, B, riderTmp); return mat4.transformPoint(riderTmp, lx, ly, r - lz, out); }
  return mat4.transformPoint(B, lx, ly, -lz, out);
}
// where a rider's feet are on the hull as drawn (writeRider's root), for the boarding move
function riderFeet(rv, seat, out) {
  const S = VDEF[rv.type].seats[seat];
  if (!S) { out[0] = rv.x; out[1] = rv.y; out[2] = rv.z; return out; }
  const standing = S.cam === 'gun' || !!S.stand;
  return seatPointDrawn(rv, seat, S.pos[0], S.pos[1] - (S.sit ?? (standing ? 1.5 : 0.27)), S.pos[2], out);
}
// another soldier getting into a vehicle (in: from where they stood to the seat, settling into it) or out of one (from
// the seat to where the server put them, standing up): ~0.6 s, eased, lifted over the sill. Then writeRider (an
// exposed seat), nothing (a closed one: they've gone in) or the soldier on foot. The pose state is the soldier's own
// (key p.id, writeRider's too), so the sitting blends in and out across the hand-over. false: it's over.
const BOARD_T = 0.6, boardTo = [0, 0, 0];
// Closed seats (a tank's or IFV's turret, the AA gun's, an IFV's troop bay, a helicopter's cockpit and cabin) have no
// seat to be seen in: getting in, a soldier steps up to the hull and goes in by its hatch or door rather than
// sliding through the armour to where the seat is. Per type, per seat: the way in, in seat terms (seatWorld's:
// +x right, +z ahead, y the feet's height on the hull's frame): `side` ground-level points beside the hull (x on
// the side nearer the soldier: mirrored), `in` the last points (the hatch, then sunk into it; a door's sill, then
// inside), `tur` the points are on the turret (turned with it about its pivot). The soldier stops being drawn at the
// end of the way in, and getting out comes the same way backwards.
const HATCH_TANK = { tur: true, pts: [[1.95, 0, -0.4], [1.55, 1.72, -0.4], [0.62, 2.42, -0.35], [0.62, 1.55, -0.35]], hatch: 2 };
const AIMED_GUNS = { [VT.TRANSPORT]: [1, 2, 5], [VT.BOMBER]: [2, 3] }, TRANSPORT_GUNS = AIMED_GUNS[VT.TRANSPORT];   // the gunners' seats (rv.doorAims in this order): the HC-40's doors (left, right) and ramp; the bomber's back and tail
const ENTRY = {
  [VT.TANK]: { 0: HATCH_TANK },
  [VT.AA]: { 0: { tur: true, pts: [[1.95, 0, -0.9], [1.55, 1.72, -0.9], [0.6, 2.5, -0.7], [0.6, 1.6, -0.7]], hatch: 2 },
    1: { pts: [[1.95, 0, -1.3], [1.5, 1.72, -1.3], [0.6, 1.72, -1.3], [0.6, 0.9, -1.3]], hatch: 2 } },
  [VT.APC]: { 0: { tur: true, pts: [[1.85, 0, 0.6], [1.45, 1.87, 0.6], [0.35, 2.6, 0.45], [0.35, 1.7, 0.45]], hatch: 2 },
    rear: { mirror: false, pts: [[0, 0, -4.3], [0, 0.55, -3.35], [0, 0.85, -2.6]], hatch: 1 } },
  [VT.HELI]: { all: { pts: [[2.1, 0, 0], [1.05, 0.75, 0], [0.45, 1.25, 0]], hatch: 1, z: true } },
  [VT.TRANSPORT]: { 0: { pts: [[2.6, 0, 3.95], [1.55, 0.72, 3.95], [0.95, 1.0, 3.95], [0.55, 1.05, 4.9]], hatch: 1, rightOnly: true } },   // (in by the crew door, forward into the cockpit)
};
function entryFor(type, seat) {
  const E = ENTRY[type];
  if (!E) return null;
  if (E[seat]) return E[seat];
  if (type === VT.APC && seat > 0) return E.rear;
  return E.all || null;
}
const entryM = mat4.create(), entryT = mat4.create(), entryPts = [[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]];
// the way in as world points (from where the soldier stood): [from, ...the entry's points], and how many there are
function entryPath(rv, seat, E, from) {
  const S = VDEF[rv.type].seats[seat], D = VDEF[rv.type], B = vehicleBody(rv, riderBody);
  let M = B;
  if (E.tur && D.turret) {   // (turned with the turret about its pivot)
    const pv = D.turret.pivot;
    mat4.compose(entryT, pv[0], 0, -pv[2], rv.turret - rv.yaw, 0, 0, 1, 1, 1); mat4.multiply(entryM, B, entryT);
    mat4.compose(entryT, -pv[0], 0, pv[2], 0, 0, 0, 1, 1, 1); mat4.multiply(entryM, entryM, entryT); M = entryM;
  }
  // the side nearer where they stand (in the frame the points are in), unless the way in is on one side only
  const ix = M[0], iz = M[2], dx = from[0] - M[12], dz = from[2] - M[14];
  const sx = E.rightOnly ? 1 : E.mirror === false ? 1 : (dx * ix + dz * iz >= 0 ? 1 : -1);
  const pz = E.z ? S.pos[2] : 0;   // (a helicopter's door: beside the seat it goes to)
  const n = E.pts.length;
  for (let k = 0; k < n; k++) {
    const q = E.pts[k];
    mat4.transformPoint(M, q[0] * sx, q[1], -(q[2] + pz), entryPts[k + 1]);
  }
  // the first point beside the hull is on the ground there, not the hull's floor
  entryPts[1][1] = map ? map.heightAt(entryPts[1][0], entryPts[1][2]) : from[1];
  entryPts[0][0] = from[0]; entryPts[0][1] = from[1]; entryPts[0][2] = from[2];
  return n + 1;
}
const entryAt = [0, 0, 0];
// the point a share e (0..1) of the way along the path, by length; k: the segment it's on
function alongPath(n, e, out) {
  let L = 0;
  for (let k = 1; k < n; k++) L += Math.hypot(entryPts[k][0] - entryPts[k - 1][0], entryPts[k][1] - entryPts[k - 1][1], entryPts[k][2] - entryPts[k - 1][2]);
  let d = e * L;
  for (let k = 1; k < n; k++) {
    const a = entryPts[k - 1], b = entryPts[k], l = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    if (d <= l || k === n - 1) { const t = l > 1e-6 ? Math.min(1, d / l) : 1; out[0] = lerp(a[0], b[0], t); out[1] = lerp(a[1], b[1], t); out[2] = lerp(a[2], b[2], t); return k; }
    d -= l;
  }
  return n - 1;
}
function boardingSoldier(p, ro, entering, dur = BOARD_T, avoidEye = null) {
  const B = p.board, u = (G.time - B.t0) / dur;
  if (u >= 1) return false;
  const rv = entering ? G.vehicles.get(p.veh) : null;
  const cv = entering ? rv : G.vehicles.get(B.veh), cseat = entering ? p.seat : B.seat;
  const CS = cv && VDEF[cv.type].seats[cseat];
  if (CS && !CS.exposed) {
    const E = entryFor(cv.type, cseat);
    if (!E) return false;
    if (!cv.alive && entering) return false;
    return closedBoarding(p, ro, entering, u, cv, cseat, E, avoidEye);
  }
  const e = u * u * (3 - 2 * u);
  let to, toYaw;
  if (entering) { if (!rv || !rv.alive) return false; to = riderFeet(rv, p.seat, boardTo); toYaw = rv.yaw; }
  else { to = boardTo; to[0] = p.x; to[1] = p.y; to[2] = p.z; toYaw = p.yaw; }
  const f = B.from.pos, a = soldierArgs.get(p) || (soldierArgs.set(p, {}), soldierArgs.get(p));
  Object.assign(a, p);
  a.x = lerp(f[0], to[0], e); a.y = lerp(f[1], to[1], e) + Math.sin(Math.PI * e) * 0.35; a.z = lerp(f[2], to[2], e);
  a.yaw = lerpAngle(B.from.yaw, toYaw, Math.min(1, e * 1.4)); a.pitch = 0;
  a.dead = 0; a.cls = ro ? ro.cls : 0; a.far = false; a.veh = -1;
  a.seated = entering ? u > 0.45 : u < 0.35;   // (characters.js eases the sitting in and out)
  a.speed = Math.sin(Math.PI * u) * 2; a.vx = a.vz = 0; a.crouch = entering ? u < 0.45 : u < 0.6;
  // one's own: not while the camera is in or at the head (it would look out from inside the helmet)
  if (avoidEye && Math.hypot(avoidEye[0] - a.x, avoidEye[1] - (a.y + (a.crouch ? 1.1 : 1.55)), avoidEye[2] - a.z) < 0.85) return true;
  drawSoldier(a, p.id);
  return true;
}
// in or out by a closed seat's hatch or door: along the way in (out: backwards, ending where the server put them),
// climbing at the hull, sinking into a hatch; not drawn past the hatch's rim
function closedBoarding(p, ro, entering, u, rv, seat, E, avoidEye) {
  const from = entering ? p.board.from.pos : (boardTo[0] = p.x, boardTo[1] = p.y, boardTo[2] = p.z, boardTo);
  const n = entryPath(rv, seat, E, from);
  const e = u * u * (3 - 2 * u), along = entering ? e : 1 - e;
  const k = alongPath(n, along, entryAt);
  const a = soldierArgs.get(p) || (soldierArgs.set(p, {}), soldierArgs.get(p));
  Object.assign(a, p);
  a.x = entryAt[0]; a.y = entryAt[1]; a.z = entryAt[2];
  // facing along the way (in), or out of the hull (out: the way backwards)
  const s0 = entryPts[Math.max(0, k - 1)], s1 = entryPts[k];
  let dx = s1[0] - s0[0], dz = s1[2] - s0[2];
  if (Math.hypot(dx, dz) < 0.05) { dx = entryPts[n - 1][0] - entryPts[0][0]; dz = entryPts[n - 1][2] - entryPts[0][2]; }
  const yawIn = Math.atan2(-dx, -dz);
  a.yaw = entering ? yawIn : yawIn + Math.PI;
  a.pitch = 0; a.dead = 0; a.cls = ro ? ro.cls : 0; a.far = false; a.veh = -1; a.seated = false; a.vx = a.vz = 0;
  const onHull = k >= 2;   // (climbing on the hull, or going in by the door)
  a.crouch = onHull; a.speed = onHull ? 1.2 : 2.6;
  // past the hatch's rim (or a door's sill, in): gone in
  if (k > E.hatch && E.hatch >= 2) {
    const rim = entryPts[E.hatch][1], sunk = rim - a.y;
    if (sunk > 0.75) return true;
  } else if (E.hatch === 1 && k >= n - 1) {
    const l = Math.hypot(entryPts[n - 1][0] - entryPts[n - 2][0], entryPts[n - 1][2] - entryPts[n - 2][2]);
    const left = Math.hypot(entryPts[n - 1][0] - a.x, entryPts[n - 1][2] - a.z);
    if (left < l * 0.45) return true;
  }
  if (avoidEye && Math.hypot(avoidEye[0] - a.x, avoidEye[1] - (a.y + 1.1), avoidEye[2] - a.z) < 0.85) return true;
  drawSoldier(a, p.id);
  return true;
}
const railGunP = [0, 0, 0];
function writeRider(p, yaw, pitch) {
  const rv = typeof p.veh === 'object' ? p.veh : G.vehicles.get(p.veh);   // (dev: BF.debugRiders may seat one in a BF.debugVehicles entry)
  if (!rv || !rv.alive) return;
  const S = VDEF[rv.type].seats[p.seat];
  if (!S || !S.exposed) return;
  // (stand: a standing seat that isn't a gun - the boat's helm; an armoured wagon's 30 mm gunner stands at his gun as the
  // emplacements' do, though his camera is the turret's: he had faced along the train with his arms at his sides)
  const turretSeat = (VDEF[rv.type].fixed || VDEF[rv.type].rail) && VDEF[rv.type].turret?.seat === p.seat;
  const standing = S.cam === 'gun' || !!S.stand, gunning = S.cam === 'gun' || turretSeat;
  if (turretSeat) { yaw = rv.turret; pitch = rv.gun || 0; }
  if (VDEF[rv.type].rail && p.seat === 1 && rv.mgYaw !== undefined) { yaw = rv.mgYaw; pitch = rv.mgPitch || 0; }   // (a wagon's machine gun: as it's laid, kept off the locomotive)   // at an emplacement: behind the gun, turned and leaning with it
  const B = vehicleBody(rv, riderBody);
  // the rider's root: the seat on the hull as drawn (turned with the turret for a turret seat), facing the aim or ahead
  const base = S.onTurret ? rv.turret : rv.yaw;
  if (S.onTurret) { mat4.compose(riderTmp, 0, 0, 0, rv.turret - rv.yaw, 0, 0, 1, 1, 1); mat4.multiply(riderRoot, B, riderTmp); } else riderRoot.set(B);
  mat4.compose(riderTmp, S.pos[0], S.pos[1] - (S.sit ?? (standing ? 1.5 : 0.27)), -S.pos[2], (gunning ? yaw : rv.yaw) - base, 0, 0, 1, 1, 1);
  mat4.multiply(riderRoot, riderRoot, riderTmp);
  if (rv.type === VT.TRAIN_CAR && p.seat === 0) {   // (a wagon's 30 mm turns on its ring 3.2 m ahead of the wagon's middle, not about the middle
    // as onTurret's seats do: its gunner stands RAIL_GUNNER.back behind the gun's pivot on his firing step, facing along it)
    const t = rv.turret ?? rv.yaw;
    mat4.transformPoint(trainGun(wheelM1, rv, false), 0, RAIL_GUNNER.step - 2.75, RAIL_GUNNER.back, railGunP);
    mat4.compose(riderRoot, railGunP[0], railGunP[1], railGunP[2], t, 0, 0, 1, 1, 1);
  }
  riderPos[0] = riderRoot[12]; riderPos[1] = riderRoot[13]; riderPos[2] = riderRoot[14];
  const ro = G.roster.get(p.id);
  let wheel = null;
  if (rv.type === VT.JEEP && p.seat === 0) {       // the jeep's driver steers: hands at ten to two on the wheel
    mat4.compose(wheelM1, JEEP_WHEEL[0], JEEP_WHEEL[1], JEEP_WHEEL[2], 0, JEEP_WHEEL[3], -(rv.steer || 0) * 1.4, 1, 1, 1);
    mat4.multiply(wheelM, B, wheelM1);
    wheel = { m: wheelM, r: mat4.transformPoint(wheelM, 0.165, 0.06, 0.085, wheelR), l: mat4.transformPoint(wheelM, -0.165, 0.06, 0.085, wheelL) };
  } else if (rv.type === VT.JEEP && p.seat === 1) {   // the gunner holds the machine gun's spade grips
    mat4.compose(wheelM1, JEEP_MG[0], JEEP_MG[1], JEEP_MG[2], yaw - rv.yaw, pitch, 0, 1, 1, 1);
    mat4.multiply(wheelM, B, wheelM1);
    wheel = { m: wheelM, r: mat4.transformPoint(wheelM, 0.075, 0.02, 0.5, wheelR), l: mat4.transformPoint(wheelM, -0.075, 0.02, 0.5, wheelL) };
  } else if (rv.type === VT.TRAIN_CAR && p.seat === 1) {   // a wagon's machine gunner on its spade grips
    const M = WAGON_MG, rel = yaw - rv.yaw;   // (the gun's pivot on its ring, in the wagon's frame: ahead of the gunner the way it's laid)
    mat4.compose(wheelM1, M.at[0] - Math.sin(rel) * M.ring, M.y, -M.at[1] - Math.cos(rel) * M.ring, rel, pitch, 0, 1, 1, 1);
    mat4.multiply(wheelM, B, wheelM1);
    wheel = { m: wheelM, r: mat4.transformPoint(wheelM, 0.075, 0.02, 0.33, wheelR), l: mat4.transformPoint(wheelM, -0.075, 0.02, 0.33, wheelL) };
  } else if (rv.type === VT.BOAT && p.seat <= 1) {   // the boat's helmsman on the wheel, its bow gunner on the gun's grips
    if (p.seat === 0) mat4.compose(wheelM1, BOAT_WHEEL[0], BOAT_WHEEL[1], BOAT_WHEEL[2], 0, BOAT_WHEEL[3], -(rv.steer || 0) * 1.4, 1, 1, 1);
    else mat4.compose(wheelM1, BOAT_MG[0], BOAT_MG[1], BOAT_MG[2], yaw - rv.yaw, pitch, 0, 1, 1, 1);
    mat4.multiply(wheelM, B, wheelM1);
    wheel = p.seat === 0 ? { m: wheelM, r: mat4.transformPoint(wheelM, 0.15, 0, 0.06, wheelR), l: mat4.transformPoint(wheelM, -0.15, 0, 0.06, wheelL) }
      : { m: wheelM, r: mat4.transformPoint(wheelM, 0.075, 0.02, 0.5, wheelR), l: mat4.transformPoint(wheelM, -0.075, 0.02, 0.5, wheelL) };
  } else if (rv.type === VT.TRANSPORT && TRANSPORT_GUNS.includes(p.seat)) {   // a gunner on his gun's spade grips (a door's, or the ramp's on its post)
    const i = TRANSPORT_GUNS.indexOf(p.seat), a = rv.doorAims?.[i];
    if (i < 2) {
      const sx = i ? 1 : -1;
      mat4.compose(wheelM1, sx * THELI_DOOR[0], THELI_DOOR[1], THELI_DOOR[2], (a ? a.yaw : rv.yaw - sx * Math.PI / 2) - rv.yaw, (a ? a.pitch : -0.25) - (rv.pitch || 0), 0, 1, 1, 1);
    } else {   // (the ramp's post: its head on the ramp as drawn, the gun upright on it)
      const r = rv.ramp ?? HC.level, c = Math.cos(r), sn = Math.sin(r), gy = HC.rampGun[1], gz = HC.rampGun[2];
      mat4.compose(wheelM1, 0, HC.ramp[1] + gy * c - gz * sn, HC.ramp[2] + gy * sn + gz * c, (a ? a.yaw : rv.yaw + Math.PI) - rv.yaw, (a ? a.pitch : -0.25) - (rv.pitch || 0), 0, 1, 1, 1);
    }
    mat4.multiply(wheelM, B, wheelM1);
    wheel = { m: wheelM, r: mat4.transformPoint(wheelM, 0.075, 0.02, 0.5, wheelR), l: mat4.transformPoint(wheelM, -0.075, 0.02, 0.5, wheelL) };
  } else if (rv.type === VT.TRAIN_CAR && p.seat === 0) {   // a wagon's 30 mm gunner on its grips, either side of the breech's rear
    trainGun(wheelM, rv, true);
    const g = RAIL_GUNNER.grip;
    wheel = { m: wheelM, r: mat4.transformPoint(wheelM, g[0], g[1], g[2], wheelR), l: mat4.transformPoint(wheelM, -g[0], g[1], g[2], wheelL) };
  } else if (rv.type === VT.HFLAK) {   // the heavy flak's gunner at the post under it: both hands on the periscope's handles, turning with the turret
    const sp = VDEF[rv.type].seats[0].pos;
    mat4.compose(wheelM1, sp[0], sp[1] + 1.32, sp[2], rv.turret - rv.yaw, 0, 0, 1, 1, 1);
    mat4.multiply(wheelM, B, wheelM1);
    wheel = { m: wheelM, r: mat4.transformPoint(wheelM, 0.2, -0.02, -0.28, wheelR), l: mat4.transformPoint(wheelM, -0.2, -0.02, -0.28, wheelL) };
  } else if (VDEF[rv.type].fixed) {   // at an emplacement: both hands on the gun as it traverses (the HMG's spade grips, the TOW's handles)
    mat4.compose(wheelM1, 0, rv.type === VT.HMG ? 1.0 : 1.05, 0, rv.turret - rv.yaw, rv.gun || 0, 0, 1, 1, 1);
    mat4.multiply(wheelM, B, wheelM1);
    const z = rv.type === VT.HMG ? 0.5 : 0.4, y = 0.02, x = rv.type === VT.HMG ? 0.075 : 0.16;   // (the nest's gun is the jeep's)
    wheel = { m: wheelM, r: mat4.transformPoint(wheelM, x, y, z, wheelR), l: mat4.transformPoint(wheelM, -x, y, z, wheelL) };
  } else if (rv.type === VT.TANK && p.seat === 1) {   // the tank's loader mans the roof gun from the open hatch
    mat4.compose(wheelM1, TANK_TURRET[0], TANK_TURRET[1], TANK_TURRET[2], rv.turret - rv.yaw, 0, 0, 1, 1, 1);
    mat4.multiply(wheelM, B, wheelM1);
    const mp = tankMg(yaw - rv.turret, riderMg);   // the mount travels round the hatch ring with the aim
    mat4.compose(wheelM1, mp[0], mp[1], mp[2], yaw - rv.turret, pitch, 0, 1, 1, 1);
    mat4.multiply(wheelM, wheelM, wheelM1);
    wheel = { m: wheelM, r: mat4.transformPoint(wheelM, 0.075, 0.02, 0.5, wheelR), l: mat4.transformPoint(wheelM, -0.075, 0.02, 0.5, wheelL) };
  }
  drawSoldier({
    wheel, root: riderRoot,
    x: riderPos[0], y: riderPos[1], z: riderPos[2], yaw: gunning ? yaw : rv.yaw, pitch: gunning ? pitch : 0,
    crouch: 0, team: p.team ?? rv.team, walk: 0, speed: 0, dead: 0, weapon: 0, reload: 0, seated: !standing, cls: ro ? ro.cls : 0,
  }, typeof p.id === 'number' ? p.id : 'rider' + p.id);   // (a soldier's own pose state: boarding and riding blend across)
}

const tmpM = mat4.create(), seatOf = new Map();
// everything writeVehicle reads that changes from frame to frame, to the millimetre / milliradian (cachedDraw's key)
const r3 = (x) => Math.round((x || 0) * 1000);
// the same key as numbers, compared in place (vehicleTok): it had been a ~60-character string built for every parked
// vehicle every frame, dozens of them. -> a count that moves on when anything in it changed (cachedDraw's key)
const VK_N = 32;
function vehicleTok(v) {
  const k = v._kk || (v._kk = new Int32Array(VK_N)), S = v.susp, d = v.doorAims;
  let i = 0, diff = false;
  const put = (x) => { if (k[i] !== x) { k[i] = x; diff = true; } i++; };
  put(v.type); put((v.make ?? v.team) | 0); put(v.team | 0); put(v.lod | 0); put(v.far ? 1 : 0);
  put(r3(v.x)); put(r3(v.y)); put(r3(v.z)); put(r3(v.yaw)); put(r3(v.pitch)); put(r3(v.roll)); put(r3(v.bob));
  put(S ? r3(S.h) : -1e9); put(S ? r3(S.p) : 0); put(S ? r3(S.r) : 0);
  put(r3(v.turret)); put(r3(v.gun)); put(r3(v.wheel)); put(r3(v.wheelRear)); put(r3(v.steer)); put(r3(v.rotor)); put(v.lights ? 1 : 0);
  put(r3(v.mgYaw)); put(r3(v.mgPitch)); put(r3(v.recoil)); put(r3(v.stab)); put(r3(v.radar)); put(v.hasRocket ? 1 : 0);
  for (let j = 0; j < 2; j++) { const a = d?.[j]; put(a ? r3(a.yaw) : -1e9); put(a ? r3(a.pitch) : 0); }
  if (diff || v._kv === undefined) { v._kv = (v._kv || 0) + 1; v._miss = (v._miss || 0) + 1; } else v._miss = 0;
  return v._kv;
}
function vehicleKey(v) {
  const S = v.susp, d = v.doorAims;
  return `${v.type},${v.make ?? v.team},${v.team},${v.lod},${v.far ? 1 : 0},${r3(v.x)},${r3(v.y)},${r3(v.z)},${r3(v.yaw)},${r3(v.pitch)},${r3(v.roll)},${r3(v.bob)},${S ? `${r3(S.h)},${r3(S.p)},${r3(S.r)}` : '-'},`
    + `${r3(v.turret)},${r3(v.gun)},${r3(v.wheel)},${r3(v.wheelRear)},${r3(v.steer)},${r3(v.rotor)},${v.lights ? 1 : 0},${r3(v.mgYaw)},${r3(v.mgPitch)},${r3(v.recoil)},${r3(v.stab)},${r3(v.radar)},${r3(v.ramp)},${v.hasRocket ? 1 : 0},`
    + `${d ? d.map((a) => (a ? `${r3(a.yaw)}:${r3(a.pitch)}` : '-')).join('/') : '-'}`;
}
// The sling under an HC-40 carrying a load (shared/sling.js): a cable from each of its two hooks down to a spreader
// bar over the load, four legs from the bar's ends to the load's corners. Paid out from the hooks over CARGO.deploy
// as it's hooked (the whole rig grown from them), reeled back up empty after it's let go. Drawn as rods from where
// the two vehicles are drawn this frame (the pilot's: both predicted), so the cables stay on both
const CG_HOOKS = [-2.2, 2.2];   // the hooks along the belly, model z (-Z ahead: build_models.py HC_HOOKS)
const CG_CABLE = [0.13, 0.13, 0.12], CG_BAR = [0.72, 0.56, 0.1], CG_REEL = 1.6;
const cgM = mat4.create(), cgI = mat4.create(), cgP = [[0, 0, 0], [0, 0, 0]], cgE = [[0, 0, 0], [0, 0, 0]], cgC = [[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]];
function cgAt(m, x, y, z, o) { o[0] = m[0] * x + m[4] * y + m[8] * z + m[12]; o[1] = m[1] * x + m[5] * y + m[9] * z + m[13]; o[2] = m[2] * x + m[6] * y + m[10] * z + m[14]; return o; }
function cgRod(w, a, b, k, o, width, col, mat) {   // a rod from a to b, both pulled toward o by (1 - k): paying out
  const ax = o[0] + (a[0] - o[0]) * k, ay = o[1] + (a[1] - o[1]) * k, az = o[2] + (a[2] - o[2]) * k;
  const bx = o[0] + (b[0] - o[0]) * k, by = o[1] + (b[1] - o[1]) * k, bz = o[2] + (b[2] - o[2]) * k;
  w.rod((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2, bx - ax, by - ay, bz - az, width, col, mat);
}
function drawSlings(eye) {
  for (const L of G.vehicles.values()) {
    if (!(L.slung >= 0) || !L.alive) continue;
    const H = G.vehicles.get(L.slung);
    if (H && H.alive && H.type === VT.TRANSPORT) drawSling(eye, H, L, L.slingT || G.time);
  }
  // dev: BF.debugSling = [{ heli, load, at }] - two BF.debugVehicles entries, the rig between them (at: when hooked)
  for (const d of window.BF?.debugSling || []) drawSling(eye, d.heli, d.load, d.at ?? -1e9);
  reelSlings();
}
// a container on the sling or falling: its prop's own mesh, colour and markings, turned as the box it was (make: the end ahead)
const cgoM = mat4.create(), cgoT = mat4.create();
function drawCargo(rv, eye) {
  const w = writerFor(rv.x, rv.y + 1.3, rv.z, 4), p = map.boxes[G.cargo.get(rv.id)]?.propObj;
  if (!w) return;
  const look = PROP_LOOK.container, h = p ? (p.h ??= propSeed(p)) : 0, c = look.cols[Math.floor(h * look.cols.length)], k = 0.85 + h * 0.3;
  mat4.compose(cgoM, rv.x, rv.y, rv.z, rv.yaw, rv.pitch, rv.roll, 1, 1, 1);
  mat4.compose(cgoT, 0, 0, 0, (rv.make ? -1 : 1) * Math.PI / 2, 0, 0, 1, 1, 1);
  mat4.multiply(cgoM, cgoM, cgoT);
  const col = [c[0] * k, c[1] * k, c[2] * k], mesh = sm('container', vehLod(Math.hypot(rv.x - eye[0], rv.y - eye[1], rv.z - eye[2])));
  if (mesh === undefined) w.box(cgoM, 0, 1.295, 0, 6.1, 2.59, 2.44, col, look.mat, undefined, 0, 0, h);
  else w.box(cgoM, 0, 0, 0, 1, 1, 1, col, look.mat, mesh, 0, 0, h);
}
function drawSling(eye, H, L, at) {
  const D = VDEF[L.type];
  if (!D || Math.hypot(L.x - eye[0], L.y - eye[1], L.z - eye[2]) > 900) return;
  const w = writerFor((H.x + L.x) / 2, (H.y + L.y) / 2 + 1, (H.z + L.z) / 2, 12);
  if (!w) return;
  mat4.compose(cgM, H.x, H.y, H.z, H.yaw, H.pitch || 0, H.roll || 0, 1, 1, 1);
  for (let i = 0; i < 2; i++) cgAt(cgM, 0, CARGO.hook, CG_HOOKS[i], cgP[i]);
  const o = [(cgP[0][0] + cgP[1][0]) / 2, (cgP[0][1] + cgP[1][1]) / 2, (cgP[0][2] + cgP[1][2]) / 2];
  // the load's corners and the bar over them, up the cable from its lift point
  mat4.compose(cgM, L.x, L.y, L.z, L.yaw, L.pitch || 0, L.roll || 0, 1, 1, 1);
  const ly = liftY(D), hx = (D.half ? D.half[0] : 1) * 0.75, hz = (D.half ? D.half[2] : 2) * 0.7;
  cgAt(cgM, -hx, ly, -hz, cgC[0]); cgAt(cgM, hx, ly, -hz, cgC[1]); cgAt(cgM, -hx, ly, hz, cgC[2]); cgAt(cgM, hx, ly, hz, cgC[3]);
  const lp = cgAt(cgM, 0, ly, 0, [0, 0, 0]);
  let ux = o[0] - lp[0], uy = o[1] - lp[1], uz = o[2] - lp[2];
  const ul = Math.hypot(ux, uy, uz) || 1; ux /= ul; uy /= ul; uz /= ul;
  const up = Math.min(2.4, ul * 0.3), bar = Math.min(1.8, hz * 0.8);
  const fx = -Math.sin(L.yaw), fz = -Math.cos(L.yaw);   // (the load's nose)
  for (let i = 0; i < 2; i++) {   // the bar's two ends: fore (0) over the front corners, aft (1) over the rear
    const s = i === 0 ? 1 : -1;
    cgE[i][0] = lp[0] + ux * up + fx * bar * s; cgE[i][1] = lp[1] + uy * up; cgE[i][2] = lp[2] + uz * up + fz * bar * s;
  }
  const k = clamp((G.time - at) / CARGO.deploy, 0, 1), ke = 1 - (1 - k) * (1 - k);
  // the hooks: the forward hook (model z -2.2: ahead) to the bar's fore end - but turned under it, the nearer
  const d00 = Math.hypot(cgP[0][0] - cgE[0][0], cgP[0][2] - cgE[0][2]) + Math.hypot(cgP[1][0] - cgE[1][0], cgP[1][2] - cgE[1][2]);
  const d01 = Math.hypot(cgP[0][0] - cgE[1][0], cgP[0][2] - cgE[1][2]) + Math.hypot(cgP[1][0] - cgE[0][0], cgP[1][2] - cgE[0][2]);
  const sw = d01 < d00;
  for (let i = 0; i < 2; i++) cgRod(w, cgP[i], cgE[sw ? 1 - i : i], ke, o, 0.035, CG_CABLE, MAT.METAL);
  cgRod(w, cgE[0], cgE[1], ke, o, 0.12, CG_BAR, MAT.PAINT);
  for (let c = 0; c < 4; c++) cgRod(w, cgE[c < 2 ? 0 : 1], cgC[c], ke, o, 0.03, CG_CABLE, MAT.METAL);
}
function reelSlings() {
  // reeling the cables back in after a load is let go: two cables hanging from the hooks, shortening, trailing back
  for (const H of G.vehicles.values()) {
    if (!H.reelT) continue;
    const u = (G.time - H.reelT) / CG_REEL;
    if (u >= 1 || !H.alive || H.type !== VT.TRANSPORT) { H.reelT = 0; continue; }
    const w = writerFor(H.x, H.y - 4, H.z, 12);
    if (!w) continue;
    const len = CARGO.len * (1 - u) * (1 - u);
    mat4.compose(cgM, H.x, H.y, H.z, H.yaw, H.pitch || 0, H.roll || 0, 1, 1, 1);
    for (let i = 0; i < 2; i++) {
      const a = cgAt(cgM, 0, CARGO.hook, CG_HOOKS[i], cgP[i]);
      const tx = -H.vx * 0.06 * len, tz = -H.vz * 0.06 * len, ty = -Math.sqrt(Math.max(0.01, len * len - tx * tx - tz * tz));
      w.rod(a[0] + tx / 2, a[1] + ty / 2, a[2] + tz / 2, tx, ty, tz, 0.035, CG_CABLE, MAT.METAL);
      w.box(cgI, a[0] + tx, a[1] + ty - 0.15, a[2] + tz, 0.16, 0.3, 0.16, CG_BAR, MAT.PAINT);
    }
  }
}

function writeVehicles(dt, night, lights, occupiedVehicle) {
  const skidBest = { k: 0, pos: null, level: 0 };
  const draw = !renderer.skip?.vehicles;   // BF.bench: measure vehicle geometry and its shadows separately from its lights and effects
  benders.fill(0);
  let nb = 0;
  const eye = G.camEye || [0, 0, 0];
  for (let i = hulks.length - 1; i >= 0; i--) {   // burnt hulks left behind by respawned vehicles
    const h = hulks[i];
    if (G.time > h.until) { hulks.splice(i, 1); continue; }
    { const d = Math.hypot(h.v.x - eye[0], h.v.y - eye[1], h.v.z - eye[2]); h.v.lod = vehLod(d); h.v.far = h.v.lod >= 2; }
    const vw = draw && writerFor(h.v.x, h.v.y + 1.5, h.v.z, isHeli(h.v.type) ? 8 : 4.5);
    if (vw) writeVehicle(vw, h.v);
  }
  // who sits where, once a frame (veh * 8 + seat): each vehicle had searched every soldier for its gunners
  seatOf.clear();
  for (const p of G.remote.values()) if (p.veh >= 0 && !seatOf.has(p.veh * 8 + p.seat)) seatOf.set(p.veh * 8 + p.seat, p);
  if (draw) drawSlings(eye);
  for (const rv of G.vehicles.values()) try {   // (one that throws leaves the others)
    guard.at('vehicle');
    const D = VDEF[rv.type];
    askSheet(OWN_SHEET[rv.type]);
    const keep = rv === occupiedVehicle;
    if (D.cargo) { if (draw && !rv.gone) drawCargo(rv, eye); continue; }
    if (draw && renderer?.taaOn && (D.cable || D.rail)) noteMover(rv, rv.x, rv.y + 1.2, rv.z, rv.yaw, moverReach(rv.type));
    if (D.cable) { drawCabin(rv, eye, night, lights, keep, draw ? dyn : null); continue; }
    if (D.rail) {   // (a wagon's machine gun laid where its gunner aims: seatAim keeps it off the locomotive)
      if (rv.type === VT.TRAIN_CAR) {
        let g = null;
        if (G.pred.veh === rv.id && G.pred.seat === 1) g = { yaw: input.yaw, pitch: input.pitch };
        else g = seatOf.get(rv.id * 8 + 1) || null;
        g ||= window.BF?.debugRiders?.find((d) => d.veh === rv.id && d.seat === 1) || null;
        const a = seatAim(rv, 1, g ? g.yaw : rv.yaw + Math.PI / 2, g ? g.pitch : 0, trAim);
        rv.mgYaw = Math.atan2(-a[0], -a[2]); rv.mgPitch = Math.asin(clamp(a[1], -1, 1));
      }
      drawTrainCar(rv, eye, night, lights, keep, draw ? writerFor(rv.x, rv.y + 2, rv.z, 8) : null);
      continue;
    }
    // gunner aim for the mounted MG
    const gunSeat = rv.type === VT.HELI ? 1 : 1;
    let gunner = null;
    if (G.pred.veh === rv.id && G.pred.seat === gunSeat) gunner = { yaw: input.yaw, pitch: input.pitch };
    else gunner = seatOf.get(rv.id * 8 + gunSeat) || null;
    gunner ||= window.BF?.debugRiders?.find((d) => d.veh === rv.id && d.seat === gunSeat) || null;   // dev hook
    rv.mgYaw = gunner ? gunner.yaw : (rv.type === VT.TANK ? rv.turret : rv.yaw);
    const guns = AIMED_GUNS[rv.type];
    if (guns) {   // the transport's gunners (seats 1, 2 the doors, 5 the ramp) and the bomber's: each gun where its gunner aims
      rv.doorAims ||= guns.map(() => null);
      for (let i = 0; i < guns.length; i++) {
        const seat = guns[i];
        let a = null;
        if (G.pred.veh === rv.id && G.pred.seat === seat) a = { yaw: input.yaw, pitch: input.pitch };
        else a = seatOf.get(rv.id * 8 + seat) || null;
        if (a) { const d = seatAim(rv, seat, a.yaw, a.pitch, doorTmp); rv.doorAims[i] = { yaw: Math.atan2(-d[0], -d[2]), pitch: Math.asin(clamp(d[1], -1, 1)) }; }
        else rv.doorAims[i] = null;
      }
    }
    rv.mgPitch = gunner ? (rv.type === VT.TANK ? Math.max(gunner.pitch, TANK_MG_MIN_PITCH) : gunner.pitch) : (rv.type === VT.HELI ? -0.2 : 0);
    rv.lights = night > 0.4 && (rv.occ & 1);
    { const d = Math.hypot(rv.x - eye[0], rv.y - eye[1], rv.z - eye[2]); rv.lod = vehLod(VDEF[rv.type].plane ? d / 2.2 : d); rv.far = rv.lod >= 2; rv.close = rv.lod === 0 && vehClose(d); }   // (a bomber, 31 m across, seen from its chase view 42 m behind: its levels that much further out)
    const vr = VDEF[rv.type].plane ? 18 : isHeli(rv.type) ? (rv.type === VT.TRANSPORT ? 14 : 8) : 4.5;
    const vw = draw && (keep ? writerFor(rv.x, rv.y + 1.5, rv.z, vr) : writerForMover(rv, rv.x, rv.y + 1.5, rv.z, vr, rv.y + (vr > 5 ? 7 : 4.5)));
    // an empty vehicle standing still, past full detail (the aerials' pennants are only gathered there), is the same
    // instances frame after frame: kept and copied while nothing that draws it changes (vehicleKey). On an iPhone the
    // vehicles were ~9% of the page's JavaScript, nearly all the dozens parked at the depots.
    // (a vehicle whose key changed three frames running - a boat bobbing at its jetty - is drawn directly: caching it
    // every frame cost more than drawing it)
    if (vw && renderer?.taaOn) noteMover(rv, rv.x, rv.y + 1.2, rv.z, rv.yaw, moverReach(rv.type));
    if (vw) { if (!keep && rv.alive && !rv.occ && rv.lod > 0 && window.BF?.vehCache !== false) { const tok = vehicleTok(rv); if (rv._miss > 2) writeVehicle(vw, rv); else cachedDraw(`veh${rv.id}${vw === dyn ? '' : 's'}`, tok, vw, (w) => writeVehicle(w, rv)); } else writeVehicle(vw, rv); }
    pm('vehicles.draw');
    const dist = Math.hypot(rv.x - eye[0], rv.z - eye[2]);
    if (!rv.alive && rv.plumeOnLanding) {   // a downed helicopter: fire and smoke trail while it falls, then a plume where it lands
      const g = map.groundAt(rv.x, rv.z, rv.y + 0.5);
      if (rv.y - g > 0.4) { if (dist < 300) { fx.fire(rv.x, rv.y + 1.2, rv.z, 0.7, dt, dist < 120); fx.damageSmoke(rv.x, rv.y + 1.6, rv.z, 1); } }
      else { rv.plumeOnLanding = false; addPlume(rv.x, rv.y + 0.8, rv.z, 70 + Math.random() * 40, 1.1, rv.id); }
    }
    if (!rv.alive) continue;   // wreck fires are timed plumes (see battleAmbience)
    { const hpK = rv.hp !== undefined ? 1 - rv.hp : 0;   // hp arrives as 0..1; damaged but not burning: dark smoke from the engine
      if (!rv.burning && hpK > 0.45 && dist < 160 && Math.random() < dt * (2 + hpK * 6)) {
        const p = toWorld(rv.x, rv.y, rv.z, rv.yaw, 0, isHeli(rv.type) ? 2.2 : 1.6, VDEF[rv.type].tracked ? -2.2 : rv.type === VT.JEEP ? 1.4 : -1.5, [0, 0, 0]);
        fx.damageSmoke(p[0], p[1], p[2], hpK);
      } }
    if (rv.burning && dist < 180) fx.fire(rv.x, rv.y + (isHeli(rv.type) ? 2.6 : 1.5), rv.z, 0.45, dt, dist < 60);   // badly damaged, still running
    // engine audio
    pm('vehicles.fx');
    if (VDEF[rv.type].plane) {   // a strike round's bomber: four engines' drone with its Doppler (the scenery raids' voice)
      const d3 = Math.hypot(rv.x - eye[0], rv.y - eye[1], rv.z - eye[2]), toward = d3 > 1 ? -((rv.x - eye[0]) * rv.vx + (rv.y - eye[1]) * rv.vy + (rv.z - eye[2]) * rv.vz) / d3 : 0;
      if (d3 < 2500) audio.plane?.('bomber' + rv.id, [rv.x, rv.y, rv.z], 343 / (343 - clamp(toward, -200, 200)), d3, G.frame, 1.4);
    } else if (dist < 160 && (rv.occ || rv.rotorSpeed > 2) && !VDEF[rv.type].fixed) audio.engine(rv.id, VDEF[rv.type].tracked ? VT.TANK : rv.type === VT.TRANSPORT ? VT.TRANSPORT : isHeli(rv.type) ? VT.HELI : rv.type,   // (voiced by family: tracked, rotor; the HC-40's tandem its own)
      [rv.x, rv.y + 1, rv.z], isHeli(rv.type) ? (rv.rotorSpeed > 10 ? 1 : 0) : rv.throttle, rv.speed, G.frame, rv.rotorSpeed, rv.turret);
    pm('vehicles.audio');
    // sideways slide (from the rendered motion) drives the tyre-skid voice
    if (rv.type === VT.JEEP && dt > 0) {
      const lat = rv.skidPrev ? Math.abs(((rv.x - rv.skidPrev[0]) * Math.cos(rv.yaw) - (rv.z - rv.skidPrev[1]) * Math.sin(rv.yaw)) / dt) : 0;
      rv.skidPrev = [rv.x, rv.z];
      rv.slip = lerp(rv.slip || 0, clamp((lat - 2.5) / 7, 0, 1), 1 - Math.exp(-dt * 10));
      if (rv.onGround !== 0 && rv.slip * 100 / (10 + dist) > skidBest.k) { skidBest.k = rv.slip * 100 / (10 + dist); skidBest.pos = [rv.x, rv.y + 0.4, rv.z]; skidBest.level = rv.slip; }
    }
    // headlights / searchlight
    if (rv.lights && !VDEF[rv.type].plane) {   // (a bomber's lamps: its navigation lights, writeBomber)
      const fx_ = -Math.sin(rv.yaw), fz = -Math.cos(rv.yaw), rx = Math.cos(rv.yaw), rz = -Math.sin(rv.yaw);
      if (isHeli(rv.type)) {
        const p = toWorld(rv.x, rv.y, rv.z, rv.yaw, 0, 0.8, 3.6, [0, 0, 0]);
        const dir = [fx_ * 0.6, -0.8, fz * 0.6], l = Math.hypot(...dir);
        lights.push({ x: p[0], y: p[1], z: p[2], r: 70, cr: 1, cg: 0.93, cb: 0.8, i: 5, dir: dir.map((c) => c / l), cos: 0.9, keep, haze: CONES.search });
      } else {
        // one cone per headlamp (positions match the vehicle models), toed out slightly
        const [side, up, fwd] = VDEF[rv.type].tracked ? [1.25, 1.28, 3.3] : [0.62, 1.12, 2.32];
        for (const sd of [-1, 1]) {
          const p = toWorld(rv.x, rv.y, rv.z, rv.yaw, side * sd, up, fwd, [0, 0, 0]);
          const dir = [fx_ + rx * sd * 0.08, -0.12, fz + rz * sd * 0.08], l = Math.hypot(...dir);
          lights.push({ x: p[0], y: p[1], z: p[2], r: 45, cr: 1, cg: 0.93, cb: 0.8, i: 3.2, dir: dir.map((c) => c / l), cos: 0.84, keep, haze: CONES.head });
        }
      }
    }
    // ground interaction: tracks, spray, exhaust, downwash
    if (D.ground && rv.onGround) {
      const fx2 = -Math.sin(rv.yaw), fz2 = -Math.cos(rv.yaw), rx = Math.cos(rv.yaw), rz = -Math.sin(rv.yaw);
      const halfW = VDEF[rv.type].tracked ? 1.45 : 0.98;
      if (!rv.lastSplat) rv.lastSplat = [rv.x, rv.z];
      const moved = Math.hypot(rv.x - rv.lastSplat[0], rv.z - rv.lastSplat[1]);
      if (moved > 0.4 && moved < 6) {
        const mx = (rv.x + rv.lastSplat[0]) / 2, mz = (rv.z + rv.lastSplat[1]) / 2;
        const onBox = map.queryBoxes(rv.x - 0.5, rv.y - 0.3, rv.z - 0.5, rv.x + 0.5, rv.y + 0.2, rv.z + 0.5, []).length;
        if (!onBox && VDEF[rv.type].tracked && map.heightAt(rv.x, rv.z) > -0.3) {   // only tank tracks leave ruts
          const ang = Math.PI - rv.yaw, depth = VDEF[rv.type].tracked ? 0.85 : 0.55 + G.env.wet * 0.2;
          for (const sd of [-1, 1]) renderer.splat(mx + rx * halfW * sd, mz + rz * halfW * sd, VDEF[rv.type].tracked ? 0.32 : 0.16, moved / 2 + 0.15, ang, depth, 0, 0);
        }
        rv.lastSplat = [rv.x, rv.z];
      } else if (moved >= 6) rv.lastSplat = [rv.x, rv.z];
      if (rv.speed > 3 && dist < 120 && Math.random() < dt * (rv.speed * 1.2)) {
        const sd = Math.random() < 0.5 ? -1 : 1, back = VDEF[rv.type].tracked ? 3 : 1.4;
        fx.wheelSpray(rv.x + rx * halfW * sd - fx2 * back, rv.y, rv.z + rz * halfW * sd - fz2 * back, rv.vx, rv.vz, G.env.wet, VDEF[rv.type].tracked);
      }
      if (VDEF[rv.type].tracked && (rv.occ & 1) && dist < 100 && Math.random() < dt * (3 + Math.abs(rv.throttle) * 8)) {
        const p = toWorld(rv.x, rv.y, rv.z, rv.yaw, (Math.random() < 0.5 ? -0.9 : 0.9), 1.8, -2.8, [0, 0, 0]);
        fx.exhaust(p[0], p[1], p[2], 0.5 + Math.abs(rv.throttle));
      }
      if (rv.type === VT.JEEP && (rv.occ & 1) && dist < 70 && Math.random() < dt * (1.5 + Math.abs(rv.throttle) * 5)) {   // tailpipe puffs
        const p = toWorld(rv.x, rv.y, rv.z, rv.yaw, 0.55, 0.45, -2.15, [0, 0, 0]);
        fx.exhaust(p[0], p[1], p[2], 0.3 + Math.abs(rv.throttle) * 0.5);
      }
      // tyre marks: locked or sliding rear wheels leave dark scuffed streaks (sliding jeeps, and our own on the handbrake)
      if (rv.type === VT.JEEP) {
        const braking = G.pred.veh === rv.id && G.pred.seat === 0 && input.keys.has('Space') && rv.speed > 2;
        const k = Math.max(rv.slip || 0, braking ? 0.6 : 0);
        rv.skidW = rv.skidW || [null, null];
        [-1, 1].forEach((sd, w) => {
          const px = rv.x + rx * 0.9 * sd - fx2 * 1.25, pz = rv.z + rz * 0.9 * sd - fz2 * 1.25;
          const last = rv.skidW[w];
          if (k < 0.12 || dist > 160) { rv.skidW[w] = null; return; }
          if (!last) { rv.skidW[w] = [px, pz]; return; }
          const dx = px - last[0], dz = pz - last[1], L = Math.hypot(dx, dz);
          if (L < 0.3) return;
          if (L < 4 && map.heightAt(px, pz) > WATER_LEVEL - 0.1 && !map.queryBoxes(px - 0.2, rv.y - 0.4, pz - 0.2, px + 0.2, rv.y + 0.2, pz + 0.2, []).length) {
            const ang = Math.PI - Math.atan2(-dx, -dz), a = Math.min(1, 0.35 + k * 0.6);
            renderer.splat((px + last[0]) / 2, (pz + last[1]) / 2, 0.21, L / 2 + 0.08, ang, 0.7 * a, 0, 0);   // rut channel: darkened, grass flattened (the ground-fx texel is ~0.4 m)
          }
          rv.skidW[w] = [px, pz];
        });
      }
      if (rv.type === VT.JEEP && rv.slip > 0.2 && G.env.wet < 0.5 && dist < 120 && Math.random() < dt * 30 * rv.slip) {   // handbrake slides kick up dust
        const sd = Math.random() < 0.5 ? -1 : 1;
        fx.skidDust(rv.x + rx * 0.95 * sd - fx2 * 1.3, rv.y, rv.z + rz * 0.95 * sd - fz2 * 1.3, rv.vx || 0, rv.vz || 0, rv.slip);
      }
    } else if (rv.type === VT.BOAT && !rv.onGround && rv.speed > 1.5 && dist < 220) {   // the wake: bow spray and churn astern
      const fx2 = -Math.sin(rv.yaw), fz2 = -Math.cos(rv.yaw), rx = Math.cos(rv.yaw), rz = -Math.sin(rv.yaw), k = clamp(rv.speed / 18, 0, 1);
      for (let n = dt * (8 + 30 * k); n > 0; n--) if (n >= 1 || Math.random() < n)
        fx.boatWake(rv.x + fx2 * (2.2 - k * 0.8), rv.z + fz2 * (2.2 - k * 0.8), rv.x - fx2 * 4.3, rv.z - fz2 * 4.3, rx, rz, rv.vx, rv.vz, k);
    } else if (isHeli(rv.type) && rv.rotorSpeed > 10) {
      const g = Math.max(0, map.heightAt(rv.x, rv.z));
      const alt = rv.y - g;
      if (alt < 28 && nb < 4) {   // downwash: grass flattens, tree crowns lean away (reaches treetops from ~28 m)
        const k = 1 - alt / 28;
        benders.set([rv.x, rv.z, 12, k * 1.6], nb * 4); nb++;
        if (dist < 160) {   // much more of it the lower it hovers: ~10 puffs/s at 20 m up to ~120/s skimming the ground
          const water = map.heightAt(rv.x, rv.z) < WATER_LEVEL;
          for (let n = dt * (10 + 110 * k * k); n > 0; n--) if (n >= 1 || Math.random() < n) fx.downwash(rv.x, g, rv.z, k, water, G.env.wet);
        }
      }
    }
  } catch (e) { guard.fail('vehicle', e); }
  audio.skid(skidBest.pos || [0, 0, 0], skidBest.pos ? skidBest.level : 0);
}

// smoke grenades' clouds (E.SMOKE): each grows over SMOKE.grow s round a point SMOKE.rise over the canister, holds, and
// thins out over the last SMOKE.fade of SMOKE.dur, kept up by big slow puffs (fx.smokeScreen) - the server's own
// timing (smokeRadius), so bots and players are hidden alike
G.smokes = [];
const smokeWind = [0, 0, 0];
function smokeScale(c) { const age = smokeAge(c); return age < 0 || age > SMOKE.dur ? 0 : Math.min(1, age / SMOKE.grow, (SMOKE.dur - age) / SMOKE.fade + 0.25); }
function smokeAge(c) { return ((G.renderTick ?? c.tick) - c.tick) * DT; }   // (the server's clock, as its smokeRadius: bots and players are hidden alike)
function smokeLive(p) { return G.smokes.some((c) => Math.abs(c.x - p.x) < 1 && Math.abs(c.z - p.z) < 1 && smokeScale(c) > 0); }
function smokeScreens(dt) {
  for (let i = G.smokes.length - 1; i >= 0; i--) {
    const c = G.smokes[i], k = smokeScale(c);
    if (smokeAge(c) > SMOKE.dur) { G.smokes.splice(i, 1); continue; }
    if (k <= 0) continue;
    const r = SMOKE.radius * k;
    const ws = G.env.windSpeed || 0, wd = G.env.windDir || 0; smokeWind[0] = Math.cos(wd) * ws; smokeWind[2] = Math.sin(wd) * ws;
    // ~9 big puffs a second at full size (~55 alive): fewer layers for each pixel to blend - a cloud of ~220 smaller
    // ones cost 20 ms a frame from inside it at 1600x1200 on an M1 Pro, and more than one a frame had spawned at 60 fps
    c.puffs = (c.puffs || 0) + dt * 9 * (0.4 + 0.6 * k);
    for (let n = Math.min(4, Math.floor(c.puffs)); n > 0; n--) fx.smokeScreen(c.x, c.y + SMOKE.rise * k, c.z, r, smokeWind);   // (the centre rises from the canister as it grows)
    c.puffs -= Math.floor(c.puffs);
  }
}
// a strike round's bomb whistling down (audio.bombWhistle): once a bomb, as it's first seen, if it lands within 260 m of
// the listener; at most one every 0.35 s, so a stick is a few overlapping shrieks rather than a chord
const heardBombs = new Set();
let lastWhistle = 0;
function bombWhistle(p) {
  if (heardBombs.has(p.id)) return;
  if (heardBombs.size > 200) heardBombs.clear();
  heardBombs.add(p.id);
  if (G.time - lastWhistle < 0.35 || !audio.listener) return;
  const W = VW[7], h = 1 / 15;   // (its fall stepped down to the ground, as bombFall's)
  let x = p.x, y = p.y, z = p.z, vy = p.vy, t = 0;
  while (t < W.life && y > Math.max(map.heightAt(x, z), WATER_LEVEL)) { vy += W.gravity * h; x += p.vx * h; y += vy * h; z += p.vz * h; t += h; }
  const L = audio.listener;
  if (t < 0.8 || Math.hypot(x - L.x, z - L.z) > 260) return;
  lastWhistle = G.time;
  audio.bombWhistle([p.x, p.y, p.z], t);
}
// a strike round's bomb as it leaves the bay (first seen): the shackle's clack and the air (audio.bombRelease); from
// our own bomber, BOMBS AWAY on the bombsight (G.bombsAway) and the stick's fall kept to mark where it lands
const releasedBombs = new Set();
function bombFirstSeen(p) {
  if (releasedBombs.has(p.id)) return;
  if (releasedBombs.size > 200) releasedBombs.clear();
  releasedBombs.add(p.id);
  audio.bombRelease([p.x, p.y, p.z]);
  const v = G.predVeh;
  if (v && VDEF[v.type].plane && G.pred.seat < 2 && Math.hypot(p.x - v.x, p.y - v.y, p.z - v.z) < 40) G.bombsAway = G.time;
}
// a strike round's bomb going off (BOOM.BOMB): kept BOMB_MARK s, marked on the HUD where it fell (hud.js drawOverlay) -
// in the smoke and from 150 m up a stick's bursts run together, and the bomb aimer should see where theirs went
const BOMB_MARK = 9;
function bombHit(e) {
  const hits = (G.bombHits ||= []);
  while (hits.length && G.time - hits[0].t > BOMB_MARK) hits.shift();
  const own = G.time - (G.bombsAway ?? -1e9) < 14;
  hits.push({ x: e.x, y: map.heightAt(e.x, e.z), z: e.z, t: G.time, own });
}
// the bombsight (a bomber's pilot or bomb aimer): where the stick let go now lands - the first bomb (bombFall) and the
// rest laid out ahead of it along the plane's way, a bomb every VW[7].interval s - and the base target or standing AA
// bunker it would straddle (within the bomb's reach of the line), for hud.js
// The HC-40 pilot's sling sight (shared/sling.js; the server's slingTarget / dropLanding): looking for a load, the
// nearest liftable vehicle under it with where to go to hook it (CARGO.window); carrying one, where it would land if
// let go now and how hard - safe, damaged or wrecked by CARGO.drop - with FIRE's hold to let go (G.slingHold)
const SL_SEEK = 32;   // m off sideways a vehicle is still pointed out
function slingSight(rv) {
  if (rv.type !== VT.TRANSPORT || G.pred.seat !== 0 || !G.predVeh || !G.alive) return null;
  const v = G.predVeh, L = predLoadFor(v), W = CARGO.window;
  if (L) {
    const D = VDEF[L.type], R = G.vehicles.get(L.id) || L, g = D.boat ? 9.8 : 18;
    let x = R.x, y = R.y, z = R.z, vy = L.vy, t = 0, floor = 0;
    for (; t < 8; t += 0.05) {   // its fall, as stepGround's: under the ground vehicles' gravity, its way kept
      floor = map.groundAt ? map.groundAt(x, z, y + 0.5) : map.heightAt(x, z);
      if (D.boat) floor = Math.max(floor, WATER_LEVEL);
      if (y <= floor) break;
      vy -= g * 0.05; x += L.vx * 0.05; y += vy * 0.05; z += L.vz * 0.05;
    }
    const speed = L.onGround ? 0 : Math.max(0, -vy), S = CARGO.drop;
    const k = speed <= S.safe ? 0 : Math.min(1, (speed - S.safe) / (S.wreck - S.safe));
    return { carry: true, cargo: !!D.cargo, name: D.name.toUpperCase(), x, y: floor, z, k, rest: !!L.onGround, hold: G.slingHold / CARGO.release, r: Math.max(2, (D.half ? Math.max(D.half[0], D.half[2]) : 2)) };
  }
  const hy = rv.y + CARGO.hook, fast = Math.hypot(v.vx, v.vy, v.vz) > W.speed;
  let best = null, bd = SL_SEEK;
  for (const o of G.vehicles.values()) {
    const D = VDEF[o.type];
    if (o === rv || !o.alive || !D?.sling || o.slung >= 0) continue;
    const d = Math.hypot(o.x - rv.x, o.z - rv.z), below = hy - (o.y + liftY(D));
    if (d < bd && below > -4 && below < 60) { bd = d; best = { o, d, below }; }
  }
  const bx = containerUnder(map, rv.x, hy, rv.z, bd, -4, 60);   // (a container: a box of the map)
  if (bx) { const x = (bx.min[0] + bx.max[0]) / 2, z = (bx.min[2] + bx.max[2]) / 2; best = { o: { type: VT.CONTAINER, team: G.team, x, y: bx.min[1], z }, d: Math.hypot(x - rv.x, z - rv.z), below: hy - bx.max[1] }; }
  if (!best) return null;
  const { o, d, below } = best, D = VDEF[o.type];
  const cue = d > W.r ? `${Math.ceil(d - W.r * 0.5)} m OFF` : below > W.hi ? `LOWER ${Math.ceil(below - W.hi + 1)} m` : below < W.lo ? `CLIMB ${Math.ceil(W.lo - below + 1)} m` : fast ? 'SLOW DOWN' : '';
  // which way to fly, by the view: the vehicle relative to the helicopter's nose
  const dx = o.x - rv.x, dz = o.z - rv.z, fx = -Math.sin(rv.yaw), fz = -Math.cos(rv.yaw);
  const ahead = dx * fx + dz * fz, right = dx * -fz + dz * fx;
  const way = d <= W.r ? '' : Math.abs(ahead) > Math.abs(right) ? (ahead > 0 ? 'AHEAD' : 'BEHIND') : right > 0 ? 'RIGHT' : 'LEFT';
  return { carry: false, name: D.name.toUpperCase(), foe: o.team !== G.team, x: o.x, y: o.y + liftY(D), z: o.z, ready: !cue, cue: cue && way ? `${cue} ${way}` : cue,
    hx: rv.x, hz: rv.z, hg: map.groundAt ? map.groundAt(rv.x, rv.z, rv.y) : map.heightAt(rv.x, rv.z) };
}

function bombSight(rv) {
  if (!VDEF[rv.type]?.plane || G.pred.seat > 1) return null;
  const src = G.pred.seat === 0 && G.predVeh ? { ...G.predVeh, x: rv.x, y: rv.y, z: rv.z } : rv;
  const st = (G.predVeh || G.serverVeh)?.w?.[0], W = VW[7];
  const left = st ? (st.reload > 0 ? 0 : st.mag) : W.mag, n = Math.max(1, left || W.mag);
  const f = bombFall(src, map), sp = Math.hypot(src.vx, src.vz) || 1, ux = src.vx / sp, uz = src.vz / sp, len = sp * W.interval * (n - 1);
  const bx = f[0] + ux * len, bz = f[2] + uz * len;
  const a = [f[0], f[1], f[2]], b = [bx, Math.max(map.heightAt(bx, bz), WATER_LEVEL), bz];
  // what it'd hit: the nearest to the line within reach, of the base's targets with something standing and the bunkers
  let on = null, best = Infinity;
  const near = (x, z, half) => {
    const t = clamp(((x - a[0]) * ux + (z - a[2]) * uz) / Math.max(len, 1e-3), 0, 1), px = a[0] + ux * len * t, pz = a[2] + uz * len * t;
    const d = Math.hypot(x - px, z - pz) - half;
    return d < STRIKE.bomb.radius * 0.7 ? d : Infinity;
  };
  const S = G.strike, base = map.base;
  if (S && base && S.attacker === G.team) {
    for (const t of base.targets || []) {
      if (!t.boxes.some((id) => map.alive[id])) continue;
      const d = near(t.x, t.z, Math.min(t.w, t.d) / 2);
      if (d < best) { best = d; on = { name: t.kind.toUpperCase(), x: t.x, y: t.y ?? map.heightAt(t.x, t.z), z: t.z }; }
    }
    (base.bunkers || []).forEach((bk, k) => {
      if (S.bunkers?.[k] === 0) return;
      const d = near(bk.cx, bk.cz, 5);
      if (d < best) { best = d; on = { name: `AA BUNKER ${map.flags[bk.flag]?.name ?? ''}`.trim(), x: bk.cx, y: bk.y0 ?? map.heightAt(bk.cx, bk.cz), z: bk.cz }; }
    });
  }
  // which way to look for it, should it be off the screen: by the view's own angles against the way to the release point
  const e = camEye(), dx = a[0] - e[0], dy = a[1] - e[1], dz = a[2] - e[2];
  const dyaw = wrapAngle(Math.atan2(-dx, -dz) - input.yaw), dpitch = Math.atan2(dy, Math.hypot(dx, dz)) - input.pitch;
  const look = Math.abs(dyaw) > 0.7 ? (dyaw > 0 ? '◀ LOOK LEFT' : 'LOOK RIGHT ▶') : dpitch > 0 ? '▲ LOOK UP' : '▼ LOOK DOWN';
  return { a, b, n, left, reload: st?.reload > 0 ? st.reload : 0, on, ux, uz, step: sp * W.interval, away: G.bombsAway, look };
}
// a strike round's air-raid siren: the defenders' radar (a bunker they hold, STRIKE.radar) picking up an enemy bomber
// sounds it, at most once a minute
let sirenAt = -1e9;
// an AA bunker bombed to a ruin (S.bunkers): said to everyone, the side that lost it in the danger colour
function bunkerFell(i) {
  const b = map.base?.bunkers?.[i], f = b && map.flags[b.flag];
  if (!f || !G.strike) return;
  hud.notice(`AA BUNKER ${f.name} DESTROYED`, G.team === 1 - G.strike.attacker ? '#ff6b5b' : '#f2c14e', 3, 2);
}
// an AA bunker's radar sees: its flag held by that side, and the bunker standing (S.bunkers: a ruin's radar is dark)
function bunkerSees(i, team) {
  if (!map.flags[i]?.bunker || G.flags?.[i]?.owner !== team) return false;
  const k = map.base?.bunkers?.findIndex((b) => b.flag === i) ?? -1;
  return !(k >= 0 && G.strike?.bunkers?.[k] === 0);
}
function strikeSiren() {
  if (!G.strike || G.strike.attacker === G.team || G.phase !== 0 || G.time - sirenAt < 60) return;
  for (const v of G.vehicles.values()) {
    if (!VDEF[v.type].plane || v.team === G.team || !v.alive) continue;
    if (map.flags.some((f, i) => bunkerSees(i, G.team) && Math.hypot(v.x - f.x, v.z - f.z) < STRIKE.radar)) { sirenAt = G.time; audio.airRaidSiren(); return; }
  }
}

function writeProjectiles(dt) {
  smokeScreens(dt);
  for (const p of G.projs) {
    const sp = Math.hypot(p.vx, p.vy, p.vz);
    const yaw = Math.atan2(-p.vx, -p.vz), pitch = sp > 0.1 ? Math.asin(clamp(p.vy / sp, -1, 1)) : 0;
    if (p.type === PROJ.ROCKET || p.type === PROJ.HROCKET) {
      const s = p.type === PROJ.HROCKET ? 0.75 : 1;
      mat4.compose(tmpM, p.x, p.y, p.z, yaw, pitch, 0, s, s, s);
      rocketMesh(dyn, tmpM, 0, 1);
      if (Math.random() < dt * 90) fx.rocketTrail(p.x - p.vx * 0.006, p.y - p.vy * 0.006, p.z - p.vz * 0.006, p.vx, p.vy, p.vz);
      fx.light(p.x, p.y, p.z, 10, 1, 0.55, 0.25, 4, 0.03);
      audio.rocketFlight(p.id, [p.x, p.y, p.z], [p.vx, p.vy, p.vz], G.frame);
    } else if (p.type === PROJ.BOMB) {   // a strike round's bomb: a dark capsule nosing over as it falls (the scenery raids' look)
      mat4.compose(tmpM, p.x, p.y, p.z, yaw, pitch, 0, 1, 1, 1);
      dyn.box(tmpM, 0, 0, 0, 0.38, 0.38, 1.8, BOMB_COL, MAT.METAL, SHAPE.CAP);
      bombFirstSeen(p);
      bombWhistle(p);
    } else if (p.type === PROJ.SHELL) {
      mat4.compose(tmpM, p.x, p.y, p.z, yaw, pitch, 0, 1, 1, 1);
      dyn.box(tmpM, 0, 0, 0, 0.12, 0.12, 0.5, [6, 4, 1.5], MAT.EMISSIVE);
      fx.shellTrail(p.x, p.y, p.z);
    } else if (p.type === PROJ.SMOKE) {   // a smoke canister: tumbling in flight, then lying on its side hissing out its jet
      const flying = sp > 0.3;
      mat4.compose(tmpM, p.x, p.y, p.z, flying ? G.time * 7 + p.id : p.id * 1.7, flying ? G.time * 9 : 0, flying ? 0 : Math.PI / 2, 1, 1, 1);
      smokeCanMesh(dyn, tmpM);
      if (!flying && smokeLive(p) && Math.random() < dt * 14) fx.smokeJet(p.x, p.y, p.z);
    } else if (p.type === PROJ.BEACON) {   // a squad's spawn beacon, its lamp blinking in the team's colour
      const blink = Math.sin(G.time * 5 + p.id) > 0.6 ? 1 : 0;
      mat4.compose(tmpM, p.x, p.y, p.z, p.id * 0.7, 0, 0, 1, 1, 1);
      beaconMesh(dyn, tmpM, p.team, blink);
      if (blink) fx.light(p.x, p.y + 0.4, p.z, 3, ...(p.team ? [1, 0.5, 0.2] : [0.3, 0.55, 1]), 0.8, 0.02);
    } else if (p.type === PROJ.MINE) {   // an AT mine: a squat drum with its pressure plate; ours ringed in the team colour
      mat4.compose(tmpM, p.x, p.y - 0.04, p.z, p.id * 0.9, 0, 0, 1, 1, 1);
      mineMesh(dyn, tmpM, p.team === G.team ? G.team : -1);
    } else if (p.type === PROJ.KIT) {   // a first aid kit: tumbling in flight, lying flat once down (a faint glow to find it by)
      const flying = sp > 0.3;
      mat4.compose(tmpM, p.x, p.y, p.z, flying ? G.time * 6 + p.id : p.id * 2.4, flying ? G.time * 4 : 0, 0, 1, 1, 1);
      kitMesh(dyn, tmpM);
      if (!flying) fx.light(p.x, p.y + 0.3, p.z, 2.2, 0.55, 1, 0.55, 0.6 + 0.3 * Math.sin(G.time * 3 + p.id), 0.02);
    } else {
      mat4.compose(tmpM, p.x, p.y, p.z, G.time * 8 + p.id, G.time * 11, 0, 1, 1, 1);
      grenadeMesh(dyn, tmpM);
      if (Math.sin(G.time * 18) > 0.6) fx.light(p.x, p.y + 0.2, p.z, 2.5, 1, 0.1, 0.05, 2, 0.02);
    }
  }
}

// ---- doors: painted plank leaves that swing ~95 degrees on their hinge away from whoever opened them (eased, ~0.45 s) ----
const DOOR_COLS = [[0.17, 0.25, 0.18], [0.36, 0.14, 0.1], [0.3, 0.21, 0.13], [0.22, 0.27, 0.31], [0.42, 0.36, 0.26]];
const doorM = mat4.create();
function doorMid(d) { const [x, z] = mapDoorMid(map, d); return [x, d.y + 1, z]; }   // (in the world: a turned house's door through its frame)
function doorFrameUp(d) { if (!G.visAlive[d.boxId]) return false; for (const id of d.jambs) if (!G.visAlive[id]) return false; return true; }
function writeDoors(dt, eye) {
  for (const d of map.doors) {
    const want = d.open ? 1 : 0;
    d.ang = d.ang ?? want;
    if (d.ang !== want) d.ang = want > d.ang ? Math.min(1, d.ang + dt / 0.45) : Math.max(0, d.ang - dt / 0.45);
    const m = d._mid || (d._mid = doorMid(d));   // (doors don't move: their middle once; the distance before anything else)
    if (Math.hypot(m[0] - eye[0], m[2] - eye[2]) > 110 || !doorFrameUp(d)) continue;
    const out = writerFor(m[0], m[1], m[2], 1.3); if (!out) continue;
    cachedDraw(d._cid ||= 'door' + d.id, d.ang === want ? d.ang * (d.swing ?? 1) : null, out, d._draw ||= (out) => drawDoor(d, out));   // (at rest: cached; swinging: live)
  }
}
function drawDoor(d, out) {   // a door's leaf, panels, knob and hinges at its current swing
  const dx = d.axis === 'x' ? 1 : 0, dz = d.axis === 'x' ? 0 : 1, y0 = Math.atan2(-dz, dx) + (d.hingeHi ? Math.PI : 0), hinge = d.hingeHi ? d.a1 - 0.02 : d.a0 + 0.02;   // (hingeHi: a door turned with its house, hinged at the high end)
  if (d.sgn === undefined) {   // which way round the hinge is into the house
    const nx = d.axis === 'x' ? 0 : d.inward, nz = d.axis === 'x' ? d.inward : 0;
    d.sgn = (-Math.sin(y0) * nx - Math.cos(y0) * nz) >= 0 ? 1 : -1;
  }
  const e = d.ang * d.ang * (3 - 2 * d.ang), yaw = y0 + d.sgn * (d.swing ?? 1) * e * 1.66;   // (swing -1: out of the house, away from whoever opened it from inside)
  let hx = d.axis === 'x' ? hinge : d.c, hz = d.axis === 'x' ? d.c : hinge, turn = 0;
  if (d.fr !== undefined) { const f = map.frames[d.fr]; [hx, hz] = [toWorldX(f, hx, hz), toWorldZ(f, hx, hz)]; turn = f.yaw; }   // a turned house's door: hinge and swing in its frame
  mat4.compose(doorM, hx, d.y, hz, yaw + turn, 0, 0, 1, 1, 1);
  const W = DOOR_W - 0.05, H = DOOR_H - 0.12, col = DOOR_COLS[(d.col ?? d.id) % DOOR_COLS.length];   // (col: a door that kept its colour when one before it was taken away)
  const dark = [col[0] * 0.72, col[1] * 0.72, col[2] * 0.72];
  out.box(doorM, W / 2, H / 2, 0, W, H, 0.055, col, MAT.TIMBER);                                      // planked leaf
  for (const sd of [-1, 1]) {
    for (const [py, ph] of [[H * 0.27, H * 0.36], [H * 0.72, H * 0.38]]) out.box(doorM, W / 2, py, sd * 0.031, W * 0.68, ph, 0.012, dark, MAT.TIMBER);   // panels
    out.box(doorM, W - 0.1, H * 0.47, sd * 0.045, 0.025, 0.025, 0.04, [0.6, 0.52, 0.3], MAT.METAL);   // knob
  }
  for (const hy of [0.25, H - 0.25]) out.box(doorM, 0.012, hy, 0, 0.03, 0.12, 0.07, [0.1, 0.1, 0.1], MAT.METAL);   // hinges
}

// flags stream downwind; taut in strong wind, lazily waving in calm air
// capture-point flags: steel pole, plinth and halyard as instances; the cloth is drawn by the renderer
const flagCloths = [], flagBeacon = [], clothPool = [];
// a cloth for the frame from a pool kept across frames (each frame had made ~10 objects and their dir and size arrays)
function pushCloth(x, y, z, dx, dz, wind, col, emblem, letter, pulse, phase, w = 2.6, h = 1.6) {
  const c = clothPool[flagCloths.length] || (clothPool[flagCloths.length] = { x: 0, y: 0, z: 0, dir: [0, 0], wind: 0, col: null, emblem: 0, letter: -1, size: [0, 0], pulse: 0, phase: 0 });
  c.x = x; c.y = y; c.z = z; c.dir[0] = dx; c.dir[1] = dz; c.wind = wind; c.col = col; c.emblem = emblem; c.letter = letter; c.pulse = pulse; c.phase = phase; c.size[0] = w; c.size[1] = h;
  flagCloths.push(c);
}
const FLAG_COL = [[0.13, 0.27, 0.56], [0.72, 0.27, 0.07], [0.74, 0.72, 0.66]];
const BEACON_COL = [[0.25, 0.55, 1.0], [1.0, 0.42, 0.12], [0.9, 0.88, 0.8]];
const HQ_POLE = [0.55, 0.55, 0.53], HQ_FINIAL = [0.62, 0.55, 0.32], HQ_FOOT = [0.5, 0.49, 0.46], MAST_BEACON = [1, 0.12, 0.08];
const flagWatch = [];   // per flag: last capture value and when it last moved (a moving value = contested)
function writeFlags() {
  const wd = G.env.windDir, ws = G.env.windSpeed;
  const wx = Math.cos(wd), wz = Math.sin(wd);
  flagCloths.length = 0;
  map.flags.forEach((f, i) => {
    const st = G.flags[i];
    const w = flagWatch[i] || (flagWatch[i] = { cap: st.cap, t: -99 });
    if (Math.abs(st.cap - w.cap) > 1e-3) { w.cap = st.cap; w.t = G.time; }
    const contested = clamp(1 - (G.time - w.t - 0.6) / 1.2, 0, 1);   // eases out ~2 s after the bar stops moving
    const pulse = contested * (0.55 + 0.45 * Math.sin(G.time * 7));
    // The flag on the pole is whoever the capture bar leans to (cap < 0 north, > 0 south), at a height that follows
    // the bar: an attacker hauls the holder's flag down to the bottom, then their own runs up from there. Untouched
    // points fly the plain flag half way down.
    const side = st.cap < -0.004 ? 0 : st.cap > 0.004 ? 1 : -1;
    const hgt = side < 0 ? 4.6 : 4 + Math.abs(st.cap) * 3.4;
    const top = f.y + hgt + 0.55;
    // plinth & pole (cached: they never change): the concrete footing runs ~3 m into the ground, so craters at the flag
    // expose it instead of leaving it floating
    cachedDraw(f._poleId ||= 'flag' + i, 'pole', dyn, f._poleDraw ||= (w) => {   // (its id and writer kept on the flag: made anew they had been a string and a closure a flag a frame)
      mat4.compose(tmpM, f.x, f.y, f.z, 0, -Math.PI / 2, 0, 1, 1, 1);
      w.box(tmpM, 0, 0, -1.35, 1.7, 1.7, 3.3, [0.42, 0.41, 0.38], MAT.CONCRETE, SHAPE.CYL);
      w.box(tmpM, 0, 0, 0.37, 0.9, 0.9, 0.25, [0.38, 0.37, 0.35], MAT.CONCRETE, SHAPE.CYL);
      w.box(tmpM, 0, 0, 4.47, 0.13, 0.13, 8.2, [0.5, 0.5, 0.5], MAT.METAL, SHAPE.CYL, 0.35, 0.35);
      w.box(tmpM, 0.09, 0, 1.42, 0.04, 0.12, 0.04, [0.2, 0.2, 0.2], MAT.METAL);                    // cleat
      w.box(tmpM, 0, 0, 8.75, 0.3, 0.3, 0.06, [0.25, 0.25, 0.24], MAT.METAL, SHAPE.CYL);           // lamp cap
      w.box(tmpM, 0, 0, 8.47, 0.28, 0.28, 0.05, [0.25, 0.25, 0.24], MAT.METAL, SHAPE.CYL);         // lamp base
      // halyard: from the cleat up the pole, past the flag to the top
      mat4.compose(tmpM, f.x + 0.07, f.y + 4.4, f.z, 0, 0, 0, 1, 1, 1);
      w.box(tmpM, 0, 0, 0, 0.012, 8.1, 0.012, [0.75, 0.72, 0.65], MAT.CLOTH);
    }, true);
    // beacon at the masthead in the holder's colour: a steady glow, flashing while the point is contested
    mat4.compose(tmpM, f.x, f.y, f.z, 0, -Math.PI / 2, 0, 1, 1, 1);
    const bc = BEACON_COL[st.owner >= 0 ? st.owner : 2], bk = (st.owner >= 0 ? 0.75 : 0.35) + pulse * 2.2, bcol = flagBeacon[i] || (flagBeacon[i] = [0, 0, 0]);
    bcol[0] = bc[0] * bk; bcol[1] = bc[1] * bk; bcol[2] = bc[2] * bk;
    // (in view, or near enough to cast into it: writerFor round the whole pole - they had been drawn for every flag in
    // both passes wherever the camera looked, seen with the level editor's player camera)
    const out = writerFor(f.x, f.y + 4.4, f.z, 4.6);
    out?.box(tmpM, 0, 0, 8.6, 0.24, 0.24, 0.22, bcol, MAT.EMISSIVE, SHAPE.CYL);
    // a coloured collar at head height marks the holder up close
    out?.box(tmpM, 0, 0, 1.9, 0.17, 0.17, 0.35, FLAG_COL[st.owner >= 0 ? st.owner : 2], MAT.METAL, SHAPE.CYL);
    pushCloth(f.x + wx * 0.07, top, f.z + wz * 0.07, wx, wz, ws, FLAG_COL[side >= 0 ? side : 2], side + 1, 'ABCDEF'.indexOf(f.name), pulse, i * 1.7);
  });
  // each side's HQ flies its nation's flag from a tall pole (FACTIONS; no collider: it stands where nothing is built)
  (map.hqs || []).forEach((h, t) => {
    const at = hqPole(h, t);
    if (!at) return;
    const out = writerFor(at[0], at[1] + 5, at[2], 6);
    if (out) {
      mat4.compose(tmpM, at[0], at[1], at[2], 0, -Math.PI / 2, 0, 1, 1, 1);   // (local z up: a cylinder's axis)
      out.box(tmpM, 0, 0, 4.75, 0.13, 0.13, 9.5, HQ_POLE, MAT.METAL, SHAPE.CYL);    // pole
      out.box(tmpM, 0, 0, 9.55, 0.2, 0.2, 0.2, HQ_FINIAL, MAT.METAL, SHAPE.SPH);    // finial
      out.box(tmpM, 0, 0, 0.12, 0.7, 0.7, 0.24, HQ_FOOT, MAT.CONCRETE);             // footing
    }
    pushCloth(at[0] + wx * 0.08, at[1] + 9.3, at[2] + wz * 0.08, wx, wz, ws, FLAG_COL[t], t + 1, -1, 0, 2.1 + t * 3.3, 3.4, 2.1);
  });
  // pennants on the aerials of the vehicles drawn up close (models.js takePennants), streaming with the wind and
  // against the way the vehicle goes
  const near = G.camEye;
  for (const pn of takePennants()) {
    if (near && Math.hypot(pn.x - near[0], pn.y - near[1], pn.z - near[2]) < PENNANT_NEAR) continue;   // (a gunner's own, his eye beside it with the gun well up: it hung over half the sky he was aiming at)
    const ax = wx * ws - pn.vx, az = wz * ws - pn.vz, l = Math.hypot(ax, az) || 1;
    pushCloth(pn.x, pn.y, pn.z, ax / l, az / l, Math.min(14, l), FLAG_COL[pn.team], pn.team + 1, -1, 0, pn.id * 1.3, 0.62, 0.38);
  }
}
// where an HQ's flagpole stands: off the HQ's middle toward the battle, on the first spot along that way that's
// clear of anything built (kept once a map)
const hqPoles = new Map();
function hqPole(h, t) {
  const key = `${map.level}:${t}`;
  if (hqPoles.has(key)) return hqPoles.get(key);
  const foe = map.hqs[1 - t] || { x: 0, z: 0 }, d = Math.hypot(foe.x - h.x, foe.z - h.z) || 1, ux = (foe.x - h.x) / d, uz = (foe.z - h.z) / d;
  let at = null;
  for (let r = 7; r <= 30 && !at; r += 1.5) for (const side of [0, 1, -1, 2, -2]) {
    const x = h.x + ux * r - uz * side * 3, z = h.z + uz * r + ux * side * 3, y = map.heightAt(x, z);
    if (map.queryBoxes(x - 1, y - 0.5, z - 1, x + 1, y + 10, z + 1, []).length || (map.roadDist && map.roadDist(x, z) < 2.5)) continue;
    if ([...(map.vehicleSpawns || [])].some((sp) => Math.hypot(sp.x - x, sp.z - z) < 6)) continue;
    at = [x, y, z]; break;
  }
  hqPoles.set(key, at);
  return at;
}

// Radio masts: the lattice is drawn every frame as thin instanced beams (it moves when it falls). Points are given in
// the mast's own frame - a toward its fall direction, p across it, y up the mast - and placed by the current pose:
// standing, rotating about its base while it falls, or lying draped over the ground profile it landed on.
const MAST_TEAM = [[0.15, 0.27, 0.52], [0.66, 0.26, 0.07]];
const MAST_RED = [0.6, 0.15, 0.1], MAST_WHITE = [0.8, 0.8, 0.76], segM = new Float32Array(16), mastA = [0, 0, 0], mastB = [0, 0, 0], mastL = [0, 0, 0, 0, 0];
function beam(p0, p1, th, col, mat = MAT.METAL) { mat4.between(segM, p0, p1, th, th); dyn.raw(segM, col, mat); }
// a round line from p0 to p1, th across (shape: SHAPE.CYL, or SHAPE.CAP with rounded ends): cords and straps seen up close
function rope(p0, p1, th, col, mat = MAT.CLOTH, shape = SHAPE.CYL) { mat4.between(segM, p0, p1, th, th); dyn.raw(segM, col, mat, shape); }
function writeTowers(eye) {
  for (const t of map.towers) {
    const mc = MAST_TEAM[t.team] || MAST_RED;   // banded in its team's colour: whose mast it is shows from across the map
    // (dx, dz: the way it falls in the world; ldx, ldz: in the mast's own frame, which turns with it, t.yaw)
    const an = t.anim, dir = an ? an.dir : 0, [dx, dz] = towerDirVec(dir, t.yaw), [ldx, ldz] = towerDirVec(dir);
    const age = an ? G.time - an.t0 : 0, lying = !!an && age >= TOWER.fall;
    let place;
    function at(k, y, o) {   // corner k of the lattice at height y
      const hw = towerHalf(y), [sx, sz] = TOWER_FEET[k % 4], wx = sx * hw, wz = sz * hw;
      return place(wx * ldx + wz * ldz, y, -wx * ldz + wz * ldx, o);
    }
    if (lying) place = (a, y, p, o) => {   // broken into sections, each draped over the ground under it
      const r = towerLay(t, dir, y, mastL);
      o[0] = r[0] - p * r[4]; o[1] = r[2] + Math.max(0.3, towerHalf(y)) - a; o[2] = r[1] + p * r[3]; return o;
    };
    else {
      let th = 0;
      const k = an ? Math.min(1, age / TOWER.fall) : 0;
      if (an) {   // a long creaking lean, then an accelerating fall until the tip meets the ground it falls onto
        const end = Math.acos(clamp((towerLay(t, dir, TOWER.mast - 1e-3, mastL)[2] + 0.3 - t.y) / TOWER.mast, -0.6, 0.2));
        th = end * (0.1 * k + 0.9 * k ** 4);
      }
      const c = Math.cos(th), sn = Math.sin(th);
      place = (a, y, p, o) => { const A = a * c + y * sn, Y = -a * sn + y * c; o[0] = t.x + A * dx - p * dz; o[1] = t.y + Y; o[2] = t.z + A * dz + p * dx; return o; };
      if (an && G.time >= (an.nextCreak ?? 0)) {   // groaning steel, bolts and bracing shaken loose on the way over
        an.nextCreak = G.time + 0.5 + Math.random() * (1.4 - k);
        audio.mastGroan(place(0, 18, 0, mastA).slice(), k);
        for (let n = 0; n < 2 + Math.round(k * 4); n++) { const y = 4 + Math.random() * (TOWER.height - 4); fx.mastShed(...at(Math.floor(Math.random() * 4), y, mastB), Math.floor(y / 5) % 2 ? MAST_WHITE : mc); }
      }
    }
    if (an?.preview && age >= TOWER.fall && !an.landed) { an.landed = true; mastLanded(t); }   // BF.previewMast: no server event to land it
    const far = Math.hypot(t.x - eye[0], t.z - eye[2]) > 150;
    // the lattice: cached standing, and lying where it fell (draped over the ground: again after a crater); live only
    // while it falls
    const latKey = !an ? (far ? 'stand|true' : 'stand|false') : lying ? `lying|${far}|${cratersNear(t.x, t.z, TOWER.mast + 4)}` : null;
    cachedDraw(t._mastId ||= `mast${t.x},${t.z},${t.yaw ?? 0}`, latKey, dyn, () => {
      const step = 2.5;
      for (let y0 = 0; y0 < TOWER.height - 0.01; y0 += step) {
        // lying: the top of a panel belongs to its own section (a break starts the next one), and legs bend half way
        const y1 = Math.min(TOWER.height, y0 + step), yb = lying ? y1 - 1e-3 : y1, ym = (y0 + yb) / 2, col = Math.floor(y0 / 5) % 2 ? MAST_WHITE : mc;
        const broken = lying && TOWER_BREAKS.includes(y1);
        for (let k = 0; k < 4; k++) {
          if (lying) { beam(at(k, y0, mastA), at(k, ym, mastB), 0.17, col); beam(at(k, ym, mastA), at(k, yb, mastB), 0.17, col); }   // leg
          else beam(at(k, y0, mastA), at(k, yb, mastB), 0.17, col);
          beam(at(k, y0, mastA), at(k + 1, y0, mastB), 0.09, col);                    // ring
          if (broken) beam(at(k, yb, mastA), at(k + 1, yb, mastB), 0.09, col);        // the torn end of a section
          if (far) continue;
          beam(at(k, y0, mastA), at(k + 1, yb, mastB), 0.06, col);                    // cross bracing
          beam(at(k + 1, y0, mastA), at(k, yb, mastB), 0.06, col);
        }
      }
      for (let k = 0; k < 4; k++) beam(at(k, TOWER.height, mastA), at(k + 1, TOWER.height, mastB), 0.12, mc);
      beam(place(0, TOWER.height, 0, mastA), place(0, 37, 0, mastB), 0.22, MAST_WHITE);   // antenna
      beam(place(0, 37, 0, mastA), place(0, TOWER.mast - 0.01, 0, mastB), 0.16, mc);
      if (lying) beam(place(0, TOWER.mast - 0.4, 0, mastA), place(0, TOWER.mast - 0.01, 0, mastB), 0.3, [0.35, 0.08, 0.06]);   // the beacon, out
    }, true);
    if (!lying) {
      // beacon in the team's colour, flashing fast once a fundament is gone (it's in danger)
      const hurt = t.feet.some((id) => !G.visAlive[id]), bc = BEACON_COL[t.team] || MAST_BEACON, bcol = t._bcol ||= [0, 0, 0];
      const k = hurt ? (Math.sin(G.time * 12) > 0 ? 2.6 : 0.4) : 1.2 + 0.4 * Math.sin(G.time * 2);
      beam(place(0, TOWER.mast, 0, mastA), place(0, TOWER.mast + 0.35, 0, mastB), 0.3, (bcol[0] = bc[0] * k, bcol[1] = bc[1] * k, bcol[2] = bc[2] * k, bcol), MAT.EMISSIVE);
      if (!an) {   // the team's flag flies from the antenna
        const wd = G.env.windDir, wx = Math.cos(wd), wz = Math.sin(wd), p = place(0, 37.5, 0, mastA);
        pushCloth(p[0] + wx * 0.12, p[1], p[2] + wz * 0.12, wx, wz, G.env.windSpeed * 1.3, FLAG_COL[t.team], t.team + 1, -1, hurt ? 0.6 + 0.4 * Math.sin(G.time * 7) : 0, 5.3 + t.x, 4.4, 2.7);
      }
    }
  }
}
// The mast hits the ground: dust all along it, a thud, and the ground shakes nearby.
// Mast alerts: our mast being hit or losing a fundament (one more and it falls), and an enemy mast that's one hit
// from going. Throttled so a barrage gives one notice.
function mastAlert(b, lost) {
  if (!b || b.tower === undefined || b.foot === undefined || !G.inGame) return;
  const t = map.towers[b.tower]; if (!t || t.dir >= 0) return;
  if (G.time < (t.alertT ?? -99) + (lost ? 2 : 12)) return;
  t.alertT = G.time;
  const where = gridRef(t.x, t.z);
  if (t.team === G.team) hud.notice(lost ? `OUR MAST IS LOSING ITS FOOTING · ${where}` : `OUR MAST IS UNDER ATTACK · ${where}`, '#ff5a4a', 3.5, 3);
  else if (lost) hud.notice(`ENEMY MAST DAMAGED · ONE MORE FUNDAMENT · ${where}`, TEAM_CSS[G.team], 3, 2);
}
function mastLanded(t) {
  note('mast landed');
  if (!t.anim) { if (t.dir < 0) return; t.anim = { dir: t.dir, t0: G.time - TOWER.fall }; }
  const dir = t.anim.dir, [dx, dz] = towerDirVec(dir, t.yaw), pts = [], heads = [];
  for (let y = 1.25; y < TOWER.mast; y += 2.5) {   // every panel of the broken, draped mast
    const r = towerLay(t, dir, y);
    pts.push([r[0], Math.max(r[2], WATER_LEVEL), r[1], Math.max(0.3, towerHalf(y))]); heads.push(Math.atan2(r[3], r[4]));
  }
  fx.mastCollapse(pts, [dx, dz], [MAST_TEAM[t.team] || MAST_RED, MAST_WHITE]);
  pts.forEach(([x, , z, hw], i) => renderer.splat(x, z, hw + 1.2, 1.8, heads[i], 0, 0.55, 0));   // a scar in the ground
  renderer.splat(t.x, t.z, 5, 5, 0, 0, 0.5, 0);
  const k = Math.floor(pts.length * 0.6), mid = [pts[k][0], pts[k][1] + 1, pts[k][2]];
  audio.mastCrash(mid, pts);
  const eye = camEye(), d = Math.hypot(mid[0] - eye[0], mid[2] - eye[2]);
  G.shake = Math.min(1.8, G.shake + Math.max(0, 1.6 - d / 50));
  scareBirds(mid[0], mid[2], 120);
}

function currentCapture(s) {
  const heli = (veh) => veh >= 0 && isHeli(G.vehicles.get(veh)?.type);
  if (!G.alive || heli(s.veh)) return null;   // flags are taken on the ground (game.js updateFlags)
  for (let i = 0; i < map.flags.length; i++) {
    const f = map.flags[i];
    if (Math.hypot(s.x - f.x, s.z - f.z) < FLAG.radius) {
      let enemies = 0;
      for (const p of G.remote.values()) if (p.alive && !heli(p.veh) && p.team !== G.team && Math.hypot(p.x - f.x, p.z - f.z) < FLAG.radius) enemies++;
      return { id: f.name, name: f.title ? f.name + ' · ' + f.title : f.name, owner: G.flags[i].owner, cap: G.flags[i].cap, contested: enemies > 0 };
    }
  }
  for (let li = 0; li < G.holds.length; li++) if (aboardTrain(s, li)) {   // aboard the armoured train: taking it (game.js aboard)
    let enemies = 0;
    for (const p of G.remote.values()) if (p.alive && p.team !== G.team && aboardTrain(p, li)) enemies++;
    return { id: 'T', name: 'Armoured train', owner: G.holds[li].owner, cap: G.holds[li].cap, contested: enemies > 0 };
  }
  return null;
}
// whether soldier s (the predicted self, or a remote: x, y, z, veh) is aboard the armoured train on railway `line`, as
// the server judges it (game.js aboard): in one of its cars, or standing on one
function aboardTrain(s, line) {
  if (s.veh >= 0) { const v = G.vehicles.get(s.veh); return !!v && !!VDEF[v.type].rail && v.line === line; }
  for (const v of G.vehicles.values()) if (VDEF[v.type].rail && v.alive && (v.line ?? 0) === line && standsOnCar(s, v)) return true;
  return false;
}

function vehicleHudInfo(rv) {
  const D = VDEF[rv.type], seat = G.pred.seat, S = D.seats[seat];
  const st = G.predVeh ? G.predVeh.w[S.w >= 0 && VW[S.w].shared ? 0 : seat] : null;   // (the bombs: one load for pilot and bomb aimer, seat 0's)
  let weapon = 'PASSENGER', ammo = '', bar = 0, barCol = '#e8eef2';
  if (S.w >= 0 && st) {
    const W = VW[S.w];
    weapon = W.name;
    if (W.heat) { bar = st.heat; ammo = st.lock > 0 ? 'OVERHEATED' : '∞'; barCol = st.lock > 0 || st.heat > 0.8 ? '#ff4a3a' : '#f2c14e'; }
    else if (W.mag) { ammo = st.reload > 0 ? `RELOAD ${st.reload.toFixed(1)}s` : `${st.mag} / ${W.mag}`; bar = st.reload > 0 ? 1 - st.reload / W.reload : st.mag / W.mag; }
    else { ammo = st.cd > 0.05 ? `LOADING ${st.cd.toFixed(1)}s` : 'READY'; bar = 1 - Math.max(0, st.cd) / W.interval; barCol = st.cd > 0.05 ? '#e8eef2' : '#7dd87d'; }
  }
  const seats = D.seats.map((_, i) => (i === seat ? 2 : (rv.occ >> i) & 1 ? 1 : 0));
  const fuel = isHeli(rv.type) && G.predVeh ? G.predVeh.fuel ?? 1 : null;
  return { name: D.name, type: rv.type, hp: rv.hp, weapon: D.cable ? ((rv.vy || 0) > 0.2 ? 'UP TO THE MAST' : (rv.vy || 0) < -0.2 ? 'DOWN TO THE VALLEY' : cableTop(rv) ? 'AT THE TOP STATION' : 'AT THE VALLEY STATION') : weapon, ammo, bar, barCol, seats, fuel, cable: !!D.cable,
    labels: seatLabels(D) };
}
// the vehicle panel's name for each seat, from what the seat does: the armoured train's by its guns (nobody drives
// it), an emplacement's one seat its gun, a cable car's seats numbered; otherwise the first seat drives (and, in a tank,
// an IFV or the AA gun, fires the main gun too), a seat with a weapon of its own is a gunner's, the rest ride
function seatLabels(D) {
  if (D.rail) return D.seats.map((q) => (q.w < 0 ? 'RIDE' : q.w === 1 ? 'MG' : '30MM'));
  if (D.cable) return D.seats.map((_, i) => 'SEAT ' + (i + 1));
  if (D.fixed) return D.seats.map(() => 'GUN');
  if (D.plane) return ['PILOT', 'BOMBS', 'TURRET', 'TAIL'];
  return D.seats.map((q, i) => (i === 0 ? (D.heli ? 'PILOT' : 'DRIVE') : q.w >= 0 ? 'GUN' : 'SEAT ' + (i + 1)));
}

function aimMarker(rv) {
  const seat = G.pred.seat;
  const src = seat === 0 && G.predVeh ? { ...G.predVeh, ...{ x: rv.x, y: rv.y, z: rv.z } } : rv;
  if (VDEF[rv.type].turret?.seat === seat) {   // a turret's gun: where it points now (it lags the view)
    const m = seatMuzzle(src, seat, 0, 0, [0, 0, 0]), d = seatAim(src, seat, 0, 0, [0, 0, 0]);
    const h = map.raycast(m[0], m[1], m[2], d[0], d[1], d[2], 300);
    return [m[0] + d[0] * h.t, m[1] + d[1] * h.t, m[2] + d[2] * h.t];
  }
  if (VDEF[rv.type].plane && seat < 2) { const f = bombFall(src, map); return [f[0], f[1], f[2]]; }   // the bombsight: where a bomb let go now lands
  if (rv.type === VT.HELI && seat === 0) {
    const m = seatMuzzle(src, 0, 0, 0, [0, 0, 0]), d = seatAim(src, 0, 0, 0, [0, 0, 0]);
    return [m[0] + d[0] * 150, m[1] + d[1] * 150, m[2] + d[2] * 150];
  }
  if (VDEF[rv.type].heli && VDEF[rv.type].seats[seat]?.door) {   // a door gun, seen from out behind it: where its rounds go (its arc stops it short of the cabin)
    const m = seatMuzzle(rv, seat, input.yaw, input.pitch, [0, 0, 0]), d = seatAim(rv, seat, input.yaw, input.pitch, [0, 0, 0]);
    const h = map.raycast(m[0], m[1], m[2], d[0], d[1], d[2], 300), t = h.kind ? h.t : 150;
    return [m[0] + d[0] * t, m[1] + d[1] * t, m[2] + d[2] * t];
  }
  return null;
}

// ---- prompts & hints ----
// A hint "retires" once the player has used it a few times: it stays as a compact key + verb, dimmed.
// (counts read from storage once each, then kept: promptText asks every frame, and a storage read is synchronous)
const hintCounts = new Map();
const hintCount = (id) => {
  let n = hintCounts.get(id);
  if (n === undefined) { try { n = Number(localStorage.getItem('gl.hint.' + id)) || 0; } catch { n = 99; } hintCounts.set(id, n); }
  return n;
};
function hintUsed(id) { const n = hintCount(id) + 1; hintCounts.set(id, n); try { localStorage.setItem('gl.hint.' + id, String(n)); } catch { /* no storage */ } }
const act = (key, text, id) => ({ key, text, known: id ? hintCount(id) >= 3 : false });

const enterP = [0, 0, 0];
function promptText(s, inVeh) {
  if (!G.alive) return [];
  if (!inVeh && s.chute && s.chute !== 2) {   // falling free: nothing opens the parachute but him (CHUTE)
    const agl = s.y - map.groundAt(s.x, s.z, s.y), now = agl < CHUTE.low + Math.max(0, -s.vy) * 0.5;
    return [{ ...act('Space', now ? 'Open the parachute now' : 'Open the parachute'), now }];
  }
  if (!inVeh && s.chute === 2) return [act('C', 'Sink faster', 'spill')];
  if (inVeh) {
    const D = VDEF[inVeh.type], out = [];
    if (inVeh.type === VT.TRANSPORT && G.pred.seat === 0) {   // the sling (slingSight): what FIRE does now
      const L = predLoadFor(G.predVeh);
      if (L) return [act('LMB', L.onGround ? `Unhook the ${VDEF[L.type].name.toLowerCase()}` : `Hold to drop the ${VDEF[L.type].name.toLowerCase()}`), act('E', 'Exit', 'exit')];
      const S = slingSight(inVeh);
      if (S?.ready) return [act('LMB', `Hook the ${S.name.toLowerCase()}`)];
    }
    if (G.predVeh?.slung >= 0) {   // in a vehicle under someone's transport
      return [{ info: G.vehicles.get(G.predVeh.slung)?.team === G.team ? 'In the sling' : 'Lifted by an enemy transport' }, act('E', 'Bail out')];
    }
    if (inVeh.type === VT.JEEP && G.pred.seat === 0) {
      if (input.keys.has('Space') && !G.brakeHeld) hintUsed('brake');
      G.brakeHeld = input.keys.has('Space');
      out.push(act('Space', 'Handbrake', 'brake'));
    }
    if (D.seats.length > 1) out.push(act('F', 'Switch seat', 'seat'));
    out.push(act('E', 'Exit', 'exit'));
    return out.every((a) => a.known) ? [] : out;   // all learned: the vehicle panel says enough
  }
  if (settings.cls === CLASS.MEDIC) for (const rp of G.remote.values()) {   // a fallen teammate within reach
    if (rp.alive || rp.team !== G.team || !rp.deadAt || G.time - rp.deadAt > ABILITY.reviveWindow - 0.5) continue;
    if (Math.hypot(rp.x - s.x, rp.z - s.z) < ABILITY.reviveRange && Math.abs(rp.y - s.y) < 1.6) return [act('E', `Revive ${(G.roster.get(rp.id) || {}).name || 'teammate'}`, 'revive')];
  }
  for (const rv of G.vehicles.values()) {
    if (!rv.alive) continue;
    const D = VDEF[rv.type];
    const en = entryOf(rv, enterP);   // (a remote gun's from its gunner's post: the hill bunker's heavy flak)
    if (Math.hypot(en[0] - s.x, en[2] - s.z) > D.enterR || Math.abs(en[1] - s.y) > (D.enterDy ?? 4)) continue;
    if (rv.occ && rv.team !== G.team && !D.cable) continue;   // (anyone may ride a cable car)
    if (G.strike && (D.bunker || rv.type === VT.AA) && (G.strike.attacker === G.team || (D.bunker && map.flags.some((f, i) => f.bunker && G.flags?.[i]?.owner === G.strike.attacker && Math.hypot(f.x - rv.x, f.z - rv.z) < 26)))) continue;   // (a strike round's flak: the defenders' alone - game.js takeable)
    // the first seat that is free or held by a bot on our side (the bot gives it up to a player)
    const botIn = (i) => [...G.remote.values()].some((q) => q.veh === rv.id && q.seat === i && q.team === G.team && G.roster.get(q.id)?.bot);
    let seat = -1;
    const held = D.rail ? G.holds[rv.line ?? 0]?.owner ?? -1 : -1, ours = !D.rail || held === G.team;   // (the train's guns, seats 0 and 1: its holders' alone - game.js takeable)
    if (D.rail && held >= 0 && !ours) continue;   // (the other side's: no seat in it - climbed aboard, it's taken as a flag is)
    for (let i = 0; i < D.seats.length; i++) if ((ours || i >= 2) && (!((rv.occ >> i) & 1) || botIn(i))) { seat = i; break; }
    if (seat >= 0) return [act('E', D.rail ? `Board the ${D.name.toLowerCase()} · ${D.seats[seat].w < 0 ? 'ride' : seat === 0 ? 'the 30 mm' : 'the machine gun'}` : D.cable ? `Ride the ${D.name.toLowerCase()} · ${cableTop(rv) ? 'down to the valley' : 'up to the mast'}` : `Enter ${D.name.toLowerCase()} · ${seat === 0 ? 'driver' : seat === 1 ? 'gunner' : 'passenger'}`, 'enter')];
  }
  const door = doorAt(map, s);
  if (door) return [act('E', door.open ? 'Close door' : 'Open door', 'door')];
  // an engineer at a cut in the railway, not at it yet: how it's mended (mendRail in game.js)
  if (settings.cls === CLASS.ENGINEER && map.railways?.length && !G.remote.get(G.myId)?.repairing && railCut(map, s.x, s.y, s.z) >= 0) return [{ info: 'Stand still here to mend the railway' }];
  // beside an ammo crate and short of reserves or grenades: reload resupplies
  const short = s.grenades < GRENADE.count || s.reserve[0] < weaponIn(s, 0).reserve || s.reserve[1] < WEAPONS[1].reserve;
  for (const a of map.ammo) if (Math.abs(a.y - s.y) < 2 && Math.hypot(a.x - s.x, a.z - s.z) < AMMO_CRATE.radius && short) return [act('R', 'Resupply from the ammo crate', 'resupply')];
  return [];
}

// our own engineer at work (the stance bit in the snapshot): the tools come up (G.toolT), the strokes run (G.toolK),
// and the HUD shows what's being mended - the nearest damaged friendly vehicle within reach
function ownRepair(s, inVeh, dt) {
  const me = G.remote.get(G.myId), working = G.alive && !inVeh && !!me?.repairing;
  G.toolT = clamp(G.toolT + (working ? dt : -dt) / 0.35, 0, 1);
  if (G.toolT >= 0.5) {
    const k0 = G.toolK; G.toolK = (k0 + dt * TOOL_RATE) % 1;
    if (k0 < 0.25 && G.toolK >= 0.25) workStroke(s.x, s.y, s.z, input.yaw, null);
  } else G.toolK = 0;
  if (!working) return null;
  if (G.mend && G.time - G.mend.t < 0.5) return { name: map.base ? 'BASE' : 'RAILWAY', hp: G.mend.k };   // (a cut in the railway: E.MEND)
  let best = null, bd = ABILITY.repairReach + 0.6;
  for (const rv of G.vehicles.values()) {
    if (!rv.alive || rv.team !== G.team || VDEF[rv.type].cargo) continue;
    const d = distToVehicle(rv, s.x, s.y + 1, s.z);
    if (d < bd) { bd = d; best = rv; }
  }
  return best ? { name: VDEF[best.type].name.toUpperCase(), hp: best.hp } : null;
}

// coach line at the first few spawns: the less obvious keys, plus what the chosen class does
function onSpawned() {
  hud.deathCard(null);
  if (G.toldTeam !== G.team) { G.toldTeam = G.team; hud.notice(`YOU FIGHT FOR THE ${FACTIONS[G.team]?.full ?? TEAM_NAMES[G.team]}`, TEAM_CSS[G.team], 3, 2); }   // first deploy, and after a team switch
  let n = 0; try { n = Number(localStorage.getItem('gl.coach')) || 0; localStorage.setItem('gl.coach', String(n + 1)); } catch { n = 99; }
  if (n >= 3) return;
  const items = input.coarse && input.device !== 'pad' ? [[['Z'], 'Prone'], [['M'], 'Map'], [['Tab'], 'Scores'], [['B'], 'Mark']]   // touch: what the buttons don't say
    : [[['Z'], 'Prone'], [['C'], 'Crouch'], [['G'], 'Grenade'], [['Q'], ['Smoke', 'First aid kit', 'AT mine'][settings.cls ?? 0] || 'Gadget'], [['P'], 'Menu & controls']];
  hud.coach(items, 7);
}

function estimateSpreadPx(s, fov) {
  const W = weaponIn(s, s.weapon);
  const hs = Math.hypot(s.vx, s.vz) / PLAYER.walk;
  let sp = (s.ads ? W.spreadAds : W.spreadHip) + Math.min(1, hs) * W.spreadMove * (s.ads ? 0.4 : 1) + s.bloom + (s.onGround ? 0 : 0.04);
  if (s.crouch) sp *= 0.75;
  return (sp / Math.tan(fov / 2)) * (cssSize(canvas).h / 2);
}

// the frame rate over the last 45 frames (the readouts)
const frameTimes = [];
function avgFrame() { return frameTimes.length ? frameTimes.reduce((a, b) => a + b) / frameTimes.length : 1 / 60; }
G.frameTimes = frameTimes;
// the frame rate the governor paces to (60 until it exists)
function fpsCap() { return gov ? gov.fps : 60; }

// ---- quality: the governor (fieldkit/quality/, docs/adaptive-plan.md) ----
// Three tracks: the frame rate (up to 60, with even divisors as fallbacks), the CPU level (cpu, detail.js) and a GPU
// step (quality-steps.js: render scale, preset and relief). It finds what limits the frame and moves only that,
// every step up a trial; holds on the title, deploy, map and menus (and while a benchmark runs); climbs into steps
// that reallocate only at safe moments; finds a browser's own frame limit (power saving) and keeps the picture; and
// keeps where it settled per device in gl.quality (the next session starts a step below). A pinned dial never moves:
// a chosen preset leaves it the resolution, a chosen resolution the effects, a chosen frame rate the rest. "Auto
// prefers" shapes the step list (gpuPolicy). ?perf shows its state and last decisions.
let gov = null, browserCapShown = false, qualityGpuName = '';
// steps this device's full benchmarks found buy nothing (uselessSteps: over the views of its last three runs, no
// cheaper than a better step), kept per device class and GPU in gl.uselessSteps with the timings they came from;
// Auto leaves them out - on an iPhone the steps below 0.85 of the pixels at relief 7 cost as much as it
const USELESS_KEY = 'gl.uselessSteps', USELESS_RUNS = 3;
const uselessId = () => `${deviceClass()}|${qualityGpuName}`;
function savedSteps() {
  try { const v = JSON.parse(localStorage.getItem(USELESS_KEY) || 'null'); return v?.id === uselessId() && Array.isArray(v.defs) && Array.isArray(v.runs) ? v : null; } catch { return null; }
}
const savedUseless = () => savedSteps()?.defs || [];
// a full run's step timings (one table per view) added to the last runs', and what they say now
function addStepRun(views) {
  const runs = [...(savedSteps()?.runs || []), views.map((v) => v.rows.map(({ def, frame }) => ({ def, frame })))].slice(-USELESS_RUNS);
  const defs = uselessSteps(runs.flat());
  try { localStorage.setItem(USELESS_KEY, JSON.stringify({ id: uselessId(), runs, defs })); } catch {}
  return defs;
}
// the GPU steps for the settings: the device class's list less the steps that buy nothing here, with what the
// player pinned taken out of it
// 60 fps on a phone, let float under it (quality-steps.js PHONE_60): asked for as such, whatever Auto prefers; by Auto preferring
// smoothness; and by Auto's own balance on an iPhone - those two only where it holds (Sixty) and the browser allows it (its power saving's 30:
// the fuller picture then). With the preset or the size picked by hand it's those that are kept, the frames drawn ahead all the same (P.ahead)
let sixty = null;
const phone60 = () => {
  if (deviceClass() !== 'phone' || settings.gfx !== 'auto' || settings.resMode !== 'auto') return false;
  if (settings.fpsCap !== 'auto') return settings.fpsCap === 60;
  if (settings.prefer !== 'smooth' && !(settings.prefer === 'balanced' && /apple/i.test(qualityGpuName))) return false;
  sixty ||= new Sixty(localStorage, `${qualityGpuName}|2`);   // (2: the rests in minutes; one of a day from before is forgotten)
  return !sixty.off && !gov?.pacer.limit;
};
// (another list from here on: 60 fps given up, the browser's limit met or lifted; at a moment that may take a while, the sizes and programs being others)
function sixtyChanged() {
  if (!gov || !renderer || gov.P.sixty === phone60() || !calmNow() || renderer.benchSync || shotTest) return;
  const P = gpuPolicy(); renderer.maxScale = targetScale(P); gov.setPolicy(P);
}
function gpuPolicy() {
  const prefer = phone60() ? 'smooth' : settings.prefer;
  const fit = (i, from, to) => Math.round(i * Math.max(0, to - 1) / Math.max(1, from - 1));
  // (keep, trial and start stay on the steps they named: a step left out moves them to the kept one before it)
  const all = phone60() ? PHONE_60 : gpuStepsFor(deviceClass(), qualityGpuName), useless = savedUseless(), kept = all.steps.map((st) => !useless.includes(st.join(' ')));
  const at = (i) => kept.slice(0, i + 1).filter(Boolean).length - 1;
  const base = { ...all, steps: all.steps.filter((_, i) => kept[i]), keep: at(all.keep), trial: at(all.trial), start: at(all.start), floor: at(all.floor ?? all.keep) };
  let steps = base.steps;
  if (settings.gfx !== 'auto') {   // effects pinned: the preset as chosen, the resolution steps only
    const seen = new Set();
    steps = base.steps.map(([sc, , , , up]) => (up ? [sc, settings.gfx, 0, false, up] : [sc, settings.gfx, 0])).filter((st) => { const key = st.join(' '); return !seen.has(key) && seen.add(key); });
  }
  if (settings.resMode !== 'auto') {   // resolution pinned: its scale, the effect steps only (each once)
    const sc = modeScale(settings.resMode), seen = new Set();
    steps = steps.map(([, ...effects]) => noUp([sc, ...effects])).filter((step) => {
      const key = step.join(' ');
      return !seen.has(key) && seen.add(key);
    });
  }
  // Sharpness, with both dials on Auto: the resolution held and the effects given up first - down the effects at the
  // top resolution, then down the resolutions at the lightest effects - so climbing back, the resolution comes first
  if (prefer === 'sharp' && settings.gfx === 'auto' && settings.resMode === 'auto') steps = sharpFirst([...(SHARP_MORE[deviceClass()] || []), ...base.steps].map(noUp));
  const n = steps.length, P = { steps, keep: fit(base.keep, base.steps.length, n), trial: fit(base.trial, base.steps.length, n), start: fit(base.start, base.steps.length, n), floor: fit(base.floor, base.steps.length, n) };
  if (settings.gfx === 'auto' && settings.resMode === 'auto' && base.cpuAtGpuFloor) P.cpuAtGpuFloor = base.cpuAtGpuFloor;
  P.sixty = phone60(); P.cpuIfLate = base.cpuIfLate; P.inTurn = base.inTurn; P.ahead = base.ahead || deviceClass() === 'phone' && settings.fpsCap === 60;
  if (settings.gfx === 'auto' && settings.resMode === 'auto' && prefer === 'balanced') P.enough = base.enough;
  if (prefer === 'smooth') P.keep = n - 1;                                  // any step before the frame rate drops
  if (prefer === 'sharp') P.keep = Math.min(P.keep, fit(Math.round(base.steps.length * 0.45), base.steps.length, n));   // a lower rate sooner
  if (prefer === 'sharp') P.rateLast = true;                               // and a faster rate tried only from the best picture
  if (prefer === 'battery') {                                               // no better than the middle of the list
    const mid = Math.floor(n / 2);
    P.steps = steps.slice(mid); P.keep = P.steps.length - 1; P.trial = 0; P.start = 0;
  }
  P.trial = Math.min(P.trial, P.keep); P.start = Math.min(P.start, P.keep);
  const look = ([, preset, relief, terrainLite]) => withRelief(QUALITY[preset], relief, terrainLite);
  // Bloom levels already have targets. Upgrades that change MSAA or shadow size still need a safe moment.
  P.alloc = P.steps.map((st, i) => {
    const a = look(st), b = P.steps[i + 1] && look(P.steps[i + 1]);
    return !!b && ((st[4] || 0) !== (P.steps[i + 1][4] || 0) || Math.min(a.msaa, renderer.maxSamples) !== Math.min(b.msaa, renderer.maxSamples) || a.shadow !== b.shadow || (fitTargets() && st[0] > P.steps[i + 1][0]));   // (a phone's targets grow with the size: targetScale)
  });
  return P;
}
// a step with TAA at the size it's shown at (a resolution pinned or asked for first isn't to be drawn smaller)
const noUp = (st) => (st[4] > 1 ? [...st.slice(0, 4), 1] : st);
// a step list resolution first: every effect level in the list's order at its top scale, then its lower scales at
// the lightest effects
function sharpFirst(steps) {
  const scales = [...new Set(steps.map((st) => st[0]))].sort((a, b) => b - a), seen = new Set(), effects = [];
  for (const [, ...e] of steps) { const key = e.join(' '); if (!seen.has(key)) { seen.add(key); effects.push(e); } }
  return [...effects.map((e) => [scales[0], ...e]), ...scales.slice(1).map((sc) => [sc, ...effects[effects.length - 1]])];
}
// The render targets' and the canvas's size. On a desktop, the top step's: a resolution step only moves the viewport
// and allocates nothing. On a phone or tablet, the step in use's: their GPUs are tiled, and loading and storing whole
// targets each pass, and Safari presenting the whole canvas each frame, cost them as much as the pixels drawn - an
// iPhone settled at 678x313 had targets and a canvas of 1624x750, and its frames took 24 ms with nothing drawn and
// 43-47 ms in play while the scene itself took 12. A step down keeps the bigger targets until a safe moment (dead,
// a menu, the map: fitTargets below), and a step up to a bigger size counts as one that allocates (gpuPolicy's
// alloc), so the governor climbs into it only at a safe moment.
const FIT_OFF = devFlag('fit') === '0';   // (read once: fitTargets is asked every frame)
const fitTargets = () => !FIT_OFF && deviceClass() !== 'desktop';
function targetScale(P) { return fitTargets() ? (renderer.absScale ?? P.steps[P.start ?? 0][0]) : Math.max(...P.steps.map((st) => st[0])); }
function startGovernor() {
  qualityGpuName = gpuName(renderer.gl);
  const policy = gpuPolicy(), device = deviceClass();
  renderer.maxScale = targetScale(policy);   // (the targets' size: the top step's, a phone's the step in use's)
  gov = new QualityGovernor({
    device, policy, cpuLevels: 5, maxFps: 60, fractionalCap: device === 'desktop',
    safe: () => !G.inGame || calmNow(),   // (not while the killcam is watched)
    gpuFrame: gpuFrameHere,
    pins: () => ({ fps: settings.fpsCap !== 'auto' ? settings.fpsCap : settings.prefer === 'battery' ? 30 : phone60() && gov?.P.sixty !== false ? 60 : null }),   // (60 taken up again: with its own list, at a calm moment, sixtyChanged)
    profile: deviceProfile({ storage: localStorage, key: 'gl.quality', id: `${device}|${qualityGpuName}|${PROTOCOL_VERSION}|${settings.prefer}|steps${{ desktop: 4, phone: 5 }[device] || 2}${phone60() ? 'ahead' : ''}` }),   // (a number for each list: the desktop's got TAA at 3 and its middle at 4, the phone's medium at 1218x563 at 4)
    // Browsers throttle pages to 30 fps in power-saving modes (Chrome's Energy Saver on battery, macOS and iOS Low
    // Power Mode): say so once, rather than leaving the player to blame the graphics settings (lowering them can't help)
    onExternal: (fps) => {
      if (!fps || browserCapShown || !G.inGame) return;
      browserCapShown = true;
      hud.notice(`FRAME RATE CAPPED AT ${fps} FPS BY THE BROWSER · POWER SAVING / BATTERY MODE`, '#f2c14e', 6, 1);
    },
    apply: ({ gpu: [scale, preset, relief, terrainLite, up], cpu: level }) => {
      if (renderer.benchSync) return;   // (a benchmark owns the renderer; its done() hands back)
      renderer.absScale = scale;
      if (fitTargets() && !(renderer.maxScale >= scale)) renderer.maxScale = scale;   // (growing: a step up, at a safe moment; shrinking waits for one)
      renderer.setStep(preset, relief, terrainLite, up);
      cpu.set(level);
    },
  });
}
// The GPU frames measured, with the step and the rate each was measured at (gpuFrame: the governor's trials ask what a step can take at the least). The
// GPU timer runs while telemetry samples (where the browser has it: not Safari): each pass's smoothed cost, summed - the
// cached shadow map's re-cast left out, as it runs now and then
const gpuSeen = new GpuSeen();
function noteGpuFrame() {
  const T = renderer?.gpu;
  if (!gov || !T?.on || !T.ext) return;
  let ms = 0, n = 0;
  for (const k in T.ms) if (k !== 'shadowStatic') { ms += T.ms[k]; n++; }
  if (n >= 4) gpuSeen.note(ms, [0, renderer.stepPreset || renderer.qualityName, renderer.relief || 0], renderer.w * renderer.h, gov.fps, performance.now());
}
// - or, without a timer (iPhones), the last frame probe (gpuProbe, on the deploy screen or in a menu), reckoned to step i's size
let probeSeen = null;
function gpuFrameHere(i) {
  const now = performance.now(), st = gov?.P.steps[i];
  if (!st) return null;
  const cs = cssSize(renderer.canvas), dpr = absDpr(), [w, h] = renderSize(Math.round(cs.w * dpr), Math.round(cs.h * dpr), st[0]), px = w * h / (st[4] || 1) ** 2;
  return gpuSeen.least(st, px, now) ?? (probeSeen && now - probeSeen.at <= 240000 ? estimateFrame(probeSeen, st, px, renderer.simpleNow) : null);
}
// a moment to remake a phone's render targets (150-400 ms): the deploy screen, a menu or the map - not the instant of a
// death, with the fight still going on round the death cam
// Off live play, for what may stop a frame (a program built or first drawn with, the picture made whole): the title, a menu, the deploy
// screen. Not from the killing shot on till that is up: dead, but the fall, the flight to the killer and the replay are being watched
// (a phone stuttered there: 2026-12-29)
const offPlay = () => !G.inGame || G.menuOpen || (!G.alive && calmNow());
const calmNow = () => !hud.el.deploy.hidden || G.mapOpen || G.menuOpen || (!G.alive && G.overhead >= 1);
// after each drawn frame, in game or on the title screen watching the battle (a live view like any other: the
// governor adapts it too, so a slow title steps down rather than sitting at its first step)
function adaptResolution(dt, workMs) {
  frameTimes.push(dt); if (frameTimes.length > 45) frameTimes.shift();
  noteGpuFrame();
  // (a phone's browser has one frame under way at a time and is judged by both together, inTurn: nothing to take out there)
  gov?.frame(dt * 1000, gov.P?.inTurn ? workMs : drawWait.take(workMs, drawMs), { hold: (G.inGame && !G.alive) || !hud.el.deploy.hidden || G.mapOpen || G.menuOpen || document.hidden || !!renderer.benchSync || !!shotTest, climb: !renderer.light || !!renderer.weak });
  if (G.wasLight && !renderer.light) gov?.setPolicy(gov.P);   // (the whole picture in: what the light one's frames took says nothing about it)
  G.wasLight = renderer.light;
  if (gov?.P.sixty && sixty && settings.fpsCap === 'auto' && G.inGame && G.alive && !G.menuOpen && !G.mapOpen && !document.hidden && !renderer.light && !renderer.benchSync && !shotTest && !gov.pacer.limit
    && sixty.frame(dt * 1000, gov.g === gov.P.steps.length - 1 && !gov.trial && !gov.probe)) note('60 fps given up');
  if (gov) sixtyChanged();
  // a phone's targets fitted to a step down, once it's safe to allocate (targetScale)
  if (gov && fitTargets() && !renderer.benchSync && !shotTest && renderer.absScale != null && renderer.maxScale > renderer.absScale * 1.001 && calmNow()) renderer.maxScale = renderer.absScale;   // (allocated as the next frame starts: here it had cleared the one just drawn)
}
// what Auto chose, for the settings panel: "60 fps · 1412×653 · limited by the GPU"
function autoSummary() {
  if (!gov || !renderer) return '';
  const w = gov.why, limit = gov.pacer.limit ? `the browser limits it to ${Math.round(1000 / gov.pacer.limit)} fps (power saving)` : /cpu/.test(w) ? 'limited by the CPU' : /gpu|floor/.test(w) ? 'limited by the GPU' : gov.g === 0 && gov.k === 0 ? 'nothing holds it back' : 'settling';
  if (sixty?.off && !gov.P.sixty && gov.fps < 59 && settings.fpsCap === 'auto' && ['balanced', 'smooth'].includes(settings.prefer) && settings.gfx === 'auto' && settings.resMode === 'auto') return `Auto: ${Math.round(gov.fps)} fps · ${renderer.w}×${renderer.h} · too slow for 60 just now (a hot phone is)${sixty.minutes ? `, tried again in ${sixty.minutes} min` : ''}`;
  return `Auto: ${Math.round(gov.fps)} fps · ${renderer.taa && renderer.ow > renderer.w ? `${renderer.ow}×${renderer.oh} from ${renderer.w}×${renderer.h}` : `${renderer.w}×${renderer.h}`} · ${limit}`;
}

// ---- dev performance overlay (F3): frame/CPU/GPU timings per pass, draw calls, triangles, instance counts ----
// F3 toggles it; on a phone (no F3) open the page with ?perf in the address
const perf = { on: false, el: null, acc: 0, frames: [], sim: 0, sub: 0, url: hasDevFlag('perf') };
function perfShadowRate() {
  const n = renderer.stats.shadowStatic || 0, t = performance.now(), p = perf.shadowAt;
  perf.shadowAt = [n, t];
  return p ? ((n - p[0]) / Math.max(0.001, (t - p[1]) / 1000)).toFixed(1) : '-';
}
function perfOverlay(dt, simMs, submitMs) {
  if (input.consume('F3') || perf.url) {
    perf.url = false;
    perf.on = !perf.on; renderer.gpu.on = perf.on;
    if (!perf.el) { perf.el = document.createElement('pre'); perf.el.id = 'perf'; document.body.appendChild(perf.el); }
    perf.el.hidden = !perf.on;
  }
  if (!perf.on) { if (perf.prof) { perf.prof = false; prof.on = false; renderer.prof = null; } return; }
  if (!perf.prof && !prof.on) { perf.prof = true; prof.on = true; prof.acc.clear(); prof.frames = 0; renderer.prof = prof.acc; }   // stage breakdown below
  perf.frames.push(dt * 1000); if (perf.frames.length > 120) perf.frames.shift();
  perf.sim = perf.sim * 0.9 + simMs * 0.1; perf.sub = perf.sub * 0.9 + submitMs * 0.1;
  if ((perf.acc += dt) < 0.25) return;
  perf.acc = 0;
  const fr = perf.frames.slice().sort((a, b) => a - b), avg = fr.reduce((a, b) => a + b, 0) / fr.length, p99 = fr[Math.floor(fr.length * 0.99)] || 0;
  const g = renderer.gpu, st = renderer.stats, gms = Object.entries(g.ms);
  const dynN = dyn.buckets.reduce((a, b) => a + b.n, 0);
  const trees = renderer.folMeshes.reduce((n, m) => n + m.count, 0);
  perf.el.textContent = [
    `${(1000 / avg).toFixed(0)} fps   avg ${avg.toFixed(1)} ms   p99 ${p99.toFixed(1)} ms   res ${Math.round(renderer.dynScale * 100)}%  ${renderer.qualityName}${renderer.relief ? ` relief ${renderer.relief}` : ''}`,
    `CPU  game+build ${perf.sim.toFixed(2)} ms   render submit ${perf.sub.toFixed(2)} ms`,
    g.ext ? `GPU  ${gms.map(([k, v]) => `${k} ${v.toFixed(2)}`).join('  ')}   = ${gms.reduce((a, [, v]) => a + v, 0).toFixed(2)} ms${gms.reduce((a, [, v]) => a + v, 0) > avg * 1.2 ? '  (unreliable here: exceeds frame time)' : ''}` : 'GPU  timer queries unavailable in this browser',
    renderer.syncProbe ? `GPU (synced) ${Object.entries(renderer.syncMs).map(([k, v]) => `${k} ${v.toFixed(2)}`).join('  ')}   = ${Object.values(renderer.syncMs).reduce((a, b) => a + b, 0).toFixed(2)} ms` : 'GPU (synced): BF.renderer.syncProbe = true',
    gov ? `governor  ${Math.round(gov.fps)} fps  step ${gov.g} [${gov.P.steps[gov.g]}]  C${gov.c}  ${gov.why}   last: ${gov.log.slice(-3).map((l) => l.what).join(', ')}` : '',
    gov ? `refresh ${(1000 / gov.pacer.vsync).toFixed(0)} Hz   tiers ${gov.pacer.tiers().map(Math.round).join('/')}${gov.pacer.limit ? `   browser caps frames at ${Math.round(1000 / gov.pacer.limit)} fps (power saving)` : ''}` : '',
    `draws ${st.draws}   tris ${(st.tris / 1e6).toFixed(2)} M   render ${renderer.w}x${renderer.h} (${Math.round(renderer.dynScale * 100)}%)   fx -${renderer.relief || 0}   shadow cache redraws/s ${perfShadowRate()}`,
    `tris/pass  ${Object.entries(renderer.passStats).filter(([, v]) => v.tris > 500).map(([k, v]) => `${k} ${(v.tris / 1e3).toFixed(0)}k`).join('  ')}   soldiers ${charFrame.rows}`,
    'startup  ' + bootLog.filter(([k]) => k !== 'main.js running').map(([k, t]) => `${k.replace(/ \(.*\)/, '')} ${(t / 1000).toFixed(1)}s`).join('  '),
    perf.prof && prof.frames ? 'CPU by stage  ' + [...prof.acc].filter(([k]) => !k.startsWith('r.')).sort((a, b) => b[1] - a[1]).slice(0, 7).map(([k, v]) => `${k} ${(v / prof.frames).toFixed(1)}`).join('  ') : '',
    `static ${renderer.staticBoxesView.count}/${renderer.staticBoxes.count}  bags ${renderer.staticBags.count}  dyn ${dynN}  foliage ${trees}  particles ${fx.count}  lights ${renderer.numLights}`,
  ].join('\n');
  if (perf.prof && prof.frames > 120) { for (const [k, v] of prof.acc) prof.acc.set(k, v / 2); prof.frames /= 2; }   // a window of the last few seconds
}

// Near top-down camera framing the whole battlefield inside the screen area the deploy panel leaves free
// (panel on the right in landscape, along the bottom in portrait). hud.drawDeploy projects its markers over it.
const OVERHEAD_FOV = 0.7, OVERHEAD_PITCH = -1.48, SPAWN_DUR = 1.4, WATCH_DUR = 2.2, TITLE_DUR = 2.4, LOBBY_DUR = 1.6;
// ---- title screen: a slow orbiting camera on whoever is in the thick of it; moves on to a new subject every ~10 s,
// gliding there (eased in and out: focus, orbit and angle blend from the old shot, rising over the land on a long move).
// With nobody in the battle (no bots, no players) it tours the towns instead: one flag after another.
const SPEC_ORBIT = { f: [58, 26, 7], v: [52, 22, 3], p: [34, 14.5, 2.5] };   // radius, height, look-at lift: pulled back, looking down at a shallow angle
function specOrbit(fx, fy, fz, ang, [rad, up, look], lift, search) {
  const tgt = [fx, fy + look, fz];
  // the first angle from this one round the orbit with the subject in plain view (walls, trees and hills in the way)
  for (let i = 0; i < (search ? 6 : 1); i++) {
    const a = ang + i * 1.05, x = fx + Math.sin(a) * rad, z = fz + Math.cos(a) * rad;
    const y = Math.max(fy + up + lift, map.heightAt(x, z) + 4.5);   // well clear of the grass on a slope
    const dx = tgt[0] - x, dy = tgt[1] - y, dz = tgt[2] - z, l = Math.hypot(dx, dy, dz);
    if (!search || map.raycast(x, y, z, dx / l, dy / l, dz / l, l - 1.5).kind == null) return { pos: [x, y, z], tgt, ang: a, clear: true };   // raycast always returns a hit record; kind null = clear
  }
  const x = fx + Math.sin(ang) * rad, z = fz + Math.cos(ang) * rad;
  return { pos: [x, Math.max(fy + up + lift, map.heightAt(x, z) + 4.5), z], tgt, ang, clear: false };
}
function spectateCam(dt, team = null) {   // (team: in game, a dead player watches their own side only)
  const S = G.spec || (G.spec = { id: null, kind: 'p', t: 99, ang: Math.random() * 6.28, fx: 0, fy: 0, fz: 0, dir: 1, from: null, b: 0, dur: 1, hi: 0, blocked: 0 });
  S.t += dt;
  // a soldier is followed in and out of vehicles: riding, the shot follows the vehicle (and pulls back to its orbit)
  const subject = () => {
    if (S.kind === 'f') return map.flags[S.id] && { ...map.flags[S.id], alive: 1, veh: -1 };
    const r = G.remote.get(S.id), v = r && r.alive && r.veh >= 0 ? G.vehicles.get(r.veh) : null;
    return v ? { x: v.x, y: v.y, z: v.z, alive: 1, veh: r.veh } : r;
  };
  let sub = S.id !== null ? subject() : null;
  const lost = !sub || !sub.alive;
  if (lost || (S.t > 11 && !S.held) || S.step) {
    // every subject on show: soldiers, on foot or riding; with nobody in the battle, the towns
    const cands = [];
    for (const r of G.remote.values()) if (r.alive && (team == null || r.team === team)) cands.push({ id: r.id, kind: 'p', w: (r.veh >= 0 ? 2.5 : 1 + (r.spotted > 0.3 ? 4 : 0)) + Math.random() });
    if (!cands.length) map.flags.forEach((f, i) => cands.push({ id: i, kind: 'f', w: Math.random() }));
    const cur = cands.findIndex((c) => c.kind === S.kind && c.id === S.id);
    if (S.step) {
      // previous / next (the spectator's A / D): a fixed order, soldiers by id, from the one on screen;
      // a subject picked by hand is held until it's lost
      cands.sort((x, y) => (x.kind > y.kind) - (x.kind < y.kind) || x.id - y.id);
      const i = cands.findIndex((c) => c.kind === S.kind && c.id === S.id), n = cands.length;
      const k = i < 0 ? (S.step > 0 ? 0 : n - 1) : (i + S.step + n) % n;
      cands.unshift(cands[k]); S.held = true;
      if (i === k) cands.length = 0;   // the only one: stay
    } else {
      // on its own: soldiers that have been shooting rank first, then those riding, then anyone alive
      if (cur >= 0) cands.splice(cur, 1);
      cands.sort((x, y) => y.w - x.w); S.held = false;
    }
    S.step = 0;
    const pick = cands[0];
    if (pick) {
      // glide from the shot on screen now (none on the first pick: start there)
      const was = S.id !== null && S.last ? { ...S.last } : null;
      S.id = pick.id; S.kind = pick.kind; S.dir = Math.random() < 0.5 ? -1 : 1;
      sub = subject(); S.fx = sub.x; S.fy = sub.y; S.fz = sub.z; S.vk = S.kind === 'p' && sub.veh >= 0 ? 1 : 0;
      // the new shot's angle: clear of walls and hills where it arrives, and not far round from the way the camera faces now
      S.ang = specOrbit(S.fx, S.fy, S.fz, was ? Math.atan2(was.fx - S.fx, was.fz - S.fz) + (Math.random() - 0.5) * 1.6 : Math.random() * 6.28, SPEC_ORBIT[S.vk ? 'v' : S.kind], 0, true).ang;
      S.from = was; S.b = 0;
      const d = was ? Math.hypot(S.fx - was.fx, S.fz - was.fz) : 0;
      S.dur = clamp(1.6 + d / 70, 2, 5.5);   // a longer move takes longer
      S.t = was ? -S.dur : 0;                // the new subject keeps its full time on screen after arriving
    }
  }
  if (!sub) { S.last = null; return overheadCam(); }
  const k = 1 - Math.exp(-dt * 3);
  S.fx += (sub.x - S.fx) * k; S.fy += (sub.y - S.fy) * k; S.fz += (sub.z - S.fz) * k;
  S.ang += dt * 0.07 * S.dir;
  S.vk = (S.vk || 0) + ((S.kind === 'p' && sub.veh >= 0 ? 1 : 0) - (S.vk || 0)) * (1 - Math.exp(-dt * 1.5));   // riding: ease out to a vehicle's orbit
  const base = S.kind === 'p' && S.vk > 0.001 ? SPEC_ORBIT.p.map((v, i) => lerp(v, SPEC_ORBIT.v[i], S.vk)) : SPEC_ORBIT[S.kind];
  let fx = S.fx, fy = S.fy, fz = S.fz, ang = S.ang, orbit = base, lift = 0, gliding = false;
  if (S.from) {
    S.b += dt / S.dur;
    if (S.b >= 1) S.from = null;
    else {
      const F = S.from, e = smoothstep(0, 1, S.b);
      // the old orbit keeps turning as it lets go. The way round is fixed when the glide starts: the shortest way,
      // asked again every frame, flips sides when the two orbits turning apart pass half a turn
      if (F.dA == null) F.dA = wrapAngle(S.ang - F.ang);
      F.ang += dt * 0.07 * F.dir; F.dA += dt * 0.07 * (S.dir - F.dir);
      fx = lerp(F.fx, S.fx, e); fy = lerp(F.fy, S.fy, e); fz = lerp(F.fz, S.fz, e);
      ang = F.ang + F.dA * e;
      orbit = orbit.map((v, i) => lerp(F.orbit[i], v, e));
      lift = lerp(F.lift || 0, 0, e) + Math.sin(Math.PI * e) * Math.min(45, Math.hypot(S.fx - F.fx, S.fz - F.fz) * 0.18);   // up and over on a long move (from wherever a glide cut short had got to)
      gliding = true;
    }
  }
  // gliding: one fixed angle (a search would flick between angles from frame to frame); the end angle was picked clear.
  // Held on a subject, the view is checked every frame, but never jumps: something in the way for a moment (a passing
  // tree) is sat out, then the orbit swings round to the clear angle as a glide of its own, and with no angle clear at
  // all the camera rises above the clutter, easing up and back down
  const o = specOrbit(fx, fy, fz, ang, orbit, lift + S.hi, !gliding);
  if (!gliding) {
    S.blocked = o.ang !== ang || !o.clear ? S.blocked + dt : 0;
    if (S.blocked > 0.35 && o.clear) {
      S.from = { fx, fy, fz, ang, orbit, dir: S.dir, lift }; S.b = 0; S.ang = o.ang; S.blocked = 0;
      S.dur = clamp(1.2 + Math.abs(wrapAngle(o.ang - ang)) * 0.9, 1.5, 4);
    }
  }
  S.hi += ((!gliding && S.blocked > 0.35 && !o.clear ? orbit[1] : 0) - S.hi) * (1 - Math.exp(-dt * 0.8));
  const shot = !gliding && o.ang !== ang ? specOrbit(fx, fy, fz, ang, orbit, lift + S.hi, false) : o;   // until it swings: the current angle
  S.last = { fx, fy, fz, ang, orbit, dir: S.dir, lift };
  const { pos, tgt } = shot, dx = tgt[0] - pos[0], dz = tgt[2] - pos[2];
  return { pos, yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(tgt[1] - pos[1], Math.hypot(dx, dz)), fov: 0.95 };
}
// the title line follows the live weather while the battle is on screen
function titleLine(dt) {
  G.titleT = (G.titleT || 0) - dt;
  if (G.titleT > 0) return;
  G.titleT = 1;
  const e = G.env, hh = `${String(Math.floor(e.time)).padStart(2, '0')}:${String(Math.floor((e.time % 1) * 60)).padStart(2, '0')}`;
  $('#mapLine').textContent = `SHEET ${levelLabel(map.level)} · ${hh} · ${skyWord(e.rain, e.cloud)} · WIND ${Math.round(e.windSpeed)} m/s`;
}
function skyWord(rain, cloud, key = map?.biome) { return biomeSkyWord(rain, cloud, key); }   // (named for the biome: snow, sand)

function overheadCam() {
  const W = Math.max(1, innerWidth), H = Math.max(1, innerHeight), land = W >= H;
  const top = 64;                                                      // keep the ticket bar clear
  // landscape: keep clear of the deploy panel (style.css: 330px / 38vw, wider and full height on a phone on its side)
  const side = H <= 500 ? Math.min(380, W * 0.46) + 22 : Math.min(360, W * 0.4);
  const aw = land ? W - side : W, ah = (land ? H : H - Math.min(300, H * 0.42)) - top;
  const k = Math.min(aw, ah) / (MAP_SIZE * 1.04);                     // pixels per metre on the ground
  const h = H / (2 * Math.tan(OVERHEAD_FOV / 2) * k);
  const dx = aw / 2 - W / 2, dy = top + ah / 2 - H / 2;
  return { pos: [-dx / k, h + 6, -dy / k + h / Math.tan(-OVERHEAD_PITCH)], yaw: 0, pitch: OVERHEAD_PITCH, fov: OVERHEAD_FOV };
}

// ---------------- UI ----------------
function canRequestRevive() {
  return !G.alive && !!G.deathPos && (net.serverTick() - G.deathTick) * DT < ABILITY.reviveWindow;
}

function requestAid() {
  if (!G.alive) { if (canRequestRevive()) net.sendCallout(CALLOUT.REVIVE); return; }
  const p = G.pred;
  let target = null, closest = ABILITY.radius;
  for (const v of G.vehicles.values()) {
    if (!v.alive || v.team !== G.team || v.hp >= 1) continue;
    const distance = v.id === p.veh ? 0 : distToVehicle(v, p.x, p.y + 1, p.z);
    if (distance <= closest) { closest = distance; target = v; }
  }
  if (target) net.sendCallout(CALLOUT.REPAIR, target.id);
  else hud.notice('MOVE CLOSER TO A DAMAGED FRIENDLY VEHICLE', '#e9ece4', 1.5, 1);
}

// an enemy soldier or vehicle near the crosshair, in sight: { id, veh } (3D spotting, SPOT: the server checks it again)
function spotTarget() {
  const eye = camEye(), point = {}, R = Math.min(innerWidth, innerHeight) * 0.06;
  let best = null, bd = R;
  const consider = (o, y, veh) => {
    const d = Math.hypot(o.x - eye[0], o.z - eye[2]);
    if (d > SPOT.range || !renderer.project(o.x, y, o.z, point)) return;
    const c = Math.hypot(point.x - innerWidth / 2, point.y - innerHeight / 2);
    if (c >= bd) return;
    const dx = o.x - eye[0], dy = y - eye[1], dz = o.z - eye[2], l = Math.hypot(dx, dy, dz);
    if (map.raycast(eye[0], eye[1], eye[2], dx / l, dy / l, dz / l, l, true).t < l - 1) return;   // (behind something)
    bd = c; best = { id: o.id, veh };
  };
  for (const p of G.remote.values()) if (p.alive && p.team !== G.team && p.veh < 0) consider(p, p.y + 1.1, false);
  for (const v of G.vehicles.values()) if (v.alive && v.team !== G.team && VDEF[v.type].hp && !VDEF[v.type].cable && !VDEF[v.type].cargo) consider(v, v.y + VDEF[v.type].cy, true);
  return best;
}
// where the crosshair meets the world (within 165 m), on the map
function aimPoint() {
  const eye = camEye(), dir = dirFromAngles(input.yaw, input.pitch), hit = map.raycast(...eye, ...dir, 165);
  return [clamp(eye[0] + dir[0] * hit.t, -PLAY_BOUND, PLAY_BOUND), clamp(eye[2] + dir[2] * hit.t, -PLAY_BOUND, PLAY_BOUND)];
}
// a strike round's base targets spotted for our bombers (E.SPOT kind 2): until[i] the time each is marked to, for this map
function baseSpots() {
  if (G.baseSpots?.hash !== map.hash) G.baseSpots = { hash: map.hash, until: [] };
  return G.baseSpots;
}
// the strike base's standing target nearest the crosshair, within STRIKE.spot.range (attackers only) -> its index or -1
function baseSpotAim() {
  const T = map.base?.targets;
  if (!T || !G.strike || G.strike.attacker !== G.team) return -1;
  const eye = camEye(), point = {}, Rp = Math.min(innerWidth, innerHeight) * 0.12;
  let best = -1, bd = Rp;
  T.forEach((t, i) => {
    const y = floorOf(t, map) + 3;
    if (Math.hypot(t.x - eye[0], y - eye[1], t.z - eye[2]) > STRIKE.spot.range || !renderer.project(t.x, y, t.z, point)) return;
    if (!t.boxes.some((id) => map.alive[id])) return;   // (flattened already)
    const c = Math.hypot(point.x - innerWidth / 2, point.y - innerHeight / 2);
    if (c < bd) { bd = c; best = i; }
  });
  return best;
}
// B tapped: an enemy under the crosshair is spotted; else a strike base's target there (marked for the bombers); else the
// flag there is the squad's objective; else danger there
function pingAtAim() {
  if (!G.alive) { requestAid(); return; }
  const spot = spotTarget();
  if (spot) { net.sendCallout(CALLOUT.SPOT, spot.id, spot.veh ? 1 : 0, 0); hud.notice('SPOTTED', '#ff6b5b', 1, 1); return; }
  const bt = baseSpotAim();
  if (bt >= 0) { net.sendCallout(CALLOUT.SPOT, bt, 2, 0); return; }
  let target = -1, closest = Math.min(innerWidth, innerHeight) * 0.055;
  const point = {};
  for (const [i, f] of map.flags.entries()) {
    if (!renderer.project(f.x, f.y + 9, f.z, point)) continue;
    const distance = Math.hypot(point.x - innerWidth / 2, point.y - innerHeight / 2);
    if (distance < closest) { closest = distance; target = i; }
  }
  if (target >= 0) { net.sendCallout(CALLOUT.OBJECTIVE, target); return; }
  const eye = camEye(), dir = dirFromAngles(input.yaw, input.pitch);
  const hit = map.raycast(...eye, ...dir, 165);
  net.sendCallout(CALLOUT.DANGER, 0, clamp(eye[0] + dir[0] * hit.t, -PLAY_BOUND, PLAY_BOUND),
    clamp(eye[2] + dir[2] * hit.t, -PLAY_BOUND, PLAY_BOUND));
}

// the ping wheel (B held): the view holds still while the mouse or stick picks a slice; let go to send it. A tap is the
// smart ping (pingAtAim). Slices: WHEEL (the beacon the squad leader's alone)
const WHEEL = [CALLOUT.GO, CALLOUT.DEFEND, CALLOUT.BEACON, CALLOUT.AMMO, CALLOUT.MEDIC, CALLOUT.DANGER];
function pingWheel() {
  const h = G.pingHold, el = $('#pingWheel');
  if (!h) { if (!el.hidden) el.hidden = true; return; }
  const held = input.keys.has('KeyB') && G.alive && !G.menuOpen;
  if (!h.open && held && G.time - h.t0 > 0.22) {
    h.open = true; h.sel = -1; h.dx = 0; h.dy = 0;
    const leader = !!G.roster.get(G.myId)?.leader;
    el.innerHTML = WHEEL.map((k, i) => `<div class="slice s${i}${k === CALLOUT.BEACON && !leader ? ' off' : ''}" data-i="${i}"><span>${CALLOUT_LABELS[k]}</span></div>`).join('') + '<div class="hub">PING</div>';
    el.hidden = false;
  }
  if (h.open) {   // the aim's movement since it opened picks the slice; the view itself stays put
    h.dx += wrapAngle(input.yaw - h.yaw); h.dy += input.pitch - h.pitch; input.yaw = h.yaw; input.pitch = h.pitch;
    const m = Math.hypot(h.dx, h.dy);
    if (m > 0.05) { const a = Math.atan2(-h.dx, h.dy); h.sel = ((Math.round(a / (Math.PI / 3)) % 6) + 6) % 6; }   // (up = 0, clockwise)
    if (m > 0.25) { h.dx *= 0.25 / m; h.dy *= 0.25 / m; }
    for (const d of el.children) d.classList?.toggle('on', Number(d.dataset.i) === h.sel);
  }
  if (held) return;
  G.pingHold = null; el.hidden = true;
  if (!h.open) { pingAtAim(); return; }
  const kind = WHEEL[h.sel];
  if (kind === undefined) return;
  if (kind === CALLOUT.BEACON) { if (G.roster.get(G.myId)?.leader) net.sendCallout(CALLOUT.BEACON); else hud.notice('ONLY THE SQUAD LEADER SETS A BEACON', '#e9ece4', 1.5, 1); return; }
  if (kind === CALLOUT.MEDIC || kind === CALLOUT.AMMO) { net.sendCallout(kind); return; }
  net.sendCallout(kind, 0, h.point[0], h.point[1]);
}

function handleUiKeys() {
  const chat = hud.el.chatInput;
  if (command.offering && document.activeElement !== chat) {   // command offered: Y takes it, N passes it on
    if (input.consume('KeyY')) command.answer(true);
    else if (input.consume('KeyN')) command.answer(false);
  }
  { // typing: the box comes forward, the view softens (style.css). Only touched when it changes: a class write on
    // <body> every frame - even a no-op one - can make Safari restyle the whole page each frame
    const typing = document.activeElement === chat && !chat.hidden;
    if (typing !== G.chatting) { G.chatting = typing; document.body.classList.toggle('chatting', typing); }
  }
  if (!G.menuOpen && !G.phase && document.activeElement !== chat) {
    if (input.consume('KeyB')) { if (input.keys.has('KeyB') && G.alive) G.pingHold = { t0: G.time, yaw: input.yaw, pitch: input.pitch, point: aimPoint() }; else pingAtAim(); }
    pingWheel();
    if (input.consume('KeyH')) requestAid();
  }
  // F on foot toggles the flashlight (in a vehicle F switches seat)
  if (input.consume('KeyF') && G.alive && G.pred.veh < 0 && document.activeElement !== chat) G.flashToggle = true;
  if (!G.alive) input.touch.score = false;   // (the touch toggle: closed when the deploy screen takes over)
  if (input.consume('Tab') || input.keys.has('Tab') || input.touch.score) { G.scoreHeld = true; hud.showScore(true, G); }
  else if (G.scoreHeld) { G.scoreHeld = false; hud.showScore(false, G); }
  if (!hud.el.deploy.hidden || G.fromTitle) input.consume('Enter');   // on the deploy screen (and on the flight to it) Enter deploys; it must not also open chat
  if (input.consume('Enter') && document.activeElement !== chat && hud.el.deploy.hidden) {   // on the deploy screen Enter deploys (keydown handler below)
    chat.hidden = false; chat.focus();   // the mouse stays captured: releasing it would bring back Safari's pointer banner on the re-lock
  }
  // M: the map sheet while alive (toggle), the deploy screen while dead
  if (input.consume('KeyM') && document.activeElement !== chat) { if (G.watching) stopWatch(); else if (!G.alive) hud.showDeploy(true); else G.mapOpen = !G.mapOpen; }
  if (G.watching && !G.menuOpen && (input.consume('PadB') || input.consume('PadA'))) stopWatch();
  if (G.watching && !G.menuOpen && document.activeElement !== chat) {   // previous / next subject
    if (input.consume('KeyA') | input.consume('ArrowLeft') | input.consume('PadLeft') | input.consume('PadLB')) stepWatch(-1);
    if (input.consume('KeyD') | input.consume('ArrowRight') | input.consume('PadRight') | input.consume('PadRB')) stepWatch(1);
  }
  if (G.mapOpen && (!G.alive || G.menuOpen || !G.inGame)) G.mapOpen = false;
  hud.showBigMap(G.mapOpen, `${kbd('M')} CLOSE`);
  // deploy screen on a pad: D-pad picks the spawn point, bumpers the class, A deploys
  if (!hud.el.deploy.hidden && !G.menuOpen) {
    const lobbyPanel = G.phase === 2;   // the match lobby's panel is worked as a menu (padMenu): D-pad and A are its
    const up = !lobbyPanel && input.consume('PadUp'), down = !lobbyPanel && input.consume('PadDown');
    if (up || down) {
      const ids = hud.spawnOptions({ ...G, map }).filter((p) => !(p.bomber && p.blocked && p.id !== hud.selectedSpawn)).map((p) => p.id), k = ids.indexOf(hud.selectedSpawn);
      if (ids.length) { hud.selectedSpawn = ids[((k < 0 ? 0 : k) + (down ? 1 : -1) + ids.length) % ids.length]; hud.cache.spawnList = ''; }
    }
    if (input.consume('PadLB')) pickClass((settings.cls + 2) % 3);
    if (input.consume('PadRB')) pickClass((settings.cls + 1) % 3);
    if (!lobbyPanel && input.consume('PadA') && !G.deployRequested) hud.el.deployBtn.click();
    if (!lobbyPanel && input.consume('PadRight')) {
      squads.next();
    }
    if (input.consume('PadY')) net.sendTeam(1 - G.team);
    if (input.consume('PadX') && canRequestRevive()) requestAid();
  }
  // Esc only frees the mouse (the browser owns that key while captured); P, or Esc again once free, opens the menu
  const escMenu = input.consume('Escape') && !input.locked && performance.now() - input.unlockedAt > 250;
  if ((input.consume('KeyP') || escMenu) && document.activeElement !== chat && G.inGame) {   // alive or dead: settings and Leave are there on the deploy screen too
    if (G.menuOpen) closeMenu();
    else openMenu();
  }
}
hud.el.chatInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    const v = e.target.value.trim(); if (v && !command.chat(v)) net.sendChat(v);   // ("/...": a match command, command.js)
    e.target.value = ''; e.target.blur(); e.target.hidden = true; if (!input.locked) input.requestLock();
  } else if (e.key === 'Escape') { e.target.value = ''; e.target.blur(); e.target.hidden = true; }
  e.stopPropagation();
});

hud.el.deployMap.addEventListener('pointerdown', (e) => {
  const f = hud.pickSpawnAt({ ...G, map }, e.clientX, e.clientY);
  if (f != null) { G.dropFrac = f; try { localStorage.setItem('gl.dropAt', f.toFixed(3)); } catch { /* private mode */ } }   // (a point along the drop zone: where we jump)
});
hud.el.deployBtn.addEventListener('click', () => {
  if (G.phase === 2) { if (command.isCommander && !(G.phaseTimer > 0)) net.sendCmd({ cmd: 'start' }); return; }   // the match lobby: START (the commander's), not a spawn
  deployNow();
});
function deployNow() {
  audio.init(); squads.fold();
  { const prim = primaryFor(settings.cls, settings.prim[settings.cls]); net.sendSpawn(hud.selectedSpawn, settings.cls, prim, attachFor(prim, settings.att[prim] || 0), G.dropFrac); }
  G.deployRequested = true; G.spawnWant = hud.selectedSpawn; G.dropSent = G.dropFrac;
  if (input.cursor && !G.menuOpen) input.stopCursor();   // still captured: straight back to the fight, no new lock request
  else if (!input.locked) input.requestLock();
}
// ---- the match lobby (server/game.js phase 2): a player-made match waits on the deploy screen until its commander
// starts it. The panel lists who is in (by team; they can still switch team, class and squad) and the match's settings
// (public/js/match-rules.js: the commander sets them here, everyone else sees them), the commander's START
// (Enter, or a pad's A) counts down 5 s for everyone, and when it ends everyone still on the screen deploys at once at
// their HQ, so the whole lobby goes in together. -> the info line under the panel, or undefined (not waiting)
function waitingPanel() {
  const on = G.phase === 2 && G.inGame, btn = hud.el.deployBtn;
  if (G.waitOn !== on) {
    G.waitOn = on; G.waitBtn = G.waitList = '';
    hud.el.deploy.classList.toggle('waiting', on); $('#waitBox').hidden = !on;
    $('#deployTitle').textContent = on ? 'MATCH LOBBY' : 'DEPLOY';
    if (!on) { btn.disabled = false; btn.innerHTML = `DEPLOY ${kbd('Enter')}`; hud.el.deployInfo.classList.remove('go'); }
  }
  matchRules.update(on, command.isCommander, G.phaseTimer > 0);
  if (!on) return undefined;
  const people = [...G.roster.values()].filter((p) => !p.bot), mine = command.isCommander;
  const list = people.map((p) => `${p.id}:${p.base}:${p.team}:${p.squad}:${p.cmd}`).join(',') + '|' + G.myId;
  if (G.waitList !== list) {
    G.waitList = list;
    $('#waitBox .count').textContent = `${people.length} IN`;
    $('#waitBox .teams').innerHTML = [0, 1].map((t) => {
      const rows = people.filter((p) => p.team === t).sort((a, b) => a.squad - b.squad || b.leader - a.leader || a.base.localeCompare(b.base));
      return `<div class="col"><h3 style="color:${TEAM_CSS[t]}">${TEAM_NAMES[t]}</h3>${rows.map((p) => `<div class="pl${p.id === G.myId ? ' me' : ''}"><span>${hudEsc(p.base)}${p.cmd ? '<small>CMD</small>' : ''}</span><i>${SQUAD_NAMES[p.squad] || ''}</i></div>`).join('') || '<div class="none">Nobody yet</div>'}</div>`;
    }).join('');
  }
  const left = G.phaseTimer > 0 ? Math.max(1, Math.ceil(G.phaseTimer)) : 0;
  const label = left ? `STARTING IN ${left}` : mine ? `START MATCH ${kbd('Enter')}` : 'WAITING FOR THE COMMANDER TO START';
  if (G.waitBtn !== label) {
    if (left && left !== G.waitLeft) audio.ui('tick');   // (a tick each second of the countdown; uisound.js's family)
    G.waitBtn = label; G.waitLeft = left; btn.innerHTML = label; btn.disabled = !!left || !mine;
    hud.el.deployInfo.classList.toggle('go', !!left);
  }
  if (G.waitLoading) return 'Loading the battlefield…';
  return left ? `BATTLE IN ${left}` : mine ? 'Start when everyone is in' : 'The match starts when its commander says';
}
// the countdown ran out: the battle is on, and whoever is still on the screen goes in now
function matchBegins() {
  hud.notice('THE BATTLE BEGINS', '#fff', 3, 3); audio.ui('go');
  if (!G.alive && !hud.el.deploy.hidden && !G.deployRequested && !G.menuOpen) deployNow();
}
$('#requestRevive').addEventListener('click', requestAid);
$('#teamSwitch').addEventListener('click', () => net.sendTeam(1 - G.team));
$('#deployMenu').addEventListener('click', () => { if (!G.menuOpen) openMenu(); });
// Spectate: leave the deploy screen to watch our side fight (the camera flies down from the overview); M, the bar's
// button or a pad's A / B flies back up to it
function startWatch() {
  if (G.alive || !G.inGame || G.deployRequested || G.watching) return;
  if (!(G.watchK > 0)) G.spec = null;   // a fresh subject (not the title's last shot); mid-flight back, keep the one on screen
  G.watching = true; hud.showDeploy(false);
}
function stopWatch() { if (G.watching) { G.watching = false; $('#watchBar').hidden = true; } }
function endWatch() { G.watching = false; G.watchK = 0; $('#watchBar').hidden = true; }   // alive again, a new round, left
$('#spectateBtn').addEventListener('click', startWatch);
$('#watchBack').addEventListener('click', stopWatch);
function stepWatch(dir) { if (G.watching && G.spec) G.spec.step = dir; }
$('#watchPrev').addEventListener('click', () => stepWatch(-1));
$('#watchNext').addEventListener('click', () => stepWatch(1));
// the bar: who we're watching, and the way back
function watchBar() {
  const el = $('#watchBar'), on = G.watching && !G.alive && G.inGame;
  if (el.hidden === on) el.hidden = !on;
  if (!on) return;
  const S = G.spec;
  const who = !S ? '' : S.kind === 'p' ? (G.roster.get(S.id)?.name || 'SOLDIER') : map.flags[S.id]?.name || '';
  if (G.watchWho !== who) { G.watchWho = who; el.querySelector('.who').textContent = who.toUpperCase(); }
  // prev / next: A and D on a keyboard, the D-pad on a controller (its own glyphs), just the arrows on a touch screen
  const pad = input.device === 'pad', touch = input.coarse && !pad;
  const back = touch ? 'DEPLOY SCREEN' : pad ? `DEPLOY SCREEN <kbd class="pad face">${input.padLabel(1)}</kbd>` : `DEPLOY SCREEN ${kbd('M')}`;   // (a touch screen's cap for M would read MAP; a pad goes back with B)
  const cap = (k, b) => touch ? '' : pad ? ` <kbd class="pad">${input.padLabel(b)}</kbd>` : ` ${kbd(k)}`;
  const steps = `◀${cap('A', 14)}|${cap('D', 15)} ▶`;
  if (G.watchBack !== back + steps) {
    G.watchBack = back + steps; $('#watchBack').innerHTML = back;
    const [l, r] = steps.split('|'); $('#watchPrev').innerHTML = l; $('#watchNext').innerHTML = r;
  }
}   // settings and Leave from the deploy screen (touch has no P)
// class picker on the deploy screen (remembered between sessions)
const CLASS_ROLE = [
  '<b>RIFLEMAN</b> · rifle, launcher, grenades. Squadmates near you are kept supplied with ammo.',
  () => `<b>MEDIC</b> · heals teammates near you; ${kbd('Q')} throws a first aid kit; ${kbd('E')} beside a fallen teammate revives them.`,
  '<b>ENGINEER</b> · stand at a damaged friendly vehicle (or a cut in the railway), not firing or aiming, and the tools come out: you repair it.',
];
// (byPlayer: the player picked it - it goes into their profile document, public/js/profile.js, and follows them)
function pickClass(c, byPlayer = false) {
  settings.cls = c; try { localStorage.setItem('bf.class', String(c)); } catch { /* no storage */ }
  if (byPlayer) playerProfile.touch('cls', c);
  for (const b of document.querySelectorAll('#classPick button')) b.classList.toggle('on', Number(b.dataset.cls) === c);
  const role = CLASS_ROLE[c]; hud.setClassRole(typeof role === 'function' ? role() : role || '');
  showWeapons();
}
// the class's primaries (LOADOUTS) under the class picker, the one picked kept per class (gl.prim.<class>)
settings.prim = [0, 1, 2].map((c) => { try { return Number(localStorage.getItem('gl.prim.' + c) ?? LOADOUTS[c][0]); } catch { return LOADOUTS[c][0]; } });
// the primary's attachments (OPTICS, GRIPS, MUZZLES), kept per primary (gl.att.<prim>): three rows of choices under it,
// or a note where the gun has its own (the DMR's scope, the carbine's and SMG's grips)
settings.att = PRIMARIES.map((_, i) => { try { return Number(localStorage.getItem('gl.att.' + i) ?? 0) || 0; } catch { return 0; } });
function showAttachments(prim) {
  const el = $('#attPick'), P = PRIMARIES[prim], [o, g, m] = attParts(attachFor(prim, settings.att[prim]));
  const row = (label, list, cur, fixed, k) => `<label>${label}</label>` + (fixed ? `<span class="fixed">${fixed}</span>` : list.map((a, i) => `<button data-k="${k}" data-i="${i}"${i === cur ? ' class="on"' : ''}>${a.name.replace(/^No .*/, 'None')}</button>`).join('') + (list.length < 3 ? '<span></span>'.repeat(3 - list.length) : ''));
  el.innerHTML = row('Optic', OPTICS, o, P.fixedOptic && 'its own scope', 0) + row('Grip', GRIPS, g, P.fixedGrip && 'its own foregrip', 1) + row('Muzzle', MUZZLES, m, null, 2);
  for (const b of el.querySelectorAll('button')) b.addEventListener('click', () => {
    const parts = attParts(attachFor(prim, settings.att[prim])); parts[Number(b.dataset.k)] = Number(b.dataset.i);
    settings.att[prim] = attachFor(prim, attByte(...parts)); try { localStorage.setItem('gl.att.' + prim, String(settings.att[prim])); } catch { /* no storage */ }
    playerProfile.touch('att', settings.att.slice());
    showWeapons();
  });
}
const statBar = (v) => '▮'.repeat(Math.max(1, Math.min(5, Math.round(v)))).padEnd(5, '▯');
function showWeapons() {
  const c = settings.cls, cur = primaryFor(c, settings.prim[c]), el = $('#weaponPick');
  el.innerHTML = LOADOUTS[c].map((i) => `<button data-prim="${i}"${i === cur ? ' class="on"' : ''}>${icon('kw', PRIMARIES[i].kw, { h: 13 })}${PRIMARIES[i].short}<small>${PRIMARIES[i].role}</small></button>`).join('');
  for (const b of el.querySelectorAll('button')) b.addEventListener('click', () => { settings.prim[c] = Number(b.dataset.prim); try { localStorage.setItem('gl.prim.' + c, b.dataset.prim); } catch { /* no storage */ } playerProfile.touch('prim', settings.prim.slice()); showWeapons(); });
  // its handling, against the AR-7: rate of fire, damage close, reach (where it falls off), control (spread and recoil)
  showAttachments(cur);
  const W = primaryWith(cur, settings.att[cur] || 0), R = PRIMARIES[0];
  const rate = 3 * R.interval / W.interval, dmg = 3 * W.dmgNear * (W.pellets || 1) / R.dmgNear, reach = 3 * W.farRange / R.farRange, ctrl = 3 * Math.sqrt((R.spreadAds * R.recoil) / (W.spreadAds * W.recoil));
  $('#weaponRole').innerHTML = `<b>${W.name}</b> · ${W.mag} ${W.pellets ? `shells of ${W.pellets} pellets` : 'rounds'}${W.auto ? '' : ', semi-automatic'} · rate ${statBar(rate)} damage ${statBar(dmg)} reach ${statBar(reach)} control ${statBar(ctrl)}`;
}
for (const b of document.querySelectorAll('#classPick button')) {
  b.innerHTML = `${icon('class', Number(b.dataset.cls), { h: 18 })}<span>${b.textContent}</span>`;   // (icons.js: the class drawn beside its name)
  b.addEventListener('click', () => pickClass(Number(b.dataset.cls), true));
}
// The profile document (public/js/profile.js): what a server has newer than this device - from another device of the
// same profile - is taken: the callsign, the class and each class's primary and attachments
playerProfile.onDoc = (f) => {
  try {
    if (typeof f.name === 'string' && f.name) { settings.name = f.name; $('#name').value = f.name; localStorage.setItem('bf.name', f.name); }
    if (Array.isArray(f.prim)) f.prim.slice(0, 3).forEach((v, c) => { if (LOADOUTS[c]?.includes(v)) { settings.prim[c] = v; localStorage.setItem('gl.prim.' + c, String(v)); } });
    if (Array.isArray(f.att)) f.att.slice(0, PRIMARIES.length).forEach((v, i) => { if (Number.isInteger(v)) { settings.att[i] = v; localStorage.setItem('gl.att.' + i, String(v)); } });
  } catch { /* no storage: this page's life only */ }
  if (Number.isInteger(f.cls) && f.cls >= 0 && f.cls <= 2) pickClass(f.cls); else showWeapons();
};
playerProfile.onTouch = () => net.sendDoc();
$('#name').addEventListener('change', () => { const v = $('#name').value.trim().slice(0, 16); if (v) playerProfile.touch('name', v); });
pickClass(Number((() => { try { return localStorage.getItem('bf.class'); } catch { return 0; } })()) || 0);
// kill confirmation: banner with multi-kill and streak, plus a rising two-note sting
const MULTI = ['', '', 'DOUBLE KILL', 'TRIPLE KILL', 'MULTI KILL'];
let bannerT = 0;
// ---------------- moves (docs/aaa-plan.md 1d) ----------------
// how long each move takes on another soldier's body (characters.js plays its clip over it from when the stance bit came
// on; a mantle's real time depends on the height, which isn't sent: its middle), and what it sounds like
const MOVE_SECS = [1, MOVE.vaultDur, (MOVE.mantleDur[0] + MOVE.mantleDur[1]) / 2, MOVE.slideDur];
function moveSound(kind, pos) {
  if (kind === MOVE.SLIDE) audio.slide(pos);
  else audio.vault(pos, kind === MOVE.MANTLE);
}

// ---------------- hit feedback (docs/aaa-plan.md 1b) ----------------
const BLAST_KW = new Set([KW.LAUNCHER, KW.GRENADE, KW.CANNON, KW.HROCKETS, KW.WRECK]);
const POOL_KW = new Set([KW.MINE, KW.RIFLE, KW.MG, KW.CARBINE, KW.LMG, KW.DMR, KW.SMG, KW.SHOTGUN, KW.PISTOL, KW.KNIFE, KW.LAUNCHER, KW.GRENADE, KW.CANNON, KW.HROCKETS]);   // (a pool under the body: not for a fall, fire, a mast, drowning...)
const recentBlasts = new Array(8).fill(null);
let blastNext = 0;
// which way a soldier falls (characters.js DEATHS), away from what killed them: shot from in front, backwards (0);
// from behind, onto the face (1); from their right, down on the left side (2); from their left, down on the right
// (3). A blast within 6 m in front throws them back (4). Crouched, they fold forward over their knees (5); lying
// down, they go limp where they lie (6) - unless a blast threw them. The source is a blast's own point if one went
// off within 12 m in the last half second, else the killer's position. null: no way to tell (the old pick by id
// stands). Visual only.
// the physical fall (ragdoll.js): handed over this long into a death, while the fall is still under way (the hit's opening is the clip's), within reach
// m of the eye, at most this many falling at once; on a desktop only (phones keep the settled clip). BF.ragdoll:
// false off, true on any device
const RAGDOLL = { after: 0.3, until: 1.2, reach: 40, most: 4 };   // (until: not taken over later - a body first seen lying keeps the clip's settled pose; nor in water too deep to stand in, where it would sink to the bottom)
const ragAwake = new Set(), ragPose = new Float32Array(54);
const ragdollOn = () => (window.BF?.ragdoll ?? deviceClass() === 'desktop') && window.BF?.ragdoll !== false;
// how many may fall physically at once, by the CPU level (detail.js): each awake one is ~6 substeps of 8 iterations over
// 21 sticks and ~200 box queries a frame - an Intel laptop at C1 had paid for four through a firefight. BF.ragdoll = true:
// RAGDOLL.most whatever the level
const RAG_MOST = [4, 2];
const ragMost = () => (window.BF?.ragdoll === true ? RAGDOLL.most : RAG_MOST[cpu.level] ?? 0);
// swimming's hands (drawSoldier, A.swim): a frame at the surface under the shoulders, turned with him (+x right, +y up,
// -z ahead), the wrists on it. Treading, they scull out and in just under the surface, palms down and tipping with
// the sweep; swimming, a breaststroke (SWIM_STROKE: reach forward together, sweep out and pull back under the chest,
// then forward again), blended in with his pace. SWIM_GRIP: the hands' frames (knuckles, palm)
const SWIM_HANDS = { surf: -0.04, rate: [0.9, 0.85], full: 1.2 };
const SWIM_STROKE = [[0, 0.08, -0.04, -0.6], [0.3, 0.36, -0.1, -0.38], [0.5, 0.16, -0.26, -0.14], [0.62, 0.07, -0.2, -0.2], [1, 0.08, -0.04, -0.6]];   // [phase, x, y, z]
const swimM = mat4.create(), swimR = [0, 0, 0], swimL = [0, 0, 0];
const SWIM_GRIP = { r: { y: [0, 0, -1], z: [0, -1, 0] }, l: { y: [0, 0, -1], z: [0, -1, 0] } };
const _sw = [0, 0, 0];
function swimHands(rig, p, st, dt) {
  const k = Math.min(1, (st.v || 0) / SWIM_HANDS.full);
  st.swimHand = ((st.swimHand ?? Math.random()) + dt * (SWIM_HANDS.rate[0] + (SWIM_HANDS.rate[1] - SWIM_HANDS.rate[0]) * k)) % 1;
  const u = st.swimHand, Lm = boneMat(rig, 'upperarm_l'), Rm = boneMat(rig, 'upperarm_r');
  mat4.compose(swimM, (Lm[12] + Rm[12]) / 2, p.y + SWIM.depth + SWIM_HANDS.surf, (Lm[14] + Rm[14]) / 2, p.yaw, 0, 0, 1, 1, 1);
  // treading: out and in (s), the palm tipped toward the way it sweeps (c)
  const s = Math.sin(u * Math.PI * 2), c = Math.cos(u * Math.PI * 2);
  // the stroke: between its keys, eased
  let i = 0; while (i < SWIM_STROKE.length - 2 && u > SWIM_STROKE[i + 1][0]) i++;
  const A = SWIM_STROKE[i], B = SWIM_STROKE[i + 1], e0 = (u - A[0]) / (B[0] - A[0]), e = e0 * e0 * (3 - 2 * e0);
  _sw[0] = A[1] + (B[1] - A[1]) * e; _sw[1] = A[2] + (B[2] - A[2]) * e; _sw[2] = A[3] + (B[3] - A[3]) * e;
  const pull = u > 0.22 && u < 0.6 ? Math.sin((u - 0.22) / 0.38 * Math.PI) : 0;   // (the palms turned back as they pull)
  for (const side of [1, -1]) {
    const tx = (0.3 + 0.13 * s) * side, ty = -0.03, tz = -0.32 + 0.04 * c;
    const x = tx + (_sw[0] * side - tx) * k, y = ty + (_sw[1] - ty) * k, z = tz + (_sw[2] - tz) * k;
    mat4.transformPoint(swimM, x, y, z, side > 0 ? swimR : swimL);
    const G = side > 0 ? SWIM_GRIP.r : SWIM_GRIP.l;
    const tip = 0.45 * c * (1 - k), px = side * tip * (1 - k) + side * 0.5 * pull * k, pz = 0.9 * pull * k;
    const zl = Math.hypot(px, 1, pz); G.z[0] = px / zl; G.z[1] = -1 / zl; G.z[2] = pz / zl;
    const yl = Math.hypot(0.35, 1); G.y[0] = side * 0.35 / yl; G.y[1] = 0; G.y[2] = -1 / yl;
  }
}
// the parachute's hands (drawSoldier): on the toggles under the risers' handles as drawCanopy has them (0.27 m out,
// 0.55 ahead, 1.72 up, turned with the canopy), pulled down by chutePull; falling free (FREEFALL: faster than vy m/s
// down, over agl m up), out to the sides at the head's height, palms down
const FREEFALL = { vy: -12, agl: 8 };
const chuteM = mat4.create(), chuteR = [0, 0, 0], chuteL = [0, 0, 0], chP = [0, 0];
const FALL_GRIP = { r: { y: [0.5, 0, -0.85], z: [0, -1, 0] }, l: { y: [-0.5, 0, -0.85], z: [0, -1, 0] } };
function chuteHands(p, agl) {
  const cyw = p.chuteYaw ?? p.yaw, pull = chutePull(p.yawDraw ?? p.yaw, cyw, agl, chP);
  mat4.compose(chuteM, p.x, p.y, p.z, cyw, 0, 0, 1, 1, 1);
  mat4.transformPoint(chuteM, 0.27, 1.72 - 0.11 - pull[1], -0.55, chuteR);
  mat4.transformPoint(chuteM, -0.27, 1.72 - 0.11 - pull[0], -0.55, chuteL);
}
function fallHands(rig, p) {
  const Lm = boneMat(rig, 'upperarm_l'), Rm = boneMat(rig, 'upperarm_r');
  mat4.compose(chuteM, (Lm[12] + Rm[12]) / 2, (Lm[13] + Rm[13]) / 2, (Lm[14] + Rm[14]) / 2, p.yaw, 0, 0, 1, 1, 1);
  mat4.transformPoint(chuteM, 0.62, 0.12, -0.12, chuteR);
  mat4.transformPoint(chuteM, -0.62, 0.12, -0.12, chuteL);
}
const WOUND_REACH = 45, REVIVE_BLEND = 0.5;   // (m: the wounded's movements drawn within it)
// the first draw (s): the gun coming up, then the rack (the reload's keys from `from` on, the bolt's sound at `sound`)
const FIRST_DRAW = { up: 0.35, rack: 0.75, from: 0.745, sound: 0.86 };
// over a wall (vault, mantle) the left hand leaves the handguard and is planted on the top (G.plant: found once as the
// move starts - the wall's face by a ray ahead at the top's height, or a fence's rail (which no ray meets: fenceAhead),
// the hand a little past its edge, left of the middle),
// held there while the body goes over, then back to the gun (VAULT_HAND: over the move's share, `on` reaching it, `off`
// letting go); its turn eased from the grip's to palm down, fingers ahead
const VAULT_HAND = { on: [0.04, 0.2], off: [0.62, 0.82], past: 0.1, left: 0.17 }, vaultFr = { r: null, l: { y: [0, 0, -1], z: [0, -1, 0] } }, plantW = [0, 0, 0];
function vaultHand(h, s) {
  if (!h.wristL || !h.fore) return;
  if (!G.plant) {
    const dx = s.mvX1 - s.mvX0, dz = s.mvZ1 - s.mvZ0, l = Math.hypot(dx, dz) || 1, fx = dx / l, fz = dz / l, top = s.mvTop - MOVE.clear;
    const hit = map.raycast(s.mvX0, top - 0.12, s.mvZ0, fx, 0, fz, MOVE.depth + 0.6, true);
    const fe = hit && hit.kind ? null : fenceAhead(map, s.mvX0, s.mvZ0, fx, fz, 1.6);
    const d = (hit && hit.kind ? hit.t + VAULT_HAND.past : fe ? fe.t + 0.02 : 0.55 + VAULT_HAND.past), rx = -fz, rz = fx;   // (right: forward turned a quarter clockwise, seen from above; on a fence's rail, not past it)
    G.plant = { x: s.mvX0 + fx * d - rx * VAULT_HAND.left, y: top, z: s.mvZ0 + fz * d - rz * VAULT_HAND.left, fx, fz, rx, rz };
  }
  const P = G.plant, u = s.mvDur ? s.mvT / s.mvDur : 1, A = VAULT_HAND;
  const e = (a, b) => { const t = clamp((u - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const w = e(A.on[0], A.on[1]) * (1 - e(A.off[0], A.off[1]));
  if (w < 0.002) return;
  plantW[0] = P.x - P.fx * 0.07; plantW[1] = P.y + 0.04; plantW[2] = P.z - P.fz * 0.07;   // (the wrist: behind the fingers, just over the top)
  const W = h.wristL; W[0] += (plantW[0] - W[0]) * w; W[1] += (plantW[1] - W[1]) * w; W[2] += (plantW[2] - W[2]) * w;
  // the planted hand's turn in the fore matrix's frame (its rotation's transpose), blended from the grip's
  const F = h.fore, G0 = (h.frames?.l) || (h.long ? FP_GRIP_LONG : FP_GRIP).l, L = vaultFr.l;
  const toLocal = (vx, vy, vz, out) => {
    const a = F[0] * vx + F[1] * vy + F[2] * vz, b = F[4] * vx + F[5] * vy + F[6] * vz, c = F[8] * vx + F[9] * vy + F[10] * vz;
    out[0] = a; out[1] = b; out[2] = c; return out;
  };
  toLocal(P.fx + P.rx * 0.25, 0, P.fz + P.rz * 0.25, L.y); toLocal(0, -1, 0, L.z);
  for (const k of ['y', 'z']) { const o = L[k], g = G0[k]; for (let j = 0; j < 3; j++) o[j] = g[j] + (o[j] - g[j]) * w; const n = Math.hypot(o[0], o[1], o[2]) || 1; o[0] /= n; o[1] /= n; o[2] /= n; }
  vaultFr.r = (h.frames?.r) || (h.long ? FP_GRIP_LONG : FP_GRIP).r; h.frames = vaultFr;
}
const VM_WALL = 0.85, LAND_KICK = 1.4, vmDir = [0, 0, 0];   // (m: a wall nearer draws the first-person gun back; the landing spring's kick, m/s at a 10 m/s fall)
// the long gun's sling (1h, drawn within SLING.reach m): two lengths of webbing hanging in loops - from the front swivel
// (under the handguard, `front` in the gun's frame, along from the primary's fore) up to the top of the left shoulder,
// and from the stock's swivel (`rear`) to behind the right armpit - each a curve sagging `sag` of its span, its slack
// a damped pendulum driven by how the gun moves (st.sling: `k`, `c`, `gain`, at most `most` m), so it swings and
// settles after a turn, a stop or a shot
const SLING = { reach: 25, w: 0.03, th: 0.005, n: 6, front: [-0.026, -0.02, -0.07], rear: [-0.024, -0.03, 0.24], sag: [0.22, 0.12], k: 55, c: 5, gain: 0.012, most: 0.14, col: [0.17, 0.17, 0.13] };
const slA = [0, 0, 0], slB = [0, 0, 0], slC = [0, 0, 0], slP = [0, 0, 0], slQ = [0, 0, 0], slF = [0, 0, 0];
function writeSling(rig, gun, p, st, dt) {
  const S = SLING, I = rig.index, prim = PRIMARIES[p.prim || 0] || PRIMARIES[0];
  const W = (i) => rig.world[i], cl = W(I.clavicle_l), ul = W(I.upperarm_l), ur = W(I.upperarm_r), ch = W(I.spine_03);
  const fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw);
  // the swing: the front swivel's acceleration (from its last two places) pushes the slack the other way
  mat4.transformPoint(gun, S.front[0], S.front[1], prim.fore + S.front[2], slA);
  const sw = st.sling || (st.sling = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, p: null, v: [0, 0, 0] });
  const h = Math.max(1e-3, Math.min(0.05, dt));
  if (sw.p) {
    for (const [k, j] of [['x', 0], ['y', 1], ['z', 2]]) {
      const v = (slA[j] - sw.p[j]) / h, acc = (v - sw.v[j]) / h; sw.v[j] = v;
      sw['v' + k] += (-S.k * sw[k] - S.c * sw['v' + k] - Math.max(-60, Math.min(60, acc)) * S.gain * S.k) * h;
      sw[k] = Math.max(-S.most, Math.min(S.most, sw[k] + sw['v' + k] * h));
    }
  } else sw.p = [0, 0, 0];
  sw.p[0] = slA[0]; sw.p[1] = slA[1]; sw.p[2] = slA[2];
  // 1: the front swivel to the top of the left shoulder (most of the way out along the clavicle, over it, a little back)
  slB[0] = cl[12] + (ul[12] - cl[12]) * 0.55 - fx * 0.03; slB[1] = cl[13] + (ul[13] - cl[13]) * 0.55 + 0.07; slB[2] = cl[14] + (ul[14] - cl[14]) * 0.55 - fz * 0.03;
  strap(slA, slB, S.sag[0], sw, 1, ch);
  // 2: the stock's swivel to behind the right armpit
  mat4.transformPoint(gun, S.rear[0], S.rear[1], S.rear[2], slA);
  slB[0] = ur[12] - fx * 0.1; slB[1] = ur[13] - 0.14; slB[2] = ur[14] - fz * 0.1;
  strap(slA, slB, S.sag[1], sw, 0.5, ch);
}
function strap(a, b, sag, sw, swing, ch) {
  const S = SLING, span = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  // the middle hangs sag x span below the line between its ends, pushed by the swing; a quadratic through it
  slC[0] = (a[0] + b[0]) / 2 + sw.x * swing * 2; slC[1] = (a[1] + b[1]) / 2 - sag * span * 2 + sw.y * swing * 2; slC[2] = (a[2] + b[2]) / 2 + sw.z * swing * 2;
  slP[0] = a[0]; slP[1] = a[1]; slP[2] = a[2];
  for (let i = 1; i <= S.n; i++) {
    const t = i / S.n, u = 1 - t;
    slQ[0] = u * u * a[0] + 2 * u * t * slC[0] + t * t * b[0]; slQ[1] = u * u * a[1] + 2 * u * t * slC[1] + t * t * b[1]; slQ[2] = u * u * a[2] + 2 * u * t * slC[2] + t * t * b[2];
    // (the webbing's broad side away from the chest)
    slF[0] = (slP[0] + slQ[0]) / 2 - ch[12]; slF[1] = 0; slF[2] = (slP[2] + slQ[2]) / 2 - ch[14];
    mat4.between(segM, slP, slQ, S.th, S.w, slF); dyn.raw(segM, S.col, MAT.CLOTH, SHAPE.BOX);   // (its thin side along slF)
    slP[0] = slQ[0]; slP[1] = slQ[1]; slP[2] = slQ[2];
  }
}
// the push a kill gives the physical fall (m/s along the shot, a little up: Ragdoll.push), by what killed him (KW):
// a pistol barely, a rifle a little, the marksman rifle and machine guns more, a shotgun up close most of the guns';
// cannon and blasts the most, a blast's by how near (reach m)
const KILL_PUSH = { reach: 9, 18: 0.4, 0: 1.0, 13: 0.95, 16: 0.8, 14: 1.5, 6: 1.6, 23: 1.8, 15: 2.2, 17: 2.6, 4: 4.2, 20: 3.2, 21: 3.4, 1: 4.5, 2: 4.0, 7: 4.2, 19: 4.8, 22: 4.5 };
const DEATH_RUN = 4.2;   // (m/s: past this a death falls the way he ran)
function deathFall(rp, k, v, w, head = 0) {
  let sx, sz, blastD = Infinity;
  if (BLAST_KW.has(w)) {
    let best = 144;
    for (const b of recentBlasts) {
      if (!b || G.time - b.at > 0.5) continue;
      const d = (b.x - rp.x) ** 2 + (b.z - rp.z) ** 2;
      if (d < best) { best = d; sx = b.x; sz = b.z; }
    }
    if (sx !== undefined) blastD = Math.sqrt(best);
  }
  if (sx === undefined) {
    const kp = k === v || k === 255 ? null : k === G.myId ? G.pred : G.remote.get(k);
    if (kp) { sx = kp.x; sz = kp.z; }
  }
  const dx = sx === undefined ? 0 : rp.x - sx, dz = sx === undefined ? 0 : rp.z - sz, l = Math.hypot(dx, dz);
  // what the round or the blast gives the physical fall (ragdoll.js, KILL_PUSH): a heavier round throws further, a
  // blast by how near; running, his own pace does most of it; a head shot standing drops him where he is
  const kp0 = KILL_PUSH[w] ?? 0, near = blastD < Infinity ? Math.max(0, 1 - blastD / KILL_PUSH.reach) : w === KW.SHOTGUN ? Math.max(0.25, 1 - l / 25) : 1;
  const run = Math.hypot(rp.vx || 0, rp.vz || 0) > DEATH_RUN ? 0.5 : 1, dropped = head && Math.hypot(rp.vx || 0, rp.vz || 0) < 2.5 && !(blastD < 6);
  rp.killPush = l < 0.3 || dropped ? null : { x: dx / l, z: dz / l, v: kp0 * near * run };
  const sy = Math.sin(rp.yaw || 0), cy = Math.cos(rp.yaw || 0);
  const f = l < 0.3 ? 0 : (-sy * dx - cy * dz) / l, rt = l < 0.3 ? 0 : (cy * dx - sy * dz) / l;   // along the victim's forward and right (shared/sim.js)
  if (blastD < 6 && f < -0.5) return 4;
  if (rp.prone && blastD >= 6) return 6;
  if (rp.crouch && blastD >= 6) return 5;
  // (docs/polish-plan.md 1d.3) running, he falls the way he was going - a round's push is nothing against his own
  // pace - and shot in the head standing or walking, he drops where he stands (death_drop: the legs go at once)
  const sp = Math.hypot(rp.vx || 0, rp.vz || 0);
  if (sp > DEATH_RUN && blastD >= 6) {
    const mf = (-sy * rp.vx - cy * rp.vz) / sp, mr = (cy * rp.vx - sy * rp.vz) / sp;
    return mf > 0.5 ? 1 : mf < -0.5 ? 0 : mr > 0 ? 3 : 2;   // (2: the fall to his left, as shot from his right; 3: to his right)
  }
  if (head && blastD >= 6 && sp < 2.5) return 7;
  if (l < 0.3) return null;
  if (rt < -0.55) return 2;
  if (rt > 0.55) return 3;
  return f > 0 ? 1 : 0;
}
// a hit knocks the view: away from where it came from (from in front the head goes back, from the side it turns
// away), harder the more it took, a blast most; a damped spring, so it snaps and settles in a few tenths of a second.
// The camera only: aim and prediction never see it. (tx, tz): the hit's travel, source to us.
const kick = { yaw: 0, pitch: 0, vy: 0, vp: 0 };
function viewKick(tx, tz, dmg, blast, inVeh) {
  const l = Math.hypot(tx, tz) || 1, vy = G.camYawPrev ?? input.yaw, sy = Math.sin(vy), cy = Math.cos(vy);
  const f = (-sy * tx - cy * tz) / l, rt = (cy * tx - sy * tz) / l;
  const k = Math.min(1, dmg / 40) * (blast ? 1.7 : 1) * (inVeh ? 0.4 : 1);
  kick.vp += (0.25 - f) * 0.9 * k;   // a little upward always, more from in front
  kick.vy -= rt * 0.75 * k;          // pushed right: the view turns right
}
function stepKick(dt) {
  if (!kick.vp && !kick.vy && !kick.pitch && !kick.yaw) return;
  for (let n = Math.min(12, Math.ceil(dt * 240)), h = dt / n; n > 0; n--) {   // (small steps: the same settle at any frame rate)
    kick.vp += (-150 * kick.pitch - 19 * kick.vp) * h; kick.pitch += kick.vp * h;
    kick.vy += (-150 * kick.yaw - 19 * kick.vy) * h; kick.yaw += kick.vy * h;
  }
  if (Math.abs(kick.pitch) + Math.abs(kick.yaw) + Math.abs(kick.vp) * 0.05 + Math.abs(kick.vy) * 0.05 < 1e-5) kick.pitch = kick.yaw = kick.vp = kick.vy = 0;
}
function killConfirmed(victim, head) {
  G.multi = G.time - G.lastKillT < 4 ? G.multi + 1 : 1;
  G.lastKillT = G.time; G.streak++;
  const el = $('#killBanner');
  el.querySelector('.main').textContent = `${head ? 'HEADSHOT · ' : ''}${victim ? victim.name : 'ENEMY'} KILLED  +${head ? 150 : 100}`;
  const sub = [G.multi >= 2 ? MULTI[Math.min(4, G.multi)] : '', G.streak >= 3 ? `${G.streak} KILL STREAK` : ''].filter(Boolean).join(' · ');
  el.querySelector('.sub').textContent = sub;
  el.style.opacity = 1; bannerT = 2.2;
  audio.killSting(G.multi, head);
}
function updateBanner(dt) { if (bannerT > 0 && (bannerT -= dt) <= 0) $('#killBanner').style.opacity = 0; }
// Enter on the deploy screen = Deploy (handled in the key event itself, so it still counts as a gesture for pointer lock)
addEventListener('keydown', (e) => {
  if (e.code !== 'Enter' && e.code !== 'NumpadEnter') return;
  if (!G.inGame || G.menuOpen || hud.el.deploy.hidden || G.deployRequested || e.target instanceof HTMLInputElement) return;
  e.preventDefault();
  hud.el.deployBtn.click();
  // swallow the press here: on a fast connection the spawn (which hides this screen) can land before the next frame,
  // and the frame would then read this Enter as "open chat"
  input.pressed.delete(e.code);
});

input.onLockChange = (locked) => {
  input.enabled = locked || input.isTouch;
  // Esc while typing: the browser eats the key to free the mouse, so close an empty chat line here instead
  const chat = hud.el.chatInput;
  if (!locked && document.activeElement === chat && !chat.value.trim()) { chat.value = ''; chat.blur(); chat.hidden = true; }
};
const pauseEl = $('#pause'), unlockHint = $('#unlockHint');
// controls sheet: generated from the bindings table next to the input code, so it never goes stale
// controls sheet and key caps follow the device in use: keyboard keys, or the pad's buttons (Xbox or PlayStation names)
setKeyLabel((k) => input.label(k));
function controlsSheet() {
  const pad = input.device === 'pad', cap = (t, p, face) => `<kbd${p ? ` class="pad${face ? ' face' : ''}"` : ''}>${t}</kbd>`;
  $('#controlsSheet').innerHTML = CONTROLS.map(([grp, rows]) => `<div class="sect">${grp}</div>` + rows
    .filter((r) => !pad || (r[2] && r[2].length))
    .map(([what, keys, padb]) => `<div class="row"><span>${what}</span><span class="keys">${pad ? padb.map((b) => cap(input.padLabel(b), true, typeof b === 'number' && b < 4)).join('') : keys.map((k) => cap(k)).join('')}</span></div>`).join('')).join('');
}
// a controller in use: the menu controls carry the pad button that works them (data-pad: button indices)
const padCap = (i) => `<kbd class="pad${i < 4 ? ' face' : ''}">${input.padLabel(i)}</kbd>`;
function padCaps() {
  const pad = input.device === 'pad';
  document.body.classList.toggle('pad', pad);
  for (const el of document.querySelectorAll('[data-pad]')) {
    el.dataset.text ??= el.textContent;
    if (!pad) { el.textContent = el.dataset.text; continue; }
    el.innerHTML = el.dataset.pad.split(',').map((i) => padCap(Number(i))).join('') + ' ';
    el.append(el.dataset.text);
  }
  // the title's legend: how the pad works the menu
  if (pad) $('#padLegend').innerHTML = `<span>${padCap(12)}${padCap(13)} move</span><span>${padCap(0)} select</span><span>${padCap(1)} back</span>`;
}
function refreshKeyHints() {
  padCaps();
  controlsSheet();
  hud.el.deployBtn.innerHTML = `DEPLOY ${kbd('Enter')}`; G.waitBtn = '';   // (the match lobby's label: written again next frame)
  pickClass(settings.cls);
  hud.recoach?.();
  $('#unlockHint').innerHTML = input.device === 'pad' ? '' : `Click to resume · ${kbd('P')} menu`;
}
input.onDevice = () => refreshKeyHints();
refreshKeyHints();
// The pause menu opens where it was left: each tab's scroll position is kept as the menu closes or the tab is left,
// and put back when it shows again (the settings move back to the title while the menu is shut, which empties their
// tab and would scroll it to the top)
const pauseScroll = {};
const keepScroll = () => { for (const t of pauseEl.querySelectorAll('.tab')) if (!t.hidden) pauseScroll[t.dataset.tab] = t.scrollTop; };
const putScroll = () => { for (const t of pauseEl.querySelectorAll('.tab')) if (!t.hidden && pauseScroll[t.dataset.tab]) t.scrollTop = pauseScroll[t.dataset.tab]; };
function showPause(show) {
  if (!show) keepScroll();
  pauseEl.hidden = !show; placeSettings(show);
  if (show) putScroll();
}
for (const b of document.querySelectorAll('#pause .tabs button')) b.addEventListener('click', () => {
  keepScroll();
  for (const x of document.querySelectorAll('#pause .tabs button')) x.classList.toggle('on', x === b);
  for (const t of document.querySelectorAll('#pause .tab')) t.hidden = t.dataset.tab !== b.dataset.tab;
  if (b.dataset.tab === 'profile') showProfile();
  if (b.dataset.tab === 'friends') friendsUI.render();
  if (b.dataset.tab === 'ranks') leadersUI.load();
  putScroll();
});
// the callsign a title screen's connection carries (friends see who's on the title: server/friends.js)
function titleName() { try { return ($('#name').value.trim() || settings.name || '').slice(0, 16); } catch { return ''; } }
// Friends (public/js/friends.js, server/friends.js): the title's Friends box and the pause menu's Friends tab; Join goes
// into a friend's match, on their side and in their squad (C.HELLO's friend)
const friendsUI = new FriendsUI({
  send: (op) => net.sendFriend(op),
  join: (f) => { net.withPid = f.pid; lobby.h.deploy(f.code ? { kind: JOIN.CODE, code: f.code } : { kind: JOIN.ID, id: f.match }); },
  inGame: () => G.inGame,
  notify: (text) => hud.notice(text.toUpperCase(), '#f2c14e', 3.5, 2),
  home: !!self.gridlineApp?.home, goTo: self.gridlineApp?.goTo ? (url) => self.gridlineApp.goTo(url) : null,   // (APP is declared further down)
});
// the desktop app: friends on other servers on the network (main.cjs lanFriends; its own pages only)
if (self.gridlineApp?.lanFriends) { const ask = () => self.gridlineApp.lanFriends().then((l) => friendsUI.setLan(l)).catch(() => {}); ask(); setInterval(ask, 15000); }
$('#friendsBox').addEventListener('toggle', () => { if ($('#friendsBox').open) friendsUI.render(); });
// the leaderboards (public/js/leaders.js, server/leaders.js): the title's Leaderboards box and the pause menu's Ranks tab
const leadersUI = new LeadersUI({ pid: () => playerProfile.ensure(), friends: () => (friendsUI.data?.friends || []).map((f) => f.pid) });
$('#boardBox').addEventListener('toggle', () => { if ($('#boardBox').open) leadersUI.load(); });
{ const inv = takeInviteFromAddress(); if (inv) { friendsUI.act({ op: 'redeem', token: inv }); $('#friendsBox').open = true; } }
// the Profile card (public/js/profile-card.js): on the title's Profile box opening and the pause menu's tab
function showProfile() { renderProfileCards($('#name').value.trim().slice(0, 16) || settings.name, { home: APP_HOME }); }
$('#profileBox').addEventListener('toggle', () => { if ($('#profileBox').open) showProfile(); });
$('#resume').addEventListener('click', () => closeMenu());
// The pause menu keeps the mouse captured when it can: P opens it with the game's own pointer, so going back to the
// fight needs no new pointer-lock request (Safari shows a "pointer is hidden" banner on every request). Only Esc,
// which the browser owns, hands the real pointer back.
// ---- gamepad menu navigation: a highlight moves through the menu's controls ----
// up/down: next/previous control (in page order, scrolled into view) · left/right: nudge a slider, cycle a list, or
// move along the tab bar · A: press / toggle / open · B: back (close the pause menu, fold the settings) · LB/RB: tabs
const selPicker = new SelectPicker({ onMove: (row) => uiSound.hover(row) });   // a select's list for the pad and the game's pointer (the browser's can't be opened by a script)
const padMenu = new PadMenu(input, { picker: selPicker, onFocus: (el) => uiSound.hover(el), onBack: () => {   // B: out of the pause menu, or back from the title's match list (its Back button)
  if (G.menuOpen) { closeMenu(); return true; }
  if (!G.inGame && lobby.isOpen) { $('#lobbyBack')?.click(); return true; }
  return false;
} });
function openMenu() {
  G.menuOpen = true; G.menuAt = performance.now();
  if (input.locked) input.startCursor(innerWidth / 2, innerHeight * 0.42);
  else document.exitPointerLock?.();
}
function closeMenu(silent = false) {
  G.menuOpen = false; squads.fold(); selPicker.close();
  if (input.cursor) input.stopCursor();
  else if (!silent && !input.locked) input.requestLock();
}
// ---- the game's pointer: moves with the captured mouse, clicks / drags / scrolls whatever is under it ----
input.onCursor = new VirtualCursor({ picker: selPicker, onHover: (el) => { if (el.matches('button, summary, select, input, [role="option"]')) uiSound.hover(el); } }).handle;
input.lockBlocked = () => G.inGame && !G.deployRequested && (!G.alive || !hud.el.deploy.hidden);
// everything the game puts on screen taken down: Leave match, and a match over (or a kick) that sends us to the title
function clearGameScreen() {
  command.offer(0);
  G.menuOpen = false; if (!pauseEl.hidden) keepScroll(); pauseEl.hidden = true; placeSettings(false); unlockHint.hidden = true;
  if (input.cursor) input.stopCursor();
  document.exitPointerLock?.();
  hud.show(false); hud.showDeploy(false); endWatch();
  { const o = hud.el.overlay, c = hud.overlayCtx; c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, o.width, o.height); c.restore(); }   // the markers over the world (flags, squad, pings): drawn by the game's HUD, which stops here
  hud.deathCard(null); $('#deathCard').hidden = true;
  G.mapOpen = false; hud.showBigMap(false, ''); G.scoreHeld = false; hud.showScore(false, G); hud.roundEnd(-1);
  hud.el.chatInput.hidden = true; hud.el.chatInput.blur();
  G.deadCls = false; document.body.classList.remove('dead', 'chatting', 'camAway'); G.awayCls = false; G.chatting = false;
}
// Leave match: back to the title without a reload. The soldier stands still (no more inputs) while the camera flies
// from the game's view to the title's view of the battle, then the title menu comes up and the connection becomes a
// viewer's (the server keeps the soldier for its grace period, as a reload did)
function leaveBattle() {
  if (!G.inGame) return;
  clearGameScreen();
  G.fromTitle = null; G.alive = false; G.deathCam = 0; G.deployRequested = false;
  G.inGame = false; G.spectating = true; G.spec = null;
  G.toTitle = G.gameCam ? { cam: G.gameCam, k: 0 } : null;
  if (!G.toTitle) finishLeave();
}
function finishLeave() {
  G.toTitle = null;
  $('#menu').hidden = false; $('#menuMsg').textContent = '';
  if (loadNewBuild(true)) return;
  updates.check();
  G.holdView = performance.now();
  net.connect(titleName(), true);
}
// the flight: a high view (the deploy overview) comes down on the deploy dive's log curve, a low one (the soldier's
// eyes) rises in an arc; eased in and out either way
function leaveFlight(c, dt) {
  const T = G.toTitle, a = T.cam;
  T.k = Math.min(1, T.k + dt / TITLE_DUR);
  const sm = (x0, x1, x) => { const u = clamp((x - x0) / (x1 - x0), 0, 1); return u * u * u * (u * (u * 6 - 15) + 10); };
  const e = sm(0, 1, T.k), a0 = a.pos[1] - c.pos[1];
  let pos, ov = 0;
  if (a0 > 40) {   // from high above: the dive
    const K = 6, alt = Math.pow(a0 + K, 1 - e) * Math.pow(K, e) - K, f = alt / a0;
    pos = [c.pos[0] + (a.pos[0] - c.pos[0]) * f, c.pos[1] + alt, c.pos[2] + (a.pos[2] - c.pos[2]) * f];
    ov = clamp(alt / 400, 0, 1);
  } else {         // from the ground: up and over
    const d = Math.hypot(c.pos[0] - a.pos[0], c.pos[2] - a.pos[2]);
    pos = [lerp(a.pos[0], c.pos[0], e), lerp(a.pos[1], c.pos[1], e) + Math.sin(Math.PI * e) * Math.min(40, d * 0.2), lerp(a.pos[2], c.pos[2], e)];
  }
  const out = { pos, yaw: lerpAngle(a.yaw, c.yaw, sm(0.1, 0.9, T.k)), pitch: lerp(a.pitch, c.pitch, sm(0.1, 0.9, T.k)), fov: lerp(a.fov, c.fov, e), overhead: ov };
  if (T.k >= 1) finishLeave();
  return out;
}
$('#leave').addEventListener('click', leaveBattle);
if (input.isTouch) input.enabled = true;

$('#play').addEventListener('click', () => (APP_HOME ? playLocal() : openLobby()));   // the title's PLAY: to the lobby, where a match is picked and joined (start)
$('#name').addEventListener('keydown', (e) => { if (e.key === 'Enter') openLobby(); });
// Enter anywhere on the title deploys (as the Deploy button), unless a control that takes Enter itself has the focus
addEventListener('keydown', (e) => {
  if ((e.code !== 'Enter' && e.code !== 'NumpadEnter') || e.repeat || G.inGame || $('#menu').hidden || $('#play').disabled) return;
  const t = e.target;
  if (t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement || t instanceof HTMLButtonElement || t?.closest?.('summary, a')) return;
  e.preventDefault();
  $('#play').click();
});
addEventListener('keydown', (e) => {   // the lobby: Enter joins the match picked (or, the create form open, makes the match), Esc goes back to the title
  if (G.inGame || !lobby.isOpen || e.repeat) return;
  const t = e.target, typing = t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement || t instanceof HTMLButtonElement || t?.closest?.('summary, a');
  if (e.key === 'Escape') { e.preventDefault(); closeLobby(); return; }
  if ((e.code === 'Enter' || e.code === 'NumpadEnter') && !typing && !$('#lobbyJoin').disabled) { e.preventDefault(); $('#lobbyJoin').click(); }
});

// ---- the lobby (lobby.js): the matches on the server, drawn like the deploy screen over the watched match ----
const lobbyMap = $('#lobbyMap'), lobbyBlur = $('#lobbyBlur');
const lobby = new LobbyScreen({
  watched: () => (net.spectate ? net.match : null),
  watch: (id, dir) => switchWatch(id, dir),   // the title's viewer watches this match now: loaded in the background, then pushed in
  deploy(join) { G.joinWant = join; start(); },
  back: () => closeLobby(),
});
function openLobby() {
  if (G.inGame || lobby.isOpen) return;
  $('#menu').hidden = true;
  lobby.open();
}
function closeLobby(joined = false) {
  if (!lobby.isOpen) return;
  endLobbySwap();
  lobby.close();
  if (!joined) { $('#menu').hidden = false; $('#menuMsg').textContent = ''; }
}
// the match commander (command.js): the Match tab, chat commands, the offer of command
const command = new CommandUi({ net, G, hud });
// the player's squad and side, on the deploy screen, in the pause menu and under the minimap (squads.js)
let squadT = 0;
const squads = new SquadUi({ net, G, flags: () => map.flags });
const matchRules = new MatchRules({ net, say: (t) => hud.chat(null, 0, `✗ ${t}`) });   // the match lobby's settings (its commander's)
// Switching the watched match (the lobby's list): the match on screen plays on while the picked one's map file
// downloads and its road texture is painted in the worker; then the frame on screen is captured (#lobbySwap, the map
// sheet over it), the viewer connection moves to the new match behind it, and once the new battlefield has drawn a few
// frames it slides in and pushes the old one out (dir: from the right when the pick is below in the list, else left).
const lobbySwap = { token: 0, state: null, id: -1, dir: 1, hash: null, welcomes: 0, at: 0, anims: [], scene: 'title' };
G.lobbySwap = lobbySwap;   // (BF.G.lobbySwap: to look at from the console)
async function switchWatch(id, dir = 1) {
  if (G.inGame) return;
  const token = ++lobbySwap.token;
  endLobbySwap();
  lobby.setLoading(id);
  let hash = null;
  try {
    const st = await (await fetch(`/api/status?match=${id}`, { cache: 'no-store' })).json();
    if (st?.map?.hash) {
      hash = st.map.hash;
      await net.download(st.map);
      startMapJobs(hash, net.files.get(hash));
      await mapJobs.get(hash)?.roads;
    }
  } catch { /* the switch itself fetches what's missing */ }
  if (token !== lobbySwap.token || G.inGame || !lobby.isOpen) return;
  Object.assign(lobbySwap, { id, dir: dir < 0 ? -1 : 1, hash, at: performance.now(), scene: 'title' });
  const go = (captured) => {
    if (token !== lobbySwap.token) return;
    lobbySwap.state = captured ? 'waiting' : null;
    lobbySwap.welcomes = G.welcomes || 0;   // (the new match's welcome may come within this very frame)
    net.join = { kind: JOIN.ID, id };
    if (G.spectating && G.snapA) G.holdView = performance.now();   // the last frame stays up under the capture while the new match comes in
    G.spectating = true;
    net.connect(titleName(), true);
    if (!captured) lobby.setLoading(null);
  };
  if (G.spectating && G.snapA) G.captureNext = () => go(captureLobbyView());   // (on the next frame drawn)
  else go(false);   // nothing live on screen to push out
}
// The map on screen changing under a lobby - the watched match's next round in the title's lobby, the commander's
// map in a match lobby - goes the same way: the new map's file downloads and its road texture is painted in the
// worker while the old battlefield stays on screen (the server streams nothing of the new world until the map is
// confirmed: net.js mapHold), then the frame is captured, the map confirmed, and once the new battlefield has drawn
// a few frames it pushes the old one out. -> 'title' | 'match' | null (no lobby on screen)
function lobbyScene() {
  if (!G.inGame) return net.spectate && lobby.isOpen && G.spectating && G.snapA ? 'title' : null;
  return G.phase === 2 && !hud.el.deploy.hidden && G.snapA ? 'match' : null;
}
async function lobbyMapHold(hash) {
  const scene = lobbyScene();
  if (!scene || !hash || hash === map?.hash || lobbySwap.state) return;   // (a switch of its own under way: switchWatch's)
  const token = ++lobbySwap.token;
  const wait = (p, ms) => Promise.race([p, new Promise((done) => setTimeout(done, ms))]);
  await wait(mapJobs.get(hash)?.roads, 8000);   // (started as the file arrived: net.js mapArrived)
  if (token !== lobbySwap.token || lobbyScene() !== scene) return;
  const captured = await wait(new Promise((done) => { G.captureNext = () => done(captureLobbyView(scene === 'match' ? hud.el.deployMap : lobbyMap)); }), 1500);
  if (token !== lobbySwap.token) return;
  if (!captured) { G.captureNext = null; endLobbySwap(); return; }   // (no frame drawn in time: just switch)
  Object.assign(lobbySwap, { state: 'waiting', id: net.match?.id ?? -1, dir: 1, hash, at: performance.now(), welcomes: G.welcomes || 0, scene });
  if (scene === 'title') G.holdView = performance.now();
}
// the frame just drawn (the lower-left w x h of the canvas, renderer.setView) and the lobby's sheet, onto #lobbySwap
function captureLobbyView(sheet = lobbyMap) {
  const el = $('#lobbySwap'), W = innerWidth, H = innerHeight, dpr = Math.min(2, devicePixelRatio || 1);
  if (el.width !== Math.round(W * dpr) || el.height !== Math.round(H * dpr)) { el.width = Math.round(W * dpr); el.height = Math.round(H * dpr); }
  const c = el.getContext('2d');
  try {
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.drawImage(canvas, 0, canvas.height - renderer.oh, renderer.ow, renderer.oh, 0, 0, el.width, el.height);
    c.drawImage(sheet, 0, 0, el.width, el.height);
  } catch { return false; }
  if (el.previousElementSibling !== sheet) sheet.after(el);   // (over the sheet it shows, under the panel: the title's lobby or the deploy screen)
  el.style.transform = ''; el.hidden = false;
  return true;
}
function stepLobbySwap() {
  const S = lobbySwap, here = S.scene === 'match' ? G.inGame && !hud.el.deploy.hidden : !G.inGame && G.lobbyK >= 1;
  const ready = (G.welcomes || 0) > S.welcomes && G.snapA && (!S.hash || map?.hash === S.hash) && G.frame - G.welcomeFrame > 4 && here;
  if (ready) startLobbyPush();
  else if (S.scene === 'match' && !G.inGame) endLobbySwap();   // (left the match meanwhile)
  else if (performance.now() - S.at > 15000) endLobbySwap();   // (never came: drop the capture)
}
function startLobbyPush() {
  const S = lobbySwap, d = S.dir, opt = { duration: 850, easing: 'cubic-bezier(.65, 0, .35, 1)' };
  S.state = 'pushing';
  S.anims = [
    $('#lobbySwap').animate([{ transform: 'translateX(0)' }, { transform: `translateX(${-d * 100}%)` }], { ...opt, fill: 'forwards' }),
    $('#glWrap').animate([{ transform: `translateX(${d * 100}%)` }, { transform: 'translateX(0)' }], opt),
    (S.scene === 'match' ? hud.el.deployMap : lobbyMap).animate([{ transform: `translateX(${d * 100}%)` }, { transform: 'translateX(0)' }], opt),
  ];
  S.anims[0].onfinish = () => endLobbySwap();
}
function endLobbySwap() {
  const S = lobbySwap;
  for (const a of S.anims) a.cancel();
  S.anims = []; S.state = null; G.captureNext = null;
  $('#lobbySwap').hidden = true;
  lobby.setLoading(null);
}
// the lobby's flight: from the title's shot up to the overview on the deploy dive's log curve (k 0 -> 1)
function lobbyFlight(c, k) {
  const sm = (a, b, x) => { const u = clamp((x - a) / (b - a), 0, 1); return u * u * u * (u * (u * 6 - 15) + 10); };
  const hi = overheadCam(), u = sm(0, 1, 1 - k), a0 = Math.max(1, hi.pos[1] - c.pos[1]), K = 6;   // u: 1 at the title's shot, 0 at the overview
  const alt = Math.pow(a0 + K, 1 - u) * Math.pow(K, u) - K, f = alt / a0;
  return {
    pos: [c.pos[0] + (hi.pos[0] - c.pos[0]) * f, c.pos[1] + alt, c.pos[2] + (hi.pos[2] - c.pos[2]) * f],
    yaw: lerpAngle(hi.yaw, c.yaw, sm(0.3, 0.95, u)), pitch: lerp(hi.pitch, c.pitch, sm(0.45, 1, u)), fov: lerp(hi.fov, c.fov, sm(0.2, 0.9, u)),
    overhead: Math.max(c.overhead || 0, clamp(alt / 400, 0, 1)),
  };
}
// the next-map vote on the round-end card: a key or a click casts (or changes) our vote
function castVote(i) { if (!G.vote?.open) return; G.vote.mine = i; net.sendVote(i); }
// what the touch screen's buttons do in a seat (input.js touchState shows only those): role - JUMP and CRCH as a
// wheeled vehicle's driver's handbrake (stepGround) or a helicopter pilot's climb and descent (stepHeli); fire - the
// seat has a gun (stepSeat), or is the HC-40 pilot's, whose FIRE works the sling (hook); aim - a turret's sight, which zooms (vehZoomT); swap - another seat to move to
function seatTouch(type, seat) {
  const D = VDEF[type];
  if (!D) return { role: '', fire: false, aim: false, swap: false };
  const S = D.seats?.[seat];
  const role = seat !== 0 ? '' : isHeli(type) || D.plane ? 'fly' : D.ground && !D.tracked && !D.rail && !D.cable && !D.fixed ? 'drive' : '';
  const hook = type === VT.TRANSPORT && seat === 0;   // the HC-40 pilot: FIRE hooks and lets go of a sling load
  return { role, fire: (!!S && S.w >= 0) || hook, hook, aim: D.turret?.seat === seat, swap: (D.seats?.length || 0) > 1 };
}
function voteView() {
  const v = G.vote, label = (k) => { try { return levelLabel(k); } catch { return String(k); } };
  return { open: !!v.open, mine: v.mine, options: v.options.map((o) => ({ name: label(o.level), votes: o.votes })), left: Math.max(0, Math.ceil(G.phaseTimer - 5)) };
}
hud.onVote = castVote;
hud.onSound = (k) => audio.ui(k);   // (the round-end card's numbers counting, a promotion)
// The XP bar on the round-end card (hud.js xpHtml): where we stood when we first joined this server - its record of our
// profile, /api/profile, which counts finished sessions - plus the rounds this page has seen end since, each worth what
// the server counts it (shared/ranks.js xpOf: score, a win, the medals). No bar without a profile record here (a server
// keeping none: our roster level is 0), nor for a round on a player's own map, which counts for nothing (server/own-maps.js).
const xpTrack = { base: null, asked: false, gained: 0, rounds: new Map() };
function askXpBase() {
  if (xpTrack.asked) return;
  xpTrack.asked = true;
  let pid = '';
  try { pid = playerProfile.ensure(); } catch { return; }
  if (!pid) return;
  fetch(`/api/profile?pid=${encodeURIComponent(pid)}`, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null))
    .then((d) => { if (Number.isFinite(d?.record?.standing?.xp)) xpTrack.base = d.record.standing.xp; else if (d?.kept && !d.record) xpTrack.base = 0; }).catch(() => { xpTrack.asked = false; });   // ({ kept, record }: no record yet, a new profile here)
}
function roundXp() {
  if (xpTrack.base == null || !G.summary || G.winner < 0 || isOwnMap(map.level) || !G.roster.get(G.myId)?.level) return null;
  let r = xpTrack.rounds.get(G.round);
  if (!r) {
    const S = G.summary;
    let medals = 0; for (let m = S.medals; m; m &= m - 1) medals++;
    const before = xpTrack.base + xpTrack.gained, gain = xpOf({ score: S.score, wins: G.winner === G.team ? 1 : 0, medals });
    xpTrack.gained += gain;
    xpTrack.rounds.set(G.round, r = { before, after: before + gain });
  }
  return r;
}
hud.onMedalShown = () => audio.medal?.();   // (a medal's toast: a bright three-note figure)
// the deploy screen's line about the match we're in: its name, and a private one's code to pass on
function matchLine(m) {
  const el = $('#matchLine'), show = !!m && !m.house;
  el.hidden = !show;
  if (!show) return;
  el.querySelector('.what').innerHTML = `${hudEsc(m.name.toUpperCase())}${m.code ? ` · CODE <b>${hudEsc(m.code)}</b>` : ' · PUBLIC'}`;
  const copy = $('#copyCode');
  copy.hidden = !m.code || !navigator.clipboard;
  copy.onclick = () => navigator.clipboard?.writeText(m.code).then(() => { copy.textContent = 'Copied'; setTimeout(() => { copy.textContent = 'Copy code'; }, 1500); }, () => {});
}
const hudEsc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

async function start() {
  const name = $('#name').value.trim().slice(0, 16) || settings.name;
  localStorage.setItem('bf.name', name);
  startSound();
  applySettings();
  $('#play').disabled = true;
  // not into play before the graphics are: the first frame of the deploy screen would block the page on a program
  // still compiling (ANGLE on Direct3D 11 on a cold load: 20-30 s, the page frozen and the screen with it)
  if (!gfxReady()) {
    if (G.gfxWait) return;   // (a second Join while waiting)
    G.gfxWait = true;
    const t0 = performance.now(), say = (t) => { $('#menuMsg').textContent = t; lobby.message(t); };
    say('Preparing the graphics…');
    while (!gfxReady() && performance.now() - t0 < GFX_HOLD_MAX) await new Promise((r) => setTimeout(r, 100));
    say(''); G.gfxWait = false;
  }
  $('#menuMsg').textContent = 'Connecting…';
  if (fsWant && !document.fullscreenElement) enterFullscreen();   // best effort, never in the way of connecting
  if (G.spectating && G.snapA) G.holdView = performance.now();   // the title was live: keep its last frame up while Deploy connects
  G.spectating = false;
  if (G.joinWant) { net.join = G.joinWant; G.joinWant = null; }   // (only now: while the graphics came in, the match being watched had put itself there, S.MATCH, and Create match joined that one)
  net.connect(name);
  setTimeout(() => { $('#play').disabled = false; }, 2000);
}

// the menu backdrop is the battlefield currently in play (map rotation), so joining never has to rebuild the world
// title backdrop: the battlefield's own contour lines (from the seed's terrain) over the live view, with a grid
// Title-screen contours of the current map. They drift: the levels creep slowly uphill (wrapping after five steps, so
// the heavier index contours never jump) and a slow swell moves across the field, so the lines slide and reshape.
// Heights are sampled once per map; a redraw (one pass over the cells, two strokes) is ~1-2 ms on a laptop, done ~7
// times a second while the menu shows: on a phone the old one, a pass per level, came round as a hitch every redraw.
const contourField = { map: null, h: null, s: null, N: 120 };
function drawContours(time = performance.now() / 1000) {
  const cv = $('#contours');
  if (!map || !cv || $('#menu').hidden) return;
  const dpr = Math.min(input.isTouch ? 1.5 : 2, devicePixelRatio || 1), W = innerWidth, H = innerHeight;   // (faint lines: a phone's 3x buys nothing)
  if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
  const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
  const N = contourField.N, N1 = N + 1, side = Math.max(W, H) * 1.05, ox = W * 0.02, oy = (H - side) / 2, cell = side / N;
  if (contourField.map !== map) {
    contourField.map = map; contourField.h = new Float32Array(N1 * N1); contourField.s = new Float32Array(N1 * N1);
    for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) contourField.h[j * N1 + i] = map.heightAt((i / N - 0.5) * MAP_SIZE, (j / N - 0.5) * MAP_SIZE);
  }
  const still = contourMotion.reduce, t = still ? 0 : time;
  let h = contourField.h;
  if (!still) {   // the swell, into a kept buffer (its waves are separable: the trig per row and column, not per point)
    const s = contourField.s, base = contourField.h, cw = contourField.cw || (contourField.cw = new Float32Array(N1 * 6));
    for (let i = 0; i <= N; i++) {
      const x = i / N;
      cw[i] = Math.sin(x * 9.0 + t * 0.11); cw[N1 + i] = Math.sin(x * 13.0); cw[2 * N1 + i] = Math.cos(x * 13.0);
      cw[3 * N1 + i] = Math.cos(x * 7.0 - t * 0.08); cw[4 * N1 + i] = Math.sin(x * 13.0 - t * 0.06); cw[5 * N1 + i] = Math.cos(x * 13.0 - t * 0.06);
    }
    for (let j = 0, n = 0; j <= N; j++) {
      const cz = 1.3 * cw[3 * N1 + j], sz = cw[4 * N1 + j], ccz = cw[5 * N1 + j];
      for (let i = 0; i <= N; i++, n++) s[n] = base[n] + cw[i] * cz + 0.8 * (cw[N1 + i] * ccz + cw[2 * N1 + i] * sz);   // sin(a + b) = sin a cos b + cos a sin b
    }
    h = s;
  }
  const drift = (t * 0.18) % 12.5, L0 = drift - 11.5, STEP = 2.5, KMAX = Math.ceil((62 - L0) / STEP) - 1;   // levels L0 + 2.5 k below 62; every fifth an index contour
  // marching squares in one pass over the cells: each cell visits only the levels between its lowest and highest
  // corner, and the segments go into two paths (index and minor), two strokes in all
  const fade = g.createLinearGradient(0, 0, W, 0); fade.addColorStop(0, 'rgba(233,236,228,1)'); fade.addColorStop(0.75, 'rgba(233,236,228,0.15)'); fade.addColorStop(1, 'rgba(233,236,228,0)');
  const paths = [new Path2D(), new Path2D()];
  let L = 0, path = null, m = 0, px = 0, py = 0;
  // crossings in edge order a-b, b-c, c-d, d-a, joined in pairs (as before)
  const e = (p, q, x0, y0, x1, y1) => {
    if ((p < L) === (q < L)) return;
    const f = (L - p) / (q - p), x = ox + (x0 + (x1 - x0) * f) * cell, y = oy + (y0 + (y1 - y0) * f) * cell;
    if (m++ & 1) { path.moveTo(px, py); path.lineTo(x, y); } else { px = x; py = y; }
  };
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const n = j * N1 + i, a = h[n], b = h[n + 1], c = h[n + N1 + 1], d = h[n + N1];
    const mn = Math.min(a, b, c, d), mx = Math.max(a, b, c, d);
    const k0 = Math.max(0, Math.ceil((mn - L0) / STEP)), k1 = Math.min(KMAX, Math.floor((mx - L0) / STEP));
    for (let k = k0; k <= k1; k++) {
      L = L0 + k * STEP; path = paths[k % 5 === 0 ? 0 : 1]; m = 0;
      e(a, b, i, j, i + 1, j); e(b, c, i + 1, j, i + 1, j + 1); e(c, d, i + 1, j + 1, i, j + 1); e(d, a, i, j + 1, i, j);
    }
  }
  g.strokeStyle = fade;
  g.globalAlpha = 0.24; g.lineWidth = 1.2; g.stroke(paths[0]);
  g.globalAlpha = 0.1; g.lineWidth = 0.8; g.stroke(paths[1]);
  // 100 m grid with references
  g.globalAlpha = 0.12; g.strokeStyle = fade; g.lineWidth = 1; g.beginPath();
  for (let v = 0; v <= MAP_SIZE; v += 100) { const p = (v / MAP_SIZE) * side; g.moveTo(ox + p, oy); g.lineTo(ox + p, oy + side); g.moveTo(ox, oy + p); g.lineTo(ox + side, oy + p); }
  g.stroke();
  g.globalAlpha = 0.35; g.fillStyle = 'rgba(233,236,228,1)'; g.font = '10px ui-monospace, Menlo, monospace';
  for (let v = 50; v < MAP_SIZE; v += 100) {
    const p = (v / MAP_SIZE) * side, wx = v - MAP_SIZE / 2;
    if (ox + p < W * 0.6) g.fillText(gridRef(wx, 0).slice(0, 2), ox + p - 6, Math.max(14, oy + 14));
    if (oy + p > 0 && oy + p < H) g.fillText(gridRef(0, MAP_SIZE / 2 - v).slice(2), ox + 6, oy + p + 3);
  }
  g.globalAlpha = 1;
}
addEventListener('resize', () => drawContours());
const contourMotion = { reduce: matchMedia('(prefers-reduced-motion: reduce)').matches };
// (a timer, not a frame callback of its own: that one woke 60 times a second all through play to find the menu hidden)
setInterval(() => { if (!contourMotion.reduce && !document.hidden && !$('#menu').hidden) drawContours(); }, 140);
// The desktop app (electron/): its game window's preload says so (gridlineApp). Its button on the title picks a server
// (the app's connect window): "Change server" over a server's own title, and alone, as the title's one way on, on the
// app's home - its own page host with no game server behind it, shown until a server is picked: nothing to watch or
// join there, so the title draws the offline scenery and asks nothing of the server.
const APP = self.gridlineApp || null, APP_HOME = !!APP?.home;
if (APP) {
  const b = $('#joinServer');
  b.hidden = false;
  b.addEventListener('click', () => APP.joinServer());
  if (APP_HOME) { document.documentElement.classList.add('appHome'); b.textContent = 'JOIN SERVER'; $('#play').textContent = 'PLAY LOCALLY'; }
}
// The level editor on the title: this page again with the editor over it (early.js). For a computer: its panels want the room, and its
// tools a mouse and keys (/?editor opens it anywhere). Not on the app's home, which has no server's maps to start from
$('#editorBtn').hidden = APP_HOME || deviceClass() !== 'desktop';
$('#editorBtn').addEventListener('click', () => { location.href = '/?editor'; });
// home's PLAY LOCALLY: the app starts the server on this computer and loads its page with #play, which opens the match list
async function playLocal() {
  $('#play').disabled = true;
  $('#menuMsg').textContent = 'Starting the server…';
  const r = await APP.playLocal(music.position).catch((e) => ({ ok: false, error: e.message }));
  if (!r.ok) { $('#menuMsg').textContent = r.error; $('#play').disabled = false; }
}
// A profile handed over by another device's QR code (#profile=<code>, public/js/profile.js): this device plays as it.
// A brand-new profile here (never joined from this page) is asked, once on the title, whether the player has one already.
{
  const handed = takeCodeFromAddress();
  if (handed) playerProfile.use(handed).then((ok) => {
    $('#menuMsg').textContent = ok ? `You’re playing as your profile ·${playerProfile.tag}` : 'That profile link didn’t work: its code is wrong.';
    if (ok) try { localStorage.setItem('gl.profile.joined', '1'); } catch { /* none */ }
  });
  let joined = !!handed; try { joined ||= !!localStorage.getItem('gl.profile.joined'); } catch { /* none */ }
  $('#playedBefore').hidden = joined || !playerProfile.canSeeCode;
  $('#enterCode').addEventListener('click', () => { $('#playedBefore').hidden = true; openCodeEntry(); $('#profileBox').open = true; showProfile(); setTimeout(() => document.querySelector('#profileBox [data-in="code"]')?.focus(), 300); });
}
// (#play&m=<seconds>,<ms>: the home page's score was that far in at that time; it carries on from there, plus the load)
const PLAY_ON_LOAD = !APP_HOME && /^#play(&|$)/.test(location.hash);
if (PLAY_ON_LOAD) {
  const m = /&m=([\d.]+),(\d+)/.exec(location.hash);
  if (m) music.resume(Number(m[1]), Number(m[2]));
  history.replaceState(null, '', location.pathname + location.search);
}
// (#make=<level key>: from the level editor, a private match on the map the player just put on the server; server/own-maps.js)
const MAKE_ON_LOAD = !APP_HOME && !EDITOR && /^#make=(map:[a-z0-9~-]{1,60})$/.exec(location.hash)?.[1];
if (MAKE_ON_LOAD) history.replaceState(null, '', location.pathname + location.search);
// the title screen watches the live battle over a viewer connection (no slot, no team); Deploy swaps it for a real join
function startSpectating() {
  if (APP_HOME || (EDITOR && !net.local) || G.inGame || G.spectating || net.state !== 'idle' || document.hidden) return;
  G.spectating = true;
  net.connect(titleName(), true);
}
document.addEventListener('visibilitychange', () => {   // a background tab doesn't keep a viewer socket open
  if (G.inGame) return;
  if (document.hidden && G.spectating) { G.spectating = false; net.close(); }
  else if (!document.hidden && net.state === 'idle') startSpectating();
});
if (!EDITOR) net.adoptEarly(self.GL_EARLY);   // (the map file early.js has been fetching since the page's head)
startSpectating();
(self.GL_EARLY?.status ?? fetch('/api/status').then((r) => r.json())).then((s) => {
  $('#serverInfo').textContent = `${s.humans} online · ${s.players} soldiers · ${s.vehicles} vehicles in battle`;
  const b = s.build, bi = $('#buildInfo');   // which commit the server runs (server/build-info.js)
  if (b?.short) { bi.textContent = `build ${b.branch ? `${b.branch} · ` : ''}${b.short}`; bi.title = b.commit; bi.hidden = false; }
  const hh = typeof s.time === 'number' ? `${String(Math.floor(s.time)).padStart(2, '0')}:${String(Math.floor((s.time % 1) * 60)).padStart(2, '0')}` : '--:--';
  const rain = s.rain || 0, cloud = typeof s.cloud === 'number' ? s.cloud : rain > 0 ? 0.95 : 0.3;
  const sky = skyWord(rain, cloud, s.biome);
  const wind = typeof s.wind === 'number' ? ` · WIND ${Math.round(s.wind)} m/s` : '';
  $('#mapLine').textContent = `SHEET ${levelLabel(s.level ?? s.seed ?? 1337)} · ${hh} · ${sky}${wind}`;
  if (G.round === null && typeof s.time === 'number') { G.menuHour = s.time; G.env.time = s.time; G.env.rain = rain; G.env.cloud = cloud; G.env.wet = rain; }
  if (PLAY_ON_LOAD || MAKE_ON_LOAD) openLobby();
  if (MAKE_ON_LOAD) lobby.create({ public: false, maps: [MAKE_ON_LOAD] });
}).catch(() => { $('#serverInfo').textContent = APP_HOME ? 'Not connected to a server' : 'Server offline — retrying…'; if (!map && !EDITOR) offlineWorld(); });
// (the map generator is loaded for this alone: every player had been sent it, a sixth of the game's code, and it never ran)
async function offlineWorld() { const { createMap } = await import('/shared/mapgen.js'); if (!map) initWorld(1337, null, createMap); }

// The server runs a different protocol (a new build): the engine updates the service worker and reloads onto the new
// build (title screen or in game), at most two tries a minute so a client newer than its server doesn't loop.
// First, though, ask the server which version it runs (`/api/status`, which the service worker never answers): a page
// newer than its server (a dev server left running across a protocol bump, files served from disk) gains nothing by
// reloading, so it says so and waits for the server to come back on this version, then reloads.
let protoWait = null;
function protocolReload() {
  if (protoWait) return true;
  protoWait = fetch('/api/status', { cache: 'no-store' }).then((r) => r.json()).then((s) => {
    if (typeof s.version === 'number' && s.version < PROTOCOL_VERSION) return waitForServer(s.version);
    protoWait = null; updateReload();
  }).catch(() => { protoWait = null; updateReload(); });
  return true;
}
function waitForServer(theirs) {
  const say = (v) => hud.setConn({ kind: 'update', title: 'SERVER OUT OF DATE', detail: `The server is on version ${v}, this page ${PROTOCOL_VERSION}. Restart the server; waiting for it…` });
  say(theirs);
  if (!G.inGame) $('#menuMsg').textContent = 'The server is older than this page: restart it to play.';
  const poll = () => fetch('/api/status', { cache: 'no-store' }).then((r) => r.json()).then((s) => {
    if (s.version === PROTOCOL_VERSION) return location.reload();
    if (s.version > PROTOCOL_VERSION) { protoWait = null; return updateReload(); }
    say(s.version); setTimeout(poll, 3000);
  }).catch(() => { hud.setConn({ kind: 'offline', detail: 'Waiting for it to come back…' }); setTimeout(poll, 3000); });
  setTimeout(poll, 3000);
}
function updateReload() {
  return reloadForUpdate({
    key: 'gl.protoReload',
    onLimit: () => hud.setConn({ kind: 'update', detail: 'The server is on a different version. Retrying shortly…' }),
    // reloading didn't bring the server's build: if it is newer than this page, the cached worker is stuck - clear it
    stale: () => fetch('/api/status', { cache: 'no-store' }).then((r) => r.json()).then((s) => typeof s.version === 'number' && s.version > PROTOCOL_VERSION),
    onStart: () => { hud.setConn({ kind: 'update', detail: 'Updating to the new version…' }); if (G.inGame) hud.notice('UPDATING TO THE NEW VERSION', '#f2c14e', 6, 3); },
  });
}

// A new build on the server while this page is open: loaded on the title, as soon as there is one or, found in a match, as
// the player leaves it - never while they play, join, type or run a benchmark. Looked for every few minutes, when the
// connection comes back (a deploy restarts the server) and when the page does (a phone's game had sat in the background
// through a deploy and gone on into its next match on the old build, and stayed on it after).
const updates = registerWorker({ onUpdate: () => {
  newBuild = true;
  if (G.inGame) hud.notice('UPDATE READY · LOADS WHEN YOU LEAVE THE MATCH', '#f2c14e', 6, 3);
  loadNewBuild();
} });
let newBuild = false, typedAt = -1e9;
document.addEventListener('input', () => { typedAt = performance.now(); }, true);
document.addEventListener('visibilitychange', () => { if (!document.hidden) updates.check(); });
// left: just out of a match (the connection is still the match's: not someone joining). -> true: on its way (the title
// needs no connection any more)
function loadNewBuild(left = false) {
  const joining = !left && !net.spectate && !['idle', 'fatal'].includes(net.state);
  if (!newBuild || G.inGame || G.toTitle || joining) return false;
  if (EDITOR && net.local) { dispatchEvent(new Event('gl-new-build')); return false; }   // (never under someone's hands in the level editor: it says so itself)
  if (G.benching || performance.now() - typedAt < 10000) { setTimeout(loadNewBuild, 5000); return false; }
  hud.setConn({ kind: 'update', detail: 'Updating to the new version…' });
  location.reload();
  return true;
}
if (self.GL_EARLY) self.GL_EARLY.watched = true;   // (from here registerWorker's onUpdate handles a takeover; early.js's watch stands down)
// not a secure context (plain HTTP from another machine): the browser will never offer to install, so say why
if (!isSecureContext) $('#installNote').hidden = false;
// fullscreen: a setting that follows the page's real state (Esc leaves it too) and, once chosen, comes back on every
// Deploy (a browser only enters fullscreen on a click or tap)
const fsBox = $('#fullscreen');
let fsWant = input.isTouch; try { const v = localStorage.getItem('gl.fullscreen'); if (v !== null) fsWant = v === '1'; } catch { /* no storage */ }   // (touch screens: on unless turned off)
const syncFs = () => { fsBox.checked = !!document.fullscreenElement; };
function enterFullscreen() {
  try { document.documentElement.requestFullscreen?.()?.then(() => { if (input.isTouch) screen.orientation?.lock?.('landscape')?.catch(() => {}); }).catch(syncFs); } catch { syncFs(); }
  setTimeout(syncFs, 1500);   // (some browsers leave a refused request pending: the box shows what really happened)
}
if (!document.fullscreenEnabled) $('#fsRow').hidden = true;
document.addEventListener('fullscreenchange', syncFs); syncFs();
fsBox.addEventListener('change', () => {
  fsWant = fsBox.checked;
  try { localStorage.setItem('gl.fullscreen', fsWant ? '1' : '0'); } catch { /* no storage */ }
  if (fsWant) enterFullscreen(); else if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
});
installPrompt((prompt) => {
  $('#install').hidden = false;
  $('#install').onclick = () => { prompt(); $('#install').hidden = true; };
});

addEventListener('resize', () => renderer?.resize());
// what Auto chose, kept up to date under the graphics settings while they're open
setInterval(() => { if (settingsEl.open) $('#autoInfo').textContent = autoSummary(); }, 500);
// the frame loop starts at once (the governor's pacer learns the refresh from its first second of frames)
boot('frame loop starts'); lastFrame = performance.now(); requestAnimationFrame(frame);

// performance telemetry from this device to the server, outside the game protocol (telemetry.js, server/telemetry.js;
// ?telemetry=0 turns it off here, TELEMETRY=0 on the server for everyone)
var telemetry = !APP_HOME && telemetryWanted() ? startTelemetry({
  scenery: () => sceneryChoice(),
  // the graphics dials the player set by hand (Auto's own choices are in gov and preset): a phone at one step for minutes had to be guessed at
  pinned: () => ({ ...(settings.gfx !== 'auto' ? { gfx: settings.gfx } : {}), ...(settings.fpsCap !== 'auto' ? { fps: settings.fpsCap } : {}), ...(settings.resMode !== 'auto' ? { res: settings.resMode } : {}), ...(settings.prefer !== 'balanced' ? { prefer: settings.prefer } : {}), ...(aheadNow() ? { ahead: true } : {}) }),
  ready: () => !!(renderer && map && fx && gov), busy: () => prof.on || !!G.benchHook || !!G.benching || !!window.BF?.camOverride || !!window.BF?.watch?.last?.running,
  renderer: () => renderer, gov: () => gov, cpuLevel: () => cpu.level, gpuName: () => (renderer ? gpuName(renderer.gl) : ''), deviceClass, protocol: PROTOCOL_VERSION,
  watch: () => ({ G, renderer, gov, fx, profile, quality: autoSummary }),
  mode: () => (EDITOR ? 'editor' : G.benching || G.benchHook ? 'bench' : G.inGame ? (G.alive ? 'play' : 'deploy') : 'title'),
  rebuilds: () => { const r = G.rebuilds; G.rebuilds = {}; return r; },
  raid: () => { const r = G.strike ? G.raid || { blasts: 0, blocks: 0 } : null; G.raid = null; return r; },
  notes: () => ({ now: Object.fromEntries(frameNotes.cur), before: Object.fromEntries(frameNotes.prev), stages: slowStages(), ...(G.menuOpen ? { menu: 1 } : G.mapOpen ? { map: 1 } : {}), ...([music, ...Object.values(cues)].some((m) => m.decoding) ? { decoding: 1 } : {}) }),   // (menu, map: what's open over the game; decoding: a piece of music being unpacked beside it)
  gpuProbe,
  net: () => ({ state: net.state, rtt: Math.round(net.rtt), jitter: Math.round(net.jitter || 0), interpMs: Math.round(net.interpDelay() * DT * 1000), level: map?.level ?? null }),
  audio: () => audio.health(performance.now()),   // (the audio thread: state, latency, voices, its clock's lag behind the wall, rebuilds)
}, { ...(devFlag('telemetry') === 'fast' ? { every: 6, sendEvery: 12 } : {}), onLive: (on) => {   // (back on: what changed while paused isn't this frame's news)
  if (on && !telLive) { frameNotes.reallocs = renderer?.reallocs ?? 0; frameNotes.parts = fx?.count ?? 0; frameNotes.shadow = renderer?.stats.shadowStatic || 0; }
  telLive = on;
} }) : null;   // (fast: to try it out)
telLive = !!telemetry?.live;

// ---------------- benchmarks ----------------
// BF.bench / BF.benchSteps from the console, and the title screen's Benchmark button (Settings), which runs them on
// the live battle the title watches (drawn at the player's own preset while it runs, not the title's light one), hides
// the menu, shows its progress in a corner and its results after; the results go to the server as telemetry marked
// as a benchmark (telemetry.js bench), apart from the samples of play.
const benchViewsHere = (opts = {}) => runBench({ G, map, renderer, done: () => gov?.apply(gov.state) }, opts);
function benchStepsHere(opts = {}) {
  const steps = opts.list || gpuStepsFor(deviceClass(), qualityGpuName).steps;   // (list: other steps to time, from the console)
  return runStepBench({ G, map, renderer, steps, ...opts,
    // fit: the targets allocated at this step's own size (maxScale its scale), not the top step's
    apply: ([scale, preset, relief, terrainLite, up], fit = false) => { renderer.maxScale = fit ? scale : Math.max(...steps.map((x) => x[0])); renderer.absScale = scale; renderer.setStep(preset, relief, terrainLite, up); renderer.resize(); },
    done: () => { if (gov) renderer.maxScale = targetScale(gpuPolicy()); gov?.apply(gov.state); renderer.resize(); },   // (the targets' size as the governor has it)
  }, opts);
}
const benchContext = () => ({ where: G.inGame ? 'game' : 'title', level: map?.level ?? null, quality: autoSummary(), size: renderer ? `${renderer.w}x${renderer.h}` : null, preset: renderer?.qualityName, cpuLevel: cpu.level });
const BENCH_SUITES = {
  // repeat: each sample 4 frames back to back (bench.js), with fewer samples so a run takes about as long as before
  quick: { views: { sizes: [[1920, 1080], [960, 540]], passes: [], repeat: 4, frames: 10, warm: 4 }, steps: { repeat: 4, frames: 6, warm: 4 },
    // lamps: the town by day and at night with the lights' parts off one by one (result.lights, bench.js LIGHT_PASSES)
    lights: { views: ['town'], sizes: [[1280, 720]], passes: LIGHT_PASSES, repeat: 2, frames: 6, warm: 6 } },
  // full: the sub-tests too (bench.js SUB_TESTS: terrain and buildings' shading, the soldier tests), and the steps in
  // the field view as well as town (the town is the cheapest view: trees and soldiers make the others dearer)
  full: { views: { floor: true, allSizes: true, passes: [...BENCH_PASSES, ...SUB_TESTS, 'recull'], repeat: 4, frames: 12, warm: 4 }, steps: { fit: true, repeat: 4, frames: 8, warm: 5 }, stepViews: ['town', 'field'],
    lights: { views: ['town', 'indoor'], sizes: [[1280, 720]], passes: LIGHT_PASSES, repeat: 4, frames: 8, warm: 6 } },   // fit: each step also with targets allocated at its own size
};
let benchAbort = null;
const titleLive = () => G.spectating && net.state === 'open' && !net.loading && (net.snaps.length > 1 || !!G.snapA);
async function runBenchSuite(kind = 'quick') {
  const box = $('#benchBox'), msg = $('#benchMsg'), out = $('#benchOut');
  if (benchAbort || !renderer || !map) return;
  if (!G.inGame && !titleLive()) { $('#benchNote').textContent = 'The benchmark runs on the live battle: waiting for the server…'; return; }
  const suite = BENCH_SUITES[kind] || BENCH_SUITES.quick, title = !G.inGame, signal = (benchAbort = new AbortController()).signal;
  const hidden = { menu: $('#menu').hidden, pause: $('#pause').hidden };
  $('#menu').hidden = true; $('#pause').hidden = true;
  G.benching = true; G.benchFreeze = true;
  const t0 = performance.now();
  $('#benchClose').onclick = null; $('#benchNote').textContent = '';
  box.hidden = false; box.classList.add('running'); out.textContent = ''; $('#benchCopy').hidden = true; $('#benchClose').textContent = 'CANCEL';
  const say = (t) => { msg.textContent = t; };
  const result = { source: 'button', kind, repeat: suite.views.repeat || 1, frozen: true, ...benchContext() };
  try {
    say('Views…');
    // the box names the view or step on screen now, and the last one finished
    let last = '';
    result.views = await benchViewsHere({ ...suite.views, title, signal, start: (v) => say(`Measuring ${v.view} · ${v.size}${last}`), progress: (r) => { last = ` (${r.view}: ${r.frame} ms)`; } });
    last = '';
    say(suite.steps.fit ? 'Quality steps, allocated at the top and to fit…' : 'Quality steps…');
    for (const view of suite.stepViews || ['town']) {   // result.steps: the first view's (town); stepsBy: each view's
      last = '';
      const st = await benchStepsHere({ ...suite.steps, view, title, signal, start: (r) => say(`Measuring step ${r.step} · ${r.def} · ${view}${last}`),
        progress: (r) => { last = ` (step ${r.step}: ${r.frame} ms${r.fit !== undefined ? `, fitted ${r.fit}` : ''})`; } });
      st.view = view;
      result.steps ||= st;
      (result.stepsBy ||= {})[view] = st;
    }
    // the full suite (two views): with this device's last runs, the steps that buy nothing leave Auto's list
    const by = Object.values(result.stepsBy || {});
    if (by.length >= 2) result.useless = addStepRun(by);
    if (suite.lights) {   // the lamps: the same view by day and at night (drawn over the server's hour, as BF.env does)
      const envWas = G.envOverride;
      try {
        for (const [when, { env, flash }] of Object.entries(LIGHT_ENVS)) {
          G.envOverride = env; G.benchFlash = !!flash;
          const rows = await benchViewsHere({ ...suite.lights, title, signal, start: (v) => say(`Measuring the lamps · ${when} · ${v.view}`) });
          (result.lights ||= {})[when] = rows.map((r) => ({ ...r, lights: renderer.numLights }));
        }
      } finally { G.envOverride = envWas; G.benchFlash = false; }
    }
    result.secs = Math.round((performance.now() - t0) / 1000);
    try { localStorage.setItem(`gl.benchSecs.${kind}`, String(result.secs)); } catch { /* blocked */ }
    benchLabels();
    telemetry?.bench(result);
    box.classList.remove('running');
    say(`Done${telemetry ? ' · sent to the server' : ''}`);
    out.innerHTML = benchTable(result);
    $('#benchCopy').hidden = false; $('#benchClose').textContent = 'CLOSE';
    $('#benchCopy').onclick = () => navigator.clipboard?.writeText(JSON.stringify(result)).then(() => say('Copied as JSON'), () => say('Could not copy'));
  } catch (e) {
    box.classList.remove('running');
    say(e.message === 'cancelled' ? 'Cancelled' : `Stopped: ${e.message}`);
    $('#benchClose').textContent = 'CLOSE';
  } finally {
    G.benching = false; G.benchFreeze = false; benchAbort = null;
    if (result.useless && gov) { const P = gpuPolicy(); renderer.maxScale = targetScale(P); gov.setPolicy(P); }   // (Auto's list without them, from now on)
    $('#benchClose').onclick = () => { box.hidden = true; $('#menu').hidden = hidden.menu || G.inGame; $('#pause').hidden = hidden.pause; };
  }
}
function benchTable(r) {
  const sizes = [...new Set(r.views.map((v) => v.size))], names = [...new Set(r.views.map((v) => v.view))];
  const costs = (v) => Object.entries(v.cost || {}).filter(([k]) => !SUB_TESTS.includes(k)).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, ms]) => `${k} ${ms}`).join(', ');
  const costSizes = sizes.filter((z) => r.views.some((v) => v.size === z && Object.keys(v.cost || {}).length));
  let h = `<table><tr><th>View</th>${sizes.map((z) => `<th>${esc(z)}</th>`).join('')}${costSizes.map((z) => `<th>Dearest at ${esc(z)}</th>`).join('')}</tr>`;
  for (const n of names) {
    const rows = r.views.filter((v) => v.view === n);
    h += `<tr><td>${esc(n)}</td>${sizes.map((z) => { const v = rows.find((x) => x.size === z); return `<td>${v ? `${v.frame} ms` : '-'}</td>`; }).join('')}${costSizes.map((z) => `<td>${esc(costs(rows.find((x) => x.size === z) || {}))}</td>`).join('')}</tr>`;
  }
  // passes timed at two sizes: their cost at each, side by side (mean over the views); what barely shrinks is fixed work
  if (costSizes.length > 1) {
    const passNames = [...new Set(r.views.flatMap((v) => Object.keys(v.cost || {})))].filter((k) => !SUB_TESTS.includes(k));
    const mean = (z, k) => { const c = r.views.filter((v) => v.size === z && v.cost?.[k] !== undefined).map((v) => v.cost[k]); return c.length ? c.reduce((a, b) => a + b, 0) / c.length : 0; };
    const order = passNames.sort((a, b) => mean(costSizes[0], b) - mean(costSizes[0], a));
    h += `</table><table><tr><th>Pass (mean)</th>${costSizes.map((z) => `<th>${esc(z)}</th>`).join('')}</tr>`;
    for (const k of order) h += `<tr><td>${esc(k)}</td>${costSizes.map((z) => `<td>${Math.round(mean(z, k) * 10) / 10} ms</td>`).join('')}</tr>`;
  }
  // terrain and buildings split into their triangles and their pixel shading (first size)
  if (r.views.some((v) => v.split)) {
    const ms = (v) => (v === undefined ? '-' : `${v} ms`);
    h += `</table><table><tr><th>View</th><th>Terrain triangles</th><th>Terrain shading</th><th>Building triangles</th><th>Building shading</th></tr>`;
    for (const v of r.views.filter((x) => x.split)) h += `<tr><td>${esc(v.view)} · ${esc(v.size)}</td><td>${ms(v.split.terrain?.geometry)}</td><td>${ms(v.split.terrain?.shading)}</td><td>${ms(v.split.static?.geometry)}</td><td>${ms(v.split.static?.shading)}</td></tr>`;
  }
  // what a way of drawing saves (the frame drawn without it, less the frame with it), and what one shadow redraw takes
  for (const [k, head] of [['foliagePre', 'Tree pre-pass saves'], ['boxCorner', 'Boxes by three faces save'], ['recast', 'A shadow redraw takes']]) if (r.views.some((v) => v.cost?.[k] !== undefined)) {
    h += `</table><table><tr><th>${head}</th>${sizes.map((z) => `<th>${esc(z)}</th>`).join('')}</tr>`;
    for (const n of names) h += `<tr><td>${esc(n)}</td>${sizes.map((z) => { const v = r.views.find((x) => x.view === n && x.size === z); return `<td>${v?.cost?.[k] !== undefined ? `${Math.round(-v.cost[k] * 100) / 100} ms` : '-'}</td>`; }).join('')}</tr>`;
  }
  // a moving camera: what culling and uploading the buildings, sandbags and props again every frame adds
  if (r.views.some((v) => v.moving !== undefined)) {
    h += `</table><table><tr><th>Moving camera adds</th>${sizes.map((z) => `<th>${esc(z)}</th>`).join('')}</tr>`;
    for (const n of names) h += `<tr><td>${esc(n)}</td>${sizes.map((z) => { const v = r.views.find((x) => x.view === n && x.size === z); return `<td>${v?.moving !== undefined ? `${v.moving} ms` : '-'}</td>`; }).join('')}</tr>`;
  }
  // the soldiers: their pass and what each change saves of it
  if (r.views.some((v) => v.soldiers)) {
    const ms = (v) => (v === undefined || v === null ? '-' : `${v} ms`);
    h += `</table><table><tr><th>Soldiers</th><th>Their pass</th><th>No shading</th><th>Lowest LOD</th><th>Back faces culled</th><th>Bones kept</th></tr>`;
    for (const v of r.views.filter((x) => x.soldiers)) h += `<tr><td>${esc(v.view)} · ${esc(v.size)}</td><td>${ms(v.soldiers.pass)}</td><td>${ms(v.soldiers.charsShade)}</td><td>${ms(v.soldiers.charsLow)}</td><td>${ms(v.soldiers.charsCull)}</td><td>${ms(v.soldiers.bonesOnce)}</td></tr>`;
  }
  // the floor: every pass off, then the shadow map or the cloud dome alone on top, per size
  if (r.views.some((v) => v.floor)) {
    h += `</table><table><tr><th>Floor</th>${sizes.map((z) => `<th>${esc(z)}</th>`).join('')}</tr>`;
    for (const [k, label] of [['all', 'Nothing drawn'], ['shadow', '+ shadow map'], ['clouds', '+ cloud dome']]) {
      const at = (z) => { const v = r.views.filter((x) => x.size === z && x.floor).map((x) => x.floor[k]); return v.length ? `${Math.round(v.reduce((a, b) => a + b, 0) / v.length * 10) / 10} ms` : '-'; };
      h += `<tr><td>${label}</td>${sizes.map((z) => `<td>${at(z)}</td>`).join('')}</tr>`;
    }
  }
  // the lamps: day against night, and what each part of the lights costs at night
  if (r.lights?.night) {
    const ms = (v) => (v === undefined ? '-' : `${v} ms`);
    h += `</table><table><tr><th>Lamps</th><th>Frame</th><th>Buildings</th><th>Vehicles, props</th><th>All lights</th><th>Spot blockers</th><th>Spot cones</th><th>In the air</th><th>Light grid saves</th></tr>`;
    for (const [when, rows] of Object.entries(r.lights)) for (const v of rows) h += `<tr><td>${esc(v.view)} · ${when}</td><td>${ms(v.frame)}</td><td>${ms(v.cost.static)}</td><td>${ms(v.cost.dynamic)}</td><td>${ms(v.cost.lights)}</td><td>${ms(v.cost.lightOcc)}</td><td>${ms(v.cost.spotCone)}</td><td>${ms(v.cost.beams)}</td><td>${ms(v.cost.lightGridOff === undefined ? undefined : Math.round(-v.cost.lightGridOff * 100) / 100)}</td></tr>`;
  }
  const fit = r.steps.rows.some((s) => s.fit !== undefined), by = r.stepsBy ? Object.entries(r.stepsBy) : [[null, r.steps]];
  h += `</table><table><tr><th>Step</th><th>Size</th>${by.map(([v]) => `<th>${v ? esc(v) : 'Frame'}</th>${fit ? `<th>${v ? 'fitted' : 'Fitted'}</th>` : ''}`).join('')}</tr>`;
  for (const [i, s] of r.steps.rows.entries()) {
    h += `<tr${r.steps.flat.includes(s.step) ? ' class="flat"' : ''}><td>${s.step} · ${esc(s.def)}</td><td>${esc(s.size)}</td>`;
    for (const [, st] of by) { const x = st.rows[i]; h += `<td>${x ? `${x.frame} ms` : '-'}</td>${fit ? `<td>${x?.fit !== undefined ? `${x.fit} ms` : '-'}</td>` : ''}`; }
    h += '</tr>';
  }
  return h + `</table>${r.views.some((v) => v.split) ? '<div class="note">Triangles: the pass with a trivial shader (for buildings also the depth pre-pass). Shading: what the real shader adds.</div>' : ''}${r.views.some((v) => v.floor) ? '<div class="note">Floor: the mean over the views of a frame with every pass off; the shadow map and cloud dome rows are what each adds alone.</div>' : ''}${fit ? `<div class="note">Frame: targets allocated at the top step's size (${esc(r.steps.rows[0]?.alloc ?? '')}), as Auto has them. Fitted: allocated at the step's own size.</div>` : ''}${r.steps.flat.length ? `<div class="note">Steps no cheaper than the one above: ${r.steps.flat.join(', ')}</div>` : ''}${r.useless ? `<div class="note">${r.useless.length ? `Auto leaves out on this device: ${r.useless.map((d) => esc(d)).join(', ')} (over this device's last runs, under 5% cheaper than a better step)` : 'Every step pays: Auto keeps them all.'}</div>` : ''}`;
}
// the choices say how long a run takes: measured on an iPhone, then this device's own last run (gl.benchSecs.*)
function benchLabels() {
  const est = { quick: 30, full: 420 }, took = (k) => { try { return Number(localStorage.getItem(`gl.benchSecs.${k}`)) || 0; } catch { return 0; } };
  const say = (s) => (s < 90 ? `~${Math.max(10, Math.round(s / 10) * 10)} s` : `~${Math.round(s / 60)} min`);
  for (const o of $('#benchKind').options) o.textContent = `Benchmark · ${o.value} (${say(took(o.value) || est[o.value])}${took(o.value) ? ' here' : ''})`;
}
benchLabels();
$('#benchRun').addEventListener('click', () => runBenchSuite($('#benchKind').value));
$('#benchClose').addEventListener('click', () => benchAbort?.abort());

window.BF = { watchLocal(local) { net.local = local; startSpectating(); }, guard, hdtex, iconSheet, vehicleCamera, get governor() { return gov; }, get input() { return input; }, get vmGun() { return G.vmGun; }, get barrelHeat() { return G.barrelHeat || 0; }, set barrelHeat(v) { G.barrelHeat = v; }, fpBody: FP_BODY, rigs: charRigs, armLog, killcam: { ring: kcRing, self: kcSelf, shots: kcShots, stat: kcStat, make: () => makeKillcam(),
    // play(id, ago): a replay now of soldier id killing us `ago` s back (visual only; the death cam's preview round it)
    play(id, ago = 0.6) { G.killer = id; G.killW = 0; G.killHead = 1; onSelfDeath(); G.deathPreview = 30; G.killTick = (G.renderTick ?? 0) - ago * TICK_RATE; G.deathCam = 1e-3; G.kcTried = false; G.kc = null; return true; } },   // (killcam, dev: the fall, the flight in and the replay of what's kept)   // (rigs, dev: the skeletons as last posed, by class)
  // dev (the model lab): newer versions of some meshes ({ name: { verts, idx, min, max } }) put in as the packs are, and
  // what was cached or built with the old ones redone; returns the names that moved
  async installMeshes(meshes) {
    return meshesMoved(await renderer.installMeshes(meshes));
  },
  // BF.faces: every soldier's own face (faces.js); BF.faces.off = true draws them all as before, to compare
  faces: faceCfg,
  // BF.faceEvent(id, 'hit' | 'flinch' | 'fire' | 'talk', k): play an expression on a soldier (a debug soldier's faceId)
  faceEvent,
  // BF.samples: the sound files layered over the synth; BF.samples.off = true plays the synth alone (A/B)
  get samples() { return sampleBank; },
  // BF.voices: the squad radio callouts (voices.js); off, level, say(line, team, who) - BF.voices.say('grenade', 0, 1)
  get voices() { return voices; },
  // BF.music: the score (MusicTrack); BF.music.off = true mutes it, BF.music.level(v) sets it until the screen changes
  get music() { return music; }, get cues() { return cues; },
  // BF.audio: the game's sounds (audio.js); audio.master's gain is the world's gate (0 on the title), audio.mix the volume
  get audio() { return audio; },
  // BF.gpuProbe(): the GPU's time for a whole frame (telemetry's probe, where there's no GPU timer); not in live play
  gpuProbe: (opts) => gpuProbe(opts),
  // BF.telemetry: what this device sends the server (telemetry.js); .status(), .flush(), .off()
  telemetry: { status: () => telemetry?.status() ?? { on: false }, flush: () => telemetry?.flush(), off() { try { localStorage.setItem('gl.telemetry', '0'); } catch { /* blocked */ } return telemetry ? telemetry.stop('turned off on this device') : 'telemetry off'; } }, get extras() { return extras; }, cpu(level) { if (level !== undefined) cpu.set(level); return cpu.level; }, reloadKeys: RELOAD_KEYS, boot: bootLog, prof: profile, shaderTimes: timePrograms, get quality() { return autoSummary(); },
  // BF.env({ time: 12, rain: 0, cloud: 0.2 }): draw that time and weather over the server's (dev; BF.env() hands it back)
  env(o) { G.envOverride = o || null; return visEnv(); },
  sunClock,   // the sun's hour as drawn (t), the server's (srv) and the rate it's coming at (hours per second)
  // BF.lightTest(): what the lights cost here and now (bench.js; at night, standing where it's slow); sent as telemetry
  lightTest(opts) { return runLightTest({ G, renderer }, opts).then((r) => { telemetry?.bench({ source: 'console', kind: 'lights', result: r }); return r; }); },
  // BF.passTest(['particles', ...]): what those passes cost at this view as it is now (dev: the frame with each one off,
  // renderer.skip, timed to a readback as the benchmark does)
  // BF.passTestHere(opts): every render pass's cost at the view in front of the soldier, as the governor has it (runPassTest; sent as telemetry)
  passTestHere(opts) { return runPassTest(opts).then((r) => { telemetry?.bench({ source: 'console', kind: 'passes', result: r }); return r; }); },
  // BF.vehicleKeys(): each vehicle's cache key now (vehicleKey: what draws it; dev, to see what changes frame to frame)
  vehicleKeys() { return [...G.vehicles.values()].map((v) => ({ id: v.id, occ: v.occ, lod: v.lod, key: vehicleKey(v) })); },
  // BF.phoneTest(opts): why a phone's frames take longer than their steps do (runPhoneTest; sent as telemetry)
  // BF.fineHouses(false): the houses as they were (true: in more detail, masonry.js), to compare; everything of them laid out again
  fineHouses(on = true) { map.fine = on; map._houseDetail = null; renderer.boxLooks = null; extras.map = null; G.staticFull = 'fine houses'; G.staticDirty = true; return fine(map); },
  // BF.scars(false): the battle's damage as it was, without what adds up (scars.js), to compare
  scars(on = true) { renderer.scarsOff = !on; if (!on) { const K = renderer.scars; renderer.scars = null; for (const t of map.trees) if (t.torn) { t.torn = 0; renderer.treeTouched(t); } for (const b of map.buildings) renderer.batter(b); if (K) renderer.staticDirtyCull = true; } return on; },
  // BF.woodTest(opts), BF.houseTest(opts), BF.rockTest(opts): what the detailed wood, the detailed houses, the outcrops cost this device (runOldNew; sent as telemetry)
  woodTest(opts) { return runOldNew('wood', opts).then((r) => { telemetry?.bench({ source: 'console', kind: 'wood', result: r }); return r; }); },
  trenchTest(opts) { return runOldNew('mud', opts).then((r) => { telemetry?.bench({ source: 'console', kind: 'mud', result: r }); return r; }); },
  rockTest(opts) { return runOldNew('rocks', opts).then((r) => { telemetry?.bench({ source: 'console', kind: 'rocks', result: r }); return r; }); },
  houseTest(opts) { return runOldNew('houses', opts).then((r) => { telemetry?.bench({ source: 'console', kind: 'houses', result: r }); return r; }); },
  phoneTest(opts) { return runPhoneTest(opts).then((r) => { telemetry?.bench({ source: 'console', kind: 'phone', result: r }); return r; }); },
  // BF.frameTest(opts): free-running frames with the HUD's layers and the 3D drawing taken away in turn (runFrameTest; sent as telemetry)
  frameTest(opts) { return runFrameTest(opts).then((r) => { telemetry?.bench({ source: 'console', kind: 'frames', result: r }); return r; }); },
  // BF.traceTest(opts): the frame test's switches and the HUD's parts one at a time, each frame tagged on the GPU for an outside trace (runTraceTest)
  traceTest(opts) { return runTraceTest(opts).then((r) => { telemetry?.bench({ source: 'console', kind: 'trace', result: r }); return r; }); },
  // BF.shotTest(opts): what a burst of others' shots costs here, part by part (runShotTest; sent as telemetry)
  shotTest(opts) { return runShotTest(opts).then((r) => { telemetry?.bench({ source: 'console', kind: 'shots', result: r }); return r; }); },
  // BF.blastTest(opts): what an explosion and a collapse cost, part by part (runBlastTest; sent as telemetry)
  blastTest(opts) { return runBlastTest(opts).then((r) => { telemetry?.bench({ source: 'console', kind: 'blasts', result: r }); return r; }); },
  async passTest(passes = ['particles'], frames = 20) {
    const c = renderer.cam, saved = window.BF.camOverride;
    window.BF.camOverride = window.BF.camOverride || (c && { pos: [...c.pos], yaw: c.yaw, pitch: c.pitch });
    renderer.benchSync = true; renderer.skip = {};
    try { return (await measureHere({ G, renderer, setEnv: () => {} }, { here: null }, passes, frames, 10)).here; }
    finally { G.benchHook = null; renderer.skip = {}; renderer.benchSync = false; window.BF.camOverride = saved; }
  },
  // BF.showTest(['plant', ...], frames): what the showpieces cost at this view as it is now (dev: with each one's BF switch
  // off in turn - and with them all off, 'all' - against them all on, each setting held for `warm` frames to settle
  // (switching one cached as still re-casts the cached shadow map) and then `frames` timed to a readback as passTest
  // does, the settings gone through `rounds` times; each cost the median frame on less the median frame with it off).
  // Particles already in the air still draw with a piece off, so a flare's or plume's particles count under
  // 'particles' in passTest, not here
  async showTest(names = SHOWPIECES, frames = 20, warm = 10, rounds = 2) {
    const c = renderer.cam, saved = window.BF.camOverride, B = window.BF, keep = Object.fromEntries(names.map((k) => [k, B[k]]));
    B.camOverride = B.camOverride || (c && { pos: [...c.pos], yaw: c.yaw, pitch: c.pitch });
    renderer.benchSync = true; renderer.skip = {};
    const configs = [null, 'all', ...names], samples = configs.map(() => []);
    const set = (k) => { for (const n of names) B[n] = keep[n]; if (k === 'all') for (const n of names) B[n] = false; else if (k) B[k] = false; };
    try {
      for (let r = 0; r < rounds; r++) for (let j = 0; j < configs.length; j++) {
        set(configs[j]);
        await new Promise((resolve) => {
          let i = -warm;
          G.benchHook = (ms) => { if (i >= 0) samples[j].push(ms); if (++i >= frames) { G.benchHook = null; resolve(); } };
        });
      }
    } finally { G.benchHook = null; renderer.benchSync = false; set(null); B.camOverride = saved; }
    const mid = (a) => { const b = a.slice().sort((x, y) => x - y); return b.length ? b[b.length >> 1] : 0; }, r2 = (v) => Math.round(v * 100) / 100;
    const base = mid(samples[0]), out = { frame: r2(base), size: `${renderer.w}x${renderer.h}`, cost: {} };
    configs.forEach((k, j) => { if (k) out.cost[k] = r2(base - mid(samples[j])); });
    return out;
  },
  // BF.report(): a performance report from this machine (bench.js), copied to the clipboard to send
  report(opts) {
    return runReport({ G, renderer, gov, cpuLevel: () => cpu.level, profile, setEnv: (o) => { G.envOverride = o || null; },
      step: () => { renderer.setStep('high', 0); renderer.resize(); }, done: () => gov?.apply(gov.state) }, opts)
      .then((report) => { telemetry?.bench({ source: 'console', kind: 'report', report }); return report; });
  },
  // BF.watch(): samples every 10 s while you play (fps, CPU per stage, GPU per pass, heap, what the world has gathered);
  // BF.watch.stop() ends it and copies the samples
  watch: Object.assign((opts) => {
    if (window.BF.watch.last?.running) return 'already watching: BF.watch.stop() first';
    const w = runWatch({ G, renderer, gov, fx, map, profile, quality: autoSummary }, opts);
    window.BF.watch.last = { ...w, running: true };
    return 'watching: play on, then BF.watch.stop()';
  }, { stop() { const w = window.BF.watch.last; if (!w?.running) return 'not watching'; w.running = false; return w.stop(); } }),
  // taa(on, upscale): temporal anti-aliasing (renderer.taaJitter / taaResolve) whatever the setting, rendering
  // 1 / upscale a side of the output; taa() hands it back to Settings > Post effects
  turnDraw: TURN_DRAW,   // the drawn turn of others' soldiers (updateRemote): { k, yaw, pitch }; yaw: 1e9 draws them as before
  // the next drawn frame of the 3D view alone (no HUD), at the render size, as a Blob: tools/splash's share image
  // (read right after it's drawn, before it's composited; the frame fills the canvas's lower left renderer.ow x oh - the
  // targets are kept at the top step's size - so that part, at that size)
  grab(type = 'image/png', q = 0.95) {
    return new Promise((done) => { G.captureNext = () => { const { ow: w, oh: h } = renderer; createImageBitmap(canvas, 0, canvas.height - h, w, h).then((bm) => { const c = new OffscreenCanvas(w, h); c.getContext('2d').drawImage(bm, 0, 0); return c.convertToBlob({ type, quality: q }); }).then(done); }; });
  },
  // the WebGL context lost now and given back after ms (glLoss: rebuilt in place); ms < 0 never gives it back
  loseContext(ms = 1000) { const x = renderer?.gl.getExtension('WEBGL_lose_context'); if (!x) return 'no WEBGL_lose_context'; x.loseContext(); if (ms >= 0) setTimeout(() => x.restoreContext(), ms); return 'lost'; },
  taa(on, upscale = 1) { if (on === undefined) { renderer.taaDev = false; renderer.applyQuality(); return 'TAA as set'; } renderer.taaDev = true; renderer.taa = !!on; renderer.upscale = upscale; renderer.resize(true); return { render: [renderer.w, renderer.h], output: [renderer.ow, renderer.oh] }; },
  bench(opts) { return benchViewsHere(opts).then((rows) => { telemetry?.bench({ source: 'console', kind: 'views', ...benchContext(), views: rows }); return rows; }); },
  // BF.benchSteps(): what each of this device's GPU steps costs (quality-steps.js), and the steps that buy nothing
  benchSteps(opts) { return benchStepsHere(opts).then((r) => { telemetry?.bench({ source: 'console', kind: 'steps', ...benchContext(), steps: r }); return r; }); }, G, net, input, hud, birds, chars: { get CHARS() { return CHARS; }, charRigs, charState, charFrame }, get renderer() { return renderer; }, get map() { return map; }, get fx() { return fx; }, get decals() { return decals; }, previewDeath(killer = -1) { G.killer = killer; onSelfDeath(); G.deathPreview = 4.5 + DEATH_EXTRA; },
  // bomb: strike mode's stand-in bomb run (docs/strike-plan.md, phase 1; the match commander only): a stick on target
  // `target` (its index), or { x, z, yaw } a point; down: the bomber is lost after it. BF.bomb() hits the nearest standing target
  bomb(o = {}) { net.sendCmd({ cmd: 'bomb', ...(typeof o === 'number' ? { target: o } : o) }); },
  // previewHit: what a hit taken from `deg` degrees off the view (0 in front, 90 the right) looks like - the view kick
  // and the damage arc - and a hit marker as if we'd dealt it (visual only)
  previewHit(dmg = 25, blast = false, deg = 0) { const y = (G.camYawPrev ?? input.yaw) - deg * Math.PI / 180, tx = Math.sin(y), tz = Math.cos(y); viewKick(tx, tz, dmg, blast, !!G.predVeh); hud.damageFrom(Math.atan2(tx, tz), dmg, blast); hud.hitmarker(false, dmg >= 100, blast, dmg); G.damageFx = Math.min(1, G.damageFx + Math.max(0.45, dmg / 50)); },
  // refinery: false hides the desert maps' refinery; refineryAt(): where it stands and how far
  // rocket: false hides the desert maps' launch site; rocketT = s draws its rocket that long after release (negative: from ignition); launchRocket(delay) launches it now; rocketAt(): where it stands
  // wreck: false hides the crashed airliner; wreckAt(): where it lies and how far
  // turbines: false hides the wind farms; farmAt(): how many and the nearest
  // telescope: false hides the alpine maps' radio telescope; telescopeT = s points it as at that moment; telescopeAt()
  // freighter: false hides the archipelago's freighter run aground; freighterAt()
  // airship: false hides it; airshipT = s draws it as at that moment; airshipAt(): where it is now
  // railway: false hides the viaduct and its train; trainT = s draws the train as at that moment; railwayAt()
  // port: false hides the archipelago's container port; portT = s works its cranes as at that moment; portAt()
  // skijump: false hides the alpine winter maps' ski jump; skijumpAt()
  // lighthouse: false puts the lighthouses out; lighthouseT = s turns their beams as at that moment
  // nightwar: false stops the night war behind the lines (searchlights, tracer); nightwarT = s sweeps the lights as at that moment
  // airDown(team): team's next sortie flies and loses its wingman to the flak (where the clock allows) -> when it's hit
  airDown(team = 0) {
    const W = air.W; if (!W) return 'no air war on this map';
    const t = window.BF?.airwarT ?? (G.renderTick ?? net.serverTick?.() ?? 0) / TICK_RATE, g = (x, z) => drawnGround(map, x, z, W.mean);
    for (let n = Math.floor((t - team * AIRWAR.every / 2) / AIRWAR.every); n < 1e9; n++) {
      const D = downing(W, team, n, g);
      if (!D || D.tHit < t) continue;
      pulse.d.set('3:' + team + ':' + n, true); air.down.set(team + ':' + n, D);
      return { sortie: n, hitAt: +D.tHit.toFixed(1), inSecs: +(D.tHit - t).toFixed(1), hit: [D.x, D.y, D.z].map(Math.round), crash: D.crash.map(Math.round) };
    }
  },
  // momentum(l): the war past the edge as with team 0 that far ahead on tickets (-1..1; null: the real score)
  momentum(l = null) { pulse.force = l; pulse.d.clear(); return l === null ? 'following the score' : `team 0 ${l > 0 ? 'ahead' : 'behind'} by ${Math.abs(l)} of the start tickets`; },
  // flypast(team, skip): the winner's flypast now, as at a round's end (skip: that many seconds into it); flypastAt()
  flypast(team = 0, skip = 0) { startFlypast(team); if (flypast.t0 === null) return 'no HQs on this map'; flypast.t0 = G.time - skip; return { y: Math.round(flypast.y), z: Math.round(flypast.z), from: Math.round(flypast.side * flypast.L), secs: Math.round(2 * flypast.L / FLY.speed) }; },
  flypastAt() { const F = flypast; return F.t0 === null ? 'none' : { x: Math.round(F.side * (F.L - (G.time - F.t0) * FLY.speed)), y: Math.round(F.y), z: Math.round(F.z) }; },
  // warships: false stops the archipelago's naval duel; warshipsT = s plays it as at that moment; warshipsAt()
  warshipsAt() { const Cs = navy.C; if (!Cs) return 'no warships on this map'; const e = G.camEye || [0, 0, 0], t = window.BF?.warshipsT ?? (G.renderTick ?? net.serverTick?.() ?? 0) / TICK_RATE; return Cs.map((C) => C && [0, 1].map((i) => { const o = shipAt(C, i, t, {}); return { team: C.team, x: Math.round(o.x), z: Math.round(o.z), dist: Math.round(Math.hypot(o.x - e[0], o.z - e[2])) }; })); },
  // flares: false stops the night's illumination flares; flaresT = s puts them up as at that moment
  // medevac: false hides the field hospitals and their helicopters; medevacT = s flies them as at that moment; medevacGo =
  // true flies every slot (else as often as the side's losses call for); medevacAt() is where each is and where it stands
  medevacAt() { const e = G.camEye || [0, 0, 0]; return med.S.map((S, i) => S && { team: S.team, pad: { x: Math.round(S.pad.x), y: Math.round(S.pad.y), z: Math.round(S.pad.z) }, lz: { x: Math.round(S.lz.x), y: Math.round(S.lz.y), z: Math.round(S.lz.z) }, heli: { x: Math.round(med.o[i].x), y: Math.round(med.o[i].y), z: Math.round(med.o[i].z), stage: med.o[i].stage }, lost: medLost(S.team), rate: +medevacRate(medLost(S.team), G.startTickets).toFixed(2), sortie: Math.round(sortieTime(S)), dist: Math.round(Math.hypot(S.lz.x - e[0], S.lz.z - e[2])) }); },
  // supply: false stops the supply columns; supplyT = s plays them as at that moment; supplyGo = true brings up every
  // column; supplyAt() is where each side's dump is and its column now
  supplyAt() { const e = G.camEye || [0, 0, 0], t = window.BF?.supplyT ?? (G.renderTick ?? net.serverTick?.() ?? 0) / TICK_RATE; return sup.S.map((S) => { if (!S) return null; const n = Math.floor((t - S.team * SUPPLY.every / 2) / SUPPLY.every), tau = t - columnStart(S.team, n), o = truckAt(S, 0, tau, {}); return { team: S.team, dump: [Math.round(S.dump.x), Math.round(S.dump.z)], dist: Math.round(Math.hypot(S.dump.x - e[0], S.dump.z - e[2])), n, tau: Math.round(tau), column: Math.round(columnTime(S)), lead: o && { x: Math.round(o.x), z: Math.round(o.z), stage: o.stage } }; }); },
  // mlrs: false stops the rocket artillery; mlrsT = s plays it as at that moment; mlrsGo = true fires every salvo (else
  // as the score has it); mlrsAt() is where each side's launchers stand and its next salvo
  mlrsAt() { const e = G.camEye || [0, 0, 0], t = window.BF?.mlrsT ?? (G.renderTick ?? net.serverTick?.() ?? 0) / TICK_RATE; return rkt.S.map((S) => S && { team: S.team, x: Math.round(S.x), z: Math.round(S.z), dist: Math.round(Math.hypot(S.x - e[0], S.z - e[2])), next: Math.round(MLRS.every - ((t - S.team * MLRS.every / 2) % MLRS.every + MLRS.every) % MLRS.every) }); },
  // landing: false stops the archipelago's amphibious landings; landingT = s plays them as at that moment; landingGo =
  // true sends every wave (else as the score has it); landingAt() is where each side lands and its wave under way
  landingAt() { const e = G.camEye || [0, 0, 0], t = window.BF?.landingT ?? (G.renderTick ?? net.serverTick?.() ?? 0) / TICK_RATE; return surf.S.map((S) => { if (!S) return null; const n = Math.floor((t - S.team * LANDING.every / 2) / LANDING.every), tau = t - waveStart(S.team, n), o = craftAt(S, 1, tau, {}); return { team: S.team, island: [Math.round(S.cx), Math.round(S.cz)], beach: [Math.round(S.boats[1].bx), Math.round(S.boats[1].z)], dist: Math.round(Math.hypot(S.boats[1].bx - e[0], S.boats[1].z - e[2])), n, tau: Math.round(tau), wave: Math.round(waveTime(S)), craft: o && { x: Math.round(o.x), stage: o.stage } }; }); },
  // paradrop: false stops the paradrop raids; paradropT = s plays them as at that moment; paradropGo = true flies every
  // slot (else as the score has it); paradropAt() is the raids under way
  // avalanche: false stops the alpine winter maps' avalanches; avalancheT = s plays them as at that moment; avalancheAt()
  // is the slopes they run down and the one under way
  avalancheAt() { if (!aval.S.length) return 'no avalanches on this map'; const t = window.BF?.avalancheT ?? (G.renderTick ?? net.serverTick?.() ?? 0) / TICK_RATE, n = Math.floor(t / AVALANCHE.every), S = siteOf(aval.S, n, map.seed ?? 0), o = avalancheAt(S, t - avalancheStart(n), {}); return { slopes: aval.S.map((q) => ({ top: q.pts[0].map(Math.round), foot: q.pts[q.pts.length - 1].map(Math.round), L: Math.round(q.L), drop: Math.round(q.drop) })), now: aval.S.indexOf(S), tau: Math.round(t - avalancheStart(n)), stage: o.stage, next: Math.round(avalancheStart(n + 1) - t) }; },
  // seaconvoy: false hides the convoy at sea; seaconvoyT = s plays it as at that moment; seaconvoyGo = true lets the
  // enemy attack every pass (from the next: a pass's outcome is decided once); seaconvoyAt() is where it is and how it goes
  seaconvoyAt() { const L = sea.L; if (!L) return 'no convoy at sea on this map'; const t = window.BF?.seaconvoyT ?? (G.renderTick ?? net.serverTick?.() ?? 0) / TICK_RATE, n = Math.floor(t / SEACONVOY.every), tau = t - passStart(n), P = n === sea.n ? sea.P : passPlan(L, n, () => false), o = shipOf(L, P, 1, tau, {}); return { lane: Math.round(L.z), pass: n, side: P.team, tau: Math.round(tau), middle: o && Math.round(o.x), hit: P.hit && { ship: P.hit.ship, at: Math.round(P.hit.tau), x: Math.round(P.hit.x) } }; },
  // dogfight: false hides the dogfight over the edge; dogfightT = s plays it as at that moment; dogfightGo = true lets
  // either side have its kill; dogfightAt() is where it is and how it ends
  dogfightAt() { const F = dog.F; if (!F) return 'no dogfight on this map'; const t = window.BF?.dogfightT ?? (G.renderTick ?? net.serverTick?.() ?? 0) / TICK_RATE, n = Math.floor(t / DOGFIGHT.every), P = fightPlan(F, n), K = n === dog.n ? dog.K : null, e = G.camEye || [0, 0, 0]; return { slot: n, tau: Math.round(t - fightStart(n)), site: { x: Math.round(P.S.cx), y: Math.round(P.S.cy), z: Math.round(P.S.cz) }, firstBehind: P.a, kill: K && { victim: K.victim, hitAt: Math.round(DOGFIGHT.entry + K.uHit), crashAt: Math.round(DOGFIGHT.entry + K.uCrash), crash: K.crash.map(Math.round) }, dist: Math.round(Math.hypot(P.S.cx - e[0], P.S.cz - e[2])) }; },
  // clash: false hides the tank clash on the front; clashT = s plays it as at that moment; clashGo = true has both sides
  // press every bout; clashAt() is where it is and how the bout stands
  clashAt() { const Q = clash.Q; if (!Q) return 'no tank clash on this map'; const t = window.BF?.clashT ?? (G.renderTick ?? net.serverTick?.() ?? 0) / TICK_RATE, b = Math.floor(t / ARMOUR.every), tau = t - b * ARMOUR.every, P = clashPlan(b); return { x: Math.round(Q.x), z: Math.round(Q.z), bout: b, tau: Math.round(tau), shots: P.shots.filter((s) => s.t <= tau).length, of: P.shots.length, out: P.dead.map((d) => d.filter((x) => x <= tau).length), dist: Math.round(Math.hypot(Q.x - (G.camEye || [0, 0, 0])[0], Q.z - (G.camEye || [0, 0, 0])[2])) }; },
  // village: false hides the burning village on the front; villageT = s plays it as at that moment; villageGo = true sends
  // every salvo; villageAt() is where it stands, what burns and when the next salvo lands
  villageAt() { const Q = vil.Q; if (!Q) return 'no village on this map'; const t = window.BF?.villageT ?? (G.renderTick ?? net.serverTick?.() ?? 0) / TICK_RATE, k = Math.floor((t - 2) / VILLAGE.every) + 1; return { x: Math.round(Q.x), y: Math.round(Q.y), z: Math.round(Q.z), houses: Q.houses.length, burning: Q.houses.map((H, i) => [i, +(vil.fire[i] || 0).toFixed(2)]).filter((q) => q[1] > 0), dist: Math.round(Math.hypot(Q.x - (G.camEye || [0, 0, 0])[0], Q.z - (G.camEye || [0, 0, 0])[2])), next: Math.round(k * VILLAGE.every + 2 - t), from: k % 2 }; },
  // kites: false hides the observation balloons; kitesT = s plays them as at that moment; kitesGo = true has the enemy
  // strike every slot; kitesAt() is where each flies and what's happening to it
  kitesAt() { const t = window.BF?.kitesT ?? (G.renderTick ?? net.serverTick?.() ?? 0) / TICK_RATE; return kite.S.map((S) => { if (!S) return null; const n = Math.floor((t - S.team * KITE.every / 2) / KITE.every), tau = t - kiteStart(S.team, n), o = kiteAt(S, tau, !!(window.BF?.kitesGo || goesOn(11, 1 - S.team, n)), {}); return { team: S.team, winch: { x: Math.round(S.winch.x), y: Math.round(S.winch.y), z: Math.round(S.winch.z) }, balloon: { x: Math.round(o.x), y: Math.round(o.y), z: Math.round(o.z) }, tau: Math.round(tau), burning: o.burn >= 0, hitAt: Math.round(kiteStart(S.team, n) + KITE.at) }; }); },
  // bombers: false stops the bomber raids; bombersT = s plays them as at that moment; bombersGo = true sends every slot;
  // bombersAt() is each side's raid under way: its line, height, where its bombs land and when
  bombersAt() { const F = bmb.F; if (!F) return 'no raids on this map'; const t = window.BF?.bombersT ?? (G.renderTick ?? net.serverTick?.() ?? 0) / TICK_RATE; return [0, 1].map((team) => { const n = Math.floor((t - team * BOMBERS.every / 2) / BOMBERS.every), R = bomberRaid(F, team, n); return R && { team, n, s: Math.round(t - R.t0), z: Math.round(R.z), y: Math.round(R.y), hits: [Math.round(R.hits[0][0]), Math.round(R.hits[R.hits.length - 1][0])], firstHit: +R.hits[0][3].toFixed(1), next: Math.round(R.t0 + BOMBERS.every - t) }; }); },
  paradropAt() { const F = drop.F; if (!F) return 'no raids on this map'; const t = window.BF?.paradropT ?? (G.renderTick ?? net.serverTick?.() ?? 0) / TICK_RATE; return [0, 1].map((team) => { const n = Math.floor((t - team * PARADROP.every / 2) / PARADROP.every), R = paraRaid(F, team, n); return R && { team, n, s: Math.round(t - R.t0), z: Math.round(R.z), y: Math.round(R.y), land: [Math.round(R.land[0][0]), Math.round(R.land[R.land.length - 1][0])], end: Math.round(R.end), next: Math.round(R.t0 + PARADROP.every - t) }; }); },
  // convoy: false hides the destroyed convoy (its wrecks, fires and cook-offs); BF.convoyAt() is where it lies
  convoyAt() { const Q = convoy.Q, e = G.camEye || [0, 0, 0]; return Q && { team: Q.team, x: Math.round(Q.x), z: Math.round(Q.z), cars: Q.cars.length, dist: Math.round(Math.hypot(Q.x - e[0], Q.z - e[2])), first: { x: Math.round(Q.cars[0].x), y: Math.round(Q.cars[0].y), z: Math.round(Q.cars[0].z) } }; },
  // airwar: false stops the air war; airwarT = s flies it as at that moment; airwarAt()
  airwarAt() { const W = air.W; if (!W) return 'no air war'; const t = window.BF?.airwarT ?? (G.renderTick ?? net.serverTick?.() ?? 0) / TICK_RATE; return [0, 1].map((team) => { const o = jetAt(W, team, 0, t, {}); return o ? { team, x: Math.round(o.x), y: Math.round(o.y), z: Math.round(o.z), over: o.over } : null; }); },
  // artillery: false stops the artillery duel; artilleryT = s plays it as at that moment; artilleryAt()
  artilleryAt() { const e = G.camEye || [0, 0, 0]; return arty.A.map((A) => A ? { team: A.team, x: Math.round(A.x), y: Math.round(A.y), z: Math.round(A.z), dist: Math.round(Math.hypot(A.x - e[0], A.z - e[2])) } : null); },
  // balloons: false hides the alpine summer maps' hot-air balloons; balloonsT = s flies them as at that moment; balloonsAt()
  balloonsAt() { const e = G.camEye || [0, 0, 0], t = window.BF?.balloonsT ?? (G.renderTick ?? net.serverTick?.() ?? 0) / TICK_RATE; return balloons.F.map((F) => { const o = balloonAt(F, t, {}); return o ? { x: Math.round(o.x), y: Math.round(o.y), z: Math.round(o.z), dist: Math.round(Math.hypot(o.x - e[0], o.y - e[1], o.z - e[2])) } : 'landed'; }); },
  // waterfall: false hides the alpine summer maps' waterfall; waterfallAt()
  waterfallAt() { const Q = falls.Q; if (!Q) return 'no waterfall on this map'; const e = G.camEye || [0, 0, 0], a = Q.pts[0]; return { lip: a.map(Math.round), foot: Q.foot.map(Math.round), drop: Math.round(Q.drop), dist: Math.round(Math.hypot(a[0] - e[0], a[2] - e[2])) }; },
  // regatta: false hides the archipelago's regatta; regattaT = s sails it as at that moment; regattaAt()
  regattaAt() { const Q = regatta.Q; if (!Q) return 'no regatta on this map'; const e = G.camEye || [0, 0, 0], t = window.BF?.regattaT ?? (G.renderTick ?? net.serverTick?.() ?? 0) / TICK_RATE; return Q.yachts.map((y, i) => { const o = yachtAt(Q, i, t, {}); return { x: Math.round(o.x), z: Math.round(o.z), dist: Math.round(Math.hypot(o.x - e[0], o.z - e[2])) }; }); },
  // chairlift: false hides the alpine winter maps' chairlift; chairliftT = s runs its chairs as at that moment; chairliftAt()
  chairliftAt() { const L = lift.L; if (!L) return 'no chairlift on this map'; const e = G.camEye || [0, 0, 0], a = L.pts[0], b = L.pts[L.pts.length - 1]; return { from: [a.x, a.g, a.z].map(Math.round), to: [b.x, b.g, b.z].map(Math.round), towers: L.pts.length - 2, dist: Math.round(Math.hypot(a.x - e[0], a.z - e[2])) }; },
  // excavator: false hides the desert maps' bucket-wheel excavator; excavatorT = s poses it as at that moment; excavatorAt()
  excavatorAt() { const Q = digger.Q; if (!Q) return 'no excavator on this map'; const e = G.camEye || [0, 0, 0]; return { x: Q.x, y: Math.round(Q.y), z: Q.z, yaw: +Q.yaw.toFixed(2), dist: Math.round(Math.hypot(Q.x - e[0], Q.z - e[2])) }; },
  // oilrig: false hides the archipelago's offshore oil platform; oilrigAt()
  oilrigAt() { const Q = oilrig.Q; if (!Q) return 'no oil platform on this map'; const e = G.camEye || [0, 0, 0]; return { x: Q.x, z: Q.z, flare: Q.flare.map(Math.round), dist: Math.round(Math.hypot(Q.x - e[0], Q.z - e[2])) }; },
  // plumes: false stops the fires' smoke on the horizon; plumesAt()
  plumesAt() { const e = G.camEye || [0, 0, 0]; return horizon.list.length ? horizon.list.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y), z: Math.round(p.z), k: +p.k.toFixed(2), dist: Math.round(Math.hypot(p.x - e[0], p.z - e[2])) })) : 'no plumes on this map'; },
  // gliders: false hides the alpine summer maps' paragliders; glidersT = s flies them as at that moment; glidersAt()
  glidersAt() { const e = G.camEye || [0, 0, 0]; return gliders.F.map((F) => { const o = gliderAt(F, window.BF?.glidersT ?? (G.renderTick ?? net.serverTick?.() ?? 0) / TICK_RATE, {}); return { x: Math.round(o.x), y: Math.round(o.y), z: Math.round(o.z), dist: Math.round(Math.hypot(o.x - e[0], o.y - e[1], o.z - e[2])) }; }); },
  // castle: false hides the countryside maps' castle; castleAt()
  castleAt() { const Q = castle.Q; if (!Q) return 'no castle on this map'; const e = G.camEye || [0, 0, 0]; return { x: Q.x, y: Math.round(Q.y), z: Q.z, base: Math.round(Q.y - Q.foot), dist: Math.round(Math.hypot(Q.x - e[0], Q.z - e[2])) }; },
  // solar: false hides the desert maps' solar power tower and its field; solarAt()
  solarAt() { const Q = solar.Q; if (!Q) return 'no solar tower on this map'; const e = G.camEye || [0, 0, 0]; return { x: Q.x, y: Math.round(Q.y), z: Q.z, mirrors: Q.mirrors.length / 3, dist: Math.round(Math.hypot(Q.x - e[0], Q.z - e[2])) }; },
  skijumpAt() { const Q = jump.Q; if (!Q) return 'no ski jump on this map'; const e = G.camEye || [0, 0, 0]; return { x: Math.round(Q.x), y: Math.round(Q.y), z: Math.round(Q.z), tower: Math.round(Q.y - Q.gt), dist: Math.round(Math.hypot(Q.x - e[0], Q.z - e[2])) }; },
  portAt() { const Q = port.Q; if (!Q) return 'no port on this map'; const e = G.camEye || [0, 0, 0]; return { x: Q.x, side: Q.side, containers: Q.stacks.length + Q.deck.length, dist: Math.round(Math.hypot(Q.x - e[0], e[2])) }; },
  railwayAt() { const Q = rail.Q; if (!Q) return 'no railway on this map'; const T = trainAt((G.renderTick ?? 0) / TICK_RATE, map.seed ?? 0); return { x: Q.x, y: Math.round(Q.y), train: T ? { z: Math.round(T.z), dir: T.dir } : 'gone' }; },
  airshipAt() { const C = airship.C; if (!C) return 'no airship on this map'; const o = airship.o, e = G.camEye || [0, 0, 0]; return { x: Math.round(o.x), y: Math.round(o.y), z: Math.round(o.z), lap: Math.round(C.T), dist: Math.round(Math.hypot(o.x - e[0], o.z - e[2])) }; },
  freighterAt() { const Q = wreckShip.Q; if (!Q) return 'no freighter on this map'; const e = G.camEye || [0, 0, 0]; return { x: Math.round(Q.x), z: Math.round(Q.z), dist: Math.round(Math.hypot(Q.x - e[0], Q.z - e[2])) }; },
  telescopeAt() { const S = scope.S; if (!S) return 'no telescope on this map'; const e = G.camEye || [0, 0, 0]; return { x: S.x, y: Math.round(S.y), z: S.z, dist: Math.round(Math.hypot(S.x - e[0], S.z - e[2])) }; },
  farmAt() { if (!farm.list.length) return 'no wind farm on this map'; const e = G.camEye || [0, 0, 0], n = farm.list.reduce((a, t) => (Math.hypot(t.x - e[0], t.z - e[2]) < Math.hypot(a.x - e[0], a.z - e[2]) ? t : a)); return { count: farm.list.length, nearest: { x: n.x, y: Math.round(n.y), z: n.z, sea: n.sea }, dist: Math.round(Math.hypot(n.x - e[0], n.z - e[2])) }; },
  wreckAt() { const W = map.wreck; if (!W) return 'no wreck on this map'; const e = G.camEye || [0, 0, 0], x = W.x + W.c * 28, z = W.z - W.s * 28; return { x: Math.round(x), z: Math.round(z), yaw: W.yaw, dist: Math.round(Math.hypot(x - e[0], z - e[2])) }; },
  rocketAt() { const Q = rocket.Q; if (!Q) return 'no launch site on this map'; const e = G.camEye || [0, 0, 0]; return { x: Q.x, z: Q.z, dist: Math.round(Math.hypot(Q.x - e[0], Q.z - e[2])), t: rocket.t0 === null ? null : G.time - rocket.t0 }; },
  launchRocket(delay = 0) { if (!rocket.Q) return 'no launch site on this map'; rocket.t0 = null; launchRocket(delay); return `ignition in ${delay} s, lift-off ${ROCKET.hold} s after`; },
  refineryAt() { const Q = refinery.Q; if (!Q) return 'no refinery on this map'; const e = G.camEye || [0, 0, 0]; return { x: Q.x, z: Q.z, dist: Math.round(Math.hypot(Q.x - e[0], Q.z - e[2])) }; },
  // plant: false hides the countryside maps' power station (plantSteam: false its plumes); plantAt(): where it stands and how far
  plantAt() { const P = plant.P; if (!P) return 'no power station on this map'; const e = G.camEye || [0, 0, 0]; return { x: P.x, z: P.z, dist: Math.round(Math.hypot(P.x - e[0], P.z - e[2])) }; },
  // dam: false hides the alpine maps' dam; damAt(): where it stands and how far
  damAt() { const D = dam.D; if (!D) return 'no dam on this map'; const e = G.camEye || [0, 0, 0]; return { x: D.x, z: D.deepZ, crest: Math.round(D.crest), height: Math.round(D.crest - D.floor), length: D.zR - D.zL, dist: Math.round(Math.hypot(D.x - e[0], D.deepZ - e[2])) }; },
  // carrier: false hides the archipelago's carriers; carrierT: s, draws them (and their jets) at that moment; carrierAt(i): where carrier i (0, 1) is now and how far
  carrierAt(i = 0) { const C = carriers.list[i]?.C; if (!C) return 'no carrier on this map'; const o = carrierAt(C, BF.carrierT ?? (G.renderTick ?? 0) / TICK_RATE, {}); const e = G.camEye || [0, 0, 0]; return { x: Math.round(o.x), z: Math.round(o.z), yaw: +o.yaw.toFixed(2), dist: Math.round(Math.hypot(o.x - e[0], o.z - e[2])) }; },
  // passPlane: the transport plane's pass flown again now for a side (visual only: nobody can jump from it); at: s already flown
  smokeAt(x, z) { if (!map) return 'no game'; G.smokes.push({ x, y: map.heightAt(x, z), z, tick: G.renderTick ?? net.serverTick() }); return 'popped'; },   // (dev: a smoke grenade's screen there, drawn here only - smokeScreens)
  passPlane(team = 0, at = 0) { if (!G.passes) return 'no game'; G.passes[team] = { tick0: (G.renderTick ?? net.serverTick()) - at * TICK_RATE }; const P = passAt(team, (G.renderTick ?? 0))?.P; return P ? `${P.dur.toFixed(0)} s, the ramp open ${P.drop[0].toFixed(1)}-${P.drop[1].toFixed(1)} s, ${P.alt.toFixed(0)} m up` : 'no path'; },
  previewMast(i = 0, dir = 3) { const t = map.towers[i]; if (!t) return 'no mast'; t.anim = { dir, t0: G.time, preview: true }; audio.mastSnap([t.x, t.y + 2, t.z]); return `falling for ${TOWER.fall} s`; } };   // previewDeath: play the death cam locally; previewMast: play a mast's fall and collapse (visual only)
