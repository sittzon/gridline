// Calibrates off the desk page's main thread: { take | synthetic, height } in, { calib, solved } (or { error }) out,
// with { log } lines on the way.
import { calibrate } from './calib.js';
import { solveTake } from './triangulate.js';
import { synthTake } from './synth.js';

onmessage = (e) => {
  const { take, synthetic, height, lenses } = e.data;
  try {
    const t = synthetic ? synthTake({ cams: 3, seconds: 20, seed: 1 + Math.floor(Math.random() * 1000), height }) : take;
    const calib = calibrate(t, { height, lenses: synthetic ? null : lenses, log: (s) => postMessage({ log: s }) });
    postMessage({ log: 'triangulating the take…' });
    const solved = solveTake(t, calib);
    postMessage({ calib, solved, synthetic: !!synthetic });
  } catch (err) {
    postMessage({ error: err.message || String(err) });
  }
};
