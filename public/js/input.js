// Unified input: keyboard + mouse (pointer lock), touch (virtual sticks/buttons), gamepad.
import { BTN } from '/shared/constants.js';
import { clamp } from '/shared/math.js';

// The controls sheet in the pause menu is generated from this table: keep it next to the bindings below.
export const CONTROLS = [
  ['On foot', [
    ['Move', ['W', 'A', 'S', 'D']], ['Sprint', ['Shift']], ['Jump', ['Space']], ['Crouch', ['C', 'Ctrl']], ['Prone', ['Z']],
    ['Fire', ['LMB']], ['Aim down sights', ['RMB']], ['Reload', ['R']], ['Grenade', ['G']],
    ['Rifle · launcher · knife', ['1', '2', '3']], ['Swap rifle / launcher', ['Q']], ['Enter vehicle · revive', ['E']], ['Flashlight', ['F']],
  ]],
  ['In a vehicle', [['Exit', ['E']], ['Switch seat', ['F']], ['Handbrake (jeep)', ['Space']], ['Climb · descend (helicopter)', ['Space', 'Ctrl']]]],
  ['Battle', [['Scoreboard', ['Tab']], ['Chat', ['Enter']], ['Free the mouse', ['Esc']], ['This menu', ['P']], ['Performance overlay', ['F3']]]],
];
// touch equivalents for prompt key caps
export const TOUCH_LABEL = { E: 'USE', R: 'R', G: 'G', Space: 'JUMP', F: 'USE' };

export class Input {
  constructor(canvas, touchRoot) {
    this.canvas = canvas;
    this.keys = new Set();
    this.mouse = { l: false, r: false };
    this.yaw = 0; this.pitch = 0;
    this.lookDX = 0; this.lookDY = 0; // for weapon sway
    this.sens = Number(localStorage.getItem('bf.sens') || 1);
    this.invertY = localStorage.getItem('bf.invert') === '1';
    this.weapon = 0;
    this.crouchToggle = false;
    this.proneToggle = false;
    this.locked = false;
    this.enabled = false;
    this.adsAmount = 0;
    this.pressed = new Set(); // edge-triggered actions consumed by game
    this.isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
    this.touch = { move: null, look: null, mx: 0, mz: 0, fire: false, ads: false, jump: false, crouch: false, sprint: false };
    // aim mode: hold (default on desktop) or toggle (default on touch); the latch holds the toggled state
    // aim toggle is the default everywhere (new key: earlier builds saved "off" for every desktop player)
    let ta = null; try { ta = localStorage.getItem('gl.toggleAim'); } catch { /* no storage */ }
    this.toggleAim = ta === null ? true : ta === '1';
    this.adsLatch = false;
    this.unlockedAt = 0;
    this.gp = { mx: 0, mz: 0, buttons: 0 };

    addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement) return;
      if (['Tab', 'Space', 'ArrowUp', 'ArrowDown', 'F3'].includes(e.code)) e.preventDefault();
      if (!this.keys.has(e.code)) this.pressed.add(e.code);
      this.keys.add(e.code);
      if (e.code === 'Digit1') this.weapon = 0;
      if (e.code === 'Digit2') this.weapon = 1;
      if (e.code === 'Digit3' || e.code === 'KeyV') this.weapon = 2;
      if (e.code === 'KeyQ') this.weapon = this.weapon === 0 ? 1 : 0;
      if (e.code === 'KeyC' && !this.inVehicle) { this.crouchToggle = !this.crouchToggle; this.proneToggle = false; }
      if (e.code === 'KeyZ' && !this.inVehicle) { this.proneToggle = !this.proneToggle; this.crouchToggle = false; }
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => { this.keys.clear(); this.mouse.l = this.mouse.r = false; });
    canvas.addEventListener('mousedown', (e) => {
      if (this.cursor && this.locked) { this.onCursor?.('down', this.cursor.x, this.cursor.y, e.button); return; }
      // lockBlocked (set by main): no capture while dead / on the deploy map, so the spawn map stays clickable
      if (!this.locked && !this.isTouch) { if (!this.lockBlocked?.()) this.requestLock(); return; }
      if (e.button === 0) this.mouse.l = true;
      if (e.button === 2) { this.mouse.r = true; if (this.toggleAim) this.adsLatch = !this.adsLatch; }
    });
    addEventListener('mouseup', (e) => {
      if (this.cursor && this.locked) this.onCursor?.('up', this.cursor.x, this.cursor.y, e.button);
      if (e.button === 0) this.mouse.l = false; if (e.button === 2) this.mouse.r = false;
    });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    addEventListener('wheel', (e) => {
      if (this.cursor && this.locked) { this.onCursor?.('wheel', this.cursor.x, this.cursor.y, e.deltaY); return; }
      if (this.locked) this.weapon = (this.weapon + (e.deltaY < 0 ? 2 : 1)) % 3;
    }, { passive: true });
    addEventListener('mousemove', (e) => {
      // menu cursor: while a menu is open the mouse stays captured and moves the game's own pointer instead of the view
      // (re-capturing would make Safari show its "pointer is hidden" banner every time)
      if (this.cursor && this.locked) {
        this.cursor.x = clamp(this.cursor.x + e.movementX, 0, innerWidth - 1);
        this.cursor.y = clamp(this.cursor.y + e.movementY, 0, innerHeight - 1);
        this.onCursor?.('move', this.cursor.x, this.cursor.y, 0);
        return;
      }
      if (!this.locked || !this.enabled) return;
      const s = 0.0022 * this.sens * (1 - this.adsAmount * 0.45);
      this.addLook(e.movementX * s, e.movementY * s);
    });
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === canvas;
      if (!this.locked && this.cursor) this.stopCursor();   // Esc: the browser takes the mouse back; the real pointer takes over
      if (!this.locked) this.unlockedAt = performance.now();
      if (!this.locked) { this.mouse.l = this.mouse.r = false; if (!this.isTouch) this.adsLatch = false; }
      this.onLockChange?.(this.locked);
    });
    if (this.isTouch) this.setupTouch(touchRoot);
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
    this.pitch = clamp(this.pitch, -1.45, 1.45);
    this.lookDX += dx; this.lookDY += dy;
  }

  setupTouch(root) {
    root.classList.add('on');
    const stick = root.querySelector('.stick'), knob = root.querySelector('.knob');
    const btn = (sel, key) => {
      const el = root.querySelector(sel);
      if (!el) return;
      el.addEventListener('touchstart', (e) => { e.preventDefault(); this.touch[key] = true; el.classList.add('down'); if (key === 'weapon') this.weapon = (this.weapon + 1) % 3; if (key === 'crouch' && !this.inVehicle) this.crouchToggle = !this.crouchToggle; if (key === 'reload') this.pressed.add('KeyR'); if (key === 'grenade') this.pressed.add('KeyG'); if (key === 'ads' && this.toggleAim) this.adsLatch = !this.adsLatch; this._trackFireLook(e, key); }, { passive: false });
      const up = (e) => { e.preventDefault(); this.touch[key] = false; el.classList.remove('down'); };
      el.addEventListener('touchend', up); el.addEventListener('touchcancel', up);
    };
    this.adsBtn = root.querySelector('.b-ads');
    btn('.b-fire', 'fire'); btn('.b-ads', 'ads'); btn('.b-jump', 'jump'); btn('.b-crouch', 'crouch');
    btn('.b-reload', 'reload'); btn('.b-nade', 'grenade'); btn('.b-weapon', 'weapon'); btn('.b-use', 'use');
    const area = this.canvas;
    const onStart = (e) => {
      for (const t of e.changedTouches) {
        if (t.clientX < innerWidth * 0.42 && !this.touch.move) {
          this.touch.move = { id: t.identifier, x0: t.clientX, y0: t.clientY };
          stick.style.left = t.clientX + 'px'; stick.style.top = t.clientY + 'px'; stick.classList.add('on');
        } else if (!this.touch.look) this.touch.look = { id: t.identifier, x: t.clientX, y: t.clientY };
      }
    };
    const onMove = (e) => {
      for (const t of e.changedTouches) {
        const m = this.touch.move, l = this.touch.look;
        if (m && t.identifier === m.id) {
          const dx = t.clientX - m.x0, dy = t.clientY - m.y0, R = 55;
          const len = Math.hypot(dx, dy), k = len > R ? R / len : 1;
          knob.style.transform = `translate(${dx * k}px, ${dy * k}px)`;
          this.touch.mx = clamp(dx / R, -1, 1); this.touch.mz = clamp(-dy / R, -1, 1);
          this.touch.sprint = -dy > R * 1.25;
        } else if (l && t.identifier === l.id) {
          const s = 0.0055 * this.sens * (1 - this.adsAmount * 0.5);
          this.addLook((t.clientX - l.x) * s, (t.clientY - l.y) * s);
          l.x = t.clientX; l.y = t.clientY;
        }
      }
      e.preventDefault();
    };
    const onEnd = (e) => {
      for (const t of e.changedTouches) {
        if (this.touch.move && t.identifier === this.touch.move.id) { this.touch.move = null; this.touch.mx = this.touch.mz = 0; this.touch.sprint = false; knob.style.transform = ''; stick.classList.remove('on'); }
        if (this.touch.look && t.identifier === this.touch.look.id) this.touch.look = null;
      }
    };
    area.addEventListener('touchstart', onStart, { passive: true });
    addEventListener('touchmove', onMove, { passive: false });
    addEventListener('touchend', onEnd); addEventListener('touchcancel', onEnd);
  }
  // the fire button doubles as a look pad
  _trackFireLook(e, key) {
    if (key !== 'fire' || this.touch.look) return;
    const t = e.changedTouches[0];
    this.touch.look = { id: t.identifier, x: t.clientX, y: t.clientY };
  }

  pollGamepad(dt) {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const g = [...pads].find((p) => p && p.connected);
    this.gp.buttons = 0; this.gp.mx = this.gp.mz = 0;
    if (!g) return;
    const dz = (v) => (Math.abs(v) < 0.15 ? 0 : (v - Math.sign(v) * 0.15) / 0.85);
    this.gp.mx = dz(g.axes[0] || 0); this.gp.mz = -dz(g.axes[1] || 0);
    const lx = dz(g.axes[2] || 0), ly = dz(g.axes[3] || 0);
    const s = 3.2 * this.sens * (1 - this.adsAmount * 0.5) * dt;
    if (lx || ly) this.addLook(lx * Math.abs(lx) * s, ly * Math.abs(ly) * s);
    const b = (i) => g.buttons[i]?.pressed;
    if (b(7)) this.gp.buttons |= BTN.FIRE;
    if (b(6)) this.gp.buttons |= BTN.ADS;
    if (b(0)) this.gp.buttons |= BTN.JUMP;
    if (b(1)) this.gp.buttons |= BTN.CROUCH;
    if (b(2)) this.gp.buttons |= BTN.RELOAD;
    if (b(10)) this.gp.buttons |= BTN.SPRINT;
    if (b(5)) this.gp.buttons |= BTN.GRENADE;
    if (b(12) || b(4)) this.gp.buttons |= BTN.USE;
    if (b(13)) this.gp.buttons |= BTN.SEAT;
    if (b(3) && !this._gpY) this.weapon = (this.weapon + 1) % 3;
    this._gpY = b(3);
  }

  // Sample a movement/buttons frame
  sample() {
    const k = this.keys;
    let mx = 0, mz = 0, buttons = 0;
    if (this.enabled && !this.cursor) {   // a menu with the game's pointer open: the soldier stands still
      if (k.has('KeyW') || k.has('ArrowUp')) mz += 1;
      if (k.has('KeyS') || k.has('ArrowDown')) mz -= 1;
      if (k.has('KeyD') || k.has('ArrowRight')) mx += 1;
      if (k.has('KeyA') || k.has('ArrowLeft')) mx -= 1;
      if (k.has('Space')) buttons |= BTN.JUMP;
      if (k.has('ShiftLeft') || k.has('ShiftRight')) buttons |= BTN.SPRINT;
      if (k.has('ControlLeft') || this.crouchToggle) buttons |= BTN.CROUCH;
      if (this.proneToggle) buttons |= BTN.PRONE;
      if (this.mouse.l && this.locked) buttons |= BTN.FIRE;
      if (this.toggleAim ? this.adsLatch : this.mouse.r && this.locked) buttons |= BTN.ADS;
      if (k.has('KeyR')) buttons |= BTN.RELOAD;
      if (k.has('KeyG')) buttons |= BTN.GRENADE;
      if (k.has('KeyE')) buttons |= BTN.USE;
      if (k.has('KeyF')) buttons |= BTN.SEAT;
      if (this.inVehicle) { buttons &= ~BTN.PRONE; this.proneToggle = false; buttons &= ~BTN.CROUCH; if (k.has('ControlLeft') || k.has('KeyC')) buttons |= BTN.CROUCH; }
      // touch
      const t = this.touch;
      if (t.move) { mx = t.mx; mz = t.mz; if (t.sprint) buttons |= BTN.SPRINT; }
      if (t.fire) buttons |= BTN.FIRE;
      if (!this.toggleAim && t.ads) buttons |= BTN.ADS;
      if (t.jump) buttons |= BTN.JUMP;
      if (t.reload) buttons |= BTN.RELOAD;
      if (t.grenade) buttons |= BTN.GRENADE;
      if (t.use) buttons |= BTN.USE;
      if (this.inVehicle && t.crouch) buttons |= BTN.CROUCH;
      // gamepad
      if (this.gp.mx || this.gp.mz) { mx = this.gp.mx; mz = this.gp.mz; }
      buttons |= this.gp.buttons;
      if (buttons & BTN.CROUCH) this.crouchToggle = this.crouchToggle && !(buttons & BTN.JUMP);
      if (buttons & BTN.JUMP) { if (this.proneToggle) buttons &= ~BTN.JUMP; this.proneToggle = false; }   // jump gets you up from prone
    }
    if (this.adsBtn) this.adsBtn.classList.toggle('latched', this.toggleAim && this.adsLatch);
    const l = Math.hypot(mx, mz);
    if (l > 1) { mx /= l; mz /= l; }
    return { mx, mz, buttons };
  }
  consume(code) { const had = this.pressed.has(code); this.pressed.delete(code); return had; }
  endFrame() { this.pressed.clear(); }
}
