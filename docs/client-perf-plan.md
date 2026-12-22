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
| 5 | Moving objects drawn from shared buffers | 2.8 -> 0.9 ms a frame in WebKit's GPU process | ~2 ms a frame in Safari, ~0.6 in Chrome | L | medium |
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

## Phase 2: draw submission (item 5)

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

   **First run, iPhone 12 mini on QA (`f28df3a`), 2026-12-22: not passed.** The page said "worth building", but its first
   version judged by the frames alone. Same picture in every way; scripts at normal speed.

   | ms a frame | Alone | Saved | In a row | Saved |
   |---|---|---|---|---|
   | As now | 5.50 | | 3.90 | |
   | One float texture | 4.07 | 1.39 (±0.09) | 4.41 | **-0.50** (±0.03) |
   | The same with `WEBGL_multi_draw` | 4.31 | 1.20 (±0.09) | 4.22 | -0.33 (±0.03) |

   Likely why: the one texture is written every frame while the GPU may still be reading it, the trap the soldiers' bones
   were in (`boneTexes`). So the test now has four textures used in turn, one instance buffer with today's draws, and
   uniform blocks; multi-draw is gone, since it helped nowhere. On this Mac, saved alone / in a row, ms:

   | | Chromium | WebKit |
   |---|---|---|
   | One texture | 0.52 / 0.48 | 3.32 / 2.20 |
   | Four textures in turn | 0.55 / 0.64 | 3.40 / 3.86 |
   | One instance buffer | 0.22 / 0.41 | 1.00 / 1.84 |
   | Uniform blocks | 0.56 / 0.65 | 3.02 / 3.30 |

   The iPhone has yet to run these.

2. **Lists made when first used.** Today every mesh gets seven lists at load: ~8,700 VAOs, ~8,600 buffers and ~70,000
   attribute calls, most never drawn with. Worth doing whatever the gate says.
3. **One vertex and one index buffer** for all Blender meshes, one VAO.
4. **One instance upload** a frame, into float textures used in turn or into uniform blocks (WebKit has no
   base-instance): whichever the iPhone's second run favours, never one texture overwritten.
5. **A draw is one uniform and one call.** No multi-draw: it helped nowhere.

Start with the moving objects and their shadows: ~180 of ~218 instanced draws. Keep the old path behind a switch until
Intel and Android are timed, since reading instances from a texture costs vertex work. This also settles D8.
*Done when* the calls a frame are under ~900, the picture is identical, and the iPhone's pinned-60 test gains 2 ms.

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

## Order

**Phase 1, then the iPhone gate for Phase 2, then 3 or 2 by what the gate says.** Phase 1 is safe and helps every
device. Phase 3 is the biggest win for desktops and laptops, Phase 2 the biggest found for Safari.

After each phase: `npm run test:quick`, the paired test for what changed, and one run on the device it was for.
