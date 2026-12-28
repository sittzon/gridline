// The editor's maps as files in a folder (maps/, or the tests' own), for the editor on one's own machine:
//   <slug>.glmap, <slug>.glproject   a saved map (document.js)
//   .autosave.glproject              the work since the last save, for whoever opens the editor next
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync, renameSync, unlinkSync, readdirSync, statSync, mkdirSync } from 'node:fs';
import { mapFileOf, MAX_FILE } from '../../server/library.js';
import { Doc as Document } from './document.js';
import { Refused } from './model.js';

export const projectFileOf = (key, dir) => mapFileOf(key, dir).replace(/\.glmap$/, '.glproject');

function read(file) {
  try {
    const st = statSync(file);
    if (!st.isFile() || st.size > 2 * MAX_FILE) throw new Refused(`${file}: not a map file, or too big`);
    return new Uint8Array(readFileSync(file));
  } catch (e) {
    if (e.code === 'ENOENT') return null;
    throw e;
  }
}

export class DiskStore {
  constructor(dir) { this.dir = dir; this.near = false; }
  hash(bytes) { return createHash('sha256').update(bytes).digest('hex'); }
  list() {
    try { return readdirSync(this.dir).filter((f) => f.endsWith('.glmap')).map((f) => f.slice(0, -6)); } catch { return []; }   // no maps directory yet
  }
  // slug: document.js's keyOf has been through it, so [a-z0-9-]
  file(slug, kind) { return (kind === 'project' ? projectFileOf : mapFileOf)(`map:${slug}`, this.dir); }
  read(slug, kind) { return read(this.file(slug, kind)); }
  write(slug, map, project) {
    mkdirSync(this.dir, { recursive: true });
    // both written before either replaces what's there; the map goes last, since it's what a project is held to
    const tmp = `.${randomBytes(6).toString('hex')}.tmp`, todo = [[this.file(slug, 'project'), project], [this.file(slug, 'map'), map]];
    try {
      for (const [to, bytes] of todo) writeFileSync(to + tmp, bytes, { flag: 'wx' });
      for (const [to] of todo) renameSync(to + tmp, to);
    } catch (e) {
      for (const [to] of todo) try { unlinkSync(to + tmp); } catch { /* not written, or already in place */ }
      throw new Refused(`it couldn’t be saved: ${e.message}`);
    }
    return this.file(slug, 'map');
  }
  get keptFile() { return `${this.dir}/.autosave.glproject`; }
  kept() { return read(this.keptFile); }
  keep(bytes) {
    mkdirSync(this.dir, { recursive: true });
    const tmp = `${this.keptFile}.${randomBytes(4).toString('hex')}.tmp`;
    writeFileSync(tmp, bytes);
    renameSync(tmp, this.keptFile);
  }
  drop() { try { unlinkSync(this.keptFile); } catch { /* none */ } }
}

// a document whose maps are the files of a folder
export class Doc extends Document {
  constructor(dir) { super(new DiskStore(dir)); this.dir = dir; }
}
