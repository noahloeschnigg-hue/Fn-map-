// Quickstart: minimal start screen, pause and mini HUD so the current build is playable.
// Steps aside automatically once the real 'ui' and 'director' systems exist.
const CSS = `
.qs-overlay{position:fixed;inset:0;display:flex;align-items:center;justify-content:center;
  background:radial-gradient(ellipse at center,rgba(20,14,8,.35),rgba(8,6,12,.8));z-index:10}
.qs-card{max-width:560px;padding:32px 36px;border-radius:18px;background:rgba(20,16,12,.55);
  backdrop-filter:blur(10px);border:1px solid rgba(242,194,123,.35);text-align:center;color:#f6ead6}
.qs-card h1{margin:0;font-size:56px;letter-spacing:10px;color:#f2c27b;font-weight:800}
.qs-card h2{margin:2px 0 18px;font-size:16px;letter-spacing:6px;font-weight:400;opacity:.85}
.qs-card button{font:600 18px system-ui;padding:12px 36px;border-radius:999px;border:0;cursor:pointer;
  background:linear-gradient(#f6cf8e,#e8a45c);color:#2a1a08;box-shadow:0 6px 24px rgba(232,164,92,.45)}
.qs-keys{display:grid;grid-template-columns:auto auto;gap:4px 18px;margin:20px auto 0;text-align:left;font-size:13px;width:max-content}
.qs-keys b{color:#f2c27b}
.qs-note{margin-top:14px;font-size:12px;opacity:.6}
.qs-hud{position:fixed;left:16px;bottom:16px;font:600 14px system-ui;color:#fff;text-shadow:0 1px 3px #000;
  display:flex;flex-direction:column;gap:6px;pointer-events:none}
.qs-bar{width:200px;height:8px;border-radius:4px;background:rgba(0,0,0,.45);overflow:hidden}
.qs-bar i{display:block;height:100%}
.qs-top{position:fixed;top:14px;left:50%;transform:translateX(-50%);font:600 15px system-ui;color:#fff;
  text-shadow:0 1px 3px #000;padding:6px 16px;border-radius:999px;background:rgba(0,0,0,.3);pointer-events:none}
.qs-help{position:fixed;right:16px;bottom:16px;font:12px system-ui;color:#fff;opacity:.75;text-shadow:0 1px 2px #000;pointer-events:none;text-align:right}
`;

const KEYS = [
  ['WASD', 'Laufen / Fahren'], ['Maus', 'Umsehen'], ['Shift', 'Sprinten / Boost'], ['Leertaste', 'Springen / Driften'],
  ['F', 'Auf den Roller / absteigen'], ['Linke Maustaste', 'Angriff'], ['Q (halten)', 'Laternenstrahl'],
  ['G', 'Leuchtfackel werfen'], ['C', 'Ausweichen'], ['E', 'Interagieren'], ['N / T', 'Zur Nacht / zum Tag springen'],
  ['Esc', 'Pause'],
];

export default {
  name: 'quickstart',
  order: 98,
  init(game) {
    this.active = !game.get('ui') && !game.get('director');
    if (!this.active) return;
    const style = document.createElement('style'); style.textContent = CSS; document.head.appendChild(style);
    const root = document.createElement('div');
    root.innerHTML = `
      <div class="qs-overlay"><div class="qs-card">
        <h1>VESPERA</h1><h2>GOLDEN HOUR</h2>
        <button class="qs-play">Spielen</button>
        <div class="qs-keys">${KEYS.map(([k, v]) => `<b>${k}</b><span>${v}</span>`).join('')}</div>
        <div class="qs-note">Frühe Testversion – Menüs, Sound und Missionen fehlen noch. Nachts kommen die Schatten.</div>
      </div></div>
      <div class="qs-top"></div>
      <div class="qs-hud">
        <div>Leben</div><div class="qs-bar"><i class="qs-hp" style="background:#e85c5c"></i></div>
        <div>Lampenöl</div><div class="qs-bar"><i class="qs-oil" style="background:#f2c27b"></i></div>
        <div class="qs-extra"></div>
      </div>
      <div class="qs-help">Esc = Pause · N = Nacht · T = Tag</div>`;
    game.ui.appendChild(root);
    this.el = {
      overlay: root.querySelector('.qs-overlay'), top: root.querySelector('.qs-top'),
      hp: root.querySelector('.qs-hp'), oil: root.querySelector('.qs-oil'), extra: root.querySelector('.qs-extra'),
      play: root.querySelector('.qs-play'), hud: root.querySelector('.qs-hud'),
    };
    this.el.play.textContent = 'Spielen';
    this.el.play.addEventListener('click', () => {
      this.el.overlay.style.display = 'none';
      game.setMode('playing');
      game.container.querySelector('canvas')?.requestPointerLock?.();
    });
    game.events.on('mode', ({ mode }) => {
      if (mode === 'paused') { this.el.overlay.style.display = 'flex'; this.el.play.textContent = 'Weiterspielen'; }
    });
    game.events.on('player:died', () => {
      setTimeout(() => game.get('player')?.respawn?.(), 2500);
    });
    game.setMode('menu');
    this._t = 0;
  },
  update(dt, game, raw) {
    if (!this.active) return;
    const input = game.get('input');
    if (game.state.mode === 'playing' && input) {
      if (input.pressed('pause')) { game.setMode('paused'); document.exitPointerLock?.(); return; }
      const env = game.get('environment');
      if (env && input.codePressed?.('KeyN')) env.skipTo?.('night', 3);
      if (env && input.codePressed?.('KeyT')) env.skipTo?.('day', 3);
    }
    this._t += raw;
    if (this._t < 0.1) return;
    this._t = 0;
    const p = game.state.player || {};
    this.el.hp.style.width = `${Math.max(0, (100 * (p.hp ?? 100)) / (p.maxHp || 100))}%`;
    const c = game.state.combat || {};
    this.el.oil.style.width = `${Math.max(0, (100 * (c.oil ?? 100)) / (c.maxOil || 100))}%`;
    const extras = [];
    if (c.flares != null) extras.push(`Fackeln: ${c.flares}`);
    const t = game.state.time;
    const env = game.get('environment');
    if (t) {
      const h = Math.floor(t.hours), m = Math.floor((t.hours % 1) * 60);
      this.el.top.textContent = `Tag ${t.day ?? 1} · ${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')} · ${env?.phaseLabel ?? t.phase}`;
    }
    const en = game.get('enemies');
    const alive = en?.alive?.();
    const n = Array.isArray(alive) ? alive.length : (typeof alive === 'number' ? alive : 0);
    if (n) extras.push(`Schatten: ${n}`);
    this.el.extra.textContent = extras.join(' · ');
    this.el.hud.style.display = game.state.mode === 'playing' ? 'flex' : 'none';
  },
};
