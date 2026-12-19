// Arcade-but-weighty scooter physics: bicycle-model steering, lateral grip, drift, boost, gears,
// suspension springs, air time, collision response. Pure maths; the system feeds input + world queries.
import * as THREE from 'three';
import { DIM } from './model.js';

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const damp = (cur, target, rate, dt) => cur + (target - cur) * (1 - Math.exp(-rate * dt));
const GRAVITY = 21;
const GEARS = [0, 0.24, 0.47, 0.72, 1.02];

export const TUNING = {
  brakeDecel: 13,
  reverseAccel: 3.4,
  reverseMax: 3.6,
  rollDrag: 0.35,
  airDrag: 0.0024,
  engineBrake: 0.9,
  wheelbase: DIM.wheelbase,
  grip: 13,
  driftGrip: 1.7,
  driftMinSpeed: 6.5,
  boostTopMul: 1.32,
  boostAccelMul: 1.7,
  boostDrain: 0.3,
  boostRegen: 0.035,
  maxLean: 0.58,
  crashSpeed: 3.6,
  hardCrashSpeed: 9.5,
};

export class ScooterPhysics {
  constructor() {
    this.position = new THREE.Vector3();
    this.velocity = new THREE.Vector3();   // horizontal (x,z); vertical speed in vy
    this.vy = 0;
    this.yaw = 0;
    this.yawRate = 0;
    this.forward = new THREE.Vector3(0, 0, 1);
    this.left = new THREE.Vector3(1, 0, 0);
    this.grounded = true;
    this.airTime = 0;
    this.steer = 0;            // smoothed input -1..1 (+ = left)
    this.steerAngle = 0;       // visual front wheel angle (rad)
    this.throttle = 0;         // smoothed 0..1
    this.brake = 0;
    this.lean = 0;
    this.pitch = 0;            // ground slope pitch
    this.bodyPitch = 0;        // suspension pitch (squat/dive)
    this.bob = 0; this.bobV = 0;
    this.frontComp = 0; this.frontCompV = 0;
    this.drifting = false; this.driftDir = 0; this.driftTime = 0; this.driftScore = 0; this.driftAngle = 0;
    this.boostMeter = 1; this.boosting = false; this.boostLock = false;
    this.rpm = 0.15; this.gear = 1; this.shiftDip = 0;
    this.stun = 0;
    this.wheelSpinF = 0; this.wheelSpinR = 0; this.rearSlipSpin = 0;
    this.burnout = false;
    this.forwardSpeed = 0; this.lateralSpeed = 0;
    this.events = [];          // filled per step: {type, ...}
    this.lastGround = 0;
    this.surfaceDrag = 0; this.surfaceGrip = 1; this.surfaceRough = 0.2;
  }

  get speed() { return Math.hypot(this.velocity.x, this.velocity.z); }

  setTransform(pos, yaw) {
    this.position.copy(pos); this.yaw = yaw || 0;
    this.velocity.set(0, 0, 0); this.vy = 0; this.yawRate = 0;
    this.drifting = false; this.driftScore = 0; this.grounded = true; this.airTime = 0;
    this._basis();
  }

  _basis() {
    this.forward.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    this.left.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
  }

  /**
   * ctl: {throttle -1..1, steer -1..1 (+left), handbrake bool, boost bool, active bool}
   * env: {groundAt(x,z) -> y, stats {topSpeed, accel, handling, boost}}
   */
  step(dt, ctl, env) {
    const T = TUNING, st = env.stats;
    const ev = this.events;
    this._basis();
    let vf = this.velocity.dot(this.forward), vs = this.velocity.dot(this.left);
    const speed = Math.hypot(vf, vs);
    const handling = st.handling;
    if (this.stun > 0) this.stun -= dt;
    const active = ctl.active && this.stun <= 0;
    const thr = active ? ctl.throttle : 0;
    const steerIn = active ? ctl.steer : 0;
    this.steer = damp(this.steer, steerIn, 7 + 3 * handling, dt);
    this.throttle = damp(this.throttle, Math.max(0, thr), 8, dt);
    this.brake = damp(this.brake, Math.max(0, -thr) * (vf > 0.6 ? 1 : 0), 10, dt);

    // ---- boost meter ----
    const wantBoost = active && ctl.boost && thr >= 0 && this.grounded !== null;
    if (this.boostLock && this.boostMeter > 0.18) this.boostLock = false;
    const wasBoost = this.boosting;
    this.boosting = wantBoost && !this.boostLock && this.boostMeter > 0 && speed > 1;
    if (this.boosting) {
      this.boostMeter -= dt * T.boostDrain / Math.max(0.3, st.boost);
      if (this.boostMeter <= 0) { this.boostMeter = 0; this.boostLock = true; this.boosting = false; ev.push({ type: 'boostEmpty' }); }
    } else this.boostMeter = Math.min(1, this.boostMeter + dt * T.boostRegen);
    if (this.boosting !== wasBoost) ev.push({ type: 'boost', active: this.boosting });

    const top = st.topSpeed * (this.boosting ? T.boostTopMul + 0.06 * (st.boost - 1) : 1);
    const surfDrag = this.surfaceDrag;

    if (this.grounded) {
      // ---- longitudinal ----
      let a = 0;
      if (thr > 0.02) {
        if (vf < -0.4) a += T.brakeDecel * thr;
        else {
          const r = clamp(vf / top, 0, 1.2);
          const curve = Math.max(0, 1 - Math.pow(r, 1.6));
          a += st.accel * thr * curve * (this.boosting ? T.boostAccelMul : 1) * (1 - 0.55 * this.shiftDip);
          if (vf > top) a -= (vf - top) * 1.5; // after boost: ease back down
        }
      } else if (thr < -0.02) {
        if (vf > 0.6) a -= T.brakeDecel * -thr;
        else if (vf > -T.reverseMax) a -= T.reverseAccel * -thr;
      } else {
        a -= Math.sign(vf) * Math.min(Math.abs(vf) / Math.max(dt, 1e-4), T.engineBrake);
      }
      if (ctl.handbrake && active && !this.drifting) a -= Math.sign(vf) * Math.min(Math.abs(vf) / Math.max(dt, 1e-4), 5.5);
      if (this.drifting && thr <= 0.05) a -= Math.sign(vf) * 1.2;
      a -= Math.sign(vf) * (T.rollDrag + surfDrag + T.airDrag * vf * vf);
      const nvf = vf + a * dt;
      // don't let drag reverse the direction on its own
      vf = (Math.sign(nvf) !== Math.sign(vf) && Math.abs(thr) < 0.02 && vf !== 0) ? 0 : nvf;

      // burnout: throttle + handbrake while (almost) stopped
      this.burnout = active && ctl.handbrake && thr > 0.5 && Math.abs(vf) < 2.5;
      if (this.burnout) { vf *= Math.exp(-dt * 4); this.yawRate = damp(this.yawRate, steerIn * 2.2, 3, dt); }

      // ---- drift state ----
      const fast = speed > T.driftMinSpeed;
      if (!this.drifting && active && ctl.handbrake && fast && Math.abs(steerIn) > 0.25 && vf > 0) {
        this.drifting = true; this.driftDir = Math.sign(steerIn); this.driftTime = 0; this.driftScore = 0;
        this.yawRate += this.driftDir * 0.9;
        ev.push({ type: 'driftStart', dir: this.driftDir });
      }

      // ---- steering / yaw (bicycle model, speed sensitive) ----
      const sp01 = clamp(Math.abs(vf) / 24, 0, 1);
      const maxAngle = (0.56 - 0.4 * sp01) * Math.sqrt(handling);
      let targetAngle = this.steer * maxAngle;
      let targetYawRate = (vf * Math.tan(targetAngle)) / T.wheelbase;
      if (this.drifting) {
        // hold the slide: bias rotation in the drift direction, steer modulates it
        const k = clamp(speed / 14, 0.4, 1.2);
        targetYawRate = this.driftDir * (1.0 + 0.85 * (this.steer * this.driftDir)) * 1.7 * k;
        targetAngle = -this.driftDir * 0.32 + this.steer * 0.12; // counter-steer look
      }
      this.steerAngle = damp(this.steerAngle, this.burnout ? steerIn * 0.5 : targetAngle, 12, dt);
      if (!this.burnout) this.yawRate = damp(this.yawRate, targetYawRate, (this.drifting ? 3.2 : 8) * handling, dt);
      this.velocity.copy(this.forward).multiplyScalar(vf).addScaledVector(this.left, vs);
      this.yaw += this.yawRate * dt;
      this._basis();

      // ---- lateral grip in the new basis ----
      vf = this.velocity.dot(this.forward); vs = this.velocity.dot(this.left);
      const grip = (this.drifting ? T.driftGrip : T.grip * this.surfaceGrip) * handling;
      const nvs = vs * Math.exp(-grip * dt);
      // arcade: part of the scrubbed lateral speed is kept as forward speed (drifts keep momentum)
      vf += Math.abs(vs - nvs) * (this.drifting ? 0.55 : 0.25) * Math.sign(vf || 1);
      vs = nvs;
      this.velocity.copy(this.forward).multiplyScalar(vf).addScaledVector(this.left, vs);

      // ---- drift scoring / end ----
      this.driftAngle = Math.atan2(-vs, Math.max(0.1, Math.abs(vf)));
      if (this.drifting) {
        this.driftTime += dt;
        const ang = Math.abs(this.driftAngle);
        const mult = Math.min(5, 1 + Math.floor(this.driftTime / 1.2));
        this.driftMult = mult;
        this.driftScore += dt * speed * (0.4 + ang * 3) * 6 * mult;
        const keep = (ctl.handbrake && active) || ang > 0.32;
        if (!keep || speed < 4 || vf < 0) this.endDrift(false);
      }
    } else {
      // ---- airborne ----
      this.airTime += dt;
      this.velocity.multiplyScalar(Math.exp(-0.08 * dt));
      this.yawRate = damp(this.yawRate, steerIn * 1.2, 1.5, dt);
      this.yaw += this.yawRate * dt;
      this.steerAngle = damp(this.steerAngle, steerIn * 0.3, 6, dt);
      this.burnout = false;
      if (this.boosting) this.velocity.addScaledVector(this.forward, 2.5 * dt);
    }

    if (Math.abs(thr) < 0.02 && this.velocity.lengthSq() < 0.0004) this.velocity.set(0, 0, 0);
    // ---- integrate position ----
    this.position.x += this.velocity.x * dt;
    this.position.z += this.velocity.z * dt;
    vf = this.velocity.dot(this.forward);
    this.forwardSpeed = vf; this.lateralSpeed = this.velocity.dot(this.left);

    // ---- vertical / ground ----
    const g = env.groundAt(this.position.x, this.position.z);
    const gPrev = this.lastGround;
    this.vy -= GRAVITY * dt;
    this.position.y += this.vy * dt;
    if (this.position.y <= g + 0.002) {
      if (!this.grounded) {
        const impact = clamp(-this.vy / 9, 0, 1.6);
        ev.push({ type: 'land', impact, airTime: this.airTime, speed: this.speed });
        this.bobV -= 1.6 * impact; this.frontCompV -= 1.2 * impact;
        if (this.drifting && impact > 1.2) this.endDrift(true);
      }
      this.position.y = g;
      const slopeV = dt > 0 ? (g - gPrev) / dt : 0;
      this.vy = clamp(slopeV, -12, 14);
      this.grounded = true; this.airTime = 0;
    } else if (this.grounded && this.position.y > g + 0.06) {
      this.grounded = false; this.airTime = 0;
      ev.push({ type: 'takeoff', vy: this.vy, speed: this.speed });
      if (this.drifting) this.endDrift(false);
    } else if (this.grounded) {
      this.position.y = g; this.vy = 0;
    }
    this.lastGround = g;

    // ground pitch from front/rear samples
    if (this.grounded) {
      const fx = this.position.x + this.forward.x * 0.6, fz = this.position.z + this.forward.z * 0.6;
      const rx = this.position.x - this.forward.x * 0.6, rz = this.position.z - this.forward.z * 0.6;
      const target = Math.atan2(env.groundAt(rx, rz) - env.groundAt(fx, fz), 1.2);
      this.pitch = damp(this.pitch, clamp(target, -0.6, 0.6), 14, dt);
    } else {
      const target = clamp(-Math.atan2(this.vy, Math.max(4, this.speed)) * 0.6, -0.45, 0.45);
      this.pitch = damp(this.pitch, target, 2.5, dt);
    }

    // ---- gears / rpm ----
    const r = clamp(Math.abs(vf) / Math.max(1, st.topSpeed), 0, 1.4);
    let gear = 1; while (gear < 4 && r > GEARS[gear]) gear++;
    if (gear !== this.gear) { if (gear > this.gear && this.throttle > 0.3) { this.shiftDip = 1; ev.push({ type: 'shift', gear }); } this.gear = gear; }
    this.shiftDip = Math.max(0, this.shiftDip - dt * 6);
    const lo = GEARS[gear - 1], hi = GEARS[gear];
    let targetRpm = 0.2 + 0.8 * clamp((r - lo) / (hi - lo), 0, 1.15) * (0.55 + 0.45 * this.throttle) + 0.08 * this.throttle;
    if (gear === 1) targetRpm = Math.max(targetRpm, 0.18 + 0.45 * this.throttle);
    if (!this.grounded || this.burnout) targetRpm = 0.25 + 0.75 * this.throttle;
    if (this.boosting) targetRpm = Math.min(1.15, targetRpm + 0.12);
    if (!ctl.engineOn) targetRpm = 0;
    this.rpm = damp(this.rpm, targetRpm - 0.18 * this.shiftDip, 9, dt);

    // ---- visuals: lean, suspension, wheel spin ----
    const leanTarget = this.grounded
      ? clamp(-Math.atan((this.speed * this.yawRate) / 9.81) * (this.drifting ? 0.7 : 1), -T.maxLean, T.maxLean)
      : this.lean * 0.98;
    this.lean = damp(this.lean, leanTarget, this.grounded ? 6 : 1.5, dt);
    // longitudinal accel -> squat/dive pitch
    const acc = (vf - (this._vfPrev ?? vf)) / Math.max(dt, 1e-4); this._vfPrev = vf;
    this.bodyPitch = damp(this.bodyPitch, clamp(-acc * 0.006, -0.06, 0.07), 6, dt);
    // spring-damper bob, excited by surface roughness and speed
    const rough = this.grounded ? this.surfaceRough * Math.min(1, this.speed / 10) : 0;
    const noise = (Math.random() - 0.5) * rough * 9;
    this.bobV += (-this.bob * 160 - this.bobV * 11 + noise) * dt;
    this.bob += this.bobV * dt;
    this.bob = clamp(this.bob, -0.09, 0.05);
    this.frontCompV += (-this.frontComp * 220 - this.frontCompV * 13 + noise * 1.3 + (this.brake * -0.4)) * dt;
    this.frontComp = clamp(this.frontComp + this.frontCompV * dt, -0.07, 0.04);
    const R = DIM.wheelRadius;
    this.wheelSpinF += (vf / R) * dt;
    const slip = this.burnout ? 38 : this.drifting ? Math.abs(vf) / R * 0.25 : 0;
    this.wheelSpinR += (vf / R + slip) * dt;
  }

  /** Ends the drift; returns the score. failed = crash/hard landing. */
  endDrift(failed) {
    if (!this.drifting) return 0;
    this.drifting = false;
    const score = Math.round(this.driftScore);
    this.events.push({ type: 'driftEnd', score, time: this.driftTime, failed: !!failed });
    this.driftScore = 0; this.driftTime = 0; this.driftMult = 1;
    return score;
  }

  /** Collision response; n = unit normal (x,z) pointing out of the obstacle. Returns impact speed. */
  collide(nx, nz) {
    const vn = this.velocity.x * nx + this.velocity.z * nz;
    if (vn >= 0) return 0;
    const impact = -vn;
    const e = impact > 2.5 ? 0.28 : 0.02;
    this.velocity.x -= (1 + e) * vn * nx; this.velocity.z -= (1 + e) * vn * nz;
    // scrub tangential speed a bit
    const scrub = 1 - Math.min(0.45, impact * 0.035);
    this.velocity.multiplyScalar(scrub);
    // yaw kick: turn away from the wall
    const cross = this.forward.x * nz - this.forward.z * nx;
    this.yawRate += -Math.sign(cross) * Math.min(2.5, impact * 0.18);
    if (impact > TUNING.crashSpeed) { this.bobV -= impact * 0.06; this.frontCompV -= impact * 0.08; }
    if (impact > TUNING.hardCrashSpeed) this.stun = 0.45;
    if (this.drifting && impact > TUNING.crashSpeed) this.endDrift(true);
    return impact;
  }
}
