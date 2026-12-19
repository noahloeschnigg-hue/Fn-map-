// Camera maths helpers: frame-rate independent damping, angle wrapping, easing.
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const TAU = Math.PI * 2;

/** Wrap an angle to (-PI, PI]. */
export function wrapAngle(a) {
  a = (a + Math.PI) % TAU;
  if (a < 0) a += TAU;
  return a - Math.PI;
}

/** Exponential damping factor for `lambda` (1/s) over `dt` seconds. */
export const dampK = (lambda, dt) => 1 - Math.exp(-lambda * dt);
export const damp = (a, b, lambda, dt) => a + (b - a) * dampK(lambda, dt);
export const dampAngle = (a, b, lambda, dt) => a + wrapAngle(b - a) * dampK(lambda, dt);
export function dampVec3(v, target, lambda, dt) {
  const k = dampK(lambda, dt);
  v.x += (target.x - v.x) * k; v.y += (target.y - v.y) * k; v.z += (target.z - v.z) * k;
  return v;
}

export const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

/** Critically damped-ish 1D spring (for kicks / bumps). */
export class Spring {
  constructor(stiffness = 120, damping = 14) { this.k = stiffness; this.c = damping; this.x = 0; this.v = 0; }
  impulse(v) { this.v += v; }
  update(dt) {
    if (dt <= 0) return this.x;
    // sub-step for stability at low fps
    const n = Math.min(8, Math.ceil(dt / 0.016));
    const h = dt / n;
    for (let i = 0; i < n; i++) {
      const a = -this.k * this.x - this.c * this.v;
      this.v += a * h; this.x += this.v * h;
    }
    if (Math.abs(this.x) < 1e-5 && Math.abs(this.v) < 1e-4) { this.x = 0; this.v = 0; }
    return this.x;
  }
  reset() { this.x = 0; this.v = 0; }
}

/** Duck-typed position reader: Vector3, {x,y,z}, Object3D, or object with .position / .object. */
export function readPosition(t, out) {
  if (!t) return null;
  if (t.isObject3D) { if (!t.parent && !t.isScene) return null; return t.getWorldPosition(out); }
  if (typeof t.x === 'number' && typeof t.z === 'number') return out.set(t.x, t.y ?? 0, t.z);
  if (t.position && typeof t.position.x === 'number') return out.set(t.position.x, t.position.y ?? 0, t.position.z);
  if (t.object?.isObject3D) return t.object.getWorldPosition(out);
  if (t.mesh?.isObject3D) return t.mesh.getWorldPosition(out);
  return null;
}
