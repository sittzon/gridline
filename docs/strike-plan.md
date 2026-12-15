# Strike mode: bombers against a defended base: plan

A second game mode beside conquest. The two sides play different roles. The **attackers** start in the air with a
fleet of bombers, and they win by flattening the **defenders'** base. The defenders shoot the bombers down with
anti-aircraft guns that sit in fortified **AA bunkers**. Bombs can't hurt the bunkers, so only ground troops can take
them or knock them out. That gives one round two fronts that depend on each other: the air war over the base, and the
infantry fight for the bunkers that decides how much of the sky is safe.

This plan covers the design, what exists to build on, the problems to solve first, the phases, and the decisions.

**Status (branch `strike`): phase 1 built.** `mode` in the match rules (`server/rules.js`; 600 m maps only, the
match lobby's Mode picker filters its map list), `STRIKE` in `constants.js`, the round state and its three endings in
`server/game.js` (`startStrike`, `updateStrike`, `strikeResult`; the tickets mirror the base and the bombers, so old
readers of them follow), placeholder targets and integrity in `server/strike.js` (the buildings nearest the
defenders' HQ), the commander's and admin's `bomb` command (`BF.bomb(target | { x, z, yaw, down })`), the snapshot's
strike part (protocol 131), the HUD's BASE % / BOMBERS and its `#strikeBar`, the round-end card's line. Tests:
`test/strike.test.js`. Launch config `gridline-strike` (port 8089, Bitter Saddle). Not yet: the history and
commanders naming the mode, `KW.BOMB`'s kill feed icon.

**Phase 2 built:** the base (`shared/gen/base.js`, `strikeLayout`): a strike round's map is the level with the
defenders' base laid out on it after generation, its own file (`'<key>!strike<team>'`: `strikeLevel` in
`server/strike.js`, `Game.levelFor`, `MapFiles.build` / the map worker; a saved map decoded and laid out), so conquest
maps and their fingerprints never see it, and a new round whose defenders change loads the other side's. Seven
targets - command block (value 4), hangar (3), fuel tanks, ammo bays, control tower (2 each), barracks and radar mast
(1.5) - on the first free site out from the defenders' HQ (30-240 m, at least `keep` 60 m nearer their HQ than the
enemy's; dry, off roads, level within 5 m, clear of what's built, spawns, flags and masts; trees and loose props on
it cleared - their colliders left dead, so no id moves), each free-standing destructible blocks like the fort's walls
(a roof strip on the wall tops), drawn by surface (`BASE_LOOK` in `renderer.js`). All seven on every 600 m map tried
(alpine and archipelago, both sides), ~30-60 ms a layout. `map.base`; the server's targets are its. A defending
engineer standing still by a downed block rebuilds it (`mendBase`: the lowest in reach first, every `STRIKE.mend`
5 s; `E.RESTORE`, the HUD's BASE bar).

**Phase 3 built:** the flyable bomber (`VT.BOMBER` 12, `VDEF[12]` 'HB-4 BOMBER', `stepPlane` / `PLANE` in
`shared/vehicles.js`, predicted for its pilot like a helicopter; protocol 132). The scenery raids' model (`writeBomber`),
four seats: pilot, bombardier (both drop the one load of 8 bombs, `VW[7]`, `shared`; the bombardier's view down from
the nose), a top turret and a tail gun (`face` / `arc`). Throttle on W / S between `min` 36 and `max` 58 m/s, it turns
toward the view at most `speed / R`, banking; climb on Space, dive on C, `ceil` 340 m; nobody flying it, it sinks and is
lost; into the ground or anything built, lost (`ev.impact` 99, `afterVehicleStep`), its crash a big blast. **Air zone
deviation:** positions on the wire reach +-512 m, so the bombers fly within `STRIKE.air` (490 m) - a plane nearing it
turns back by itself - not the plan's ~1400 m; no wire change for positions. The bounds guard doesn't count planes.
Attackers deploy **Bomber** (`BOMBER_SPAWN` 96, `boardBomber` / `launchBomber` in `game.js`): a free seat in one in the
air (the pilot's first), else the next off the reserve as its pilot - one every `STRIKE.sortie` s, at most `inAir` up,
in from the zone's edge on their side at height, heading for the base; the reserve is spent at take-off, `aloft` the
bombers alive. Bailing out is leaving it (the parachute arms over 8 m). Bombs (`PROJ.BOMB` 9) fall with the plane's
way on them; the bombsight (`bombFall`: where a bomb let go now lands) marks it for the pilot and bombardier. The rearm turnaround is the load's reload (20 s since the playtest of 2026-12-15; it was 60).

**Phase 4 built:** the AA bunkers (`shared/gen/base.js`, after the targets): `STRIKE.bunkers` (3) on a ring
`bunkerR` (70-220 m) out from the defenders' HQ - the first toward the enemy, the others `bunkerSpread` either side,
else anywhere on the ring - each a pillbox (8 x 8 m, 1 m walls with a firing slit, a door toward the base and one
toward its pit, a roof slab) beside an open gun pit, all indestructible (hp 0: a bunker is taken, never bombed). **They
are the strike map's flags** (`f.bunker`, titled AA Bunker): the conquest flags' poles go dormant and `data.flags`
is the bunkers, so capturing, spawning at a held one (the forward spawn), the flag row, the ground bleed and the bots'
flag weighing all work as they are. The defenders start holding them all (`startStrike`). Each pit holds a **FLAK
pit** (`VT.FLAKPIT` 13: the FLAK-2's turret on a pedestal, `fixed`, `airproof` - bombs and falling bombers can't hurt
it, small arms and rockets can - its spawn's `flag`): its seat only its bunker's holders may take (`takeable`); when the
bunker changes hands it turns theirs and the other side's gunner is put out; it comes back its holders'. **Radar
warning:** the holders see enemy bombers within `STRIKE.radar` (280 m) of a bunker they hold on the minimap, the M map
and over the world (`onRadar` in `hud.js`); our own bombers always (`planeMark`). Protocol 133. 2-3 bunkers on every
600 m map tried, both sides. The plan's spotting of targets for the bombsight and the yard's mobile FLAK-2s are left
for later; the bunkers are boxes, not yet a Blender model.

**Phase 5 built:** the bots and the balance (`server/bots.js`, `BOT_STRIKE`). Attackers deploy into a bomber `air`
(40%) of the time, and only when one can be boarded now (a free seat aloft, or the next sortie due); the rest fight on
the ground for the bunkers. A bot pilot (`thinkBomber`) flies runs: it picks the target worth most as it stands, by how
much a stick breaks (a heavy block soaks bombs up), steers for the release point (the target less the bombs' throw,
`bombFall`), holds `alt` (150 m) over the ground `look` m ahead, lets the whole load go centred on the target as the
sight comes on its line, then extends `out` m past it to one side and comes round (a bot boarding a bomber with a
seat free past the pilot's takes the next off the reserve as its pilot). Gunners aboard shoot at what's in reach. A
defender at a bunker takes its gun `gun` (75%) of the time; at a flak gun it leads a bomber (by its flight time,
`lead` + skill x `leadSkill`) out to `flak` m. A defending engineer goes to the nearest downed block of the base
within `mend` m and rebuilds it (job `'base'`), first thing if deployed by one. **Flak against bombers:** a flak round
bursts within its radius + `STRIKE.flakReach` (3 m) of the airframe (its 31 m of wing, not its middle), each burst
vehDmg x `flakK` (1.7), less the further off (`flakNear` in `game.js`). Tuned in whole bot rounds (16 bots, 600 m maps):
bomber hp 1600, 8 bombs a load (`blockDmg` 320, `blockRadius` 5), a 60 s rearm, `inAir` 2 - the rounds split both
ways, 9-15 minutes, ~5-10 bombers shot down a round. **Tuned again (2026-12-15)** after the heavy flak, the bunkers'
tanks, jeeps and HMG nests and the attackers losing their HQ: at `inAir` 2, reserve 10, `flakK` 1.0 the attackers won
13 of 36 bot rounds (South Gate, Bitter Saddle, Quiet Bend; 16 and 17 bots; each side attacking half), 22 of the 23
defender wins on the clock with 5-7 bombers unused - starved of time, not airframes, ~3 shot down a round. Now `inAir`
3, reserve 7, `flakK` 1.7: 37 of 72 (51%), ending on the base 37, the reserve 22, the clock 13, a median 10 minutes,
~5 bombers shot down a round, so the flak decides rounds. (`inAir` 3 alone: 25 of 36.) Tests: the bot pilot's runs, the flak gunner, bots boarding only
what's boardable, the bot engineer.

**Phase 6 built:** sound and naming. A bomb whistles down (`audio.bombWhistle`: its fins' shriek falling from
1.5 kHz as it comes, swelling to the end, over a rush of air) once a bomb, as it's first seen, if it will land within
260 m of the listener, at most one every 0.35 s (`bombWhistle` in `main.js`, its fall stepped as `bombFall`'s); the
defenders hear an **air-raid siren** (`audio.airRaidSiren`: a wail rising, holding and falling twice over ~16 s, off
in the distance) when their radar - a bunker they hold - picks up an enemy bomber, at most once a minute
(`strikeSiren`). The kill feed names a bomb `BOMB`. The stats carry `mode` and the round's `strike` (attacker,
integrity, reserve, aloft: `info()`, the lobby's summary), which both commanders show beside the biome; a strike
round's history record carries `mode: 'strike'` (a conquest round's stays as it was).
**The air war counted (2026-12-15):** each round tallies the bombers sent up, the bombs dropped and those that burst on
a standing target (within its footprint and the blocks' blast reach, `bombLanded`) and the bombers lost (`S.air`, sent
at the end of the snapshot's strike part), shown on the round-end card as `AIR WAR · 5 SORTIES · 31/48 BOMBS ON TARGET ·
3 BOMBERS DOWN`; each soldier's own - sorties flown as pilot, bombs on target, bombers downed (`st.sorties` /
`bombsOn` / `downed`) - in their round summary (`E.SUMMARY`'s last three bytes). Music: the cues need nothing of their
own - the losing and last-stand beds follow the tickets, which in a strike round are the base's integrity and the
bombers left. Telemetry: a strike round's samples carry `raid` (the blasts and blocks felled in the window), and
`npm run telemetry` sets the frame p95 and hitches of the windows with 20+ blocks down beside the quieter ones.

## The round

- **Sides.** Team 0 and team 1 swap roles every round (`Game.attacker`), so a series (`roundsToWin`) is fair and both
  nations fly. In a one-round match, the side that attacks is drawn from the seed.
- **Attackers.** They spawn in a bomber that is already flying, at the edge of the air zone (see Airspace), as the
  pilot, the bombardier or a gunner. They can also jump from a transport and land by parachute near a bunker. When a
  bomber is hit badly, its crew can bail out, and once they land they become ground troops. A bunker the attackers
  hold becomes their forward spawn.
- **Defenders.** They spawn at the base (it is their HQ) and at the bunkers they hold. They crew the AA guns, fight
  over the bunkers, and repair the base (engineers mend damaged targets, see Targets).
- **Attackers' resource: airframes.** The attackers have no tickets. They have a **reserve** of bombers
  (`STRIKE.reserve`, e.g. 10). Each bomber shot down or crashed uses one. A new bomber takes off every
  `STRIKE.sortie` s, up to `STRIKE.inAir` in the air at once. Infantry deaths cost nothing, so the ground fight stays
  open and doesn't drain the air war.
- **Defenders' resource: the base.** The base's **integrity** is the share of its target value still standing.
- **Win.** The attackers win when integrity falls to `STRIKE.flatten` (e.g. 25%). The defenders win when the reserve
  is used up and no bomber is left in the air, or when the clock runs out (`STRIKE.secs`, e.g. 15 min). The round-end
  card, history (`why: 'base' | 'reserve' | 'time'`) and commanders show which one happened.
- **HUD.** The two ticket bars become **BASE 63%** and **BOMBERS 7 + 2 aloft**. The flag row lists the bunkers (as it
  lists the train's hold) with a gun icon.

## What it builds on

- **Round state and winning** are in `Game.update` (the ticket bleed every 2.5 s) and `checkRoundEnd` in
  `server/game.js`. Strike adds a second branch there, chosen by `this.mode`. It does not change conquest.
- **Match rules** (`server/rules.js`: a closed schema, `DEFAULT_RULES`, `gameOptions`) get `mode: 'conquest' |
  'strike'`. `S.MATCH` already carries the rules to the client. Player-made matches only (see Decisions).
- **Held positions** are already built, as the armoured train's hold (`this.holds`, `holdContested`, `E.HOLD`, the
  snapshot's hold list after the flags, `takeable` on the train's gun seats, `TRAIN_SPAWN`). An AA bunker is the same
  thing: it is taken by standing inside it, only its holders can man its gun, and its holders can spawn in it.
- **Flak** exists: the FLAK-2 (`VT.AA`) with its proximity fuse (`Game.flakNear`). Fixed emplacements (`VT.HMG`,
  `VT.ATGUN`, `fixed` in `VDEF`) show how to make a gun that doesn't drive.
- **Destruction**: buildings made of blocks, the support graph run on the server only (`settleStructures`, collapse
  sent in `DESTROY` with bit 15), craters (`deformCrater`), patching the static instances in place on the client
  (`patchStatic`). Bombs are big blasts through `explode`, so the existing destruction does the visible work.
- **Parachutes and drops**: `CHUTE`, `leaveVehicle` arming the chute over 8 m, the transport pass and the Airdrop spawn
  (`shared/flyover.js`, `AIRDROP_SPAWN`, `jumpTime`). Bailing out of a burning bomber uses this as it is.
- **The bomber model and sound**: `build_bomber` (`bb_body`, `bb_mark`, `bb_glass`, `bb_dark`, `bb_prop`; ~4.5k
  triangles, each side's colours), `writeBomber` in `models.js`, `audio.plane`. The scenery raids
  (`shared/bombers.js`) already work out a stick of bombs on a ballistic arc to the ground as drawn (`bombAt`,
  `hits`). The flyable bomber reuses the model and those maths.
- **Helicopter flight** (`stepHeli` in `shared/vehicles.js`, predicted for the pilot, `HELI_FUEL`, tilting hitboxes
  in the lag-compensation history) is the pattern for a predicted aircraft.
- **The map is the server's.** The base and the bunkers are map data that the server builds and sends. Clients never
  build them again (see Invariants in `CLAUDE.md`).

## Problems to solve first

1. **Scale.** A 400 m map is ~8 s of flying at bomber speed. A real bomb run needs a long straight approach, and a
   bomber needs room to turn. Physics clamps everything to `map.hardBound` (~540 m from the middle on a 400 m map),
   and wire positions reach only ±512 m. So:
   - **An air zone.** Aircraft get their own bound, `map.airBound` (`STRIKE.air`, ~1400 m from the middle). They are
     clamped to it, not to `hardBound`, and the bounds guard (`updateGuard`) skips them while airborne. The skirt's
     ring and the far land already draw out to the horizon, so there is ground under them.
   - **Wider positions for aircraft.** Vehicles of an air type are encoded at ±2048 m (i16 at 1/16 m, or a type flag
     choosing a wider field). This changes the protocol. A bomber far out doesn't need centimetre precision.
   - **An arcade flight model with a tight turn.** Cruise ~45-55 m/s, a sustained turn radius of ~250-300 m, a
     climb and dive that are slow and heavy. It feels like a bomber, but a full circuit takes ~40-60 s.
   - **Altitude.** A bomb run is flown at 120-250 m, well over `HELI_CEILING` (80 m). The bombers' ceiling is their
     own (`BOMBER.ceil`, ~300 m).
2. **"Can't be destroyed from the air."** Bunker boxes carry a new flag, `airproof`. `explode` and the shell and
   rocket paths ignore them for anything fired by an aircraft (bombs, helicopter rockets). The blast stops at their
   faces, so the crew inside is safe too. Whether ground explosives can destroy a bunker is an open question. The
   default in this plan is **no**: a bunker can only be **captured** or **silenced** by killing its crew.
3. **Prediction.** The flight model lives in `shared/` and is predicted for the pilot exactly like `stepHeli`. Bombs
   are server projectiles. The client draws their fall from the drop event with the same ballistic function, so a
   bomb lands where everyone saw it fall.

## The bomber (`VT.BOMBER`, 12)

- **Seats**: pilot (flies, throttle, opens the bay), bombardier (the **bombsight**: a view straight down and ahead
  with the predicted point of impact from `bombAt`, wind ignored or quantized; releases a stick), two gunners (dorsal
  and tail turrets as turret data in `VDEF`, `twin`). Bots can fill any seat. A human pilot alone can also drop the
  bombs (a simpler sight on the pilot's HUD), so a bomber doesn't need two players.
- **Load**: `BOMBER.bombs` (e.g. 12) in sticks of 1-6, `gap` between bombs. A bomber that is empty flies out of the
  air zone and is "rearmed": it leaves the map and doesn't use up a reserve airframe. It is back in the queue after
  `STRIKE.turnaround` s, with the same crew if they stay aboard (the screen goes black over the turnaround and shows a
  timer).
- **Damage**: a hull HP pool plus four engines (`v.eng[4]`). Flak near an engine damages it. A dead engine burns
  (`fx.jetTrail`), takes away thrust and pulls the plane toward its side. With two dead on one side, or the hull
  gone, it **goes down**: it spirals and its crew gets a bail-out prompt (the parachute arms at once). The wreck hits
  the ground as a large blast, and it can hit the base.
- **Hitboxes**: a `hit` list fitted to `bb_*` (fuselage, wings, tail, engine nacelles as their own boxes). They tilt
  with the plane, as the helicopter's do.
- **Drawing and sound**: `writeBomber` with the bay doors on a hinge (a model change: `bb_bay`), the props from the
  throttle, navigation lights, `audio.plane` per bomber with Doppler, the bombsight's own overlay. A chase camera for
  the pilot and an interior view for the gunners. There's no full cockpit at first.
- **Model**: `build_bomber` gets the bay doors, turret rings and a level-of-detail check at the distances it's now
  seen from (it was built for ~800 m+).

## The base and its targets

- **Where.** The defenders' HQ becomes the base. A generator pass on the server (`shared/gen/base.js`, its own
  stream) lays out a compound round the HQ yard on level ground. On the alps and the archipelago, it goes on the HQ's
  island or the valley floor.
- **What.** 6-10 **targets**, each a destructible block building with a value: hangars (large, cheap per block), a
  fuel depot (tanks that burn on a hit, `fx.flare` / `fx.convoySmoke`), an ammunition dump (a chain explosion when it
  goes), the command bunker (high value; heavy, but not airproof), a radar mast, barracks, a control tower.
  `map.base = { hq, targets: [{ kind, boxes: [ids], value }] }`.
- **Integrity** = the sum, over the targets, of each target's value times the share of its block volume still
  standing. The server works it out from `map.alive` whenever a `DESTROY` touches a target's boxes. It goes into the
  snapshot as one u8 per target (or one u8 in total plus a per-target bitmask for the map's markers).
- **Repair.** An engineer standing at a damaged target brings blocks back one at a time (`restoreBox`, as mending the
  rail; `E.RESTORE`). It's slow (`STRIKE.mend`), so a base can't be patched as fast as a stick takes it down, but
  defenders on the ground have something to do between raids.
- **How it's built.** It is generated **after** `generateMap` and before encoding, only for a strike round
  (`strikeLayout(data, seed)` on the server), so conquest maps and their fingerprints don't change. A strike round of
  a level has its own map file and hash. Saved maps can carry an authored base later (the editor's objects, a `base`
  field in `mapcheck`'s schema).

## The AA bunkers

- **Placement.** `STRIKE.bunkers` (3-4) on a ring 90-180 m out from the base, spread so they cover the approaches. Each
  stands on high, level, dry ground with a way for infantry to approach it. There's at least one that the attackers
  can reach from a likely drop zone.
- **Structure.** A low reinforced concrete pillbox, half dug in, with an open-topped gun pit or a slot for the gun on
  its roof, two entrances, firing slits and a short trench. Its boxes are `airproof` and indestructible to bullets.
  The capture zone is its interior and the gun pit. It is a Blender model (`build_aabunker`) over ghost box colliders,
  like the fort's gatehouses.
- **The gun.** A fixed twin flak gun (`VT.FLAKPIT`, 13: the FLAK-2's turret on a pedestal, `fixed`, with the same
  rounds and proximity fuse). Only the holding team can take its seat (`takeable`). It has a **radar warning**: the
  holding side sees bombers on the minimap within `STRIKE.radar` m of a bunker it holds, which is the "detect" in the
  brief. Losing bunkers blinds the defenders as well as disarming them.
- **Taken.** It is held like a flag and the train (`holds`): it's taken at a flag's rate by soldiers inside, and
  contested while an enemy is inside. When the attackers hold it, its gun is theirs (it is no use against bombers,
  but it shreds infantry crossing open ground), it is their forward spawn, and its radar stops helping the defence.
  An attacker standing near can **spot the base's targets** for the bombers, which adds a marker to the bombardiers'
  sights. (Built: B at a target within `STRIKE.spot.range` in sight marks it for every attacker for `spot.secs` -
  `spotBase` in `game.js`, `E.SPOT` kind 2, a bracket with its name and distance on the HUD, larger aboard a bomber;
  attacking bots on foot spot what's in reach, and a bot pilot goes for a marked target first, `spot.pick`.)
- **The defenders' other flak.** The base also has 1-2 FLAK-2s (`VT.AA`) parked in its yard. They are mobile and
  vulnerable (bombs kill them), so the bunkers matter more than the yard.

## Bots

- **Defender bots** man the bunker guns first (as the train's holders man its guns), then retake lost bunkers (weighed
  as flags in `pickFlag`), then repair (`pickJob` 'mend' on targets).
- **Attacker ground bots** go for the nearest bunker the defenders hold, and the commander's orders pull them to one.
- **Bot bomber crews.** They don't fly with a full controller at first: a bot pilot flies a scripted **bomb run**
  (pick a target, approach from the side with the fewest defended bunkers, fly a straight leg, release, climb out,
  circle back), worked out by a small planner on the server. It sends the same inputs a human pilot would, so it's
  still the shared flight model. Bot gunners fire at nothing until defenders get fighters (open question).
- **Bot AA gunners** lead their target using the fuse time and adjust their aim with the skill level (`BOT_SKILL`),
  so `bots <level>` tunes the air war too.

## Protocol and data

Every step below bumps `PROTOCOL_VERSION`:
- the vehicle types 12 and 13 (the type field already has a 4th bit), and the bomber's state (engines, bay, load) in
  the gunner's and pilot's full vehicle state (`writeVehFull`);
- the wider air positions;
- the mode and attacker side in `WELCOME`, and the round state's strike part (integrity per target, reserve, aloft,
  clock) in place of tickets;
- `E.BOMB` (a stick's release: plane, first bomb's position and velocity, count, gap), so clients draw the falling
  bombs. The bursts come as the existing blast and destroy events;
- the map file's `base` and `bunkers`, `airproof` on boxes, and `mapcheck`'s schema for both.

## Phases

1. **The mode's frame.** `mode` in the rules and the admin / commander `map` command (`map 99 strike`), roles that swap
   each round, the strike round state and win checks, the HUD's bars, round-end card, history and commander, using
   placeholder targets (the HQ yard's existing boxes) and a console hook that drops bombs (`BF.bombAt` → admin
   command), so the scoring and destruction can be felt before anything flies. Tests: `test/strike.test.js` (roles,
   winning by each route, integrity from destroyed boxes).
2. **The base.** `shared/gen/base.js`, targets, the integrity calculation, repair, the generated map's `base`
   (mapcheck, map file, fingerprint unchanged for conquest). The atlas draws the base so sites can be checked across
   seeds and biomes (done: both sides' bases on every 600 m level, targets and bunkers, and a Strike bases line on the
   card).
3. **The bomber.** The flight model in `shared/vehicles.js` (`stepBomber`), the air zone, wider positions, seats,
   bombsight, sticks of bombs, damage and engines, bail out, crash, prediction tests in the style of the helicopter's.
   The model's bay doors and turrets. Playable by hand against a base with no AA.
4. **The bunkers.** Generation and placement, `airproof`, the model, the fixed flak gun, the hold mechanics, gun seats
   only for holders, the radar warning, forward spawn. At this point the mode can be played by humans end to end.
5. **Bots.** AA gunners, the bunker fight, repair, scripted bomb runs. Then trial rounds at even and odd bot counts
   (team 0 then has a bot more) with both sides attacking, as `CLAUDE.md`'s level balance asks.
6. **Finish.** Sound (the bombs' whistle, the flak barrage's density, the air-raid siren at the base when the radar
   sees bombers), music cues, the model lab (done: `show:bomber`, and `show:bunker-box` / `-round` / `-hill` - the lab server lays
   out Bitter Saddle's strike base, `/lab/api/bunkers`, and the game dresses each one, `BF.debugBunkers`), telemetry (a raid's particle and
   destruction cost on a phone: a stick of 6 on a town-sized base is the new worst case for `patchStatic` and the
   support graph), the scoreboard's air stats (sorties, bombs on target, bombers downed).

## Balance knobs (all in `STRIKE` / `BOMBER`, per level where needed)

Reserve, sortie interval, aloft limit, turnaround, bombs per load and blast size, target values and their mend rate,
the flatten threshold, the clock, flak damage and fuse, bunker capture rate, number of bunkers and their ring radius.
Like conquest's `respawn`, saved maps can carry their own (`saved.strike`; done: `reserve`, `inAir`, `sortie`, `secs`,
each optional, `STRIKE_RULES` in `levels.js` the ranges, `Game.strikeRule`; set in the level editor's Balance on a 600 m
map; the strike part of the snapshot ends with `inAir`, so the deploy screen's Bomber row names it).

## Risks

- **Performance.** Sticks of large blasts over a dense base. Each stick is several `settleStructures` runs and
  static patches a second, plus lots of particles. Measure on the iPhone early (phase 1, with the console bombs).
- **Fun on a small map.** If the bomb run is too easy, the ground fight doesn't matter. If it's too hard, the
  attackers starve. The bombsight's accuracy and the flak's lethality near held bunkers are the main dials. Phase 1's
  console bombing and phase 3's no-AA runs should settle a target number of runs per kill before bunkers exist.
- **Few humans.** With 4-8 humans, most bombers are bot-crewed. That makes the scripted bomb run the main thing to get
  right, not an extra.
- **Desync of aircraft far out.** Precision drops at ±2048 m, but nothing collides out there. Keep the prediction
  test at the air zone's edge.

## Decided (2026-12-15)

- **No defending fighters.** The defenders meet the bombers with flak alone, as decision 4 below has it.
- **Bunkers: bombers can destroy them, ground explosives can't.** This replaces decision 3's "captured, not
  destroyed" and the `airproof` rule in Problems 2: a bunker stands against grenades, rockets and shells, and only the
  bombers' bombs bring it down.
- **Built (2026-12-15): it breaks as a building does, and a ruin is gone for the round.** (A first take - a health bar
  worn down by bombs and a ruin drawn over the whole bunker - was dropped for this.) A bunker's concrete is blocks
  (`shared/gen/base.js`: the square and hill pillbox's walls in 2 m pieces, its roof slab in 2.15 m panels, the pit's
  walls in 2 m pieces; the round one's invisible rows; each `STRIKE.bunkerHp.block` hp, 450 - over a bomb's `blockDmg`, so
  two bombs close together break a block) marked `bombOnly`: only a bomber's bombs damage them (`damageBoxesInRadius`'s
  `bomb`; `damageBox` never), and what they held up falls as a house's does (the support graph). Its floors, racks, a
  hill bunker's mound, tunnel and buried back (`BUNKER.hill.buried`) stand. Its health is the share of its concrete (by
  volume) standing (`map.base.bunkers[].boxes`, `checkBunkers` in `game.js` after every destruction); under
  `ruin` (0.55) it's a ruin for the round: its guns (the pit's FLAKPIT, a hill bunker's heavy flak) wrecked and never
  back (`v.gone`), its radar dark, nobody rebuilds it, still a flag to take and deploy at; the pilot whose bomb did it
  gets `score` (400). A hill bunker's heavy flak goes as soon as its turret's block falls with the roof. The snapshot's
  strike part ends with each bunker's health (u8, 0 a ruin); the flag row draws a bar over each bunker's token and
  strikes a ruin through, *AA BUNKER B DESTROYED*. The client's dressing hangs off its blocks (`bunkerBlocks` /
  `bunkerPieceGone` in `main.js`, as a target's: a piece goes with a block it's part of, or with the one it rests on),
  cached on which stand; a bombed round bunker is drawn in finer pieces (its ring in 72 segments, its slab and dome in
  rings of sectors laid along the dome's curve), whole as it was built. In the model lab and an untouched bunker
  nothing changed. Bot pilots weigh the bunkers as targets beside the base's (`BOT_STRIKE.bunker`). Bombed in a test
  each fell to 3-4 sticks aimed at it.

## Decisions (2026-12-10)

1. **Player-made matches only.** Strike is a mode picked in Create match (the match lobby's rules), never in the house
   rotation. No `map:foo!strike` level keys; the admin / commander may still start one in a player-made match.
2. **600 m levels only** (alpine winter, alpine summer, the archipelago, and any saved map of that size). The match
   rules refuse strike on a smaller level, and the map list in the match lobby offers only those while strike is
   picked. A strike match's own rotation keeps to them.
3. **Bunkers are captured, not destroyed.** A bunker taken is worth more than a bunker blown up: it changes hands back
   and forth, and its gun and spawn go with it.
4. **No fighters** until the mode plays well without them; the bombers' gunners get a seat and a gun, but bots in them
   stay quiet.
5. **A slow ground bleed.** While the attackers hold a majority of the bunkers, the base loses `STRIKE.bleed`
   (0.4% a 2.5 s step: ~10% a minute) of integrity as a pressure on the defenders, never below
   `STRIKE.flatten` + 10: the last stretch must come from the air.

## After the first playtest (2026-12-10)
- **The bunkers dressed:** each bunker's ground is levelled to its floor (`levelSite` in `shared/gen/base.js`) and the client dresses it from primitives (`drawBunkers` / `writeBunker` in `main.js`): concrete detail, open steel doors, camouflage by the biome, sandbags, a net, mast, periscope, searchlight, and the pit's racks, crates and spent cases. The colliders are unchanged.
- **The bunker gun's camera:** over the gunner's shoulder inside the pit (`PIT_CAM`). Further back, the pillbox's roof filled the view whenever the gun faced away from it. It rises and closes in as the gun elevates, so the sky is clear.
- **Bugs:** a rifle hit on a bunker gun or a bomber did NaN damage (types missing from `RIFLE_VS_VEH` / `VMASS`), so engineers mended the gun for ever. No airdrop in a strike round. The pit gun's enter radius now reaches from the pit door.

## After the second playtest (2026-12-11)
- **Three kinds of bunker** (`BUNKER` in `shared/constants.js`): each base gets one of each where there's room, in an order from the seed. The square `box` is the original. The `round` one is bigger: a 12 m pillbox under a slab and a shallow dome, with a cupola, and a round gun pit. Its walls are rows of hidden colliders that the client draws as a smooth ring. The `hill` one is the square layout dug into a slope, its back uphill and buried under an earth mound. It has no back door; the way in is through a gap in its pit's far wall.
- Grass no longer grows up through the bunkers' floors and pits.

## After the third playtest (2026-12-11)
- **No HQ for the attackers:** they deploy into a bomber, by the airdrop (in a strike round the transport planes are the attackers' alone, whatever the server's `AIRDROP`), on a squadmate or the squad beacon, or at a bunker they've taken. With nowhere on the ground, a soldier, bots included, waits for the airdrop.
- **The bomber row:** greyed out and unpickable while no bomber has a free seat and none may take off. That's when `STRIKE.inAir` are up or the sortie timer is running; the row says which (`2 IN THE AIR`, `NEXT IN 12 S`), as a squadmate in a firefight does. If it was already picked, the deploy waits for a seat. The seconds to the next take-off ride at the end of the snapshot's strike part (protocol 134).
- **HMG nests round the bunkers:** two more by each, the defenders', facing out of the base, kept off the ways in.
- **Z-fighting:** the camouflage blotches each sit on a layer of their own, with no two at one height; there are no blotches under the steel lintels or the round bunker's plaque; the pit's duckboards stop short of the crate and trestles; the formwork joints sit on their walls; the round dome's rim is sunk into its slab.

## After the fourth playtest (2026-12-11)
- **Bunker sites:** each candidate is scored (`siteScore`, `BUNKER.site`): no building, target or other bunker within 28 m (else 14), and a better score the further off what's built is, the fewer trees within 30 m, the more it stands over the land round it or on a hillside (the ground within 45 m rising and falling), and the nearer its aim. Box and round bunkers may now terrace into slopes of up to `terrace` m across their footprint. Trees are felled within `STRIKE.bunkerSky` (22) m and every other one thinned to `bunkerThin` (40) m. Over 16 layouts, the nearest building went from 32 m to 49 m on average and the trees within 30 m from 39 to 5.
- **HMG nests** spread round each bunker a third of a turn apart, counting the flag's own; 44 of 48 bunkers get three, the cramped rest two.
- The bomber row was already pickable while a bomber in the air has a free seat; it's held only when none does.

## The targets dressed (2026-12-11)
The base's seven targets had been plain blocks. `public/js/targets.js` now draws over them from primitives, each piece tied to the blocks it touches, so a bombed target loses its dressing along with its walls:
- **Command post:** firing slits under concrete hoods, a steel door, a sandbag blast wall, whip aerials, a dish, vents, a sandbagged lookout, a net and a generator.
- **Hangar:** an arched tin roof, boarded ends, ribbed sides, clerestory windows, a band of the side's colour, sliding doors run out at the sides, and a workbench, drums and crates inside.
- **Fuel tanks:** drawn round, each over a rounder octagon of three blocks a level (the colliders changed from two), with bands, a dome, a caged ladder, valves and a header pipe.
- **Ammo bays:** strapped and stencilled crates, sandbags on the walls, warning signs, and a camouflage net on poles.
- **Control tower:** three storeys of windows, a glazed cab with a balcony, a beacon, aerials and a windsock.
- **Barracks:** windows down both sides, a door with its step and lamp, a pitched tin roof and a stovepipe.
- **Radar mast:** a lattice, a ladder, a railed platform, warning lamps, guy wires, an equipment cabin, and a head turning live.

A doorway now leaves out only the wall column nearest it; the command post's and barracks' doorways had been two columns, 4 m wide. A target carries `y`, its floor.

## The flak the defenders' alone, armour at the bunkers (2026-12-11)
- **The flak is the defenders' alone.** Attackers can't take any anti-aircraft gun in a strike round: neither the bunkers' guns nor the FLAK-2s (`takeable`; the client offers no seat). Taking a bunker silences its gun and puts its crew out, and the gun stays the defenders'. Before, the attackers had turned it on the bombers' escorts.
- **Armour at each bunker.** Each bunker has a defenders' tank and jeep beside it, on level ground 16-40 m out (`extraVehicleSpawns`).

## The bunkers sunk into the ground (2026-12-11)
The square and round bunkers had stood on the ground like houses. Now each sits down in an earth bank made of the terrain itself (`shapeBank` in `shared/gen/base.js`). The first try drew the bank as slabs over hidden collider columns; it looked ugly, full of odd triangles where slabs met the ground.
- **The bank:** the terrain's nodes round the bunker are raised to `bermAt` (`constants.js`). It reaches 1.3 m up the pillbox walls, under the firing slits, and 0.9 m round the gun pit, easing away over 5 m (3.5 m round the pit). It is cut at the front door and between the pillbox and the pit. It gets the map's own ground: grass, texture, snow.
- **Under the bunker:** the grid is 2.5 m and the walls 1 m thick, so a node raised just outside a wall would slope the ground up through the floor. The nodes under the bunker are solved down instead, the deepest first, until the ground keeps under every floor (sampled every 0.25 m). The walls reach below the lowest node.
- **Floors:** the round bunker's room and pit, both kinds' pits and the way to them get floors over the lowered ground.
- **Firing step:** a step 0.7 m wide and 0.5 m up runs round each pillbox's inside, clear of its doors, with a seat in each corner of a square one. The ground may rise under it to the walls, so the bank meets them more closely. The pit's ready racks and crates are solid for the same reason.
- **Snapped to the grid:** a square bunker's corner sits on a node, so two of its walls lie along grid lines and the bank meets them exactly. The other two scallop a little between nodes.
- **Ground:** the pad under the bank is levelled flat out past its foot.

## START waits for new rules (2026-12-11)
Choosing a new mode in the match lobby builds its map in a worker. START pressed meanwhile began the countdown, the rules change then gave up, and the match played the old map. START is now refused while the rules are made ready (`game.rulesBusy`, set by `Lobby.setRules`).

## Hill bunkers dug deeper, and their heavy flak (2026-12-11)
A hill bunker is bigger than it looks now:
- **Its tunnel** (`digTunnel` in `shared/gen/base.js`, `BUNKER.hill.tunnel`): a door in its back wall opens on a corridor `flat` m long. Stairs (`tread` / `rise`) then climb up under the mound and the hillside behind it to a landing that comes out on the slope (`exit`, `top`, `steps` in `map.base.bunkers[].tunnel`), at most `most` m from the bunker. Every hill bunker on the maps checked has one, 16-35 steps.
- **Shaping the ground for it:** the heightfield can't hold a hollow, so the two rows of grid nodes inside the corridor's walls are lowered under its floor. The earth over the tunnel is put back as ghost columns (`cover`), which the client draws as boxes sheared to the slope (`writeTunnel` in `main.js`). The client also draws the lamps, a handrail and the exit's steel frame and sandbags. Over the first metre of the stairs the roof rises with them, so there's headroom going up.
- **Its heavy flak** (`VT.HFLAK` 14, `VDEF[14]`, weapon `VW[8]` 88MM, `KW.HFLAK`; protocol 135): an armoured turret on the pillbox's roof (`HFLAK_AT`, a solid collider under it) with a long barrel firing a fused shell (`fuse` 13 m, `radius` 9) at the bombers every 2.2 s.
  - It's aimed **only from inside**: its gunner's post is the periscope column in the pillbox under it (`remote`; `entryOf` gives the post as the place to get in, `enterDy` keeps the roof out).
  - Like the other bunker guns it belongs to the defenders alone.
  - Its camera sits over the turret (`HFLAK_CAM`).
  - Bots walk in to the post along the spawn's `via` waypoints (through the pit and in at the pit door) and man it with the flak logic.
- **The roof:** a hill bunker's roof carries no camouflage net now. Its searchlight and the mast's guys are moved clear of the turret.
Tests: `test/strike.test.js` (the tunnel is clear and its ground lies under its floor; the heavy flak).

### Playtest: the bombs read from the air (2026-12-15)
The user: hard to make out whether bombs were dropping at all, let alone where. A bomb now bursts as its own `BOOM.BOMB` (a far bigger burst and boom, protocol 138) and its release is heard; the bombsight shows the whole stick's footprint, ON TARGET with the target's name when it straddles one, BOMBS AWAY, the bay reloading, and which way to look when it's off the screen; each bomb's burst is marked with a cross for 9 s. A bot pilot with a player at the bombsight flies at the target that player looks at, on a longer straight run in (`BOT_CREW`), and leaves the release to them. Three bombers in the air at once (`STRIKE.inAir` 3) was already the rule.
