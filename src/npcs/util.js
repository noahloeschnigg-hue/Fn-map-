// Shared helpers for the npcs system: rng, geometry pieces with per-vertex part/slot ids, colour palettes.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const rand = (r, a, b) => a + (b - a) * r();
export const pick = (r, arr) => arr[Math.floor(r() * arr.length) % arr.length];
export const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
export function angleLerp(a, b, t) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}
export function angleDiff(a, b) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3(), _p = new THREE.Vector3();
/** Matrix from position, euler (x,y,z) and scale. */
export function mat(x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) {
  _q.setFromEuler(_e.set(rx, ry, rz));
  return new THREE.Matrix4().compose(_p.set(x, y, z), _q, _s.set(sx, sy, sz));
}

/**
 * Geometry builder: pieces carry a 2-component attribute `npc` = (part, slot) for the instanced pose shaders,
 * or a `color` attribute for vertex-coloured rigs.
 */
export class PieceBuilder {
  constructor({ withColor = false } = {}) { this.list = []; this.withColor = withColor; }
  add(geo, matrix, part = 0, slot = 0, color = null) {
    let g = geo.index ? geo.toNonIndexed() : geo.clone();
    if (matrix) g.applyMatrix4(matrix);
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
    const n = g.attributes.position.count;
    if (this.withColor) {
      const c = new THREE.Color(color ?? 0xffffff);
      const a = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
      g.setAttribute('color', new THREE.BufferAttribute(a, 3));
    } else {
      const a = new Float32Array(n * 2);
      for (let i = 0; i < n; i++) { a[i * 2] = part; a[i * 2 + 1] = slot; }
      g.setAttribute('npc', new THREE.BufferAttribute(a, 2));
    }
    this.list.push(g);
    return this;
  }
  build() {
    const g = mergeGeometries(this.list, false);
    for (const x of this.list) x.dispose();
    this.list = [];
    g.computeBoundingSphere();
    return g;
  }
}

/** Colour in linear space as [r,g,b]. */
export function lin(hex) { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; }

export const PALETTE = {
  skin: ['#f1c9a5', '#e8b48f', '#d79f7a', '#c68863', '#a96e4b', '#8a5638', '#f5d6bc', '#6b4129'],
  hair: ['#1d1611', '#2e2016', '#4a3121', '#6d4a2c', '#a87a45', '#d3b07a', '#8c8a86', '#c8c5c0', '#6e2c18', '#151515'],
  shirt: ['#efe6d2', '#f4f1ea', '#2f3d5c', '#b4553a', '#6e7b4a', '#d9a441', '#86a7c7', '#7b2f3a', '#e9c7c0', '#3b3b3b',
    '#c98b5e', '#5d7f78', '#e2d39b', '#a35c7a', '#ffffff', '#4f6aa0', '#cf6f4f', '#97b38f'],
  pants: ['#2e3b55', '#40506e', '#d8c9a8', '#3a3530', '#1f1f22', '#6b6a45', '#efe9dc', '#8a6c4c', '#5a5f66', '#7d3b2e'],
  skirt: ['#b4553a', '#2f3d5c', '#e2c47c', '#7b2f3a', '#efe6d2', '#5d7f78', '#a35c7a', '#3b3b3b', '#d98f6f', '#86a7c7'],
  car: ['#a8d5c2', '#efe3c8', '#9cc3e0', '#b8352e', '#f0d77a', '#6f7b4f', '#f4f1ea', '#d98a5f', '#2f4f6f', '#c94f6d'],
};
