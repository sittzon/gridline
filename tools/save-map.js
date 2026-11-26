#!/usr/bin/env node
// Saves a level as a map file: the map this Node builds of it, frozen. From then on it's that map, whatever the
// generator becomes, until it's saved again.
//
//   npm run save-map -- <level> <slug> [--force] [--dir maps]
//     level: a seed or seed@biome       slug: a-z, 0-9 and dashes; the name follows it
//   e.g. npm run save-map -- 18 south-gate   ->  maps/south-gate.glmap, played with LEVELS=map:south-gate
import { writeFileSync, renameSync, linkSync, unlinkSync, mkdirSync } from 'node:fs';
import { generateMap } from '../shared/map.js';
import { encodeMap, decodeMap } from '../shared/mapfile.js';
import { SAVED_VERSION, parseLevelKey, levelDefinition, isSavedMap, savedMapName } from '../shared/levels.js';
import { checkMap } from '../server/mapcheck.js';
import { MAPS_DIR, mapFileOf } from '../server/library.js';

// respawn: the wrecked vehicles' return rule to save with it (levels.js's form; a hand-crafted level's own otherwise)
export function saveLevel(level, slug, { respawn } = {}) {
  const from = parseLevelKey(level), key = parseLevelKey(`map:${slug}`);
  if (from === null || isSavedMap(from)) throw new Error(`"${level}" is not a seed, seed@biome or hand-crafted level`);
  if (!isSavedMap(key) || key !== `map:${slug}`) throw new Error(`"${slug}" is not a slug: 1-40 of a-z, 0-9 and dashes between them`);
  const layout = levelDefinition(from), data = generateMap(layout);
  data.level = key; data.name = savedMapName(key);
  const rule = respawn ?? layout.respawn;
  data.saved = { version: SAVED_VERSION, respawn: rule ? structuredClone(rule) : null };
  const bytes = encodeMap(data), wrong = checkMap(() => decodeMap(bytes), key);
  if (wrong) throw new Error(`that map can't be saved: ${wrong}`);
  return { key, name: data.name, biome: data.biome, bytes };
}

if (import.meta.main ?? process.argv[1]?.endsWith('save-map.js')) {
  const args = process.argv.slice(2), f = args.indexOf('--force'), force = f >= 0;
  if (force) args.splice(f, 1);
  const d = args.indexOf('--dir'), dir = d < 0 ? MAPS_DIR : args.splice(d, 2)[1];
  if (args.length !== 2 || !dir || [dir, ...args].some((a) => a.startsWith('--'))) { console.error('usage: npm run save-map -- <level> <slug> [--force] [--dir maps]'); process.exit(2); }
  try {
    const { key, name, biome, bytes } = saveLevel(...args), file = mapFileOf(key, dir), tmp = `${file}.${process.pid}.tmp`;
    mkdirSync(dir, { recursive: true });
    writeFileSync(tmp, bytes, { flag: 'wx' });
    try {
      if (force) renameSync(tmp, file);
      else { linkSync(tmp, file); unlinkSync(tmp); }   // whole or not at all, and never over one that's there
    } catch (e) {
      unlinkSync(tmp);
      throw e.code === 'EEXIST' ? new Error(`${file} is already there (--force replaces it)`) : e;
    }
    console.log(`saved ${file} (${name}, ${biome}, ${(bytes.length / 1048576).toFixed(1)} MB)\nplay it: LEVELS=${key} npm start`);
  } catch (e) { console.error(`save-map: ${e.message}`); process.exit(1); }
}
