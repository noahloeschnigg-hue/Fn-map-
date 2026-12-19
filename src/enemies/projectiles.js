// Shadow projectiles (Spucker bolts, Nachtkönig volleys, falling spikes). Pooled; rendered by EnemyFX orbs.
import * as THREE from 'three';

const _v = new THREE.Vector3(), _c = new THREE.Color();

export class Projectiles {
  constructor(mgr, cap = 96) {
    this.mgr = mgr; this.cap = cap; this.list = [];
  }
  /** from/to: Vector3-like. opts: {speed, damage, owner, color [r,g,b], radius, homing (rad/s), life, gravity, splash} */
  fire(from, to, opts = {}) {
    if (this.list.length >= this.cap) this.list.shift();
    const speed = opts.speed ?? 14;
    const dir = _v.set(to.x - from.x, to.y - from.y, to.z - from.z);
    const len = dir.length() || 1;
    const p = {
      pos: new THREE.Vector3(from.x, from.y, from.z),
      vel: new THREE.Vector3(dir.x / len * speed, dir.y / len * speed, dir.z / len * speed),
      speed, damage: opts.damage ?? 10, owner: opts.owner ?? null, color: opts.color ?? [1.3, 0.35, 2.4],
      radius: opts.radius ?? 0.3, homing: opts.homing ?? 0, life: opts.life ?? 3.2, t: 0, gravity: opts.gravity ?? 0,
      splash: opts.splash ?? 0, trailAcc: 0, deflectable: opts.deflectable !== false,
    };
    this.list.push(p);
    return p;
  }
  update(dt, ctx) {
    const fx = ctx.fx, target = ctx.playerAlive ? ctx.playerPos : null, world = ctx.world;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const p = this.list[i];
      p.t += dt;
      if (target && p.homing > 0 && p.t > 0.1) {
        const want = _v.set(target.x - p.pos.x, target.y + 1.0 - p.pos.y, target.z - p.pos.z).normalize().multiplyScalar(p.speed);
        const k = Math.min(1, p.homing * dt);
        p.vel.lerp(want, k).setLength(p.speed);
      }
      p.vel.y -= p.gravity * dt;
      const ox = p.pos.x, oy = p.pos.y, oz = p.pos.z;
      p.pos.addScaledVector(p.vel, dt);
      // trail
      p.trailAcc += dt * 50 * fx.density;
      while (p.trailAcc > 1) {
        p.trailAcc -= 1;
        fx.wisp(p.pos.x + (Math.random() - 0.5) * 0.2, p.pos.y + (Math.random() - 0.5) * 0.2, p.pos.z + (Math.random() - 0.5) * 0.2, 0, 0.3, 0, p.radius * 2.2, 0.55, 0.6);
        if (Math.random() < 0.6) fx.mote(p.pos.x, p.pos.y, p.pos.z, (Math.random() - 0.5) * 1.5, (Math.random() - 0.5) * 1.5, (Math.random() - 0.5) * 1.5, p.radius * 0.4, 0.35, p.color, 1, 0);
      }
      let hit = false, hitPlayer = false;
      // player
      if (target) {
        const d = _v.set(target.x - p.pos.x, target.y + 1.0 - p.pos.y, target.z - p.pos.z).length();
        if (d < 0.75 + p.radius) { hit = true; hitPlayer = true; }
      }
      // light destroys bolts (beam / flares)
      if (!hit && p.deflectable && ctx.light.sample(p.pos, null).level > 2.2) { hit = true; }
      // ground / walls
      const g = ctx.groundAt(p.pos.x, p.pos.z);
      if (!hit && p.pos.y < g + 0.05) hit = true;
      if (!hit && world?.raycastBlocking && (p._rc = (p._rc ?? 0) + 1) % 2 === 0) {
        try { if (world.raycastBlocking({ x: ox, y: oy, z: oz }, p.pos)) hit = true; } catch { /* ignore */ }
      }
      if (!hit && p.t > p.life) hit = true;
      if (hit) {
        if (hitPlayer) this.mgr.hitPlayer(p.owner || { position: p.pos.clone(), name: 'Schatten' }, p.damage, { from: p.pos, projectile: true });
        if (p.splash > 0 && target && !hitPlayer) {
          const d = Math.hypot(target.x - p.pos.x, target.z - p.pos.z);
          if (d < p.splash && Math.abs(target.y - p.pos.y) < 2) this.mgr.hitPlayer(p.owner || { position: p.pos.clone() }, p.damage * 0.8, { from: p.pos });
        }
        fx.burst(p.pos, { count: 12 + p.splash * 4, radius: 0.3 + p.splash * 0.3, up: 1.5, color: p.color });
        if (p.splash > 0) fx.shockwave(p.pos.x, g, p.pos.z, p.splash * 1.4, 0.45, '#ff6a3a');
        this.mgr.emitSfx('shadow_impact', p.pos, 0.6);
        this.mgr.emit('vfx', { type: 'impact', position: p.pos.clone(), color: '#8a5cff', amount: 0.5 });
        this.list.splice(i, 1);
      }
    }
  }
  draw(orbs, time) {
    orbs.begin();
    for (const p of this.list) orbs.push(p.pos, p.radius, _c.setRGB(p.color[0], p.color[1], p.color[2]), time + p.t);
    orbs.end();
  }
  clear() { this.list.length = 0; }
}
