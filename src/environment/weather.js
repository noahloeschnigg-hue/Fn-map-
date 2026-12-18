// Weather visuals: GPU rain streaks (wrapping volume around the camera, no per-frame CPU work),
// rain splash ripples on the ground plane around the player, wind model with gusts, and
// drifting olive leaves carried by gusts.
import * as THREE from 'three';

const rainVert = /* glsl */`
attribute vec3 aSeed;   // 0..1 position inside the volume
attribute float aEnd;   // 0 = head, 1 = tail
uniform vec3 uCenter;
uniform vec3 uBox;
uniform float uTime;
uniform float uSpeed;
uniform vec2 uWind;
uniform float uLength;
uniform float uAmount;
varying float vAlpha;
void main() {
  vec3 fall = vec3(uWind.x, -uSpeed, uWind.y);
  vec3 p = aSeed * uBox + fall * uTime;
  // wrap into the volume centred on the camera
  vec3 local = mod(p - uCenter + uBox * 0.5, uBox) - uBox * 0.5;
  vec3 world = uCenter + local;
  world -= normalize(fall) * uLength * aEnd;
  float visible = step(aSeed.x * 0.999, uAmount); // thin out by amount
  float edge = 1.0 - smoothstep(0.35, 0.5, max(abs(local.x) / uBox.x, abs(local.z) / uBox.z));
  vAlpha = visible * edge * mix(0.9, 0.15, aEnd);
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
  if (visible < 0.5) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}
`;
const rainFrag = /* glsl */`
uniform vec3 uColor;
uniform float uOpacity;
varying float vAlpha;
void main() { gl_FragColor = vec4(uColor, vAlpha * uOpacity); }
`;

const splashVert = /* glsl */`
attribute vec3 aSeed;
uniform vec3 uCenter;
uniform float uTime;
uniform float uRadius;
uniform float uAmount;
uniform float uGround;
varying vec2 vUv;
varying float vT;
varying float vOn;
void main() {
  float life = 0.55;
  float cycle = uTime / life + aSeed.z * 17.0;
  float id = floor(cycle);
  vT = fract(cycle);
  // new random spot each cycle
  vec2 h = fract(sin(vec2(id * 12.9898 + aSeed.x * 78.233, id * 39.346 + aSeed.y * 11.135)) * 43758.5453);
  vec2 xz = uCenter.xz + (h - 0.5) * 2.0 * uRadius;
  float s = 0.05 + vT * 0.32;
  vec3 world = vec3(xz.x + position.x * s, uGround + 0.03, xz.y + position.y * s);
  vUv = uv;
  vOn = step(aSeed.x, uAmount);
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
  if (vOn < 0.5) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}
`;
const splashFrag = /* glsl */`
uniform vec3 uColor;
varying vec2 vUv;
varying float vT;
varying float vOn;
void main() {
  float r = length(vUv * 2.0 - 1.0);
  float ring = smoothstep(0.08, 0.0, abs(r - 0.82)) ;
  float a = ring * (1.0 - vT) * vOn * 0.55;
  gl_FragColor = vec4(uColor, a);
}
`;

function makeRain(count) {
  const geo = new THREE.BufferGeometry();
  const seed = new Float32Array(count * 2 * 3);
  const end = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) {
    const x = Math.random(), y = Math.random(), z = Math.random();
    for (let k = 0; k < 2; k++) {
      seed.set([x, y, z], (i * 2 + k) * 3);
      end[i * 2 + k] = k;
    }
  }
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 2 * 3), 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 3));
  geo.setAttribute('aEnd', new THREE.BufferAttribute(end, 1));
  return geo;
}

export class Weather {
  constructor(scene, { quality = 'medium' } = {}) {
    this.scene = scene;
    this.group = new THREE.Group();
    this.group.name = 'VesperaWeather';
    scene.add(this.group);

    this.rainUniforms = {
      uCenter: { value: new THREE.Vector3() },
      uBox: { value: new THREE.Vector3(36, 22, 36) },
      uTime: { value: 0 },
      uSpeed: { value: 15 },
      uWind: { value: new THREE.Vector2() },
      uLength: { value: 0.8 },
      uAmount: { value: 0 },
      uColor: { value: new THREE.Color('#dfe8f4') },
      uOpacity: { value: 0.5 },
    };
    this.rainMat = new THREE.ShaderMaterial({
      name: 'Rain', uniforms: this.rainUniforms, vertexShader: rainVert, fragmentShader: rainFrag,
      transparent: true, depthWrite: false, fog: false,
    });
    this.rain = null;

    this.splashUniforms = {
      uCenter: { value: new THREE.Vector3() },
      uTime: { value: 0 }, uRadius: { value: 12 }, uAmount: { value: 0 }, uGround: { value: 0 },
      uColor: { value: new THREE.Color('#d8e2ee') },
    };
    this.splashMat = new THREE.ShaderMaterial({
      name: 'RainSplash', uniforms: this.splashUniforms, vertexShader: splashVert, fragmentShader: splashFrag,
      transparent: true, depthWrite: false, fog: false,
    });
    this.splashes = null;

    // leaves
    this.leafMat = new THREE.MeshStandardMaterial({ color: '#6f7a45', roughness: 0.7, side: THREE.DoubleSide });
    const lg = new THREE.PlaneGeometry(0.13, 0.05, 2, 1);
    const lp = lg.attributes.position;
    for (let i = 0; i < lp.count; i++) lp.setZ(i, Math.abs(lp.getX(i)) * -0.25);
    lg.computeVertexNormals();
    this.leafGeo = lg;
    this.leaves = null;
    this.leafData = [];

    this.setQuality(quality);
  }

  setQuality(q) {
    const rainCount = { low: 1800, medium: 4000, high: 7000 }[q] || 4000;
    const splashCount = { low: 60, medium: 160, high: 260 }[q] || 160;
    const leafCount = { low: 24, medium: 60, high: 110 }[q] || 60;
    if (this.rain) { this.rain.geometry.dispose(); this.rain.removeFromParent(); }
    this.rain = new THREE.LineSegments(makeRain(rainCount), this.rainMat);
    this.rain.frustumCulled = false; this.rain.renderOrder = 20; this.rain.name = 'Rain';
    this.group.add(this.rain);

    if (this.splashes) { this.splashes.geometry.dispose(); this.splashes.removeFromParent(); }
    const sg = new THREE.InstancedBufferGeometry();
    const base = new THREE.PlaneGeometry(1, 1);
    sg.index = base.index; sg.attributes.position = base.attributes.position; sg.attributes.uv = base.attributes.uv;
    const seeds = new Float32Array(splashCount * 3);
    for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random();
    sg.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 3));
    sg.instanceCount = splashCount;
    this.splashes = new THREE.Mesh(sg, this.splashMat);
    this.splashes.frustumCulled = false; this.splashes.renderOrder = 5; this.splashes.name = 'RainSplashes';
    this.group.add(this.splashes);

    if (this.leaves) { this.leaves.removeFromParent(); this.leaves.dispose?.(); }
    this.leaves = new THREE.InstancedMesh(this.leafGeo, this.leafMat, leafCount);
    this.leaves.frustumCulled = false; this.leaves.castShadow = false; this.leaves.name = 'WindLeaves';
    this.leafData = Array.from({ length: leafCount }, () => ({ p: new THREE.Vector3(), v: new THREE.Vector3(), r: new THREE.Euler(), w: new THREE.Vector3(), life: 0, alive: false }));
    const m = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < leafCount; i++) this.leaves.setMatrixAt(i, m);
    this.group.add(this.leaves);
  }

  /**
   * @param dt game dt, @param t time accumulator, @param cam camera position, @param focus player position,
   * @param rain 0..1, @param wind {x,z,strength,gust}, @param groundY
   */
  update(dt, t, cam, focus, rain, wind, groundY = 0, leafAmount = 0) {
    const u = this.rainUniforms;
    u.uTime.value = t;
    u.uCenter.value.copy(cam);
    u.uAmount.value = rain;
    u.uSpeed.value = 13 + rain * 6;
    u.uWind.value.set(wind.x * (1.5 + wind.strength * 4), wind.z * (1.5 + wind.strength * 4));
    this.rain.visible = rain > 0.01;

    const s = this.splashUniforms;
    s.uTime.value = t; s.uCenter.value.copy(focus); s.uAmount.value = rain; s.uGround.value = groundY;
    this.splashes.visible = rain > 0.05;

    // leaves
    const L = this.leafData, im = this.leaves;
    const want = leafAmount;
    const _m = this._m || (this._m = new THREE.Matrix4());
    const _q = this._q || (this._q = new THREE.Quaternion());
    const _s = this._s || (this._s = new THREE.Vector3(1, 1, 1));
    let anyAlive = false;
    for (let i = 0; i < L.length; i++) {
      const d = L[i];
      if (!d.alive) {
        if (want > 0.05 && Math.random() < want * dt * 0.6) {
          // spawn upwind, above head height
          const a = Math.random() * Math.PI * 2, r = 4 + Math.random() * 16;
          d.p.set(focus.x + Math.cos(a) * r - wind.x * 8, focus.y + 3 + Math.random() * 6, focus.z + Math.sin(a) * r - wind.z * 8);
          d.v.set(wind.x * 3, -0.6, wind.z * 3);
          d.r.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
          d.w.set(Math.random() * 6 - 3, Math.random() * 6 - 3, Math.random() * 6 - 3);
          d.life = 6 + Math.random() * 6; d.alive = true;
        } else continue;
      }
      anyAlive = true;
      d.life -= dt;
      const push = 1.5 + wind.strength * 5 + wind.gust * 4;
      d.v.x += (wind.x * push - d.v.x) * dt * 1.4;
      d.v.z += (wind.z * push - d.v.z) * dt * 1.4;
      d.v.y += (-0.7 + Math.sin(t * 3 + i) * 0.6 - d.v.y) * dt * 2;
      d.p.addScaledVector(d.v, dt);
      d.r.x += d.w.x * dt; d.r.y += d.w.y * dt; d.r.z += d.w.z * dt;
      let sc = 1;
      if (d.p.y < groundY + 0.03) { d.p.y = groundY + 0.03; d.v.multiplyScalar(0.2); d.w.multiplyScalar(0.9); }
      if (d.life < 1) sc = Math.max(0, d.life);
      if (d.life <= 0 || d.p.distanceToSquared(focus) > 40 * 40) { d.alive = false; sc = 0; }
      _q.setFromEuler(d.r); _s.setScalar(sc);
      _m.compose(d.p, _q, _s);
      im.setMatrixAt(i, _m);
    }
    im.visible = anyAlive;
    if (anyAlive) im.instanceMatrix.needsUpdate = true;
  }

  dispose() {
    this.rain?.geometry.dispose(); this.rainMat.dispose();
    this.splashes?.geometry.dispose(); this.splashMat.dispose();
    this.leaves?.dispose?.(); this.leafGeo.dispose(); this.leafMat.dispose();
    this.group.removeFromParent();
  }
}
