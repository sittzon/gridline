// A script as it's sent: its comments and indentation left out, nothing else touched. A codebase that explains itself in its comments
// had been sending them to every player (a third of the compressed code of one game). Not a minifier: names, and every line's
// number, stay as they are, so an error a player's browser reports points into the source.
//
// lean(source) -> source. Strings, templates and regular expressions are kept to the byte - but a template marked as shader
// text, with a comment /* glsl */ right before it, loses its GLSL comments too (what's put into it with ${} likewise), which saves
// the driver reading them as well. Throws on a source it can't follow to its end; the static host then sends that one as it is.
const REGEX_AFTER = /^(?:return|typeof|case|in|of|delete|void|throw|new|else|do|instanceof|yield|await)$/, WORD = /[\w$\u0080-\uffff]/;
const newlines = (s, a, b) => { let n = ''; for (let i = s.indexOf('\n', a); i >= 0 && i < b; i = s.indexOf('\n', i + 1)) n += '\n'; return n; };
// A stretch of shader text between two ${}. Space is taken only beside a line's end: at the stretch's own ends it parts what's put
// in from its neighbours. A comment a ${} stands in is left whole: `was` is what the stretch starts inside ('//', '/*' or ''), and
// what the next one does is given back.
function leanGlsl(t, was) {
  let kept = '', i = 0, now = '';
  if (was) { const e = t.indexOf(was === '//' ? '\n' : '*/'); if (e < 0) return [t, was]; i = was === '//' ? e : e + 2; kept = t.slice(0, i); }
  const out = t.slice(i).replace(/\/\*[\s\S]*?(?:\*\/|$)|\/\/[^\n]*/g, (m, at, all) => {
    if (m[1] === '*' ? m.length < 4 || !m.endsWith('*/') : at + m.length === all.length) { now = m.slice(0, 2); return m; }
    return newlines(m, 0, m.length) || (m[1] === '*' ? ' ' : '');
  });
  return [kept + (now ? out : out.replace(/[ \t]+(?=\n)/g, '').replace(/\n[ \t]+/g, '\n')), now];
}

export function lean(s) {
  const n = s.length, out = [], open = [];   // open: what each { is closed by - a block, or a template's ${ ('text', or for shader text { was: the comment it stands in })
  let i = 0, from = 0, prev = '', word = '', glsl = false;   // prev: the last character that wasn't space or comment; word: the word it ends, if one
  const put = (to) => { if (to > from) out.push(s.slice(from, to)); };
  const end = (to) => { while (to > from && (s[to - 1] === ' ' || s[to - 1] === '\t' || s[to - 1] === '\r')) to--; return to; };   // (the space before it left out)
  const fail = (what, at) => { throw new Error(`lean: ${what} never ends (line ${s.slice(0, at).split('\n').length})`); };
  // a template's text from i on, up to its end or its next ${
  const text = (start, shader) => {
    let j = start;
    while (j < n && s[j] !== '`' && !(s[j] === '$' && s[j + 1] === '{')) j += s[j] === '\\' ? 2 : 1;
    if (j >= n) fail('a template', start);
    let inside = '';
    if (shader) { const [t, now] = leanGlsl(s.slice(start, j), shader.was); put(start); out.push(t); from = j; inside = now; }
    if (s[j] === '`') { i = j + 1; prev = '`'; } else { i = j + 2; open.push(shader ? { was: inside } : 'text'); prev = '{'; }
    word = '';
  };
  while (i < n) {
    const c = s[i];
    if (c === '\n') {   // (the next line's indentation)
      let j = i + 1; while (s[j] === ' ' || s[j] === '\t') j++;
      put(end(i)); out.push('\n'); i = from = j; continue;
    }
    if (c === ' ' || c === '\t' || c === '\r') { i++; continue; }
    if (c === '/' && s[i + 1] === '/') { put(end(i)); i = s.indexOf('\n', i); if (i < 0) i = n; from = i; continue; }
    if (c === '/' && s[i + 1] === '*') {
      const e = s.indexOf('*/', i + 2); if (e < 0) fail('a comment', i);
      const lines = newlines(s, i, e); put(end(i)); out.push(lines || ' '); if (/^\/\*\s*glsl\s*\*\/$/.test(s.slice(i, e + 2))) glsl = true;
      i = e + 2; while (s[i] === ' ' || s[i] === '\t') i++;
      from = i; continue;
    }
    if (c === '`') { const shader = glsl || typeof open.at(-1) === 'object'; glsl = false; text(i + 1, shader ? { was: '' } : null); continue; }
    glsl = false;
    if (c === "'" || c === '"') {
      let j = i + 1; while (j < n && s[j] !== c && s[j] !== '\n') j += s[j] === '\\' ? 2 : 1;
      if (s[j] !== c) fail('a string', i);
      i = j + 1; prev = c; word = ''; continue;
    }
    if (c === '/' && (!prev || (word ? REGEX_AFTER.test(word) : !/[)\]}'"`/]/.test(prev)))) {
      let j = i + 1, set = false;
      while (j < n && s[j] !== '\n' && (set || s[j] !== '/')) { if (s[j] === '\\') j++; else if (s[j] === '[') set = true; else if (s[j] === ']') set = false; j++; }
      if (s[j] !== '/') fail('a regular expression', i);
      j++; while (j < n && WORD.test(s[j])) j++;
      i = j; prev = '/'; word = ''; continue;
    }
    if (WORD.test(c)) { let j = i + 1; while (j < n && WORD.test(s[j])) j++; word = prev === '.' ? '.' : s.slice(i, j); i = j; prev = s[j - 1]; continue; }   // (after a dot: a property, whatever it's called)
    if (c === '{') open.push('');
    else if (c === '}') { const was = open.pop(); if (was) { prev = c; text(i + 1, typeof was === 'object' ? was : null); continue; } }
    prev = c; word = ''; i++;
  }
  if (open.length) fail('a block', n - 1);
  put(n);
  return out.join('');
}
