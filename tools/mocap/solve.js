#!/usr/bin/env node
// node tools/mocap/solve.js <take.json> [--calibrate] [--height 175] [--calib file] [--smooth adaptive|<Hz>] [--synthetic]
//
// Puts a take in 3D (<take>.3d.json beside it) with the saved calibration (tools/mocap/out/calib.json, or --calib).
// --calibrate works the calibration out from this take first and saves it (also when there is none yet).
// It won't write a take in 3D with under 20% of the joints found (a calibration from after the cameras moved) unless --force.
// --synthetic makes a synthetic take (synth.js) to try it on, and says how far off the result is from the truth.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { calibrate, learnLens, lensMemory } from './calib.js';
import { solveTake } from './triangulate.js';
import { synthTake } from './synth.js';

const OUT = join(dirname(fileURLToPath(import.meta.url)), 'out');
const argv = process.argv.slice(2), opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const file = argv.find((a, i) => !a.startsWith('--') && !['--height', '--calib', '--smooth'].includes(argv[i - 1]));
const synthetic = argv.includes('--synthetic');
if (!file && !synthetic) { console.error('usage: node tools/mocap/solve.js <take.json> [--calibrate] [--height 175] [--calib file] [--smooth 8] | --synthetic'); process.exit(1); }

const height = +opt('--height', 175) / 100, calibFile = opt('--calib', join(OUT, 'calib.json'));
const take = synthetic ? synthTake({ height }) : JSON.parse(await readFile(file, 'utf8'));
let calib = null;
if (!argv.includes('--calibrate') && !synthetic) { try { calib = JSON.parse(await readFile(calibFile, 'utf8')); } catch { /* none yet */ } }
if (!calib) {
  const t0 = performance.now();
  let mem = {};
  try { mem = JSON.parse(await readFile(join(OUT, 'lenses.json'), 'utf8')); } catch { /* none yet */ }
  calib = calibrate(take, { height, lenses: synthetic ? null : lensMemory(mem), log: (s) => { if (!/^ {2}bundle/.test(s)) console.log(s); } });
  console.log(`calibrated in ${((performance.now() - t0) / 1000).toFixed(1)} s`);
  if (!synthetic) {
    await mkdir(dirname(calibFile), { recursive: true }); await writeFile(calibFile, JSON.stringify(calib, null, 1)); console.log(`saved ${calibFile}`);
    if (!argv.includes('--calib')) await writeFile(join(OUT, 'lenses.json'), JSON.stringify(learnLens(mem, calib)));   // (the lenses remembered, as the desk does)
  }
}
const sm = opt('--smooth', 'adaptive'), solved = solveTake(take, calib, { smooth: sm === 'adaptive' ? sm : +sm });   // (--smooth <Hz> a fixed cut-off, 0 none)
const found = solved.frames.reduce((a, f) => a + f.joints.filter(Boolean).length, 0) / (solved.frames.length * 33);
console.log(`${solved.frames.length} frames (${(solved.frames.length / solved.rate).toFixed(1)} s), ${Math.round(found * 100)}% of the joints found${solved.skipped.length ? `; left out: ${solved.skipped.join('; ')}` : ''}`);
if (synthetic) {
  for (const [id, c] of Object.entries(calib.cams)) console.log(`  ${id}: f ${c.f.toFixed(1)} px (truth ${take.truth.cams[id].f.toFixed(1)})`);
} else {
  // a calibration that finds almost nothing of the take was made with the cameras elsewhere: the take's own 3D kept
  if (found < 0.2 && !argv.includes('--force')) { console.error('Not written: the calibration hardly fits this take (cameras moved since it was filmed?). --calibrate to work one out from it, --calib <file> for another, --force to write anyway.'); process.exit(2); }
  const out = file.replace(/\.json$/, '') + '.3d.json';
  await writeFile(out, JSON.stringify(solved));
  console.log(`wrote ${out}`);
}
