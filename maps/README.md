# Saved maps

A saved map is a finished map in a file (`<slug>.glmap`): the server plays exactly what's in it and never generates
it again, so it stays as it is when the generator changes.

    npm run save-map -- 18 south-gate                              # a seed, seed@biome or hand-crafted level, as a file
    npm run editor -- 18                                           # or edited in 3D first (tools/editor/README.md)
    LEVELS=map:south-gate,east-glen npm start                      # in the rotation
    MAPS_DIR=/somewhere/else LEVELS=map:south-gate npm start       # files from another directory

- The level key is `map:<slug>`; the name shown follows the slug (`south-gate`: South Gate).
- Maps named in `LEVEL` / `LEVELS` are loaded and checked before the server listens (`server/mapcheck.js`); one that
  fails stops the start, saying what is wrong and where.
- The commander's `map` command plays any map in this directory, by its file name (`map south-gate`, Tab completes;
  `map:south-gate` works too). The file is read and checked then, every time, so a map just saved again in the
  editor is the one played, even if it's the map being played now. One that fails is refused, saying why.
- `<slug>.glproject` beside a map is the level editor's, to edit it again; the game never reads it, and the Docker
  image leaves it out.
- The Docker image copies this directory. Files here are never served as files: clients get the map in play only,
  by content hash, like every other map.
