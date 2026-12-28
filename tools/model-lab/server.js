#!/usr/bin/env node
// The model lab's own process: npm run model-lab [-- <level>]   (127.0.0.1 only, port 8094)
//
// Like the level editor, the view is the game's: this process runs a battle with nobody in it (no bots, clear noon,
// the clock stopped) and serves the game's own page with the lab's panel over it (lab.js). The page poses characters,
// clips, vehicles, weapons and props on a stage through the game's dev hooks (BF.debugSoldiers / debugVehicles /
// debugMeshes, BF.camOverride), so what's seen is the game's renderer, shaders and detail levels.
//
// It writes only into tools/model-lab/out/ (gitignored): notes.json (a rating, tags and a note per asset, with the
// view they were written at), resolved.json (notes marked fixed: notes.js) and shots/ (screenshots taken with a
// note). checks.js works out the automatic findings.
import http from 'node:http';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createStaticHost } from '../../fieldkit/server/static.js';
import { modelPacks } from '../../server/packs.js';
import { attachWebSockets } from '../../fieldkit/server/sockets.js';
import { startLoop } from '../../fieldkit/server/loop.js';
import { requestPath, sendJson, fromLoopback } from '../../fieldkit/server/http.js';
import { resolveNote, reopenNote, readResolved, OUT as NOTES_OUT } from './notes.js';
import { fxAssets } from './fx.js';
import { MapFiles } from '../../server/maps.js';
import { Game } from '../../server/game.js';
import { loadSavedMaps, readSavedMap, MAPS_DIR } from '../../server/library.js';
import { DEFAULT_ROTATION } from '../../server/rotation.js';
import { parseLevelKey, isSavedMap } from '../../shared/levels.js';
import { biome } from '../../shared/biomes.js';
import { TICK_RATE } from '../../shared/constants.js';
import { generateMap } from '../../shared/mapgen.js';
import { strikeLayout } from '../../shared/gen/base.js';
import { runChecks } from './checks.js';
import { readModels } from '../blender/model-packs.js';
import { measureAsset } from './measure.js';
import { clipError } from '../mocap/retarget.js';
import { saveFrame, endScene, keepBaseline, serveReelFile, reelPage } from './reel-store.js';

const MOCAP_FILES = new Set(['retarget.js', 'linalg.js']), MOCAP_TAKE = /^take-\d{8}-\d{6}\.3d\.json$/;
const ROOT = fileURLToPath(new URL('../..', import.meta.url)), HERE = fileURLToPath(new URL('.', import.meta.url)), OUT = NOTES_OUT;   // (notes.js: out/, or MODEL_LAB_OUT)
const MOCAP_TAKES = process.env.MOCAP_TAKES || join(ROOT, 'tools/mocap/out/takes'), MOCAP_CLIPS = process.env.MOCAP_CLIPS || join(ROOT, 'tools/blender/mocap');   // (the motion capture's takes, played on the rig)
// the characters' full-detail originals (tools/blender/build_original.py; gitignored, so only where they've been built):
// <class>/characters.{json,bin} and its maps, listed with the catalogue and served under /lab/original/
const ORIGINALS = process.env.MODEL_LAB_ORIGINALS || join(ROOT, 'tools/blender/cache/original');
const ORIGINAL_FILE = /^([a-z]+(?:_k)?)\/(characters\.json|characters\.bin|\1_(?:albedo|normal)(?:_small)?\.webp)$/;
const ORIGINAL_TYPE = { json: 'application/json', bin: 'application/octet-stream', webp: 'image/webp' };
export async function listOriginals(dir = ORIGINALS) {
  const out = {};
  let names = [];
  try { names = await readdir(dir); } catch { return out; }   // (none built here)
  for (const n of names) {
    try {
      const f = join(dir, n, 'characters.json'), c = JSON.parse(await readFile(f, 'utf8')).classes[n], l = c.lods[0];
      if (existsSync(join(dir, n, 'characters.bin'))) out[n] = { tris: l.ic / 3, verts: l.vc, map: c.map || null, v: Math.round(statSync(f).mtimeMs) };
    } catch { /* not one, or half written: left out */ }
  }
  return out;
}
const PAGE = new Map([['lab.js', 'text/javascript; charset=utf-8'], ['fx.js', 'text/javascript; charset=utf-8'], ['parts.js', 'text/javascript; charset=utf-8'], ['reel.js', 'text/javascript; charset=utf-8'], ['lab.css', 'text/css; charset=utf-8'], ['graphics.js', 'text/javascript; charset=utf-8'], ['graphics.css', 'text/css; charset=utf-8']]);
const SHARED = new Set(['graphics.js', 'graphics.css']);   // (the level editor's too: in tools/)
const HEADERS = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY' };
const ID = /^[a-z]+:[\w-]{1,80}$/, SHOT_MAX = 12 << 20, NOTE_MAX = 64 << 10;

const readJson = async (f, dflt) => { try { return JSON.parse(await readFile(f, 'utf8')); } catch { return dflt; } };
const body = (req, max) => new Promise((ok, fail) => {
  const parts = []; let n = 0;
  req.on('data', (c) => { n += c.length; if (n > max) { fail(new Error('too large')); req.destroy(); } else parts.push(c); });
  req.on('end', () => ok(Buffer.concat(parts))); req.on('error', fail);
});
const fileId = (id) => id.replace(':', '-');
// the strike bunkers' three kinds (shared/gen/base.js), in the Showpieces tab: drawn from primitives by the client
// (main.js writeBunker, BF.debugBunkers) round the server's own colliders, so they're laid out on a real strike map -
// Bitter Saddle's (seed 20, team 0's base: a box, a round and a hill bunker with its tunnel) - and each one's visible
// boxes (not the ghosts its dressing draws), guns and record kept relative to its middle and floor (bunkers())
const BUNKER_LEVEL = 20, BUNKER_TEAM = 0;
const BUNKER_ASSETS = [['box', 'AA bunker (box)'], ['round', 'AA bunker (round)'], ['hill', 'AA bunker (hill, tunnel)']]
  .map(([k, name]) => ({ id: `show:bunker-${k}`, kind: 'show', name, bunker: k, meshes: [], parts: [], tris: null, findings: [] }));

export async function createLab({ port = 8094, level = 'map:opus-crossing', log = console.log } = {}) {
  // the maps it stages on: the one it was started on and the default rotation's (the bar's Map; /lab/api/map)
  const key = /^\d+$/.test(level) ? Number(level) : level;
  const choices = [...new Set([key, ...DEFAULT_ROTATION].map((k) => parseLevelKey(k)))];
  const savedMaps = loadSavedMaps(choices.map(String), { dir: MAPS_DIR, log: () => {} });
  const game = new Game({ maps: new MapFiles(), level: key, levels: choices, savedMaps, bots: 0, weather: 'clear', startHour: 12, dayMinutes: 0, mapRotation: false, log: () => {} });
  const mapList = () => ({ ok: true, current: game.map.level, maps: game.levels.map((k) => { const i = game.levelInfo(k); return { key: k, name: i.name, biome: biome(i.biome).name }; }) });
  // another map now: a fresh round on it (as the commander's map command, without the round-end card); a saved map is
  // read from disk again, so one just saved in the editor is the one staged
  function switchMap(want) {
    const k = game.levels.find((l) => String(l) === String(want));
    if (k === undefined) return { ok: false, error: 'not one of the lab\'s maps' };
    if (isSavedMap(k)) game.savedMaps.set(k, readSavedMap(k, { dir: MAPS_DIR, log: () => {} }));
    game.pendingLevel = k; game.resetRound();
    return mapList();
  }
  const statics = createStaticHost({
    mounts: [...['core', 'wire', 'client', 'input', 'audio', 'assets', 'devtools', 'gfx', 'quality'].map((d) => [`/fieldkit/${d}/`, join(ROOT, 'fieldkit', d)]), ['/shared/', join(ROOT, 'shared')], ['/', join(ROOT, 'public')]],
    derive: modelPacks(join(ROOT, 'public', 'models')),
    dev: true, headers: HEADERS, log: () => {},   // no service worker: it would serve yesterday's models
  });
  let checks = null, checkedAt = 0;
  const catalogue = () => {   // worked out again when the model files change
    const stamp = ['models.json', 'characters.bin'].map((f) => { try { return readFileSync(join(ROOT, 'public/models', f)).length; } catch { return 0; } }).join(':');   // (models.json: it lists the packs and their sizes)
    if (!checks || checkedAt !== stamp) { checks = [...runChecks(ROOT), ...BUNKER_ASSETS, ...fxAssets()]; checkedAt = stamp; }   // (fxAssets: the effects, fx.js - the Effects tab)
    return checks;
  };

  // which meshes changed on disk (a rebuild: tools/blender/model.js, append-meshes.js): each mesh's bytes hashed, a
  // version counted up at each change and the version each mesh last changed at kept, so a page asking ?v=<its
  // version> gets the names it hasn't got (the page polls; it then fetches those meshes' packs and swaps them in)
  const models = { stamp: null, v: 0, hash: new Map(), at: new Map() };
  function modelVersion() {
    let stamp;
    try { const st = statSync(join(ROOT, 'public/models/models.json')); stamp = `${st.mtimeMs}:${st.size}`; } catch { return models; }
    if (stamp === models.stamp) return models;
    let pk;
    try { pk = readModels(join(ROOT, 'public/models')); } catch { return models; }   // (caught mid-write: next time)
    const first = models.stamp === null, seen = new Set();
    models.stamp = stamp;
    let bumped = false;
    for (const n of Object.keys(pk.meshes)) {
      const d = pk.data(n), h = createHash('sha1').update(d.v).update(d.i).digest('base64');
      seen.add(n);
      if (models.hash.get(n) === h) continue;
      models.hash.set(n, h);
      if (!first) { if (!bumped) { models.v++; bumped = true; } models.at.set(n, models.v); }
    }
    for (const n of [...models.hash.keys()]) if (!seen.has(n)) { models.hash.delete(n); models.at.delete(n); }
    return models;
  }
  modelVersion();
  const measured = new Map();   // (measure.js's results by asset and its meshes' hashes)
  let bunkerSet = null;
  function bunkers() {   // (worked out once, on first asking: ~1 s to generate the map and lay the base out)
    if (bunkerSet) return bunkerSet;
    const data = generateMap(game.levelInfo(BUNKER_LEVEL));
    strikeLayout(data, BUNKER_TEAM);
    const out = {}, list = data.base.bunkers;
    const nearest = (x, z) => list.reduce((bi, b, i) => (Math.hypot(b.cx - x, b.cz - z) < Math.hypot(list[bi].cx - x, list[bi].cz - z) ? i : bi), 0);
    list.forEach(({ boxes, turret, ...b }) => { if (!out[b.kind]) out[b.kind] = { b: { ...b, team: BUNKER_TEAM }, boxes: [], guns: [] }; });   // (its block ids are the generated map's, not the lab page's: drawn whole)
    for (const x of data.boxes) {
      if (x.surface !== 'bunker' || x.ghost) continue;
      const b = list[nearest((x.min[0] + x.max[0]) / 2, (x.min[2] + x.max[2]) / 2)], o = out[b.kind];
      if (o.b.cx !== b.cx) continue;   // (another bunker of a kind already taken)
      if (Math.max(Math.abs(x.min[0] - b.cx), Math.abs(x.max[0] - b.cx), Math.abs(x.min[2] - b.cz), Math.abs(x.max[2] - b.cz)) > 30) continue;   // (the base's own, nearer this bunker than the others)
      if (x.max[1] - b.y0 < -0.4) continue;   // (what the ground hides in the game: footings down to the lowest under it, cut at the plate)
      o.boxes.push([x.min[0] - b.cx, Math.max(x.min[1] - b.y0, -0.4), x.min[2] - b.cz, x.max[0] - b.cx, x.max[1] - b.y0, x.max[2] - b.cz]);
    }
    for (const sp of data.vehicleSpawns) {
      if (sp.type !== 13 && sp.type !== 14) continue;
      const b = list[nearest(sp.x, sp.z)], o = out[b.kind];
      if (o.b.cx !== b.cx) continue;
      o.guns.push({ type: sp.type, x: sp.x - b.cx, y: sp.y != null ? sp.y - b.y0 : 0, z: sp.z - b.cz, yaw: sp.yaw });
    }
    for (const o of Object.values(out)) { o.b.cx = 0; o.b.cz = 0; o.b.y0 = 0; o.b.g -= list.find((b) => b.kind === o.b.kind).y0; }
    return (bunkerSet = out);
  }

  async function api(req, res, name, url) {
    if (req.method === 'POST' && req.headers.origin !== origins[0] && req.headers.origin !== origins[1]) { res.writeHead(403, HEADERS); return res.end(); }
    if (name === 'catalogue' && req.method === 'GET') return sendJson(res, 200, { ok: true, assets: catalogue(), notes: await readJson(join(OUT, 'notes.json'), {}), resolved: readResolved(), originals: await listOriginals() }, HEADERS);
    if (name === 'maps' && req.method === 'GET') return sendJson(res, 200, mapList(), HEADERS);
    if (name === 'bunkers' && req.method === 'GET') return sendJson(res, 200, { ok: true, bunkers: bunkers() }, HEADERS);
    // the motion capture's takes in 3D (tools/mocap/out/takes/*.3d.json), to play on the rig: the list, and one
    if (name === 'mocap' && req.method === 'GET') {
      const take = url.searchParams.get('take');
      if (take) {
        if (!MOCAP_TAKE.test(take)) return sendJson(res, 400, { ok: false, error: 'bad take' }, HEADERS);
        res.writeHead(200, { ...HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        return res.end(await readFile(join(MOCAP_TAKES, take)));
      }
      let names = [];
      try { names = (await readdir(MOCAP_TAKES)).filter((n) => MOCAP_TAKE.test(n)).sort().reverse(); } catch { /* no takes yet */ }
      const takes = [];
      for (const n of names) {
        try { const t = JSON.parse(await readFile(join(MOCAP_TAKES, n), 'utf8')); takes.push({ take: n, frames: t.frames.length, fps: t.rate, cams: t.cams.length }); } catch { /* not readable: left out */ }
      }
      return sendJson(res, 200, { ok: true, takes }, HEADERS);
    }
    if (name === 'measure' && req.method === 'GET') {   // ?asset=<id>: measure.js's pieces and findings, kept while its meshes are the same
      const a = catalogue().find((x) => x.id === url.searchParams.get('asset'));
      if (!a?.meshes) return sendJson(res, 404, { ok: false, error: 'no such model asset' }, HEADERS);
      const m = modelVersion(), key = `${a.id}|${a.meshes.map((n) => m.hash.get(n)).join(',')}`;
      if (!measured.has(key)) {
        const r = measureAsset(readModels(join(ROOT, 'public/models')), a);
        measured.set(key, { ok: true, pieces: r.pieces.length, size: r.span, findings: r.findings.map((f) => ({ kind: f.kind, text: f.text })) });
      }
      return sendJson(res, 200, measured.get(key), HEADERS);
    }
    if (name === 'models' && req.method === 'GET') {   // ?v=<the page's version>: the meshes changed since
      const m = modelVersion(), since = Number(url.searchParams.get('v'));
      const changed = Number.isFinite(since) ? [...m.at].filter(([, v]) => v > since).map(([n]) => n) : [];
      return sendJson(res, 200, { ok: true, v: m.v, changed }, HEADERS);
    }
    if (req.method !== 'POST') { res.writeHead(405, HEADERS); return res.end(); }
    // a stretch of a mocap take as a clip for the character build (retarget.js clipFile): tools/blender/mocap/<name>.json
    if (name === 'mocap-clip') {
      if (!/^application\/json/.test(req.headers['content-type'] || '')) return sendJson(res, 415, { ok: false, error: 'JSON only' }, HEADERS);
      const c = JSON.parse((await body(req, 16 << 20)).toString('utf8') || '{}');
      const bad = clipError(c);
      if (bad) return sendJson(res, 400, { ok: false, error: bad }, HEADERS);
      await mkdir(MOCAP_CLIPS, { recursive: true });
      const file = join(MOCAP_CLIPS, `${c.name}.json`), was = existsSync(file);
      await writeFile(file, JSON.stringify(c));
      log(`[model lab] mocap clip ${c.name}: ${c.data.length} frames -> tools/blender/mocap/${c.name}.json`);
      return sendJson(res, 200, { ok: true, file: `tools/blender/mocap/${c.name}.json`, replaced: was }, HEADERS);
    }
    if (name === 'map') {
      if (!/^application\/json/.test(req.headers['content-type'] || '')) return sendJson(res, 415, { ok: false, error: 'JSON only' }, HEADERS);
      const r = switchMap(JSON.parse((await body(req, 1024)).toString('utf8') || '{}').level);
      return sendJson(res, r.ok ? 200 : 400, r, HEADERS);
    }
    // the reel (reel.js records fixed scenes at a fixed step; reel-store.js keeps them): a frame, a scene's end, the baseline
    if (name === 'reel-frame') return sendJson(res, 200, saveFrame(url.searchParams.get('scene') || '', Number(url.searchParams.get('frame')), await body(req, 4 << 20)), HEADERS);
    if (name === 'reel-end') {
      const r = await endScene(url.searchParams.get('scene') || '', JSON.parse((await body(req, 1 << 20)).toString('utf8') || '{}'));
      if (r.ok) log(`[model lab] reel ${r.scene}: ${r.frames} frames${r.flags.length ? `, ${r.flags.length} findings` : ''}`);
      return sendJson(res, r.ok ? 200 : 400, r, HEADERS);
    }
    if (name === 'reel-keep') return sendJson(res, 200, keepBaseline(), HEADERS);
    const id = url.searchParams.get('asset') || '';
    if (!ID.test(id)) return sendJson(res, 400, { ok: false, error: 'bad asset id' }, HEADERS);
    await mkdir(join(OUT, 'shots'), { recursive: true });
    // a note marked fixed (notes.js: out of notes.json into resolved.json), and back if it wasn't
    if (name === 'resolve' || name === 'reopen') {
      const b = /^application\/json/.test(req.headers['content-type'] || '') ? JSON.parse((await body(req, NOTE_MAX)).toString('utf8') || '{}') : {};
      const r = name === 'resolve' ? resolveNote(id, { why: b.why || '', by: 'lab' }) : reopenNote(id);
      if (!r) return sendJson(res, 404, { ok: false, error: name === 'resolve' ? 'no open note' : 'nothing to reopen' }, HEADERS);
      return sendJson(res, 200, { ok: true, notes: (await readJson(join(OUT, 'notes.json'), {}))[id] ?? null, resolved: readResolved()[id] ?? [] }, HEADERS);
    }
    if (name === 'note') {
      if (!/^application\/json/.test(req.headers['content-type'] || '')) return sendJson(res, 415, { ok: false, error: 'JSON only' }, HEADERS);
      const n = JSON.parse((await body(req, NOTE_MAX)).toString('utf8') || '{}'), notes = await readJson(join(OUT, 'notes.json'), {});
      const old = notes[id] || {};
      notes[id] = {
        rating: Number.isInteger(n.rating) && n.rating >= 1 && n.rating <= 5 ? n.rating : null,
        tags: Array.isArray(n.tags) ? n.tags.filter((t) => typeof t === 'string').slice(0, 12).map((t) => t.slice(0, 40)) : [],
        text: String(n.text || '').slice(0, 8000), view: n.view && typeof n.view === 'object' ? n.view : null,
        shots: old.shots || [], at: new Date().toISOString(),
      };
      if (!notes[id].text && !notes[id].rating && !notes[id].tags.length && !notes[id].shots.length) delete notes[id];
      await writeFile(join(OUT, 'notes.json'), JSON.stringify(notes, null, 2));
      return sendJson(res, 200, { ok: true, note: notes[id] ?? null }, HEADERS);
    }
    if (name === 'shot') {
      const png = await body(req, SHOT_MAX);
      if (png.length < 8 || png.readUInt32BE(0) !== 0x89504e47) return sendJson(res, 400, { ok: false, error: 'not a PNG' }, HEADERS);
      const file = `${fileId(id)}-${new Date().toISOString().replace(/[:.]/g, '-')}.png`;
      await writeFile(join(OUT, 'shots', file), png);
      const notes = await readJson(join(OUT, 'notes.json'), {}), n = notes[id] || (notes[id] = { rating: null, tags: [], text: '', view: null, shots: [], at: new Date().toISOString() });
      n.shots = [...(n.shots || []), { file: `shots/${file}`, caption: String(url.searchParams.get('caption') || '').slice(0, 200), at: new Date().toISOString() }];
      await writeFile(join(OUT, 'notes.json'), JSON.stringify(notes, null, 2));
      return sendJson(res, 200, { ok: true, note: n }, HEADERS);
    }
    res.writeHead(404, HEADERS); return res.end();
  }

  let hosts = [], origins = [];
  const server = http.createServer(async (req, res) => {
    const path = requestPath(req);
    if (path === null) { res.writeHead(400); return res.end(); }
    if (!fromLoopback(req) || !hosts.includes(req.headers.host)) { res.writeHead(403); return res.end(); }
    try {
      if (path === '/api/telemetry') { res.writeHead(204, HEADERS); return res.end(); }   // (a lab's frames aren't play: not kept)
      if (path.startsWith('/lab/api/')) return await api(req, res, path.slice(9), new URL(req.url, `http://${req.headers.host}`));
      if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, HEADERS); return res.end(); }
      if (path === '/' || path === '/index.html') {
        const tag = '<script type="module" src="/js/main.js"></script>', html = readFileSync(join(ROOT, 'public/index.html'), 'utf8');
        if (!html.includes(tag) || !html.includes('</head>')) throw new Error('public/index.html: where the game’s script is added has changed');
        res.writeHead(200, { ...HEADERS, 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        return res.end(html.replace('</head>', '<meta name="gl-music" content="off">\n<meta name="gl-meshes" content="all">\n<link rel="stylesheet" href="/lab/graphics.css">\n<link rel="stylesheet" href="/lab/lab.css">\n</head>').replace(tag, `${tag}\n<script type="module" src="/lab/lab.js"></script>`));
      }
      if (path.startsWith('/lab/out/shots/')) {   // a screenshot, to show beside its note
        const f = path.slice(15);
        if (!/^[\w.-]+\.png$/.test(f) || !existsSync(join(OUT, 'shots', f))) { res.writeHead(404, HEADERS); return res.end(); }
        res.writeHead(200, { ...HEADERS, 'Content-Type': 'image/png', 'Cache-Control': 'no-store' });
        return res.end(readFileSync(join(OUT, 'shots', f)));
      }
      if (path === '/lab/reel') { res.writeHead(200, { ...HEADERS, 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }); return res.end(reelPage()); }
      if (path.startsWith('/lab/reel/')) { const [which, file] = path.slice(10).split('/'); return serveReelFile(req, res, which, file || '', HEADERS); }
      if (path.startsWith('/lab/mocap/')) {   // the motion capture's retargeting, run in the page (tools/mocap)
        const f = path.slice(11);
        if (!MOCAP_FILES.has(f)) { res.writeHead(404, HEADERS); return res.end(); }
        res.writeHead(200, { ...HEADERS, 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-store' });
        return res.end(readFileSync(join(ROOT, 'tools/mocap', f)));
      }
      if (path.startsWith('/lab/original/')) {
        const f = path.slice(14), m = ORIGINAL_FILE.exec(f);
        if (!m || !existsSync(join(ORIGINALS, f))) { res.writeHead(404, HEADERS); return res.end(); }
        res.writeHead(200, { ...HEADERS, 'Content-Type': ORIGINAL_TYPE[f.slice(f.lastIndexOf('.') + 1)], 'Cache-Control': 'no-store' });
        return res.end(await readFile(join(ORIGINALS, f)));
      }
      if (path.startsWith('/lab/')) {
        const name = path.slice(5);
        if (PAGE.has(name)) { res.writeHead(200, { ...HEADERS, 'Content-Type': PAGE.get(name), 'Cache-Control': 'no-store' }); return res.end(readFileSync(join(HERE, SHARED.has(name) ? '..' : '', name))); }
        res.writeHead(404, HEADERS); return res.end();
      }
      if (path === '/api/status') return sendJson(res, 200, game.info(), HEADERS);   // the game's page asks for it
      if (path.startsWith('/maps/')) return void game.maps.serve(req, res, path, HEADERS);
    } catch (e) {
      log(`[model lab] ${path}: ${e.stack || e.message}`);
      return sendJson(res, 500, { ok: false, error: e.message }, HEADERS);
    }
    statics.serve(req, res, path);
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, '127.0.0.1', resolve); });
  const at = server.address().port;
  hosts = [`127.0.0.1:${at}`, `localhost:${at}`];
  origins = hosts.map((h) => `http://${h}`);
  const sockets = attachWebSockets(server, { path: '/ws', allowedOrigins: origins, maxPerIp: 16, onConnection: (ws, ip) => game.handleConnection(ws, ip) });
  const loop = startLoop({ rate: TICK_RATE, step: () => game.update(), log: (msg, e) => { if (e) log(msg, e); } });
  return {
    port: at, url: `${origins[0]}/`, game,
    close() { loop.stop(); for (const ws of sockets.conns) ws.terminate(); server.closeAllConnections(); return new Promise((r) => server.close(r)); },
  };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const lab = await createLab({ port: Number(process.env.PORT || 8094), level: process.argv[2] || 'map:opus-crossing' });
  console.log(`Gridline model lab (this machine only): ${lab.url}\n  notes and screenshots go to ${OUT}\n  automatic checks: node tools/model-lab/checks.js`);
}
