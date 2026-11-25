// The editor's camera over the game's view, and what the pointer is over. Only for looking: nothing worked out here
// goes into a map (the editor's process compiles those, tools/editor/model.js).
const { abs, cos, sin, hypot, max, min, atan2, PI } = Math;

export class View {
  constructor(BF) {
    this.BF = BF;
    this.pos = [0, 60, 0]; this.yaw = 0; this.pitch = -0.5; this.fov = 1.2;
    this.held = new Set();
    this.drawn = () => {};
    this.last = performance.now();
    const renderer = BF.renderer, render = renderer.render.bind(renderer);
    renderer.render = (f) => {
      f.title = false;         // the player's own preset, not the title screen's lighter one
      // Between a new map and its first snapshots (every edit, and every step of a drag) the game isn't watching yet:
      // it draws its menu flyover (renderMenu, round a flag, not reading BF.camOverride) or its overhead view
      // (overview mode, its own field of view and near plane). Every frame is drawn from the editor's camera.
      const o = BF.camOverride, ours = !!o && f.cam.pos[0] === o.pos[0] && f.cam.pos[1] === o.pos[1] && f.cam.pos[2] === o.pos[2];   // (the game's own frame took the override)
      if (f.overhead > 0 || !ours) { f.overhead = 0; f.cam = { ...f.cam, pos: this.pos.slice(), yaw: this.yaw, pitch: this.pitch, roll: 0, fov: this.fov }; }
      else this.fov = f.cam.fov;
      render(f);
      this.drawn();
    };
    const fly = (now) => { requestAnimationFrame(fly); this.fly(now); };
    requestAnimationFrame(fly);
    this.hold();
  }
  get map() { return this.BF.map; }
  get canvas() { return this.BF.renderer.canvas; }
  hold() { this.BF.camOverride = { pos: this.pos.slice(), yaw: this.yaw, pitch: this.pitch }; }

  forward() { return [-sin(this.yaw) * cos(this.pitch), sin(this.pitch), -cos(this.yaw) * cos(this.pitch)]; }
  right() { return [cos(this.yaw), 0, -sin(this.yaw)]; }
  fly(now) {
    const dt = min(0.1, max(0, (now - this.last) / 1000));
    this.last = now;
    const k = (code) => (this.held.has(code) ? 1 : 0);
    const go = k('KeyW') - k('KeyS'), side = k('KeyD') - k('KeyA'), up = k('KeyE') - k('KeyQ');
    if (go || side || up) {
      const v = (this.held.has('ShiftLeft') || this.held.has('ShiftRight') ? 90 : 28) * dt, f = this.forward(), r = this.right();
      for (let i = 0; i < 3; i++) this.pos[i] += (f[i] * go + r[i] * side + (i === 1 ? up : 0)) * v;
    }
    this.clamp();
    this.hold();
  }
  clamp() {
    const m = this.map;
    if (!m) return;
    const lim = m.half + 60;
    this.pos[0] = max(-lim, min(lim, this.pos[0])); this.pos[2] = max(-lim, min(lim, this.pos[2]));
    this.pos[1] = min(500, max(this.pos[1], max(0, m.heightAt(this.pos[0], this.pos[2])) + 1.2));
  }
  look(dx, dy) {
    this.yaw -= dx * 0.004;
    this.pitch = max(-1.53, min(1.53, this.pitch - dy * 0.004));
    this.hold();
  }
  orbit(p, dx, dy) {
    const back = hypot(...this.pos.map((v, i) => v - p[i]));
    this.yaw -= dx * 0.006;
    this.pitch = max(-1.53, min(-0.05, this.pitch - dy * 0.006));
    const f = this.forward();
    this.pos = p.map((v, i) => v - f[i] * back);
    this.clamp();
    this.lookTo(p);
  }
  lookTo(p) {
    const dx = p[0] - this.pos[0], dy = p[1] - this.pos[1], dz = p[2] - this.pos[2];
    this.yaw = atan2(-dx, -dz); this.pitch = max(-1.53, min(1.53, atan2(dy, hypot(dx, dz))));
    this.hold();
  }
  // from this side if it can be seen from here, else round it and then from higher up
  frame(p, back = 45) {
    const at = [p[0], p[1] + 3, p[2]], yaw0 = this.yaw, m = this.map;
    for (const pitch of [-0.55, -0.85, -1.2, -1.45]) for (const turn of [0, 0.8, -0.8, 1.6, -1.6, 2.4, -2.4, PI]) {
      this.yaw = yaw0 + turn; this.pitch = pitch;
      const f = this.forward();
      this.pos = at.map((v, i) => v - f[i] * back);
      if (this.pos[1] < m.heightAt(this.pos[0], this.pos[2]) + 1.5) continue;
      if (!m.raycast(...this.pos, ...f, back - 5).kind) return this.hold();
    }
    this.clamp();
    return this.hold();
  }
  dolly(cx, cy, amount) {
    const d = this.ray(cx, cy);
    for (let i = 0; i < 3; i++) this.pos[i] += d[i] * amount;
    this.clamp(); this.hold();
  }

  ray(cx, cy) {
    const c = this.canvas, k = Math.tan(this.fov / 2);
    const nx = (cx / c.clientWidth * 2 - 1) * k * (c.clientWidth / c.clientHeight), ny = (1 - cy / c.clientHeight * 2) * k;
    const f = this.forward(), r = this.right();
    const u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
    const d = [0, 1, 2].map((i) => f[i] + r[i] * nx + u[i] * ny), L = hypot(...d);
    return d.map((v) => v / L);
  }
  // the ground (or the water) under the pointer, through whatever stands on it
  ground(cx, cy) {
    const m = this.map, d = this.ray(cx, cy), P = this.pos;
    const over = (t) => P[1] + d[1] * t - max(0, m.heightAt(P[0] + d[0] * t, P[2] + d[2] * t));
    for (let t = 1, last = 0; t < 2000; last = t, t += max(0.5, t * 0.004)) {
      if (over(t) > 0) continue;
      let a = last, b = t;
      for (let i = 0; i < 12; i++) { const mid = (a + b) / 2; if (over(mid) > 0) a = mid; else b = mid; }
      const x = P[0] + d[0] * b, z = P[2] + d[2] * b;
      return abs(x) <= m.half && abs(z) <= m.half ? [x, max(0, m.heightAt(x, z)), z] : null;
    }
    return null;
  }
  // where the pointer meets a level plane
  plane(cx, cy, y) {
    const d = this.ray(cx, cy), t = (y - this.pos[1]) / d[1];
    return t > 0 && t < 3000 ? [this.pos[0] + d[0] * t, y, this.pos[2] + d[2] * t] : null;
  }
  // the first solid thing under the pointer
  hit(cx, cy) {
    const d = this.ray(cx, cy), hit = this.map.raycast(...this.pos, ...d, 900);   // (trunks too: a tree can be picked)
    return hit.kind ? { box: hit.box, at: this.pos.map((v, i) => v + d[i] * hit.t) } : null;
  }
  project(x, y, z) { return this.BF.renderer.project(x, y, z, {}); }
}
