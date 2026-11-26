// Reads and checks one saved map off the game loop's thread (library.js readSavedMapOffThread): the check takes ~100+ ms,
// which on the loop would stall every match the server runs whenever a player makes a match on a saved map.
import { parentPort, workerData } from 'node:worker_threads';
import { readSavedMap } from './library.js';

try {
  const m = readSavedMap(workerData.key, { dir: workerData.dir, log: () => {} });
  parentPort.postMessage({ ok: true, m }, [m.bytes.buffer]);
} catch (e) { parentPort.postMessage({ ok: false, error: e.message }); }
