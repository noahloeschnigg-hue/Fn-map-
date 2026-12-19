// Trauma-based screen shake (Squirrel Eiserloh, GDC 2016) with Perlin noise.
// trauma 0..1 decays linearly; the visible shake is trauma^2 so small hits stay subtle and big ones punch.
import { fbm1 } from './noise.js';
import { clamp } from './math.js';

export class Shaker {
  constructor() {
    this.trauma = 0;
    this.decay = 1.25;         // trauma per second
    this.intensity = 1;        // user setting (accessibility), 0 disables
    this.maxYaw = 0.055;       // rad
    this.maxPitch = 0.045;
    this.maxRoll = 0.07;
    this.maxOffset = 0.22;     // m
    this.frequency = 17;       // noise speed
    this.time = 0;
    this.sustain = [];         // [{amount, until}] holds trauma at >= amount for a while
    this.continuous = new Map(); // key -> amount (e.g. engine rumble); added every frame, not accumulated
    this.out = { yaw: 0, pitch: 0, roll: 0, x: 0, y: 0, z: 0, amount: 0 };
  }

  add(amount, duration = 0) {
    if (!(amount > 0)) return;
    this.trauma = clamp(this.trauma + amount, 0, 1);
    if (duration > 0) this.sustain.push({ amount: clamp(amount, 0, 1), until: this.time + duration });
  }

  setContinuous(key, amount) {
    if (amount > 0.0001) this.continuous.set(key, amount); else this.continuous.delete(key);
  }

  clear() { this.trauma = 0; this.sustain.length = 0; this.continuous.clear(); }

  update(dt) {
    this.time += dt;
    this.trauma = Math.max(0, this.trauma - this.decay * dt);
    let floor = 0;
    for (let i = this.sustain.length - 1; i >= 0; i--) {
      const s = this.sustain[i];
      if (this.time >= s.until) { this.sustain.splice(i, 1); continue; }
      floor = Math.max(floor, s.amount);
    }
    if (floor > this.trauma) this.trauma = floor;
    let cont = 0;
    for (const v of this.continuous.values()) cont += v;
    const t = clamp(this.trauma + cont, 0, 1);
    const s = t * t * this.intensity;
    const o = this.out, n = this.time * this.frequency;
    o.amount = s;
    if (s <= 0.00001) { o.yaw = o.pitch = o.roll = o.x = o.y = o.z = 0; return o; }
    o.yaw = this.maxYaw * s * fbm1(n);
    o.pitch = this.maxPitch * s * fbm1(n + 57.3);
    o.roll = this.maxRoll * s * fbm1(n + 113.9);
    o.x = this.maxOffset * s * fbm1(n * 0.8 + 171.1);
    o.y = this.maxOffset * s * fbm1(n * 0.8 + 211.7);
    o.z = this.maxOffset * 0.5 * s * fbm1(n * 0.8 + 251.3);
    return o;
  }
}
