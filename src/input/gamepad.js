// VESPERA input: gamepad polling (standard mapping), radial deadzones, rumble helper.

export function radialDeadzone(x, y, dz) {
  const len = Math.hypot(x, y);
  if (len <= dz || len === 0) return { x: 0, y: 0, len: 0 };
  const scaled = Math.min(1, (len - dz) / (1 - dz));
  // slight response curve for finer control near the center
  const curved = scaled * (0.35 + 0.65 * scaled);
  return { x: (x / len) * curved, y: (y / len) * curved, len: curved };
}

export class GamepadReader {
  constructor() {
    this.index = -1;
    this.id = '';
    this.style = 'xbox';
    this.connected = false;
    this.buttons = new Float32Array(17);     // analog value 0..1
    this.left = { x: 0, y: 0, len: 0 };       // after deadzone, y up = +1
    this.right = { x: 0, y: 0, len: 0 };
    this.rawLeft = { x: 0, y: 0 };
    this.rawRight = { x: 0, y: 0 };
    this.activity = false;                    // any meaningful input this poll
    this._rumbleUntil = 0;
    this._rumbleStrength = 0;
    this.supported = typeof navigator !== 'undefined' && typeof navigator.getGamepads === 'function';
  }

  _pick() {
    let pads;
    try { pads = navigator.getGamepads?.() || []; } catch { pads = []; }
    if (this.index >= 0 && pads[this.index]?.connected) return pads[this.index];
    for (const p of pads) if (p && p.connected) { this.index = p.index; return p; }
    this.index = -1;
    return null;
  }

  /** Read the active pad. Returns the Gamepad object (or null). */
  poll(deadzone = 0.15) {
    this.activity = false;
    if (!this.supported) return null;
    const pad = this._pick();
    if (!pad) {
      this.connected = false;
      this.buttons.fill(0);
      this.left = { x: 0, y: 0, len: 0 }; this.right = { x: 0, y: 0, len: 0 };
      return null;
    }
    this.connected = true;
    if (pad.id !== this.id) {
      this.id = pad.id;
      this.style = /054c|playstation|dualsense|dualshock|wireless controller/i.test(pad.id) ? 'playstation' : 'xbox';
    }
    const b = pad.buttons;
    for (let i = 0; i < this.buttons.length; i++) {
      const btn = b[i];
      const v = btn ? (typeof btn === 'object' ? (btn.pressed ? Math.max(btn.value, 1) : btn.value) : btn) : 0;
      // triggers are analog; treat as pressed above a threshold
      this.buttons[i] = v;
      if (v > 0.35) this.activity = true;
    }
    const a = pad.axes || [];
    this.rawLeft.x = a[0] || 0; this.rawLeft.y = -(a[1] || 0);
    this.rawRight.x = a[2] || 0; this.rawRight.y = -(a[3] || 0);
    this.left = radialDeadzone(this.rawLeft.x, this.rawLeft.y, deadzone);
    this.right = radialDeadzone(this.rawRight.x, this.rawRight.y, deadzone);
    if (this.left.len > 0.25 || this.right.len > 0.25) this.activity = true;
    return pad;
  }

  /**
   * Dual-motor rumble. strong = low-frequency motor, weak = high-frequency motor (0..1).
   * A weaker request does not cut off a stronger running one.
   */
  vibrate(strong = 0.5, weak = 0.5, duration = 150) {
    if (!this.supported || this.index < 0) return false;
    let pad;
    try { pad = navigator.getGamepads()[this.index]; } catch { return false; }
    const act = pad?.vibrationActuator;
    if (!act) {
      const h = pad?.hapticActuators?.[0];
      if (h?.pulse) { try { h.pulse(Math.max(strong, weak), duration); return true; } catch { return false; } }
      return false;
    }
    const now = performance.now();
    const s = Math.max(strong, weak);
    if (now < this._rumbleUntil && s < this._rumbleStrength * 0.8) return false;
    this._rumbleUntil = now + duration;
    this._rumbleStrength = s;
    try {
      const p = act.playEffect?.(act.type || 'dual-rumble', {
        startDelay: 0, duration: Math.max(1, Math.min(5000, duration)),
        strongMagnitude: clamp01(strong), weakMagnitude: clamp01(weak),
      });
      p?.catch?.(() => {});
      return true;
    } catch { return false; }
  }

  stopVibration() {
    this._rumbleUntil = 0; this._rumbleStrength = 0;
    try {
      const pad = navigator.getGamepads()[this.index];
      pad?.vibrationActuator?.reset?.()?.catch?.(() => {});
    } catch { /* ignore */ }
  }
}

function clamp01(v) { return Math.max(0, Math.min(1, Number(v) || 0)); }
