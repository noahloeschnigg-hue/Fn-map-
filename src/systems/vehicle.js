// Vehicle system (order 32, service 'vehicle'): the Lichtkurier's vintage scooter.
// Model: src/vehicle/model.js · physics: src/vehicle/physics.js · effects: src/vehicle/fx.js
// engine sound fallback: src/vehicle/engineAudio.js · stunt ramps: src/vehicle/ramps.js · garage: src/vehicle/catalog.js
import * as THREE from 'three';
import { buildScooter, DIM } from '../vehicle/model.js';
import { ScooterPhysics, TUNING } from '../vehicle/physics.js';
import { SkidMarks, Puffs, VehicleLights } from '../vehicle/fx.js';
import { EngineAudio } from '../vehicle/engineAudio.js';
import { Ramps } from '../vehicle/ramps.js';
import { BASE_STATS, PAINTS, PARTS, findPaint, findPart } from '../vehicle/catalog.js';

const MOUNT_RANGE = 2.4;
const SUMMON_RANGE = 28;
const STAT_KEYS = ['topSpeed', 'accel', 'handling', 'boost'];
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _q = new THREE.Vector3();
const FALLBACK_COLORS = {
  paint: '#efe8d6', stripe: '#131315', chrome: '#e8eaec', metal: '#c8cacc', metal_dark: '#2e3034', tire: '#151516',
  rubber: '#161617', plastic: '#1a1b1d', engine: '#3a3b3e', brass: '#d6a84e', wood: '#8a6a48', glass: '#a9c2cc',
  cloth_bag: '#232327', seat_top: '#1d2333', seat_band: '#e9e0c8',
};

let game = null;
let service = null;
const offs = [];

class Vehicle {
  constructor(g) {
    this.game = g;
    this.M = g.get('materials');
    this.phys = new ScooterPhysics();
    this.mounted = false;
    this.engineOn = false;
    this.collider = null;
    this.parkedAt = null;
    this.autoDismount = false;
    this.cameraTarget = new THREE.Vector3();
    this.velocity = this.phys.velocity;
    this.forward = this.phys.forward;
    this.position = this.phys.position;
    this.catalog = { paints: PAINTS, parts: PARTS, baseStats: BASE_STATS };
    this.parts = {};
    for (const slot of Object.keys(PARTS)) this.parts[slot] = PARTS[slot][0].id;
    this.upgrades = { topSpeed: 0, accel: 0, handling: 0, boost: 0 };
    this.baseStats = { ...BASE_STATS };
    this.stats = { ...BASE_STATS };
    this.paint = PAINTS[0].color; this.paintId = PAINTS[0].id; this.stripe = PAINTS[0].stripe;
    this._ownMats = [];
    this._matCache = new Map();
    this._timers = { exhaust: 0, smoke: 0, surface: 0, engineEv: 0, safe: 0, scrape: 0, crash: 0, sweep: 0, dust: 0 };
    this._ramCd = new WeakMap();
    this._promptVisible = false;
    this.lastSafe = { position: new THREE.Vector3(), yaw: 0 };
    this.inWater = 0;
    this.odometer = 0; this.bestDrift = 0; this.totalDrift = 0; this.jumps = 0; this.bestAir = 0;
    this.surface = 'road';

    this.model = buildScooter((key, variant) => this._resolveMat(key, variant));
    this.object = this.model.root;
    this.seat = this.model.seat;
    this.headlightPosition = new THREE.Vector3();
    g.scene?.add(this.object);
    this._collectPaintMeshes();

    this.lights = new VehicleLights(this.model);
    this.skids = g.scene ? new SkidMarks(g.scene) : null;
    this.puffs = null; // created lazily when no vfx service is present

    this.ramps = new Ramps(g, this.M);
    g.scene?.add(this.ramps.group);
    this._out = { hit: false, depth: 0, normal: { x: 0, z: 0 }, collider: null };
    this._ignore = (col) => col === this.collider || col?.tag === 'ramp';
    this._applyPartsVisual();
    this._recomputeStats();
  }

  // ------------------------------------------------------------------ materials
  _resolveMat(key, variant) {
    const M = this.M;
    const ck = key + '|' + (variant || '');
    if (this._matCache.has(ck)) return this._matCache.get(ck);
    let m = null;
    const own = (mm) => { this._ownMats.push(mm); return mm; };
    if (M) {
      switch (key) {
        case 'paint': case 'rim': m = M.variant('scooter_paint', { color: this.paint }); break;
        case 'stripe': m = M.variant('scooter_stripe', { color: this.stripe || '#131315' }); break;
        case 'plastic': m = M.get('plastic_black'); break;
        case 'engine': m = M.get('metal_dark'); break;
        case 'spring': m = M.variant('metal_dark', { color: '#5a3a34' }); break;
        case 'cloth_bag': m = M.get('cloth_black'); break;
        case 'seat_top':
          m = variant === 'tan' ? M.get('leather_brown') : variant === 'sport' ? M.variant('leather', { color: '#3c3c42' }) : M.get('leather');
          break;
        case 'seat_band':
          m = variant === 'sport' ? M.variant('scooter_stripe', { color: '#b8261e' }) : M.variant('scooter_paint', { color: variant === 'tan' ? '#e2cfa6' : '#ece3cc' });
          break;
        case 'headlight': m = own(M.get('headlight').clone()); break;
        case 'taillight': m = own(M.get('taillight').clone()); break;
        case 'wood': case 'wood_dark': case 'chrome': case 'metal': case 'metal_dark': case 'tire': case 'rubber':
        case 'brass': case 'glass':
          m = M.get(key); break;
        default: break;
      }
    }
    if (!m) {
      const col = { produce: '#d9482b', bread: '#c98a46', plate: '#efe9da', headlight: '#fff6e0', taillight: '#7a0e0a' }[key] || FALLBACK_COLORS[key] || '#b0a898';
      const p = { color: col, roughness: key === 'chrome' ? 0.1 : 0.6, metalness: key === 'chrome' || key === 'metal' ? 1 : 0 };
      if (key === 'headlight') Object.assign(p, { emissive: '#fff1cc', emissiveIntensity: 0.6 });
      if (key === 'taillight') Object.assign(p, { emissive: '#ff2a18', emissiveIntensity: 0.4 });
      m = own(new THREE.MeshStandardMaterial(p));
    }
    this._matCache.set(ck, m);
    return m;
  }

  _collectPaintMeshes() {
    this._paintMeshes = []; this._stripeMeshes = []; this._rimMeshes = [];
    this.object.traverse((o) => {
      if (!o.isMesh) return;
      const k = o.userData.matKey;
      if (k === 'paint') this._paintMeshes.push(o);
      else if (k === 'stripe') this._stripeMeshes.push(o);
      else if (k === 'rim') this._rimMeshes.push(o);
    });
  }

  // ------------------------------------------------------------------ garage API
  /** setPaint('#hex' | paintId, stripeHex?) */
  setPaint(color, stripe) {
    const p = findPaint(color);
    this.paint = p.color; this.paintId = p.id;
    if (stripe) this.stripe = stripe; else if (p.stripe) this.stripe = p.stripe;
    this._matCache.delete('paint|'); this._matCache.delete('rim|'); this._matCache.delete('stripe|');
    const paint = this._resolveMat('paint'), stripeMat = this._resolveMat('stripe');
    for (const m of this._paintMeshes) m.material = paint;
    for (const m of this._stripeMeshes) if (m.parent?.name !== 'seat_sport') m.material = stripeMat;
    this._applyRim();
    this._sync();
    this.game.events.emit('vehicle:paint', { color: this.paint, stripe: this.stripe, id: this.paintId });
    return this.paint;
  }
  setStripe(hex) { return this.setPaint(this.paint, hex); }

  setPart(slot, id) {
    const part = findPart(slot, id);
    if (!part) { console.warn(`[vehicle] unknown part ${slot}/${id}`); return false; }
    this.parts[slot] = id;
    this._applyPartsVisual();
    this._recomputeStats();
    this._sync();
    this.game.events.emit('vehicle:part', { slot, id, part });
    return true;
  }
  getPart(slot) { return findPart(slot, this.parts[slot]); }

  _applyRim() {
    const id = this.parts.wheels;
    const m = id === 'chrome' ? this._resolveMat('chrome') : id === 'gold' ? this._resolveMat('brass') : this._resolveMat('rim');
    for (const r of this._rimMeshes) r.material = m;
  }

  _applyPartsVisual() {
    const P = this.model.parts;
    for (const slot of ['seat', 'rack', 'exhaust', 'mirrors']) {
      const groups = P[slot]; if (!groups) continue;
      for (const [id, g] of Object.entries(groups)) g.visible = id === this.parts[slot];
    }
    const tip = this.model.exhaustTips[this.parts.exhaust];
    if (tip) this.model.exhaustTip.position.copy(tip);
    this._applyRim();
    const L = findPart('lights', this.parts.lights);
    this.lights.power = L?.light ?? 1;
    this.lights.setColor(this.parts.lights === 'amber' ? 0xffc070 : this.parts.lights === 'bright' ? 0xf4f6ff : 0xffe7c2);
  }

  _recomputeStats() {
    const mods = { topSpeed: 0, accel: 0, handling: 0, boost: 0 };
    for (const slot of Object.keys(this.parts)) {
      const p = findPart(slot, this.parts[slot]);
      if (p?.stats) for (const k of STAT_KEYS) mods[k] += p.stats[k] || 0;
    }
    for (const k of STAT_KEYS) this.stats[k] = this.baseStats[k] * (1 + mods[k] + (this.upgrades[k] || 0));
    this.game.events.emit('vehicle:stats', { stats: { ...this.stats } });
    return this.stats;
  }
  /** Absolute base values (e.g. {topSpeed: 19}). */
  setStats(partial = {}) { for (const k of STAT_KEYS) if (Number.isFinite(partial[k])) this.baseStats[k] = partial[k]; this._recomputeStats(); this._sync(); return this.stats; }
  /** Sets the upgrade bonus fraction for a stat (0.1 = +10 %). */
  setUpgrade(stat, fraction) { if (!STAT_KEYS.includes(stat)) return false; this.upgrades[stat] = +fraction || 0; this._recomputeStats(); this._sync(); return true; }
  /** Adds to the upgrade bonus fraction. */
  upgrade(stat, amount = 0.1) { return this.setUpgrade(stat, (this.upgrades[stat] || 0) + amount); }

  // ------------------------------------------------------------------ getters (player/camera/UI contract)
  get speed() { return this.phys.speed; }
  get speedKmh() { return this.phys.speed * 3.6; }
  get forwardSpeed() { return this.phys.forwardSpeed; }
  get yaw() { return this.phys.yaw; }
  get steer() { return this.phys.steer; }
  get boosting() { return this.phys.boosting; }
  get boostAmount() { return this.phys.boosting ? 1 : 0; }
  get boostMeter() { return this.phys.boostMeter; }
  get drifting() { return this.phys.drifting; }
  get driftScore() { return Math.round(this.phys.driftScore); }
  get driftAngle() { return this.phys.driftAngle; }
  get driftMultiplier() { return this.phys.driftMult || 1; }
  get airborne() { return !this.phys.grounded; }
  get airTime() { return this.phys.airTime; }
  get lean() { return this.phys.lean; }
  get rpm() { return this.phys.rpm; }
  get gear() { return this.phys.gear; }
  get throttle() { return this.phys.throttle; }
  get braking() { return this.phys.brake > 0.3; }
  get onVehicle() { return this.mounted; }
  get rampList() { return this.ramps.list; }

  // ------------------------------------------------------------------ placement
  _world() { return this.game.get('world'); }
  groundAt(x, z) {
    const w = this._world();
    let g = 0;
    try { g = w?.groundHeight ? w.groundHeight(x, z) : 0; } catch { g = 0; }
    if (!Number.isFinite(g)) g = 0;
    const r = this.ramps.heightAt(x, z);
    return r > g ? r : g;
  }

  /** Teleports the scooter (keeps the rider seated). pos = Vector3/{x,y,z}, yaw in rad (0 = +Z). */
  teleport(pos, yaw = this.phys.yaw) {
    _v.set(pos.x ?? 0, 0, pos.z ?? 0);
    _v.y = this.groundAt(_v.x, _v.z);
    this.phys.setTransform(_v, yaw);
    this.phys.lastGround = _v.y;
    this.skids?.break('r'); this.skids?.break('f');
    this.lastSafe.position.copy(_v); this.lastSafe.yaw = yaw;
    this._updateVisual(0);
    this._park(true);
  }

  spawnAtDefault() {
    const w = this._world();
    const sp = w?.spawnPoints?.scooter;
    if (sp?.position) {
      const yaw = Number.isFinite(sp.yaw) ? sp.yaw : Math.atan2(sp.forward?.x ?? 0, sp.forward?.z ?? 1);
      this.teleport(sp.position, yaw);
    } else this.teleport({ x: -24.6, z: 9.3 }, -Math.PI / 2);
  }

  /** Brings the scooter next to the player (or to pos). */
  summon(pos) {
    const pl = this.game.get('player');
    if (this.mounted) return false;
    let p = pos, yaw = this.phys.yaw;
    if (!p && pl?.position) {
      const py = pl.yaw ?? 0;
      yaw = py;
      p = _v2.set(pl.position.x - Math.cos(py) * 1.4 + Math.sin(py) * 0.6, 0, pl.position.z + Math.sin(py) * 1.4 + Math.cos(py) * 0.6);
      const w = this._world();
      if (w?.resolveCollision) { p.y = 0; w.resolveCollision(p, 0.5, null, { height: 1.2, ignore: this._ignore }); }
    }
    if (!p) return false;
    this.teleport(p, yaw);
    this.game.events.emit('vfx', { type: 'dust', position: this.phys.position.clone(), amount: 1 });
    this.game.events.emit('sfx', { name: 'scooter_summon', position: this.phys.position.clone(), volume: 0.6 });
    this.game.events.emit('vehicle:summon', { vehicle: this, position: this.phys.position.clone() });
    return true;
  }

  // ------------------------------------------------------------------ mount
  distanceToPlayer() {
    const pl = this.game.get('player');
    if (!pl?.position) return Infinity;
    return Math.hypot(pl.position.x - this.phys.position.x, pl.position.z - this.phys.position.z);
  }

  canMount() {
    const pl = this.game.get('player');
    if (!pl || this.mounted || pl.onVehicle || pl.isDead || pl.dead) return false;
    if (Math.abs((pl.position?.y ?? 0) - this.phys.position.y) > 1.6) return false;
    return this.distanceToPlayer() <= MOUNT_RANGE && this.phys.speed < 3;
  }

  mount() {
    if (!this.canMount()) return false;
    const pl = this.game.get('player');
    this.mounted = true;
    this._park(false);
    let ok = true;
    if (pl.sitOn) ok = pl.sitOn(this) !== false;
    if (!ok) { this.mounted = false; this._park(true); return false; }
    this.engineOn = true;
    this.autoDismount = false;
    this.phys.bobV -= 0.6; this.phys.frontCompV -= 0.3;
    const pos = this.phys.position.clone();
    this.game.events.emit('vehicle:mount', { vehicle: this });
    this.game.events.emit('sfx', { name: 'scooter_start', position: pos, volume: 0.8 });
    this._puff(4, 0.9);
    this._setPrompt(false);
    this._ensureEngineAudio();
    this._sync();
    return true;
  }

  dismount({ force = false, ejected = false } = {}) {
    if (!this.mounted) return false;
    if (!force && this.phys.speed > 5) { this.autoDismount = true; return false; }
    const pl = this.game.get('player');
    this.mounted = false; this.autoDismount = false;
    if (pl?.vehicle === this && pl.standUp) pl.standUp();
    this.engineOn = false;
    if (this.phys.drifting) this._handleDriftEnd(this.phys.endDrift(false), true);
    this.phys.events.length = 0;
    this.game.events.emit('vehicle:dismount', { vehicle: this, ejected });
    this.game.events.emit('sfx', { name: 'scooter_stop', position: this.phys.position.clone(), volume: 0.6 });
    this._sync();
    return true;
  }

  // ------------------------------------------------------------------ parked collider
  _park(on) {
    const w = this._world();
    if (this.collider && w?.removeCollider) { w.removeCollider(this.collider); }
    this.collider = null;
    if (!on || !w?.addCollider) return;
    const p = this.phys.position, f = this.phys.forward;
    this.collider = w.addCollider({ type: 'box', x: p.x - f.x * 0.12, z: p.z - f.z * 0.12, hx: 0.86, hz: 0.27, ux: f.x, uz: f.z, h: 1.15, y0: p.y, tag: 'scooter', data: { vehicle: true } });
    this.parkedAt = p.clone();
  }

  // ------------------------------------------------------------------ update
  update(dt, raw) {
    const g = this.game;
    if (!dt) { this._engineSound(0, true); return; }
    const input = g.get('input');
    const pl = g.get('player');
    const playing = g.state.mode === 'playing';

    // rider got ejected / stood up on their own
    if (this.mounted && pl && pl.vehicle !== this) {
      this.mounted = false; this.engineOn = false; this.autoDismount = false;
      g.events.emit('vehicle:dismount', { vehicle: this, ejected: true });
    }

    // mount / dismount / summon
    if (playing && input?.pressed?.('mount')) {
      if (this.mounted) this.dismount();
      else if (this.canMount()) this.mount();
      else if (pl && !pl.onVehicle && !(pl.isDead || pl.dead) && this.distanceToPlayer() > SUMMON_RANGE) {
        this.summon();
        g.events.emit('ui:notify', { text: 'Roller herbeigerufen', kind: 'info' });
      }
    }
    if (this.mounted && playing && input?.codePressed?.('KeyH')) this.horn();

    // controls
    const ctl = this._ctl || (this._ctl = { throttle: 0, steer: 0, handbrake: false, boost: false, active: false, engineOn: false });
    const active = this.mounted && playing && !!input && !(pl?.isDead || pl?.dead);
    if (active) {
      const m = input.axis('move');
      ctl.throttle = clamp(m.y, -1, 1);
      ctl.steer = clamp(-m.x, -1, 1);
      ctl.handbrake = input.down('jump');
      ctl.boost = input.down('sprint');
    } else { ctl.throttle = 0; ctl.steer = 0; ctl.handbrake = false; ctl.boost = false; }
    if (this.autoDismount) {
      ctl.throttle = this.phys.forwardSpeed > 0.5 ? -1 : 0; ctl.boost = false;
      if (this.phys.speed < 2.5) this.dismount({ force: true });
    }
    if (!this.mounted && this.phys.speed > 0.05) { ctl.throttle = 0; } // coast to a stop
    ctl.active = this.mounted;
    ctl.engineOn = this.engineOn;
    // water: heavy drag
    this.phys.surfaceDrag = this.inWater > 0 ? 9 : this.phys.surfaceDrag;

    // physics sub-steps
    const steps = Math.min(6, Math.max(1, Math.ceil(dt / (1 / 90))));
    const h = dt / steps;
    const env = this._env || (this._env = { groundAt: (x, z) => this.groundAt(x, z), stats: this.stats });
    env.stats = this.stats;
    const p0x = this.phys.position.x, p0z = this.phys.position.z;
    for (let i = 0; i < steps; i++) {
      this.phys.step(h, ctl, env);
      this._collide(h);
    }
    this.odometer += Math.hypot(this.phys.position.x - p0x, this.phys.position.z - p0z);

    this._surface(dt);
    this._water(dt);
    this._handleEvents();
    this._updateVisual(dt);
    this._effects(dt);
    this._rams(dt);
    this._engineSound(dt, false);

    const env2 = g.get('environment');
    const night = env2 ? Math.max(env2.nightFactor || 0, (env2.lanternLevel || 0) * 0.85) : 0;
    this.lights.update(dt, this.engineOn, night, this.mounted ? Math.max(this.phys.brake, ctl.handbrake ? 0.6 : 0) : 0, g.get('renderer')?.quality, g.camera);
    this._night = night;

    // parked: re-place collider when the scooter came to rest somewhere new
    if (!this.mounted && this.phys.speed < 0.1 && this.phys.grounded) {
      if (!this.collider || !this.parkedAt || this.parkedAt.distanceToSquared(this.phys.position) > 0.04) this._park(true);
    }
    // safe spot for recovery
    this._timers.safe -= dt;
    if (this._timers.safe <= 0 && this.phys.grounded && this.inWater <= 0 && this.surface !== 'water') {
      this._timers.safe = 1;
      this.lastSafe.position.copy(this.phys.position); this.lastSafe.yaw = this.phys.yaw;
    }
    // prompt
    const near = playing && !this.mounted && this.canMount();
    this._setPrompt(near);

    this.skids?.update(dt);
    if (this.puffs) this.puffs.update(dt, g.renderer?.domElement?.height || 720);
    this.cameraTarget.copy(this.phys.position).y += 1.35;
    this._sync();
  }

  _setPrompt(visible) {
    if (visible === this._promptVisible) return;
    this._promptVisible = visible;
    const input = this.game.get('input');
    const text = input?.prompt ? input.prompt('mount', 'Aufsteigen') : '[F] Aufsteigen';
    this.game.events.emit('ui:prompt', { id: 'vehicle', text, visible, action: 'mount', position: this.phys.position.clone() });
  }

  _collide(h) {
    const w = this._world();
    if (!w?.resolveCollision) return;
    const P = this.phys, out = this._out;
    let best = null, bestD = 0;
    const samples = [[0.66, 0.3], [-0.58, 0.32], [0.05, 0.36]];
    for (const [off, r] of samples) {
      _q.copy(P.position).addScaledVector(P.forward, off);
      const qx = _q.x, qz = _q.z;
      out.hit = false; out.collider = null; out.normal.x = 0; out.normal.z = 0;
      try { w.resolveCollision(_q, r, out, { height: 1.25, ignore: this._ignore }); } catch { return; }
      const dx = _q.x - qx, dz = _q.z - qz;
      const d = Math.hypot(dx, dz);
      if (d > 1e-5) {
        P.position.x += dx; P.position.z += dz;
        if (d > bestD) {
          bestD = d;
          let nx = out.normal?.x || 0, nz = out.normal?.z || 0;
          const nl = Math.hypot(nx, nz);
          if (nl < 1e-4) { nx = dx / d; nz = dz / d; } else { nx /= nl; nz /= nl; }
          best = { nx, nz, collider: out.collider, off };
        }
      }
    }
    if (!best) return;
    const impact = P.collide(best.nx, best.nz);
    if (impact <= 0) return;
    const g = this.game;
    const pos = _v.copy(P.position).addScaledVector(P.forward, best.off).clone();
    pos.y += 0.4;
    if (impact > TUNING.crashSpeed && this._timers.crash <= 0) {
      this._timers.crash = 0.35;
      const hard = impact > TUNING.hardCrashSpeed;
      g.events.emit('vehicle:crash', { speed: impact, position: pos, normal: { x: best.nx, z: best.nz }, collider: best.collider || null, hard, vehicle: this });
      g.events.emit('vehicle:ram', { target: best.collider?.data?.target || null, collider: best.collider || null, kind: 'world', speed: impact, position: pos, velocity: P.velocity.clone(), vehicle: this });
      g.events.emit('sfx', { name: hard ? 'crash_hard' : 'crash', position: pos, volume: clamp(impact / 12, 0.3, 1) });
      g.events.emit('vfx', { type: 'sparks', position: pos, normal: { x: best.nx, y: 0.3, z: best.nz }, amount: clamp(impact / 8, 0.4, 2) });
      g.events.emit('vfx', { type: 'impact', position: pos, amount: clamp(impact / 10, 0.3, 1.5) });
      if (hard) g.get('renderer')?.flash?.('#ffffff', 0.18, 0.25);
    } else if (impact > 1.2 && this._timers.scrape <= 0) {
      this._timers.scrape = 0.25;
      g.events.emit('sfx', { name: 'scrape', position: pos, volume: clamp(impact / 6, 0.15, 0.6) });
      if (P.speed > 4) g.events.emit('vfx', { type: 'sparks', position: pos, normal: { x: best.nx, y: 0.2, z: best.nz }, amount: 0.3 });
    }
  }

  _surface(dt) {
    this._timers.surface -= dt;
    if (this._timers.surface > 0) return;
    this._timers.surface = 0.12;
    const w = this._world();
    const p = this.phys.position;
    let s = 'road';
    try { s = w?.surfaceAt?.(p.x, p.z) || 'road'; } catch { s = 'road'; }
    if (this.ramps.heightAt(p.x, p.z) > -Infinity) s = 'ramp';
    this.surface = s;
    const P = this.phys;
    switch (s) {
      case 'road': case 'bridge': case 'ramp': P.surfaceDrag = 0; P.surfaceGrip = 1; P.surfaceRough = s === 'ramp' ? 0.5 : 0.12; break;
      case 'sidewalk': case 'plaza': case 'alley': case 'promenade': case 'landmark': P.surfaceDrag = 0.15; P.surfaceGrip = 0.95; P.surfaceRough = 0.55; break;
      case 'park': case 'path': P.surfaceDrag = 0.7; P.surfaceGrip = 0.8; P.surfaceRough = 0.6; break;
      case 'country': P.surfaceDrag = 1.0; P.surfaceGrip = 0.75; P.surfaceRough = 0.8; break;
      case 'water': P.surfaceDrag = 6; P.surfaceGrip = 0.5; P.surfaceRough = 0.3; break;
      default: P.surfaceDrag = 0.2; P.surfaceGrip = 0.9; P.surfaceRough = 0.4;
    }
  }

  _water(dt) {
    const w = this._world();
    const p = this.phys.position;
    let wet = false;
    try { wet = !!w?.isWater?.(p.x, p.z) && p.y < (w.waterLevel ?? -1.8) + 0.35; } catch { wet = false; }
    if (wet) {
      if (this.inWater <= 0) {
        this.game.events.emit('vfx', { type: 'splash', position: p.clone().setY(w.waterLevel ?? p.y), amount: clamp(this.phys.speed / 8, 0.6, 2) });
        this.game.events.emit('sfx', { name: 'splash', position: p.clone(), volume: 0.9 });
        if (this.phys.drifting) this._handleDriftEnd(this.phys.endDrift(true), true);
      }
      this.inWater += dt;
      if (this.inWater > 1.6) {
        this.inWater = 0;
        this.teleport(this.lastSafe.position, this.lastSafe.yaw);
        this.game.events.emit('ui:notify', { text: 'Roller aus dem Fluss geborgen', kind: 'warning' });
        this.game.events.emit('vehicle:recovered', { vehicle: this, position: this.phys.position.clone() });
      }
    } else this.inWater = 0;
  }

  _handleEvents() {
    const P = this.phys, g = this.game;
    const evs = P.events;
    for (const e of evs) {
      switch (e.type) {
        case 'driftStart':
          g.events.emit('vehicle:driftStart', { dir: e.dir, vehicle: this });
          g.events.emit('sfx', { name: 'tire_screech', position: P.position.clone(), volume: 0.7 });
          break;
        case 'driftEnd': this._handleDriftEnd(e.score, e.failed, e.time); break;
        case 'boost':
          g.events.emit('vehicle:boost', { active: e.active, meter: P.boostMeter, vehicle: this });
          if (e.active) {
            g.events.emit('sfx', { name: 'boost_start', position: P.position.clone(), volume: 0.8 });
          }
          break;
        case 'boostEmpty':
          g.events.emit('vehicle:boostEmpty', { vehicle: this });
          g.events.emit('sfx', { name: 'boost_empty', volume: 0.5 });
          break;
        case 'shift':
          g.events.emit('sfx', { name: 'scooter_shift', position: P.position.clone(), volume: 0.4, gear: e.gear });
          this._puff(2, 0.6);
          break;
        case 'takeoff':
          g.events.emit('vehicle:takeoff', { vehicle: this, speed: e.speed, vy: e.vy });
          break;
        case 'land': {
          const pos = P.position.clone();
          if (e.airTime > 0.35) {
            this.jumps++;
            this.bestAir = Math.max(this.bestAir, e.airTime);
            g.events.emit('vehicle:jump', { airTime: e.airTime, speed: e.speed, score: Math.round(e.airTime * 250 + e.speed * 10), position: pos, vehicle: this });
          }
          g.events.emit('vehicle:land', { impact: e.impact, airTime: e.airTime, position: pos, vehicle: this });
          if (e.impact > 0.25) {
            g.events.emit('sfx', { name: 'scooter_land', position: pos, volume: clamp(e.impact, 0.2, 1) });
            g.events.emit('vfx', { type: 'dust', position: pos, amount: clamp(e.impact, 0.3, 1.5) });
            g.events.emit('input:rumble', { strong: clamp(e.impact * 0.6, 0, 1), weak: 0.5, duration: 180 });
          }
          break;
        }
        default: break;
      }
    }
    evs.length = 0;
  }

  _handleDriftEnd(score, failed, time = 0) {
    const g = this.game;
    if (!score || score < 1) return;
    if (failed) {
      g.events.emit('vehicle:driftFail', { score, vehicle: this });
      g.events.emit('ui:notify', { text: 'Drift verpatzt!', kind: 'warning' });
      return;
    }
    if (score < 40) return;
    this.bestDrift = Math.max(this.bestDrift, score);
    this.totalDrift += score;
    const bonus = Math.min(0.35, score / 2600);
    this.phys.boostMeter = Math.min(1, this.phys.boostMeter + bonus);
    g.events.emit('vehicle:drift', { score, time, boostBonus: bonus, best: this.bestDrift, position: this.phys.position.clone(), vehicle: this });
  }

  _updateVisual(dt) {
    const P = this.phys, m = this.model;
    m.root.position.copy(P.position);
    m.root.rotation.y = P.yaw;
    m.chassis.rotation.x = P.pitch;
    m.chassis.rotation.z = P.lean;
    m.body.position.y = P.bob;
    m.body.rotation.x = P.bodyPitch - P.frontComp * 0.7;
    m.steerYaw.rotation.y = P.steerAngle;
    m.frontWheelMount.position.copy(m.frontWheelRest);
    m.frontWheelMount.position.y -= P.bob - P.frontComp * 0.5;
    m.frontWheel.rotation.x = P.wheelSpinF;
    m.rearWheel.rotation.x = P.wheelSpinR;
    // centre stand folds up while riding
    const standTarget = this.mounted || P.speed > 0.5 ? 1.35 : 0;
    m.stand.rotation.x += (standTarget - m.stand.rotation.x) * (dt ? 1 - Math.exp(-dt * 10) : 1);
    // on the stand the body sits a touch higher and perfectly upright
    if (!this.mounted && P.speed < 0.3) m.body.position.y += 0.015 * (1 - m.stand.rotation.x / 1.35);
  }

  _puff(n = 1, amount = 0.5) {
    const g = this.game, P = this.phys;
    const tip = this.model.exhaustTip.getWorldPosition(_v);
    const vel = _v2.copy(P.forward).multiplyScalar(-1.2).add(P.velocity).multiplyScalar(0.6);
    vel.y = 0.3;
    for (let i = 0; i < n; i++) {
      if (g.get('vfx')) g.events.emit('vfx', { type: 'exhaust', position: tip.clone(), velocity: vel.clone(), amount, boost: P.boosting });
      else {
        if (!this.puffs && g.scene) this.puffs = new Puffs(g.scene);
        this.puffs?.emit(tip, _q.set(vel.x + (Math.random() - 0.5) * 0.4, vel.y + Math.random() * 0.3, vel.z + (Math.random() - 0.5) * 0.4), { size: 0.06 + 0.08 * amount, life: 0.7 + 0.6 * amount, shade: 0.72 * (1 - 0.65 * (this._night || 0)) });
      }
    }
  }

  _smoke(pos, amount) {
    const g = this.game, P = this.phys;
    if (g.get('vfx')) { g.events.emit('vfx', { type: 'tireSmoke', position: pos.clone(), velocity: P.velocity.clone().multiplyScalar(0.3), amount }); return; }
    if (!this.puffs && g.scene) this.puffs = new Puffs(g.scene);
    this.puffs?.emit(pos, _q.set(P.velocity.x * 0.25 + (Math.random() - 0.5), 0.4 + Math.random() * 0.4, P.velocity.z * 0.25 + (Math.random() - 0.5)), { size: 0.25 + 0.25 * amount, life: 1.5, shade: 0.88 * (1 - 0.6 * (this._night || 0)) });
  }

  _effects(dt) {
    const P = this.phys, g = this.game, T = this._timers;
    for (const k of ['exhaust', 'smoke', 'scrape', 'crash', 'dust']) T[k] -= dt;
    // exhaust
    if (this.engineOn && T.exhaust <= 0) {
      T.exhaust = P.boosting ? 0.05 : 0.22 - 0.14 * P.throttle;
      this._puff(1, 0.25 + 0.6 * P.throttle + (P.boosting ? 0.6 : 0));
      if (P.boosting) g.events.emit('vfx', { type: 'boostFlame', position: this.model.exhaustTip.getWorldPosition(new THREE.Vector3()), direction: P.forward.clone().negate() });
    }
    // tyre marks + smoke
    const rear = _v.copy(P.position).addScaledVector(P.forward, -0.56);
    const front = _v2.copy(P.position).addScaledVector(P.forward, 0.64);
    const skidRear = P.grounded && (P.drifting || P.burnout || (P.brake > 0.7 && P.speed > 6) || (this._ctl?.handbrake && P.speed > 3));
    const skidFront = P.grounded && P.brake > 0.75 && P.speed > 7;
    const paved = this.surface !== 'park' && this.surface !== 'country' && this.surface !== 'path' && this.surface !== 'water';
    if (this.skids) {
      if (skidRear && paved) this.skids.add('r', rear, P.left, 0.05, P.drifting || P.burnout ? 0.55 : 0.35); else this.skids.break('r');
      if (skidFront && paved) this.skids.add('f', front, P.left, 0.045, 0.3); else this.skids.break('f');
    }
    if ((P.drifting || P.burnout) && T.smoke <= 0) {
      T.smoke = 0.07;
      if (paved) this._smoke(rear, P.burnout ? 1 : clamp(Math.abs(P.driftAngle) * 1.5, 0.3, 1));
    }
    if (P.grounded && !paved && P.speed > 5 && T.dust <= 0) {
      T.dust = 0.12;
      g.events.emit('vfx', { type: 'dust', position: rear.clone(), amount: clamp(P.speed / 15, 0.2, 0.8) });
    }
  }

  _rams(dt) {
    const g = this.game, P = this.phys;
    if (!this.mounted || P.speed < 3) return;
    const front = _v.copy(P.position).addScaledVector(P.forward, 0.55);
    front.y += 0.5;
    this._timers.sweep -= dt;
    if (this._timers.sweep <= 0) {
      this._timers.sweep = 0.05;
      g.events.emit('vehicle:sweep', { position: front.clone(), forward: P.forward.clone(), velocity: P.velocity.clone(), speed: P.speed, radius: 0.9, vehicle: this });
    }
    const en = g.get('enemies');
    if (!en) return;
    let list = null;
    try { list = typeof en.getAll === 'function' ? en.getAll() : (en.list || en.active || en.enemies || null); } catch { list = null; }
    if (!list || typeof list[Symbol.iterator] !== 'function') return;
    const now = g.time;
    for (const e of list) {
      if (!e || e.dead || e.alive === false || e.hp <= 0) continue;
      const ep = e.position || e.object?.position || e.mesh?.position || e.root?.position;
      if (!ep) continue;
      const dx = ep.x - front.x, dz = ep.z - front.z;
      const r = (e.radius ?? 0.6) + 0.55;
      if (dx * dx + dz * dz > r * r) continue;
      if (Math.abs((ep.y ?? 0) - P.position.y) > 2.5) continue;
      if ((this._ramCd.get(e) || -1) > now) continue;
      const approach = (dx * P.velocity.x + dz * P.velocity.z) / (Math.hypot(dx, dz) || 1);
      if (approach < 1.5) continue;
      this._ramCd.set(e, now + 0.6);
      const pos = new THREE.Vector3(ep.x, (ep.y ?? 0) + 0.8, ep.z);
      g.events.emit('vehicle:ram', { target: e, kind: 'enemy', speed: P.speed, damage: Math.round(P.speed * (P.boosting ? 5 : 3.5)), position: pos, velocity: P.velocity.clone(), forward: P.forward.clone(), vehicle: this });
      g.events.emit('camera:shake', { strength: 0.25, duration: 0.18 });
      g.events.emit('sfx', { name: 'ram_hit', position: pos, volume: 0.8 });
      P.velocity.multiplyScalar(0.82);
    }
  }

  horn() {
    const pos = this.phys.position.clone();
    this.game.events.emit('vehicle:horn', { position: pos, vehicle: this });
    if (this._engine) this._engine.horn();
    else this.game.events.emit('sfx', { name: 'scooter_horn', position: pos, volume: 0.8 });
  }

  // ------------------------------------------------------------------ engine sound
  _audioEngineApi() {
    const a = this.game.get('audio');
    if (!a) return null;
    if (typeof a.setEngine === 'function') return (p) => a.setEngine(p);
    if (a.engine && typeof a.engine.set === 'function') return (p) => a.engine.set(p);
    if (a.engine && typeof a.engine.update === 'function') return (p) => a.engine.update(p);
    return null;
  }

  _ensureEngineAudio() {
    if (this._engine || this._audioEngineApi()) return;
    try {
      const a = this.game.get('audio');
      const ctx = a?.ctx || a?.context || a?.audioContext || this._ctx || (this._ctx = new (window.AudioContext || window.webkitAudioContext)());
      if (!ctx || typeof ctx.createOscillator !== 'function') return;
      if (ctx.state === 'suspended') ctx.resume?.();
      const dest = [a?.sfxBus, a?.sfxGain, a?.buses?.sfx, a?.master, a?.masterGain].find((n) => n && typeof n.connect === 'function' && n.context === ctx) || ctx.destination;
      this._engine = new EngineAudio(ctx, dest);
    } catch (e) { this._engine = null; console.warn('[vehicle] engine audio unavailable', e?.message); }
  }

  _engineSound(dt, paused) {
    const P = this.phys;
    const pitchMul = this.parts.exhaust === 'racing' ? 1.12 : this.parts.exhaust === 'sport' ? 1.05 : 1;
    const params = {
      rpm: P.rpm, throttle: P.throttle, on: this.engineOn && !paused, speed: P.speed, boost: P.boosting, gear: P.gear,
      drifting: P.drifting, airborne: !P.grounded, position: P.position, pitchMul, exhaust: this.parts.exhaust,
    };
    const api = this._audioEngineApi();
    if (api) { try { api(params); } catch { /* audio service failure is not fatal */ } }
    else if (this._engine) this._engine.set(params);
    this._timers.engineEv -= dt;
    if (!paused && this._timers.engineEv <= 0 && (this.engineOn || this._wasOn)) {
      this._timers.engineEv = 0.1;
      this.game.events.emit('vehicle:engine', { rpm: P.rpm, throttle: P.throttle, on: this.engineOn, speed: P.speed, boost: P.boosting, gear: P.gear, drifting: P.drifting, position: P.position.clone() });
    }
    this._wasOn = this.engineOn;
  }

  // ------------------------------------------------------------------ state
  _sync() {
    const st = this.game.state;
    const s = st.vehicle || (st.vehicle = {});
    const P = this.phys;
    s.paint = this.paint; s.paintId = this.paintId; s.stripe = this.stripe;
    s.parts = { ...this.parts };
    s.upgrades = { ...this.upgrades };
    s.baseStats = { ...this.baseStats };
    s.stats = { ...this.stats };
    const pos = s.position || (s.position = { x: 0, y: 0, z: 0 });
    pos.x = P.position.x; pos.y = P.position.y; pos.z = P.position.z;
    s.yaw = P.yaw;
    s.mounted = this.mounted;
    s.speed = P.speed; s.speedKmh = P.speed * 3.6;
    s.boost = P.boostMeter; s.boosting = P.boosting;
    s.drifting = P.drifting; s.driftScore = Math.round(P.driftScore); s.driftMultiplier = P.driftMult || 1;
    s.airborne = !P.grounded; s.gear = P.gear; s.rpm = P.rpm;
    s.odometer = Math.round(this.odometer); s.bestDrift = this.bestDrift; s.totalDrift = Math.round(this.totalDrift);
    s.jumps = this.jumps; s.bestAir = Math.round(this.bestAir * 100) / 100;
  }

  load(s) {
    if (!s) return;
    if (s.upgrades) for (const k of STAT_KEYS) this.upgrades[k] = +s.upgrades[k] || 0;
    if (s.baseStats) for (const k of STAT_KEYS) if (Number.isFinite(s.baseStats[k])) this.baseStats[k] = s.baseStats[k];
    if (s.parts) for (const [slot, id] of Object.entries(s.parts)) if (findPart(slot, id)) this.parts[slot] = id;
    this._applyPartsVisual();
    this._recomputeStats();
    if (s.paint) this.setPaint(s.paintId && s.paintId !== 'custom' ? s.paintId : s.paint, s.stripe);
    this.odometer = +s.odometer || 0; this.bestDrift = +s.bestDrift || 0; this.totalDrift = +s.totalDrift || 0;
    this.jumps = +s.jumps || 0; this.bestAir = +s.bestAir || 0;
    if (s.position && Number.isFinite(s.position.x)) this.teleport(s.position, Number.isFinite(s.yaw) ? s.yaw : 0);
    if (Number.isFinite(s.boost)) this.phys.boostMeter = clamp(s.boost, 0, 1);
  }

  reset() {
    if (this.mounted) this.dismount({ force: true });
    for (const slot of Object.keys(PARTS)) this.parts[slot] = PARTS[slot][0].id;
    for (const k of STAT_KEYS) this.upgrades[k] = 0;
    this.baseStats = { ...BASE_STATS };
    this._applyPartsVisual();
    this._recomputeStats();
    this.setPaint(PAINTS[0].id);
    this.odometer = 0; this.bestDrift = 0; this.totalDrift = 0; this.jumps = 0; this.bestAir = 0;
    this.phys.boostMeter = 1;
    this.spawnAtDefault();
  }

  dispose() {
    this._setPrompt(false);
    const w = this._world();
    if (this.collider) w?.removeCollider?.(this.collider);
    this.object.removeFromParent();
    this.object.traverse((o) => { if (o.isMesh) o.geometry?.dispose(); });
    this.lights.dispose();
    this.skids?.dispose(); this.puffs?.dispose();
    this.ramps.dispose();
    for (const m of this._ownMats) m.dispose?.();
    this._engine?.dispose();
    if (this._ctx) this._ctx.close?.();
  }
}

export default {
  name: 'vehicle',
  order: 32,
  init(g) {
    game = g;
    service = new Vehicle(g);
    const world = g.get('world');
    if (world) { service.ramps.autoPlace(world); service.spawnAtDefault(); }
    else service.teleport({ x: 2, z: 3 }, -Math.PI / 2);
    if (g.state.vehicle && g.state.vehicle.paint) service.load(g.state.vehicle);
    service._sync();
    g.provide('vehicle', service);

    const ev = g.events;
    offs.push(ev.on('service:world', (w) => { if (!service.ramps.list.length) service.ramps.autoPlace(w); if (!service.mounted) service.spawnAtDefault(); }));
    offs.push(ev.on('game:new', () => service.reset()));
    offs.push(ev.on('game:load', () => service.load(g.state.vehicle)));
    offs.push(ev.on('player:ejected', () => { if (service.mounted) service.dismount({ force: true, ejected: true }); }));
    offs.push(ev.on('vehicle:setPaint', (p) => service.setPaint(p?.color ?? p?.id ?? p, p?.stripe)));
    offs.push(ev.on('vehicle:setPart', (p) => p && service.setPart(p.slot, p.id)));
    offs.push(ev.on('vehicle:upgrade', (p) => p && (p.fraction !== undefined ? service.setUpgrade(p.stat, p.fraction) : service.upgrade(p.stat, p.amount ?? 0.1))));
    offs.push(ev.on('vehicle:requestMount', () => service.mount()));
    offs.push(ev.on('vehicle:requestDismount', (p) => service.dismount({ force: !!p?.force })));
    offs.push(ev.on('vehicle:requestSummon', (p) => service.summon(p?.position)));
    offs.push(ev.on('mode', ({ mode }) => { if (mode !== 'playing') service._setPrompt(false); }));
  },
  update(dt, g, raw) { service?.update(dt, raw); },
  dispose() {
    for (const off of offs.splice(0)) off();
    service?.dispose();
    game?.services.delete('vehicle');
    service = null; game = null;
  },
};


