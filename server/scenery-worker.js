// Works out where a map's scenery past the edge stands (shared/placement.js) off the game loop's thread, from the map's own file: 30-75 ms,
// which every player's device had spent at each change of map (MapFiles.scenery)
import { parentPort, workerData } from 'node:worker_threads';
import { liveMap } from '../shared/map.js';
import { decodeMap, encodeMap } from '../shared/mapfile.js';
import { placeScenery } from '../shared/placement.js';

const bytes = encodeMap(placeScenery(liveMap(decodeMap(workerData.bytes))));
const own = bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength ? bytes : bytes.slice();
parentPort.postMessage(own, [own.buffer]);
