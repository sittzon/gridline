// The sound lab's server (npm run sound-lab): 127.0.0.1 only. Serves the lab page with the game's own audio.js, takes
// the WAVs the page renders offline, and analyses them (analyze.js: measurements, loudness, spectrogram and waveform
// PNGs) into tools/sound/out/<set>/ - `current` for the latest renders, `baseline` for a saved set to compare with.
// Listening notes go to tools/sound/out/notes.json.
import { createServer } from 'node:http';
import { readFile, writeFile, mkdir, rm, cp, readdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, extname, dirname, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyze, readWav, encodeWav16 } from './analyze.js';

const HERE = dirname(fileURLToPath(import.meta.url)), ROOT = join(HERE, '..', '..'), OUT = join(HERE, 'out');
const PORT = +(process.env.PORT || 8093);
const MOUNTS = [['/lab/', HERE], ['/js/', join(ROOT, 'public', 'js')], ['/shared/', join(ROOT, 'shared')], ['/fieldkit/', join(ROOT, 'fieldkit')], ['/sounds/', join(ROOT, 'public', 'sounds')], ['/out/', OUT]];
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.wav': 'audio/wav' };
const NAME = /^[\w.-]{1,80}$/, SETS = ['current', 'baseline'];

const json = (res, code, body) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(body)); };
const body = (req, max = 64 << 20) => new Promise((ok, fail) => {
  const parts = []; let n = 0;
  req.on('data', (c) => { n += c.length; if (n > max) { fail(new Error('too large')); req.destroy(); } else parts.push(c); });
  req.on('end', () => ok(Buffer.concat(parts))); req.on('error', fail);
});
async function readJson(f, dflt) { try { return JSON.parse(await readFile(f, 'utf8')); } catch { return dflt; } }

async function listSet(set) {
  const dir = join(OUT, set), out = {};
  if (!existsSync(dir)) return out;
  for (const f of await readdir(dir)) if (f.endsWith('.json')) out[f.slice(0, -5)] = await readJson(join(dir, f), null);
  return out;
}

async function api(req, res, url) {
  const scene = url.searchParams.get('scene'), set = url.searchParams.get('set') || 'current';
  if (url.pathname === '/api/list' && req.method === 'GET') {
    return json(res, 200, { current: await listSet('current'), baseline: await listSet('baseline'), notes: await readJson(join(OUT, 'notes.json'), {}) });
  }
  if (req.method !== 'POST') return json(res, 405, { error: 'POST' });
  if (url.pathname === '/api/render') {
    if (!NAME.test(scene || '') || !SETS.includes(set)) return json(res, 400, { error: 'bad scene or set' });
    const dir = join(OUT, set), wav = join(dir, `${scene}.wav`);
    await mkdir(dir, { recursive: true });
    const pcm = readWav(await body(req));   // the page sends 32-bit float; measured from that, stored as 16-bit to play anywhere
    await writeFile(wav, encodeWav16(pcm.channels, pcm.rate));
    const meta = await readJson(join(dir, `${scene}.json`), {});
    const stats = { ...(await analyze(wav, join(dir, scene), pcm)), rendered: new Date().toISOString(), seed: +url.searchParams.get('seed') || null };
    const extra = url.searchParams.get('meta');
    if (extra) try { Object.assign(stats, JSON.parse(extra)); } catch { /* ignore */ }
    stats.version = (meta.version || 0) + 1;
    await writeFile(join(dir, `${scene}.json`), JSON.stringify(stats, null, 2));
    return json(res, 200, stats);
  }
  if (url.pathname === '/api/baseline') {   // current -> baseline (the whole set, or one scene)
    const from = join(OUT, 'current'), to = join(OUT, 'baseline');
    if (!existsSync(from)) return json(res, 400, { error: 'nothing rendered yet' });
    if (scene) {
      if (!NAME.test(scene)) return json(res, 400, { error: 'bad scene' });
      await mkdir(to, { recursive: true });
      for (const ext of ['.wav', '.json', '.spec.png', '.wave.png']) if (existsSync(join(from, scene + ext))) await cp(join(from, scene + ext), join(to, scene + ext));
    } else { await rm(to, { recursive: true, force: true }); await cp(from, to, { recursive: true }); }
    return json(res, 200, { ok: true });
  }
  if (url.pathname === '/api/note') {
    if (!NAME.test(scene || '')) return json(res, 400, { error: 'bad scene' });
    const notes = await readJson(join(OUT, 'notes.json'), {}), n = JSON.parse((await body(req, 1 << 16)).toString('utf8') || '{}');
    notes[scene] = { rating: Number.isInteger(n.rating) ? Math.max(0, Math.min(5, n.rating)) : null, text: String(n.text || '').slice(0, 4000), at: new Date().toISOString(), version: n.version ?? null };
    await mkdir(OUT, { recursive: true });
    await writeFile(join(OUT, 'notes.json'), JSON.stringify(notes, null, 2));
    return json(res, 200, notes[scene]);
  }
  return json(res, 404, { error: 'no such route' });
}

// the lab's server on port (0: any free one); resolves { port, url, close } once it listens (npm run tools runs it
// beside the editor and the model lab, behind one port: tools/hub.js)
export function createSoundLab({ port = PORT } = {}) {
const server = createServer(async (req, res) => {
  try {
    // loopback only, and only for our own host name (no DNS rebinding) and our own page (no other origin)
    const host = req.headers.host || '';
    if (!/^(127\.0\.0\.1|localhost|\[::1\]):\d+$/.test(host)) { res.writeHead(403); return res.end(); }
    const origin = req.headers.origin;
    if (origin && origin !== `http://${host}`) { res.writeHead(403); return res.end(); }
    const url = new URL(req.url, `http://${host}`);
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    if (url.pathname === '/' || url.pathname === '/index.html') url.pathname = '/lab/lab.html';
    const m = MOUNTS.find(([p]) => url.pathname.startsWith(p));
    if (!m || req.method !== 'GET') { res.writeHead(404); return res.end(); }
    const file = normalize(join(m[1], decodeURIComponent(url.pathname.slice(m[0].length))));
    if (!file.startsWith(m[1] + sep) || file.includes(`${sep}out${sep}`) && m[0] !== '/out/') { res.writeHead(403); return res.end(); }
    const data = await readFile(file), type = TYPES[extname(file)] || 'application/octet-stream';
    // byte ranges: Safari won't play audio from a server that can't answer them
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    if (range && (range[1] || range[2])) {
      let a = range[1] ? +range[1] : Math.max(0, data.length - +range[2]), b = range[1] && range[2] ? Math.min(+range[2], data.length - 1) : data.length - 1;
      if (a > b || a >= data.length) { res.writeHead(416, { 'Content-Range': `bytes */${data.length}` }); return res.end(); }
      res.writeHead(206, { 'Content-Type': type, 'Content-Range': `bytes ${a}-${b}/${data.length}`, 'Content-Length': b - a + 1, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store' });
      return res.end(data.subarray(a, b + 1));
    }
    res.writeHead(200, { 'Content-Type': type, 'Content-Length': data.length, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store' });
    res.end(data);
  } catch (e) {
    if (e.code === 'ENOENT') { res.writeHead(404); return res.end(); }
    console.error(e); json(res, 500, { error: String(e.message || e) });
  }
});
return new Promise((resolve, reject) => {
  server.once('error', reject);
  server.listen(port, '127.0.0.1', () => {
    const at = server.address().port;
    resolve({ port: at, url: `http://127.0.0.1:${at}/`, close: () => new Promise((r) => { server.closeAllConnections(); server.close(r); }) });
  });
});
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const lab = await createSoundLab();
  console.log(`sound lab: ${lab.url}  (renders and analysis in ${OUT})`);
}
