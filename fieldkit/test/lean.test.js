// Scripts as they're sent (fieldkit/server/lean.js): their comments gone, everything that runs untouched, every line where it was.
import test from 'node:test';
import assert from 'node:assert/strict';
import { gunzipSync, brotliDecompressSync } from 'node:zlib';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { lean } from '../server/lean.js';
import { createStaticHost } from '../server/static.js';

test('comments and indentation go, strings, templates and regular expressions stay to the byte', () => {
  assert.equal(lean("const a = 1;   // one\n    /* two\n    lines */ const b = '// not one'; /* here */ const c = \"/* nor this */\";\n"), "const a = 1;\n\nconst b = '// not one'; const c = \"/* nor this */\";\n");
  for (const s of ['x = /[/*]\\/\\/"/g.test(y) ? 1 : 2', "s.replace(/\\/\\/.*$/gm, '')", 'a = b / c / d', 'a = (b + c) / 2 / d', 'q = arr[1] / 2', 'if (!/^\\/js\\//.test(u)) go()', 'return /x"/.exec(s)', 'const f = (u) => /`/.test(u)', 'o.in / 2 / 3', 'a = `x // ${b /* in */ + `y /* ${"}"} */`} // z`']) {
    const kept = s.replace(' /* in */', ''); assert.equal(lean(s), kept); assert.equal(lean(s + ' // gone'), kept);
  }
  assert.equal(lean('a = 1\n\n// c\n  b()\n').split('\n').length, 5, 'as many lines as before');
  assert.throws(() => lean('a = `never ends'), /template/); assert.throws(() => lean('/* nor this'), /comment/); assert.throws(() => lean('{ a'), /block/);
});

test('shader text marked glsl loses its comments too, with what is put into it; other templates never', () => {
  const s = 'const A = /* glsl */ `\nfloat a; // one\n  ${on ? `float b; // two` : ""}\n/* three\n*/ void main(){}`, B = `// kept\n  /* too */`;';
  // (a comment at a template's very end is left: what comes after it there may stand in it)
  assert.equal(lean(s), 'const A = `\nfloat a;\n${on ? `float b; // two` : ""}\n\nvoid main(){}`, B = `// kept\n  /* too */`;');
  // the space round what's put in stays, and so does a comment something is put into, to its end (that stretch isn't trimmed)
  assert.equal(lean('/* glsl */ `\n  #define A ${a}  \n  x ${b} y; // c\n// n ${c} m\n  z; /* ${d} */  w;`'), ' `\n#define A ${a}\nx ${b} y; \n// n ${c} m\n  z; /* ${d} */  w;`');
});

test('the static host sends scripts so in production, to every kind of client, and as written in dev', () => {
  const dir = mkdtempSync(join(tmpdir(), 'lean-')), src = `// ${'why '.repeat(400)}\nexport const a = 1;   // one\n${Array.from({ length: 9000 }, (_, i) => `export const v${i} = ${i};`).join('\n')}\n`, bad = '`never ends // on purpose';
  try {
    writeFileSync(join(dir, 'a.js'), src); writeFileSync(join(dir, 'bad.js'), bad); writeFileSync(join(dir, 'a.txt'), '// text\n');
    const get = (host, url, ae) => { const r = {}; host.serve({ method: 'GET', url, headers: { 'accept-encoding': ae } }, { writeHead: (c, h) => { r.h = h; }, end: (b) => { r.b = b; } }, url); return r; };
    const said = [], host = createStaticHost({ mounts: [['/', dir]], log: (m) => said.push(m) }), want = lean(src);
    assert.ok(want.startsWith('\nexport const a = 1;\n'));
    assert.equal(gunzipSync(get(host, '/a.js', 'gzip').b).toString(), want); assert.equal(brotliDecompressSync(get(host, '/a.js', 'br').b).toString(), want);
    const plain = get(host, '/a.js', ''); assert.equal(plain.b.toString(), want); assert.equal(plain.h['Content-Length'], want.length);
    assert.equal(get(host, '/bad.js', '').b.toString(), bad); assert.ok(said.some((m) => /bad\.js sent with its comments/.test(m)));
    assert.equal(get(host, '/a.txt', '').b.toString(), '// text\n');
    assert.equal(get(createStaticHost({ mounts: [['/', dir]], dev: true, log: () => {} }), '/a.js', '').b.toString(), src);
  } finally { rmSync(dir, { recursive: true }); }
});
