# Gridline

A browser-based conquest shooter for up to 32 players, inspired by Battlefield. It installs as a PWA and is hosted as a single Docker container. **It has no npm dependencies:** the server, the WebSocket implementation, the renderer and the audio are all written from scratch.

## Run

```bash
docker compose up -d --build          # → http://localhost:8080
# or, without Docker (Node ≥ 20):
npm start                             # DEV=1 npm start serves files from disk without caching
npm test                              # integration, prediction-determinism and bot soak tests
```

| Env var | Default | Purpose |
|---|---|---|
| `PORT` | 8080 | HTTP + WebSocket port |
| `BOTS` | 16 | AI bots fill the server up to this many soldiers; they leave as humans join |
| `MAX_PLAYERS` | 32 | Hard player cap |
| `SEED` | 7 | Procedural map seed |
| `LEVELS` | – | The rotation, comma-separated: seeds, `seed@biome`, base maps, saved maps (`map:<slug>`). `LEVEL` picks where it starts |
| `MAPS_DIR` | `maps/` | Where saved maps are read from (`maps/<slug>.glmap`, made with `npm run save-map -- <level> <slug>`). The rotation's are checked before the server listens; the commander's `map` command plays any of them by file name |
| `SEED_MAX` | 100 | Generated maps are seeds 1–`SEED_MAX` (the rotation stays inside it; higher seeds are refused). `0` = any seed |
| `MAX_CONN_PER_IP` | 6 | Connection flood limit |
| `TRUST_PROXY` | – | `1` = use `X-Forwarded-For` when the server sits behind a reverse proxy |
| `CLIENT_IP_HEADER` | – | A header the proxy in front sets to each client's own address, e.g. `CF-Connecting-IP` behind Cloudflare. The per-address limits (sockets, matches made, wrong codes, telemetry) go by it, before `X-Forwarded-For`; only an IP address is taken. For a proxy that hides the address itself (Docker Desktop's or OrbStack's port forward gives every connection the gateway's), where the one before it says who it was. Set it only where nothing but that proxy can reach the server: anyone else could send the header |
| `ALLOWED_ORIGINS` | – | Comma-separated whitelist of WebSocket origins |
| `DAY_MINUTES` | 24 | Real-time minutes per full day/night cycle (`0` freezes time) |
| `START_HOUR` | 12.5 | Time of day when the server boots |
| `WEATHER` | dynamic | `dynamic` (fronts roll through), `clear`, `overcast`, `rain` or `storm` |
| `ADMIN_TOKEN` | – | The secret for the commander's admin commands and stats, 16+ characters. Unset: the server makes `.admin-token` in the checkout and the commander reads it. In the read-only container admin is off unless this is set. Through an SSH tunnel, give the commander the server's |
| `ADMIN_PORT` | – | The **web commander** (the terminal commander's view and commands as a page): its own port, signed in with `ADMIN_TOKEN`. Never route it through the public proxy; publish it on the host's loopback (`127.0.0.1:8099:8099` in Docker) and open `http://localhost:8099`. `ADMIN_HOST` sets the address it listens on (default `HOST`) |
| `HISTORY_DIR` | `history/` | Where the play history is kept (who played, when, for how long: one line per session, names only, no addresses): the commanders' History view (`h` in the terminal one, the web commander's History tab). A Docker volume in `docker-compose.yml`. `HISTORY=0` turns it off |
| `BOT_DIFFICULTY` | 25 | Starting bot skill, 0–100 (reaction time, aim error, awareness). Changed only from the terminal commander (`npm run commander`, key `b`) |

Each client downloads the map the server built at `/maps/` (about 0.2–0.7 MB compressed, once per map), so a proxy must pass that path through like the rest.

For TLS, put the container behind any reverse proxy (Caddy, Traefik, nginx) with WebSocket upgrade enabled on `/ws`. Service workers and installing the PWA require HTTPS, except on localhost.

On a LAN the server can serve HTTPS itself: set `TLS_CERT` and `TLS_KEY` (PEM files) and it also listens on `HTTPS_PORT` (default 8443), printing the LAN addresses to open; plain HTTP stays on `PORT`. The certificate must be one the playing device trusts, or the browser won't install the app or run its service worker. With [mkcert](https://github.com/FiloSottile/mkcert): `mkcert -install`, then `mkcert -cert-file cert.pem -key-file key.pem localhost 192.168.1.20` (your machine's LAN address), then `TLS_CERT=cert.pem TLS_KEY=key.pem npm start`; on another device, install mkcert's root CA (`mkcert -CAROOT`) first. Where installing a CA is awkward (a TV box), Chrome's `chrome://flags/#unsafely-treat-insecure-origin-as-secure` with `http://<LAN address>:8080` makes plain HTTP count as secure on that device.

## Architecture

```
shared/   runs identically on server and client (map generation: the server alone)
  map.js        seeded terrain, river and flags; ~1,500 destructible blocks; spatial hash; raycasts
  mapfile.js    the map file: clients download the map the server built (engines don't all generate the same one)
  sim.js        player movement and weapon state machine (used for authority and for prediction)
  vehicles.js   tank / jeep / helicopter physics, seats and weapons (authority + driver prediction)
  protocol.js   compact binary protocol (quantized positions, input packing)
server/   Node, no dependencies
  ws.js         RFC 6455 WebSocket (fragmentation, ping/pong, payload limits, backpressure)
  game.js       authoritative 60 Hz sim, lag compensation, projectiles, destruction, conquest rules
  bots.js       AI that emits the same input packets as human players (incl. driving)
  environment.js day/night clock, wind & gusts, weather fronts, lightning
public/   PWA client
  renderer.js   WebGL2: sun shadow map with PCF, HDR + MSAA, bloom chain, ACES, instanced everything
  shaders.js    procedural materials (plaster/brick, roof tiles, wood, sandbags), sky, water, grass
  particles.js  muzzle flashes, tracers, impacts, explosions, smoke, rigid debris, craters, dynamic lights
  net.js        auto-reconnect with session resume, clock sync, snapshot buffer
  main.js       prediction and reconciliation, interpolation, event timeline, camera, game loop
```

### Netcode
- **Server-authoritative** at 60 Hz, with snapshots at 20 Hz. The client sends only inputs, never positions.
- **Client prediction and reconciliation:** the client runs the same `stepPlayer` code and replays any inputs the server hasn't acknowledged yet. Leftover error is blended out visually rather than snapped. A test checks that prediction matches the server to within 0.1 mm.
- **Entity interpolation:** the delay adapts to measured jitter. World events (shots, explosions, destruction) are scheduled on the interpolated timeline, so they line up with the remote bodies you see.
- **Lag compensation:** hitscan shots are rewound to the shooter's render tick, capped at 300 ms. Bullet spread is seeded deterministically, so client tracers match server hits.
- **Robustness:**
  - Session tokens let a client resume after a disconnect, with a 30 s grace period.
  - Reconnects use exponential backoff with jitter.
  - Protocol-level keepalive pings survive frozen or background tabs.
  - Inputs are rate-limited with a token bucket, which prevents speed hacks.
  - Malformed packets are validated and rejected; per-IP connection caps apply.
  - Congested clients skip snapshots while events are still delivered; badly backed-up sockets are dropped.
  - Shutdown on SIGTERM is graceful.

### Vehicles
- Each HQ has a depot with 1 **tank** (MBT-4), 2 **jeeps** (LRV) and 1 **helicopter** (AH-9). Destroyed vehicles respawn there after 20–50 s (on Opus Crossing it follows the score: sooner for the team behind on tickets, down to 10–30 s, later for the leader, 90 s at most); an abandoned vehicle (empty for 75 s) also returns to its depot.
- **E** enters or exits a vehicle and **F** switches seats. You can take an enemy vehicle if it's empty.
- **Tank:** the driver controls the hull and the turret, which slews toward where you look. Its cannon fires a ballistic shell; the gold marker shows where the gun is actually aimed. The commander's roof machine gun is an exposed seat. The rear armour takes 1.5× damage. Tanks drive straight through walls, sandbags, crates, trees and lamp posts.
- **Jeep:** fast and drifty, with a mounted machine gun. Every seat is exposed, so riders can be shot. A jeep crushes crates and runs over enemies.
- **Helicopter:** the pilot steers with the mouse, uses W/S/A/D to tilt and strafe, Space to climb and Ctrl to descend, and fires rocket pods. A gunner seat has a chin gun. Crashing into terrain or buildings damages the helicopter, and bailing out from height uses a parachute.
- **Damage:** heavy damage sets a vehicle burning until it explodes, killing everyone aboard. Rockets, grenades, cannon shells and machine guns all hurt vehicles. Rifles barely scratch a tank.
- **Netcode:** the driver predicts the vehicle with the same `stepVehicle` code the server runs, using the same reconcile-and-replay as infantry. A test checks the tank stays within 2 mm of the server over 20 s with 100 ms latency. Gunners are lag-compensated: the server fires from the vehicle pose the gunner actually saw.
- **Bots** take ground vehicles from the depot, drive them to objectives, shoot the cannon with ballistic lead, and switch to rocket launchers against enemy armour.

### Environment
- **Day/night cycle:**
  - The sun and moon move across the sky, and their directional light casts shadows.
  - The sky shows golden hour and moonlit clouds; stars and the moon are rendered at night.
  - Exposure adapts automatically. Town street lamps turn on at night, vehicles use headlights, and infantry carry a weapon light.
- **Weather** comes from a server-side state machine:
  - Fronts move through clear → overcast → rain → storm, with rain only starting once clouds have built up.
  - Fog thickens with the weather.
  - Lightning strikes are replicated so every client sees the same bolt. Each strike flashes the scene, and thunder arrives late, delayed by distance.
  - Rain shows as streaks, ground splashes, drops on the camera lens, ripples on water and muddy runoff in the river.
- **Wind** varies in direction and strength, with gusts:
  - Grass bends in rolling waves, trees sway and leaves flutter.
  - Flags stream downwind, smoke drifts, clouds move and rain falls at a slant.
  - Dust blows across the ground in strong wind, and you hear the wind.
- **Wetness** builds up during rain and dries out afterwards:
  - Surfaces darken and gain glossy highlights, and puddles form in flat, muddy spots and reflect the sky.
  - Rain streaks run down walls.
  - Wet jeeps lose grip and wet tanks lose some top speed. This uses the replicated wetness value, so prediction stays exact.
- **Ground effects map** (a 1024² splat texture): tank treads and tyres leave ruts that turn to mud in the rain, and explosions leave scorch marks and churned earth. Grass doesn't grow on any of these, and a helicopter's downwash flattens it.
- **Craters** deform the terrain heightmap for real. They are deterministic on server and clients and change collision, so you can take cover in them. Late joiners receive the crater list. Building foundations are protected.

### Models
- Soldiers, weapons and vehicles are built from parts authored in Blender by a script, `tools/blender/build_models.py`. Blender is only needed when you change the models; the generated `public/models/models.json` and its packs (`models-far.bin`, `-arms`, `-mid`, `-near`: loaded in that order, the far detail levels first; `tools/blender/model-packs.js`) are committed.
- The script models every part in game coordinates, bevels and smooths it, and bakes per-vertex ambient occlusion. To rebuild:
  `blender -b --factory-startup --python tools/blender/build_models.py -- public/models [--preview <dir>]`
- At runtime the parts are drawn as instanced shapes on the same joint hierarchy as before (`public/js/models.js`), with 2-bone IK putting the hands on the weapon. If the mesh file fails to load, the models fall back to built-in primitives.

### Foliage
- There are about 1,500 trees in three species — pine, broadleaf and birch — plus 2,200 bushes.
- Foliage is drawn with leaf cards. The leaf and needle masks are generated procedurally on the GPU once at startup and baked into a mipmapped atlas.
- Distant trees and the shadow pass use a low-card LOD mesh.
- Edges are smoothed with alpha-to-coverage, sunlight shows through backlit leaves, and leaves cast dappled shadows.
- Wind moves foliage in layers: the whole tree bends, gusts sway it, and individual leaves flutter.
- Trees are culled each frame against the camera view and the shadow map's area. Explosions and tanks fell trees with an animation.

### Gameplay
- Conquest: 5 flags and 250 tickets per team. Tickets bleed while the enemy holds a majority of flags.
- Weapons: AR-7 rifle (hitscan with spread and bloom), RL-2 rocket launcher, and grenades that bounce.
- Buildings are made of separate wall blocks. Explosions knock holes in them, upper rows fall, and roofs collapse once a building loses its supports.
- The deploy map lets you spawn at HQ or at any flag your team holds that isn't contested. Also included: minimap, enemies spotted when they fire, killfeed, scoreboard and chat.
- Input: keyboard and mouse, touch (virtual stick plus buttons), or a gamepad.

### Controls
WASD move · Shift sprint · Space jump/mantle · C/Ctrl crouch · LMB fire · RMB aim · R reload · G grenade · 1/2/Q/wheel switch weapon · E enter/exit vehicle · F switch seat · Tab scores · Enter chat · Esc pause
