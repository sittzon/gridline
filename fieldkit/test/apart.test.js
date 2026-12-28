// A page's own tool served apart (server/static.js `apart`): what the entries import and nothing more, under the build's own address,
// neither in the page's import map nor in the service worker's files.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { createStaticHost } from '../server/static.js';

const FILES = {
  'public/index.html': '<!doctype html><html><head><script type="module" src="/js/main.js"></script></head><body></body></html>',
  'public/js/main.js': "import { a } from '/lib/a.js';\nconsole.log(a);\n",
  'lib/a.js': 'export const a = 1;\n',
  'tools/ed/page.js': "import { a } from '/lib/a.js';\nimport { b } from './b.js';\nconsole.log(a, b);   // import { no } from './secret.js'\n",
  'tools/ed/b.js': 'export const b = 2;\n',
  'tools/ed/worker.js': "import {\n  a,\n} from '../../lib/a.js';\nimport { game } from '../../server/game.js';\nexport { b } from './b.js';\npostMessage([a, game]);\n",
  'tools/ed/ed.css': 'body { color: red; }\n',
  'tools/ed/secret.js': 'export const no = 1;\n',
  'server/game.js': "import './rules.js';\nexport const game = 1;\n",
  'server/rules.js': 'export {};\n',
  'server/index.js': "import 'node:http';\n",
};
function site(files, opts = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'apart-')), logs = [];
  for (const [f, text] of Object.entries(files)) { mkdirSync(dirname(join(dir, f)), { recursive: true }); writeFileSync(join(dir, f), text); }
  const host = createStaticHost({
    mounts: [['/lib/', join(dir, 'lib')], ['/', join(dir, 'public')]], log: (m) => logs.push(m),
    sw: { name: 'toy' },
    apart: { entries: ['/tools/ed/page.js', '/tools/ed/worker.js', '/tools/ed/ed.css'], roots: [['/tools/', join(dir, 'tools')], ['/server/', join(dir, 'server')]] },
    ...opts,
  });
  const get = (url) => {
    let out = { status: 0, headers: {}, body: '' };
    host.serve({ method: 'GET', url, headers: {} }, { writeHead(status, headers) { out.status = status; out.headers = headers; }, write(b) { out.body += b; }, end(b) { if (b) out.body += b; } }, url.split('?')[0]);
    return out;
  };
  return { host, get, logs, dir, close: () => rmSync(dir, { recursive: true, force: true }) };
}

test('served apart: the entries and what they import, under this build’s address alone', () => {
  const s = site(FILES);
  try {
    const page = s.get('/').body, build = /name="build" content="([^"]+)"/.exec(page)?.[1];
    assert.ok(build, 'the page says which build it is');
    for (const f of ['tools/ed/page.js', 'tools/ed/b.js', 'tools/ed/worker.js', 'tools/ed/ed.css', 'lib/a.js', 'server/game.js', 'server/rules.js']) {
      const r = s.get(`/@${build}/${f}`);
      assert.equal(r.status, 200, f);
      assert.match(r.headers['Cache-Control'], /immutable/, f);
    }
    for (const f of [`/@${build}/tools/ed/secret.js`, `/@${build}/server/index.js`, `/@${build}/tools/ed/../../server/index.js`, `/@${build}/server/..%2Fserver/index.js`, '/@dev/tools/ed/page.js', '/@0000000000/tools/ed/page.js', '/tools/ed/page.js', '/server/game.js', `/@${build}/`]) assert.equal(s.get(f).status, 404, f);
    assert.ok(!/tools\/ed|server\/game/.test(page), 'not in the page’s import map');
  } finally { s.close(); }
});

test('served apart: a change in one of its files is another build', () => {
  const one = site(FILES), two = site({ ...FILES, 'server/rules.js': 'export const more = 1;\n' });
  try { assert.notEqual(one.host.build, two.host.build); } finally { one.close(); two.close(); }
});

test('served apart: something no browser has is left out, and says so', () => {
  const s = site({ ...FILES, 'server/rules.js': "import { readFileSync } from 'node:fs';\n" });
  try {
    assert.ok(s.logs.some((l) => /rules\.js imports node:fs/.test(l)), s.logs.join('\n'));
    assert.equal(s.get('/').status, 200, 'the page itself is served all the same');
  } finally { s.close(); }
});

test('served apart, in dev: as it is on disk now, one imported since the start too', () => {
  const s = site(FILES, { dev: true });
  try {
    assert.equal(s.get('/@dev/tools/ed/page.js').status, 200);
    assert.equal(s.get('/@dev/tools/ed/new.js').status, 404);
    writeFileSync(join(s.dir, 'tools/ed/new.js'), 'export {};\n');
    writeFileSync(join(s.dir, 'tools/ed/b.js'), "import './new.js';\nexport const b = 3;\n");
    assert.equal(s.get('/@dev/tools/ed/new.js').status, 200);
  } finally { s.close(); }
});
