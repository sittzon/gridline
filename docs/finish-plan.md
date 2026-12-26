# Finish plan: from feature-complete to AAA

Written 2026-12-22 at `12f4dea`. It takes over the open items of `aaa-plan.md`, `polish-plan.md` and
`perf-audit-plan.md`; what those say is done isn't repeated.

**The short of it.** The features are there. What separates the game from a big studio's is now: the surfaces nearest
the player, hitches on phones and tablets, the first ten minutes, options every shooter has, and maps finished by hand.
So: **a feature freeze**, and every stage below ends on something that can be checked.

## What this rests on

- The three plans, checked against the code: a feature called missing here has no trace in `public/js`, `server` or
  `shared`.
- A look at the game on Opus Crossing, 11:00, clear: title, lobby, deploy, first person, a flag, a house, the town.
  Stills in a throttled preview pane at high, so it says nothing about motion, sound or frame rate.
- The field telemetry in `perf-audit-plan.md` (to 2026-12-21), this checkout's own error reports, and the sound and
  model labs' notes.
- **Not looked at:** the production server's play history. This checkout's is development sessions, so nothing here
  knows how long real players stay or where they leave. Stage 0 fixes that.

What looks finished and should be left alone: the title, lobby and deploy screens, the grass and town at high, gunplay
and netcode, the vehicles' sounds, the score.

---

## Stage 0: Know what players do - S

1. Read production's history and telemetry (`/api/history`, `npm run telemetry`): how many come back, how long the
   first session is, the last thing before leaving, by device.
2. Two or three playtests with people who have never seen the game, watched without helping. Write down each place
   they stop, ask or die confused.

**Done when** the stages below have been re-ordered by what this shows. If it contradicts this plan, it wins.

## Stage 1: Never break - S, then M

| Step | Why | Work |
|---|---|---|
| 1a. The attack helicopter's crash | `seatMuzzle` in `shared/vehicles.js:433` reads `v.w[0].alt`; just after getting in or resuming, `v.w` can be missing. It threw in the frame loop on 2026-12-21. The turret branch above it was guarded on 12-10, this one wasn't. **Done 12-22**, with a test over every armed seat | S |
| 1b. Three more client errors from 12-20 and 12-21 | The M map drawing a canvas of size 0 (`hud.js:904`), a program missing in `render` (`renderer.js:3834`), an undefined read on the title (`main.js:7967`); line numbers as of the report. Reproduce each or show it's fixed. **Done 12-22:** the map's was fixed minutes after its report (`W < 8`); the other two came from the console (the foliage pre-pass forced on an Apple GPU, a debug camera without a place) and no longer stop the frame | S |
| 1c. A frame that throws doesn't stop the picture | One exception in `frameBody` freezes the view while the game runs on. Catch per stage, report once, carry on. **Done 12-22** (`public/js/guard.js`): the frame's 101 stages, each soldier and vehicle and the HUD's parts guarded apart; a render pass that throws is left out for 5 s and tried again; anything else draws a plain frame from the player's eyes. Tried by making each stage and pass throw in a live match | S-M |
| 1d. iPad and iPhone hitches | iPad ~190-270 a minute with stalls to 31 s, iPhone 12 mini ~50-75. `perf-audit-plan.md` A2, A5, A6 | M |
| 1e. Context losses on iOS | 25 on the production iPhone. They recover in place now; find the cause (C3) | M |
| 1f. The release sweep, written down | Five biomes, three device classes, walked before qa goes to main. Include the model lab's 6 assets with warnings and the train test that failed 3 of 5 runs on 12-21 | S |

**Done when** a week of telemetry has no repeated error, the iPhone is under 20 hitches a minute and the iPad under 60
(the audit's own targets), and `npm test` passes five times running.

## Stage 2: The nearest ten metres - M

The largest visual gap, and the cheapest part of it is already built.

| Step | What was seen | Work |
|---|---|---|
| 2a. **HD textures on by default on desktop high** | Decided on 12-13, never switched on. Off: bare ground is white dots, plaster a blur, the well's stones cartoon blocks. On at 1K: all three are gone. ~15 MB to download, ~48 MB of graphics memory (BC7). Fetch in the background, ease in, never during the first minute of play. **Done 12-22** as the setting's Auto. It costs more than hoped: 4-16% of the frame at 1920x993 on a busy M1 Pro, the ground views ~15% before the second picture was sampled only where the two blend and 7-8% after; the town's figure swung too much between runs to say. Still to measure: a quiet machine, and a Windows laptop | S |
| 2b. The drawn ground without them | Phones and laptops keep the dots at every flag. Break up the pebble pattern in `TERRAIN_FS`: smaller, fewer, uneven, less contrast. **Done 12-22:** the baked stones (`GROUNDGEN_FS`) are smaller, ragged, each its own shade and gathered in patches, dusted with the soil they lie in; more grit, the cracks in stretches. Looked at before and after on all five biomes, not on a phone | S |
| 2c. Rooms | A house at noon is flat grey: no light from the windows, pale square flecks on the tiles. Window light on the floor, a warmer bounce, then the tiles. **Done 12-24** (`public/js/roomlight.js`): each room lit from its real openings - windows, doors, holes in the walls - with the sun's patches warming it, the flecks now crumbs, the tiles fired clay, and no grass up through the floors. Looked at on Opus Crossing at 11:00, 16:30 and night, not on a phone; the Intel laptop's cost not measured | M |
| 2c'. Sun beams (the user's idea, 12-24) | Sunlight standing in the air: through windows and doors, under trees at a low sun. **Done 12-24** (`public/js/beams.js`): on high and medium desktops, lighter then off as Auto steps down, never on phones or tablets; ~0.6 ms on the M1. Not measured on the Intel laptop. **Light cones at night, done 12-24** (the same file, buffer, steps and switch): under street lamps, before headlamps and the helicopter's searchlight, hardly any before one's own flashlight; kept off soldiers' height, since a lamp's lit air veils what's behind it. **The lighthouses' turning beams, done 12-26** (`shared/lighthouse.js`). Looked at and left: fires and blasts glow enough through the bloom; phones and tablets have none of it but the searchlights' and lighthouses' beams | M |
| 2d. Cliffs near the camera | The rock's facets read as camouflage patches within ~10 m. Soften their colour steps close by, keep the shapes. **Done 12-24** (the `rk` block of `TERRAIN_FS`): near, the facets' shades close up and weathered lumps with creases take over, the photographs no longer drawn out into lines on steep faces; far off the mountains keep their shapes. Looked at on Bitter Saddle, South Gate, Copper Pines and Quiet Bend, not on a phone; ~0.5-0.9 ms on the M1 with a cliff filling the view, nothing measurable at 30 m. The Intel laptop not measured | S |
| 2d'. Shade that was black (found 12-24) | On the islands and both alpine biomes the mood's contrast cut every dark under 42-54 of 255 to pure black: 57-64% of the picture in a wood at 11:00, 8-11% of an open field, and a soldier in there with it. **Done 12-24** (`uMood.y` in `COMPOSITE_FS`): it eases off toward black instead; sunlit views and nights as they were | S |
| 2d''. The colours (the user's question, 12-24) | The grade's contrast had its middle at 186 of 255, so it darkened nearly everything; a fire's orange came out yellow; sun and shade had the same colour. **Done 12-24** (`TONE_GLSL`, `computeEnv`, `polish-plan.md` 3g): contrast about mid-grey, highlights that keep their hue, warm sun against cool shade and a bluer sky. Looked at before and after on all five rotation maps, day, evening and night; soldiers as clear as before by day, ~15-25% clearer at night (Quiet Bend). Later, if wanted: the eye getting used to dark and light, a stronger look of its own per map | S |
| 2d'''. Grass further out (the user's ask, 12-24) | The meadow ended in a visible edge ~10 m out and stopped at 47 m. **Done 12-24** (`public/js/grass.js`, `polish-plan.md` 3d): rings out to ~108 m on high, ~78 on medium, the low preset's light floor to ~38 (was 16), and cheaper than before on the M1. A phone and the Intel laptop not measured | M |
| 2e. Vehicles (`polish-plan.md` 3c) | A helicopter's flank fills a third of the first view as one flat green. Numbers, panel lines, wear, then dust and mud. The tank first, then the helicopter **Changed 12-24, on the user's word:** not a surface pass but real high-quality Blender models, as the soldiers were made (a high-detail original, then game levels with a baked sheet), keeping the present designs, which they like. **The Vael tank done 12-24** (`tools/blender/vehicles/`, `public/js/sheets.js`): a 735k-triangle original, three game levels (28k / 8.9k / 1.6k) on one baked sheet, camouflage, number and stripe, whitewash in the snow, dust in the desert, a burnt-out wreck; no dearer to draw than the old one. **The Kessar tank done 12-24** (`tankb.py`, meshes `mbtb_*`, modelled on the user's GTX 1080 computer): a 625k-triangle original, 26k / 7.5k / 1.8k on its own sheet, in tiger stripe as its soldiers wear (`uStripe` in SHEET_FS, `STRIPED` in renderer.js: the user's choice). What the meshes were short of is drawn by `writeSheetTank` in `models.js` (the Vael's aerial mounts and its far hatch lid; on both, the roof gun's arm, which goes round with the gun). The Vael hasn't been baked again with the changed `bake.py`. **The AH-9 (the Vael helicopter) done 12-24** (`heli.py`, with the skins and small parts any aircraft needs in `air.py`; meshes `ah_*`, on the same computer): a 1.12M-triangle original, 15.5k / 3.9k / 1.7k on its own sheet (the old one 14.2k), 1.7 MB of maps on a phone and 1.8 MB on a desktop (the tanks 2.0-2.1 and 2.5-2.8), no dearer to draw; the windows are a mesh off the sheet (`ah_glass`). `BF.oldHeli = true` draws the one before (`heli_*`, still loaded: the HC-40 borrows its hub and blades). Learnt: the near level's skin has to lie within about 9 mm of the original's where something stands on it, or the bake's rays start beyond that and paint it on the hull; and the chin gunner's eye is inside the gun's ball, so nothing goes in there that only he would see (level and ahead the helicopter now covers 4% of the lower half of his picture, the old one 18%), and a ring with its outside in is a wall to him. **The Kessar helicopter done 12-24** (`helib.py`, on `air.py` as the AH-9; meshes `ahb_*`): a 1.33M-triangle original, 20.3k / 5.8k / 1.7k on its own sheet in tiger stripe (the old one 13.2k), 1.7 MB of maps on a phone and 1.9 MB on a desktop, 0.3 MB of meshes, as cheap to draw within 0.1 ms each; `BF.oldHeli` shows the one before it too (`helib_*`). Its nose is as slim as the old one's because the chin gunner looks past it: over 75 aims it covers 27% of their picture (the old one 39%) and 23% of the middle (26%). Learnt: a ring round that gun has to lean away from the gunner's eye where they look over it, or it draws a line across the view. **Both jeeps done 12-24** (`jeep.py`, `jeepb.py`, joined by `jeeps.py`; meshes `jp_*` and `jpb_*`): 828k triangles in the two originals, 14.7k / 6.6k / 2.0k for the Vael and 13.1k / 6.3k / 1.9k for the Kessar with their five wheels, on one sheet between them with the wheel and steering wheel shared: 2.0 MB of maps on a phone and 2.7 MB on a desktop for the pair, 0.35 MB of meshes. Sixteen of them close by add 1.8 ms a frame on a GTX 1080, the old ones 3.5; `BF.oldJeep = true` draws those (`jeep_*`, `jeepb_*`, still loaded: the tanks and the boat borrow their gun). Learnt: at the lighter levels small parts let go of what they hung from, so `low.py` pushes each back to its nearest neighbour (`SETTLE` in a vehicle's script); and a lit part too small for a level is left out like any other, and a mesh that isn't there is drawn as a box - the Vael's tail lamps were a red block under it until `sheets.test.js` looked for every mesh the drawing asks for. **Both IFVs and both flak turrets done 12-25** (`ifv.py`, `ifvb.py`, `aa.py`, `aab.py`, joined a side at a time by `ifvs.py` and `ifvsb.py`; meshes `ifv_*` and `flak_*`, `ifvb_*` and `flakb_*`): 740k and 760k triangles in the originals, and drawn whole (hull, running gear, tracks, turret) 38.0k-39.8k / 13.8k-14.0k / 1.9k-2.1k for an IFV (the old ones 30.8k-33.0k / 17.6k-18.1k / 5.1k-5.5k) and 43.5k-45.9k / 15.6k-16.8k / 2.2k-2.4k for a flak gun (31.5k-39.9k / 18.4k-20.9k / 6.2k-6.8k). The flak gun rides on the new tank's hull (`sheetChassis` in `models.js`, taken out of `writeSheetTank`) and stands in the bunkers' pits; its aerials lean out of the turning radar's way, and the IFV's are short enough that the pennant stays under the gunner's line of aim. One sheet a side, 2048 for desktops and 768 for phones (`sheet.py --small`): 1.27 MB on a phone and 2.8 MB on a desktop for each side's two vehicles, 0.88 MB of meshes for all four. `BF.oldIfv` and `BF.oldFlak = true` draw the ones before (`apc_*`, `aa_*` and theirs, still loaded). **Both HC-40s done 12-25** (`hc.py` for what they share, `theli.py`, `thelib.py`, joined by `thelis.py`; meshes `hc_*` and `hcb_*`, the rotor heads and blades the same for both): 3.24M triangles in the originals, and with the ramp, windows, two rotor heads and six blades 19.1k / 4.9k / 1.7k for the Vael and 14.1k / 4.3k / 1.7k for the Kessar (the old ones about 16.1k / 5.1k / 1.8k). The cabin is in the mesh, floor, benches, duct and guns' doorways, and far off it's a picture of itself on a wall where the ramp hangs. One sheet for the pair, 2048 and 768: 1.05 MB on a phone and 2.0 MB on a desktop, 1.9 MB of meshes before packing. Sixteen of them close by add 2.7 ms a frame on a GTX 1080, the old ones 3.4 (middle 2.2 against 3.2, far 1.7 against 2.7). `BF.oldTheli = true` draws those (`theli_*`, `thelib_*`, still loaded). The seats' views are as open as before, compared one by one. Learnt: what stands on a roof goes through it, and with a cabin underneath somebody sees that: `above` in `hc.py` lifts the undersides of pylons and engines into the roof's thickness; a wall inside a round body has to be cut to that body's own section, or daylight shows at its corners; and a red beacon on the tail sat in the middle of the pilot's view from 13 m behind. **The patrol boat, the gun nest and the missile launcher done 12-25** (`boat.py`, meshes `pb_*`; `nest.py`, meshes `gn_*`): 448k and 169k triangles in the originals. The boat with both motors, wheel and gun is 5.7k / 1.9k / 0.75k (the old one about 5.3k and its gun), the nest 2.7k / 1.4k / 0.3k, the launcher on its stand 1.0k / 0.4k / 0.15k. Both sides share them: a boat or a nest of the Kessar Republic is the same mesh under a second name, in tiger stripe (`STRIPED_TOO` in renderer.js). Two sheets, so a map loads only what it has: the boat's 2048 and 768 (0.96 MB on a phone, 1.8 MB on a desktop), the emplacements' 1024 and 512 (0.42 and 0.49 MB). The nest's gun is the side's own jeep gun, so a map with a nest needs the jeeps' sheet as well. Sixteen of them close by add 2.0 ms a frame on a GTX 1080 for the boats (the old ones 1.5), 1.7 for the nests (1.5) and next to nothing for the launchers. `BF.oldBoat` and `BF.oldNest = true` draw the ones before (`boat_*` and the emplacements' primitives, still there). Learnt: copies that share one place on the sheet have to face the same way, or the side baked in the shade turns up in the light (the nest's end bags were black on one side); and a pane as thin as glass is dropped at the lighter levels, so there it is two single faces. **The strike rounds' bomber and the hill bunkers' heavy flak done 12-25** (`bomber.py`, meshes `sb_*`; `hflak.py`, meshes `hf_*`; `strikes.py` sets them on one sheet): 5.8k / 2.4k / 0.8k and 3.8k / 0.9k / 0.35k triangles with all their moving parts, both sides from the same meshes as the boat is. One sheet, 2048 and 1024: 1.45 MB on a phone, 2.0 MB on a desktop (both sizes), wanted in strike rounds only. The bomber wears its side's vehicle paint with the pattern 2.4 times larger than a tank's (`CAMO_SCALE` in renderer.js: at a tank's it looked speckled on 31 m of aircraft), and its back and tail guns follow their gunners. Its levels change 2.2 times further out than a ground vehicle's. The flak's post in the pillbox under it is modelled too, its periscope turning with the turret. Sixteen of them in view add 1.8 ms a frame on a GTX 1080 for the bombers (the old ones 1.1), 2.2 for the flak (0.8); a round has one hill bunker at most. `BF.oldBomber` and `BF.oldFlak = true` draw the ones before; the scenery's raids still fly those bombers (`bb_*`). Learnt: a wire as thin as an aerial breaks into dots from any distance, so only the original has it; and a wall that ends straight under a dome leaves a sliver open along the top. **The armoured train done 12-25** (`train.py`, meshes `atr_*`): 940k triangles in the originals of the locomotive and the gun wagon, and with bogies, axles, coupling and guns 11.1k / 4.0k / 1.2k for the locomotive (the old one 2.0k / 0.8k / 0.1k) and 15.7k / 5.2k / 1.5k for a wagon (3.7k / 1.5k / 0.85k). One sheet for both, 2048 and 1024: 1.9 MB on a phone, 3.2 MB on a desktop (both sizes), wanted only on maps with a railway; 1.5 MB of meshes before packing. The whole train close by adds 1.0 ms a frame on a GTX 1080 over the old one (1400x860, one measurement in a round on seed 19). Its wheels turn as far as it has run, the gunner's step, back-rest and shield go round with the 30 mm, and the gun and its gunner are tilted with the wagon up a grade (`trainGun` in `models.js`, which the drawing and `writeRider` both use); the barrel still points where the shot goes: exactly along the train, within 0.04 degrees fired flat to the side and 0.9 at full height to the side on the steepest grade (5.5%). `BF.oldTrain = true` draws the one before (`at_*`, still loaded). Learnt: what turns has to be looked at turned right round, against what stands beside it - the back-rest's posts and a corner of the step had gone through the wagon's wall; and a side that stands out over the deck's edge needs an underside at the lighter levels too. Found, not changed: `seatMuzzle` and the gunner's camera turn the 30 mm's pivot (3.2 m ahead of the wagon's middle) about the wagon's middle with the turret, so laid square to the side the shots start and the camera sits about 4.5 m from the gun as drawn. That was so before. All the vehicles on the list are done | L |
| 2f. TAA as the desktop default? | **Done 12-25, as Auto's second step down, not its first:** grass, leaves, soldiers and vehicles go back their own way (`TAA_FS`, `VEL`, `noteMover`), the picture rebuilt from 1/1.25 or 1/1.5 a side before any effect is given up. Same frame time as 80% with FXAA + MSAA, every effect kept, a full-size picture, steadier in motion than what it replaces; MSAA stays the top step (steadier in tall grass). Phones, tablets and Intel's integrated graphics as before. Not yet timed on an Intel laptop: if it pays there, `INTEL_D3D11` gets it too | M |

**Done when** the same six stills, on Opus Crossing and one other biome, need no excuse, and `BF.bench` shows no
regression over 0.5 ms on the M1 and none on the Intel laptop.

## Stage 3: The feel of a fight - M

1. **Sound, by the listener's own notes.** Re-rate first: the ratings are from 11-24 to 12-01 and several sounds have
   changed. Then bring up what is still 3 or under, by how often it's heard: our own rifle ("Redo"), others' rifles by
   range, impacts, hit markers, hurt, grenade, vehicle explosion, crumble, the knife. (M)
2. **Bodies make sound:** cloth and kit by gait, effort on a vault or landing, breath after a sprint, a voice when hit
   and when dying. (M)
3. **The effects pass** in the lab's Effects tab, in order of use: muzzle flash, impacts by surface (the chips are
   plain cubes), blasts in stages, collapse dust, vehicle fires. (M) *Done 12-25:* smoke and dust lit as balls,
   not discs; the grenade's screen, steam and bullet dust no longer flat white at noon; skewed chips and a jet of dust;
   an explosion's fire before its smoke; the doubled `wreckFire`; ragged muzzle flashes and cannon blasts, as easy to
   spot at range as before; a falling house's dust rolling out along the ground. *Left:* a rating of each in the lab.
4. **Rumble** on gamepads. (S)
5. **A mix pass** on a laptop's and a phone's speakers: own weapon and near threats over everything. (S)

**Done when** no sound heard every minute rates under 4, and every effect in the lab has a rating.

## Stage 4: The first ten minutes - M

1. **The first view.** The spawn stood against a parked helicopter, facing its hull. HQ spawns look at the front, with
   a clear few metres ahead. (S) **Done 12-22** (`shared/lookout.js`): at every base nobody deploys in or against a
   parked vehicle, and a player looks toward the nearest flag to take, from a spot where that view is open.
2. **Marker clutter.** Flags, vehicles and names stack on each other and on the centre prompt, and show through walls
   at full strength. Merge what overlaps, fade what's far or behind walls, keep a clear zone round the crosshair. (M)
3. **Proving ground** (`polish-plan.md` 4f): a private match with harmless bots and a short guided run, offered once to
   a new profile. (M)
4. **A round that opens** (4b): four seconds over the map, the flags named, one radio line. Skippable. (S-M)
5. **Weapon bars** on the deploy screen wrap mid-line and are hard to read: one row each. (S)

**Done when** a new player in a playtest captures a flag and enters a vehicle in their first ten minutes, unhelped.

## Stage 5: Options people expect - M

None of these exist yet: key and button remapping, sensitivity per zoom, stick curve and dead zone, crosshair colour
and size, colour-blind team colours, subtitles for callouts, HUD scale, one reduce-motion switch for shake, bob and
blur. (`CONTROLS` in `input.js` already generates the controls sheet, so remapping starts there.) The settings panel is
one long list; split it into tabs while adding them.

**Done when** the game can be played left-handed, on a pad with changed buttons, and with red and green told apart.

## Stage 6: One more round - M

1. **Play of the round** before the round-end card, from what the killcam already records. (M; a protocol change)
2. **An announcer per faction** for the round's turns: flag lost, tickets low, transport inbound. (S-M)
3. **Show the soldiers:** all six classes are hand-made now. When you're happy with them, turn on the round-end line-up
   and the deploy portrait. (S)

## Stage 7: The map set - L

Three of the ten curated maps are saved (Opus Crossing, Hillside, Coast) and only Opus Crossing is in the default
rotation; the other four slots are still generated. Finish Hillside and Coast into the rotation first, then one map at
a time to your brief: dressing at the flags, a signature view, an hour and weather that suit it, balance by parameters.
Runs alongside the other stages, since much of it is yours in the editor.

## Stage 8: The box - S-M

A 30-second trailer (needs a free camera / photo mode, `polish-plan.md` 4g), the desktop app's icons, and the nudge to
keep your profile code (`profile-plan.md`).

---

## Order

**0 → 1 → 2a, 2b → 4 → 3 → 5 → rest of 2 → 6 → 8**, with 7 alongside. Stability first because it undoes everything
else; 2a and 2b next because they are the most visible change for the least work; then the first ten minutes, because
nobody sees the rest without them.

## Left out on purpose

New modes, vehicles, weapons, showpieces and war scenery; a transport other than WebSocket; bigger maps. Each makes
more to polish. `showpieces-review.md` already found the scenery past what players notice.

## Decisions for you

1. **The freeze:** no new features until Stage 5 is done? *Recommended.*
2. **HD textures:** 1K by default, 2K as the choice? *Recommended:* a quarter of the download and memory, and it
   already fixes what was seen.
3. **The soldiers:** are they good enough to show (6.3)?
4. ~~**TAA** as the desktop default (2f), once it has motion vectors?~~ It has, and is what Auto falls back to (2f).
