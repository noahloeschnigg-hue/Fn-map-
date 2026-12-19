// Geometry accumulation: per (chunk, layer, material) batches that are merged into one mesh each.
import * as THREE from 'three';

export class Batch {
  constructor(tile = 1) {
    this.tile = tile;     // metres per texture tile
    this.p = []; this.n = []; this.u = []; this.i = [];
    this.vc = false; this.c = null; this.cur = [1, 1, 1]; // optional vertex colours (tinted shared materials)
  }
  get vcount() { return this.p.length / 3; }
  vert(x, y, z, nx, ny, nz, u, v) {
    this.p.push(x, y, z); this.n.push(nx, ny, nz); this.u.push(u, v);
    if (this.vc) this.c.push(this.cur[0], this.cur[1], this.cur[2]);
    return this.p.length / 3 - 1;
  }
  /** quad a,b,c,d counter-clockwise seen from the front; uvs: [u0,v0,u1,v1,u2,v2,u3,v3] or null (planar auto) */
  quad(a, b, c, d, uv) {
    const e1x = b[0] - a[0], e1y = b[1] - a[1], e1z = b[2] - a[2];
    const e2x = c[0] - a[0], e2y = c[1] - a[1], e2z = c[2] - a[2];
    let nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
    let l = Math.hypot(nx, ny, nz);
    if (l < 1e-12) { // degenerate first triangle (e.g. pyramid) -> use other diagonal
      const f1x = c[0] - a[0], f1y = c[1] - a[1], f1z = c[2] - a[2];
      const f2x = d[0] - a[0], f2y = d[1] - a[1], f2z = d[2] - a[2];
      nx = f1y * f2z - f1z * f2y; ny = f1z * f2x - f1x * f2z; nz = f1x * f2y - f1y * f2x; l = Math.hypot(nx, ny, nz) || 1;
    }
    nx /= l; ny /= l; nz /= l;
    if (!uv) uv = this._autoUV([a, b, c, d], nx, ny, nz);
    const s = this.vert(a[0], a[1], a[2], nx, ny, nz, uv[0], uv[1]);
    this.vert(b[0], b[1], b[2], nx, ny, nz, uv[2], uv[3]);
    this.vert(c[0], c[1], c[2], nx, ny, nz, uv[4], uv[5]);
    this.vert(d[0], d[1], d[2], nx, ny, nz, uv[6], uv[7]);
    this.i.push(s, s + 1, s + 2, s, s + 2, s + 3);
  }
  tri(a, b, c, uv) {
    const e1x = b[0] - a[0], e1y = b[1] - a[1], e1z = b[2] - a[2];
    const e2x = c[0] - a[0], e2y = c[1] - a[1], e2z = c[2] - a[2];
    let nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    if (!uv) uv = this._autoUV([a, b, c], nx, ny, nz);
    const s = this.vert(a[0], a[1], a[2], nx, ny, nz, uv[0], uv[1]);
    this.vert(b[0], b[1], b[2], nx, ny, nz, uv[2], uv[3]);
    this.vert(c[0], c[1], c[2], nx, ny, nz, uv[4], uv[5]);
    this.i.push(s, s + 1, s + 2);
  }
  // planar world-space UV (metres / tile) along the dominant plane
  _autoUV(pts, nx, ny, nz) {
    const t = this.tile, out = [];
    const ax = Math.abs(nx), ay = Math.abs(ny), az = Math.abs(nz);
    for (const p of pts) {
      if (ay >= ax && ay >= az) out.push(p[0] / t, p[2] / t);
      else {
        // horizontal coordinate along the wall: project on the tangent (nz, -nx)
        const hl = Math.hypot(nx, nz) || 1;
        out.push((p[0] * nz - p[2] * nx) / hl / t, p[1] / t);
      }
    }
    return out;
  }
  /**
   * Oriented box. c = centre [x,y,z]; s = size [sx,sy,sz] in local axes; yaw = rotation about Y (three.js convention).
   * skip: string of faces to omit: 'px nx py ny pz nz'.
   */
  box(c, s, yaw = 0, skip = '') {
    const co = Math.cos(yaw), si = Math.sin(yaw);
    const hx = s[0] / 2, hy = s[1] / 2, hz = s[2] / 2;
    const W = (lx, ly, lz) => [c[0] + lx * co + lz * si, c[1] + ly, c[2] - lx * si + lz * co];
    const t = this.tile;
    // local-space UV so that boxes keep their texture regardless of yaw; v uses world y for continuity
    const F = (name, p0, p1, p2, p3, uw, vh, useWorldV) => {
      if (skip.includes(name)) return;
      const v0 = useWorldV ? (c[1] - hy) / t : 0, v1 = useWorldV ? (c[1] + hy) / t : vh / t;
      const u1 = uw / t;
      this.quad(W(...p0), W(...p1), W(...p2), W(...p3), [0, v0, u1, v0, u1, v1, 0, v1]);
    };
    F('pz', [-hx, -hy, hz], [hx, -hy, hz], [hx, hy, hz], [-hx, hy, hz], s[0], s[1], true);
    F('nz', [hx, -hy, -hz], [-hx, -hy, -hz], [-hx, hy, -hz], [hx, hy, -hz], s[0], s[1], true);
    F('px', [hx, -hy, hz], [hx, -hy, -hz], [hx, hy, -hz], [hx, hy, hz], s[2], s[1], true);
    F('nx', [-hx, -hy, -hz], [-hx, -hy, hz], [-hx, hy, hz], [-hx, hy, -hz], s[2], s[1], true);
    F('py', [-hx, hy, hz], [hx, hy, hz], [hx, hy, -hz], [-hx, hy, -hz], s[0], s[2], false);
    F('ny', [-hx, -hy, -hz], [hx, -hy, -hz], [hx, -hy, hz], [-hx, -hy, hz], s[0], s[2], false);
  }
  /** Append a THREE.BufferGeometry transformed by matrix (Matrix4). uvScale [su, sv] multiplies its UVs. */
  geometry(geom, matrix, uvScale = [1, 1], uvOffset = [0, 0]) {
    const pa = geom.attributes.position, na = geom.attributes.normal, ua = geom.attributes.uv;
    const base = this.vcount;
    const e = matrix.elements;
    // normal matrix (assumes uniform-ish scale; renormalised)
    for (let k = 0; k < pa.count; k++) {
      const x = pa.getX(k), y = pa.getY(k), z = pa.getZ(k);
      this.p.push(e[0] * x + e[4] * y + e[8] * z + e[12], e[1] * x + e[5] * y + e[9] * z + e[13], e[2] * x + e[6] * y + e[10] * z + e[14]);
      if (na) {
        const nx = na.getX(k), ny = na.getY(k), nz = na.getZ(k);
        let tx = e[0] * nx + e[4] * ny + e[8] * nz, ty = e[1] * nx + e[5] * ny + e[9] * nz, tz = e[2] * nx + e[6] * ny + e[10] * nz;
        const l = Math.hypot(tx, ty, tz) || 1; this.n.push(tx / l, ty / l, tz / l);
      } else this.n.push(0, 1, 0);
      if (ua) this.u.push(ua.getX(k) * uvScale[0] + uvOffset[0], ua.getY(k) * uvScale[1] + uvOffset[1]); else this.u.push(0, 0);
      if (this.vc) this.c.push(this.cur[0], this.cur[1], this.cur[2]);
    }
    if (geom.index) { const ia = geom.index.array; for (let k = 0; k < ia.length; k++) this.i.push(base + ia[k]); }
    else for (let k = 0; k < pa.count; k++) this.i.push(base + k);
  }
  toGeometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2));
    if (this.vc) g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    const vc = this.vcount;
    g.setIndex(vc > 65535 ? new THREE.Uint32BufferAttribute(this.i, 1) : new THREE.Uint16BufferAttribute(this.i, 1));
    g.computeBoundingSphere(); g.computeBoundingBox();
    return g;
  }
}

/**
 * Chunked collection of batches: get(mat, x, z, layer) -> Batch for that chunk.
 * layer: 'base' (always visible), 'detail' (hidden beyond the LOD distance), 'ground'.
 */
export class ChunkedBatches {
  constructor({ chunk = 80, extent = 262, tileOf = () => 1, tint = null, chunkOf = null } = {}) {
    this.chunk = chunk; this.extent = extent; this.tileOf = tileOf; this.tint = tint; this.chunkOf = chunkOf;
    this._tintCache = new Map();
    this.n = Math.ceil((extent * 2) / chunk);
    this.map = new Map(); // key -> {cx, cz, layer, mat, batch}
  }
  chunkIndex(x, z) {
    const cx = Math.max(0, Math.min(this.n - 1, Math.floor((x + this.extent) / this.chunk)));
    const cz = Math.max(0, Math.min(this.n - 1, Math.floor((z + this.extent) / this.chunk)));
    return [cx, cz];
  }
  get(mat, x, z, layer = 'base') {
    let t = null;
    if (this.tint) {
      t = this._tintCache.get(mat);
      if (t === undefined) { t = this.tint(mat) || null; this._tintCache.set(mat, t); }
    }
    const mkey = t ? t.key : mat;
    const size = this.chunkOf ? this.chunkOf(layer) : this.chunk;
    const n = Math.ceil((this.extent * 2) / size);
    const cx = Math.max(0, Math.min(n - 1, Math.floor((x + this.extent) / size)));
    const cz = Math.max(0, Math.min(n - 1, Math.floor((z + this.extent) / size)));
    const key = cx + ',' + cz + ',' + layer + ',' + mkey;
    let rec = this.map.get(key);
    if (!rec) {
      rec = { cx, cz, layer, mat: mkey, size, batch: new Batch(this.tileOf(t ? t.tileKey : mat)) };
      if (t) { rec.batch.vc = true; rec.batch.c = []; }
      this.map.set(key, rec);
    }
    if (t) rec.batch.cur = t.color;
    return rec.batch;
  }
  stats() { let v = 0, t = 0; for (const r of this.map.values()) { v += r.batch.vcount; t += r.batch.i.length / 3; } return { batches: this.map.size, verts: v, tris: t }; }
}
