// VESPERA renderer system (order 0, service 'renderer').
// Owns WebGLRenderer, scene, camera, the EffectComposer post-processing chain,
// quality presets, dynamic resolution, resize handling and the colour grade.
//
// Pipeline (HalfFloat, MSAA per quality):
//   RenderPass -> [user 'hdr' passes] -> UnrealBloomPass -> OutputPass (ACES + sRGB)
//   -> Grade ShaderPass (display-space grade, CA, vignette, grain, flash, letterbox)
//   -> [user 'post' passes] -> SMAAPass (optional)
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { GradeShader } from '../renderer/GradeShader.js';
import { PRESETS, QUALITY_LEVELS, detectQuality } from '../renderer/quality.js';
import { createTestScene } from '../renderer/testScene.js';

const STORAGE_KEY = 'vespera.renderer.quality';

// ---- grade parameters -------------------------------------------------------
const VEC_KEYS = new Set(['tint', 'lift', 'gamma', 'gain', 'shadowTint', 'highlightTint', 'vignetteColor', 'fadeColor']);
const NUM_KEYS = ['exposure', 'saturation', 'vibrance', 'contrast', 'vignette', 'vignetteSoftness', 'grain', 'chromatic',
  'bloomStrength', 'bloomRadius', 'bloomThreshold', 'letterbox', 'fade'];

export const GRADE_PRESETS = {
  // Warm, sunny, slightly creamy — the reference photo look.
  day: {
    exposure: 1.0, saturation: 1.08, vibrance: 0.15, contrast: 1.06,
    tint: [1.03, 1.0, 0.95], lift: [0.012, 0.008, 0.0], gamma: [1, 1, 1], gain: [1.02, 1.0, 0.97],
    shadowTint: [0.0, 0.004, 0.012], highlightTint: [0.02, 0.012, 0.0],
    vignette: 0.32, vignetteSoftness: 0.6, vignetteColor: [0.06, 0.03, 0.01],
    grain: 0.035, chromatic: 1.2, bloomStrength: 0.38, bloomRadius: 0.55, bloomThreshold: 0.9,
  },
  golden: {
    exposure: 1.05, saturation: 1.18, vibrance: 0.25, contrast: 1.1,
    tint: [1.06, 0.99, 0.9], lift: [0.02, 0.008, 0.0], gamma: [1.0, 0.98, 0.95], gain: [1.04, 0.99, 0.93],
    shadowTint: [0.01, 0.0, 0.02], highlightTint: [0.045, 0.02, 0.0],
    vignette: 0.42, vignetteSoftness: 0.6, vignetteColor: [0.08, 0.03, 0.0],
    grain: 0.04, chromatic: 1.4, bloomStrength: 0.55, bloomRadius: 0.65, bloomThreshold: 0.8,
  },
  night: {
    exposure: 1.15, saturation: 0.9, vibrance: 0.1, contrast: 1.12,
    tint: [0.9, 0.95, 1.12], lift: [0.008, 0.01, 0.03], gamma: [0.98, 1.0, 1.04], gain: [0.95, 0.98, 1.06],
    shadowTint: [0.004, 0.0, 0.03], highlightTint: [0.035, 0.018, 0.0],
    vignette: 0.55, vignetteSoftness: 0.55, vignetteColor: [0.0, 0.0, 0.03],
    grain: 0.05, chromatic: 1.8, bloomStrength: 0.75, bloomRadius: 0.7, bloomThreshold: 0.6,
  },
  dawn: {
    exposure: 1.0, saturation: 1.02, vibrance: 0.2, contrast: 1.04,
    tint: [1.02, 0.98, 1.02], lift: [0.015, 0.01, 0.02], gamma: [1, 1, 1], gain: [1.03, 0.99, 0.98],
    shadowTint: [0.008, 0.0, 0.02], highlightTint: [0.03, 0.015, 0.01],
    vignette: 0.35, vignetteSoftness: 0.6, vignetteColor: [0.04, 0.02, 0.03],
    grain: 0.035, chromatic: 1.2, bloomStrength: 0.5, bloomRadius: 0.6, bloomThreshold: 0.8,
  },
};
GRADE_PRESETS.dusk = GRADE_PRESETS.golden;

const _c = new THREE.Color();
function toVec3(v, fallback) {
  if (v == null) return fallback;
  if (Array.isArray(v)) return [Number(v[0]) || 0, Number(v[1]) || 0, Number(v[2]) || 0];
  if (typeof v === 'number' && !Number.isFinite(v)) return fallback;
  if (typeof v === 'object' && 'x' in v) return [v.x, v.y, v.z];
  if (typeof v === 'object' && 'r' in v) return [v.r, v.g, v.b];
  try { _c.set(v); return [_c.r, _c.g, _c.b]; } catch { return fallback; }
}
function cloneGrade(g) {
  const o = {};
  for (const k in g) o[k] = Array.isArray(g[k]) ? g[k].slice() : g[k];
  return o;
}

// ---- system -----------------------------------------------------------------
let game = null;
let gl = null;
let composer = null;
let passes = {};
let service = null;
let testScene = null;
let offs = [];
let resizeObserver = null;
const shadowLights = new Set();

const state = {
  quality: 'medium',
  qualityMode: 'auto', // 'auto' or the explicit level
  preset: PRESETS.medium,
  renderScale: 1,
  width: 1, height: 1, pixelRatio: 1,
  gpu: '',
  contextLost: false,
  grade: cloneGrade(GRADE_PRESETS.day),
  gradeFrom: null, gradeTo: null, gradeT: 1, gradeDur: 0,
  flash: 0, flashDecay: 3, flashColor: [1, 0.1, 0.05],
  shake: 0,
  // stats
  fps: 60, frameMs: 16.7, frames: 0, acc: 0,
  adaptAcc: 0, adaptFrames: 0, adaptCooldown: 4, lowStreak: 0,
};

const options = {
  smaa: false,
  dynamicResolution: true,
  autoPhaseGrade: true,
  damageFlash: true,
  bloom: null, // null = follow preset
};

function getSize() {
  const el = game.container;
  const w = (el && el.clientWidth) || window.innerWidth || 1280;
  const h = (el && el.clientHeight) || window.innerHeight || 720;
  return [Math.max(1, w), Math.max(1, h)];
}

function applySize() {
  if (!gl) return;
  const [w, h] = getSize();
  const dpr = Math.min(window.devicePixelRatio || 1, state.preset.pixelRatioCap);
  const pr = Math.max(0.5, dpr * state.renderScale);
  state.width = w; state.height = h; state.pixelRatio = pr;
  gl.setPixelRatio(pr);
  gl.setSize(w, h, true);
  composer.setPixelRatio(pr);
  composer.setSize(w, h);
  const cam = game.camera;
  if (cam && cam.isPerspectiveCamera) { cam.aspect = w / h; cam.updateProjectionMatrix(); }
  passes.grade.uniforms.uResolution.value.set(w * pr, h * pr);
  game.events.emit('renderer:resize', { width: w, height: h, pixelRatio: pr });
}

function configureLight(light, opts = {}) {
  if (!light || !light.shadow) return;
  const p = state.preset;
  light.castShadow = p.shadows && opts.castShadow !== false;
  const size = Math.min(opts.maxMapSize || 8192, light.isDirectionalLight ? p.shadowMapSize : Math.max(512, p.shadowMapSize / 4));
  if (light.shadow.mapSize.x !== size) {
    light.shadow.mapSize.set(size, size);
    if (light.shadow.map) { light.shadow.map.dispose(); light.shadow.map = null; }
  }
  light.shadow.radius = opts.radius ?? p.shadowRadius;
  if (opts.extent && light.shadow.camera.isOrthographicCamera) {
    const c = light.shadow.camera;
    c.left = c.bottom = -opts.extent; c.right = c.top = opts.extent;
    if (opts.near != null) c.near = opts.near;
    if (opts.far != null) c.far = opts.far;
    c.updateProjectionMatrix();
  }
  if (opts.bias != null) light.shadow.bias = opts.bias;
  if (opts.normalBias != null) light.shadow.normalBias = opts.normalBias;
}

function setMsaa(samples) {
  for (const rt of [composer.renderTarget1, composer.renderTarget2]) {
    if (rt.samples !== samples) { rt.samples = samples; rt.dispose(); }
  }
}

function applyQuality(level, { persist = true, silent = false } = {}) {
  if (!PRESETS[level]) level = 'medium';
  state.quality = level;
  state.preset = PRESETS[level];
  const p = state.preset;
  gl.shadowMap.enabled = p.shadows;
  gl.shadowMap.needsUpdate = true;
  setMsaa(p.msaa);
  passes.bloom.enabled = options.bloom == null ? p.bloom : !!options.bloom;
  passes.smaa.enabled = !!options.smaa && level === 'high';
  state.renderScale = 1;
  for (const l of shadowLights) configureLight(l, l.userData._rendererShadowOpts);
  // Recompile materials when shadow state changes.
  game.scene?.traverse((o) => {
    const m = o.material;
    if (!m) return;
    (Array.isArray(m) ? m : [m]).forEach((mm) => { mm.needsUpdate = true; });
  });
  applySize();
  updatePassChain();
  if (persist) { try { localStorage.setItem(STORAGE_KEY, state.qualityMode); } catch { /* ignore */ } }
  if (!silent) game.events.emit('renderer:quality', { quality: level, mode: state.qualityMode, preset: { ...p } });
}

// Make sure exactly the last enabled pass renders to screen.
function updatePassChain() {
  const list = composer.passes;
  let lastIdx = -1;
  for (let i = 0; i < list.length; i++) if (list[i].enabled) lastIdx = i;
  list.forEach((p, i) => { p.renderToScreen = i === lastIdx; });
}

function applyGradeUniforms() {
  const g = state.grade;
  const u = passes.grade.uniforms;
  const p = state.preset;
  gl.toneMappingExposure = g.exposure;
  u.uSaturation.value = g.saturation;
  u.uVibrance.value = g.vibrance;
  u.uContrast.value = g.contrast;
  u.uTint.value.fromArray(g.tint);
  u.uLift.value.fromArray(g.lift);
  u.uGamma.value.fromArray(g.gamma);
  u.uGain.value.fromArray(g.gain);
  u.uShadowTint.value.fromArray(g.shadowTint);
  u.uHighlightTint.value.fromArray(g.highlightTint);
  u.uVignette.value = g.vignette;
  u.uVignetteSoftness.value = g.vignetteSoftness;
  u.uVignetteColor.value.fromArray(g.vignetteColor);
  u.uGrain.value = p.grain ? g.grain : 0;
  u.uChromatic.value = p.chromatic ? g.chromatic : 0;
  u.uLetterbox.value = g.letterbox || 0;
  u.uFade.value = g.fade || 0;
  u.uFadeColor.value.fromArray(g.fadeColor || [0, 0, 0]);
  u.uFlash.value = state.flash;
  u.uFlashColor.value.fromArray(state.flashColor);
  const b = passes.bloom;
  b.strength = g.bloomStrength; b.radius = g.bloomRadius; b.threshold = g.bloomThreshold;
}

function normalizeGrade(params, base) {
  const out = cloneGrade(base);
  for (const k in params) {
    const v = params[k];
    if (v === undefined) continue;
    if (VEC_KEYS.has(k)) out[k] = toVec3(v, out[k]);
    else if (NUM_KEYS.includes(k) && Number.isFinite(Number(v))) out[k] = Number(v);
  }
  return out;
}

function setGrade(params = {}, duration = 0) {
  const target = normalizeGrade(params, state.gradeTo && state.gradeT < 1 ? state.gradeTo : state.grade);
  if (!(duration > 0)) {
    state.grade = target; state.gradeTo = null; state.gradeT = 1;
  } else {
    state.gradeFrom = cloneGrade(state.grade);
    state.gradeTo = target;
    state.gradeT = 0;
    state.gradeDur = duration;
  }
}

function tweenGrade(raw) {
  if (!state.gradeTo || state.gradeT >= 1) return;
  state.gradeT = Math.min(1, state.gradeT + raw / Math.max(state.gradeDur, 1e-3));
  const t = state.gradeT * state.gradeT * (3 - 2 * state.gradeT);
  const a = state.gradeFrom, b = state.gradeTo, g = state.grade;
  for (const k in b) {
    if (Array.isArray(b[k])) { const av = a[k] || b[k]; g[k] = [0, 1, 2].map((i) => av[i] + (b[k][i] - av[i]) * t); }
    else if (typeof b[k] === 'number') { const av = a[k] ?? b[k]; g[k] = av + (b[k] - av) * t; }
  }
  if (state.gradeT >= 1) state.gradeTo = null;
}

function adaptResolution(raw) {
  if (!options.dynamicResolution || document.hidden) return;
  state.adaptAcc += raw; state.adaptFrames++;
  if (state.adaptCooldown > 0) { state.adaptCooldown -= raw; if (state.adaptCooldown > 0) { state.adaptAcc = 0; state.adaptFrames = 0; } return; }
  if (state.adaptAcc < 2) return;
  const fps = state.adaptFrames / state.adaptAcc;
  state.adaptAcc = 0; state.adaptFrames = 0;
  const min = state.preset.minRenderScale;
  let next = state.renderScale;
  if (fps < 45) next = Math.max(min, state.renderScale - 0.1);
  else if (fps > 57 && state.renderScale < 1) next = Math.min(1, state.renderScale + 0.05);
  // Auto mode: if we're already at the minimum scale and still slow, step down a level.
  if (state.qualityMode === 'auto' && fps < 28 && state.renderScale <= min + 1e-3) {
    state.lowStreak++;
    const idx = QUALITY_LEVELS.indexOf(state.quality);
    if (state.lowStreak >= 2 && idx > 0) {
      state.lowStreak = 0; state.adaptCooldown = 4;
      applyQuality(QUALITY_LEVELS[idx - 1], { persist: false });
      return;
    }
  } else state.lowStreak = 0;
  if (Math.abs(next - state.renderScale) > 1e-3) { state.renderScale = next; applySize(); }
}

function render(raw = 0) {
  if (!gl || state.contextLost) return;
  const cam = game.camera;
  if (!cam || !game.scene) return;
  passes.renderPass.camera = cam;
  passes.grade.uniforms.uTime.value = game.realTime;
  gl.info.reset();
  game.events.emit('renderer:beforeRender', { raw });
  composer.render(raw);
  game.events.emit('renderer:afterRender', { raw });
}

function onFrame({ raw } = { raw: 0 }) {
  raw = raw || 0;
  // stats
  state.frames++; state.acc += raw;
  if (state.acc >= 0.5) {
    state.fps = state.frames / state.acc;
    state.frameMs = (state.acc / state.frames) * 1000;
    state.frames = 0; state.acc = 0;
  }
  tweenGrade(raw);
  if (state.flash > 0) state.flash = Math.max(0, state.flash - raw * state.flashDecay * Math.max(state.flash, 0.15));
  applyGradeUniforms();
  if (testScene) {
    testScene.update(game.realTime);
    if (!game.get('cameraRig')) {
      const t = game.realTime * 0.15;
      game.camera.position.set(Math.cos(t) * 9, 4.5, Math.sin(t) * 9);
      game.camera.lookAt(0, 1.4, 0);
    }
  }
  adaptResolution(raw);
  render(raw);
}

function removeTestScene() {
  if (!testScene) return;
  testScene.dispose();
  shadowLights.delete(testScene.sun);
  testScene = null;
}

export default {
  name: 'renderer',
  order: 0,

  init(g) {
    game = g;
    gl = new THREE.WebGLRenderer({
      antialias: false, // AA is done by MSAA on the composer targets (+ optional SMAA)
      powerPreference: 'high-performance',
      stencil: false,
      alpha: false,
      preserveDrawingBuffer: false,
    });
    gl.outputColorSpace = THREE.SRGBColorSpace;
    gl.toneMapping = THREE.ACESFilmicToneMapping;
    gl.toneMappingExposure = 1.0;
    gl.shadowMap.enabled = true;
    // three r187 removed PCFSoftShadowMap; PCFShadowMap is now the soft (Vogel-disk, radius-aware) filter.
    gl.shadowMap.type = THREE.PCFShadowMap;
    gl.info.autoReset = false;
    gl.setClearColor('#0b0a0f', 1);
    const canvas = gl.domElement;
    canvas.id = 'vespera-canvas';
    canvas.tabIndex = 0;
    (game.container || document.body).appendChild(canvas);

    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); state.contextLost = true; console.warn('[renderer] WebGL context lost'); });
    canvas.addEventListener('webglcontextrestored', () => { state.contextLost = false; applyQuality(state.quality, { persist: false }); });

    const scene = new THREE.Scene();
    scene.name = 'VesperaScene';
    scene.background = new THREE.Color('#d9c2a0');
    const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 1500);
    camera.position.set(0, 6, 14);
    camera.lookAt(0, 1, 0);
    scene.add(camera); // so camera-attached objects (e.g. lights, particles) render
    game.scene = scene; game.camera = camera; game.renderer = gl;

    // Composer with our own HDR target (half float + MSAA).
    const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 0 });
    composer = new EffectComposer(gl, rt);
    passes.renderPass = new RenderPass(scene, camera);
    passes.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.4, 0.55, 0.9);
    passes.output = new OutputPass();
    passes.grade = new ShaderPass(GradeShader);
    passes.grade.material.name = 'VesperaGrade';
    passes.smaa = new SMAAPass();
    passes.smaa.enabled = false;
    for (const p of [passes.renderPass, passes.bloom, passes.output, passes.grade, passes.smaa]) composer.addPass(p);

    // Quality: saved choice > auto-detect.
    let saved = null;
    try { saved = localStorage.getItem(STORAGE_KEY); } catch { /* ignore */ }
    const det = detectQuality(gl.getContext());
    state.gpu = det.gpu;
    state.qualityMode = saved && (saved === 'auto' || PRESETS[saved]) ? saved : 'auto';
    const initial = state.qualityMode === 'auto' ? det.quality : state.qualityMode;

    service = {
      get gl() { return gl; },
      get three() { return gl; },
      get scene() { return game.scene; },
      get camera() { return game.camera; },
      get composer() { return composer; },
      get passes() { return passes; },
      get domElement() { return gl.domElement; },
      get quality() { return state.quality; },
      get qualityMode() { return state.qualityMode; },
      get preset() { return { ...state.preset }; },
      get levels() { return QUALITY_LEVELS.slice(); },
      get size() { return { width: state.width, height: state.height, pixelRatio: state.pixelRatio, renderScale: state.renderScale }; },
      get gpu() { return state.gpu; },
      get stats() {
        const r = gl.info.render, m = gl.info.memory;
        return {
          fps: Math.round(state.fps * 10) / 10, frameMs: Math.round(state.frameMs * 100) / 100,
          drawCalls: r.calls, triangles: r.triangles, geometries: m.geometries, textures: m.textures,
          programs: gl.info.programs?.length ?? 0, pixelRatio: state.pixelRatio, renderScale: state.renderScale, quality: state.quality,
        };
      },
      gradePresets: GRADE_PRESETS,
      options,

      /** 'low' | 'medium' | 'high' | 'auto' */
      setQuality(level) {
        if (level === 'auto') { state.qualityMode = 'auto'; applyQuality(detectQuality(gl.getContext()).quality); return state.quality; }
        if (!PRESETS[level]) { console.warn('[renderer] unknown quality', level); return state.quality; }
        state.qualityMode = level;
        applyQuality(level);
        return state.quality;
      },
      /** Toggle an option: smaa, dynamicResolution, autoPhaseGrade, damageFlash, bloom (true/false/null=preset). */
      setOption(key, value) {
        if (!(key in options)) return;
        options[key] = value;
        if (key === 'smaa' || key === 'bloom') applyQuality(state.quality, { persist: false, silent: true });
        if (key === 'dynamicResolution' && !value && state.renderScale !== 1) { state.renderScale = 1; applySize(); }
      },
      /** Set grade params (partial). duration>0 tweens (seconds, real time). */
      setGrade,
      getGrade() { return cloneGrade(state.gradeTo && state.gradeT < 1 ? state.gradeTo : state.grade); },
      applyGradePreset(name, duration = 3) {
        const p = GRADE_PRESETS[name];
        if (p) setGrade(p, duration);
      },
      /** Brief full-screen colour flash, edge-weighted (damage, pickups, lightning). */
      flash(color = '#ff2a10', strength = 0.45, duration = 0.4) {
        state.flashColor = toVec3(color, [1, 0.1, 0.05]);
        state.flash = Math.min(1, Math.max(state.flash, strength));
        state.flashDecay = 1 / Math.max(0.05, duration) * 1.6;
      },
      /** Cinematic letterbox bars 0..1 (tweens). */
      setLetterbox(amount, duration = 0.6) { setGrade({ letterbox: amount }, duration); },
      /** Fade to colour 0..1 (tweens). */
      fade(amount, color = '#000000', duration = 0.6) { setGrade({ fade: amount, fadeColor: color }, duration); },

      /** Insert a pass. stage 'hdr' = before bloom (linear HDR), 'post' = after grade (display space). */
      addPass(pass, stage = 'hdr') {
        const list = composer.passes;
        const anchor = stage === 'post' ? passes.smaa : passes.bloom;
        const idx = list.indexOf(anchor);
        composer.insertPass(pass, idx < 0 ? list.length : idx);
        pass.setSize?.(state.width * state.pixelRatio, state.height * state.pixelRatio);
        updatePassChain();
        return pass;
      },
      removePass(pass) { composer.removePass(pass); updatePassChain(); },

      /** Apply quality-appropriate shadow settings to a light and keep it in sync on quality change. */
      registerShadowLight(light, opts = {}) {
        if (!light) return light;
        light.userData._rendererShadowOpts = opts;
        shadowLights.add(light);
        configureLight(light, opts);
        return light;
      },
      unregisterShadowLight(light) { shadowLights.delete(light); },
      get shadowMapSize() { return state.preset.shadowMapSize; },

      /** Recommended anisotropy for textures at the current quality. */
      get anisotropy() { return Math.min(state.preset.maxAnisotropy, gl.capabilities.getMaxAnisotropy()); },

      resize: applySize,
      render: () => render(0),
      /** Render a frame and return a PNG/JPEG data URL (photo mode). */
      screenshot(type = 'image/png', q = 0.92) {
        render(0);
        try { return gl.domElement.toDataURL(type, q); } catch (e) { console.warn('[renderer] screenshot failed', e); return null; }
      },
      /** Pre-compile shaders for everything in the scene (avoid hitches). */
      compile() { try { gl.compile(game.scene, game.camera); } catch { /* ignore */ } },
    };
    game.provide('renderer', service);

    applyQuality(initial, { persist: false, silent: true });
    applyGradeUniforms();

    const onResize = () => applySize();
    window.addEventListener('resize', onResize);
    offs.push(() => window.removeEventListener('resize', onResize));
    if (typeof ResizeObserver !== 'undefined' && game.container) {
      resizeObserver = new ResizeObserver(onResize);
      resizeObserver.observe(game.container);
    }
    const onVis = () => { state.adaptCooldown = 2; };
    document.addEventListener('visibilitychange', onVis);
    offs.push(() => document.removeEventListener('visibilitychange', onVis));

    offs.push(game.events.on('frame', onFrame));
    offs.push(game.events.on('ready', () => {
      if (!game.get('world')) {
        testScene = createTestScene(gl);
        game.scene.add(testScene.group);
        service.registerShadowLight(testScene.sun, { extent: 25 });
      }
      game.events.emit('renderer:quality', { quality: state.quality, mode: state.qualityMode, preset: { ...state.preset } });
    }));
    offs.push(game.events.on('service:world', removeTestScene));
    offs.push(game.events.on('time:phase', ({ phase } = {}) => {
      if (options.autoPhaseGrade && GRADE_PRESETS[phase]) service.applyGradePreset(phase, phase === 'night' ? 6 : 8);
    }));
    offs.push(game.events.on('player:damaged', ({ amount = 10 } = {}) => {
      if (options.damageFlash) service.flash('#c81808', Math.min(0.55, 0.12 + amount / 80), 0.5);
    }));
    offs.push(game.events.on('renderer:flash', (p = {}) => service.flash(p.color, p.strength, p.duration)));
    offs.push(game.events.on('renderer:grade', (p = {}) => {
      if (p.preset) service.applyGradePreset(p.preset, p.duration ?? 3);
      else setGrade(p.grade || p, p.duration || 0);
    }));
  },

  update() { /* rendering happens on the 'frame' event, after all systems updated */ },

  dispose() {
    offs.forEach((f) => f()); offs = [];
    resizeObserver?.disconnect();
    removeTestScene();
    composer?.dispose?.();
    for (const p of Object.values(passes)) p.dispose?.();
    gl?.dispose();
    gl?.domElement.remove();
    gl = null; composer = null; passes = {};
  },
};
