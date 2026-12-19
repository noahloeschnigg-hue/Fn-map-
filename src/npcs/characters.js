// The named townsfolk: Signora Rosa (baker), Kurt (mechanic), Bürgermeisterin Adler (mayor),
// Der Laternenanzünder (mysterious lamplighter) and Benedetto the street musician. Built with RigBuilder.
import * as THREE from 'three';
import { RigBuilder, body } from './rig.js';
import { mat } from './util.js';

function glowMat(color, intensity = 3) {
  return new THREE.MeshStandardMaterial({ color: 0x111111, emissive: new THREE.Color(color), emissiveIntensity: intensity, roughness: 0.4 });
}

export function buildRosa() {
  const B = new RigBuilder();
  const o = { skin: '#efc3a0', shirt: '#d97b7b', pants: '#c0504d', hair: '#3a2418', skirt: true, width: 1.22, belly: 0.05, hairStyle: 'bun', shoes: '#3a2a20' };
  body(B, o);
  // long dress skirt
  B.add('hips', new THREE.LatheGeometry([[0, 0], [0.3, 0], [0.27, 0.15], [0.22, 0.35], [0.19, 0.5], [0, 0.51]].map(([r, y]) => new THREE.Vector2(r, y)), 16), mat(0, 0.45, 0, 0, 0, 0, 1.15, 1, 0.92), '#c0504d');
  // apron (front panel + bib) white with lace edge
  B.add('hips', new THREE.CylinderGeometry(0.3, 0.33, 0.5, 14, 1, true, -0.95, 1.9), mat(0, 0.72, 0.012, 0, 0, 0, 1.18, 1, 0.97), '#f6f2ea');
  B.add('spine', new THREE.BoxGeometry(0.24, 0.24, 0.02), mat(0, 1.18, 0.17, -0.08, 0, 0), '#f6f2ea');
  B.add('spine', new THREE.TorusGeometry(0.19, 0.008, 4, 16), mat(0, 1.0, 0, Math.PI / 2, 0, 0, 1.15, 0.82, 1), '#f6f2ea');
  // rosy cheeks, flour smudge
  for (const s of [1, -1]) B.add('head', new THREE.SphereGeometry(0.022, 6, 4), mat(0.06 * s, 1.598, 0.076, 0, 0, 0, 1, 0.7, 0.5), '#e99a8a');
  B.add('head', new THREE.SphereGeometry(0.015, 6, 4), mat(-0.03, 1.69, 0.09, 0, 0, 0, 1.5, 0.6, 0.4), '#f8f6f0');
  // baker's toque
  B.add('head', new THREE.CylinderGeometry(0.1, 0.1, 0.08, 14), mat(0, 1.72, -0.01), '#fbfaf6');
  B.add('head', new THREE.SphereGeometry(0.13, 12, 8), mat(0, 1.81, -0.01, 0, 0, 0, 1, 0.65, 1), '#fbfaf6');
  // basket with bread on the left forearm
  B.add('faL', new THREE.CylinderGeometry(0.15, 0.12, 0.12, 12, 1, true), mat(0.33, 0.98, 0.08), '#9a6a35');
  B.add('faL', new THREE.CylinderGeometry(0.12, 0.12, 0.01, 12), mat(0.33, 0.925, 0.08), '#7a5028');
  B.add('faL', new THREE.TorusGeometry(0.14, 0.012, 4, 12, Math.PI), mat(0.33, 1.03, 0.08, 0, Math.PI / 2, 0), '#7a5028');
  for (let k = 0; k < 3; k++) B.add('faL', new THREE.CapsuleGeometry(0.035, 0.17, 3, 8), mat(0.3 + k * 0.03, 1.05, 0.04 + k * 0.04, 0.3, 0.4 * k, 1.2), '#d89a4a');
  return B.build();
}

export function buildKurt() {
  const B = new RigBuilder();
  const blue = '#2f5d8a';
  const o = { skin: '#d9a07a', shirt: blue, pants: blue, hair: '#5a4a3c', width: 1.12, belly: 0.03, hairStyle: 'short', shoes: '#2a2018', sleeves: blue, hands: '#c8906a' };
  body(B, o);
  // overall straps & bib pocket, rolled sleeves (forearms bare)
  B.add('spine', new THREE.BoxGeometry(0.2, 0.2, 0.02), mat(0, 1.16, 0.12), '#284f78');
  for (const s of [1, -1]) B.add('spine', new THREE.BoxGeometry(0.04, 0.36, 0.03), mat(0.09 * s, 1.3, 0.1, -0.15, 0, 0), '#1f3f60');
  for (const s of [1, -1]) B.add('faR'.replace('R', s > 0 ? 'L' : 'R'), new THREE.CylinderGeometry(0.05, 0.05, 0.06, 8), mat(0.225 * s, 1.12, 0), '#284f78');
  // oil stains, red rag in pocket
  B.add('thL', new THREE.SphereGeometry(0.03, 5, 4), mat(0.12, 0.7, 0.06, 0, 0, 0, 1, 1.4, 0.4), '#1a1a1a');
  B.add('spine', new THREE.SphereGeometry(0.035, 5, 4), mat(-0.07, 1.05, 0.13, 0, 0, 0, 1.3, 1, 0.3), '#1a1a1a');
  B.add('hips', new THREE.BoxGeometry(0.08, 0.14, 0.03), mat(-0.12, 0.88, -0.12, 0, 0, 0.3), '#c0392b');
  // neckerchief, moustache, flat cap
  B.add('spine', new THREE.ConeGeometry(0.07, 0.1, 6), mat(0, 1.43, 0.06, Math.PI, 0, 0, 1, 1, 0.5), '#c0392b');
  B.add('head', new THREE.BoxGeometry(0.09, 0.022, 0.025), mat(0, 1.578, 0.098), '#4a3a2c');
  B.add('head', new THREE.SphereGeometry(0.12, 12, 6, 0, Math.PI * 2, 0, Math.PI * 0.5), mat(0, 1.68, -0.005, 0, 0, 0, 1, 0.5, 1.05), '#5e5a52');
  B.add('head', new THREE.CylinderGeometry(0.11, 0.11, 0.012, 12, 1, false, -Math.PI * 0.35, Math.PI * 0.7), mat(0, 1.685, 0.06, 0.15, 0, 0, 1, 1, 1.25), '#4e4a44');
  // wrench in the right hand (prop bone)
  B.add('prop', new THREE.BoxGeometry(0.025, 0.28, 0.012), mat(-0.235, 0.83, 0.06, 0.25, 0, 0), '#b8bcc0');
  B.add('prop', new THREE.TorusGeometry(0.03, 0.012, 4, 8, Math.PI * 1.5), mat(-0.235, 0.69, 0.025, 0, Math.PI / 2, 0), '#b8bcc0');
  return B.build();
}

export function buildAdler() {
  const B = new RigBuilder();
  const navy = '#24304a';
  const o = { skin: '#f0cdb0', shirt: navy, pants: navy, hair: '#b9b4ab', skirt: true, width: 0.98, hairStyle: 'bob', shoes: '#151515', legs: '#d9b9a0' };
  body(B, o);
  B.add('hips', new THREE.LatheGeometry([[0, 0], [0.21, 0], [0.19, 0.2], [0.165, 0.45], [0, 0.46]].map(([r, y]) => new THREE.Vector2(r, y)), 14), mat(0, 0.5, 0, 0, 0, 0, 1, 1, 0.8), navy);
  // blouse collar, mayoral chain with medallion
  B.add('spine', new THREE.ConeGeometry(0.075, 0.12, 8, 1, true), mat(0, 1.45, 0.03, Math.PI, 0, 0, 1, 1, 0.6), '#f4f1ea');
  B.add('spine', new THREE.TorusGeometry(0.13, 0.012, 5, 24), mat(0, 1.33, 0.05, Math.PI / 2 - 0.5, 0, 0, 1, 1.25, 1), '#d4a640');
  B.add('spine', new THREE.CylinderGeometry(0.045, 0.045, 0.012, 16), mat(0, 1.2, 0.135, Math.PI / 2 - 0.1, 0, 0), '#e8bd55');
  // glasses
  for (const s of [1, -1]) B.add('head', new THREE.TorusGeometry(0.024, 0.004, 4, 12), mat(0.037 * s, 1.636, 0.103), '#202020');
  B.add('head', new THREE.BoxGeometry(0.02, 0.004, 0.004), mat(0, 1.64, 0.104), '#202020');
  B.add('head', new THREE.BoxGeometry(0.04, 0.012, 0.01), mat(0, 1.565, 0.094), '#a0453f');
  // folder in the left hand
  B.add('faL', new THREE.BoxGeometry(0.03, 0.3, 0.22), mat(0.27, 0.9, 0.06, 0, 0, 0.1), '#7a2e2e');
  return B.build();
}

export function buildLamplighter() {
  const B = new RigBuilder();
  const coat = '#1f1d26';
  const o = { skin: '#d8cbbd', shirt: coat, pants: '#26232c', hair: '#3a3a40', width: 0.95, hairStyle: 'short', shoes: '#0e0e10', sleeves: coat, eyes: '#ffb347', brows: '#555' };
  body(B, o);
  // long coat (to the knees) with flaring skirt
  B.add('hips', new THREE.LatheGeometry([[0.17, 0.5], [0.2, 0.3], [0.25, 0.0], [0.24, -0.02]].map(([r, y]) => new THREE.Vector2(r, y)), 14), mat(0, 0.42, 0, 0, 0, 0, 1, 1, 0.85), coat);
  B.add('spine', new THREE.CylinderGeometry(0.11, 0.17, 0.16, 12, 1, true), mat(0, 1.47, -0.01), coat); // high collar
  B.add('spine', new THREE.TorusGeometry(0.1, 0.03, 6, 14), mat(0, 1.47, 0.0, Math.PI / 2, 0, 0), '#7a1f2a'); // scarf
  B.add('spine', new THREE.BoxGeometry(0.06, 0.3, 0.02), mat(0.06, 1.28, 0.13, 0, 0, 0.1), '#7a1f2a');
  for (let k = 0; k < 4; k++) B.add('spine', new THREE.SphereGeometry(0.012, 6, 4), mat(-0.04, 1.06 + k * 0.1, 0.12), '#c9a24a');
  // top hat
  B.add('head', new THREE.CylinderGeometry(0.2, 0.2, 0.014, 18), mat(0, 1.71, 0), '#141318');
  B.add('head', new THREE.CylinderGeometry(0.105, 0.098, 0.24, 16), mat(0, 1.83, 0), '#141318');
  B.add('head', new THREE.CylinderGeometry(0.1, 0.1, 0.03, 16), mat(0, 1.73, 0), '#6a4a1c');
  // white beard
  B.add('head', new THREE.SphereGeometry(0.06, 8, 6), mat(0, 1.55, 0.065, 0, 0, 0, 1.2, 1.2, 0.8), '#d8d4cc');
  // lamplighter pole in the right hand (prop) with brass hook
  B.add('prop', new THREE.CylinderGeometry(0.012, 0.014, 2.2, 6), mat(-0.235, 1.6, 0.04), '#3a2a1c');
  B.add('prop', new THREE.CylinderGeometry(0.02, 0.02, 0.08, 8), mat(-0.235, 2.7, 0.04), '#b8892e');
  const flame = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 6), glowMat('#ffb347', 6));
  flame.position.set(-0.235, 2.77, 0.04);
  B.addMesh('prop', flame);
  // small lantern in the left hand
  B.add('faL', new THREE.CylinderGeometry(0.004, 0.004, 0.12, 4), mat(0.235, 0.8, 0.02), '#2a2a2a');
  B.add('faL', new THREE.BoxGeometry(0.1, 0.02, 0.1), mat(0.235, 0.73, 0.02), '#b8892e');
  B.add('faL', new THREE.BoxGeometry(0.1, 0.02, 0.1), mat(0.235, 0.58, 0.02), '#b8892e');
  const glass = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.13, 0.075), glowMat('#ffb050', 3.2));
  glass.position.set(0.235, 0.655, 0.02);
  B.addMesh('faL', glass);
  const rig = B.build();
  rig.glows = [flame, glass];
  return rig;
}

export function buildMusician() {
  const B = new RigBuilder();
  const o = { skin: '#e0b090', shirt: '#f2efe6', pants: '#2c2c34', hair: '#2a1c14', width: 1.02, hairStyle: 'short', shoes: '#3a2418' };
  body(B, o);
  // Breton stripes
  for (let k = 0; k < 6; k++) B.add('spine', new THREE.CylinderGeometry(0.176, 0.176, 0.025, 14, 1, true), mat(0, 1.06 + k * 0.06, 0, 0, 0, 0, 1.0, 1, 0.69), '#2a3a6a');
  // beret + moustache + red scarf
  B.add('head', new THREE.SphereGeometry(0.125, 12, 6, 0, Math.PI * 2, 0, Math.PI * 0.4), mat(0.02, 1.69, -0.01, 0, 0, 0.2, 1.05, 0.45, 1.05), '#1c1c22');
  B.add('head', new THREE.BoxGeometry(0.1, 0.022, 0.03), mat(0, 1.58, 0.098), '#2a1c14');
  B.add('spine', new THREE.TorusGeometry(0.075, 0.022, 5, 12), mat(0, 1.47, 0, Math.PI / 2, 0, 0), '#b52a2a');
  // accordion: left box on the left arm, right keyboard on the right, bellows as separate scalable mesh
  B.add('faL', new THREE.BoxGeometry(0.09, 0.32, 0.22), mat(0.12, 1.12, 0.22), '#9a1d22');
  B.add('faR', new THREE.BoxGeometry(0.09, 0.32, 0.22), mat(-0.1, 1.12, 0.22), '#9a1d22');
  B.add('faR', new THREE.BoxGeometry(0.02, 0.28, 0.06), mat(-0.05, 1.12, 0.3), '#f4f1ea');
  for (let k = 0; k < 7; k++) B.add('faR', new THREE.BoxGeometry(0.022, 0.012, 0.035), mat(-0.04, 1.0 + k * 0.04, 0.3), '#151515');
  const bellows = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.3, 0.2, 6, 1, 1), new THREE.MeshStandardMaterial({ color: '#efe3c8', roughness: 0.8 }));
  bellows.position.set(0.0, 1.12, 0.24);
  bellows.castShadow = true;
  const rig = B.build();
  rig.root.add(bellows);
  rig.bellows = bellows;
  // hat on the ground with coins
  const hat = new THREE.Group();
  const hm = new THREE.MeshStandardMaterial({ color: '#2b2622', roughness: 0.9 });
  const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.015, 18), hm); brim.position.y = 0.008;
  const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.11, 0.1, 16, 1, true), hm); crown.position.y = 0.06; crown.rotation.x = Math.PI;
  const coinMat = new THREE.MeshStandardMaterial({ color: '#d9b040', metalness: 0.9, roughness: 0.3 });
  hat.add(brim, crown);
  for (let k = 0; k < 6; k++) {
    const c = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.004, 10), coinMat);
    c.position.set(Math.cos(k * 2.1) * 0.06, 0.02 + k * 0.002, Math.sin(k * 2.1) * 0.06);
    hat.add(c);
  }
  hat.position.set(0.15, 0, 0.75);
  rig.root.add(hat);
  rig.hat = hat; rig.coinMat = coinMat;
  return rig;
}
