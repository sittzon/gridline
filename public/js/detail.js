// CPU detail: the client's own per-frame work beyond the game itself, in levels C0 (everything every frame) to C5
// (survival), each taking the cuts of the ones before. Simulation and prediction, input, the camera, the player's own
// weapon, networking, and whether a soldier or vehicle is drawn at all never change. Rates are in Hz, not frames, so
// the work per second stays put when the frame rate changes (0: every frame).
//
// Defaults: a desktop C0 (as before), a phone or tablet C3 (the touch animation rates it had, at their cheapest: those
// of the low preset). Mesh detail by distance stays with the graphics preset (triangles are the GPU's); C4 brings it
// a band nearer on top.
export const CPU_LEVELS = [
  // C0: everything every frame
  { anim: { near: Infinity, mid: Infinity, midHz: 0, farHz: 0, outHz: 0 }, fullRigs: Infinity, shadowCast: 90, miniHz: 0, ambient: 1, budget: 1, lodK: 1, dressK: 1, dressing: true },
  // C1: soldiers out of view (shadows only) at 15 Hz, the minimap at 30
  { anim: { near: Infinity, mid: Infinity, midHz: 0, farHz: 0, outHz: 15 }, fullRigs: Infinity, shadowCast: 90, miniHz: 30, ambient: 1, budget: 1, lodK: 1, dressK: 1, dressing: true },
  // C2: soldiers beyond 38 m at 30 Hz, the minimap at 20, ambient particles (wind-blown debris, rain splashes) 70%
  { anim: { near: 38, mid: 38, midHz: 0, farHz: 30, outHz: 15 }, fullRigs: Infinity, shadowCast: 90, miniHz: 20, ambient: 0.7, budget: 1, lodK: 1, dressK: 1, dressing: true },
  // C3: the touch rates - every frame within 14 m, 15 Hz to 24 m, 7.5 Hz beyond and out of view - the minimap at 15,
  // soldiers out of view cast shadows to 60 m
  { anim: { near: 14, mid: 24, midHz: 15, farHz: 7.5, outHz: 7.5 }, fullRigs: Infinity, shadowCast: 60, miniHz: 15, ambient: 0.7, budget: 1, lodK: 1, dressK: 1, dressing: true },
  // C4: only the nearest six soldiers at the full rate, soldiers beyond 24 m and out of view at 5 Hz, smoke and dust
  // halved, mesh detail a band nearer, wires and other dressing drawn to three quarters of the distance
  { anim: { near: 14, mid: 24, midHz: 15, farHz: 5, outHz: 5 }, fullRigs: 6, shadowCast: 60, miniHz: 15, ambient: 0.5, budget: 0.5, lodK: 0.75, dressK: 0.75, dressing: true },
  // C5: survival - 10 Hz to 24 m, 3 Hz beyond, out of view (shadows only) 2.5 Hz, shadows to 40 m, the minimap at 10,
  // no ambient particles, birds or drifting leaves, a third of the smoke and dust
  { anim: { near: 10, mid: 24, midHz: 10, farHz: 3, outHz: 2.5 }, fullRigs: 4, shadowCast: 40, miniHz: 10, ambient: 0, budget: 0.35, lodK: 0.6, dressK: 0.6, dressing: false },
];

// Keep each rig on its own phase when a pose is forced early or a frame is late.
export function soldierPoseDue(state, now, interval) {
  if (!interval) { state.poseInterval = 0; return true; }
  const tick = Math.floor((now + 0.002) / interval - state.posePhase);
  const due = state.poseInterval === interval && tick > state.poseTick;
  state.poseInterval = interval;
  state.poseTick = tick;
  return due;
}

export class CpuDetail {
  constructor(level = 0) { this.timers = new Map(); this.set(level); }
  set(level) {
    this.level = Math.max(0, Math.min(CPU_LEVELS.length - 1, Math.round(level)));
    this.c = CPU_LEVELS[this.level];
    return this.level;
  }
  // seconds between a soldier's animation updates (0: every frame), by its distance and whether it's in view; full:
  // how many near soldiers already animate at the full rate this frame
  animInterval(dist, seen, full) {
    const a = this.c.anim, hz = !seen ? a.outHz : dist < a.near ? (full < this.c.fullRigs ? 0 : a.midHz || 15) : dist < a.mid ? a.midHz : a.farHz;
    return hz > 0 ? 1 / hz : 0;
  }
  // true when a task run at `hz` (0: every frame) is due; dt the frame time (s)
  due(name, hz, dt) {
    if (!(hz > 0)) return true;
    const t = (this.timers.get(name) || 0) + dt;
    if (t + 0.002 < 1 / hz) { this.timers.set(name, t); return false; }
    this.timers.set(name, Math.min(t - 1 / hz, 1 / hz));
    return true;
  }
}
