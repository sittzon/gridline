// "Test with bots": a battle on the map as it is, run as fast as the machine goes in a worker thread (the editor's own
// battle and page keep going), with what the bots did: where they got stuck, which flags they took, and how often a
// vehicle was on each bridge. Stuck: under 1.5 m moved in 2 s, more than 18 m from its goal, not in a vehicle that's
// parked, not under fire (as docs/map-editor-plan.md measured the stock maps).
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';

export function trial(bytes, key, { seconds = 150, bots = 16, rounds = 1 } = {}) {
  return new Promise((resolve, reject) => {
    const w = new Worker(fileURLToPath(import.meta.url), { workerData: { bytes, key, seconds, bots, rounds } });
    w.once('message', resolve); w.once('error', reject);
    w.once('exit', (code) => { if (code) reject(new Error(`the trial stopped (${code})`)); });
  });
}

if (!isMainThread) (await import('./trial-run.js').then((m) => parentPort.postMessage(m.runTrial(workerData))));
