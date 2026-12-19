// World-owned procedural canvas textures: shop sign atlas, traffic signs, street plates, clock face,
// rose window, grass, hedge, water normals, water streaks.
import * as THREE from 'three';
import { RNG } from './rng.js';

export const SHOP_NAMES = [
  'Caffè Aurora', 'Bäckerei Sonnenschein', 'Gelateria Luna', 'Trattoria da Marco', 'Apotheke am Brunnen',
  'Buchhandlung Seidel', 'Salumeria Rossi', 'Blumen Lindner', 'Pasticceria Dolce Vita', 'Weinstube Goldtraube',
  'Ferramenta Bruno', 'Optik Kessler', 'Uhrmacher Falk', 'Libreria del Ponte', 'Metzgerei Huber',
  'Osteria del Sole', 'Pizzeria Stella', 'Bar Centrale', 'Konditorei Zimt', 'Antiquitäten Moser',
  'Schuhhaus Brandt', 'Tabacchi Nero', 'Friseur Lockenpracht', 'Hotel Goldener Hirsch', 'Pension Abendrot',
  'Café Morgenrot', 'Enoteca Vino Vero', 'Feinkost Bellini', 'Musikhaus Krämer', 'Fahrradwerkstatt Speiche',
  'Galleria Arte Viva', 'Papeterie Feder',
];
export const SHOP_KIND = [
  'Café', 'Bäckerei', 'Eisdiele', 'Restaurant', 'Apotheke', 'Buchladen', 'Feinkost', 'Blumenladen', 'Konditorei', 'Weinstube',
  'Eisenwaren', 'Optiker', 'Uhrmacher', 'Buchladen', 'Metzgerei', 'Restaurant', 'Pizzeria', 'Bar', 'Konditorei', 'Antiquitäten',
  'Schuhe', 'Tabak', 'Friseur', 'Hotel', 'Pension', 'Café', 'Weinhandlung', 'Feinkost', 'Musikladen', 'Fahrräder', 'Galerie', 'Schreibwaren',
];

const SIGN_STYLES = [
  { bg: '#1f3b2c', fg: '#e8c878', border: '#c9a24e' },
  { bg: '#5a1e22', fg: '#f3e2c0', border: '#d8b26a' },
  { bg: '#1c2a46', fg: '#f1e6cc', border: '#c9a24e' },
  { bg: '#efe6d2', fg: '#3a2a1c', border: '#7a5a34' },
  { bg: '#151515', fg: '#e9c46a', border: '#b48a3c' },
  { bg: '#2e4f5c', fg: '#f7efd9', border: '#e0c27c' },
  { bg: '#7a4a1e', fg: '#fff2d6', border: '#f0cf8a' },
];

export const STREET_PLATES = 32;

function makeCanvas(w, h) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; return c;
}

/** Sign atlas 2048x2048. rect(key) -> [u0, v0, u1, v1] (UV space, flipY applied). */
export function createSignAtlas(streetNames = []) {
  const W = 2048, H = 2048;
  const cv = makeCanvas(W, H), g = cv.getContext('2d');
  g.fillStyle = '#222'; g.fillRect(0, 0, W, H);
  const rects = {};
  const reg = (key, x, y, w, h) => { rects[key] = [x / W, 1 - (y + h) / H, (x + w) / W, 1 - y / H]; };
  const fitFont = (text, maxW, size, family) => {
    let s = size;
    do { g.font = `${family.replace('$', s)}`; if (g.measureText(text).width <= maxW) break; s -= 2; } while (s > 14);
    return s;
  };
  // --- shop signs 512x128, 4 columns
  SHOP_NAMES.forEach((name, i) => {
    const x = (i % 4) * 512, y = Math.floor(i / 4) * 128;
    const st = SIGN_STYLES[i % SIGN_STYLES.length];
    g.fillStyle = st.bg; g.fillRect(x, y, 512, 128);
    // wood grain / subtle gradient
    const grd = g.createLinearGradient(x, y, x, y + 128);
    grd.addColorStop(0, 'rgba(255,255,255,0.10)'); grd.addColorStop(0.5, 'rgba(0,0,0,0)'); grd.addColorStop(1, 'rgba(0,0,0,0.25)');
    g.fillStyle = grd; g.fillRect(x, y, 512, 128);
    g.strokeStyle = st.border; g.lineWidth = 6; g.strokeRect(x + 8, y + 8, 496, 112);
    g.lineWidth = 2; g.strokeRect(x + 16, y + 16, 480, 96);
    g.fillStyle = st.fg; g.textAlign = 'center'; g.textBaseline = 'middle';
    const italic = i % 3 === 0 ? 'italic ' : '';
    fitFont(name, 440, 58, `${italic}bold $px Georgia, 'Times New Roman', serif`);
    g.shadowColor = 'rgba(0,0,0,0.45)'; g.shadowOffsetY = 3; g.shadowBlur = 4;
    g.fillText(name, x + 256, y + 66);
    g.shadowColor = 'transparent';
    reg('shop' + i, x, y, 512, 128);
  });
  // --- traffic signs 256x256 at y=1024
  let y = 1024;
  const disc = (cx, cy, r, fill, ring) => { g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.fillStyle = ring; g.fill(); g.beginPath(); g.arc(cx, cy, r * 0.8, 0, Math.PI * 2); g.fillStyle = fill; g.fill(); };
  // no stopping
  g.clearRect(0, y, 256, 256); g.fillStyle = '#ccc'; g.fillRect(0, y, 256, 256);
  disc(128, y + 128, 124, '#1e4fa6', '#c8202a');
  g.strokeStyle = '#c8202a'; g.lineWidth = 26; g.beginPath(); g.moveTo(52, y + 52); g.lineTo(204, y + 204); g.stroke();
  reg('noParking', 0, y, 256, 256);
  // parking P
  g.fillStyle = '#f2f2f2'; g.fillRect(256, y, 256, 256); g.fillStyle = '#1e4fa6'; g.fillRect(264, y + 8, 240, 240);
  g.fillStyle = '#fff'; g.font = 'bold 190px Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('P', 384, y + 140);
  reg('parking', 256, y, 256, 256);
  // one way (blue round with arrow)
  g.fillStyle = '#ccc'; g.fillRect(512, y, 256, 256); disc(640, y + 128, 124, '#1e4fa6', '#f2f2f2');
  g.fillStyle = '#fff'; g.beginPath(); g.moveTo(640, y + 40); g.lineTo(700, y + 120); g.lineTo(660, y + 120); g.lineTo(660, y + 210); g.lineTo(620, y + 210); g.lineTo(620, y + 120); g.lineTo(580, y + 120); g.closePath(); g.fill();
  reg('oneWay', 512, y, 256, 256);
  // pedestrian zone
  g.fillStyle = '#f2f2f2'; g.fillRect(768, y, 256, 256); g.fillStyle = '#1e4fa6'; g.fillRect(776, y + 8, 240, 240);
  g.fillStyle = '#fff'; g.beginPath(); g.arc(896, y + 70, 22, 0, 7); g.fill(); g.fillRect(884, y + 96, 24, 80); g.fillRect(860, y + 176, 18, 50); g.fillRect(914, y + 176, 18, 50);
  reg('pedestrian', 768, y, 256, 256);
  // "Anfang" + hours plate (wide)
  g.fillStyle = '#f4f4f4'; g.fillRect(1024, y, 512, 256); g.strokeStyle = '#111'; g.lineWidth = 8; g.strokeRect(1032, y + 8, 496, 240);
  g.fillStyle = '#111'; g.font = 'bold 64px Arial, sans-serif'; g.fillText('Anfang', 1280, y + 52);
  g.font = 'bold 40px Arial, sans-serif'; g.fillText('Mo.–Fr. 08–18 h', 1280, y + 124); g.fillText('Halten für 30 Min.', 1280, y + 176); g.fillText('erlaubt', 1280, y + 222);
  reg('anfang', 1024, y, 512, 256);
  // info / tourist sign
  g.fillStyle = '#5a3a1e'; g.fillRect(1536, y, 512, 256); g.strokeStyle = '#e9cf8f'; g.lineWidth = 6; g.strokeRect(1546, y + 10, 492, 236);
  g.fillStyle = '#f3e2b8'; g.font = 'bold 54px Georgia, serif'; g.fillText('Altstadt', 1792, y + 80);
  g.font = '36px Georgia, serif'; g.fillText('← Piazza del Sole', 1792, y + 146); g.fillText('Stadtpark →', 1792, y + 200);
  reg('info', 1536, y, 512, 256);
  // --- street name plates 256x64 at y=1280 (8 x 4)
  y = 1280;
  for (let i = 0; i < STREET_PLATES; i++) {
    const x = (i % 8) * 256, yy = y + Math.floor(i / 8) * 64;
    g.fillStyle = '#f5f3ec'; g.fillRect(x, yy, 256, 64);
    g.fillStyle = '#1d3f8a'; g.fillRect(x + 3, yy + 3, 250, 58);
    g.strokeStyle = '#f5f3ec'; g.lineWidth = 2; g.strokeRect(x + 8, yy + 8, 240, 48);
    g.fillStyle = '#f5f3ec'; g.textAlign = 'center'; g.textBaseline = 'middle';
    const name = streetNames[i] || '';
    fitFont(name, 220, 30, 'bold $px Arial, Helvetica, sans-serif');
    g.fillText(name, x + 128, yy + 34);
    reg('street' + i, x, yy, 256, 64);
  }
  // --- clock face 512 at (0,1536)
  y = 1536;
  {
    const cx = 256, cy = y + 256;
    g.fillStyle = '#2a2a2a'; g.fillRect(0, y, 512, 512);
    g.beginPath(); g.arc(cx, cy, 250, 0, 7); g.fillStyle = '#c9a24e'; g.fill();
    g.beginPath(); g.arc(cx, cy, 232, 0, 7); g.fillStyle = '#f4efe2'; g.fill();
    g.strokeStyle = '#1b1b1b'; g.lineWidth = 4; g.beginPath(); g.arc(cx, cy, 176, 0, 7); g.stroke();
    const romans = ['XII', 'I', 'II', 'III', 'IIII', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'];
    g.fillStyle = '#1b1b1b'; g.font = 'bold 46px Georgia, serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2;
      g.save(); g.translate(cx + Math.sin(a) * 204, cy - Math.cos(a) * 204); g.rotate(a); g.fillText(romans[k], 0, 0); g.restore();
    }
    for (let k = 0; k < 60; k++) {
      const a = (k / 60) * Math.PI * 2, r0 = k % 5 === 0 ? 160 : 168;
      g.lineWidth = k % 5 === 0 ? 5 : 2; g.beginPath(); g.moveTo(cx + Math.sin(a) * r0, cy - Math.cos(a) * r0); g.lineTo(cx + Math.sin(a) * 176, cy - Math.cos(a) * 176); g.stroke();
    }
    g.beginPath(); g.arc(cx, cy, 60, 0, 7); g.strokeStyle = '#c9a24e'; g.lineWidth = 3; g.stroke();
    reg('clock', 0, y, 512, 512);
  }
  // --- rose window 512 at (512,1536)
  {
    const cx = 768, cy = y + 256;
    g.fillStyle = '#2a2a2a'; g.fillRect(512, y, 512, 512);
    g.beginPath(); g.arc(cx, cy, 252, 0, 7); g.fillStyle = '#d9ccb0'; g.fill();
    const cols = ['#2b4fa8', '#b8262e', '#e0a020', '#2a8a5a', '#7a3aa0', '#d06a20'];
    for (let ring = 0; ring < 3; ring++) {
      const r0 = 40 + ring * 66, r1 = r0 + 58, n = 8 + ring * 8;
      for (let k = 0; k < n; k++) {
        const a0 = (k / n) * Math.PI * 2 + 0.04, a1 = ((k + 1) / n) * Math.PI * 2 - 0.04;
        g.beginPath(); g.arc(cx, cy, r1, a0, a1); g.arc(cx, cy, r0, a1, a0, true); g.closePath();
        g.fillStyle = cols[(k + ring * 2) % cols.length]; g.fill();
      }
    }
    g.beginPath(); g.arc(cx, cy, 34, 0, 7); g.fillStyle = '#f0c040'; g.fill();
    reg('rose', 512, y, 512, 512);
  }
  // --- café chalkboard 256x512 at (1024,1536)
  {
    const x = 1024;
    g.fillStyle = '#5a3a1e'; g.fillRect(x, y, 256, 512);
    g.fillStyle = '#1e2522'; g.fillRect(x + 14, y + 14, 228, 484);
    g.fillStyle = '#f0ead8'; g.textAlign = 'center'; g.font = 'italic bold 40px Georgia, serif'; g.fillText('Heute', x + 128, y + 64);
    g.font = '26px Georgia, serif';
    ['Espresso  1,80', 'Cappuccino  2,90', 'Gelato  2,50', 'Torta  3,80', 'Aperitivo  5,—'].forEach((t, k) => g.fillText(t, x + 128, y + 140 + k * 62));
    g.strokeStyle = '#e8c878'; g.lineWidth = 2; g.beginPath(); g.moveTo(x + 40, y + 96); g.lineTo(x + 216, y + 96); g.stroke();
    reg('chalk', x, y, 256, 512);
  }
  // --- coat of arms 512 at (1280,1536): golden sun on blue shield
  {
    const x = 1280, cx = x + 256, cy = y + 240;
    g.fillStyle = '#2a2a2a'; g.fillRect(x, y, 512, 512);
    g.beginPath(); g.moveTo(x + 56, y + 40); g.lineTo(x + 456, y + 40); g.lineTo(x + 456, y + 280); g.quadraticCurveTo(x + 456, y + 440, cx, y + 490); g.quadraticCurveTo(x + 56, y + 440, x + 56, y + 280); g.closePath();
    g.fillStyle = '#c9a24e'; g.fill(); g.save(); g.scale(1, 1); g.translate(cx, cy); g.scale(0.9, 0.9); g.translate(-cx, -cy);
    g.beginPath(); g.moveTo(x + 56, y + 40); g.lineTo(x + 456, y + 40); g.lineTo(x + 456, y + 280); g.quadraticCurveTo(x + 456, y + 440, cx, y + 490); g.quadraticCurveTo(x + 56, y + 440, x + 56, y + 280); g.closePath();
    g.fillStyle = '#1f3d7a'; g.fill(); g.restore();
    g.fillStyle = '#f2c14e';
    for (let k = 0; k < 16; k++) { const a = (k / 16) * Math.PI * 2; g.save(); g.translate(cx, cy); g.rotate(a); g.beginPath(); g.moveTo(-16, -70); g.lineTo(0, -150); g.lineTo(16, -70); g.fill(); g.restore(); }
    g.beginPath(); g.arc(cx, cy, 70, 0, 7); g.fill();
    reg('arms', x, y, 512, 512);
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  tex.generateMipmaps = true; tex.minFilter = THREE.LinearMipmapLinearFilter;
  return { texture: tex, rect: (k) => rects[k] || [0, 0, 0.01, 0.01], rects };
}

function noiseCanvas(size, seed, paint) {
  const cv = makeCanvas(size, size), g = cv.getContext('2d');
  const rng = new RNG(seed);
  paint(g, size, rng);
  return cv;
}

export function createGrassTexture(size = 256) {
  const cv = noiseCanvas(size, 77, (g, S, r) => {
    g.fillStyle = '#6f8a3e'; g.fillRect(0, 0, S, S);
    const cols = ['#5d7a32', '#7f9a48', '#8aa552', '#66803a', '#93a85a', '#556f2c', '#a0a860'];
    for (let k = 0; k < S * S * 0.08; k++) {
      const x = r.float(0, S), y = r.float(0, S), l = r.float(2, 6);
      g.strokeStyle = r.pick(cols); g.globalAlpha = r.float(0.3, 0.8); g.lineWidth = 1;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + r.float(-1.5, 1.5), y - l); g.stroke();
      // wrap
      if (x < 4 || y < 8) { g.beginPath(); g.moveTo(x + S, y + S); g.lineTo(x + S, y + S - l); g.stroke(); }
    }
    g.globalAlpha = 1;
    for (let k = 0; k < 30; k++) { g.fillStyle = `rgba(80,60,30,${r.float(0.05, 0.12)})`; g.beginPath(); g.arc(r.float(0, S), r.float(0, S), r.float(4, 14), 0, 7); g.fill(); }
  });
  const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

export function createHedgeTexture(size = 256) {
  const cv = noiseCanvas(size, 91, (g, S, r) => {
    g.fillStyle = '#2f4a22'; g.fillRect(0, 0, S, S);
    const cols = ['#3d5c2a', '#4a6b30', '#2a4220', '#56783a', '#628544', '#1f3318'];
    for (let k = 0; k < 2600; k++) {
      const x = r.float(0, S), y = r.float(0, S), rr = r.float(1.5, 4.5);
      g.fillStyle = r.pick(cols); g.beginPath(); g.ellipse(x, y, rr, rr * 0.6, r.float(0, 3.14), 0, 7); g.fill();
    }
  });
  const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Tileable water normal map from summed sine ripples. */
export function createWaterNormal(size = 256) {
  const cv = makeCanvas(size, size), g = cv.getContext('2d');
  const img = g.createImageData(size, size);
  const rng = new RNG(5);
  const waves = [];
  for (let k = 0; k < 9; k++) waves.push({ fx: rng.int(-6, 6), fz: rng.int(1, 7) * rng.sign(), a: rng.float(0.3, 1) / (k + 1) ** 0.4, p: rng.float(0, 6.28) });
  const h = (x, z) => { let s = 0; for (const w of waves) s += w.a * Math.sin((w.fx * x + w.fz * z) * Math.PI * 2 / size + w.p); return s; };
  for (let z = 0; z < size; z++) for (let x = 0; x < size; x++) {
    const dx = h(x + 1, z) - h(x - 1, z), dz = h(x, z + 1) - h(x, z - 1);
    let nx = -dx * 3, nz = -dz * 3, ny = 1; const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
    const i = (z * size + x) * 4;
    img.data[i] = (nx * 0.5 + 0.5) * 255; img.data[i + 1] = (nz * 0.5 + 0.5) * 255; img.data[i + 2] = ny * 255; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

export function createStreakTexture() {
  const cv = noiseCanvas(64, 12, (g, S, r) => {
    g.fillStyle = '#000'; g.fillRect(0, 0, S, S);
    for (let k = 0; k < 40; k++) { g.fillStyle = `rgba(255,255,255,${r.float(0.2, 0.9)})`; g.fillRect(r.int(0, S - 2), r.int(0, S), r.int(1, 3), r.int(6, 30)); }
  });
  const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
