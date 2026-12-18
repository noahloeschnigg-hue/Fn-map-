# Input (`src/systems/input.js`, order 5, service `input`)

Unified action map over keyboard + mouse (pointer lock), gamepad (standard mapping) and touch
(virtual joystick + action buttons). Helpers: `src/input/bindings.js`, `src/input/gamepad.js`, `src/input/touch.js`.

```js
const input = game.get('input');            // order 5: available to every later system
const m = input.axis('move');               // {x, y}: x = right, y = forward, length <= 1
const l = input.lookDelta();                // {x, y} radians THIS frame: x = yaw right, y = pitch up
if (input.pressed('jump')) ...              // edge, true for exactly one frame
if (input.down('sprint')) ...               // held
const t = input.value('attack');            // 0..1 analog (gamepad triggers), keys 0/1
```

Edges (`pressed`/`released`/`wheel`) are cleared on the `frame` event, i.e. after all systems updated,
so every system sees the same edges in its `update`. Gameplay queries work while paused (`dt` = 0),
so menus/UI can read them too.

## Actions
Gameplay: `move` (axis), `look` (axis), `sprint` (also scooter boost), `jump`, `attack`, `aim`, `beam` (lantern),
`flare`, `interact`, `mount`, `dodge`, `pause`, `map`, `photo`, `ability1`, `ability2`, `ability3`.
Menu: `menuUp`, `menuDown`, `menuLeft`, `menuRight` (auto-repeat when held), `confirm`, `back`, `tabPrev`, `tabNext`.
Move keys are rebindable as `moveUp`, `moveDown`, `moveLeft`, `moveRight`.

| action | keyboard/mouse | gamepad (Xbox / PS) | touch |
|---|---|---|---|
| move | WASD / arrows | left stick | floating joystick (left) |
| look | mouse (pointer lock) | right stick | drag on right half |
| sprint | Shift | LS / L3 | Boost button, or push joystick past the ring |
| jump | Space | A / ✕ | Springen |
| attack | LMB | RT / R2 | Angriff |
| aim | RMB | LT / L2 | Zielen |
| beam | Q | RB / R1 | Licht |
| flare | G | LB / L1 | Fackel |
| interact | E | X / □ | Aktion |
| mount | F | Y / △ | Roller |
| dodge | C, Ctrl | B / ○ | Ausweichen |
| pause | Esc | Menu / Options | top-right ⏸ |
| map | M, Tab | View / Create | top-right |
| photo | P | RS / R3 | top-right |
| ability1-3 | 1-3 | D-pad ← ↑ → | 1 2 3 |
| confirm / back | Enter, Space / Esc, Backspace | A / B | — |

The D-pad does not move the character (it is used for abilities and menus).

## Service API (`game.get('input')`)
Queries
- `axis('move'|'look')`, `down(a)`, `pressed(a)`, `released(a)`, `value(a)`, `lookDelta()`
- `wheel()` – wheel steps this frame (+ = down/zoom out); `mousePosition()` – client px
- `codeDown(code)`, `codePressed(code)` – raw codes (`'KeyW'`, `'Mouse0'`, `'Pad0'`, `'PadLUp'`, ...)
- `consume(a)` – swallow an action's press edge for the rest of this frame (e.g. UI handled `pause`/`back`)
- `lastDevice` – `'kbm' | 'gamepad' | 'touch'`; `padStyle` – `'xbox' | 'playstation'`; `gamepadConnected`
- `pointerLocked`, `touchVisible`, `debug()`

Prompts / labels (German)
- `label(action, device = lastDevice, {short})` → e.g. `'E'`, `'Leertaste'`, `'A'`, `'✕'`, `'LMT'`
- `prompt(action, text?)` → `'[E] Interagieren'` (touch: just the text)
- `labelForCode(code, short)`

Rebinding (persisted in `localStorage['vespera.input.v1']`)
- `listRebindable()` → `[{action, label, menu, codes}]`
- `getBindings()`, `rebind(action, code, slot?)` (removes the code from other gameplay actions; menu actions are separate),
  `unbind(action, code)`, `resetBindings(action?)`
- `captureNext({device?: 'kbm'|'gamepad', bindTo?: action, slot?}) → Promise<code|null>` – next key / mouse button / pad button;
  Esc cancels (null). `cancelCapture()`, `capturing`

Settings (persisted): `getSettings()`, `setSetting(key, value)`, `resetSettings()`
- `mouseSensitivity` (1), `padSensitivity` (1), `touchSensitivity` (1), `invertY` (false), `invertPadY` (false),
  `deadzone` (0.15, radial with response curve), `vibration` (true), `vibrationStrength` (1),
  `touchControls` (`'auto'|'on'|'off'`; auto = only on touch devices while the last device is touch), `holdToAim` (true; hint for consumers)

Control
- `requestPointerLock()`, `exitPointerLock()`, `setPointerLockEnabled(bool)` (e.g. photo-mode UI that needs the cursor)
- `setEnabled(bool)` – when false gameplay queries return neutral values (menu actions and `pause` still work)
- `vibrate(strong, weak, ms)` – gamepad dual-rumble (or phone vibration on touch); `stopVibration()`
- Touch: `setTouchButtonVisible(action, bool)`, `setTouchButtonCooldown(action, bool)`, `setTouchButtonLabel(action, text)`

## Behaviour
- Pointer lock is requested on a canvas click while `mode === 'playing'` (that click is not an attack) and when mode
  switches to `playing`; released when leaving `playing`. If the browser drops the lock (user pressed Esc) while
  playing, a `pause` press is injected (deduplicated with a real Esc keydown). If pointer lock is unavailable, look
  falls back to dragging with a held mouse button.
- Clicks on `#ui` elements are not gameplay input. Bound keys call `preventDefault` only while playing.
- Gamepad disconnect while playing injects a `pause` press. Gamepad aim (`aim` held) slows the right stick to 55 %.
- Window blur releases every held key.
- Touch controls live in `#ui > .vx-touch` (z-index 5), only visible in `playing` mode.

## Events
Emits
- `input:device {device, prev}` – last used device changed
- `input:pressed {action, code, device}` – an action's press edge (fires immediately on the DOM event)
- `input:rebind {action, code, bindings}`, `input:settings {key, value, settings}`
- `input:pointerlock {locked}`, `input:gamepad {connected, id}`
- `ui:notify` – "Controller verbunden" / "Controller getrennt"

Listens
- `frame` (clears edges), `mode` (pointer lock, touch visibility)
- `input:rumble {strong, weak, duration}` – generic rumble request for any system
- Auto rumble on `player:damaged`, `player:died`, `vehicle:crash`, `vehicle:mount`, `combat:kill`, `combat:hit {crit}`,
  `boss:spawn`, `night:start`, `level:up`

No `game.state` keys are written.
