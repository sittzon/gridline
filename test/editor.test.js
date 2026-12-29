// The level editor (tools/editor/): edits that change only what they say, a document that saves only what the game
// can play and never over something it didn't mean to, and a local server that nobody else can drive.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { connect } from 'node:net';
import { request } from 'node:http';
import { saveLevel } from '../tools/save-map.js';
import { openBase, applyOp, compile, readEdits, Refused, roadFit, streetFit, VER } from '../tools/editor/model.js';
import { Doc, projectFileOf } from '../tools/editor/disk.js';
import { refresh } from '../tools/editor/refresh.js';
import { ground } from '../tools/editor/brush.js';
import { clearing, quadsMeet } from '../tools/editor/houses.js';
import { createEditor, TOKEN_HEADER, TOKEN } from '../tools/editor/server.js';
import { checkMap } from '../server/mapcheck.js';
import { loadSavedMaps } from '../server/library.js';
import { Game } from '../server/game.js';
import { encodeMap, decodeMap } from '../shared/mapfile.js';
import { VT } from '../shared/vehicles.js';

let dir;
before(() => { dir = mkdtempSync(join(tmpdir(), 'gridline-editor-')); });
after(() => rmSync(dir, { recursive: true, force: true }));
const same = (a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)) === 0;
const built = (base, edits, key = 'map:probe') => { const D = compile(base, edits); D.level = key; D.name = 'Probe'; return encodeMap(D); };

// the first op of a kind that the model takes, looking outwards from a point
function find(base, edits, make, p, radii = [16, 24, 32, 44, 60, 80]) {
  for (const r of radii) for (let k = 0; k < 16; k++) {
    const a = k * Math.PI / 8, op = make(Math.round(p.x + Math.cos(a) * r), Math.round(p.z + Math.sin(a) * r));
    try { const next = applyOp(base, edits, op); compile(base, next); return { op, next }; } catch (e) { if (!(e instanceof Refused)) throw e; }
  }
  return null;
}

test('edits: nothing touched is the base exactly, every edit plays, and home is home', () => {
  for (const level of ['1337', '18', '42', '99', '20']) {
    const { bytes, key } = saveLevel(level, 'probe'), base = openBase(bytes);
    assert.ok(same(built(base, base.edits), bytes), `${level}: untouched`);
    let e = base.edits;
    const steps = [
      ['move a flag', (x, z) => ({ do: 'move', kind: 'flag', i: 0, x, z }), e.flags[0]],
      ['move an HQ', (x, z) => ({ do: 'move', kind: 'hq', i: 1, x, z }), e.hqs[1]],
      ['add a flag', (x, z) => (e.flags.length < 6 ? { do: 'add', kind: 'flag', x, z } : { do: 'remove', kind: 'flag', i: 1 }), e.flags[2]],
      ['add a jeep', (x, z) => ({ do: 'add', kind: 'spawn', type: VT.JEEP, team: 0, x, z }), e.hqs[0]],
    ];
    for (const [what, make, near] of steps) {
      const got = find(base, e, make, near);
      assert.ok(got, `${level}: ${what} somewhere`);
      const out = built(base, got.next, key);
      assert.equal(checkMap(() => decodeMap(out), key), null, `${level}: ${what}, and the game can play it`);
      if (got.op.do === 'move') {
        const back = applyOp(base, got.next, { do: 'home', kind: got.op.kind, i: got.op.i });
        assert.ok(same(built(base, back), built(base, e)), `${level}: ${what} and back`);
      }
      e = got.next;
    }
    e = applyOp(base, e, { do: 'remove', kind: 'flag', i: 0 });
    const out = built(base, e, key);
    assert.equal(checkMap(() => decodeMap(out), key), null, `${level}: a flag taken away`);
    // and a battle runs on it
    const game = new Game({ levels: [key], savedMaps: loadSavedMaps([], { log: () => {} }).set(key, { key, name: 'Probe', seed: 1, biome: decodeMap(out).biome, bytes: out }), bots: 10, log: () => {} });
    for (let t = 0; t < 600; t++) game.update();
    assert.ok([...game.players.values()].some((p) => p.alive), `${level}: bots deploy and live`);
  }
});

test('edits: what the model refuses, and what a project file can’t smuggle in', () => {
  const { bytes } = saveLevel('1337', 'probe'), base = openBase(bytes), e = base.edits;
  const no = (op, why) => assert.throws(() => compile(base, applyOp(base, e, op)), (err) => err instanceof Refused && why.test(err.message), JSON.stringify(op));
  const [a, b] = e.flags;
  no({ do: 'move', kind: 'flag', i: 0, x: b.x + 3, z: b.z }, /overlap another flag/);
  no({ do: 'move', kind: 'flag', i: 0, x: 999, z: 0 }, /outside|number/);
  no({ do: 'move', kind: 'hq', i: 0, x: e.hqs[1].x - 20, z: e.hqs[1].z }, /within 100 m/);
  no({ do: 'remove', kind: 'hq', i: 0 }, /two HQs/);
  no({ do: 'set', kind: 'flag', i: 0, title: '<img src=x>' }, /title/);
  no({ do: 'set', kind: 'flag', i: 0, colour: 'red' }, /no colour/);
  no({ do: 'add', kind: 'spawn', type: VT.GONDOLA, team: 0, x: 0, z: 0 }, /can be placed/);
  no({ do: 'move', kind: 'flag', i: 0, x: NaN, z: 0 }, /number/);
  no({ do: 'add', kind: 'spawn', type: VT.TANK, team: 0, x: a.x, z: a.z }, /in the way|steep|water/);
  let six = e;
  for (let i = six.flags.length; i < 6; i++) six = applyOp(base, six, { do: 'add', kind: 'flag', x: 0, z: i });
  assert.throws(() => applyOp(base, six, { do: 'add', kind: 'flag', x: 0, z: 0 }), /6 flags/);

  assert.deepEqual(readEdits(base, structuredClone(e)), e);
  for (const [what, spoil] of [
    ['a base flag twice', (q) => { q.flags[1].from = q.flags[0].from; }],
    ['a base flag that isn’t', (q) => { q.flags[0].from = 99; }],
    ['three HQs', (q) => { q.hqs.push({ x: 0, z: 0 }); }],
    ['a NaN', (q) => { q.spawns[0].x = NaN; }],
    ['markup', (q) => { q.flags[0].title = '<b>'; }],
    ['seven flags', (q) => { while (q.flags.length < 7) q.flags.push({ from: -1, x: 0, z: 0, title: '', level: false }); }],
    ['no list', (q) => { q.spawns = {}; }],
  ]) {
    const q = structuredClone(e);
    spoil(q);
    assert.throws(() => readEdits(base, q), Refused, what);
  }
  const islands = openBase(saveLevel('18', 'probe').bytes), q = structuredClone(islands.edits);
  q.spawns.find((s) => s.type === VT.GONDOLA).x += 5;
  assert.throws(() => readEdits(islands, q), /cable cars/);
});

test('document: saved as the game plays it, and never over what it didn’t mean to', () => {
  const doc = new Doc(join(dir, 'doc'));
  doc.open({ seed: 7, biome: 'desert', size: 500 });
  assert.equal(doc.state().size, 500);
  assert.throws(() => doc.save('Bad Name'), /file name/);
  const hq = doc.state().hqs[0];
  doc.edit({ do: 'move', kind: 'hq', i: 0, x: hq.x + 6, z: hq.z });
  assert.ok(doc.dirty);
  assert.throws(() => doc.open({ seed: 8 }), (e) => e.code === 'unsaved');
  const first = readFileSync(doc.save('dune-sea'));
  assert.ok(!doc.dirty);
  assert.equal(loadSavedMaps(['map:dune-sea'], { dir: join(dir, 'doc'), log: () => {} }).get('map:dune-sea').name, 'Dune Sea');
  assert.deepEqual(readdirSync(join(dir, 'doc')).sort(), ['dune-sea.glmap', 'dune-sea.glproject'], 'nothing else written');

  doc.undo(); doc.redo();
  doc.edit({ do: 'move', kind: 'hq', i: 0, x: hq.x + 7, z: hq.z });
  assert.ok(!same(readFileSync(doc.save('dune-sea')), first), 'its own file, saved again');
  const other = new Doc(join(dir, 'doc'));
  other.open({ seed: 9 });
  const clash = (() => { try { other.save('dune-sea'); } catch (e) { return e; } })();
  assert.equal(clash.code, 'exists', 'another map of that name');
  other.save('dune-sea', { replace: clash.more.replace });
  doc.edit({ do: 'home', kind: 'hq', i: 0 });
  assert.equal((() => { try { doc.save('dune-sea'); } catch (e) { return e.code; } })(), 'exists', 'changed on disk since it was opened');

  // opened again: from the project, edits and all; a project that no longer makes the map: from the map
  const back = new Doc(join(dir, 'doc'));
  back.open({ slug: 'dune-sea' });
  assert.equal(back.state().biome, decodeMap(readFileSync(join(dir, 'doc/dune-sea.glmap'))).biome);
  assert.ok(back.past.length === 0 && !back.note);
  const proj = projectFileOf('map:dune-sea', join(dir, 'doc'));
  writeFileSync(proj, encodeMap({ format: 'gridline-project', version: 1, origin: null, base: decodeMap(saveLevel('3', 'x').bytes), edits: openBase(saveLevel('3', 'x').bytes).edits }));
  back.open({ slug: 'dune-sea' });
  assert.match(back.note, /no longer makes the map/);
  assert.ok(same(back.built.bytes, readFileSync(join(dir, 'doc/dune-sea.glmap'))), 'the saved map is the starting point');
  writeFileSync(proj, 'junk');
  back.open({ slug: 'dune-sea' });
  assert.match(back.note, /wasn’t used/);

  // what the game couldn't play isn't saved
  const lost = new Doc(join(dir, 'doc'));
  lost.open({ seed: 1337 });
  lost.base.bytes = (() => {   // a wall block lifted off what holds it up
    const D = decodeMap(lost.base.bytes), b = D.boxes.find((q) => q.destructible && q.building >= 0 && D.buildings[q.building].wallIds.includes(q.id));
    b.min[1] += 60; b.max[1] += 60;
    return encodeMap(D);
  })();
  lost.take(lost.edits);
  assert.ok(lost.state().wrong);
  assert.throws(() => lost.save('no-roads'), /can’t be saved/);
  assert.ok(!existsSync(join(dir, 'doc/no-roads.glmap')));
});

// ---- the server, as a browser or anyone else on this machine sees it
let E;
const call = (path, { method = 'GET', headers = {}, body } = {}) => new Promise((resolve, reject) => {
  const q = request({ host: '127.0.0.1', port: E.port, path, method, headers: { host: `127.0.0.1:${E.port}`, ...headers } }, (r) => {
    const parts = []; r.on('data', (d) => parts.push(d)); r.on('end', () => resolve({ status: r.statusCode, headers: r.headers, text: Buffer.concat(parts).toString() }));
  });
  q.on('error', reject);
  q.end(body);
});
const json = (body, more = {}) => ({ method: 'POST', body: JSON.stringify(body), headers: { [TOKEN_HEADER]: TOKEN, origin: E.origin, 'content-type': 'application/json', ...more } });

test('server: 127.0.0.1 only, the key, the exact host and origin', async () => {
  await assert.rejects(createEditor({ host: '0.0.0.0', port: 0, dir }), /127\.0\.0\.1 only/);
  E = await createEditor({ port: 0, dir: join(dir, 'served'), level: '42', log: () => {} });
  try {
    const page = await call('/');
    assert.equal(page.status, 200);
    assert.match(page.text, /\/editor\/client\.js/);
    assert.match(page.headers['content-security-policy'], /frame-ancestors 'none'/);
    assert.equal((await call('/sw.js')).status, 404, 'no service worker over an editor');
    // every engine module the game client and the editor's own client import is served (a missing mount hangs on Loading)
    const fieldkitImports = new Set();
    for (const d of ['public/js', 'tools/editor', 'shared']) for (const f of readdirSync(new URL(`../${d}`, import.meta.url))) {
      if (f.endsWith('.js')) for (const m of readFileSync(new URL(`../${d}/${f}`, import.meta.url), 'utf8').matchAll(/from '(\/fieldkit\/[^']+)'/g)) fieldkitImports.add(m[1]);
    }
    assert.ok(fieldkitImports.has('/fieldkit/quality/index.js'));
    for (const p of fieldkitImports) assert.equal((await call(p)).status, 200, p);
    const state = JSON.parse((await call('/editor/api/state', { headers: { [TOKEN_HEADER]: TOKEN } })).text);
    assert.equal(state.ok, true);
    for (const [what, opts] of [
      ['no key', { headers: {} }], ['a wrong key', { headers: { [TOKEN_HEADER]: 'x' } }],
      ['another host', { headers: { [TOKEN_HEADER]: TOKEN, host: 'evil.example' } }],
      ['a rebound name', { headers: { [TOKEN_HEADER]: TOKEN, host: `evil.example:${E.port}` } }],
      ['through a proxy', { headers: { [TOKEN_HEADER]: TOKEN, 'x-forwarded-for': '203.0.113.9' } }],
      ['another page', { headers: { [TOKEN_HEADER]: TOKEN, origin: 'http://evil.example' } }],
      ['another site', { headers: { [TOKEN_HEADER]: TOKEN, 'sec-fetch-site': 'cross-site' } }],
    ]) assert.equal((await call('/editor/api/state', opts)).status, 403, what);
    const at = [5, -5, 8, -8, 12].map((d) => ({ do: 'move', kind: 'hq', i: 0, x: state.hqs[0].x + d, z: state.hqs[0].z })).find((o) => !E.doc.preview(o));
    assert.ok(at, 'somewhere the HQ may go');
    const op = { rev: state.rev, op: at };
    for (const [what, opts] of [
      ['a write without an origin', { method: 'POST', body: JSON.stringify(op), headers: { [TOKEN_HEADER]: TOKEN, 'content-type': 'application/json' } }],
      ['a form post', json(op, { 'content-type': 'text/plain' })],
      ['another origin', json(op, { origin: `http://localhost:${E.port + 1}` })],
    ]) assert.equal((await call('/editor/api/edit', opts)).status, 403, what);
    assert.equal(E.doc.rev, state.rev, 'nothing changed');
    assert.equal((await call('/editor/api/edit', json({ rev: state.rev, op: { do: 'move', kind: 'hq', i: 0, x: 'x'.repeat(20000) } }))).status, 422, 'too much at once');
    assert.equal((await call('/editor/api/nothing', json({}))).status, 404);
    const stale = await call('/editor/api/edit', json({ ...op, rev: state.rev - 1 }));
    assert.equal(stale.status, 409);
    const ok = await call('/editor/api/edit', json(op));
    assert.equal(ok.status, 200);
    assert.equal(JSON.parse(ok.text).hash, E.game.mapFile.hash, 'the view is sent the edited map');
    for (const slug of ['../escape', 'a/b', 'x.glmap', '']) assert.equal((await call('/editor/api/save', json({ rev: E.doc.rev, slug }))).status, 422, slug);
    assert.equal((await call('/editor/api/save', json({ rev: E.doc.rev, slug: 'ok-map' }))).status, 200);
    assert.deepEqual(readdirSync(join(dir, 'served')).sort(), ['ok-map.glmap', 'ok-map.glproject']);
    // a page elsewhere can't open the battle's socket either
    const upgrade = (origin) => new Promise((resolve) => {
      const s = connect(E.port, '127.0.0.1', () => s.write(`GET /ws HTTP/1.1\r\nHost: 127.0.0.1:${E.port}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n${origin ? `Origin: ${origin}\r\n` : ''}\r\n`));
      s.once('data', (d) => { resolve(String(d).split('\r\n')[0]); s.destroy(); });
    });
    assert.match(await upgrade('http://evil.example'), / 403 /);
    assert.match(await upgrade(null), / 403 /);
    assert.match(await upgrade(E.origin), / 101 /);
  } finally { await E.close(); }
});

test('playtest: a game on the map as it is, gone when the editor is', async () => {
  E = await createEditor({ port: 0, dir: join(dir, 'play'), level: '1337', log: () => {} });
  try {
    const url = E.play.url ?? await E.play.start(E.doc.key, E.doc.built.bytes);
    const status = await (await fetch(`${url}api/status`)).json();
    assert.equal(status.level, 'map:untitled');
    assert.ok(!existsSync(join(dir, 'play')), 'nothing saved to play it');
    E.play.stop();
    await new Promise((r) => setTimeout(r, 600));
    await assert.rejects(fetch(`${url}api/status`));
  } finally { await E.close(); }
  // an editor killed outright takes its game with it
  const child = spawn(process.execPath, ['--input-type=module', '-e', `
    const { createEditor } = await import(${JSON.stringify(new URL('../tools/editor/server.js', import.meta.url).href)});
    const E = await createEditor({ port: 0, dir: ${JSON.stringify(join(dir, 'kill'))}, level: '42', log: () => {} });
    console.log(await E.play.start(E.doc.key, E.doc.built.bytes));`], { stdio: ['ignore', 'pipe', 'inherit'] });
  const url = await new Promise((resolve) => child.stdout.on('data', (d) => { const m = /http:\S+/.exec(String(d)); if (m) resolve(m[0]); }));
  assert.equal((await fetch(`${url}api/status`)).status, 200);
  child.kill('SIGKILL');
  let gone = false;
  for (let i = 0; i < 40 && !gone; i++) { await new Promise((r) => setTimeout(r, 150)); gone = await fetch(`${url}api/status`).then(() => false, () => true); }
  assert.ok(gone, 'the playtest server outlived its editor');
});

// ---- phase 4: objects
test('objects: everything belongs to one, and taking one away leaves the rest as it was', async () => {
  for (const level of ['1337', '42@desert', '18']) {
    const { bytes, key } = saveLevel(level, 'probe'), base = openBase(bytes), B = decodeMap(bytes), O = base.objects;
    const kinds = new Set(O.list.map((o) => o.kind));
    for (const k of ['house', 'tree', 'bush', 'prop', 'mast', 'structure']) assert.ok(kinds.has(k), `${level}: ${k}s`);
    // one of each kind, taken away and put back
    for (const kind of kinds) {
      const o = O.list.find((q) => q.kind === kind), e = applyOp(base, base.edits, { do: 'remove', kind: 'object', uid: o.uid });
      const D = compile(base, e); D.level = key;
      const u = encodeMap(D);
      assert.equal(checkMap(() => decodeMap(u), key), null, `${level}: ${o.uid} taken away, and the game can play it`);
      const mine = new Set(o.boxes), left = decodeMap(u);
      for (const b of B.boxes) {
        if (mine.has(b.id)) assert.equal(left.boxes[b.id].min[1], -99, `${level} ${o.uid}: its box ${b.id} is buried`);
        else assert.deepEqual([left.boxes[b.id].min, left.boxes[b.id].max], [b.min, b.max], `${level} ${o.uid}: box ${b.id} is where it was`);
      }
      assert.ok(same(Buffer.from(left.heights.buffer), Buffer.from(B.heights.buffer)), `${level} ${o.uid}: the ground`);
      assert.ok(same(built(base, applyOp(base, e, { do: 'restore', kind: 'object', uid: o.uid }), B.level), bytes), `${level} ${o.uid}: put back`);
    }
    // a house taken away: the floors and doors after it keep their looks
    const houses = O.list.filter((q) => q.kind === 'house');
    const D = compile(base, applyOp(base, base.edits, { do: 'remove', kind: 'object', uid: houses[0].uid }));
    for (const b of D.buildings) {
      const was = B.buildings.find((q) => q.x0 === b.x0 && q.z0 === b.z0 && q.y0 === b.y0);
      assert.equal(b.tiles ?? (!b.barn && b.id * 7919 % 3 === 0), !was.barn && was.id * 7919 % 3 === 0, `${level}: a floor's tiles`);
    }
    for (const d of D.doors) assert.equal((d.col ?? d.id) % 6, B.doors.find((q) => q.a0 === d.a0 && q.c === d.c && q.y === d.y).id % 6, `${level}: a door's colour`);
  }
});

test('houses: moved, turned and placed from the catalogue; home is home', async () => {
  const { CATALOGUE } = await import('../tools/editor/houses.js');
  const { bytes, key } = saveLevel('1337', 'probe'), base = openBase(bytes);
  const house = base.objects.list.find((o) => o.kind === 'house' && [[6, 0, 1], [0, 6, 1], [-6, 0, 2], [0, -6, 3], [8, 8, 0]].some(([dx, dz, turns]) => !refused(() => compile(base, applyOp(base, base.edits, { do: 'move', kind: 'object', uid: o.uid, dx, dz, turns })))));
  assert.ok(house, 'a house that may move');
  let e = null;
  for (const [dx, dz, turns] of [[6, 0, 1], [0, 6, 1], [-6, 0, 2], [0, -6, 3], [8, 8, 0]]) {
    const next = applyOp(base, base.edits, { do: 'move', kind: 'object', uid: house.uid, dx, dz, turns });
    if (!refused(() => compile(base, next))) { e = next; break; }
  }
  const out = built(base, e, key);
  assert.equal(checkMap(() => decodeMap(out), key), null);
  const M = decodeMap(out), moved = M.buildings.find((b) => b.fr !== undefined);
  assert.ok(moved && M.frames[moved.fr], 'the moved house has its frame (shared/frames.js: its trim is built at home and carried)');
  assert.ok(M.boxes.filter((b) => b.building === moved.id).every((b) => b.fr === moved.fr && b.lmin), 'its boxes are in its frame');
  // any angle, in whole degrees: the frame turns that far, and the game can play it
  let angled = 0;
  for (const deg of [30, 37]) {
    let turned = null;
    for (const [dx, dz] of [[0, 0], [6, 0], [0, 6], [-6, 0], [0, -6], [10, 10]]) {
      const next = applyOp(base, base.edits, { do: 'move', kind: 'object', uid: house.uid, dx, dz, deg });
      if (!refused(() => compile(base, next))) { turned = next; break; }
    }
    if (!turned) continue;
    const T = decodeMap(built(base, turned, key)), f = T.frames[T.buildings.find((b) => b.fr !== undefined).fr];
    assert.ok(Math.abs(f.yaw - deg * Math.PI / 180) < 1e-12, `${deg} degrees`);
    assert.equal(checkMap(() => decodeMap(built(base, turned, key)), key), null, `${deg} degrees: the game can play it`);
    angled++;
  }
  assert.ok(angled > 0, 'turned to an angle somewhere');
  assert.throws(() => applyOp(base, base.edits, { do: 'move', kind: 'object', uid: house.uid, dx: 0, dz: 0, deg: 12.5 }), /whole degrees/);
  // a project from before any angle: its quarter turns read as 90 degrees each
  const old = structuredClone(e); old.at[house.uid] = { dx: old.at[house.uid].dx, dz: old.at[house.uid].dz, turns: old.at[house.uid].deg / 90 };
  if (Number.isInteger(old.at[house.uid].turns)) assert.deepEqual(readEdits(base, old).at[house.uid], e.at[house.uid]);
  assert.ok(same(built(base, applyOp(base, e, { do: 'move', kind: 'object', uid: house.uid, dx: 0, dz: 0, turns: 0 })), bytes), 'home');
  assert.throws(() => applyOp(base, base.edits, { do: 'move', kind: 'object', uid: house.uid, dx: 0.5, dz: 0, turns: 0 }), /whole metres/);
  // one of every catalogue house, somewhere it fits
  const f = base.edits.flags[0];
  for (const kind of Object.keys(CATALOGUE)) {
    let placed = null;
    for (let r = 30; r < 140 && !placed; r += 10) for (let k = 0; k < 12 && !placed; k++) {
      const next = applyOp(base, base.edits, { do: 'add', kind: 'house', house: kind, x: f.x + Math.cos(k * 0.52) * r, z: f.z + Math.sin(k * 0.52) * r, turns: k % 4 });
      if (!refused(() => compile(base, next))) placed = next;
    }
    assert.ok(placed, `${kind}: somewhere`);
    const u = built(base, placed, key);
    assert.equal(checkMap(() => decodeMap(u), key), null, `${kind}: the game can play it`);
    assert.deepEqual(readEdits(base, structuredClone(placed)), placed, `${kind}: a project can hold it`);
  }
});
const refused = (fn) => { try { fn(); return false; } catch (e) { if (e instanceof Refused) return true; throw e; } };

test('things: what moves, by its own steps; what carries its ground; what stays', async () => {
  const { MOVES } = await import('../tools/editor/things.js');
  const { bytes, key } = saveLevel('42@desert', 'probe'), base = openBase(bytes), B = decodeMap(bytes);
  for (const kind of ['tree', 'bush', 'prop', 'lamp', 'bags', 'structure', 'fort', 'radar']) {
    const rule = MOVES[kind];
    let moved = null;
    for (const o of base.objects.list.filter((q) => q.kind === kind).slice(0, 6)) {
      for (const d of rule.carry ? [20, 30, 40, 55, 70, 85, 100] : [2, 3, 5, 8]) for (const [dx, dz] of [[d, 0], [0, d], [-d, 0], [0, -d], [d, d], [-d, d], [d, -d], [-d, -d]]) {   // (diagonals too: 42's radar has a pipe run, a bridge and a road on each side)
        if (moved) break;
        const e = applyOp(base, base.edits, { do: 'move', kind: 'object', uid: o.uid, dx: Math.round(dx / rule.step) * rule.step, dz: Math.round(dz / rule.step) * rule.step, turns: 0 });
        if (!refused(() => compile(base, e))) moved = { o, e };
      }
      if (moved) break;
    }
    assert.ok(moved, `${kind}: somewhere it may go`);
    const { o, e } = moved, D = compile(base, e); D.level = key;
    const u = encodeMap(D), M = decodeMap(u);
    assert.equal(checkMap(() => decodeMap(u), key), null, `${kind}: the game can play it`);
    if (rule.carry) {   // the ground it stands on came with it: each box as high above it as before
      const at = e.at[o.uid], ground = (m, x, z) => { const g = m.res, c = m.cell, i = Math.round((x + m.half) / c), j = Math.round((z + m.half) / c); return m.heights[j * (g + 1) + i]; };
      for (const id of o.boxes.slice(0, 40)) {
        const b = B.boxes[id], c = M.boxes[id], x = (b.min[0] + b.max[0]) / 2, z = (b.min[2] + b.max[2]) / 2;
        assert.equal(c.min[1] - ground(M, x + at.dx, z + at.dz), b.min[1] - ground(B, x, z), `${kind}: box ${id} on its own ground`);
      }
    }
    assert.ok(same(built(base, applyOp(base, e, { do: 'move', kind: 'object', uid: o.uid, dx: 0, dz: 0, turns: 0 }), B.level), bytes), `${kind}: home`);
  }
  const fort = base.objects.list.find((o) => o.kind === 'fort');
  assert.ok(fort.boxes.some((id) => B.boxes[id].kind !== 4), 'the fort’s curtain walls are the fort’s');
  assert.throws(() => applyOp(base, base.edits, { do: 'move', kind: 'object', uid: fort.uid, dx: 1, dz: 0, turns: 0 }), /steps of 2.5/);
  assert.throws(() => applyOp(base, base.edits, { do: 'move', kind: 'object', uid: base.objects.list.find((o) => o.kind === 'tree').uid, dx: 1, dz: 0, turns: 1 }), /doesn’t turn/);
  const alpine = openBase(saveLevel('18', 'probe-alpine').bytes);   // what stays: a cable car (masts move now)
  assert.throws(() => applyOp(alpine, alpine.edits, { do: 'move', kind: 'object', uid: alpine.objects.list.find((o) => o.kind === 'cable').uid, dx: 5, dz: 0, turns: 0 }), /stays where it is/);
});

// ---- phase 5: the ground and roads
test('ground and roads: brushes, a bridged road bots drive over, bot paths, roads taken away', async () => {
  const { trial } = await import('../tools/editor/trial.js');
  const { liveMap } = await import('../shared/map.js');
  const { bytes, key } = saveLevel('1337', 'probe'), base = openBase(bytes), B = decodeMap(bytes), live = liveMap(decodeMap(bytes));
  const playable = (e) => { const D = compile(base, e); D.level = key; const u = encodeMap(D); assert.equal(checkMap(() => decodeMap(u), key), null); return u; };
  const f = B.flags[0];
  for (const tool of ['raise', 'lower', 'smooth', 'flatten', 'restore']) playable(applyOp(base, base.edits, { do: 'stroke', kind: 'ground', tool, pts: [[f.x + 30, f.z], [f.x + 40, f.z + 5]], r: 12, amount: 3 }));
  {  // a brush over a road moves the ground under it (the road is painted on the ground)
    // a stretch of road on dry ground with nothing standing within the brush's reach (what stands holds the ground)
    // (trees and scatter give way: they hold nothing, as the editor's pinsOf has it)
    const loose = new Set([...B.trees.map((t) => t.boxId), ...B.props.filter((q) => q.support < 0 && ['fern', 'log', 'stump', 'rock_a', 'rock_b', 'rock_c'].includes(q.t)).map((q) => q.boxId)]);
    const clear = ([x, z]) => live.heightAt(x, z) > 1 && live.queryBoxes(x - 12, -50, z - 12, x + 12, 200, z + 12, []).every((b) => loose.has(b.id));
    const [x, z] = B.roads.filter((q) => !q.track && !q.path && !q.spans.length && q.pts.length > 20).flatMap((q) => q.pts).find(clear);
    const D = decodeMap(playable(applyOp(base, base.edits, { do: 'stroke', kind: 'ground', tool: 'raise', pts: [[x, z]], r: 10, amount: 3 })));
    assert.ok(liveMap(D).heightAt(x, z) > live.heightAt(x, z) + 1, 'the road is raised with the ground');
  }
  assert.throws(() => applyOp(base, base.edits, { do: 'stroke', kind: 'ground', tool: 'dig', pts: [[0, 0]], r: 5, amount: 1 }), /no such brush/);
  // every road across the river taken away; one new road across it, bridged, joining the banks' roads
  const crossing = B.roads.map((r, i) => [r, i]).filter(([r]) => r.spans.length || r.pts.some(([x, z]) => live.heightAt(x, z) < 0.6)).map(([, i]) => i);
  let e = base.edits;
  for (const i of crossing) e = applyOp(base, e, { do: 'remove', kind: 'road', uid: `base:${i}` });
  const kept = B.roads.filter((r, i) => !crossing.includes(i) && !r.track && !r.infantry).flatMap((r) => r.pts.filter((_, k) => k % 3 === 0));
  const wet = (a, b) => { let n = 0; for (let t = 0.04; t < 0.96; t += 0.02) if (live.heightAt(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t) < 0.3) n++; return n; };
  const pairs = [];
  for (const p of kept) for (const q of kept) { const d = Math.hypot(p[0] - q[0], p[1] - q[1]); if (d > 35 && d < 170 && wet(p, q) >= 3) pairs.push([p, q, d]); }
  pairs.sort((x, y) => x[2] - y[2]);
  let made = null;
  for (const [p, q] of pairs.slice(0, 200)) {
    const next = applyOp(base, e, { do: 'add', kind: 'road', ctrl: [p, q], follow: true });   // (routed round what's built: seed 1337's roads keep further from the river than East Glen's did)
    try { const D = compile(base, next); D.level = key; const u = encodeMap(D); if (!checkMap(() => decodeMap(u), key)) { made = u; break; } } catch (err) { if (!(err instanceof Refused)) throw err; }
  }
  assert.ok(made, 'a new road across the river that bots can route over');
  const M = decodeMap(made);
  assert.ok(M.bridges.length >= 1, 'bridged where it crosses the water (the old crossings\' bridges went with them)');
  const out = await trial(made, key, { seconds: 240, bots: 16 });
  assert.ok(out.bridges.some((b) => b.vehicleSeconds > 0), `bots drive over it (${out.bridges.map((b) => b.vehicleSeconds)} vehicle-seconds)`);
  // a bot path: routed along, not drawn, not a road on the ground
  const withPath = decodeMap(playable(applyOp(base, base.edits, { do: 'add', kind: 'road', path: true, ctrl: [[f.x + 20, f.z + 20], [f.x + 60, f.z + 40]] })));
  assert.equal(withPath.roads.at(-1).path, true);
  assert.equal(withPath.roadPts.length, B.roadPts.length);
});

test('a map’s own road made editable: the same line and junctions, then its points move', () => {
  const { bytes, key } = saveLevel('1337', 'adopt'), base = openBase(bytes), B = decodeMap(bytes);
  const playable = (e) => { const D = compile(base, e); D.level = key; const u = encodeMap(D); assert.equal(checkMap(() => decodeMap(u), key), null); return decodeMap(u); };
  B.roads.forEach((o, i) => {   // every road of seed 1337: the same line within a metre, the same ends
    const e = applyOp(base, base.edits, { do: 'adopt', kind: 'road', uid: `base:${i}` }), M = playable(e), r = M.roads.at(-1);
    assert.deepEqual(e.cut, [i]);
    assert.equal(M.roads.length, B.roads.length);
    assert.deepEqual([r.from, r.to, !!r.track, !!r.infantry], [o.from, o.to, !!o.track, !!o.infantry], `road ${i}: its ends and kind`);
    for (const p of o.pts) assert.ok(Math.min(...r.pts.map((q) => Math.hypot(q[0] - p[0], q[1] - p[1]))) < 1, `road ${i}: on its old line`);
    assert.deepEqual(readEdits(base, structuredClone(e)), e);
  });
  const i = B.roads.findIndex((o) => !o.track && !o.spans.length && o.pts.length > 40), move = (c, k) => c.map((p, j) => (j === k ? [p[0] + 6, p[1] + 6] : p.slice()));
  const fit = roadFit(base, i), k = fit.length >> 1, first = move(fit, k);   // the first drag: taken over with its points as dragged
  let e = applyOp(base, base.edits, { do: 'adopt', kind: 'road', uid: `base:${i}`, ctrl: first });
  const mine = e.roads.at(-1), runs = (r, p) => r.pts.some((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) < 0.5);
  assert.deepEqual(mine.ctrl, first);
  assert.ok(runs(playable(e).roads.at(-1), first[k]), 'it runs through the dragged point');
  const ctrl = move(mine.ctrl, k - 3);   // and after it, as any new road
  e = applyOp(base, e, { do: 'set', kind: 'road', uid: mine.uid, ctrl });
  assert.ok(runs(playable(e).roads.at(-1), ctrl[k - 3]), 'it runs through the moved point');
  const alp = saveLevel('1337@alpineWinter', 'adopt-alpine'), A = openBase(alp.bytes), g = decodeMap(alp.bytes).roads.findIndex((o) => o.from === 'gorge');   // what stays as it is says why   // (1337 keeps its classic land: a gorge with its tracks)
  assert.match(roadFit(A, g), /gorge/);
  assert.throws(() => applyOp(A, A.edits, { do: 'adopt', kind: 'road', uid: `base:${g}` }), /gorge/);
  assert.throws(() => applyOp(base, e, { do: 'adopt', kind: 'road', uid: `base:${i}` }), /no such road/);
});

test('a road’s end joins the roads laid after it too: at a junction they keep, or part of the way along one', () => {
  // (Twin Outlet, 2026-12-27: an HQ's road drawn over with its end dragged half a metre, then the two others at that junction drawn over:
  // the end had nothing to join, stopped short of them, and no bot could drive from the HQ - "bots can't drive from team 1's HQ to flag A")
  const dir2 = mkdtempSync(join(tmpdir(), 'gridline-joins-'));
  try {
    const doc = new Doc(dir2);
    doc.open({ seed: 40, biome: 'islands', size: 600 });
    const R = doc.base.live.roads, at = (a, b) => R.findIndex((r) => r.from === a && r.to === b), J = R[at('~J9', '~J5')].pts[0];
    // (two roads run from the HQ to ~J8 and one on from there: one of them drawn on past it to ~J9 in their place)
    doc.edit({ do: 'adopt', kind: 'road', uid: `base:${at('H1', '~J8')}` });
    for (const uid of [`base:${R.findLastIndex((r) => r.from === 'H1')}`, `base:${at('~J8', '~J9')}`]) doc.edit({ do: 'remove', kind: 'road', uid });
    const end = [Math.round(J[0]), Math.round(J[1])], ctrl = [doc.edits.roads[0].ctrl[0], [160, -90], [159, -76], [157, -68], [147, -56], end];
    doc.edit({ do: 'set', kind: 'road', uid: 'road:0', ctrl });
    for (const b of ['~J5', '~J10']) doc.edit({ do: 'adopt', kind: 'road', uid: `base:${at('~J9', b)}` });
    assert.ok(Math.hypot(end[0] - J[0], end[1] - J[1]) > 0.1, 'dragged a little off it');
    assert.equal(doc.built.wrong, null);
    assert.ok(doc.built.data.roads.some((r) => r.from === 'H1' && r.to === '~J9'), 'the HQ’s road ends at the junction');
    // as it was made before: what's wrong says whose HQ and where, and the page is told the place
    const old = doc.build(doc.base, { ...doc.edits, ver: 2 }, doc.key, doc.rules), [x, z] = end;
    assert.match(old.wrong, /bots can’t drive from Kessar’s HQ to any flag: the way there breaks off at x -?\d+, z -?\d+, 0\.\d m from the next road/);
    assert.ok(Math.hypot(old.found.place[0] - x, old.found.place[1] - z) < 1, 'the place it breaks off');
    // unsaved work kept from before comes back made as edits are now
    doc.take({ ...doc.edits, ver: 2 }); doc.autosave();
    const back = new Doc(dir2);
    back.open({ autosave: true });
    assert.equal(back.built.wrong, null);
    // part of the way along a road laid after it: that one is split there, and the two share the junction
    const { bytes } = saveLevel('1337', 'joins'), base = openBase(bytes), B = decodeMap(bytes), i = B.roads.findIndex((o) => !o.track && !o.spans.length && o.pts.length > 40), mid = B.roads[i].pts[B.roads[i].pts.length >> 1];
    const adopted = applyOp(base, base.edits, { do: 'adopt', kind: 'road', uid: `base:${i}` });
    const { next } = find(base, adopted, (x, z) => ({ do: 'add', kind: 'road', ctrl: [[x, z], [mid[0], mid[1]]] }), { x: mid[0], z: mid[1] }, [30, 40, 50]), first = { ...next, roads: next.roads.slice().reverse() };
    const roads = (ver) => compile(base, { ...first, ver }).roads.filter((r) => !r.track), spur = (list) => list.find((r) => Math.hypot(r.pts[0][0] - first.roads[0].ctrl[0][0], r.pts[0][1] - first.roads[0].ctrl[0][1]) < 0.01);
    const now = roads(3), before = roads(2), node = spur(now).to;
    assert.equal(now.filter((r) => r.from === node || r.to === node).length, 3, 'the spur and the two halves of the road it ends on');
    assert.equal(before.filter((r) => r.from === spur(before).to || r.to === spur(before).to).length, 1, '(it had ended on nothing)');
    assert.equal(now.length, before.length + 1);
  } finally { rmSync(dir2, { recursive: true, force: true }); }
});

test('the town’s streets: taken away, reshaped by their points, new ones laid; projects keep them', () => {
  const { bytes, key } = saveLevel('1337', 'streets'), base = openBase(bytes), B = decodeMap(bytes), T = B.town;
  const playable = (e) => { const D = compile(base, e); D.level = key; const u = encodeMap(D); assert.equal(checkMap(() => decodeMap(u), key), null); return decodeMap(u); };
  const lane = T.streets.findIndex((st) => st.pts.length > 4), patch = T.streets.findIndex((st) => st.pts.length === 1);
  for (const i of [lane, patch]) {   // taken away: its paving and its points in the road-distance index go
    const M = playable(applyOp(base, base.edits, { do: 'remove', kind: 'road', uid: `town:${i}` }));
    assert.equal(M.town.streets.length, T.streets.length - 1);
    assert.ok(M.roadPts.length < B.roadPts.length);
  }
  assert.match(streetFit(base, patch), /square/);
  const fit = streetFit(base, lane), k = fit.length >> 1, moved = fit.map((p, j) => (j === k ? [p[0] + 1.5, p[1] + 1.5] : p.slice()));
  let e = applyOp(base, base.edits, { do: 'adopt', kind: 'road', uid: `town:${lane}`, ctrl: moved });   // its first drag
  assert.deepEqual([e.unpave, e.streets[0].uid, e.streets[0].half], [[lane], 'street:0', T.streets[lane].half]);
  const M = playable(e), st = M.town.streets.at(-1);
  assert.ok(st.pts.some((q) => Math.hypot(q[0] - moved[k][0], q[1] - moved[k][1]) < 0.5), 'it runs through the dragged point');
  for (const p of T.streets[lane].pts.slice(0, -1)) assert.ok(Math.min(...st.pts.map((q) => Math.hypot(q[0] - p[0], q[1] - p[1]))) < 2.5, 'and keeps to its line elsewhere');
  // a new street in the town, where it fits (a short one inside its edge, round the town); one that leaves it is refused
  let laid = null;
  for (let a = 0; a < 2 * Math.PI && !laid; a += Math.PI / 8) {
    const cx = T.x + Math.cos(a) * (T.r - 8), cz = T.z + Math.sin(a) * (T.r - 8), tx = -Math.sin(a) * 10, tz = Math.cos(a) * 10;
    try { const next = applyOp(base, e, { do: 'add', kind: 'road', street: true, ctrl: [[Math.round(cx - tx), Math.round(cz - tz)], [Math.round(cx + tx), Math.round(cz + tz)]], half: 2.5 }); compile(base, next); laid = next; } catch (err) { if (!(err instanceof Refused)) throw err; }
  }
  assert.ok(laid, 'somewhere inside the town to lay a new street');
  e = laid;
  assert.equal(playable(e).town.streets.length, T.streets.length + 1);
  assert.deepEqual(readEdits(base, structuredClone(e)), e);
  assert.throws(() => compile(base, applyOp(base, base.edits, { do: 'add', kind: 'road', street: true, ctrl: [[T.x, T.z], [T.x + T.r + 30, T.z]] })), /leaves the town/);
  const old = structuredClone(base.edits); delete old.streets; delete old.unpave;   // a project from before streets
  assert.deepEqual(readEdits(base, old), base.edits);
});

test('small things in a new road’s or street’s way move aside (fences get a gap); big ones still refuse', () => {
  const { bytes, key } = saveLevel('1337', 'way'), base = openBase(bytes), B = decodeMap(bytes);
  const playable = (e) => { const D = compile(base, e); D.level = key; const u = encodeMap(D); assert.equal(checkMap(() => decodeMap(u), key), null); return decodeMap(u); };
  const of = (kind, label) => base.objects.list.filter((o) => o.kind === kind && (!label || label.test(o.label)) && o.boxes.length);
  const across = (o) => { const x = (o.x0 + o.x1) / 2, z = (o.z0 + o.z1) / 2; return [[x - 25, z + 0.3], [x + 25, z - 0.3]]; };
  for (const [kind, label] of [['prop', /Crate|Barrel|Hedgehog|Car/], ['bags', null], ['lamp', null], ['prop', /Fence/]]) {
    let done = false;
    for (const o of of(kind, label)) {   // the first that sits where a straight road could otherwise go
      if (!base.live.flags.every((f) => Math.hypot(f.x - (o.x0 + o.x1) / 2, f.z - (o.z0 + o.z1) / 2) > 30)) continue;
      let e;
      try { e = applyOp(base, base.edits, { do: 'add', kind: 'road', ctrl: across(o) }); playable(e); } catch (err) { if (!(err instanceof Refused)) throw err; continue; }
      // only one the road as laid really runs into (some stand clear of it: a street light on a wall)
      let inWay = false;
      try { compile(base, applyOp(base, base.edits, { do: 'add', kind: 'road', ctrl: across(o), as: 'laid' })); } catch (err) { if (!(err instanceof Refused)) throw err; inWay = true; }
      if (!inWay) continue;
      assert.ok(e.at[o.uid] || e.gone.includes(o.uid), `${o.label}: out of the way`);
      if (/Fence/.test(o.label)) assert.ok(e.gone.includes(o.uid), 'a fence is cut, not shoved');
      done = true; break;
    }
    assert.ok(done, `a ${label ?? kind} to lay a road through`);
  }
  const house = of('house')[3];   // a building still refuses
  assert.throws(() => compile(base, applyOp(base, base.edits, { do: 'add', kind: 'road', ctrl: across(house) })), /a building in the way/);
});

test('a container turns to any angle: its box framed, the game plays it, and a blast still shoves it', async () => {
  const { liveMap } = await import('../shared/map.js');
  const { toLocalX, toLocalZ } = await import('../shared/frames.js');
  const { bytes, key } = saveLevel('1337', 'container'), base = openBase(bytes);
  const c = base.objects.list.find((o) => o.free && o.label === 'Container');
  assert.ok(c, 'seed 1337 has a container');
  const i = c.lists.props[0], id = c.boxes[0], B = decodeMap(bytes), yaw0 = B.props[i].yaw;
  assert.throws(() => applyOp(base, base.edits, { do: 'move', kind: 'object', uid: c.uid, dx: 0, dz: 0, deg: 30.5 }), /whole degrees/);
  const e = applyOp(base, base.edits, { do: 'move', kind: 'object', uid: c.uid, dx: 0, dz: 0, deg: 30 });
  assert.deepEqual(e.at[c.uid], { dx: 0, dz: 0, deg: 30 });
  assert.deepEqual(readEdits(base, structuredClone(e)), e);
  const D = compile(base, e); D.level = key; const u = encodeMap(D);
  assert.equal(checkMap(() => decodeMap(u), key), null);
  const M = decodeMap(u), b = M.boxes[id], f = M.frames[b.fr], p = M.props[i];
  assert.ok(Math.abs(f.yaw - Math.PI / 6) < 1e-9 && b.lmin && b.lmax, 'its box in a frame of its own');
  assert.ok(Math.abs(Math.atan2(Math.sin(p.yaw - yaw0 - Math.PI / 6), Math.cos(p.yaw - yaw0 - Math.PI / 6))) < 1e-9, 'the prop turned with it');
  // in play: something at the box's corner on the world axes is outside it, the frame's corner inside; and moveBox carries the frame
  const L = liveMap(decodeMap(u)), lb = L.boxes[id], lf = L.frames[lb.fr], inside = (x, z) => { const lx = toLocalX(lf, x, z), lz = toLocalZ(lf, x, z); return lx > lb.lmin[0] && lx < lb.lmax[0] && lz > lb.lmin[2] && lz < lb.lmax[2]; };
  const cx = (lb.min[0] + lb.max[0]) / 2, cz = (lb.min[2] + lb.max[2]) / 2;
  assert.ok(inside(cx, cz) && !inside(lb.min[0] + 0.05, lb.min[2] + 0.05), 'it meets things as turned');
  const home = lb.min.slice(), ox = lf.ox;
  L.moveBox(id, home[0] + 2, home[1], home[2]);
  assert.ok(Math.abs(lf.ox - ox - 2) < 1e-12 && inside(cx + 2, cz), 'shoved, its frame goes along');
  L.moveBox(id, home[0], home[1], home[2]);
  assert.equal(lf.ox, ox, 'and back exactly');
  // a quarter turn stays a plain turn (no frame)
  const q = compile(base, applyOp(base, base.edits, { do: 'move', kind: 'object', uid: c.uid, dx: 0, dz: 0, deg: 90 }));
  assert.equal(q.boxes[id].fr, undefined);
});

test('masts move and turn to any angle; fields move and turn; sandbags and car wrecks turn to any angle', async () => {
  const { liveMap, bagWallPoint, TOWER, TOWER_FEET } = await import('../shared/map.js'), { towerCorner } = await import('../shared/mapgen.js');
  const { toWorldX, toWorldZ } = await import('../shared/frames.js');
  const { bytes, key } = saveLevel('1337', 'moves'), base = openBase(bytes), B = decodeMap(bytes);
  const playable = (e) => { const D = compile(base, e); D.level = key; const u = encodeMap(D); assert.equal(checkMap(() => decodeMap(u), key), null); return decodeMap(u); };
  const move = (o, m) => applyOp(base, base.edits, { do: 'move', kind: 'object', uid: o.uid, ...m });
  // a mast, 10 m along: its feet, lattice and every fall path on the ground there
  const mast = base.objects.list.find((o) => o.kind === 'mast'), ti = mast.lists.towers[0], t0 = B.towers[ti];
  let M = playable(move(mast, { dx: 10, dz: 0 }));
  const L = liveMap(M), t = M.towers[ti];
  assert.equal(t.x, t0.x + 10);
  for (const id of t.feet) assert.ok(Math.abs(M.boxes[id].max[1] - t.y) < 1e-9 && M.boxes[id].min[1] < L.heightAt((M.boxes[id].min[0] + M.boxes[id].max[0]) / 2, (M.boxes[id].min[2] + M.boxes[id].max[2]) / 2), 'its feet stand on the ground there');
  assert.ok(Math.abs(M.boxes[t.parts.at(-1)].min[1] - (t.y + TOWER.height)) < 1e-6, 'the antenna on top of it');
  for (const ids of t.fallen) for (const id of ids) {
    const b = M.boxes[id], g = L.heightAt((b.min[0] + b.max[0]) / 2, (b.min[2] + b.max[2]) / 2);
    assert.ok(Math.abs(b.min[1] + 0.3 - Math.max(g, -0.8)) < 0.6, 'a fall path lies on the ground it lands on');
  }
  // a mast turned 30 degrees: its fundaments framed round its feet, its lattice and fall paths turned with it
  M = playable(move(mast, { dx: 10, dz: 0, deg: 30 }));
  const tt = M.towers[ti], yaw = 30 * Math.PI / 180;
  assert.ok(Math.abs(tt.yaw - yaw) < 1e-9, 'it carries its turn');
  const f = M.frames[M.boxes[tt.feet[0]].fr];
  assert.ok(tt.feet.every((id) => M.boxes[id].fr === M.boxes[tt.feet[0]].fr), 'one frame for the four fundaments');
  TOWER_FEET.forEach(([sx, sz], k) => {
    const b = M.boxes[tt.feet[k]], lx = (b.lmin[0] + b.lmax[0]) / 2, lz = (b.lmin[2] + b.lmax[2]) / 2, [cx, cz] = towerCorner(tt, sx * TOWER.half, sz * TOWER.half);
    assert.ok(Math.hypot(toWorldX(f, lx, lz) - cx, toWorldZ(f, lx, lz) - cz) < 1e-6, 'a fundament under its leg');
  });
  for (let dir = 0; dir < 8; dir++) {   // each fall path heads the turned way: dir 0 is +x turned by the mast's yaw
    const ids = tt.fallen[dir], b = M.boxes[ids.at(-1)], ex = (b.min[0] + b.max[0]) / 2 - tt.x, ez = (b.min[2] + b.max[2]) / 2 - tt.z;
    const want = dir * Math.PI / 4 - yaw, got = Math.atan2(ez, ex), off = Math.atan2(Math.sin(got - want), Math.cos(got - want));
    assert.ok(Math.abs(off) < 0.25, `fall path ${dir} turned with the mast (${off.toFixed(3)} rad off)`);
  }
  M = playable(move(mast, { dx: 10, dz: 0, deg: 0 }));
  assert.equal(M.towers[ti].yaw, undefined, 'turned back: no turn, no frame');
  assert.equal(M.boxes[M.towers[ti].feet[0]].fr, undefined);
  // a field: moved and turned about its middle
  const field = base.objects.list.find((o) => o.kind === 'field'), fi = field.lists.plots[0], p0 = B.plots[fi];
  M = playable(move(field, { dx: 5, dz: 3, deg: 25 }));
  const p = M.plots[fi], a = Math.atan2(p.uz, p.ux) - Math.atan2(p0.uz, p0.ux);
  assert.deepEqual([p.x, p.z], [p0.x + 5, p0.z + 3]);
  assert.ok(Math.abs(Math.atan2(Math.sin(a + 25 * Math.PI / 180), Math.cos(a + 25 * Math.PI / 180))) < 1e-9, 'turned by 25 degrees, as a house turns');
  // sandbags: the arc turned, each segment's box round its stretch of it
  const bags = base.objects.list.filter((o) => o.kind === 'bags').find((o) => { try { playable(move(o, { dx: 0, dz: 0, deg: 35 })); return true; } catch (e) { if (e instanceof Refused) return false; throw e; } });
  M = playable(move(bags, { dx: 0, dz: 0, deg: 35 }));
  const w = M.bagWalls[bags.lists.bagWalls[0]];
  for (const g of w.segs) {
    const [x, z] = bagWallPoint(w, (g.s0 + g.s1) / 2, 0), b = M.boxes[g.id];
    assert.ok(x > b.min[0] && x < b.max[0] && z > b.min[2] && z < b.max[2], 'its box round its stretch of the turned arc');
  }
  assert.ok(Math.abs(w.a0 - B.bagWalls[bags.lists.bagWalls[0]].a0 + 35 * Math.PI / 180) < 1e-9);
  // a car wreck: framed like a container
  const car = base.objects.list.find((o) => o.free && o.kind === 'prop' && /Car/.test(o.label));
  M = playable(move(car, { dx: 0, dz: 0, deg: 35 }));
  assert.ok(M.boxes[car.boxes[0]].fr !== undefined, 'its box in a frame of its own');
  assert.throws(() => move(mast, { dx: 0, dz: 0, deg: 30.5 }), Refused, 'a mast turns by whole degrees');
});

test('a new road through trees takes their trunks too: no collider is left where nothing is drawn', () => {
  const { bytes, key } = saveLevel('1337', 'trunks'), base = openBase(bytes), B = decodeMap(bytes);
  const orphans = (D) => { const dead = new Set(D.dormant), owned = new Set([...D.trees, ...D.lamps].map((e) => e.boxId)); return D.boxes.filter((b) => b.kind === 5 && !dead.has(b.id) && !owned.has(b.id)).length; };
  assert.equal(orphans(B), 0);
  let D = null;
  for (const t of B.trees) {   // the first straight road through a tree the model takes
    try { D = compile(base, applyOp(base, base.edits, { do: 'add', kind: 'road', ctrl: [[t.x - 20, t.z], [t.x + 20, t.z]] })); } catch (err) { if (!(err instanceof Refused)) throw err; continue; }
    if (D.trees.length < B.trees.length) break;
    D = null;
  }
  assert.ok(D, 'a road that cleared trees');
  D.level = key;
  assert.equal(checkMap(() => decodeMap(encodeMap(D)), key), null);
  assert.equal(orphans(D), 0, 'every trunk left standing belongs to a tree or a lamp post');
});

// ---- phase 6: a map made start to finish in the editor
test('a map made start to finish: every kind of edit, saved, and played by bots', async () => {
  const dir6 = join(dir, 'finish'), doc = new Doc(dir6);
  doc.open({ seed: 31, biome: 'desert', size: 500 });
  const tried = [];
  // the first of these the model takes, for each kind of edit
  const one = (what, ops) => {
    for (const op of ops) {
      if (doc.preview(op)) continue;
      doc.edit(op); tried.push(what); return true;
    }
    return false;
  };
  const ring = (p, radii, make) => radii.flatMap((r) => Array.from({ length: 12 }, (_, k) => make(Math.round(p.x + Math.cos(k * 0.52) * r), Math.round(p.z + Math.sin(k * 0.52) * r))));
  const S = () => doc.state(), O = doc.base.objects.list, f0 = S().flags[0], f1 = S().flags[1];
  one('move a flag', ring(f0, [14, 20, 28], (x, z) => ({ do: 'move', kind: 'flag', i: 0, x, z })));
  one('add a flag', ring({ x: 0, z: 0 }, [40, 60, 80, 100], (x, z) => ({ do: 'add', kind: 'flag', x, z }))) || one('take a flag away', [{ do: 'remove', kind: 'flag', i: S().flags.length - 1 }]);
  one('move an HQ', ring(S().hqs[0], [6, 10, 14], (x, z) => ({ do: 'move', kind: 'hq', i: 0, x, z })));
  one('add a jeep', ring(S().hqs[1], [34, 40, 48], (x, z) => ({ do: 'add', kind: 'spawn', type: 1, team: 1, x, z })));
  one('take a house away', O.filter((o) => o.kind === 'house').map((o) => ({ do: 'remove', kind: 'object', uid: o.uid })));
  one('place a house', ring(f1, [30, 40, 55, 70], (x, z) => ({ do: 'add', kind: 'house', house: 'cottage', x, z, turns: 1 })));
  one('move a house', O.filter((o) => o.kind === 'house').flatMap((o) => [[6, 0], [0, 6], [-6, 0]].map(([dx, dz]) => ({ do: 'move', kind: 'object', uid: o.uid, dx, dz, turns: 1 }))));
  one('move a tree', O.filter((o) => o.kind === 'tree').slice(0, 20).map((o) => ({ do: 'move', kind: 'object', uid: o.uid, dx: 2, dz: 1.5, turns: 0 })));
  one('move a structure with its ground', O.filter((o) => ['radar', 'fort', 'oil', 'jetty'].includes(o.kind)).flatMap((o) => [20, 30, 40, 55, 70].flatMap((d) => [[d, 0], [0, d], [-d, 0], [0, -d]]).map(([dx, dz]) => ({ do: 'move', kind: 'object', uid: o.uid, dx, dz, turns: 0 }))));
  one('raise the ground', ring(f1, [40, 60], (x, z) => ({ do: 'stroke', kind: 'ground', tool: 'raise', pts: [[x, z], [x + 10, z]], r: 10, amount: 2 })));
  one('a new road', ring(f0, [40, 55, 70], (x, z) => ({ do: 'add', kind: 'road', ctrl: [[x, z], [x + 25, z + 10], [x + 50, z]] })));
  one('a bot path', [{ do: 'add', kind: 'road', path: true, ctrl: [[f1.x + 20, f1.z], [f1.x + 50, f1.z + 20]] }]);
  one('scatter trees', ring(f1, [50, 70, 90], (x, z) => ({ do: 'scatter', kind: 'paint', what: 'tree:4', pts: [[x, z]], r: 15, density: 2 })));
  one('put a barrel down', ring(f0, [20, 25, 30], (x, z) => ({ do: 'put', kind: 'paint', what: 'barrel', x, z })));
  one('erase', [{ do: 'erase', kind: 'paint', what: 'bush', pts: [[0, 0]], r: 20 }]);
  assert.ok(tried.length >= 15, `every kind: ${tried.join(', ')}`);
  assert.equal(S().wrong, null, 'the game can play it');
  doc.save('made-here');
  // a server takes it, and bots play it
  const saved = loadSavedMaps(['map:made-here'], { dir: dir6, log: () => {} }), key = 'map:made-here';
  const game = new Game({ levels: [key], savedMaps: saved, bots: 12, log: () => {} });
  for (let t = 0; t < 1200; t++) game.update();
  assert.ok([...game.players.values()].some((p) => p.alive), 'bots deploy and fight on it');
  // and it opens again as it was
  const again = new Doc(dir6);
  again.open({ slug: 'made-here' });
  assert.ok(same(again.built.bytes, doc.built.bytes) && !again.note, 'opened again, the same map, from its project');
});

// ---- the brushes in the page, the new brushes, level settings, history, autosave, a drag's tried-out map, roads that
// follow the land
test('brushes: one stroke point by point is the stroke at once; noise, erode and ramp play; a ramp is two points', async () => {
  const { stroke, strokeOn } = await import('../tools/editor/brush.js');
  const res = 40, N = res + 1, grid = () => ({ res, cell: 2.5, half: 50, heights: Float32Array.from({ length: N * N }, (_, k) => (k % N > 20 ? 20 : 0) + (k % 7) * 0.1) });
  for (const tool of ['raise', 'lower', 'flatten', 'restore', 'noise']) {
    const s = { tool, pts: [[-10, 0], [-6, 2], [-2, 3], [3, 3]], r: 9, amount: 2, level: 4 }, A = grid(), B = grid(), base = grid().heights.map((h) => h + 3), seen = new Map();
    stroke(A, s, base, null);
    for (const p of s.pts) strokeOn(B, s, [p], seen, base, null);
    for (let k = 0; k < A.heights.length; k++) assert.ok(Math.abs(A.heights[k] - B.heights[k]) < 1e-3, `${tool}: vertex ${k}`);
  }
  {  // erode leaves no slope in the brush's core steeper than its talus
    const D = grid();
    for (let k = 0; k < 80; k++) stroke(D, { tool: 'erode', pts: [[2.5, 0]], r: 20, amount: 8 }, null, null);
    for (let i = 17; i < 24; i++) assert.ok(Math.abs(D.heights[20 * N + i + 1] - D.heights[20 * N + i]) / 2.5 < 0.75, `step ${i}`);
  }
  const { bytes, key } = saveLevel('1337', 'probe'), base = openBase(bytes), B = decodeMap(bytes), f = B.flags[1];
  const playable = (e) => { const D = compile(base, e); D.level = key; const u = encodeMap(D); assert.equal(checkMap(() => decodeMap(u), key), null); return u; };
  for (const tool of ['noise', 'erode']) playable(applyOp(base, base.edits, { do: 'stroke', kind: 'ground', tool, pts: [[f.x + 30, f.z]], r: 12, amount: 3 }));
  const ramp = { do: 'stroke', kind: 'ground', tool: 'ramp', pts: [[150, -34], [180, -29]], r: 8, amount: 1, ends: [14, 20] };   // (open ground east of the river)
  const { liveMap } = await import('../shared/map.js');
  const mid = liveMap(decodeMap(playable(applyOp(base, base.edits, ramp)))).heightAt(165, -31.5);
  assert.ok(Math.abs(mid - 17) < 0.6, `halfway up the ramp: ${mid}`);
  assert.throws(() => applyOp(base, base.edits, { ...ramp, ends: undefined }), /a ramp is two points/);
  assert.throws(() => applyOp(base, base.edits, { ...ramp, pts: [ramp.pts[0], ramp.pts[0]] }), /2 m apart/);
});

test('level settings: vehicle return times are an edit, saved in the map and kept by the project', () => {
  const d = new Doc(join(dir, 'level')); d.open({ seed: 1337 });
  assert.equal(d.state().respawn ?? null, null, 'a seed has none to start with: each type’s usual time');
  d.edit({ do: 'set', kind: 'level', respawn: { lead: 60, tank: [20, 80], boat: [12, 40] } });
  assert.deepEqual(decodeMap(d.built.bytes).saved.respawn, { lead: 60, tank: [20, 80], boat: [12, 40] });
  assert.equal(d.built.wrong, null);
  d.save('balanced');
  const e = new Doc(join(dir, 'level')); e.open({ slug: 'balanced' });
  assert.equal(e.state().note, '', 'the project still makes the map that’s saved');
  assert.deepEqual(e.state().respawn, { lead: 60, tank: [20, 80], boat: [12, 40] });
  e.edit({ do: 'set', kind: 'level', respawn: null });
  assert.equal(decodeMap(e.built.bytes).saved.respawn, null, 'each type’s usual time');
  for (const bad of [{ lead: 0 }, { lead: 50, tank: [5] }, { lead: 50, plane: [1, 2] }, { lead: 50, jeep: [1, 400] }]) assert.throws(() => e.edit({ do: 'set', kind: 'level', respawn: bad }), Refused, JSON.stringify(bad));
  // starting tickets and bots: in the file only when set, kept by the project, null for the server's own again
  assert.deepEqual([e.state().tickets, e.state().bots], [null, null], 'the server’s own to start with');
  assert.ok(!('tickets' in decodeMap(e.built.bytes).saved) && !('bots' in decodeMap(e.built.bytes).saved), 'a map without them is what it was');
  e.edit({ do: 'set', kind: 'level', tickets: 400 }); e.edit({ do: 'set', kind: 'level', bots: 12 });
  assert.deepEqual([decodeMap(e.built.bytes).saved.tickets, decodeMap(e.built.bytes).saved.bots], [400, 12]);
  assert.equal(e.built.wrong, null, 'the game plays it');
  e.save('balanced');
  const f = new Doc(join(dir, 'level')); f.open({ slug: 'balanced' });
  assert.equal(f.state().note, '');
  assert.deepEqual([f.state().tickets, f.state().bots], [400, 12], 'kept');
  f.edit({ do: 'set', kind: 'level', tickets: null });
  assert.ok(!('tickets' in decodeMap(f.built.bytes).saved), 'back to the server’s own');
  for (const [k, bad] of [['tickets', 10], ['tickets', 250.5], ['bots', 65], ['bots', -1], ['tickets', '300']]) assert.throws(() => f.edit({ do: 'set', kind: 'level', [k]: bad }), Refused, `${k} ${bad}`);
});

test('airdrop routes: a side’s own is an edit, saved in the map, kept by the project, and jumped from in a game', async () => {
  const { AIRDROP_SPAWN, TICK_RATE } = await import('../shared/constants.js'), { passPath, dropLine } = await import('../shared/flyover.js');
  const d = new Doc(join(dir, 'airdrop')); d.open({ seed: 1337 });
  const before = d.built.bytes, route = { from: [-60, 120], to: [80, -60], agl: 130, left: true, via: [[-20, 10]] }, set = (airdrop) => ({ do: 'set', kind: 'level', airdrop });
  assert.equal(d.state().airdrop, null); assert.ok(!('airdrop' in decodeMap(before).saved), 'a map without one is what it was');
  d.edit(set([null, route]));
  assert.deepEqual(decodeMap(d.built.bytes).saved.airdrop, [null, route]); assert.equal(d.built.wrong, null, 'the game takes it');
  assert.equal(d.state().history.past.at(-1), 'airdrop route');
  d.undo(); assert.ok(same(d.built.bytes, before), 'undone'); d.redo();
  d.save('dropped');
  const e = new Doc(join(dir, 'airdrop')); e.open({ slug: 'dropped' });
  assert.equal(e.state().note, '', 'the project still makes the map that’s saved'); assert.deepEqual(e.state().airdrop, [null, route]);
  e.edit(set([null, null])); assert.ok(!('airdrop' in decodeMap(e.built.bytes).saved), 'the usual ones again');
  for (const [bad, why] of [[[route], /a route for each side/], [[null, { ...route, via: [], to: [-60, 100] }], /Kessar’s airdrop: .*120 m long/], [[{ ...route, from: [300, 0] }, null], /Vael’s airdrop: .*inside the combat area/],
    [[null, { ...route, agl: 20 }], /height/], [[null, { ...route, from: 'x' }], /from/],
    [[null, { ...route, via: 'x' }], /via/], [[null, { ...route, via: [[-55, -100]] }], /turn that sharply/]]) assert.throws(() => e.edit(set(bad)), why);
  // a file that says what the editor wouldn't is refused
  const D = decodeMap(d.built.bytes); D.level = 'map:dropped'; D.name = 'Dropped'; D.saved.airdrop[1].agl = 5;
  assert.match(checkMap(() => decodeMap(encodeMap(D)), 'map:dropped'), /airdrop/);
  // played: a soldier of that side leaves the ramp over the route, the other side's plane on its usual way
  const savedMaps = loadSavedMaps(['map:dropped'], { dir: join(dir, 'airdrop'), log: () => {} });
  const g = new Game({ levels: ['map:dropped'], savedMaps, bots: 2, log: () => {}, weather: 'clear', airdrop: true });
  const p = [...g.players.values()].find((q) => q.team === 1);
  p.bot = null; if (p.alive) g.kill(p, null, 0, false, true);
  p.respawnTick = g.tick; p.spawnChoice = AIRDROP_SPAWN; p.dropAt = 0.5;
  for (let i = 0; i < 60 * TICK_RATE && !p.alive; i++) g.update();
  assert.ok(p.alive, 'jumped');
  const line = dropLine(passPath(g.map, 1), 1), k = line.reduce((b, q, i) => (Math.hypot(q[0] - p.s.x, q[1] - p.s.z) < Math.hypot(line[b][0] - p.s.x, line[b][1] - p.s.z) ? i : b), 0), off = Math.hypot(line[k][0] - p.s.x, line[k][1] - p.s.z);
  assert.ok(off < 1 && k > line.length * 0.35 && k < line.length * 0.65, `${off.toFixed(1)} m off the curve, ${k} of ${line.length} m along it`);
  assert.ok(line.some(([x, z]) => Math.hypot(x + 20, z - 10) < 1), 'which bends through its point');
  assert.ok(p.s.y - g.map.heightAt(p.s.x, p.s.z) > 120, 'from its height');
});

test('history: steps named, jumped through in one go; a drag’s tried-out map is the one its edit takes', () => {
  const d = new Doc(join(dir, 'history')); d.open({ seed: 1337 });
  const f = d.state().flags[1], at = (dx) => ({ do: 'move', kind: 'flag', i: 1, x: f.x + dx, z: f.z });
  d.edit(at(-1)); d.edit(at(-2)); d.edit({ do: 'stroke', kind: 'ground', tool: 'raise', pts: [[f.x + 40, f.z]], r: 6, amount: 1 });
  assert.deepEqual(d.state().history, { past: ['move flag', 'move flag', 'raise brush'], future: [] });
  const after = d.built.bytes;
  d.jump(-3);
  assert.equal(d.state().flags[1].x, f.x);
  assert.deepEqual(d.state().history, { past: [], future: ['raise brush', 'move flag', 'move flag'] });
  d.jump(3);
  assert.ok(same(d.built.bytes, after), 'and on again, as it was');
  assert.throws(() => d.jump(1), /nothing to redo/);
  const { why, built: tried } = d.tryOut(at(-3));
  assert.equal(why, null);
  d.edit(at(-3));
  assert.equal(d.built, tried, 'the drag’s map, not built again');
  assert.equal(d.state().flags[1].x, f.x - 3);
  assert.equal(d.tryOut({ do: 'move', kind: 'flag', i: 1, x: 9999, z: 0 }).built, null);
});

test('autosave: unsaved work kept beside the maps, recovered as unsaved, gone once saved; another session’s left alone', () => {
  const where = join(dir, 'auto'), d = new Doc(where); d.open({ seed: 1337 });
  assert.equal(d.autosave(), false, 'nothing to keep');
  const f = d.state().flags[1];
  d.edit({ do: 'move', kind: 'flag', i: 1, x: f.x - 2, z: f.z });
  assert.equal(d.autosave(), true); assert.equal(d.autosave(), false, 'not again for the same work');
  const fresh = new Doc(where); fresh.open({ seed: 5 });
  assert.equal(fresh.autosave(), false);
  assert.ok(fresh.recoverable(), 'a session that never touched it leaves it be');
  fresh.open({ autosave: true });
  assert.equal(fresh.state().dirty, true); assert.equal(fresh.state().flags[1].x, f.x - 2);
  fresh.save('recovered');
  assert.equal(fresh.recoverable(), null, 'saved: nothing left to recover');
});

test('refresh: a project started from land the generator has bettered since takes it in, every edit kept', () => {
  const at = mkdtempSync(join(tmpdir(), 'gridline-refresh-'));
  try {
    const now = new Doc(at);
    now.open({ level: 'coast-base' });
    // the land as it had been: the rock higher in one place, one of the structures another size
    const older = (tamper) => { const D = decodeMap(now.base.bytes); tamper(D); return encodeMap(D); };
    const k = 100 * (now.base.live.res + 1) + 90, rock = now.base.objects.list.find((o) => o.uid === 'structure:56'), crate = now.base.objects.list.find((o) => o.label === 'Crates');
    const project = (slug, tamper, ops) => { const d = new Doc(at); d.begin(older(tamper), { origin: { level: 'coast-base' } }); for (const op of ops) d.edit(op); d.save(slug); return d; };
    const was = project('older', (D) => { D.heights[k] += 1.5; D.boxes[rock.boxes[0]].max[1] += 0.1; }, [{ kind: 'object', do: 'remove', uid: crate.uid }]);
    const { why, changed, doc } = refresh('older', at);
    assert.equal(why, undefined);
    assert.deepEqual(changed.map((o) => o.uid), ['structure:56']);
    assert.deepEqual(doc.edits.gone, was.edits.gone);
    assert.equal(doc.built.data.heights[k], now.base.live.heights[k]);
    doc.save('older');
    const again = new Doc(at);
    again.open({ slug: 'older' });
    assert.equal(again.note, ''); assert.deepEqual(again.edits.gone, [crate.uid]); assert.deepEqual(again.origin, { level: 'coast-base' });
    assert.equal(refresh('older', at).doc, null, 'up to date: nothing to do');
    // what the edits speak of has changed: left alone, and why
    project('touched', (D) => { D.boxes[rock.boxes[0]].max[1] += 0.1; }, [{ kind: 'object', do: 'remove', uid: rock.uid }]);
    assert.match(refresh('touched', at).why, /edited here, and different now/);
  } finally { rmSync(at, { recursive: true, force: true }); }
});

test('a road that follows the land: routed once as it is laid, through more points, and played', () => {
  const { bytes, key } = saveLevel('1337', 'probe'), base = openBase(bytes), B = decodeMap(bytes);
  const a = [B.hqs[0].x + 25, B.hqs[0].z + 30], b = [B.flags.at(-1).x - 20, B.flags.at(-1).z - 25];
  const e = applyOp(base, base.edits, { do: 'add', kind: 'road', ctrl: [a, b], follow: true }), r = e.roads.at(-1);
  assert.ok(r.ctrl.length > 4 && r.ctrl.length <= 60, `${r.ctrl.length} points`);
  assert.deepEqual(r.ctrl[0], a); assert.deepEqual(r.ctrl.at(-1), b);
  const D = compile(base, e); D.level = key; const u = encodeMap(D);
  assert.equal(checkMap(() => decodeMap(u), key), null);
  assert.deepEqual(readEdits(base, structuredClone(e)).roads.at(-1).ctrl, r.ctrl, 'a project keeps its points');
});

test('foliage and stones give way: a mast moved onto a tree clears it; a house over a tree put down by hand', () => {
  const d = new Doc(join(dir, 'yield')); d.open({ seed: 1337 });
  const D = d.built.data, mast = d.built.owners.info.find((o) => o?.kind === 'mast'), mt = D.towers[0];
  let moved = 0;
  for (const t of D.trees.filter((q) => Math.hypot(q.x - mt.x, q.z - mt.z) < 90).slice(0, 12)) {
    try { d.edit({ do: 'move', kind: 'object', uid: mast.uid, dx: Math.round((t.x - mt.x) * 4) / 4, dz: Math.round((t.z - mt.z) * 4) / 4 }); } catch (e) { if (e instanceof Refused) continue; throw e; }
    moved++;
    assert.ok(!d.built.data.trees.some((q) => Math.hypot(q.x - t.x, q.z - t.z) < 0.01), 'the tree under the mast is gone');
    assert.equal(d.built.wrong, null);
    d.undo();
  }
  assert.ok(moved >= 8, `${moved} of 12 moves onto a tree went through`);
  const house = d.built.owners.info.find((o) => o?.kind === 'house'), hx = (house.b[0] + house.b[3]) / 2, hz = (house.b[2] + house.b[5]) / 2;
  let done = false;
  for (const [ox, oz] of [[30, 0], [-30, 0], [0, 30], [0, -30], [40, 20], [-40, -20], [20, 40]]) {
    try {
      d.edit({ do: 'put', kind: 'paint', what: 'tree:1', x: hx + ox, z: hz + oz });
      d.edit({ do: 'move', kind: 'object', uid: house.uid, dx: ox, dz: oz });
      assert.ok(!d.built.data.trees.some((q) => Math.hypot(q.x - hx - ox, q.z - hz - oz) < 1.5), 'the tree put down there gave way');
      done = true; break;
    } catch (e) { if (!(e instanceof Refused)) throw e; while (d.past.length) d.undo(); }
  }
  assert.ok(done, 'a place for the house');
});

test('landmarks: a map\'s oil / fort / radar may be a list; the game reads lists, the editor takes one away at a time', async () => {
  const { liveMap } = await import('../shared/map.js');
  const { bytes } = saveLevel('99', 'pair'), D = decodeMap(bytes);
  assert.ok(D.fort && !Array.isArray(D.fort) && D.radar && !Array.isArray(D.radar), 'the generator places one of each');
  // two of each (the second a copy: the data's shape is what's tested, not where it stands)
  D.fort = [D.fort, structuredClone(D.fort)]; D.radar = [D.radar, structuredClone(D.radar)];
  const two = encodeMap(D);
  assert.equal(checkMap(() => decodeMap(two), 'map:pair'), null, 'a list passes the check');
  const live = liveMap(decodeMap(two));
  assert.deepEqual([live.forts.length, live.radars.length, live.oils.length], [2, 2, 1], 'the live map lists them all');
  const base = openBase(two), forts = base.objects.list.filter((o) => o.kind === 'fort');
  assert.deepEqual(forts.map((o) => [o.uid, o.index]), [['fort:0', 0], ['fort:1', 1]], 'an object each');
  const one = compile(base, applyOp(base, base.edits, { do: 'remove', kind: 'object', uid: 'fort:1' }));
  assert.ok(one.fort && !Array.isArray(one.fort), 'one left: written as one, as the generator does');
  const none = compile(base, applyOp(base, applyOp(base, base.edits, { do: 'remove', kind: 'object', uid: 'fort:0' }), { do: 'remove', kind: 'object', uid: 'fort:1' }));
  assert.equal(none.fort, null, 'none left');
  const D2 = decodeMap(bytes);
  D2.fort = Array.from({ length: 9 }, () => structuredClone(decodeMap(bytes).fort));
  assert.match(String(checkMap(() => decodeMap(encodeMap(D2)), 'map:pair')), /fort/, 'at most 8 of a kind');
});

test('landmarks from the catalogue: a fort, an oil field, a radar station put down on any map, with their ground; moved in cells, saved, taken away', () => {
  // somewhere with room: tried round the map in 2.5 m cells until one fits (the model says why each doesn't)
  const putDown = (d, mark) => {
    for (let r = 60; r < d.built.data.half - 40; r += 12.5) for (let a = 0; a < 2 * Math.PI; a += Math.PI / 12) {
      try { d.edit({ do: 'add', kind: 'mark', mark, x: Math.round(Math.cos(a) * r), z: Math.round(Math.sin(a) * r) }); return true; } catch (e) { if (!(e instanceof Refused)) throw e; }
    }
    return false;
  };
  const d = new Doc(join(dir, 'marks')); d.open({ seed: 1337 });
  assert.equal(d.built.data.fort, null, 'the countryside has no fort of its own');
  assert.ok(putDown(d, 'fort'), 'room for a fort somewhere');
  const D = d.built.data, uid = d.edits.added.at(-1).uid;
  assert.ok(D.fort && !Array.isArray(D.fort) && D.fort.towers.length === 4, 'a fort, its towers and all');
  assert.ok(D.flags[D.fort.flag], 'it names a flag of this map');
  assert.equal(d.built.wrong, null, 'the game plays it');
  const objs = d.built.owners;
  const o = objs.info[objs.uids.indexOf(uid)];
  assert.equal(o.kind, 'mark'); assert.deepEqual(o.move, { step: 2.5, turns: false, free: false });
  // moved a cell east: everything with it, the ground included
  const at0 = { ...o.at }, x0 = D.fort.x, i0 = D.boxes.findIndex((b) => b.surface === 'fort');
  d.edit({ do: 'move', kind: 'object', uid, dx: at0.dx + 2.5, dz: at0.dz });
  assert.equal(d.built.data.fort.x, x0 + 2.5);
  assert.throws(() => d.edit({ do: 'move', kind: 'object', uid, dx: at0.dx + 1, dz: at0.dz }), Refused, 'whole cells only');
  assert.throws(() => d.edit({ do: 'move', kind: 'object', uid, dx: at0.dx, dz: at0.dz, deg: 90 }), Refused, 'it doesn’t turn');
  assert.ok(i0 >= 0);
  // saved and opened again: the project keeps it
  d.save('fortified');
  const e = new Doc(join(dir, 'marks')); e.open({ slug: 'fortified' });
  assert.equal(e.state().note, ''); assert.ok(e.built.data.fort);
  e.edit({ do: 'remove', kind: 'object', uid });
  assert.equal(e.built.data.fort, null, 'taken away');
  // on the desert: a second fort beside its own, and the other two
  const s = new Doc(join(dir, 'marks')); s.open({ seed: 12 });   // (a desert seed with room for all three)
  assert.ok(putDown(s, 'fort'), 'room for a second fort');
  assert.ok(Array.isArray(s.built.data.fort) && s.built.data.fort.length === 2, 'two forts now');
  for (const mark of ['oil', 'radar']) assert.ok(putDown(s, mark), `room for a ${mark}`);
  assert.equal(s.built.wrong, null, 'the game plays it');
  assert.throws(() => s.edit({ do: 'add', kind: 'mark', mark: 'castle', x: 0, z: 0 }), Refused);
});

test('a map\'s own house copied: as it was built, doors and all; moved, turned, saved, taken away', () => {
  const d = new Doc(join(dir, 'copies')); d.open({ seed: 1337 });
  const base = d.base, src = base.objects.list.find((o) => o.kind === 'house' && o.lists.doors?.length && o.lists.buildings.length === 1);
  const n0 = { b: d.built.data.buildings.length, boxes: d.built.data.boxes.length, doors: d.built.data.doors.length };
  let put = null;
  for (let r = 40; r < 180 && !put; r += 15) for (let a = 0; a < 2 * Math.PI && !put; a += Math.PI / 8) {
    try { d.edit({ do: 'add', kind: 'house', copy: src.uid, x: Math.round(Math.cos(a) * r), z: Math.round(Math.sin(a) * r), deg: 0 }); put = d.edits.added.at(-1); } catch (e) { if (!(e instanceof Refused)) throw e; }
  }
  assert.ok(put, 'room for a copy somewhere');
  assert.deepEqual(Object.keys(put).sort(), ['at', 'copy', 'uid'], 'a copy names its original');
  const D = d.built.data, B0 = decodeMap(base.bytes), orig = B0.buildings[src.lists.buildings[0]];
  assert.equal(D.buildings.length, n0.b + 1, 'one more building');
  assert.ok(D.boxes.length - n0.boxes >= src.boxes.length, 'its boxes (and any it refers to)');
  const copy = D.buildings.at(-1);
  assert.deepEqual([copy.storeys, copy.x1 - copy.x0, copy.z1 - copy.z0], [orig.storeys, orig.x1 - orig.x0, orig.z1 - orig.z0], 'the same house');
  const cols = (L) => L.map((i) => B0.doors[i].col ?? B0.doors[i].id).sort();
  assert.deepEqual(D.doors.slice(n0.doors).map((q) => q.col).sort(), cols(src.lists.doors), 'its doors the original’s colours');
  assert.equal(d.built.wrong, null, 'the game plays it');
  d.edit({ do: 'move', kind: 'object', uid: put.uid, dx: put.at.dx, dz: put.at.dz, deg: 90 });
  assert.equal(d.edits.added.at(-1).at.deg, 90, 'it turns, as a house does');
  d.save('copied');
  const e = new Doc(join(dir, 'copies')); e.open({ slug: 'copied' });
  assert.equal(e.state().note, ''); assert.equal(e.built.data.buildings.length, n0.b + 1, 'kept by the project');
  e.edit({ do: 'remove', kind: 'object', uid: put.uid });
  assert.equal(e.built.data.buildings.length, n0.b);
  assert.throws(() => e.edit({ do: 'add', kind: 'house', copy: 'tree:0', x: 0, z: 0, deg: 0 }), Refused, 'only a house');
});

// ---- the signature props (build_signature in build_models.py): each put down in the editor makes a map the game
// takes, with its collider, and every mesh the renderer draws it with is in the models file
test('signature props: put down, checked, and drawn from meshes that exist', async () => {
  const { PAINTS } = await import('../tools/editor/paint.js');
  const src = readFileSync(new URL('../public/js/renderer.js', import.meta.url), 'utf8');   // (the renderer imports through the browser's paths)
  const parts = (t) => [...(src.match(new RegExp(`^\\s+${t}: \\{.*$`, 'm'))?.[0] ?? '').matchAll(/\['(\w+)', \[/g)].map((m) => m[1]);
  const sig = ['lighthouse', 'windmill', 'chapel', 'water_tower', 'ruined_arch', 'summit_cross', 'market_stall', 'hay_cart', 'beach_hut', 'rowboat', 'shrine',
    'milestone', 'bench', 'lobster_pots', 'clay_jars', 'firewood', 'trough'];
  const meshes = JSON.parse(readFileSync(new URL('../public/models/models.json', import.meta.url))), have = meshes.meshes ?? meshes;
  for (const t of sig) {
    assert.ok(PAINTS.some((p) => p.key === t), `${t} in the editor's paint list`);
    assert.ok(new RegExp(`^\\s+${t}: \\{`, 'm').test(src), `${t}: its look in PROP_LOOK`);
    for (const name of [t, ...parts(t)]) assert.ok(have[name], `${t}: mesh ${name}`);
  }
  const { bytes, key } = saveLevel('1337', 'probe'), base = openBase(bytes), B = decodeMap(bytes);
  let edits = base.edits, D = null;
  const spots = B.flags.flatMap((f) => [40, 55, 70].flatMap((r) => Array.from({ length: 12 }, (_, k) => [Math.round(f.x + Math.cos(k * 0.52) * r), Math.round(f.z + Math.sin(k * 0.52) * r)])));
  let i = 0;
  for (const t of sig) {
    for (; i < spots.length; i++) {
      const [x, z] = spots[i];
      try { const e = applyOp(base, edits, { do: 'put', kind: 'paint', what: t, x, z, turns: i % 4 }); const C = compile(base, e); if (!C.props.some((p) => p.t === t)) continue; edits = e; D = C; i++; break; } catch (err) { if (!(err instanceof Refused)) throw err; }
    }
  }
  for (const t of sig) {
    const p = D.props.find((q) => q.t === t);
    assert.ok(p, `${t} put down`);
    assert.ok(p.boxId >= 0 && D.boxes[p.boxId].prop === t && D.boxes[p.boxId].propObj === p, `${t}: its collider`);
  }
  D.level = key;
  assert.equal(checkMap(() => decodeMap(encodeMap(D)), key), null);
});

test('the newer vehicles the server places are edited as the map’s own', async () => {
  const { extraVehicleSpawns, NEWER } = await import('../server/vehicle-spots.js');
  const { liveMap } = await import('../shared/map.js');
  const { bytes, key } = saveLevel('1337', 'probe'), base = openBase(bytes);
  const i = base.edits.spawns.findIndex((v) => v.type === VT.APC);
  assert.ok(i >= base.ownSpawns, 'listed after the map’s own');
  const v = base.edits.spawns[i];
  const got = find(base, base.edits, (x, z) => ({ do: 'move', kind: 'spawn', i, x, z }), v, [6, 10, 14, 20]);
  assert.ok(got, 'an IFV moves');
  const D = decodeMap(built(base, got.next, key)), L = liveMap(D);
  assert.equal(checkMap(() => D, key), null, 'and the game can play it');
  assert.equal(D.vehicleSpawns.filter((s) => NEWER.has(s.type)).length, base.edits.spawns.length - base.ownSpawns, 'every newer one written out');
  assert.deepEqual(extraVehicleSpawns(L), [], 'so the server places none of its own');
  const apc = D.vehicleSpawns.find((s) => s.type === VT.APC && s.team === v.team);
  assert.deepEqual([apc.x, apc.z], [got.op.x, got.op.z], 'where it was put');
  // a project saved before they were listed gets them back where the server put them
  const old = { ...JSON.parse(JSON.stringify(base.edits)), spawns: base.edits.spawns.slice(0, base.ownSpawns) };
  assert.equal(readEdits(base, old).spawns.length, base.edits.spawns.length);
});

test('a vehicle that stands where the saved map has it stays, though one put down there today would be refused', () => {
  const { bytes } = saveLevel('20', 'probe'), base = openBase(bytes), i = base.edits.spawns.findIndex((v) => v.type === VT.TRANSPORT), H = base.live;
  // a place too steep for the transport and nothing else
  let steep = null;
  for (let x = -200; x <= 200 && !steep; x += 6) for (let z = -200; z <= 200 && !steep; z += 6) {
    const spawns = base.edits.spawns.map((v, k) => (k === i ? { ...v, x, z } : v)), h = H.heightAt(x, z);
    if (h < 2 || Math.abs(H.heightAt(x + 5, z) - h) > 4) continue;
    try { compile(base, { ...base.edits, spawns }); } catch (e) { if (/too steep/.test(e.message)) steep = spawns; }
  }
  assert.ok(steep, 'refused there: too steep');
  const again = openBase(bytes, steep), D = compile(again, readEdits(again, { ...base.edits, spawns: steep }));
  assert.ok(D.vehicleSpawns.some((v) => v.type === VT.TRANSPORT && v.x === steep[i].x && v.z === steep[i].z), 'as the saved map has it, it stays');
  assert.throws(() => compile(again, { ...again.edits, spawns: steep.map((v, k) => (k === i ? { ...v, yaw: v.yaw + 0.01 } : v)) }), /too steep/, 'moved, it answers for itself');
});

test('the maps’ own projects open, and make the maps that are saved', () => {
  const maps = new URL('../maps/', import.meta.url), slugs = readdirSync(maps).filter((f) => f.endsWith('.glproject') && f[0] !== '.').map((f) => f.slice(0, -10));   // (not the autosave of an editor that's open)
  assert.ok(slugs.includes('hillside') && slugs.includes('opus-crossing'));
  for (const slug of slugs) {
    for (const f of [`${slug}.glmap`, `${slug}.glproject`]) writeFileSync(join(dir, f), readFileSync(new URL(f, maps)));
    const doc = new Doc(dir);
    doc.open({ slug });
    assert.equal(doc.base.ownSpawns < doc.edits.spawns.length || doc.edits !== doc.base.edits, true, `${slug}: with its edits, not as a finished map`);
    for (const k of ['boxes', 'props', 'trees', 'vehicleSpawns', 'flags', 'roads']) assert.deepEqual(doc.built.data[k], decodeMap(readFileSync(new URL(`${slug}.glmap`, maps)))[k], `${slug}: ${k}`);
  }
});

test('the transport, IFV, AA gun and TOW take a painted pad; an HMG nest none', async () => {
  const { bytes, key } = saveLevel('1337', 'probe'), base = openBase(bytes);
  const i = base.edits.spawns.findIndex((v) => v.type === VT.TRANSPORT);
  assert.ok(base.edits.spawns[i].field, 'none as the server placed it');
  const e = applyOp(base, base.edits, { do: 'set', kind: 'spawn', i, field: false });
  const D = decodeMap(built(base, e, key));
  assert.equal(checkMap(() => D, key), null);
  assert.ok(!D.vehicleSpawns.find((s) => s.type === VT.TRANSPORT && s.team === base.edits.spawns[i].team).field, 'a pad');
  for (const t of [VT.APC, VT.AA, VT.ATGUN]) { const k = base.edits.spawns.findIndex((v) => v.type === t); if (k >= 0) assert.ok(!applyOp(base, base.edits, { do: 'set', kind: 'spawn', i: k, field: false }).spawns[k].field, `type ${t}: a pad`); }
  const h = base.edits.spawns.findIndex((v) => v.type === VT.HMG);
  assert.ok(applyOp(base, base.edits, { do: 'set', kind: 'spawn', i: h, field: false }).spawns[h].field, 'an HMG nest keeps none');
});

test('a bridge the editor builds over the sea lets boats under, as the generator\'s do', async () => {
  const { bridgesOn } = await import('../tools/editor/roads.js'), { BOAT_CLEAR, BRIDGE_DECK } = await import('../shared/gen/roads.js');
  const { generateMap } = await import('../shared/mapgen.js'), { levelDefinition } = await import('../shared/levels.js'), { ground } = await import('../tools/editor/brush.js');
  const D = generateMap(levelDefinition('42')), old = D.bridges.reduce((a, b) => (a.piers.length > b.piers.length ? a : b)), g = ground(D);
  // the same crossing again, 12 m beside the generated one, from dry ground to dry ground
  const [ax, az] = old.a, [bx, bz] = old.b, L = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / L, uz = (bz - az) / L, at = (s) => [ax + ux * s - uz * 12, az + uz * s + ux * 12];
  let s0 = L / 2, s1 = L / 2;
  while (g.at(...at(s0)) < 1.2) s0 -= 2;
  while (g.at(...at(s1)) < 1.2) s1 += 2;
  const pts = []; for (let s = s0 - 10; s <= s1 + 10; s += 2) pts.push(at(s));
  const addBox = (x0, y0, z0, x1, y1, z1, kind, hp) => { const b = { id: D.boxes.length, min: [x0, y0, z0], max: [x1, y1, z1], kind, hp, maxHp: hp, destructible: hp > 0, building: -1, color: null }; D.boxes.push(b); return b; };
  const { bridges } = bridgesOn(D, pts, addBox);
  assert.ok(bridges.length > 0, 'a bridge');
  let over = 0;
  for (const br of bridges) for (const [id, i] of br.deck.map((id, i) => [id, i])) {
    const b = D.boxes[id], x = (b.min[0] + b.max[0]) / 2, z = (b.min[2] + b.max[2]) / 2;
    if (g.at(x, z) >= BOAT_CLEAR.water) continue;
    over++; assert.ok(b.min[1] >= BOAT_CLEAR.under - 0.35, `section ${i}: its underside ${b.min[1].toFixed(2)} m over the water`);
  }
  assert.ok(over > 2, 'with water a boat floats on under it');
});

test('a bridge the editor builds high over a gorge stands on struts to its walls, by the generator\'s rule', async () => {
  const { bridgesOn } = await import('../tools/editor/roads.js');
  const { generateMap } = await import('../shared/mapgen.js'), { settleStruts, STRUT } = await import('../shared/gen/roads.js');
  const { levelDefinition } = await import('../shared/levels.js');
  const { ground } = await import('../tools/editor/brush.js');
  const D = generateMap(levelDefinition('21'));   // (alpine summer: a gorge 72 m deep under its generated bridge)
  const old = D.bridges.reduce((a, b) => (Math.max(...a.tops) > Math.max(...b.tops) ? a : b));
  const [ax, az] = old.a, [bx, bz] = old.b, L = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / L, uz = (bz - az) / L;
  // a new road straight across the gorge 30 m along it from the generated bridge (its own line, not on the old deck)
  const nx = -uz * 30, nz = ux * 30, g = ground(D), pts = [];
  for (let s = -20; s <= L + 20; s += 2) pts.push([ax + ux * s + nx, az + uz * s + nz]);
  const deep = pts.filter(([x, z]) => g.at(x, z) < 0.5).length;
  assert.ok(deep > 0, 'the new line crosses the gorge\'s water');
  const addBox = (x0, y0, z0, x1, y1, z1, kind, hp) => { const b = { id: D.boxes.length, min: [x0, y0, z0], max: [x1, y1, z1], kind, hp, maxHp: hp, destructible: hp > 0, building: -1, color: null }; D.boxes.push(b); return b; };
  const { bridges } = bridgesOn(D, pts, addBox);
  const br = bridges.reduce((a, b) => (Math.max(...a.tops) > Math.max(...b.tops) ? a : b));
  settleStruts(D.boxes, D.bridges, g.at);
  const struts = br.piers.filter((id) => D.boxes[id].strut);
  assert.ok(struts.length > 0, 'its tall piers became struts');
  for (const id of br.piers) {
    const b = D.boxes[id];
    if (!b.strut) { assert.ok(b.max[1] - b.min[1] <= STRUT.h + 1, 'a pier left standing is no taller than a strut\'s threshold (or reached no wall)'); continue; }
    if (b.strutFoot) assert.ok(g.at(b.strut[3], b.strut[5]) >= b.strut[4] - 0.05 && g.at(b.strut[0], b.strut[2]) < b.strut[1], 'a strut\'s foot is where it meets the wall');
  }
  assert.equal(checkMap(() => ({ ...D, saved: { version: 1, respawn: null }, level: 'map:gorge', name: 'Gorge' }), 'map:gorge'), null, 'the map with it still checks');
});

test('barbed wire, fences, lights and poles of the map\'s own turn to any angle, the wire\'s strip and the pole\'s wires with them', async () => {
  const { liveMap } = await import('../shared/map.js'), { inWire } = await import('../shared/sim.js');
  const { bytes, key } = saveLevel('1337', 'probe'), base = openBase(bytes), D0 = base.live, of = (t) => base.objects.list.filter((o) => o.kind === 'prop' && o.lists.props?.length === 1 && D0.props[o.lists.props[0]].t === t);
  const turned = (list, deg, more = {}) => { for (const o of list) { try { const e = applyOp(base, base.edits, { do: 'move', kind: 'object', uid: o.uid, dx: 0, dz: 0, deg, ...more }); const D = decodeMap(built(base, e, key)); return { o, e, D, was: D0.props[o.lists.props?.[0]] }; } catch (x) { if (!(x instanceof Refused)) throw x; } } return assert.fail('none could be turned'); };
  // a coil: its strip under it, along it; what slows a soldier is where it's drawn
  const w = turned(of('wire'), 37, { dx: 3 }), coil = w.D.props[w.o.lists.props[0]], strip = w.D.wires.filter((q) => Math.hypot(q.x - coil.x, q.z - coil.z) < 1e-6);
  assert.equal(checkMap(() => decodeMap(built(base, w.e, key)), key), null);
  assert.ok(Math.abs(Math.sin(coil.yaw - w.was.yaw - 37 * Math.PI / 180)) < 1e-9 && Math.abs(coil.x - w.was.x - 3) < 0.2, 'turned about its middle, and moved');
  assert.equal(strip.length, 1); assert.equal(w.D.wires.length, D0.wires.length, 'none left behind');
  assert.ok(Math.abs(strip[0].ux - Math.cos(coil.yaw)) < 1e-9 && Math.abs(strip[0].uz + Math.sin(coil.yaw)) < 1e-9);
  const m = liveMap(w.D), end = { x: coil.x + Math.cos(coil.yaw) * 1.8, y: coil.y, z: coil.z - Math.sin(coil.yaw) * 1.8 };
  assert.ok(inWire(end, m)); assert.ok(!inWire({ ...end, x: coil.x - Math.sin(coil.yaw) * 1.8, z: coil.z - Math.cos(coil.yaw) * 1.8 }, m), 'and not across it');
  // a fence panel: the rails soldiers meet and the box vehicles meet, both as it lies
  const f = turned(of('fence'), 25), panel = f.D.props[f.o.lists.props[0]], rail = f.D.fences.find((q) => q.boxId === panel.boxId), b = f.D.boxes[panel.boxId];
  assert.equal(checkMap(() => decodeMap(built(base, f.e, key)), key), null);
  assert.ok(Math.abs(rail.ux - Math.sin(panel.yaw)) < 1e-9 && Math.abs(rail.uz - Math.cos(panel.yaw)) < 1e-9 && rail.x === panel.x);
  assert.ok(Math.abs((b.max[0] - b.min[0]) / 2 - (Math.abs(rail.ux) * 1.5 + Math.abs(rail.uz) * 0.1)) < 1e-9 && b.fr === undefined && !f.D.frames, 'no frame of its own');
  // a lamp: its arm, and the light at the end of it
  const lamp = turned(base.objects.list.filter((o) => o.kind === 'lamp'), 90), i = lamp.o.lists.lamps[0], l0 = D0.lamps[i], l = lamp.D.lamps[i], l45 = turned([lamp.o], 45).D.lamps[i];
  assert.ok(Math.abs(l.ax - l0.az) < 1e-9 && Math.abs(l.az + l0.ax) < 1e-9, 'a quarter');
  assert.ok(Math.abs(l45.ax - (l0.ax + l0.az) * Math.SQRT1_2) < 1e-9 && Math.abs(l45.az - (l0.az - l0.ax) * Math.SQRT1_2) < 1e-9, 'half of one, the same way round');
  // a telephone pole: its wires go with it, however many
  const strung = of('tpole').filter((o) => D0.powerSpans.some((s) => !s.guy && s.boxes.includes(o.boxes[0]))), p = turned(strung, 20, { dx: 1 }), id = p.o.boxes[0], spans = p.D.powerSpans.filter((s) => s.boxes.includes(id)), pole = p.D.props[p.o.lists.props[0]];
  assert.equal(p.D.powerSpans.length, D0.powerSpans.length, 'none came down');
  for (const s of spans.filter((q) => !q.guy)) { const e = s.boxes[0] === id ? s.a : s.b; assert.deepEqual(e.slice(0, 4), [pole.x, pole.y + 6.9, pole.z, pole.yaw]); }
  assert.equal(checkMap(() => decodeMap(built(base, p.e, key)), key), null);
  // turned and home again: nothing done
  for (const q of [w, f, lamp, p]) assert.ok(same(built(base, applyOp(base, q.e, { do: 'move', kind: 'object', uid: q.o.uid, dx: 0, dz: 0, deg: 0 })), built(base, base.edits)), q.o.label);
});

test('fences, wire, lights and poles put down: at any angle, moved, strung pole to pole, saved, played, and out of a new road\'s way', () => {
  const doc = new Doc(dir);
  doc.open({ seed: 1337, biome: 'countryside' }, { discard: true });
  const h = doc.base.live.hqs[0], m = doc.base.live, near = (piece, deg) => find(doc.base, doc.edits, (x, z) => ({ do: 'add', kind: 'piece', piece, x: x + 0.13, z, deg }), h, [30, 40, 50, 60, 70, 80]).op;
  for (const piece of ['fence', 'wire', 'street', 'post', 'tpole', 'pole']) doc.edit(near(piece, 33));
  const D = () => doc.built.data, last = (list) => list.at(-1);
  assert.equal(doc.built.wrong, null);
  assert.equal(D().fences.length, m.fences.length + 1); assert.equal(D().wires.length, m.wires.length + 1); assert.equal(D().lamps.length, m.lamps.length + 2);
  assert.ok(D().vehOnly.includes(last(D().fences).boxId), 'soldiers and bullets pass a panel\'s box');
  assert.ok(Math.abs(last(D().fences).ux - Math.sin(33 * Math.PI / 180)) < 1e-9);
  const { info } = doc.built.owners, mine = info.filter((o) => o.piece && !o.of);   // (of: a flag's or an HQ's own ammo crates)
  assert.equal(mine.length, 6); assert.ok(mine.every((o) => o.move.free && o.added && o.deg0 === 0));
  // moved and turned by its uid, to the 5 cm
  const fence = mine.find((o) => o.piece === 'fence');
  doc.edit({ do: 'move', kind: 'object', uid: fence.uid, dx: fence.at.dx + 0.05, dz: fence.at.dz, deg: 211 });
  assert.ok(Math.abs(last(D().fences).x - fence.at.dx - 0.05) < 1e-9);
  assert.throws(() => applyOp(doc.base, doc.edits, { do: 'add', kind: 'piece', piece: 'fence', x: 0, z: 0, deg: 1.5 }), /whole degrees/);
  assert.throws(() => applyOp(doc.base, doc.edits, { do: 'add', kind: 'piece', piece: 'toString', x: 0, z: 0, deg: 0 }), Refused);
  const [rx, rz] = m.roads.find((r) => !r.path && r.pts.length > 40 && r.spans.length === 0).pts[20];
  assert.throws(() => compile(doc.base, applyOp(doc.base, doc.edits, { do: 'add', kind: 'piece', piece: 'street', x: rx, z: rz, deg: 0 })), /on a road/);
  // three poles in a line, away from the others: strung along it, the one without wires left alone
  const count = () => D().powerSpans.filter((s) => !s.guy).length;
  let line = null;
  for (let z = -160; z <= 160 && !line; z += 10) for (let x = -160; x <= 130 && !line; x += 10) {
    if (D().props.some((p) => p.t === 'tpole' && Math.hypot(p.x - x - 25, p.z - z) < 70)) continue;
    const ops = [0, 25, 50].map((d) => ({ do: 'add', kind: 'piece', piece: 'tpole', x: x + d, z, deg: 90 }));
    if (doc.preview({ do: 'batch', kind: 'batch', ops }) === null) line = ops;
  }
  assert.ok(line, 'room for a line of poles');
  const n = count();
  doc.edit({ do: 'batch', kind: 'batch', ops: line });
  assert.equal(count(), n + 2, 'each to the next');
  doc.edit({ ...line[0], piece: 'pole', x: line[1].x, z: line[1].z + 6 });
  assert.equal(count(), n + 2);
  assert.equal(doc.built.wrong, null);
  // a road drawn across the fence takes it away; saved and opened again as it was
  const kept = doc.edits.added.length;
  const file = doc.save('pieces'); assert.ok(file);
  const again = new Doc(dir); again.open({ slug: 'pieces' });
  assert.equal(again.note, ''); assert.equal(again.edits.added.length, kept);
  assert.equal(again.base.objects.byUid.has(fence.uid), false, 'still a thing of its own');
  assert.equal(new Game({ levels: ['map:pieces'], savedMaps: loadSavedMaps(['map:pieces'], { dir, log: () => {} }), bots: 0, log: () => {} }).map.fences.length, D().fences.length);
});

test('a jetty put down: from the shore out to where a boat floats, any way it\'s turned, walked out on, longer, moved, saved and played', async () => {
  const { jettyAt } = await import('../tools/editor/shore.js');
  const { createPlayerState, stepPlayer } = await import('../shared/sim.js');
  const { createVehicle, stepVehicle } = await import('../shared/vehicles.js');
  const { liveMap } = await import('../shared/map.js');
  const doc = new Doc(dir);
  doc.open({ seed: 42, biome: 'islands' }, { discard: true });
  const m = doc.base.live, h = (x, z) => m.heightAt(x, z), was = m.jetties.length, spots = [];
  for (let x = -260; x <= 260 && spots.length < 3; x += 40) for (let z = -260; z <= 260 && spots.length < 3; z += 40) {   // three, one laid along the grid
    const want = spots.length === 2 ? [0, 90, 180, 270] : [null], way = want.map((d) => jettyAt(h, [x, z], null, d)).find((q) => q && h(q[0], q[1]) < 1.6 && (spots.length === 2 || q[2] % 90 !== 0));
    if (!way) continue;
    const c = Math.sin(way[2] * Math.PI / 180), n = Math.cos(way[2] * Math.PI / 180), end = [way[0] - c * way[3], way[1] - n * way[3]];
    if (h(...end) > -2 || spots.some((q) => Math.hypot(q.x - way[0], q.z - way[1]) < 60)) continue;
    const jetty = { do: 'add', kind: 'piece', piece: 'jetty', x: way[0], z: way[1], deg: way[2], len: way[3] };
    const boat = { do: 'add', kind: 'spawn', type: VT.BOAT, team: 0, x: end[0] + c * 3 + n * 2.9, z: end[1] + n * 3 - c * 2.9, yaw: way[2] * Math.PI / 180 };
    if (doc.preview({ do: 'batch', kind: 'batch', ops: [jetty, boat] }) !== null) continue;
    doc.edit(jetty); doc.edit(boat); spots.push({ ...jetty, end, boat });
  }
  assert.equal(spots.length, 3, 'three shores with room'); assert.equal(doc.built.wrong, null);
  const D = doc.built.data, live = liveMap(decodeMap(doc.built.bytes ?? encodeMap(D)));
  assert.equal(D.jetties.length, was + 3);
  assert.deepEqual(D.jetties.slice(was).map((j) => D.boxes[j.deck[0]].fr !== undefined), [true, true, false], 'turned ones in a frame of their own');
  for (const [k, q] of spots.entries()) {
    const J = D.jetties[was + k];
    assert.ok(Math.hypot(J.b[0] - q.end[0], J.b[1] - q.end[1]) < 0.1 && J.posts.length >= 4);
    // a soldier walks out on it from the beach to its end, and the boat beside it floats where it lies
    const p = createPlayerState(), yaw = q.deg * Math.PI / 180;
    p.alive = 1; p.x = q.x + Math.sin(yaw) * 2; p.z = q.z + Math.cos(yaw) * 2; p.y = live.heightAt(p.x, p.z) + 0.1;
    for (let i = 0; i < 1200 && Math.hypot(p.x - q.end[0], p.z - q.end[1]) > 1; i++) stepPlayer(p, { buttons: 0, weapon: 0, yaw, pitch: 0, mx: 0, mz: 1 }, live, 1 / 60);
    assert.ok(Math.hypot(p.x - q.end[0], p.z - q.end[1]) <= 1 && Math.abs(p.y - 0.75) < 0.02, `out at its end on the deck (${p.y.toFixed(2)})`);
    const v = createVehicle(1, VT.BOAT, 0, q.boat.x, 0, q.boat.z, q.boat.yaw);
    for (let i = 0; i < 120; i++) stepVehicle(v, null, live, 1 / 60, { wet: 0 });
    assert.ok(!v.onGround && Math.hypot(v.x - q.boat.x, v.z - q.boat.z) < 0.5, 'afloat at its berth');
  }
  // longer, moved, and what it refuses
  const uid = doc.built.owners.info.filter((o) => o.piece === 'jetty')[0].uid, len = () => { const j = doc.built.data.jetties[was]; return Math.hypot(j.b[0] - j.a[0], j.b[1] - j.a[1]); };
  doc.edit({ do: 'length', kind: 'object', uid, len: spots[0].len + 5.3 });
  assert.ok(Math.abs(len() - spots[0].len - 5.5) < 1e-6, 'to the half metre');
  assert.throws(() => applyOp(doc.base, doc.edits, { do: 'length', kind: 'object', uid, len: 200 }), Refused);
  assert.throws(() => applyOp(doc.base, doc.edits, { ...spots[0], len: undefined, end: undefined, boat: undefined }), Refused);
  const no = (op, why) => assert.match(doc.preview(op) ?? '', why);
  no({ ...spots[0], deg: (spots[0].deg + 180) % 360, end: undefined, boat: undefined }, /over water|in the way|too high/);
  no({ do: 'add', kind: 'piece', piece: 'jetty', x: spots[0].x, z: spots[0].z, deg: spots[0].deg, len: spots[0].len }, /another jetty/);
  no({ do: 'add', kind: 'piece', piece: 'jetty', x: spots[0].end[0], z: spots[0].end[1], deg: spots[0].deg, len: 10 }, /start on the shore/);
  no({ ...spots[0].boat, x: spots[0].end[0] + Math.sin(spots[0].deg * Math.PI / 180) * 8, z: spots[0].end[1] + Math.cos(spots[0].deg * Math.PI / 180) * 8 }, /boat/);
  const n = doc.edits.added.length; assert.ok(doc.save('jetties'));
  const again = new Doc(dir); again.open({ slug: 'jetties' });
  assert.equal(again.note, ''); assert.equal(again.edits.added.length, n); assert.equal(again.edits.added.find((a) => a.uid === uid).len, spots[0].len + 5.5);
  doc.edit({ do: 'remove', kind: 'object', uid }); assert.equal(doc.built.data.jetties.length, was + 2); assert.equal(doc.built.wrong, null);
  assert.equal(new Game({ levels: ['map:jetties'], savedMaps: loadSavedMaps(['map:jetties'], { dir, log: () => {} }), bots: 0, log: () => {} }).map.jetties.length, was + 3);
});

test('ammo crates: more of them put down round a flag, its own two moved, turned or taken away, going along with it, saved and played', async () => {
  const { createPlayerState, stepPlayer } = await import('../shared/sim.js');
  const { BTN } = await import('../shared/constants.js');
  const { liveMap } = await import('../shared/map.js');
  const doc = new Doc(dir);
  doc.open({ seed: 1337, biome: 'countryside' }, { discard: true });
  const D = () => doc.built.data, n0 = D().ammo.length, crates = () => doc.built.owners.info.filter((o) => o.piece === 'ammo'), own = (i) => crates().filter((o) => o.of?.kind === 'flag' && o.of.i === i);
  assert.equal(crates().length, n0, 'every flag\'s and HQ\'s own two can be picked'); assert.equal(own(1).length, 2);
  const f = { ...doc.edits.flags[1] }, spot = (deg, from = 0) => {   // room for one round the flag
    for (let k = from; k < 40; k++) { const op = { do: 'add', kind: 'piece', piece: 'ammo', x: f.x + Math.cos(k * 0.7) * (4 + k % 5), z: f.z + Math.sin(k * 0.7) * (4 + k % 5), deg }; if (doc.preview(op) === null) return op; }
    return assert.fail('room for a crate');
  };
  // two more, one at an angle: a frame of its own, and a soldier refills at it
  doc.edit(spot(0)); doc.edit(spot(37, 5));
  assert.equal(D().ammo.length, n0 + 2); assert.equal(doc.built.wrong, null);
  const c = D().ammo.at(-1), b = D().boxes[c.boxId], live = liveMap(decodeMap(doc.built.bytes));
  assert.ok(b.fr !== undefined && Math.abs(b.lmax[0] - b.lmin[0] - 1) < 1e-9 && Math.abs(b.max[1] - b.min[1] - 0.55) < 1e-9);
  const p = createPlayerState(); p.alive = 1; p.x = c.x + 1; p.z = c.z + 1; p.y = live.heightAt(p.x, p.z); p.onGround = 1; p.reserve[0] = 0;
  for (let i = 0; i < 90; i++) stepPlayer(p, { buttons: i % 30 < 10 ? BTN.RELOAD : 0, weapon: 0, yaw: 0, pitch: 0, mx: 0, mz: 0 }, live, 1 / 60);
  assert.ok(p.reserve[0] > 0, 'topped up at it');
  // its own: one moved (a crate put down from then on, by the name the edit gives), one taken away; the other flags' untouched
  const [q, r] = own(1), others = JSON.stringify(own(0).map((o) => o.at)), to = spot(120, 9);
  doc.edit({ do: 'move', kind: 'object', uid: q.uid, dx: to.x, dz: to.z, deg: 120 });
  const uid = doc.became[q.uid]; assert.ok(crates().some((o) => o.uid === uid && o.at.deg === 120)); assert.equal(D().ammo.length, n0 + 2); assert.equal(own(1).length, 1);
  doc.edit({ do: 'remove', kind: 'object', uid: r.uid }); assert.equal(D().ammo.length, n0 + 1); assert.equal(own(1).length, 0);
  assert.throws(() => applyOp(doc.base, doc.edits, { do: 'remove', kind: 'object', uid: r.uid }), Refused);
  assert.equal(JSON.stringify(own(0).map((o) => o.at)), others); assert.equal(doc.built.wrong, null);
  assert.equal(doc.state().flags[1].bare, 2);
  // the flag moved: they go along; sent home, back where they were
  const at = () => doc.edits.added.map((a) => [a.at.dx, a.at.dz]), was = at(), got = find(doc.base, doc.edits, (x, z) => ({ do: 'move', kind: 'flag', i: 1, x, z }), f, [2, 4, 7, 11, 16, 24, 32]);
  assert.ok(got, 'the flag can go somewhere with its crates');
  doc.edit(got.op);
  at().forEach(([x, z], i) => assert.ok(Math.hypot(x - was[i][0] - got.op.x + f.x, z - was[i][1] - got.op.z + f.z) < 0.08));
  assert.equal(D().ammo.length, n0 + 1); assert.equal(doc.built.wrong, null);
  doc.edit({ do: 'home', kind: 'flag', i: 1 });
  at().forEach(([x, z], i) => assert.ok(Math.hypot(x - was[i][0], z - was[i][1]) < 0.08)); assert.equal(doc.state().flags[1].bare, 2, 'home, its own two still left out');
  // a project keeps them; the map plays, and opened alone (no project) its flag still moves, a turned crate with it
  const kept = doc.edits; assert.ok(doc.save('crates'));
  const again = new Doc(dir); again.open({ slug: 'crates' });
  assert.equal(again.note, ''); assert.deepEqual(again.edits.flags[1].bare, [0, 1]); assert.equal(again.edits.added.length, kept.added.length);
  assert.equal(new Game({ levels: ['map:crates'], savedMaps: loadSavedMaps(['map:crates'], { dir, log: () => {} }), bots: 0, log: () => {} }).map.ammo.length, n0 + 1);
  assert.throws(() => readEdits(doc.base, { ...kept, flags: kept.flags.map((g, i) => (i ? g : { ...g, bare: [2] })) }), Refused);
  const alone = openBase(doc.built.bytes), lone = find(alone, alone.edits, (x, z) => ({ do: 'move', kind: 'flag', i: 1, x, z }), f, [2, 4, 7, 11, 16, 24, 32]);
  assert.ok(lone); assert.equal(checkMap(() => decodeMap(built(alone, lone.next)), 'map:probe'), null);
  // its own put out again, a new flag's too, and all of them away with their flag
  doc.edit({ do: 'crates', kind: 'flag', i: 1 }); assert.equal(D().ammo.length, n0 + 3); assert.equal(own(1).length, 2);
  assert.throws(() => applyOp(doc.base, doc.edits, { do: 'crates', kind: 'flag', i: 1 }), Refused);
  doc.edit({ do: 'remove', kind: 'flag', i: 1 }); assert.equal(D().ammo.length, n0 - 2); assert.equal(doc.edits.added.length, 0);
  const flag = find(doc.base, doc.edits, (x, z) => ({ do: 'add', kind: 'flag', x, z }), f, [8, 16, 24, 40, 60]); doc.edit(flag.op);
  const last = doc.edits.flags.length - 1; assert.equal(own(last).length, 2, 'a flag put down here has two of its own');
  doc.edit({ do: 'remove', kind: 'object', uid: own(last)[1].uid }); assert.equal(own(last).length, 1); assert.equal(D().ammo.length, n0 - 1); assert.equal(doc.built.wrong, null);
});

test('a barrel is the one that was picked: put down by its look, changed, and the same after a move', async () => {
  const { isFuel, lookOf, BARREL } = await import('../shared/barrels.js');
  const { bytes, key } = saveLevel('1337', 'probe'), base = openBase(bytes), h = base.live.hqs[0];
  let e = base.edits;
  for (const [k, red] of [[1, true], [0, false], [3, false]]) {
    const got = find(base, e, (x, z) => ({ do: 'put', kind: 'paint', what: `barrel:${k}`, x, z }), h);
    const D = decodeMap(built(base, got.next, key)), p = D.props.at(-1);
    assert.equal(p.look, k); assert.equal(isFuel(p), red); assert.equal(checkMap(() => D, key), null);
    e = got.next;
  }
  const drums = base.objects.list.filter((o) => o.label === 'Barrel' && o.lists.props.length === 1), at = (D, o) => D.props[o.lists.props[0]];
  const red = drums.find((o) => isFuel(at(base.live, o))), plain = drums.find((o) => !isFuel(at(base.live, o)));
  assert.ok(red && plain);
  const lit = applyOp(base, base.edits, { do: 'look', kind: 'object', uid: plain.uid, look: BARREL.red });
  assert.ok(isFuel(at(decodeMap(built(base, lit, key)), plain)));
  assert.ok(same(built(base, applyOp(base, lit, { do: 'look', kind: 'object', uid: plain.uid, look: lookOf(at(base.live, plain)) })), bytes), 'and back: nothing done');
  let moves = 0;
  for (const o of drums) for (const [dx, dz] of [[1, 0], [0, 1.5], [-2, 0.5]]) {
    try { const D = compile(base, applyOp(base, base.edits, { do: 'move', kind: 'object', uid: o.uid, dx, dz })); assert.equal(lookOf(at(D, o)), lookOf(at(base.live, o))); moves++; } catch (x) { if (!(x instanceof Refused)) throw x; }
  }
  assert.ok(moves > 3);
  assert.throws(() => applyOp(base, base.edits, { do: 'look', kind: 'object', uid: base.objects.list.find((o) => o.kind === 'lamp').uid, look: 1 }), /only a barrel/);
  assert.throws(() => applyOp(base, base.edits, { do: 'look', kind: 'object', uid: red.uid, look: 4 }), Refused);
  assert.deepEqual(readEdits(base, JSON.parse(JSON.stringify(lit))).looks, lit.looks);
});

test('a project from before wire and poles went along opens as it was, and is brought up to date by its first edit', () => {
  const { bytes, key } = saveLevel('1337', 'probe'), base = openBase(bytes), old = { ...base.edits, ver: 1 }, coil = base.objects.list.find((o) => o.kind === 'prop' && o.label === 'Barbed wire');
  let e = null;
  for (const dx of [2, -2, 4, -4]) { const t = { ...old, at: { [coil.uid]: { dx, dz: 0, turns: 0 } } }; try { compile(base, t); e = t; break; } catch (x) { if (!(x instanceof Refused)) throw x; } }
  const { ver, ...before } = e, read = readEdits(base, JSON.parse(JSON.stringify(before))), D = decodeMap(built(base, read, key)), apart = (M) => M.props.filter((p) => p.t === 'wire' && !M.wires.some((w) => Math.hypot(w.x - p.x, w.z - p.z) < 1e-6)).length;
  assert.equal(read.ver, 1); assert.equal(apart(D), 1, 'its strip where it was left');
  const next = find(base, read, (x, z) => ({ do: 'add', kind: 'piece', piece: 'fence', x, z, deg: 0 }), base.live.hqs[0]).next;
  assert.equal(next.ver, VER); assert.equal(apart(decodeMap(built(base, next, key))), 0);
});

test('a road’s bridges made wider where they stand: deck, railings, piers and banks, no box’s id moved, saved, opened and driven along the edge', async () => {
  const { bridgeFrame } = await import('../shared/gen/roads.js'), { liveMap, BRIDGE_HALF } = await import('../shared/map.js');
  const { createVehicle, stepVehicle, newVehEvent } = await import('../shared/vehicles.js');
  const { bytes, key } = saveLevel('1337', 'wide'), base = openBase(bytes), B = decodeMap(bytes), was = liveMap(decodeMap(bytes));
  const playable = (e) => { const D = compile(base, e); D.level = key; const u = encodeMap(D); assert.equal(checkMap(() => decodeMap(u), key), null); return decodeMap(u); };
  const i = B.roads.findIndex((r) => r.bridges.length), uid = `base:${i}`, W = 11;
  let e = applyOp(base, base.edits, { do: 'width', kind: 'road', uid, width: W });
  const D = playable(e), m = liveMap(D);
  assert.ok(D.boxes.length === B.boxes.length, 'no box added or taken away');
  for (const [q, br] of D.roads[i].bridges.entries()) {
    const old = B.roads[i].bridges[q], F = bridgeFrame(br);
    assert.equal(br.half, W / 2);
    assert.deepEqual([br.deck, br.piers, br.edge], [old.deck, old.piers, old.edge], 'the same boxes at the same heights');
    const across = (b) => (b.alongX ? b.max[2] - b.min[2] : b.max[0] - b.min[0]);
    for (const id of br.deck) {
      const b = D.boxes[id], k = b.alongX ? 2 : 0;
      assert.ok(across(b) >= W - 0.01 && across(B.boxes[id]) < 2 * BRIDGE_HALF * F.skew + 3, 'the deck is as wide as asked');
      const [l, r] = b.rails.map((rid) => D.boxes[rid]);
      assert.ok(Math.abs(l.min[k] - (b.u[1] - W / 2 * F.skew)) < 0.1 && Math.abs(r.max[k] - (b.u[1] + W / 2 * F.skew)) < 0.1, 'a railing along each edge');
    }
    // the banks: level with the deck's ends over its whole width, nothing standing up through it
    const at = (s, o) => [br.a[0] + F.ux * s + (F.alongX ? 0 : o * F.skew), br.a[1] + F.uz * s + (F.alongX ? o * F.skew : 0)];
    for (let o = -W / 2 + 0.4; o < W / 2 - 0.3; o += 0.5) {
      for (const [s, t] of [[-0.1, 0], [F.L + 0.1, 1]]) assert.ok(Math.abs(m.heightAt(...at(s, o)) - F.y(t)) < 0.3, `the bank meets the deck ${o.toFixed(1)} m off its middle (${(m.heightAt(...at(s, o)) - F.y(t)).toFixed(2)})`);
      for (let s = 0.3; s < F.L; s += 0.7) assert.ok(m.heightAt(...at(s, o)) < F.y(s / F.L) + 0.2, 'no ground through the deck');
    }
    // a jeep along the edge: from the road, over where the river had been, off at the other end
    const side = W / 2 - 1.8, yaw = Math.atan2(-F.ux, -F.uz), [vx, vz] = at(1, side), v = createVehicle(0, VT.JEEP, 0, vx, m.groundAt(vx, vz, F.y(0) + 1), vz, yaw);
    const [ox, oz] = at(F.L / 2, side);
    assert.ok(was.groundAt(ox, oz, F.y(0.5) + 0.3) < F.y(0.5) - 0.5, 'there was no deck there before');
    let low = Infinity, far = 0;
    for (let n = 0; n < 60 * 12 && far < F.L; n++) { stepVehicle(v, { buttons: 0, mx: 0, mz: 1, yaw, pitch: 0 }, m, 1 / 60, { wet: 0 }, newVehEvent()); far = (v.x - br.a[0]) * F.ux + (v.z - br.a[1]) * F.uz; if (far < F.L) low = Math.min(low, v.y - F.y(far / F.L)); }
    assert.ok(far >= F.L - 0.5 && low > -0.4, `driven over along the edge (${far.toFixed(1)} of ${F.L.toFixed(1)} m, ${low.toFixed(2)})`);
  }
  assert.deepEqual(readEdits(base, JSON.parse(JSON.stringify(e))).wide, { [uid]: W }, 'kept in the project');
  assert.throws(() => readEdits(base, { ...JSON.parse(JSON.stringify(e)), wide: { [uid]: 40 } }), Refused);
  // reshaped, its bridges stay as wide; back to the usual width (or the road taken away), nothing is kept
  const mine = applyOp(base, e, { do: 'adopt', kind: 'road', uid }), M = playable(mine).roads.at(-1);
  assert.ok(M.bridges.length && M.bridges.every((br) => br.half === W / 2), 'as wide once the road is drawn again');
  assert.deepEqual([Object.keys(mine.wide), applyOp(base, mine, { do: 'remove', kind: 'road', uid: mine.roads.at(-1).uid }).wide], [[mine.roads.at(-1).uid], {}]);
  e = applyOp(base, e, { do: 'width', kind: 'road', uid, width: null });
  assert.deepEqual(e.wide, {});
  assert.ok(same(built(base, { ...e, at: base.edits.at, gone: base.edits.gone }, key), built(base, base.edits, key)), 'and the map is as it was');
  const dry = B.roads.findIndex((r) => !r.bridges.length);
  assert.throws(() => applyOp(base, base.edits, { do: 'width', kind: 'road', uid: `base:${dry}`, width: 10 }), /no bridge/);
  // a new road's
  const at = B.roads[i].pts, [a, b] = [at[0], at.at(-1)], own = applyOp(base, applyOp(base, base.edits, { do: 'remove', kind: 'road', uid }), { do: 'add', kind: 'road', ctrl: [a, ...roadFit(base, i).slice(1, -1), b], width: 9 });
  assert.ok(playable(own).roads.at(-1).bridges.every((br) => br.half === 4.5), 'a road drawn with a width of its own');
});

test('a road’s bridges that can’t be destroyed: deck, railings and piers stand through anything, saved, opened, redrawn, and back as they were', async () => {
  const { liveMap, damageBoxesInRadius, damageBox, settleStructures, impactSurface, KIND } = await import('../shared/map.js'), { SURFACE } = await import('../shared/constants.js');
  const { bytes, key } = saveLevel('1337', 'firm'), base = openBase(bytes), B = decodeMap(bytes);
  const playable = (e) => { const D = compile(base, e); D.level = key; const u = encodeMap(D); assert.equal(checkMap(() => decodeMap(u), key), null); return decodeMap(u); };
  const pieces = (D, br) => [...br.deck, ...br.piers, ...br.deck.flatMap((id) => D.boxes[id].rails ?? [])];
  const i = B.roads.findIndex((r) => r.bridges.length && r.bridges.some((br) => br.piers.length)), uid = `base:${i}`;
  // everything a battle has at every piece of it: how many of them went
  const raze = (D, r) => {
    const m = liveMap(decodeMap(encodeMap(D))), ids = new Set(r.bridges.flatMap((br) => pieces(D, br))), out = [];
    for (let n = 0; n < 3; n++) for (const id of ids) { const b = m.boxes[id], c = [0, 1, 2].map((k) => (b.min[k] + b.max[k]) / 2); out.push(...damageBoxesInRadius(m, ...c, 8, 2000)); damageBox(m, id, 99999, out); }
    settleStructures(m, out);
    return [...ids].filter((id) => !m.alive[id]).length;
  };
  let e = applyOp(base, base.edits, { do: 'firm', kind: 'road', uid, firm: true });
  const D = playable(e);
  assert.ok(raze(B, B.roads[i]) > 0, 'as it was, it can be blown up');
  assert.equal(raze(D, D.roads[i]), 0, 'and now nothing of it goes');
  const other = B.roads.findIndex((r, k) => k !== i && r.bridges.length); if (other >= 0) assert.ok(raze(D, D.roads[other]) > 0, 'another road’s still does');
  D.boxes.forEach((b, id) => { const { hp, maxHp, destructible, surface, ...rest } = b, { hp: _, maxHp: __, destructible: ___, surface: s, ...was } = B.boxes[id], steel = !hp && b.kind === KIND.BRIDGE; assert.equal(surface, steel ? 'metal' : s); if (steel) assert.equal(impactSurface(b), SURFACE.METAL); assert.deepEqual(rest, was, 'nothing else of it changed'); });
  assert.deepEqual(readEdits(base, JSON.parse(JSON.stringify(e))).firm, { [uid]: true }, 'kept in the project');
  assert.deepEqual(readEdits(base, { ...JSON.parse(JSON.stringify(e)), firm: undefined }).firm, {}, 'a project from before');
  assert.throws(() => readEdits(base, { ...JSON.parse(JSON.stringify(e)), firm: { [uid]: 1 } }), Refused);
  // redrawn it stays so; as wide as you like too; taken away, nothing is kept
  const mine = applyOp(base, applyOp(base, e, { do: 'width', kind: 'road', uid, width: 9 }), { do: 'adopt', kind: 'road', uid }), M = playable(mine), r = M.roads.at(-1);
  assert.ok(r.bridges.length && r.bridges.every((br) => br.half === 4.5)); assert.equal(raze(M, r), 0);
  assert.deepEqual(applyOp(base, mine, { do: 'remove', kind: 'road', uid: mine.roads.at(-1).uid }).firm, {});
  // unticked, the map is as it was; and a map saved with one opened again: it can be made breakable, with the hit points it had
  assert.ok(same(built(base, applyOp(base, e, { do: 'firm', kind: 'road', uid, firm: false }), key), built(base, base.edits, key)));
  const again = openBase(built(base, e, key)), back = applyOp(again, again.edits, { do: 'firm', kind: 'road', uid, firm: false });
  assert.deepEqual([applyOp(again, again.edits, { do: 'firm', kind: 'road', uid, firm: true }).firm, back.firm], [{}, { [uid]: false }]);
  const G = decodeMap(built(again, back, key)); for (const id of B.roads[i].bridges.flatMap((br) => pieces(B, br))) { assert.ok(Math.abs(G.boxes[id].hp - B.boxes[id].hp) < 1e-6); assert.equal(G.boxes[id].surface, B.boxes[id].surface); }
  const dry = B.roads.findIndex((q) => !q.bridges.length);
  assert.throws(() => applyOp(base, base.edits, { do: 'firm', kind: 'road', uid: `base:${dry}`, firm: true }), /no bridge/);
  assert.throws(() => applyOp(base, base.edits, { do: 'firm', kind: 'road', uid }), Refused);
});

test('a road made wider: level across, clear, narrower where something stands or it runs into a narrower one, its bridges at least as wide, no box’s id moved', async () => {
  const { liveMap, ROAD_HALF, KIND } = await import('../shared/map.js');
  const { bytes, key } = saveLevel('1337', 'broad'), base = openBase(bytes), B = decodeMap(bytes), W = 9;
  const playable = (e) => { const D = compile(base, e); D.level = key; const u = encodeMap(D); assert.equal(checkMap(() => decodeMap(u), key), null); return decodeMap(u); };
  const long = (r) => r.pts.slice(1).reduce((n, p, k) => n + Math.hypot(p[0] - r.pts[k][0], p[1] - r.pts[k][1]), 0);
  const i = B.roads.map((r, k) => [r, k]).filter(([r]) => r.bridges.length && !r.infantry).sort((a, b) => long(b[0]) - long(a[0]))[0][1], uid = `base:${i}`;
  let e = applyOp(base, base.edits, { do: 'width', kind: 'road', uid, road: W });
  assert.deepEqual([e.broad, e.wide], [{ [uid]: W }, {}]);
  const D = playable(e), m = liveMap(D), was = liveMap(decodeMap(bytes)), r = D.roads[i];
  assert.equal(D.boxes.length, B.boxes.length, 'no box added or taken away');
  assert.ok(r.wide.length === r.pts.length && r.wide.every((w) => w >= ROAD_HALF && w <= W / 2) && r.wide.filter((w) => w === W / 2).length > r.pts.length / 2, 'as wide as asked along most of it');
  assert.ok(D.roads.every((q, k) => k === i || !q.wide), 'the others as they were');
  for (const [k, br] of r.bridges.entries()) assert.ok(br.half >= r.wide[r.spans[k][0]] + 1.29, 'its bridges take the whole of it');
  const over = (k) => r.spans.some(([a, b]) => k >= a && k <= b), gone = new Set(D.dormant), solid = D.boxes.filter((b) => !gone.has(b.id) && ![KIND.BRIDGE, KIND.FENCE].includes(b.kind));
  for (let k = 1; k + 1 < r.pts.length; k++) {
    if (over(k) || r.wide[k] < ROAD_HALF + 0.3) continue;
    const [x, z] = r.pts[k], [ax, az] = r.pts[k - 1], [bx, bz] = r.pts[k + 1], L = Math.hypot(bx - ax, bz - az), h = r.wide[k] - 0.4;
    for (const s of [h, -h]) {
      const px = x + (bz - az) / L * s, pz = z - (bx - ax) / L * s;
      assert.ok(Math.abs(m.heightAt(px, pz) - m.heightAt(x, z)) < 0.6, `level across at ${x.toFixed(0)}, ${z.toFixed(0)} (${(m.heightAt(px, pz) - m.heightAt(x, z)).toFixed(2)})`);
      assert.ok(m.roadDist(px, pz) < ROAD_HALF, 'its edge counts as road');
      assert.ok(!D.trees.some((t) => Math.hypot(t.x - px, t.z - pz) < 0.6) && !D.bushes.some((t) => Math.hypot(t.x - px, t.z - pz) < 0.6), 'nothing grows on it');
      const y = m.heightAt(px, pz), hit = solid.find((b) => px > b.min[0] && px < b.max[0] && pz > b.min[2] && pz < b.max[2] && b.max[1] > y + 0.25 && b.min[1] < y + 2);
      assert.ok(!hit, `nothing stands on it at ${px.toFixed(0)}, ${pz.toFixed(0)}`);
    }
  }
  assert.ok(was.roadDist(...r.pts[0]) === m.roadDist(...r.pts[0]) || r.wide[0] > ROAD_HALF);
  // kept in the project, and only what may be: a width it can have, a road that's drawn
  assert.deepEqual(readEdits(base, JSON.parse(JSON.stringify(e))).broad, { [uid]: W });
  for (const bad of [{ [uid]: 40 }, { 'base:999': 6 }, { 'road:7': 6 }]) assert.throws(() => readEdits(base, { ...JSON.parse(JSON.stringify(e)), broad: bad }), Refused);
  assert.throws(() => applyOp(base, base.edits, { do: 'width', kind: 'road', uid, road: 30 }), Refused);
  const path = applyOp(base, base.edits, { do: 'add', kind: 'road', path: true, ctrl: [[-60, 0], [-40, 0]] });
  assert.throws(() => applyOp(base, path, { do: 'width', kind: 'road', uid: path.roads.at(-1).uid, road: 6 }), Refused, 'a bots’ path is never drawn');
  // drawn again it stays as wide; taken away, or back to the usual, nothing is kept
  const mine = applyOp(base, e, { do: 'adopt', kind: 'road', uid }), M = playable(mine).roads.at(-1);
  assert.ok(Math.max(...M.wide) === W / 2, 'as wide once the road is drawn again');
  assert.deepEqual([mine.broad, applyOp(base, mine, { do: 'remove', kind: 'road', uid: mine.roads.at(-1).uid }).broad], [{ [mine.roads.at(-1).uid]: W }, {}]);
  e = applyOp(base, e, { do: 'width', kind: 'road', uid, road: null });
  assert.deepEqual(e.broad, {});
  assert.ok(same(built(base, { ...e, at: base.edits.at, gone: base.edits.gone }, key), built(base, base.edits, key)), 'and the map is as it was');
  // two that meet, both wide: no narrower where they do
  const node = [r.to, r.from].find((n) => /^~/.test(n) && B.roads.some((q, k) => k !== i && !q.infantry && (q.from === n || q.to === n))), all = B.roads.map((q, k) => k).filter((k) => !B.roads[k].infantry && (B.roads[k].from === node || B.roads[k].to === node));
  if (node) {
    const J = playable(applyOp(base, base.edits, { do: 'batch', kind: 'batch', ops: all.map((k) => ({ do: 'width', kind: 'road', uid: `base:${k}`, road: 7 })) }));
    const ends = all.map((k) => J.roads[k].wide?.[J.roads[k].from === node ? 0 : J.roads[k].pts.length - 1]);
    assert.ok(ends.every((w) => w > ROAD_HALF + 0.5), `through the junction as wide (${ends})`);
  }
  // a new road drawn wide
  const [a, b] = [B.roads[i].pts[0], B.roads[i].pts.at(-1)], own = playable(applyOp(base, applyOp(base, base.edits, { do: 'remove', kind: 'road', uid }), { do: 'add', kind: 'road', ctrl: [a, ...roadFit(base, i).slice(1, -1), b], road: 8 })).roads.at(-1);
  assert.ok(Math.max(...own.wide) === 4 && own.bridges.every((br) => br.half > 3.2), 'a road drawn with a width of its own');
});

test('a loose block of the castle’s walls, in a frame of its own already, is moved and turned with its frame; its bridge widens to the walls', () => {
  const { bytes, key } = saveLevel('coast-base', 'probe'), base = openBase(bytes), B = base.live.boxes, seen = new Set();
  const play = (e) => { const u = built(base, e, key); assert.equal(checkMap(() => decodeMap(u), key), null); return decodeMap(u); };
  for (const o of base.objects.list) {
    if (o.kind !== 'structure' || o.boxes.length !== 1 || B[o.boxes[0]].fr === undefined || seen.size === 4) continue;
    const id = o.boxes[0], turns = seen.size, size = (b, k) => b.max[k] - b.min[k];
    let D;
    try { D = play(applyOp(base, base.edits, { do: 'move', kind: 'object', uid: o.uid, dx: 1, dz: 1, turns })); } catch (err) { if (!(err instanceof Refused)) throw err; continue; }
    const a = B[id], b = D.boxes[id], odd = turns % 2;
    assert.ok(Math.abs(size(b, 0) - size(a, odd ? 2 : 0)) < 1e-6 && Math.abs(size(b, 2) - size(a, odd ? 0 : 2)) < 1e-6 && Math.abs(size(b, 1) - size(a, 1)) < 1e-6, `turned ${turns} quarters`);
    assert.ok(b.fr !== a.fr && Math.hypot((b.min[0] + b.max[0] - a.min[0] - a.max[0]) / 2 - 1, (b.min[2] + b.max[2] - a.min[2] - a.max[2]) / 2 - 1) < 1.5, 'where it was put');
    seen.add(turns);
  }
  assert.equal(seen.size, 4, 'every way round');
  const i = base.live.roads.findIndex((r) => r.bridges.some((br) => br.stone)), D = play(applyOp(base, base.edits, { do: 'width', kind: 'road', uid: `base:${i}`, width: 9 }));
  assert.equal(D.roads[i].bridges[0].half, 4.5);
});

test('a house put down makes room: small things go out beside it and come back as it moves on, uneven ground is levelled under it, what stands near follows', () => {
  const { bytes, key } = saveLevel('1337', 'probe'), base = openBase(bytes), O = base.objects, L = base.live;
  const houses = O.list.filter((o) => o.kind === 'house'), H = (D, x, z) => ground(D).at(x, z);
  const go = (edits, o, x, z, deg = 0) => applyOp(base, edits, { do: 'move', kind: 'object', uid: o.uid, dx: Math.round(x) - o.shape.px, dz: Math.round(z) - o.shape.pz, deg });
  // over each kind of small thing, a few metres off its middle (poles and fences stand by the roads)
  const kinds = { lamp: (o) => o.kind === 'lamp', pole: (o) => o.kind === 'prop' && L.props[o.lists.props[0]].t === 'tpole', fence: (o) => !!o.lists.fences, bush: (o) => o.kind === 'bush', wire: (o) => o.kind === 'wire', bags: (o) => o.kind === 'bags', crates: (o) => o.kind === 'structure' };
  const seen = {}, small = [...houses].sort((a, b) => (a.x1 - a.x0) * (a.z1 - a.z0) - (b.x1 - b.x0) * (b.z1 - b.z0)).slice(0, 2);
  for (const [name, is] of Object.entries(kinds)) for (const o of O.list.filter(is)) for (const h of small) for (const [ax, az, deg] of [[0, 0, 0], [3, 3, 0], [-3, -3, 35], [4, 0, 0], [-4, 0, 0], [0, 4, 0], [0, -4, 0]]) {
    const x = (o.x0 + o.x1) / 2 + ax, z = (o.z0 + o.z1) / 2 + az;
    if (seen[name] || L.roadDist(x, z) < 4.5) continue;
    const e = go(base.edits, h, x, z, deg), mine = e.aside[h.uid]?.find((m) => m.uid === o.uid);
    if (!mine || refused(() => compile(base, e))) continue;
    const at = e.at[o.uid], D = compile(base, e);
    assert.ok(at || e.gone.includes(o.uid), `${name}: out of the way`);
    assert.deepEqual([mine.was, mine.now], [null, at ?? null], `${name}: the house knows it pushed it`);
    if (at) assert.ok(!quadsMeet(clearing(h.shape, e.at[h.uid], 0.2), boxQuad(o, at)), `${name}: beside its walls`);
    D.level = key; D.name = 'Probe';
    assert.equal(checkMap(() => decodeMap(encodeMap(D)), key), null, `${name}: the game can play it`);
    assert.deepEqual(readEdits(base, structuredClone(e)), e, `${name}: a project can hold it`);
    assert.deepEqual(go(e, h, h.shape.px, h.shape.pz), { ...base.edits, aside: {} }, `${name}: sent home, everything is back where it was`);
    const on = go(e, h, x + 1, z, deg);
    if (on.at[o.uid]) assert.ok(Math.hypot(on.at[o.uid].dx, on.at[o.uid].dz) < 12, `${name}: nudged on, pushed from where it stood, not from where it lay`);
    seen[name] = true;
  }
  assert.deepEqual(Object.keys(seen), Object.keys(kinds), 'each kind tried');
  // a flag's own ammo crate: a piece beside the house, and the flag's own again as the house moves on
  let crates = 0;
  for (const [i, f] of base.flag.entries()) for (const [k, n] of f.ammo.entries()) for (const h of small) for (const [ax, az] of [[3, 3], [-3, -3], [3, -3], [-3, 3], [5, 0], [0, 5]]) {
    const c = L.ammo[n], e = go(base.edits, h, c.x + ax, c.z + az), m = e.aside[h.uid]?.find((q) => q.crate === `f${i}:${k}`);
    if (crates > 1 || !m || refused(() => compile(base, e))) continue;
    assert.ok(e.flags[i].bare.includes(k) && e.added.some((a) => a.uid === m.uid && a.piece === 'ammo'), 'put down beside it');
    assert.deepEqual(readEdits(base, structuredClone(e)), e);
    assert.deepEqual(go(e, h, h.shape.px, h.shape.pz), { ...base.edits, aside: {} }, 'the flag’s own again');
    crates++;
  }
  assert.ok(crates > 0, 'a crate pushed');
  // a pole put down by hand goes aside too and comes back; one dragged on since stays where it was put
  let tried = 0;
  for (const h of houses) {
    for (const [dx, dz] of [[25, 0], [-25, 0], [0, 25], [0, -25], [35, 35], [-35, 35]]) {
      const x = h.shape.px + dx, z = h.shape.pz + dz;
      let a, e; try { a = applyOp(base, base.edits, { do: 'add', kind: 'piece', piece: 'tpole', x, z, deg: 0 }); compile(base, a); e = go(a, h, x, z); compile(base, e); } catch (err) { if (err instanceof Refused) continue; throw err; }
      const p = a.added[0], q = e.added.find((c) => c.uid === p.uid);
      assert.ok(!q || Math.hypot(q.at.dx - x, q.at.dz - z) > 2, 'the pole made way');
      assert.deepEqual(go(e, h, h.shape.px, h.shape.pz).added, [p], 'and came back');
      assert.deepEqual(applyOp(base, e, { do: 'remove', kind: 'object', uid: h.uid }).added, [p], 'as the house was taken away too');
      if (q) {
        const on = applyOp(base, e, { do: 'move', kind: 'object', uid: p.uid, dx: q.at.dx + 0.5, dz: q.at.dz, deg: 0 });
        assert.deepEqual(go(on, h, h.shape.px, h.shape.pz).added, on.added, 'moved by hand since: left there');
      }
      tried++; break;
    }
    if (tried > 2) break;
  }
  assert.ok(tried > 0, 'a pole put down somewhere');
  // ground too uneven for the old rule (over 4 m across the house): level under every wing, no higher or lower than the land it's cut from
  let steep = 0;
  for (let x = -170; x <= 170 && steep < 3; x += 10) for (let z = -170; z <= 170 && steep < 3; z += 10) {
    const h = houses[0], b = h.shape.bounds, w = (b[2] - b[0]) / 2, d = (b[3] - b[1]) / 2, hs = [[-w, -d], [w, -d], [-w, d], [w, d], [0, 0]].map(([i, j]) => L.heightAt(x + i, z + j)), rise = Math.max(...hs) - Math.min(...hs);
    if (rise < 4.5 || rise > 9) continue;
    let D; try { D = compile(base, go(base.edits, h, x, z)); } catch (err) { if (err instanceof Refused) continue; throw err; }
    const under = [[-w, -d], [w, -d], [-w, d], [w, d], [0, 0]].map(([i, j]) => H(D, x + i, z + j));
    assert.ok(Math.max(...under) - Math.min(...under) < 0.35, `level under it at ${x}, ${z} (${rise.toFixed(1)} m of slope): ${under.map((v) => v.toFixed(2))}`);
    assert.ok(Math.min(...under) > Math.min(...hs) - 1 && Math.max(...under) < Math.max(...hs) + 1);
    // the lamps and poles near it stand on the ground as it is now
    for (const p of D.props) if (p.t === 'tpole' && p.boxId >= 0 && Math.hypot(p.x - x, p.z - z) < 20) assert.ok(Math.abs(p.y - H(D, p.x, p.z)) < 0.6, 'a pole near it follows the ground');
    D.level = key; D.name = 'Probe';
    assert.equal(checkMap(() => decodeMap(encodeMap(D)), key), null);
    steep++;
  }
  assert.ok(steep > 0, 'put on a slope');
});

test('a house put down in a project from before houses made room stays as it was, to the last metre of ground, until it is moved again', () => {
  const { bytes } = saveLevel('1337', 'probe'), base = openBase(bytes), H = base.objects.list.filter((o) => o.kind === 'house');
  let tried = 0;
  for (const h of H) for (const [dx, dz, deg] of [[20, 0, 0], [0, 20, 30], [-20, 0, 45], [0, -20, 0], [30, 30, 90]]) {
    const old = { ...base.edits, ver: 3, at: { [h.uid]: { dx, dz, deg } } };
    if (tried >= 6 || refused(() => compile(base, old))) continue;
    const was = compile(base, old), lamp = base.objects.list.find((o) => o.kind === 'bush' && Math.hypot(o.x0 - h.shape.px - dx, o.z0 - h.shape.pz - dz) > 60);
    const e = applyOp(base, old, { do: 'remove', kind: 'object', uid: lamp.uid }), D = compile(base, e);
    assert.deepEqual([e.ver, e.kept], [VER, [h.uid]], 'brought up to date, the house kept as it is');
    assert.ok(same(Buffer.from(D.heights.buffer), Buffer.from(was.heights.buffer)), 'the ground');
    assert.deepEqual(D.buildings.map((q) => q.y0), was.buildings.map((q) => q.y0), 'the floors');
    assert.deepEqual(readEdits(base, structuredClone(e)), e, 'a project can hold it');
    const on = applyOp(base, e, { do: 'move', kind: 'object', uid: h.uid, dx: dx + 1, dz, deg });
    assert.ok(!('kept' in on), 'moved on: by the rules as they are now');
    assert.ok(!('kept' in applyOp(base, e, { do: 'move', kind: 'object', uid: h.uid, dx: 0, dz: 0, deg: 0 })), 'sent home');
    tried++;
  }
  assert.ok(tried > 0);
});
const boxQuad = (o, at) => { const x = (o.x0 + o.x1) / 2 + at.dx, z = (o.z0 + o.z1) / 2 + at.dz, turn = Math.round((at.deg ?? (at.turns ?? 0) * 90) / 90) % 2, w = ((turn ? o.z1 - o.z0 : o.x1 - o.x0)) / 2, d = ((turn ? o.x1 - o.x0 : o.z1 - o.z0)) / 2; return [[x - w, z - d], [x + w, z - d], [x + w, z + d], [x - w, z + d]]; };
