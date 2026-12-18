// Lichtkurier character model: hierarchical rig built from primitives.
// Character space: +Y up, +Z forward, +X = the character's LEFT. Root origin at the feet.
// Static parts are merged per (bone, material) to keep the draw-call count low.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { JOINTS } from './pose.js';

export const DIM = {
  hipY: 0.94,        // pelvis pivot height
  hipX: 0.1,         // thigh pivot lateral offset
  hipDrop: 0.05,     // thigh pivot below pelvis
  thigh: 0.42,
  shin: 0.42,
  ankleY: 0.075,     // ankle height above ground when the foot is flat
  upperArm: 0.28,
  foreArm: 0.25,
};

const FALLBACK = {
  jacket: { color: '#e08a2c', roughness: 0.85 },
  jacketDark: { color: '#3a2a22', roughness: 0.8 },
  skin: { color: '#e8b896', roughness: 0.75 },
  denim: { color: '#3f5878', roughness: 0.9 },
  leather: { color: '#6b4428', roughness: 0.6 },
  leatherDark: { color: '#2a2422', roughness: 0.55 },
  rubber: { color: '#161617', roughness: 0.92 },
  helmet: { color: '#f1ece0', roughness: 0.25, metalness: 0.05 },
  stripe: { color: '#111214', roughness: 0.3 },
  chrome: { color: '#eef0f2', roughness: 0.1, metalness: 1 },
  brass: { color: '#d6a84e', roughness: 0.28, metalness: 1 },
  metalDark: { color: '#2b2b2e', roughness: 0.45, metalness: 0.6 },
  scarf: { color: '#a8362d', roughness: 0.9 },
  cream: { color: '#efe3c8', roughness: 0.8 },
  hair: { color: '#3a2618', roughness: 0.6 },
  eye: { color: '#1b1512', roughness: 0.3 },
};
const LIB = {
  jacket: 'courier_jacket', jacketDark: 'leather', skin: 'skin', denim: 'cloth_denim', leather: 'leather_brown',
  leatherDark: 'leather', rubber: 'rubber', helmet: 'scooter_paint', stripe: 'scooter_stripe', chrome: 'chrome',
  brass: 'brass', metalDark: 'metal_dark', scarf: 'cloth_red', cream: 'cloth_white', hair: 'hair_brown',
};

function getMaterials(game) {
  const M = game?.get?.('materials');
  const mats = { _fallback: [] };
  for (const k of Object.keys(FALLBACK)) {
    let m = null;
    if (M && LIB[k] && M.has?.(LIB[k])) { try { m = M.get(LIB[k]); } catch { m = null; } }
    if (!m) { m = new THREE.MeshStandardMaterial(FALLBACK[k]); mats._fallback.push(k); }
    mats[k] = m;
  }
  // Owned materials (emissive parts we animate)
  mats.lens = new THREE.MeshStandardMaterial({ color: '#2a1a0a', roughness: 0.05, metalness: 0.3, emissive: '#ff9a3a', emissiveIntensity: 0.15 });
  mats.glow = new THREE.MeshStandardMaterial({ color: '#ffe2b0', emissive: '#ffa640', emissiveIntensity: 0.4, roughness: 0.2, transparent: true, opacity: 0.92 });
  mats.flame = new THREE.MeshBasicMaterial({ color: '#fff1c8', toneMapped: false });
  mats.tip = new THREE.MeshStandardMaterial({ color: '#ffd9a0', emissive: '#ffae4a', emissiveIntensity: 0.6, roughness: 0.2 });
  mats.reflect = new THREE.MeshStandardMaterial({ color: '#e9e6dc', roughness: 0.3, metalness: 0.2, emissive: '#ffffff', emissiveIntensity: 0 });
  mats._owned = ['lens', 'glow', 'flame', 'tip', 'reflect'];
  return mats;
}

/** Builds the character. Returns { root, body, bones, mats, lantern, bag, scarf, baton, eyes, dispose() }. */
export function buildRig(game) {
  const mats = getMaterials(game);
  const root = new THREE.Group(); root.name = 'Lichtkurier';
  const body = new THREE.Group(); body.name = 'body'; root.add(body);
  const bones = {};
  const mk = (name, parent, x, y, z) => { const g = new THREE.Group(); g.name = name; g.position.set(x, y, z); parent.add(g); bones[name] = g; return g; };

  // --- skeleton ---------------------------------------------------------------
  const pelvis = mk('pelvis', body, 0, DIM.hipY, 0);
  const spine = mk('spine', pelvis, 0, 0.1, 0);
  const chest = mk('chest', spine, 0, 0.2, 0);
  const neck = mk('neck', chest, 0, 0.27, 0.0);
  const head = mk('head', neck, 0, 0.08, 0.01);
  for (const s of [1, -1]) {
    const L = s > 0 ? 'L' : 'R';
    const clav = mk('clav' + L, chest, 0.06 * s, 0.2, -0.01);
    const arm = mk('arm' + L, clav, 0.13 * s, 0, 0);
    const fore = mk('fore' + L, arm, 0, -DIM.upperArm, 0);
    mk('hand' + L, fore, 0, -DIM.foreArm, 0);
    const thigh = mk('thigh' + L, pelvis, DIM.hipX * s, -DIM.hipDrop, 0);
    const shin = mk('shin' + L, thigh, 0, -DIM.thigh, 0);
    mk('foot' + L, shin, 0, -DIM.shin, 0);
  }
  for (const j of JOINTS) if (!bones[j]) throw new Error('rig: missing bone ' + j);

  // --- part collector (merged per bone + material) ------------------------------
  const parts = new Map(); // key bone|mat -> {bone, mat, geos: []}
  const tmpM = new THREE.Matrix4(), tmpQ = new THREE.Quaternion(), tmpE = new THREE.Euler(), tmpS = new THREE.Vector3(), tmpP = new THREE.Vector3();
  function part(bone, matKey, geo, pos = [0, 0, 0], rot = [0, 0, 0], scl = [1, 1, 1]) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    if (g !== geo) geo.dispose();
    for (const a of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(a)) g.deleteAttribute(a);
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    tmpQ.setFromEuler(tmpE.set(rot[0], rot[1], rot[2]));
    tmpM.compose(tmpP.set(pos[0], pos[1], pos[2]), tmpQ, tmpS.set(scl[0], scl[1], scl[2]));
    g.applyMatrix4(tmpM);
    const key = bone.uuid + '|' + matKey;
    if (!parts.has(key)) parts.set(key, { bone, matKey, geos: [] });
    parts.get(key).geos.push(g);
  }
  const cap = (r, len, seg = 10) => new THREE.CapsuleGeometry(r, len, 4, seg);
  const sph = (r, w = 16, h = 12) => new THREE.SphereGeometry(r, w, h);
  const box = (x, y, z, r = 0.015) => new RoundedBoxGeometry(x, y, z, 2, Math.min(r, x / 2.01, y / 2.01, z / 2.01));
  const cyl = (rt, rb, h, s = 14, open = false) => new THREE.CylinderGeometry(rt, rb, h, s, 1, open);
  const tor = (r, t, rs = 8, ts = 20, arc = Math.PI * 2) => new THREE.TorusGeometry(r, t, rs, ts, arc);

  // --- pelvis: hips, belt, jacket hem -------------------------------------------
  part(pelvis, 'denim', sph(0.16, 16, 10), [0, -0.02, 0], [0, 0, 0], [1.02, 0.7, 0.78]);
  part(pelvis, 'leatherDark', tor(0.15, 0.022, 6, 24), [0, 0.04, 0], [Math.PI / 2, 0, 0], [1.03, 0.8, 1]);
  part(pelvis, 'brass', box(0.06, 0.045, 0.02, 0.006), [0, 0.04, 0.123]);
  // jacket hem flares over the hips
  part(pelvis, 'jacket', cyl(0.165, 0.19, 0.16, 18, true), [0, 0.1, 0], [0, 0, 0], [1, 1, 0.82]);
  part(pelvis, 'reflect', cyl(0.191, 0.191, 0.025, 18, true), [0, 0.035, 0], [0, 0, 0], [1, 1, 0.82]);

  // --- legs -----------------------------------------------------------------------
  for (const L of ['L', 'R']) {
    const s = L === 'L' ? 1 : -1;
    const thigh = bones['thigh' + L], shin = bones['shin' + L], foot = bones['foot' + L];
    part(thigh, 'denim', cap(0.078, DIM.thigh - 0.08), [0, -DIM.thigh / 2, 0], [0, 0, 0], [1, 1, 1.05]);
    // knee pad
    part(shin, 'leatherDark', sph(0.06, 12, 8), [0, -0.01, 0.045], [0, 0, 0], [1, 1, 0.6]);
    part(shin, 'denim', cap(0.064, DIM.shin - 0.16), [0, -DIM.shin * 0.38, 0]);
    // boot shaft
    part(shin, 'leather', cyl(0.07, 0.068, 0.17, 14), [0, -DIM.shin + 0.085, 0]);
    part(shin, 'leatherDark', tor(0.07, 0.01, 6, 16), [0, -DIM.shin + 0.17, 0], [Math.PI / 2, 0, 0]);
    // foot (origin = ankle)
    part(foot, 'leather', box(0.115, 0.085, 0.25, 0.035), [0, -0.035, 0.055]);
    part(foot, 'leather', sph(0.06, 12, 8), [0, -0.03, 0.155], [0, 0, 0], [0.95, 0.75, 0.9]);
    part(foot, 'rubber', box(0.125, 0.025, 0.27, 0.01), [0, -0.0765, 0.06]);
    part(foot, 'cream', box(0.008, 0.012, 0.09, 0.003), [0.058 * s, -0.02, 0.07]);
  }

  // --- torso ------------------------------------------------------------------------
  part(spine, 'jacket', cyl(0.17, 0.165, 0.22, 18), [0, 0.1, 0], [0, 0, 0], [1, 1, 0.8]);
  part(chest, 'jacket', sph(0.2, 20, 14), [0, 0.1, -0.005], [0, 0, 0], [1.04, 0.95, 0.74]);
  part(chest, 'jacket', cyl(0.205, 0.17, 0.12, 18), [0, 0.02, -0.005], [0, 0, 0], [1, 1, 0.74]);
  // reflective chest band + zipper + collar
  part(chest, 'reflect', cyl(0.212, 0.205, 0.03, 20, true), [0, 0.07, -0.005], [0, 0, 0], [1.01, 1, 0.76]);
  part(chest, 'metalDark', box(0.012, 0.3, 0.01, 0.004), [0, 0.06, 0.148], [-0.12, 0, 0]);
  part(chest, 'jacketDark', tor(0.085, 0.03, 8, 20), [0, 0.255, -0.01], [Math.PI / 2 - 0.25, 0, 0], [1.05, 1, 1]);
  // messenger bag strap: from left shoulder diagonally to the right hip (front + back)
  part(chest, 'leatherDark', box(0.055, 0.46, 0.012, 0.004), [-0.02, 0.06, 0.151], [-0.05, 0, -0.6]);
  part(chest, 'leatherDark', box(0.055, 0.46, 0.012, 0.004), [-0.02, 0.06, -0.152], [0.05, 0, -0.6]);
  part(chest, 'brass', box(0.04, 0.05, 0.016, 0.005), [0.03, 0.135, 0.158], [-0.05, 0, -0.6]);
  // shoulder epaulettes
  for (const s of [1, -1]) part(chest, 'jacket', sph(0.075, 12, 8), [0.17 * s, 0.2, -0.01], [0, 0, 0], [1.2, 0.8, 1]);
  // badge (sun emblem) on left chest
  part(chest, 'brass', cyl(0.024, 0.024, 0.008, 12), [0.09, 0.15, 0.15], [Math.PI / 2 - 0.3, 0, 0]);

  // --- neck, scarf, head ------------------------------------------------------------
  part(neck, 'skin', cyl(0.05, 0.055, 0.12, 12), [0, 0.03, 0]);
  part(neck, 'scarf', tor(0.065, 0.032, 8, 18), [0, -0.01, 0.005], [Math.PI / 2 - 0.15, 0, 0], [1.05, 1, 1]);
  // head (origin at skull base)
  part(head, 'skin', sph(0.112, 20, 16), [0, 0.105, 0.012], [0, 0, 0], [0.95, 1.06, 1]);
  part(head, 'skin', sph(0.06, 12, 10), [0, 0.04, 0.05], [0, 0, 0], [1.25, 0.9, 1]);       // jaw
  part(head, 'skin', sph(0.02, 8, 6), [0, 0.088, 0.122], [0, 0, 0], [1, 1.2, 1.1]);          // nose
  for (const s of [1, -1]) {
    part(head, 'skin', sph(0.024, 8, 6), [0.105 * s, 0.09, 0.005], [0, 0, 0], [0.5, 1, 0.8]); // ears
    part(head, 'hair', box(0.035, 0.01, 0.01, 0.003), [0.038 * s, 0.138, 0.104], [0, 0, 0.12 * s]); // brows
  }
  part(head, 'hair', sph(0.11, 14, 10, ), [0, 0.07, -0.03], [0, 0, 0], [0.98, 0.7, 0.9]);  // hair at the back
  // helmet shell (vintage open-face)
  const shell = new THREE.SphereGeometry(0.135, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.55);
  part(head, 'helmet', shell, [0, 0.105, 0.0], [-0.12, 0, 0], [1, 1.02, 1.08]);
  part(head, 'stripe', new THREE.SphereGeometry(0.1365, 6, 14, -0.12, 0.24, 0, Math.PI * 0.56), [0, 0.105, 0], [-0.12, 0, 0], [1, 1.02, 1.08]);
  part(head, 'leatherDark', tor(0.136, 0.011, 6, 20, Math.PI * 0.9), [0, 0.085, -0.01], [Math.PI / 2 - 0.12, 0, Math.PI * 1.05], [1.0, 1.08, 1]); // rear rim
  part(head, 'helmet', box(0.17, 0.012, 0.05, 0.005), [0, 0.165, 0.14], [0.35, 0, 0]);      // visor peak
  for (const s of [1, -1]) {
    part(head, 'leatherDark', box(0.02, 0.08, 0.055, 0.008), [0.112 * s, 0.05, 0.0], [0, 0, 0.12 * s]); // ear flaps
    part(head, 'leatherDark', box(0.01, 0.06, 0.014, 0.004), [0.07 * s, 0.0, 0.065], [0.5, 0, -0.5 * s]); // chin strap
  }
  // goggles resting on the helmet front
  const gog = new THREE.Group(); gog.name = 'goggles'; gog.position.set(0, 0.175, 0.105); gog.rotation.x = -0.55; head.add(gog);
  bones.goggles = gog;
  part(gog, 'leatherDark', tor(0.132, 0.012, 6, 30, Math.PI * 1.2), [0, -0.035, -0.09], [Math.PI / 2, 0, -Math.PI * 0.1], [1, 1.12, 1]);
  for (const s of [1, -1]) {
    part(gog, 'chrome', tor(0.032, 0.009, 8, 18), [0.042 * s, 0, 0.012], [0, 0, 0]);
    part(gog, 'lens', cyl(0.031, 0.031, 0.01, 18), [0.042 * s, 0, 0.012], [Math.PI / 2, 0, 0]);
  }
  part(gog, 'leatherDark', box(0.03, 0.012, 0.012, 0.004), [0, 0, 0.005]);
  // eyes (separate meshes so they can blink)
  const eyes = [];
  for (const s of [1, -1]) {
    const e = new THREE.Mesh(new THREE.SphereGeometry(0.0125, 8, 6), mats.eye);
    e.position.set(0.038 * s, 0.108, 0.104); e.scale.set(1, 1.25, 0.7);
    head.add(e); eyes.push(e);
  }

  // --- arms ------------------------------------------------------------------------------
  for (const L of ['L', 'R']) {
    const s = L === 'L' ? 1 : -1;
    const arm = bones['arm' + L], fore = bones['fore' + L], hand = bones['hand' + L];
    part(arm, 'jacket', sph(0.072, 12, 10), [0, -0.01, 0]);
    part(arm, 'jacket', cap(0.064, DIM.upperArm - 0.08), [0, -DIM.upperArm / 2, 0]);
    part(arm, 'reflect', cyl(0.066, 0.066, 0.025, 14, true), [0, -0.1, 0]);
    part(fore, 'jacket', cap(0.055, DIM.foreArm - 0.08), [0, -DIM.foreArm / 2 + 0.01, 0]);
    part(fore, 'jacketDark', cyl(0.058, 0.058, 0.04, 14), [0, -DIM.foreArm + 0.04, 0]);
    // gloved hand (origin at wrist)
    part(hand, 'leatherDark', box(0.06, 0.09, 0.085, 0.025), [0, -0.05, 0.005]);
    part(hand, 'leatherDark', cap(0.016, 0.04, 6), [0.03 * s, -0.04, 0.035], [0.4, 0, 0.5 * s]); // thumb
    part(hand, 'leatherDark', box(0.055, 0.05, 0.07, 0.02), [0, -0.105, 0.012], [0.35, 0, 0]);     // fingers
  }

  // --- messenger bag (right hip, behind) -------------------------------------------------
  const bagPivot = new THREE.Group(); bagPivot.name = 'bag'; bagPivot.position.set(-0.13, 0.1, -0.1); pelvis.add(bagPivot);
  part(bagPivot, 'leatherDark', box(0.1, 0.25, 0.3, 0.03), [-0.07, -0.1, -0.02], [0, 0.0, 0.05]);
  part(bagPivot, 'leather', box(0.11, 0.15, 0.31, 0.02), [-0.075, -0.03, -0.02], [0, 0, 0.05]);     // flap
  part(bagPivot, 'brass', box(0.012, 0.04, 0.03, 0.004), [-0.13, -0.09, -0.02]);
  part(bagPivot, 'reflect', box(0.112, 0.02, 0.31, 0.005), [-0.075, -0.075, -0.02], [0, 0, 0.05]);

  // --- belt lantern (left hip) -------------------------------------------------------------
  const lanternPivot = new THREE.Group(); lanternPivot.name = 'lantern'; lanternPivot.position.set(0.215, 0.05, 0.04); pelvis.add(lanternPivot);
  part(lanternPivot, 'brass', tor(0.022, 0.005, 6, 14), [0, 0, 0], [0, Math.PI / 2, 0]);
  part(lanternPivot, 'metalDark', cyl(0.025, 0.045, 0.03, 12), [0, -0.035, 0]);   // cap
  part(lanternPivot, 'metalDark', cyl(0.048, 0.048, 0.012, 12), [0, -0.055, 0]);
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2 + Math.PI / 4;
    part(lanternPivot, 'metalDark', box(0.008, 0.1, 0.008, 0.002), [Math.cos(a) * 0.04, -0.11, Math.sin(a) * 0.04]);
  }
  part(lanternPivot, 'metalDark', cyl(0.05, 0.042, 0.02, 12), [0, -0.165, 0]);    // base
  const glass = new THREE.Mesh(cyl(0.034, 0.034, 0.09, 14), mats.glow);
  glass.position.set(0, -0.11, 0); lanternPivot.add(glass);
  const flame = new THREE.Mesh(new THREE.SphereGeometry(0.012, 8, 6), mats.flame);
  flame.scale.set(1, 1.8, 1); flame.position.set(0, -0.115, 0); lanternPivot.add(flame);
  const light = new THREE.PointLight('#ffb35a', 0, 9, 2);
  light.position.set(0, -0.11, 0.02); light.castShadow = false; lanternPivot.add(light);

  // --- scarf tail (2-segment chain from the back of the neck) -----------------------------
  const scarf1 = new THREE.Group(); scarf1.name = 'scarf1'; scarf1.position.set(0.03, 0.0, -0.06); neck.add(scarf1);
  const scarf2 = new THREE.Group(); scarf2.name = 'scarf2'; scarf2.position.set(0, -0.14, 0); scarf1.add(scarf2);
  part(scarf1, 'scarf', box(0.06, 0.16, 0.018, 0.008), [0, -0.07, 0]);
  part(scarf2, 'scarf', box(0.055, 0.16, 0.016, 0.008), [0, -0.07, 0]);
  part(scarf2, 'cream', box(0.056, 0.02, 0.017, 0.004), [0, -0.13, 0]);

  // --- baton (light baton: holstered on the back, drawn into the right hand to fight) -----
  const baton = new THREE.Group(); baton.name = 'baton';
  part(baton, 'leatherDark', cyl(0.016, 0.018, 0.16, 10), [0, 0.0, 0]);
  part(baton, 'brass', cyl(0.02, 0.02, 0.02, 10), [0, 0.09, 0]);
  part(baton, 'metalDark', cyl(0.012, 0.014, 0.34, 10), [0, 0.27, 0]);
  part(baton, 'brass', cyl(0.018, 0.012, 0.03, 10), [0, 0.45, 0]);
  const tipMesh = new THREE.Mesh(new THREE.SphereGeometry(0.026, 12, 8), mats.tip);
  tipMesh.position.set(0, 0.48, 0); baton.add(tipMesh);
  const tip = new THREE.Object3D(); tip.name = 'weaponTip'; tip.position.set(0, 0.5, 0); baton.add(tip);
  const holster = new THREE.Group(); holster.name = 'holster'; holster.position.set(-0.11, 0.27, -0.165); holster.rotation.set(-0.12, 0, -2.6); chest.add(holster);
  const grip = new THREE.Group(); grip.name = 'grip'; grip.position.set(0, -0.075, 0.02); grip.rotation.set(Math.PI / 2, 0, 0); bones.handR.add(grip);
  holster.add(baton);

  // --- merge collected parts --------------------------------------------------------------
  const meshes = [];
  for (const { bone, matKey, geos } of parts.values()) {
    const geo = geos.length === 1 ? geos[0] : mergeGeometries(geos, false);
    if (geos.length > 1) for (const g of geos) g.dispose();
    geo.computeBoundingSphere();
    const m = new THREE.Mesh(geo, mats[matKey]);
    const r = geo.boundingSphere.radius;
    m.castShadow = r > 0.06; m.receiveShadow = true;
    m.userData.shadowSize = r;
    m.name = bone.name + ':' + matKey;
    bone.add(m); meshes.push(m);
  }
  for (const m of [glass, tipMesh, ...eyes]) { m.castShadow = false; meshes.push(m); }
  flame.castShadow = false; meshes.push(flame);

  return {
    root, body, bones, mats, eyes, meshes,
    lantern: { pivot: lanternPivot, glass, flame, light },
    bag: bagPivot,
    scarf: [scarf1, scarf2],
    baton: { object: baton, tip, tipMesh, holster, grip },
    dispose() {
      for (const m of meshes) m.geometry.dispose();
      for (const k of mats._owned) mats[k].dispose();
      for (const k of mats._fallback) mats[k].dispose();
      light.dispose?.();
      root.removeFromParent();
    },
  };
}
