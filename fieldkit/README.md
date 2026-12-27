# fieldkit

An engine for browser multiplayer games: an authoritative Node server with delta snapshots, client-side prediction
and interpolation, PWA delivery, input, audio and WebGL2 infrastructure. Plain ES modules and **no dependencies**:
nothing to install, no bundler. The browser loads the modules as they are; the parts shared by server and client run
identically in both. Node 20+ (22+ for a headless client, which uses Node's built-in `WebSocket`).

It came out of [a combined-arms shooter](#where-it-comes-from), which uses it as a git subtree.

```sh
npm test               # the engine's tests (node:test)
npm run arena          # the example game on http://localhost:8090 (PORT, BOTS)
```

## The example: Arena

`examples/arena/` is a small top-down shooter that uses nothing but fieldkit, and the place to start reading:

- `shared/game.js`: what server and client both run: message types, input quantisation, the deterministic `step()`,
  the snapshot format.
- `server.js`: the authoritative game (60 Hz, 20 snapshots a second, bots) on the static host, WebSocket endpoint,
  snapshot sessions and loop.
- `client/net.js`: `ArenaNet` (a `Connection`) and `ArenaClient`: prediction, reconciliation, the event timeline,
  per-player tracks (Arena uses interest management: far players are refreshed every 2nd / 3rd snapshot).
  It has no DOM, so `test/arena.test.js` runs it headless against a real server.
- `public/main.js`: the page: `InputDevices` without pointer lock, interpolation, `AudioCore` sounds,
  the quality governor (frame-rate tier and resolution: `fieldkit/quality/` with a four-step policy and no CPU levels),
  the service worker and the reload onto a new version.

## Modules

The URL tree mirrors the file tree (`/core/`, `/wire/`, `/client/`, ...; a game can mount them under a prefix such as `/fieldkit/`), so
relative imports resolve the same in Node and the browser. Serve everything except `server/`, `pwa/` and `test/`.

- `core/math.js`: clamp / lerp / angles, `mulberry32` (seeded RNG), noise, `mat4` (`mat4.between`: a unit box stretched from one point to another), `rayAABB`.
- `client/qr.js`: a minimal QR code encoder (byte mode, level M, versions 1-10: up to 213 bytes, enough for a URL):
  `qrMatrix(text)`, `drawQr(canvas, text, px)`.
- `core/ed25519.js`: Ed25519 signing (RFC 8032) and SHA-512 in plain JavaScript, for pages where `crypto.subtle`
  is missing (it exists only on secure pages: https and localhost): `keyPair`, `publicKey`, `sign`, `sha512`. Signing
  only (a server verifies with Node's crypto), not constant-time: a player's own key on their own device.
- `wire/`: `codec.js` (`Writer` / `Reader`, big-endian, `pos()` at 1/64 m), `delta.js` (`deltaEncode` /
  `deltaDecode`: XOR against a confirmed body with zero-run packing; `SnapshotBaselines`, which rebuilds the exact
  full snapshot on the client).
- `server/` (Node only):
  - `ws.js`: an RFC 6455 WebSocket server.
  - `sockets.js`: `attachWebSockets(server, { path, allowedOrigins, maxPerIp, ipHeader, trustProxy, maxPayload, verify, onConnection })`, with liveness pings (`verify(req)` false refuses the upgrade with 401, e.g. without a session cookie; `ipHeader` / `trustProxy`: where the client's address comes from behind a proxy, `clientAddress` in `http.js`).
  - `session.js`: `EventQueue`, `SnapshotSession` (per connection: events, then the snapshot as a delta against the newest one the client confirmed; backpressure: skips snapshots, then cuts), `createNetStats`.
  - `loop.js`: `startLoop({ rate, step, bytes, log })`: fixed steps, catch-up, timing; `stop()`.
  - `interest.js` (opt-in): `Interest` (distance tiers: refresh every n snapshots), `RecordFrame` (the snapshot's entity records, written once and stamped with the tick their content last changed), `RecordView` (per client: fresh records where due, the confirmed snapshot's bytes elsewhere, so held entities cost nothing in the delta).
  - `static.js`: `createStaticHost({ mounts, dev, sw, headers, log, derive, leanScripts })`: brotli / gzip, ETags, files made from others as the host starts (`derive`), scripts sent without their comments in production (`lean.js`; not a minifier: names and line numbers stay; `leanScripts: false` sends them whole), a dev mode that reads from disk, and the generated service worker (`sw: { name, path, template, lazy, bypass, shell, pin }`). In production the shell page is pinned to its build: its scripts are asked for by content tag, through an import map put into it, so a page never runs modules of two builds while an update takes over.
  - `http.js`: `sendJson`, `requestPath` (null for a target that doesn't parse: answer 400), `clientAddress(req, { header, trustProxy })` (the client's address behind a proxy: a header it sets, e.g. `cf-connecting-ip`, or X-Forwarded-For's first entry; only an IP address, else the socket's), `fromLoopback`, `fromLocalTool(req, { header, token })` (loopback, no Origin, and the secret: loopback alone is anyone behind a proxy on the same machine), `adminRoute(req, res, { header, token, handle })` (admin commands; refuses everything without a token), `lanAddresses`.
- `pwa/sw.js`: the service-worker template the host fills in (cache name, version = hash of every asset, the asset
  list, `lazy` prefixes cached on first use, `bypass` prefixes left to the network, the navigation `shell`,
  `workers`: the module workers' scripts, whose own imports are pinned to this build; start them with `pwa.js`'s
  `pinned(path)`).
- `client/` (browser; `connection.js` also headless):
  - `connection.js`: `Connection`: connect, reconnect with backoff, resume by token, clock sync from ping / pong, jitter, delta snapshots rebuilt and confirmed. `url` option for a headless client.
  - `snapshots.js`: `SnapshotBuffer` (in tick order; `sample(renderTick)` gives the pair to interpolate).
  - `predict.js`: `InputQueue` (unconfirmed inputs: `push`, `ack(seq)`, `replay(fn)`), `absorbError` / `decayError` (the visual offset that hides a correction).
  - `timeline.js`: `EventTimeline` (world events held until the interpolated timeline reaches them; `past()` tells those of a gap - a page back from the background - so a game can leave out their show).
  - `tracks.js`: `EntityTracks` and `sampleTick` (each entity interpolated between its own samples, for snapshots with interest management).
  - `pwa.js`: `registerWorker` (its `check()` looks for a new build now: when the connection or the page comes back; without a service worker the server's page is compared), `buildOf`, `reloadForUpdate` (update the worker and reload onto a new build; at most twice a minute), `installPrompt`.
- `input/`: `devices.js` (`InputDevices`: keyboard, mouse with or without pointer lock, a game-drawn pointer, gamepad with Xbox / PlayStation names, touch stick and look drag) and `menu.js` (`PadMenu`, `VirtualCursor`: HTML menus worked by pad or by the captured mouse).
- `audio/core.js`: `AudioCore`: master bus, compressor, `muffle()`, noise buffers, reverb, echo, the listener, `_chain` (a positional one-shot with distance low-pass, speed-of-sound delay and a voice limit), `_noise` / `_tone` / `_metal`, `_loop` / `_voiceOut`, `steer` / `steerTo` (a running voice's settings and place, told only what has changed) and `placeAt`, `useSamples` / `_sample` / `_hasSample` (sound-file layers). `audio/samples.js`: `SampleBank`: a JSON manifest of sound files with variations, fetched ahead, decoded once per sample rate, formats tried in order; `play()` returns null when a sound isn't there, so the synthesised one stays the fallback.
- `gfx/`: `program.js` (`Program`, `makePrograms`, `startPrograms` at page load / `takeEarly`; `later` leaves out what the first picture can do without, `startNext` hands it over once that is up; its setters skip a value the uniform already holds - set a uniform only through them, or call `forget()` after a direct `gl.uniform*`; `learn()` asks for every uniform's place and the vertex inputs at one go), `handover.js` (`Handover`: a table handed over in lots, `startPrograms`' `lots`, as many at a time as the driver takes without the page standing still), `buildpace.js` (`BuildPace`: waiting for what a driver builds at a program's first draw without the page standing still for it, which asking too soon does in Safari), `device.js` (device class, pixel budget, render size), `cull.js` (frustum, `buildSizedCells` / `cullCells`), `gputimer.js`, `geometry.js` (unit primitives), `state.js` (`leanState`: calls that set what's already set left out, over a context's own methods - `glContext` does it; `stateOf`: what it holds), `rehearse.js` (`Rehearsal`: a scene's draws tried out ahead of time on a target with other samples, so the first real frame there doesn't stand still while Metal builds every program again).
- `assets/picture.js`: `straightPicture` / `straightTexels`: a picture whose alpha is data decoded with its colour untouched, in Safari too.
- `quality/`: the quality governor (`index.js` exports it all). `governor.js` `QualityGovernor`: three tracks - the
  frame-rate tier, a CPU level (the game's, 0..cpuLevels), a GPU step (the policy's list of [scale, effect level]) - moved
  one at a time by what limits the frame, each step up a trial with backoff; holds, pins, an outside-limit probe;
  `apply(state)` is the game's, and `gpuFrame(i)`, if it can: a frame's measured GPU time at step i, so a step or a rate that can't fit isn't tried (`P.inTurn`: the page's work adds to it). `pacer.js` `Pacer` (refresh estimate - `fitRefresh`, the frame times fitted to each common rate's grid - even tiers, the frame gate, and for a policy's `inTurn` devices its due times held on the display's refreshes), `meter.js` (pressure
  windows: late share, never a mean), `policy.js` (default step lists per device class), `profile.js` (the settled state
  per device, `gpuName`), `trace.js` (`TraceRecorder`, `replay`), `sim.js` (a modelled device for tests and benches).
  Use: `tick(now)` every rAF, `if (!shouldDraw(now)) return`, then `frame(dt, work, { hold })` after the frame.
  Both games run on it (the older `gfx/adaptive.js` `AdaptiveQuality` is gone).
- `assets/meshes.js`: `loadMeshes`, a mesh pack (manifest + one binary; detail levels as `_l1` / `_l2`); `streamMeshes` pack by pack, skipping packs marked `lazy`, which `loadPack` fetches on request; with `packed: true` each as `<file>.pk`, falling back to the plain file.
- `assets/meshpack.js`: packed meshes, about a third of the download: `encodePack` / `openPack` (byte planes of differences, each mesh decoded when read) and `quantizeMesh`, a static mesh's 12-byte GPU vertices. Made by the host (`derive`) from the plain binaries.
- `devtools/profiler.js`: `FrameProfiler` (ms per frame by stage, free while off), `BootLog`.

## Writing a game on it

**Server.** Make an `http.Server`, hand requests to `createStaticHost(...).serve`, attach `attachWebSockets` and
step your game with `startLoop`. Give each joined client a `SnapshotSession` with your three type bytes (events,
snapshot, delta). Every snapshot interval, call `session.flush(tick, globalEvents, clientEvents, writeBody, common)`:
`writeBody(w)` writes that client's own part (at least the last input sequence you applied), and `common` is the
part shared by everyone, written once. When a client acks a tick, pass it to `session.ack(tick)`. Reset the global
`EventQueue` after the loop.

**Client.** Subclass `Connection` with your `hello()`, `readWelcome(r)` (returning `{ tick, token, ... }`),
`ackMessage(tick)`, `pingMessage()` and `message(type, r)`. The server answers pings with
`[pong type] f64 the ping's time, f64 its tick`. Its `snapshot(r)` handler gets every snapshot as a full one (deltas
are rebuilt). Push what you decode with `pushSnapshot`, and draw others at `serverTick() - interpDelay()` from
`sample()`.

## Rules that keep it working

- **Determinism.** Whatever moves predicted things (movement, collision) lives in shared code that both sides run on
  the same inputs. Quantise inputs to their wire form (`quantizeInput`) before the client predicts with them. Keep
  predicted state in a form the snapshot carries exactly (Arena keeps positions as float32 and sends f32). Never
  iterate in an engine-dependent order (`sort(() => rng() - 0.5)` differs between V8 builds; shuffle with your RNG).
- **Inputs carry their own time step.** The server applies each input as it arrives, in sequence order, with the
  fixed `dt`, and reports the last one applied in the snapshot. The client acks the queue to it and replays the rest.
- **Protocol versioning.** The hello carries a version. Bump it whenever the messages change, *or* when a change to
  shared physics would make an old client predict differently (it would fight every snapshot). The server tells an
  old client it is out of date, and the client calls `reloadForUpdate`, which fetches the new build through the
  service worker.
- **Two timelines.** World events (shots, explosions) go on the `EventTimeline` and play when the interpolated view
  reaches them, in step with the bodies drawn there. Personal events (your hits, your damage) play at once.
- **Interest management is a trade.** It saves bandwidth but assembles the entity part of each snapshot per client
  instead of once. Measured in the shooter it came from (32 bots, 16 clients): 12-23% less per client for about 15% more server
  time per tick, so that game doesn't use it. It pays where bandwidth is scarce or the world is large and crowded. A held
  record must repeat the bytes of the snapshot the client *confirmed* (the delta's baseline); repeating what was last
  sent saves nothing, because confirmations arrive a few snapshots late.
- **Server authority.** The server decides outcomes (hits, damage, scores); the client only predicts its own
  movement and shows its own shots at once.

## Where it comes from

fieldkit was extracted from a combined-arms shooter in phases, each timed against the game before the extraction so
that the engine costs nothing at run time. A game can keep it at `fieldkit/` as a git subtree:

```sh
git subtree pull --prefix fieldkit <fieldkit repo> main    # bring engine changes into the game
git subtree push --prefix fieldkit <fieldkit repo> main    # send changes made in the game back
```

Nothing in here may import from the game that uses it.
