#!/usr/bin/env node
// A code index, so a symbol or a part of a big file can be found without reading the file: every top-level function,
// class (and its methods), constant and the methods of top-level object literals in the checkout's JS and Python,
// with the line it's on, and each file's own sections (`// ---- name ----` markers).
//
//   node tools/code-index.js                   writes .code-index/code-map.md (each file: lines, what its header says, the
//                                              sections of the big ones) and .code-index/symbols.tsv (all gitignored)
//   node tools/code-index.js find <name>       where a symbol is defined: an exact name, `Class.method`, `.method`
//                                              (any owner), or /regexp/; nothing exact - names containing it
//   node tools/code-index.js outline <file> [filter]   a file's sections and symbols with their lines, to read only
//                                              the part wanted (Read with offset / limit)
//
// find and outline build the index again first when any file is newer than it (~0.5 s), so line numbers hold.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, statSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = join(ROOT, '.code-index');
const SYMBOLS = join(OUT_DIR, 'symbols.tsv');
const SECTIONS = join(OUT_DIR, 'sections.tsv');
const MAP = join(OUT_DIR, 'code-map.md');
const SOURCE = /\.(js|cjs|mjs|py)$/;
const SKIP = /^(node_modules|public\/models|public\/textures|tools\/quality-baseline\/|.*\.min\.js$)/;
const BIG = 600;   // files at least this long list their sections in the map

function files() {
  const out = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 26 });
  return [...new Set(out.split('\n'))].filter(f => SOURCE.test(f) && !SKIP.test(f) && existsSync(join(ROOT, f))).sort();
}

const NOT_NAME = new Set(['if', 'for', 'while', 'switch', 'catch', 'return', 'function', 'else', 'do', 'with', 'typeof', 'new', 'await', 'super']);

function scanJs(text) {
  const syms = [], secs = [];
  const lines = text.split('\n');
  let owner = null;   // a top-level class or object literal whose 2-space-indented members are its methods
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i], n = i + 1;
    let m;
    if (owner && /^[}\]]/.test(l)) owner = null;
    if ((m = /^\/\/\s?(?:-{3,}|={3,})\s*(.*?)\s*(?:-{3,}|={3,})?\s*$/.exec(l))) {
      const title = m[1].replace(/[-=]+$/, '').trim();
      if (title) secs.push([n, title.slice(0, 110)]);
      continue;
    }
    if ((m = /^(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s*\*?\s*(\w+)/.exec(l))) { syms.push([m[1], 'fn', n]); continue; }
    if ((m = /^(?:export\s+)?(?:default\s+)?class\s+(\w+)/.exec(l))) { syms.push([m[1], 'class', n]); owner = l.trimEnd().endsWith('}') ? null : m[1]; continue; }
    if ((m = /^(?:export\s+)?(?:const|let|var)\s+(\w+)\s*=\s*(.*)$/.exec(l))) {
      const rhs = m[2];
      const kind = /^(?:async\s+)?(?:function\b|\(?[\w,\s{}[\]=.]*\)?\s*=>)/.test(rhs) ? 'fn' : 'const';
      syms.push([m[1], kind, n]);
      owner = /[{[]\s*(\/\/.*)?$/.test(rhs) && !/^\[/.test(rhs) ? m[1] : null;
      continue;
    }
    if ((m = /^window\.(\w+)\s*=\s*\{/.exec(l))) { syms.push([m[1], 'const', n]); owner = m[1]; continue; }
    if ((m = /^(?:window\.)?BF\.(\w+)\s*=(?!=)/.exec(l))) { syms.push(['BF.' + m[1], 'hook', n]); continue; }
    if (owner) {
      if ((m = /^ {2}(?:static\s+)?(?:async\s+)?(?:get\s+|set\s+)?\*?(#?\w+)\s*\([^)]*\)?\s*\{/.exec(l)) && !NOT_NAME.has(m[1])) { syms.push([owner + '.' + m[1], 'method', n]); continue; }
      if ((m = /^ {2}(\w+)\s*:\s*(?:async\s+)?(?:function\b|\(?[\w,\s{}=]*\)?\s*=>)/.exec(l))) { syms.push([owner + '.' + m[1], 'method', n]); continue; }
    }
  }
  return { syms, secs };
}

function scanPy(text) {
  const syms = [], secs = [];
  const lines = text.split('\n');
  let cls = null;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i], n = i + 1;
    let m;
    if (/^\S/.test(l) && !/^(#|@|\)|\])/.test(l)) cls = null;
    if ((m = /^#\s?(?:-{3,}|={3,})\s*(.+?)\s*$/.exec(l))) { secs.push([n, m[1].slice(0, 110)]); continue; }
    if ((m = /^(?:async\s+)?def\s+(\w+)/.exec(l))) { syms.push([m[1], 'fn', n]); continue; }
    if ((m = /^class\s+(\w+)/.exec(l))) { syms.push([m[1], 'class', n]); cls = m[1]; continue; }
    if (cls && (m = /^ {4}(?:async\s+)?def\s+(\w+)/.exec(l))) { syms.push([cls + '.' + m[1], 'method', n]); continue; }
    if ((m = /^([A-Z_][A-Z0-9_]*)\s*(?::[^=]*)?=(?!=)/.exec(l))) syms.push([m[1], 'const', n]);
  }
  return { syms, secs };
}

// The file's own header comment, as one line.
function header(text, py) {
  const out = [];
  for (const l of text.split('\n').slice(0, 12)) {
    if (py && /^(#!|"""|''')/.test(l) && !out.length) { const t = l.replace(/^(#!.*|"""|''')/, '').replace(/("""|''')$/, '').trim(); if (t) out.push(t); continue; }
    const m = py ? /^#\s?(.*)$/.exec(l) : /^(?:\/\/|\s*\*|\/\*\*?)\s?(.*?)(?:\*\/)?$/.exec(l);
    if (!m) { if (out.length || !/^\s*$|^#!|^'use strict'/.test(l)) break; continue; }
    if (/^#!/.test(l)) continue;
    out.push(m[1].trim());
  }
  let s = out.join(' ').replace(/\s+/g, ' ').trim();
  const stop = s.search(/(?<=[a-z0-9)`'"]\.)\s|(?<=:)\s(?=[a-z]+\(|`)/i);
  if (stop > 30) s = s.slice(0, stop);
  return s.length > 180 ? s.slice(0, 177).replace(/\s\S*$/, '') + '...' : s;
}

function build() {
  const list = files();
  const sym = ['name\tkind\tfile:line'], sec = ['file:line\tsection'];
  const groups = new Map();
  for (const f of list) {
    const text = readFileSync(join(ROOT, f), 'utf8');
    const py = f.endsWith('.py');
    const { syms, secs } = py ? scanPy(text) : scanJs(text);
    for (const [name, kind, n] of syms) sym.push(`${name}\t${kind}\t${f}:${n}`);
    for (const [n, t] of secs) sec.push(`${f}:${n}\t${t}`);
    const dir = f.includes('/') ? f.slice(0, f.lastIndexOf('/')) : '.';
    if (!groups.has(dir)) groups.set(dir, []);
    groups.get(dir).push({ f, lines: text.split('\n').length, head: header(text, py), secs });
  }
  mkdirSync(OUT_DIR, { recursive: true });
  writeFileSync(SYMBOLS, sym.join('\n') + '\n');
  writeFileSync(SECTIONS, sec.join('\n') + '\n');

  const md = ['# Code map', '',
    'Generated by `node tools/code-index.js` (`npm run index`): every source file with its length and what its header says,',
    `and the sections of files over ${BIG} lines. Find a symbol with \`npm run index -- find <name>\`; list a file's sections`,
    'and symbols with line numbers with `npm run index -- outline <file>`, then read just that part.', ''];
  const tests = [];
  for (const [dir, fs] of [...groups].sort((a, b) => a[0].localeCompare(b[0]))) {
    if (/^(test|fieldkit\/test)$/.test(dir)) { tests.push(...fs.map(x => x.f.slice(dir.length + 1).replace(/\.test\.js$/, ''))); continue; }
    md.push(`## ${dir}/`, '');
    for (const x of fs) {
      md.push(`- \`${x.f.slice(dir === '.' ? 0 : dir.length + 1)}\` (${x.lines})${x.head ? ' ' + x.head : ''}`);
      if (x.lines >= BIG && x.secs.length) md.push(...x.secs.map(([n, t]) => `  - ${n}: ${t}`));
    }
    md.push('');
  }
  md.push('## Tests', '', `\`test/\` and \`fieldkit/test/\`, \`<name>.test.js\`: ${tests.join(', ')}.`, '');
  writeFileSync(MAP, md.join('\n'));
  return list;
}

function stale() {
  if (!existsSync(SYMBOLS)) return true;
  const t = statSync(SYMBOLS).mtimeMs;
  return files().some(f => statSync(join(ROOT, f)).mtimeMs > t);
}

function readTsv(path) {
  return readFileSync(path, 'utf8').trim().split('\n').slice(1).map(l => l.split('\t'));
}

const [cmd, arg, filter] = process.argv.slice(2);
if (!cmd || cmd === 'build') {
  const n = build().length;
  console.log(`indexed ${n} files: .code-index/code-map.md, symbols.tsv, sections.tsv`);
} else if (cmd === 'find' && arg) {
  if (stale()) build();
  const rows = readTsv(SYMBOLS);
  let hit;
  if (/^\/.*\/[a-z]*$/.test(arg)) {
    const re = new RegExp(arg.slice(1, arg.lastIndexOf('/')), arg.slice(arg.lastIndexOf('/') + 1));
    hit = rows.filter(r => re.test(r[0]));
  } else if (arg.startsWith('.')) {
    hit = rows.filter(r => r[0].endsWith(arg));
  } else {
    hit = rows.filter(r => r[0] === arg || r[0].endsWith('.' + arg));
    if (!hit.length) hit = rows.filter(r => r[0].toLowerCase().includes(arg.toLowerCase()));
  }
  for (const r of hit.slice(0, 60)) console.log(`${r[2]}\t${r[1]}\t${r[0]}`);
  if (hit.length > 60) console.log(`... ${hit.length - 60} more`);
  if (!hit.length) { console.log('not found'); process.exitCode = 1; }
} else if (cmd === 'outline' && arg) {
  if (stale()) build();
  const file = arg.replace(/^\.\//, '');
  const re = filter ? new RegExp(filter, 'i') : null;
  const at = r => +r.slice(r.lastIndexOf(':') + 1);
  const items = [
    ...readTsv(SECTIONS).filter(r => r[0].startsWith(file + ':')).map(r => [at(r[0]), `== ${r[1]}`]),
    ...readTsv(SYMBOLS).filter(r => r[2].startsWith(file + ':')).map(r => [at(r[2]), `   ${r[1].padEnd(6)} ${r[0]}`]),
  ].filter(x => !re || x[1].startsWith('==') || re.test(x[1])).sort((a, b) => a[0] - b[0]);
  if (!items.length) { console.log('nothing indexed for ' + file); process.exitCode = 1; }
  for (const [n, s] of items) console.log(`${String(n).padStart(6)} ${s}`);
} else {
  console.log('usage: node tools/code-index.js [build | find <name|.method|/re/> | outline <file> [filter]]');
  process.exitCode = 1;
}
