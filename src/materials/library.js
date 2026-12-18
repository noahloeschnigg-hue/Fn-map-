// Material definitions + the MaterialLibrary service (lazy, cached, quality-aware).
import * as THREE from 'three';
import { GENERATORS, buildTextureSet, makeFallbackEnvCanvas } from './textures.js';
import { applyGrime, applyShadow } from './shaders.js';

const STD = 'standard', PHYS = 'physical';

// --- definitions ---------------------------------------------------------------------------------
// tex: generator name (see textures.js). meters: world size of one texture tile (for UV scaling).
// params: material constructor params. reflective: gets the fallback envMap when the scene has none.
// light: emissive driven by the town light level (lanterns, lit windows). setup(mat, lib): extra init.
const D = {};
const plaster = (color) => ({ tex: 'plaster', meters: 3, params: { color }, grime: true });
const cloth = (color) => ({ tex: 'fabric', meters: 0.5, params: { color, roughness: 1 } });
const skinDef = (color) => ({ tex: 'skin', meters: 0.3, params: { color, roughness: 1 } });

// Ground
D.cobblestone = { tex: 'cobblestone', meters: 2, params: { aoMapIntensity: 0.9 } };
D.cobble_border = { tex: 'cobble_border', meters: 1 };
D.asphalt = { tex: 'asphalt', meters: 4 };
D.soil = { tex: 'soil', meters: 1 };
D.road_marking = { params: { color: '#e9e4d6', roughness: 0.65 } };
// Facades (tinted plaster with ground grime)
D.plaster = plaster('#f6f2ea');
D.plaster_cream = plaster('#efe3c8');
D.plaster_ochre = plaster('#e2bb7c');
D.plaster_salmon = plaster('#eaa58c');
D.plaster_yellow = plaster('#f2dc8e');
D.plaster_green = plaster('#c6d8ae');
D.plaster_pink = plaster('#eec3b6');
D.plaster_blue = plaster('#bcd0d8');
D.plaster_white = plaster('#f7f4ee');
D.stone_trim = { tex: 'stone_trim', meters: 1, grime: true };
D.roof_tiles = { tex: 'roof_tiles', meters: 2 };
D.window = { tex: 'window', meters: 1, reflective: true, params: { envMapIntensity: 1.2 } };
D.window_lit = {
  tex: 'window', meters: 1, reflective: true, emissiveFromTex: true, light: { base: 0, scale: 2.4 },
  params: { emissive: '#ffb866', envMapIntensity: 1.0 },
};
D.shutter_green = { tex: 'shutter', meters: 1, params: { color: '#6e8f66' } };
D.shutter_brown = { tex: 'shutter', meters: 1, params: { color: '#8a6644' } };
D.shutter_blue = { tex: 'shutter', meters: 1, params: { color: '#6a8aa4' } };
D.shutter_cream = { tex: 'shutter', meters: 1, params: { color: '#ece2c8' } };
D.door_wood = { tex: 'door_wood', meters: 1 };
D.door_green = { tex: 'door_green', meters: 1 };
D.door_blue = { tex: 'door_blue', meters: 1 };
D.wood = { tex: 'wood', meters: 1 };
D.wood_dark = { tex: 'wood_dark', meters: 1 };
// Metal / props
D.metal = { tex: 'metal_brushed', meters: 1, reflective: true, params: { color: '#d6d9dc' } };
D.metal_dark = { tex: 'metal_painted_dark', meters: 1, reflective: true };
D.bollard = { tex: 'metal_painted', meters: 1, reflective: true };
D.metal_green = { tex: 'metal_painted_green', meters: 1, reflective: true };
D.chrome = { type: STD, reflective: true, params: { color: '#eef0f2', metalness: 1, roughness: 0.07, envMapIntensity: 1.3 } };
D.brass = { type: STD, reflective: true, params: { color: '#d6a84e', metalness: 1, roughness: 0.28 } };
D.planter = { tex: 'planter', meters: 1, params: { color: '#d0d0d0' } };
D.terracotta = { tex: 'stone_trim', meters: 1, params: { color: '#c46a42', roughness: 1 } };
// Vegetation
D.bark = { tex: 'bark', meters: 1, params: { aoMapIntensity: 1 } };
D.olive_leaves = {
  tex: 'olive_leaves', meters: 1,
  params: { alphaTest: 0.5, side: THREE.DoubleSide, roughness: 1, aoMapIntensity: 0 },
  setup: (m) => { m.shadowSide = THREE.DoubleSide; },
};
// Cloth
D.awning_red = { tex: 'awning_red', meters: 1.5, params: { side: THREE.DoubleSide } };
D.awning_green = { tex: 'awning_green', meters: 1.5, params: { side: THREE.DoubleSide } };
D.awning_blue = { tex: 'awning_blue', meters: 1.5, params: { side: THREE.DoubleSide } };
D.awning_ochre = { tex: 'awning_ochre', meters: 1.5, params: { side: THREE.DoubleSide } };
D.cloth = cloth('#ffffff');
D.cloth_white = cloth('#f2efe8');
D.cloth_beige = cloth('#cdb894');
D.cloth_denim = cloth('#4d6a8e');
D.cloth_red = cloth('#a8362d');
D.cloth_green = cloth('#55704a');
D.cloth_black = cloth('#2c2c30');
D.cloth_grey = cloth('#8a8a8c');
D.courier_jacket = cloth('#e08a2c');
// Scooter
D.scooter_paint = {
  type: PHYS, tex: 'paint_flake', noMap: true, meters: 0.5, reflective: true,
  params: { color: '#efe8d6', roughness: 0.32, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.05, envMapIntensity: 1.0 },
};
D.scooter_stripe = {
  type: PHYS, reflective: true,
  params: { color: '#131315', roughness: 0.3, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.06 },
};
D.car_paint = { // use variant('car_paint', {color}) for other colours
  type: PHYS, tex: 'paint_flake', noMap: true, meters: 0.5, reflective: true,
  params: { color: '#b8bcc0', roughness: 0.35, metalness: 0.5, clearcoat: 1, clearcoatRoughness: 0.04 },
};
D.rubber = { params: { color: '#161617', roughness: 0.92 } };
D.tire = { tex: 'tire', meters: 1 };
D.leather = { tex: 'leather', meters: 0.5 };
D.leather_brown = { tex: 'leather_brown', meters: 0.5 };
D.plastic_black = { params: { color: '#1a1b1d', roughness: 0.45 } };
D.glass = {
  reflective: true,
  params: { color: '#a9c2cc', roughness: 0.04, metalness: 0, transparent: true, opacity: 0.28, depthWrite: false, envMapIntensity: 1.5 },
};
D.headlight = { light: { base: 0.6, scale: 3.2 }, params: { color: '#fff6e0', emissive: '#fff1cc', roughness: 0.1 } };
D.taillight = { light: { base: 0.4, scale: 2.4 }, params: { color: '#7a0e0a', emissive: '#ff2a18', roughness: 0.2 } };
// Lights / pickups
D.lantern_glass = { light: { base: 0.5, scale: 4.2, flicker: true }, params: { color: '#ffe0a8', emissive: '#ffad4a', roughness: 0.15 } };
D.lantern_off = { params: { color: '#6f6250', roughness: 0.2, metalness: 0, transparent: true, opacity: 0.85 } };
D.sunshard = { params: { color: '#ffd36a', emissive: '#ffb420', emissiveIntensity: 3.2, roughness: 0.15, metalness: 0.3 } };
D.flare = { params: { color: '#ff6a4a', emissive: '#ff3a1c', emissiveIntensity: 6, roughness: 0.4 } };
D.beam = { // additive light-beam cone material
  kind: 'basic',
  params: { color: '#ffd9a0', transparent: true, opacity: 0.18, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: true },
};
// Creatures
D.shadow = { shadow: { edge: '#8a5cff', intensity: 1 }, params: { color: '#07060c', roughness: 0.35, metalness: 0.1 } };
D.shadow_boss = { shadow: { edge: '#ff5a3a', intensity: 1.3 }, params: { color: '#0a0507', roughness: 0.3, metalness: 0.15 } };
D.shadow_eye = { params: { color: '#ffffff', emissive: '#c9b4ff', emissiveIntensity: 5, roughness: 0.2 } };
// Characters
D.skin = skinDef('#e8b896');
D.skin_light = skinDef('#f1c9a8');
D.skin_medium = skinDef('#d29a72');
D.skin_tan = skinDef('#b67a52');
D.skin_dark = skinDef('#7a4e34');
D.hair_dark = { params: { color: '#231a14', roughness: 0.55 } };
D.hair_brown = { params: { color: '#5a3a22', roughness: 0.55 } };
D.hair_blond = { params: { color: '#c9a466', roughness: 0.55 } };
D.hair_grey = { params: { color: '#a8a49c', roughness: 0.6 } };

export const DEFS = D;

export const PALETTES = {
  facade: ['plaster_cream', 'plaster_ochre', 'plaster_salmon', 'plaster_yellow', 'plaster_green', 'plaster_pink', 'plaster_white', 'plaster_blue'],
  shutter: ['shutter_green', 'shutter_brown', 'shutter_blue', 'shutter_cream'],
  door: ['door_wood', 'door_green', 'door_blue'],
  awning: ['awning_red', 'awning_green', 'awning_blue', 'awning_ochre'],
  cloth: ['cloth_white', 'cloth_beige', 'cloth_denim', 'cloth_red', 'cloth_green', 'cloth_black', 'cloth_grey'],
  skin: ['skin_light', 'skin', 'skin_medium', 'skin_tan', 'skin_dark'],
  hair: ['hair_dark', 'hair_brown', 'hair_blond', 'hair_grey'],
};

const BASE_SIZE = { low: 256, medium: 512, high: 1024 };
const PHASE_LIGHT = { day: 0.06, golden: 0.65, night: 1, dawn: 0.3 };
const TEX_KEYS = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'alphaMap', 'emissiveMap'];

export class MaterialLibrary {
  constructor(game) {
    this.game = game;
    this.defs = DEFS;
    this.palettes = PALETTES;
    this.quality = game.get('renderer')?.quality ?? 'medium';
    this._textures = new Map();   // gen name -> texture set
    this._materials = new Map();  // cache key -> material
    this._records = [];           // { mat, def }
    this._warned = new Set();
    this._lightMats = [];
    this._reflective = [];
    this._envState = undefined;
    this._fallbackEnv = null;
    this.uniforms = { uTime: { value: 0 } };
    this.grime = { uGrimeHeight: { value: 1.4 }, uGrimeStrength: { value: 1 }, uGrimeGround: { value: 0 } };
    this.lightLevel = 0.06;
    this._lightFrom = 0.06; this._lightTo = 0.06; this._lightT = 1; this._lightDur = 0;
    this._fallback = null;
  }

  // ---- textures ---------------------------------------------------------------------------------
  textureSize(gen) {
    const g = GENERATORS[gen];
    if (!g) return 0;
    const base = BASE_SIZE[this.quality] ?? 512;
    return Math.max(64, Math.round(base * (g.scale ?? 1)));
  }

  /** Texture set { map, normalMap, ormMap, alphaMap?, emissiveMap?, size } for a generator (lazy, cached). */
  textureSet(gen) {
    let set = this._textures.get(gen);
    if (set) return set;
    if (!GENERATORS[gen]) return null;
    const t0 = performance.now();
    set = buildTextureSet(gen, this.textureSize(gen));
    set.ms = performance.now() - t0;
    const aniso = this._anisotropy();
    for (const k of ['map', 'normalMap', 'ormMap', 'emissiveMap']) if (set[k]) set[k].anisotropy = aniso;
    this._textures.set(gen, set);
    return set;
  }

  /** texture('cobblestone') -> colour map; texture('cobblestone', 'normalMap'|'ormMap'|'alphaMap'|'emissiveMap'). */
  texture(name, channel = 'map') {
    const def = DEFS[name];
    const gen = GENERATORS[name] ? name : def?.tex;
    const set = gen ? this.textureSet(gen) : null;
    return set?.[channel] ?? null;
  }

  _anisotropy() {
    const r = this.game.get('renderer');
    try { return r?.anisotropy ?? 4; } catch { return 4; }
  }

  // ---- materials --------------------------------------------------------------------------------
  has(name) { return !!DEFS[name]; }
  list() { return Object.keys(DEFS); }
  /** World size in metres covered by one texture tile (UV 0..1) for this material. */
  meters(name) { return DEFS[name]?.meters ?? 1; }

  /** Shared, cached material. Do not mutate it (use variant() / create()). */
  get(name) {
    const m = this._materials.get(name);
    if (m) return m;
    const def = DEFS[name];
    if (!def) {
      if (!this._warned.has(name)) { this._warned.add(name); console.warn(`[materials] unknown material "${name}", using fallback`); }
      return this._fallbackMat();
    }
    const mat = this._build(name, def);
    this._materials.set(name, mat);
    return mat;
  }

  /** Shared, cached variant with overrides, e.g. variant('car_paint', { color: '#a03020' }). */
  variant(name, overrides = {}) {
    const key = name + '|' + JSON.stringify(overrides);
    const m = this._materials.get(key);
    if (m) return m;
    if (!DEFS[name]) return this.get(name);
    const mat = this._build(name, DEFS[name], overrides);
    mat.name = key;
    this._materials.set(key, mat);
    return mat;
  }

  /** New, unshared material instance (caller owns and disposes it). Needed for per-instance shadow uniforms. */
  create(name, overrides = {}) {
    if (!DEFS[name]) return this.get(name).clone();
    return this._build(name, DEFS[name], overrides, true);
  }

  _fallbackMat() {
    if (!this._fallback) this._fallback = new THREE.MeshStandardMaterial({ color: '#b0a898', roughness: 0.8, name: 'fallback' });
    return this._fallback;
  }

  _build(name, def, overrides = {}, owned = false) {
    const P = { ...(def.params || {}) };
    const set = def.tex ? this.textureSet(def.tex) : null;
    if (set) this._assignTextures(P, set, def);
    let mat;
    if (def.kind === 'basic') mat = new THREE.MeshBasicMaterial(P);
    else if (def.type === PHYS) mat = new THREE.MeshPhysicalMaterial(P);
    else mat = new THREE.MeshStandardMaterial(P);
    mat.name = name;
    for (const [k, v] of Object.entries(overrides)) {
      if (mat[k] && mat[k].isColor) mat[k].set(v);
      else if (k === 'shadowEdge' || k === 'edgeColor') continue;
      else mat[k] = v;
    }
    if (def.grime) applyGrime(mat, this.grime);
    if (def.shadow) {
      const u = {
        uTime: this.uniforms.uTime,
        uDissolve: { value: 0 }, uHit: { value: 0 }, uWobble: { value: 1 },
        uIntensity: { value: def.shadow.intensity },
        uEdgeColor: { value: new THREE.Color(overrides.edgeColor ?? def.shadow.edge) },
      };
      applyShadow(mat, u);
      mat.userData.uniforms = u;
    }
    if (def.light) {
      mat.userData.light = def.light;
      if (!mat.emissiveMap && def.emissiveFromTex) mat.emissiveMap = set?.emissiveMap ?? null;
      mat.emissiveIntensity = def.light.base + def.light.scale * this.lightLevel;
      this._lightMats.push(mat);
    }
    if (def.reflective) {
      this._reflective.push(mat);
      if (!this.game.scene?.environment) mat.envMap = this._getFallbackEnv();
    }
    def.setup?.(mat, this);
    mat.userData.materialName = name;
    const rec = { mat, def, overrides, owned };
    this._records.push(rec);
    if (owned) {
      // Owned instances unregister themselves when the caller disposes them.
      mat.addEventListener('dispose', () => {
        const rm = (arr, v) => { const i = arr.indexOf(v); if (i >= 0) arr.splice(i, 1); };
        rm(this._records, rec); rm(this._lightMats, mat); rm(this._reflective, mat);
      });
    }
    return mat;
  }

  _assignTextures(target, set, def) {
    if (!def.noMap) target.map = set.map;
    if (set.normalMap) target.normalMap = set.normalMap;
    target.roughnessMap = set.ormMap;
    if (target.roughness == null) target.roughness = 1;
    if (set.hasAO) { target.aoMap = set.ormMap; if (target.aoMapIntensity == null) target.aoMapIntensity = 0.8; }
    if (set.hasMetal) { target.metalnessMap = set.ormMap; if (target.metalness == null) target.metalness = 1; }
    if (set.alphaMap) target.alphaMap = set.alphaMap;
    if (def.emissiveFromTex && set.emissiveMap) target.emissiveMap = set.emissiveMap;
  }

  _getFallbackEnv() {
    if (this._fallbackEnv) return this._fallbackEnv;
    const gl = this.game.renderer;
    if (!gl) return null;
    try {
      const tex = new THREE.CanvasTexture(makeFallbackEnvCanvas());
      tex.mapping = THREE.EquirectangularReflectionMapping;
      tex.colorSpace = THREE.SRGBColorSpace;
      const pm = new THREE.PMREMGenerator(gl);
      this._fallbackEnv = pm.fromEquirectangular(tex).texture;
      pm.dispose(); tex.dispose();
    } catch (e) { console.warn('[materials] fallback env failed', e); this._fallbackEnv = null; }
    return this._fallbackEnv;
  }

  // ---- runtime ----------------------------------------------------------------------------------
  /** Town light level 0 (day) .. 1 (night): drives lanterns, lit windows, head/tail lights. */
  setLightLevel(v, duration = 3) {
    this._lightFrom = this.lightLevel; this._lightTo = Math.max(0, Math.min(1.5, v));
    this._lightDur = Math.max(0, duration); this._lightT = duration > 0 ? 0 : 1;
    if (duration <= 0) this.lightLevel = this._lightTo;
  }
  setGrime({ height, strength, ground } = {}) {
    if (height != null) this.grime.uGrimeHeight.value = height;
    if (strength != null) this.grime.uGrimeStrength.value = strength;
    if (ground != null) this.grime.uGrimeGround.value = ground;
  }
  onPhase(phase) { if (phase in PHASE_LIGHT) this.setLightLevel(PHASE_LIGHT[phase], 4); }

  update(dt, raw = dt) {
    this.uniforms.uTime.value += dt;
    if (this._lightT < 1) {
      this._lightT = Math.min(1, this._lightT + raw / Math.max(1e-3, this._lightDur));
      const t = this._lightT * this._lightT * (3 - 2 * this._lightT);
      this.lightLevel = this._lightFrom + (this._lightTo - this._lightFrom) * t;
    }
    const time = this.uniforms.uTime.value;
    const flick = 1 + 0.035 * Math.sin(time * 7.1) + 0.02 * Math.sin(time * 13.7 + 1.3);
    for (const m of this._lightMats) {
      const L = m.userData.light;
      m.emissiveIntensity = (L.base + L.scale * this.lightLevel) * (L.flicker ? flick : 1);
    }
    // envMap fallback: only while the scene has no environment of its own
    const env = this.game.scene?.environment ?? null;
    const has = !!env;
    if (has !== this._envState) {
      this._envState = has;
      const fb = has ? null : this._getFallbackEnv();
      for (const m of this._reflective) { if (m.envMap !== fb) { m.envMap = fb; m.needsUpdate = true; } }
    }
  }

  /** Regenerates all textures at the current quality and swaps them into existing materials. */
  rebuild(quality = this.quality) {
    this.quality = quality;
    const old = [...this._textures.values()];
    this._textures.clear();
    for (const r of this._records) {
      if (!r.def.tex) continue;
      const set = this.textureSet(r.def.tex);
      const P = {};
      this._assignTextures(P, set, r.def);
      for (const k of TEX_KEYS) if (k in P) r.mat[k] = P[k];
      r.mat.needsUpdate = true;
    }
    for (const s of old) for (const k of ['map', 'normalMap', 'ormMap', 'alphaMap', 'emissiveMap']) s[k]?.dispose();
    this.game.events.emit('materials:rebuilt', { quality });
  }

  setAnisotropy(a = this._anisotropy()) {
    for (const s of this._textures.values()) {
      for (const k of ['map', 'normalMap', 'ormMap', 'emissiveMap']) {
        if (s[k] && s[k].anisotropy !== a) { s[k].anisotropy = a; s[k].needsUpdate = true; }
      }
    }
  }

  /** Generates textures/materials ahead of time, yielding between items. Resolves when done. */
  async preload(names = Object.keys(DEFS), budgetMs = 12) {
    let t0 = performance.now();
    for (const n of names) {
      this.get(n);
      if (performance.now() - t0 > budgetMs) { await new Promise((r) => setTimeout(r, 0)); t0 = performance.now(); }
    }
  }

  stats() {
    const tex = {};
    for (const [k, s] of this._textures) tex[k] = { size: s.size, ms: Math.round(s.ms) };
    return { quality: this.quality, materials: this._materials.size, textures: tex, lightLevel: this.lightLevel };
  }

  dispose() {
    for (const s of this._textures.values()) for (const k of ['map', 'normalMap', 'ormMap', 'alphaMap', 'emissiveMap']) s[k]?.dispose();
    for (const r of this._records) r.mat.dispose();
    this._fallbackEnv?.dispose();
    this._textures.clear(); this._materials.clear(); this._records = []; this._lightMats = []; this._reflective = [];
  }
}
