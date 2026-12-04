/**
 * Building blocks for the synthesised sounds: envelopes, filtered noise,
 * gliding tones, a "brass" note and a soft drum. Every sound in the game is
 * made from Web Audio nodes like these (no audio files to download).
 */

/** Everything a sound recipe needs. */
export interface SfxContext {
  ctx: AudioContext;
  out: AudioNode;
  noise: AudioBuffer;
  at: number;
  pitch: number;
}

/** A short envelope: quick attack, exponential decay. */
export function envelope(g: GainNode, at: number, peak: number, attack: number, decay: number): void {
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(peak, at + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, at + attack + decay);
}

export function noiseBurst(s: SfxContext, type: BiquadFilterType, freq: number, q: number, peak: number, attack: number, decay: number, at = s.at): void {
  const src = s.ctx.createBufferSource();
  src.buffer = s.noise;
  src.playbackRate.value = 0.8 + Math.random() * 0.4;
  const filter = s.ctx.createBiquadFilter();
  filter.type = type;
  filter.frequency.value = freq * s.pitch;
  filter.Q.value = q;
  const g = s.ctx.createGain();
  envelope(g, at, peak, attack, decay);
  src.connect(filter).connect(g).connect(s.out);
  src.start(at, Math.random() * 0.5);
  src.stop(at + attack + decay + 0.02);
}

export function tone(s: SfxContext, type: OscillatorType, from: number, to: number, peak: number, attack: number, decay: number, at = s.at): OscillatorNode {
  const osc = s.ctx.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(from * s.pitch, at);
  osc.frequency.exponentialRampToValueAtTime(Math.max(20, to * s.pitch), at + attack + decay);
  const g = s.ctx.createGain();
  envelope(g, at, peak, attack, decay);
  osc.connect(g).connect(s.out);
  osc.start(at);
  osc.stop(at + attack + decay + 0.02);
  return osc;
}


/** A held, filtered "brass" note: detuned saws through a low-pass that opens and closes. */
export function horn(s: SfxContext, freq: number, at: number, length: number, peak: number, glideTo = freq): void {
  const g = s.ctx.createGain();
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(peak, at + 0.06);
  g.gain.setValueAtTime(peak, at + length * 0.7);
  g.gain.exponentialRampToValueAtTime(0.0001, at + length);
  const lp = s.ctx.createBiquadFilter();
  lp.type = "lowpass";
  lp.Q.value = 3;
  lp.frequency.setValueAtTime(300 * s.pitch, at);
  lp.frequency.exponentialRampToValueAtTime(1800 * s.pitch, at + 0.12);
  lp.frequency.exponentialRampToValueAtTime(500 * s.pitch, at + length);
  lp.connect(g).connect(s.out);
  for (const detune of [-9, 7]) {
    const osc = s.ctx.createOscillator();
    osc.type = "sawtooth";
    osc.detune.value = detune;
    osc.frequency.setValueAtTime(freq * s.pitch, at);
    osc.frequency.exponentialRampToValueAtTime(glideTo * s.pitch, at + length);
    osc.connect(lp);
    osc.start(at);
    osc.stop(at + length + 0.02);
  }
}

/** A soft drum hit (low tom). */
export function drum(s: SfxContext, at: number, peak: number, freq = 120): void {
  tone(s, "sine", freq, freq * 0.45, peak, 0.003, 0.2, at);
  noiseBurst(s, "lowpass", 600, 0.7, peak * 0.5, 0.002, 0.09, at);
}

/** A recipe schedules its nodes on `s.out` starting at `s.at` and returns its length in seconds. */
export type SfxRecipe = (s: SfxContext) => number;
