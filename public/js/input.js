// Gridline's controls on the engine's devices (fieldkit/input/devices.js: keyboard, mouse and pointer lock, the
// game-drawn pointer, gamepad, the touch stick and look drag): the bindings, the touch buttons, and the input frame.
import { BTN, SLOT_ORDER } from '/shared/constants.js';
// the weapon slot `by` steps along SLOT_ORDER from slot w (primary, pistol, launcher, knife, round again)
const nextSlot = (w, by) => { const i = Math.max(0, SLOT_ORDER.indexOf(w)), n = SLOT_ORDER.length; return SLOT_ORDER[(i + by + n) % n]; };
import { VT } from '/shared/vehicles.js';
import { InputDevices, PAD } from '/fieldkit/input/devices.js';
export { PAD };

// The controls sheet in the pause menu is generated from this table: keep it next to the bindings below.
// Each row: [action, keyboard keys, gamepad buttons (standard mapping indices, PAD below; 'LS'/'RS' = the sticks)].
export const CONTROLS = [
  ['On foot', [
    ['Move', ['W', 'A', 'S', 'D'], ['L-stick']], ['Look', ['Mouse'], ['R-stick']], ['Sprint', ['Shift'], [10]], ['Jump · vault or climb a low wall · open the parachute', ['Space'], [0]], ['Crouch · slide (while sprinting)', ['C', 'Ctrl'], [1]], ['Prone', ['Z'], [11]],
    ['Lean left · right (on a pad: while aiming, click again to straighten)', ['Alt', 'A', 'D'], [6, 10, 11]],
    ['Fire', ['LMB'], [7]], ['Aim down sights', ['RMB'], [6]], ['Reload', ['R'], [2]], ['Grenade', ['G'], [5]],
    ['Rifle · launcher · knife · pistol', ['1', '2', '3', '4'], [3]], ['Gadget: smoke (rifleman) · first aid kit (medic) · AT mine (engineer)', ['Q'], [13]], ['Enter vehicle · revive', ['E'], [3, 4]], ['Flashlight', ['F'], [15]],
  ]],
  ['In a vehicle', [['Exit', ['E'], [3]], ['Switch seat', ['F'], [13]], ['Throttle · brake and reverse (jeep)', ['W', 'S'], [7, 6]], ['Handbrake (jeep)', ['Space'], [0]], ['Climb · descend (helicopter)', ['Space', 'Ctrl'], [0, 1]]]],
  ['Squad', [['Spot the enemy at the crosshair · else mark the objective or danger', ['B', 'MMB'], [14]], ['Ping wheel: move, defend, danger, need medic or ammo, squad beacon (leader) — hold, aim at one, let go', ['B'], []], ['Request repair or revive', ['H'], [6, 14]]]],
  ['Battle', [['Scoreboard', ['Tab'], [8]], ['Map', ['M'], []], ['Chat', ['Enter'], []], ['Free the mouse', ['Esc'], []], ['This menu', ['P'], [9]], ['Performance overlay', ['F3'], []]]],
];
// which pad button does what a keyboard key does, for hint key caps (E: use, F in a vehicle: seat, ...)
const PAD_FOR_KEY = { Space: 0, C: 1, Ctrl: 1, R: 2, Q: 13, 1: 3, 2: 3, 3: 3, E: 3, G: 5, RMB: 6, LMB: 7, Tab: 8, P: 9, Esc: 9, Shift: 10, Z: 11, F: 13, Enter: 0 };
// touch equivalents for hint key caps: the label of the button that does it
const TOUCH_LABEL = { E: 'USE', R: 'R', G: 'G', Space: 'JUMP', C: 'CRCH', Ctrl: 'CRCH', Z: 'hold CRCH', Q: 'KIT', 1: '⇄', 2: '⇄', 3: '⇄', B: 'PING', H: 'AID', M: 'MAP', Tab: 'SCORE', P: 'II', Esc: 'II', LMB: 'FIRE', RMB: 'AIM', Enter: 'DEPLOY' };
// in a vehicle the jump and crouch buttons are named for what they do in the seat (touchState): BRAKE for a wheeled
// driver, UP and DOWN for a pilot
const SEAT_LABEL = { drive: { Space: 'BRAKE' }, fly: { Space: 'UP', C: 'DOWN', Ctrl: 'DOWN' } };
const touchLabel = (key, inVehicle, role = '', sling = '') => (key === 'F' ? (inVehicle ? 'SEAT' : 'LAMP') : key === 'LMB' && sling ? sling.replace('-', '') : (inVehicle && SEAT_LABEL[role]?.[key]) || TOUCH_LABEL[key]);

export class Input extends InputDevices {
  constructor(canvas, touchRoot) {
    super(canvas, { padForKey: PAD_FOR_KEY, sensKey: 'bf.sens', invertKey: 'bf.invert', preventKeys: ['Tab', 'Space', 'ArrowUp', 'ArrowDown', 'F3', 'AltLeft', 'AltRight'] });
    addEventListener('keyup', (e) => { if ((e.code === 'AltLeft' || e.code === 'AltRight') && this.locked) e.preventDefault(); });   // (Alt is lean: no browser menu on its release)
    this.weapon = 0;
    this.gadget = false;   // the class has its own item on Q (main.js: a medic's first aid kit); else Q swaps weapons
    this.crouchToggle = false;
    this.proneToggle = false;
    Object.assign(this.touch, { fire: false, ads: false, jump: false, crouch: false });
    // aim mode: hold or toggle; the latch holds the toggled state
    // aim toggle is the default everywhere (new key: earlier builds saved "off" for every desktop player)
    let ta = null; try { ta = localStorage.getItem('gl.toggleAim'); } catch { /* no storage */ }
    this.toggleAim = ta === null ? true : ta === '1';
    this.adsLatch = false;
    // run mode: hold or toggle (toggle by default, new key: the old gl.toggleRun defaulted to hold); the latch is
    // dropped by stopping, aiming, firing, crouching, going prone or getting in a vehicle, so the next press of W walks
    let tr = null; try { tr = localStorage.getItem('gl.runToggle'); } catch { /* no storage */ }
    this.toggleRun = tr === null ? true : tr === '1';
    this.runLatch = false;
    this.coarse = matchMedia('(pointer: coarse)').matches;
    if (this.isTouch) this.setupTouch(touchRoot);
  }

  keyDown(e) {
    if (e.code === 'Digit1') this.weapon = 0;
    if (e.code === 'Digit2') this.weapon = 1;
    if (e.code === 'Digit3' || e.code === 'KeyV') this.weapon = 2;
    if (e.code === 'Digit4') this.weapon = 3;
    if ((e.code === 'ShiftLeft' || e.code === 'ShiftRight') && this.toggleRun && !e.repeat) this.runLatch = !this.runLatch;
    if (e.code === 'KeyC' && !this.inVehicle) { this.crouchToggle = !this.crouchToggle; this.proneToggle = false; this.runLatch = false; }
    if (e.code === 'KeyZ' && !this.inVehicle) { this.proneToggle = !this.proneToggle; this.crouchToggle = false; this.runLatch = false; }
    if (e.code === 'ControlLeft') this.runLatch = false;
  }
  buttonDown(e) {
    if (e.button === 1) { e.preventDefault(); this.pressed.add('KeyB'); }
    if (e.button === 2 && this.toggleAim) this.adsLatch = !this.adsLatch;
  }
  wheel(dy) { this.weapon = nextSlot(this.weapon, dy < 0 ? -1 : 1); }
  unlocked() { if (!this.isTouch) { this.adsLatch = false; this.runLatch = false; } }

  // the virtual stick and look drag are the engine's; the buttons are Gridline's
  setupTouch(root) {
    super.setupTouch(root);
    this.touchRoot = root;
    Object.assign(this.touch, { seat: false, score: false });
    // a controller in use hides the overlay (touchState); touching the screen brings it back
    addEventListener('touchstart', () => this.leavePad(), { capture: true, passive: true });
    const on = (sel, down, up) => {
      const el = root.querySelector(sel);
      if (!el) return null;
      el.addEventListener('touchstart', (e) => { e.preventDefault(); el.classList.add('down'); down(e); }, { passive: false });
      const end = (e) => { e.preventDefault(); el.classList.remove('down'); up?.(e); };
      el.addEventListener('touchend', end); el.addEventListener('touchcancel', end);
      return el;
    };
    const hold = (sel, key, extra) => on(sel, (e) => { this.touch[key] = true; extra?.(e); }, () => { this.touch[key] = false; });
    this.fireBtn = hold('.b-fire', 'fire', (e) => this.startTouchLook(e));   // the fire button doubles as a look pad
    this.adsBtn = hold('.b-ads', 'ads', () => { if (this.toggleAim) this.adsLatch = !this.adsLatch; });
    this.jumpBtn = hold('.b-jump', 'jump');
    this.reloadBtn = hold('.b-reload', 'reload', () => this.pressed.add('KeyR'));
    this.nadeBtn = hold('.b-nade', 'grenade', () => this.pressed.add('KeyG'));
    hold('.b-use', 'use');
    hold('.b-kit', 'kit');
    // crouch: a tap crouches or stands, held for a moment goes prone (or gets up from it); in a helicopter, held: descend
    let proneTimer = 0;
    this.crouchBtn = on('.b-crouch', () => {
      this.touch.crouch = true;
      if (this.inVehicle) return;
      clearTimeout(proneTimer);
      proneTimer = setTimeout(() => { proneTimer = 0; if (this.inVehicle) return; this.proneToggle = !this.proneToggle; this.crouchToggle = false; this.runLatch = false; navigator.vibrate?.(15); }, 380);
    }, () => {
      this.touch.crouch = false;
      if (!proneTimer) return;   // the hold went prone already
      clearTimeout(proneTimer); proneTimer = 0;
      if (!this.inVehicle) { this.crouchToggle = this.proneToggle ? true : !this.crouchToggle; this.proneToggle = false; this.runLatch = false; }   // (from prone, a tap crouches, as C does)
    });
    // weapon swap on foot, switch seat in a vehicle
    this.weaponBtn = on('.b-weapon', () => { if (this.inVehicle) this.touch.seat = true; else this.weapon = nextSlot(this.weapon, 1); }, () => { this.touch.seat = false; });
    for (const [selector, code] of [['.b-ping', 'KeyB'], ['.b-aid', 'KeyH'], ['.b-menu', 'KeyP'], ['.b-light', 'KeyF'], ['.b-map', 'KeyM']]) {
      root.querySelector(selector)?.addEventListener('pointerdown', (e) => { e.preventDefault(); this.pressed.add(code); });
    }
    root.querySelector('.b-score')?.addEventListener('pointerdown', (e) => { e.preventDefault(); this.touch.score = !this.touch.score; });
  }
  // the touch buttons that change with what the soldier is doing (labels written only on a change)
  touchState() {
    const pad = this.device === 'pad';
    if (pad !== this.touchPad) { this.touchPad = pad; this.touchRoot.classList.toggle('pad', pad); }
    if (this.gadget !== this.touchGadget) { this.touchGadget = this.gadget; this.touchRoot.classList.toggle('gadget', this.gadget); }
    // in a vehicle, the seat as main.js seatTouch has it: only the buttons that do something there show - FIRE where
    // the seat has a gun, AIM where it's a turret's sight (it zooms), SEAT where there's another seat, jump as a wheeled
    // driver's BRAKE or a pilot's UP, crouch as a pilot's DOWN; reload and grenades never (a vehicle's guns reload
    // themselves). (CRCH had read DOWN in a jeep and JUMP its handbrake, and FIRE, R and G did nothing in most seats.)
    const veh = this.inVehicle, S = veh ? this.vehSeat || {} : {}, role = S.role || '';
    // the HC-40 pilot's FIRE works the sling: named for what it does now (main.js slingBtn: HOOK, DROP, UNHOOK; a
    // trailing - is HOOK with nothing in reach, dimmed)
    const sling = veh && S.hook ? this.slingBtn || 'HOOK-' : '';
    const st = veh ? `v${role}${S.fire ? 'f' : ''}${S.aim ? 'a' : ''}${S.swap ? 's' : ''}${sling}` : this.proneToggle ? 'p' : this.crouchToggle ? 'c' : 's';
    if (st === this.touchSt) return;
    this.touchSt = st;
    this.touchRoot.classList.toggle('veh', veh);
    this.crouchBtn.textContent = st === 'p' ? 'PRONE' : veh ? 'DOWN' : 'CRCH';
    this.crouchBtn.classList.toggle('latched', st === 'p' || st === 'c');
    this.jumpBtn.textContent = role === 'drive' ? 'BRAKE' : role === 'fly' ? 'UP' : 'JUMP';
    this.weaponBtn.textContent = veh ? 'SEAT' : '⇄';
    if (this.fireBtn) {
      this.fireBtn.textContent = sling ? sling.replace('-', '') : 'FIRE';
      this.fireBtn.classList.toggle('idle', sling.endsWith('-'));
    }
    const shown = [[this.crouchBtn, 'crouch', !veh || role === 'fly'], [this.jumpBtn, 'jump', !veh || !!role], [this.fireBtn, 'fire', !veh || !!S.fire],
      [this.adsBtn, 'ads', !veh || !!S.aim], [this.reloadBtn, 'reload', !veh], [this.nadeBtn, 'grenade', !veh], [this.weaponBtn, 'seat', !veh || !!S.swap]];
    for (const [el, key, on] of shown) {
      if (!el) continue;
      el.hidden = !on;
      if (!on) { this.touch[key] = false; el.classList.remove('down'); }   // (hidden under a finger: no press left held)
    }
    if (veh && !S.aim) this.adsLatch = false;
  }
  // key caps on a touch screen name the button that does it
  label(key) {
    if (this.coarse && this.device !== 'pad') {
      const t = touchLabel(key, this.inVehicle, this.vehSeat?.role, this.inVehicle && this.vehSeat?.hook ? this.slingBtn : '');
      if (t) return { text: t, pad: false };
    }
    return super.label(key);
  }

  padGone() {
    if (this.keys.has('PadTab')) { this.keys.delete('PadTab'); this.keys.delete('Tab'); }
    if (this.isTouch) this.leavePad();   // unplugged: back to the touch controls
  }
  // on a touch screen, off the pad: the touch overlay and its button names again
  leavePad() { if (this.device === 'pad') { this.device = 'kbm'; this.onDevice?.(this.device); } }
  padGame(g, b, edge) {
    // driving a jeep (driveType, set by main.js): RT is the throttle and LT brakes and reverses, analog, as in a racing
    // game (the left stick still steers, and drives while the triggers rest). The jeep's driver has no gun.
    const drive = this.driveType === VT.JEEP;
    if (drive) {
      const val = (i) => g.buttons[i]?.value ?? (b(i) ? 1 : 0), t = val(7) - val(6);
      if (Math.abs(t) > 0.05) this.gp.mz = t;
    }
    if (edge(14)) this.pressed.add(b(6) ? 'KeyH' : 'KeyB');
    if (b(7) && !drive) this.gp.buttons |= BTN.FIRE;
    if (b(6) && !drive) this.gp.buttons |= BTN.ADS;
    if (b(0)) this.gp.buttons |= BTN.JUMP;
    if (b(2)) this.gp.buttons |= BTN.RELOAD;
    // lean (LT held): L3 leans left, R3 right, the same click again straightens up, and so does letting go of LT;
    // off the aim the sticks' clicks keep their own jobs (run, prone)
    const leaning = b(6) && !drive && !this.inVehicle;
    if (leaning) {
      if (edge(10)) this.padLean = this.padLean === -1 ? 0 : -1;
      if (edge(11)) this.padLean = this.padLean === 1 ? 0 : 1;
      if (this.padLean < 0) this.gp.buttons |= BTN.LEAN_L; else if (this.padLean > 0) this.gp.buttons |= BTN.LEAN_R;
    } else this.padLean = 0;
    if (!leaning) {
      if (this.toggleRun) { if (edge(10)) this.runLatch = !this.runLatch; }                  // L3: run on/off
      else if (b(10)) this.gp.buttons |= BTN.SPRINT;
    }
    if (b(5)) this.gp.buttons |= BTN.GRENADE;
    // Y: in and out of vehicles, doors and revive where there's one to use (useTarget, from the prompt line, or in a
    // vehicle), else the weapon swap. Y alone: no other button gets in or out (LB and D-pad up had too, and a thumb
    // resting on the bumper over the aim trigger left the vehicle)
    const yUses = this.inVehicle || this.useTarget;
    if (b(3) && (yUses || this.yUse)) { this.gp.buttons |= BTN.USE; this.yUse = true; }   // (held: stays use until let go)
    else this.yUse = false;
    if (b(13)) this.gp.buttons |= BTN.SEAT;
    if (this.inVehicle) { if (b(1)) this.gp.buttons |= BTN.CROUCH; }   // helicopter: hold to descend
    else {
      if (edge(1)) { this.crouchToggle = !this.crouchToggle; this.proneToggle = false; this.runLatch = false; }   // B: crouch on/off, like C
      if (edge(11) && !leaning) { this.proneToggle = !this.proneToggle; this.crouchToggle = false; this.runLatch = false; }   // RS click: prone on/off, like Z (aiming: lean right)
      if (edge(15)) this.pressed.add('KeyF');                                              // D-pad right: flashlight
      if (b(13) && this.gadget) this.gp.buttons |= BTN.GADGET;                             // D-pad down: the class's item (a medic's kit)
    }
    if (edge(3) && !yUses) this.weapon = nextSlot(this.weapon, 1);   // Y: rifle, pistol, launcher, knife
    if (edge(2)) this.pressed.add('PadX');   // (the deploy screen: request revive)
    if (b(8)) { this.keys.add('Tab'); this.keys.add('PadTab'); }                           // View held: scoreboard
    else if (this.keys.has('PadTab')) { this.keys.delete('PadTab'); this.keys.delete('Tab'); }
  }

  // Sample a movement/buttons frame
  sample() {
    const k = this.keys;
    let mx = 0, mz = 0, buttons = 0;
    if ((this.enabled || this.device === 'pad') && !this.cursor) {   // a menu with the game's pointer open: the soldier stands still (a pad needs no pointer lock)
      if (k.has('KeyW') || k.has('ArrowUp')) mz += 1;
      if (k.has('KeyS') || k.has('ArrowDown')) mz -= 1;
      // Alt (Option) + A / D: lean left / right instead of strafing (the arrows still strafe)
      const alt = k.has('AltLeft') || k.has('AltRight');
      if ((k.has('KeyD') && !alt) || k.has('ArrowRight')) mx += 1;
      if ((k.has('KeyA') && !alt) || k.has('ArrowLeft')) mx -= 1;
      if (alt && k.has('KeyA')) buttons |= BTN.LEAN_L;
      if (alt && k.has('KeyD')) buttons |= BTN.LEAN_R;
      if (k.has('Space') || this.pressed.has('Space')) buttons |= BTN.JUMP;   // (or tapped since the last frame: down and up within a slow one, it had been lost - and with it a parachute)
      if (!this.toggleRun && (k.has('ShiftLeft') || k.has('ShiftRight'))) buttons |= BTN.SPRINT;
      if (k.has('ControlLeft') || this.crouchToggle) buttons |= BTN.CROUCH;
      if (this.proneToggle) buttons |= BTN.PRONE;
      if (this.mouse.l && this.locked) buttons |= BTN.FIRE;
      if (this.toggleAim ? this.adsLatch : this.mouse.r && this.locked) buttons |= BTN.ADS;
      if (k.has('KeyR')) buttons |= BTN.RELOAD;
      if (k.has('KeyG')) buttons |= BTN.GRENADE;
      if (k.has('KeyE')) buttons |= BTN.USE;
      if (k.has('KeyF')) buttons |= BTN.SEAT;
      if (this.gadget && k.has('KeyQ')) buttons |= BTN.GADGET;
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
      if (t.seat) buttons |= BTN.SEAT;
      if (this.gadget && t.kit) buttons |= BTN.GADGET;
      if (this.inVehicle && t.crouch) buttons |= BTN.CROUCH;
      // gamepad
      if (this.gp.mx || this.gp.mz) { mx = this.gp.mx; mz = this.gp.mz; }
      buttons |= this.gp.buttons;
      // toggled run: held until the soldier stops, aims, fires, crouches, goes prone or gets in a vehicle
      if (this.runLatch && (this.inVehicle || (!mx && !mz) || (buttons & (BTN.ADS | BTN.FIRE | BTN.CROUCH | BTN.PRONE)))) this.runLatch = false;
      if (this.runLatch) buttons |= BTN.SPRINT;
      // run gets you up from prone or a crouch (toggled or held); the sim stands up where there's room overhead
      if ((buttons & BTN.SPRINT) && !this.inVehicle) { this.crouchToggle = false; this.proneToggle = false; buttons &= ~(BTN.CROUCH | BTN.PRONE); }
      if (buttons & BTN.CROUCH) this.crouchToggle = this.crouchToggle && !(buttons & BTN.JUMP);
      if (buttons & BTN.JUMP) { if (this.proneToggle) buttons &= ~BTN.JUMP; this.proneToggle = false; }   // jump gets you up from prone
    }
    if (this.adsBtn) this.adsBtn.classList.toggle('latched', this.toggleAim && this.adsLatch);
    if (this.touchRoot) this.touchState();
    const l = Math.hypot(mx, mz);
    if (l > 1) { mx /= l; mz /= l; }
    return { mx, mz, buttons };
  }
}
