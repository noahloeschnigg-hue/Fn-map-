// Town cats lounging on planter rims, the fountain, benches and crates: sit / loaf / groom, tail swish, watch the
// player, and bolt when the scooter rushes past (returning to their perch later).
import * as THREE from 'three';
import { PieceBuilder, mat, rand, pick, lin, clamp, angleDiff, mulberry32 } from './util.js';
import { makePosedMaterials, addInstanceAttributes, CAT_GLSL } from './shaders.js';

const FURS = ['#2a2522', '#e0a060', '#8a8580', '#f2efe8', '#5b4636', '#c87a3c', '#3c3c40', '#b8a48a'];

function catGeometry() {
  const B = new PieceBuilder();
  // parts: 0 body, 1 head, 2 tail, 3 frontL, 4 frontR, 5 backL, 6 backR ; slots 0 fur, 1 belly, 2 eyes, 3 nose, 4 stripes
  const body = new THREE.CapsuleGeometry(0.085, 0.24, 4, 10);
  B.add(body, mat(0, 0.2, 0, Math.PI / 2, 0, 0, 1, 1, 1), 0, 0);
  B.add(new THREE.SphereGeometry(0.075, 8, 6), mat(0, 0.17, 0.03, 0, 0, 0, 0.95, 0.8, 1.9), 0, 1); // belly
  for (const z of [-0.08, 0.0, 0.08]) B.add(new THREE.TorusGeometry(0.087, 0.008, 4, 10, Math.PI), mat(0, 0.2, z, 0, Math.PI / 2, 0, 1, 1, 1), 0, 4);
  // head
  B.add(new THREE.SphereGeometry(0.07, 10, 8), mat(0, 0.29, 0.21, 0, 0, 0, 1.05, 0.92, 0.95), 1, 0);
  B.add(new THREE.SphereGeometry(0.035, 8, 6), mat(0, 0.27, 0.265, 0, 0, 0, 1.2, 0.8, 0.9), 1, 1); // muzzle
  B.add(new THREE.SphereGeometry(0.01, 5, 4), mat(0, 0.285, 0.295), 1, 3);
  for (const s of [1, -1]) {
    B.add(new THREE.ConeGeometry(0.028, 0.06, 4), mat(0.04 * s, 0.355, 0.2, -0.1, 0, -0.25 * s), 1, 0);
    B.add(new THREE.SphereGeometry(0.013, 6, 4), mat(0.027 * s, 0.305, 0.268, 0, 0, 0, 1, 0.8, 0.6), 1, 2);
  }
  // tail
  const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0.22, -0.2), new THREE.Vector3(0, 0.24, -0.33), new THREE.Vector3(0, 0.29, -0.43), new THREE.Vector3(0.02, 0.36, -0.49)]);
  B.add(new THREE.TubeGeometry(curve, 10, 0.018, 5, false), null, 2, 0);
  B.add(new THREE.SphereGeometry(0.02, 5, 4), mat(0.02, 0.36, -0.49), 2, 4);
  // legs
  for (const s of [1, -1]) {
    B.add(new THREE.CylinderGeometry(0.024, 0.02, 0.17, 6), mat(0.05 * s, 0.085, 0.14), s > 0 ? 3 : 4, 0);
    B.add(new THREE.SphereGeometry(0.024, 6, 4), mat(0.05 * s, 0.01, 0.15, 0, 0, 0, 1, 0.6, 1.3), s > 0 ? 3 : 4, 1);
    B.add(new THREE.CylinderGeometry(0.03, 0.02, 0.17, 6), mat(0.055 * s, 0.085, -0.15), s > 0 ? 5 : 6, 0);
    B.add(new THREE.SphereGeometry(0.024, 6, 4), mat(0.055 * s, 0.01, -0.14, 0, 0, 0, 1, 0.6, 1.3), s > 0 ? 5 : 6, 1);
  }
  return B.build();
}

export class Cats {
  constructor(ctx) {
    this.ctx = ctx;
    this.rng = mulberry32(2024);
    this.cap = 10;
    this.max = 16;
    const geo = catGeometry();
    this.attrs = addInstanceAttributes(geo, this.max, { iAnim: 4, iFur: 3 });
    const { material, depth } = makePosedMaterials('cat', CAT_GLSL, { roughness: 0.9 });
    this.mats = [material, depth];
    this.mesh = new THREE.InstancedMesh(geo, material, this.max);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.customDepthMaterial = depth; this.mesh.castShadow = true; this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false; this.mesh.count = 0; this.mesh.name = 'npcs-cats';
    ctx.scene.add(this.mesh);
    // choose perches: prefer the busy centre, spread out
    const perches = [...ctx.net.perches].sort((a, b) => (Math.hypot(a.x + 20, a.z) - Math.hypot(b.x + 20, b.z)));
    const chosen = [];
    for (const p of perches) {
      if (chosen.length >= this.max) break;
      if (chosen.some((c) => Math.hypot(c.x - p.x, c.z - p.z) < 22)) continue;
      if (this.rng() < 0.25) continue;
      chosen.push(p);
    }
    this.cats = chosen.map((p, i) => ({
      perch: p, x: p.x, y: p.y, z: p.z, yaw: p.yaw, mode: this.rng() < 0.5 ? 0 : 1, phase: this.rng() * 10, fade: 1, headYaw: 0,
      fur: lin(pick(this.rng, FURS)), timer: rand(this.rng, 4, 15), state: 'perch', vx: 0, vz: 0, vy: 0, away: 0, meowCd: 0, id: i,
    }));
  }

  setQuality(q) { this.cap = { low: 6, medium: 10, high: 16 }[q] ?? 10; this.mesh.castShadow = q !== 'low'; }

  update(dt, focus, player, threats) {
    const world = this.ctx.world;
    for (const c of this.cats) {
      c.dist = Math.hypot(c.x - focus.x, c.z - focus.z);
      c.phase += dt;
      if (c.dist > 90 && c.state === 'perch') continue;
      c.meowCd -= dt;
      if (c.state === 'perch') {
        c.timer -= dt;
        if (c.timer <= 0) { c.timer = rand(this.rng, 5, 16); c.mode = pick(this.rng, [0, 0, 1, 1, 3]); }
        // watch the player
        let hy = 0;
        if (player) {
          const dx = player.position.x - c.x, dz = player.position.z - c.z, d = Math.hypot(dx, dz);
          if (d < 9) { const a = angleDiff(c.yaw, Math.atan2(dx, dz)); hy = clamp(a, -1.2, 1.2); }
          if (d < 2.2 && c.meowCd <= 0 && !player.onVehicle && this.rng() < 0.01) { c.meowCd = 12; this.ctx.sfx('cat_meow', c, 0.6); this.ctx.emit('npc:cat', { position: new THREE.Vector3(c.x, c.y, c.z), action: 'meow' }); }
        }
        c.headYaw += (hy - c.headYaw) * Math.min(1, dt * 3);
        for (const t of threats) {
          if (Math.hypot(t.x - c.x, t.z - c.z) < t.r * 0.7) { this._flee(c, t); break; }
        }
      } else if (c.state === 'flee') {
        c.vy -= 18 * dt;
        c.x += c.vx * dt; c.z += c.vz * dt; c.y += c.vy * dt;
        const gy = world.groundHeight(c.x, c.z);
        if (c.y < gy) { c.y = gy; c.vy = 0; }
        const v = new THREE.Vector3(c.x, c.y, c.z);
        world.resolveCollision(v, 0.2, null, { height: 0.4 });
        c.x = v.x; c.z = v.z;
        c.mode = 2; c.phase += dt * 14;
        c.away -= dt;
        if (c.away < 1.2) c.fade = Math.max(0, c.away / 1.2);
        if (c.away <= 0) { c.state = 'gone'; c.timer = rand(this.rng, 25, 50); }
      } else if (c.state === 'gone') {
        c.timer -= dt;
        if (c.timer <= 0 && (c.dist > 30 || !this.ctx.inView(c.perch.x, c.perch.z))) {
          Object.assign(c, { state: 'perch', x: c.perch.x, y: c.perch.y, z: c.perch.z, yaw: c.perch.yaw, fade: 1, mode: 1 });
        }
      }
    }
  }

  _flee(c, t) {
    let dx = c.x - t.x, dz = c.z - t.z; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
    c.state = 'flee'; c.vx = dx * 5.5; c.vz = dz * 5.5; c.vy = 3.2; c.yaw = Math.atan2(dx, dz); c.away = 2.4;
    this.ctx.sfx('cat_hiss', c, 0.7);
    this.ctx.emit('npc:cat', { position: new THREE.Vector3(c.x, c.y, c.z), action: 'flee' });
  }

  render(renderDist) {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), s = new THREE.Vector3(1.15, 1.15, 1.15);
    let n = 0;
    for (const c of this.cats) {
      if (n >= this.cap) break;
      if (c.state === 'gone' || c.fade <= 0.01 || c.dist > Math.min(renderDist, 70)) continue;
      if (!this.ctx.sphereVisible(c.x, c.y + 0.3, c.z, 0.8)) continue;
      q.setFromEuler(e.set(0, c.yaw, 0));
      m.compose(p.set(c.x, c.y, c.z), q, s);
      this.mesh.setMatrixAt(n, m);
      this.attrs.iAnim.setXYZW(n, c.phase, c.mode, c.fade, c.headYaw);
      this.attrs.iFur.setXYZ(n, c.fur[0], c.fur[1], c.fur[2]);
      n++;
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true; this.attrs.iAnim.needsUpdate = true; this.attrs.iFur.needsUpdate = true;
    return n;
  }

  dispose() { this.mesh.parent?.remove(this.mesh); this.mesh.geometry.dispose(); for (const m of this.mats) m.dispose(); }
}
