// Ground surfaces: paved/grass base, asphalt carriageways, curbs, markings, river channel, quays,
// park paths, piazza paving pattern, countryside + distant hills.
import * as THREE from 'three';
import { SURF, RASTER, RIVER_HALF, RIVER_BED, WATER_LEVEL, riverZ, riverSlope, riverDist, WALL } from './layout.js';
import { mat4, stamp, cypress } from './templates.js';
import { RNG } from './rng.js';

export function buildGround(ctx) {
  const { B, L } = ctx;
  const C = 2, N = Math.floor((RASTER * 2) / C);
  // ---- base: run-length rows of 2 m cells
  for (let j = 0; j < N; j++) {
    const z0 = -RASTER + j * C, z1 = z0 + C, zc = z0 + 1;
    let runMat = null, runStart = 0;
    const flush = (endX) => {
      if (runMat) B.get(runMat, (runStart + endX) / 2, zc, 'ground').quad([runStart, 0, z1], [endX, 0, z1], [endX, 0, z0], [runStart, 0, z0], null);
      runMat = null;
    };
    for (let i = 0; i < N; i++) {
      const x0 = -RASTER + i * C, xc = x0 + 1;
      let mat = null;
      if (Math.abs(riverDist(xc, zc)) >= RIVER_HALF + 1.2) {
        const s = L.surfaceAt(xc, zc);
        mat = (s === SURF.COUNTRY || s === SURF.PARK || s === SURF.PATH) ? 'grass' : 'cobblestone';
        if (s === SURF.COUNTRY && L.surfaceAt(xc - 0.5, zc - 0.5) === SURF.ROAD) mat = 'grass';
      }
      // split runs at chunk borders (every 40 m) for culling
      if (mat !== runMat || (x0 % 40 === 0 && runMat)) { flush(x0); if (mat) { runMat = mat; runStart = x0; } }
    }
    flush(RASTER);
  }
  // ---- countryside beyond the raster (big quads)
  const E = 1400, R = RASTER;
  const G = (x, z) => B.get('grass_far', x, z, 'ground');
  G(0, -R - 1).quad([-E, -0.02, -R], [E, -0.02, -R], [E, -0.02, -E], [-E, -0.02, -E], null);
  G(0, R + 1).quad([-E, -0.02, E], [E, -0.02, E], [E, -0.02, R], [-E, -0.02, R], null);
  G(-R - 1, 0).quad([-E, -0.02, R], [-R, -0.02, R], [-R, -0.02, -R], [-E, -0.02, -R], null);
  G(R + 1, 0).quad([R, -0.02, R], [E, -0.02, R], [E, -0.02, -R], [R, -0.02, -R], null);
  buildHills(ctx);
  // ---- roads
  for (const s of L.streets) {
    if (s.kind !== 'main' && s.kind !== 'street') continue;
    const n = s.pts.length;
    for (let i = 0; i < n - 1; i++) {
      const a = s.pts[i], b = s.pts[i + 1];
      const ext0 = i > 0 ? s.road / 2 : 0, ext1 = i < n - 2 ? s.road / 2 : 0;
      ribbon(ctx, a, b, s.road / 2, 0.014, 'asphalt', ext0, ext1, (x, z) => !L.bridgeAt(x, z) && !L.isWater(x, z));
      curbs(ctx, s, a, b);
      if (s.kind === 'main') markings(ctx, s, a, b);
    }
  }
  // alleys: a central gutter of granite setts
  for (const s of L.streets) {
    if (s.kind !== 'alley') continue;
    for (let i = 0; i < s.pts.length - 1; i++) ribbon(ctx, s.pts[i], s.pts[i + 1], 0.28, 0.008, 'cobble_border', 0, 0, (x, z) => L.surfaceAt(x, z) === SURF.ALLEY);
  }
  // zebra crossings
  zebra(ctx, [-37, 0], [1, 0], 12);
  zebra(ctx, [16, 0], [1, 0], 12);
  zebra(ctx, [10, -10], [0, 1], 7);
  zebra(ctx, [-100, -10], [0, 1], 6.5);
  // ---- piazza paving pattern
  const pz = L.plazas.find((p) => p.id === 'piazza');
  const fx = 10, fzz = -60;
  for (const r of [8.5, 12.5, 17]) {
    const ring = new THREE.RingGeometry(r - 0.25, r + 0.25, 64); ring.rotateX(-Math.PI / 2);
    B.get('cobble_border', fx, fzz, 'ground').geometry(ring, mat4(fx, 0.01, fzz), [r, 0.5]);
  }
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
    ribbon(ctx, [fx + c * 8.75, fzz + s * 8.75], [fx + c * 16.75, fzz + s * 16.75], 0.16, 0.011, 'cobble_border', 0, 0, null);
  }
  const inset = 1.0;
  const pr = [[pz.x0 + inset, pz.z0 + inset], [pz.x1 - inset, pz.z0 + inset], [pz.x1 - inset, pz.z1 - inset], [pz.x0 + inset, pz.z1 - inset]];
  for (let k = 0; k < 4; k++) ribbon(ctx, pr[k], pr[(k + 1) % 4], 0.22, 0.01, 'cobble_border', 0.22, 0.22, null);
  // ---- park paths (gravel)
  for (const [a, b] of L.parkPaths) ribbon(ctx, a, b, 1.6, 0.012, 'gravel', 1.0, 1.0, null);
  {
    const [cx, cz] = L.parkCenter;
    const ring = new THREE.RingGeometry(7.5, 10.5, 48); ring.rotateX(-Math.PI / 2);
    B.get('gravel', cx, cz, 'ground').geometry(ring, mat4(cx, 0.013, cz), [10, 2]);
  }
  buildRiver(ctx);
  // countryside cypresses + fields
  const rng = new RNG(ctx.seed).fork('country');
  for (let k = 0; k < 120; k++) {
    const a = rng.float(0, Math.PI * 2), r = rng.float(212, 250);
    const x = Math.cos(a) * r * 1.1, z = Math.sin(a) * r * 1.1;
    if (Math.abs(x) < 200 && Math.abs(z) < 200) continue;
    if (Math.abs(x) > 255 || Math.abs(z) > 255) continue;
    const s = L.surfaceAt(x, z);
    if (s !== SURF.COUNTRY) continue;
    if (Math.abs(riverDist(x, z)) < RIVER_HALF + 3) continue;
    stamp(ctx.B, cypress(k % 5), x, 0, z, rng.float(0, 6), rng.float(0.8, 1.25), 'base');
    ctx.col.addCircle(x, z, 0.8, 8, { tag: 'tree' });
  }
}

/** Ribbon of quads along a->b (half width), sub-divided every 2 m; keep(x,z) filters sub-quads. */
export function ribbon(ctx, a, b, half, y, mat, ext0 = 0, ext1 = 0, keep = null) {
  const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz);
  if (len < 1e-3) return;
  const ux = dx / len, uz = dz / len, px = -uz * half, pz = ux * half;
  const s0 = -ext0, s1 = len + ext1, n = Math.max(1, Math.ceil((s1 - s0) / 2));
  for (let k = 0; k < n; k++) {
    const sa = s0 + ((s1 - s0) * k) / n, sb = s0 + ((s1 - s0) * (k + 1)) / n;
    const ax = a[0] + ux * sa, az = a[1] + uz * sa, bx = a[0] + ux * sb, bz = a[1] + uz * sb;
    const mx = (ax + bx) / 2, mz = (az + bz) / 2;
    if (keep && !keep(mx, mz)) continue;
    const Bt = ctx.B.get(mat, mx, mz, 'ground');
    // CCW seen from above (normal +y)
    const p1 = [ax + px, y, az + pz], p2 = [bx + px, y, bz + pz], p3 = [bx - px, y, bz - pz], p4 = [ax - px, y, az - pz];
    if ((p2[0] - p1[0]) * (p4[2] - p1[2]) - (p2[2] - p1[2]) * (p4[0] - p1[0]) > 0) Bt.quad(p1, p4, p3, p2, null);
    else Bt.quad(p1, p2, p3, p4, null);
  }
}

function curbs(ctx, s, a, b) {
  const { L, B } = ctx;
  const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz), ux = dx / len, uz = dz / len;
  const nx = -uz, nz = ux;
  const yaw = Math.atan2(ux, uz) + Math.PI / 2;
  for (const side of [1, -1]) {
    const off = side * (s.road / 2 + 0.15);
    for (let t = 0; t < len; t += 2) {
      const l = Math.min(2, len - t);
      const cx = a[0] + ux * (t + l / 2) + nx * off, cz = a[1] + uz * (t + l / 2) + nz * off;
      const outside = L.surfaceAt(cx + nx * side * 0.8, cz + nz * side * 0.8);
      if (outside !== SURF.SIDEWALK) continue;
      if (L.bridgeAt(cx, cz)) continue;
      B.get('cobble_border', cx, cz, 'ground').box([cx, 0.03, cz], [l, 0.06, 0.32], yaw, 'ny');
    }
  }
}

function markings(ctx, s, a, b) {
  const { L } = ctx;
  const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz), ux = dx / len, uz = dz / len;
  const nx = -uz, nz = ux;
  for (let t = 1; t < len - 3; t += 6) {
    const p = [a[0] + ux * t, a[1] + uz * t], q = [a[0] + ux * (t + 3), a[1] + uz * (t + 3)];
    if (L.surfaceAt(p[0], p[1]) !== SURF.ROAD || L.surfaceAt(q[0], q[1]) !== SURF.ROAD) continue;
    if (L.streetAt(p[0], p[1]) !== s) continue;
    ribbon(ctx, p, q, 0.07, 0.02, 'road_marking', 0, 0, null);
  }
  // parking bay ticks
  for (const side of [1, -1]) {
    const off = side * (s.road / 2 - 2.4);
    for (let t = 2; t < len - 6; t += 6.2) {
      const p = [a[0] + ux * t + nx * off, a[1] + uz * t + nz * off], q = [p[0] + nx * side * 2.3, p[1] + nz * side * 2.3];
      if (L.streetAt(p[0], p[1]) !== s || L.surfaceAt(q[0] + nx * side * 1.5, q[1] + nz * side * 1.5) !== SURF.SIDEWALK) continue;
      ribbon(ctx, p, q, 0.06, 0.02, 'road_marking', 0, 0, null);
    }
  }
}

function zebra(ctx, c, dir, width) {
  const [dx, dz] = dir, nx = -dz, nz = dx;
  for (let k = -width / 2 + 0.6; k < width / 2 - 0.3; k += 1.0) {
    const cx = c[0] + nx * k, cz = c[1] + nz * k;
    ribbon(ctx, [cx - dx * 1.6, cz - dz * 1.6], [cx + dx * 1.6, cz + dz * 1.6], 0.25, 0.022, 'road_marking', 0, 0, null);
  }
  void ctx;
}

function buildRiver(ctx) {
  const { B, L, col } = ctx;
  const X0 = -RASTER, X1 = RASTER, step = 3;
  const edge = (x, off) => { const s = riverSlope(x), l = Math.sqrt(1 + s * s); return [x - (s / l) * off, riverZ(x) + (1 / l) * off]; };
  for (let x = X0; x < X1; x += step) {
    const xb = Math.min(X1, x + step), xm = (x + xb) / 2;
    // water + bed (CCW from above: north edge -> south edge)
    const wa = edge(x, -RIVER_HALF - 0.4), wb = edge(xb, -RIVER_HALF - 0.4), wc = edge(xb, RIVER_HALF + 0.4), wd = edge(x, RIVER_HALF + 0.4);
    B.get('water', xm, riverZ(xm), 'ground').quad([wd[0], WATER_LEVEL, wd[1]], [wc[0], WATER_LEVEL, wc[1]], [wb[0], WATER_LEVEL, wb[1]], [wa[0], WATER_LEVEL, wa[1]], null);
    B.get('riverbed', xm, riverZ(xm), 'ground').quad([wd[0], RIVER_BED, wd[1]], [wc[0], RIVER_BED, wc[1]], [wb[0], RIVER_BED, wb[1]], [wa[0], RIVER_BED, wa[1]], null);
    const inside = Math.abs(xm) < WALL - 1.5;
    for (const side of [-1, 1]) {
      const qa = edge(x, side * RIVER_HALF), qb = edge(xb, side * RIVER_HALF);
      const oa = edge(x, side * (RIVER_HALF + 3.4)), ob = edge(xb, side * (RIVER_HALF + 3.4));
      // quay wall facing the water
      const QW = B.get(inside ? 'quay' : 'quay', xm, riverZ(xm), 'base');
      if (side < 0) QW.quad([qa[0], RIVER_BED, qa[1]], [qb[0], RIVER_BED, qb[1]], [qb[0], 0.02, qb[1]], [qa[0], 0.02, qa[1]], null);
      else QW.quad([qb[0], RIVER_BED, qb[1]], [qa[0], RIVER_BED, qa[1]], [qa[0], 0.02, qa[1]], [qb[0], 0.02, qb[1]], null);
      // quay top (ground strip)
      const top = inside ? 'cobblestone' : 'grass';
      const T = B.get(top, xm, riverZ(xm), 'ground');
      if (side > 0) T.quad([qa[0], 0, qa[1]], [oa[0], 0, oa[1]], [ob[0], 0, ob[1]], [qb[0], 0, qb[1]], null);
      else T.quad([oa[0], 0, oa[1]], [qa[0], 0, qa[1]], [qb[0], 0, qb[1]], [ob[0], 0, ob[1]], null);
      // parapet (skip at bridges & beyond the raster edge)
      const bridged = L.bridges.some((b) => xb > b.x - b.width / 2 - 0.6 && x < b.x + b.width / 2 + 0.6);
      const nearWall = Math.abs(xm) > WALL - 3 && Math.abs(xm) < WALL + 3;
      if (!bridged && !nearWall) {
        const pa = edge(x, side * (RIVER_HALF + 0.25)), pb = edge(xb, side * (RIVER_HALF + 0.25));
        const mx = (pa[0] + pb[0]) / 2, mz = (pa[1] + pb[1]) / 2, l = Math.hypot(pb[0] - pa[0], pb[1] - pa[1]);
        const yaw = Math.atan2(pb[0] - pa[0], pb[1] - pa[1]) - Math.PI / 2;
        if (inside) {
          B.get('quay', mx, mz, 'base').box([mx, 0.45, mz], [l + 0.02, 0.9, 0.42], yaw, 'ny');
          B.get('stone_trim', mx, mz, 'base').box([mx, 0.95, mz], [l + 0.04, 0.1, 0.52], yaw, 'ny');
        }
        col.addSegment(pa[0], pa[1], pb[0], pb[1], 0.3, inside ? 1.0 : 30, { tag: 'parapet' });
      }
    }
  }
}

function buildHills(ctx) {
  const rng = new RNG(ctx.seed).fork('hills');
  const segs = 72, rings = 6;
  const g = new THREE.BufferGeometry();
  const pos = [], uv = [], idx = [];
  const h = (a, r) => {
    let s = 0;
    s += Math.sin(a * 3 + 1.3) * 0.5 + Math.sin(a * 7 + 0.4) * 0.3 + Math.sin(a * 13 + 2.1) * 0.15 + Math.sin(a * 23) * 0.06;
    const t = (r - 420) / 600;
    return Math.max(0, (s * 0.5 + 0.6) * 70 * Math.sin(Math.min(1, Math.max(0, t)) * Math.PI) * (0.7 + 0.3 * Math.sin(a * 2)));
  };
  for (let j = 0; j <= rings; j++) {
    const r = 420 + (j / rings) * 600;
    for (let i = 0; i <= segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      pos.push(Math.cos(a) * r, h(a, r) - 0.5, Math.sin(a) * r); uv.push(i / segs * 40, j * 2);
    }
  }
  for (let j = 0; j < rings; j++) for (let i = 0; i < segs; i++) {
    const a = j * (segs + 1) + i, b = a + segs + 1;
    idx.push(a, a + 1, b, a + 1, b + 1, b);
  }
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  ctx.B.get('hills', 0, 0, 'far').geometry(g, new THREE.Matrix4());
  // far cypress silhouettes on the hills
  for (let k = 0; k < 90; k++) {
    const a = rng.float(0, Math.PI * 2), r = rng.float(330, 520);
    const y = h(a, r);
    stamp(ctx.B, cypress(k % 5), Math.cos(a) * r, y - 0.5, Math.sin(a) * r, 0, rng.float(1.2, 2.2), 'far');
  }
}
