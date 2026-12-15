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

// Each round: its own battle (seeded from the round, so the same trial gives the same rounds), until a side runs out
// of tickets or the time is up. Besides where bots got stuck: each round's tickets and winner (on time: the side with
// more), how long each side held each flag, and where soldiers fell (team, x, z).
if (!isMainThread) {
  const { Game } = await import('../../server/game.js');
  const { decodeMap } = await import('../../shared/mapfile.js');
  const { TICK_RATE } = await import('../../shared/constants.js');
  const { bytes, key, seconds, bots, rounds } = workerData, D = decodeMap(bytes);
  const stuck = [], deaths = [], played = [], onBridge = D.bridges.map(() => 0), hold = D.flags.map(() => [0, 0]), owners = new Set();
  let samples = 0, moving = 0;
  for (let round = 0; round < rounds; round++) {
    let a = 20250601 + round * 7919;
    Math.random = () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const game = new Game({ levels: [key], savedMaps: new Map([[key, { key, name: D.name, seed: D.seed, biome: D.biome, respawn: D.saved?.respawn ?? undefined, tickets: D.saved?.tickets, bots: D.saved?.bots, strike: D.saved?.strike, bytes }]]), bots, botFill: false, weather: 'clear', log: () => {} });
    const kill = game.kill.bind(game);
    game.kill = (victim, ...rest) => { if (victim?.s && deaths.length < 3000) deaths.push([victim.team, Math.round(victim.s.x), Math.round(victim.s.z)]); return kill(victim, ...rest); };
    const was = new Map(), deckOf = new Map();
    game.map.bridges.forEach((br, i) => { for (const id of br.deck) deckOf.set(id, i); });
    let t = 1;
    for (; t <= seconds * TICK_RATE && game.phase === 0; t++) {
      game.update();
      if (t % TICK_RATE === 0) game.flags.forEach((f, i) => { if (f.owner >= 0) { hold[i][f.owner]++; owners.add(`${f.owner}:${i}`); } });
      if (t % 30 === 0) for (const v of game.vehicles) {   // a vehicle with someone aboard, on a deck
        if (!v.alive || !v.occ?.some((o) => o >= 0)) continue;
        for (const b of game.map.queryBoxes(v.x - 0.5, v.y - 1.2, v.z - 0.5, v.x + 0.5, v.y + 0.2, v.z + 0.5, [])) if (deckOf.has(b.id)) { onBridge[deckOf.get(b.id)]++; break; }
      }
      if (t % (2 * TICK_RATE)) continue;
      for (const p of game.players.values()) {
        if (!p.bot || !p.alive) { was.delete(p.id); continue; }
        const brain = p.bot, s = p.s, before = was.get(p.id);
        was.set(p.id, [s.x, s.z]);
        if (!before) continue;
        samples++;
        const goal = brain.goal, far = !goal || Math.hypot(goal[0] - s.x, goal[1] - s.z) > 18;
        const underFire = game.tick - p.lastDamageTick < 2 * TICK_RATE, target = !!brain.target;
        if (Math.hypot(s.x - before[0], s.z - before[1]) < 1.5 && far && !underFire && !target) { if (stuck.length < 2000) stuck.push([Math.round(s.x), Math.round(s.z)]); }
        else moving++;
      }
    }
    const tk = game.tickets.slice();
    played.push({ tickets: tk, seconds: Math.round(t / TICK_RATE), winner: game.phase !== 0 ? game.winner : tk[0] === tk[1] ? -1 : tk[0] > tk[1] ? 0 : 1, ended: game.phase !== 0 });
  }
  parentPort.postMessage({
    seconds, bots, rounds: played, stuckShare: samples ? stuck.length / samples : 0, stuck: stuck.slice(0, 400), deaths,
    flagsTaken: [0, 1].map((team) => [...owners].filter((o) => o.startsWith(`${team}:`)).length), flags: D.flags.length,
    hold: hold.map(([n, s], i) => ({ flag: D.flags[i].name, title: D.flags[i].title ?? '', north: n, south: s })),
    bridges: D.bridges.map((br, i) => ({ a: br.a, b: br.b, vehicleSeconds: onBridge[i] / 2 })), tickets: played.at(-1)?.tickets,
  });
}
