# Showpieces review: do they fit, and are they in budget?

Status: a pause on new showpieces to measure the 41 we have (plus the transport pass and the winner's flypast) for
performance, effect, sound and gameplay. Measured on 2026-12-05 at `9f93607`, on an Apple M1 Pro, plus the
telemetry the clients have sent since 2026-11-28 (Macs, one iPhone, one Windows laptop). Raw data and scripts:
the per-showpiece inventory (meshes, particles, sounds, startup, code) came from a read-only audit of the code and
all 100 seeds; the frame and CPU numbers from the game's own `BF.prof` / `BF.showTest`.

## Done (2026-12-06)

What follows the recommendation, measured where it could be:

- **Smoke grenades on phones:** scenery's kept particles (`scene: true`: rocket trails, avalanche powder) have their
  own ceiling (`fx.sceneMax`), never count against the smoke screens' `fx.keepMax`, and never take a live particle's
  slot; with the pool full the oldest particle that isn't a smoke screen's gives way.
- **The rocket's trail** is laid only while the rocket is within 1450 m of the eye.
- **Distant booms:** their middle range 3.7-4.5 dB lower over 250 Hz (a 24 dB/octave measure; the low end kept), and
  a budget for every distant one-shot (`FAR_BOOMS`: 36 a minute, 6 at once; a rocket ripple a fifth of one).
- **Map load:** the tank clash's search keeps its ground and verdicts (the same site on every map tried): 161-255 ms
  -> 37-48 ms on the desert maps, 50-100 -> 11-21 elsewhere; carrierCourses once. All the site work together is now
  ~55-110 ms in Node (was 90-325): still over the 50 ms budget; the village, castle, waterfall and avalanche searches
  (12-22 ms each) are the next to look at.
- **Cached draws:** dam, power station, refinery, launch site (standing), ski jump, turbine towers and the port's yard
  are still caches (culled to the view, in the cached shadow); only lamps, the flare's flame and the turbines' heads
  are drawn every frame. The solar field re-casts every ~7 s, not ~2 s.
- **Scenery tiers** (Settings > Graphics > Scenery past the edge): full / standard / reduced / landmarks only, Auto
  being standard on a desktop and reduced on a phone or tablet (gameplay first). On the M1 at one desert view the
  showpieces' CPU went 1.22 ms (full) -> 0.65 (standard) -> 0.43 (reduced) -> 0.15 (off). The war's repeats (kite
  balloons, paradrops, supply columns, medevac, destroyed convoy) and the rarely seen (port, ski jump, chairlift,
  waterfall, paragliders, balloons, regatta, sea convoy) are full only - kept in the code, out of the default.
- **Per-biome packs:** the scenery meshes moved to lazy packs (`show-all` 0.23 MB, `-land` 0.44, `-countryside` 0.29,
  `-desert` 0.65, `-alpine` 0.23, `-islands` 1.74, uncompressed), fetched for the biome played; the far pack went
  4.07 -> 3.39 MB. Every mesh is byte-identical to before.
- **Telemetry:** each sample carries every showpiece's CPU (`showMs`) and the scenery level; `npm run telemetry` prints
  them per device.
- **Smaller:** the transport plane's drone gated at 3.2 km; scenery takes an engine voice only while 3 of the 8 stay
  free; CLAUDE.md's counts corrected (wreck 15 maps, convoy 26, supply none on the alps).

Not done: merging the war's schedules into fewer, stronger pieces (the tiers drop the repeats from the default
instead), the remaining site searches, and the measurements below (alpine, archipelago frames; a phone run).

## In one paragraph

On a desktop the showpieces are cheap: 0.3-0.4 ms of CPU and about 0.2-0.4 ms of a 10 ms frame, all of them
together. **On a phone they are not**: an iPhone in Safari spends 7.1 ms of CPU a frame on them (of 47 ms; the game
runs at 17 fps there), second only to rendering. They also cost every client 2 MB of download at load (a quarter of
the model packs, every biome's whether it plays or not), up to 350 ms of work when a map loads (one of them, the
tank clash), and fill the air with 75-135 distant booms and roars a minute - which, since today's change to the
distant booms, are as loud as real explosions 100-150 m away. And one is a gameplay bug on phones: the rocket
artillery's smoke trails share a particle cap with smoke grenades, so a smoke screen can fail to appear. Most of
the 41 are scenery far past where anyone fights; many of the "war past the edge" pieces repeat one idea. The
recommendation: fix the five problems below, set a budget, give phones a reduced set, and cut or merge the
showpieces that cost more than they show.

## The budget (proposed)

| | Budget | Now |
|---|---|---|
| CPU per frame, desktop (all showpieces) | 0.5 ms | 0.31-0.41 ms (countryside, desert) - in |
| CPU per frame, phone | 2 ms | 1 ms (iPhone app), **7.1 ms (iPhone Safari)** - over |
| GPU, share of a frame | 5% | 2-4% desktop (within noise); phones unmeasured |
| Work when a map loads (all site functions) | 50 ms | median countryside 162, **desert 299**, alpine ~100, islands 42 ms - over |
| Download at page load | only the biome being played | **2.0 MB brotli for every biome's**, 26% of the far pack prefetched at load |
| Kept particles (never thinned) | none from scenery | rocket artillery ~1,270 at a salvo's peak, avalanche ~190 - **against a phone cap of 330-450 shared with smoke grenades** |
| Distant one-shot sounds | ~30 a minute, clearly duller than the fight | 74-135 a minute (+30 at night), as loud as a grenade at 100 m |
| Code | - | ~2,100 of main.js's 9,600 lines (22%), 3,700 lines in `shared/`, 1,800 in tests, 1,950 in the Blender builders |

## What to fix first (bugs and outright waste)

1. **Phones: smoke grenades starved by scenery smoke (gameplay).** `fx.keepMax` (330-450 on phones, main.js
   `fx.keepMax`) caps every `keep: true` particle together, and `spawn` refuses new ones over it (particles.js:47).
   Smoke screens are kept particles (particles.js:580); so are the rocket artillery's trails (`mlrsTrail`,
   particles.js:476, ~1,270 alive at a salvo's peak) and the avalanche's powder (particles.js:501, 504). During a
   salvo a phone player's smoke grenade can come out thin or not at all - they see through cover others can't.
   Fix: scenery never `keep`s (or gets its own cap); gameplay smoke keeps a reserved share.
2. **The launched rocket's invisible trail.** It leaves the far plane at ~25 s, but its trail is laid until
   `ROCKET.gone` (150 s, main.js `drawRocket`): ~2,700 smoke puffs a round nobody sees. Stop the trail when the
   rocket leaves the view distance.
3. **Distant booms as loud as the fight.** After today's change (`9f93607`) a showpiece shell burst at 600 m peaks
   +23 dB over the wind, a grenade at 100 m +25 dB; over 250 Hz (what small speakers play) they're equal (+15).
   At 75-135 of them a minute, the battlefield's own explosions - which carry information - are masked. Keep the
   weight in the low end (it reads as far off), take 4-6 dB back over 250 Hz, and play fewer of them (below).
4. **The tank clash's 120-350 ms at map load** (`armourSite`, shared/armour.js:33-68; a desert map cold 246 ms
   median). It freezes the title or the round change. Also `villageSite` spends ~14 ms on alpine maps where it finds
   nothing, `castleSite` 24 ms, `avalancheSites` 22 ms, `waterfallSite` 20 ms. Either precompute sites on the
   server into the map file (they're from the map alone), or spread them over frames after the map shows.
5. **Drawing that should be cached:** the dam (up to ~200 instances with its lake), refinery, launch site, ski
   jump, turbines and power station are rewritten every frame instead of `cachedDraw(..., true)`; the port's ~1,900
   containers are cached but not still (copied every frame, no frustum cull, not in the cached shadow); the solar
   field's still cache is keyed on 0.01 rad of sun and re-casts the shadow every couple of seconds. These are the
   bulk of the 7 ms on a phone's CPU.

Smaller: the transport plane's sound has no distance gate (main.js ~3201); the medevac, landing craft and supply
trucks each take one of the 8 engine voices the players' vehicles use (audio.js:1034); `carrierCourses` runs three
times at load. CLAUDE.md's counts are off for the wreck (10 desert maps, not 11), the destroyed convoy (26 maps, not
36) and supply columns (none on alpine maps).

## Performance, measured

Desktop (M1 Pro, 963x1224 render, high), all showpieces on with every timed one forced to go each slot, three views
(from an HQ toward the middle, from the middle along the front, 60 m over the middle toward an edge):

| Biome (map) | CPU, all showpieces | Frame cost, all (GPU+CPU) | Biggest by CPU |
|---|---|---|---|
| Countryside (Opus Crossing) | 0.31-0.35 ms | 0.2-0.4 ms of 9.6-10.1 | convoy 0.07, paradrop 0.06, medevac 0.06, clash 0.06, village 0.04 |
| Desert (42@desert) | 0.32-0.41 ms | 0.2-0.3 ms of 9.5-12.5 | clash 0.10, convoy 0.07, paradrop 0.05, medevac 0.04, supply 0.03 |
| Alpine winter, alpine summer, archipelago | not yet measured (the browser pane was out of view) | | |

Per showpiece the frame cost is under the measurement's noise on this machine (±0.7 ms with the camera still);
the CPU is resolved one by one with the new `BF.profShow = true` (each draw call marked `sp.<name>` in `BF.prof`).
The phone figure is from telemetry: iPhone Safari 7.1 ms, iPhone app 1 ms, Macs 0.5-0.6 ms - about 15-20x the M1's
cost on that iPhone's CPU, so the 0.07-0.1 ms pieces above are 1-2 ms each there.

## Effect: what's seen from the fight

From where soldiers fight, the showpieces fall in three groups:

- **Seen often, from the field:** the airship (always overhead), the air war, dogfight and bombers (over the
  battlefield), flares and searchlights (night), the burning village and tank clash (on the front's line, their
  smoke over the trees), the artillery duel's flashes and booms, the horizon plumes, the dam / power station /
  refinery / launch site (100-230 m past the combat line, big), the wreck (inside the combat area), the carriers
  (the archipelago's horizon), the castle and the wind farms.
- **Seen sometimes, if you look:** the transport plane and paradrops, rocket artillery (its trails high over the
  map), the medevac, kite balloons, the excavator, the solar field, the destroyed convoy, the landing craft, the
  warships, the telescope, the railway viaduct.
- **Rarely seen from the fight:** the ski jump, chairlift, waterfall (8 maps), paragliders, hot-air balloons, regatta,
  freighter, oil rig, container port (1,900 containers 230 m past the skirt), sea convoy (330 m past the carriers'
  line), supply columns (behind an HQ), the field hospitals.

Overlap: twelve showpieces tell the same story - a war going on past the edge (artillery, rocket artillery, bombers,
paradrops, air war, dogfight, kite balloons, tank clash, burning village, destroyed convoy, medevac, supply). Each
adds its own booms, flak and smoke; together they are most of the sound and particle load.

Screenshots from the fight on each biome, and a check that each one is in sight at all (its angular size and haze
from the combat area), are still to do.

## Gameplay

Only six touch play: the transport pass (an airdrop spawn), the carriers (solid, out of bounds), the dam, power
station, refinery and launch site (solid colliders past the combat line), and the airliner wreck (solid, inside the
combat area, bots take cover by it). The rest is scenery worked out on each client from the map and the clock. The
armoured train is a gameplay system, not a showpiece: its trial (106 bot rounds on 8 rail maps) showed no tilt to
balance (55-61% Vael with it, 60-62% without).

## Recommendation

1. **Fix the five problems above** (smoke cap first: it's a fairness bug).
2. **A phone set:** from CPU level C3 (touch devices) draw only the "seen often" group, and the war past the edge
   as two or three pieces, not twelve.
3. **Merge the war past the edge** into fewer, stronger pieces - for example the artillery duel (with the rocket
   artillery as its louder moments), the air war (fighters, dogfight and bombers as one sky), and the front (village
   and tank clash) - and drop kite balloons, paradrops, supply columns, medevac and the destroyed convoy, or keep
   them only where they're seen.
4. **Cut or move out of the default build what's rarely seen** (ski jump, chairlift, waterfall, paragliders,
   balloons, regatta, port, sea convoy), or keep them only for the curated maps where a view was laid out for them.
5. **Load per biome:** split the showpiece meshes into a pack per biome, fetched with the map.
6. **Playtest:** a Settings > Graphics "Scenery: full / reduced / off" switch (the BF switches already exist), then
   play the curated rotation with each and note what's missed. Telemetry: send `sp.*` per showpiece from phones so
   the phone budget is measured, not inferred.

Still to measure: alpine winter, alpine summer and archipelago frames; screenshots from the fight per biome; a
phone run of `BF.prof` with `BF.profShow = true`.
