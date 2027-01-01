# Level editor

    npm run editor [-- <level>]      # then open the link it prints; level: a seed, seed@biome or map:<slug> (default map:opus-crossing)

A 3D editor for a map: its gameplay points (flags, the two HQs, vehicle spawns) and everything on it as objects (houses moved, turned and placed from a catalogue; anything taken away). It runs on this machine only
(127.0.0.1, `PORT` default 8092, the same address every launch; its API wants its own header and refuses other sites), writes only `maps/<slug>.glmap` and
`.glproject` (`MAPS_DIR` moves them), and is no part of the game server.
The same editor also runs **in a player's own browser**, from the game's title: see below.
From another machine: `ssh -L 8092:127.0.0.1:8092 that-host`.

- **What you see is the game.** This process plays an empty battle on the map being edited, and the page is the game's
  own client watching it, as its title screen does. After each edit it is sent the new map as at a new round (about
  0.15 s from the edit to the new map on screen: the edit's answer doesn't wait for the game's check of the map - the
  page asks for that after - and the game's renderer keeps its road texture when the roads haven't changed). A drag
  shows the real thing as it goes: each step's map is built to say whether it fits there (`preview` with `show`), and
  that map is shown (`Doc.tryOut`); the edit on release takes the same build, and a drag that's let go where it
  started or cancelled shows the document's map again (`unpreview`). The editor only adds its panel, labels and
  handles.
- **Nothing is generated again.** A map is a base (a seed's land, a base map or a saved map) and the edits.
  Each edit compiles the whole map from the two (`model.js`, about 0.1 s with the check): an edit changes what it says
  and nothing else, undo is the edits before, and a point sent home gives the base's bytes back exactly. The browser
  never works out a map (CLAUDE.md, "The map is the server's").
- **The game's limits hold at every step.** Each map is checked as a saved map is (`server/mapcheck.js`); one that
  fails is shown in red and can't be saved or played.

| Thing | What it does |
|---|---|
| Flag | moves with its pole, plinth and ammo crates (below); optional levelled pad; a title; the bots' road joins it at the nearest road point (the road is split there, as the generator does at a junction; nothing is drawn differently) |
| HQ | moves with its sandbags, crates and depot onto a levelled yard; trees there are cleared |
| Vehicle | tank, jeep, helicopter or boat for either team, any heading; a painted pad in the depot (12 at most) |
| Cable car cabins | go with their line and can't be moved |
| House | moved by whole metres and turned to any angle; its trim and doors go with it (a frame of its own, `shared/frames.js`; one the generator had already turned to its street is carried in that frame, `shapeOf` / `frameOf` in `houses.js`). **It makes itself room** (`makeRoom` in `model.js`): what's small and stands where it goes - lamps, telephone poles, fences, wire, crates, barrels, sandbags, signs, bushes, stones, what was put down by hand, a flag's or an HQ's own ammo crates - is pushed out past its nearest wall with room, as ordinary moves in the same step, or taken away if there's none within 8 m; trees under it make way. `edits.aside` remembers what each house pushed: as it moves on, is sent home or is taken away, those still lying where it put them go back (`goBack`), so trying a house in three places leaves no trail. **The ground is levelled** just under it, whatever the slope up to 12 m across it (`STEEP`), with banks as wide as the height needs (`bankOf`; a high one stops at a road), and the small things near follow the ground. Houses in a project from before this stay exactly as they are until they're moved again (`edits.kept`). What still stops one, by name: a road, another building, water, a bridge, a field, a landmark, a flag or an HQ's own sandbags, a parked vehicle |
| Catalogue landmark | an oil field, fort or radar station built alone by the generator round a flag of an empty workshop level in this map's biome (the archipelago's on the countryside's land) and lifted out (`marks.js`): its colliders, its buildings, doors, props and lamps (the radar's operations block and generator shed), its entry in the map's `oil` / `fort` / `radar` list and the ground it was built on - the oil field without its long export line (every pipe ends where it leaves the field, diving into the ground). Put down by its middle; the ground comes with it cell for cell, raised to meet the map's at its middle and blended back over 6 m. No road, flag, HQ or building where it goes (trees and scatter make way), not in the water. Moves in 2.5 m cells, doesn't turn; copies and pastes. An `edits.added` entry with `mark` (as a catalogue house has `house`) |
| Catalogue house | cottage, town house, three storeys, house with annex, shop, hall, barn, ruin: built alone by the generator and lifted out (`houses.js`) |
| Small things | trees, bushes, props, lamps, sandbags, wire, crate stacks and landmarks move freely (0.25 m steps) and settle on the ground where they land; those with box colliders turn by quarter turns, but fences, barbed wire, street and post lights and telephone poles turn to any angle (`slimAt` in `things.js`; wire may lie across a road; a moved pole keeps its wires, `rehang`) (`things.js`). Foliage and stones (trees, bushes, ferns, logs, stumps, rocks) give way to anything else moved onto them - a mast clears the square between its feet - and to a building moved over ones put down by hand (`paint.js`) |
| Oil field, fort, radar station, jetty | each its own object (a map may hold several of each: `landmarks()` in `shared/map.js`); move in whole 2.5 m cells, taking the ground they stand on with them, copied cell for cell and blended in over 6 m; the land they leave stays as it was. The oil field's export pipeline makes it up to 190 m long, so it fits in few places |
| Masts, fields | a mast moves (built again where it's put: its feet on the ground there, its eight fall paths draped over the ground they'd land on, the same boxes; `mastAt` in `things.js`); a field moves and turns to any angle about its middle (its rectangle is data; the ground under it stays as it is) |
| Cable cars, pistes | stay where they are (a cable car's pylon clearances were worked out over the land round it); they can be taken away |
| Ground | brushes: raise, lower (below 0 is water: the sea is one plane), smooth, flatten, restore (back to the base's ground). What stands holds the ground under it (bridges too); a brush over a road reshapes the road with it; trees and scatter follow the ground (`brush.js`, `roads.js`). The page draws a stroke into its own copy of the map as it goes (the same `brush.js`), so nothing waits for the server; holding the button still keeps dabbing there (after 0.25 s, ten a second at a fifth of the strength); let go and the stroke goes to the server as one step for undo, whose map then replaces the page's copy (what it hasn't got yet is drawn again on top). Flatten levels the whole hold to the height where it went down (a stroke's `level`). Noise roughens with fractal bumps fixed to the map; erode cuts steep ground back to 35 degrees; ramp: drag from one end to the other, and the ground between is laid at an even grade between the two ends' heights (`ends`). Shift swaps raise and lower, `[` `]` or Alt-wheel size the brush; its inner ring is the full-strength core, and the height under it is shown. Overlays (the terrain shader's `editorOverlay`, `uOverlay`, all zero in the game): contours every 1, 2 or 5 m, slope bands (green up to a road's 13%, yellow 35%, orange 70%, red beyond), the shore and the depth a soldier swims at |
| Airdrop routes | Battle, *Airdrop routes*: each side's transport plane's drop zone dashed on the ground, the plane's way in the air over it, both on the small map. Click one, then drag any of its points, or the line to move all of it (arrow keys too). The small dots between the points bend it: drag one and the route curves through there (up to six bends); double-click a bend to take it away. In the panel its height over the ground (100-250 m), which way it leaves, *Fly it back* (R), *Straighten* and *Usual route* (H, Del), the gentle curve past the middle that the game works out from the HQs. A bend sharper than the plane can fly stays at the last one it can, and the panel says so. A zone is at least 120 m long and inside the combat area. One left alone goes along when an HQ moves; one of its own stays. Kept in the map (`saved.airdrop`) |
| Road | click its points, Enter: a Catmull-Rom line through them, graded like the generator's (13%), bridged where it crosses water (the generator's bridge builder, rewritten over map data), joined to a road it starts or ends on (that road is split there) or to a flag whose square it reaches (within 10 m, one drawn before it or after it). Its points drag; the map's own roads can be taken away (their bridges with them), or edited by their points too (picked, they show points fitted to their line; the first drag takes the road away and draws it again as a new road through them, its ends kept on their junctions or flags; what the old line ran past doesn't count as in its way; not the alpine gorge's tracks, nor a bridge over dry ground). A flag left without a road is joined to the nearest. With "follow the land" a new road is routed between its points by the generator's own router (`followLand` in `roads.js`, a copy of `contourRoute` over map data: grade, turns, dear water), once as it's laid, and keeps the points it got (thinned to at most 60) |
| Road width | any road but a footpath has a **Road width** on its card, 3.8 m (the usual) to 12 (`edits.broad`, by the road's uid; `roadsWider` in `model.js`), and the Roads drawer has the same slider for the road about to be drawn. The ground is levelled across it (`levelAcross` in `roads.js`), small things in its way go out to its edge, and it narrows by itself, eased, where a house or anything else that stays stands close, and where it runs into a narrower road; the card says along how many metres. Its bridges are always at least as wide as it is and 1.3 m either side; one that has no room to be, narrows the road there. **Same width on along the road** gives it to the stretches it goes on in past each junction. In the map: `road.wide`, half its width at each of its points, absent at the usual one (so old maps are as they were) |
| Bridge width | a road with a bridge has a **Bridge width** on its card, 6.4 m (the usual) to 16 (`edits.wide`, by the road's uid; `widenBridge` in `shared/gen/roads.js`): all its bridges are widened where they stand - deck, railings, piers and struts, no box's id moved, and the banks at both ends built up or cut to the new width, narrowing back to the road - and the same slider in the Roads drawer is for the roads drawn from then on. It works on roads whose points can't be moved too (the gorge's tracks); reshaping a road keeps it. Small things in the way move aside as for a road (below), a house, castle, railway track or another bridge's end close by refuses it and says so |
| Bridges that can't be destroyed | the tick on the card of a road with a bridge, and in the Roads drawer for the roads drawn from then on (`edits.firm`, by the road's uid; `firmBridges` in `model.js`): all its bridges - deck, railings, piers and struts - are boxes without hit points, which nothing in the game hurts or brings down, and are drawn in steel, so players see it (timber and concrete ones can be destroyed; a masonry one keeps its look). Unticked, they have what the generator gives them (`BRIDGE_HP`) |
| Street | the town's paving (`map.town.streets`), listed with the roads as `town:i`: picked anywhere on it, taken away, or reshaped by points fitted to its line (the first drag lays it again as a new street, `street:n`; the square's round patches can only be taken away). New street: click its points inside the town, Enter; a paved lane of the width set beside the button, not a road (bots don't route along streets; a road drawn into town is paved where it's inside it, so use a road for a street vehicles should take). Edits `unpave` and `streets` |
| Container, car wreck, sandbags | turn to any angle like a house (the white knob: 15 degrees, Shift 1; R a quarter turn), in whole degrees (`at.deg`, `free` in `objects.js`). A quarter turn stays a plain turn; anything between gives a container's or wreck's box a frame of its own (`things.js`, `shared/frames.js`), which `moveBox` carries when a blast shoves it; a sandbag wall's arc turns and its segment boxes are worked out round it again (`bagsAt`) |
| In a road's way | laying, reshaping or widening a road or street moves small things out of its way in the same edit (`clearWay` in `model.js`): crates, barrels, lamp posts, sandbags, car wrecks, hedgehogs - anything but a house up to 8 m a side - are pushed square off the line until clear (ordinary moves, `edits.at`, so they can be dragged on), or taken away when there's no room within 8 m; a fence gets a gap (its pieces the road crosses go). Trees, bushes and scatter are cleared as before. Houses, the fort, the oil field, masts and cable cars still refuse it, by name |
| Bot path | a road nobody sees (`road.path`): bots route along it, nothing is drawn or graded |
| Test with bots | (Battle tab, Balance) up to 3-minute battles of 8-32 bots on the map as it is, 1, 3 or 5 rounds, in a worker thread (a second or two a round, each seeded from its number): each round's tickets and who won or was ahead, how long each side held each flag, where soldiers fell (team colours) and where bots got stuck (red), which bridges were driven over (`trial.js`). An odd count gives North a bot more. Show the bots' routes (Roads) draws each HQ's way to each flag |
| Balance | each team's starting tickets and the map's bots (`saved.tickets`, `saved.bots`, `LEVEL_RULES` in `levels.js`: empty is the server's own - 250 tickets, bots by the map's size and seed; the server's `BOTS=0` or `BOT_FILL=0` still wins over the bots), and wrecked vehicles' return times, following the score (`levels.js` `respawn`: full effect at a lead of so many tickets, per type [seconds behind, seconds ahead], the usual time for a type left empty): an edit (`edits.respawn`, `kind: 'level'`), saved in the map's `saved.respawn` |
| Survey | (Battle tab) Measure: click points; each leg, the whole as the crow flies and on foot, and the climb. Sight lines: click where the eye is (standing, crouched or lying down): what a soldier's chest within 250 m can be seen from there past the ground and what's built (not trees or grass) is pink on the ground, the rest dark (`map.visible`, worked out a few rows a frame, drawn by the terrain shader from `renderer.overlayTex`). Each flag's distance from each HQ, straight and by the bots' route |
| Player camera | (Battle tab) a player's eye placed on the map (press where it stands, drag the way it looks; standing, crouched or lying down; or From this view), with the game's field of view and a screen shape (this window, 16:9, 21:9, a phone's, a tablet's). **What it draws, from here:** the frame is drawn from the editor's camera but everything is chosen for that eye - the frustum, the static and foliage cull, detail levels and draw distances, the shadow map's area, the light grid, grass, furniture in whole houses (the renderer's `f.drawCam`: culled from `f.cam`, drawn from `drawCam`; the game's own choices from `BF.camOverride` set to the eye) - so what that player wouldn't draw is missing, with its frustum and the reach of trees, bushes, shadows and furniture on the ground, and the frame's draw calls, triangles, static boxes, trees and lights. With **Leave out faces turned away from it** (on unless unticked), box faces turned away from the eye - roofs from below, the back of every wall - are left out as its graphics card culls them (the renderer's `f.cullEye`, `uCullEye` in `BOX_VS`, set only for box draws: their faces are flat, so a face goes whole; Blender meshes and soldiers keep both sides in this view). **Through its eyes** (V): its view, moved with the editor's keys (the editor's own view comes back after). Copy for the game gives the `BF.camOverride` line for the game's console (`BF.bench`, `BF.report` there). **Colour by detail level:** what the main pass draws tinted by the level it's drawn at - green full, yellow mid (`_l1`), red far (`_l2`) - for vehicles' and props' Blender meshes (a mesh set's level from its name, `installMeshes`), soldiers, trees and bushes (near cards or the low-card mesh) and sandbags, with the count at each level (`renderer.lodView`, `lodStats`; the shaders' `uLodTint`, 0 in the game); buildings' boxes have no levels, only the cut of what's too small to see (`SMALL_PX`), so they're tinted by how near it each is from the eye - green well over it, yellow under 12 px, red under 4.5 px, the next to go (`BOX_FS` with `uLodTint.a` < 0: the eye and its pixels per radian; `lodBoxStats` counts them); untinted is what has no levels. Chosen for the player camera's eye when it's on. Esc removes it at once - its Place tool, looking through it, its marks on the map and all, and Colour by detail level goes off with it - after any other tool that's on and before what's picked. Kept for the tab in `sessionStorage` |
| Trees, bushes, props | put down one at a time, scattered with a brush (seeded by the stroke: the same stroke gives the same trees), or erased (one kind, or every kind). Each is the generator's own: a tree's trunk collider as it makes one, a prop copied from one it placed, collider and all (`paint.js`). The **signature props** - lighthouse, windmill, chapel, water tower, ruined arch, summit cross, market stall, hay cart, beach hut, rowing boat, wayside shrine, milestone, bench, lobster pots, clay jars, firewood stack, stone trough - get their collider from `SIGNATURE` in `shared/map.js` (one box, never destructible); a seeded level already has a few, and the small ones (milestone, shrine, bench, trough, firewood, clay jars, lobster pots, market stall, hay cart, rowing boat, summit cross) make way for an object moved onto them, as rocks and ferns do (`WAYSIDE` in `things.js`). Put down on the map only (inside its play bound). Painted things are erased with the eraser, not picked |
| Fences, wire, lights and poles | (Nature tab) put down one at a time with a click, or a whole line by pressing and dragging: a fence, barbed wire, a street light, a post light, a telephone pole (strung to the nearest within 40 m, one each way) and a bare pole (`pieces.js`). A light's drag turns it; R turns what's about to be put down by 15 degrees; left alone it follows the road or the next pole. Picked, any of them - the map's own too - turns by its white knob or by the exact number in **Turned** on its card. Refused, with why: off the map, in water, on a road (wire may lie there), in something solid; trees, bushes and stones make way |
| Trenches, shell holes, rock | (Nature tab) a trench (1-5 fire bays, with wire in front unless the box is unticked), a connecting trench (4.8-24 m, dragged from end to end), a shell hole (2.5-4.5 m), and three kinds of outcrop, put down with a click or a drag the way it faces (left alone: a trench the enemy, rock downhill). Picked: moved, turned, its size on a slider, rock *Another shape*; copied and taken away like any piece. Where one can't be it says why: a trench wants fairly level ground (the brushes make it), off roads, water and houses. Trenches join up: an end put near another's snaps onto it, at any angle (hold Shift to leave it free); where they don't join they keep 2 m apart. At most 24 trenches, 40 holes and 30 outcrops a map (`placeEarth` in `pieces.js`) |
| Ammo crate | (Battle tab, beside Flag) more of them, put down anywhere with a click (a drag or R turns it), at any angle. A flag's and an HQ's own two are picked as any crate: moved, turned or taken away; moved, one is a crate put down from then on (`bare` on its flag says which of its own are left out), and the flag's card offers its own back. Crates within 16 m of a flag or HQ, and no nearer another, go along when it's moved and go with a flag that's taken away. Refused, with why: in water, on a slope over ~27 degrees, in something solid or under a parked vehicle; a road is fine (vehicles drive over a crate). Not inside houses |
| Jetty | (Nature tab, with the fences) a timber jetty as the archipelago's are, at any angle: its outline draws itself to the water's edge nearest the pointer and runs out to where a boat floats (or to the deepest water in reach; `shore.js`); a click puts it down, a drag out over the water gives another way and length (4-60 m), R turns it by 15 degrees. Picked: moved, turned by its knob or number, its **Length** on the card. It belongs to the side whose HQ is nearer. Refused, with why: its near end off the shore or on a bank over 2.5 m, its far end not over water, a bridge, a building, another jetty or a parked vehicle in the way. It takes no boat by itself: put one (Battle tab) beside its end |
| Barrels | the shelf has one of each look - green, **red (the one that burns and explodes)**, blue, grey - and a mixed one that takes its look from where it stands, as the generator's do; a picked barrel's card changes it (`edits.looks`, a prop's `look` in the map: `lookOf` in `shared/barrels.js`) |
| Seeing it plainly | (Map tab) **Time of day** (the page's alone, never the map's), **Trees and foliage** off (T: no trees, bushes, ferns or grass, and none of them picked by a click or a band) and **Mark every asset** (G: everything but the land, trees and foliage in orange, a dot on what's small or far off); kept in the browser as `gl.editor.hour`, `gl.editor.trees`, `gl.editor.marks` |
| Several at once | Shift-click picks several objects, or drag a band from empty ground (Shift: adds to the group); Del takes them all away and a drag moves them all, as one step for undo (`batch`) |
| Copy, paste | Ctrl/Cmd C copies what's picked (vehicles, flags, houses - catalogue ones, and the map's own as they were built: an `edits.added` entry with `copy`, `baseHouse` in `model.js`, its doors and floor the original's look; one already turned off the grid isn't copied yet - and catalogue landmarks), V puts it down under the pointer, D puts a copy beside it |
| History | the Steps list beside undo and redo names each step (`describe` in `document.js`) and goes back or on to any of them in one build (`Doc.jump`) |
| Graphics | (the rail's last button) the game's graphics settings as in its pause menu: quality, frame rate, render resolution, HD textures, scenery past the edge and the post effects that show here (`tools/graphics.js`, shared with the model lab); kept in the browser for the editor's own address, never in the map. Esc closes it |
| Autosave | unsaved work is written every 20 s (and as the editor stops) to `maps/.autosave.glproject` (gitignored); the next start offers to recover it, as unsaved work under the name it had. Only the session that wrote or recovered it removes it, once saved |
| Any object | taken away whole (Del) and put back by undo: houses, trees, bushes, props, lamps, sandbags, wire, fields, masts, jetties, crate stacks and landmarks, the oil field, fort, radar station and each cable car (`objects.js`). What isn't one: flags and HQs with their crates and sandbags, and bridges (roads, phase 5) |

Removed things stay as dead, buried boxes (`map.dormant`) so no other box's id moves (looks hang off ids). Buildings and doors after a removed one keep the look their old place gave them (`b.tiles`, `d.col`).

**The panel:** a rail of tabs down its left edge (keys 1-6: Map, Battle, Buildings, Ground, Roads, Nature), one drawer open at a time, each in a colour from a survey map's legend; placeable things are picture tiles (`thumbs.js`). What's picked has its own card on the right; Keys opens the controls. The game's distance fog and weather haze are off unless **Fog** (Map tab) is ticked (`renderer.fogScale`, kept in `gl.editor.fog`).

**Tools stay on** until Esc, their button clicked again, or another tool: a flag, vehicle, house or tree after another, road after road, sight lines from one point after another (its button shows it's on; whichever drawer is open, a line under the map's name names the tool - a click on it ends it - and a dot marks its tab).

**Mouse and keys:** the left button picks, places, paints and drags (Shift-click picks several; drag to move (Shift: finer), the arrows of the handle for one axis, the white knob to turn a vehicle, or a house to any angle - snapping to 15 degrees, Shift: 1 - and smaller things a quarter turn at a time);
right-drag looks, Alt-drag or the middle button orbits; W A S D Q E fly (Shift fast, C - the game's crouch - slow); the arrow keys move the camera level over the map, whichever way it looks - looking straight down, as a map is moved - and faster the higher it is (Shift fast, C slow); with something picked, and no tool on, they nudge it 1 m; R turns 15 degrees,
H sends home, Del removes, F frames; Cmd/Ctrl Z undo (Shift: redo), Cmd/Ctrl S save, Cmd/Ctrl C V D copy, paste,
duplicate. A control with a key shows it after its name (`KEY_OF` / `keyed` in `client.js`: "Trees and foliage (T)"; the tabs their number): a new key goes there too. Click the overview to jump. Touch: one finger is the left button; two fingers orbit (drag) and move in and
out (pinch), and drop whatever the first finger began.

**Play it** starts a normal game server on 127.0.0.1 with the map as it is (from a temporary directory: nothing is
saved for it), and stops with the editor however that ends (`watchdog.js`).

| File | |
|---|---|
| `server.js` | the process: guarded HTTP API, the empty battle, the game's page with the editor added |
| `refresh.js` | `npm run refresh-map -- <slug>` (the editor stopped): a project keeps the land it was started from, so what the generator does better since doesn't reach it; this builds the land afresh, makes the project's edits on it again and saves both files, the old ones kept in `maps/.before/` (gitignored). Refused, with why, where the edits speak of something that isn't what it was |
| `session.js` | the document and its empty battle together, and what the page may ask of them: the local server's and the browser worker's alike |
| `disk.js` | where the local editor keeps maps: a folder (`Doc` with it, for Node) |
| `browser.js`, `browser-worker.js`, `browser-store.js` | the editor in a player's browser (below) |
| `trial-run.js` | the bot trial's battle, run by `trial.js` (a thread) or `trial-worker.js` (the browser) |
| `document.js` | open, edit, undo, save (`.glmap` for the game, `.glproject` to edit again; a project that no longer compiles to its map isn't used) |
| `model.js` | operations and `compile`: the edits applied to the base |
| `objects.js` | every box and list entry's object, and taking objects away |
| `houses.js` | houses moved, turned and placed; the catalogue |
| `things.js` | everything else that moves, and how (`MOVES`) |
| `pieces.js` | fences, wire, lights, poles, jetties, ammo crates, trenches, shell holes and outcrops put down, and the wires between the poles |
| `shore.js` | where a jetty would stand from where the pointer is (the page's and the tests'), and the square each piece takes up (`pieceRect`) |
| `brush.js` | the ground brushes: compiled by `model.js`, previewed by the page |
| `roads.js` | the road line, bridges and grading |
| `thumbs.js` | the shelves' pictures, drawn in the page from the game's own meshes (props, vehicles, boats), a catalogue house's boxes (the server's catalogue sends them) and plain shapes for trees and the flag |
| `trial.js` | Test with bots |
| `paint.js` | trees, bushes and props put down, scattered and erased |
| `refs.js` | every field that holds a box or building id |
| `playtest.js`, `watchdog.js` | Play it |
| `client.js`, `view.js`, `editor.css` | the page: panel, handles, camera, overview |

**How a project's edits are compiled has a version** (`edits.ver`, `VER` in `model.js`): a project is only believed if it still
compiles to its saved map byte for byte, so a change to how old edits come out goes behind it - an old project opens as it was,
and its first edit brings it up to date (since 2: moved wire takes the strip that slows people along with it, and the wires of a
moved telephone pole stay up).

Tests: `test/editor.test.js` (in `npm test`). The house-moving spike that preceded it is in `spike/`.

## In a player's browser

The title's **Level editor** button (on computers; `/?editor` opens it anywhere) is the game's page again with the
editor over it. The same `client.js`, and the same document, model, checks and battle - `server/game.js` itself - but in a
module worker of the page (`browser-worker.js`) instead of a process: `browser.js` starts it, hands the game a stand-in
for its socket (`BF.watchLocal`, `net.local`) and gives `client.js` its calls (`self.GL_LOCAL`).

- **The game's server is asked for its saved maps**, to start from (`GET /maps/saved/<slug>.glmap`, those a match can be
  made on), and keeps the player's own if they want it to: next section. Nothing goes to it until they ask.
- **Maps stay in the browser** (`browser-store.js`, an IndexedDB `gridline-editor`: `<slug>.glmap`, `<slug>.glproject`, and
  `.kept`, the work since the last save, written 0.7 s after each edit - a closed page takes its worker with it, with no time
  left to write - and gone on with the next time). A browser may clear what a page keeps (Safari after a week without a
  visit): `Download` gives a `.glproject`, `Open a file` takes one or a `.glmap` back, this editor's own files too.
- **Each browser rounds its own way** (CLAUDE.md, "The map is the server's"), so a project is believed there when its map
  comes out `alike` (numbers within 1e-9), not only to the byte. That's between browsers; a server plays the finished map it's
  sent, as it plays any saved one. A project in a file of its own says where its vehicles stand (`stood`), as opening one
  beside its saved map learns from the map.
- **Its files are served apart** (`STATIC_APART` in `server/static-files.js`, `apart` in `fieldkit/server/static.js`): under
  `/@<build>/`, found by following the imports from the entries, in neither the page's import map nor the service worker's
  list, so only who opens the editor downloads them (~360 KB, and 0.5-0.7 MB for a server's map). **So nothing it imports
  may import a `node:` module** (`test/browser-editor.test.js`, `test/server.test.js`), and files there import each other by
  relative address; `client.js`, `view.js` and `thumbs.js` take the page's own modules by their absolute ones.

## Maps on the server, and in a match

**Play in a match** saves the map (in the browser, under its name), sends it to the server and makes a private match on it
(`/#make=<level key>`, `MAKE_ON_LOAD` in `public/js/main.js`): friends join with the code. **Save to server** only sends it,
so it can be opened from another device under *Yours on this server*. `public/js/own-maps.js` asks, `server/own-maps.js` answers.

- **Whose it is:** every request is signed with the player's profile, as a join is (`GET /api/maps/challenge`, then
  `POST /api/maps?do=list|save|open|remove`). A map's level key is `map:<slug>~<mark>`; the mark is the owner's, random, kept
  in their profile record here, and goes along to a new code. Only the owner lists, opens, replaces or deletes one.
- **What's sent:** the finished map and the project (~0.6-0.8 MB gzipped). The server looks the map over in a thread of its
  own with a limit on its time and memory (`server/own-maps-worker.js`): the saved maps' check (`server/mapcheck.js`, a closed
  schema), then five seconds of play with bots, the scenery past its edge and, at 600 m, both strike bases: ~0.4-0.9 s and
  ~120 MB on an M1 Pro. The project is only kept, for its owner. (Building the map again from the project on the server was
  tried: 4-6 s and 200-300 MB each, for the same check at the end.)
- **Where:** `maps/` in the profiles' folder (`PROFILES_DIR`), so on the volume that has to last anyway. 12 maps a player,
  300 in all (`OWN_MAPS`; 0 turns it off; ~2.5 MB each on disk), 20 new ones a day from one address. Without profiles there are none.
- **Until it's shared, private matches alone** play it, chosen by the owner alone (somebody else who comes to command the match
  keeps the map it has); chosen in a public match lobby, the match turns private. **Rounds on one count toward no level,
  record or leaderboard**, shared or not, and it's in no random draw.
- **Shared** (the tick in the Map drawer; `do=share`): in everybody's list on this server when they make a match, public ones
  too, under *Made by players* with the callsign (`GET /api/maps/shared`). What's shared is the server's copy: saved to the
  server again, everybody plays the new one from the next match made on it. The project stays the owner's.
- **Taken down:** the web commander's **Maps** tab (`m`) lists every map here - look at it (a private match on it, watched
  there), take down / allow it again, stop a player sharing any, delete for good - and both commanders take `playermaps`,
  `takedown <name>` and `allowmap <name>`. Taken down it's off the list, the matches others play on it end, and its owner can
  play it privately but not share it. Kept in `about.json` beside the maps.
- **Tried again and again:** a match its maker made earlier ends as they make the next if everybody has left it; one friends
  still play goes on beside it.

## Not done

- When a map's own road is moved off its line, its old graded ground stays (the ground before grading isn't in the
  map; smooth or restore it by hand).
- Moving cable cars and pistes (they can be taken away).
- Picking a painted tree or prop on its own (the eraser takes them away).
- Placing new cable cars and jetties (a jetty needs a shore to be built on; turning a catalogue landmark).
- Copying a house that was turned off the grid (a frame of its own) in the base.
