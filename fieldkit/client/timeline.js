// World events (shots, explosions, destruction) wait here until the interpolated timeline reaches them, so they
// play in step with the remote bodies drawn at that time. Personal events (hits, damage) don't come here: they play
// as they arrive.
//
//   timeline.push({ tick, ... })
//   while ((e = timeline.next(renderTick, staleTick))) play(e)
//
// An event plays once renderTick reaches its tick less `lead`, or when it is older than staleTick (the timeline
// lags or stopped: a hidden tab), or when more than `max` are waiting.
export class EventTimeline {
  constructor({ lead = 0, max = 400 } = {}) { this.lead = lead; this.max = max; this.list = []; }
  get length() { return this.list.length; }
  clear() { this.list.length = 0; }
  push(e) { this.list.push(e); }
  // drop the waiting events that match (e.g. those about a world that was just reset)
  remove(pred) { this.list = this.list.filter((e) => !pred(e)); }
  next(renderTick, staleTick) {
    const l = this.list;
    if (l.length && (l[0].tick - this.lead <= renderTick || l[0].tick < staleTick || l.length > this.max)) return l.shift();
    return null;
  }
  // whether an event next() gave is long past: older than staleTick, and not because the timeline itself lags that far (a
  // slow connection's) but played ahead of it (it stopped) or `slack` ticks and more behind (it jumped: a page brought
  // back from the background, its clock already at now). A game plays what lasts of such events, without the show
  past(e, renderTick, staleTick, slack = 30) { return e.tick < staleTick && (e.tick - this.lead > renderTick || e.tick < renderTick - slack); }
}
