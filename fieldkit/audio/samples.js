// Recorded or generated sound files as layers for AudioCore's synthesised sounds. A SampleBank reads a manifest,
// downloads the files as bytes (no AudioContext needed, so it can start at page load), and decodes them once a context
// exists (decodeAudioData runs off the main thread). Decoded buffers are kept per sample rate, so one bank serves any
// number of contexts at that rate (an offline renderer making a fresh context per render decodes once).
//
// Manifest (JSON):
//   { "formats": ["ogg", "m4a"],            // file extensions in order: the first is fetched; one that won't decode
//                                           // (Safari before Ogg support) fetches the next
//     "sounds": { "<id>": { "files": ["<name>", ...],   // names without extension, relative to the manifest
//                           "gain": 1,                  // linear gain applied when played (default 1)
//                           "offset": 0,                // seconds skipped at the start (encoder padding)
//                           "rate": 0.04,               // random playback-rate spread, +- (default 0.04)
//                           "spread": 0.1 } } }         // random gain spread, +- fraction (default 0.1)
// Any other fields (model, licence, notes) are carried along and ignored.
//
// A sound with no files, or whose files have not decoded yet, simply isn't there: has() is false and play() returns
// false, so a caller keeps its synthesised version as the fallback.
export class SampleBank {
  constructor() {
    this.sounds = new Map();     // id -> { gain, offset, rate, spread, names }
    this.bytes = new Map();      // name -> ArrayBuffer of its first format (or null)
    this.base = '';
    this.decoded = new Map();    // sampleRate -> Map(id -> [AudioBuffer])
    this.pending = new Map();    // sampleRate -> Promise
    this.formats = ['ogg'];
    // load() settles this; decode() waits for it, so a context may ask before the manifest is even requested
    this.loaded = new Promise((r) => { this._settle = r; });
    this.off = false;            // true: has() / play() act as if empty (A/B against the synth alone)
  }
  // manifest: a URL (its files beside it, unless base says where) or the manifest object itself (then base is where its
  // files are)
  load(manifest, base = '') {
    const job = (async () => {
      let m = manifest;
      if (typeof manifest === 'string') {
        const r = await fetch(manifest);
        if (!r.ok) throw new Error(`sample manifest ${manifest}: ${r.status}`);
        m = await r.json();
        if (!base) base = new URL('.', new URL(manifest, globalThis.location?.href)).href;   // (files beside the manifest)
      }
      if (Array.isArray(m.formats) && m.formats.length) this.formats = m.formats.slice();
      const names = new Set();
      for (const [id, s] of Object.entries(m.sounds || {})) {
        const files = (s.files || []).filter((f) => typeof f === 'string' && f);
        if (!files.length) continue;
        this.sounds.set(id, { gain: s.gain ?? 1, offset: s.offset ?? 0, rate: s.rate ?? 0.04, spread: s.spread ?? 0.1, names: files, samples: Array.isArray(s.samples) ? s.samples : null });
        for (const f of files) names.add(f);
      }
      this.base = base;
      // only the first format is fetched ahead; another is fetched if that one won't decode (decode())
      await Promise.all([...names].map(async (name) => this.bytes.set(name, await this._fetch(name, 0))));
    })();
    return job.catch((e) => console.warn('sound files unavailable:', e?.message || e)).finally(() => this._settle());
  }
  async _fetch(name, i) {
    try { const r = await fetch(`${this.base}${name}.${this.formats[i]}`); return r.ok ? await r.arrayBuffer() : null; } catch { return null; }
  }
  // decode everything for this context's sample rate (once per rate); resolves when done
  decode(ctx) {
    const sr = ctx.sampleRate;
    if (this.pending.has(sr)) return this.pending.get(sr);
    const job = (async () => {
      await this.loaded;
      const buffers = new Map(), byName = new Map();
      await Promise.all([...this.bytes].map(async ([name, first]) => {
        for (let i = 0; i < this.formats.length; i++) {
          const bytes = i === 0 ? first : await this._fetch(name, i);
          if (!bytes) continue;
          try { byName.set(name, await ctx.decodeAudioData(bytes.slice(0))); return; } catch { /* the next format */ }
        }
      }));
      for (const [id, s] of this.sounds) {
        const list = s.names.map((n) => byName.get(n)).filter(Boolean);
        if (list.length) buffers.set(id, list);
      }
      this.decoded.set(sr, buffers);
    })();
    this.pending.set(sr, job);
    return job;
  }
  has(id, sr) { return !this.off && !!this.decoded.get(sr)?.get(id); }
  ids() { return [...this.sounds.keys()]; }
  // play one of id's variations into dst at `when`; gain multiplies the manifest's, rate the playback rate (pitch).
  // pick: a variation index (default random). loop: round and round from its start to its end (a file made as a loop,
  // the manifest's `samples` its length at 48 kHz: a decoder that keeps the encoder's priming at the start gives a
  // longer buffer, and the loop is moved past it) until the caller stops the source. Returns the source node, or null
  // when the sound isn't there.
  play(ctx, dst, when, id, { gain = 1, rate = 1, pick = -1, dur = 0, loop = false } = {}) {
    if (this.off) return null;
    const list = this.decoded.get(ctx.sampleRate)?.get(id);
    if (!list) return null;
    const s = this.sounds.get(id);
    const k = pick >= 0 ? pick % list.length : Math.floor(Math.random() * list.length), buf = list[k];
    const src = ctx.createBufferSource(); src.buffer = buf;
    if (loop) {
      const n = s.samples?.[k], len = n ? n / 48000 : buf.duration;
      const prime = n && buf.duration - len >= 2112 / 48000 - 1e-4 ? 2112 / 48000 : 0;   // (AAC's 2112 samples of priming)
      src.loop = true; src.loopStart = prime; src.loopEnd = Math.min(buf.duration, prime + len);
      src.playbackRate.value = rate;
      const g = ctx.createGain(); g.gain.value = gain * s.gain;
      src.connect(g).connect(dst);
      src.start(when, prime + Math.random() * len * 0.9);   // (from a point of its own: two of one sound don't sing in unison)
      return src;
    }
    src.playbackRate.value = rate * (1 + (Math.random() * 2 - 1) * s.rate);
    const g = ctx.createGain(); g.gain.value = gain * s.gain * (1 + (Math.random() * 2 - 1) * s.spread);
    src.connect(g).connect(dst);
    const off = Math.min(s.offset, buf.duration);
    if (dur > 0) {   // cut short with a quick fade, not a click
      g.gain.setValueAtTime(g.gain.value, when + Math.max(0, dur - 0.02));
      g.gain.linearRampToValueAtTime(0, when + dur);
      src.start(when, off, dur);
    } else src.start(when, off);
    return src;
  }
}
