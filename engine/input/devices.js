// Keyboard, mouse (pointer lock), gamepad and touch, read the same way by any game. A game subclasses InputDevices,
// adds its bindings in the hooks and turns the raw state into its own input frame.
//
// State the game reads:
//   keys      codes held (KeyboardEvent.code)        pressed   codes that went down this frame (consume(code))
//   mouse     { l, r } buttons held                   locked    pointer lock is on (desktop)
//   yaw/pitch the look angles (addLook, mouse and right stick and touch drag feed them); lookDX/DY this frame's look
//   device    'kbm' | 'pad': what the player is using now (onDevice fires on a change); padStyle 'xbox' | 'ps'
//   cursor    { x, y } while a game-drawn pointer is up (startCursor): the captured mouse moves it, not the view
//   touch     { move, look, mx, mz, sprint }: the virtual stick (left part of the screen) and look drag
//   gp        { mx, mz, buttons }: the left stick this poll (buttons: for the game to fill in its padGame hook)
//
// A subclass overrides these methods for its bindings (they do nothing here):
//   keyDown(e)               a key went down (after keys/pressed are updated)
//   buttonDown(e)            a mouse button went down while locked, after mouse.l / mouse.r are set
//   wheel(deltaY)            wheel while locked and no cursor is up
//   unlocked()               pointer lock went (before onLockChange)
//   padGame(g, b, edge, dt)  each poll with a pad, unless blockGame: the game's pad bindings (b(i) held, edge(i) just
//                            pressed), after the sticks have been read
//   padGone()                each poll without a pad
// and the game may set these callbacks:
//   onLockChange(locked)     pointer lock came on or went
//   onCursor(kind, x, y, a)  the game-drawn pointer: 'start' | 'stop' | 'move' | 'down' | 'up' | 'wheel'
//   onDevice(device)         kbm <-> pad
//   lockBlocked()            true: a click on the canvas does not capture the mouse (a map to click on, say)
import { clamp } from '../core/math.js';

// Gamepad button names (W3C standard mapping), per layout: Xbox-style or PlayStation
export const PAD = {
  xbox: ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'View', 'Menu', 'LS', 'RS', '↑', '↓', '←', '→'],
  ps: ['✕', '○', '□', '△', 'L1', 'R1', 'L2', 'R2', 'Create', 'Options', 'L3', 'R3', '↑', '↓', '←', '→'],
};

// keys a focused menu control uses for itself
const NAV_KEYS = new Set(['Tab', 'Space', 'Enter', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);

export class InputDevices {
  // canvas: what pointer lock captures. Options:
  //   padForKey   { keyCap: pad button index }: hints show the pad button doing what the key does while a pad is used
  //   sensKey / invertKey   localStorage keys for mouse sensitivity and invert-Y
  //   preventKeys codes whose browser default is suppressed (Tab, Space, ...)
  //   mouseLook   radians per pixel at sensitivity 1;  padLook  radians per second at full stick
  //   touchLook   radians per pixel of a touch drag;   touchStick   stick radius in px;  touchMoveFrac  left share of the screen for the stick
  //   pitchLimit  the look's vertical clamp (radians)
  //   adsLook     { mouse, pad, touch }: how much aiming (adsAmount 0..1) slows each kind of look
//   pointerLock false: a plain pointer (a top-down or menu-driven game): buttons and the wheel work without capture,
//               and `pointer` { x, y } follows the mouse in client pixels instead of turning the look
  constructor(canvas, {
    padForKey = {}, sensKey = 'engine.sens', invertKey = 'engine.invert', preventKeys = ['Tab', 'Space', 'ArrowUp', 'ArrowDown'],
    mouseLook = 0.0022, padLook = 3.2, touchLook = 0.0055, touchStick = 55, touchMoveFrac = 0.42, pitchLimit = 1.45,
    adsLook = { mouse: 0.45, pad: 0.5, touch: 0.5 }, pointerLock = true,
  } = {}) {
    this.canvas = canvas;
    this.padForKey = padForKey;
    this.opt = { mouseLook, padLook, touchLook, touchStick, touchMoveFrac, pitchLimit, adsLook, pointerLock };
    this.pointer = { x: 0, y: 0 };
    this.keys = new Set();
    this.mouse = { l: false, r: false };
    this.yaw = 0; this.pitch = 0;
    this.lookDX = 0; this.lookDY = 0;
    let sens = null, inv = null;
    try { sens = localStorage.getItem(sensKey); inv = localStorage.getItem(invertKey); } catch { /* no storage */ }
    this.sens = Number(sens || 1);
    this.invertY = inv === '1';
    this.locked = !pointerLock;   // without pointer lock there's no capture to wait for: input counts at once
    this.enabled = false;
    this.adsAmount = 0;
    this.pressed = new Set();
    this.isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
    this.touch = { move: null, look: null, mx: 0, mz: 0, sprint: false };
    this.unlockedAt = 0;
    this.gp = { mx: 0, mz: 0, buttons: 0 };
    this.device = 'kbm'; this.padStyle = 'xbox'; this.gpPrev = [];
    const toKbm = () => { if (this.device !== 'kbm') { this.device = 'kbm'; this.onDevice?.(this.device); } };
    addEventListener('keydown', toKbm); addEventListener('mousedown', toKbm);
    addEventListener('mousemove', (e) => { if (Math.abs(e.movementX) + Math.abs(e.movementY) > 6) toKbm(); });

    addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement) return;
      // a focused menu control (button, select) keeps its own keys while the pointer is free:
      // Tab moves focus, Space/Enter press, arrows change a select. Locked, the game owns them
      // (a Deploy button still focused after its click must not be pressed again by a jump).
      if (!this.locked && NAV_KEYS.has(e.code) && e.target instanceof Element && e.target.closest('button, select, textarea, a[href], [tabindex]')) return;
      if (preventKeys.includes(e.code)) e.preventDefault();
      if (!this.keys.has(e.code)) this.pressed.add(e.code);
      this.keys.add(e.code);
      this.keyDown(e);
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => { this.keys.clear(); this.mouse.l = this.mouse.r = false; });
    canvas.addEventListener('mousedown', (e) => {
      if (this.cursor && this.locked) { this.onCursor?.('down', this.cursor.x, this.cursor.y, e.button); return; }
      if (pointerLock && !this.locked && !this.isTouch) { if (!this.lockBlocked?.()) this.requestLock(); return; }
      if (e.button === 0) this.mouse.l = true;
      if (e.button === 2) this.mouse.r = true;
      this.buttonDown(e);
    });
    addEventListener('mouseup', (e) => {
      if (this.cursor && this.locked) this.onCursor?.('up', this.cursor.x, this.cursor.y, e.button);
      if (e.button === 0) this.mouse.l = false; if (e.button === 2) this.mouse.r = false;
    });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    addEventListener('wheel', (e) => {
      if (this.cursor && this.locked) { this.onCursor?.('wheel', this.cursor.x, this.cursor.y, e.deltaY); return; }
      if (this.locked) this.wheel(e.deltaY);
    }, { passive: true });
    addEventListener('mousemove', (e) => {
      if (!pointerLock) { this.pointer.x = e.clientX; this.pointer.y = e.clientY; return; }
      // while a menu is open the mouse stays captured and moves the game's own pointer instead of the view
      // (re-capturing would make Safari show its "pointer is hidden" banner every time)
      if (this.cursor && this.locked) {
        this.cursor.x = clamp(this.cursor.x + e.movementX, 0, innerWidth - 1);
        this.cursor.y = clamp(this.cursor.y + e.movementY, 0, innerHeight - 1);
        this.onCursor?.('move', this.cursor.x, this.cursor.y, 0);
        return;
      }
      if (!this.locked || !this.enabled) return;
      const s = this.opt.mouseLook * this.sens * (1 - this.adsAmount * this.opt.adsLook.mouse);
      this.addLook(e.movementX * s, e.movementY * s);
    });
    if (pointerLock) document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === canvas;
      if (!this.locked && this.cursor) this.stopCursor();   // Esc: the browser takes the mouse back; the real pointer takes over
      if (!this.locked) { this.unlockedAt = performance.now(); this.mouse.l = this.mouse.r = false; this.unlocked(); }
      this.onLockChange?.(this.locked);
    });
  }

  // game-drawn pointer for menus opened while the mouse is captured
  startCursor(x, y) { this.cursor = { x, y }; this.mouse.l = this.mouse.r = false; this.onCursor?.('start', x, y, 0); }
  stopCursor() { if (!this.cursor) return; this.cursor = null; this.onCursor?.('stop', 0, 0, 0); }

  requestLock() {
    if (this.isTouch) return;
    // the browser may refuse (no recent gesture, unsupported option): retry plainly, and swallow a second refusal
    const plain = () => { try { this.canvas.requestPointerLock()?.catch?.(() => {}); } catch { /* not allowed now */ } };
    try { const p = this.canvas.requestPointerLock({ unadjustedMovement: true }); if (p?.catch) p.catch(plain); }
    catch { plain(); }
  }

  addLook(dx, dy) {
    this.yaw -= dx;
    this.pitch -= dy * (this.invertY ? -1 : 1);
    this.pitch = clamp(this.pitch, -this.opt.pitchLimit, this.opt.pitchLimit);
    this.lookDX += dx; this.lookDY += dy;
  }

  // The virtual stick (a touch starting on the left part of the screen; it follows the finger, `.stick` / `.knob`
  // in root) and the look drag (any other touch on the canvas, or one the game starts with startTouchLook).
  setupTouch(root) {
    root.classList.add('on');
    const stick = root.querySelector('.stick'), knob = root.querySelector('.knob');
    const { touchStick: R, touchMoveFrac } = this.opt;
    const onStart = (e) => {
      for (const t of e.changedTouches) {
        if (t.clientX < innerWidth * touchMoveFrac && !this.touch.move) {
          this.touch.move = { id: t.identifier, x0: t.clientX, y0: t.clientY };
          stick.style.left = t.clientX + 'px'; stick.style.top = t.clientY + 'px'; stick.classList.add('on');
        } else if (!this.touch.look) this.touch.look = { id: t.identifier, x: t.clientX, y: t.clientY };
      }
    };
    const onMove = (e) => {
      let ours = false;                                    // only a stick or look drag is held; other touches scroll lists as usual
      for (const t of e.changedTouches) {
        const m = this.touch.move, l = this.touch.look;
        if ((m && t.identifier === m.id) || (l && t.identifier === l.id)) ours = true;
        if (m && t.identifier === m.id) {
          const dx = t.clientX - m.x0, dy = t.clientY - m.y0;
          const len = Math.hypot(dx, dy), k = len > R ? R / len : 1;
          knob.style.transform = `translate(${dx * k}px, ${dy * k}px)`;
          this.touch.mx = clamp(dx / R, -1, 1); this.touch.mz = clamp(-dy / R, -1, 1);
          this.touch.sprint = -dy > R * 1.25;
        } else if (l && t.identifier === l.id) {
          const s = this.opt.touchLook * this.sens * (1 - this.adsAmount * this.opt.adsLook.touch);
          this.addLook((t.clientX - l.x) * s, (t.clientY - l.y) * s);
          l.x = t.clientX; l.y = t.clientY;
        }
      }
      if (ours) e.preventDefault();
    };
    const onEnd = (e) => {
      for (const t of e.changedTouches) {
        if (this.touch.move && t.identifier === this.touch.move.id) { this.touch.move = null; this.touch.mx = this.touch.mz = 0; this.touch.sprint = false; knob.style.transform = ''; stick.classList.remove('on'); }
        if (this.touch.look && t.identifier === this.touch.look.id) this.touch.look = null;
      }
    };
    this.canvas.addEventListener('touchstart', onStart, { passive: true });
    addEventListener('touchmove', onMove, { passive: false });
    addEventListener('touchend', onEnd); addEventListener('touchcancel', onEnd);
  }
  // a touch on a button that doubles as a look pad (a fire button, say)
  startTouchLook(e) {
    if (this.touch.look) return;
    const t = e.changedTouches[0];
    this.touch.look = { id: t.identifier, x: t.clientX, y: t.clientY };
  }

  // key cap for a hint: the keyboard key, or the pad button that does the same while a pad is in use
  label(key) {
    if (this.device !== 'pad') return { text: key, pad: false };
    const i = this.padForKey[key];
    return i === undefined ? { text: key, pad: false } : { text: PAD[this.padStyle][i], pad: true, face: i < 4 };
  }
  padLabel(b) { return typeof b === 'string' ? b : PAD[this.padStyle][b]; }

  // Once a frame. Menu navigation is the engine's: PadUp / PadDown / PadLeft / PadRight (D-pad or left stick,
  // repeating while held), PadA, PadB, PadY, PadLB, PadRB and `menuButton` (Menu / Options) as `menuKey` go into
  // `pressed`. Unless blockGame (a menu is up), the left stick goes to gp.mx / gp.mz and the right stick to the look,
  // and padGame runs for the rest.
  pollGamepad(dt, { menuKey = 'KeyP', deadZone = 0.15 } = {}) {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const g = [...pads].find((p) => p && p.connected);
    this.gp.buttons = 0; this.gp.mx = this.gp.mz = 0;
    if (!g) { this.padGone(); return; }
    const dz = (v) => (Math.abs(v) < deadZone ? 0 : (v - Math.sign(v) * deadZone) / (1 - deadZone));
    const b = (i) => !!g.buttons[i]?.pressed, edge = (i) => b(i) && !this.gpPrev[i];
    // any real use of the pad makes it the active device (hints switch to its buttons)
    if (g.buttons.some((x) => x?.pressed) || g.axes.some((a) => Math.abs(a) > 0.4)) {
      const style = !/xbox|xinput|045e/i.test(g.id) && /054c|playstation|dualsense|dualshock|wireless controller/i.test(g.id) ? 'ps' : 'xbox';
      if (this.device !== 'pad' || this.padStyle !== style) { this.device = 'pad'; this.padStyle = style; this.onDevice?.(this.device); }
    }
    const ax = g.axes[0] || 0, ay = g.axes[1] || 0;
    const dir = b(12) || ay < -0.6 ? 'PadUp' : b(13) || ay > 0.6 ? 'PadDown' : b(14) || ax < -0.6 ? 'PadLeft' : b(15) || ax > 0.6 ? 'PadRight' : null;
    if (dir !== this._dir) { this._dir = dir; this._dirT = 0.38; if (dir) this.pressed.add(dir); }
    else if (dir && (this._dirT -= dt) <= 0) { this._dirT = 0.11; this.pressed.add(dir); }
    if (edge(0)) this.pressed.add('PadA');
    if (edge(1)) this.pressed.add('PadB');
    if (edge(3)) this.pressed.add('PadY');
    if (edge(4)) this.pressed.add('PadLB'); if (edge(5)) this.pressed.add('PadRB');
    if (edge(9)) this.pressed.add(menuKey);
    if (!this.blockGame) {
      this.gp.mx = dz(g.axes[0] || 0); this.gp.mz = -dz(g.axes[1] || 0);
      const lx = dz(g.axes[2] || 0), ly = dz(g.axes[3] || 0);
      const s = this.opt.padLook * this.sens * (1 - this.adsAmount * this.opt.adsLook.pad) * dt;
      if (lx || ly) this.addLook(lx * Math.abs(lx) * s, ly * Math.abs(ly) * s * (this.invertY ? -1 : 1));
      this.padGame(g, b, edge, dt);
    }
    for (let i = 0; i < 17; i++) this.gpPrev[i] = b(i);
  }

  keyDown() {}
  buttonDown() {}
  wheel() {}
  unlocked() {}
  padGame() {}
  padGone() {}

  consume(code) { const had = this.pressed.has(code); this.pressed.delete(code); return had; }
  endFrame() { this.pressed.clear(); }
}
