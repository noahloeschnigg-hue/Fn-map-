// Camera Director (order 40, service `cameraRig`).
// Cinematic third-person camera (on foot over-the-shoulder, scooter chase cam), collision avoidance,
// trauma screen shake, FOV kicks, hit-stop / slow-mo, lock-on, menu attract camera, photo mode.
// Helpers live in src/camera/. Public API: docs/systems/camera.md.
import * as THREE from 'three';
import { clamp, lerp, damp, dampAngle, dampVec3, wrapAngle, Spring, readPosition, smoothstep, easeInOut } from '../camera/math.js';
import { Shaker } from '../camera/shake.js';
import { AttractCamera } from '../camera/attract.js';
import { PhotoMode } from '../camera/photo.js';

const SETTINGS_KEY = 'vespera.camera.v1';
const DEFAULT_SETTINGS = {
  shake: 1,          // screen shake intensity multiplier (0 = off)
  fov: 60,           // base on-foot vertical FOV
  distance: 1,       // follow distance multiplier
  autoCenter: true,  // gently swing behind the player while moving
  fovKick: 1,        // speed / boost FOV kick multiplier
  roll: 1,           // scooter roll-into-turns multiplier
};

const CFG = {
  foot: { dist: 4.3, shoulder: 0.58, height: 0.12, pitch: 0.2, pitchMin: -0.62, pitchMax: 1.2 },
  aim: { dist: 2.25, shoulder: 0.8, height: 0.08, fovAdd: -13 },
  sprint: { distAdd: 0.55, fovAdd: 7 },
  scooter: {
    dist: 5.2, distSpeed: 1.5, distBoost: 0.7, height: 1.2, pitch: 0.17, fov: 62, fovSpeed: 13, fovBoost: 9,
    lookAhead: 0.1, maxLookAhead: 2.0, roll: 0.085, maxSpeed: 20,
  },
  dead: { dist: 6.2, pitch: 0.62, fov: 50 },
  radius: 0.26,               // camera collision padding (m)
  minDist: 0.55,
  ignoreTags: new Set(['lamp', 'bollard', 'sign', 'planter', 'bench', 'bin', 'table', 'pot', 'crate', 'prop', 'scooter', 'tree', 'parapet']),
};

const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3();
const _fwd = new THREE.Vector3(), _right = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
const _q = new THREE.Quaternion(), _m = new THREE.Matrix4();
const _from = new THREE.Vector3(), _to = new THREE.Vector3();

function loadSettings() {
  try { return { ...DEFAULT_SETTINGS, ...(JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}')) }; }
  catch { return { ...DEFAULT_SETTINGS }; }
}

class CameraRig {
  constructor(game) {
    this.game = game;
    this.camera = game.camera;
    this.settings = loadSettings();
    this.mode = 'none';
    this.prevMode = 'none';
    this.time = 0;
    this.blend = 1;              // 0..1 transition progress after a mode switch
    this.yaw = Math.PI;          // camera rotation.y
    this.pitch = CFG.foot.pitch; // + = looking down
    this.lastLook = -10;
    this.pivot = new THREE.Vector3();
    this.cur = { dist: CFG.foot.dist, shoulder: CFG.foot.shoulder, height: CFG.foot.height, fov: 60, roll: 0 };
    this.colDist = CFG.foot.dist;
    this.shoulderCol = 1;
    this.position = new THREE.Vector3(); // final camera position (before shake)
    this.forward = new THREE.Vector3(0, 0, -1);
    this.snapNext = true;
    // vehicle tracking
    this.veh = { prevPos: new THREE.Vector3(), has: false, speed: 0, heading: 0, yawRate: 0, lookYaw: 0, lookPitch: 0 };
    // juice
    this.shaker = new Shaker();
    this.shaker.intensity = this.settings.shake;
    this.dip = new Spring(140, 13);       // vertical landing dip (m)
    this.fovPunchSpring = new Spring(90, 11);
    this.kick = new Spring(160, 15);      // pitch kick (rad)
    // time control
    this.ts = { written: game.timeScale, base: game.timeScale, hitUntil: 0, hitScale: 0.05, lastHit: -10, slow: null };
    // lock-on / cinematic override
    this.lockTarget = null;
    this.override = null;
    this.attract = new AttractCamera(game);
    this.photo = new PhotoMode(game, this);
    this.enabled = true;
  }

  // ======================================================================= public API
  /** Add trauma (0..1). `duration` holds at least that trauma for N seconds. */
  shake(amount = 0.3, duration = 0) { this.shaker.add(amount, duration); }
  /** Positional shake attenuated by distance from the camera (explosions, boss stomps). */
  shakeAt(position, amount = 0.5, radius = 25) {
    const p = readPosition(position, _v1);
    if (!p) return this.shake(amount);
    const d = p.distanceTo(this.camera.position);
    const k = 1 - smoothstep(0, radius, d);
    if (k > 0.01) this.shake(amount * k);
  }
  /** Brief time freeze (game.timeScale ≈ scale) for impact feel. */
  hitStop(ms = 70, scale = 0.04) {
    const now = this.game.realTime;
    const active = this.ts.hitUntil > now;
    this.ts.hitScale = active ? Math.min(scale, this.ts.hitScale) : scale;
    this.ts.hitUntil = Math.max(this.ts.hitUntil, now + ms / 1000);
    this.ts.lastHit = now;
  }
  /** Slow motion: ease to `scale` over `easeIn`, hold, ease back over `easeOut` (seconds, real time). */
  slowMo(scale = 0.3, duration = 1.2, { easeIn = 0.12, easeOut = 0.45 } = {}) {
    this.ts.slow = { scale: clamp(scale, 0.02, 1), start: this.game.realTime, duration: Math.max(0, duration), easeIn, easeOut };
  }
  cancelSlowMo() { this.ts.slow = null; this.ts.hitUntil = 0; }
  /** Short FOV punch (degrees, + = wider). */
  fovPunch(deg = 6) { this.fovPunchSpring.impulse(deg * 9); }
  /** Pitch kick (radians, + = nose up), e.g. recoil. */
  kickPitch(rad = 0.03) { this.kick.impulse(rad * 12); }
  /** Lock the camera onto a target (Object3D, Vector3, {position}, enemy object). null to release. */
  lockOn(target) {
    this.lockTarget = target || null;
    this.game.events.emit(target ? 'camera:locked' : 'camera:unlocked', { target });
  }
  clearLockOn() { this.lockOn(null); }
  get locked() { return !!this.lockTarget; }

  /**
   * Cinematic override: frame a shot for `duration` seconds (real time), then hand back with a smooth blend.
   * opts: {position, target (Vector3 | Object3D | fn(t)→Vector3), fov, duration (s, 0 = until clearCinematic), letterbox (bool), blend (s)}
   * `position` may also be a function(t 0..1, out) for moving shots. Returns a Promise resolved when it ends.
   */
  cinematic(opts = {}) {
    this.clearCinematic(true);
    return new Promise((resolve) => {
      this.override = { ...opts, t: 0, resolve, blendIn: opts.blend ?? 0.8 };
      if (opts.letterbox) this.game.get('renderer')?.setLetterbox?.(1, 0.6);
      this.game.events.emit('camera:cinematic', { active: true });
    });
  }
  clearCinematic(silent = false) {
    const o = this.override;
    if (!o) return;
    this.override = null;
    if (o.letterbox) this.game.get('renderer')?.setLetterbox?.(0, 0.6);
    o.resolve?.();
    this.snapNext = false;
    this.blend = 0;
    if (!silent) this.game.events.emit('camera:cinematic', { active: false });
  }

  enterPhotoMode() { if (this.game.state.mode === 'playing') this.photo.enter(); }
  exitPhotoMode() { this.photo.exit(); }
  togglePhotoMode() { this.photo.active ? this.exitPhotoMode() : this.enterPhotoMode(); }
  get photoMode() { return this.photo.active; }
  /** Save a PNG of the current view (works outside photo mode too). */
  screenshot() { return this.photo.capture(); }

  /** Instantly place the camera behind the player (after teleports / respawns). */
  snap() { this.snapNext = true; }
  /** Set the orbit (rad). yaw = camera rotation.y (player yaw + PI = behind), pitch + = looking down. */
  setOrbit(yaw, pitch = this.pitch) { this.yaw = yaw; this.pitch = clamp(pitch, CFG.foot.pitchMin, CFG.foot.pitchMax); }
  /** Look direction flattened (for camera-relative controls). */
  getForward(out = new THREE.Vector3()) { return out.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw)); }

  getSettings() { return { ...this.settings }; }
  setSetting(key, value) {
    if (!(key in DEFAULT_SETTINGS)) return;
    this.settings[key] = value;
    if (key === 'shake') this.shaker.intensity = Number(value) || 0;
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(this.settings)); } catch { /* ignore */ }
    this.game.events.emit('camera:settings', { key, value, settings: this.getSettings() });
  }
  resetSettings() { for (const k of Object.keys(DEFAULT_SETTINGS)) this.setSetting(k, DEFAULT_SETTINGS[k]); }

  // ======================================================================= frame
  update(dt, raw) {
    const game = this.game, cam = this.camera = game.camera;
    if (!cam || !this.enabled) return;
    this.time += raw;
    this._updateTimeScale();
    const input = game.get('input');
    const player = game.get('player');
    const gm = game.state.mode;

    // ---- photo mode toggle
    if (input) {
      if (!this.photo.active) {
        if (input.pressed('photo') && gm === 'playing' && !game.paused && !player?.isDead && !this.override) {
          input.consume?.('photo');
          this.photo.enter();
        }
      } else {
        const pad = input.lastDevice === 'gamepad';
        if (input.pressed('photo') || input.pressed('pause') || input.codePressed?.('Escape') || input.codePressed?.('Backspace') || (pad && input.pressed('dodge'))) {
          input.consume?.('photo'); input.consume?.('pause'); input.consume?.('back');
          this.photo.exit();
        } else {
          input.consume?.('pause'); input.consume?.('back');
        }
      }
    }
    if (this.photo.active && gm !== 'playing') this.photo.exit();
    if (this.photo.active) {
      this.photo.update(raw, cam);
      this.mode = 'photo';
      this._writeState();
      return;
    }

    // ---- choose mode
    const vehicle = player?.vehicle || null;
    let want;
    if (this.override) want = 'cinematic';
    else if (gm === 'menu' || !player) want = 'menu';
    else if (player.isDead || player.dead) want = 'dead';
    else if (vehicle) want = 'scooter';
    else want = 'foot';
    if (want !== this.mode) this._switchMode(want, player);

    // gameplay camera holds still while the game is paused (pause menu), but settles during boot / menus
    const t = (game.paused && gm === 'playing') ? 0 : raw;
    const sh = this.shaker.update(raw);
    this.dip.update(t); this.fovPunchSpring.update(raw); this.kick.update(t);
    this._continuousShake(player, vehicle);

    if (this.mode === 'menu') {
      if (!game.get('world')) return; // nothing to look at yet: leave the renderer fallback alone
      const o = this.attract.update(raw, this._shot || (this._shot = { position: new THREE.Vector3(), target: new THREE.Vector3(), fov: 55 }));
      cam.position.copy(o.position);
      cam.lookAt(o.target);
      this._applyFov(o.fov);
      this.position.copy(cam.position);
      cam.getWorldDirection(this.forward);
      this._writeState();
      return;
    }

    if (this.mode === 'cinematic') { this._cinematic(raw, cam, sh); this._writeState(); return; }

    // ---- gameplay rigs → desired params
    const D = this._desired || (this._desired = { pivot: new THREE.Vector3(), dist: 0, shoulder: 0, height: 0, fov: 60, roll: 0, lxz: 18, ly: 9 });
    if (this.mode === 'scooter') this._scooter(t, player, vehicle, input, D);
    else if (this.mode === 'dead') this._dead(t, player, D);
    else this._foot(t, player, input, D);

    if (this.snapNext) {
      this.pivot.copy(D.pivot);
      Object.assign(this.cur, { dist: D.dist, shoulder: D.shoulder, height: D.height, fov: D.fov, roll: D.roll });
      this.colDist = D.dist;
      this.snapNext = false;
      this._snapped = true;
      this.blend = 1;
    }

    // transition blend: soften all lambdas right after a mode switch
    this.blend = Math.min(1, this.blend + t / 0.9);
    const m = 0.22 + 0.78 * easeInOut(this.blend);
    const k = t;
    // pivot follow (xz tight, y softer so steps and jumps don't jerk)
    this.pivot.x = damp(this.pivot.x, D.pivot.x, D.lxz * m, k);
    this.pivot.z = damp(this.pivot.z, D.pivot.z, D.lxz * m, k);
    const dy = D.pivot.y - this.pivot.y;
    this.pivot.y = damp(this.pivot.y, D.pivot.y, (Math.abs(dy) > 2.5 ? 20 : D.ly) * m, k);
    const c = this.cur;
    c.dist = damp(c.dist, D.dist, 5 * m, k);
    c.shoulder = damp(c.shoulder, D.shoulder, 6 * m, k);
    c.height = damp(c.height, D.height, 6 * m, k);
    c.fov = damp(c.fov, D.fov, 4.5 * m, k);
    c.roll = damp(c.roll, D.roll, 5, k);

    this._solve(k, cam, sh);
    this._writeState();
  }

  // ------------------------------------------------------------------ modes
  _switchMode(next, player) {
    const prev = this.mode;
    this.prevMode = prev;
    this.mode = next;
    if (prev === 'menu') this.attract.stop();
    if (next === 'menu') { this.attract.start(); }
    if (prev === 'menu' || prev === 'none') {
      // entering gameplay from the menu: start behind the player
      if (player) { this.yaw = (player.yaw ?? 0) + Math.PI; this.pitch = CFG.foot.pitch; }
      this.snapNext = true;
    } else if (next !== 'menu') {
      this.blend = 0;
    }
    if (next === 'scooter') { this.veh.has = false; this.veh.lookYaw = 0; this.veh.lookPitch = 0; }
    if (next === 'dead') this.lockTarget = null;
    this.game.events.emit('camera:mode', { mode: next, prev });
  }

  _readLook(input, scale = 1) {
    if (!input || this.game.state.mode !== 'playing' || this.game.paused) return null;
    const l = input.lookDelta();
    if (Math.abs(l.x) + Math.abs(l.y) > 1e-6) this.lastLook = this.time;
    return { x: l.x * scale, y: l.y * scale };
  }

  _foot(t, player, input, D) {
    const playing = this.game.state.mode === 'playing' && !this.game.paused;
    const aiming = playing && !!input?.down('aim');
    const sprinting = !!(player.anim?.sprinting || player.anim?.state === 'sprint');
    const l = this._readLook(input, aiming ? 0.7 : 1);

    // lock-on steers the orbit; look input still nudges pitch
    const lockPos = this._lockPosition();
    if (lockPos) {
      _v1.subVectors(lockPos, player.cameraTarget ?? player.position);
      const wantYaw = Math.atan2(-_v1.x, -_v1.z);
      const flat = Math.hypot(_v1.x, _v1.z);
      const wantPitch = clamp(-Math.atan2(_v1.y, Math.max(flat, 0.1)) * 0.6 + 0.18, -0.3, 0.7);
      this.yaw = dampAngle(this.yaw, wantYaw, 7, t);
      this.pitch = damp(this.pitch, wantPitch, 4, t);
    } else if (l) {
      this.yaw -= l.x;
      this.pitch = clamp(this.pitch - l.y, CFG.foot.pitchMin, CFG.foot.pitchMax);
    }
    this.yaw = wrapAngle(this.yaw);

    // auto-center behind the player while moving and the stick/mouse is idle
    const v = player.velocity;
    const speed = v ? Math.hypot(v.x, v.z) : 0;
    if (this.settings.autoCenter && playing && !aiming && !lockPos && speed > 1.2) {
      const pad = input?.lastDevice !== 'kbm';
      const idle = this.time - this.lastLook;
      if (idle > (pad ? 1.1 : 2.4)) {
        const behind = Math.atan2(-v.x, -v.z);
        const diff = Math.abs(wrapAngle(behind - this.yaw));
        if (diff < 2.1) {
          const lam = (pad ? 1.1 : 0.4) * smoothstep(1.2, 6, speed) * (1 - diff / 2.1);
          this.yaw = dampAngle(this.yaw, behind, lam, t);
          this.pitch = damp(this.pitch, CFG.foot.pitch, lam * 0.6, t);
        }
      }
    }

    const tgt = player.cameraTarget ?? _v2.copy(player.position).add(_v3.set(0, 1.55, 0));
    D.pivot.copy(tgt);
    D.pivot.y += this.dip.x;
    const sm = this.settings.distance || 1;
    if (aiming) {
      D.dist = CFG.aim.dist * sm; D.shoulder = CFG.aim.shoulder; D.height = CFG.aim.height;
      D.fov = this.settings.fov + CFG.aim.fovAdd;
    } else {
      const sp = sprinting ? 1 : smoothstep(3, 7, speed) * 0.4;
      D.dist = (CFG.foot.dist + CFG.sprint.distAdd * sp) * sm;
      D.shoulder = CFG.foot.shoulder; D.height = CFG.foot.height;
      D.fov = this.settings.fov + CFG.sprint.fovAdd * sp * this.settings.fovKick;
    }
    // looking up: pull in so the ground doesn't block (classic "worm's eye" squash)
    if (this.pitch < 0) D.dist *= lerp(1, 0.55, clamp(-this.pitch / -CFG.foot.pitchMin, 0, 1));
    D.roll = 0;
    D.lxz = 16; D.ly = 8;
  }

  _vehicleObject(v) { return v.object || v.mesh || v.group || v.root || null; }

  _scooter(t, player, v, input, D) {
    const obj = this._vehicleObject(v);
    const pos = obj?.isObject3D ? obj.getWorldPosition(_v1) : readPosition(v, _v1) || _v1.copy(player.position);
    // forward
    if (v.forward?.isVector3) _fwd.copy(v.forward);
    else if (v.physics?.forward?.isVector3) _fwd.copy(v.physics.forward);
    else if (obj?.isObject3D) { obj.getWorldQuaternion(_q); _fwd.set(0, 0, 1).applyQuaternion(_q); }
    else _fwd.copy(player.forward ?? _v2.set(0, 0, 1));
    _fwd.y = 0;
    if (_fwd.lengthSq() < 1e-6) _fwd.set(0, 0, 1);
    _fwd.normalize();
    const heading = Math.atan2(_fwd.x, _fwd.z);
    const vs = this.veh;
    // speed (prefer the vehicle's own value)
    let speed = typeof v.speed === 'number' ? v.speed : typeof v.physics?.speed === 'number' ? v.physics.speed : (v.velocity?.isVector3 ? v.velocity.length() : null);
    if (speed == null) {
      speed = vs.has && t > 0 ? _v2.subVectors(pos, vs.prevPos).setY(0).length() / Math.max(t, 1e-3) : 0;
      speed = lerp(vs.speed, speed, 0.25);
    }
    if (t > 0) {
      if (vs.has) {
        const yr = wrapAngle(heading - vs.heading) / Math.max(t, 1e-3);
        vs.yawRate = damp(vs.yawRate, clamp(yr, -4, 4), 6, t);
      }
      vs.prevPos.copy(pos); vs.heading = heading; vs.has = true;
    }
    vs.speed = speed;
    const maxSpeed = v.maxSpeed || v.topSpeed || v.stats?.topSpeed || v.physics?.stats?.topSpeed || CFG.scooter.maxSpeed;
    const sf = clamp(Math.abs(speed) / maxSpeed, 0, 1.3);
    const boosting = !!(v.boosting || v.boost === true || (typeof v.boostAmount === 'number' && v.boostAmount > 0.1));
    const drifting = !!(v.drifting || v.isDrifting);
    vs.boost = damp(vs.boost || 0, boosting ? 1 : 0, boosting ? 6 : 2.5, t);

    // free look offset that springs back after a moment
    const l = this._readLook(input);
    if (l && (l.x || l.y)) {
      vs.lookYaw = clamp(vs.lookYaw - l.x, -Math.PI, Math.PI);
      vs.lookPitch = clamp(vs.lookPitch - l.y, -0.35, 0.8);
    } else if (this.time - this.lastLook > 1.0) {
      vs.lookYaw = damp(vs.lookYaw, 0, 2.2, t);
      vs.lookPitch = damp(vs.lookPitch, 0, 2.2, t);
    }

    const reversing = speed < -0.5;
    const wantYaw = heading + Math.PI + vs.lookYaw + (reversing ? 0 : 0);
    const lam = drifting ? 2.4 : 3.5 + sf * 2.5;
    this.yaw = wrapAngle(dampAngle(this.yaw, wantYaw, lam * (0.3 + 0.7 * this.blend), t));
    const wantPitch = CFG.scooter.pitch - sf * 0.035 + vs.lookPitch;
    this.pitch = damp(this.pitch, wantPitch, 3, t);

    const S = CFG.scooter;
    const ahead = clamp(Math.max(speed, 0) * S.lookAhead, 0, S.maxLookAhead);
    D.pivot.copy(pos).addScaledVector(_fwd, ahead);
    D.pivot.y = pos.y + S.height + this.dip.x;
    D.dist = (S.dist + S.distSpeed * Math.min(sf, 1) + S.distBoost * vs.boost) * (this.settings.distance || 1);
    D.shoulder = 0; D.height = 0;
    D.fov = S.fov + (S.fovSpeed * smoothstep(0.15, 1.1, sf) + S.fovBoost * vs.boost) * this.settings.fovKick;
    D.roll = clamp(vs.yawRate * S.roll * Math.min(sf * 1.5, 1), -0.1, 0.1) * this.settings.roll;
    D.lxz = 14; D.ly = 9;
  }

  _dead(t, player, D) {
    D.pivot.copy(player.position); D.pivot.y += 0.7;
    this.yaw = wrapAngle(this.yaw + t * 0.16);
    this.pitch = damp(this.pitch, CFG.dead.pitch, 1.2, t);
    D.dist = CFG.dead.dist; D.shoulder = 0; D.height = 0; D.fov = CFG.dead.fov; D.roll = 0;
    D.lxz = 4; D.ly = 3;
  }

  _lockPosition() {
    const tg = this.lockTarget;
    if (!tg) return null;
    const dead = tg.dead || tg.isDead || tg.removed || tg.alive === false || (tg.hp != null && tg.hp <= 0);
    const p = !dead && readPosition(tg, _v3);
    const player = this.game.get('player');
    if (!p || (player?.position && p.distanceTo(player.position) > 45)) { this.lockOn(null); return null; }
    if (tg.isObject3D || tg.object || tg.mesh) p.y += tg.height ? tg.height * 0.6 : 1.0;
    return p;
  }

  // ------------------------------------------------------------------ solve + collision
  _solve(t, cam, sh) {
    const c = this.cur;
    const pitch = this.pitch + this.kick.x;
    const cp = Math.cos(pitch);
    _fwd.set(-Math.sin(this.yaw) * cp, -Math.sin(pitch), -Math.cos(this.yaw) * cp);
    _right.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const world = this.game.get('world');
    const ray = world?.raycastBlocking ? (a, b) => {
      try { return world.raycastBlocking(a, b, this._rayOpts || (this._rayOpts = { ignore: (col) => CFG.ignoreTags.has(col.tag) })); }
      catch { return null; }
    } : null;

    // anchor = pivot + shoulder offset (shrink the shoulder if a wall is right next to the player)
    _v1.copy(this.pivot).addScaledVector(_right, c.shoulder).addScaledVector(_up, c.height);
    let shoulderK = 1;
    if (ray && c.shoulder > 0.05) {
      _to.copy(this.pivot).addScaledVector(_right, c.shoulder + CFG.radius);
      const h = ray(this.pivot, _to);
      if (h) shoulderK = clamp((h.t * (c.shoulder + CFG.radius) - CFG.radius) / c.shoulder, 0, 1);
    }
    this.shoulderCol = shoulderK < this.shoulderCol ? shoulderK : damp(this.shoulderCol, shoulderK, 3, t);
    const anchor = _v1.copy(this.pivot).addScaledVector(_right, c.shoulder * this.shoulderCol).addScaledVector(_up, c.height);

    // boom collision: 3 rays (centre + sides) from the anchor back along the view direction
    let allowed = c.dist;
    if (ray) {
      for (let i = -1; i <= 1; i++) {
        const off = i * 0.22;
        _from.copy(anchor).addScaledVector(_right, off * 0.5);
        _to.copy(anchor).addScaledVector(_fwd, -(c.dist + CFG.radius)).addScaledVector(_right, off);
        const h = ray(_from, _to);
        if (h) allowed = Math.min(allowed, h.t * (c.dist + CFG.radius) - CFG.radius * (i === 0 ? 1 : 0.4));
      }
    }
    allowed = Math.max(CFG.minDist, allowed);
    if (this._snapped) { this.colDist = allowed; this._snapped = false; }
    if (allowed < this.colDist) this.colDist = damp(this.colDist, allowed, 28, Math.max(t, 1 / 60));
    else this.colDist = damp(this.colDist, allowed, 2.8, t);

    const pos = this.position.copy(anchor).addScaledVector(_fwd, -this.colDist);
    // keep above the ground / water
    const gh = world?.groundHeight ? world.groundHeight(pos.x, pos.z) : 0;
    const minY = Math.max(gh, world?.isWater?.(pos.x, pos.z) ? (world.waterLevel ?? -1.8) : -Infinity) + 0.3;
    if (pos.y < minY) pos.y = minY;
    this.forward.copy(_fwd);

    // apply with shake
    cam.position.copy(pos);
    if (sh.amount > 0) {
      _right.multiplyScalar(sh.x);
      cam.position.add(_right).add(_v2.set(0, sh.y, 0)).addScaledVector(_fwd, sh.z);
    }
    _euler.set(-pitch + sh.pitch, this.yaw + sh.yaw, c.roll + sh.roll, 'YXZ');
    cam.quaternion.setFromEuler(_euler);
    this._applyFov(c.fov + this.fovPunchSpring.x);
  }

  _applyFov(fov) {
    const cam = this.camera;
    fov = clamp(fov, 10, 120);
    if (Math.abs(cam.fov - fov) > 0.01) { cam.fov = fov; cam.updateProjectionMatrix(); }
  }

  _cinematic(raw, cam, sh) {
    const o = this.override;
    o.t += raw;
    const dur = o.duration ?? 0;
    const u = dur > 0 ? clamp(o.t / dur, 0, 1) : 0;
    if (typeof o.position === 'function') o.position(u, _v1); else readPosition(o.position, _v1) || _v1.copy(cam.position);
    let tgt = null;
    if (typeof o.target === 'function') tgt = o.target(u, _v2); else tgt = readPosition(o.target, _v2);
    if (o.t < raw * 1.5 || o._start == null) { o._start = cam.position.clone(); o._startQ = cam.quaternion.clone(); }
    const b = o.blendIn > 0 ? easeInOut(clamp(o.t / o.blendIn, 0, 1)) : 1;
    cam.position.lerpVectors(o._start, _v1, b);
    if (tgt) {
      _m.lookAt(cam.position, tgt, _up);
      _q.setFromRotationMatrix(_m);
      cam.quaternion.slerpQuaternions(o._startQ, _q, b);
    }
    if (sh.amount > 0) {
      _euler.setFromQuaternion(cam.quaternion, 'YXZ');
      _euler.x += sh.pitch; _euler.y += sh.yaw; _euler.z += sh.roll;
      cam.quaternion.setFromEuler(_euler);
    }
    if (o.fov) this._applyFov(lerp(cam.fov, o.fov, b));
    this.position.copy(cam.position);
    if (dur > 0 && o.t >= dur) this.clearCinematic();
  }

  // ------------------------------------------------------------------ time scale (hit-stop / slow-mo)
  _updateTimeScale() {
    const g = this.game, ts = this.ts, now = g.realTime;
    if (Math.abs(g.timeScale - ts.written) > 1e-6) ts.base = g.timeScale; // someone else changed it
    let s = 1;
    const sl = ts.slow;
    if (sl) {
      const e = now - sl.start;
      const total = sl.easeIn + sl.duration + sl.easeOut;
      if (e >= total) ts.slow = null;
      else {
        let w;
        if (e < sl.easeIn) w = e / sl.easeIn;
        else if (e < sl.easeIn + sl.duration) w = 1;
        else w = 1 - (e - sl.easeIn - sl.duration) / sl.easeOut;
        s = lerp(1, sl.scale, easeInOut(clamp(w, 0, 1)));
      }
    }
    if (now < ts.hitUntil) s = Math.min(s, ts.hitScale);
    else ts.hitScale = 1;
    const want = ts.base * s;
    if (Math.abs(g.timeScale - want) > 1e-6) g.timeScale = want;
    ts.written = g.timeScale;
    g.state.timeScaleFx = s;
  }

  _continuousShake(player, vehicle) {
    if (vehicle && this.mode === 'scooter') {
      const max = vehicle.maxSpeed || vehicle.topSpeed || vehicle.stats?.topSpeed || CFG.scooter.maxSpeed;
      const sf = clamp(Math.abs(this.veh.speed) / max, 0, 1.3);
      const surface = this._surfaceRough(vehicle);
      this.shaker.setContinuous('speed', sf * sf * 0.1 * surface + (this.veh.boost || 0) * 0.12);
    } else this.shaker.setContinuous('speed', 0);
  }

  _surfaceRough() {
    const world = this.game.get('world');
    const p = this.pivot;
    const s = world?.surfaceAt?.(p.x, p.z);
    if (s === 'alley' || s === 'plaza' || s === 'sidewalk') return 1.6; // cobblestones rattle
    if (s === 'park' || s === 'path' || s === 'country') return 1.4;
    return 1;
  }

  _writeState() {
    const st = this.game.state;
    const cam = this.camera;
    st.camera = st.camera || {};
    st.camera.mode = this.mode;
    st.camera.fov = cam.fov;
    st.camera.photo = this.photo.active;
    st.camera.locked = !!this.lockTarget;
    st.camera.yaw = this.yaw;
  }

  dispose() {
    this.photo.dispose();
    this.attract.stop();
    this.shaker.clear();
    if (Math.abs(this.game.timeScale - this.ts.written) < 1e-6) this.game.timeScale = this.ts.base;
  }
}

// ========================================================================= system
let rig = null;
const offs = [];

export default {
  name: 'camera',
  order: 40,
  init(game) {
    if (!game.camera) { console.warn('[camera] no game.camera (renderer missing)'); return; }
    rig = new CameraRig(game);
    game.provide('cameraRig', rig);
    const on = (e, fn) => offs.push(game.events.on(e, fn));

    // --- generic requests
    on('camera:shake', (p = {}) => {
      const s = p.strength ?? p.amount ?? p.trauma ?? 0.3;
      if (p.position) rig.shakeAt(p.position, s, p.radius ?? 25); else rig.shake(s, p.duration ?? 0);
    });
    on('camera:hitStop', (p = {}) => rig.hitStop(p.ms ?? 70, p.scale ?? 0.04));
    on('camera:slowMo', (p = {}) => rig.slowMo(p.scale ?? 0.3, p.duration ?? 1.2, p));
    on('camera:fovPunch', (p = {}) => rig.fovPunch(p.amount ?? 6));
    on('camera:lockOn', (p = {}) => rig.lockOn(p.target ?? null));
    on('camera:lockOff', () => rig.lockOn(null));
    on('camera:photo', (p = {}) => (p.active === false ? rig.exitPhotoMode() : p.active === true ? rig.enterPhotoMode() : rig.togglePhotoMode()));
    on('camera:snap', () => rig.snap());
    on('camera:cinematic:play', (p = {}) => rig.cinematic(p));
    on('camera:cinematic:stop', () => rig.clearCinematic());

    // --- automatic juice
    on('player:damaged', (p = {}) => {
      const a = p.amount ?? 10;
      rig.shake(clamp(0.22 + a / 70, 0, 0.7));
      rig.kickPitch(-0.02 - Math.min(a, 40) * 0.0008);
    });
    on('player:land', (p = {}) => {
      const i = p.impact ?? 0;
      if (i > 0.15) { rig.dip.impulse(-i * 1.6); if (i > 0.5) rig.shake(i * 0.22); }
    });
    on('player:died', () => { rig.shake(0.5); rig.slowMo(0.25, 1.4, { easeIn: 0.05, easeOut: 0.8 }); });
    on('player:respawn', () => { rig.snap(); rig.cancelSlowMo(); });
    on('player:dodge', () => rig.fovPunch(2.5));
    on('player:attack', (p = {}) => { if (p.finisher) rig.kickPitch(-0.025); });
    on('combat:hit', (p = {}) => {
      const pl = game.get('player');
      if (p.target && pl && (p.target === pl || p.target === pl.object)) return; // player:damaged handles it
      const now = game.realTime;
      if (p.crit) { rig.shake(0.24); if (now - rig.ts.lastHit > 0.12) rig.hitStop(75); }
      else { rig.shake(0.1); if (now - rig.ts.lastHit > 0.25) rig.hitStop(32, 0.1); }
    });
    on('combat:kill', () => { rig.shake(0.2); rig.hitStop(55, 0.05); });
    on('vehicle:crash', (p = {}) => {
      const s = p.speed ?? 8;
      rig.shake(clamp(s / 18, 0.15, 1));
      rig.kickPitch(0.03 * clamp(s / 10, 0.3, 1.5));
      if (s > 10) rig.hitStop(90, 0.05);
    });
    on('vehicle:mount', () => { rig.shake(0.08); });
    on('vehicle:dismount', () => { rig.shake(0.05); });
    on('vehicle:boost', () => { rig.fovPunch(5); rig.shake(0.12); });
    on('vehicle:jump', () => rig.fovPunch(3));
    on('vehicle:land', (p = {}) => { const i = p.impact ?? 0.5; rig.dip.impulse(-i * 1.2); rig.shake(i * 0.2); });
    on('boss:spawn', (p = {}) => { rig.shake(0.55, 1.1); const b = p.boss; if (b) rig.shakeAt(b, 0.3, 60); });
    on('boss:defeated', () => { rig.slowMo(0.18, 1.6, { easeIn: 0.05, easeOut: 0.9 }); rig.shake(0.6); });
    on('environment:lightning', () => rig.shake(0.08));
    on('vfx', (p = {}) => {
      if (p.type === 'explosion' || p.type === 'shockwave' || p.type === 'flare_burst') rig.shakeAt(p.position, p.type === 'explosion' ? 0.6 : 0.35, 30);
    });
    on('mode', ({ mode } = {}) => { if (mode !== 'playing' && rig.photo.active) rig.photo.exit(); });
    on('game:load', () => rig.snap());
    on('game:new', () => rig.snap());
  },
  update(dt, game, raw) { rig?.update(dt, raw); },
  dispose() {
    for (const off of offs.splice(0)) off();
    rig?.dispose();
    rig = null;
  },
};
