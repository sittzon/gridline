// 2D pose on a camera's frames: MediaPipe's pose landmarker (Google, Apache 2.0), loaded from its CDN at a pinned
// version - a dev tool's runtime, like Blender or ffmpeg for the models and sounds, never part of the game - run on
// every new frame of a <video> on the device that films it, so the keypoints come from full, uncompressed frames.
export const MP_VERSION = '1.3.0';
const MP = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VERSION}`;
const MODEL = (m) => `https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_${m}/float16/latest/pose_landmarker_${m}.task`;
export const MODELS = ['lite', 'full', 'heavy'];

let lib = null;
function vision() {
  lib ||= (async () => {
    const m = await import(`${MP}/vision_bundle.mjs`);
    return { m, files: await m.FilesetResolver.forVisionTasks(`${MP}/wasm`) };
  })().catch((e) => { lib = null; throw e; });
  return lib;
}

export const createLandmarker = (model) => landmarker(model);
async function landmarker(model) {
  const { m, files } = await vision();
  const opts = (delegate) => ({
    baseOptions: { modelAssetPath: MODEL(model), delegate },
    runningMode: 'VIDEO', numPoses: 1, minPoseDetectionConfidence: 0.5, minPosePresenceConfidence: 0.5, minTrackingConfidence: 0.5,
  });
  try { return { lm: await m.PoseLandmarker.createFromOptions(files, opts('GPU')), delegate: 'GPU' }; }
  catch (e) { console.warn('pose: GPU delegate failed, CPU instead', e); return { lm: await m.PoseLandmarker.createFromOptions(files, opts('CPU')), delegate: 'CPU' }; }
}

// Runs the landmarker on each new frame of video and calls onFrame({ n, t, src, w, h, k, wk, ms }):
// t the frame's capture time on this page's clock (performance.now), src where it came from ('cap' the browser's own
// capture time, 'cb' the frame callback less a guess), k the keypoints (skeleton.js) or null with nobody seen,
// wk MediaPipe's world landmarks (metres about the hips, in mm) or null, ms what the landmarker took.
export class PoseRunner {
  constructor(video, onFrame) {
    Object.assign(this, { video, onFrame });
    this.lm = null; this.model = null; this.delegate = ''; this.n = 0; this.lastTs = 0; this.on = false; this.loading = null;
  }

  async setModel(model) {
    if (!MODELS.includes(model) || model === this.model) return;
    this.model = model;
    const job = this.loading = landmarker(model);
    const got = await job;
    if (job !== this.loading) { got.lm.close(); return; }   // asked for another meanwhile
    if (this.lm) this.lm.close();
    this.lm = got.lm; this.delegate = got.delegate; this.loading = null;
  }

  start() {
    if (this.on) return;
    this.on = true;
    const v = this.video;
    if (v.requestVideoFrameCallback) {
      const cb = (now, meta) => {
        if (!this.on) return;
        const pn = performance.now();
        let t = meta && meta.captureTime, src = 'cap';
        if (!t || Math.abs(pn - t) > 1000) { t = pn - 30; src = 'cb'; }   // no capture time (Safari): ~a frame's way back
        this.frame(t, src);
        v.requestVideoFrameCallback(cb);
      };
      v.requestVideoFrameCallback(cb);
    } else {
      let last = -1;
      const tick = () => {
        if (!this.on) return;
        if (v.currentTime !== last) { last = v.currentTime; this.frame(performance.now() - 40, 'raf'); }
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    }
  }

  stop() { this.on = false; }

  frame(t, src) {
    const v = this.video;
    if (!this.lm || !v.videoWidth) return;
    const ts = Math.max(this.lastTs + 1, Math.round(t));   // the landmarker wants its timestamps rising, in ms
    this.lastTs = ts;
    const t0 = performance.now();
    let r;
    try { r = this.lm.detectForVideo(v, ts); } catch (e) { console.warn('pose', e); return; }
    const ms = performance.now() - t0;
    const p = r.landmarks && r.landmarks[0], w = r.worldLandmarks && r.worldLandmarks[0];
    let k = null, wk = null;
    if (p) {
      k = new Array(p.length * 3);
      p.forEach((l, i) => { k[i * 3] = Math.round(l.x * 1e4); k[i * 3 + 1] = Math.round(l.y * 1e4); k[i * 3 + 2] = Math.round((l.visibility ?? 1) * 100); });
    }
    if (w) {
      wk = new Array(w.length * 3);
      w.forEach((l, i) => { wk[i * 3] = Math.round(l.x * 1000); wk[i * 3 + 1] = Math.round(l.y * 1000); wk[i * 3 + 2] = Math.round(l.z * 1000); });
    }
    this.onFrame({ n: ++this.n, t: Math.round(t * 100) / 100, src, w: v.videoWidth, h: v.videoHeight, k, wk, ms: Math.round(ms * 10) / 10 });
  }
}
