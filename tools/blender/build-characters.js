// The character build in parallel: one Blender per class (build_characters.py --only <class> --part <dir>), a few at
// a time, then their pieces merged into one characters.{bin,json}. Each class's build is its own (its body, kit,
// cull, atlas, bake, levels and clips on its skeleton); only the first class's clips are the shared ones, and every
// other class keeps its own tracks (CLASS_TRACKS), as in a build of all of them in one process.
//   node tools/blender/build-characters.js [out=public/models] [--jobs 3] [--only a,b] [--fp] [-- <flags for the build>]
// --only builds those classes and keeps the others as they are in <out> (their bytes copied); the shared clips come
// from the first class's piece if it was built, else stay as they were. --fp then builds the rebuilt classes'
// first-person arms (--stage fparms; a full export drops them). Flush layers run on each piece before the merge, gait
// paces on the merged file.
// The cull (tools/model-lab/hidden.js) already takes most of the cores for each class, so this gains what Blender's
// own single-threaded work overlaps with the others' culls: three at a time is about as fast as more, on 10 cores.
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCRIPT = path.join(HERE, 'build_characters.py');
// the build's own order (CLASSES in build_characters.py, then KESSAR's): the first one's clips are the shared ones
export const ORDER = ['rifleman', 'medic', 'engineer', 'rifleman_k', 'medic_k', 'engineer_k'];
const BLENDER = process.env.BLENDER || (fs.existsSync('/Applications/Blender.app/Contents/MacOS/Blender') ? '/Applications/Blender.app/Contents/MacOS/Blender' : 'blender');

function run(cmd, args, log) {
  return new Promise((res, rej) => {
    const out = fs.openSync(log, 'w');
    const p = spawn(cmd, args, { stdio: ['ignore', out, out] });
    p.on('exit', (code) => { fs.closeSync(out); code === 0 ? res() : rej(new Error(`${path.basename(log)}: exit ${code} (see ${log})`)); });
    p.on('error', rej);
  });
}

const align = (blob) => { while (blob.length % 4) blob.push(0); };

// one manifest's meshes and clips copied onto the new bin: entries rewritten with the new offsets
export function merge(out, pieces, order = ORDER) {
  const have = fs.existsSync(path.join(out, 'characters.json'));
  const old = have ? { man: JSON.parse(fs.readFileSync(path.join(out, 'characters.json'))), bin: fs.readFileSync(path.join(out, 'characters.bin')) } : null;
  const first = order[0], head = pieces[first] || old;
  if (!head) throw new Error(`no shared clips: build ${first}, or have a characters.json in ${out}`);
  const chunks = []; let size = 0;
  const put = (buf) => { const pad = (4 - (size % 4)) % 4; if (pad) { chunks.push(Buffer.alloc(pad)); size += pad; } const at = size; chunks.push(buf); size += buf.length; return at; };
  const nb = head.man.boneNames.length;
  const man = { ...head.man, classes: {} };
  man.clips = Object.fromEntries(Object.entries(head.man.clips).map(([n, c]) => [n, { ...c, off: put(head.bin.subarray(c.off, c.off + c.frames * nb * 28)) }]));
  for (const cls of order) {
    const src = pieces[cls] || (old && old.man.classes[cls] ? old : null);
    if (!src) continue;
    if (pieces[cls] && pieces[cls].man.classes[cls].bones.map((b) => b.name).join() !== head.man.boneNames.join()) throw new Error(`${cls}: its skeleton's bones differ from the shared clips'`);
    const e = JSON.parse(JSON.stringify(src.man.classes[cls]));
    for (const l of e.lods) {
      l.vo = put(src.bin.subarray(l.vo, l.vo + l.vc * 32));
      l.io = put(src.bin.subarray(l.io, l.io + l.ic * (l.u32 ? 4 : 2)));
    }
    if (e.clips) for (const c of Object.values(e.clips)) c.off = put(src.bin.subarray(c.off, c.off + c.frames * c.bones.length * 28));
    man.classes[cls] = e;
  }
  fs.writeFileSync(path.join(out, 'characters.bin'), Buffer.concat(chunks, size));
  fs.writeFileSync(path.join(out, 'characters.json'), JSON.stringify(man));
  return { size, classes: Object.keys(man.classes) };
}

// --merge <dir>: the pieces a run left there (it keeps them when the merge fails) merged again, without building
async function mergeOnly(out, dir, only, fp, pass) {
  const pieces = {};
  for (const cls of only) if (fs.existsSync(path.join(dir, cls, 'characters.json'))) pieces[cls] = { man: JSON.parse(fs.readFileSync(path.join(dir, cls, 'characters.json'))), bin: fs.readFileSync(path.join(dir, cls, 'characters.bin')) };
  const m = merge(out, pieces);
  execFileSync('node', [path.join(HERE, '..', 'model-lab', 'gait.js'), '--write', '--dir', out], { stdio: 'inherit' });
  console.log(`merged ${Object.keys(pieces).join(', ')} into ${path.join(out, 'characters.bin')} (${(m.size / 1048576).toFixed(1)} MB)`);
  if (fp) await run(BLENDER, ['-b', '--python', SCRIPT, '--', out, '--stage', 'fparms', '--only', Object.keys(pieces).join(','), ...pass], path.join(dir, 'fparms.log'));
}

async function main() {
  const argv = process.argv.slice(2), dd = argv.indexOf('--'), own = dd < 0 ? argv : argv.slice(0, dd), pass = dd < 0 ? [] : argv.slice(dd + 1);
  const opt = (k, d) => { const i = own.indexOf(k); return i >= 0 ? own[i + 1] : d; };
  const out = path.resolve(own.find((a, i) => !a.startsWith('--') && !['--jobs', '--only', '--merge'].includes(own[i - 1])) || 'public/models');
  const jobs = Math.max(1, +opt('--jobs', 3));
  const only = opt('--only', null)?.split(',') ?? ORDER;
  for (const c of only) if (!ORDER.includes(c)) throw new Error(`no class ${c} (${ORDER.join(', ')})`);
  if (own.includes('--merge')) return mergeOnly(out, opt('--merge'), only, own.includes('--fp'), pass);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'chars-'));
  console.log(`building ${only.join(', ')}: ${jobs} at a time, pieces in ${tmp}`);
  const t0 = Date.now(), queue = [...only].sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b));
  const pieces = {};
  const worker = async () => {
    for (let cls; (cls = queue.shift());) {
      const dir = path.join(tmp, cls), t = Date.now();
      console.log(`  ${cls}: started`);
      await run(BLENDER, ['-b', '--python', SCRIPT, '--', out, '--only', cls, '--part', dir, ...pass], path.join(tmp, cls + '.log'));
      execFileSync('node', [path.join(HERE, 'flush-layers.js'), dir], { stdio: 'ignore' });
      pieces[cls] = { man: JSON.parse(fs.readFileSync(path.join(dir, 'characters.json'))), bin: fs.readFileSync(path.join(dir, 'characters.bin')) };
      console.log(`  ${cls}: done in ${((Date.now() - t) / 60000).toFixed(1)} min`);
    }
  };
  await Promise.all(Array.from({ length: Math.min(jobs, only.length) }, worker));
  const m = merge(out, pieces);
  execFileSync('node', [path.join(HERE, '..', 'model-lab', 'gait.js'), '--write', '--dir', out], { stdio: 'inherit' });
  console.log(`merged ${m.classes.join(', ')} into ${path.join(out, 'characters.bin')} (${(m.size / 1048576).toFixed(1)} MB) in ${((Date.now() - t0) / 60000).toFixed(1)} min`);
  if (own.includes('--fp')) {
    console.log('first-person arms...');
    await run(BLENDER, ['-b', '--python', SCRIPT, '--', out, '--stage', 'fparms', '--only', only.join(','), ...pass], path.join(tmp, 'fparms.log'));
    console.log(`  done in ${((Date.now() - t0) / 60000).toFixed(1)} min in all`);
  }
  fs.rmSync(tmp, { recursive: true, force: true });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main().catch((e) => { console.error(e.message); process.exit(1); });
