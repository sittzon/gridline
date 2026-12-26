// Waiting for what a driver builds, without stopping the page for it. Metal (every browser on a Mac, an iPhone or an iPad) builds
// a program at its first draw, 0.1-0.7 s each and longer on a phone; and Safari, whose WebGL runs in another process, makes the page
// wait in any call that gives an answer back - fenceSync among them, not only getError or a readback - until that process gets to it:
// asked while it builds, the page stands still for all of it, buttons and typing with it. (So it does for a frame drawn on the canvas,
// which has to be presented.) So nothing is asked before the work should be nearly done, going by its size (the ms it took where the
// sizes were measured, say) and how long this device has taken for a size so far. Nearly: the short wait then tells how long it
// really took. Where the programs are kept from the last visit that's next to nothing, and it asks at the next frame.
//   pace.begin(size) once the draws are made;  if (!pace.done()) return;  each frame, making no other WebGL call till then
// `now` asks at the first frame whatever is known: for when nobody can be using the page yet, and a frame too late counts for more
const EARLY = 0.85, QUICK = 0.15;
export class BuildPace {
  constructor(gl, most = 15000) {
    this.gl = gl; this.most = most;   // (ms it's waited for at the most)
    this.k = 0;          // ms this device takes for each of a size, as seen so far
    this.t0 = -1;        // when the work under way was handed over (-1: none is)
    this.size = 0; this.now = false; this.sync = null; this.asked = 0; this.held = false;
    this.ms = 0;         // how long the last took
    this.sumMs = this.sumSize = 0;   // and all of them
  }
  begin(size = 1, now = false) {
    this.drop();
    this.gl.flush();
    this.t0 = performance.now(); this.size = Math.max(size, 1); this.now = now;
  }
  // work done before, and next to no time in it all: kept from the last visit
  quick() { return this.sumSize > 0 && this.sumMs < this.sumSize * QUICK; }
  // whether it's done (true too with nothing under way)
  done(now = performance.now()) {
    if (this.t0 < 0) return true;
    const gl = this.gl;
    let waited = now - this.t0, first = false;
    if (!this.sync) {
      if (!this.now && waited < this.size * this.k * EARLY) return false;
      this.sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush();
      const held = Math.max(0, performance.now() - this.t0 - waited);
      waited += held; first = true;
      this.held = held > 2; this.asked = waited;
      if (!this.sync) return this.finish(waited);   // (a context just lost)
    }
    if (gl.getSyncParameter(this.sync, gl.SYNC_STATUS) !== gl.SIGNALED && waited < this.most) { gl.flush(); return false; }
    // held up in asking, or seen to go on for frames after it: that's how long it takes. Else it may have been done long before
    const known = this.held || (!first && waited - this.asked > 40), seen = (this.held ? this.asked : waited) / this.size;
    this.k = known ? (this.k ? this.k + (seen - this.k) * 0.6 : seen) : Math.min(this.k || Infinity, this.asked / this.size) * EARLY;
    return this.finish(waited);
  }
  finish(ms) { this.ms = ms; this.sumMs += ms; this.sumSize += this.size; this.t0 = -1; this.drop(); return true; }
  drop() { if (this.sync) this.gl.deleteSync(this.sync); this.sync = null; }
}
