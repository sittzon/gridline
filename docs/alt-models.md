# Alternate soldier models

Trying a different model for a class (rifleman, medic, engineer, or a Kessar `_k` make) beside the built ones, switched
on and off in the game: **Settings > Graphics > Alternate soldier models (testing)**, `gl.altModels`, off by default,
the client's alone (cosmetic, nothing on the wire). Started 2026-12-16 with a Tripo-generated "modern rifleman" GLB.

## How it fits together

- **The pack:** `public/models/alt/` - its own `characters.json` / `.bin` (manifest `alt: true`, each class with
  `base`: the class it stands in for) and `<class>_{albedo,normal}[_1k].webp`. A full character build
  (`build_characters.py`, `build-characters.js`) never touches it, and the main `characters.*` keep the built classes
  as the default.
- **Client:** `useAltModels()` in `main.js` fetches the pack the first time the switch is on
  (`loadCharacters('/models/alt/', null, { over: CHARS })`: each alternate takes its base class's clips, own tracks,
  paces and first-person arms), installs it as classes named `alt:<class>` (`renderer.addCharacters`), and `classDef`
  hands them out while `settings.altModels` holds; toggling clears `classDefs`, and a soldier's change of class makes a
  fresh pose (`st.def`). An alternate of a Vael class stands in for the Kessar one too until there's an `alt` of the
  `_k` make.
- **Skeleton:** an alternate is skinned to its base class's own skeleton (same bones, same rest pose), so every clip
  plays on it unchanged. Its scale comes from its height, so fit the mesh to the base class's height (step 1 does).

## Adding (or replacing) a model

Sources live in the gitignored `tools/blender/cache/alt/`: `<class>.blend` (the rigged full-detail mesh, an object
marked `lod0_of = <class>` with an Armature modifier) and `<class>_albedo.png` / `<class>_normal.png` (rg the
tangent-space normal, b roughness). Only the built pack is committed.

1. **Rig the GLB** (an unrigged T-pose mesh: one material, base colour, normal and metal-roughness maps, as Tripo
   exports it). `glb_to_class.py` scales it to the base class's height, lines it up on the shins, welds the vertices
   the export split at UV seams (split, the smooth normals broke along every seam), poses the rig's arms into the
   GLB's T, copies skin weights from the posed old body (nearest surface), and un-skins it back into the rig's rest
   pose. It needs the class's kept full-detail mesh from the character build, `tools/blender/cache/chars/<class>.blend`
   (in a worktree the cache may only be in the main checkout's `tools/blender/cache/chars/`: read it from there, or
   copy it into scratch; never overwrite it).
   ```bash
   blender -b --python tools/blender/glb_to_class.py -- <cache/chars/<class>.blend> <model.glb> tools/blender/cache/alt/<class>.blend <tex dir> <class>
   cp <tex dir>/albedo.png tools/blender/cache/alt/<class>_albedo.png
   cp <tex dir>/normal.png tools/blender/cache/alt/<class>_normal.png
   ```
   Check: it prints `WEIGHTS n verts; k over 6 cm from the old body` - k should be a few hundred at most (thousands:
   the alignment is off). Look at it bent (knee, elbow, spine, head) before going on.
2. **Repaint the head if its texture doesn't fit the sculpt** (generated models often paint the face, hairline and
   ears where the mesh doesn't have them). `glb_head_paint.py` bakes ambient occlusion, paints skin and hair by a
   hairline measured round the head, solid black eyes and brows where the face is, and flattens the head's normal map
   (baked for the unwelded mesh, it faceted the welded one). **Its numbers (`HEAD`, `HAIRLINE`, `FACE`, `EAR`,
   `NECK`) are measured for the modern rifleman only**: for a new model, measure its face from the bare mesh (a front
   and side render with a centimetre grid; the centre-line profile for the brow ridge, eyes, nose, lips) and set them
   again.
   ```bash
   blender -b --python tools/blender/glb_head_paint.py -- tools/blender/cache/alt/<class>.blend <tex dir>/albedo.png tools/blender/cache/alt/<class>_albedo.png <tex dir>/normal.png tools/blender/cache/alt/<class>_normal.png
   ```
   The user's verdict on the rifleman: the repainted hair is better; whites, irises and a painted mouth looked awful -
   the eyes stay small and solid black, no mouth.
3. **Build the pack** (every alternate in the cache folder; ones in the pack but not in the cache are kept as they
   are; `--only` to build some):
   ```bash
   blender -b --python tools/blender/build_alt.py -- public/models/alt [--only rifleman]
   ```
4. **Look at it:** in the model lab the built classes show (`#char:rifleman`); in the game tick the switch, or pose a
   soldier with `BF.debugSoldiers` (`{ id, x, y, z, yaw, cls, team, weapon: 0, alive: true }`, through `classDef`).
   The browser caches `/models/` files: after rebuilding, `fetch(url, { cache: 'reload' })` each changed file and
   reload, or the page shows the old maps.
   A production server (`npm start` without `DEV=1`) lists its static files when it starts: one running from before
   the pack (or a new file in it) existed answers 404 for it - restart it. The note under the switch (`altNote` in
   `main.js`) says which classes have an alternate, or why there's none; only those classes change, and your own
   soldier is seen in first person (its arms stay the base class's).

## Known limits

- One plain material (`mid` 3, matte): no team camouflage, no skin or face shading (marking skin as skin would turn on
  the face effects that expect the built head's eyeballs).
- The rifleman's head is ~3k triangles; the game's shadows facet it on the cheeks and temples. A denser head would
  fix it.
- First person keeps the base class's arms.
- `build_characters.py --stage lods` once hung in its gait-pace step at 0% CPU (after writing everything); the paces
  were already in the manifest.
