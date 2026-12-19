// What the Schatten fear: the lantern beam (combat), flares, the scooter headlight and any light other systems report.
// sample(pos) → {level, dx, dz} where (dx, dz) points AWAY from the strongest light (flee direction).
import * as THREE from 'three';

const _o = { level: 0, dx: 0, dz: 0 }, _v = new THREE.Vector3();

export class LightField {
  constructor(game) {
    this.game = game;
    this.sources = [];       // {position, radius, intensity, t, duration, direction?, angle?}
    this.beam = null;        // {origin, direction, range, angle, intensity}
    this._beamT = -1;
  }
  /** Generic light: point (radius) or cone (direction + angle in rad). */
  add(src) {
    const s = {
      position: new THREE.Vector3().copy(src.position ?? src.origin ?? _v.set(0, 0, 0)),
      direction: src.direction ? new THREE.Vector3().copy(src.direction).normalize() : null,
      radius: src.radius ?? src.range ?? 8, angle: src.angle ?? 0.5, intensity: src.intensity ?? 3,
      duration: src.duration ?? 0.25, t: 0, follow: src.follow ?? null,
    };
    this.sources.push(s);
    return s;
  }
  setBeam(b) {
    if (!b || b.active === false) { this.beam = null; return; }
    const origin = b.origin ?? b.position, dir = b.direction ?? b.dir ?? b.forward;
    if (!origin || !dir) return;
    this.beam = {
      origin: new THREE.Vector3().copy(origin), direction: new THREE.Vector3().copy(dir).normalize(),
      range: Math.max(2, b.range ?? b.length ?? 16), angle: b.angle ?? b.halfAngle ?? 0.35, intensity: b.intensity ?? 3,
    };
    this._beamT = 0.25; // expires unless refreshed
  }
  update(dt) {
    for (let i = this.sources.length - 1; i >= 0; i--) {
      const s = this.sources[i];
      s.t += dt;
      if (s.follow) { const p = s.follow.position ?? s.follow; if (p) s.position.copy(p); }
      if (s.t > s.duration) this.sources.splice(i, 1);
    }
    if (this._beamT > 0) { this._beamT -= dt; if (this._beamT <= 0) this.beam = null; }
    // Poll the combat service (duck-typed) for its beam / flares.
    const combat = this.game.get('combat');
    if (combat) {
      const b = typeof combat.getBeam === 'function' ? combat.getBeam() : combat.beam;
      if (b && (b.active ?? b.on ?? b.enabled)) this.setBeam(b);
      const flares = typeof combat.getFlares === 'function' ? combat.getFlares() : combat.flares;
      this._flares = Array.isArray(flares) ? flares : null;
    } else this._flares = null;
    // Scooter headlight at night.
    const veh = this.game.get('vehicle'), env = this.game.get('environment');
    const night = env ? env.nightFactor ?? 1 : 1;
    if (veh && (veh.mounted || veh.onVehicle) && night > 0.3 && veh.position && veh.forward) {
      const bright = veh.parts?.lights === 'bright' ? 1.6 : 1;
      this.head = { origin: _hv.copy(veh.position).setY(veh.position.y + 0.9), direction: veh.forward, range: 15 * bright, angle: 0.42, intensity: 1.15 * bright * night };
    } else this.head = null;
  }
  sample(pos, e) {
    let best = 0, bx = 0, bz = 0, total = 0;
    const consider = (lvl, fx, fz) => { total += lvl; if (lvl > best) { best = lvl; bx = fx; bz = fz; } };
    for (const s of this.sources) {
      const lvl = this._lvl(s.position, s.direction, s.radius, s.angle, s.intensity, pos);
      if (lvl > 0) this._away(s.position, s.direction, pos, lvl, consider);
    }
    if (this._flares) for (const f of this._flares) {
      const p = f.position ?? f; if (!p || f.active === false || f.dead) continue;
      const lvl = this._lvl(p, null, f.radius ?? 10, 0, f.intensity ?? 3.5, pos);
      if (lvl > 0) this._away(p, null, pos, lvl, consider);
    }
    for (const b of [this.beam, this.head]) {
      if (!b) continue;
      const lvl = this._lvl(b.origin, b.direction, b.range, b.angle, b.intensity, pos);
      if (lvl > 0) this._away(b.origin, b.direction, pos, lvl, consider);
    }
    _o.level = total; _o.dx = bx; _o.dz = bz;
    return _o;
  }
  _lvl(o, dir, range, angle, intensity, p) {
    const dx = p.x - o.x, dy = p.y + 0.6 - o.y, dz = p.z - o.z, d = Math.hypot(dx, dy, dz);
    if (d > range) return 0;
    let k = 1 - d / range;
    if (dir) {
      if (d < 0.5) return intensity;
      const c = (dx * dir.x + dy * dir.y + dz * dir.z) / d;
      const ca = Math.cos(angle + 0.12);
      if (c < ca) return 0;
      k *= Math.min(1, (c - ca) / Math.max(0.02, 1 - ca) * 2.5);
    }
    return k * intensity * 1.6;
  }
  _away(o, dir, p, lvl, consider) {
    let fx = p.x - o.x, fz = p.z - o.z;
    if (dir) { // out of the cone sideways + away
      const along = fx * dir.x + fz * dir.z;
      const sx = fx - dir.x * along, sz = fz - dir.z * along, sl = Math.hypot(sx, sz) || 0.001;
      fx = dir.x * 0.6 + (sx / sl) * 0.8; fz = dir.z * 0.6 + (sz / sl) * 0.8;
    }
    const l = Math.hypot(fx, fz) || 1;
    consider(lvl, fx / l, fz / l);
  }
  clear() { this.sources.length = 0; this.beam = null; }
}
const _hv = new THREE.Vector3();
