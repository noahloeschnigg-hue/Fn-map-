// Enemy-owned effects: wispy shadow particles, ground decals (spawn pools, attack telegraphs, shockwaves),
// rising distortion columns and projectile visuals. Everything is pooled and drawn in a few draw calls.
import * as THREE from 'three';

const _v = new THREE.Vector3(), _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3();

// ------------------------------------------------------------------ particles
const P_VERT = `
attribute float aSize; attribute float aAlpha; attribute vec3 aColor;
varying float vAlpha; varying vec3 vColor; uniform float uScale;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp(aSize * uScale / max(0.1, -mv.z), 0.0, 220.0);
  vAlpha = aAlpha; vColor = aColor;
}`;
const P_FRAG = `
varying float vAlpha; varying vec3 vColor; uniform float uSoft;
void main() {
  vec2 d = gl_PointCoord - 0.5; float r = length(d) * 2.0;
  if (r > 1.0) discard;
  float a = pow(1.0 - r, uSoft) * vAlpha;
  gl_FragColor = vec4(vColor, a);
}`;

class ParticleSet {
  constructor(root, cap, additive) {
    this.cap = cap; this.n = 0;
    this.pos = new Float32Array(cap * 3); this.vel = new Float32Array(cap * 3);
    this.col = new Float32Array(cap * 3); this.size = new Float32Array(cap); this.alpha = new Float32Array(cap);
    this.life = new Float32Array(cap); this.max = new Float32Array(cap); this.s0 = new Float32Array(cap);
    this.a0 = new Float32Array(cap); this.grow = new Float32Array(cap); this.drag = new Float32Array(cap); this.lift = new Float32Array(cap);
    const g = new THREE.BufferGeometry();
    this.aPos = new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage);
    this.aCol = new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage);
    this.aSize = new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage);
    this.aAlpha = new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.aPos); g.setAttribute('aColor', this.aCol);
    g.setAttribute('aSize', this.aSize); g.setAttribute('aAlpha', this.aAlpha);
    g.setDrawRange(0, 0);
    this.uniforms = { uScale: { value: 400 }, uSoft: { value: additive ? 2.0 : 1.3 } };
    this.mat = new THREE.ShaderMaterial({
      vertexShader: P_VERT, fragmentShader: P_FRAG, uniforms: this.uniforms, transparent: true, depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = additive ? 6 : 5;
    root.add(this.points);
  }
  emit(x, y, z, vx, vy, vz, life, size, r, g, b, alpha, grow = 1, drag = 1.5, lift = 0) {
    let i;
    if (this.n < this.cap) i = this.n++;
    else i = (Math.random() * this.cap) | 0; // recycle a random one when full
    const k = i * 3;
    this.pos[k] = x; this.pos[k + 1] = y; this.pos[k + 2] = z;
    this.vel[k] = vx; this.vel[k + 1] = vy; this.vel[k + 2] = vz;
    this.col[k] = r; this.col[k + 1] = g; this.col[k + 2] = b;
    this.life[i] = 0; this.max[i] = life; this.s0[i] = size; this.a0[i] = alpha; this.grow[i] = grow; this.drag[i] = drag; this.lift[i] = lift;
    this.size[i] = size; this.alpha[i] = 0;
  }
  update(dt) {
    let n = this.n;
    for (let i = 0; i < n; i++) {
      this.life[i] += dt;
      if (this.life[i] >= this.max[i]) { // swap-remove
        n--;
        if (i !== n) this._copy(n, i);
        i--; continue;
      }
      const t = this.life[i] / this.max[i], k = i * 3, dr = Math.exp(-this.drag[i] * dt);
      this.vel[k] *= dr; this.vel[k + 1] = this.vel[k + 1] * dr + this.lift[i] * dt; this.vel[k + 2] *= dr;
      this.pos[k] += this.vel[k] * dt; this.pos[k + 1] += this.vel[k + 1] * dt; this.pos[k + 2] += this.vel[k + 2] * dt;
      this.size[i] = this.s0[i] * (1 + (this.grow[i] - 1) * t);
      this.alpha[i] = this.a0[i] * Math.min(1, t * 6) * (1 - t) * (1 - t);
    }
    this.n = n;
    const g = this.points.geometry;
    g.setDrawRange(0, n);
    if (n) { this.aPos.needsUpdate = true; this.aCol.needsUpdate = true; this.aSize.needsUpdate = true; this.aAlpha.needsUpdate = true; }
  }
  _copy(a, b) {
    const ka = a * 3, kb = b * 3;
    for (let j = 0; j < 3; j++) { this.pos[kb + j] = this.pos[ka + j]; this.vel[kb + j] = this.vel[ka + j]; this.col[kb + j] = this.col[ka + j]; }
    this.size[b] = this.size[a]; this.alpha[b] = this.alpha[a]; this.life[b] = this.life[a]; this.max[b] = this.max[a];
    this.s0[b] = this.s0[a]; this.a0[b] = this.a0[a]; this.grow[b] = this.grow[a]; this.drag[b] = this.drag[a]; this.lift[b] = this.lift[a];
  }
  clear() { this.n = 0; this.points.geometry.setDrawRange(0, 0); }
  dispose() { this.points.removeFromParent(); this.points.geometry.dispose(); this.mat.dispose(); }
}

// ------------------------------------------------------------------ ground decals
const D_VERT = `
attribute vec4 aParams; attribute vec3 aCol;
varying vec2 vUv; varying vec4 vP; varying vec3 vC;
void main() {
  vUv = uv * 2.0 - 1.0; vP = aParams; vC = aCol;
  gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
}`;
const D_FRAG = `
uniform float uTime; uniform float uDark;
varying vec2 vUv; varying vec4 vP; varying vec3 vC;
float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float n2(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
void main() {
  float r = length(vUv); float a = 0.0; vec3 col = vC;
  float prog = vP.x; float kind = vP.y; float alpha = vP.z; float seed = vP.w;
  if (kind < 0.5) {               // telegraph circle: rim + filling disc + hatch
    if (r > 1.0) discard;
    float rim = smoothstep(0.9, 0.97, r) * (1.0 - smoothstep(0.97, 1.0, r));
    float fill = step(r, prog) * 0.22 + smoothstep(prog - 0.06, prog, r) * step(r, prog) * 0.9;
    float hatch = step(0.5, fract((vUv.x + vUv.y) * 4.0 - uTime * 1.5)) * 0.08;
    a = rim * 1.2 + fill + hatch * (1.0 - r);
    a *= 0.75 + 0.25 * sin(uTime * 18.0 + seed);
  } else if (kind < 1.5) {        // shockwave ring
    if (r > 1.0) discard;
    float w = 0.12 + 0.1 * (1.0 - prog);
    a = smoothstep(1.0 - w, 1.0 - w * 0.4, r) * (1.0 - smoothstep(1.0 - w * 0.4, 1.0, r)) * 1.6;
    a += (1.0 - r) * 0.12 * (1.0 - prog);
  } else if (kind < 2.5) {        // shadow pool (spawn / despawn)
    float ang = atan(vUv.y, vUv.x);
    float sw = n2(vec2(ang * 2.0 + uTime * 0.8 + r * 4.0 - seed, r * 5.0 - uTime * 1.2));
    float edge = 0.78 + sw * 0.22;
    if (r > edge) discard;
    a = smoothstep(edge, edge - 0.25, r) * 0.92;
    float rimGlow = smoothstep(edge - 0.18, edge - 0.02, r) * (1.0 - smoothstep(edge - 0.02, edge, r));
    col = mix(vec3(0.0), vC, rimGlow * 1.4 + sw * 0.15 * (1.0 - r));
  } else {                        // line telegraph (dash): vUv.y along the line
    float side = abs(vUv.x);
    if (side > 1.0) discard;
    float along = 0.5 - vUv.y * 0.5;
    float edge = smoothstep(0.86, 0.95, side);
    float fill = step(along, prog) * 0.16;
    float chev = step(0.6, fract(along * 5.0 - abs(vUv.x) * 0.6 - uTime * 2.0)) * 0.14 * (1.0 - side);
    a = (edge * 0.8 + fill + chev) * (0.8 + 0.2 * sin(uTime * 16.0));
  }
  a *= alpha;
  if (a < 0.003) discard;
  gl_FragColor = vec4(col * (uDark > 0.5 ? 1.0 : a), uDark > 0.5 ? a : 1.0);
}`;

class DecalSet {
  constructor(root, cap, dark, timeU) {
    this.cap = cap; this.items = [];
    const g = new THREE.PlaneGeometry(2, 2);
    g.rotateX(-Math.PI / 2);
    this.params = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.colors = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aParams', this.params); g.setAttribute('aCol', this.colors);
    this.mat = new THREE.ShaderMaterial({
      vertexShader: D_VERT, fragmentShader: D_FRAG, uniforms: { uTime: timeU, uDark: { value: dark ? 1 : 0 } },
      transparent: true, depthWrite: false, blending: dark ? THREE.NormalBlending : THREE.AdditiveBlending,
      polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, toneMapped: false,
    });
    this.mesh = new THREE.InstancedMesh(g, this.mat, cap);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false; this.mesh.count = 0; this.mesh.renderOrder = dark ? 1 : 4;
    this.mesh.name = dark ? 'Schatten_pools' : 'Schatten_telegraphs';
    root.add(this.mesh);
  }
  /** opts: {x, y, z, radius, kind, color, duration, follow?: fn(item) per frame, alpha, length, yaw} */
  add(o) {
    if (this.items.length >= this.cap) this.items.shift();
    const it = { t: 0, prog: 0, alpha: 1, seed: Math.random() * 100, radius: 1, kind: 0, duration: 1, color: new THREE.Color(o.color ?? '#ff4a2a'), ...o };
    it.color = new THREE.Color(o.color ?? '#ff4a2a');
    this.items.push(it);
    return it;
  }
  remove(it) { const i = this.items.indexOf(it); if (i >= 0) this.items.splice(i, 1); }
  update(dt) {
    const items = this.items;
    for (let i = items.length - 1; i >= 0; i--) {
      const it = items[i];
      it.t += dt;
      if (it.update) it.update(it, dt);
      else it.prog = Math.min(1, it.t / it.duration);
      if (it.dead || (!it.update && it.t >= it.duration + (it.fade ?? 0))) { items.splice(i, 1); continue; }
    }
    let n = 0;
    for (const it of items) {
      const sc = it.kind === 1 ? it.radius * (0.15 + 0.85 * Math.sqrt(it.prog)) : it.radius;
      _q.setFromAxisAngle(_v.set(0, 1, 0), it.yaw ?? 0);
      if (it.kind === 3) _s.set(it.width ?? 1.5, 1, (it.length ?? 10) / 2);
      else _s.set(sc, 1, sc);
      _m.compose(_v.set(it.x, (it.y ?? 0) + 0.04, it.z), _q, _s);
      if (it.kind === 3) { // offset so the line starts at x,z and runs along yaw
        const L = (it.length ?? 10) / 2, yw = it.yaw ?? 0;
        _m.setPosition(it.x + Math.sin(yw) * L, (it.y ?? 0) + 0.04, it.z + Math.cos(yw) * L);
      }
      this.mesh.setMatrixAt(n, _m);
      let alpha = it.alpha;
      if (it.kind === 1) alpha *= 1 - it.prog;
      else if (!it.update && it.fade && it.t > it.duration) alpha *= 1 - (it.t - it.duration) / it.fade;
      this.params.setXYZW(n, it.kind === 3 ? it.prog : it.prog, it.kind, alpha, it.seed);
      this.colors.setXYZ(n, it.color.r * (it.boost ?? 1), it.color.g * (it.boost ?? 1), it.color.b * (it.boost ?? 1));
      n++;
    }
    this.mesh.count = n;
    if (n) { this.mesh.instanceMatrix.needsUpdate = true; this.params.needsUpdate = true; this.colors.needsUpdate = true; }
  }
  clear() { this.items.length = 0; this.mesh.count = 0; }
  dispose() { this.mesh.removeFromParent(); this.mesh.geometry.dispose(); this.mat.dispose(); }
}

// ------------------------------------------------------------------ rising distortion columns
const C_VERT = `
attribute vec2 aCP; varying vec2 vUv; varying vec2 vCP;
void main() { vUv = uv; vCP = aCP; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }`;
const C_FRAG = `
uniform float uTime; varying vec2 vUv; varying vec2 vCP;
float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
void main() {
  float x = vUv.x * 18.0; float cell = floor(x);
  float sp = 0.6 + h(vec2(cell, vCP.y)) * 1.4;
  float streak = smoothstep(0.35, 0.5, fract(x)) * (1.0 - smoothstep(0.5, 0.65, fract(x)));
  float flow = fract(vUv.y * 1.6 - uTime * sp + h(vec2(cell, 3.0)));
  float band = smoothstep(0.0, 0.25, flow) * (1.0 - smoothstep(0.35, 0.9, flow));
  float a = streak * band * (1.0 - vUv.y) * vCP.x;
  a += (1.0 - vUv.y) * (1.0 - vUv.y) * 0.08 * vCP.x;
  gl_FragColor = vec4(vec3(0.55, 0.35, 1.0) * a * 1.6, 1.0);
}`;
class ColumnSet {
  constructor(root, cap, timeU) {
    this.cap = cap; this.items = [];
    const g = new THREE.CylinderGeometry(1, 0.8, 1, 18, 1, true);
    g.translate(0, 0.5, 0);
    this.cp = new THREE.InstancedBufferAttribute(new Float32Array(cap * 2), 2).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aCP', this.cp);
    this.mat = new THREE.ShaderMaterial({
      vertexShader: C_VERT, fragmentShader: C_FRAG, uniforms: { uTime: timeU }, transparent: true, depthWrite: false,
      blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false,
    });
    this.mesh = new THREE.InstancedMesh(g, this.mat, cap);
    this.mesh.frustumCulled = false; this.mesh.count = 0; this.mesh.renderOrder = 6; this.mesh.name = 'Schatten_columns';
    root.add(this.mesh);
  }
  add(x, y, z, radius, height, duration) {
    if (this.items.length >= this.cap) this.items.shift();
    this.items.push({ x, y, z, radius, height, duration, t: 0, seed: Math.random() * 50 });
  }
  update(dt) {
    let n = 0;
    for (let i = this.items.length - 1; i >= 0; i--) { const it = this.items[i]; it.t += dt; if (it.t >= it.duration) this.items.splice(i, 1); }
    for (const it of this.items) {
      const k = it.t / it.duration, a = Math.sin(Math.PI * Math.min(1, k)) ;
      _m.compose(_v.set(it.x, it.y, it.z), _q.identity(), _s.set(it.radius * (1 + k * 0.3), it.height * (0.6 + 0.4 * k), it.radius * (1 + k * 0.3)));
      this.mesh.setMatrixAt(n, _m);
      this.cp.setXY(n, a, it.seed);
      n++;
    }
    this.mesh.count = n;
    if (n) { this.mesh.instanceMatrix.needsUpdate = true; this.cp.needsUpdate = true; }
  }
  clear() { this.items.length = 0; this.mesh.count = 0; }
  dispose() { this.mesh.removeFromParent(); this.mesh.geometry.dispose(); this.mat.dispose(); }
}

// ------------------------------------------------------------------ projectile orbs
class OrbSet {
  constructor(root, cap) {
    this.cap = cap;
    const g = new THREE.IcosahedronGeometry(1, 1);
    this.glowMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false });
    this.coreMat = new THREE.MeshBasicMaterial({ color: 0x050308 });
    this.glow = new THREE.InstancedMesh(g, this.glowMat, cap);
    this.glow.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
    this.core = new THREE.InstancedMesh(g, this.coreMat, cap);
    for (const m of [this.glow, this.core]) { m.frustumCulled = false; m.count = 0; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); root.add(m); }
    this.glow.renderOrder = 7; this.glow.name = 'Schatten_orbs';
    this.n = 0;
  }
  begin() { this.n = 0; }
  push(p, r, col, t) {
    if (this.n >= this.cap) return;
    const pulse = 1 + Math.sin(t * 30) * 0.12;
    _m.compose(p, _q.identity(), _s.setScalar(r * 0.72)); this.core.setMatrixAt(this.n, _m);
    _m.compose(p, _q.identity(), _s.setScalar(r * pulse)); this.glow.setMatrixAt(this.n, _m);
    this.glow.instanceColor.setXYZ(this.n, col.r * 0.4, col.g * 0.4, col.b * 0.4);
    this.n++;
  }
  end() {
    this.glow.count = this.core.count = this.n;
    if (this.n) { this.glow.instanceMatrix.needsUpdate = true; this.core.instanceMatrix.needsUpdate = true; this.glow.instanceColor.needsUpdate = true; }
  }
  dispose() { for (const m of [this.glow, this.core]) { m.removeFromParent(); } this.glow.geometry.dispose(); this.glowMat.dispose(); this.coreMat.dispose(); }
}

// ------------------------------------------------------------------ facade
export class EnemyFX {
  constructor(scene, quality = 'medium') {
    this.root = new THREE.Group(); this.root.name = 'SchattenFX';
    scene.add(this.root);
    this.time = { value: 0 };
    const cap = quality === 'low' ? 700 : quality === 'high' ? 2600 : 1600;
    this.density = quality === 'low' ? 0.45 : quality === 'high' ? 1.2 : 0.8;
    this.smoke = new ParticleSet(this.root, cap, false);
    this.motes = new ParticleSet(this.root, Math.round(cap * 0.6), true);
    this.pools = new DecalSet(this.root, 48, true, this.time);
    this.tele = new DecalSet(this.root, 48, false, this.time);
    this.columns = new ColumnSet(this.root, 24, this.time);
    this.orbs = new OrbSet(this.root, 96);
  }
  setQuality(q) { this.density = q === 'low' ? 0.45 : q === 'high' ? 1.2 : 0.8; }
  /** Dark wisp (normal blending). */
  wisp(x, y, z, vx = 0, vy = 0.6, vz = 0, size = 0.7, life = 1.4, alpha = 0.55, tint = 0.07) {
    this.smoke.emit(x, y, z, vx, vy, vz, life, size, tint * 0.6, tint * 0.4, tint, alpha, 2.2, 1.2, 0.25);
  }
  /** Glowing mote (additive). col = THREE.Color or [r,g,b]. */
  mote(x, y, z, vx, vy, vz, size, life, col, alpha = 1, lift = 0.4) {
    const r = col.r ?? col[0], g = col.g ?? col[1], b = col.b ?? col[2];
    this.motes.emit(x, y, z, vx, vy, vz, life, size, r, g, b, alpha, 0.4, 1.6, lift);
  }
  /** Burst of dark smoke + violet sparks (death, spawn, impacts). */
  burst(p, { count = 20, radius = 0.6, up = 2, color = [0.6, 0.35, 1.0], smoke = 1, size = 1 } = {}) {
    const n = Math.max(2, Math.round(count * this.density));
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, s = Math.random();
      const vx = Math.cos(a) * (1 + s * 3), vz = Math.sin(a) * (1 + s * 3);
      if (Math.random() < smoke) this.wisp(p.x + Math.cos(a) * radius * s, p.y + Math.random() * radius, p.z + Math.sin(a) * radius * s, vx * 0.6, up * (0.4 + Math.random()), vz * 0.6, (0.6 + Math.random() * 0.8) * size, 0.9 + Math.random() * 1.1, 0.7);
      this.mote(p.x, p.y + Math.random() * radius, p.z, vx * 1.2, up * (0.5 + Math.random() * 1.2), vz * 1.2, 0.12 * size + Math.random() * 0.1, 0.5 + Math.random() * 0.8, color, 1.2, -2);
    }
  }
  pool(x, y, z, radius, duration, color = '#7a4cff', fade = 0.8) { return this.pools.add({ x, y, z, radius, kind: 2, duration, color, fade, alpha: 1 }); }
  telegraph(x, y, z, radius, duration, color = '#ff3a1a') { return this.tele.add({ x, y, z, radius, kind: 0, duration, color, boost: 1.6 }); }
  lineTelegraph(x, y, z, yaw, length, width, duration, color = '#ff3a1a') { return this.tele.add({ x, y, z, yaw, length, width, kind: 3, duration, color, boost: 1.0 }); }
  shockwave(x, y, z, radius, duration = 0.6, color = '#b07aff') { return this.tele.add({ x, y, z, radius, kind: 1, duration, color, boost: 2.2 }); }
  column(x, y, z, radius, height, duration) { this.columns.add(x, y, z, radius, height, duration); }
  update(dt, camera, viewportH) {
    this.time.value += dt;
    if (camera?.isPerspectiveCamera && viewportH) {
      const sc = viewportH / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
      this.smoke.uniforms.uScale.value = sc; this.motes.uniforms.uScale.value = sc;
    }
    this.smoke.update(dt); this.motes.update(dt);
    this.pools.update(dt); this.tele.update(dt); this.columns.update(dt);
  }
  clear() { this.smoke.clear(); this.motes.clear(); this.pools.clear(); this.tele.clear(); this.columns.clear(); }
  dispose() {
    this.smoke.dispose(); this.motes.dispose(); this.pools.dispose(); this.tele.dispose(); this.columns.dispose(); this.orbs.dispose();
    this.root.removeFromParent();
  }
}
