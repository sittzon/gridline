// Per-entity interpolation for snapshots with interest management (fieldkit/server/interest.js): far entities are
// refreshed only every few snapshots, so each entity is interpolated between its own samples rather than between
// neighbouring snapshots. Each record carries a stamp, the tick its content last changed; a held record (repeated
// from an older snapshot) or one that didn't change carries an old stamp and adds nothing (the entity is drawn where
// it last was).
//
//   on a snapshot:  for each entity record: tracks.push(id, sampleTick(snapTick, stamp), state)
//   each frame:     const [a, b, t] = tracks.sample(id, renderTick)
//
// An entity refreshed every n snapshots is drawn (n - 1) snapshot intervals further back, so its next sample is there
// before it is needed (smooth, a little older); the extra delay eases in and out as its rate changes.
// the full tick of a stamp (its low byte), given the tick of the snapshot that carried it (the same or later)
export const sampleTick = (snapTick, low) => snapTick - ((snapTick - low) & 255);

export class EntityTracks {
  // snapshotEvery: ticks between snapshots; keep: samples kept per entity; ease: extra delay change per call (ticks)
  constructor({ snapshotEvery, keep = 6, ease = 0.25 }) { this.every = snapshotEvery; this.keep = keep; this.ease = ease; this.map = new Map(); }
  // tick: the sample's (its stamp's). Returns true if it was new.
  push(id, tick, state) {
    let tr = this.map.get(id);
    if (!tr) { tr = { s: [], extra: 0 }; this.map.set(id, tr); }
    const s = tr.s;
    if (s.length && tick <= s[s.length - 1].tick) return false;   // held, unchanged or late: nothing new
    s.push({ tick, state });
    if (s.length > this.keep) s.shift();
    return true;
  }
  has(id) { return this.map.has(id); }
  delete(id) { this.map.delete(id); }
  // drop the entities not in `ids` (a Set or Map of the ids still present)
  retain(ids) { for (const id of this.map.keys()) if (!ids.has(id)) this.map.delete(id); }
  // [stateA, stateB, t] round renderTick (less the entity's extra delay), held at the ends; null if never seen
  sample(id, renderTick) {
    const tr = this.map.get(id);
    if (!tr || !tr.s.length) return null;
    const s = tr.s, n = s.length;
    const period = n > 1 ? s[n - 1].tick - s[n - 2].tick : this.every;
    // a slow rate tier (every 2nd, 3rd snapshot) earns an extra delay; a longer gap is an entity that stood still,
    // which needs none
    const want = period > this.every && period <= this.every * 4 ? period - this.every : 0;
    tr.extra += Math.max(-this.ease, Math.min(this.ease, want - tr.extra));
    const rt = renderTick - tr.extra;
    if (rt <= s[0].tick) return [s[0].state, s[0].state, 0];
    for (let i = n - 1; i >= 0; i--) {
      if (s[i].tick <= rt) {
        const b = s[i + 1];
        return b ? [s[i].state, b.state, (rt - s[i].tick) / (b.tick - s[i].tick)] : [s[i].state, s[i].state, 0];
      }
    }
    return [s[0].state, s[0].state, 0];
  }
}
