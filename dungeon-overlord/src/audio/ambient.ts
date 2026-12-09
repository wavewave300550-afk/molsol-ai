// Cave ambience: two layers of wind, random water drips and distant rumbles.
import { noiseBuffer, Synth } from './synth';

export class Ambience {
  private sources: AudioScheduledSourceNode[] = [];
  private timers: ReturnType<typeof setTimeout>[] = [];
  private running = false;
  private s: Synth;

  constructor(private ctx: BaseAudioContext, private bus: AudioNode, rev: AudioNode) {
    this.s = new Synth(ctx, bus, rev);
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    const ctx = this.ctx;
    const t = ctx.currentTime + 0.05;
    this.wind(t, 'brown', 320, 0.6, 0.07, 0.22, 0.45);
    this.wind(t, 'pink', 1300, 1.2, 0.045, 0.05, 0.035);
    this.dripLoop();
    this.rumbleLoop();
  }

  stop(): void {
    this.running = false;
    for (const tm of this.timers) clearTimeout(tm);
    this.timers = [];
    const at = this.ctx.currentTime + 1.6;
    for (const s of this.sources) {
      try { s.stop(at); } catch { /* already stopped */ }
    }
    this.sources = [];
  }

  private wind(t: number, kind: 'brown' | 'pink', freq: number, q: number, lfoRate: number, lfoDepth: number, level: number): void {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer(ctx, kind);
    src.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = freq;
    bp.Q.value = q;
    // slow sweep of the filter = gusts
    const lfo = ctx.createOscillator();
    lfo.frequency.value = lfoRate;
    const lfoG = ctx.createGain();
    lfoG.gain.value = freq * 0.45;
    lfo.connect(lfoG);
    lfoG.connect(bp.frequency);
    const amp = ctx.createGain();
    amp.gain.value = level;
    const lfo2 = ctx.createOscillator();
    lfo2.frequency.value = lfoRate * 0.71;
    const lfo2G = ctx.createGain();
    lfo2G.gain.value = level * lfoDepth * 2;
    lfo2.connect(lfo2G);
    lfo2G.connect(amp.gain);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(1, t + 2.5);
    src.connect(bp);
    bp.connect(amp);
    amp.connect(env);
    env.connect(this.bus);
    src.start(t, Math.random() * 1.5);
    lfo.start(t);
    lfo2.start(t);
    this.sources.push(src, lfo, lfo2);
  }

  private later(fn: () => void, ms: number): void {
    const tm = setTimeout(() => {
      this.timers = this.timers.filter((x) => x !== tm);
      if (this.running) fn();
    }, ms);
    this.timers.push(tm);
  }

  private drip(t: number): void {
    const ctx = this.ctx;
    let out: AudioNode = this.bus;
    if (typeof (ctx as AudioContext).createStereoPanner === 'function') {
      const p = ctx.createStereoPanner();
      p.pan.value = Math.random() * 1.6 - 0.8;
      p.connect(this.bus);
      out = p;
      setTimeout(() => p.disconnect(), 1500);
    }
    const f0 = 1100 + Math.random() * 1500;
    this.s.tone({ f: f0, f2: f0 * 0.55, ft: 0.06, t, dur: 0.22, a: 0.002, g: 0.04 + Math.random() * 0.06, rev: 0.9, out });
  }

  private dripLoop(): void {
    const t = this.ctx.currentTime + 0.02;
    this.drip(t);
    if (Math.random() < 0.3) this.drip(t + 0.12 + Math.random() * 0.2);
    this.later(() => this.dripLoop(), 900 + Math.random() * 3200);
  }

  private rumbleLoop(): void {
    this.later(() => {
      const t = this.ctx.currentTime + 0.02;
      this.s.noise({ kind: 'brown', t, dur: 3.5, a: 1.4, hold: 0.6, g: 0.28, filter: { type: 'lowpass', f: 130 }, rev: 0.3 });
      this.rumbleLoop();
    }, 12000 + Math.random() * 16000);
  }
}
