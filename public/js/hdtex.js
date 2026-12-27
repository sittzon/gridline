// The HD texture pack (Settings > Graphics > HD textures): photographed ground, rock, sand, snow, roads, setts and
// walls (public/textures/hd/, built by tools/textures/build.js from Poly Haven's CC0 scans) laid under the game's own
// drawn surfaces (HD_GLSL in shaders.js). Under Auto (the default) a desktop that holds the full terrain shading at
// high gets the 1K size by itself (autoOk in main.js, AutoWait below: never in a session's first minute of play);
// everything else draws without until the player picks a size. Then the files come
// down in the background - on the title, the deploy screen or in play (one at a time in play, low priority) - into a
// cache of their own (`gl-hdtex`, the Cache API: the next session finds them there; over plain http on a LAN, where
// there's no Cache API, the browser's HTTP cache serves them again), and only when every one is in are they decoded
// and compressed for the GPU in workers (hdtex-worker.js: BC7 or ETC2 as the soldiers' maps are) and switched on,
// eased in over a second and a half. Off keeps the files (on again is quick); Remove deletes them.
// gl.hdtex: absent Auto, 'off', '2k' or '1k' (the size of each picture: 2K ~57 MB to download and ~200 MB of GPU memory
// compressed, 1K a quarter of both). gl.hdtex.auto: '1' once Auto has switched them on here, so the next session has
// them from the start instead of easing them in again.
import { HD_LAYERS } from './shaders.js';
import { pinned } from '../../fieldkit/client/pwa.js';

const KEY = 'gl.hdtex', AUTO_KEY = 'gl.hdtex.auto', AUTO_RES = '1k', CACHE = 'gl-hdtex', BASE = '/textures/hd/';
const MB = (n) => `${Math.round(n / 1048576)} MB`;

// When Auto switches the pack on: asked once a second with whether this device is up to it now (`ok`) and whether a
// soldier is being played (`live`). The device must have been up to it `steady` seconds in a row - the governor needs
// that long to find a slow one's step - unless Auto had them on here before (`known`), and a player's first `play`
// seconds in the field are left alone: the decoding and the uploads aren't free.
export const AUTO_WAIT = { steady: 30, play: 60 };
export class AutoWait {
  constructor(known = false) { this.run = known ? AUTO_WAIT.steady : 0; this.played = 0; }
  tick(ok, live) {
    if (live) this.played++;
    this.run = ok ? this.run + 1 : 0;
    return this.run > AUTO_WAIT.steady && (!live || this.played > AUTO_WAIT.play);
  }
}

export class HdTextures {
  constructor() {
    const v = localStorage.getItem(KEY);
    this.choice = v === '2k' || v === '1k' || v === 'off' ? v : 'auto';   // what's picked in the settings
    this.res = v === '2k' || v === '1k' ? v : '';   // the size in use (Auto's '' until it switches on)
    this.state = { phase: this.res ? 'checking' : 'off' };
    this.autoOk = () => false;   // main.js: whether Auto wants the pack on this device as it runs now
    this.manifest = null;
    this.renderer = null;
    this.prepared = null;   // { res, fmt, size, layers: [{ a: levels, n: levels }], info } once encoded
    this.busy = () => false;   // main.js: true in live play (downloads one file at a time then)
    this.onChange = () => {};
    this.run = 0;   // bumped by every change of mind: a download or preparation under way for an older one stops
    this.cachedBytes = { '2k': 0, '1k': 0 };
  }

  set(phase, more = {}) { this.state = { phase, ...more }; this.onChange(this.state); }

  async loadManifest() {
    if (this.manifest) return this.manifest;
    const r = await fetch(BASE + 'manifest.json', { cache: 'no-cache' });
    if (!r.ok) throw new Error(`manifest ${r.status}`);
    const m = await r.json();
    if (!HD_LAYERS.every((n) => m.layers.some((l) => l.name === n))) throw new Error('the pack on the server is older than this game');
    this.manifest = m;
    return m;
  }
  // every file of a size, in slice order: [{ url, key, bytes }] (a, n per layer)
  files(res) {
    const out = [];
    for (const name of HD_LAYERS) {
      const l = this.manifest.layers.find((x) => x.name === name);
      for (const k of ['a', 'n']) out.push({ url: BASE + l[k][res].file, key: `${BASE}${l[k][res].file}?b=${l[k][res].bytes}`, bytes: l[k][res].bytes });
    }
    return out;
  }
  async cache() { return typeof caches === 'undefined' ? null : caches.open(CACHE).catch(() => null); }
  // how much of each size is already downloaded (for the settings' note), and drop what this pack no longer names
  async survey() {
    try {
      await this.loadManifest();
      const c = await this.cache();
      if (!c) return;
      const want = new Set(['2k', '1k'].flatMap((r) => this.files(r).map((f) => f.key)));
      const have = new Set();
      for (const req of await c.keys()) { const u = new URL(req.url); const k = u.pathname + u.search; if (want.has(k)) have.add(k); else await c.delete(req); }
      for (const r of ['2k', '1k']) this.cachedBytes[r] = this.files(r).filter((f) => have.has(f.key)).reduce((s, f) => s + f.bytes, 0);
    } catch { /* offline, or no pack on this server */ }
  }
  totalBytes(res) { return this.manifest?.bytes?.[res] || 0; }

  // the player's choice: 'auto', 'off' (the files kept), '2k' / '1k' on (downloaded first if they aren't)
  async choose(choice) {
    this.choice = choice;
    if (choice === 'auto') localStorage.removeItem(KEY); else localStorage.setItem(KEY, choice);
    if (choice === 'auto' && this.res === AUTO_RES) { this.onChange(this.state); return; }   // (Auto's own size is on already, or on its way: it stays)
    const res = this.res = choice === '2k' || choice === '1k' ? choice : '', run = ++this.run;
    this.watchAuto();
    if (!res) { this.dropGpu(); this.set('off'); await this.survey(); this.onChange(this.state); return; }
    await this.start(run);
  }
  // delete the downloaded files (and switch off)
  async remove() {
    this.choice = 'off'; this.res = ''; localStorage.setItem(KEY, 'off'); localStorage.removeItem(AUTO_KEY); this.run++;   // (off, not Auto: that would fetch them again)
    this.watchAuto();
    this.dropGpu(); this.prepared = null;
    if (typeof caches !== 'undefined') await caches.delete(CACHE).catch(() => {});
    this.cachedBytes = { '2k': 0, '1k': 0 };
    this.set('off');
  }
  // page load: carry on with what the player chose last time
  resume() {
    if (this.res) this.start(++this.run); else this.survey().then(() => this.onChange(this.state));
    this.watchAuto();
  }
  // Auto: once a second until the pack is wanted here (AutoWait), then on for the rest of the session
  watchAuto() {
    clearInterval(this.autoTimer); this.autoTimer = 0;
    if (this.choice !== 'auto' || this.res) return;
    const wait = new AutoWait(localStorage.getItem(AUTO_KEY) === '1');
    this.autoTimer = setInterval(() => {
      if (document.hidden || !this.renderer || !wait.tick(this.autoOk(), this.busy())) return;
      clearInterval(this.autoTimer); this.autoTimer = 0;
      this.res = AUTO_RES;
      this.start(++this.run);
    }, 1000);
  }

  async start(run) {
    const res = this.res;
    try {
      this.set('checking');
      await this.loadManifest();
      if (!this.renderer && !(await this.waitRenderer(run))) return;
      if (!this.renderer.hdFormat()) { this.set('unsupported', { why: 'this browser can\'t read texture arrays' }); return; }
      if (this.prepared?.res === res) { this.install(); return; }
      const blobs = await this.download(run, res);
      if (!blobs || run !== this.run) return;
      await this.prepare(run, res, blobs);
      if (run !== this.run) return;
      this.install();
    } catch (e) {
      if (run !== this.run) return;
      console.warn('HD textures:', e);
      this.set('error', { msg: String(e?.message || e) });
      setTimeout(() => { if (run === this.run && this.res) this.start(++this.run); }, 30000);   // (try again in a while: a dropped connection)
    }
  }
  waitRenderer(run) {
    return new Promise((resolve) => { const t = setInterval(() => { if (run !== this.run) { clearInterval(t); resolve(false); } else if (this.renderer) { clearInterval(t); resolve(true); } }, 250); });
  }

  // every file into the cache, then all of them as blobs; null if the choice changed meanwhile
  async download(run, res) {
    const list = this.files(res), c = await this.cache(), total = list.reduce((s, f) => s + f.bytes, 0);
    const blobs = new Array(list.length);
    let got = 0;
    for (let i = 0; i < list.length; i++) { const hit = c && (await c.match(list[i].key)); if (hit) { blobs[i] = await hit.blob(); got += list[i].bytes; } }
    const todo = list.map((f, i) => i).filter((i) => !blobs[i]);
    if (todo.length) this.set('downloading', { got, total, res });
    let next = 0, failed = null;
    const worker = async (lane) => {
      while (next < todo.length && run === this.run && !failed) {
        if (lane > 0 && this.busy()) { await new Promise((r) => setTimeout(r, 1000)); continue; }   // in play: one at a time
        const i = todo[next++], f = list[i];
        try {
          const r = await fetch(f.url, { priority: 'low', cache: 'no-cache' });
          if (!r.ok) throw new Error(`${f.url} ${r.status}`);
          const b = await r.blob();
          if (c) await c.put(f.key, new Response(b, { headers: { 'Content-Type': 'image/webp' } })).catch(() => {});
          blobs[i] = b; got += f.bytes;
          if (run === this.run) this.set('downloading', { got, total, res });
        } catch (e) { failed = e; }
      }
    };
    await Promise.all([0, 1, 2].map(worker));
    if (failed) throw failed;
    if (run !== this.run) return null;
    this.cachedBytes[res] = total;
    return blobs;
  }

  // decoded and compressed in workers (two where the device has the cores), each map's mip levels kept for the upload
  async prepare(run, res, blobs) {
    const fmt = this.renderer.hdFormat(), size = res === '2k' ? 2048 : 1024;
    const n = Math.max(1, Math.min(2, (navigator.hardwareConcurrency || 2) - 2));
    const workers = Array.from({ length: n }, () => new Worker(pinned('/js/hdtex-worker.js'), { type: 'module' }));
    const out = HD_LAYERS.map(() => ({ a: null, n: null }));
    let done = 0, next = 0, failed = null;
    this.set('preparing', { done, total: blobs.length, res });
    try {
      await Promise.all(workers.map((w) => (async () => {
        while (next < blobs.length && run === this.run && !failed) {
          const i = next++;
          const r = await new Promise((resolve) => { w.onmessage = ({ data }) => resolve(data); w.postMessage({ blob: blobs[i], fmt: fmt === 'rgba8' ? null : fmt, size }); });
          if (r.error) { failed = new Error(r.error); break; }
          out[i >> 1][i & 1 ? 'n' : 'a'] = r.levels;
          done++;
          if (run === this.run) this.set('preparing', { done, total: blobs.length, res });
        }
      })()));
    } finally { workers.forEach((w) => w.terminate()); }
    if (failed) throw failed;
    if (run !== this.run) return;
    const info = new Float32Array(HD_LAYERS.length * 4);
    HD_LAYERS.forEach((name, i) => { const l = this.manifest.layers.find((x) => x.name === name); info.set([...l.mean, 1 / l.metres], i * 4); });
    this.prepared = { res, fmt, size, layers: out, info };
  }

  attach(renderer) {
    if (this.renderer === renderer) return;
    this.renderer = renderer;
    if (this.prepared && this.res === this.prepared.res) this.install();
  }
  // onto the GPU (half a megabyte a frame: a 2K level is 4 MB) and eased in
  async install() {
    const R = this.renderer, P = this.prepared, run = this.run;
    if (!R || !P) return;
    const gpu = R.hdBegin(P.size, HD_LAYERS.length, P.fmt);
    for (let i = 0; i < P.layers.length; i++) {
      if (run !== this.run || R !== this.renderer) return;
      await R.hdLayer(i, 0, P.layers[i].a); if (run === this.run && R === this.renderer) await R.hdLayer(i, 1, P.layers[i].n);
    }
    if (run !== this.run || R !== this.renderer) return;
    R.hdOn(P.info);
    if (this.choice === 'auto') localStorage.setItem(AUTO_KEY, '1');
    this.set('on', { res: P.res, fmt: P.fmt, gpuMB: Math.round(gpu / 1048576) });
  }
  dropGpu() { this.renderer?.hdOff(); }

  // the settings' note under the choice
  note() {
    const s = this.state, m = this.manifest;
    if (this.choice === 'auto' && s.phase === 'off') return 'Photographed ground, rock, snow, roads and walls. Auto adds the 1K set by itself on a computer that runs the High preset with room to spare.';
    switch (s.phase) {
      case 'off': {
        const have = Object.entries(this.cachedBytes).filter(([r, b]) => b && b >= this.totalBytes(r)).map(([r]) => r.toUpperCase());
        return have.length ? `Off · ${have.join(' and ')} downloaded, ready to switch on` : `Photographed ground, rock, snow, roads and walls. Downloads in the background${m ? ` (2K ${MB(m.bytes['2k'])}, 1K ${MB(m.bytes['1k'])})` : ''} and switches on when complete.`;
      }
      case 'checking': return 'Checking…';
      case 'downloading': return `Downloading ${Math.floor((s.got / Math.max(1, s.total)) * 100)}% · ${MB(s.got)} of ${MB(s.total)} — switches on when complete`;
      case 'preparing': return `Preparing for the graphics card · ${s.done} of ${s.total}`;
      case 'on': return `On · ${s.res.toUpperCase()} · ${HD_LAYERS.length} surfaces · ${s.fmt === 'rgba8' ? 'uncompressed' : s.fmt.toUpperCase()}, ~${s.gpuMB} MB of graphics memory`;
      case 'unsupported': return `Not available: ${s.why}`;
      case 'error': return `Download stopped (${s.msg}): trying again shortly`;
      default: return '';
    }
  }
}
