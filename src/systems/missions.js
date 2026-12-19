// Missions system (order 60, service 'missions'): delivery jobs, story arc (Akt I), night objectives, rescues,
// daily challenges, NPC side quests, Sonnensplitter collectibles, tutorial. See docs/systems/missions.md.
import * as THREE from 'three';
import { CARGO, CLIENTS, DAILY_POOL, SIDE_QUESTS, TUTORIAL, cargoById, gradeFor, makeRng, pick, shuffle, fmtLire } from '../missions/content.js';
import { CHAPTERS, SPEAKERS } from '../missions/story.js';
import { MarkerManager, RouteGuide, Bursts } from '../missions/markers.js';
import { ShardField } from '../missions/shards.js';
import { buildFigure } from '../missions/figures.js';
import { FallbackUi } from '../missions/fallbackUi.js';

const COLORS = {
  delivery: '#ffc860', offer: '#ffe2b0', story: '#7fd6ff', night: '#ff8a3c', rescue: '#ff5a7a',
  side: '#c79cff', checkpoint: '#9cff8a', tutorial: '#ffe08a', shard: '#ffd27a',
};
const PRIORITY = { tutorial: 100, rescue: 90, delivery: 80, side: 70, story: 60, night: 40 };
const KIND_TAG = { delivery: 'Lieferung', story: 'Geschichte', night: 'Nacht', rescue: 'Rettung', side: 'Nebenauftrag', tutorial: 'Einführung' };
const ARRIVE_MAX_SPEED = 10;     // m/s – deliveries need you to brake into the zone
const OFFER_COUNT = 3;
const _v = new THREE.Vector3(), _v2 = new THREE.Vector3();
const clamp = THREE.MathUtils.clamp;
const norm = (s) => String(s || '').toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').replace(/[^a-z0-9]/g, '');
const round5 = (n) => Math.max(5, Math.round(n / 5) * 5);
const fmtTime = (s) => { s = Math.max(0, Math.ceil(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

function defaultState() {
  return {
    version: 1,
    tutorialStarted: false, tutorialDone: false,
    story: { started: false, chapter: 0, step: 0, complete: false, fires: false },
    shards: [],
    daily: { day: 0, list: [] },
    sideDone: [], sideGiven: {},
    stats: { deliveries: 0, perfect: 0, gradeS: 0, tips: 0, earned: 0, rescues: 0, nightsSurvived: 0, bossKills: 0, shards: 0, sideQuests: 0, best: null },
    hud: null,
  };
}

class Missions {
  constructor(game) {
    this.game = game;
    this.ev = game.events;
    this.list = [];               // active missions
    this.hooks = new WeakMap();   // mission → {update, event, arrive, timeout, cleanup}
    this.markersOf = new WeakMap();
    this.focusId = null;
    this.offers = [];
    this.interactables = [];      // {id, position, radius, text, onInteract, enabled?}
    this.figures = new Map();     // who → {fig, at}
    this.dialogue = { queue: [], current: null, t: 0, min: 0, resolve: null };
    this.night = { active: false, n: 0, startedAt: 0, boss: false };
    this.time = 0;
    this.nextId = 1;
    this.guide = true;
    this.offerTimer = 1.5;
    this.routeT = 0; this.routeTarget = new THREE.Vector3(1e9, 0, 0); this.routeFrom = new THREE.Vector3(1e9, 0, 0);
    this.hud = { visible: false };
    this.prompt = null;
    this.wachfeuer = [];
    this.timers = [];             // {t, fn}
    this._lastOdo = null;
    this._humT = 0;
    this._tickT = 0;
    this.st = defaultState();
    game.state.missions = this.st;
  }

  // =================================================================== services
  get world() { return this.game.get('world'); }
  get env() { return this.game.get('environment'); }
  get player() { return this.game.get('player'); }
  get vehicle() { return this.game.get('vehicle'); }
  get input() { return this.game.get('input'); }
  emit(type, p) { this.ev.emit(type, p); }
  notify(text, kind = 'info') { this.emit('ui:notify', { text, kind, source: 'missions' }); }
  sfx(name, position, volume) { this.emit('sfx', { name, position, volume }); }
  after(sec, fn) { this.timers.push({ t: sec, fn }); }

  playerPos(out = _v) {
    const p = this.player?.position || this.game.state.player?.position;
    return p ? out.set(p.x, p.y || 0, p.z) : out.set(0, 0, 0);
  }
  get mounted() { const v = this.vehicle; return !!(v && (v.mounted || v.onVehicle)) || !!this.player?.onVehicle; }
  playerSpeed() {
    if (this.mounted) return Math.abs(this.vehicle?.speed || 0);
    const vel = this.player?.velocity; return vel ? Math.hypot(vel.x, vel.z) : 0;
  }
  label(action) {
    try { const l = this.input?.label?.(action); if (l) return `[${l}]`; } catch { /* ignore */ }
    const fb = { interact: 'E', mount: 'F', beam: 'Q', flare: 'G', jump: 'Leertaste', move: 'WASD', photo: 'P', sprint: 'Shift' };
    return `[${fb[action] || action}]`;
  }
  fillText(s) { return String(s).replace(/\{(\w+)\}/g, (_, a) => this.label(a)); }

  // =================================================================== places
  /** Resolve a place key to {position, name}. Keys: delivery point id/kind, poi id, 'lair:<poi>', {x,z}. */
  resolvePlace(key) {
    const w = this.world;
    if (key && typeof key === 'object' && 'x' in key) return { position: new THREE.Vector3(key.x, key.y || 0, key.z), name: key.name || '' };
    const k = String(key || '');
    const walk = (x, z) => {
      const nav = w?.navGrid; const c = nav?.nearestWalkable?.(x, z, 10);
      const p = c ? nav.cellToWorld(c[0], c[1]) : new THREE.Vector3(x, 0, z);
      p.y = w?.groundHeight?.(p.x, p.z) ?? 0; return p;
    };
    if (!w) return { position: new THREE.Vector3(10, 0, -50), name: k };
    const dps = w.spawnPoints?.deliveryPoints || [];
    const pois = w.pois || [];
    if (k.startsWith('lair:')) {
      const near = this.resolvePlace(k.slice(5)).position;
      let best = null, bd = Infinity;
      for (const l of w.spawnPoints?.enemyLairs || []) { const d = l.position.distanceToSquared(near); if (d < bd) { bd = d; best = l; } }
      if (best) return { position: walk(best.position.x, best.position.z), name: best.name };
    }
    const byId = dps.find((d) => d.id === k);
    if (byId) return { position: byId.position.clone(), name: byId.name, point: byId };
    const poi = pois.find((p) => p.id === k);
    if (poi) return { position: walk(poi.position.x, poi.position.z), name: poi.name, poi }; // landmark centres may not be walkable
    const dp = dps.find((d) => norm(d.kind) === norm(k)) || dps.find((d) => norm(d.name).includes(norm(k)));
    if (dp) return { position: dp.position.clone(), name: dp.name, point: dp };
    return { position: walk(10, -50), name: k };
  }
  pathLength(a, b) {
    const w = this.world;
    try {
      const p = w?.findPath?.(a, b, { maxNodes: 20000 });
      if (p && p.length > 1) { let L = 0; for (let i = 1; i < p.length; i++) L += Math.hypot(p[i].x - p[i - 1].x, p[i].z - p[i - 1].z); return L; }
    } catch { /* ignore */ }
    return Math.hypot(a.x - b.x, a.z - b.z) * 1.35;
  }

  // =================================================================== mission core
  create(kind, fields = {}, hooks = {}) {
    const m = {
      id: fields.id || `${kind}_${this.nextId++}`, kind, status: 'active',
      title: '', tag: KIND_TAG[kind] || '', objective: '', objectives: null, giver: null,
      target: null, targetName: '', radius: 4, color: COLORS[kind] || '#ffc860',
      timer: null, timeLimit: null, displayTimer: null, progress: null, condition: null, fragile: false,
      cargo: null, reward: { money: 0, xp: 0 }, priority: PRIORITY[kind] ?? 50, startedAt: this.time, data: {},
      ...fields,
    };
    this.hooks.set(m, hooks);
    return m;
  }
  start(m) {
    this.list.push(m);
    this.syncMarker(m);
    this.emit('mission:start', { mission: m });
    this.hooks.get(m)?.start?.(m);
    return m;
  }
  update_(m, fields) {
    Object.assign(m, fields);
    this.syncMarker(m);
    this.emit('mission:update', { mission: m });
  }
  setTarget(m, pos, name, radius) {
    if (pos) { m.target = m.target || new THREE.Vector3(); m.target.set(pos.x, pos.y || 0, pos.z); } else m.target = null;
    if (name !== undefined) m.targetName = name;
    if (radius !== undefined) m.radius = radius;
    m._arrived = false;
    this.syncMarker(m);
    this.routeT = 0;
  }
  end(m, status, extra = {}) {
    if (!this.list.includes(m) || m.status !== 'active') return;
    m.status = status;
    Object.assign(m, extra);
    const i = this.list.indexOf(m); if (i >= 0) this.list.splice(i, 1);
    const mk = this.markersOf.get(m); if (mk) { mk.remove(); this.markersOf.delete(m); }
    const h = this.hooks.get(m);
    h?.cleanup?.(m, status);
    if (this.focusId === m.id) this.focusId = null;
    this.emit(status === 'complete' ? 'mission:complete' : status === 'failed' ? 'mission:fail' : 'mission:abandon', { mission: m, ...extra });
    if (status === 'complete') h?.onComplete?.(m, extra);
    else h?.onFail?.(m, extra);
  }
  complete(m, extra) { this.end(m, 'complete', extra); }
  fail(m, reason = 'Fehlgeschlagen', extra = {}) {
    if (m.status !== 'active') return;
    this.notify(`${m.title}: ${reason}`, 'warning');
    this.sfx('mission_fail');
    this.end(m, 'failed', { reason, ...extra });
  }
  abandon(idOrM) {
    const m = typeof idOrM === 'string' ? this.list.find((x) => x.id === idOrM) : idOrM;
    if (m && m.kind !== 'story' && m.kind !== 'night') { this.end(m, 'abandoned', { reason: 'Abgebrochen' }); return true; }
    return false;
  }
  get active() {
    if (this.focusId) { const f = this.list.find((m) => m.id === this.focusId); if (f) return f; }
    let best = null;
    for (const m of this.list) if (!best || m.priority > best.priority) best = m;
    return best;
  }
  track(id) { this.focusId = id; this.routeT = 0; }

  syncMarker(m) {
    let mk = this.markersOf.get(m);
    if (!m.target || m.hideMarker || m.status !== 'active') { if (mk) { mk.remove(); this.markersOf.delete(m); } return; }
    if (!this.markers) return;
    const kind = m.markerKind || m.kind;
    if (mk && mk.kind !== kind) { mk.remove(); mk = null; }
    if (!mk) {
      mk = this.markers.add({ position: m.target, color: m.markerColor || m.color, kind, radius: m.radius, height: m.markerHeight || 70, width: m.markerWidth || 1, lift: m.markerLift || 0 });
      this.markersOf.set(m, mk);
    }
    mk.setPosition(m.target).setRadius(m.radius).setColor(m.markerColor || m.color);
    mk.lift = m.markerLift || 0;
  }

  grant(money, xp, reason = 'Auftrag') {
    money = Math.round(money || 0); xp = Math.round(xp || 0);
    const prog = this.game.get('progression');
    const st = this.game.state;
    if (money) {
      if (typeof prog?.addMoney === 'function') prog.addMoney(money, reason);
      else if (typeof prog?.earn === 'function') prog.earn(money, reason);
      else if (prog) this.emit('money:change', { amount: money, reason, source: 'missions' });
      else { st.money = (st.money || 0) + money; this.emit('money:change', { amount: money, total: st.money, reason, source: 'missions' }); }
      this.st.stats.earned += money;
    }
    if (xp) {
      if (typeof prog?.addXp === 'function') prog.addXp(xp, reason);
      else if (typeof prog?.addXP === 'function') prog.addXP(xp, reason);
      else if (prog) this.emit('xp:gain', { amount: xp, reason, source: 'missions' });
      else { st.xp = (st.xp || 0) + xp; this.emit('xp:gain', { amount: xp, reason, source: 'missions' }); }
    }
    this.emit('mission:reward', { money, xp, reason });
  }

  // =================================================================== dialogue
  /** Queue lines ({who|speaker, text}) – returns a Promise resolved after the last line. */
  say(lines, opts = {}) {
    if (!Array.isArray(lines)) lines = [lines];
    return new Promise((resolve) => {
      const items = lines.filter(Boolean).map((l) => {
        const sp = SPEAKERS[l.who] || null;
        const text = this.fillText(l.text);
        return {
          speaker: l.speaker || sp?.name || opts.speaker || '???', title: l.title ?? sp?.title ?? opts.title ?? '',
          portrait: l.portrait || sp?.portrait || opts.portrait || null, color: l.color || sp?.color || opts.color || '#ffc46b',
          text, duration: l.duration || clamp(2.4 + text.length * 0.052, 3, 9),
        };
      });
      if (!items.length) { resolve(); return; }
      items[items.length - 1].resolve = resolve;
      this.dialogue.queue.push(...items);
      if (!this.dialogue.current) this.nextLine();
    });
  }
  nextLine() {
    const D = this.dialogue;
    if (D.current?.resolve) D.current.resolve();
    D.current = D.queue.shift() || null;
    if (D.current) {
      D.t = D.current.duration; D.min = 0.35;
      const c = D.current;
      this.emit('dialogue:show', { speaker: c.speaker, title: c.title, text: c.text, portrait: c.portrait, color: c.color, duration: c.duration, remaining: D.queue.length });
      this.sfx('dialogue_blip', undefined, 0.5);
      this.fallback?.showDialogue(c);
    } else {
      this.emit('dialogue:hide', {});
      this.fallback?.showDialogue(null);
    }
  }
  skipDialogue() { if (this.dialogue.current && this.dialogue.min <= 0) this.nextLine(); }
  get dialogueActive() { return !!this.dialogue.current; }
  clearDialogue() {
    const D = this.dialogue;
    const pend = [D.current, ...D.queue].filter((x) => x?.resolve);
    D.queue.length = 0; D.current = null;
    this.emit('dialogue:hide', {}); this.fallback?.showDialogue(null);
    for (const p of pend) p.resolve();
  }

  // =================================================================== figures (story characters)
  placeFigure(who, at) {
    const kind = who === 'ettore' ? 'ettore' : who === 'anselm' ? 'anselm' : who === 'lucia' ? 'lucia' : 'citizen';
    let F = this.figures.get(who);
    const place = typeof at === 'object' && at?.position ? at : this.resolvePlace(at);
    if (!F) {
      const fig = buildFigure(kind);
      this.game.scene?.add(fig.group);
      F = { fig, at: null, position: new THREE.Vector3() };
      this.figures.set(who, F);
    }
    if (F.at !== at) {
      F.at = at;
      // stand 2.2 m off the exact spot, on walkable ground
      const p = place.position.clone();
      const nav = this.world?.navGrid;
      for (const [ox, oz] of [[2.2, 0], [-2.2, 0], [0, 2.2], [0, -2.2], [0, 0]]) {
        if (!nav || nav.isWalkable?.(p.x + ox, p.z + oz)) { p.x += ox; p.z += oz; break; }
      }
      p.y = this.world?.groundHeight?.(p.x, p.z) ?? 0;
      F.position.copy(p);
      F.fig.group.position.copy(p);
      F.fig.group.rotation.y = Math.atan2(place.position.x - p.x, place.position.z - p.z) + Math.PI;
      F.name = place.name;
    }
    F.fig.group.visible = true;
    return F;
  }
  removeFigure(who) { const F = this.figures.get(who); if (F) { F.fig.dispose(); this.figures.delete(who); } }

  /** Figures not needed by the current story step vanish once out of sight; the npcs lamplighter steps aside while Ettore is shown. */
  syncFigures(pp) {
    const step = this.currentStep();
    const want = new Set();
    if (step?.type === 'talk') want.add(step.who);
    if (step?.type === 'waitNight' && this.figures.has('ettore')) want.add('ettore');
    const cam = this.game.camera?.position || pp;
    for (const [who, F] of this.figures) {
      if (want.has(who)) { F.fig.group.visible = true; continue; }
      if (F.fig.group.visible && F.position.distanceTo(cam) > 45) F.fig.group.visible = false;
    }
    const ettoreShown = !!this.figures.get('ettore')?.fig.group.visible;
    if (this._ettoreShown !== ettoreShown) {
      this._ettoreShown = ettoreShown;
      try { this.game.get('npcs')?.setAvailable?.('laternenanzuender', ettoreShown ? false : null); } catch { /* ignore */ }
    }
  }

  // =================================================================== interactables
  addInteract(it) { this.interactables.push(it); return it; }
  removeInteract(it) { const i = this.interactables.indexOf(it); if (i >= 0) this.interactables.splice(i, 1); }

  // =================================================================== deliveries
  deliveryPoints() { return this.world?.spawnPoints?.deliveryPoints || []; }
  makeOffer(rng = Math.random) {
    const dps = this.deliveryPoints();
    if (dps.length < 2) return null;
    const pp = this.playerPos(_v2);
    const shops = dps.filter((d) => String(d.id).startsWith('shop_'));
    const taken = new Set(this.offers.map((o) => o.from.id));
    const near = shuffle((shops.length ? shops : dps).filter((d) => !taken.has(d.id)), rng);
    let from = near.find((d) => { const dd = d.position.distanceTo(pp); return dd > 18 && dd < 150; }) || near.find((d) => d.position.distanceTo(pp) < 240) || near[0];
    if (!from) return null;
    const dests = shuffle(dps.filter((d) => d !== from), rng);
    const to = dests.find((d) => { const dd = d.position.distanceTo(from.position); return dd > 70 && dd < 300; }) || dests[0];
    const cargo = pick(CARGO, rng);
    const straight = from.position.distanceTo(to.position);
    const est = straight * 1.3;
    const base = round5((45 + est * 0.38) * cargo.payMul * this.payScale());
    return {
      id: `offer_${this.nextId++}`, from, to, cargo, client: pick(CLIENTS, rng), estDistance: est,
      pay: base, timeLimit: Math.max(25, Math.round(est / (9.5 * cargo.urgency) + 14)), expires: 160 + rng() * 60,
    };
  }
  payScale() { const day = this.env?.day || 1; return 1 + Math.min(1.5, (day - 1) * 0.06); }
  updateOffers(dt) {
    const allow = this.allowOffers();
    if (!allow) { if (this.offers.length) this.clearOffers(); return; }
    const pp = this.playerPos(_v2);
    for (const o of [...this.offers]) {
      o.expires -= dt;
      if (o.expires <= 0 || o.from.position.distanceTo(pp) > 300) this.removeOffer(o);
    }
    this.offerTimer -= dt;
    if (this.offers.length < OFFER_COUNT && this.offerTimer <= 0) {
      this.offerTimer = this.offers.length ? 6 : 0.5;
      const o = this.makeOffer();
      if (o) this.addOffer(o);
    }
  }
  allowOffers() {
    if (this.game.state.mode !== 'playing') return false;
    if (this.list.some((m) => m.kind === 'delivery' || m.kind === 'tutorial' || m.kind === 'rescue' || (m.kind === 'side' && m.data.exclusive))) return false;
    const ph = this.env?.phase;
    if (this.night.active || ph === 'night') return false;
    if (this.st.tutorialStarted && !this.st.tutorialDone) return false;
    return true;
  }
  addOffer(o) {
    this.offers.push(o);
    o.marker = this.markers?.add({ position: o.from.position, color: o.cargo.fragile ? '#ffb2a0' : COLORS.offer, kind: 'offer', radius: 3.2, height: 32, width: 0.55 });
    o.marker?.setFocus(false);
    o.interact = this.addInteract({
      id: o.id, position: o.from.position, radius: 4.2,
      text: () => `${this.label('interact')} Auftrag: ${o.cargo.name}${o.cargo.fragile ? ' (zerbrechlich)' : ''} → ${o.to.name} · ${fmtLire(o.pay)}`,
      onInteract: () => this.acceptOffer(o),
    });
    this.emit('mission:offers', { offers: this.offers });
  }
  removeOffer(o) {
    const i = this.offers.indexOf(o); if (i >= 0) this.offers.splice(i, 1);
    o.marker?.remove(); this.removeInteract(o.interact);
    this.emit('mission:offers', { offers: this.offers });
  }
  clearOffers() { for (const o of [...this.offers]) this.removeOffer(o); }
  acceptOffer(o) {
    if (typeof o === 'number') o = this.offers[o];
    if (!o || !this.offers.includes(o)) return null;
    this.clearOffers();
    this.offerTimer = 4;
    return this.startDelivery({ from: o.from, to: o.to, cargo: o.cargo, client: o.client, pay: o.pay, timeLimit: o.timeLimit });
  }

  /**
   * Start a delivery. opts: {from, to (delivery point | place key | {x,z}), cargo (id|object), client, pay, timeLimit,
   * fragile, story, side, tutorial, noFail, title, cargoName, onComplete(m, result), onFail(m, reason)}
   */
  startDelivery(opts = {}) {
    const cargo = typeof opts.cargo === 'string' ? cargoById(opts.cargo) : (opts.cargo || pick(CARGO));
    const fromP = opts.from?.position ? { position: opts.from.position, name: opts.from.name } : opts.from ? this.resolvePlace(opts.from) : { position: this.playerPos(new THREE.Vector3()), name: '' };
    const toP = opts.to?.position ? { position: opts.to.position, name: opts.to.name } : this.resolvePlace(opts.to);
    const fragile = opts.fragile ?? cargo.fragile;
    const dist = this.pathLength(fromP.position, toP.position);
    const timeLimit = opts.timeLimit ?? Math.max(25, Math.round(dist / (9.5 * cargo.urgency) + 14));
    const pay = opts.pay ?? round5((45 + dist * 0.38) * cargo.payMul * this.payScale());
    const cargoName = opts.cargoName || cargo.name;
    const m = this.create(opts.side ? 'side' : opts.tutorial ? 'tutorial' : 'delivery', {
      title: opts.title || `${cargoName} → ${toP.name}`,
      tag: opts.side ? 'Nebenauftrag' : opts.story ? 'Geschichte · Lieferung' : opts.tutorial ? 'Einführung' : 'Lieferung',
      giver: opts.client || null, cargo: { id: cargo.id, name: cargoName, icon: cargo.icon, desc: cargo.desc },
      fragile, condition: fragile ? 100 : null, timer: opts.noTimer ? null : timeLimit, timeLimit: opts.noTimer ? null : timeLimit,
      objective: `Liefere ${cargoName} zu ${toP.name}${opts.client ? ` (${opts.client})` : ''}`,
      reward: { money: pay, xp: 0 }, color: opts.side ? COLORS.side : COLORS.delivery, markerKind: 'delivery',
      priority: opts.tutorial ? PRIORITY.tutorial + 1 : PRIORITY.delivery,
      data: { delivery: true, from: fromP.name, to: toP.name, distance: dist, pay, tips: 0, driftTips: 0, airTips: 0, crashes: 0, story: !!opts.story, side: opts.side || null, tutorial: !!opts.tutorial, noFail: !!opts.noFail, ridden: 0 },
    }, {
      event: (mm, type, p) => this.deliveryEvent(mm, type, p),
      arrive: (mm) => this.finishDelivery(mm),
      timeout: (mm) => {
        if (mm.data.noFail) { mm.timer = 0; mm.data.late = true; return true; }
        this.fail(mm, 'Zu spät! Der Kunde ist gegangen.');
        return true;
      },
      onComplete: opts.onComplete, onFail: opts.onFail,
    });
    this.setTarget(m, toP.position, toP.name, 4);
    this.start(m);
    this.focusId = m.id;
    const pp = this.playerPos(_v2);
    this.bursts?.emit({ x: pp.x, y: pp.y + 1.2, z: pp.z }, { count: 26, color: '#ffe0a0', speed: 3, up: 3 });
    this.sfx('package_pickup', pp.clone());
    this.notify(`Paket aufgenommen: ${cargoName}${fragile ? ' – zerbrechlich!' : ''} · ${fmtTime(timeLimit)}`, 'mission');
    return m;
  }
  deliveryEvent(m, type, p) {
    const d = m.data;
    if (type === 'vehicle:drift' && p?.score) {
      const tip = Math.min(40, p.score * 0.045);
      d.driftTips += tip; d.tips += tip;
      if (tip >= 4) this.emit('mission:tip', { mission: m, amount: Math.round(tip), reason: 'Drift' });
    } else if (type === 'vehicle:land' && p?.airTime > 0.55) {
      const tip = Math.min(30, p.airTime * 12);
      d.airTips += tip; d.tips += tip;
      this.emit('mission:tip', { mission: m, amount: Math.round(tip), reason: 'Sprung' });
      if (m.fragile && p.impact > 0.6) this.damageCargo(m, p.impact * 9, 'Harte Landung!');
    } else if (type === 'vehicle:crash') {
      d.crashes++;
      d.tips = Math.max(0, d.tips * 0.85);
      if (m.fragile) this.damageCargo(m, (p?.speed || 4) * (p?.hard ? 5.5 : 3.2), p?.hard ? 'Heftiger Aufprall!' : 'Vorsicht!');
    } else if (type === 'player:damaged' && m.fragile) {
      this.damageCargo(m, (p?.amount || 5) * 0.5, 'Das Paket wurde getroffen!');
    }
  }
  damageCargo(m, amount, msg) {
    if (!m.fragile || m.status !== 'active') return;
    m.condition = Math.max(0, m.condition - amount);
    this.sfx('package_damage', this.playerPos(new THREE.Vector3()), clamp(amount / 30, 0.3, 1));
    this.emit('mission:cargoDamage', { mission: m, amount, condition: m.condition });
    if (this.time - (m.data._dmgNote || -9) > 1.2) { m.data._dmgNote = this.time; this.notify(`${msg} ${m.cargo.name}: ${Math.round(m.condition)} %`, 'warning'); }
    if (m.condition <= 0) this.fail(m, `${m.cargo.name} ist zerbrochen!`);
    else this.emit('mission:update', { mission: m });
  }
  finishDelivery(m) {
    if (this.playerSpeed() > ARRIVE_MAX_SPEED) { m._arrived = false; if (this.time - (m.data._slowNote || -9) > 2.5) { m.data._slowNote = this.time; this.notify('Bremsen! Halte im Lieferbereich an.', 'hint'); } return; }
    const d = m.data;
    const timeFrac = m.timeLimit ? clamp(m.timer / m.timeLimit, 0, 1) : 0.6;
    const cond = m.fragile ? m.condition / 100 : 1;
    const base = d.pay;
    const condMul = m.fragile ? 0.3 + 0.7 * cond : 1;
    const timeBonus = d.late ? 0 : base * 0.5 * timeFrac;
    const tips = Math.round(d.tips);
    const style = clamp(d.tips / Math.max(20, base * 0.4), 0, 1);
    const score = clamp((0.2 + 0.8 * timeFrac) * (m.fragile ? cond : 1) + style * 0.12 - d.crashes * 0.03, 0, 1);
    const grade = gradeFor(d.late ? Math.min(score, 0.3) : score);
    const money = Math.round(base * condMul + timeBonus + tips);
    const xp = Math.round(25 + d.distance * 0.08 + grade.xp);
    const result = {
      grade: grade.id, gradeLabel: grade.label, money, xp, breakdown: {
        base: Math.round(base * condMul), timeBonus: Math.round(timeBonus), tips, conditionPenalty: Math.round(base * (1 - condMul)),
        condition: m.fragile ? Math.round(m.condition) : null, timeLeft: m.timer != null ? Math.round(m.timer) : null, crashes: d.crashes,
      },
    };
    this.grant(money, xp, d.story ? 'Geschichte' : d.side ? 'Nebenauftrag' : 'Lieferung');
    const S = this.st.stats;
    S.deliveries++; S.tips += tips;
    if (grade.id === 'S') S.gradeS++;
    if (m.fragile && m.condition >= 99) S.perfect++;
    if (!S.best || money > S.best.money) S.best = { money, grade: grade.id, cargo: m.cargo.name };
    this.celebrate(m.target, m.color);
    this.notify(`Geliefert! Bewertung ${grade.id} – ${grade.label} · +${fmtLire(money)}${tips ? ` (Trinkgeld ${tips} ₤)` : ''}`, 'success');
    this.sfx('delivery_complete', m.target?.clone());
    this.complete(m, { result });
    this.dailyEvent('delivery', { mission: m, result });
  }
  celebrate(pos, color = '#ffd27a') {
    if (!pos) pos = this.playerPos(new THREE.Vector3());
    const p = { x: pos.x, y: (pos.y || 0) + 1.2, z: pos.z };
    this.bursts?.emit(p, { count: 70, color, speed: 8, up: 6, spread: 1.4 });
    this.bursts?.emit(p, { count: 30, color: '#ffffff', speed: 4, up: 8, life: 1.4 });
    this.emit('vfx', { type: 'confetti', position: new THREE.Vector3(p.x, p.y, p.z), color });
    this.emit('camera:fovPunch', { amount: 4 });
    this.emit('input:rumble', { strong: 0.2, weak: 0.5, duration: 180 });
  }

  // =================================================================== night objectives
  onNightStart(n, boss) {
    if (this.night.active) return;
    n = n || this.env?.day || 1;
    boss = boss ?? (n % 5 === 0);
    this.night = { active: true, n, startedAt: this.time, boss, lost: 0 };
    this.clearOffers();
    const allowed = 3 + Math.floor(n / 2);
    const m = this.create('night', {
      id: `night_${n}`, title: boss ? 'Die Lange Nacht' : `Nacht ${n}`, tag: boss ? `Bossnacht · Nacht ${n}` : `Nacht ${n}`,
      objective: 'Überlebe bis zur Dämmerung', priority: PRIORITY.night,
      objectives: [
        { id: 'survive', text: 'Überlebe bis zur Dämmerung', done: false },
        { id: 'lanterns', text: `Verliere höchstens ${allowed} Laternen`, count: 0, max: allowed, done: false },
        ...(boss ? [{ id: 'boss', text: 'Besiege den Nachtkönig', done: false }] : []),
      ],
      reward: { money: 80 + 35 * n, xp: 120 + 50 * n },
      data: { allowed, lost: 0, kills: 0, deaths: 0, boss, bossDown: false },
    }, {
      update: (mm) => {
        mm.displayTimer = this.secondsUntilHour(5);
        const lostTxt = `Laternen erloschen: ${mm.data.lost}/${mm.data.allowed}`;
        const obj = mm.data.boss && !mm.data.bossDown ? `Besiege den Nachtkönig · ${lostTxt}` : `Überlebe bis zur Dämmerung · ${lostTxt}`;
        if (mm.objective !== obj) { mm.objective = obj; this.emit('mission:update', { mission: mm }); }
        const boss_ = this.game.get('enemies')?.boss;
        if (mm.data.boss && boss_?.alive && boss_.position) { this.setTargetLive(mm, boss_.position, 'Der Nachtkönig', 8); }
        else if (mm.target) this.setTarget(mm, null);
      },
      event: (mm, type, p) => {
        if (type === 'enemy:lanternOut' || type === 'enemy:lanternRelit') {
          mm.data.lost = p?.total ?? mm.data.lost; mm.objectives[1].count = mm.data.lost;
        } else if (type === 'enemy:killed') mm.data.kills++;
        else if (type === 'player:died') mm.data.deaths++;
        else if (type === 'boss:defeated') { mm.data.bossDown = true; if (mm.objectives[2]) mm.objectives[2].done = true; }
      },
    });
    this.start(m);
    this.sfx('mission_night', undefined, 0.8);
    this.emit('mission:night', { night: n, boss, mission: m });
    // random rescue event (story rescues are handled by the story step)
    const storyRescue = this.currentStep()?.type === 'rescue';
    const rng = makeRng(n * 977 + 13);
    if (!storyRescue && n >= 2 && rng() < 0.5) this.after(35 + rng() * 40, () => { if (this.night.active && this.night.n === n) this.startRescue({}); });
  }
  setTargetLive(m, pos, name, radius) {
    if (!m.target) { this.setTarget(m, pos, name, radius); return; }
    m.target.set(pos.x, pos.y || 0, pos.z); m.targetName = name;
    const mk = this.markersOf.get(m); mk?.setPosition(m.target);
  }
  onNightEnd(n, survived = true, info = {}) {
    if (!this.night.active) return;
    this.night.active = false;
    const m = this.list.find((x) => x.kind === 'night');
    if (m) {
      const d = m.data;
      const keep = d.lost <= d.allowed;
      m.objectives[0].done = survived; m.objectives[1].done = keep;
      let money = m.reward.money * (d.deaths ? 0.5 : 1), xp = m.reward.xp;
      if (keep) { money *= 1.5; xp *= 1.3; }
      if (d.bossDown) { money += 400; xp += 600; }
      if (survived) {
        this.grant(money, xp, `Nacht ${m.data && this.night.n}`);
        this.st.stats.nightsSurvived++;
        this.notify(`Dämmerung! Nacht ${this.night.n} überstanden · +${fmtLire(money)}${keep ? ' · Laternen-Bonus' : ''}`, 'success');
        this.complete(m, { survived, lanternsLost: d.lost, kills: d.kills, money: Math.round(money), xp: Math.round(xp) });
      } else this.fail(m, 'Die Nacht hat gesiegt…');
      if (keep && d.lost === 0) this.dailyEvent('nightNoLanternLost', {});
    }
    for (const r of this.list.filter((x) => x.kind === 'rescue')) this.fail(r, 'Die Sonne ging auf – zu spät.');
  }
  secondsUntilHour(h) {
    const env = this.env; if (!env) return null;
    const hrs = (h - env.hours + 24) % 24;
    const scale = env.timeScale || 1;
    return hrs / 24 * (env.dayLength || 720) / scale;
  }

  // =================================================================== rescue
  /** opts: {name, speaker, near (place key), lair (position), onComplete, onFail} */
  startRescue(opts = {}) {
    if (this.list.some((m) => m.kind === 'rescue')) return null;
    const w = this.world;
    const pp = this.playerPos(new THREE.Vector3());
    let pos = null, placeName = '';
    if (opts.near) { const r = this.resolvePlace(opts.near); pos = r.position; placeName = r.name; }
    else {
      const lairs = shuffle(w?.spawnPoints?.enemyLairs || []);
      const l = lairs.find((x) => { const d = x.position.distanceTo(pp); return d > 35 && d < 130; }) || lairs[0];
      if (l) { pos = this.resolvePlace({ x: l.position.x, z: l.position.z }).position; placeName = l.name; }
    }
    if (!pos) pos = pp.clone().add(new THREE.Vector3(30, 0, 0));
    const names = ['Signor Valli', 'die kleine Mia', 'Frau Hartmann', 'Enzo vom Markt', 'Nonna Pina', 'Bruder Tomas', 'die Zwillinge Sala'];
    const name = opts.name || pick(names);
    const fig = buildFigure(opts.speaker === 'lucia' ? 'lucia' : 'citizen', { mode: 'cower' });
    fig.group.position.copy(pos);
    this.game.scene?.add(fig.group);
    const n = this.night.n || 1;
    const m = this.create('rescue', {
      title: `Rette ${name}`, tag: 'Rettung', objective: `Erreiche ${name} – ${placeName.replace('Dunkle Ecke · ', '')}`,
      timer: 110, timeLimit: 110, reward: { money: 140 + 25 * n, xp: 160 + 40 * n },
      data: { name, hold: 0, holdNeed: 8, phase: 'reach', spawned: false, fig, speaker: opts.speaker },
    }, {
      update: (mm, dt) => {
        const d = mm.data;
        fig.update(dt, this.time, this.playerPos(_v2));
        const dist = this.playerPos(_v2).distanceTo(fig.group.position);
        if (!d.spawned && dist < 50) {
          d.spawned = true;
          const E = this.game.get('enemies');
          if (E?.spawn) {
            const count = 2 + Math.min(4, Math.floor(n / 2));
            for (let i = 0; i < count; i++) {
              const a = (i / count) * Math.PI * 2;
              E.spawn(i === 0 && n >= 3 ? 'waechter' : 'kriecher', { x: pos.x + Math.cos(a) * 5, y: 0, z: pos.z + Math.sin(a) * 5 }, { force: true, delay: i * 0.4 });
            }
          }
          this.notify(`${name} ist umzingelt! Halte die Schatten fern!`, 'warning');
        }
        if (d.phase === 'reach' && dist < 6) {
          d.phase = 'hold'; mm.timer = Math.max(mm.timer, 40); mm.timeLimit = Math.max(mm.timeLimit, mm.timer);
          mm.objective = `Beschütze ${name} – bleib in der Nähe`; this.emit('mission:update', { mission: mm });
        }
        if (d.phase === 'hold') {
          if (dist < 7) d.hold += dt; else d.hold = Math.max(0, d.hold - dt * 0.5);
          mm.progress = d.hold / d.holdNeed;
          if (d.hold >= d.holdNeed) {
            d.phase = 'done';
            fig.setState('cheer');
            this.celebrate(fig.group.position, COLORS.rescue);
            this.grant(mm.reward.money, mm.reward.xp, 'Rettung');
            this.st.stats.rescues++;
            this.dailyEvent('rescue', {});
            this.notify(`${name} ist in Sicherheit!`, 'success');
            this.sfx('rescue_complete', fig.group.position.clone());
            this.complete(mm, { name });
          }
        }
      },
      cleanup: (mm, status) => {
        // fade out the figure
        let a = 1; const f = mm.data.fig;
        const tick = { t: status === 'complete' ? 2.5 : 0.2 };
        this.timers.push({ t: tick.t, fn: () => { const fade = () => { a -= 0.08; f.setOpacity(Math.max(0, a)); if (a > 0) this.after(0.03, fade); else f.dispose(); }; fade(); } });
      },
      onComplete: opts.onComplete, onFail: opts.onFail,
    });
    this.setTarget(m, pos, name, 6);
    this.start(m);
    this.focusId = m.id;
    this.sfx('rescue_call', pos.clone());
    this.say([{ speaker: name, text: opts.callText || 'Hilfe! Hilfe! Die Schatten… bitte, irgendjemand!', color: '#ff9a8a', title: 'Hilferuf' }]);
    return m;
  }

  // =================================================================== story
  currentChapter() { return CHAPTERS[this.st.story.chapter] || null; }
  currentStep() { const ch = this.currentChapter(); return this.st.story.started && !this.st.story.complete ? ch?.steps[this.st.story.step] || null : null; }
  startStory(chapter = 0, step = 0) {
    const S = this.st.story;
    S.started = true; S.complete = false; S.chapter = clamp(chapter, 0, CHAPTERS.length - 1); S.step = step;
    this.ensureStoryMission();
    if (step === 0) this.chapterIntro();
    this.enterStep();
  }
  chapterIntro() {
    const ch = this.currentChapter(); if (!ch) return;
    this.emit('story:chapter', { index: this.st.story.chapter, id: ch.id, title: ch.title, name: ch.name, intro: ch.intro });
    this.fallback?.banner(ch.title, ch.name, ch.intro, 5);
    this.sfx('chapter_start');
  }
  ensureStoryMission() {
    let m = this.list.find((x) => x.kind === 'story');
    if (!m) { m = this.create('story', { id: 'story' }, { update: (mm, dt) => this.storyUpdate(mm, dt), event: (mm, t, p) => this.storyEvent(mm, t, p) }); this.start(m); }
    this.storyM = m;
    return m;
  }
  cleanupStep() {
    const s = this._step;
    if (!s) return;
    if (s.interact) this.removeInteract(s.interact);
    if (s.sub && s.sub.status === 'active') this.end(s.sub, 'abandoned', { reason: 'story' });
    this._step = null;
  }
  enterStep() {
    this.cleanupStep();
    const m = this.ensureStoryMission();
    const S = this.st.story, ch = this.currentChapter(), step = this.currentStep();
    if (!ch || !step) return;
    const run = this._step = { step, token: {}, t: 0 };
    const tok = run.token;
    const alive = () => this._step?.token === tok;
    const color = COLORS.story;
    this.update_(m, {
      title: `${ch.title}: ${ch.name}`, tag: `Geschichte · ${ch.title}`, objective: this.fillText(step.text || ''), color,
      timer: null, timeLimit: null, displayTimer: null, progress: null, priority: PRIORITY.story, hideMarker: false, markerKind: 'story',
      hint: step.hint ? this.fillText(step.hint) : null, data: { chapter: S.chapter, step: S.step, type: step.type }, markerLift: 0, markerColor: null,
    });
    this.setTarget(m, null);
    this.emit('story:step', { chapter: S.chapter, step: S.step, type: step.type, text: m.objective });
    const next = () => { if (alive()) this.advanceStory(); };
    const lines = (ls) => (ls?.length ? this.say(ls) : Promise.resolve());

    switch (step.type) {
      case 'talk': {
        const F = this.placeFigure(step.who, step.at);
        const name = SPEAKERS[step.who]?.name || '';
        m.markerLift = 2.4;
        this.setTarget(m, F.position, name, 3.5);
        run.interact = this.addInteract({
          id: 'story_talk', position: F.position, radius: 4, text: () => `${this.label('interact')} Mit ${name} sprechen`,
          onInteract: () => { this.removeInteract(run.interact); run.interact = null; m.hideMarker = true; this.syncMarker(m); lines(step.lines).then(next); },
        });
        break;
      }
      case 'dialogue': lines(step.lines).then(next); break;
      case 'goto': {
        const P = this.resolvePlace(step.at);
        this.setTarget(m, P.position, P.name, step.radius || 5);
        run.arrive = () => { this.setTarget(m, null); lines(step.lines).then(next); };
        break;
      }
      case 'deliver': {
        const from = this.resolvePlace(step.from), to = this.resolvePlace(step.to);
        const cargo = cargoById(step.cargo);
        const cname = step.cargoName || cargo.name;
        m.objective = `Hole ${cname} ab: ${from.name}`;
        this.setTarget(m, from.position, from.name, 4);
        run.arrive = () => {
          this.setTarget(m, null);
          lines(step.intro).then(() => {
            if (!alive()) return;
            m.objective = this.fillText(step.text); this.emit('mission:update', { mission: m });
            run.sub = this.startDelivery({
              from: { position: from.position, name: from.name }, to: { position: to.position, name: to.name }, cargo, cargoName: cname,
              timeLimit: step.time, fragile: step.fragile ?? cargo.fragile, story: true, title: this.fillText(step.text), client: null,
              onComplete: () => { if (alive()) lines(step.lines).then(next); },
              onFail: (mm, extra) => {
                if (!alive() || extra?.reason === 'story') return;
                this.notify('Versuch es noch einmal.', 'hint');
                this.after(2.5, () => { if (alive()) this.enterStep(); });
              },
            });
          });
        };
        break;
      }
      case 'shards': {
        run.base = this.shards ? this.shards.collectedCount : 0;
        run.retarget = 0;
        break;
      }
      case 'checkpoints': {
        run.i = 0;
        const go = () => {
          const key = step.points[run.i];
          const P = this.resolvePlace(key);
          const nm = step.names?.[run.i] || P.name;
          m.objective = `${this.fillText(step.text)} (${run.i}/${step.points.length}) – ${nm}`;
          m.progress = run.i / step.points.length;
          m.markerKind = 'checkpoint'; m.color = COLORS.checkpoint;
          this.setTarget(m, P.position, nm, 5);
          this.emit('mission:update', { mission: m });
        };
        run.arrive = () => {
          const pos = m.target.clone();
          this.celebrate(pos, '#ffb050');
          this.sfx('checkpoint', pos);
          if (S.chapter === 4) this.addWachfeuer(pos);
          run.i++;
          if (run.i >= step.points.length) { m.color = color; m.markerKind = 'story'; this.setTarget(m, null); m.progress = null; lines(step.lines).then(next); }
          else go();
        };
        go();
        break;
      }
      case 'waitNight': {
        if (this.night.active) { this.after(0.1, next); break; }
        const F = this.figures.get('ettore');
        if (F) {
          run.interact = this.addInteract({
            id: 'story_wait', position: F.position, radius: 4, text: () => `${this.label('interact')} Mit Ettore auf den Abend warten`,
            onInteract: () => {
              const env = this.env; if (!env) return;
              const h = env.hours;
              if (h >= 5 && h < 19.6) { env.transitionTo?.(19.7, 5); this.notify('Die Zeit vergeht…', 'info'); }
            },
          });
        }
        break;
      }
      case 'night': {
        run.sawNight = this.night.active;
        if (!this.night.active && step.ifActive) this.after(0.1, next);
        break;
      }
      case 'rescue': {
        run.started = false;
        break;
      }
      case 'boss': {
        run.forced = false;
        break;
      }
      default: this.after(0.1, next);
    }
  }
  advanceStory() {
    const S = this.st.story, ch = this.currentChapter();
    S.step++;
    if (S.step >= ch.steps.length) {
      // chapter complete
      this.cleanupStep();
      const r = ch.reward || { money: 0, xp: 0 };
      this.grant(r.money, r.xp, `${ch.title}`);
      this.emit('story:chapterComplete', { index: S.chapter, id: ch.id, title: ch.title, name: ch.name, reward: r });
      this.fallback?.banner(`${ch.title} abgeschlossen`, ch.name, `+${fmtLire(r.money)} · +${r.xp} EP`, 4.5);
      this.sfx('chapter_complete');
      this.celebrate(this.playerPos(new THREE.Vector3()), '#7fd6ff');
      if (S.chapter >= CHAPTERS.length - 1) {
        S.complete = true;
        const m = this.list.find((x) => x.kind === 'story');
        if (m) this.complete(m, { story: true });
        this.storyM = null;
        this.emit('story:complete', { act: 1 });
        this.emit('achievement', { id: 'story_act1', title: 'Hüter des Lichts' });
        this.after(5, () => this.fallback?.banner('Akt I', 'Die sterbenden Lichter', 'Fortsetzung folgt…', 5));
        return;
      }
      S.chapter++; S.step = 0;
      this.ensureStoryMission();
      this.update_(this.storyM, { objective: '…', target: null });
      this.after(5, () => { this.chapterIntro(); this.enterStep(); });
      return;
    }
    this.enterStep();
  }
  storyUpdate(m, dt) {
    const run = this._step; if (!run) return;
    const step = run.step;
    run.t += dt;
    if (step.type === 'shards' && this.shards) {
      const got = this.shards.collectedCount - run.base;
      const need = Math.min(step.count, this.shards.total - run.base);
      const txt = `${this.fillText(step.text)} (${Math.min(got, step.count)}/${step.count})`;
      if (m.objective !== txt) { m.objective = txt; m.progress = got / step.count; this.emit('mission:update', { mission: m }); }
      if (got >= need) { this.setTarget(m, null); run.done = true; this.after(0.8, () => { if (this._step === run) this.advanceStory(); }); this._step.step = { type: 'done' }; return; }
      run.retarget -= dt;
      if (run.retarget <= 0) {
        run.retarget = 2;
        const nb = this.shards.nearest(this.playerPos(_v2));
        if (nb) { m.markerKind = 'shard'; m.markerColor = COLORS.shard; this.setTarget(m, { x: nb.shard.position.x, y: nb.shard.position.y - 1.15, z: nb.shard.position.z }, `Sonnensplitter · ${nb.shard.name}`, 2.5); }
      }
    } else if (step.type === 'waitNight') {
      m.displayTimer = this.secondsUntilHour(20);
      m.priority = PRIORITY.story;
    } else if (step.type === 'night' || step.type === 'boss' || step.type === 'rescue') {
      m.priority = this.night.active ? 30 : PRIORITY.story;
      if (!this.night.active) m.displayTimer = this.secondsUntilHour(20);
      else m.displayTimer = null;
      if (step.type === 'boss' && this.night.active) {
        const E = this.game.get('enemies');
        if (!this.night.boss && !run.forced && run.t > 1 && this.time - this.night.startedAt > 25 && E?.spawn && !E.boss) {
          run.forced = true;
          const pp = this.playerPos(_v2);
          E.spawn('nachtkoenig', { x: pp.x + 14, y: 0, z: pp.z + 6 });
        }
      }
      if (step.type === 'rescue' && this.night.active && !run.started && this.time - this.night.startedAt > 6) {
        run.started = true;
        run.sub = this.startRescue({
          name: step.name, speaker: step.speaker, near: 'lair:muehlbruecke', callText: 'Hilfe! Ist da jemand? Bitte… bitte hol mich hier raus!',
          onComplete: () => { if (this._step === run) this.say(step.lines).then(() => { if (this._step === run) this.advanceStory(); }); },
          onFail: () => { if (this._step === run) { run.started = false; run.retryNextNight = true; } },
        });
        if (!run.sub) run.started = false;
      }
    }
  }
  storyEvent(m, type, p) {
    const run = this._step; if (!run) return;
    const step = run.step;
    if (step.type === 'waitNight' && type === 'mission:night') this.after(0.2, () => { if (this._step === run) this.advanceStory(); });
    if (step.type === 'night') {
      if (type === 'mission:night') run.sawNight = true;
      if (type === 'mission:nightEnd' && (run.sawNight || true)) this.after(1.5, () => { if (this._step === run) this.advanceStory(); });
    }
    if (step.type === 'rescue' && type === 'mission:nightEnd' && run.retryNextNight) {
      this.update_(m, { objective: `${step.name} ist noch immer verschwunden – suche sie in der nächsten Nacht` });
    }
    if (step.type === 'boss') {
      if (type === 'boss:defeated') {
        this.st.stats.bossKills++;
        this.say(step.lines).then(() => {
          if (this._step !== run) return;
          // skip the following 'night' step if the night already ended
          this.advanceStory();
        });
      } else if (type === 'mission:nightEnd') {
        this.update_(m, { objective: 'Der Nachtkönig ist entkommen. Stell ihn in der nächsten Nacht!' });
        run.forced = false;
      }
    }
  }
  addWachfeuer(pos) {
    const env = this.env;
    if (!env?.addLantern) return;
    try {
      const h = env.addLantern(new THREE.Vector3(pos.x, (pos.y || 0) + 1.6, pos.z), { color: '#ff9a3a', intensity: 1.5, radius: 1.3, glowSize: 1.8, flicker: 0.18, userData: { wachfeuer: true } });
      this.wachfeuer.push(h);
      this.st.story.fires = true;
    } catch (e) { console.warn('[missions] wachfeuer', e); }
  }
  restoreWachfeuer() {
    if (this.wachfeuer.length || !this.st.story.fires) return;
    for (const k of CHAPTERS[4].steps[1].points) this.addWachfeuer(this.resolvePlace(k).position);
  }

  // =================================================================== side quests
  hasQuestFor(npc) {
    const id = npc?.id ?? npc?.name; if (id == null) return false;
    if (this.list.some((m) => m.kind === 'side')) return false;
    return this.st.sideGiven[id] !== (this.env?.day || 1) && SIDE_QUESTS.some((q) => !this.st.sideDone.includes(q.id));
  }
  onNpcInteract(p) {
    if (!p) return;
    const ent = p.npc && typeof p.npc === 'object' ? p.npc : p;
    const id = p.id ?? ent.id ?? ent.name ?? 'npc';
    if (ent.kind === 'ambient' || p.kind === 'ambient' || id === 'musiker') return;
    const npcsSvc = this.game.get('npcs');
    const npc = {
      id, name: p.name || ent.name || 'Passant', role: p.title || ent.title || ent.role || 'Bewohner',
      livePosition: () => npcsSvc?.getPosition?.(id) || ent.root?.position || ent.position || p.position || null,
    };
    const handled = () => { try { p.handled = true; } catch { /* frozen payload */ } };
    const active = this.list.find((m) => m.kind === 'side');
    // the npcs system's own lamplighter = Ettore: give a story hint
    if (id === 'laternenanzuender') {
      handled();
      const step = this.currentStep();
      const hint = step ? `Denk an deine Aufgabe: ${this.fillText(step.text)}.` : 'Jede Flamme ist ein Versprechen, Kurier. Halte sie.';
      this.say([{ who: 'ettore', text: hint }]);
      return;
    }
    if (active?.data.giverId === id && active.data.returnTo) { handled(); active.data.onReturn?.(); return; }
    if (active) { handled(); this.say([{ speaker: npc.name, title: npc.role, text: 'Du hast doch schon genug zu tun, Kurier!', color: '#d8c8b0' }]); return; }
    if (!this.hasQuestFor(npc)) return; // let the NPC system show its own chatter
    handled();
    let h = 0; for (const c of String(id)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    const open = SIDE_QUESTS.filter((q) => !this.st.sideDone.includes(q.id));
    const q = open[(h + this.st.sideDone.length) % open.length];
    this.st.sideGiven[id] = this.env?.day || 1;
    this.startSideQuest(q, npc);
  }
  /** Show "!" quest markers on the npcs system's named quest givers (throttled). */
  syncNpcMarkers() {
    const N = this.game.get('npcs');
    if (!N?.setMarker || !N.named) return;
    this._npcMarks = this._npcMarks || {};
    for (const n of N.named) {
      if (n.kind !== 'quest') continue;
      const want = n.id === 'laternenanzuender' ? null : this.hasQuestFor({ id: n.id }) ? 'quest' : null;
      if (this._npcMarks[n.id] !== want) { this._npcMarks[n.id] = want; N.setMarker(n.id, want); }
    }
  }
  startSideQuest(q, npc = {}) {
    if (typeof q === 'string') q = SIDE_QUESTS.find((x) => x.id === q);
    if (!q) return null;
    const name = npc.name || 'Passant';
    const giverId = npc.id ?? npc.name ?? 'npc';
    const npcPos = () => npc.livePosition?.() || npc.position || npc.object?.position || npc.group?.position || null;
    const speak = (ls) => this.say(ls.map((text) => ({ speaker: name, text: this.fillText(text), color: '#c79cff', title: npc.role || 'Bewohner' })));
    const finish = (mm) => {
      if (mm.status !== 'active') return;
      this.st.sideDone.push(q.id); this.st.stats.sideQuests++;
      this.grant(q.money, q.xp, 'Nebenauftrag');
      this.celebrate(this.playerPos(new THREE.Vector3()), COLORS.side);
      this.notify(`Nebenauftrag erledigt: ${q.title} · +${fmtLire(q.money)}`, 'success');
      this.sfx('quest_complete');
      this.complete(mm, { quest: q.id });
      speak(q.outro || []);
    };
    this.emit('npc:quest', { npc, quest: { id: q.id, title: q.title, type: q.type } });
    const begin = () => {
      if (q.type === 'errand') {
        const to = this.resolvePlace(q.to);
        const m = this.startDelivery({
          from: { position: this.playerPos(new THREE.Vector3()), name }, to, cargo: q.cargo, timeLimit: q.time, side: q.id, title: q.title, client: name,
          onComplete: (mm) => { this.st.sideDone.push(q.id); this.st.stats.sideQuests++; this.grant(q.money, q.xp, 'Nebenauftrag'); this.notify(`Nebenauftrag erledigt: ${q.title} · +${fmtLire(q.money)}`, 'success'); speak(q.outro || []); },
        });
        m.data.giverId = giverId;
        return m;
      }
      const m = this.create('side', { title: q.title, tag: 'Nebenauftrag', giver: name, reward: { money: q.money, xp: q.xp }, data: { quest: q.id, giverId, exclusive: q.type === 'race' } });
      const H = this.hooks.get(m);
      if (q.type === 'find') {
        const P = this.resolvePlace(q.area);
        m.objective = `Suche im Gebiet: ${P.name}`; m.data.hold = 0;
        this.setTarget(m, P.position, P.name, q.radius);
        H.update = (mm, dt) => {
          if (mm.data.returnTo) {
            const np = npcPos(); if (np) this.setTargetLive(mm, np, name, 3);
            return;
          }
          const d = this.playerPos(_v2).distanceTo(mm.target);
          if (d < q.radius) { mm.data.hold += dt; mm.progress = mm.data.hold / q.hold; }
          if (mm.data.hold >= q.hold) {
            this.say([{ who: 'kurier', text: q.found }]);
            this.sfx('quest_found');
            mm.data.returnTo = true; mm.progress = null;
            mm.objective = `Kehre zu ${name} zurück`;
            const np = npcPos();
            if (np) this.setTarget(mm, np, name, 3); else this.after(2.5, () => finish(mm));
            this.emit('mission:update', { mission: mm });
          }
        };
        H.arrive = (mm) => { if (mm.data.returnTo) finish(mm); else mm._arrived = false; };
        m.data.onReturn = () => finish(m);
      } else if (q.type === 'race') {
        const rng = makeRng((Date.now() & 0xffff) + 7);
        const pts = [];
        let cur = this.playerPos(new THREE.Vector3());
        for (let i = 0; i < q.checkpoints; i++) {
          let best = null;
          for (let k = 0; k < 24; k++) {
            const p = this.world?.randomRoadPoint?.({ kind: 'any', rng });
            if (!p) continue;
            const d = p.distanceTo(cur);
            if (d > 45 && d < 110) { best = p; break; }
            if (!best || Math.abs(d - 75) < Math.abs(best.distanceTo(cur) - 75)) best = p;
          }
          if (!best) best = cur.clone().add(new THREE.Vector3(60 * Math.cos(i), 0, 60 * Math.sin(i)));
          pts.push(best.clone()); cur = best;
        }
        m.data.pts = pts; m.data.i = 0;
        m.timer = m.timeLimit = q.time; m.markerKind = 'checkpoint'; m.color = COLORS.checkpoint;
        const go = () => { m.objective = `Kontrollpunkt ${m.data.i + 1}/${pts.length}`; m.progress = m.data.i / pts.length; this.setTarget(m, pts[m.data.i], `Kontrollpunkt ${m.data.i + 1}`, 6); this.emit('mission:update', { mission: m }); };
        H.arrive = (mm) => {
          this.sfx('checkpoint', mm.target.clone());
          this.bursts?.emit({ x: mm.target.x, y: mm.target.y + 1, z: mm.target.z }, { count: 30, color: COLORS.checkpoint, speed: 6 });
          mm.data.i++; mm.timer += 4; // small time bonus per checkpoint
          if (mm.data.i >= pts.length) finish(mm); else go();
        };
        H.timeout = (mm) => { this.fail(mm, 'Wette verloren – zu langsam!'); return true; };
        go();
      } else if (q.type === 'photo') {
        const P = this.resolvePlace(q.poi);
        m.objective = `Fotografiere: ${P.name} (Fotomodus ${this.label('photo')})`;
        this.setTarget(m, P.position, P.name, q.range * 0.3);
        H.arrive = (mm) => { mm._arrived = false; };
        H.event = (mm, type) => {
          if (type === 'photo:taken' && this.playerPos(_v2).distanceTo(P.position) < q.range) this.after(0.4, () => finish(mm));
        };
      }
      this.start(m);
      this.focusId = m.id;
      return m;
    };
    speak(q.intro || []).then(begin);
    return q;
  }

  // =================================================================== daily challenges
  refreshDaily(day = this.env?.day || 1, force = false) {
    const D = this.st.daily;
    if (!force && D.day === day && D.list.length) return D.list;
    const rng = makeRng(day * 104729 + (this.world?.seed || 1337));
    const chosen = [];
    const metrics = new Set();
    for (const c of shuffle(DAILY_POOL, rng)) {
      if (metrics.has(c.metric)) continue;
      metrics.add(c.metric); chosen.push(c);
      if (chosen.length >= 3) break;
    }
    const sc = 1 + Math.min(1, (day - 1) * 0.05);
    D.day = day;
    D.list = chosen.map((c) => ({ id: c.id, text: c.text, metric: c.metric, target: c.target, progress: 0, done: false, money: Math.round(c.money * sc), xp: Math.round(c.xp * sc) }));
    this.emit('challenge:refresh', { day, list: D.list });
    return D.list;
  }
  bump(metric, amount = 1, mode = 'add') {
    for (const c of this.st.daily.list) {
      if (c.done || c.metric !== metric) continue;
      c.progress = mode === 'max' ? Math.max(c.progress, amount) : c.progress + amount;
      if (c.progress >= c.target) {
        c.progress = c.target; c.done = true;
        this.grant(c.money, c.xp, 'Tagesaufgabe');
        this.notify(`Tagesaufgabe erfüllt: ${c.text} · +${fmtLire(c.money)}`, 'success');
        this.sfx('challenge_complete');
        this.emit('challenge:complete', { challenge: c });
        if (this.st.daily.list.every((x) => x.done)) { this.grant(150, 200, 'Alle Tagesaufgaben'); this.notify('Alle Tagesaufgaben erledigt! Bonus +150 ₤', 'success'); this.emit('challenge:allComplete', { day: this.st.daily.day }); }
      }
    }
  }
  dailyEvent(kind, p) {
    if (kind === 'delivery') {
      const m = p.mission, r = p.result;
      this.bump('deliveries', 1);
      if (m.fragile && m.condition >= 99) this.bump('fragilePerfect', 1);
      if (r.grade === 'S') this.bump('gradeS', 1);
      if (r.breakdown.tips) this.bump('tips', r.breakdown.tips);
    } else if (kind === 'rescue') this.bump('rescues', 1);
    else if (kind === 'nightNoLanternLost') this.bump('nightNoLanternLost', 1);
  }
  dailyProgressText(c) {
    if (c.metric === 'rideKm') return `${c.progress.toFixed(1).replace('.', ',')}/${c.target} km`;
    if (c.metric === 'airBest') return `${c.progress.toFixed(1).replace('.', ',')}/${String(c.target).replace('.', ',')} s`;
    if (c.metric === 'boostTime' || c.metric === 'beamTime') return `${Math.floor(c.progress)}/${c.target} s`;
    return `${Math.floor(c.progress).toLocaleString('de-DE')}/${c.target.toLocaleString('de-DE')}`;
  }

  // =================================================================== tutorial
  startTutorial() {
    this.skipTutorial(true);
    this.st.tutorialStarted = true; this.st.tutorialDone = false;
    this.clearOffers();
    const m = this.create('tutorial', { id: 'tutorial', title: 'Willkommen in Vespera', tag: 'Einführung', data: { i: -1 } }, {
      update: (mm, dt) => this.tutorialUpdate(mm, dt),
      event: (mm, type, p) => this.tutorialEvent(mm, type, p),
    });
    this.start(m);
    this.tut = m;
    this.say([
      { who: 'ettore', text: 'Willkommen in Vespera, Kurier! Die Stadt braucht flinke Räder – und ein mutiges Herz.' },
      { who: 'ettore', text: 'Zeig mir, was du kannst. Ein paar Schritte zuerst…' },
    ]);
    this.tutorialStep(0);
    this.emit('tutorial:start', {});
    return m;
  }
  tutorialStep(i) {
    const m = this.tut; if (!m) return;
    const s = TUTORIAL[i];
    if (!s) { this.finishTutorial(); return; }
    m.data = { i, t: 0, acc: 0, start: this.playerPos(new THREE.Vector3()), odo: this.vehicle?.odometer || 0 };
    m.progress = null;
    m.objective = this.fillText(s.text);
    m.hint = s.hint;
    this.setTarget(m, null);
    const C = this.game.get('combat');
    if (s.id === 'mount') { const v = this.vehicle; if (v?.position) this.setTarget(m, v.position, 'Dein Roller', 2.2); if (this.mounted) this.after(0.6, () => this.tutorialAdvance('mount')); }
    if (s.id === 'deliver') {
      const pp = this.playerPos(new THREE.Vector3());
      const dps = shuffle(this.deliveryPoints());
      const to = dps.find((d) => { const dd = d.position.distanceTo(pp); return dd > 70 && dd < 170; }) || dps[0];
      if (!to) { this.after(0.5, () => this.tutorialAdvance('deliver')); }
      else {
        m.data.sub = this.startDelivery({
          from: { position: pp, name: 'Corso' }, to, cargo: 'brot', tutorial: true, noFail: true, pay: 60,
          timeLimit: Math.round(this.pathLength(pp, to.position) / 6 + 40), client: 'Nonna Pina', title: 'Frisches Brot für Nonna Pina',
          onComplete: () => this.after(1.2, () => this.tutorialAdvance('deliver')),
          onFail: () => this.after(1, () => this.tutorialStep(i)),
        });
      }
    }
    if (s.id === 'beam') {
      if (!C) { this.after(0.5, () => this.tutorialAdvance('beam')); }
      else {
        try { C.refillOil?.(); const p = this.playerPos(new THREE.Vector3()); const f = this.player?.forward || { x: 0, z: 1 }; C.spawnDummy?.({ x: p.x + f.x * 7, y: p.y, z: p.z + f.z * 7 }, { hp: 160, respawn: 2 }); } catch (e) { console.warn('[missions] dummy', e); }
      }
    }
    if (s.id === 'flare') {
      if (!C) { this.after(0.5, () => this.tutorialAdvance('flare')); }
      else if ((this.game.state.combat?.flares ?? 1) < 1) C.addFlares?.(2);
    }
    this.emit('tutorial:step', { index: i, id: s.id, text: m.objective, hint: s.hint });
    this.emit('mission:update', { mission: m });
    this.sfx('tutorial_step', undefined, 0.6);
  }
  tutorialAdvance(id) {
    const m = this.tut; if (!m || m.status !== 'active') return;
    const s = TUTORIAL[m.data.i]; if (!s || s.id !== id) return;
    this.sfx('objective_complete');
    this.emit('tutorial:stepComplete', { index: m.data.i, id });
    m.data.i = -1;
    this.after(0.6, () => this.tutorialStep(TUTORIAL.indexOf(s) + 1));
  }
  tutorialUpdate(m, dt) {
    const i = m.data.i; const s = TUTORIAL[i]; if (!s) return;
    m.data.t += dt;
    if (s.id === 'move') {
      const d = this.playerPos(_v2).distanceTo(m.data.start);
      m.progress = Math.min(1, d / 6);
      if (d > 6 || this.mounted) this.tutorialAdvance('move');
    } else if (s.id === 'mount') {
      const v = this.vehicle; if (v?.position && !this.mounted) this.setTargetLive(m, v.position, 'Dein Roller', 2.2);
      if (this.mounted) this.tutorialAdvance('mount');
    } else if (s.id === 'ride') {
      const odo = this.vehicle?.odometer;
      const d = odo != null ? odo - m.data.odo : this.playerPos(_v2).distanceTo(m.data.start);
      m.progress = Math.min(1, d / 120);
      if (d >= 120) this.tutorialAdvance('ride');
    } else if (s.id === 'beam') {
      const C = this.game.get('combat');
      if (C?.beam?.active || this.game.state.combat?.beam) m.data.acc += dt;
      m.progress = Math.min(1, m.data.acc / 1.5);
      if (m.data.acc >= 1.5) this.tutorialAdvance('beam');
    }
  }
  tutorialEvent(m, type) {
    const s = TUTORIAL[m.data.i]; if (!s) return;
    if (s.id === 'mount' && type === 'vehicle:mount') this.tutorialAdvance('mount');
    if (s.id === 'flare' && (type === 'combat:flareThrow' || type === 'combat:throw')) this.tutorialAdvance('flare');
  }
  finishTutorial() {
    const m = this.tut; this.tut = null;
    try { this.game.get('combat')?.clearDummies?.(); } catch { /* ignore */ }
    this.st.tutorialDone = true;
    if (m) { this.grant(100, 150, 'Einführung'); this.complete(m, { tutorial: true }); }
    this.notify('Einführung abgeschlossen! Halte Ausschau nach Lieferaufträgen (goldene Lichtsäulen).', 'success');
    this.emit('tutorial:complete', {});
    this.say([{ who: 'ettore', text: 'Nicht schlecht, gar nicht schlecht! Komm zum Sonnenbrunnen auf der Piazza, wenn du so weit bist.' }]);
    if (!this.st.story.started) this.after(2.5, () => { if (!this.st.story.started) this.startStory(0); });
  }
  skipTutorial(silent = false) {
    if (this.tut) {
      const m = this.tut; this.tut = null;
      if (m.data.sub?.status === 'active') this.end(m.data.sub, 'abandoned', { reason: 'tutorial' });
      this.end(m, 'abandoned', { reason: 'skip' });
      try { this.game.get('combat')?.clearDummies?.(); } catch { /* ignore */ }
    }
    if (!silent) { this.st.tutorialDone = true; this.st.tutorialStarted = true; if (!this.st.story.started) this.startStory(0); }
  }

  // =================================================================== shards
  collectShard(s, silent = false) {
    if (typeof s === 'string' || typeof s === 'number') s = this.shards?.list.find((x) => x.id === s || x.index === s);
    if (!s) return;
    s.collected = true;
    if (!this.st.shards.includes(s.id)) this.st.shards.push(s.id);
    if (silent) return;
    const n = this.shards.collectedCount, total = this.shards.total;
    this.st.stats.shards = n;
    this.grant(25, 60, 'Sonnensplitter');
    this.bursts?.emit(s.position, { count: 60, color: '#ffcf5a', speed: 7, up: 5 });
    this.emit('vfx', { type: 'shard_pickup', position: s.position.clone(), color: '#ffcf5a' });
    this.sfx('shard_pickup', s.position.clone(), 1);
    this.emit('camera:fovPunch', { amount: 3 });
    this.emit('shard:collected', { id: s.id, index: s.index, count: n, total, position: s.position.clone(), name: s.name });
    this.notify(`Sonnensplitter gefunden! (${n}/${total})`, 'collect');
    this.fallback?.flashShards(n, total);
    this.bump('shards', 1);
    const miles = { 10: [300, 400, 'Sonnensammler'], 20: [700, 800, 'Lichtfänger'], 30: [1500, 2000, 'Herz der Sonne'] };
    if (miles[n]) {
      const [mo, xp, title] = miles[n];
      this.grant(mo, xp, 'Sonnensplitter-Meilenstein');
      this.emit('achievement', { id: `shards_${n}`, title });
      this.emit('shard:milestone', { count: n, title, money: mo, xp });
      this.notify(`Meilenstein: ${title}! +${fmtLire(mo)}`, 'success');
    }
  }

  // =================================================================== frame
  update(dt, raw) {
    const g = this.game;
    const playing = g.state.mode === 'playing';
    const t = g.realTime;
    const cam = g.camera?.position || this.playerPos(_v2);
    this.markers?.update(raw, t, cam);
    this.bursts?.update(raw);
    const pp = this.playerPos(new THREE.Vector3());
    // figures idle
    for (const F of this.figures.values()) F.fig.update(raw, t, F.position.distanceTo(pp) < 20 ? pp : null);
    // shards (visual always; pickup only while playing)
    if (this.shards) {
      const env = this.env;
      const picked = this.shards.update(raw, t, playing ? pp : null, this.mounted ? 3 : 2.2, env?.nightFactor ?? 0);
      for (const s of picked) this.collectShard(s);
    }
    this.fallback?.setVisible(playing && !g.state.photoMode);
    if (!playing || dt <= 0) { this.hud.visible = false; this.fallback?.update(raw, this.hud); this.setPrompt(null); return; }
    this.time += dt;
    // timers
    for (let i = this.timers.length - 1; i >= 0; i--) { const tm = this.timers[i]; if ((tm.t -= dt) <= 0) { this.timers.splice(i, 1); try { tm.fn(); } catch (e) { console.error('[missions] timer', e); } } }
    // dialogue
    const D = this.dialogue;
    if (D.current) {
      D.t -= dt; D.min -= dt;
      if (D.t <= 0) this.nextLine();
      else if (D.min <= 0 && (this.input?.pressed?.('interact') || this.input?.pressed?.('confirm'))) { this.nextLine(); this.input?.consume?.('interact'); }
    }
    // missions
    const speed = this.playerSpeed();
    for (const m of [...this.list]) {
      if (m.status !== 'active') continue;
      const h = this.hooks.get(m);
      try { h?.update?.(m, dt); } catch (e) { console.error('[missions] update', m.id, e); }
      if (m.status !== 'active') continue;
      if (m.timer != null) {
        const before = m.timer;
        m.timer -= dt;
        if (m.timer < 10 && Math.ceil(m.timer) !== Math.ceil(before) && m.timer > 0) this.sfx('timer_tick', undefined, 0.5);
        if (m.timer <= 0) { if (!h?.timeout?.(m)) this.fail(m, 'Zeit abgelaufen'); continue; }
      }
      if (m.target && !m._arrived) {
        const dx = pp.x - m.target.x, dz = pp.z - m.target.z;
        const r = m.radius + (this.mounted ? 1.2 : 0);
        if (dx * dx + dz * dz < r * r) {
          m._arrived = true;
          if (h?.arrive) h.arrive(m);
          else if (m.kind === 'story' && this._step?.arrive) this._step.arrive();
        }
      }
    }
    // offers
    this.updateOffers(dt);
    // interactables / prompt
    let best = null, bd = Infinity;
    if (!D.current) for (const it of this.interactables) {
      const dx = pp.x - it.position.x, dz = pp.z - it.position.z, d = dx * dx + dz * dz;
      if (d < it.radius * it.radius && d < bd) { bd = d; best = it; }
    }
    if (best) {
      this.setPrompt(typeof best.text === 'function' ? best.text() : best.text);
      if (this.input?.pressed?.('interact')) { this.input?.consume?.('interact'); this.sfx('ui_confirm'); best.onInteract?.(); }
    } else this.setPrompt(null);
    // daily metric polling
    const v = this.vehicle;
    if (v && this.mounted) {
      const odo = v.odometer;
      if (odo != null) { if (this._lastOdo != null && odo > this._lastOdo) this.bump('rideKm', (odo - this._lastOdo) / 1000); this._lastOdo = odo; }
      if (v.boosting) this.bump('boostTime', dt);
    } else this._lastOdo = v?.odometer ?? null;
    if (g.state.combat?.beam) this.bump('beamTime', dt);
    // npc quest markers + story figure visibility
    if ((this._npcT = (this._npcT ?? 0) - dt) <= 0) { this._npcT = 1.5; try { this.syncNpcMarkers(); } catch { /* ignore */ } this.syncFigures(pp); }
    // shard hum
    if (this.shards && (this._humT -= dt) <= 0) {
      this._humT = 2.2;
      const nb = this.shards.nearest(pp);
      if (nb && nb.distance < 18) this.sfx('shard_hum', nb.shard.position.clone(), clamp(1 - nb.distance / 18, 0.1, 1) * 0.6);
    }
    // route guide + HUD
    this.updateRoute(dt, pp, speed);
    this.buildHud(pp);
    this.fallback?.update(dt, this.hud);
  }
  setPrompt(text) {
    if (text === this.prompt) return;
    const was = this.prompt;
    this.prompt = text;
    this.emit('ui:prompt', { id: 'missions', text: text || (was || ''), visible: !!text, action: 'interact' });
    this.fallback?.showPrompt(text);
  }
  updateRoute(dt, pp, speed) {
    const R = this.route; if (!R) return;
    const a = this.active;
    const tgt = a?.target && !a.hideMarker ? a.target : null;
    R.enabled = this.guide && !!tgt && !(a.kind === 'night');
    if (!tgt) { R.setPath(null); R.update(dt, pp, null, speed); this.routePath = null; return; }
    R.color.set(a.markerColor || a.color);
    this.routeT -= dt;
    const moved = this.routeFrom.distanceToSquared(pp) > 64, tmoved = this.routeTarget.distanceToSquared(tgt) > 9;
    if (this.routeT <= 0 && (moved || tmoved || !R.path)) {
      this.routeT = 0.9;
      this.routeFrom.copy(pp); this.routeTarget.copy(tgt);
      let path = null;
      try { path = this.world?.findPath?.(pp, tgt, { maxNodes: 25000 }); } catch { path = null; }
      if (!path || path.length < 2) path = [pp.clone(), tgt.clone()];
      else path.push(tgt.clone());
      R.setPath(path);
      this.routePath = path;
    }
    const w = this.world;
    R.update(dt, pp, w ? (x, z) => w.groundHeight(x, z) : null, speed);
  }
  buildHud(pp) {
    const a = this.active;
    const H = this.hud;
    H.visible = !!a;
    H.daily = this.st.daily.list.map((c) => ({ id: c.id, text: c.text, progress: c.progress, target: c.target, done: c.done, progressText: this.dailyProgressText(c) }));
    H.shards = { collected: this.shards?.collectedCount || 0, total: this.shards?.total || 0 };
    H.dialogue = this.dialogue.current ? { speaker: this.dialogue.current.speaker, text: this.dialogue.current.text } : null;
    H.prompt = this.prompt;
    H.offers = this.offers.map((o) => ({ id: o.id, cargo: o.cargo.name, fragile: o.cargo.fragile, from: o.from.name, to: o.to.name, pay: o.pay, timeLimit: o.timeLimit, position: o.from.position }));
    H.chapter = this.st.story.started && !this.st.story.complete ? { index: this.st.story.chapter, title: this.currentChapter()?.title, name: this.currentChapter()?.name } : null;
    H.count = this.list.length;
    if (!a) { H.id = null; H.kind = null; H.title = ''; H.objective = ''; H.timer = null; H.distance = null; H.target = null; H.condition = null; H.tip = null; H.progress = null; return; }
    H.id = a.id; H.kind = a.kind; H.tag = (a.tag || '').toUpperCase(); H.title = a.title; H.objective = a.objective; H.hint = a.hint || null;
    H.objectives = a.objectives;
    H.color = a.color;
    H.timer = a.timer ?? a.displayTimer ?? null; H.timeLimit = a.timer != null ? a.timeLimit : null;
    H.timerWarn = a.timer != null && a.timer < 10;
    H.target = a.target ? { x: a.target.x, y: a.target.y, z: a.target.z } : null;
    H.targetName = a.targetName;
    H.distance = a.target ? Math.hypot(pp.x - a.target.x, pp.z - a.target.z) : null;
    H.condition = a.fragile ? a.condition : null; H.fragile = !!a.fragile;
    H.cargo = a.cargo?.name || null;
    H.tip = a.data?.delivery ? Math.round(a.data.tips) : null;
    H.progress = a.progress ?? null;
    H.route = this.routePath || null;
    const st = this.st.hud || (this.st.hud = {});
    st.title = H.title; st.objective = H.objective; st.timer = H.timer; st.distance = H.distance; st.kind = H.kind;
  }

  // =================================================================== lifecycle
  reset() {
    this.clearDialogue();
    for (const m of [...this.list]) this.end(m, 'abandoned', { reason: 'reset' });
    this.clearOffers();
    this.interactables.length = 0;
    this.cleanupStep();
    for (const who of [...this.figures.keys()]) this.removeFigure(who);
    for (const h of this.wachfeuer) { try { h.remove?.(); } catch { /* ignore */ } }
    this.wachfeuer.length = 0;
    this.timers.length = 0;
    this.tut = null; this.storyM = null; this.focusId = null;
    this.night = { active: false, n: 0, startedAt: 0, boss: false };
  }
  newGame() {
    this.reset();
    const fresh = defaultState();
    Object.keys(this.st).forEach((k) => delete this.st[k]);
    Object.assign(this.st, fresh);
    this.game.state.missions = this.st;
    this.shards?.setCollected([]);
    this.refreshDaily(1, true);
  }
  load() {
    const saved = this.game.state.missions;
    this.reset();
    const fresh = defaultState();
    this.st = Object.assign(fresh, saved || {});
    this.st.story = { ...fresh.story, ...(saved?.story || {}) };
    this.st.stats = { ...fresh.stats, ...(saved?.stats || {}) };
    this.st.daily = saved?.daily?.list ? saved.daily : fresh.daily;
    this.game.state.missions = this.st;
    this.shards?.setCollected(this.st.shards);
    this.refreshDaily(this.env?.day || this.st.daily.day || 1);
    if (this.st.story.started && !this.st.story.complete) this.startStory(this.st.story.chapter, this.st.story.step);
    this.restoreWachfeuer();
  }
  getState() { return this.st; }
}

// ===================================================================== system
let M = null;
const offs = [];

const FORWARD = [
  'vehicle:drift', 'vehicle:crash', 'vehicle:land', 'vehicle:mount', 'vehicle:dismount', 'vehicle:takeoff', 'player:damaged', 'player:died',
  'enemy:lanternOut', 'enemy:lanternRelit', 'enemy:killed', 'boss:defeated', 'boss:spawn', 'combat:flareThrow', 'combat:throw', 'combat:beam',
  'photo:taken', 'mission:night', 'mission:nightEnd',
];

export default {
  name: 'missions',
  order: 60,
  init(game) {
    M = new Missions(game);
    const ev = game.events;
    const on = (t, fn) => offs.push(ev.on(t, fn));
    const svc = {
      get active() { return M.active; },
      get list() { return M.list.slice(); },
      get offers() { return M.offers.slice(); },
      get hud() { return M.hud; },
      get route() { return M.routePath || null; },
      get dialogueActive() { return M.dialogueActive; },
      get dialogue() { return M.dialogue.current; },
      get story() { const S = M.st.story; const ch = M.currentChapter(); return { ...S, title: ch?.title, name: ch?.name, stepText: M.currentStep()?.text || null, chapters: CHAPTERS.length }; },
      get daily() { return M.st.daily.list; },
      get shards() { return { collected: M.shards?.collectedCount || 0, total: M.shards?.total || 0, list: M.shards?.list.map((s) => ({ id: s.id, position: s.position, collected: s.collected, name: s.name })) || [] }; },
      get stats() { return M.st.stats; },
      get night() { return { ...M.night }; },
      get markers() { return M.markers; },
      get manager() { return M; },
      startTutorial: () => M.startTutorial(),
      skipTutorial: () => M.skipTutorial(false),
      get tutorialActive() { return !!M.tut; },
      startStory: (ch = 0, step = 0) => M.startStory(ch, step),
      skipStoryStep: () => { if (M.currentStep()) { M.clearDialogue(); M.advanceStory(); } },
      acceptOffer: (o) => M.acceptOffer(o),
      startDelivery: (opts) => M.startDelivery(opts),
      startRescue: (opts) => M.startRescue(opts),
      startSideQuest: (q, npc) => M.startSideQuest(q, npc),
      hasQuestFor: (npc) => M.hasQuestFor(npc),
      handlesNpcQuests: true,
      abandon: (m) => M.abandon(m),
      track: (id) => M.track(id),
      complete: (m, extra) => M.complete(m, extra),
      fail: (m, reason) => M.fail(m, reason),
      say: (lines, opts) => M.say(lines, opts),
      skipDialogue: () => M.skipDialogue(),
      clearDialogue: () => M.clearDialogue(),
      collectShard: (id) => M.collectShard(id),
      refreshDaily: (day, force = true) => M.refreshDaily(day, force),
      setGuide: (b) => { M.guide = !!b; },
      resolvePlace: (k) => M.resolvePlace(k),
      getState: () => M.getState(),
      reset: () => M.newGame(),
    };
    M.service = svc;
    game.provide('missions', svc);

    const setupWorld = () => {
      if (M.shards || !game.scene) return;
      const world = game.get('world');
      if (!world) return;
      try {
        M.markers = new MarkerManager(game.scene);
        M.route = new RouteGuide(game.scene);
        M.bursts = new Bursts(game.scene);
        M.shards = new ShardField(game, world, game.get('materials'));
        M.shards.setCollected(M.st.shards);
        for (const m of M.list) M.syncMarker(m);
      } catch (e) { console.error('[missions] visuals', e); }
    };
    setupWorld();
    on('service:world', () => setupWorld());

    for (const t of FORWARD) on(t, (p) => {
      for (const m of [...M.list]) { try { M.hooks.get(m)?.event?.(m, t, p); } catch (e) { console.error('[missions] event', t, e); } }
    });
    // daily metrics from events
    on('vehicle:drift', (p) => { if (p?.score) { M.bump('driftBest', p.score, 'max'); M.bump('driftTotal', p.score); } });
    on('vehicle:land', (p) => { if (p?.airTime) M.bump('airBest', p.airTime, 'max'); });
    on('vehicle:takeoff', () => M.bump('jumps', 1));
    on('enemy:killed', (p) => { M.bump('kills', 1); if (p?.by === 'ram' || p?.source === 'ram' || p?.by?.source === 'ram') M.bump('ramKills', 1); });
    on('combat:kill', (p) => { if (p?.source === 'ram' && p?.target?.isEnemy) M.bump('ramKills', 1); });
    on('combat:flareThrow', () => M.bump('flares', 1));

    // nights
    const nightStart = (p) => M.onNightStart(p?.night, p?.boss);
    const nightEnd = (p) => {
      if (!M.night.active) return;
      const n = M.night.n;
      M.onNightEnd(n, p?.survived !== false, p);
      ev.emit('mission:nightEnd', { night: n, survived: p?.survived !== false });
    };
    on('night:start', nightStart);
    on('enemies:nightStart', nightStart);
    on('night:end', nightEnd);
    on('enemies:nightEnd', nightEnd);
    on('time:phase', (p) => {
      if (p?.phase === 'night' && p.prev) M.after(4, () => { if (!M.night.active && M.env?.phase === 'night') M.onNightStart(M.env?.day || 1); });
      if ((p?.phase === 'dawn' || p?.phase === 'day') && M.night.active) nightEnd({ survived: true });
    });
    on('time:day', (p) => M.refreshDaily(p?.day, false));

    // NPC side quests
    on('npc:interact', (p) => M.onNpcInteract(p));
    // dialogue skip requests from the UI
    on('dialogue:advance', () => M.skipDialogue());
    on('dialogue:next', () => M.skipDialogue());
    on('dialogue:skipAll', () => M.clearDialogue());
    // requests
    on('missions:startTutorial', () => M.startTutorial());
    on('missions:startStory', (p) => M.startStory(p?.chapter || 0, p?.step || 0));
    on('missions:acceptOffer', (p) => M.acceptOffer(p?.index ?? p?.offer ?? 0));
    on('missions:abandon', (p) => M.abandon(p?.id));
    on('missions:track', (p) => M.track(p?.id));

    // lifecycle
    on('game:new', () => M.newGame());
    on('game:load', () => M.load());
    on('game:save', () => { game.state.missions = M.st; });
    on('mode', ({ mode }) => {
      // Without a director: start the tutorial the first time we enter gameplay.
      if (mode === 'playing' && !game.get('director') && !M.st.tutorialStarted && !M.st.story.started) M.after(1.2, () => { if (!M.st.tutorialStarted && !M.st.story.started) M.startTutorial(); });
    });
    on('ready', () => {
      setupWorld();
      if (!M.st.daily.list.length) M.refreshDaily(M.env?.day || 1, true);
      if (!game.get('ui') && game.ui) { try { M.fallback = new FallbackUi(game.ui); } catch (e) { console.warn('[missions] fallback ui', e); } }
      if (M.env?.isNight) M.after(4, () => { if (!M.night.active && M.env?.phase === 'night') M.onNightStart(M.env.day); });
    });
  },
  update(dt, game, raw) { M?.update(dt, raw ?? dt); },
  dispose() {
    for (const o of offs) o(); offs.length = 0;
    if (!M) return;
    M.reset();
    M.markers?.dispose(); M.route?.dispose(); M.bursts?.dispose(); M.shards?.dispose(); M.fallback?.dispose();
    M = null;
  },
};
