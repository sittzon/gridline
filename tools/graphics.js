// The game's graphics settings (Settings > Graphics and Post effects, as in the pause menu) in a panel of their own, for
// the pages that draw over the game's client: the level editor and the model lab. The controls are the game's own
// (#settings in public/index.html, taken out of the title menu the tools hide), so they do and save what they do in
// play (gl.auto.*, gl.post.*, ...: kept per address, so a tool's choices aren't the game's). Left out: the benchmark
// (it needs the battle the tools don't play), what only shows in a match or on the title (the tilt-shift; rain on the
// lens and the fringing on hits want a living player), and the controls and audio settings.
const GAME_ONLY = '#deploySoldier, #lineupOpt, #fullscreen, .benchRow, #benchNote, #fxMini, #fxLens, #fxAberr';

// button: opens and closes the panel, and carries the class `on` while it's open. leaveOut: more controls (a selector)
// that change nothing in this tool. Call before the tool's own key
// handler is added: Esc closes the panel before it reaches the tool.
export function graphicsPanel(button, leaveOut = '') {
  const settings = document.querySelector('#settings'), panel = document.createElement('aside');
  panel.id = 'tool-gfx'; panel.className = 'reg'; panel.hidden = true; panel.setAttribute('aria-label', 'Graphics settings');
  const close = document.createElement('button');
  close.type = 'button'; close.className = 'close'; close.textContent = '×'; close.title = 'Close (Esc)'; close.setAttribute('aria-label', 'Close');
  panel.append(close, settings);
  document.body.append(panel);
  for (const el of settings.querySelectorAll(leaveOut ? `${GAME_ONLY}, ${leaveOut}` : GAME_ONLY)) (el.closest('label') || el).classList.add('gfx-off');
  let past = false;   // (from the Controls heading on: not graphics)
  for (const el of settings.children) {
    if (el.matches('.sect') && el.textContent.trim() === 'Controls') past = true;
    if (past) el.classList.add('gfx-off');
  }
  const show = (on) => {
    panel.hidden = !on; button.classList.toggle('on', on); button.setAttribute('aria-expanded', String(on));
    settings.open = on;   // (open: the game keeps what Auto chose up to date in it, and offers 40 fps where it fits)
  };
  show(false);
  button.addEventListener('click', () => { button.blur(); show(panel.hidden); });
  close.addEventListener('click', () => show(false));
  // a control let go of once it's set, so the next key is the tool's again
  panel.addEventListener('change', (e) => e.target.blur());
  addEventListener('keydown', (e) => {
    if (e.code !== 'Escape' || panel.hidden || e.target.closest?.('input, select, textarea')) return;
    e.stopImmediatePropagation(); show(false);
  }, true);
  return panel;
}
