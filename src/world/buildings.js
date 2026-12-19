// Building placement along street frontages + backfill, and facade/roof geometry generation.
import { SURF, INNER } from './layout.js';
import { SHOP_NAMES, SHOP_KIND } from './textures.js';

const FACADES = [['plaster_cream', 4], ['plaster_ochre', 2.5], ['plaster_yellow', 2], ['plaster_salmon', 2], ['plaster_white', 2],
  ['plaster_pink', 1.2], ['plaster_green', 1], ['plaster_blue', 0.8], ['plaster', 1]];
const SHUTTERS = [['shutter_green', 3], ['shutter_brown', 2], ['shutter_blue', 1], ['shutter_cream', 1.2]];
const DOORS = ['door_wood', 'door_green', 'door_blue', 'door_wood'];
const AWNINGS = ['awning_red', 'awning_green', 'awning_blue', 'awning_ochre'];
export const ROOFS = ['roof_tiles', 'roof_tiles:#e8c4b0', 'roof_tiles:#d9b39a', 'roof_tiles:#f0d8c8'];

const KIND = {
  //            floors   width    depth  shop  balcony
  main: { f: [4, 5], w: [8, 13], d: [12, 16], shop: 0.9, bal: 0.45 },
  plaza: { f: [4, 5], w: [8, 13], d: [12, 15], shop: 0.85, bal: 0.5 },
  street: { f: [3, 5], w: [7, 12], d: [10, 14], shop: 0.55, bal: 0.35 },
  promenade: { f: [3, 4], w: [7, 11], d: [10, 13], shop: 0.4, bal: 0.4 },
  park: { f: [3, 4], w: [8, 12], d: [10, 13], shop: 0.2, bal: 0.4 },
  alley: { f: [3, 4], w: [6, 10], d: [8, 12], shop: 0.22, bal: 0.25 },
};

// ---------------------------------------------------------------------------------------------
export function buildFrontages(layout) {
  const out = [];
  const order = { main: 0, plaza: 1, street: 2, park: 3, promenade: 4, alley: 5 };
  for (const s of layout.streets) {
    for (let i = 0; i < s.pts.length - 1; i++) {
      const [ax, az] = s.pts[i], [bx, bz] = s.pts[i + 1];
      const L = Math.hypot(bx - ax, bz - az); if (L < 4) continue;
      const dx = (bx - ax) / L, dz = (bz - az) / L;
      const px = -dz, pz = dx, half = s.width / 2;
      for (const side of [1, -1]) {
        const nx = -side * px, nz = -side * pz; // towards the street
        let A = [ax + side * px * half, az + side * pz * half], Bp = [bx + side * px * half, bz + side * pz * half];
        const tx = nz, tz = -nx;
        if ((Bp[0] - A[0]) * tx + (Bp[1] - A[1]) * tz < 0) { const q = A; A = Bp; Bp = q; }
        // extend a little to close corners
        A = [A[0] - tx * 3, A[1] - tz * 3]; Bp = [Bp[0] + tx * 3, Bp[1] + tz * 3];
        out.push({ a: A, b: Bp, n: [nx, nz], kind: s.kind === 'main' ? 'main' : s.kind, street: s, prio: order[s.kind === 'main' ? 'main' : s.kind] ?? 5 });
      }
    }
  }
  const rectEdges = (r, kind, ref) => {
    const e = [
      { a: [r.x0, r.z0], b: [r.x1, r.z0], n: [0, 1] }, // north edge, building north, faces south
      { a: [r.x1, r.z1], b: [r.x0, r.z1], n: [0, -1] },
      { a: [r.x0, r.z1], b: [r.x0, r.z0], n: [1, 0] },
      { a: [r.x1, r.z0], b: [r.x1, r.z1], n: [-1, 0] },
    ];
    for (const f of e) {
      const tx = f.n[1], tz = -f.n[0];
      if ((f.b[0] - f.a[0]) * tx + (f.b[1] - f.a[1]) * tz < 0) { const q = f.a; f.a = f.b; f.b = q; }
      out.push({ ...f, kind, plaza: ref, prio: order[kind] });
    }
  };
  for (const p of layout.plazas) rectEdges(p, 'plaza', p);
  rectEdges(layout.park, 'park', layout.park);
  out.sort((a, b) => a.prio - b.prio);
  return out;
}

// ---------------------------------------------------------------------------------------------
export class BuildingGen {
  constructor(ctx) {
    this.ctx = ctx; // {layout, rng, B, colliders, occ}
    this.L = ctx.layout; this.rng = ctx.rng; this.B = ctx.B;
    this.occ = new Uint8Array(this.L.N * this.L.N);
    this.buildings = []; this.shops = [];
    const r = this.rng;
    const pool = SHOP_NAMES.map((_, i) => i).filter((i) => i !== 0 && i !== 25);
    for (let i = pool.length - 1; i > 0; i--) { const j = r.int(0, i); [pool[i], pool[j]] = [pool[j], pool[i]]; }
    this.namePool = pool;
    this.usedNames = new Set();
  }
  _nextName() {
    if (this.namePool.length) return this.namePool.shift();
    return this.rng.int(1, SHOP_NAMES.length - 1);
  }
  fits(o, t, n, w, d) {
    const L = this.L;
    const na = Math.max(1, Math.ceil(w - 1.2)), nd = Math.max(1, Math.ceil(d - 1.2));
    for (let i = 0; i <= na; i++) {
      const a = 0.6 + (i / na) * (w - 1.2);
      for (let j = 0; j <= nd; j++) {
        const b = 0.6 + (j / nd) * (d - 1.2);
        const x = o[0] + t[0] * a - n[0] * b, z = o[1] + t[1] * a - n[1] * b;
        if (Math.abs(x) > INNER || Math.abs(z) > INNER) return false;
        const k = L.idx(x, z);
        if (k < 0 || L.surf[k] !== SURF.BLOCK || this.occ[k]) return false;
      }
    }
    return true;
  }
  mark(o, t, n, w, d) {
    const L = this.L;
    const xs = [o[0], o[0] + t[0] * w, o[0] - n[0] * d, o[0] + t[0] * w - n[0] * d];
    const zs = [o[1], o[1] + t[1] * w, o[1] - n[1] * d, o[1] + t[1] * w - n[1] * d];
    const x0 = Math.floor(Math.min(...xs)), x1 = Math.ceil(Math.max(...xs)), z0 = Math.floor(Math.min(...zs)), z1 = Math.ceil(Math.max(...zs));
    for (let z = z0; z < z1; z++) for (let x = x0; x < x1; x++) {
      const px = x + 0.5 - o[0], pz = z + 0.5 - o[1];
      const a = px * t[0] + pz * t[1], b = -(px * n[0] + pz * n[1]);
      if (a >= 0 && a <= w && b >= 0 && b <= d) { const k = L.idx(x + 0.5, z + 0.5); if (k >= 0) this.occ[k] = 1; }
    }
  }

  placeAlong(fr) {
    const r = this.rng, K = KIND[fr.kind] || KIND.alley;
    const n = fr.n, t = [n[1], -n[0]];
    const L = Math.hypot(fr.b[0] - fr.a[0], fr.b[1] - fr.a[1]);
    let u = 0;
    while (u < L - 4.5) {
      let w = r.float(K.w[0], K.w[1]);
      if (u + w > L) w = L - u;
      if (w < 5) break;
      let placed = false;
      for (const wf of [1, 0.7]) {
        const ww = w * wf; if (ww < 5) continue;
        const dmax = r.float(K.d[0], K.d[1]);
        for (const d of [dmax, dmax * 0.75, 7, 5.5]) {
          const o = [fr.a[0] + t[0] * u, fr.a[1] + t[1] * u];
          if (this.fits(o, t, n, ww, d)) {
            this.add(this.makeBuilding(o, n, ww, d, fr, K));
            u += ww; placed = true; break;
          }
        }
        if (placed) break;
      }
      if (!placed) u += 1.5;
    }
  }

  makeBuilding(o, n, w, d, fr, K) {
    const r = this.rng;
    const t = [n[1], -n[0]];
    const shop = r.chance(K.shop) && w >= 6;
    const floors = r.int(K.f[0], K.f[1]);
    const gfH = shop ? 4.4 : 3.8;
    const fh = r.float(3.15, 3.5);
    const b = {
      o, n, t, w, d, floors, gfH, fh, H: gfH + (floors - 1) * fh,
      kind: fr.kind, street: fr.street?.name || fr.plaza?.name || '',
      facade: r.weighted(FACADES), shutter: r.weighted(SHUTTERS), shutters: r.chance(0.75),
      door: r.pick(DOORS), roof: r.chance(0.72) ? 'gable' : 'hip', pitch: r.float(0.55, 0.85), roofMat: r.pick(ROOFS),
      shop, balcony: r.chance(K.bal), rustic: r.chance(0.28), pediment: r.chance(0.45), pilasters: r.chance(0.5),
      awning: shop && r.chance(0.8) ? r.pick(AWNINGS) : null, hanging: shop && r.chance(0.35),
      lit: r.float(0.3, 0.6), seed: r.int(0, 1e9), backfill: false,
    };
    if (shop) {
      // reserved names for the hero café on the Corso and the café on the piazza
      const mid = [o[0] + t[0] * w / 2, o[1] + t[1] * w / 2];
      if (fr.kind === 'main' && n[1] > 0.9 && mid[0] > -48 && mid[0] < -26 && !this.usedNames.has(0)) b.nameIndex = 0;
      else if (fr.kind === 'plaza' && fr.plaza?.id === 'piazza' && n[0] < -0.9 && !this.usedNames.has(25)) b.nameIndex = 25;
      else b.nameIndex = this._nextName();
      this.usedNames.add(b.nameIndex);
      if (b.nameIndex === 0 || b.nameIndex === 25) { b.awning = 'awning_red'; b.hanging = true; }
      b.name = SHOP_NAMES[b.nameIndex];
    }
    return b;
  }

  add(b) {
    this.mark(b.o, b.t, b.n, b.w, b.d);
    this.buildings.push(b);
    const cx = b.o[0] + b.t[0] * b.w / 2 - b.n[0] * b.d / 2, cz = b.o[1] + b.t[1] * b.w / 2 - b.n[1] * b.d / 2;
    b.center = [cx, cz];
    const roofH = b.roof === 'gable' ? (b.d / 2) * b.pitch : Math.min(b.d, b.w) / 2 * b.pitch;
    this.ctx.colliders.addBox(cx, cz, b.w / 2, b.d / 2, b.t[0], b.t[1], b.H + roofH, { tag: 'building', data: b });
  }

  /** Fill leftover block cells with simple buildings (2 m grid, greedy rectangles). */
  backfill() {
    const L = this.L, r = this.rng, C = 2;
    const n = Math.floor((INNER * 2) / C);
    const free = new Uint8Array(n * n);
    const cellFree = (gx, gz) => {
      const x0 = -INNER + gx * C, z0 = -INNER + gz * C;
      for (let dz = 0; dz < C; dz++) for (let dx = 0; dx < C; dx++) {
        const k = L.idx(x0 + dx + 0.5, z0 + dz + 0.5);
        if (k < 0 || L.surf[k] !== SURF.BLOCK || this.occ[k]) return 0;
      }
      return 1;
    };
    for (let gz = 0; gz < n; gz++) for (let gx = 0; gx < n; gx++) free[gz * n + gx] = cellFree(gx, gz);
    for (let gz = 0; gz < n; gz++) for (let gx = 0; gx < n; gx++) {
      if (!free[gz * n + gx]) continue;
      let w = 1; while (gx + w < n && w < 9 && free[gz * n + gx + w]) w++;
      let h = 1;
      outer: while (gz + h < n && h < 9) { for (let k = 0; k < w; k++) if (!free[(gz + h) * n + gx + k]) break outer; h++; }
      for (let j = 0; j < h; j++) for (let k = 0; k < w; k++) free[(gz + j) * n + gx + k] = 0;
      if (w * h < 3 || w < 2 && h < 2) continue;
      const x0 = -INNER + gx * C, z0 = -INNER + gz * C, x1 = x0 + w * C, z1 = z0 + h * C;
      const floors = r.int(3, 4);
      const b = {
        o: [x0, z1], n: [0, 1], t: [1, 0], w: x1 - x0, d: z1 - z0, floors, gfH: 3.6, fh: r.float(3.1, 3.4),
        kind: 'backfill', street: '', facade: r.weighted(FACADES), shutter: r.weighted(SHUTTERS), shutters: r.chance(0.6),
        door: r.pick(DOORS), roof: 'hip', pitch: r.float(0.45, 0.65), roofMat: r.pick(ROOFS), shop: false, balcony: false,
        rustic: false, pediment: r.chance(0.3), pilasters: false, awning: null, hanging: false, lit: r.float(0.25, 0.5), seed: r.int(0, 1e9), backfill: true,
      };
      b.H = b.gfH + (floors - 1) * b.fh;
      this.add(b);
    }
  }

  // ------------------------------------------------------------------------------------------
  emitAll(atlas) {
    for (const b of this.buildings) this.emit(b, atlas);
  }

  emit(b, atlas) {
    const B = this.B, L = this.L;
    const [cx, cz] = b.center;
    const rnd = mulberry(b.seed);
    const get = (mat, layer) => B.get(mat, cx, cz, layer);
    const { o, t, n, w, d, H } = b;
    const yaw = Math.atan2(n[0], n[1]);
    const PL = (lx, y, lz) => [o[0] + t[0] * lx + n[0] * lz, y, o[1] + t[1] * lx + n[1] * lz];
    const boxL = (mat, layer, lx, y, lz, sx, sy, sz, skip) => get(mat, layer).box(PL(lx, y, lz), [sx, sy, sz], yaw, skip);
    // ---- trims
    boxL('stone_trim', 'base', w / 2, 0.25, -d / 2, w + 0.08, 0.5, d + 0.08, 'ny');
    boxL('stone_trim', 'base', w / 2, b.gfH + 0.08, -d / 2, w + 0.2, 0.22, d + 0.2, 'ny');
    boxL('stone_trim', 'base', w / 2, H - 0.18, -d / 2, w + 0.44, 0.36, d + 0.44, '');
    // ---- faces
    const faces = [
      { o: PL(0, 0, 0), n: n, len: w, front: true },
      { o: PL(w, 0, 0), n: t, len: d },
      { o: PL(w, 0, -d), n: [-n[0], -n[1]], len: w },
      { o: PL(0, 0, -d), n: [-t[0], -t[1]], len: d },
    ];
    for (const f of faces) {
      const ft = [f.n[1], -f.n[0]];
      // wall
      const a = [f.o[0], 0, f.o[2]], bq = [f.o[0] + ft[0] * f.len, 0, f.o[2] + ft[1] * f.len];
      get(b.facade, 'base').quad(a, bq, [bq[0], H, bq[2]], [a[0], H, a[2]], null);
      // exposure
      const mx = f.o[0] + ft[0] * f.len / 2 + f.n[0] * 1.6, mz = f.o[2] + ft[1] * f.len / 2 + f.n[1] * 1.6;
      const k = L.idx(mx, mz);
      const exposed = f.front && !b.backfill ? true : (k >= 0 && L.surf[k] !== SURF.BLOCK && L.surf[k] !== SURF.RESERVED) || (k >= 0 && L.surf[k] === SURF.BLOCK && !this.occ[k]);
      if (exposed && f.len >= 3.2) this.decorateFace(b, f, ft, rnd, get, atlas);
    }
    // ---- roof
    this.roof(b, get, PL, boxL, rnd);
  }

  decorateFace(b, f, ft, rnd, get, atlas) {
    const yaw = Math.atan2(f.n[0], f.n[1]);
    const P = (u, y, off) => [f.o[0] + ft[0] * u + f.n[0] * off, y, f.o[2] + ft[1] * u + f.n[1] * off];
    const box = (mat, layer, u, y, off, sx, sy, sz, skip = 'nz') => get(mat, layer).box(P(u, y, off), [sx, sy, sz], yaw, skip);
    const quad = (mat, layer, u0, u1, y0, y1, off, uv = UV1) => get(mat, layer).quad(P(u0, y0, off), P(u1, y0, off), P(u1, y1, off), P(u0, y1, off), uv);
    const len = f.len;
    const nb = Math.max(1, Math.floor(len / 2.7));
    const bw = len / nb;
    const front = !!f.front && !b.backfill;
    const winMat = () => (rnd() < b.lit ? 'window_lit' : 'window');

    // rustic ground floor cladding
    if (b.rustic && front) box('stone_trim', 'base', len / 2, b.gfH / 2, 0.03, len, b.gfH, 0.06);
    // pilasters
    if (b.pilasters && front && bw >= 3.0) {
      box('stone_trim', 'detail', 0.2, b.H / 2, 0.04, 0.4, b.H, 0.08);
      box('stone_trim', 'detail', len - 0.2, b.H / 2, 0.04, 0.4, b.H, 0.08);
    }
    // downpipe
    if (front && rnd() < 0.6) box('metal', 'micro', rnd() < 0.5 ? 0.12 : len - 0.12, b.H / 2, 0.1, 0.09, b.H, 0.09, 'py ny');

    // ---- upper floors
    const balconyFloor = b.balcony && front && b.floors >= 3 ? 1 : -1;
    const b0 = nb >= 3 ? 1 : 0, b1 = nb >= 3 ? nb - 2 : nb - 1;
    for (let k = 1; k < b.floors; k++) {
      const yb = b.gfH + (k - 1) * b.fh;
      const top = k === b.floors - 1;
      const wh = top && b.floors >= 4 ? 1.4 : 1.7;
      for (let i = 0; i < nb; i++) {
        const uc = (i + 0.5) * bw;
        const french = k === balconyFloor && i >= b0 && i <= b1;
        if (french) {
          const y0 = yb + 0.12, y1 = yb + 2.45;
          box('stone_trim', 'detail', uc, (y0 + y1) / 2 + 0.05, 0.05, 1.36, y1 - y0 + 0.2, 0.1);
          quad(winMat(), 'base', uc - 0.55, uc + 0.55, y0, y1, 0.105);
          if (b.shutters) {
            quad(b.shutter, 'detail', uc - 1.17, uc - 0.62, y0, y1, 0.03);
            quad(b.shutter, 'detail', uc + 0.62, uc + 1.17, y0, y1, 0.03, UV1F);
          }
          continue;
        }
        const yc = yb + b.fh * 0.52;
        const closed = b.shutters && rnd() < 0.12;
        box('stone_trim', 'detail', uc, yc, 0.05, 1.36, wh + 0.26, 0.1);
        box('stone_trim', 'detail', uc, yc - wh / 2 - 0.08, 0.13, 1.52, 0.1, 0.26, '');
        if (b.pediment && !top) box('stone_trim', 'detail', uc, yc + wh / 2 + 0.22, 0.1, 1.6, 0.16, 0.2, '');
        if (closed) {
          quad(b.shutter, 'base', uc - 0.55, uc, yc - wh / 2, yc + wh / 2, 0.11);
          quad(b.shutter, 'base', uc, uc + 0.55, yc - wh / 2, yc + wh / 2, 0.11, UV1F);
        } else {
          quad(winMat(), 'base', uc - 0.55, uc + 0.55, yc - wh / 2, yc + wh / 2, 0.105);
          if (b.shutters && bw >= 2.6) {
            quad(b.shutter, 'detail', uc - 1.18, uc - 0.63, yc - wh / 2, yc + wh / 2, 0.03);
            quad(b.shutter, 'detail', uc + 0.63, uc + 1.18, yc - wh / 2, yc + wh / 2, 0.03, UV1F);
          }
          // flower box
          if (front && rnd() < 0.18) {
            box('terracotta', 'micro', uc, yc - wh / 2 + 0.05, 0.32, 1.0, 0.22, 0.22, '');
            get('foliage', 'micro').box(P(uc, yc - wh / 2 + 0.24, 0.32), [0.95, 0.18, 0.2], yaw);
            get(rnd() < 0.5 ? 'flower_red' : 'flower_pink', 'micro').box(P(uc + (rnd() - 0.5) * 0.4, yc - wh / 2 + 0.33, 0.36), [0.5, 0.08, 0.12], yaw);
          }
        }
      }
    }
    // ---- balcony
    if (balconyFloor > 0) {
      const yb = b.gfH + (balconyFloor - 1) * b.fh;
      const u0 = b0 * bw + 0.2, u1 = (b1 + 1) * bw - 0.2, span = u1 - u0, um = (u0 + u1) / 2, dep = 1.05;
      box('stone_trim', 'detail', um, yb - 0.02, dep / 2, span, 0.2, dep, '');
      box('stone_trim', 'detail', u0 + 0.3, yb - 0.3, 0.3, 0.2, 0.35, 0.6, '');
      box('stone_trim', 'detail', u1 - 0.3, yb - 0.3, 0.3, 0.2, 0.35, 0.6, '');
      const rt = yb + 1.0;
      box('metal_dark', 'detail', um, rt, dep - 0.04, span, 0.05, 0.06, '');
      box('metal_dark', 'detail', um, yb + 0.14, dep - 0.04, span, 0.04, 0.04, '');
      box('metal_dark', 'detail', u0 + 0.03, rt, dep / 2, 0.05, 0.05, dep, '');
      box('metal_dark', 'detail', u1 - 0.03, rt, dep / 2, 0.05, 0.05, dep, '');
      const nbal = Math.floor(span / 0.17);
      for (let i = 0; i <= nbal; i++) box('metal_dark', 'micro', u0 + (i / nbal) * span, yb + 0.56, dep - 0.04, 0.025, 0.86, 0.025, 'py ny');
      for (let i = 1; i < 6; i++) {
        box('metal_dark', 'micro', u0 + 0.03, yb + 0.56, (i / 6) * dep, 0.025, 0.86, 0.025, 'py ny');
        box('metal_dark', 'micro', u1 - 0.03, yb + 0.56, (i / 6) * dep, 0.025, 0.86, 0.025, 'py ny');
      }
      // potted plants
      if (rnd() < 0.7) {
        box('terracotta', 'micro', u0 + 0.35, yb + 0.25, 0.5, 0.32, 0.34, 0.32, '');
        get('foliage', 'micro').box(P(u0 + 0.35, yb + 0.6, 0.5), [0.45, 0.4, 0.45], yaw);
      }
    }

    // ---- ground floor
    const doorBay = Math.floor(rnd() * nb);
    if (front && b.shop) {
      for (let i = 0; i < nb; i++) {
        const uc = (i + 0.5) * bw;
        if (i === doorBay && nb > 1) {
          box('wood_dark', 'detail', uc, 1.38, 0.04, 1.5, 2.76, 0.08);
          quad(b.door, 'base', uc - 0.6, uc + 0.6, 0, 2.5, 0.085);
          this._door(b, P(uc, 0, 1.2), f.n, true);
          continue;
        }
        const sw = Math.min(bw - 0.45, 2.5);
        box('wood_dark', 'detail', uc, 1.75, 0.05, sw + 0.24, 2.9, 0.1);
        box('stone_trim', 'detail', uc, 0.22, 0.07, sw + 0.3, 0.44, 0.14);
        quad(rnd() < 0.75 ? 'window_lit' : 'window', 'base', uc - sw / 2, uc + sw / 2, 0.46, 3.05, 0.105);
        if (nb === 1) { this._door(b, P(uc, 0, 1.2), f.n, true); }
        if (b.awning) {
          const aw = sw + 0.35, y0 = 3.45, y1 = 2.85, out = 1.45;
          const A = get(b.awning, 'detail');
          A.quad(P(uc - aw / 2, y1, out), P(uc + aw / 2, y1, out), P(uc + aw / 2, y0, 0.08), P(uc - aw / 2, y0, 0.08), [0, 0, aw / 1.5, 0, aw / 1.5, 1, 0, 1]);
          A.quad(P(uc - aw / 2, y1 - 0.28, out), P(uc + aw / 2, y1 - 0.28, out), P(uc + aw / 2, y1, out), P(uc - aw / 2, y1, out), [0, 0, aw / 1.5, 0, aw / 1.5, 0.2, 0, 0.2]);
          // side cheeks
          A.tri(P(uc + aw / 2, y1, out), P(uc + aw / 2, y1, 0.08), P(uc + aw / 2, y0, 0.08), [0, 0, 0.3, 0, 0.3, 0.3]);
          A.tri(P(uc - aw / 2, y1, 0.08), P(uc - aw / 2, y1, out), P(uc - aw / 2, y0, 0.08), [0, 0, 0.3, 0, 0.3, 0.3]);
          box('metal_dark', 'detail', uc, y1 - 0.02, out - 0.02, aw, 0.03, 0.03, '');
        }
      }
      // sign board
      if (atlas && b.nameIndex != null) {
        const sw = Math.min(len - 1.2, 4.6), sh = Math.min(0.75, sw / 4);
        const ys = b.gfH - 0.62, uc = len / 2;
        box('wood_dark', 'detail', uc, ys, 0.05, sw + 0.14, sh + 0.14, 0.1);
        const [u0, v0, u1, v1] = atlas.rect('shop' + b.nameIndex);
        quad('signs', 'detail', uc - sw / 2, uc + sw / 2, ys - sh / 2, ys + sh / 2, 0.104, [u0, v0, u1, v0, u1, v1, u0, v1]);
        if (b.hanging) {
          const hu = 0.7, hy = 3.9, hl = 1.25, hh = hl / 4 * 1.1;
          box('metal_dark', 'detail', hu, hy + hh / 2 + 0.08, 0.7, 0.04, 0.04, 1.4, '');
          const S = get('signs', 'detail');
          const o0 = 0.2, o1 = 0.2 + hl;
          S.quad(P(hu + 0.03, hy - hh / 2, o1), P(hu + 0.03, hy - hh / 2, o0), P(hu + 0.03, hy + hh / 2, o0), P(hu + 0.03, hy + hh / 2, o1), [u0, v0, u1, v0, u1, v1, u0, v1]);
          S.quad(P(hu - 0.03, hy - hh / 2, o0), P(hu - 0.03, hy - hh / 2, o1), P(hu - 0.03, hy + hh / 2, o1), P(hu - 0.03, hy + hh / 2, o0), [u0, v0, u1, v0, u1, v1, u0, v1]);
          box('wood_dark', 'detail', hu, hy, (o0 + o1) / 2, 0.05, hh + 0.08, hl + 0.08, '');
        }
      }
    } else {
      // residential ground floor
      for (let i = 0; i < nb; i++) {
        const uc = (i + 0.5) * bw;
        if (i === doorBay && (front || rnd() < 0.5)) {
          box('stone_trim', 'detail', uc, 1.45, 0.05, 1.6, 2.9, 0.1);
          quad(b.door, 'base', uc - 0.6, uc + 0.6, 0.12, 2.62, 0.105);
          box('stone_trim', 'detail', uc, 0.06, 0.35, 1.7, 0.12, 0.7, '');
          if (front) this._door(b, P(uc, 0, 1.2), f.n, false);
          continue;
        }
        const yc = 2.0, wh = 1.45;
        box('stone_trim', 'detail', uc, yc, 0.05, 1.3, wh + 0.24, 0.1);
        box('stone_trim', 'detail', uc, yc - wh / 2 - 0.08, 0.12, 1.46, 0.1, 0.24, '');
        quad(winMat(), 'base', uc - 0.52, uc + 0.52, yc - wh / 2, yc + wh / 2, 0.105);
        // window bars
        for (let k = 0; k < 4; k++) box('metal_dark', 'micro', uc - 0.39 + k * 0.26, yc, 0.14, 0.025, wh, 0.025, 'py ny');
      }
    }
  }

  _door(b, p, n, shop) {
    this.shops.push({ building: b, position: [p[0], 0, p[2]], normal: [n[0], n[1]], shop, name: shop ? b.name : null, nameIndex: shop ? b.nameIndex : null, street: b.street });
  }

  roof(b, get, PL, boxL, rnd) {
    const { w, d, H, pitch } = b;
    const R = get(b.roofMat, 'base'), U = get('wood_dark', 'base');
    const ov = 0.45, tp = pitch, Hl = H - ov * tp;
    const uvq = (len, slope) => [0, 0, len / 2, 0, len / 2, slope / 2, 0, slope / 2];
    const slopeLen = (dh, dz) => Math.hypot(dh, dz);
    if (b.roof === 'gable') {
      const r = (d / 2) * tp, ridge = H + r;
      const xa = -0.25, xb = w + 0.25;
      const sl = slopeLen(r + ov * tp, d / 2 + ov);
      const f = [PL(xa, Hl, ov), PL(xb, Hl, ov), PL(xb, ridge, -d / 2), PL(xa, ridge, -d / 2)];
      const bk = [PL(xb, Hl, -d - ov), PL(xa, Hl, -d - ov), PL(xa, ridge, -d / 2), PL(xb, ridge, -d / 2)];
      R.quad(...f, uvq(w + 0.5, sl)); R.quad(...bk, uvq(w + 0.5, sl));
      U.quad(f[1], f[0], f[3], f[2], null); U.quad(bk[1], bk[0], bk[3], bk[2], null);
      const F = get(b.facade, 'base');
      F.tri(PL(0, H, -d), PL(0, H, 0), PL(0, ridge, -d / 2), null);
      F.tri(PL(w, H, 0), PL(w, H, -d), PL(w, ridge, -d / 2), null);
      // ridge cap
      boxL('terracotta', 'base', w / 2, ridge + 0.02, -d / 2, w + 0.5, 0.16, 0.3);
      // chimneys
      const nc = rnd() < 0.3 ? 2 : 1;
      for (let i = 0; i < nc; i++) {
        const cx = 1.2 + rnd() * (w - 2.4), cz = -d / 2 + (rnd() - 0.5) * d * 0.4;
        const top = ridge + 0.6 + rnd() * 0.6;
        boxL(b.facade, 'base', cx, (H + top) / 2, cz, 0.6, top - H, 0.7);
        boxL('stone_trim', 'base', cx, top + 0.06, cz, 0.78, 0.12, 0.88);
        boxL('terracotta', 'detail', cx, top + 0.25, cz, 0.3, 0.26, 0.3);
      }
      // dormer-ish skylight
      if (rnd() < 0.3 && w > 7) {
        const sx = w / 2 + (rnd() - 0.5) * 2, s0 = 0.45, s1 = 0.75;
        const p = (s) => [-d / 2 * s, H + r * s + 0.04];
        const [z0, y0] = p(s0), [z1, y1] = p(s1);
        get('window', 'detail').quad(PL(sx - 0.45, y0, z0), PL(sx + 0.45, y0, z0), PL(sx + 0.45, y1, z1), PL(sx - 0.45, y1, z1), UV1);
      }
    } else {
      const r = (Math.min(d, w) / 2) * tp, ridge = H + r;
      const hx = Math.min(d / 2, w / 2);
      const sl = slopeLen(r + ov * tp, d / 2 + ov);
      const A = PL(-ov, Hl, ov), Bq = PL(w + ov, Hl, ov), C = PL(w + ov, Hl, -d - ov), D = PL(-ov, Hl, -d - ov);
      const rl = PL(hx, ridge, -d / 2), rr = PL(w - hx, ridge, -d / 2);
      if (w >= d) {
        R.quad(A, Bq, rr, rl, uvq(w, sl)); R.quad(C, D, rl, rr, uvq(w, sl));
        R.tri(D, A, rl, null); R.tri(Bq, C, rr, null);
        U.quad(Bq, A, rl, rr, null); U.quad(D, C, rr, rl, null);
      } else {
        const fl = PL(w / 2, ridge, -w / 2), bl = PL(w / 2, ridge, -d + w / 2);
        R.tri(A, Bq, fl, null); R.tri(C, D, bl, null);
        R.quad(D, A, fl, bl, null); R.quad(Bq, C, bl, fl, null);
      }
      if (rnd() < 0.7) {
        const cx = 1 + rnd() * (w - 2), cz = -d / 2 + (rnd() - 0.5) * d * 0.3;
        const top = ridge + 0.5;
        boxL(b.facade, 'base', cx, (H + top) / 2, cz, 0.6, top - H, 0.7);
        boxL('stone_trim', 'base', cx, top + 0.06, cz, 0.78, 0.12, 0.88);
      }
    }
  }
}

export const UV1 = [0, 0, 1, 0, 1, 1, 0, 1];
export const UV1F = [1, 0, 0, 0, 0, 1, 1, 1];

function mulberry(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export { SHOP_KIND };
