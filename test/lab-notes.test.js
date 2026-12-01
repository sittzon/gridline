// Model lab notes marked fixed (tools/model-lab/notes.js, checks.js --resolve / --reopen): out of the open feedback
// into resolved.json, and back.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

test('a note marked fixed leaves the open notes, is kept with what was done, and can be reopened', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'gl-labnotes-'));
  try {
    process.env.MODEL_LAB_OUT = dir;
    const N = await import(`../tools/model-lab/notes.js?t=${Date.now()}`);
    writeFileSync(join(dir, 'notes.json'), JSON.stringify({ 'clip:drive': { rating: 2, tags: [], text: 'hands on the wheel', shots: [] }, 'weapon:pistol': { rating: null, tags: ['seams'], text: 'slide gap', shots: [] } }));
    const e = N.resolveNote('clip:drive', { why: 'grip targets on the wheel', by: 'test' });
    assert.equal(e.text, 'hands on the wheel'); assert.equal(e.why, 'grip targets on the wheel');
    assert.deepEqual(Object.keys(N.readNotes()), ['weapon:pistol']);
    assert.equal(N.readResolved()['clip:drive'].length, 1);
    assert.equal(N.resolveNote('clip:drive'), null, 'nothing open to resolve');
    assert.equal(N.reopenNote('clip:drive').text, 'hands on the wheel');
    assert.ok(N.readNotes()['clip:drive'] && !N.readResolved()['clip:drive']);
    // the command line: --resolve, --resolved
    const run = (...a) => execFileSync(process.execPath, ['tools/model-lab/checks.js', ...a], { env: { ...process.env, MODEL_LAB_OUT: dir }, encoding: 'utf8' });
    assert.match(run('--resolve', 'weapon:pistol', '--why', 'slide moved 0.8 mm'), /marked fixed: weapon:pistol/);
    assert.match(run('--resolved'), /weapon:pistol: slide gap\n\s+fixed: slide moved 0.8 mm/);
    assert.deepEqual(Object.keys(JSON.parse(readFileSync(join(dir, 'notes.json'), 'utf8'))), ['clip:drive']);
  } finally { delete process.env.MODEL_LAB_OUT; rmSync(dir, { recursive: true, force: true }); }
});
