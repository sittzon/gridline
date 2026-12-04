// The war past the edge follows the battle (MOMENTUM): the side ahead on tickets presses harder - its guns, ships and
// fighters go more often - the side behind holds back, and fires burn on behind its lines. Scenery only: each client
// works it out from the tickets the snapshots carry, so every client sees about the same; a salvo or sortie, once
// decided, stays decided (the client keeps it: a shell in the air still lands if the score turns meanwhile).

// even: how often a side fires with the score level (a share of its salvos and sorties); gain: how much a lead of the
// whole start count adds (or a deficit takes away); min: the least (a side all but beaten still fires now and then);
// full: the lead (a share of the start tickets) at which a side fires every time; burn: how much more the fires behind
// a side's lines burn at its worst (k times more smoke and flame)
export const MOMENTUM = { even: 0.7, gain: 1.2, min: 0.25, full: 0.25, burn: 1.5 };

// team's lead: (its tickets - the enemy's) / the start count, -1..1 (0 with no score yet)
export function lead(tickets, start, team) {
  if (!tickets || !start) return 0;
  const a = tickets[team] ?? start, b = tickets[1 - team] ?? start;
  return Math.max(-1, Math.min(1, (a - b) / start));
}

// the share of its salvos and sorties a side with that lead goes on
export function pressRate(l) {
  const M = MOMENTUM;
  if (l >= M.full) return 1;
  return Math.max(M.min, Math.min(1, M.even + M.gain * l));
}

// how much harder the fires behind a side's lines burn (1 level or ahead, up to 1 + burn far behind)
export function burnRate(l) { return 1 + MOMENTUM.burn * Math.min(1, Math.max(0, -l) / 0.5); }

// whether a side goes on salvo / sortie n (kind: which piece, a small number) at that rate: a draw from the seed, the
// same on every client at the same rate
export function goes(seed, kind, team, n, rate) {
  if (rate >= 1) return true;
  const v = Math.sin(seed * 12.9898 + kind * 78.233 + team * 37.719 + n * 4.581) * 43758.5453;
  return v - Math.floor(v) < rate;
}
