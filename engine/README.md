# Engine

The reusable, game-independent part of Gridline: transport, wire codec, netcode, PWA delivery, input, audio,
asset loading, devtools and rendering infrastructure. Plain ES modules, no dependencies, identical in Node and the browser where shared.

- `core/` - math, seeded RNG, noise, `mat4`, ray tests (served at `/engine/core/`).
- `wire/` - `codec.js` (`Writer` / `Reader`), `delta.js` (delta snapshots, `SnapshotBaselines`) (served at `/engine/wire/`).
- `client/` - browser only (served at `/engine/client/`):
  - `connection.js`: `Connection`, a resilient WebSocket session (reconnect with backoff, resume token, clock sync from ping/pong, jitter, delta snapshots rebuilt and confirmed). A game subclasses it with `hello()`, `readWelcome(r)`, `ackMessage(tick)`, `pingMessage()`, `message(type, r)`.
  - `snapshots.js`: `SnapshotBuffer`, the snapshots an interpolating client renders between.
  - `predict.js`: `InputQueue` (unconfirmed inputs, acked and replayed), `absorbError` / `decayError` (the visual offset that hides a correction).
  - `timeline.js`: `EventTimeline`, world events held until the interpolated timeline reaches them.
  - `pwa.js`: `registerWorker({ path, every, onUpdate })`, `reloadForUpdate({ key, maxTries, retryAfter, timeout, onStart, onLimit })` (update the service worker and reload onto a new build, a version mismatch's cure; capped per minute), `installPrompt(onAvailable)`.
- `input/` - browser only (served at `/engine/input/`):
  - `devices.js`: `InputDevices`, keyboard / mouse / pointer lock (with fallback) / game-drawn pointer (`startCursor`) / gamepad (dead zone, edges, menu directions repeating as `PadUp`..., Xbox or PlayStation naming in `PAD`) / touch stick and look drag, look angles with sensitivity and invert. `label(key)` gives a hint's key cap for the device in use from the game's `padForKey`. A game subclasses it and overrides `keyDown`, `buttonDown`, `wheel`, `unlocked`, `padGame`, `padGone`; it sets `onLockChange`, `onCursor`, `onDevice`, `lockBlocked`.
  - `menu.js`: `PadMenu` (a highlight worked by pad through any HTML menu: buttons, selects, sliders, `.tabs`) and `VirtualCursor` (the game's pointer while the mouse stays captured: hover, click, slider drag, scroll; install `handle` as `onCursor`).
- `audio/` - `core.js`: `AudioCore`, the WebAudio graph (master, compressor, `muffle()` low-pass, white and brown noise, outdoor reverb, slap-back echo), the listener, `_chain` (a positional one-shot: distance low-pass, speed-of-sound delay, reverb send, a voice limit that background sounds skip), `_noise` / `_tone` / `_metal`, `_loop` / `_voiceOut`. A game subclasses it (`ready()` runs once the graph is up). Renders into an `OfflineAudioContext` for checks without speakers (served at `/engine/audio/`).
- `assets/` - `meshes.js`: `loadMeshes(base, pre)`, a mesh pack (manifest + one binary of interleaved pos/normal/ao vertices and u16 indices; detail levels as `_l1` / `_l2` meshes) (served at `/engine/assets/`).
- `devtools/` - `profiler.js`: `FrameProfiler` (`frame`, `mark(stage)`, `run(seconds)`: ms per frame by stage, nearly free while off), `BootLog` (startup steps) (served at `/engine/devtools/`).
- `gfx/` - WebGL2 infrastructure (served at `/engine/gfx/`):
  - `program.js`: `Program` (compiled when made, checked on first use so the driver compiles programs side by side; cached uniform locations; `m4` / `v3` / `v4` / `v2` / `f` / `i` setters), `glContext(canvas, attrs)`, `makePrograms(gl, table, head)`, `startPrograms(canvas, table, { head })` at page load and `takeEarly(canvas)` in the renderer.
  - `device.js`: `deviceClass()` (desktop / tablet / phone), `RES_TARGET` (the pixel budget per class), `resScale(mode, ...)` ('auto' aside: a percentage or a named resolution), `presetDensity(q)`, `renderSize(cw, ch, scale)`.
  - `adaptive.js`: `AdaptiveQuality`, dynamic resolution plus a relief ladder of effect levels, steered to the frame-rate target (see its header for the policy and the renderer interface it drives).
  - `cull.js`: `extractPlanes(viewProj, planes)`, `sphereVisible(planes, x, y, z, r)`, `buildCells(data, n, stride, cell)` and `cullCells(cells, src, dst, stride, visible)` for instanced static geometry.
  - `gputimer.js`: `GpuTimer`, per-pass GPU timing where `EXT_disjoint_timer_query_webgl2` exists.
  - `geometry.js`: unit primitives (pos3 normal3): cube, `lathe`, cylinder, sphere, capsule, dome, pillow.
- `server/` - Node only, never served:
  - `ws.js`: an RFC 6455 WebSocket server.
  - `sockets.js`: `attachWebSockets(server, { path, allowedOrigins, maxPerIp, trustProxy, maxPayload, onConnection })`, with liveness pings.
  - `session.js`: `EventQueue`, `SnapshotSession` (per connection: events, then the snapshot as a delta against the newest one the client confirmed; backpressure), `createNetStats`.
  - `loop.js`: `startLoop({ rate, step, bytes, log })`, a fixed-step loop with tick timing.
  - `static.js`: `createStaticHost({ mounts, dev, sw, headers, log })`, compressed static hosting and the generated service worker (`sw: { name, path, template, lazy, bypass, shell }`).
  - `http.js`: `sendJson`, `fromLoopback`, `adminRoute`, `lanAddresses`.
- `pwa/` - `sw.js`, the service-worker template; the host injects one config (`name`, `version` = hash of the assets, `assets`, `lazy` prefixes cached on first use instead of at install, `bypass` prefixes never answered, default `/ws` `/api` `/healthz`, and the navigation `shell`). Never served as is.

Nothing in here may import from `shared/`, `server/` or `public/`. The plan and the phases are in
`docs/engine-plan.md`. This directory becomes its own repository and comes back as a git subtree at the same path.
