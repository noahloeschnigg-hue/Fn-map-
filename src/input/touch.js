// VESPERA input: on-screen touch controls (floating virtual joystick left, action cluster right,
// drag-to-look on the right half). Built with DOM + inline SVG, injected into #ui.

const ICONS = {
  attack: '<path d="M6 30 L24 12 L28 4 L20 8 L2 26 Z M4 22 L10 28 M2 30 L6 26" />',
  jump: '<path d="M16 4 L26 16 H20 V28 H12 V16 H6 Z" />',
  beam: '<path d="M12 6 H20 L22 12 H10 Z M11 12 H21 V22 H11 Z M13 22 H19 V26 H13 Z" /><path d="M23 14 L30 9 M23 17 H31 M23 20 L30 25" />',
  flare: '<path d="M16 3 C21 10 24 13 24 19 A8 8 0 0 1 8 19 C8 14 11 12 12 7 C14 11 15 12 16 13 C17 9 16 6 16 3 Z" />',
  dodge: '<path d="M4 10 H18 M2 16 H22 M4 22 H18" /><path d="M20 8 L28 16 L20 24" />',
  interact: '<path d="M10 28 V14 A2 2 0 0 1 14 14 V20 V8 A2 2 0 0 1 18 8 V19 V10 A2 2 0 0 1 22 10 V20 V13 A2 2 0 0 1 26 13 V22 C26 26 23 29 19 29 H14 C12 29 11 28 10 28 Z" />',
  mount: '<circle cx="8" cy="23" r="4"/><circle cx="25" cy="23" r="4"/><path d="M8 23 H16 L20 13 H25 M20 13 L18 7 H14 M16 23 C17 18 21 17 25 19" />',
  sprint: '<path d="M18 3 L7 18 H15 L13 29 L25 13 H17 Z" />',
  aim: '<circle cx="16" cy="16" r="9"/><path d="M16 2 V9 M16 23 V30 M2 16 H9 M23 16 H30" /><circle cx="16" cy="16" r="1.5"/>',
  pause: '<path d="M10 7 V25 M22 7 V25" />',
  map: '<path d="M3 7 L11 4 L21 8 L29 5 V25 L21 28 L11 24 L3 27 Z M11 4 V24 M21 8 V28" />',
  photo: '<path d="M4 10 H10 L12 6 H20 L22 10 H28 V26 H4 Z" /><circle cx="16" cy="17" r="5"/>',
  ability1: '<text x="16" y="22" text-anchor="middle" font-size="16" font-weight="700" stroke="none" fill="currentColor">1</text>',
  ability2: '<text x="16" y="22" text-anchor="middle" font-size="16" font-weight="700" stroke="none" fill="currentColor">2</text>',
  ability3: '<text x="16" y="22" text-anchor="middle" font-size="16" font-weight="700" stroke="none" fill="currentColor">3</text>',
};

// position: right/bottom in px from the bottom-right corner, size in px
const BUTTONS = [
  { action: 'attack',   label: 'Angriff',  r: 34,  b: 40,  s: 92, main: true },
  { action: 'jump',     label: 'Springen', r: 142, b: 26,  s: 64 },
  { action: 'dodge',    label: 'Ausweichen', r: 140, b: 108, s: 58 },
  { action: 'beam',     label: 'Licht',    r: 96,  b: 158, s: 62, hold: true },
  { action: 'flare',    label: 'Fackel',   r: 24,  b: 160, s: 58 },
  { action: 'sprint',   label: 'Boost',    r: 222, b: 30,  s: 58, hold: true },
  { action: 'interact', label: 'Aktion',   r: 218, b: 112, s: 54 },
  { action: 'mount',    label: 'Roller',   r: 190, b: 186, s: 54 },
  { action: 'aim',      label: 'Zielen',   r: 28,  b: 236, s: 50, hold: true },
  { action: 'ability1', label: '',         r: 128, b: 240, s: 44, small: true },
  { action: 'ability2', label: '',         r: 178, b: 254, s: 44, small: true },
  { action: 'ability3', label: '',         r: 228, b: 268, s: 44, small: true },
];
const TOP_BUTTONS = [
  { action: 'photo', label: 'Foto' },
  { action: 'map',   label: 'Karte' },
  { action: 'pause', label: 'Pause' },
];

const CSS = `
#ui .vx-touch { position: absolute; inset: 0; pointer-events: none; z-index: 5; user-select: none; -webkit-user-select: none;
  -webkit-touch-callout: none; font-family: system-ui, sans-serif; opacity: 0; transition: opacity .35s ease; }
#ui .vx-touch.vx-on { opacity: 1; }
#ui .vx-touch.vx-off { display: none; }
#ui .vx-touch .vx-zone { position: absolute; pointer-events: auto; touch-action: none; }
#ui .vx-touch .vx-zone-move { left: 0; bottom: 0; width: 42%; height: 72%; }
#ui .vx-touch .vx-zone-look { right: 0; top: 0; width: 58%; height: 100%; }
#ui .vx-touch .vx-stick { position: absolute; width: 150px; height: 150px; margin: -75px 0 0 -75px; border-radius: 50%;
  pointer-events: none; left: 120px; top: calc(100% - 140px); transition: opacity .25s ease, transform .25s ease; opacity: .45;
  background: radial-gradient(circle at 50% 50%, rgba(255,236,200,.10) 0 52%, rgba(255,226,170,.18) 53% 60%, rgba(20,16,30,.0) 61%);
  border: 2px solid rgba(255,220,160,.45); box-shadow: 0 0 24px rgba(242,194,123,.15), inset 0 0 18px rgba(0,0,0,.25); }
#ui .vx-touch .vx-stick.vx-active { opacity: 1; transition: opacity .08s ease; }
#ui .vx-touch .vx-stick.vx-sprint { border-color: rgba(255,190,90,.95); box-shadow: 0 0 34px rgba(255,170,60,.55), inset 0 0 18px rgba(255,170,60,.2); }
#ui .vx-touch .vx-knob { position: absolute; left: 50%; top: 50%; width: 64px; height: 64px; margin: -32px 0 0 -32px; border-radius: 50%;
  background: radial-gradient(circle at 38% 32%, rgba(255,250,235,.95), rgba(242,194,123,.85) 55%, rgba(200,130,60,.85));
  box-shadow: 0 4px 14px rgba(0,0,0,.35), 0 0 18px rgba(242,194,123,.45); }
#ui .vx-touch .vx-btn { position: absolute; pointer-events: auto; touch-action: none; border-radius: 50%; box-sizing: border-box;
  display: flex; flex-direction: column; align-items: center; justify-content: center; color: #fff6e6;
  background: radial-gradient(circle at 50% 35%, rgba(60,48,70,.55), rgba(18,14,26,.62));
  border: 2px solid rgba(242,194,123,.55); box-shadow: 0 3px 12px rgba(0,0,0,.35), inset 0 1px 0 rgba(255,255,255,.12);
  backdrop-filter: blur(4px); -webkit-backdrop-filter: blur(4px); transition: transform .08s ease, background .12s ease, opacity .25s ease, box-shadow .12s ease; }
#ui .vx-touch .vx-btn svg { width: 46%; height: 46%; fill: none; stroke: currentColor; stroke-width: 2.2; stroke-linecap: round; stroke-linejoin: round; }
#ui .vx-touch .vx-btn.vx-main { border-width: 3px; border-color: rgba(255,214,150,.85);
  background: radial-gradient(circle at 50% 30%, rgba(232,164,92,.65), rgba(120,60,30,.6)); }
#ui .vx-touch .vx-btn.vx-small { border-width: 1.5px; }
#ui .vx-touch .vx-btn span { font-size: 9px; letter-spacing: .06em; text-transform: uppercase; margin-top: 1px; opacity: .85; font-weight: 600; }
#ui .vx-touch .vx-btn.vx-down { transform: scale(.9); background: radial-gradient(circle at 50% 35%, rgba(255,214,150,.75), rgba(232,164,92,.55));
  box-shadow: 0 0 22px rgba(255,190,100,.65); color: #2a1a10; }
#ui .vx-touch .vx-btn.vx-hidden { opacity: 0; pointer-events: none; }
#ui .vx-touch .vx-btn.vx-cooldown { opacity: .45; }
#ui .vx-touch .vx-top { position: absolute; top: 12px; right: 12px; display: flex; gap: 10px; pointer-events: none; }
#ui .vx-touch .vx-top .vx-btn { position: relative; width: 46px; height: 46px; border-radius: 14px; }
#ui .vx-touch .vx-top .vx-btn span { display: none; }
@media (max-height: 460px) { #ui .vx-touch .vx-cluster { transform: scale(.78); transform-origin: 100% 100%; } }
#ui .vx-touch .vx-cluster { position: absolute; right: 0; bottom: 0; width: 320px; height: 330px; pointer-events: none; }
`;

export class TouchControls {
  /**
   * @param {HTMLElement} parent #ui element
   * @param {{onDown:(a:string)=>void, onUp:(a:string)=>void, onActivity:()=>void}} cb
   */
  constructor(parent, cb) {
    this.cb = cb;
    this.move = { x: 0, y: 0 };
    this.look = { x: 0, y: 0 };      // accumulated px since last consume
    this.stickSprint = false;
    this.visible = false;
    this.buttons = new Map();
    this._pointers = new Map();     // pointerId -> {kind, ...}
    this.radius = 58;

    if (!document.getElementById('vx-touch-css')) {
      const st = document.createElement('style');
      st.id = 'vx-touch-css';
      st.textContent = CSS;
      document.head.appendChild(st);
    }
    const root = this.root = document.createElement('div');
    root.className = 'vx-touch vx-off';
    root.setAttribute('aria-hidden', 'true');

    const moveZone = document.createElement('div');
    moveZone.className = 'vx-zone vx-zone-move';
    const lookZone = document.createElement('div');
    lookZone.className = 'vx-zone vx-zone-look';
    root.append(lookZone, moveZone);

    this.stick = document.createElement('div');
    this.stick.className = 'vx-stick';
    this.knob = document.createElement('div');
    this.knob.className = 'vx-knob';
    this.stick.appendChild(this.knob);
    root.appendChild(this.stick);

    const cluster = document.createElement('div');
    cluster.className = 'vx-cluster';
    for (const d of BUTTONS) cluster.appendChild(this._makeButton(d, false));
    root.appendChild(cluster);
    const top = document.createElement('div');
    top.className = 'vx-top';
    for (const d of TOP_BUTTONS) top.appendChild(this._makeButton(d, true));
    root.appendChild(top);

    // joystick
    moveZone.addEventListener('pointerdown', (e) => this._stickStart(e, moveZone));
    lookZone.addEventListener('pointerdown', (e) => this._lookStart(e, lookZone));
    const move = (e) => this._pointerMove(e);
    const end = (e) => this._pointerEnd(e);
    for (const z of [moveZone, lookZone]) {
      z.addEventListener('pointermove', move);
      z.addEventListener('pointerup', end);
      z.addEventListener('pointercancel', end);
      z.addEventListener('lostpointercapture', end);
    }
    root.addEventListener('contextmenu', (e) => e.preventDefault());
    parent.appendChild(root);
  }

  _makeButton(d, isTop) {
    const el = document.createElement('div');
    el.className = 'vx-btn' + (d.main ? ' vx-main' : '') + (d.small ? ' vx-small' : '');
    el.dataset.action = d.action;
    if (!isTop) {
      el.style.right = d.r + 'px'; el.style.bottom = d.b + 'px';
      el.style.width = el.style.height = d.s + 'px';
    }
    el.innerHTML = `<svg viewBox="0 0 32 32">${ICONS[d.action] || ''}</svg>` + (d.label ? `<span>${d.label}</span>` : '');
    const down = (e) => {
      e.preventDefault(); e.stopPropagation();
      try { el.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      this.cb.onActivity?.();
      if (el.classList.contains('vx-down')) return;
      el.classList.add('vx-down');
      this.cb.onDown(d.action);
    };
    const up = (e) => {
      e?.preventDefault?.();
      if (!el.classList.contains('vx-down')) return;
      el.classList.remove('vx-down');
      this.cb.onUp(d.action);
    };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('lostpointercapture', up);
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    this.buttons.set(d.action, el);
    return el;
  }

  _stickStart(e, zone) {
    e.preventDefault();
    this.cb.onActivity?.();
    try { zone.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    const rect = this.root.getBoundingClientRect();
    const cx = e.clientX - rect.left, cy = e.clientY - rect.top;
    this._pointers.set(e.pointerId, { kind: 'stick', cx, cy, rect });
    this.stick.style.left = cx + 'px';
    this.stick.style.top = cy + 'px';
    this.stick.classList.add('vx-active');
    this._setKnob(0, 0);
  }

  _lookStart(e, zone) {
    e.preventDefault();
    this.cb.onActivity?.();
    try { zone.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    this._pointers.set(e.pointerId, { kind: 'look', x: e.clientX, y: e.clientY });
  }

  _pointerMove(e) {
    const p = this._pointers.get(e.pointerId);
    if (!p) return;
    e.preventDefault();
    if (p.kind === 'look') {
      this.look.x += e.clientX - p.x;
      this.look.y += e.clientY - p.y;
      p.x = e.clientX; p.y = e.clientY;
      return;
    }
    let dx = e.clientX - p.rect.left - p.cx;
    let dy = e.clientY - p.rect.top - p.cy;
    const len = Math.hypot(dx, dy);
    const R = this.radius;
    const sprint = len > R * 1.35;
    if (sprint !== this.stickSprint) {
      this.stickSprint = sprint;
      this.stick.classList.toggle('vx-sprint', sprint);
    }
    // stick follows the finger if dragged far beyond the ring (floating joystick)
    if (len > R * 1.9) {
      const k = (len - R * 1.9) / len;
      p.cx += dx * k; p.cy += dy * k;
      dx -= dx * k; dy -= dy * k;
      this.stick.style.left = p.cx + 'px';
      this.stick.style.top = p.cy + 'px';
    }
    const l2 = Math.hypot(dx, dy);
    const cl = Math.min(l2, R);
    const nx = l2 > 0 ? (dx / l2) * cl : 0, ny = l2 > 0 ? (dy / l2) * cl : 0;
    this._setKnob(nx, ny);
    let mx = nx / R, my = -ny / R;
    const m = Math.hypot(mx, my);
    if (m < 0.12) { mx = 0; my = 0; } else { const s = (m - 0.12) / 0.88 / m; mx *= s; my *= s; }
    this.move.x = mx; this.move.y = my;
  }

  _pointerEnd(e) {
    const p = this._pointers.get(e.pointerId);
    if (!p) return;
    this._pointers.delete(e.pointerId);
    if (p.kind === 'stick') this._resetStick();
  }

  _resetStick() {
    this.move.x = 0; this.move.y = 0;
    this.stickSprint = false;
    this.stick.classList.remove('vx-active', 'vx-sprint');
    this._setKnob(0, 0);
  }

  _setKnob(x, y) { this.knob.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`; }

  consumeLook() { const l = { x: this.look.x, y: this.look.y }; this.look.x = 0; this.look.y = 0; return l; }

  setVisible(v) {
    if (v === this.visible) return;
    this.visible = v;
    if (v) {
      this.root.classList.remove('vx-off');
      requestAnimationFrame(() => this.root.classList.add('vx-on'));
    } else {
      this.root.classList.remove('vx-on');
      this.root.classList.add('vx-off');
      this.releaseAll();
    }
  }

  releaseAll() {
    this._pointers.clear();
    this._resetStick();
    this.look.x = 0; this.look.y = 0;
    for (const [action, el] of this.buttons) {
      if (el.classList.contains('vx-down')) { el.classList.remove('vx-down'); this.cb.onUp(action); }
    }
  }

  setButtonVisible(action, v) { this.buttons.get(action)?.classList.toggle('vx-hidden', !v); }
  setButtonCooldown(action, v) { this.buttons.get(action)?.classList.toggle('vx-cooldown', !!v); }
  setButtonLabel(action, text) {
    const s = this.buttons.get(action)?.querySelector('span');
    if (s) s.textContent = text;
  }

  dispose() { this.releaseAll(); this.root.remove(); }
}
