// The vehicles and held weapons drawn with a baked texture sheet (tools/blender/vehicles/ and weapons/, public/js/sheets.js): the meshes, their maps
// and the manifest agree, no part is baked over another's place on the sheet, and each device gets the maps meant for it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { registerHooks } from 'node:module';
import { pathToFileURL } from 'node:url';
import { readModels, floatsOf, groupOf } from '../tools/blender/model-packs.js';
import { quantizeMesh } from '../fieldkit/assets/meshpack.js';
const root = fileURLToPath(new URL('..', import.meta.url)).replace(/\/$/, '');
registerHooks({ resolve: (s, c, next) => next(/^\/(fieldkit|shared)\//.test(s) ? pathToFileURL(root + s).href : s, c) });   // (the browser's absolute imports)
globalThis.window ??= globalThis;
const { Sheets } = await import('../public/js/sheets.js');
const { Renderer } = await import('../public/js/renderer.js');

const dir = fileURLToPath(new URL('../public/models/', import.meta.url)), M = readModels(dir), man = JSON.parse(readFileSync(dir + 'models.json'));
const sheeted = Object.entries(man.meshes).filter(([, e]) => e.sheet);
const floats = (d) => new Float32Array(d.v.buffer.slice(d.v.byteOffset, d.v.byteOffset + d.v.length));
const ints = (e, d) => new (e.u32 ? Uint32Array : Uint16Array)(d.i.buffer.slice(d.i.byteOffset, d.i.byteOffset + d.i.length));

test('every sheet has its maps, full and half size, as the manifest names them', () => {
  assert.ok(sheeted.length && Object.keys(man.sheets).length);
  for (const [name, S] of Object.entries(man.sheets)) for (const kind of ['albedo', 'normal']) {
    assert.equal(createHash('sha256').update(readFileSync(dir + S[kind])).digest('hex'), S.hash[kind], `${name} ${kind}: the kept compressed copy is found by this`);
    for (const f of [S[kind + 'Small'], S[kind + 'Small'].replace(/\.webp$/, '.etc2')]) assert.ok(existsSync(dir + f) && statSync(dir + f).size > 1000, f);
  }
});

test('a sheet mesh carries its place on the sheet, has all three levels, and lies in its packs', () => {
  for (const [n, e] of sheeted) {
    assert.ok(man.sheets[e.sheet], `${n}: sheet ${e.sheet}`);
    assert.equal(floatsOf(e), 9, n);
    const base = n.replace(/_l[12]$/, ''), far = n !== base;
    for (const l of ['', '_l1', '_l2']) if (l !== '_l2' || !groupOf(n) || man.meshes[base + l]) assert.equal(man.meshes[base + l]?.sheet, e.sheet, base + l);   // (a landmark's ladder isn't drawn far off)
    assert.equal(man.packs[e.p].name, groupOf(n) ? 'show-' + groupOf(n) : !man.sheets[e.sheet].gear ? far ? 'sheets-far' : 'sheets' : !far ? 'arms' : n.endsWith('_l1') ? 'mid' : 'far', n);   // (gear: a held weapon's, in the hands from the first moment; a landmark's go with its scenery)
    const V = floats(M.data(n)); let lo = 1, hi = 0;
    for (let i = 0; i < e.vc; i++) for (const k of [7, 8]) { lo = Math.min(lo, V[i * 9 + k]); hi = Math.max(hi, V[i * 9 + k]); }
    assert.ok(lo >= 0 && hi <= 1, `${n}: on the sheet (${lo}..${hi})`);
    assert.equal(quantizeMesh({ floats: 9, verts: V }).stride, 16, n);
  }
  for (const [n, e] of Object.entries(man.meshes)) if (!e.sheet) assert.equal(floatsOf(e), 7, n);
});

test('no part is baked over another\'s place on the sheet', () => {
  const N = 1024;
  for (const name of Object.keys(man.sheets)) {
    // (triangles that share a corner on the sheet belong to one part's place there: a mirrored copy has its first one's
    // corners, cut into triangles the same way or not; two parts' places never touch)
    const tris = [], par = [], ids = new Map(), root = (a) => { while (par[a] !== a) a = par[a] = par[par[a]]; return a; };
    const corner = (p) => { const k = p.map((x) => Math.round(x * 16)).join(); let i = ids.get(k); if (i === undefined) { ids.set(k, i = par.length); par.push(i); } return i; };
    for (const [n, e] of sheeted) if (e.sheet === name) {
      const d = M.data(n), V = floats(d), I = ints(e, d);
      for (let t = 0; t < I.length; t += 3) {
        const q = [0, 1, 2].map((k) => [V[I[t + k] * 9 + 7] * N, V[I[t + k] * 9 + 8] * N]), [a, b, c] = q.map(corner);
        par[root(a)] = root(b); par[root(b)] = root(c); tris.push([q, a]);
      }
    }
    const own = new Int32Array(N * N).fill(-1); let used = 0, twice = 0;
    for (const [[a, b, c], k] of tris) {
      const r = root(k), s = (p, q, x, y) => (q[0] - p[0]) * (y - p[1]) - (q[1] - p[1]) * (x - p[0]);
      for (let y = Math.floor(Math.min(a[1], b[1], c[1])); y < Math.max(a[1], b[1], c[1]); y++) for (let x = Math.floor(Math.min(a[0], b[0], c[0])); x < Math.max(a[0], b[0], c[0]); x++) {
        const u = s(a, b, x + 0.5, y + 0.5), v = s(b, c, x + 0.5, y + 0.5), w = s(c, a, x + 0.5, y + 0.5), e = 0.02, at = y * N + x;
        if (!(Math.min(u, v, w) > e || Math.max(u, v, w) < -e)) continue;
        if (own[at] < 0) { own[at] = r; used++; } else if (own[at] !== r) twice++;
      }
    }
    assert.ok(used > N * N * 0.4, `${name}: ${(used / N / N * 100).toFixed(0)}% of the sheet used`);
    // (43 faces left out of the packing, lying over other parts, came to about 2%)
    assert.ok(twice < used * 0.0005, `${name}: ${(twice / used * 100).toFixed(2)}% of it baked twice over`);
  }
});

test('every mesh a sheeted vehicle\'s drawing asks for is there', () => {   // (one that isn't is drawn as a box: a jeep's tail lamps, a red block under it)
  const src = readFileSync(new URL('../public/js/models.js', import.meta.url), 'utf8');
  for (const [fn, sheets, least] of [['sheetChassis', ['mbt', 'mbtb', 'ifv', 'ifvb'], 7], ['writeSheetTank', ['mbt', 'mbtb'], 3], ['writeSheetIfv', ['ifv', 'ifvb'], 3], ['writeSheetFlak', ['flak', 'flakb'], 3], ['writeSheetJeep', ['jp', 'jpb'], 5], ['writeSheetBoat', ['pb'], 6], ['writeSheetNest', ['gn'], 3], ['writeSheetBomber', ['sb'], 5], ['writeSheetHflak', ['hf'], 7]]) {
    const a = src.indexOf(`function ${fn}(`), body = src.slice(a, src.search(new RegExp(`(?<=function ${fn}\\([^]*?)\\n}`)));
    assert.ok(a > 0 && body.length > 400, fn);
    const own = [...body.matchAll(/(?:M\(|K\.sheet, )'(_\w+)'/g)].map((m) => m[1]), shared = [...body.matchAll(/lm\('(\w+)'\)/g)].map((m) => m[1]);
    assert.ok(own.length >= least, `${fn}: ${own.length}`);
    for (const n of new Set([...shared, ...sheets.flatMap((s) => own.map((o) => s + o))])) assert.ok(man.meshes[n], `${fn}: ${n}`);
  }
  // (the HC-40's, among writeNewVehicle's others: beside the old one's, which has its own prefix)
  const from = src.indexOf('if (v.type === 7) {'), hc = src.slice(from, src.indexOf('\n  }', from)), own = [...hc.matchAll(/K\.sheet, '(_\w+)'/g)].map((m) => m[1]), shared = [...hc.matchAll(/lm\('(hc_\w+)'\)/g)].map((m) => m[1]);
  assert.ok(from > 0 && new Set(own).size >= 3 && shared.length === 2, `the HC-40: ${own} ${shared}`);
  for (const n of [...shared, ...own.flatMap((o) => ['hc' + o, 'hcb' + o])]) for (const l of ['', '_l1', '_l2']) assert.ok(man.meshes[n + l], `the HC-40: ${n + l}`);
});

test('a vehicle both sides drive has every mesh under its second name too, on the same buffers', async () => {   // (the glass and the lamps lie on no sheet: the Kessar boat's were drawn as boxes)
  const made = [], gl = new Proxy({}, { get: (_, k) => (k === 'createBuffer' ? () => { made.push(1); return { n: made.length }; } : /^[A-Z_\d]+$/.test(String(k)) ? k : () => {}) });
  const lists = () => ({ at: new Map() }), asked = [], sheet = { ready: () => asked.push(R.shapeBufs.length) > 3 }, R = Object.assign(Object.create(Renderer.prototype), { gl, programs: { sheet }, shapeBufs: [], shapeRadius: [], meshRadius: {}, shapeLod: [], shapeFar: [], propSets: {}, prepareProps() {}, dynShapes: lists(), viewShapes: lists(), stillShapes: lists() });
  const raf = globalThis.requestAnimationFrame; globalThis.requestAnimationFrame ??= (f) => setTimeout(f, 0);
  try {
    let bytes = 0;
    for (const [one, two] of [['pb', 'pbb'], ['gn', 'gnb'], ['sb', 'sbb'], ['hf', 'hfb'], ['plane', 'planeb']]) {
      const names = Object.keys(man.meshes).filter((n) => n.startsWith(one + '_')), given = {};
      for (const n of names) { const e = man.meshes[n], d = M.data(n), mesh = { floats: floatsOf(e), sheet: e.sheet, verts: floats(d), idx: ints(e, d), min: e.min, max: e.max }; given[n] = mesh; bytes += quantizeMesh(mesh).data.byteLength; }
      assert.ok(names.length >= 9, `${one}: ${names.length}`);
      const moved = await R.installMeshes(given);
      for (const n of names) {
        const t = two + n.slice(one.length), a = R.shapeBufs[R.meshIds[n]], b = R.shapeBufs[R.meshIds[t]];
        assert.ok(b, `${t} is there`); assert.notEqual(a, b, t);
        assert.ok(a.vb === b.vb && a.ib === b.ib && a.count === b.count && a.sheet === b.sheet, `${t}: ${n}'s buffers`);
        assert.deepEqual([a.stripe, b.stripe], man.meshes[n].sheet ? [0, 1] : [0, 0], t);
        assert.ok(moved.includes(t) && R.shapeRadius[R.meshIds[t]] === R.shapeRadius[R.meshIds[n]], t);
      }
    }
    assert.deepEqual(asked.slice(0, 4), [0, 0, 0, 0], 'none put in before the program that draws them is there: plain boxes stand in till then');
    assert.equal(R.meshBytes, bytes, 'the second name takes no memory'); assert.equal(made.length, Object.keys(R.meshIds).length, 'two buffers a mesh, none for its second name');
  } finally { if (raf) globalThis.requestAnimationFrame = raf; else delete globalThis.requestAnimationFrame; }
});

test('a phone gets the half-size maps the build compressed; a desktop the half-size first and the full ones when due', async () => {
  const S = { t: { albedo: 'a.webp', albedoSmall: 'a_1k.webp', normal: 'n.webp', normalSmall: 'n_1k.webp', hash: { albedo: 'x', normal: 'y' } } };
  const asked = [], real = [globalThis.fetch, globalThis.createImageBitmap, globalThis.requestAnimationFrame];
  globalThis.fetch = async (u) => { asked.push(u); return /etc2$/.test(u) ? { ok: false, status: 404 } : { ok: true, blob: async () => u }; };
  globalThis.createImageBitmap = async (b) => ({ of: b }); globalThis.requestAnimationFrame = (f) => setTimeout(f, 0);
  const got = [], renderer = { gone: false, gl: { isContextLost: () => false }, setSheet: (n, k, img) => got.push(img.of), swapSheet: async (n, k, img) => got.push(img.of) };
  try {
    await new Sheets({ small: true, etc2: true }).load(renderer, S);
    assert.deepEqual(asked, ['/models/a_1k.etc2', '/models/a_1k.webp', '/models/n_1k.etc2', '/models/n_1k.webp'], 'and the picture where the compressed one can\'t be had');
    asked.length = got.length = 0;
    let due; const s = new Sheets({ due: new Promise((r) => { due = r; }) });
    await s.load(renderer, S);
    assert.deepEqual(got, ['/models/a_1k.webp', '/models/n_1k.webp']);
    due(); await s.finishing;
    assert.deepEqual(got.slice(2), ['/models/a.webp', '/models/n.webp']);
  } finally { [globalThis.fetch, globalThis.createImageBitmap, globalThis.requestAnimationFrame] = real; }
});

test('a landmark has a colour of its own till its sheet is in, not a vehicle\'s paint', () => {
  // (a vehicle's stand-in is all paint, so camouflage: the cable cars and the radar station stood in it on a first load)
  const src = readFileSync(root + '/public/js/renderer.js', 'utf8'), plain = new Function('return ' + src.match(/^const PLAIN = (\{[^\n]*?\});/m)[1])();
  const land = new Set(Object.entries(man.meshes).filter(([n, e]) => e.sheet && groupOf(n)).map(([, e]) => e.sheet));
  assert.ok(land.size >= 2);
  for (const s of land) assert.equal(plain[s]?.length, 3, `${s}: its colour in PLAIN (renderer.js)`);
});
