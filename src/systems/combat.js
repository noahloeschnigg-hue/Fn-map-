// Combat system (order 45, service `combat`).
// Damageable registry, melee (lantern staff combo), lantern beam, flares, vehicle ramming,
// crits, damage types, status effects, knockback, target lock and combat feedback.
// API: docs/systems/combat.md. Balance: src/combat/config.js.
import * as THREE from 'three';
import { COMBAT } from '../combat/config.js';
import { Sparks } from '../combat/particles.js';
import { BeamVisual } from '../combat/beam.js';
import { FlareManager } from '../combat/flares.js';
import { DamageNumbers } from '../combat/numbers.js';
import { createDummy } from '../combat/dummy.js';

const DEG = Math.PI / 180;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _c = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

const LIGHT_COLOR = '#ffd27a';
// thin / low props the beam and melee line-of-sight ignore
const SEE_THROUGH = new Set(['lamp', 'bollard', 'planter', 'tree', 'sign', 'bench', 'scooter', 'bin', 'table', 'pot', 'crate', 'prop', 'ramp', 'hedge', 'stall', 'car']);
const losOpts = { ignore: (col) => SEE_THROUGH.has(col?.tag) };
const PHYS_COLOR = '#fff1dc';

class Combat {
  constructor(game) {
    this.game = game;
    this.config = COMBAT;
    this.entities = new Set();
    this._byRef = new Map();
    this._nextId = 1;
    /** Multipliers / bonuses for progression (skill tree, upgrades). */
    this.mods = { damage: 1, melee: 1, beam: 1, flare: 1, ram: 1, critChance: 0, critMultiplier: 0, oilDrain: 1, oilRegen: 1, beamRange: 1 };
    this.dummies = [];
    this.beam = {
      active: false, dir: new THREE.Vector3(0, 0, 1), origin: new THREE.Vector3(), length: 0,
      hitPoint: null, regenWait: 0, forced: false, tick: 0, emptyNotified: 0, hits: 0,
      angle: COMBAT.beam.angle * DEG, range: COMBAT.beam.range, intensity: 3,
    };
    this.flareCooldown = 0;
    this.flareRegen = 0;
    this.combo = { count: 0, timer: 0 };
    this.lockTarget = null;
    this.stats = { kills: 0, crits: 0, damageDealt: 0, hits: 0 };
    this._refillFx = 0;
    this._refilling = false;
    this._sweepCd = new WeakMap();
    this._perfectDodgeAt = -9;
    const s = game.state.combat || {};
    game.state.combat = {
      oil: s.oil ?? COMBAT.oil.max, maxOil: s.maxOil ?? COMBAT.oil.max,
      flares: s.flares ?? COMBAT.flare.start, maxFlares: s.maxFlares ?? COMBAT.flare.max,
      beam: false, combo: 0, comboMultiplier: 1, locked: false, kills: s.kills ?? 0, refilling: false,
    };
  }

  get state() { return this.game.state.combat; }
  get oil() { return this.state.oil; }
  get maxOil() { return this.state.maxOil; }
  get flares() { return this.state.flares; }
  get maxFlares() { return this.state.maxFlares; }
  get beamActive() { return this.beam.active; }

  // =================================================================== registry
  /**
   * Register a damageable. Returns the (same, augmented) entity object.
   * entity: {object?, position?, radius=0.6, height=1.8, hp, maxHp, team='enemy', onHit?, onDeath?, ref?,
   *          resist?:{light, physical}, xp?, knockbackScale=1, applyKnockback?(vec3), rammable=true, persistent=false}
   */
  register(e) {
    if (!e) return null;
    if (!e.position && e.object) e.position = e.object.position;
    if (!e.position) { console.warn('[combat] register: entity needs .position or .object'); return null; }
    e.id ??= 'c' + this._nextId++;
    e.radius ??= 0.6;
    e.height ??= 1.8;
    e.maxHp ??= e.hp ?? 100;
    e.hp ??= e.maxHp;
    e.team ??= 'enemy';
    e.dead = false; e.alive = true;
    e.status ??= {};
    Object.assign(e.status, { burning: 0, stunned: 0, scared: 0 });
    e.scaredFrom ??= new THREE.Vector3();
    e.knock ??= new THREE.Vector3();
    e.knock.set(0, 0, 0);
    e.stunned = false; e.scared = false; e.burning = false; e.inLight = 0;
    e._acc = { beam: 0, flare: 0, burn: 0, beamT: 0, flareT: 0, burnT: 0 };
    this.entities.add(e);
    if (e.ref) this._byRef.set(e.ref, e);
    if (e.object) this._byRef.set(e.object, e);
    this.game.events.emit('combat:register', { entity: e });
    return e;
  }

  unregister(e) {
    const ent = this.find(e);
    if (!ent) return;
    this.entities.delete(ent);
    if (ent.ref) this._byRef.delete(ent.ref);
    if (ent.object) this._byRef.delete(ent.object);
    if (this.lockTarget === ent) this.clearLock();
  }

  /** Find the registered entity for an entity, its `ref`, or its `object`. */
  find(t) {
    if (!t) return null;
    if (this.entities.has(t)) return t;
    return this._byRef.get(t) || (t.object && this._byRef.get(t.object)) || (t.combat && this.entities.has(t.combat) ? t.combat : null) || null;
  }

  getAll(team = null) {
    const out = [];
    for (const e of this.entities) if (!e.dead && (!team || e.team === team)) out.push(e);
    return out;
  }

  /** Entities (not on `excludeTeam`) whose body intersects the sphere. */
  queryRadius(pos, radius, excludeTeam = 'player') {
    const out = [];
    for (const e of this.entities) {
      if (e.dead || e.team === excludeTeam) continue;
      const dx = e.position.x - pos.x, dz = e.position.z - pos.z;
      const r = radius + e.radius;
      if (dx * dx + dz * dz > r * r) continue;
      if (Math.abs((e.position.y + e.height * 0.5) - pos.y) > radius + e.height * 0.6) continue;
      out.push(e);
    }
    return out;
  }

  center(e, out = new THREE.Vector3()) {
    return out.set(e.position.x, e.position.y + e.height * 0.55, e.position.z);
  }

  // =================================================================== damage
  _isPlayer(t) {
    const p = this.game.get('player');
    return !!p && (t === p || t === p.object || t === 'player');
  }

  /**
   * Deal damage. opts: {type:'physical'|'light', source:'melee'|'beam'|'flare'|'ram'|'burn'|string,
   *   crit?: bool (forced), canCrit?: bool, attacker?, position?, knockback?: Vector3 (m/s), stun?: s, burn?: s,
   *   scare?: s, scareFrom?: Vector3, dot?: bool (aggregated tick, emits combat:dot), noVariance?}
   * Returns the damage applied (0 if ignored).
   */
  damage(target, amount, o = {}) {
    if (this._isPlayer(target)) return this.damagePlayer(amount, o.attacker || o.position || null, o);
    const e = this.find(target);
    if (!e || e.dead || !(amount > 0)) return 0;
    if (e.invulnerable) return 0;
    const C = COMBAT;
    const type = o.type || 'physical';
    const res = (e.resist && e.resist[type] != null) ? e.resist[type] : (C.resist[type] ?? 1);
    let amt = amount * res;
    if (!o.noVariance && !o.dot) amt *= 1 + (Math.random() * 2 - 1) * C.damageVariance;
    if (e.stunned && !o.dot) amt *= 1.15;
    let crit = !!o.crit;
    if (!crit && o.canCrit) crit = Math.random() < C.critChance + this.mods.critChance;
    if (crit) amt *= C.critMultiplier + this.mods.critMultiplier;
    if (amt <= 0) return 0;
    amt = o.dot ? amt : Math.max(1, Math.round(amt));
    e.hp = Math.max(0, e.hp - amt);
    e.lastHit = this.game.time;
    const pos = o.position ? _v1.copy(o.position) : this.center(e, _v1);
    const position = pos.clone();
    // knockback
    let knockDir = null;
    if (o.knockback && o.knockback.lengthSq() > 0) {
      const scale = e.knockbackScale ?? 1;
      knockDir = { x: o.knockback.x, z: o.knockback.z };
      const l = Math.hypot(knockDir.x, knockDir.z) || 1; knockDir.x /= l; knockDir.z /= l;
      if (scale > 0) {
        const kb = o.knockback.clone().multiplyScalar(scale);
        if (typeof e.applyKnockback === 'function') e.applyKnockback(kb, o);
        else { kb.y = 0; e.knock.add(kb); const m = e.knock.length(); if (m > C.knock.max) e.knock.multiplyScalar(C.knock.max / m); }
      }
    }
    if (o.stun) this.applyStatus(e, 'stunned', o.stun);
    if (o.burn) this.applyStatus(e, 'burning', o.burn);
    if (o.scare) this.applyStatus(e, 'scared', o.scare, o.scareFrom);
    const killed = e.hp <= 0;
    const info = {
      target: e.ref ?? e, entity: e, amount: amt, type, crit, source: o.source || 'unknown', kind: o.source || 'unknown',
      position, knockback: o.knockback || null, knockDir, killed, dot: !!o.dot, attacker: o.attacker || null, finisher: !!o.finisher,
    };
    try { e.onHit?.(info); } catch (err) { console.error('[combat] onHit', err); }
    this.stats.damageDealt += amt;
    if (e.team !== 'player') {
      if (!o.dot) {
        this.stats.hits++; if (crit) this.stats.crits++;
        this._comboHit();
      }
      this._numbers(position, amt, { crit, type, dot: !!o.dot });
    }
    const ev = this.game.events;
    if (o.dot) ev.emit('combat:dot', info);
    else {
      ev.emit('combat:hit', info);
      ev.emit('sfx', { name: crit ? 'hit_crit' : type === 'light' ? 'hit_light' : (o.source === 'ram' ? 'hit_ram' : 'hit_physical'), position, volume: crit ? 1 : 0.8 });
      ev.emit('vfx', { type: 'hit', position, crit, damageType: type, direction: knockDir, amount: Math.min(1.5, amt / 30) });
      const col = crit ? '#ffcf3a' : type === 'light' ? LIGHT_COLOR : PHYS_COLOR;
      this.sparks?.emit(position, crit ? 26 : 14, { color: col, speed: crit ? 9 : 6, up: 2, life: 0.45, size: crit ? 0.2 : 0.14, gravity: 10, drag: 3,
        dir: knockDir ? { x: knockDir.x, y: 0.35, z: knockDir.z } : null, dirSpread: 0.9 });
    }
    if (killed) this.kill(e, info);
    return amt;
  }

  /** Mark dead, fire onDeath + combat:kill, unregister. */
  kill(target, info = {}) {
    const e = this.find(target);
    if (!e || e.dead) return;
    e.dead = true; e.alive = false; e.hp = 0;
    const position = info.position ? info.position.clone() : this.center(e);
    const xp = e.xp ?? COMBAT.defaultXp;
    const payload = { target: e.ref ?? e, entity: e, position, xp, source: info.source || 'unknown', type: info.type || 'physical', crit: !!info.crit };
    try { e.onDeath?.(payload); } catch (err) { console.error('[combat] onDeath', err); }
    this.stats.kills++;
    this.state.kills = (this.state.kills || 0) + 1;
    const ev = this.game.events;
    ev.emit('combat:kill', payload);
    ev.emit('sfx', { name: 'enemy_kill', position, volume: 1 });
    ev.emit('vfx', { type: 'kill', position, damageType: payload.type });
    this.sparks?.emit(position, 46, { color: '#c8b0ff', speed: 7, up: 3, life: 0.9, size: 0.2, gravity: -1.5, drag: 2.2, spread: 0.3 });
    this.sparks?.emit(position, 24, { color: '#ffe0a0', speed: 10, up: 2, life: 0.5, size: 0.16, gravity: 6, drag: 3 });
    if (info.source === 'melee' && info.finisher) this.game.get('cameraRig')?.slowMo?.(0.35, 0.35, { easeIn: 0.02, easeOut: 0.25 });
    if (!e.persistent) this.unregister(e);
  }

  /** Apply/extend a status effect: 'burning' | 'stunned' | 'scared'. */
  applyStatus(target, status, duration, from) {
    const e = this.find(target);
    if (!e || e.dead || !(duration > 0)) return;
    const max = COMBAT.status[status]?.maxDuration ?? 10;
    const prev = e.status[status] || 0;
    e.status[status] = Math.min(max, Math.max(prev, duration));
    if (status === 'scared' && from) e.scaredFrom.copy(from);
    if (prev <= 0) {
      e[status] = true;
      this.game.events.emit('combat:status', { target: e.ref ?? e, entity: e, status, duration: e.status[status], position: this.center(e) });
      if (status === 'stunned') this.game.events.emit('sfx', { name: 'stun', position: this.center(e), volume: 0.6 });
    }
  }

  /** Damage the player (for enemies). Handles dodge i-frames with a "perfect dodge" reward. */
  damagePlayer(amount, source = null, o = {}) {
    const p = this.game.get('player');
    if (!p || p.isDead) return 0;
    if (p.invulnerable && p.isRolling) {
      const now = this.game.time;
      if (now - this._perfectDodgeAt > 1.2) {
        this._perfectDodgeAt = now;
        const pos = p.position.clone(); pos.y += 1.9;
        this.game.events.emit('combat:perfectDodge', { position: pos, source });
        this.game.events.emit('sfx', { name: 'perfect_dodge', position: pos, volume: 0.9 });
        this._numbers(pos, 'Ausgewichen!', { label: true });
        this.game.get('cameraRig')?.slowMo?.(0.3, 0.55, { easeIn: 0.03, easeOut: 0.3 });
        this.refillOil(8);
      }
      return 0;
    }
    if (!p.damage) return 0;
    const ok = p.damage(amount, source);
    if (!ok) return 0;
    const pos = p.position.clone(); pos.y += 1.7;
    this._numbers(pos, amount, { player: true, type: o.type || 'physical' });
    this.game.events.emit('combat:hit', { target: p, amount, position: pos, crit: false, type: o.type || 'physical', source: o.source || 'enemy', team: 'player' });
    return amount;
  }

  _comboHit() {
    this.combo.count++; this.combo.timer = COMBAT.comboWindow;
    this.state.combo = this.combo.count;
    this.state.comboMultiplier = 1 + Math.min(COMBAT.comboBonusMax, (this.combo.count - 1) * COMBAT.comboBonusPerHit);
    if (this.combo.count >= 3) this.game.events.emit('combat:combo', { count: this.combo.count, multiplier: this.state.comboMultiplier });
  }

  _numbers(pos, value, o) { if (this.numbers?.enabled && !this.game.get('ui')?.damageNumbers) this.numbers.spawn(pos, value, o); }
  setDamageNumbers(on) { if (this.numbers) { this.numbers.enabled = !!on; if (!on) this.numbers.clear(); } }

  _dmgMul(kind) { return this.mods.damage * (this.mods[kind] ?? 1) * (this.state.comboMultiplier || 1); }

  // =================================================================== melee
  _onAttack(p = {}) {
    if (!p.position || !p.forward) return;
    const C = COMBAT.melee;
    const idx = clamp(p.index | 0, 0, 2);
    const reach = (p.reach ?? 2.2) + C.reachBonus;
    const halfArc = ((p.arc ?? 120) + C.arcBonus) * 0.5 * DEG;
    const fwd = _v2.set(p.forward.x, 0, p.forward.z).normalize();
    const origin = p.position;
    const world = this.game.get('world');
    const hits = new Set();
    for (const e of this.entities) {
      if (e.dead || e.team === 'player') continue;
      const dx = e.position.x - origin.x, dz = e.position.z - origin.z;
      const dist = Math.hypot(dx, dz);
      if (dist > reach + e.radius) continue;
      const cy = e.position.y + e.height * 0.5;
      if (Math.abs(cy - origin.y) > e.height * 0.5 + 1.2) continue;
      if (dist > 0.3) {
        const ang = Math.acos(clamp((dx * fwd.x + dz * fwd.z) / dist, -1, 1));
        const angTol = Math.atan2(e.radius, dist);
        let limit = halfArc + angTol;
        if (dist < C.magnetRange) limit += 25 * DEG;
        if (ang > limit) continue;
      }
      if (world?.raycastBlocking && dist > 0.8) {
        const hit = world.raycastBlocking(origin, this.center(e, _v3), losOpts);
        if (hit && hit.distance < dist - e.radius) continue;
      }
      hits.add(e);
    }
    let impact = null;
    if (p.finisher) {
      impact = _v1.copy(origin).addScaledVector(fwd, 1.25);
      impact.y = this.game.get('player')?.position?.y ?? origin.y - 1;
      for (const e of this.queryRadius(_v3.copy(impact).setY(impact.y + 0.9), C.finisherRadius)) hits.add(e);
    }
    const base = C.baseDamage * (p.damage ?? 1) * this._dmgMul('melee');
    const type = p.finisher ? 'light' : 'physical';
    let landed = 0;
    for (const e of hits) {
      const kb = _v3.set(e.position.x - origin.x, 0, e.position.z - origin.z);
      if (kb.lengthSq() < 1e-4) kb.copy(fwd);
      kb.normalize().lerp(fwd, 0.35).normalize().multiplyScalar(C.knockback[idx]);
      const pos = this.center(e);
      pos.addScaledVector(fwd, -Math.min(e.radius, 0.4));
      const amt = this.damage(e, base, {
        type, source: 'melee', canCrit: true, knockback: kb.clone(), stun: C.stun[idx], burn: p.finisher ? 1.5 : 0,
        position: pos, attacker: this.game.get('player'), finisher: !!p.finisher,
      });
      if (amt > 0) landed++;
    }
    if (landed) {
      const rig = this.game.get('cameraRig');
      if (p.finisher) {
        rig?.hitStop?.(C.hitStopFinisher, 0.03);
        rig?.shake?.(0.32);
        rig?.fovPunch?.(-3);
      } else if (landed > 1) rig?.shake?.(0.12);
      this.game.events.emit('combat:melee', { index: idx, hits: landed, finisher: !!p.finisher, position: origin.clone() });
    } else {
      this.game.events.emit('combat:whiff', { index: idx, position: origin.clone() });
    }
  }

  // =================================================================== beam
  _beamOrigin(player, out) {
    const pp = player.position;
    const f = player.forward || _v3.set(0, 0, 1);
    if (player.onVehicle) return out.set(pp.x + f.x * 0.2, pp.y + 1.35, pp.z + f.z * 0.2);
    return out.set(pp.x + f.x * 0.42, pp.y + 1.22, pp.z + f.z * 0.42);
  }

  _aimDir(origin, out, range) {
    const cam = this.game.camera;
    const lock = this.lockTarget && !this.lockTarget.dead ? this.lockTarget : null;
    if (lock) return out.copy(this.center(lock, _v3)).sub(origin).normalize();
    if (!cam) return out.copy(this.game.get('player')?.forward || _v3.set(0, 0, 1));
    cam.getWorldDirection(_v3);
    // third-person camera looks down on the player: lift the aim so the beam reaches across the street
    const h = Math.hypot(_v3.x, _v3.z) || 1;
    const y = clamp(_v3.y / h + 0.24, -0.42, 0.6);
    out.set(_v3.x / h, y, _v3.z / h);
    return out.normalize();
  }

  _updateBeam(dt, playing, player) {
    const B = COMBAT.beam, O = COMBAT.oil, st = this.state, b = this.beam;
    const input = this.game.get('input');
    const want = playing && !!player && !player.isDead && (b.forced || !!input?.down?.('beam'));
    if (want && !b.active) {
      if (st.oil >= B.minOilToStart) {
        b.active = true; st.beam = true;
        this.game.events.emit('combat:beam', { active: true });
        this.game.events.emit('sfx', { name: 'beam_start', position: player.position.clone(), volume: 0.8 });
      } else if (input?.pressed?.('beam') || (b.forced && this.game.time - b.emptyNotified > 2)) {
        this._oilEmptyFeedback(player);
      }
    } else if (b.active && (!want || st.oil <= 0)) {
      if (st.oil <= 0) this._oilEmptyFeedback(player);
      b.active = false; st.beam = false; b.regenWait = O.regenDelay;
      this._flushBeam();
      this.game.events.emit('combat:beam', { active: false });
      this.game.events.emit('sfx', { name: 'beam_stop', position: player?.position?.clone(), volume: 0.6 });
    }
    const range = B.range * this.mods.beamRange;
    if (player) {
      this._beamOrigin(player, b.origin);
      const target = this._aimDir(b.origin, _v2, range);
      const k = 1 - Math.exp(-dt * B.turnRate);
      if (!b.active && this.beamVis.level < 0.02) b.dir.copy(target);
      else b.dir.lerp(target, k).normalize();
    }
    // blocking
    let len = range; b.hitPoint = null;
    if (b.active || this.beamVis.level > 0.01) {
      const world = this.game.get('world');
      const end = _v3.copy(b.origin).addScaledVector(b.dir, range);
      const hit = world?.raycastBlocking?.(b.origin, end, losOpts);
      if (hit) { len = Math.max(0.5, hit.distance); b.hitPoint = new THREE.Vector3(hit.point.x, hit.point.y ?? b.origin.y + b.dir.y * hit.distance, hit.point.z); }
      if (b.dir.y < -0.01) {
        const gy = world?.groundHeight ? world.groundHeight(b.origin.x + b.dir.x * len, b.origin.z + b.dir.z * len) : 0;
        const tg = (gy - b.origin.y) / b.dir.y;
        if (tg > 0 && tg < len) { len = tg; b.hitPoint = _c.copy(b.origin).addScaledVector(b.dir, tg).clone(); }
      }
    }
    b.length = len; b.range = len; b.angle = B.angle * DEG;
    // damage
    b.hits = 0;
    if (b.active && dt > 0) {
      st.oil = Math.max(0, st.oil - B.drain * this.mods.oilDrain * dt);
      const tanA = Math.tan(B.angle * DEG);
      const dps = B.dps * this._dmgMul('beam');
      for (const e of this.entities) {
        if (e.dead || e.team === 'player') continue;
        const c = this.center(e, _v1).sub(b.origin);
        const d = c.dot(b.dir);
        if (d < -e.radius || d > len + e.radius) continue;
        const perp = _v3.copy(c).addScaledVector(b.dir, -d).length();
        const coneR = Math.max(0.15, d * tanA) + e.radius;
        if (perp > coneR) continue;
        const f = (1 - 0.45 * (perp / coneR)) * (1 - 0.3 * clamp(d / range, 0, 1));
        e._acc.beam += dps * f * dt;
        e.inLight = Math.max(e.inLight, f);
        this.applyStatus(e, 'burning', Math.min(COMBAT.status.burning.maxDuration, (e.status.burning || 0) + B.burnApply * dt * 2));
        b.hits++;
        if (Math.random() < dt * 22) {
          const sp = this.center(e, _v3);
          this.sparks?.emit(sp, 2, { color: '#ffcf80', speed: 2.5, up: 2.5, life: 0.6, size: 0.13, gravity: -2, drag: 2, spread: e.radius * 0.6 });
        }
      }
      b.tick -= dt;
      if (b.tick <= 0) { b.tick = B.tickInterval; this._flushBeam(); }
      // dust motes in the beam
      if (Math.random() < dt * 14) {
        const t = Math.random() * len * 0.85;
        const mp = _v1.copy(b.origin).addScaledVector(b.dir, t);
        this.sparks?.emit(mp, 1, { color: '#ffe6b5', speed: 0.3, up: 0.2, life: 1.2, size: 0.06, gravity: -0.1, drag: 1, spread: t * Math.tan(B.angle * DEG) * 0.6 });
      }
      if (b.hitPoint && Math.random() < dt * 10) this.sparks?.emit(b.hitPoint, 1, { color: '#ffc070', speed: 1.2, up: 1, life: 0.5, size: 0.1, gravity: 1, drag: 2, spread: 0.3 });
    }
    // oil regen
    if (!b.active && dt > 0) {
      b.regenWait = Math.max(0, b.regenWait - dt);
      if (b.regenWait <= 0 && player) this._regenOil(dt, player);
      else this._setRefilling(false, null);
    } else this._setRefilling(false, null);
    // visuals
    const lowOil = st.oil < 15 ? 0.55 + 0.45 * Math.random() : 1;
    this.beamVis.update(dt > 0 ? dt : 0, this.game.time, b.origin, b.dir, len, b.active, lowOil, b.hitPoint);
  }

  _flushBeam() {
    for (const e of this.entities) {
      if (e._acc && e._acc.beam > 0.05 && !e.dead) {
        const a = e._acc.beam; e._acc.beam = 0;
        this.damage(e, a, { type: 'light', source: 'beam', dot: true });
      } else if (e._acc) e._acc.beam = 0;
    }
  }

  _oilEmptyFeedback(player) {
    const now = this.game.time;
    if (now - this.beam.emptyNotified < 2) return;
    this.beam.emptyNotified = now;
    this.game.events.emit('combat:oilEmpty', {});
    this.game.events.emit('sfx', { name: 'oil_empty', position: player?.position?.clone(), volume: 0.7 });
    this.game.events.emit('ui:notify', { text: 'Lampenöl leer – lade an einer Laterne auf!', kind: 'warning' });
  }

  _regenOil(dt, player) {
    const O = COMBAT.oil, st = this.state, env = this.game.get('environment');
    const pos = player.position;
    let rate = O.regenBase;
    let light = 0;
    try { light = env?.lightLevelAt ? +env.lightLevelAt(pos) || 0 : (env ? 1 - (env.nightFactor ?? 0) : 1); } catch { light = 0; }
    rate += O.regenPerLight * clamp(light, 0, 2);
    let lantern = null;
    try {
      const near = env?.lanternsNear?.(pos, O.lanternRadius);
      if (near && near.length) lantern = near[0];
    } catch { lantern = null; }
    let flareNear = null;
    for (const fb of this.flareMgr?.bursts || []) if (fb.position.distanceTo(pos) < fb.radius) { flareNear = fb; break; }
    if (lantern) rate += O.regenLantern;
    else if (flareNear) rate += O.regenLantern * 0.5;
    rate *= this.mods.oilRegen;
    if (st.oil < st.maxOil) {
      st.oil = Math.min(st.maxOil, st.oil + rate * dt);
      const src = lantern?.position || flareNear?.position || null;
      this._setRefilling(!!src && st.oil < st.maxOil, src);
      if (src) {
        this._refillFx -= dt;
        if (this._refillFx <= 0) {
          this._refillFx = 0.07;
          const from = _v1.set(src.x, src.y ?? pos.y + 2, src.z);
          const to = _v3.set(pos.x, pos.y + 1, pos.z).sub(from);
          const d = to.length(); to.normalize();
          this.sparks?.emit(from, 1, { color: '#ffc46a', speed: Math.min(9, d * 2.2), up: 0.3, life: Math.min(0.8, d / 8 + 0.15), size: 0.12, gravity: 0, drag: 0.2, dir: to, dirSpread: 0.15 });
        }
      }
    } else this._setRefilling(false, null);
  }

  _setRefilling(on, src) {
    if (on === this._refilling) return;
    this._refilling = on; this.state.refilling = on;
    if (on) {
      this.game.events.emit('combat:oilRefill', { active: true, position: src ? new THREE.Vector3(src.x, src.y ?? 0, src.z) : null });
      this.game.events.emit('sfx', { name: 'oil_refill', volume: 0.5 });
    } else this.game.events.emit('combat:oilRefill', { active: false });
  }

  refillOil(amount = Infinity) {
    const st = this.state;
    st.oil = Math.min(st.maxOil, st.oil + amount);
    return st.oil;
  }
  setMaxOil(n, refill = true) { this.state.maxOil = Math.max(1, n); if (refill) this.state.oil = this.state.maxOil; else this.state.oil = Math.min(this.state.oil, this.state.maxOil); }

  /** Debug / touch / scripted: hold the beam on (true) or release (false). */
  setBeam(on) { this.beam.forced = !!on; }

  // =================================================================== flares
  _throwParams(player, origin, vel) {
    const F = COMBAT.flare, cam = this.game.camera;
    const pp = player.position;
    const f = player.forward || _v3.set(0, 0, 1);
    origin.set(pp.x + f.x * 0.3, pp.y + 1.55, pp.z + f.z * 0.3);
    let dir;
    const lock = this.lockTarget && !this.lockTarget.dead ? this.lockTarget : null;
    if (lock) {
      // solve a flat-ish arc that lands near the target
      const d = _v1.copy(lock.position).sub(origin); d.y = 0;
      const dist = d.length(); d.normalize();
      const tFlight = clamp(dist / F.throwSpeed, 0.25, F.fuse * 0.95);
      const vy = ((lock.position.y + 0.1 - origin.y) + 0.5 * F.gravity * tFlight * tFlight) / tFlight;
      return vel.set(d.x * dist / tFlight, vy, d.z * dist / tFlight);
    }
    if (cam) { cam.getWorldDirection(_v1); dir = _v1; } else dir = _v1.copy(f);
    const flat = _v2.set(dir.x, 0, dir.z);
    if (flat.lengthSq() < 1e-4) flat.copy(f);
    flat.normalize();
    const pitch = clamp(Math.asin(clamp(dir.y, -1, 1)) + 0.22, -0.25, 1.0);
    vel.copy(flat).multiplyScalar(F.throwSpeed * Math.cos(pitch));
    vel.y = F.throwSpeed * Math.sin(pitch) * 0.8 + F.throwUp;
    const v = this.game.get('vehicle');
    if (player.onVehicle && v?.velocity) vel.add(_v3.copy(v.velocity).multiplyScalar(0.8));
    return vel;
  }

  throwFlare() {
    const player = this.game.get('player');
    const st = this.state;
    if (!player || player.isDead || !this.flareMgr) return false;
    if (this.flareCooldown > 0) return false;
    if (st.flares <= 0) {
      this.game.events.emit('sfx', { name: 'flare_empty', volume: 0.6 });
      this.game.events.emit('ui:notify', { text: 'Keine Fackeln mehr', kind: 'warning' });
      this.flareCooldown = 0.6;
      return false;
    }
    const origin = new THREE.Vector3(), vel = new THREE.Vector3();
    this._throwParams(player, origin, vel);
    st.flares--;
    this.flareCooldown = COMBAT.flare.cooldown;
    this.flareMgr.throw(origin, vel);
    this.game.events.emit('combat:flareThrow', { position: origin.clone(), velocity: vel.clone(), flares: st.flares });
    this.game.events.emit('combat:throw', { kind: 'flare' });
    this.game.events.emit('sfx', { name: 'flare_throw', position: origin.clone(), volume: 0.8 });
    this.sparks?.emit(origin, 10, { color: '#ffb060', speed: 3, up: 1, life: 0.35, size: 0.12 });
    return true;
  }

  addFlares(n = 1) {
    const st = this.state;
    const before = st.flares;
    st.flares = clamp(st.flares + n, 0, st.maxFlares);
    if (st.flares > before) this.game.events.emit('combat:flares', { flares: st.flares, added: st.flares - before });
    return st.flares;
  }
  setMaxFlares(n) { this.state.maxFlares = Math.max(0, n | 0); this.state.flares = Math.min(this.state.flares, this.state.maxFlares); }

  _onFlareBurst(b) {
    const F = COMBAT.flare, ev = this.game.events;
    const pos = b.position;
    const center = _v1.copy(pos); center.y = Math.max(center.y, (this.game.get('world')?.groundHeight?.(pos.x, pos.z) ?? 0) + 0.9);
    const dmg = F.burstDamage * this._dmgMul('flare');
    for (const e of this.queryRadius(center, F.burstRadius)) {
      const d = Math.hypot(e.position.x - pos.x, e.position.z - pos.z);
      const f = 1 - 0.55 * clamp(d / F.burstRadius, 0, 1);
      const kb = new THREE.Vector3(e.position.x - pos.x, 0, e.position.z - pos.z);
      if (kb.lengthSq() < 1e-4) kb.set(Math.random() - 0.5, 0, Math.random() - 0.5);
      kb.normalize().multiplyScalar(F.knockback * f);
      this.damage(e, dmg * f, { type: 'light', source: 'flare', canCrit: true, knockback: kb, stun: F.stun, burn: 2, scare: F.scareDuration, scareFrom: pos });
    }
    ev.emit('combat:scare', { position: pos.clone(), radius: F.burstRadius * 1.6, duration: F.scareDuration });
    ev.emit('combat:flare', { position: pos.clone(), radius: F.burstRadius * 1.4, duration: F.duration, intensity: 3.5 });
    ev.emit('vfx', { type: 'flare_burst', position: pos.clone(), radius: F.burstRadius });
    ev.emit('sfx', { name: 'flare_burst', position: pos.clone(), volume: 1 });
    const p = this.game.get('player');
    if (p?.position) {
      const d = p.position.distanceTo(pos);
      if (d < 22) this.game.get('renderer')?.flash?.('#ffb060', 0.22 * (1 - d / 22), 0.35);
      this.game.get('cameraRig')?.shakeAt?.(pos, 0.35, 22);
    }
  }

  _onFlareTick(b, dt) {
    if (dt <= 0) return;
    const F = COMBAT.flare;
    const fade = 1 - clamp((b.age / b.duration - 0.78) / 0.22, 0, 1);
    if (fade <= 0) return;
    b.tick = (b.tick || 0) - dt;
    const flush = b.tick <= 0;
    if (flush) b.tick = COMBAT.beam.tickInterval * 1.5;
    const center = _v2.copy(b.position); center.y += 0.9;
    for (const e of this.queryRadius(center, b.radius)) {
      e._acc.flare += F.dps * this._dmgMul('flare') * fade * dt;
      e.inLight = Math.max(e.inLight, 0.8 * fade);
      if ((e.status.scared || 0) < 1) this.applyStatus(e, 'scared', 1.2, b.position);
      if (flush && e._acc.flare > 0.05) { const a = e._acc.flare; e._acc.flare = 0; this.damage(e, a, { type: 'light', source: 'flare', dot: true }); }
    }
  }

  // =================================================================== status + knockback
  _updateEntities(dt) {
    const S = COMBAT.status, K = COMBAT.knock, world = this.game.get('world');
    const t = this.game.time;
    for (const e of this.entities) {
      if (e.dead) continue;
      const s = e.status;
      e.inLight = Math.max(0, (e.inLight || 0) - dt * 3);
      if (s.burning > 0) {
        s.burning = Math.max(0, s.burning - dt);
        e._acc.burn += S.burning.dps * dt;
        e._acc.burnT -= dt;
        if (Math.random() < dt * 9) this.sparks?.emit(this.center(e, _v1), 1, { color: '#ffb048', speed: 1, up: 2.2, life: 0.7, size: 0.13, gravity: -2.5, drag: 1.5, spread: e.radius * 0.7 });
        if (e._acc.burnT <= 0 || s.burning <= 0) {
          e._acc.burnT = 0.5;
          if (e._acc.burn > 0.05) { const a = e._acc.burn; e._acc.burn = 0; this.damage(e, a, { type: S.burning.type, source: 'burn', dot: true }); if (e.dead) continue; }
        }
      }
      if (s.stunned > 0) {
        s.stunned = Math.max(0, s.stunned - dt);
        if (Math.random() < dt * 6) {
          const a = t * 6 + Math.random() * 6.28;
          this.sparks?.emit(_v1.set(e.position.x + Math.cos(a) * 0.35, e.position.y + e.height + 0.15, e.position.z + Math.sin(a) * 0.35), 1, { color: '#ffe680', speed: 0.3, up: 0.2, life: 0.4, size: 0.11, gravity: 0, drag: 2 });
        }
      }
      if (s.scared > 0) s.scared = Math.max(0, s.scared - dt);
      for (const k of ['burning', 'stunned', 'scared']) {
        const on = s[k] > 0;
        if (e[k] && !on) this.game.events.emit('combat:statusEnd', { target: e.ref ?? e, entity: e, status: k });
        e[k] = on;
      }
      // built-in knockback integration
      if (e.knock.lengthSq() > 0.0004) {
        e.position.addScaledVector(e.knock, dt);
        if (world?.resolveCollision) world.resolveCollision(e.position, e.radius);
        if (e.object && e.object.position !== e.position) e.object.position.copy(e.position);
        e.knock.multiplyScalar(Math.exp(-K.friction * dt));
      } else e.knock.set(0, 0, 0);
    }
    for (const d of this.dummies) d.update?.(dt, t);
  }

  // =================================================================== ramming
  _ramDamage(e, p) {
    const R = COMBAT.ram;
    if (!e || e.dead || e.team === 'player' || e.rammable === false) return;
    const now = this.game.time;
    if ((this._sweepCd.get(e) || -1) > now) return;
    this._sweepCd.set(e, now + 0.6);
    const speed = p.speed ?? 0;
    if (speed < R.minSpeed) return;
    const boosting = !!(p.vehicle?.boosting);
    const base = p.damage ?? Math.round(speed * (boosting ? 5 : 3.5));
    const fwd = p.forward ? _v1.copy(p.forward) : (p.velocity ? _v1.copy(p.velocity).normalize() : _v1.set(0, 0, 1));
    fwd.y = 0; fwd.normalize();
    const side = _v2.set(e.position.x - p.position.x, 0, e.position.z - p.position.z).normalize();
    const kb = fwd.clone().multiplyScalar(0.75).addScaledVector(side, 0.45).normalize().multiplyScalar(speed * R.knockbackPerSpeed);
    kb.y = speed * R.lift;
    const amt = this.damage(e, base * R.damageMul * this.mods.ram * this.mods.damage, {
      type: 'physical', source: 'ram', crit: R.critWhenBoosting && boosting, knockback: kb, stun: R.stun,
      position: this.center(e), attacker: p.vehicle,
    });
    if (amt > 0) this.game.events.emit('combat:ram', { target: e.ref ?? e, entity: e, amount: amt, speed, position: this.center(e) });
  }

  _onRam(p = {}) {
    if (p.kind !== 'enemy' || !p.target) return;
    const e = this.find(p.target);
    if (e) this._ramDamage(e, p);
  }

  _onSweep(p = {}) {
    if (!p.position || (p.speed ?? 0) < COMBAT.ram.minSpeed) return;
    const r = p.radius ?? 0.9;
    for (const e of this.entities) {
      if (e.dead || e.team === 'player' || e.rammable === false) continue;
      const dx = e.position.x - p.position.x, dz = e.position.z - p.position.z;
      const rr = r + e.radius;
      if (dx * dx + dz * dz > rr * rr) continue;
      if (Math.abs(e.position.y - (p.position.y - 0.5)) > 2.5) continue;
      if (p.velocity) {
        const approach = (dx * p.velocity.x + dz * p.velocity.z) / (Math.hypot(dx, dz) || 1);
        if (approach < 1.5) continue;
      }
      this._ramDamage(e, { ...p, target: e, kind: 'enemy' });
    }
  }

  // =================================================================== target lock
  /** Best target in front of `from` (default: player + camera direction). */
  findTarget({ from, dir, range = COMBAT.lock.range, cone = COMBAT.lock.cone, exclude = null } = {}) {
    const p = this.game.get('player');
    const origin = from || p?.position;
    if (!origin) return null;
    let d = dir;
    if (!d) { d = _v2; if (this.game.camera) this.game.camera.getWorldDirection(d); else d.copy(p?.forward || _v3.set(0, 0, 1)); }
    const fx = d.x, fz = d.z, fl = Math.hypot(fx, fz) || 1;
    let best = null, bestScore = Infinity;
    for (const e of this.entities) {
      if (e.dead || e.team === 'player' || e === exclude || e.lockable === false) continue;
      const dx = e.position.x - origin.x, dz = e.position.z - origin.z;
      const dist = Math.hypot(dx, dz);
      if (dist > range) continue;
      const ang = dist > 0.01 ? Math.acos(clamp((dx * fx + dz * fz) / (dist * fl), -1, 1)) / DEG : 0;
      if (ang > cone) continue;
      const score = dist / range + (ang / cone) * 1.3 + (e.boss ? -0.4 : 0);
      if (score < bestScore) { bestScore = score; best = e; }
    }
    return best;
  }

  lockOn(target) {
    const e = this.find(target);
    if (!e || e.dead) return false;
    this.lockTarget = e; this.state.locked = true;
    this.game.get('cameraRig')?.lockOn?.(e);
    this.game.events.emit('combat:lock', { target: e.ref ?? e, entity: e });
    this.game.events.emit('sfx', { name: 'lock_on', volume: 0.5 });
    return true;
  }

  clearLock() {
    if (!this.lockTarget) return;
    this.lockTarget = null; this.state.locked = false;
    this.game.get('cameraRig')?.clearLockOn?.();
    this.game.events.emit('combat:unlock', {});
  }

  toggleLock() {
    if (this.lockTarget) { this.clearLock(); this.game.events.emit('sfx', { name: 'lock_off', volume: 0.4 }); return null; }
    const t = this.findTarget();
    if (t) this.lockOn(t);
    return t;
  }

  /** Switch to the next target left (dir < 0) or right (dir > 0) of the current one. */
  cycleTarget(dir = 1) {
    const p = this.game.get('player');
    if (!p) return null;
    const cam = this.game.camera;
    const f = _v2; if (cam) cam.getWorldDirection(f); else f.copy(p.forward);
    const right = _v3.set(-f.z, 0, f.x);
    const cur = this.lockTarget;
    const curX = cur ? (cur.position.x - p.position.x) * right.x + (cur.position.z - p.position.z) * right.z : 0;
    let best = null, bestDx = Infinity;
    for (const e of this.entities) {
      if (e.dead || e.team === 'player' || e === cur) continue;
      if (e.position.distanceTo(p.position) > COMBAT.lock.range) continue;
      const x = (e.position.x - p.position.x) * right.x + (e.position.z - p.position.z) * right.z;
      const dx = (x - curX) * Math.sign(dir || 1);
      if (dx > 0 && dx < bestDx) { bestDx = dx; best = e; }
    }
    if (best) this.lockOn(best);
    return best;
  }

  // =================================================================== light queries (for Schatten AI)
  /** Extra light at `pos` from combat sources (beam cone, flare bursts): 0..~1.5 */
  lightAt(pos) {
    let l = 0;
    const b = this.beam;
    if (b.active) {
      const c = _v1.copy(pos).sub(b.origin);
      const d = c.dot(b.dir);
      if (d > 0 && d < b.length) {
        const perp = _v3.copy(c).addScaledVector(b.dir, -d).length();
        const r = d * Math.tan(COMBAT.beam.angle * DEG) + 0.3;
        if (perp < r) l = Math.max(l, 1.5 * (1 - perp / r * 0.5));
      }
    }
    for (const fb of this.flareMgr?.bursts || []) {
      const d = fb.position.distanceTo(pos);
      if (d < fb.radius * 1.4) l = Math.max(l, 1.2 * (1 - d / (fb.radius * 1.4)));
    }
    return l;
  }

  /** Beam snapshot for AI: {active, origin, direction, range, angle (rad half-angle), intensity} */
  getBeam() {
    const b = this.beam;
    return { active: b.active, origin: b.origin, direction: b.dir, range: b.length, angle: b.angle, intensity: b.intensity };
  }

  /** Burning flare areas: [{position, radius, intensity, remaining, active}] */
  getFlares() {
    return (this.flareMgr?.bursts || []).map((fb) => ({ position: fb.position, radius: fb.radius * 1.4, intensity: 3.5, remaining: fb.duration - fb.age, active: true }));
  }

  /** Active combat light sources: [{kind:'beam'|'flare', position, direction?, range, angle?, radius?}] */
  lightSources() {
    const out = [];
    if (this.beam.active) out.push({ kind: 'beam', position: this.beam.origin.clone(), direction: this.beam.dir.clone(), range: this.beam.length, angle: COMBAT.beam.angle });
    for (const fb of this.flareMgr?.bursts || []) out.push({ kind: 'flare', position: fb.position.clone(), radius: fb.radius, remaining: fb.duration - fb.age });
    return out;
  }

  // =================================================================== dummies
  spawnDummy(pos, opts = {}) {
    let p = pos;
    if (!p) {
      const pl = this.game.get('player');
      const f = pl?.forward || new THREE.Vector3(0, 0, 1);
      const base = pl?.position || new THREE.Vector3();
      p = base.clone().addScaledVector(f, 4);
    }
    const d = createDummy(this.game, this, p instanceof THREE.Vector3 ? p : new THREE.Vector3(p.x, p.y || 0, p.z), opts);
    if (d) {
      d.persistent = false;
      // face the player
      const pl = this.game.get('player');
      if (pl?.position && opts.yaw == null) d.object.rotation.y = Math.atan2(pl.position.x - d.position.x, pl.position.z - d.position.z);
      this.dummies.push(d);
    }
    return d;
  }

  clearDummies() { for (const d of this.dummies) d.remove(); this.dummies.length = 0; }

  // =================================================================== lifecycle
  reset() {
    const st = this.state;
    st.oil = st.maxOil; st.flares = Math.min(COMBAT.flare.start, st.maxFlares);
    this.beam.active = false; st.beam = false; this.beam.forced = false;
    this.combo.count = 0; st.combo = 0; st.comboMultiplier = 1;
    this.flareMgr?.clear();
    this.clearLock();
  }

  init() {
    const g = this.game;
    const quality = g.get('renderer')?.quality || 'medium';
    if (g.scene) {
      this.sparks = new Sparks(g.scene, quality === 'low' ? 256 : 448);
      this.beamVis = new BeamVisual(g.scene, COMBAT.beam, quality);
      const world = () => g.get('world');
      this.flareMgr = new FlareManager(g.scene, COMBAT.flare, {
        ground: (x, z) => world()?.groundHeight?.(x, z) ?? 0,
        raycast: (a, b) => { const w = world(); if (!w?.raycastBlocking) return null; const h = w.raycastBlocking(a, b); return h && h.distance > 0.01 ? h : null; },
        sparks: this.sparks,
        onBurst: (b) => this._onFlareBurst(b),
        onTick: (b, dt) => this._onFlareTick(b, dt),
        onBounce: (pos, speed) => { if (speed > 2) g.events.emit('sfx', { name: 'flare_bounce', position: pos.clone(), volume: Math.min(0.6, speed / 12) }); },
      }, quality);
    }
    this.numbers = new DamageNumbers(g);
    const ev = g.events;
    this._offs = [
      ev.on('player:attack', (p) => this._onAttack(p)),
      ev.on('vehicle:ram', (p) => this._onRam(p)),
      ev.on('vehicle:sweep', (p) => this._onSweep(p)),
      ev.on('combat:damage', (p = {}) => this.damage(p.target, p.amount, p)),
      ev.on('combat:damagePlayer', (p = {}) => this.damagePlayer(p.amount, p.source, p)),
      ev.on('combat:addFlares', (p = {}) => this.addFlares(p.amount ?? 1)),
      ev.on('combat:refillOil', (p = {}) => this.refillOil(p.amount ?? Infinity)),
      ev.on('combat:lockToggle', () => this.toggleLock()),
      ev.on('combat:spawnDummy', (p = {}) => this.spawnDummy(p.position, p)),
      ev.on('time:phase', (p = {}) => { if (p.phase === 'dawn' && p.prev) { this.addFlares(this.maxFlares); this.refillOil(); } }),
      ev.on('player:died', () => { this.setBeam(false); this.clearLock(); }),
      ev.on('player:respawn', () => { this.refillOil(); }),
      ev.on('game:new', () => this.reset()),
      ev.on('game:load', () => {
        const st = this.state;
        st.oil = clamp(+st.oil || 0, 0, st.maxOil || COMBAT.oil.max); st.flares = clamp(st.flares | 0, 0, st.maxFlares);
        st.beam = false; this.beam.active = false;
      }),
      ev.on('mode', ({ mode } = {}) => { if (mode !== 'playing') { this.beam.forced = false; } }),
    ];
  }

  update(dt, raw) {
    const g = this.game;
    const playing = g.state.mode === 'playing' && !g.paused && dt > 0;
    const player = g.get('player');
    const input = g.get('input');
    const st = this.state;
    if (this.combo.timer > 0 && dt > 0) {
      this.combo.timer -= dt;
      if (this.combo.timer <= 0) {
        if (this.combo.count >= 3) g.events.emit('combat:comboEnd', { count: this.combo.count });
        this.combo.count = 0; st.combo = 0; st.comboMultiplier = 1;
      }
    }
    if (this.flareCooldown > 0) this.flareCooldown -= dt;
    const F = COMBAT.flare;
    if (F.regenTime > 0 && st.flares < Math.min(F.start, st.maxFlares) && dt > 0) {
      this.flareRegen += dt;
      if (this.flareRegen >= F.regenTime) { this.flareRegen = 0; this.addFlares(1); }
    } else this.flareRegen = 0;

    if (this.beamVis) this._updateBeam(dt, playing, player);

    if (playing && player && !player.isDead && input) {
      if (input.pressed('flare')) this.throwFlare();
      if (input.codePressed?.('KeyT') || input.codePressed?.('Mouse1')) this.toggleLock();
      if (input.lastDevice === 'gamepad') {
        if (input.pressed('aim') && !this.lockTarget) { const t = this.findTarget(); if (t) { this.lockOn(t); this._padLock = true; } }
        if (input.released?.('aim') && this._padLock) { this._padLock = false; this.clearLock(); }
      }
      if (this.lockTarget && (input.codePressed?.('KeyZ'))) this.cycleTarget(-1);
      if (this.lockTarget && (input.codePressed?.('KeyX'))) this.cycleTarget(1);
    }
    if (this.lockTarget && (this.lockTarget.dead || !player || player.position.distanceTo(this.lockTarget.position) > COMBAT.lock.range * 1.8)) this.clearLock();
    // flare aim preview: while aiming with flares left
    if (this.flareMgr) {
      const aiming = playing && player && !player.isDead && st.flares > 0 && (input?.down?.('aim') || this._previewForced);
      if (aiming) {
        const o = _c.set(0, 0, 0), v = new THREE.Vector3();
        this._throwParams(player, o, v);
        this.flareMgr.showPreview(o, v, true, g.time);
      } else this.flareMgr.showPreview(null, null, false);
      this.flareMgr.update(dt, g.time);
    }
    if (dt > 0) this._updateEntities(dt);
    this.sparks?.update(dt);
    this.numbers?.update(g.paused ? 0 : raw);
  }

  dispose() {
    for (const off of this._offs || []) off();
    this.clearDummies();
    this.sparks?.dispose(); this.beamVis?.dispose(); this.flareMgr?.dispose(); this.numbers?.dispose();
  }
}

let combat = null;

export default {
  name: 'combat',
  order: 45,
  init(game) {
    combat = new Combat(game);
    combat.init();
    game.provide('combat', combat);
  },
  update(dt, game, raw) { combat?.update(dt, raw ?? dt); },
  dispose() { combat?.dispose(); combat = null; },
};
