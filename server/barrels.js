// The red barrels alight (shared/barrels.js): which boxes are fuel drums, and those burning with when they go up and who
// lit them. The game tells the clients (E.IGNITE) and does the blast.
import { TICK_RATE } from '../shared/constants.js';
import { BARREL, isFuel } from '../shared/barrels.js';

export class Barrels {
  constructor(map) { this.reset(map); }
  reset(map) {
    this.map = map;
    this.fuel = new Map();      // box id -> its prop
    for (const p of map.props || []) if (p.boxId >= 0 && isFuel(p)) this.fuel.set(p.boxId, p);
    this.burning = new Map();   // box id -> { id, x, y, z, at: the tick it goes up, by: a player's id }
  }
  // Set barrel `id` alight, or (a blast on one already burning) bring its end nearer. -> its burn, or null if nothing changed
  light(id, tick, by, blast = false) {
    const p = this.fuel.get(id);
    if (!p || !this.map.alive[id]) return null;
    const [a, b] = blast ? BARREL.fuseBlast : BARREL.fuse;
    const at = tick + Math.round((a + Math.random() * (b - a)) * TICK_RATE), was = this.burning.get(id);
    if (was) {
      if (!blast || at >= was.at) return null;
      was.at = at;
      return was;
    }
    const q = { id, x: p.x, y: p.y, z: p.z, at, by };
    this.burning.set(id, q);
    return q;
  }
  // those whose time has come (or knocked over while burning), taken off the list
  due(tick) {
    const out = [];
    for (const q of this.burning.values()) if (tick >= q.at || !this.map.alive[q.id]) { out.push(q); this.burning.delete(q.id); }
    return out;
  }
  nearest(x, z, r) {
    let best = null, bd = r;
    for (const q of this.burning.values()) { const d = Math.hypot(q.x - x, q.z - z); if (d < bd) { bd = d; best = q; } }
    return best;
  }
  heatAt(x, y, z) {
    const q = this.nearest(x, z, BARREL.burn.reach);
    return q && Math.abs(y - q.y) < 1.5 ? BARREL.burn.heat : 0;
  }
}
