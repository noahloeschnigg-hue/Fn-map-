// Time-of-day keyframes (hours 0..24) for sky, lights and fog, plus phase boundaries and
// celestial maths. Colours are sRGB hex (converted to linear by THREE.Color).
import * as THREE from 'three';

export const PHASES = [
  // [start hour, phase] — evaluated cyclically
  [5.0, 'dawn'],
  [7.0, 'day'],
  [17.5, 'golden'],
  [20.0, 'night'],
];

export const SUNRISE = 6.0;
export const SUNSET = 19.6;
export const MOONRISE = 19.0;
export const MOON_SPAN = 11.5;

export function phaseAt(h) {
  h = ((h % 24) + 24) % 24;
  let phase = 'night';
  for (const [start, p] of PHASES) if (h >= start) phase = p;
  return phase;
}

// Keyframes. sunI/moonI = directional intensity peak values (scaled by elevation in environment.js).
const RAW = [
  { h: 0.0, zen: '#03061a', hor: '#141a38', gnd: '#07080f', sun: '#ff8a50', moon: '#9fb6ff', sunI: 0, moonI: 0.9, hs: '#2c3a78', hg: '#0e0d1a', hI: 0.42, amb: 0.06, fog: '#10152c', fogD: 0.0105, stars: 1.0, tw: 0.0, cl: '#2a3050', cs: '#0d1020', env: 0.18 },
  { h: 4.4, zen: '#050a22', hor: '#1c2242', gnd: '#08090f', sun: '#ff8a50', moon: '#9fb6ff', sunI: 0, moonI: 0.8, hs: '#2c3a78', hg: '#0e0d1a', hI: 0.42, amb: 0.06, fog: '#141a33', fogD: 0.0105, stars: 0.95, tw: 0.0, cl: '#2a3050', cs: '#0d1020', env: 0.18 },
  { h: 5.4, zen: '#1f2c63', hor: '#9a6c80', gnd: '#1a1418', sun: '#ff8a62', moon: '#b4c4ff', sunI: 1.2, moonI: 0.5, hs: '#6a70a8', hg: '#2a2228', hI: 0.5, amb: 0.06, fog: '#6a5a72', fogD: 0.0115, stars: 0.35, tw: 0.9, cl: '#e0a0a8', cs: '#4a4060', env: 0.3 },
  { h: 6.4, zen: '#4f7cc0', hor: '#f2b894', gnd: '#4a3a30', sun: '#ffb07a', moon: '#c8d4ff', sunI: 2.0, moonI: 0.2, hs: '#a3b2d6', hg: '#5e4c3e', hI: 0.72, amb: 0.05, fog: '#d8b6a2', fogD: 0.009, stars: 0.0, tw: 0.75, cl: '#ffd8c0', cs: '#8a8aa8', env: 0.5 },
  { h: 8.0, zen: '#2f78d0', hor: '#a9c8e6', gnd: '#6f6458', sun: '#ffeccc', moon: '#c8d4ff', sunI: 2.6, moonI: 0, hs: '#9fc0ea', hg: '#7a6650', hI: 0.62, amb: 0.03, fog: '#bcd2e6', fogD: 0.0042, stars: 0, tw: 0.15, cl: '#ffffff', cs: '#a6b2c6', env: 0.45 },
  { h: 12.5, zen: '#1f6cd0', hor: '#a6c8ea', gnd: '#6f6458', sun: '#fff2e0', moon: '#c8d4ff', sunI: 2.9, moonI: 0, hs: '#a2c4ee', hg: '#7f6a50', hI: 0.62, amb: 0.03, fog: '#c0d6ea', fogD: 0.0036, stars: 0, tw: 0.0, cl: '#ffffff', cs: '#aab6c8', env: 0.45 },
  { h: 16.0, zen: '#2b72c8', hor: '#c8d4dc', gnd: '#6f6050', sun: '#ffe0ae', moon: '#c8d4ff', sunI: 2.9, moonI: 0, hs: '#aec4e2', hg: '#806648', hI: 0.62, amb: 0.03, fog: '#d4d6d2', fogD: 0.004, stars: 0, tw: 0.25, cl: '#fff4e4', cs: '#aaa8b8', env: 0.45 },
  { h: 17.6, zen: '#3f6cb4', hor: '#f6c48a', gnd: '#5e4a38', sun: '#ffbe6a', moon: '#c8d4ff', sunI: 3.4, moonI: 0, hs: '#b4b4c8', hg: '#6a4c34', hI: 0.6, amb: 0.03, fog: '#e8c49c', fogD: 0.0045, stars: 0, tw: 0.6, cl: '#ffe0b0', cs: '#a08890', env: 0.6 },
  { h: 18.8, zen: '#3e5694', hor: '#ffa458', gnd: '#4a3426', sun: '#ff9440', moon: '#c8d4ff', sunI: 3.6, moonI: 0, hs: '#9a92b4', hg: '#5a3c2a', hI: 0.55, amb: 0.03, fog: '#e0a27a', fogD: 0.005, stars: 0, tw: 1.3, cl: '#ffb070', cs: '#8a5a68', env: 0.55 },
  { h: 19.6, zen: '#272f6c', hor: '#ff7444', gnd: '#2a1c1e', sun: '#ff6428', moon: '#b0c0ff', sunI: 2.5, moonI: 0.6, hs: '#8a6a96', hg: '#3a2430', hI: 0.58, amb: 0.05, fog: '#c06a58', fogD: 0.0075, stars: 0.05, tw: 1.6, cl: '#ff8a5a', cs: '#5a3a58', env: 0.4 },
  { h: 20.0, zen: '#1a2058', hor: '#7a5078', gnd: '#1a1420', sun: '#f07048', moon: '#a6baff', sunI: 0, moonI: 0.7, hs: '#54508e', hg: '#221a26', hI: 0.52, amb: 0.05, fog: '#4a3a5c', fogD: 0.0085, stars: 0.3, tw: 0.9, cl: '#7a5070', cs: '#2a2040', env: 0.32 },
  { h: 20.4, zen: '#101848', hor: '#4a3c6a', gnd: '#110d16', sun: '#e8704a', moon: '#a6baff', sunI: 0, moonI: 0.85, hs: '#3a3c80', hg: '#16131f', hI: 0.48, amb: 0.06, fog: '#2c2848', fogD: 0.0095, stars: 0.6, tw: 0.22, cl: '#5a4060', cs: '#1a1630', env: 0.25 },
  { h: 21.6, zen: '#040820', hor: '#181e3e', gnd: '#07080f', sun: '#ff8a50', moon: '#9fb6ff', sunI: 0, moonI: 0.95, hs: '#2c3a78', hg: '#0e0d1a', hI: 0.42, amb: 0.06, fog: '#121834', fogD: 0.0105, stars: 1.0, tw: 0.0, cl: '#2a3050', cs: '#0d1020', env: 0.18 },
];
const COLOR_KEYS = ['zen', 'hor', 'gnd', 'sun', 'moon', 'hs', 'hg', 'fog', 'cl', 'cs'];
const NUM_KEYS = ['sunI', 'moonI', 'hI', 'amb', 'fogD', 'stars', 'tw', 'env'];

const KEYS = RAW.map((k) => {
  const o = { h: k.h };
  for (const c of COLOR_KEYS) o[c] = new THREE.Color(k[c]);
  for (const n of NUM_KEYS) o[n] = k[n];
  return o;
});

export function createSample() {
  const o = {};
  for (const c of COLOR_KEYS) o[c] = new THREE.Color();
  for (const n of NUM_KEYS) o[n] = 0;
  return o;
}

/** Interpolate keyframes cyclically into `out` (smoothstep between keys). */
export function samplePalette(hours, out) {
  const h = ((hours % 24) + 24) % 24;
  let a = KEYS[KEYS.length - 1], b = KEYS[0];
  let ah = a.h - 24, bh = b.h;
  for (let i = 0; i < KEYS.length; i++) {
    const k = KEYS[i];
    const next = KEYS[(i + 1) % KEYS.length];
    const nh = i + 1 < KEYS.length ? next.h : next.h + 24;
    if (h >= k.h && h < nh) { a = k; b = next; ah = k.h; bh = nh; break; }
  }
  if (h < KEYS[0].h) { a = KEYS[KEYS.length - 1]; b = KEYS[0]; ah = a.h - 24; bh = b.h; }
  let t = (h - ah) / Math.max(1e-6, bh - ah);
  t = t * t * (3 - 2 * t);
  for (const c of COLOR_KEYS) out[c].copy(a[c]).lerp(b[c], t);
  for (const n of NUM_KEYS) out[n] = a[n] + (b[n] - a[n]) * t;
  return out;
}

const DEG = Math.PI / 180;
/** Unit vector to the sun for a given hour (below horizon at night). */
export function sunDirection(hours, out = new THREE.Vector3()) {
  const h = ((hours % 24) + 24) % 24;
  // map the day arc to 0..1, extend below horizon symmetrically
  const span = SUNSET - SUNRISE;
  let t = (h - SUNRISE) / span;
  if (h < SUNRISE - 3) t = (h + 24 - SUNRISE) / span;
  const elev = Math.sin(t * Math.PI) * 58 * DEG;
  const az = (-105 + t * 210) * DEG;
  // tilt the arc so shadows are never perfectly axis-aligned with the street grid
  const cx = Math.cos(elev);
  out.set(Math.sin(az) * cx, Math.sin(elev), Math.cos(az) * cx * 0.85 - 0.25 * cx);
  return out.normalize();
}

export function moonDirection(hours, out = new THREE.Vector3()) {
  const h = ((hours % 24) + 24) % 24;
  let t = (h - MOONRISE) / MOON_SPAN;
  if (t < -0.5) t += 24 / MOON_SPAN;
  const elev = Math.sin(t * Math.PI) * 48 * DEG;
  const az = (110 - t * 220) * DEG;
  const cx = Math.cos(elev);
  out.set(Math.sin(az) * cx, Math.sin(elev), -Math.cos(az) * cx * 0.8 - 0.3 * cx);
  return out.normalize();
}

// Grade weights per phase over the day (blended presets in environment.js).
export function gradeWeights(hours) {
  const h = ((hours % 24) + 24) % 24;
  const w = { day: 0, golden: 0, night: 0, dawn: 0 };
  const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  // golden ramps in 16.8–17.8, peaks 18–19.6, hands over to night 19.8–20.8
  const golden = ss(16.8, 17.9, h) * (1 - ss(19.7, 20.8, h));
  const night = Math.max(ss(19.7, 20.8, h), 1 - ss(4.6, 5.6, h));
  const dawn = ss(4.6, 5.6, h) * (1 - ss(6.6, 7.8, h));
  const day = ss(6.6, 7.8, h) * (1 - ss(16.8, 17.9, h));
  const sum = golden + night + dawn + day || 1;
  w.golden = golden / sum; w.night = night / sum; w.dawn = dawn / sum; w.day = day / sum;
  return w;
}
