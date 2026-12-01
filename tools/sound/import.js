// Turns generated source sounds into the game's sound files. Reads tools/sound/sources/recipe.json:
//   { "sounds": { "<id>": { "level": -18,        // RMS of the audible part, dBFS (then peaks held under -1 dBFS)
//                           "gain": 1, "rate": 0.04, "spread": 0.1,   // carried into public/sounds/sounds.json
//                           "takes": [ { "src": "<file stem>",        // a WAV in the source directory
//                                        "cut": "whole" | "peak",     // whole: the audible part; peak: the loudest
//                                                                     // single event (a cluster of hits with no gap)
//                                        "start": s, "end": s,        // written back after the first run, so a cut
//                                                                     // stays as it was; delete them to cut again
//                                        "max": s } ],                // peak: longest an event may run (default 0.5)
//                           "from": "onset",                  // whole cuts start at the attack, not the lead-in
//                           "kbps": 64,                     // Opus bitrate (long low rumbles do with less)
//                           "dir": "~/kokoro-tts-mcp/out/radio",  // where its takes are, if not the source dir
//                           "loop": true, "xfade": 0.4 } } }   // a sound played round and round (tracks, rotor, fire):
//                                                            // its take cut from start to end (default: the clip less
//                                                            // half a second each end), the last xfade s blended
//                                                            // into the first, equal power, no fades - a seamless loop
// For each take: the cut, mono, a 3 ms fade in and 25 ms fade out, levelled, then 48 kHz Opus (.ogg) and AAC (.m4a)
// into public/sounds/<id>_<n>.*. The generator's sidecar (prompt, seed, settings) is copied beside the recipe, so a
// source can be made again. Rewrites the "sounds" of public/sounds/sounds.json (its other fields are kept).
//   node tools/sound/import.js [--src <dir>] [--only id,id]   (default source dir: ~/audio-studio-mcp/outputs)
import { readFileSync, writeFileSync, existsSync, copyFileSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir, homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { readWav, encodeWav } from './analyze.js';

const HERE = dirname(fileURLToPath(import.meta.url)), ROOT = join(HERE, '..', '..');
const SOURCES = join(HERE, 'sources'), RECIPE = join(SOURCES, 'recipe.json');
const OUT = join(ROOT, 'public', 'sounds'), MANIFEST = join(OUT, 'sounds.json');
const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
const SRC = arg('--src') || join(homedir(), 'audio-studio-mcp', 'outputs');
const ONLY = arg('--only')?.split(',');
const FRAME = 0.005;   // s, the envelope's frame

const dbOf = (x) => 10 * Math.log10(x + 1e-12);
function envelope(x, rate) {   // dB power per frame
  const w = Math.round(rate * FRAME), env = [];
  for (let i = 0; i + w <= x.length; i += w) { let s = 0; for (let j = 0; j < w; j++) s += x[i + j] * x[i + j]; env.push(dbOf(s / w)); }
  return env;
}
// [start, end] in seconds
function findCut(env, take) {
  let pk = 0;
  for (let i = 1; i < env.length; i++) if (env[i] > env[pk]) pk = i;
  const top = env[pk];
  if (take.cut === 'whole') {
    let a = 0, b = env.length - 1;
    while (a < pk && env[a] < top - (take.from === 'onset' ? 20 : 45)) a++;   // onset: from the attack (no lead-in)
    while (b > pk && env[b] < top - 50) b--;
    return [Math.max(0, (a - 1) * FRAME), (b + 4) * FRAME];
  }
  // peak: the cluster round the loudest frame, bounded by gaps (40 ms before, 60 ms after) under top - 40 dB
  const quiet = (i) => env[i] < top - 40, run = (from, dir, n) => { for (let k = 0; k < n; k++) { const i = from + dir * k; if (i < 0 || i >= env.length || !quiet(i)) return false; } return true; };
  let a = pk; while (a > 0 && !run(a - 1, -1, 8)) a--;
  let b = pk; while (b < env.length - 1 && !run(b + 1, 1, 12)) b++;
  const max = (take.max ?? 0.5) / FRAME;
  if (b - a > max) { a = Math.max(a, pk - Math.round(0.06 / FRAME)); b = Math.min(b, a + max); }   // (too long a cluster: from just before the loudest frame, so the cut keeps it)
  return [Math.max(0, (a - 1) * FRAME), (b + 6) * FRAME];
}

const recipe = JSON.parse(readFileSync(RECIPE, 'utf8'));
const manifest = existsSync(MANIFEST) ? JSON.parse(readFileSync(MANIFEST, 'utf8')) : { formats: ['ogg', 'm4a'], sounds: {} };
const tmp = mkdtempSync(join(tmpdir(), 'gl-sounds-'));
let bytes = 0;
try {
  for (const [id, s] of Object.entries(recipe.sounds)) {
    if (ONLY && !ONLY.includes(id)) continue;
    const files = [], lengths = [];
    s.takes.forEach((take, n) => {
      const src = join(s.dir ? s.dir.replace(/^~(?=\/)/, homedir()) : SRC, `${take.src}.wav`);   // (a sound's own source directory: the voice callouts' Kokoro takes)
      const w = readWav(readFileSync(src));
      const mono = new Float32Array(w.channels[0].length);
      for (const c of w.channels) for (let i = 0; i < mono.length; i++) mono[i] += c[i] / w.channels.length;
      if (take.start == null || take.end == null) {
        if (s.loop) { take.start = 0.5; take.end = Math.round((mono.length / w.rate - 0.5) * 1000) / 1000; }
        else [take.start, take.end] = findCut(envelope(mono, w.rate), { from: s.from, ...take }).map((t) => Math.round(t * 1000) / 1000);
      }
      const a = Math.round(take.start * w.rate), b = Math.min(mono.length, Math.round(take.end * w.rate));
      let x = mono.slice(a, b);
      if (s.loop) {   // the tail blended into the head: played round, the end runs on into what follows the blend
        const n = Math.round((s.xfade ?? 0.4) * w.rate), L = x.length - n, y = x.slice(0, L);
        for (let i = 0; i < n; i++) { const u = (i + 0.5) / n; y[i] = x[i] * Math.sin(u * Math.PI / 2) + x[L + i] * Math.cos(u * Math.PI / 2); }
        x = y;
      } else {
        const fin = Math.round(0.003 * w.rate), fout = Math.min(x.length >> 1, Math.round(0.025 * w.rate));
        for (let i = 0; i < fin; i++) x[i] *= i / fin;
        for (let i = 0; i < fout; i++) x[x.length - 1 - i] *= i / fout;
      }
      // level: RMS of the frames within 30 dB of the loudest, to s.level; peaks under -1 dBFS
      const env = envelope(x, w.rate), top = Math.max(...env), loud = env.filter((e) => e > top - 30);
      const rms = dbOf(loud.reduce((t, e) => t + 10 ** (e / 10), 0) / loud.length);
      let k = 10 ** (((s.level ?? -18) - rms) / 20);
      let peak = 0; for (const v of x) peak = Math.max(peak, Math.abs(v));
      k = Math.min(k, 10 ** (-1 / 20) / peak);
      for (let i = 0; i < x.length; i++) x[i] *= k;
      const name = `${id}_${n + 1}`, wav = join(tmp, `${name}.wav`);
      writeFileSync(wav, encodeWav([x], w.rate));
      const ff = (...o) => execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-i', wav, '-ar', '48000', '-ac', '1', ...o]);
      ff('-c:a', 'libopus', '-b:a', `${s.kbps ?? 64}k`, join(OUT, `${name}.ogg`));
      ff('-c:a', 'aac', '-b:a', '96k', '-movflags', '+faststart', join(OUT, `${name}.m4a`));
      bytes += statSync(join(OUT, `${name}.ogg`)).size;
      if (existsSync(`${src}.json`)) copyFileSync(`${src}.json`, join(SOURCES, `${take.src}.json`));
      files.push(name); lengths.push(Math.round(x.length * 48000 / w.rate));
      console.log(`${name.padEnd(14)} ${take.src.padEnd(14)} ${take.start.toFixed(3)}-${take.end.toFixed(3)} s  ${(20 * Math.log10(k)).toFixed(1)} dB`);
    });
    for (let n = files.length + 1; existsSync(join(OUT, `${id}_${n}.ogg`)); n++) for (const e of ['ogg', 'm4a']) rmSync(join(OUT, `${id}_${n}.${e}`), { force: true });   // fewer takes than before
    manifest.sounds[id] = { files, gain: s.gain ?? 1, rate: s.rate ?? 0.04, spread: s.spread ?? 0.1, ...(s.loop ? { loop: true, samples: lengths } : {}) };   // (samples: each file's length at 48 kHz, so a decoder's priming can be stepped over)
  }
} finally { rmSync(tmp, { recursive: true, force: true }); }
writeFileSync(RECIPE, JSON.stringify(recipe, null, 2) + '\n');
writeFileSync(MANIFEST, JSON.stringify(manifest, null, 2) + '\n');
console.log(`${(bytes / 1024).toFixed(0)} KB of .ogg written this run`);
