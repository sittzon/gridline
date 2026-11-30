// Rebuild a few meshes and put them in the game, in one step, without the full build (~15 min) or a whole set:
//   npm run model -- build <target>...   targets: a mesh (gun_pistol_poly), a model-lab asset (weapon:pistol, prop:barrel,
//                                        veh:tank) or /regexp/ over mesh names; its levels come along
//   npm run model -- list [filter]       each builder, what it makes and how long it takes alone
//   npm run model -- index               work the index out again (~4 min)
// build runs only the builders that make those meshes (build_models.py --builders), exports only them (--keep: the
// detail levels and baked shading of those alone) into a scratch directory and appends them to public/models
// (append-meshes.js --replace: every other mesh kept to the byte, the new ones' hidden triangles culled). A model lab
// that's open swaps them in at once (server.js watches public/models).
// Which builder makes which mesh is in mesh-index.json beside this (build_models.py --index: every builder run alone,
// what it added and how long it took); it's worked out again on its own when a name asked for isn't in it.
// BLENDER: the Blender binary, default `blender` on the PATH.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readModels } from './model-packs.js';

const HERE = dirname(fileURLToPath(import.meta.url)), ROOT = join(HERE, '..', '..');
const INDEX = join(HERE, 'mesh-index.json'), SCRIPT = join(HERE, 'build_models.py'), MODELS = join(ROOT, 'public/models');
const BLENDER = process.env.BLENDER || 'blender';
const LEVEL = /_l[12]$/;
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function blender(args, quiet = true) {
  const r = spawnSync(BLENDER, ['-b', '--factory-startup', '--python', SCRIPT, '--', ...args], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 28 });
  if (r.error) throw new Error(`can't run Blender (${BLENDER}): ${r.error.message}`);
  const out = r.stdout + r.stderr;
  if (r.status !== 0 || /Traceback|Error:/.test(out)) { process.stderr.write(out.split('\n').slice(-40).join('\n') + '\n'); throw new Error(`Blender failed (exit ${r.status})`); }
  if (!quiet) process.stdout.write(out);
  return out;
}

function makeIndex() {
  console.log('working out which builder makes which mesh (every builder once, ~4 min)...');
  const t0 = Date.now(), dir = mkdtempSync(join(tmpdir(), 'gl-index-'));
  try { blender([dir, '--index', INDEX]); } finally { rmSync(dir, { recursive: true, force: true }); }
  console.log(`index written (${Math.round((Date.now() - t0) / 1000)} s): ${INDEX}`);
  return readIndex();
}
const readIndex = () => (existsSync(INDEX) ? JSON.parse(readFileSync(INDEX, 'utf8')) : null);
const builderOf = (index) => { const m = new Map(); for (const [b, e] of Object.entries(index)) for (const n of e.meshes) m.set(n, b); return m; };

// targets -> base mesh names, and the regexps among them (passed on as they are, so meshes the index doesn't know yet
// - new ones from the same builders - come along)
async function resolve(targets, index) {
  const names = new Set(), missing = [], all = [...builderOf(index).keys()], patterns = [];
  for (const t of targets) {
    if (/^\/.*\/$/.test(t)) {   // a regexp over the meshes' names
      const re = new RegExp(t.slice(1, -1)), hit = all.filter((n) => re.test(n));
      if (hit.length) { hit.forEach((n) => names.add(n)); patterns.push(t.slice(1, -1)); } else missing.push(t);
    } else if (t.includes(':')) {   // a model-lab asset: its meshes, as checks.js groups them
      const { checkMeshes } = await import('../model-lab/checks.js');
      const a = checkMeshes(ROOT).find((x) => x.id === t);
      if (!a) throw new Error(`no asset ${t} (the model lab's ids: weapon:pistol, prop:barrel, veh:tank, ...)`);
      a.meshes.forEach((n) => names.add(n));
    } else {
      const n = t.replace(LEVEL, '');
      if (all.includes(n)) names.add(n); else missing.push(t);
    }
  }
  return { names: [...names], missing, patterns };
}

async function build(targets) {
  if (!targets.length) throw new Error('build what? a mesh, a model-lab asset (weapon:pistol) or /regexp/');
  let index = readIndex() || makeIndex();
  let { names, missing, patterns } = await resolve(targets, index);
  if (missing.length) {   // new meshes, or renamed: ask the script again
    console.log(`not in the index: ${missing.join(', ')}`);
    index = makeIndex();
    ({ names, missing, patterns } = await resolve(targets, index));
    if (missing.length) throw new Error(`no builder makes ${missing.join(', ')}`);
  }
  const by = builderOf(index), builders = [...new Set(names.map((n) => by.get(n)))];
  const est = builders.reduce((s, b) => s + (index[b].secs || 0), 0);
  console.log(`${names.length} mesh${names.length > 1 ? 'es' : ''} (${names.join(', ')}) from ${builders.join(', ')} (~${Math.round(est)} s to make, then levels and shading)`);
  const t0 = Date.now(), dir = mkdtempSync(join(tmpdir(), 'gl-model-')), made = join(dir, 'made.json');
  try {
    const want = [...names.map((n) => `^${esc(n)}$`), ...patterns.map((p) => `(?:${p})`)].join('|');
    blender([dir, '--builders', builders.join(','), '--keep', want, '--index', made]);
    // what those builders made now goes into the index (new meshes, renamed ones), and what was built is what's put in
    const now = JSON.parse(readFileSync(made, 'utf8'));
    Object.assign(index, now); writeFileSync(INDEX, JSON.stringify(index, null, 1));
    const built = readModels(dir).meshes, before = readModels(MODELS).meshes, keepRe = new RegExp(want);
    const fresh = Object.keys(built).filter((n) => !LEVEL.test(n) && !names.includes(n));
    if (fresh.length) console.log(`  new: ${fresh.join(', ')}`);
    names = [...new Set([...names, ...Object.keys(built).filter((n) => !LEVEL.test(n) && keepRe.test(n))])];
    const r = spawnSync(process.execPath, [join(HERE, 'append-meshes.js'), MODELS, dir, '--replace', `^(?:${names.map(esc).join('|')})(?:_l[12])?$`], { cwd: ROOT, encoding: 'utf8' });
    if (r.status !== 0) { process.stderr.write(r.stdout + r.stderr); throw new Error('append-meshes failed'); }
    const after = readModels(MODELS).meshes, tris = (m, n) => (m[n] ? m[n].ic / 3 : '-');
    for (const n of names) {
      const lv = ['', '_l1', '_l2'].map((s) => n + s);
      console.log(`  ${n.padEnd(24)} ${lv.map((x) => `${tris(before, x)} -> ${tris(after, x)}`).join('   ')}${built[n] ? '' : '   (not built?)'}`);
    }
    console.log(`done in ${((Date.now() - t0) / 1000).toFixed(1)} s (a model lab that's open has them now)`);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

function list(filter) {
  const index = readIndex() || makeIndex();
  for (const [b, e] of Object.entries(index)) {
    const ms = filter ? e.meshes.filter((n) => n.includes(filter)) : e.meshes;
    if (filter && !ms.length && !b.includes(filter)) continue;
    console.log(`${b.padEnd(24)} ${String(e.secs).padStart(5)} s  ${(filter ? ms : e.meshes).join(' ')}`);
  }
}

const [cmd, ...rest] = process.argv.slice(2);
try {
  if (cmd === 'build') await build(rest);
  else if (cmd === 'list') list(rest[0]);
  else if (cmd === 'index') makeIndex();
  else { console.log('usage: npm run model -- build <mesh | lab asset | /regexp/>... | list [filter] | index'); process.exitCode = cmd ? 1 : 0; }
} catch (e) { console.error(e.message); process.exitCode = 1; }
