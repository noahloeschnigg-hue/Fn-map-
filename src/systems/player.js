// Player system (order 30, service 'player'): the Lichtkurier character, its procedural animation
// and the on-foot third-person controller. See docs/systems/player.md.
import * as THREE from 'three';
import { buildRig, DIM } from '../player/rig.js';
import { Animator, ATTACKS } from '../player/animator.js';

const CFG = {
  walkSpeed: 1.8, runSpeed: 4.6, sprintSpeed: 7.2,
  accel: 28, decel: 22, airAccel: 7, turnSpeed: 13,
  jumpVel: 6.6, gravity: 21, maxFall: 40,
  radius: 0.34, height: 1.8, stepHeight: 0.45,
  maxStamina: 100, sprintCost: 18, dodgeCost: 24, jumpCost: 6, attackCost: 5,
  staminaRegen: 34, regenDelay: 0.75, exhaustRecover: 30,
  rollDuration: 0.6, rollSpeed: 8.6, rollIframes: [0.04, 0.44],
  hurtIframes: 0.75, hitStun: 0.4,
  coyote: 0.12, jumpBuffer: 0.15,
  comboGrace: 0.35, holsterAfter: 3.2,
};

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _q = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, 'YXZ');

function vecFrom(p) {
  if (!p) return null;
  const src = p.isVector3 ? p : p.position || p;
  if (typeof src.x !== 'number') return null;
  return new THREE.Vector3(src.x, src.y ?? 0, src.z);
}

class PlayerService {
  constructor(game) {
    this.game = game;
    this.cfg = CFG;
    this.rig = buildRig(game);
    this.object = this.rig.root;
    this.position = this.object.position;           // live Vector3 (feet)
    this.velocity = new THREE.Vector3();
    this.forward = new THREE.Vector3(0, 0, 1);
    this.yaw = 0;
    this.headPosition = new THREE.Vector3();
    this.cameraTarget = new THREE.Vector3();
    this.weaponTip = this.rig.baton.tip;
    this.lantern = this.rig.lantern;
    this.animator = new Animator(this.rig);
    this.controlEnabled = true;
    this.cameraHeight = 1.55;
    this.vehicle = null;
    this.dead = false;
    this.grounded = true;
    this.airTime = 0; this.coyote = 0; this.jumpBuf = 0; this.peakFallVel = 0;
    this.iframes = 0; this.regenWait = 0; this.exhausted = false;
    this.comboWindow = 0; this.nextCombo = 0; this.holsterTimer = 0; this.batonDrawn = false;
    this.lanternLevel = 0; this.lanternOverride = null;
    this.autoRespawn = 0;
    this.anim = {
      state: 'idle', group: 'loco', speed: 0, grounded: true, vy: 0, yaw: 0, velocity: this.velocity,
      turnRate: 0, lookYaw: 0, lookPitch: 0, sprinting: false, jumpStretch: 0,
      attack: { active: false, index: 0, t: 1, time: 0, hitDone: false, queued: false, combo: 0 },
      roll: { active: false, t: 1, dir: new THREE.Vector3() },
      hit: { t: 1, dir: 1, side: 0 },
      land: { t: 1, impact: 0 },
      death: { t: 0 },
      seat: { steer: 0, boost: 0 },
      wind: { x: 0, z: 0 },
      phase: 0,
    };
    this.animator.onFootstep = (side, pos, strength) => this._footstep(side, pos, strength);
    this._fallbackCam = { yaw: Math.PI, pitch: 0.28, dist: 4.4, pos: new THREE.Vector3(), init: false };
  }

  // ---------------------------------------------------------------- public API
  get state() { return this.game.state.player; }
  get hp() { return this.state.hp; }
  get maxHp() { return this.state.maxHp; }
  get stamina() { return this.state.stamina; }
  get maxStamina() { return this.state.maxStamina ?? CFG.maxStamina; }
  get onVehicle() { return !!this.vehicle; }
  get isDead() { return this.dead; }
  get invulnerable() { return this.iframes > 0 || this.dead; }
  get isAttacking() { return this.anim.attack.active; }
  get isRolling() { return this.anim.roll.active; }

  setVisible(v) { this.object.visible = !!v; }
  setControlEnabled(v) { this.controlEnabled = !!v; }
  /** null = automatic (night / dark weather), otherwise 0..1 */
  setLanternOverride(v) { this.lanternOverride = v === null || v === undefined ? null : clamp(+v, 0, 2); }

  teleport(pos, yaw) {
    const p = vecFrom(pos); if (!p) return;
    this.position.copy(p);
    const gh = this._ground(p.x, p.z);
    if (!Number.isFinite(p.y) || p.y < gh) this.position.y = gh;
    if (typeof yaw === 'number') this.yaw = yaw;
    this.velocity.set(0, 0, 0);
    this.object.rotation.set(0, this.yaw, 0);
    this.animator.reset();
    this._syncState();
  }

  sitOn(vehicle) {
    if (!vehicle || this.dead) return false;
    this._cancelActions();
    this.vehicle = vehicle;
    this._holster();
    this.velocity.set(0, 0, 0);
    this.state.onVehicle = true;
    this._followSeat();
    this.game.events.emit('player:seated', { vehicle });
    return true;
  }

  standUp() {
    const v = this.vehicle;
    if (!v) return false;
    this.vehicle = null;
    this.state.onVehicle = false;
    // step off to the left side of the vehicle
    const seat = this._seatTransform(v);
    _e.setFromQuaternion(seat.quaternion, 'YXZ');
    const yaw = _e.y;
    const side = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw)); // vehicle's left (+X local)
    const p = seat.position.clone().addScaledVector(side, 0.85);
    p.y = this._ground(p.x, p.z);
    this.object.quaternion.identity();
    this.teleport(p, yaw);
    this._collide(this.position);
    this.anim.land.t = 0; this.anim.land.impact = 0.35;
    this.game.events.emit('player:stood', { vehicle: v });
    return true;
  }

  damage(amount, source) {
    amount = +amount || 0;
    if (amount <= 0 || this.dead || this.iframes > 0) return false;
    const st = this.state;
    st.hp = Math.max(0, st.hp - amount);
    this.iframes = CFG.hurtIframes;
    // direction of the hit relative to facing
    const sp = vecFrom(source?.position || source);
    let dir = 1, side = 0;
    if (sp) {
      _v1.subVectors(sp, this.position); _v1.y = 0;
      if (_v1.lengthSq() > 1e-4) {
        _v1.normalize();
        dir = _v1.dot(this.forward) >= -0.2 ? 1 : -1;
        side = clamp(_v1.x * Math.cos(this.yaw) - _v1.z * Math.sin(this.yaw), -1, 1);
        if (!this.vehicle && !this.anim.roll.active) this.velocity.addScaledVector(_v1, -3.2);
      }
    }
    const h = this.anim.hit; h.t = 0; h.dir = dir; h.side = side;
    if (this.anim.attack.active && amount >= 8) this.anim.attack.active = false;
    this.game.events.emit('player:damaged', { amount, source, hp: st.hp, maxHp: st.maxHp });
    this.game.events.emit('sfx', { name: 'player_hurt', position: this.position.clone(), volume: clamp(amount / 30, 0.4, 1) });
    if (st.hp <= 0) this._die(source);
    return true;
  }

  heal(n) {
    n = +n || 0;
    if (n <= 0 || this.dead) return 0;
    const st = this.state;
    const before = st.hp;
    st.hp = Math.min(st.maxHp, st.hp + n);
    const amount = st.hp - before;
    if (amount > 0) this.game.events.emit('player:healed', { amount, hp: st.hp });
    return amount;
  }

  restoreStamina(n = Infinity) {
    const st = this.state; st.stamina = Math.min(this.maxStamina, st.stamina + n);
    if (st.stamina > CFG.exhaustRecover) this.exhausted = false;
  }

  respawn(pos) {
    if (this.vehicle) { this.vehicle = null; this.state.onVehicle = false; }
    const st = this.state;
    st.hp = st.maxHp; st.stamina = this.maxStamina;
    this.dead = false; this.exhausted = false; this.autoRespawn = 0;
    this._cancelActions();
    this.anim.death.t = 0;
    this.iframes = 1.5;
    this.object.quaternion.identity();
    const sp = this._spawnPoint(pos);
    this.teleport(sp.position, sp.yaw);
    this.anim.land.t = 0; this.anim.land.impact = 0.5;
    this.setVisible(true);
    this.anim.group = 'loco'; this.anim.state = 'idle'; this.anim.speed = 0;
    this.animator.update(1 / 60, this.anim, (x, z) => this._ground(x, z)); // settle into the rest pose even while paused
    this.game.events.emit('player:respawn', { position: this.position.clone() });
  }

  // ---------------------------------------------------------------- internals
  _world() { return this.game.get('world'); }
  _ground(x, z) {
    const w = this._world();
    if (w && typeof w.groundHeight === 'function') {
      try { const h = w.groundHeight(x, z); if (Number.isFinite(h)) return h; } catch { /* ignore */ }
    }
    return 0;
  }
  _collide(pos) {
    const w = this._world();
    if (!w || typeof w.resolveCollision !== 'function') return;
    try {
      const r = w.resolveCollision(pos, CFG.radius, CFG.height);
      if (r && r !== pos && Number.isFinite(r.x) && Number.isFinite(r.z)) { pos.x = r.x; pos.z = r.z; }
    } catch { /* ignore */ }
  }
  _spawnPoint(override) {
    let p = vecFrom(override), yaw = 0;
    if (!p) {
      const sp = this._world()?.spawnPoints?.player;
      p = vecFrom(sp);
      if (sp && typeof sp.yaw === 'number') yaw = sp.yaw;
      else if (sp && typeof sp.rotation === 'number') yaw = sp.rotation;
    }
    if (!p) p = new THREE.Vector3(0, 0, 0);
    p.y = Math.max(Number.isFinite(p.y) ? p.y : 0, this._ground(p.x, p.z));
    return { position: p, yaw };
  }
  _cancelActions() {
    const a = this.anim;
    a.attack.active = false; a.attack.queued = false; a.roll.active = false; a.hit.t = 1; a.land.t = 1;
  }
  _die(source) {
    if (this.dead) return;
    if (this.vehicle) { const v = this.vehicle; this.standUp(); this.game.events.emit('player:ejected', { vehicle: v }); }
    this.dead = true;
    this._cancelActions();
    this.anim.death.t = 0;
    this.velocity.x *= 0.3; this.velocity.z *= 0.3;
    this.game.events.emit('player:died', { source, position: this.position.clone() });
    this.game.events.emit('sfx', { name: 'player_death', position: this.position.clone() });
    this.autoRespawn = 4.5;
  }
  _draw() {
    if (this.batonDrawn) return;
    const b = this.rig.baton;
    b.grip.add(b.object); b.object.position.set(0, 0, 0); b.object.rotation.set(0, 0, 0);
    this.batonDrawn = true;
  }
  _holster() {
    if (!this.batonDrawn) return;
    const b = this.rig.baton;
    b.holster.add(b.object); b.object.position.set(0, 0, 0); b.object.rotation.set(0, 0, 0);
    this.batonDrawn = false;
  }
  _seatTransform(v) {
    const out = this._seatOut || (this._seatOut = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() });
    const seat = v.seat?.isObject3D ? v.seat : v.seatObject?.isObject3D ? v.seatObject : null;
    if (seat) {
      seat.updateWorldMatrix(true, false);
      seat.matrixWorld.decompose(out.position, out.quaternion, _v2);
      return out;
    }
    const obj = [v.object, v.mesh, v.group, v.root].find((o) => o?.isObject3D);
    if (obj) {
      obj.updateWorldMatrix(true, false);
      out.position.set(0, 0.78, -0.12);
      const off = v.seatOffset; if (off) out.position.set(off.x ?? 0, off.y ?? 0.78, off.z ?? -0.12);
      out.position.applyMatrix4(obj.matrixWorld);
      obj.matrixWorld.decompose(_v1, out.quaternion, _v2);
      return out;
    }
    const p = vecFrom(v.position);
    out.position.copy(p || this.position).add(_v1.set(0, 0.78, 0));
    out.quaternion.setFromEuler(_e.set(0, v.yaw ?? this.yaw, 0, 'YXZ'));
    return out;
  }
  _followSeat() {
    const v = this.vehicle; if (!v) return;
    const s = this._seatTransform(v);
    this.object.position.copy(s.position);
    this.object.quaternion.copy(s.quaternion);
    _e.setFromQuaternion(s.quaternion, 'YXZ');
    this.yaw = _e.y;
  }
  _footstep(side, pos, strength) {
    if (!this.grounded || this.vehicle) return;
    const surface = this._world()?.surfaceAt?.(pos.x, pos.z) ?? 'stone';
    this.game.events.emit('player:footstep', { side, position: pos.clone(), strength, surface });
    this.game.events.emit('sfx', { name: 'footstep', position: pos.clone(), volume: 0.25 + 0.5 * strength, surface });
    if (this.anim.sprinting) this.game.events.emit('vfx', { type: 'dust', position: pos.clone(), amount: 0.4 });
  }
  _syncState() {
    const st = this.state;
    const p = st.position || (st.position = { x: 0, y: 0, z: 0 });
    p.x = this.position.x; p.y = this.position.y; p.z = this.position.z;
    st.yaw = this.yaw;
    st.onVehicle = !!this.vehicle;
    st.dead = this.dead;
    st.anim = this.anim.state;
    if (st.maxStamina === undefined) st.maxStamina = CFG.maxStamina;
  }

  _cameraBasis() {
    const cam = this.game.camera;
    let fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    if (cam) {
      cam.getWorldDirection(_v1);
      const l = Math.hypot(_v1.x, _v1.z);
      if (l > 0.05) { fx = _v1.x / l; fz = _v1.z / l; }
    }
    return { fx, fz, rx: -fz, rz: fx };
  }

  // ---------------------------------------------------------------- per-frame
  update(dt, game) {
    if (dt <= 0) return;
    const a = this.anim;
    const st = this.state;
    if (typeof st.hp !== 'number') st.hp = st.maxHp ?? 100;
    if (typeof st.maxHp !== 'number') st.maxHp = 100;
    if (typeof st.stamina !== 'number') st.stamina = this.maxStamina;
    if (st.hp <= 0 && !this.dead) this._die(null);

    const input = game.get('input');
    const canControl = this.controlEnabled && !this.dead && !this.vehicle && game.state.mode === 'playing' && !!input;

    this.iframes = Math.max(0, this.iframes - dt);
    if (a.hit.t < 1) a.hit.t = Math.min(1, a.hit.t + dt / CFG.hitStun);
    if (a.land.t < 1) a.land.t = Math.min(1, a.land.t + dt / 0.42);
    a.jumpStretch = Math.max(0, a.jumpStretch - dt * 6);

    const env = game.get('environment');
    if (env?.wind) a.wind = env.wind;

    if (this.vehicle) {
      this._updateSeated(dt);
    } else if (this.dead) {
      a.death.t += dt;
      this._integrate(dt, 0, 0, false);
      if (this.autoRespawn > 0 && !game.get('director')) {
        this.autoRespawn -= dt;
        if (this.autoRespawn <= 0) this.respawn();
      }
    } else {
      this._updateOnFoot(dt, input, canControl);
    }

    // state label + group for the animator
    a.speed = this.vehicle ? 0 : Math.hypot(this.velocity.x, this.velocity.z);
    a.vy = this.velocity.y; a.grounded = this.grounded; a.yaw = this.yaw;
    if (this.vehicle) { a.group = 'seated'; a.state = 'seated'; }
    else if (this.dead) { a.group = 'dead'; a.state = 'dead'; }
    else if (a.roll.active) { a.group = 'roll'; a.state = 'roll'; }
    else if (!this.grounded && this.airTime > 0.06) { a.group = 'air'; a.state = this.velocity.y > 0 ? 'jump' : 'fall'; }
    else {
      a.group = 'loco';
      a.state = a.attack.active ? 'attack' : a.hit.t < 1 ? 'hit' : a.land.t < 0.5 ? 'land'
        : a.speed < 0.25 ? 'idle' : a.sprinting ? 'sprint' : a.speed > 3 ? 'run' : 'walk';
    }
    if (a.state === 'fall' && a.attack.active) a.state = 'attack';

    // head look toward camera direction (relative to body yaw)
    if (game.camera && !this.dead) {
      game.camera.getWorldDirection(_v1);
      const camYaw = Math.atan2(_v1.x, _v1.z);
      const rel = wrapAngle(camYaw - this.yaw);
      a.lookYaw = Math.abs(rel) > 2.2 ? 0 : rel * (a.attack.active ? 0.3 : 0.75);
      a.lookPitch = clamp(-_v1.y, -0.6, 0.6) * 0.6;
    } else { a.lookYaw = 0; a.lookPitch = 0; }

    if (!this.vehicle) this.object.rotation.set(0, this.yaw, 0);
    this.animator.update(dt, a, (x, z) => this._ground(x, z));
    a.phase = this.animator.phase;

    // baton holstering
    if (this.batonDrawn && !a.attack.active) {
      this.holsterTimer -= dt;
      if (this.holsterTimer <= 0 || this.vehicle) this._holster();
    }

    this._updateLantern(dt);
    this.forward.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    this.rig.bones.head.getWorldPosition(this.headPosition);
    this.cameraTarget.copy(this.position).y += this.vehicle ? this.cameraHeight - 0.2 : this.cameraHeight;
    this._syncState();
    if (!game.get('cameraRig')) this._fallbackCamera(dt, input);
  }

  _updateOnFoot(dt, input, canControl) {
    const a = this.anim;
    const st = this.state;
    // ---- input
    let mx = 0, my = 0, sprintHeld = false, jumpPressed = false, dodgePressed = false, attackPressed = false;
    if (canControl) {
      const m = input.axis('move'); mx = m.x; my = m.y;
      sprintHeld = input.down('sprint');
      jumpPressed = input.pressed('jump');
      dodgePressed = input.pressed('dodge');
      attackPressed = input.pressed('attack');
    }
    const mag = Math.min(1, Math.hypot(mx, my));
    const basis = this._cameraBasis();
    let dx = basis.rx * mx + basis.fx * my, dz = basis.rz * mx + basis.fz * my;
    const dl = Math.hypot(dx, dz);
    if (dl > 1e-4) { dx /= dl; dz /= dl; }

    // ---- stamina
    const moving = mag > 0.15;
    const wantSprint = sprintHeld && moving && !this.exhausted && this.grounded && !a.attack.active && st.stamina > 0;
    a.sprinting = wantSprint;
    if (wantSprint) { st.stamina = Math.max(0, st.stamina - CFG.sprintCost * dt); this.regenWait = CFG.regenDelay * 0.5; if (st.stamina <= 0) { this.exhausted = true; this.game.events.emit('player:exhausted', {}); } }
    else if (this.regenWait > 0) this.regenWait -= dt;
    else st.stamina = Math.min(this.maxStamina, st.stamina + CFG.staminaRegen * dt * (this.exhausted ? 0.75 : 1));
    if (this.exhausted && st.stamina >= CFG.exhaustRecover) this.exhausted = false;

    // ---- actions
    if (jumpPressed) this.jumpBuf = CFG.jumpBuffer; else this.jumpBuf = Math.max(0, this.jumpBuf - dt);
    if (this.grounded) this.coyote = CFG.coyote; else this.coyote = Math.max(0, this.coyote - dt);
    this.comboWindow = Math.max(0, this.comboWindow - dt);

    const atk = a.attack, roll = a.roll;
    const locked = roll.active || (atk.active && atk.t < ATTACKS[atk.index].hitAt + 0.08);
    if (dodgePressed && !roll.active && this.grounded && (!atk.active || atk.t > ATTACKS[atk.index].hitAt)) {
      if (st.stamina >= CFG.dodgeCost * 0.5) this._startRoll(dx, dz, dl > 1e-4);
      else this.game.events.emit('player:noStamina', {});
    }
    if (attackPressed && !roll.active) {
      if (atk.active) atk.queued = true;
      else this._startAttack(this.comboWindow > 0 ? this.nextCombo : 0, dx, dz, dl > 1e-4);
    }
    if (this.jumpBuf > 0 && this.coyote > 0 && !roll.active && !atk.active && a.hit.t > 0.6) {
      this.jumpBuf = 0; this.coyote = 0;
      this.velocity.y = CFG.jumpVel;
      this.grounded = false; this.airTime = 0.07;
      a.jumpStretch = 1;
      st.stamina = Math.max(0, st.stamina - CFG.jumpCost); this.regenWait = CFG.regenDelay;
      this.game.events.emit('player:jump', { position: this.position.clone() });
      this.game.events.emit('sfx', { name: 'jump', position: this.position.clone(), volume: 0.5 });
    }

    // ---- roll / attack progression
    let targetSpeed = wantSprint ? CFG.sprintSpeed
      : mag < 0.55 ? CFG.walkSpeed * (mag / 0.55)
        : CFG.walkSpeed + (CFG.runSpeed - CFG.walkSpeed) * ((mag - 0.55) / 0.45);
    let tdx = dx, tdz = dz, faceInput = true, accelMul = 1;
    if (roll.active) {
      roll.t += dt / CFG.rollDuration;
      const r = Math.min(1, roll.t);
      const sp = CFG.rollSpeed * (1 - r * r * 0.7);
      this.velocity.x = roll.dir.x * sp; this.velocity.z = roll.dir.z * sp;
      this.iframes = Math.max(this.iframes, r > CFG.rollIframes[0] / CFG.rollDuration && r < CFG.rollIframes[1] / CFG.rollDuration ? 0.02 : 0);
      if (roll.t >= 1) { roll.active = false; roll.t = 1; }
      faceInput = false; targetSpeed = -1;
    } else if (atk.active) {
      const def = ATTACKS[atk.index];
      atk.time += dt; atk.t = atk.time / def.duration;
      // lunge forward during the strike
      if (atk.t > def.hitAt - 0.18 && atk.t < def.hitAt + 0.05 && this.grounded) {
        this.velocity.x += this.forward.x * def.lunge * dt * 10 * (1 / def.duration) * 0.25;
        this.velocity.z += this.forward.z * def.lunge * dt * 10 * (1 / def.duration) * 0.25;
      }
      if (!atk.hitDone && atk.t >= def.hitAt) { atk.hitDone = true; this._emitAttack(def); }
      if (atk.queued && atk.t >= Math.max(def.hitAt + 0.1, 0.6) && atk.index < ATTACKS.length - 1) {
        this._startAttack(atk.index + 1, dx, dz, dl > 1e-4);
      } else if (atk.t >= 1) {
        atk.active = false;
        this.nextCombo = (atk.index + 1) % ATTACKS.length;
        this.comboWindow = atk.index < ATTACKS.length - 1 ? CFG.comboGrace : 0;
      }
      targetSpeed *= 0.2; faceInput = atk.t < 0.2; accelMul = 0.5;
    }
    if (a.hit.t < 0.7) { targetSpeed *= 0.35; }
    if (this.dead) targetSpeed = 0;

    // ---- facing
    const prevYaw = this.yaw;
    if (faceInput && dl > 1e-4 && mag > 0.1) {
      const want = Math.atan2(tdx, tdz);
      const diff = wrapAngle(want - this.yaw);
      const rate = (this.grounded ? CFG.turnSpeed : CFG.turnSpeed * 0.5) * (atk.active ? 2 : 1);
      this.yaw += clamp(diff, -rate * dt, rate * dt) * (Math.abs(diff) > 2.6 && this.grounded ? 1.6 : 1);
      this.yaw = wrapAngle(this.yaw);
    }
    const tr = wrapAngle(this.yaw - prevYaw) / dt;
    a.turnRate += (tr - a.turnRate) * (1 - Math.exp(-dt * 10));
    this.forward.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));

    // ---- horizontal velocity
    if (targetSpeed >= 0) {
      // move mostly along facing so the character carves turns instead of strafing
      const align = Math.max(0, tdx * this.forward.x + tdz * this.forward.z);
      const mdx = locked ? this.forward.x : (tdx * 0.35 + this.forward.x * 0.65 * (0.4 + 0.6 * align));
      const mdz = locked ? this.forward.z : (tdz * 0.35 + this.forward.z * 0.65 * (0.4 + 0.6 * align));
      const ml = Math.hypot(mdx, mdz) || 1;
      const tvx = mag > 0.05 ? (mdx / ml) * targetSpeed : 0, tvz = mag > 0.05 ? (mdz / ml) * targetSpeed : 0;
      const acc = (this.grounded ? (mag > 0.05 ? CFG.accel : CFG.decel) : CFG.airAccel) * accelMul;
      const ddx = tvx - this.velocity.x, ddz = tvz - this.velocity.z;
      const dlen = Math.hypot(ddx, ddz);
      const step = Math.min(dlen, acc * dt);
      if (dlen > 1e-5) { this.velocity.x += (ddx / dlen) * step; this.velocity.z += (ddz / dlen) * step; }
    }

    this._integrate(dt);
  }

  _integrate(dt) {
    const a = this.anim;
    const pos = this.position;
    // gravity
    if (!this.grounded) { this.velocity.y = Math.max(-CFG.maxFall, this.velocity.y - CFG.gravity * dt); this.airTime += dt; }
    pos.x += this.velocity.x * dt; pos.z += this.velocity.z * dt; pos.y += this.velocity.y * dt;
    this._collide(pos);
    const gh = this._ground(pos.x, pos.z);
    const wasGrounded = this.grounded;
    if (this.velocity.y <= 0 && pos.y <= gh + (wasGrounded ? CFG.stepHeight : 0.0)) {
      const impactVel = -this.velocity.y;
      pos.y = gh;
      this.velocity.y = 0;
      this.grounded = true;
      if (!wasGrounded && this.airTime > 0.12) {
        const impact = clamp(impactVel / 11, 0.15, 1.4);
        a.land.t = 0; a.land.impact = impact;
        this.game.events.emit('player:land', { impact, position: pos.clone() });
        this.game.events.emit('sfx', { name: 'land', position: pos.clone(), volume: 0.3 + 0.6 * impact });
        if (impact > 0.6) this.game.events.emit('vfx', { type: 'dust', position: pos.clone(), amount: impact });
      }
      this.airTime = 0;
    } else if (pos.y > gh + 0.02) {
      this.grounded = false;
    }
    // friction while dead
    if (this.dead && this.grounded) { const f = Math.exp(-dt * 6); this.velocity.x *= f; this.velocity.z *= f; }
    // safety net
    if (!Number.isFinite(pos.x) || !Number.isFinite(pos.y) || !Number.isFinite(pos.z) || pos.y < gh - 30) {
      const sp = this._spawnPoint(); pos.copy(sp.position); this.velocity.set(0, 0, 0);
    }
  }

  _startRoll(dx, dz, hasInput) {
    const a = this.anim, st = this.state;
    a.attack.active = false; a.attack.queued = false;
    const dir = a.roll.dir;
    if (hasInput) dir.set(dx, 0, dz); else dir.copy(this.forward);
    dir.normalize();
    this.yaw = Math.atan2(dir.x, dir.z);
    a.roll.active = true; a.roll.t = 0;
    st.stamina = Math.max(0, st.stamina - CFG.dodgeCost); this.regenWait = CFG.regenDelay;
    this.game.events.emit('player:dodge', { position: this.position.clone(), direction: dir.clone() });
    this.game.events.emit('sfx', { name: 'roll', position: this.position.clone(), volume: 0.6 });
    this.game.events.emit('vfx', { type: 'dust', position: this.position.clone(), amount: 0.6 });
  }

  _startAttack(index, dx, dz, hasInput) {
    const a = this.anim, st = this.state;
    const atk = a.attack;
    atk.active = true; atk.index = index; atk.time = 0; atk.t = 0; atk.hitDone = false; atk.queued = false;
    atk.combo = index + 1;
    if (hasInput) this.yaw = wrapAngle(this.yaw + clamp(wrapAngle(Math.atan2(dx, dz) - this.yaw), -1.2, 1.2));
    this._draw(); this.holsterTimer = CFG.holsterAfter;
    st.stamina = Math.max(0, st.stamina - CFG.attackCost); this.regenWait = Math.max(this.regenWait, 0.35);
    this.game.events.emit('player:swing', { index, combo: index + 1 });
    this.game.events.emit('sfx', { name: index === 2 ? 'swing_heavy' : 'swing', position: this.position.clone(), volume: 0.6 });
  }

  _emitAttack(def) {
    const atk = this.anim.attack;
    const fwd = new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    const origin = this.position.clone(); origin.y += 1.1;
    const tip = new THREE.Vector3(); this.weaponTip.getWorldPosition(tip);
    this.game.events.emit('player:attack', {
      index: atk.index, combo: atk.index + 1, finisher: !!def.finisher,
      position: origin, forward: fwd, tip,
      damage: def.damage, reach: def.reach, arc: def.arc,
    });
    if (def.finisher) {
      this.game.events.emit('vfx', { type: 'impact', position: origin.clone().addScaledVector(fwd, 1.2).setY(this.position.y + 0.05), amount: 1 });
      this.game.events.emit('camera:shake', { strength: 0.35, duration: 0.25 });
    }
  }

  _updateSeated(dt) {
    const v = this.vehicle;
    const a = this.anim;
    this.velocity.set(0, 0, 0);
    this.grounded = true; this.airTime = 0;
    a.sprinting = false;
    const steer = +(v.steer ?? v.state?.steer ?? 0) || 0;
    const boost = v.boosting === true || v.boost === true ? 1 : +(v.boostAmount ?? 0) || 0;
    a.seat.steer += (clamp(steer, -1, 1) - a.seat.steer) * (1 - Math.exp(-dt * 10));
    a.seat.boost += (clamp(boost, 0, 1) - a.seat.boost) * (1 - Math.exp(-dt * 6));
    this._followSeat();
    // regen stamina while riding
    const st = this.state;
    st.stamina = Math.min(this.maxStamina, st.stamina + CFG.staminaRegen * dt);
  }

  _updateLantern(dt) {
    const env = this.game.get('environment');
    let target = 0;
    if (this.lanternOverride !== null) target = this.lanternOverride;
    else if (env) target = Math.max(env.nightFactor ?? 0, (env.lanternLevel ?? 0) * 0.9, 1 - clamp((env.daylight ?? 1) * 3, 0, 1));
    if (this.dead) target *= 0.3;
    this.lanternLevel += (target - this.lanternLevel) * (1 - Math.exp(-dt * 2));
    const L = this.lanternLevel;
    const t = this.game.time;
    const flick = 1 + 0.07 * Math.sin(t * 13.1) + 0.05 * Math.sin(t * 27.7 + 1.3) + 0.03 * Math.sin(t * 51.3);
    const { light, glass, flame } = this.rig.lantern;
    light.intensity = 5.5 * L * flick;
    light.distance = 7 + 5 * L;
    this.rig.mats.glow.emissiveIntensity = 0.25 + 3.2 * L * flick;
    this.rig.mats.lens.emissiveIntensity = 0.1 + 0.4 * L;
    this.rig.mats.reflect.emissiveIntensity = 0.0 + 0.25 * L;
    this.rig.mats.tip.emissiveIntensity = (this.batonDrawn ? 1.4 : 0.5) + 2.5 * L;
    flame.visible = L > 0.04;
    flame.scale.set(1, 1.6 + 0.4 * Math.sin(t * 19), 1);
    void glass;
  }

  _fallbackCamera(dt, input) {
    const cam = this.game.camera; if (!cam) return;
    const fc = this._fallbackCam;
    if (input && this.game.state.mode === 'playing') {
      const l = input.lookDelta();
      fc.yaw -= l.x; fc.pitch = clamp(fc.pitch - l.y, -0.35, 1.1);
    }
    if (!fc.init) { fc.yaw = this.yaw + Math.PI; fc.init = true; }
    const tgt = this.cameraTarget;
    const cp = Math.cos(fc.pitch);
    const want = _v2.set(
      tgt.x + Math.sin(fc.yaw) * cp * fc.dist,
      tgt.y + Math.sin(fc.pitch) * fc.dist,
      tgt.z + Math.cos(fc.yaw) * cp * fc.dist,
    );
    const gh = this._ground(want.x, want.z) + 0.3;
    if (want.y < gh) want.y = gh;
    if (!fc.pos.lengthSq()) fc.pos.copy(want);
    fc.pos.lerp(want, 1 - Math.exp(-dt * 12));
    fc.active = true;
    this._applyFallbackCamera();
  }

  /** Re-applied right before rendering so nothing else (e.g. the renderer's test-scene orbit) overrides it. */
  _applyFallbackCamera() {
    const cam = this.game.camera, fc = this._fallbackCam;
    if (!cam || !fc.active || this.game.get('cameraRig')) return;
    cam.position.copy(fc.pos);
    cam.lookAt(this.cameraTarget);
  }

  dispose() {
    this.rig.dispose();
  }
}

let service = null;
const offs = [];

export default {
  name: 'player',
  order: 30,
  init(game) {
    service = new PlayerService(game);
    const ev = game.events;
    game.scene?.add(service.object);
    service.respawn();
    service.iframes = 0;
    game.provide('player', service);

    offs.push(ev.on('service:world', () => { if (!service.vehicle) service.respawn(); }));
    offs.push(ev.on('game:new', () => { const st = game.state.player; st.hp = st.maxHp = st.maxHp || 100; service.respawn(); }));
    offs.push(ev.on('game:load', () => {
      const st = game.state.player;
      if (st?.position) service.teleport(st.position, st.yaw);
      if (st && st.hp <= 0) st.hp = st.maxHp || 100;
      service.dead = false;
    }));
    offs.push(ev.on('vehicle:mount', (p) => {
      if (service.vehicle) return;
      const v = p?.vehicle || game.get('vehicle');
      if (v) service.sitOn(v);
    }));
    offs.push(ev.on('vehicle:dismount', () => { if (service.vehicle) service.standUp(); }));
    offs.push(ev.on('player:damage', (p) => service.damage(p?.amount, p?.source)));
    offs.push(ev.on('player:heal', (p) => service.heal(p?.amount)));
    offs.push(ev.on('player:respawnRequest', (p) => service.respawn(p?.position)));
    // keep the rider glued to the seat after the vehicle system moved it this frame
    offs.push(ev.on('renderer:beforeRender', () => { if (service.vehicle) service._followSeat(); service._applyFallbackCamera(); }));
    const applyShadowQuality = (quality) => {
      const min = quality === 'low' ? 0.12 : 0.06; // low: only the big body parts cast shadows
      for (const m of service.rig.meshes) if (m.userData.shadowSize !== undefined) m.castShadow = m.userData.shadowSize > min;
    };
    applyShadowQuality(game.get('renderer')?.quality);
    offs.push(ev.on('renderer:quality', (p) => applyShadowQuality(p?.quality)));
  },
  update(dt, game) { service?.update(dt, game); },
  dispose() {
    for (const off of offs.splice(0)) off();
    service?.dispose();
    service = null;
  },
};

export { CFG as PLAYER_CONFIG, DIM as PLAYER_DIM };
