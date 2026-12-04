/**
 * Synthesized instruments used by the music sequencer (and by a few SFX jingles).
 * Each instrument is a small native-node graph created per note: cheap enough for iPhone.
 */
import { type Bus, adsr, autoRelease, clamp, fm, gainNode, lfo, mtof, noise, reg, toOut, tone, wave } from './synth';

export type NoteFn = (b: Bus, t: number, m: number, dur: number, vel: number, send?: number) => void;
export type ChordFn = (b: Bus, t: number, ms: readonly number[], dur: number, vel: number, send?: number) => void;

// ---------------------------------------------------------------------------------------------
// Plucked / struck

/**
 * Concert harp: round triangle body plus short-lived upper partials for the pluck.
 * Additive with static oscillators (much cheaper than FM for dense arpeggios).
 */
export const harp: NoteFn = (b, t, m, _dur, vel, send = 0) => {
  const f = mtof(m);
  const d = clamp(1.7 - (m - 60) * 0.035, 0.5, 1.8);
  tone(b, t, { type: 'triangle', f, a: 0.004, d, v: 0.2 * vel, send });
  tone(b, t, { f: f * 2, a: 0.003, d: 0.22, v: 0.07 * vel, send });
  if (f < 1500) tone(b, t, { f: f * 3, a: 0.0025, d: 0.07, v: 0.035 * vel });
};

/** Bright pizzicato-like pluck. */
export const pluck: NoteFn = (b, t, m, _dur, vel, send = 0) => {
  fm(b, t, { f: mtof(m), ratio: 2, index: 1.3, idec: 0.05, a: 0.002, d: clamp(1.1 - (m - 48) * 0.02, 0.3, 1.1), v: 0.22 * vel, send });
};

/** Celesta / music-box bell (additive: sine body + bright 4th partial "ping"). */
export const celesta: NoteFn = (b, t, m, _dur, vel, send = 0) => {
  const f = mtof(m);
  tone(b, t, { f, a: 0.002, d: clamp(1.4 - (m - 72) * 0.025, 0.5, 1.5), v: 0.12 * vel, send });
  if (f < 2400) tone(b, t, { f: f * 4, a: 0.0025, d: 0.16, v: 0.05 * vel, send });
};

/** Glockenspiel: slightly inharmonic, glassy. */
export const glock: NoteFn = (b, t, m, _dur, vel, send = 0) => {
  fm(b, t, { f: mtof(m), ratio: 3.5, index: 1.0, idec: 0.15, a: 0.001, d: 1.3, v: 0.09 * vel, send });
};

/** Deep tubular / temple bell for ominous accents. */
export const tubular: NoteFn = (b, t, m, _dur, vel, send = 0) => {
  const f = mtof(m);
  fm(b, t, { f, ratio: 1.4, index: 3.2, idec: 1.6, iend: 0.15, a: 0.002, d: 3.6, v: 0.11 * vel, send });
  tone(b, t, { f: f * 0.5, a: 0.01, d: 3, v: 0.07 * vel, send });
};

// ---------------------------------------------------------------------------------------------
// Winds

function windVoice(b: Bus, t: number, m: number, dur: number, vel: number, send: number, w: 'flute' | 'ocarina', breath: number): void {
  const { ctx } = b;
  const f = mtof(m);
  const osc = reg(ctx.createOscillator());
  osc.setPeriodicWave(wave(ctx, w));
  osc.frequency.value = f;
  osc.detune.setValueAtTime(-22, t);
  osc.detune.linearRampToValueAtTime(0, t + 0.07);
  const g = ctx.createGain();
  const end = adsr(g.gain, t, 0.045, 0.25, 0.82, (w === 'flute' ? 0.17 : 0.19) * vel, dur, 0.16);
  if (dur > 0.3) lfo(ctx, osc.detune, t, end, w === 'flute' ? 5.2 : 4.8, w === 'flute' ? 13 : 9, Math.min(0.35, dur * 0.5));
  osc.connect(g);
  const held = toOut(b, g, send);
  osc.start(t);
  osc.stop(end);
  autoRelease(osc, ...held);
  noise(b, t, { flt: 'bandpass', ff: Math.min(f * 3, 7000), fq: 1.4, a: 0.012, d: 0.09, v: breath * vel, send });
}

export const flute: NoteFn = (b, t, m, dur, vel, send = 0) => windVoice(b, t, m, dur, vel, send, 'flute', 0.06);
export const ocarina: NoteFn = (b, t, m, dur, vel, send = 0) => windVoice(b, t, m, dur, vel, send, 'ocarina', 0.03);

// ---------------------------------------------------------------------------------------------
// Strings / brass (detuned saw stacks)

/** Short, driving string section note (ostinato / spiccato). One saw, static filter: cheap. */
export const strings: NoteFn = (b, t, m, dur, vel, send = 0) => {
  const { ctx } = b;
  const f = mtof(m);
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.Q.value = 0.5;
  lp.frequency.value = Math.min(f * 4.5, 3800);
  const g = ctx.createGain();
  const end = adsr(g.gain, t, 0.006, 0.06, 0.5, 0.1 * vel, dur * 0.85, 0.05);
  const o = reg(ctx.createOscillator());
  o.type = 'sawtooth';
  o.frequency.value = f;
  o.detune.value = ((m * 7) % 11) - 5;
  o.connect(lp);
  o.start(t);
  o.stop(end);
  lp.connect(g);
  autoRelease(o, lp, ...toOut(b, g, send));
};

/** Legato string section (melody doubling / swells). */
export const stringsLong: NoteFn = (b, t, m, dur, vel, send = 0) => {
  const { ctx } = b;
  const f = mtof(m);
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.Q.value = 0.3;
  lp.frequency.value = Math.min(f * 4, 3800);
  const g = ctx.createGain();
  const end = adsr(g.gain, t, 0.16, 0.3, 0.85, 0.055 * vel, dur, 0.32);
  let last: OscillatorNode | null = null;
  for (const dt of [-9, 8]) {
    const o = reg(ctx.createOscillator());
    o.type = 'sawtooth';
    o.frequency.value = f;
    o.detune.value = dt;
    o.connect(lp);
    o.start(t);
    o.stop(end);
    last = o;
  }
  lp.connect(g);
  const held = toOut(b, g, send);
  if (last) autoRelease(last, lp, ...held);
};

/** Synth brass: two saws with an opening filter "blat". */
export const brass: NoteFn = (b, t, m, dur, vel, send = 0) => {
  const { ctx } = b;
  const f = mtof(m);
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.Q.value = 1.5;
  const top = Math.min(f * 7, 7000) * (0.55 + 0.45 * vel);
  lp.frequency.setValueAtTime(f * 1.2, t);
  lp.frequency.linearRampToValueAtTime(top, t + 0.05);
  lp.frequency.exponentialRampToValueAtTime(Math.min(f * 3.6, 3600), t + 0.4);
  const g = ctx.createGain();
  const end = adsr(g.gain, t, 0.028, 0.2, 0.8, 0.075 * vel, dur, 0.12);
  const oscs: OscillatorNode[] = [];
  for (const dt of [-6, 6]) {
    const o = reg(ctx.createOscillator());
    o.type = 'sawtooth';
    o.frequency.value = f;
    o.detune.value = dt;
    o.connect(lp);
    o.start(t);
    o.stop(end);
    oscs.push(o);
  }
  if (dur > 0.5) lfo(ctx, oscs[0].detune, t, end, 5.6, 9, 0.3).connect(oscs[1].detune);
  lp.connect(g);
  autoRelease(oscs[1], lp, ...toOut(b, g, send));
};

// ---------------------------------------------------------------------------------------------
// Bass

/** Round finger bass. */
export const bass: NoteFn = (b, t, m, dur, vel, send = 0) => {
  const { ctx } = b;
  const f = mtof(m);
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.setValueAtTime(f * 6, t);
  lp.frequency.exponentialRampToValueAtTime(f * 2.2, t + 0.25);
  const g = ctx.createGain();
  const end = adsr(g.gain, t, 0.006, 0.25, 0.6, 0.3 * vel, dur * 0.92, 0.07);
  const o1 = reg(ctx.createOscillator());
  o1.type = 'sawtooth';
  o1.frequency.value = f;
  const o2 = reg(ctx.createOscillator());
  o2.frequency.value = f;
  const mix = gainNode(ctx, 0.35);
  o1.connect(mix);
  mix.connect(lp);
  o2.connect(lp);
  lp.connect(g);
  const held = toOut(b, g, send);
  for (const o of [o1, o2]) {
    o.start(t);
    o.stop(end);
  }
  autoRelease(o2, mix, lp, ...held);
};

/** Punchy driving synth bass (battle). */
export const synthBass: NoteFn = (b, t, m, dur, vel, send = 0) => {
  const { ctx } = b;
  const f = mtof(m);
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.Q.value = 4;
  lp.frequency.setValueAtTime(Math.min(f * 14, 2600), t);
  lp.frequency.exponentialRampToValueAtTime(f * 3, t + 0.14);
  const g = ctx.createGain();
  const end = adsr(g.gain, t, 0.004, 0.1, 0.7, 0.2 * vel, dur * 0.9, 0.04);
  const o1 = reg(ctx.createOscillator());
  o1.type = 'sawtooth';
  o1.frequency.value = f;
  const o2 = reg(ctx.createOscillator());
  o2.type = 'triangle';
  o2.frequency.value = f / 2;
  o1.connect(lp);
  o2.connect(lp);
  lp.connect(g);
  const held = toOut(b, g, send);
  for (const o of [o1, o2]) {
    o.start(t);
    o.stop(end);
  }
  autoRelease(o2, lp, ...held);
};

/** Soft pulsing sine/triangle bass (tower / summon). */
export const pulseBass: NoteFn = (b, t, m, dur, vel, send = 0) => {
  tone(b, t, { type: 'triangle', f: mtof(m), a: 0.012, h: dur * 0.35, d: dur * 0.6 + 0.05, v: 0.24 * vel, flt: 'lowpass', ff: mtof(m) * 4, fto: mtof(m) * 1.5, send });
};

// ---------------------------------------------------------------------------------------------
// Pads / choir (chord instruments: one filter + one envelope shared by the whole chord)

/** Warm pad: saw + triangle per note through a soft lowpass. */
export const pad: ChordFn = (b, t, ms, dur, vel, send = 0) => {
  const { ctx } = b;
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.Q.value = 0.3;
  lp.frequency.setValueAtTime(600, t);
  lp.frequency.exponentialRampToValueAtTime(1500, t + Math.min(1.2, dur * 0.6 + 0.05));
  const g = ctx.createGain();
  const end = adsr(g.gain, t, Math.min(0.6, dur * 0.4), 1, 0.9, 0.045 * vel, dur, 0.9);
  let last: OscillatorNode | null = null;
  for (const m of ms) {
    const f = mtof(m);
    const o1 = reg(ctx.createOscillator());
    o1.type = 'sawtooth';
    o1.frequency.value = f;
    o1.detune.value = -6;
    const o2 = reg(ctx.createOscillator());
    o2.type = 'triangle';
    o2.frequency.value = f;
    o2.detune.value = 7;
    for (const o of [o1, o2]) {
      o.connect(lp);
      o.start(t);
      o.stop(end);
    }
    last = o2;
  }
  lp.connect(g);
  const held = toOut(b, g, send);
  if (last) autoRelease(last, lp, ...held);
};

/** Choir "aah": detuned saws (natural chorus) through three vowel formants. */
export const choir: ChordFn = (b, t, ms, dur, vel, send = 0) => {
  const { ctx } = b;
  const sum = gainNode(ctx, 1);
  const g = ctx.createGain();
  const end = adsr(g.gain, t, Math.min(0.5, dur * 0.4), 0.5, 0.9, 0.55 * vel, dur, 0.9);
  const formants: Array<[number, number, number]> = [
    [700, 4.5, 1],
    [1150, 6, 0.5],
    [2700, 8, 0.2],
  ];
  const chain: AudioNode[] = [sum];
  for (const [ff, q, lv] of formants) {
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = ff;
    bp.Q.value = q;
    const lg = gainNode(ctx, lv);
    sum.connect(bp);
    bp.connect(lg);
    lg.connect(g);
    chain.push(bp, lg);
  }
  let last: OscillatorNode | null = null;
  for (const m of ms) {
    const f = mtof(m);
    for (const dt of [-11, 10]) {
      const o = reg(ctx.createOscillator());
      o.type = 'sawtooth';
      o.frequency.value = f;
      o.detune.value = dt;
      o.connect(sum);
      o.start(t);
      o.stop(end);
      last = o;
    }
  }
  const held = toOut(b, g, send);
  if (last) autoRelease(last, ...chain, ...held);
};

/** String-section chord pad. */
export const strPad: ChordFn = (b, t, ms, dur, vel, send = 0) => {
  for (const m of ms) stringsLong(b, t, m, dur, vel * 0.7, send);
};

/** Brass chord stab. */
export const brassChord: ChordFn = (b, t, ms, dur, vel, send = 0) => {
  for (const m of ms) brass(b, t, m, dur, vel * 0.7, send);
};

export const choirNote: NoteFn = (b, t, m, dur, vel, send = 0) => choir(b, t, [m], dur, vel * 1.4, send);

// ---------------------------------------------------------------------------------------------
// Percussion (midi pitch ignored unless noted)

export const kick: NoteFn = (b, t, _m, _d, vel) => {
  tone(b, t, { f: 150, to: 48, glide: 0.09, a: 0.002, d: 0.3, v: 0.5 * vel });
  noise(b, t, { flt: 'highpass', ff: 2500, a: 0.001, d: 0.012, v: 0.05 * vel });
};

export const softKick: NoteFn = (b, t, _m, _d, vel) => {
  tone(b, t, { f: 110, to: 50, glide: 0.08, a: 0.004, d: 0.24, v: 0.38 * vel });
};

export const snare: NoteFn = (b, t, _m, _d, vel, send = 0) => {
  noise(b, t, { flt: 'bandpass', ff: 1900, fq: 0.7, a: 0.001, d: 0.15, v: 0.36 * vel, send });
  tone(b, t, { type: 'triangle', f: 210, to: 165, a: 0.001, d: 0.07, v: 0.22 * vel });
};

export const brush: NoteFn = (b, t, _m, _d, vel, send = 0) => {
  noise(b, t, { flt: 'bandpass', ff: 3200, fq: 0.5, a: 0.01, d: 0.13, v: 0.11 * vel, send });
};

export const shaker: NoteFn = (b, t, _m, _d, vel) => {
  noise(b, t, { flt: 'highpass', ff: 6000, a: 0.008, d: 0.045, v: 0.08 * vel });
};

export const hat: NoteFn = (b, t, _m, _d, vel) => {
  noise(b, t, { flt: 'highpass', ff: 8000, a: 0.001, d: 0.03, v: 0.1 * vel });
};

export const taiko: NoteFn = (b, t, _m, _d, vel, send = 0) => {
  tone(b, t, { f: 98, to: 55, glide: 0.2, a: 0.003, d: 0.7, v: 0.55 * vel, send });
  tone(b, t, { f: 190, to: 120, glide: 0.1, a: 0.002, d: 0.16, v: 0.14 * vel });
  noise(b, t, { flt: 'lowpass', ff: 650, a: 0.001, d: 0.07, v: 0.32 * vel });
};

export const taikoHi: NoteFn = (b, t, _m, _d, vel) => {
  tone(b, t, { f: 330, to: 235, glide: 0.06, a: 0.001, d: 0.12, v: 0.18 * vel });
  noise(b, t, { flt: 'bandpass', ff: 2300, fq: 1.2, a: 0.001, d: 0.03, v: 0.18 * vel });
};

export const taikoLo: NoteFn = (b, t, _m, _d, vel, send = 0) => {
  tone(b, t, { f: 72, to: 38, glide: 0.35, a: 0.004, d: 1.3, v: 0.6 * vel, send });
  noise(b, t, { flt: 'lowpass', ff: 320, a: 0.002, d: 0.12, v: 0.4 * vel });
};

/** Timpani tuned to `m`. */
export const timpani: NoteFn = (b, t, m, _d, vel, send = 0) => {
  const f = mtof(m);
  tone(b, t, { f: f * 1.04, to: f, glide: 0.08, a: 0.004, d: 1.3, v: 0.4 * vel, send });
  tone(b, t, { f: f * 1.5, a: 0.004, d: 0.45, v: 0.11 * vel });
  noise(b, t, { flt: 'lowpass', ff: 420, a: 0.001, d: 0.06, v: 0.22 * vel });
};

export const crash: NoteFn = (b, t, _m, _d, vel, send = 0) => {
  noise(b, t, { flt: 'highpass', ff: 4200, a: 0.002, d: 1.7, v: 0.1 * vel, send });
  noise(b, t, { flt: 'bandpass', ff: 6500, fq: 0.7, a: 0.001, d: 0.35, v: 0.08 * vel });
};

/** Reverse-cymbal swell lasting `dur`. */
export const swell: NoteFn = (b, t, _m, dur, vel, send = 0) => {
  const d = Math.max(0.3, dur);
  noise(b, t, { flt: 'highpass', ff: 1800, fto: 6500, fglide: d, a: d, d: 0.05, v: 0.09 * vel, send });
};

/** Orchestral triangle "ting". */
export const triangle: NoteFn = (b, t, _m, _d, vel, send = 0) => {
  fm(b, t, { f: 4200, ratio: 1.47, index: 0.5, idec: 0.4, a: 0.001, d: 1.4, v: 0.035 * vel, send });
};

/** Soft wooden clock tick. */
export const tick: NoteFn = (b, t, _m, _d, vel) => {
  tone(b, t, { f: 1250, to: 820, glide: 0.02, a: 0.001, d: 0.035, v: 0.07 * vel });
  noise(b, t, { flt: 'bandpass', ff: 2600, fq: 3, a: 0.001, d: 0.02, v: 0.05 * vel });
};

export const NOTE_INST = {
  harp,
  pluck,
  celesta,
  glock,
  tubular,
  flute,
  ocarina,
  strings,
  stringsLong,
  brass,
  choirNote,
  bass,
  synthBass,
  pulseBass,
  kick,
  softKick,
  snare,
  brush,
  shaker,
  hat,
  taiko,
  taikoHi,
  taikoLo,
  timpani,
  crash,
  swell,
  triangle,
  tick,
} satisfies Record<string, NoteFn>;

export const CHORD_INST = { pad, choir, strPad, brassChord } satisfies Record<string, ChordFn>;

export type NoteInst = keyof typeof NOTE_INST;
export type ChordInst = keyof typeof CHORD_INST;
export type InstName = NoteInst | ChordInst;
