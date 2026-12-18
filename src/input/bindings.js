// VESPERA input: action list, default bindings and German display labels.
// Binding codes:
//   keyboard  -> KeyboardEvent.code       e.g. 'KeyW', 'Space', 'ShiftLeft'
//   mouse     -> 'Mouse0' (left) 'Mouse1' (middle) 'Mouse2' (right) 'Mouse3' 'Mouse4', 'WheelUp', 'WheelDown'
//   gamepad   -> 'Pad0'..'Pad16' (standard mapping buttons),
//                'PadLUp' 'PadLDown' 'PadLLeft' 'PadLRight' (left stick as digital, for menus)
//                'PadRUp' 'PadRDown' 'PadRLeft' 'PadRRight' (right stick as digital)

/** All actions. `kind`: 'button' (down/pressed/released) or 'axis' (vec2). */
export const ACTIONS = {
  move:      { kind: 'axis',   label: 'Bewegen' },
  look:      { kind: 'axis',   label: 'Umsehen' },
  sprint:    { kind: 'button', label: 'Sprinten / Boost' },
  jump:      { kind: 'button', label: 'Springen' },
  attack:    { kind: 'button', label: 'Angriff' },
  aim:       { kind: 'button', label: 'Zielen' },
  beam:      { kind: 'button', label: 'Laternenstrahl' },
  flare:     { kind: 'button', label: 'Leuchtfackel' },
  interact:  { kind: 'button', label: 'Interagieren' },
  mount:     { kind: 'button', label: 'Roller auf-/absteigen' },
  dodge:     { kind: 'button', label: 'Ausweichen' },
  pause:     { kind: 'button', label: 'Pause' },
  map:       { kind: 'button', label: 'Karte' },
  photo:     { kind: 'button', label: 'Fotomodus' },
  ability1:  { kind: 'button', label: 'Fähigkeit 1' },
  ability2:  { kind: 'button', label: 'Fähigkeit 2' },
  ability3:  { kind: 'button', label: 'Fähigkeit 3' },
  // Menu navigation (used by UI screens)
  menuUp:    { kind: 'button', label: 'Menü hoch', menu: true },
  menuDown:  { kind: 'button', label: 'Menü runter', menu: true },
  menuLeft:  { kind: 'button', label: 'Menü links', menu: true },
  menuRight: { kind: 'button', label: 'Menü rechts', menu: true },
  confirm:   { kind: 'button', label: 'Bestätigen', menu: true },
  back:      { kind: 'button', label: 'Zurück', menu: true },
  tabPrev:   { kind: 'button', label: 'Reiter links', menu: true },
  tabNext:   { kind: 'button', label: 'Reiter rechts', menu: true },
};

/** Directional keys for the move axis (rebindable like buttons). */
export const MOVE_DIRS = ['moveUp', 'moveDown', 'moveLeft', 'moveRight'];
export const MOVE_DIR_LABELS = { moveUp: 'Vorwärts', moveDown: 'Rückwärts', moveLeft: 'Links', moveRight: 'Rechts' };

// Standard gamepad: 0 A/✕ 1 B/○ 2 X/□ 3 Y/△ 4 LB 5 RB 6 LT 7 RT 8 Back 9 Start 10 LS 11 RS 12-15 D-pad ↑↓←→ 16 Home
export const DEFAULT_BINDINGS = {
  moveUp:    ['KeyW', 'ArrowUp'],
  moveDown:  ['KeyS', 'ArrowDown'],
  moveLeft:  ['KeyA', 'ArrowLeft'],
  moveRight: ['KeyD', 'ArrowRight'],
  sprint:    ['ShiftLeft', 'ShiftRight', 'Pad10'],
  jump:      ['Space', 'Pad0'],
  attack:    ['Mouse0', 'Pad7'],
  aim:       ['Mouse2', 'Pad6'],
  beam:      ['KeyQ', 'Pad5'],
  flare:     ['KeyG', 'Pad4'],
  interact:  ['KeyE', 'Pad2'],
  mount:     ['KeyF', 'Pad3'],
  dodge:     ['KeyC', 'ControlLeft', 'Pad1'],
  pause:     ['Escape', 'Pad9'],
  map:       ['KeyM', 'Tab', 'Pad8'],
  photo:     ['KeyP', 'Pad11'],
  ability1:  ['Digit1', 'Pad14'],
  ability2:  ['Digit2', 'Pad12'],
  ability3:  ['Digit3', 'Pad15'],
  menuUp:    ['ArrowUp', 'KeyW', 'Pad12', 'PadLUp'],
  menuDown:  ['ArrowDown', 'KeyS', 'Pad13', 'PadLDown'],
  menuLeft:  ['ArrowLeft', 'KeyA', 'Pad14', 'PadLLeft'],
  menuRight: ['ArrowRight', 'KeyD', 'Pad15', 'PadLRight'],
  confirm:   ['Enter', 'Space', 'Pad0'],
  back:      ['Escape', 'Backspace', 'Pad1'],
  tabPrev:   ['KeyQ', 'Pad4'],
  tabNext:   ['KeyE', 'Pad5'],
};

export function cloneBindings(b = DEFAULT_BINDINGS) {
  const o = {};
  for (const k of Object.keys(DEFAULT_BINDINGS)) o[k] = [...(b[k] || DEFAULT_BINDINGS[k])];
  return o;
}

export function deviceOfCode(code) {
  if (!code) return null;
  if (code.startsWith('Pad')) return 'gamepad';
  if (code.startsWith('Mouse') || code.startsWith('Wheel')) return 'kbm';
  if (code.startsWith('Touch')) return 'touch';
  return 'kbm';
}

const KEY_LABELS = {
  Space: 'Leertaste', ShiftLeft: 'Umschalt', ShiftRight: 'Umschalt rechts', ControlLeft: 'Strg', ControlRight: 'Strg rechts',
  AltLeft: 'Alt', AltRight: 'Alt Gr', Escape: 'Esc', Enter: 'Eingabe', NumpadEnter: 'Eingabe', Tab: 'Tab', Backspace: 'Rücktaste',
  CapsLock: 'Feststell', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Delete: 'Entf', Insert: 'Einfg',
  Home: 'Pos1', End: 'Ende', PageUp: 'Bild↑', PageDown: 'Bild↓', MetaLeft: 'Win', MetaRight: 'Win',
  Mouse0: 'Linke Maustaste', Mouse1: 'Mittlere Maustaste', Mouse2: 'Rechte Maustaste', Mouse3: 'Maustaste 4', Mouse4: 'Maustaste 5',
  WheelUp: 'Mausrad hoch', WheelDown: 'Mausrad runter',
};
const KEY_SHORT = { Mouse0: 'LMT', Mouse1: 'MMT', Mouse2: 'RMT', Mouse3: 'M4', Mouse4: 'M5', WheelUp: 'Rad↑', WheelDown: 'Rad↓', Space: 'Leer' };

const PAD_XBOX = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'Ansicht', 'Menü', 'LS', 'RS', 'Steuerkreuz ↑', 'Steuerkreuz ↓', 'Steuerkreuz ←', 'Steuerkreuz →', 'Home'];
const PAD_PS = ['✕', '○', '□', '△', 'L1', 'R1', 'L2', 'R2', 'Create', 'Options', 'L3', 'R3', 'Steuerkreuz ↑', 'Steuerkreuz ↓', 'Steuerkreuz ←', 'Steuerkreuz →', 'PS'];
const PAD_STICK = { PadLUp: 'L-Stick ↑', PadLDown: 'L-Stick ↓', PadLLeft: 'L-Stick ←', PadLRight: 'L-Stick →',
  PadRUp: 'R-Stick ↑', PadRDown: 'R-Stick ↓', PadRLeft: 'R-Stick ←', PadRRight: 'R-Stick →' };

/**
 * Human readable (German) label for a binding code.
 * @param {string} code
 * @param {{padStyle?:'xbox'|'playstation', layout?:Map<string,string>, short?:boolean}} [opt]
 */
export function labelForCode(code, opt = {}) {
  if (!code) return '—';
  if (code.startsWith('Pad')) {
    if (PAD_STICK[code]) return PAD_STICK[code];
    const i = Number(code.slice(3));
    const names = opt.padStyle === 'playstation' ? PAD_PS : PAD_XBOX;
    let n = names[i] ?? `Taste ${i}`;
    if (opt.short) n = n.replace('Steuerkreuz ', '');
    return n;
  }
  if (opt.short && KEY_SHORT[code]) return KEY_SHORT[code];
  if (KEY_LABELS[code]) return KEY_LABELS[code];
  const fromLayout = opt.layout?.get?.(code);
  if (fromLayout) return fromLayout.length === 1 ? fromLayout.toUpperCase() : fromLayout;
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Numpad')) return 'Num ' + code.slice(6);
  return code;
}
