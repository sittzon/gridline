// HTML menus worked without the real pointer: by gamepad (PadMenu) or by the captured mouse (VirtualCursor). Both
// drive the page's own buttons, selects, sliders and inputs, so a new menu control needs no wiring.
import { clamp } from '../core/math.js';

// A highlight (`focusClass`) moves through a menu's controls in page order: up/down the next or previous one
// (scrolled into view), left/right nudge a slider, cycle a select or move along a `.tabs` bar, A presses / toggles /
// opens (a text input takes the keyboard), B calls onBack (or folds an open <details>), LB/RB switch tabs.
// Call update(root, first) once a frame with the open menu's root (null when none is open).
export class PadMenu {
  constructor(input, { focusClass = 'pfocus', onBack = null, onFocus = null } = {}) { this.input = input; this.focusClass = focusClass; this.onBack = onBack; this.onFocus = onFocus; this.focus = null; }
  setFocus(el) {
    if (this.focus === el) return;
    if (this.focus) this.focus.classList.remove(this.focusClass);
    this.focus = el;
    if (el) { el.classList.add(this.focusClass); el.scrollIntoView({ block: 'nearest' }); this.onFocus?.(el); }
  }
  update(root, first) {
    const input = this.input;
    if (!root) { if (this.focus) { this.focus.classList.remove(this.focusClass); this.focus = null; } return; }
    const shown = (el) => {   // really on screen: not display:none, not folded away inside a closed <details>
      if (el.disabled || !el.getClientRects().length || el.closest('[hidden]')) return false;
      const d = el.closest('details');
      return !d || d.open || (el.tagName === 'SUMMARY' && el.parentElement === d);
    };
    const items = [...root.querySelectorAll('button, summary, select, input, a[href]')].filter(shown);
    if (!items.length) return;
    if (!this.focus || !items.includes(this.focus)) this.setFocus(items.includes(first) ? first : items[0]);
    const k = items.indexOf(this.focus), el = this.focus;
    if (input.consume('PadDown')) this.setFocus(items[Math.min(items.length - 1, k + 1)]);
    if (input.consume('PadUp')) this.setFocus(items[Math.max(0, k - 1)]);
    const lr = input.consume('PadRight') ? 1 : input.consume('PadLeft') ? -1 : 0;
    if (lr) {
      if (el.type === 'range') {
        const min = Number(el.min || 0), max = Number(el.max || 100), step = Number(el.step) || 1, inc = Math.max(step, Math.round((max - min) / 20 / step) * step);
        el.value = clamp(Number(el.value) + lr * inc, min, max);
        el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true }));
      } else if (el.tagName === 'SELECT') {
        el.selectedIndex = (el.selectedIndex + lr + el.options.length) % el.options.length;
        el.dispatchEvent(new Event('change', { bubbles: true }));
      } else if (el.parentElement?.classList.contains('tabs')) {
        const tabs = [...el.parentElement.querySelectorAll('button')], t = tabs[(tabs.indexOf(el) + lr + tabs.length) % tabs.length];
        t.click(); this.setFocus(t);
      }
    }
    const tabsBar = root.querySelector('.tabs');
    if (tabsBar) {
      const bump = input.consume('PadRB') ? 1 : input.consume('PadLB') ? -1 : 0;
      if (bump) { const tabs = [...tabsBar.querySelectorAll('button')], cur = tabs.findIndex((t) => t.classList.contains('on')); tabs[(cur + bump + tabs.length) % tabs.length].click(); }
    }
    if (input.consume('PadA')) {
      if (el.tagName === 'SELECT') { el.selectedIndex = (el.selectedIndex + 1) % el.options.length; el.dispatchEvent(new Event('change', { bubbles: true })); }
      else if (el.tagName === 'INPUT' && el.type !== 'checkbox' && el.type !== 'range') el.focus();   // text: the keyboard takes it
      else el.click();
    }
    if (input.consume('PadB')) {
      if (this.onBack?.(root)) return;
      const d = root.querySelector('details[open]'); if (d) { d.open = false; this.setFocus(d.querySelector('summary')); }
    }
  }
}

// The game's own pointer while the mouse stays captured (InputDevices.startCursor): an element (`id`) that follows
// it, `hoverClass` on the control under it, clicks, slider drags, select cycling and wheel scrolling. A click on a
// canvas is passed on as a pointerdown (a map to click on). Install it as the input's onCursor.
export class VirtualCursor {
  constructor({ id = 'vcursor', hoverClass = 'vhover', onHover = null } = {}) {
    const el = this.el = document.createElement('div'); el.id = id; el.hidden = true; document.body.appendChild(el);
    this.hoverClass = hoverClass; this.onHover = onHover; this.hover = null; this.drag = null;
    this.handle = this.handle.bind(this);
  }
  static scrollableAt(el) {
    for (let e = el; e && e !== document.body; e = e.parentElement) { const st = getComputedStyle(e); if (/(auto|scroll)/.test(st.overflowY) && e.scrollHeight > e.clientHeight) return e; }
    return null;
  }
  static setRange(el, x) {
    const r = el.getBoundingClientRect(), t = clamp((x - r.left) / Math.max(1, r.width), 0, 1);
    const min = Number(el.min || 0), max = Number(el.max || 100), step = Number(el.step || 1);
    const v = Math.round((min + (max - min) * t) / step) * step;
    if (String(v) !== el.value) { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); }
  }
  handle(kind, x, y, arg) {
    const vcur = this.el;
    if (kind === 'start') { vcur.hidden = false; vcur.style.transform = `translate(${x}px, ${y}px)`; return; }
    if (kind === 'stop') { vcur.hidden = true; if (this.hover) this.hover.classList.remove(this.hoverClass); this.hover = null; this.drag = null; return; }
    vcur.style.transform = `translate(${x}px, ${y}px)`;
    const el = document.elementFromPoint(x, y);
    if (kind === 'move') {
      if (this.drag) { VirtualCursor.setRange(this.drag, x); return; }
      const h = el && el.closest('button, summary, select, label, input');
      if (h !== this.hover) { if (this.hover) this.hover.classList.remove(this.hoverClass); this.hover = h; if (h) { h.classList.add(this.hoverClass); this.onHover?.(h); } }
    } else if (kind === 'down' && arg === 0 && el) {
      if (el instanceof HTMLCanvasElement) { el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: x, clientY: y, button: 0 })); return; }
      if (el instanceof HTMLInputElement && el.type === 'range') { this.drag = el; VirtualCursor.setRange(el, x); return; }
      const sel = el.closest('select');
      if (sel) { sel.selectedIndex = (sel.selectedIndex + 1) % sel.options.length; sel.dispatchEvent(new Event('change', { bubbles: true })); return; }
      const target = el.closest('button, summary, label, input, a') || el;
      target.click();
    } else if (kind === 'up' && this.drag) {
      this.drag.dispatchEvent(new Event('change', { bubbles: true })); this.drag = null;
    } else if (kind === 'wheel') {
      const sc = VirtualCursor.scrollableAt(el); if (sc) sc.scrollTop += arg;
    }
  }
}
