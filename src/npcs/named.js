// Named townsfolk: quest givers with idle animation, floating quest marker, name tag, interaction prompt and speech
// bubbles; the lamplighter's evening rounds; the street musician (with accordion music).
import * as THREE from 'three';
import { buildRosa, buildKurt, buildAdler, buildLamplighter, buildMusician } from './characters.js';
import { animate } from './rig.js';
import { nameTag, promptTag, speechBubble, disposeSprite } from './labels.js';
import { clamp, angleLerp, angleDiff, pick, mulberry32 } from './util.js';

const DEFS = [
  { id: 'rosa', name: 'Signora Rosa', title: 'Bäckerin', build: buildRosa, kind: 'quest', hours: [6.3, 20.3],
    place: { kinds: ['Bäckerei'], ids: ['shop_1'] },
    lines: ['Ah, Lichtkurier! Mein Brot wartet nicht – und die Kunden auch nicht!', 'Frisch aus dem Ofen, cara mia. Hast du Zeit für eine Lieferung?', 'Die Sonne steht hoch – genau richtig für Hefeteig.'] },
  { id: 'kurt', name: 'Kurt', title: 'Mechaniker', build: buildKurt, kind: 'quest', hours: [6.5, 20.3],
    place: { kinds: ['Fahrräder', 'Eisenwaren'], ids: ['shop_29', 'shop_10'] },
    lines: ['Na, wie schnurrt die alte Dame? Ich hör\'s am Auspuff, wenn was fehlt.', 'Bring mir Teile, ich bau dir was, das fliegt.', 'Öl, Schweiß und ein bisschen Liebe – mehr braucht so ein Roller nicht.'] },
  { id: 'adler', name: 'Bürgermeisterin Adler', title: 'Bürgermeisterin', build: buildAdler, kind: 'quest', hours: [7, 20.3],
    place: { ids: ['kirche', 'brunnen'], offset: 4 },
    lines: ['Vespera braucht Licht, Kurier. Und Menschen, die es tragen.', 'Die Glocken läuten bald. Sind die Laternen bereit?', 'Ich zähle auf Sie – die ganze Stadt tut es.'] },
  { id: 'laternenanzuender', name: 'Der Laternenanzünder', title: '???', build: buildLamplighter, kind: 'quest', hours: [17.2, 6.8], accent: '#ffb347',
    place: { ids: ['steg'], poi: 'steg' },
    lines: ['Jede Flamme ist ein Versprechen, Kurier. Halte sie.', 'Die Schatten kennen meinen Namen. Ich kenne ihren.', 'Hörst du sie flüstern? Noch ist es nur der Wind…'] },
  { id: 'musiker', name: 'Benedetto', title: 'Straßenmusikant', build: buildMusician, kind: 'ambient', hours: [9, 19.6],
    place: { poi: 'piazza', at: [-6, 13] },
    lines: ['Grazie mille!', 'Ein Walzer für die goldene Stunde!', 'Musik macht die Straßen heller, sì?'] },
];

const MARKER_COLORS = { quest: '#ffc34d', main: '#ff8a3d', talk: '#8fd3ff', new: '#ffe28a' };
const inHours = (h, [a, b]) => (a <= b ? h >= a && h < b : h >= a || h < b);

function makeMarker() {
  const g = new THREE.Group();
  const m = new THREE.MeshStandardMaterial({ color: 0x221a08, emissive: new THREE.Color(MARKER_COLORS.quest), emissiveIntensity: 3.2, roughness: 0.3, metalness: 0.2 });
  const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.035, 0.34, 10), m); bar.position.y = 0.2;
  const dot = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 8), m); dot.position.y = -0.06;
  const ringMat = new THREE.MeshBasicMaterial({ color: MARKER_COLORS.quest, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.45, 0.62, 40), ringMat);
  ring.rotation.x = -Math.PI / 2;
  g.add(bar, dot);
  return { group: g, mat: m, ring, ringMat };
}

export class NamedNpcs {
  constructor(ctx) {
    this.ctx = ctx;
    this.rng = mulberry32(55);
    this.list = [];
    this.map = new Map();
    this.promptFor = null;
    this.t = 0;
    for (const def of DEFS) {
      try { this._create(def); } catch (e) { console.warn('[npcs] could not create', def.id, e); }
    }
  }

  _place(def) {
    const world = this.ctx.world;
    const dps = world.spawnPoints?.deliveryPoints || [];
    let pos = null;
    const P = def.place;
    if (P.kinds) for (const k of P.kinds) { const d = dps.find((q) => q.kind === k); if (d) { pos = d.position.clone(); break; } }
    if (!pos && P.ids) for (const id of P.ids) { const d = dps.find((q) => q.id === id); if (d) { pos = d.position.clone(); break; } }
    if (!pos && P.poi) { const p = (world.pois || []).find((q) => q.id === P.poi); if (p) pos = p.position.clone(); }
    if (P.poi && P.at) { const p = (world.pois || []).find((q) => q.id === P.poi); if (p) pos = new THREE.Vector3(p.position.x + P.at[0], 0, p.position.z + P.at[1]); }
    if (!pos) pos = new THREE.Vector3(world.spawnPoints?.player?.x ?? 0, 0, (world.spawnPoints?.player?.z ?? 0) + 3);
    // face away from the nearest building / blocked side
    let bx = 0, bz = 0;
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2, x = Math.sin(a), z = Math.cos(a);
      for (const r of [1.5, 3]) if (!world.isWalkable?.(pos.x + x * r, pos.z + z * r)) { bx += x / r; bz += z / r; }
    }
    if (P.offset && (bx || bz)) { const l = Math.hypot(bx, bz); pos.x -= (bx / l) * P.offset; pos.z -= (bz / l) * P.offset; }
    // keep clear of colliders
    world.resolveCollision?.(pos, 0.5, null, { height: 1.7 });
    let yaw = (bx || bz) ? Math.atan2(-bx, -bz) : 0;
    if (def.id === 'musiker') { const pz = (world.pois || []).find((q) => q.id === 'brunnen'); if (pz) yaw = Math.atan2(pz.position.x - pos.x, pz.position.z - pos.z) + Math.PI; }
    pos.y = world.groundHeight?.(pos.x, pos.z) ?? 0;
    return { pos, yaw };
  }

  _create(def) {
    const rig = def.build();
    const root = new THREE.Group();
    root.name = 'npc-' + def.id;
    root.add(rig.root);
    const { pos, yaw } = this._place(def);
    root.position.copy(pos); root.rotation.y = yaw;
    this.ctx.scene.add(root);
    const tag = nameTag(def.name, def.title, def.accent || '#f2c27b');
    tag.position.set(0, def.id === 'laternenanzuender' ? 2.35 : 2.12, 0);
    root.add(tag);
    const prompt = promptTag('[E] Sprechen');
    prompt.position.set(0, 1.0, 0); prompt.visible = false;
    root.add(prompt);
    const bubble = speechBubble();
    bubble.position.set(0, 2.3, 0); bubble.visible = false;
    root.add(bubble);
    let marker = null;
    if (def.kind === 'quest') {
      marker = makeMarker();
      marker.group.position.set(0, def.id === 'laternenanzuender' ? 2.75 : 2.55, 0);
      root.add(marker.group);
      marker.ring.position.y = 0.03;
      root.add(marker.ring);
    }
    const e = {
      id: def.id, name: def.name, title: def.title, kind: def.kind, def, rig, root, tag, prompt, bubble, marker,
      markerType: def.kind === 'quest' ? 'quest' : null, home: { x: pos.x, z: pos.z, yaw }, yaw, available: true, forced: null,
      state: 'idle', stateT: 0, t: this.rng() * 10, bubbleT: 0, greetCd: 0, faceYaw: null, wasNear: false, interactions: 0,
      route: null, routeI: 0, path: null, pathI: 0, walkSpeed: 1.15, pendingVisible: null,
      get position() { return root.position; },
    };
    if (def.id === 'laternenanzuender') e.walkSpeed = 0.95;
    this.list.push(e); this.map.set(e.id, e);
    return e;
  }

  get(id) { return this.map.get(id); }

  setMarker(id, type) {
    const e = this.map.get(id); if (!e || !e.marker) return;
    e.markerType = type || null;
    if (type) { const c = new THREE.Color(MARKER_COLORS[type] || type); e.marker.mat.emissive.copy(c); e.marker.ringMat.color.copy(c); }
  }

  say(id, text, seconds = 4) {
    const e = this.map.get(id); if (!e) return;
    e.bubble.setText(text); e.bubble.visible = true; e.bubbleT = seconds;
    e.state = 'talk'; e.stateT = Math.max(e.stateT, Math.min(seconds, 4));
  }

  /** Lamplighter: build an evening route along nearby lanterns. */
  _lampRoute(e) {
    const env = this.ctx.game.get('environment'), world = this.ctx.world;
    const near = env?.lanternsNear?.(new THREE.Vector3(e.home.x, 0, e.home.z), 42, { includeUnlit: true }) || [];
    const stops = [];
    for (const L of near) {
      const p = L.position; if (!p || p.y < 2) continue;
      if (stops.some((s) => Math.hypot(s.lx - p.x, s.lz - p.z) < 7)) continue;
      // a walkable spot beside the lamp
      let best = null;
      for (let k = 0; k < 8 && !best; k++) {
        const a = (k / 8) * Math.PI * 2, x = p.x + Math.sin(a) * 0.9, z = p.z + Math.cos(a) * 0.9;
        if (world.isWalkable?.(x, z)) best = { x, z };
      }
      if (best) stops.push({ x: best.x, z: best.z, lx: p.x, lz: p.z, ly: p.y });
      if (stops.length >= 7) break;
    }
    // nearest-neighbour ordering from home
    const ordered = []; let cx = e.home.x, cz = e.home.z;
    while (stops.length) {
      let bi = 0, bd = Infinity;
      stops.forEach((s, i) => { const d = Math.hypot(s.x - cx, s.z - cz); if (d < bd) { bd = d; bi = i; } });
      const s = stops.splice(bi, 1)[0]; ordered.push(s); cx = s.x; cz = s.z;
    }
    e.route = ordered; e.routeI = 0; e.dirSign = 1;
  }

  _walkTo(e, x, z) {
    const world = this.ctx.world;
    const a = e.root.position;
    let path = null;
    if (world.navGrid?.lineOfSight?.(a.x, a.z, x, z)) path = [{ x, z }];
    else path = world.findPath?.(new THREE.Vector3(a.x, 0, a.z), new THREE.Vector3(x, 0, z), { maxNodes: 6000 })?.map((p) => ({ x: p.x, z: p.z })) || [{ x, z }];
    e.path = path; e.pathI = 0; e.state = 'walk';
  }

  update(dt, info) {
    const { game } = this.ctx;
    const hours = info.hours;
    const pl = info.player;
    const cam = game.camera;
    this.t += dt;
    let nearest = null, nearestD = Infinity;
    for (const e of this.list) {
      e.t += dt;
      // availability by time of day (or forced by missions)
      const want = e.forced !== null ? e.forced : inHours(hours, e.def.hours);
      if (want !== e.available) {
        const d = cam ? cam.position.distanceTo(e.root.position) : 999;
        if (d > 45 || !this.ctx.inView(e.root.position.x, e.root.position.z) || info.initial) {
          e.available = want; e.root.visible = want;
          if (want && e.id === 'laternenanzuender') { this._lampRoute(e); }
          if (!want) { e.root.position.set(e.home.x, e.root.position.y, e.home.z); e.state = 'idle'; e.path = null; }
          this.ctx.emit('npc:availability', { id: e.id, available: want });
        }
      }
      if (!e.available) continue;
      const pos = e.root.position;
      const dist = pl ? Math.hypot(pl.position.x - pos.x, pl.position.z - pos.z) : 999;
      e.dist = dist;
      // cheap LOD: skip animation far away
      const camD = cam ? cam.position.distanceTo(pos) : dist;
      e.root.visible = camD < 120;
      if (camD > 120) continue;

      e.stateT -= dt; e.greetCd -= dt;
      // greet when the player approaches
      if (dist < 9 && !e.wasNear && e.greetCd <= 0 && e.state === 'idle') { e.state = 'wave'; e.stateT = 1.6; e.greetCd = 50; }
      e.wasNear = dist < 9;

      // lamplighter rounds
      if (e.id === 'laternenanzuender' && e.route && e.route.length && e.state !== 'talk' && e.state !== 'wave') {
        if (e.state === 'idle' && e.stateT <= 0) {
          const s = e.route[e.routeI];
          this._walkTo(e, s.x, s.z);
          e.target = s;
        } else if (e.state === 'reach' && e.stateT <= 0) {
          this.ctx.emit('npc:lamplighter', { position: new THREE.Vector3(e.target.lx, e.target.ly, e.target.lz) });
          e.routeI += e.dirSign;
          if (e.routeI >= e.route.length || e.routeI < 0) { e.dirSign *= -1; e.routeI = clamp(e.routeI + e.dirSign * 2, 0, e.route.length - 1); }
          e.state = 'idle'; e.stateT = 1.2;
        }
      }
      if (e.state === 'walk' && e.path) {
        const p = e.path[e.pathI];
        const dx = p.x - pos.x, dz = p.z - pos.z, d = Math.hypot(dx, dz);
        if (d < 0.25) {
          e.pathI++;
          if (e.pathI >= e.path.length) {
            e.path = null;
            if (e.target) { e.state = 'reach'; e.stateT = 2.6; e.faceYaw = Math.atan2(e.target.lx - pos.x, e.target.lz - pos.z); }
            else { e.state = 'idle'; e.stateT = 2; }
          }
        } else {
          const sp = e.walkSpeed * dt;
          pos.x += dx / d * Math.min(sp, d); pos.z += dz / d * Math.min(sp, d);
          pos.y = this.ctx.world.groundHeight?.(pos.x, pos.z) ?? pos.y;
          e.yaw = angleLerp(e.yaw, Math.atan2(dx, dz), Math.min(1, dt * 5));
        }
      } else if (e.state === 'talk' || e.state === 'wave' || dist < 5) {
        // face the player when talking / close
        if (pl && dist < 7) e.yaw = angleLerp(e.yaw, Math.atan2(pl.position.x - pos.x, pl.position.z - pos.z), Math.min(1, dt * 3));
      } else if (e.state === 'reach' && e.faceYaw !== null) {
        e.yaw = angleLerp(e.yaw, e.faceYaw, Math.min(1, dt * 4));
      } else if (e.id !== 'laternenanzuender' && e.state === 'idle') {
        e.yaw = angleLerp(e.yaw, e.home.yaw, Math.min(1, dt * 1.2));
      }
      if ((e.state === 'wave' || e.state === 'talk') && e.stateT <= 0) e.state = e.path ? 'walk' : 'idle';
      e.root.rotation.y = e.yaw;

      // animation
      let headY = 0;
      if (pl && dist < 8 && e.state !== 'walk') headY = clamp(angleDiff(e.yaw, Math.atan2(pl.position.x - pos.x, pl.position.z - pos.z)), -0.9, 0.9);
      let st = e.state;
      if (e.id === 'musiker' && st === 'idle') st = 'play';
      animate(e.rig, st, e.t, { headY, speed: e.walkSpeed });
      if (e.rig.bellows) {
        const sq = Math.sin(e.t * 2.6);
        e.rig.bellows.scale.x = 1 + 0.45 * sq * (st === 'play' ? 1 : 0.1);
      }
      if (e.rig.glows) {
        const fl = 4.5 + Math.sin(e.t * 13) * 0.8 + Math.sin(e.t * 7.3) * 0.6;
        e.rig.glows[0].material.emissiveIntensity = fl;
        e.rig.glows[1].material.emissiveIntensity = fl * 0.7;
      }

      // marker / tag / bubble
      const camDist = camD;
      if (e.marker) {
        const show = !!e.markerType && camDist < 90;
        e.marker.group.visible = show; e.marker.ring.visible = show && dist < 25;
        e.marker.group.rotation.y = this.t * 1.8;
        e.marker.group.position.y = (e.id === 'laternenanzuender' ? 2.75 : 2.55) + Math.sin(this.t * 2.4) * 0.08;
        const s = clamp(camDist / 14, 1, 3.2);
        e.marker.group.scale.setScalar(s);
        e.marker.ringMat.opacity = 0.25 + 0.15 * Math.sin(this.t * 3);
        e.marker.ring.scale.setScalar(1 + 0.08 * Math.sin(this.t * 3));
      }
      const tagA = clamp((15 - camDist) / 4, 0, 1);
      e.tag.visible = tagA > 0.01 && !e.bubble.visible;
      e.tag.material.opacity = tagA;
      if (e.bubbleT > 0) { e.bubbleT -= dt; if (e.bubbleT <= 0) e.bubble.visible = false; }

      // interaction candidate
      const canTalk = pl && !pl.isDead && dist < 2.8 && (!info.vehicle?.mounted || info.vehicle.speed < 1.5);
      if (canTalk && dist < nearestD) { nearest = e; nearestD = dist; }
    }

    // prompt handling
    if (nearest !== this.promptFor) {
      if (this.promptFor) {
        this.promptFor.prompt.visible = false;
        this.ctx.emit('ui:prompt', { id: 'npc', visible: false, action: 'interact' });
      }
      this.promptFor = nearest;
      if (nearest) {
        const text = nearest.id === 'musiker' ? '[E] Trinkgeld geben' : `[E] Mit ${nearest.name} sprechen`;
        this.ctx.emit('ui:prompt', { id: 'npc', text, visible: true, action: 'interact', position: nearest.root.position, npc: nearest.id });
      }
    }
    if (this.promptFor) this.promptFor.prompt.visible = !this.ctx.game.get('ui') && this.promptFor.bubbleT <= 0;
    if (this.promptFor && info.interactPressed) this.interact(this.promptFor.id);
  }

  interact(id) {
    const e = this.map.get(id); if (!e || !e.available) return false;
    e.interactions++;
    const payload = { id: e.id, name: e.name, title: e.title, position: e.root.position.clone(), npc: e, count: e.interactions, handled: false };
    this.ctx.emit('npc:interact', payload);
    if (!payload.handled) {
      this.say(e.id, pick(this.rng, e.def.lines), 4.5);
      if (e.id === 'musiker') { this.ctx.sfx('coin', { x: e.root.position.x, y: 0.2, z: e.root.position.z }, 0.8); }
    }
    if (e.state !== 'walk') { e.state = e.id === 'musiker' ? 'wave' : 'talk'; e.stateT = 3.5; }
    return true;
  }

  musician() { return this.map.get('musiker'); }

  dispose() {
    for (const e of this.list) {
      e.root.parent?.remove(e.root);
      for (const s of [e.tag, e.prompt, e.bubble]) disposeSprite(s);
      e.root.traverse((o) => { if (o.isMesh) o.geometry.dispose(); });
    }
  }
}
