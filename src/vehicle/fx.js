// Vehicle-local effects: tyre skid marks (ring buffer, one draw call), fallback smoke puffs (used only when no
// `vfx` service exists), headlight spot + glow sprites, brake light glow.
import * as THREE from 'three';

function radialTexture(inner = 'rgba(255,255,255,1)', outer = 'rgba(255,255,255,0)', size = 64) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grd.addColorStop(0, inner); grd.addColorStop(0.35, inner.replace(/[\d.]+\)$/, '0.55)')); grd.addColorStop(1, outer);
  g.fillStyle = grd; g.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// ---------------------------------------------------------------------------------------------
export class SkidMarks {
  constructor(scene, max = 600) {
    this.max = max; this.count = 0; this.head = 0;
    const pos = new Float32Array(max * 4 * 3), col = new Float32Array(max * 4 * 4);
    const idx = new Uint32Array(max * 6);
    for (let i = 0; i < max; i++) { const v = i * 4, k = i * 6; idx.set([v, v + 2, v + 1, v + 1, v + 2, v + 3], k); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(col, 4).setUsage(THREE.DynamicDrawUsage));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
    this.mat = new THREE.MeshBasicMaterial({
      color: 0x0c0b0a, vertexColors: true, transparent: true, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, fog: true,
    });
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.name = 'skidMarks'; this.mesh.frustumCulled = false; this.mesh.renderOrder = 1;
    scene.add(this.mesh);
    this.ages = new Float32Array(max);
    this.alphas = new Float32Array(max);
    this.last = new Map(); // track id -> {x,y,z}
    this._dirty = false;
  }
  /** Adds a segment for track `id` at p (Vector3), side vector `s` (unit, horizontal), width w, alpha a. */
  add(id, p, s, w = 0.09, a = 0.5) {
    const prev = this.last.get(id);
    if (!prev) { this.last.set(id, { x: p.x, y: p.y, z: p.z, sx: s.x, sz: s.z }); return; }
    const dx = p.x - prev.x, dz = p.z - prev.z;
    if (dx * dx + dz * dz < 0.04) return;
    if (dx * dx + dz * dz > 9) { this.last.set(id, { x: p.x, y: p.y, z: p.z, sx: s.x, sz: s.z }); return; }
    const i = this.head; this.head = (this.head + 1) % this.max; this.count = Math.min(this.max, this.count + 1);
    const P = this.mesh.geometry.attributes.position.array;
    const y0 = prev.y + 0.012, y1 = p.y + 0.012;
    const v = i * 12;
    P[v] = prev.x + prev.sx * w; P[v + 1] = y0; P[v + 2] = prev.z + prev.sz * w;
    P[v + 3] = prev.x - prev.sx * w; P[v + 4] = y0; P[v + 5] = prev.z - prev.sz * w;
    P[v + 6] = p.x + s.x * w; P[v + 7] = y1; P[v + 8] = p.z + s.z * w;
    P[v + 9] = p.x - s.x * w; P[v + 10] = y1; P[v + 11] = p.z - s.z * w;
    this.ages[i] = 0; this.alphas[i] = a;
    prev.x = p.x; prev.y = p.y; prev.z = p.z; prev.sx = s.x; prev.sz = s.z;
    this._dirty = true;
  }
  break(id) { this.last.delete(id); }
  update(dt) {
    if (!this.count) return;
    const C = this.mesh.geometry.attributes.color.array;
    let any = false;
    for (let i = 0; i < this.max; i++) {
      if (this.alphas[i] <= 0) continue;
      this.ages[i] += dt;
      const life = 40;
      const a = this.alphas[i] * Math.max(0, 1 - this.ages[i] / life);
      if (a <= 0.003) this.alphas[i] = 0;
      for (let k = 0; k < 4; k++) { const c = (i * 4 + k) * 4; C[c] = 1; C[c + 1] = 1; C[c + 2] = 1; C[c + 3] = this.alphas[i] > 0 ? a : 0; }
      any = true;
    }
    if (any || this._dirty) {
      this.mesh.geometry.attributes.color.needsUpdate = true;
      if (this._dirty) this.mesh.geometry.attributes.position.needsUpdate = true;
      this._dirty = false;
    }
  }
  dispose() { this.mesh.removeFromParent(); this.mesh.geometry.dispose(); this.mat.dispose(); }
}

// ---------------------------------------------------------------------------------------------
/** Minimal smoke particle system (single Points draw call) used only when no `vfx` service is present. */
export class Puffs {
  constructor(scene, max = 96) {
    this.max = max; this.i = 0;
    this.p = new Float32Array(max * 3); this.v = new Float32Array(max * 3);
    this.life = new Float32Array(max); this.age = new Float32Array(max); this.size0 = new Float32Array(max);
    this.shade = new Float32Array(max);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.p, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aSize', new THREE.BufferAttribute(new Float32Array(max), 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(new Float32Array(max), 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aShade', new THREE.BufferAttribute(this.shade, 1).setUsage(THREE.DynamicDrawUsage));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
    this.mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { uScale: { value: 600 } },
      vertexShader: `attribute float aSize; attribute float aAlpha; attribute float aShade; varying float vA; varying float vS;
        uniform float uScale;
        void main(){ vA = aAlpha; vS = aShade; vec4 mv = modelViewMatrix * vec4(position,1.0);
          gl_PointSize = aSize * uScale / max(0.5, -mv.z); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `varying float vA; varying float vS;
        void main(){ vec2 d = gl_PointCoord - 0.5; float r = length(d) * 2.0; if (r > 1.0) discard;
          float a = (1.0 - r * r) * vA; gl_FragColor = vec4(vec3(vS), a); }`,
    });
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false; this.points.name = 'vehiclePuffs';
    scene.add(this.points);
  }
  emit(pos, vel, { size = 0.25, life = 1.2, shade = 0.85 } = {}) {
    const i = this.i; this.i = (this.i + 1) % this.max;
    this.p[i * 3] = pos.x; this.p[i * 3 + 1] = pos.y; this.p[i * 3 + 2] = pos.z;
    this.v[i * 3] = vel.x; this.v[i * 3 + 1] = vel.y; this.v[i * 3 + 2] = vel.z;
    this.life[i] = life; this.age[i] = 0; this.size0[i] = size; this.shade[i] = shade;
  }
  update(dt, height) {
    const g = this.points.geometry;
    const S = g.attributes.aSize.array, A = g.attributes.aAlpha.array;
    for (let i = 0; i < this.max; i++) {
      if (this.age[i] >= this.life[i]) { A[i] = 0; continue; }
      this.age[i] += dt;
      const t = this.age[i] / this.life[i];
      const k = Math.exp(-2.2 * dt);
      this.v[i * 3] *= k; this.v[i * 3 + 2] *= k; this.v[i * 3 + 1] = this.v[i * 3 + 1] * k + 0.6 * dt;
      this.p[i * 3] += this.v[i * 3] * dt; this.p[i * 3 + 1] += this.v[i * 3 + 1] * dt; this.p[i * 3 + 2] += this.v[i * 3 + 2] * dt;
      S[i] = this.size0[i] * (1 + t * 2.2);
      A[i] = Math.max(0, (1 - t)) * Math.min(1, t * 8) * 0.28;
    }
    this.mat.uniforms.uScale.value = height * 0.9;
    g.attributes.position.needsUpdate = true; g.attributes.aSize.needsUpdate = true;
    g.attributes.aAlpha.needsUpdate = true; g.attributes.aShade.needsUpdate = true;
  }
  dispose() { this.points.removeFromParent(); this.points.geometry.dispose(); this.mat.dispose(); }
}

// ---------------------------------------------------------------------------------------------
/** Headlight spot + lens glow + beam cone, tail/brake glow. */
export class VehicleLights {
  constructor(model, beamMat) {
    const glowTex = radialTexture('rgba(255,240,210,1)');
    this.glowTex = glowTex;
    this.spot = new THREE.SpotLight(0xffe7c2, 0, 42, 0.5, 0.55, 1.4);
    this.spot.name = 'scooterHeadlight';
    this.spot.position.set(0, 0, 0);
    model.headlightAnchor.add(this.spot);
    this.target = new THREE.Object3D(); this.target.position.set(0, -1.6, 12);
    model.headlightAnchor.add(this.target);
    this.spot.target = this.target;
    this.spot.castShadow = false;
    this.spot.shadow.mapSize.set(512, 512);
    this.spot.shadow.bias = -0.0008;

    const mkGlow = (color, size) => {
      const m = new THREE.SpriteMaterial({ map: glowTex, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 });
      const s = new THREE.Sprite(m); s.scale.setScalar(size); s.renderOrder = 3; return s;
    };
    this.headGlow = mkGlow(0xfff0d0, 0.9);
    this.headGlow.position.set(0, 0, 0.02);
    model.headlightAnchor.add(this.headGlow);
    this.tailGlow = mkGlow(0xff2a14, 0.45);
    model.tailAnchor.add(this.tailGlow);
    // light cone (visible in the dark/fog): soft shader, fades along its length and at the silhouette
    const coneGeo = new THREE.ConeGeometry(1.25, 6.5, 28, 1, true);
    coneGeo.translate(0, -3.25, 0); coneGeo.rotateX(-Math.PI / 2 + 0.1);
    this.coneMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
      uniforms: { uColor: { value: new THREE.Color(0xffdcae) }, uOpacity: { value: 0 } },
      vertexShader: `varying vec2 vUv; varying vec3 vN; varying vec3 vV;
        void main(){ vUv = uv; vec4 mv = modelViewMatrix * vec4(position,1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz);
          gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform vec3 uColor; uniform float uOpacity; varying vec2 vUv; varying vec3 vN; varying vec3 vV;
        void main(){ float along = pow(clamp(vUv.y, 0.0, 1.0), 2.2); float edge = pow(abs(dot(normalize(vN), normalize(vV))), 1.6);
          gl_FragColor = vec4(uColor * uOpacity * along * edge, 1.0); }`,
    });
    if (beamMat) beamMat.dispose?.();
    this.coneBase = 0.5;
    this.cone = new THREE.Mesh(coneGeo, this.coneMat);
    this.cone.name = 'headlightCone'; this.cone.renderOrder = 2;
    model.headlightAnchor.add(this.cone);
    this._fw = new THREE.Vector3(); this._tc = new THREE.Vector3(); this._hp = new THREE.Vector3();
    this.level = 0; this.brakeLevel = 0;
    this.power = 1;
  }
  /** on: engine running; night: 0..1 darkness; brake 0..1 */
  update(dt, on, night, brake, quality, camera) {
    // glow sprites face the camera: fade them when the lamp points away from it
    let faceHead = 1, faceTail = 1;
    if (camera) {
      const a = this.spot.parent;
      a.getWorldPosition(this._hp);
      this._fw.set(0, 0, 1).transformDirection(a.matrixWorld);
      this._tc.copy(camera.position).sub(this._hp).normalize();
      const d = this._fw.dot(this._tc);
      faceHead = Math.max(0, d) ** 1.5; faceTail = Math.max(0, -d) ** 1.2;
    }
    const target = on ? 0.25 + 0.75 * night : 0;
    this.level += (target - this.level) * (1 - Math.exp(-dt * 5));
    const L = this.level, P = this.power;
    this.spot.intensity = L * night * 260 * P;
    // keep the light in the scene (visibility toggles would recompile every lit shader)
    this.spot.distance = 30 + 18 * P;
    this.headGlow.material.opacity = Math.min(1, L * (0.25 + 0.75 * night)) * 0.9 * (0.15 + 0.85 * faceHead);
    this.headGlow.scale.setScalar((0.35 + 0.55 * night * P) * (0.5 + 0.5 * faceHead));
    this.cone.visible = night > 0.15 && L > 0.05;
    this.coneMat.uniforms.uOpacity.value = this.coneBase * night * L * Math.min(1.4, P);
    this.brakeLevel += (brake - this.brakeLevel) * (1 - Math.exp(-dt * 14));
    const tail = (on ? 0.25 + 0.5 * night : 0) + this.brakeLevel * 0.9;
    this.tailGlow.material.opacity = Math.min(1, tail) * (0.2 + 0.8 * faceTail);
    this.tailGlow.scale.setScalar(0.18 + 0.25 * tail);
    const wantShadow = quality === 'high' && night > 0.3 && on;
    if (this.spot.castShadow !== wantShadow) this.spot.castShadow = wantShadow;
  }
  setColor(hex) { this.spot.color.set(hex); this.headGlow.material.color.set(hex); }
  dispose() {
    this.spot.removeFromParent(); this.spot.dispose?.();
    this.headGlow.material.dispose(); this.tailGlow.material.dispose(); this.glowTex.dispose();
    this.cone.geometry.dispose(); this.coneMat.dispose();
  }
}
