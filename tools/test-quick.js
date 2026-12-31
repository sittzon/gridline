#!/usr/bin/env node
// `npm run test:quick`: the tests that guard the most for their time - about a sixth of `npm test`'s - for the run
// after an ordinary change. `npm test` stays the whole suite: run it before a release, and after work on what the
// quick run leaves out (below).
//
// In: the netcode and prediction (prediction, vehicle, the wire stream's GOLDEN), the map file and the server's map
// handshake, the server and its lobby, the headless battle with bots (sim: soak, fingerprints, generation's rules),
// every vehicle, the classes, squad play and gadgets, strike mode, the armoured train, profiles and the history, the
// boundary guard, and the engine's own tests (fieldkit/test: small).
// Out, with the work that should run them:
//   what map generation makes, biome by biome, and the strike base's layout - the fingerprint test (kept) fails on any
//     change to generation's output: then run npm test;
//   the scenery past the edge (one file a showpiece, each generating a few maps: ~a third of the suite's time) -
//     work on map generation or a showpiece; the editor, model lab, mocap, atlas and sound tools - work on those tools;
//   a few single tests that recheck exhaustively (SKIP: 15-40 s each) - work on the map file, saved maps or the skirt.
// `node tools/test-quick.js --list` prints the files; extra arguments go on to node --test.
import { spawn } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const FILES = [
  // netcode, prediction, the wire
  'prediction', 'vehicle', 'wire', 'maps', 'server', 'lobby', 'rejoin', 'idle', 'savedmaps', 'startup', 'browser-editor', 'placement', 'groundwork',
  // the battle: sim and bots, movement, hits, vehicles
  'sim', 'moves', 'hitbox', 'frames', 'bounds', 'skirt', 'vehicles2', 'sling', 'helicrash', 'heliride', 'bot-rockets', 'botcover', 'tactics', 'wildfire', 'barrels',
  // soldiers and squads
  'classes', 'gadgets', 'squad', 'lookout', 'loadouts', 'medals', 'bonus', 'hold', 'chars-lean', 'charmaps', 'etc2-maps', 'sheets', 'packs',
  // modes and what's being worked on
  'strike', 'train',
  // players, the commanders, the client's pure parts
  'profiles', 'ranks', 'history', 'admin-web', 'telemetry', 'discovery', 'build-info', 'detail', 'quality-steps', 'lights', 'ragdoll', 'momentum', 'instances', 'roomlight', 'beams', 'grass', 'enginevoice', 'drawtest', 'gputest', 'guard', 'masonry', 'outcrops', 'trenches',
].map((f) => `test/${f}.test.js`);

// single tests left out of the quick run (exhaustive rechecks): a test name matching any of these is skipped
const SKIP = [
  'every field of every kind of map refuses',          // savedmaps: ~40 s - every field of every map kind against the schema
  'a saved map is the generated map, with only its',   // savedmaps: ~30 s - a saved map of every biome against its generation
  'map file: every biome round-trips exactly',         // maps: ~30 s - every biome's file decoded and compared bit for bit
  'every biome runs on past its square',               // skirt: ~14 s - every biome's skirt seam
  'map store: a file a match holds survives',          // lobby: ~20 s - several rounds of map changes
  // what map generation makes, biome by biome: the fingerprint test (sim, kept) fails on any change to generation's
  // output, and is the sign to run npm test
  'map generation is deterministic',
  'cable cars: one up to each mast',
  'alpine winter: a valley between mountains',
  'alpine winter: frozen water carries',
  'alpine summer: the winter',
  'levels choose their size',
  'archipelago: islands in open sea',
  'archipelago: every bridge over water',
  'desert: dunes and buttes',
  'desert: a ruined fort',
  'buildings: varied condition',
  'the railway: a graded line along the front',          // train: the line's grading
  // the strike base's layout (shared/gen/base.js): work on the base runs npm test
  'the base is laid out on a finished 600 m map',
  'the bunkers come in three kinds',
];

const engine = readdirSync(path.join(root, 'fieldkit/test')).filter((f) => f.endsWith('.test.js')).map((f) => `fieldkit/test/${f}`);
const files = [...FILES, ...engine];
const extra = process.argv.slice(2).filter((a) => a !== '--list');
if (process.argv.includes('--list')) { console.log(files.join('\n')); process.exit(0); }

const args = ['--test', ...SKIP.map((s) => `--test-skip-pattern=${s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`), ...extra, ...files];
const t0 = Date.now();
const p = spawn(process.execPath, args, { cwd: root, stdio: 'inherit' });
p.on('close', (code) => {
  console.log(`\ntest:quick - ${files.length} files in ${((Date.now() - t0) / 1000).toFixed(0)} s (npm test runs all of them)`);
  process.exit(code ?? 1);
});
