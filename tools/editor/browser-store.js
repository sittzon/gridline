// The editor's maps in the player's own browser (IndexedDB: there on a page over plain http too): what disk.js is for a folder.
// Each file under its name - <slug>.glmap, <slug>.glproject, and .kept for the work since the last save. The document asks at once
// (document.js), a database answers later: so a map's files are fetched before it's opened or saved over (ready), and what's
// written is on its way until `settled`.
import { sha256Hex } from '../../fieldkit/core/sha256.js';
import { Refused } from './model.js';

const NAME = 'gridline-editor', FILES = 'files', KEPT = '.kept';
const done = (req) => new Promise((resolve, reject) => { req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); });
const fileOf = (slug, kind) => `${slug}.${kind === 'project' ? 'glproject' : 'glmap'}`;

export class BrowserStore {
  // a browser that keeps nothing (its database refused): the work lives as long as the page, and `lasting` says so
  static async open() {
    const s = new BrowserStore();
    try {
      const ask = indexedDB.open(NAME, 1);
      ask.onupgradeneeded = () => ask.result.createObjectStore(FILES);
      s.db = await done(ask);
      s.db.onversionchange = () => s.db.close();
      await s.refresh();
      await s.fetch([KEPT]);
    } catch (e) { console.warn(`[editor] this browser keeps no maps: ${e?.message ?? e}`); s.db = null; }
    return s;
  }
  constructor() { this.near = true; this.db = null; this.names = new Set(); this.files = new Map(); this.writing = Promise.resolve(); this.failed = null; }
  get lasting() { return !!this.db; }

  // ---- what the document asks (at once)
  hash(bytes) { return sha256Hex(bytes); }
  list() { return [...this.names].filter((f) => f.endsWith('.glmap')).map((f) => f.slice(0, -6)); }
  read(slug, kind) { return this.files.get(fileOf(slug, kind)) ?? null; }
  write(slug, map, project) { this.put({ [fileOf(slug, 'project')]: project, [fileOf(slug, 'map')]: map }); return slug; }
  kept() { return this.files.get(KEPT) ?? null; }
  keep(bytes) { this.put({ [KEPT]: bytes }); }
  drop() { this.put({ [KEPT]: null }); }

  // ---- the database (before and after)
  store(mode) { return this.db.transaction(FILES, mode).objectStore(FILES); }
  // which there are now: another tab may have saved one
  async refresh() { if (this.db) this.names = new Set(await done(this.store('readonly').getAllKeys())); }
  async fetch(names) {
    if (!this.db) return;
    const at = this.store('readonly'), got = await Promise.all(names.map((n) => done(at.get(n))));
    names.forEach((n, i) => { if (got[i]) this.files.set(n, got[i]); else this.files.delete(n); });
  }
  // a map's two files here, as they are now; no others are held on to
  async ready(slug) {
    await this.settled();
    if (!this.db) return;
    for (const f of this.files.keys()) if (f !== KEPT) this.files.delete(f);
    await Promise.all([this.refresh(), this.fetch([fileOf(slug, 'map'), fileOf(slug, 'project')])]);
  }
  remove(slug) { this.put({ [fileOf(slug, 'map')]: null, [fileOf(slug, 'project')]: null }); }
  // all of them or none, in one transaction (null: taken away)
  put(files) {
    for (const [n, bytes] of Object.entries(files)) if (bytes) { this.files.set(n, bytes); this.names.add(n); } else { this.files.delete(n); this.names.delete(n); }
    if (!this.db) return;
    this.writing = this.writing.then(() => new Promise((resolve, reject) => {
      const t = this.db.transaction(FILES, 'readwrite'), at = t.objectStore(FILES);
      t.oncomplete = resolve; t.onabort = t.onerror = () => reject(t.error);
      for (const [n, bytes] of Object.entries(files)) if (bytes) at.put(bytes, n); else at.delete(n);
    })).catch((e) => { this.failed = e; });
  }
  // what was written is there, or why not
  async settled() {
    await this.writing;
    if (!this.failed) return;
    const e = this.failed;
    this.failed = null;
    await this.refresh().catch(() => {});
    throw new Refused(e?.name === 'QuotaExceededError' ? 'this browser has no room left for it: download it as a file instead' : `this browser wouldn’t keep it (${e?.message ?? e}): download it as a file instead`);
  }
}
