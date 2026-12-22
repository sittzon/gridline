# WebGPU: what an optional renderer would bring, 2026-12-22

**Recommendation: don't build it now.** The saving comes from restructuring how draws share buffers, which WebGL 2 can do
almost as well. WebGPU itself adds 0.03-0.17 ms a frame on this Mac, shades pixels no faster, and would mean keeping a second
renderer. Two devices could change that, and `/gputest.html` measures them: the iPhone and the Windows laptop.

## Measured

One recorded frame of the game's moving objects (147 lists, 245 draws, 263k triangles), drawn by both APIs to the same
picture. M1 Pro, two runs an engine (one for the last row), another session also using the machine.

**The browser's graphics process, ms of CPU a frame** (where the calls cost, out of a page's sight):

| | WebKit | Chromium |
|---|---|---|
| WebGL, as the game draws now | 3.1-4.3 | 0.7-0.8 |
| WebGL, uniform blocks | 1.5-1.8 | 0.4 |
| WebGPU, today's draws one for one | 2.8-3.1 | 0.6-0.9 |
| WebGPU, shared buffers | 1.3-1.6 | 0.2-0.4 |
| WebGPU, recorded, counts from a buffer | 3.1-5.2 | 0.3-0.4 |
| WebGPU, recorded, counts fixed | 0.7 | 0.3 |

- **A straight port gains little.** The gain needs the restructure, and that gets most of the way in WebGL.
- **Recording draws** is the one thing WebGL has no answer to, but in WebKit it only pays with fixed counts. The game's counts
  change every frame, and read from a buffer they cost more than today.
- **Pixels:** the same ground-like shading, against WebGL, saved 0.2-0.5 ms in Chromium and lost 0.3-1.3 in WebKit, mostly
  within the noise. 16-bit maths (`shader-f16`) made no clear difference on this chip.
- **Compiling a big shader:** 328 ms in WebGL and 365 in WebGPU in Chromium, 2.2 and 3.2 s in WebKit (one run each).
- **Features:** both engines here have all the renderer needs: BC and ETC2 textures, filterable floats, 16+ textures a shader.

## What it could do for each device

| Device | What limits it (telemetry) | What WebGPU could take off |
|---|---|---|
| iPhone 12 mini | The GPU: ~8 ms a frame, up to 17 when hot, plus page and WebGL one after another | Some of WebGL's 3-5 ms (9 December trace). The best WebGL way saved 0.5-0.9 ms of the recorded frame there, so expect about that and a little more |
| Mac, Safari | Runs at ~60 fps | Headroom, not frames |
| Windows laptop, Intel | The GPU: 17.4 ms against 5.3 of page CPU (November) | Unknown: Direct3D 12 in place of 11. Its first load spent 4-5 s compiling shaders, later ones 0.2-0.4 |

**Compute shaders** suit work the CPU does in bulk. Here that is particles (0.44 ms a frame on the Mac in Safari, 0.47 on Windows) and
foliage culling (0.37 and 0.47). The iPhone's 1.7 and 0.6 were partly measured on LAN pages, where its scripts run many times slower.
Soldiers' animation (0.6) is mostly game logic. Occlusion culling was measured before and had nothing to win (`render-opt-plan.md`).

**A real gain that isn't speed:** Safari gives WebGPU per-pass GPU times (`timestamp-query`) and WebGL none.

## What it would cost

- `renderer.js` makes 957 WebGL calls of 88 kinds; `shaders.js` is 281 KB of GLSL to have in WGSL too.
- **Upkeep is the bigger cost:** 134 of the last 30 days' 658 commits touched those two files. Each would need doing and
  checking twice.
- **WebGL 2 stays whatever happens.** WebGPU needs https, so LAN games over plain http can't use it, nor can iPads on
  iPadOS 18 (one is in the telemetry) or Firefox on Android.
- The level editor's overlays, the model lab, the benchmarks and the pass tests all reach into the WebGL renderer.

## Risk on the iPhone

WebKit has an open report ([335444](https://bugs.webkit.org/show_bug.cgi?id=335444), 10 December) of a WebGPU game on an iPhone 13
whose graphics process grows ~70 MB while nothing changes, and is killed at ~300 MB. This game's phone profile held 454 MB
in that process on a Mac (not comparable directly), and the iPhone has already lost its context several times, mostly while being traced. Also open: [334001](https://bugs.webkit.org/show_bug.cgi?id=334001), passes dropped
at 120 Hz with timestamps on, and [334346](https://bugs.webkit.org/show_bug.cgi?id=334346), the cost of repeated draws.

## What would change the answer

Run `/gputest.html` (about a minute, over https or localhost) on the iPhone and the Windows laptop. `npm run telemetry`
prints the results, and the page judges itself by the same bar. Build only if, on either one:

1. WebGPU with shared buffers beats **WebGL's uniform blocks** (not today's way) by 2 ms a frame, alone and in a row; or
2. on Windows, the big shader compiles in less than half the time.

And, for the iPhone, only once 335444 is fixed. If it's built: the shaders written once and translated by a build-time tool,
a thin layer in `fieldkit/gfx` under both, moving objects and their shadows first, behind `?webgpu=1`, with WebGL 2 the default.

## Sources

Support: [MDN's compatibility data](https://github.com/mdn/browser-compat-data/blob/main/api/GPU.json) (Chrome 113, 121 on Android; Safari 26;
Firefox 141, not on Android). WebKit's own timings of recorded draws: 334346. The article that prompted a second look:
[WebGPU vs WebGL, OpenReplay](https://blog.openreplay.com/webgpu-vs-webgl-industry-moving/): its gains are for scenes held up by
draw calls or bulk CPU work, and it advises staying with WebGL where neither is the problem.
