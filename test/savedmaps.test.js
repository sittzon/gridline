// Saved maps: what save-map writes is what's played, bit for bit, and a file that isn't such a map never gets in.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync, readFileSync, mkdirSync, truncateSync, readdirSync } from 'node:fs';
import { stopServer } from './stop-server.js';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { saveLevel } from '../tools/save-map.js';
import { checkMap, LIMITS } from '../server/mapcheck.js';
import { loadSavedMaps, MAX_FILE } from '../server/library.js';
import { Game } from '../server/game.js';
import { generateMap } from '../shared/mapgen.js';
import { encodeMap, decodeMap } from '../shared/mapfile.js';
import { levelDefinition, levelLabel, parseLevelKey, savedMapName } from '../shared/levels.js';

let dir;
before(() => { dir = mkdtempSync(join(tmpdir(), 'gridline-maps-')); });
after(() => rmSync(dir, { recursive: true, force: true }));

// every biome
const LEVELS = ['18', '42', '99', '20', '1337'];
// a wrecked-vehicle rule to save with a map (as East Glen, a base map since removed, had it)
const RULE = { lead: 100, tank: [15, 90], jeep: [10, 30], heli: [30, 75] };
const saved = new Map();
const save = (level, slug = 'probe', opts) => saved.get(level + slug) ?? saved.set(level + slug, saveLevel(level, slug, opts)).get(level + slug);
const put = (slug, bytes) => writeFileSync(join(dir, `${slug}.glmap`), bytes);
const quiet = { dir: undefined, log: () => {} };
const load = (...keys) => loadSavedMaps(keys, { ...quiet, dir });

test('a saved map is the generated map, with only its key, name and rules of its own', () => {
  for (const level of LEVELS) {
    const D = decodeMap(save(level).bytes), layout = levelDefinition(level), want = generateMap(layout);
    assert.deepEqual(D.saved, { version: 1, respawn: layout.respawn ?? null }, level);
    assert.equal(D.level, 'map:probe'); assert.equal(D.name, 'Probe');
    delete D.saved; D.level = want.level; D.name = want.name;
    assert.ok(Buffer.compare(encodeMap(D), encodeMap(want)) === 0, `${level}: the rest, bit for bit`);
  }
});

test('a saved map\'s own tickets and bots: the game starts on them, BOTS=0 and BOT_FILL=0 still win, the check holds them in range', () => {
  const D = decodeMap(save('42', 'rules').bytes);
  D.saved = { ...D.saved, tickets: 400, bots: 10 };
  put('rules', encodeMap(D));
  const savedMaps = load('map:rules');
  const game = new Game({ levels: ['map:rules', 7], savedMaps, seedMax: 100, mapRotation: true, bots: 16, botFill: true, log: () => {} });
  assert.deepEqual(game.tickets, [400, 400], 'its tickets');
  assert.equal(game.botTarget, 10, 'its bots, though the archipelago would fill to the player limit');
  game.endRound(); game.resetRound();
  assert.deepEqual(game.tickets, [250, 250], 'the next map, the server\'s own');
  assert.notEqual(game.botTarget, 10);
  assert.equal(new Game({ levels: ['map:rules'], savedMaps, bots: 0, botFill: true, log: () => {} }).botTarget, 0, 'BOTS=0: none');
  assert.equal(new Game({ levels: ['map:rules'], savedMaps, bots: 16, log: () => {} }).botTarget, 16, 'without botFill: BOTS');
  for (const [k, bad] of [['tickets', 10], ['tickets', 2000], ['bots', 65], ['bots', 2.5]]) {
    const B = decodeMap(save('42', 'rules').bytes); B.saved = { ...B.saved, [k]: bad };
    assert.match(String(checkMap(() => decodeMap(encodeMap(B)), 'map:rules')), /whole number/, `${k} ${bad}`);
  }
});

test('keys: map:<slug> and nothing that could be a path or markup', () => {
  assert.equal(parseLevelKey(' MAP:South-Gate '), 'map:south-gate');
  assert.equal(levelLabel('map:south-gate'), 'SOUTH GATE');
  assert.equal(savedMapName('map:a'), 'A');
  for (const bad of ['map:', 'map:-a', 'map:a-', 'map:../index', 'map:a/b', 'map:a.b', 'map:<b>', 'map:a b', `map:${'a'.repeat(41)}`]) assert.equal(parseLevelKey(bad), null, bad);
  assert.throws(() => levelDefinition('map:south-gate'), /saved map/);
});

test('every field of every kind of map refuses what it isn’t', () => {
  const wrong = [['NaN', NaN], ['markup', '<img src=x onerror=1>'], ['object', {}], ['far off', -1e9]], tried = new Set(), through = [];
  for (const level of LEVELS) {
    const { bytes } = save(level), paths = [];
    const seen = new Set();   // one place for each field, however many boxes have it
    (function walk(v, at, name) {
      if (at.length && !tried.has(name)) { tried.add(name); paths.push([at, name]); }
      if (!v || typeof v !== 'object' || seen.has(v)) return;
      seen.add(v);
      if (ArrayBuffer.isView(v)) return;
      for (const k of Object.keys(v)) walk(v[k], [...at, k], Array.isArray(v) ? `${name}[]` : `${name}.${k}`);
    })(decodeMap(bytes), [], '');
    for (const [at, name] of paths) for (const [what, value] of wrong) {
      const decode = () => {
        const D = decodeMap(bytes);
        let o = D;
        for (const k of at.slice(0, -1)) o = o[k];
        o[at.at(-1)] = value;
        return D;
      };
      if (checkMap(decode, 'map:probe') === null) through.push(`${level} ${name}: ${what}`);
    }
  }
  assert.ok(tried.size > 200, `${tried.size} fields`);
  assert.deepEqual(through, []);
});

test('what types can’t say is refused too', () => {
  const { bytes } = save('1337');
  const cases = {
    'another key': (D) => { D.level = 'map:other'; },
    'another name': (D) => { D.name = 'Other'; },
    'a field it doesn’t know': (D) => { D.boxes[0].extra = 1; },
    'ids out of order': (D) => { D.boxes[1].id = 0; },
    'a box inside out': (D) => { [D.boxes[0].min, D.boxes[0].max] = [D.boxes[0].max, D.boxes[0].min]; },
    'a road’s own copy of a bridge': (D) => { const r = D.roads.find((q) => q.bridges.length); r.bridges[0] = structuredClone(r.bridges[0]); },
    'too many depot pads': (D) => { const v = D.vehicleSpawns.find((q) => !q.field); while (D.vehicleSpawns.filter((q) => !q.field).length <= LIMITS.pads) D.vehicleSpawns.push({ ...v }); },
    'a NaN height': (D) => { D.heights[1000] = NaN; },
    'no roads for the bots': (D) => { D.roads = []; },
    'nothing under a block': (D) => {
      const b = D.boxes.find((q) => q.destructible && q.building >= 0 && D.buildings[q.building].wallIds.includes(q.id));
      b.min[1] += 60; b.max[1] += 60;
    },
  };
  for (const [what, change] of Object.entries(cases)) {
    assert.ok(checkMap(() => { const D = decodeMap(bytes); change(D); return D; }, 'map:probe'), what);
  }
});

test('a bad file stops the load, saying which, and can’t write to the terminal', () => {
  const { bytes } = save('1337');
  assert.throws(() => load('map:nowhere'), /map:nowhere.*no such file/);
  put('short', bytes.slice(0, bytes.length >> 1));
  assert.throws(() => load('map:short'), /map:short.*truncated/);
  put('renamed', bytes);
  assert.throws(() => load('map:renamed'), /map:renamed.*level/);
  put('huge', new Uint8Array(0));
  truncateSync(join(dir, 'huge.glmap'), MAX_FILE + 1);
  assert.throws(() => load('map:huge'), /over 12 MB/);
  mkdirSync(join(dir, 'folder.glmap'));
  assert.throws(() => load('map:folder'), /not a file/);

  // a header and a field name that try to write escape codes into the log
  const header = Buffer.from('\u001b]0;owned\u0007\u009b2J'), file = Buffer.alloc(8 + header.length);
  file.writeUInt32BE(0x474c4d50, 0); file.writeUInt32BE(header.length, 4); header.copy(file, 8);
  for (const wrong of [checkMap(() => decodeMap(file), 'map:probe'),
    checkMap(() => ({ ...decodeMap(bytes), ['\u009b2J\u001b[31m']: 1 }), 'map:probe')]) {
    assert.ok(wrong);
    assert.doesNotMatch(wrong, /[\p{Cc}\p{Cf}]/u);
  }

  put('proto', encodeMap(JSON.parse('{"__proto__":{"polluted":1}}')));
  assert.throws(() => load('map:proto'), /bad field names/);
  assert.equal({}.polluted, undefined);
  assert.equal(load('1337', '18', 'map:../../package').size, 0, 'only map:<slug> keys reach the disk');
});

test('in a rotation: served as saved, never generated, its own rules, pristine every round', () => {
  const a = save('1337', 'first-light', { respawn: RULE }), b = save('42', 'far-shore');
  put('first-light', a.bytes); put('far-shore', b.bytes);
  const savedMaps = load('map:first-light', ' map:far-shore ');
  const game = new Game({ levels: ['map:first-light', 'map:far-shore', 7], savedMaps, seedMax: 100, mapRotation: true, bots: 0, log: () => {} });
  let built = 0;
  const build = game.maps.build.bind(game.maps);
  game.maps.build = (level) => { built++; return build(level); };
  const playing = (s) => {
    assert.equal(game.map.level, s.key); assert.equal(game.map.name, s.name);
    assert.ok(Buffer.compare(game.maps.files.get(game.mapFile.hash).bytes, s.bytes) === 0, `${s.key}: the file as saved`);
  };
  playing(a);
  assert.deepEqual(game.respawnRule, RULE);
  const hp = game.map.boxes[0].hp, ground = game.map.heights.slice();
  game.map.boxes[0].hp = hp - 1; game.map.heights[0] += 1;
  assert.equal(game.nextLevel, 'map:far-shore');
  game.endRound(); game.resetRound();
  playing(b);
  assert.equal(game.respawnRule, undefined);
  game.endRound('map:first-light'); game.resetRound();
  playing(a);
  assert.equal(game.map.boxes[0].hp, hp); assert.deepEqual(game.map.heights, ground);
  assert.equal(built, 0, 'nothing was generated');
  assert.equal(game.levelAllowed('map:unknown'), false);
  assert.throws(() => game.endRound('map:unknown'), /not loaded/);
});

test('the server won’t start on a bad saved map', () => {
  put('broken', Buffer.from('not a map at all'));
  for (const key of ['map:broken', 'map:absent']) {
    const r = spawnSync(process.execPath, ['server/index.js'], { encoding: 'utf8', timeout: 15000,
      env: { ...process.env, PORT: '0', HOST: '127.0.0.1', BOTS: '0', LEVELS: key, MAPS_DIR: dir, ADMIN_TOKEN: 'savedmaps-test-only-token-0123' } });
    assert.equal(r.status, 1, key);
    assert.ok(r.stderr.includes(key), r.stderr);
    assert.doesNotMatch(r.stdout, /listening/);
  }
});

test('save-map: writes a loadable file, never over one unless told, and takes no half-given option', () => {
  const out = join(dir, 'cli'), run = (...args) => spawnSync(process.execPath, ['tools/save-map.js', ...args], { encoding: 'utf8', timeout: 30000 });
  assert.equal(run('7', 'seven', '--dir', out).status, 0);
  const first = readFileSync(join(out, 'seven.glmap'));
  assert.equal(loadSavedMaps(['map:seven'], { ...quiet, dir: out }).get('map:seven').name, 'Seven');
  const again = run('18', 'seven', '--dir', out);
  assert.equal(again.status, 1); assert.match(again.stderr, /already there/);
  assert.deepEqual(readFileSync(join(out, 'seven.glmap')), first);
  assert.equal(run('18', 'seven', '--dir', out, '--force').status, 0);
  assert.notDeepEqual(readFileSync(join(out, 'seven.glmap')), first);
  assert.deepEqual(readdirSync(out), ['seven.glmap'], 'no temporary left');
  for (const args of [['7', 'x', '--dir'], ['7', 'x', '--dir', '--force'], ['7']]) assert.equal(run(...args).status, 2, args.join(' '));
  for (const args of [['7', 'Bad Slug', '--dir', out], ['nowhere', 'x', '--dir', out], ['map:seven', 'x', '--dir', out]]) assert.equal(run(...args).status, 1, args.join(' '));
});

test('the commander picks any saved map, as it is on disk now', async () => {
  const { spawn } = await import('node:child_process');
  const port = 21000 + Math.floor(Math.random() * 900), token = 'savedmaps-commander-test-token', maps = join(dir, 'picked');
  mkdirSync(maps, { recursive: true });
  const proc = spawn(process.execPath, ['server/index.js'], { env: { ...process.env, HISTORY: '0', PROFILES: '0', PORT: String(port), HOST: '127.0.0.1', DEV: '1', BOTS: '0', LEVELS: '1337', MAPS_DIR: maps, ADMIN_TOKEN: token }, stdio: ['ignore', 'pipe', 'pipe'] });
  try {
    await new Promise((res, rej) => { proc.stdout.on('data', (d) => { if (String(d).includes('listening')) res(); }); proc.on('exit', (c) => rej(new Error(`server exited ${c}`))); });
    const admin = async (body) => (await fetch(`http://127.0.0.1:${port}/api/admin`, { method: 'POST', headers: { 'X-Gridline-Admin': token }, body: JSON.stringify(body) })).json();
    const stats = async () => (await fetch(`http://127.0.0.1:${port}/api/stats`, { headers: { 'X-Gridline-Admin': token } })).json();
    // saved after the server started, never named in LEVELS
    writeFileSync(join(maps, 'late-arrival.glmap'), save('18', 'late-arrival').bytes);
    writeFileSync(join(maps, 'broken.glmap'), Buffer.from('not a map'));
    assert.deepEqual((await stats()).savedMaps.map((m) => m.key).sort(), ['map:broken', 'map:late-arrival'], 'listed for the commander');
    const bad = await admin({ cmd: 'map', level: 'map:broken' });
    assert.equal(bad.ok, false); assert.match(bad.error, /map:broken.*not a map it can play|can’t be read/);
    assert.doesNotMatch(bad.error, new RegExp(maps.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), 'no paths of this machine in the reply');
    const ok = await admin({ cmd: 'map', level: 'late-arrival' });   // by its file name alone
    assert.equal(ok.ok, true, ok.error);
    assert.equal((await stats()).nextLevel, 'map:late-arrival');
    const next = await admin({ cmd: 'map', level: 'next' });   // never read as a saved map called next
    assert.equal(next.ok, true, next.error);
  } finally { await stopServer(proc); }
});

test('a saved map saved again is played as it is now, even on itself', () => {
  const key = 'map:again', a = save('7', 'again'), b = save('8', 'again');
  const game = new Game({ levels: [key], savedMaps: new Map([[key, { key, name: 'Again', seed: 7, biome: decodeMap(a.bytes).biome, bytes: a.bytes, hash: 'a'.repeat(24) }]]), bots: 0, log: () => {} });
  const first = game.mapFile.hash;
  game.savedMaps.set(key, { key, name: 'Again', seed: 8, biome: decodeMap(b.bytes).biome, bytes: b.bytes, hash: 'b'.repeat(24) });
  game.endRound(key); game.resetRound();
  assert.notEqual(game.mapFile.hash, first, 'the new file');
  assert.ok(Buffer.compare(Buffer.from(game.maps.files.get(game.mapFile.hash).bytes), Buffer.from(b.bytes)) === 0);
});

test('the commander’s reset reads the saved map being played again', async () => {
  const { spawn } = await import('node:child_process');
  const port = 21000 + Math.floor(Math.random() * 900), token = 'savedmaps-reset-test-token-0123', maps = join(dir, 'reset');
  mkdirSync(maps, { recursive: true });
  writeFileSync(join(maps, 'edited.glmap'), save('18', 'edited').bytes);
  const proc = spawn(process.execPath, ['server/index.js'], { env: { ...process.env, HISTORY: '0', PROFILES: '0', PORT: String(port), HOST: '127.0.0.1', DEV: '1', BOTS: '0', LEVELS: 'map:edited', MAPS_DIR: maps, ADMIN_TOKEN: token }, stdio: ['ignore', 'pipe', 'pipe'] });
  try {
    await new Promise((res, rej) => { proc.stdout.on('data', (d) => { if (String(d).includes('listening')) res(); }); proc.on('exit', (c) => rej(new Error(`server exited ${c}`))); });
    const admin = async (body) => (await fetch(`http://127.0.0.1:${port}/api/admin`, { method: 'POST', headers: { 'X-Gridline-Admin': token }, body: JSON.stringify(body) })).json();
    const same = await admin({ cmd: 'reset' });
    assert.equal(same.ok, true, same.error); assert.doesNotMatch(same.msg, /reloaded/, 'unchanged on disk: the same map');
    writeFileSync(join(maps, 'edited.glmap'), save('7', 'edited').bytes);   // saved again in the editor
    const fresh = await admin({ cmd: 'reset' });
    assert.equal(fresh.ok, true, fresh.error); assert.match(fresh.msg, /reloaded/);
    writeFileSync(join(maps, 'edited.glmap'), Buffer.from('not a map'));
    const bad = await admin({ cmd: 'reset' });
    assert.equal(bad.ok, false, 'a broken file is refused and the round goes on');
  } finally { await stopServer(proc); }
});
