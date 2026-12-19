// Stunt ramps (wooden kickers) placed in open spots of the town. They extend the vehicle's ground height
// (the world's groundHeight is untouched) and register a low collider so pedestrians walk around them.
import * as THREE from 'three';
import { PartBuilder, surface, mat } from './geom.js';

const RAMP = { length: 4.4, width: 2.5, height: 1.1 };
const prof = (t) => RAMP.height * (0.3 * t + 0.7 * t * t);

function hazardTexture() {
  const c = document.createElement('canvas'); c.width = 128; c.height = 16;
  const g = c.getContext('2d');
  g.fillStyle = '#e6b52e'; g.fillRect(0, 0, 128, 16);
  g.fillStyle = '#1b1b1d';
  for (let x = -16; x < 140; x += 16) { g.beginPath(); g.moveTo(x, 16); g.lineTo(x + 8, 0); g.lineTo(x + 16, 0); g.lineTo(x + 8, 16); g.fill(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping;
  return t;
}

function rampGeometry(resolve) {
  const { length: L, width: W } = RAMP;
  const B = new PartBuilder();
  // deck: individual planks with small gaps
  const planks = 9;
  for (let i = 0; i < planks; i++) {
    const x0 = -W / 2 + (i / planks) * W + 0.012, x1 = -W / 2 + ((i + 1) / planks) * W - 0.012;
    B.add('wood', surface((u, v, t) => t.set(x0 + (x1 - x0) * u, prof(v) + 0.004 * Math.sin(i * 7.3), v * L), { nu: 1, nv: 12, thickness: 0.04, flip: true }));
  }
  // side panels
  for (const s of [-1, 1]) {
    B.add('wood_dark', surface((u, v, t) => { const z = u * L; t.set(s * W / 2, prof(u) * v, z); }, { nu: 12, nv: 1, thickness: 0.05, flip: s > 0 }));
  }
  // back wall + steel frame
  B.add('wood_dark', surface((u, v, t) => t.set(-W / 2 + u * W, v * RAMP.height, L), { nu: 1, nv: 1, thickness: 0.05 }));
  for (const x of [-W / 2 + 0.2, 0, W / 2 - 0.2]) {
    B.add('metal_dark', new THREE.BoxGeometry(0.06, RAMP.height * 0.95, 0.06), mat([x, RAMP.height * 0.47, L - 0.1]));
    B.add('metal_dark', new THREE.BoxGeometry(0.06, 0.06, L * 0.6), mat([x, 0.03, L * 0.65]));
  }
  // hazard lip
  B.add('hazard', new THREE.BoxGeometry(W, 0.03, 0.18), mat([0, prof(0.98) + 0.03, L - 0.09], [-0.4, 0, 0]));
  return B.build('ramp', resolve);
}

export class Ramps {
  constructor(game, M) {
    this.game = game; this.list = []; this.group = new THREE.Group(); this.group.name = 'ramps';
    this.hazardMat = new THREE.MeshStandardMaterial({ map: hazardTexture(), roughness: 0.6 });
    const g = (n, fb) => M?.get?.(n) || new THREE.MeshStandardMaterial({ color: fb, roughness: 0.8 });
    this.mats = { wood: g('wood', '#8a6a48'), wood_dark: g('wood_dark', '#5a4330'), metal_dark: g('metal_dark', '#333'), hazard: this.hazardMat };
    this.template = rampGeometry((k) => this.mats[k]);
  }

  /** Adds a ramp starting at (x,z) going along yaw (0 = +Z). */
  add(x, z, yaw, world) {
    const obj = this.template.clone();
    obj.position.set(x, world?.groundHeight?.(x, z) ?? 0, z);
    obj.rotation.y = yaw;
    obj.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    this.group.add(obj);
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    const r = { x, z, y: obj.position.y, yaw, fx, fz, obj, collider: null };
    if (world?.addCollider) {
      // only the tall back part blocks pedestrians (the low front is ignored by the vehicle anyway)
      r.collider = world.addCollider({ type: 'box', x: x + fx * RAMP.length * 0.62, z: z + fz * RAMP.length * 0.62, hx: RAMP.length * 0.38, hz: RAMP.width / 2, ux: fx, uz: fz, h: RAMP.height * 0.9, tag: 'ramp' });
    }
    this.list.push(r);
    return r;
  }

  /** Ramp surface height at (x,z) or -Infinity. */
  heightAt(x, z) {
    let best = -Infinity;
    for (const r of this.list) {
      const dx = x - r.x, dz = z - r.z;
      const along = dx * r.fx + dz * r.fz;
      if (along < 0 || along > RAMP.length) continue;
      const side = dx * r.fz - dz * r.fx;
      if (Math.abs(side) > RAMP.width / 2) continue;
      const h = r.y + prof(along / RAMP.length);
      if (h > best) best = h;
    }
    return best;
  }

  isRampCollider(col) { return col?.tag === 'ramp'; }

  /** Finds free run-up/landing space near anchors and places up to `max` ramps. */
  autoPlace(world, max = 4) {
    if (!world) return;
    const anchors = [
      { x: 10, z: -62, r: 30 },     // Piazza del Sole
      { x: -102, z: -60, r: 20 },   // Marktplatz
      { x: -53, z: 137, r: 30 },    // Stadtpark
      { x: 218, z: 12, r: 26 },     // countryside east of the Osttor
      { x: -218, z: -20, r: 26 },   // countryside west
    ];
    const ok = (x, z) => {
      if (world.isWater?.(x, z)) return false;
      const s = world.surfaceAt?.(x, z);
      if (s === 'block' || s === 'water' || s === 'none' || s === 'landmark') return false;
      if (world.navGrid?.isWalkable && !world.navGrid.isWalkable(x, z)) return false;
      return true;
    };
    const clearLine = (ax, az, bx, bz) => {
      const from = new THREE.Vector3(ax, 0.6, az), to = new THREE.Vector3(bx, 0.6, bz);
      try { if (world.raycastBlocking?.(from, to)) return false; } catch { return false; }
      const n = Math.ceil(Math.hypot(bx - ax, bz - az) / 1.5);
      for (let i = 0; i <= n; i++) { const t = i / n; if (!ok(ax + (bx - ax) * t, az + (bz - az) * t)) return false; }
      return true;
    };
    for (const a of anchors) {
      if (this.list.length >= max) break;
      let placed = false;
      for (let ring = 0; ring <= 4 && !placed; ring++) {
        const rr = (ring / 4) * a.r;
        const steps = ring === 0 ? 1 : 10;
        for (let k = 0; k < steps && !placed; k++) {
          const ang = (k / steps) * Math.PI * 2 + ring;
          const cx = a.x + Math.cos(ang) * rr, cz = a.z + Math.sin(ang) * rr;
          for (let d = 0; d < 8 && !placed; d++) {
            const yaw = (d / 8) * Math.PI * 2;
            const fx = Math.sin(yaw), fz = Math.cos(yaw), sx = fz, sz = -fx;
            // ramp start = cx,cz ; run-up 12 m before, landing 18 m after
            let good = true;
            for (const off of [-1.4, 0, 1.4]) {
              const ax = cx - fx * 12 + sx * off, az = cz - fz * 12 + sz * off;
              const bx = cx + fx * (RAMP.length + 18) + sx * off, bz = cz + fz * (RAMP.length + 18) + sz * off;
              if (!clearLine(ax, az, bx, bz)) { good = false; break; }
            }
            if (good && Math.abs((world.groundHeight?.(cx, cz) ?? 0) - (world.groundHeight?.(cx + fx * 18, cz + fz * 18) ?? 0)) > 0.5) good = false;
            if (good) { this.add(cx, cz, yaw, world); placed = true; }
          }
        }
      }
    }
  }

  dispose() {
    for (const r of this.list) { if (r.collider) this.game.get('world')?.removeCollider?.(r.collider); }
    this.group.removeFromParent();
    this.hazardMat.map.dispose(); this.hazardMat.dispose();
    this.template.traverse((o) => o.geometry?.dispose());
  }
}

export const RAMP_DIM = RAMP;
