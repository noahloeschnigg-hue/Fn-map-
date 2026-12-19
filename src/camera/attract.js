// Menu / attract camera: a loop of slow cinematic shots through the old town with soft fade cuts.
// Shots are authored against the world layout (see docs/systems/world.md) and adapt to POIs if present.
import * as THREE from 'three';
import { easeInOut, lerp } from './math.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);

function poi(world, id, fallback) {
  const p = world?.pois?.find?.((q) => q.id === id);
  return p?.position ? V(p.position.x, p.position.y || 0, p.position.z) : fallback.clone();
}

/** Build the shot list. Each shot: {id, name, duration, fov, sample(t, outPos, outTarget)} with t 0..1. */
export function buildShots(world) {
  const fountain = poi(world, 'brunnen', V(10, 0, -60));
  const tower = poi(world, 'glockenturm', V(25, 0, -92));
  const towerH = world?.pois?.find?.((q) => q.id === 'glockenturm')?.height ?? 50;
  const bridge = poi(world, 'ponteVecchio', V(30, 1, 82));
  const cafe = poi(world, 'caffeAurora', V(-37, 0, -10));
  const spawn = world?.spawnPoints?.player;
  const sp = spawn ? V(spawn.x ?? spawn.position?.x ?? -21, 0, spawn.z ?? spawn.position?.z ?? 9.6) : V(-21, 0, 9.6);

  return [
    {
      id: 'corso', name: 'Corso Aurelio', duration: 13, fov: 52,
      sample(t, p, q) {
        const e = easeInOut(t);
        p.set(sp.x + lerp(14, 5, e), 1.7 + 0.2 * e, sp.z + lerp(-1.4, -2.0, e));
        q.set(p.x - 22, 1.3, p.z - 2.2 + 1.4 * e);
      },
    },
    {
      id: 'piazza', name: 'Piazza del Sole', duration: 16, fov: 55,
      sample(t, p, q) {
        const a = lerp(-0.75, 0.55, t);
        const r = lerp(24, 20, t);
        p.set(fountain.x + Math.sin(a) * r, lerp(4.5, 7.5, t), fountain.z + Math.cos(a) * r);
        q.set(fountain.x, 4.5 + 2 * t, fountain.z - 10);
      },
    },
    {
      id: 'turm', name: 'Glockenturm', duration: 12, fov: 50,
      sample(t, p, q) {
        const e = easeInOut(t);
        p.set(tower.x - 16 + 3 * e, lerp(2, 16, e), tower.z + 40 - 4 * e);
        q.set(tower.x, lerp(towerH * 0.55, towerH * 0.82, e), tower.z);
      },
    },
    {
      id: 'cafe', name: 'Caffè Aurora', duration: 12, fov: 48,
      sample(t, p, q) {
        const e = easeInOut(t);
        p.set(cafe.x + lerp(15, 8, e), lerp(5.2, 4.4, e), cafe.z + lerp(9, 8, e));
        q.set(cafe.x - 2, 1.4, cafe.z - 2);
      },
    },
    {
      id: 'fluss', name: 'Ponte Vecchio', duration: 14, fov: 52,
      sample(t, p, q) {
        const e = easeInOut(t);
        p.set(bridge.x + lerp(30, 20, e), lerp(3.2, 4.6, e), bridge.z - 9 + 2 * e);
        q.set(bridge.x - 4, 1.5, bridge.z + 1);
      },
    },
  ];
}

export class AttractCamera {
  constructor(game) {
    this.game = game;
    this.shots = null;
    this.index = 0;
    this.t = 0;          // seconds into the current shot
    this.fading = false;
    this.pos = new THREE.Vector3();
    this.target = new THREE.Vector3();
    this.active = false;
    this.fadeTime = 0.55;
    this.breath = 0;
  }

  start() {
    const world = this.game.get('world');
    if (!this.shots || this._world !== world) { this.shots = buildShots(world); this._world = world; }
    this.active = true;
    this.t = 0;
    this._emit();
  }

  stop() {
    if (this.fading) this.game.get('renderer')?.fade?.(0, '#000', 0.3);
    this.fading = false;
    this.active = false;
  }

  next() { this.index = (this.index + 1) % this.shots.length; this.t = 0; this._emit(); }

  _emit() {
    const s = this.shots[this.index];
    this.game.events.emit('camera:shot', { id: s.id, name: s.name, index: this.index });
  }

  /** Writes position/target/fov; returns the fov to use. */
  update(raw, out) {
    if (!this.active) this.start();
    const s = this.shots[this.index];
    this.t += raw;
    this.breath += raw;
    const r = this.game.get('renderer');
    if (r?.fade && !this.fading && this.t > s.duration - this.fadeTime) {
      r.fade(1, '#000', this.fadeTime);
      this.fading = true;
    }
    if (this.t >= s.duration) {
      this.next();
      if (this.fading) { r?.fade?.(0, '#000', 0.9); this.fading = false; }
    }
    const shot = this.shots[this.index];
    shot.sample(Math.min(1, this.t / shot.duration), this.pos, this.target);
    // gentle handheld breathing
    this.pos.y += Math.sin(this.breath * 0.7) * 0.05;
    this.target.x += Math.sin(this.breath * 0.43) * 0.12;
    out.position.copy(this.pos);
    out.target.copy(this.target);
    out.fov = shot.fov;
    return out;
  }
}
