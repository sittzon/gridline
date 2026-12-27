// Programs handed to the driver at page load in lots, as many at a time as it takes without the page standing still.
// Handing over a whole table at once is right where a driver compiles beside the page, many at a time (Metal, Direct3D). Where
// the browser compiles them one after another in the process that also draws the page, the page stands still for the
// whole table: 7-18 s were seen on Linux, buttons and typing with it. Which of the two a browser is can't be asked, so it's
// watched: the first lots are small and four times as large each time while the page's frames keep coming; as soon as it stops
// for longer than HELD, one at a time with a frame in between. A stop that wasn't the driver's (the page's own work) costs
// little: a program that came without one doubles the lot again.
// What the page can do without for a while (`then`) isn't started before all of `first` is in: side by side they share the machine's
// cores, and one that takes half a minute (Direct3D) held up the others. Where everything comes from the last visit's cache that costs a few
// frames; where SLOW ms go by the page goes on with `first` alone.
//   const hand = new Handover(programs, { first, then });   first: names the page waits for, then: those it needn't
//   hand.step(now) from a timer, hand.frame(now) as each animation frame comes, until hand.over()
const FIRST_LOT = 2, HELD = 180, SLOW = 2500;
export class Handover {
  constructor(programs, { first, then = [], now = performance.now() }) {
    this.programs = programs;
    this.first = first.filter((k) => programs[k]); this.then = then.filter((k) => programs[k] && !this.first.includes(k));
    this.names = [...this.first, ...this.then]; this.n = 0;   // (how many have been handed over)
    this.lot = FIRST_LOT; this.held = false;   // held: the page stood still for the last ones
    this.out = []; this.at = this.seen = this.t0 = now; this.frames = 0; this.stop = 0;
    this.done = 0; this.moved = now;   // of `first`, those compiled, and when that last changed
    this.slow = false;   // so slow that the first picture should do with `first`
  }
  frame(now) { this.stop = Math.max(this.stop, now - this.seen); this.seen = now; this.frames++; }
  // hands over the next lot if it's time; `hidden`: the page is out of view, no frames come
  step(now, hidden = false) {
    const P = this.programs;
    if (hidden) { this.seen = now; this.stop = 0; this.frames = 9; } else this.stop = Math.max(this.stop, now - this.seen);
    if (this.n && this.stop > HELD) { this.held = true; this.lot = 1; }
    const left = this.out.filter((k) => !P[k].ready()), done = this.first.reduce((n, k) => n + (P[k].begun && P[k].ready() ? 1 : 0), 0);
    if (done !== this.done) { this.done = done; this.moved = now; }
    if (now - this.t0 > SLOW && (done < this.first.length || left.length || this.n < this.names.length)) this.slow = true;
    if (this.n >= this.names.length) { this.out = left; return; }
    if (this.held ? left.length || this.frames < 1 : this.n && this.frames < 2) return;
    if (this.n >= this.first.length && (this.slow || done < this.first.length)) return;   // (the rest once those are in; where it goes slowly, after the first picture)
    if (this.n) { if (this.held && this.stop <= HELD) this.held = false; if (!this.held) this.lot *= this.lot > 1 ? 4 : 2; }
    const end = this.n < this.first.length ? this.first.length : this.names.length;   // (a lot never runs on from `first` into `then`)
    this.out = left; this.stop = 0; this.frames = 0;
    for (let k = 0; k < this.lot && this.n < end; k++) { const name = this.names[this.n++]; P[name].start(); this.out.push(name); }
    this.at = this.seen = now;
  }
  // the page can go on: with all of them, or where that takes long with `first`
  ready() { return this.done >= this.first.length && (this.slow || this.n >= this.names.length && !this.out.length); }
  // nothing more to do here: all handed over, or the rest left till later
  over() { return this.ready(); }
}
