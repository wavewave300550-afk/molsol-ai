import { pickSample, type SampleBank, type SampleSet } from "./samples.ts";
import { mtof } from "./theory.ts";
import type { Inst, Layer, NoteEvent, Rand } from "./types.ts";

/**
 * The band: turns note events into Web Audio nodes.
 *
 * Each track has its own set of mixer channels (gain -> optional low-pass ->
 * pan, plus a send to the shared room), created the first time an instrument
 * plays. A note then costs only its own source(s) and an envelope gain:
 * - mallets, bass and drums replay baked buffers (1 source + 1 gain);
 * - the reed lead is one oscillator on a clarinet-like wave (odd harmonics)
 *   with a shared vibrato LFO and a breathy scoop into each note;
 * - pad, strings and brass play whole chords through one envelope gain.
 */

type Channel = "reed" | "kalimba" | "marimba" | "glock" | "xylo" | "bass" | "pad" | "brass" | "strings" | "kit" | "cymbals" | "shaker" | "perc";

interface ChannelSpec {
  readonly pan: number;
  /** Amount sent to the room effect. */
  readonly send: number;
  readonly lowpass?: number;
}

const CHANNELS: Readonly<Record<Channel, ChannelSpec>> = {
  reed: { pan: 0.06, send: 0.22, lowpass: 2600 },
  kalimba: { pan: 0.28, send: 0.26 },
  marimba: { pan: -0.24, send: 0.16 },
  glock: { pan: 0.4, send: 0.32, lowpass: 7000 },
  xylo: { pan: -0.42, send: 0.14, lowpass: 6500 },
  bass: { pan: 0, send: 0.03 },
  pad: { pan: 0, send: 0.3, lowpass: 1500 },
  brass: { pan: -0.14, send: 0.2 },
  strings: { pan: 0.18, send: 0.3, lowpass: 3400 },
  kit: { pan: 0, send: 0.07 },
  cymbals: { pan: 0.3, send: 0.08 },
  shaker: { pan: -0.32, send: 0.06 },
  perc: { pan: -0.16, send: 0.12 },
};

/** Mixer channel and level of each instrument (the mix lives here). */
export const INSTRUMENTS: Readonly<Record<Inst, { readonly ch: Channel; readonly gain: number }>> = {
  lead: { ch: "reed", gain: 0.3 },
  kalimba: { ch: "kalimba", gain: 0.3 },
  marimba: { ch: "marimba", gain: 0.4 },
  glock: { ch: "glock", gain: 0.13 },
  xylo: { ch: "xylo", gain: 0.16 },
  bass: { ch: "bass", gain: 0.48 },
  tuba: { ch: "bass", gain: 0.34 },
  pad: { ch: "pad", gain: 0.09 },
  brass: { ch: "brass", gain: 0.09 },
  strings: { ch: "strings", gain: 0.06 },
  kick: { ch: "kit", gain: 0.46 },
  snare: { ch: "kit", gain: 0.3 },
  tom: { ch: "kit", gain: 0.42 },
  crash: { ch: "cymbals", gain: 0.1 },
  hat: { ch: "cymbals", gain: 0.2 },
  hatOpen: { ch: "cymbals", gain: 0.1 },
  shaker: { ch: "shaker", gain: 0.28 },
  rim: { ch: "perc", gain: 0.3 },
  wood: { ch: "perc", gain: 0.3 },
};

/** How readily a note gives way when too many voices sound at once (0 first). */
export const LAYER_PRIORITY: Readonly<Record<Layer, 0 | 1 | 2>> = {
  lead: 2,
  bass: 2,
  drums: 2,
  fill: 2,
  counter: 1,
  comp: 1,
  pad: 1,
  brass: 1,
  strings: 1,
  perc: 1,
  sparkle: 0,
  frantic: 0,
};

/** Periodic waves for the oscillator instruments, made once per context. */
export interface Waves {
  readonly reed: PeriodicWave;
  readonly pad: PeriodicWave;
  readonly tuba: PeriodicWave;
  readonly strings: PeriodicWave;
}

const waveCache = new WeakMap<BaseAudioContext, Waves>();

function wave(ctx: BaseAudioContext, harmonics: readonly number[]): PeriodicWave {
  const real = new Float32Array(harmonics.length + 1);
  const imag = new Float32Array(harmonics.length + 1);
  harmonics.forEach((a, i) => (imag[i + 1] = a));
  return ctx.createPeriodicWave(real, imag);
}

export function waves(ctx: BaseAudioContext): Waves {
  let w = waveCache.get(ctx);
  if (!w) {
    w = {
      // Clarinet-like: strong odd harmonics, weak even ones.
      reed: wave(ctx, [1, 0.04, 0.62, 0.03, 0.34, 0.02, 0.2, 0.015, 0.11, 0.01, 0.06, 0.005, 0.03]),
      // Soft saw, rolled off.
      pad: wave(ctx, [1, 0.42, 0.22, 0.12, 0.06, 0.03, 0.015]),
      // Round, brassy low end.
      tuba: wave(ctx, [1, 0.85, 0.6, 0.38, 0.24, 0.15, 0.09, 0.05, 0.03]),
      // Bowed-string saw.
      strings: wave(ctx, Array.from({ length: 18 }, (_, i) => (1 / (i + 1)) * Math.pow(0.93, i))),
    };
    waveCache.set(ctx, w);
  }
  return w;
}

/** What a band needs from its player. */
export interface Kit {
  readonly bank: SampleBank;
  readonly waves: Waves;
  /** Input of the shared room effect. */
  readonly room: AudioNode;
  readonly random: Rand;
}

/** A sounding note: its nodes and lifetime, so it can be counted and cleaned up. */
export interface Voice {
  readonly start: number;
  readonly end: number;
  /** Oscillators and buffer sources it uses. */
  readonly sources: number;
  /** Cuts it short (for a hard stop). */
  stop(at: number): void;
  /** Disconnects its nodes (once it has finished). */
  release(): void;
}

function makeVoice(start: number, end: number, sources: readonly AudioScheduledSourceNode[], nodes: readonly AudioNode[], extra?: () => void): Voice {
  return {
    start,
    end,
    sources: sources.length,
    stop(at: number) {
      if (at >= end) return;
      for (const s of sources) {
        try {
          s.stop(Math.max(at, start));
        } catch {
          /* already stopped */
        }
      }
    },
    release() {
      try {
        extra?.();
      } catch {
        /* already disconnected */
      }
      for (const n of nodes) n.disconnect();
    },
  };
}

/** Perceptual velocity curve. */
const amp = (vel: number): number => Math.pow(Math.max(0, Math.min(1, vel)), 1.5);

/**
 * Attack - linear decay towards `sustain` (a fraction of peak) by the note's
 * end - linear release. Returns when the release has finished.
 */
function shape(p: AudioParam, at: number, end: number, peak: number, attack: number, release: number, sustain = 1): number {
  const a = Math.max(0.004, Math.min(attack, (end - at) * 0.6));
  const off = Math.max(end, at + a + 0.001);
  p.setValueAtTime(0, at);
  p.linearRampToValueAtTime(peak, at + a);
  p.linearRampToValueAtTime(peak * sustain, off);
  p.linearRampToValueAtTime(0, off + release);
  return off + release + 0.01;
}

function panner(ctx: BaseAudioContext, pan: number): AudioNode {
  if (typeof ctx.createStereoPanner !== "function") return ctx.createGain();
  const p = ctx.createStereoPanner();
  p.pan.value = pan;
  return p;
}

interface Strip {
  readonly input: GainNode;
  readonly filter: BiquadFilterNode | null;
  readonly nodes: readonly AudioNode[];
}

export class Band {
  private readonly ctx: BaseAudioContext;
  private readonly out: AudioNode;
  private readonly kit: Kit;
  private readonly strips = new Map<Channel, Strip>();
  private vibrato: { osc: OscillatorNode; depth: GainNode } | null = null;

  constructor(ctx: BaseAudioContext, out: AudioNode, kit: Kit) {
    this.ctx = ctx;
    this.out = out;
    this.kit = kit;
  }

  /** Plays one event from `at` to `end` (seconds); `beat` is the beat length in seconds. */
  play(ev: NoteEvent, at: number, end: number, beat: number): Voice | null {
    const bank = this.kit.bank;
    end = Math.max(end, at + 0.02);
    switch (ev.inst) {
      case "lead":
        return this.reed(ev, at, end);
      case "tuba":
        return this.tuba(ev, at, end);
      case "pad":
        return this.pad(ev, at, end);
      case "brass":
        return this.brass(ev, at, end);
      case "strings":
        return this.strings(ev, at, end, beat);
      case "marimba":
        return this.mallet(bank.marimba, ev, at, end, 0.14);
      case "kalimba":
        return this.mallet(bank.kalimba, ev, at, end, 0.32);
      case "glock":
        return this.mallet(bank.glock, ev, at, end, 0.55);
      case "xylo":
        return this.mallet(bank.xylo, ev, at, end, 0.05);
      case "bass":
        return this.mallet(bank.bass, ev, at, end, 0.07);
      default:
        return this.hit(bank[ev.inst], ev, at);
    }
  }

  /** Brightness of the reed (darker = more bassoon-like), changed smoothly at `at`. */
  setLeadTone(hz: number, at: number): void {
    const strip = this.strips.get("reed");
    strip?.filter?.frequency.setTargetAtTime(hz, at, 0.12);
  }

  /** Stops the vibrato and disconnects every channel. */
  dispose(): void {
    if (this.vibrato) {
      try {
        this.vibrato.osc.stop();
      } catch {
        /* not started */
      }
      this.vibrato.osc.disconnect();
      this.vibrato.depth.disconnect();
      this.vibrato = null;
    }
    for (const strip of this.strips.values()) for (const n of strip.nodes) n.disconnect();
    this.strips.clear();
  }

  private strip(ch: Channel): Strip {
    let strip = this.strips.get(ch);
    if (strip) return strip;
    const ctx = this.ctx;
    const spec = CHANNELS[ch];
    const input = ctx.createGain();
    const nodes: AudioNode[] = [input];
    let tail: AudioNode = input;
    let filter: BiquadFilterNode | null = null;
    if (spec.lowpass) {
      filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.value = Math.min(spec.lowpass, ctx.sampleRate * 0.45);
      filter.Q.value = 0;
      tail.connect(filter);
      tail = filter;
      nodes.push(filter);
    }
    const pan = panner(ctx, spec.pan);
    tail.connect(pan).connect(this.out);
    nodes.push(pan);
    if (spec.send > 0) {
      const send = ctx.createGain();
      send.gain.value = spec.send;
      tail.connect(send).connect(this.kit.room);
      nodes.push(send);
    }
    strip = { input, filter, nodes };
    this.strips.set(ch, strip);
    return strip;
  }

  private vibratoDepth(): GainNode {
    if (!this.vibrato) {
      const osc = this.ctx.createOscillator();
      osc.frequency.value = 5.3;
      const depth = this.ctx.createGain();
      depth.gain.value = 9; // cents
      osc.connect(depth);
      osc.start(this.ctx.currentTime);
      this.vibrato = { osc, depth };
    }
    return this.vibrato.depth;
  }

  private reed(ev: NoteEvent, at: number, end: number): Voice {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    osc.setPeriodicWave(this.kit.waves.reed);
    osc.frequency.setValueAtTime(mtof(ev.notes[0]!), at);
    // A breathy scoop up into the note.
    osc.detune.setValueAtTime(-16, at);
    osc.detune.linearRampToValueAtTime(0, at + 0.05);
    if (ev.bend) {
      const from = Math.max(at + 0.06, at + (end - at) * 0.4);
      osc.detune.setValueAtTime(0, from);
      osc.detune.linearRampToValueAtTime(ev.bend, end + 0.08);
    }
    const vib = this.vibratoDepth();
    vib.connect(osc.detune);
    const g = ctx.createGain();
    const stop = shape(g.gain, at, end, amp(ev.vel) * INSTRUMENTS.lead.gain, 0.028, 0.07, 0.8);
    osc.connect(g).connect(this.strip("reed").input);
    osc.start(at);
    osc.stop(stop);
    return makeVoice(at, stop, [osc], [osc, g], () => vib.disconnect(osc.detune));
  }

  private tuba(ev: NoteEvent, at: number, end: number): Voice {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    osc.setPeriodicWave(this.kit.waves.tuba);
    osc.frequency.setValueAtTime(mtof(ev.notes[0]!), at);
    if (ev.bend) {
      const from = Math.max(at + 0.06, at + (end - at) * 0.35);
      osc.detune.setValueAtTime(0, from);
      osc.detune.linearRampToValueAtTime(ev.bend, end + 0.1);
    }
    // The "wah" of a tuba blowing into a mute.
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.Q.value = 4;
    lp.frequency.setValueAtTime(220, at);
    lp.frequency.exponentialRampToValueAtTime(950, at + 0.08);
    lp.frequency.exponentialRampToValueAtTime(320, Math.max(at + 0.12, end));
    const g = ctx.createGain();
    const stop = shape(g.gain, at, end, amp(ev.vel) * INSTRUMENTS.tuba.gain, 0.035, 0.1, 0.75);
    osc.connect(lp).connect(g).connect(this.strip("bass").input);
    osc.start(at);
    osc.stop(stop);
    return makeVoice(at, stop, [osc], [osc, lp, g]);
  }

  private chordOscs(ev: NoteEvent, at: number, stop: number, dest: AudioNode, wave: PeriodicWave | null, spread: number): OscillatorNode[] {
    return ev.notes.map((m, i) => {
      const osc = this.ctx.createOscillator();
      if (wave) osc.setPeriodicWave(wave);
      else osc.type = "sawtooth";
      osc.frequency.setValueAtTime(mtof(m), at);
      osc.detune.setValueAtTime((i - (ev.notes.length - 1) / 2) * spread + (this.kit.random() - 0.5) * spread, at);
      osc.connect(dest);
      osc.start(at);
      osc.stop(stop);
      return osc;
    });
  }

  private pad(ev: NoteEvent, at: number, end: number): Voice {
    const g = this.ctx.createGain();
    const stop = shape(g.gain, at, end, amp(ev.vel) * INSTRUMENTS.pad.gain, Math.min(0.3, (end - at) * 0.4), 0.45, 0.85);
    const oscs = this.chordOscs(ev, at, stop, g, this.kit.waves.pad, 6);
    g.connect(this.strip("pad").input);
    return makeVoice(at, stop, oscs, [...oscs, g]);
  }

  private brass(ev: NoteEvent, at: number, end: number): Voice {
    const ctx = this.ctx;
    const long = end - at > 0.6;
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.Q.value = 2;
    const open = 1300 + 1500 * ev.vel;
    lp.frequency.setValueAtTime(380, at);
    lp.frequency.exponentialRampToValueAtTime(open, at + (long ? 0.22 : 0.045));
    lp.frequency.exponentialRampToValueAtTime(long ? open * 0.6 : 700, Math.max(at + (long ? 0.3 : 0.12), end));
    const g = ctx.createGain();
    const stop = shape(g.gain, at, end, amp(ev.vel) * INSTRUMENTS.brass.gain, long ? 0.14 : 0.018, 0.08, long ? 0.85 : 0.6);
    const oscs = this.chordOscs(ev, at, stop, lp, null, 7);
    lp.connect(g).connect(this.strip("brass").input);
    return makeVoice(at, stop, oscs, [...oscs, lp, g]);
  }

  /** Tremolo strings: the envelope gain flutters at thirty-second notes. */
  private strings(ev: NoteEvent, at: number, end: number, beat: number): Voice {
    const g = this.ctx.createGain();
    const peak = amp(ev.vel) * INSTRUMENTS.strings.gain;
    const stepT = Math.max(0.045, beat / 8);
    g.gain.setValueAtTime(0, at);
    let t = at;
    for (let k = 1; t + stepT <= end; k++) {
      t += stepT;
      const e = peak * Math.min(1, (t - at) / 0.15);
      g.gain.linearRampToValueAtTime(k % 2 ? e * 0.35 : e, t);
    }
    g.gain.linearRampToValueAtTime(0, t + 0.12);
    const stop = t + 0.13;
    const oscs = this.chordOscs(ev, at, stop, g, this.kit.waves.strings, 9);
    g.connect(this.strip("strings").input);
    return makeVoice(at, stop, oscs, [...oscs, g]);
  }

  /** A baked tone replayed at pitch; damped `release` seconds after the note ends (or rings out). */
  private mallet(set: SampleSet, ev: NoteEvent, at: number, end: number, release: number): Voice {
    const ctx = this.ctx;
    const { ch, gain } = INSTRUMENTS[ev.inst];
    const input = this.strip(ch).input;
    const sources: AudioBufferSourceNode[] = [];
    const nodes: AudioNode[] = [];
    let last = at;
    const peak = (amp(ev.vel) * gain) / Math.sqrt(ev.notes.length);
    for (const m of ev.notes) {
      const { buffer, rate } = pickSample(set, m);
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.playbackRate.value = rate;
      const g = ctx.createGain();
      g.gain.setValueAtTime(peak, at);
      let stop = at + buffer.duration / rate;
      if (end + release < stop) {
        g.gain.setValueAtTime(peak, end);
        g.gain.linearRampToValueAtTime(0, end + release);
        stop = end + release + 0.01;
      }
      src.connect(g).connect(input);
      src.start(at);
      src.stop(stop);
      sources.push(src);
      nodes.push(src, g);
      last = Math.max(last, stop);
    }
    return makeVoice(at, last, sources, nodes);
  }

  /** A drum hit: the baked sound at its natural length. */
  private hit(buffer: AudioBuffer, ev: NoteEvent, at: number): Voice {
    const ctx = this.ctx;
    const { ch, gain } = INSTRUMENTS[ev.inst];
    const rate = ev.rate ?? 1;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = rate;
    const g = ctx.createGain();
    g.gain.setValueAtTime(amp(ev.vel) * gain, at);
    src.connect(g).connect(this.strip(ch).input);
    const stop = at + buffer.duration / rate;
    src.start(at);
    src.stop(stop);
    return makeVoice(at, stop, [src], [src, g]);
  }
}
