# Level editor

    npm run editor [-- <level>]      # then open the link it prints; level: a seed, seed@biome, east-glen, map:<slug>

A 3D editor for a map: its gameplay points (flags, the two HQs, vehicle spawns) and everything on it as objects (houses moved, turned and placed from a catalogue; anything taken away). It runs on this machine only
(127.0.0.1, `PORT` default 8092, a key per launch in the link's `#`), writes only `maps/<slug>.glmap` and
`.glproject` (`MAPS_DIR` moves them), and is no part of the game server: the Docker image doesn't have it.
From another machine: `ssh -L 8092:127.0.0.1:8092 that-host`.

- **What you see is the game.** This process plays an empty battle on the map being edited, and the page is the game's
  own client watching it, as its title screen does. After each edit it is sent the new map as at a new round. The
  editor only adds its panel, labels and handles.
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
| Catalogue house | cottage, town house, three storeys, house with annex, shop, hall, barn, ruin: built alone by the generator and lifted out (`houses.js`) |
| Small things | trees, bushes, props, lamps, sandbags, wire, crate stacks and landmarks move freely (0.25 m steps) and settle on the ground where they land; those with box colliders turn by quarter turns (`things.js`) |
| Oil field, fort, radar station, jetty | move in whole 2.5 m cells, taking the ground they stand on with them, copied cell for cell and blended in over 6 m; the land they leave stays as it was. The oil field's export pipeline makes it up to 190 m long, so it fits in few places |
| Masts, fields | a mast moves (built again where it's put: its feet on the ground there, its eight fall paths draped over the ground they'd land on, the same boxes; `mastAt` in `things.js`); a field moves and turns to any angle about its middle (its rectangle is data; the ground under it stays as it is) |
| Cable cars, pistes | stay where they are (a cable car's pylon clearances were worked out over the land round it); they can be taken away |
| Ground | brushes: raise, lower (below 0 is water: the sea is one plane), smooth, flatten, restore (back to the base's ground). What stands holds the ground under it (bridges too); a brush over a road reshapes the road with it; trees and scatter follow the ground (`brush.js`, `roads.js`). The page draws a stroke into its own copy of the map as it goes (the same `brush.js`), so nothing waits for the server; holding the button still keeps dabbing there (after 0.25 s, ten a second at a fifth of the strength); let go and the stroke goes to the server as one step for undo, whose map then replaces the page's copy (what it hasn't got yet is drawn again on top). Flatten levels the whole hold to the height where it went down (a stroke's `level`) |
| Road | click its points, Enter: a Catmull-Rom line through them, graded like the generator's (13%), bridged where it crosses water (the generator's bridge builder, rewritten over map data), joined to a road it starts or ends on (that road is split there) or to a flag whose square it reaches. Its points drag; the map's own roads can be taken away (their bridges with them), or edited by their points too (picked, they show points fitted to their line; the first drag takes the road away and draws it again as a new road through them, its ends kept on their junctions or flags; what the old line ran past doesn't count as in its way; not the alpine gorge's tracks, nor a bridge over dry ground). A flag left without a road is joined to the nearest |
| Street | the town's paving (`map.town.streets`), listed with the roads as `town:i`: picked anywhere on it, taken away, or reshaped by points fitted to its line (the first drag lays it again as a new street, `street:n`; the square's round patches can only be taken away). New street: click its points inside the town, Enter; a paved lane of the width set beside the button, not a road (bots don't route along streets; a road drawn into town is paved where it's inside it, so use a road for a street vehicles should take). Edits `unpave` and `streets` |
| Container, car wreck, sandbags | turn to any angle like a house (the white knob: 15 degrees, Shift 1; R a quarter turn), in whole degrees (`at.deg`, `free` in `objects.js`). A quarter turn stays a plain turn; anything between gives a container's or wreck's box a frame of its own (`things.js`, `shared/frames.js`), which `moveBox` carries when a blast shoves it; a sandbag wall's arc turns and its segment boxes are worked out round it again (`bagsAt`) |
| In a road's way | laying or reshaping a road or street moves small things out of its way in the same edit (`clearWay` in `model.js`): crates, barrels, lamp posts, sandbags, car wrecks, hedgehogs - anything but a house up to 8 m a side - are pushed square off the line until clear (ordinary moves, `edits.at`, so they can be dragged on), or taken away when there's no room within 8 m; a fence gets a gap (its pieces the road crosses go). Trees, bushes and scatter are cleared as before. Houses, the fort, the oil field, masts and cable cars still refuse it, by name |
| Bot path | a road nobody sees (`road.path`): bots route along it, nothing is drawn or graded |
| Test with bots | a 3-minute battle of 16 bots on the map as it is, in a worker thread (a second or two): where they got stuck, which flags they took, which bridges were driven over (`trial.js`). Show the bots' routes draws each HQ's way to each flag |
| Trees, bushes, props | put down one at a time, scattered with a brush (seeded by the stroke: the same stroke gives the same trees), or erased (one kind, or every kind). Each is the generator's own: a tree's trunk collider as it makes one, a prop copied from one it placed, collider and all (`paint.js`). Painted things are erased with the eraser, not picked |
| Several at once | Shift-click picks several objects; Del takes them all away and a drag moves them all, as one step for undo (`batch`) |
| Any object | taken away whole (Del) and put back by undo: houses, trees, bushes, props, lamps, sandbags, wire, fields, masts, jetties, crate stacks and landmarks, the oil field, fort, radar station and each cable car (`objects.js`). What isn't one: flags and HQs with their crates and sandbags, and bridges (roads, phase 5) |

Removed things stay as dead, buried boxes (`map.dormant`) so no other box's id moves (looks hang off ids). Buildings and doors after a removed one keep the look their old place gave them (`b.tiles`, `d.col`).

**The panel:** a rail of tabs down its left edge (keys 1-6: Map, Battle, Buildings, Ground, Roads, Nature), one drawer open at a time, each in a colour from a survey map's legend; placeable things are picture tiles (`thumbs.js`). What's picked has its own card on the right; Keys opens the controls.

**Mouse and keys:** the left button picks, places, paints and drags (Shift-click picks several; drag to move (Shift: finer), the arrows of the handle for one axis, the white knob to turn a vehicle, or a house to any angle - snapping to 15 degrees, Shift: 1 - and smaller things a quarter turn at a time);
right-drag looks, Alt-drag or the middle button orbits; W A S D Q E fly; arrow keys nudge 1 m, R turns 15 degrees,
H sends home, Del removes, F frames; Cmd/Ctrl Z undo (Shift: redo), Cmd/Ctrl S save. Click the overview to jump.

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

- When a map's own road is moved off its line, its old graded ground stays; and a "follow the land"
  mode for new roads (they go straight through their points).
- Moving cable cars and pistes (they can be taken away).
- Picking a painted tree or prop on its own (the eraser takes them away).
- Placing new oil fields, forts, radar stations, cable cars and jetties (the generator's builders for them need its
  whole map; a catalogue of them would be lifted out the way houses are).
- Touch input.
