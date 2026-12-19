// Flares: thrown sticks on a ballistic arc that burst into a burning area light.
// Visual + simulation only; damage/scare is resolved by the combat system via the callbacks.
import * as THREE from 'three';
import { sharedGlowTexture } from './beam.js';

const _v = new THREE.Vector3();
const _w = new THREE.Vector3();

function ringTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(64, 64, 30, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,200,120,0)');
  g.addColorStop(0.7, 'rgba(255,220,160,0.9)');
  g.addColorStop(0.85, 'rgba(255,160,80,0.5)');
  g.addColorStop(1, 'rgba(255,120,40,0)');
  x.fillStyle = g; x.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export class FlareManager {
  /**
   * @param {THREE.Scene} scene
   * @param {object} cfg COMBAT.flare
   * @param {object} hooks { ground(x,z)→y, raycast(from,to)→hit|null, sparks: Sparks, onBurst(burst), onTick(burst, dt), onBounce(pos, speed) }
   */
  constructor(scene, cfg, hooks, quality = 'medium') {
    this.scene = scene; this.cfg = cfg; this.h = hooks;
    this.flying = []; this.bursts = [];
    // shared assets
    const stickGeo = new THREE.CylinderGeometry(0.035, 0.035, 0.32, 8); stickGeo.rotateX(Math.PI / 2);
    this.stickGeo = stickGeo;
    this.stickMat = new THREE.MeshStandardMaterial({ color: '#b3261e', roughness: 0.6, emissive: '#3a0805' });
    this.capGeo = new THREE.SphereGeometry(0.05, 8, 6);
    this.capMat = new THREE.MeshBasicMaterial({ color: '#fff0d0' });
    this.glowTex = sharedGlowTexture();
    this.ringTex = ringTexture();
    this.ringGeo = new THREE.PlaneGeometry(1, 1); this.ringGeo.rotateX(-Math.PI / 2);
    // fixed light pool (never added/removed later → no shader recompiles)
    const n = quality === 'low' ? 1 : 2;
    this.lights = [];
    for (let i = 0; i < n; i++) {
      const l = new THREE.PointLight('#ff9a4a', 0, cfg.lightDistance, 1.6);
      l.castShadow = false; l.name = 'flare-light-' + i; l.userData.owner = null;
      scene.add(l); this.lights.push(l);
    }
    // aim preview
    const N = 32;
    this.previewPts = new Float32Array(N * 3);
    const pg = new THREE.BufferGeometry();
    pg.setAttribute('position', new THREE.BufferAttribute(this.previewPts, 3).setUsage(THREE.DynamicDrawUsage));
    this.preview = new THREE.Line(pg, new THREE.LineBasicMaterial({ color: '#ffcf8a', transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.preview.frustumCulled = false; this.preview.visible = false; this.preview.renderOrder = 12;
    scene.add(this.preview);
    this.previewRing = new THREE.Mesh(this.ringGeo, new THREE.MeshBasicMaterial({ map: this.ringTex, color: '#ffd59a', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.8 }));
    this.previewRing.visible = false; this.previewRing.renderOrder = 12;
    scene.add(this.previewRing);
    this._previewN = N;
  }

  /** Simulate the arc for the aim preview. */
  showPreview(origin, vel, on, t = 0) {
    if (!on) { this.preview.visible = false; this.previewRing.visible = false; return; }
    const g = this.cfg.gravity, N = this._previewN;
    const p = _v.copy(origin), v = _w.copy(vel);
    const dt = 0.05;
    let n = 0, landed = false;
    for (; n < N; n++) {
      this.previewPts[n * 3] = p.x; this.previewPts[n * 3 + 1] = p.y; this.previewPts[n * 3 + 2] = p.z;
      if (landed) continue;
      v.y -= g * dt; p.addScaledVector(v, dt);
      const gy = this.h.ground(p.x, p.z);
      if (p.y <= gy + 0.05 || n * dt > this.cfg.fuse) { p.y = Math.max(p.y, gy + 0.05); landed = true; }
    }
    this.preview.geometry.attributes.position.needsUpdate = true;
    this.preview.geometry.setDrawRange(0, N);
    this.preview.visible = true;
    this.previewRing.visible = true;
    this.previewRing.position.set(p.x, this.h.ground(p.x, p.z) + 0.06, p.z);
    const r = this.cfg.burstRadius * 2 * (0.96 + 0.04 * Math.sin(t * 6));
    this.previewRing.scale.set(r, 1, r);
  }

  throw(origin, vel) {
    const mesh = new THREE.Mesh(this.stickGeo, this.stickMat);
    const cap = new THREE.Mesh(this.capGeo, this.capMat); cap.position.z = 0.17; mesh.add(cap);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color: '#ff8a3c', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    glow.scale.setScalar(1.1); glow.position.z = 0.17; mesh.add(glow);
    mesh.position.copy(origin);
    this.scene.add(mesh);
    const f = { mesh, glow, pos: mesh.position, vel: vel.clone(), age: 0, spin: new THREE.Vector3(8 + Math.random() * 6, 3, 0), bounces: 0 };
    this.flying.push(f);
    return f;
  }

  burst(pos) {
    const c = this.cfg;
    const b = {
      position: pos.clone(), age: 0, duration: c.duration, radius: c.burstRadius,
      sprite: new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color: '#ffb066', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })),
      flash: new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color: '#fff3dc', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })),
      ring: new THREE.Mesh(this.ringGeo, new THREE.MeshBasicMaterial({ map: this.ringTex, color: '#ffcc88', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })),
      ground: new THREE.Mesh(this.ringGeo, new THREE.MeshBasicMaterial({ map: this.glowTex, color: '#ff9a4a', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.0 })),
      light: null, tick: 0, emitT: 0,
    };
    const gy = this.h.ground(pos.x, pos.z);
    b.sprite.position.copy(pos).setY(Math.max(pos.y, gy + 0.35));
    b.flash.position.copy(b.sprite.position);
    b.ring.position.set(pos.x, gy + 0.08, pos.z);
    b.ground.position.set(pos.x, gy + 0.05, pos.z);
    for (const o of [b.sprite, b.flash, b.ring, b.ground]) { o.renderOrder = 11; this.scene.add(o); }
    // grab a light (steal the oldest if needed)
    let light = this.lights.find((l) => !l.userData.owner);
    if (!light && this.lights.length) {
      const oldest = this.bursts.reduce((a, x) => (x.light && (!a || x.age > a.age) ? x : a), null);
      if (oldest) { light = oldest.light; oldest.light = null; }
    }
    if (light) { light.userData.owner = b; b.light = light; light.position.copy(b.sprite.position); }
    this.bursts.push(b);
    this.h.sparks?.emit(b.sprite.position, 70, { color: '#ffcf7a', speed: 11, up: 4, life: 1.1, size: 0.22, gravity: 9, drag: 1.6 });
    this.h.sparks?.emit(b.sprite.position, 30, { color: '#ffffff', speed: 6, up: 2, life: 0.35, size: 0.35, gravity: 0, drag: 4 });
    this.h.onBurst?.(b);
    return b;
  }

  update(dt, t) {
    const c = this.cfg;
    for (let i = this.flying.length - 1; i >= 0; i--) {
      const f = this.flying[i];
      f.age += dt;
      f.vel.y -= c.gravity * dt;
      const prev = _v.copy(f.pos);
      f.pos.addScaledVector(f.vel, dt);
      f.mesh.rotation.x += f.spin.x * dt; f.mesh.rotation.y += f.spin.y * dt;
      f.glow.material.opacity = 0.75 + 0.25 * Math.sin(t * 50 + i);
      // walls
      const hit = this.h.raycast?.(prev, f.pos);
      if (hit && hit.normal) {
        f.pos.set(hit.point.x + hit.normal.x * 0.12, f.pos.y, hit.point.z + hit.normal.z * 0.12);
        const vn = f.vel.x * hit.normal.x + f.vel.z * hit.normal.z;
        if (vn < 0) { f.vel.x -= 1.6 * vn * hit.normal.x; f.vel.z -= 1.6 * vn * hit.normal.z; f.vel.multiplyScalar(0.55); }
        this.h.onBounce?.(f.pos, Math.abs(vn));
      }
      const gy = this.h.ground(f.pos.x, f.pos.z);
      let explode = f.age >= c.fuse;
      if (f.pos.y <= gy + 0.05) {
        f.pos.y = gy + 0.05;
        if (f.age > c.armTime) explode = true;
        else if (f.vel.y < 0) { this.h.onBounce?.(f.pos, -f.vel.y); f.vel.y *= -0.35; f.vel.x *= 0.6; f.vel.z *= 0.6; }
      }
      // trail
      this.h.sparks?.emit(f.pos, 2, { color: '#ff9a48', speed: 0.6, up: 0.4, life: 0.45, size: 0.14, gravity: -0.5, drag: 1.5 });
      if (explode) {
        f.mesh.removeFromParent(); f.glow.material.dispose();
        this.flying.splice(i, 1);
        this.burst(f.pos);
      }
    }
    for (let i = this.bursts.length - 1; i >= 0; i--) {
      const b = this.bursts[i];
      b.age += dt;
      const k = b.age / b.duration;
      const fadeOut = 1 - THREE.MathUtils.smoothstep(k, 0.78, 1);
      const flick = 0.86 + 0.08 * Math.sin(t * 37 + i) + 0.06 * Math.sin(t * 61.3 + i * 2);
      // flash
      const fa = Math.max(0, 1 - b.age / 0.35);
      b.flash.material.opacity = fa; b.flash.scale.setScalar(2 + (1 - fa) * b.radius * 2.2);
      b.flash.visible = fa > 0;
      // shockwave
      const ra = Math.min(1, b.age / 0.45);
      b.ring.scale.set(0.5 + ra * b.radius * 2, 1, 0.5 + ra * b.radius * 2);
      b.ring.material.opacity = (1 - ra) * 0.95; b.ring.visible = ra < 1;
      // burning core
      b.sprite.material.opacity = fadeOut * flick;
      b.sprite.scale.setScalar((2.1 + 0.4 * Math.sin(t * 9 + i)) * (0.5 + 0.5 * fadeOut));
      b.ground.material.opacity = 0.55 * fadeOut * flick * Math.min(1, b.age * 4);
      b.ground.scale.set(b.radius * 1.9, 1, b.radius * 1.9);
      if (b.light) {
        b.light.intensity = c.lightIntensity * (fadeOut * flick + fa * 1.5);
        b.light.position.copy(b.sprite.position);
      }
      b.emitT -= dt;
      if (b.emitT <= 0 && fadeOut > 0.05) {
        b.emitT = 0.05;
        this.h.sparks?.emit(b.sprite.position, 3, { color: '#ffb35a', speed: 2.4, up: 3.5, life: 0.9, size: 0.13, gravity: -1.2, drag: 1.2, spread: 0.15 });
      }
      this.h.onTick?.(b, dt);
      if (b.age >= b.duration) this._removeBurst(b, i);
    }
  }

  _removeBurst(b, i) {
    for (const o of [b.sprite, b.flash, b.ring, b.ground]) { o.removeFromParent(); o.material.dispose(); }
    if (b.light) { b.light.intensity = 0; b.light.userData.owner = null; b.light = null; }
    b.dead = true;
    this.bursts.splice(i, 1);
  }

  clear() {
    for (const f of this.flying) { f.mesh.removeFromParent(); f.glow.material.dispose(); }
    this.flying.length = 0;
    for (let i = this.bursts.length - 1; i >= 0; i--) this._removeBurst(this.bursts[i], i);
  }

  dispose() {
    this.clear();
    for (const l of this.lights) l.removeFromParent();
    this.preview.removeFromParent(); this.preview.geometry.dispose(); this.preview.material.dispose();
    this.previewRing.removeFromParent(); this.previewRing.material.dispose();
    this.stickGeo.dispose(); this.stickMat.dispose(); this.capGeo.dispose(); this.capMat.dispose();
    this.ringGeo.dispose(); this.ringTex.dispose();
  }
}
