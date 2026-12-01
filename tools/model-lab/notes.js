// The user's notes from the model lab (out/notes.json: a rating, tags, a note, the view and screenshots per asset) and
// the ones that have been dealt with (out/resolved.json: per asset, every note marked fixed, newest last, with when
// and what was done). A note marked fixed leaves notes.json, so the lab's list, its card and `checks.js --feedback`
// show only what's still open; it can be reopened (the lab's Undo, `checks.js --reopen`). Screenshots stay on disk.
// Used by the lab's server (server.js: /lab/api/resolve, /lab/api/reopen) and checks.js (--resolve, --reopen).
import { readFileSync, writeFileSync, renameSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export const OUT = process.env.MODEL_LAB_OUT || join(dirname(fileURLToPath(import.meta.url)), 'out');   // (MODEL_LAB_OUT: tests)
const read = (f, dflt) => { try { return JSON.parse(readFileSync(join(OUT, f), 'utf8')); } catch { return dflt; } };
const write = (f, v) => { mkdirSync(OUT, { recursive: true }); const p = join(OUT, f); writeFileSync(p + '.tmp', JSON.stringify(v, null, 2)); renameSync(p + '.tmp', p); };

export const readNotes = () => read('notes.json', {});
export const readResolved = () => read('resolved.json', {});

// mark an asset's note fixed: out of notes.json, onto its list in resolved.json. why: what was done (a line).
// Returns the entry, or null when the asset has no open note.
export function resolveNote(id, { why = '', by = 'lab' } = {}) {
  const notes = readNotes(), n = notes[id];
  if (!n) return null;
  const resolved = readResolved(), entry = { ...n, resolvedAt: new Date().toISOString(), why: String(why).slice(0, 2000), by };
  (resolved[id] ||= []).push(entry);
  write('resolved.json', resolved);   // (the archive first: a crash between the two keeps the note in both, never in neither)
  delete notes[id];
  write('notes.json', notes);
  return entry;
}

// put the last note marked fixed back as the open one (it wasn't fixed after all). null: nothing to reopen, or the
// asset has an open note again (a newer one is never overwritten)
export function reopenNote(id) {
  const notes = readNotes(), resolved = readResolved(), list = resolved[id];
  if (!list?.length || notes[id]) return null;
  const { resolvedAt, why, by, ...n } = list.pop();
  if (!list.length) delete resolved[id];
  notes[id] = n;
  write('notes.json', notes);
  write('resolved.json', resolved);
  return n;
}
