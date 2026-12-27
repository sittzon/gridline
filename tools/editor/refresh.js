#!/usr/bin/env node
// Brings a level editor project's land up to date with the generator: a project keeps the land it was started from (its base), so
// what's been made better in the generator since (the Coast's stair up to the outlook) doesn't reach it by itself.
//
//   npm run refresh-map -- <slug> [--dir maps]     e.g. npm run refresh-map -- coast
//
// The land is built afresh from the level the project says it came from and the project's own edits are made on it again. Nothing
// is written unless everything the edits speak of is still there, where it was, under its own name; the two files as they were are
// kept in maps/.before/. Stop the editor first: it has the old land in hand, and would save that over this.
import { copyFileSync, mkdirSync, existsSync } from 'node:fs';
import { Doc, projectFileOf } from './document.js';
import { readEdits, openBase } from './model.js';
import { MAPS_DIR, mapFileOf } from '../../server/library.js';

const round = (v) => (typeof v === 'number' ? Math.round(v * 1000) / 1000 : v);
const same = (a, b) => JSON.stringify(a, (k, v) => round(v)) === JSON.stringify(b, (k, v) => round(v));
const sizeOf = (base, o) => [o.kind, o.label, o.x0, o.x1, o.z0, o.z1, o.y0, o.y1, o.boxes.map((id) => [base.live.boxes[id].kind, ...base.live.boxes[id].min, ...base.live.boxes[id].max])];

// { changed: the objects that aren't what they were, doc: the project on its new land (not saved) } or { why }
export function refresh(slug, dir = MAPS_DIR) {
  const doc = new Doc(dir);
  doc.open({ slug });
  if (doc.note) return { why: doc.note };
  if (doc.origin.slug !== undefined) return { why: `${slug} was started from a saved map, not from land the generator makes` };
  const kept = doc.recoverable();
  if (kept?.name === slug) return { why: `there’s unsaved work on ${slug} kept from ${new Date(kept.time).toLocaleString()}: open it in the editor and save it first (or save over it)` };
  const fresh = new Doc(dir);
  fresh.open(doc.origin);
  const A = doc.base, B = fresh.base, a = A.objects.list, b = B.objects.list;
  if (Buffer.compare(A.bytes, B.bytes) === 0) return { changed: [], doc: null };
  if (a.length !== b.length || A.roadCount !== B.roadCount || A.streetCount !== B.streetCount) return { why: 'the land has other things on it now, and the project’s edits can’t be told where to go' };
  const changed = a.filter((o, i) => !same(sizeOf(A, o), sizeOf(B, b[i])));
  // (what the edits speak of by name must be what it was; flags, HQs, vehicles and roads go by their places in the lists)
  const e = doc.edits, spoken = new Set([...e.gone, ...Object.keys(e.at), ...Object.keys(e.looks ?? {}), ...e.added.map((x) => x.copy).filter(Boolean)]);
  const lost = changed.filter((o) => spoken.has(o.uid));
  if (lost.length) return { why: `edited here, and different now: ${lost.map((o) => o.label.toLowerCase()).join(', ')}` };
  for (const k of ['flags', 'hqs', 'spawns']) if (!same(A.edits[k], openBase(B.bytes, doc.built.data.vehicleSpawns).edits[k])) return { why: `the ${k === 'spawns' ? 'vehicles' : k} stand elsewhere now` };
  if (!same(doc.rules, fresh.rules)) return { why: 'the level’s own rules are others now' };
  const edits = readEdits(openBase(B.bytes, doc.built.data.vehicleSpawns), e), { disk, origin } = doc;
  doc.begin(B.bytes, { origin, edits, slug, disk, stood: doc.built.data.vehicleSpawns });
  if (doc.built.wrong) return { why: `the game couldn’t play it: ${doc.built.wrong}` };
  return { changed, doc };
}

if (import.meta.main ?? process.argv[1]?.endsWith('refresh.js')) {
  const args = process.argv.slice(2), d = args.indexOf('--dir'), dir = d < 0 ? MAPS_DIR : args.splice(d, 2)[1], slug = args[0];
  if (args.length !== 1 || !dir || slug.startsWith('--')) { console.error('usage: npm run refresh-map -- <slug> [--dir maps]'); process.exit(1); }
  try {
    const { why, changed, doc } = refresh(slug, dir);
    if (why) { console.error(`${slug} is as it was: ${why}`); process.exit(1); }
    if (!doc) { console.log(`${slug} is up to date already`); process.exit(0); }
    const before = `${dir}/.before`, stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    mkdirSync(before, { recursive: true });
    for (const [f, ext] of [[mapFileOf(doc.key, dir), 'glmap'], [projectFileOf(doc.key, dir), 'glproject']]) if (existsSync(f)) copyFileSync(f, `${before}/${slug}-${stamp}.${ext}`);
    doc.save(slug);
    console.log(`${slug}: brought up to date, every edit kept (${changed.length ? changed.map((o) => `${o.label.toLowerCase()} at ${Math.round((o.x0 + o.x1) / 2)}, ${Math.round((o.z0 + o.z1) / 2)}`).slice(0, 8).join('; ') : 'the ground alone'}).`);
    console.log(`As it was: ${before}/${slug}-${stamp}.glmap and .glproject`);
  } catch (e) { console.error(`${slug} is as it was: ${e.message}`); process.exit(1); }
}
