// Builds a level's map off the game loop's thread (MapFiles.prebuild): the generator takes 200-600 ms, which on the
// loop would stall every client at a round change. Same engine as the server, so the same bytes as building it there.
import { parentPort, workerData } from 'node:worker_threads';
import { generateMap } from '../shared/mapgen.js';
import { encodeMap } from '../shared/mapfile.js';
import { levelDefinition } from '../shared/levels.js';
import { strikeLayout } from '../shared/gen/base.js';

const data = generateMap(levelDefinition(workerData.key));
if (workerData.strike != null) strikeLayout(data, workerData.strike);   // (a strike round's map: the defenders' base laid out)
const bytes = encodeMap(data);
const own = bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength ? bytes : bytes.slice();
parentPort.postMessage(own, [own.buffer]);
