// Procedural dark-fantasy score: one MusicLayer per mode, scheduled on a 16-step grid
// with a lookahead timer. Layers cross-fade when the mode changes.
import { mtof, Synth } from './synth';

export type LayerMode = 'menu' | 'build' | 'combat' | 'hero';

interface Chord { r: number; minor: boolean }
const C = (r: number, minor: boolean): Chord => ({ r, minor });
// chords in D minor (root = semitones above D)
const i = C(0, true), bII = C(1, false), III = C(3, false), iv = C(5, true), v = C(7, true),
  VI = C(8, false), VII = C(10, false);

const PROGS: Record<LayerMode, Chord[][]> = {
  menu: [[i, VI, III, VII], [i, bII, i, v], [i, iv, VI, v], [i, VI, iv, bII]],
  build: [[i, VII, VI, VII], [i, III, VII, iv], [i, VI, III, v], [i, iv, i, VII]],
  combat: [[i, i, VI, VII], [i, bII, i, VII], [i, VI, iv, v], [i, VII, VI, bII]],
  hero: [[i, VI, III, VII], [i, VII, VI, v], [VI, VII, i, i], [i, bII, VI, VII]],
};
const BPM: Record<LayerMode, number> = { menu: 54, build: 70, combat: 112, hero: 126 };
// D natural minor
const SCALE = [0, 2, 3, 5, 7, 8, 10];
const D2 = 38;

const tones = (c: Chord) => [c.r, c.r + (c.minor ? 3 : 4), c.r + 7];
const f = (m: number) => mtof(m);

export class MusicLayer {
  readonly gain: GainNode;
  private revGain: GainNode;
  private s: Synth;
  private next: number;
  private step = 0;
  private bar = 0;
  private prog: Chord[];
  private progIdx: number;
  private chord: Chord = i;
  private mel = 7;
  private arp = 0;
  readonly stepDur: number;
  /** time after which the layer has faded out and can be dropped */
  deadAt = Infinity;

  constructor(private ctx: BaseAudioContext, readonly mode: LayerMode, bus: AudioNode, revBus: AudioNode, start: number) {
    this.gain = ctx.createGain();
    this.gain.gain.value = 0.0001;
    this.gain.connect(bus);
    this.revGain = ctx.createGain();
    this.revGain.gain.value = 0.0001;
    this.revGain.connect(revBus);
    this.s = new Synth(ctx, this.gain, this.revGain);
    this.next = start;
    this.stepDur = 60 / BPM[mode] / 4;
    this.progIdx = Math.floor(Math.random() * PROGS[mode].length);
    this.prog = PROGS[mode][this.progIdx];
  }

  fade(to: number, at: number, dur: number): void {
    for (const g of [this.gain.gain, this.revGain.gain]) {
      g.cancelScheduledValues(at);
      g.setValueAtTime(Math.max(0.0001, g.value), at);
      g.linearRampToValueAtTime(Math.max(0.0001, to), at + dur);
    }
    if (to <= 0.001) this.deadAt = at + dur + 0.1;
  }

  disconnect(): void {
    this.gain.disconnect();
    this.revGain.disconnect();
  }

  /** Schedule every step that starts before `until`. Skips ahead if the clock jumped (suspend/resume). */
  schedule(until: number, now: number): void {
    if (this.next < now - 0.25) {
      const skip = Math.ceil((now - this.next) / this.stepDur);
      this.next += skip * this.stepDur;
      this.step = (this.step + skip) % 16;
    }
    while (this.next < until) {
      if (this.next < this.deadAt) this.onStep(this.next, this.step);
      this.next += this.stepDur;
      this.step++;
      if (this.step >= 16) { this.step = 0; this.bar++; }
    }
  }

  private nextChord(): void {
    const pos = this.bar % this.prog.length;
    if (pos === 0 && this.bar > 0) {
      const all = PROGS[this.mode];
      let k = Math.floor(Math.random() * all.length);
      if (k === this.progIdx) k = (k + 1) % all.length;
      this.progIdx = k;
      this.prog = all[k];
    }
    this.chord = this.prog[pos];
  }

  private melodyNote(base: number, onChord: boolean): number {
    if (onChord) {
      const ct = tones(this.chord);
      return base + ct[Math.floor(Math.random() * 3)];
    }
    const steps = [-2, -1, -1, 1, 1, 2];
    this.mel = Math.max(0, Math.min(11, this.mel + steps[Math.floor(Math.random() * steps.length)]));
    return base + SCALE[this.mel % 7] + 12 * Math.floor(this.mel / 7);
  }

  private onStep(t: number, st: number): void {
    const s = this.s;
    const bar = this.stepDur * 16;
    if (st === 0) this.nextChord();
    const ct = tones(this.chord);
    const R = Math.random;

    switch (this.mode) {
      case 'menu': {
        if (st === 0) {
          s.choir(t, bar + 0.8, ct.map((n) => f(D2 + 24 + n)), 0.16, 0.6, 0.9, 1.4);
          // pedal drone on D with the chord root an octave up
          s.tone({ type: 'sawtooth', f: f(D2 - 12), t, dur: bar + 0.6, a: 1.0, hold: bar - 1.4, g: 0.07, filter: { type: 'lowpass', f: 180 } });
          s.tone({ type: 'sine', f: f(D2 + this.chord.r), t, dur: bar + 0.6, a: 1.0, hold: bar - 1.4, g: 0.08 });
          if (this.bar % 4 === 0) s.thud(t, 52, 30, 2.2, 0.22, 0.7);
        }
        if ((st === 0 && this.bar % 2 === 1) || ([4, 8, 10, 12, 14].includes(st) && R() < 0.3)) {
          s.fm(f(this.melodyNote(D2 + 36, st === 0)), t, 2.2, 0.05, 3.5, 1.8, 0.8);
        }
        break;
      }
      case 'build': {
        if (st === 0) {
          s.choir(t, bar + 0.6, ct.map((n) => f(D2 + 12 + n)), 0.1, 0.5, 0.8, 1.0);
          s.tone({ type: 'sine', f: f(D2 + this.chord.r), t, dur: bar, a: 0.3, hold: bar - 0.9, g: 0.12 });
          if (this.bar % 2 === 0) s.fm(f(D2 + 12 + this.chord.r), t, 2.5, 0.06, 1.41, 2.5, 0.7);
        }
        if (st % 2 === 0 && R() > 0.15) {
          const pat = [0, 1, 2, 3, 4, 5, 4, 3];
          const idx = pat[this.arp++ % pat.length];
          const n = D2 + 24 + ct[idx % 3] + (idx >= 3 ? 12 : 0);
          s.pluck(t, f(n), 0.55, 0.055, 0.45);
        }
        if (st === 8 && R() < 0.2) s.fm(f(this.melodyNote(D2 + 36, true)), t, 1.6, 0.03, 3.5, 1.5, 0.8);
        break;
      }
      case 'combat':
      case 'hero': {
        const hero = this.mode === 'hero';
        const phraseEnd = this.bar % 4 === 3;
        // drums
        const lowPat = [[0, 3, 6, 8, 11], [0, 3, 6, 8, 10, 11], [0, 6, 8, 9, 11]][this.bar % 3];
        if (phraseEnd && st >= 12) {
          s.taiko(t, 0.22 + (st - 12) * 0.05, 150 + (st - 12) * 10);
        } else {
          if (lowPat.includes(st)) s.taiko(t, st === 0 || st === 8 ? 0.42 : 0.28, 100);
          if (st === 4 || st === 12) s.taiko(t, 0.22, 165);
          if (hero && (st === 14 || st === 15)) s.taiko(t, 0.18, 190);
        }
        if (st % 2 === 1) s.hat(t, hero ? 0.035 : 0.025);
        if (hero && st === 0 && this.bar % 4 === 0) s.crash(t, 0.07);
        // bass ostinato
        if (st % 2 === 0) {
          const oct = st === 6 || st === 14 ? 12 : 0;
          s.tone({ type: 'sawtooth', f: f(D2 - 12 + this.chord.r + oct), t, dur: this.stepDur * 1.7, a: 0.004, g: 0.09, filter: { type: 'lowpass', f: 600, f2: 200, q: 3 } });
        }
        // string stabs
        if (st === 0 || st === 10 || (st === 6 && this.bar % 2 === 1)) {
          for (const n of ct) {
            s.tone({ type: 'sawtooth', f: f(D2 + 24 + n), detune: (R() - 0.5) * 14, t, dur: this.stepDur * 2.6, a: 0.01, g: 0.028, filter: { type: 'lowpass', f: 2200, f2: 700 }, rev: 0.3 });
          }
        }
        // 16th arpeggio
        if (R() > 0.12) {
          const n = D2 + 36 + ct[st % 3] + (st % 8 >= 6 ? 12 : 0);
          s.tone({ type: 'triangle', f: f(n), t, dur: 0.13, a: 0.003, g: hero ? 0.022 : 0.02, rev: 0.25 });
        }
        if (st === 0) {
          s.choir(t, bar + 0.3, [f(D2 + 12 + this.chord.r), f(D2 + 19 + this.chord.r)], hero ? 0.05 : 0.04, 0.4, 0.7, 0.3);
        }
        if (hero) {
          const brassHits = [0, 3, 6, 10, 12];
          if (brassHits.includes(st)) {
            const long = st === 12;
            s.brass(t, ct.map((n) => f(D2 + 12 + n)), long ? this.stepDur * 3.5 : this.stepDur * 1.6, long ? 0.1 : 0.075, 0.35);
          }
          if (st === 0) s.choir(t, bar + 0.5, ct.map((n) => f(D2 + 24 + n)), 0.07, 0.6, 1.2, 0.4);
        }
        break;
      }
    }
  }
}
