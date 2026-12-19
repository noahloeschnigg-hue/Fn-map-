// Fallback floating damage numbers (DOM overlay in #ui). Disabled automatically when the `ui` service
// says it draws its own (`ui.damageNumbers === true`) or via combat.setDamageNumbers(false).
import * as THREE from 'three';

const CSS = `
.vx-dmg-layer{position:absolute;inset:0;pointer-events:none;overflow:hidden;z-index:3;font-family:'Trebuchet MS','Segoe UI',system-ui,sans-serif}
.vx-dmg{position:absolute;left:0;top:0;font-weight:900;white-space:nowrap;will-change:transform,opacity;
  color:#fff;text-shadow:0 2px 0 rgba(40,20,10,.85),0 0 6px rgba(0,0,0,.55);letter-spacing:.5px}
.vx-dmg.light{color:#ffe7a8;text-shadow:0 2px 0 #6b3a0c,0 0 10px rgba(255,170,60,.85)}
.vx-dmg.physical{color:#fff8ee}
.vx-dmg.crit{color:#ffd23f;text-shadow:0 3px 0 #7a2c00,0 0 14px rgba(255,120,20,.95)}
.vx-dmg.dot{font-weight:700;opacity:.9}
.vx-dmg.player{color:#ff5a4a;text-shadow:0 2px 0 #3a0605,0 0 8px rgba(255,40,20,.7)}
.vx-dmg.label{color:#bfe3ff;font-size:15px!important;text-shadow:0 2px 0 #102040,0 0 8px rgba(90,160,255,.8)}
`;

export class DamageNumbers {
  constructor(game, max = 48) {
    this.game = game;
    this.enabled = true;
    this.items = [];
    this.layer = null;
    this.max = max;
    this._v = new THREE.Vector3();
  }

  _ensure() {
    if (this.layer || !this.game.ui) return !!this.layer;
    if (!document.getElementById('vx-dmg-style')) {
      const s = document.createElement('style'); s.id = 'vx-dmg-style'; s.textContent = CSS; document.head.appendChild(s);
    }
    this.layer = document.createElement('div'); this.layer.className = 'vx-dmg-layer';
    this.game.ui.appendChild(this.layer);
    return true;
  }

  /** spawn(position, text|number, {crit, type:'light'|'physical', dot, player, label}) */
  spawn(pos, value, o = {}) {
    if (!this.enabled || !pos || !this._ensure()) return;
    let it = this.items.find((x) => !x.alive);
    if (!it) {
      if (this.items.length < this.max) { it = { el: document.createElement('div') }; this.layer.appendChild(it.el); this.items.push(it); }
      else it = this.items.reduce((a, b) => (a.age > b.age ? a : b));
    }
    it.alive = true; it.age = 0;
    it.life = o.crit ? 1.15 : o.dot ? 0.7 : 0.9;
    it.pos = new THREE.Vector3(pos.x, pos.y, pos.z);
    it.vx = (Math.random() - 0.5) * (o.dot ? 30 : 70);
    it.vy = -(o.crit ? 120 : o.dot ? 55 : 90);
    it.crit = !!o.crit;
    const size = o.label ? 15 : o.crit ? 34 : o.dot ? 15 : 22;
    it.el.className = 'vx-dmg ' + [o.type || 'physical', o.crit ? 'crit' : '', o.dot ? 'dot' : '', o.player ? 'player' : '', o.label ? 'label' : ''].join(' ');
    it.el.style.fontSize = size + 'px';
    it.el.textContent = typeof value === 'number' ? String(Math.max(1, Math.round(value))) + (o.crit ? '!' : '') : String(value);
    it.el.style.display = 'block';
    it.ox = 0; it.oy = 0;
  }

  update(dt) {
    if (!this.layer) return;
    const cam = this.game.camera;
    const w = this.layer.clientWidth || window.innerWidth, h = this.layer.clientHeight || window.innerHeight;
    for (const it of this.items) {
      if (!it.alive) continue;
      it.age += dt;
      if (it.age >= it.life || !cam || !this.enabled) { it.alive = false; it.el.style.display = 'none'; continue; }
      it.ox += it.vx * dt; it.oy += it.vy * dt; it.vy += 160 * dt; it.vx *= Math.exp(-dt * 3);
      const p = this._v.copy(it.pos).project(cam);
      if (p.z > 1 || p.z < -1) { it.el.style.opacity = '0'; continue; }
      const x = (p.x * 0.5 + 0.5) * w + it.ox, y = (-p.y * 0.5 + 0.5) * h + it.oy;
      const k = it.age / it.life;
      const pop = k < 0.12 ? 0.4 + (k / 0.12) * (it.crit ? 1.15 : 0.85) : 1.25 - Math.min(0.25, (k - 0.12) * 1.2);
      const scale = pop * (it.crit ? 1.05 : 1);
      it.el.style.opacity = String(k > 0.65 ? 1 - (k - 0.65) / 0.35 : 1);
      it.el.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) translate(-50%,-50%) scale(${scale.toFixed(3)})`;
    }
  }

  clear() { for (const it of this.items) { it.alive = false; it.el.style.display = 'none'; } }
  dispose() { this.layer?.remove(); this.layer = null; this.items = []; }
}
