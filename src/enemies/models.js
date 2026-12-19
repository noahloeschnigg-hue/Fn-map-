// Procedural Schatten geometry. Every type is a set of rigid "parts"; each part becomes one InstancedMesh
// (count = capacity × part.count), so a type costs a handful of draw calls however many are alive.
// Local space: +Z forward, +Y up, feet at y = 0. Part geometries are authored around their pivot.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3(), _p = new THREE.Vector3();

function clean(g) {
  if (!g.index) g = g; // all primitives here are indexed
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k);
  return g;
}
/** Transform a geometry: position, euler rotation (x,y,z), scale (number or [x,y,z]). */
function xf(g, pos = [0, 0, 0], rot = [0, 0, 0], scl = 1) {
  const s = Array.isArray(scl) ? scl : [scl, scl, scl];
  _m.compose(_p.set(...pos), _q.setFromEuler(_e.set(...rot)), _s.set(...s));
  g.applyMatrix4(_m);
  return clean(g);
}
function merge(list) {
  const g = mergeGeometries(list.map(clean), false);
  for (const x of list) x.dispose();
  g.computeBoundingSphere();
  return g;
}
/** Organic noise displacement along normals (deterministic). */
function lumpy(g, amount = 0.04, freq = 6, seed = 1) {
  const p = g.attributes.position, n = g.attributes.normal;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const d = (Math.sin(x * freq + seed) * Math.sin(y * freq * 1.3 + seed * 2) * Math.sin(z * freq * 0.9 + seed * 3)) * amount;
    p.setXYZ(i, x + n.getX(i) * d, y + n.getY(i) * d, z + n.getZ(i) * d);
  }
  g.computeVertexNormals();
  return g;
}
/** Tapered limb between two points (cylinder, radii r0 → r1). */
function limb(a, b, r0, r1, seg = 7) {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b);
  const len = A.distanceTo(B);
  const g = new THREE.CylinderGeometry(r1, r0, len, seg, 3, false);
  g.translate(0, len / 2, 0);
  const dir = B.clone().sub(A).normalize();
  _q.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
  _m.compose(A, _q, _s.set(1, 1, 1));
  g.applyMatrix4(_m);
  return clean(g);
}
function sphere(r, pos, scl = 1, w = 12, h = 9) { return xf(new THREE.SphereGeometry(r, w, h), pos, [0, 0, 0], scl); }
function cone(r, h, pos, rot = [0, 0, 0], seg = 6) { return xf(new THREE.ConeGeometry(r, h, seg, 1), pos, rot); }
/** Thin curved membrane (wing) in the XZ plane, spanning +X. Double-sided material. */
function wing(span, chord, seed = 0) {
  const shape = new THREE.Shape();
  shape.moveTo(0, -chord * 0.35);
  shape.quadraticCurveTo(span * 0.45, -chord * 0.7, span, -chord * 0.15);
  shape.lineTo(span * 0.82, chord * 0.05);
  shape.quadraticCurveTo(span * 0.72, chord * 0.32, span * 0.62, chord * 0.08);
  shape.quadraticCurveTo(span * 0.5, chord * 0.3, span * 0.4, chord * 0.12);
  shape.quadraticCurveTo(span * 0.25, chord * 0.32, span * 0.12, chord * 0.2);
  shape.lineTo(0, chord * 0.32);
  shape.closePath();
  const g = new THREE.ShapeGeometry(shape, 6);
  g.rotateX(Math.PI / 2);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const x = p.getX(i); p.setY(i, Math.sin((x / span) * Math.PI) * 0.12 * span - (x / span) ** 2 * 0.1 * span + Math.sin(x * 7 + seed) * 0.02); }
  g.computeVertexNormals();
  return clean(g);
}
/** Hexagonal plate (shield), facing +Z. */
function hexPlate(r, thick) {
  const g = new THREE.CylinderGeometry(r, r * 0.92, thick, 6, 1);
  g.rotateX(Math.PI / 2); g.rotateZ(Math.PI / 6);
  return clean(g);
}

// ---------------------------------------------------------------- types

function kriecher() {
  const body = merge([
    lumpy(sphere(0.34, [0, 0.46, -0.28], [1, 0.82, 1.25], 14, 10), 0.03, 9, 2),   // abdomen
    lumpy(sphere(0.24, [0, 0.47, 0.12], [1, 0.85, 1.05]), 0.02, 11, 4),            // thorax
    sphere(0.17, [0, 0.43, 0.38], [1, 0.85, 1.1]),                                   // head
    cone(0.04, 0.22, [0.08, 0.36, 0.55], [1.9, 0, -0.3], 5),                        // mandibles
    cone(0.04, 0.22, [-0.08, 0.36, 0.55], [1.9, 0, 0.3], 5),
    cone(0.05, 0.26, [0, 0.76, -0.2], [-0.5, 0, 0], 5),                             // back spines
    cone(0.045, 0.22, [0.1, 0.72, -0.42], [-0.7, 0, -0.3], 5),
    cone(0.045, 0.22, [-0.1, 0.72, -0.42], [-0.7, 0, 0.3], 5),
    cone(0.04, 0.2, [0, 0.66, 0.06], [-0.3, 0, 0], 5),
    cone(0.06, 0.32, [0, 0.4, -0.66], [-1.9, 0, 0], 6),                              // tail sting
  ]);
  // leg pivot at the hip, reaching out along +X and down to the ground (hip at y≈0.45)
  const leg = merge([limb([0, 0, 0], [0.32, 0.24, 0], 0.05, 0.04, 5), limb([0.32, 0.24, 0], [0.58, -0.45, 0], 0.04, 0.012, 5),
    sphere(0.05, [0.32, 0.24, 0], 1, 6, 5)]);
  const hips = [];
  for (const z of [0.2, 0.02, -0.18]) for (const side of [1, -1]) hips.push({ x: 0.16 * side, y: 0.45, z, side, phase: (z * 6 + (side > 0 ? 0 : Math.PI)) });
  return {
    parts: [
      { key: 'body', geo: body, mat: 'body', count: 1, shadow: true },
      { key: 'leg', geo: leg, mat: 'body', count: 6, shadow: false },
    ],
    eyes: [
      { part: 'body', pos: [0.07, 0.5, 0.5], size: 0.045 }, { part: 'body', pos: [-0.07, 0.5, 0.5], size: 0.045 },
      { part: 'body', pos: [0.12, 0.47, 0.44], size: 0.03 }, { part: 'body', pos: [-0.12, 0.47, 0.44], size: 0.03 },
    ],
    hips,
  };
}

function waechter() {
  const torso = new THREE.LatheGeometry([
    new THREE.Vector2(0.0, 0.9), new THREE.Vector2(0.55, 0.95), new THREE.Vector2(0.75, 1.3), new THREE.Vector2(0.85, 1.75),
    new THREE.Vector2(0.78, 2.05), new THREE.Vector2(0.45, 2.22), new THREE.Vector2(0.0, 2.25),
  ], 12);
  const body = merge([
    lumpy(xf(torso, [0, 0, 0], [0, 0, 0], [1.08, 1, 0.82]), 0.05, 5, 3),
    sphere(0.28, [0, 2.0, 0.42], [1, 0.9, 1]),                                       // sunken head
    cone(0.07, 0.55, [0.18, 2.35, 0.3], [-0.4, 0, -0.5], 5), cone(0.07, 0.55, [-0.18, 2.35, 0.3], [-0.4, 0, 0.5], 5), // horns
    cone(0.12, 0.5, [0, 2.3, -0.2], [-0.6, 0, 0], 6), cone(0.1, 0.45, [0.45, 2.1, -0.25], [-0.6, 0, -0.6], 6),
    cone(0.1, 0.45, [-0.45, 2.1, -0.25], [-0.6, 0, 0.6], 6),
    limb([0.35, 1.0, 0], [0.42, 0.05, 0.05], 0.28, 0.2, 8), limb([-0.35, 1.0, 0], [-0.42, 0.05, 0.05], 0.28, 0.2, 8),
    sphere(0.24, [0.42, 0.1, 0.12], [1, 0.5, 1.3]), sphere(0.24, [-0.42, 0.1, 0.12], [1, 0.5, 1.3]),
  ]);
  // arm pivot at shoulder (0.8, 1.95, 0) hanging down; authored for the right side (+X)
  const arm = merge([
    sphere(0.3, [0, 0, 0], [1, 1, 1]),
    limb([0, 0, 0], [0.12, -0.75, 0.1], 0.24, 0.2, 8),
    limb([0.12, -0.75, 0.1], [0.1, -1.45, 0.25], 0.26, 0.34, 8),
    lumpy(sphere(0.36, [0.1, -1.6, 0.28], [1, 0.85, 1.1]), 0.05, 8, 5),             // club fist
    cone(0.07, 0.3, [0.25, -1.55, 0.35], [0, 0, -1.6], 5), cone(0.07, 0.3, [0.1, -1.55, 0.6], [1.6, 0, 0], 5),
  ]);
  const shieldFrame = merge([
    hexPlate(0.78, 0.12),
    cone(0.08, 0.35, [0, 0.82, 0], [0, 0, 0], 5), cone(0.08, 0.35, [0, -0.82, 0], [Math.PI, 0, 0], 5),
  ]);
  const shieldGlow = xf(hexPlate(0.62, 0.16), [0, 0, 0.02]);
  return {
    parts: [
      { key: 'body', geo: body, mat: 'body', count: 1, shadow: true },
      { key: 'arm', geo: arm, mat: 'body', count: 2, shadow: true },
      { key: 'shield', geo: shieldFrame, mat: 'body', count: 1, shadow: true },
      { key: 'shieldGlow', geo: shieldGlow, mat: 'glow', count: 1 },
    ],
    eyes: [
      { part: 'body', pos: [0.11, 2.05, 0.66], size: 0.06 }, { part: 'body', pos: [-0.11, 2.05, 0.66], size: 0.06 },
    ],
  };
}

function spucker() {
  const sac = new THREE.LatheGeometry([
    new THREE.Vector2(0, 0.55), new THREE.Vector2(0.38, 0.62), new THREE.Vector2(0.55, 0.9), new THREE.Vector2(0.52, 1.25),
    new THREE.Vector2(0.3, 1.5), new THREE.Vector2(0, 1.58),
  ], 12);
  const body = merge([
    lumpy(sac, 0.05, 7, 9),
    cone(0.06, 0.3, [0.25, 1.45, -0.1], [-0.3, 0, -0.6], 5), cone(0.06, 0.3, [-0.25, 1.45, -0.1], [-0.3, 0, 0.6], 5),
    cone(0.07, 0.36, [0, 1.6, -0.05], [-0.2, 0, 0], 5),
    sphere(0.1, [0.32, 1.05, 0.32], 1, 8, 6), sphere(0.08, [-0.3, 1.2, 0.3], 1, 8, 6), sphere(0.07, [0.1, 1.35, 0.36], 1, 8, 6), // pustules
  ]);
  // neck/maw pivot at (0, 1.15, 0.35) pointing forward
  const neck = merge([
    limb([0, 0, 0], [0, 0.12, 0.45], 0.2, 0.16, 9),
    xf(new THREE.TorusGeometry(0.17, 0.05, 6, 12), [0, 0.14, 0.48], [0.2, 0, 0]),
    cone(0.035, 0.16, [0.1, 0.24, 0.5], [1.6, 0, 0], 4), cone(0.035, 0.16, [-0.1, 0.24, 0.5], [1.6, 0, 0], 4),
    cone(0.035, 0.16, [0.1, 0.04, 0.5], [1.6, 0, 0], 4), cone(0.035, 0.16, [-0.1, 0.04, 0.5], [1.6, 0, 0], 4),
  ]);
  // tentacle leg: pivot at (0, 0.62, 0) going down/out along +X
  const tentacle = merge([limb([0, 0, 0], [0.32, -0.25, 0], 0.13, 0.09, 6), limb([0.32, -0.25, 0], [0.5, -0.62, 0], 0.09, 0.03, 6)]);
  const glow = sphere(0.24, [0, 0, 0], [1, 1.1, 1], 10, 8);
  return {
    parts: [
      { key: 'body', geo: body, mat: 'body', count: 1, shadow: true },
      { key: 'neck', geo: neck, mat: 'body', count: 1, shadow: false },
      { key: 'tentacle', geo: tentacle, mat: 'body', count: 3, shadow: false },
      { key: 'glow', geo: glow, mat: 'glow', count: 1 },
    ],
    eyes: [
      { part: 'body', pos: [0.18, 1.32, 0.38], size: 0.05 }, { part: 'body', pos: [-0.18, 1.32, 0.38], size: 0.05 },
      { part: 'body', pos: [0, 1.42, 0.34], size: 0.065 },
    ],
  };
}

function flatterer() {
  const body = merge([
    lumpy(sphere(0.2, [0, 0, 0], [0.9, 0.75, 2.0], 12, 8), 0.02, 10, 7),
    sphere(0.15, [0, 0.03, 0.42], [1, 0.9, 1.15]),
    cone(0.05, 0.22, [0.08, 0.16, 0.42], [-0.6, 0, -0.4], 4), cone(0.05, 0.22, [-0.08, 0.16, 0.42], [-0.6, 0, 0.4], 4), // ears
    cone(0.05, 0.75, [0, 0, -0.72], [-Math.PI / 2, 0, 0], 5),                        // tail
    cone(0.12, 0.2, [0, 0, -1.12], [-Math.PI / 2, 0, 0], 3),                         // tail barb
  ]);
  const w = wing(1.25, 0.95, 1.3);       // pivot at shoulder, spans +X
  return {
    parts: [
      { key: 'body', geo: body, mat: 'body', count: 1, shadow: true },
      { key: 'wing', geo: w, mat: 'wing', count: 2, shadow: true },
    ],
    eyes: [{ part: 'body', pos: [0.06, 0.07, 0.55], size: 0.04 }, { part: 'body', pos: [-0.06, 0.07, 0.55], size: 0.04 }],
  };
}

function lampenfresser() {
  const torso = new THREE.LatheGeometry([
    new THREE.Vector2(0, 1.15), new THREE.Vector2(0.28, 1.2), new THREE.Vector2(0.42, 1.55), new THREE.Vector2(0.36, 1.95),
    new THREE.Vector2(0.24, 2.1), new THREE.Vector2(0, 2.12),
  ], 10);
  const body = merge([
    lumpy(xf(torso, [0, 0, 0], [0.25, 0, 0]), 0.03, 8, 11),
    limb([0.16, 1.2, 0], [0.24, 0.62, 0.18], 0.11, 0.08, 6), limb([0.24, 0.62, 0.18], [0.22, 0.04, -0.06], 0.08, 0.05, 6),
    limb([-0.16, 1.2, 0], [-0.24, 0.62, 0.18], 0.11, 0.08, 6), limb([-0.24, 0.62, 0.18], [-0.22, 0.04, -0.06], 0.08, 0.05, 6),
    sphere(0.1, [0.22, 0.04, 0.04], [1, 0.5, 1.6]), sphere(0.1, [-0.22, 0.04, 0.04], [1, 0.5, 1.6]),
    cone(0.05, 0.3, [0, 1.95, -0.32], [-1.0, 0, 0], 5), cone(0.05, 0.3, [0, 1.7, -0.36], [-1.2, 0, 0], 5), cone(0.05, 0.25, [0, 1.45, -0.35], [-1.3, 0, 0], 5),
  ]);
  // head pivot at neck (0, 2.08, 0.25); big maw open forward
  const head = merge([
    lumpy(sphere(0.3, [0, 0.22, 0.18], [1, 0.9, 1.25]), 0.03, 9, 4),
    xf(new THREE.TorusGeometry(0.2, 0.06, 6, 14), [0, 0.1, 0.48], [0.3, 0, 0]),       // maw rim
    ...[-0.12, -0.04, 0.04, 0.12].map((x) => cone(0.025, 0.12, [x, 0.27, 0.5], [Math.PI, 0, 0], 4)),
    ...[-0.1, 0, 0.1].map((x) => cone(0.025, 0.1, [x, -0.06, 0.5], [0, 0, 0], 4)),
    cone(0.06, 0.4, [0.18, 0.5, 0.02], [-0.6, 0, -0.5], 5), cone(0.06, 0.4, [-0.18, 0.5, 0.02], [-0.6, 0, 0.5], 5),
  ]);
  // long arm: pivot at shoulder, hangs to the ground, claws
  const arm = merge([
    limb([0, 0, 0], [0.18, -0.85, 0.12], 0.09, 0.07, 6), limb([0.18, -0.85, 0.12], [0.16, -1.7, 0.32], 0.07, 0.05, 6),
    sphere(0.08, [0.16, -1.74, 0.34], 1, 6, 5),
    cone(0.025, 0.32, [0.22, -1.86, 0.44], [2.6, 0, -0.2], 4), cone(0.025, 0.32, [0.14, -1.88, 0.46], [2.6, 0, 0], 4),
    cone(0.025, 0.32, [0.06, -1.86, 0.42], [2.6, 0, 0.2], 4),
  ]);
  const glow = sphere(0.2, [0, 0, 0], 1, 10, 8);
  return {
    parts: [
      { key: 'body', geo: body, mat: 'body', count: 1, shadow: true },
      { key: 'head', geo: head, mat: 'body', count: 1, shadow: true },
      { key: 'arm', geo: arm, mat: 'body', count: 2, shadow: false },
      { key: 'glow', geo: glow, mat: 'glow', count: 2 },        // belly light + maw light
    ],
    eyes: [
      { part: 'head', pos: [0.13, 0.36, 0.38], size: 0.045 }, { part: 'head', pos: [-0.13, 0.36, 0.38], size: 0.045 },
      { part: 'head', pos: [0.22, 0.3, 0.3], size: 0.03 }, { part: 'head', pos: [-0.22, 0.3, 0.3], size: 0.03 },
    ],
  };
}

function nachtkoenig() {
  // tattered robe (lathe with a ragged hem): narrow waist, flared skirt, broad chest
  const robe = new THREE.LatheGeometry([
    new THREE.Vector2(1.25, 0.0), new THREE.Vector2(1.0, 0.45), new THREE.Vector2(0.72, 1.3), new THREE.Vector2(0.55, 2.1),
    new THREE.Vector2(0.72, 2.75), new THREE.Vector2(0.92, 3.3), new THREE.Vector2(0.7, 3.75), new THREE.Vector2(0.3, 3.92), new THREE.Vector2(0.0, 3.95),
  ], 28);
  const rp = robe.attributes.position;
  for (let i = 0; i < rp.count; i++) {
    const x = rp.getX(i), y = rp.getY(i), z = rp.getZ(i), a = Math.atan2(z, x);
    if (y < 0.05) rp.setY(i, y + (Math.sin(a * 7) * 0.5 + 0.5) * 0.7 + (Math.sin(a * 13 + 1) * 0.5 + 0.5) * 0.35);
    else if (y < 1.3) { const k = 1 + Math.sin(a * 5 + y * 3) * 0.06 * (1.3 - y); rp.setX(i, x * k); rp.setZ(i, z * k); }
  }
  robe.computeVertexNormals();
  // cape: back half shell flaring from the shoulders to the ground
  const cape = new THREE.LatheGeometry([
    new THREE.Vector2(1.75, 0.15), new THREE.Vector2(1.45, 1.2), new THREE.Vector2(1.15, 2.4), new THREE.Vector2(1.05, 3.4), new THREE.Vector2(0.85, 3.85),
  ], 14, Math.PI * 0.62, Math.PI * 0.76);
  const cp = cape.attributes.position;
  for (let i = 0; i < cp.count; i++) {
    const x = cp.getX(i), y = cp.getY(i), z = cp.getZ(i), a = Math.atan2(z, x);
    if (y < 0.2) cp.setY(i, y + (Math.sin(a * 9) * 0.5 + 0.5) * 0.9);
  }
  cape.computeVertexNormals();
  const body = merge([
    lumpy(robe, 0.04, 4, 21),
    lumpy(cape, 0.05, 3, 5),
    sphere(0.42, [0.78, 3.62, -0.02], [1.15, 0.8, 1.0]), sphere(0.42, [-0.78, 3.62, -0.02], [1.15, 0.8, 1.0]),    // pauldrons
    cone(0.13, 0.85, [1.0, 4.1, -0.05], [0, 0, -0.45], 6), cone(0.13, 0.85, [-1.0, 4.1, -0.05], [0, 0, 0.45], 6),
    cone(0.1, 0.6, [0.75, 4.05, -0.35], [-0.45, 0, -0.25], 6), cone(0.1, 0.6, [-0.75, 4.05, -0.35], [-0.45, 0, 0.25], 6),
    cone(0.08, 0.45, [1.15, 3.85, 0.2], [0.3, 0, -1.0], 5), cone(0.08, 0.45, [-1.15, 3.85, 0.2], [0.3, 0, 1.0], 5),
    xf(new THREE.TorusGeometry(0.55, 0.1, 6, 18), [0, 3.85, 0], [Math.PI / 2 + 0.25, 0, 0]),                          // high collar
    cone(0.08, 0.5, [0, 3.1, 0.75], [Math.PI / 2 + 0.3, 0, 0], 5), cone(0.07, 0.4, [0.3, 2.7, 0.65], [Math.PI / 2 + 0.2, 0, -0.2], 5), // chest spurs
    cone(0.07, 0.4, [-0.3, 2.7, 0.65], [Math.PI / 2 + 0.2, 0, 0.2], 5),
  ]);
  const head = merge([
    lumpy(sphere(0.4, [0, 0.42, 0.05], [0.82, 1.2, 0.95]), 0.03, 8, 3),
    cone(0.2, 0.5, [0, -0.02, 0.22], [Math.PI + 0.35, 0, 0], 6),                         // long pointed jaw
    cone(0.06, 0.55, [0.3, 0.7, -0.05], [-0.4, 0, -0.9], 5), cone(0.06, 0.55, [-0.3, 0.7, -0.05], [-0.4, 0, 0.9], 5), // swept horns
    xf(new THREE.TorusGeometry(0.36, 0.05, 6, 18), [0, 0.76, 0], [Math.PI / 2 + 0.15, 0, 0]),  // crown band
  ]);
  const crown = merge([0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => {
    const a = (i / 9) * Math.PI * 2, h = i === 0 ? 1.15 : i % 2 ? 0.5 : 0.85;
    return cone(0.06, h, [Math.sin(a) * 0.36, 0.78 + h / 2, Math.cos(a) * 0.36 - 0.06], [Math.cos(a) * 0.25 - 0.15, 0, -Math.sin(a) * 0.25], 4);
  }));
  // arm pivot at the shoulder, long clawed arm with a ragged sleeve
  const arm = merge([
    sphere(0.28, [0, 0, 0]),
    limb([0, 0, 0], [0.3, -1.25, 0.15], 0.24, 0.17, 8), limb([0.3, -1.25, 0.15], [0.35, -2.35, 0.5], 0.15, 0.09, 8),
    cone(0.36, 0.9, [0.32, -1.5, 0.25], [Math.PI - 0.15, 0, 0.1], 7),                                 // sleeve flare
    sphere(0.15, [0.36, -2.4, 0.52]),
    ...[-0.13, 0, 0.13].map((dx) => cone(0.045, 0.75, [0.36 + dx, -2.75, 0.68], [2.5, 0, dx * 2], 4)),
  ]);
  const shard = merge([xf(new THREE.OctahedronGeometry(0.32, 0), [0, 0, 0], [0, 0, 0], [0.6, 1.6, 0.6])]);
  const shardGlow = xf(new THREE.OctahedronGeometry(0.2, 0), [0, 0, 0], [0, 0, 0], [0.6, 1.6, 0.6]);
  return {
    parts: [
      { key: 'body', geo: body, mat: 'body', count: 1, shadow: true },
      { key: 'head', geo: head, mat: 'body', count: 1, shadow: true },
      { key: 'crown', geo: crown, mat: 'glow', count: 1 },
      { key: 'arm', geo: arm, mat: 'body', count: 2, shadow: true },
      { key: 'shard', geo: shard, mat: 'body', count: 6, shadow: false },
      { key: 'shardGlow', geo: shardGlow, mat: 'glow', count: 6 },
    ],
    eyes: [
      { part: 'head', pos: [0.14, 0.45, 0.35], size: 0.075 }, { part: 'head', pos: [-0.14, 0.45, 0.35], size: 0.075 },
      { part: 'head', pos: [0, 0.62, 0.34], size: 0.05 },
    ],
  };
}

export const MODELS = { kriecher, waechter, spucker, flatterer, lampenfresser, nachtkoenig };
export function buildModel(type) { return MODELS[type](); }
