# Engine extraction plan

Goal: lift the parts of Gridline that make an efficient browser multiplayer engine - transport, netcode, the
authoritative server loop, PWA delivery, adaptive rendering infrastructure, input, audio core, asset loading and
dev tools - into a separate, reusable project, without changing how Gridline plays or what it sends on the wire.

The engine keeps Gridline's rules: plain ES modules, no bundler, no frameworks, **zero npm dependencies**. It
runs the same in Node and the browser where it is shared code.

## Distribution: git subtree

The engine lives in `fieldkit/` in this repository until Phase 6, then moves to its own repository and stays in
Gridline as a **git subtree** at the same path: `git subtree split --prefix fieldkit --rejoin` gives it its own history
and marks the join, so it is updated with `git subtree pull --prefix fieldkit <engine-repo> main`. The files stay ordinary files in the tree: the server serves them straight from
disk, the Dockerfile copies them, and nothing needs `npm install`. Engine fixes made here go back with
`git subtree push --prefix fieldkit`.

## What is generic today

- **Already generic** (Phase 0 moves these):
  - `fieldkit/server/ws.js` (was `server/ws.js`): RFC 6455.
  - `fieldkit/wire/codec.js`: `Writer` / `Reader` / `POS_Q` (was in `shared/protocol.js`).
  - `fieldkit/wire/delta.js`: `deltaEncode` / `deltaDecode` and `SnapshotBaselines`, which now takes the snapshot and
    delta message type bytes as options (`shared/protocol.js` subclasses it with Gridline's `S.SNAPSHOT` / `S.DELTA`).
  - `fieldkit/core/math.js` (was `shared/math.js`): clamp/lerp, seeded RNG, noise, `mat4`, `rayAABB`.
  - `fieldkit/pwa/sw.js` (was `public/sw.js`): the service-worker template; the server injects its config
    (since Phase 3: name, version, assets, lazy and bypassed prefixes, shell).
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
fieldkit/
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

Only the browser-facing directories are served (`/fieldkit/core/`, `/fieldkit/wire/`, later `client/`, `gfx/`, ...);
`fieldkit/server/` and the `fieldkit/pwa/` template are never served.

### The game/engine seam

Hand-written hooks, no schema reflection, so the hot paths stay as fast as today:

- **Server:** `encodeCommon(w)` once per snapshot, `encodeFor(client, w)` per client, `onMessage(client, type, r)`,
  `tick()`.
- **Client:** `decodeSnapshot(r)`, `step(state, input)`, `copy(dst, src)`, `quantizeInput`,
  `onEvent(type, r, interpolated)`.

## Phases

Each phase ends with `npm test` green, the fingerprint GOLDEN unchanged and byte-identical wire traffic, so no
`PROTOCOL_VERSION` bump.

0. **In-repo move.** Create `fieldkit/`, serve its browser parts, move the modules that are already generic
   (above) without changing what they do, point imports at the new paths. *(done)*
1. **Server and transport.** Split `server/index.js` into engine host + loop and a thin Gridline entry. Pull the
   framing/delta/backpressure/event plumbing out of `Game.broadcast()` into a per-client `Session`, so the game
   only writes its payloads. Add a recorded-snapshot-stream test that checks the bytes before and after. *(done:
   `fieldkit/server/session.js` - `EventQueue`, `SnapshotSession`, `createNetStats`; `static.js` - `createStaticHost`;
   `sockets.js` - `attachWebSockets`; `loop.js` - `startLoop`; `http.js` - `sendJson`, `fromLoopback`, `adminRoute`,
   `lanAddresses`. `test/wire.test.js` hashes everything the server sends in a seeded battle.)*
2. **Client netcode.** `Net` becomes an engine `Connection` + `SnapshotBuffer`, with the game's senders moved
   out. Write a generic `Predictor` and `EventTimeline` and move `reconcile()` onto them (the vehicle becomes a
   second predicted entity the game hands in). The sub-centimetre prediction tests are the guard. *(done:
   `fieldkit/client/connection.js` - `Connection`, subclassed by Gridline's `Net` with its message formats and
   senders; `snapshots.js` - `SnapshotBuffer`; `predict.js` - `InputQueue`, `absorbError`, `decayError`;
   `timeline.js` - `EventTimeline`. `reconcile()` itself stays in `main.js`: its vehicle, seat, death and spawn
   cases are Gridline's.)*
3. **PWA and update flow.** Make the service worker and the version-mismatch reload configurable: asset list,
   cache name, the URL prefixes it must not cache (`/ws`, `/api`). *(done: the template takes one injected config - `name`, `version`,
   `assets`, `lazy` (prefixes downloaded on first use, Gridline's `/models/`), `bypass` (default `/ws`, `/api`,
   `/healthz`) and `shell` (`/index.html`) - from `createStaticHost`'s `sw` option, which defaults to the engine's own
   template. `fieldkit/client/pwa.js`: `registerWorker` (periodic update check, `onUpdate` when a deploy takes over an
   open page), `reloadForUpdate` (update the worker, reload onto the new build, at most two tries a minute) and
   `installPrompt`; `protocolReload` in `main.js` is now a call to it with Gridline's messages.
   `test/engine-pwa.test.js` runs the generated worker.)*
4. **Platform.** Input, audio core, mesh loader and devtools become engine code plus Gridline's settings
   (`CONTROLS`, sounds, `RELOAD_KEYS`). *(done: `fieldkit/input/devices.js` - `InputDevices`, subclassed by Gridline's `Input`
   with its bindings, touch buttons and the input frame (`sample()`); `menu.js` - `PadMenu`, `VirtualCursor`;
   `fieldkit/audio/core.js` - `AudioCore`, subclassed by Gridline's `Audio` with every sound; `fieldkit/assets/meshes.js`
   - `loadMeshes` (was `public/js/meshes.js`); `fieldkit/devtools/profiler.js` - `FrameProfiler` (behind `BF.prof`),
   `BootLog` (`BF.boot`). Staying in the game: `bench.js` (its views come from Gridline's map), the perf overlay
   (Gridline's readouts) and the terminal commander, whose generic part (a viewer connection, the admin API) is a
   Phase 6 candidate. `test/engine-platform.test.js`.)*
5. **Rendering infrastructure** (riskiest). Move `Program`, the registry and `startShaders` into the engine; the
   game registers its own programs. `dynRes` becomes `AdaptiveQuality` with the game's relief ladder. Cell
   culling and the fading shadow cache become utilities; Gridline's terrain/grass/foliage passes stay in the
   game. Compare with `BF.bench` (`gridline-models` config) and the server's per-tick ms before and after. *(done:
   `fieldkit/gfx/program.js` - `Program` (a `head` function builds the full source; Gridline passes `withHead`),
   `glContext`, `makePrograms`, `startPrograms` / `takeEarly` (the table compiles at page load; Gridline's `PROGRAMS`
   stays in `renderer.js`); `device.js` - `RES_TARGET`, `deviceClass`, `resScale`, `presetDensity`, `renderSize`;
   `gputimer.js` - `GpuTimer`; `geometry.js` - the unit primitives (cube, lathe, cylinder, sphere, capsule, dome,
   pillow); `cull.js` - `extractPlanes`, `sphereVisible`, `buildSizedCells` / `cullCells` (the 32 m static cells);
   `adaptive.js` - `AdaptiveQuality`, which `dynRes` in `main.js` now is, with Gridline's floors per relief level and
   the touch 30 fps fallback passed in. The relief ladder (`RELIEF`, `withRelief`) and the quality presets stay
   Gridline's. The fading shadow cache is woven through `render()` (its passes, casters and textures) and stays
   there: lifting it out needs the render graph a second game would bring, so it waits for Phase 6's proof game.
   `test/engine-gfx.test.js`.)*
6. **Own repository and a proof game.** Split `fieldkit/` out (`git subtree split --prefix fieldkit`), add its own
   tests (loopback client/server, delta round-trips, prediction agreement on a toy sim), a small example game
   (e.g. a top-down arena) that uses nothing from Gridline, and docs: the hooks, plus the determinism and
   protocol-versioning rules from CLAUDE.md made general. Re-add it here with `git subtree add`. *(the engine is
   named **fieldkit** (`fieldkit/package.json`, `fieldkit/README.md`: modules, how a game uses it, the rules). Its tests
   moved to `fieldkit/test/` (Gridline's `npm test` runs them too): the codec, delta packing and a `SnapshotSession`
   feeding `SnapshotBaselines` through lost acks and baselines (`wire.test.js`); the example game end to end over a
   real socket, with a headless client whose prediction must end exactly on the server's position (`arena.test.js`).
   The proof game is `fieldkit/examples/arena/` (`npm run arena` there, or the `arena` launch config), a top-down
   shooter with bots that uses only fieldkit. It needed three small engine additions: `Connection` runs headless
   (`url` option, no `sessionStorage` / page events needed), `InputDevices` works without pointer lock
   (`pointerLock: false`, `pointer`), and `startLoop` returns `stop()`. Rather than removing `fieldkit/` and
   re-adding it, `git subtree split --prefix fieldkit --rejoin` gives the engine its own history (pushed to the
   repository, then at `../gridline-engine`, now `../fieldkit`) and records the join here, so `git subtree pull` / `push` work from then on.)*
7. **Later, in the engine:** interest management and a WebTransport/UDP path (both on Gridline's roadmap), so
   every game gets them. *(interest management is in the engine and opt-in: `fieldkit/server/interest.js` -
   `Interest`, `RecordFrame`, `RecordView`; `fieldkit/client/tracks.js` - `EntityTracks`, `sampleTick`;
   `fieldkit/test/interest.test.js`; Arena uses it. Gridline does not (see Timing): it cut bandwidth but cost server
   time. Transport was left alone: Node 24 has no QUIC (`node:quic` isn't built in), so a WebTransport server
   without dependencies isn't possible yet; WebRTC data channels need DTLS / SCTP / ICE, the same problem.)*

## Timing: the engine must not cost performance

Every phase is timed against the last commit before the engine (`53901fe`, checked out beside the branch with
`git worktree add --detach <dir> 53901fe`), alternating the two checkouts run by run and comparing medians. A phase
that makes anything measurably slower (more than run-to-run noise, a few percent) is fixed before it lands.

- **Server:** `node tools/bench-server.js --root <checkout> --ticks 6000 --bots 32` (`npm run bench`): a seeded
  battle with 16 connected clients that confirm snapshots like real ones, 16 bots and 4 viewers, stepped flat out;
  it reports ms per `game.update()`, ms per snapshot broadcast, the 99th percentile tick and KB/s per client.
- **Client netcode** (Phases 2-3): `node tools/bench-client.js --root <checkout>` feeds the same recorded server
  stream through that checkout's `public/js/net.js` (delta rebuild, ack, clock and jitter, dispatch, the
  interpolation buffer); and `await BF.prof(5)` in a live game with bots on both checkouts (`sim` stage).
- **Rendering** (Phase 5): `await BF.bench()` on the `gridline-models` config, both checkouts served in turn on the
  same machine with the pane in view, plus `BF.prof`.

Results so far (Apple Silicon laptop, Node 22, medians of 7 alternating runs):

| Phase | game.update() | broadcast / snapshot | p99 tick | KB/s per client | client `expand` / snapshot |
|---|---|---|---|---|---|
| baseline `53901fe` | 0.153 ms | 0.154 ms | 0.646 ms | 8.23 | 1.80 µs |
| Phases 0-1 | 0.151 ms | 0.154 ms | 0.648 ms | 8.23 | 1.80 µs |

Phase 2 (client netcode), against the same baseline:

| | `net.js` per snapshot (`bench-client.js`, 2,635 messages, median of 7) | changed per-frame paths (Node micro-benchmark) | live `BF.prof` `sim` (16 bots, hidden pane, 3 x 5 s) |
|---|---|---|---|
| baseline `53901fe` | 2.34 µs | events 26.6 ns, inputs 43.1 ns, error offset 43.7 ns | 0.13-0.14 ms |
| Phase 2 | 2.31 µs | events 28.7 ns, inputs 43.5 ns, error offset 44.0 ns | 0.09-0.14 ms |

The live `remote+events` stage read 0.15-0.17 ms on the baseline and 0.18-0.23 ms on the branch, but the two
battles were not the same (bots, events, frame counts) and the code that changed in that stage costs nanoseconds
(the micro-benchmark), so that gap is the battles, not the engine.

Phase 3 (PWA and update flow) changes no tick or frame code (the worker is built at startup, the update helpers run
on a deploy); timed anyway, medians of 5 alternating `bench-server.js --ticks 6000` runs and 3 `bench-client.js` runs
(the bench's default load, lighter than the table above):

| | game.update() | broadcast / snapshot | p99 tick | `net.js` per snapshot |
|---|---|---|---|---|
| baseline `53901fe` | 0.0616 ms | 0.0985 ms | 0.269 ms | 2.30 µs |
| Phase 3 | 0.0613 ms | 0.0982 ms | 0.269 ms | 2.31 µs |

Phase 4 (platform) changes per-frame client code (the input frame, the gamepad poll, the profiler marks) and the
per-sound audio chain, and no server code beyond the static mounts. Timed in the browser on both checkouts served
side by side (title screen, medians of 5 runs), and the marks in Node (medians of 5):

| | `input.sample()` | `pollGamepad` (no pad) | `audio._chain` (positional) | profiler mark, off / on |
|---|---|---|---|---|
| baseline `53901fe` | 60.0 ns | 1.30 µs | 36.4 µs | 4.79 / 64.9 ns |
| Phase 4 | 58.2 ns | 1.27 µs | 36.1 µs | 4.84 / 64.9 ns |

A live `BF.prof` comparison wasn't usable this time: the pane was hidden, so both tabs ran a handful of throttled
frames a second.

Phase 5 (rendering infrastructure), `BF.bench` on the `gridline-models` config, both checkouts served side by side
(pane in view, seed 7), two runs each alternating; means at 1920x1080. `frame` is the whole frame to a readback
(GPU-bound and clock-limited, see `bench.js`), `cpu` the JS side of `render()` - what this phase touched:

| view | frame, baseline | frame, Phase 5 | `cpu`, baseline | `cpu`, Phase 5 |
|---|---|---|---|---|
| town | 11.82 ms | 11.67 ms | 0.64 ms | 0.62 ms |
| indoor | 11.84 ms | 11.38 ms | 0.70 ms | 0.70 ms |
| field | 11.55 ms | 11.66 ms | 0.64 ms | 0.70 ms |
| forest | 11.59 ms | 11.29 ms | 0.67 ms | 0.69 ms |
| high | 11.98 ms | 11.92 ms | 0.62 ms | 0.70 ms |

The `cpu` runs spread more than they differ (branch run means 0.73 and 0.63 ms, baseline 0.72 and 0.58 ms; the same
draw counts per view on both), so the changed code was timed directly too, from one fixed camera over the town
(`BF.camOverride`), alternating, medians:

| | `cullStatic` | `cullStaticShadow` | `updateStatic` (cells rebuilt) | `sphereVisible` per cell |
|---|---|---|---|---|
| baseline `53901fe` | 0.198 / 0.197 ms | 0.125 / 0.124 ms | 1.6-2.5 ms | 9 ns |
| Phase 5 | 0.195 / 0.193 ms | 0.125 / 0.126 ms | 1.5-2.0 ms | 9 ns |

(A first pair taken on the branch straight after a bench read 0.227 / 0.148 ms against the baseline's 0.194 /
0.122; repeated four times alternately, they were the same.)

Phase 7 (interest management), tried in Gridline and measured against `main` (`5d1436b`) with
`bench-server.js --ticks 6000 --bots 32`, alternating, medians. Bandwidth is now also reported averaged over every
client (`kbAvgClientSec`), since client 0 alone may stay close to the fighting:

| | `main` | tiers 160 / 320 m (every 1 / 2 / 3) | tiers 120 / 250 m (every 1 / 2 / 4) |
|---|---|---|---|
| KB/s per client (average) | 8.28 | 7.32 | 6.34 |
| `game.update()` | 0.157 ms | 0.180 ms | 0.182 ms |
| broadcast / snapshot | 0.16 ms | 0.23 ms | 0.23 ms |
| p99 tick | 0.68 ms | 0.75 ms | 0.79 ms |

The first design held records by repeating what each client was last sent: 28% of records held, bandwidth
unchanged (the delta is against the snapshot the client confirmed, ~3 snapshots back, so the held bytes still
differed). Holding the confirmed snapshot's bytes, with a stamp so the client ignores the older record, is what
saves. The upper bound, nothing beyond 160 m ever refreshed, was 4.56 KB/s. The extra server time is the entity
part of each snapshot assembled per client instead of once; with no wish for more server load, Gridline keeps the
shared snapshot and the engine keeps interest management as an option.

## Risks

- `main.js` (~266 KB) runs on a shared global `G`; splitting it is the bulk of the work and will take several passes.
- `renderer.js` imports `KIND`, `bagWallPoint` and `biome` from the map code; those calls have to become
  game-supplied hooks before the renderer infrastructure can move.
- Callback indirection inside the per-player and per-vehicle loops has to be measured, not assumed free.
