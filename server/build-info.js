// Which build this server runs: the git commit and branch, shown on the title (`/api/status`'s `build`). Read once at
// start from the checkout's own .git files (no git binary, no child process): HEAD, then the branch's ref, loose or in
// packed-refs. The Docker image has only those three pieces of .git (Dockerfile, .dockerignore), so the container knows
// the commit it was built from. GIT_COMMIT / GIT_BRANCH, when set, win (a deploy that builds without .git).

import { readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

const read = (p) => { try { return readFileSync(p, 'utf8').trim(); } catch { return null; } };
const HASH = /^[0-9a-f]{40}$/;

// { commit: 40 hex | null, short: 7 | null, branch: name | null } for the checkout at `root`
export function buildInfo(root, env = process.env) {
  let commit = null, branch = null;
  const gitDir = (() => {   // .git is a directory, or in a worktree a file naming one (`gitdir: ...`)
    const p = join(root, '.git');
    try { if (statSync(p).isDirectory()) return p; } catch { return null; }
    const m = /^gitdir:\s*(.+)$/m.exec(read(p) || '');
    return m ? resolve(root, m[1]) : null;
  })();
  if (gitDir) {
    const common = (() => { const c = read(join(gitDir, 'commondir')); return c ? resolve(gitDir, c) : gitDir; })();   // (a worktree's refs live in the main .git)
    const head = read(join(gitDir, 'HEAD')) || '';
    const ref = /^ref:\s*(\S+)$/.exec(head)?.[1];
    if (ref) {
      branch = ref.replace(/^refs\/heads\//, '');
      commit = read(join(gitDir, ref)) || read(join(common, ref));
      if (!commit) for (const line of (read(join(common, 'packed-refs')) || '').split('\n')) {
        const [h, name] = line.split(' ');
        if (name === ref) { commit = h; break; }
      }
    } else commit = head;   // (detached)
  }
  if (env.GIT_COMMIT) commit = String(env.GIT_COMMIT).trim().toLowerCase();
  if (env.GIT_BRANCH) branch = String(env.GIT_BRANCH).trim();
  if (commit && !HASH.test(commit) && !/^[0-9a-f]{7,40}$/.test(commit)) commit = null;
  if (branch && !/^[\w./-]{1,100}$/.test(branch)) branch = null;
  return { commit: commit || null, short: commit ? commit.slice(0, 7) : null, branch };
}
