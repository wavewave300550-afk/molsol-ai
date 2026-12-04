/**
 * Synthesized instruments for the music sequencer (and for SFX jingles).
 *
 *  - plucked / struck instruments and drums play procedurally generated samples (samples.ts):
 *    Karplus-Strong harp & pizzicato, additive celesta / glockenspiel / music box / bells,
 *    modal taiko / toms / timpani, inharmonic cymbals. 2 nodes per note.
 *  - sustained instruments are live oscillator voices: breathy flute, oboe, brass with filter
 *    "blat", horn, detuned string sections, supersaw pads and a formant choir.
 *
 * Music parts give voices a shared vibrato LFO and (for pads / choir) a shared part effect
 * (pad filter with slow LFO, vowel formant bank), so per-note cost stays small. When an
 * instrument is used outside a song (SFX), it builds the effect locally instead.
 */
import { type DrumName, type PitchedName, drum, pitched, pitchedKey } from './samples';
import { type Bus, adsr, autoRelease, clamp, gainNode, mtof, noise, reg, rnd, sample, toOut, vibrato, wave } from './synth';

export type NoteFn = (b: Bus, t: number, m: number, dur: number, vel: number, send?: number) => void;
export type ChordFn = (b: Bus, t: number, ms: readonly number[], dur: number, vel: number, send?: number) => void;

/** perceptual velocity curve */
const amp = (vel: number): number => Math.pow(clamp(vel, 0, 1.2), 1.4);

// ---------------------------------------------------------------------------------------------
// Sampled plucked / struck

function struck(inst: PitchedName, level: number, maxLen: number, send0 = 0): NoteFn {
  return (b, t, m, _dur, vel, send = send0) => {
    const s = pitched(b.ctx, inst, m);
    if (!s) return;
    sample(b, t, s.buf, { v: level * amp(vel), rate: s.rate, send, dur: maxLen, fade: Math.min(0.4, maxLen * 0.3) });
  };
}

export const harp = struck('harp', 0.54, 2.6);
export const pizz = struck('pizz', 0.536, 1.1);
export const celesta = struck('celesta', 0.345, 2.0);
export const glock = struck('glock', 0.297, 2.0);
export const musicbox = struck('musicbox', 0.235, 1.6);
export const bellInst = struck('bell', 0.35, 4.2);
export const crystal = struck('crystal', 0.41, 1.3);
/** Timpani tuned to `m`. */
export const timpani = struck('timpani', 0.405, 2.6);

/** Timpani roll lasting `dur` with a crescendo into the end. */
export const timpRoll: NoteFn = (b, t, m, dur, vel) => {
  const s = pitched(b.ctx, 'timpani', m);
  if (!s) return;
  const d = Math.max(0.3, dur);
  const n = Math.max(3, Math.round(d * 13));
  for (let i = 0; i < n; i++) {
    const k = i / (n - 1);
    sample(b, t + k * d * 0.96 + rnd(-0.006, 0.006), s.buf, {
      v: 0.47 * amp(vel) * (0.25 + 0.75 * k * k) * (i % 2 ? 0.85 : 1),
      rate: s.rate * rnd(0.995, 1.005),
      dur: i === n - 1 ? 2.4 : 0.35,
      fade: 0.12,
    });
  }
};

// ---------------------------------------------------------------------------------------------
// Winds

function windVoice(b: Bus, t: number, m: number, dur: number, vel: number, send: number, w: 'flute' | 'ocarina', breath: number): void {
  const { ctx } = b;
  const f = mtof(m);
  const osc = reg(ctx.createOscillator());
  osc.setPeriodicWave(wave(ctx, w));
  osc.frequency.value = f;
  osc.detune.setValueAtTime(-18, t);
  osc.detune.linearRampToValueAtTime(0, t + 0.06);
  const g = ctx.createGain();
  const a = 0.035 + (1 - clamp(vel, 0, 1)) * 0.05;
  const end = adsr(g.gain, t, a, 0.3, 0.84, (w === 'flute' ? 0.13 : 0.135) * amp(vel), dur, 0.16);
  if (dur > 0.3) vibrato(b, [osc.detune], t, end, w === 'flute' ? 14 : 9, Math.min(0.45, dur * 0.5), 5.2, osc);
  osc.connect(g);
  const held = toOut(b, g, send);
  osc.start(t);
  osc.stop(end);
  autoRelease(osc, ...held);
  // breath: chiff at the attack + a little air under the tone
  noise(b, t, {
    flt: 'bandpass',
    ff: Math.min(f * 2.2, 7000),
    fq: 1.1,
    a: 0.014,
    h: Math.max(0, dur - 0.05),
    d: 0.12,
    v: breath * amp(vel),
    send,
  });
}

export const flute: NoteFn = (b, t, m, dur, vel, send = 0) => windVoice(b, t, m, dur, vel, send, 'flute', 0.02);
export const ocarina: NoteFn = (b, t, m, dur, vel, send = 0) => windVoice(b, t, m, dur, vel, send, 'ocarina', 0.01);

/** Oboe: nasal reed spectrum, quick vibrato. */
export const oboe: NoteFn = (b, t, m, dur, vel, send = 0) => {
  const { ctx } = b;
  const f = mtof(m);
  const osc = reg(ctx.createOscillator());
  osc.setPeriodicWave(wave(ctx, 'reed'));
  osc.frequency.value = f;
  osc.detune.setValueAtTime(-12, t);
  osc.detune.linearRampToValueAtTime(0, t + 0.05);
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = Math.min(f * 6, 5200);
  lp.Q.value = 0.6;
  const g = ctx.createGain();
  const end = adsr(g.gain, t, 0.03, 0.2, 0.86, 0.155 * amp(vel), dur, 0.12);
  if (dur > 0.3) vibrato(b, [osc.detune], t, end, 11, Math.min(0.35, dur * 0.45), 5.8, osc);
  osc.connect(lp);
  lp.connect(g);
  const held = toOut(b, g, send);
  osc.start(t);
  osc.stop(end);
  autoRelease(osc, lp, ...held);
};

// ---------------------------------------------------------------------------------------------
// Strings (detuned saw sections)

/** Legato string section (melody / counter-lines). Three detuned saws, soft attack, vibrato. */
export const strings: NoteFn = (b, t, m, dur, vel, send = 0) => {
  const { ctx } = b;
  const f = mtof(m);
  const v = clamp(vel, 0, 1);
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.Q.value = 0.5;
  const top = Math.min(f * (3.2 + 3 * v), 6500);
  lp.frequency.setValueAtTime(top * 0.6, t);
  lp.frequency.linearRampToValueAtTime(top, t + 0.2);
  const g = ctx.createGain();
  const a = 0.07 + (1 - v) * 0.18;
  const end = adsr(g.gain, t, a, 0.4, 0.9, 0.093 * amp(vel), dur, 0.32);
  const oscs: OscillatorNode[] = [];
  for (const dt of [-11, 1, 12]) {
    const o = reg(ctx.createOscillator());
    o.type = 'sawtooth';
    o.frequency.value = f;
    o.detune.value = dt + rnd(-3, 3);
    o.connect(lp);
    o.start(t);
    o.stop(end);
    oscs.push(o);
  }
  if (dur > 0.35) vibrato(b, oscs.map((o) => o.detune), t, end, 9, Math.min(0.4, dur * 0.5), 5.6, oscs[0]);
  lp.connect(g);
  autoRelease(oscs[0], lp, ...toOut(b, g, send));
};

/** Short, driving string-section note (spiccato ostinato). */
export const stacc: NoteFn = (b, t, m, dur, vel, send = 0) => {
  const { ctx } = b;
  const f = mtof(m);
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.Q.value = 0.9;
  lp.frequency.setValueAtTime(Math.min(f * (5 + 4 * vel), 7000), t);
  lp.frequency.exponentialRampToValueAtTime(Math.min(f * 2.4, 3000), t + 0.09);
  const g = ctx.createGain();
  const end = adsr(g.gain, t, 0.004, 0.07, 0.38, 0.21 * amp(vel), Math.max(0.05, dur * 0.7), 0.05);
  const o1 = reg(ctx.createOscillator());
  o1.type = 'sawtooth';
  o1.frequency.value = f;
  o1.detune.value = -7 + rnd(-2, 2);
  const o2 = reg(ctx.createOscillator());
  o2.type = 'sawtooth';
  o2.frequency.value = f;
  o2.detune.value = 7 + rnd(-2, 2);
  for (const o of [o1, o2]) {
    o.connect(lp);
    o.start(t);
    o.stop(end);
  }
  lp.connect(g);
  autoRelease(o1, lp, ...toOut(b, g, send));
};

// ---------------------------------------------------------------------------------------------
// Brass

function brassVoice(b: Bus, t: number, m: number, dur: number, vel: number, send: number, kind: 'trumpet' | 'horn' | 'low'): void {
  const { ctx } = b;
  const f = mtof(m);
  const v = clamp(vel, 0, 1);
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.Q.value = kind === 'horn' ? 0.6 : 1.3;
  const bright = kind === 'trumpet' ? 2.6 + 5 * v : kind === 'horn' ? 1.6 + 2 * v : 2 + 3.5 * v;
  const settle = kind === 'trumpet' ? 2.2 + 2.2 * v : kind === 'horn' ? 1.4 + 1.1 * v : 1.8 + 1.6 * v;
  const att = kind === 'horn' ? 0.075 : 0.045;
  lp.frequency.setValueAtTime(f * 1.1, t);
  lp.frequency.linearRampToValueAtTime(Math.min(f * bright, 8000), t + att);
  lp.frequency.setTargetAtTime(Math.min(f * settle, 6000), t + att, 0.12);
  const g = ctx.createGain();
  const lvl = kind === 'trumpet' ? 0.125 : kind === 'horn' ? 0.139 : 0.18;
  const end = adsr(g.gain, t, kind === 'horn' ? 0.06 : 0.028, 0.22, 0.8, lvl * amp(vel), dur, kind === 'horn' ? 0.2 : 0.13);
  const oscs: OscillatorNode[] = [];
  const types: OscillatorType[] = kind === 'horn' ? ['sawtooth', 'triangle'] : ['sawtooth', 'sawtooth'];
  types.forEach((ty, i) => {
    const o = reg(ctx.createOscillator());
    o.type = ty;
    o.frequency.value = f;
    const base = (i ? 5 : -5) + rnd(-2, 2);
    o.detune.setValueAtTime(base - 28, t);
    o.detune.linearRampToValueAtTime(base, t + 0.055);
    o.connect(lp);
    o.start(t);
    o.stop(end);
    oscs.push(o);
  });
  if (dur > 0.45) vibrato(b, oscs.map((o) => o.detune), t, end, kind === 'trumpet' ? 11 : 6, Math.min(0.4, dur * 0.5), 5.4, oscs[0]);
  lp.connect(g);
  autoRelease(oscs[0], lp, ...toOut(b, g, send));
}

export const brass: NoteFn = (b, t, m, dur, vel, send = 0) => brassVoice(b, t, m, dur, vel, send, 'trumpet');
export const horn: NoteFn = (b, t, m, dur, vel, send = 0) => brassVoice(b, t, m, dur, vel, send, 'horn');
export const lowBrass: NoteFn = (b, t, m, dur, vel, send = 0) => brassVoice(b, t, m, dur, vel, send, 'low');

// ---------------------------------------------------------------------------------------------
// Bass

/** Bowed contrabass section: saw + sine body, soft attack. */
export const cbass: NoteFn = (b, t, m, dur, vel, send = 0) => {
  const { ctx } = b;
  const f = mtof(m);
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.Q.value = 0.6;
  lp.frequency.value = Math.min(f * (3 + 2 * vel), 900);
  const g = ctx.createGain();
  const end = adsr(g.gain, t, 0.03, 0.3, 0.8, 0.184 * amp(vel), dur * 0.95, 0.16);
  const o1 = reg(ctx.createOscillator());
  o1.type = 'sawtooth';
  o1.frequency.value = f;
  const o2 = reg(ctx.createOscillator());
  o2.frequency.value = f;
  const mix = gainNode(ctx, 0.55);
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
  lp.Q.value = 3;
  lp.frequency.setValueAtTime(Math.min(f * 12, 2400), t);
  lp.frequency.exponentialRampToValueAtTime(f * 2.6, t + 0.14);
  const g = ctx.createGain();
  const end = adsr(g.gain, t, 0.004, 0.1, 0.7, 0.3 * amp(vel), dur * 0.9, 0.04);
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

/** Soft pulsing triangle bass (tower / summon). */
export const pulseBass: NoteFn = (b, t, m, dur, vel, send = 0) => {
  const { ctx } = b;
  const f = mtof(m);
  const o = reg(ctx.createOscillator());
  o.type = 'triangle';
  o.frequency.value = f;
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.setValueAtTime(f * 4, t);
  lp.frequency.exponentialRampToValueAtTime(f * 1.6, t + Math.max(0.1, dur));
  const g = ctx.createGain();
  const end = adsr(g.gain, t, 0.012, dur * 0.5, 0.5, 0.42 * amp(vel), dur * 0.9, 0.08);
  o.connect(lp);
  lp.connect(g);
  const held = toOut(b, g, send);
  o.start(t);
  o.stop(end);
  autoRelease(o, lp, ...held);
};

// ---------------------------------------------------------------------------------------------
// Pads / choir (chord instruments: one envelope shared by the whole chord)

/**
 * Local stand-in for the part effect when an instrument is used outside a song (SFX): the chord
 * feeds the effect, and the effect output carries the dry signal and the reverb send.
 */
function localFx(b: Bus, kind: 'pad' | 'choir', t: number, end: number, send: number): { bus: Bus; nodes: AudioNode[] } {
  if (b.shared) return { bus: b, nodes: [] };
  const fx = PART_FX[kind](b.ctx);
  const held = toOut(b, fx.output, send);
  for (const o of fx.oscs) {
    reg(o);
    o.start(t);
    o.stop(end + 0.05);
  }
  return { bus: { ctx: b.ctx, out: fx.input, verb: null, room: null, lfo: b.lfo }, nodes: [...fx.nodes, ...held, ...fx.oscs] };
}

/** Lush supersaw pad: three detuned saws per note, filtered by the part's slow-LFO lowpass. */
export const pad: ChordFn = (b, t, ms, dur, vel, send = 0) => {
  const { ctx } = b;
  const g = ctx.createGain();
  const end = adsr(g.gain, t, Math.min(0.9, dur * 0.4), 1, 0.9, (0.053 / Math.sqrt(Math.max(1, ms.length / 3))) * amp(vel), dur, 1.0);
  const fx = localFx(b, 'pad', t, end, send);
  let last: OscillatorNode | null = null;
  for (const m of ms) {
    const f = mtof(m);
    for (const dt of [-13, 0, 12]) {
      const o = reg(ctx.createOscillator());
      o.type = 'sawtooth';
      o.frequency.value = f;
      o.detune.value = dt + rnd(-3, 3);
      o.connect(g);
      o.start(t);
      o.stop(end);
      last = o;
    }
  }
  const held = toOut(fx.bus, g, b.shared ? send : 0);
  if (last) autoRelease(last, ...held, ...fx.nodes);
};

/** Warm, rounder pad (saw + triangle per note). */
export const warmPad: ChordFn = (b, t, ms, dur, vel, send = 0) => {
  const { ctx } = b;
  const g = ctx.createGain();
  const end = adsr(g.gain, t, Math.min(0.7, dur * 0.4), 1, 0.9, (0.058 / Math.sqrt(Math.max(1, ms.length / 3))) * amp(vel), dur, 0.9);
  const fx = localFx(b, 'pad', t, end, send);
  let last: OscillatorNode | null = null;
  for (const m of ms) {
    const f = mtof(m);
    const types: OscillatorType[] = ['sawtooth', 'triangle'];
    types.forEach((ty, i) => {
      const o = reg(ctx.createOscillator());
      o.type = ty;
      o.frequency.value = f;
      o.detune.value = (i ? 7 : -7) + rnd(-2, 2);
      o.connect(g);
      o.start(t);
      o.stop(end);
      last = o;
    });
  }
  const held = toOut(fx.bus, g, b.shared ? send : 0);
  if (last) autoRelease(last, ...held, ...fx.nodes);
};

/** String-ensemble chord pad: two saws per note, one lowpass for the chord. */
export const strPad: ChordFn = (b, t, ms, dur, vel, send = 0) => {
  const { ctx } = b;
  const v = clamp(vel, 0, 1);
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.Q.value = 0.4;
  lp.frequency.setValueAtTime(1100 + 900 * v, t);
  lp.frequency.linearRampToValueAtTime(1700 + 1800 * v, t + Math.min(1.2, dur * 0.5 + 0.1));
  const g = ctx.createGain();
  const end = adsr(g.gain, t, Math.min(0.6, 0.15 + dur * 0.2), 0.8, 0.92, (0.066 / Math.sqrt(Math.max(1, ms.length / 3))) * amp(vel), dur, 0.6);
  const oscs: OscillatorNode[] = [];
  for (const m of ms) {
    const f = mtof(m);
    for (const dt of [-9, 9]) {
      const o = reg(ctx.createOscillator());
      o.type = 'sawtooth';
      o.frequency.value = f;
      o.detune.value = dt + rnd(-3, 3);
      o.connect(lp);
      o.start(t);
      o.stop(end);
      oscs.push(o);
    }
  }
  if (oscs.length && dur > 0.6) vibrato(b, oscs.map((o) => o.detune), t, end, 5, 0.5, 5.2, oscs[0]);
  lp.connect(g);
  const held = toOut(b, g, send);
  if (oscs.length) autoRelease(oscs[oscs.length - 1], lp, ...held);
};

/** Choir "aah": soft vocal-source oscillators (natural chorus) through the vowel formant bank. */
function choirVoice(b: Bus, t: number, ms: readonly number[], dur: number, vel: number, send: number, level: number): void {
  const { ctx } = b;
  const g = ctx.createGain();
  const end = adsr(g.gain, t, Math.min(0.7, 0.2 + dur * 0.3), 0.6, 0.9, (level / Math.sqrt(Math.max(1, ms.length / 3))) * amp(vel), dur, 0.9);
  const fx = localFx(b, 'choir', t, end, send);
  const oscs: OscillatorNode[] = [];
  for (const m of ms) {
    const f = mtof(m);
    for (const dt of [-9, 8]) {
      const o = reg(ctx.createOscillator());
      o.setPeriodicWave(wave(ctx, 'vox'));
      o.frequency.value = f;
      o.detune.value = dt + rnd(-3, 3);
      o.connect(g);
      o.start(t);
      o.stop(end);
      oscs.push(o);
    }
  }
  if (oscs.length) vibrato(fx.bus, oscs.map((o) => o.detune), t, end, 8, 0.45, 4.8, oscs[0]);
  const held = toOut(fx.bus, g, b.shared ? send : 0);
  if (oscs.length) autoRelease(oscs[oscs.length - 1], ...held, ...fx.nodes);
}

export const choir: ChordFn = (b, t, ms, dur, vel, send = 0) => choirVoice(b, t, ms, dur, vel, send, 0.088);
/** Solo choir line (melody doubling), a little more present than the chordal choir. */
export const choirNote: NoteFn = (b, t, m, dur, vel, send = 0) => choirVoice(b, t, [m], dur, vel, send, 0.152);

/** Brass chord stab / swell. */
export const brassChord: ChordFn = (b, t, ms, dur, vel, send = 0) => {
  const k = 0.9 / Math.sqrt(Math.max(1, ms.length / 2));
  for (const m of ms) brass(b, t, m, dur, vel * k, send);
};
export const hornChord: ChordFn = (b, t, ms, dur, vel, send = 0) => {
  const k = 0.69 / Math.sqrt(Math.max(1, ms.length / 2));
  for (const m of ms) horn(b, t, m, dur, vel * k, send);
};
export const lowBrassChord: ChordFn = (b, t, ms, dur, vel, send = 0) => {
  const k = 0.65 / Math.sqrt(Math.max(1, ms.length / 2));
  for (const m of ms) lowBrass(b, t, m, dur, vel * k, send);
};

// ---------------------------------------------------------------------------------------------
// Percussion (sampled; midi pitch ignored unless noted)

function hit(name: DrumName, level: number, jitter = 0.02, maxLen?: number): NoteFn {
  return (b, t, _m, _d, vel, send = 0) => {
    sample(b, t, drum(b.ctx, name), { v: level * amp(vel), rate: rnd(1 - jitter, 1 + jitter), send, dur: maxLen });
  };
}

export const taiko = hit('taiko', 0.524, 0.03);
export const taikoHi = hit('taikoHi', 0.66, 0.04);
export const taikoLo: NoteFn = (b, t, _m, _d, vel, send = 0) => {
  sample(b, t, drum(b.ctx, 'taiko'), { v: 0.543 * amp(vel), rate: rnd(0.7, 0.74), send });
};
export const kick = hit('kick', 0.608, 0.015);
export const snare = hit('snare', 0.593, 0.03);
export const tomHi = hit('tomHi', 0.432, 0.02);
export const tomMid = hit('tomMid', 0.461, 0.02);
export const tomLo = hit('tomLo', 0.487, 0.02);
export const hat = hit('hat', 0.33, 0.04);
export const openHat = hit('openHat', 0.18, 0.03);
export const shaker = hit('shaker', 0.237, 0.08);
export const tamb = hit('tamb', 0.211, 0.04);
export const tick = hit('wood', 0.335, 0.03);
export const triangle = hit('triangle', 0.065, 0.004);
export const crash = hit('crash', 0.31, 0.03);
export const gong = hit('gong', 0.615, 0.01);
export const boom = hit('boom', 0.436, 0.02);

/** Soft felt kick for gentle tracks (taiko played low and short). */
export const softKick: NoteFn = (b, t, _m, _d, vel) => {
  sample(b, t, drum(b.ctx, 'kick'), { v: 0.432 * amp(vel), rate: rnd(0.9, 0.94), flt: 'lowpass', ff: 900 });
};

/** Frame drum / hand drum (tom sample, damped). */
export const frame: NoteFn = (b, t, _m, _d, vel, send = 0) => {
  sample(b, t, drum(b.ctx, 'tomLo'), { v: 0.4 * amp(vel), rate: rnd(1.25, 1.32), send, dur: 0.35, fade: 0.15, flt: 'lowpass', ff: 2200 });
};

/** Reverse-cymbal swell that peaks exactly at the end of `dur`. */
export const swell: NoteFn = (b, t, _m, dur, vel, send = 0) => {
  const buf = drum(b.ctx, 'revCrash');
  if (!buf) return;
  const d = clamp(dur, 0.3, buf.duration);
  sample(b, t, buf, { v: 0.25 * amp(vel), offset: buf.duration - d, send });
};

/** Snare roll with a crescendo across `dur`. */
export const snareRoll: NoteFn = (b, t, _m, dur, vel, send = 0) => {
  const buf = drum(b.ctx, 'snare');
  if (!buf) return;
  const d = Math.max(0.25, dur);
  const n = Math.max(4, Math.round(d * 16));
  for (let i = 0; i < n; i++) {
    const k = i / (n - 1);
    sample(b, t + k * d * 0.97 + rnd(-0.004, 0.004), buf, { v: 0.39 * amp(vel) * (0.2 + 0.8 * k * k) * (i % 2 ? 0.8 : 1), rate: rnd(0.97, 1.03), send, dur: 0.16 });
  }
};

// ---------------------------------------------------------------------------------------------
// Shared part effects

export interface PartFx {
  input: AudioNode;
  output: AudioNode;
  nodes: AudioNode[];
  /** LFO oscillators (started / stopped by the owner) */
  oscs: OscillatorNode[];
}

export const PART_FX = {
  /** pad: lowpass with a very slow cutoff LFO, plus a gentle low cut */
  pad(ctx: BaseAudioContext): PartFx {
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 110;
    hp.Q.value = 0.6;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1500;
    lp.Q.value = 0.7;
    const o = ctx.createOscillator();
    o.frequency.value = 0.065 * rnd(0.85, 1.15);
    const depth = gainNode(ctx, 650);
    o.connect(depth);
    depth.connect(lp.frequency);
    hp.connect(lp);
    return { input: hp, output: lp, nodes: [hp, lp, depth], oscs: [o] };
  },
  /** choir: parallel vowel formants ("ah" morphing towards "oh"), plus a warm low body path */
  choir(ctx: BaseAudioContext): PartFx {
    const input = gainNode(ctx, 1);
    const output = gainNode(ctx, 1);
    const nodes: AudioNode[] = [input, output];
    const formants: Array<[number, number, number, number]> = [
      // freq, Q, level, morph depth (Hz)
      [680, 5, 1, -150],
      [1100, 7, 0.55, -260],
      [2650, 9, 0.22, 0],
      [3400, 10, 0.1, 0],
    ];
    const o = ctx.createOscillator();
    o.frequency.value = 0.045 * rnd(0.85, 1.15);
    for (const [ff, q, lv, morph] of formants) {
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = ff + morph * 0.5;
      bp.Q.value = q;
      const lg = gainNode(ctx, lv * 2.2);
      input.connect(bp);
      bp.connect(lg);
      lg.connect(output);
      nodes.push(bp, lg);
      if (morph) {
        const d = gainNode(ctx, morph * 0.5);
        o.connect(d);
        d.connect(bp.frequency);
        nodes.push(d);
      }
    }
    const body = ctx.createBiquadFilter();
    body.type = 'lowpass';
    body.frequency.value = 520;
    body.Q.value = 0.5;
    const bg = gainNode(ctx, 0.3);
    input.connect(body);
    body.connect(bg);
    bg.connect(output);
    nodes.push(body, bg);
    return { input, output, nodes, oscs: [o] };
  },
};

// ---------------------------------------------------------------------------------------------
// Registry

export const NOTE_INST = {
  harp,
  pizz,
  celesta,
  glock,
  musicbox,
  bell: bellInst,
  crystal,
  timpani,
  timpRoll,
  flute,
  ocarina,
  oboe,
  strings,
  stacc,
  brass,
  horn,
  lowBrass,
  choirNote,
  cbass,
  synthBass,
  pulseBass,
  kick,
  softKick,
  snare,
  snareRoll,
  tomHi,
  tomMid,
  tomLo,
  frame,
  hat,
  openHat,
  shaker,
  tamb,
  taiko,
  taikoHi,
  taikoLo,
  crash,
  swell,
  triangle,
  tick,
  gong,
  boom,
} satisfies Record<string, NoteFn>;

export const CHORD_INST = { pad, warmPad, choir, strPad, brassChord, hornChord, lowBrassChord } satisfies Record<string, ChordFn>;

export type NoteInst = keyof typeof NOTE_INST;
export type ChordInst = keyof typeof CHORD_INST;
export type InstName = NoteInst | ChordInst;

/** Which instruments get a shared part effect. */
export const INST_FX: Partial<Record<InstName, keyof typeof PART_FX>> = { pad: 'pad', warmPad: 'pad', choir: 'choir', choirNote: 'choir' };

const PITCHED_INST: Partial<Record<InstName, PitchedName>> = {
  harp: 'harp',
  pizz: 'pizz',
  celesta: 'celesta',
  glock: 'glock',
  musicbox: 'musicbox',
  bell: 'bell',
  crystal: 'crystal',
  timpani: 'timpani',
  timpRoll: 'timpani',
};
const DRUM_INST: Partial<Record<InstName, DrumName>> = {
  kick: 'kick',
  softKick: 'kick',
  snare: 'snare',
  snareRoll: 'snare',
  tomHi: 'tomHi',
  tomMid: 'tomMid',
  tomLo: 'tomLo',
  frame: 'tomLo',
  hat: 'hat',
  openHat: 'openHat',
  shaker: 'shaker',
  tamb: 'tamb',
  taiko: 'taiko',
  taikoHi: 'taikoHi',
  taikoLo: 'taiko',
  crash: 'crash',
  swell: 'revCrash',
  triangle: 'triangle',
  tick: 'wood',
  gong: 'gong',
  boom: 'boom',
};

/** Sample-bank key an instrument note needs (for prewarming), or null for live voices. */
export function sampleKeyFor(inst: InstName, m: number): string | null {
  const p = PITCHED_INST[inst];
  if (p) return pitchedKey(p, m);
  return DRUM_INST[inst] ?? null;
}

