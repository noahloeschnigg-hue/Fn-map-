// Fallback WebAudio for ambient life: car horns, pigeon flaps, shouts, cats, coins (used only while no `audio`
// service exists) and the street musician's accordion waltz (always; routed into the audio service's bus if it
// shares our context). The AudioContext is created lazily on the first user gesture (no autoplay warnings).
const MELODY = [
  [69, 1], [74, 1], [77, 1], [76, 2], [74, 1], [73, 1], [74, 1], [76, 1], [69, 3],
  [70, 1], [74, 1], [79, 1], [77, 2], [76, 1], [74, 1], [76, 1], [77, 1], [76, 3],
  [81, 1], [79, 1], [77, 1], [76, 1.5], [77, 0.5], [79, 1], [77, 1], [76, 1], [74, 1], [73, 2], [69, 1],
  [70, 1], [74, 1], [79, 1], [79, 1.5], [77, 0.5], [76, 1], [74, 1], [73, 1], [76, 1], [74, 3],
];
const CH = {
  Dm: [38, [62, 65, 69]], A7: [33, [61, 64, 67]], Gm: [43, [62, 67, 70]], C: [36, [60, 64, 67]],
};
const CHORDS = ['Dm', 'A7', 'A7', 'Dm', 'Gm', 'Dm', 'Dm', 'A7', 'Dm', 'C', 'Dm', 'A7', 'Gm', 'A7', 'A7', 'Dm'];
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);

export class NpcAudio {
  constructor(game) {
    this.game = game;
    this.ctx = null; this.out = null; this.noise = null;
    this.music = { gain: null, pan: null, next: 0, beat: 0, mi: 0, mBeat: 0, on: false };
    this._unlock = () => this._init();
    window.addEventListener('pointerdown', this._unlock);
    window.addEventListener('keydown', this._unlock);
    window.addEventListener('touchstart', this._unlock);
  }
  _init() {
    try {
      if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
      const svc = this.game.get('audio');
      let ctx = svc?.ctx || svc?.context || svc?.audioContext;
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (!(ctx instanceof AC)) ctx = new AC();
      this.ctx = ctx;
      const bus = svc && (svc.sfxBus || svc.sfxGain || svc.ambienceBus || svc.master);
      this.master = ctx.createGain(); this.master.gain.value = 0.7;
      this.master.connect(bus && bus.context === ctx ? bus : ctx.destination);
      this.out = this.master;
      const len = ctx.sampleRate;
      const b = ctx.createBuffer(1, len, ctx.sampleRate), d = b.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      this.noise = b;
      if (ctx.state === 'suspended') ctx.resume();
    } catch (e) { this.ctx = null; }
  }
  get ready() { return !!(this.ctx && this.ctx.state === 'running'); }

  _env(g, t, a, peak, hold, rel) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + a);
    g.gain.setValueAtTime(peak, t + a + hold);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + hold + rel);
  }
  _chain(vol, pan) {
    const ctx = this.ctx, g = ctx.createGain(), p = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    g.gain.value = vol;
    if (p) { p.pan.value = Math.max(-1, Math.min(1, pan)); g.connect(p); p.connect(this.out); } else g.connect(this.out);
    return g;
  }
  _noise(t, dur, out, type, f, q) {
    const ctx = this.ctx, s = ctx.createBufferSource(); s.buffer = this.noise;
    const fl = ctx.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q;
    s.connect(fl); fl.connect(out); s.start(t, Math.random() * 0.5, dur + 0.05);
    return fl;
  }

  /** One-shot effect. vol 0..1 already distance attenuated; pan -1..1. */
  play(name, vol = 1, pan = 0) {
    if (!this.ready || vol < 0.01) return;
    const ctx = this.ctx, t = ctx.currentTime + 0.01;
    const out = this._chain(vol, pan);
    const stopAll = (nodes, at) => nodes.forEach((n) => n.stop(at));
    switch (name) {
      case 'car_horn': {
        const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1700; lp.connect(out);
        const beeps = Math.random() < 0.5 ? [[0, 0.16], [0.24, 0.32]] : [[0, 0.45]];
        for (const [o, d] of beeps) {
          const g = ctx.createGain(); g.connect(lp); this._env(g, t + o, 0.01, 0.22, d, 0.05);
          const a = ctx.createOscillator(), b = ctx.createOscillator(); a.type = b.type = 'square';
          a.frequency.value = 392; b.frequency.value = 494; a.connect(g); b.connect(g);
          a.start(t + o); b.start(t + o); stopAll([a, b], t + o + d + 0.1);
        }
        break;
      }
      case 'pigeons_flap': {
        for (let k = 0; k < 16; k++) {
          const g = ctx.createGain(); g.connect(out);
          const tt = t + k * 0.045 + Math.random() * 0.03;
          this._env(g, tt, 0.004, 0.35 * (1 - k / 18), 0.01, 0.05);
          this._noise(tt, 0.08, g, 'bandpass', 900 + Math.random() * 900, 1.2);
        }
        break;
      }
      case 'npc_shout': case 'npc_gasp': {
        const shout = name === 'npc_shout';
        const o = ctx.createOscillator(); o.type = 'sawtooth';
        const f0 = (shout ? 170 : 240) * (0.8 + Math.random() * 0.5);
        o.frequency.setValueAtTime(f0, t); o.frequency.linearRampToValueAtTime(f0 * 1.35, t + 0.08); o.frequency.linearRampToValueAtTime(f0 * 0.85, t + 0.3);
        const f1 = ctx.createBiquadFilter(); f1.type = 'bandpass'; f1.frequency.value = shout ? 750 : 1300; f1.Q.value = 5;
        const f2 = ctx.createBiquadFilter(); f2.type = 'bandpass'; f2.frequency.value = shout ? 1250 : 2400; f2.Q.value = 6;
        const g = ctx.createGain(); this._env(g, t, 0.02, shout ? 0.5 : 0.2, shout ? 0.18 : 0.05, 0.12);
        o.connect(f1); o.connect(f2); f1.connect(g); f2.connect(g); g.connect(out);
        if (!shout) { const gn = ctx.createGain(); this._env(gn, t, 0.01, 0.25, 0.1, 0.15); gn.connect(out); this._noise(t, 0.3, gn, 'bandpass', 1800, 1); }
        o.start(t); o.stop(t + 0.5);
        break;
      }
      case 'cat_meow': {
        const o = ctx.createOscillator(); o.type = 'sawtooth';
        o.frequency.setValueAtTime(520, t); o.frequency.linearRampToValueAtTime(820, t + 0.18); o.frequency.linearRampToValueAtTime(480, t + 0.55);
        const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 4;
        f.frequency.setValueAtTime(700, t); f.frequency.linearRampToValueAtTime(1500, t + 0.2); f.frequency.linearRampToValueAtTime(800, t + 0.55);
        const g = ctx.createGain(); this._env(g, t, 0.05, 0.3, 0.3, 0.2);
        o.connect(f); f.connect(g); g.connect(out); o.start(t); o.stop(t + 0.7);
        break;
      }
      case 'cat_hiss': {
        const g = ctx.createGain(); g.connect(out); this._env(g, t, 0.02, 0.35, 0.25, 0.15);
        this._noise(t, 0.5, g, 'highpass', 3000, 0.7);
        break;
      }
      case 'npc_hit': {
        const o = ctx.createOscillator(); o.type = 'sine';
        o.frequency.setValueAtTime(110, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.2);
        const g = ctx.createGain(); this._env(g, t, 0.005, 0.7, 0.03, 0.2); o.connect(g); g.connect(out); o.start(t); o.stop(t + 0.35);
        const gn = ctx.createGain(); gn.connect(out); this._env(gn, t, 0.003, 0.4, 0.02, 0.1); this._noise(t, 0.15, gn, 'lowpass', 1200, 0.7);
        break;
      }
      case 'coin': {
        for (const [o, f] of [[0, 1760], [0.08, 2349]]) {
          const s = ctx.createOscillator(); s.type = 'sine'; s.frequency.value = f;
          const g = ctx.createGain(); this._env(g, t + o, 0.003, 0.25, 0.02, 0.35); s.connect(g); g.connect(out); s.start(t + o); s.stop(t + o + 0.5);
        }
        break;
      }
      default: break;
    }
    // disconnect the chain later
    setTimeout(() => { try { out.disconnect(); } catch (e) { /* noop */ } }, 2500);
  }

  // ------------------------------------------------------------------ accordion
  _reed(t, midi, dur, vol, dest, detunes = [-7, 0, 7]) {
    const ctx = this.ctx;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.03);
    g.gain.setValueAtTime(vol * 0.85, t + Math.max(0.05, dur - 0.08));
    g.gain.linearRampToValueAtTime(0.0001, t + dur);
    g.connect(dest);
    for (const dc of detunes) {
      const o = ctx.createOscillator(); o.type = dc === 0 ? 'square' : 'sawtooth';
      o.frequency.value = mtof(midi); o.detune.value = dc;
      o.connect(g); o.start(t); o.stop(t + dur + 0.02);
    }
  }
  /** Call every frame. vol 0..1 (distance attenuated), pan -1..1, playing = musician active. */
  updateMusic(vol, pan, playing) {
    if (!this.ready) return;
    const ctx = this.ctx, M = this.music;
    if (!M.gain) {
      M.gain = ctx.createGain(); M.gain.gain.value = 0;
      M.lp = ctx.createBiquadFilter(); M.lp.type = 'lowpass'; M.lp.frequency.value = 2600; M.lp.Q.value = 0.6;
      M.pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
      M.lp.connect(M.gain);
      if (M.pan) { M.gain.connect(M.pan); M.pan.connect(this.out); } else M.gain.connect(this.out);
    }
    const target = playing ? vol * 0.16 : 0;
    M.gain.gain.setTargetAtTime(target, ctx.currentTime, 0.25);
    if (M.pan) M.pan.pan.setTargetAtTime(Math.max(-0.9, Math.min(0.9, pan)), ctx.currentTime, 0.1);
    M.lp.frequency.setTargetAtTime(1200 + 1800 * vol, ctx.currentTime, 0.3);
    if (!playing || vol < 0.005) { M.on = false; return; }
    const beatDur = 60 / 112;
    if (!M.on) { M.on = true; M.next = ctx.currentTime + 0.1; M.beat = 0; M.mi = 0; M.mBeat = 0; }
    while (M.next < ctx.currentTime + 0.25) {
      const t = M.next, bar = Math.floor(M.beat / 3) % 16, inBar = M.beat % 3;
      const [bass, chord] = CH[CHORDS[bar]];
      if (inBar === 0) this._reed(t, bass, beatDur * 0.8, 0.5, M.lp, [-4, 0]);
      else for (const n of chord) this._reed(t, n - 12, beatDur * 0.45, 0.16, M.lp, [-5, 5]);
      // melody notes starting on this beat (or half beat)
      for (const half of [0, 0.5]) {
        const bt = M.beat + half;
        while (M.mBeat <= bt + 1e-6 && M.mBeat > bt - 0.25) {
          const [m, d] = MELODY[M.mi];
          this._reed(t + half * beatDur, m, d * beatDur * 0.95, 0.32, M.lp);
          M.mBeat += d; M.mi++;
          if (M.mi >= MELODY.length) { M.mi = 0; }
        }
      }
      M.beat++;
      if (M.beat % 48 === 0) { M.mBeat = M.beat; M.mi = 0; }
      M.next += beatDur;
    }
  }

  dispose() {
    window.removeEventListener('pointerdown', this._unlock);
    window.removeEventListener('keydown', this._unlock);
    window.removeEventListener('touchstart', this._unlock);
    try { this.music.gain?.disconnect(); this.master?.disconnect(); } catch (e) { /* noop */ }
    if (this.ctx && !this.game.get('audio')) this.ctx.close?.();
  }
}
