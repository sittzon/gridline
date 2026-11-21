# Engine extraction plan

Goal: lift the parts of Gridline that make an efficient browser multiplayer engine - transport, netcode, the
authoritative server loop, PWA delivery, adaptive rendering infrastructure, input, audio core, asset loading and
dev tools - into a separate, reusable project, without changing how Gridline plays or what it sends on the wire.

The engine keeps Gridline's rules: plain ES modules, no bundler, no frameworks, **zero npm dependencies**. It
runs the same in Node and the browser where it is shared code.

## Distribution: git subtree

The engine lives in `engine/` in this repository until Phase 6, then moves to its own repository and comes back
into Gridline as a **git subtree** at the same path (`git subtree add --prefix engine <engine-repo> main --squash`,
updated with `git subtree pull`). The files stay ordinary files in the tree: the server serves them straight from
disk, the Dockerfile copies them, and nothing needs `npm install`. Engine fixes made here go back with
`git subtree push --prefix engine`.

## What is generic today

- **Already generic** (Phase 0 moves these):
  - `engine/server/ws.js` (was `server/ws.js`): RFC 6455.
  - `engine/wire/codec.js`: `Writer` / `Reader` / `POS_Q` (was in `shared/protocol.js`).
  - `engine/wire/delta.js`: `deltaEncode` / `deltaDecode` and `SnapshotBaselines`, which now takes the snapshot and
    delta message type bytes as options (`shared/protocol.js` subclasses it with Gridline's `S.SNAPSHOT` / `S.DELTA`).
  - `engine/core/math.js` (was `shared/math.js`): clamp/lerp, seeded RNG, noise, `mat4`, `rayAABB`.
  - `engine/pwa/sw.js` (was `public/sw.js`): the service-worker template; the server injects `__NAME__`,
    `__VERSION__` and `__ASSETS__`.
- **Generic, but tangled with game code:**
  - `Game.broadcast()` (`server/game.js`): per-client framing, delta against the acknowledged snapshot, the
    32-snapshot history and backpressure cut-offs are engine logic, interleaved with the soldier/vehicle encoding.
  - `public/js/net.js`: reconnect with backoff, clock sync, jitter, the interpolation buffer, `sample()`; the
    game's message senders sit in the same class.
  - `reconcile()` / `replayInput()` (`public/js/main.js`): pending-input queue, replay and visual error smoothing
    (`visOff`) are generic; the vehicle and seat cases are not.
  - `processEvents`: world events on the interpolated timeline, personal events at once.
  - The protocol-version kick and `protocolReload`.
  - `server/index.js`: static hosting with brotli/gzip and the dev cache, SW generation, fixed-step loop,
    connection limits, liveness pings, loopback admin and `/api/stats`.
- **Rendering infrastructure** (`public/js/renderer.js`, `main.js`): the `Program` class with deferred compile
  checks, the `PROGRAMS` table and `startShaders`, `GpuTimer`, `deviceClass` / `RES_TARGET` / `resScale` /
  `presetDensity`, the `dynRes` controller and the `RELIEF` step mechanism, 32 m static-cell culling, the cached
  shadow map with its crossfade, `BF.prof` and `BF.bench`. The scene itself (terrain, grass, foliage, water, sky,
  `MAT`, `shaders.js`) stays with the game.
- **Platform:** `input.js` (keyboard, mouse, pad, touch, pointer lock, game-drawn cursor), `padMenu`, the mesh
  loader with distance LODs, the voice-limited audio graph (`_chain`), the terminal commander's viewer/admin plumbing.

## Target layout

```
engine/
  core/      math, seeded RNG, shuffle(a, rng), determinism hash (fingerprint helper)
  wire/      Writer/Reader, quantisers, delta codec, SnapshotBaselines, message-id registry, version handshake
  server/    ws.js, fixed-step loop, Session (per client: acks, baselines, backpressure, event queues),
             static host (brotli/gzip, dev cache, SW generation), connection limits, liveness, loopback admin + stats
  client/    Connection (reconnect/resume/clock sync), SnapshotBuffer + interpolation, Predictor (pending inputs,
             replay, error smoothing), EventTimeline (interpolated vs immediate), version-mismatch reload
  pwa/       sw.js template, manifest helpers, update/reload flow
  gfx/       GL context + program registry + async compile, GpuTimer, instance buffers, cell culling,
             shadow cache with fade, AdaptiveQuality (dynRes + a game-supplied relief ladder), device classes
  input/     keyboard/mouse/gamepad/touch, pointer lock + virtual cursor, pad menu, key labels
  audio/     voice-limited graph, ambient chains, offline render test harness
  assets/    binary mesh/manifest loader with LOD levels (+ the Blender export conventions as docs)
  devtools/  profiler, bench harness, perf overlay, terminal commander framework (viewer slot, admin API)
```

Only the browser-facing directories are served (`/engine/core/`, `/engine/wire/`, later `client/`, `gfx/`, ...);
`engine/server/` and the `engine/pwa/` template are never served.

### The game/engine seam

Hand-written hooks, no schema reflection, so the hot paths stay as fast as today:

- **Server:** `encodeCommon(w)` once per snapshot, `encodeFor(client, w)` per client, `onMessage(client, type, r)`,
  `tick()`.
- **Client:** `decodeSnapshot(r)`, `step(state, input)`, `copy(dst, src)`, `quantizeInput`,
  `onEvent(type, r, interpolated)`.

## Phases

Each phase ends with `npm test` green, the fingerprint GOLDEN unchanged and byte-identical wire traffic, so no
`PROTOCOL_VERSION` bump.

0. **In-repo move.** Create `engine/`, serve its browser parts, move the modules that are already generic
   (above) without changing what they do, point imports at the new paths. *(done on branch `engine-phase0`)*
1. **Server and transport.** Split `server/index.js` into engine host + loop and a thin Gridline entry. Pull the
   framing/delta/backpressure/event plumbing out of `Game.broadcast()` into a per-client `Session`, so the game
   only writes its payloads. Add a recorded-snapshot-stream test that checks the bytes before and after.
2. **Client netcode.** `Net` becomes an engine `Connection` + `SnapshotBuffer`, with the game's senders moved
   out. Write a generic `Predictor` and `EventTimeline` and move `reconcile()` onto them (the vehicle becomes a
   second predicted entity the game hands in). The sub-centimetre prediction tests are the guard.
3. **PWA and update flow.** Make the service worker and the version-mismatch reload configurable: asset list,
   cache name, the URL prefixes it must not cache (`/ws`, `/api`).
4. **Platform.** Input, audio core, mesh loader and devtools become engine code plus Gridline's settings
   (`CONTROLS`, sounds, `RELOAD_KEYS`).
5. **Rendering infrastructure** (riskiest). Move `Program`, the registry and `startShaders` into the engine; the
   game registers its own programs. `dynRes` becomes `AdaptiveQuality` with the game's relief ladder. Cell
   culling and the fading shadow cache become utilities; Gridline's terrain/grass/foliage passes stay in the
   game. Compare with `BF.bench` (`gridline-models` config) and the server's per-tick ms before and after.
6. **Own repository and a proof game.** Split `engine/` out (`git subtree split --prefix engine`), add its own
   tests (loopback client/server, delta round-trips, prediction agreement on a toy sim), a small example game
   (e.g. a top-down arena) that uses nothing from Gridline, and docs: the hooks, plus the determinism and
   protocol-versioning rules from CLAUDE.md made general. Re-add it here with `git subtree add`.
7. **Later, in the engine:** interest management and a WebTransport/UDP path (both on Gridline's roadmap), so
   every game gets them.

## Risks

- `main.js` (~266 KB) runs on a shared global `G`; splitting it is the bulk of the work and will take several passes.
- `renderer.js` imports `KIND`, `bagWallPoint` and `biome` from the map code; those calls have to become
  game-supplied hooks before the renderer infrastructure can move.
- Callback indirection inside the per-player and per-vehicle loops has to be measured, not assumed free.
