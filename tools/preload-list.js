// The title page's module graph: every module main.js loads, statically, as the browser would find them
// (public/index.html lists them as <link rel="modulepreload">, so a first visit fetches the whole graph at once
// instead of one import level at a time; test/startup.test.js checks the list against the code).
// node tools/preload-list.js prints the lines; --write puts them into index.html.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const fileOf = (u) => (u.startsWith('/fieldkit/') || u.startsWith('/shared/') ? join(ROOT, u) : join(ROOT, 'public', u));
const IMPORT = /^\s*(?:import|export)\s[^'"]*?\sfrom\s*['"]([^'"]+)['"]|^\s*import\s*['"]([^'"]+)['"]/gm;

// URL path -> import depth from the entry, in the order found (static imports only: a dynamic import() loads later)
export function moduleGraph(entry = '/js/main.js') {
  const seen = new Map();
  const walk = (u, d) => {
    if (seen.has(u) && seen.get(u) <= d) return;
    seen.set(u, d);
    for (const m of readFileSync(fileOf(u), 'utf8').matchAll(IMPORT)) {
      const s = m[1] || m[2];
      walk(s.startsWith('.') ? new URL(s, 'http://x' + u).pathname : s, d + 1);
    }
  };
  walk(entry, 0);
  return seen;
}
// what index.html should preload: everything but the entry (its own <script> tag fetches it), deepest first so the
// leaves the browser would otherwise discover last are asked for first, then by name
export function preloadList(entry = '/js/main.js') {
  return [...moduleGraph(entry)].filter(([u]) => u !== entry).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([u]) => u);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const lines = preloadList().map((u) => `  <link rel="modulepreload" href="${u}">`);
  if (process.argv.includes('--write')) {   // index.html's list replaced in place
    const file = join(ROOT, 'public', 'index.html'), html = readFileSync(file, 'utf8');
    const out = html.replace(/(?:  <link rel="modulepreload" href="[^"]+">\n)+/, lines.join('\n') + '\n');
    if (out === html && !html.includes(lines[0])) throw new Error('no modulepreload block in index.html');
    writeFileSync(file, out);
    console.log(`index.html: ${lines.length} modules`);
  } else console.log(lines.join('\n'));
}
