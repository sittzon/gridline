# Toward a AAA feel: the plan

What Gridline still lacks next to a big-studio shooter is mostly content, progression and polish, not engine work. This plan puts that work into stages. Each stage stands on its own and ships on its own. They are ordered by how much "feel" a player gets per hour of work, and **feel and juice comes first**.

The invariants in `CLAUDE.md` still hold throughout. Anything that changes movement or physics goes in `shared/`. A wire change bumps `PROTOCOL_VERSION`. Performance must not regress on phones. The project keeps zero npm dependencies (asset files are not dependencies).

---

## Stage 1: Feel and juice

### 1a. Sound effects (started first)

**Where it stands.** Every sound is synthesised in `public/js/audio.js` on `AudioCore`, and checked in the sound lab (`npm run sound-lab`). The listener's notes (`tools/sound/out/notes.json`) rate most scenes 3 of 5. These are the weakest:

| Scene | Rating | Note |
|---|---|---|
| flag-tones | 1 | revert to baseline |
| hurt | 2 | revert to baseline |
| splash | 2 | |
| reload | 3 | clunky, odd thump in the middle |
| launcher-local | 3 | needs a real kick in the chest |
| cannon-local | 3 | odd ending |
| mast-fall-200m | 3 | chime still at the end, an "alien" effect at 3-4 s |

Rifle shots, footsteps on each surface, bullet impacts and vehicle engines carry the most moment-to-moment feel. Synthesis gets them to "fine". Recorded or generated sources sound more real.

**Approach: hybrid, sample layers over the synth.**
- Generate short source sounds offline with a local text-to-audio model, through an MCP server: Audio Studio MCP (Stable Audio 3, Apple Silicon). This is a dev-time tool only, like Blender. Commit the outputs. The game never calls it.
- Keep the synth. A sample is a **layer** (transient, body or tail) mixed into the existing chain, so the distance filtering, `muffle`, underwater handling, voice limit and indoor reverb all still apply. Until the samples load, or if they fail to load, the synth plays alone as it does today.
- Make each sound from 3-6 variations, picked at random with small pitch and gain jitter, so repeated shots and footsteps don't machine-gun.
- Asset pipeline:
  - `public/sounds/<id>_<n>.ogg` (Opus or Vorbis, mono, 48 kHz, normalized to a per-category LUFS target with `tools/sound/analyze.js` and ffmpeg) plus `public/sounds/sounds.json` (ids, variations, gain, category). The JSON sidecars that record prompt and seed are kept under `tools/sound/sources/` so any sound can be regenerated.
  - Serve them lazily like the models: add `/sounds/` to `STATIC_SW.lazy` in `server/static-files.js`, fetch after the world is up, and `decodeAudioData` off the critical path. Budget: under 1.5 MB total, and phones get the same files.
- Check every change in the sound lab against a kept baseline, as now. The scenes render through `audio.js`, so they pick up the samples once the lab loads `sounds.json`.

**Order of work.**
1. ~~Infrastructure~~ **done**: `SampleBank` (`fieldkit/audio/samples.js`), `AudioCore.useSamples` / `_sample` / `_hasSample`, the manifest `public/sounds/sounds.json` (empty), lazy caching of `/sounds/`, loading in `main.js` (`BF.samples`, `?samples=0`) and in the sound lab (`?samples=0` to compare). No audible change yet.
2. **Done (second pass, from the listener's notes of 2026-11-28):** recordings layered over (or in place of) the synth in 24 scenes: rifle (takes made close, at ~80 m and a few hundred metres, blended by distance; someone else's MG plays them slower), launcher, cannon (and the breech going home after the loader), knife, breech, grenade, vehicle explosion, crumble, mast groan / snap / crash (the synthesised sub thump and long rumble kept), thunder, bullet impacts per surface (`impact`'s `bullet` flag), doors, glass, splash, hurt, hit markers (a tick, a helmet ping, a body falling), flag tones (a horn call rising or falling), reload (unchanged, rated 4). 117 files, ~1.1 MB of Opus. Fixes beside the files: distant shots had sounded like explosions because the distance low-pass took everything over 2 kHz at 150 m (700 Hz at 400 m) and the reverb send boomed: `_chain`'s `air` keeps recordings made at a distance from being dulled twice; the "droplets" after a burst were the synthesised cases' pings (6-8 kHz tones), and the recorded cases rang the same way, so cases are gone. Levels: each within ~2.5 dB of the synth it replaces, louder where the notes said weak (impacts +6, splash +4, hurt +2). Third pass (the listener's next notes): mast fall and storm 5, launcher, MG, cannon, breech, door, glass and splash 4. The grenade went back to the synth ("better before"); the flag calls are low brass and timpani now, a resolute call rising and a dark one falling, ~3 dB louder (the horns were "weak, a bit too joyful"); the knife has new takes (a slash into a heavy stab); someone else's rifle keeps its close recording out to ~110 m (40 m was "a little too distant"). Still at 3 with no note: rifle at 150 / 400 m, MG at 100 m, vehicle explosion, crumble, thunder, impacts, hit markers, hurt. Fourth pass (notes on the third): the knife is back to the second pass's takes ("better before"); the flag calls ("too bombastic, should be subtle") are synthesised again, but as two soft felt-mallet notes low and dry, up a fourth won and down a minor third lost, about as loud as the first synth's (Stable Audio's mallet takes had no clear two notes); the boat's engine ("too similar to tank and jeep") has its own voice: even, buzzy V6 pulses instead of the jeep's diesel, little sub, the lower unit's gear whine, the exhaust bubbling through the prop at low speed and the hull slapping the swell.
3. Highest-traffic sounds: rifle shot (mechanical transient plus body layer, distance tails kept synthesised), footsteps per surface (`SURFACE`: dirt, grass, stone, wood, snow, sand, water), bullet impacts per material, grenade and launcher (sub-bass "kick" layer).
4. Vehicles and world: tank tracks and clank, helicopter blade slap, boat hull, door creaks, glass, debris crumble, fire.
5. Voice callouts (Stage 1c) are a separate pass, since they need speech, which the model doesn't make.

**Licence note.** Stable Audio 3 outputs fall under the Stability AI Community License: free commercial use below US$1M annual revenue, a paid licence above it. Record the model and licence in `public/sounds/sounds.json`.

### 1b. Hit and kill feedback
Directional hit markers by damage type, a distinct headshot tick, a kill-confirm sound, more death animations (`build_characters.py` clips) chosen by hit direction and weapon, blood or impact decals per material, and a stronger camera kick on taking damage, scaled by damage.

**First pass, done** (client side, plus the weapon in `E.HIT`'s flags, protocol 94; "Hit feedback" in `main.js`, `BF.previewHit(dmg, blast, deg)` to see it):
- **Falls by direction, stance and weapon:** a soldier killed goes down away from what killed them (`deathFall`, set on `E.KILL`; the clips by index in `DEATHS`, `characters.js`): shot from in front, backwards (`death`); from behind, onto the face (`death_fwd`); from the right, down on the left side (`death_side`); from the left, down on the right (`death_side_r`, the left one mirrored: `mirror_pose` in `build_characters.py`). A blast within 6 m in front lifts them and throws them about a metre back (`death_blast`, 48 frames); crouched, they fold forward over their knees (`death_crouch`); lying down, they jolt and go limp where they lie (`death_prone`). A blast's own point counts when one went off within 12 m in the last half second, else the killer's position. The old pick by id is the fallback. A clip plays in 0.95 s per 40 frames. From the listener's notes (model lab, 2026-11-28): every fall lands hard - `settle` accelerates the body to the ground like a fall (it had eased in and slowed into it) and jolts on impact; `death_side` sinks at the knees before it topples (tipping from standing height had swung the feet up); `death_fwd` keeps its legs together at the end. Riders' arms hang by their sides (`SIT_ARM`) and a driver's reach to the wheel (`DRIVE_ARM`; in play the IK puts the hands on the rim).
- **View kick on taking damage:** a damped spring on the camera alone (`viewKick` / `stepKick`): the head goes back from a hit in front and turns away from one at the side, ~0.5° for 10 hp, ~1.3° for a rifle's 25, ~3.6° for a blast, at 40% in a vehicle. Aim and prediction never see it.
- **Damage arcs by type:** thicker the more a hit did; a blast's are wider, last longer and are orange-hot.
- **Hit markers by damage and weapon:** they pop out bigger the more the hit did and settle back in a tenth of a second; a blast's are heavier (`#hitmarker.blast`). The headshot ping and the kill sounds were already there.

- **Blood** (decal kinds 2 and 3 in the existing decal pass, `DECAL_FS`): a bullet or blade hitting a soldier leaves a spatter on any wall up to 2.5 m on along the shot (bigger the nearer) and a few drops on the floor or ground below (`bloodSpray`); a body leaves a pool under its torso, placed by its fall (`POOL_AT`), that spreads over 5 s (the decal's birth time against the renderer's clock; a stale kill's is already spread) - not for falls, fire, masts or drowning (`POOL_KW`), nor in water or a vehicle. Decals on the ground have no box; a crater takes them away (`bloodCrater`). They share the 512 decal slots with bullet holes and scorch.

- **Vehicle hit sounds** (`audio.vehicleHit`, on `E.VHIT` by the vehicle's type; sound lab scene `vehicle-hits`): a heavy dull clank on a tank's armour, a ricochet ping and whine when a round glances off it (no damage), a tinny bang on a jeep, helicopter or boat; a kill's thud after. A few dB over a soldier's hit tick.

### 1c. Voice callouts
Short squad lines ("Reloading!", "Enemy tank!", "Man down!", "Capturing!", "Need a medic!"), triggered by events the client already has. Use recorded voice or licensed TTS, two voices per team, and play them positionally for teammates nearby.

### 1d. Movement animation
Vault and mantle over low walls (a shared-sim change, so the protocol is bumped), slide from a sprint, lean, and smooth enter and exit for vehicles.

**Vault, mantle and slide: done** (protocol 95; `MOVE` in `constants.js`, `startClimb` / `stepClimb` / the slide in `shared/sim.js`; `test/moves.test.js`):
- **Vault:** a jump moving forward at a wall 0.55-1.2 m high within a metre in front, thin enough (the far side within 1.1 m) with somewhere to land beyond (a drop of up to 2.5 m, room to stand), goes over it in 0.5 s on a scripted path (feet over the top by 45% of the way) and lands carrying on at a jog.
- **Mantle:** a jump at anything up to 1.9 m with room to stand on top climbs onto it (0.45-0.85 s by height: up first, then forward).
- While vaulting or mantling the soldier is crouch-sized, can't fire or throw, the gun swings down and the view rolls and dips a little.
- **Slide:** crouching from a sprint at 6.6 m/s or more slides straight on from 8.6 m/s down to 3 over 0.85 s, crouched; it ends early on letting go of crouch, running into something, leaving the ground, going prone or swimming. The view leans back and rolls, the field of view a touch wider.
- **Prediction:** the move goes to the owner in the self state (u8 kind, then its clock and path as float32; a move ends within 0.1 ms of its time, so a client can't end it a tick sooner than the server), and to everyone in the stance byte (bits 3-4). The tests check a client picking up mid-move from the wire follows the server to the micrometre.
- **Animation:** three new clips, `vault` (a spring, knees tucked up over the top, a dip on landing), `mantle` (scrabbling up, a knee onto the top, standing) and `slide` (lead leg out, the other tucked under, leaning back), legs and body only (the arms stay on the rifle by IK), played over everything but a death (`MOVE_CLIPS` in `characters.js`) from when the stance bit came on (`MOVE_SECS` in `main.js`); spliced into the committed `characters.bin`. Sounds: `audio.vault` (a hand on the top, buckles, cloth over the edge; a mantle's knee) and `audio.slide` (a gritty rush slowing), sound lab scene `moves`.
- Bots: they already jump when stuck, so a bot stuck at a low wall now vaults it; bots crouching mid-sprint slide.

**Lean: done** (protocol 96; `LEAN` in `constants.js`, `BTN.LEAN_L` / `LEAN_R`; hold Alt / Option + A or D, the arrows still strafe; no pad or touch binding yet):
- In the shared sim: `s.lean` (-1..1) eases toward the side asked at 5 a second, standing or crouched on the ground, not sprinting, sliding, climbing or swimming, and only as far as there's room at the shoulder (a probe in thirds: against a wall it stops short); moving while leaning is at 60% of the pace.
- The eye moves out 0.38 m and down a little (`eyePos`): the camera, and the shots on both sides, come from there. The head's hitbox moves with it (`leanShift`, `rayPlayer`'s offset), and the lag-compensation history keeps each soldier's lean and facing (`PHIST`), so the head is hit where the shooter saw it; the body box stays over the feet.
- Wire: f32 in the owner's self state, a signed byte per soldier in the snapshot after the stance byte (interpolated). The view tilts 0.24 rad with it; others see the spine bend to that side (`p.leanSide` in `characters.js`).

**Vehicle enter and exit: done** (client only, `main.js`):
- **One's own camera:** getting in, out or switching seats is one continuous move from where the camera was to where it belongs now - the live target, the vehicle's camera or the eye on foot, so nothing jumps when it ends - over 0.65 / 0.55 / 0.4 s, eased, lifted over the sill with a little sway and roll (`G.camTrans`: `enter`, `exit`, `seat`). It had climbed part of the way and then faded through black to hide the jump to the vehicle's camera.
- **Others:** a soldier getting in moves from where they stood to the seat over 0.6 s (`boardingSoldier`, `riderFeet`), easing into the sitting pose and lifted over the sill; getting out, from the seat to where the server put them, standing up. A rider's pose state is the soldier's own (key `p.id`, as on foot), so the sitting blends across the hand-over. A soldier who appears in a seat with no recent place on foot (a bot spawning into it) just sits.
- **One's own soldier** makes the same move while the camera makes its own (`G.camTrans.board`, from where they stood, `G.selfFoot`, or the seat, `G.selfSeat`), seen from the vehicle's third-person cameras; it isn't drawn while the camera is within 0.85 m of its head, so a first-person view never looks out from inside the helmet.

**Still to do:** lean on a gamepad and touch; a closed seat (the tank's driver, the helicopter's pilot) has the body pass into the hull rather than through a hatch.

### 1e. Music cues
A round-start sting, a "losing" bed under 25% tickets, a last-ticket swell and a round-end card theme. Audio Studio MCP makes instrumental beds too. Music is quiet and ducks under gunfire, and has its own volume slider.

**Done** (`cues` and `musicLevel` in `main.js`; `sounds.json`'s `music.*`, made by `tools/sound/music.js` from the recipe's `music` part; ~950 KB of Opus, fetched once the world is up):
- **Sting** (`music_start`, 6 s: a snare roll and low drums into one firm hit, restrained): the first time in a round one is on the ground (on joining too), only within 6 s of spawning, at 0.55 of the Music setting.
- **Round end** (`music_won` / `music_lost`, 12 s: a dignified brass chorale, a muted-trumpet lament) on the round-end card in place of the old two notes; the score waits for it, then comes in. A draw has none.
- **Beds in live play:** `music_losing` (a dark string ostinato, 16 bars at 140 BPM) while our side is under a quarter of its tickets and behind, `music_last` (driving drums and string tremolo, 12 bars) while either side is nearly out (8 tickets or 6% of the start), at 0.4 / 0.5 of the setting; on the deploy screen and pause menu they stand in for the score at 3/4 of that, so dying doesn't switch the music back and forth. Into the master bus, so the compressor ducks them under blasts.
- Loop points were searched for by matching the music on both sides of the seam (spectral bands, level) clear of the take's intro and fade-out; both came out bar-aligned, with no more spectral change at the seam than anywhere else. `MusicTrack` plays a cue once (`loop: false`, `play(v)`); `tools/sound/music.js` makes one-shots (`oneShot`, `fadeOut`), aligns a loop's end to the waveform (`align`) and takes a bitrate (`kbps`).
- Not heard yet by the listener: the takes were picked by analysis (a clean ending, an even level, the steadiest texture).

---

## Stage 2: Gameplay depth
**Loadouts, first step: done** (protocol 97; `PRIMARIES`, `LOADOUTS`, `weaponIn` in `constants.js`; `test/loadouts.test.js`): a primary weapon per soldier fills slot 0 (the launcher and knife slots stay shared), picked on the deploy screen under the class (`#weaponPick`, kept per class in `gl.prim.<class>`; its handling against the AR-7 shown as bars) and carried in `C.SPAWN`'s optional third byte; the server takes it only if the class may carry it (`primaryFor`), bots spread over their class's three. Rifleman: AR-7, KM-9 LMG (100 rounds, slow to aim and reload), SR-3 DMR (semi-automatic, hard-hitting, a scope's zoom); medic: AR-7, C-5 carbine, PX-9 SMG; engineer: C-5, PX-9, AR-7. Each has its own rate, damage falloff, spread, recoil, magazine and reload, a kill-feed name (KW 13-16), and its shot made from the rifle's recordings (slower and heavier for the LMG and DMR, quicker and lighter for the carbine and SMG). The primary is in the self state and bits 2-7 of the snapshot's weapon byte. **Models of their own** (`build_primaries` in `build_models.py`, `--only arms --preview dir` renders them; appended with `append-meshes.js`, +1.1 MB to `models.bin`): each on the AR-7's receiver (`ar_receiver`, the same grip, magazine well, bore and sight line, so hands, aim and the reload line up) with its own barrel, handguard, stock and magazine - the C-5 a short quad-rail carbine with a collapsible stock and flash hider; the PX-9 a shrouded short barrel, a straight pistol-calibre magazine, a vertical foregrip and a folding wire stock; the KM-9 a heavy fluted barrel, a vented handguard with a carrying handle kept under the sight line, a bipod folded under the barrel, a fixed stock and a 100-round box; the SR-3 a long free-floated barrel with a muzzle brake, a precision stock with a cheek riser, a 10-round magazine and a scope on the sight line. Meshes `gun_<id>`, `_steel`, `_poly`, `_mag` (and `gun_dmr_scope`), each with its two lighter levels (the weapons' own LOD settings). The game draws them (`primaryMesh` in `models.js`; the stand-in until they've loaded), with the support hand on each one's handguard or foregrip and the muzzle flash at its muzzle (`PRIMARIES` `fore`, `muzzle`). Aimed, the DMR is looked through: the gun hidden, a scope view in the HUD (`#scope`: the world in a round window, dark round it, a fine crosshair with a red centre), at its zoom.

**Shotgun: done** (protocol 98; `PRIMARIES[5]`, KW 17): the M-12, an engineer's fourth primary - a semi-automatic, magazine-fed 12 gauge (8 shells, a box magazine, so the rifle's reload and hands fit it). A shot is 8 pellets: the first along the aimed line, the rest a ring round it (`pelletDirection` in `shared/sim.js`, seeded by the shot, so the client's own impacts land where the server's do); the server traces each (`firePellets` in `game.js`) and sums them into one hit a victim (most of a soldier at 5 m, little past 25 m), a share of a rifle round on a vehicle per pellet, a pellet's damage on a block; every pellet is an `E.SHOT`, those after the first with bit 7 of the weapon byte (an impact alone: no report, flash, tracer or casing). Its report is the rifle's recordings slowed (0.72) with a kick under it (`_rifleShot` at weight 1.8 and up; sound lab `shotgun-local`, `shotgun-40m`). Bots with it close in and hold fire past ~36 m, and pulse a semi-automatic's trigger. Model `gun_shotgun` (`build_primaries`): an 18" barrel over a gas tube, a ribbed polymer handguard, a breaching choke and front bead, a fixed stock with a thick recoil pad, a deep 8-round box (`gun_shotgun_mag`). Tests in `test/loadouts.test.js`.

**Pistol: done** (protocol 99; `WEAPONS[3]`, `SLOT`, `SLOT_ORDER`, KW 18): the P-9, a fourth weapon slot every soldier carries (key 4; the wheel, the pad's Y and the touch button step primary, pistol, launcher, knife). Semi-automatic, 15 rounds, quick to the hand: pulling the trigger on a dry primary draws it (the knife once it too is dry), and bots do the same. Its magazine and reserve are in the self state after the launcher's; ammo crates and a rifleman's top-ups fill it. Held out in both hands, sights on the eye aimed (`pistolMesh` in `models.js`: the right hand round the grip, the left cupped under it; first person, third person and the primitive soldier). Its report is the rifle's recordings sped up (1.3) and lighter. Model `gun_pistol` (`build_pistol` in `build_models.py`: slide with serrations and sights, polymer frame with a rail, trigger guard, a raked stippled grip with a beavertail, the magazine's base pad at its foot), with the guns' detail levels. Tests in `test/loadouts.test.js`.

**Class gadgets: done** (protocol 100; `GADGETS`, `SMOKE`, `MINE` in `constants.js`; `test/gadgets.test.js`): every class has its gadget on Q (D-pad down, the touch gadget button), which no longer swaps rifle and launcher. **Rifleman: smoke grenade** (`PROJ.SMOKE`): thrown like a grenade, it pops after 1.2 s (`E.SMOKE`) into a cloud 6 m round that grows over 3 s, lasts 18 s and thins out over the last 4; bots can't see through it (`Game.smokeBlocks` in their `scan`), and clients draw it on the server's clock (`smokeScreens` in `main.js`, `fx.smokeScreen` puffs marked `keep`, never thinned by the effect level, since it hides soldiers from everyone alike), with the canister hissing (`smokeJet`, `audio.smokePop`). One out at a time, every 20 s; a hurt rifleman bot throws one in a fight now and then. **Medic: first aid kit**, as before. **Engineer: AT mine** (`PROJ.MINE`, KW 19): set down a pace ahead, armed after 1.5 s; an enemy ground vehicle over it is hit for 800 (a jeep wrecked, a tank in two) and the blast hurts round it; three down at once, lying up to 5 min or until its engineer leaves; engineer bots lay them on roads away from their HQ. Drawn as an olive drum with its pressure plate, ours with a band in the team colour (the snapshot's projectile type byte carries the thrower's team in bit 7). The HUD names the gadget, its cooldown and how many are out (`E.KIT` for any class).

**Attachments: done** (protocol 101; `OPTICS`, `GRIPS`, `MUZZLES`, `attByte`, `attachFor`, `primaryWith` in `constants.js`; tests in `test/loadouts.test.js`): an optic, a grip and a muzzle device per primary, picked under the weapon on the deploy screen (`#attPick`, kept per primary in `gl.att.<prim>`) and carried as one byte in `C.SPAWN`'s fourth byte, the self state and each soldier's snapshot entry (last). `weaponIn` gives the gun with them (`primaryWith`, worked out once per combination), so the sim, the server and both sides' drawing agree. Optics: the holo sight (as before), a reflex dot (less zoom, quicker to aim: `aim`, the client's `G.adsT`), a 3x scope (looked through like the DMR's, `G.scoped`; slower to aim and to move aimed). Grips: vertical (a fifth less recoil, a little more hip spread), angled (less recoil, quicker to aim and move aimed). Suppressor: a quiet report (`audio._suppressed`, heard to ~90 m; sound lab `suppressed-local`, `suppressed-30m`), a faint flash, no minimap mark for the enemy, bots notice it only within 10 m and it doesn't give away a soldier lying in the grass; 12% less damage far off. The DMR keeps its own scope, the carbine and SMG their own grips (`fixedOptic`, `fixedGrip`). Models (`build_attachments`): the holo sight taken out of the AR-7's and the primaries' meshes into `att_holo`, with `att_reflex`, `att_scope3`, `att_vgrip`, `att_agrip`, `att_supp`, drawn at each gun's anchors (`drawAttachments` in `models.js`: the sight line, `under` / `fore`, `muzzle`). Bots spread over them.

**Loadouts: still to do:** spotting, squad play (below).

- **Class loadouts:** 2-3 weapons per class (carbine, LMG, DMR, SMG, shotgun, pistol), their recoil, spread and sound in `shared/` weapon tables, and one gadget per class (rifleman: smoke, medic: defibrillator, engineer: AT mine or repair tool upgrade). Picked on the deploy screen and carried in `C.SPAWN` (protocol bump).
- **Attachments:** optic (zoom, sight model), grip (recoil), suppressor (sound and minimap).
- **3D spotting and a ping wheel:** spotted enemies are marked for the squad for a few seconds, and server-validated by line of sight.
- **Squad play:** squad orders on flags, spawning on the squad leader or a beacon.
- **Bots learn the new kit** (`bots.js`).

## Stage 3: Modes and vehicles
- **Rush / Breakthrough:** attackers take sectors of flags in turn and the defenders' line falls back. This reuses the flags, the tickets and the destruction.
- **Small infantry modes:** TDM and Domination on part of a map, to fill a server with fewer players.
- **Vehicles:** an APC/IFV, a mobile AA, a transport helicopter and stationary guns. Each team's model variant follows the existing `JEEPS` / `TANKS` / `HELIS` pattern.

## Stage 4: Progression and identity
- Accounts (passwordless email link or OAuth), with persistent stats per player.
- XP, ranks, weapon unlocks and cosmetic camouflage. End-of-round awards and a career page.
- Parties and friends, invites into a match together, and region-aware quick play.
- Reporting and bans tied to accounts, and server-side aim and speed heuristics.

## Stage 5: Presentation
- A firing range and tutorial, a class explainer, and a loadout editor.
- A scoreboard with medals, an end-of-round summary, a killcam, and a free spectator camera for streamers.
- Accessibility: colourblind team palettes, subtitles for callouts, full remapping, and FOV and sensitivity curves.
- Faction identity: two armies with their own silhouettes, voices and flags.

## Stage 6: Scale
- A WebTransport/UDP path (no head-of-line stalls).
- Interest management on (fieldkit has it), for 64+ players.
- Terrain LOD for maps of about 1 km.
- Multi-region hosting, autoscaled match servers, and error reporting beside the performance telemetry.
