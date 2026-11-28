// Turns a generated music take into the game's looping score. Reads the "music" part of tools/sound/sources/recipe.json:
//   { "music": { "<id>": { "src": "<file stem>",      // a WAV in the source directory
//                          "loopStart": s, "loopEnd": s,   // the loop, in the source's seconds: the file plays from 0,
//                                                     // then loopStart..loopEnd round and round (pick them where the
//                                                     // music before loopEnd matches the music before loopStart)
//                          "xfade": 0.06,             // s: the last stretch before loopEnd blends into the music
//                                                     // before loopStart, so the jump lands on the same waveform
//                          "lufs": -16,               // integrated loudness of the file (EBU R128)
//                          "gain": 1 } } }            // carried into public/sounds/sounds.json
// Writes public/sounds/music_<id>.ogg (Opus) and .m4a (AAC), stereo 48 kHz: the source cut at loopEnd plus a short
// run-on of the loop's start (so a decoder's small offset still plays matching music past the end), and the manifest's
// "music" entry { file, loopStart, loopEnd, samples, gain } (samples: the file's length at 48 kHz, so a player can
// tell a decoder's priming from the music). The generator's sidecar is copied beside the recipe.
//   node tools/sound/music.js [--src <dir>] [--only id,id]   (default source dir: ~/audio-studio-mcp/outputs)
import { readFileSync, writeFileSync, existsSync, copyFileSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir, homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { readWav, encodeWav, loudness } from './analyze.js';

const HERE = dirname(fileURLToPath(import.meta.url)), ROOT = join(HERE, '..', '..');
const SOURCES = join(HERE, 'sources'), RECIPE = join(SOURCES, 'recipe.json');
const OUT = join(ROOT, 'public', 'sounds'), MANIFEST = join(OUT, 'sounds.json');
const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
const SRC = arg('--src') || join(homedir(), 'audio-studio-mcp', 'outputs');
const ONLY = arg('--only')?.split(',');
const RATE = 48000, RUN_ON = 0.25;

const recipe = JSON.parse(readFileSync(RECIPE, 'utf8'));
const manifest = existsSync(MANIFEST) ? JSON.parse(readFileSync(MANIFEST, 'utf8')) : { formats: ['ogg', 'm4a'], sounds: {} };
manifest.music ??= {};
const tmp = mkdtempSync(join(tmpdir(), 'gl-music-'));
try {
  for (const [id, m] of Object.entries(recipe.music || {})) {
    if (ONLY && !ONLY.includes(id)) continue;
    const src = join(SRC, `${m.src}.wav`), at48 = join(tmp, 'src.wav');
    execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-i', src, '-ar', String(RATE), '-ac', '2', '-c:a', 'pcm_f32le', at48]);
    const w = readWav(readFileSync(at48));
    const S = Math.round(m.loopStart * RATE), E = Math.round(m.loopEnd * RATE), X = Math.round((m.xfade ?? 0.06) * RATE);
    const run = Math.round(RUN_ON * RATE), n = E + run;
    const out = w.channels.map((c) => {
      const x = new Float32Array(n);
      x.set(c.subarray(0, E));
      for (let i = 0; i < X; i++) {   // equal-power blend into what comes before loopStart
        const a = (i + 1) / X, j = E - X + i;
        x[j] = c[j] * Math.cos(a * Math.PI / 2) + c[S - X + i] * Math.sin(a * Math.PI / 2);
      }
      x.set(c.subarray(S, S + run), E);
      return x;
    });
    const raw = join(tmp, 'cut.wav');
    writeFileSync(raw, encodeWav(out, RATE));
    // loudness: one linear gain to the target, peaks kept under -1 dBFS
    const { lufs } = await loudness(raw);
    let peak = 0; for (const c of out) for (const v of c) peak = Math.max(peak, Math.abs(v));
    const k = Math.min(10 ** (((m.lufs ?? -16) - lufs) / 20), 10 ** (-1 / 20) / peak);
    for (const c of out) for (let i = 0; i < c.length; i++) c[i] *= k;
    const wav = join(tmp, 'music.wav');
    writeFileSync(wav, encodeWav(out, RATE));
    const name = `music_${id}`;
    const ff = (...o) => execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-i', wav, '-ar', String(RATE), '-ac', '2', ...o]);
    ff('-c:a', 'libopus', '-b:a', '112k', join(OUT, `${name}.ogg`));
    ff('-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', join(OUT, `${name}.m4a`));
    if (existsSync(`${src}.json`)) copyFileSync(`${src}.json`, join(SOURCES, `${m.src}.json`));
    manifest.music[id] = { file: name, loopStart: S / RATE, loopEnd: E / RATE, samples: n, gain: m.gain ?? 1 };
    const kb = (f) => (statSync(join(OUT, f)).size / 1024).toFixed(0);
    console.log(`${name}: ${m.src} loop ${(S / RATE).toFixed(3)}-${(E / RATE).toFixed(3)} s, ${(n / RATE).toFixed(1)} s, ${lufs.toFixed(1)} -> ${(lufs + 20 * Math.log10(k)).toFixed(1)} LUFS, ogg ${kb(`${name}.ogg`)} KB, m4a ${kb(`${name}.m4a`)} KB`);
  }
} finally { rmSync(tmp, { recursive: true, force: true }); }
writeFileSync(MANIFEST, JSON.stringify(manifest, null, 2) + '\n');
