// Minimal mission HUD + dialogue box, used ONLY while no 'ui' service exists (the UI system renders the real one
// from missions.hud and the dialogue:* events). Styled to match the golden art direction.

const CSS = `
.vx-mis{position:absolute;inset:0;pointer-events:none;font-family:"Georgia","Palatino Linotype",serif;color:#fff6e4;z-index:4}
.vx-mis .col{position:absolute;top:22px;right:24px;width:340px;display:flex;flex-direction:column;align-items:flex-end;gap:14px}
.vx-mis .obj{position:relative;width:330px;padding:12px 16px 12px 18px;background:linear-gradient(90deg,rgba(24,16,10,0),rgba(24,16,10,.62) 22%);
  border-right:3px solid var(--c,#ffc860);text-align:right;opacity:0;transform:translateX(16px);transition:opacity .35s,transform .35s}
.vx-mis .obj.on{opacity:1;transform:none}
.vx-mis .tag{font:600 11px/1.2 system-ui,sans-serif;letter-spacing:.18em;text-transform:uppercase;color:var(--c,#ffc860);opacity:.95}
.vx-mis .ttl{font-size:20px;margin:3px 0 4px;text-shadow:0 2px 8px rgba(0,0,0,.6)}
.vx-mis .txt{font:15px/1.35 system-ui,sans-serif;color:#f3e6cc;text-shadow:0 1px 4px rgba(0,0,0,.8)}
.vx-mis .meta{font:600 13px system-ui,sans-serif;margin-top:6px;color:#ffe2a8;display:flex;gap:12px;justify-content:flex-end}
.vx-mis .timer{font-variant-numeric:tabular-nums}
.vx-mis .timer.warn{color:#ff6a4a;animation:vxmisblink .5s infinite alternate}
.vx-mis .bar{height:4px;background:rgba(255,255,255,.15);margin-top:6px;border-radius:2px;overflow:hidden}
.vx-mis .bar i{display:block;height:100%;background:var(--c,#ffc860);transition:width .2s}
.vx-mis .cond{font:12px system-ui,sans-serif;margin-top:4px;color:#ffd0b0}
.vx-mis .daily{width:300px;padding-right:4px;text-align:right;font:12px/1.5 system-ui,sans-serif;color:#e9dcc0;opacity:.85;text-shadow:0 1px 3px #000}
.vx-mis .daily b{color:#ffc860;font-weight:600;letter-spacing:.12em;font-size:10px}
.vx-mis .daily .done{color:#9fe08a;text-decoration:line-through}
.vx-mis .shards{position:absolute;top:22px;left:50%;transform:translateX(-50%);font:600 13px system-ui,sans-serif;color:#ffd27a;text-shadow:0 1px 4px #000;opacity:0;transition:opacity .4s}
.vx-mis .shards.on{opacity:1}
.vx-mis .dlg{position:absolute;left:50%;bottom:64px;transform:translate(-50%,20px);width:min(760px,86vw);display:flex;gap:16px;align-items:flex-start;
  padding:16px 22px;background:linear-gradient(180deg,rgba(28,18,10,.82),rgba(18,12,8,.9));border:1px solid rgba(255,200,120,.35);border-radius:6px;
  box-shadow:0 10px 40px rgba(0,0,0,.5);opacity:0;transition:opacity .3s,transform .3s}
.vx-mis .dlg.on{opacity:1;transform:translate(-50%,0)}
.vx-mis .por{flex:0 0 58px;height:58px;border-radius:50%;background:radial-gradient(circle at 40% 35%,var(--pc,#ffc46b),#3a2412 75%);border:2px solid var(--pc,#ffc46b);
  display:flex;align-items:center;justify-content:center;font:700 24px Georgia,serif;color:#1c120a}
.vx-mis .who{font:600 12px system-ui,sans-serif;letter-spacing:.16em;text-transform:uppercase;color:var(--pc,#ffc46b)}
.vx-mis .who small{letter-spacing:.05em;text-transform:none;color:#bfa98a;font-weight:400;margin-left:8px}
.vx-mis .line{font-size:18px;line-height:1.45;margin-top:4px}
.vx-mis .skip{position:absolute;right:14px;bottom:8px;font:11px system-ui,sans-serif;color:#bfa98a}
.vx-mis .prompt{position:absolute;left:50%;bottom:190px;transform:translateX(-50%);padding:8px 16px;background:rgba(20,14,8,.7);border:1px solid rgba(255,200,120,.45);
  border-radius:4px;font:600 15px system-ui,sans-serif;opacity:0;transition:opacity .2s}
.vx-mis .prompt.on{opacity:1}
.vx-mis .banner{position:absolute;left:0;right:0;top:30%;text-align:center;opacity:0;transition:opacity .6s}
.vx-mis .banner.on{opacity:1}
.vx-mis .banner .k{font:600 13px system-ui,sans-serif;letter-spacing:.4em;color:#ffc860;text-transform:uppercase}
.vx-mis .banner .n{font-size:46px;text-shadow:0 4px 24px rgba(0,0,0,.7);margin-top:6px}
.vx-mis .banner .s{font:16px system-ui,sans-serif;color:#f0dfc0;margin-top:8px;text-shadow:0 1px 6px #000}
@keyframes vxmisblink{from{opacity:1}to{opacity:.45}}
`;

const fmtTime = (s) => { s = Math.max(0, Math.ceil(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const esc = (s) => String(s ?? '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

export class FallbackUi {
  constructor(root) {
    this.root = root;
    if (!document.getElementById('vx-mis-css')) {
      const st = document.createElement('style'); st.id = 'vx-mis-css'; st.textContent = CSS; document.head.appendChild(st);
    }
    const el = this.el = document.createElement('div'); el.className = 'vx-mis';
    el.innerHTML = `<div class="col"><div class="obj"><div class="tag"></div><div class="ttl"></div><div class="txt"></div><div class="meta"><span class="dist"></span><span class="timer"></span></div><div class="bar"><i></i></div><div class="cond"></div></div>
      <div class="daily"></div></div><div class="shards"></div>
      <div class="dlg"><div class="por"></div><div><div class="who"></div><div class="line"></div></div><div class="skip">[E] Weiter</div></div>
      <div class="prompt"></div>
      <div class="banner"><div class="k"></div><div class="n"></div><div class="s"></div></div>`;
    root?.appendChild(el);
    this.q = (s) => el.querySelector(s);
    this._last = {};
    this._shardT = 0;
    this._bannerT = 0;
  }
  setVisible(v) { this.el.style.display = v ? '' : 'none'; }
  showDialogue(d) {
    const dl = this.q('.dlg');
    if (!d) { dl.classList.remove('on'); return; }
    dl.style.setProperty('--pc', d.color || '#ffc46b');
    this.q('.por').textContent = (d.speaker || '?').trim()[0] || '?';
    this.q('.who').innerHTML = `${esc(d.speaker)}${d.title ? `<small>${esc(d.title)}</small>` : ''}`;
    this.q('.line').textContent = d.text;
    dl.classList.add('on');
  }
  showPrompt(text) {
    const p = this.q('.prompt');
    if (text) { p.textContent = text; p.classList.add('on'); } else p.classList.remove('on');
  }
  banner(kicker, name, sub, seconds = 4) {
    this.q('.banner .k').textContent = kicker || ''; this.q('.banner .n').textContent = name || ''; this.q('.banner .s').textContent = sub || '';
    this.q('.banner').classList.add('on'); this._bannerT = seconds;
  }
  flashShards(n, total) { const s = this.q('.shards'); s.textContent = `✦ Sonnensplitter ${n}/${total}`; s.classList.add('on'); this._shardT = 3.5; }
  update(dt, hud) {
    if (this._bannerT > 0 && (this._bannerT -= dt) <= 0) this.q('.banner').classList.remove('on');
    if (this._shardT > 0 && (this._shardT -= dt) <= 0) this.q('.shards').classList.remove('on');
    const o = this.q('.obj');
    if (!hud || !hud.visible) { o.classList.remove('on'); }
    else {
      o.classList.add('on');
      o.style.setProperty('--c', hud.color || '#ffc860');
      const tag = hud.tag || '';
      if (this._last.tag !== tag) { this.q('.tag').textContent = tag; this._last.tag = tag; }
      if (this._last.title !== hud.title) { this.q('.ttl').textContent = hud.title || ''; this._last.title = hud.title; }
      if (this._last.obj !== hud.objective) { this.q('.txt').textContent = hud.objective || ''; this._last.obj = hud.objective; }
      this.q('.dist').textContent = hud.distance != null ? `${Math.round(hud.distance)} m` : '';
      const tm = this.q('.timer');
      tm.textContent = hud.timer != null ? `⏱ ${fmtTime(hud.timer)}` : '';
      tm.classList.toggle('warn', hud.timer != null && hud.timer < 10);
      const bar = this.q('.bar');
      if (hud.timer != null && hud.timeLimit) { bar.style.display = ''; bar.firstChild.style.width = `${Math.max(0, Math.min(1, hud.timer / hud.timeLimit)) * 100}%`; }
      else if (hud.progress != null) { bar.style.display = ''; bar.firstChild.style.width = `${Math.max(0, Math.min(1, hud.progress)) * 100}%`; }
      else bar.style.display = 'none';
      const parts = [];
      if (hud.condition != null) parts.push(`Zustand ${Math.round(hud.condition)} %`);
      if (hud.tip) parts.push(`Trinkgeld +${Math.round(hud.tip)} ₤`);
      this.q('.cond').textContent = parts.join(' · ');
    }
    const daily = hud?.daily;
    const key = daily ? daily.map((d) => d.text + d.progress + d.done).join('|') : '';
    if (key !== this._last.daily) {
      this._last.daily = key;
      this.q('.daily').innerHTML = daily?.length ? `<b>TAGESAUFGABEN</b><br>` + daily.map((d) => `<span class="${d.done ? 'done' : ''}">${esc(d.text)} ${d.done ? '✓' : `(${d.progressText})`}</span>`).join('<br>') : '';
    }
  }
  dispose() { this.el.remove(); }
}
