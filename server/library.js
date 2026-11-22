// The saved maps this server may play (maps/<slug>.glmap, level key map:<slug>): only those its rotation names, read
// and checked (mapcheck.js) before it listens and kept as bytes. A bad one stops the start, as an unknown level
// does, rather than the round it would have been.
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeMap } from '../shared/mapfile.js';
import { parseLevelKey, isSavedMap } from '../shared/levels.js';
import { checkMap } from './mapcheck.js';

export const MAPS_DIR = fileURLToPath(new URL('../maps', import.meta.url));
export const MAX_FILE = 12 * 1024 * 1024;   // stock maps are at most 1.7 MB
export const mapFileOf = (key, dir = MAPS_DIR) => join(dir, `${key.slice(4)}.glmap`);   // key: parseLevelKey's, so [a-z0-9-]

// keys: the rotation's, any kind. Map of key -> { key, name, seed, biome, respawn, bytes }
export function loadSavedMaps(keys, { dir = MAPS_DIR, log = console.log } = {}) {
  const out = new Map();
  for (const key of new Set(keys.map(parseLevelKey).filter(isSavedMap))) {
    const file = mapFileOf(key, dir);
    let bytes;
    try {
      const st = statSync(file);
      if (!st.isFile()) throw new Error('not a file');
      if (st.size > MAX_FILE) throw new Error(`over ${MAX_FILE / 1048576} MB`);
      bytes = new Uint8Array(readFileSync(file));
    } catch (e) { throw new Error(`${key}: can’t read ${file} (${e.code === 'ENOENT' ? 'no such file' : e.message})`); }
    const t = performance.now(), wrong = checkMap(() => decodeMap(bytes), key);
    if (wrong) throw new Error(`${key}: ${file} is not a map it can play: ${wrong}`);
    const { name, seed, biome, saved } = decodeMap(bytes);
    out.set(key, { key, name, seed, biome, respawn: saved.respawn ?? undefined, bytes });
    log(`[maps] ${key} (${name}, ${biome}) checked in ${Math.round(performance.now() - t)} ms`);
  }
  return out;
}
