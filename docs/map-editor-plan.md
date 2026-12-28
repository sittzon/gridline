# Map editor: investigation and plan

Status: investigated and decided, 2026-11-22. Phase 0 (the security fixes) is done and the house-editing spike has
passed (`tools/editor/spike/`). The engine bug it found is fixed on main (`95091e3`), which is also most of phases 1-2. Phase 2 (saved maps as
levels) is built: `maps/README.md`.
Measured on `a11298d` plus the East Glen respawn work since committed as `1d06c30`.
Figures come from throwaway scripts on a copy of that tree (Apple M1 Pro, Node 24).

## Decisions (2026-11-22)

1. **Localhost only.** No static or public editor. *Changed 2026-12-28 (the user's call): the editor runs in any player's browser too, from the title,
   saving only there (step 1; `tools/editor/README.md`, In a player's browser), and maps are saved to the server under the player's profile, played in a private
   match, and shared with everybody there if their maker wants, the admin taking down what shouldn't be (the same README, Maps on the server).*
2. **Saved maps keep what was saved.** They get generator improvements only when an object is rebuilt.
3. **For now: 6 flags, 2 teams, 90 degree rotation** for buildings and solid props. To be revisited after the first version.
4. **A 3D editor in the browser**, from its first version. The terminal command only starts its local server.
5. **All editor work is on the `level-editor` branch.**

## The spike

Question: can one object of a generated map be edited with nothing else changing? **Yes, for houses.**

The model is simpler than planned: an untouched **base** (the generated map, each part tagged with its house) plus
**edits** `{ at: { id: pose }, gone: [id], added: [house] }`. `compile` gives what the game loads. Undo is the previous
edits and moving back is exact.

| Test | Result |
|---|---|
| Delete each house of all 103 maps | 3462 deletions, no broken reference; every 4th checked for support, none falls |
| Delete, everything else compared | 329 of 329 identical |
| Move and turn | 318 moved with nothing changed over 14 m away; 11 refused (ground won't level) |
| A turned house in play | 24840 rays, 1439 walks, 414 blasts: no difference (walks at 90 / 270 against z-first physics, see below) |
| Catalogue | 8 kinds in 5 biomes, built by the unchanged generator, all standing |
| Bots on edited maps | 2 minutes on each biome, flags taken on all five |
| 3D in Chromium, five biomes | pick, drag, turn, delete, place, undo and redo by real input events, 60 fps |
| Drawn, instance by instance | deleting repaints nothing else; a moved house is drawn as itself |
| An edit to the screen | 39-82 ms median whole-map rebuild, no GL objects leaked over 60 edits |
| Saved base + edits compiled in browser and Node | the same bytes |

What it taught:

- Looks derived from an index or a position have to travel with the object: floor tiles (house index), door colour
  (door id), sandbag jitter (box id), shutters and braces (position). Without that, one deletion repainted 19-35
  instances elsewhere.
- Furniture, lamps, doors and wires can be assigned to their house from the finished map: no generator change.
- The catalogue doesn't need `makeBuilding` lifted out: build on a blank level and lift the house out (about 50 ms).
- `renderer.js` and `main.js` can host the editor with a few lines of hooks: no `world.js` extraction first.
- A whole rebuild is fine per edit but too slow for brushes: terrain strokes need `updateTerrain(rect)`.
- The game must get a copy of the data: the renderer writes into what it's given.
- Player physics resolves x before z, so at corners a house turned 90 degrees slides a little differently. Existing
  behaviour, harmless.

## Engines built different maps (fixed: `95091e3`, protocol 72)

`Math.hypot`, `sin`, `cos` and `atan2` round differently between engines, and generation branches on the results.
Measured on unmodified code at `f0b1b4b`, all 103 maps, on one arm64 Mac:

| | Really different (over 0.1 mm) |
|---|--:|
| Node 24 (the server) and Chromium 156 | **39 of 103** |
| Node 24 and JavaScriptCore (Safari's engine) | **39 of 103** |
| Chromium and JavaScriptCore | 18 of 103 |

- East Glen in JavaScriptCore has 41 houses and 7704 boxes against the server's 40 and 7630, with ground up to 1 m
  different; 31% of the server's box ids name another block there, and destruction is sent by id.
- South Gate (18) has a signpost and its collider 12 m away in both browsers' engines.
- The tests can't see it: both sides of every one run in Node.
- Cause proven: with those functions replaced by portable ones, all three engines build 103 of 103 bit for bit alike.

| Fix | Keeps today's maps | Cost |
|---|---|---|
| **A. The server sends the map it built** (phases 1-2, for every level) | yes, exactly | about 6-8 days; a 0.5-0.9 MB download a map; protocol bump |
| B. Portable maths in generation | **no: 66 of 103 change, East Glen's layout among them** | about a day; GOLDEN refresh; protocol bump |

A was chosen and is done, and what it built is the editor's foundation:

- `generateMap` -> data, `liveMap(data)` -> the live map (`shared/map.js`); `createMap` is both.
- `shared/mapfile.js`: the lossless file. 226-735 KB over HTTPS (brotli), about 730 KB median with gzip.
- `server/maps.js` serves what the server built at `/maps/<hash>.glmap`. The handshake (`S.MAP` / `C.MAP`) streams
  nothing until the client has it.
- Checked in Node, Chromium and JavaScriptCore on all 103 maps, and live in Chromium and WebKit.

The rest of phases 1-2, saved maps as levels (file keys, `maps/` on disk, validation at start, the Dockerfile), is
built: `server/library.js`, `server/mapcheck.js`, `tools/save-map.js`. The image itself hasn't been built with it.

## Answers

| Question | Answer |
|---|---|
| Is an editor feasible? | Yes, with zero dependencies and the existing generator, builders and renderer. |
| Is today's hand-made format enough to save from? | No. It is generator input: one edit reshuffles distant content, and much can't be expressed. |
| Common format? | A saved map (`.glmap`): the finished map grouped into editable objects. A seed and a hand-made level both save to it. |
| What is it to use? | **3D, in the browser, drawn by the game's renderer**: fly camera, picking, gizmos, brushes, with a map overview as an aid. |
| All clients or localhost? | **Localhost only**, as a separate process (`npm run editor`). The game server gets no write route. |
| How do players get an edited map? | Read-only download by content hash, for maps the operator put in the rotation. |
| Anything urgent? | No longer: the crashes and the admin bypass found on the way are fixed. See the next section. |

## Fixed first (phase 0)

Found during the investigation, independent of an editor.

| Finding | Fix |
|---|---|
| `GET //` ended the process (also in the Arena example) | `55a9d9b`: `requestPath`, 400 |
| A WebSocket upgrade to `//` ended the process | `55a9d9b`: the same |
| An upgrade to another path, then a TCP reset, ended the process | `55a9d9b`: the socket's errors are heard |
| A same-host proxy could hand anyone `/api/admin` and `/api/stats` | `f0b1b4b`: both need a secret (`server/admin-token.js`) |

The engine's part is in fieldkit (`../fieldkit`, then `../gridline-engine`) as `b311919` and `98529c9`.

## What exists

- `createMap(source)` (`shared/map.js:183`) already accepts a level object as well as a key.
- An authored level (`shared/levels.js`) gives seed, biome, size, HQs, flags, town, river, hills and ridges, roads with
  via points, buildings, sandbag cover, landmarks, masts and the respawn rule. Everything else comes from the seed.
- Server, client and commander each build the map from a key. No map data crosses the wire.
- Bots route on the road graph (`server/routes.js`). There is no navmesh.

## Why not just save generator input

East Glen, one edit each. The share of content changed **more than 30 m from the edit**:

| Edit | Trees | Bushes | Props | Other buildings | Box ids kept |
|---|--:|--:|--:|--:|--:|
| Move first house 2 m | 0.0% | 0.6% | 0.0% | 0 of 39 | 97.5% |
| Move last house 2 m | 0.1% | 0.9% | 43.1% | 2 of 38 | 68.5% |
| Delete first house | 6.3% | 8.7% | **78.5%** | 14 of 39 | 50.4% |
| Move flag E 4 m | 12.8% | 7.8% | **70.1%** | 2 of 36 | 58.6% |
| Move a road point 3 m | 0.7% | 1.3% | 0.3% | 0 of 40 | 99.5% |
| Add a small hill | 0.0% | 0.0% | 0.0% | 0 of 40 | 99.9% |

The passes share random streams and collision rectangles, and a building's look depends on its index. A saved recipe
would also change whenever the generator does, and couldn't record "this tree was removed".

The current format also does the following (each reproduced):

| Input | What happens |
|---|---|
| A desert seed's flags written out as a level | oil field, fort and radar disappear (`map.js:1981`); explicit `oil` / `fort` / `radar` properties bring them back |
| No town, or an unknown town name | a town is built anyway, on another flag (`map.js:458`) |
| House with an unknown flag | silently dropped (`map.js:1991`) |
| House away from its flag | floor at the flag's height: 2.20 m where the ground was 7.77 m |
| Two houses on one spot | both built |
| Hill on an archipelago | ignored: no height sample changes (`map.js:374`) |
| North-south HQs | depots still face east-west (`map.js:2355`) |
| Road to an unknown node, or one HQ | TypeError |
| 8 flags, or a 1200 m map | accepted, though the shader holds 6 flags and the wire +-512 m |

## The format

Three options:

| | A. Recipe | B. Recipe + override list | **C. Saved map (recommended)** |
|---|---|---|---|
| File size | few KB | few KB, growing | about 470-940 KB compressed, before optimisation |
| Edit stays local | no | no: overrides point at things that moved | yes |
| Survives generator changes | no | no | yes |
| Load | 200-1050 ms | same | about 13 ms median in Node |
| Generator fixes reach saved maps | yes | partly | only on "rebuild object" |

C was prototyped: generate, serialise, then rebuild the runtime map (spatial hash, raycasts, height queries) from the
data alone.

- 103 maps (seeds 1-100, 1337, Kiln Crossing, East Glen): every data field identical, and the query functions
  identical at 3000 sample points a map (600 raycasts).
- The whole test suite passed (101 of 101) with every `createMap` going through that round trip, including the
  wire-stream fingerprint and both prediction tests.
- Size with Node's serialiser and Brotli 5: 823 KB median, 944 KB largest. East Glen is 466 KB, of which boxes,
  bushes, heights and trees are most. Typed arrays should shrink this; not measured.

**Trap found by the prototype:** `map.roadDist` can't be rebuilt from `map.roads`. `shared/gen/countryside.js:206`
adds street points to its index only. It drives deep-snow physics and grass concealment, so the first attempt differed
on all 103 maps. The file must store that index's points.

The compiled map's format exists (`shared/mapfile.js`: any plain data, exactly). The project's content:

```
header    magic, format version, content hash
meta      key, name, size, biome, rules { respawn }, origin { seed | level, generator version }
terrain   natural   heights as the seed made them ("restore" brush)
          sculpt    the author's brush strokes
          final     what the game loads
objects   { id, type, transform, params, seed, parts: boxes, props, lamps, doors }
network   roads { nodes, edges, control points }, bridges, roadIndex, botPaths
gameplay  hqs, flags, spawns, masts, ammo
scatter   trees, bushes, small props
```

- **Two files:** the editor's project (base + edits, as in the spike) and the compiled map the game loads. The sketch
  above is their content together.
- **The game only loads** `final` and the parts, and never runs the generator for a saved map.
- **The editor runs builders** for the object being edited, with that object's own seed.
- **Object ids are stable in the editor.** Dense box, door and vehicle ids are assigned on save, in file order, so
  server and client agree.
- **Seeded levels can't safely stay keys** (engines build them differently, above): under fix A the server sends those
  too. Their fingerprints stay untouched. Saving one makes a `.glmap`.
- **East Glen and Kiln Crossing** can stay in `levels.js` and be opened like a seed.

## Requirements

### Init from seed, save and load

Pick seed, biome and size, generate in the editor's own process (0.1-1 s; not in the browser, whose engine would build another map), then edit the snapshot. "Regenerate" replaces the
document and says so. Save validates, writes atomically and refuses to overwrite a file changed on disk since it was
opened. Undo is a command stack in the client.

### Terrain

Raise, lower, smooth, flatten, ramp, water (carve below 0: water is one global plane) and restore-natural brushes on
the 2.5 m grid. `updateTerrain(rect)` already uploads a dirty rectangle for craters. After a stroke, objects in the
rectangle are re-seated or flagged, and roads regraded there. An imported road's cutting is baked into the height, so
moving that road restores its old corridor to natural before grading the new one.

### Assets and buildings

| Group | Available today | Work to make it placeable |
|---|---|---|
| Houses | 1-3 storeys, three conditions, roofs, annex, shop, hall, barn, lodge | proven by the spike: built on a blank level and lifted out |
| Interiors | partitions, hearth, furniture by room kind, lamps | furnishing per building; single pieces as overrides |
| Settlements | town with streets, farm with fields | stamps that expand into ordinary objects |
| Desert | oil field (derrick, tank, pumpjack, pipes), radar, fort | lift the builders; arrays instead of one of each |
| Alpine | cable car line, stations, pylons, piste | place the two ends, derive the rest; cabins are vehicle spawns |
| Water | bridges, jetties, boats | bridges follow roads; jetty with its berths |
| Military | masts, sandbag arcs, foxholes, wire, hedgehogs, ammo | mast keeps its team and fall paths |
| Props | barrel, car wreck, container, crate, hay, well, sign, fence, log, stump, three rocks, fern, rubble | a catalogue: mesh, collider, hp, flags (today inline at each `prop()` call) |
| Lines | power poles and spans, lamps | re-link locally |
| Vegetation | six tree types, bushes | single placement and a scatter brush |
| Vehicles | tank, jeep, helicopter, boat, gondola | free spawn points with team and yaw |
| Landmarks | chimney, race wall (part lists) | already data |

Colliders are axis-aligned boxes: buildings and solid props rotate in 90 degree steps only. Visual-only props and
trees rotate freely.

### Flags and capture points

`{ id, letter, x, z, title, approach, pad: { inner, outer } | null }`. The pad becomes optional, so a flag needn't
flatten the land, and a town becomes an object rather than a property every map must have. The radius stays global
(12 m) unless wanted per flag, which touches server, shader, HUD and bots.

### Roads

A node and edge graph with draggable control points. Three modes per edge: follow the land (`contourRoute`), through
my points, straight. Grading and bridges preview as you drag.

### Bot routing

Bots follow the road graph to the flag and head straight at the goal when there is no route (`server/bots.js:215`).
Two traps for hand-drawn roads:

- roads join **only at shared named nodes** (`server/routes.js:8`): two that cross don't connect (reproduced), so the
  editor inserts a node at every crossing;
- a bot starts from the nearest node. If that piece isn't connected to the flag it gets no route, even with a
  connected road a little further away.

All 103 stock maps route from both HQs to every flag, on foot and driving. Eight seeded 3-minute battles each, 16 bots:

| Map | Stuck, router | Stuck, straight line | Flags reached, router / straight |
|---|--:|--:|--:|
| East Glen | 5.5% | 10.6% | 5.0 / 5.0 |
| Kiln Crossing | 3.6% | 8.6% | 5.0 / 5.0 |
| 18 (alpine) | 9.7% | 16.0% | 5.0 / 5.0 |
| 42 (archipelago) | 7.1% | 5.8% | 4.8 / 4.4 |

(Stuck: under 1.5 m moved in 2 s, more than 18 m from the goal, no target, not under fire.)

So keep the graph and add no navmesh. Add `botPaths` (invisible edges in the same graph: foot, vehicle or both), an
overlay of each HQ-to-flag route, and a "test with bots" button that runs the headless game and draws where they got
stuck. Boats steer by depth and bots don't fly, so neither needs authoring.

### Limits the validator enforces

| Limit | Why |
|---|---|
| 2 HQs | teams, depots, spawn logic |
| 6 flags | `uFlags[6]` (`shaders.js:216`) |
| 24 depot pads | `uPads[24]` (`shaders.js`), `LIMITS.pads`; was 12, which the 600 m maps reached |
| 6 fields | `uPlots[12]`, two vectors each (`shaders.js:203`) |
| 1 paved town | `uTown` |
| 32767 boxes | bit 15 of a DESTROY id means "fell" (`game.js:1127`); the stock maximum is 10710 |
| 255 vehicles | u8 id, 255 = none |
| 4000 drawn sandbags | fixed buffer (`renderer.js:612`) |
| about 1000 m a side | positions clamp at 511.98 m |
| every flag reachable from both HQs | bot routing |
| nothing unsupported | `supportCosts`, or it collapses at the first blast |

## The editor's view

The world as the game draws it, in 3D:

- **Camera:** fly (WASD, right-drag to look) and orbit round the selection; a jump from the map overview.
- **Select:** click picks by ray (`map.raycast` gives the box, the box its object), drag a rectangle for several.
- **Move:** gizmos on the ground plane and per axis, snapping to grid and ground; R turns 90 degrees.
- **Place:** from the catalogue, with a ghost under the pointer that turns red where it won't fit.
- **Terrain and roads:** brushes drawn on the ground, road control points as draggable handles.
- **Play here:** saves, starts the playtest server and opens the game on it.

## Access and exposure

| Option | Exposure | Verdict |
|---|---|---|
| Edit mode in the game server, all clients | world writes on a public socket; needs accounts, roles, quotas | no |
| Edit mode in the game server, loopback only | one check from public, and that check fails behind a proxy (above); never matches through Docker's port mapping | no |
| **Separate local process** | no code or route in the game server | **yes** |
| Static editor for everyone, files by download and upload | none on the server; the operator installs files by hand | no (decision 1) |

`npm run editor` (`tools/editor/`):

- binds 127.0.0.1 on its own port and refuses to start on anything else;
- prints a URL with a per-launch random token in the fragment, required as a header on every API call;
- checks the exact `Host` (DNS rebinding) and `Origin` on writes, and sends no CORS headers;
- writes only `maps/<key>.glmap`, with the key `[a-z0-9-]{1,40}` and a body size cap;
- lives outside `public/`: that whole tree is served and precached by the service worker (`static.js:66`), and
  the Dockerfile doesn't copy `tools/`, so a deployed server has no editor at all;
- playtests by starting a normal game server as a child on 127.0.0.1 with that map.

A browser can't use `/api/admin` (any `Origin` is refused, verified). That should stay so.

For a remote machine: `ssh -L` to the editor's port. No extra feature is needed.

## Changes to the game

- **Done on main (`95091e3`):** serving by content hash, the handshake, client and commander playing on the file,
  the service worker bypass. (The client doesn't queue messages while it downloads, as first planned here: the server
  sends none, and WELCOME then states the world as it is.)
- **Server, left:** load and validate the rotation's files before listening. `parseLevelKey`, `levelDefinition` and
  `levelLabel` learn file keys through a registry (a client needs the name and biome of one, for the labels).
- **Round change:** generation still runs on the loop's thread, up to 1 s; a saved map only decodes (about 11 ms).
  Every client then downloads at once: offering the next map at the round-end card would spread that out.
- **Docker, left:** `COPY maps`.
- **Editor rendering:** the game's client with a hook to load a map (proven by the spike). The editor's own code stays
  in `tools/editor/` and is never served by the game.
- **Looks from indices:** floor tiles, door colour, sandbag jitter and house trim read from the object (spike's
  `patches.js`).

## Phase 3 as built

Some of the plan above changed once it was built:

- **The view is the game's client, unpatched.** The editor's process plays an empty battle on the map being edited, and
  the page is the game's own client watching it. An edit reaches it as a new round (the map handshake), so it draws
  exactly what a player would see: measured against a plain game server on the same saved map and camera, the
  difference is within the game's own frame-to-frame motion (cloth, the radar dish). The spike's patches stay
  unneeded until phase 4 moves boxes that looks hang off.
- **Compile in Node only,** for every edit (about 0.1 s including the full check). The browser sends operations.
- **Ids never move:** a removed flag's boxes stay as dead, buried ones in `map.dormant`; new ones go at the end.
- **Bots' roads:** a moved or new flag takes its letter to the nearest road point that vehicles use; the road is split
  there as the generator splits one at a junction (no point moves, so nothing is drawn differently), and the node it
  left stays a nameless junction. A flag moved within its own radius keeps its node.
- **Playtest from a temporary directory:** Play doesn't save; the child server ends with the editor even when that
  is killed outright (its stdin is the editor's pipe).
- Tested on all 103 stock maps (no edit leaves a map the game can't play, a point sent home gives the base back byte
  for byte) and driven by real input in Chromium and by pointer events in WebKit in all five biomes, through to a
  soldier deploying on the saved map.

## Phases

Days are rough estimates for one developer, not measurements.

| Phase | Content | Done when | Days |
|---|---|---|--:|
| 0 | Crash fixes, admin token | done | - |
| 1 | Split `createMap` into generate and runtime; `.glmap` read and write | done (`95091e3`) | - |
| 2 | Saved maps as levels: file keys, load and validate at start, Dockerfile | done: a saved map in the rotation, predicted exactly (`test/savedmaps.test.js`, `test/prediction.test.js`) | - |
| 3 | Local 3D editor: camera, picking, gizmos, seed init, save and load, flags, HQs, spawns, validator, playtest | done: a seed edited in 3D, saved and played; parity with the game's view (`tools/editor/`, `test/editor.test.js`) | - |
| 4 | Objects: houses (from the spike), the other builders, catalogue | done: any object can be taken away and nothing else changes; houses move, turn and come from a catalogue of eight; small things move and settle; the oil field, fort, radar and jetties move with their ground. Masts and cable cars stay put (their fall paths and clearances belong to the land round them) | - |
| 5 | Terrain brushes, roads, bridges, bot paths and overlays | done: on East Glen and Kiln Crossing with every road across the river taken away, a new road bridged across it carries the bots' vehicles (`test/editor.test.js`). Existing roads can't be re-routed yet, only taken away and drawn anew | - |
| 6 | Scatter brush, multi-select, undo and workflow polish | done: a desert map at 500 m made in the editor with every kind of edit, saved, played by bots and opened again (`test/editor.test.js`) | - |

All six phases are done. What's left is listed under "Not done" in `tools/editor/README.md`. Placing new props, trees and the other builders' structures from a catalogue belongs with the scatter brush (phase 6).
The risk left is phase 4's other structures (oil field, fort, cable cars, bridges): only houses have been tried.

## Not verified

- Safari and Firefox themselves, phones, x86 servers and the Docker image's Node 22. JavaScriptCore was run from
  macOS's `jsc`; the engine bug's effect in a live Safari game was inferred, not played.
- Editing anything but houses, and saving: the spike writes no file.
- Download and load time of a saved map over a network.
- The proxy finding and its fix against real nginx, and the admin secret inside Docker.
- A full security review. Only what bears on editor exposure was looked at.

`npm test` note: `fieldkit/test/arena.test.js` ("still alive, bots rarely win in 3 s") failed in three full runs during
the investigation and passed in three others and whenever it was run alone. It's flaky under load; not fixed.
