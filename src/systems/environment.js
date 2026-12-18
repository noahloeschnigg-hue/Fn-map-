// VESPERA environment system (order 15, service 'environment').
// Sky dome, sun/moon key light with player-following shadows, hemisphere + ambient fill, fog synced
// with the sky horizon, PMREM image-based lighting captured from the sky, day–night cycle with phase
// events, per-time colour grade, weather (clear / rain / mist / storm) with wind, and a pooled lantern
// light system with instanced glow for far lanterns.
import * as THREE from 'three';
import { createSky } from '../environment/sky.js';
import { createSample, samplePalette, phaseAt, sunDirection, moonDirection, gradeWeights, PHASES } from '../environment/palette.js';
import { LanternManager } from '../environment/lanterns.js';
import { Weather } from '../environment/weather.js';

const QUALITY = {
  low: { shadowExtent: 26, lights: 4, octaves: 3, envSize: 256, envInterval: 6 },
  medium: { shadowExtent: 38, lights: 8, octaves: 4, envSize: 256, envInterval: 3 },
  high: { shadowExtent: 52, lights: 12, octaves: 5, envSize: 256, envInterval: 1.5 },
};

const WEATHER = {
  //            rain  mist  cloud  wind  dark
  clear: { rain: 0, mist: 0, cloud: 0.32, wind: 0.25, dark: 0 },
  cloudy: { rain: 0, mist: 0.1, cloud: 0.75, wind: 0.4, dark: 0.25 },
  rain: { rain: 0.65, mist: 0.25, cloud: 0.95, wind: 0.45, dark: 0.55 },
  storm: { rain: 1.0, mist: 0.35, cloud: 1.0, wind: 0.9, dark: 0.8 },
  mist: { rain: 0, mist: 1.0, cloud: 0.55, wind: 0.08, dark: 0.2 },
  windy: { rain: 0, mist: 0, cloud: 0.45, wind: 1.0, dark: 0.05 },
};
const WEATHER_NAMES_DE = { clear: 'Klar', cloudy: 'Bewölkt', rain: 'Regen', storm: 'Gewitter', mist: 'Nebel', windy: 'Windig' };
const PHASE_NAMES_DE = { day: 'Tag', golden: 'Goldene Stunde', night: 'Nacht', dawn: 'Morgengrauen' };

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const wrap24 = (h) => ((h % 24) + 24) % 24;

let game = null;
let service = null;
let offs = [];
let sky = null, sun = null, hemi = null, ambient = null, lanterns = null, weather = null;
let pmrem = null, envRT = null;
const pal = createSample();
const tmpV = new THREE.Vector3();
const tmpV2 = new THREE.Vector3();
const focus = new THREE.Vector3();
const tmpC = new THREE.Color();
const axR = new THREE.Vector3();
const axU = new THREE.Vector3();
const axS = new THREE.Vector3();

const S = {
  hours: 10.0,
  day: 1,
  phase: 'day',
  dayLength: 720,     // real seconds for 24 h at timeScale 1
  timeScale: 1,
  frozen: false,
  transition: null,   // {from, to, dur, t}
  sunDir: new THREE.Vector3(0, 1, 0),
  moonDir: new THREE.Vector3(0, -1, 0),
  keyDir: new THREE.Vector3(0, 1, 0),
  daylight: 1,
  nightFactor: 0,
  quality: 'medium',
  q: QUALITY.medium,
  // weather
  weather: 'clear',
  autoWeather: true,
  weatherTimer: 0,
  wCur: { ...WEATHER.clear },
  wTarget: { ...WEATHER.clear },
  wRate: 1 / 20,
  wetness: 0,
  appliedWet: 0,
  wetTimer: 0,
  lightning: 0,
  lightningTimer: 6,
  windAngle: 0.6,
  // timers
  envTimer: 0,
  envHours: -99,
  envWeather: -1,
  gradeTimer: 0,
  lastHourInt: -1,
  cloudOffset: new THREE.Vector2(),
  visT: 0,
  rainT: 0,
  shadowsOn: true,
  gradeDriven: true,
};

const wind = { x: 0.8, z: 0.6, strength: 0.25, gust: 0, direction: { x: 0.8, z: 0.6 }, angle: 0.6 };

// ---------------------------------------------------------------- helpers
function getQuality() { return game.get('renderer')?.quality || 'medium'; }

function emitPhase(prev) {
  game.events.emit('time:phase', { phase: S.phase, prev, day: S.day, hours: S.hours, label: PHASE_NAMES_DE[S.phase] });
}

function writeState() {
  const t = game.state.time || (game.state.time = {});
  t.hours = Math.round(S.hours * 1000) / 1000; t.day = S.day; t.phase = S.phase;
  const w = game.state.weather || (game.state.weather = {});
  w.type = S.weather; w.wetness = Math.round(S.wetness * 100) / 100;
}

function updatePhase(silent = false) {
  const p = phaseAt(S.hours);
  if (p !== S.phase) {
    const prev = S.phase;
    S.phase = p;
    if (p === 'dawn' && !silent) {
      S.day++;
      game.events.emit('time:day', { day: S.day });
    }
    writeState();
    if (!silent) emitPhase(prev);
    return true;
  }
  return false;
}

function advanceClock(dt) {
  if (S.transition) {
    const tr = S.transition;
    tr.t = Math.min(1, tr.t + dt / tr.dur);
    const k = tr.t * tr.t * (3 - 2 * tr.t);
    const prevH = S.hours;
    S.hours = wrap24(tr.from + tr.span * k);
    stepEvents(prevH, tr.span >= 0 ? wrap24(S.hours - prevH) : 0);
    if (tr.t >= 1) S.transition = null;
    return;
  }
  if (S.frozen || dt <= 0) return;
  const dh = (24 / S.dayLength) * S.timeScale * dt;
  const prevH = S.hours;
  S.hours = wrap24(S.hours + dh);
  stepEvents(prevH, dh);
}

function stepEvents(prevH, dh) {
  // phase changes (handles big jumps: walk through boundaries in order)
  if (dh > 0 && dh < 23) {
    const bounds = PHASES.map(([h]) => h);
    let h = prevH, remaining = dh;
    while (remaining > 1e-9) {
      let next = Infinity;
      for (const b of bounds) { let d = wrap24(b - h); if (d < 1e-9) d = 24; if (d < next) next = d; }
      if (next > remaining) break;
      h = wrap24(h + next); remaining -= next;
      const saved = S.hours; S.hours = h + 1e-6; updatePhase(); S.hours = saved;
    }
  }
  updatePhase();
  const hi = Math.floor(S.hours);
  if (hi !== S.lastHourInt) { S.lastHourInt = hi; game.events.emit('time:hour', { hour: hi, day: S.day, phase: S.phase }); }
  writeState();
}

// ---------------------------------------------------------------- weather
function pickAutoWeather() {
  const r = Math.random();
  // mostly sunny: it's VESPERA. Mist prefers dawn/night, rain sometimes.
  if (S.phase === 'dawn' && r < 0.35) return 'mist';
  if (r < 0.55) return 'clear';
  if (r < 0.68) return 'windy';
  if (r < 0.8) return 'cloudy';
  if (r < 0.9) return 'rain';
  if (r < 0.95) return 'mist';
  return 'storm';
}

function setWeather(type, transition = 20) {
  if (!WEATHER[type]) { console.warn('[environment] unknown weather', type); return S.weather; }
  const prev = S.weather;
  S.weather = type;
  Object.assign(S.wTarget, WEATHER[type]);
  S.wRate = transition > 0 ? 1 / transition : 1e6;
  if (!(transition > 0)) { Object.assign(S.wCur, WEATHER[type]); S.wetness = Math.max(S.wetness * (type === 'clear' ? 0 : 1), WEATHER[type].rain); }
  S.weatherTimer = 0;
  writeState();
  if (prev !== type) game.events.emit('weather:change', { weather: type, prev, label: WEATHER_NAMES_DE[type], transition });
  return type;
}

function updateWeather(dt, raw) {
  // auto weather: re-roll every ~2.5–5 game hours (in real seconds)
  if (S.autoWeather && dt > 0) {
    S.weatherTimer += dt;
    const hoursPerSec = (24 / S.dayLength) * S.timeScale;
    const interval = (3.5 / Math.max(hoursPerSec, 1e-4));
    if (S.weatherTimer > interval) {
      S.weatherTimer = 0;
      if (Math.random() < 0.6) setWeather(pickAutoWeather(), 25);
    }
  }
  const k = Math.min(1, dt * S.wRate * 4);
  for (const key in S.wCur) S.wCur[key] += (S.wTarget[key] - S.wCur[key]) * k;

  // wetness accumulates with rain, dries slowly (faster in sun)
  const rain = S.wCur.rain;
  if (rain > 0.05) S.wetness = Math.min(1, S.wetness + dt * rain * 0.08);
  else S.wetness = Math.max(0, S.wetness - dt * (0.006 + S.daylight * 0.012));

  // wind: slowly rotating direction + gust noise
  S.windAngle += dt * 0.01 + Math.sin(game.time * 0.05) * dt * 0.02;
  const t = game.time;
  const gustN = Math.max(0, Math.sin(t * 0.37) * 0.6 + Math.sin(t * 1.13 + 1.7) * 0.3 + Math.sin(t * 2.9) * 0.15);
  wind.gust = gustN * (0.3 + S.wCur.wind * 0.9);
  wind.strength = S.wCur.wind * 0.8 + wind.gust * 0.5;
  wind.angle = S.windAngle;
  wind.direction.x = Math.cos(S.windAngle); wind.direction.z = Math.sin(S.windAngle);
  wind.x = wind.direction.x * wind.strength; wind.z = wind.direction.z * wind.strength;

  // storm lightning
  if (S.wCur.rain > 0.85 && S.weather === 'storm' && dt > 0) {
    S.lightningTimer -= dt;
    if (S.lightningTimer <= 0) {
      S.lightningTimer = 5 + Math.random() * 12;
      S.lightning = 1;
      const r = game.get('renderer');
      r?.flash?.('#cfd8ff', 0.35, 0.35);
      const delay = 0.6 + Math.random() * 2.2;
      setTimeout(() => game.events.emit('sfx', { name: 'thunder', volume: 0.6 + Math.random() * 0.4 }), delay * 1000);
      game.events.emit('environment:lightning', { delay });
    }
  }
  S.lightning = Math.max(0, S.lightning - raw * 4);
}

// Wet look: prefer the materials service; otherwise adjust roughness of scene materials directly.
function applyWetness(raw) {
  S.wetTimer -= raw;
  if (S.wetTimer > 0) return;
  S.wetTimer = 1.5;
  const w = Math.round(S.wetness * 20) / 20;
  if (Math.abs(w - S.appliedWet) < 0.01) return;
  S.appliedWet = w;
  const mats = game.get('materials');
  if (mats && typeof mats.setWetness === 'function') { try { mats.setWetness(w); } catch (e) { console.warn(e); } return; }
  const seen = new Set();
  game.scene.traverse((o) => {
    if (!o.isMesh || o === sky.mesh) return;
    const list = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of list) {
      if (!m || seen.has(m) || !m.isMeshStandardMaterial || m.userData.noWet) continue;
      seen.add(m);
      if (m.userData._envBaseRough === undefined) {
        if (w <= 0) continue;
        m.userData._envBaseRough = m.roughness;
        m.userData._envBaseColor = m.color.clone();
      }
      const base = m.userData._envBaseRough;
      if (base < 0.25) continue;
      m.roughness = base * (1 - 0.6 * w) + 0.08 * w;
      m.color.copy(m.userData._envBaseColor).multiplyScalar(1 - 0.22 * w);
    }
  });
}

// ---------------------------------------------------------------- lighting update
function updateLighting(raw) {
  samplePalette(S.hours, pal);
  sunDirection(S.hours, S.sunDir);
  moonDirection(S.hours, S.moonDir);
  const W = S.wCur;
  const sunE = S.sunDir.y, moonE = S.moonDir.y;
  const sunVis = smooth(-0.01, 0.07, sunE);
  const moonVis = smooth(0.0, 0.12, moonE) * smooth(0.02, -0.06, sunE);
  const overcast = 1 - W.dark * 0.7;
  S.daylight = smooth(-0.08, 0.25, sunE);
  S.nightFactor = 1 - smooth(-0.12, 0.05, sunE);

  // key light: sun by day, moon by night (cross-fades through zero intensity at the horizon)
  const useSun = sunE > 0 || sunVis > moonVis;
  S.keyDir.copy(useSun ? S.sunDir : S.moonDir);
  if (S.keyDir.y < 0.06) S.keyDir.y = 0.06, S.keyDir.normalize();
  sun.color.copy(useSun ? pal.sun : pal.moon);
  const keyI = useSun ? pal.sunI * sunVis : pal.moonI * moonVis;
  sun.intensity = keyI * overcast * (1 - W.mist * 0.45) + S.lightning * 6;
  if (S.lightning > 0) sun.color.lerp(tmpV.set(0.8, 0.85, 1), S.lightning);
  // soft shadows in overcast / mist
  const r = game.get('renderer');
  sun.shadow.radius = (r?.preset?.shadowRadius ?? 3) * (1 + W.dark * 2 + W.mist * 1.5);

  hemi.color.copy(pal.hs);
  hemi.groundColor.copy(pal.hg);
  hemi.intensity = pal.hI * (1 - W.dark * 0.3 - W.mist * 0.1) + S.lightning * 1.5;
  ambient.color.copy(pal.hs);
  ambient.intensity = pal.amb;

  // fog: horizon colour, denser with mist/rain; grey-ish with overcast
  const fog = game.scene.fog;
  fog.color.copy(pal.fog);
  const grey = tmpV.set(pal.fog.r, pal.fog.g, pal.fog.b);
  const lum = grey.x * 0.3 + grey.y * 0.55 + grey.z * 0.15;
  fog.color.lerp(tmpC.setRGB(lum * 1.02, lum * 1.04, lum * 1.1), W.dark * 0.65 + W.mist * 0.35);
  if (W.mist > 0) fog.color.lerp(pal.hs, W.mist * 0.15);
  fog.density = pal.fogD * (1 + W.mist * 3.2 + W.rain * 1.0);

  // sky uniforms
  const u = sky.uniforms;
  u.uZenith.value.copy(pal.zen).lerp(fog.color, W.dark * 0.55 + W.mist * 0.3);
  u.uHorizon.value.copy(pal.hor).lerp(fog.color, W.dark * 0.7 + W.mist * 0.6);
  u.uGround.value.copy(pal.gnd).lerp(fog.color, 0.5);
  u.uFogColor.value.copy(fog.color);
  u.uHaze.value = 0.3 + W.mist * 0.6 + W.dark * 0.35;
  u.uSunDir.value.copy(S.sunDir);
  u.uSunColor.value.copy(pal.sun);
  u.uSunIntensity.value = (1 - W.dark * 0.85) * (0.6 + 0.4 * sunVis);
  u.uSunSize.value = 0.02 + (1 - smooth(0.0, 0.3, sunE)) * 0.012; // bigger near horizon
  u.uMoonDir.value.copy(S.moonDir);
  u.uMoonColor.value.copy(pal.moon);
  u.uMoonAlpha.value = smooth(-0.02, 0.06, moonE) * (1 - S.daylight * 0.85) * (1 - W.dark * 0.8) * (1 - W.mist * 0.75);
  u.uStars.value = pal.stars * (1 - W.cloud * 0.7) * (1 - W.mist * 0.8);
  u.uCloudCover.value = W.cloud;
  u.uCloudDark.value = W.dark;
  u.uCloudLit.value.copy(pal.cl).lerp(fog.color, W.dark * 0.5);
  u.uCloudShade.value.copy(pal.cs).lerp(fog.color, W.dark * 0.3).multiplyScalar(1 - W.dark * 0.35);
  u.uTwilight.value = pal.tw * (1 - W.dark * 0.8);
  u.uTime.value = game.realTime;
  S.cloudOffset.x += (0.004 + wind.x * 0.01) * raw;
  S.cloudOffset.y += (0.002 + wind.z * 0.01) * raw;
  u.uCloudOffset.value.copy(S.cloudOffset);

  // lantern level: on from late golden hour to early morning, or in dark weather
  const lampOn = Math.max(1 - smooth(0.02, 0.2, sunE), W.dark * 0.6 * (1 - smooth(0.4, 0.7, sunE)));
  lanterns.level = lampOn;

  game.scene.environmentIntensity = pal.env * (1 - W.dark * 0.5);
}

function updateEnvMap(raw) {
  if (!pmrem) return;
  S.envTimer -= raw;
  const dh = Math.abs(wrap24(S.hours - S.envHours + 12) - 12);
  const wsig = S.wCur.cloud + S.wCur.dark + S.wCur.mist;
  const changed = dh > 0.12 || Math.abs(wsig - S.envWeather) > 0.05;
  if (S.envTimer > 0 || !changed) return;
  S.envTimer = S.q.envInterval;
  S.envHours = S.hours; S.envWeather = wsig;
  try {
    sky.uniforms.uEnvPass.value = 1;
    const rt = pmrem.fromScene(sky.envScene, 0, 0.1, 200, { size: S.q.envSize });
    sky.uniforms.uEnvPass.value = 0;
    const old = envRT;
    envRT = rt;
    game.scene.environment = rt.texture;
    old?.dispose();
  } catch (e) {
    console.warn('[environment] env map capture failed', e);
    pmrem = null;
  }
}

function updateShadowCamera() {
  const p = game.state.player?.position;
  if (p && Number.isFinite(p.x)) focus.set(p.x, p.y || 0, p.z);
  else if (game.camera) focus.copy(game.camera.position);
  // centre slightly ahead of the camera's view direction so more visible ground is covered
  if (game.camera) {
    game.camera.getWorldDirection(tmpV2);
    tmpV2.y = 0;
    if (tmpV2.lengthSq() > 1e-4) focus.addScaledVector(tmpV2.normalize(), S.q.shadowExtent * 0.3);
  }
  // texel snapping in light space (prevents shadow shimmering while moving)
  const ext = S.q.shadowExtent;
  const mapSize = sun.shadow.mapSize.x || 2048;
  const texel = (ext * 2) / mapSize;
  const dir = S.keyDir;
  const up = Math.abs(dir.y) > 0.99 ? tmpV.set(1, 0, 0) : tmpV.set(0, 1, 0);
  const right = axR.crossVectors(up, dir).normalize();
  const up2 = axU.crossVectors(dir, right);
  const a = Math.round(focus.dot(right) / texel) * texel;
  const b = Math.round(focus.dot(up2) / texel) * texel;
  const c = focus.dot(dir);
  const snapped = axS.copy(right).multiplyScalar(a).addScaledVector(up2, b).addScaledVector(dir, c);
  sun.target.position.copy(snapped);
  sun.position.copy(snapped).addScaledVector(dir, 120);
  sun.target.updateMatrixWorld();
  sun.updateMatrixWorld();
}

function registerShadow() {
  const r = game.get('renderer');
  const opts = { extent: S.q.shadowExtent, near: 1, far: 260, bias: -0.0004, normalBias: 0.035 };
  if (r?.registerShadowLight) r.registerShadowLight(sun, opts);
  else {
    sun.castShadow = true;
    const c = sun.shadow.camera;
    c.left = c.bottom = -opts.extent; c.right = c.top = opts.extent; c.near = opts.near; c.far = opts.far;
    c.updateProjectionMatrix();
    sun.shadow.bias = opts.bias; sun.shadow.normalBias = opts.normalBias; sun.shadow.mapSize.set(2048, 2048);
  }
}

function applyQualityLevel(q) {
  S.quality = QUALITY[q] ? q : 'medium';
  S.q = QUALITY[S.quality];
  registerShadow();
  lanterns.setBudget(S.q.lights);
  sky.setOctaves(S.q.octaves);
  weather.setQuality(S.quality);
  S.envTimer = 0; S.envHours = -99;
}

// ---------------------------------------------------------------- grade
const GRADE_NUM = ['exposure', 'saturation', 'vibrance', 'contrast', 'vignette', 'vignetteSoftness', 'grain', 'chromatic', 'bloomStrength', 'bloomRadius', 'bloomThreshold'];
const GRADE_VEC = ['tint', 'lift', 'gamma', 'gain', 'shadowTint', 'highlightTint', 'vignetteColor'];
function computeGrade(r) {
  const presets = r.gradePresets;
  if (!presets) return null;
  const w = gradeWeights(S.hours);
  const g = {};
  for (const k of GRADE_NUM) g[k] = 0;
  for (const k of GRADE_VEC) g[k] = [0, 0, 0];
  for (const name of ['day', 'golden', 'night', 'dawn']) {
    const p = presets[name]; const wt = w[name];
    if (!p || !wt) continue;
    for (const k of GRADE_NUM) g[k] += (p[k] ?? 0) * wt;
    for (const k of GRADE_VEC) { const v = p[k] || [0, 0, 0]; for (let i = 0; i < 3; i++) g[k][i] += v[i] * wt; }
  }
  // weather modifiers
  const W = S.wCur;
  g.saturation *= 1 - W.dark * 0.22 - W.mist * 0.12;
  g.contrast *= 1 - W.mist * 0.1 - W.dark * 0.05;
  for (let i = 0; i < 3; i++) {
    g.tint[i] *= [1 - W.dark * 0.05, 1, 1 + W.dark * 0.05][i];
    g.lift[i] += W.mist * 0.025;
  }
  g.bloomStrength *= 1 + W.mist * 0.35;
  g.exposure *= 1 - W.dark * 0.08;
  // golden peak: extra bloom when the sun is low and visible
  const low = smooth(0.32, 0.03, S.sunDir.y) * smooth(-0.02, 0.03, S.sunDir.y) * (1 - W.dark);
  g.bloomStrength += low * 0.2;
  g.vignette += low * 0.05;
  return g;
}

function driveGrade(raw, force = false) {
  if (!S.gradeDriven) return;
  const r = game.get('renderer');
  if (!r?.setGrade) return;
  S.gradeTimer -= raw;
  if (S.gradeTimer > 0 && !force) return;
  const dur = force ? 0.4 : 1.6;
  S.gradeTimer = dur;
  const g = computeGrade(r);
  if (g) r.setGrade(g, dur);
}

// ---------------------------------------------------------------- test-scene cooperation
function muteTestSceneLights() {
  const ts = game.scene?.getObjectByName('RendererTestScene');
  if (!ts) return;
  ts.traverse((o) => {
    if (o.isHemisphereLight || o.isDirectionalLight) { o.visible = false; o.castShadow = false; }
  });
  // demo lanterns so the night can be previewed without a world
  if (!lanterns.lanterns.size) {
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.3;
      service.addLantern(new THREE.Vector3(Math.cos(a) * 11, 3.2, Math.sin(a) * 11), { userData: { demo: true } });
    }
  }
}
function removeDemoLanterns() {
  for (const l of [...lanterns.lanterns.values()]) if (l.userData?.demo) l.remove();
}

// ---------------------------------------------------------------- system
export default {
  name: 'environment',
  order: 15,

  init(g) {
    game = g;
    const scene = game.scene;
    if (!scene) throw new Error('environment needs renderer scene');

    S.quality = getQuality();
    S.q = QUALITY[S.quality] || QUALITY.medium;

    sky = createSky({ octaves: S.q.octaves });
    scene.add(sky.mesh);
    scene.background = null;
    scene.fog = new THREE.FogExp2('#d6e4ee', 0.005);

    sun = new THREE.DirectionalLight('#fff2dc', 3);
    sun.name = 'EnvKeyLight';
    scene.add(sun, sun.target);
    hemi = new THREE.HemisphereLight('#bcd4f0', '#8a7558', 0.9);
    hemi.name = 'EnvHemi';
    ambient = new THREE.AmbientLight('#ffffff', 0.04);
    ambient.name = 'EnvAmbient';
    scene.add(hemi, ambient);

    lanterns = new LanternManager(scene, { budget: S.q.lights });
    weather = new Weather(scene, { quality: S.quality });

    if (game.renderer) {
      try { pmrem = new THREE.PMREMGenerator(game.renderer); } catch (e) { pmrem = null; }
    }
    registerShadow();

    // restore saved clock if present
    const st = game.state.time;
    if (st && Number.isFinite(st.hours)) { S.hours = wrap24(st.hours); S.day = st.day || 1; }
    S.phase = phaseAt(S.hours);
    S.lastHourInt = Math.floor(S.hours);
    writeState();

    service = {
      // --- clock
      get hours() { return S.hours; },
      get day() { return S.day; },
      get phase() { return S.phase; },
      get phaseLabel() { return PHASE_NAMES_DE[S.phase]; },
      get isNight() { return S.phase === 'night'; },
      get isDay() { return S.phase === 'day' || S.phase === 'golden'; },
      get daylight() { return S.daylight; },
      get nightFactor() { return S.nightFactor; },
      get timeScale() { return S.timeScale; },
      set timeScale(v) { S.timeScale = Math.max(0, Number(v) || 0); },
      get dayLength() { return S.dayLength; },
      set dayLength(v) { S.dayLength = Math.max(10, Number(v) || 720); },
      get frozen() { return S.frozen; },
      set frozen(v) { S.frozen = !!v; },
      /** Jump to an hour (0..24). Emits phase events for crossed boundaries unless {silent:true}. */
      setTime(h, { silent = false, day } = {}) {
        S.transition = null;
        if (day != null) S.day = day | 0;
        S.hours = wrap24(Number(h) || 0);
        const prevPhase = S.phase;
        S.phase = phaseAt(S.hours);
        writeState();
        if (!silent && prevPhase !== S.phase) emitPhase(prevPhase);
        S.lastHourInt = Math.floor(S.hours);
        S.envTimer = 0; S.envHours = -99;
        updateLighting(0);
        driveGrade(0, true);
        return S.hours;
      },
      /** Smoothly fast-forward the clock to hour h over `seconds` (always forward). */
      transitionTo(h, seconds = 4) {
        const to = wrap24(Number(h) || 0);
        let span = wrap24(to - S.hours);
        if (span < 1e-4) span = 0;
        S.transition = { from: S.hours, span, dur: Math.max(0.05, seconds), t: 0 };
        return new Promise((res) => {
          const off = game.events.on('frame', () => { if (!S.transition) { off(); res(S.hours); } });
        });
      },
      /** Skip to the start of a phase ('day'|'golden'|'night'|'dawn'). */
      skipTo(phase, seconds = 0) {
        const start = { dawn: 5.05, day: 7.05, golden: 17.55, night: 20.05 }[phase];
        if (start == null) return;
        return seconds > 0 ? this.transitionTo(start, seconds) : this.setTime(start);
      },
      get sunDirection() { return S.sunDir; },
      get moonDirection() { return S.moonDir; },
      /** Direction TO the current key light (sun by day, moon by night). */
      get lightDirection() { return S.keyDir; },
      get sun() { return sun; },
      get hemisphere() { return hemi; },
      get sky() { return sky; },
      get fogColor() { return game.scene.fog.color; },
      get skyColor() { return sky.uniforms.uZenith.value; },
      get horizonColor() { return sky.uniforms.uHorizon.value; },

      // --- weather
      wind,
      get weather() { return S.weather; },
      get weatherLabel() { return WEATHER_NAMES_DE[S.weather]; },
      get weatherTypes() { return Object.keys(WEATHER); },
      get rain() { return S.wCur.rain; },
      get mist() { return S.wCur.mist; },
      get wetness() { return S.wetness; },
      get autoWeather() { return S.autoWeather; },
      set autoWeather(v) { S.autoWeather = !!v; },
      setWeather,

      // --- lanterns
      /** Register a lantern. Returns a handle {id, position, color, intensity, enabled, lit, setEnabled, setIntensity, setColor, setPosition, remove}. */
      addLantern(position, opts) { return lanterns.add(position, opts); },
      removeLantern(l) { lanterns.remove(l); },
      lanternsNear(pos, radius = 10, opts) { return lanterns.near(pos, radius, opts); },
      get lanterns() { return [...lanterns.lanterns.values()]; },
      get lanternLevel() { return lanterns.level; },
      get lightBudget() { return lanterns.slots.length; },
      /** Approximate light level 0..1+ at a position (daylight + lanterns). Schatten fear light. */
      lightLevelAt(pos) {
        const p = pos && Number.isFinite(pos.x) ? pos : focus;
        return Math.min(2, S.daylight * (1 - S.wCur.dark * 0.4) + lanterns.lightAt(p) * 0.6);
      },

      // --- misc
      setGradeDriven(b) { S.gradeDriven = !!b; },
      getState() {
        return { hours: S.hours, day: S.day, phase: S.phase, weather: S.weather, wetness: S.wetness, timeScale: S.timeScale, wind: { ...wind } };
      },
    };
    game.provide('environment', service);

    // We drive the grade continuously ourselves.
    const r = game.get('renderer');
    r?.setOption?.('autoPhaseGrade', false);

    offs.push(game.events.on('renderer:quality', ({ quality } = {}) => { if (quality && quality !== S.quality) applyQualityLevel(quality); }));
    offs.push(game.events.on('renderer:beforeRender', () => {
      if (game.camera) sky.mesh.position.copy(game.camera.position);
      updateShadowCamera();
    }));
    offs.push(game.events.on('ready', () => {
      muteTestSceneLights();
      updateLighting(0);
      driveGrade(0, true);
      emitPhase(null);
    }));
    offs.push(game.events.on('service:world', removeDemoLanterns));
    offs.push(game.events.on('environment:setTime', (p = {}) => service.setTime(p.hours ?? p.h ?? 12, p)));
    offs.push(game.events.on('environment:weather', (p = {}) => setWeather(p.weather || p.type, p.transition ?? 15)));
    offs.push(game.events.on('game:new', () => { S.day = 1; service.setTime(9.5, { silent: false }); setWeather('clear', 0); S.wetness = 0; }));
    offs.push(game.events.on('game:load', () => {
      const t = game.state.time;
      if (t && Number.isFinite(t.hours)) service.setTime(t.hours, { silent: false, day: t.day || 1 });
      const w = game.state.weather?.type;
      if (w && WEATHER[w]) setWeather(w, 0);
    }));

    updateLighting(0);
  },

  update(dt, g, raw = 0) {
    if (!sky) return;
    advanceClock(dt);
    updateWeather(dt, raw);
    updateLighting(raw);
    S.visT += raw; S.rainT += dt;
    const p = game.state.player?.position;
    const playerPos = p && Number.isFinite(p.x) ? tmpV2.set(p.x, p.y || 0, p.z) : (game.camera ? tmpV2.copy(game.camera.position).setY(0) : tmpV2.set(0, 0, 0));
    const camPos = game.camera ? game.camera.position : playerPos;
    const leafAmt = smooth(0.35, 0.9, wind.strength) * (1 - S.wCur.rain) * (S.daylight > 0.2 ? 1 : 0.3);
    weather.update(dt, S.rainT, camPos, playerPos, S.wCur.rain, wind, playerPos.y, leafAmt);
    lanterns.update(raw, game.realTime, camPos);
    applyWetness(raw);
    updateEnvMap(raw);
    driveGrade(raw);
  },

  dispose() {
    offs.forEach((f) => f()); offs = [];
    lanterns?.dispose(); weather?.dispose(); sky?.dispose();
    sun?.removeFromParent(); sun?.target.removeFromParent(); hemi?.removeFromParent(); ambient?.removeFromParent();
    game?.get('renderer')?.unregisterShadowLight?.(sun);
    envRT?.dispose(); pmrem?.dispose();
    if (game?.scene) { game.scene.environment = null; game.scene.fog = null; }
    sky = sun = hemi = ambient = lanterns = weather = pmrem = envRT = null;
  },
};
