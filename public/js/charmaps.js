// The soldiers' maps (a class's albedo and normal map) on their way to the GPU, for a device that has a block format
// for them and wasn't served them compressed (desktops; phones and tablets load the build's own, characters.js etc2).
// Fetched, decoded, encoded and kept by a worker (texcompress-worker.js): BC7 where the GPU has it, else ETC2 + EAC, a
// quarter of RGBA8's memory (12 maps at 2048: ~67 MB against ~270 with mips) and of what the skin shader reads.
// The first load in a browser draws the half-size maps while the worker fetches the full ones - in play, once the rest
// is down (characters.js due) - and encodes them one after another (~3 s a map); every load after that gets the kept
// blocks at once, known by the hash the server sends with the soldiers (server/packs.js), with no map fetched at all. The page's own thread only uploads: reading each map back
// for the encoder had cost it ~1 s in all, a freeze of ~130 ms a map through the first half minute of play.
import { deviceClass } from '/fieldkit/gfx/device.js';
import { pinned } from '/fieldkit/client/pwa.js';
import { devFlag } from './devflags.js';

// the format to encode in on this GPU, or null: as they are. Not on a phone or tablet unless asked for (?texc=etc2):
// encoding in JS held a fast core at ~90% for a minute or more there (an iPhone 12 mini), and the build's own are
// there for them. ?texc=0 keeps RGBA8, ?texc=bc7 / etc2 picks one
export function charMapFormat(gl) {
  const want = devFlag('texc') || (deviceClass() === 'desktop' ? '' : '0');
  if (want === '0' || typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined') return null;
  if (want !== 'etc2' && gl.getExtension('EXT_texture_compression_bptc')) return 'bc7';
  return want !== 'bc7' && gl.getExtension('WEBGL_compressed_texture_etc') ? 'etc2' : null;
}

const LULL = 80;
const IDLE = 10000;   // ms with nothing asked before the worker goes (its memory with it); another is started when needed
export class CharMaps {
  constructor(fmt) { this.fmt = fmt; this.jobs = new Map(); this.held = []; this.id = 0; this.keys = new Set(); this.hashes = new Set(); this.worker = null; this.waits = []; this.stats = { fmt, kept: 0, encoded: 0 }; }
  // The worker takes one job at a time, and encoding a map is ~2.6 s of it where giving one to draw with is ~50 ms: so
  // what's to be encoded is held here until nobody waits for a map to draw with (a map's wreck or transport helicopter,
  // asked for in play, had come in after ten encodings: plain grey for 27 s)
  ask(op, more) {
    clearTimeout(this.idle);
    if (!this.worker) {
      const w = this.worker = new Worker(pinned('/js/texcompress-worker.js'), { type: 'module' });
      w.onmessage = ({ data }) => {
        const j = this.jobs.get(data.id); this.jobs.delete(data.id);
        if (!this.jobs.size) this.idle = setTimeout(() => this.stop(), IDLE); else this.next();
        if (data.error) j?.reject(new Error(data.error)); else j?.resolve(data);
      };
      w.onerror = (e) => { e.preventDefault?.(); this.stop(new Error(e.message || 'the texture worker failed')); };
    }
    return new Promise((resolve, reject) => {
      const id = ++this.id, msg = { id, op, fmt: this.fmt, ...more }; this.jobs.set(id, { op, resolve, reject });
      if (op === 'encode') { this.held.push(msg); this.next(); } else this.worker.postMessage(msg);
    });
  }
  // the next map to encode, once nothing else has been asked for LULL ms (a sheet's second map is asked for when its
  // first is in)
  next() {
    clearTimeout(this.lull);
    if (this.held.length) this.lull = setTimeout(() => { if (this.jobs.size === this.held.length) this.worker.postMessage(this.held.shift()); }, LULL);
  }
  stop(err) {
    clearTimeout(this.idle); clearTimeout(this.lull); this.worker?.terminate(); this.worker = null; this.held = [];
    const left = [...this.jobs.values()]; this.jobs.clear();
    for (const j of left) j.reject(err || new Error('stopped'));
  }
  // a map as renderer.uploadMap takes it ({ width, height, fmt, levels }); with `finish` where these are the half-size
  // ones to draw with meanwhile: () => the finished map
  // small: the half-size file to draw with (without it the full one is fetched now and halved); hash: the full file's
  // SHA-256 in hex, if known (without it the full one is fetched to tell whether it's kept)
  async load(url, { small = null, hash = null } = {}) {
    const { img, key } = await this.ask('load', { url, small, hash });
    if (key) this.keys.add(key);
    if (img.fmt === this.fmt) this.stats.kept++;
    else img.finish = async () => { const r = await this.ask('encode', { url }); if (r.key) this.keys.add(r.key); this.stats.encoded++; return r.img; };
    return img;
  }
  // everything this session uses is in: what's kept of maps it doesn't (a build's before) goes
  // - once whatever else loads maps through this (`waits`: the vehicles' sheets, main.js) has asked for its own, or theirs
  // would be taken for a build's before
  // (hashes: files of this build not wanted this session, as a boat's sheet on a map without boats: theirs stay)
  async done() { await Promise.allSettled(this.waits); return this.keys.size ? this.ask('prune', { keys: [...this.keys], hashes: [...this.hashes] }).catch(() => {}) : null; }
}
