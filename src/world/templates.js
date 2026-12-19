// Reusable prop templates (lists of {mat, geom, matrix, uv}) stamped into chunk batches.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { RNG } from './rng.js';

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3(), _p = new THREE.Vector3();
export function mat4(x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) {
  _e.set(rx, ry, rz, 'YXZ'); _q.setFromEuler(_e); _s.set(sx, sy, sz); _p.set(x, y, z);
  return new THREE.Matrix4().compose(_p, _q, _s);
}

class Tpl {
  constructor() { this.parts = []; this.anchors = {}; }
  add(mat, geom, matrix = new THREE.Matrix4(), uv = [1, 1], opts = {}) { this.parts.push({ mat, geom, matrix, uv, uvo: opts.uvo || [0, 0], layer: opts.layer }); return this; }
}

/** Stamp template into chunked batches at (x,y,z) with yaw and uniform scale. */
export function stamp(B, tpl, x, y, z, yaw = 0, scale = 1, layer = 'detail', matMap = null) {
  _e.set(0, yaw, 0); _q.setFromEuler(_e); _s.set(scale, scale, scale); _p.set(x, y, z);
  _m.compose(_p, _q, _s);
  const tmp = new THREE.Matrix4();
  for (const part of tpl.parts) {
    tmp.multiplyMatrices(_m, part.matrix);
    const mat = matMap?.[part.mat] ?? part.mat;
    B.get(mat, x, z, part.layer || layer).geometry(part.geom, tmp, part.uv, part.uvo);
  }
}

const cache = new Map();
const memo = (key, fn) => { if (!cache.has(key)) cache.set(key, fn()); return cache.get(key); };
export function clearTemplateCache() {
  for (const t of cache.values()) for (const p of t.parts) p.geom.dispose?.();
  cache.clear();
}

const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const cyl = (rt, rb, h, s = 8, open = false) => new THREE.CylinderGeometry(rt, rb, h, s, 1, open);

// -------------------------------------------------------------------------------------------
export function oliveInPlanter(variant = 0, leafMat = 'leaves_olive') {
  return memo('olive' + variant + leafMat, () => {
    const r = new RNG(1000 + variant);
    const T = new Tpl();
    const prof = [[0, 0], [0.6, 0], [0.7, 0.06], [0.84, 0.45], [0.94, 0.88], [0.97, 0.95], [0.88, 0.96], [0.84, 0.86]].map(([a, b]) => new THREE.Vector2(a, b));
    T.add('planter', new THREE.LatheGeometry(prof, 22), mat4(), [5.6, 1]);
    const soil = new THREE.CircleGeometry(0.85, 16); soil.rotateX(-Math.PI / 2);
    T.add('soil', soil, mat4(0, 0.84, 0), [1.6, 1.6]);
    // trunk
    const lean = r.float(-0.25, 0.25);
    const pts = [new THREE.Vector3(0, 0.75, 0), new THREE.Vector3(0.08 + lean * 0.3, 1.4, 0.04), new THREE.Vector3(-0.04 + lean * 0.7, 2.0, 0.08), new THREE.Vector3(0.06 + lean, 2.55, 0)];
    const curve = new THREE.CatmullRomCurve3(pts);
    T.add('bark', new THREE.TubeGeometry(curve, 8, 0.13, 7, false), mat4(), [3, 1]);
    T.add('bark', cyl(0.14, 0.2, 0.4, 7), mat4(0, 0.95, 0), [1, 0.5]);
    const top = pts[3];
    const crown = [];
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * Math.PI * 2 + r.float(0, 1);
      const end = new THREE.Vector3(top.x + Math.cos(a) * 0.8, top.y + r.float(0.4, 0.8), top.z + Math.sin(a) * 0.8);
      const c2 = new THREE.CatmullRomCurve3([top.clone().setY(top.y - 0.2), top.clone().lerp(end, 0.5).setY(top.y + 0.3), end]);
      T.add('bark', new THREE.TubeGeometry(c2, 4, 0.055, 5, false), mat4(), [1, 1]);
      crown.push(end);
    }
    const cy = top.y + 0.85;
    for (let k = 0; k < 15; k++) {
      const a = r.float(0, Math.PI * 2), rr = r.float(0, 1.05);
      const px = top.x + Math.cos(a) * rr, pz = top.z + Math.sin(a) * rr, py = cy + r.float(-0.55, 0.6);
      const g = new THREE.PlaneGeometry(1.55, 1.25);
      T.add(leafMat, g, mat4(px, py, pz, r.float(-0.5, 0.5), r.float(0, Math.PI), r.float(-0.3, 0.3), r.float(0.85, 1.2)));
    }
    T.anchors.crown = cy;
    return T;
  });
}

export function parkTree(variant = 0, leafMat = 'leaves_park') {
  return memo('park' + variant + leafMat, () => {
    const r = new RNG(2000 + variant);
    const T = new Tpl();
    const h = r.float(3.2, 4.2);
    const pts = [new THREE.Vector3(0, 0, 0), new THREE.Vector3(r.float(-0.2, 0.2), h * 0.5, r.float(-0.2, 0.2)), new THREE.Vector3(r.float(-0.3, 0.3), h, r.float(-0.3, 0.3))];
    T.add('bark', new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 6, 0.22, 8, false), mat4(), [3, 2]);
    T.add('bark', cyl(0.22, 0.36, 0.6, 8), mat4(0, 0.3, 0), [1.5, 0.6]);
    const top = pts[2];
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2 + r.float(0, 1);
      const end = new THREE.Vector3(top.x + Math.cos(a) * 1.6, top.y + r.float(0.8, 1.6), top.z + Math.sin(a) * 1.6);
      T.add('bark', new THREE.TubeGeometry(new THREE.CatmullRomCurve3([top.clone().setY(top.y - 0.4), top.clone().lerp(end, 0.5), end]), 4, 0.1, 5, false), mat4(), [1, 1]);
    }
    const cy = top.y + 1.8;
    const blob = new THREE.IcosahedronGeometry(1.9, 1);
    T.add('foliage', blob, mat4(top.x, cy, top.z, 0, 0, 0, 1.15, 0.85, 1.15), [2, 2]);
    for (let k = 0; k < 26; k++) {
      const a = r.float(0, Math.PI * 2), rr = r.float(0.6, 2.4);
      const g = new THREE.PlaneGeometry(2.3, 1.9);
      T.add(leafMat, g, mat4(top.x + Math.cos(a) * rr, cy + r.float(-1.2, 1.4), top.z + Math.sin(a) * rr, r.float(-0.6, 0.6), r.float(0, Math.PI), r.float(-0.4, 0.4), r.float(0.9, 1.3)));
    }
    return T;
  });
}

export function cypress(variant = 0) {
  return memo('cyp' + variant, () => {
    const r = new RNG(3000 + variant);
    const T = new Tpl();
    const h = r.float(6, 10);
    T.add('bark', cyl(0.12, 0.16, 1, 6), mat4(0, 0.5, 0), [1, 1]);
    const g = new THREE.CylinderGeometry(0.05, 0.75, h, 9, 4);
    // bulge
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const y = p.getY(i) / h + 0.5; const k = 1 + Math.sin(y * Math.PI) * 0.45; p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k); }
    g.computeVertexNormals();
    T.add('foliage_dark', g, mat4(0, 0.6 + h / 2, 0), [2, 4]);
    return T;
  });
}

export function streetLamp(kind = 0) {
  return memo('lamp' + kind, () => {
    const T = new Tpl();
    T.add('metal_dark', cyl(0.17, 0.22, 0.55, 10), mat4(0, 0.27, 0));
    T.add('metal_dark', cyl(0.12, 0.14, 0.1, 10), mat4(0, 0.6, 0));
    T.add('metal_dark', cyl(0.055, 0.075, 3.6, 8), mat4(0, 2.4, 0), [1, 3]);
    T.add('metal_dark', cyl(0.09, 0.07, 0.15, 8), mat4(0, 4.15, 0));
    T.add('metal_dark', cyl(0.13, 0.16, 0.06, 6), mat4(0, 4.25, 0));
    T.add('lantern_glass', cyl(0.22, 0.15, 0.5, 6), mat4(0, 4.53, 0));
    T.add('metal_dark', new THREE.ConeGeometry(0.32, 0.3, 6), mat4(0, 4.93, 0));
    T.add('metal_dark', new THREE.SphereGeometry(0.06, 6, 4), mat4(0, 5.12, 0));
    // vertical frame bars
    for (let k = 0; k < 6; k++) { const a = (k / 6) * Math.PI * 2; T.add('metal_dark', box(0.025, 0.52, 0.025), mat4(Math.cos(a) * 0.19, 4.53, Math.sin(a) * 0.19, 0, 0, Math.cos(a) * 0.12)); }
    T.anchors.light = [0, 4.53, 0];
    return T;
  });
}

export function wallLantern() {
  return memo('wallLantern', () => {
    const T = new Tpl();
    T.add('metal_dark', box(0.06, 0.06, 0.7), mat4(0, 0, 0.35));
    T.add('metal_dark', box(0.04, 0.4, 0.04), mat4(0, -0.18, 0.02));
    T.add('metal_dark', box(0.03, 0.3, 0.03), mat4(0, -0.12, 0.3, -0.9, 0, 0));
    T.add('metal_dark', new THREE.ConeGeometry(0.22, 0.2, 6), mat4(0, -0.12, 0.68));
    T.add('lantern_glass', cyl(0.15, 0.11, 0.36, 6), mat4(0, -0.4, 0.68));
    T.add('metal_dark', cyl(0.09, 0.05, 0.08, 6), mat4(0, -0.62, 0.68));
    T.anchors.light = [0, -0.4, 0.68];
    return T;
  });
}

export function bollard() {
  return memo('bollard', () => {
    const T = new Tpl();
    T.add('bollard', cyl(0.07, 0.085, 0.92, 10), mat4(0, 0.46, 0), [0.5, 1]);
    T.add('bollard', new THREE.SphereGeometry(0.072, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2), mat4(0, 0.92, 0));
    T.add('metal', cyl(0.078, 0.078, 0.05, 10), mat4(0, 0.78, 0));
    return T;
  });
}

export function signPole(atlas, keys = ['noParking', 'anfang']) {
  return memo('sign' + keys.join(), () => {
    const T = new Tpl();
    T.add('metal', cyl(0.035, 0.035, 3.0, 8), mat4(0, 1.5, 0), [0.3, 3]);
    T.add('metal', new THREE.SphereGeometry(0.04, 6, 4), mat4(0, 3.0, 0));
    let y = 2.6;
    for (const key of keys) {
      const [u0, v0, u1, v1] = atlas.rect(key);
      const wide = key === 'anfang' || key === 'info' || key.startsWith('street');
      const g = wide ? new THREE.PlaneGeometry(0.62, key === 'anfang' ? 0.31 : 0.16) : new THREE.CircleGeometry(0.31, 24);
      const h = wide ? (key === 'anfang' ? 0.31 : 0.16) : 0.62;
      y -= h / 2;
      T.add('signs', g, mat4(0, y, 0.05), [u1 - u0, v1 - v0], { uvo: [u0, v0] });
      const back = g.clone(); back.rotateY(Math.PI);
      T.add('metal', back, mat4(0, y, 0.045), [0.6, 0.6]);
      y -= h / 2 + 0.06;
    }
    return T;
  });
}

export function bench() {
  return memo('bench', () => {
    const T = new Tpl();
    for (let k = 0; k < 3; k++) T.add('wood', box(1.8, 0.045, 0.13), mat4(0, 0.46, -0.16 + k * 0.16));
    for (let k = 0; k < 2; k++) T.add('wood', box(1.8, 0.12, 0.04), mat4(0, 0.66 + k * 0.17, -0.27, -0.2, 0, 0));
    for (const x of [-0.75, 0.75]) {
      T.add('metal_dark', box(0.06, 0.44, 0.06), mat4(x, 0.22, 0.14));
      T.add('metal_dark', box(0.06, 0.9, 0.06), mat4(x, 0.45, -0.24, -0.2, 0, 0));
      T.add('metal_dark', box(0.06, 0.05, 0.5), mat4(x, 0.42, -0.04));
      T.add('metal_dark', box(0.06, 0.05, 0.4), mat4(x, 0.62, 0.05));
    }
    return T;
  });
}

export function trashBin() {
  return memo('bin', () => {
    const T = new Tpl();
    T.add('metal_green', cyl(0.24, 0.22, 0.85, 12), mat4(0, 0.5, 0));
    T.add('metal_green', cyl(0.27, 0.27, 0.06, 12), mat4(0, 0.95, 0));
    T.add('metal_dark', cyl(0.05, 0.05, 0.12, 6), mat4(0, 0.06, 0));
    return T;
  });
}

export function cafeTable(chairMat = 'metal_green') {
  return memo('cafe' + chairMat, () => {
    const T = new Tpl();
    T.add('marble', cyl(0.38, 0.38, 0.035, 18), mat4(0, 0.75, 0));
    T.add('metal_dark', cyl(0.03, 0.03, 0.74, 6), mat4(0, 0.37, 0));
    T.add('metal_dark', cyl(0.22, 0.25, 0.03, 12), mat4(0, 0.015, 0));
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * Math.PI * 2 + 0.4, cx = Math.cos(a) * 0.72, cz = Math.sin(a) * 0.72, yaw = -a - Math.PI / 2;
      const C = (lx, ly, lz) => { const c = Math.cos(yaw), s = Math.sin(yaw); return [cx + lx * c + lz * s, ly, cz - lx * s + lz * c]; };
      T.add(chairMat, box(0.42, 0.04, 0.42), mat4(...C(0, 0.46, 0), 0, yaw, 0));
      T.add(chairMat, box(0.42, 0.36, 0.03), mat4(...C(0, 0.68, 0.21), -0.12, yaw, 0));
      for (const [lx, lz] of [[-0.18, -0.18], [0.18, -0.18], [-0.18, 0.18], [0.18, 0.18]]) T.add('metal_dark', box(0.025, 0.46, 0.025), mat4(...C(lx, 0.23, lz), 0, yaw, 0));
    }
    return T;
  });
}

export function umbrella(mat = 'awning_ochre') {
  return memo('umb' + mat, () => {
    const T = new Tpl();
    T.add('wood', cyl(0.03, 0.035, 2.55, 6), mat4(0, 1.27, 0));
    T.add(mat, new THREE.ConeGeometry(1.7, 0.55, 8, 1, true), mat4(0, 2.55, 0), [7, 1]);
    T.add(mat, new THREE.CylinderGeometry(1.7, 1.7, 0.22, 8, 1, true), mat4(0, 2.17, 0), [7, 0.15]);
    T.add('wood', new THREE.SphereGeometry(0.05, 6, 4), mat4(0, 2.86, 0));
    return T;
  });
}

export const CAR_COLORS = ['#e9e6df', '#1d1f23', '#8b201c', '#2a3f5f', '#a1a8ad', '#3f5a3a', '#c9b48a', '#e9e6df', '#5a6066'];
export function car(color, van = false) {
  return memo('car' + color + van, () => {
    const T = new Tpl();
    const paint = 'car_paint:' + color;
    if (!van) {
      T.add(paint, new RoundedBoxGeometry(4.1, 0.72, 1.78, 2, 0.2), mat4(0, 0.66, 0));
      T.add('car_glass', new RoundedBoxGeometry(2.3, 0.62, 1.58, 2, 0.18), mat4(-0.25, 1.24, 0));
      T.add(paint, new RoundedBoxGeometry(2.0, 0.1, 1.5, 1, 0.04), mat4(-0.3, 1.56, 0));
      T.add(paint, box(0.12, 0.55, 1.56), mat4(0.84, 1.22, 0, 0, 0, 0.5));
    } else {
      T.add(paint, new RoundedBoxGeometry(4.9, 1.75, 1.95, 2, 0.2), mat4(0, 1.2, 0));
      T.add('car_glass', new RoundedBoxGeometry(1.2, 0.7, 1.9, 2, 0.12), mat4(1.95, 1.55, 0, 0, 0, 0.25));
      T.add('car_glass', box(2.6, 0.5, 1.97), mat4(-0.4, 1.65, 0));
    }
    const L = van ? 2.45 : 2.05, wz = van ? 0.88 : 0.8;
    for (const [x, z] of [[L - 0.75, wz], [L - 0.75, -wz], [-L + 0.8, wz], [-L + 0.8, -wz]]) {
      T.add('tire', cyl(0.33, 0.33, 0.23, 14), mat4(x, 0.33, z, Math.PI / 2, 0, 0), [1, 0.3]);
      T.add('chrome', cyl(0.2, 0.2, 0.24, 10), mat4(x, 0.33, z, Math.PI / 2, 0, 0));
    }
    T.add('plastic_black', box(0.18, 0.22, 1.8), mat4(L + 0.02, 0.42, 0));
    T.add('plastic_black', box(0.18, 0.22, 1.8), mat4(-L - 0.02, 0.42, 0));
    T.add('headlight', box(0.06, 0.14, 0.34), mat4(L + 0.02, 0.78, 0.6));
    T.add('headlight', box(0.06, 0.14, 0.34), mat4(L + 0.02, 0.78, -0.6));
    T.add('taillight', box(0.06, 0.14, 0.3), mat4(-L - 0.02, 0.82, 0.65));
    T.add('taillight', box(0.06, 0.14, 0.3), mat4(-L - 0.02, 0.82, -0.65));
    T.add('plastic_black', box(0.12, 0.08, 0.1), mat4(0.9, 1.1, 0.95));
    T.add('plastic_black', box(0.12, 0.08, 0.1), mat4(0.9, 1.1, -0.95));
    T.anchors.size = van ? [2.5, 1.0] : [2.1, 0.92];
    return T;
  });
}

export const SCOOTER_COLORS = ['#efe8d6', '#efe8d6', '#9fd3c0', '#b8322c', '#7fa7c9', '#2b2b2b', '#e9d27a', '#efe8d6'];
export function scooter(color = '#efe8d6') {
  return memo('scoot' + color, () => {
    const T = new Tpl();
    const paint = color === '#efe8d6' ? 'scooter_paint' : 'scooter_paint:' + color;
    T.add(paint, box(0.86, 0.07, 0.34), mat4(0.02, 0.3, 0));
    T.add(paint, new THREE.SphereGeometry(0.5, 14, 10), mat4(-0.38, 0.5, 0, 0, 0, 0.12, 1.05, 0.62, 0.62));
    T.add(paint, new RoundedBoxGeometry(0.1, 0.72, 0.44, 2, 0.04), mat4(0.45, 0.64, 0, 0, 0, -0.22));
    T.add(paint, new THREE.SphereGeometry(0.24, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), mat4(0.62, 0.3, 0, 0, 0, -0.25, 1, 0.65, 0.55));
    T.add(paint, cyl(0.045, 0.045, 0.55, 8), mat4(0.54, 0.95, 0, 0, 0, -0.22));
    T.add(paint, new RoundedBoxGeometry(0.16, 0.1, 0.62, 2, 0.03), mat4(0.6, 1.18, 0));
    T.add('plastic_black', cyl(0.025, 0.025, 0.12, 6), mat4(0.6, 1.18, 0.36, Math.PI / 2, 0, 0));
    T.add('plastic_black', cyl(0.025, 0.025, 0.12, 6), mat4(0.6, 1.18, -0.36, Math.PI / 2, 0, 0));
    T.add('chrome', new THREE.SphereGeometry(0.09, 10, 8), mat4(0.68, 1.17, 0));
    T.add('headlight', new THREE.CircleGeometry(0.07, 10), mat4(0.775, 1.17, 0, 0, Math.PI / 2, 0));
    T.add('leather', new RoundedBoxGeometry(0.66, 0.12, 0.28, 2, 0.05), mat4(-0.3, 0.83, 0));
    T.add('chrome', box(0.4, 0.03, 0.26), mat4(-0.75, 0.78, 0));
    T.add('scooter_stripe', box(0.42, 0.05, 0.01), mat4(-0.38, 0.5, 0.31, 0, 0, 0.1));
    T.add('scooter_stripe', box(0.42, 0.05, 0.01), mat4(-0.38, 0.5, -0.31, 0, 0, 0.1));
    T.add('taillight', box(0.03, 0.06, 0.1), mat4(-0.9, 0.62, 0));
    for (const x of [0.64, -0.55]) {
      T.add('tire', new THREE.TorusGeometry(0.16, 0.06, 8, 16), mat4(x, 0.22, 0), [1, 1]);
      T.add('chrome', cyl(0.12, 0.12, 0.08, 10), mat4(x, 0.22, 0, Math.PI / 2, 0, 0));
    }
    T.add('chrome', box(0.03, 0.22, 0.03), mat4(-0.05, 0.12, 0.12, 0.4, 0, 0)); // stand
    return T;
  });
}

export function crate(fill = 'produce_red') {
  return memo('crate' + fill, () => {
    const r = new RNG((fill ? fill.length : 3) * 31);
    const T = new Tpl();
    T.add('wood', box(0.55, 0.05, 0.4), mat4(0, 0.025, 0));
    T.add('wood', box(0.55, 0.22, 0.03), mat4(0, 0.13, 0.19));
    T.add('wood', box(0.55, 0.22, 0.03), mat4(0, 0.13, -0.19));
    T.add('wood', box(0.03, 0.22, 0.4), mat4(0.26, 0.13, 0));
    T.add('wood', box(0.03, 0.22, 0.4), mat4(-0.26, 0.13, 0));
    if (fill) {
      const g = new THREE.IcosahedronGeometry(0.065, 0);
      for (let i = 0; i < 5; i++) for (let j = 0; j < 3; j++) T.add(fill, g, mat4(-0.2 + i * 0.1 + r.float(-0.01, 0.01), 0.2 + r.float(0, 0.03), -0.11 + j * 0.11, 0, 0, 0, r.float(0.9, 1.15)));
    }
    return T;
  });
}

export function flowerPot(variant = 0) {
  return memo('pot' + variant, () => {
    const r = new RNG(400 + variant);
    const T = new Tpl();
    const prof = [[0, 0], [0.2, 0], [0.3, 0.45], [0.33, 0.48], [0.29, 0.48]].map(([a, b]) => new THREE.Vector2(a, b));
    T.add('terracotta', new THREE.LatheGeometry(prof, 12), mat4(), [2, 0.5]);
    T.add('foliage', new THREE.IcosahedronGeometry(0.32, 1), mat4(0, 0.62, 0, 0, 0, 0, 1, 0.8, 1));
    const fm = r.pick(['flower_red', 'flower_pink', 'flower_white']);
    const g = new THREE.IcosahedronGeometry(0.05, 0);
    for (let k = 0; k < 10; k++) { const a = r.float(0, 6.28), rr = r.float(0.1, 0.3); T.add(fm, g, mat4(Math.cos(a) * rr, 0.72 + r.float(0, 0.15), Math.sin(a) * rr)); }
    return T;
  });
}

export function kiosk() {
  return memo('kiosk', () => {
    const T = new Tpl();
    T.add('metal_green', cyl(1.5, 1.5, 2.6, 8), mat4(0, 1.3, 0), [4, 2]);
    T.add('metal_green', new THREE.ConeGeometry(2.1, 1.2, 8), mat4(0, 3.25, 0));
    T.add('brass', new THREE.SphereGeometry(0.14, 8, 6), mat4(0, 3.95, 0));
    T.add('metal_dark', cyl(1.75, 1.75, 0.25, 8), mat4(0, 2.6, 0));
    T.add('window_lit', cyl(1.52, 1.52, 1.0, 8, true), mat4(0, 1.55, 0), [3, 1]);
    return T;
  });
}
