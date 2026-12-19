// Walkable grid + A* path finding for AI.
import * as THREE from 'three';

export class NavGrid {
  constructor({ extent, cell = 2, colliders, layout }) {
    this.cellSize = cell; this.extent = extent;
    this.cols = this.rows = Math.ceil((extent * 2) / cell);
    this.minX = this.minZ = -extent;
    const n = this.cols * this.rows;
    this.walkable = new Uint8Array(n);
    this.layout = layout;
    for (let j = 0; j < this.rows; j++) for (let i = 0; i < this.cols; i++) {
      const x = this.minX + (i + 0.5) * cell, z = this.minZ + (j + 0.5) * cell;
      this.walkable[j * this.cols + i] = layout.isWater(x, z) ? 0 : 1;
    }
    const tmp = { nx: 0, nz: 0 }, pad = 0.45;
    for (const c of colliders.list) {
      if (!c.enabled || c.h < 0.6 || c.y0 > 1.5) continue;
      const i0 = Math.max(0, Math.floor((c.minX - pad - this.minX) / cell)), i1 = Math.min(this.cols - 1, Math.floor((c.maxX + pad - this.minX) / cell));
      const j0 = Math.max(0, Math.floor((c.minZ - pad - this.minZ) / cell)), j1 = Math.min(this.rows - 1, Math.floor((c.maxZ + pad - this.minZ) / cell));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const x = this.minX + (i + 0.5) * cell, z = this.minZ + (j + 0.5) * cell;
        if (colliders._closest(c, x, z, tmp) < pad) this.walkable[j * this.cols + i] = 0;
      }
    }
    this._g = new Float32Array(n); this._f = new Float32Array(n);
    this._from = new Int32Array(n); this._stamp = new Uint32Array(n); this._closed = new Uint32Array(n); this._run = 0;
    this._heap = new Int32Array(n + 1);
  }
  worldToCell(x, z) { return [Math.floor((x - this.minX) / this.cellSize), Math.floor((z - this.minZ) / this.cellSize)]; }
  cellToWorld(i, j, out = new THREE.Vector3()) { return out.set(this.minX + (i + 0.5) * this.cellSize, 0, this.minZ + (j + 0.5) * this.cellSize); }
  inside(i, j) { return i >= 0 && j >= 0 && i < this.cols && j < this.rows; }
  isWalkableCell(i, j) { return this.inside(i, j) && this.walkable[j * this.cols + i] === 1; }
  isWalkable(x, z) { const [i, j] = this.worldToCell(x, z); return this.isWalkableCell(i, j); }
  nearestWalkable(x, z, maxR = 12) {
    const [ci, cj] = this.worldToCell(x, z);
    if (this.isWalkableCell(ci, cj)) return [ci, cj];
    for (let r = 1; r <= maxR; r++) {
      let best = null, bd = Infinity;
      for (let j = cj - r; j <= cj + r; j++) for (let i = ci - r; i <= ci + r; i++) {
        if (Math.max(Math.abs(i - ci), Math.abs(j - cj)) !== r || !this.isWalkableCell(i, j)) continue;
        const d = (i - ci) ** 2 + (j - cj) ** 2; if (d < bd) { bd = d; best = [i, j]; }
      }
      if (best) return best;
    }
    return null;
  }
  /** Straight walkable line between two cells (grid supercover-ish sampling). */
  lineOfSight(ax, az, bx, bz) {
    const d = Math.hypot(bx - ax, bz - az), n = Math.ceil(d / (this.cellSize * 0.5));
    for (let k = 1; k < n; k++) { const t = k / n; if (!this.isWalkable(ax + (bx - ax) * t, az + (bz - az) * t)) return false; }
    return true;
  }
  /**
   * A* from a to b (Vector3-like). Returns array of THREE.Vector3 (smoothed) or null.
   * opts: {maxNodes = 30000, smooth = true, groundHeight}
   */
  findPath(a, b, opts = {}) {
    const s = this.nearestWalkable(a.x, a.z), g = this.nearestWalkable(b.x, b.z);
    if (!s || !g) return null;
    const C = this.cols, start = s[1] * C + s[0], goal = g[1] * C + g[0];
    const run = ++this._run;
    const G = this._g, F = this._f, from = this._from, st = this._stamp, closed = this._closed, heap = this._heap;
    let hn = 0;
    const gi = g[0], gj = g[1];
    const h = (k) => { const dx = Math.abs((k % C) - gi), dz = Math.abs(((k / C) | 0) - gj); return (dx + dz) + (Math.SQRT2 - 2) * Math.min(dx, dz); };
    const push = (k) => { let i = ++hn; heap[i] = k; while (i > 1 && F[heap[i >> 1]] > F[heap[i]]) { const p = i >> 1; const t = heap[p]; heap[p] = heap[i]; heap[i] = t; i = p; } };
    const pop = () => {
      const top = heap[1]; heap[1] = heap[hn--]; let i = 1;
      for (;;) { const l = i * 2, r = l + 1; let m = i; if (l <= hn && F[heap[l]] < F[heap[m]]) m = l; if (r <= hn && F[heap[r]] < F[heap[m]]) m = r; if (m === i) break; const t = heap[m]; heap[m] = heap[i]; heap[i] = t; i = m; }
      return top;
    };
    st[start] = run; G[start] = 0; F[start] = h(start); from[start] = -1; push(start);
    const maxNodes = opts.maxNodes ?? 30000;
    let expanded = 0, found = false;
    const DIRS = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2]];
    while (hn > 0) {
      const cur = pop();
      if (closed[cur] === run) continue;
      closed[cur] = run;
      if (cur === goal) { found = true; break; }
      if (++expanded > maxNodes) break;
      const ci = cur % C, cj = (cur / C) | 0;
      for (const [dx, dz, cost] of DIRS) {
        const ni = ci + dx, nj = cj + dz;
        if (!this.isWalkableCell(ni, nj)) continue;
        if (dx && dz && (!this.isWalkableCell(ci + dx, cj) || !this.isWalkableCell(ci, cj + dz))) continue;
        const nk = nj * C + ni;
        if (closed[nk] === run) continue;
        const ng = G[cur] + cost;
        if (st[nk] !== run || ng < G[nk]) { st[nk] = run; G[nk] = ng; F[nk] = ng + h(nk) * 1.001; from[nk] = cur; push(nk); }
      }
    }
    if (!found) return null;
    const cells = [];
    for (let k = goal; k !== -1; k = from[k]) cells.push(k);
    cells.reverse();
    let pts = cells.map((k) => this.cellToWorld(k % C, (k / C) | 0));
    pts[pts.length - 1].set(b.x, 0, b.z);
    if (this.isWalkable(a.x, a.z)) pts[0].set(a.x, 0, a.z);
    if (opts.smooth !== false && pts.length > 2) {
      const out = [pts[0]]; let i = 0;
      while (i < pts.length - 1) {
        let j = pts.length - 1;
        while (j > i + 1 && !this.lineOfSight(pts[i].x, pts[i].z, pts[j].x, pts[j].z)) j--;
        out.push(pts[j]); i = j;
      }
      pts = out;
    }
    const gh = opts.groundHeight || ((x, z) => this.layout.groundHeight(x, z));
    for (const p of pts) p.y = gh(p.x, p.z);
    return pts;
  }
}
