// The interface's rehearsal behind the title's poster (public/js/warmui.js): copies of the real elements shown a couple of frames each, then
// gone, nothing of them left to act on the page.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const { warmUi, copyOf, CANVAS_FONTS } = await import('../public/js/warmui.js');

// as much of a document as it needs
class El {
  constructor(tag, id = '', kids = [], attrs = {}) { this.tagName = tag.toUpperCase(); this.id = id; this.children = kids; this.attrs = { ...attrs }; this.hidden = true; this.text = ''; }
  get textContent() { return this.text + this.children.map((c) => c.textContent).join(''); } set textContent(t) { this.text = t; this.children = []; }
  setAttribute(k, v) { this.attrs[k] = v; } removeAttribute(k) { delete this.attrs[k]; }
  cloneNode() { const c = new El(this.tagName, this.id, this.children.map((k) => k.cloneNode()), this.attrs); c.text = this.text; c.hidden = this.hidden; return c; }
  querySelectorAll() { return this.children.flatMap((c) => [c, ...c.querySelectorAll('*')]); } querySelector() { return null; }
  append(e) { this.children.push(e); e.parent = this; } replaceChildren(...e) { this.children = e; } remove() { this.parent.children = this.parent.children.filter((c) => c !== this); }
}
const page = () => { const real = { hud: new El('div', 'hud', [new El('div', 'notice'), new El('span')]), deploy: new El('div', 'deploy', [new El('input', 'q', [], { name: 'gfx', autofocus: '' })]) }, head = new El('head'), body = new El('body', '', Object.values(real)); return { real, head, body, getElementById: (id) => real[id] || null, createElement: (t) => new El(t) }; };

test('each screen that\'s there is shown a few frames, one at a time, and nothing is left behind', () => {
  const doc = page(), q = [], shown = []; let over = null;
  warmUi({ doc, frame: (f) => q.push(f), done: (ms) => { over = ms; } });
  for (let i = 0; i < 40 && q.length; i++) { q.shift()(); const b = doc.body.children.find((c) => c.id === 'uiWarm'); shown.push(b?.children[0]?.id || (b ? '-' : 'gone')); }
  assert.deepEqual([...new Set(shown)], ['deploy', 'hud', 'gone'], 'those the page has'); assert.ok(shown.filter((s) => s === 'hud').length >= 2);
  assert.ok(over >= 0); assert.equal(doc.body.children.length, 2); assert.equal(doc.head.children.length, 0, 'its styles too'); assert.equal(doc.real.hud.hidden, true, 'the real ones as they were'); assert.equal(doc.real.hud.children[0].textContent, '');
});
test('in the way of a match it stops at once', () => {
  const doc = page(), q = []; let over = false; warmUi({ doc, frame: (f) => q.push(f), stop: () => true, done: () => { over = true; } }); q.shift()();
  assert.ok(over); assert.equal(doc.body.children.length, 2); assert.equal(q.length, 0);
});
test('a copy shows everything and acts on nothing', () => {
  const doc = page(), c = copyOf(doc.real.deploy), h = copyOf(doc.real.hud);
  assert.equal(c.hidden, false); assert.deepEqual(c.children[0].attrs, {}, 'no name: a copied radio button would take its group\'s choice'); assert.ok(h.children.every((e) => e.textContent && !e.hidden), 'empty lines written in: their font is what costs');
});
test('the canvases\' fonts are those hud.js writes in', () => {
  const used = new Set([...readFileSync(new URL('../public/js/hud.js', import.meta.url), 'utf8').matchAll(/ctx\.font = '([^']+)'/g)].map((m) => m[1].replace(', sans-serif', '')));
  for (const f of used) assert.ok(CANVAS_FONTS.some((c) => c.replace(', sans-serif', '') === f), `${f} is met for the first time in play`);
});
