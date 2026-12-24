# Polish plan: characters, animation, picture, presentation

`aaa-plan.md` was about what the game lacked: sound, loadouts, squad play, vehicles, identity. Most of it is built.
This plan is about finish: how the soldiers look and move, how the picture holds up when you stop and look, and how
the game presents itself from the title to the round-end card.

**What this plan leaves alone.** Gunplay and movement feel, the tank, squad and match play are where the game is
strongest. Nothing here changes `shared/` physics, weapon tables, vehicle handling or the netcode, except where a
step says so and bumps `PROTOCOL_VERSION`. Almost every step is client-only or build-time.

**Priorities, as given:** characters and animation first, then graphics and presentation. Stages 5-6 are what I'd
add to those.

Still open in `aaa-plan.md` and not repeated here: Stage 3's modes (Rush, small infantry modes) and Stage 6 (scale).
Stage 5's leftovers there (firing range, spectator camera, accessibility) are taken up below.

---

## Where it stands

Looked at on 2026-12-13 (`acb7c20`): the model lab (soldiers at full detail in the studio, clips frame by frame, the
first-person rifle), the title, lobby, deploy screen and a first-person view on Opus Crossing at noon, plus the lab's
automatic checks and notes. Stills only, in a throttled preview pane: **nothing below is a judgement of motion at
speed**, which is why Stage 0 comes first.

**Soldiers**
- The body is sound: proportions, the face work (per-soldier faces, expressions, eyes), two factions with their own
  kit. At 3 m the face reads as a person.
- The kit is where it falls short. Pouches and the radio are plain boxes, the carrier has no webbing, straps or
  buckles, cloth has no weave or seams, gloves and boots are one flat tone. Everything answers light the same way:
  helmet shell, cloth, nylon, rubber and skin differ in colour only.
- Seen from the shaded side a soldier is close to one dark shape: nothing lifts him off the background.
- At most two soldiers are drawn at full detail, within 7 m. The 36k-triangle model is rarely what a player sees;
  the 8k one is.
- Nothing on a soldier moves on its own: aerial, pouches, straps, sling (there is no sling).

**Animation**
- 44 clips, every one authored as pose functions in `build_characters.py`. The mocap pipeline is built through to
  "into the game" and ten takes were recorded on 2026-12-04, but `tools/blender/mocap/` has no clip: nothing
  captured is in the game yet.
- With the hands on the rifle by IK the upper body is quiet. In the run the trunk stays upright and square and the
  arms hold one shape through the stride.
- Changes of state are cross-fades: stand to crouch, crouch to prone, getting up, stopping from a sprint.
- No clips for swimming, hanging under the parachute, or lying wounded waiting for a medic.
- Deaths are seven canned falls, settled on flat ground at build time. In play a body doesn't know the slope, stair
  or wall it lands on. The lab's checks flag a pop in six of the seven (frames 0-1 or 4-5).
- First person has one reload per weapon family: no empty-magazine variant, no first draw.

**Picture**
- No ambient occlusion and no contact shadows: shaded ground under vehicles, room corners, and soldiers' feet are
  flat. This is the largest single gap between the picture now and a current shooter's.
- TAA and TAA upscaling exist (`renderer.taa`, `BF.taa`) but aren't the default anywhere.
- Vehicles are clean single-tone paint: no markings, numbers, stowage dirt or mud. The tank drives better than it
  looks.
- The first-person rifle is near-uniform black: steel and polymer barely differ, no edge wear, no markings.
- Grass up close is sparse dark tufts that don't take the ground's colour at the root.
- From the overview cameras (lobby, deploy) water shows a moiré of its wave highlights.

**Presentation**
- The title, lobby and deploy screen have a clear identity (the field-map look) and are laid out well.
- The soldier you are about to play is never shown: class, weapon and attachments are text buttons and bars.
- The kill feed names weapons as text (`[RL-2]`, `[ROADKILL]`). There is one UI sound (`audio.click`).
- Not there: key remapping, colour-blind palettes, subtitles for callouts, sensitivity per zoom, crosshair options,
  gamepad rumble, a place to practise, a photo mode, client error reporting.

---

## The broad view: why the soldier doesn't look alive (2026-12-13)

After the gaits were rebuilt with planted feet, the verdict on the reel was that the baselines mostly looked better:
the new jog and sprint "fly", the aimed walk and crouched advance lost their up-and-down, the crouched advance's
feet look too fast. Planted feet were the wrong thing to chase first. Stepping back, the soldier falls short as a
whole in six ways, in the order they cost:

1. **The upper body is a turret.** The rifle is fixed to the aim, the arms are solved to the rifle, so from the hips
   up nothing moves with the stride at any pace: a soldier jogging holds the gun shouldered and dead level. There
   are no carry states (patrol or low ready when not about to shoot, port arms at a sprint), and the weapon has no
   weight: it doesn't bounce, lag a turn or settle. This is most of "floating", more than the legs.
2. **No weight.** The hips' rise and fall is small and smooth, a footfall doesn't arrive anywhere (no give at the
   knee that reads, no drop of the trunk, no jolt in the kit), and starts, stops and turns have no anticipation or
   overshoot. My gait rebuild made this worse: it cut the hips' travel (run 9 cm to 5, sprint 9 to 4) to keep the
   legs in reach.
3. **No imperfection.** Every stride is the same stride; left mirrors right; a standing soldier's aim is as still as
   a tripod's. Nothing sways, drifts, corrects or varies from one soldier to the next.
4. **Nothing follows through.** Kit, sling, aerial, head and shoulders all move as one piece with the pelvis.
5. **The polygons are in the wrong place.** Measured from the model files: on the rifleman 58% of the full level's
   36k triangles are on the head and neck (face, helmet, headset: 13% of the surface) and 13% on the torso and
   pelvis (41% of the surface, where a soldier's shape is: carrier, pouches, belt). On the medic 68% are on the
   head and 5% on the legs. The middle level, the one a player actually sees from 7 to 34 m, keeps the same split
   (48% on the head). So the detail that reads at fighting distance - the kit's silhouette, the limbs' roundness,
   the folds - is the detail that's missing, and the detail that's paid for (pores of topology in a face under a
   helmet) can't be seen. The body wants rebuilding to a budget by what shows, not decimating as it is.
6. **He's seldom seen well.** At most two soldiers within 7 m get the full model; lighting flattens him in shade;
   there is no screen that shows him on purpose.

What works and stays: the blending between poses, the faces, the two factions' identity, hit reactions and falls by
direction, feet on the ground up close, and now feet that hold their place.

**What this changes in the plan.** Stage 1 is reordered round life, not round clips:
- **1a first, and bigger: a layer of life over every state** (in `animate`, so it reaches every clip at once): the
  weapon as a mass on springs, carry states, shoulders against hips, the trunk taking each footfall, breathing,
  aim that wanders and corrects, stride-to-stride variation and a little asymmetry per soldier, the head leading a
  turn. Numbers from a study of measured human motion (`docs/human-motion.md`, being gathered).
- **The gaits get their weight back** inside the path solver: hips on a flight's own curve (a dip through the
  stance, a parabola in the air: 8 cm at a jog, not 5), a slower crouched advance with longer steps. Judged on the
  reel against the baseline; a gait that isn't clearly better goes back to the baseline clip.
- **Stage 2 starts from a re-budgeted body**, before any kit detail: triangles by what shows at 10-30 m.
- The reel gains what it couldn't see: hips' vertical travel, sway, trunk motion and shoulder counter-turn beside
  the foot slide, each against the baseline and against the human figures, so "alive" has numbers too.

---

## House rules for this plan

1. **Phones don't regress.** Every step that costs GPU or CPU is a governor step or a preset level, off at the low
   preset, and is measured with `BF.bench` before and after (`render-opt-plan.md`'s rule).
2. **Soldier work is spent where it's seen**: first-person arms and weapon (always on screen), then soldiers at
   10-40 m in motion (most of what a player sees of anyone), then close-ups (killcam, deploy screen, round end).
   A detail that only shows within 2 m in the lab waits.
3. **Animation is judged in motion, by you, on a reel** (Stage 0), and in numbers: joint ranges (hip extension
   <= 20 degrees, knee <= 135, spine twist <= 30-35), foot slide, pops, ground contact. Exaggerate timing and pose,
   never twist.
4. **One map and one faction first.** Each stage is taken to finished on Opus Crossing with the Vael rifleman, then
   rolled out to the other classes, Kessar and the other biomes.
5. Zero npm dependencies; Blender, mocap and the labs stay dev-time tools.

---

## Stage 0: A yardstick

Work: S-M. Nothing a player sees, but everything after is judged by it.

- **The reel.** A lab page (or `?reel`) that plays fixed scenes with debug soldiers on a fixed camera at a fixed
  time step and records them (`MediaRecorder` on the canvas, or PNG frames): run past at 10 m and at 30 m, start and
  stop, strafe while firing, turn on the spot, stand-crouch-prone-up, vault and mantle, throw, reload, being shot
  from four sides on flat ground / a slope / stairs, getting into a tank, a squad of four moving together. One file
  per scene in `tools/model-lab/out/reel/`, with a kept baseline to play side by side, as the sound lab does.
- **Numbers on the blend, not only the clips.** `checks.js` tests each clip alone. Add the game's own blend
  (`animate` at a speed and way of travel): foot slide in cm/s while a foot is planted, joint angles against the
  limits above, the pelvis's jerk, ground penetration. Printed per scene of the reel.
- **Ten moments.** The shots a trailer would use, each with a console line to stage it (`BF.camOverride`,
  `BF.env`, `BF.debugSoldiers`): deploy fly-in, first contact in town, a tank firing, a wall coming down, a
  helicopter pass, a flag turning, a revive, the killcam, a mast falling, the round-end card. A screenshot of each is
  kept per stage, so "better" is a comparison and not a memory.
- **Known defects, cleared first** (S): the six death-clip pops; the lab's four warnings (`cs_dark`, `ca_dark`,
  `hs_dark`, `hs_boats` levels straying 22-91%); degenerate triangles (`grenade_fuze`, `boat_glass`, `bb_glass`);
  the carrier's angled deck note; the water's moiré from above (fade the wave normals by their size on screen).
  (The airship drifting over the deploy map stays: it's liked there.)

**Status (2026-12-13, branch `polish`).**
- **The reel: built** (`tools/model-lab/reel.js`, `reel-store.js`; CLAUDE.md, "The reel"). `?reel=all` in the model
  lab records 13 scenes at a fixed step (`BF.fixedDt`), each to a video and a contact sheet, and measures the posed
  skeletons every frame; `/lab/reel` plays each scene beside the kept baseline; `node tools/model-lab/reel-store.js`
  prints the numbers and what changed. The blend's numbers are part of it (foot slide, stance share, knee, hip
  extension, twist, the fastest a limb turns, anything under the ground). Not yet in it: vault, mantle and slide,
  throws and reloads, slopes and stairs, a tank being boarded.
- **Its first finding:** at a jog (5 m/s) a foot on the ground slides forward at ~2.5 m/s. `run_gait` is keyed in
  joint angles: the thigh swings 28 degrees ahead to 15 behind over the stance, which carries the foot 0.6 m back
  under the hips while the body travels 1.2 m. The gaits made with `path_gait` (the strafes and diagonals) put the
  foot on a path at the clip's speed; the run and sprint never did. This is step 4's (1c) first job.
- **The baseline's other findings** (13 scenes, kept 2026-12-13; numbers from the Vael rifleman unless said):
  | Scene | A foot on the ground slides (mean) | Also |
  |---|---|---|
  | jog, 5 m/s | 2.5 m/s | stance 33% of the cycle |
  | sprint, 7.4 m/s | 3.7 m/s | stance 18%; a knee to 136 degrees |
  | aimed walk, 3 m/s | 1.1 m/s | |
  | crouched advance, 2.6 m/s | 0.8 m/s | a knee to 140 degrees |
  | turning on the spot | | shoulders 74 degrees round from the hips before the feet step (`animate` allows 1.3 rad) |
  | stand, crouch, prone, up | | a foot 36 cm under the ground on the way up from prone |
  | deaths | | a knee to 158 degrees shot crouched (medic); hands and feet 5-6 cm into the ground at rest |
  | four at 30 m | | feet up to 14 cm into a slope: the foot IK stops at 28 m |
  The slide is the headline: every forward gait is keyed in joint angles and none carries its foot back at the pace
  it's played at. The twist on the spot is the corkscrew the animation rules forbid. The measure itself still needs
  care on slopes and for a body lying down (its stance share there means nothing).
- **Step 4 begun (2026-12-13): the run and sprint rebuilt** (`stride_gait` in `build_characters.py`). Feet on a path
  at the clip's exact pace, contacts of 0.17 s and 0.12 s with a flight between, a heel-kick swing, the hips sitting
  lower than standing all the way round. Every path-solved gait (these and the strafes, backpedals and diagonals) is
  now keyed for each class on its own legs, and each class plays each gait at its own measured pace
  (`classes[c].speeds`): the medic's feet had crept through every contact of every strafe, solved on the rifleman's
  legs. Measured from the files (`node tools/model-lab/gait.js`): slide 0 on all 23 path gaits on all six classes
  (`test/gait.test.js`). On the reel, in the game's blend on sloping ground: a planted foot's slide at a jog
  2.5 m/s -> 0.2, sprinting 3.7 -> 0.4 (what's left is the foot IK on the slope and the 30 frames a second a
  5-frame contact is keyed at). **Not yet judged in motion by you**: play `jog-past`, `sprint-past` and
  `squad-30m` at `/lab/reel` against the baseline. Known flag: the sprint's toes bend 27 degrees in one frame at
  push-off (its whole contact is under four frames).
- **The walk and the crouched advance too** (`walk_gait`, `CROUCH_FWD`): the walk lands on its heel, toes up, is
  lowered flat, vaults over the standing leg and rises onto the ball (1c's "the foot is a foot", for the walk); the
  crouched advance is a path gait like its diagonals. Every upright gait is now solved to a foot's path: slide 0 on
  all 25 on all six classes, from the files.
- **Turning on the spot:** the trunk may turn 40 degrees from the feet (30 of it through the spine), and the feet
  start stepping at 32 degrees and step faster the further there is to go; they had waited until 54 and were only
  dragged from 74. Less still the way a long gun's stance already turns the shoulders. On the reel the shoulders
  against the hips on a quarter turn: 74 degrees -> 37.
- **The reel after these** (the Vael rifleman, a planted foot's slide through the middle of its contact): aimed walk
  at 3 m/s 0.26 m/s (it blends the walk's heel strike with the run's forefoot one at one phase: what's left),
  crouched advance 0.04, start-stop 0.15. Not re-recorded since: jog-toward, jog-by, strafe-ring, stances, the deaths.
- **1b begun: going to ground and getting up** are a clip of their own (`to_prone`: onto the knees, the legs out
  behind, the chest down; played backwards to get up), which the game follows a frame for each share of the way
  down, in place of a cross-fade. On the reel: a foot 36 cm under the ground on the way up -> 7 (what's left is at
  the second crouch-to-stand, on the slope). To come in 1b: stand to crouch as a clip, the stop from a sprint, the
  standing start, turns on the spot as steps of their own, the heavy landing.
- **The layer of life, first cut (2026-12-13)** (`lifeLayer` in `characters.js`; `BF.life = false` to compare): the
  low-ready carry, the weapon's weight (a bounce a beat behind the stride, trailing a turn, wander, breath), the
  trunk folding under each footfall, shoulders against hips, sway, a head that leads a turn, stride-to-stride
  variation, getting winded. Others' view of a soldier only; it need not match that player's own aim. On the reel's
  jog: shoulders against hips 0 -> 8 degrees either way, the trunk's nod 0 -> 5.5 degrees (people: up to 5).
- **The gaits' weight back** from `docs/human-motion.md`: the running hips on a spring-and-arc curve (jog 5.4 ->
  8.0 cm; a person ~8.5; the baseline 9.2), sprint 3.9 -> 6.2 (a person ~6), walk 3.4 -> 4.7 (a person 4.8) at 129
  steps a minute, the crouched advance with longer steps at its old cadence and twice the bob. Feet still planted.
  **Awaiting the eye again**: jog-past, sprint-past, aimed-past, crouch-past against the baseline.
  (The reel's own `bob` reads too high on its sloping stage - 12 cm at the jog, 24 sprinting - since the hips'
  height is taken over the ground under them and the foot IK lowers them for the lower foot: the figures above are
  the clips' own, from `gait.js`. The reel wants a level stage before that number is trusted.)
- **From the second look (2026-12-13):** the jog now lands on its heel (toes 9 degrees up, lowered flat over the
  first fifth of the stance) and the sprint flat-footed - a booted soldier under a load, not a runner on his toes
  (`stride_gait`'s `strike`); both land with the knee already bent ~30 degrees and nearer under the body, where
  they had reached out on an almost straight leg and folded 30 degrees in the first frame of the stance (the snap
  seen from the front); the jog a step slower (171 a minute). Crouched, the gun stays nearer the shoulder (bent
  over a gun at the low ready, the right arm's solve flicked - the likely cause of its snap, not confirmed).
  **Open:** why four at 30 m read better in the baseline. Candidates: the low ready hides the rifle's line, which
  is most of a soldier's shape at that size; quicker, lighter steps; beyond 28 m there is no foot IK, so deeper
  knees sink or float on a slope. `?reel=squad-30m&life=0` records it without the layer, to tell the first apart.
- **Stage 2 begun: the triangles re-spread (2e, and the body's re-budget's first step).** `make_lod` protected the
  whole front of the top 30 cm from thinning (helmet, headset, straps and scarf with the face) and kept the teeth
  and tongue nearly whole; now only the face's skin and eyes are held back up close, and on the middle level the
  body is. A soft sky rim on cloth and webbing lifts a soldier off the background in shade; on a desktop at high,
  four soldiers within 9 m get the full model (two within 7 m before). The kit's own shapes are still boxes: 2b.
  **Done 2026-12-14:** rebuilt with the middle level's head given some back. The full models: head and neck 18-24%
  of the triangles (58% before). The middle level: head 9-12% for 9-15% of the surface, torso and legs about at
  their share; its helmet whole again, the face low but readable at 7 m, where it's first drawn.
  **Faces fixed (2026-12-14, from the user's look in the lab):** the middle level's face was torn - my re-spread
  had taken the protection off its eyes, brows and helmet straps (the git version's middle face was whole) - and
  the far level's eyes were hollow, from before (its remeshed face took the brows' and lashes' see-through card
  materials round one eye, and the eye material's shading round the other). Now: the middle level's face and head
  gear at about their old protection (0.25 / 0.45, the body 0.65), its eyeballs thinned on their own to a coarser
  sphere and its brows kept whole (`make_lod`), the lashes gone from it (under a pixel past 7 m); the far level
  takes no eye, brow or lash material (`make_proxy`; the hair cards' it keeps: without them the medic's and engineer's hair was gone); and every lower level takes its texture coordinates from the source
  faces of its own material (`reproject_uvs`: a brow card on the skin had taken the skin's). Head and neck on the
  middle level 22-30% of its triangles (12-16% of the surface), 48% in the git version.
  **Faster rebuilds (2026-12-13, late):** the build now keeps each class's hidden-triangle answer and its finished
  full-detail mesh (`tools/blender/cache/chars/`, gitignored), and `--stage lods` remakes only the detail levels
  from them. A full build with nothing changed in the body skips the ray-testing; a change to how a level is thinned
  no longer needs a full build at all. Measured: `--stage lods` takes 35 s for all six classes (the full build
  ~55 min) and reproduces the full build's levels byte for byte from the same weights; the cache is 15 MB.
- **Next:** carry states beyond the low ready (port arms at a sprint, a patrol carry), the idles' life (weight
  shifts, fidgets every ~20 s), starts and stops with overshoot, then the body's re-budget (Stage 2).
- **Done:** the water's stripes from above (the sun's pin-point glint on the drawn waves, not aliasing: ripples too
  small to draw now widen the glint once a pixel holds many, and each wave fades by its own size on screen).
- **Open:** the ten moments' staging lines; the lab's four LOD warnings, the degenerate triangles and the carrier's
  deck marks (mesh rebuilds); the six death-clip pops, which go with 1d since the hit's first 0.3 s is what stays
  canned.

---

## Stage 1: Animation

### 1a. Life in the upper body (client only, no new clips) - M
The cheapest large gain: it changes every soldier in every state.
- **The weapon has weight.** The held weapon's frame rides a damped spring driven by the pelvis's acceleration:
  it dips at each footfall, lags a turn, settles after a stop. Same idea as `viewKick`, applied to `RIFLE_AT`.
- **Shoulders against hips.** Clavicles and upper spine counter the pelvis through the stride (a few degrees, inside
  the twist limit); the head stays on the aim while the body moves under it.
- **Sprint carry.** At a sprint the long gun comes off the shoulder to port arms and both arms pump with the
  stride; it comes back up over ~0.2 s. (First person already does this for pistol and launcher; check what third
  person does today before starting.)
- **Lean into it.** Forward lean scales with speed and acceleration; into a turn at a run the body banks a little.
- **Aim that settles.** After a fast turn the weapon overshoots slightly and settles; aimed and still, breathing
  moves the muzzle.

### 1b. Transitions - M
Authored clips (by 1c's method) in place of cross-fades, played as one-shots over the stance blend (the way `MOVE_CLIPS` play):
stand to crouch and back; crouch to prone (hands down first) and getting up (a push, one knee, up); sprint to stop
(a plant step); standing start (a push-off step); 90 and 180 degree turns on the spot; a heavy landing (deep dip,
hand down). Timing must match the sim's stance times exactly so the hitbox and the picture agree: the clip follows
`crouchT` / `proneT`, never the other way round.
*First steps (2026-12-14), before any authored clip:* the crouch's blend on a critically damped spring (`CROUCH_W`,
11/s: ~0.43 s down as before) - the first-order ease started at its fastest in one frame, and the reel's pelvis
jerked at 141 m/s² (now 94, the rest from the prone changes); and `footIK` holds the ankle and the ball of the foot
over the ground (`FLOOR`: 4.5 and 1.2 cm) - blending two clips' joint turns carried a foot 9 cm under mid-crouch
(now 2.1 cm, left in the prone change, where the foot fix is off), 2.4 cm turning on the spot (now 0.2).
Then braking and pushing off, still procedural: a hard slowing from pace dips the knees as a landing does (`BRAKE`:
from 4.5 m/s² of slowing at over 2.2 m/s, the dip 0.035 per m/s² up to 0.42), a hard pick-up from little pace a
smaller one, once each until the pace settles; the lean into a start and back against a stop given more room
(±0.2 / 0.17 rad). On the reel's stop it reads, but faintly: the strides still just shorten to a stand. The real
thing is an authored braking step (the lead leg planted ahead) and a push-off step - next.
*The braking and push-off steps, done (2026-12-14):* two authored clips (`brake_pose`, 14 frames, and `push_pose`, 12,
in `build_characters.py`, grounded 'lift'; `--stage clips --clip brake,push`, ~30 s), played by `animate` as
one-shots (`st.os`, `ONE_SHOT`: in over 0.12 s, out over the last 30%, the stance blend giving way; dropped if he
leaves his feet, crouches, goes down or a move takes over) where the braking dip had been (standing; crouched it's
still the dip). Played in place while the sim slows him, keyed angles alone slid the planted foot at 158 cm/s on the
reel, so each clip's planted windows (`ONE_SHOT_PLANT`) hold the foot where it came down through `footIK`
(`rig.footLock`), giving way once the hips are ~0.45 m past it. Reel: planted slide 7.2 cm/s (the baseline's 9.7),
no pop, the thigh 19 degrees back at most; he plants, sinks onto bent knees and stands, and a start loads and drives.
*Turns on the spot as steps, done (2026-12-14):* procedural, no clip. Past the old threshold (32 degrees off, or 20
once the aim settles) `animate` plans steps (`TURN` in `characters.js`, `st.ts`): each turns the feet up to `most`
(1 rad) over `dur` (0.3 s; `fast` 0.24 with over 80 degrees to go), the root easing round with it; the foot on the
side it turns to first, then the feet in turn until the facing is reached and both are within `home` (3 cm) of
their place under it. Through `footIK`'s lock (`rig.footLock`, now with a `lift`): the standing foot held where it
was set down, the stepping one carried from there to its place under the new facing in an arc, lifted `lift` (7 cm)
at the middle; the hold eases off once the turn is done. The short steps sampled from the walk are gone (they slid
the feet round with the root). A snap faster than the steps still drags the hips round with the aim at the trunk's
40 degree limit, the planted feet pivoting where they stand, and the steps follow. Reel (`turn-spot`): the quarter
turn three steps (left, right, left; 6-9 cm up), the half turn four and a closing one (up to 13 cm), both feet down
between; the shoulders against the hips 73 -> 35 degrees, the pelvis's jerk 36 -> 12 m/s², the foot's slide over
every frame down 33 -> 11 cm/s.

### 1c. Keyed, but to measured motion - L
Decided: the clips stay authored in `build_characters.py`, and the bar is realistic and detailed. Posing by eye
won't reach that, so the method changes: **each clip is built from what human motion measures as, in layers, and
checked against those numbers.**

1. **The source is data.** Published gait kinematics give every joint's angle through the cycle for walking and
   running at a range of speeds, in all three planes: hip, knee and ankle; the pelvis's tilt, drop on the swing side
   and turn; the trunk's counter-turn; the hips' rise and fall (~4-5 cm walking, ~8-10 running) and their sway over
   the standing foot; step width; how long a foot stays down against speed (60% of the cycle walking, ~36% at a
   run, ~25% sprinting) and the flight between. Each gait is authored as those curves (a few harmonics per joint,
   kept in a table beside the pose functions with its source), then bent to the job: a rifle in both hands, a load
   on the back, a crouch. `run_gait` and `path_gait` already work this way for a few numbers; this makes it the
   rule for every joint. The feet are still solved to a path so nothing slides.
2. **The foot is a foot.** Heel strike, foot flat, heel off, toe off, with the toe joint bending at push-off and the
   ankle rolling over it, in place of a sole that lands and leaves whole.
3. **Layers every clip gets,** each a number that can be turned up or down on the reel:
   - *Overlap:* the pelvis leads, chest, head and arms follow 2-4 frames behind, and overshoot a little when it stops.
   - *Settle:* a stop, a landing, a kneel end in a damped wobble and a breath, not at a key.
   - *Asymmetry:* loops are two strides long with the sides 5-8% apart in timing and reach, so no gait is a mirror
     of itself; idles drift on slow band-limited noise so no two seconds are the same.
   - *Weight:* the body's centre of mass, worked out from the rig's segment masses, stays over the standing foot
     (or between both) in every still pose and leads the feet in every start.
   - *Anticipation:* a dip before a jump, a wind-up before a throw, a look before a turn.
4. **Hands:** finger poses per weapon and per job: the index finger along the frame until firing, the thumb round
   the grip, the support hand shaped to each handguard, an open hand that isn't a mannequin's when it's free.
5. **More keys where it's fast:** impacts, footfalls and hits are keyed every frame; slow passages are curves.
6. **Checked in numbers** (Stage 0's blend checks, plus): every joint inside its range and under a human's turning
   speed; balance as above; contact times against the table for that speed; no frame-to-frame pop; then by eye on
   the reel against the clip it replaces.

**Order:** idle and aimed idle (seen most while still); walk; run; sprint; the eight ways of travel at each pace;
crouched advance; then 1b's transitions, the throws, the third-person reloads, the medic's and engineer's work, the
hand signals for 1f and the reactions. Each class's clips are solved on its own skeleton, as now.

The mocap path stays open and nothing here closes it: a session of your own later, or clips from a public library
(CMU's is free to use) through the same retarget, judged on the reel against the keyed clip.

### 1d. Deaths that fit the ground - M, then L
1. **Settle at run time** (M). When a death clip ends, the body is fitted to what's under it: the ground's normal
   under the pelvis, then each limb lowered or raised onto the ground or the box below it (`footIK`'s machinery, the
   build's `settle_limbs` idea). Covers slopes, kerbs and stairs. Bodies stop floating and sinking.
2. **A physical fall** (L; decided: build it). Client-only, for the nearest few bodies: after the canned
   opening (the hit, ~0.3 s) hand the 23 body bones to a small particle-and-stick ragdoll (11 capsules, angle
   limits, collision against `queryBoxes` and the ground), blending to rest. Bodies then drape over walls,
   sandbags and tank decks, and roll down slopes. It never touches the sim: a corpse isn't collided with. The bar: a body
   comes to rest believably in 95 of 100 seeded falls on the reel (no limb through a wall, no joint past its
   range, no jitter at rest) at under 0.2 ms each. Phones and soldiers past the budget keep step 1's canned fall
   settled on the ground, so both must look right.
   *Done (2026-12-14):* `settleBody` in `characters.js`, from `drawSoldier` within 60 m as a death's fall ends
   (`st.deathU`, eased in from 45% of the clip; `BF.settle = false` to compare, the reel's `&settle=0`): the body
   turned about the ground under its pelvis to the slope there (`footNormal`), raised if its pelvis, chest or head
   would still be under the ground (`SETTLE.trunk` 8 cm), then each foot and hand lying on the ground set by
   two-bone IK onto the ground under it where that leaves the slope's plane (`footGround`: the land or a box's top;
   at most `SETTLE.most` 35 cm; a limb up off the ground is left as it fell). The reel has a slope stage now
   (`slopeSpot`: 12-24 degrees, even over 6 m; a scene's frame turned so +x runs downhill) and `deaths-slope`, and
   the meter a resting body's lowest point and spread (`restMax`, `restSpan`). Seen: lying level across a slope the
   uphill head had gone into the ground and the legs hung over the low side; settled they lie along it. Kerbs and
   stairs are the same machinery, not yet seen on the reel.
   *The physical fall done (2026-12-14):* `public/js/ragdoll.js`. 18 points at the joints (hips, chest, head and a
   point 18 cm up it, shoulders, elbows, hands, knees, ankles, toes) on sticks: the trunk's six braced rigid, the
   limbs' bones fixed, elbows and knees held between straight and ~140 / ~120 degrees by their span (the limb's two
   bones end to end), the knees kept from swinging up through the belly; Verlet at 120 Hz, 8 passes, the last three
   colliding each point (a radius each) with the land and the unturned boxes `queryBoxes` returns, with friction.
   Handed over `RAGDOLL.after` (0.3 s) into a death and not after `until` (1.2 s: a body first seen lying keeps the
   settled clip), within `reach` (40 m), at most `most` (4) falling at once, on a desktop (`BF.ragdoll` true / false
   overrides; the reel's `&ragdoll=0`); its speed from where the joints were the frame before, so a sprinter and a
   blast's victim carry on; for its first `followT` (0.8 s) each point is drawn `follow` (10%) a step toward the
   clip's pose - left to gravity alone at once, every body sank into a heap - then damped harder once down
   (`rest`, from 1.2 s), asleep when still and given up after `life` (4.5 s), its pose kept. The skeleton follows it
   (`apply`): the trunk's bones carried with the trunk's frame, each limb bone the trunk's turn then the least turn
   onto where it points now (its twist kept), hands and toes with their parents, fingers and face riding along. Seen
   on the reel: the four standing deaths, the slope's three, the blast, crouched and prone ones and the sprinter all
   come to rest on the ground and along the slope; dropped across a 0.5 m wall in the page a body lies over it, the
   pelvis on top and head and legs hanging either side. ~0.06 ms a body a frame on an M1-class Mac. Not yet seen:
   tank decks and stairs on the reel (no scene stages them), and 100 seeded falls counted.
3. Pick by more than direction: momentum carries a sprinting soldier forward into the fall; a headshot drops
   straight down; a heavy round throws further than a pistol's.
   *Momentum done (2026-12-14):* `deathFall` in `main.js` - a soldier killed at over `DEATH_RUN` (4.2 m/s) falls the
   way he was going (forward, back or to the side he ran), whatever the shot's direction; the reel's
   `deaths-momentum` (killed mid-sprint: pitches forward onto his face). *A headshot standing or walking drops him
   where he stands:* `death_drop` (`DEATHS[7]`, `build_characters.py`), death_fwd's fall with the knees going twice
   as soon, no shove or arch, the head lolling and the arms falling limp from the rifle's hold (the crouched death
   tried first, played from standing, flung an arm up). Its end is death_fwd's - face down, the arms out to the sides,
   as death_fwd's own is on the medic. *A heavier round throws further (2026-12-14):* the kill's weapon gives the physical
   fall a push along the shot (`KILL_PUSH` in `main.js` by `KW`, kept as `rp.killPush` by `deathFall`; `Ragdoll.push`):
   a pistol 0.4 m/s, a rifle 1, the machine guns 1.5-1.8, the marksman rifle 2.2, a shotgun 2.6 up close (less with
   distance), cannon and blasts 3-4.8 (a blast's by how near); halved for a runner, none for a head shot standing. It's
   weighted by height over the feet, so the top of him is knocked back over feet that stay put (pushed alike, the
   planted feet's friction ate it), and the ragdoll now follows the clip's shape for its first 0.8 s without being
   drawn back to its place on the ground (which had undone the push). Reel `deaths-weapons`: the pistol's body lands
   nearest, the marksman rifle's and shotgun's ~0.3 m further back; modest, as a round really is. `BF.killPush = false`.

### 1e. Missing states - M
- **Swimming:** treading water and a stroke, blended by speed; the weapon slung. Today a swimmer plays a land gait.
  *Done (2026-12-14), procedural:* `drawSoldier` knows a swimmer as the sim does (`A.swim`: deep water under him and
  him at the surface); the rifle is stowed as a driver's is, and the hands go by `swimHands` in `main.js` (a frame
  just under the surface, turned with him, through `armIK`): treading, they scull out and in, palms down and tipping
  with the sweep; swimming, a breaststroke (`SWIM_STROKE`: reach forward together, sweep out, pull back under the
  chest), blended in with his pace. `animate` (`SWIM_POSE`, `st.swimT`): the legs cycle slowly (the walk at half
  weight over the stance, on a clock of its own), the body leans forward about a point at the chest that the sim
  holds at the surface (0.12 rad treading, to 0.67 at full pace), so the head stays out and the legs swing back, and
  the neck and head hold the head up out of the lean; no stepping on the spot, no foot IK. A soldier killed in water
  too deep to stand in keeps the clip's death (the ragdoll would sink him). Reel: `swim` (held up 1.3 m so the land
  doesn't cut the legs: `lift`); in the sea at Quiet Bend the swimmer's head and pack ride above the surface and the
  one treading shows head and shoulders, where both had stood holding the rifle up out of the water.
- **Parachute:** hanging in the harness with hands on the risers (the canopy already draws riser handles), steering
  lean, the flare and a landing run-out or roll.
  *Done (2026-12-14), procedural, but for the landing:* under an open canopy (`A.chute` in `drawSoldier`) the rifle
  is stowed and the hands hold the toggles under the risers' handles (`chuteHands`, through `armIK` with the wheel's
  grip), the body in the harness (`CHUTE_POSE`: the stance with a third of the seat's, the legs hanging a little
  forward, leaning back 0.1 rad); the toggle on the side he's turning to is pulled down (`chutePull`: the canopy
  follows where he looks, so the gap between the two), both pulled as he flares over the last 5 m, and `drawCanopy`
  draws the toggles where his hands have them. Falling free (`A.freefall`: faster than 12 m/s down and over 8 m up,
  `FREEFALL`; others only see the canopy's bit, so it's read from the fall) he's spread out belly down - the prone pose
  raised to the body's middle - with the arms out at the head's height (`fallHands`). Reel: `chute`. A debug soldier
  with `chute` draws its canopy (`chuteYaw`, `chuteAt`). The landing's run-out or roll isn't done.
- **Wounded:** within the revive window the body isn't a corpse yet: on its back, a hand raised now and then; the
  medic's kneel-and-work from 1c; the revived soldier is pulled up.
  *Done but the medic's work (2026-12-14):* `woundedLayer` in `characters.js`, from `drawSoldier` inside the revive
  window (`ABILITY.reviveWindow`, from `deadAt`; within 45 m; never a headshot's drop; `BF.wounded = false` to
  compare): over whatever posed the body (the fall, the ragdoll), each part turned rigidly with what hangs off it
  (`rotateSubtree`) - laboured breath through the chest, the head rolling slowly side to side, now and then a hand
  raised off the ground toward the sky with the elbow bent after it (the arms in turn) and a knee drawn up, eased in
  after the fall, weaker as the window runs on, out at its end (`WOUNDED`). Revived (`E.REVIVE` -> `revivedAt`), he
  gets up through the going-to-ground clip played back at `REVIVE_UP` (1.8/s, ~1.3 s), eased from the pose he lay
  in over `REVIVE_BLEND` (0.5 s; `blendFromPose`, the pose kept each frame in the window) - a cut had turned a
  forearm at 4260 degrees/s; now 988, the pelvis's jerk 834 -> 18 m/s². Reel: `wounded` (`p.wounded`, the time
  since he fell; `p.revived`). The medic who revives him goes down on a knee and reaches to the body (`E.REVIVE`:
  `throwWhat` 7 in `soldierAct`, the act of setting something down over `REVIVE_SECS` 1.6 s, nothing in the hand).
- **Carrying on:** the knife's draw and stab, the mine and beacon placement, repair at a hull, as clips of their own.
  *Done but the knife's draw (2026-12-14):* three clips in `build_characters.py` (`--stage clips --clip
  place,stab,repair`), keying the legs, hips, trunk and head while the hands stay the IK's (the knife, the thing set
  down, the wrench): `stab` (12 frames: from a ready crouch a lunge - the left foot driven forward, the right leg long
  behind on its toes, the hips dropped and carried ahead, the right shoulder turned through - and back), `place` (27:
  a step ahead and down onto the right knee, bowed lower over the spot as the hand reaches it, and up; `KNEEL`) for a
  mine, a beacon and the medic's revive, and `repair` (a 22-frame loop, one wrench stroke: on the right knee, leaning
  in and shifting into each pull). `animate` plays the first two from the act's own timing (`p.act` / `p.actU`, in
  over 8% and out over the last 12%) and the repair at the strokes' phase (`p.working`, `p.toolK`, `st.workT`), each
  over the stance (`free`); the procedural lunge and bow and the crouch for the work stay only for a file without
  them. Reel `actions`; checks: `place`'s left foot turns 11 degrees into its last frame and `repair`'s right foot 9
  once (both where the clip is blended). The knife's draw (third person) isn't done: others see the weapon switch at
  once.

### 1f. Acting - S-M
Small, and it feeds what already works best, the squad play:
- **Pings point.** A soldier who spots or pings raises the support hand and points at it (or the 'move up' / 'halt'
  signal for those orders) for a second. The callout's talking face is already there.
- **Idle life:** a soldier standing more than a few seconds looks about, shifts weight, checks the weapon (1c's idles).
  Squadmates near each other glance at one another (`lookAt` does this for faces; give it the head and shoulders).
- **Under fire:** rounds passing close make a remote soldier duck the head and hunch for half a second, visual only.
  *Done (2026-12-14):* each bullet played (`nearMiss` in `main.js`, from the shot's muzzle to its impact) is tested
  against every other soldier on foot; one it passed within `NEAR_MISS` (1.6 m) of the head without hitting him
  ducks, harder the closer (half as hard aiming): down in 80 ms, eased out by 0.6 s - the trunk and head bowed, the
  head turned away from the side it passed, a dip at the knees (`animate`'s duck, with the landing's dip). Checked
  held in the lab. The user's rule (2026-12-14): in a firefight it's the body others see; face detail is for idle.
- **Bots' body language.** Most soldiers on screen are bots, so bots set the standard. Their inputs snap: instant
  180s, stop-start strafing. Ease the *drawn* yaw of remote soldiers (already interpolated) with a turn-rate cap that
  the lag compensation ignores, and look at whether bots' aim input can ramp without changing how well they shoot
  (a server change: measure win rates before and after at the levels' own bot counts).
  *Drawn turn eased (2026-12-14):* `updateRemote` keeps `r.yawDraw` / `r.pitchDraw`, eased toward the real heading
  on a spring and capped at a person's turn rate (`TURN_DRAW`: 8 rad/s, pitch 6; `BF.turnDraw`), snapped on a
  teleport, death or respawn; `drawSoldier` gets the drawn one, everything else (shots, hitboxes, lag compensation,
  hit marks) the real one. In a live battle the bots' heading turned at up to 13 rad/s; drawn, a half turn takes
  ~0.4 s. The bots' aim input itself is untouched (that's the server change above).

### 1g. First-person handling - M
Always on screen, so every part counts double.
- **Empty and tactical reloads**: with a round chambered the bolt isn't worked; dry, it is. (Visual only if the
  timings stay as they are; otherwise it's a `shared/` change. Keep the timings.)
  *Done (2026-12-14), visual only:* a reload started with rounds still in the magazine (`G.reloadTac`, from the
  predicted state as `ev.reloadStarted` comes) plays its weapon's keys with the charging handle or the slide left
  alone (`tactical` / `reloadKeys(weapon, prim, tac)` in `models.js`: from the first late key where the left hand goes
  up over the gun to the end, one key easing the gun and hand back - the same length, the sim's timing kept; the
  rifle's, the LMG's, the shotgun's and the pistol's), and the bolt's sound plays only after a dry one. First person
  only: others' magazines aren't sent, so their reloads keep the full keys.
- **First draw** on deploy: a press check or charging handle pull, once per life.
  *Done (2026-12-14):* as the deploy's drop ends (`G.firstDraw`, set at the spawn; not after a revive) the gun comes up
  into view over `FIRST_DRAW.up` (0.35 s) and the left hand racks the charging handle over `rack` (0.75 s: the
  reload's keys from 0.745 on, the bolt's sound as it goes home), given up the moment he aims, fires, switches or
  reloads.
- **Movement through the hands:** a dip on landing, a push forward at the vault with the support hand on the top
  (today the gun swings down), the weapon canted while leaning, look-lag when the view turns fast.
  *The vault's hand (2026-12-14):* over a wall (vault, mantle) the left hand leaves the handguard and is planted on
  the top a little past its face and left of the middle (`vaultHand`, `VAULT_HAND`, `G.plant` found once as the move
  starts by a ray ahead at the top's height), held there in the world while the body goes over, then back to the gun;
  its turn eased from the grip's to palm down. Posed with the debug view model's `vault: { u, top }`; not seen in a
  live vault (no pointer lock in the test browser).
- **Close to a wall** the weapon comes back and up instead of through it. (Check what `main.js` already does here.)
  *Done (2026-12-14), with the landing dip and the cant while leaning* (`VM_BODY` in `models.js`; `land`, `lean`,
  `wall` on the view model's input, the debug view model's too): nothing kept the gun out of walls before. The eye's
  ray out to `VM_WALL` (0.85 m; one raycast a frame, not with the knife) draws the gun back and turns it aside - the
  muzzle up and out to the right, low right (straight up, the support forearm filled the view; muzzle down, the stock
  rose into the middle of it). A landing (`G.landKick`, a spring kicked by the fall's speed, `LAND_KICK`) dips the
  eye and the gun, which tips down and comes back. Leaning, the gun rolls with the head as the view does (it had
  stayed level while the view tilted) and a little further into the lean. Looked at with `BF.debugViewModel`; the
  lean's direction from the camera's up (`renderer.js`) against `mat4.compose`'s roll.
- **Your own body:** legs and shadow when looking down. A shadow with a rifle is cheap (the third-person model in
  the shadow pass only) and reads at once.
  *Shadow done (2026-12-14):* on foot one's own soldier, posed from what's predicted as others see him, is drawn into
  the shadow map alone (`G.selfShadow`, `shadowOnly` on its row and the weapon into `dynShadow`; the renderer leaves
  the row out of every pass but the shadow's; `BF.selfShadow = false` to compare, `true` to draw it under a dev
  camera too). The legs in view aren't done.
- **Aimed:** depth of field on the rear of the weapon and the sight housing (3g).

### 1h. Things that swing - S-M
Four to six spring bones a class in the character build (aerial, two pouch flaps, the helmet's strap ends, a sling
on the long gun), stepped as damped pendulums after `animate` and before `writePalette`, on the full and middle
levels only. A sling alone changes how a held rifle reads.
*The sling, first (2026-12-14), procedural rather than spring bones:* every long gun within `SLING.reach` (25 m, in
view) has a two-point sling drawn as webbing (`writeSling` in `main.js`): from the front swivel (under the handguard,
along from the primary's `fore`) up to the top of the left shoulder, and from the stock's swivel to behind the right
armpit, each hanging in a loop (`sag` of its span), its slack a damped pendulum driven by the front swivel's
acceleration (`st.sling`), so it swings and settles after a turn, a stop or a shot. `BF.sling = false` to compare.
Seen on the lab's rifleman; dark webbing on dark camouflage, it reads up close and is lost by ~15 m.

---

## Stage 2: How the soldiers look

### 2a. First-person arms and weapons - M-L
- **Arms:** a first-person mesh of their own (the class's sleeves, gloves with seams and knuckle padding, a cuff, a
  watch) with its own 1k texture, rather than the body's arms at 1.2x.
- **Weapons' surfaces.** Curvature and occlusion baked per vertex at build (`build_models.py` already bakes
  shading), read by the weapon material as: bare metal on worn edges, grime in recesses, phosphate steel against
  polymer against anodised aluminium as three distinct responses, a fine cast texture on polymer. Then markings: a
  small decal sheet (selector marks, serial, maker's stamp) placed per gun.
- *Weapons' surfaces and first-person detail, done (2026-12-14):* three weapon materials in `BOX_FS` (`MAT.GUNSTEEL`
  29 phosphated steel, `POLY` 30 polymer, `ANOD` 31 anodised aluminium; models.js's weapon parts and `weaponLook`), each
  its own response to the light - phosphate dark and matte with a crystalline grain, polymer flat with a cast stipple
  and a broad soft sheen, anodised satin with machining lines - and, rather than a per-vertex curvature bake, the
  curvature taken in the shader from the normal's screen derivatives (`curv`, once at the top of `main`): edges under a
  few mm across worn to bright steel or aluminium (polymer scuffed paler), grime settled in what curves in and where
  the baked occlusion is dark; the grain and stipple fade where a pixel is wider than they are. Then modelled detail
  where first person looks (the preview renders gained an `fp` view, `arms_<gun>_fp.png`: from behind, over the left
  side): on every gun on the AR-7's receiver (`upper_detail`) the charging handle's latches both sides with grip
  ridges, the rail's left edge marked every other slot, a relief panel down the upper's left side, the bolt catch's
  pin, the rail's teeth bevelled (they catch the light along the top); the AR-7's cheek rest with its rubber pad,
  screws and release button (the biggest thing at the bottom of the view); the holographic sight rebuilt round the
  same window - its buttons on a housing at its back (they had floated 3-5 cm behind it), bezels round the window
  back and front, ridges on the hood, a QD clamp on the rail's edge with its lever and cross-bolt, the battery cap
  knurled; the scopes (`scope_detail`: the 3x and the DMR's) a knurled focus ring on the eyepiece, a magnification
  ring with its throw lever, knurled turret caps with a zero line, the rings' cap screws; the P-9's slide a ribbed
  anti-glare top between the sights, the rear sight's base, front serrations, the extractor, a back plate with the
  striker's tip. Then, the user's two notes: **the AR-7's stock**, nearest the eye and filling the view's bottom
  right, was still bare - its cheek riser is now a faceted profile on a seam strip, its top's edges cut to facets, a
  ridged pad, side panels, cross screws with their sockets and height buttons, a release button on its sloping front,
  the stock's upper panels, a collar round the buffer tube and a QD sling cup, the castle nut's lugs; and **bevels are
  chamfers, not rounds** (`@chamfered` on `build_rifle`, `build_primaries`, `build_pistol`, `build_attachments`:
  `box` / `plate` / `cyl` bevel in one flat, hard-edged step, which catches the light as a machined or moulded edge
  does - the shader's worn-edge term lights it - where the two-step rounds read as toys; fewer triangles too, the
  AR-7 5.2k against 7.1k). All of it 1-16 mm, so the middle levels leave it out (`LOD_OVERRIDE` drops for `att_holo`,
  `att_scope3`, `gun_dmr_scope`, `gun_pistol`: the middle level is what every soldier holds from 9 to 30 m); the full
  AR-7 5.2k triangles and its stock 2.5k, the holo 1.2k (1k before), the 3x scope 2.3k (1.4k), the P-9's slide 1.2k (0.6k). The shotgun
  and launcher, and the markings, are still to do.
- *Optic glass, done (2026-12-15):* `MAT.LENS` panes in the holo and reflex windows and on the scopes' eyepieces and objectives, drawn blended after the first-person weapon: clear, the coating's tint, the sky toward a grazing look; the scopes' lenses darker coated glass set in their bells.
- *The rest of 2a, done (2026-12-15) but the arms' own mesh:* **brass** - our own cases leave the first-person gun's
  ejection port (they had appeared behind the muzzle, under the gun) where it shows on screen, the view model's lens
  against the camera's, spinning end over end, in a brass material that mirrors the sky and sun in its colour, so a
  tumbling case flashes; **heat** - each round warms the barrel (the LMG's most: ~70 rounds in a burst heat it
  through), cooling over ~15 s, and the air over the first-person barrel shimmers past a third of it, less aimed;
  **the scope's shadow** - aimed through the DMR's scope, the eye off its axis (turning, recoil, walking, breathing)
  slides the window's dark ring off centre, a crescent closing in, the tube darker toward its rim; **the shotgun and
  launcher detail pass** - the shotgun's milled receiver panel, action release, saddle screws and lip, ventilated rib on
  posts, knurled magazine cap, finger stops, a ridged rubber cheek pad on the comb (the biggest thing in its view),
  bolt covers, QD cup, recoil pad ribs; the launcher chamfered as the other weapons, a ribbed rubber bumper at the
  venturi, bolt blocks on its bands, the handle's ridges and hinge pins, the sight's ribbed eyecup, knurled focus ring
  and turrets, bracket screws, a flip cap open over the objective, a folding rear aperture, guard ears round the front
  post, the safety lever; **markings** - roll stamps (maker, model and calibre, serial) cut to bare steel on the
  receivers' left, the selector's paint-filled SAFE / SEMI / AUTO, the top rail's numbers on its teeth, the launcher's
  yellow stencils and the round's band; Blender text, drawn at full detail only. From the shooter's eye the receiver's
  left is mostly out of sight (it shows in a reload, up close and on others' guns); the rail's numbers and the
  launcher's stencils are what first person sees.
- *The first-person arms, a mesh of their own, done (2026-12-15):* per class, built from its own body and kit
  (`--stage fparms`): the arms cut out at full detail, hands and gloves smoothed a subdivision level, a tactical glove's
  moulded knuckle panel and finger seams, a work glove's gauntlet stitching, strap and buckle, a field watch on the left
  wrist turned partway toward the thumb so it shows edge-on on a front grip (facing the eye, it looked worse) - all of
  it in a high version that's only baked from (~33-48k triangles: drawn as it was at first, the user's note, too many
  for a pair of arms) onto the low one that's drawn (~9.5-15k: the cut surfaces unsmoothed, the kit thinned, the knuckle
  panel and watch plain; the smoothing, seams, stitching, dial, markers, hands and bezel notches in its maps), no skin under gloves and sleeves; its own 2048 maps (the hands at 2.2x
  the sleeves' density), fetched only for the classes a player plays. Tried and dropped: a pad on every knuckle and
  finger joint (lumps), a velcro tab on the glove strap and sleeve cuff (stood off them), a crystal over the dial (the
  skin shader draws no glass: it hid the dial), stitching down the back of the work glove (read as sticks).
- *The arms on the gun, done (2026-12-15), the user's note that the first-person arms and hands didn't sit on the
  weapons:* the support arm was too short for its target. Its shoulder (the body square to the view) stood ~70 cm
  from the AR-7's handguard against a 62.5 cm arm, so the IK stopped the hand 7 cm short, a fist hanging under and
  behind the guard (4-11 cm on the LMG and DMR). The first-person body now stands bladed as a shooter does
  (`FP_BODY` in `main.js`): turned right about its shoulders' middle each frame by the least (0.25-0.9 rad) that
  brings the support wrist within 93% of the arm's length, eased, so the elbow keeps a bend (every primary reaches,
  hip and aimed, the elbow at 68-135 degrees); the pistol's stance stays square; aimed, a long gun comes ~21 cm nearer
  the eye, so the shoulders go back 30 cm and down 5 (`adsBack`, `adsDown`) - left, the 1.2x arms folded the right
  elbow back past the shoulder and the forearm turned ~100 degrees. Then the hands (the user: the right hand "awfully
  twisted", "clips the gun", "should relax around the grip"; a fit of the left that swung its elbow out "looked very
  weird, looked better before"). Measured properly - each joint's turn about the limb against the rest pose - the
  first-person wrists had twisted 50-60 degrees and bent up to ~100 (the old measure, raw bone axes, had hidden it):
  armSide rolled the forearm to line its axes up with the hand's, but the rig's hand sits ~30 degrees turned against
  its forearm at rest, so even a forearm taking all the roll left the wrist twisted. A frame set may now count the
  roll from the rest pose (`restTwist`) and set its own elbow lean, wrist limit and roll share (armIK's frames: `lean`
  / `leanL`, `wrist`, `roll` / `rollL`). The long gun's (`FP_GRIP_LONG` in `characters.js`, wrists in `FP_SUPPORT`
  in `models.js`): the firing hand eased open 15% from the grip clip's fist - drawn 1.2x round a gun at its own size it
  had closed through the grip - and fitted in the page (armIK run directly, every finger joint, fingertip and the palm
  against the grip, lower receiver and magazine well as shapes; the wrist and forearm held in their ranges): no more
  than 1 mm into the gun, ~45 degrees of wrist bend and ~3 of twist, the forearm ~54; aimed 37 / 4 / 44. The support
  hand, after several fits round the handguard's side that the user rightly rejected (one reached across the gun, its
  fingertips out past the far side; others swung the elbow out or tucked it under the gun): every long gun's support
  hand takes the launcher's foregrip hold (GRIP_L) on the gun's front handle (`FP_SUPPORT.handle`, per primary [y, z]
  on the gun's axis: the AR-7's hand stop at -0.36, else its fore), the arm reaching up to it relaxed from the lower
  left - "it should look good from a first-person perspective", which this does on all six primaries, hip and aimed.
  The animations carry on from it: through a reload the firing hand keeps its hold on the grip, and the reload's keys
  start and end with the support hand on the handle (reloadPose's `fore`), so neither hand jumps as a reload begins or
  ends (measured at 0-4 mm on the AR-7, LMG and shotgun); a vault's hand on the wall leaves and comes back smoothly. Seen from outside with `BF.debugViewModel.at` (hold the view model at a fixed
  eye while the camera moves) and measured in the gun's frame
  (`BF.vmGun`).
- **Glass:** optic lenses with a coating reflection and the sky in them; the scope's ring shadow.
- **Brass and heat:** ejected cases catching light as they pass the view; barrel shimmer after a long burst on the
  LMG.

### 2b. The kit, rebuilt and baked - L
In `build_characters.py`, per class and faction: a carrier with webbing rows; pouches of real shapes (magazines
showing in open tops, a medical pouch, a radio with its cable to the headset, a hydration carrier); belt and
buckles; knee pads with straps; boots with soles and laces; gloves; helmet rails, cover and scrim. Model the detail
once at high density and **bake it into the normal map** over today's low mesh, so triangle counts and LODs barely
move. Kessar's own versions after Vael's are approved on the reel.
- *Vael's, first pass (2026-12-15):* **detail baked, never drawn** (`HIGH` in `build_characters.py`: `cord`,
  `seam_on`, `box_detail`, `patch_outline`, `boot_seams`, `helmet_seams`, all in `kit_detail`) - the uniform's felled
  seams (outseams, inseams, sleeves, shoulders), the pockets' topstitching, every pouch's edge binding and its flap's
  seam, pull tabs and zips, the belt's stitching, the boots' welts, toe caps and heel counters, the helmet cover's and
  cap's panel seams - modelled in the rest pose and baked in a masked pass (`bake_detail`: rays from 3 mm over the
  surface to 3 mm under it, so a seam marks the part it lies on alone) into the colour, normal and roughness of the
  ~32-36k texels they cover; no triangle added. A box remembers its frame (`prim` / `place`, `frame_of`), so its
  detail is laid out in it and snapped onto its bevelled surface. **The atlas packs tighter**: the gap between islands
  a fixed 3 px (it had scaled with each island, 41% of the atlas used, now 52%: the kit 2.12 -> 1.87 mm a texel).
  **The medic and engineer at the rifleman's detail** (`detail: 2`, their budget 36k / 8k / 2.6k triangles): the
  medic's chest rig on an H-harness (`chest_rig`: two open-topped magazine pouches, a medical pouch with a red cross,
  a tourniquet) and her belt (an aid pouch with its cross, shears, canteen, butt pack: `BELT_KIT`); the engineer's
  vest (`utility_vest`: pockets laid on it, its front edges zipped, a pen, a radio pouch with the radio's lead up to
  his ear defenders) and his belt. Kessar's medic and engineer keep their kit (`detail: 0` in `KESSAR`), and its
  rifleman his chest rig, until Vael's is approved. *Then:* the rifleman's helmet gets scrim (six hessian strips
  tucked under the cover's band at the back, down over the shell and hanging off the rim: drawn, they break up its
  outline) and an elastic net over the cover (`helmet_net`, baked); every sole its lugs, chevrons in rows, and a rib
  round its side (`sole_tread`, baked: seen running away and prone); the gloves seams down every finger's sides and the
  work glove's gauntlet its stitching and strap (`glove_seams`, baked). The rifleman ~41.7k texels of baked detail.
- *Kessar's (2026-12-16), after Vael's medic and engineer were approved:* all three at the rifleman's detail. The
  rifleman's own chest rig, an older army's (`kessar_rig`: three tall magazine pouches under flaps closed by toggles,
  a grenade pouch each side, an H-harness), canvas ammunition pouches either side of the buckle and an entrenching
  tool (`BELT_KIT['rifleman_k']`); the medic Vael's chest rig and belt under her boonie, its brim stitched round in
  rings; the engineer's suspenders laid as straps over the shirt (`kessar_webbing`: steel slides, a flapped pouch),
  his ammunition pouches; the steel helmet's cover netted (`helmet_net`). **Boots, every class:** a toe box (the bare
  foot is 2-3 cm tall at the toes, and flattened it had been a flap on a sole running on past the boot's toe), the
  sole cut to the finished boot's outline 4 mm proud, and toe spring (1 cm at the tip: flat to it, a running foot
  rolling onto its ball dug its toe in and the ground solver lifted the stride's planted foot). **The far level** is
  remeshed from the soldier before the hidden triangles are culled (`proxy_shape`): culled, a gap opened its inside
  to the remesher and the medic's came out in 194 pieces, shards when decimated (26 now; the others 2-9).

### 2c. Materials and weathering - M
- **A material mask** in the texture set (cloth / webbing / hard shell / rubber / metal / skin) driving roughness,
  a weave micro-normal on cloth, sheen on nylon, the skin's softer terminator. The normal map's blue channel is
  roughness already; this gives it something to say.
- **The world on the soldier,** as the static materials already do it: wet cloth darkens and glosses in rain
  (`wet`), snow settles on shoulders and helmet in a blizzard, dust on boots and knees in the desert, mud after
  wading or going prone on wet ground (a per-soldier amount that builds and dries).
- *Skin and eyes, done (2026-12-14), from the user's first complaint - stiff faces, dead eyes, no light through the
  skin:* in `SKIN_FS`, **backscatter**: sunlight through thin skin with the sun behind (the ears and nose found in the
  face's own frame, `thin`, and every edge of the face at the silhouette's rim), glowing red; skin facing away from
  the sun looks its shadow up a little toward the sun, so the head's own back doesn't hide it (still one lookup).
  **The eyes shaded as balls**: their mesh normals all but faced straight ahead, so a highlight or the sky's
  reflection lit the whole eye or none of it; each eye's rest centre is carried through the skinning (`vEyeC` in
  `SKIN_VS`) and the eye's normal taken from it. Then a dark limbal ring round the iris, a small catchlight of the
  sky up behind the viewer, the sun's glint, and the lids' shade on the white eased (it had gone a dead grey).
  **The face's rest set** (`MOUTH_REST` in `characters.js`, tunable from the console): the jaw turned a little closed
  and the upper lip down and back (the mesh's neutral had the lips apart with the teeth showing, which the user read
  as an open mouth and over-full lips), the upper lids raised to just touch the iris (they had hung half over it).
  Also found and fixed: my triangle re-spread had left the full level's helmet faceted and its brows torn (head gear
  unprotected, brows not kept whole there); both now as on the middle level. Not done: the material mask (the per-
  vertex material id already separates cloth, webbing, leather, metal, skin, eyes, hair and lenses, so the shader
  can treat each its own way without one); stiffness in motion (expressions, the face's own idle life) is animation.
- *The face's life between expressions (2026-12-14):* `animateFace` adds muscle tone - each brow, mouth corner, cheek
  and the upper lip drifting under a millimetre on slow rhythms of their own, each soldier his own - the jaw easing
  with the breath at rest, and tension: firing, a hit or a blast close by draw the brows down and press the lips,
  easing off over ~15 s (`FACE_TONE` in `characters.js`, tunable from the console). Seen working in the lab at ten
  times the size; at its own size it's for the user to judge in motion.
- **Where he was hit:** up to four dark patches per soldier at hit points in the skin shader. Small, and it makes a
  hit feel like it landed.
- *Done (2026-12-14), client only:* in `SKIN_FS`, in the rest frame (feet at 0, facing -z) so it stays on the cloth:
  the desert's dust caked on boots, shins and knee pads and a film everywhere (`uSand`); mud on the boots on wet ground
  (`uWet`, not on snow or sand) and down the front after lying in the wet (`uMud`: per soldier, `r.mud` in
  `updateRemote`, soaked in ~15 s prone in rain, gone in ~4 min); snow on what faces up in winter, thicker while it
  falls (`uSnow`, `uRain`); and up to four hit marks (`uMarks`, `hitMark` in `main.js` from `faceHitAt`: across from
  where the round struck, front or back by its way, on the torso, for the rest of that life): wet blood, near black
  with a soaked edge, glossy. Not on skin, eyes or lenses. `BF.labSoldier` in the model lab adds any of it to its
  soldier (`{ mud: 1, markN: 1, marks }`). Seen in the lab on Opus Crossing and Copper Pines; the winter's snow
  not seen yet (the lab's studio on South Gate put the camera 88 m off the soldier: a lab bug to look at).
  Still open here: the material mask.

### 2d. Who is that? - S-M
- **Friend or foe at 30-80 m.** Shoot the two factions against each biome's ground at 20 / 40 / 80 m and measure
  what separates them (helmet silhouette, overall value, the shoulder tape). Set a floor. Decided: where it measures weak the
  uniforms themselves may differ more boldly (base colour and value, the cut of the kit, head-gear), not only the
  markings. Each side still gets a camouflage that works in every biome; neither may become easier to see than
  the other, so both are measured against every ground before and after.
- **Not clones.** Two or three head-gear and kit variants per class picked by id, as faces are (cap under the
  helmet, goggles up or down, sleeves rolled, a scarf, pack or no pack).
- **Rank on the sleeve.** The player's rank band (`shared/ranks.js`, already in the roster) as a patch, and the
  squad leader's mark. Identity that costs nothing on the wire.

### 2e. Detail and light on soldiers - M
- **Full detail where it shows.** On desktop high, pick the full level by size on screen with a budget (as trees
  are picked) instead of "two within 7 m"; force it for the killcam's subject, the deploy screen's soldier and the
  round-end line-up. Check the middle level against 2b's new bake: it is the one players actually see.
- **Separation.** A sky-facing rim term and a hemisphere ambient with the baked occlusion, so a soldier in shade
  has form. A soft contact patch under each soldier where the shadow map is too coarse or off (low preset).
- *Full detail by size, done (2026-12-14):* `soldierLod` takes the full model for the nearest-looking soldiers in view,
  their distance over the view's zoom (`lookNear`: a scope's narrow field brings a far one near), ranked each frame
  from the last one's (`fullFrame`, `fullPick`), within the old reach (9 m on desktop high, 7 m else) and budget (4,
  2, none on low); it had gone to whichever were drawn first. The middle and far levels by that zoomed distance too.
  Checked in the lab: the long lens from ~28 m gets the full model. Contact shadows (3a) are the contact patch on
  medium and high; on low there's still none.

---

## Stage 3: The picture

| # | Step | Buys | Work | Risk |
|---|---|---|---|---|
| 3a | Ambient occlusion + contact shadows | things sit on the ground; rooms have corners | M | cost on integrated GPUs: a governor step |
| 3b | TAA finished and made the desktop default | grass, foliage, wire and highlight shimmer gone | S-M | ghosting on particles and soldiers |
| 3c | Vehicles' surfaces | the tank looks like it feels | M-L | mesh rebuilds (`cullBy` pairs) |
| 3d | Grass and ground | the nearest 20 m of every outdoor view | M | grass is fill-rate heavy on phones |
| 3e | Water | the islands' whole look; overview cameras | S-M | |
| 3f | An FX lab, and a pass over every effect | blasts, impacts, smoke | M | must not touch smoke's gameplay floor |
| 3g | Grade per biome; depth of field where it counts | each biome its own mood | S-M | readability of soldiers in shade |

**3a.** Half-resolution horizon-based occlusion from the depth buffer (the pre-passes already lay depth early),
blurred depth-aware, applied to ambient light only. Plus a short screen-space march toward the sun for contact
shadows under soldiers, vehicles, grass and props, where the cached shadow map is too coarse. Desktop medium and
high; off on phones unless `BF.benchSteps` says it's cheap there.

*First part done (2026-12-14):* the occlusion (`drawAO` in `renderer.js`, `AO_FS` / `AO_APPLY_FS`): the depth copied
out after the grass, 12 samples on a disc a metre across at half size (Alchemy's estimate, turned per pixel by
interleaved gradient noise, faded out past 60-140 m), its distance kept beside it, then a 4 x 4 blur weighed by
distance multiplying the scene's colour, before the sky, water, smoke and the weapon in hand. It darkens all light,
not ambient only: the scene has no ambient term left by then, and the shadow map already takes most of the sun's
share. Medium and high, off from relief 3; Settings > Post effects > Ambient occlusion (`gl.post.ao`); `BF.bench`
pass `ao`. ~1.0 ms of a ~12 ms frame at 1920x1080 on an M1-class Mac (the blur reading full-size depth per tap had
cost twice that). Seen in town at noon: the ground along walls and plinths, the wall under an awning, a house's inner
corner. *Contact shadows (2026-12-14), in the same pass:* where the shadow map has a pixel in sunlight and it faces
the sun, within 50 m, 10 steps of 5 cm toward the sun through the depth buffer; a step behind a surface by less than a
thickness (0.35 m + 1% of the distance) darkens it up to 55%, weighed by the sun's strength (none at night, less under
cloud), blurred with the occlusion. Seen at noon and at 17:36: the ground beside boots, under a kneeling soldier and
along a crate's foot; no streaks with a low sun. Within the noise of the occlusion alone (0.3-1 ms at 1080p). Still to
do: a look on a phone and an Intel laptop.

**3b.** Settle the open questions from its first commit (`702e579`): reactive masking for particles and the
first-person weapon, velocity for skinned soldiers and vehicles so they don't smear, sharpening after. Then it's the
default on desktop high, with FXAA + MSAA the fallback, and TAA upscaling a governor step in place of plain
resolution drops.

*Reactive mask done (2026-12-14):* while TAA is on the scene target has a second colour attachment (`maskTex`, RGBA8),
written only by the passes that turn it on (`renderer.mask()`, `uMask` in `BOX_FS`, `SKIN_FS`, `PART_FS`,
`PART_UP_FS`): r what moves on its own - the dynamic instances 0.5, soldiers 0.7, particles 0.8 by their coverage -
and g what's held to the camera, the weapon and arms in hand. `TAA_FS` dilates it a pixel; r raises the current frame's
weight (to 0.3) and tightens the history's clip (1.25 to 0.7 deviations), g takes the history from the same place on
screen (the camera's reprojection was wrong for the weapon: its depth is the view model's own). Checked in play: the
mask holds the weapon and arms (23% of a portrait view) and the smoke on the horizon. Still open: real motion vectors
for soldiers and vehicles (the mask trades their anti-aliasing for no smear), and the decision to make it the default
on desktop high - it changes the look, so the user's call.

**3c.** (Since 12-24 done as real models with a baked sheet each, `docs/finish-plan.md` 2e: the Vael tank first.) Per make and type: tactical numbers and each nation's marking (a decal sheet, as 2a's); panel lines and
weld seams in a detail normal; stowage that looks used; then the world on the vehicle - dust that builds with
distance driven in the desert, mud up the sides after wet ground, rain sheen, snow on the decks. Tracks and wheels
throw what they're driving on. At night: instrument glow in the open cabs, headlamp cones. **The tank first**: gun
smoke curling from the muzzle and the fume extractor after a shot, a dust ring kicked off the ground under the
muzzle, the hull's paint scorched round the muzzle brake, sight glass with a real reticle.

**3d.** Grass roots take the terrain's colour and lighten toward the tip; denser within 15 m, thinning smoothly;
gusts cross a field as visible waves (`uDrift`); soldiers and vehicles press it down where they pass (a small
trample texture round the camera, the ground-FX texture's neighbour). Tyre and track marks that last on soft
ground. **HD textures by default on desktop high** (decided): the 1K set is fetched in the background at low
priority once the world is up and eased in when complete; 2K stays a choice, phones and tablets stay opt-in, and
Settings can turn it off and remove the files. Check the title-to-play time and the first minutes' frame times
don't move while it downloads and decodes.

*3d, first pass (2026-12-15): more grass for less.* The far layer's tufts are 8 thin blades spread over 17 cm
(were 4 broad ones over 10): from 10 to 40 m out the grass reads as meadow, not dark spikes on a lawn. Paid for in
the blades' shading, which measuring showed was the grass's dearest part: the clouds' shadow is worked out per
vertex (`vCloud`; three noise lookups a pixel had been ~0.33 ms of ~1.6 at 1920x1080) and the sun's shadow takes
four filtered taps (`grassTap`, not the soft preset's 16: ~0.1 ms). A clump left out by the layer's edge fade or
the biome's density now leaves before any texture is read. M1 Pro, field view, 1920x1080: grass 1.6 ms (1.7-2.1
before), its near layer ~1.0 (1.25-1.5); town view 0.45 (0.52). Tried and dropped: each clump's setup worked out
once into float textures by a pre-pass (slower: three RGBA32F reads a vertex), packing the varyings, and leaving
the far layer out under the near one - none measurable. To compare reliably here, draw the grass several times a
frame (wrap `drawGrassLayer`) and compare frame times: a single pass's cost by switching it off swings 0.3 ms.
*Roots (2026-12-15):* each clump works out the ground's colour under it as the terrain does (`vRoot`: its palette,
dry and damp patches, the sward; drifted sand, snow) and a blade's lower third takes it, lit as the ground is (facing
up), so a tuft grows out of the ground rather than standing on it as a dark spike; winter's straw comes up through
the snow. ~0.08 ms at 1920x1080 (with the terrain's noise, heath, moss and forest floor too it was 0.34: every vertex
works it out). `BF.renderer.grassRoot = 0` to compare.
*Edge-on blades (2026-12-15):* a blade seen edge on turns part of its width across the view (Ghost of Tsushima's
grass), so a clump needs fewer for the same fullness: near clumps 11 strands (were 14), the middle band 8 (10), far
tufts 6 (8). ~0.3 ms cheaper at 1920x1080 and at least as full. Drawing the tiles nearest first gained nothing on an
M1 (its GPU hides covered pixels whatever the order; it might on Intel / NVIDIA, unmeasured). Still open: trampling,
tyre marks.

*3d, second pass (2026-12-24): the grass out to ~108 m for less than it cost to 47.* The field was two layers, a dense one
that thinned eightfold ~8 m out - the edge one saw - and a sparse one to 47 m, and every vertex of every blade worked its
clump out again each frame (~25 texture reads, a dozen noises). Now a clump is worked out once, on the GPU, into a
texture of 16-byte clumps that wraps round as the player moves (`GRASS_BAKE_FS`, `TileWindow`), and four rings (0.17,
0.34, 0.72, 1.5 m between clumps) hand over to each other. The first pass had tried a pre-pass and found it slower: that
was three RGBA32F reads a vertex, made again every frame; this is one RGBA32UI read, made when a tile comes in. M1 Pro,
the machine otherwise idle, ms a frame over the same view with no grass, before -> now: at 1920x1080 meadow 0.90 -> 0.67,
field 1.05 -> 0.95, town 0.52 -> 0.43; medium 0.35 -> 0.33; at 1056x567 1.20 -> 0.88. The gust map had to be drawn a
frame ahead: read by the vertices of the frame that drew it, it cost ~1 ms on its own. Soldiers standing, crouched and
lying 10-80 m off show as before (`tall` keeps the outer blades low; the one loss, a man lying 10 m off, ~20% less of
him), and a step of half a metre changes 1.6-2.6% of the picture (1.3-2.3% before), spread out instead of at one edge.

**3e.** The moiré fix from Stage 0; foam where waves meet a shore and round hulls and bridge piers; rain rings;
a wet band on sand and rock above the waterline; shallow-water caustics on the islands.

*3e (2026-12-17):* foam lines running in to the shore over the last metre with a lace at the edge; foam round what
stands in the water (a mask from the boxes crossing the waterline: piers, piles, walls) and round the boats (a lap
moored, collar, bow wave and wake under way, as lace under their particle wakes); rain rings on the water as the
puddles have them; the shore wet under the water and up a band the waves wash, with a swash running up the sand and
back; caustics finer, none at the waterline. Timed against the commit before it, both on Quiet Bend at 1920x1080 on
high (BF.bench, back to back, the builds alternated): the water over open sea 0.96 ms both (medians of 3-5), the
terrain within the noise. The hull foam had cost ~0.5-1 ms there at first - every water pixel ran all 8 boats' foam -
until each boat's reach was checked first and only boats within 300 m sent.

**3f.** A tab in the model lab that fires any `fx.*` at a point on the stage, in slow motion, day and night, with
a note and rating per effect, as the sound lab does for sounds. Then a pass in order of how often they're seen:
muzzle flashes (variety, the light they cast), bullet impacts per surface (chips and dust that match the
material), grenade and shell blasts as stages (flash, fireball, dirt thrown up and falling back, a dust ring along
the ground, smoke that hangs), a building's collapse (dust rolling out along the street), tracers, vehicle fires.
Smoke screens keep their density floor.

*3f, the lab (2026-12-16):* the model lab's Effects tab (`tools/model-lab/fx.js`): 60 effects in the pass's order -
guns, impacts by surface, blasts, destruction, fire and smoke, vehicles, the war past the edge, water - each fired as
the game fires it (blasts through the event timeline, so all of a match's parts and the sound come with them; laid
effects at main.js's rates), slowed to a tenth or held (`BF.fxRate`), by day or night, with a rating, tags and a note.
Seen while building it: the impacts' chips are plain cubes; `Effects.wreckFire` is defined twice in particles.js (the
later one, a smaller fire, is the one that runs - the flame tongues above it never do).

**3g.** A grade per biome and hour on top of the gritty default: cold and clear in the alps, bleached and warm in
the desert, saturated on the islands, a readable blue night. Depth of field in three places only: the weapon's rear
when aimed (1g), the killcam, and the deploy and round-end soldiers (4a).
*Done (2026-12-19):* **the mood** - `MOODS` / `moodFor` in `renderer.js`: each biome's saturation, contrast, shadow and
light tints and night blue over the gritty or vivid grade (`uMood`, `uMoodLo` / `uMoodHi` / `uMoodNight` in
`COMPOSITE_FS`; the neutral grade is left alone) - the countryside as the grade was, the alpine winter cold and clear,
the alpine summer clear, the desert bleached and warm, the islands saturated; the golden hour warms the lights and lifts
the colour, overcast takes half of it away, and at night the mood eases off and the darks are lifted a little toward
the biome's blue, so a night battle reads (`BF.renderer.moodOff = true` to compare). **Depth of field**, three places
only (Settings > Post effects > Depth of field, `gl.post.dof`; `post.dof` = { aim, world, focus, max }, `BF.dofForce` to
look at one, `BF.renderer.dofGain` to tune): aimed, the weapon's rear and the sight's housing soften (the scene's depth
copied after the weapon - TAA's copy, else a blit when on - where only the weapon's pixels aren't at 1; nearer than
~0.85 m blurs, more the nearer; not through a magnified scope); the killcam, the world about the killer (`G.kcFocus`,
a thin lens's spread, what's behind half as soft, eased in with the colour); the deploy and round-end soldiers in their
own pass (`PORTRAIT_FS`, the portrait's depth now a texture: sharp at the nearest soldier's chest, his hands and gun and
the two behind soft; `renderer.portraitDof = false` off). A 16-tap gather in the composite, only on pixels with a blur.
*Again (2026-12-24):* **the tone itself** (`TONE_GLSL`) - one contrast curve about mid-grey in place of the S-curve and the
mood's flat step, a tone map that keeps a bright colour's hue, and warm sunlight against a bluer sky and shade
(`computeEnv`, `CLOUD_FS`), at the same mean brightness. Before and after on the five rotation maps at 11:00, 17:24 and 23:00.

---

## Stage 4: Presentation

### 4a. Show the soldier - M
The character work is wasted if the only close-up is the killcam.
- **Deploy screen:** the soldier you're about to play, in class kit with the chosen weapon and attachments, on the
  lab's studio lighting beside the class list; changing class, weapon or attachment changes him at once (a weapon
  swap plays the draw). Drag to turn.
  *Done (2026-12-14), in part:* the soldier stands in the gap between the map sheet and the panel where a landscape
  window has ~150 px of it (16:9 and wider; none on phones or in portrait), your side's make of the class with its
  primary and attachments, at the low ready with the life layer, turning slowly about a three-quarter view; a class,
  weapon or attachment change shows at once. `portraitSoldier` in `main.js` draws him by `drawSoldier` ~2 km off the
  map and takes his rows and weapon instances out of the frame; `renderer.drawPortrait` draws them at twice the size
  into a target of their own under a studio light (noon's, the key from the front-left, no fog or lamps) and lays
  them over the canvas with `PORTRAIT_FS` (the composite's exposure, ACES and the gritty grade's drained colour, on a
  dark backdrop with a pool of light at his feet); the map sheet's overlay is cleared there (`hud.portraitRect`).
  Not done: drag to turn (the deploy screen keeps the pointer captured and drives the game's own cursor), the draw on
  a weapon swap.
  *Behind a setting, off by default (2026-12-14):* the user isn't sure it belongs on the deploy screen - a screen for
  quick decisions - so it's Settings > Graphics > Your soldier on the deploy screen (`gl.deploySoldier`) until decided.
- *Round-end line-up, done (2026-12-14):* the winning side's top three by score (a draw: the field's) stand to the
  left of the round-end card for as long as it's up - the MVP in front, second and third behind either side, each
  in his side's make of his class with its first primary (the player's own as chosen) - studio-lit by the same pass
  (`portraitSoldier` stages one soldier or three; `renderer.drawPortrait` frames `portraitReq.frame` and projects the
  name tags' points, `portraitTags`), each named with score, kills and medal ribbons under him (`hud.lineup`).
  Beside the card, not before it: the vote runs from the card's first second. Where the card leaves ~320 px beside
  it, landscape, not on phones; off unless switched on, Settings > Graphics (`gl.lineup`): the user isn't proud of the
  soldiers' look yet, so neither the line-up nor the deploy screen's soldier shows them off until it's better (2b, 2c). The staged soldiers stand 30 m
  over the land out there (on South Gate the land ~2 km out is ~110 m up, and their feet reached for it).
- **Round end:** the winning side's top three in a line-up with their medals and names, the MVP in front, behind
  the round-end card. Then the summary.
- **Play of the round:** the killcam already keeps 7 s of everything drawn. Keep the best moment's window per
  client as the server names it (the highest-scoring 5 s: a multi-kill, a mast, a tank kill - one small event at
  round end naming player and tick) and replay it before the card. Nothing does more for "one more round".

### 4b. A round that opens - S-M
At a round's first deploy: a four-second pass over the map from your HQ toward the front naming the sheet, the
biome, the hour and the flags, with the sting (`music_start`) and one line from your side's radio voice. Skippable,
once per round, never on a mid-round join.

### 4c. Interface finish - M
- **Icons:** drawn silhouettes for weapons, gadgets, vehicles and classes, used in the kill feed, deploy screen,
  vehicle panel and scoreboard in place of text tags.
- **Motion:** one set of timings and easings for panels, toasts and tabs; scores and tickets count rather than
  jump; the XP bar fills on the round-end card with a real moment for a promotion (today it's a chat line).
- **Sound:** hover, press, back, tab, error, deploy, countdown ticks - a small synthesised family in the flag
  tones' mallet voice.
- **States:** every wait has a designed state (connecting, loading a map, reconnecting, kicked, out of date,
  server full), not a line of text.
- **A consistency sweep:** capitalisation, units, key caps, spacing and wording across every screen, phones
  included.
- *Done (2026-12-19):* **icons** - `public/js/icons.js` draws every kill weapon (KW), the classes, vehicles (VT),
  gadgets and the wait states as inline SVG in the text's colour (`icon(kind, id, { h, title })`; `BF.iconSheet()`
  lists them): in the kill feed (the weapon, a headshot's mark), the death card and killcam, the deploy screen's
  class and weapon picks and its spawn rows (a squadmate's vehicle, the beacon, bomber, train), the vehicle panel, the
  ammo panel and gadget line, and the scoreboard (each player's class). **Motion** - toasts, feeds and chat lines on
  the shared tokens (`--t-fast` / `--t` / `--t-slow`, `--t-out`, `--spring`; new feed lines slide in); the tickets
  count down to the snapshot's (`MOTION.tickets`), a drop of five or more flashing the side's number; the round-end
  card's numbers count up as it arrives (`countUp`, `MOTION.count`) and an **XP bar** fills under our round from where
  we stood (this server's record, `/api/profile`, plus the rounds this page saw end, `roundXp` in `main.js`, each as
  `xpOf` counts it), a promotion stopping at the full bar with the new level and rank lit (`xpShow`) and its sound.
  **Sound** - `audio.ui(kind)`: hover, press, back, tab, error, deploy, tick, go, promote, count in the flag tones'
  mallet voice, past the world's gate into the mix (so heard on the title); wired once on the document
  (`public/js/uisound.js`: any button, select or summary sounds by itself, `data-ui` picks by hand), the pad's focus
  and the game's pointer (`PadMenu`'s `onFocus`, `VirtualCursor`'s `onHover`), the match's start countdown and the
  combat line's; Settings > Audio > Interface sounds (`gl.uiSound`). **States** - `hud.setConn` takes
  `{ kind, title, detail, progress }`: a card under the tickets with a drawn mark, heading, detail and a bar while the
  map loads, for connecting, loading, reconnecting, offline, a new version, server full and turned away (a line of
  text still works: its kind from the words, `connKind`). **Sweep** - an audit of every screen's wording: notices all
  upper case, `S` / ` m` / `m/s` units, key caps through `kbd()` (join, the offer card, resume), British spelling
  (NEUTRALISED, ARMOUR), curly apostrophes, ellipses on every wait, one name each (squad beacon, sprint, bot skill,
  spawn point), the best K/D as a ratio.

### 4d. Options and accessibility - M
Key and button remapping (the controls sheet is generated from `CONTROLS`, so the table becomes editable);
sensitivity per zoom level (hip, aimed, scoped) and stick curves and dead zones; hold or toggle for crouch and
sprint; crosshair colour, size and style; colour-blind-safe team colours (and anything where red alone carries
meaning); subtitles for radio callouts; HUD scale; a reduce-motion switch gathering the camera shake, bob and blur
settings.

### 4e. Rumble - S
`GamepadHapticActuator.playEffect('dual-rumble')` where the browser has it: a tick per shot scaled by weapon, a
thump for hits taken by direction and damage, the tank's cannon and its engine at idle, near blasts, landing.
`navigator.vibrate` on Android for hits and deaths. A switch and a strength slider. Small work for how much it adds
to the tank on a pad.

### 4f. A place to learn - M
A private-match preset, "Proving ground": no tickets, bots that stand and move but don't shoot, every vehicle at
the HQ, and a short guided run of prompts (move, shoot, vault, gadget, revive, tank, helicopter, spot and ping).
Offered once from the title to a new profile (`gl.profile.joined`), always there in the lobby.

### 4g. Photo mode and a free camera - S-M
From the pause menu in a private match or as a viewer: free flight, field of view, depth of field, time and weather
(`BF.env`), HUD off, save a PNG at the full pixel budget. It's also how the ten moments and any trailer get shot.

---

## Stage 5: Sound finish

- **The listener's open notes:** scenes still at 3 (rifle at 150 and 400 m, MG at 100 m, vehicle explosion,
  crumble, thunder, impacts, hit markers, hurt, kill stings), the flag tones' latest version unrated, and the music
  cues, which were picked by analysis and never listened to in play.
- **Bodies make sound:** kit rattle and cloth by gait and stance, timed to the clips' footfalls; effort on vault,
  mantle and landing; breath after a long sprint; a voice when hit and when dying (per voice, per faction).
- **An announcer per faction** over the radio for the round's turns: a flag lost or taken by name, the mast down,
  tickets low, the transport inbound, the train changing hands. One line at a time, under `LINES`' rules.
- **Positional callouts** for teammates within earshot, radio for the rest.
- **Mix:** a pass on priorities (your own weapon and near threats over everything, the war past the edge under
  them), checked in the sound lab on laptop and phone speakers.

## Stage 6: The outside of the box, and not breaking

- **Errors reported:** `window.onerror` and unhandled rejections as telemetry events with the build's commit, so a
  broken client is known the day it breaks. A WebGL context loss recovers in place (rebuild the renderer from the
  map in hand) instead of reloading.
  *Done (2026-12-21):* the errors were already telemetry's (`error` events, `stalls`). **The context loss:** the frame
  stops drawing while it's lost (the socket and the timeline go on), the wait card says RESTORING GRAPHICS, and when
  the browser gives it back the renderer is made again on the map in hand (`glLoss` / `rebuildGraphics` in `main.js`:
  the shaders, the mesh packs from the cache, the characters from `CHARS`, the HD textures, the governor's step, a
  full static rebuild; decals and scorch start clean); not back within 8 s, or a fourth loss in five minutes, the old
  reload card. Telemetry `contextLost` / `contextRestored`; `BF.loseContext(ms)` to try it. Tried in Chrome in play:
  back in ~0.5 s with everything drawn, the soldier still alive.
- **A release sweep**, written down and walked before a build goes from qa to main: five biomes, three device
  classes, the ten moments, the reel, the lab's checks at zero warnings.
- **First impressions:** app icons and splash screens for the PWA and the desktop app, a share image and
  description for links, a 30-second trailer cut from the ten moments with photo mode.
  *Done (2026-12-21), the splash screens and share image* (`tools/splash/`): iOS start-up images for 21 screen
  sizes in both orientations (`public/splash/`, the title's wordmark on its ink with faint contours, 64-colour PNGs,
  3.2 MB for all, one fetched per device, kept out of the service worker), the manifest's colours matched to them
  (Android draws its own splash from the manifest), and the link preview (`public/share.jpg`, 1200 x 630: a frame
  of the game - `BF.grab()` - with the wordmark and two lines; `og:` and `twitter:` tags, relative, since the server
  doesn't know its own address: Facebook and LinkedIn want an absolute one). Still open: the desktop app's icons and
  the trailer.
- **Curated maps:** the ten-map set (two per biome) each given an art pass once Stages 2-3 are in: dressing at the
  flags, a signature view, a default hour and weather that flatters it.

---

## Order of work

Interleaved so something visible lands early in each area, characters and animation always ahead.

| # | Step | Area | Work |
|---|---|---|---|
| 1 | Stage 0: reel, blend checks, ten moments, known defects | yardstick | S-M |
| 2 | 1a upper-body life, 1h spring bones | animation | M |
| 3 | 1d.1 deaths settled on the ground; the six pops | animation | M |
| 4 | 1c gaits and idles rebuilt to measured motion, then 1b transitions | animation | L |
| 5 | 1d.2 physical falls | animation | L |
| 6 | 2a first-person arms and weapon surfaces; 1g handling | characters | M-L |
| 7 | 3a ambient occlusion and contact shadows; 3b TAA | picture | M |
| 8 | 2b kit rebuilt and baked; 2c materials; 2e detail and light | characters | L |
| 9 | 4a soldier on the deploy screen and round-end line-up | presentation | M |
| 10 | 1e missing states; 1f acting; 2d readability and variation | animation / characters | M |
| 11 | 3c vehicles (tank first); 3d grass; 3e water | picture | L |
| 12 | 3f FX lab and pass; 3g grades | picture | M |
| 13 | 4c interface finish; 4d options; 4e rumble | presentation | M |
| 14 | 4b round opening; play of the round; 4f proving ground; 4g photo mode | presentation | M |
| 15 | Stage 5 sound; Stage 6 | finish | M |

Steps 1-6 are all client or build work with no wire change. The first wire change is the play of the round (a
round-end event) and, if chosen, bot aim easing (server behaviour, no format change).

## Decided (2026-12-13)

1. **Animation stays keyed** for now (no capture set-up to hand), to a realistic and detailed standard: 1c's method.
2. **Physical falls: yes** (1d.2).
3. **HD textures by default on desktop high: yes** (3d).
4. **Bolder uniforms: yes**, where friend-or-foe at range measures weak (2d).
5. **Bots' aim easing (1f):** visual only, until said otherwise. Changing their inputs touches balance.

Work is on the branch `polish`, cut from `main`.
