// A camera's clock against the desk's, from pings: the desk sends its time a, the camera answers with its own c, the
// answer comes back at b. Over a ping the camera's clock reads c - (a + b) / 2 ahead of ours, give or take half the
// round trip; the quickest round trips are the truest, so the offset is the median of the quickest quarter of the
// last `window` ms of pings. A short window keeps up with the clocks drifting apart (phones' clocks run some tens of
// parts per million off: a millisecond every half minute or so).
export class ClockSync {
  constructor(window = 20000) { this.window = window; this.s = []; this.best = null; }

  add(a, c, b) {
    const rtt = b - a;
    if (!(rtt >= 0) || rtt > 1000) return;
    this.s.push({ at: b, rtt, off: c - (a + b) / 2 });
    while (this.s.length > 12 && this.s[0].at < b - this.window) this.s.shift();
    const q = [...this.s].sort((x, y) => x.rtt - y.rtt).slice(0, Math.max(3, Math.ceil(this.s.length / 4)));
    const offs = q.map((x) => x.off).sort((x, y) => x - y);
    this.best = { offset: offs[offs.length >> 1], rtt: q[0].rtt, spread: offs[offs.length - 1] - offs[0], n: this.s.length };
  }

  get ready() { return this.s.length >= 5; }
  get offset() { return this.best ? this.best.offset : 0; }
  // a time on the camera's clock as the desk's
  toDesk(t) { return t - this.offset; }
}
