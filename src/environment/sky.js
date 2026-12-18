// Procedural sky dome for VESPERA: gradient atmosphere, sun disk + Mie-like glow, twilight band,
// animated fbm cloud layer (lit by the sun, silver linings), stars with twinkle, a subtle milky way and
// a cratered moon. Outputs linear HDR (tone mapping happens in the renderer's OutputPass).
import * as THREE from 'three';

const vertexShader = /* glsl */`
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position = p.xyww; // always at the far plane
}
`;

const fragmentShader = /* glsl */`
precision highp float;
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uGround;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform float uSunIntensity;
uniform float uSunSize;
uniform vec3 uMoonDir;
uniform vec3 uMoonColor;
uniform float uMoonAlpha;
uniform float uStars;
uniform float uTime;
uniform float uCloudCover;
uniform float uCloudDark;
uniform vec3 uCloudLit;
uniform vec3 uCloudShade;
uniform vec2 uCloudOffset;
uniform float uTwilight;
uniform float uHaze;
uniform vec3 uFogColor;
uniform float uEnvPass;
varying vec3 vDir;

float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float hash13(vec3 p3) { p3 = fract(p3 * 0.1031); p3 += dot(p3, p3.zyx + 31.32); return fract((p3.x + p3.y) * p3.z); }
vec3 hash33(vec3 p3) { p3 = fract(p3 * vec3(0.1031, 0.1030, 0.0973)); p3 += dot(p3, p3.yxz + 33.33); return fract((p3.xxy + p3.yxx) * p3.zyx); }
float vnoise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash12(i), hash12(i + vec2(1.0, 0.0)), u.x), mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
  float s = 0.0; float a = 0.5;
  mat2 r = mat2(0.8, -0.6, 0.6, 0.8);
  for (int i = 0; i < CLOUD_OCTAVES; i++) { s += a * vnoise(p); p = r * p * 2.03 + 11.7; a *= 0.5; }
  return s;
}

void main() {
  vec3 dir = normalize(vDir);
  float h = dir.y;
  float hp = max(h, 0.0);

  // --- atmosphere gradient --------------------------------------------------------
  float t = pow(hp, 0.32);
  vec3 col = mix(uHorizon, uZenith, t);
  float sunDot = dot(dir, uSunDir);
  float sd = max(sunDot, 0.0);

  // twilight band: warm horizon glow concentrated around the sun azimuth
  vec2 dxz = normalize(dir.xz + 1e-5);
  vec2 sxz = normalize(uSunDir.xz + 1e-5);
  float az = dot(dxz, sxz) * 0.5 + 0.5;
  float band = pow(1.0 - hp, 6.0) * pow(az, 2.5);
  float twl = uTwilight * smoothstep(-0.18, 0.03, uSunDir.y);
  col += uSunColor * band * twl;
  // opposite side: faint "belt of Venus" pink at twilight
  col += vec3(0.30, 0.12, 0.18) * pow(1.0 - hp, 4.0) * pow(1.0 - az, 3.0) * twl * 0.25;

  // Mie-ish forward scattering around the sun
  float sunVis = smoothstep(-0.12, 0.02, uSunDir.y);
  col += uSunColor * (pow(sd, 5.0) * 0.07 + pow(sd, 32.0) * 0.3 + pow(sd, 400.0) * 1.4) * uSunIntensity * sunVis;

  // --- stars + milky way -------------------------------------------------------------
  if (uStars > 0.001 && h > -0.05) {
    vec3 p = dir * 210.0;
    vec3 ip = floor(p);
    float r = hash13(ip);
    vec3 off = hash33(ip) - 0.5;
    float d = length(fract(p) - 0.5 - off * 0.6);
    float bright = step(0.972, r) * (0.4 + 2.6 * pow(hash13(ip + 7.1), 6.0));
    float tw = 0.65 + 0.35 * sin(uTime * (1.5 + r * 5.0) + r * 60.0);
    float star = bright * smoothstep(0.16, 0.0, d) * tw;
    vec3 sc = mix(vec3(0.75, 0.82, 1.0), vec3(1.0, 0.85, 0.7), hash13(ip + 3.3));
    // milky way: band along a tilted great circle
    vec3 mwAxis = normalize(vec3(0.35, 0.55, 0.76));
    float mw = exp(-pow(dot(dir, mwAxis) * 3.2, 2.0));
    float mwn = fbm(dir.xz * 6.0 + dir.y * 3.0);
    col += vec3(0.35, 0.38, 0.55) * mw * mwn * 0.10 * uStars;
    col += sc * star * (1.0 + mw * 1.5) * uStars * smoothstep(-0.05, 0.15, h) * (1.0 - uEnvPass);
  }

  // --- moon ------------------------------------------------------------------------------
  if (uMoonAlpha > 0.001) {
    float md = dot(dir, uMoonDir);
    float moonSize = 0.028;
    float edge = cos(moonSize);
    float disk = smoothstep(edge - 0.00006, edge + 0.00004, md);
    // craters: noise on the disk's local plane
    vec3 mt = normalize(cross(uMoonDir, vec3(0.0, 1.0, 0.0)) + 1e-5);
    vec3 mb = cross(uMoonDir, mt);
    vec2 muv = vec2(dot(dir, mt), dot(dir, mb)) / moonSize;
    float cr = vnoise(muv * 3.0 + 4.0) * 0.6 + vnoise(muv * 7.0) * 0.4;
    // gentle terminator for a gibbous look
    float phase = smoothstep(-0.9, 0.4, muv.x + 0.35);
    vec3 moonCol = uMoonColor * (0.75 + 0.5 * cr) * mix(0.18, 1.0, phase);
    col = mix(col, moonCol * 3.2, disk * uMoonAlpha);
    float halo = pow(max(md, 0.0), 900.0) * 0.6 + pow(max(md, 0.0), 60.0) * 0.08;
    col += uMoonColor * halo * uMoonAlpha;
  }

  // --- clouds ------------------------------------------------------------------------------
  if (h > 0.0 && uCloudCover > 0.001) {
    vec2 uv = dir.xz / (h + 0.15) * 1.6 + uCloudOffset;
    float n = fbm(uv);
    float n2 = fbm(uv * 2.7 - uCloudOffset * 0.6 + 3.0);
    float shape = n * 0.75 + n2 * 0.35;
    float cover = mix(0.78, 0.22, uCloudCover);
    float dens = smoothstep(cover, cover + 0.2, shape);
    // fake self-shadowing: sample towards the sun
    vec2 toSun = normalize(uSunDir.xz + 1e-4) * 0.08;
    float ns = fbm(uv + toSun) * 0.75 + n2 * 0.35;
    float shadow = clamp((ns - shape) * 3.0 + 0.5, 0.0, 1.0);
    vec3 lit = mix(uCloudLit, uCloudShade, shadow * 0.8 + uCloudDark * 0.6);
    // silver lining near the sun
    float edgeGlow = (1.0 - dens) * dens * 4.0;
    lit += uSunColor * (pow(sd, 10.0) * (0.6 + edgeGlow * 1.8)) * uSunIntensity * 0.5 * sunVis;
    float fade = smoothstep(0.0, 0.18, h);
    col = mix(col, lit, dens * fade * 0.95);
  }

  // --- sun disk (after clouds; dimmed by them via cover) --------------------------------------
  float diskEdge = cos(uSunSize);
  float disk = smoothstep(diskEdge, cos(uSunSize * 0.7), sunDot);
  float diskVis = smoothstep(-0.015, 0.01, h) * (1.0 - uCloudCover * 0.8);
  col += uSunColor * disk * diskVis * uSunIntensity * mix(40.0, 4.0, uEnvPass);

  // --- horizon haze into fog colour, ground below -------------------------------------------
  col = mix(col, uFogColor, uHaze * (1.0 - smoothstep(0.0, 0.12, h)));
  col = mix(col, uGround, smoothstep(0.0, -0.12, h));

  // tiny dither against banding
  col += (hash12(gl_FragCoord.xy + uTime) - 0.5) / 512.0;
  gl_FragColor = vec4(max(col, 0.0), 1.0);
}
`;

export function createSky({ octaves = 4 } = {}) {
  const uniforms = {
    uZenith: { value: new THREE.Color('#3f86d8') },
    uHorizon: { value: new THREE.Color('#d6e4ee') },
    uGround: { value: new THREE.Color('#6f6458') },
    uSunDir: { value: new THREE.Vector3(0, 1, 0) },
    uSunColor: { value: new THREE.Color('#fff2dc') },
    uSunIntensity: { value: 1 },
    uSunSize: { value: 0.022 },
    uMoonDir: { value: new THREE.Vector3(0, -1, 0) },
    uMoonColor: { value: new THREE.Color('#dfe6ff') },
    uMoonAlpha: { value: 0 },
    uStars: { value: 0 },
    uTime: { value: 0 },
    uCloudCover: { value: 0.35 },
    uCloudDark: { value: 0 },
    uCloudLit: { value: new THREE.Color('#ffffff') },
    uCloudShade: { value: new THREE.Color('#9aa7bb') },
    uCloudOffset: { value: new THREE.Vector2() },
    uTwilight: { value: 0 },
    uHaze: { value: 0.6 },
    uFogColor: { value: new THREE.Color('#d6e4ee') },
    uEnvPass: { value: 0 },
  };
  const material = new THREE.ShaderMaterial({
    name: 'VesperaSky',
    uniforms,
    vertexShader,
    fragmentShader,
    defines: { CLOUD_OCTAVES: octaves },
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: true,
    fog: false,
  });
  const geometry = new THREE.SphereGeometry(1, 48, 24);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'VesperaSky';
  mesh.frustumCulled = false;
  mesh.renderOrder = -1000;
  mesh.scale.setScalar(900);
  mesh.castShadow = mesh.receiveShadow = false;
  mesh.matrixAutoUpdate = true;

  // Second mesh (same material) for PMREM environment captures.
  const envMesh = new THREE.Mesh(geometry, material);
  envMesh.scale.setScalar(50);
  envMesh.frustumCulled = false;
  const envScene = new THREE.Scene();
  envScene.add(envMesh);

  return {
    mesh, material, uniforms, envScene,
    setOctaves(n) {
      if (material.defines.CLOUD_OCTAVES === n) return;
      material.defines.CLOUD_OCTAVES = n;
      material.needsUpdate = true;
    },
    dispose() { geometry.dispose(); material.dispose(); mesh.removeFromParent(); },
  };
}
