// A camera's own video of a take, recorded on the device that films (a phone's page, or the desk for its webcams) at
// the camera's full size, to run the heavy pose model over afterwards (refine.js). t0 is when recording began on this
// page's clock: the video's media time 0 is about then (refine.js lines the two up exactly from the keypoints).
export function videoType() {
  if (typeof MediaRecorder === 'undefined') return '';
  for (const t of ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm']) if (MediaRecorder.isTypeSupported(t)) return t;
  return '';
}

export class TakeRecorder {
  constructor(stream, bitrate = 6_000_000) {
    this.type = videoType();
    if (!this.type) throw new Error('This browser can\'t record video (no MediaRecorder).');
    this.rec = new MediaRecorder(new MediaStream(stream.getVideoTracks()), { mimeType: this.type, videoBitsPerSecond: bitrate });
    this.parts = [];
    this.rec.ondataavailable = (e) => { if (e.data && e.data.size) this.parts.push(e.data); };
  }

  // resolves with the page's clock when recording began
  start() {
    return new Promise((resolve, reject) => {
      this.rec.onstart = () => resolve(performance.now());
      this.rec.onerror = (e) => reject(e.error || new Error('recording failed'));
      this.rec.start(1000);   // (a piece a second: a long take isn't held in one buffer to the end)
    });
  }

  stop() {
    return new Promise((resolve) => {
      if (this.rec.state === 'inactive') return resolve(new Blob(this.parts, { type: this.type.split(';')[0] }));
      this.rec.onstop = () => resolve(new Blob(this.parts, { type: this.type.split(';')[0] }));
      this.rec.stop();
    });
  }
}

// a POST with upload progress (fetch has none): resolves with the parsed answer
export function upload(url, blob, headers = {}, onProgress = () => {}) {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open('POST', url);
    for (const [k, v] of Object.entries({ 'Content-Type': blob.type || 'video/mp4', ...headers })) x.setRequestHeader(k, v);
    x.upload.onprogress = (e) => onProgress(e.loaded, e.total || blob.size);
    x.onload = () => { let b = {}; try { b = JSON.parse(x.responseText); } catch { /* none */ } if (x.status >= 200 && x.status < 300) resolve(b); else reject(new Error(b.error || `HTTP ${x.status}`)); };
    x.onerror = () => reject(new Error('upload failed'));
    x.send(blob);
  });
}
