// Instanced pose shaders: patch MeshStandardMaterial / MeshDepthMaterial so per-vertex part ids (attribute `npc`)
// are posed in the vertex shader from per-instance animation attributes. Also a screen-door (dither) fade so
// crowds can fade in/out without transparency sorting (works in the shadow pass too).
import * as THREE from 'three';

const FRAG_HEAD = /* glsl */`
varying vec3 vNpcCol;
varying float vNpcFade;
float npcIGN(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
`;
const FRAG_DISCARD = /* glsl */`
  if (vNpcFade < 0.999 && vNpcFade <= npcIGN(gl_FragCoord.xy)) discard;
`;

const COMMON_GLSL = /* glsl */`
varying vec3 vNpcCol;
varying float vNpcFade;
uniform float uNpcTime;
mat3 npcRX(float a) { float c = cos(a), s = sin(a); return mat3(1., 0., 0., 0., c, s, 0., -s, c); }
mat3 npcRY(float a) { float c = cos(a), s = sin(a); return mat3(c, 0., -s, 0., 1., 0., s, 0., c); }
mat3 npcRZ(float a) { float c = cos(a), s = sin(a); return mat3(c, s, 0., -s, c, 0., 0., 0., 1.); }
`;

export const sharedUniforms = { uNpcTime: { value: 0 } };

/**
 * header: GLSL defining attributes + `void npcPose(inout vec3 p, inout vec3 n)` + `void npcVarying()`.
 * Returns {material, depth} (depth = customDepthMaterial for shadows).
 */
export function makePosedMaterials(key, header, matOpts = {}) {
  const patch = (shader, isDepth) => {
    shader.uniforms.uNpcTime = sharedUniforms.uNpcTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n' + COMMON_GLSL + header)
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = normal;\n{ vec3 _npcP = position; npcPose(_npcP, objectNormal); }')
      .replace('#include <begin_vertex>', 'vec3 transformed = position;\n{ vec3 _npcN = vec3(0.0, 1.0, 0.0); npcPose(transformed, _npcN); }\nnpcVarying();');
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', FRAG_HEAD + '\nvoid main() {\n' + FRAG_DISCARD);
    if (!isDepth) shader.fragmentShader = shader.fragmentShader.replace('vec4 diffuseColor = vec4( diffuse, opacity );', 'vec4 diffuseColor = vec4( diffuse * vNpcCol, opacity );');
  };
  const material = new THREE.MeshStandardMaterial({ roughness: 0.78, metalness: 0.0, ...matOpts });
  material.onBeforeCompile = (s) => patch(s, false);
  material.customProgramCacheKey = () => 'npc-' + key;
  material.userData.noWet = false;
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  depth.onBeforeCompile = (s) => patch(s, true);
  depth.customProgramCacheKey = () => 'npc-depth-' + key;
  return { material, depth };
}

/** Creates instanced attributes on a geometry (cloned per InstancedMesh). spec: {name: itemSize} */
export function addInstanceAttributes(geometry, max, spec) {
  const out = {};
  for (const [name, size] of Object.entries(spec)) {
    const a = new THREE.InstancedBufferAttribute(new Float32Array(max * size), size);
    a.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute(name, a);
    out[name] = a;
  }
  return out;
}

// ---------------------------------------------------------------- people
// parts: 0 torso, 1 head, 2 thighL, 3 shinL, 4 thighR, 5 shinR, 6 upperArmL, 7 foreArmL, 8 upperArmR, 9 foreArmR,
//        10 hat (head), 11 bag (torso), 12 skirt
// slots: 0 skin, 1 shirt, 2 pants, 3 hair, 4 shoes, 5 hat, 6 leather, 7 eyes, 8 white (apron/teeth)
// modes: 0 walk, 1 sit, 2 idle/talk, 3 startled, 4 wave, 5 angry, 6 fallen, 7 sit-leaning(back)
export const PEOPLE_GLSL = /* glsl */`
attribute vec2 npc;
attribute vec4 iAnim;   // phase, mode, amp, fade
attribute vec4 iAnim2;  // headYaw, hat, bag, gesture
attribute vec3 iSkin;
attribute vec3 iShirt;
attribute vec3 iPants;
attribute vec3 iHair;
void npcPose(inout vec3 p, inout vec3 n) {
  int pi = int(npc.x + 0.5);
  float ph = iAnim.x, mode = iAnim.y, amp = iAnim.z;
  float tL = 0., tR = 0., kL = 0.06, kR = 0.06, aL = 0.03, aR = 0.03, eL = 0.18, eR = 0.18, rL = 0.07, rR = 0.07;
  float lean = 0., bob = 0., yoff = 0., headY = iAnim2.x, headP = 0.;
  float g = iAnim2.w;
  if (mode < 0.5 || (mode > 2.5 && mode < 3.5)) {
    float a = mode < 0.5 ? amp : 1.35;
    float s = sin(ph), c = cos(ph);
    tL = 0.42 * a * s; tR = -tL;
    kL = 0.08 + 0.85 * a * max(0., c); kR = 0.08 + 0.85 * a * max(0., -c);
    aL = -0.36 * a * s; aR = -aL;
    eL = 0.22 + 0.2 * a; eR = eL;
    bob = 0.028 * a * (abs(c) - 0.5);
    lean = 0.05 * a;
    headY *= 0.4;
    if (mode > 2.5) { aL = 2.3 + 0.15 * s; aR = 2.3 - 0.15 * s; rL = 0.45; rR = 0.45; eL = 0.7; eR = 0.7; lean = -0.12; }
  } else if (mode < 1.5 || mode > 6.5) {
    tL = 1.5; tR = 1.46; kL = 1.48; kR = 1.55; yoff = -0.45;
    aL = 0.42; aR = 0.42; eL = 0.95; eR = 0.9;
    float sip = pow(max(0., sin(ph * 0.31 + g * 3.0)), 8.0);
    eR += 0.85 * sip; aR += 0.35 * sip;
    float talk = max(0., sin(ph * 0.17 + g * 5.0));
    eL += 0.35 * talk * max(0., sin(ph * 2.3));
    headY += 0.3 * sin(ph * 0.21 + g * 2.0);
    headP = 0.07 * sin(ph * 0.13) - 0.05 * sip;
    lean = 0.1 + 0.04 * sin(ph * 0.29);
    if (mode > 6.5) { lean = -0.08; aL = 0.15; aR = 0.15; eL = 0.6; eR = 0.6; tL = 1.4; tR = 1.62; kL = 1.2; kR = 1.65; }
  } else if (mode < 2.5) {
    float sw = sin(ph * 0.5);
    tL = 0.03 * sw; tR = -0.03 * sw; kL = 0.05 + 0.04 * max(0., sw); kR = 0.05 + 0.04 * max(0., -sw);
    float gest = g * max(0., sin(ph * 0.45));
    eR = 0.18 + gest * (0.9 + 0.35 * sin(ph * 2.7)); aR = 0.03 + gest * (0.35 + 0.1 * sin(ph * 1.9));
    eL = 0.18 + g * 0.5 * max(0., sin(ph * 0.37 + 2.0)) * (1.0 + 0.3 * sin(ph * 3.1));
    headY += 0.35 * sin(ph * 0.23) * (1.0 - g * 0.5);
    headP = 0.05 * sin(ph * 0.31);
    bob = 0.004 * sin(ph);
    lean = 0.02 * sin(ph * 0.17);
  } else if (mode < 4.5) {
    aR = 2.75; rR = 0.4; eR = 0.35 + 0.45 * sin(ph * 4.0); headP = -0.08;
    aL = 0.05;
  } else if (mode < 5.5) {
    aR = 2.15 + 0.22 * sin(ph * 5.0); eR = 1.5; rR = 0.25; aL = -0.2; eL = 1.9; rL = 0.55; lean = 0.08; headP = 0.12;
    tL = 0.05; tR = -0.08;
  } else {
    tL = 0.35; tR = -0.15; kL = 0.7; kR = 0.2; aL = 2.6; aR = 1.2; rL = 0.9; rR = 0.5; eL = 0.4; eR = 0.9; headP = -0.25;
  }
  vec3 q = p, nn = n;
  const vec3 hipL = vec3(0.095, 0.93, 0.0), hipR = vec3(-0.095, 0.93, 0.0);
  const vec3 kneeL = vec3(0.095, 0.5, 0.0), kneeR = vec3(-0.095, 0.5, 0.0);
  const vec3 shL = vec3(0.215, 1.42, 0.0), shR = vec3(-0.215, 1.42, 0.0);
  const vec3 elL = vec3(0.225, 1.15, 0.0), elR = vec3(-0.225, 1.15, 0.0);
  const vec3 neck = vec3(0.0, 1.5, 0.0), hipC = vec3(0.0, 0.95, 0.0);
  if (pi == 2 || pi == 3) {
    if (pi == 3) { mat3 K = npcRX(kL); q = kneeL + K * (q - kneeL); nn = K * nn; }
    mat3 T = npcRX(-tL); q = hipL + T * (q - hipL); nn = T * nn;
  } else if (pi == 4 || pi == 5) {
    if (pi == 5) { mat3 K = npcRX(kR); q = kneeR + K * (q - kneeR); nn = K * nn; }
    mat3 T = npcRX(-tR); q = hipR + T * (q - hipR); nn = T * nn;
  } else if (pi == 12) {
    float a = (tL + tR) * 0.5 * 0.92;
    mat3 T = npcRX(-a); q = hipC + T * (q - hipC); nn = T * nn;
  } else {
    if (pi == 6 || pi == 7) {
      if (pi == 7) { mat3 E = npcRX(-eL); q = elL + E * (q - elL); nn = E * nn; }
      mat3 A = npcRZ(rL) * npcRX(-aL); q = shL + A * (q - shL); nn = A * nn;
    } else if (pi == 8 || pi == 9) {
      if (pi == 9) { mat3 E = npcRX(-eR); q = elR + E * (q - elR); nn = E * nn; }
      mat3 A = npcRZ(-rR) * npcRX(-aR); q = shR + A * (q - shR); nn = A * nn;
    } else if (pi == 1 || pi == 10) {
      mat3 H = npcRY(headY) * npcRX(headP); q = neck + H * (q - neck); nn = H * nn;
    }
    mat3 L = npcRX(-lean); q = hipC + L * (q - hipC); nn = L * nn;
  }
  if (pi == 10 && iAnim2.y < 0.5) q = vec3(0.0, 1.5, 0.0);
  if (pi == 11 && iAnim2.z < 0.5) q = vec3(0.0, 1.1, 0.0);
  q.y += bob + yoff;
  p = q; n = nn;
}
void npcVarying() {
  int s = int(npc.y + 0.5);
  vec3 c = iSkin;
  if (s == 1) c = iShirt;
  else if (s == 2) c = iPants;
  else if (s == 3) c = iHair;
  else if (s == 4) c = vec3(0.045, 0.035, 0.03);
  else if (s == 5) c = iPants * 0.55 + vec3(0.09, 0.075, 0.05);
  else if (s == 6) c = vec3(0.2, 0.1, 0.045);
  else if (s == 7) c = vec3(0.015);
  else if (s == 8) c = vec3(0.85, 0.83, 0.8);
  vNpcCol = c;
  vNpcFade = iAnim.w;
}
`;

// ---------------------------------------------------------------- pigeons
// parts: 0 body, 1 head, 2 wingL, 3 wingR ; slots 0 body, 1 neck (iridescent), 2 beak/feet, 3 dark tips, 4 eye
export const PIGEON_GLSL = /* glsl */`
attribute vec2 npc;
attribute vec4 iAnim; // phase, mode (0 ground, 1 fly, 2 glide), fade, tint
void npcPose(inout vec3 p, inout vec3 n) {
  int pi = int(npc.x + 0.5);
  float ph = iAnim.x, mode = iAnim.y;
  vec3 q = p, nn = n;
  if (pi == 1 && mode < 0.5) {
    float peck = pow(max(0., sin(ph * 0.9)), 6.0) * 0.9;
    float bobz = sin(ph * 2.0) * 0.015;
    mat3 R = npcRX(-peck) * npcRY(0.5 * sin(ph * 0.37));
    vec3 piv = vec3(0., 0.15, 0.05);
    q = piv + R * (q - piv); nn = R * nn; q.z += bobz;
  }
  if (pi == 2 || pi == 3) {
    float side = pi == 2 ? 1.0 : -1.0;
    float a = 0.0;
    if (mode > 0.5 && mode < 1.5) a = 0.15 + 1.05 * sin(ph * 2.0);
    else if (mode > 1.5) a = 0.25 + 0.08 * sin(ph);
    else a = -0.05;
    mat3 R = npcRZ(side * a);
    vec3 piv = vec3(side * 0.04, 0.16, 0.0);
    q = piv + R * (q - piv); nn = R * nn;
    if (mode > 0.5) { q.x = piv.x + (q.x - piv.x) * 1.0; }
  }
  p = q; n = nn;
}
void npcVarying() {
  int s = int(npc.y + 0.5);
  float t = iAnim.w;
  vec3 base = mix(vec3(0.33, 0.34, 0.38), vec3(0.55, 0.53, 0.52), t);
  if (t > 0.92) base = vec3(0.78, 0.74, 0.68);
  vec3 c = base;
  if (s == 1) c = mix(vec3(0.12, 0.3, 0.22), vec3(0.32, 0.18, 0.36), 0.5 + 0.5 * sin(uNpcTime * 0.7 + t * 9.0));
  else if (s == 2) c = vec3(0.55, 0.22, 0.2);
  else if (s == 3) c = base * 0.35;
  else if (s == 4) c = vec3(0.6, 0.25, 0.05);
  vNpcCol = c;
  vNpcFade = iAnim.y > 2.5 ? 0.0 : 1.0;
}
`;

// ---------------------------------------------------------------- cats
// parts: 0 body, 1 head, 2 tail, 3 frontL, 4 frontR, 5 backL, 6 backR ; slots 0 fur, 1 belly/white, 2 eyes, 3 nose, 4 stripes
export const CAT_GLSL = /* glsl */`
attribute vec2 npc;
attribute vec4 iAnim;  // phase, mode (0 sit, 1 loaf, 2 run, 3 groom), fade, headYaw
attribute vec3 iFur;
void npcPose(inout vec3 p, inout vec3 n) {
  int pi = int(npc.x + 0.5);
  float ph = iAnim.x, mode = iAnim.y;
  vec3 q = p, nn = n;
  const vec3 hip = vec3(0.0, 0.17, -0.16), shoulder = vec3(0.0, 0.17, 0.14), tailBase = vec3(0.0, 0.2, -0.22);
  float pitch = 0.0, legF = 0.0, legB = 0.0, drop = 0.0, headYaw = iAnim.w, headP = 0.0, tail = sin(ph * 0.8) * 0.5;
  if (mode < 0.5) { pitch = 0.78; legB = 1.25; legF = -0.78; headP = -0.7; tail = sin(ph * 0.6) * 0.35 + 0.2; }
  else if (mode < 1.5) { drop = -0.08; legF = 1.35; legB = 1.25; tail = sin(ph * 0.5) * 0.25 + 0.9; headP = 0.1 * sin(ph * 0.2); }
  else if (mode < 2.5) { float s = sin(ph); legF = 0.7 * s; legB = -0.7 * s; tail = 0.2 * s; drop = 0.03 * abs(cos(ph)); headP = 0.1; }
  else { pitch = 0.78; legB = 1.25; legF = -0.78; headP = -0.2 + 0.25 * sin(ph * 3.0); headYaw = 0.6; tail = sin(ph * 0.6) * 0.3; }
  if (pi == 3 || pi == 4) {
    if (mode < 0.5 || mode > 2.5) q.y = shoulder.y + (q.y - shoulder.y) * 2.2;
    float a = pi == 3 ? legF : (mode > 1.5 && mode < 2.5 ? -legF : legF);
    mat3 L = npcRX(-a); vec3 piv = shoulder; q = piv + L * (q - piv); nn = L * nn;
  } else if (pi == 5 || pi == 6) {
    float a = pi == 5 ? legB : (mode > 1.5 && mode < 2.5 ? -legB : legB);
    mat3 L = npcRX(-a); vec3 piv = hip; q = piv + L * (q - piv); nn = L * nn;
    if (mode < 1.5 || mode > 2.5) q.y = max(q.y, 0.02);
  } else if (pi == 1) {
    vec3 piv = vec3(0., 0.27, 0.2);
    mat3 H = npcRY(headYaw) * npcRX(headP); q = piv + H * (q - piv); nn = H * nn;
  } else if (pi == 2) {
    float rel = clamp((tailBase.z - q.z) / 0.32, 0.0, 1.0);
    float curl = (mode < 0.5 || mode > 2.5) ? 1.5 : 0.0;
    mat3 T = npcRY((tail + curl) * rel);
    q = tailBase + T * (q - tailBase); nn = T * nn;
  }
  // body pitch (sit) around the hip
  if (pi != 5 && pi != 6) { mat3 P = npcRX(-pitch); q = hip + P * (q - hip); nn = P * nn; }
  if (pi == 2 && (mode < 0.5 || mode > 2.5)) { q.y = max(q.y, 0.02 + 0.03 * sin(q.x * 20.0)); }
  q.y += drop;
  p = q; n = nn;
}
void npcVarying() {
  int s = int(npc.y + 0.5);
  vec3 c = iFur;
  if (s == 1) c = mix(iFur, vec3(0.85, 0.82, 0.78), 0.75);
  else if (s == 2) c = vec3(0.55, 0.62, 0.15);
  else if (s == 3) c = vec3(0.7, 0.35, 0.38);
  else if (s == 4) c = iFur * 0.45;
  vNpcCol = c;
  vNpcFade = iAnim.z;
}
`;

// ---------------------------------------------------------------- simple fade (cars, chairs)
export const FADE_GLSL = /* glsl */`
attribute float iFade;
void npcPose(inout vec3 p, inout vec3 n) {}
void npcVarying() {
#ifdef USE_COLOR
  vNpcCol = vec3(1.0);
#else
  vNpcCol = vec3(1.0);
#endif
  vNpcFade = iFade;
}
`;
