// A looping music track: an intro played once, then loopStart..loopEnd round and round, sample-accurate (an
// AudioBufferSourceNode's own loop points, so no gap at the seam, unlike a media element's loop). Like a SampleBank
// it downloads the bytes with no AudioContext (load() may start at page load) and decodes once one exists (attach()).
//
//   const music = new MusicTrack();
//   music.load({ file: 'music_battle', loopStart: 8.97, loopEnd: 118.68, samples: 5708848, gain: 1 }, '/sounds/', ['ogg', 'm4a']);
//   music.attach(ctx, bus);     // decodes; plays into bus once level() asks for it
//   music.level(0.5, 2);        // fade to 0.5 over ~2 s; level(0) fades out, and after a while the source is stopped
//
// A cue played once (loop: false in its def, no loop points): music.play(v) starts it from the top at level v (over
// again if it's playing); level() never starts one, and it stops itself at its end (playing goes false).
//
// release (seconds, 0 never): a looping track silent that long lets go of its decoded buffer - two minutes of stereo are
// ~44 MB - and level() brings it back when it's wanted, fetched and decoded again (from the browser's cache, as a rule)
//
// samples: the file's length in samples at 48 kHz as encoded. A decoder that keeps the encoder's priming at the start
// gives a longer buffer: the loop points move by the difference (at the context's rate), so the seam stays put.
export class MusicTrack {
  constructor() {
    this.def = null; this.bytes = null; this.formats = ['ogg'];
    this.ctx = null; this.buffer = null; this.out = null; this.src = null;
    this.target = 0;
    this.off = false;            // true: never plays
    this.release = 0;            // seconds of silence before the decoded buffer goes (0: kept)
    this.startAt = 0;            // seconds into the track the next start begins at (once): resume() sets it
  }
  // where the track is now, in seconds of the file (0 when not playing): give it to resume() on a page that takes over
  get position() {
    const src = this.src, d = this.def;
    if (!src || !this.ctx) return 0;
    let p = this._from + (this.ctx.currentTime - this._t0);
    if (src.loop && p >= d.loopEnd) p = d.loopStart + ((p - d.loopStart) % (d.loopEnd - d.loopStart));
    return p;
  }
  // the next start (a looping track's) begins at this point of the file rather than its top: where it was at wall time
  // at (Date.now() ms), plus the time since, so a download and decode in between doesn't put it behind
  resume(seconds, at = Date.now()) { if (Number.isFinite(seconds) && seconds > 0) { this.startAt = seconds; this._startWall = at; } }
  load(def, base = '', formats = ['ogg']) {
    if (!def?.file) return Promise.resolve();
    this.def = def; this.base = base; this.formats = formats.slice();
    return (this._loading = this._fetch(0).then((b) => { this.bytes = b; if (this.ctx) this._decode(); }));
  }
  async _fetch(i) {
    try { const r = await fetch(`${this.base}${this.def.file}.${this.formats[i]}`); return r.ok ? await r.arrayBuffer() : null; } catch { return null; }
  }
  // decode into ctx (now, or once load() has the bytes: either may come first); the track's gain node feeds dst
  attach(ctx, dst) {
    if (this.ctx) return;
    this.ctx = ctx;
    this.out = ctx.createGain(); this.out.gain.value = 0; this.out.connect(dst);
    if (this.buffer) { if (this.target > 0 && this.def?.loop !== false) this.level(this.target, 1); }   // (decoded already: a context made again, detach())
    else if (this._released) this._again();
    else if (this._loading) this._loading.then(() => this._decode());
  }
  // off the context it was attached to (one being replaced): stopped, its place kept for the next attach() to go on
  // from; the decoded buffer is kept (a buffer plays in any context)
  detach() {
    if (!this.ctx) return;
    const at = this.def?.loop !== false ? this.position : 0;
    if (this.src) { try { this.src.stop(); } catch { /* over */ } this.src = null; }
    try { this.out?.disconnect(); } catch { /* gone */ }
    this.out = null; this.ctx = null; this._decoding = false;
    if (at > 0) this.resume(at);
  }
  async _decode() {
    if (this._decoding || this.buffer || !this.def) return;
    this._decoding = true;
    for (let i = 0; i < this.formats.length && !this.buffer; i++) {
      const bytes = i === 0 ? this.bytes : await this._fetch(i);
      if (!bytes) continue;
      try { this.buffer = await this.ctx.decodeAudioData(bytes.slice(0)); } catch { /* the next format */ }
    }
    this.bytes = null;   // (decoded or given up: the compressed copy isn't needed again)
    this._decoding = false;
    this.failed = !this.buffer;   // (every format's download or decode failed: retry() tries again)
    if (this.buffer) this.level(this.target, 1.5);
  }
  // after a failed download or decode (a dropped connection, a server restarting): fetch and decode again
  retry() {
    if (!this.failed || !this.ctx || this._decoding) return;
    this.failed = false;
    this._again(true);
  }
  // fetched and decoded again, if it's wanted (or always)
  _again(always = false) {
    if (!always && (this.target <= 0 || this.off)) return;
    this._released = false;
    this._loading = this._fetch(0).then((b) => { this.bytes = b; if (this.ctx) return this._decode(); });
  }
  get playing() { return !!this.src; }
  get decoding() { return !!this._decoding; }
  // fade toward v (linear gain, times the manifest's gain) with time constant tau seconds
  level(v, tau = 1) {
    this.target = v;
    const ctx = this.ctx;
    if (ctx && this._released) this._again();
    if (!ctx || !this.buffer) return;
    if (this.off) v = 0;
    const t = ctx.currentTime;
    if (v > 0 && !this.src && this.def.loop !== false) this._start(t);
    this.out.gain.cancelScheduledValues(t);
    this.out.gain.setTargetAtTime(v * (this.def.gain ?? 1), t, tau);
    // a track faded out is stopped once it's inaudible (and starts from its intro when wanted again)
    if (v <= 0 && this.src) { const src = this.src; setTimeout(() => { if (this.src === src && (this.off || this.target <= 0)) { src.stop(); this.src = null; } }, tau * 6000 + 100); }
    clearTimeout(this._letGo);
    if (v <= 0 && this.release > 0 && this.def.loop !== false) this._letGo = setTimeout(() => { if (this.buffer && !this.src && (this.off || this.target <= 0)) { this.buffer = null; this._released = true; } }, Math.max(this.release, tau * 6 + 1) * 1000);
  }
  // a cue (loop: false): from the top at level v, once; one already playing starts over. false: not ready (or off)
  play(v = 1) {
    if (!this.ctx || !this.buffer || this.off || !this.def) return false;
    if (this.src) { try { this.src.stop(); } catch { /* already over */ } this.src = null; }
    this.target = v;
    const t = this.ctx.currentTime;
    this.out.gain.cancelScheduledValues(t); this.out.gain.setValueAtTime(v * (this.def.gain ?? 1), t);
    this._start(t);
    return true;
  }
  _start(t) {
    const src = this.ctx.createBufferSource(), b = this.buffer, d = this.def;
    // decoder priming kept at the start: AAC's 2112 samples, only when the buffer is at least that much longer (a
    // decoder that leaves padding at the end instead keeps the loop where it is)
    const prime = d.samples && b.duration - d.samples / 48000 >= 2112 / 48000 - 1e-4 ? 2112 / 48000 : 0;
    src.buffer = b; src.loop = d.loop !== false;
    if (src.loop) { src.loopStart = d.loopStart + prime; src.loopEnd = Math.min(b.duration, d.loopEnd + prime); }
    else src.onended = () => { if (this.src === src) { this.src = null; this.target = 0; } };
    src.connect(this.out);
    let from = 0;
    if (src.loop && this.startAt > 0) {
      from = this.startAt + Math.max(0, Math.min(60, (Date.now() - this._startWall) / 1000)); this.startAt = 0;
      if (from >= d.loopEnd) from = d.loopStart + ((from - d.loopStart) % (d.loopEnd - d.loopStart));
    }
    src.start(t, prime + from);
    this.src = src; this._t0 = t; this._from = from;
  }
}
