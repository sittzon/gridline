// server/build-info.js: the commit and branch the title shows, read from .git's own files
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { buildInfo } from '../server/build-info.js';

const A = 'a'.repeat(40), B = '0123456789abcdef0123456789abcdef01234567';
function repo(files) {
  const root = mkdtempSync(join(tmpdir(), 'gl-build-'));
  for (const [p, text] of Object.entries(files)) { const f = join(root, p); mkdirSync(join(f, '..'), { recursive: true }); writeFileSync(f, text); }
  return root;
}

test('build info: the branch and its commit, loose or packed, detached, a worktree, the environment', () => {
  const none = {};
  let r = repo({ '.git/HEAD': 'ref: refs/heads/qa\n', '.git/refs/heads/qa': A + '\n' });
  assert.deepEqual(buildInfo(r, none), { commit: A, short: 'aaaaaaa', branch: 'qa' });
  rmSync(r, { recursive: true });

  r = repo({ '.git/HEAD': 'ref: refs/heads/main\n', '.git/packed-refs': `# pack-refs with: peeled\n${A} refs/heads/other\n${B} refs/heads/main\n` });
  assert.deepEqual(buildInfo(r, none), { commit: B, short: '0123456', branch: 'main' });
  rmSync(r, { recursive: true });

  r = repo({ '.git/HEAD': B + '\n' });
  assert.deepEqual(buildInfo(r, none), { commit: B, short: '0123456', branch: null });
  rmSync(r, { recursive: true });

  r = repo({ 'main/.git/refs/heads/feat': A, 'main/.git/worktrees/w/HEAD': 'ref: refs/heads/feat', 'main/.git/worktrees/w/commondir': '../..', 'w/.git': 'gitdir: ../main/.git/worktrees/w\n' });
  assert.deepEqual(buildInfo(join(r, 'w'), none), { commit: A, short: 'aaaaaaa', branch: 'feat' });
  rmSync(r, { recursive: true });

  r = repo({});   // no .git at all: unknown, unless the environment says
  assert.deepEqual(buildInfo(r, none), { commit: null, short: null, branch: null });
  assert.deepEqual(buildInfo(r, { GIT_COMMIT: B.toUpperCase(), GIT_BRANCH: 'qa' }), { commit: B, short: '0123456', branch: 'qa' });
  assert.deepEqual(buildInfo(r, { GIT_COMMIT: 'not a hash', GIT_BRANCH: 'bad branch;' }), { commit: null, short: null, branch: null });
  rmSync(r, { recursive: true });
});

test('build info: this checkout knows its own commit', () => {
  const b = buildInfo(join(fileURLToPath(import.meta.url), '..', '..'), {});
  assert.match(b.commit ?? '', /^[0-9a-f]{40}$/);
});
