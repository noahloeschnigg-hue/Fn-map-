// Sonnensplitter: 30 hidden collectible sun shards. One InstancedMesh for the crystals, one Points cloud for the
// glow halos + one Points cloud for orbiting motes. Deterministic placement from the world layout.
import * as THREE from 'three';
import { makeRng } from './content.js';
import { dotTexture } from './markers.js';

export const SHARD_TOTAL = 30;

function crystalGeometry() {
  // elongated 6-sided bipyramid with a slight twist + a smaller side crystal, merged by hand
  const pos = [], idx = [];
  const add = (cx, cy, cz, r, hTop, hBot, tilt, sides = 6) => {
    const base = pos.length / 3;
    pos.push(cx, cy + hTop, cz);           // top
    pos.push(cx, cy - hBot, cz);           // bottom
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2 + tilt;
      pos.push(cx + Math.cos(a) * r, cy + (i % 2 ? 0.05 : -0.05), cz + Math.sin(a) * r);
    }
    for (let i = 0; i < sides; i++) {
      const a = base + 2 + i, b = base + 2 + ((i + 1) % sides);
      idx.push(base, b, a, base + 1, a, b);
    }
  };
  add(0, 0, 0, 0.26, 0.72, 0.42, 0);
  add(0.2, -0.15, 0.06, 0.11, 0.34, 0.16, 0.4, 5);
  add(-0.16, -0.2, -0.1, 0.09, 0.26, 0.12, 1.1, 5);
  let g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g = g.toNonIndexed(); // flat facets
  g.computeVertexNormals();
  return g;
}

export class ShardField {
  constructor(game, world, materials) {
    this.game = game;
    this.world = world;
    this.total = SHARD_TOTAL;
    this.list = [];            // {id, position: Vector3, collected, spin, phase, name}
    this.root = new THREE.Group(); this.root.name = 'sunShards';
    let mat = null;
    try { mat = materials?.get?.('sunshard'); } catch { mat = null; }
    if (mat) { mat = mat.clone(); }
    else mat = new THREE.MeshStandardMaterial({ color: '#ffcf6a', emissive: '#ffb02e', emissiveIntensity: 2.4, roughness: 0.15, metalness: 0.2 });
    mat.emissiveIntensity = Math.max(mat.emissiveIntensity ?? 1, 2.2);
    mat.toneMapped = false;
    mat.flatShading = true;
    mat.userData.noWet = true;
    this.mat = mat;
    this.mesh = new THREE.InstancedMesh(crystalGeometry(), mat, SHARD_TOTAL);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.castShadow = false; this.mesh.frustumCulled = false; this.mesh.name = 'sunShardCrystals';
    // halos
    const hg = new THREE.BufferGeometry();
    this.haloPos = new Float32Array(SHARD_TOTAL * 3); this.haloCol = new Float32Array(SHARD_TOTAL * 3);
    hg.setAttribute('position', new THREE.BufferAttribute(this.haloPos, 3).setUsage(THREE.DynamicDrawUsage));
    hg.setAttribute('color', new THREE.BufferAttribute(this.haloCol, 3).setUsage(THREE.DynamicDrawUsage));
    this.haloMat = new THREE.PointsMaterial({ size: 3.2, map: dotTexture(), vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, toneMapped: false });
    this.halo = new THREE.Points(hg, this.haloMat); this.halo.frustumCulled = false; this.halo.renderOrder = 5;
    // motes (6 per shard)
    const MN = SHARD_TOTAL * 6;
    const mg = new THREE.BufferGeometry();
    this.motePos = new Float32Array(MN * 3); this.moteCol = new Float32Array(MN * 3);
    mg.setAttribute('position', new THREE.BufferAttribute(this.motePos, 3).setUsage(THREE.DynamicDrawUsage));
    mg.setAttribute('color', new THREE.BufferAttribute(this.moteCol, 3).setUsage(THREE.DynamicDrawUsage));
    this.moteMat = new THREE.PointsMaterial({ size: 0.28, map: dotTexture(), vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, toneMapped: false });
    this.motes = new THREE.Points(mg, this.moteMat); this.motes.frustumCulled = false; this.motes.renderOrder = 5;
    this.root.add(this.mesh, this.halo, this.motes);
    game.scene?.add(this.root);
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._e = new THREE.Euler(); this._s = new THREE.Vector3(); this._p = new THREE.Vector3();
    this.place();
  }

  /** Deterministic placement: landmarks, lairs, shop doors, alleys, park, river promenades, countryside. */
  place() {
    const w = this.world;
    const rng = makeRng(((w?.seed ?? 1337) * 7919 + 4242) >>> 0);
    const cands = [];
    const push = (x, z, name, weight = 1) => cands.push({ x, z, name, weight });
    if (w) {
      for (const p of w.pois || []) {
        const r = (p.radius || 8) * 0.6;
        const a = rng() * Math.PI * 2;
        push(p.position.x + Math.cos(a) * r, p.position.z + Math.sin(a) * r, p.name, 1.5);
      }
      for (const l of w.spawnPoints?.enemyLairs || []) push(l.position.x, l.position.z, l.name.replace('Dunkle Ecke · ', ''), 1.2);
      for (const d of w.spawnPoints?.deliveryPoints || []) {
        const f = d.facing || { x: 0, z: 1 };
        push(d.position.x + f.x * 2.5 + (rng() - 0.5) * 6, d.position.z + f.z * 2.5 + (rng() - 0.5) * 6, d.street || d.name, 0.6);
      }
      for (let i = 0; i < 40; i++) {
        try {
          const p = w.randomRoadPoint?.({ kind: i % 3 ? 'alley' : 'any', rng });
          if (p) push(p.x, p.z, w.locationName?.(p.x, p.z) || 'Gasse', 1);
        } catch { /* ignore */ }
      }
      // countryside ring + river promenade samples
      for (let i = 0; i < 10; i++) {
        const a = rng() * Math.PI * 2, r = 205 + rng() * 30;
        push(Math.cos(a) * r, Math.sin(a) * r, 'Vor den Mauern', 0.7);
      }
      for (let i = 0; i < 8; i++) {
        const x = -170 + rng() * 340, rz = w.layout?.riverZ?.(x) ?? 76;
        push(x, rz + (rng() < 0.5 ? -11 : 11), 'Am Fluss Lumen', 1);
      }
    } else {
      for (let i = 0; i < 60; i++) { const a = rng() * Math.PI * 2, r = 10 + rng() * 120; push(Math.cos(a) * r, Math.sin(a) * r, 'Vespera'); }
    }
    // shuffle by weight, enforce spacing + walkability
    for (const c of cands) c.key = rng() ** (1 / c.weight);
    cands.sort((a, b) => b.key - a.key);
    const nav = w?.navGrid;
    const chosen = [];
    for (let minD = 34; chosen.length < SHARD_TOTAL && minD >= 6; minD *= 0.7) {
      for (const c of cands) {
        if (chosen.length >= SHARD_TOTAL) break;
        if (c.used) continue;
        let x = c.x, z = c.z;
        if (nav) {
          const cell = nav.nearestWalkable(x, z, 6);
          if (!cell) continue;
          const wp = nav.cellToWorld(cell[0], cell[1]);
          x = wp.x ?? wp[0]; z = wp.z ?? wp[1];
          if (!Number.isFinite(x) || !Number.isFinite(z)) continue;
        }
        if (w?.isWater?.(x, z)) continue;
        if (chosen.some((o) => (o.x - x) ** 2 + (o.z - z) ** 2 < minD * minD)) continue;
        c.used = true;
        chosen.push({ x, z, name: c.name });
      }
    }
    this.list = chosen.slice(0, SHARD_TOTAL).map((c, i) => {
      const y = (w?.groundHeight?.(c.x, c.z) ?? 0) + 1.15;
      return { id: 'shard_' + i, index: i, position: new THREE.Vector3(c.x, y, c.z), name: c.name, collected: false, phase: rng() * 10, pop: 0 };
    });
    this.total = this.list.length;
  }

  get collectedCount() { let n = 0; for (const s of this.list) if (s.collected) n++; return n; }
  setCollected(ids) {
    const set = new Set(ids || []);
    for (const s of this.list) { s.collected = set.has(s.id); s.pop = s.collected ? 1 : 0; }
  }
  nearest(pos, onlyUncollected = true) {
    let best = null, bd = Infinity;
    for (const s of this.list) {
      if (onlyUncollected && s.collected) continue;
      const d = (s.position.x - pos.x) ** 2 + (s.position.z - pos.z) ** 2;
      if (d < bd) { bd = d; best = s; }
    }
    return best ? { shard: best, distance: Math.sqrt(bd) } : null;
  }

  /** Returns the shards picked up this frame. */
  update(dt, t, playerPos, pickRadius = 2.2, night = 0) {
    const picked = [];
    let n = 0, h = 0, mi = 0;
    const glow = 1 + night * 0.8;
    for (const s of this.list) {
      if (!s.collected && playerPos) {
        const dx = s.position.x - playerPos.x, dz = s.position.z - playerPos.z, dy = s.position.y - 1.15 - (playerPos.y ?? 0);
        if (dx * dx + dz * dz < pickRadius * pickRadius && Math.abs(dy) < 3) { s.collected = true; picked.push(s); }
      }
      if (s.collected) s.pop = Math.min(1, s.pop + dt * 3);
      const k = s.collected ? 1 - s.pop : 1;
      if (k <= 0.001) continue;
      const bob = Math.sin(t * 1.8 + s.phase) * 0.16;
      const grow = s.collected ? 1 + s.pop * 1.6 : 1;
      this._p.set(s.position.x, s.position.y + bob + (s.collected ? s.pop * 1.5 : 0), s.position.z);
      this._e.set(Math.sin(t * 0.9 + s.phase) * 0.18, t * 1.3 + s.phase, Math.cos(t * 0.7 + s.phase) * 0.12);
      this._q.setFromEuler(this._e);
      this._s.setScalar(k * grow);
      this._m.compose(this._p, this._q, this._s);
      this.mesh.setMatrixAt(n++, this._m);
      const pulse = (0.75 + 0.25 * Math.sin(t * 3.1 + s.phase)) * k * glow;
      this.haloPos.set([this._p.x, this._p.y, this._p.z], h * 3);
      this.haloCol.set([1.0 * pulse, 0.62 * pulse, 0.2 * pulse], h * 3); h++;
      for (let j = 0; j < 6; j++) {
        const a = t * (0.9 + j * 0.13) + j * 1.047 + s.phase, r = 0.55 + 0.2 * Math.sin(t * 1.7 + j);
        this.motePos.set([this._p.x + Math.cos(a) * r, this._p.y - 0.4 + ((t * 0.35 + j / 6 + s.phase) % 1) * 1.4, this._p.z + Math.sin(a) * r], mi * 3);
        const f = 1.6 * k * glow;
        this.moteCol.set([f, f * 0.78, f * 0.35], mi * 3); mi++;
      }
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    const hg = this.halo.geometry; hg.setDrawRange(0, h); hg.attributes.position.needsUpdate = true; hg.attributes.color.needsUpdate = true;
    const mg = this.motes.geometry; mg.setDrawRange(0, mi); mg.attributes.position.needsUpdate = true; mg.attributes.color.needsUpdate = true;
    return picked;
  }

  dispose() {
    this.root.parent?.remove(this.root);
    this.mesh.geometry.dispose(); this.mat.dispose(); this.mesh.dispose?.();
    this.halo.geometry.dispose(); this.haloMat.dispose(); this.motes.geometry.dispose(); this.moteMat.dispose();
  }
}
