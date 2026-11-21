// Client-side prediction helpers. The game steps its own state (its shared, deterministic sim); these keep the
// inputs not yet confirmed by the server, so a snapshot can be corrected and replayed, and hide the correction:
//
//   on each local tick:  state = step(state, input); inputs.push(input)
//   on a snapshot:       inputs.ack(lastProcessedSeq); before = position; state = server state;
//                        inputs.replay(step); absorbError(offset, before - position, snapDist)
//   on each frame:       decayError(offset, exp(-dt * rate)); draw at position + offset

// Inputs sent but not yet processed by the server, oldest first (each needs a `seq`).
export class InputQueue {
  constructor(max = 180) { this.max = max; this.list = []; }
  get length() { return this.list.length; }
  clear() { this.list.length = 0; }
  push(inp) { this.list.push(inp); if (this.list.length > this.max) this.list.shift(); }
  // the server has processed everything up to seq
  ack(seq) { const l = this.list; while (l.length && l[0].seq <= seq) l.shift(); }
  replay(fn) { const l = this.list; for (let i = 0; i < l.length; i++) fn(l[i]); }
}

// A correction (where it was drawn minus where it is now) joins the visual offset, which then decays; a jump of
// more than snapDist is a teleport and drops the offset instead.
export function absorbError(off, ex, ey, ez, snapDist) {
  const e = Math.hypot(ex, ey, ez);
  if (e > snapDist) { off[0] = off[1] = off[2] = 0; return; }
  if (e > 1e-4) { off[0] += ex; off[1] += ey; off[2] += ez; }
}
export function decayError(off, k) { off[0] *= k; off[1] *= k; off[2] *= k; }
