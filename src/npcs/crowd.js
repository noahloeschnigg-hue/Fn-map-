// Pedestrian crowd: streamed pool of walkers around the focus point (lanes + plaza wanderers + chatting groups),
// seated people at café tables / benches, dodging & knock-downs from the scooter, going home at golden hour.
import * as THREE from 'three';
import { PALETTE, lin, pick, rand, clamp, angleLerp, angleDiff, mulberry32, PieceBuilder, mat } from './util.js';
import { makePosedMaterials, addInstanceAttributes, FADE_GLSL } from './shaders.js';

const TAU = Math.PI * 2;
const tmp = { x: 0, z: 0, tx: 0, tz: 0 };
const tmp2 = { x: 0, z: 0, tx: 0, tz: 0 };
const _v = new THREE.Vector3();
const _resolveOut = { hit: false, depth: 0, normal: { x: 0, z: 0 }, collider: null };

function makeLook(r) {
  const female = r() < 0.48;
  const old = r() < 0.18;
  const hairs = old ? ['#8c8a86', '#c8c5c0', '#b9b6b0', '#6d6a66'] : PALETTE.hair;
  return {
    variant: female ? 1 : 0,
    skin: lin(pick(r, PALETTE.skin)),
    shirt: lin(pick(r, PALETTE.shirt)),
    pants: lin(pick(r, female ? PALETTE.skirt : PALETTE.pants)),
    hair: lin(pick(r, hairs)),
    scale: (female ? 0.94 : 1.0) * rand(r, 0.92, 1.07) * (old ? 0.97 : 1),
    width: rand(r, 0.9, 1.15) * (old ? 1.06 : 1),
    hat: r() < (old ? 0.55 : 0.22),
    bag: r() < 0.3,
    gesture: r(),
    speed: rand(r, 1.05, 1.55) * (old ? 0.72 : 1),
    old,
  };
}

export class Crowd {
  constructor(ctx) {
    this.ctx = ctx; // {game, world, net, renderer (PeopleRenderer), audio, emit}
    this.rng = mulberry32(777);
    this.agents = [];
    this.active = 0;
    this.cap = 100;
    this.renderDist = 90;
    this.density = 1;
    this.seatCap = 30;
    this.knockCooldown = 0;
    this.spawnTimer = 0;
    this.focus = new THREE.Vector3();
    this.frustum = new THREE.Frustum();
    this._pm = new THREE.Matrix4();
    this.seats = ctx.net.seats.map((s, i) => ({ ...s, look: makeLook(mulberry32(1000 + i)), keep: mulberry32(5000 + i)(), occupied: mulberry32(9000 + i)() < (s.type === 'cafe' ? 0.75 : 0.5), fade: 0, phase: i * 1.7, headYaw: 0 }));
    this._buildFurniture(ctx.scene);
    this.stats = { walkers: 0, seated: 0, drawn: 0 };
  }

  // ------------------------------------------------------------------ café chairs + cups
  _buildFurniture(scene) {
    const cafeSeats = this.seats.filter((s) => s.chair);
    this.cafeSeats = cafeSeats;
    const B = new PieceBuilder({ withColor: true });
    const wood = '#7a4a2a', metal = '#2b3a2e';
    B.add(new THREE.BoxGeometry(0.42, 0.04, 0.42), mat(0, 0.46, 0), 0, 0, wood);
    B.add(new THREE.BoxGeometry(0.42, 0.34, 0.03), mat(0, 0.68, -0.2, 0.12, 0, 0), 0, 0, wood);
    for (const [x, z] of [[-0.18, -0.18], [0.18, -0.18], [-0.18, 0.18], [0.18, 0.18]]) B.add(new THREE.BoxGeometry(0.025, 0.46, 0.025), mat(x, 0.23, z), 0, 0, metal);
    const chairGeo = B.build();
    const { material, depth } = makePosedMaterials('fade-vc', FADE_GLSL, { vertexColors: true, roughness: 0.7 });
    this.furnMat = material; this.furnDepth = depth;
    const n = Math.max(1, cafeSeats.length);
    const fade = addInstanceAttributes(chairGeo, n, { iFade: 1 });
    this.chairs = new THREE.InstancedMesh(chairGeo, material, n);
    this.chairs.customDepthMaterial = depth;
    this.chairs.castShadow = true; this.chairs.receiveShadow = true;
    this.chairs.name = 'npcs-chairs';
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
    cafeSeats.forEach((s, i) => {
      q.setFromAxisAngle(up, s.yaw);
      m.compose(new THREE.Vector3(s.x, 0, s.z), q, new THREE.Vector3(1, 1, 1));
      this.chairs.setMatrixAt(i, m);
      fade.iFade.setX(i, 1);
    });
    this.chairs.count = cafeSeats.length;
    scene.add(this.chairs);
    // cups (espresso cup + saucer)
    const C = new PieceBuilder({ withColor: true });
    C.add(new THREE.CylinderGeometry(0.06, 0.06, 0.008, 12), mat(0, 0.772, 0), 0, 0, '#f4f1ea');
    C.add(new THREE.CylinderGeometry(0.03, 0.025, 0.045, 10), mat(0, 0.8, 0), 0, 0, '#f4f1ea');
    C.add(new THREE.CylinderGeometry(0.026, 0.026, 0.004, 10), mat(0, 0.821, 0), 0, 0, '#3a2414');
    const cupGeo = C.build();
    const cupSeats = this.seats.filter((s) => s.cup);
    const cf = addInstanceAttributes(cupGeo, Math.max(1, cupSeats.length), { iFade: 1 });
    this.cups = new THREE.InstancedMesh(cupGeo, material, Math.max(1, cupSeats.length));
    this.cups.name = 'npcs-cups';
    this.cupFade = cf.iFade;
    cupSeats.forEach((s, i) => { m.makeTranslation(s.cup.x, 0, s.cup.z); this.cups.setMatrixAt(i, m); cf.iFade.setX(i, 0); s.cupIndex = i; });
    this.cups.count = cupSeats.length;
    scene.add(this.cups);
  }

  setQuality(q) {
    const Q = { low: [36, 14, 62], medium: [80, 28, 88], high: [130, 44, 115] }[q] || [80, 28, 88];
    this.cap = Q[0]; this.seatCap = Q[1]; this.renderDist = Q[2];
    this.ctx.renderer.setShadows(q !== 'low');
    this.chairs.castShadow = q !== 'low';
  }

  // ------------------------------------------------------------------ spawning
  _inView(x, z) {
    _v.set(x, 1, z);
    return this.frustum.containsPoint(_v);
  }
  _newAgent() {
    const a = { active: false };
    this.agents.push(a);
    return a;
  }
  _getFree() {
    for (const a of this.agents) if (!a.active) return a;
    return this._newAgent();
  }
  _spawn(initial = false) {
    const net = this.ctx.net, r = this.rng;
    const minR = initial ? 6 : 26, maxR = this.renderDist * 0.95;
    let best = null;
    for (let tries = 0; tries < 16; tries++) {
      const useArea = net.areas.length && r() < 0.3;
      let cand;
      if (useArea) {
        const ar = pick(r, net.areas);
        if (Math.hypot(ar.x - this.focus.x, ar.z - this.focus.z) > maxR + ar.r) continue;
        const p = pick(r, ar.pts);
        cand = { kind: 'area', area: ar, x: p.x, z: p.z };
      } else {
        const lp = net.lanePoints; if (!lp.length) continue;
        const k = Math.floor(r() * (lp.length / 2)) * 2;
        const lane = net.lanes[lp[k]], s = lp[k + 1] + rand(r, -1.5, 1.5);
        lane.at(s, tmp);
        cand = { kind: 'lane', lane, s, x: tmp.x, z: tmp.z };
      }
      const d = Math.hypot(cand.x - this.focus.x, cand.z - this.focus.z);
      if (d < minR || d > maxR) continue;
      best = cand;
      if (initial || !this._inView(cand.x, cand.z) || d > 40) break;
    }
    if (!best) return null;
    const a = this._getFree();
    const look = makeLook(r);
    Object.assign(a, look, {
      active: true, kind: best.kind, lane: best.lane || null, area: best.area || null,
      s: best.s || 0, dir: r() < 0.5 ? 1 : -1, lat: rand(r, 0.25, 0.85),
      x: best.x, z: best.z, y: 0, vx: 0, vz: 0, yaw: r() * TAU, pitch: 0,
      phase: r() * TAU, mode: 0, amp: 0, fade: 0, fadeTarget: 1, headYaw: 0,
      state: 'walk', timer: 0, keep: r() * Math.max(0.05, this.density), tx: best.x, tz: best.z,
      moveSpeed: 0, browse: rand(r, 25, 70), knockT: 0, fallDir: 0, lookAt: null, chatWith: null,
    });
    if (a.kind === 'area') this._pickAreaTarget(a);
    // small chatting groups on plazas
    if (a.kind === 'area' && r() < 0.3) {
      a.state = 'chat'; a.timer = rand(r, 15, 45);
      const n = r() < 0.6 ? 1 : 2;
      for (let k = 0; k < n; k++) {
        const b = this._getFree();
        const ang = (k + 1) * TAU / (n + 1) + rand(r, -0.3, 0.3), rr = 0.85 + r() * 0.2;
        Object.assign(b, makeLook(r), {
          active: true, kind: 'area', area: a.area, lane: null, s: 0, dir: 1, lat: 0,
          x: a.x + Math.sin(ang) * rr, z: a.z + Math.cos(ang) * rr, y: 0, vx: 0, vz: 0, yaw: 0, pitch: 0,
          phase: r() * TAU, mode: 2, amp: 0, fade: 0, fadeTarget: 1, headYaw: 0,
          state: 'chat', timer: a.timer + rand(r, -4, 6), keep: a.keep, tx: a.x, tz: a.z, moveSpeed: 0,
          browse: 40, knockT: 0, fallDir: 0, lookAt: null, chatWith: a,
        });
        b.yaw = Math.atan2(a.x - b.x, a.z - b.z);
        b.gesture = 0.5 + r() * 0.5;
        this.active++;
      }
      a.gesture = 0.8;
    }
    this.active++;
    return a;
  }
  _pickAreaTarget(a) {
    const r = this.rng, ar = a.area, nav = this.ctx.world.navGrid;
    for (let k = 0; k < 6; k++) {
      const p = pick(r, ar.pts);
      if (Math.hypot(p.x - a.x, p.z - a.z) < 3) continue;
      if (!nav?.lineOfSight || nav.lineOfSight(a.x, a.z, p.x, p.z)) { a.tx = p.x; a.tz = p.z; return; }
    }
    const p = pick(r, ar.pts); a.tx = p.x; a.tz = p.z;
  }
  _despawn(a) { if (a.active) { a.active = false; this.active--; } }

  clear() { for (const a of this.agents) this._despawn(a); this.active = 0; }

  // ------------------------------------------------------------------ reactions
  /** Make agents within radius startle (look at pos; close ones jump aside). */
  startle(pos, radius = 10, strength = 1) {
    for (const a of this.agents) {
      if (!a.active || a.state === 'fallen' || a.state === 'getup') continue;
      const d = Math.hypot(a.x - pos.x, a.z - pos.z);
      if (d > radius) continue;
      a.lookAt = { x: pos.x, z: pos.z, t: 2.5 };
      if (strength > 0.5 && d < radius * 0.45 && a.state !== 'dodge' && this.rng() < 0.7) {
        const dx = a.x - pos.x, dz = a.z - pos.z, l = Math.hypot(dx, dz) || 1;
        this._dodge(a, dx / l, dz / l, 2.6);
      }
    }
  }
  _dodge(a, dx, dz, speed = 3.8) {
    a.state = 'dodge'; a.timer = 0.55;
    a.vx = dx * speed; a.vz = dz * speed;
    a.yaw = Math.atan2(dx, dz);
    a.chatWith = null;
  }
  _knock(a, vel, vspeed) {
    a.state = 'fallen'; a.timer = 2.4; a.knockT = 0;
    const l = Math.hypot(vel.x, vel.z) || 1;
    a.vx = (vel.x / l) * Math.min(6, vspeed * 0.45); a.vz = (vel.z / l) * Math.min(6, vspeed * 0.45);
    // fall backwards away from the scooter: face the scooter
    a.yaw = Math.atan2(-vel.x, -vel.z);
    a.chatWith = null;
    this.ctx.emit('npc:knocked', { position: new THREE.Vector3(a.x, a.y, a.z), speed: vspeed, kind: 'pedestrian' });
    this.ctx.emit('vfx', { type: 'impact', position: new THREE.Vector3(a.x, a.y + 0.9, a.z), amount: 0.6 });
    this.ctx.emit('vfx', { type: 'dust', position: new THREE.Vector3(a.x, a.y + 0.1, a.z), amount: 0.8 });
    this.ctx.emit('camera:shake', { strength: 0.25, duration: 0.25 });
    this.ctx.sfx('npc_hit', a, 0.8);
  }

  // ------------------------------------------------------------------ update
  update(dt, game, info) {
    const { world, net, renderer } = this.ctx;
    const cam = game.camera;
    if (cam) {
      this._pm.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
      this.frustum.setFromProjectionMatrix(this._pm);
    }
    this.focus.copy(info.focus);
    this.density = info.density;
    const target = Math.round(this.cap * this.density);
    this.knockCooldown -= dt;

    // spawn / trim
    this.spawnTimer -= dt;
    if (info.initial) { let n = 0; while (this.active < target && n++ < target * 4) this._spawn(true); }
    else if (this.spawnTimer <= 0 && this.active < target && dt > 0) {
      this.spawnTimer = 0.12;
      this._spawn(false);
    }
    const despawnR = this.renderDist + 25;

    // scooter threat data
    const veh = info.vehicle;
    const vOn = veh && veh.mounted && veh.speed > 2.5;
    const vp = vOn ? veh.position : null, vv = vOn ? veh.velocity : null;
    const vspd = vOn ? veh.speed : 0;
    const vfx = vOn ? vv.x / vspd : 0, vfz = vOn ? vv.z / vspd : 0;
    const pl = info.player;

    const near = [];
    for (const a of this.agents) {
      if (!a.active) continue;
      const dFocus = Math.hypot(a.x - this.focus.x, a.z - this.focus.z);
      a.dist = dFocus;
      if (dFocus > despawnR) { this._despawn(a); continue; }
      // golden hour: go home
      if (a.keep > this.density + 0.02 && a.state !== 'leave' && a.state !== 'fallen' && a.state !== 'getup') {
        if (dFocus > this.renderDist * 0.8 || !this._inView(a.x, a.z)) { a.fadeTarget = 0; a.state = 'leave'; a.timer = 1.5; }
        else {
          a.state = 'leave'; a.timer = rand(this.rng, 2, 5);
          if (a.lane) { const i = Math.min(a.lane.n - 1, Math.round(a.s / 2)); a.tx = a.x + (a.lane.ox[i] || 0) * 3; a.tz = a.z + (a.lane.oz[i] || 0) * 3; }
          else { a.tx = a.x + Math.sin(a.yaw) * 4; a.tz = a.z + Math.cos(a.yaw) * 4; }
        }
      }
      // fade
      const fr = dt * 1.1;
      a.fade += clamp(a.fadeTarget - a.fade, -fr, fr);
      if (a.fadeTarget === 0 && a.fade <= 0.001) { this._despawn(a); continue; }
      if (dFocus < 45) near.push(a);

      // scooter interaction
      if (vOn && a.state !== 'fallen' && a.state !== 'getup' && a.state !== 'leave') {
        const rx = a.x - vp.x, rz = a.z - vp.z;
        const along = rx * vfx + rz * vfz, lat = rx * vfz - rz * vfx;
        if (along > -0.6 && along < 1.1 && Math.abs(lat) < 0.62 && this.knockCooldown <= 0 && vspd > 4.5) {
          this._knock(a, vv, vspd); this.knockCooldown = 0.25;
        } else if (along > 0 && along < vspd * 1.15 + 2 && Math.abs(lat) < 1.6 && a.state !== 'dodge') {
          const side = Math.abs(lat) > 0.15 ? Math.sign(lat) : (this.rng() < 0.5 ? 1 : -1);
          // perpendicular to the scooter direction
          // perpendicular (vfz, -vfx) points to the +lat side
          this._dodge(a, vfz * side, -vfx * side, 3.6 + vspd * 0.08);
          a.yaw = Math.atan2(-vfx, -vfz);
          a.angryAfter = this.rng() < 0.45;
          if (this.rng() < 0.35) this.ctx.sfx('npc_gasp', a, 0.6);
        }
      }
      this._step(a, dt, world, pl, dFocus);
    }

    // separation among near agents + from the player
    for (let i = 0; i < near.length; i++) {
      const a = near[i];
      if (a.state === 'fallen' || a.state === 'chat' || a.state === 'seated') continue;
      for (let j = 0; j < near.length; j++) {
        if (i === j) continue;
        const b = near[j];
        const dx = a.x - b.x, dz = a.z - b.z, d2 = dx * dx + dz * dz;
        if (d2 < 0.5 && d2 > 1e-6) { const d = Math.sqrt(d2), push = (0.71 - d) * 0.5; a.x += dx / d * push; a.z += dz / d * push; }
      }
      if (pl && !pl.onVehicle) {
        const dx = a.x - pl.position.x, dz = a.z - pl.position.z, d = Math.hypot(dx, dz);
        if (d < 0.75 && d > 1e-4) { const push = 0.75 - d; a.x += dx / d * push; a.z += dz / d * push; }
      }
    }
    this.stats.walkers = this.active;
  }

  _step(a, dt, world, pl, dFocus) {
    const r = this.rng;
    let wantX = 0, wantZ = 0, wantSpeed = 0;
    a.timer -= dt;
    switch (a.state) {
      case 'walk': {
        if (a.kind === 'lane') {
          const L = a.lane;
          // advance the lane parameter only while near the lane point
          L.at(a.s, tmp);
          const ox = -tmp.tz * a.dir, oz = tmp.tx * a.dir; // right of travel
          const lx = tmp.x + ox * a.lat, lz = tmp.z + oz * a.lat;
          if (Math.hypot(a.x - lx, a.z - lz) < 2.2) a.s += a.dir * a.speed * dt;
          L.at(a.s + a.dir * 1.6, tmp2);
          const ox2 = -tmp2.tz * a.dir, oz2 = tmp2.tx * a.dir;
          wantX = tmp2.x + ox2 * a.lat - a.x; wantZ = tmp2.z + oz2 * a.lat - a.z; wantSpeed = a.speed;
          if (a.s <= 0 || a.s >= L.length) this._laneEnd(a);
          a.browse -= dt;
          if (a.browse <= 0) {
            a.browse = rand(r, 30, 80);
            if (r() < 0.55) { a.state = 'browse'; a.timer = rand(r, 2.5, 6); const i = Math.min(L.n - 1, Math.round(a.s / 2)); a.faceYaw = Math.atan2(L.ox[i], L.oz[i]); }
          }
        } else {
          wantX = a.tx - a.x; wantZ = a.tz - a.z; wantSpeed = a.speed * 0.9;
          if (Math.hypot(wantX, wantZ) < 0.6) { a.state = 'wait'; a.timer = rand(r, 1.5, 7); a.gesture = r() * 0.4; }
        }
        break;
      }
      case 'wait': case 'browse':
        if (a.state === 'browse' && a.faceYaw !== undefined) a.yaw = angleLerp(a.yaw, a.faceYaw, Math.min(1, dt * 3));
        if (a.timer <= 0) {
          a.state = 'walk';
          if (a.kind === 'area') this._pickAreaTarget(a);
        }
        break;
      case 'chat': {
        const c = a.chatWith;
        if (c && c.active) a.yaw = angleLerp(a.yaw, Math.atan2(c.x - a.x, c.z - a.z), Math.min(1, dt * 2));
        if (a.timer <= 0) { a.state = 'walk'; a.chatWith = null; a.gesture = r() * 0.3; if (a.kind === 'area') this._pickAreaTarget(a); }
        break;
      }
      case 'dodge':
        a.x += a.vx * dt; a.z += a.vz * dt;
        a.vx *= Math.exp(-dt * 3); a.vz *= Math.exp(-dt * 3);
        if (a.timer <= 0) {
          if (a.angryAfter) { a.state = 'angry'; a.timer = rand(r, 1.2, 2.2); a.angryAfter = false; if (r() < 0.5) this.ctx.sfx('npc_shout', a, 0.7); }
          else a.state = 'walk';
          if (a.kind === 'lane') a.s = a.lane.project(a.x, a.z, a.s, 8);
        }
        break;
      case 'angry': {
        const veh = this.ctx.game.get('vehicle');
        if (veh?.position) a.yaw = angleLerp(a.yaw, Math.atan2(veh.position.x - a.x, veh.position.z - a.z), Math.min(1, dt * 4));
        if (a.timer <= 0) a.state = 'walk';
        break;
      }
      case 'fallen':
        a.knockT += dt;
        a.x += a.vx * dt; a.z += a.vz * dt;
        a.vx *= Math.exp(-dt * 4); a.vz *= Math.exp(-dt * 4);
        a.pitch = -Math.min(1.45, a.knockT * 6) ;
        if (a.timer <= 0) { a.state = 'getup'; a.timer = 0.7; }
        break;
      case 'getup':
        a.pitch = -1.45 * clamp(a.timer / 0.7, 0, 1);
        if (a.timer <= 0) { a.pitch = 0; a.state = 'angry'; a.timer = 2; this.ctx.sfx('npc_shout', a, 0.9); if (a.kind === 'lane') a.s = a.lane.project(a.x, a.z, a.s, 8); }
        break;
      case 'leave':
        wantX = a.tx - a.x; wantZ = a.tz - a.z; wantSpeed = a.speed;
        if (a.timer <= 0 || Math.hypot(wantX, wantZ) < 0.4) a.fadeTarget = 0;
        break;
    }

    // locomotion
    let spd = 0;
    if (wantSpeed > 0) {
      const l = Math.hypot(wantX, wantZ) || 1;
      const tvx = wantX / l * wantSpeed, tvz = wantZ / l * wantSpeed;
      const k = Math.min(1, dt * 4);
      a.vx += (tvx - a.vx) * k; a.vz += (tvz - a.vz) * k;
      a.x += a.vx * dt; a.z += a.vz * dt;
      spd = Math.hypot(a.vx, a.vz);
      if (spd > 0.2) a.yaw = angleLerp(a.yaw, Math.atan2(a.vx, a.vz), Math.min(1, dt * 6));
    } else if (a.state !== 'dodge' && a.state !== 'fallen') { a.vx *= 0.8; a.vz *= 0.8; }
    if (a.state === 'dodge') spd = Math.hypot(a.vx, a.vz);
    a.moveSpeed = spd;

    // collisions (near only)
    if (dFocus < 50 && a.state !== 'chat' && a.state !== 'wait' && a.state !== 'browse') {
      _v.set(a.x, a.y, a.z);
      world.resolveCollision(_v, 0.28, _resolveOut, { height: 1.7 });
      a.x = _v.x; a.z = _v.z;
    }
    a.y = world.groundHeight ? world.groundHeight(a.x, a.z) : 0;
    if (a.state === 'fallen' || a.state === 'getup') a.y += 0.05;

    // animation
    if (a.state === 'fallen' || a.state === 'getup') { a.mode = 6; a.phase += dt; }
    else if (a.state === 'dodge') { a.mode = 3; a.phase += dt * 11; }
    else if (a.state === 'angry') { a.mode = 5; a.phase += dt * 2; }
    else if (spd > 0.25) { a.mode = 0; a.amp = clamp(spd / 1.35, 0.35, 1.25); a.phase += (spd / 1.45) * Math.PI * 2 * dt; }
    else { a.mode = 2; a.phase += dt * 1.4; }
    if (a.state === 'chat') a.gesture = a.gesture || 0.6;

    // head look
    let hy = 0;
    const L = a.lookAt;
    if (L) { L.t -= dt; if (L.t <= 0) a.lookAt = null; }
    const tgt = L || (pl && Math.hypot(pl.position.x - a.x, pl.position.z - a.z) < 6 ? pl.position : null);
    if (tgt && a.mode !== 6) {
      const d = angleDiff(a.yaw, Math.atan2(tgt.x - a.x, tgt.z - a.z));
      if (Math.abs(d) < 1.9) hy = clamp(d, -1.0, 1.0);
    }
    a.headYaw += (hy - a.headYaw) * Math.min(1, dt * 4);
  }

  _laneEnd(a) {
    const L = a.lane, r = this.rng;
    const atEnd = a.s >= L.length;
    const opts = atEnd ? L.endB : L.endA;
    a.s = clamp(a.s, 0, L.length);
    if (opts.length && r() < 0.8) {
      const o = pick(r, opts);
      const N = this.ctx.net.lanes[o.lane];
      a.lane = N; a.s = o.s;
      // go the way with more room
      a.dir = (N.length - o.s > o.s) ? 1 : -1;
      if (r() < 0.25) a.dir = -a.dir;
      if ((a.dir > 0 && N.length - o.s < 4) || (a.dir < 0 && o.s < 4)) a.dir = -a.dir;
    } else {
      a.dir = atEnd ? -1 : 1;
      a.state = 'wait'; a.timer = rand(r, 0.6, 2.5);
    }
  }

  // ------------------------------------------------------------------ seated
  updateSeated(dt, focus, density) {
    let shown = 0;
    const max = this.seatCap;
    this._sortT = (this._sortT || 0) - dt;
    if (this._sortT <= 0) {
      this._sortT = 1;
      for (const s of this.seats) s.dist = Math.hypot(s.x - focus.x, s.z - focus.z);
      this.seats.sort((a, b) => a.dist - b.dist);
    }
    for (const s of this.seats) {
      const d = Math.hypot(s.x - focus.x, s.z - focus.z);
      s.dist = d;
      const want = s.occupied && s.keep < density && d < this.renderDist && shown < max;
      if (want) shown++;
      const fr = dt * 0.6;
      s.fade += clamp((want ? 1 : 0) - s.fade, -fr, fr);
      if (d > this.renderDist + 10) s.fade = want ? s.fade : 0;
      s.phase += dt;
      if (s.cupIndex !== undefined) this.cupFade.setX(s.cupIndex, s.fade > 0.05 || (s.occupied && density > 0.3) ? 1 : 0);
    }
    this.cupFade.needsUpdate = true;
    this.stats.seated = shown;
  }

  /** Writes walkers + seated into the instanced renderer. */
  render(focus) {
    const R = this.ctx.renderer;
    const rd = this.renderDist;
    const P = this._pushObj || (this._pushObj = {});
    for (const a of this.agents) {
      if (!a.active || a.fade <= 0.001 || a.dist > rd) continue;
      if (!this._sphereVisible(a.x, a.y + 0.9, a.z, 1.2)) continue;
      // distance fade at the edge of the render radius
      const edge = clamp((rd - a.dist) / 10, 0, 1);
      P.variant = a.variant; P.x = a.x; P.y = a.y; P.z = a.z; P.yaw = a.yaw; P.pitch = a.pitch; P.roll = 0;
      P.scale = a.scale; P.width = a.width; P.phase = a.phase; P.mode = a.mode; P.amp = a.amp; P.fade = a.fade * edge;
      P.headYaw = a.headYaw; P.hat = a.hat; P.bag = a.bag; P.gesture = a.gesture;
      P.skin = a.skin; P.shirt = a.shirt; P.pants = a.pants; P.hair = a.hair;
      if (!R.push(P)) break;
    }
    for (const s of this.seats) {
      if (s.fade <= 0.001 || s.dist > rd) continue;
      if (!this._sphereVisible(s.x, 0.8, s.z, 1.2)) continue;
      const L = s.look, edge = clamp((rd - s.dist) / 10, 0, 1);
      const back = s.type === 'bench' ? -0.06 : 0;
      P.variant = L.variant; P.x = s.x + Math.sin(s.yaw) * back; P.y = s.y; P.z = s.z + Math.cos(s.yaw) * back; P.yaw = s.yaw; P.pitch = 0; P.roll = 0;
      P.scale = L.scale; P.width = L.width; P.phase = s.phase; P.mode = s.type === 'bench' && L.gesture > 0.6 ? 7 : 1; P.amp = 0; P.fade = s.fade * edge;
      P.headYaw = s.headYaw; P.hat = L.hat; P.bag = false; P.gesture = L.gesture;
      P.skin = L.skin; P.shirt = L.shirt; P.pants = L.pants; P.hair = L.hair;
      if (!R.push(P)) break;
    }
  }
  _sphereVisible(x, y, z, r) {
    _v.set(x, y, z);
    const pl = this.frustum.planes;
    for (let i = 0; i < 6; i++) if (pl[i].distanceToPoint(_v) < -r) return false;
    return true;
  }

  /** Agents near a point (for other systems). */
  near(pos, radius) {
    const out = [];
    for (const a of this.agents) if (a.active && Math.hypot(a.x - pos.x, a.z - pos.z) < radius) out.push(a);
    return out;
  }

  dispose() {
    for (const m of [this.chairs, this.cups]) { m.parent?.remove(m); m.geometry.dispose(); }
    this.furnMat.dispose(); this.furnDepth.dispose();
  }
}
