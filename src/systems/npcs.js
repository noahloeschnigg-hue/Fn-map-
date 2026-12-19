// npcs (order 52, service 'npcs'): the living town by day. Pedestrian crowd (instanced, shader-animated), café and
// bench sitters, street musician, pigeons, cats, slow vintage traffic, and the named quest givers with markers and
// interaction prompts. People go home at golden hour; at night the streets are empty.
import * as THREE from 'three';
import { buildNetwork } from '../npcs/network.js';
import { PeopleRenderer } from '../npcs/people.js';
import { Crowd } from '../npcs/crowd.js';
import { Traffic } from '../npcs/traffic.js';
import { Pigeons } from '../npcs/pigeons.js';
import { Cats } from '../npcs/cats.js';
import { NamedNpcs } from '../npcs/named.js';
import { NpcAudio } from '../npcs/audio.js';
import { sharedUniforms } from '../npcs/shaders.js';
import { clamp, smooth } from '../npcs/util.js';

let game = null;
let S = null; // runtime state
const offs = [];
const _v = new THREE.Vector3();
const _right = new THREE.Vector3();

function densityAt(h) {
  if (h >= 8 && h < 17.4) return 1;
  if (h >= 5.6 && h < 8) return smooth((h - 5.6) / 2.4);
  if (h >= 17.4 && h < 20.1) return 1 - smooth((h - 17.4) / 2.7);
  return 0;
}

function weatherFactor(env) {
  const w = env?.weather;
  if (w === 'storm') return 0.12;
  if (w === 'rain') return 0.4;
  if (w === 'mist') return 0.8;
  return 1;
}

function buildAll(world) {
  const t0 = performance.now();
  const scene = game.scene;
  const net = buildNetwork(world);
  const people = new PeopleRenderer(scene, 180);
  const ctx = {
    game, world, scene, net, renderer: people,
    emit: (t, p) => game.events.emit(t, p),
    sfx: (name, pos, vol = 1) => playSfx(name, pos, vol),
    inView: (x, z) => inView(x, z),
    sphereVisible: (x, y, z, r) => sphereVisible(x, y, z, r),
    startle: (pos, r, s) => S?.crowd.startle(pos, r, s),
  };
  S = {
    ctx, net, people, enabled: true, densityOverride: null, initial: true, density: 0, lastDensity: 0,
    frustum: new THREE.Frustum(), pm: new THREE.Matrix4(),
    crowd: null, traffic: null, pigeons: null, cats: null, named: null, audio: new NpcAudio(game),
    focus: new THREE.Vector3(), obstacles: [], threats: [], quality: 'medium', buildMs: 0,
  };
  S.crowd = new Crowd(ctx);
  S.traffic = new Traffic(ctx);
  S.pigeons = new Pigeons(ctx);
  S.cats = new Cats(ctx);
  S.named = new NamedNpcs(ctx);
  setQuality(game.get('renderer')?.quality || 'medium');
  S.buildMs = performance.now() - t0;
}

function setQuality(q) {
  if (!S) return;
  S.quality = q;
  S.crowd.setQuality(q); S.traffic.setQuality(q); S.pigeons.setQuality(q); S.cats.setQuality(q);
}

function updateFrustum() {
  const cam = game.camera; if (!cam) return;
  cam.updateMatrixWorld();
  S.pm.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
  S.frustum.setFromProjectionMatrix(S.pm);
}
function inView(x, z) { _v.set(x, 1.2, z); return S.frustum.containsPoint(_v); }
function sphereVisible(x, y, z, r) {
  _v.set(x, y, z);
  for (const p of S.frustum.planes) if (p.distanceToPoint(_v) < -r) return false;
  return true;
}

function playSfx(name, pos, vol = 1) {
  const position = pos ? new THREE.Vector3(pos.x, pos.y ?? 0, pos.z) : undefined;
  game.events.emit('sfx', { name, position, volume: vol, source: 'npcs' });
  if (game.get('audio') || !S?.audio) return;
  const cam = game.camera; if (!cam || !position) return;
  const d = cam.position.distanceTo(position);
  const v = vol * Math.pow(clamp(1 - d / 45, 0, 1), 1.6);
  _right.set(1, 0, 0).applyQuaternion(cam.quaternion);
  const pan = d > 0.5 ? _right.dot(_v.copy(position).sub(cam.position).normalize()) : 0;
  S.audio.play(name, v, pan * 0.8);
}

function listen(type, fn) { offs.push(game.events.on(type, fn)); }

const api = {
  get ready() { return !!S; },
  get enabled() { return S?.enabled ?? false; },
  setEnabled(on) {
    if (!S) return;
    S.enabled = !!on;
    S.people.meshes.forEach((m) => { m.mesh.visible = S.enabled; });
    for (const o of [S.crowd.chairs, S.crowd.cups, S.traffic.paint.mesh, S.traffic.trim.mesh, S.traffic.wheels.mesh, S.pigeons.mesh, S.cats.mesh]) o.visible = S.enabled;
    for (const e of S.named.list) e.root.visible = S.enabled && e.available;
    if (!S.enabled) { S.crowd.clear(); S.traffic.clear(); }
    else S.initial = true;
  },
  /** Current crowd density 0..1 (time of day × weather, or override). */
  get density() { return S?.density ?? 0; },
  /** Force a density (0..1) or null for automatic. */
  setDensity(v) { if (S) { S.densityOverride = v === null || v === undefined ? null : clamp(+v, 0, 1); S.initial = true; } },
  // named NPCs
  get named() { return S ? S.named.list.map((e) => ({ id: e.id, name: e.name, title: e.title, kind: e.kind, available: e.available, position: e.root.position.clone(), marker: e.markerType })) : []; },
  getNamed(id) { return S?.named.get(id) || null; },
  listNamed() { return api.named; },
  getPosition(id) { const e = S?.named.get(id); return e ? e.root.position.clone() : null; },
  isAvailable(id) { return !!S?.named.get(id)?.available; },
  setMarker(id, type) { S?.named.setMarker(id, type); },
  /** Force availability (true/false) or null = by time of day. */
  setAvailable(id, v) { const e = S?.named.get(id); if (e) e.forced = v === null || v === undefined ? null : !!v; },
  say(id, text, seconds = 4) { S?.named.say(id, text, seconds); },
  interact(id) { return S ? S.named.interact(id) : false; },
  /** Move a named NPC's home (mission staging). */
  moveNamed(id, pos, yaw) {
    const e = S?.named.get(id); if (!e) return;
    e.home.x = pos.x; e.home.z = pos.z; if (yaw !== undefined) e.home.yaw = e.yaw = yaw;
    e.root.position.set(pos.x, game.get('world')?.groundHeight?.(pos.x, pos.z) ?? 0, pos.z);
    e.path = null; e.state = 'idle';
  },
  // ambient
  scatterPigeons(pos, radius = 8) { S?.pigeons.scatter(pos, radius); },
  startle(pos, radius = 10, strength = 1) { S?.crowd.startle(pos, radius, strength); },
  pedestriansNear(pos, radius = 10) { return S ? S.crowd.near(pos, radius).map((a) => ({ position: new THREE.Vector3(a.x, a.y, a.z), state: a.state })) : []; },
  get cars() { return S ? S.traffic.cars.filter((c) => c.active).map((c) => ({ position: new THREE.Vector3(c.x, c.y, c.z), yaw: c.yaw, speed: c.speed })) : []; },
  stats() {
    if (!S) return null;
    return {
      walkers: S.crowd.active, seated: S.crowd.stats.seated, drawnPeople: S.people.count,
      cars: S.traffic.cars.filter((c) => c.active).length, carsDrawn: S.traffic.paint.mesh.count,
      pigeons: S.pigeons.mesh.count, cats: S.cats.mesh.count, lanes: S.net.lanes.length, areas: S.net.areas.length,
      seats: S.net.seats.length, perches: S.net.perches.length, density: S.density, quality: S.quality, buildMs: Math.round(S.buildMs),
    };
  },
};

export default {
  name: 'npcs',
  order: 52,
  async init(g) {
    game = g;
    game.provide('npcs', api);
    game.state.npcs = { density: 0, walkers: 0, seated: 0, cars: 0, interactions: {} };
    const start = (world) => {
      if (S || !world || !game.scene) return;
      try { buildAll(world); } catch (e) { console.error('[npcs] build failed', e); S = null; }
    };
    if (game.get('world')) start(game.get('world'));
    else listen('service:world', start);

    listen('renderer:quality', (e) => setQuality(e?.quality));
    listen('vehicle:horn', (e) => {
      if (!S || !e?.position) return;
      S.crowd.startle(e.position, 13, 0.35);
      S.pigeons.scatter(e.position, 14);
    });
    listen('vehicle:crash', (e) => { if (S && e?.position) { S.crowd.startle(e.position, 12, e.hard ? 1 : 0.6); S.pigeons.scatter(e.position, 12); } });
    listen('vfx', (e) => { if (S && e?.type === 'flare' && e.position) S.pigeons.scatter(e.position, 20); });
    listen('npc:interact', (e) => { const st = game.state.npcs; if (st && e?.id) st.interactions[e.id] = (st.interactions[e.id] || 0) + 1; });
    listen('game:new', () => { if (S) { S.crowd.clear(); S.traffic.clear(); S.initial = true; } });
    listen('game:load', () => { if (S) { S.crowd.clear(); S.traffic.clear(); S.initial = true; } if (game.state.npcs && !game.state.npcs.interactions) game.state.npcs.interactions = {}; });
    listen('npcs:setDensity', (e) => api.setDensity(e?.value ?? e));
    listen('npcs:say', (e) => e && api.say(e.id, e.text, e.seconds));
    listen('npcs:setMarker', (e) => e && api.setMarker(e.id, e.type));
    listen('npcs:setAvailable', (e) => e && api.setAvailable(e.id, e.available));
    listen('npcs:scatter', (e) => e?.position && api.scatterPigeons(e.position, e.radius));
  },

  update(dt, g, raw) {
    if (!S || !S.enabled) return;
    const mode = g.state.mode;
    const sdt = dt > 0 ? dt : (mode === 'menu' ? raw : 0);
    sharedUniforms.uNpcTime.value += sdt;
    updateFrustum();
    const env = g.get('environment');
    const hours = env?.hours ?? 12;
    const target = S.densityOverride ?? densityAt(hours) * weatherFactor(env);
    // smooth density changes (weather transitions); time jumps re-seed the crowd instantly
    if (Math.abs(target - S.density) > 0.35 && !S.initial && target > S.density) S.initial = true;
    S.density += clamp(target - S.density, -sdt * 0.08, sdt * 0.08);
    if (S.initial) S.density = target;

    const player = g.get('player'), vehicle = g.get('vehicle');
    if (player?.position) S.focus.copy(player.position);
    else if (g.camera) S.focus.copy(g.camera.position);
    const initial = S.initial && (sdt > 0 || mode === 'boot');
    const info = { focus: S.focus, density: S.density, player, vehicle, hours, initial };

    // threats for pigeons / cats
    const T = S.threats; T.length = 0;
    if (vehicle?.mounted && vehicle.speed > 2.5) T.push({ x: vehicle.position.x, z: vehicle.position.z, r: 3.5 + vehicle.speed * 0.45 });
    if (player?.position && !player.onVehicle) {
      const sp = Math.hypot(player.velocity?.x || 0, player.velocity?.z || 0);
      T.push({ x: player.position.x, z: player.position.z, r: sp > 4 ? 3.8 : sp > 1.6 ? 1.8 : 0.9 });
    }

    if (sdt > 0 || initial) {
      S.crowd.update(sdt, g, info);
      S.crowd.updateSeated(sdt + (initial ? 10 : 0), S.focus, S.density);
      // traffic obstacles
      const O = S.obstacles; O.length = 0;
      S.traffic.obstaclesOut(O);
      if (player?.position && !player.onVehicle) O.push({ x: player.position.x, z: player.position.z, r: 0.5, kind: 'player' });
      if (vehicle?.position) O.push({ x: vehicle.position.x, z: vehicle.position.z, r: 0.7, kind: 'vehicle', speed: vehicle.speed || 0, vx: vehicle.velocity?.x || 0, vz: vehicle.velocity?.z || 0 });
      for (const a of S.crowd.agents) if (a.active && a.dist < 40 && (a.state === 'fallen' || a.state === 'dodge' || a.state === 'getup')) O.push({ x: a.x, z: a.z, r: 0.5, kind: 'pedestrian' });
      if (initial) S.traffic._initial = true;
      S.traffic.update(sdt, S.focus, S.density, O);
      S.pigeons.update(sdt, S.focus, env?.isNight ? 0 : 1, T);
      S.cats.update(sdt, S.focus, player, T);
    }
    const input = g.get('input');
    const interactPressed = mode === 'playing' && !!input?.pressed?.('interact');
    S.named.update(sdt, { hours, player, vehicle, interactPressed, initial });
    S.initial = false;

    // render lists
    S.people.begin();
    S.crowd.render(S.focus);
    S.people.end();
    const cars = S.traffic.render(S.crowd.renderDist);
    S.pigeons.render(S.crowd.renderDist);
    S.cats.render(S.crowd.renderDist);

    // musician audio
    const mus = S.named.musician();
    if (mus && g.camera) {
      const p = mus.root.position, d = g.camera.position.distanceTo(p);
      const vol = mus.available ? Math.pow(clamp(1 - d / 48, 0, 1), 1.5) : 0;
      _right.set(1, 0, 0).applyQuaternion(g.camera.quaternion);
      const pan = d > 0.5 ? _right.dot(_v.copy(p).sub(g.camera.position).normalize()) : 0;
      S.audio.updateMusic(vol, pan, mus.available && (mode === 'playing' || mode === 'menu') && mus.state !== 'talk');
    }

    const st = g.state.npcs;
    if (st) { st.density = S.density; st.walkers = S.crowd.active; st.seated = S.crowd.stats.seated; st.cars = cars; }
  },

  dispose() {
    for (const off of offs) off();
    offs.length = 0;
    if (!S) return;
    S.crowd.dispose(); S.traffic.dispose(); S.pigeons.dispose(); S.cats.dispose(); S.named.dispose(); S.people.dispose(); S.audio.dispose();
    S = null;
  },
};
