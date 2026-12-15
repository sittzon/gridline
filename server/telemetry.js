// Performance telemetry from players' devices, outside the game protocol (public/js/telemetry.js sends it, from
// every device unless turned off): POST /api/telemetry with a JSON batch { session, kind: 'samples', device, samples: [...] } (gameplay, each
// sample's `mode` play / deploy / title) or { session, kind: 'bench', device, bench } (a benchmark's results). Each accepted batch is one line
// in <dir>/<YYYY-MM-DD>.jsonl, with the server's time and the level being played added; `npm run telemetry` sums them up.
// Anonymous: a random id per page load, no names, no IP addresses kept. Rate-limited per IP (a token bucket, a batch
// a minute with a burst), 64 KB a batch, and a day's file stops growing at `maxDayBytes`.
import { appendFile, mkdir, stat } from 'node:fs/promises';
import { join } from 'node:path';

export const TELEMETRY_MAX_BODY = 64 * 1024;
const MAX_SAMPLES = 40;

// a batch as it may be stored: plain JSON objects, the fields we know, nothing executable or huge
export function checkBatch(b) {
  if (!b || typeof b !== 'object' || Array.isArray(b)) return 'not an object';
  if (typeof b.session !== 'string' || !/^[a-z0-9]{6,32}$/i.test(b.session)) return 'bad session';
  if (!b.device || typeof b.device !== 'object') return 'no device';
  if (b.kind === 'bench') return b.bench && typeof b.bench === 'object' && !Array.isArray(b.bench) ? null : 'no bench';   // a benchmark's results
  if (b.kind !== undefined && b.kind !== 'samples') return 'bad kind';
  if (!Array.isArray(b.samples) || b.samples.length > MAX_SAMPLES) return 'bad samples';
  if (b.events !== undefined && (!Array.isArray(b.events) || b.events.length > MAX_SAMPLES)) return 'bad events';
  if (b.hitches !== undefined && (!Array.isArray(b.hitches) || b.hitches.length > MAX_SAMPLES)) return 'bad hitches';   // (the hitch log: frames over 100 ms with what they did)
  if (b.errors !== undefined && (!Array.isArray(b.errors) || b.errors.length > MAX_SAMPLES)) return 'bad errors';   // (errors the page threw since the last batch: { msg, where, n })
  if (!b.samples.length && !b.events?.length && !b.hitches?.length && !b.errors?.length) return 'empty';
  return null;
}

export function createTelemetry({ dir, log = () => {}, enabled = true, maxDayBytes = 200 * 1024 * 1024, level = () => null, ipOf = (req) => req.socket.remoteAddress || '' } = {}) {
  const buckets = new Map();   // ip -> { tokens, t }
  const RATE = 1 / 30, BURST = 6;   // a batch every 30 s on average, six at once (a page closing sends what it holds)
  let ready = null, dayBytes = new Map(), dropped = 0;
  const allow = (ip) => {
    const now = Date.now(), b = buckets.get(ip) || { tokens: BURST, t: now };
    b.tokens = Math.min(BURST, b.tokens + (now - b.t) / 1000 * RATE); b.t = now;
    buckets.set(ip, b);
    if (b.tokens < 1) return false;
    b.tokens -= 1; return true;
  };
  setInterval(() => { const old = Date.now() - 600000; for (const [ip, b] of buckets) if (b.t < old) buckets.delete(ip); }, 60000).unref();

  async function store(batch) {
    ready ??= mkdir(dir, { recursive: true });
    await ready;
    const day = new Date().toISOString().slice(0, 10), file = join(dir, `${day}.jsonl`);
    if (!dayBytes.has(day)) { dayBytes.clear(); dayBytes.set(day, await stat(file).then((s) => s.size, () => 0)); }
    const line = JSON.stringify({ at: new Date().toISOString(), level: level(), ...batch }) + '\n';
    if (dayBytes.get(day) + line.length > maxDayBytes) { if (!dropped++) log(`[telemetry] ${file} is full for today; dropping batches`); return; }
    dayBytes.set(day, dayBytes.get(day) + line.length);
    await appendFile(file, line);
  }

  return {
    route(req, res) {
      if (!enabled || req.method !== 'POST') { res.writeHead(404); return res.end(); }
      if (!allow(ipOf(req))) { res.writeHead(429); return res.end(); }
      let body = '', over = false;
      req.on('data', (d) => { if (over) return; body += d; if (body.length > TELEMETRY_MAX_BODY) { over = true; res.writeHead(413); res.end(); req.destroy(); } });
      req.on('end', () => {
        if (over) return;
        let batch;
        try { batch = JSON.parse(body); } catch { res.writeHead(400); return res.end(); }
        const bad = checkBatch(batch);
        if (bad) { res.writeHead(400); return res.end(bad); }
        store(batch).catch((e) => log(`[telemetry] could not write: ${e.message}`));
        res.writeHead(204); res.end();
      });
    },
  };
}
