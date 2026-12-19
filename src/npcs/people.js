// Stylised townsfolk: two body variants (trousers / skirt-dress) built from primitives with per-vertex part ids,
// rendered as InstancedMeshes posed in the vertex shader (see shaders.js PEOPLE_GLSL).
import * as THREE from 'three';
import { PieceBuilder, mat } from './util.js';
import { makePosedMaterials, addInstanceAttributes, PEOPLE_GLSL } from './shaders.js';

const P = { torso: 0, head: 1, thighL: 2, shinL: 3, thighR: 4, shinR: 5, uaL: 6, faL: 7, uaR: 8, faR: 9, hat: 10, bag: 11, skirt: 12 };
const S = { skin: 0, shirt: 1, pants: 2, hair: 3, shoes: 4, hat: 5, leather: 6, eyes: 7, white: 8 };

function lathe(profile, seg = 12) {
  return new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), seg);
}

export function buildPersonGeometry(variant = 0) {
  const B = new PieceBuilder();
  const skirt = variant === 1;
  // legs
  for (const side of [1, -1]) {
    const x = 0.095 * side;
    const thigh = side > 0 ? P.thighL : P.thighR, shin = side > 0 ? P.shinL : P.shinR;
    B.add(new THREE.CylinderGeometry(0.074, 0.058, 0.45, 8), mat(x, 0.72, 0), thigh, skirt ? S.skin : S.pants);
    B.add(new THREE.CylinderGeometry(0.056, 0.044, 0.44, 8), mat(x, 0.29, -0.005), shin, skirt ? S.skin : S.pants);
    // knee cap smooth join
    B.add(new THREE.SphereGeometry(0.058, 8, 6), mat(x, 0.5, 0), shin, skirt ? S.skin : S.pants);
    // shoe
    const shoe = new THREE.SphereGeometry(0.07, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2);
    B.add(shoe, mat(x, 0.02, 0.045, 0, 0, 0, 0.75, 0.9, 1.75), shin, S.shoes);
    B.add(new THREE.CylinderGeometry(0.052, 0.052, 0.03, 8), mat(x, 0.02, 0.045, 0, 0, 0, 1.0, 1, 2.2), shin, S.shoes);
  }
  // hips / skirt
  if (skirt) {
    B.add(lathe([[0.0, 0.0], [0.27, 0.0], [0.24, 0.12], [0.19, 0.3], [0.155, 0.46], [0.0, 0.47]], 14), mat(0, 0.5, 0, 0, 0, 0, 1, 1, 0.82), P.skirt, S.pants);
  } else {
    B.add(new THREE.CylinderGeometry(0.155, 0.15, 0.16, 12), mat(0, 0.93, 0, 0, 0, 0, 1, 1, 0.72), P.torso, S.pants);
    // belt
    B.add(new THREE.CylinderGeometry(0.158, 0.158, 0.035, 12), mat(0, 1.0, 0, 0, 0, 0, 1, 1, 0.73), P.torso, S.leather);
  }
  // torso
  const torsoProfile = skirt
    ? [[0.0, 0.0], [0.15, 0.0], [0.142, 0.1], [0.13, 0.2], [0.16, 0.32], [0.165, 0.4], [0.15, 0.46], [0.08, 0.5], [0.0, 0.5]]
    : [[0.0, 0.0], [0.152, 0.0], [0.158, 0.12], [0.172, 0.28], [0.178, 0.4], [0.16, 0.46], [0.08, 0.5], [0.0, 0.5]];
  B.add(lathe(torsoProfile, 14), mat(0, 0.98, 0, 0, 0, 0, 1, 1, 0.66), P.torso, S.shirt);
  // collar
  B.add(new THREE.TorusGeometry(0.06, 0.018, 6, 12), mat(0, 1.47, 0.0, Math.PI / 2, 0, 0, 1, 1, 0.9), P.torso, S.shirt);
  // neck
  B.add(new THREE.CylinderGeometry(0.043, 0.048, 0.1, 8), mat(0, 1.51, 0), P.torso, S.skin);
  // head
  B.add(new THREE.SphereGeometry(0.104, 14, 10), mat(0, 1.625, 0.005, 0, 0, 0, 0.9, 1.08, 1.0), P.head, S.skin);
  B.add(new THREE.SphereGeometry(0.03, 6, 4), mat(0, 1.6, 0.1, 0, 0, 0, 0.7, 1.0, 1.0), P.head, S.skin); // nose
  for (const sx of [1, -1]) {
    B.add(new THREE.SphereGeometry(0.014, 6, 4), mat(0.036 * sx, 1.635, 0.088), P.head, S.eyes);
    B.add(new THREE.SphereGeometry(0.022, 6, 4), mat(0.094 * sx, 1.62, -0.005, 0, 0, 0, 0.5, 1, 0.8), P.head, S.skin); // ears
    B.add(new THREE.BoxGeometry(0.045, 0.01, 0.012), mat(0.036 * sx, 1.665, 0.09), P.head, S.hair); // brows
  }
  // hair
  const hairCap = new THREE.SphereGeometry(0.113, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.55);
  B.add(hairCap, mat(0, 1.64, -0.008, -0.2, 0, 0, 0.94, 1.05, 1.03), P.head, S.hair);
  if (skirt) {
    // long hair / bun at the back
    B.add(new THREE.SphereGeometry(0.1, 10, 8), mat(0, 1.56, -0.055, 0, 0, 0, 0.95, 1.35, 0.6), P.head, S.hair);
    B.add(new THREE.SphereGeometry(0.05, 8, 6), mat(0, 1.71, -0.07), P.head, S.hair);
  }
  // arms
  for (const side of [1, -1]) {
    const x = 0.215 * side;
    const ua = side > 0 ? P.uaL : P.uaR, fa = side > 0 ? P.faL : P.faR;
    B.add(new THREE.SphereGeometry(0.058, 8, 6), mat(x - 0.005 * side, 1.415, 0), ua, S.shirt);
    B.add(new THREE.CylinderGeometry(0.052, 0.046, 0.28, 8), mat(x + 0.005 * side, 1.28, 0, 0, 0, 0.03 * side), ua, S.shirt);
    B.add(new THREE.CylinderGeometry(0.041, 0.034, 0.26, 8), mat(x + 0.01 * side, 1.02, 0), fa, S.skin);
    B.add(new THREE.SphereGeometry(0.043, 8, 6), mat(x + 0.01 * side, 0.875, 0.005, 0, 0, 0, 0.8, 1.15, 0.95), fa, S.skin);
  }
  // hat (flag) – flat cap / straw hat silhouette
  if (skirt) {
    B.add(new THREE.CylinderGeometry(0.2, 0.2, 0.012, 16), mat(0, 1.71, 0), P.hat, S.hat);
    B.add(new THREE.CylinderGeometry(0.095, 0.11, 0.08, 14), mat(0, 1.75, 0), P.hat, S.hat);
    B.add(new THREE.CylinderGeometry(0.112, 0.112, 0.022, 14), mat(0, 1.725, 0), P.hat, S.leather);
  } else {
    B.add(new THREE.SphereGeometry(0.118, 12, 6, 0, Math.PI * 2, 0, Math.PI * 0.5), mat(0, 1.67, -0.005, 0, 0, 0, 1, 0.55, 1.05), P.hat, S.hat);
    B.add(new THREE.CylinderGeometry(0.11, 0.11, 0.012, 12, 1, false, -Math.PI * 0.35, Math.PI * 0.7), mat(0, 1.675, 0.05, 0.12, 0, 0, 1, 1, 1.2), P.hat, S.hat);
  }
  // bag (flag): shoulder bag / handbag
  if (skirt) {
    B.add(new THREE.BoxGeometry(0.06, 0.16, 0.2, 1, 2, 2), mat(-0.27, 0.98, 0.0), P.faR, S.leather);
    B.add(new THREE.TorusGeometry(0.06, 0.008, 4, 10, Math.PI), mat(-0.27, 1.06, 0.0, 0, Math.PI / 2, 0), P.faR, S.leather);
  } else {
    B.add(new THREE.BoxGeometry(0.07, 0.22, 0.26), mat(-0.2, 0.95, -0.02), P.bag, S.leather);
    B.add(new THREE.BoxGeometry(0.02, 0.62, 0.035), mat(0.0, 1.22, 0.0, 0, 0, 0.72), P.bag, S.leather);
  }
  return B.build();
}

/**
 * Instanced crowd renderer. Each variant has its own InstancedMesh. Per frame call begin(), then push(agent)
 * for visible agents, then end().
 */
export class PeopleRenderer {
  constructor(scene, max) {
    this.max = max;
    const { material, depth } = makePosedMaterials('people', PEOPLE_GLSL, { roughness: 0.82 });
    this.material = material; this.depth = depth;
    this.meshes = [0, 1].map((v) => {
      const geo = buildPersonGeometry(v);
      const attrs = addInstanceAttributes(geo, max, { iAnim: 4, iAnim2: 4, iSkin: 3, iShirt: 3, iPants: 3, iHair: 3 });
      const mesh = new THREE.InstancedMesh(geo, material, max);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.customDepthMaterial = depth;
      mesh.frustumCulled = false;
      mesh.castShadow = true; mesh.receiveShadow = true;
      mesh.count = 0;
      mesh.name = 'npcs-people-' + v;
      scene.add(mesh);
      return { mesh, attrs, n: 0 };
    });
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._p = new THREE.Vector3(); this._s = new THREE.Vector3(); this._e = new THREE.Euler();
  }
  setShadows(on) { for (const m of this.meshes) m.mesh.castShadow = on; }
  begin() { for (const m of this.meshes) m.n = 0; }
  /** a: {variant, x,y,z, yaw, pitch?, roll?, scale, width, phase, mode, amp, fade, headYaw, hat, bag, gesture, skin, shirt, pants, hair} */
  push(a) {
    const M = this.meshes[a.variant] || this.meshes[0];
    if (M.n >= this.max) return false;
    const i = M.n++;
    this._q.setFromEuler(this._e.set(a.pitch || 0, a.yaw, a.roll || 0, 'YXZ'));
    this._m.compose(this._p.set(a.x, a.y, a.z), this._q, this._s.set(a.scale * a.width, a.scale, a.scale * a.width));
    M.mesh.setMatrixAt(i, this._m);
    const A = M.attrs;
    A.iAnim.setXYZW(i, a.phase, a.mode, a.amp, a.fade);
    A.iAnim2.setXYZW(i, a.headYaw || 0, a.hat ? 1 : 0, a.bag ? 1 : 0, a.gesture || 0);
    A.iSkin.setXYZ(i, a.skin[0], a.skin[1], a.skin[2]);
    A.iShirt.setXYZ(i, a.shirt[0], a.shirt[1], a.shirt[2]);
    A.iPants.setXYZ(i, a.pants[0], a.pants[1], a.pants[2]);
    A.iHair.setXYZ(i, a.hair[0], a.hair[1], a.hair[2]);
    return true;
  }
  end() {
    for (const M of this.meshes) {
      M.mesh.count = M.n;
      if (!M.n) continue;
      M.mesh.instanceMatrix.needsUpdate = true;
      for (const k in M.attrs) { const at = M.attrs[k]; at.needsUpdate = true; at.clearUpdateRanges?.(); at.addUpdateRange?.(0, M.n * at.itemSize); }
      M.mesh.instanceMatrix.clearUpdateRanges?.(); M.mesh.instanceMatrix.addUpdateRange?.(0, M.n * 16);
    }
  }
  get count() { return this.meshes[0].n + this.meshes[1].n; }
  dispose() {
    for (const M of this.meshes) { M.mesh.parent?.remove(M.mesh); M.mesh.geometry.dispose(); M.mesh.dispose?.(); }
    this.material.dispose(); this.depth.dispose();
  }
}
