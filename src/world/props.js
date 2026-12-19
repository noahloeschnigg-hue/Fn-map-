// Street furniture: olive planters, lamps, bollards, signs, parked cars & scooters, cafés, benches,
// alley lanterns, laundry lines, flower pots, piazza dressing.
import * as THREE from 'three';
import { SURF, INNER } from './layout.js';
import {
  stamp, oliveInPlanter, streetLamp, wallLantern, bollard, signPole, bench, trashBin, cafeTable, umbrella,
  car, CAR_COLORS, scooter, SCOOTER_COLORS, crate, flowerPot, kiosk, mat4,
} from './templates.js';

export class Furnisher {
  constructor(ctx) {
    this.ctx = ctx; this.B = ctx.B; this.L = ctx.layout; this.col = ctx.col; this.rng = ctx.rng.fork('props');
    this.occ = ctx.occ; this.atlas = ctx.atlas;
    this.keepClear = ctx.keepClear || []; // [{x,z,r}]
    this._tmp = { nx: 0, nz: 0 };
  }
  free(x, z, r) {
    if (Math.abs(x) > INNER || Math.abs(z) > INNER) return false;
    for (const k of this.keepClear) if (Math.hypot(k.x - x, k.z - z) < k.r + r) return false;
    let ok = true;
    this.col.query(x - r, z - r, x + r, z + r, (c) => { if (this.col._closest(c, x, z, this._tmp) < r) { ok = false; return false; } });
    return ok;
  }
  lamp(x, z, scale = 1, opts) {
    stamp(this.B, streetLamp(), x, 0, z, this.rng.float(0, 6.28), scale);
    this.ctx.lanterns.push({ p: [x, 4.53 * scale, z], opts });
    this.col.addCircle(x, z, 0.2, 5, { tag: 'lamp' });
  }
  olive(x, z) {
    stamp(this.B, oliveInPlanter(this.rng.int(0, 3)), x, 0, z, this.rng.float(0, 6.28), this.rng.float(0.92, 1.1));
    this.col.addCircle(x, z, 0.97, 0.98, { tag: 'planter' });
    this.col.addCircle(x, z, 0.25, 4, { tag: 'tree' });
    this.ctx.trees.push([x, z]);
  }
  scooterAt(x, z, fx, fz, color) {
    const yaw = Math.atan2(-fz, fx);
    stamp(this.B, scooter(color || this.rng.pick(SCOOTER_COLORS)), x, 0, z, yaw, 1, 'micro');
    this.col.addBox(x, z, 0.85, 0.3, fx, fz, 1.15, { tag: 'scooter' });
  }
  carAt(x, z, fx, fz) {
    const van = this.rng.chance(0.15);
    const color = van ? (this.rng.chance(0.7) ? '#e9e6df' : this.rng.pick(CAR_COLORS)) : this.rng.pick(CAR_COLORS);
    const tpl = car(color, van);
    const yaw = Math.atan2(-fz, fx);
    stamp(this.B, tpl, x, 0, z, yaw, 1, 'base');
    const [hx, hz] = tpl.anchors.size;
    this.col.addBox(x, z, hx, hz, fx, fz, van ? 2.2 : 1.6, { tag: 'car' });
    this.ctx.parkedCars.push({ position: [x, 0, z], forward: [fx, fz], van });
  }
  bollardAt(x, z) {
    stamp(this.B, bollard(), x, 0, z, 0, 1, 'micro');
    this.col.addCircle(x, z, 0.12, 0.95, { tag: 'bollard' });
  }

  run() {
    const L = this.L;
    L.streets.forEach((s, si) => {
      for (let i = 0; i < s.pts.length - 1; i++) {
        const a = s.pts[i], b = s.pts[i + 1];
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const seg = { s, a, b, len, ux: (b[0] - a[0]) / len, uz: (b[1] - a[1]) / len, i };
        seg.px = -seg.uz; seg.pz = seg.ux;
        if (s.kind === 'main') this.corso(seg);
        else if (s.kind === 'street') this.street(seg);
        else if (s.kind === 'promenade') this.promenade(seg);
        else this.alley(seg);
      }
      this.streetPlate(s, si);
    });
    this.piazza();
    this.festoons();
  }
  at(seg, t, off) { return [seg.a[0] + seg.ux * t + seg.px * off, seg.a[1] + seg.uz * t + seg.pz * off]; }
  ours(seg, x, z, surf) { return this.L.surfaceAt(x, z) === surf && this.L.streetAt(x, z) === seg.s; }

  corso(seg) {
    const { s } = seg, r = this.rng;
    const curb = s.road / 2;
    const t0 = seg.i === 0 ? ((((-29 - seg.a[0]) % 14) + 14) % 14) : 7;
    for (const side of [1, -1]) {
      // parked cars + bollards in empty bays
      for (let t = 3; t < seg.len - 3; t += 6.2) {
        const [x, z] = this.at(seg, t, side * (curb - 1.2));
        const [x1, z1] = this.at(seg, t - 3, side * (curb - 1.2)), [x2, z2] = this.at(seg, t + 3, side * (curb - 1.2));
        const [sx, sz] = this.at(seg, t, side * (curb + 1.2)), [sx1, sz1] = this.at(seg, t - 3.5, side * (curb + 1.2)), [sx2, sz2] = this.at(seg, t + 3.5, side * (curb + 1.2));
        if (Math.abs(x) > INNER - 4) continue;
        if (!this.ours(seg, x1, z1, SURF.ROAD) || !this.ours(seg, x2, z2, SURF.ROAD)) continue;
        if (!this.ours(seg, sx, sz, SURF.SIDEWALK) || !this.ours(seg, sx1, sz1, SURF.SIDEWALK) || !this.ours(seg, sx2, sz2, SURF.SIDEWALK)) continue;
        if (r.chance(0.66)) { if (this.free(x, z, 2.2)) this.carAt(x, z, seg.ux * side, seg.uz * side); }
        else for (const dt of [-2, 0, 2]) { const [bx, bz] = this.at(seg, t + dt, side * (curb + 0.4)); if (this.free(bx, bz, 0.3)) this.bollardAt(bx, bz); }
      }
      // planters with olive trees + scooters
      let k = 0;
      for (let t = t0; t < seg.len; t += 14, k++) {
        const [x, z] = this.at(seg, t, side * (curb + 1.6));
        if (!this.ours(seg, x, z, SURF.SIDEWALK) || !this.ours(seg, ...this.at(seg, t, side * (curb + 4)), SURF.SIDEWALK)) continue;
        if (!this.free(x, z, 1.3)) continue;
        this.olive(x, z);
        const hero = Math.abs(x + 29) < 1 && side === 1;
        if (hero || r.chance(0.45)) {
          const n = hero ? 3 : r.int(1, 3);
          const dir = hero ? 1 : r.sign();
          for (let j = 0; j < n; j++) {
            const [qx, qz] = this.at(seg, t - 2.4 - j * 1.9, side * (curb + 3.2 + r.float(-0.1, 0.15)));
            const a = r.float(-0.12, 0.12);
            const fx = seg.ux * dir * Math.cos(a) - seg.uz * dir * Math.sin(a), fz = seg.uz * dir * Math.cos(a) + seg.ux * dir * Math.sin(a);
            if (this.free(qx, qz, 0.55)) this.scooterAt(qx, qz, fx, fz, hero ? (j === 0 ? '#2b2b2b' : j === 1 ? '#efe8d6' : '#9fd3c0') : null);
          }
        }
      }
      // lamps
      for (let t = side > 0 ? 12.5 : 0; t < seg.len; t += 25) {
        const [x, z] = this.at(seg, t, side * (curb + 0.9));
        if (!this.ours(seg, x, z, SURF.SIDEWALK) || !this.free(x, z, 0.6)) continue;
        this.lamp(x, z);
      }
      // sign poles
      for (let t = side > 0 ? 20 : 45; t < seg.len; t += 50) {
        const [x, z] = this.at(seg, t, side * (curb + 0.55));
        if (!this.ours(seg, x, z, SURF.SIDEWALK) || !this.free(x, z, 0.5)) continue;
        stamp(this.B, signPole(this.atlas, ['noParking', 'anfang']), x, 0, z, Math.atan2(-seg.ux * side, -seg.uz * side) + Math.PI / 2 * 0, 1);
        this.col.addCircle(x, z, 0.08, 3, { tag: 'sign' });
      }
      // benches + bins near facades
      for (let t = side > 0 ? 33 : 13; t < seg.len; t += 40) {
        const [x, z] = this.at(seg, t, side * (s.width / 2 - 1.1));
        if (!this.ours(seg, x, z, SURF.SIDEWALK) || !this.free(x, z, 1.2)) continue;
        const yaw = Math.atan2(-seg.px * side, -seg.pz * side);
        stamp(this.B, bench(), x, 0, z, yaw);
        this.col.addBox(x, z, 0.9, 0.3, seg.ux, seg.uz, 0.9, { tag: 'bench' });
        const [bx, bz] = this.at(seg, t + 1.6, side * (s.width / 2 - 0.8));
        if (this.free(bx, bz, 0.35)) { stamp(this.B, trashBin(), bx, 0, bz, 0, 1, 'micro'); this.col.addCircle(bx, bz, 0.27, 1, { tag: 'bin' }); }
      }
    }
    // café zone (north side, opposite the spawn) + kiosk
    if (seg.i === 0) {
      for (let x = -46.5; x <= -26; x += 4.6) {
        for (const z of [-9.6, -12.0 + 0.0]) {
          const zz = z === -9.6 ? -9.4 : -11.4;
          if (!this.free(x, zz, 1.0)) continue;
          stamp(this.B, cafeTable(r.chance(0.5) ? 'metal_green' : 'wood'), x, 0, zz, r.float(0, 6.28), 1, 'micro');
          if (z === -9.6) stamp(this.B, umbrella(r.chance(0.5) ? 'awning_red' : 'awning_ochre'), x, 0, zz + 0.0, 0);
          this.col.addCircle(x, zz, 0.42, 0.8, { tag: 'table' });
        }
      }
      const chalk = this.atlas.rect('chalk');
      const cg = new THREE.PlaneGeometry(0.6, 1.2);
      this.B.get('signs', -36, -8, 'detail').geometry(cg, mat4(-49.5, 0.62, -7.8, -0.15, 0.3, 0), [chalk[2] - chalk[0], chalk[3] - chalk[1]], [chalk[0], chalk[1]]);
      this.B.get('signs', -36, -8, 'detail').geometry(cg, mat4(-49.5, 0.62, -8.05, 0.15, Math.PI + 0.3, 0), [chalk[2] - chalk[0], chalk[3] - chalk[1]], [chalk[0], chalk[1]]);
      if (this.free(24, -9.8, 2)) { stamp(this.B, kiosk(), 24, 0, -9.8, 0, 1, 'base'); this.col.addCircle(24, -9.8, 1.55, 3.6, { tag: 'kiosk' }); }
    }
  }

  street(seg) {
    const { s } = seg, r = this.rng;
    const curb = s.road / 2, sw = (s.width - s.road) / 2;
    for (const side of [1, -1]) {
      for (let t = side > 0 ? 6 : 17; t < seg.len - 2; t += 22) {
        const [x, z] = this.at(seg, t, side * (curb + 0.6));
        if (!this.ours(seg, x, z, SURF.SIDEWALK) || !this.free(x, z, 0.6)) continue;
        this.lamp(x, z);
      }
      if (sw >= 2.6) {
        for (let t = side > 0 ? 12 : 3; t < seg.len - 2; t += 18) {
          const [x, z] = this.at(seg, t, side * (curb + 1.35));
          if (!this.ours(seg, x, z, SURF.SIDEWALK) || !this.free(x, z, 1.2)) continue;
          this.olive(x, z);
          if (r.chance(0.35)) {
            const [qx, qz] = this.at(seg, t + 2.2, side * (curb + 1.4));
            if (this.free(qx, qz, 0.6)) this.scooterAt(qx, qz, seg.ux * r.sign(), seg.uz * r.sign());
          }
        }
      }
      // bollards guarding the corners where the street meets the Corso
      if (seg.i === 0) for (let k = 0; k < 3; k++) {
        const [x, z] = this.at(seg, 15 + k * 1.6, side * (curb + 0.35));
        if (this.ours(seg, x, z, SURF.SIDEWALK) && this.free(x, z, 0.3)) this.bollardAt(x, z);
      }
    }
  }

  promenade(seg) {
    const { s } = seg, r = this.rng;
    const half = s.width / 2;
    let riverSide = 0;
    for (const side of [1, -1]) { const [x, z] = this.at(seg, seg.len / 2, side * (half + 1.5)); if (this.L.surfaceAt(x, z) === SURF.WATER) riverSide = side; }
    if (!riverSide) riverSide = 1;
    for (let t = 2; t < seg.len; t += 8) {
      const [x, z] = this.at(seg, t, riverSide * (half - 0.6));
      const n = Math.round((seg.a[0] + seg.ux * t) / 8);
      if (n % 2 === 0) { if (this.L.surfaceAt(x, z) === SURF.PROMENADE && this.free(x, z, 0.6)) this.lamp(x, z, 0.95); }
      else if (n % 4 === 1) {
        const [bx, bz] = this.at(seg, t, riverSide * (half - 1.4));
        if (this.L.surfaceAt(bx, bz) === SURF.PROMENADE && this.free(bx, bz, 1.1)) {
          stamp(this.B, bench(), bx, 0, bz, Math.atan2(seg.px * riverSide, seg.pz * riverSide));
          this.col.addBox(bx, bz, 0.9, 0.3, seg.ux, seg.uz, 0.9, { tag: 'bench' });
        }
      } else if (r.chance(0.5) && s.width >= 9) {
        const [ox, oz] = this.at(seg, t, -riverSide * (half - 1.3));
        if (this.L.surfaceAt(ox, oz) === SURF.PROMENADE && this.free(ox, oz, 1.2)) this.olive(ox, oz);
      }
    }
  }

  alley(seg) {
    const { s } = seg, r = this.rng, L = this.L;
    const half = s.width / 2;
    const occAt = (x, z) => { const k = L.idx(x, z); return k >= 0 && this.occ[k] === 1; };
    // wall lanterns
    let side = 1;
    for (let t = 4; t < seg.len - 2; t += 14) {
      side = -side;
      const [wx, wz] = this.at(seg, t, side * half);
      const [bx, bz] = this.at(seg, t, side * (half + 1.0));
      if (L.surfaceAt(...this.at(seg, t, 0)) !== SURF.ALLEY) continue;
      if (occAt(bx, bz)) {
        const yaw = Math.atan2(-side * seg.px, -side * seg.pz);
        stamp(this.B, wallLantern(), wx, 4.2, wz, yaw, 1);
        const lx = wx - side * seg.px * 0.68, lz = wz - side * seg.pz * 0.68;
        this.ctx.lanterns.push({ p: [lx, 3.8, lz], opts: { radius: 0.8 } });
      } else {
        const [lx, lz] = this.at(seg, t, side * (half - 0.5));
        if (L.surfaceAt(lx, lz) === SURF.ALLEY && this.free(lx, lz, 0.5)) this.lamp(lx, lz, 0.9);
      }
    }
    // laundry lines
    for (let t = 10 + r.float(0, 10); t < seg.len - 6; t += r.float(18, 34)) {
      const [ax, az] = this.at(seg, t, half), [bx, bz] = this.at(seg, t, -half);
      if (!occAt(...this.at(seg, t, half + 1)) || !occAt(...this.at(seg, t, -half - 1))) continue;
      this.laundry([ax, az], [bx, bz], 7.4 + r.float(-0.4, 0.8));
    }
    // flower pots, crates, bins and parked scooters along the walls
    for (let t = 2; t < seg.len - 2; t += 3.5) {
      const sd = r.sign();
      const [x, z] = this.at(seg, t, sd * (half - 0.45));
      if (L.surfaceAt(x, z) !== SURF.ALLEY || !occAt(...this.at(seg, t, sd * (half + 0.8)))) continue;
      const roll = r.next();
      if (roll < 0.14) { if (this.free(x, z, 0.4)) { stamp(this.B, flowerPot(r.int(0, 5)), x, 0, z, r.float(0, 6), 1, 'micro'); this.col.addCircle(x, z, 0.33, 0.6, { tag: 'pot' }); } }
      else if (roll < 0.19) { if (this.free(x, z, 0.45)) { stamp(this.B, crate(null), x, 0, z, r.float(-0.4, 0.4), 1, 'micro'); stamp(this.B, crate(null), x, 0.25, z, r.float(-0.4, 0.4), 1, 'micro'); this.col.addCircle(x, z, 0.35, 0.5, { tag: 'crate' }); } }
      else if (roll < 0.22) { if (this.free(x, z, 0.4)) { stamp(this.B, trashBin(), x, 0, z, 0, 1, 'micro'); this.col.addCircle(x, z, 0.27, 1, { tag: 'bin' }); } }
      else if (roll < 0.26) {
        const [qx, qz] = this.at(seg, t, sd * (half - 0.6));
        if (this.free(qx, qz, 0.6)) this.scooterAt(qx, qz, seg.ux * r.sign(), seg.uz * r.sign());
      }
    }
  }

  laundry(a, b, y) {
    const r = this.rng, B = this.B;
    const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2;
    const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz), ux = dx / len, uz = dz / len;
    const sag = 0.35;
    const N = 6;
    const P = (s) => [a[0] + dx * s, y - sag * 4 * s * (1 - s), a[1] + dz * s];
    for (let k = 0; k < N; k++) {
      const p0 = P(k / N), p1 = P((k + 1) / N);
      const c = [(p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2, (p0[2] + p1[2]) / 2];
      B.get('metal_dark', mx, mz, 'detail').box(c, [len / N + 0.02, 0.015, 0.015], Math.atan2(-uz, ux), '');
    }
    const cloths = ['cloth_white', 'cloth_red', 'cloth_denim', 'cloth_beige', 'cloth_white', 'cloth_green', 'awning_blue', 'cloth_grey'];
    for (let s = 0.12; s < 0.9; s += r.float(0.08, 0.16)) {
      const w = r.float(0.35, 0.7), h = r.float(0.45, 0.9);
      const p = P(s), m = r.pick(cloths);
      const A = [p[0] - ux * w / 2, p[1], p[2] - uz * w / 2], Bp = [p[0] + ux * w / 2, p[1], p[2] + uz * w / 2];
      const q = (pt, dy, swing) => [pt[0] + swing * -uz, pt[1] - dy, pt[2] + swing * ux];
      const sw = r.float(-0.08, 0.08);
      const G = B.get(m, mx, mz, 'detail');
      const uv = [0, 0, w * 2, 0, w * 2, h * 2, 0, h * 2];
      G.quad(q(A, h, sw), q(Bp, h, sw), Bp, A, uv);
      G.quad(q(Bp, h, sw), q(A, h, sw), A, Bp, uv);
    }
  }

  streetPlate(s, si) {
    if (s.kind === 'promenade' || si >= 32) return;
    // first point inside the walls
    for (let i = 0; i < s.pts.length - 1; i++) {
      const a = s.pts[i], b = s.pts[i + 1];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / len, uz = (b[1] - a[1]) / len;
      for (let t = 4; t < len; t += 3) {
        const x0 = a[0] + ux * t, z0 = a[1] + uz * t;
        if (Math.abs(x0) > INNER - 6 || Math.abs(z0) > INNER - 6) continue;
        const off = s.width / 2 - 0.5;
        const x = x0 - uz * off, z = z0 + ux * off;
        if (!this.L.isOpen(x, z) || !this.free(x, z, 0.4)) continue;
        stamp(this.B, signPole(this.atlas, ['street' + si]), x, 0, z, Math.atan2(ux, uz) + Math.PI / 2, 1);
        this.col.addCircle(x, z, 0.08, 3, { tag: 'sign' });
        return;
      }
    }
  }

  piazza() {
    const L = this.L, r = this.rng, p = L.plazas.find((q) => q.id === 'piazza');
    const fx = 10, fz = -60;
    // benches around the fountain
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2 + Math.PI / 8, x = fx + Math.cos(a) * 10.6, z = fz + Math.sin(a) * 10.6;
      const yaw = Math.atan2(fx - x, fz - z);
      if (!this.free(x, z, 1)) continue;
      stamp(this.B, bench(), x, 0, z, yaw);
      this.col.addBox(x, z, 0.9, 0.3, Math.cos(yaw), -Math.sin(yaw), 0.9, { tag: 'bench' });
    }
    // lamps around the edge
    const inset = 3;
    const edges = [[[p.x0 + inset, p.z0 + inset], [p.x1 - inset, p.z0 + inset]], [[p.x1 - inset, p.z0 + inset], [p.x1 - inset, p.z1 - inset]],
      [[p.x1 - inset, p.z1 - inset], [p.x0 + inset, p.z1 - inset]], [[p.x0 + inset, p.z1 - inset], [p.x0 + inset, p.z0 + inset]]];
    for (const [a, b] of edges) {
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      for (let t = 0; t < len; t += 13) {
        const x = a[0] + (b[0] - a[0]) * t / len, z = a[1] + (b[1] - a[1]) * t / len;
        if (this.free(x, z, 0.8)) this.lamp(x, z);
      }
    }
    // olive planters in the corners
    for (const [x, z] of [[p.x0 + 6, p.z0 + 7], [p.x1 - 6, p.z0 + 7], [p.x0 + 6, p.z1 - 6], [p.x1 - 6, p.z1 - 6], [p.x0 + 6, -62], [p.x1 - 12, -62]]) if (this.free(x, z, 1.3)) this.olive(x, z);
    // Café Morgenrot on the east side
    for (let z = -78; z <= -46; z += 4.4) {
      for (const x of [p.x1 - 3.2, p.x1 - 7.0]) {
        if (!this.free(x, z, 1.0)) continue;
        stamp(this.B, cafeTable('wood'), x, 0, z, r.float(0, 6.28), 1, 'micro');
        if (x > p.x1 - 4) stamp(this.B, umbrella(r.chance(0.5) ? 'awning_red' : 'awning_green'), x, 0, z, 0);
        this.col.addCircle(x, z, 0.42, 0.8, { tag: 'table' });
      }
    }
    // bollards where the Via del Duomo opens into the piazza
    for (let x = 3.5; x <= 16.5; x += 3.25) if (this.free(x, -37.5, 0.3)) this.bollardAt(x, -37.5);
    // info sign
    if (this.free(p.x0 + 3, p.z1 - 3, 0.5)) { stamp(this.B, signPole(this.atlas, ['info']), p.x0 + 3, 0, p.z1 - 3, 0.6); this.col.addCircle(p.x0 + 3, p.z1 - 3, 0.1, 3); }
    // parked scooters near the church steps
    for (let k = 0; k < 4; k++) { const x = -14 + k * 1.15, z = -84; if (this.free(x, z, 0.55)) this.scooterAt(x, z, 0.1, 1); }
  }

  festoons() {
    // strings of bulbs across the Corso by the café
    for (const x of [-45, -31]) {
      const N = 22, y0 = 7.0, sag = 1.3, w = 12.9;
      for (let k = 0; k <= N; k++) {
        const s = k / N, z = -w + 2 * w * s, y = y0 - sag * 4 * s * (1 - s);
        if (k < N) {
          const s2 = (k + 1) / N, z2 = -w + 2 * w * s2, y2 = y0 - sag * 4 * s2 * (1 - s2);
          const len = Math.hypot(z2 - z, y2 - y);
          this.B.get('metal_dark', x, 0, 'detail').geometry(WIRE, mat4(x, (y + y2) / 2, (z + z2) / 2, Math.atan2(y2 - y, z2 - z) * -1 + 0, 0, 0, 1, 1, len));
        }
        if (k > 0 && k < N) this.ctx.lanterns.push({ p: [x, y - 0.12, z], opts: { castLight: false, glowSize: 0.32, radius: 0.4, color: '#ffcf8a', flicker: 0.02 } });
        if (k > 0 && k < N) this.B.get('bulb', x, 0, 'detail').geometry(BULB, mat4(x, y - 0.12, z));
      }
    }
  }
}
const WIRE = new THREE.BoxGeometry(0.015, 0.015, 1);
const BULB = new THREE.SphereGeometry(0.06, 6, 4);
