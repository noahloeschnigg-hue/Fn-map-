// Schatten AI: enemy records, shared steering (flow field / paths / separation / light avoidance) and
// per-type state machines. States: rise, idle, wander, chase, attack, flee, stagger, dying (+ type-specific:
// seek / eat for the Lampenfresser, circle for the Flatterer, strafe for the Spucker).
import * as THREE from 'three';
import { TYPES } from './types.js';

const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _dir = { x: 0, z: 0 }, _col = {};
let _id = 1;
const TAU = Math.PI * 2;
const rnd = (a, b) => a + Math.random() * (b - a);
const angDiff = (a, b) => { let d = (b - a) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return d; };

/** Create an enemy record (pooled by the manager). */
export function createEnemy(type, pos, mods, mgr) {
  const def = TYPES[type];
  const scale = 1 + (Math.random() * 2 - 1) * (def.sizeVar || 0);
  const hp = Math.round(def.hp * mods.hp * (0.85 + scale * 0.15));
  const e = {
    id: _id++, type, def, name: def.name, isEnemy: true, isBoss: !!def.boss, team: 'enemy', faction: 'schatten',
    resist: { light: def.boss ? 1.0 : 1.35, physical: type === 'waechter' ? 0.8 : 1 }, rammable: !def.flying, knockbackScale: 1 / Math.sqrt(def.mass),
    alive: true, dead: false, removed: false,
    hp, maxHp: hp, shield: def.shield ? Math.round(def.shield * mods.hp) : 0, shieldMax: def.shield ? Math.round(def.shield * mods.hp) : 0,
    damageMul: mods.dmg, speedMul: mods.speed ?? 1,
    xp: Math.round(def.xp * mods.reward), money: Math.round(def.money * mods.reward),
    position: new THREE.Vector3(pos.x, pos.y ?? 0, pos.z), velocity: new THREE.Vector3(), yaw: Math.random() * TAU,
    radius: def.radius * scale, height: def.height * scale, scale,
    state: 'rise', stateT: 0, animT: Math.random() * 10, gait: Math.random() * TAU, stride: 0, tilt: 0, roll: 0,
    dissolve: 1, hit: 0, eyeGlow: 0, blink: 0, blinkT: rnd(2, 6), windup: 0, attackPhase: 0, attackT: 0,
    attackCd: rnd(0.5, 1.5), fear: 0, fearT: 0, fearDir: { x: 0, z: 0 }, staggerAcc: 0, shieldFlash: 0,
    lightT: Math.random() * 0.4, lanternRepel: { x: 0, z: 0 }, lanternLight: 0,
    path: null, pathIndex: 0, pathTarget: null, pathAge: 0, _pathPending: false,
    wanderTarget: null, stuckT: 0, trailAcc: 0, aimPitch: 0,
    // type extras
    flapPhase: Math.random() * TAU, altitude: def.flying ? rnd(...def.altitude) : 0, orbitAngle: Math.random() * TAU, orbitDir: Math.random() < 0.5 ? 1 : -1,
    diveTarget: null, eaten: 0, eatPose: 0, lantern: null, eatT: 0, provokedT: 0, strafeDir: Math.random() < 0.5 ? 1 : -1,
    lastDamageTime: -1, lastHp: hp, spawnTime: mgr.time, riseTime: def.boss ? 3.2 : rnd(1.1, 1.6),
    killedBy: null,
  };
  e.damage = (amount, info) => mgr.damageEnemy(e, amount, info);
  // hooks used by the combat system (see docs/systems/combat.md)
  e.onHit = (info) => mgr.onCombatHit(e, info);
  e.onDeath = (payload) => mgr.onCombatDeath(e, payload);
  e.applyKnockback = (kb) => mgr.knockback(e, kb);
  e.takeDamage = e.damage; e.applyDamage = e.damage; e.hurt = e.damage;
  e.getPosition = () => e.position;
  return e;
}

// ------------------------------------------------------------------ shared steering
/** Navigation direction toward (tx, tz). Uses LOS → flow field (if chasing the player) → A* path → direct. */
function navDir(e, tx, tz, ctx, usePlayerFlow, out) {
  const dx = tx - e.position.x, dz = tz - e.position.z, d = Math.hypot(dx, dz) || 1;
  const nav = ctx.nav;
  if (!nav || d < 3 || (d < 14 && nav.lineOfSight(e.position.x, e.position.z, tx, tz))) { out.x = dx / d; out.z = dz / d; return d; }
  if (usePlayerFlow && ctx.flow?.direction(e.position.x, e.position.z, out)) return d;
  // path following
  const pt = e.pathTarget;
  if (!e.path || !pt || Math.hypot(pt.x - tx, pt.z - tz) > 6 || e.pathAge > 5) {
    e.pathAge = 0; ctx.paths.request(e, { x: tx, z: tz });
  }
  if (e.path && e.pathIndex < e.path.length) {
    let p = e.path[e.pathIndex];
    while (p && Math.hypot(p.x - e.position.x, p.z - e.position.z) < 1.4 && e.pathIndex < e.path.length - 1) p = e.path[++e.pathIndex];
    if (p) { const px = p.x - e.position.x, pz = p.z - e.position.z, L = Math.hypot(px, pz) || 1; out.x = px / L; out.z = pz / L; return d; }
  }
  out.x = dx / d; out.z = dz / d; return d;
}

/** Accelerate toward a desired direction × speed with separation + lantern avoidance, integrate and collide. */
function move(e, dirX, dirZ, speed, dt, ctx, opts = {}) {
  const def = e.def;
  let ux = dirX * speed, uz = dirZ * speed;
  // separation
  const sepR = def.separation * e.scale + 0.4;
  let sx = 0, sz = 0;
  ctx.hash.each(e.position.x, e.position.z, sepR, (o) => {
    if (o === e || !o.alive || o.def.flying !== def.flying) return;
    const ox = e.position.x - o.position.x, oz = e.position.z - o.position.z, dd = Math.hypot(ox, oz);
    const R = sepR + o.def.separation * o.scale * 0.5;
    if (dd > 0.0001 && dd < R) { const k = (1 - dd / R) * (o.def.mass / def.mass > 2 ? 2 : 1); sx += (ox / dd) * k; sz += (oz / dd) * k; }
  });
  ux += sx * speed * 0.9; uz += sz * speed * 0.9;
  // lantern light avoidance (all but Lampenfresser / flyers)
  if (!opts.ignoreLight) { ux += e.lanternRepel.x * speed; uz += e.lanternRepel.z * speed; }
  // keep a little personal space around the player (unless lunging)
  if (!opts.touchPlayer && ctx.playerPos && !def.flying) {
    const px = e.position.x - ctx.playerPos.x, pz = e.position.z - ctx.playerPos.z, pd = Math.hypot(px, pz), R = e.radius + 0.55;
    if (pd < R && pd > 0.001) { ux += (px / pd) * speed * 1.5; uz += (pz / pd) * speed * 1.5; }
  }
  const a = def.accel * dt;
  const vx = e.velocity.x, vz = e.velocity.z;
  const ddx = ux - vx, ddz = uz - vz, dl = Math.hypot(ddx, ddz);
  if (dl > a) { e.velocity.x += (ddx / dl) * a; e.velocity.z += (ddz / dl) * a; } else { e.velocity.x = ux; e.velocity.z = uz; }
  integrate(e, dt, ctx);
}

function integrate(e, dt, ctx) {
  const ox = e.position.x, oz = e.position.z;
  e.position.x += e.velocity.x * dt; e.position.z += e.velocity.z * dt;
  if (!e.def.flying) {
    const w = ctx.world;
    if (w?.resolveCollision) {
      _col.hit = false;
      try { w.resolveCollision(e.position, e.radius * 0.8, _col, { height: e.height }); } catch { /* ignore */ }
      if (_col.hit && _col.normal) { // slide: remove the velocity component into the wall
        const vn = e.velocity.x * _col.normal.x + e.velocity.z * _col.normal.z;
        if (vn < 0) { e.velocity.x -= vn * _col.normal.x; e.velocity.z -= vn * _col.normal.z; }
      }
    }
    if (ctx.nav && !ctx.nav.isWalkable(e.position.x, e.position.z) && ctx.nav.isWalkable(ox, oz) && e.state !== 'stagger') {
      // don't walk into water / blocked cells
      if (ctx.world?.isWater?.(e.position.x, e.position.z)) { e.position.x = ox; e.position.z = oz; e.velocity.multiplyScalar(0.3); }
    }
    e.position.y = ctx.groundAt(e.position.x, e.position.z);
  } else {
    const b = ctx.world?.bounds;
    if (b) { e.position.x = Math.min(b.maxX - 2, Math.max(b.minX + 2, e.position.x)); e.position.z = Math.min(b.maxZ - 2, Math.max(b.minZ + 2, e.position.z)); }
  }
  const moved = Math.hypot(e.position.x - ox, e.position.z - oz) / Math.max(dt, 1e-4);
  e.moveSpeed = moved;
}

function faceToward(e, x, z, dt, rate = e.def.turn) {
  const want = Math.atan2(x - e.position.x, z - e.position.z);
  const d = angDiff(e.yaw, want);
  const step = rate * dt;
  e.yaw += Math.abs(d) < step ? d : Math.sign(d) * step;
  return Math.abs(d);
}
function faceVelocity(e, dt) {
  const sp = Math.hypot(e.velocity.x, e.velocity.z);
  if (sp > 0.4) faceToward(e, e.position.x + e.velocity.x, e.position.z + e.velocity.z, dt);
}

function setState(e, s) { if (e.state !== s) { e.state = s; e.stateT = 0; e.attackPhase = 0; e.attackT = 0; } }

/** Strong light (beam / flare / headlight) → flee; lantern light → steering repulsion. Sampled every ~0.3 s. */
function senseLight(e, dt, ctx) {
  e.lightT -= dt;
  if (e.lightT > 0) return;
  e.lightT = 0.25 + Math.random() * 0.15;
  const L = ctx.light.sample(e.position, e);
  e.fear = L.level;
  if (L.level > e.def.fear && e.state !== 'rise' && e.state !== 'dying' && !e.isBoss) {
    if (e.state !== 'flee') {
      ctx.mgr.emitSfx('shadow_hiss', e.position, 0.6);
      if (e.state !== 'stagger') e.staggerAcc += e.def.staggerThreshold * 0.35;
    }
    setState(e, 'flee');
    e.fearT = 1.1 + Math.random() * 0.8;
    const dl = Math.hypot(L.dx, L.dz) || 1;
    e.fearDir.x = L.dx / dl; e.fearDir.z = L.dz / dl;
  }
  // lantern repulsion (cheap: environment.lanternsNear every sample)
  e.lanternRepel.x = 0; e.lanternRepel.z = 0; e.lanternLight = 0;
  if (e.def.fearLantern < 50 && ctx.env?.lanternsNear && ctx.lanternsActive) {
    const near = ctx.env.lanternsNear(e.position, 7);
    for (const l of near) {
      const dx = e.position.x - l.position.x, dz = e.position.z - l.position.z, d = Math.hypot(dx, dz) || 0.5;
      const k = Math.max(0, 1 - d / 7) * (l.intensity ?? 1);
      e.lanternLight += k;
      e.lanternRepel.x += (dx / d) * k; e.lanternRepel.z += (dz / d) * k;
    }
    const s = Math.min(1, e.lanternLight / e.def.fearLantern) * 0.9;
    const rl = Math.hypot(e.lanternRepel.x, e.lanternRepel.z) || 1;
    e.lanternRepel.x = (e.lanternRepel.x / rl) * s; e.lanternRepel.z = (e.lanternRepel.z / rl) * s;
  }
}

// ------------------------------------------------------------------ generic per-frame update
export function updateEnemy(e, dt, ctx) {
  e.animT += dt; e.stateT += dt;
  e.hit = Math.max(0, e.hit - dt * 5);
  e.shieldFlash = Math.max(0, e.shieldFlash - dt * 4);
  e.attackCd -= dt; e.pathAge += dt; e.provokedT -= dt;
  e.blinkT -= dt; if (e.blinkT < 0) { e.blink = 0.12; e.blinkT = rnd(2.5, 7); } e.blink = Math.max(0, e.blink - dt);

  if (e.state === 'rise') return rise(e, dt, ctx);
  if (e.state === 'dying') return dying(e, dt, ctx);
  e.eyeGlow += (1 - e.eyeGlow) * Math.min(1, dt * 3);

  // combat status effects (set by the combat system: e.status = {stunned, scared, burning}, e.inLight)
  const st = e.status;
  if (st) {
    if (st.burning > 0 && Math.random() < dt * 18 * ctx.fx.density) {
      ctx.fx.mote(e.position.x + rnd(-0.3, 0.3) * e.scale, e.position.y + e.height * rnd(0.2, 0.9), e.position.z + rnd(-0.3, 0.3) * e.scale, rnd(-0.3, 0.3), rnd(1, 2.5), rnd(-0.3, 0.3), rnd(0.07, 0.13), rnd(0.4, 0.8), [2.6, 1.0, 0.25], 1, 1);
      ctx.fx.wisp(e.position.x, e.position.y + e.height * 0.8, e.position.z, 0, 1.4, 0, 0.5 * e.scale, 0.9, 0.5, 0.04);
    }
    if ((e.inLight ?? 0) > 0.2) e.hit = Math.max(e.hit, 0.18 + Math.sin(e.animT * 40) * 0.08);
  }
  if (e.def.flying) e.rammable = e.position.y - ctx.groundAt(e.position.x, e.position.z) < 2;
  if (e.isBoss) return; // boss logic lives in boss.js
  if (st && st.stunned > 0 && e.state !== 'stagger') {
    if (e.state === 'eat') stopEating(e, ctx, false);
    if (e.tele) { e.tele.dead = true; e.tele = null; }
    setState(e, 'stagger');
  }
  if (st && st.scared > 0 && e.state !== 'stagger' && e.state !== 'flee' && e.scaredFrom) {
    const dx = e.position.x - e.scaredFrom.x, dz = e.position.z - e.scaredFrom.z, d = Math.hypot(dx, dz) || 1;
    if (e.tele) { e.tele.dead = true; e.tele = null; }
    if (e.state === 'eat') stopEating(e, ctx, false);
    setState(e, 'flee'); e.fearT = Math.max(0.6, st.scared); e.fearDir.x = dx / d; e.fearDir.z = dz / d;
    ctx.mgr.emitSfx('shadow_hiss', e.position, 0.6);
  }
  senseLight(e, dt, ctx);

  if (e.state === 'stagger') {
    e.velocity.multiplyScalar(Math.exp(-dt * 5));
    integrate(e, dt, ctx);
    e.tilt = -0.25 * Math.max(0, 1 - e.stateT / e.def.staggerTime);
    e.windup = 0;
    if (e.def.flying) e.position.y += (ctx.groundAt(e.position.x, e.position.z) + e.altitude - e.position.y) * Math.min(1, dt * 2);
    if (e.stateT > e.def.staggerTime && !(e.status?.stunned > 0)) setState(e, 'chase');
    animateGait(e, dt);
    return;
  }
  if (e.state === 'flee') {
    e.fearT -= dt;
    const sp = e.def.speed * 1.15 * e.speedMul;
    if (e.def.flying) {
      e.velocity.x += (e.fearDir.x * sp - e.velocity.x) * Math.min(1, dt * 3);
      e.velocity.z += (e.fearDir.z * sp - e.velocity.z) * Math.min(1, dt * 3);
      const gy = ctx.groundAt(e.position.x, e.position.z) + e.def.altitude[1] + 3;
      e.position.y += (gy - e.position.y) * Math.min(1, dt * 2);
      integrate(e, dt, ctx);
      bankFlyer(e, dt);
    } else move(e, e.fearDir.x, e.fearDir.z, sp, dt, ctx, { ignoreLight: true });
    faceVelocity(e, dt);
    e.windup = Math.max(0, e.windup - dt * 4);
    // sizzle
    if (Math.random() < dt * 14) ctx.fx.wisp(e.position.x + rnd(-0.3, 0.3), e.position.y + e.height * rnd(0.3, 0.9), e.position.z + rnd(-0.3, 0.3), 0, 1.5, 0, 0.5, 0.8, 0.5);
    if (e.fearT <= 0) setState(e, 'chase');
    animateGait(e, dt);
    return;
  }
  BEHAVIOURS[e.type](e, dt, ctx);
  animateGait(e, dt);
}

function animateGait(e, dt) {
  if (e.def.flying) {
    const rate = e.state === 'attack' && e.attackPhase === 1 ? 4 : e.state === 'flee' ? 16 : 10;
    e.flapPhase += dt * rate;
    return;
  }
  const sp = e.moveSpeed ?? 0;
  const target = Math.min(1, sp / Math.max(0.5, e.def.speed * 0.6));
  e.stride += (target - e.stride) * Math.min(1, dt * 8);
  const freq = e.type === 'kriecher' ? 4.2 : e.type === 'waechter' ? 1.2 : e.type === 'spucker' ? 2.2 : 1.8;
  e.gait += dt * (sp * freq / Math.max(0.6, e.scale) + 0.4 * e.stride);
  // lean into turns / acceleration
  e._yawRate = dt > 0 ? angDiff(e._prevYaw ?? e.yaw, e.yaw) / dt : 0; e._prevYaw = e.yaw;
  e.roll += ((-(e._yawRate ?? 0) * 0.04) - e.roll) * Math.min(1, dt * 6);
  e.tilt += (0 - e.tilt) * Math.min(1, dt * 6);
}

function rise(e, dt, ctx) {
  const k = Math.min(1, e.stateT / e.riseTime);
  const ease = 1 - Math.pow(1 - k, 3);
  const g = ctx.groundAt(e.position.x, e.position.z);
  if (e.def.flying) e.position.y = g + (e.altitude * 0.5) * ease - (1 - ease) * 1.2;
  else e.position.y = g - e.height * (1 - ease) * 0.95;
  e.dissolve = 1 - ease;
  e.eyeGlow = Math.min(1, k * 1.6);
  e.windup = 0;
  e.tilt = (1 - ease) * -0.5;
  e.stride = 0;
  if (Math.random() < dt * 30 * ctx.fx.density) {
    const a = Math.random() * TAU, r = e.radius * rnd(0.5, 1.6);
    ctx.fx.wisp(e.position.x + Math.cos(a) * r, g + 0.1, e.position.z + Math.sin(a) * r, Math.cos(a) * 0.3, rnd(1.2, 2.6), Math.sin(a) * 0.3, rnd(0.6, 1.2) * e.scale, rnd(0.8, 1.4), 0.75);
    if (Math.random() < 0.5) ctx.fx.mote(e.position.x + Math.cos(a) * r * 0.6, g + 0.1, e.position.z + Math.sin(a) * r * 0.6, 0, rnd(1.5, 3.5), 0, 0.08, 0.9, ctx.mgr.edgeColor(e), 1.2);
  }
  if (k >= 1) {
    e.dissolve = 0;
    if (e.def.flying) e.position.y = g + e.altitude * 0.5;
    setState(e, e.type === 'lampenfresser' ? 'seek' : e.def.flying ? 'circle' : 'chase');
    ctx.mgr.emitSfx(e.type === 'flatterer' ? 'shadow_screech' : 'shadow_growl', e.position, 0.5);
  }
}

function dying(e, dt, ctx) {
  const dur = e.isBoss ? 3.5 : e.burnDeath ? 1.6 : 0.9;
  const k = Math.max(0, Math.min(1, e.stateT / dur));
  e.dissolve = k;
  e.eyeGlow = Math.max(0, 1 - k * 2.5);
  e.velocity.multiplyScalar(Math.exp(-dt * 4));
  if (e.def.flying) { e.velocity.y = (e.velocity.y ?? 0) - 9 * dt; e.position.y = Math.max(ctx.groundAt(e.position.x, e.position.z), e.position.y + e.velocity.y * dt); }
  e.position.x += e.velocity.x * dt; e.position.z += e.velocity.z * dt;
  e.tilt += (0.6 - e.tilt) * dt * 2;
  e.stride *= Math.exp(-dt * 6);
  if (Math.random() < dt * 40 * ctx.fx.density) {
    const h = e.position.y + Math.random() * e.height;
    ctx.fx.wisp(e.position.x + rnd(-0.4, 0.4) * e.scale, h, e.position.z + rnd(-0.4, 0.4) * e.scale, rnd(-0.5, 0.5), rnd(1, 2.2), rnd(-0.5, 0.5), rnd(0.5, 1) * e.scale, rnd(0.9, 1.6), 0.65);
    ctx.fx.mote(e.position.x, h, e.position.z, rnd(-1, 1), rnd(1, 3), rnd(-1, 1), 0.1, rnd(0.5, 1), e.burnDeath ? [2.5, 1.2, 0.3] : ctx.mgr.edgeColor(e), 1.3);
  }
  if (k >= 1) e.removed = true;
}

// ------------------------------------------------------------------ per type behaviours
function chaseTarget(ctx) { return ctx.playerAlive ? ctx.playerPos : null; }

function wander(e, dt, ctx) {
  if (!e.wanderTarget || e.stateT > 6 || Math.hypot(e.wanderTarget.x - e.position.x, e.wanderTarget.z - e.position.z) < 1.5) {
    const a = Math.random() * TAU, r = rnd(4, 12);
    let x = e.position.x + Math.cos(a) * r, z = e.position.z + Math.sin(a) * r;
    if (ctx.nav && !ctx.nav.isWalkable(x, z)) { x = e.position.x; z = e.position.z; }
    e.wanderTarget = { x, z }; e.stateT = 0;
  }
  const d = navDir(e, e.wanderTarget.x, e.wanderTarget.z, ctx, false, _dir);
  move(e, _dir.x, _dir.z, e.def.wanderSpeed, dt, ctx);
  faceVelocity(e, dt);
  return d;
}

function kriecher(e, dt, ctx) {
  const tgt = chaseTarget(ctx), def = e.def;
  if (!tgt) { setState(e, 'wander'); wander(e, dt, ctx); return; }
  const dx = tgt.x - e.position.x, dz = tgt.z - e.position.z, dist = Math.hypot(dx, dz);
  if (e.state === 'wander' || e.state === 'idle') { if (dist < def.aggroRange) setState(e, 'chase'); else { wander(e, dt, ctx); return; } }
  if (e.state === 'attack') {
    e.attackT += dt;
    if (e.attackPhase === 0) { // wind-up: crouch and rear
      e.windup = Math.min(1, e.attackT / def.attackWindup);
      e.velocity.multiplyScalar(Math.exp(-dt * 10)); integrate(e, dt, ctx);
      faceToward(e, tgt.x, tgt.z, dt, 14);
      if (e.attackT >= def.attackWindup) {
        e.attackPhase = 1; e.attackT = 0; e.hitDone = false;
        const L = dist || 1;
        e.velocity.set((dx / L) * def.lunge, 0, (dz / L) * def.lunge);
        ctx.mgr.emitSfx('shadow_attack', e.position, 0.5);
      }
    } else if (e.attackPhase === 1) { // lunge
      e.windup = 0;
      integrate(e, dt, ctx);
      if (!e.hitDone && dist < def.attackRange * e.scale + 0.3 && Math.abs(tgt.y - e.position.y) < 2) {
        e.hitDone = true; ctx.mgr.hitPlayer(e, def.damage * e.damageMul);
      }
      if (e.attackT > 0.28) { e.attackPhase = 2; e.attackT = 0; }
    } else {
      e.velocity.multiplyScalar(Math.exp(-dt * 8)); integrate(e, dt, ctx);
      if (e.attackT > 0.35) { setState(e, 'chase'); e.attackCd = def.attackCooldown * rnd(0.8, 1.3) / ctx.aggression; }
    }
    return;
  }
  setState(e, 'chase');
  if (dist < def.attackRange + 1.6 && e.attackCd <= 0 && ctx.mgr.claimAttackSlot(e)) { setState(e, 'attack'); return; }
  // swarm: approach on an offset angle so they surround the player
  const ring = dist < 6 ? 1 : 0;
  const off = (e.id % 7 - 3) * 0.32 * ring;
  navDir(e, tgt.x + Math.cos(off + e.id) * ring * 1.6, tgt.z + Math.sin(off + e.id) * ring * 1.6, ctx, true, _dir);
  const sp = def.speed * e.speedMul * (dist < 4 ? 0.7 : 1);
  move(e, _dir.x, _dir.z, sp, dt, ctx);
  faceVelocity(e, dt);
  trail(e, dt, ctx, 6);
}

function waechter(e, dt, ctx) {
  const tgt = chaseTarget(ctx), def = e.def;
  if (!tgt) { setState(e, 'wander'); wander(e, dt, ctx); return; }
  const dx = tgt.x - e.position.x, dz = tgt.z - e.position.z, dist = Math.hypot(dx, dz);
  if (e.state === 'wander' || e.state === 'idle') { if (dist < def.aggroRange) setState(e, 'chase'); else { wander(e, dt, ctx); return; } }
  if (e.state === 'attack') {
    e.attackT += dt;
    if (e.attackPhase === 0) {
      e.windup = Math.min(1, e.attackT / def.attackWindup);
      e.velocity.multiplyScalar(Math.exp(-dt * 8)); integrate(e, dt, ctx);
      faceToward(e, tgt.x, tgt.z, dt, 2.2);
      if (e.tele) { const fx = Math.sin(e.yaw) * 1.9 * e.scale, fz = Math.cos(e.yaw) * 1.9 * e.scale; e.tele.x = e.position.x + fx; e.tele.z = e.position.z + fz; }
      if (e.attackT >= def.attackWindup) {
        e.attackPhase = 1; e.attackT = 0;
        const cx = e.position.x + Math.sin(e.yaw) * 1.9 * e.scale, cz = e.position.z + Math.cos(e.yaw) * 1.9 * e.scale;
        const g = ctx.groundAt(cx, cz);
        ctx.fx.shockwave(cx, g, cz, def.slamRadius * 1.8, 0.55);
        ctx.fx.burst({ x: cx, y: g + 0.2, z: cz }, { count: 26, radius: 1.2, up: 3 });
        ctx.mgr.emit('vfx', { type: 'shockwave', position: new THREE.Vector3(cx, g, cz), radius: def.slamRadius, color: '#7a5cff' });
        ctx.mgr.emit('camera:shake', { strength: 0.35, duration: 0.35, position: new THREE.Vector3(cx, g, cz), radius: 22 });
        ctx.mgr.emitSfx('shadow_slam', { x: cx, y: g, z: cz }, 1);
        if (Math.hypot(tgt.x - cx, tgt.z - cz) < def.slamRadius && Math.abs(tgt.y - g) < 1.8) ctx.mgr.hitPlayer(e, def.damage * e.damageMul, { knock: 6 });
        if (e.tele) { e.tele.dead = true; e.tele = null; }
      }
    } else if (e.attackT > 0.9) { setState(e, 'chase'); e.attackCd = def.attackCooldown * rnd(0.9, 1.2) / ctx.aggression; e.windup = 0; }
    else e.windup = 0;
    return;
  }
  setState(e, 'chase');
  if (dist < def.attackRange + 0.6 && e.attackCd <= 0) {
    setState(e, 'attack');
    const fx = Math.sin(e.yaw) * 1.9 * e.scale, fz = Math.cos(e.yaw) * 1.9 * e.scale;
    e.tele = ctx.fx.telegraph(e.position.x + fx, e.position.y, e.position.z + fz, def.slamRadius, def.attackWindup, '#ff3a1a');
    ctx.mgr.emitSfx('shadow_roar', e.position, 0.8);
    return;
  }
  navDir(e, tgt.x, tgt.z, ctx, true, _dir);
  move(e, _dir.x, _dir.z, def.speed * e.speedMul, dt, ctx);
  faceToward(e, tgt.x, tgt.z, dt); // keeps the shield toward the player
  trail(e, dt, ctx, 4);
}

function spucker(e, dt, ctx) {
  const tgt = chaseTarget(ctx), def = e.def;
  if (!tgt) { setState(e, 'wander'); wander(e, dt, ctx); return; }
  const dx = tgt.x - e.position.x, dz = tgt.z - e.position.z, dist = Math.hypot(dx, dz);
  if (e.state === 'wander' || e.state === 'idle') { if (dist < def.aggroRange) setState(e, 'chase'); else { wander(e, dt, ctx); return; } }
  if (e.state === 'attack') {
    e.attackT += dt;
    faceToward(e, tgt.x, tgt.z, dt, 6);
    e.velocity.multiplyScalar(Math.exp(-dt * 6)); integrate(e, dt, ctx);
    if (e.attackPhase === 0) {
      e.windup = Math.min(1, e.attackT / def.attackWindup);
      if (Math.random() < dt * 25) { // gathering motes
        const a = Math.random() * TAU;
        const mx = e.position.x + Math.sin(e.yaw) * 0.6 * e.scale, my = e.position.y + 1.3 * e.scale, mz = e.position.z + Math.cos(e.yaw) * 0.6 * e.scale;
        ctx.fx.mote(mx + Math.cos(a) * 0.9, my + rnd(-0.5, 0.5), mz + Math.sin(a) * 0.9, -Math.cos(a) * 2.2, 0, -Math.sin(a) * 2.2, 0.09, 0.4, [1.4, 0.4, 2.4], 1, 0);
      }
      if (e.attackT >= def.attackWindup) {
        e.attackPhase = 1; e.attackT = 0; e.windup = 0;
        const mouth = _v.set(e.position.x + Math.sin(e.yaw) * 0.75 * e.scale, e.position.y + 1.32 * e.scale, e.position.z + Math.cos(e.yaw) * 0.75 * e.scale);
        // lead the target a little
        const pv = ctx.playerVel || _v2.set(0, 0, 0);
        const tt = dist / def.projectileSpeed;
        const aim = _v2.set(tgt.x + pv.x * tt * 0.6, tgt.y + 1.1, tgt.z + pv.z * tt * 0.6);
        ctx.mgr.projectiles.fire(mouth, aim, { speed: def.projectileSpeed, damage: def.damage * e.damageMul, owner: e, color: [1.3, 0.35, 2.4], radius: 0.26, homing: 0.9 });
        ctx.mgr.emitSfx('shadow_spit', mouth, 0.8);
      }
    } else if (e.attackT > 0.5) { setState(e, 'chase'); e.attackCd = def.attackCooldown * rnd(0.8, 1.3) / ctx.aggression; }
    return;
  }
  setState(e, 'chase');
  const [near, far] = def.keepAway;
  const los = !ctx.nav || ctx.nav.lineOfSight(e.position.x, e.position.z, tgt.x, tgt.z);
  if (dist < def.attackRange && dist > 3 && los && e.attackCd <= 0) { setState(e, 'attack'); return; }
  let mx, mz, sp = def.speed * e.speedMul;
  if (dist > far || !los) { navDir(e, tgt.x, tgt.z, ctx, true, _dir); mx = _dir.x; mz = _dir.z; }
  else if (dist < near) { mx = -dx / dist; mz = -dz / dist; sp *= 1.1; }
  else { // strafe around the player
    if (Math.random() < dt * 0.3) e.strafeDir *= -1;
    mx = (-dz / dist) * e.strafeDir; mz = (dx / dist) * e.strafeDir; sp *= 0.6;
  }
  move(e, mx, mz, sp, dt, ctx);
  faceToward(e, tgt.x, tgt.z, dt);
  trail(e, dt, ctx, 4);
}

function bankFlyer(e, dt) {
  const want = Math.atan2(e.velocity.x, e.velocity.z);
  const d = angDiff(e.yaw, want);
  e.yaw += d * Math.min(1, dt * e.def.turn);
  e.roll += (-d * 1.2 - e.roll) * Math.min(1, dt * 4);
}

function flatterer(e, dt, ctx) {
  const tgt = chaseTarget(ctx), def = e.def;
  const g = ctx.groundAt(e.position.x, e.position.z);
  if (e.state === 'attack') {
    e.attackT += dt;
    if (e.attackPhase === 0) { // hover + screech, telegraph circle at the target
      e.windup = Math.min(1, e.attackT / def.attackWindup);
      e.velocity.multiplyScalar(Math.exp(-dt * 4)); e.velocity.y = 0;
      e.position.y += 1.2 * dt; integrate(e, dt, ctx);
      if (tgt) { faceToward(e, tgt.x, tgt.z, dt, 8); e.diveTarget = { x: tgt.x, y: tgt.y + 0.9, z: tgt.z }; if (e.tele) { e.tele.x = tgt.x; e.tele.z = tgt.z; e.tele.y = tgt.y; } }
      e.tilt = -0.3 * e.windup;
      if (e.attackT >= def.attackWindup && e.diveTarget) {
        e.attackPhase = 1; e.attackT = 0; e.hitDone = false;
        const d = _v.set(e.diveTarget.x - e.position.x, e.diveTarget.y - e.position.y, e.diveTarget.z - e.position.z);
        e.diveDist = d.length(); d.normalize().multiplyScalar(def.diveSpeed);
        e.velocity.set(d.x, 0, d.z); e.velocity.y = d.y;
        ctx.mgr.emitSfx('shadow_dive', e.position, 0.8);
      }
      return;
    }
    if (e.attackPhase === 1) { // dive
      e.windup = 0;
      e.position.x += e.velocity.x * dt; e.position.z += e.velocity.z * dt; e.position.y += e.velocity.y * dt;
      e.tilt = Math.atan2(-e.velocity.y, Math.hypot(e.velocity.x, e.velocity.z)) * 0.9;
      if (Math.random() < dt * 40) ctx.fx.wisp(e.position.x, e.position.y, e.position.z, 0, 0, 0, 0.6, 0.7, 0.55);
      if (tgt && !e.hitDone && e.position.distanceTo(_v.set(tgt.x, tgt.y + 0.9, tgt.z)) < 1.5) { e.hitDone = true; ctx.mgr.hitPlayer(e, def.damage * e.damageMul); }
      if (e.position.y < g + 0.8 || e.attackT * def.diveSpeed > e.diveDist + 4) {
        e.position.y = Math.max(e.position.y, g + 0.8);
        e.attackPhase = 2; e.attackT = 0;
        if (e.tele) { e.tele.dead = true; e.tele = null; }
        ctx.fx.burst({ x: e.position.x, y: g + 0.3, z: e.position.z }, { count: 8, radius: 0.5, up: 1.5 });
      }
      return;
    }
    // climb back
    e.velocity.y = 0;
    e.position.y += (g + e.altitude - e.position.y) * Math.min(1, dt * 1.6);
    e.velocity.x *= Math.exp(-dt * 1.5); e.velocity.z *= Math.exp(-dt * 1.5);
    integrate(e, dt, ctx); bankFlyer(e, dt);
    e.tilt += (-0.35 - e.tilt) * Math.min(1, dt * 4);
    if (e.attackT > 1.4) { setState(e, 'circle'); e.attackCd = def.attackCooldown * rnd(0.8, 1.4) / ctx.aggression; }
    return;
  }
  // circle above the player (or wander high)
  setState(e, 'circle');
  const cx = tgt ? tgt.x : e.position.x + Math.cos(e.orbitAngle) * 6, cz = tgt ? tgt.z : e.position.z + Math.sin(e.orbitAngle) * 6;
  const dist = Math.hypot(cx - e.position.x, cz - e.position.z);
  const orbitR = 9 + (e.id % 4) * 1.5;
  e.orbitAngle += e.orbitDir * dt * (def.speed / orbitR) * 0.8;
  const tx = cx + Math.cos(e.orbitAngle) * orbitR, tz = cz + Math.sin(e.orbitAngle) * orbitR;
  const dx = tx - e.position.x, dz = tz - e.position.z, L = Math.hypot(dx, dz) || 1;
  const sp = def.speed * e.speedMul * (dist > 30 ? 1.2 : 0.8);
  e.velocity.x += ((dx / L) * sp - e.velocity.x) * Math.min(1, dt * 2);
  e.velocity.z += ((dz / L) * sp - e.velocity.z) * Math.min(1, dt * 2);
  const gy = g + e.altitude + Math.sin(e.animT * 1.3 + e.id) * 0.6;
  e.position.y += (gy - e.position.y) * Math.min(1, dt * 1.5);
  integrate(e, dt, ctx); bankFlyer(e, dt);
  e.tilt += (0 - e.tilt) * Math.min(1, dt * 3);
  if (tgt && dist < 18 && e.attackCd <= 0 && ctx.mgr.claimAttackSlot(e, 'air')) {
    setState(e, 'attack');
    e.tele = ctx.fx.telegraph(tgt.x, tgt.y, tgt.z, 1.6, def.attackWindup + 0.6, '#ff5a2a');
    ctx.mgr.emitSfx('shadow_screech', e.position, 0.9);
  }
  trail(e, dt, ctx, 5);
}

function lampenfresser(e, dt, ctx) {
  const def = e.def, tgt = chaseTarget(ctx);
  const pd = tgt ? Math.hypot(tgt.x - e.position.x, tgt.z - e.position.z) : Infinity;
  e.eatPose += ((e.state === 'eat' ? 1 : 0) - e.eatPose) * Math.min(1, dt * 4);
  // provoked: fight back for a while
  if ((e.provokedT > 0 || pd < 2.2) && tgt && e.state !== 'attack') {
    if (e.state === 'eat') stopEating(e, ctx, false);
    if (pd < def.attackRange + 0.5 && e.attackCd <= 0) { setState(e, 'attack'); return; }
    setState(e, 'chase');
    navDir(e, tgt.x, tgt.z, ctx, true, _dir);
    move(e, _dir.x, _dir.z, def.speed * e.speedMul * 1.1, dt, ctx, { ignoreLight: true });
    faceVelocity(e, dt);
    return;
  }
  if (e.state === 'attack') {
    e.attackT += dt;
    if (tgt) faceToward(e, tgt.x, tgt.z, dt, 8);
    e.velocity.multiplyScalar(Math.exp(-dt * 8)); integrate(e, dt, ctx);
    if (e.attackPhase === 0) {
      e.windup = Math.min(1, e.attackT / def.attackWindup);
      if (e.attackT >= def.attackWindup) {
        e.attackPhase = 1; e.attackT = 0; e.windup = 0;
        ctx.mgr.emitSfx('shadow_claw', e.position, 0.7);
        if (tgt && pd < def.attackRange + 0.6) ctx.mgr.hitPlayer(e, def.damage * e.damageMul, { knock: 3 });
      }
    } else if (e.attackT > 0.5) { setState(e, 'chase'); e.attackCd = def.attackCooldown / ctx.aggression; }
    return;
  }
  if (e.state === 'eat') {
    const l = e.lantern;
    e.velocity.multiplyScalar(Math.exp(-dt * 10)); integrate(e, dt, ctx);
    if (!l || !l.enabled) { stopEating(e, ctx, false); setState(e, 'seek'); return; }
    faceToward(e, l.position.x, l.position.z, dt, 4);
    e.eatT += dt;
    const k = Math.min(1, e.eatT / def.eatTime);
    if (l._vspBaseIntensity === undefined) l._vspBaseIntensity = l.intensity;
    l.setIntensity?.(l._vspBaseIntensity * (1 - k * 0.85) * (0.75 + Math.random() * 0.25));
    // stream of light from the lantern into the maw
    if (Math.random() < dt * 35 * ctx.fx.density) {
      const mx = e.position.x + Math.sin(e.yaw) * 0.45, my = e.position.y + 2.5 * e.scale, mz = e.position.z + Math.cos(e.yaw) * 0.45;
      const sx = l.position.x + rnd(-0.15, 0.15), sy = l.position.y + rnd(-0.15, 0.15), sz = l.position.z + rnd(-0.15, 0.15);
      const life = 0.45;
      ctx.fx.mote(sx, sy, sz, (mx - sx) / life, (my - sy) / life, (mz - sz) / life, rnd(0.08, 0.16), life, [2.6, 1.4, 0.4], 1.2, 0);
    }
    if (k >= 1) {
      l.setIntensity?.(l._vspBaseIntensity);
      ctx.mgr.extinguishLantern(l, e);
      e.eaten++; e.lantern = null; e.eatT = 0;
      setState(e, 'seek');
    }
    return;
  }
  // seek a lit lantern
  if (!e.lantern || !e.lantern.enabled || (e.lantern._vspEater && e.lantern._vspEater !== e)) {
    e.lantern = ctx.mgr.findLanternFor(e);
    if (!e.lantern) { setState(e, 'wander'); wander(e, dt, ctx); return; }
    e.lantern._vspEater = e;
    e.lanternGround = ctx.mgr.lanternStandPoint(e.lantern);
  }
  setState(e, 'seek');
  const gp = e.lanternGround;
  const d = navDir(e, gp.x, gp.z, ctx, false, _dir);
  if (d < 1.4 + e.radius) {
    setState(e, 'eat'); e.eatT = 0;
    ctx.mgr.emitSfx('lantern_drain', e.lantern.position, 0.7);
    ctx.mgr.emit('enemy:lanternAttack', { enemy: e, lantern: e.lantern, position: e.lantern.position.clone() });
    return;
  }
  move(e, _dir.x, _dir.z, def.speed * e.speedMul, dt, ctx, { ignoreLight: true });
  faceVelocity(e, dt);
  trail(e, dt, ctx, 3);
}

export function stopEating(e, ctx, relight = true) {
  const l = e.lantern;
  if (l) {
    if (l._vspBaseIntensity !== undefined) l.setIntensity?.(l._vspBaseIntensity);
    if (l._vspEater === e) l._vspEater = null;
  }
  e.eatT = 0;
  if (e.state === 'eat') setState(e, 'seek');
}

/** Wispy smoke trail while moving. */
function trail(e, dt, ctx, rate) {
  const sp = e.moveSpeed ?? 0;
  e.trailAcc += dt * rate * (0.3 + Math.min(1.5, sp / 3)) * ctx.fx.density;
  while (e.trailAcc > 1) {
    e.trailAcc -= 1;
    const back = e.def.flying ? 0.6 : 0.3;
    const x = e.position.x - Math.sin(e.yaw) * back * e.scale + rnd(-0.2, 0.2) * e.scale;
    const z = e.position.z - Math.cos(e.yaw) * back * e.scale + rnd(-0.2, 0.2) * e.scale;
    const y = e.position.y + e.height * rnd(0.15, 0.7) * (e.def.flying ? 0.3 : 1);
    ctx.fx.wisp(x, y, z, -e.velocity.x * 0.1, rnd(0.3, 0.9), -e.velocity.z * 0.1, rnd(0.35, 0.7) * e.scale * (e.type === 'waechter' ? 1.8 : 1), rnd(0.8, 1.4), 0.45);
    if (Math.random() < 0.25) ctx.fx.mote(x, y, z, rnd(-0.3, 0.3), rnd(0.2, 0.8), rnd(-0.3, 0.3), 0.06, rnd(0.6, 1.1), ctx.mgr.edgeColor(e), 0.9, 0.3);
  }
}

const BEHAVIOURS = { kriecher, waechter, spucker, flatterer, lampenfresser };
export { setState, move, navDir, faceToward, integrate, trail, angDiff, rnd };
