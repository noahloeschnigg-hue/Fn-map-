// Town plan: streets, plazas, river, bridges, park, walls + a 1 m surface raster with fast queries.
// Coordinates: x = east, z = south (three.js: -z is "north"). Ground level y = 0.
import { RNG } from './rng.js';

export const SURF = {
  NONE: 0, COUNTRY: 1, BLOCK: 2, PARK: 3, PATH: 4, SIDEWALK: 5, PLAZA: 6, PROMENADE: 7,
  ALLEY: 8, ROAD: 9, WATER: 10, BRIDGE: 11, RESERVED: 12,
};
export const SURF_NAME = ['none', 'country', 'block', 'park', 'path', 'sidewalk', 'plaza', 'promenade',
  'alley', 'road', 'water', 'bridge', 'landmark'];
const PRIO = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 3];

export const WALL = 190;         // wall centre line (square) half-size
export const WALL_T = 3;         // wall thickness
export const INNER = 186.5;      // buildings stay inside this
export const BOUND = 252;        // playable bounds half-size
export const RASTER = 262;       // raster covers [-RASTER, RASTER]
export const RIVER_HALF = 8;
export const WATER_LEVEL = -1.8;
export const RIVER_BED = -2.8;

export const riverZ = (x) => 76 + 7 * Math.sin(x / 38) + 4 * Math.sin(x / 17 + 1);
export const riverSlope = (x) => (7 / 38) * Math.cos(x / 38) + (4 / 17) * Math.cos(x / 17 + 1);
export function riverDist(x, z) { // signed: <0 north of centre line
  const s = riverSlope(x);
  return (z - riverZ(x)) / Math.sqrt(1 + s * s);
}
const corsoZ = (x) => (x <= 96 ? 0 : -(x - 96) * 24.9 / 166);
const promN = (x) => riverZ(x) - RIVER_HALF - 4.5;
const promS = (x) => riverZ(x) + RIVER_HALF + 3.5;

export function createLayout(seed = 1337) {
  const rng = new RNG(seed).fork('layout');
  const rz = riverZ;
  const streets = [];
  const add = (id, name, kind, width, road, pts, opts = {}) => {
    streets.push({ id, name, kind, width, road, pts: pts.map((p) => [p[0], p[1]]), ...opts });
  };
  const jit = (pts, a = 2) => pts.map((p, i) => (i === 0 || i === pts.length - 1) ? p : [p[0] + rng.float(-a, a), p[1] + rng.float(-a, a)]);

  // --- main + streets
  add('corso', 'Corso Aurelio', 'main', 26, 12, [[-262, 0], [96, 0], [262, corsoZ(262)]]);
  add('duomo', 'Via del Duomo', 'street', 14, 7, [[10, 0], [10, -36]]);
  add('mercato', 'Via del Mercato', 'street', 12, 6.5, [[-100, 0], [-102, -40]]);
  add('ponte', 'Via del Ponte', 'street', 13, 7, [[32, 0], [30, rz(30) - 18], [30, rz(30) + 18], [38, 140], [40, 262]]);
  add('molino', 'Mühlgasse', 'street', 11, 6.5, [[-128, 0], [-124, rz(-124) - 18], [-124, rz(-124) + 18], [-130, 150], [-138, 186]]);
  add('est', 'Ostweg', 'street', 11, 6.5, [[128, corsoZ(128)], [124, rz(124) - 18], [124, rz(124) + 18], [112, 160]]);
  // --- promenades along the river
  const pn = [], ps = [];
  for (let x = -187; x <= 187; x += 8) { pn.push([x, promN(x)]); ps.push([x, promS(x)]); }
  add('uferN', 'Uferpromenade', 'promenade', 9, 9, pn);
  add('uferS', 'Südufer', 'promenade', 7, 7, ps);
  // --- winding alleys
  const P = (x) => promN(x);
  const A = (id, name, pts) => add(id, name, 'alley', 6.5, 6.5, jit(pts));
  A('a1', 'Vicolo Stretto', [[44, -60], [70, -68], [96, -58], [120, -74], [150, -62], [168, -40], [162, -16]]);
  A('a2', 'Schattengasse', [[-24, -66], [-50, -58], [-80, -62]]);
  A('a3', 'Nordgasse', [[-102, -80], [-92, -110], [-62, -128], [-24, -144], [10, -147], [40, -150], [72, -130], [104, -142], [140, -122], [176, -132]]);
  A('a4', 'Mauergasse', [[-160, 0], [-166, -48], [-150, -92], [-160, -140], [-124, -168], [-72, -164], [-40, -176]]);
  A('a5', 'Turmgasse', [[44, -82], [62, -104], [72, -130]]);
  A('a6', 'Gerbergasse', [[-60, 0], [-66, 28], [-58, P(-58)]]);
  A('a7', 'Fischergasse', [[80, 0], [76, 30], [84, P(84)]]);
  A('a8', 'Westgasse', [[-168, 0], [-174, 34], [-166, P(-166)]]);
  A('a9', 'Ostgasse', [[160, corsoZ(160)], [166, 26], [158, P(158)]]);
  A('a10', 'Parkgasse', [[30, 118], [8, 112], [-10, 116]]);
  A('a11', 'Rosengasse', [[38, 140], [80, 150], [113, 158]]);
  A('a12', 'Laubengasse', [[118, 130], [150, 118], [178, 136]]);
  A('a13', 'Mühlbachgasse', [[-127, 112], [-160, 122], [-172, 160], [-142, 178]]);
  A('a14', 'Südgasse', [[-134, 172], [-100, 178], [-40, 182], [0, 176], [39, 180]]);
  A('a15', 'Gartengasse', [[-127, 134], [-96, 138]]);
  A('a16', 'Weinberggasse', [[40, 176], [90, 182], [150, 170], [178, 148]]);
  A('a17', 'Laternengasse', [[60, 0], [64, -30], [44, -48]]);
  A('a18', 'Bäckergasse', [[-40, 0], [-44, -30], [-24, -48]]);
  A('a19', 'Marktgasse', [[-164, -60], [-124, -60]]);
  A('a20', 'Kapellengasse', [[-4, 0], [0, 26], [-8, P(-8)]]);
  A('a21', 'Brunnengasse', [[100, corsoZ(100)], [104, -30], [120, -74]]);

  // --- open areas
  const plazas = [
    { id: 'piazza', name: 'Piazza del Sole', x0: -24, x1: 44, z0: -88, z1: -36 },
    { id: 'markt', name: 'Marktplatz', x0: -124, x1: -80, z0: -80, z1: -40 },
  ];
  const park = { id: 'park', name: 'Stadtpark', x0: -96, x1: -10, z0: 104, z1: 170 };
  const church = { x0: -1, x1: 31, z0: -138, z1: -88 }; // reserved landmark footprint
  const bridges = [
    { id: 'ponteVecchio', name: 'Ponte Vecchio', x: 30, width: 11, street: 'ponte' },
    { id: 'muehlbruecke', name: 'Mühlbrücke', x: -124, width: 10, street: 'molino' },
    { id: 'ostbruecke', name: 'Ostbrücke', x: 124, width: 10, street: 'est' },
    { id: 'steg', name: 'Liebessteg', x: -40, width: 5, street: null, foot: true },
  ];
  for (const b of bridges) {
    b.z0 = rz(b.x) - RIVER_HALF - 3; b.z1 = rz(b.x) + RIVER_HALF + 3;
    b.zc = rz(b.x); b.len = b.z1 - b.z0; b.hump = b.foot ? 0.9 : 0.7;
  }
  const gates = [
    { id: 'westtor', name: 'Westtor', x: -WALL, z: 0, axis: 'x', width: 14 },
    { id: 'osttor', name: 'Osttor', x: WALL, z: corsoZ(WALL), axis: 'x', width: 15 },
    { id: 'suedtor', name: 'Südtor', x: 38 + 2 * (WALL - 140) / 122, z: WALL, axis: 'z', width: 13 },
  ];

  const L = new Layout({ streets, plazas, park, church, bridges, gates });
  L.paint();
  return L;
}

// distance from p to segment a-b, also returns t
function segDist(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const l2 = dx * dx + dz * dz || 1e-9;
  let t = ((px - ax) * dx + (pz - az) * dz) / l2;
  const tc = Math.max(0, Math.min(1, t));
  const cx = ax + dx * tc, cz = az + dz * tc;
  return { d: Math.hypot(px - cx, pz - cz), t };
}

export class Layout {
  constructor(o) {
    Object.assign(this, o);
    this.N = RASTER * 2;
    this.surf = new Uint8Array(this.N * this.N);
    this.streetId = new Int16Array(this.N * this.N).fill(-1);
    this.riverZ = riverZ;
    this.waterLevel = WATER_LEVEL;
  }
  idx(x, z) {
    const i = Math.floor(x + RASTER), j = Math.floor(z + RASTER);
    if (i < 0 || j < 0 || i >= this.N || j >= this.N) return -1;
    return j * this.N + i;
  }
  surfaceAt(x, z) { const k = this.idx(x, z); return k < 0 ? SURF.NONE : this.surf[k]; }
  insideWalls(x, z, m = 0) { return Math.abs(x) < WALL - WALL_T / 2 - m && Math.abs(z) < WALL - WALL_T / 2 - m; }

  _set(k, code, sid = -1) {
    if (PRIO[code] >= PRIO[this.surf[k]]) { this.surf[k] = code; if (sid >= 0) this.streetId[k] = sid; }
  }
  _fillRect(x0, z0, x1, z1, code) {
    for (let z = Math.floor(z0); z < z1; z++) for (let x = Math.floor(x0); x < x1; x++) {
      const k = this.idx(x + 0.5, z + 0.5); if (k >= 0) this._set(k, code);
    }
  }

  paint() {
    const N = this.N;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const x = i - RASTER + 0.5, z = j - RASTER + 0.5;
      this.surf[j * N + i] = this.insideWalls(x, z, 1.5) ? SURF.BLOCK : SURF.COUNTRY;
    }
    // reserved church footprint (stays clear of generic buildings)
    const c = this.church;
    for (let z = c.z0; z < c.z1; z++) for (let x = c.x0; x < c.x1; x++) { const k = this.idx(x + 0.5, z + 0.5); if (k >= 0) this.surf[k] = SURF.RESERVED; }
    const p = this.park; this._fillRect(p.x0, p.z0, p.x1, p.z1, SURF.PARK);
    for (const pl of this.plazas) this._fillRect(pl.x0, pl.z0, pl.x1, pl.z1, SURF.PLAZA);
    // streets
    this.streets.forEach((s, sid) => {
      const half = s.width / 2, rhalf = s.road / 2;
      const code = s.kind === 'alley' ? SURF.ALLEY : s.kind === 'promenade' ? SURF.PROMENADE : SURF.ROAD;
      const side = s.kind === 'alley' || s.kind === 'promenade' ? code : SURF.SIDEWALK;
      const minor = s.kind === 'alley' || s.kind === 'promenade';
      for (let i = 0; i < s.pts.length - 1; i++) {
        const [ax, az] = s.pts[i], [bx, bz] = s.pts[i + 1];
        const first = i === 0, last = i === s.pts.length - 2;
        const x0 = Math.floor(Math.min(ax, bx) - half - 1), x1 = Math.ceil(Math.max(ax, bx) + half + 1);
        const z0 = Math.floor(Math.min(az, bz) - half - 1), z1 = Math.ceil(Math.max(az, bz) + half + 1);
        for (let z = z0; z < z1; z++) for (let x = x0; x < x1; x++) {
          const px = x + 0.5, pz = z + 0.5;
          const { d, t } = segDist(px, pz, ax, az, bx, bz);
          if ((first && t < 0) || (last && t > 1)) continue; // flat ends
          if (d > half) continue;
          const k = this.idx(px, pz); if (k < 0) continue;
          // minor ways (alleys, promenades) never cut through the pavement/carriageway of a street
          if (minor && (this.surf[k] === SURF.ROAD || this.surf[k] === SURF.SIDEWALK)) continue;
          this._set(k, d <= rhalf ? code : side, sid);
        }
      }
    });
    // river + bridges
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const x = i - RASTER + 0.5, z = j - RASTER + 0.5;
      if (Math.abs(riverDist(x, z)) < RIVER_HALF) this.surf[j * N + i] = SURF.WATER;
    }
    for (const b of this.bridges) {
      for (let z = Math.floor(b.z0); z < b.z1; z++) for (let x = Math.floor(b.x - b.width / 2); x < b.x + b.width / 2; x++) {
        const k = this.idx(x + 0.5, z + 0.5); if (k >= 0) this.surf[k] = SURF.BRIDGE;
      }
    }
    // park paths
    const pk = this.park, cx = (pk.x0 + pk.x1) / 2, cz = (pk.z0 + pk.z1) / 2;
    this.parkCenter = [cx, cz];
    this.parkPaths = [
      [[pk.x0, cz], [cx - 9, cz]], [[cx + 9, cz], [pk.x1, cz]],
      [[cx, pk.z0], [cx, cz - 9]], [[cx, cz + 9], [cx, pk.z1]],
      [[pk.x0 + 4, pk.z0 + 4], [cx - 7, cz - 7]], [[pk.x1 - 4, pk.z1 - 4], [cx + 7, cz + 7]],
    ];
    for (const [a, b] of this.parkPaths) this._paintSeg(a, b, 1.6, SURF.PATH);
    // ring path around the bandstand
    for (let z = cz - 12; z < cz + 12; z++) for (let x = cx - 12; x < cx + 12; x++) {
      const d = Math.hypot(x + 0.5 - cx, z + 0.5 - cz);
      if (d > 7.5 && d < 10.5) { const k = this.idx(x + 0.5, z + 0.5); if (k >= 0 && this.surf[k] === SURF.PARK) this.surf[k] = SURF.PATH; }
    }
  }
  _paintSeg(a, b, half, code) {
    const x0 = Math.floor(Math.min(a[0], b[0]) - half - 1), x1 = Math.ceil(Math.max(a[0], b[0]) + half + 1);
    const z0 = Math.floor(Math.min(a[1], b[1]) - half - 1), z1 = Math.ceil(Math.max(a[1], b[1]) + half + 1);
    for (let z = z0; z < z1; z++) for (let x = x0; x < x1; x++) {
      const { d } = segDist(x + 0.5, z + 0.5, a[0], a[1], b[0], b[1]);
      if (d <= half) { const k = this.idx(x + 0.5, z + 0.5); if (k >= 0) this._set(k, code); }
    }
  }

  bridgeAt(x, z) {
    for (const b of this.bridges) if (Math.abs(x - b.x) <= b.width / 2 && z >= b.z0 && z <= b.z1) return b;
    return null;
  }
  bridgeHeight(b, z) { const s = (z - b.z0) / b.len; return b.hump * Math.sin(Math.PI * Math.max(0, Math.min(1, s))); }
  groundHeight(x, z) {
    const b = this.bridgeAt(x, z);
    if (b) return this.bridgeHeight(b, z);
    if (Math.abs(riverDist(x, z)) < RIVER_HALF) return RIVER_BED;
    return 0;
  }
  isWater(x, z) { return !this.bridgeAt(x, z) && Math.abs(riverDist(x, z)) < RIVER_HALF; }
  /** true for open (non-building) ground */
  isOpen(x, z) { const s = this.surfaceAt(x, z); return s !== SURF.BLOCK && s !== SURF.RESERVED && s !== SURF.NONE; }
  streetAt(x, z) { const k = this.idx(x, z); return k < 0 || this.streetId[k] < 0 ? null : this.streets[this.streetId[k]]; }
}
