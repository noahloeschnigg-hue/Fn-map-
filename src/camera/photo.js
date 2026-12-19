// Photo mode: pauses the game, free-fly camera with FOV / roll / depth of field / filters / grid,
// hides the HUD (ui:hide) and saves PNG screenshots.
import * as THREE from 'three';
import { BokehPass } from 'three/addons/postprocessing/BokehPass.js';
import { clamp, damp, dampAngle } from './math.js';

const FILTERS = [
  { id: 'none', name: 'Natürlich', grade: null },
  { id: 'golden', name: 'Goldene Stunde', grade: { saturation: 1.15, tint: [1.08, 0.98, 0.84], contrast: 1.08, vignette: 0.45 } },
  { id: 'vintage', name: 'Vintage 1962', grade: { saturation: 0.72, tint: [1.06, 1.0, 0.86], contrast: 0.92, lift: [0.05, 0.04, 0.02], vignette: 0.6, grain: 0.07 } },
  { id: 'noir', name: 'Noir', grade: { saturation: 0, contrast: 1.35, vignette: 0.75, grain: 0.08 } },
  { id: 'cool', name: 'Blaue Stunde', grade: { saturation: 0.95, tint: [0.88, 0.96, 1.1], contrast: 1.05, vignette: 0.4 } },
  { id: 'vivid', name: 'Postkarte', grade: { saturation: 1.35, vibrance: 0.3, contrast: 1.12, vignette: 0.3 } },
];
const DOF_LEVELS = [
  { name: 'Aus', aperture: 0 },
  { name: 'Leicht', aperture: 0.0025 },
  { name: 'Mittel', aperture: 0.006 },
  { name: 'Stark', aperture: 0.014 },
];

const CSS = `
.vx-photo{position:absolute;inset:0;pointer-events:none;z-index:40;font-family:system-ui,'Segoe UI',sans-serif;color:#fff6e6}
.vx-photo .grid{position:absolute;inset:0;opacity:0;transition:opacity .25s;
 background:linear-gradient(to right,transparent calc(33.33% - .5px),rgba(255,255,255,.35) calc(33.33% - .5px),rgba(255,255,255,.35) calc(33.33% + .5px),transparent calc(33.33% + .5px),transparent calc(66.66% - .5px),rgba(255,255,255,.35) calc(66.66% - .5px),rgba(255,255,255,.35) calc(66.66% + .5px),transparent calc(66.66% + .5px)),
 linear-gradient(to bottom,transparent calc(33.33% - .5px),rgba(255,255,255,.35) calc(33.33% - .5px),rgba(255,255,255,.35) calc(33.33% + .5px),transparent calc(33.33% + .5px),transparent calc(66.66% - .5px),rgba(255,255,255,.35) calc(66.66% - .5px),rgba(255,255,255,.35) calc(66.66% + .5px),transparent calc(66.66% + .5px))}
.vx-photo .grid.on{opacity:1}
.vx-photo .panel{position:absolute;left:24px;bottom:24px;min-width:270px;padding:14px 16px 12px;border-radius:14px;
 background:linear-gradient(160deg,rgba(40,28,18,.62),rgba(20,14,10,.55));backdrop-filter:blur(8px);border:1px solid rgba(242,194,123,.35);
 box-shadow:0 10px 30px rgba(0,0,0,.35);transition:opacity .3s, transform .3s;font-size:13px;line-height:1.55}
.vx-photo .panel.off{opacity:0;transform:translateY(12px)}
.vx-photo h3{margin:0 0 8px;font-size:12px;letter-spacing:.22em;text-transform:uppercase;color:#f2c27b;font-weight:700}
.vx-photo .row{display:flex;justify-content:space-between;gap:18px}
.vx-photo .row b{color:#ffe2b0;font-weight:600}
.vx-photo .keys{margin-top:8px;padding-top:8px;border-top:1px solid rgba(242,194,123,.2);font-size:11.5px;opacity:.8}
.vx-photo kbd{display:inline-block;min-width:16px;padding:0 5px;margin-right:3px;border-radius:4px;background:rgba(255,246,230,.14);border:1px solid rgba(255,246,230,.25);font:600 11px system-ui;text-align:center}
.vx-photo .flash{position:absolute;inset:0;background:#fff;opacity:0}
.vx-photo .flash.go{animation:vxPhotoFlash .5s ease-out}
@keyframes vxPhotoFlash{0%{opacity:.85}100%{opacity:0}}
.vx-photo .toast{position:absolute;top:28px;left:50%;transform:translate(-50%,-10px);padding:8px 18px;border-radius:999px;background:rgba(20,14,10,.7);
 border:1px solid rgba(242,194,123,.45);opacity:0;transition:opacity .3s,transform .3s;font-weight:600;letter-spacing:.04em}
.vx-photo .toast.on{opacity:1;transform:translate(-50%,0)}
.vx-photo .badge{position:absolute;top:22px;right:26px;font-size:11px;letter-spacing:.3em;color:#f2c27b;opacity:.85}
.vx-photo .badge.off{opacity:0}
`;

const _v = new THREE.Vector3(), _f = new THREE.Vector3(), _r = new THREE.Vector3(), _e = new THREE.Euler(0, 0, 0, 'YXZ');

export class PhotoMode {
  constructor(game, rig) {
    this.game = game;
    this.rig = rig;
    this.active = false;
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.origin = new THREE.Vector3();
    this.yaw = 0; this.pitch = 0; this.roll = 0;
    this.yawT = 0; this.pitchT = 0; this.rollT = 0;
    this.fov = 60; this.fovT = 60;
    this.radius = 45;            // max distance from where photo mode was entered
    this.dofLevel = 0;
    this.focus = 6; this.autoFocus = true;
    this.filter = 0;
    this.grid = false;
    this.panelVisible = true;
    this.bokeh = null;
    this.el = null;
    this._saved = null;
  }

  // ---------------------------------------------------------------- lifecycle
  enter() {
    if (this.active) return;
    const g = this.game, cam = g.camera;
    if (!cam) return;
    this.active = true;
    this._saved = { paused: g.paused, fov: cam.fov, grade: null, control: null };
    g.paused = true;
    const player = g.get('player');
    if (player?.setControlEnabled) { this._saved.control = player.controlEnabled ?? true; player.setControlEnabled(false); }
    this.pos.copy(cam.position);
    this.origin.copy(player?.position ?? cam.position);
    _e.setFromQuaternion(cam.quaternion, 'YXZ');
    this.yaw = this.yawT = _e.y; this.pitch = this.pitchT = -_e.x; this.roll = this.rollT = 0;
    this.fov = this.fovT = cam.fov;
    this.vel.set(0, 0, 0);
    this.autoFocus = true;
    this._buildUI();
    this._refresh();
    g.state.photoMode = true;
    g.events.emit('ui:hide', { source: 'photo', hidden: true });
    g.events.emit('photo:enter', {});
    g.events.emit('sfx', { name: 'photo_open', volume: 0.6 });
    g.get('input')?.vibrate?.(0.1, 0.2, 60);
  }

  exit() {
    if (!this.active) return;
    const g = this.game;
    this.active = false;
    this._setDof(0);
    if (this._saved?.grade) g.get('renderer')?.setGrade?.(this._saved.grade, 0.35);
    const player = g.get('player');
    if (this._saved?.control != null) player?.setControlEnabled?.(this._saved.control);
    // only unpause if nobody else changed the mode meanwhile
    g.paused = g.state.mode !== 'playing';
    if (this.el) { this.el.remove(); this.el = null; }
    g.state.photoMode = false;
    g.events.emit('ui:show', { source: 'photo', hidden: false });
    g.events.emit('photo:exit', {});
    g.events.emit('sfx', { name: 'photo_close', volume: 0.5 });
    this._saved = null;
    this.filter = 0;
    this.roll = this.rollT = 0;
  }

  dispose() { this.exit(); this.bokeh?.dispose?.(); this.bokeh = null; }

  // ---------------------------------------------------------------- update
  update(raw, cam) {
    const g = this.game, input = g.get('input');
    if (input) this._handleInput(raw, input);

    // smooth orientation / lens
    this.yaw = dampAngle(this.yaw, this.yawT, 22, raw);
    this.pitch = damp(this.pitch, this.pitchT, 22, raw);
    this.roll = damp(this.roll, this.rollT, 10, raw);
    this.fov = damp(this.fov, this.fovT, 10, raw);

    // integrate velocity with inertia
    this.pos.addScaledVector(this.vel, raw);
    // constraints: radius around entry point, above ground, not inside buildings
    const world = g.get('world');
    _v.subVectors(this.pos, this.origin);
    const d = _v.length();
    if (d > this.radius) this.pos.copy(this.origin).addScaledVector(_v, this.radius / d);
    const gh = world?.groundHeight ? world.groundHeight(this.pos.x, this.pos.z) : 0;
    if (this.pos.y < gh + 0.25) this.pos.y = gh + 0.25;
    if (this.pos.y > gh + 60) this.pos.y = gh + 60;
    if (world?.resolveCollision && this.pos.y < 30) {
      try { world.resolveCollision(this.pos, 0.3, null, { height: 2 }); } catch { /* ignore */ }
    }

    cam.position.copy(this.pos);
    _e.set(-this.pitch, this.yaw, this.roll, 'YXZ');
    cam.quaternion.setFromEuler(_e);
    if (Math.abs(cam.fov - this.fov) > 1e-3) { cam.fov = this.fov; cam.updateProjectionMatrix(); }

    // depth of field focus
    if (this.bokeh) {
      if (this.autoFocus) {
        const p = g.get('player');
        let fd = 8;
        if (p?.position) {
          _v.copy(p.position); _v.y += 1.2;
          cam.getWorldDirection(_f);
          const along = _v.sub(cam.position).dot(_f);
          if (along > 0.5) fd = along;
        }
        this.focus = damp(this.focus, fd, 6, raw);
      }
      const u = this.bokeh.uniforms;
      if (u) { u.focus.value = this.focus; u.aperture.value = DOF_LEVELS[this.dofLevel].aperture; u.maxblur.value = 0.012; }
    }
    this._uiTimer = (this._uiTimer || 0) + raw;
    if (this._uiTimer > 0.1) { this._uiTimer = 0; this._refresh(); }
  }

  _handleInput(raw, input) {
    const look = input.lookDelta();
    const fovScale = this.fov / 60;
    this.yawT -= look.x * fovScale;
    this.pitchT = clamp(this.pitchT - look.y * fovScale, -1.5, 1.5);

    const move = input.axis('move');
    const fast = input.down('sprint') ? 3.2 : 1;
    const slow = input.codeDown?.('AltLeft') ? 0.3 : 1;
    let up = 0;
    if (input.codeDown?.('Space') || input.codeDown?.('KeyR')) up += 1;
    if (input.codeDown?.('KeyC') || input.codeDown?.('ControlLeft')) up -= 1;
    up += (input.value('attack') - input.value('aim')) * (input.lastDevice === 'gamepad' ? 1 : 0);
    const speed = 6 * fast * slow;
    _e.set(-this.pitch, this.yaw, 0, 'YXZ');
    _f.set(0, 0, -1).applyEuler(_e);
    _r.set(1, 0, 0).applyEuler(_e);
    _v.set(0, 0, 0).addScaledVector(_f, move.y).addScaledVector(_r, move.x);
    _v.y += up;
    _v.multiplyScalar(speed);
    this.vel.lerp(_v, 1 - Math.exp(-raw * 7));

    // lens
    const wheel = input.wheel?.() || 0;
    if (wheel) this.fovT = clamp(this.fovT + wheel * 3, 15, 100);
    if (input.down('menuUp') && input.lastDevice === 'gamepad') this.fovT = clamp(this.fovT - raw * 25, 15, 100);
    if (input.down('menuDown') && input.lastDevice === 'gamepad') this.fovT = clamp(this.fovT + raw * 25, 15, 100);
    if (input.codeDown?.('Equal') || input.codeDown?.('NumpadAdd')) this.fovT = clamp(this.fovT - raw * 25, 15, 100);
    if (input.codeDown?.('Minus') || input.codeDown?.('NumpadSubtract')) this.fovT = clamp(this.fovT + raw * 25, 15, 100);
    // roll
    let rl = 0;
    if (input.codeDown?.('KeyQ') || input.down('flare')) rl += 1;
    if (input.codeDown?.('KeyE') || input.down('beam')) rl -= 1;
    if (rl) this.rollT = clamp(this.rollT + rl * raw * 0.9, -Math.PI / 4, Math.PI / 4);
    if (input.codePressed?.('KeyX')) this.rollT = 0;
    // toggles
    if (input.codePressed?.('KeyF') || (input.lastDevice === 'gamepad' && input.pressed('mount'))) this.cycleDof();
    if (input.codePressed?.('KeyV') || (input.lastDevice === 'gamepad' && input.pressed('interact'))) this.cycleFilter();
    if (input.codePressed?.('KeyG')) { this.grid = !this.grid; this._refresh(); }
    if (input.codePressed?.('KeyH') || (input.lastDevice === 'gamepad' && input.pressed('map'))) { this.panelVisible = !this.panelVisible; this._refresh(); }
    if (input.codePressed?.('KeyZ')) { this.autoFocus = false; this.focus = Math.max(0.5, this.focus * 0.85); }
    if (input.codePressed?.('KeyT')) { this.autoFocus = false; this.focus = Math.min(200, this.focus * 1.18); }
    if (input.codePressed?.('KeyU')) this.autoFocus = true;
    if (input.codePressed?.('Enter') || input.codePressed?.('NumpadEnter') || input.codePressed?.('Mouse0')
      || (input.lastDevice === 'gamepad' && input.pressed('jump'))) this.capture();
  }

  // ---------------------------------------------------------------- features
  cycleDof() { this._setDof((this.dofLevel + 1) % DOF_LEVELS.length); }

  _setDof(level) {
    const r = this.game.get('renderer');
    this.dofLevel = level;
    if (level > 0 && !this.bokeh && r?.addPass && this.game.scene) {
      try {
        this.bokeh = new BokehPass(this.game.scene, this.game.camera, { focus: this.focus, aperture: DOF_LEVELS[level].aperture, maxblur: 0.012 });
        const s = r.size;
        if (s?.width) this.bokeh.setSize(Math.round(s.width * (s.pixelRatio || 1) * (s.renderScale || 1)), Math.round(s.height * (s.pixelRatio || 1) * (s.renderScale || 1)));
        r.addPass(this.bokeh, 'hdr');
      } catch (e) { console.warn('[camera] depth of field unavailable', e); this.bokeh = null; this.dofLevel = 0; }
    } else if (level === 0 && this.bokeh) {
      r?.removePass?.(this.bokeh);
      this.bokeh.dispose?.();
      this.bokeh = null;
    }
    this._refresh();
  }

  cycleFilter() { this.setFilter((this.filter + 1) % FILTERS.length); }

  setFilter(i) {
    const r = this.game.get('renderer');
    if (!r?.setGrade) return;
    if (!this._saved) return;
    if (!this._saved.grade) this._saved.grade = r.getGrade?.() ?? null;
    this.filter = i;
    const f = FILTERS[i];
    if (f.grade) {
      r.setGrade({ ...(this._saved.grade || {}), ...f.grade }, 0.35);
    } else if (this._saved.grade) r.setGrade(this._saved.grade, 0.35);
    this._refresh();
  }

  /** Render a frame and download it as PNG. Returns the data URL (or null). */
  capture() {
    const r = this.game.get('renderer');
    const url = r?.screenshot?.('image/png');
    if (!url) { this._toast('Foto fehlgeschlagen'); return null; }
    const d = new Date(), pad = (n) => String(n).padStart(2, '0');
    const name = `vespera-foto-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}.png`;
    try {
      const a = document.createElement('a');
      a.href = url; a.download = name; a.style.display = 'none';
      document.body.appendChild(a); a.click(); a.remove();
    } catch (e) { console.warn('[camera] download failed', e); }
    const fl = this.el?.querySelector('.flash');
    if (fl) { fl.classList.remove('go'); void fl.offsetWidth; fl.classList.add('go'); }
    this._toast('Foto gespeichert');
    this.game.events.emit('sfx', { name: 'camera_shutter', volume: 0.8 });
    this.game.events.emit('photo:taken', { name, dataUrl: url });
    return url;
  }

  // ---------------------------------------------------------------- UI
  _buildUI() {
    if (this.el) return;
    const root = this.game.ui || document.body;
    if (!document.getElementById('vx-photo-css')) {
      const st = document.createElement('style'); st.id = 'vx-photo-css'; st.textContent = CSS; document.head.appendChild(st);
    }
    const el = document.createElement('div');
    el.className = 'vx-photo';
    el.innerHTML = `<div class="grid"></div><div class="flash"></div><div class="toast"></div>
      <div class="badge">FOTOMODUS</div>
      <div class="panel"><h3>Fotomodus</h3>
        <div class="row"><span>Brennweite</span><b data-k="focal"></b></div>
        <div class="row"><span>Neigung</span><b data-k="roll"></b></div>
        <div class="row"><span>Tiefenschärfe</span><b data-k="dof"></b></div>
        <div class="row"><span>Fokus</span><b data-k="focus"></b></div>
        <div class="row"><span>Filter</span><b data-k="filter"></b></div>
        <div class="keys" data-k="keys"></div>
      </div>`;
    root.appendChild(el);
    this.el = el;
    this._q = {};
    for (const n of el.querySelectorAll('[data-k]')) this._q[n.dataset.k] = n;
  }

  _refresh() {
    if (!this.el) return;
    const q = this._q;
    const focal = 12 / Math.tan((this.fovT * Math.PI) / 360);
    q.focal.textContent = `${Math.round(focal)} mm`;
    q.roll.textContent = `${Math.round((this.rollT * 180) / Math.PI)}°`;
    q.dof.textContent = DOF_LEVELS[this.dofLevel].name;
    q.focus.textContent = this.dofLevel ? `${this.focus.toFixed(1)} m${this.autoFocus ? ' (Auto)' : ''}` : '–';
    q.filter.textContent = FILTERS[this.filter].name;
    const pad = this.game.get('input')?.lastDevice === 'gamepad';
    const keys = pad
      ? '<kbd>A</kbd>Foto <kbd>B</kbd>Beenden <kbd>Y</kbd>Tiefenschärfe <kbd>X</kbd>Filter<br><kbd>LB</kbd><kbd>RB</kbd>Neigung <kbd>LT</kbd><kbd>RT</kbd>Höhe <kbd>↑</kbd><kbd>↓</kbd>Zoom <kbd>View</kbd>Panel'
      : '<kbd>WASD</kbd>Fliegen <kbd>Leertaste</kbd><kbd>C</kbd>Höhe <kbd>⇧</kbd>Schnell<br><kbd>Mausrad</kbd>Zoom <kbd>Q</kbd><kbd>E</kbd>Neigung <kbd>X</kbd>Gerade<br>'
        + '<kbd>F</kbd>Tiefenschärfe <kbd>Z</kbd><kbd>T</kbd>Fokus <kbd>U</kbd>Auto <kbd>V</kbd>Filter<br><kbd>G</kbd>Raster <kbd>H</kbd>Panel <kbd>Enter</kbd>/<kbd>LMT</kbd>Foto <kbd>P</kbd>/<kbd>Esc</kbd>Beenden';
    if (q.keys._last !== keys) { q.keys.innerHTML = keys; q.keys._last = keys; }
    this.el.querySelector('.panel').classList.toggle('off', !this.panelVisible);
    this.el.querySelector('.badge').classList.toggle('off', !this.panelVisible);
    this.el.querySelector('.grid').classList.toggle('on', this.grid);
  }

  _toast(text) {
    const t = this.el?.querySelector('.toast');
    if (!t) return;
    t.textContent = text;
    t.classList.add('on');
    clearTimeout(this._toastT);
    this._toastT = setTimeout(() => t.classList.remove('on'), 1600);
  }
}

export { FILTERS as PHOTO_FILTERS, DOF_LEVELS as PHOTO_DOF_LEVELS };
