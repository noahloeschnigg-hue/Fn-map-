// Procedural texture generators for VESPERA. Every generator returns a "surface":
//   { color: canvas, height?: Float32Array, rough: Float32Array|number, metal?: Float32Array|number,
//     ao?: Float32Array, normalStrength?, aoRadius?, alpha?: canvas, emissive?: canvas }
// which buildTextureSet() turns into THREE textures { map, normalMap, ormMap, alphaMap?, emissiveMap? }.
// All textures tile seamlessly unless noted (window, door, shutter = single-unit decals).
import * as THREE from 'three';
import {
  mulberry32, hashStr, hash2, makeCanvas, ctx2d, fbm, blurField, readChannel, wrapRect, roundRectPath,
  shade, heightToNormal, cavityAO, packORM, clamp01, lerp, hexToRgb,
} from './canvas.js';

const TAU = Math.PI * 2;

function fill(S, color) {
  const c = makeCanvas(S); const g = ctx2d(c);
  g.fillStyle = color; g.fillRect(0, 0, S, S);
  return [c, g];
}

function drawLeaf(g, x, y, len, ang, col, vein = 'rgba(40,25,10,0.5)', width = 0.42) {
  g.save(); g.translate(x, y); g.rotate(ang);
  g.fillStyle = col;
  g.beginPath();
  g.moveTo(-len / 2, 0);
  g.quadraticCurveTo(0, -len * width, len / 2, 0);
  g.quadraticCurveTo(0, len * width * 0.8, -len / 2, 0);
  g.fill();
  g.strokeStyle = vein; g.lineWidth = Math.max(0.5, len * 0.04);
  g.beginPath(); g.moveTo(-len / 2 - len * 0.12, 0); g.lineTo(len / 2, 0); g.stroke();
  g.restore();
}

// ---------------------------------------------------------------------------------------------
// Ground
// ---------------------------------------------------------------------------------------------

/** Grey worn rectangular pavers in staggered rows with gaps + leaf debris (like the reference). Tile = 2 m. */
function cobblestone(S, rand, P = {}) {
  const rows = P.rows ?? 6;
  const rowH = S / rows;
  const gap = Math.max(2, S * 0.011);
  const [c, g] = fill(S, P.gap ?? '#4d4a45');
  const [hc, hg] = fill(S, '#000');
  const stones = [];
  for (let r = 0; r < rows; r++) {
    const x0 = rand() * S; let used = 0;
    while (used < S - 1) {
      let len = rowH * (P.minLen ?? 1.0) + rand() * rowH * (P.varLen ?? 1.3);
      if (S - used - len < rowH * 0.8) len = S - used;
      stones.push({ x: x0 + used, y: r * rowH, w: len, h: rowH });
      used += len;
    }
  }
  const base = P.base ?? [128, 129, 128];
  for (const s of stones) {
    const v = 0.8 + rand() * 0.32; const warm = (rand() - 0.5) * 6;
    const col = `rgb(${base[0] * v + warm | 0},${base[1] * v | 0},${base[2] * v - warm | 0})`;
    const ht = 0.62 + rand() * 0.3;
    const jx = (rand() - 0.5) * gap * 0.6, jy = (rand() - 0.5) * gap * 0.6;
    const x = s.x + gap / 2 + jx, y = s.y + gap / 2 + jy, w = s.w - gap, h = s.h - gap;
    const rad = gap * (0.8 + rand() * 1.5);
    wrapRect(S, x, y, w, h, (X, Y) => {
      g.fillStyle = col; roundRectPath(g, X, Y, w, h, rad); g.fill();
      const hv = ht * 255 | 0; hg.fillStyle = `rgb(${hv},${hv},${hv})`; roundRectPath(hg, X, Y, w, h, rad); hg.fill();
    });
  }
  const raw = readChannel(hc);
  const bevel = blurField(raw, S, gap * 0.65, 2);
  const grit = fbm(S, { freq: S / 8, octaves: 2, seed: rand() * 1e9 | 0 });
  const mid = fbm(S, { freq: 6, octaves: 4, seed: rand() * 1e9 | 0 });
  const stain = fbm(S, { freq: 3, octaves: 3, seed: rand() * 1e9 | 0 });
  const height = new Float32Array(S * S);
  const rough = new Float32Array(S * S);
  for (let i = 0; i < height.length; i++) {
    const stone = raw[i] > 0.1;
    height[i] = Math.min(bevel[i], raw[i] + 0.04) + (grit[i] - 0.5) * 0.05 + (mid[i] - 0.5) * 0.05 * (stone ? 1 : 0.3);
    rough[i] = stone ? 0.72 + grit[i] * 0.12 + (1 - bevel[i]) * 0.1 - Math.max(0, stain[i] - 0.6) * 0.3 : 0.97;
  }
  shade(c, (i, x, y, p) => {
    const stone = raw[i] > 0.1;
    let k = stone ? 0.8 + 0.28 * Math.min(1, bevel[i] / Math.max(0.3, raw[i])) : 0.9;
    k *= 0.86 + grit[i] * 0.24 + (mid[i] - 0.5) * 0.18;
    if (stain[i] > 0.55) k *= 1 - (stain[i] - 0.55) * 0.75;
    if (stone && mid[i] < 0.3) k *= 0.9 + mid[i] * 0.33;
    if (stone && hash2(x, y, 7) < 0.012) k *= 1.25; // mica sparkle / pale grains
    p[0] *= k; p[1] *= k; p[2] *= k;
  });
  // leaf debris + dirt specks
  const leaves = P.leaves ?? 22;
  const leafCols = ['#5a4430', '#6e5a40', '#463626', '#7a6448', '#4f4636', '#5f5a3e'];
  for (let i = 0; i < leaves; i++) {
    const x = rand() * S, y = rand() * S, len = S * (0.022 + rand() * 0.03);
    const ang = rand() * TAU, col = leafCols[(rand() * leafCols.length) | 0];
    wrapRect(S, x - len, y - len, len * 2, len * 2, (X, Y) => drawLeaf(g, X + len, Y + len, len, ang, col));
  }
  for (let i = 0; i < S * 0.4; i++) {
    g.fillStyle = `rgba(${40 + rand() * 40 | 0},${32 + rand() * 30 | 0},${22 + rand() * 20 | 0},${0.3 + rand() * 0.5})`;
    const r = 0.5 + rand() * S * 0.003; g.fillRect(rand() * S, rand() * S, r, r);
  }
  return { color: c, height, rough, normalStrength: P.normalStrength ?? 3.2, aoRadius: gap * 1.5, aoStrength: 3 };
}

/** Long light granite curb/border blocks (2 rows). Tile = 1 m. */
function cobbleBorder(S, rand) {
  const s = cobblestone(S, rand, { rows: 2, minLen: 1.0, varLen: 0.6, base: [170, 168, 162], leaves: 3, normalStrength: 2.4, gap: '#4a4640' });
  shade(s.color, (i, x, y, p) => { // granite speckle
    const h = hash2(x, y, 3);
    if (h < 0.05) { p[0] *= 0.55; p[1] *= 0.55; p[2] *= 0.55; } else if (h > 0.97) { p[0] = p[0] * 0.8 + 50; p[1] = p[1] * 0.8 + 50; p[2] = p[2] * 0.8 + 50; }
  });
  return s;
}

/** Old asphalt: aggregate speckle, tar patches, fine cracks. Tile = 4 m. */
function asphalt(S, rand) {
  const [c, g] = fill(S, '#4a4a4b');
  const n1 = fbm(S, { freq: 4, octaves: 5, seed: rand() * 1e9 | 0 });
  const grit = fbm(S, { freq: S / 4, octaves: 1, seed: rand() * 1e9 | 0 });
  const patch = fbm(S, { freq: 2, octaves: 3, seed: rand() * 1e9 | 0 });
  const height = new Float32Array(S * S); const rough = new Float32Array(S * S);
  shade(c, (i, x, y, p) => {
    const h = hash2(x, y, 11);
    let k = 0.8 + n1[i] * 0.35 + (grit[i] - 0.5) * 0.35;
    if (h < 0.06) k *= 1.35 + h * 3; else if (h > 0.95) k *= 0.6;
    const tar = patch[i] > 0.68;
    if (tar) k *= 0.72;
    p[0] *= k; p[1] *= k; p[2] *= k * 1.02;
    height[i] = grit[i] * 0.5 + (h < 0.06 ? 0.3 : 0) + n1[i] * 0.2 - (tar ? 0.05 : 0);
    rough[i] = tar ? 0.7 : 0.86 + grit[i] * 0.1;
  });
  // cracks
  g.strokeStyle = 'rgba(20,20,20,0.75)'; g.lineCap = 'round';
  const ch = makeCanvas(S); const cg = ctx2d(ch); cg.fillStyle = '#fff'; cg.fillRect(0, 0, S, S);
  cg.strokeStyle = '#000'; cg.lineCap = 'round';
  for (let k = 0; k < 6; k++) {
    let x = rand() * S, y = rand() * S, a = rand() * TAU;
    g.lineWidth = cg.lineWidth = Math.max(1, S * 0.003);
    g.beginPath(); cg.beginPath(); g.moveTo(x, y); cg.moveTo(x, y);
    for (let s = 0; s < 30; s++) {
      a += (rand() - 0.5) * 1.2; x += Math.cos(a) * S * 0.012; y += Math.sin(a) * S * 0.012;
      g.lineTo(x, y); cg.lineTo(x, y);
    }
    g.stroke(); cg.stroke();
  }
  const crack = readChannel(ch);
  for (let i = 0; i < height.length; i++) height[i] -= (1 - crack[i]) * 0.6;
  return { color: c, height, rough, normalStrength: 0.9, aoRadius: S / 200, aoStrength: 1.5 };
}

/** Dark soil with pebbles and leaf bits (planters). Tile = 1 m. */
function soil(S, rand) {
  const [c, g] = fill(S, '#4a3826');
  const n = fbm(S, { freq: 8, octaves: 5, seed: rand() * 1e9 | 0 });
  const height = new Float32Array(n);
  shade(c, (i, x, y, p) => { const k = 0.6 + n[i] * 0.7; p[0] *= k; p[1] *= k; p[2] *= k; });
  const hc = makeCanvas(S); const hg = ctx2d(hc); hg.fillStyle = '#000'; hg.fillRect(0, 0, S, S);
  for (let i = 0; i < 90; i++) {
    const x = rand() * S, y = rand() * S, r = S * (0.006 + rand() * 0.014); const v = 90 + rand() * 80 | 0;
    g.fillStyle = `rgb(${v},${v - 6},${v - 14})`; hg.fillStyle = '#fff';
    g.beginPath(); g.ellipse(x, y, r, r * 0.75, rand() * 3, 0, TAU); g.fill();
    hg.beginPath(); hg.ellipse(x, y, r, r * 0.75, 0, 0, TAU); hg.fill();
  }
  for (let i = 0; i < 10; i++) drawLeaf(g, rand() * S, rand() * S, S * 0.04, rand() * TAU, ['#6b4a2a', '#8a6a3a', '#5c6a3a'][i % 3]);
  const peb = blurField(readChannel(hc), S, 2, 1);
  for (let i = 0; i < height.length; i++) height[i] = height[i] * 0.4 + peb[i] * 0.6;
  return { color: c, height, rough: 0.95, normalStrength: 2.5 };
}

// ---------------------------------------------------------------------------------------------
// Buildings
// ---------------------------------------------------------------------------------------------

/** Neutral light plaster (tinted by material colour); blotches, sand grain, hairline cracks. Tile = 3 m. */
function plaster(S, rand) {
  const [c, g] = fill(S, '#f4f1ea');
  const blot = fbm(S, { freq: 3, octaves: 5, seed: rand() * 1e9 | 0 });
  const grain = fbm(S, { freq: S / 4, octaves: 2, seed: rand() * 1e9 | 0 });
  const streak = fbm(S, { freq: 6, octaves: 3, sx: 3, sy: 0.25, seed: rand() * 1e9 | 0 });
  const height = new Float32Array(S * S); const rough = new Float32Array(S * S);
  shade(c, (i, x, y, p) => {
    const k = 0.88 + blot[i] * 0.1 + (grain[i] - 0.5) * 0.035 - Math.max(0, streak[i] - 0.6) * 0.15;
    p[0] *= k; p[1] *= k * 0.995; p[2] *= k * 0.985;
    height[i] = grain[i] * 0.7 + blot[i] * 0.3;
    rough[i] = 0.82 + grain[i] * 0.15;
  });
  // hairline cracks + a couple of patched areas
  g.lineCap = 'round';
  for (let k = 0; k < 4; k++) {
    let x = rand() * S, y = rand() * S, a = rand() * TAU;
    g.strokeStyle = 'rgba(70,60,50,0.35)'; g.lineWidth = Math.max(0.7, S * 0.0015);
    g.beginPath(); g.moveTo(x, y);
    for (let s = 0; s < 18; s++) { a += (rand() - 0.5) * 1.1; x += Math.cos(a) * S * 0.01; y += Math.sin(a) * S * 0.01; g.lineTo(x, y); }
    g.stroke();
  }
  for (let k = 0; k < 2; k++) {
    const x = rand() * S * 0.8, y = rand() * S * 0.8, w = S * (0.08 + rand() * 0.12), h = S * (0.05 + rand() * 0.1);
    g.fillStyle = 'rgba(255,252,244,0.35)'; roundRectPath(g, x, y, w, h, S * 0.02); g.fill();
  }
  return { color: c, height, rough, normalStrength: 0.3, noAO: true };
}

/** Pale limestone for sills, cornices, door frames, fountain. Tile = 1 m. */
function stoneTrim(S, rand) {
  const [c] = fill(S, '#e3dccb');
  const n = fbm(S, { freq: 5, octaves: 5, seed: rand() * 1e9 | 0 });
  const grain = fbm(S, { freq: S / 5, octaves: 2, seed: rand() * 1e9 | 0 });
  const height = new Float32Array(S * S);
  shade(c, (i, x, y, p) => {
    const pit = hash2(x, y, 5) < 0.01;
    const k = (0.84 + n[i] * 0.16 + (grain[i] - 0.5) * 0.07) * (pit ? 0.7 : 1);
    p[0] *= k; p[1] *= k; p[2] *= k;
    height[i] = grain[i] * 0.5 + n[i] * 0.4 - (pit ? 0.3 : 0);
  });
  return { color: c, height, rough: 0.8, normalStrength: 1.6 };
}

/** Terracotta barrel roof tiles in overlapping rows, per-tile colour, moss & soot. Tile = 2 m. */
function roofTiles(S, rand) {
  const c = makeCanvas(S); const g = ctx2d(c);
  const img = g.createImageData(S, S); const d = img.data;
  const rows = 8, cols = 8, rowH = S / rows, tileW = S / cols;
  const seed = rand() * 1e6 | 0;
  const moss = fbm(S, { freq: 3, octaves: 4, seed: seed + 1 });
  const grit = fbm(S, { freq: S / 8, octaves: 2, seed: seed + 2 });
  const height = new Float32Array(S * S); const rough = new Float32Array(S * S);
  for (let y = 0; y < S; y++) {
    const row = Math.floor(y / rowH); const ty = (y - row * rowH) / rowH;
    const off = row % 2 ? tileW / 2 : 0;
    for (let x = 0; x < S; x++) {
      const i = y * S + x;
      const xx = (x + off) % S; const col = Math.floor(xx / tileW); const tx = (xx - col * tileW) / tileW;
      const r1 = hash2(col, row, seed), r2 = hash2(col + 99, row, seed);
      const arc = Math.sin(Math.PI * tx);
      const edge = Math.min(tx, 1 - tx) < 0.04 ? 0 : 1;
      const h = arc * 0.55 + ty * 0.45; // tiles rise toward their lower (overlapping) edge
      height[i] = h * edge + grit[i] * 0.04;
      // colour
      let R = 168 + r1 * 40, G = 82 + r2 * 28 + r1 * 10, B = 52 + r2 * 18;
      if (r1 > 0.86) { R *= 0.75; G *= 0.72; B *= 0.72; } // older darker tile
      let k = (0.62 + 0.38 * arc) * (0.55 + 0.45 * Math.min(1, ty * 2.2)) * (0.9 + grit[i] * 0.2);
      if (!edge) k *= 0.35;
      const m = clamp01((moss[i] - 0.6) * 3) * (0.4 + 0.6 * (1 - arc));
      R = lerp(R * k, 92 * k + 20, m); G = lerp(G * k, 98 * k + 20, m); B = lerp(B * k, 62 * k + 10, m);
      const j = i * 4; d[j] = R; d[j + 1] = G; d[j + 2] = B; d[j + 3] = 255;
      rough[i] = 0.7 + grit[i] * 0.2 + m * 0.1;
    }
  }
  g.putImageData(img, 0, 0);
  return { color: c, height, rough, normalStrength: 3.5, aoRadius: S / 80, aoStrength: 2.5 };
}

/** Window unit: painted wooden frame, 2x3 panes with sky/cloud reflections. Designed for a ~1x1.6 m quad. */
function windowTex(S, rand, P = {}) {
  const [c, g] = fill(S, P.frame ?? '#ece6d8');
  const [hc, hg] = fill(S, '#c8c8c8');
  const [rc, rg] = fill(S, '#a0a0a0'); // roughness canvas
  const [ec, eg] = fill(S, '#000');
  const m = S * 0.07, bar = S * 0.035;
  const gw = S - m * 2, gh = S - m * 2;
  const cols = 2, rows = 3;
  // frame shading / grime
  const n = fbm(S, { freq: 6, octaves: 3, seed: rand() * 1e9 | 0 });
  // outer frame bevel
  hg.fillStyle = '#ffffff'; hg.fillRect(m * 0.3, m * 0.3, S - m * 0.6, S - m * 0.6);
  hg.fillStyle = '#d8d8d8'; hg.fillRect(m, m, gw, gh);
  const paneW = (gw - bar * (cols - 1)) / cols, paneH = (gh - bar * (rows - 1)) / rows;
  for (let cx = 0; cx < cols; cx++) {
    for (let ry = 0; ry < rows; ry++) {
      const x = m + cx * (paneW + bar), y = m + ry * (paneH + bar);
      // glass: deep blue-grey with sky gradient + reflection streaks
      const grad = g.createLinearGradient(x, y, x, y + paneH);
      grad.addColorStop(0, '#6f8796'); grad.addColorStop(0.45, '#3c4c58'); grad.addColorStop(1, '#1e262e');
      g.fillStyle = grad; g.fillRect(x, y, paneW, paneH);
      g.save(); g.beginPath(); g.rect(x, y, paneW, paneH); g.clip();
      // reflected facade/cloud shapes
      g.fillStyle = 'rgba(240,220,190,0.18)';
      g.fillRect(x, y + paneH * (0.55 + rand() * 0.2), paneW, paneH);
      g.fillStyle = 'rgba(255,255,255,0.12)';
      for (let k = 0; k < 2; k++) {
        g.beginPath(); g.ellipse(x + rand() * paneW, y + rand() * paneH * 0.4, paneW * 0.5, paneH * 0.1, 0, 0, TAU); g.fill();
      }
      g.translate(x, y); g.rotate(-0.6);
      const sg = g.createLinearGradient(0, 0, paneW, 0);
      sg.addColorStop(0, 'rgba(255,255,255,0)'); sg.addColorStop(0.5, 'rgba(255,255,255,0.32)'); sg.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = sg; g.fillRect(-paneW * 0.2 + cx * paneW * 0.2, paneH * 0.1, paneW * 0.45, paneH * 2);
      g.fillRect(paneW * 0.45, paneH * 0.2, paneW * 0.12, paneH * 2);
      g.restore();
      // curtain hint
      g.fillStyle = 'rgba(230,222,205,0.22)';
      g.fillRect(cx === 0 ? x : x + paneW * 0.8, y, paneW * 0.2, paneH);
      // putty shadow line
      g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = Math.max(1, S * 0.004); g.strokeRect(x, y, paneW, paneH);
      hg.fillStyle = '#5a5a5a'; hg.fillRect(x, y, paneW, paneH);
      rg.fillStyle = '#0c0c0c'; rg.fillRect(x, y, paneW, paneH);
      // emissive interior (lit window at night): warm gradient + curtain + lamp glow
      const eg2 = eg.createRadialGradient(S * 0.5, S * 0.3, S * 0.05, S * 0.5, S * 0.4, S * 0.7);
      eg2.addColorStop(0, '#ffe2a8'); eg2.addColorStop(1, '#9a5a22');
      eg.fillStyle = eg2; eg.fillRect(x, y, paneW, paneH);
      eg.fillStyle = 'rgba(60,30,10,0.55)';
      eg.fillRect(cx === 0 ? x : x + paneW * 0.75, y, paneW * 0.25, paneH);
    }
  }
  // silhouette of a plant / person in some lit windows
  if (rand() < 0.6) {
    eg.fillStyle = 'rgba(40,20,8,0.6)';
    eg.beginPath(); eg.ellipse(S * (0.35 + rand() * 0.3), S * 0.75, S * 0.08, S * 0.18, 0, 0, TAU); eg.fill();
  }
  shade(c, (i, x, y, p) => {
    const k = 0.88 + n[i] * 0.14;
    p[0] *= k; p[1] *= k; p[2] *= k;
  });
  const height = blurField(readChannel(hc), S, S * 0.006, 2);
  return { color: c, height, rough: readChannel(rc), normalStrength: 2.5, emissive: ec, aoRadius: S * 0.02, aoStrength: 2 };
}

/** Louvred shutter (neutral light paint -> tint with material colour). Single unit, ~0.5x1.6 m. */
function shutter(S, rand) {
  const [c, g] = fill(S, '#e8e8e2');
  const [hc, hg] = fill(S, '#808080');
  const m = S * 0.08;
  const slats = 16; const sh = (S - m * 2) / slats;
  for (let k = 0; k < slats; k++) {
    const y = m + k * sh;
    const gr = g.createLinearGradient(0, y, 0, y + sh);
    gr.addColorStop(0, '#f6f6f2'); gr.addColorStop(0.7, '#c9c9c2'); gr.addColorStop(1, '#6e6e68');
    g.fillStyle = gr; g.fillRect(m, y, S - m * 2, sh);
    const hgr = hg.createLinearGradient(0, y, 0, y + sh);
    hgr.addColorStop(0, '#303030'); hgr.addColorStop(0.9, '#c0c0c0'); hgr.addColorStop(1, '#202020');
    hg.fillStyle = hgr; hg.fillRect(m, y, S - m * 2, sh);
  }
  // centre rail
  g.fillStyle = '#ecebe6'; g.fillRect(m, S * 0.48, S - m * 2, S * 0.04);
  hg.fillStyle = '#d0d0d0'; hg.fillRect(m, S * 0.48, S - m * 2, S * 0.04);
  hg.fillStyle = '#e0e0e0'; hg.fillRect(0, 0, S, m); hg.fillRect(0, S - m, S, m); hg.fillRect(0, 0, m, S); hg.fillRect(S - m, 0, m, S);
  const n = fbm(S, { freq: 5, octaves: 4, seed: rand() * 1e9 | 0 });
  const peel = fbm(S, { freq: 9, octaves: 3, seed: rand() * 1e9 | 0 });
  shade(c, (i, x, y, p) => {
    const k = 0.82 + n[i] * 0.2;
    if (peel[i] > 0.86) { p[0] = 175; p[1] = 160; p[2] = 140; } // bare wood where paint peeled
    p[0] *= k; p[1] *= k; p[2] *= k;
  });
  // Peeled spots stay brownish after tint because the tint multiplies a dark value.
  return { color: c, height: blurField(readChannel(hc), S, 1, 1), rough: 0.7, normalStrength: 2.2 };
}

/** Panelled double door. P.wood = base colour. Single unit, ~1.2x2.4 m. */
function door(S, rand, P = {}) {
  const base = hexToRgb(P.wood ?? '#6a4428');
  const [c, g] = fill(S, '#000');
  const grain = fbm(S, { freq: 3, octaves: 5, sx: 12, sy: 0.4, seed: rand() * 1e9 | 0 });
  const fine = fbm(S, { freq: 8, octaves: 2, sx: 16, sy: 0.3, seed: rand() * 1e9 | 0 });
  const [hc, hg] = fill(S, '#9a9a9a');
  // panels: two leaves, each with 2 raised panels (top tall, bottom short)
  const m = S * 0.06, mid = S * 0.02;
  const leafW = (S - m * 2 - mid) / 2;
  const panels = [];
  for (let l = 0; l < 2; l++) {
    const x = m + l * (leafW + mid);
    panels.push([x + leafW * 0.14, S * 0.1, leafW * 0.72, S * 0.46]);
    panels.push([x + leafW * 0.14, S * 0.64, leafW * 0.72, S * 0.26]);
  }
  for (const [x, y, w, h] of panels) {
    hg.fillStyle = '#3a3a3a'; hg.fillRect(x - 4, y - 4, w + 8, h + 8);
    hg.fillStyle = '#e8e8e8'; hg.fillRect(x + w * 0.1, y + h * 0.06, w * 0.8, h * 0.88);
  }
  hg.fillStyle = '#202020'; hg.fillRect(m + leafW, 0, mid, S); // centre seam
  hg.fillStyle = '#ffffff'; hg.fillRect(0, 0, m, S); hg.fillRect(S - m, 0, m, S); hg.fillRect(0, 0, S, m * 0.7);
  const hraw = readChannel(hc);
  const height = blurField(hraw, S, S * 0.008, 2);
  shade(c, (i, x, y, p) => {
    const k = 0.62 + grain[i] * 0.45 + (fine[i] - 0.5) * 0.3;
    const sh = 0.75 + height[i] * 0.35;
    p[0] = base[0] * k * sh; p[1] = base[1] * k * sh; p[2] = base[2] * k * sh; p[3] = 255;
  });
  for (let i = 0; i < height.length; i++) height[i] += fine[i] * 0.03;
  const metal = new Float32Array(S * S);
  // brass knobs + keyhole plate
  for (const kx of [m + leafW - S * 0.05, m + leafW + mid + S * 0.05]) {
    const ky = S * 0.58, r = S * 0.022;
    const gr = g.createRadialGradient(kx - r * 0.3, ky - r * 0.3, 1, kx, ky, r);
    gr.addColorStop(0, '#fff1b0'); gr.addColorStop(0.5, '#c89a3a'); gr.addColorStop(1, '#5a3c10');
    g.fillStyle = gr; g.beginPath(); g.arc(kx, ky, r, 0, TAU); g.fill();
    for (let y = Math.floor(ky - r); y < ky + r; y++) for (let x = Math.floor(kx - r); x < kx + r; x++) {
      if ((x - kx) ** 2 + (y - ky) ** 2 < r * r) { const i = y * S + x; metal[i] = 1; height[i] = 1.3; }
    }
  }
  const rough = new Float32Array(S * S);
  for (let i = 0; i < rough.length; i++) rough[i] = metal[i] ? 0.3 : 0.6 + fine[i] * 0.25;
  // scuffs near bottom
  g.fillStyle = 'rgba(30,20,10,0.25)'; g.fillRect(0, S * 0.93, S, S * 0.07);
  return { color: c, height, rough, metal, normalStrength: 2.8, aoRadius: S * 0.015 };
}

/** Horizontal wood planks (café tables, benches, crates). Tile = 1 m. */
function woodPlanks(S, rand, P = {}) {
  const base = hexToRgb(P.wood ?? '#8a5a34');
  const planks = 5, ph = S / planks;
  const grain = fbm(S, { freq: 3, octaves: 5, sx: 0.4, sy: 14, seed: rand() * 1e9 | 0 });
  const knots = fbm(S, { freq: 14, octaves: 2, seed: rand() * 1e9 | 0 });
  const tints = Array.from({ length: planks }, () => 0.8 + rand() * 0.35);
  const c = makeCanvas(S); const height = new Float32Array(S * S); const rough = new Float32Array(S * S);
  ctx2d(c).fillRect(0, 0, S, S);
  shade(c, (i, x, y, p) => {
    const pl = Math.floor(y / ph); const ty = (y - pl * ph) / ph;
    const seam = ty < 0.04 || ty > 0.96;
    const k = tints[pl] * (0.6 + grain[i] * 0.5) * (knots[i] > 0.93 ? 0.75 : 1) * (seam ? 0.35 : 1);
    p[0] = base[0] * k; p[1] = base[1] * k; p[2] = base[2] * k; p[3] = 255;
    height[i] = seam ? 0 : 0.7 + grain[i] * 0.1;
    rough[i] = 0.6 + grain[i] * 0.3;
  });
  return { color: c, height: blurField(height, S, 1, 1), rough, normalStrength: 2.5 };
}

// ---------------------------------------------------------------------------------------------
// Metal / props
// ---------------------------------------------------------------------------------------------

/** Brushed galvanised steel (poles, railings). Streaks run along V. Tile = 1 m. */
function brushedMetal(S, rand) {
  const [c] = fill(S, '#b9bdc0');
  const st = fbm(S, { freq: 2, octaves: 6, sx: 40, sy: 0.5, gain: 0.6, seed: rand() * 1e9 | 0 });
  const blot = fbm(S, { freq: 3, octaves: 4, seed: rand() * 1e9 | 0 });
  const rough = new Float32Array(S * S);
  shade(c, (i, x, y, p) => {
    const k = 0.9 + st[i] * 0.1 + (blot[i] - 0.5) * 0.12;
    p[0] *= k; p[1] *= k; p[2] *= k;
    rough[i] = 0.34 + st[i] * 0.08 + Math.max(0, blot[i] - 0.6) * 0.4;
  });
  return { color: c, height: st, rough, metal: 1, normalStrength: 0.4 };
}

/** Painted metal with chips and rust (bollards, lantern frames, benches). P.paint colour. Tile = 1 m. */
function paintedMetal(S, rand, P = {}) {
  const [c] = fill(S, P.paint ?? '#4b3a2b');
  const n = fbm(S, { freq: 4, octaves: 4, seed: rand() * 1e9 | 0 });
  const chip = fbm(S, { freq: 12, octaves: 3, seed: rand() * 1e9 | 0 });
  const rust = fbm(S, { freq: 5, octaves: 4, sx: 1, sy: 0.6, seed: rand() * 1e9 | 0 });
  const height = new Float32Array(S * S); const rough = new Float32Array(S * S); const metal = new Float32Array(S * S);
  shade(c, (i, x, y, p) => {
    const chipped = chip[i] > 0.92;
    const r = clamp01((rust[i] - 0.8) * 4) * 0.8;
    const k = 0.85 + n[i] * 0.2;
    if (chipped) { p[0] = 150; p[1] = 150; p[2] = 150; metal[i] = 0.9; rough[i] = 0.35; height[i] = 0.2; }
    else { p[0] *= k; p[1] *= k; p[2] *= k; metal[i] = 0.2; rough[i] = 0.42 + n[i] * 0.15; height[i] = 0.5; }
    p[0] = lerp(p[0], 120, r); p[1] = lerp(p[1], 62, r); p[2] = lerp(p[2], 30, r);
    if (r > 0) { rough[i] = lerp(rough[i], 0.9, r); metal[i] *= 1 - r; height[i] += r * 0.1 * n[i]; }
  });
  return { color: c, height: blurField(height, S, 1, 1), rough, metal, normalStrength: 1.8 };
}

/** Dark smooth fibre-concrete planter (like the reference's black pot). Tile = 1 m. */
function planter(S, rand) {
  const [c] = fill(S, '#3a3b3c');
  const n = fbm(S, { freq: 5, octaves: 5, seed: rand() * 1e9 | 0 });
  const drip = fbm(S, { freq: 6, octaves: 3, sx: 4, sy: 0.15, seed: rand() * 1e9 | 0 });
  const grain = fbm(S, { freq: S / 6, octaves: 1, seed: rand() * 1e9 | 0 });
  const rough = new Float32Array(S * S);
  shade(c, (i, x, y, p) => {
    const lime = Math.max(0, drip[i] - 0.62) * 1.2 * (y / S);
    const k = 0.85 + n[i] * 0.2 + (grain[i] - 0.5) * 0.08;
    p[0] = p[0] * k + lime * 90; p[1] = p[1] * k + lime * 88; p[2] = p[2] * k + lime * 82;
    rough[i] = 0.62 + n[i] * 0.15 + lime * 0.3;
  });
  return { color: c, height: grain, rough, normalStrength: 0.2 };
}

/** Olive bark: vertical twisting fissures, grey-brown with pale lichen. Tile = 1 m around trunk. */
function bark(S, rand) {
  const seed = rand() * 1e9 | 0;
  const fis = fbm(S, { freq: 3, octaves: 5, sx: 3, sy: 0.6, seed });
  const n = fbm(S, { freq: 6, octaves: 4, seed: seed + 1 });
  const lich = fbm(S, { freq: 4, octaves: 4, seed: seed + 2 });
  const height = new Float32Array(S * S);
  for (let i = 0; i < height.length; i++) {
    const r = 1 - Math.abs(fis[i] * 2 - 1); // ridged
    height[i] = Math.pow(r, 1.6) * 0.8 + n[i] * 0.2;
  }
  const c = makeCanvas(S); ctx2d(c).fillRect(0, 0, S, S);
  const rough = new Float32Array(S * S);
  shade(c, (i, x, y, p) => {
    const h = height[i]; const k = 0.35 + h * 0.75;
    let R = 108 * k, G = 98 * k, B = 86 * k;
    const l = clamp01((lich[i] - 0.66) * 4) * h;
    R = lerp(R, 158, l); G = lerp(G, 166, l); B = lerp(B, 140, l);
    p[0] = R; p[1] = G; p[2] = B; p[3] = 255;
    rough[i] = 0.85 + (1 - h) * 0.15;
  });
  return { color: c, height, rough, normalStrength: 5, aoRadius: S / 60, aoStrength: 3 };
}

/** Olive leaf card: twigs with slim silvery-green lanceolate leaves. Alpha-cut (alphaMap). Not tileable. */
function oliveLeaves(S, rand) {
  const [c, g] = fill(S, '#4d5a34');
  const [ac, ag] = fill(S, '#000');
  const [hc, hg] = fill(S, '#000');
  const tops = ['#4a5733', '#56643a', '#404e2e', '#5e6c40'];
  const unders = ['#8c987c', '#98a28a', '#828f72'];
  const twigs = 9 + (rand() * 4 | 0);
  const drawBoth = (fn) => { fn(g, false); fn(ag, true); fn(hg, true); };
  for (let t = 0; t < twigs; t++) {
    let x = S * (0.35 + rand() * 0.3), y = S * (0.8 + rand() * 0.15);
    let a = -Math.PI / 2 + (rand() - 0.5) * 2.6;
    const steps = 18 + (rand() * 10 | 0); const step = S * 0.03;
    const pts = [];
    for (let s = 0; s < steps; s++) {
      a += (rand() - 0.5) * 0.35; x += Math.cos(a) * step; y += Math.sin(a) * step;
      if (x < S * 0.04 || x > S * 0.96 || y < S * 0.04 || y > S * 0.96) break;
      pts.push([x, y, a]);
    }
    // twig
    drawBoth((G, mask) => {
      G.strokeStyle = mask ? '#fff' : '#4a4034'; G.lineWidth = Math.max(1, S * 0.006); G.lineCap = 'round';
      G.beginPath(); pts.forEach(([px, py], k) => (k ? G.lineTo(px, py) : G.moveTo(px, py))); G.stroke();
    });
    for (const [px, py, pa] of pts) {
      for (const side of [-1, 1]) {
        if (rand() < 0.15) continue;
        const la = pa + side * (0.5 + rand() * 0.5);
        const len = S * (0.075 + rand() * 0.045);
        const cx = px + Math.cos(la) * len * 0.5, cy = py + Math.sin(la) * len * 0.5;
        const under = rand() < 0.28;
        const col = under ? unders[(rand() * unders.length) | 0] : tops[(rand() * tops.length) | 0];
        drawLeaf(g, cx, cy, len, la, col, under ? 'rgba(200,210,190,0.5)' : 'rgba(30,40,20,0.45)', 0.16);
        drawLeaf(ag, cx, cy, len, la, '#fff', 'rgba(255,255,255,1)', 0.16);
        drawLeaf(hg, cx, cy, len, la, '#fff', 'rgba(255,255,255,1)', 0.16);
      }
    }
  }
  const height = blurField(readChannel(hc), S, S * 0.004, 2);
  return { color: c, alpha: ac, height, rough: 0.6, normalStrength: 2, noAO: true };
}

/** Striped canvas cloth for awnings/umbrellas. P.a / P.b stripe colours. Stripes along U. Tile = 1.5 m. */
function awning(S, rand, P = {}) {
  const A = hexToRgb(P.a ?? '#b23a2e'), B = hexToRgb(P.b ?? '#efe6d2');
  const stripes = P.stripes ?? 8;
  const weave = fbm(S, { freq: S / 4, octaves: 1, seed: rand() * 1e9 | 0 });
  const dirt = fbm(S, { freq: 3, octaves: 4, seed: rand() * 1e9 | 0 });
  const c = makeCanvas(S); ctx2d(c).fillRect(0, 0, S, S);
  const height = new Float32Array(S * S);
  const wf = S / 3; // weave frequency
  shade(c, (i, x, y, p) => {
    const s = Math.floor((x / S) * stripes) % 2;
    const col = s ? B : A;
    const w = (Math.sin(x / S * wf * TAU) * Math.sin(y / S * wf * TAU)) * 0.5 + 0.5;
    const fade = 1.05 - (1 - y / S) * 0.1; // sun-bleached top
    const k = (0.88 + w * 0.12 + (weave[i] - 0.5) * 0.08) * fade * (1 - Math.max(0, dirt[i] - 0.65) * 0.5);
    p[0] = Math.min(255, col[0] * k); p[1] = Math.min(255, col[1] * k); p[2] = Math.min(255, col[2] * k); p[3] = 255;
    height[i] = w * 0.6 + weave[i] * 0.4;
  });
  return { color: c, height, rough: 0.92, normalStrength: 1.2 };
}

/** Generic woven fabric (neutral light -> tint via colour). Tile = 0.5 m. */
function fabric(S, rand) {
  const weave = fbm(S, { freq: S / 4, octaves: 1, seed: rand() * 1e9 | 0 });
  const n = fbm(S, { freq: 4, octaves: 4, seed: rand() * 1e9 | 0 });
  const c = makeCanvas(S); ctx2d(c).fillRect(0, 0, S, S);
  const height = new Float32Array(S * S);
  const cs = 4; // basket-weave thread cell in px
  shade(c, (i, x, y, p) => {
    const cx = Math.floor(x / cs), cy = Math.floor(y / cs);
    const horiz = (cx + cy) & 1;
    const prof = Math.sin(Math.PI * (((horiz ? y : x) % cs) + 0.5) / cs);
    const w = prof * 0.8 + (horiz ? 0.2 : 0);
    const k = (0.86 + w * 0.1 + weave[i] * 0.05) * (0.95 + n[i] * 0.07);
    p[0] = 235 * k; p[1] = 235 * k; p[2] = 235 * k; p[3] = 255;
    height[i] = w;
  });
  return { color: c, height, rough: 0.9, normalStrength: 0.8, noAO: true };
}

/** Pebble-grain leather with stitching (scooter seat, bags). Tile = 0.5 m. */
function leather(S, rand, P = {}) {
  const base = hexToRgb(P.base ?? '#232836');
  const cell = fbm(S, { freq: S / 14, octaves: 2, seed: rand() * 1e9 | 0 });
  const n = fbm(S, { freq: 4, octaves: 4, seed: rand() * 1e9 | 0 });
  const height = new Float32Array(S * S);
  for (let i = 0; i < height.length; i++) height[i] = 1 - Math.abs(cell[i] * 2 - 1);
  const c = makeCanvas(S); const g = ctx2d(c); g.fillRect(0, 0, S, S);
  const rough = new Float32Array(S * S);
  shade(c, (i, x, y, p) => {
    const k = (0.9 + height[i] * 0.12) * (0.9 + n[i] * 0.2);
    p[0] = base[0] * k; p[1] = base[1] * k; p[2] = base[2] * k; p[3] = 255;
    rough[i] = 0.45 + (1 - height[i]) * 0.2 + (n[i] > 0.7 ? -0.1 : 0); // worn shiny spots
  });
  for (let i = 0; i < height.length; i++) height[i] *= 0.6;
  g.strokeStyle = 'rgba(200,195,180,0.55)'; g.lineWidth = Math.max(1, S * 0.006); g.setLineDash([S * 0.02, S * 0.014]);
  for (const y of [S * 0.1, S * 0.9]) { g.beginPath(); g.moveTo(0, y); g.lineTo(S, y); g.stroke(); }
  return { color: c, height, rough, normalStrength: 0.9 };
}

/** Tyre tread blocks. Tread runs along U (wrap around the wheel). Tile = one tyre circumference segment. */
function tire(S, rand) {
  const [c, g] = fill(S, '#1b1b1c');
  const [hc, hg] = fill(S, '#000');
  const blocks = 16;
  for (let b = 0; b < blocks; b++) {
    const x = (b / blocks) * S;
    for (const [y0, y1, sh] of [[0.12, 0.45, 0], [0.55, 0.88, 0.5]]) {
      const xx = x + sh * S / blocks;
      wrapRect(S, xx, y0 * S, S / blocks * 0.7, (y1 - y0) * S, (X, Y) => {
        hg.fillStyle = '#fff'; hg.fillRect(X, Y, S / blocks * 0.7, (y1 - y0) * S);
        g.fillStyle = '#232324'; g.fillRect(X, Y, S / blocks * 0.7, (y1 - y0) * S);
      });
    }
  }
  const n = fbm(S, { freq: 8, octaves: 3, seed: rand() * 1e9 | 0 });
  const height = blurField(readChannel(hc), S, 1.5, 1);
  shade(c, (i, x, y, p) => { const k = 0.85 + n[i] * 0.25; p[0] *= k; p[1] *= k; p[2] *= k; });
  return { color: c, height, rough: 0.9, normalStrength: 3 };
}

/** Very subtle orange-peel / micro noise for glossy paint (normal only matters). */
function paintFlake(S, rand) {
  const [c] = fill(S, '#ffffff');
  const n = fbm(S, { freq: S / 16, octaves: 2, seed: rand() * 1e9 | 0 });
  return { color: c, height: n, rough: 1, normalStrength: 0.15, noAO: true };
}

/** Subtle skin mottling + pores (neutral -> tint). */
function skin(S, rand) {
  const [c] = fill(S, '#ffffff');
  const n = fbm(S, { freq: 4, octaves: 4, seed: rand() * 1e9 | 0 });
  const pores = fbm(S, { freq: S / 6, octaves: 1, seed: rand() * 1e9 | 0 });
  const rough = new Float32Array(S * S);
  shade(c, (i, x, y, p) => {
    const k = 0.92 + n[i] * 0.08;
    p[0] = 255 * k; p[1] = 248 * k - n[i] * 8; p[2] = 245 * k - n[i] * 8;
    rough[i] = 0.55 + pores[i] * 0.15;
  });
  return { color: c, height: pores, rough, normalStrength: 0.1, noAO: true };
}

export const GENERATORS = {
  cobblestone: { fn: cobblestone, scale: 1 },
  cobble_border: { fn: cobbleBorder, scale: 0.5 },
  asphalt: { fn: asphalt, scale: 1 },
  soil: { fn: soil, scale: 0.5 },
  plaster: { fn: plaster, scale: 1 },
  stone_trim: { fn: stoneTrim, scale: 0.5 },
  roof_tiles: { fn: roofTiles, scale: 1 },
  window: { fn: windowTex, scale: 0.5 },
  shutter: { fn: shutter, scale: 0.5 },
  door_wood: { fn: door, scale: 0.5, params: { wood: '#6a4428' } },
  door_green: { fn: door, scale: 0.5, params: { wood: '#3f5a44' } },
  door_blue: { fn: door, scale: 0.5, params: { wood: '#3c5268' } },
  wood: { fn: woodPlanks, scale: 0.5 },
  wood_dark: { fn: woodPlanks, scale: 0.5, params: { wood: '#4e3220' } },
  metal_brushed: { fn: brushedMetal, scale: 0.5 },
  metal_painted: { fn: paintedMetal, scale: 0.5 },
  metal_painted_dark: { fn: paintedMetal, scale: 0.5, params: { paint: '#24262a' } },
  metal_painted_green: { fn: paintedMetal, scale: 0.5, params: { paint: '#2f4a3a' } },
  planter: { fn: planter, scale: 0.5 },
  bark: { fn: bark, scale: 0.5 },
  olive_leaves: { fn: oliveLeaves, scale: 1, noWrap: true },
  awning_red: { fn: awning, scale: 0.5, params: { a: '#b23a2e' } },
  awning_green: { fn: awning, scale: 0.5, params: { a: '#3e6b4a' } },
  awning_blue: { fn: awning, scale: 0.5, params: { a: '#2f5a8a' } },
  awning_ochre: { fn: awning, scale: 0.5, params: { a: '#c98a2e' } },
  fabric: { fn: fabric, scale: 0.5 },
  leather: { fn: leather, scale: 0.5 },
  leather_brown: { fn: leather, scale: 0.5, params: { base: '#5a3a22' } },
  tire: { fn: tire, scale: 0.5 },
  paint_flake: { fn: paintFlake, scale: 0.25 },
  skin: { fn: skin, scale: 0.25 },
};

/** Builds THREE textures for a generator at size S. */
export function buildTextureSet(name, S) {
  const gen = GENERATORS[name];
  if (!gen) return null;
  const rand = mulberry32(hashStr(name));
  const surf = gen.fn(S, rand, gen.params || {});
  const wrap = gen.noWrap ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  const mk = (canvas, srgb) => {
    const t = new THREE.CanvasTexture(canvas);
    t.wrapS = t.wrapT = wrap;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.name = name;
    return t;
  };
  const set = { name, size: S };
  set.map = mk(surf.color, true);
  if (surf.height) set.normalMap = mk(heightToNormal(surf.height, S, surf.normalStrength ?? 2), false);
  const ao = surf.ao ?? (surf.height && !surf.noAO ? cavityAO(surf.height, S, surf.aoRadius ?? S / 100, surf.aoStrength ?? 2) : 1);
  set.ormMap = mk(packORM(S, ao, surf.rough ?? 0.8, surf.metal ?? 0), false);
  set.hasAO = ao !== 1;
  set.hasMetal = surf.metal != null && surf.metal !== 0;
  if (surf.alpha) set.alphaMap = mk(surf.alpha, false);
  if (surf.emissive) set.emissiveMap = mk(surf.emissive, true);
  return set;
}

/** Small warm town-ish equirect environment used as a fallback envMap for reflective materials. */
export function makeFallbackEnvCanvas() {
  const W = 256, H = 128; const c = makeCanvas(W, H); const g = ctx2d(c);
  const sky = g.createLinearGradient(0, 0, 0, H / 2);
  sky.addColorStop(0, '#7fa6c9'); sky.addColorStop(0.7, '#d8d6c8'); sky.addColorStop(1, '#f6dcae');
  g.fillStyle = sky; g.fillRect(0, 0, W, H / 2);
  g.fillStyle = '#fff2d0'; g.beginPath(); g.arc(W * 0.3, H * 0.18, 6, 0, TAU); g.fill();
  const rand = mulberry32(42);
  const pal = ['#efe3c8', '#e6c08a', '#e7b49c', '#efe0a0', '#c9d6b4'];
  let x = 0;
  while (x < W) {
    const w = 10 + rand() * 22, h = 12 + rand() * 18;
    g.fillStyle = pal[(rand() * pal.length) | 0]; g.fillRect(x, H / 2 - h, w, h);
    g.fillStyle = '#9a4c30'; g.fillRect(x, H / 2 - h - 3, w, 3);
    x += w;
  }
  const gr = g.createLinearGradient(0, H / 2, 0, H);
  gr.addColorStop(0, '#8d8779'); gr.addColorStop(1, '#4a463e');
  g.fillStyle = gr; g.fillRect(0, H / 2, W, H / 2);
  return c;
}
