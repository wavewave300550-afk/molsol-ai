/** Everything a sound recipe needs. */
export interface SfxContext {
  ctx: AudioContext;
  out: AudioNode;
  noise: AudioBuffer;
  at: number;
  pitch: number;
}

export type SfxName =
  | "shoot"
  | "impact"
  | "bite"
  | "plantDeath"
  | "zombieDeath"
  | "collect"
  | "energyIn"
  | "budAppear"
  | "denied"
  | "plant"
  | "lanternRelease"
  | "waveStart"
  | "bigWave"
  | "finalWave"
  | "levelStart"
  | "victory"
  | "defeat"
  | "star"
  | "uiTap";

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


/** A held, filtered "brass" note: detuned saws through a low-pass that opens and closes. */
function horn(s: SfxContext, freq: number, at: number, length: number, peak: number, glideTo = freq): void {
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
function drum(s: SfxContext, at: number, peak: number, freq = 120): void {
  tone(s, "sine", freq, freq * 0.45, peak, 0.003, 0.2, at);
  noiseBurst(s, "lowpass", 600, 0.7, peak * 0.5, 0.002, 0.09, at);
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
  /** A bubbly "bloop" and a warm glassy chime: a lantern letting its light go. */
  lanternRelease(s) {
    tone(s, "sine", 210, 560, 0.34, 0.004, 0.09);
    noiseBurst(s, "bandpass", 1500, 1.4, 0.12, 0.01, 0.12);
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, i) => {
      const at = s.at + 0.06 + i * 0.055;
      tone(s, "sine", f, f, 0.16 - i * 0.02, 0.006, 0.55 - i * 0.06, at);
      tone(s, "triangle", f * 2.005, f * 2.005, 0.035, 0.006, 0.3, at);
    });
    noiseBurst(s, "highpass", 7000, 0.6, 0.05, 0.05, 0.4, s.at + 0.1);
    return 0.8;
  },
  /** A sly, creeping two-note "uh-oh" as the first zombies shamble into the garden. */
  waveStart(s) {
    const notes: [number, number, number][] = [
      [196, 0, 0.26],
      [185, 0.3, 0.26],
      [147, 0.6, 0.5],
    ];
    for (const [f, t, len] of notes) {
      const osc = tone(s, "triangle", f, f * 0.98, 0.3, 0.02, len, s.at + t);
      const lfo = s.ctx.createOscillator();
      lfo.frequency.value = 5.5;
      const depth = s.ctx.createGain();
      depth.gain.value = 4 * s.pitch;
      lfo.connect(depth).connect(osc.frequency);
      lfo.start(s.at + t);
      lfo.stop(s.at + t + len + 0.05);
    }
    drum(s, s.at, 0.35, 90);
    drum(s, s.at + 0.6, 0.4, 80);
    return 1.2;
  },
  /** A comic brass blare over a drum roll: a big wave is coming! */
  bigWave(s) {
    for (let i = 0; i < 10; i++) drum(s, s.at + i * 0.07, 0.12 + i * 0.03, 130 - i * 3);
    horn(s, 146.8, s.at + 0.72, 0.55, 0.22);
    horn(s, 220, s.at + 0.72, 0.55, 0.12);
    horn(s, 196, s.at + 1.32, 0.9, 0.24, 185);
    horn(s, 293.7, s.at + 1.32, 0.9, 0.13, 277);
    drum(s, s.at + 1.32, 0.6, 85);
    noiseBurst(s, "highpass", 5000, 0.5, 0.08, 0.02, 0.6, s.at + 1.32);
    return 2.3;
  },
  /** The last wave: a longer roll and a three-blast fanfare. */
  finalWave(s) {
    for (let i = 0; i < 14; i++) drum(s, s.at + i * 0.065, 0.1 + i * 0.025, 140 - i * 3);
    const blasts: [number, number, number][] = [
      [174.6, 0.95, 0.28],
      [174.6, 1.28, 0.28],
      [233.1, 1.62, 1.0],
    ];
    for (const [f, t, len] of blasts) {
      horn(s, f, s.at + t, len, 0.22);
      horn(s, f * 1.5, s.at + t, len, 0.11);
    }
    drum(s, s.at + 1.62, 0.7, 80);
    noiseBurst(s, "highpass", 4500, 0.5, 0.1, 0.03, 0.8, s.at + 1.62);
    return 2.8;
  },
  /** A rising whistle and a bright pop: "ready, set, grow!" */
  levelStart(s) {
    tone(s, "sine", 440, 1320, 0.16, 0.02, 0.38);
    tone(s, "triangle", 880, 2640, 0.05, 0.02, 0.38);
    tone(s, "sine", 1046.5, 1046.5, 0.2, 0.004, 0.3, s.at + 0.42);
    tone(s, "sine", 1568, 1568, 0.14, 0.004, 0.4, s.at + 0.47);
    noiseBurst(s, "highpass", 6000, 0.6, 0.06, 0.01, 0.3, s.at + 0.42);
    return 0.9;
  },
  /** A bouncy major fanfare with sparkles: the garden is safe! */
  victory(s) {
    const run = [523.25, 659.25, 783.99, 1046.5, 783.99, 1046.5];
    run.forEach((f, i) => {
      const at = s.at + i * 0.12;
      tone(s, "triangle", f, f, 0.2, 0.006, 0.22, at);
      tone(s, "sine", f / 2, f / 2, 0.08, 0.006, 0.2, at);
    });
    const chord = [523.25, 659.25, 783.99, 1046.5, 1318.5];
    chord.forEach((f, i) => {
      tone(s, "triangle", f, f, 0.1, 0.02, 1.3, s.at + 0.78 + i * 0.02);
      tone(s, "sine", f * 1.003, f * 1.003, 0.06, 0.02, 1.4, s.at + 0.78);
    });
    drum(s, s.at + 0.78, 0.4, 110);
    for (let i = 0; i < 6; i++) tone(s, "sine", 2093 + i * 260, 2093 + i * 260, 0.04, 0.004, 0.25, s.at + 0.85 + i * 0.09);
    noiseBurst(s, "highpass", 6500, 0.6, 0.07, 0.05, 1.0, s.at + 0.8);
    return 2.3;
  },
  /** A droopy "wah-wah-wah-waaah" on a muted horn: the zombies got in. */
  defeat(s) {
    const notes: [number, number, number][] = [
      [196, 0, 0.32],
      [185, 0.38, 0.32],
      [174.6, 0.76, 0.32],
      [164.8, 1.14, 1.1],
    ];
    for (const [f, t, len] of notes) {
      const at = s.at + t;
      const g = s.ctx.createGain();
      g.gain.setValueAtTime(0.0001, at);
      g.gain.exponentialRampToValueAtTime(0.26, at + 0.05);
      g.gain.setValueAtTime(0.26, at + len * 0.75);
      g.gain.exponentialRampToValueAtTime(0.0001, at + len);
      const lp = s.ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.Q.value = 6;
      // The "wah": the mute opening and closing.
      lp.frequency.setValueAtTime(350 * s.pitch, at);
      lp.frequency.exponentialRampToValueAtTime(1400 * s.pitch, at + Math.min(0.16, len * 0.4));
      lp.frequency.exponentialRampToValueAtTime(380 * s.pitch, at + len);
      const osc = s.ctx.createOscillator();
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(f * s.pitch, at);
      osc.frequency.exponentialRampToValueAtTime(f * 0.97 * s.pitch, at + len);
      if (len > 0.5) {
        const lfo = s.ctx.createOscillator();
        lfo.frequency.value = 6;
        const depth = s.ctx.createGain();
        depth.gain.value = 5 * s.pitch;
        lfo.connect(depth).connect(osc.frequency);
        lfo.start(at + 0.25);
        lfo.stop(at + len + 0.05);
      }
      osc.connect(lp).connect(g).connect(s.out);
      osc.start(at);
      osc.stop(at + len + 0.02);
    }
    return 2.4;
  },
  /** A bright little "ding" as a star lights up. */
  star(s) {
    tone(s, "sine", 1568, 1568, 0.2, 0.003, 0.4);
    tone(s, "triangle", 2349, 2349, 0.08, 0.003, 0.3, s.at + 0.03);
    noiseBurst(s, "highpass", 7000, 0.6, 0.05, 0.005, 0.2);
    return 0.45;
  },
  /** A soft, round button tap. */
  uiTap(s) {
    tone(s, "sine", 620, 880, 0.18, 0.003, 0.07);
    tone(s, "triangle", 1240, 1240, 0.04, 0.002, 0.05);
    return 0.1;
  },
};
