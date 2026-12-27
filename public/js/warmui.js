// The interface drawn once before it's needed. On Windows the first text in a font waits for the system to find and load it, and Chrome
// builds a program of its own for each new way of drawing (a blur, a gradient, stroked text) as it first meets it: on a GTX 1080 PC
// joining a match stood still for 0.67 s, over half of it in text, PLAY for 0.4, and in the battle whatever the HUD showed for the
// first time for 0.1-0.4 (its frames with little work of the page's own). So while the title waits for its shaders, copies of the
// real elements are laid out and drawn at 1% (at 0 nothing is), a couple of frames each, then taken away.
const SCREENS = ['lobby', 'deploy', 'hud', 'deathCard', 'scoreboard', 'roundEnd', 'pause'], FRAMES = 2;
const WORDS = 'Abg 0159 · → ’', CSS = `
#uiWarm { position: fixed; inset: 0; opacity: .01; pointer-events: none; overflow: hidden; z-index: 1; contain: strict; }
#uiWarm * { visibility: visible !important; opacity: 1 !important; transition: none !important; animation: none !important; }`;
// what the canvases write in (hud.js drawSheet, drawMinimap, drawBigMap, drawOverlay)
export const CANVAS_FONTS = ['600 10px ui-monospace, Menlo, monospace', '600 11px system-ui, sans-serif', '700 10px system-ui', '700 11px system-ui', '800 10px system-ui', '800 16px system-ui', 'bold 15px system-ui'];

// a copy of an element as it would show with everything in it on: nothing hidden, no empty line, and nothing that acts on the page
// (a copied radio button would take its group's choice, a copied id is found after the real one, which stands before it)
export function copyOf(el, words = WORDS) {
  const c = el.cloneNode(true), all = [c, ...c.querySelectorAll('*')];
  for (const e of all) {
    e.hidden = false; e.removeAttribute('name'); e.removeAttribute('autofocus'); e.removeAttribute('aria-live'); e.removeAttribute('role');
    if (!e.children.length && !e.textContent && /^(DIV|SPAN|B|P|SMALL)$/.test(e.tagName)) e.textContent = words;
  }
  return c;
}
function paint(cv) {
  cv.width = 320; cv.height = 200;
  const ctx = cv.getContext('2d'); if (!ctx) return;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  CANVAS_FONTS.forEach((f, i) => { ctx.font = f; ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.7)'; ctx.strokeText(WORDS, 160, 14 + i * 22); ctx.fillStyle = '#fff'; ctx.fillText(WORDS, 160, 14 + i * 22); });
  ctx.setLineDash([6, 5]); ctx.beginPath(); ctx.arc(60, 60, 24, 0, 7); ctx.stroke(); ctx.setLineDash([]); ctx.beginPath(); ctx.arc(60, 60, 12, 0, 7); ctx.fill();
  ctx.beginPath(); ctx.rect(0, 0, 320, 200); ctx.moveTo(20, 20); ctx.lineTo(300, 30); ctx.lineTo(280, 180); ctx.lineTo(30, 170); ctx.closePath(); ctx.fill('evenodd');
}
// done(ms): it's over, how long its frames took in all. stop(): asked before each screen, true once it's in the way (a match joined)
export function warmUi({ doc = document, frame = requestAnimationFrame, stop = () => false, done = () => {} } = {}) {
  const list = SCREENS.map((id) => doc.getElementById(id)).filter(Boolean);
  if (!list.length || !doc.body) return;
  const box = doc.createElement('div'), style = doc.createElement('style'), t0 = performance.now();
  try { box.inert = true; } catch { /* (an older browser: aria-hidden and no pointer events do) */ }
  box.id = 'uiWarm'; box.setAttribute('aria-hidden', 'true'); style.textContent = CSS;
  doc.head.append(style); doc.body.append(box);
  let i = 0, n = 0;
  const over = () => { box.remove(); style.remove(); done(performance.now() - t0); };
  const next = () => {
    if (n-- > 0) return frame(next);
    if (i >= list.length || stop()) return over();
    try { const c = copyOf(list[i++]); box.replaceChildren(c); const cv = c.querySelector('canvas'); if (cv) paint(cv); } catch { return over(); }
    n = FRAMES; frame(next);
  };
  frame(next);
}
