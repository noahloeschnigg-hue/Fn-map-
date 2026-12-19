// Canvas-texture sprites: name tags, interaction prompts and speech bubbles (German text).
import * as THREE from 'three';

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y); ctx.closePath();
}

function spriteFrom(canvas, worldW) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const m = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, depthTest: true, toneMapped: false, fog: false });
  const s = new THREE.Sprite(m);
  s.scale.set(worldW, worldW * canvas.height / canvas.width, 1);
  s.renderOrder = 20;
  return s;
}

/** Name tag: name + title, with a small gold accent. */
export function nameTag(name, title, accent = '#f2c27b') {
  const c = document.createElement('canvas'); c.width = 512; c.height = 136;
  const g = c.getContext('2d');
  g.font = '600 46px Georgia, "Times New Roman", serif';
  const w = Math.max(g.measureText(name).width, 200) + 70;
  const x = (512 - w) / 2;
  g.fillStyle = 'rgba(20, 16, 24, 0.62)'; roundRect(g, x, 8, w, 120, 26); g.fill();
  g.strokeStyle = accent; g.lineWidth = 3; roundRect(g, x + 3, 11, w - 6, 114, 23); g.stroke();
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = '#fff6e4'; g.fillText(name, 256, 54);
  g.font = 'italic 28px Georgia, serif'; g.fillStyle = accent; g.fillText(title, 256, 98);
  return spriteFrom(c, 1.55);
}

/** Interaction prompt "[E] Sprechen". */
export function promptTag(text) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 96;
  const g = c.getContext('2d');
  g.font = '700 40px system-ui, sans-serif';
  const w = g.measureText(text).width + 60;
  g.fillStyle = 'rgba(242, 194, 123, 0.92)'; roundRect(g, (512 - w) / 2, 12, w, 72, 36); g.fill();
  g.fillStyle = '#231a12'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 256, 49);
  return spriteFrom(c, 1.25);
}

/** Speech bubble; returns sprite with a `setText(text)` method. */
export function speechBubble() {
  const c = document.createElement('canvas'); c.width = 768; c.height = 256;
  const s = spriteFrom(c, 2.4);
  s.center.set(0.5, 0);
  s.setText = (text) => {
    const g = c.getContext('2d');
    g.clearRect(0, 0, c.width, c.height);
    g.font = '500 38px system-ui, sans-serif';
    // wrap
    const words = String(text).split(/\s+/); const lines = []; let line = '';
    for (const w of words) { const t = line ? line + ' ' + w : w; if (g.measureText(t).width > 640 && line) { lines.push(line); line = w; } else line = t; }
    if (line) lines.push(line);
    const L = lines.slice(0, 3);
    const tw = Math.max(...L.map((l) => g.measureText(l).width)) + 64, th = L.length * 48 + 40;
    const x = (c.width - tw) / 2, y = c.height - th - 34;
    g.fillStyle = 'rgba(255, 250, 240, 0.95)'; roundRect(g, x, y, tw, th, 28); g.fill();
    g.beginPath(); g.moveTo(c.width / 2 - 18, y + th - 1); g.lineTo(c.width / 2, c.height - 6); g.lineTo(c.width / 2 + 18, y + th - 1); g.fill();
    g.fillStyle = '#2a1f18'; g.textAlign = 'center'; g.textBaseline = 'middle';
    L.forEach((l, i) => g.fillText(l, c.width / 2, y + 44 + i * 48));
    s.material.map.needsUpdate = true;
  };
  return s;
}

export function disposeSprite(s) { s.material.map?.dispose(); s.material.dispose(); }
