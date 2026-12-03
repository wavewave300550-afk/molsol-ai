/**
 * Procedural sound effects with Web Audio (no audio files needed).
 * The context is unlocked on the first touch, as mobile browsers require.
 */

export type Sfx =
  | 'tap'
  | 'nav'
  | 'confirm'
  | 'back'
  | 'locked'
  | 'toggle'
  | 'turn'
  | 'swing'
  | 'hit'
  | 'hitAdv'
  | 'heal'
  | 'buff'
  | 'ultReady'
  | 'ult'
  | 'death'
  | 'victory'
  | 'defeat'
  | 'whoosh'
  | 'gear'
  | 'clank'
  | 'shield'
  | 'taunt'
  | 'construct'
  | 'fire'
  | 'roar'
  | 'explosion'
  | 'wing';

type Wave = OscillatorType;

export class AudioSystem {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private enabled = true;
  private volume = 0.7;
  private lastPlayed = new Map<Sfx, number>();

  constructor() {
    const unlock = () => {
      this.ensure();
      if (this.ctx && this.ctx.state === 'suspended') void this.ctx.resume();
    };
    window.addEventListener('pointerdown', unlock, { capture: true });
    window.addEventListener('keydown', unlock, { capture: true });
  }

  setEnabled(on: boolean): void {
    this.enabled = on;
    this.applyVolume();
  }

  setVolume(v: number): void {
    this.volume = Math.max(0, Math.min(1, v));
    this.applyVolume();
  }

  private applyVolume(): void {
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(this.enabled ? this.volume * 0.55 : 0, this.ctx.currentTime, 0.02);
  }

  private ensure(): AudioContext | null {
    if (this.ctx) return this.ctx;
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    try {
      this.ctx = new Ctor();
    } catch {
      return null;
    }
    this.master = this.ctx.createGain();
    const comp = this.ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 4;
    this.master.connect(comp).connect(this.ctx.destination);
    const len = Math.floor(this.ctx.sampleRate * 0.6);
    this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    this.applyVolume();
    return this.ctx;
  }

  private tone(freq: number, start: number, dur: number, opts: { type?: Wave; gain?: number; to?: number; attack?: number } = {}): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = opts.type ?? 'sine';
    osc.frequency.setValueAtTime(freq, start);
    if (opts.to) osc.frequency.exponentialRampToValueAtTime(opts.to, start + dur);
    const peak = opts.gain ?? 0.3;
    const attack = opts.attack ?? 0.005;
    g.gain.setValueAtTime(0.0001, start);
    g.gain.exponentialRampToValueAtTime(peak, start + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    osc.connect(g).connect(this.master!);
    osc.start(start);
    osc.stop(start + dur + 0.05);
  }

  private noiseBurst(start: number, dur: number, opts: { gain?: number; freq?: number; to?: number; q?: number; type?: BiquadFilterType } = {}): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const filter = ctx.createBiquadFilter();
    filter.type = opts.type ?? 'bandpass';
    filter.frequency.setValueAtTime(opts.freq ?? 1200, start);
    if (opts.to) filter.frequency.exponentialRampToValueAtTime(opts.to, start + dur);
    filter.Q.value = opts.q ?? 1;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, start);
    g.gain.exponentialRampToValueAtTime(opts.gain ?? 0.3, start + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    src.connect(filter).connect(g).connect(this.master!);
    src.start(start);
    src.stop(start + dur + 0.05);
  }

  play(name: Sfx): void {
    if (!this.enabled || this.volume <= 0) return;
    const ctx = this.ensure();
    if (!ctx || !this.master || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    // Avoid stacking the same sound in the same instant (e.g. AoE hits).
    const last = this.lastPlayed.get(name) ?? -1;
    if (now - last < 0.035) return;
    this.lastPlayed.set(name, now);
    const t = now + 0.005;

    switch (name) {
      case 'tap':
        this.tone(660, t, 0.12, { to: 990, gain: 0.22, type: 'sine' });
        this.tone(1320, t + 0.02, 0.08, { gain: 0.06, type: 'triangle' });
        break;
      case 'nav':
        this.tone(784, t, 0.14, { gain: 0.18, type: 'triangle' });
        this.tone(1175, t + 0.07, 0.2, { gain: 0.16, type: 'sine' });
        break;
      case 'confirm':
        [523, 659, 784, 1047].forEach((f, i) => this.tone(f, t + i * 0.055, 0.22, { gain: 0.15, type: 'triangle' }));
        this.tone(2093, t + 0.22, 0.3, { gain: 0.05 });
        break;
      case 'back':
        this.tone(880, t, 0.1, { gain: 0.15, type: 'triangle' });
        this.tone(587, t + 0.07, 0.16, { gain: 0.15, type: 'triangle' });
        break;
      case 'locked':
        this.tone(220, t, 0.16, { to: 180, gain: 0.2, type: 'square', attack: 0.01 });
        break;
      case 'toggle':
        this.tone(1000, t, 0.06, { gain: 0.12, type: 'square' });
        this.tone(1500, t + 0.04, 0.08, { gain: 0.1, type: 'sine' });
        break;
      case 'turn':
        this.tone(1047, t, 0.12, { gain: 0.1 });
        this.tone(1568, t + 0.06, 0.16, { gain: 0.08 });
        break;
      case 'swing':
        this.noiseBurst(t, 0.16, { freq: 900, to: 3000, gain: 0.18, q: 0.8 });
        break;
      case 'hit':
        this.tone(160, t, 0.14, { to: 60, gain: 0.45, type: 'sine' });
        this.noiseBurst(t, 0.12, { freq: 2200, gain: 0.25, q: 0.7 });
        break;
      case 'hitAdv':
        this.tone(170, t, 0.16, { to: 60, gain: 0.5 });
        this.noiseBurst(t, 0.14, { freq: 2600, gain: 0.28, q: 0.7 });
        this.tone(1760, t + 0.02, 0.22, { gain: 0.12, type: 'triangle' });
        this.tone(2637, t + 0.06, 0.2, { gain: 0.07 });
        break;
      case 'heal':
        [784, 988, 1319, 1568].forEach((f, i) => this.tone(f, t + i * 0.06, 0.3, { gain: 0.08, type: 'sine' }));
        break;
      case 'buff':
        this.tone(523, t, 0.25, { to: 1047, gain: 0.12, type: 'triangle' });
        this.tone(1568, t + 0.12, 0.2, { gain: 0.06 });
        break;
      case 'ultReady':
        this.tone(1319, t, 0.15, { gain: 0.1 });
        this.tone(1976, t + 0.08, 0.25, { gain: 0.09 });
        break;
      case 'ult':
        this.noiseBurst(t, 0.55, { freq: 400, to: 4000, gain: 0.22, q: 0.6 });
        [392, 523, 659, 784].forEach((f) => this.tone(f, t + 0.2, 0.7, { gain: 0.07, type: 'triangle', attack: 0.04 }));
        this.tone(1568, t + 0.35, 0.6, { gain: 0.06 });
        break;
      case 'death':
        this.tone(660, t, 0.4, { to: 220, gain: 0.15, type: 'triangle' });
        this.noiseBurst(t + 0.05, 0.35, { freq: 3000, to: 6000, gain: 0.08, q: 2 });
        break;
      case 'victory':
        [523, 659, 784, 1047, 784, 1047].forEach((f, i) => this.tone(f, t + i * 0.11, i === 5 ? 0.7 : 0.18, { gain: 0.16, type: 'triangle' }));
        this.tone(2093, t + 0.6, 0.6, { gain: 0.05 });
        break;
      case 'defeat':
        [523, 466, 392, 311].forEach((f, i) => this.tone(f, t + i * 0.16, 0.35, { gain: 0.14, type: 'triangle' }));
        break;
      case 'whoosh':
        this.noiseBurst(t, 0.45, { freq: 300, to: 2400, gain: 0.16, q: 0.5 });
        break;
      case 'gear':
        // clockwork ratchet: quick metallic ticks
        for (let i = 0; i < 6; i++) {
          this.noiseBurst(t + i * 0.045, 0.03, { freq: 4200 - i * 200, gain: 0.14, q: 6 });
          this.tone(1800 + (i % 2) * 400, t + i * 0.045, 0.03, { gain: 0.04, type: 'square' });
        }
        break;
      case 'clank':
        this.tone(220, t, 0.18, { to: 120, gain: 0.32, type: 'triangle' });
        this.tone(1240, t, 0.32, { to: 1180, gain: 0.1, type: 'square' });
        this.tone(1870, t + 0.005, 0.25, { gain: 0.06, type: 'sine' });
        this.noiseBurst(t, 0.08, { freq: 3500, gain: 0.25, q: 1.5 });
        break;
      case 'shield':
        this.tone(660, t, 0.4, { to: 990, gain: 0.1, type: 'sine', attack: 0.02 });
        this.tone(1320, t + 0.04, 0.45, { to: 1980, gain: 0.06, type: 'sine', attack: 0.02 });
        this.noiseBurst(t, 0.35, { freq: 5000, to: 8000, gain: 0.05, q: 3 });
        break;
      case 'taunt':
        this.tone(330, t, 0.2, { gain: 0.16, type: 'sawtooth', attack: 0.01 });
        this.tone(440, t + 0.12, 0.3, { gain: 0.14, type: 'sawtooth', attack: 0.01 });
        this.tone(880, t + 0.12, 0.3, { gain: 0.05, type: 'square', attack: 0.01 });
        break;
      case 'construct':
        this.tone(55, t, 0.9, { to: 110, gain: 0.35, type: 'sawtooth', attack: 0.15 });
        this.noiseBurst(t, 0.9, { freq: 200, to: 900, gain: 0.12, q: 0.8, type: 'lowpass' });
        for (let i = 0; i < 4; i++) this.tone(600 + i * 150, t + 0.15 + i * 0.16, 0.12, { gain: 0.08, type: 'square' });
        break;
      case 'fire':
        this.noiseBurst(t, 0.45, { freq: 500, to: 1800, gain: 0.26, q: 0.7, type: 'lowpass' });
        for (let i = 0; i < 5; i++) this.noiseBurst(t + 0.05 + Math.random() * 0.3, 0.03, { freq: 3000 + Math.random() * 3000, gain: 0.08, q: 4 });
        break;
      case 'roar':
        this.tone(180, t, 0.75, { to: 70, gain: 0.3, type: 'sawtooth', attack: 0.06 });
        this.tone(240, t, 0.7, { to: 95, gain: 0.16, type: 'square', attack: 0.06 });
        this.noiseBurst(t, 0.75, { freq: 700, to: 250, gain: 0.22, q: 0.9 });
        break;
      case 'explosion':
        this.tone(90, t, 0.6, { to: 35, gain: 0.55, type: 'sine' });
        this.noiseBurst(t, 0.7, { freq: 1600, to: 200, gain: 0.4, q: 0.6, type: 'lowpass' });
        this.noiseBurst(t + 0.02, 0.25, { freq: 4000, gain: 0.12, q: 1 });
        break;
      case 'wing':
        this.noiseBurst(t, 0.16, { freq: 260, to: 700, gain: 0.3, q: 1, type: 'lowpass' });
        this.noiseBurst(t + 0.24, 0.16, { freq: 260, to: 700, gain: 0.24, q: 1, type: 'lowpass' });
        break;
    }
  }
}
