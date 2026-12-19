// Hierarchical character rig for the named townsfolk (quest givers, musician): primitives merged per bone with
// vertex colours (one shared material), posed procedurally with the same pose parameters as the crowd shader.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mat } from './util.js';

const PIVOTS = {
  hips: [0, 0.95, 0], spine: [0, 0.95, 0], head: [0, 1.5, 0],
  uaL: [0.215, 1.42, 0], faL: [0.225, 1.15, 0], uaR: [-0.215, 1.42, 0], faR: [-0.225, 1.15, 0],
  thL: [0.095, 0.93, 0], shL: [0.095, 0.5, 0], thR: [-0.095, 0.93, 0], shR: [-0.095, 0.5, 0], prop: [-0.235, 0.88, 0.02],
};
const PARENT = { hips: null, spine: 'hips', head: 'spine', uaL: 'spine', faL: 'uaL', uaR: 'spine', faR: 'uaR', thL: 'hips', shL: 'thL', thR: 'hips', shR: 'thR', prop: 'faR' };

let sharedMat = null;
export function rigMaterial() {
  if (!sharedMat) sharedMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, metalness: 0.02 });
  return sharedMat;
}

export class RigBuilder {
  constructor() { this.parts = {}; this.extra = []; }
  add(bone, geo, matrix, color) {
    let g = geo.index ? geo.toNonIndexed() : geo.clone();
    if (matrix) g.applyMatrix4(matrix);
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
    const c = new THREE.Color(color), n = g.attributes.position.count, a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
    g.setAttribute('color', new THREE.BufferAttribute(a, 3));
    (this.parts[bone] || (this.parts[bone] = [])).push(g);
    return this;
  }
  /** Adds a separate mesh (e.g. emissive) to a bone; geometry given in model space. */
  addMesh(bone, mesh) { this.extra.push([bone, mesh]); return this; }

  build({ castShadow = true } = {}) {
    const root = new THREE.Group();
    const bones = {};
    for (const name of Object.keys(PIVOTS)) {
      const b = new THREE.Group(); b.name = name;
      const p = PIVOTS[name], pp = PARENT[name] ? PIVOTS[PARENT[name]] : [0, 0, 0];
      b.position.set(p[0] - pp[0], p[1] - pp[1], p[2] - pp[2]);
      bones[name] = b;
    }
    for (const name of Object.keys(PIVOTS)) (PARENT[name] ? bones[PARENT[name]] : root).add(bones[name]);
    bones.uaL.rotation.order = bones.uaR.rotation.order = 'ZYX';
    bones.head.rotation.order = 'YXZ';
    const material = rigMaterial();
    const meshes = [];
    for (const [name, list] of Object.entries(this.parts)) {
      const g = mergeGeometries(list, false);
      for (const x of list) x.dispose();
      const p = PIVOTS[name];
      g.translate(-p[0], -p[1], -p[2]);
      g.computeBoundingSphere();
      const m = new THREE.Mesh(g, material);
      m.castShadow = castShadow; m.receiveShadow = true;
      bones[name].add(m); meshes.push(m);
    }
    for (const [name, mesh] of this.extra) {
      const p = PIVOTS[name];
      mesh.position.x -= p[0]; mesh.position.y -= p[1]; mesh.position.z -= p[2];
      bones[name].add(mesh); meshes.push(mesh);
    }
    return new Rig(root, bones, meshes);
  }
}

export class Rig {
  constructor(root, bones, meshes) { this.root = root; this.bones = bones; this.meshes = meshes; }
  /** p: {tL,tR,kL,kR,aL,aR,eL,eR,rL,rR,lean,headY,headP,bob,yoff, twist} */
  pose(p) {
    const B = this.bones;
    B.thL.rotation.x = -(p.tL || 0); B.thR.rotation.x = -(p.tR || 0);
    B.shL.rotation.x = p.kL ?? 0.06; B.shR.rotation.x = p.kR ?? 0.06;
    B.uaL.rotation.set(-(p.aL ?? 0.03), 0, p.rL ?? 0.07);
    B.uaR.rotation.set(-(p.aR ?? 0.03), 0, -(p.rR ?? 0.07));
    B.faL.rotation.x = -(p.eL ?? 0.18); B.faR.rotation.x = -(p.eR ?? 0.18);
    B.head.rotation.set(p.headP || 0, p.headY || 0, p.headR || 0);
    B.spine.rotation.set(-(p.lean || 0), p.twist || 0, 0);
    B.hips.position.y = 0.95 + (p.bob || 0) + (p.yoff || 0);
  }
}

// ------------------------------------------------------------------ shared body
/**
 * Generic stylised body. o: {skin, shirt, pants, hair, shoes, skirt (bool), width, belly, hairStyle: 'short'|'bun'|'bob'|'bald'}
 */
export function body(B, o) {
  const w = o.width || 1, belly = o.belly || 0;
  const skirt = !!o.skirt;
  for (const side of [1, -1]) {
    const x = 0.095 * side, th = side > 0 ? 'thL' : 'thR', sh = side > 0 ? 'shL' : 'shR';
    B.add(th, new THREE.CylinderGeometry(0.076 * w, 0.06, 0.45, 8), mat(x, 0.72, 0), o.legs || (skirt ? o.skin : o.pants));
    B.add(sh, new THREE.CylinderGeometry(0.058, 0.045, 0.44, 8), mat(x, 0.29, -0.005), o.legs || (skirt ? o.skin : o.pants));
    B.add(sh, new THREE.SphereGeometry(0.06, 8, 6), mat(x, 0.5, 0), o.legs || (skirt ? o.skin : o.pants));
    B.add(sh, new THREE.SphereGeometry(0.072, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), mat(x, 0.02, 0.045, 0, 0, 0, 0.78, 0.95, 1.75), o.shoes || '#1a1410');
    B.add(sh, new THREE.CylinderGeometry(0.054, 0.054, 0.03, 8), mat(x, 0.02, 0.045, 0, 0, 0, 1.0, 1, 2.2), o.shoes || '#1a1410');
  }
  if (!skirt) {
    B.add('hips', new THREE.CylinderGeometry(0.158 * w, 0.152 * w, 0.16, 12), mat(0, 0.93, 0, 0, 0, 0, 1, 1, 0.74), o.pants);
  }
  const prof = [[0.0, 0.0], [0.153, 0.0], [0.16 + belly * 0.6, 0.12], [0.172 + belly, 0.26], [0.178 + belly * 0.4, 0.38], [0.163, 0.45], [0.08, 0.5], [0.0, 0.5]];
  B.add('spine', new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r * w, y)), 16), mat(0, 0.98, 0, 0, 0, 0, 1, 1, 0.68 + belly * 0.8), o.shirt);
  B.add('spine', new THREE.CylinderGeometry(0.044, 0.05, 0.1, 8), mat(0, 1.51, 0), o.skin);
  // head
  B.add('head', new THREE.SphereGeometry(0.106, 16, 12), mat(0, 1.625, 0.005, 0, 0, 0, 0.9, 1.08, 1.0), o.skin);
  B.add('head', new THREE.SphereGeometry(0.03, 8, 6), mat(0, 1.6, 0.102, 0, 0, 0, 0.72, 1.0, 1.0), o.skin);
  for (const sx of [1, -1]) {
    B.add('head', new THREE.SphereGeometry(0.016, 8, 6), mat(0.037 * sx, 1.636, 0.087), '#f4f1ea');
    B.add('head', new THREE.SphereGeometry(0.0095, 6, 4), mat(0.037 * sx, 1.636, 0.1), o.eyes || '#2a1a10');
    B.add('head', new THREE.SphereGeometry(0.022, 6, 4), mat(0.095 * sx, 1.62, -0.005, 0, 0, 0, 0.5, 1, 0.8), o.skin);
    B.add('head', new THREE.BoxGeometry(0.048, 0.012, 0.014), mat(0.037 * sx, 1.668, 0.092, 0, 0, -0.08 * sx), o.brows || o.hair);
  }
  B.add('head', new THREE.BoxGeometry(0.045, 0.008, 0.01), mat(0, 1.565, 0.094), '#8a4a40'); // mouth
  const hs = o.hairStyle || 'short';
  if (hs !== 'bald') B.add('head', new THREE.SphereGeometry(0.115, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), mat(0, 1.64, -0.008, -0.2, 0, 0, 0.94, 1.05, 1.03), o.hair);
  if (hs === 'bun') B.add('head', new THREE.SphereGeometry(0.055, 10, 8), mat(0, 1.69, -0.09), o.hair);
  if (hs === 'bob') B.add('head', new THREE.SphereGeometry(0.12, 12, 8), mat(0, 1.6, -0.02, 0, 0, 0, 1.02, 0.9, 1.0), o.hair);
  // arms
  for (const side of [1, -1]) {
    const x = 0.215 * side, ua = side > 0 ? 'uaL' : 'uaR', fa = side > 0 ? 'faL' : 'faR';
    B.add(ua, new THREE.SphereGeometry(0.06, 8, 6), mat(x - 0.005 * side, 1.415, 0), o.shirt);
    B.add(ua, new THREE.CylinderGeometry(0.054, 0.047, 0.28, 8), mat(x + 0.005 * side, 1.28, 0), o.shirt);
    B.add(fa, new THREE.CylinderGeometry(0.044, 0.036, 0.26, 8), mat(x + 0.01 * side, 1.02, 0), o.sleeves || o.skin);
    B.add(fa, new THREE.SphereGeometry(0.045, 8, 6), mat(x + 0.01 * side, 0.875, 0.005, 0, 0, 0, 0.8, 1.15, 0.95), o.hands || o.skin);
  }
}

/** Standard procedural animation for a rig. state: 'idle'|'talk'|'wave'|'walk'|'reach'|'play'. */
export function animate(rig, state, t, extra = {}) {
  const p = { headY: extra.headY || 0, headP: 0 };
  const breathe = Math.sin(t * 1.6) * 0.012;
  if (state === 'walk') {
    const ph = t * (extra.speed || 1.2) / 1.45 * Math.PI * 2, s = Math.sin(ph), c = Math.cos(ph);
    Object.assign(p, { tL: 0.42 * s, tR: -0.42 * s, kL: 0.08 + 0.85 * Math.max(0, c), kR: 0.08 + 0.85 * Math.max(0, -c),
      aL: -0.34 * s, aR: 0.34 * s, eL: 0.4, eR: 0.4, bob: 0.028 * (Math.abs(c) - 0.5), lean: 0.06 });
  } else if (state === 'wave') {
    Object.assign(p, { aR: 2.75, rR: 0.4, eR: 0.35 + 0.45 * Math.sin(t * 9), headP: -0.06, lean: -0.02, bob: breathe });
  } else if (state === 'talk') {
    const g = Math.max(0, Math.sin(t * 1.1));
    Object.assign(p, { eR: 0.3 + g * (0.9 + 0.3 * Math.sin(t * 5.3)), aR: 0.1 + g * 0.4, eL: 0.25 + 0.5 * Math.max(0, Math.sin(t * 0.8 + 2)),
      aL: 0.05 + 0.2 * Math.max(0, Math.sin(t * 0.8 + 2)), headP: 0.05 * Math.sin(t * 2.2), headY: (extra.headY || 0) + 0.12 * Math.sin(t * 0.9), bob: breathe, lean: 0.03 });
  } else if (state === 'reach') {
    Object.assign(p, { aR: 2.9 - 0.15 * Math.sin(t * 2), rR: 0.15, eR: 0.15, aL: 0.2, eL: 0.4, headP: -0.45, lean: -0.08, bob: breathe });
  } else if (state === 'play') {
    const sq = Math.sin(t * 2.6);
    Object.assign(p, { aL: 0.55, eL: 1.35 + 0.1 * sq, rL: 0.32 + 0.22 * sq, aR: 0.55, eR: 1.45, rR: 0.25, headY: 0.25 * Math.sin(t * 0.7), headP: 0.08 + 0.05 * Math.sin(t * 2.6),
      tL: 0.02, tR: -0.02, kL: 0.06 + 0.12 * Math.max(0, Math.sin(t * 5.2)), bob: 0.01 * Math.sin(t * 5.2), lean: 0.02 * Math.sin(t * 1.3), twist: 0.08 * Math.sin(t * 1.3) });
  } else {
    const sw = Math.sin(t * 0.5);
    Object.assign(p, { tL: 0.03 * sw, tR: -0.03 * sw, aL: 0.04, aR: 0.04, eL: 0.2, eR: 0.2, headY: (extra.headY || 0) + 0.3 * Math.sin(t * 0.23), headP: 0.04 * Math.sin(t * 0.31), bob: breathe, lean: 0.015 * Math.sin(t * 0.17) });
  }
  if (extra.override) Object.assign(p, extra.override(p, t));
  rig.pose(p);
}
