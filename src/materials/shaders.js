// Shader patches (onBeforeCompile) for VESPERA materials:
//  - plaster grime: world-space darkening / rising damp near the ground + vertical rain streaks
//  - shadow creature: dark body, iridescent fresnel edges, crawling violet veins, wobble, dissolve, hit flash
// All patches keep three's lighting, shadows, fog, instancing and skinning working.

const NOISE_GLSL = /* glsl */`
float vsp_hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float vsp_noise(vec3 x) {
  vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(vsp_hash(i), vsp_hash(i + vec3(1,0,0)), f.x), mix(vsp_hash(i + vec3(0,1,0)), vsp_hash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(vsp_hash(i + vec3(0,0,1)), vsp_hash(i + vec3(1,0,1)), f.x), mix(vsp_hash(i + vec3(0,1,1)), vsp_hash(i + vec3(1,1,1)), f.x), f.y), f.z);
}`;

const WORLD_POS_VERTEX = /* glsl */`
  vec4 vspW = vec4(transformed, 1.0);
  #ifdef USE_BATCHING
    vspW = batchingMatrix * vspW;
  #endif
  #ifdef USE_INSTANCING
    vspW = instanceMatrix * vspW;
  #endif
  vspW = modelMatrix * vspW;
  vVspWorld = vspW.xyz;
`;

/** Adds ground grime to a MeshStandardMaterial. `shared` = { uGrimeHeight, uGrimeStrength, uGrimeGround } uniforms. */
export function applyGrime(material, shared) {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shared);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vVspWorld;')
      .replace('#include <project_vertex>', '#include <project_vertex>\n' + WORLD_POS_VERTEX);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vVspWorld;
uniform float uGrimeHeight; uniform float uGrimeStrength; uniform float uGrimeGround;`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
{
  vec3 p = vVspWorld;
  float gh = p.y - uGrimeGround;
  float xz = p.x + p.z;
  float streak = 0.5 + 0.5 * sin(xz * 5.3 + sin(xz * 1.7) * 3.0) * sin(xz * 2.9 + 1.3);
  float grime = 1.0 - smoothstep(0.0, uGrimeHeight * (0.55 + 0.7 * streak), gh);
  grime = pow(grime, 1.4);
  float splash = 1.0 - smoothstep(0.0, 0.18, gh);
  float g = clamp(uGrimeStrength * (0.38 * grime + 0.2 * splash), 0.0, 0.85);
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.93, 0.86, 0.76), clamp(grime * uGrimeStrength, 0.0, 1.0));
  diffuseColor.rgb *= 1.0 - g;
  roughnessFactor = min(1.0, roughnessFactor + 0.1 * grime);
}`);
  };
  material.customProgramCacheKey = () => 'vespera-grime';
}

/**
 * Shadow creature patch. `uniforms` = per-material { uDissolve, uHit, uEdgeColor, uIntensity, uWobble } plus shared uTime.
 */
export function applyShadow(material, uniforms) {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
uniform float uTime; uniform float uWobble;
varying vec3 vVspObj;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vVspObj = position;
{
  float w = sin(uTime * 2.7 + position.y * 5.0 + position.x * 3.0) * 0.6 + sin(uTime * 4.3 + position.z * 6.0) * 0.4;
  transformed += objectNormal * w * 0.025 * uWobble;
}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
uniform float uTime; uniform float uDissolve; uniform float uHit; uniform vec3 uEdgeColor; uniform float uIntensity;
varying vec3 vVspObj;
${NOISE_GLSL}`)
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
float vspN = vsp_noise(vVspObj * 3.0 + vec3(0.0, uTime * 0.4, 0.0)) * 0.65 + vsp_noise(vVspObj * 9.0) * 0.35;
float vspBurn = 0.0;
if (uDissolve > 0.0) {
  if (vspN < uDissolve) discard;
  vspBurn = 1.0 - smoothstep(0.0, 0.08, vspN - uDissolve);
}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
{
  vec3 V = normalize(vViewPosition);
  float fr = pow(1.0 - clamp(abs(dot(normal, V)), 0.0, 1.0), 2.4);
  vec3 ir = 0.5 + 0.5 * cos(6.28318 * (fr * 0.9 + uTime * 0.12 + vVspObj.y * 0.6 + vec3(0.0, 0.33, 0.67)));
  ir = mix(ir, uEdgeColor, 0.45);
  float vn = vsp_noise(vVspObj * 4.0 + vec3(0.0, -uTime * 0.5, uTime * 0.2));
  float vein = 1.0 - smoothstep(0.0, 0.035, abs(vn - 0.5));
  float pulse = 0.6 + 0.4 * sin(uTime * 3.0 + vVspObj.y * 4.0);
  vec3 add = ir * fr * 1.8 + uEdgeColor * vein * 0.9 * pulse + vec3(1.0, 0.55, 0.2) * vspBurn * 5.0 + vec3(uHit * 2.5);
  totalEmissiveRadiance += add * uIntensity;
  diffuseColor.rgb *= 1.0 - fr * 0.5;
}`);
  };
  material.customProgramCacheKey = () => 'vespera-shadow';
}
