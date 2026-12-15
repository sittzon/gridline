// The saved maps this server plays (maps/<slug>.glmap, level key map:<slug>): those its rotation names, read and
// checked (mapcheck.js) before it listens and kept as bytes; a bad one stops the start, as an unknown level does. Any
// other in the directory is read and checked when the commander's map command asks for it (readSavedMap), afresh
// each time, so a map just saved again in the editor is the one that's played.
import { readFileSync, statSync, readdirSync } from 'node:fs';
import { Worker } from 'node:worker_threads';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeMap, encodeMap } from '../shared/mapfile.js';
import { buildSkirt } from '../shared/skirt.js';
import { parseLevelKey, isSavedMap, savedMapName } from '../shared/levels.js';
import { checkMap } from './mapcheck.js';

export const MAPS_DIR = fileURLToPath(new URL('../maps', import.meta.url));
export const MAX_FILE = 12 * 1024 * 1024;   // stock maps are at most 1.7 MB
export const mapFileOf = (key, dir = MAPS_DIR) => join(dir, `${key.slice(4)}.glmap`);   // key: parseLevelKey's, so [a-z0-9-]

// keys: the rotation's, any kind. Map of key -> { key, name, seed, biome, respawn, tickets, bots, bytes }
export function loadSavedMaps(keys, { dir = MAPS_DIR, log = console.log } = {}) {
  const out = new Map();
  for (const key of new Set(keys.map(parseLevelKey).filter(isSavedMap))) out.set(key, readSavedMap(key, { dir, log }));
  return out;
}

// one saved map, read and checked now: { key, name, seed, biome, size, respawn, tickets, bots, bytes, hash }, or an Error saying why not
export function readSavedMap(key, { dir = MAPS_DIR, log = console.log } = {}) {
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
  const D = decodeMap(bytes), { name, seed, biome, saved } = D;
  // the land beyond the square, worked out from the map's edge as it is now (shared/skirt.js): a file from before
  // the skirt gets one, and every file has its own redone, so it always meets the ground the file has. The bytes
  // played and served are the map with it
  D.skirt = buildSkirt(D);
  bytes = encodeMap(D);
  log(`[maps] ${key} (${name}, ${biome}) checked in ${Math.round(performance.now() - t)} ms`);
  return { key, name, seed, biome, size: D.size ?? 400, respawn: saved.respawn ?? undefined, tickets: saved.tickets, bots: saved.bots, strike: saved.strike, bytes, hash: createHash('sha256').update(bytes).digest('hex').slice(0, 24) };
}

// readSavedMap in a worker thread (library-worker.js), for a server that is playing: resolves to the same object, with
// `stamp` (the file's size and time: a later read can tell the file hasn't changed), or rejects with why not
export function readSavedMapOffThread(key, { dir = MAPS_DIR } = {}) {
  let stamp = '';
  try { const st = statSync(mapFileOf(key, dir)); stamp = `${st.size}:${st.mtimeMs}`; } catch { /* the worker says why */ }
  return new Promise((resolve, reject) => {
    let w;
    try { w = new Worker(new URL('./library-worker.js', import.meta.url), { workerData: { key, dir } }); } catch (e) { reject(e); return; }
    w.once('message', (r) => (r.ok ? resolve({ ...r.m, stamp }) : reject(new Error(r.error))));
    w.once('error', reject);
    w.once('exit', (code) => { if (code) reject(new Error(`${key}: the map check stopped (${code})`)); });
  });
}
// the file's stamp now (size and time), to see whether a map read before is still the file
export function savedMapStamp(key, dir = MAPS_DIR) {
  try { const st = statSync(mapFileOf(key, dir)); return `${st.size}:${st.mtimeMs}`; } catch { return null; }
}

// the saved maps in the directory, by name only (each is checked when it's chosen)
export function savedMapsIn(dir = MAPS_DIR) {
  try {
    return readdirSync(dir).filter((f) => f.endsWith('.glmap') && isSavedMap(`map:${f.slice(0, -6)}`)).sort().map((f) => ({ key: `map:${f.slice(0, -6)}`, name: savedMapName(`map:${f.slice(0, -6)}`) }));
  } catch { return []; }
}
