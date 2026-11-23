# Buildings at any angle (plan)

Today the level editor turns a house a quarter turn at a time (`shared/placed.js`). Every collider in the game is an
axis-aligned box (`{ min, max }` in world space), and a quarter turn keeps it one: `placed.js` re-maps the boxes
and every piece of building metadata (wall indices 0-3, `axis: 'x' | 'z'`, spans low..high, hinges, gables, stairs)
to new axis-aligned values. No such re-mapping exists for 30 degrees: a rotated wall is not an axis-aligned box.

This plan makes a building carry its own **frame**. Its boxes and metadata stay exactly as generated, in the
house's own coordinates, and everything that asks "what is here?" turns the question into the frame instead of
turning the house into the world.

## The idea: frames

```
map.frames = [{ ox, oz, c, s }]       // world = (ox + c*x - s*z, y, oz + s*x + c*z)   (y untouched: yaw only)
box.fr                                 // frame index; absent = world (every generated box today)
building.fr, door.fr                   // the same frame as its boxes
```

- **Local stays local.** A framed house keeps the boxes, `b.x0..z1`, rooms, doors, stairs, gables, partition,
  hearth and window spans that generation gave it, in its home coordinates. The ~2000 lines of generation and
  furnishing in `shared/map.js` and `shared/gen/` never learn about angles, and neither does the trim code in
  `public/js/houses.js` (it already builds a moved house's trim at home and carries it, `b.placed`).
- **cos/sin are data.** The server works out `c`, `s` (and `ox`, `oz`) once from the editor's yaw and pivot and
  sends them in the map file (`mapfile.js` is bit-exact for doubles; no format change). Clients and the server only
  ever multiply and add them, which IEEE rounds identically in every engine. Never call `Math.sin`/`cos`/`atan2`/
  `hypot` on a frame at runtime (see *The map is the server's* in CLAUDE.md); `Math.sqrt` is fine (correctly
  rounded by spec).
- **One frame per building**, not a yaw per box: every block of a house shares it, so support, texture patterns and
  trim stay continuous across blocks, and a house's own boxes compare with each other in local coordinates.
- **Generated maps get no frames.** Every box keeps `fr` absent and its world `min/max`, so the map fingerprint
  (`test/fingerprint.js`) and the wire golden (`test/wire.test.js`) stay byte-identical, and nothing pays for a
  frame it doesn't have.
- `liveMap` adds a cached world AABB to each framed box (`wmin` / `wmax`, from the four local corners) for the
  spatial hash and culling. Name it `fr`, not `frame`: glass boxes already carry `frameAxis`.

Rejected alternatives:
- *A yaw per box (OBB colliders).* Same collision work, but a house's blocks no longer compare in one shared space
  (support graph, storeys), the shaders' patterns break at every block, and all metadata still needs re-mapping.
- *Stair-stepping a rotated house into small axis-aligned boxes.* Thousands more boxes, jagged walls you snag on,
  and destruction that no longer matches what's drawn.

## What changes, by area

Difficulty from the audit: **T** trivial (turn a point or ray into the frame and back), **M** moderate, **H** hard.
**Det** = must be bit-identical on server and client (prediction or replayed events).

### Shared: queries and physics

| Where | Change | |
|---|---|---|
| `map.js` `addBox`, spatial hash (`:3291`), `queryBoxes` (`:3314`) | Insert framed boxes by `wmin/wmax`. After the AABB-vs-AABB filter, framed boxes get an exact test: 2D separating axes (the query rectangle's two axes, the frame's two) plus y. Callers treat a hit as an overlap (`sim.blocked`, landing, spawn probes, bot cover, tower crush), so a loose AABB would make every rotated wall feel fat. | M, Det |
| `raycast` (`:3333`) | Grid walk on world cells as now; for a framed box turn origin and direction into the frame, `rayAABB` on the local box, turn the normal back. `t` doesn't change under rotation. Ramp decks (bridges) stay unframed. Shots, projectiles, `visible`, indoor checks, decals and bots' sight lines all go through this. | T, Det |
| `sim.js` `moveAxis` (`:51`) | **The hard one.** Today it moves along x, then z, and clamps the soldier's square to the box's x or z face. For a framed hit: turn the soldier's centre into the frame, push a circle of `PLAYER.radius` out of the local box (closest point; inside: the axis of least overlap), turn the push back, and zero only the velocity going into the wall, so a soldier slides along a slanted wall. Step-up is unchanged (`boxTop` is `max[1]`; frames have no tilt). Unframed boxes keep today's code, so existing maps move exactly as before. | H, Det |
| `vehicles.js` hull circles (`:301-329`), boats (`:458`), helicopters (`:536-550`) | Already "clamp the centre into the box": clamp in the frame, turn the normal back. | T, Det |
| `deformCrater` (`:3601`) | The foundation test (vertex inside `b.x0..z1` + 1.5 m): turn the vertex into the frame. | T, Det |
| `doorAt` (`:3630`) | Door centre through the frame (the client calls it for its prompt too). | T, Det |
| `damageBoxesInRadius` (`:3442`) | Blast point into the frame, then the clamp as now. | T |
| `buildSupport` (`:3487`) | Compare a framed box only with boxes of the same frame, in local coordinates: within one house that's every pair that matters (annexes already don't hold each other up). Grounding uses `bld.y0` and is unaffected. | M |
| `moveBox` / `shoveBox`, E.SHOVE | Corners are world positions on the wire. Only containers are shoved; keep framed boxes out of it. | T |

### Server

| Where | Change | |
|---|---|---|
| `game.js` `tryDoor` (`:1269`), `botDoors` (`:1288`) | Doorway check and bot approach box in the frame. | T |
| `bots.js` `findCover` (`:332`) | Box centre through the frame (extents don't change). | T |
| Spawn probes (`game.js:703/1395/1420`), tower crush (`:1216`) | Correct once `queryBoxes` is exact. | — |
| `mapcheck.js` | Schema: `frames` (with c²+s² ≈ 1, finite, within bounds), `fr` on boxes, buildings and doors; `buildings.placed` (`turns: int(0,3)`) replaced by the frame; corner and density checks on world AABBs. Raise `SAVED_VERSION` with a migration (old saved maps carry already re-mapped boxes and load as they are). | M |

Events are ids only (DESTROY, DOOR), so the protocol carries frames without change; still bump `PROTOCOL_VERSION`,
because prediction computes something new on a framed map.

### Client

The box instance is already a full matrix (`BOX_STRIDE` 20, `BOX_VS` rebuilds `M` from `iM0..iM3`, normals by
inverse-transpose), so rotated instances cost no extra GPU data, and bridges, gables, stairs and props already draw
rotated.

| Where | Change | |
|---|---|---|
| `renderer.js` `boxLook` (`:1214`), `updateStatic` moved-check (`:1191`) | Compose with the frame's yaw and the frame-turned local centre. Cells, culling and shadows read the matrix and work unchanged. | T |
| `shaders.js` `BOX_FS` | **The main visual job.** Patterns are projected on world axes (`fuv` from `abs(n)` and `wp`, `faceFrame` tangents): at 30 degrees bricks stretch, and near 45 degrees each face flips projection. Give the fragment shader a frame-local position and normal (yaw from `normalize(iM0.xz)` in the VS, one flat `vec2` varying; a few ALU a fragment) and use them for walls, roof tiles, floors, concrete, fieldstone, adobe and glass. Rotating about the world origin keeps patterns continuous from block to block. Snow, sand and wetness stay in world space. | M |
| `main.js` `defineExtraSources` (`:1193-1416`) | Stairs, gables, window frames, door casings, crate trim and wall lamps assume `along`/`axis` in world terms. Build a framed building's extras in local space and multiply by the frame matrix, as `houses.js` already does for its trim. | M |
| `writeDoors` (`:3136`), falling blocks (`fx.fallBlock`, glass shatter), floor splat (`:398`) | Add the frame yaw, turn the hinge or centre point. | T |
| Spot-light blockers (`footprintBlocks`, `beamBlockers`, `wallRun`) | Run in frame-local coordinates (or accept the world AABB: a little too dark near rotated houses). | M |
| `hud.js` map image (`:134`), `tools/commander.js` (`:200`) | Draw the footprint as a polygon (farm plots already are). | T |
| `houses.js` trim | Nothing: it already un-places a moved house and carries the result by matrix. | — |

### Editor

- `shared/placed.js` shrinks to frame composition. The quarter-turn re-mapping (`boxTo`, `buildingTo`, `doorTo`,
  `wall()`, span and hinge flips) goes away: a moved house keeps its home boxes and gets a frame.
- Edits store `at: { dx, dz, yaw }` instead of `turns`. Old `.glproject` files: `yaw = turns * 90°` on load.
- `placeHouses` (`tools/editor/houses.js:86`): clearance and "may it stand there?" test the rotated footprint
  (polygon or SAT against boxes, roads, fields, water) and level the ground under it rather than under an
  axis-aligned rectangle.
- Client: the white knob turns freely, snapping to 15 degrees (Shift: 1 degree); R keeps quarter turns. The drag
  outline turns the footprint's corners (`houseAt` in `client.js`).
- Other objects that turn (props, crates; `MOVES` in `things.js`) can take a frame the same way, later. The oil
  field, fort, radar and jetties carry their ground in 2.5 m cells and stay as they are.

## Order of work

Status (2026-11-23): all five phases are done (phases 1-2: `shared/frames.js`, `test/frames.test.js`, `PROTOCOL_VERSION` 77; 3-5: the server's doors, the client's drawing, the editor's frames and free knob). Left as planned: other turnable objects (props, crates) still turn by quarters, and power lines ending on a moved house still come down.
Decided: free angles with 15-degree snapping (Shift: 1 degree); quarter turns become ordinary frames.
On the way, two choices the plan left open: a framed box's `min` / `max` are its world bounding box (the local box
is `lmin` / `lmax`), so the ~170 places that read `min` / `max` for roughly where a box is keep working; and a framed
map needs no `SAVED_VERSION` bump: `frames` and `fr` are optional, so old saved maps load as they are.

Each phase lands on its own with `npm test` green and the fingerprint and wire goldens unchanged.

1. **Data.** `frames`, `fr`, `wmin/wmax` in `liveMap`; mapfile round trip; mapcheck schema; `SAVED_VERSION`
   migration. Nothing produces a frame yet.
2. **Shared queries and physics.** `queryBoxes` exact test, `raycast`, `moveAxis`, vehicles, craters, `doorAt`,
   damage, support. A test fixture: a generated map with one house given a 30-degree frame by hand. New tests:
   sliding along and into a rotated wall from every side, corners, no tunnelling at sprint speed, stepping onto a
   rotated stair; the infantry and tank determinism tests on that fixture.
   `PROTOCOL_VERSION` bump.
3. **Server.** Doors, bot doors, cover; mapcheck accepts framed maps.
4. **Client.** Box instances, extras, doors, debris, `BOX_FS` frame-local patterns, light blockers, map image,
   commander. Check in the browser (Chrome and Safari) at 0, 30, 45 and 90 degrees.
5. **Editor.** Frames instead of quarter-turn re-mapping, free knob with snapping, rotated footprint checks and
   levelling, project migration.

**Performance** (`npm run bench` and `node tools/bench-client.js` against the commit before phase 1): generated
maps must not get slower (no frame, no extra work: the exact test only runs on framed boxes). On a framed map the
cost is the SAT test per framed hit plus a few multiplies in collision and raycasts.

## Risks and open questions

- **Collision feel.** A circle against a rotated wall slides differently from today's square against an aligned
  one. Unframed boxes keep the old code, so only rotated houses change, but doorways in a rotated house need a play
  test (a 0.9 m door with a 0.3 m-radius circle).
- **Mixed contact.** Support across frames (a sandbag wall against a rotated house) is dropped: such a box neither
  holds up nor leans on the house.
- **Snap step.** Free angles (with 15-degree snapping) or a fixed set (say every 15 degrees)? A fixed set is easier
  to test and to line up with roads; free is what was asked for. The plan assumes free with snapping.
- **Do quarter turns keep their re-mapped path?** Dropping it makes one code path; keeping it means a quarter-turned
  house still costs nothing at runtime. The plan drops it: a 90-degree frame has c, s of exactly 0 and ±1, so its
  collisions are exact anyway.
- **Power lines** that end on a moved house don't follow it today either; framed or not, that stays a gap.
