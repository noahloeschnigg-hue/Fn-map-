// Instanced rendering of all Schatten. One InstancedMesh per (type, part) + one shared eye batch.
// Per-instance dissolve + hit flash are fed through an instanced attribute `aDH` into the materials
// system's shadow shader (its uDissolve/uHit uniforms are redirected to the per-instance values).
import * as THREE from 'three';
import { buildModel } from './models.js';
import { TYPES } from './types.js';

const _m = new THREE.Matrix4(), _c = new THREE.Color();

/** Patch a materials-system shadow material so dissolve/hit come from the instance attribute aDH. */
function instancify(mat) {
  const orig = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, r) => {
    orig?.call(mat, shader, r);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aDH;\nvarying vec2 vVspDH;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvVspDH = aDH;');
    const decl = 'uniform float uDissolve; uniform float uHit;';
    if (shader.fragmentShader.includes(decl)) {
      shader.fragmentShader = shader.fragmentShader.replace(decl, 'varying vec2 vVspDH;\n#define uDissolve vVspDH.x\n#define uHit vVspDH.y\n');
    }
  };
  mat.customProgramCacheKey = () => 'vespera-shadow-inst';
  mat.needsUpdate = true;
  return mat;
}

/** Fallback shadow material (no materials service): dark body with a fresnel rim and per-instance dissolve. */
function fallbackShadow(edge, side = THREE.FrontSide) {
  const mat = new THREE.MeshStandardMaterial({ color: '#07060c', roughness: 0.35, metalness: 0.1, side });
  const edgeCol = new THREE.Color(edge);
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uEdge = { value: edgeCol };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aDH;\nvarying vec2 vVspDH;\nvarying vec3 vObj;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvVspDH = aDH; vObj = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uEdge;\nvarying vec2 vVspDH;\nvarying vec3 vObj;')
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
float nz = fract(sin(dot(floor(vObj * 14.0), vec3(12.9898, 78.233, 37.719))) * 43758.5453);
if (vVspDH.x > 0.0 && nz < vVspDH.x) discard;`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
{ float fr = pow(1.0 - clamp(abs(dot(normal, normalize(vViewPosition))), 0.0, 1.0), 2.4);
  totalEmissiveRadiance += uEdge * fr * 1.6 + vec3(vVspDH.y * 2.5); }`);
  };
  mat.customProgramCacheKey = () => 'vespera-shadow-fallback';
  return mat;
}

function glowMaterial() {
  return new THREE.MeshBasicMaterial({
    color: 0xffffff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false,
  });
}

class PartBatch {
  constructor(part, capacity, material, parent, shadows) {
    this.key = part.key;
    this.per = part.count;
    this.capacity = capacity * part.count;
    const geo = part.geo;
    this.dh = new THREE.InstancedBufferAttribute(new Float32Array(this.capacity * 2), 2);
    this.dh.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aDH', this.dh);
    this.mesh = new THREE.InstancedMesh(geo, material, this.capacity);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.castShadow = !!(part.shadow && shadows);
    this.mesh.receiveShadow = false;
    this.mesh.name = 'Schatten_' + part.key;
    this.isGlow = part.mat === 'glow';
    if (this.isGlow) {
      this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(this.capacity * 3), 3);
      this.mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
      this.mesh.renderOrder = 3;
    }
    parent.add(this.mesh);
    this.n = 0;
  }
  begin() { this.n = 0; }
  push(matrix, dissolve, hit, color) {
    if (this.n >= this.capacity) return;
    const i = this.n++;
    this.mesh.setMatrixAt(i, matrix);
    this.dh.array[i * 2] = dissolve; this.dh.array[i * 2 + 1] = hit;
    if (this.isGlow && color) this.mesh.instanceColor.setXYZ(i, color.r, color.g, color.b);
  }
  end() {
    this.mesh.count = this.n;
    if (this.n) {
      this.mesh.instanceMatrix.needsUpdate = true;
      this.dh.needsUpdate = true;
      if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    }
  }
  setShadows(on, partShadow) { this.mesh.castShadow = !!(on && partShadow); }
  dispose() { this.mesh.removeFromParent(); this.mesh.geometry.dispose(); this.mesh.dispose?.(); }
}

/** Renders all instances of one enemy type. */
class TypeBatch {
  constructor(typeId, root, materials, shadows) {
    const def = TYPES[typeId];
    this.type = typeId;
    this.model = buildModel(typeId);
    this.owned = [];
    const M = materials;
    const shadowName = def.boss ? 'shadow_boss' : 'shadow';
    const mk = (side) => {
      let mat;
      if (M?.create) {
        try { mat = M.create(shadowName, side === THREE.DoubleSide ? { side, edgeColor: def.edge } : { edgeColor: def.edge }); } catch { mat = null; }
      }
      if (mat?.userData?.uniforms) { instancify(mat); mat.userData.uniforms.uIntensity.value = def.boss ? 0.75 : 0.42; }
      else { mat?.dispose?.(); mat = fallbackShadow(def.edge, side); }
      this.owned.push(mat);
      return mat;
    };
    const mats = { body: mk(THREE.FrontSide), glow: glowMaterial() };
    this.owned.push(mats.glow);
    if (this.model.parts.some((p) => p.mat === 'wing')) mats.wing = mk(THREE.DoubleSide);
    this.mats = mats;
    this.parts = {};
    for (const p of this.model.parts) this.parts[p.key] = new PartBatch(p, def.capacity, mats[p.mat], root, shadows);
  }
  begin() { for (const k in this.parts) this.parts[k].begin(); }
  end() { for (const k in this.parts) this.parts[k].end(); }
  setShadows(on) { for (const p of this.model.parts) this.parts[p.key].setShadows(on, p.shadow); }
  dispose() {
    for (const k in this.parts) this.parts[k].dispose();
    for (const m of this.owned) m.dispose();
  }
}

/** Shared eye batch: tiny HDR spheres (bloom) with per-instance colour. */
class EyeBatch {
  constructor(root, capacity = 640) {
    const geo = new THREE.SphereGeometry(1, 8, 6);
    this.mat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false, fog: false });
    this.mesh = new THREE.InstancedMesh(geo, this.mat, capacity);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.name = 'Schatten_eyes';
    this.mesh.renderOrder = 2;
    root.add(this.mesh);
    this.capacity = capacity; this.n = 0;
  }
  begin() { this.n = 0; }
  push(matrix, r, g, b) {
    if (this.n >= this.capacity) return;
    this.mesh.setMatrixAt(this.n, matrix);
    this.mesh.instanceColor.setXYZ(this.n, r, g, b);
    this.n++;
  }
  end() {
    this.mesh.count = this.n;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor.needsUpdate = true;
  }
  dispose() { this.mesh.removeFromParent(); this.mesh.geometry.dispose(); this.mat.dispose(); }
}

export class EnemyBatches {
  constructor(scene, materials, quality = 'medium') {
    this.root = new THREE.Group();
    this.root.name = 'Schatten';
    scene.add(this.root);
    this.materials = materials;
    this.shadows = quality !== 'low';
    this.types = {};
    this.eyes = new EyeBatch(this.root);
  }
  /** Lazily create a type batch (first spawn of that type). */
  type(id) {
    if (!this.types[id]) this.types[id] = new TypeBatch(id, this.root, this.materials, this.shadows);
    return this.types[id];
  }
  setQuality(q) {
    this.shadows = q !== 'low';
    for (const k in this.types) this.types[k].setShadows(this.shadows);
  }
  begin() { for (const k in this.types) this.types[k].begin(); this.eyes.begin(); }
  end() { for (const k in this.types) this.types[k].end(); this.eyes.end(); }
  dispose() {
    for (const k in this.types) this.types[k].dispose();
    this.eyes.dispose();
    this.root.removeFromParent();
  }
}
export { _m as tmpMatrix, _c as tmpColor };
