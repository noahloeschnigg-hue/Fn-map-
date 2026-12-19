// "Der Nachtkönig" — boss of every 5th night. Three phases (100–66 %, 66–33 %, < 33 %), telegraphed attacks:
// Schattenschlag (area slam), Schattensalve (bolt fan), Beschwörung (summons), Dornenregen (falling spikes, phase 2+),
// Schattensprung (line dash, phase 2+), Abtauchen (sink + re-emerge next to the player, phase 3).
import * as THREE from 'three';
import { setState, faceToward, rnd, angDiff } from './ai.js';

const _v = new THREE.Vector3();
const ATTACKS = {
  slam: { name: 'Schattenschlag', phase: 1, cd: 5.5, range: [0, 9] },
  volley: { name: 'Schattensalve', phase: 1, cd: 4.5, range: [6, 40] },
  summon: { name: 'Beschwörung', phase: 1, cd: 16, range: [0, 60] },
  spikes: { name: 'Dornenregen', phase: 2, cd: 8, range: [0, 40] },
  dash: { name: 'Schattensprung', phase: 2, cd: 9, range: [8, 30] },
  dive: { name: 'Abtauchen', phase: 3, cd: 14, range: [10, 80] },
};

export function initBoss(e) {
  e.phase = 1; e.phases = 3; e.title = e.def.title;
  e.bossPose = { armL: [0, 0, 0.25], armR: [0, 0, -0.25], crown: 0, headPitch: 0, shardRadius: 2.3, shardLift: 0, shardSpin: 0 };
  e.cds = {}; for (const k in ATTACKS) e.cds[k] = rnd(1, 4);
  e.cds.summon = 9;
  e.atk = null; e.timers = []; e.invulnerable = true; e.globalCd = 2.5;
  e.vulnerableMul = 1;
}

function pose(e, dt, target) {
  const p = e.bossPose, k = Math.min(1, dt * 6);
  for (const side of ['armL', 'armR']) for (let i = 0; i < 3; i++) p[side][i] += (target[side][i] - p[side][i]) * k;
  for (const key of ['crown', 'headPitch', 'shardRadius', 'shardLift']) p[key] += ((target[key] ?? 0) - p[key]) * k;
}
const IDLE = { armL: [0, 0, 0.25], armR: [0, 0, -0.25], crown: 0, headPitch: 0, shardRadius: 2.3, shardLift: 0 };

export function updateBoss(e, dt, ctx) {
  if (e.state === 'rise' || e.state === 'dying') {
    pose(e, dt, e.state === 'dying' ? { ...IDLE, armL: [-0.8, 0, 2.2], armR: [-0.8, 0, -2.2], crown: 1.5, headPitch: -0.6, shardRadius: 5, shardLift: 3 } : { ...IDLE, armL: [-0.6, 0, 1.6], armR: [-0.6, 0, -1.6], crown: 1, headPitch: -0.4, shardRadius: 4 });
    if (e.state === 'rise') e.invulnerable = true;
    return;
  }
  const mgr = ctx.mgr, tgt = ctx.playerAlive ? ctx.playerPos : null;
  // timers (delayed hits)
  for (let i = e.timers.length - 1; i >= 0; i--) { const t = e.timers[i]; t.t -= dt; if (t.t <= 0) { e.timers.splice(i, 1); try { t.fn(); } catch (err) { console.error('[enemies] boss timer', err); } } }
  for (const k in e.cds) e.cds[k] -= dt;
  e.globalCd -= dt;

  // phase transitions
  const frac = e.hp / e.maxHp;
  const want = frac > 0.66 ? 1 : frac > 0.33 ? 2 : 3;
  if (want > e.phase && e.state !== 'phase') {
    e.phase = want; setState(e, 'phase'); e.invulnerable = true; e.atk = null; clearTele(e);
    mgr.emit('boss:phase', { boss: e, phase: e.phase });
    mgr.notify(e.phase === 2 ? 'Der Nachtkönig wird wütend!' : 'Der Nachtkönig entfesselt die Lange Nacht!', 'boss');
    mgr.emitSfx('boss_roar', e.position, 1.2);
    mgr.emit('camera:shake', { strength: 0.6, duration: 1.2 });
    mgr.emit('renderer:flash', { color: '#5a1aff', strength: 0.35, duration: 0.6 });
  }
  if (e.state === 'phase') {
    pose(e, dt, { ...IDLE, armL: [-0.9, 0, 2.1], armR: [-0.9, 0, -2.1], crown: 2, headPitch: -0.5, shardRadius: 4.5, shardLift: 1.5 });
    if (Math.random() < dt * 30) ctx.fx.wisp(e.position.x + rnd(-2, 2), e.position.y + rnd(0, 4), e.position.z + rnd(-2, 2), rnd(-2, 2), 2, rnd(-2, 2), 1.6, 1.4, 0.7);
    if (e.stateT > 1.0 && !e._phaseBlast) {
      e._phaseBlast = true;
      const g = ctx.groundAt(e.position.x, e.position.z);
      ctx.fx.shockwave(e.position.x, g, e.position.z, 16, 0.9, '#ff4a2a');
      ctx.fx.burst(e.position, { count: 60, radius: 2, up: 4, color: [2.5, 0.6, 0.3] });
      if (tgt && Math.hypot(tgt.x - e.position.x, tgt.z - e.position.z) < 7) mgr.hitPlayer(e, 14 * e.damageMul, { knock: 10 });
      summon(e, ctx, e.phase === 2 ? 4 : 5, e.phase >= 2 ? ['kriecher', 'kriecher', 'spucker', 'flatterer'] : ['kriecher']);
    }
    if (e.stateT > 2.6) { setState(e, 'chase'); e.invulnerable = false; e._phaseBlast = false; e.globalCd = 1; }
    return;
  }
  e.invulnerable = false;

  // light hurts the king: strong light builds stagger
  const L = ctx.light.sample(e.position, e);
  if (L.level > 2.5 && e.state !== 'stagger') { e.staggerAcc += dt * 60; e.hit = Math.max(e.hit, 0.25); }
  if (e.state === 'stagger') {
    e.vulnerableMul = 1.5;
    pose(e, dt, { ...IDLE, armL: [0.6, 0, 0.8], armR: [0.6, 0, -0.8], headPitch: 0.5, crown: -0.5, shardRadius: 1.4, shardLift: -1.5 });
    e.tilt += (0.35 - e.tilt) * dt * 4;
    if (e.stateT > e.def.staggerTime) { setState(e, 'chase'); e.vulnerableMul = 1; }
    return;
  }
  e.tilt += (0 - e.tilt) * dt * 3;

  if (!tgt) { pose(e, dt, IDLE); return; }
  const dx = tgt.x - e.position.x, dz = tgt.z - e.position.z, dist = Math.hypot(dx, dz);

  if (e.state === 'attack' && e.atk) { runAttack(e, dt, ctx, tgt, dist); return; }

  // reposition: keep 7..14 m
  setState(e, 'chase');
  const desired = dist > 14 ? 1 : dist < 7 ? -0.6 : 0.15;
  const sp = e.def.speed * (e.phase === 3 ? 1.35 : 1);
  const side = Math.sin(e.animT * 0.4) * 0.5;
  const mx = (dx / dist) * desired + (-dz / dist) * side, mz = (dz / dist) * desired + (dx / dist) * side;
  e.velocity.x += (mx * sp - e.velocity.x) * Math.min(1, dt * 2);
  e.velocity.z += (mz * sp - e.velocity.z) * Math.min(1, dt * 2);
  e.position.x += e.velocity.x * dt; e.position.z += e.velocity.z * dt;
  ctx.world?.resolveCollision?.(e.position, 1.2, {}, { height: 5 });
  e.position.y = ctx.groundAt(e.position.x, e.position.z);
  faceToward(e, tgt.x, tgt.z, dt, 2.5);
  pose(e, dt, IDLE);
  if (Math.random() < dt * 18 * ctx.fx.density) { // robe hem smoke
    const a = Math.random() * Math.PI * 2;
    ctx.fx.wisp(e.position.x + Math.cos(a) * 1.3, e.position.y + 0.4, e.position.z + Math.sin(a) * 1.3, Math.cos(a) * 0.5, 0.5, Math.sin(a) * 0.5, 1.4, 1.6, 0.6);
  }

  if (e.globalCd <= 0) {
    const options = [];
    for (const [k, a] of Object.entries(ATTACKS)) {
      if (a.phase > e.phase || e.cds[k] > 0 || dist < a.range[0] || dist > a.range[1]) continue;
      if (k === 'summon' && mgr.countAlive((x) => !x.isBoss) > 10) continue;
      options.push(k);
    }
    if (options.length) startAttack(e, options[(Math.random() * options.length) | 0], ctx, tgt);
  }
}

function clearTele(e) { if (e.teles) for (const t of e.teles) t.dead = true; e.teles = []; }

function startAttack(e, kind, ctx, tgt) {
  const a = ATTACKS[kind];
  setState(e, 'attack');
  e.atk = { kind, t: 0, stage: 0 };
  e.cds[kind] = a.cd * (e.phase === 3 ? 0.75 : 1) * rnd(0.9, 1.15);
  e.globalCd = e.phase === 3 ? 1.3 : 2;
  e.teles = [];
  const fx = ctx.fx, g = ctx.groundAt(e.position.x, e.position.z);
  if (kind === 'slam') {
    e.teles.push(fx.telegraph(e.position.x, g, e.position.z, 6.5, 1.35, '#ff3a1a'));
    ctx.mgr.emitSfx('boss_charge', e.position, 1);
  } else if (kind === 'volley') ctx.mgr.emitSfx('boss_cast', e.position, 1);
  else if (kind === 'summon') { ctx.mgr.emitSfx('boss_summon', e.position, 1); ctx.mgr.notify('Der Nachtkönig ruft seine Diener!', 'boss'); }
  else if (kind === 'spikes') {
    const n = e.phase === 3 ? 8 : 5;
    for (let i = 0; i < n; i++) {
      const r = i === 0 ? 0 : rnd(2, 7), ang = Math.random() * Math.PI * 2;
      const x = tgt.x + Math.cos(ang) * r, z = tgt.z + Math.sin(ang) * r, gy = ctx.groundAt(x, z);
      const delay = 1.0 + i * 0.12;
      e.teles.push(fx.telegraph(x, gy, z, 1.7, delay, '#ff3a1a'));
      e.timers.push({ t: delay - 0.55, fn: () => ctx.mgr.projectiles.fire({ x, y: gy + 12, z }, { x, y: gy, z }, { speed: 22, damage: 16 * e.damageMul, owner: e, color: [2.6, 0.6, 0.3], radius: 0.45, splash: 1.7, life: 2, deflectable: false }) });
    }
    ctx.mgr.emitSfx('boss_cast', e.position, 1);
  } else if (kind === 'dash') {
    const yaw = Math.atan2(tgt.x - e.position.x, tgt.z - e.position.z);
    e.atk.yaw = yaw; e.atk.len = Math.min(30, Math.hypot(tgt.x - e.position.x, tgt.z - e.position.z) + 6);
    e.teles.push(fx.lineTelegraph(e.position.x, g, e.position.z, yaw, e.atk.len, 2.6, 1.1, '#ff3a1a'));
    ctx.mgr.emitSfx('boss_charge', e.position, 1);
  } else if (kind === 'dive') {
    fx.pool(e.position.x, g, e.position.z, 3.2, 2.2, '#ff5a3a', 0.8);
    ctx.mgr.emitSfx('boss_sink', e.position, 1);
  }
}

function runAttack(e, dt, ctx, tgt, dist) {
  const a = e.atk, fx = ctx.fx, mgr = ctx.mgr;
  a.t += dt;
  const g = ctx.groundAt(e.position.x, e.position.z);
  e.velocity.multiplyScalar(Math.exp(-dt * 4));
  switch (a.kind) {
    case 'slam': {
      faceToward(e, tgt.x, tgt.z, dt, 1.5);
      if (a.stage === 0) {
        pose(e, dt, { ...IDLE, armL: [-3.0, 0, 0.5], armR: [-3.0, 0, -0.5], crown: 1.2, headPitch: -0.3, shardRadius: 3.2, shardLift: 1.2 });
        if (a.t >= 1.35) {
          a.stage = 1; a.t = 0;
          fx.shockwave(e.position.x, g, e.position.z, 13, 0.7, '#ff5a2a');
          fx.burst({ x: e.position.x, y: g + 0.3, z: e.position.z }, { count: 50, radius: 3, up: 3, color: [2.5, 0.7, 0.3] });
          mgr.emit('camera:shake', { strength: 0.7, duration: 0.6 });
          mgr.emit('vfx', { type: 'shockwave', position: e.position.clone(), radius: 6.5, color: '#ff5a2a' });
          mgr.emitSfx('boss_slam', e.position, 1.3);
          if (dist < 6.5) mgr.hitPlayer(e, 24 * e.damageMul, { knock: 12 });
          if (e.phase >= 3) { // follow-up ring
            e.teles.push(fx.telegraph(e.position.x, g, e.position.z, 11, 0.9, '#ff2a10'));
            e.timers.push({ t: 0.9, fn: () => {
              fx.shockwave(e.position.x, g, e.position.z, 22, 0.8, '#ff2a10');
              const d = ctx.playerPos ? Math.hypot(ctx.playerPos.x - e.position.x, ctx.playerPos.z - e.position.z) : 99;
              if (ctx.playerAlive && d > 5 && d < 11) mgr.hitPlayer(e, 18 * e.damageMul, { knock: 8 });
              mgr.emitSfx('boss_slam', e.position, 1);
            } });
          }
        }
      } else {
        pose(e, dt, { ...IDLE, armL: [0.5, 0, 0.6], armR: [0.5, 0, -0.6], crown: 0.5, headPitch: 0.3, shardRadius: 3.5 });
        if (a.t > 0.9) endAttack(e);
      }
      break;
    }
    case 'volley': {
      faceToward(e, tgt.x, tgt.z, dt, 3);
      pose(e, dt, { ...IDLE, armR: [-1.6, 0.2, -0.3], armL: [-0.4, 0, 0.5], crown: 1.5, headPitch: 0.1, shardRadius: 1.8 });
      const shots = e.phase === 1 ? 1 : e.phase === 2 ? 2 : 3;
      const at = 0.8 + (a.stage) * 0.45;
      if (a.stage < shots && a.t >= at) {
        a.stage++;
        const n = e.phase === 1 ? 5 : e.phase === 2 ? 7 : 9, spread = 0.9;
        const hand = _v.set(e.position.x + Math.sin(e.yaw) * 1.8, e.position.y + 3.2, e.position.z + Math.cos(e.yaw) * 1.8);
        const base = Math.atan2(tgt.x - hand.x, tgt.z - hand.z) + (a.stage % 2 ? 0 : spread / n);
        for (let i = 0; i < n; i++) {
          const ang = base + (i / (n - 1) - 0.5) * spread, d = Math.max(6, dist);
          mgr.projectiles.fire(hand, { x: hand.x + Math.sin(ang) * d, y: tgt.y + 1, z: hand.z + Math.cos(ang) * d }, { speed: 15, damage: 12 * e.damageMul, owner: e, color: [2.4, 0.5, 0.35], radius: 0.38, homing: 0.25, life: 3.5 });
        }
        fx.burst(hand, { count: 14, radius: 0.4, up: 0.5, color: [2.4, 0.5, 0.3], smoke: 0.5 });
        mgr.emitSfx('boss_volley', hand, 1);
      }
      if (a.t > at + 0.8 && a.stage >= shots) endAttack(e);
      break;
    }
    case 'summon': {
      pose(e, dt, { ...IDLE, armL: [-0.7, 0, 1.9], armR: [-0.7, 0, -1.9], crown: 2, headPitch: -0.5, shardRadius: 4, shardLift: 2 });
      if (a.stage === 0 && a.t > 1.2) {
        a.stage = 1;
        const kinds = e.phase === 1 ? ['kriecher'] : e.phase === 2 ? ['kriecher', 'kriecher', 'spucker'] : ['kriecher', 'spucker', 'flatterer', 'waechter'];
        summon(e, ctx, e.phase === 1 ? 4 : 5, kinds);
      }
      if (a.t > 2.2) endAttack(e);
      break;
    }
    case 'spikes': {
      pose(e, dt, { ...IDLE, armL: [-2.2, 0, 0.4], armR: [-2.2, 0, -0.4], crown: 1.6, headPitch: -0.7, shardRadius: 2.5, shardLift: 2.5 });
      if (a.t > 2.2) endAttack(e);
      break;
    }
    case 'dash': {
      if (a.stage === 0) {
        pose(e, dt, { ...IDLE, armL: [0.9, 0, 1.1], armR: [0.9, 0, -1.1], crown: 1.5, headPitch: 0.4, shardRadius: 1.5 });
        const want = a.yaw; e.yaw += angDiff(e.yaw, want) * Math.min(1, dt * 8);
        if (a.t > 1.1) { a.stage = 1; a.t = 0; a.travel = 0; a.hitDone = false; mgr.emitSfx('boss_dash', e.position, 1.2); }
      } else if (a.stage === 1) {
        const sp = 30, step = sp * dt;
        e.position.x += Math.sin(a.yaw) * step; e.position.z += Math.cos(a.yaw) * step; a.travel += step;
        e.position.y = ctx.groundAt(e.position.x, e.position.z);
        for (let i = 0; i < 3; i++) fx.wisp(e.position.x + rnd(-1, 1), e.position.y + rnd(0.5, 4), e.position.z + rnd(-1, 1), 0, 0.5, 0, 1.6, 1.2, 0.7);
        if (!a.hitDone && Math.hypot(tgt.x - e.position.x, tgt.z - e.position.z) < 2.2) { a.hitDone = true; mgr.hitPlayer(e, 22 * e.damageMul, { knock: 14 }); }
        if (a.travel >= a.len) { a.stage = 2; a.t = 0; mgr.emit('camera:shake', { strength: 0.3, duration: 0.3 }); }
      } else {
        pose(e, dt, IDLE);
        if (a.t > 0.7) endAttack(e);
      }
      break;
    }
    case 'dive': {
      if (a.stage === 0) { // sink
        pose(e, dt, { ...IDLE, armL: [-2.8, 0, 0.3], armR: [-2.8, 0, -0.3], crown: 1, shardRadius: 1, shardLift: -2 });
        const k = Math.min(1, a.t / 1.4);
        e.dissolve = k * 0.95; e.invulnerable = true;
        e.position.y = g - k * 4;
        if (a.t > 1.4) {
          a.stage = 1; a.t = 0;
          const ang = Math.random() * Math.PI * 2;
          a.to = mgr.findSpawnNear(tgt, 5, 8) || { x: tgt.x + Math.cos(ang) * 6, z: tgt.z + Math.sin(ang) * 6 };
          const gy = ctx.groundAt(a.to.x, a.to.z);
          fx.pool(a.to.x, gy, a.to.z, 3.4, 2.2, '#ff5a3a', 0.8);
          e.teles.push(fx.telegraph(a.to.x, gy, a.to.z, 6.5, 1.3, '#ff3a1a'));
        }
      } else if (a.stage === 1) { // travel underground
        e.position.x = a.to.x; e.position.z = a.to.z; e.position.y = ctx.groundAt(a.to.x, a.to.z) - 4;
        if (a.t > 1.3) {
          a.stage = 2; a.t = 0;
          e.position.y = ctx.groundAt(a.to.x, a.to.z);
          fx.shockwave(a.to.x, e.position.y, a.to.z, 13, 0.7, '#ff5a2a');
          fx.column(a.to.x, e.position.y, a.to.z, 2.6, 9, 1.4);
          fx.burst(e.position, { count: 60, radius: 2.5, up: 5, color: [2.5, 0.6, 0.3] });
          mgr.emit('camera:shake', { strength: 0.8, duration: 0.7 });
          mgr.emitSfx('boss_emerge', e.position, 1.3);
          if (dist < 6.5) mgr.hitPlayer(e, 26 * e.damageMul, { knock: 14 });
        }
      } else {
        e.dissolve = Math.max(0, e.dissolve - dt * 2);
        pose(e, dt, { ...IDLE, armL: [-1.5, 0, 1], armR: [-1.5, 0, -1], crown: 1.5 });
        if (e.dissolve <= 0) { e.invulnerable = false; endAttack(e); }
      }
      break;
    }
    default: endAttack(e);
  }
}

function endAttack(e) { e.atk = null; e.dissolve = 0; e.invulnerable = false; setState(e, 'chase'); }

function summon(e, ctx, n, kinds) {
  for (let i = 0; i < n; i++) {
    const ang = (i / n) * Math.PI * 2 + Math.random() * 0.4;
    const r = rnd(3.5, 6.5);
    const p = { x: e.position.x + Math.cos(ang) * r, z: e.position.z + Math.sin(ang) * r };
    const ok = ctx.mgr.findSpawnNear(p, 0, 3) || p;
    const kind = kinds[(Math.random() * kinds.length) | 0];
    ctx.mgr.spawn(kind, { x: ok.x, y: ctx.groundAt(ok.x, ok.z), z: ok.z }, { summoned: true, delay: i * 0.18 });
  }
}

export { ATTACKS };
