// "Test with bots": a battle on the map as it is, run as fast as the machine goes in a worker thread (the editor's own
// battle and page keep going), with what the bots did: where they got stuck, which flags they took, and how often a
// vehicle was on each bridge. Stuck: under 1.5 m moved in 2 s, more than 18 m from its goal, not in a vehicle that's
// parked, not under fire (as docs/map-editor-plan.md measured the stock maps).
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';

export function trial(bytes, key, { seconds = 150, bots = 16 } = {}) {
  return new Promise((resolve, reject) => {
    const w = new Worker(fileURLToPath(import.meta.url), { workerData: { bytes, key, seconds, bots } });
    w.once('message', resolve); w.once('error', reject);
    w.once('exit', (code) => { if (code) reject(new Error(`the trial stopped (${code})`)); });
  });
}

if (!isMainThread) {
  const { Game } = await import('../../server/game.js');
  const { decodeMap } = await import('../../shared/mapfile.js');
  const { TICK_RATE } = await import('../../shared/constants.js');
  const { bytes, key, seconds, bots } = workerData, D = decodeMap(bytes);
  // the same battle each time
  let a = 20250601;
  Math.random = () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const game = new Game({ levels: [key], savedMaps: new Map([[key, { key, name: D.name, seed: D.seed, biome: D.biome, bytes }]]), bots, botFill: false, weather: 'clear', log: () => {} });
  const was = new Map(), stuck = [], onBridge = game.map.bridges.map(() => 0), deckOf = new Map();
  game.map.bridges.forEach((br, i) => { for (const id of br.deck) deckOf.set(id, i); });
  let samples = 0, moving = 0;
  const owners = new Set();
  for (let t = 1; t <= seconds * TICK_RATE; t++) {
    game.update();
    if (t % 30 === 0) for (const v of game.vehicles) {   // a vehicle with someone aboard, on a deck
      if (!v.alive || !v.occ?.some((o) => o >= 0)) continue;
      for (const b of game.map.queryBoxes(v.x - 0.5, v.y - 1.2, v.z - 0.5, v.x + 0.5, v.y + 0.2, v.z + 0.5, [])) if (deckOf.has(b.id)) { onBridge[deckOf.get(b.id)]++; break; }
    }
    if (t % (2 * TICK_RATE)) continue;
    for (const p of game.players.values()) {
      if (!p.bot || !p.alive) { was.delete(p.id); continue; }
      const brain = p.bot;
      const s = p.s, before = was.get(p.id);
      was.set(p.id, [s.x, s.z]);
      if (!before) continue;
      samples++;
      const goal = brain.goal, far = !goal || Math.hypot(goal[0] - s.x, goal[1] - s.z) > 18;
      const underFire = game.tick - p.lastDamageTick < 2 * TICK_RATE, target = !!brain.target;
      if (Math.hypot(s.x - before[0], s.z - before[1]) < 1.5 && far && !underFire && !target) stuck.push([Math.round(s.x), Math.round(s.z)]);
      else moving++;
    }
    game.flags.forEach((f) => { if (f.owner >= 0) owners.add(`${f.owner}:${game.flags.indexOf(f)}`); });
  }
  parentPort.postMessage({
    seconds, bots, stuckShare: samples ? stuck.length / samples : 0, stuck: stuck.slice(0, 400),
    flagsTaken: [0, 1].map((team) => [...owners].filter((o) => o.startsWith(`${team}:`)).length), flags: game.map.flags.length,
    bridges: game.map.bridges.map((br, i) => ({ a: br.a, b: br.b, vehicleSeconds: onBridge[i] / 2 })), tickets: game.tickets,
  });
}
