# Map editor: investigation and plan

Status: investigated and decided, 2026-11-22. Phase 0 (the security fixes) is done; the editor itself isn't built.
Measured on `a11298d` plus the East Glen respawn work since committed as `1d06c30`.
Figures come from throwaway scripts on a copy of that tree (Apple M1 Pro, Node 24).

## Decisions (2026-11-22)

1. **Localhost only.** No static or public editor.
2. **Saved maps keep what was saved.** They get generator improvements only when an object is rebuilt.
3. **For now: 6 flags, 2 teams, 90 degree rotation** for buildings and solid props. To be revisited after the first version.
4. **A 3D editor in the browser**, from its first version. The terminal command only starts its local server.
5. **All editor work is on the `level-editor` branch.**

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

The engine's part is in gridline-engine as `b311919` and `98529c9`.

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

Proposed `.glmap`: a small header, a JSON manifest and typed-array sections.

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

- **The game only loads** `final` and the parts, and never runs the generator for a saved map.
- **The editor runs builders** for the object being edited, with that object's own seed.
- **Object ids are stable in the editor.** Dense box, door and vehicle ids are assigned on save, in file order, so
  server and client agree.
- **Seeded levels stay keys**, with no download and their fingerprints untouched. Saving one makes a `.glmap`.
- **East Glen and Kiln Crossing** can stay in `levels.js` and be opened like a seed.

## Requirements

### Init from seed, save and load

Pick seed, biome and size, generate in a Worker (0.2-1.05 s), then edit the snapshot. "Regenerate" replaces the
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
| Houses | 1-3 storeys, three conditions, roofs, annex, shop, hall, barn, lodge | lift `makeBuilding` out of `createMap` with its own seed |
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
| 12 depot pads | `uPads[12]` (`shaders.js:222`); the 600 m maps are already at 12 |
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

- **Server:** load and validate the rotation's files before listening. `parseLevelKey`, `levelDefinition` and
  `levelLabel` learn file keys through a registry. This also helps the round change: `createMap` runs on the loop's
  thread (`game.js:1470`), up to 1 s today against about 13 ms for a saved map.
- **Serving:** `GET /maps/<key>.<hash>.glmap`, immutable, rotation maps only, bypassed by the service worker.
- **Protocol:** WELCOME and the next-level announcement carry the hash. Bump `PROTOCOL_VERSION`.
- **Client:** `initWorld` (`main.js:1095`) is synchronous and becomes asynchronous. Messages arriving during the
  download must queue and replay **in order**, or craters and destruction desync. Prefetch at the round-end card.
- **Commander:** fetch the file where it calls `createMap(welcome.level)`.
- **Docker:** `COPY maps`.
- **Editor rendering:** `renderer.js` is reusable, but much of the world is drawn in `main.js` (`buildExtraStatic`,
  bridges, oil, radar, fort, cable cars, wires), which can't be imported without starting the game. That moves to
  `public/js/world.js` at the start of phase 3, as the editor is 3D from its first version.

## Phases

Days are rough estimates for one developer, not measurements.

| Phase | Content | Done when | Days |
|---|---|---|--:|
| 0 | Crash fixes, admin token | done | - |
| 1 | Split `createMap` into generate and runtime; `.glmap` read and write | fingerprints and wire GOLDEN unchanged, 103-map round trip | 3-4 |
| 2 | Serve and load saved maps in server, client, commander | prediction tests on a saved map; a join during download stays in sync | 3-4 |
| 3 | Local 3D editor: `world.js`, camera, picking, gizmos, seed init, save and load, flags, HQs, spawns, validator, playtest | a seed edited in 3D, saved and played; parity with the game's view | 8-10 |
| 4 | Objects: lift the builders, catalogue, place, move, delete | deleting a house changes nothing else | 8-12 |
| 5 | Terrain brushes, roads, bridges, bot paths and overlays | a new road with a bridge, driven by bots | 6-9 |
| 6 | Scatter brush, multi-select, undo and workflow polish | a map made start to finish in the editor | 3-5 |

About 31-44 days remain. Phases 1-3 (14-18) already give a useful editor for layout and gameplay points. Phase 4 is
the riskiest: the builders share closures and random streams inside the 3600-line `map.js`.

## Not verified

- Anything in a browser: load time of a saved map, editor frame rate, phones.
- Grouping a generated map's parts into objects, and editing a saved map. The prototype proved lossless save and
  load, not editing. This is phase 4's risk, worth a one-day spike on houses before committing to it.
- The proxy finding and its fix against real nginx, and the admin secret inside Docker.
- A full security review. Only what bears on editor exposure was looked at.

`npm test` note: `engine/test/arena.test.js` ("still alive, bots rarely win in 3 s") failed in three full runs during
the investigation and passed in three others and whenever it was run alone. It's flaky under load; not fixed.
