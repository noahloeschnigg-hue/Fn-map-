// Lightweight additive spark/ember particles for combat feedback (one draw call).
// Used for beam embers, melee sparks, flare sparks and burst shards. The shared `vfx`
// system may add more on top via `vfx` events; these are the weapon's own core visuals.
import * as THREE from 'three';

const VERT = /* glsl */`
  attribute float aSize;
  attribute vec4 aColor;
  varying vec4 vColor;
  void main() {
    vColor = aColor;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = aSize * (300.0 / max(0.1, -mv.z));
  }
`;
const FRAG = /* glsl */`
  varying vec4 vColor;
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float d = length(c) * 2.0;
    if (d > 1.0) discard;
    float core = exp(-d * d * 5.0);
    float halo = (1.0 - d) * 0.35;
    float a = (core + halo) * vColor.a;
    gl_FragColor = vec4(vColor.rgb * (1.0 + core * 1.8) * a, 1.0);
  }
`;

export class Sparks {
  constructor(scene, max = 384) {
    this.max = max;
    this.pos = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.col = new Float32Array(max * 4);
    this.size = new Float32Array(max);
    this.base = new Float32Array(max);      // base size
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);
    this.drag = new Float32Array(max);
    this.grav = new Float32Array(max);
    this.rgb = new Float32Array(max * 3);
    this.cursor = 0;
    this.alive = 0;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aColor', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    this.geometry = g;
    this.material = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    this.points = new THREE.Points(g, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 10;
    this.points.name = 'combat-sparks';
    scene.add(this.points);
    this._c = new THREE.Color();
  }

  /** Emit `n` particles at `p`. opts: {color, spread, speed, up, life, size, gravity, drag, dir, dirSpread} */
  emit(p, n = 8, o = {}) {
    const c = this._c.set(o.color ?? '#ffd27a');
    const speed = o.speed ?? 4, up = o.up ?? 1.5, spread = o.spread ?? 0.1;
    const life = o.life ?? 0.6, size = o.size ?? 0.12, dir = o.dir, ds = o.dirSpread ?? 0.6;
    for (let k = 0; k < n; k++) {
      const i = this.cursor; this.cursor = (this.cursor + 1) % this.max;
      const i3 = i * 3;
      this.pos[i3] = p.x + (Math.random() - 0.5) * spread * 2;
      this.pos[i3 + 1] = p.y + (Math.random() - 0.5) * spread * 2;
      this.pos[i3 + 2] = p.z + (Math.random() - 0.5) * spread * 2;
      let vx = Math.random() - 0.5, vy = Math.random() - 0.5, vz = Math.random() - 0.5;
      const l = Math.hypot(vx, vy, vz) || 1; vx /= l; vy /= l; vz /= l;
      if (dir) { vx = dir.x + vx * ds; vy = dir.y + vy * ds; vz = dir.z + vz * ds; }
      const s = speed * (0.4 + Math.random() * 0.8);
      this.vel[i3] = vx * s; this.vel[i3 + 1] = vy * s + up * Math.random(); this.vel[i3 + 2] = vz * s;
      const lf = life * (0.6 + Math.random() * 0.7);
      this.life[i] = lf; this.maxLife[i] = lf;
      this.base[i] = size * (0.6 + Math.random() * 0.8);
      this.drag[i] = o.drag ?? 2.5;
      this.grav[i] = o.gravity ?? 6;
      const j = o.jitter ?? 0.12;
      this.rgb[i3] = Math.max(0, c.r + (Math.random() - 0.5) * j);
      this.rgb[i3 + 1] = Math.max(0, c.g + (Math.random() - 0.5) * j);
      this.rgb[i3 + 2] = Math.max(0, c.b + (Math.random() - 0.5) * j);
    }
    this.alive = this.max;
  }

  update(dt) {
    if (!this.alive) return;
    let any = 0;
    for (let i = 0; i < this.max; i++) {
      const i3 = i * 3, i4 = i * 4;
      if (this.life[i] <= 0) { if (this.col[i4 + 3] !== 0) { this.col[i4 + 3] = 0; this.size[i] = 0; } continue; }
      any++;
      this.life[i] -= dt;
      const d = Math.exp(-this.drag[i] * dt);
      this.vel[i3] *= d; this.vel[i3 + 1] = this.vel[i3 + 1] * d - this.grav[i] * dt; this.vel[i3 + 2] *= d;
      this.pos[i3] += this.vel[i3] * dt; this.pos[i3 + 1] += this.vel[i3 + 1] * dt; this.pos[i3 + 2] += this.vel[i3 + 2] * dt;
      const t = Math.max(0, this.life[i] / this.maxLife[i]);
      const fadeIn = Math.min(1, (1 - t) * 12);
      this.col[i4] = this.rgb[i3]; this.col[i4 + 1] = this.rgb[i3 + 1] * (0.55 + 0.45 * t); this.col[i4 + 2] = this.rgb[i3 + 2] * t;
      this.col[i4 + 3] = t * fadeIn;
      this.size[i] = this.base[i] * (0.4 + 0.6 * t);
    }
    this.alive = any;
    const g = this.geometry;
    g.attributes.position.needsUpdate = true; g.attributes.aColor.needsUpdate = true; g.attributes.aSize.needsUpdate = true;
  }

  dispose() {
    this.points.removeFromParent();
    this.geometry.dispose(); this.material.dispose();
  }
}
