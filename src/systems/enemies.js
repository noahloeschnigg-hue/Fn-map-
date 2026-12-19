// Enemies system (order 50, service 'enemies'): the Schatten. Night spawning + waves, AI, boss, rewards.
// See docs/systems/enemies.md for the public API.
import * as THREE from 'three';
import { TYPES, TYPE_IDS, difficultyScale, nightScale } from '../enemies/types.js';
import { EnemyBatches } from '../enemies/batches.js';
import { EnemyFX } from '../enemies/fx.js';
import { FlowField, SpatialHash, PathQueue } from '../enemies/nav.js';
import { LightField } from '../enemies/light.js';
import { Projectiles } from '../enemies/projectiles.js';
import { createEnemy, updateEnemy, stopEating, setState } from '../enemies/ai.js';
import { initBoss, updateBoss } from '../enemies/boss.js';
import { poseEnemy } from '../enemies/anim.js';
import { composeWave, isBossNight, wavesForNight } from '../enemies/waves.js';

const _v = new THREE.Vector3(), _v2 = new THREE.Vector3();
const CAPS = { low: 26, medium: 40, high: 56 };
const rnd = (a, b) => a + Math.random() * (b - a);

class EnemyManager {
  constructor(game) {
    this.game = game;
    this.time = 0;
    this.list = [];            // all live + dying enemies
    this.pending = [];         // delayed spawns {type, pos, opts, t}
    this.hash = new SpatialHash(4);
    this.light = new LightField(game);
    this.projectiles = new Projectiles(this);
    this.extinguished = new Set();
    this.relightQueue = [];
    this.damageQueue = [];     // {e, amount, info, t} — events that may need fallback damage
    this.attackQueue = [];     // fallback melee from player:attack
    this.kills = 0; this.killsTonight = 0;
    this.night = { active: false, n: 0, wave: 0, waves: 0, timer: 0, boss: null, bossSpawned: false, startedAt: 0, lastWaveAt: 0, extra: 0 };
    this.lastNight = 0;
    this.boss = null;
    this._notifyT = {};
    this._flowT = 0; this._flowPos = new THREE.Vector3(1e9, 0, 0);
    this.playerPos = new THREE.Vector3();
    this.playerVel = new THREE.Vector3();
    this._lastPlayerPos = new THREE.Vector3();
    this.quality = 'medium';
  }

  // ---------------------------------------------------------------- setup
  ensureGraphics() {
    if (this.batches || !this.game.scene) return !!this.batches;
    this.quality = this.game.get('renderer')?.quality ?? 'medium';
    this.batches = new EnemyBatches(this.game.scene, this.game.get('materials'), this.quality);
    this.fx = new EnemyFX(this.game.scene, this.quality);
    return true;
  }
  setWorld(world) {
    this.world = world;
    this.nav = world?.navGrid ?? null;
    this.flow = this.nav ? new FlowField(this.nav, 60) : null;
    this.paths = new PathQueue(world, 2);
  }
  get cap() { return CAPS[this.quality] ?? 40; }
  groundAt(x, z) { const w = this.world; if (!w?.groundHeight) return 0; const y = w.groundHeight(x, z); return Number.isFinite(y) ? y : 0; }

  // ---------------------------------------------------------------- helpers for AI
  emit(type, payload) { this.game.events.emit(type, payload); }
  emitSfx(name, position, volume = 1) {
    this.emit('sfx', { name, position: position ? new THREE.Vector3(position.x, position.y, position.z) : undefined, volume });
  }
  notify(text, kind = 'enemy', throttleKey = null, throttle = 0) {
    if (throttleKey) { const t = this._notifyT[throttleKey] ?? -1e9; if (this.time - t < throttle) return; this._notifyT[throttleKey] = this.time; }
    this.emit('ui:notify', { text, kind });
  }
  edgeColor(e) { const c = e._edge || (e._edge = new THREE.Color(e.def.edge)); return [c.r * 1.6, c.g * 1.6, c.b * 1.6]; }
  countAlive(filter) { let n = 0; for (const e of this.list) if (e.alive && (!filter || filter(e))) n++; return n; }
  claimAttackSlot(e, group = 'melee') {
    const max = group === 'air' ? 2 : 4;
    let n = 0;
    for (const o of this.list) if (o !== e && o.alive && o.state === 'attack' && (group === 'air') === !!o.def.flying) n++;
    return n < max;
  }
  hitPlayer(e, amount, opts = {}) {
    const p = this.game.get('player');
    amount = Math.max(1, Math.round(amount));
    if (this.game.state.player?.dead || p?.isDead) return false;
    const src = opts.from ? { position: new THREE.Vector3().copy(opts.from), name: e?.name, enemy: e } : e;
    let ok = false;
    const combat = this.game.get('combat');
    if (combat?.damagePlayer) ok = combat.damagePlayer(amount, src, { source: 'enemy', type: 'shadow' }) > 0;
    else if (p?.damage) ok = p.damage(amount, src);
    else { this.emit('player:damage', { amount, source: src }); ok = true; }
    if (ok) {
      this.emit('enemy:attackHit', { enemy: e, amount, position: e?.position?.clone?.(), knock: opts.knock ?? 0 });
    }
    return ok;
  }

  // ---------------------------------------------------------------- lanterns
  findLanternFor(e) {
    if ((e._lsT ?? 0) > this.time) return null;
    e._lsT = this.time + 1.5;
    const env = this.game.get('environment');
    if (!env?.lanternsNear) return null;
    let best = null, bd = Infinity;
    for (const l of env.lanternsNear(e.position, 60)) {
      if (!l.enabled || l.castLight === false || l._vspEater || l.alwaysOn) continue;
      const d = Math.hypot(l.position.x - e.position.x, l.position.z - e.position.z);
      if (d < bd) { bd = d; best = l; }
    }
    return best;
  }
  lanternStandPoint(l) {
    if (this.nav) {
      const c = this.nav.nearestWalkable(l.position.x, l.position.z, 3);
      if (c) { const p = this.nav.cellToWorld(c[0], c[1]); return { x: p.x + (l.position.x - p.x) * 0.3, z: p.z + (l.position.z - p.z) * 0.3 }; }
    }
    return { x: l.position.x, z: l.position.z };
  }
  extinguishLantern(l, e) {
    l.setEnabled?.(false);
    l._vspEater = null;
    this.extinguished.add(l);
    (e.eatenList || (e.eatenList = [])).push(l);
    const p = l.position;
    this.fx.burst(p, { count: 24, radius: 0.3, up: 1, color: [2.6, 1.4, 0.4], smoke: 0.7 });
    this.emitSfx('lantern_out', p, 1);
    this.emit('enemy:lanternOut', { lantern: l, enemy: e, position: p.clone(), total: this.extinguished.size });
    this.emit('vfx', { type: 'smoke', position: p.clone(), amount: 0.6 });
    this.notify(`Eine Laterne ist erloschen! (${this.extinguished.size})`, 'warning', 'lantern', 4);
  }
  relightLantern(l, delay = 0) {
    if (!l) return;
    if (delay > 0) { this.relightQueue.push({ l, t: delay }); return; }
    l.setEnabled?.(true);
    if (l._vspBaseIntensity !== undefined) l.setIntensity?.(l._vspBaseIntensity);
    this.extinguished.delete(l);
    if (this.fx) this.fx.burst(l.position, { count: 10, radius: 0.2, up: 0.5, color: [2.6, 1.6, 0.6], smoke: 0 });
    this.emit('enemy:lanternRelit', { lantern: l, position: l.position.clone(), total: this.extinguished.size });
  }
  relightAll(stagger = 0.08) { let i = 0; for (const l of [...this.extinguished]) this.relightLantern(l, 0.5 + i++ * stagger); }

  // ---------------------------------------------------------------- spawning
  mods(type) {
    const st = this.game.state;
    const diff = difficultyScale(st.difficulty ?? st.settings?.difficulty ?? st.director?.difficulty);
    const ns = nightScale(this.night.n || st.night || 1);
    return { hp: diff.hp * ns.hp, dmg: diff.dmg * ns.dmg, reward: ns.reward, speed: 0.95 + 0.05 * diff.aggression };
  }
  findSpawnNear(center, minR, maxR, tries = 18) {
    const nav = this.nav;
    for (let i = 0; i < tries; i++) {
      const a = Math.random() * Math.PI * 2, r = rnd(minR, maxR);
      const x = center.x + Math.cos(a) * r, z = center.z + Math.sin(a) * r;
      if (nav && !nav.isWalkable(x, z)) continue;
      if (this.world?.isWater?.(x, z)) continue;
      if (this.flow?.valid && this.flow.costAt(x, z) === Infinity && Math.hypot(x - this.flow.goal.x, z - this.flow.goal.z) < 110) continue;
      return { x, z };
    }
    return null;
  }
  /** Pick a spawn location for night waves: lairs ~20–60 m away, preferring out-of-view spots. */
  findSpawnPoint(minR = 20, maxR = 55) {
    const pp = this.playerPos, cam = this.game.camera;
    const fwd = cam ? cam.getWorldDirection(_v2).setY(0).normalize() : null;
    const lairs = this.world?.spawnPoints?.enemyLairs ?? [];
    const cands = [];
    for (const l of lairs) {
      const p = l.position ?? l; const d = Math.hypot(p.x - pp.x, p.z - pp.z);
      if (d < minR || d > maxR) continue;
      let score = Math.random();
      if (fwd) { const dot = ((p.x - pp.x) * fwd.x + (p.z - pp.z) * fwd.z) / d; if (dot > 0.5) score -= 0.5; }
      cands.push({ p, score });
    }
    cands.sort((a, b) => b.score - a.score);
    for (const c of cands.slice(0, 4)) { const s = this.findSpawnNear(c.p, 0, 5, 8); if (s) return s; }
    for (let i = 0; i < 4; i++) {
      const s = this.findSpawnNear(pp, minR, maxR - 10, 10);
      if (s && fwd) { const d = Math.hypot(s.x - pp.x, s.z - pp.z); if (((s.x - pp.x) * fwd.x + (s.z - pp.z) * fwd.z) / d > 0.6 && i < 3) continue; }
      if (s) return s;
    }
    return { x: pp.x + rnd(-20, 20), z: pp.z + rnd(-20, 20) };
  }

  spawn(type, pos, opts = {}) {
    if (!TYPES[type]) { console.warn('[enemies] unknown type', type); return null; }
    if (!this.ensureGraphics()) return null;
    if (opts.delay > 0) { this.pending.push({ type, pos: pos ? { x: pos.x, y: pos.y, z: pos.z } : null, opts: { ...opts, delay: 0 }, t: opts.delay }); return null; }
    const isBoss = !!TYPES[type].boss;
    if (!isBoss && !opts.force && this.countAlive((e) => !e.isBoss) >= this.cap) return null;
    if (isBoss && this.boss?.alive) return this.boss;
    const p = pos ? { x: pos.x, z: pos.z } : this.findSpawnPoint();
    const y = this.groundAt(p.x, p.z);
    const e = createEnemy(type, { x: p.x, y, z: p.z }, this.mods(type), this);
    if (opts.hp) { e.hp = e.maxHp = opts.hp; e.lastHp = e.hp; }
    e.summoned = !!opts.summoned;
    const pp = this.playerPos; e.yaw = Math.atan2(pp.x - p.x, pp.z - p.z);
    this.list.push(e);
    this.batches.type(type);
    // rise effects
    const r = Math.max(0.9, e.radius * 1.9);
    this.fx.pool(p.x, y, p.z, r, e.riseTime + 0.4, isBoss ? '#ff5a3a' : e.def.edge, 1.0);
    this.fx.column(p.x, y, p.z, r * 0.8, e.def.flying ? 6 : e.height * 1.5 + 1, e.riseTime + 0.3);
    this.emitSfx(isBoss ? 'boss_spawn' : 'shadow_spawn', { x: p.x, y, z: p.z }, isBoss ? 1.4 : 0.6);
    if (isBoss) {
      initBoss(e);
      this.boss = e;
      this.fx.burst({ x: p.x, y, z: p.z }, { count: 80, radius: 3, up: 5, color: [2.5, 0.6, 0.3] });
      this.emit('boss:spawn', { boss: e, name: e.name, title: e.title, hp: e.hp, maxHp: e.maxHp, phases: 3 });
      this.emit('camera:shake', { strength: 0.5, duration: 2.5 });
      this.emit('renderer:flash', { color: '#ff3a1a', strength: 0.3, duration: 0.8 });
      this.notify('Der Nachtkönig erhebt sich!', 'boss');
    }
    this.registerCombat(e);
    this.emit('enemy:spawn', { enemy: e, type, position: e.position.clone() });
    return e;
  }
  registerCombat(e) {
    const c = this.game.get('combat');
    if (!c || e._combatReg) return;
    try {
      const fn = c.register ?? c.addDamageable ?? c.addTarget ?? c.registerTarget;
      if (typeof fn === 'function') { fn.call(c, e); e._combatReg = true; }
    } catch (err) { console.warn('[enemies] combat register failed', err); }
  }
  unregisterCombat(e) {
    const c = this.game.get('combat');
    if (!c || !e._combatReg) return;
    try { const fn = c.unregister ?? c.removeDamageable ?? c.removeTarget ?? c.unregisterTarget; if (typeof fn === 'function') fn.call(c, e); } catch { /* ignore */ }
    e._combatReg = false;
  }

  // ---------------------------------------------------------------- damage / death
  /** Shield (Wächter, frontal) + boss vulnerability. Returns the amount that should reach hp. */
  _mitigate(e, amount, from, info) {
    if (e.shield > 0 && from && info.kind !== 'light' && info.type !== 'light' && !info.ignoreShield) {
      const dx = from.x - e.position.x, dz = from.z - e.position.z, d = Math.hypot(dx, dz) || 1;
      const facing = (Math.sin(e.yaw) * dx + Math.cos(e.yaw) * dz) / d;
      if (facing > 0.25) {
        const absorbed = amount * 0.85;
        e.shield = Math.max(0, e.shield - absorbed * ((info.kind ?? info.source) === 'ram' ? 1.5 : 1));
        amount -= absorbed;
        e.shieldFlash = 1;
        this.emitSfx('shield_block', e.position, 0.8);
        const sp = _v.set(e.position.x + Math.sin(e.yaw) * 0.9, e.position.y + 1.3, e.position.z + Math.cos(e.yaw) * 0.9);
        this.fx?.burst(sp, { count: 6, radius: 0.3, up: 1, color: [0.6, 0.8, 2.5], smoke: 0 });
        if (e.shield <= 0) {
          this.emitSfx('shield_break', e.position, 1);
          this.fx?.burst(sp, { count: 30, radius: 0.6, up: 2.5, color: [0.6, 0.8, 2.5] });
          this.emit('enemy:shieldBreak', { enemy: e, position: e.position.clone() });
          this.emit('camera:shake', { strength: 0.25, duration: 0.25 });
          this.notify('Schild gebrochen!', 'combat', 'shield', 2);
          e.staggerAcc = e.def.staggerThreshold;
        }
      }
    }
    if (e.isBoss) amount *= e.vulnerableMul ?? 1;
    return amount;
  }
  /** Visual / AI reaction to a hit (flash, sparks, provocation, stagger). hp is already reduced. */
  _react(e, amount, from, info) {
    e.lastHp = e.hp; e.hit = 1; e.lastDamageTime = this.time;
    e.provokedT = 6;
    if (!info.dot) e.staggerAcc += amount;
    else e.hit = Math.max(e.hit, 0.35);
    const hy = e.position.y + e.height * 0.55;
    if (this.fx && !info.dot) for (let i = 0; i < 5; i++) this.fx.mote(e.position.x, hy, e.position.z, rnd(-3, 3), rnd(0, 3), rnd(-3, 3), 0.1, rnd(0.25, 0.5), this.edgeColor(e), 1.2, -4);
    if (e.hp > 0 && e.staggerAcc >= e.def.staggerThreshold && e.state !== 'rise' && e.state !== 'phase') {
      e.staggerAcc = 0;
      if (e.state === 'eat') stopEating(e, this.ctx, false);
      if (e.tele) { e.tele.dead = true; e.tele = null; }
      if (e.isBoss) { if (e.teles) for (const t of e.teles) t.dead = true; e.atk = null; e.dissolve = 0; }
      setState(e, 'stagger');
      if (from && !e.isBoss && !info.knockback) {
        const dx = e.position.x - from.x, dz = e.position.z - from.z, d = Math.hypot(dx, dz) || 1;
        const kb = ((info.kind ?? info.source) === 'ram' ? 9 : 4) / Math.max(0.6, Math.sqrt(e.def.mass));
        e.velocity.x = (dx / d) * kb; e.velocity.z = (dz / d) * kb;
      }
      this.emitSfx(e.isBoss ? 'boss_stagger' : 'shadow_hurt', e.position, 0.7);
    }
  }
  /**
   * Public damage entry (enemy.damage / service.damage / fallbacks). Routed through the combat system when the
   * enemy is registered there (damage numbers, crits, combat:hit / combat:kill), else applied directly.
   */
  damageEnemy(e, amount, info = {}) {
    amount = Number(amount);
    if (!e || !e.alive || !(amount > 0)) return false;
    if (typeof info !== 'object' || info === null) info = { source: info };
    if (e.invulnerable || (e.state === 'rise' && e.stateT < e.riseTime * 0.35)) { e.hit = Math.max(e.hit, 0.3); return false; }
    const from = info.from ?? info.origin ?? info.attacker?.position ?? info.source?.position ?? info.position ?? this.playerPos;
    amount = this._mitigate(e, amount, from, info);
    const combat = this.game.get('combat');
    if (combat?.damage && e._combatReg) {
      e._mitigated = true;
      let applied = 0;
      try { applied = combat.damage(e, amount, { type: info.type ?? (info.kind === 'light' ? 'light' : 'physical'), source: info.kind ?? info.source ?? 'enemies', position: info.position, attacker: info.attacker, knockback: info.knockbackVec, crit: info.crit, noVariance: info.noVariance }); }
      finally { e._mitigated = false; }
      return applied > 0;
    }
    e.hp -= amount;
    this._react(e, amount, from, info);
    if (e.hp <= 0) this.kill(e, info);
    return true;
  }
  /** combat system → enemy.onHit(info). Applies shield / boss multipliers for hits that did not come through damageEnemy. */
  onCombatHit(e, info = {}) {
    const attackerPos = info.attacker?.position ?? (info.source === 'melee' || info.source === 'ram' ? this.playerPos : null) ?? this.playerPos;
    if (!e._mitigated && info.amount > 0) {
      const want = this._mitigate(e, info.amount, attackerPos, { kind: info.source, type: info.type });
      e.hp = Math.min(e.maxHp, Math.max(0, e.hp + (info.amount - want)));
      if (e.hp <= 0 && !info.killed) { /* combat decides the kill */ }
    }
    this._react(e, info.amount ?? 0, attackerPos, { kind: info.source, type: info.type, dot: info.dot, knockback: info.knockback });
  }
  /** combat system → enemy.onDeath(payload). */
  onCombatDeath(e, payload = {}) {
    e._killReported = true;
    this.kill(e, { kind: payload.source, type: payload.type, crit: payload.crit, fromCombat: true });
  }
  /** combat knockback (Vector3, m/s): turns into velocity; strong hits stagger. */
  knockback(e, kb) {
    if (!kb || e.isBoss || !e.alive) return;
    const m = Math.sqrt(e.def.mass);
    e.velocity.x += kb.x / m; e.velocity.z += kb.z / m;
    if (e.def.flying && kb.y) e.position.y += kb.y * 0.05;
    if (Math.hypot(kb.x, kb.z) / m > 5 && e.state !== 'stagger' && e.state !== 'rise') {
      if (e.state === 'eat') stopEating(e, this.ctx, false);
      if (e.tele) { e.tele.dead = true; e.tele = null; }
      setState(e, 'stagger');
    }
  }
  kill(e, info = {}) {
    if (e._killed) return;
    e._killed = true;
    e.alive = false; e.dead = true; e.hp = 0;
    e.killedBy = info;
    if (e.state === 'eat' || e.lantern) stopEating(e, this.ctx, false);
    if (e.tele) { e.tele.dead = true; e.tele = null; }
    if (e.teles) for (const t of e.teles) t.dead = true;
    setState(e, 'dying');
    e.velocity.y = 0;
    if (!info.fromCombat) this.unregisterCombat(e); else e._combatReg = false;
    if (!info.silent) {
      this.fx.burst(_v.set(e.position.x, e.position.y + e.height * 0.5, e.position.z), { count: e.isBoss ? 120 : 26, radius: e.radius, up: 2.5, color: this.edgeColor(e) });
      this.emitSfx(e.isBoss ? 'boss_death' : 'shadow_death', e.position, e.isBoss ? 1.5 : 0.8);
      this.emit('vfx', { type: 'shadowDeath', position: e.position.clone(), color: e.def.edge, scale: e.scale * (e.isBoss ? 4 : 1) });
      // Lampenfresser: swallowed light bursts free and relights the lanterns it ate
      if (e.eatenList?.length) {
        for (const l of e.eatenList) {
          if (!this.extinguished.has(l)) continue;
          const life = 0.6;
          for (let i = 0; i < 8; i++) this.fx.mote(e.position.x, e.position.y + 1.6, e.position.z, (l.position.x - e.position.x) / life + rnd(-1, 1), (l.position.y - e.position.y - 1.6) / life + rnd(-1, 1), (l.position.z - e.position.z) / life + rnd(-1, 1), 0.14, life, [2.6, 1.5, 0.5], 1.3, 0);
          this.relightLantern(l, 0.6);
        }
        this.notify('Das gestohlene Licht kehrt zurück!', 'success', 'relit', 3);
      }
      this._pendingKills = this._pendingKills || [];
      this._pendingKills.push(e);
    }
  }
  /** Rewards + kill events are emitted one frame later so a combat system that reports the kill itself is not duplicated. */
  flushKills() {
    if (!this._pendingKills?.length) return;
    const list = this._pendingKills; this._pendingKills = [];
    for (const e of list) {
      this.kills++; this.killsTonight++;
      const payload = { source: 'enemies', target: e, enemy: e, type: e.type, position: e.position.clone(), xp: e.xp, money: e.money, boss: e.isBoss, by: e.killedBy };
      if (!e._killReported) this.emit('combat:kill', payload);
      this.emit('enemy:killed', payload);
      this.award(e);
      if (e.isBoss) {
        this.emit('boss:defeated', { boss: e, night: this.night.n, xp: e.xp, money: e.money });
        this.notify('Der Nachtkönig ist besiegt!', 'boss');
        this.emit('camera:shake', { strength: 0.8, duration: 2 });
        this.emit('renderer:flash', { color: '#ffd28a', strength: 0.5, duration: 1.2 });
        this.boss = null;
        // his minions dissolve with him
        for (const o of this.list) if (o.alive && o.summoned) { o.burnDeath = true; this.kill(o, { silent: true }); }
      }
    }
  }
  award(e) {
    const prog = this.game.get('progression');
    if (prog?.handlesEnemyRewards) return;
    const money = e.money | 0, xp = e.xp | 0;
    if (prog) {
      try {
        if (money) { if (typeof prog.addMoney === 'function') prog.addMoney(money, 'Schatten'); else if (typeof prog.earn === 'function') prog.earn(money, 'Schatten'); else this._moneyFallback(money); }
      } catch (err) { console.warn('[enemies] reward failed', err); }
      // xp: progression is expected to award XP from combat:kill {xp}
      return;
    }
    if (money) this._moneyFallback(money);
    if (xp) { this.game.state.xp = (this.game.state.xp || 0) + xp; this.emit('xp:gain', { amount: xp, source: 'enemy' }); }
  }
  _moneyFallback(money) {
    const st = this.game.state;
    st.money = (st.money || 0) + money;
    this.emit('money:change', { amount: money, total: st.money, reason: 'Schatten' });
  }

  /** Dissolve everything (dawn / clear). burn = orange sunlight burn-off. */
  dissolveAll(burn = true) {
    let i = 0;
    for (const e of this.list) {
      if (!e.alive) continue;
      e.burnDeath = burn;
      const delay = i++ * 0.04;
      e.alive = false; e.dead = true; e._killed = true;
      if (e.state === 'eat' || e.lantern) stopEating(e, this.ctx, false);
      if (e.tele) e.tele.dead = true;
      if (e.teles) for (const t of e.teles) t.dead = true;
      setState(e, 'dying'); e.stateT = -delay;
      this.unregisterCombat(e);
    }
    this.projectiles.clear();
    this.pending.length = 0;
    if (this.boss) this.boss = null;
  }
  clear() {
    for (const e of this.list) { this.unregisterCombat(e); if (e.lantern) stopEating(e, this.ctx, false); }
    this.list.length = 0; this.pending.length = 0;
    this.projectiles.clear(); this.paths?.clear(); this.fx?.clear(); this.light.clear();
    this.boss = null;
  }

  // ---------------------------------------------------------------- night director
  startNight(n) {
    n = Math.max(1, Math.round(n || this.game.get('environment')?.day || (this.lastNight + 1)));
    if (this.night.active && this.night.n === n) return false;
    this.ensureGraphics();
    const boss = isBossNight(n);
    Object.assign(this.night, { active: true, n, wave: 0, waves: wavesForNight(n), timer: 4, boss, bossSpawned: false, startedAt: this.time, lastWaveAt: this.time, extra: 0 });
    this.lastNight = n; this.killsTonight = 0;
    this.game.state.night = n;
    this.notify(boss ? `Die Lange Nacht ${n} – der Nachtkönig naht!` : `Nacht ${n} – die Schatten erwachen`, boss ? 'boss' : 'night');
    this.emitSfx(boss ? 'boss_night' : 'night_start', null, 1);
    this.emit('enemies:nightStart', { night: n, boss, waves: this.night.waves });
    if (!this.game.get('director')) this.emit('night:start', { night: n, source: 'enemies' });
    return true;
  }
  endNight(survived = true) {
    if (!this.night.active) return false;
    const n = this.night.n;
    this.night.active = false;
    const bossAlive = !!this.boss?.alive;
    if (bossAlive) this.notify('Der Nachtkönig weicht vor der Morgensonne zurück …', 'boss');
    this.dissolveAll(true);
    if (bossAlive) this.emit('boss:fled', { night: n });
    this.relightAll();
    this.emit('enemies:nightEnd', { night: n, survived, kills: this.killsTonight, lanternsOut: this.extinguished.size, bossDefeated: this.night.boss && !bossAlive && this.night.bossSpawned });
    if (!this.game.get('director')) this.emit('night:end', { night: n, survived, source: 'enemies' });
    return true;
  }
  updateNight(dt) {
    const N = this.night;
    if (!N.active) return;
    N.timer -= dt;
    const alive = this.countAlive((e) => !e.isBoss);
    // boss
    if (N.boss && !N.bossSpawned && this.time - N.startedAt > 12) {
      N.bossSpawned = true;
      const s = this.findSpawnNear(this.playerPos, 12, 18) || this.findSpawnPoint(12, 25);
      this.spawn('nachtkoenig', { x: s.x, y: 0, z: s.z });
    }
    const bossUp = !!this.boss?.alive;
    // accelerate the next wave when the town has gone quiet
    if (alive <= 2 && this.time - N.lastWaveAt > 10 && N.timer > 3) N.timer = 3;
    if (N.timer > 0) return;
    const env = this.game.get('environment');
    if (N.wave >= N.waves) {
      // after the scripted waves: small trickle until dawn; without a day/night clock end the night when cleared
      if (!env) { if (alive === 0 && !bossUp && !this.pending.length) this.endNight(true); else N.timer = 2; return; }
      N.extra++;
    }
    if (alive >= this.cap * 0.8) { N.timer = 3; return; }
    N.wave++;
    N.lastWaveAt = this.time;
    const diff = difficultyScale(this.game.state.difficulty ?? this.game.state.settings?.difficulty);
    let types = composeWave(N.n, Math.min(N.wave, N.waves + 1), diff);
    if (N.wave > N.waves) types = types.slice(0, Math.ceil(types.length * 0.5));
    if (bossUp) types = types.slice(0, Math.ceil(types.length * 0.5));
    // spawn in groups of 2–4 from the same place, staggered
    let delay = 0, i = 0;
    while (i < types.length) {
      const g = Math.min(types.length - i, 2 + ((Math.random() * 3) | 0));
      const at = this.findSpawnPoint();
      for (let k = 0; k < g; k++, i++) {
        const a = Math.random() * Math.PI * 2, r = k === 0 ? 0 : rnd(1.2, 3);
        let x = at.x + Math.cos(a) * r, z = at.z + Math.sin(a) * r;
        if (this.nav && !this.nav.isWalkable(x, z)) { x = at.x; z = at.z; }
        this.spawn(types[i], { x, y: 0, z }, { delay: delay + k * 0.22 });
      }
      delay += 0.9 + Math.random() * 0.8;
    }
    if (N.wave <= N.waves) {
      this.notify(`Welle ${N.wave}/${N.waves}`, 'wave');
      this.emit('enemies:wave', { night: N.n, wave: N.wave, waves: N.waves, count: types.length, types });
    }
    N.timer = Math.max(22, 40 - N.n * 0.8) * (N.wave > N.waves ? 1.2 : 1);
  }

  // ---------------------------------------------------------------- frame
  update(dt, raw) {
    const game = this.game;
    if (!this.ensureGraphics()) return;
    this.time += dt;
    // player
    const player = game.get('player');
    const pp = player?.position ?? game.state.player?.position;
    if (pp) this.playerPos.set(pp.x, pp.y ?? 0, pp.z);
    if (dt > 0) { this.playerVel.subVectors(this.playerPos, this._lastPlayerPos).divideScalar(dt); if (this.playerVel.length() > 40) this.playerVel.set(0, 0, 0); }
    this._lastPlayerPos.copy(this.playerPos);
    const playerAlive = !!pp && !(player?.isDead || game.state.player?.dead);

    if (dt > 0) {
      this.light.update(dt);
      // pending spawns
      for (let i = this.pending.length - 1; i >= 0; i--) {
        const p = this.pending[i]; p.t -= dt;
        if (p.t <= 0) { this.pending.splice(i, 1); this.spawn(p.type, p.pos, p.opts); }
      }
      this.updateNight(dt);
      // flow field toward the player
      this._flowT -= dt;
      if (this.flow && this._flowT <= 0 && this.list.some((e) => e.alive && !e.def.flying)) {
        if (this._flowPos.distanceToSquared(this.playerPos) > 2.25 || this._flowT < -1.2) {
          this.flow.build(this.playerPos.x, this.playerPos.z); this._flowPos.copy(this.playerPos); this._flowT = 0.35;
        }
      }
      this.paths?.update();
      // spatial hash
      this.hash.clear();
      for (const e of this.list) if (e.alive) this.hash.insert(e);
      const env = game.get('environment');
      const ctx = this.ctx = {
        game, mgr: this, world: this.world, nav: this.nav, flow: this.flow, hash: this.hash, fx: this.fx, paths: this.paths,
        light: this.light, env, lanternsActive: env ? (env.lanternLevel ?? 1) > 0.05 : false,
        playerPos: this.playerPos, playerVel: this.playerVel, playerAlive,
        groundAt: (x, z) => this.groundAt(x, z),
        aggression: difficultyScale(game.state.difficulty ?? game.state.settings?.difficulty).aggression,
      };
      this.processDamageQueues();
      for (const e of this.list) {
        if (e.removed) continue;
        // external hp changes (combat writing hp directly)
        if (e.alive && e.hp < e.lastHp - 0.001) {
          const d = e.lastHp - e.hp; e.lastHp = e.hp; e.hit = 1; e.lastDamageTime = this.time; e.staggerAcc += d; e.provokedT = 6;
          if (e.hp <= 0) this.kill(e, { kind: 'external' });
        }
        updateEnemy(e, dt, ctx);
        if (e.isBoss) updateBoss(e, dt, ctx);
        if (e.alive && e.staggerAcc >= e.def.staggerThreshold && e.state !== 'stagger' && e.state !== 'rise' && e.state !== 'phase') {
          e.staggerAcc = 0; if (e.tele) { e.tele.dead = true; e.tele = null; } setState(e, 'stagger');
        }
        e.staggerAcc = Math.max(0, e.staggerAcc - dt * e.def.staggerThreshold * 0.15);
      }
      this.projectiles.update(dt, ctx);
      this.flushKills();
      // relight queue
      for (let i = this.relightQueue.length - 1; i >= 0; i--) { const r = this.relightQueue[i]; r.t -= dt; if (r.t <= 0) { this.relightQueue.splice(i, 1); this.relightLantern(r.l); } }
      // drop removed
      for (let i = this.list.length - 1; i >= 0; i--) if (this.list[i].removed) this.list.splice(i, 1);
    }
    // render
    this.batches.begin();
    for (const e of this.list) poseEnemy(e, this.batches.type(e.type), this.batches.eyes);
    this.batches.end();
    this.projectiles.draw(this.fx.orbs, this.time);
    const h = game.renderer?.domElement?.height ?? 720;
    this.fx.update(dt, game.camera, h);
    this.syncState();
  }

  processDamageQueues() {
    // vehicle rams / combat:hit events that did not result in damage via enemy.damage()
    if (this.damageQueue.length) {
      for (const q of this.damageQueue) {
        const e = q.e;
        if (!e.alive || e.lastDamageTime >= q.t) continue;
        if (q.kind === 'ram' && e.def.flying && e.position.y - this.groundAt(e.position.x, e.position.z) > 2) continue;
        this.damageEnemy(e, q.amount, q.info);
        if (q.kind === 'ram' && q.velocity && e.alive && !e.isBoss) {
          e.velocity.x += q.velocity.x * 0.7 / e.def.mass; e.velocity.z += q.velocity.z * 0.7 / e.def.mass;
        }
      }
      this.damageQueue.length = 0;
    }
    if (this.attackQueue.length) {
      const combat = this.game.get('combat');
      for (const a of this.attackQueue) {
        const hits = [];
        const reach = a.reach ?? 2.4, arc = THREE.MathUtils.degToRad(a.arc ?? 120) / 2;
        const o = a.position ?? this.playerPos, f = a.forward;
        this.hash.each(o.x, o.z, reach + 2, (e) => {
          if (!e.alive) return;
          const dx = e.position.x - o.x, dz = e.position.z - o.z, d = Math.hypot(dx, dz) - e.radius;
          if (d > reach) return;
          if (f && d > 0.3) { const ang = Math.acos(Math.max(-1, Math.min(1, (dx * f.x + dz * f.z) / (Math.hypot(dx, dz) || 1)))); if (ang > arc) return; }
          if (e.def.flying && e.position.y - o.y > 3) return;
          hits.push(e);
        });
        // if a combat system handled this swing (damaged anything since), do nothing
        if (combat && this.list.some((e) => e.lastDamageTime >= a.t)) continue;
        for (const e of hits) {
          if (e.lastDamageTime >= a.t) continue;
          const dmg = 22 * (a.damage ?? 1) * (a.finisher ? 1.2 : 1);
          const crit = Math.random() < 0.12;
          const amount = Math.round(dmg * (crit ? 1.8 : 1));
          if (this.damageEnemy(e, amount, { kind: 'melee', position: o, knockback: a.finisher ? 9 : 4 })) {
            this.emit('combat:hit', { target: e, amount, position: _v.set(e.position.x, e.position.y + e.height * 0.6, e.position.z).clone(), crit, source: 'enemies-fallback' });
          }
        }
      }
      this.attackQueue.length = 0;
    }
  }

  syncState() {
    const st = this.game.state;
    const b = this.boss?.alive ? this.boss : null;
    const s = st.enemies || (st.enemies = {});
    s.active = this.night.active; s.night = this.night.n; s.wave = this.night.wave; s.waves = this.night.waves;
    s.alive = this.countAlive(); s.kills = this.kills; s.killsTonight = this.killsTonight; s.lanternsOut = this.extinguished.size;
    s.boss = b ? { name: b.name, title: b.title, hp: Math.max(0, Math.round(b.hp)), maxHp: b.maxHp, phase: b.phase } : null;
  }

  dispose() {
    this.clear();
    this.batches?.dispose(); this.fx?.dispose();
    this.batches = null; this.fx = null;
  }
}

// ------------------------------------------------------------------ fallback boss bar (only without a 'ui' service)
class BossBar {
  constructor(game) { this.game = game; this.el = null; }
  update(boss) {
    const ui = this.game.get('ui');
    if (ui || !this.game.ui) { if (this.el) this.el.style.display = 'none'; return; }
    if (!boss) { if (this.el) this.el.style.opacity = '0'; return; }
    if (!this.el) {
      const el = document.createElement('div');
      el.style.cssText = 'position:absolute;left:50%;top:28px;transform:translateX(-50%);width:min(620px,70vw);font:600 15px/1.2 Georgia,serif;color:#f3e6c8;text-align:center;letter-spacing:2px;text-shadow:0 2px 6px #000;pointer-events:none;transition:opacity .6s;z-index:5';
      el.innerHTML = '<div class="n"></div><div style="margin-top:6px;height:12px;border:1px solid #c9a46a;background:#140a12;box-shadow:0 0 18px #ff3a1a55"><div class="f" style="height:100%;width:100%;background:linear-gradient(90deg,#7a0e0e,#ff4a2a 70%,#ffb35a);transition:width .25s"></div></div><div class="p" style="margin-top:4px;font-size:11px;opacity:.8"></div>';
      this.game.ui.appendChild(el); this.el = el;
    }
    this.el.style.display = 'block'; this.el.style.opacity = '1';
    this.el.querySelector('.n').textContent = `${boss.name} — ${boss.title}`;
    this.el.querySelector('.f').style.width = `${Math.max(0, (boss.hp / boss.maxHp) * 100).toFixed(1)}%`;
    this.el.querySelector('.p').textContent = `Phase ${boss.phase} / 3`;
  }
  dispose() { this.el?.remove(); }
}

// ------------------------------------------------------------------ system
let mgr = null, bar = null, offs = [], autoTimer = null;

export default {
  name: 'enemies',
  order: 50,
  init(game) {
    mgr = new EnemyManager(game);
    bar = new BossBar(game);
    mgr.setWorld(game.get('world'));
    mgr.ensureGraphics();
    const on = (t, fn) => offs.push(game.events.on(t, fn));
    on('service:world', (w) => mgr.setWorld(w));
    on('service:combat', () => { for (const e of mgr.list) if (e.alive) mgr.registerCombat(e); });
    on('renderer:quality', ({ quality }) => { mgr.quality = quality; mgr.batches?.setQuality(quality); mgr.fx?.setQuality(quality); });

    // day/night
    const scheduleNight = () => {
      if (mgr.night.active || autoTimer) return;
      autoTimer = { t: 2.5 };
    };
    on('time:phase', ({ phase }) => {
      if (phase === 'night') scheduleNight();
      else if (phase === 'dawn' || phase === 'day') { autoTimer = null; if (mgr.night.active) mgr.endNight(true); }
    });
    on('night:start', (p) => { if (p?.source !== 'enemies') { autoTimer = null; mgr.startNight(p?.night); } });
    on('night:end', (p) => { if (p?.source !== 'enemies') mgr.endNight(p?.survived !== false); });
    on('game:new', () => { mgr.clear(); mgr.relightAll(0); mgr.night.active = false; mgr.lastNight = 0; mgr.kills = 0; autoTimer = null; });
    on('game:load', () => { mgr.clear(); mgr.night.active = false; mgr.lastNight = (game.state.night | 0) - 0; autoTimer = null; if (game.get('environment')?.phase === 'night') scheduleNight(); });
    on('ready', () => { if (game.get('environment')?.phase === 'night') scheduleNight(); });

    // damage sources (deduplicated against a combat system, see processDamageQueues)
    on('vehicle:ram', (r) => {
      if (r?.kind !== 'enemy' || !r.target?.isEnemy || !mgr.list.includes(r.target)) return;
      mgr.damageQueue.push({ e: r.target, amount: r.damage ?? (r.speed ?? 8) * 3.5, t: mgr.time, kind: 'ram', velocity: r.velocity, info: { kind: 'ram', position: r.position, knockback: 9 } });
    });
    on('combat:hit', (h) => {
      const e = h?.target;
      if (!e?.isEnemy || h.source === 'enemies-fallback' || !mgr.list.includes(e)) return;
      mgr.damageQueue.push({ e, amount: h.amount ?? 0, t: mgr.time, kind: 'hit', info: { kind: h.kind ?? 'combat', position: h.from ?? h.origin ?? mgr.playerPos } });
    });
    on('combat:kill', (k) => { if (k?.target?.isEnemy && k.source !== 'enemies') k.target._killReported = true; });
    on('player:attack', (a) => { mgr.attackQueue.push({ ...a, t: mgr.time }); });
    // light reports
    on('combat:flare', (f) => { if (f?.position) mgr.light.add({ position: f.position, radius: f.radius ?? 10, intensity: f.intensity ?? 3.5, duration: f.duration ?? 8, follow: f.flare ?? null }); });
    on('combat:beam', (b) => mgr.light.setBeam(b));
    on('combat:scare', (s) => { if (s?.position) mgr.light.add({ position: s.position, radius: s.radius ?? 8, intensity: 4, duration: Math.min(1.5, s.duration ?? 1) }); });
    on('enemies:light', (l) => l && mgr.light.add(l));
    on('vfx', (v) => { if (v?.type === 'flare_burst' && v.position) mgr.light.add({ position: v.position, radius: v.radius ?? 10, intensity: 3.5, duration: v.duration ?? 6 }); });
    // requests
    on('enemies:spawn', (r) => r?.type && mgr.spawn(r.type, r.position, r));
    on('enemies:clear', () => mgr.clear());
    on('enemies:startNight', (r) => mgr.startNight(r?.night));
    on('enemies:endNight', () => mgr.endNight(true));

    const service = {
      spawn: (type, pos, opts) => mgr.spawn(type, pos, opts),
      spawnAround: (type, n = 5, radius = 14) => {
        const out = [];
        for (let i = 0; i < n; i++) { const s = mgr.findSpawnNear(mgr.playerPos, radius * 0.5, radius) || { x: mgr.playerPos.x + rnd(-radius, radius), z: mgr.playerPos.z + rnd(-radius, radius) }; out.push(mgr.spawn(type, { x: s.x, y: 0, z: s.z }, { force: true })); }
        return out.filter(Boolean);
      },
      clear: () => mgr.clear(),
      dissolveAll: (burn = true) => mgr.dissolveAll(burn),
      alive: () => mgr.list.filter((e) => e.alive),
      count: () => mgr.countAlive(),
      getAll: () => mgr.list.filter((e) => e.alive),
      get list() { return mgr.list.filter((e) => e.alive); },
      get active() { return mgr.list.filter((e) => e.alive); },
      query: (pos, radius) => mgr.list.filter((e) => e.alive && Math.hypot(e.position.x - pos.x, e.position.z - pos.z) - e.radius <= radius),
      nearest: (pos, maxDist = Infinity, filter) => {
        let best = null, bd = maxDist;
        for (const e of mgr.list) { if (!e.alive || (filter && !filter(e))) continue; const d = e.position.distanceTo(pos); if (d < bd) { bd = d; best = e; } }
        return best;
      },
      damage: (e, amount, info) => mgr.damageEnemy(e, amount, info),
      kill: (e, info) => mgr.kill(e, info),
      startNight: (n) => mgr.startNight(n),
      endNight: (survived = true) => mgr.endNight(survived),
      get night() { return { ...mgr.night }; },
      get boss() { return mgr.boss?.alive ? mgr.boss : null; },
      get kills() { return mgr.kills; },
      applyLight: (src) => mgr.light.add(src),
      setBeam: (b) => mgr.light.setBeam(b),
      lightAt: (pos) => ({ ...mgr.light.sample(pos, null) }),
      relightLantern: (l) => mgr.relightLantern(l),
      relightAll: () => mgr.relightAll(),
      get extinguished() { return [...mgr.extinguished]; },
      fireProjectile: (from, to, opts) => mgr.projectiles.fire(from, to, opts),
      get projectiles() { return mgr.projectiles.list; },
      types: TYPES, typeIds: TYPE_IDS,
      get manager() { return mgr; },
    };
    game.provide('enemies', service);
  },
  update(dt, game, raw) {
    if (!mgr) return;
    if (autoTimer && dt > 0) { autoTimer.t -= dt; if (autoTimer.t <= 0) { autoTimer = null; if (!mgr.night.active) mgr.startNight(); } }
    mgr.update(dt, raw);
    bar.update(mgr.boss?.alive ? mgr.boss : null);
  },
  dispose() {
    for (const off of offs) off(); offs = [];
    mgr?.dispose(); bar?.dispose(); mgr = null; bar = null;
  },
};
