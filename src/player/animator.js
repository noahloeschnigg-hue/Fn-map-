// Procedural animation for the Lichtkurier rig.
// The controller fills an `anim` state object; every frame the animator builds a target pose for the
// active base group (loco / air / roll / dead / seated), crossfades from a snapshot on group changes,
// then layers overlays (attack, hit, landing, breathing, head look) and secondary motion
// (bag, belt lantern, scarf springs). Legs use 2-bone IK with per-foot ground sampling while on foot.
import * as THREE from 'three';
import { J, OFF, UPPER, newPose, setJ, addJ, lerpPose, blendJoints, wrapAngles, sampleKeys, applyKey } from './pose.js';
import { DIM } from './rig.js';

const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (t) => { t = clamp(t); return t * t * (3 - 2 * t); };
const frac = (x) => x - Math.floor(x);
const TAU = Math.PI * 2;

// --- attack combo keyframes (upper body) --------------------------------------------
const GUARD = {
  spine: [0.1, 0, 0], chest: [0.05, 0, 0], neck: [0, 0, 0], head: [-0.05, 0, 0],
  clavL: [0, 0, 0], clavR: [0, 0, 0],
  armR: [-0.35, 0, -0.35], foreR: [-1.25, 0, 0], handR: [-0.35, 0, 0],
  armL: [-0.45, 0, 0.4], foreL: [-1.5, 0, 0], handL: [0, 0, 0],
};
const K = (o) => ({ ...GUARD, ...o });
export const ATTACKS = [
  { // 1: wide slash right -> left
    duration: 0.44, hitAt: 0.42, damage: 1, reach: 2.2, arc: 140, lunge: 2.6,
    keys: [
      { t: 0, pose: K({}) },
      { t: 0.3, pose: K({ spine: [0.05, -0.35, 0], chest: [0.05, -0.5, 0.05], head: [0, 0.6, 0], armR: [-0.15, -0.7, -1.35], foreR: [-1.4, 0, 0], handR: [-0.6, 0, 0], armL: [-0.7, 0, 0.55], foreL: [-1.6, 0, 0] }) },
      { t: 0.52, ease: 'out', pose: K({ spine: [0.18, 0.4, 0], chest: [0.12, 0.55, -0.05], head: [0, -0.7, 0], armR: [-0.15, 1.9, -1.35], foreR: [-0.15, 0, 0], handR: [-0.35, 0, 0], armL: [0.35, 0, 0.35], foreL: [-1.0, 0, 0] }) },
      { t: 1, pose: K({}) },
    ],
  },
  { // 2: backhand left -> right
    duration: 0.44, hitAt: 0.42, damage: 1.1, reach: 2.2, arc: 140, lunge: 2.6,
    keys: [
      { t: 0, pose: K({}) },
      { t: 0.3, pose: K({ spine: [0.08, 0.35, 0], chest: [0.08, 0.5, -0.05], head: [0, -0.6, 0], armR: [-0.3, 1.65, -1.3], foreR: [-1.7, 0, 0], handR: [-0.2, 0, 0], armL: [0.2, 0, 0.4] }) },
      { t: 0.52, ease: 'out', pose: K({ spine: [0.15, -0.4, 0], chest: [0.1, -0.55, 0.05], head: [0, 0.7, 0], armR: [-0.1, -0.55, -1.45], foreR: [-0.12, 0, 0], handR: [-0.5, 0, 0], armL: [-0.8, 0, 0.5], foreL: [-1.7, 0, 0] }) },
      { t: 1, pose: K({}) },
    ],
  },
  { // 3: overhead slam (finisher)
    duration: 0.66, hitAt: 0.5, damage: 1.8, reach: 2.5, arc: 100, lunge: 3.4, finisher: true,
    keys: [
      { t: 0, pose: K({}) },
      { t: 0.36, pose: K({ spine: [-0.22, 0, 0], chest: [-0.15, 0, 0], head: [0.25, 0, 0], armR: [-2.9, 0, -0.25], foreR: [-1.3, 0, 0], handR: [-0.4, 0, 0], armL: [-2.7, 0, 0.3], foreL: [-1.0, 0, 0] }) },
      { t: 0.5, ease: 'in', pose: K({ spine: [0.5, 0, 0], chest: [0.28, 0, 0], head: [-0.45, 0, 0], armR: [-1.05, 0, -0.1], foreR: [-0.1, 0, 0], handR: [-0.1, 0, 0], armL: [-1.0, 0, 0.25], foreL: [-0.5, 0, 0] }) },
      { t: 0.72, pose: K({ spine: [0.45, 0, 0], chest: [0.25, 0, 0], head: [-0.4, 0, 0], armR: [-0.95, 0, -0.1], foreR: [-0.15, 0, 0], handR: [-0.1, 0, 0], armL: [-0.9, 0, 0.3], foreL: [-0.6, 0, 0] }) },
      { t: 1, pose: K({}) },
    ],
  },
];
const ATTACK_JOINTS = UPPER;

const BLEND_IN = { loco: 0.16, air: 0.14, roll: 0.07, dead: 0.12, seated: 0.3 };

class Spring {
  constructor(k = 60, c = 8) { this.k = k; this.c = c; this.x = 0; this.v = 0; }
  step(target, dt, lim = 1.4) {
    const n = Math.max(1, Math.ceil(dt / 0.012)); const h = dt / n;
    for (let i = 0; i < n; i++) { this.v += (this.k * (target - this.x) - this.c * this.v) * h; this.x += this.v * h; }
    if (this.x > lim) { this.x = lim; this.v = 0; } else if (this.x < -lim) { this.x = -lim; this.v = 0; }
    return this.x;
  }
  reset(x = 0) { this.x = x; this.v = 0; }
}

const _v = new THREE.Vector3();

export class Animator {
  constructor(rig) {
    this.rig = rig;
    this.pose = newPose();
    this.target = newPose();
    this.from = newPose();
    this.group = null;
    this.blendT = 1; this.blendDur = 0.2;
    this.phase = 0;
    this.time = 0;
    this.attackW = 0;
    this.pelvisDrop = 0;
    this.prevU = [0, 0.5];
    this.blink = 0; this.nextBlink = 2;
    this.idleTime = 0;
    this.lookSpring = new Spring(40, 11);
    this.springs = {
      bagX: new Spring(55, 5), bagZ: new Spring(55, 5),
      lanX: new Spring(70, 3.5), lanZ: new Spring(70, 3.5),
      sc1: new Spring(45, 6), sc2: new Spring(60, 5), sc1z: new Spring(45, 6),
    };
    this.prevVel = new THREE.Vector3();
    this.accLocal = { x: 0, z: 0 };
    this.onFootstep = null; // (side, worldPos, strength)
    this._key = {};
    this.basePelvisY = DIM.hipY;
    this.footWorld = [new THREE.Vector3(), new THREE.Vector3()];
    this.ikDebug = { reachL: 0, reachR: 0 };
  }

  reset() {
    this.group = null; this.blendT = 1; this.attackW = 0; this.pelvisDrop = 0;
    for (const s of Object.values(this.springs)) s.reset();
    this.prevVel.set(0, 0, 0);
  }

  /**
   * @param dt seconds
   * @param a anim state (see player.js)
   * @param groundAt (x, z) => ground height (world)
   */
  update(dt, a, groundAt) {
    if (dt <= 0) return;
    this.time += dt;
    const { rig } = this;

    // acceleration in character space (for secondary motion and accel lean)
    if (a.velocity) {
      const ax = (a.velocity.x - this.prevVel.x) / dt, az = (a.velocity.z - this.prevVel.z) / dt;
      this.prevVel.copy(a.velocity);
      const c = Math.cos(a.yaw), s = Math.sin(a.yaw);
      // world -> local (rotate by -yaw): local x = left, local z = forward
      const lx = ax * c - az * s, lz = ax * s + az * c;
      const k = 1 - Math.exp(-dt * 10);
      this.accLocal.x += (clamp(lx, -40, 40) - this.accLocal.x) * k;
      this.accLocal.z += (clamp(lz, -40, 40) - this.accLocal.z) * k;
    }

    // --- base group with crossfade ----------------------------------------------------------
    const group = a.group || 'loco';
    if (group !== this.group) {
      if (this.group !== null) { this.from.set(this.pose); wrapAngles(this.from); this.blendT = 0; this.blendDur = BLEND_IN[group] ?? 0.18; }
      else this.blendT = 1;
      this.group = group;
    }
    const T = this.target;
    T.fill(0);
    if (group === 'loco') this.loco(T, a, dt, groundAt);
    else if (group === 'air') this.air(T, a, dt);
    else if (group === 'roll') this.roll(T, a, dt);
    else if (group === 'dead') this.dead(T, a, dt);
    else if (group === 'seated') this.seated(T, a, dt);
    if (group !== 'loco') this.pelvisDrop *= Math.exp(-dt * 8);

    this.blendT = Math.min(1, this.blendT + dt / Math.max(0.01, this.blendDur));
    if (this.blendT < 1) lerpPose(this.pose, this.from, T, smooth(this.blendT));
    else this.pose.set(T);
    const P = this.pose;

    // --- overlays -------------------------------------------------------------------------------
    // attack (upper body)
    const atk = a.attack;
    const wantAtk = atk && atk.active ? 1 : 0;
    this.attackW += (wantAtk - this.attackW) * (1 - Math.exp(-dt * (wantAtk ? 30 : 9)));
    if (this.attackW > 0.001) {
      const def = ATTACKS[atk?.index ?? 0] || ATTACKS[0];
      const key = sampleKeys(def.keys, clamp(atk?.t ?? 1), this._key);
      const tmp = this._tmpPose || (this._tmpPose = newPose());
      tmp.set(P);
      applyKey(tmp, key, 1);
      blendJoints(P, tmp, ATTACK_JOINTS, this.attackW);
      if (def.finisher && atk?.active) {
        const e = Math.max(0, Math.sin(Math.PI * clamp((atk.t - 0.42) / 0.45)));
        P[OFF + 1] -= 0.14 * e;
      }
    }
    // hit react
    if (a.hit && a.hit.t < 1) {
      const e = Math.sin(Math.PI * Math.min(1, a.hit.t * 1.3)) * (1 - a.hit.t * 0.3);
      const d = a.hit.dir || 1, side = a.hit.side || 0;
      addJ(P, 'spine', -0.35 * e * d, 0.25 * e * side, 0.15 * e * side);
      addJ(P, 'chest', -0.25 * e * d, 0.2 * e * side, 0);
      addJ(P, 'head', -0.35 * e * d, -0.2 * e * side, 0);
      addJ(P, 'armL', -0.3 * e, 0, 0.6 * e); addJ(P, 'armR', -0.3 * e, 0, -0.6 * e);
      addJ(P, 'foreL', -0.6 * e, 0, 0); addJ(P, 'foreR', -0.6 * e, 0, 0);
      P[OFF + 2] -= 0.07 * e * d; P[OFF + 1] -= 0.05 * e;
    }
    // landing squash
    let squash = 0;
    if (a.land && a.land.t < 1 && group === 'loco') {
      const t = a.land.t;
      const e = t < 0.18 ? smooth(t / 0.18) : 1 - smooth((t - 0.18) / 0.82);
      const imp = clamp(a.land.impact, 0.2, 1.4);
      P[OFF + 1] -= 0.2 * imp * e;
      addJ(P, 'spine', 0.3 * imp * e, 0, 0); addJ(P, 'head', -0.2 * imp * e, 0, 0);
      addJ(P, 'armL', 0, 0, 0.35 * imp * e); addJ(P, 'armR', 0, 0, -0.35 * imp * e);
      squash = 0.07 * imp * e;
    }
    if (a.jumpStretch > 0) squash = -0.06 * a.jumpStretch;
    rig.body.scale.set(1 + squash * 0.5, 1 - squash, 1 + squash * 0.5);

    // head look toward the camera view
    const lookW = group === 'loco' ? 1 : group === 'seated' ? 0.5 : 0;
    const look = this.lookSpring.step(clamp(a.lookYaw || 0, -1.1, 1.1) * lookW, dt, 1.2);
    addJ(P, 'neck', clamp(a.lookPitch || 0, -0.3, 0.3) * 0.3 * lookW, look * 0.4, 0);
    addJ(P, 'head', clamp(a.lookPitch || 0, -0.4, 0.4) * 0.5 * lookW, look * 0.5, 0);

    // --- apply to bones ----------------------------------------------------------------------
    const b = rig.bones;
    for (const name in J) {
      const i = J[name];
      b[name].rotation.set(P[i], P[i + 1], P[i + 2]);
    }
    b.pelvis.position.set(P[OFF], this.basePelvisY + P[OFF + 1], P[OFF + 2]);

    this.secondary(dt, a, P);
    this.blinkEyes(dt, a);
  }

  // --- locomotion ----------------------------------------------------------------------------
  loco(p, a, dt, groundAt) {
    const sp = a.speed || 0;
    const run = smooth((sp - 2.0) / 2.2);
    const spr = smooth((sp - 5.0) / 2.0);
    const moving = smooth(sp / 0.7);
    const stride = lerp(lerp(1.15, 1.8, run), 2.35, spr);
    const s = lerp(lerp(0.6, 0.4, run), 0.34, spr);
    this.phase = frac(this.phase + (sp / stride) * dt);
    const ph = this.phase;
    if (moving < 0.05) this.idleTime += dt; else this.idleTime = 0;

    const t = this.time;
    const breathe = Math.sin(t * 1.7);
    // pelvis bob, crouch, sway
    const bobA = lerp(0.028, -0.05, run);
    p[OFF + 1] = bobA * Math.cos(TAU * 2 * (ph - s / 2)) * moving - (0.03 * run + 0.05 * spr) * moving;
    p[OFF] = 0.018 * Math.sin(t * 0.55) * (1 - moving) + 0.025 * Math.sin(TAU * ph) * moving * (1 - run * 0.6);
    p[OFF + 1] += -0.008 * (1 - moving) * (0.5 + 0.5 * breathe);
    const turnLean = clamp(-(a.turnRate || 0) * sp * 0.022, -0.32, 0.32);
    const accLean = clamp(this.accLocal.z * 0.012, -0.2, 0.25);
    setJ(p, 'pelvis', 0.04 * moving + 0.05 * spr, 0.16 * Math.sin(TAU * ph) * moving * (1 - 0.3 * run), turnLean * 0.5 + 0.04 * Math.cos(TAU * ph) * moving + 0.03 * Math.sin(t * 0.55) * (1 - moving));
    const lean = 0.05 * moving + 0.12 * run + 0.22 * spr + accLean;
    setJ(p, 'spine', lean + 0.015 * breathe * (1 - moving), -0.08 * Math.sin(TAU * ph) * moving, turnLean * 0.6);
    setJ(p, 'chest', 0.04 * moving + 0.02 * breathe, -0.2 * Math.sin(TAU * ph) * moving, 0);
    setJ(p, 'neck', -lean * 0.35, 0, -turnLean * 0.4);
    setJ(p, 'head', -lean * 0.45 - 0.04 * moving * Math.cos(TAU * 2 * ph), 0, -turnLean * 0.5);
    // idle fidget: look around after a while
    if (this.idleTime > 5) {
      const f = smooth((this.idleTime - 5) / 1.2);
      addJ(p, 'head', 0.05 * Math.sin(t * 0.4) * f, 0.55 * Math.sin(t * 0.33) * f, 0);
    }
    // arms
    const swing = lerp(0.38, 0.85, run) * moving;
    const c = Math.cos(TAU * ph);
    const breatheArm = 0.03 * breathe * (1 - moving);
    setJ(p, 'clavL', 0, 0, 0.03 * breathe * (1 - moving) + 0.04 * run);
    setJ(p, 'clavR', 0, 0, -0.03 * breathe * (1 - moving) - 0.04 * run);
    setJ(p, 'armL', 0.04 + swing * c, -0.1 * run, 0.1 + 0.12 * run + breatheArm);
    setJ(p, 'armR', 0.04 - swing * c, 0.1 * run, -0.1 - 0.12 * run - breatheArm);
    const foreBase = -lerp(0.22, 1.45, run) - 0.1 * (1 - moving);
    setJ(p, 'foreL', foreBase - 0.35 * Math.max(0, -c) * moving, 0, 0);
    setJ(p, 'foreR', foreBase - 0.35 * Math.max(0, c) * moving, 0, 0);
    setJ(p, 'handL', -0.1, 0, 0.1); setJ(p, 'handR', -0.1, 0, -0.1);

    // legs: procedural foot trajectories + IK
    const D = s * stride;
    const lift = lerp(0.1, 0.24, run) + 0.06 * spr;
    const feet = []; const steps = [];
    for (let leg = 0; leg < 2; leg++) {
      const u = frac(ph + (leg ? 0.5 : 0));
      let z, y = 0, roll = 0;
      if (u < s) { const k = u / s; z = D / 2 - D * k; roll = -0.25 * Math.max(0, 1 - k * 5) + 0.35 * smooth((k - 0.75) / 0.25); }
      else {
        const v = (u - s) / (1 - s);
        z = -D / 2 + D * smooth(v);
        y = lift * Math.pow(Math.sin(Math.PI * v), 0.85);
        z -= 0.12 * run * Math.sin(Math.PI * v) * (1 - v);   // heel kick back while running
        roll = 0.6 * (1 - smooth(v / 0.5)) - 0.3 * smooth((v - 0.7) / 0.3);
      }
      // footstep events
      const prev = this.prevU[leg];
      if (moving > 0.4 && a.grounded && prev > 0.8 && u < 0.2 && this.onFootstep) steps.push(leg);
      this.prevU[leg] = u;
      const side = leg ? -1 : 1;
      feet[leg] = {
        x: side * (0.115 - 0.02 * run) + p[OFF] * 0.3,
        y: DIM.ankleY + y * moving,
        z: z * moving + 0.02 * (1 - moving) * side,
        roll: roll * moving,
      };
    }
    // ground adaptation (per-foot ground samples)
    const rig = this.rig;
    const root = rig.root;
    root.updateWorldMatrix(true, false);
    const rootY = root.position.y;
    const deltas = [0, 0];
    for (let leg = 0; leg < 2; leg++) {
      const f = feet[leg];
      _v.set(f.x, 0, f.z).applyMatrix4(root.matrixWorld);
      const g = groundAt ? groundAt(_v.x, _v.z) : rootY;
      deltas[leg] = clamp((Number.isFinite(g) ? g : rootY) - rootY, -0.45, 0.45);
      this.footWorld[leg].set(_v.x, rootY + deltas[leg], _v.z);
    }
    const wantDrop = Math.min(0, deltas[0], deltas[1]);
    this.pelvisDrop += (wantDrop - this.pelvisDrop) * (1 - Math.exp(-dt * 14));
    p[OFF + 1] += this.pelvisDrop;

    // stance toe-out when idle
    setJ(p, 'footL', 0, 0.14 * (1 - moving), 0); setJ(p, 'footR', 0, -0.14 * (1 - moving), 0);
    this.solveLegs(p, feet, deltas);
    for (const leg of steps) this.onFootstep?.(leg, this.footWorld[leg], 0.4 + 0.6 * run);
  }

  solveLegs(p, feet, deltas) {
    const b = this.rig.bones;
    const pelvis = b.pelvis;
    pelvis.rotation.set(p[J.pelvis], p[J.pelvis + 1], p[J.pelvis + 2]);
    pelvis.position.set(p[OFF], this.basePelvisY + p[OFF + 1], p[OFF + 2]);
    pelvis.updateWorldMatrix(true, false);
    const L1 = DIM.thigh, L2 = DIM.shin;
    for (let leg = 0; leg < 2; leg++) {
      const f = feet[leg];
      const name = leg ? 'R' : 'L';
      _v.set(f.x, f.y + deltas[leg], f.z).applyMatrix4(this.rig.root.matrixWorld);
      pelvis.worldToLocal(_v);
      const hip = b['thigh' + name].position;
      const dx = _v.x - hip.x, dy = _v.y - hip.y, dz = _v.z - hip.z;
      let L = Math.hypot(dx, dy, dz);
      const maxL = (L1 + L2) * 0.999;
      if (leg === 0) this.ikDebug.reachL = L / (L1 + L2); else this.ikDebug.reachR = L / (L1 + L2);
      L = clamp(L, 0.12, maxL);
      const base = Math.atan2(-dz, -dy);
      const side = Math.asin(clamp(dx / L, -1, 1));
      const cosA = clamp((L1 * L1 + L * L - L2 * L2) / (2 * L1 * L), -1, 1);
      const A = Math.acos(cosA);
      const cosK = clamp((L1 * L1 + L2 * L2 - L * L) / (2 * L1 * L2), -1, 1);
      const knee = Math.PI - Math.acos(cosK);
      const thighX = base - A;
      const ti = J['thigh' + name], si = J['shin' + name], fi = J['foot' + name];
      p[ti] = thighX; p[ti + 1] = 0; p[ti + 2] = side;
      p[si] = knee; p[si + 1] = 0; p[si + 2] = 0;
      p[fi] = f.roll - (p[J.pelvis] + thighX + knee);
      p[fi + 2] = -side;
    }
  }

  // --- airborne --------------------------------------------------------------------------------
  air(p, a) {
    const up = clamp((a.vy || 0) / 6, -1, 1);
    const rise = Math.max(0, up), fall = Math.max(0, -up);
    const t = this.time;
    const flail = Math.sin(t * 9) * 0.18 * fall;
    setJ(p, 'pelvis', 0.08, 0, 0);
    setJ(p, 'spine', 0.12 + 0.1 * rise - 0.08 * fall, 0, 0);
    setJ(p, 'chest', 0.05, 0, 0);
    setJ(p, 'head', -0.12 - 0.15 * fall, 0, 0);
    setJ(p, 'thighL', -0.95 * rise - 0.45 * fall - 0.3, 0, 0.06);
    setJ(p, 'shinL', 1.35 * rise + 0.5 * fall + 0.3, 0, 0);
    setJ(p, 'thighR', -0.15 * rise - 0.15 * fall + 0.1, 0, -0.06);
    setJ(p, 'shinR', 0.8 * rise + 0.35 * fall + 0.3, 0, 0);
    setJ(p, 'footL', 0.35, 0, 0); setJ(p, 'footR', 0.45, 0, 0);
    setJ(p, 'armL', -0.5 * rise + 0.2 * fall + flail, 0, 0.55 + 0.5 * fall);
    setJ(p, 'armR', 0.45 * rise - 0.1 * fall - flail, 0, -0.6 - 0.5 * fall);
    setJ(p, 'foreL', -0.7, 0, 0); setJ(p, 'foreR', -0.5, 0, 0);
    setJ(p, 'clavL', 0, 0, 0.08); setJ(p, 'clavR', 0, 0, -0.08);
    p[OFF + 1] = 0.02;
  }

  // --- dodge roll ----------------------------------------------------------------------------
  roll(p, a) {
    const r = clamp(a.roll?.t ?? 0);
    const tuck = smooth(r / 0.16) * (1 - smooth((r - 0.8) / 0.2));
    const ang = TAU * smooth(clamp((r - 0.08) / 0.8));
    setJ(p, 'pelvis', ang + 0.2 * tuck, 0, 0);
    p[OFF + 1] = -0.5 * tuck;
    p[OFF + 2] = 0.05 * tuck;
    setJ(p, 'spine', 0.55 * tuck, 0, 0);
    setJ(p, 'chest', 0.35 * tuck, 0, 0);
    setJ(p, 'neck', 0.3 * tuck, 0, 0);
    setJ(p, 'head', 0.35 * tuck, 0, 0);
    setJ(p, 'thighL', -1.7 * tuck, 0, 0.1); setJ(p, 'thighR', -1.6 * tuck, 0, -0.1);
    setJ(p, 'shinL', 2.2 * tuck, 0, 0); setJ(p, 'shinR', 2.1 * tuck, 0, 0);
    setJ(p, 'footL', 0.4 * tuck, 0, 0); setJ(p, 'footR', 0.4 * tuck, 0, 0);
    setJ(p, 'armL', -1.1 * tuck, 0, 0.3 * tuck); setJ(p, 'armR', -1.1 * tuck, 0, -0.3 * tuck);
    setJ(p, 'foreL', -1.6 * tuck, 0, 0); setJ(p, 'foreR', -1.6 * tuck, 0, 0);
  }

  // --- death ---------------------------------------------------------------------------------
  dead(p, a) {
    const t = a.death?.t ?? 1; // seconds since death
    const k1 = smooth(t / 0.35);
    const k2 = clamp((t - 0.3) / 0.55); const fallK = k2 * k2;
    const bounce = t > 0.85 ? Math.sin(Math.min(1, (t - 0.85) / 0.25) * Math.PI) * 0.06 * Math.exp(-(t - 0.85) * 3) : 0;
    setJ(p, 'pelvis', lerp(0.15 * k1, -1.48, fallK), lerp(0, 0.25, fallK), lerp(0, 0.1, fallK));
    p[OFF + 1] = lerp(-0.25 * k1, -DIM.hipY + 0.17, fallK) + bounce;
    p[OFF + 2] = lerp(0, -0.25, fallK);
    setJ(p, 'spine', lerp(0.3 * k1, -0.05, fallK), 0, 0);
    setJ(p, 'chest', lerp(0.15 * k1, 0, fallK), 0, 0);
    setJ(p, 'neck', lerp(0.2 * k1, -0.1, fallK), 0, 0);
    setJ(p, 'head', lerp(0.3 * k1, 0.1, fallK), lerp(0, 0.7, fallK), 0);
    setJ(p, 'thighL', lerp(-0.7 * k1, -0.35, fallK), 0, lerp(0.05, 0.25, fallK));
    setJ(p, 'thighR', lerp(-0.6 * k1, -0.1, fallK), 0, lerp(-0.05, -0.15, fallK));
    setJ(p, 'shinL', lerp(1.3 * k1, 0.9, fallK), 0, 0); setJ(p, 'shinR', lerp(1.2 * k1, 0.25, fallK), 0, 0);
    setJ(p, 'footL', lerp(-0.5 * k1, 0.4, fallK), 0, 0); setJ(p, 'footR', lerp(-0.5 * k1, 0.6, fallK), 0, 0);
    setJ(p, 'armL', lerp(0.1, -0.4, fallK), 0, lerp(0.3 * k1, 1.3, fallK));
    setJ(p, 'armR', lerp(0.1, 0.2, fallK), 0, lerp(-0.3 * k1, -1.0, fallK));
    setJ(p, 'foreL', lerp(-0.3, -0.9, fallK), 0, 0); setJ(p, 'foreR', lerp(-0.3, -0.2, fallK), 0, 0);
  }

  // --- seated on the scooter ---------------------------------------------------------------
  seated(p, a) {
    const s = clamp(a.seat?.steer || 0, -1, 1);
    const boost = clamp(a.seat?.boost || 0);
    const t = this.time;
    const idle = 0.01 * Math.sin(t * 1.7);
    p[OFF + 1] = -DIM.hipY + 0.06;
    setJ(p, 'pelvis', 0.05, 0, 0);
    setJ(p, 'spine', 0.18 + 0.22 * boost + idle, 0.08 * s, -0.06 * s);
    setJ(p, 'chest', 0.08 + 0.1 * boost, 0.12 * s, 0);
    setJ(p, 'neck', -0.12 - 0.15 * boost, 0.1 * s, 0);
    setJ(p, 'head', -0.12 - 0.12 * boost, 0.22 * s, 0.05 * s);
    setJ(p, 'thighL', -1.4, 0.08, 0.17); setJ(p, 'thighR', -1.4, -0.08, -0.17);
    setJ(p, 'shinL', 1.22, 0, -0.08); setJ(p, 'shinR', 1.22, 0, 0.08);
    setJ(p, 'footL', 0.2, 0.1, 0); setJ(p, 'footR', 0.2, -0.1, 0);
    setJ(p, 'clavL', 0, 0, 0); setJ(p, 'clavR', 0, 0, 0);
    setJ(p, 'armL', -1.05 + 0.22 * s - 0.15 * boost, 0, 0.32);
    setJ(p, 'armR', -1.05 - 0.22 * s - 0.15 * boost, 0, -0.32);
    setJ(p, 'foreL', -0.5 + 0.1 * s, 0, -0.2); setJ(p, 'foreR', -0.5 - 0.1 * s, 0, 0.2);
    setJ(p, 'handL', 0.25, 0, -0.2); setJ(p, 'handR', 0.25, 0, 0.2);
  }

  // --- secondary motion --------------------------------------------------------------------
  secondary(dt, a, P) {
    const { rig, springs } = this;
    const sp = a.speed || 0;
    const moving = smooth(sp / 0.7);
    const wrap = (x) => Math.atan2(Math.sin(x), Math.cos(x));
    const tilt = wrap(P[J.pelvis]);
    const bob = Math.sin(TAU * 2 * this.phase) * moving;
    const acc = this.accLocal;
    const wind = a.wind || { x: 0, z: 0 };
    // bag: heavy, lags behind
    rig.bag.rotation.x = springs.bagX.step(-tilt * 0.8 + acc.z * 0.012 + bob * 0.1, dt, 0.9);
    rig.bag.rotation.z = springs.bagZ.step(-wrap(P[J.pelvis + 2]) * 0.8 - acc.x * 0.01 + 0.04, dt, 0.7);
    // lantern: pendulum hangs vertical (counter pelvis tilt), swings with acceleration
    rig.lantern.pivot.rotation.x = springs.lanX.step(-tilt + acc.z * 0.03 + bob * 0.18, dt, 1.3);
    rig.lantern.pivot.rotation.z = springs.lanZ.step(-wrap(P[J.pelvis + 2]) - acc.x * 0.025 + 0.12 * Math.sin(this.time * 6.2) * moving, dt, 1.1);
    // scarf: streams back with speed, flutters
    const flutter = Math.sin(this.time * 17) * 0.1 + Math.sin(this.time * 23.3) * 0.06;
    const vEff = clamp(sp / 7, 0, 1.4);
    const wl = clamp(Math.hypot(wind.x || 0, wind.z || 0), 0, 1.3);
    const neckTilt = P[J.spine] + P[J.chest] + P[J.neck] + tilt;
    rig.scarf[0].rotation.x = springs.sc1.step(0.25 + 0.9 * vEff - neckTilt * 0.8 + flutter * (vEff + wl * 0.5) + acc.z * 0.01, dt, 1.5);
    rig.scarf[0].rotation.z = springs.sc1z.step(0.1 + flutter * 0.4 * (vEff + wl) - acc.x * 0.01, dt, 0.8);
    rig.scarf[1].rotation.x = springs.sc2.step(0.15 + 0.4 * vEff + flutter * 1.5 * (vEff + wl * 0.4), dt, 1.2);
  }

  blinkEyes(dt, a) {
    this.nextBlink -= dt;
    if (this.nextBlink <= 0) { this.blink = 0.13; this.nextBlink = 1.8 + Math.random() * 3.5; }
    let open = 1;
    if (this.blink > 0) { this.blink -= dt; open = 0.12; }
    if (a.group === 'dead') open = 0.08;
    if (a.hit && a.hit.t < 0.5) open = 0.25;
    for (const e of this.rig.eyes) e.scale.y = 1.25 * open;
  }
}
