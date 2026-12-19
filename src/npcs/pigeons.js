// Pigeon flocks on plazas and pavements: pecking, hopping, scattering into the air when the scooter / player rushes by,
// circling and landing again. One InstancedMesh, wing flaps + head pecks in the vertex shader.
import * as THREE from 'three';
import { PieceBuilder, mat, rand, clamp, angleLerp, mulberry32 } from './util.js';
import { makePosedMaterials, addInstanceAttributes, PIGEON_GLSL } from './shaders.js';

function pigeonGeometry() {
  const B = new PieceBuilder();
  // parts: 0 body, 1 head, 2 wingL, 3 wingR ; slots 0 body, 1 neck, 2 beak/feet, 3 dark, 4 eye
  B.add(new THREE.SphereGeometry(0.075, 10, 8), mat(0, 0.13, 0, 0.15, 0, 0, 0.95, 0.9, 1.75), 0, 0);
  B.add(new THREE.SphereGeometry(0.05, 8, 6), mat(0, 0.17, 0.07), 1, 1); // neck
  B.add(new THREE.SphereGeometry(0.036, 8, 6), mat(0, 0.215, 0.1), 1, 0); // head
  B.add(new THREE.ConeGeometry(0.009, 0.03, 5), mat(0, 0.21, 0.145, Math.PI / 2, 0, 0), 1, 2);
  for (const s of [1, -1]) B.add(new THREE.SphereGeometry(0.008, 5, 4), mat(0.028 * s, 0.222, 0.115), 1, 4);
  B.add(new THREE.BoxGeometry(0.07, 0.012, 0.11), mat(0, 0.13, -0.16, -0.25, 0, 0), 0, 3); // tail
  for (const s of [1, -1]) {
    B.add(new THREE.CylinderGeometry(0.006, 0.006, 0.07, 4), mat(0.025 * s, 0.035, 0.0), 0, 2); // legs
    // wings folded along the body (part 2 / 3), tip darker
    B.add(new THREE.SphereGeometry(0.05, 8, 5), mat(0.055 * s, 0.15, -0.04, 0.12, 0, 0, 0.28, 0.75, 2.6), s > 0 ? 2 : 3, 0);
    B.add(new THREE.SphereGeometry(0.03, 6, 4), mat(0.055 * s, 0.135, -0.15, 0.12, 0, 0, 0.3, 0.7, 2.2), s > 0 ? 2 : 3, 3);
  }
  return B.build();
}

// fold-out of the wing for flight happens in a custom patch: rotate around Y at the shoulder before flapping
const GLSL = PIGEON_GLSL.replace(
  'mat3 R = npcRZ(side * a);',
  'float spread = mode > 0.5 ? 1.0 : 0.0;\n    mat3 R = npcRZ(side * a) * npcRY(-side * 1.35 * spread);',
);

export class Pigeons {
  constructor(ctx) {
    this.ctx = ctx;
    this.rng = mulberry32(99);
    this.max = 120;
    this.cap = 60;
    this.flocks = [];
    const geo = pigeonGeometry();
    this.attrs = addInstanceAttributes(geo, this.max, { iAnim: 4 });
    const { material, depth } = makePosedMaterials('pigeon', GLSL, { roughness: 0.85 });
    this.mats = [material, depth];
    this.mesh = new THREE.InstancedMesh(geo, material, this.max);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.customDepthMaterial = depth;
    this.mesh.frustumCulled = false; this.mesh.castShadow = false; this.mesh.receiveShadow = false;
    this.mesh.count = 0; this.mesh.name = 'npcs-pigeons';
    ctx.scene.add(this.mesh);
    this._buildFlocks();
  }

  _buildFlocks() {
    const world = this.ctx.world, r = this.rng;
    const spots = [];
    const poi = (id) => (world.pois || []).find((p) => p.id === id)?.position;
    const add = (x, z, n) => { if (x !== undefined) spots.push([x, z, n]); };
    const pz = poi('piazza'); if (pz) { add(pz.x - 10, pz.z + 12, 12); add(pz.x + 16, pz.z - 4, 10); add(pz.x - 4, pz.z - 16, 8); }
    const mk = poi('markt'); if (mk) { add(mk.x + 6, mk.z + 10, 10); }
    const pk = poi('park'); if (pk) { add(pk.x + 8, pk.z - 6, 9); }
    const st = poi('steg'); if (st) { add(st.x + 6, st.z - 12, 7); }
    const sp = world.spawnPoints?.player; if (sp) add(sp.x + 9, sp.z - 1.2, 8);
    add(-60, 9.5, 7); add(40, -9.5, 7); add(-130, 9.5, 6);
    for (const [x0, z0, n] of spots) {
      let x = x0, z = z0;
      if (world.navGrid && !world.navGrid.isWalkable(x, z)) {
        const w = world.navGrid.nearestWalkable?.(x, z, 3);
        if (!w) continue;
        const c = world.navGrid.cellToWorld(w[0], w[1]);
        x = c.x ?? c[0]; z = c.z ?? c[1];
        if (x === undefined) continue;
      }
      const f = { x, z, r: 2.6, birds: [], state: 'ground', timer: 0, cooldown: 0 };
      for (let k = 0; k < n; k++) {
        const a = r() * Math.PI * 2, d = Math.sqrt(r()) * f.r;
        f.birds.push({ hx: Math.cos(a) * d, hz: Math.sin(a) * d, x: x + Math.cos(a) * d, z: z + Math.sin(a) * d, y: 0, vx: 0, vy: 0, vz: 0,
          yaw: r() * 6.28, phase: r() * 10, mode: 0, tint: r(), hop: 0, wait: rand(r, 0, 2), ang: 0, rad: 0, alt: 0, delay: 0 });
      }
      this.flocks.push(f);
    }
  }

  setQuality(q) { this.cap = { low: 40, medium: 80, high: 120 }[q] ?? 80; }

  /** Scatter flocks near pos. */
  scatter(pos, radius = 8) {
    for (const f of this.flocks) {
      if (f.state !== 'ground' || f.cooldown > 0) continue;
      const d = Math.hypot(f.x - pos.x, f.z - pos.z);
      if (d > radius + f.r) continue;
      f.state = 'fly'; f.timer = rand(this.rng, 5, 9);
      for (const b of f.birds) {
        let dx = b.x - pos.x, dz = b.z - pos.z; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
        b.delay = this.rng() * 0.25;
        b.vx = dx * rand(this.rng, 2.5, 4.5); b.vz = dz * rand(this.rng, 2.5, 4.5); b.vy = rand(this.rng, 3.5, 5.5);
        b.mode = 1; b.ang = Math.atan2(b.z - f.z, b.x - f.x); b.rad = rand(this.rng, 7, 13); b.alt = rand(this.rng, 7, 15);
        b.circleDir = this.rng() < 0.85 ? 1 : -1;
      }
      const p = new THREE.Vector3(f.x, 0.4, f.z);
      this.ctx.sfx('pigeons_flap', { x: f.x, y: 0.5, z: f.z }, 0.9);
      this.ctx.emit('vfx', { type: 'feathers', position: p, amount: 0.6 });
      this.ctx.emit('npc:pigeons', { position: p, count: f.birds.length });
    }
  }

  update(dt, focus, daylight, threats) {
    const world = this.ctx.world;
    const visible = daylight > 0.25;
    for (const f of this.flocks) {
      f.cooldown -= dt;
      f.dist = Math.hypot(f.x - focus.x, f.z - focus.z);
      if (f.dist > 140) { if (f.state !== 'ground') { f.state = 'ground'; for (const b of f.birds) { b.mode = 0; b.x = f.x + b.hx; b.z = f.z + b.hz; b.y = 0; } } continue; }
      // threats
      if (f.state === 'ground') for (const t of threats) {
        const d = Math.hypot(t.x - f.x, t.z - f.z);
        if (d < f.r + t.r) { this.scatter(t, t.r); break; }
      }
      if (f.state === 'fly') {
        f.timer -= dt;
        if (f.timer <= 0) { f.state = 'land'; for (const b of f.birds) { b.mode = 2; b.landDelay = this.rng() * 1.8; } }
      }
      const gy = world.groundHeight(f.x, f.z);
      let landed = 0;
      for (const b of f.birds) {
        if (b.mode === 0) {
          // pecking & hopping
          b.wait -= dt;
          if (b.hop > 0) {
            b.hop -= dt;
            b.x += Math.sin(b.yaw) * 0.45 * dt; b.z += Math.cos(b.yaw) * 0.45 * dt;
            b.y = gy + Math.abs(Math.sin(b.hop * 18)) * 0.025;
          } else b.y = gy;
          if (b.wait <= 0) {
            b.wait = rand(this.rng, 0.6, 3);
            const tx = f.x + b.hx + rand(this.rng, -1, 1), tz = f.z + b.hz + rand(this.rng, -1, 1);
            b.yaw = Math.atan2(tx - b.x, tz - b.z) + rand(this.rng, -0.6, 0.6);
            b.hop = rand(this.rng, 0.2, 0.9);
          }
          if (Math.hypot(b.x - f.x, b.z - f.z) > f.r * 1.4) b.yaw = Math.atan2(f.x - b.x, f.z - b.z);
          b.phase += dt * (b.hop > 0 ? 6 : 2.2);
          landed++;
        } else if (b.mode === 1) {
          if (b.delay > 0) { b.delay -= dt; b.phase += dt * 2; continue; }
          // takeoff then circle
          b.ang += dt * b.circleDir * 0.55;
          const cx = f.x + Math.cos(b.ang) * b.rad, cz = f.z + Math.sin(b.ang) * b.rad, cy = gy + b.alt;
          const k = Math.min(1, dt * 1.3);
          b.vx += ((cx - b.x) * 1.2 - b.vx) * k; b.vz += ((cz - b.z) * 1.2 - b.vz) * k; b.vy += ((cy - b.y) * 1.4 - b.vy) * k;
          b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
          if (Math.hypot(b.vx, b.vz) > 0.3) b.yaw = angleLerp(b.yaw, Math.atan2(b.vx, b.vz), Math.min(1, dt * 5));
          b.phase += dt * 9;
        } else if (b.mode === 2) {
          b.landDelay -= dt;
          const tx = f.x + b.hx, tz = f.z + b.hz;
          if (b.landDelay > 0) { b.ang += dt * 0.55; b.phase += dt * 6; }
          const k = Math.min(1, dt * 1.6);
          const dx = tx - b.x, dz = tz - b.z, dy = gy - b.y;
          b.vx += (dx * 0.9 - b.vx) * k; b.vz += (dz * 0.9 - b.vz) * k; b.vy += (dy * 1.1 - b.vy) * k;
          b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
          if (Math.hypot(b.vx, b.vz) > 0.3) b.yaw = angleLerp(b.yaw, Math.atan2(b.vx, b.vz), Math.min(1, dt * 4));
          b.phase += dt * (Math.abs(dy) < 1.5 ? 12 : 3);
          if (b.y - gy < 0.08 && Math.hypot(dx, dz) < 0.4) { b.mode = 0; b.y = gy; b.wait = rand(this.rng, 0.3, 2); }
        }
      }
      if (f.state === 'land' && landed === f.birds.length) { f.state = 'ground'; f.cooldown = 2; }
      f.visible = visible;
    }
  }

  render(renderDist) {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), s = new THREE.Vector3(1, 1, 1);
    let n = 0;
    const A = this.attrs.iAnim;
    for (const f of this.flocks) {
      if (!f.visible || f.dist > Math.min(renderDist, 80)) continue;
      if (!this.ctx.sphereVisible(f.x, 4, f.z, f.state === 'ground' ? 4 : 18)) continue;
      for (const b of f.birds) {
        if (n >= this.cap) break;
        const pitch = b.mode === 0 ? 0 : clamp(-b.vy * 0.12, -0.6, 0.6);
        q.setFromEuler(e.set(pitch, b.yaw, 0, 'YXZ'));
        m.compose(p.set(b.x, b.y, b.z), q, s);
        this.mesh.setMatrixAt(n, m);
        A.setXYZW(n, b.phase, b.mode, 1, b.tint);
        n++;
      }
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true; A.needsUpdate = true;
    return n;
  }

  dispose() { this.mesh.parent?.remove(this.mesh); this.mesh.geometry.dispose(); for (const m of this.mats) m.dispose(); }
}
