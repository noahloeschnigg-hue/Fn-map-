// Procedural animation: writes per-part instance matrices (and eyes) for each enemy into the type batches.
import * as THREE from 'three';

const ROOT = new THREE.Matrix4(), L = new THREE.Matrix4(), W = new THREE.Matrix4(), E = new THREE.Matrix4();
const _v = new THREE.Vector3(), _s = new THREE.Vector3(), _q = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, 'YXZ');
const _c = new THREE.Color();
const partWorld = {};
function pw(key) { return partWorld[key] || (partWorld[key] = new THREE.Matrix4()); }

let TB = null, EYES = null, DIS = 0, HIT = 0, FIRST = null;
function part(key, x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx, color = null) {
  const b = TB.parts[key]; if (!b) return;
  _e.set(rx, ry, rz, 'YXZ');
  L.compose(_v.set(x, y, z), _q.setFromEuler(_e), _s.set(sx, sy, sz));
  W.multiplyMatrices(ROOT, L);
  b.push(W, DIS, HIT, color);
  if (!FIRST[key]) { FIRST[key] = true; pw(key).copy(W); }
}
function eyes(e, def, model, glow = 1) {
  if (DIS > 0.55 || glow <= 0.01) return;
  const [r, g, b] = def.eye;
  const k = glow * (1 - DIS * 1.6);
  for (const ey of model.eyes) {
    const base = FIRST[ey.part] ? partWorld[ey.part] : ROOT;
    const blink = e.blink > 0 ? 0.15 : 1;
    const es = ey.size * 1.35;
    E.compose(_v.set(ey.pos[0], ey.pos[1], ey.pos[2]), _q.identity(), _s.set(es, es * blink, es));
    W.multiplyMatrices(base, E);
    EYES.push(W, r * k, g * k, b * k);
  }
}
function root(e, yOff = 0, pitch = 0, roll = 0) {
  _e.set(pitch, e.yaw, roll, 'YXZ');
  ROOT.compose(_v.set(e.position.x, e.position.y + yOff, e.position.z), _q.setFromEuler(_e), _s.setScalar(e.scale));
}

// ------------------------------------------------------------------ per type
function kriecher(e, model) {
  const st = e.stride, g = e.gait;
  const wind = e.windup, lunge = e.state === 'attack' && e.attackPhase === 1 ? 1 : 0;
  root(e, Math.abs(Math.sin(g * 2)) * 0.04 * st + wind * 0.08, -wind * 0.35 + lunge * 0.25 + e.tilt, e.roll);
  part('body', 0, 0, 0, 0, 0, 0, 1, 1 + Math.sin(e.animT * 7) * 0.03 * (1 - st), 1);
  for (let i = 0; i < model.hips.length; i++) {
    const h = model.hips[i], ph = g + h.phase;
    const swing = Math.sin(ph) * 0.5 * st, lift = Math.max(0, Math.cos(ph)) * 0.45 * st;
    const splay = h.z > 0.1 ? -0.55 : h.z < -0.1 ? 0.55 : 0;
    const yaw = h.side > 0 ? splay + swing : Math.PI - splay - swing;
    const curl = e.state === 'dying' || e.state === 'stagger' ? 0.6 : 0;
    part('leg', h.x, h.y, h.z, 0, yaw, lift + curl + wind * (h.z > 0.1 ? 0.6 : 0));
  }
}

function waechter(e, model) {
  const st = e.stride, g = e.gait;
  const wind = e.windup, slam = e.state === 'attack' && e.attackPhase >= 1 ? 1 : 0;
  root(e, Math.abs(Math.sin(g)) * 0.06 * st, wind * -0.12 + slam * 0.18 + e.tilt, Math.sin(g) * 0.05 * st + e.roll);
  const br = 1 + Math.sin(e.animT * 1.8) * 0.02;
  part('body', 0, 0, 0, 0, 0, 0, br, 1, br);
  const swing = Math.sin(g) * 0.35 * st;
  const raise = -2.7 * wind + slam * (0.4 - 2.7 * Math.max(0, 1 - e.attackT * 8));
  part('arm', 0.82, 1.95, 0.05, swing + raise, 0, 0.12);
  const shieldUp = e.shield > 0;
  part('arm', -0.82, 1.95, 0.05, shieldUp ? -0.9 + raise * 0.3 : -swing + raise, 0, -0.12);
  if (shieldUp) {
    const sx = 0.25, sy = 1.35 + Math.sin(e.animT * 2) * 0.03, sz = 0.95;
    const pulse = 0.5 + 0.5 * Math.sin(e.animT * 4);
    const frac = e.shield / e.shieldMax;
    part('shield', sx, sy, sz, -0.08 + raise * 0.04, 0.12, 0);
    const k = (0.6 + pulse * 0.25 + e.shieldFlash * 3) * (0.35 + 0.65 * frac) * (1 - DIS);
    part('shieldGlow', sx, sy, sz + 0.02, -0.08 + raise * 0.04, 0.12, 0, 1, 1, 1, _c.setRGB(0.05 * k, 0.07 * k, 0.32 * k));
  }
}

function spucker(e, model) {
  const st = e.stride, g = e.gait, wind = e.windup;
  const recoil = e.state === 'attack' && e.attackPhase === 1 ? Math.max(0, 1 - e.attackT * 4) : 0;
  root(e, Math.sin(g * 2) * 0.05 * st + Math.sin(e.animT * 2.2) * 0.03, e.tilt + recoil * -0.15, e.roll + Math.sin(e.animT * 1.3) * 0.04);
  const sw = 1 + wind * 0.18 + Math.sin(e.animT * 3) * 0.03;
  part('body', 0, 0, 0, 0, 0, 0, sw, 1 + wind * 0.1, sw);
  part('neck', 0, 1.15, 0.35, -0.15 - wind * 0.55 + recoil * 0.7 + e.aimPitch, 0, 0);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + Math.PI / 6, ph = g + i * 2.1;
    const yaw = a;
    const lift = Math.max(0, Math.sin(ph)) * 0.4 * st + Math.sin(e.animT * 2 + i) * 0.08;
    part('tentacle', Math.cos(a) * 0.22, 0.62, -Math.sin(a) * 0.22, 0, yaw, lift);
  }
  const k = (0.55 + wind * 3.5 + recoil * 2) * (1 - DIS);
  const gs = 0.8 + wind * 0.6;
  part('glow', 0, 1.0, 0.18, 0, 0, 0, gs, gs, gs, _c.setRGB(0.7 * k, 0.2 * k, 1.3 * k));
}

function flatterer(e, model) {
  const flap = e.flapPhase, dive = e.state === 'attack' && e.attackPhase === 1;
  const fa = dive ? -0.15 + Math.sin(flap * 0.5) * 0.08 : Math.sin(flap) * 0.85;
  root(e, Math.sin(flap) * -0.08, e.tilt, e.roll);
  part('body', 0, 0, 0, Math.sin(flap) * 0.05);
  const fold = dive ? 0.9 : e.windup * 0.4;
  part('wing', 0.12, 0.04, 0.05, 0, fold, fa);
  part('wing', -0.12, 0.04, 0.05, 0, -fold, -fa, -1, 1, 1);
}

function lampenfresser(e, model) {
  const st = e.stride, g = e.gait, eat = e.eatPose, wind = e.windup;
  root(e, Math.abs(Math.sin(g)) * 0.07 * st, e.tilt + 0.05 - eat * 0.12, e.roll + Math.sin(g) * 0.04 * st);
  part('body', 0, 0, 0);
  const look = e.headLook ?? 0;
  part('head', 0, 2.08, 0.25, -eat * 0.9 + Math.sin(e.animT * 1.7) * 0.06 - wind * 0.4 + look, Math.sin(e.animT * 0.9) * 0.2 * (1 - eat), 0);
  const swing = Math.sin(g) * 0.5 * st;
  const reach = -2.5 * eat, claw = wind * -1.6 + (e.state === 'attack' && e.attackPhase === 1 ? 1.2 : 0);
  part('arm', 0.36, 1.95, 0.05, swing + reach + claw, 0, 0.18 + Math.sin(e.animT * 1.1) * 0.05);
  part('arm', -0.36, 1.95, 0.05, -swing + reach + claw * 0.7, 0, -0.18 - Math.sin(e.animT * 1.3) * 0.05);
  const belly = (0.35 + e.eaten * 0.45 + eat * 0.8) * (1 - DIS);
  const fl = 0.85 + Math.sin(e.animT * 13) * 0.08 + Math.sin(e.animT * 7.3) * 0.07;
  part('glow', 0, 1.6, 0.28, 0, 0, 0, 1 + e.eaten * 0.15, 1.2, 1, _c.setRGB(2.2 * belly * fl, 1.1 * belly * fl, 0.3 * belly * fl));
  const maw = (0.2 + eat * 2.5) * (1 - DIS);
  part('glow', 0, 2.38 - eat * 0.05, 0.68 - eat * 0.25, 0, 0, 0, 0.6, 0.6, 0.6, _c.setRGB(2.5 * maw, 1.3 * maw, 0.35 * maw));
}

function nachtkoenig(e, model) {
  const t = e.animT, hover = 0.6 + Math.sin(t * 1.3) * 0.25;
  root(e, hover, e.tilt, e.roll);
  const pose = e.bossPose || {};
  part('body', 0, 0, 0, 0, 0, 0, 1 + Math.sin(t * 2) * 0.015, 1, 1 + Math.sin(t * 2) * 0.015);
  const hx = (pose.headPitch ?? 0) + Math.sin(t * 0.8) * 0.05;
  part('head', 0, 4.0, 0.12, hx, Math.sin(t * 0.6) * 0.12, 0);
  const cr = (0.9 + Math.max(-0.5, pose.crown ?? 0) * 0.45 + Math.sin(t * 5) * 0.1) * (1 - DIS);
  const rage = e.phase >= 3 ? 1 : 0;
  part('crown', 0, 4.0, 0.12, hx, Math.sin(t * 0.6) * 0.12, 0, 1, 1, 1, _c.setRGB(1.5 * cr, (0.32 - rage * 0.15) * cr, (0.12 + rage * 0.1) * cr));
  const la = pose.armL ?? [Math.sin(t * 1.1) * 0.1, 0, 0.25], ra = pose.armR ?? [Math.sin(t * 1.2) * 0.1, 0, -0.25];
  part('arm', 1.08, 3.55, 0, ra[0], ra[1], -ra[2] + 0.12);
  part('arm', -1.08, 3.55, 0, la[0], la[1], -la[2] - 0.12);
  const spin = t * (0.8 + e.phase * 0.35) + (pose.shardSpin ?? 0);
  const R = (pose.shardRadius ?? 2.3);
  for (let i = 0; i < 6; i++) {
    const a = spin + (i / 6) * Math.PI * 2, y = 2.6 + Math.sin(t * 1.7 + i) * 0.5 + (pose.shardLift ?? 0);
    const x = Math.cos(a) * R, z = Math.sin(a) * R;
    part('shard', x, y, z, Math.sin(t + i) * 0.3, -a, 0.2);
    const k = (1.1 + Math.max(0, pose.crown ?? 0) * 0.5) * (1 - DIS);
    part('shardGlow', x, y, z, Math.sin(t + i) * 0.3, -a, 0.2, 1.05, 1.05, 1.05, _c.setRGB(1.2 * k, 0.22 * k, 0.1 * k));
  }
}

const POSERS = { kriecher, waechter, spucker, flatterer, lampenfresser, nachtkoenig };

/** Write one enemy into its type batch + the shared eye batch. */
export function poseEnemy(e, typeBatch, eyeBatch) {
  TB = typeBatch; EYES = eyeBatch; DIS = e.dissolve; HIT = e.hit; FIRST = {};
  POSERS[e.type](e, typeBatch.model);
  const glow = e.eyeGlow * (e.state === 'stagger' ? 0.4 : 1);
  eyes(e, e.def, typeBatch.model, glow);
}
