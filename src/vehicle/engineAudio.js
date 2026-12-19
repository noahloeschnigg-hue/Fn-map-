// Procedural two-stroke scooter engine (WebAudio). Used only when the `audio` service has no engine API.
// Sawtooth + square sub through a waveshaper and a resonant low-pass, amplitude "putt" modulation and exhaust hiss.

export class EngineAudio {
  constructor(ctx, destination) {
    this.ctx = ctx;
    this.dest = destination;
    const out = this.out = ctx.createGain(); out.gain.value = 0; out.connect(destination);
    this.filter = ctx.createBiquadFilter(); this.filter.type = 'lowpass'; this.filter.Q.value = 3.2; this.filter.frequency.value = 600;
    const shaper = ctx.createWaveShaper();
    const curve = new Float32Array(1024);
    for (let i = 0; i < 1024; i++) { const x = (i / 1023) * 2 - 1; curve[i] = Math.tanh(x * 2.6); }
    shaper.curve = curve;
    this.amGain = ctx.createGain(); this.amGain.gain.value = 0.6;
    this.amGain.connect(shaper); shaper.connect(this.filter); this.filter.connect(out);
    this.osc1 = ctx.createOscillator(); this.osc1.type = 'sawtooth';
    this.osc2 = ctx.createOscillator(); this.osc2.type = 'square';
    const g2 = ctx.createGain(); g2.gain.value = 0.35;
    this.osc1.connect(this.amGain); this.osc2.connect(g2); g2.connect(this.amGain);
    // putt-putt amplitude modulation
    this.lfo = ctx.createOscillator(); this.lfo.type = 'square';
    this.lfoDepth = ctx.createGain(); this.lfoDepth.gain.value = 0.35;
    this.lfo.connect(this.lfoDepth); this.lfoDepth.connect(this.amGain.gain);
    // exhaust hiss
    const len = ctx.sampleRate;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0); for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.noise = ctx.createBufferSource(); this.noise.buffer = buf; this.noise.loop = true;
    this.noiseFilter = ctx.createBiquadFilter(); this.noiseFilter.type = 'bandpass'; this.noiseFilter.frequency.value = 1400; this.noiseFilter.Q.value = 0.8;
    this.noiseGain = ctx.createGain(); this.noiseGain.gain.value = 0;
    this.noise.connect(this.noiseFilter); this.noiseFilter.connect(this.noiseGain); this.noiseGain.connect(out);
    const t = ctx.currentTime;
    this.osc1.start(t); this.osc2.start(t); this.lfo.start(t); this.noise.start(t);
    this.volume = 0.32;
  }
  /** rpm 0..1.15, throttle 0..1, on bool, pitchMul (exhaust part) */
  set({ rpm = 0, throttle = 0, on = true, pitchMul = 1, boost = false, volume = 1 }) {
    const ctx = this.ctx, t = ctx.currentTime, k = 0.05;
    const f = (34 + rpm * 132) * pitchMul;
    this.osc1.frequency.setTargetAtTime(f, t, k);
    this.osc2.frequency.setTargetAtTime(f * 0.5, t, k);
    this.lfo.frequency.setTargetAtTime(f * 0.5, t, k);
    this.filter.frequency.setTargetAtTime(380 + rpm * 2300 + throttle * 700 + (boost ? 900 : 0), t, k);
    this.noiseGain.gain.setTargetAtTime(on ? 0.03 + throttle * 0.07 + (boost ? 0.06 : 0) : 0, t, k);
    this.out.gain.setTargetAtTime(on ? this.volume * volume * (0.45 + 0.35 * throttle + 0.2 * rpm) : 0, t, on ? 0.08 : 0.25);
  }
  /** Short one-shot tones (horn, start cough). */
  horn() {
    const ctx = this.ctx, t = ctx.currentTime;
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.16, t + 0.02);
    g.gain.setValueAtTime(0.16, t + 0.32); g.gain.linearRampToValueAtTime(0, t + 0.4);
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 900; f.Q.value = 1.2;
    g.connect(f); f.connect(this.dest);
    for (const hz of [420, 528]) { const o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = hz; o.connect(g); o.start(t); o.stop(t + 0.42); }
  }
  dispose() {
    try { this.osc1.stop(); this.osc2.stop(); this.lfo.stop(); this.noise.stop(); } catch { /* already stopped */ }
    this.out.disconnect();
  }
}
