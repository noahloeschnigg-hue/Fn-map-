// "Schattenpuppe" – a training dummy (wooden post with a wispy shadow body and glowing eyes).
// Used for testing, the tutorial and the training yard. Registers itself as a combat entity.
import * as THREE from 'three';

let shared = null;
function assets() {
  if (shared) return shared;
  const wood = new THREE.MeshStandardMaterial({ color: '#6b4a2e', roughness: 0.85 });
  const rope = new THREE.MeshStandardMaterial({ color: '#b89a68', roughness: 0.95 });
  const shadow = new THREE.MeshStandardMaterial({ color: '#14111f', roughness: 0.5, metalness: 0.05, emissive: '#2a1f55', emissiveIntensity: 0.35 });
  const eye = new THREE.MeshBasicMaterial({ color: '#c9b6ff' });
  const post = new THREE.CylinderGeometry(0.08, 0.1, 1.9, 8); post.translate(0, 0.95, 0);
  const beam = new THREE.CylinderGeometry(0.06, 0.06, 1.2, 6); beam.rotateZ(Math.PI / 2); beam.translate(0, 1.32, 0);
  const base = new THREE.CylinderGeometry(0.42, 0.5, 0.14, 12); base.translate(0, 0.07, 0);
  const body = new THREE.CapsuleGeometry(0.34, 0.62, 6, 14); body.translate(0, 1.12, 0);
  const head = new THREE.SphereGeometry(0.27, 16, 12); head.scale(1, 1.08, 1); head.translate(0, 1.78, 0);
  const wisp = new THREE.ConeGeometry(0.36, 0.7, 12, 1, true); wisp.rotateX(Math.PI); wisp.translate(0, 0.62, 0);
  const band = new THREE.TorusGeometry(0.35, 0.03, 6, 18); band.rotateX(Math.PI / 2); band.translate(0, 1.0, 0);
  const eyeG = new THREE.SphereGeometry(0.045, 8, 6);
  shared = { wood, rope, shadow, eye, post, beam, base, body, head, wisp, band, eyeG };
  return shared;
}

export function createDummy(game, combat, pos, opts = {}) {
  const A = assets();
  const root = new THREE.Group(); root.name = 'schattenpuppe';
  const pivot = new THREE.Group(); root.add(pivot);       // wobble pivot at the base
  const mats = { shadow: A.shadow.clone(), eye: A.eye.clone() };
  const add = (g, m, cast = true) => { const x = new THREE.Mesh(g, m); x.castShadow = cast; x.receiveShadow = true; pivot.add(x); return x; };
  const baseMesh = new THREE.Mesh(A.base, A.wood); baseMesh.receiveShadow = true; baseMesh.castShadow = true; root.add(baseMesh);
  add(A.post, A.wood); add(A.beam, A.wood); add(A.band, A.rope, false);
  add(A.body, mats.shadow); add(A.head, mats.shadow); add(A.wisp, mats.shadow, false);
  for (const s of [-1, 1]) { const e = new THREE.Mesh(A.eyeG, mats.eye); e.position.set(0.1 * s, 1.82, 0.23); e.scale.set(1, 0.6, 1); pivot.add(e); }
  const p = pos || new THREE.Vector3();
  const world = game.get('world');
  const gy = world?.groundHeight ? world.groundHeight(p.x, p.z) : 0;
  root.position.set(p.x, gy, p.z);
  if (opts.yaw != null) root.rotation.y = opts.yaw;
  game.scene.add(root);

  const wob = { x: 0, z: 0, vx: 0, vz: 0, flash: 0, sq: 0 };
  const ent = {
    name: 'Schattenpuppe', kind: 'dummy', object: root, position: root.position,
    radius: 0.5, height: 1.9, hp: opts.hp ?? 220, maxHp: opts.hp ?? 220, team: 'enemy',
    xp: opts.xp ?? 0, resist: { light: 1.25, physical: 1 }, knockbackScale: 0, respawn: opts.respawn ?? 3,
    onHit(info) {
      const k = info.knockDir || { x: 0, z: 1 };
      const s = Math.min(1.6, info.amount / 25) * (info.dot ? 0.2 : 1);
      wob.vx += k.z * s * 6; wob.vz -= k.x * s * 6;
      wob.flash = info.dot ? Math.max(wob.flash, 0.12) : 1;
      wob.sq = info.dot ? wob.sq : Math.min(1, 0.5 + s * 0.4);
    },
    onDeath() {
      wob.flash = 1.5;
      ent._respawnIn = ent.respawn > 0 ? ent.respawn : -1;
    },
    update(dt, t) {
      if (ent.dead && ent._respawnIn > 0) {
        ent._respawnIn -= dt;
        if (ent._respawnIn <= 0 && !ent.removed) {
          ent.hp = ent.maxHp; ent.dead = false; ent.alive = true;
          pivot.visible = true; pivot.scale.set(0.01, 0.01, 0.01);
          combat.register(ent);
        }
      }
      // spring wobble (rotation around the base)
      wob.vx += (-wob.x * 60 - wob.vx * 6) * dt; wob.vz += (-wob.z * 60 - wob.vz * 6) * dt;
      wob.x += wob.vx * dt; wob.z += wob.vz * dt;
      pivot.rotation.x = wob.x * 0.35; pivot.rotation.z = wob.z * 0.35;
      wob.sq *= Math.exp(-dt * 9);
      const breathe = 1 + Math.sin(t * 2.2) * 0.015;
      if (ent.dead) {
        pivot.scale.multiplyScalar(Math.exp(-dt * 6));
        if (pivot.scale.x < 0.03) pivot.visible = false;
      } else {
        const tgt = breathe;
        const sx = pivot.scale.x + (tgt * (1 + wob.sq * 0.12) - pivot.scale.x) * (1 - Math.exp(-dt * 14));
        const sy = pivot.scale.y + (tgt * (1 - wob.sq * 0.15) - pivot.scale.y) * (1 - Math.exp(-dt * 14));
        pivot.scale.set(sx, sy, sx);
      }
      wob.flash *= Math.exp(-dt * 10);
      const burn = ent.status?.burning > 0 ? 0.5 + 0.3 * Math.sin(t * 20) : 0;
      mats.shadow.emissive.setRGB(0.07 + wob.flash * 1.4 + burn * 0.5, 0.05 + wob.flash * 1.2 + burn * 0.22, 0.16 + wob.flash * 0.9);
      mats.shadow.emissiveIntensity = 0.5 + wob.flash * 1.6;
      const stun = ent.status?.stunned > 0;
      mats.eye.color.set(stun ? '#ffe27a' : ent.status?.scared > 0 ? '#8fd0ff' : '#c9b6ff');
    },
    remove() {
      ent.removed = true;
      combat.unregister(ent);
      root.removeFromParent();
      mats.shadow.dispose(); mats.eye.dispose();
    },
  };
  return combat.register(ent);
}
