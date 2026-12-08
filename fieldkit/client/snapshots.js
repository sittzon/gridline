// The snapshots an interpolating client renders between: kept in tick order (late or repeated ones dropped), the
// last `keep` of them.
export class SnapshotBuffer {
  constructor(keep = 40) { this.keep = keep; this.list = []; }
  clear() { this.list.length = 0; }

  // snap: { tick, ... } (whatever the game decoded). Returns the snapshot it let go of - the one pushed, refused as
  // out of order or a duplicate, or the oldest kept - or null, so a game may reuse it (they live ~`keep` snapshots,
  // long enough to be promoted to the old generation: decoded afresh each time, they were the bulk of what a major GC
  // had to sweep)
  push(snap) {
    const s = this.list;
    if (s.length && snap.tick <= s[s.length - 1].tick) return snap; // out of order / duplicate
    s.push(snap);
    return s.length > this.keep ? s.shift() : null;
  }

  // [a, b, t]: the two snapshots around renderTick and how far between them (0..1); held at the ends
  sample(renderTick) {
    const s = this.list;
    if (!s.length) return null;
    if (renderTick <= s[0].tick) return [s[0], s[0], 0];
    for (let i = s.length - 1; i >= 0; i--) {
      if (s[i].tick <= renderTick) {
        const a = s[i], b = s[i + 1];
        if (!b) return [a, a, 0];
        return [a, b, (renderTick - a.tick) / (b.tick - a.tick)];
      }
    }
    return [s[0], s[0], 0];
  }
}
