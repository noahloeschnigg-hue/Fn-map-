// Temporary placeholder scene, shown only while no 'world' service exists,
// so the renderer can be verified on its own. Removed as soon as a world appears.
import * as THREE from 'three';

export function createTestScene(renderer) {
  const group = new THREE.Group();
  group.name = 'RendererTestScene';

  // Cobblestone-ish ground (procedural canvas texture)
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#b9a58a'; ctx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
    const ox = (y % 2) * 16;
    const l = 55 + Math.random() * 20;
    ctx.fillStyle = `hsl(${30 + Math.random() * 10}, 22%, ${l}%)`;
    ctx.beginPath();
    ctx.roundRect(x * 32 + ox + 2 - 16, y * 32 + 2, 28, 28, 7);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(20, 20);
  tex.anisotropy = renderer.capabilities.getMaxAnisotropy?.() ? Math.min(8, renderer.capabilities.getMaxAnisotropy()) : 1;
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(80, 80),
    new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9 }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  group.add(ground);

  // A few pastel blocks + a glowing lantern to show off shadows and bloom
  const colors = ['#efe3c8', '#e8a45c', '#f2c27b', '#d9b8a0', '#c9d6c3'];
  for (let i = 0; i < 9; i++) {
    const h = 3 + (i % 3) * 1.5;
    const m = new THREE.Mesh(
      new THREE.BoxGeometry(4, h, 4),
      new THREE.MeshStandardMaterial({ color: colors[i % colors.length], roughness: 0.8 }),
    );
    const a = (i / 9) * Math.PI * 2;
    m.position.set(Math.cos(a) * 17, h / 2, Math.sin(a) * 17);
    m.castShadow = m.receiveShadow = true;
    group.add(m);
  }
  const cube = new THREE.Mesh(
    new THREE.BoxGeometry(1.6, 1.6, 1.6),
    new THREE.MeshStandardMaterial({ color: '#f4efe6', roughness: 0.35, metalness: 0.1 }),
  );
  cube.position.set(0, 1.4, 0);
  cube.castShadow = true;
  group.add(cube);
  const orb = new THREE.Mesh(
    new THREE.SphereGeometry(0.35, 24, 16),
    new THREE.MeshStandardMaterial({ color: '#ffb35a', emissive: '#ffb35a', emissiveIntensity: 6 }),
  );
  orb.position.set(2.5, 2.2, 1.5);
  group.add(orb);

  const hemi = new THREE.HemisphereLight('#ffe9c4', '#6b5a48', 1.2);
  group.add(hemi);
  const sun = new THREE.DirectionalLight('#ffd49a', 3.2);
  sun.position.set(18, 22, 10);
  sun.castShadow = true;
  sun.shadow.camera.left = sun.shadow.camera.bottom = -25;
  sun.shadow.camera.right = sun.shadow.camera.top = 25;
  sun.shadow.camera.far = 80;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.03;
  group.add(sun, sun.target);
  const point = new THREE.PointLight('#ffb35a', 8, 10, 2);
  point.position.copy(orb.position);
  group.add(point);

  return {
    group,
    sun,
    update(t) {
      cube.rotation.y = t * 0.6;
      cube.position.y = 1.4 + Math.sin(t * 1.3) * 0.25;
      orb.position.y = 2.2 + Math.sin(t * 2) * 0.2;
      point.position.copy(orb.position);
    },
    dispose() {
      group.traverse((o) => {
        if (o.isMesh) { o.geometry.dispose(); o.material.map?.dispose(); o.material.dispose(); }
        if (o.isLight && o.shadow?.map) o.shadow.map.dispose();
      });
      group.removeFromParent();
    },
  };
}
