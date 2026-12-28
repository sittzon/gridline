// Players' own maps on this server: made in the level editor in their browser (tools/editor/browser.js), kept here under their profile,
// so they can be played in a private match and opened again on another device. The page sends the finished map and the project it's made
// from, signed for with the profile's key, as a join is. The map is looked over in a thread of its own with a limit on its time and memory
// (own-maps-worker.js: the saved maps' check, then a few seconds of play) before it's kept; the project is only kept, for its owner.
// (Building the map here from the project was tried: 4-6 s and 200-300 MB each, in a container with 512 - and what comes of a project
// made by hand has to pass the same check.)
//
// On disk: <dir>/<slug>~<mark>.glmap and .glproject.gz, <dir> being `maps` in the profiles' folder (it must outlive the container as they
// must). The mark is the owner's (profiles.mapMarks: random, in their record, which it moves with), so a map's level key,
// map:<slug>~<mark>, is one player's alone (shared/levels.js isOwnMap). Only its owner may choose one for a match (Lobby), only private
// matches are played on them, and rounds on them count toward no level, record or leaderboard.
import { mkdirSync, readdirSync, statSync, writeFileSync, renameSync, unlinkSync, existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { Worker } from 'node:worker_threads';
import { gzipSync } from 'node:zlib';
import { join } from 'node:path';
import { isSavedMap, isOwnMap, savedMapName } from '../shared/levels.js';

// maps a player, maps in all, bytes sent, a map's size, the look over it (seconds, MB of heap) and how many may wait for theirs
export const OWN_MAPS = { each: 12, all: 300, body: 6 * 1024 * 1024, file: 6 * 1024 * 1024, secs: 15, memory: 96, waiting: 3 };

// a map as sent (gzipped or not), looked over -> { map: its bytes under `key`, name }, or an Error a player can read
export function checkOwnMap(sent, key, { secs = OWN_MAPS.secs, memory = OWN_MAPS.memory } = {}) {
  return new Promise((resolve, reject) => {
    const w = new Worker(new URL('./own-maps-worker.js', import.meta.url), { workerData: { sent, key, most: OWN_MAPS.file }, resourceLimits: { maxOldGenerationSizeMb: memory, maxYoungGenerationSizeMb: 8 } });
    const end = (fn, v) => { clearTimeout(timer); w.removeAllListeners(); w.on('error', () => {}); w.terminate(); fn(v); };
    const timer = setTimeout(() => end(reject, new Error('it’s too much for the server')), secs * 1000);
    w.once('message', (r) => (r.ok ? end(resolve, r) : end(reject, new Error(r.error))));
    w.once('error', (e) => end(reject, new Error(e.code === 'ERR_WORKER_OUT_OF_MEMORY' ? 'it’s too much for the server' : 'the server couldn’t check it')));
    w.once('exit', () => end(reject, new Error('the server couldn’t check it')));
  });
}
// what the page sends: u32 (little-endian) the map's length, the map, the project (both gzipped, if the browser can)
export function parted(body) {
  if (body.length < 4) return null;
  const n = body[0] | body[1] << 8 | body[2] << 16 | body[3] << 24;
  return n > 0 && n < body.length - 4 ? { map: body.subarray(4, 4 + n), project: body.subarray(4 + n) } : null;
}

export function createOwnMaps({ dir, profiles, all = OWN_MAPS.all, each = OWN_MAPS.each, log = console.log, check = checkOwnMap } = {}) {
  let on = !!dir && all > 0 && !!profiles?.enabled, waiting = 0, last = Promise.resolve();
  const kept = new Map();   // level key -> { key, slug, mark, time }
  const fileOf = (key, ext) => join(dir, key.slice(4) + ext);
  if (on) try {
    mkdirSync(dir, { recursive: true });
    for (const f of readdirSync(dir)) {
      const key = f.endsWith('.glmap') && `map:${f.slice(0, -6)}`;
      if (key && isOwnMap(key)) note(key, Math.round(statSync(join(dir, f)).mtimeMs));
    }
  } catch (e) { on = false; log(`[maps] players’ own maps OFF: can’t use ${dir} (${e.code || e.message})`); }
  function note(key, time) { const [slug, mark] = key.slice(4).split('~'); kept.set(key, { key, slug, mark, time }); return kept.get(key); }
  const mine = (pid) => { const marks = profiles.mapMarks(pid); return [...kept.values()].filter((m) => marks.includes(m.mark)); };
  const view = (m) => ({ key: m.key, slug: m.slug, name: savedMapName(m.key), time: m.time });
  const no = (error, code) => ({ ok: false, error, ...(code && { code }) });

  return {
    get enabled() { return on; },
    get dir() { return dir; },
    has: (key) => kept.has(key),
    owns: (pid, key) => on && kept.has(key) && profiles.mapMarks(pid).includes(kept.get(key).mark),
    list: (pid) => ({ ok: true, maps: mine(pid).sort((a, b) => b.time - a.time).map(view), each }),

    // replace: the time of the one that's to be replaced, as the page knows it: another device may have put a newer one there
    async save(pid, slug, body, replace = null) {
      const sent = parted(body);
      if (!sent) return no('it didn’t arrive whole');
      if (!isSavedMap(`map:${slug}`) || isOwnMap(`map:${slug}`)) return no('a map’s name is 1-40 letters, digits and dashes');
      const was = () => mine(pid).find((m) => m.slug === slug);
      const refused = () => {
        const old = was();
        if (old) return old.time === replace ? null : { ...no(`there’s already a ${savedMapName(old.key)} of yours on this server`, 'exists'), replace: old.time };
        if (mine(pid).length >= each) return no(`you have ${each} maps on this server: delete one first`);
        return kept.size >= all ? no('this server has no room for more maps') : null;
      };
      const why = refused();
      if (why) return why;
      if (waiting >= OWN_MAPS.waiting) return no('the server is busy with other maps: try again in a moment');
      waiting++;
      const turn = last.then(async () => {   // (one at a time, beside the matches)
        const key = was()?.key ?? `map:${slug}~${profiles.mapMark(pid)}`, t = performance.now(), made = await check(sent.map, key);
        const late = refused();   // (another device's meanwhile)
        if (late) return late;
        for (const [ext, bytes] of [['.glproject.gz', sent.project[0] === 0x1f && sent.project[1] === 0x8b ? sent.project : gzipSync(sent.project)], ['.glmap', made.map]]) { writeFileSync(`${fileOf(key, ext)}.tmp`, bytes); renameSync(`${fileOf(key, ext)}.tmp`, fileOf(key, ext)); }
        const m = note(key, Math.round(statSync(fileOf(key, '.glmap')).mtimeMs));
        log(`[maps] ${key} looked over in ${Math.round(performance.now() - t)} ms and kept (${kept.size} of players’ own)`);
        return { ok: true, map: view(m) };
      }).catch((e) => { if (e.code) log(`[maps] a player’s map wasn’t kept: ${e.message}`); return no(e.code ? 'the server couldn’t keep it' : e.message); }).finally(() => { waiting--; });
      last = turn;
      return turn;
    },
    // the project as it was sent, gzipped (null: not theirs)
    open(pid, key) { return this.owns(pid, key) ? readFile(fileOf(key, '.glproject.gz')).catch(() => null) : Promise.resolve(null); },
    remove(pid, key) {
      if (!this.owns(pid, key)) return no('there’s no such map of yours on this server');
      for (const ext of ['.glmap', '.glproject.gz']) if (existsSync(fileOf(key, ext))) unlinkSync(fileOf(key, ext));
      kept.delete(key);
      log(`[maps] ${key} taken away by its owner`);
      return this.list(pid);
    },
  };
}
