// Lantern manager: unlimited logical lanterns, a fixed pool of real PointLights (budget per quality)
// assigned to the nearest lanterns with smooth fade, and a single instanced additive glow billboard
// pass for every lantern (far lanterns are glow-only). Pool lights stay in the scene permanently
// (intensity 0 when unused) so the light count never changes -> no shader recompiles.
import * as THREE from 'three';

const glowVert = /* glsl */`
attribute vec4 aGlow;   // rgb colour, a = size
attribute float aLevel; // 0..1 brightness (enabled * intensity * flicker)
uniform float uGlobal;
uniform float uTime;
varying vec2 vUv;
varying vec3 vColor;
varying float vLevel;
void main() {
  vUv = uv;
  vec4 center = modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  float dist = -center.z;
  // keep far lanterns readable as small points: grow world size slowly with distance
  float size = aGlow.a * (1.0 + clamp(dist / 60.0, 0.0, 2.5));
  center.xy += position.xy * size;
  vColor = aGlow.rgb;
  vLevel = aLevel * uGlobal;
  gl_Position = projectionMatrix * center;
  if (vLevel < 0.002) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}
`;
const glowFrag = /* glsl */`
varying vec2 vUv;
varying vec3 vColor;
varying float vLevel;
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  float core = exp(-r * r * 22.0) * 2.4;
  float halo = exp(-r * r * 4.0) * 0.45;
  float streak = exp(-abs(p.y) * 40.0) * exp(-abs(p.x) * 3.0) * 0.18;
  float a = (core + halo + streak) * vLevel * smoothstep(1.0, 0.7, r);
  gl_FragColor = vec4(vColor * a, 1.0);
}
`;

let _id = 1;
const _v = new THREE.Vector3();
const _m = new THREE.Matrix4();

export class LanternManager {
  constructor(scene, { budget = 8 } = {}) {
    this.scene = scene;
    this.lanterns = new Map();
    this.level = 0;            // global on/off (night factor)
    this.lightIntensity = 14;  // candela at level 1
    this.lightDistance = 18;
    this.slots = [];
    this.group = new THREE.Group();
    this.group.name = 'VesperaLanterns';
    scene.add(this.group);
    this.setBudget(budget);
    this.capacity = 0;
    this.glow = null;
    this._ensureCapacity(128);
    this._timer = 0;
    this._dirty = true;
  }

  setBudget(n) {
    n = Math.max(0, Math.min(24, n | 0));
    if (n === this.slots.length) return;
    while (this.slots.length > n) {
      const s = this.slots.pop();
      if (s.lantern) s.lantern._slot = null;
      s.light.removeFromParent(); s.light.dispose?.();
    }
    while (this.slots.length < n) {
      const light = new THREE.PointLight('#ffb35a', 0, this.lightDistance, 2);
      light.castShadow = false;
      light.name = 'LanternLight' + this.slots.length;
      this.group.add(light);
      this.slots.push({ light, lantern: null, fade: 0 });
    }
  }

  _ensureCapacity(n) {
    if (this.capacity >= n) return;
    let cap = Math.max(128, this.capacity);
    while (cap < n) cap *= 2;
    const old = this.glow;
    const geo = new THREE.PlaneGeometry(1, 1);
    const aGlow = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4);
    const aLevel = new THREE.InstancedBufferAttribute(new Float32Array(cap), 1);
    aGlow.setUsage(THREE.DynamicDrawUsage); aLevel.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aGlow', aGlow);
    geo.setAttribute('aLevel', aLevel);
    const mat = old ? old.material : new THREE.ShaderMaterial({
      name: 'LanternGlow',
      uniforms: { uGlobal: { value: 0 }, uTime: { value: 0 } },
      vertexShader: glowVert, fragmentShader: glowFrag,
      transparent: true, depthWrite: false, depthTest: true,
      blending: THREE.AdditiveBlending, fog: false,
    });
    const mesh = new THREE.InstancedMesh(geo, mat, cap);
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.renderOrder = 10;
    mesh.name = 'LanternGlow';
    if (old) { old.geometry.dispose(); old.removeFromParent(); }
    this.group.add(mesh);
    this.glow = mesh;
    this.capacity = cap;
    this._dirty = true;
  }

  add(position, opts = {}) {
    const mgr = this;
    const l = {
      id: _id++,
      position: new THREE.Vector3().copy(position || _v.set(0, 0, 0)),
      color: new THREE.Color(opts.color ?? '#ffb35a'),
      intensity: opts.intensity ?? 1,
      radius: opts.radius ?? 1,           // light distance multiplier
      glowSize: opts.glowSize ?? 1.1,
      flicker: opts.flicker ?? 0.08,
      alwaysOn: !!opts.alwaysOn,          // ignore day/night level (e.g. shop signs, fires)
      enabled: opts.enabled !== false,
      castLight: opts.castLight !== false, // false = glow only
      userData: opts.userData || {},
      _seed: Math.random() * 100,
      _slot: null,
      _f: 1,
      setEnabled(b) { this.enabled = !!b; mgr._dirty = true; return this; },
      setIntensity(x) { this.intensity = Math.max(0, Number(x) || 0); mgr._dirty = true; return this; },
      setColor(c) { this.color.set(c); mgr._dirty = true; return this; },
      setPosition(p) { this.position.copy(p); mgr._dirty = true; return this; },
      update() { mgr._dirty = true; return this; },
      remove() { mgr.remove(this); },
      get lit() { return this.enabled && this.intensity > 0 && (this.alwaysOn || mgr.level > 0.05); },
    };
    this.lanterns.set(l.id, l);
    this._ensureCapacity(this.lanterns.size);
    this._dirty = true;
    this._timer = 0;
    return l;
  }

  remove(l) {
    if (!l || !this.lanterns.has(l.id)) return;
    this.lanterns.delete(l.id);
    if (l._slot) { l._slot.lantern = null; l._slot.fade = 0; l._slot.light.intensity = 0; l._slot = null; }
    this._dirty = true;
  }

  clear() { for (const l of [...this.lanterns.values()]) this.remove(l); }

  /** Lanterns within radius (lit only by default). */
  near(pos, radius = 10, { includeUnlit = false } = {}) {
    const r2 = radius * radius, out = [];
    for (const l of this.lanterns.values()) {
      if (!includeUnlit && !l.lit) continue;
      if (l.position.distanceToSquared(pos) <= r2) out.push(l);
    }
    return out;
  }

  /** Approximate lantern illuminance 0..~2 at a point. */
  lightAt(pos) {
    let s = 0;
    for (const l of this.lanterns.values()) {
      if (!l.lit) continue;
      const d2 = l.position.distanceToSquared(pos);
      const R = 9 * l.radius;
      if (d2 > R * R) continue;
      const k = 1 - Math.sqrt(d2) / R;
      s += k * k * l.intensity * (l.alwaysOn ? 1 : this.level);
    }
    return s;
  }

  update(dt, time, focus) {
    const lvl = this.level;
    this.glow.material.uniforms.uGlobal.value = 1;
    this.glow.material.uniforms.uTime.value = time;

    // re-assign pool lights periodically
    this._timer -= dt;
    if (this._timer <= 0 && this.slots.length) {
      this._timer = 0.25;
      const cands = [];
      for (const l of this.lanterns.values()) {
        if (!l.lit || !l.castLight) continue;
        const d2 = l.position.distanceToSquared(focus);
        if (d2 > 90 * 90) continue;
        cands.push([d2 - (l._slot ? 30 : 0), l]); // hysteresis for currently assigned
      }
      cands.sort((a, b) => a[0] - b[0]);
      const want = new Set(cands.slice(0, this.slots.length).map((c) => c[1]));
      for (const s of this.slots) if (s.lantern && !want.has(s.lantern)) s.release = true;
      for (const l of want) {
        if (l._slot) { l._slot.release = false; continue; }
        const free = this.slots.find((s) => !s.lantern) || this.slots.find((s) => s.release && s.fade < 0.05);
        if (!free) continue;
        if (free.lantern) free.lantern._slot = null;
        free.lantern = l; free.release = false; free.fade = 0; l._slot = free;
      }
    }
    for (const s of this.slots) {
      const l = s.lantern;
      const target = l && !s.release && l.lit ? 1 : 0;
      s.fade += (target - s.fade) * Math.min(1, dt * 5);
      if (!l) { s.light.intensity = 0; continue; }
      if (s.release && s.fade < 0.01) { l._slot = null; s.lantern = null; s.light.intensity = 0; s.release = false; continue; }
      s.light.position.copy(l.position);
      s.light.color.copy(l.color);
      s.light.distance = this.lightDistance * l.radius;
      s.light.intensity = this.lightIntensity * l.intensity * l._f * s.fade * (l.alwaysOn ? 1 : lvl);
    }

    // glow instances (rewrite every frame: flicker is cheap; count is typically < few hundred)
    const g = this.glow;
    const aGlow = g.geometry.attributes.aGlow, aLevel = g.geometry.attributes.aLevel;
    let i = 0;
    for (const l of this.lanterns.values()) {
      const fl = l.flicker;
      l._f = 1 - fl * 0.5 + fl * 0.5 * (Math.sin(time * 9.3 + l._seed) * 0.5 + Math.sin(time * 23.1 + l._seed * 2.1) * 0.3 + Math.sin(time * 3.7 + l._seed) * 0.2);
      if (this._dirty) {
        _m.makeTranslation(l.position.x, l.position.y, l.position.z);
        g.setMatrixAt(i, _m);
        aGlow.setXYZW(i, l.color.r, l.color.g, l.color.b, l.glowSize);
      }
      const on = l.enabled ? l.intensity * l._f * (l.alwaysOn ? 1 : lvl) : 0;
      aLevel.setX(i, on);
      i++;
    }
    g.count = i;
    if (this._dirty) { g.instanceMatrix.needsUpdate = true; aGlow.needsUpdate = true; this._dirty = false; }
    aLevel.needsUpdate = true;
  }

  dispose() {
    this.clear();
    this.setBudget(0);
    this.glow.geometry.dispose(); this.glow.material.dispose();
    this.group.removeFromParent();
  }
}
