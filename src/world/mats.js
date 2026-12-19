// Material resolution for world batches: materials-service names, 'name:#hex' variants, and world-owned materials.
import * as THREE from 'three';
import { createGrassTexture, createHedgeTexture, createWaterNormal, createStreakTexture } from './textures.js';

const FALLBACK_COLORS = {
  cobblestone: '#a39d94', cobble_border: '#8d8a85', asphalt: '#5a5a5c', soil: '#7a6248', road_marking: '#e9e4d6',
  plaster: '#f6f2ea', plaster_cream: '#efe3c8', plaster_ochre: '#e2bb7c', plaster_salmon: '#eaa58c', plaster_yellow: '#f2dc8e',
  plaster_green: '#c6d8ae', plaster_pink: '#eec3b6', plaster_blue: '#bcd0d8', plaster_white: '#f7f4ee', stone_trim: '#d8cfbf',
  roof_tiles: '#b5603c', window: '#3a4a58', window_lit: '#6a5a40', shutter_green: '#6e8f66', shutter_brown: '#8a6644', shutter_blue: '#6a8aa4',
  shutter_cream: '#ece2c8', door_wood: '#6a4426', door_green: '#3f5a3a', door_blue: '#34506a', wood: '#9a7650', wood_dark: '#5a3e28',
  metal: '#c8ccd0', metal_dark: '#2a2a2c', bollard: '#6a4a30', metal_green: '#3c5a44', chrome: '#e8eaec', brass: '#d6a84e',
  planter: '#2e2f31', terracotta: '#c46a42', bark: '#5a4a3a', olive_leaves: '#7d8a5a', awning_red: '#b0302a', awning_green: '#3f6a44',
  awning_blue: '#355a8a', awning_ochre: '#d09a40', cloth_white: '#f2efe8', cloth_beige: '#cdb894', cloth_denim: '#4d6a8e', cloth_red: '#a8362d',
  cloth_green: '#55704a', cloth_grey: '#8a8a8c', scooter_paint: '#efe8d6', scooter_stripe: '#131315', car_paint: '#b8bcc0', tire: '#1a1a1a',
  leather: '#1e2638', plastic_black: '#1a1b1d', headlight: '#fff6e0', taillight: '#7a0e0a', lantern_glass: '#ffe0a8', sunshard: '#ffd36a',
};

const PAINT = {
  flower_red: '#d0302a', flower_pink: '#e87aa8', flower_white: '#f4f0e6', produce_red: '#b8201c', produce_orange: '#e8841c',
  produce_yellow: '#f0d23a', produce_green: '#6aa834', produce_purple: '#5a2a5c',
};

export class WorldMaterials {
  constructor(game) {
    this.game = game;
    this.M = game.get('materials');
    this.cache = new Map();
    this.owned = [];
    this.uniforms = { time: { value: 0 }, wind: { value: new THREE.Vector2(0.2, 0.1) } };
    this.textures = {};
    this.atlas = null;
    this.TILES = { grass: 4, grass_far: 40, gravel: 1.5, riverbed: 3, quay: 1.5, water: 3.5, hedge: 1.6, foliage: 1.2, foliage_dark: 1.5, hills: 1 };
  }
  /** Tinted shared materials: many colour variants collapse into one material + vertex colours. */
  tint(key) {
    const [name, hex] = key.split(':');
    const defColor = (n, d = '#ffffff') => this.M?.defs?.[n]?.params?.color ?? FALLBACK_COLORS[n] ?? d;
    const col = (h) => { const c = new THREE.Color(h); return [c.r, c.g, c.b]; };
    if (/^plaster(_[a-z]+)?$/.test(name)) return { key: 'plaster|vc', tileKey: 'plaster', color: col(defColor(name)) };
    if (/^shutter_/.test(name)) return { key: 'shutter|vc', tileKey: 'shutter_green', color: col(defColor(name)) };
    if (name === 'roof_tiles') return { key: 'roof_tiles|vc', tileKey: 'roof_tiles', color: col(hex || '#ffffff') };
    if (name === 'stone_trim') return { key: 'stone_trim|vc', tileKey: 'stone_trim', color: col(hex || '#ffffff') };
    if (name === 'quay') return { key: 'stone_trim|vc', tileKey: 'quay', color: col('#c9bc9f') };
    if (name === 'fountain_stone') return { key: 'stone_trim|vc', tileKey: 'stone_trim', color: col('#efe7d6') };
    if (name === 'marble') return { key: 'stone_trim|vc', tileKey: 'stone_trim', color: col('#f4f1ea') };
    if (name === 'car_paint') return { key: 'car_paint|vc', tileKey: 'car_paint', color: col(hex || '#b8bcc0') };
    if (name === 'scooter_paint') return { key: 'scooter_paint|vc', tileKey: 'scooter_paint', color: col(hex || '#efe8d6') };
    if (/^cloth_/.test(name)) return { key: 'cloth|vc', tileKey: 'cloth', color: col(defColor(name)) };
    if (/^(flower|produce)_/.test(name)) return { key: 'paint|vc', tileKey: 'paint', color: col(PAINT[name] || '#ffffff') };
    return null;
  }
  tile(key) {
    if (this.TILES[key] != null) return this.TILES[key];
    const base = key.split(':')[0];
    return this.M?.meters?.(base) ?? 1;
  }
  _fallback(name, color, vc = false) {
    const c = color || FALLBACK_COLORS[name] || '#b0a898';
    const m = new THREE.MeshStandardMaterial({ color: c, roughness: 0.85, vertexColors: vc });
    if (name === 'window_lit' || name === 'lantern_glass') { m.emissive.set('#ffb35a'); m.emissiveIntensity = 0.4; }
    if (name === 'olive_leaves') { m.side = THREE.DoubleSide; }
    this.owned.push(m);
    return m;
  }
  _std(params) { const m = new THREE.MeshStandardMaterial(params); this.owned.push(m); return m; }
  _svc(name, overrides) {
    if (this.M && this.M.has?.(name)) return overrides ? this.M.variant(name, overrides) : this.M.get(name);
    return this._fallback(name, overrides?.color, !!overrides?.vertexColors);
  }
  get(key) {
    let m = this.cache.get(key);
    if (m) return m;
    m = this._make(key);
    this.cache.set(key, m);
    return m;
  }
  _tex(name, fn) { if (!this.textures[name]) this.textures[name] = fn(); return this.textures[name]; }
  _make(key) {
    const anis = this.game.get('renderer')?.anisotropy ?? 4;
    switch (key) {
      case 'grass': case 'grass_far': {
        if (this.cache.has('grass')) return this.cache.get('grass');
        const t = this._tex('grass', createGrassTexture); t.anisotropy = anis;
        const m = this._std({ map: t, color: '#e8f0d8', roughness: 1 });
        this.cache.set('grass', m); return m;
      }
      case 'hills': return this._std({ color: '#7c8a55', roughness: 1, flatShading: true });
      case 'cobblestone': return this._svc('cobblestone', { color: '#f6ecdc' });
      case 'gravel': return this._svc('soil', { color: '#e6d6b4' });
      case 'riverbed': return this._svc('soil', { color: '#3e4636' });
      case 'quay': return this._svc('stone_trim', { color: '#c9bc9f' });
      case 'fountain_stone': return this._svc('stone_trim', { color: '#efe7d6' });
      case 'marble': return this._svc('stone_trim', { color: '#f4f1ea' });
      case 'copper': return this._svc('metal_green', { color: '#9fd0b8' });
      case 'sun_gold': return this._svc('sunshard');
      case 'bulb': return this._svc('lantern_glass');
      case 'dark': return this._std({ color: '#121014', roughness: 0.95 });
      case 'car_glass': return this._std({ color: '#1a2228', roughness: 0.05, metalness: 0.4, envMapIntensity: 1.6 });
      case 'water': {
        const n = this._tex('waterN', createWaterNormal);
        const m = this._std({ color: '#2c5658', roughness: 0.05, metalness: 0.15, normalMap: n, normalScale: new THREE.Vector2(0.22, 0.22), envMapIntensity: 1.4 });
        m.userData.noWet = true;
        this.water = m; return m;
      }
      case 'jet': {
        const t = this._tex('streak', createStreakTexture);
        const m = this._std({ color: '#e6f4f8', roughness: 0.1, metalness: 0, transparent: true, opacity: 0.6, alphaMap: t, depthWrite: false, side: THREE.DoubleSide, emissive: '#4a7080', emissiveIntensity: 0.25 });
        m.userData.noWet = true;
        this.jet = m; return m;
      }
      case 'hedge': case 'foliage': case 'foliage_dark': {
        const t = this._tex('hedge', createHedgeTexture);
        const color = key === 'hedge' ? '#d8e8c8' : key === 'foliage' ? '#b4cc8c' : '#7a9070';
        return this._std({ map: t, color, roughness: 1 });
      }
      case 'leaves_olive': return this._leaves(null);
      case 'leaves_park': return this._leaves('#a6cc72');
      case 'paint|vc': return this._std({ color: '#ffffff', roughness: 0.55, vertexColors: true });
      case 'plaster|vc': return this._svc('plaster', { color: '#ffffff', vertexColors: true });
      case 'shutter|vc': return this._svc('shutter_green', { color: '#ffffff', vertexColors: true });
      case 'roof_tiles|vc': return this._svc('roof_tiles', { color: '#ffffff', vertexColors: true });
      case 'stone_trim|vc': return this._svc('stone_trim', { color: '#ffffff', vertexColors: true });
      case 'car_paint|vc': return this._svc('car_paint', { color: '#ffffff', vertexColors: true });
      case 'scooter_paint|vc': return this._svc('scooter_paint', { color: '#ffffff', vertexColors: true });
      case 'cloth|vc': return this._svc('cloth', { color: '#ffffff', vertexColors: true });
      case 'signs': case 'rose': {
        const tex = this.atlas.texture; tex.anisotropy = anis;
        const m = this._std({ map: tex, roughness: key === 'rose' ? 0.2 : 0.55, emissive: '#ffffff', emissiveMap: tex, emissiveIntensity: key === 'rose' ? 0.35 : 0 });
        m.userData.noWet = key === 'rose';
        if (key === 'signs') this.signMat = m; else this.roseMat = m;
        return m;
      }
      default: break;
    }
    const [name, color] = key.split(':');
    return this._svc(name, color ? { color } : null);
  }
  _leaves(color) {
    let m;
    if (this.M?.create && this.M.has?.('olive_leaves')) m = this.M.create('olive_leaves', color ? { color } : {});
    else { m = this._fallback('olive_leaves', color); }
    if (!this.owned.includes(m)) this.owned.push(m);
    const U = this.uniforms;
    const prev = m.onBeforeCompile, prevKey = m.customProgramCacheKey?.bind(m);
    m.onBeforeCompile = (shader, r) => {
      prev?.call(m, shader, r);
      shader.uniforms.uWindT = U.time; shader.uniforms.uWindV = U.wind;
      shader.vertexShader = 'uniform float uWindT;\nuniform vec2 uWindV;\n' + shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        {
          float hh = clamp(position.y - 1.8, 0.0, 6.0);
          float ph = position.x * 0.31 + position.z * 0.23;
          float sw = sin(uWindT * 1.6 + ph) * 0.6 + sin(uWindT * 3.3 + ph * 1.9) * 0.3;
          transformed.xz += (uWindV * (0.55 + 0.45 * sw) + vec2(sw, cos(uWindT * 1.2 + ph) * 0.6) * 0.05) * hh * 0.045;
          transformed.y += sin(uWindT * 2.1 + ph * 2.0) * 0.015 * hh;
        }`);
    };
    m.customProgramCacheKey = () => 'vesperaLeaves|' + (prevKey ? prevKey() : '');
    m.needsUpdate = true;
    return m;
  }
  dispose() {
    for (const m of this.owned) m.dispose();
    for (const t of Object.values(this.textures)) t.dispose();
    this.atlas?.texture.dispose();
    this.cache.clear(); this.owned = [];
  }
}
