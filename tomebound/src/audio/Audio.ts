/**
 * Procedural audio: every sound effect and the adaptive music are synthesized
 * with WebAudio at runtime, so the game ships with zero audio files.
 */

export type SfxName =
  | 'bolt'
  | 'boltHit'
  | 'lanceCharge'
  | 'lance'
  | 'novaCharge'
  | 'nova'
  | 'dodge'
  | 'playerHurt'
  | 'playerDeath'
  | 'enemyHit'
  | 'enemyDeath'
  | 'enemyCast'
  | 'gloomWindup'
  | 'lunge'
  | 'guardWindup'
  | 'slam'
  | 'wraithCharge'
  | 'blink'
  | 'summon'
  | 'bossRoar'
  | 'bossCharge'
  | 'bossVolley'
  | 'bossGrasp'
  | 'bossRise'
  | 'bossSlam'
  | 'bossDeath'
  | 'gateClose'
  | 'gateOpen'
  | 'sealBreak'
  | 'roomClear'
  | 'victory'
  | 'pickup'
  | 'dummyHit'
  | 'uiClick'
  | 'portal';

export interface PlayOptions {
  pitch?: number;
  volume?: number;
  pan?: number;
}

type Mood = 'hub' | 'dungeon' | 'none';

const MIN_INTERVAL: Partial<Record<SfxName, number>> = {
  enemyHit: 0.035,
  boltHit: 0.03,
  bolt: 0.03,
  enemyCast: 0.05,
  summon: 0.05,
  dummyHit: 0.06,
  enemyDeath: 0.04,
};

const midi = (n: number) => 440 * Math.pow(2, (n - 69) / 12);

export class Audio {
  ctx: AudioContext | null = null;
  private master!: GainNode;
  private sfx!: GainNode;
  private music!: GainNode;
  private reverb!: ConvolverNode;
  private reverbSend!: GainNode;
  private noiseBuf!: AudioBuffer;
  private last = new Map<SfxName, number>();
  private active = new Map<SfxName, { stop: (t: number) => void }[]>();
  private _muted = false;
  private mood: Mood = 'none';
  private intensity = 0;
  private nextBar = 0;
  private nextBeat = 0;
  private beatIndex = 0;
  private chordIndex = 0;
  private nextBell = 0;
  private padVoices: { stop: (t: number) => void }[] = [];

  get muted(): boolean {
    return this._muted;
  }

  /** Must be called from a user gesture (browser autoplay policy). */
  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this._muted ? 0 : 0.8;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 4;
    comp.attack.value = 0.004;
    comp.release.value = 0.2;
    this.master.connect(comp).connect(ctx.destination);
    this.sfx = ctx.createGain();
    this.sfx.gain.value = 0.9;
    this.music = ctx.createGain();
    this.music.gain.value = 0.42;
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = this.makeImpulse(2.8, 2.5);
    this.reverbSend = ctx.createGain();
    this.reverbSend.gain.value = 0.35;
    this.sfx.connect(this.master);
    this.music.connect(this.master);
    this.reverbSend.connect(this.reverb).connect(this.master);
    this.sfx.connect(this.reverbSend);
    const musicRev = ctx.createGain();
    musicRev.gain.value = 0.9;
    this.music.connect(musicRev).connect(this.reverb);
    // shared white noise
    const len = ctx.sampleRate * 1.5;
    this.noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    if (this.mood !== 'none') this.startMood(this.mood);
  }

  setMuted(m: boolean): void {
    this._muted = m;
    if (this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.8, this.ctx.currentTime, 0.05);
  }

  /** Pause/resume all audio (game pause, tab hidden). */
  suspend(on: boolean): void {
    if (!this.ctx) return;
    if (on) void this.ctx.suspend();
    else void this.ctx.resume();
  }

  private makeImpulse(seconds: number, decay: number): AudioBuffer {
    const ctx = this.ctx!;
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const ch = buf.getChannelData(c);
      for (let i = 0; i < len; i++) ch[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
    }
    return buf;
  }

  /* ------------------------------------------------------------ primitives --- */

  private env(g: GainNode, t: number, peak: number, attack: number, dur: number): void {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(attack + 0.01, dur));
  }

  private out(pan: number | undefined, dest?: AudioNode): AudioNode {
    const ctx = this.ctx!;
    if (pan === undefined || !ctx.createStereoPanner) return dest ?? this.sfx;
    const p = ctx.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, pan));
    p.connect(dest ?? this.sfx);
    return p;
  }

  private tone(o: { type: OscillatorType; f0: number; f1?: number; t: number; dur: number; vol: number; attack?: number; pan?: number; detune?: number; dest?: AudioNode; filter?: number }): { stop: (t: number) => void } {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    osc.type = o.type;
    osc.frequency.setValueAtTime(o.f0, o.t);
    if (o.f1) osc.frequency.exponentialRampToValueAtTime(Math.max(1, o.f1), o.t + o.dur);
    if (o.detune) osc.detune.value = o.detune;
    const g = ctx.createGain();
    this.env(g, o.t, o.vol, o.attack ?? 0.005, o.dur);
    let node: AudioNode = osc;
    if (o.filter) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = o.filter;
      node.connect(f);
      node = f;
    }
    node.connect(g).connect(this.out(o.pan, o.dest));
    osc.start(o.t);
    osc.stop(o.t + o.dur + 0.05);
    return { stop: (t: number) => { try { g.gain.cancelScheduledValues(t); g.gain.setTargetAtTime(0.0001, t, 0.02); osc.stop(t + 0.1); } catch { /* already stopped */ } } };
  }

  private noise(o: { t: number; dur: number; vol: number; type: BiquadFilterType; f0: number; f1?: number; q?: number; attack?: number; pan?: number; dest?: AudioNode }): { stop: (t: number) => void } {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = o.type;
    f.frequency.setValueAtTime(o.f0, o.t);
    if (o.f1) f.frequency.exponentialRampToValueAtTime(Math.max(20, o.f1), o.t + o.dur);
    f.Q.value = o.q ?? 1;
    const g = ctx.createGain();
    this.env(g, o.t, o.vol, o.attack ?? 0.005, o.dur);
    src.connect(f).connect(g).connect(this.out(o.pan, o.dest));
    src.start(o.t, Math.random());
    src.stop(o.t + o.dur + 0.05);
    return { stop: (t: number) => { try { g.gain.cancelScheduledValues(t); g.gain.setTargetAtTime(0.0001, t, 0.02); src.stop(t + 0.1); } catch { /* already stopped */ } } };
  }

  /* ---------------------------------------------------------------- effects --- */

  play(name: SfxName, opts: PlayOptions = {}): void {
    const ctx = this.ctx;
    if (!ctx || this._muted) return;
    const now = ctx.currentTime;
    const min = MIN_INTERVAL[name];
    if (min !== undefined) {
      const last = this.last.get(name) ?? -1;
      if (now - last < min) return;
    }
    this.last.set(name, now);
    const p = opts.pitch ?? 1;
    const v = opts.volume ?? 1;
    const pan = opts.pan;
    const t = now + 0.005;
    const voices: { stop: (t: number) => void }[] = [];
    const add = (x: { stop: (t: number) => void }) => voices.push(x);
    switch (name) {
      case 'bolt':
        add(this.tone({ type: 'triangle', f0: 900 * p, f1: 1700 * p, t, dur: 0.09, vol: 0.12 * v, pan }));
        add(this.tone({ type: 'sine', f0: 2400 * p, f1: 1200 * p, t, dur: 0.12, vol: 0.05 * v, pan }));
        add(this.noise({ t, dur: 0.07, vol: 0.05 * v, type: 'highpass', f0: 3000, pan }));
        break;
      case 'boltHit':
        add(this.noise({ t, dur: 0.12, vol: 0.14 * v, type: 'bandpass', f0: 1800 * p, f1: 500, q: 1.5, pan }));
        add(this.tone({ type: 'sine', f0: 320 * p, f1: 120, t, dur: 0.1, vol: 0.12 * v, pan }));
        break;
      case 'lanceCharge':
        add(this.tone({ type: 'sawtooth', f0: 220, f1: 880, t, dur: 0.3, vol: 0.07 * v, attack: 0.25, filter: 1600 }));
        add(this.tone({ type: 'sine', f0: 440, f1: 1760, t, dur: 0.3, vol: 0.06 * v, attack: 0.2 }));
        break;
      case 'lance':
        add(this.noise({ t, dur: 0.45, vol: 0.22 * v, type: 'bandpass', f0: 3000, f1: 400, q: 0.8 }));
        add(this.tone({ type: 'sawtooth', f0: 1400, f1: 180, t, dur: 0.35, vol: 0.12 * v, filter: 3500 }));
        add(this.tone({ type: 'sine', f0: 110, f1: 40, t, dur: 0.4, vol: 0.3 * v }));
        add(this.tone({ type: 'triangle', f0: 1760, f1: 2640, t, dur: 0.25, vol: 0.05 * v }));
        break;
      case 'novaCharge':
        add(this.tone({ type: 'sine', f0: 200, f1: 600, t, dur: 0.2, vol: 0.1 * v, attack: 0.15 }));
        add(this.noise({ t, dur: 0.2, vol: 0.06 * v, type: 'bandpass', f0: 600, f1: 3000, q: 2, attack: 0.15 }));
        break;
      case 'nova':
        add(this.tone({ type: 'sine', f0: 140, f1: 35, t, dur: 0.6, vol: 0.45 * v }));
        add(this.noise({ t, dur: 0.6, vol: 0.25 * v, type: 'lowpass', f0: 4000, f1: 200, q: 0.7 }));
        for (const m of [1, 1.5, 2, 3]) add(this.tone({ type: 'sine', f0: 660 * m, t: t + 0.02, dur: 0.7, vol: 0.03 * v }));
        break;
      case 'dodge':
        add(this.noise({ t, dur: 0.22, vol: 0.16 * v, type: 'bandpass', f0: 600, f1: 2400, q: 1.2 }));
        add(this.tone({ type: 'sine', f0: 500, f1: 1100, t, dur: 0.12, vol: 0.05 * v }));
        break;
      case 'playerHurt':
        add(this.tone({ type: 'square', f0: 220, f1: 90, t, dur: 0.2, vol: 0.1 * v, filter: 900 }));
        add(this.noise({ t, dur: 0.15, vol: 0.18 * v, type: 'lowpass', f0: 1800, f1: 300 }));
        break;
      case 'playerDeath':
        add(this.tone({ type: 'sawtooth', f0: 330, f1: 55, t, dur: 1.4, vol: 0.14 * v, filter: 1200 }));
        add(this.tone({ type: 'sine', f0: 220, f1: 50, t, dur: 1.6, vol: 0.2 * v }));
        break;
      case 'enemyHit':
        add(this.noise({ t, dur: 0.08, vol: 0.12 * v, type: 'bandpass', f0: 1200 * p, f1: 400, q: 2, pan }));
        add(this.tone({ type: 'triangle', f0: 260 * p, f1: 110, t, dur: 0.08, vol: 0.1 * v, pan }));
        break;
      case 'enemyDeath':
        add(this.tone({ type: 'sawtooth', f0: 600 * p, f1: 70, t, dur: 0.35, vol: 0.09 * v, filter: 1800, pan }));
        add(this.noise({ t, dur: 0.4, vol: 0.14 * v, type: 'bandpass', f0: 900, f1: 200, q: 1, pan }));
        add(this.tone({ type: 'sine', f0: 1200 * p, f1: 2400 * p, t: t + 0.05, dur: 0.3, vol: 0.04 * v, pan }));
        break;
      case 'enemyCast':
        add(this.tone({ type: 'square', f0: 520 * p, f1: 300 * p, t, dur: 0.18, vol: 0.05 * v, filter: 1400 }));
        add(this.tone({ type: 'square', f0: 554 * p, f1: 318 * p, t, dur: 0.18, vol: 0.05 * v, filter: 1400 }));
        break;
      case 'gloomWindup':
        add(this.tone({ type: 'square', f0: 300 * p, f1: 520 * p, t, dur: 0.3, vol: 0.05 * v, filter: 1200 }));
        break;
      case 'lunge':
        add(this.noise({ t, dur: 0.18, vol: 0.1 * v, type: 'bandpass', f0: 800 * p, f1: 1600 * p, q: 2 }));
        break;
      case 'guardWindup':
        add(this.tone({ type: 'sawtooth', f0: 70, f1: 140, t, dur: 0.9, vol: 0.12 * v, attack: 0.5, filter: 500 }));
        add(this.noise({ t, dur: 0.9, vol: 0.05 * v, type: 'lowpass', f0: 300, f1: 900, attack: 0.6 }));
        break;
      case 'slam':
        add(this.tone({ type: 'sine', f0: 120 * p, f1: 30, t, dur: 0.55, vol: 0.55 * v }));
        add(this.noise({ t, dur: 0.5, vol: 0.3 * v, type: 'lowpass', f0: 1400, f1: 120 }));
        add(this.noise({ t: t + 0.03, dur: 0.25, vol: 0.08 * v, type: 'bandpass', f0: 3000, q: 3 }));
        break;
      case 'wraithCharge':
        add(this.tone({ type: 'sine', f0: 300, f1: 900, t, dur: 0.75, vol: 0.06 * v, attack: 0.6 }));
        add(this.tone({ type: 'sine', f0: 317, f1: 950, t, dur: 0.75, vol: 0.06 * v, attack: 0.6 }));
        break;
      case 'blink':
        add(this.tone({ type: 'sine', f0: 1600 * p, f1: 200 * p, t, dur: 0.25, vol: 0.08 * v }));
        add(this.noise({ t, dur: 0.25, vol: 0.08 * v, type: 'highpass', f0: 2000, f1: 500 }));
        break;
      case 'summon':
        add(this.tone({ type: 'triangle', f0: 200 * p, f1: 800 * p, t, dur: 0.5, vol: 0.05 * v, attack: 0.3 }));
        add(this.noise({ t, dur: 0.5, vol: 0.05 * v, type: 'bandpass', f0: 400, f1: 2000, q: 3, attack: 0.3 }));
        break;
      case 'bossRoar':
        for (const d of [0, 7, -12]) add(this.tone({ type: 'sawtooth', f0: 90 * p, f1: 55 * p, t, dur: 1.8, vol: 0.12 * v, attack: 0.15, detune: d * 100 + Math.random() * 20, filter: 700 }));
        add(this.noise({ t, dur: 1.6, vol: 0.18 * v, type: 'bandpass', f0: 500, f1: 180, q: 1.4, attack: 0.2 }));
        break;
      case 'bossCharge':
        add(this.tone({ type: 'sine', f0: 180, f1: 720, t, dur: 0.65, vol: 0.1 * v, attack: 0.5 }));
        add(this.noise({ t, dur: 0.65, vol: 0.06 * v, type: 'bandpass', f0: 300, f1: 2400, q: 3, attack: 0.5 }));
        break;
      case 'bossVolley':
        add(this.tone({ type: 'square', f0: 330, f1: 160, t, dur: 0.22, vol: 0.08 * v, filter: 1600 }));
        add(this.noise({ t, dur: 0.18, vol: 0.12 * v, type: 'bandpass', f0: 1400, f1: 500, q: 1 }));
        break;
      case 'bossGrasp':
        add(this.tone({ type: 'sawtooth', f0: 110, f1: 220, t, dur: 1.0, vol: 0.09 * v, attack: 0.7, filter: 700 }));
        break;
      case 'bossRise':
        add(this.tone({ type: 'sawtooth', f0: 60, f1: 160, t, dur: 0.85, vol: 0.12 * v, attack: 0.6, filter: 600 }));
        add(this.noise({ t, dur: 0.85, vol: 0.08 * v, type: 'bandpass', f0: 200, f1: 1200, q: 2, attack: 0.6 }));
        break;
      case 'bossSlam':
        add(this.tone({ type: 'sine', f0: 90, f1: 25, t, dur: 0.9, vol: 0.6 * v }));
        add(this.noise({ t, dur: 0.8, vol: 0.35 * v, type: 'lowpass', f0: 2000, f1: 80 }));
        add(this.tone({ type: 'triangle', f0: 880, f1: 220, t, dur: 0.5, vol: 0.05 * v }));
        break;
      case 'bossDeath':
        for (const d of [0, 5, 12]) add(this.tone({ type: 'sawtooth', f0: 220 * Math.pow(2, d / 12), f1: 40, t, dur: 2.8, vol: 0.09 * v, filter: 1400 }));
        add(this.noise({ t, dur: 2.8, vol: 0.2 * v, type: 'lowpass', f0: 3000, f1: 60 }));
        break;
      case 'gateClose':
        add(this.noise({ t, dur: 0.35, vol: 0.18 * v, type: 'bandpass', f0: 700, f1: 300, q: 4 }));
        add(this.tone({ type: 'sine', f0: 80, f1: 50, t, dur: 0.4, vol: 0.3 * v }));
        for (const f of [1312, 1877, 2410]) add(this.tone({ type: 'sine', f0: f, t: t + 0.02, dur: 0.6, vol: 0.02 * v }));
        break;
      case 'gateOpen':
        add(this.noise({ t, dur: 0.6, vol: 0.1 * v, type: 'bandpass', f0: 300, f1: 900, q: 3 }));
        for (const f of [880, 1320]) add(this.tone({ type: 'sine', f0: f, t, dur: 0.6, vol: 0.03 * v }));
        break;
      case 'sealBreak':
        add(this.noise({ t, dur: 1.4, vol: 0.2 * v, type: 'lowpass', f0: 4000, f1: 100 }));
        for (const [i, n] of [62, 66, 69, 74].entries()) add(this.tone({ type: 'triangle', f0: midi(n), t: t + i * 0.09, dur: 1.4, vol: 0.06 * v }));
        break;
      case 'roomClear':
        for (const [i, n] of [69, 73, 76, 81].entries()) add(this.tone({ type: 'triangle', f0: midi(n), t: t + i * 0.08, dur: 0.9, vol: 0.06 * v }));
        break;
      case 'victory':
        for (const [i, n] of [62, 66, 69, 74, 78, 81].entries()) add(this.tone({ type: 'triangle', f0: midi(n), t: t + i * 0.12, dur: 2.2, vol: 0.07 * v }));
        add(this.tone({ type: 'sine', f0: midi(50), t, dur: 2.5, vol: 0.12 * v, attack: 0.1 }));
        break;
      case 'pickup':
        add(this.tone({ type: 'sine', f0: 880, f1: 1760, t, dur: 0.18, vol: 0.08 * v }));
        add(this.tone({ type: 'sine', f0: 1320, f1: 2640, t: t + 0.05, dur: 0.2, vol: 0.05 * v }));
        break;
      case 'dummyHit':
        add(this.noise({ t, dur: 0.1, vol: 0.12 * v, type: 'bandpass', f0: 700 * p, q: 2 }));
        add(this.tone({ type: 'triangle', f0: 180 * p, f1: 90, t, dur: 0.12, vol: 0.12 * v }));
        break;
      case 'uiClick':
        add(this.tone({ type: 'sine', f0: 1200, f1: 900, t, dur: 0.06, vol: 0.06 * v }));
        break;
      case 'portal':
        add(this.tone({ type: 'sine', f0: 220, f1: 1760, t, dur: 1.0, vol: 0.12 * v, attack: 0.3 }));
        add(this.noise({ t, dur: 1.2, vol: 0.15 * v, type: 'bandpass', f0: 300, f1: 4000, q: 2, attack: 0.4 }));
        for (const [i, n] of [74, 78, 81, 86].entries()) add(this.tone({ type: 'triangle', f0: midi(n), t: t + 0.3 + i * 0.08, dur: 1.2, vol: 0.04 * v }));
        break;
    }
    const list = this.active.get(name) ?? [];
    list.push(...voices);
    if (list.length > 24) list.splice(0, list.length - 24);
    this.active.set(name, list);
  }

  /** Cut a (charging) sound short. */
  stop(name: SfxName): void {
    if (!this.ctx) return;
    const list = this.active.get(name);
    if (!list) return;
    for (const v of list) v.stop(this.ctx.currentTime);
    this.active.set(name, []);
  }

  /* ------------------------------------------------------------------ music --- */

  setMood(m: Mood): void {
    if (this.mood === m) return;
    this.mood = m;
    this.intensity = 0;
    if (this.ctx) this.startMood(m);
  }

  setMusicIntensity(level: number): void {
    this.intensity = level;
  }

  private startMood(_m: Mood): void {
    const ctx = this.ctx!;
    for (const v of this.padVoices) v.stop(ctx.currentTime);
    this.padVoices = [];
    this.nextBar = ctx.currentTime + 0.2;
    this.nextBeat = ctx.currentTime + 0.2;
    this.nextBell = ctx.currentTime + 1.5;
    this.chordIndex = 0;
  }

  /** Lookahead scheduler for the generative score; call every frame. */
  update(): void {
    const ctx = this.ctx;
    if (!ctx || this.mood === 'none' || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const ahead = now + 0.25;
    const hub = this.mood === 'hub';
    // chord progressions (MIDI roots) — hub: warm lydian; dungeon: dark aeolian
    const chords = hub
      ? [
          [50, 57, 62, 66, 69],
          [55, 59, 62, 66, 71],
          [52, 59, 64, 67, 71],
          [57, 61, 64, 69, 73],
        ]
      : [
          [38, 45, 50, 53, 57],
          [34, 41, 46, 50, 53],
          [36, 43, 48, 51, 55],
          [33, 40, 45, 48, 52],
        ];
    const barLen = hub ? 7 : 6;
    if (this.nextBar < ahead) {
      const t = this.nextBar;
      const chord = chords[this.chordIndex % chords.length];
      this.chordIndex++;
      for (const n of chord) {
        for (const det of [-6, 6]) {
          this.padVoices.push(
            this.tone({ type: hub ? 'triangle' : 'sawtooth', f0: midi(n), t, dur: barLen + 1.5, vol: hub ? 0.035 : 0.022, attack: 2.2, detune: det, dest: this.music, filter: hub ? 1600 : 900 }),
          );
        }
      }
      // sub drone
      this.padVoices.push(this.tone({ type: 'sine', f0: midi(chord[0] - 12), t, dur: barLen + 1, vol: 0.08, attack: 1.5, dest: this.music }));
      if (this.padVoices.length > 60) this.padVoices.splice(0, this.padVoices.length - 60);
      this.nextBar += barLen;
    }
    // sparse bells
    if (this.nextBell < ahead) {
      const t = this.nextBell;
      const chord = chords[(this.chordIndex + chords.length - 1) % chords.length];
      const n = chord[1 + Math.floor(Math.random() * (chord.length - 1))] + 12 + (Math.random() < 0.3 ? 12 : 0);
      this.tone({ type: 'sine', f0: midi(n), t, dur: 2.4, vol: 0.04, dest: this.music });
      this.tone({ type: 'sine', f0: midi(n) * 2.01, t, dur: 1.2, vol: 0.012, dest: this.music });
      this.nextBell += (hub ? 1.6 : 2.4) + Math.random() * 2.5;
    }
    // combat percussion
    if (this.intensity > 0) {
      const bpm = this.intensity >= 2 ? 124 : 104;
      const beat = 60 / bpm / 2; // eighth notes
      if (this.nextBeat < now) this.nextBeat = now + 0.05;
      while (this.nextBeat < ahead) {
        const t = this.nextBeat;
        const i = this.beatIndex++ % 16;
        if (i % 8 === 0 || (this.intensity >= 2 && i % 8 === 6)) {
          this.tone({ type: 'sine', f0: 95, f1: 38, t, dur: 0.35, vol: 0.35, dest: this.music });
        }
        if (i % 8 === 4) this.noise({ t, dur: 0.18, vol: 0.08, type: 'bandpass', f0: 1800, f1: 900, q: 1, dest: this.music });
        if (i % 2 === 1) this.noise({ t, dur: 0.04, vol: 0.025, type: 'highpass', f0: 7000, dest: this.music });
        if (this.intensity >= 2) {
          const chord = chords[(this.chordIndex + chords.length - 1) % chords.length];
          const bass = [0, 0, 7, 0, 12, 0, 7, 10][i % 8];
          this.tone({ type: 'sawtooth', f0: midi(chord[0] + bass), t, dur: beat * 0.9, vol: 0.05, dest: this.music, filter: 700 });
        }
        this.nextBeat += beat;
      }
    } else {
      this.nextBeat = now + 0.1;
    }
  }
}
