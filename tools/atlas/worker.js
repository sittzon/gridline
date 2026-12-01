// A seed atlas worker: renders the levels it's sent, one at a time (tools/atlas/server.js runs a few side by side).
import { parentPort } from 'node:worker_threads';
import { renderLevel } from './render.js';

parentPort.on('message', ({ key, stamp }) => {
  try {
    const { png, stats } = renderLevel(key, stamp);
    parentPort.postMessage({ key, png, stats });
  } catch (e) {
    parentPort.postMessage({ key, error: String(e?.stack || e).split('\n').slice(0, 4).join(' | ') });
  }
});
