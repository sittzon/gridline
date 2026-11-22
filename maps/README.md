# Saved maps

A saved map is a finished map in a file (`<slug>.glmap`): the server plays exactly what's in it and never generates
it again, so it stays as it is when the generator changes.

    npm run save-map -- 18 south-gate                              # a seed, seed@biome or hand-crafted level, as a file
    LEVELS=map:south-gate,east-glen npm start                      # in the rotation
    MAPS_DIR=/somewhere/else LEVELS=map:south-gate npm start       # files from another directory

- The level key is `map:<slug>`; the name shown follows the slug (`south-gate`: South Gate).
- Only maps named in `LEVEL` / `LEVELS` are loaded. Each is checked before the server listens (`server/mapcheck.js`)
  and one that fails stops the start, saying what is wrong and where.
- The commander's `map` command can go to any of the loaded ones.
- The Docker image copies this directory. Files here are never served as files: clients get the map in play only,
  by content hash, like every other map.
