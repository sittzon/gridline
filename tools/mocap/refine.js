// A take refined: each camera's own video of it (recorder.js) run through the heavy pose model frame by frame on the
// desk, its frames lined up with the take's timeline, and saved as a take of its own (then put in 3D with the
// calibration like any take). Live, the phones run the full model at camera speed; the heavy one is more precise but
// too slow for that on a phone.
import { createLandmarker } from './pose.js';

// the heavy model over every frame of a video (a URL the page can play): [{ m: media time ms, k, wk, ms }]. Played
// slowed down, every frame handed to the model as it's shown (requestVideoFrameCallback); slower still if the model
// can't keep up, so frames aren't skipped
export async function poseOverVideo(url, { model = 'heavy', onProgress = () => {} } = {}) {
  const { lm } = await createLandmarker(model);
  const v = document.createElement('video');
  Object.assign(v, { muted: true, playsInline: true, src: url, preload: 'auto' });
  v.style.cssText = 'position:fixed;left:-10px;top:-10px;width:8px;height:8px;opacity:0;pointer-events:none';
  document.body.append(v);
  await new Promise((r, j) => { v.onloadedmetadata = r; v.onerror = () => j(new Error('the video won\'t play here')); });
  // (a video Chrome recorded has no duration in its file: Infinity until played through)
  const out = [], dur = Number.isFinite(v.duration) ? v.duration : null;
  let lastTs = -1, rate = 0.5, shown = null, missed = 0;
  v.playbackRate = rate;
  await new Promise((resolve, reject) => {
    const cb = (now, meta) => {
      // a frame shown that never came here (the model or the page too slow - a page out of sight is held back): slower
      if (shown != null && meta.presentedFrames > shown + 1) { missed += meta.presentedFrames - shown - 1; if (rate > 0.07) { rate /= 2; v.playbackRate = rate; } }
      shown = meta.presentedFrames;
      const m = meta.mediaTime * 1000, ts = Math.max(lastTs + 1, Math.round(m));
      lastTs = ts;
      const t0 = performance.now();
      let r;
      try { r = lm.detectForVideo(v, ts); } catch (e) { reject(e); return; }
      const ms = performance.now() - t0;
      // the model takes longer than the frames come at this speed: slow the video further
      if (ms > (1000 / 30 / rate) * 0.8 && rate > 0.07) { rate /= 2; v.playbackRate = rate; }
      const p = r.landmarks && r.landmarks[0], w = r.worldLandmarks && r.worldLandmarks[0];
      out.push({ m: Math.round(m * 100) / 100, ms: Math.round(ms * 10) / 10,
        k: p ? p.flatMap((l) => [Math.round(l.x * 1e4), Math.round(l.y * 1e4), Math.round((l.visibility ?? 1) * 100)]) : null,
        wk: w ? w.flatMap((l) => [Math.round(l.x * 1000), Math.round(l.y * 1000), Math.round(l.z * 1000)]) : null });
      onProgress(m / 1000, dur, out.length);
      if (!v.ended) v.requestVideoFrameCallback(cb);
    };
    v.requestVideoFrameCallback(cb);
    v.onended = () => setTimeout(resolve, 100);
    v.play().catch(reject);
  });
  lm.close(); v.remove();
  return { frames: out, w: v.videoWidth, h: v.videoHeight, duration: dur ?? (out.length ? out[out.length - 1].m / 1000 : 0), missed };
}

// where on the desk's clock the video's media time 0 falls: the offset that best lays the video's keypoints over the
// same camera's live ones (the same frames, seen twice: live with the full model, here with the heavy one). Searched
// within `reach` ms of the guess (when recording began), coarse then fine; { offset, err (mean squared difference of
// the matched joints, in image fractions), n (frames matched) }
const ALIGN_J = [0, 11, 12, 13, 14, 15, 16, 23, 24];
export function alignVideo(live, vid, guess, { reach = 600 } = {}) {
  const L = live.filter((f) => f.k && f.d != null), V = vid.filter((f) => f.k).sort((a, b) => a.m - b.m);
  if (L.length < 20 || V.length < 20) return null;
  const at = (m) => {   // the video's keypoints at media time m (between its frames)
    let lo = 0, hi = V.length - 1;
    if (m < V[0].m || m > V[hi].m) return null;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (V[mid].m <= m) lo = mid; else hi = mid; }
    const a = V[lo], b = V[hi];
    if (b.m - a.m > 80) return null;
    return { a, b, s: b.m > a.m ? (m - a.m) / (b.m - a.m) : 0 };
  };
  const score = (o, step = 1) => {
    let sum = 0, n = 0, frames = 0;
    for (let i = 0; i < L.length; i += step) {
      const f = L[i], q = at(f.d - o);
      if (!q) continue;
      let used = 0;
      for (const j of ALIGN_J) {
        if (f.k[j * 3 + 2] < 50 || q.a.k[j * 3 + 2] < 50 || q.b.k[j * 3 + 2] < 50) continue;
        for (let c = 0; c < 2; c++) {
          const x = (q.a.k[j * 3 + c] + (q.b.k[j * 3 + c] - q.a.k[j * 3 + c]) * q.s - f.k[j * 3 + c]) / 1e4;
          sum += x * x; n++;
        }
        used++;
      }
      if (used) frames++;
    }
    return { err: n ? sum / n : Infinity, n: frames };
  };
  let best = null;
  for (let o = guess - reach; o <= guess + reach; o += 4) { const s = score(o, 2); if (s.n >= 15 && (!best || s.err < best.err)) best = { offset: o, ...s }; }
  if (!best) return null;
  for (let o = best.offset - 6; o <= best.offset + 6; o += 0.5) { const s = score(o); if (s.n >= 15 && s.err < best.err) best = { offset: o, ...s }; }
  return best;
}

// the take with every camera that has a video refined: a new take ({ ..., refined }) to save beside it
export async function refineTake(take, { name = null, fetchVideo, model = 'heavy', onProgress = () => {}, log = () => {} } = {}) {
  const out = { ...take, frames: { ...take.frames }, cams: { ...take.cams }, refined: { model, from: name, cams: {} } };
  for (const id of Object.keys(take.cams)) {
    const url = await fetchVideo(id);
    if (!url) { log(`${take.cams[id].name}: no video, kept as it was`); continue; }
    log(`${take.cams[id].name}: the ${model} model over its video…`);
    const r = await poseOverVideo(url, { model, onProgress: (t, dur, n) => onProgress(id, t, dur, n) });
    URL.revokeObjectURL(url);
    const guess = take.videos?.[id]?.t0 ?? take.frames[id]?.[0]?.d ?? 0;
    const al = alignVideo(take.frames[id] || [], r.frames, guess);
    if (!al) { log(`${take.cams[id].name}: couldn't line its video up with the take, kept as it was`); continue; }
    out.frames[id] = r.frames.map((f, i) => ({ d: Math.round((al.offset + f.m) * 100) / 100, t: null, n: i + 1, src: 'video', ms: f.ms, k: f.k, wk: f.wk }));
    out.cams[id] = { ...take.cams[id], w: r.w, h: r.h, frames: r.frames.length };
    out.refined.cams[id] = { frames: r.frames.length, offset: al.offset, guess, apart: Math.round(Math.sqrt(al.err) * 1e5) / 1e5, seconds: r.duration };
    if (r.missed > r.frames.length * 0.02) log(`${take.cams[id].name}: ${r.missed} frames went by unread - keep this tab in front while refining`);
    log(`${take.cams[id].name}: ${r.frames.length} frames, lined up ${(al.offset - guess).toFixed(0)} ms from when it began recording (keypoints ${(Math.sqrt(al.err) * 100).toFixed(2)}% of the picture apart from the live ones)`);
  }
  return out;
}
