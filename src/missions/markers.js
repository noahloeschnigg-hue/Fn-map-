// Mission visuals: glowing beam-pillar waypoints, ground route chevrons (GPS ribbon) and small pickup bursts.
// All additive, fog-free, depthWrite off. Shaders are shared; each marker owns tiny uniform sets.
import * as THREE from 'three';

const BEAM_VS = /* glsl */`
  varying vec2 vUv; varying float vFacing; varying vec3 vWorld;
  void main() {
    vUv = uv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorld = wp.xyz;
    vec3 n = normalize(mat3(modelMatrix) * normal);
    vec3 v = normalize(cameraPosition - wp.xyz);
    vFacing = abs(dot(n, v));
    gl_Position = projectionMatrix * viewMatrix * wp;
  }`;
const BEAM_FS = /* glsl */`
  uniform vec3 uColor; uniform float uTime; uniform float uOpacity; uniform float uHeight; uniform float uCore;
  varying vec2 vUv; varying float vFacing; varying vec3 vWorld;
  float hash(float n) { return fract(sin(n) * 43758.5453); }
  void main() {
    float h = vUv.y;
    float soft = pow(vFacing, uCore);                         // bright centre, soft edges
    float base = smoothstep(0.0, 0.015, h);                   // fade into the ground
    float top = pow(1.0 - h, 1.6);
    float bands = 0.72 + 0.28 * sin(h * uHeight * 0.55 - uTime * 4.0);
    float rise = smoothstep(0.92, 1.0, fract(h * uHeight * 0.05 - uTime * 0.6)) * 0.8;   // light rings rising
    float spark = step(0.985, hash(floor(vUv.x * 40.0) + floor(h * uHeight * 1.5 - uTime * 6.0) * 17.0)) * 0.9;
    float a = soft * base * top * (bands + rise + spark * soft) * uOpacity;
    gl_FragColor = vec4(uColor * a, a);
  }`;
const RING_FS = /* glsl */`
  uniform vec3 uColor; uniform float uTime; uniform float uOpacity;
  varying vec2 vUv;
  void main() {
    vec2 p = vUv * 2.0 - 1.0; float r = length(p);
    if (r > 1.0) discard;
    float edge = smoothstep(0.86, 0.95, r) * (1.0 - smoothstep(0.95, 1.0, r));
    float wave = fract(r * 1.0 - uTime * 0.7);
    float pulse = smoothstep(0.0, 0.08, wave) * (1.0 - smoothstep(0.08, 0.22, wave)) * smoothstep(1.0, 0.2, r);
    float fill = 0.12 * (1.0 - r);
    // dashed edge rotating
    float ang = atan(p.y, p.x);
    float dash = step(0.5, fract(ang * 6.0 / 6.2831 + uTime * 0.15));
    float a = (edge * (0.6 + 0.4 * dash) + pulse * 0.55 + fill) * uOpacity;
    gl_FragColor = vec4(uColor * a, a);
  }`;
const UV_VS = /* glsl */`varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`;

function additive(fs, vs, uniforms, side = THREE.FrontSide) {
  return new THREE.ShaderMaterial({
    vertexShader: vs, fragmentShader: fs, uniforms, transparent: true, depthWrite: false,
    blending: THREE.AdditiveBlending, side, fog: false, toneMapped: false,
  });
}

let _shared = null;
function shared() {
  if (_shared) return _shared;
  const beam = new THREE.CylinderGeometry(1, 1, 1, 28, 1, true); beam.translate(0, 0.5, 0);
  const ring = new THREE.PlaneGeometry(2, 2); ring.rotateX(-Math.PI / 2);
  const diamond = new THREE.OctahedronGeometry(0.42, 0); diamond.scale(1, 1.55, 1);
  // little parcel icon: box + crossing tape
  const box = new THREE.BoxGeometry(0.7, 0.5, 0.55);
  const tape1 = new THREE.BoxGeometry(0.72, 0.52, 0.12), tape2 = new THREE.BoxGeometry(0.12, 0.52, 0.57);
  const star = (() => {
    const s = new THREE.Shape(); const n = 5;
    for (let i = 0; i < n * 2; i++) { const r = i % 2 ? 0.2 : 0.5, a = (i / (n * 2)) * Math.PI * 2 + Math.PI / 2; const x = Math.cos(a) * r, y = Math.sin(a) * r; i ? s.lineTo(x, y) : s.moveTo(x, y); }
    const g = new THREE.ExtrudeGeometry(s, { depth: 0.14, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.03, bevelSegments: 1 });
    g.center(); return g;
  })();
  _shared = { beam, ring, diamond, box, tape1, tape2, star };
  return _shared;
}

const ICON_FOR = { delivery: 'box', pickup: 'box', offer: 'box', story: 'diamond', talk: 'diamond', night: 'diamond', rescue: 'star', side: 'star', checkpoint: 'diamond', tutorial: 'diamond', shard: 'diamond' };

export class Marker {
  constructor(mgr, opts) {
    this.mgr = mgr;
    const S = shared();
    this.kind = opts.kind || 'delivery';
    this.color = new THREE.Color(opts.color || '#ffc860');
    this.height = opts.height ?? 70;
    this.radius = opts.radius ?? 3;
    this.width = opts.width ?? 1;
    this.focus = opts.focus ?? true;
    this.lift = opts.lift ?? 0;          // beam starts this high (e.g. above a character's head)
    this.visible = true;
    this.alpha = 0; // fade in
    this.removed = false;
    this.position = new THREE.Vector3();
    this.group = new THREE.Group(); this.group.name = 'missionMarker';
    const col = this.color;
    const mk = (core, op) => ({ uColor: { value: col }, uTime: mgr.time, uOpacity: { value: op }, uHeight: { value: this.height }, uCore: { value: core } });
    this.outerU = mk(2.2, 0.55); this.innerU = mk(1.2, 1.0);
    this.outer = new THREE.Mesh(S.beam, additive(BEAM_FS, BEAM_VS, this.outerU, THREE.DoubleSide));
    this.inner = new THREE.Mesh(S.beam, additive(BEAM_FS, BEAM_VS, this.innerU));
    this.outer.renderOrder = this.inner.renderOrder = 5;
    this.outer.frustumCulled = this.inner.frustumCulled = false;
    this.ringU = { uColor: { value: col }, uTime: mgr.time, uOpacity: { value: 1 } };
    this.ring = new THREE.Mesh(S.ring, additive(RING_FS, UV_VS, this.ringU));
    this.ring.renderOrder = 4;
    // floating icon
    const iconKind = opts.icon || ICON_FOR[this.kind] || 'diamond';
    const hdr = col.clone().multiplyScalar(2.2);
    this.iconMat = new THREE.MeshBasicMaterial({ color: hdr, fog: false, toneMapped: false, transparent: true });
    this.icon = new THREE.Group();
    if (iconKind === 'box') {
      const boxMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#e9c58f').multiplyScalar(1.4), fog: false, toneMapped: false, transparent: true });
      this.boxMat = boxMat;
      this.icon.add(new THREE.Mesh(S.box, boxMat), new THREE.Mesh(S.tape1, this.iconMat), new THREE.Mesh(S.tape2, this.iconMat));
    } else if (iconKind === 'star') this.icon.add(new THREE.Mesh(S.star, this.iconMat));
    else this.icon.add(new THREE.Mesh(S.diamond, this.iconMat));
    this.group.add(this.outer, this.inner, this.ring, this.icon);
    this.phase = Math.random() * 10;
    this.setPosition(opts.position || new THREE.Vector3());
    this.setRadius(this.radius);
    mgr.root.add(this.group);
  }
  setPosition(p) { this.position.set(p.x, p.y ?? 0, p.z); this.group.position.copy(this.position); return this; }
  setRadius(r) { this.radius = r; this.ring.scale.setScalar(Math.max(0.6, r)); return this; }
  setColor(c) { this.color.set(c); this.iconMat.color.copy(this.color).multiplyScalar(2.2); return this; }
  setVisible(v) { this.visible = !!v; return this; }
  setFocus(v) { this.focus = !!v; return this; }
  remove() { if (this.removed) return; this.removed = true; this.dying = true; }
  _dispose() {
    this.mgr.root.remove(this.group);
    this.outer.material.dispose(); this.inner.material.dispose(); this.ring.material.dispose(); this.iconMat.dispose(); this.boxMat?.dispose();
  }
  update(dt, t, camPos) {
    const want = this.dying ? 0 : this.visible ? (this.focus ? 1 : 0.55) : 0;
    this.alpha += (want - this.alpha) * Math.min(1, dt * (this.dying ? 5 : 3));
    if (this.dying && this.alpha < 0.02) return false;
    const vis = this.alpha > 0.01;
    this.group.visible = vis;
    if (!vis) return true;
    const dx = camPos.x - this.position.x, dz = camPos.z - this.position.z;
    const d = Math.sqrt(dx * dx + dz * dz);
    // wider when far away so it stays readable; fade when the player is standing inside it
    const far = THREE.MathUtils.clamp(d / 55, 1, 4.5);
    const near = THREE.MathUtils.smoothstep(d, 4, 22);
    const w = this.width * (this.focus ? 1 : 0.7);
    this.outer.scale.set(1.25 * w * far, this.height, 1.25 * w * far);
    this.inner.scale.set(0.32 * w * far, this.height * 0.98, 0.32 * w * far);
    this.outer.position.y = this.inner.position.y = this.lift;
    this.outerU.uOpacity.value = 0.5 * this.alpha * (0.06 + 0.94 * near);
    this.innerU.uOpacity.value = 1.0 * this.alpha * (0.1 + 0.9 * near);
    this.ringU.uOpacity.value = this.alpha * (0.55 + 0.45 * (1 - near * 0.5));
    this.ring.position.y = 0.06;
    const bob = Math.sin((t + this.phase) * 2.2) * 0.18;
    this.icon.position.y = 3.1 + this.lift * 0.35 + bob;
    this.icon.rotation.y = (t + this.phase) * 1.6;
    this.icon.scale.setScalar(THREE.MathUtils.clamp(d / 22, 1, 3.2) * (0.85 + 0.15 * Math.sin(t * 5 + this.phase)));
    this.iconMat.opacity = this.alpha; if (this.boxMat) this.boxMat.opacity = this.alpha;
    return true;
  }
}

export class MarkerManager {
  constructor(scene) {
    this.root = new THREE.Group(); this.root.name = 'missionMarkers';
    scene?.add(this.root);
    this.time = { value: 0 };
    this.list = [];
  }
  add(opts) { const m = new Marker(this, opts); this.list.push(m); return m; }
  update(dt, t, camPos) {
    this.time.value = t;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const m = this.list[i];
      if (!m.update(dt, t, camPos)) { m._dispose(); this.list.splice(i, 1); }
    }
  }
  clear() { for (const m of this.list) m._dispose(); this.list.length = 0; }
  dispose() { this.clear(); this.root.parent?.remove(this.root); }
}

// ------------------------------------------------------------------ GPS route chevrons on the ground
const CHEV_FS = /* glsl */`
  varying vec2 vUv; varying vec3 vCol;
  void main() {
    // chevron "V" mask in uv space (pointing +v)
    vec2 p = vUv - 0.5;
    float d = abs(p.y - (0.18 - abs(p.x) * 0.9));
    float a = (1.0 - smoothstep(0.07, 0.12, d)) * step(abs(p.x), 0.42);
    float glow = (1.0 - smoothstep(0.0, 0.28, d)) * 0.35 * step(abs(p.x), 0.46);
    float k = a + glow;
    gl_FragColor = vec4(vCol * k, k);
  }`;
const CHEV_VS = /* glsl */`
  varying vec2 vUv; varying vec3 vCol;
  void main() {
    vUv = uv;
    #ifdef USE_INSTANCING_COLOR
      vCol = instanceColor;
    #else
      vCol = vec3(1.0);
    #endif
    gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0);
  }`;

export class RouteGuide {
  constructor(scene, count = 28) {
    const g = new THREE.PlaneGeometry(1.5, 1.5); g.rotateX(-Math.PI / 2);
    // uv.y must point along -Z after rotation (towards travel direction = +Z local after yaw); flip so the V points forward
    const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i));
    this.mat = new THREE.ShaderMaterial({ vertexShader: CHEV_VS, fragmentShader: CHEV_FS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, toneMapped: false });
    this.mesh = new THREE.InstancedMesh(g, this.mat, count);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.setColorAt(0, new THREE.Color(0, 0, 0));
    this.mesh.count = 0; this.mesh.frustumCulled = false; this.mesh.renderOrder = 3; this.mesh.name = 'missionRoute';
    scene?.add(this.mesh);
    this.count = count;
    this.path = null; this.cum = null; this.total = 0;
    this.color = new THREE.Color('#ffc860');
    this.alpha = 0; this.enabled = true; this.flow = 0;
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._e = new THREE.Euler(); this._p = new THREE.Vector3(); this._s = new THREE.Vector3(1, 1, 1); this._c = new THREE.Color();
  }
  setPath(points) {
    if (!points || points.length < 2) { this.path = null; return; }
    this.path = points; this.cum = [0];
    for (let i = 1; i < points.length; i++) this.cum.push(this.cum[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].z - points[i - 1].z));
    this.total = this.cum[this.cum.length - 1];
  }
  /** distance along path of the closest point to pos */
  project(pos) {
    if (!this.path) return 0;
    let best = Infinity, bs = 0;
    const P = this.path;
    for (let i = 1; i < P.length; i++) {
      const ax = P[i - 1].x, az = P[i - 1].z, bx = P[i].x, bz = P[i].z;
      const vx = bx - ax, vz = bz - az, L2 = vx * vx + vz * vz || 1;
      const t = THREE.MathUtils.clamp(((pos.x - ax) * vx + (pos.z - az) * vz) / L2, 0, 1);
      const px = ax + vx * t, pz = az + vz * t, d = (pos.x - px) ** 2 + (pos.z - pz) ** 2;
      if (d < best) { best = d; bs = this.cum[i - 1] + t * Math.sqrt(L2); }
    }
    this._offDist = Math.sqrt(best);
    return bs;
  }
  sample(s, out) {
    const P = this.path, C = this.cum;
    let i = 1; while (i < P.length - 1 && C[i] < s) i++;
    const seg = C[i] - C[i - 1] || 1, t = THREE.MathUtils.clamp((s - C[i - 1]) / seg, 0, 1);
    out.x = P[i - 1].x + (P[i].x - P[i - 1].x) * t; out.z = P[i - 1].z + (P[i].z - P[i - 1].z) * t;
    out.yaw = Math.atan2(P[i].x - P[i - 1].x, P[i].z - P[i - 1].z);
    return out;
  }
  update(dt, playerPos, groundHeight, speed = 0) {
    const want = this.enabled && this.path ? 1 : 0;
    this.alpha += (want - this.alpha) * Math.min(1, dt * 3);
    if (this.alpha < 0.01 || !this.path) { this.mesh.count = 0; return; }
    const spacing = 3.2 + Math.min(speed, 20) * 0.12;
    this.flow = (this.flow + dt * (5 + speed * 0.5)) % spacing;
    const s0 = this.project(playerPos) + 2.5;
    const span = Math.min(this.count * spacing, 70);
    const o = {};
    let n = 0;
    for (let s = s0 + this.flow; s < s0 + span && s < this.total - 1.5 && n < this.count; s += spacing) {
      this.sample(s, o);
      const y = (groundHeight ? groundHeight(o.x, o.z) : 0) + 0.07;
      const k = s - s0;
      const fade = Math.min(1, k / 4) * (1 - k / span) * this.alpha;
      this._e.set(0, o.yaw, 0); this._q.setFromEuler(this._e);
      this._p.set(o.x, y, o.z);
      const sc = 0.9 + 0.25 * Math.min(1, speed / 15);
      this._s.set(sc, 1, sc);
      this._m.compose(this._p, this._q, this._s);
      this.mesh.setMatrixAt(n, this._m);
      this._c.copy(this.color).multiplyScalar(1.6 * fade);
      this.mesh.setColorAt(n, this._c);
      n++;
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
  dispose() { this.mesh.parent?.remove(this.mesh); this.mesh.geometry.dispose(); this.mat.dispose(); this.mesh.dispose?.(); }
}

// ------------------------------------------------------------------ small additive particle bursts (fallback juice)
let _dot = null;
function dotTexture() {
  if (_dot) return _dot;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'); const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,240,200,0.8)'); gr.addColorStop(1, 'rgba(255,200,120,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  _dot = new THREE.CanvasTexture(c); _dot.colorSpace = THREE.SRGBColorSpace;
  return _dot;
}
export { dotTexture };

export class Bursts {
  constructor(scene, max = 160) {
    this.max = max;
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(max * 3); this.col = new Float32Array(max * 3);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    this.mat = new THREE.PointsMaterial({ size: 0.55, map: dotTexture(), vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, toneMapped: false, sizeAttenuation: true });
    this.points = new THREE.Points(g, this.mat); this.points.frustumCulled = false; this.points.renderOrder = 6; this.points.name = 'missionBursts';
    g.setDrawRange(0, 0);
    scene?.add(this.points);
    this.parts = [];
    this._c = new THREE.Color();
  }
  emit(position, { count = 40, color = '#ffd27a', speed = 6, up = 4, life = 1.1, spread = 1 } = {}) {
    const c = new THREE.Color(color);
    for (let i = 0; i < count; i++) {
      if (this.parts.length >= this.max) this.parts.shift();
      const a = Math.random() * Math.PI * 2, u = Math.random() * 2 - 1, r = Math.sqrt(1 - u * u);
      const s = speed * (0.4 + Math.random() * 0.6);
      this.parts.push({
        x: position.x + (Math.random() - 0.5) * spread, y: position.y + (Math.random() - 0.3) * spread, z: position.z + (Math.random() - 0.5) * spread,
        vx: Math.cos(a) * r * s, vy: Math.abs(u) * s * 0.6 + up * Math.random(), vz: Math.sin(a) * r * s,
        life: life * (0.6 + Math.random() * 0.5), t: 0, c,
      });
    }
  }
  update(dt) {
    const P = this.parts;
    let n = 0;
    for (let i = P.length - 1; i >= 0; i--) {
      const p = P[i]; p.t += dt;
      if (p.t >= p.life) { P.splice(i, 1); continue; }
      p.vy -= 5.5 * dt; p.vx *= 1 - dt * 1.5; p.vz *= 1 - dt * 1.5; p.vy *= 1 - dt * 0.8;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
    }
    for (const p of P) {
      if (n >= this.max) break;
      const k = 1 - p.t / p.life, f = k * k * 2.2;
      this.pos[n * 3] = p.x; this.pos[n * 3 + 1] = p.y; this.pos[n * 3 + 2] = p.z;
      this.col[n * 3] = p.c.r * f; this.col[n * 3 + 1] = p.c.g * f; this.col[n * 3 + 2] = p.c.b * f;
      n++;
    }
    const g = this.points.geometry;
    g.setDrawRange(0, n);
    this.points.visible = n > 0;
    if (n) { g.attributes.position.needsUpdate = true; g.attributes.color.needsUpdate = true; }
  }
  dispose() { this.points.parent?.remove(this.points); this.points.geometry.dispose(); this.mat.dispose(); }
}
