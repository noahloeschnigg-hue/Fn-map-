// Lantern beam visuals: volumetric-looking additive light cone (two layers), hot glow at the lantern,
// splash glow where the beam lands, and a real SpotLight (always in the scene so the light count never
// changes → no shader recompiles; intensity 0 while off).
import * as THREE from 'three';

const CONE_VERT = /* glsl */`
  varying vec2 vUv;
  varying vec3 vN;
  varying vec3 vV;
  varying vec3 vAxis;
  void main() {
    vUv = uv;
    vAxis = normalize((modelViewMatrix * vec4(0.0, 0.0, 1.0, 0.0)).xyz);
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vN = normalize(normalMatrix * normal);
    vV = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
  }
`;
const CONE_FRAG = /* glsl */`
  uniform vec3 uColor;
  uniform float uIntensity;
  uniform float uTime;
  uniform float uLen;      // 0..1 visible length (blocked beams are shorter)
  uniform float uCore;
  varying vec2 vUv;
  varying vec3 vN;
  varying vec3 vV;
  varying vec3 vAxis;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
  }
  void main() {
    float along = 1.0 - vUv.y;                  // 0 at the lantern, 1 at the far end
    if (along > uLen) discard;
    float facing = abs(dot(normalize(vN), normalize(vV)));
    float soft = mix(smoothstep(0.0, 0.7, facing), pow(facing, 2.0), uCore);
    float startFade = smoothstep(0.0, 0.06, along);
    float endFade = 1.0 - smoothstep(uLen * 0.3, uLen, along);
    float axisView = abs(dot(normalize(vAxis), normalize(vV)));
    float endOn = mix(1.0, 0.45, smoothstep(0.6, 0.98, axisView));
    float dust = noise(vec2(vUv.x * 12.0, along * 3.5 - uTime * 0.9)) * 0.6
               + noise(vec2(vUv.x * 24.0 + uTime * 0.2, along * 7.0 - uTime * 1.7)) * 0.4;
    float flick = 0.94 + 0.06 * sin(uTime * 31.0) * sin(uTime * 17.0);
    float a = soft * startFade * endFade * endOn * (0.6 + 0.4 * dust) * uIntensity * flick;
    a *= mix(1.0, 1.8, pow(1.0 - along, 2.0));   // denser near the lantern
    vec3 col = uColor * a;
    gl_FragColor = vec4(col, 1.0);
  }
`;

function glowTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.18, 'rgba(255,236,190,0.85)');
  g.addColorStop(0.45, 'rgba(255,180,90,0.28)');
  g.addColorStop(1, 'rgba(255,140,40,0)');
  x.fillStyle = g; x.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
let _glowTex = null;
export function sharedGlowTexture() { return _glowTex || (_glowTex = glowTexture()); }

export class BeamVisual {
  constructor(scene, cfg, quality = 'medium') {
    this.cfg = cfg;
    this.group = new THREE.Group(); this.group.name = 'lantern-beam';
    this.group.visible = false;
    scene.add(this.group);
    const radius = Math.tan(THREE.MathUtils.degToRad(cfg.angle)) * 0.85;
    // open cylinder from tip (r≈0.03) at the origin to the far end along +Z, length 1 (scaled by range)
    const mk = (rTip, rEnd, seg) => {
      const g = new THREE.CylinderGeometry(rTip, rEnd, 1, seg, 6, true);
      g.translate(0, -0.5, 0); g.rotateX(-Math.PI / 2);   // tip at origin, end at +Z = 1
      return g;
    };
    this.uniforms = {
      uColor: { value: new THREE.Color(0xffbf66) }, uIntensity: { value: 0 }, uTime: { value: 0 }, uLen: { value: 1 }, uCore: { value: 0 },
    };
    this.coreUniforms = {
      uColor: { value: new THREE.Color('#fff1cf') }, uIntensity: { value: 0 }, uTime: this.uniforms.uTime, uLen: this.uniforms.uLen, uCore: { value: 1 },
    };
    const mat = (u) => new THREE.ShaderMaterial({
      uniforms: u, vertexShader: CONE_VERT, fragmentShader: CONE_FRAG,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    });
    this.outer = new THREE.Mesh(mk(0.05, radius, 28), mat(this.uniforms));
    this.inner = new THREE.Mesh(mk(0.025, radius * 0.45, 20), mat(this.coreUniforms));
    for (const m of [this.outer, this.inner]) { m.frustumCulled = false; m.renderOrder = 9; this.group.add(m); }

    const tex = sharedGlowTexture();
    this.sourceGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color: '#ffd08a', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.sourceGlow.scale.setScalar(0.9); this.sourceGlow.renderOrder = 11;
    this.group.add(this.sourceGlow);
    this.endGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color: '#ffb35a', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 }));
    this.endGlow.renderOrder = 11;
    scene.add(this.endGlow);

    this.spot = new THREE.SpotLight('#ffd6a0', 0, cfg.spotDistance, THREE.MathUtils.degToRad(cfg.angle * 1.25), 0.6, 1.4);
    this.spot.castShadow = false;
    this.spot.name = 'lantern-beam-spot';
    scene.add(this.spot); scene.add(this.spot.target);
    this.level = 0;          // 0..1 smoothed on/off
    this.flicker = 0;
    this.quality = quality;
  }

  /** origin/dir: world; len: m of unblocked beam; on: bool; strength: 0..1 (sputter when low oil) */
  update(dt, t, origin, dir, len, on, strength = 1, hitPoint = null) {
    const k = on ? 18 : 9;
    this.level += ((on ? strength : 0) - this.level) * (1 - Math.exp(-dt * k));
    if (on && Math.random() < 0.02) this.flicker = 0.35;          // tiny filament flicker
    this.flicker *= Math.exp(-dt * 20);
    const L = Math.max(0, this.level * (1 - this.flicker));
    const vis = L > 0.01;
    this.group.visible = vis;
    this.uniforms.uTime.value = t;
    if (!vis) { this.spot.intensity = 0; this.endGlow.material.opacity = 0; this.endGlow.visible = false; return; }
    const range = this.cfg.range;
    this.group.position.copy(origin);
    _m.lookAt(dir, _zero, _up);
    this.group.quaternion.setFromRotationMatrix(_m);
    this.outer.scale.set(range, range, range);
    this.inner.scale.set(range, range, range);
    this.uniforms.uLen.value = Math.min(1, len / range);
    this.uniforms.uIntensity.value = 0.95 * L;
    this.coreUniforms.uIntensity.value = 1.6 * L;
    this.sourceGlow.material.opacity = Math.min(1, L * 1.2);
    this.sourceGlow.scale.setScalar(0.75 + 0.15 * Math.sin(t * 23) + 0.25 * L);
    this.spot.position.copy(origin);
    this.spot.target.position.copy(origin).addScaledVector(dir, 6);
    this.spot.intensity = this.cfg.spotIntensity * L;
    // where the beam lands
    if (hitPoint) {
      this.endGlow.visible = true;
      this.endGlow.position.copy(hitPoint);
      const s = 1.2 + Math.min(2.2, len * 0.12);
      this.endGlow.scale.setScalar(s * (0.9 + 0.1 * Math.sin(t * 40)));
      this.endGlow.material.opacity = 0.55 * L;
    } else { this.endGlow.visible = false; }
  }

  dispose() {
    this.group.removeFromParent(); this.endGlow.removeFromParent();
    this.spot.target.removeFromParent(); this.spot.removeFromParent();
    for (const m of [this.outer, this.inner]) { m.geometry.dispose(); m.material.dispose(); }
    this.sourceGlow.material.dispose(); this.endGlow.material.dispose();
  }
}
const _m = new THREE.Matrix4();
const _zero = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
