// Looks over one player's map (own-maps.js) in a thread of its own: the check every saved map passes (mapcheck.js: a closed schema, so
// nothing in it that the game doesn't know), then what a match would do with it - a few seconds of play with bots, the scenery placed
// past its edge, both sides' strike bases on a big one - so a map made by hand to pass the check and still break or hang a match does
// it here, where it's stopped from outside. It comes back with its owner's key on it.
import { parentPort, workerData } from 'node:worker_threads';
import { gunzipSync } from 'node:zlib';
import { decodeMap, encodeMap } from '../shared/mapfile.js';
import { TICK_RATE, STRIKE } from '../shared/constants.js';
import { savedMapName } from '../shared/levels.js';
import { liveMap } from '../shared/map.js';
import { placeScenery } from '../shared/placement.js';
import { strikeLayout } from '../shared/gen/base.js';
import { checkMap } from './mapcheck.js';
import { Game } from './game.js';

const PLAYED = { bots: 12, secs: 5 }, { sent, key, most } = workerData;
class Refused extends Error {}
try {
  let bytes, D;
  try { bytes = new Uint8Array(sent[0] === 0x1f && sent[1] === 0x8b ? gunzipSync(sent, { maxOutputLength: most }) : sent); D = decodeMap(bytes); } catch { throw new Refused('it didn’t arrive whole'); }
  if (!D || typeof D !== 'object' || !D.saved) throw new Refused('it isn’t a map');
  D.level = key; D.name = savedMapName(key);
  try { bytes = encodeMap(D); } catch { throw new Refused('it isn’t a map'); }
  const wrong = checkMap(() => decodeMap(bytes), key);
  if (wrong) throw new Refused(`the game couldn’t play it: ${wrong}`);
  const { name, seed, biome, size, saved } = D;
  try {
    const game = new Game({ level: key, savedMaps: new Map([[key, { key, name, seed, biome, size: size ?? 400, respawn: saved.respawn ?? undefined, bytes, hash: 'own' }]]), bots: PLAYED.bots, log() {} });
    for (let i = 0; i < PLAYED.secs * TICK_RATE; i++) game.update();
    placeScenery(liveMap(decodeMap(bytes)));
    if ((size ?? 400) >= STRIKE.size) for (const team of [0, 1]) strikeLayout(decodeMap(bytes), team);
  } catch { throw new Refused('the game couldn’t play it'); }
  parentPort.postMessage({ ok: true, map: bytes, name, about: { biome, size: size ?? 400, flags: D.flags.length } });
} catch (e) { parentPort.postMessage({ ok: false, error: e instanceof Refused ? e.message : 'the server couldn’t check it' }); }
