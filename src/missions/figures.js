// Procedural story characters: Ettore the Laternenanzünder (long coat, hat, lighting pole with a live flame),
// Pater Anselm (cassock) and rescue citizens (crouched, frightened). Simple stylised low-poly rigs with
// procedural idle animation (breathing, head tracking, pole sway, waving / cowering).
import * as THREE from 'three';

const _v = new THREE.Vector3();

function mat(color, opts = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: opts.rough ?? 0.8, metalness: opts.metal ?? 0, emissive: opts.emissive ?? '#000000', emissiveIntensity: opts.ei ?? 1, flatShading: opts.flat ?? false });
}
function lathe(profile, seg = 14) {
  return new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), seg);
}

const PALETTES = {
  ettore: { coat: '#2f3b33', coat2: '#3a2a1f', pants: '#2a2622', skin: '#e0b391', hair: '#e8e4dc', hat: '#1f1d1b', scarf: '#9a3b2a', shoe: '#1a1512' },
  anselm: { coat: '#141418', coat2: '#141418', pants: '#141418', skin: '#e4bc9c', hair: '#8b8580', hat: null, scarf: '#d8c890', shoe: '#111' },
  lucia: { coat: '#c46a5a', coat2: '#e8d6b8', pants: '#5a4a44', skin: '#f0c6a4', hair: '#5a3220', hat: null, scarf: '#f3e0a0', shoe: '#3a2a22' },
  citizen: { coat: '#5d6f8a', coat2: '#d9cbb0', pants: '#3b3a40', skin: '#d8a888', hair: '#3a2a20', hat: null, scarf: '#c9a24a', shoe: '#2a2220' },
};

/**
 * Build a character. kind: 'ettore' | 'anselm' | 'lucia' | 'citizen'.
 * Returns {group, update(dt, t, lookAt?), setState(s), dispose(), height}
 */
export function buildFigure(kind = 'citizen', opts = {}) {
  const P = { ...(PALETTES[kind] || PALETTES.citizen), ...(opts.palette || {}) };
  const mats = [];
  const M = (c, o) => { const m = mat(c, o); mats.push(m); return m; };
  const geos = [];
  const G = (g) => { geos.push(g); return g; };
  const group = new THREE.Group(); group.name = 'figure_' + kind;
  const body = new THREE.Group(); group.add(body);
  const longCoat = kind === 'ettore' || kind === 'anselm';
  const female = kind === 'lucia';
  const tall = kind === 'ettore' ? 1.0 : kind === 'lucia' ? 0.92 : 0.97;
  body.scale.setScalar(tall);

  // legs
  const legGeo = G(new THREE.CylinderGeometry(0.075, 0.065, 0.82, 8)); legGeo.translate(0, -0.41, 0);
  const shoeGeo = G(new THREE.BoxGeometry(0.12, 0.08, 0.26)); shoeGeo.translate(0, -0.84, 0.05);
  const legs = [];
  for (const s of [-1, 1]) {
    const hip = new THREE.Group(); hip.position.set(0.1 * s, 0.9, 0);
    hip.add(new THREE.Mesh(legGeo, M(P.pants)), new THREE.Mesh(shoeGeo, M(P.shoe)));
    body.add(hip); legs.push(hip);
  }
  // torso / coat
  const coatProfile = longCoat
    ? [[0.001, 0.28], [0.34, 0.3], [0.3, 0.7], [0.25, 1.05], [0.24, 1.3], [0.27, 1.42], [0.16, 1.52], [0.001, 1.53]]
    : female
      ? [[0.001, 0.55], [0.36, 0.56], [0.27, 0.86], [0.2, 1.05], [0.23, 1.3], [0.24, 1.42], [0.15, 1.5], [0.001, 1.51]]
      : [[0.001, 0.82], [0.24, 0.83], [0.23, 1.05], [0.25, 1.3], [0.26, 1.42], [0.16, 1.5], [0.001, 1.51]];
  const torso = new THREE.Mesh(G(lathe(coatProfile, 16)), M(P.coat, { rough: 0.92 }));
  torso.scale.z = 0.78; body.add(torso);
  // coat front trim / buttons
  if (longCoat) {
    const trim = new THREE.Mesh(G(new THREE.BoxGeometry(0.05, 1.1, 0.02)), M(kind === 'anselm' ? '#2a2a30' : '#b08a3a', { metal: 0.6, rough: 0.4 }));
    trim.position.set(0, 0.9, 0.235); body.add(trim);
  }
  // scarf / collar
  const scarf = new THREE.Mesh(G(new THREE.TorusGeometry(0.15, 0.055, 6, 14)), M(P.scarf));
  scarf.rotation.x = Math.PI / 2; scarf.position.y = 1.5; body.add(scarf);
  // arms
  const armGeo = G(new THREE.CylinderGeometry(0.065, 0.055, 0.62, 8)); armGeo.translate(0, -0.31, 0);
  const handGeo = G(new THREE.SphereGeometry(0.06, 8, 6)); handGeo.translate(0, -0.65, 0);
  const arms = [];
  for (const s of [-1, 1]) {
    const sh = new THREE.Group(); sh.position.set(0.28 * s, 1.42, 0);
    sh.add(new THREE.Mesh(armGeo, M(P.coat, { rough: 0.92 })), new THREE.Mesh(handGeo, M(P.skin)));
    sh.rotation.z = 0.12 * s;
    body.add(sh); arms.push(sh);
  }
  // head
  const neck = new THREE.Group(); neck.position.y = 1.55; body.add(neck);
  const head = new THREE.Mesh(G(new THREE.SphereGeometry(0.13, 14, 10)), M(P.skin, { rough: 0.7 }));
  head.scale.set(0.95, 1.1, 1); head.position.y = 0.13; neck.add(head);
  const nose = new THREE.Mesh(G(new THREE.ConeGeometry(0.025, 0.06, 6)), M(P.skin));
  nose.rotation.x = Math.PI / 2; nose.position.set(0, 0.12, 0.13); neck.add(nose);
  const eyeGeo = G(new THREE.SphereGeometry(0.014, 6, 4));
  const eyeMat = M('#1a1410', { rough: 0.3 });
  for (const s of [-1, 1]) { const e = new THREE.Mesh(eyeGeo, eyeMat); e.position.set(0.045 * s, 0.16, 0.115); neck.add(e); }
  // hair / beard
  const hairMat = M(P.hair, { rough: 0.95 });
  const hair = new THREE.Mesh(G(new THREE.SphereGeometry(0.138, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55)), hairMat);
  hair.position.y = 0.15; hair.rotation.x = -0.25; neck.add(hair);
  if (kind === 'ettore') {
    const beard = new THREE.Mesh(G(new THREE.SphereGeometry(0.11, 10, 8)), hairMat);
    beard.scale.set(1, 1.15, 0.7); beard.position.set(0, 0.02, 0.07); neck.add(beard);
    const moust = new THREE.Mesh(G(new THREE.TorusGeometry(0.05, 0.018, 5, 10, Math.PI)), hairMat);
    moust.position.set(0, 0.085, 0.125); moust.rotation.z = Math.PI; neck.add(moust);
  }
  if (female) {
    const bun = new THREE.Mesh(G(new THREE.SphereGeometry(0.07, 8, 6)), hairMat); bun.position.set(0, 0.24, -0.1); neck.add(bun);
    const long = new THREE.Mesh(G(new THREE.CylinderGeometry(0.1, 0.13, 0.25, 10, 1, true)), hairMat); long.position.set(0, 0.06, -0.05); neck.add(long);
  }
  if (P.hat) {
    const hatMat = M(P.hat, { rough: 0.85 });
    const brim = new THREE.Mesh(G(new THREE.CylinderGeometry(0.24, 0.24, 0.02, 18)), hatMat); brim.position.y = 0.24;
    const crown = new THREE.Mesh(G(new THREE.CylinderGeometry(0.13, 0.145, 0.17, 16)), hatMat); crown.position.y = 0.33;
    const band = new THREE.Mesh(G(new THREE.CylinderGeometry(0.147, 0.147, 0.035, 16)), M('#8a5a2a')); band.position.y = 0.27;
    neck.add(brim, crown, band);
  }
  if (kind === 'anselm') {
    const collar = new THREE.Mesh(G(new THREE.BoxGeometry(0.06, 0.04, 0.02)), M('#ffffff')); collar.position.set(0, -0.02, 0.135); neck.add(collar);
  }

  // Ettore's lighting pole with a flame + small hand lantern
  let flame = null, flameMat = null, pole = null, glow = null;
  if (kind === 'ettore') {
    pole = new THREE.Group();
    const stick = new THREE.Mesh(G(new THREE.CylinderGeometry(0.018, 0.022, 2.5, 6)), M('#4a3524', { rough: 0.7 }));
    stick.position.y = 1.0;
    const hook = new THREE.Mesh(G(new THREE.TorusGeometry(0.07, 0.012, 5, 10, Math.PI * 1.3)), M('#b89040', { metal: 0.8, rough: 0.35 }));
    hook.position.set(0.05, 2.28, 0); hook.rotation.z = -0.4;
    const cup = new THREE.Mesh(G(new THREE.CylinderGeometry(0.035, 0.025, 0.07, 8)), M('#b89040', { metal: 0.8, rough: 0.35 }));
    cup.position.y = 2.27;
    flameMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffb040').multiplyScalar(3), toneMapped: false, fog: false }); mats.push(flameMat);
    flame = new THREE.Mesh(G(new THREE.ConeGeometry(0.04, 0.14, 7)), flameMat); flame.position.y = 2.37;
    pole.add(stick, hook, cup, flame);
    pole.position.set(0, -0.55, 0.05); pole.rotation.x = -0.08;
    arms[0].add(pole);
    arms[0].rotation.x = -0.35;
    // belt lantern
    const lant = new THREE.Group();
    const frame = new THREE.Mesh(G(new THREE.CylinderGeometry(0.06, 0.07, 0.15, 6)), M('#3a3026', { metal: 0.5, rough: 0.5 }));
    const glass = new THREE.Mesh(G(new THREE.CylinderGeometry(0.05, 0.06, 0.11, 6)), (() => { const m = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffc060').multiplyScalar(2.2), toneMapped: false }); mats.push(m); return m; })());
    lant.add(frame, glass); lant.position.set(0.3, 0.85, 0.08);
    body.add(lant);
    // soft glow sprite around the flame
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g2 = c.getContext('2d'); const gr = g2.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,220,150,1)'); gr.addColorStop(0.3, 'rgba(255,160,60,0.45)'); gr.addColorStop(1, 'rgba(255,120,40,0)');
    g2.fillStyle = gr; g2.fillRect(0, 0, 64, 64);
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    const sm = new THREE.SpriteMaterial({ map: tex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, toneMapped: false, fog: false }); mats.push(sm);
    glow = new THREE.Sprite(sm); glow.scale.setScalar(0.9); glow.position.y = 2.37; pole.add(glow);
    glow.userData.tex = tex;
  }
  if (kind === 'anselm') {
    // little book in hand
    const book = new THREE.Mesh(G(new THREE.BoxGeometry(0.14, 0.03, 0.2)), M('#5a1e1a')); book.position.set(0, -0.64, 0.06); arms[0].add(book);
  }

  group.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = false; } });

  const state = { mode: opts.mode || 'idle', t: Math.random() * 10, yaw: 0, alpha: 1 };
  const fig = {
    group, kind, height: 1.75 * tall, state,
    setState(s) { state.mode = s; },
    update(dt, t, lookAt) {
      state.t += dt;
      const tt = state.t;
      const breath = Math.sin(tt * 1.6) * 0.012;
      torso.scale.y = 1 + breath; neck.position.y = 1.55 + breath * 1.5;
      // turn towards lookAt (body yaw slowly, head faster)
      if (lookAt) {
        _v.copy(lookAt).sub(group.position);
        const wrap = (a) => ((a + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
        const want = Math.atan2(_v.x, _v.z);
        let d = wrap(want - group.rotation.y);
        // body turns slowly towards the player, the head leads
        if (state.mode !== 'cower' && Math.abs(d) > 0.5) group.rotation.y = wrap(group.rotation.y + Math.sign(d) * Math.min(Math.abs(d) - 0.45, dt * 2.2));
        d = THREE.MathUtils.clamp(wrap(want - group.rotation.y), -1.1, 1.1);
        neck.rotation.y += (d - neck.rotation.y) * Math.min(1, dt * 4);
      } else neck.rotation.y *= 1 - Math.min(1, dt * 2);
      if (state.mode === 'cower') {
        body.position.y = -0.38; body.rotation.x = 0.25;
        legs[0].rotation.x = -1.3; legs[1].rotation.x = -1.1;
        arms[0].rotation.x = -2.2 + Math.sin(tt * 18) * 0.05; arms[1].rotation.x = -2.0 + Math.sin(tt * 17) * 0.05;
        arms[0].rotation.z = -0.5; arms[1].rotation.z = 0.5;
        neck.rotation.x = 0.35;
      } else if (state.mode === 'wave') {
        body.position.y = 0; body.rotation.x = 0;
        legs[0].rotation.x = legs[1].rotation.x = 0;
        arms[0].rotation.x = -2.6; arms[0].rotation.z = -0.4 + Math.sin(tt * 9) * 0.35;
        neck.rotation.x = -0.1;
      } else if (state.mode === 'cheer') {
        body.position.y = Math.abs(Math.sin(tt * 7)) * 0.12; body.rotation.x = 0;
        legs[0].rotation.x = legs[1].rotation.x = 0;
        arms[0].rotation.x = -2.8; arms[1].rotation.x = -2.8; arms[0].rotation.z = -0.3; arms[1].rotation.z = 0.3;
      } else {
        body.position.y = 0; body.rotation.x = 0;
        legs[0].rotation.x = legs[1].rotation.x = 0;
        arms[1].rotation.x = Math.sin(tt * 0.8) * 0.05; arms[1].rotation.z = 0.12;
        if (kind !== 'ettore') { arms[0].rotation.x = Math.sin(tt * 0.8 + 1) * 0.05; arms[0].rotation.z = -0.12; }
        else { arms[0].rotation.x = -0.35; arms[0].rotation.z = -0.12; }
        neck.rotation.x = Math.sin(tt * 0.5) * 0.04;
      }
      if (pole) {
        pole.rotation.z = Math.sin(tt * 1.1) * 0.03;
        const fl = 0.85 + Math.sin(tt * 23) * 0.08 + Math.sin(tt * 37) * 0.06;
        flame.scale.set(fl, 1 + (fl - 0.85) * 2, fl);
        glow.material.opacity = 0.75 + (fl - 0.85) * 1.5;
      }
    },
    setOpacity(a) {
      state.alpha = a;
      for (const m of mats) { m.transparent = a < 1; m.opacity = a; }
    },
    dispose() {
      group.parent?.remove(group);
      for (const g of geos) g.dispose();
      for (const m of mats) m.dispose();
      glow?.userData.tex?.dispose();
    },
  };
  return fig;
}
