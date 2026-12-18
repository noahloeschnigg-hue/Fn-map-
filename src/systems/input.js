// VESPERA input system (order 5, service 'input').
// Unified action map over keyboard+mouse (pointer lock), gamepad (standard mapping) and touch.
// See docs/systems/input.md for the public API.
import { ACTIONS, MOVE_DIRS, MOVE_DIR_LABELS, DEFAULT_BINDINGS, cloneBindings, labelForCode, deviceOfCode } from '../input/bindings.js';
import { GamepadReader } from '../input/gamepad.js';
import { TouchControls } from '../input/touch.js';

const STORAGE_KEY = 'vespera.input.v1';
const DEFAULT_SETTINGS = {
  mouseSensitivity: 1.0,   // multiplier, 0.1..3
  padSensitivity: 1.0,     // multiplier, 0.1..3
  touchSensitivity: 1.0,
  invertY: false,
  invertPadY: false,
  deadzone: 0.15,          // 0..0.5 radial stick deadzone
  vibration: true,
  vibrationStrength: 1.0,  // 0..1
  touchControls: 'auto',   // 'auto' | 'on' | 'off'
  holdToAim: true,
};
const MOUSE_RAD_PER_PX = 0.0022;
const PAD_RAD_PER_SEC = 3.0;
const TOUCH_RAD_PER_PX = 0.0055;
const PAD_TRIGGER_THRESHOLD = 0.3;
const PAD_STICK_DIGITAL = 0.6;

const ZERO = Object.freeze({ x: 0, y: 0 });
const isTypingTarget = (t) => !!t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName || ''));

class InputService {
  constructor(game) {
    this.game = game;
    this.actions = ACTIONS;
    this.lastDevice = 'kbm';
    this.enabled = true;            // when false, gameplay queries return neutral values (menus still work via raw events)
    this.pointerLocked = false;
    this.pointerLockEnabled = true;
    this.touchCapable = typeof window !== 'undefined' &&
      (('ontouchstart' in window) || (navigator.maxTouchPoints > 0) || !!window.matchMedia?.('(pointer: coarse)').matches);

    this.settings = { ...DEFAULT_SETTINGS };
    this.bindings = cloneBindings();

    // raw code state
    this._down = new Set();
    this._pressed = new Set();
    this._released = new Set();
    this._padDown = new Set();
    // touch: direct actions
    this._touchDown = new Set();
    this._touchPressed = new Set();
    this._touchReleased = new Set();
    this._consumed = new Set();

    this._mouse = { dx: 0, dy: 0, wheel: 0, x: 0, y: 0 };
    this._look = { x: 0, y: 0 };
    this._move = { x: 0, y: 0 };
    this._padLookFrame = { x: 0, y: 0 };
    this._lastPauseInject = -1e9;
    this._lastEscapeKey = -1e9;
    this._capture = null;           // rebinding capture state
    this._layout = null;            // keyboard layout map (if supported)
    this._listeners = [];
    this._codeToActions = new Map();
    this.gamepad = new GamepadReader();
    this.touch = null;
    this._load();
    this._rebuildIndex();
  }

  // ------------------------------------------------------------ queries
  /** vec2 for 'move' (x right, y forward, length <= 1) or 'look' (same as lookDelta()). */
  axis(name) {
    if (name === 'look') return this.lookDelta();
    if (name !== 'move' || !this.enabled) return { x: 0, y: 0 };
    return { x: this._move.x, y: this._move.y };
  }

  /** true while the action is held. */
  down(action) {
    if (!this.enabled && !ACTIONS[action]?.menu && action !== 'pause') return false;
    if (this._touchDown.has(action)) return true;
    if (action === 'sprint' && this.touch?.stickSprint) return true;
    const codes = this.bindings[action];
    if (!codes) return false;
    for (const c of codes) if (this._down.has(c) || this._padDown.has(c)) return true;
    return false;
  }

  /** true only in the frame the action went down. */
  pressed(action) {
    if (this._consumed.has(action)) return false;
    if (!this.enabled && !ACTIONS[action]?.menu && action !== 'pause') return false;
    if (this._touchPressed.has(action)) return true;
    const codes = this.bindings[action];
    if (!codes) return false;
    for (const c of codes) if (this._pressed.has(c)) return true;
    return false;
  }

  /** true only in the frame the action was released. */
  released(action) {
    if (this._touchReleased.has(action)) return true;
    const codes = this.bindings[action];
    if (!codes) return false;
    for (const c of codes) if (this._released.has(c)) return true;
    return false;
  }

  /** Analog value 0..1 (gamepad triggers give partial values; keys give 0/1). */
  value(action) {
    if (!this.enabled && !ACTIONS[action]?.menu) return 0;
    if (this._touchDown.has(action)) return 1;
    let v = 0;
    const codes = this.bindings[action] || [];
    for (const c of codes) {
      if (this._down.has(c)) return 1;
      if (c.startsWith('Pad') && /^Pad\d+$/.test(c)) v = Math.max(v, this.gamepad.buttons[Number(c.slice(3))] || 0);
    }
    if (action === 'sprint' && this.touch?.stickSprint) v = 1;
    return Math.min(1, v);
  }

  /** Mark an action's press edge as handled so later systems this frame see pressed()==false. */
  consume(action) { this._consumed.add(action); }

  /** Look delta this frame in radians: x = yaw to the right, y = pitch up. Inversion/sensitivity applied. */
  lookDelta() { return this.enabled ? { x: this._look.x, y: this._look.y } : { x: 0, y: 0 }; }

  /** Mouse wheel steps this frame (positive = scrolled down / zoom out). */
  wheel() { return this._mouse.wheel; }

  /** Last mouse position in CSS px (client coords). */
  mousePosition() { return { x: this._mouse.x, y: this._mouse.y }; }

  /** Raw code query ('KeyW', 'Mouse0', 'Pad0', ...). */
  codeDown(code) { return this._down.has(code) || this._padDown.has(code); }
  codePressed(code) { return this._pressed.has(code); }

  // ------------------------------------------------------------ prompts / labels
  /** Label of the first binding of `action` for a device (default: lastDevice). */
  label(action, device = this.lastDevice, opt = {}) {
    if (action === 'move') return device === 'gamepad' ? 'L-Stick' : device === 'touch' ? 'Joystick' : 'WASD';
    if (action === 'look') return device === 'gamepad' ? 'R-Stick' : device === 'touch' ? 'Wischen' : 'Maus';
    const codes = this.bindings[action] || [];
    const want = device === 'touch' ? 'kbm' : device;
    const code = codes.find((c) => deviceOfCode(c) === want);
    if (device === 'touch') return ACTIONS[action]?.label || action;
    return code ? labelForCode(code, { padStyle: this.gamepad.style, layout: this._layout, short: opt.short }) : '—';
  }
  /** Short prompt, e.g. "[E] Interagieren". */
  prompt(action, text) {
    const t = text ?? ACTIONS[action]?.label ?? action;
    if (this.lastDevice === 'touch') return t;
    return `[${this.label(action, this.lastDevice, { short: true })}] ${t}`;
  }
  labelForCode(code, short = false) { return labelForCode(code, { padStyle: this.gamepad.style, layout: this._layout, short }); }
  get padStyle() { return this.gamepad.style; }
  get gamepadConnected() { return this.gamepad.connected; }

  // ------------------------------------------------------------ rebinding
  /** Copy of all bindings: { action: [codes] } (includes moveUp/Down/Left/Right). */
  getBindings() { return cloneBindings(this.bindings); }
  /** List of rebindable entries for a settings screen. */
  listRebindable() {
    const out = [];
    for (const k of MOVE_DIRS) out.push({ action: k, label: MOVE_DIR_LABELS[k], codes: [...this.bindings[k]] });
    for (const [k, a] of Object.entries(ACTIONS)) if (a.kind === 'button') out.push({ action: k, label: a.label, menu: !!a.menu, codes: [...(this.bindings[k] || [])] });
    return out;
  }
  /**
   * Bind `code` to `action`. With `slot` (0..n) replaces that slot, otherwise replaces the first
   * binding of the same device (kbm/gamepad) or appends. Removes the code from conflicting
   * gameplay actions (menu actions are kept independent).
   */
  rebind(action, code, slot) {
    if (!(action in DEFAULT_BINDINGS) || !code) return false;
    const list = this.bindings[action];
    const isMenu = !!ACTIONS[action]?.menu;
    for (const [a, codes] of Object.entries(this.bindings)) {
      if (a === action || !!ACTIONS[a]?.menu !== isMenu) continue;
      const i = codes.indexOf(code);
      if (i >= 0) codes.splice(i, 1);
    }
    const existing = list.indexOf(code);
    if (existing >= 0) list.splice(existing, 1);
    if (slot != null && slot >= 0) {
      if (slot < list.length) list[slot] = code; else list.push(code);
    } else {
      const dev = deviceOfCode(code);
      const i = list.findIndex((c) => deviceOfCode(c) === dev);
      if (i >= 0) list[i] = code; else list.push(code);
    }
    this._rebuildIndex(); this._save();
    this.game.events.emit('input:rebind', { action, code, bindings: this.getBindings() });
    return true;
  }
  unbind(action, code) {
    const list = this.bindings[action];
    if (!list) return;
    const i = list.indexOf(code);
    if (i >= 0) { list.splice(i, 1); this._rebuildIndex(); this._save(); this.game.events.emit('input:rebind', { action, code: null, bindings: this.getBindings() }); }
  }
  resetBindings(action) {
    if (action) this.bindings[action] = [...DEFAULT_BINDINGS[action]];
    else this.bindings = cloneBindings();
    this._rebuildIndex(); this._save();
    this.game.events.emit('input:rebind', { action: action || null, code: null, bindings: this.getBindings() });
  }
  /**
   * Wait for the next key / mouse button / gamepad button and return its code.
   * Escape cancels (resolves null). opts.device: 'kbm'|'gamepad'|undefined (any).
   * opts.bindTo: action name -> automatically rebinds.
   */
  captureNext(opts = {}) {
    this.cancelCapture();
    return new Promise((resolve) => {
      this._capture = { device: opts.device, bindTo: opts.bindTo, slot: opts.slot, resolve, t: performance.now() };
    });
  }
  cancelCapture() { if (this._capture) { const c = this._capture; this._capture = null; c.resolve(null); } }
  get capturing() { return !!this._capture; }
  _tryCapture(code) {
    const c = this._capture;
    if (!c) return false;
    if (performance.now() - c.t < 120) return true; // ignore the click that started the capture
    if (code === 'Escape' || (code === 'Pad9' && c.device !== 'gamepad')) { this.cancelCapture(); return true; }
    if (c.device && deviceOfCode(code) !== c.device) return true;
    this._capture = null;
    if (c.bindTo) this.rebind(c.bindTo, code, c.slot);
    c.resolve(code);
    return true;
  }

  // ------------------------------------------------------------ settings
  getSettings() { return { ...this.settings }; }
  setSetting(key, value) {
    if (!(key in DEFAULT_SETTINGS)) return;
    this.settings[key] = value;
    this._save();
    if (key === 'touchControls') this._updateTouchVisibility();
    this.game.events.emit('input:settings', { key, value, settings: this.getSettings() });
  }
  resetSettings() { this.settings = { ...DEFAULT_SETTINGS }; this._save(); this._updateTouchVisibility(); this.game.events.emit('input:settings', { key: null, settings: this.getSettings() }); }

  // ------------------------------------------------------------ pointer lock / misc
  requestPointerLock() {
    const canvas = this._canvas();
    if (!canvas || this.pointerLocked || !this.pointerLockEnabled || this.lastDevice === 'touch') return;
    if (!canvas.requestPointerLock) { this._lockFailed = true; return; }
    try {
      const p = canvas.requestPointerLock({ unadjustedMovement: false });
      p?.catch?.(() => { this._lockFailed = true; });
    } catch { this._lockFailed = true; }
  }
  exitPointerLock() {
    this._intentionalUnlock = true;
    if (document.pointerLockElement) { try { document.exitPointerLock(); } catch { /* ignore */ } }
  }
  /** Allow/forbid auto pointer lock (e.g. photo mode UI wants the cursor). */
  setPointerLockEnabled(v) { this.pointerLockEnabled = !!v; if (!v) this.exitPointerLock(); }
  setEnabled(v) { this.enabled = !!v; }

  /** Gamepad rumble (and phone vibration on touch). strong/weak 0..1, duration ms. */
  vibrate(strong = 0.5, weak = 0.5, duration = 150) {
    if (!this.settings.vibration) return false;
    const k = this.settings.vibrationStrength ?? 1;
    if (this.gamepad.connected && this.lastDevice === 'gamepad') return this.gamepad.vibrate(strong * k, weak * k, duration);
    if (this.lastDevice === 'touch' && navigator.vibrate && Math.max(strong, weak) * k > 0.25) {
      try { return navigator.vibrate(Math.min(400, duration)); } catch { return false; }
    }
    return false;
  }
  stopVibration() { this.gamepad.stopVibration(); }

  // touch helpers
  get touchVisible() { return !!this.touch?.visible; }
  setTouchButtonVisible(action, v) { this.touch?.setButtonVisible(action, v); }
  setTouchButtonCooldown(action, v) { this.touch?.setButtonCooldown(action, v); }
  setTouchButtonLabel(action, text) { this.touch?.setButtonLabel(action, text); }

  // ------------------------------------------------------------ internals
  _canvas() { return this.game.renderer?.domElement || this.game.container?.querySelector('canvas'); }

  _setDevice(d) {
    if (d === this.lastDevice) return;
    const prev = this.lastDevice;
    this.lastDevice = d;
    if (d === 'touch') this.exitPointerLock();
    this._updateTouchVisibility();
    this.game.events.emit('input:device', { device: d, prev });
  }

  _rebuildIndex() {
    this._codeToActions.clear();
    for (const [a, codes] of Object.entries(this.bindings)) {
      for (const c of codes) {
        if (!this._codeToActions.has(c)) this._codeToActions.set(c, []);
        this._codeToActions.get(c).push(a);
      }
    }
  }
  _isBound(code) { return this._codeToActions.has(code); }

  _codeDown(code) {
    if (this._tryCapture(code)) return;
    if (this._down.has(code)) return;
    this._down.add(code);
    this._pressed.add(code);
    this._emitPressedFor(code);
  }
  _codeUp(code) {
    if (!this._down.has(code)) return;
    this._down.delete(code);
    this._released.add(code);
  }
  _emitPressedFor(code) {
    const acts = this._codeToActions.get(code);
    if (acts) for (const a of acts) this.game.events.emit('input:pressed', { action: a, code, device: deviceOfCode(code) });
  }

  _load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const d = JSON.parse(raw);
      if (d?.settings) for (const k of Object.keys(DEFAULT_SETTINGS)) if (k in d.settings) this.settings[k] = d.settings[k];
      if (d?.bindings) this.bindings = cloneBindings(Object.fromEntries(Object.entries(d.bindings).filter(([, v]) => Array.isArray(v))));
    } catch { /* ignore corrupt data */ }
  }
  _save() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify({ v: 1, settings: this.settings, bindings: this.bindings })); } catch { /* ignore */ }
  }

  _updateTouchVisibility() {
    if (!this.touch) return;
    const s = this.settings.touchControls;
    const want = s === 'on' || (s === 'auto' && this.touchCapable && this.lastDevice === 'touch');
    this.touch.setVisible(want && this.game.state.mode === 'playing');
  }

  _on(target, type, fn, opts) { target.addEventListener(type, fn, opts); this._listeners.push(() => target.removeEventListener(type, fn, opts)); }

  attach() {
    const g = this.game;
    const win = window;
    this._on(win, 'keydown', (e) => {
      if (isTypingTarget(e.target) && !this._capture) return;
      const code = e.code || e.key;
      if (!code) return;
      const gameplay = g.state.mode === 'playing' || e.target === document.body || e.target === document.documentElement;
      if (this._capture || (gameplay && (this._isBound(code) || code === 'Tab'))) {
        if (!(e.ctrlKey && !code.startsWith('Control')) && !e.metaKey && !/^F\d+$/.test(code)) e.preventDefault();
      }
      if (e.repeat) return;
      this._setDevice('kbm');
      if (code === 'Escape') {
        this._lastEscapeKey = performance.now();
        if (performance.now() - this._lastPauseInject < 350) return; // already handled via pointer-lock loss
      }
      this._codeDown(code);
    });
    this._on(win, 'keyup', (e) => {
      const code = e.code || e.key;
      if (code) this._codeUp(code);
    });
    this._on(win, 'blur', () => this._releaseAll());
    this._on(document, 'visibilitychange', () => { if (document.hidden) this._releaseAll(); });

    // mouse
    const container = g.container || document.body;
    this._on(win, 'mousedown', (e) => {
      if (e.pointerType === 'touch' || this._fromTouch) return;
      const onCanvas = e.target === this._canvas() || container.contains(e.target);
      const code = 'Mouse' + e.button;
      this._setDevice('kbm');
      if (this._capture) { this._tryCapture(code); e.preventDefault(); return; }
      if (!onCanvas && !this.pointerLocked) return; // clicks on UI are not gameplay input
      if (g.state.mode === 'playing' && !this.pointerLocked && this.pointerLockEnabled) {
        this.requestPointerLock();
        if (!this._lockFailed) { e.preventDefault(); return; } // the click that grabs the mouse is not an attack
      }
      this._codeDown(code);
    });
    this._on(win, 'mouseup', (e) => this._codeUp('Mouse' + e.button));
    this._on(win, 'mousemove', (e) => {
      this._mouse.x = e.clientX; this._mouse.y = e.clientY;
      if (this._fromTouch) return;
      const mx = e.movementX || 0, my = e.movementY || 0;
      if (this.pointerLocked) {
        // guard against browser spikes on lock/unlock
        if (Math.abs(mx) < 400 && Math.abs(my) < 400) { this._mouse.dx += mx; this._mouse.dy += my; }
        this._setDevice('kbm');
      } else {
        if (Math.abs(mx) + Math.abs(my) > 4) this._setDevice('kbm');
        // fallback: drag-look with a held button when pointer lock is unavailable
        if (this._lockFailed && g.state.mode === 'playing' && (this._down.has('Mouse0') || this._down.has('Mouse2'))) {
          this._mouse.dx += mx; this._mouse.dy += my;
        }
      }
    });
    this._on(win, 'wheel', (e) => {
      if (this._capture) { this._tryCapture(e.deltaY < 0 ? 'WheelUp' : 'WheelDown'); return; }
      if (!this.pointerLocked && !(container.contains(e.target))) return;
      const steps = e.deltaMode === 1 ? e.deltaY / 3 : e.deltaY / 100;
      this._mouse.wheel += Math.max(-3, Math.min(3, steps));
      const code = e.deltaY < 0 ? 'WheelUp' : 'WheelDown';
      this._pressed.add(code); this._released.add(code);
      this._emitPressedFor(code);
    }, { passive: true });
    this._on(container, 'contextmenu', (e) => e.preventDefault());

    // touch device detection (pointer events with touch type)
    this._on(win, 'pointerdown', (e) => {
      if (e.pointerType === 'touch') {
        this._fromTouch = true; clearTimeout(this._touchTimer);
        this._touchTimer = setTimeout(() => { this._fromTouch = false; }, 800);
        this.touchCapable = true;
        this._setDevice('touch');
      }
    }, { capture: true });
    this._on(win, 'touchstart', () => {
      this._fromTouch = true; clearTimeout(this._touchTimer);
      this._touchTimer = setTimeout(() => { this._fromTouch = false; }, 800);
    }, { passive: true, capture: true });

    // pointer lock
    this._on(document, 'pointerlockchange', () => {
      const locked = document.pointerLockElement === this._canvas() && !!document.pointerLockElement;
      const was = this.pointerLocked;
      this.pointerLocked = locked;
      if (locked) this._lockFailed = false;
      this._mouse.dx = 0; this._mouse.dy = 0;
      g.events.emit('input:pointerlock', { locked });
      if (was && !locked) {
        const intentional = this._intentionalUnlock;
        this._intentionalUnlock = false;
        // Browsers swallow Escape when leaving pointer lock: translate the unlock into a pause press.
        if (!intentional && g.state.mode === 'playing' && performance.now() - this._lastEscapeKey > 350) {
          this._lastPauseInject = performance.now();
          this._pressed.add('Escape'); this._released.add('Escape');
          this._emitPressedFor('Escape');
        }
      }
    });
    this._on(document, 'pointerlockerror', () => { this._lockFailed = true; });

    // gamepads
    this._on(win, 'gamepadconnected', (e) => {
      g.events.emit('input:gamepad', { connected: true, id: e.gamepad?.id });
      g.events.emit('ui:notify', { text: 'Controller verbunden', kind: 'info' });
      this.gamepad.poll(this.settings.deadzone);
      this._setDevice('gamepad');
    });
    this._on(win, 'gamepaddisconnected', (e) => {
      g.events.emit('input:gamepad', { connected: false, id: e.gamepad?.id });
      g.events.emit('ui:notify', { text: 'Controller getrennt', kind: 'warn' });
      if (this.lastDevice === 'gamepad') this._setDevice(this.touchCapable && !matchMedia?.('(pointer: fine)').matches ? 'touch' : 'kbm');
      if (g.state.mode === 'playing') {
        // safety: pause the game when the controller drops
        this._pressed.add('Pad9'); this._released.add('Pad9'); this._emitPressedFor('Pad9');
      }
    });

    // keyboard layout labels (Chromium)
    try { navigator.keyboard?.getLayoutMap?.().then((m) => { this._layout = m; }).catch(() => {}); } catch { /* ignore */ }

    // touch UI
    if (g.ui) {
      try {
        this.touch = new TouchControls(g.ui, {
          onDown: (a) => { if (this._capture) return; this._touchDown.add(a); this._touchPressed.add(a); g.events.emit('input:pressed', { action: a, code: 'Touch:' + a, device: 'touch' }); },
          onUp: (a) => { if (this._touchDown.delete(a)) this._touchReleased.add(a); },
          onActivity: () => this._setDevice('touch'),
        });
      } catch (e) { console.warn('[input] touch controls unavailable', e); }
    }
    if (this.touchCapable && !matchMedia?.('(pointer: fine)').matches) this.lastDevice = 'touch';
    this._updateTouchVisibility();
  }

  _releaseAll() {
    for (const c of this._down) this._released.add(c);
    this._down.clear();
    for (const a of this._touchDown) this._touchReleased.add(a);
    this._touchDown.clear();
    this.touch?.releaseAll();
  }

  _pollGamepad(raw) {
    const gp = this.gamepad;
    const pad = gp.poll(this.settings.deadzone);
    const next = new Set();
    if (pad) {
      for (let i = 0; i < gp.buttons.length; i++) {
        const thr = (i === 6 || i === 7) ? PAD_TRIGGER_THRESHOLD : 0.5;
        if (gp.buttons[i] > thr) next.add('Pad' + i);
      }
      const L = gp.rawLeft, R = gp.rawRight;
      if (L.y > PAD_STICK_DIGITAL) next.add('PadLUp');
      if (L.y < -PAD_STICK_DIGITAL) next.add('PadLDown');
      if (L.x < -PAD_STICK_DIGITAL) next.add('PadLLeft');
      if (L.x > PAD_STICK_DIGITAL) next.add('PadLRight');
      if (R.y > PAD_STICK_DIGITAL) next.add('PadRUp');
      if (R.y < -PAD_STICK_DIGITAL) next.add('PadRDown');
      if (R.x < -PAD_STICK_DIGITAL) next.add('PadRLeft');
      if (R.x > PAD_STICK_DIGITAL) next.add('PadRRight');
      if (gp.activity) this._setDevice('gamepad');
    }
    for (const c of next) {
      if (!this._padDown.has(c)) {
        if (this._capture) { if (/^Pad\d+$/.test(c)) this._tryCapture(c); continue; }
        this._pressed.add(c); this._emitPressedFor(c);
      }
    }
    for (const c of this._padDown) if (!next.has(c)) this._released.add(c);
    this._padDown = this._capture ? new Set() : next;
    // menu auto-repeat for held directions (stick / d-pad)
    this._repeatMenu(raw);
  }

  _repeatMenu(raw) {
    const dirs = ['menuUp', 'menuDown', 'menuLeft', 'menuRight'];
    this._rep ||= { action: null, t: 0 };
    const held = dirs.find((a) => this.down(a));
    if (!held) { this._rep.action = null; return; }
    if (this._rep.action !== held) { this._rep.action = held; this._rep.t = 0.42; return; }
    this._rep.t -= raw;
    if (this._rep.t <= 0) {
      this._rep.t = 0.09;
      for (const c of this.bindings[held]) if (this._down.has(c) || this._padDown.has(c)) { this._pressed.add(c); break; }
    }
  }

  update(dt, raw) {
    this._pollGamepad(raw);
    const s = this.settings;
    const gp = this.gamepad;

    // move axis: keyboard + gamepad + touch, clamped to unit length
    let mx = 0, my = 0;
    const kd = (a) => { for (const c of this.bindings[a]) if (this._down.has(c)) return true; return false; };
    if (kd('moveRight')) mx += 1;
    if (kd('moveLeft')) mx -= 1;
    if (kd('moveUp')) my += 1;
    if (kd('moveDown')) my -= 1;
    if (mx && my) { mx *= Math.SQRT1_2; my *= Math.SQRT1_2; }
    // d-pad directions are bound to abilities/menu, so gamepad movement is stick-only
    mx += gp.left.x; my += gp.left.y;
    if (this.touch?.visible) { mx += this.touch.move.x; my += this.touch.move.y; }
    const ml = Math.hypot(mx, my);
    if (ml > 1) { mx /= ml; my /= ml; }
    this._move.x = mx; this._move.y = my;

    // look delta (radians)
    const inv = s.invertY ? -1 : 1;
    let lx = this._mouse.dx * MOUSE_RAD_PER_PX * s.mouseSensitivity;
    let ly = -this._mouse.dy * MOUSE_RAD_PER_PX * s.mouseSensitivity * inv;
    this._mouse.dx = 0; this._mouse.dy = 0;
    if (gp.connected) {
      const padInv = (s.invertPadY ? -1 : 1);
      // aiming slows the stick for precision
      const aimK = this.down('aim') ? 0.55 : 1;
      const rx = gp.right.x, ry = gp.right.y;
      lx += rx * PAD_RAD_PER_SEC * s.padSensitivity * aimK * raw;
      ly += ry * PAD_RAD_PER_SEC * 0.7 * s.padSensitivity * aimK * raw * padInv;
    }
    if (this.touch) {
      const t = this.touch.consumeLook();
      lx += t.x * TOUCH_RAD_PER_PX * s.touchSensitivity;
      ly -= t.y * TOUCH_RAD_PER_PX * s.touchSensitivity * inv;
    }
    this._look.x = lx; this._look.y = ly;
  }

  /** Clear per-frame edges (called on 'frame', after every system has updated). */
  endFrame() {
    this._pressed.clear();
    this._released.clear();
    this._touchPressed.clear();
    this._touchReleased.clear();
    this._consumed.clear();
    this._mouse.wheel = 0;
  }

  /** State snapshot for debugging / tests. */
  debug() {
    const actions = {};
    for (const a of Object.keys(ACTIONS)) if (ACTIONS[a].kind === 'button' && this.down(a)) actions[a] = true;
    return { device: this.lastDevice, move: this.axis('move'), look: this.lookDelta(), down: actions,
      pointerLocked: this.pointerLocked, gamepad: this.gamepad.connected ? this.gamepad.id : null, touch: this.touchVisible };
  }

  dispose() {
    for (const off of this._listeners) off();
    this._listeners = [];
    this.touch?.dispose();
    this.exitPointerLock();
    this.stopVibration();
  }
}

let service = null;
const offs = [];

export default {
  name: 'input',
  order: 5,
  init(game) {
    service = new InputService(game);
    service.attach();
    game.provide('input', service);
    const ev = game.events;
    offs.push(ev.on('frame', () => service.endFrame()));
    offs.push(ev.on('mode', ({ mode }) => {
      service.cancelCapture();
      if (mode === 'playing') {
        if (service.lastDevice === 'kbm') service.requestPointerLock(); // works when triggered by a click (user gesture)
      } else if (service.pointerLocked) {
        service.exitPointerLock();
      }
      service._updateTouchVisibility();
      if (mode !== 'playing') service.stopVibration();
    }));
    // generic rumble requests + juice for core gameplay events
    const rumble = (s, w, d) => service.vibrate(s, w, d);
    offs.push(ev.on('input:rumble', (p = {}) => rumble(p.strong ?? 0.5, p.weak ?? 0.5, p.duration ?? 150)));
    offs.push(ev.on('player:damaged', (p = {}) => { const a = Math.min(1, (p.amount || 10) / 35); rumble(0.35 + a * 0.6, 0.5 + a * 0.4, 140 + a * 160); }));
    offs.push(ev.on('player:died', () => rumble(1, 1, 600)));
    offs.push(ev.on('vehicle:crash', (p = {}) => { const a = Math.min(1, (p.speed || 8) / 25); rumble(0.3 + a * 0.7, 0.3 + a * 0.5, 120 + a * 220); }));
    offs.push(ev.on('vehicle:mount', () => rumble(0.15, 0.35, 90)));
    offs.push(ev.on('combat:kill', () => rumble(0.2, 0.45, 80)));
    offs.push(ev.on('combat:hit', (p = {}) => { if (p.crit) rumble(0.25, 0.6, 70); }));
    offs.push(ev.on('boss:spawn', () => rumble(0.9, 0.4, 900)));
    offs.push(ev.on('night:start', () => rumble(0.4, 0.2, 500)));
    offs.push(ev.on('level:up', () => rumble(0.2, 0.7, 250)));
  },
  update(dt, game, rawDt) { service?.update(dt, rawDt ?? dt); },
  dispose() {
    for (const off of offs.splice(0)) off();
    service?.dispose();
    service = null;
  },
};
