// VESPERA core: event bus, shared state, system registry and main loop.
// Systems live in src/systems/*.js and are discovered automatically (see main.js).
// A system module exports `default` = { name, order, init(game), update(dt, game), dispose?() }.
// Lower `order` runs first. Systems talk to each other ONLY through `game.events`,
// `game.state` and the service registry (`game.provide` / `game.get`).
import * as THREE from 'three';

export class EventBus {
  constructor() { this.map = new Map(); }
  on(type, fn) {
    if (!this.map.has(type)) this.map.set(type, new Set());
    this.map.get(type).add(fn);
    return () => this.off(type, fn);
  }
  once(type, fn) { const off = this.on(type, (p) => { off(); fn(p); }); return off; }
  off(type, fn) { this.map.get(type)?.delete(fn); }
  emit(type, payload) {
    const set = this.map.get(type);
    if (!set) return;
    for (const fn of [...set]) {
      try { fn(payload); } catch (e) { console.error(`[event ${type}]`, e); }
    }
  }
}

export class Game {
  constructor({ container, ui }) {
    this.container = container;   // <div id="game"> – the renderer canvas goes here
    this.ui = ui;                 // <div id="ui"> – HTML overlay for HUD/menus
    this.THREE = THREE;
    this.events = new EventBus();
    this.services = new Map();
    this.systems = [];
    this.time = 0;                // seconds of unpaused game time
    this.realTime = 0;
    this.timeScale = 1;
    this.paused = false;
    // Shared, serialisable game state. Systems may add their own keys
    // (namespaced by system name, e.g. state.progression = {...}).
    this.state = {
      mode: 'boot',               // boot | menu | playing | paused | gameover
      player: { hp: 100, maxHp: 100, stamina: 100, position: { x: 0, y: 0, z: 0 } },
      money: 0,
      xp: 0,
      level: 1,
    };
    // Filled by the renderer system:
    this.scene = null; this.camera = null; this.renderer = null;
  }

  provide(name, service) { this.services.set(name, service); this.events.emit('service:' + name, service); return service; }
  get(name) { return this.services.get(name); }
  /** Resolves when a service is provided (useful when init order is unknown). */
  waitFor(name) {
    if (this.services.has(name)) return Promise.resolve(this.services.get(name));
    return new Promise((res) => this.events.once('service:' + name, res));
  }

  setMode(mode) {
    const prev = this.state.mode;
    if (prev === mode) return;
    this.state.mode = mode;
    this.paused = mode !== 'playing';
    this.events.emit('mode', { mode, prev });
  }

  register(system) { this.systems.push(system); }

  async start() {
    this.systems.sort((a, b) => (a.order ?? 100) - (b.order ?? 100));
    for (const s of this.systems) {
      try { await s.init?.(this); }
      catch (e) { console.error(`[system ${s.name}] init failed`, e); s._broken = true; }
    }
    this.events.emit('ready', this);
    let last = performance.now();
    const loop = (now = performance.now()) => {
      const raw = Math.min(Math.max((now - last) / 1000, 0), 0.1);
      last = now;
      this.realTime += raw;
      const dt = this.paused ? 0 : raw * this.timeScale;
      this.time += dt;
      for (const s of this.systems) {
        if (s._broken || !s.update) continue;
        try { s.update(dt, this, raw); }
        catch (e) { console.error(`[system ${s.name}] update failed`, e); s._broken = true; }
      }
      this.events.emit('frame', { dt, raw });
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }
}
