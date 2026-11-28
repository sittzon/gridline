# Level editor

    npm run editor [-- <level>]      # then open the link it prints; level: a seed, seed@biome or map:<slug> (default map:opus-crossing)

A 3D editor for a map: its gameplay points (flags, the two HQs, vehicle spawns) and everything on it as objects (houses moved, turned and placed from a catalogue; anything taken away). It runs on this machine only
(127.0.0.1, `PORT` default 8092, the same address every launch; its API wants its own header and refuses other sites), writes only `maps/<slug>.glmap` and
`.glproject` (`MAPS_DIR` moves them), and is no part of the game server: the Docker image doesn't have it.
From another machine: `ssh -L 8092:127.0.0.1:8092 that-host`.

- **What you see is the game.** This process plays an empty battle on the map being edited, and the page is the game's
  own client watching it, as its title screen does. After each edit it is sent the new map as at a new round (about
  0.15 s from the edit to the new map on screen: the edit's answer doesn't wait for the game's check of the map - the
  page asks for that after - and the game's renderer keeps its road texture when the roads haven't changed). A drag
  shows the real thing as it goes: each step's map is built to say whether it fits there (`preview` with `show`), and
  that map is shown (`Doc.tryOut`); the edit on release takes the same build, and a drag that's let go where it
  started or cancelled shows the document's map again (`unpreview`). The editor only adds its panel, labels and
  handles.
- **Nothing is generated again.** A map is a base (a seed's land, a hand-crafted level or a saved map) and the edits.
  Each edit compiles the whole map from the two (`model.js`, about 0.1 s with the check): an edit changes what it says
  and nothing else, undo is the edits before, and a point sent home gives the base's bytes back exactly. The browser
  never works out a map (CLAUDE.md, "The map is the server's").
- **The game's limits hold at every step.** Each map is checked as a saved map is (`server/mapcheck.js`); one that
  fails is shown in red and can't be saved or played.

| Thing | What it does |
|---|---|
| Flag | moves with its pole, plinth and two ammo crates; optional levelled pad; a title; the bots' road joins it at the nearest road point (the road is split there, as the generator does at a junction; nothing is drawn differently) |
| HQ | moves with its sandbags, crates and depot onto a levelled yard; trees there are cleared |
| Vehicle | tank, jeep, helicopter or boat for either team, any heading; a painted pad in the depot (12 at most) |
| Cable car cabins | go with their line and can't be moved |
| House | moved by whole metres, turned by quarter turns, onto ground levelled under it; trees and scatter under it make way; its trim and doors go with it (`b.placed`, `shared/placed.js`) |
| Catalogue landmark | an oil field, fort or radar station built alone by the generator round a flag of an empty workshop level in this map's biome (the archipelago's on the countryside's land) and lifted out (`marks.js`): its colliders, its buildings, doors, props and lamps (the radar's operations block and generator shed), its entry in the map's `oil` / `fort` / `radar` list and the ground it was built on - the oil field without its long export line (every pipe ends where it leaves the field, diving into the ground). Put down by its middle; the ground comes with it cell for cell, raised to meet the map's at its middle and blended back over 6 m. No road, flag, HQ or building where it goes (trees and scatter make way), not in the water. Moves in 2.5 m cells, doesn't turn; copies and pastes. An `edits.added` entry with `mark` (as a catalogue house has `house`) |
| Catalogue house | cottage, town house, three storeys, house with annex, shop, hall, barn, ruin: built alone by the generator and lifted out (`houses.js`) |
| Small things | trees, bushes, props, lamps, sandbags, wire, crate stacks and landmarks move freely (0.25 m steps) and settle on the ground where they land; those with box colliders turn by quarter turns (`things.js`). Foliage and stones (trees, bushes, ferns, logs, stumps, rocks) give way to anything else moved onto them - a mast clears the square between its feet - and to a building moved over ones put down by hand (`paint.js`) |
| Oil field, fort, radar station, jetty | each its own object (a map may hold several of each: `landmarks()` in `shared/map.js`); move in whole 2.5 m cells, taking the ground they stand on with them, copied cell for cell and blended in over 6 m; the land they leave stays as it was. The oil field's export pipeline makes it up to 190 m long, so it fits in few places |
| Masts, fields | a mast moves (built again where it's put: its feet on the ground there, its eight fall paths draped over the ground they'd land on, the same boxes; `mastAt` in `things.js`); a field moves and turns to any angle about its middle (its rectangle is data; the ground under it stays as it is) |
| Cable cars, pistes | stay where they are (a cable car's pylon clearances were worked out over the land round it); they can be taken away |
| Ground | brushes: raise, lower (below 0 is water: the sea is one plane), smooth, flatten, restore (back to the base's ground). What stands holds the ground under it (bridges too); a brush over a road reshapes the road with it; trees and scatter follow the ground (`brush.js`, `roads.js`). The page draws a stroke into its own copy of the map as it goes (the same `brush.js`), so nothing waits for the server; holding the button still keeps dabbing there (after 0.25 s, ten a second at a fifth of the strength); let go and the stroke goes to the server as one step for undo, whose map then replaces the page's copy (what it hasn't got yet is drawn again on top). Flatten levels the whole hold to the height where it went down (a stroke's `level`). Noise roughens with fractal bumps fixed to the map; erode cuts steep ground back to 35 degrees; ramp: drag from one end to the other, and the ground between is laid at an even grade between the two ends' heights (`ends`). Shift swaps raise and lower, `[` `]` or Alt-wheel size the brush; its inner ring is the full-strength core, and the height under it is shown. Overlays (the terrain shader's `editorOverlay`, `uOverlay`, all zero in the game): contours every 1, 2 or 5 m, slope bands (green up to a road's 13%, yellow 35%, orange 70%, red beyond), the shore and the depth a soldier swims at |
| Road | click its points, Enter: a Catmull-Rom line through them, graded like the generator's (13%), bridged where it crosses water (the generator's bridge builder, rewritten over map data), joined to a road it starts or ends on (that road is split there) or to a flag whose square it reaches. Its points drag; the map's own roads can be taken away (their bridges with them), or edited by their points too (picked, they show points fitted to their line; the first drag takes the road away and draws it again as a new road through them, its ends kept on their junctions or flags; what the old line ran past doesn't count as in its way; not the alpine gorge's tracks, nor a bridge over dry ground). A flag left without a road is joined to the nearest. With "follow the land" a new road is routed between its points by the generator's own router (`followLand` in `roads.js`, a copy of `contourRoute` over map data: grade, turns, dear water), once as it's laid, and keeps the points it got (thinned to at most 60) |
| Street | the town's paving (`map.town.streets`), listed with the roads as `town:i`: picked anywhere on it, taken away, or reshaped by points fitted to its line (the first drag lays it again as a new street, `street:n`; the square's round patches can only be taken away). New street: click its points inside the town, Enter; a paved lane of the width set beside the button, not a road (bots don't route along streets; a road drawn into town is paved where it's inside it, so use a road for a street vehicles should take). Edits `unpave` and `streets` |
| Container, car wreck, sandbags | turn to any angle like a house (the white knob: 15 degrees, Shift 1; R a quarter turn), in whole degrees (`at.deg`, `free` in `objects.js`). A quarter turn stays a plain turn; anything between gives a container's or wreck's box a frame of its own (`things.js`, `shared/frames.js`), which `moveBox` carries when a blast shoves it; a sandbag wall's arc turns and its segment boxes are worked out round it again (`bagsAt`) |
| In a road's way | laying or reshaping a road or street moves small things out of its way in the same edit (`clearWay` in `model.js`): crates, barrels, lamp posts, sandbags, car wrecks, hedgehogs - anything but a house up to 8 m a side - are pushed square off the line until clear (ordinary moves, `edits.at`, so they can be dragged on), or taken away when there's no room within 8 m; a fence gets a gap (its pieces the road crosses go). Trees, bushes and scatter are cleared as before. Houses, the fort, the oil field, masts and cable cars still refuse it, by name |
| Bot path | a road nobody sees (`road.path`): bots route along it, nothing is drawn or graded |
| Test with bots | (Battle tab, Balance) up to 3-minute battles of 8-32 bots on the map as it is, 1, 3 or 5 rounds, in a worker thread (a second or two a round, each seeded from its number): each round's tickets and who won or was ahead, how long each side held each flag, where soldiers fell (team colours) and where bots got stuck (red), which bridges were driven over (`trial.js`). An odd count gives North a bot more. Show the bots' routes (Roads) draws each HQ's way to each flag |
| Balance | each team's starting tickets and the map's bots (`saved.tickets`, `saved.bots`, `LEVEL_RULES` in `levels.js`: empty is the server's own - 250 tickets, bots by the map's size and seed; the server's `BOTS=0` or `BOT_FILL=0` still wins over the bots), and wrecked vehicles' return times, following the score (`levels.js` `respawn`: full effect at a lead of so many tickets, per type [seconds behind, seconds ahead], the usual time for a type left empty): an edit (`edits.respawn`, `kind: 'level'`), saved in the map's `saved.respawn` |
| Survey | (Battle tab) Measure: click points; each leg, the whole as the crow flies and on foot, and the climb. Sight lines: click where the eye is (standing, crouched or lying down): what a soldier's chest within 250 m can be seen from there past the ground and what's built (not trees or grass) is pink on the ground, the rest dark (`map.visible`, worked out a few rows a frame, drawn by the terrain shader from `renderer.overlayTex`). Each flag's distance from each HQ, straight and by the bots' route |
| Player camera | (Battle tab) a player's eye placed on the map (press where it stands, drag the way it looks; standing, crouched or lying down; or From this view), with the game's field of view and a screen shape (this window, 16:9, 21:9, a phone's, a tablet's). **What it draws, from here:** the frame is drawn from the editor's camera but everything is chosen for that eye - the frustum, the static and foliage cull, detail levels and draw distances, the shadow map's area, the light grid, grass, furniture in whole houses (the renderer's `f.drawCam`: culled from `f.cam`, drawn from `drawCam`; the game's own choices from `BF.camOverride` set to the eye) - so what that player wouldn't draw is missing, with its frustum and the reach of trees, bushes, shadows and furniture on the ground, and the frame's draw calls, triangles, static boxes, trees and lights. With **Leave out faces turned away from it** (on unless unticked), box faces turned away from the eye - roofs from below, the back of every wall - are left out as its graphics card culls them (the renderer's `f.cullEye`, `uCullEye` in `BOX_VS`, set only for box draws: their faces are flat, so a face goes whole; Blender meshes and soldiers keep both sides in this view). **Through its eyes** (V): its view, moved with the editor's keys (the editor's own view comes back after). Copy for the game gives the `BF.camOverride` line for the game's console (`BF.bench`, `BF.report` there). **Colour by detail level:** what the main pass draws tinted by the level it's drawn at - green full, yellow mid (`_l1`), red far (`_l2`) - for vehicles' and props' Blender meshes (a mesh set's level from its name, `installMeshes`), soldiers, trees and bushes (near cards or the low-card mesh) and sandbags, with the count at each level (`renderer.lodView`, `lodStats`; the shaders' `uLodTint`, 0 in the game); buildings' boxes have no levels, only the cut of what's too small to see (`SMALL_PX`), so they're tinted by how near it each is from the eye - green well over it, yellow under 12 px, red under 4.5 px, the next to go (`BOX_FS` with `uLodTint.a` < 0: the eye and its pixels per radian; `lodBoxStats` counts them); untinted is what has no levels. Chosen for the player camera's eye when it's on. Esc removes it at once - its Place tool, looking through it, its marks on the map and all, and Colour by detail level goes off with it - after any other tool that's on and before what's picked. Kept for the tab in `sessionStorage` |
| Trees, bushes, props | put down one at a time, scattered with a brush (seeded by the stroke: the same stroke gives the same trees), or erased (one kind, or every kind). Each is the generator's own: a tree's trunk collider as it makes one, a prop copied from one it placed, collider and all (`paint.js`). The **signature props** - lighthouse, windmill, chapel, water tower, ruined arch, summit cross, market stall, hay cart, beach hut, rowing boat, wayside shrine, milestone, bench, lobster pots, clay jars, firewood stack, stone trough - get their collider from `SIGNATURE` in `shared/map.js` (one box, never destructible); a seeded level already has a few, and the small ones (milestone, shrine, bench, trough, firewood, clay jars, lobster pots, market stall, hay cart, rowing boat, summit cross) make way for an object moved onto them, as rocks and ferns do (`WAYSIDE` in `things.js`). Put down on the map only (inside its play bound). Painted things are erased with the eraser, not picked |
| Several at once | Shift-click picks several objects, or drag a band from empty ground (Shift: adds to the group); Del takes them all away and a drag moves them all, as one step for undo (`batch`) |
| Copy, paste | Ctrl/Cmd C copies what's picked (vehicles, flags, houses - catalogue ones, and the map's own as they were built: an `edits.added` entry with `copy`, `baseHouse` in `model.js`, its doors and floor the original's look; one already turned off the grid isn't copied yet - and catalogue landmarks), V puts it down under the pointer, D puts a copy beside it |
| History | the Steps list beside undo and redo names each step (`describe` in `document.js`) and goes back or on to any of them in one build (`Doc.jump`) |
| Autosave | unsaved work is written every 20 s (and as the editor stops) to `maps/.autosave.glproject` (gitignored); the next start offers to recover it, as unsaved work under the name it had. Only the session that wrote or recovered it removes it, once saved |
| Any object | taken away whole (Del) and put back by undo: houses, trees, bushes, props, lamps, sandbags, wire, fields, masts, jetties, crate stacks and landmarks, the oil field, fort, radar station and each cable car (`objects.js`). What isn't one: flags and HQs with their crates and sandbags, and bridges (roads, phase 5) |

Removed things stay as dead, buried boxes (`map.dormant`) so no other box's id moves (looks hang off ids). Buildings and doors after a removed one keep the look their old place gave them (`b.tiles`, `d.col`).

**The panel:** a rail of tabs down its left edge (keys 1-6: Map, Battle, Buildings, Ground, Roads, Nature), one drawer open at a time, each in a colour from a survey map's legend; placeable things are picture tiles (`thumbs.js`). What's picked has its own card on the right; Keys opens the controls. The game's distance fog and weather haze are off unless **Fog** (Map tab) is ticked (`renderer.fogScale`, kept in `gl.editor.fog`).

**Tools stay on** until Esc, their button clicked again, or another tool: a flag, vehicle, house or tree after another, road after road, sight lines from one point after another (its button shows it's on; whichever drawer is open, a line under the map's name names the tool - a click on it ends it - and a dot marks its tab).

**Mouse and keys:** the left button picks, places, paints and drags (Shift-click picks several; drag to move (Shift: finer), the arrows of the handle for one axis, the white knob to turn a vehicle, or a house to any angle - snapping to 15 degrees, Shift: 1 - and smaller things a quarter turn at a time);
right-drag looks, Alt-drag or the middle button orbits; W A S D Q E fly (Shift fast, C - the game's crouch - slow); arrow keys nudge 1 m, R turns 15 degrees,
H sends home, Del removes, F frames; Cmd/Ctrl Z undo (Shift: redo), Cmd/Ctrl S save, Cmd/Ctrl C V D copy, paste,
duplicate. Click the overview to jump. Touch: one finger is the left button; two fingers orbit (drag) and move in and
out (pinch), and drop whatever the first finger began.

**Play it** starts a normal game server on 127.0.0.1 with the map as it is (from a temporary directory: nothing is
saved for it), and stops with the editor however that ends (`watchdog.js`).

| File | |
|---|---|
| `server.js` | the process: guarded HTTP API, the empty battle, the game's page with the editor added |
| `document.js` | open, edit, undo, save (`.glmap` for the game, `.glproject` to edit again; a project that no longer compiles to its map isn't used) |
| `model.js` | operations and `compile`: the edits applied to the base |
| `objects.js` | every box and list entry's object, and taking objects away |
| `houses.js` | houses moved, turned and placed; the catalogue |
| `things.js` | everything else that moves, and how (`MOVES`) |
| `brush.js` | the ground brushes: compiled by `model.js`, previewed by the page |
| `roads.js` | the road line, bridges and grading |
| `thumbs.js` | the shelves' pictures, drawn in the page from the game's own meshes (props, vehicles, boats), a catalogue house's boxes (the server's catalogue sends them) and plain shapes for trees and the flag |
| `trial.js` | Test with bots |
| `paint.js` | trees, bushes and props put down, scattered and erased |
| `refs.js` | every field that holds a box or building id |
| `playtest.js`, `watchdog.js` | Play it |
| `client.js`, `view.js`, `editor.css` | the page: panel, handles, camera, overview |

Tests: `test/editor.test.js` (in `npm test`). The house-moving spike that preceded it is in `spike/`.

## Not done

- When a map's own road is moved off its line, its old graded ground stays (the ground before grading isn't in the
  map; smooth or restore it by hand).
- Moving cable cars and pistes (they can be taken away).
- Picking a painted tree or prop on its own (the eraser takes them away).
- Placing new cable cars and jetties (a jetty needs a shore to be built on; turning a catalogue landmark).
- Copying a house that was turned off the grid (a frame of its own) in the base.
