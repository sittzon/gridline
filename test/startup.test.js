// The title screen's startup: what the page asks for before its modules run.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { preloadList } from '../tools/preload-list.js';

test('index.html preloads exactly the module graph of main.js (node tools/preload-list.js --write)', () => {
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const listed = [...html.matchAll(/<link rel="modulepreload" href="([^"]+)">/g)].map((m) => m[1]);
  assert.deepEqual([...listed].sort(), [...preloadList()].sort());
});

test('early.js runs as a plain script before the modules', () => {
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const early = html.indexOf('<script src="/js/early.js">'), main = html.indexOf('<script type="module" src="/js/main.js">');
  assert.ok(early > 0 && early < main, 'early.js is a plain script ahead of main.js');
});

test('the road texture painted from the map file (the worker) is the live map’s, texel for texel', async () => {
  const { liveMap } = await import('../shared/map.js'), { generateMap } = await import('../shared/mapgen.js');
  const { encodeMap, decodeMap } = await import('../shared/mapfile.js');
  const { paintRoads, roadKey, roadTexSize } = await import('../public/js/roadtex.js');
  for (const level of [1337, 18]) {
    const bytes = encodeMap(generateMap(level)), file = decodeMap(bytes), live = liveMap(decodeMap(bytes));
    const S = roadTexSize(1024, live.size) / 4;   // (a quarter size: the same code, a quicker test)
    assert.equal(roadKey(file, S), roadKey(live, S), `${level}: key`);
    assert.deepEqual(paintRoads(file, S), paintRoads(live, S), `${level}: texels`);
  }
});

test("early.js: a module that can't be had clears the build's caches and reloads once, only while the server answers", async () => {
  const vm = await import('node:vm'), src = readFileSync(new URL('../public/js/early.js', import.meta.url), 'utf8');
  const load = async (up, fail, ran = false) => {
    const on = [], kept = new Map(), deleted = []; let reloads = 0;
    class HTMLScriptElement {}
    const ctx = {
      HTMLScriptElement, console: { warn() {} }, setTimeout: () => 0, Date, Promise, Uint8Array, SyntaxError, Error, String,
      fetch: async () => { if (!up) throw new TypeError('down'); return { ok: true, json: async () => ({}) }; },
      addEventListener: (t, f, capture) => { if (t === 'error') on.push([f, capture]); },
      navigator: { serviceWorker: { controller: null, getRegistrations: async () => [] } },
      caches: { keys: async () => ['gridline-1', 'gridline-lazy', 'gl-hdtex'], delete: async (k) => deleted.push(k) },
      sessionStorage: { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) }, location: { reload: () => { reloads++; } },
      document: { documentElement: { classList: { add() {}, remove() {}, contains: () => true } }, addEventListener() {} },
    };
    ctx.self = ctx; vm.runInNewContext(src, ctx); ctx.GL_EARLY.ran = ran;
    const target = Object.assign(new HTMLScriptElement(), { type: 'module' });
    for (let i = 0; i < 2; i++) for (const [f, capture] of on) { assert.equal(capture, true, "an element's error doesn't bubble"); f(fail(target)); }
    await new Promise((r) => setTimeout(r, 20));
    return { reloads, deleted };
  };
  assert.deepEqual(await load(true, (target) => ({ target })), { reloads: 1, deleted: ['gridline-1'] }, "the page's own caches and the big files stay");
  assert.deepEqual(await load(false, (target) => ({ target })), { reloads: 0, deleted: [] }, 'the server down: what is kept is all there is');
  assert.equal((await load(true, () => ({ target: {}, message: 'x is not a function', error: new Error('x') }))).reloads, 0, 'an ordinary error is not this');
  assert.equal((await load(false, () => ({ target: {}, message: "SyntaxError: Importing binding name 'X' is not found" }))).reloads, 1);
  // the game running already: its own late modules are its business, the level editor's script (served under the build's address) is not there without a reload
  assert.equal((await load(true, (target) => ({ target: Object.assign(target, { src: 'http://x/js/late.js' }) }), true)).reloads, 0);
  assert.equal((await load(true, (target) => ({ target: Object.assign(target, { src: 'http://x/@0123456789/tools/editor/browser.js' }) }), true)).reloads, 1);
});

test("every module worker the page starts is pinned to the page's build, and what it imports imports nothing more", async () => {
  const { readdirSync } = await import('node:fs'), { STATIC_SW } = await import('../server/static-files.js');
  const root = new URL('../public', import.meta.url), read = (p) => readFileSync(new URL('.' + p, root + '/'), 'utf8'), started = new Set();
  for (const f of readdirSync(new URL('./js/', root + '/'))) if (f.endsWith('.js')) for (const [, arg] of read('/js/' + f).matchAll(/new Worker\(([^;]*?), \{/g)) {
    const m = arg.match(/^pinned\('([^']+)'\)$/);
    assert.ok(m, `${f}: new Worker(${arg}) - give it pinned('...')`);
    started.add(m[1]);
  }
  assert.deepEqual([...started].sort(), [...STATIC_SW.workers].sort());
  const imports = (src) => [...src.matchAll(/^\s*(?:import|export)\b[^'"\n]*?(?:from\s*)?['"]([^'"]*\/[^'"]*)['"]/gm)].map((m) => m[1]);
  for (const w of started) for (const spec of imports(read(w))) {
    const at = new URL(spec, 'http://x' + w).pathname, src = at.startsWith('/shared/') || at.startsWith('/fieldkit/') ? readFileSync(new URL('..' + at, import.meta.url), 'utf8') : read(at);
    assert.deepEqual(imports(src), [], `${at}, imported by ${w}: its own imports would be asked for without a tag`);
  }
});

test("the programs the title's first picture waits for (renderer.js FIRST) are all programs there are, and leave some for later", () => {
  const src = readFileSync(new URL('../public/js/renderer.js', import.meta.url), 'utf8'), at = src.indexOf('export const PROGRAMS = {');
  const table = src.slice(at, src.indexOf('\n};', at)).replace(/\/\/.*$/gm, ''), names = new Set([...table.matchAll(/(?:^\s*|\], )(\w+): \[/gm)].map((m) => m[1]));
  const list = (name) => [...new RegExp(`const ${name} = \\[([^\\]]+)\\]`).exec(src)[1].matchAll(/'(\w+)'/g)].map((m) => m[1]);
  const first = list('FIRST'), more = list('FIRST_DESKTOP');
  assert.ok(names.size > 40, String(names.size)); for (const n of [...first, ...more]) assert.ok(names.has(n), `${n} is no program`);
  for (const n of ['box', 'terrain', 'comp', 'skin', 'glass']) assert.ok(first.includes(n), n);
  assert.ok(names.size - first.length > 12, 'a phone has more than a dozen that can wait');
});

// (fieldkit/server/lean.js: production sends the scripts without their comments)
test('every script the page is sent without its comments still parses, and the shaders say the same', async () => {
  const { registerHooks } = await import('node:module'), { readdirSync } = await import('node:fs'), { join } = await import('node:path'), { pathToFileURL } = await import('node:url');
  const { lean } = await import('../fieldkit/server/lean.js'), { STATIC_MOUNTS, ROOT } = await import('../server/static-files.js');
  const Async = Object.getPrototypeOf(async () => {}).constructor;
  const body = (s) => s.replace(/^(?:import|export) (?:[\w$*]+(?:, )?)?(?:\{[^}]*\}|\* as [\w$]+|\*)? ?(?:from ?)?(?:'[^']+'|"[^"]+")?;/gm, '').replace(/^export (default )?/gm, (m, d) => (d ? '_ = ' : '')).replace(/import\.meta/g, '({})');
  let n = 0;
  for (const [, dir] of STATIC_MOUNTS) for (const f of readdirSync(dir, { recursive: true })) if (f.endsWith('.js')) {
    const src = readFileSync(join(dir, f), 'utf8'), sent = lean(src); n++;
    assert.equal(sent.split('\n').length, src.split('\n').length, `${f}: as many lines`);
    assert.doesNotThrow(() => new Async(body(src)), `${f} as written (this test's own reading of it)`); assert.doesNotThrow(() => new Async(body(sent)), `${f} as sent`);
  }
  assert.ok(n > 120, `${n} scripts`);
  const at = pathToFileURL(join(ROOT, 'public/js/shaders.js')).href;
  registerHooks({ resolve: (s, c, next) => next(/^\/(fieldkit|shared)\//.test(s) ? pathToFileURL(ROOT + s).href : s, c), load: (u, c, next) => (u === `${at}?sent` ? { format: 'module', shortCircuit: true, source: lean(readFileSync(new URL(u.split('?')[0]), 'utf8')) } : next(u, c)) });
  globalThis.window ??= globalThis;
  const A = await import(at), B = await import(`${at}?sent`), said = (t) => t.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, (m) => ' ' + m.replace(/[^\n]/g, '')).replace(/[ \t]+/g, ' ').replace(/ ?\n ?/g, '\n').trim();
  let texts = 0; for (const k of Object.keys(A)) if (typeof A[k] === 'string') { assert.equal(said(B[k]), said(A[k]), k); texts++; } else if (typeof A[k] !== 'function') assert.deepEqual(B[k], A[k], k);
  assert.ok(texts > 40, `${texts} shaders`);
});

test('no method of the renderer has the name of one of its fields (a field set in the constructor hides it: called, it threw, and no soldier or vehicle model was ever put in)', async () => {
  const { Renderer } = await import('../public/js/renderer.js'), src = readFileSync(new URL('../public/js/renderer.js', import.meta.url), 'utf8');
  const hidden = Object.getOwnPropertyNames(Renderer.prototype).filter((k) => k !== 'constructor' && new RegExp(`this\\.${k.replace('$', '\\$')}\\s*(\\?\\?|\\|\\|)?=[^=>]`).test(src));
  assert.deepEqual(hidden, []);
});
