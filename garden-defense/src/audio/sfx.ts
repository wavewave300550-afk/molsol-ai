/** Everything a sound recipe needs. */
export interface SfxContext {
  ctx: AudioContext;
  out: AudioNode;
  noise: AudioBuffer;
  at: number;
  pitch: number;
}

export type SfxName = "shoot" | "impact" | "bite" | "plantDeath" | "zombieDeath" | "collect" | "energyIn" | "budAppear" | "denied" | "plant";

/** A short envelope: quick attack, exponential decay. */
function envelope(g: GainNode, at: number, peak: number, attack: number, decay: number): void {
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(peak, at + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, at + attack + decay);
}

function noiseBurst(s: SfxContext, type: BiquadFilterType, freq: number, q: number, peak: number, attack: number, decay: number, at = s.at): void {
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

function tone(s: SfxContext, type: OscillatorType, from: number, to: number, peak: number, attack: number, decay: number, at = s.at): OscillatorNode {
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

/**
 * Sound recipes. Each schedules its nodes and returns its length in seconds.
 * They are deliberately cartoony and distinct from one another.
 */
export const SFX: Record<SfxName, (s: SfxContext) => number> = {
  /** A wet, springy "pthoo!": the squirting cucumber spitting a seed. */
  shoot(s) {
    noiseBurst(s, "bandpass", 1700, 1.2, 0.5, 0.004, 0.09);
    tone(s, "sine", 520, 150, 0.42, 0.005, 0.11);
    tone(s, "triangle", 1250, 620, 0.12, 0.002, 0.05);
    return 0.16;
  },
  /** A meaty little "thwock" of a seed landing. */
  impact(s) {
    noiseBurst(s, "lowpass", 1400, 0.7, 0.55, 0.002, 0.07);
    tone(s, "sine", 210, 62, 0.55, 0.003, 0.12);
    tone(s, "square", 900, 300, 0.05, 0.001, 0.04);
    return 0.16;
  },
  /** A crunchy double "chomp". */
  bite(s) {
    noiseBurst(s, "bandpass", 2600, 1.6, 0.55, 0.002, 0.055);
    noiseBurst(s, "bandpass", 1900, 1.4, 0.45, 0.002, 0.07, s.at + 0.05);
    tone(s, "sine", 150, 90, 0.35, 0.004, 0.09);
    return 0.18;
  },
  /** A sad, wobbly deflating "wheee-oop" as a plant wilts. */
  plantDeath(s) {
    const osc = tone(s, "triangle", 820, 150, 0.32, 0.02, 0.62);
    const lfo = s.ctx.createOscillator();
    lfo.frequency.value = 9;
    const depth = s.ctx.createGain();
    depth.gain.value = 30 * s.pitch;
    lfo.connect(depth).connect(osc.frequency);
    lfo.start(s.at);
    lfo.stop(s.at + 0.66);
    noiseBurst(s, "lowpass", 900, 0.6, 0.25, 0.02, 0.25, s.at + 0.5);
    return 0.8;
  },
  /** A woozy groan, then a comic flop on the ground. */
  zombieDeath(s) {
    const groan = s.ctx.createOscillator();
    groan.type = "sawtooth";
    groan.frequency.setValueAtTime(170 * s.pitch, s.at);
    groan.frequency.exponentialRampToValueAtTime(70 * s.pitch, s.at + 0.75);
    const vib = s.ctx.createOscillator();
    vib.frequency.value = 6.5;
    const vibDepth = s.ctx.createGain();
    vibDepth.gain.value = 9;
    vib.connect(vibDepth).connect(groan.frequency);
    const lp = s.ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 650;
    const g = s.ctx.createGain();
    envelope(g, s.at, 0.3, 0.06, 0.72);
    groan.connect(lp).connect(g).connect(s.out);
    groan.start(s.at);
    vib.start(s.at);
    groan.stop(s.at + 0.82);
    vib.stop(s.at + 0.82);
    tone(s, "sine", 110, 40, 0.55, 0.003, 0.22, s.at + 0.85);
    noiseBurst(s, "lowpass", 700, 0.7, 0.4, 0.003, 0.18, s.at + 0.85);
    return 1.1;
  },
  /** A bright, rising sparkle-chime: a Bloom bud plucked out of the air. */
  collect(s) {
    tone(s, "sine", 620, 1240, 0.3, 0.005, 0.12);
    tone(s, "triangle", 1319, 1319, 0.2, 0.004, 0.26, s.at + 0.045);
    tone(s, "triangle", 1976, 1976, 0.16, 0.004, 0.32, s.at + 0.095);
    tone(s, "sine", 2637, 2637, 0.09, 0.004, 0.38, s.at + 0.14);
    noiseBurst(s, "highpass", 6500, 0.7, 0.07, 0.01, 0.28);
    return 0.56;
  },
  /** A soft, warm "plink" as the energy lands in the counter. */
  energyIn(s) {
    tone(s, "sine", 784, 784, 0.16, 0.003, 0.14);
    tone(s, "sine", 1568, 1568, 0.14, 0.003, 0.2, s.at + 0.03);
    tone(s, "triangle", 2349, 2349, 0.05, 0.003, 0.18, s.at + 0.05);
    return 0.3;
  },
  /** A faint airy twinkle when a bud appears, so it is noticed without nagging. */
  budAppear(s) {
    noiseBurst(s, "bandpass", 4200, 2.2, 0.05, 0.16, 0.36);
    tone(s, "sine", 2093, 2349, 0.045, 0.09, 0.42);
    tone(s, "sine", 3136, 3136, 0.025, 0.05, 0.3, s.at + 0.12);
    return 0.62;
  },
  /** A gentle "bonk-bonk": that seed can't be used yet. */
  denied(s) {
    tone(s, "triangle", 300, 220, 0.26, 0.004, 0.1);
    tone(s, "triangle", 235, 165, 0.24, 0.004, 0.13, s.at + 0.12);
    return 0.3;
  },
  /** A soft soil "thup", a leafy rustle and a little sprout pop: a seed going in. */
  plant(s) {
    tone(s, "sine", 190, 70, 0.48, 0.004, 0.16);
    noiseBurst(s, "lowpass", 900, 0.7, 0.32, 0.003, 0.12);
    noiseBurst(s, "bandpass", 3000, 0.9, 0.11, 0.02, 0.18, s.at + 0.06);
    tone(s, "sine", 880, 1320, 0.1, 0.004, 0.08, s.at + 0.11);
    return 0.36;
  },
};
