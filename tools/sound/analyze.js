// Sound analysis for the sound lab: reads a WAV (16/24-bit PCM or 32-bit float), measures it in plain JS (peak, RMS,
// attack, tail, octave-band energy, spectral centroid) and with ffmpeg (EBU R128 loudness, true peak), and draws a
// spectrogram and a waveform as PNG. Also a CLI: node tools/sound/analyze.js file.wav [--png out-prefix]
import { readFileSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
const run = promisify(execFile);

export function readWav(buf) {
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') throw new Error('not a WAV file');
  let p = 12, fmt = null, data = null;
  while (p + 8 <= buf.length) {
    const id = buf.toString('ascii', p, p + 4), len = buf.readUInt32LE(p + 4), body = p + 8;
    if (id === 'fmt ') fmt = { format: buf.readUInt16LE(body), channels: buf.readUInt16LE(body + 2), rate: buf.readUInt32LE(body + 4), bits: buf.readUInt16LE(body + 14) };
    else if (id === 'data') data = buf.subarray(body, body + len);
    p = body + len + (len & 1);
  }
  if (!fmt || !data) throw new Error('WAV without fmt or data');
  const { channels, bits } = fmt, float = fmt.format === 3 || (fmt.format === 0xfffe && bits === 32);
  const step = bits / 8, n = Math.floor(data.length / (step * channels));
  const ch = Array.from({ length: channels }, () => new Float32Array(n));
  for (let i = 0; i < n; i++) for (let c = 0; c < channels; c++) {
    const o = (i * channels + c) * step;
    ch[c][i] = float ? data.readFloatLE(o) : bits === 16 ? data.readInt16LE(o) / 32768 : bits === 24 ? data.readIntLE(o, 3) / 8388608 : data.readInt32LE(o) / 2147483648;
  }
  return { rate: fmt.rate, channels: ch };
}

export function encodeWav(channels, rate) {   // 32-bit float
  const n = channels[0].length, nc = channels.length, buf = Buffer.alloc(44 + n * nc * 4);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * nc * 4, 4); buf.write('WAVEfmt ', 8);
  buf.writeUInt32LE(16, 16); buf.writeUInt16LE(3, 20); buf.writeUInt16LE(nc, 22); buf.writeUInt32LE(rate, 24);
  buf.writeUInt32LE(rate * nc * 4, 28); buf.writeUInt16LE(nc * 4, 32); buf.writeUInt16LE(32, 34);
  buf.write('data', 36); buf.writeUInt32LE(n * nc * 4, 40);
  for (let i = 0; i < n; i++) for (let c = 0; c < nc; c++) buf.writeFloatLE(channels[c][i], 44 + (i * nc + c) * 4);
  return buf;
}

export function encodeWav16(channels, rate) {   // 16-bit PCM with TPDF dither: plays in every browser (Safari has no float WAV)
  const n = channels[0].length, nc = channels.length, buf = Buffer.alloc(44 + n * nc * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * nc * 2, 4); buf.write('WAVEfmt ', 8);
  buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(nc, 22); buf.writeUInt32LE(rate, 24);
  buf.writeUInt32LE(rate * nc * 2, 28); buf.writeUInt16LE(nc * 2, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(n * nc * 2, 40);
  for (let i = 0; i < n; i++) for (let c = 0; c < nc; c++) {
    const v = Math.round(channels[c][i] * 32767 + Math.random() - Math.random());
    buf.writeInt16LE(Math.max(-32768, Math.min(32767, v)), 44 + (i * nc + c) * 2);
  }
  return buf;
}

const db = (x) => (x > 0 ? 20 * Math.log10(x) : -Infinity);
const r1 = (x) => (Number.isFinite(x) ? Math.round(x * 10) / 10 : null);

function fft(re, im) {   // in place, radix 2
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let b = n >> 1;
    for (; j & b; b >>= 1) j ^= b;
    j ^= b;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const a = -2 * Math.PI / len, wr = Math.cos(a), wi = Math.sin(a);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const ur = re[i + k], ui = im[i + k], j = i + k + len / 2;
        const vr = re[j] * cr - im[j] * ci, vi = re[j] * ci + im[j] * cr;
        re[i + k] = ur + vr; im[i + k] = ui + vi; re[j] = ur - vr; im[j] = ui - vi;
        const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
      }
    }
  }
}

export const BANDS = [31, 63, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];   // octave centres

// Measurements in plain JS
export function measure({ rate, channels }) {
  const n = channels[0].length, mono = new Float32Array(n);
  let peak = 0, sq = 0, clipped = 0;
  for (const ch of channels) for (let i = 0; i < n; i++) {
    const v = ch[i], a = Math.abs(v);
    mono[i] += v / channels.length; sq += v * v;
    if (a > peak) peak = a;
    if (a >= 0.999) clipped++;
  }
  // envelope in 5 ms windows
  const w = Math.max(1, Math.round(rate * 0.005)), env = [];
  for (let i = 0; i < n; i += w) { let m = 0; for (let k = i; k < Math.min(n, i + w); k++) m = Math.max(m, Math.abs(mono[k])); env.push(m); }
  const ePeak = Math.max(...env, 1e-9), iPeak = env.indexOf(ePeak);
  const onset = env.findIndex((e) => e > ePeak * 0.03), attack = env.findIndex((e) => e >= ePeak * 0.9);
  let end = env.length - 1;
  while (end > 0 && env[end] < ePeak * 0.001) end--;   // -60 dB below the peak
  // spectrum: average power over 4096-point Hann windows
  const N = 4096, spec = new Float64Array(N / 2), re = new Float64Array(N), im = new Float64Array(N);
  let frames = 0;
  for (let s = 0; s + N <= Math.max(n, N); s += N / 2) {
    for (let k = 0; k < N; k++) { re[k] = (mono[s + k] || 0) * (0.5 - 0.5 * Math.cos(2 * Math.PI * k / (N - 1))); im[k] = 0; }
    fft(re, im);
    for (let k = 0; k < N / 2; k++) spec[k] += re[k] * re[k] + im[k] * im[k];
    frames++;
  }
  let total = 0, cen = 0;
  const band = BANDS.map(() => 0);
  for (let k = 1; k < N / 2; k++) {
    const f = k * rate / N, p = spec[k] / frames;
    total += p; cen += p * f;
    const b = BANDS.findIndex((c) => f < c * Math.SQRT2);
    band[b < 0 ? BANDS.length - 1 : b] += p;
  }
  const ms = (i) => (i < 0 ? null : Math.round(i * w / rate * 1000));
  return {
    seconds: r1(n / rate * 10) / 10, rate,
    peakDb: r1(db(peak)), rmsDb: r1(db(Math.sqrt(sq / (n * channels.length)))), clippedSamples: clipped,
    onsetMs: ms(onset), attackMs: onset < 0 ? null : ms(attack - onset), peakAtMs: ms(iPeak), tailMs: ms(end - Math.max(0, iPeak)),
    centroidHz: Math.round(cen / Math.max(total, 1e-30)),
    bands: Object.fromEntries(BANDS.map((c, i) => [c >= 1000 ? `${c / 1000}k` : `${c}`, r1(10 * Math.log10(Math.max(band[i] / Math.max(total, 1e-30), 1e-12)))])),   // dB of the total
  };
}

// EBU R128 loudness and true peak, from ffmpeg
export async function loudness(file) {
  try {
    const { stderr } = await run('ffmpeg', ['-hide_banner', '-nostats', '-i', file, '-af', 'ebur128=peak=true', '-f', 'null', '-'], { maxBuffer: 64 << 20 });
    const sum = stderr.slice(stderr.lastIndexOf('Summary:'));
    const num = (re) => { const m = sum.match(re); return m ? parseFloat(m[1]) : null; };
    return { lufs: num(/I:\s+(-?[\d.]+|-inf) LUFS/), lra: num(/LRA:\s+(-?[\d.]+) LU/), truePeakDb: num(/Peak:\s+(-?[\d.]+|-inf) dBFS/) };
  } catch (e) { return { error: String(e.message || e).split('\n')[0] }; }
}

// <prefix>.spec.png (log frequency 20 Hz - 20 kHz, dB colour, legend) and <prefix>.wave.png
export async function pictures(file, prefix, { width = 1200 } = {}) {
  await run('ffmpeg', ['-y', '-v', 'error', '-i', file, '-lavfi',
    `showspectrumpic=s=${width}x420:mode=combined:color=intensity:scale=log:fscale=log:start=20:stop=20000:drange=90:legend=1`, `${prefix}.spec.png`]);
  await run('ffmpeg', ['-y', '-v', 'error', '-i', file, '-lavfi',
    `aformat=channel_layouts=stereo,showwavespic=s=${width}x200:split_channels=1:scale=lin:colors=0x9ad0ff|0xffc27a`, `${prefix}.wave.png`]);
}

// wav: the decoded samples when the file on disk is a lossy copy of them (the lab measures the float render)
export async function analyze(file, prefix = null, wav = null) {
  const m = measure(wav || readWav(readFileSync(file)));
  const [l] = await Promise.all([loudness(file), prefix ? pictures(file, prefix) : null]);
  return { ...m, ...l };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2), i = args.indexOf('--png');
  const prefix = i >= 0 ? args.splice(i, 2)[1] : null;
  if (!args[0]) { console.error('usage: node tools/sound/analyze.js file.wav [--png out-prefix]'); process.exit(1); }
  console.log(JSON.stringify(await analyze(args[0], prefix), null, 2));
}
