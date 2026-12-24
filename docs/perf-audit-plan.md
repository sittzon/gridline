# Performance audit, December 2026: low-end devices

An audit pass for the devices that limit us (iPhone 12 mini, iPads, Intel laptops on Direct3D, a UHD 600
Chromebook), the changes since the last phone measurement that made things worse, and whether the low preset can
have grass. A plan, not a log: nothing here is built yet.

Sources:
- **Field telemetry**, 21 days to 2026-12-21, from production (`gridline`) and QA (`gridline-qa`) on the Mac mini,
  plus this checkout's dev telemetry (the LAN iPhone, whose JavaScript runs 14-28x slower than production's, likely
  without a JIT: use it for ranking, not absolute numbers).
- **Code review** of the 160 commits since 2026-12-09, the last day the iPhone was measured on purpose, and of the
  renderer's per-frame CPU path since late November.
- **One local measurement** (grass at the phone's 678x313, M1 Pro), below.

What isn't here: anything measured on a phone at HEAD. Phase 0 is that.

## Where we stand

| Device (where) | What Auto settles on | fps | frame p50 / p95 | hitches/min | page CPU | Notes |
|---|---|---|---|---|---|---|
| iPhone 12 mini, home-screen app (prod) | 678x313 low -8 C3 @30 | 30 | 33 / 44 ms | 73.5 | 5 ms | 25 WebGL context losses in "null GPU" sessions |
| iPhone 12 mini, home-screen app (QA) | 848x391 low -7, 1218x563 low 0 @30 | 29.8 | 33 / 44 | 50.6 | 5.2 | render CPU doubled Dec 18-19 (below) |
| Newer iPhone 393x852 (QA) | 848x391-1018x469 low -7 @60 | 59.4 | 17 / 21 | 1.5 | 4.5 | the class above is fine |
| iPad 834x1194 (QA) | 827x578 low -8 @30 | 24.1 | 42 / 56 | **268.6** | 8.8 | stalls up to 30.8 s; 5 context losses |
| iPad 834x1194 (prod) | 1723x1203 low -8 (a size the player set) | 25 | 40 / 58 | 189 | 7.4 | GPU frame 27-56 ms at that size |
| Android, Xclipse 920 (prod) | 1413x652 low -4 @60 | 59.2 | 16 / 25 | 26.7 | 10.5 | fine |
| Intel Iris Xe, D3D11 (prod) | 1344x722 high -4 lite @30 | 30 | 33 / 33 | 13.8 | 9.7 | GPU 15 ms: terrain 2.9, post 2, static 1.4; **shaders compiled at 71 s** |
| Intel 0x7D45, D3D11 (prod, QA) | 1344x722 high -4 lite @60 | 54-56 | 16 / 33 | 7-25 | 8-9.5 | GPU 14.5 ms: terrain 2-3, post 2-2.5, grass 1.3-1.6 |
| Chromebook, UHD 600 (prod) | 683x384 **high** -8 C5 @30 | 12.9 | 66 / 116 | 450 | **35 ms** | renderer created at 30 s, first frame at 53 s |

What the numbers say:

1. **On iPhones and iPads the problem is hitches, not the average frame.** The page's own work is 4-9 ms; the
   rest of each frame is Safari's GPU process and the GPU. The QA frametest (2026-12-09) found frames at ~25-28 ms
   whatever was taken away - even a quarter of the pixels - and only an empty frame at 16.7 ms: per-draw and per-pass
   overhead, not shading. The hitch logs name the frames over 100 ms:

   | cause noted around the frame | iPhone prod | iPhone QA | iPad QA |
   |---|---|---|---|
   | shot | 646 | 372 | 124 |
   | render targets reallocated | 220 | 385 | 45 |
   | shadow re-cast | - | 255 | 96 |
   | static patch / destroy | 197 / 159 | 202 / 243 | 34 / 27 |
   | map image | 154 | 228 | 19 |
   | static rebuild: meshes | 134 | 187 | 5 |

2. **Windows on Direct3D 11 freezes 23-35 s at the box shader's first draw** (GTX 1080, Intel Arc, Intel 0x7D41;
   "title hold gave up waiting on: box"). The same GTX 1080 took 3.3 s on QA, out of Chrome's shader cache, so the full
   freeze comes back for every Windows player after every deploy that changes `shaders.js`. `BOX_FS` has grown
   from 67 KB to 77 KB since Dec 4, with 159 `vnoise` call sites (each one inlined by ANGLE) and `skyColor` called four times in `main`.
3. **The Chromebook was left on the high preset at relief 8.** QA already has the fix (`[0.5,'low',8],[0.42,'low',8]`
   and the CPU judged against the frame interval, 269da52 / fieldkit bff9a44); production doesn't.
4. **Regressions show in the trend.** On QA's iPhone, `render` CPU was ~1.2 ms a frame Dec 6-11, 1.6-1.8 ms
   Dec 15-17, and **3.0-3.5 ms Dec 18-19**. `r.viewmodel` went from 0 to 0.4 ms (Dec 15: optic glass, the arms' own
   mesh, brass) and then to **1.1-1.55 ms** (Dec 17: the hand-made first-person arms). `soldiers` went from
   0.4-0.5 ms to 0.75-1.3 ms (the life layer, the long-gun holds, the sling, the arms trap). Windows with
   `r.viewmodel` at 8-17 ms appear in the slowest-windows list. Separately, on the LAN phone, `render` grew +1.0 ms
   between Nov 30 and Dec 5. That was content growth: 787 → 1109 meshes, each with six instance lists that are
   walked about 10 times a frame.
5. **Phones were given 5,000 particles.** `fx.budget = fx.max * cpu.c.budget`, and C3 (a phone's default) has
   budget 1. The slowest phone windows (Quiet Bend, 64 soldiers) had 4,100-4,400 particles alive with
   `v.particles` at 21-23 ms of CPU.
6. **Errors in play.**
   - `fx.tracer is not a function`: fixed in a946efa, but production and stale QA caches still throw it, up to 72
     times a session.
   - `undefined is not an object (evaluating 'c.x')` at main.js:8226 on a QA build (30 times in one session).
   - One `Shader compile failed: null`.
   - `Load failed` rejections.

## Findings

Effort: S (hours), M (a day or two), L (more). "Verified" means read in the code; costs are estimates unless
measured.

### A. Hitches on phones and tablets

- **A1 Shot frames (the top cause everywhere on Apple).** These frames take 100-1000 ms with a few ms of the page's
  own work. Unproven candidates:
  - **The muzzle flash's point light** (every shot, 0.06 s). Any light makes the terrain chunks it reaches draw with
    the lamp variant. On Apple's compiler, lamp code made the whole terrain program 1-4.6 ms dearer on an M1
    (render-opt-plan §7), and it draws the terrain twice per pass: with lamps and without.
  - **The flash's particles**, now 11 particles (18 big), 9-13 of them additive, where it was 5, with no distance or frustum cull, for
    every shot on the map (0771257).
  - **The decal upload.**
  - **The sounds.**
  - **A first use of a pipeline state** by Metal, which `renderer.prewarm`'s 1x1 draws may not cover.

  `?shottest` measures exactly these parts. It has not been run on any phone (the Mac mini found none). Fix after
  measuring. Likely: no point light for flashes on phones (`uFlashAmb` alone), flashes beyond ~120 m or off-screen
  as their light only, and on C3+ the star, glow and one streak. **M**
- **A2 Render targets reallocated (top cause on QA's iPhone).** On phones the targets follow the step in use
  (`fitTargets`). They shrink at every safe moment (death, menu, map) and grow when the governor tries a step up,
  so each failed trial costs two reallocations. Fix: shrink only when the step has stayed smaller for ~30 s and is
  ≥25% smaller; grow only on the deploy screen; count reallocations by mode in telemetry. **S**
- **A3 Shadow re-casts from far showpieces** (verified). A still group 300-700 m off (the plant, castle, turbines)
  drops out of `stillSeen` when it leaves the view or changes distance band. That bumps the still version and
  forces an immediate full static re-cast of terrain, boxes, props and every still group, though it lies far
  outside the 72 m shadow box. Fix: a still group enters the shadow cache only within shadow reach of `shadowC`.
  **S**
- **A4 A synchronous query in the view-model pass** (verified). `gl.isEnabled(gl.CULL_FACE)` (renderer.js:3970)
  runs every frame an optic's glass is drawn. In Safari's GPU-process WebGL that is likely a round trip that
  flushes and waits. Keep the cull state in JS. It could explain part of `r.viewmodel`'s 1-1.5 ms, and its
  8-17 ms windows when the GPU process is busy. **S**
- **A5 Load-time stalls on the title** (these mostly hit the title, where they hurt less):
  - **The map image**, built once a map with a 512-768² loop of `heightAt` / `normalAt` (one array per call) on the
    main thread: move it to a worker or spread it over frames.
  - **`static rebuild: meshes`**, as each mesh pack arrives: rebuild once after the last main pack.
  - **First uses** of `terrainNL` / `boxD` / `tree`, at 0.5-1 s each: drop the variants the step can't use from
    the prewarm (`ao`, `aoApply`, `portrait` on phones).

  **S-M**
- **A6 The iPad hitches 4x more than the iPhone** (269/min), with stalls up to 31 s. Nothing above explains why:
  run Phase 0's tests there first.

### B. Shader compile on Windows (Direct3D 11)

- **B1 Make `BOX_FS` small enough to compile in seconds.** One program draws structures, vehicles, props, debris
  and the held weapon. Split it with `#define`s by what each pass can meet:
  - **structures**: no weapon materials (GUNSTEEL, POLY, ANOD, BRASS, LENS) and no painted-steel wear;
  - **dynamic**: no masonry;
  - **view model**: weapon materials only.

  Separately, compile HD textures (`uHd`) into a variant only when the pack is on. **M-L**
- **B2 Cheaper `vnoise`.** Each cell's four corner hashes come from one `texelFetch` of a small noise texture
  (render-opt-plan §7 left this unbuilt; the cost is a tiling pattern). It shrinks every inlined call: compile time
  on D3D, and the noise's share of runtime, about half the terrain shader. **M**
- **B3 Keep the box shader's source stable between deploys**, so Chrome's shader cache survives: no cosmetic edits
  to `BOX_FS` in routine releases. **Process**
- **Measure:** `BF.shaderTimes(['box', 'terrain', 'skin', 'water'])` on a Windows machine before and after (it
  compiles, links and draws each program alone).

### C. Memory and context losses (iOS)

25 context losses in the iPhone home-screen app (prod), 9 across the iPads. af1722a now recovers in place; the
causes remain.
- **C1** Soldier maps on phones are uncompressed RGBA8 at 1k (runtime compression was turned off because it held a
  core for minutes). That is ~5.6 MB a map, ~67 MB for the bodies plus each class's first-person arms. Ship ETC2
  (or ASTC) files made at build time: ~4x less memory, no runtime encoding. **M**
- **C2** `characters.bin` grew from 16 to 20.5 MB raw (7.2 → 10 MB gzip). L0 alone is 8.9 MB raw, and phones on
  low never draw it (`fullFrame` max 0). Move L0 to a pack phones don't fetch; the first-person fallback (`C.arms`,
  cut from L0) needs its own small cut. **M**
- **C3** Measure first: Web Inspector's memory timeline on the phone, and whether losses follow backgrounding the
  app (likely for the home-screen app) or memory peaks (map changes, packs arriving).

### D. CPU work low settings don't gate (recent)

| # | What | Gate today | Fix | Effort |
|---|---|---|---|---|
| D1 | Phones' particle budget 5,000 (above) | none | cap by device class: phone ~1,500, tablet ~2,500; keep the smoke screens' own ceiling | S |
| D2 | View-model CPU 1-1.5 ms on iPhone since Dec 15/17 | none | profile with `BF.renderer.fpOld = true` and without optics to split arms from glass; then A4, one `setCommon` | S-M |
| D3 | Ragdolls on Intel laptops (3794a48): up to 6 substeps x 8 iterations x 21 links, ~860 `queryBoxes` a frame with 4 | desktop only | scale `RAGDOLL.most` by CPU level (C0 4, C1 2, C2+ 0); collide on the last iteration only | S |
| D4 | Own soldier's shadow (3d4323d) posed at full rate every frame, and it takes a full-detail slot from an enemy (desktop medium shows 1 full-detail soldier, not 2) | none | `seen = false` for `shadowOnly`; keep it out of `fullPick` and the arms trap | S |
| D5 | Corpses re-posed for ever (animate + `settleBody`, allocating closures) | CPU level rates | once settled and past the revive window, carry the pose | S |
| D6 | Life layer +25% per pose (022c3ae), sling and wounded layers for out-of-view soldiers | none | skip unless seen; skip life at C4+; hoist closures | S |
| D7 | Arms trap (85a85e7): every full pose within 60 m, an array of 6 matrices and 96 `isFinite` each | none | one soldier per frame, or behind a dev flag once the hunt is over | S |
| D8 | Every shape list (1109 meshes x 6) walked ~10x a frame | none | `ShapeWriter` keeps the keys it touched; upload and draw only those | M |
| D9 | `softCover` loops over all particles every frame although half-res particles barely pay at relief 3+ | none | skip with `partCap` / `compositeLite`, or fold into `fx.update` | S |
| D10 | `motionFrame`, mask `use()`s, HD array binds, terrain per-map uniforms done when the effect is off | none | guard each | S |
| D11 | Strike targets' `targetSig` over every block of every target per frame | strike only | key on a destruction counter | S |

### E. GPU work low settings don't gate (recent)

| # | What | Fix | Effort |
|---|---|---|---|
| E1 | The swash (1a7793c) runs 5 `vnoise` + `sin` on **every underwater terrain pixel** (`shoreH < 0.7`), in `T_LITE` too: Quiet Bend's whole seabed (verified) | `shoreH < -0.02`: the fixed wet result, no noise | S |
| E2 | Water foam: `lace` / `runIn` / contact read on all water, open sea included; no lite water | gate on depth < 0.9, contact or hulls; `if` not `?:` round `hullFoam` | S |
| E3 | Depth of field blits depth every aimed frame where the composite can't use it (`dofOn` ignores `compositeLite`; verified) | `&& !compositeLite` | S |
| E4 | The DMR scope's shadow repaints two full-screen gradients in a DOM layer every scoped frame (`--sx` / `--sy` with the breath) | a transformed child with `will-change`, or the crescent in `COMPOSITE_FS` | S |
| E5 | Soldier L1 nearly doubled (6.8-8k → 13.5-14.7k triangles), drawn to 24 m, where a soldier is 14-30 px tall at 678x313; shadows from L2, +20% | pick the level by height on screen, as props do (`PROP_LOD_PX`): L1 only past ~80-100 px | M |
| E6 | First-person arms 22-29k triangles (were 9.5-15k), drawn with culling off and no pre-pass | cull back faces on the hand-made meshes or join the weapon's pre-pass; a lighter phone level | M |
| E7 | AO and contact shadows on desktop title views (medium) and Intel's high steps through relief 2; the AO target allocated with AO off; ~55 screen-sized smoke puffs inside a smoke screen (a gameplay floor, unmeasured on phones) | AO off the title; allocate only when on; an in-cloud fog term in place of the near puffs | S-M |
| E8 | Intel: `post` 2-2.5 ms and terrain 2-3 ms of a 14.5 ms frame at 1344x722 | composite-lite and fewer bloom levels earlier in `INTEL_D3D11`'s list; B2 helps the terrain | S |

### F. Downloads and startup

- **F1** The 13 `*_marks` / `*_stamps` meshes have no levels, so `packOf` puts them in the far pack prefetched at
  load: 741 KB of its 840 KB growth. Test `ARMS` first. **S**
- **F2** First-person arms are fetched and uploaded on the first first-person frame, in live play: two uncompressed
  maps with `generateMipmap` in one task. Fetch on class pick on the deploy screen; upload one map a frame. **S**
- **F3** Windows reports `main.js running` at 16.7-21.5 s, where macOS takes 0.1-0.3 s. Likely downloads after
  each deploy; check the boot telemetry per file. **S** to investigate.
- **F4** Chromebook: renderer created at 30 s and first frame at 53 s (bakes and shaders on Mesa). B1 and B2 help;
  measure with `BF.boot`.

### G. Governor and measurement

- **G1** Deploy QA's governor change to production (the Chromebook stays on high otherwise).
- **G2** `?passtest` on the iPhone is unusable as it stands: every pass costs ~2-3 ms, including passes that are
  off (`grass` 2.66 and `grassNear` 1.81 at the low preset, which draws neither). The cause is the round-robin interleaving. Time each configuration in a
  block of its own, as the floor tests already do.
- **G3** A pinned resolution the device can't hold (iPad at 1723x1203: 27-56 ms GPU frames) should say so in the
  settings panel.
- **G4** Add `r.viewmodel`, particle counts and reallocations to the telemetry's slowest-windows lines.

### H. Grass on the low preset

**Today.** The low preset has `grass: 0`, and relief 7 sets `grassK: 0` on every preset. So phones, the Chromebook
and Intel laptops at relief 7+ draw no blades at all.

That also hands those players an advantage. The server hides prone and crouched soldiers in long grass from bots
(`shared/grass.js`), and on high, grass hides them from players out to ~47 m. On low they lie in plain sight. This
is open decision 2 of `docs/adaptive-plan.md`: "a gameplay floor for … grass near other soldiers", recommended
there but not built. Smoke got its floor; grass didn't.

**Measured (M1 Pro, Opus Crossing at 11:00, 678x313, low preset, `BF.bench` with `repeat: 4`).** The noise is
±0.2 ms on a ~2.5-3.5 ms frame, so read the sizes, not the decimals:

| grass | cost |
|---|---|
| high's two fields (190 x 0.5 m + 120 x 0.17 m) | 0.7-1.3 ms |
| a 56-cell field at 0.5 m (28 m across) with today's far clump (6 blades) | 0.1-0.2 ms |
| the same field with a 3-blade, one-segment clump | within noise (≤0.05-0.1 ms) |

The iPhone's GPU has a quarter of the M1 Pro's cores and runs throttled, but its frame is bound by draws, not
shading. Estimate: a few tenths of a ms and 2-4 draws; to be confirmed on the phone (Phase 0).

**Why today's grass is dear where vertices are dear.** `GRASS_VS` does all of a clump's work per vertex:

- ~10 texture reads (height x5, ground FX, vegetation, roads, fields x2);
- ~10 noise calls (meadow, kinds, gusts x2, near, snow / sand, flowers, the cloud shadow's three);
- the plot and flag loops.

A near clump repeats that 77 times, a far one 30 times. The per-clump answer is the same every time.

**Design, in three steps:**

1. **G-lite, a grass tier for low** (`#define G_LITE`, program `grassLite`). **M**
   - **Clump:** 3 blades, one segment (9 vertices, 3 triangles), wider blades. No MSAA on low, so no
     alpha-to-coverage: blades are kept ≥1 px wide and the field's edge thins by height, not by dropping clumps.
   - **Field:** ~56 cells at 0.5-0.6 m (radius 14-17 m, thinning from ~7 m), in 32-cell tiles, so 2-4 draws.
   - **Vertex shader:** keeps every term that decides where grass grows, so it matches the server's cover: meadow,
     roads, paving, fields, flags, craters, canopy, slope. Drops the looks: kinds, flowers, the cloud shadow per
     vertex, the root palette's extras, the smooth patch.
   - **Fragment shader:** one shadow tap; no point lights (on Apple, lamp code slows the whole program); no sheen
     or backlight.
   - **Placement:** `QUALITY.low` gets the field. Relief may shrink it but never removes it: a `grassFloor` beside
     smoke's floor.
2. **Bake what doesn't move** (helps every preset). **M**
   - At map load, a GPU pass like `fieldGen` writes the per-cell inputs into a map-wide texture at 0.5 m: growth
     density, kind, the root colour.
   - The vertex shader then reads that texture plus height and ground FX, not ~10 textures and ~10 noises.
   - Re-bake when the vegetation map changes (fire, felled trees).
   - It should cut high's grass well below its 0.7-1.3 ms, and Intel's 1.3-2 ms. Measure with `BF.bench` before
     and after.
3. **Grass round concealed soldiers** (optional, the full answer to decision 2). **S-M**
   - A few cells of lite grass round each prone or crouched soldier the server's cover would hide, out to ~60 m.
   - One instanced draw, each patch's centre in a uniform array.
   - Low then hides what high hides, where it matters, for a few hundred triangles.

## The order of work

**Phase 0: measure HEAD on the devices (~1 day).** On QA (production JIT), iPhone 12 mini and iPad, at a fixed
map, hour and spot:
- `?shottest`;
- `?frametest`;
- `?passtest` once G2 is in;
- `BF.prof` with and without optics, with `BF.renderer.fpOld = true`.

On a Windows machine: `BF.shaderTimes`. Also the grass prototype's cost (H1 behind a dev flag). Phase 2 is chosen
from these results.

**Phase 1: quick wins, low risk (each S, ~2-3 days in all).**
- From the findings: D1, D3, D4, D5, D6, D7, D9, D10, E1, E2, E3, E4, A3, A4, F1, F2, G1, G2.
- Errors: drop the arms trap from the hot path; chase `c.x` at main.js:8226.

Done when `npm run test:quick` passes and QA's iPhone `render` is back to ~1.2-1.5 ms a frame.

*Phase 1 status (2026-12-21, uncommitted):*

**Done**

| Item | Change |
|---|---|
| D1 | `PART_CAP`: phone 1,500, tablet 2,000 |
| D3 | `RAG_MOST`: 4 at C0, 2 at C1, none from C2; no `ragPoints` where no ragdoll can start |
| D4 | the self-shadow is never `seen` |
| D5 | `st.lying` carries a settled body's pose |
| D6 | the life layer is skipped for shadow-only soldiers (`p.unseen`) |
| D7 | the arms trap runs on seen soldiers only, with no array per pose |
| D10 | `motionFrame` runs only when motion blur can show; the mask's program switches only with TAA; the HD arrays are bound only when they change |
| E1 | the seabed under −0.025 m takes the swash's fixed result |
| E2 | water foam per part, only where it can show; `textureLod` for the contact mask; an `if` round `hullFoam` |
| E3 | `dofOn` checks `compositeLite` |
| E4 | `#scope .sh` is moved by a transform on its own layer |
| A3 | `castsHere` keeps far still groups out of the shadow cache |
| A4 | no `gl.isEnabled` in the glass pass |
| F1 | 13 markings meshes moved to the arms pack; every mesh byte-identical; the far pack 4.23 → 3.49 MB |
| F2 | first-person arms are fetched on the deploy screen and uploaded a map a frame |
| G2 | the pass test times blocks |
| `c.x` error | `renderMenu` handles maps with fewer than three flags |
| The open M map | The world behind it is softened in the composite (`uSoft`) in place of the CSS backdrop blur, and the sheet's still layer is cached (`bigMapSheet`). Phones and tablets redraw the sheet every 30 ms at most. On an M1 Pro, GPU-bound at 4K, opening the map cost +2.5 to +4 ms a frame; it now costs ~+0.7 ms, within noise |

**Not done**
- **D9.** `softCover` is ~2 µs a frame with a JIT, and the half-resolution path it feeds is what keeps smoke screens affordable on phones.
- **D10's terrain uniforms.** Small.
- **G1.** A deploy, for you.
- **D8 and D11.** Moved to Phase 5.

`npm run test:quick`: everything passes but `test/train.test.js` "a bot engineer goes up onto the deck to mend a cut in it", which failed 3 of 5 runs. It imports nothing changed here (shared/ and server/ only), so it's a flaky test of its own.

*Later on 2026-12-21:*

**Measured on the devices (QA, 6e512f7 / e9257b2)**
- **iPhone:** shots cost nothing (every shot-test part within ±0.7 ms).
- **iPhone:** its GPU frame is ~8 ms of a ~28 ms frame. Safari's per-frame overhead holds it at 30, not shading.
- **Windows laptop:** the muzzle flash's +3.4 ms and five frames over 50 ms went to 0 with the flash's detail levels (at a smaller render size than the first run).
- **The 23-35 s box-shader freeze was already fixed** by 89c1c81 (Dec 3): every such stall ran on protocol 118 or older, and since then the first use costs 1.2-3.3 s once, on the title. B1 and B2 are left for that remainder.

**Built**

| Change | What it does |
|---|---|
| Lighter muzzle flash | 3 particles from relief 5, the light alone far off or out of view |
| First-person arms | A depth pre-pass off Apple GPUs |
| Soldier detail by height | The middle level by height on screen |
| Governor | Trial waits kept across sessions; no faster rate where the measured GPU frame can't fit |
| Paired pass test | Each pass off beside the full frame, median of the differences |
| Blast test | `?blasttest`, an explosion's and a collapse's parts one by one |
| Grass floor | The low preset's light grass, `FLOOR` in `public/js/grass.js`, which relief can't remove |
| Vehicle detail by size | A vehicle's level follows its size on screen as well as its distance: a third fewer triangles in the moving-objects pass at an HQ at 556x300 |
| Soldiers lean on phones | Phones and tablets keep no full-detail soldier level (C2's memory half: ~11 MB of the page's, ~7.5 MB of the GPU's); the download is the same |
| Soldier maps compressed at build time | C1: phones and tablets load ETC2 + EAC maps made by the build (`<map>_1k.etc2`), ~17 MB on the GPU for the twelve body maps against ~67, ~3.5 MB more to download on a fresh load |

**Phase 2: phone hitches (M).** A1 from the shot test's answer, A2, A5. Done when the iPhone shows under 20
hitches a minute in play and the iPad under 60, with no frame over 100 ms around a shot in `?shottest`.

**Phase 3: Windows compile (M-L).** B1, B2, B3. Done when the box program compiles in under 5 s cold on the
GTX 1080 and the Intel machines, and "title hold gave up waiting on: box" disappears from telemetry.

**Phase 4: grass on low (M, then M).** H1, then H2 (it benefits every preset, so it may come first if Phase 0
shows vertex work dominates), then H3 if decision 2 is taken.

**Phase 5: content budgets (M).** E5, E6, E7, E8, D8, D11.

**Phase 6: memory (M).** C3 first, then C1 and C2. Done when the home-screen app goes a week without a context
loss in play.

## Decisions for you

1. **Grass on low as a gameplay floor?** Recommended: yes, the lite field round the camera (H1) can never be
   removed by relief, and H3 can follow. It costs a phone a few tenths of a ms.
2. **Muzzle-flash lights on phones?** Recommended: none (the flash's ambient term only), if the shot test
   confirms they cause the hitches.
3. **Ragdolls on laptops?** Recommended: only at C0-C1.
4. **Hand-made soldiers' levels on phones?** Recommended: pick the level by size on screen, and give phones a
   lighter first-person arm level, rather than reauthoring the meshes.
