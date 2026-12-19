// 2D collision world (xz plane) with heights: oriented boxes, circles, capsule segments in a uniform grid.
export const COL = { BOX: 0, CIRCLE: 1, SEG: 2 };

export class Colliders {
  constructor({ extent = 262, cell = 8 } = {}) {
    this.extent = extent; this.cell = cell;
    this.n = Math.ceil((extent * 2) / cell);
    this.grid = new Array(this.n * this.n);
    for (let i = 0; i < this.grid.length; i++) this.grid[i] = [];
    this.list = [];
    this._stamp = 1; this._seen = new Uint32Array(1024);
    this.bound = Infinity; // optional square clamp
  }
  _cellRange(minX, minZ, maxX, maxZ) {
    const c = this.cell, e = this.extent, n = this.n;
    return [
      Math.max(0, Math.floor((minX + e) / c)), Math.max(0, Math.floor((minZ + e) / c)),
      Math.min(n - 1, Math.floor((maxX + e) / c)), Math.min(n - 1, Math.floor((maxZ + e) / c)),
    ];
  }
  _insert(col) {
    col.id = this.list.length; this.list.push(col);
    if (this._seen.length < this.list.length) { const s = new Uint32Array(this._seen.length * 2); s.set(this._seen); this._seen = s; }
    const [a, b, c, d] = this._cellRange(col.minX, col.minZ, col.maxX, col.maxZ);
    for (let j = b; j <= d; j++) for (let i = a; i <= c; i++) this.grid[j * this.n + i].push(col);
    return col;
  }
  /** Oriented box: centre, half extents along axis u=(ux,uz) and v=(-uz,ux). h = height above y0. */
  addBox(x, z, hx, hz, ux = 1, uz = 0, h = 10, opts = {}) {
    const l = Math.hypot(ux, uz) || 1; ux /= l; uz /= l;
    const ex = Math.abs(ux) * hx + Math.abs(uz) * hz, ez = Math.abs(uz) * hx + Math.abs(ux) * hz;
    return this._insert({ type: COL.BOX, x, z, hx, hz, ux, uz, h, y0: opts.y0 ?? 0, tag: opts.tag || 'static', data: opts.data, minX: x - ex, maxX: x + ex, minZ: z - ez, maxZ: z + ez, enabled: true });
  }
  addCircle(x, z, r, h = 2, opts = {}) {
    return this._insert({ type: COL.CIRCLE, x, z, r, h, y0: opts.y0 ?? 0, tag: opts.tag || 'prop', data: opts.data, minX: x - r, maxX: x + r, minZ: z - r, maxZ: z + r, enabled: true });
  }
  addSegment(ax, az, bx, bz, r = 0.3, h = 1.2, opts = {}) {
    return this._insert({ type: COL.SEG, ax, az, bx, bz, r, h, y0: opts.y0 ?? 0, tag: opts.tag || 'wall', data: opts.data,
      minX: Math.min(ax, bx) - r, maxX: Math.max(ax, bx) + r, minZ: Math.min(az, bz) - r, maxZ: Math.max(az, bz) + r, enabled: true });
  }
  remove(col) { if (!col) return; col.enabled = false; }

  /** closest point on collider to (px,pz) -> sets out {x, z, inside} ; returns distance (negative-ish when inside) */
  _closest(col, px, pz, out) {
    if (col.type === COL.CIRCLE) {
      const dx = px - col.x, dz = pz - col.z, d = Math.hypot(dx, dz) || 1e-6;
      out.nx = dx / d; out.nz = dz / d; return d - col.r;
    }
    if (col.type === COL.SEG) {
      const dx = col.bx - col.ax, dz = col.bz - col.az, l2 = dx * dx + dz * dz || 1e-9;
      const t = Math.max(0, Math.min(1, ((px - col.ax) * dx + (pz - col.az) * dz) / l2));
      const cx = col.ax + dx * t, cz = col.az + dz * t;
      const ex = px - cx, ez = pz - cz, d = Math.hypot(ex, ez);
      if (d < 1e-6) { const l = Math.sqrt(l2); out.nx = -dz / l; out.nz = dx / l; return -col.r; }
      out.nx = ex / d; out.nz = ez / d; return d - col.r;
    }
    // box
    const dx = px - col.x, dz = pz - col.z;
    const lx = dx * col.ux + dz * col.uz, lz = -dx * col.uz + dz * col.ux;
    const cx = Math.max(-col.hx, Math.min(col.hx, lx)), cz = Math.max(-col.hz, Math.min(col.hz, lz));
    if (cx === lx && cz === lz) { // inside: push along the smallest penetration axis
      const px1 = col.hx - Math.abs(lx), pz1 = col.hz - Math.abs(lz);
      let nlx = 0, nlz = 0, pen;
      if (px1 < pz1) { nlx = Math.sign(lx) || 1; pen = px1; } else { nlz = Math.sign(lz) || 1; pen = pz1; }
      out.nx = nlx * col.ux - nlz * col.uz; out.nz = nlx * col.uz + nlz * col.ux;
      return -pen;
    }
    const ex = lx - cx, ez = lz - cz, d = Math.hypot(ex, ez);
    const nlx = ex / d, nlz = ez / d;
    out.nx = nlx * col.ux - nlz * col.uz; out.nz = nlx * col.uz + nlz * col.ux;
    return d;
  }

  query(minX, minZ, maxX, maxZ, fn) {
    const st = ++this._stamp;
    const [a, b, c, d] = this._cellRange(minX, minZ, maxX, maxZ);
    for (let j = b; j <= d; j++) for (let i = a; i <= c; i++) {
      for (const col of this.grid[j * this.n + i]) {
        if (!col.enabled || this._seen[col.id] === st) continue;
        this._seen[col.id] = st;
        if (col.maxX < minX || col.minX > maxX || col.maxZ < minZ || col.minZ > maxZ) continue;
        if (fn(col) === false) return;
      }
    }
  }

  /** Push pos (Vector3-like, mutated) out of colliders. Returns pos. out (optional) gets {hit, normal:{x,z}, depth, collider}. */
  resolve(pos, radius = 0.4, out = null, opts = {}) {
    if (typeof out === 'number') { opts = { ...(opts || {}), height: out }; out = null; }
    opts = opts || {};
    const tmp = this._tmp || (this._tmp = { nx: 0, nz: 0 });
    const y = pos.y ?? 0, height = opts.height ?? 1.6;
    let hit = false, bestDepth = 0, bnx = 0, bnz = 0, bcol = null;
    for (let iter = 0; iter < 3; iter++) {
      let moved = false;
      this.query(pos.x - radius, pos.z - radius, pos.x + radius, pos.z + radius, (col) => {
        if (y >= col.y0 + col.h - 0.05 || y + height <= col.y0) return; // above / below
        if (opts.ignore && opts.ignore(col)) return;
        const d = this._closest(col, pos.x, pos.z, tmp);
        if (d < radius) {
          const push = radius - d;
          pos.x += tmp.nx * push; pos.z += tmp.nz * push;
          moved = true; hit = true;
          if (push > bestDepth) { bestDepth = push; bnx = tmp.nx; bnz = tmp.nz; bcol = col; }
        }
      });
      if (!moved) break;
    }
    const B = this.bound;
    if (Number.isFinite(B)) {
      if (pos.x < -B) { pos.x = -B; hit = true; bnx = 1; bnz = 0; } else if (pos.x > B) { pos.x = B; hit = true; bnx = -1; bnz = 0; }
      if (pos.z < -B) { pos.z = -B; hit = true; bnx = 0; bnz = 1; } else if (pos.z > B) { pos.z = B; hit = true; bnx = 0; bnz = -1; }
    }
    if (out) { out.hit = hit; out.depth = bestDepth; out.normal = out.normal || { x: 0, z: 0 }; out.normal.x = bnx; out.normal.z = bnz; out.collider = bcol; }
    return pos;
  }

  /** 2D ray vs collider -> t in [0,1] or Infinity. Also sets tmp normal. */
  _rayHit(col, ox, oz, dx, dz, out) {
    if (col.type === COL.CIRCLE) return raySphere2(ox - col.x, oz - col.z, dx, dz, col.r, out);
    if (col.type === COL.SEG) { // capsule: approximate with circles at ends + slab
      let best = Infinity;
      const sx = col.bx - col.ax, sz = col.bz - col.az, sl = Math.hypot(sx, sz) || 1e-6;
      const ux = sx / sl, uz = sz / sl;
      // as box
      const tb = rayBox(ox - (col.ax + col.bx) / 2, oz - (col.az + col.bz) / 2, dx, dz, ux, uz, sl / 2, col.r, out);
      if (tb < best) best = tb;
      const o2 = { nx: 0, nz: 0 };
      const t1 = raySphere2(ox - col.ax, oz - col.az, dx, dz, col.r, o2); if (t1 < best) { best = t1; out.nx = o2.nx; out.nz = o2.nz; }
      const t2 = raySphere2(ox - col.bx, oz - col.bz, dx, dz, col.r, o2); if (t2 < best) { best = t2; out.nx = o2.nx; out.nz = o2.nz; }
      return best;
    }
    return rayBox(ox - col.x, oz - col.z, dx, dz, col.ux, col.uz, col.hx, col.hz, out);
  }

  /** Ray from -> to (Vector3-like). Returns nearest {t, distance, point:{x,y,z}, normal:{x,z}, collider} or null. */
  raycast(from, to, opts = {}) {
    const dx = to.x - from.x, dz = to.z - from.z, dy = (to.y ?? 0) - (from.y ?? 0);
    const len = Math.hypot(dx, dz);
    const tmp = { nx: 0, nz: 0 };
    let best = null;
    const fy = from.y ?? 0;
    const visit = (col) => {
      if (opts.ignore && opts.ignore(col)) return;
      const t = this._rayHit(col, from.x, from.z, dx, dz, tmp);
      if (t > 1 || t < 0 || (best && t >= best.t)) return;
      const y = fy + dy * t;
      if (y > col.y0 + col.h || y < col.y0 - 0.2) return;
      best = { t, distance: Math.hypot(dx, dz, dy) * t, point: { x: from.x + dx * t, y, z: from.z + dz * t }, normal: { x: tmp.nx, z: tmp.nz }, collider: col };
    };
    if (len < this.cell * 3) {
      this.query(Math.min(from.x, to.x), Math.min(from.z, to.z), Math.max(from.x, to.x), Math.max(from.z, to.z), visit);
    } else {
      // march along the ray in cell-sized steps
      const steps = Math.ceil(len / this.cell);
      const st = ++this._stamp;
      for (let k = 0; k <= steps; k++) {
        const t0 = k / steps, t1 = Math.min(1, (k + 1) / steps);
        const x0 = from.x + dx * t0, z0 = from.z + dz * t0, x1 = from.x + dx * t1, z1 = from.z + dz * t1;
        const [a, b, c, d] = this._cellRange(Math.min(x0, x1), Math.min(z0, z1), Math.max(x0, x1), Math.max(z0, z1));
        for (let j = b; j <= d; j++) for (let i = a; i <= c; i++) for (const col of this.grid[j * this.n + i]) {
          if (!col.enabled || this._seen[col.id] === st) continue;
          this._seen[col.id] = st; visit(col);
        }
        if (best && best.t <= t1) break;
      }
    }
    return best;
  }
}

function raySphere2(ox, oz, dx, dz, r, out) {
  const a = dx * dx + dz * dz; if (a < 1e-12) return Infinity;
  const b = 2 * (ox * dx + oz * dz), c = ox * ox + oz * oz - r * r;
  if (c <= 0) { out.nx = 0; out.nz = 0; return 0; }
  const disc = b * b - 4 * a * c; if (disc < 0) return Infinity;
  const t = (-b - Math.sqrt(disc)) / (2 * a);
  if (t < 0) return Infinity;
  const hx = ox + dx * t, hz = oz + dz * t, l = Math.hypot(hx, hz) || 1;
  out.nx = hx / l; out.nz = hz / l;
  return t;
}
function rayBox(ox, oz, dx, dz, ux, uz, hx, hz, out) {
  // to local
  const lox = ox * ux + oz * uz, loz = -ox * uz + oz * ux;
  const ldx = dx * ux + dz * uz, ldz = -dx * uz + dz * ux;
  let tmin = -Infinity, tmax = Infinity, axis = 0, sgn = 0;
  if (Math.abs(ldx) < 1e-12) { if (Math.abs(lox) > hx) return Infinity; }
  else {
    let t1 = (-hx - lox) / ldx, t2 = (hx - lox) / ldx, s = -1;
    if (t1 > t2) { const q = t1; t1 = t2; t2 = q; s = 1; }
    if (t1 > tmin) { tmin = t1; axis = 0; sgn = s; }
    tmax = Math.min(tmax, t2);
  }
  if (Math.abs(ldz) < 1e-12) { if (Math.abs(loz) > hz) return Infinity; }
  else {
    let t1 = (-hz - loz) / ldz, t2 = (hz - loz) / ldz, s = -1;
    if (t1 > t2) { const q = t1; t1 = t2; t2 = q; s = 1; }
    if (t1 > tmin) { tmin = t1; axis = 1; sgn = s; }
    tmax = Math.min(tmax, t2);
  }
  if (tmax < tmin || tmax < 0) return Infinity;
  if (tmin < 0) { out.nx = 0; out.nz = 0; return 0; } // starts inside
  const nlx = axis === 0 ? sgn : 0, nlz = axis === 1 ? sgn : 0;
  out.nx = nlx * ux - nlz * uz; out.nz = nlx * uz + nlz * ux;
  return tmin;
}
