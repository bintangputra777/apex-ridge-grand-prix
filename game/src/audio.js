// Synthesised WebAudio sound: engine note that follows revs, start
// beeps, a finish fanfare, tyre screech and contact thuds. Everything
// is generated in code, so the game ships no audio files. Browsers
// require a user gesture before audio starts, so every entry point is
// guarded and silent until ensure() succeeds.

export class RaceAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.engineOsc = null;
    this.engineOsc2 = null;
    this.engineGain = null;
    this.engineFilter = null;
    this.skidGain = null;
    this.lastBeepAt = 0;
  }

  ensure() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return true;
    }
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      this.ctx = new AC();
      const ctx = this.ctx;

      this.engineFilter = ctx.createBiquadFilter();
      this.engineFilter.type = 'lowpass';
      this.engineFilter.frequency.value = 700;
      this.engineGain = ctx.createGain();
      this.engineGain.gain.value = 0;
      this.engineOsc = ctx.createOscillator();
      this.engineOsc.type = 'sawtooth';
      this.engineOsc.frequency.value = 60;
      this.engineOsc2 = ctx.createOscillator();
      this.engineOsc2.type = 'square';
      this.engineOsc2.frequency.value = 30;
      const subGain = ctx.createGain();
      subGain.gain.value = 0.5;
      this.engineOsc.connect(this.engineFilter);
      this.engineOsc2.connect(subGain);
      subGain.connect(this.engineFilter);
      this.engineFilter.connect(this.engineGain);
      this.engineGain.connect(ctx.destination);
      this.engineOsc.start();
      this.engineOsc2.start();

      const noiseLen = ctx.sampleRate;
      const buffer = ctx.createBuffer(1, noiseLen, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < noiseLen; i++) data[i] = Math.random() * 2 - 1;
      const noise = ctx.createBufferSource();
      noise.buffer = buffer;
      noise.loop = true;
      const band = ctx.createBiquadFilter();
      band.type = 'bandpass';
      band.frequency.value = 900;
      band.Q.value = 1.4;
      this.skidGain = ctx.createGain();
      this.skidGain.gain.value = 0;
      noise.connect(band);
      band.connect(this.skidGain);
      this.skidGain.connect(ctx.destination);
      noise.start();
      return true;
    } catch (err) {
      this.ctx = null;
      return false;
    }
  }

  setMuted(muted) {
    this.muted = muted;
    if (this.ctx && this.engineGain) this.engineGain.gain.value = 0;
    if (this.ctx && this.skidGain) this.skidGain.gain.value = 0;
  }

  engine(rev01, load01, running) {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const freq = 55 + rev01 * 265;
    this.engineOsc.frequency.setTargetAtTime(freq, t, 0.03);
    this.engineOsc2.frequency.setTargetAtTime(freq * 0.5 + 2, t, 0.03);
    this.engineFilter.frequency.setTargetAtTime(500 + rev01 * 2400 + load01 * 500, t, 0.05);
    this.engineGain.gain.setTargetAtTime(running ? 0.045 + load01 * 0.05 : 0, t, 0.06);
  }

  skid(active) {
    if (!this.ctx || this.muted || !this.skidGain) return;
    this.skidGain.gain.setTargetAtTime(active ? 0.05 : 0, this.ctx.currentTime, 0.05);
  }

  beep(freq = 440, dur = 0.14, gainValue = 0.12) {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(gainValue, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + dur + 0.02);
  }

  countdownBeep(lightsLit) {
    if (lightsLit === this.lastBeepAt) return;
    this.lastBeepAt = lightsLit;
    if (lightsLit > 0) this.beep(392, 0.16, 0.14);
  }

  greenBeep() {
    this.lastBeepAt = 0;
    this.beep(880, 0.34, 0.16);
  }

  fanfare() {
    if (!this.ctx || this.muted) return;
    const notes = [523.25, 659.25, 783.99, 1046.5, 783.99, 1046.5];
    notes.forEach((freq, i) => {
      setTimeout(() => this.beep(freq, 0.22, 0.13), i * 130);
    });
  }

  thud(strength = 0.5) {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(120, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(45, ctx.currentTime + 0.12);
    gain.gain.setValueAtTime(Math.min(0.2, 0.06 + strength * 0.12), ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.14);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.16);
  }
}
