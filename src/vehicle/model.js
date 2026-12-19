// Procedural vintage scooter model (no brand). Local space: +Z forward, +X = left, y up, ground at y = 0.
// Hierarchy:
//   root (world position + yaw)
//     chassis (lean around the contact line, pitch)
//       rearWheel (spin)
//       body (suspension bob)  – frame, cowls, leg shield, seat, racks, exhaust, stand, lights
//         seat (Object3D anchor for the rider: pelvis/seat surface, +Z forward)
//         steerTilt (tilted steering axis) -> steerYaw (steer angle) -> handlebar, headlight, fender, fork, frontWheelMount -> frontWheel (spin)
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { PartBuilder, surface, lathe, tube, extrude, smoothShape, mat, V3 } from './geom.js';

export const DIM = {
  wheelRadius: 0.215,
  frontHub: new THREE.Vector3(0, 0.215, 0.64),
  rearHub: new THREE.Vector3(0, 0.215, -0.56),
  wheelbase: 1.2,
  steerPoint: new THREE.Vector3(0, 1.0, 0.45),
  steerTilt: -0.2372,
  seat: new THREE.Vector3(0, 0.8, -0.22),
  headlight: new THREE.Vector3(0, 1.18, 0.53),
  taillight: new THREE.Vector3(0, 0.6, -1.0),
  length: 1.85,
  width: 0.7,
};

const PI = Math.PI;
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const spow = (x, p) => Math.sign(x) * Math.pow(Math.abs(x), p);

// ---------------------------------------------------------------------------------------------
// Surface functions (all in chassis space)
// ---------------------------------------------------------------------------------------------
/** Side cowl (s = +1 left glovebox, -1 right engine cowl). u: rear(0)->front(1), v: bottom(0)->top(1). */
function cowlFn(s, scale = 1) {
  const c = { x: s * 0.085, y: 0.47, z: -0.5 };
  return (u, v, t) => {
    const lon = (u - 0.5) * PI;                 // -90° rear .. +90° front
    const lat = (v - 0.5) * PI;
    const cl = spow(Math.cos(lat), 0.75), sl = Math.sin(lat);
    const co = spow(Math.cos(lon), 0.8), so = Math.sin(lon);
    const rz = (so < 0 ? 0.43 : 0.3) * scale;   // teardrop: long tail, round nose
    const rx = (0.235 - 0.03 * Math.max(0, -so)) * scale;
    let ry = (sl < 0 ? 0.15 : 0.215) * scale;
    let y = c.y + ry * spow(sl, 0.9) - 0.04 * Math.max(0, -so) * (sl > 0 ? 1 : 0);
    t.set(c.x + s * rx * cl * co, y, c.z + rz * cl * so + 0.03 * sl);
  };
}

/** Leg shield. u: right(-1)..left(1), v: bottom(0)..top(1). */
function legShieldFn(offset = 0) {
  return (u, v, t) => {
    const top = sstep(0.5, 1, v);
    const w = 0.31 * (1 - 0.68 * top) * (0.9 + 0.1 * sstep(0, 0.12, v));
    const x = u * w;
    const y = 0.235 + v * 0.75;
    const bulge = (0.075 - 0.03 * top) * (1 - u * u);
    const z = 0.42 - 0.04 * v + bulge + 0.02 * Math.sin(v * PI) + offset;
    t.set(x, y, z);
  };
}

/** Front fender around the front hub. s: right(0)..left(1), p: 0..1 along the arc. */
function fenderFn(hub, scale = 1) {
  return (s, p, t) => {
    const phi = -0.55 + p * 2.35;             // from top-rear to front-low
    const a = (s - 0.5) * PI * 0.94;
    const w = (0.1 + 0.018 * p) * scale;
    const R = (0.255 + 0.05 * Math.cos(a)) * scale + 0.015 * Math.sin(p * PI);
    const x = w * Math.sin(a);
    t.set(hub.x + x, hub.y + R * Math.cos(phi), hub.z + R * Math.sin(phi));
  };
}

// ---------------------------------------------------------------------------------------------
function wheelGeometries() {
  const R = DIM.wheelRadius;
  const tyre = lathe([
    [0.132, -0.044], [0.15, -0.05], [0.178, -0.052], [0.2, -0.047], [0.211, -0.033], [R, -0.012], [R + 0.001, 0],
    [R, 0.012], [0.211, 0.033], [0.2, 0.047], [0.178, 0.052], [0.15, 0.05], [0.132, 0.044],
  ], 40);
  const rim = lathe([
    [0.001, -0.06], [0.028, -0.06], [0.04, -0.036], [0.105, -0.03], [0.128, -0.043], [0.14, -0.046], [0.142, 0],
    [0.14, 0.046], [0.128, 0.043], [0.105, 0.03], [0.04, 0.036], [0.028, 0.06], [0.001, 0.06],
  ], 28);
  const drum = lathe([[0.001, -0.075], [0.07, -0.075], [0.085, -0.06], [0.088, -0.03], [0.06, -0.03], [0.001, -0.03]], 20);
  const nut = new THREE.CylinderGeometry(0.018, 0.018, 0.14, 6);
  const bolts = [];
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * PI * 2;
    const b = new THREE.CylinderGeometry(0.008, 0.008, 0.012, 6);
    b.translate(Math.cos(a) * 0.072, 0.038, Math.sin(a) * 0.072);
    bolts.push(b);
  }
  return { tyre, rim, drum, nut, bolts };
}

/** One wheel (axle along X). rimKey = material key of the rim. */
function buildWheel(name, rimKey, resolve) {
  const g = wheelGeometries();
  const B = new PartBuilder();
  const toX = mat([0, 0, 0], [0, 0, PI / 2]);
  B.add('tire', g.tyre, toX);
  B.add('rim', g.rim, toX);
  B.add('metal', g.drum, toX);
  B.add('chrome', g.nut, toX);
  for (const b of g.bolts) B.add('chrome', b, toX);
  const grp = B.build(name, resolve);
  return grp;
}

// ---------------------------------------------------------------------------------------------
/**
 * Builds the scooter. `resolveMat(key)` returns a material for keys:
 * paint, stripe, chrome, metal, metal_dark, tire, rim, rubber, plastic, seat_top, seat_band, cloth_bag, wood,
 * glass, headlight, taillight, brass, engine.
 */
export function buildScooter(resolveMat) {
  const root = new THREE.Group(); root.name = 'scooter';
  const chassis = new THREE.Group(); chassis.name = 'chassis'; root.add(chassis);
  const body = new THREE.Group(); body.name = 'body'; chassis.add(body);
  const parts = {};      // slot -> {id: Group}
  const H = DIM.frontHub;

  // ---------------- body ----------------
  const B = new PartBuilder();

  // main frame / tunnel (side profile extruded across X)
  const prof = smoothShape([
    [0.38, 0.29], [0.2, 0.3], [0.06, 0.32], [-0.03, 0.44], [-0.07, 0.62], [-0.2, 0.69], [-0.5, 0.7], [-0.78, 0.69],
    [-0.95, 0.63], [-0.99, 0.55], [-0.93, 0.49], [-0.62, 0.49], [-0.36, 0.45], [-0.18, 0.3], [0.0, 0.215], [0.38, 0.215],
  ], 72);
  const frame = extrude(prof, 0.22, 0.05, 2, 4);
  B.add('paint', frame, mat([0, 0, 0], [0, -PI / 2, 0]));

  // floorboard + runners + chrome edge rails
  B.add('paint', new RoundedBoxGeometry(0.38, 0.05, 0.46, 3, 0.02), mat([0, 0.255, 0.19]));
  for (let i = 0; i < 6; i++) {
    const x = -0.16 + i * 0.064;
    if (Math.abs(x) < 0.05) continue;
    B.add('rubber', new RoundedBoxGeometry(0.022, 0.014, 0.4, 2, 0.006), mat([x, 0.284, 0.19]));
  }
  for (const s of [-1, 1]) {
    B.add('chrome', tube([[s * 0.19, 0.27, -0.04], [s * 0.192, 0.272, 0.18], [s * 0.19, 0.27, 0.41]], 0.008, 12, 6));
    // black/white side runner stripe (floor sides, like the reference)
    B.add('stripe', new RoundedBoxGeometry(0.012, 0.03, 0.44, 2, 0.005), mat([s * 0.188, 0.24, 0.19]));
  }

  // side cowls with stripes, chrome moulding, badges, vents
  for (const s of [-1, 1]) {
    const fn = cowlFn(s);
    B.add('paint', surface(fn, { nu: 30, nv: 20, flip: s > 0 }));
    // twin black side stripes
    B.add('stripe', surface(fn, { nu: 22, nv: 2, u0: 0.2, u1: 0.86, v0: 0.4, v1: 0.455, offset: 0.0035, flip: s > 0 }));
    B.add('stripe', surface(fn, { nu: 22, nv: 2, u0: 0.24, u1: 0.84, v0: 0.48, v1: 0.5, offset: 0.0035, flip: s > 0 }));
    // chrome moulding along the lower edge
    const pts = []; const t = new THREE.Vector3();
    for (let i = 0; i <= 16; i++) { fn(0.12 + 0.8 * (i / 16), 0.2, t); pts.push(t.clone().add(V3(s * 0.004, 0, 0))); }
    B.add('chrome', tube(pts, 0.006, 32, 6));
    // cowl latch / badge
    fn(0.78, 0.62, t);
    B.add('chrome', new THREE.CapsuleGeometry(0.008, 0.05, 3, 8), mat([t.x + s * 0.004, t.y, t.z], [PI / 2, 0, 0]));
    if (s < 0) {
      // engine cooling louvres on the right cowl
      for (let k = 0; k < 4; k++) {
        fn(0.3, 0.56 + k * 0.035, t);
        B.add('plastic', new RoundedBoxGeometry(0.014, 0.012, 0.12, 2, 0.005), mat([t.x + 0.002, t.y, t.z]));
      }
    }
  }

  // leg shield (thin closed shell) + chrome edge beading + horn grille
  const ls = legShieldFn();
  B.add('paint', surface(ls, { nu: 24, nv: 22, u0: -1, u1: 1, thickness: 0.014 }));
  {
    const pts = []; const t = new THREE.Vector3();
    for (let i = 0; i <= 14; i++) { ls(-1, 0.02 + 0.98 * (i / 14), t); pts.push(t.clone()); }
    for (let i = 1; i <= 10; i++) { ls(-1 + 2 * (i / 10), 1, t); pts.push(t.clone()); }
    for (let i = 13; i >= 0; i--) { ls(1, 0.02 + 0.98 * (i / 14), t); pts.push(t.clone()); }
    B.add('chrome', tube(pts, 0.007, 90, 6));
    // black kick strip at the bottom of the leg shield (stripe like the reference photo)
    B.add('stripe', surface(ls, { nu: 18, nv: 2, u0: -0.96, u1: 0.96, v0: 0.04, v1: 0.075, offset: 0.004 }));
    B.add('stripe', surface(ls, { nu: 18, nv: 2, u0: -0.94, u1: 0.94, v0: 0.1, v1: 0.115, offset: 0.004 }));
    // horn grille sits on the steering column cover (front, centre)
    const hy = 0.8, hz = 0.45 + ((1.0 - hy) / 0.785) * 0.19 + 0.03;
    const horn = lathe([[0.001, 0.02], [0.05, 0.02], [0.062, 0.008], [0.064, 0]], 24);
    B.add('chrome', horn, mat([0, hy, hz - 0.004], [PI / 2 - 0.24, 0, 0]));
    for (let k = -2; k <= 2; k++) B.add('plastic', new RoundedBoxGeometry(0.08 - Math.abs(k) * 0.012, 0.008, 0.006, 1, 0.002), mat([0, hy + k * 0.017, hz + 0.018 - k * 0.004], [-0.24, 0, 0]));
    // central emblem (abstract sun, no brand)
    ls(0, 0.88, t);
    B.add('brass', new THREE.CylinderGeometry(0.022, 0.022, 0.006, 16), mat([0, t.y, t.z + 0.002], [PI / 2, 0, 0]));
  }
  // headset neck between leg shield top and the steering head
  B.add('paint', new THREE.CylinderGeometry(0.058, 0.07, 0.12, 18), mat([0, 0.96, 0.455], [DIM.steerTilt, 0, 0]));

  // engine block + rear hub cover (right side, under the cowl)
  B.add('engine', new RoundedBoxGeometry(0.14, 0.15, 0.3, 3, 0.03), mat([-0.09, 0.3, -0.42]));
  B.add('engine', new THREE.CylinderGeometry(0.09, 0.09, 0.06, 20), mat([-0.075, DIM.rearHub.y, DIM.rearHub.z], [0, 0, PI / 2]));
  B.add('metal_dark', new THREE.CylinderGeometry(0.03, 0.03, 0.14, 10), mat([-0.13, 0.33, -0.25], [0.3, 0, 0]));
  // kick-start lever + rear brake pedal
  B.add('chrome', tube([[-0.16, 0.36, -0.3], [-0.2, 0.36, -0.2], [-0.21, 0.34, -0.06]], 0.008, 10, 6));
  B.add('rubber', new RoundedBoxGeometry(0.04, 0.02, 0.06, 2, 0.006), mat([-0.21, 0.34, -0.04]));
  B.add('chrome', tube([[-0.18, 0.26, 0.0], [-0.2, 0.3, 0.12], [-0.2, 0.31, 0.2]], 0.007, 10, 6));

  // tail light + bezel + plate holder
  {
    const T = DIM.taillight;
    B.add('chrome', lathe([[0.001, 0.0], [0.05, 0.0], [0.058, 0.012], [0.052, 0.022]], 20), mat([T.x, T.y, T.z + 0.03], [-PI / 2, 0, 0]));
    B.add('plate', new RoundedBoxGeometry(0.2, 0.11, 0.008, 2, 0.004), mat([0, 0.44, -0.968], [0.25, 0, 0]));
    B.add('plastic', new RoundedBoxGeometry(0.21, 0.12, 0.006, 2, 0.003), mat([0, 0.44, -0.963], [0.25, 0, 0]));
    B.add('chrome', tube([[0, 0.5, -0.955], [0, 0.535, -0.975]], 0.012, 2, 8));
  }

  // rear carrier + spare wheel (the "spare tyre bump" behind the seat)
  B.add('chrome', tube([[-0.11, 0.72, -0.62], [-0.12, 0.79, -0.72], [-0.12, 0.8, -0.9], [0, 0.8, -0.96], [0.12, 0.8, -0.9], [0.12, 0.79, -0.72], [0.11, 0.72, -0.62]], 0.009, 40, 6));
  for (const z of [-0.78, -0.86]) B.add('chrome', tube([[-0.12, 0.8, z], [0.12, 0.8, z]], 0.006, 4, 6));
  {
    const g = wheelGeometries();
    const m = mat([0, 0.98, -0.82], [PI / 2, 0, 0], [0.86, 0.86, 0.86]);
    B.add('tire', g.tyre, m);
    const cover = lathe([[0.001, 0.075], [0.08, 0.07], [0.14, 0.055], [0.175, 0.03], [0.185, 0.0], [0.18, -0.03]], 28);
    B.add('paint', cover, m);
    B.add('chrome', new THREE.TorusGeometry(0.155, 0.006, 6, 32), mat([0, 0.98, -0.82 + 0.05], [0, 0, 0]));
    B.add('chrome', new THREE.CylinderGeometry(0.03, 0.035, 0.02, 16), mat([0, 0.98, -0.82 + 0.07], [PI / 2, 0, 0]));
    B.add('metal_dark', tube([[0, 0.8, -0.82], [0, 0.84, -0.82]], 0.012, 2, 6));
  }

  const bodyMeshes = B.build('body', resolveMat, { noShadow: ['stripe', 'plate'] });
  body.add(bodyMeshes);

  // ---------------- seat options ----------------
  const seatProfile = (sport) => smoothShape(sport ? [
    [0.02, 0.73], [0.0, 0.79], [-0.12, 0.815], [-0.3, 0.81], [-0.46, 0.83], [-0.54, 0.9], [-0.62, 0.9], [-0.68, 0.8], [-0.66, 0.73],
  ] : [
    [0.02, 0.73], [0.0, 0.785], [-0.13, 0.825], [-0.3, 0.818], [-0.5, 0.84], [-0.64, 0.83], [-0.69, 0.78], [-0.67, 0.73],
  ], 56);
  const seatGroup = (id) => {
    const S = new PartBuilder();
    const sport = id === 'sport';
    S.add('seat_top', extrude(seatProfile(sport), 0.27, 0.045, 2, 4), mat([0, 0, 0], [0, -PI / 2, 0]));
    // two-tone band / piping
    S.add('seat_band', extrude(smoothShape([[0.03, 0.705], [0.02, 0.75], [-0.68, 0.75], [-0.69, 0.705]], 24), 0.285, 0.012, 1, 2), mat([0, 0, 0], [0, -PI / 2, 0]));
    S.add('chrome', tube([[-0.13, 0.72, -0.66], [0, 0.725, -0.7], [0.13, 0.72, -0.66]], 0.01, 12, 6)); // grab handle
    const g = S.build('seat_' + id, (k) => resolveMat(k, id));
    return g;
  };
  parts.seat = {};
  for (const id of ['classic', 'sport', 'tan']) { const g = seatGroup(id); g.visible = id === 'classic'; body.add(g); parts.seat[id] = g; }

  // ---------------- front rack options (behind the leg shield, like the reference photo) ----------------
  parts.rack = {};
  {
    const rackTubes = (S) => {
      S.add('chrome', tube([[-0.14, 0.52, 0.4], [-0.15, 0.6, 0.32], [-0.15, 0.78, 0.31], [0, 0.8, 0.3], [0.15, 0.78, 0.31], [0.15, 0.6, 0.32], [0.14, 0.52, 0.4]], 0.008, 48, 6));
      S.add('chrome', tube([[-0.15, 0.6, 0.32], [0.15, 0.6, 0.32]], 0.007, 4, 6));
    };
    // bag
    let S = new PartBuilder();
    rackTubes(S);
    const bag = new THREE.CapsuleGeometry(0.085, 0.24, 6, 14);
    S.add('cloth_bag', bag, mat([0, 0.7, 0.25], [0, 0, PI / 2], [1, 1, 0.82]));
    for (const x of [-0.07, 0.07]) S.add('plastic', new THREE.TorusGeometry(0.088, 0.008, 6, 20), mat([x, 0.7, 0.25], [0, PI / 2, 0], [1, 1, 0.84]));
    S.add('plastic', tube([[-0.1, 0.78, 0.25], [0, 0.84, 0.25], [0.1, 0.78, 0.25]], 0.008, 12, 6)); // handle
    S.add('chrome', new RoundedBoxGeometry(0.03, 0.02, 0.01, 1, 0.003), mat([0.13, 0.72, 0.19]));
    let g = S.build('rack_bag', resolveMat); body.add(g); parts.rack.bag = g;
    // crate
    S = new PartBuilder();
    rackTubes(S);
    for (const y of [0.63, 0.7, 0.77]) for (const z of [0.19, 0.33]) S.add('wood', new RoundedBoxGeometry(0.3, 0.05, 0.014, 1, 0.004), mat([0, y, z]));
    for (const y of [0.63, 0.7, 0.77]) for (const x of [-0.15, 0.15]) S.add('wood', new RoundedBoxGeometry(0.014, 0.05, 0.14, 1, 0.004), mat([x, y, 0.26]));
    S.add('wood', new RoundedBoxGeometry(0.3, 0.012, 0.14, 1, 0.004), mat([0, 0.6, 0.26]));
    S.add('produce', new THREE.SphereGeometry(0.035, 8, 6), mat([-0.07, 0.8, 0.24]));
    S.add('produce', new THREE.SphereGeometry(0.035, 8, 6), mat([0.02, 0.8, 0.28]));
    S.add('bread', new THREE.CapsuleGeometry(0.03, 0.18, 4, 8), mat([0.06, 0.82, 0.22], [0.3, 0, 1.3]));
    g = S.build('rack_crate', resolveMat); g.visible = false; body.add(g); parts.rack.crate = g;
    parts.rack.none = new THREE.Group(); body.add(parts.rack.none);
  }

  // ---------------- exhaust options ----------------
  parts.exhaust = {};
  const exhaustTip = new THREE.Object3D(); exhaustTip.name = 'exhaustTip'; body.add(exhaustTip);
  const tips = {};
  {
    let S = new PartBuilder();
    S.add('metal_dark', tube([[-0.06, 0.24, -0.27], [-0.13, 0.19, -0.38], [-0.17, 0.2, -0.55]], 0.02, 16, 8));
    S.add('chrome', lathe([[0.02, -0.16], [0.05, -0.15], [0.062, -0.1], [0.062, 0.1], [0.05, 0.15], [0.022, 0.16]], 18), mat([-0.18, 0.24, -0.7], [PI / 2, 0, 0]));
    S.add('metal_dark', new THREE.CylinderGeometry(0.016, 0.016, 0.06, 10), mat([-0.18, 0.24, -0.88], [PI / 2, 0, 0]));
    let g = S.build('exhaust_standard', resolveMat); body.add(g); parts.exhaust.standard = g; tips.standard = V3(-0.18, 0.24, -0.92);
    S = new PartBuilder();
    S.add('metal_dark', tube([[-0.06, 0.24, -0.27], [-0.14, 0.18, -0.4], [-0.19, 0.2, -0.58]], 0.022, 16, 8));
    S.add('metal_dark', lathe([[0.022, -0.2], [0.045, -0.15], [0.058, 0.0], [0.05, 0.14], [0.03, 0.2]], 18), mat([-0.19, 0.25, -0.76], [PI / 2, 0, 0]));
    S.add('chrome', new THREE.CylinderGeometry(0.024, 0.02, 0.12, 12, 1, true), mat([-0.19, 0.27, -0.98], [PI / 2 - 0.15, 0, 0]));
    g = S.build('exhaust_sport', resolveMat); g.visible = false; body.add(g); parts.exhaust.sport = g; tips.sport = V3(-0.19, 0.28, -1.04);
    S = new PartBuilder();
    S.add('chrome', tube([[-0.06, 0.24, -0.27], [-0.16, 0.16, -0.35], [-0.21, 0.17, -0.5]], 0.022, 16, 8));
    S.add('chrome', lathe([[0.022, -0.26], [0.05, -0.2], [0.075, -0.05], [0.075, 0.05], [0.05, 0.18], [0.024, 0.26]], 22), mat([-0.21, 0.25, -0.72], [PI / 2 - 0.25, 0, 0]));
    S.add('metal_dark', new THREE.CylinderGeometry(0.025, 0.022, 0.16, 12, 1, true), mat([-0.21, 0.33, -1.01], [PI / 2 - 0.3, 0, 0]));
    g = S.build('exhaust_racing', resolveMat); g.visible = false; body.add(g); parts.exhaust.racing = g; tips.racing = V3(-0.21, 0.35, -1.09);
  }
  exhaustTip.position.copy(tips.standard);

  // ---------------- center stand ----------------
  const stand = new THREE.Group(); stand.name = 'stand'; stand.position.set(0, 0.24, -0.12); body.add(stand);
  {
    const S = new PartBuilder();
    for (const s of [-1, 1]) {
      S.add('metal_dark', tube([[s * 0.1, 0, 0], [s * 0.12, -0.12, -0.04], [s * 0.13, -0.235, -0.08]], 0.011, 10, 6));
      S.add('rubber', new RoundedBoxGeometry(0.05, 0.012, 0.06, 1, 0.004), mat([s * 0.13, -0.238, -0.08]));
    }
    S.add('metal_dark', tube([[-0.11, -0.12, -0.04], [0.11, -0.12, -0.04]], 0.009, 4, 6));
    stand.add(S.build('stand', resolveMat));
  }

  // ---------------- rear wheel ----------------
  const rearWheel = buildWheel('rearWheel', 'rim', resolveMat);
  rearWheel.position.copy(DIM.rearHub);
  chassis.add(rearWheel);

  // ---------------- steering assembly ----------------
  const steerTilt = new THREE.Group(); steerTilt.name = 'steerTilt';
  steerTilt.position.copy(DIM.steerPoint); steerTilt.rotation.x = DIM.steerTilt;
  body.add(steerTilt);
  const steerYaw = new THREE.Group(); steerYaw.name = 'steerYaw'; steerTilt.add(steerYaw);
  steerTilt.updateMatrix();
  const toSteer = steerTilt.matrix.clone().invert(); // chassis/body space -> steer space

  const Sx = new PartBuilder();
  // handlebar casing (body colour) + headlight nacelle
  Sx.add('paint', new THREE.SphereGeometry(1, 28, 16), mat([0, 1.1, 0.455], [0.12, 0, 0], [0.15, 0.06, 0.1]));
  Sx.add('paint', new THREE.CylinderGeometry(0.07, 0.088, 0.1, 24), mat([0, 1.15, 0.45], [PI / 2 + 0.1, 0, 0]));
  Sx.add('paint', new THREE.CylinderGeometry(0.05, 0.06, 0.12, 18), mat([0, 1.04, 0.46], [DIM.steerTilt, 0, 0]));
  // headlight: chrome bowl, rim, lens added separately (emissive)
  const HL = DIM.headlight;
  Sx.add('chrome', lathe([[0.001, -0.06], [0.05, -0.055], [0.078, -0.03], [0.088, 0.0], [0.09, 0.008]], 24), mat([HL.x, HL.y, HL.z - 0.01], [PI / 2, 0, 0]));
  Sx.add('chrome', new THREE.TorusGeometry(0.086, 0.009, 8, 32), mat([HL.x, HL.y, HL.z]));
  Sx.add('chrome', new THREE.TorusGeometry(0.03, 0.006, 6, 18), mat([0, 1.165, 0.405], [-PI / 2 + 0.5, 0, 0])); // speedo bezel
  Sx.add('plastic', new THREE.CylinderGeometry(0.03, 0.03, 0.008, 18), mat([0, 1.16, 0.405], [0.5, 0, 0]));
  // bars, grips, levers, switch
  for (const s of [-1, 1]) {
    Sx.add('chrome', tube([[s * 0.12, 1.1, 0.44], [s * 0.22, 1.105, 0.425], [s * 0.27, 1.1, 0.41]], 0.012, 10, 8));
    Sx.add('rubber', new THREE.CylinderGeometry(0.018, 0.017, 0.12, 12), mat([s * 0.33, 1.1, 0.405], [0, 0, PI / 2]));
    Sx.add('rubber', new THREE.CylinderGeometry(0.021, 0.021, 0.01, 12), mat([s * 0.392, 1.1, 0.405], [0, 0, PI / 2]));
    Sx.add('chrome', tube([[s * 0.2, 1.11, 0.45], [s * 0.27, 1.1, 0.47], [s * 0.36, 1.09, 0.46]], 0.0055, 10, 6));
    Sx.add('chrome', new THREE.SphereGeometry(0.012, 8, 6), mat([s * 0.365, 1.09, 0.46]));
  }
  Sx.add('plastic', new RoundedBoxGeometry(0.04, 0.03, 0.03, 2, 0.008), mat([0.22, 1.12, 0.43]));
  // fork leg, trailing link, coil spring + damper (left side)
  Sx.add('paint', tube([[0, 0.98, 0.455], [0, 0.6, 0.547], [0.0, 0.5, 0.572]], 0.04, 12, 14)); // steering column cover ('necktie')
  Sx.add('metal_dark', tube([[0, 0.53, 0.57], [0.07, 0.5, 0.575], [0.085, 0.45, 0.58], [0.085, 0.3, 0.6]], 0.02, 14, 8));
  Sx.add('metal', tube([[0.085, 0.3, 0.6], [0.09, 0.24, 0.63], [0.085, H.y, H.z]], 0.018, 10, 8)); // link arm
  {
    const A = V3(0.092, 0.5, 0.63), Bp = V3(0.092, 0.27, 0.66);
    const pts = [];
    const coils = 7, n = 140;
    const axis = Bp.clone().sub(A); const len = axis.length(); axis.normalize();
    const side = V3(1, 0, 0), side2 = new THREE.Vector3().crossVectors(axis, side).normalize();
    for (let i = 0; i <= n; i++) {
      const f = i / n, a = f * coils * PI * 2;
      pts.push(A.clone().addScaledVector(axis, f * len).addScaledVector(side, Math.cos(a) * 0.026).addScaledVector(side2, Math.sin(a) * 0.026));
    }
    Sx.add('spring', tube(pts, 0.0055, 280, 5));
    Sx.add('chrome', tube([A, Bp], 0.011, 2, 8));
    Sx.add('metal_dark', new THREE.CylinderGeometry(0.02, 0.02, 0.03, 10), mat([A.x, A.y + 0.01, A.z]));
  }
  // front fender + diagonal stripes like the reference photo
  const ff = fenderFn(H);
  Sx.add('paint', surface(ff, { nu: 14, nv: 30, thickness: 0.01, flip: true }));
  for (const side of [0, 1]) {
    const s0 = side ? 0.8 : 0.03, s1 = side ? 0.97 : 0.2;
    for (const [p0, w] of [[0.52, 0.06], [0.62, 0.025]]) {
      const fnStripe = (a, b, t) => ff(s0 + (s1 - s0) * a, p0 + w * b + (side ? a : 1 - a) * 0.05, t);
      Sx.add('stripe', surface(fnStripe, { nu: 6, nv: 2, offset: 0.004, flip: true }));
    }
  }
  // fender crest trim
  {
    const pts = []; const t = new THREE.Vector3();
    for (let i = 0; i <= 12; i++) { ff(0.5, 0.06 + 0.86 * (i / 12), t); pts.push(t.clone()); }
    Sx.add('chrome', tube(pts, 0.006, 24, 6));
  }
  Sx.transform(toSteer);
  const steerMeshes = Sx.build('steering', resolveMat, { noShadow: ['stripe', 'spring'] });
  steerYaw.add(steerMeshes);

  // headlight lens (own emissive material) + mirrors (options)
  const lensGeo = lathe([[0.001, 0.025], [0.04, 0.021], [0.07, 0.01], [0.08, 0.0]], 24);
  lensGeo.applyMatrix4(mat([HL.x, HL.y, HL.z + 0.0], [PI / 2, 0, 0]));
  lensGeo.applyMatrix4(toSteer);
  const headlightLens = new THREE.Mesh(lensGeo, resolveMat('headlight'));
  headlightLens.name = 'headlightLens';
  steerYaw.add(headlightLens);

  parts.mirrors = {};
  for (const id of ['round', 'tall', 'none']) {
    const S = new PartBuilder();
    if (id !== 'none') {
      const list = id === 'tall' ? [[0.22, 0.3], [0.26, 0.38]] : [[0.22, 0.24]];
      for (const s of [-1, 1]) for (const [x0, hgt] of list) {
        const top = V3(s * (x0 + 0.07), 1.1 + hgt, 0.4);
        S.add('chrome', tube([[s * x0, 1.11, 0.43], [s * (x0 + 0.03), 1.1 + hgt * 0.6, 0.42], top], 0.006, 12, 6));
        const head = lathe([[0.001, -0.012], [0.04, -0.012], [0.05, 0.0], [0.048, 0.01]], 18);
        S.add('chrome', head, mat([top.x, top.y + 0.02, top.z - 0.005], [PI / 2, 0, 0]));
        S.add('glass', new THREE.CircleGeometry(0.044, 18), mat([top.x, top.y + 0.02, top.z - 0.019], [0, PI, 0]));
      }
    }
    S.transform(toSteer);
    const g = S.build('mirrors_' + id, resolveMat, { castShadow: false });
    g.visible = id === 'round';
    steerYaw.add(g); parts.mirrors[id] = g;
  }

  // front wheel (spins; mount compensates for body bob so the tyre stays planted)
  const frontWheelMount = new THREE.Group(); frontWheelMount.name = 'frontWheelMount';
  frontWheelMount.position.copy(H).applyMatrix4(toSteer);
  steerYaw.add(frontWheelMount);
  const frontWheel = buildWheel('frontWheel', 'rim', resolveMat);
  frontWheelMount.add(frontWheel);
  const frontWheelRest = frontWheelMount.position.clone();

  // anchors
  const seat = new THREE.Object3D(); seat.name = 'seat'; seat.position.copy(DIM.seat); body.add(seat);
  const headlightAnchor = new THREE.Object3D(); headlightAnchor.position.copy(HL).applyMatrix4(toSteer); headlightAnchor.position.z += 0.04;
  steerYaw.add(headlightAnchor);
  const tailAnchor = new THREE.Object3D(); tailAnchor.position.copy(DIM.taillight); tailAnchor.position.z -= 0.035; body.add(tailAnchor);
  const tailLens = new THREE.Mesh(lathe([[0.001, 0.03], [0.03, 0.026], [0.047, 0.012], [0.05, 0]], 20), resolveMat('taillight'));
  tailLens.geometry.applyMatrix4(mat([0, 0, 0], [-PI / 2, 0, 0]));
  tailLens.position.copy(DIM.taillight);
  body.add(tailLens);

  root.traverse((o) => { o.userData.vehicle = true; });
  return {
    root, chassis, body, steerTilt, steerYaw, rearWheel, frontWheel, frontWheelMount, frontWheelRest,
    seat, headlightAnchor, tailAnchor, exhaustTip, exhaustTips: tips, stand, parts, headlightLens, tailLens,
    meshes: [bodyMeshes, steerMeshes],
  };
}
