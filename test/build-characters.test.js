// The parallel character build's merge (tools/blender/build-characters.js): per-class pieces, as build_characters.py
// --part writes them, put back together give the file a build of every class in one process writes, to the byte.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { merge } from '../tools/blender/build-characters.js';

const DIR = 'public/models';
const man = JSON.parse(fs.readFileSync(path.join(DIR, 'characters.json'))), bin = fs.readFileSync(path.join(DIR, 'characters.bin'));
const order = Object.keys(man.classes);

// a piece as --part writes it: the first class's has the shared clips, every class its levels and own tracks
function piece(cls, i) {
  const chunks = []; let size = 0;
  const put = (b) => { const pad = (4 - (size % 4)) % 4; if (pad) { chunks.push(Buffer.alloc(pad)); size += pad; } const at = size; chunks.push(b); size += b.length; return at; };
  const nb = man.boneNames.length, m = { ...man, clips: {}, classes: {} };
  if (i > 0) delete m.boneNames;   // (as --part writes them: the names come with the shared clips)
  if (i === 0) for (const [n, c] of Object.entries(man.clips)) m.clips[n] = { ...c, off: put(bin.subarray(c.off, c.off + c.frames * nb * 28)) };
  const e = JSON.parse(JSON.stringify(man.classes[cls]));
  for (const l of e.lods) { l.vo = put(bin.subarray(l.vo, l.vo + l.vc * 32)); l.io = put(bin.subarray(l.io, l.io + l.ic * (l.u32 ? 4 : 2))); }
  if (e.clips) for (const c of Object.values(e.clips)) c.off = put(bin.subarray(c.off, c.off + c.frames * c.bones.length * 28));
  m.classes[cls] = e;
  return { man: m, bin: Buffer.concat(chunks, size) };
}

test('the pieces merge back into the whole file', () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'chars-merge-'));
  try {
    merge(out, Object.fromEntries(order.map((c, i) => [c, piece(c, i)])), order);
    const got = JSON.parse(fs.readFileSync(path.join(out, 'characters.json'))), gotBin = fs.readFileSync(path.join(out, 'characters.bin'));
    assert.deepEqual(got, man);
    assert.ok(gotBin.equals(bin), 'the bin is the same to the byte');
  } finally { fs.rmSync(out, { recursive: true, force: true }); }
});

test('a class left out is copied from the file already there', () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'chars-merge-'));
  try {
    fs.copyFileSync(path.join(DIR, 'characters.json'), path.join(out, 'characters.json'));
    fs.copyFileSync(path.join(DIR, 'characters.bin'), path.join(out, 'characters.bin'));
    merge(out, { [order[2]]: piece(order[2], 2) }, order);
    const got = JSON.parse(fs.readFileSync(path.join(out, 'characters.json'))), gotBin = fs.readFileSync(path.join(out, 'characters.bin'));
    assert.deepEqual(got, man);
    assert.ok(gotBin.equals(bin));
  } finally { fs.rmSync(out, { recursive: true, force: true }); }
});
