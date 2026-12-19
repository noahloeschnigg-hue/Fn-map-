// Pedestrian network derived from the world service: sidewalk/alley/promenade lanes (polylines with connections),
// plaza areas for wandering, seat spots (café tables, benches), cat perches, traffic roads.
import { mulberry32 } from './util.js';

const WALK_SURF = new Set(['sidewalk', 'alley', 'promenade', 'plaza', 'bridge', 'park', 'path']);
const LIMIT = 184;

export function resample(points, step) {
  const out = [];
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i], b = points[i + 1];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const n = Math.max(1, Math.round(len / step));
    for (let k = 0; k < n; k++) out.push({ x: a.x + (b.x - a.x) * k / n, z: a.z + (b.z - a.z) * k / n });
  }
  const l = points[points.length - 1];
  out.push({ x: l.x, z: l.z });
  // tangents
  for (let i = 0; i < out.length; i++) {
    const a = out[Math.max(0, i - 1)], b = out[Math.min(out.length - 1, i + 1)];
    const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz) || 1;
    out[i].tx = dx / d; out[i].tz = dz / d;
  }
  return out;
}

/** Polyline with cumulative lengths. */
export class Path {
  constructor(pts) {
    this.x = new Float32Array(pts.length); this.z = new Float32Array(pts.length); this.cum = new Float32Array(pts.length);
    let L = 0;
    for (let i = 0; i < pts.length; i++) {
      if (i) L += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
      this.x[i] = pts[i].x; this.z[i] = pts[i].z; this.cum[i] = L;
    }
    this.length = L; this.n = pts.length;
  }
  /** point + tangent at distance s (clamped). out = {x,z,tx,tz} */
  at(s, out) {
    const n = this.n, c = this.cum;
    if (s <= 0) s = 0; else if (s >= this.length) s = this.length;
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (c[m] <= s) lo = m; else hi = m; }
    const seg = c[hi] - c[lo] || 1, t = (s - c[lo]) / seg;
    const dx = this.x[hi] - this.x[lo], dz = this.z[hi] - this.z[lo], d = Math.hypot(dx, dz) || 1;
    out.x = this.x[lo] + dx * t; out.z = this.z[lo] + dz * t; out.tx = dx / d; out.tz = dz / d;
    return out;
  }
  /** nearest distance-along to (x,z), searching around hint (or all). */
  project(x, z, hint = -1, window = 30) {
    let best = Infinity, bestS = 0;
    let i0 = 0, i1 = this.n - 2;
    if (hint >= 0) {
      let lo = 0, hi = this.n - 1; const c = this.cum;
      while (hi - lo > 1) { const m = (lo + hi) >> 1; if (c[m] <= hint) lo = m; else hi = m; }
      i0 = Math.max(0, lo - window); i1 = Math.min(this.n - 2, lo + window);
    }
    for (let i = i0; i <= i1; i++) {
      const ax = this.x[i], az = this.z[i], bx = this.x[i + 1], bz = this.z[i + 1];
      const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1e-6;
      let t = ((x - ax) * dx + (z - az) * dz) / l2; t = t < 0 ? 0 : t > 1 ? 1 : t;
      const px = ax + dx * t - x, pz = az + dz * t - z, d = px * px + pz * pz;
      if (d < best) { best = d; bestS = this.cum[i] + Math.sqrt(l2) * t; }
    }
    return bestS;
  }
}

export function buildNetwork(world) {
  const rng = mulberry32(4242);
  const nav = world.navGrid;
  const walk = (x, z) => {
    if (Math.abs(x) > LIMIT || Math.abs(z) > LIMIT) return false;
    if (nav && !nav.isWalkable(x, z)) return false;
    return WALK_SURF.has(world.surfaceAt(x, z));
  };

  // ---------------------------------------------------------------- lanes
  const lanes = [];
  for (const s of world.streets || []) {
    if (!s.points || s.points.length < 2) continue;
    const pts = resample(s.points, 2);
    let offs;
    if (s.kind === 'alley') offs = [-1.15, 1.15];
    else if (s.kind === 'promenade') offs = [-s.width * 0.2, s.width * 0.2];
    else { const o = (s.road / 2 + s.width / 2) / 2; offs = [-o, o]; }
    for (const o of offs) {
      let run = [];
      const flush = () => {
        if (run.length >= 6) {
          const p = new Path(run);
          p.street = s.id; p.kind = s.kind; p.outSign = Math.sign(o) || 1; p.id = lanes.length;
          // outward (facade) normal per sample = perp * sign
          p.ox = new Float32Array(run.map((q) => q.px * p.outSign)); p.oz = new Float32Array(run.map((q) => q.pz * p.outSign));
          p.endA = []; p.endB = [];
          lanes.push(p);
        }
        run = [];
      };
      for (const q of pts) {
        const px = -q.tz, pz = q.tx;
        let ok = false, x = 0, z = 0;
        for (const dj of [0, 0.7, -0.7, 1.4, -1.4]) {
          x = q.x + px * (o + dj); z = q.z + pz * (o + dj);
          if (walk(x, z)) { ok = true; break; }
        }
        if (ok) run.push({ x, z, px, pz }); else flush();
      }
      flush();
    }
  }
  // connections between lane ends and other lanes (spatial hash of all lane points)
  const CELL = 4, hash = new Map();
  const key = (x, z) => ((Math.floor(x / CELL) + 512) << 10) | (Math.floor(z / CELL) + 512);
  for (const L of lanes) for (let i = 0; i < L.n; i++) {
    const k = key(L.x[i], L.z[i]);
    let arr = hash.get(k); if (!arr) hash.set(k, (arr = []));
    arr.push(L.id, i);
  }
  const near = (x, z, r, self) => {
    const res = []; const seen = new Set();
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
      const arr = hash.get(key(x + dx * CELL, z + dz * CELL)); if (!arr) continue;
      for (let j = 0; j < arr.length; j += 2) {
        const id = arr[j], i = arr[j + 1]; if (id === self || seen.has(id)) continue;
        const L = lanes[id]; const d = Math.hypot(L.x[i] - x, L.z[i] - z);
        if (d < r) { seen.add(id); res.push({ lane: id, s: L.cum[i] }); }
      }
    }
    return res;
  };
  for (const L of lanes) {
    L.endA = near(L.x[0], L.z[0], 4.5, L.id);
    L.endB = near(L.x[L.n - 1], L.z[L.n - 1], 4.5, L.id);
  }
  const lanePoints = [];
  for (const L of lanes) for (let i = 0; i < L.n; i += 2) lanePoints.push(L.id, L.cum[i]);

  // ---------------------------------------------------------------- areas (plazas, market, park)
  const areas = [];
  const poi = (id) => (world.pois || []).find((p) => p.id === id);
  const defs = [['piazza', 26, 1.4], ['markt', 18, 1], ['park', 30, 1], ['brunnen', 12, 0.6]];
  for (const [id, r, w] of defs) {
    const p = poi(id); if (!p) continue;
    const pos = p.position;
    const pts = [];
    for (let k = 0; k < 400 && pts.length < 80; k++) {
      const a = rng() * Math.PI * 2, d = Math.sqrt(rng()) * r;
      const x = pos.x + Math.cos(a) * d, z = pos.z + Math.sin(a) * d;
      if (walk(x, z) && world.surfaceAt(x, z) !== 'road') pts.push({ x, z });
    }
    if (pts.length > 8) areas.push({ id, x: pos.x, z: pos.z, r, weight: w, pts });
  }

  // ---------------------------------------------------------------- seats
  const seats = [];
  const cols = world.colliders?.list || [];
  const fountain = cols.find((c) => c.tag === 'fountain');
  for (const c of cols) {
    if (!c.enabled) continue;
    if (c.tag === 'table') {
      const n = rng() < 0.45 ? 2 : 1;
      const a0 = rng() * Math.PI * 2;
      for (let k = 0; k < n; k++) {
        const a = a0 + k * (Math.PI * 0.95 + rng() * 0.3);
        const x = c.x + Math.cos(a) * 0.98, z = c.z + Math.sin(a) * 0.98;
        // face the table: model +Z towards table centre
        const yaw = Math.atan2(c.x - x, c.z - z);
        seats.push({ x, z, y: 0, yaw, type: 'cafe', chair: true, table: c, cup: k === 0 ? { x: c.x + Math.cos(a) * 0.22, z: c.z + Math.sin(a) * 0.22 } : null });
      }
    } else if (c.tag === 'bench' && c.type === 0) {
      // bench box: u along the bench; facing one of ±(−uz, ux)
      const nx = -c.uz, nz = c.ux;
      let face = 1;
      if (fountain && Math.hypot(c.x - fountain.x, c.z - fountain.z) < 14) {
        face = ((fountain.x - c.x) * nx + (fountain.z - c.z) * nz) > 0 ? 1 : -1;
      } else {
        const sA = world.surfaceAt(c.x + nx * 2.5, c.z + nz * 2.5), sB = world.surfaceAt(c.x - nx * 2.5, c.z - nz * 2.5);
        if (sA === 'water' || sB === 'block') face = 1; else if (sB === 'water' || sA === 'block') face = -1;
        else face = (world.isWalkable?.(c.x + nx * 1.5, c.z + nz * 1.5) ? 1 : -1);
      }
      const fx = nx * face, fz = nz * face;
      const yaw = Math.atan2(fx, fz);
      for (const t of [-0.45, 0.45]) {
        if (rng() < 0.35) continue;
        seats.push({ x: c.x + c.ux * t - fx * 0.02, z: c.z + c.uz * t - fz * 0.02, y: 0, yaw, type: 'bench', chair: false });
      }
    }
  }

  // ---------------------------------------------------------------- cat perches
  const perches = [];
  for (const c of cols) {
    if (!c.enabled) continue;
    if (c.tag === 'planter' && Math.abs(c.x) < 170 && Math.abs(c.z) < 170) {
      const a = rng() * Math.PI * 2;
      perches.push({ x: c.x + Math.cos(a) * (c.r - 0.2), z: c.z + Math.sin(a) * (c.r - 0.2), y: c.h, yaw: a + Math.PI / 2 * (rng() < 0.5 ? 1 : -1), kind: 'planter' });
    } else if (c.tag === 'fountain') {
      for (let k = 0; k < 3; k++) {
        const a = rng() * Math.PI * 2;
        perches.push({ x: c.x + Math.cos(a) * (c.r - 0.25), z: c.z + Math.sin(a) * (c.r - 0.25), y: c.h, yaw: a, kind: 'fountain' });
      }
    } else if (c.tag === 'bench' && c.type === 0 && rng() < 0.4) {
      perches.push({ x: c.x + c.ux * 0.5, z: c.z + c.uz * 0.5, y: 0.47, yaw: Math.atan2(c.ux, c.uz), kind: 'bench' });
    } else if ((c.tag === 'crate' || c.tag === 'pot') && rng() < 0.3 && c.h < 0.9) {
      perches.push({ x: c.x, z: c.z, y: c.h, yaw: rng() * 6.28, kind: c.tag });
    }
  }

  return { lanes, lanePoints, areas, seats, perches, walk };
}
