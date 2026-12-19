// VESPERA world system (order 20, service 'world').
// Procedural, seeded European old town (~400 x 400 m inside the walls): Corso with olive planters,
// cafés and parked scooters (spawn shot = reference photo), Piazza del Sole with the sun fountain and
// the church + clock tower, market square, winding alleys, river with bridges, park, walls and gates.
// Geometry is merged per (chunk, layer, material); 'detail' layers are hidden beyond an LOD distance.
// Provides ground height, 2D colliders, ray blocking, road queries, a nav grid with A*, POIs, spawns.
import * as THREE from 'three';
import { createLayout, SURF, SURF_NAME, BOUND, RASTER, WALL, WATER_LEVEL } from '../world/layout.js';
import { ChunkedBatches } from '../world/builder.js';
import { Colliders } from '../world/colliders.js';
import { BuildingGen, buildFrontages } from '../world/buildings.js';
import { buildGround } from '../world/ground.js';
import { buildChurch, buildFountain, buildWalls, buildBridges, buildMarket, buildPark } from '../world/landmarks.js';
import { Furnisher } from '../world/props.js';
import { NavGrid } from '../world/nav.js';
import { WorldMaterials } from '../world/mats.js';
import { createSignAtlas, SHOP_NAMES, SHOP_KIND } from '../world/textures.js';
import { createMinimap } from '../world/minimap.js';
import { clearTemplateCache } from '../world/templates.js';
import { RNG } from '../world/rng.js';

const LOD = { low: 75, medium: 125, high: 190 };
const LOD_MICRO = { low: 45, medium: 70, high: 110 };
const NO_SHADOW = new Set(['window', 'window_lit', 'signs', 'rose', 'dark', 'door_wood', 'door_green', 'door_blue', 'road_marking',
  'water', 'jet', 'bulb', 'lantern_glass', 'shutter_green', 'shutter_brown', 'shutter_blue', 'shutter_cream', 'headlight', 'taillight',
  'flower_red', 'flower_pink', 'flower_white', 'produce_red', 'produce_orange', 'produce_yellow', 'produce_green', 'produce_purple', 'car_glass']);
const SMALL_DETAIL_SHADOW = new Set(['leaves_olive', 'leaves_park', 'bark', 'planter', 'metal_dark', 'awning_red', 'awning_green', 'awning_blue', 'awning_ochre', 'scooter_paint', 'wood', 'metal_green', 'bollard']);
const PRELOAD = ['cobblestone', 'cobble_border', 'asphalt', 'soil', 'plaster_cream', 'plaster_ochre', 'plaster_yellow', 'plaster_salmon', 'plaster_white',
  'plaster_pink', 'plaster_green', 'plaster_blue', 'plaster', 'stone_trim', 'roof_tiles', 'window', 'window_lit', 'shutter_green', 'shutter_brown',
  'shutter_blue', 'shutter_cream', 'door_wood', 'door_green', 'door_blue', 'wood', 'wood_dark', 'metal', 'metal_dark', 'bollard', 'metal_green',
  'planter', 'terracotta', 'bark', 'olive_leaves', 'awning_red', 'awning_green', 'awning_blue', 'awning_ochre', 'tire', 'leather'];

let game = null, service = null, root = null, mats = null;
let debugView = null, debugOff = null;
function applyDebugView() {
  if (debugView && game?.camera) { game.camera.position.copy(debugView.pos); game.camera.lookAt(debugView.target); game.camera.updateMatrixWorld(); }
}
let chunks = [], lodTimer = 0, quality = 'medium', offs = [], lanternHandles = [], clockHands = [];
const camV = new THREE.Vector3();
const tmpV = new THREE.Vector3();

function buildWorld(seed) {
  const layout = createLayout(seed);
  const col = new Colliders({ extent: RASTER, cell: 8 });
  col.bound = BOUND;
  const B = new ChunkedBatches({ chunk: 64, extent: RASTER, tileOf: (k) => mats.tile(k), tint: (k) => mats.tint(k), chunkOf: (layer) => (layer === 'detail' ? 80 : layer === 'micro' ? 64 : 128) });
  const rng = new RNG(seed);
  const streetNames = layout.streets.map((s) => s.name);
  const atlas = createSignAtlas(streetNames);
  mats.atlas = atlas;
  const ctx = { B, layout, L: layout, col, rng, atlas, seed, lanterns: [], pois: [], trees: [], parkedCars: [], clockFaces: [] };

  // buildings first (they own the block cells), then landmarks, ground and furniture
  const gen = new BuildingGen({ layout, rng: rng.fork('buildings'), B, colliders: col });
  for (const f of buildFrontages(layout)) gen.placeAlong(f);
  gen.backfill();
  gen.emitAll(atlas);
  ctx.occ = gen.occ;
  buildChurch(ctx);
  buildFountain(ctx);
  buildWalls(ctx);
  buildBridges(ctx);
  buildMarket({ ...ctx, rng: rng.fork('market') });
  buildPark({ ...ctx, rng: rng.fork('park') });
  buildGround(ctx);
  const spawn = {
    player: new THREE.Vector3(-21, 0, 9.6), playerForward: new THREE.Vector3(-1, 0, 0),
    scooter: { position: new THREE.Vector3(-24.6, 0, 9.3), forward: new THREE.Vector3(-1, 0, 0) },
  };
  spawn.playerYaw = Math.atan2(spawn.playerForward.x, spawn.playerForward.z);
  spawn.player.yaw = spawn.playerYaw; // convenience: Vector3 carrying the facing (rotation.y, model faces +z)
  spawn.scooter.yaw = Math.atan2(spawn.scooter.forward.x, spawn.scooter.forward.z);
  ctx.keepClear = [{ x: -21, z: 9.6, r: 1.6 }, { x: -24.6, z: 9.3, r: 1.5 }, { x: -17, z: 9.6, r: 1.2 }];
  new Furnisher(ctx).run();
  return { layout, col, B, gen, ctx, spawn, atlas };
}

function makeMeshes(B) {
  const groups = new Map();
  const far = new THREE.Group(); far.name = 'world-far';
  root.add(far);
  const q = quality;
  for (const rec of B.map.values()) {
    if (!rec.batch.vcount) continue;
    const geom = rec.batch.toGeometry();
    const mat = mats.get(rec.mat);
    const mesh = new THREE.Mesh(geom, mat);
    mesh.name = `${rec.layer}:${rec.mat}`;
    const base = rec.mat.split(/[:|]/)[0];
    mesh.receiveShadow = rec.layer !== 'far';
    if (rec.layer === 'ground' || rec.layer === 'far' || NO_SHADOW.has(base)) mesh.castShadow = false;
    else if (rec.layer === 'detail') mesh.castShadow = q === 'high' || SMALL_DETAIL_SHADOW.has(base);
    else if (rec.layer === 'micro') mesh.castShadow = q !== 'low' && SMALL_DETAIL_SHADOW.has(base);
    else mesh.castShadow = true;
    if (rec.layer === 'detail' && q === 'low' && !SMALL_DETAIL_SHADOW.has(base)) mesh.castShadow = false;
    mesh.matrixAutoUpdate = false; mesh.updateMatrix();
    if (rec.layer === 'far') { far.add(mesh); mesh.frustumCulled = false; continue; }
    const key = rec.size + ':' + rec.cx + ',' + rec.cz;
    let ch = groups.get(key);
    if (!ch) {
      const g = new THREE.Group(); g.name = 'chunk ' + key;
      const detail = new THREE.Group(); detail.name = 'detail';
      const micro = new THREE.Group(); micro.name = 'micro';
      g.add(detail, micro); root.add(g);
      const cs = rec.size;
      ch = { group: g, detail, micro, cx: -B.extent + (rec.cx + 0.5) * cs, cz: -B.extent + (rec.cz + 0.5) * cs, half: cs / 2 };
      groups.set(key, ch);
    }
    (rec.layer === 'detail' ? ch.detail : rec.layer === 'micro' ? ch.micro : ch.group).add(mesh);
  }
  root.updateMatrixWorld(true);
  return [...groups.values()];
}

function makeClock(faces) {
  const M = game.get('materials');
  const mat = M?.get ? M.get('metal_dark') : new THREE.MeshStandardMaterial({ color: '#222' });
  const hourG = new THREE.BoxGeometry(0.14, 1.05, 0.04); hourG.translate(0, 0.42, 0);
  const minG = new THREE.BoxGeometry(0.09, 1.5, 0.04); minG.translate(0, 0.62, 0);
  const hands = [];
  for (const f of faces) {
    const g = new THREE.Group();
    g.position.set(...f.position); g.rotation.y = f.yaw;
    const h = new THREE.Mesh(hourG, mat), m = new THREE.Mesh(minG, mat);
    h.position.z = 0.02; m.position.z = 0.05;
    g.add(h, m); root.add(g);
    hands.push({ h, m });
  }
  return { hands, geoms: [hourG, minG] };
}

function pickDeliveries(gen, nav, ctx) {
  const out = [], seen = new Set();
  const shops = gen.shops.filter((s) => s.shop && s.name).sort((a, b) => a.nameIndex - b.nameIndex);
  for (const s of shops) {
    if (seen.has(s.nameIndex)) continue;
    const c = nav.nearestWalkable(s.position[0], s.position[2], 3);
    if (!c) continue;
    seen.add(s.nameIndex);
    const p = nav.cellToWorld(c[0], c[1]);
    // prefer the exact door-front point if it is walkable
    if (nav.isWalkable(s.position[0], s.position[2])) p.set(s.position[0], 0, s.position[2]);
    out.push({ id: 'shop_' + s.nameIndex, name: s.name, kind: SHOP_KIND[s.nameIndex] || 'Laden', street: s.street, position: p, facing: new THREE.Vector3(-s.normal[0], 0, -s.normal[1]) });
  }
  const extra = [
    ['kirche', 'Kirche San Lorenzo', 'Kirche', [10, 0, -82]], ['pavillon', 'Musikpavillon', 'Park', [ctx.layout.parkCenter[0], 0, ctx.layout.parkCenter[1] - 12]],
    ['markt', 'Marktstand Fiori', 'Markt', [-102, 0, -64]], ['brunnen', 'Sonnenbrunnen', 'Piazza', [10, 0, -51]],
    ['westtor', 'Torwache am Westtor', 'Stadttor', [-180, 0, 4]], ['steg', 'Liebessteg', 'Brücke', [-40, 0, ctx.layout.riverZ(-40) - 14]],
  ];
  for (const [id, name, kind, p] of extra) {
    const c = nav.nearestWalkable(p[0], p[2], 6); if (!c) continue;
    out.push({ id, name, kind, street: '', position: nav.cellToWorld(c[0], c[1]), facing: new THREE.Vector3(0, 0, 1) });
  }
  return out;
}

function pickLairs(layout, nav) {
  const cands = [];
  for (const s of layout.streets) {
    if (s.kind !== 'alley') continue;
    let best = null, bl = 0;
    for (let i = 0; i < s.pts.length - 1; i++) { const l = Math.hypot(s.pts[i + 1][0] - s.pts[i][0], s.pts[i + 1][1] - s.pts[i][1]); if (l > bl) { bl = l; best = i; } }
    const a = s.pts[best], b = s.pts[best + 1];
    cands.push(['lair_' + s.id, 'Dunkle Ecke · ' + s.name, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
  }
  for (const b of layout.bridges) cands.push(['lair_' + b.id, 'Unter der ' + b.name, b.x + b.width / 2 + 3, b.z0 - 3]);
  const p = layout.park;
  cands.push(['lair_park', 'Verwilderter Parkwinkel', p.x0 + 5, p.z1 - 5]);
  cands.push(['lair_apse', 'Hinter der Kirche', 10, -142]);
  const out = [];
  for (const [id, name, x, z] of cands) {
    const c = nav.nearestWalkable(x, z, 5); if (!c) continue;
    out.push({ id, name, position: nav.cellToWorld(c[0], c[1]) });
  }
  return out;
}

function registerLanterns(env, list) {
  for (const l of list) {
    try { lanternHandles.push(env.addLantern(new THREE.Vector3(...l.p), { ...(l.opts || {}), userData: { world: true } })); }
    catch (e) { console.error('[world] addLantern failed', e); break; }
  }
}

function streetDirAt(layout, x, z) {
  const s = layout.streetAt(x, z); if (!s) return null;
  let best = null, bd = Infinity;
  for (let i = 0; i < s.pts.length - 1; i++) {
    const [ax, az] = s.pts[i], [bx, bz] = s.pts[i + 1];
    const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
    const d = Math.hypot(x - ax - dx * t, z - az - dz * t);
    if (d < bd) { bd = d; const l = Math.sqrt(l2); best = new THREE.Vector3(dx / l, 0, dz / l); }
  }
  return best;
}

export default {
  name: 'world',
  order: 20,

  async init(g) {
    game = g;
    quality = game.get('renderer')?.quality || 'medium';
    const M = game.get('materials');
    if (M?.preload) { try { await M.preload(PRELOAD); } catch (e) { console.error('[world] preload failed', e); } }
    mats = new WorldMaterials(game);
    root = new THREE.Group(); root.name = 'world';
    const seed = (game.state.world && game.state.world.seed) || 1337;
    const t0 = performance.now();
    const W = buildWorld(seed);
    chunks = makeMeshes(W.B);
    const clock = makeClock(W.ctx.clockFaces);
    clockHands = clock.hands;
    root.userData.clockGeoms = clock.geoms;
    game.scene?.add(root);
    M?.setGrime?.({ height: 1.4, strength: 1, ground: 0 });

    const nav = new NavGrid({ extent: BOUND, cell: 2, colliders: W.col, layout: W.layout });
    const deliveryPoints = pickDeliveries(W.gen, nav, W.ctx);
    const enemyLairs = pickLairs(W.layout, nav);
    const L = W.layout;
    const minimap = createMinimap(L, W.gen.occ, 512);
    // road cell list for random picks
    const roadCells = [], alleyCells = [];
    for (let k = 0; k < L.surf.length; k += 1) {
      const s = L.surf[k];
      if (s !== SURF.ROAD && s !== SURF.ALLEY) continue;
      const x = (k % L.N) - RASTER + 0.5, z = Math.floor(k / L.N) - RASTER + 0.5;
      if (!L.insideWalls(x, z, 2)) continue;
      (s === SURF.ROAD ? roadCells : alleyCells).push(k);
    }
    const pois = [
      { id: 'piazza', name: 'Piazza del Sole', type: 'plaza', position: [10, 0, -62], radius: 30 },
      { id: 'corso', name: 'Corso Aurelio', type: 'street', position: [-30, 0, 0], radius: 20 },
      { id: 'caffeAurora', name: 'Caffè Aurora', type: 'cafe', position: [-37, 0, -10], radius: 10 },
      { id: 'cafeMorgenrot', name: 'Café Morgenrot', type: 'cafe', position: [40, 0, -62], radius: 10 },
      { id: 'fluss', name: 'Fluss Lumen', type: 'river', position: [0, WATER_LEVEL, L.riverZ(0)], radius: 12 },
      ...W.ctx.pois,
    ].map((p) => ({ ...p, position: new THREE.Vector3(...p.position) }));

    const col = W.col;
    service = {
      seed, layout: L, colliders: col, navGrid: nav, root, streets: L.streets.map((s) => ({ id: s.id, name: s.name, kind: s.kind, width: s.width, road: s.road, points: s.pts.map(([x, z]) => new THREE.Vector3(x, 0, z)) })),
      bounds: { minX: -BOUND, maxX: BOUND, minZ: -BOUND, maxZ: BOUND, size: BOUND * 2, center: new THREE.Vector3(), town: { minX: -WALL, maxX: WALL, minZ: -WALL, maxZ: WALL } },
      spawnPoints: { player: W.spawn.player, playerForward: W.spawn.playerForward, playerYaw: W.spawn.playerYaw, scooter: W.spawn.scooter, enemyLairs, deliveryPoints },
      pois, minimap, waterLevel: WATER_LEVEL, parkedCars: W.ctx.parkedCars, trees: W.ctx.trees,
      lanterns: lanternHandles, shopNames: SHOP_NAMES,
      groundHeight: (x, z) => L.groundHeight(x, z),
      isWater: (x, z) => L.isWater(x, z),
      surfaceAt: (x, z) => SURF_NAME[L.surfaceAt(x, z)] || 'none',
      streetAt: (x, z) => { const s = L.streetAt(x, z); return s ? { id: s.id, name: s.name, kind: s.kind } : null; },
      locationName(x, z) {
        const s = L.streetAt(x, z); if (s && L.surfaceAt(x, z) !== SURF.PLAZA) return s.name;
        for (const p of L.plazas) if (x >= p.x0 && x <= p.x1 && z >= p.z0 && z <= p.z1) return p.name;
        const pk = L.park; if (x >= pk.x0 && x <= pk.x1 && z >= pk.z0 && z <= pk.z1) return pk.name;
        const b = L.bridgeAt(x, z); if (b) return b.name;
        if (!L.insideWalls(x, z)) return 'Vor den Mauern';
        return s ? s.name : 'Altstadt';
      },
      isOnRoad(x, z, opts = {}) {
        const s = L.surfaceAt(x, z);
        if (s === SURF.ROAD) return true;
        if (s === SURF.BRIDGE) { const b = L.bridgeAt(x, z); return !!b && !b.foot; }
        if (opts.alleys && (s === SURF.ALLEY || s === SURF.PROMENADE)) return true;
        return false;
      },
      isWalkable: (x, z) => nav.isWalkable(x, z),
      roadDirectionAt: (x, z) => streetDirAt(L, x, z),
      randomRoadPoint(opts = {}) {
        const rnd = opts.rng || Math.random;
        const pool = opts.kind === 'alley' ? alleyCells : opts.kind === 'any' ? (rnd() < 0.6 ? roadCells : alleyCells) : roadCells;
        for (let tries = 0; tries < 20; tries++) {
          const k = pool[Math.floor(rnd() * pool.length)];
          const x = (k % L.N) - RASTER + 0.5, z = Math.floor(k / L.N) - RASTER + 0.5;
          if (!opts.free || nav.isWalkable(x, z)) return new THREE.Vector3(x, L.groundHeight(x, z), z);
        }
        return new THREE.Vector3(0, 0, 0);
      },
      resolveCollision(pos, radius = 0.4, out = null, opts) { return col.resolve(pos, radius, out, opts); },
      raycastBlocking(from, to, opts) { return col.raycast(from, to, opts); },
      findPath: (a, b, opts) => nav.findPath(a, b, opts),
      addCollider(def) {
        if (def.type === 'circle') return col.addCircle(def.x, def.z, def.r, def.h ?? 2, def);
        if (def.type === 'segment') return col.addSegment(def.ax, def.az, def.bx, def.bz, def.r ?? 0.3, def.h ?? 2, def);
        return col.addBox(def.x, def.z, def.hx, def.hz, def.ux ?? 1, def.uz ?? 0, def.h ?? 2, def);
      },
      removeCollider(c) { col.remove(c); },
      setDetailDistance(d) { LOD.custom = d; },
      /** Debug/showcase: force the camera to a view every frame (null to release). */
      setDebugView(pos, target) {
        debugView = pos ? { pos: new THREE.Vector3(pos.x, pos.y, pos.z), target: new THREE.Vector3(target.x, target.y, target.z) } : null;
        // re-subscribe so this listener runs after every other camera writer
        debugOff?.(); debugOff = null;
        if (debugView) debugOff = game.events.on('renderer:beforeRender', applyDebugView);
      },
      stats() {
        let meshes = 0, tris = 0;
        root.traverse((o) => { if (o.isMesh) { meshes++; tris += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3; } });
        return { meshes, triangles: tris, chunks: chunks.length, buildings: W.gen.buildings.length, shops: W.gen.shops.filter((s) => s.shop).length, lanterns: W.ctx.lanterns.length, colliders: col.list.length };
      },
    };
    game.state.world = { seed };
    service.buildMs = Math.round(performance.now() - t0);
    game.provide('world', service);

    const env = game.get('environment');
    if (env?.addLantern) registerLanterns(env, W.ctx.lanterns);
    else game.waitFor('environment').then((e) => { if (e?.addLantern && service) registerLanterns(e, W.ctx.lanterns); });

    offs.push(game.events.on('renderer:quality', ({ quality: q } = {}) => { if (q) { quality = q; lodTimer = 0; } }));
    lodTimer = 0;
    game.events.emit('world:ready', { world: service });
  },

  update(dt, g, raw) {
    if (!service) return;
    const cam = g.camera;
    // preview camera on the spawn shot while no camera rig exists
    if (cam && !g.get('cameraRig') && !g.get('player')) {
      cam.position.set(-14.8, 1.65, 10.9);
      cam.lookAt(-40, 1.35, 6.3);
    }
    mats.uniforms.time.value += dt;
    const env = g.get('environment');
    const w = env?.wind;
    if (w) mats.uniforms.wind.value.set(w.x || 0, w.z || 0);
    if (mats.water?.normalMap) { mats.water.normalMap.offset.x += dt * 0.012; mats.water.normalMap.offset.y += dt * 0.02; }
    if (mats.jet?.alphaMap) mats.jet.alphaMap.offset.y += dt * 1.4;
    // signs & rose window glow at night
    const ll = g.get('materials')?.lightLevel ?? env?.nightFactor ?? 0;
    if (mats.signMat) mats.signMat.emissiveIntensity = ll * 0.45;
    if (mats.roseMat) mats.roseMat.emissiveIntensity = 0.25 + ll * 1.6;
    // clock
    const hours = env?.hours ?? g.state.time?.hours;
    if (hours != null && clockHands.length) {
      const hA = -((hours % 12) / 12) * Math.PI * 2, mA = -((hours % 1)) * Math.PI * 2;
      for (const c of clockHands) { c.h.rotation.z = hA; c.m.rotation.z = mA; }
    }
    // LOD
    lodTimer -= raw ?? dt;
    if (lodTimer <= 0 && cam) {
      lodTimer = 0.2;
      const D = LOD.custom ?? LOD[quality] ?? 125, Dm = LOD.custom ? LOD.custom * 0.55 : LOD_MICRO[quality] ?? 70;
      camV.copy(cam.position);
      for (const ch of chunks) {
        const dx = Math.max(0, Math.abs(camV.x - ch.cx) - ch.half), dz = Math.max(0, Math.abs(camV.z - ch.cz) - ch.half);
        const d = Math.hypot(dx, dz);
        ch.detail.visible = d < D;
        ch.micro.visible = d < Dm;
      }
    }
    void tmpV;
  },

  dispose() {
    for (const o of offs) o(); offs = [];
    debugOff?.(); debugOff = null; debugView = null;
    for (const h of lanternHandles) { try { h.remove?.(); } catch (e) { /* ignore */ } }
    lanternHandles.length = 0;
    if (root) {
      root.traverse((o) => { if (o.isMesh && o.geometry) o.geometry.dispose(); });
      for (const gm of root.userData.clockGeoms || []) gm.dispose();
      root.parent?.remove(root);
    }
    clearTemplateCache();
    mats?.dispose();
    root = null; service = null; chunks = []; clockHands = [];
  },
};
