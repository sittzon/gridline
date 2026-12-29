# Client performance plan, 2026-12-22

A second audit pass, at `a6ed807` (protocol 147). It takes over what `perf-audit-plan.md` left open: every open item
from there has a verdict below. **Phase 1 is built (2026-12-22); what it measured is at its end.** Phases
2-4 aren't.

Old telemetry was used only as a pointer. Everything ranked was seen in the current code or measured at this commit.

## How it was measured, and what that can't tell

- **Machine:** an M1 Pro. "Phone profile" is Chromium set up as a phone (848x391 to 1413x652, touch, the phone's
  steps), not a phone. It is good for counts, memory and what runs; not for a phone's milliseconds.
- **GPU times** were taken while something else used ~40% of the GPU. Each figure is the median difference between
  paired blocks (the frame with and without the thing), with half the pairs' spread as ±. Trust the differences, not
  the frame totals.
- **Safari:** the draw-call test ran in macOS's own WebKit, measuring its GPU process's CPU time.
- **Not done:** no iPhone, iPad or Windows laptop was used, and production's and QA's telemetry wasn't read (no
  documented way in from here).

## The ranking

| # | Change | Evidence at this commit | Expected gain | Size | Risk |
|---|---|---|---|---|---|
| 1 | Instance writers grow on demand | 124 MB reserved for 2,208 instances (phone profile) | ~120 MB of page memory, every device | S | low |
| 2 | Soldier maps: no re-encoding on the main thread | four 133 ms freezes in play, 9-32 s after load (desktop) | those freezes gone; ~1 s of main thread | S-M | low |
| 3 | Smoke coverage counted correctly | says 67 screens where 0.5 are covered | ~1.0-1.3 ms of GPU on desktop in such views | S | low |
| 4 | Music and soldier-map copies let go in play | 43.6 MB + 16 MB held on the phone profile | ~60 MB on phones and tablets | S | low |
| 5 | Moving objects drawn from shared buffers | 2.8 -> 0.9 ms a frame in WebKit's GPU process | ~2 ms a frame in Safari, ~0.6 in Chrome; **measured on the iPhone: 0.5-0.9 ms, dropped** | L | medium |
| 6 | Terrain shading by distance | 6-10 of 17-19 ms looking at a mountain (desktop high) | 1-4 ms on desktops and laptops | M | visual |
| 7 | One looping sound per fire | 0.37 of 5.0 ms of page CPU a frame near fires | ~0.3 ms near fires | S | low |
| 8 | Phones stop downloading the soldiers' full level | 8.9 of 20.5 MB raw, thrown away on arrival | a faster first load on phones | S-M | low |

## Phase 1: memory and freezes (items 1-4, 7)

Small, independent changes with little to go wrong. The memory ones matter most on iPhones and iPads, where the open
problem is lost WebGL contexts (C3); memory is the suspected cause, not a proven one.

1. **Instance writers** (`ShapeWriter.bucket`, `public/js/models.js`; made at `main.js:243-264`). The first use of a mesh
   makes a 512-instance array for it *and for every mesh numbered before it*: ~1,110 meshes x 40 KB, in each of four
   big writers. Make a bucket when it is first written to, start it small, double it up to today's cap.
   *Done when* the writers hold under 5 MB in a 32-bot battle and `BF.prof` shows no change.
2. **Soldier maps on desktop** (`compressCharacters`, `renderer.js`). Every page load uploads each 2048 map again, reads
   16 MB back and encodes it to BC7. Decode and encode in the worker, and keep the result in the Cache API by the
   file's hash (over plain http there is no Cache API: it encodes each time, but off the main thread). The maps' alpha
   is data, so decode through WebGL in the worker: a 2D canvas would premultiply it away.
   *Done when* no frame over 50 ms comes from it, and a second load encodes nothing.
3. **Smoke coverage** (`softCover`, `renderer.js:3141`). It decides whether smoke goes through the half-size pass, and
   counts any puff whose depth is less than its radius as the whole screen, even 300 m to the side. A puff is a quad
   facing the camera, so all its corners have one depth: nearer than the near plane it isn't drawn, otherwise its size
   on screen is exact. Use that, clipped to the screen, for the coverage and for the box.
   | View on Opus Crossing | It says | Really covered |
   |---|---|---|
   | As deployed, HQ | 119 screens | 14.5 |
   | Flag A toward B | 67 | 0.5 |
   | Flag D toward E | 63 | 0.0 |
   | Flag C, away from the smoke | 3.4 | 2.4 |
   | Flag C, toward the smoke | 0.2 | 0.2 |

   Timed with the fix: 1.3 ms (±0.5) and 1.0 ms (±2.2) saved on desktop at 1080p; nothing measurable at the phone's
   settings on this Mac. *Done when* those views skip the pass and a smoke grenade's screen looks the same.
4. **Held copies.** The score stays decoded (43.6 MB) through live play, where it never sounds: let it go some seconds
   after it has faded out on phones and tablets, and decode it again on the way to a menu. The soldiers' ETC2 blocks
   (16 MB) stay in page memory after upload, for a lost context: fetch them from the cache then instead.
   *Done when* both are gone in play, music still starts on the deploy screen, and `BF.loseContext(2000)` recovers.
7. **Fire crackle** (`audio.fireCrackle`): builds new noise and gain nodes every 0.4-1.2 s for each fire near. One
   looping voice a fire, or one for the nearest group.

### Built, and what it measured

Same machine and method as the audit. No iPhone, iPad or Windows laptop has run it yet.

| Item | Before | After |
|---|---|---|
| 1. Instance writers, 32-bot battle, desktop | ~128 MB | 0.95 MB; writing a box costs the same |
| 2. Soldier maps, main thread at load | ~1,530 ms | under 50 ms |
| 2. Frame gaps over 50 ms after deploying | 133 ms each, four times | none |
| 2. Maps encoded on the second load | 12 | 0 |
| 3. Smoke, five views | up to 67 screens counted for 0.5 covered | counted and covered agree in all five |
| 1 + 4. Typed arrays in page memory, phone profile | 208 MB | 84 MB |
| 4. Decoded score and beds in play, phone profile | held | gone after 45 s of silence, back in one decode |
| 7. Fire sound, five trees alight | 0.038 ms a frame | 0.008 ms a frame |

- **2:** the kept blocks are the old encoder's to the byte, in Chromium and in macOS's WebKit. The first load in a browser
  draws the maps at half size for up to ~40 s. The kept ones take ~67 MB of the browser's storage.
- **3:** the smaller box clips nothing: just outside it the picture differs from a whole-screen pass no more than two
  runs of the same one do. The GPU saving wasn't timed again; the audit's 1.0-1.3 ms stands for it.
- **7:** a smaller gain than ranked: the audit's 0.37 ms near fires didn't come back in this test. Fitted to the old sound,
  within ~1.5 dB in most bands and ~2.5 at most from 6 to 55 m; nobody has listened to it.
- **Found on the way and fixed:** a context lost while a tree burned froze the picture for good (the new renderer cleared the
  tree's fire, and every frame after threw); felled trees also stood up again. And every deploy had deleted the HD
  textures' cache, since the service worker cleared all caches but its own two.

## Phase 2: draw submission (item 5) - dropped but for step 2, which is built

**Outcome (2026-12-22):** the iPhone's gain is 0.9 ms a frame at best with frames drawn alone and 0.5 in a row, under the
1 ms set beforehand, for a large change under nearly everything that moves. Steps 3-5 aren't built; step 2 is (below).

The phone profile makes ~2,060 GL calls a frame. About 1,250 are one pattern: per mesh, a buffer upload, a VAO bind,
two uniforms and a draw, and two thirds of the moving-object draws are for one or two instances. The same pattern in a
test page (147 lists, 220 draws, 2,400 instances), all three drawing the identical picture:

| Per frame | WebKit: page / GPU process | Chromium: page / GPU process |
|---|---|---|
| As now | 0.36 / 2.79 ms | 0.10 / 0.95 ms |
| Shared buffers, one uniform a draw | 0.17 / 0.94 ms | 0.03 / 0.38 ms |
| The same with `WEBGL_multi_draw` | 0.06 / 0.91 ms | 0.02 / 0.39 ms |

Why it counts on an iPhone: earlier traces showed one frame in flight, so the page's work, WebGL's thread and the GPU
add up. **It won't reach 60 fps alone.** The December 9 trace put WebGL's thread at 3-5 ms a frame, so ~2 ms is what
there is to win.

1. **Gate, on the iPhone first:** open `/drawtest.html` on it (`public/js/drawtest.js`; ~50 s, says what it comes to and
   sends it as telemetry). It draws a frame recorded from a 32-bot battle at a phone's settings (147 lists, 245 draws,
   2,887 instances, 263k triangles) as the renderer does and in the ways below, each timed whole to a readback, since a
   page can't time WebGL's own process: one frame at a time (alone), then four in a row waited for once. To pass, a way
   saves at least 1 ms alone **and** isn't slower in a row. If none does: stop, and do only step 2.

   **The iPhone 12 mini on QA, 2026-12-22: not passed.** Three runs, the same to within 0.06 ms; every way drew the same
   picture; scripts at normal speed, no error or lost context. The first version of the page judged by the frames alone
   and said "worth building" of the one texture.

   | ms a frame | Alone | Saved | In a row | Saved |
   |---|---|---|---|---|
   | As now | 5.54 | | 3.86 | |
   | One float texture | 4.06 | 1.43 (±0.12) | 4.41 | **-0.52** (±0.04) |
   | Four textures in turn | 4.68 | 0.92 (±0.09) | 3.34 | 0.54 (±0.02) |
   | Uniform blocks | 4.60 | 0.91 (±0.06) | 3.32 | 0.54 (±0.05) |
   | One instance buffer, today's draws | 5.28 | 0.27 (±0.05) | 3.53 | 0.33 (±0.02) |
   | One texture, `WEBGL_multi_draw` (first version) | 4.31 | 1.26 (±0.09) | 4.21 | -0.34 (±0.01) |
   | An empty frame | 0.98 | | 0.24 | |

   One texture overwritten every frame was what lost in a row: the same thing with four in turn is 1.07 ms quicker there,
   but gives up a third of what it saved alone. This Mac was no guide: its WebKit saved 3.4 and 3.9 ms with four textures.

   **A lead, not tested:** even the best way leaves ~3.6 ms over an empty frame, with next to no pixels to shade, so most of
   it is likely the GPU's work on 263k triangles rather than the calls. They're spread over many small meshes (the ten
   heaviest are half), so it would take fewer pieces or lighter levels on phones all round, not one fix.

2. **Lists made when first used.** Every mesh got seven lists at load: ~8,700 VAOs, ~8,600 buffers and ~70,000
   attribute calls, most never drawn with. Worth doing whatever the gate says. **Built** (`ShapeLists` in `renderer.js`).
3. (dropped) **One vertex and one index buffer** for all Blender meshes, one VAO.
4. (dropped) **One instance upload** a frame, into float textures used in turn or into uniform blocks (WebKit has no
   base-instance): the two did alike on the iPhone; never one texture overwritten.
5. (dropped) **A draw is one uniform and one call.** No multi-draw: on the iPhone a little worse alone, a little
   better in a row, and still slower than today there.

*Done when* (step 2) a load makes only the lists it draws with, the picture is identical, and nothing hitches in play when a
mesh is first drawn. It helps loading and memory, hardly the frame rate; with only the lists in use made, D8's walk over all of
them every frame shrinks as well.

**Step 2, built and measured** (this Mac; one run after, two before on the phone profile and one on the desktop's):

| | Before | After |
|---|---|---|
| Vertex arrays on the title / after 12 s of play | 9,245 / 9,246 | 781 / 1,000 |
| Buffers | 9,455 / 9,457 | 3,010 / 3,149 |
| Attribute calls | 73,704 / 73,709 | 6,016 / 7,762 |
| Page's thread making lists by the title, phone / desktop | 32-33 / 29 ms | 4 / 4 ms |
| Graphics process, phone profile, title / play | 473-504 / 505-527 MB | 429 / 454 MB |
| Graphics process, desktop, title / play | 831 / 1,022 MB | 765 / 1,006 MB |
| `render()` on the page's thread, median, phone / desktop | 1.0 / 1.3 ms | 0.7 / 1.2 ms |

- **The picture:** ~255,000 draws of the moving objects over two runs, desktop and phone profile, each pass compared with what
  the old code would have drawn from the same instances: none differed, before or after a lost context.
- **First draws:** at most 33 lists were made in one frame of play on the phone profile and 60 on the desktop's, in frames whose
  `render()` took 1.1 and 1.7 ms. On a page of its own, 33 new lists added ~0.4 ms to a frame in WebKit and ~0.5 in Chromium.
- Not run on an iPhone.

**Found on the way, from Phase 1: a lost context on a desktop could take 26 s to come back.** The new renderer's soldier maps
waited behind the old one's still being encoded, ~3 s a map, in a browser's first half minute. The old ones are given up now
(`rebuildGraphics`): back in 2.8 s, 1.2 of them the test's own.

## Phase 3: terrain on desktops and laptops (item 6)

At high, 1920x1080, HD textures on:

| | Mountain in view (Bitter Saddle) | Opus Crossing |
|---|---|---|
| Frame | 18.9 ms | 14.6 ms |
| Terrain shading | 10.5 (±0.7) | 3.3 (±0.8) |
| of it, HD textures | 2.3 (±1.3) | 1.1 (±1.1) |
| Saved by the lite shader everywhere | 3.9 (±1.2) | 1.0 (±1.3) |

Separate runs of the mountain view put terrain shading anywhere from 5.8 to 10.5 ms, so take these as sizes, not exact
costs.

1. **HD textures stop where they show nothing.** There is no distance limit now: every ground pixel to the horizon
   takes 2-4 fetches a layer, though far off a photo averages out to its mean colour and changes nothing. Fade it out,
   then skip the fetches.
2. **Fine detail by distance in the shader itself:** past ~60-80 m drop what the lite variant drops, each term faded to
   nothing first, so there is no seam (switching the variant at the map's edge drew a lighter band).
3. **Time the new steep rock** (`0922823`) on a quiet machine. Against the old shader it came out 0.6-2 ms dearer on the
   mountain view: too noisy to act on.

*Done when* the mountain view's terrain is a third cheaper with no visible seam in motion, checked on a Windows laptop.

## Phase 3b: fewer triangles (built 2026-12-25)

An iPhone 12 mini at 30 fps drew 0.64-1.54 M triangles and 331-499 draws a frame into 330,000-670,000 pixels, and a
quarter of the pixels saved it little: the scene's pass is as much geometry as shading there. Counted per pass at a
phone's settings (low, relief 4, 1201x555, 24 bots, each flag and HQ of three maps; `renderer.passStats`):

| Mean of the views | Before | After |
|---|---|---|
| Opus Crossing | 426k / 161 draws | 218k / 121 |
| South Gate | 375k / 189 | 231k / 139 |
| Quiet Bend | 394k / 173 | 247k / 125 |
| The heaviest view (Opus Crossing's west HQ) | 784k | 376k |

What went: CLAUDE.md, *What a frame leaves out*. Then a third of the smaller boxes in the cells nearby, counted after
the table (the town 19,300 -> 14,000 boxes). **What it's worth on a phone isn't measured.** Next in line, by the same
counts: the soldiers' far level (2.4-3k triangles for one 16 pixels tall; 35-50k at an HQ), the full-detail tank beside
the camera (47k), trees and their shadows (40-80k on the archipelago).

## Phase 3c: worked out by the server, or off the page's thread (built 2026-12-26)

Where the scenery past the edge stands is the same for everyone, so the server works it out once and sends it beside the map (~10 KB).
What the ground is drawn from, its road texture and the ground under the minimap are worked out in a worker as the map file arrives
(CLAUDE.md, *Where the scenery past the edge stands* and *What a worker does on a map file*); the outer land's heights had been
worked out twice at every change, and the ground's code is 2-4 times quicker besides.
On an M1 Pro with its CPU slowed four times, a phone's settings, how long the picture stands still in all (stops over 60 ms):

| | before | scenery and minimap | and the ground |
|---|---|---|---|
| a change of map to South Gate | 1,166 ms (longest 570) | 597 ms (309) | 484 ms (298) |
| to Quiet Bend | 1,023 ms (375) | 450 ms (240) | 314 ms (219) |
| to Opus Crossing | 771 ms (400) | 406 ms (208) | 306 ms (204) |
| a load, tasks over 50 ms | 1,617 ms | 1,309 ms | 1,244 ms |
| its first picture | 2.42 s | 2.20 s | 2.10 s |

What's left of a change is its first frame, most of it the buildings' boxes and trim (`updateStatic`, `buildExtraStatic`), by the
device's own quality and the meshes it has; and reading the map file (`decodeMap`, ~10 ms at full speed). Not measured on a phone yet.

## Phase 3d: what lands in a blast's frame (built 2026-12-29)

A bot battle at a laptop's settings, the CPU slowed four times: 99% of frames within 36-39 ms, no single cause of the longer ones. Taken out of
the frame a wall falls in: every prop on the map written again when one went with it (`patchProps` flattens that one in its slot,
`slots.propsOn`: ~1.7 ms at full speed to 0.05, the instances the same as written afresh after 45 s of battle on two maps); every shelf's
wall looked up again (`p.wall`, its blocks' ids, kept from the map as it was); a fire's pops made at the first fire near (~2 ms; now with
the engines' sounds, off play). The ~500 ms at the start of a profile is the profiler's own.

## Phase 3e: a new map's buildings laid out in slices (built 2026-12-29)

`layStatic` in `main.js`: the houses' trim, every extra source and the boxes' looks at most ~11 ms a refresh, then the sort and upload in
a refresh of its own, the picture before it left standing; and a carried house's boxes are found once, not among all of the map's for
each house. The instances come out the same, in the same order (five maps). The longest stop at a change of map, a laptop's settings, the
CPU slowed four times (no profiler): Opus Crossing 335 -> 125 ms, Copper Pines 180 -> 95, the Coast 196 -> 115; the new picture 20-60 ms
later. The longest left is `initWorld` (the map file read, the renderer's `setMap`).

## Phase 3f: a Windows laptop's frame, and what else two hours found (built 2026-12-29)

Counted on the Direct3D path run on a Mac (the page told of an Intel UHD 620); **no real laptop measured yet**. The picture is the same.

| What | Before -> after |
|---|---|
| The trees' depth laid before the ground is shaded, the ground drawn near to far (every GPU but Apple's) | the ground's pixels shaded, a share of the picture: Opus Crossing 0.56 -> 0.43, Copper Pines 0.58 -> 0.52, South Gate 0.80 -> 0.57 |
| Each of `box`'s five programs draws its own boxes (Direct3D) | in town 1,175k -> 473k vertices; the whole frame 1,980k -> 1,300k, by a flag 1,251k -> 633k, at an HQ 1,410k -> 764k (with the grass) |
| Grass: only the clumps that are there | clumps drawn 15,104 -> 1,100-4,000 (medium), triangles in view a third to two thirds fewer |
| The ground: what snow, sand or rock covers isn't worked out, nor the clouds' shadow where the sun doesn't reach | South Gate's ground up to a tenth |
| The viaduct's track left out where its parapets hide it | up to 14k triangles |

A whole frame on an M1 Pro at 1440x810, new against old: the Direct3D path at medium on South Gate 6.3 -> 4.6 ms, at high on Opus Crossing 7.4 -> 7.1;
the usual path at high on South Gate 7.6 -> 7.0, elsewhere the same within the noise. The page's own work a frame: the same (the grass lists cost
what the rest saved).

Stops, the CPU as it is here (a slow laptop 4-6 times that): a crater by the map's edge worked out all the land past it, 1.2 -> 0.2 ms
(`ringHeights`' `near`); a collapse's burning rubble wrote every prop again and drew the cached shadow map whole, 0.6 ms -> nothing
(`Renderer.addProp`); engine voices are made one a frame, 2 ms each, not an HQ yard's at once; a room's light by the sun's step 3.5 -> 1.4 ms at most.

Looked at and left: the composite (its fixed cost is the canvas, not the shader), `Math.hypot` (20 us a frame), the mesh's box as an
attribute instead of a uniform (nothing), the page's own style and layout (0.04 ms), the HUD's fonts (~50 us), garbage (460 KB a
frame, thinly spread).

## Phase 3g: weak laptops again (built 2026-12-29)

**A fault of 3f's, fixed:** the grass's lists were read back from the card, and Chrome's `getBufferSubData` waits for the whole
graphics process: 16-57 ms a call here with the card busy; on the GTX 1080 PC 11-22 ms on average, 207 at most. A worker makes the
lists now (`grasscells.js`), and nothing is read back in play. Found by timing every GL call with the card kept busy: an idle card hides it.

| What | Before | After |
|---|---|---|
| Lamps at night: from one light of the cell's mask straight to the next | 0.75 ms | 0.66 |
| The soldiers' and vehicles' maps encoded on a first visit, an M1 core | ~95 s | ~40 |
| Longest stop at a change of map, 1/4 speed (to South Gate / the Coast) | 151 / 118 ms | 100 / 84 |
| The clouds' shadow from a picture, medium | 6.0 ms a frame | 5.9 |

Looked at and left: the ground's shading is a quarter to a third of a weak laptop's frame, spread thin over textures, noise, fields and
the shadow; only a cache of the ground's look round the player would cut it, a large job with a risk to the look, and most of
the ground in view lies within 25 m, where it gains least. Bigger slices for the first map's buildings: the first picture no sooner.
The rest of the frame with every pass off is the page's own calls, not the effects.

## Phase 4: needs the devices

| What | Why it waits |
|---|---|
| The full-screen 2D marker canvas moved into WebGL | Cleared and redrawn every frame; Safari repaints it whole. `?frametest` takes it away: run it first, build only if it shows |
| Item 8: the soldiers' full level in a file of its own (C2) | Sure, but only first loads gain. Any time |
| Render targets reallocated on phones (A2) | Check that it still happens in fresh telemetry |
| iPad hitches (A6) | No cause found from here. `?passtest` and `?blasttest` on the iPad after Phase 1 |
| A lighter first-person arms level for phones (E6) | 22-29k triangles; the phone's main pass is vertex-heavy |
| Composite and bloom steps for Intel (E8), Windows start-up (F3, F4) | Only a Windows machine can tell |

## Looked at and left out

- **Noise from a texture (B2):** built in the page and timed. 0.05-0.2 ms (±0.5) for the terrain and 0.05-0.2 for the buildings:
  nothing. It may still shorten Direct3D's compile, with B1; test that alone on Windows.
- **`invalidateFramebuffer`** after the scene: -1.0 to +0.7 ms, all noise.
- **Garbage collection:** 676 KB allocated a frame, but 0.03 ms of collecting. Chrome only; not checked in Safari.
- **Occlusion culling, impostors:** measured earlier (`render-opt-plan.md`), nothing to win.
- **Particles as typed arrays:** 0.7 ms at 4,200 particles on a desktop, but phones stop at 1,500.
- **Skipping `softCover` (D9):** the loop is cheap; its answer was wrong (item 3).
- **Unchanged from the old audit, small:** D11, E7, G3, G4, H2, H3. **G1** (deploying to production) is yours.

- **On the GPU at a phone's settings (2026-12-26, M1 Pro, 1201x555 on low):** the weapon and arms drawn once instead of twice (nothing),
  a shorter look-up of the sun's shadow (nothing at a phone's settings, ~1% on High, and hard-edged patches on paving), the trees'
  bark from a texture and their shade a card (1-2%), the markers' canvas drawn in WebGL (nothing in Safari's engine).
- **The page's own work in play:** ~2 ms a frame there with 31 bots, the largest single part (picking the trees) 0.17 ms.
- **The road texture sent by the server:** 32-63 KB to save 24-48 ms of a worker nobody waits for.
- **The map's picture sent by the server:** 200-700 KB; it's painted in the worker instead.

## Order

**Phase 1, then the iPhone gate for Phase 2, then 3 or 2 by what the gate says.** Phase 1 is safe and helps every
device. Phase 3 is the biggest win for desktops and laptops, Phase 2 the biggest found for Safari.

After each phase: `npm run test:quick`, the paired test for what changed, and one run on the device it was for.
