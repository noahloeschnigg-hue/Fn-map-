// Landmarks: church with clock tower, sun fountain, city walls + gates, bridges, market, park.
import * as THREE from 'three';
import { WALL, RIVER_HALF, RIVER_BED, WATER_LEVEL, riverZ } from './layout.js';
import { mat4, stamp, streetLamp, bench, crate, parkTree, flowerPot, bollard } from './templates.js';

const WALLSTONE = 'stone_trim:#d6c6a4';

// ------------------------------------------------------------------------------------------
export function buildChurch(ctx) {
  const { B, col } = ctx;
  const cx = 10, fz = -88; // facade plane
  const g = (m, layer = 'base') => B.get(m, cx, -105, layer);
  const nave = { x0: 1, x1: 19, z0: -124, z1: fz, H: 15 };
  const plaster = 'plaster_cream';
  g(plaster).box([10, nave.H / 2, (nave.z0 + nave.z1) / 2], [18, nave.H, nave.z1 - nave.z0], 0, 'py ny pz');
  // trims
  g('stone_trim').box([10, 0.3, -106], [18.3, 0.6, 36.3], 0, 'ny');
  g('stone_trim').box([10, nave.H - 0.2, -106], [18.8, 0.4, 36.4], 0, 'ny');
  // roof (ridge along z)
  const ye = nave.H - 0.3, yr = nave.H + 8.5, zb = nave.z0 - 0.5, zf = fz + 0.2;
  const R = g('roof_tiles'), U = g('wood_dark');
  const sl = Math.hypot(9.6, yr - ye) / 2;
  R.quad([0.4, ye, zb], [0.4, ye, zf], [10, yr, zf], [10, yr, zb], [0, 0, 18.4, 0, 18.4, sl, 0, sl]);
  R.quad([19.6, ye, zf], [19.6, ye, zb], [10, yr, zb], [10, yr, zf], [0, 0, 18.4, 0, 18.4, sl, 0, sl]);
  U.quad([0.4, ye, zf], [0.4, ye, zb], [10, yr, zb], [10, yr, zf], null);
  U.quad([19.6, ye, zb], [19.6, ye, zf], [10, yr, zf], [10, yr, zb], null);
  g('terracotta').box([10, yr + 0.05, (zb + zf) / 2], [0.35, 0.2, zf - zb], 0);
  // facade screen + pediment
  const F = g('plaster_white');
  F.box([10, 9, fz + 0.4], [20.4, 18, 1.0], 0, 'ny');
  F.tri([-0.2, 18, fz + 0.9], [20.2, 18, fz + 0.9], [10, 25.5, fz + 0.9], null);
  F.tri([20.2, 18, fz - 0.1], [-0.2, 18, fz - 0.1], [10, 25.5, fz - 0.1], null);
  const ST = g('stone_trim');
  ST.box([10, 18.1, fz + 0.5], [21.2, 0.5, 1.4], 0);
  const slope = Math.atan2(7.5, 10.2), slen = Math.hypot(7.5, 10.2) + 0.6;
  ST.geometry(new THREE.BoxGeometry(slen, 0.45, 1.3), mat4(4.9, 21.85, fz + 0.45, 0, 0, slope));
  ST.geometry(new THREE.BoxGeometry(slen, 0.45, 1.3), mat4(15.1, 21.85, fz + 0.45, 0, 0, -slope));
  ST.geometry(new THREE.BoxGeometry(0.6, 1.6, 0.6), mat4(10, 26.4, fz + 0.4));
  ST.geometry(new THREE.BoxGeometry(1.4, 0.18, 0.18), mat4(10, 26.9, fz + 0.4));
  for (const x of [0.4, 6.0, 14.0, 19.6]) ST.box([x, 9, fz + 1.0], [0.9, 18, 0.25], 0, 'nz');
  // portal
  ST.box([10, 3.1, fz + 1.05], [4.6, 6.2, 0.3], 0, 'nz');
  const arch = new THREE.CircleGeometry(2.3, 16, 0, Math.PI);
  ST.geometry(arch, mat4(10, 6.2, fz + 1.21), [1, 1]);
  g('door_wood').quad([8.4, 0, fz + 1.23], [11.6, 0, fz + 1.23], [11.6, 5.2, fz + 1.23], [8.4, 5.2, fz + 1.23], [0, 0, 1, 0, 1, 1, 0, 1]);
  g('dark').geometry(new THREE.CircleGeometry(1.6, 14, 0, Math.PI), mat4(10, 5.2, fz + 1.24));
  // rose window
  const [u0, v0, u1, v1] = ctx.atlas.rect('rose');
  g('rose').geometry(new THREE.CircleGeometry(2.5, 32), mat4(10, 11.5, fz + 0.93), [u1 - u0, v1 - v0], [u0, v0]);
  ST.geometry(new THREE.TorusGeometry(2.6, 0.22, 6, 32), mat4(10, 11.5, fz + 0.95));
  // coat of arms in pediment
  const [a0, b0, a1, b1] = ctx.atlas.rect('arms');
  g('signs').geometry(new THREE.PlaneGeometry(2.2, 2.2), mat4(10, 21.0, fz + 0.93), [a1 - a0, b1 - b0], [a0, b0]);
  // steps
  for (let k = 0; k < 3; k++) ST.box([10, 0.08 + k * 0.15, fz + 2.9 - k * 0.6], [13 - k * 1.2, 0.16 + k * 0.0, 3.0 - k * 1.2], 0, 'ny');
  // side windows
  for (let z = -95; z >= -120; z -= 6.5) {
    for (const [x, s] of [[0.98, -1], [19.02, 1]]) {
      const n = [s, 0];
      ST.box([x + s * 0.05, 8.2, z], [0.1, 5.4, 2.1], 0, s > 0 ? 'nx' : 'px');
      const W = g('window_lit');
      const xx = x + s * 0.12;
      if (s > 0) W.quad([xx, 6, z + 0.8], [xx, 6, z - 0.8], [xx, 10.4, z - 0.8], [xx, 10.4, z + 0.8], [0, 0, 1, 0, 1, 1, 0, 1]);
      else W.quad([xx, 6, z - 0.8], [xx, 6, z + 0.8], [xx, 10.4, z + 0.8], [xx, 10.4, z - 0.8], [0, 0, 1, 0, 1, 1, 0, 1]);
      void n;
      g('stone_trim').geometry(new THREE.CircleGeometry(0.95, 10, 0, Math.PI), mat4(x + s * 0.11, 10.4, z, 0, s * Math.PI / 2, 0));
    }
    // buttress
    for (const x of [0.4, 19.6]) ST.box([x, 5, z - 3.25], [1.2, 10, 1.0], 0, 'ny');
  }
  // apse
  g(plaster).geometry(new THREE.CylinderGeometry(8.6, 8.6, 13, 18, 1, true, Math.PI / 2, Math.PI), mat4(10, 6.5, nave.z0), [9, 4.3]);
  g('roof_tiles').geometry(new THREE.ConeGeometry(9.3, 5.5, 18, 1, true, Math.PI / 2, Math.PI), mat4(10, 13 + 2.6, nave.z0), [9, 3]);
  g('stone_trim').geometry(new THREE.CylinderGeometry(8.9, 8.9, 0.4, 18, 1, true, Math.PI / 2, Math.PI), mat4(10, 12.9, nave.z0), [9, 0.4]);
  for (let k = 0; k < 5; k++) {
    const a = Math.PI / 2 + (k + 0.5) / 5 * Math.PI;
    const x = 10 + Math.sin(a) * 8.65, z = nave.z0 + Math.cos(a) * 8.65;
    g('window_lit').geometry(new THREE.PlaneGeometry(1.2, 3.8), mat4(x, 7.5, z, 0, a, 0));
  }
  // ---- tower
  const tx = 25, tz = -92, ts = 8, TH = 30;
  const T = g('plaster_ochre');
  T.box([tx, TH / 2, tz], [ts, TH, ts], 0, 'py ny');
  for (const y of [0.4, 10, 20, TH]) ST.box([tx, y, tz], [ts + 0.5, 0.5, ts + 0.5], 0, '');
  for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) ST.box([tx + dx * (ts / 2 - 0.2), TH / 2, tz + dz * (ts / 2 - 0.2)], [0.6, TH, 0.6], 0, 'py ny');
  // tower windows (slits) and clocks
  ctx.clockFaces = [];
  const [c0, d0, c1, d1] = ctx.atlas.rect('clock');
  const faces = [[0, 1], [1, 0], [0, -1], [-1, 0]];
  for (const [nx, nz] of faces) {
    const yaw = Math.atan2(nx, nz);
    const px = tx + nx * (ts / 2 + 0.03), pz = tz + nz * (ts / 2 + 0.03);
    g('signs').geometry(new THREE.CircleGeometry(1.75, 32), mat4(px, 24.5, pz, 0, yaw, 0), [c1 - c0, d1 - d0], [c0, d0]);
    ST.geometry(new THREE.TorusGeometry(1.85, 0.14, 6, 32), mat4(px, 24.5, pz, 0, yaw, 0));
    ctx.clockFaces.push({ position: [tx + nx * (ts / 2 + 0.08), 24.5, tz + nz * (ts / 2 + 0.08)], yaw });
    for (const y of [6, 14]) g('dark').geometry(new THREE.PlaneGeometry(0.5, 1.8), mat4(px, y, pz, 0, yaw, 0));
  }
  // belfry
  const BY = TH + 0.25;
  T.box([tx, BY + 3.25, tz], [ts - 0.6, 6.5, ts - 0.6], 0, 'py ny');
  for (const [nx, nz] of faces) {
    const yaw = Math.atan2(nx, nz);
    for (const off of [-1.6, 1.6]) {
      const ox = nz !== 0 ? off : 0, oz = nx !== 0 ? off : 0;
      const px = tx + nx * ((ts - 0.6) / 2 + 0.02) + ox, pz = tz + nz * ((ts - 0.6) / 2 + 0.02) + oz;
      g('dark').geometry(new THREE.PlaneGeometry(1.4, 3.6), mat4(px, BY + 2.9, pz, 0, yaw, 0));
      g('dark').geometry(new THREE.CircleGeometry(0.7, 10, 0, Math.PI), mat4(px, BY + 4.7, pz, 0, yaw, 0));
      ST.geometry(new THREE.BoxGeometry(1.7, 0.2, 0.3), mat4(px, BY + 1.0, pz, 0, yaw, 0));
    }
  }
  ST.box([tx, BY + 6.6, tz], [ts + 0.3, 0.5, ts + 0.3], 0, '');
  // drum + onion dome + spire
  const DY = BY + 6.85;
  g('plaster_ochre').geometry(new THREE.CylinderGeometry(3.0, 3.2, 3, 8), mat4(tx, DY + 1.5, tz), [8, 1]);
  for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2 + Math.PI / 8; g('dark').geometry(new THREE.PlaneGeometry(0.6, 1.6), mat4(tx + Math.sin(a) * 2.95, DY + 1.5, tz + Math.cos(a) * 2.95, 0, a, 0)); }
  const onion = [[3.4, 0], [3.7, 0.7], [3.55, 1.9], [2.6, 3.1], [1.2, 3.9], [0.45, 4.4], [0.38, 4.9], [0.6, 5.3], [0.55, 5.9], [0.25, 6.5], [0.12, 7.2], [0.0, 7.6]].map(([r, y]) => new THREE.Vector2(r, y));
  g('copper').geometry(new THREE.LatheGeometry(onion, 20), mat4(tx, DY + 3, tz), [6, 3]);
  g('brass').geometry(new THREE.SphereGeometry(0.42, 12, 8), mat4(tx, DY + 3 + 7.75, tz));
  g('brass').geometry(new THREE.CylinderGeometry(0.06, 0.06, 2.4, 6), mat4(tx, DY + 3 + 9.1, tz));
  g('brass').geometry(new THREE.BoxGeometry(0.9, 0.1, 0.1), mat4(tx, DY + 3 + 9.6, tz));
  ctx.towerTop = [tx, DY + 3 + 10.3, tz];
  // colliders
  col.addBox(10, -106, 9.3, 18.5, 1, 0, 24, { tag: 'church' });
  col.addBox(10, fz + 0.4, 10.4, 0.7, 1, 0, 24, { tag: 'church' });
  col.addBox(tx, tz, ts / 2 + 0.3, ts / 2 + 0.3, 1, 0, 50, { tag: 'tower' });
  col.addCircle(10, nave.z0, 8.7, 14, { tag: 'church' });
  // lanterns flanking the portal
  for (const x of [6.6, 13.4]) {
    stamp(B, streetLamp(), x, 0, fz + 3.6, 0, 1);
    ctx.lanterns.push({ p: [x, 4.53, fz + 3.6] });
    col.addCircle(x, fz + 3.6, 0.22, 5);
  }
  ctx.pois.push({ id: 'kirche', name: 'Kirche San Lorenzo', type: 'church', position: [10, 0, fz + 4], radius: 18 });
  ctx.pois.push({ id: 'glockenturm', name: 'Glockenturm', type: 'tower', position: [tx, 0, tz], radius: 6, height: ctx.towerTop[1] });
}

// ------------------------------------------------------------------------------------------
export function buildFountain(ctx, x = 10, z = -60) {
  const { B, col } = ctx;
  const g = (m, layer = 'base') => B.get(m, x, z, layer);
  const V = (arr) => arr.map(([r, y]) => new THREE.Vector2(r, y));
  const basin = V([[6.0, 0], [6.0, 0.72], [6.28, 0.8], [6.28, 0.96], [5.62, 0.96], [5.5, 0.86], [5.5, 0.25], [0.01, 0.25]]);
  g('fountain_stone').geometry(new THREE.LatheGeometry(basin, 40), mat4(x, 0, z), [12, 1]);
  const ped = V([[1.3, 0.25], [1.3, 0.55], [0.95, 0.65], [0.6, 0.85], [0.48, 1.6], [0.52, 1.95], [0.7, 2.05], [2.0, 2.3], [2.25, 2.5], [2.18, 2.6], [2.0, 2.52], [0.01, 2.4]]);
  g('fountain_stone').geometry(new THREE.LatheGeometry(ped, 28), mat4(x, 0, z), [4, 1]);
  const top = V([[0.32, 2.4], [0.26, 3.1], [0.4, 3.3], [0.9, 3.45], [0.95, 3.6], [0.85, 3.62], [0.01, 3.5]]);
  g('fountain_stone').geometry(new THREE.LatheGeometry(top, 20), mat4(x, 0, z), [2, 1]);
  // golden sun ornament
  g('sun_gold').geometry(new THREE.SphereGeometry(0.34, 16, 12), mat4(x, 4.05, z));
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * Math.PI * 2;
    g('sun_gold').geometry(new THREE.ConeGeometry(0.07, 0.42, 5), mat4(x + Math.cos(a) * 0.5, 4.05 + Math.sin(a) * 0.5, z, 0, 0, a - Math.PI / 2));
  }
  g('fountain_stone').geometry(new THREE.CylinderGeometry(0.12, 0.2, 0.35, 8), mat4(x, 3.72, z));
  // water
  const wd = new THREE.CircleGeometry(5.52, 40); wd.rotateX(-Math.PI / 2);
  g('water').geometry(wd, mat4(x, 0.72, z), [2, 2]);
  const wd2 = new THREE.CircleGeometry(2.05, 24); wd2.rotateX(-Math.PI / 2);
  g('water').geometry(wd2, mat4(x, 2.47, z), [1, 1]);
  const wd3 = new THREE.CircleGeometry(0.86, 16); wd3.rotateX(-Math.PI / 2);
  g('water').geometry(wd3, mat4(x, 3.56, z), [0.5, 0.5]);
  // jets + curtains
  const J = 'jet';
  g(J).geometry(new THREE.CylinderGeometry(2.24, 2.6, 1.8, 28, 1, true), mat4(x, 1.62, z), [6, 1]);
  g(J).geometry(new THREE.CylinderGeometry(0.93, 1.25, 0.95, 18, 1, true), mat4(x, 3.08, z), [3, 1]);
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2 + Math.PI / 8;
    const c = Math.cos(a), s = Math.sin(a);
    const curve = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(x + c * 5.7, 0.95, z + s * 5.7), new THREE.Vector3(x + c * 4.6, 2.3, z + s * 4.6), new THREE.Vector3(x + c * 3.2, 0.72, z + s * 3.2));
    g(J).geometry(new THREE.TubeGeometry(curve, 10, 0.055, 5, false), new THREE.Matrix4(), [1, 2]);
    // spout heads
    g('brass').geometry(new THREE.SphereGeometry(0.13, 8, 6), mat4(x + c * 5.75, 0.92, z + s * 5.75));
  }
  const up = new THREE.QuadraticBezierCurve3(new THREE.Vector3(x, 4.3, z), new THREE.Vector3(x, 5.3, z), new THREE.Vector3(x, 4.5, z));
  g(J).geometry(new THREE.TubeGeometry(up, 6, 0.06, 6, false), new THREE.Matrix4(), [1, 1]);
  col.addCircle(x, z, 6.3, 0.96, { tag: 'fountain' });
  ctx.pois.push({ id: 'brunnen', name: 'Sonnenbrunnen', type: 'fountain', position: [x, 0, z], radius: 7 });
}

// ------------------------------------------------------------------------------------------
function archShape(w, h, a, spring) { // outline with an arched opening of half-width a
  const s = new THREE.Shape();
  s.moveTo(-w / 2, 0); s.lineTo(-a, 0); s.lineTo(-a, spring);
  s.absarc(0, spring, a, Math.PI, 0, true);
  s.lineTo(a, 0); s.lineTo(w / 2, 0); s.lineTo(w / 2, h); s.lineTo(-w / 2, h); s.closePath();
  return s;
}

export function buildWalls(ctx) {
  const { B, col, L } = ctx;
  const H = 9, T = 3;
  const sides = [
    { axis: 'z', fixed: -WALL, dir: -1 }, // west wall x=-WALL, runs along z
    { axis: 'z', fixed: WALL, dir: 1 },
    { axis: 'x', fixed: -WALL, dir: -1 }, // north wall z=-WALL
    { axis: 'x', fixed: WALL, dir: 1 },
  ];
  const gaps = { '-190z': [], '190z': [], '-190x': [], '190x': [] };
  for (const gt of L.gates) {
    if (gt.axis === 'x') gaps[gt.x + 'z'].push([gt.z - gt.width / 2 - 3, gt.z + gt.width / 2 + 3, gt]);
    else gaps[gt.z + 'x'].push([gt.x - gt.width / 2 - 3, gt.x + gt.width / 2 + 3, gt]);
  }
  for (const xx of [-WALL, WALL]) { const rz = riverZ(xx); gaps[xx + 'z'].push([rz - RIVER_HALF - 1.2, rz + RIVER_HALF + 1.2, { water: true, x: xx, z: rz }]); }
  const lo = -WALL - T / 2, hi = WALL + T / 2;
  for (const s of sides) {
    const key = s.fixed + s.axis;
    const gp = gaps[key].sort((a, b) => a[0] - b[0]);
    let cur = lo;
    const runs = [];
    for (const [a, b] of gp) { if (a > cur) runs.push([cur, a]); cur = Math.max(cur, b); }
    if (cur < hi) runs.push([cur, hi]);
    for (const [a, b] of runs) {
      const len = b - a, mid = (a + b) / 2;
      const cx = s.axis === 'z' ? s.fixed : mid, cz = s.axis === 'z' ? mid : s.fixed;
      const yaw = s.axis === 'z' ? Math.PI / 2 : 0;
      // build in pieces so chunks cull well
      const pieces = Math.max(1, Math.round(len / 40));
      for (let p = 0; p < pieces; p++) {
        const pa = a + (p / pieces) * len, pb = a + ((p + 1) / pieces) * len, pm = (pa + pb) / 2, pl = pb - pa;
        const px = s.axis === 'z' ? s.fixed : pm, pz = s.axis === 'z' ? pm : s.fixed;
        B.get(WALLSTONE, px, pz, 'base').box([px, H / 2, pz], [pl, H, T], yaw, 'ny');
        B.get(WALLSTONE, px, pz, 'base').box([px, 0.4, pz], [pl, 0.8, T + 0.5], yaw, 'ny py');
        // merlons
        for (let m = pa + 1.2; m < pb - 0.6; m += 2.4) {
          const mx = s.axis === 'z' ? s.fixed : m, mz = s.axis === 'z' ? m : s.fixed;
          B.get(WALLSTONE, px, pz, 'base').box([mx, H + 0.55, mz], [1.25, 1.1, T], yaw, 'ny');
        }
      }
      if (s.axis === 'z') col.addBox(cx, cz, T / 2, len / 2, 1, 0, H + 1, { tag: 'wall' });
      else col.addBox(cx, cz, len / 2, T / 2, 1, 0, H + 1, { tag: 'wall' });
    }
    // towers
    const tpos = s.axis === 'z' ? [-WALL, -95, 95, WALL] : [-95, 0, 95];
    for (const t of tpos) {
      if (gp.some(([a, b]) => t > a - 8 && t < b + 8)) continue;
      const x = s.axis === 'z' ? s.fixed : t, z = s.axis === 'z' ? t : s.fixed;
      wallTower(ctx, x, z, 4.3, 14);
    }
  }
  // gates
  for (const gt of L.gates) {
    const along = gt.axis === 'x' ? 'z' : 'x';
    const w = gt.width + 6, a = gt.width / 2, spring = 6.5, hh = 14;
    const shape = archShape(w, hh, a, spring);
    const geo = new THREE.ExtrudeGeometry(shape, { depth: T + 1.2, bevelEnabled: false, curveSegments: 16 });
    const yaw = along === 'z' ? Math.PI / 2 : 0;
    // extrusion is along local +z; centre it
    const m = new THREE.Matrix4().makeRotationY(yaw).multiply(new THREE.Matrix4().makeTranslation(0, 0, -(T + 1.2) / 2));
    m.premultiply(new THREE.Matrix4().makeTranslation(gt.x, 0, gt.z));
    B.get(WALLSTONE, gt.x, gt.z, 'base').geometry(geo, m, [1, 1]);
    // battlements on top of gate
    for (let k = -w / 2 + 0.8; k < w / 2; k += 2.2) {
      const mx = along === 'z' ? gt.x : gt.x + k, mz = along === 'z' ? gt.z + k : gt.z;
      B.get(WALLSTONE, gt.x, gt.z, 'base').box([mx, hh + 0.6, mz], [1.2, 1.2, T + 1.2], yaw, 'ny');
    }
    // flanking towers
    for (const sgn of [-1, 1]) {
      const off = (a + 3.8) * sgn;
      const x = along === 'z' ? gt.x : gt.x + off, z = along === 'z' ? gt.z + off : gt.z;
      wallTower(ctx, x, z, 3.6, 17);
    }
    // coat of arms above the arch + lanterns
    const [u0, v0, u1, v1] = ctx.atlas.rect('arms');
    const normals = along === 'z' ? [[1, 0], [-1, 0]] : [[0, 1], [0, -1]];
    for (const [nx, nz] of normals) {
      const px = gt.x + nx * ((T + 1.2) / 2 + 0.03), pz = gt.z + nz * ((T + 1.2) / 2 + 0.03);
      B.get('signs', gt.x, gt.z, 'detail').geometry(new THREE.PlaneGeometry(2.2, 2.2), mat4(px, spring + a + 1.6, pz, 0, Math.atan2(nx, nz), 0), [u1 - u0, v1 - v0], [u0, v0]);
      for (const sgn of [-1, 1]) {
        const lx = px + (along === 'z' ? 0 : sgn * (a + 0.9)) + nx * 0.4, lz = pz + (along === 'z' ? sgn * (a + 0.9) : 0) + nz * 0.4;
        ctx.lanterns.push({ p: [lx, 5.2, lz] });
        B.get('lantern_glass', gt.x, gt.z, 'detail').geometry(new THREE.CylinderGeometry(0.2, 0.14, 0.45, 6), mat4(lx, 5.2, lz));
        B.get('metal_dark', gt.x, gt.z, 'detail').geometry(new THREE.ConeGeometry(0.28, 0.25, 6), mat4(lx, 5.55, lz));
      }
    }
    // pier colliders
    for (const sgn of [-1, 1]) {
      const off = (a + 1.5) * sgn;
      const x = along === 'z' ? gt.x : gt.x + off, z = along === 'z' ? gt.z + off : gt.z;
      if (along === 'z') col.addBox(x, z, (T + 1.2) / 2, 1.5, 1, 0, 15, { tag: 'gate' });
      else col.addBox(x, z, 1.5, (T + 1.2) / 2, 1, 0, 15, { tag: 'gate' });
    }
    ctx.pois.push({ id: gt.id, name: gt.name, type: 'gate', position: [gt.x, 0, gt.z], radius: 10 });
  }
  // water gates
  for (const xx of [-WALL, WALL]) {
    const rz = riverZ(xx);
    const a = RIVER_HALF + 1.0, w = 2 * a + 2.6, hh = H - RIVER_BED;
    const geo = new THREE.ExtrudeGeometry(archShape(w, hh, a, 2.5), { depth: T, bevelEnabled: false, curveSegments: 14 });
    const m = new THREE.Matrix4().makeTranslation(xx, RIVER_BED, rz).multiply(new THREE.Matrix4().makeRotationY(Math.PI / 2)).multiply(new THREE.Matrix4().makeTranslation(0, 0, -T / 2));
    B.get(WALLSTONE, xx, rz, 'base').geometry(geo, m, [1, 1]);
    // portcullis bars
    for (let k = -a + 0.6; k < a; k += 0.9) B.get('metal_dark', xx, rz, 'base').box([xx, WATER_LEVEL + 3.2, rz + k], [0.08, 5.0, 0.08], 0, '');
  }
}

function wallTower(ctx, x, z, r, h) {
  const { B, col } = ctx;
  const g = (m) => B.get(m, x, z, 'base');
  g(WALLSTONE).geometry(new THREE.CylinderGeometry(r, r * 1.08, h, 14, 1, true), mat4(x, h / 2, z), [r * 6.28, h]);
  g(WALLSTONE).geometry(new THREE.CylinderGeometry(r + 0.4, r + 0.4, 0.6, 14, 1, false), mat4(x, h - 0.3, z), [r * 6.28, 0.6]);
  g('roof_tiles').geometry(new THREE.ConeGeometry(r + 0.9, r * 1.6, 14, 1, true), mat4(x, h + r * 0.8, z), [r * 3, 3]);
  g('brass').geometry(new THREE.SphereGeometry(0.22, 8, 6), mat4(x, h + r * 1.6 + 0.15, z));
  for (let k = 0; k < 4; k++) { const a = (k / 4) * Math.PI * 2 + 0.4; g('dark').geometry(new THREE.PlaneGeometry(0.35, 1.3), mat4(x + Math.sin(a) * (r + 0.02), h * 0.6, z + Math.cos(a) * (r + 0.02), 0, a, 0)); }
  col.addCircle(x, z, r + 0.2, h, { tag: 'tower' });
}

// ------------------------------------------------------------------------------------------
export function buildBridges(ctx) {
  const { B, col, L } = ctx;
  for (const b of L.bridges) {
    const half = b.width / 2, x0 = b.x - half, x1 = b.x + half;
    const steps = Math.ceil(b.len / 1.0);
    const hump = (z) => L.bridgeHeight(b, z);
    const apex = b.foot ? 0.25 : 0.0;
    const span = RIVER_HALF + 0.6;
    const archY = (z) => { const u = (z - b.zc) / span; return Math.abs(u) >= 1 ? -0.6 : RIVER_BED + (apex - RIVER_BED) * Math.sqrt(1 - u * u); };
    const D = B.get('cobblestone', b.x, b.zc, 'base'), S = B.get(WALLSTONE, b.x, b.zc, 'base');
    const deckMat = b.foot ? 'wood' : 'cobblestone';
    const DK = B.get(deckMat, b.x, b.zc, 'base');
    void D;
    const pw = 0.42, ph = 1.0;
    for (let k = 0; k < steps; k++) {
      const za = b.z0 + (k / steps) * b.len, zb = b.z0 + ((k + 1) / steps) * b.len;
      const ya = hump(za), yb = hump(zb);
      DK.quad([x0, ya + 0.01, za], [x0, yb + 0.01, zb], [x1, yb + 0.01, zb], [x1, ya + 0.01, za], null);
      const aa = archY(za), ab = archY(zb);
      // side walls (spandrels) + parapets
      for (const [x, s] of [[x0, -1], [x1, 1]]) {
        const xo = x + s * pw;
        if (s < 0) {
          S.quad([xo, aa, za], [xo, ab, zb], [xo, yb + ph, zb], [xo, ya + ph, za], null);
          S.quad([x, yb + 0.01, zb], [x, ya + 0.01, za], [x, ya + ph, za], [x, yb + ph, zb], null);
        } else {
          S.quad([xo, ab, zb], [xo, aa, za], [xo, ya + ph, za], [xo, yb + ph, zb], null);
          S.quad([x, ya + 0.01, za], [x, yb + 0.01, zb], [x, yb + ph, zb], [x, ya + ph, za], null);
        }
        const xa = Math.min(x, xo), xb = Math.max(x, xo);
        B.get('stone_trim', b.x, b.zc, 'base').quad([xa - 0.04, ya + ph, za], [xa - 0.04, yb + ph, zb], [xb + 0.04, yb + ph, zb], [xb + 0.04, ya + ph, za], null);
      }
      // arch underside
      S.quad([x0 - pw, aa, za], [x1 + pw, aa, za], [x1 + pw, ab, zb], [x0 - pw, ab, zb], null);
    }
    // end caps of parapets
    for (const [x, s] of [[x0, -1], [x1, 1]]) {
      const xc = x + s * pw / 2;
      for (const z of [b.z0, b.z1]) {
        B.get(WALLSTONE, b.x, b.zc, 'base').box([xc, 0.65, z], [pw + 0.2, 1.3, 0.6], 0, 'ny');
        if (!b.foot) {
          stamp(B, streetLamp(), xc, 1.3 - 0.55, z + (z === b.z0 ? 0.0 : 0.0), 0, 0.85, 'base');
          ctx.lanterns.push({ p: [xc, 1.3 - 0.55 + 4.53 * 0.85, z] });
        }
      }
      col.addSegment(xc, b.z0, xc, b.z1, pw / 2 + 0.05, 2.2, { tag: 'parapet' });
    }
    if (b.foot) {
      // love locks + small lanterns at the middle
      for (const s of [-1, 1]) ctx.lanterns.push({ p: [b.x + s * (half + 0.2), hump(b.zc) + 1.6, b.zc], opts: { radius: 0.6, glowSize: 0.8 } });
      for (const s of [-1, 1]) B.get('lantern_glass', b.x, b.zc, 'detail').geometry(new THREE.CylinderGeometry(0.13, 0.1, 0.3, 6), mat4(b.x + s * (half + 0.2), hump(b.zc) + 1.6, b.zc));
      for (let k = 0; k < 40; k++) {
        const z = b.zc + (k / 40 - 0.5) * 10, s = k % 2 ? 1 : -1;
        B.get(k % 3 ? 'brass' : 'flower_red', b.x, b.zc, 'detail').box([b.x + s * (half + 0.02), hump(z) + 0.7 + (k % 5) * 0.05, z], [0.05, 0.07, 0.05], 0);
      }
    }
    ctx.pois.push({ id: b.id, name: b.name, type: 'bridge', position: [b.x, hump(b.zc), b.zc], radius: 9 });
  }
}

// ------------------------------------------------------------------------------------------
export function buildMarket(ctx) {
  const { B, col, L, rng } = ctx;
  const m = L.plazas.find((p) => p.id === 'markt');
  const cx = (m.x0 + m.x1) / 2, cz = (m.z0 + m.z1) / 2;
  const awn = ['awning_red', 'awning_green', 'awning_blue', 'awning_ochre'];
  const produce = ['produce_red', 'produce_orange', 'produce_yellow', 'produce_green', 'produce_purple'];
  const rows = [[m.z0 + 7, 1], [m.z1 - 7, -1]];
  for (const [z, facing] of rows) {
    for (let x = m.x0 + 6; x <= m.x1 - 6; x += 8) {
      if (Math.abs(x - cx) < 5) continue;
      stall(ctx, x, z, facing, rng.pick(awn), produce, rng);
    }
  }
  // maypole
  const g = (mm) => B.get(mm, cx, cz, 'base');
  g('wood').geometry(new THREE.CylinderGeometry(0.12, 0.2, 18, 8), mat4(cx, 9, cz), [0.6, 6]);
  for (let k = 0; k < 9; k++) g(k % 2 ? 'metal_green' : 'plaster_blue').geometry(new THREE.CylinderGeometry(0.205, 0.205, 0.6, 8), mat4(cx, 2 + k * 1.6, cz));
  g('foliage').geometry(new THREE.TorusGeometry(1.1, 0.22, 6, 18), mat4(cx, 15, cz, Math.PI / 2, 0, 0));
  g('foliage').geometry(new THREE.TorusGeometry(0.8, 0.18, 6, 16), mat4(cx, 12.5, cz, Math.PI / 2, 0, 0));
  g('foliage').geometry(new THREE.ConeGeometry(0.9, 3.2, 8), mat4(cx, 19.4, cz));
  col.addCircle(cx, cz, 0.35, 18, { tag: 'prop' });
  // well basin around the pole
  g('fountain_stone').geometry(new THREE.CylinderGeometry(1.6, 1.7, 0.6, 12, 1, false), mat4(cx, 0.3, cz), [4, 0.6]);
  col.addCircle(cx, cz, 1.7, 0.6, { tag: 'prop' });
  // crates stacks
  for (let k = 0; k < 6; k++) {
    const x = m.x0 + 2 + rng.float(0, 3), z = m.z0 + 15 + k * 2.2;
    stamp(B, crate(null), x, 0, z, rng.float(-0.3, 0.3)); stamp(B, crate(null), x, 0.25, z, rng.float(-0.3, 0.3));
  }
  ctx.pois.push({ id: 'markt', name: 'Marktplatz', type: 'market', position: [cx, 0, cz], radius: 22 });
}

function stall(ctx, x, z, facing, awn, produce, rng) {
  const { B, col } = ctx;
  const w = 3.4, d = 2.0;
  const g = (m, layer = 'detail') => B.get(m, x, z, layer);
  for (const [dx, dz] of [[-w / 2, -d / 2], [w / 2, -d / 2], [-w / 2, d / 2], [w / 2, d / 2]]) {
    const h = dz * facing > 0 ? 2.3 : 2.7;
    g('wood').box([x + dx, h / 2, z + dz], [0.09, h, 0.09], 0);
  }
  g('wood').box([x, 0.85, z + facing * 0.2], [w - 0.1, 0.07, 1.3], 0);
  g('cloth_white').box([x, 0.45, z + facing * 0.84], [w - 0.1, 0.8, 0.02], 0);
  g('wood').box([x, 0.42, z + facing * 0.2], [w - 0.3, 0.05, 1.1], 0);
  const yF = 2.35, yB = 2.75, zf = z + facing * (d / 2 + 0.35), zb = z - facing * (d / 2 + 0.1);
  const A = g(awn);
  if (facing > 0) A.quad([x - w / 2 - 0.15, yF, zf], [x + w / 2 + 0.15, yF, zf], [x + w / 2 + 0.15, yB, zb], [x - w / 2 - 0.15, yB, zb], [0, 0, 2.4, 0, 2.4, 1.6, 0, 1.6]);
  else A.quad([x + w / 2 + 0.15, yF, zf], [x - w / 2 - 0.15, yF, zf], [x - w / 2 - 0.15, yB, zb], [x + w / 2 + 0.15, yB, zb], [0, 0, 2.4, 0, 2.4, 1.6, 0, 1.6]);
  const xa = facing > 0 ? x - w / 2 - 0.15 : x + w / 2 + 0.15, xb = facing > 0 ? x + w / 2 + 0.15 : x - w / 2 - 0.15;
  A.quad([xa, yF - 0.3, zf], [xb, yF - 0.3, zf], [xb, yF, zf], [xa, yF, zf], [0, 0, 2.4, 0, 2.4, 0.2, 0, 0.2]);
  for (let k = 0; k < 4; k++) stamp(B, crate(rng.pick(produce)), x - 1.2 + k * 0.8, 0.89, z + facing * 0.35, 0, 1, 'micro');
  stamp(B, crate(rng.pick(produce)), x - 1.0, 0, z + facing * 1.4, 0.2, 1, 'micro');
  col.addBox(x, z + facing * 0.2, w / 2 + 0.1, 0.8, 1, 0, 2.6, { tag: 'stall' });
}

// ------------------------------------------------------------------------------------------
export function buildPark(ctx) {
  const { B, col, L, rng } = ctx;
  const p = L.park, [cx, cz] = L.parkCenter;
  // hedges with gaps at the paths
  const gapsX = [cx], gapsZ = [cz];
  const hedgeRun = (ax, az, bx, bz, gaps, along) => {
    let cur = along === 'x' ? ax : az; const end = along === 'x' ? bx : bz;
    const cuts = gaps.map((g) => [g - 2.4, g + 2.4]).concat([[(along === 'x' ? ax : az) - 1, (along === 'x' ? ax : az) + 4.5], [end - 4.5, end + 1]]).sort((a, b) => a[0] - b[0]);
    for (const [a, b] of cuts) {
      if (a > cur + 0.5) seg(cur, a);
      cur = Math.max(cur, b);
    }
    if (cur < end - 0.5) seg(cur, end);
    function seg(a, b) {
      const m = (a + b) / 2, l = b - a;
      const x = along === 'x' ? m : ax, z = along === 'x' ? az : m;
      B.get('hedge', x, z, 'base').box([x, 0.55, z], along === 'x' ? [l, 1.1, 0.8] : [0.8, 1.1, l], 0, 'ny');
      if (along === 'x') col.addBox(x, z, l / 2, 0.4, 1, 0, 1.1, { tag: 'hedge' }); else col.addBox(x, z, 0.4, l / 2, 1, 0, 1.1, { tag: 'hedge' });
    }
  };
  hedgeRun(p.x0, p.z0 + 0.6, p.x1, p.z0 + 0.6, gapsX, 'x');
  hedgeRun(p.x0, p.z1 - 0.6, p.x1, p.z1 - 0.6, gapsX, 'x');
  hedgeRun(p.x0 + 0.6, p.z0, p.x0 + 0.6, p.z1, gapsZ, 'z');
  hedgeRun(p.x1 - 0.6, p.z0, p.x1 - 0.6, p.z1, gapsZ, 'z');
  // bandstand
  const g = (m) => B.get(m, cx, cz, 'base');
  g('fountain_stone').geometry(new THREE.CylinderGeometry(6, 6.2, 0.6, 8), mat4(cx, 0.3, cz, 0, Math.PI / 8, 0), [6, 0.6]);
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    g('metal_green').geometry(new THREE.CylinderGeometry(0.1, 0.12, 3.4, 8), mat4(cx + Math.cos(a) * 5.4, 2.3, cz + Math.sin(a) * 5.4));
    g('metal_green').geometry(new THREE.BoxGeometry(4.2, 0.08, 0.06), mat4(cx + Math.cos(a + Math.PI / 8) * 5.0, 1.4, cz + Math.sin(a + Math.PI / 8) * 5.0, 0, -a - Math.PI / 8 + Math.PI / 2, 0));
  }
  g('metal_green').geometry(new THREE.ConeGeometry(6.8, 2.6, 8, 1, false), mat4(cx, 5.3, cz, 0, Math.PI / 8, 0), [4, 2]);
  g('metal_green').geometry(new THREE.CylinderGeometry(6.8, 6.8, 0.3, 8, 1, true), mat4(cx, 3.9, cz, 0, Math.PI / 8, 0));
  g('brass').geometry(new THREE.SphereGeometry(0.3, 10, 8), mat4(cx, 6.8, cz));
  col.addCircle(cx, cz, 6.1, 0.6, { tag: 'bandstand' });
  for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2; col.addCircle(cx + Math.cos(a) * 5.4, cz + Math.sin(a) * 5.4, 0.15, 4); }
  // festoon lights from bandstand roof
  for (let k = 0; k < 16; k++) { const a = (k / 16) * Math.PI * 2; ctx.lanterns.push({ p: [cx + Math.cos(a) * 6.6, 3.7, cz + Math.sin(a) * 6.6], opts: { castLight: k % 4 === 0, glowSize: 0.35, radius: 0.5, color: '#ffd08a' } }); }
  // trees
  let placed = 0;
  for (let tries = 0; tries < 400 && placed < 34; tries++) {
    const x = rng.float(p.x0 + 4, p.x1 - 4), z = rng.float(p.z0 + 4, p.z1 - 4);
    if (Math.hypot(x - cx, z - cz) < 14) continue;
    let ok = true;
    for (let dz = -3; dz <= 3 && ok; dz += 1.5) for (let dx = -3; dx <= 3 && ok; dx += 1.5) if (L.surfaceAt(x + dx, z + dz) !== 3) ok = false; // PARK only
    if (!ok) continue;
    if (ctx.trees.some((t) => Math.hypot(t[0] - x, t[1] - z) < 7)) continue;
    ctx.trees.push([x, z]);
    stamp(B, parkTree(placed % 4), x, 0, z, rng.float(0, 6.28), rng.float(0.85, 1.2));
    col.addCircle(x, z, 0.4, 7, { tag: 'tree' });
    placed++;
  }
  // flower beds
  for (const [dx, dz] of [[-1, -1], [1, 1], [-1, 1], [1, -1]]) {
    const x = cx + dx * 22, z = cz + dz * 16;
    if (L.surfaceAt(x, z) !== 3) continue;
    const bed = new THREE.CircleGeometry(2.4, 20); bed.rotateX(-Math.PI / 2);
    B.get('soil', x, z, 'base').geometry(bed, mat4(x, 0.03, z), [4, 4]);
    B.get('stone_trim', x, z, 'base').geometry(new THREE.TorusGeometry(2.45, 0.12, 4, 24), mat4(x, 0.05, z, Math.PI / 2, 0, 0));
    for (let k = 0; k < 60; k++) {
      const a = rng.float(0, 6.28), r = Math.sqrt(rng.next()) * 2.2;
      B.get(rng.pick(['flower_red', 'flower_pink', 'flower_white', 'produce_yellow', 'produce_purple']), x, z, 'micro').geometry(FLOWER, mat4(x + Math.cos(a) * r, 0.25, z + Math.sin(a) * r, 0, 0, 0, rng.float(0.8, 1.4)));
    }
    B.get('foliage', x, z, 'detail').geometry(new THREE.IcosahedronGeometry(1.0, 1), mat4(x, 0.45, z, 0, 0, 0, 1.9, 0.35, 1.9));
  }
  // benches + lamps along paths
  for (const [a, b] of L.parkPaths) {
    const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz), ux = dx / len, uz = dz / len;
    for (let s = 6; s < len - 4; s += 12) {
      const px = a[0] + ux * s, pz = a[1] + uz * s, nx = -uz, nz = ux;
      const yaw = Math.atan2(-nx, -nz);
      stamp(B, bench(), px + nx * 2.4, 0, pz + nz * 2.4, yaw);
      col.addBox(px + nx * 2.4, pz + nz * 2.4, 0.9, 0.3, -nz, nx, 0.9, { tag: 'bench' });
      stamp(B, streetLamp(), px - nx * 2.2, 0, pz - nz * 2.2, 0, 0.9);
      ctx.lanterns.push({ p: [px - nx * 2.2, 4.53 * 0.9, pz - nz * 2.2] });
      col.addCircle(px - nx * 2.2, pz - nz * 2.2, 0.2, 4.5);
    }
  }
  ctx.pois.push({ id: 'park', name: 'Stadtpark', type: 'park', position: [cx, 0, cz], radius: 35 });
  ctx.pois.push({ id: 'musikpavillon', name: 'Musikpavillon', type: 'landmark', position: [cx, 0, cz], radius: 7 });
}
const FLOWER = new THREE.IcosahedronGeometry(0.07, 0);
export { WALLSTONE, flowerPot, bollard };
