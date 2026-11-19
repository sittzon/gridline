# Gridline — notes for Claude

Gridline is a browser multiplayer shooter in the style of Battlefield, delivered as a PWA. It has a Node server with authority over the game state, a hand-written WebGL2 client, and **zero npm dependencies**. Keep it that way unless asked: no bundler and no frameworks. The client loads plain ES modules straight from `/public/js` and `/shared`.

## Commands
- `npm start` runs the server on :8080. `DEV=1 npm start` serves files from disk with no cache, so you can edit and reload.
- `npm test` runs node:test: server integration, infantry and tank prediction determinism, and a bot soak test.
- `docker compose up -d --build` builds and runs the container.
- `npm run commander [-- --host localhost:8080 --fps 4]` opens a terminal commander view of a running server: the map with soldiers, vehicles and flags, battle state, rosters and live server stats (`/api/stats`, loopback only). It connects as a viewer, so it takes no slot. Keys `t`/`w`/`k`/`m` (or `:`) send admin commands to `/api/admin` (loopback only, needs the `X-Gridline-Admin: 1` header, refuses any request with an Origin): time eases forward to a target hour over 30 s, weather blends to a preset over ~30 s, kick removes a player, map `<seed|next>` ends the round now (usual round-end card; level tickets = draw, winner 2) and starts the next round on that seed (asks y/n first).
- Server env vars: `PORT BOTS MAX_PLAYERS SEED SEEDS MAP_ROTATION MAX_CONN_PER_IP TRUST_PROXY ALLOWED_ORIGINS DAY_MINUTES START_HOUR WEATHER BOT_DIFFICULTY LOCK_BOT_DIFFICULTY`. Map rotation is on by default (`MAP_ROTATION=0` disables it): each new round moves to the next of `SEEDS` (comma list), and clients reload onto the new map.
- Models: `blender -b --factory-startup --python tools/blender/build_models.py -- public/models [--preview dir]` regenerates `public/models/models.{bin,json}` (commit the output; Blender is a dev-time tool only). `--only jeep|tank|heli --preview dir` renders just that vehicle, assembled and coloured by part, without writing anything. The tank follows the same one-mesh-per-surface split (`tank_hull`, `tank_hull_gear`, `tank_turret`, `tank_turret_gear`, stowage, lamps, plus `tank_wheel` / `tank_tyre` / `tank_sprocket` and a single `tank_link`); `trackLinks` in `models.js` lays the links along the track path and moves them with `v.wheel`, and `TANK_MG` is the roof gun at the loader's hatch. The helicopter is `heli_body`, `heli_gear`, `heli_glass`, with `heli_hub`, `heli_blade`, `heli_trotor` and `heli_gun` on their own joints. **Each team has its own vehicle models** on identical mechanicals (same seats, weapons, hit boxes and handling, so nothing in `shared/` knows): team 1's meshes are `jeepb_*`, `tankb_*`, `helib_*` (`build_jeep_b` / `build_tank_b` / `build_heli_b`; preview with `--only jeep|tank|heli --b`), and the `JEEPS` / `TANKS` / `HELIS` tables in `models.js` hold the mesh prefix and the few layout numbers that differ (road wheels and track path, spare wheel, aerials, stripe, blade count). A new variant must keep the wheels, seats, steering wheel, gun pivots and rotor hubs where they are. The jeep is one mesh per surface (`jeep_body`, `jeep_chassis`, `jeep_seats`, `jeep_glass`, `jeep_kit`, `jeep_lamps`, `jeep_tail`, plus `jeep_swheel` and the `jeep_mg*` parts on their own joints); `JEEP_MG` / `JEEP_WHEEL` in `models.js` are where the crew's hands go, and a seat's optional `sit` in `VDEF` is the visual drop from its `pos` to the rider's feet.

- Characters: `blender -b --python tools/blender/build_characters.py -- public/models [--only rifleman] [--quick] [--preview dir --stage build,preview --shots face,body] [--clips walk:0,sit:0]` regenerates `characters.{bin,json}` and `<class>_{albedo,normal}.webp` (needs the MPFB add-on, so no `--factory-startup`; about 6 min for all three classes; `--only` writes a manifest with just those classes, so finish with a full run). The normal map's blue channel is roughness. Clips (gaits, idles, deaths, `sit`, `drive`) are authored in that script; face bones (jaw, lids, eyes, brows) are animated in `characters.js` (`animateFace`). The `gridline-models` launch config runs a quiet server (no bots, no map rotation) for looking at models with `BF.debugSoldiers` + `BF.camOverride`.

## Layout
- `shared/` runs **identically on server and client**:
  - `map.js`: seeded terrain, dirt roads, buildings made of destructible blocks (with furniture), props (`map.props`: Blender meshes with optional `KIND.PROP` collision boxes), foxholes, trees and bushes, lamps, vehicle depots, spatial hash, raycasts, `deformCrater`.
  - `sim.js`: infantry movement and weapons.
  - `vehicles.js`: tank, jeep and helicopter physics, seats and weapons.
  - `protocol.js`: the binary wire format (`PROTOCOL_VERSION` lives in `constants.js`).
- `server/`:
  - `ws.js`: RFC 6455.
  - `game.js`: authoritative 60 Hz sim; 20 Hz snapshots plus a stream of events. The title screen connects as a viewer (HELLO flags bit 0: id 255, no slot, ping only) and watches the live battle (`spectateCam` in `main.js`); Deploy swaps it for a real join.
  - `bots.js`: bots that send the same input packets a player would.
  - `environment.js`: time of day, wind, weather and lightning.
  - `index.js`: static hosting (brotli/gzip, generates the service worker) and the game loop.
- `public/js/`:
  - `main.js`: prediction and reconciliation, interpolation, event timeline, cameras.
  - `renderer.js` and `shaders.js`: WebGL2 pipeline.
  - `particles.js`, `models.js` (soldiers, weapons and vehicles: Blender meshes + primitives on a joint hierarchy, arm IK), `meshes.js` (mesh loader), `audio.js` (procedural WebAudio), `hud.js`, `input.js`, `net.js`.

## Invariants (don't break these)
- **Determinism:** anything that affects movement or physics must live in `shared/` and use the same inputs on both sides.
  - Quantize inputs with `quantizeInput` before predicting.
  - Physics wetness must be the quantized value that is broadcast.
  - Crater positions are quantized to wire precision (1/64 m) before deforming.
  - Clients apply craters and destruction in server event order, as soon as they arrive.
  - Structural support (`settleStructures` in `map.js`) runs on the server only. Blocks that lose support are sent in `DESTROY` with bit 15 set, and clients just animate the fall.
- **Protocol:** when you change the wire format, bump `PROTOCOL_VERSION` and update both writer and reader. Old clients get kicked with a "reload" message. Also bump it when a change to `shared/` physics alters what prediction computes (movement, vehicles, collision): a client and server on different builds would otherwise fight over every snapshot (jitter, snapping).
- **Visual timing:** world events (shots, explosions, destruction visuals) play on the interpolated timeline (`processEvents`). Personal events (hits, damage) play immediately.
- **Tests:** after changing sim or netcode, run `npm test`. The prediction tests assert sub-centimetre agreement between client and server.
- **Performance:** foliage is culled on the CPU every frame (`cullFoliage`), with a low-card LOD beyond `lodDist` and for shadows. The frame-rate cap and auto render resolution live in `main.js` (`dynRes`). Keep the low quality preset light enough for phones.
- **UI (field-map identity):** colour tokens, the `.reg` registration-mark panels and `kbd` key caps live in `style.css`; yellow is for what you can act on, red only for danger. The HUD shows only what is actionable: `promptText` in `main.js` returns `[{ key, text, known }]` (hints retire after 3 uses, `gl.hint.*` in localStorage), notices have priorities (3 objective > 2 personal > 1 team), vitals fade when idle. The pause menu's controls sheet is generated from `CONTROLS` in `input.js` (keyboard keys and gamepad buttons per row): update it with the bindings. Key caps follow the device in use (`input.device`, `input.label(key)` via `kbd()` in `hud.js`): keyboard keys, or the gamepad's buttons in Xbox or PlayStation names (`PAD`, `PAD_FOR_KEY`); write hints with `kbd('E')`, never a literal `<kbd>`. On a pad, menus are worked by `padMenu` in `main.js` (D-pad/left stick moves a `.pfocus` highlight, ←/→ adjust sliders and lists, A presses, B backs out, LB/RB switch tabs; `input.blockGame` keeps the soldier still while a menu is up): new menu controls need no extra wiring if they are real buttons, selects or inputs. Positions are shown as 4-digit grid references (`gridRef` in `hud.js`). No backdrop blur or web fonts (phones). Existing storage keys stay `bf.*` and the console hook stays `BF` for compatibility; new keys use `gl.*` (a changed default gets a new key so old saved values don't mask it, e.g. `gl.toggleAim`).
- **Pointer lock:** don't release the mouse for in-game menus. The pause menu (P) keeps the lock and shows a game-drawn pointer (`input.startCursor`, `#vcursor` in `main.js`) that clicks, drags sliders, cycles selects and scrolls; Safari shows a "pointer is hidden" banner on every new lock request. Only Esc (browser-owned) hands the real pointer back.
- **Dev hooks:** `BF.camOverride`, `BF.debugSoldiers`, `BF.debugVehicles` (console) pose a camera and models for inspection; `BF.previewDeath(killerId)` plays the death cam.

## Ideas on the roadmap
Soldier classes (medic revive, support, engineer repair), prone, 3D spotting, delta-compressed snapshots and interest management, terrain LOD for bigger maps, map rotation, persistent stats, and a WebTransport/UDP path.
