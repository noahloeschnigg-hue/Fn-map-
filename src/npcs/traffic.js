// Slow daytime traffic: little vintage cars driving the town's carriageways (right-hand traffic), turning at
// Corso junctions, U-turning at dead ends / the walls, stopping when blocked and honking at the scooter.
// Instanced: paint body, trim (glass/chrome/lights), wheels. Moving world colliders so the scooter can crash into them.
import * as THREE from 'three';
import { PieceBuilder, mat, PALETTE, lin, pick, rand, clamp, angleDiff, mulberry32 } from './util.js';
import { resample, Path } from './network.js';
import { makePosedMaterials, addInstanceAttributes, FADE_GLSL } from './shaders.js';

const LIMIT = 178;
const tmp = { x: 0, z: 0, tx: 0, tz: 0 };

function carGeometries() {
  // side profile (z forward, y up), extruded across x
  const prof = [[-1.78, 0.34], [-1.8, 0.62], [-1.72, 0.84], [-1.35, 0.96], [-0.8, 0.99], [0.62, 0.99], [1.25, 0.9], [1.72, 0.78], [1.82, 0.6], [1.8, 0.34]];
  const shape = new THREE.Shape(prof.map(([z, y]) => new THREE.Vector2(z, y)));
  const body = new THREE.ExtrudeGeometry(shape, { depth: 1.42, bevelEnabled: true, bevelThickness: 0.07, bevelSize: 0.07, bevelSegments: 3, curveSegments: 4 });
  body.rotateY(-Math.PI / 2); body.translate(0.71, 0, 0);
  // greenhouse (glass) + roof
  const gprof = [[-0.95, 0.97], [-0.72, 1.36], [0.28, 1.38], [0.66, 0.97]];
  const gshape = new THREE.Shape(gprof.map(([z, y]) => new THREE.Vector2(z, y)));
  const glass = new THREE.ExtrudeGeometry(gshape, { depth: 1.3, bevelEnabled: true, bevelThickness: 0.04, bevelSize: 0.04, bevelSegments: 2 });
  glass.rotateY(-Math.PI / 2); glass.translate(0.65, 0, 0);

  const P = new PieceBuilder({ withColor: true });
  P.add(body, null, 0, 0, '#ffffff');
  // roof cap + pillars in paint
  P.add(new THREE.BoxGeometry(1.36, 0.06, 1.02), mat(0, 1.4, -0.22), 0, 0, '#ffffff');
  for (const x of [-0.67, 0.67]) {
    P.add(new THREE.BoxGeometry(0.05, 0.44, 0.07), mat(x, 1.18, 0.47, -0.82, 0, 0), 0, 0, '#ffffff');
    P.add(new THREE.BoxGeometry(0.05, 0.42, 0.08), mat(x, 1.17, -0.15), 0, 0, '#ffffff');
    P.add(new THREE.BoxGeometry(0.05, 0.42, 0.1), mat(x, 1.17, -0.83, 0.5, 0, 0), 0, 0, '#ffffff');
  }
  const paintGeo = P.build();

  const T = new PieceBuilder({ withColor: true });
  T.add(glass, null, 0, 0, '#1d2630');
  const chrome = '#d8d8d4';
  T.add(new THREE.BoxGeometry(1.6, 0.11, 0.1), mat(0, 0.4, 1.86), 0, 0, chrome);
  T.add(new THREE.BoxGeometry(1.6, 0.11, 0.1), mat(0, 0.4, -1.84), 0, 0, chrome);
  for (const x of [-0.55, 0.55]) {
    T.add(new THREE.CylinderGeometry(0.1, 0.1, 0.06, 14), mat(x, 0.72, 1.82, Math.PI / 2, 0, 0), 0, 0, chrome);
    T.add(new THREE.CylinderGeometry(0.08, 0.08, 0.07, 14), mat(x, 0.72, 1.835, Math.PI / 2, 0, 0), 0, 0, '#fff3c8');
    T.add(new THREE.BoxGeometry(0.16, 0.1, 0.05), mat(x, 0.68, -1.84), 0, 0, '#b0161a');
    T.add(new THREE.BoxGeometry(0.02, 0.04, 0.16), mat(x > 0 ? 0.79 : -0.79, 0.86, 0.05), 0, 0, chrome); // handles
    T.add(new THREE.BoxGeometry(0.06, 0.06, 0.04), mat(x > 0 ? 0.8 : -0.8, 1.02, 0.55), 0, 0, '#222'); // mirrors
  }
  T.add(new THREE.BoxGeometry(0.5, 0.16, 0.04), mat(0, 0.6, 1.84), 0, 0, '#2a2a2a'); // grille
  for (let k = 0; k < 5; k++) T.add(new THREE.BoxGeometry(0.48, 0.012, 0.05), mat(0, 0.54 + k * 0.03, 1.85), 0, 0, chrome);
  T.add(new THREE.BoxGeometry(0.42, 0.11, 0.02), mat(0, 0.48, -1.9), 0, 0, '#f2f0e8'); // plate
  T.add(new THREE.BoxGeometry(1.5, 0.08, 3.4), mat(0, 0.3, 0), 0, 0, '#111'); // underbody shadow
  const trimGeo = T.build();

  const W = new PieceBuilder({ withColor: true });
  W.add(new THREE.CylinderGeometry(0.3, 0.3, 0.19, 18), mat(0, 0, 0, 0, 0, Math.PI / 2), 0, 0, '#121212');
  W.add(new THREE.CylinderGeometry(0.17, 0.17, 0.2, 14), mat(0, 0, 0, 0, 0, Math.PI / 2), 0, 0, '#cfcfcb');
  W.add(new THREE.BoxGeometry(0.205, 0.05, 0.22), mat(0, 0, 0), 0, 0, '#8a8a86');
  const wheelGeo = W.build();
  return { paintGeo, trimGeo, wheelGeo };
}

export class Traffic {
  constructor(ctx) {
    this.ctx = ctx;
    this.rng = mulberry32(31337);
    const world = ctx.world;
    // roads
    this.roads = [];
    for (const s of world.streets || []) {
      if (s.kind !== 'main' && s.kind !== 'street') continue;
      const pts = resample(s.points, 3).filter((p) => Math.abs(p.x) < LIMIT && Math.abs(p.z) < LIMIT);
      if (pts.length < 5) continue;
      const path = new Path(pts);
      path.id = s.id; path.lane = Math.min(1.9, s.road * 0.26); path.cruise = s.kind === 'main' ? 8 : 5.5;
      path.junctions = [];
      this.roads.push(path);
    }
    this.main = this.roads.find((r) => r.id === 'corso') || this.roads[0];
    // junctions: side road starts near the main road
    for (const r of this.roads) {
      if (r === this.main || !this.main) continue;
      for (const end of [0, 1]) {
        const i = end ? r.n - 1 : 0;
        const s = this.main.project(r.x[i], r.z[i]);
        this.main.at(s, tmp);
        if (Math.hypot(tmp.x - r.x[i], tmp.z - r.z[i]) < 8) {
          r.junctions.push({ road: this.main, s, end });
          this.main.junctions.push({ road: r, s, end: end ? r.length : 0, dirIn: end ? -1 : 1 });
        }
      }
    }
    this.cars = [];
    this.max = 10;
    this.cap = 6;
    this.honkCd = 0;
    this._buildMeshes(ctx.scene);
  }

  _buildMeshes(scene) {
    const { paintGeo, trimGeo, wheelGeo } = carGeometries();
    const n = this.max;
    const { material: paintMat, depth } = makePosedMaterials('car-paint', FADE_GLSL, { vertexColors: true, roughness: 0.32, metalness: 0.15 });
    const { material: trimMat } = makePosedMaterials('car-trim', FADE_GLSL, { vertexColors: true, roughness: 0.25, metalness: 0.45 });
    const { material: wheelMat } = makePosedMaterials('car-wheel', FADE_GLSL, { vertexColors: true, roughness: 0.6, metalness: 0.2 });
    this.mats = [paintMat, trimMat, wheelMat, depth];
    const mk = (geo, m, count, name) => {
      const attrs = addInstanceAttributes(geo, count, { iFade: 1 });
      const mesh = new THREE.InstancedMesh(geo, m, count);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.customDepthMaterial = depth; mesh.castShadow = true; mesh.receiveShadow = true; mesh.frustumCulled = false;
      mesh.count = 0; mesh.name = name;
      scene.add(mesh);
      return { mesh, fade: attrs.iFade };
    };
    this.paint = mk(paintGeo, paintMat, n, 'npcs-car-paint');
    this.paint.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
    this.trim = mk(trimGeo, trimMat, n, 'npcs-car-trim');
    this.wheels = mk(wheelGeo, wheelMat, n * 4, 'npcs-car-wheels');
    this.wheels.mesh.castShadow = false;
  }

  setQuality(q) {
    this.cap = { low: 3, medium: 6, high: 9 }[q] ?? 6;
    this.paint.mesh.castShadow = this.trim.mesh.castShadow = q !== 'low';
  }

  _spawnCar(focus, initial) {
    if (!this.roads.length) return null;
    const r = this.rng;
    for (let t = 0; t < 12; t++) {
      const road = r() < 0.55 ? this.main : pick(r, this.roads);
      const s = rand(r, 6, road.length - 6);
      const dir = r() < 0.5 ? 1 : -1;
      road.at(s, tmp);
      const ox = -tmp.tz * dir * road.lane, oz = tmp.tx * dir * road.lane;
      const x = tmp.x + ox, z = tmp.z + oz;
      const d = Math.hypot(x - focus.x, z - focus.z);
      if (d < (initial ? 25 : 55) || d > 150) continue;
      if (this.cars.some((c) => c.active && Math.hypot(c.x - x, c.z - z) < 12)) continue;
      if (!initial && this.ctx.inView(x, z) && d < 90) continue;
      let car = this.cars.find((c) => !c.active);
      if (!car) { if (this.cars.length >= this.max) return null; car = { index: this.cars.length }; this.cars.push(car); }
      const col = new THREE.Color(pick(r, PALETTE.car));
      Object.assign(car, {
        active: true, road, s, dir, x, z, y: 0, yaw: Math.atan2(tmp.tx * dir, tmp.tz * dir), speed: 0, wheel: 0,
        color: col, fade: 0, fadeTarget: 1, blocked: 0, honkCd: 0, keep: r(), pitch: 0, leaving: false, stuck: 0,
      });
      this._addCollider(car);
      return car;
    }
    return null;
  }

  _addCollider(car) {
    const world = this.ctx.world;
    if (car.col || !world?.addCollider) return;
    try {
      // inserted with town-sized bounds so it is registered in every grid cell; its real box is updated every frame
      car.col = world.addCollider({ type: 'box', x: 0, z: 0, hx: 262, hz: 262, ux: 1, uz: 0, h: 1.45, tag: 'car', data: { npcCar: true } });
      car.col.hx = 0.82; car.col.hz = 1.9; car.col.enabled = false;
    } catch (e) { car.col = null; }
  }
  _syncCollider(car) {
    const c = car.col; if (!c) return;
    const fx = Math.sin(car.yaw), fz = Math.cos(car.yaw);
    // box axis u = car right (x), v = (-uz, ux) = forward
    c.ux = fz; c.uz = -fx;
    c.x = car.x; c.z = car.z; c.y0 = car.y;
    const ex = Math.abs(c.ux) * c.hx + Math.abs(c.uz) * c.hz, ez = Math.abs(c.uz) * c.hx + Math.abs(c.ux) * c.hz;
    c.minX = car.x - ex; c.maxX = car.x + ex; c.minZ = car.z - ez; c.maxZ = car.z + ez;
    c.enabled = car.active && car.fade > 0.5;
  }

  _planNext(car) {
    const r = this.rng, road = car.road;
    // end of road reached
    const atEnd = car.dir > 0 ? car.s >= road.length - 4 : car.s <= 4;
    if (!atEnd) return;
    const j = road.junctions.find((q) => (q.end ? 1 : 0) === (car.dir > 0 ? 1 : 0));
    if (j && road !== this.main) {
      car.road = j.road; car.s = j.s; car.dir = r() < 0.5 ? 1 : -1;
      if (car.s + car.dir * 20 > j.road.length - 5 || car.s + car.dir * 20 < 5) car.dir = -car.dir;
    } else {
      car.dir = -car.dir; // U-turn
      car.uturn = 2.5;
    }
  }

  update(dt, focus, density, obstacles) {
    const world = this.ctx.world;
    const want = Math.round(this.cap * clamp(density * 1.2, 0, 1));
    let active = 0;
    for (const c of this.cars) if (c.active) active++;
    if (active < want && dt > 0) { this._spawnTimer = (this._spawnTimer || 0) - dt; if (this._spawnTimer <= 0 || this._initial) { this._spawnTimer = 0.8; if (this._spawnCar(focus, this._initial)) active++; } }
    this._initial = false;
    this.honkCd -= dt;
    let keepCount = 0;
    for (const car of this.cars) {
      if (!car.active) continue;
      keepCount++;
      const d = Math.hypot(car.x - focus.x, car.z - focus.z);
      car.dist = d;
      if (keepCount > want && car.fadeTarget > 0 && (d > 60 || !this.ctx.inView(car.x, car.z))) car.fadeTarget = 0;
      if (d > 190) car.fadeTarget = 0;
      car.fade += clamp(car.fadeTarget - car.fade, -dt * 0.8, dt * 0.8);
      if (car.fadeTarget === 0 && car.fade <= 0.001) { car.active = false; if (car.col) car.col.enabled = false; continue; }

      const road = car.road;
      // projection & junction turns on the main road
      car.s = road.project(car.x, car.z, car.s, 6);
      if (road === this.main && !car.turnCd) {
        for (const j of road.junctions) {
          const ahead = (j.s - car.s) * car.dir;
          if (ahead > 3 && ahead < 5 && this.rng() < 0.4) {
            car.road = j.road; car.dir = j.dirIn; car.s = j.end; car.turnCd = 6;
            break;
          }
        }
      }
      car.turnCd = Math.max(0, (car.turnCd || 0) - dt) || 0;
      this._planNext(car);
      const R = car.road;
      // pure pursuit
      const look = 4.5 + car.speed * 0.55;
      R.at(car.s + car.dir * look, tmp);
      const tx = tmp.x - tmp.tz * car.dir * R.lane, tz = tmp.z + tmp.tx * car.dir * R.lane;
      const desired = Math.atan2(tx - car.x, tz - car.z);
      const err = angleDiff(car.yaw, desired);
      const maxTurn = (Math.max(1.2, car.speed) / 3.6) * dt * 1.15;
      car.yaw += clamp(err, -maxTurn, maxTurn);
      // speed: cruise, slower in curves, stop for obstacles
      let target = R.cruise * (1 - Math.min(0.6, Math.abs(err) * 0.9));
      const fx = Math.sin(car.yaw), fz = Math.cos(car.yaw);
      let block = Infinity, blockKind = null;
      for (const o of obstacles) {
        if (o.car === car) continue;
        const rx = o.x - car.x, rz = o.z - car.z;
        const along = rx * fx + rz * fz, lat = Math.abs(rx * fz - rz * fx);
        if (along > 0.5 && along < 14 && lat < (o.r || 0.6) + 1.0) { if (along < block) { block = along; blockKind = o.kind; } }
      }
      if (block < Infinity) target = Math.min(target, Math.max(0, (block - 4.2) * 1.3));
      if (target < 0.3 && block < 6) {
        car.blocked += dt;
        if ((blockKind === 'player' || blockKind === 'vehicle') && car.blocked > 1.0 && car.honkCd <= 0) this._honk(car, 'blocked');
      } else car.blocked = 0;
      // head-on scooter warning
      const veh = obstacles.find((o) => o.kind === 'vehicle' && o.speed > 5);
      if (veh && car.honkCd <= 0) {
        const rx = veh.x - car.x, rz = veh.z - car.z, dd = Math.hypot(rx, rz);
        if (dd < 14 && dd > 2 && (rx * fx + rz * fz) / dd > 0.75 && (veh.vx * fx + veh.vz * fz) < -3) this._honk(car, 'warn');
      }
      car.honkCd -= dt;
      const acc = target > car.speed ? 2.2 : 6;
      car.speed += clamp(target - car.speed, -acc * dt, acc * dt);
      if (car.speed < 0.05 && block === Infinity) { car.stuck += dt; if (car.stuck > 8) car.fadeTarget = 0; } else car.stuck = 0;
      car.x += fx * car.speed * dt; car.z += fz * car.speed * dt;
      const yF = world.groundHeight(car.x + fx * 1.2, car.z + fz * 1.2), yB = world.groundHeight(car.x - fx * 1.2, car.z - fz * 1.2);
      car.y = Math.max(0, (yF + yB) / 2);
      car.pitch = Math.atan2(yB - yF, 2.4);
      car.wheel += car.speed * dt / 0.3;
      this._syncCollider(car);
    }
  }

  _honk(car, why) {
    car.honkCd = rand(this.rng, 5, 9);
    if (this.honkCd > 0 && why === 'warn') return;
    this.honkCd = 1.2;
    this.ctx.emit('npc:honk', { position: new THREE.Vector3(car.x, car.y + 1, car.z), reason: why });
    this.ctx.sfx('car_horn', car, 1);
    this.ctx.startle?.({ x: car.x, z: car.z }, 9, 0.2);
  }

  render(renderDist) {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
    const wm = new THREE.Matrix4();
    let n = 0;
    for (const car of this.cars) {
      if (!car.active || car.fade <= 0.001 || car.dist > renderDist + 40) continue;
      if (!this.ctx.sphereVisible(car.x, car.y + 0.8, car.z, 2.4)) continue;
      q.setFromEuler(e.set(car.pitch, car.yaw, 0, 'YXZ'));
      m.compose(p.set(car.x, car.y + 0.02 * Math.sin(car.wheel * 0.7) * Math.min(1, car.speed), car.z), q, one);
      this.paint.mesh.setMatrixAt(n, m); this.trim.mesh.setMatrixAt(n, m);
      this.paint.mesh.instanceColor.setXYZ(n, car.color.r, car.color.g, car.color.b);
      this.paint.fade.setX(n, car.fade); this.trim.fade.setX(n, car.fade);
      let k = 0;
      for (const [x, z] of [[0.68, 1.15], [-0.68, 1.15], [0.68, -1.12], [-0.68, -1.12]]) {
        wm.makeRotationX(car.wheel); wm.setPosition(x, 0.3, z);
        const out = new THREE.Matrix4().multiplyMatrices(m, wm);
        this.wheels.mesh.setMatrixAt(n * 4 + k, out); this.wheels.fade.setX(n * 4 + k, car.fade); k++;
      }
      n++;
    }
    for (const M of [this.paint, this.trim]) { M.mesh.count = n; M.mesh.instanceMatrix.needsUpdate = true; M.fade.needsUpdate = true; }
    this.paint.mesh.instanceColor.needsUpdate = true;
    this.wheels.mesh.count = n * 4; this.wheels.mesh.instanceMatrix.needsUpdate = true; this.wheels.fade.needsUpdate = true;
    return n;
  }

  obstaclesOut(list) {
    for (const c of this.cars) if (c.active) list.push({ x: c.x, z: c.z, r: 0.9, kind: 'car', car: c });
  }

  clear() { for (const c of this.cars) { c.active = false; if (c.col) c.col.enabled = false; } }

  dispose() {
    this.clear();
    for (const M of [this.paint, this.trim, this.wheels]) { M.mesh.parent?.remove(M.mesh); M.mesh.geometry.dispose(); }
    for (const m of this.mats) m.dispose();
  }
}
