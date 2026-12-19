// The interface's sounds wired to its controls (docs/polish-plan.md 4c; the sounds are Audio.ui in audio.js): a hover
// over a control under a mouse, the pad's focus or the game's own pointer; a press, a tab, a step back, a refusal; the
// deploy. One listener each on the document, so a control added later needs nothing: a real <button>, <select> or
// <summary> sounds by itself. data-ui="back" | "deploy" | "tab" | "none" on a control picks its sound by hand.
const CONTROL = 'button, summary, select, [role="option"], input[type="checkbox"], input[type="range"]';
const BACK = /(^|[A-Z_-])(back|close|cancel|resume|decline|leave|no)([A-Z_-]|$)/i;
const DEPLOY = new Set(['deployBtn', 'lobbyJoin', 'play']);

// which sound a control makes when pressed
export function kindOf(el) {
  const by = el.dataset?.ui;
  if (by) return by;
  if (el.disabled || el.getAttribute('aria-disabled') === 'true') return 'error';
  if (el.closest('.tabs')) return 'tab';
  if (DEPLOY.has(el.id)) return 'deploy';
  if (BACK.test(el.id || '')) return 'back';
  return 'press';
}

export function wireUiSounds(audio, { quiet = () => false } = {}) {
  const play = (k) => { if (k !== 'none' && !quiet()) audio.ui?.(k); };
  let over = null;
  const hover = (el) => { if (el && el !== over) { over = el; if (!el.disabled) play('hover'); } };
  document.addEventListener('pointerover', (e) => {
    if (e.pointerType !== 'mouse') return;   // (a finger has no hover: its press is enough)
    const el = e.target.closest?.(CONTROL);
    if (!el) { over = null; return; }
    if (el.closest('#touch, #hud')) return;
    hover(el);
  }, true);
  document.addEventListener('click', (e) => {
    const el = e.target.closest?.(CONTROL);
    if (!el || el.tagName === 'SELECT' || el.closest('#touch')) return;
    play(kindOf(el));
  }, true);
  document.addEventListener('change', (e) => { if (e.target.matches?.('select, input[type="checkbox"]')) play('press'); }, true);
  return { hover, play };
}
