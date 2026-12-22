# Sling loads and the heavy-lift transport

Two pieces of work in one run:

1. **A new transport helicopter.** The UH-12 (`VT.TRANSPORT` 7) is replaced by a tandem-rotor heavy-lift helicopter
   modelled on the CH-47F Chinook. It keeps a made-up name, as every vehicle in the game has one (working name:
   **HC-40 HAULER**).
2. **Sling loads.** The transport's pilot can hook a ground vehicle (jeep, tank, IFV, AA gun, boat) and carry it on
   cables ~10 m under the helicopter. The load swings like a real one and pulls on the helicopter. Its crew stays
   aboard. It can be set down gently, or let go: a short drop does nothing, a longer one damages it, a high one
   destroys it.

Phase 1 can ship alone. Phases 2-4 make one feature and go out together (one protocol bump). Phase 5 adds bots, and
phase 6 is tuning and documentation.

---

## What is there today (what the plan builds on)

- `VDEF[7]` in `shared/vehicles.js`: `heli: true`, six seats (pilot `w: -1`, two door gunners, three troops), its
  own `fly` constants (slower response, climb, sidestep, lean), `radius` 3.2 (one sphere for the hull against
  structures in `stepHeli`), `half` [1.4, 1.4, 5.6].
- `stepHeli` is an arcade model: the velocity eases toward a target from the input, with fuel, a ceiling and a single
  hull sphere against boxes. With no pilot it falls (`vy -= 9.8 dt`). The server's `afterVehicleStep` turns
  `ev.impact` into damage (`HELI_CRASH` with no pilot; otherwise over 15 m/s for ground vehicles and 9 m/s for
  aircraft).
- **Prediction:** the driver (seat 0) predicts their own vehicle with `stepVehicle` from `writeVehFull`, the full
  state that only occupants receive. Every other occupant, and everyone else, sees vehicles interpolated from the
  20 Hz snapshot, which already carries pitch and roll (i8 each).
- The two teams' vehicles share their mechanics and differ only in their models (`TANKS` / `HELIS` tables in
  `models.js`, `build_transport` / `build_transport_b`).
- The transport pilot has no weapon (seat 0 `w: -1`), so **FIRE is free** for the pilot. Using it means no new
  `BTN` bit is needed.
- `SEATS_MAX` is 6, a limit of the wire format. The new helicopter stays within it.

---

## Phase 1: the HC-40 heavy-lift helicopter (done, protocol 141)

Built as planned, with these changes: the hull is five spheres of 1.75 m (and the same five circles for other vehicles), the rotor blade strike was left out, the ramp is shut in flight unless the ramp gunner is aboard (level then), and the transport's pad is 7.5 m across instead of 6 so the longer fuselage fits.


### Model (`build_transport` / `build_transport_b`, rewritten)
- **Vael (team 0):** the Chinook's shape. A long box fuselage with rounded corners (~15 m; scaled down from the real
  15.5 m to ~13.5 m so it fits the HQ pads and the 400 m maps), a raised aft pylon carrying the rear rotor, the
  forward rotor over the cockpit, fuel sponsons along the lower sides, four-wheel landing gear (two fixed forward,
  two aft), a rear loading ramp hinged at the floor, a crew door forward on the right, a row of square windows,
  and **three cargo hooks under the belly**: forward, centre and aft. The forward and aft hooks are the ones used,
  and two hooks keep a load from spinning, as on the real aircraft.
- **Kessar (team 1):** the same mechanics in a different shape, for example a slab-sided tandem with a stepped
  cockpit, wheel spats and twin exhausts on the aft pylon. Its rotor heads, seats, hooks, ramp hinge and gun
  pintles stay in the same places (the invariant for team makes).
- Meshes are one per surface, as the other vehicles are: `hc_body` / `_glass` / `_dark` / `_gear` / `_ramp` (on its
  hinge) / `_hook` / `_hub` / `_blade` (three blades on each head, turned in opposite directions) and the `hcb_*`
  set. LODs come from the usual `lod_object` path. Previews with `--only transport --preview dir`. The model lab
  gets them through `GROUPS` and `VEH`, with the ramp as a part (`partAt`).
- The tail rotor goes away (`heli_trotor` is no longer drawn for type 7). `drawHeli`'s rotor code learns about two
  heads (positions in the `HELIS`-style table for type 7: `hubs: [[0, 4.3, -5.4], [0, 4.9, 5.2]]`), with blades
  drooping at rest and a disc blur at speed, the same as the AH-9.

### Mechanics (`VDEF[7]`)
- New `half` / `cy` / `enterR` from the model. A **chain of hull spheres** (`hullSpheres: [-4.5, 0, 4.5]`, r 1.9)
  in place of the single 3.2 m sphere in `stepHeli`: with one sphere, a 13 m fuselage would pass through walls at
  both ends. This is general code, and the AH-9 keeps its single sphere.
- The rotor discs (r ~7 m, overlapping in the middle) get a **blade strike**: a rotor disc into a wall or a tree
  damages the helicopter. This is optional; the hull spheres are the must-have.
- The `hit` list in the hull frame, fitted to both makes as was done for the AH-9 (cabin, both pylons, sponsons; the
  aft pylon counts as rear). `test/hitbox.test.js` gets the new boxes.
- **Seats (six):** pilot (cockpit, right), two door gunners (the forward right crew door and the left escape-hatch
  window, `HMG`-style pintles), and three troops on the side benches. As an option, the third troop seat becomes a
  **ramp gunner** (`w: 1` on the ramp's edge, exposed, `cam: 'gun'`), which is the Chinook's signature position.
- **Handling:** heavier than the UH-12 (the `fly` block: response 0.5, climb 4.8, sidestep 9, lean 2.0), hp 1100,
  `maxSpeed` 32 (a Chinook is fast for its size).
- **Ramp:** down while on the ground with nobody at the controls or with the engine idling, up in flight (the
  client's own; no wire bits). Troops get in through the ramp: `ENTRY` in `main.js` gets the ramp as the way in.
- **Audio:** a tandem-rotor voice in `audio.engine` for type 7, a deeper and slower beat with two rotors slightly
  out of phase (the Chinook's "whup-whup"). Checked in the sound lab with a new scene, `transport-hover`.
- **Protocol:** bump it, because the hull collision and hitboxes change what prediction and shots compute.

### Tests
`test/vehicles2.test.js` (new dimensions, seats), `test/hitbox.test.js`, prediction determinism for type 7, the
model lab's checks (`node tools/model-lab/checks.js --only veh:transport`).

---

## Phase 2: the sling in the shared simulation (`shared/sling.js`, new) - done

Built as planned, with one change found by its tests: the helicopter is given only the dynamic part of the cable's pull, never the load's weight (its rotor carries that; the flight model's `SLING.climb` / `speed` / `resp` say how well). Given the weight as well, a tank dragged the helicopter down to the ground. The load takes the whole position correction and the helicopter is moved through its speed alone. Nothing sets `v.load` yet: that is phase 3. Measured: the swing's period 6.37 s against 2π√(L/g) = 6.35 s; with a tank the HC-40 climbs at ~2 m/s and flies at ~16 m/s, with a jeep ~4.5 m/s and ~26 m/s, empty 6.5 m/s and 30 m/s.


Everything that moves the load or the helicopter has to run identically for the pilot's prediction and for the
server, so it lives in `shared/`.

### Constants
```js
export const SLING = {
  len: 10,              // m of cable, hook to the load's lift point
  window: { r: 3.5, lo: 2.5, hi: 22, speed: 3 },  // pickup: hook within r m sideways of the lift point, lo-hi m above it, slower than speed m/s
  deploy: 0.8,          // s for the cables to reach the load once hooked (client animation; the load is attached at once)
  drag: 0.15,           // air drag on the load (1/s), which damps the swing
  twist: 1.6,           // the two hooks pull the load's heading toward the helicopter's (1/s)
  drop: { safe: 8, wreck: 22 },   // m/s at touchdown: up to safe nothing, then damage rising to destroyed at wreck (~3 m and ~25 m of free fall)
  release: 0.35,        // s FIRE must be held to let go in the air (pressed once on the ground, or with the load resting on it)
};
// per type: may it be lifted, its mass against the helicopter's (the flight model's penalty), where the cables meet it
VDEF[t].sling = { mass, lift: [x, y, z] }   // jeep 0.25, boat 0.3, IFV 0.6, AA 0.9, tank 1.0 (see the open questions)
```

### State
- On the helicopter: `v.load` (the load vehicle's id, or -1).
- On the load: `v.slung` (the carrier's id, or -1), and its own `x y z vx vy vz yaw pitch roll`, which already exist.

### `stepSling(heli, load, map, dt, ev)`, called from `stepHeli` while `heli.load >= 0`
A position-based pendulum, stable at 60 Hz:
1. The hook point: the helicopter's position plus its belly hook (between the two hooks) turned by yaw, pitch and
   roll.
2. The load: gravity, air drag (`SLING.drag`, relative to the air, using the wind's drift if wanted) and integration.
3. **Cable constraint:** if the lift point is further than `len` from the hook, it is put back on the sphere and the
   outward velocity removed. A cable can't push, so a load above the sphere's surface is slack and falls freely.
4. **Back on the helicopter:** the impulse the constraint took out of the load is given to the helicopter in the
   ratio `m = sling.mass * K` (K is a tuning constant; the arcade flight model fights back). This is what makes a
   swinging tank tug at the helicopter and an emergency stop throw it forward. The target-velocity controller in
   `stepHeli` then pulls the helicopter back, so it stays flyable.
5. **The flight model under load:** climb × (1 − 0.55 m), `maxSpeed` × (1 − 0.35 m), `resp` × (1 − 0.4 m), and a
   lower ceiling. Fuel burns faster (`HELI_FUEL` climb rate × (1 + m)).
6. **The load's attitude:** its heading eases toward the helicopter's (`twist`, the two hooks), and its pitch and roll
   follow the cable's angle in its own frame (half of it, damped). This is what the snapshot's pitch and roll carry,
   so others see the swing and the hitboxes tilt with it (`hullTilt` uses them for a slung load).
7. **The load against the world:** its hull circles against `queryBoxes` (pushed out and slowed; `ev.loadImpact` for
   the server's damage), and the ground and water as a floor. A load resting on the ground goes slack, so a pilot can
   lower it until it rests and let go with no drop at all. Dragging it along the ground slows the helicopter.

Use only `Math.sqrt` and `+ − × ÷` in the constraint (not `Math.hypot`), as the parked-push code does. Prediction
must agree to the centimetre.

### Falling free (after release)
A released load is `v.falling = 1` with the velocity it had (it keeps the swing). `stepGround` / `stepBoat` already
fall under gravity; the touchdown speed goes to `ev.impact`, and the server's table applies (below). Water: a boat
lands safely, while a tank or jeep dropped into the sea floods as it does now.

### Tests (`test/sling.test.js`)
- The swing period ≈ 2π√(L/g) (6.3 s for 10 m) and its decay with `drag`.
- An accelerating helicopter: the load trails behind at the expected angle (tan θ = a / g).
- Slack: a load resting on the ground puts no force on the helicopter.
- Stepping the pair twice from a copy (`copyVehicle`) gives identical floats (determinism).

---

## Phase 3: the server - done (protocol 142)

Built as planned. Changes: the drop thresholds are by speed for this game's 18 m/s² ground-vehicle gravity (`drop.safe` 10 m/s, about 3 m; `drop.wreck` 30 m/s, about 25 m), and a load's crew lose up to `SLING.crew` (90) hp. A load hanging with no one flying the helicopter is let go at once, and so is one whose vehicle respawned at its depot. Boats dropped on land, and a load's damage from a crash or explosion while swinging, aren't specially handled yet. The client reads the new bytes (`v.slung` in its snapshot vehicles, `loadV` in the full state, E.SLING onto the event timeline) but doesn't use them yet: that is phase 4.


### Hooking (`Game.trySling(p)`)
- The pilot of a type-7 helicopter presses **FIRE**. The server looks for a liftable vehicle inside
  `SLING.window` under the hook: alive, `VDEF.sling`, not already slung, not fixed, cable car, train, aircraft or
  burning wreck. **Any team, with or without a crew**: hooking an enemy tank with its crew inside is allowed, which
  is the point. Its team doesn't change.
- If one is found, `heli.load = load.id` and `load.slung = heli.id`. The load's driver input no longer moves it
  (stepped only through `stepSling`). Its gunners can still fire: a jeep's MG gunner can shoot from under the
  helicopter. `E.SLING` (u8 heli, u8 load, u8 kind: 1 hooked, 0 released, 2 lost) goes to everyone.
- **Letting go:** FIRE held `SLING.release` s in the air, or a press with the load resting on the ground. Also
  automatic: the helicopter destroyed, its pilot leaves or is killed (a load can't be carried without a pilot; the
  helicopter falls anyway), or the load destroyed. `loadDropper` remembers the pilot and their team for the kill
  credit.

### The tick
- `processInput` for the pilot steps the helicopter, which steps its load. `updateVehicles` skips the load's own
  `stepVehicle` while it's slung, and the helicopter's step (with no pilot, the server's own) carries it.
- The load's occupants: `syncOccupant` as for any vehicle, so they ride along.
- Exempt while slung: return to depot when abandoned (75 s with no crew), vehicle-against-vehicle shoving (it isn't on
  the ground), roadkill pushing; `findParked` / `parkedPush` (a slung load is never parked).
- The out-of-bounds guard counts for the load as for any vehicle: carrying one past the line wrecks it after 10 s,
  along with its crew.

### Damage
- **Touchdown after a drop:** below `drop.safe` nothing; then damage rising to `hp + 1` at `drop.wreck` (squared, as
  `HELI_CRASH`). The crew take half the vehicle's damage share as their own (`KW.DROP`, new, kill weapon 26). A load
  destroyed or a crew killed by a drop credits the pilot if it was the enemy's vehicle (its own side's: a team kill,
  counted as any other).
- A load dropped onto soldiers or vehicles: crush (`KW.DROP`) for soldiers under its hull, and the impact shared out
  for a vehicle under it.
- **Swinging into things:** `ev.loadImpact` over 9 m/s damages the load (and the helicopter takes a share through the
  cable).
- **A load shot at** takes damage as usual, and if it's destroyed while slung it goes as a burning wreck under the
  helicopter for a moment and then the cable lets go (`kind 2`).

### Leaving a slung vehicle
`leaveVehicle` arms the parachute for anyone leaving a slung load over `CHUTE.arm` above the ground (it currently arms
only for `!D.ground`). A crew whose tank has been hooked can bail out, which is the counterplay.

### Wire (protocol bump)
- `writeVehFull` / `readVehFull`: `u8 load` and `u8 slung` (255 none), then, **for the carrier's pilot**, the load's
  full state (x y z vx vy vz yaw pitch roll as f32) so the pilot predicts both bodies.
- The snapshot's vehicle entry: one more u8, the vehicle that carries it (255 none). This is the link others need to
  draw cables. Its pitch and roll are already sent.
- `KW.DROP` 26, `E.SLING`.
- The wire test's GOLDEN changes (the extra bytes); refresh it deliberately.

### Tests
`test/sling.test.js` (server half): hooking inside and outside the window, an enemy tank with its crew hooked, crew
carried, bail-out with the parachute, release on a press and hold, release on the pilot leaving and on the
helicopter's death, drops at 2, 10 and 30 m (none, damage, destroyed), the guard, no return to depot while slung,
prediction (a replay of the pilot's inputs matches the server's helicopter and load within 1 cm).

---

## Phase 4: the client - done

Built as planned, with these differences. The pilot predicts the load with the helicopter (`G.predLoad` /
`G.prevLoad` / `G.loadVisOff`, `syncPredLoad` / `predLoadFor` in `main.js`): a test steps the full state's copy beside
the server for 3 s of flight and they agree to under a micrometre. The load's crew needed no prediction change:
`stepVehicle` already only lays a slung vehicle's gun, so its driver draws it interpolated (`!(G.predVeh.slung >= 0)`).
The rig (`drawSlings` / `drawSling` / `reelSlings`): a cable from each hook to a yellow spreader bar up the cable from
the load, four legs to its corners, all grown out of the hooks over `SLING.deploy` when the load first shows as slung
(`rv.slingT`), and two empty cables reeled back up over 1.6 s after it's let go (`rv.reelT`); `BF.debugSling = [{ heli,
load, at }]` draws it between two `BF.debugVehicles`. The pilot's sight (`slingSight` in `main.js`, `drawSlingSight`
in `hud.js`): seeking, a bracket on the nearest liftable vehicle within 32 m (ENEMY marked), a cross on the ground under
the hook and what's left to do (*LOWER 3 m LEFT*, *SLOW DOWN*, *HOOK READY*); carrying, the ring where it lands if let go
now (its fall under the ground vehicles' 18 m/s^2) and *SAFE DROP* / *DROP DAMAGES* / *DROP WRECKS*, FIRE's hold filling
an arc round the crosshair (`G.slingHold`). Prompts: *Hook the tank*, *Hold to drop* / *Unhook*, and in the load *Lifted
by an enemy transport* with *Bail out*. `E.SLING` plays `audio.sling` (the winch paying out and the hook snapping shut;
the release's clunk) and the notices. Left out: the hook camera, the cable's creak bed, the downwash over the load and
the touchdown sound (a drop that hurts already shows its damage).

### What phase 4 was to do

- **The pilot's prediction:** `G.predVeh` gets `G.predLoad` (a copy of the load from the full state), stepped
  through the same `stepSling`. The pilot draws its own load from the prediction, so the cable between the predicted
  helicopter and its load stays taut and steady; an interpolated load would trail 100 ms behind and the cable would
  stretch.
- **The load's crew:** seat 0 of a slung vehicle doesn't predict (`G.pred.seat === 0 && !slung`); it interpolates the
  vehicle as a passenger does. The camera follows the interpolated vehicle, and the driver's view gets a small swing
  of its own. The HUD reads *LIFTED BY ENEMY TRANSPORT*, or *IN SLING*, with the bail-out key.
- **Drawing it:**
  - Two cables from the forward and aft hooks down to a spreader bar, and four legs from it to the load's corner lift
    points (`VDEF.sling.lift` and its corners per type), drawn as thin `rod`s. Taut while carrying; a slack cable
    sags as a catenary.
  - On `E.SLING` kind 1, the cables pay out from the hooks to the load over `SLING.deploy` s; on release they reel
    back up under the helicopter and are stowed.
  - The rotor wash over the load (`fx.downwash` at the load's position when it's near the ground) and dust under the
    hook while hovering for the pickup.
- **The pilot's HUD:**
  - Over a vehicle in the window: *[FIRE] HOOK TANK* (`promptText`, with `kbd`). Outside it but near: a hook marker on
    the ground under the hook and a bracket on the nearest liftable vehicle, with a range and height cue (*LOWER 3 m*,
    *LEFT 2 m*).
  - Carrying: the load's name and its weight bar, and a **drop marker**: where the load would land if let go now,
    coloured by what would happen (green safe, amber damaged, red destroyed), worked out with the same table, as the
    bombsight's stick is. *HOLD [FIRE] RELEASE*.
  - An optional **hook camera**: a picture-in-picture looking straight down from the belly, as the real cargo-hook
    station has. It costs an extra view, so put it behind a setting and leave it out of phase 4 if it's expensive.
- **Sounds:** the winch and cable clank on hooking, the cable's creak and the load's wind noise while swinging (a quiet
  bed, `amb`), the release's clunk, and the load's touchdown by its speed (a thud, a crash, the explosion).
- **Notices:** *TANK HOOKED*, *JEEP SET DOWN*, *LOAD DROPPED* to the pilot; the enemy crew's warning; the kill feed's
  icon for `KW.DROP` (`icons.js`).

---

## Phase 5: bots - done

Bots had never flown a helicopter (a bot in a pilot's seat bailed out; they rode behind human pilots), so phase 5
added a bot pilot for this one job (`planFerry` / `thinkFerry` in `server/bots.js`, `BOT_FERRY`). A bot spawning within
90 m of a free HC-40 of its side (30% of the time; not in strike rounds) looks for an empty friendly ground vehicle
(not a boat) within 130 m of it, and a destination: the held flag nearest a flag it doesn't hold, set down 25-40 m
from it on the side away from that flag (where bots spawning there take it), else 90-130 m short of the nearest flag
it doesn't hold, at least 120 m from where the vehicle stands, on level dry ground clear of what's built
(`dropSpot`). Both legs must clear the ground (plus the load hanging under) under the loaded ceiling (`legClear`), so
the high alpine maps get none. It walks to the helicopter and flies: up to the load and over it, FIRE when it's in
the window and slow; cruising 18 m over the highest ground on the leg with the load under it; over the spot, lowered
at 1.5 m/s until the load rests on the ground itself (on a roof it lifts off and tries again), FIRE to let go; then
home to its pad, landed, out. Shot under half its health it sets the load down where it is; after 200 s it gives up.
A bot in a vehicle lifted by an enemy transport bails out once it's over 15 m up (its parachute armed); otherwise
nobody aboard a slung vehicle drives or gets out, and its guns still fight. On in the server (`FERRY=0` turns it off);
off in the `Game` constructor by default, as the airdrop is, so the seeded tests and the wire fingerprint keep their
timings (`ferry: true` turns it on).

In 10-minute 32-bot battles: 2-5 ferries a map (1337, 99, 7, 21), most set down unhurt; now and then one is shot down
on the way and its load falls. Left out: crew boarding before a ferry, and a chance to lift an unmanned enemy tank.

### What phase 5 was to do

- A bot transport pilot with a friendly jeep or IFV standing idle near its HQ while a flag is contested far away may
  ferry it: it hovers over it, hooks it, flies to a landing spot 60-100 m short of the flag (as `landingFor` does for
  boats), lowers it until it rests and lets go. The crew rides along (bots board first; a player driving a jeep that
  a bot pilot hooks gets the same notice).
- Bots in a slung vehicle stay put (their input is ignored), and bail out if the carrier is the enemy's and the load
  is over 15 m up.
- Bots never hook an enemy vehicle at first. Later, perhaps, a rare chance to lift an unmanned enemy tank out of the
  fight.
- Bot gunners shoot at an enemy transport carrying a load, and at the load.

---

## Phase 6: tuning and documentation - done (protocol 143)

Measured on flat ground with the shared simulation (no player at the controls yet: the feel is still to be judged in
play). Two changes came of it:
- **The helicopter no longer sinks under a swinging load.** A cable only ever pulls down, so every swing's tug had
  drained the helicopter's height: with a tank, 12 m in 15 s of level cruise and 26 m in the 15 s after stopping, a
  load swung into the ground by surprise. It now gets the tug's sideways part alone; the rotor holds its height, as
  the flight model holds it otherwise (0.0 m lost cruising or stopped, with every load).
- **A swing dies away** (`SLING.damp` 0.2 1/s, on the load's motion relative to the helicopter, so it doesn't trail
  further at speed): a tank stopped from cruise swings out to ~58 degrees and is back under 5 in ~11 s (it had swung
  back and forth for ~25 s). More damping (0.35, 0.5) only made it creep back slower.

Left as they are: the pickup window (r 3.5 m, 6-14 m under the hook, under 3 m/s), the drop table, the loaded flight
model. `npm test`: 605 of 605.

### What phase 6 was to do

- Play the feel with a player: swing size and damping, the tug on the helicopter, the pickup window. The constants are
  all in `SLING` and `VDEF[t].sling`.
- `CLAUDE.md`: a paragraph for the sling (as for the parachute or the train), and the transport's new model and
  seats.
- `npm test` (the full suite: the wire's GOLDEN and the prediction tests).

---

## Phase 7: containers - done (protocol 147)

The shipping containers on the map are hooked, carried, set down and dropped with the same controls and sight as a
vehicle. They are boxes of the map, not vehicles, so one becomes a load for as long as it is off the ground
(`VT.CONTAINER`, ids from `CARGO_ID`, `game.cargo`) and a map box again where it lands, at the angle it hung at.

- **Turning:** its long side comes round to the helicopter's nose the short way and follows its heading; let go, it
  keeps the angle it had.
- **Landing:** on the ground (as low as its lowest corner, at most 1 m into a slope), a roof, a deck or another
  container. Trees and telephone poles in its way are felled: it had come to rest on a trunk's top, 9 m up.
- **Damage:** over 6 m/s it crushes anyone under it, and a vehicle loses `SLING.crush` hp for each m/s over
  `SLING.drop.safe`; gentler, they are moved aside. The container itself can't be destroyed.
- **Support:** one whose support goes (the wall or the container under it) falls (`dropLoose`).

Bots don't carry containers. Not yet judged in play: the feel, and the sound of one landing.

---

## Open questions (my recommendation first)

1. **Can it lift a tank?** A real Chinook lifts ~12 t, and a main battle tank weighs ~60 t. *Recommend yes, for the
   game*, but at a heavy penalty (half the climb, a big swing, ceiling down to ~45 m). The alternative: tanks are too
   heavy, and only the jeep, boat, IFV and AA gun can be lifted.
2. **Name and Kessar's make.** *Recommend* the HC-40 HAULER for both sides, the Chinook's shape for Vael and a
   different tandem shape for Kessar. A real designation (CH-47) would break the game's naming of everything.
3. **Release control.** *Recommend* holding FIRE for 0.35 s in the air (an accidental tap does nothing), with one
   press when the load rests on the ground.
4. **Ramp gunner** in place of the third troop seat? *Recommend yes*: it's the Chinook's signature and costs no wire
   space.
5. **The hook camera**: in phase 4 or later? *Recommend later*, after the drop marker has been tried.
