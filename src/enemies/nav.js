// Crowd navigation helpers: a flow field toward the player over world.navGrid (one Dijkstra for all chasers),
// a uniform spatial hash for separation / queries, and a small A* request queue with a per-frame budget.

/** Flow field in a square window around a goal. dist = path cost in cell units ×10 (Uint16, 65535 = unreachable). */
export class FlowField {
  constructor(nav, halfCells = 60) {
    this.nav = nav;
    this.half = halfCells;
    this.size = halfCells * 2 + 1;
    const n = this.size * this.size;
    this.dist = new Uint16Array(n).fill(65535);
    this.queue = new Int32Array(n * 4);
    this.ci = 0; this.cj = 0; this.valid = false;
    this.goal = { x: 0, z: 0 };
  }
  /** Rebuild toward world point (x, z). ~1-3 ms for a 121² window. */
  build(x, z) {
    const nav = this.nav;
    const near = nav.nearestWalkable(x, z, 4);
    if (!near) { this.valid = false; return false; }
    const [gi, gj] = near;
    this.ci = gi; this.cj = gj; this.goal.x = x; this.goal.z = z;
    const S = this.size, H = this.half, D = this.dist, W = nav.walkable, C = nav.cols, R = nav.rows;
    D.fill(65535);
    // Dial-ish: a simple bucketed BFS with costs 10 (orthogonal) / 14 (diagonal) via a circular buffer of 2 queues.
    // For a window this size a plain FIFO with relaxation (SPFA) converges quickly and is cheap.
    const q = this.queue; let head = 0, tail = 0; const QN = q.length;
    const start = H * S + H;
    D[start] = 0; q[tail++] = start;
    while (head !== tail) {
      const k = q[head]; head = (head + 1) % QN;
      const li = k % S, lj = (k / S) | 0, d0 = D[k];
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        if (!di && !dj) continue;
        const ni = li + di, nj = lj + dj;
        if (ni < 0 || nj < 0 || ni >= S || nj >= S) continue;
        const wi = gi - H + ni, wj = gj - H + nj;
        if (wi < 0 || wj < 0 || wi >= C || wj >= R || W[wj * C + wi] !== 1) continue;
        if (di && dj) { // no corner cutting
          if (W[(wj - dj) * C + wi] !== 1 || W[wj * C + (wi - di)] !== 1) continue;
        }
        const nk = nj * S + ni, nd = d0 + (di && dj ? 14 : 10);
        if (nd < D[nk]) { D[nk] = nd; const nt = (tail + 1) % QN; if (nt !== head) { q[tail] = nk; tail = nt; } }
      }
    }
    this.valid = true;
    return true;
  }
  /** Path cost at a world point (Infinity outside window / unreachable). */
  costAt(x, z) {
    if (!this.valid) return Infinity;
    const [i, j] = this.nav.worldToCell(x, z);
    const li = i - this.ci + this.half, lj = j - this.cj + this.half;
    if (li < 0 || lj < 0 || li >= this.size || lj >= this.size) return Infinity;
    const d = this.dist[lj * this.size + li];
    return d === 65535 ? Infinity : d;
  }
  /** Writes a unit xz direction to follow into out {x,z}; returns false if not covered. */
  direction(x, z, out) {
    if (!this.valid) return false;
    const nav = this.nav, S = this.size;
    let [i, j] = nav.worldToCell(x, z);
    let li = i - this.ci + this.half, lj = j - this.cj + this.half;
    if (li < 1 || lj < 1 || li >= S - 1 || lj >= S - 1) return false;
    let here = this.dist[lj * S + li];
    if (here === 65535) { // standing in a blocked cell: escape to the best neighbour
      here = 65534;
    }
    let best = here, bi = 0, bj = 0;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      if (!di && !dj) continue;
      const d = this.dist[(lj + dj) * S + li + di];
      if (d < best) { best = d; bi = di; bj = dj; }
    }
    if (!bi && !bj) return false;
    // aim at the centre of the best neighbour cell (smooth by blending with the sub-cell offset)
    const cs = nav.cellSize;
    const tx = nav.minX + (i + bi + 0.5) * cs, tz = nav.minZ + (j + bj + 0.5) * cs;
    const dx = tx - x, dz = tz - z, L = Math.hypot(dx, dz) || 1;
    out.x = dx / L; out.z = dz / L;
    return true;
  }
}

/** Uniform grid spatial hash over xz. */
export class SpatialHash {
  constructor(cell = 4) { this.cell = cell; this.map = new Map(); }
  clear() { this.map.clear(); }
  _key(i, j) { return (i + 4096) * 8192 + (j + 4096); }
  insert(e) {
    const i = Math.floor(e.position.x / this.cell), j = Math.floor(e.position.z / this.cell), k = this._key(i, j);
    let b = this.map.get(k); if (!b) { b = []; this.map.set(k, b); }
    b.push(e);
  }
  /** Calls fn(e) for entities in cells overlapping the radius. */
  each(x, z, r, fn) {
    const c = this.cell, i0 = Math.floor((x - r) / c), i1 = Math.floor((x + r) / c), j0 = Math.floor((z - r) / c), j1 = Math.floor((z + r) / c);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const b = this.map.get(this._key(i, j)); if (!b) continue;
      for (let k = 0; k < b.length; k++) fn(b[k]);
    }
  }
}

/** A* request queue: at most `budget` world.findPath calls per frame. */
export class PathQueue {
  constructor(world, budget = 2) { this.world = world; this.budget = budget; this.q = []; }
  request(e, target) {
    if (e._pathPending) return;
    e._pathPending = true;
    this.q.push({ e, x: target.x, z: target.z });
  }
  update() {
    let n = this.budget;
    while (n-- > 0 && this.q.length) {
      const { e, x, z } = this.q.shift();
      e._pathPending = false;
      if (!e.alive) { n++; continue; }
      let path = null;
      try { path = this.world?.findPath?.(e.position, { x, y: 0, z }, { maxNodes: 9000 }) ?? null; } catch { path = null; }
      e.path = path; e.pathIndex = path && path.length > 1 ? 1 : 0;
      e.pathTarget = { x, z };
    }
  }
  clear() { for (const r of this.q) r.e._pathPending = false; this.q.length = 0; }
}
