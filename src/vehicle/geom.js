// Geometry helpers for the scooter: parametric shells, lathe/tube helpers and a merge-by-material builder.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _s = new THREE.Vector3();
const _p = new THREE.Vector3();

/** Matrix from position [x,y,z], rotation [x,y,z] (Euler XYZ), scale [x,y,z] | number. */
export function mat(pos = [0, 0, 0], rot = [0, 0, 0], scl = 1) {
  const s = typeof scl === 'number' ? [scl, scl, scl] : scl;
  _e.set(rot[0], rot[1], rot[2]);
  _q.setFromEuler(_e);
  return new THREE.Matrix4().compose(_p.set(pos[0], pos[1], pos[2]), _q.clone(), _s.set(s[0], s[1], s[2]));
}

/** Normalises a geometry to non-indexed position/normal/uv so all parts can be merged. */
export function clean(g) {
  let out = g.index ? g.toNonIndexed() : g;
  if (out !== g) g.dispose();
  for (const k of Object.keys(out.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') out.deleteAttribute(k);
  if (!out.attributes.normal) out.computeVertexNormals();
  if (!out.attributes.uv) {
    const n = out.attributes.position.count;
    out.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  }
  out.morphAttributes = {};
  out.clearGroups();
  return out;
}

/**
 * Parametric surface P(u,v) (u,v in [u0,u1]x[v0,v1]), returns an indexed BufferGeometry with smooth normals.
 * `fn(u, v, target)` writes into target Vector3. `offset` pushes along the normal (for decals/stripes).
 * If `thickness` > 0 a back face (offset inwards) and edge strips are added, making a closed thin shell.
 */
export function surface(fn, { nu = 24, nv = 16, u0 = 0, u1 = 1, v0 = 0, v1 = 1, offset = 0, thickness = 0, flip = false } = {}) {
  const cols = nu + 1, rows = nv + 1;
  const P = new Float32Array(cols * rows * 3);
  const t = new THREE.Vector3();
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    fn(u0 + (u1 - u0) * (i / nu), v0 + (v1 - v0) * (j / nv), t);
    const k = (j * cols + i) * 3; P[k] = t.x; P[k + 1] = t.y; P[k + 2] = t.z;
  }
  // normals by central differences on the grid
  const N = new Float32Array(P.length);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), n = new THREE.Vector3();
  const at = (i, j, out) => { i = Math.max(0, Math.min(nu, i)); j = Math.max(0, Math.min(nv, j)); const k = (j * cols + i) * 3; return out.set(P[k], P[k + 1], P[k + 2]); };
  const p1 = new THREE.Vector3(), p2 = new THREE.Vector3();
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    a.subVectors(at(i + 1, j, p1), at(i - 1, j, p2));
    b.subVectors(at(i, j + 1, p1), at(i, j - 1, p2));
    n.crossVectors(a, b);
    if (n.lengthSq() < 1e-14) n.set(0, 1, 0);
    n.normalize(); if (flip) n.negate();
    const k = (j * cols + i) * 3; N[k] = n.x; N[k + 1] = n.y; N[k + 2] = n.z;
  }
  const build = (sign, off) => {
    const pos = new Float32Array(P.length), nor = new Float32Array(P.length), uv = new Float32Array(cols * rows * 2);
    for (let q = 0; q < cols * rows; q++) {
      for (let c = 0; c < 3; c++) { pos[q * 3 + c] = P[q * 3 + c] + N[q * 3 + c] * off; nor[q * 3 + c] = N[q * 3 + c] * sign; }
      uv[q * 2] = (q % cols) / nu; uv[q * 2 + 1] = Math.floor(q / cols) / nv;
    }
    const idx = [];
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
      const A = j * cols + i, B = A + 1, C = A + cols, D = C + 1;
      if (sign > 0 !== flip) idx.push(A, B, D, A, D, C); else idx.push(A, D, B, A, C, D);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(idx);
    return g;
  };
  const front = build(1, offset);
  if (!thickness) return front;
  const back = build(-1, offset - thickness);
  // edge strips around the border
  const edge = [];
  const ring = [];
  for (let i = 0; i <= nu; i++) ring.push([i, 0]);
  for (let j = 1; j <= nv; j++) ring.push([nu, j]);
  for (let i = nu - 1; i >= 0; i--) ring.push([i, nv]);
  for (let j = nv - 1; j >= 1; j--) ring.push([0, j]);
  ring.push(ring[0]);
  const pa = new THREE.Vector3(), pb = new THREE.Vector3();
  const vtx = (i, j, off) => { const k = (j * cols + i) * 3; return [P[k] + N[k] * off, P[k + 1] + N[k + 1] * off, P[k + 2] + N[k + 2] * off]; };
  for (let r = 0; r < ring.length - 1; r++) {
    const [i0, j0] = ring[r], [i1, j1] = ring[r + 1];
    const A = vtx(i0, j0, offset), B = vtx(i1, j1, offset), C = vtx(i0, j0, offset - thickness), D = vtx(i1, j1, offset - thickness);
    if (flip) edge.push(...A, ...B, ...D, ...A, ...D, ...C); else edge.push(...A, ...D, ...B, ...A, ...C, ...D);
    pa.set(0, 0, 0); pb.set(0, 0, 0);
  }
  const eg = new THREE.BufferGeometry();
  eg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(edge), 3));
  eg.computeVertexNormals();
  return mergeGeometries([clean(front), clean(back), clean(eg)]);
}

/** Lathe around Y from [[r, y], ...] points. */
export function lathe(points, segments = 24, phiStart = 0, phiLength = Math.PI * 2) {
  return new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(Math.max(0, r), y)), segments, phiStart, phiLength);
}

/** Tube along points (Vector3 or [x,y,z]) using a centripetal Catmull-Rom curve. */
export function tube(points, radius = 0.01, tubular = 24, radial = 8, closed = false) {
  const pts = points.map((p) => (p.isVector3 ? p : new THREE.Vector3(p[0], p[1], p[2])));
  const curve = new THREE.CatmullRomCurve3(pts, closed, 'centripetal');
  return new THREE.TubeGeometry(curve, tubular, radius, radial, closed);
}

/** Rounded profile extrusion: shape points [[x,y]...] in a plane, extruded along Z by depth, centred. */
export function extrude(points, depth, bevel = 0.02, curveSegments = 12, bevelSegments = 3) {
  const s = new THREE.Shape();
  points.forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y)));
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, {
    depth: Math.max(0.001, depth - bevel * 2), bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel * 0.9,
    bevelSegments, curveSegments, steps: 1,
  });
  g.translate(0, 0, -(depth - bevel * 2) / 2);
  return g;
}

/** Smooth closed shape from control points (Catmull-Rom) -> point list for extrude(). */
export function smoothShape(ctrl, samples = 64) {
  const c = new THREE.CatmullRomCurve3(ctrl.map(([x, y]) => new THREE.Vector3(x, y, 0)), true, 'centripetal');
  return c.getSpacedPoints(samples).slice(0, -1).map((p) => [p.x, p.y]);
}

/** Collects geometries per material key and merges them into one mesh per key. */
export class PartBuilder {
  constructor() { this.parts = new Map(); }
  add(key, geometry, matrix) {
    let g = geometry;
    if (matrix) g.applyMatrix4(matrix);
    if (!this.parts.has(key)) this.parts.set(key, []);
    this.parts.get(key).push(clean(g));
    return this;
  }
  /** Applies a matrix to everything collected so far. */
  transform(m) { for (const list of this.parts.values()) for (const g of list) g.applyMatrix4(m); return this; }
  /** -> THREE.Group with one Mesh per key; resolveMat(key) -> material. */
  build(name, resolveMat, { castShadow = true, receiveShadow = true, noShadow = [] } = {}) {
    const group = new THREE.Group(); group.name = name;
    const meshes = {};
    for (const [key, list] of this.parts) {
      const g = list.length === 1 ? list[0] : mergeGeometries(list);
      for (const x of list) if (x !== g) x.dispose();
      g.computeBoundingSphere();
      const mesh = new THREE.Mesh(g, resolveMat(key));
      mesh.name = `${name}:${key}`;
      mesh.castShadow = castShadow && !noShadow.includes(key);
      mesh.receiveShadow = receiveShadow;
      mesh.userData.matKey = key;
      group.add(mesh);
      meshes[key] = mesh;
    }
    group.partMeshes = meshes; // (not userData: Object3D.copy JSON-clones userData)
    this.parts.clear();
    return group;
  }
}

export const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
