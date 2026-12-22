# Rendering optimization plan

Branch `render-opt`. Techniques the renderer doesn't have yet, ranked by what they buy on the devices
that limit us (phones, Intel laptops) against their cost, within the house rules: WebGL2, no npm
dependencies, nothing in `shared/` (determinism) touched.

Already in place, so not on this list: depth pre-passes (boxes, foliage, weapon), the light grid,
the cached shadow map with fades, cell culling with the small-object cull, the budget of near trees,
static patching, the quality governor, triple-buffered bone textures, shader prewarming, hidden
triangle culling, mesh LODs.

## Ranking

| # | Technique | Buys | Work | Risk |
|---|---|---|---|---|
| 1 | Temporal upscaling + TAA | GPU fill rate (phones above all) | M-L | ghosting on foliage and particles |
| 2 | Half-resolution particles | the smoke and dust overdraw spikes | S-M | halos at depth edges |
| 3 | Occlusion culling of the static cells | vertex work and draws in town | M | a frame late: pop-in |
| 4 | Compressed GPU textures (ASTC / BC / ETC2) | texture memory, bandwidth, upload stalls | M | build tooling |
| 5 | Impostors for far trees and showpieces | triangles, shadow casting | M | overdraw, popping |
| 6 | Quantized vertex formats | vertex bandwidth, download | S-M | precision on big meshes |
| 7 | Cascaded shadows, far cascade cached | crisper near shadows at the same cost | M | cascade seams |
| 8 | Terrain LOD (CDLOD) | 1 km maps (`aaa-plan.md` Stage 6) | M-L | cracks, morph |
| 9 | Vertex animation textures for far soldiers | CPU animation past 34 m | M | clip blending |
| 10 | Renderer in a worker (OffscreenCanvas) | main-thread CPU on phones | L | big refactor |
| 11 | WebGPU backend (measured: `webgpu-plan.md`, not now) | GPU-driven culling, cheaper draws | XL | two backends |

Left out on purpose: deferred / visibility buffer (forward + light grid + pre-pass already gets most
of it), mesh shaders and variable-rate shading (not on the web), more interest management (measured:
12-23% bandwidth for ~15% more server time per tick).

## Order of work

Cheapest and safest first, then the big phone win, then the rest:

1. **Half-resolution particles** (#2)
2. **Quantized vertex formats** (#6)
3. **Temporal upscaling** (#1)
4. **Occlusion culling** (#3)
5. **Compressed textures** (#4)
6. **Impostors** (#5)

Each step is benchmarked before and after with `BF.bench` on the same map, views and sizes
(`gridline-models`: clear noon, no bots), and in the scene that motivates it (a smoke cloud, the
town, a far view). Each step is a switch (`renderer.skip` or a setting) so the governor and
`BF.bench` can compare it with the old path. Results go in the log below.

## Designs

### 1. Half-resolution particles
Particles (smoke, dust, steam, fire) are drawn into a target at half width and height with a copy of
the scene's depth downsampled (the farthest of each 2x2, so a particle in front of any of the four
shows) and then composited over the scene with a depth-aware upsample: each full pixel takes the
half-res texel whose depth best matches its own, so particle edges don't bleed over near geometry.
Blending keeps the scene-alpha rule (open-sky mask): the particle target stores premultiplied colour
and coverage, and the composite writes alpha with `ONE, ONE_MINUS_SRC_ALPHA`. Additive particles go
into the same target (premultiplied, alpha 0). Switch: `renderer.halfParticles` (`BF.bench` pass
`partFull` draws them at full size).

### 2. Quantized vertex formats
`models.bin` meshes are float32 position / normal / uv. Positions become int16 normalized per mesh
(a scale and offset per mesh in `models.json`, applied in the vertex shader or folded into the
instance matrix), normals two int8 normalized (octahedral) or four int8, uvs half floats or uint16
normalized. Done at load time first (no change to the files: memory and bandwidth only), then, if it
holds, in `append-meshes.js` for the download too.

### 3. Temporal upscaling
The scene is rendered at a lower scale with a sub-pixel jitter (Halton 2,3) in the projection; a
resolve pass reprojects last frame's output with the camera's matrix (`uReproj` exists for motion
blur) plus per-pixel motion where geometry moves, clamps the history to the current neighbourhood
(variance clipping in YCoCg), and blends ~10%. It replaces FXAA when on. Moving objects without
motion vectors (particles, soldiers, vehicles) are handled by the clamp and by a reactive mask from
the particle target's coverage. Exposed as a governor step below the native-scale floor.

### 4. Occlusion culling
A CPU software rasterizer (in the render path, small: 256x128) draws the occluders - building
wall boxes, large terrain - as depth, and every static cell's and prop group's bounding box is tested
against a max-depth mip of it before `cullStatic` copies it. No GPU queries, so no frame of lag.

### 5. Compressed textures
The character atlases (`<class>_albedo/_normal.webp`) are compressed at build time into ASTC 4x4
(Apple, Android with ASTC), BC7 / BC3 (desktop) and ETC2 (fallback), as `.ktx2`-like raw files with
a small header we write ourselves; the loader picks by `WEBGL_compressed_texture_*` and falls back to
WebP. Needs an encoder on the build machine (`astcenc`, `toktx` or similar), never at runtime.

### 6. Impostors
Octahedral impostors (8x8 views, albedo + normal-depth) for each tree type, used past the low-card
level's distance and in the shadow pass; later the far showpieces (carrier, castle).

## Log

(each step: what was done, numbers before / after, what was kept)

Benchmarks run in headless Chromium (Chrome for Testing 153, ANGLE on Metal) on an Apple M1 Pro at 1920x1080,
MSAA 2x, Opus Crossing at noon, the battle frozen (`G.benchFreeze`); costs are `BF.passTest` (frame with the pass
minus frame without, round-robin, mean of the middle 80% of 40 frames each).

### 1. Half-resolution particles - kept

`drawParticles` / `softCover` in `renderer.js`, `PART_DOWN_FS` / `PART_UP_FS` and `uPartSplit` in `shaders.js`.
Soft puffs (type 0, not additive, not streaks) go to a half-size target with the farthest depth of each 2x2, then a
depth-aware upsample lays them over the scene (premultiplied, so the open-sky alpha holds); sparks, streaks, glows
and cards stay full size. The CPU sums the puffs' discs on screen (`softCover`, in screens of overdraw) and takes
the half path only from `HALF_COVER` (3); the copy, downsample and composite are scissored to the puffs' box.

A smoke grenade's cloud (55 puffs, r 7 m) at a distance ahead:

| view | cover (screens) | particles, full size | particles, half path | saved |
|---|---|---|---|---|
| no smoke | 0 | 0.04 | (not taken) | 0 |
| 120 m | 0.08 | 0.01 | 0.11 forced | -0.10 |
| 60 m | 0.33 | 0.08 | 0.21 forced | -0.13 |
| 30 m | 1.3 | 0.27 | 0.28 | -0.01 |
| 14 m | 7 | 1.35 | 0.87 | 0.48 |
| inside the cloud | 52 | 3.96 | 1.51 | **2.45** (62%) |

On a tile-based Apple GPU blending is cheap, so the break-even is high; on GPUs that blend through memory
(Intel, phones' Mali / Adreno) the saving inside smoke should be larger. The picture: compared side by side, the
half path's smoke is a touch softer at edges, no halos round near poles or grass.


### 2. Quantized vertex formats - kept

`quantizeMesh` in `renderer.js`, `aPosQ` / `aNormalQ` / `uQuantO` / `uQuantS` in `BOX_VS`. Every Blender mesh is
uploaded as int16 positions normalized over its own box, int8 normals (largest component to 127) and an int8 AO:
12 bytes a vertex against 28 (the files are unchanged: this is GPU memory and vertex bandwidth). A 1 m weapon keeps
~0.03 mm, a 300 m hull ~5 mm. `drawBoxes` sets the box per draw only when it changes. `?vq=0` uploads floats.

| | floats | quantized |
|---|---|---|
| mesh vertex memory (1084 meshes) | 17.0 MB | **7.3 MB** (-57%) |
| `BF.bench` frame, town / field / high, 1080p | 12.6 / 13.7 / 14.0 ms | 12.5 / 13.7 / 14.1 ms |
| `props` + `dynamic` cost, field | 1.15 ms | 1.08 ms |

On the M1 Pro the frame time doesn't move (within the run-to-run noise of ~0.3 ms): it isn't bound by vertex
fetch at 1080p. What it buys is memory - 10 MB less on a phone whose browser tab is near its limit - and less
bandwidth on tiled GPUs, which read every vertex again per bin. Pictures compared at the town view and the
first-person rifle: no visible difference (mean pixel difference 3.8/255, all of it the flag cloth and clouds,
which move).

### 3. Temporal anti-aliasing and upscaling - kept, as a setting

`taaJitter` / `taaResolve` in `renderer.js`, `TAA_FS` in `shaders.js`; Settings > Post effects > Anti-aliasing:
**TAA** (at the render size, instead of MSAA and FXAA) and **TAA upscaled** (rendering 2/3 a side, reconstructed to
the size it would have been); `BF.taa(on, upscale)` from the console. The projection is jittered over a 16-frame
Halton (2,3) sequence; the resolve, at the output size, reprojects the history by the camera from the scene's depth,
clips it to the current 3x3 neighbourhood in YCoCg (mean +- 1.25 sd) and blends 10% (8% upscaled) with luma
weighting; a jump of 4 m, the overview or a new size starts afresh. No motion vectors: a turning camera showed no
trails (the clip), and moving soldiers rely on the same. HUD markers use the unjittered matrix. Bloom, shafts and
the sun test stay at the render size; the composite reads the TAA output.

GPU time per frame (`BF.bench` with `repeat: 4`: four frames back to back, waited for once - without it every
configuration sat on a ~13 ms floor), 1920x1080 output, mean of the six views:

| configuration | ms | vs native |
|---|---|---|
| native 1080p, MSAA 2x (the preset) | 11.2 | - |
| TAA at 1080p | 10.4 | -7% |
| TAA 1280x720 -> 1080p | 7.1 | **-37%** |
| TAA 960x540 -> 1080p | 6.0 | -47% |
| plain 1280x720, MSAA 2x (stretched) | 6.6 | -41% |

So the resolve plus the composite at the output size cost ~0.5 ms over plain 720p, and buy back most of the
picture: against native 1080p (a still town view, PSNR) TAA 1080p 33.6 dB, TAA 720p->1080p 31.4 dB, plain 720p
stretched 30.6 dB; zoomed, the upscaled frame's diagonals are clean where plain 720p's step.

Not made the default, nor a governor step: Auto keeps the canvas at the render size because on phones presenting a
full-size canvas cost more than the scene passes (`resize`'s note), and an upscaled output brings that back. The
next step is to time `taaUp` on an iPhone and an Intel laptop (`BF.taa(true, 1.5)` then `BF.bench({ repeat: 4 })`)
before adding it to `quality-steps.js` below the resolution floor.

### 4. Occlusion culling - measured, not built

Its ceiling first: occlusion culling saves what hidden geometry costs, and the buildings already have a depth
pre-pass (hidden pixels aren't shaded). `BF.bench` with `repeat: 4`, 1080p, splitting each pass into geometry and
pixel shading (`staticShade` / `terrainShade`: the same triangles with a trivial shader):

| view | buildings: all | of it geometry | terrain: all | of it geometry |
|---|---|---|---|---|
| town | ~0 (noise, -0.4) | ~0 | 3.0 | ~0 |
| indoor | 1.4 | ~0 | 3.1 | ~0 |
| field | 0.1 | ~0 | 3.1 | ~0 |
| high | 0.6 | ~0 | 4.6 | ~0 |
| edge | ~0 | ~0 | 5.8 | ~0 |

The boxes' and the ground's triangles cost nothing measurable on the M1 Pro: there is nothing for a CPU
rasterizer or GPU queries to win here, and both cost CPU (a rasterizer every frame the camera moves) or pop-in (one
frame late). Not built. What the measurement found instead: **the terrain's pixel shading is the dearest pass in
every view, 3-6 ms of an ~11 ms frame** - the next thing to work on (a cheaper far-ground variant, or the lite
shader past some distance).

### 5. Compressed GPU textures - kept

(Since 2026-12-22 the worker does the reading back too and keeps the result between loads: `charmaps.js`,
`client-perf-plan.md` item 2. What follows is how it was first built.)

`texcompress.js` (encoders), `texcompress-worker.js`, `compressCharacters` in `renderer.js`. The download is
unchanged (the WebP maps): once a class's maps are up as RGBA8, each is read back (from a plain RGBA8 copy, so an
sRGB readback can't change it), its mips built (2x2 boxes of the stored values: the albedo's alpha is data) and
encoded in a worker, then swapped in. **BC7** (mode 6: PCA line, one least-squares refit, exhaustive weights) where
`EXT_texture_compression_bptc` exists, else **ETC2 RGBA8 + EAC alpha** (ETC1 individual / differential modes, both
flips, all tables; always valid ETC2). `?texc=0` keeps RGBA8, `?texc=bc7` / `etc2` picks.

| | RGBA8 | BC7 | ETC2 + EAC |
|---|---|---|---|
| the 12 soldier maps in GPU memory (2048, with mips) | 256 MB | **64 MB** | **64 MB** |
| encoding, in the background (M1 Pro, one worker) | - | 31 s | 18 s |
| decoded on the GPU vs the file (normal map, PSNR R/G/B/A) | - | 40.4 / 40.8 / 42.6 / 53.6 dB | 33.4 / 33.6 / 28.9 / exact |
| soldiers' pass, 24 soldiers at 3-13 m, 1080p | 2.07 ms | 1.95 ms | 1.85 ms |

Phones and tablets use the 1024 maps (`smallMaps`): 64 MB -> 16 MB, a quarter of the blocks to encode. The
soldiers looked the same up close in all three. Costs to know: each map's readback is a synchronous `readPixels`
(16 MB at 2048, 4 MB at 1024) on the main thread, once a load; ETC2's encoder is the simple one (the roughness channel
is its weakest at 29 dB). A better ETC2 / an ASTC encoder, or WebCodecs' `ImageDecoder` to skip the readback, would
be follow-ups.

### 6. Impostors - measured, not built

Their ceiling: the low-card trees (what impostors would replace) left out of the main and shadow passes
(`BF.bench` pass `farTrees`, added), 1080p, `repeat: 4`:

| view | all foliage | the low-card trees |
|---|---|---|
| town | 0.47 | 0.25 |
| indoor | 0.38 | 0.11 |
| field | 1.06 | 0.48 |
| forest | 1.85 | 0.25 |
| high | 1.43 | 0.90 |
| edge | 0.17 | 0.10 |

An impostor still covers about the pixels its tree does (a quad with an alpha-tested atlas), so it would win back a
part of these at most: ~0.1-0.45 ms. Not worth an atlas baker, a shader and a third level on this GPU; worth
measuring again on a phone (`BF.bench({ passes: ['farTrees'], repeat: 4 })`), where vertex work weighs more. The far
showpieces (carrier, castle) are already a few thousand triangles each and drawn once: nothing to win there either.

### 7. The terrain shader - kept

Measured first by taking parts out of `TERRAIN_FS` one at a time (a program swapped in from the page, `BF.bench`,
1080p, `repeat: 4`, Opus Crossing at noon; frame ms, the full shader's terrain cost beside it):

| view | full shader (terrain) | lite | no value noise | no shadow lookup | no fog | lighting: sun only |
|---|---|---|---|---|---|---|
| town | 9.43 (3.11) | 8.17 | 7.81 | 9.39 | 9.33 | 8.27 |
| field | 11.09 (3.23) | 9.69 | 9.24 | 11.10 | 11.02 | 9.52 |
| high | 11.19 (4.91) | 9.33 | 8.45 | 11.22 | 10.82 | 9.70 |
| edge | 11.98 (5.90) | 10.11 | 9.10 | 12.10 | 11.62 | 7.20 |

The shadow lookup and fog cost nothing measurable; the noise is about half the shader; and the lighting's own share
was almost all the **point lights** - with no lights at all (none at noon in any of the views: `numLights` 0, the loop
never entered), leaving `pointLights` out made the terrain 1.0-4.6 ms cheaper, 4.6 of its 5.9 ms looking out over the
land beyond the map. However it was written it cost the same: the light grid lookup alone was free, the 12-light loop,
a 4-light loop, 12 unrolled `if`s and a single light with no loop all cost the full amount, adding the lamps after
everything else (fewer values live) changed nothing, and leaving out the spot lights' building blockers changed nothing.
Any lamp code present in this shader makes Apple's compiler produce a slower program for the whole of it. The box
shader showed nothing of the kind (`BOX_FS` without lamps: within 0.1 ms).

So the terrain has variants without the lamps (`terrainNL`, `terrainLiteNL`: `T_NOLAMPS`, `sunLit` in place of
`shadeSh`), and each frame `renderer.terrainLamps` works out which chunks a light's reach touches (their squares in x
and z against the lights' spheres: exact, since a lamp adds nothing past its reach), whether it touches the smooth
patch, and whether any reaches past the square's edge (the ring); what a lamp reaches is drawn with the lamps, the
rest without. All day that's everything; at night in town 9-13 of the 100 chunks. Two more programs to compile and
prewarm. `BF.bench` pass `terrainLamps` draws all the ground with the lamps, as before.

And two branches: the rock's colour (four noise lookups) only where there is rock, the wildflowers' drift noise only
within their 45 m. Both exact.

| view | frame before | after | terrain before | after |
|---|---|---|---|---|
| town | 9.20 | 8.04 | 3.11 | 1.75 |
| field | 10.85 | 9.16 | 3.23 | 1.45 |
| high | 10.81 | 9.39 | 4.91 | 3.20 |
| edge | 11.70 | 7.09 | 5.90 | 1.07 |

The lite variant (the governor's relief 5 on; phones) gains as much: frames 0.55 / 0.8 / 0.56 / 3.1 ms faster in the
same views. Night: the lamp pools on the ground compared in screenshots, old against new (the flag's waving and the
leaves aside, the same; film grain off).

What's left: the noise, 0.4-1.3 ms spread over ~6 lookups a pixel (`noNoise` on the new shader: town 0.7, field 0.7,
high 1.3, edge 0.4), the fine bump and the rock relief ~0.1 each, the fields nothing. A noise texture (each cell's four
corner hashes in one `texelFetch`) might win back part of the noise, at the price of a tiling pattern: not built.

## Summary

| # | technique | result (M1 Pro, 1080p) |
|---|---|---|
| 1 | half-resolution particles | inside smoke: particles 4.0 -> 1.5 ms; off when there's little smoke |
| 2 | quantized vertices | mesh memory 17.0 -> 7.3 MB; frame time unchanged |
| 3 | TAA / TAA upscaling | 11.2 ms native -> 7.1 ms upscaled from 720p, near-native picture; a setting |
| 4 | occlusion culling | not built: hidden geometry costs ~0 here |
| 5 | compressed textures | soldier maps 256 -> 64 MB in GPU memory |
| 6 | impostors | not built: at most ~0.1-0.45 ms to win |
| 7 | the terrain shader | terrain 3.1-5.9 -> 1.1-3.2 ms (no lamp code where no lamp reaches; rock and flowers branched) |

Next: TAA upscaling as a governor step once timed on an iPhone and an Intel laptop; the lamp-free terrain variants'
gain measured on those too (an iPhone's GPU is Apple's: likely the same; Direct3D's compiler is another matter).
