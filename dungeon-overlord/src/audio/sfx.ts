// Procedural sound effects. Each entry schedules its notes on a Synth at time t,
// with pitch multiplier p, and returns its length in seconds.
import type { SfxName } from './api';
import { mtof, type Synth } from './synth';

export type SfxFn = (s: Synth, t: number, p: number) => number;

const R = Math.random;
const pick = <T,>(a: T[]): T => a[Math.floor(R() * a.length)];

/** short filtered noise tick (gravel, crackle, splinter) */
function tick(s: Synth, t: number, f: number, g: number, dur = 0.03, q = 2): void {
  s.noise({ t, dur, a: 0.001, g, filter: { type: 'bandpass', f, q } });
}

export const SFX: Record<SfxName, SfxFn> = {
  // ---------------- UI ----------------
  click: (s, t, p) => {
    s.tone({ f: 1900 * p, f2: 1200 * p, t, dur: 0.05, a: 0.001, g: 0.16 });
    s.noise({ t, dur: 0.025, a: 0.001, g: 0.06, filter: { type: 'highpass', f: 5000 } });
    return 0.06;
  },
  open: (s, t, p) => {
    s.noise({ t, dur: 0.28, a: 0.08, g: 0.2, filter: { type: 'bandpass', f: 500 * p, f2: 2400 * p, q: 1.2 } });
    s.tone({ f: 320 * p, f2: 640 * p, t, dur: 0.22, a: 0.05, g: 0.05 });
    return 0.3;
  },
  close: (s, t, p) => {
    s.noise({ t, dur: 0.26, a: 0.04, g: 0.18, filter: { type: 'bandpass', f: 2400 * p, f2: 450 * p, q: 1.2 } });
    s.tone({ f: 600 * p, f2: 300 * p, t, dur: 0.2, a: 0.02, g: 0.04 });
    return 0.28;
  },
  error: (s, t, p) => {
    s.tone({ type: 'square', f: 110 * p, t, dur: 0.13, a: 0.005, hold: 0.07, g: 0.11, filter: { type: 'lowpass', f: 900 } });
    s.tone({ type: 'square', f: 92 * p, t: t + 0.15, dur: 0.18, a: 0.005, hold: 0.09, g: 0.11, filter: { type: 'lowpass', f: 800 } });
    return 0.35;
  },
  confirm: (s, t, p) => {
    s.tone({ type: 'triangle', f: 660 * p, t, dur: 0.12, a: 0.004, g: 0.13 });
    s.tone({ type: 'triangle', f: 990 * p, t: t + 0.09, dur: 0.22, a: 0.004, g: 0.13, rev: 0.2 });
    s.fm(1980 * p, t + 0.09, 0.4, 0.035, 3.5, 1.5, 0.3);
    return 0.45;
  },
  coin: (s, t, p) => {
    [2093, 2637, 3136, 4186].forEach((f, i) => s.fm(f * p, t + i * 0.035 + R() * 0.01, 0.35, 0.045, 2.0, 1.5, 0.2));
    s.noise({ t, dur: 0.08, a: 0.002, g: 0.04, filter: { type: 'highpass', f: 7000 } });
    return 0.5;
  },
  tab: (s, t, p) => {
    s.tone({ f: 1300 * p, f2: 1000 * p, t, dur: 0.035, a: 0.001, g: 0.11 });
    return 0.05;
  },

  // ---------------- construction & progression ----------------
  dig: (s, t, p) => {
    s.noise({ kind: 'brown', t, dur: 0.22, a: 0.002, g: 0.6, filter: { type: 'lowpass', f: 1400 * p, f2: 300 } });
    s.thud(t, 110 * p, 40, 0.25, 0.5);
    for (let i = 0; i < 4; i++) tick(s, t + 0.03 + R() * 0.2, (2500 + R() * 2000) * p, 0.12, 0.04);
    return 0.35;
  },
  fill: (s, t, p) => {
    for (let i = 0; i < 8; i++) tick(s, t + R() * 0.4, (1200 + R() * 2500) * p, 0.09, 0.05, 1.5);
    s.noise({ kind: 'brown', t, dur: 0.45, a: 0.05, g: 0.3, filter: { type: 'lowpass', f: 600 * p } });
    return 0.55;
  },
  build: (s, t, p) => {
    [0, 0.16, 0.32].forEach((k, i) => {
      s.fm(1700 * p * (1 + i * 0.06), t + k, 0.22, 0.08, 2.71, 4, 0.2);
      s.noise({ t: t + k, dur: 0.03, a: 0.001, g: 0.13, filter: { type: 'highpass', f: 3000 } });
    });
    s.thud(t + 0.34, 150 * p, 60, 0.2, 0.4);
    return 0.6;
  },
  demolish: (s, t, p) => {
    s.noise({ kind: 'brown', t, dur: 0.9, a: 0.01, g: 0.7, filter: { type: 'lowpass', f: 900 * p, f2: 150 } });
    for (let i = 0; i < 5; i++) s.thud(t + R() * 0.6, (90 + R() * 60) * p, 35, 0.25, 0.3);
    for (let i = 0; i < 6; i++) tick(s, t + R() * 0.7, 1800 * p, 0.12, 0.04);
    return 1.0;
  },
  upgrade: (s, t, p) => {
    [74, 77, 81, 86].forEach((n, i) => {
      s.tone({ type: 'triangle', f: mtof(n) * p, t: t + i * 0.07, dur: 0.35, a: 0.005, g: 0.09, rev: 0.3 });
      s.fm(mtof(n + 12) * p, t + i * 0.07, 0.5, 0.025, 3.5, 1.5, 0.3);
    });
    s.noise({ t, dur: 0.6, a: 0.3, g: 0.05, filter: { type: 'highpass', f: 6000 }, rev: 0.5 });
    return 0.9;
  },
  summon: (s, t, p) => {
    s.noise({ t, dur: 0.7, a: 0.25, g: 0.3, filter: { type: 'bandpass', f: 200 * p, f2: 1400 * p, q: 2 } });
    s.noise({ t: t + 0.5, dur: 0.7, a: 0.05, g: 0.25, filter: { type: 'bandpass', f: 1400 * p, f2: 250 * p, q: 2 }, rev: 0.4 });
    for (const n of [50, 53, 57]) {
      for (const d of [-7, 7]) {
        s.tone({ type: 'sawtooth', f: mtof(n) * p, detune: d, t, dur: 1.4, a: 0.6, g: 0.045, filter: { type: 'lowpass', f: 400, f2: 2200, t2: 1.0 }, rev: 0.6 });
      }
    }
    s.thud(t + 0.6, 70 * p, 30, 0.8, 0.45, 0.4);
    return 1.6;
  },
  evolve: (s, t, p) => {
    s.tone({ type: 'sawtooth', f: 90 * p, f2: 720 * p, t, dur: 1.6, a: 0.2, g: 0.09, filter: { type: 'lowpass', f: 300, f2: 4000, q: 6 }, rev: 0.5 });
    s.tone({ f: 180 * p, f2: 1440 * p, t, dur: 1.6, a: 0.2, g: 0.07 });
    for (let i = 0; i < 7; i++) s.fm(mtof(86 + pick([0, 4, 7, 12, 16])) * p, t + 1.2 + i * 0.06, 0.6, 0.035, 3, 2, 0.6);
    for (const n of [62, 66, 69]) s.tone({ type: 'triangle', f: mtof(n) * p, t: t + 1.4, dur: 1.0, a: 0.02, g: 0.06, rev: 0.6 });
    return 2.5;
  },
  research: (s, t, p) => {
    s.noise({ t, dur: 0.06, a: 0.004, g: 0.14, filter: { type: 'bandpass', f: 3500 * p, q: 1 } });
    s.noise({ t: t + 0.08, dur: 0.06, a: 0.004, g: 0.12, filter: { type: 'bandpass', f: 3000 * p, q: 1 } });
    s.fm(mtof(81) * p, t + 0.12, 0.8, 0.055, 3.5, 2, 0.5);
    s.fm(mtof(88) * p, t + 0.22, 0.9, 0.045, 3.5, 2, 0.5);
    return 1.1;
  },
  coreUpgrade: (s, t, p) => {
    s.thud(t, 60 * p, 22, 1.6, 0.9, 0.5);
    s.noise({ kind: 'brown', t, dur: 2.2, a: 0.02, g: 0.7, filter: { type: 'lowpass', f: 300, f2: 80 }, rev: 0.4 });
    s.choir(t + 0.1, 2.8, [50, 53, 57, 62, 64].map((n) => mtof(n) * p), 0.14, 0.6, 1.3, 1.0);
    s.fm(mtof(86) * p, t + 0.9, 2, 0.045, 3.5, 2, 0.8);
    s.crash(t, 0.08);
    return 3.2;
  },
  levelUp: (s, t, p) => {
    [79, 83, 86].forEach((n, i) => {
      s.tone({ type: 'square', f: mtof(n) * p, t: t + i * 0.055, dur: 0.18, a: 0.003, g: 0.045, filter: { type: 'lowpass', f: 3000 } });
    });
    s.tone({ type: 'triangle', f: mtof(91) * p, t: t + 0.18, dur: 0.5, a: 0.005, g: 0.09, rev: 0.4 });
    s.noise({ t: t + 0.15, dur: 0.4, a: 0.05, g: 0.04, filter: { type: 'highpass', f: 7000 } });
    return 0.8;
  },
  place: (s, t, p) => {
    s.thud(t, 220 * p, 80, 0.12, 0.32);
    s.noise({ t, dur: 0.05, a: 0.001, g: 0.12, filter: { type: 'lowpass', f: 1200 } });
    return 0.2;
  },

  // ---------------- raid flow ----------------
  waveStart: (s, t, p) => {
    s.horn(t, mtof(43) * p, 1.6, 0.22);
    s.horn(t + 0.02, mtof(50) * p, 1.6, 0.13);
    s.thud(t, 90 * p, 35, 0.9, 0.8, 0.5);
    s.taiko(t + 0.9, 0.5, 90);
    s.noise({ kind: 'brown', t, dur: 1.2, a: 0.02, g: 0.3, filter: { type: 'lowpass', f: 200 } });
    return 2.0;
  },
  eliteHorn: (s, t, p) => {
    s.horn(t, mtof(45) * p, 0.7, 0.22);
    s.thud(t, 85 * p, 35, 0.6, 0.5, 0.4);
    s.horn(t + 0.75, mtof(50) * p, 1.1, 0.24);
    s.horn(t + 0.76, mtof(57) * p, 1.1, 0.12);
    s.thud(t + 0.75, 85 * p, 35, 0.8, 0.6, 0.4);
    return 2.1;
  },
  heroHorn: (s, t, p) => {
    // timpani roll building up
    for (let i = 0; i < 10; i++) s.taiko(t + i * 0.07, 0.08 + i * 0.035, 70);
    const notes: [number, number, number][] = [[50, 0.7, 0.16], [50, 0.88, 0.12], [57, 1.02, 0.18], [62, 1.22, 1.2]];
    for (const [n, at, d] of notes) {
      s.brass(t + at, [mtof(n), mtof(n - 12), mtof(n + 7)].map((f) => f * p), d, 0.2, 0.45);
    }
    s.horn(t + 1.22, mtof(38) * p, 1.4, 0.16);
    s.thud(t + 1.22, 70 * p, 28, 1.1, 0.9, 0.5);
    s.crash(t + 1.22, 0.14);
    s.choir(t + 1.15, 1.6, [62, 65, 69].map((n) => mtof(n) * p), 0.09, 0.6, 1.2, 0.25);
    return 2.9;
  },
  victory: (s, t, p) => {
    const chords: [number[], number, number][] = [
      [[46, 50, 53, 58], 0, 0.42],
      [[48, 52, 55, 60], 0.45, 0.42],
      [[50, 54, 57, 62, 66], 0.9, 2.1],
    ];
    for (const [ns, at, d] of chords) {
      s.brass(t + at, ns.map((n) => mtof(n) * p), d, 0.17, 0.5);
      s.taiko(t + at, 0.4, 80);
    }
    [74, 78, 81, 86].forEach((n, i) => s.fm(mtof(n) * p, t + 0.95 + i * 0.09, 1.3, 0.05, 3.5, 2, 0.6));
    s.crash(t + 0.9, 0.1);
    return 3.2;
  },
  defeat: (s, t, p) => {
    s.thud(t, 70 * p, 25, 1.4, 0.8, 0.5);
    s.tone({ type: 'sawtooth', f: mtof(57) * p, fPts: [[0, mtof(57) * p], [0.8, mtof(53) * p], [1.6, mtof(50) * p], [2.6, mtof(45) * p]], t, dur: 2.8, a: 0.1, hold: 1.8, g: 0.09, vib: [4.5, 14], filter: { type: 'lowpass', f: 1100, f2: 220 }, rev: 0.6 });
    s.tone({ type: 'sawtooth', f: mtof(53) * p, fPts: [[0, mtof(53) * p], [0.8, mtof(50) * p], [1.6, mtof(46) * p], [2.6, mtof(41) * p]], t, dur: 2.8, a: 0.1, hold: 1.8, g: 0.07, vib: [4, 12], filter: { type: 'lowpass', f: 900, f2: 200 }, rev: 0.6 });
    s.noise({ kind: 'brown', t, dur: 3.1, a: 0.5, g: 0.45, filter: { type: 'lowpass', f: 150 } });
    s.fm(mtof(38) * p, t + 0.3, 2.5, 0.12, 1.41, 3, 0.7);
    return 3.4;
  },
  coreHit: (s, t, p) => {
    s.fm(2400 * p, t, 0.5, 0.09, 2.76, 5, 0.3);
    s.noise({ t, dur: 0.07, a: 0.001, g: 0.28, filter: { type: 'highpass', f: 3000 } });
    s.thud(t, 100 * p, 45, 0.3, 0.55);
    return 0.6;
  },
  coreAlarm: (s, t, p) => {
    for (let i = 0; i < 2; i++) {
      s.tone({ type: 'square', f: 440 * p, t: t + i * 0.3, dur: 0.16, a: 0.005, hold: 0.1, g: 0.07, filter: { type: 'lowpass', f: 1500 } });
      s.tone({ type: 'square', f: 330 * p, t: t + i * 0.3 + 0.15, dur: 0.14, a: 0.005, hold: 0.08, g: 0.07, filter: { type: 'lowpass', f: 1500 } });
    }
    return 0.65;
  },

  // ---------------- combat ----------------
  slash: (s, t, p) => {
    s.noise({ t, dur: 0.14, a: 0.01, g: 0.32, filter: { type: 'bandpass', f: 2500 * p, f2: 6000 * p, q: 1.5 } });
    return 0.16;
  },
  bite: (s, t, p) => {
    tick(s, t, 1100 * p, 0.32, 0.05);
    tick(s, t + 0.06, 900 * p, 0.28, 0.05);
    s.thud(t, 140 * p, 60, 0.12, 0.3);
    return 0.2;
  },
  smash: (s, t, p) => {
    s.thud(t, 110 * p, 35, 0.32, 0.8);
    s.noise({ kind: 'brown', t, dur: 0.22, a: 0.002, g: 0.45, filter: { type: 'lowpass', f: 700 } });
    return 0.4;
  },
  arrow: (s, t, p) => {
    s.tone({ type: 'triangle', f: 240 * p, f2: 190 * p, t, dur: 0.12, a: 0.002, g: 0.18 });
    s.tone({ type: 'square', f: 480 * p, t, dur: 0.04, a: 0.001, g: 0.04, filter: { type: 'lowpass', f: 2000 } });
    s.noise({ t: t + 0.02, dur: 0.18, a: 0.03, g: 0.11, filter: { type: 'bandpass', f: 3000 * p, f2: 1500 * p, q: 1 } });
    return 0.25;
  },
  bolt: (s, t, p) => {
    s.tone({ type: 'sawtooth', f: 700 * p, f2: 140 * p, t, dur: 0.22, a: 0.005, g: 0.1, filter: { type: 'lowpass', f: 2500 }, rev: 0.3 });
    s.tone({ f: 350 * p, f2: 90 * p, t, dur: 0.25, a: 0.005, g: 0.13 });
    s.noise({ t, dur: 0.12, a: 0.005, g: 0.09, filter: { type: 'bandpass', f: 1200 * p, q: 3 } });
    return 0.3;
  },
  hitPhys: (s, t, p) => {
    s.thud(t, 170 * p, 60, 0.11, 0.45);
    s.noise({ t, dur: 0.06, a: 0.001, g: 0.22, filter: { type: 'bandpass', f: 1600 * p, q: 1 } });
    return 0.14;
  },
  hitMagic: (s, t, p) => {
    s.tone({ f: 1000 * p, f2: 280 * p, t, dur: 0.16, a: 0.002, g: 0.13 });
    s.fm(1500 * p, t, 0.2, 0.035, 1.41, 3);
    s.noise({ t, dur: 0.08, a: 0.001, g: 0.07, filter: { type: 'highpass', f: 4000 } });
    return 0.25;
  },
  crit: (s, t, p) => {
    s.noise({ t, dur: 0.09, a: 0.001, g: 0.36, filter: { type: 'highpass', f: 1800 } });
    s.thud(t, 200 * p, 55, 0.15, 0.55);
    s.fm(2200 * p, t, 0.45, 0.06, 2.4, 2, 0.3);
    return 0.5;
  },
  block: (s, t, p) => {
    s.fm(620 * p, t, 0.35, 0.12, 2.76, 6, 0.2);
    s.noise({ t, dur: 0.04, a: 0.001, g: 0.18, filter: { type: 'bandpass', f: 3000 * p, q: 1 } });
    return 0.4;
  },
  fireball: (s, t, p) => {
    s.noise({ t, dur: 0.5, a: 0.1, g: 0.28, filter: { type: 'bandpass', f: 300 * p, f2: 1600 * p, q: 1.2 } });
    s.noise({ kind: 'brown', t, dur: 0.5, a: 0.05, g: 0.3, filter: { type: 'lowpass', f: 400 } });
    return 0.55;
  },
  explosion: (s, t, p) => {
    s.thud(t, 85 * p, 28, 0.9, 0.9);
    s.noise({ kind: 'brown', t, dur: 1.1, a: 0.005, g: 0.85, filter: { type: 'lowpass', f: 1400 * p, f2: 180 }, rev: 0.4 });
    s.noise({ t, dur: 0.3, a: 0.002, g: 0.25, filter: { type: 'bandpass', f: 900 * p, q: 0.8 } });
    for (let i = 0; i < 6; i++) s.noise({ t: t + 0.1 + R() * 0.6, dur: 0.02, a: 0.001, g: 0.09, filter: { type: 'highpass', f: 3000 } });
    return 1.2;
  },
  fire: (s, t, p) => {
    for (let i = 0; i < 12; i++) tick(s, t + R() * 0.5, (1500 + R() * 3000) * p, 0.1 + R() * 0.1, 0.02 + R() * 0.03, 3);
    s.noise({ t, dur: 0.55, a: 0.05, g: 0.17, filter: { type: 'bandpass', f: 800 * p, q: 0.7 } });
    return 0.6;
  },
  ice: (s, t, p) => {
    for (let i = 0; i < 5; i++) s.fm(mtof(88 + pick([0, 3, 5, 7, 10, 12])) * p, t + i * 0.04, 0.5, 0.04, 3.01, 1.2, 0.5);
    s.noise({ t, dur: 0.35, a: 0.02, g: 0.07, filter: { type: 'highpass', f: 7000 } });
    return 0.7;
  },
  freeze: (s, t, p) => {
    for (let i = 0; i < 10; i++) s.noise({ t: t + R() * 0.3, dur: 0.015, a: 0.001, g: 0.14, filter: { type: 'highpass', f: 4000 * p } });
    s.tone({ f: 3200 * p, f2: 1400 * p, t, dur: 0.3, a: 0.005, g: 0.045 });
    s.fm(1800 * p, t + 0.05, 0.6, 0.055, 2.5, 3, 0.5);
    return 0.7;
  },
  lightning: (s, t, p) => {
    s.noise({ t, dur: 0.32, a: 0.001, g: 0.6, filter: { type: 'bandpass', f: 4500 * p, f2: 700 * p, q: 1.4 } });
    s.tone({ type: 'sawtooth', f: 55 * p, t, dur: 0.3, a: 0.002, g: 0.11, filter: { type: 'lowpass', f: 800 }, trem: [40, 0.9] });
    s.noise({ kind: 'brown', t: t + 0.05, dur: 0.7, a: 0.02, g: 0.38, filter: { type: 'lowpass', f: 300 }, rev: 0.4 });
    return 0.8;
  },
  poison: (s, t, p) => {
    for (let i = 0; i < 6; i++) {
      const f = (220 + R() * 200) * p;
      s.tone({ f, f2: f * 2.4, t: t + i * 0.06 + R() * 0.03, dur: 0.07, a: 0.004, g: 0.09 });
    }
    s.noise({ kind: 'brown', t, dur: 0.4, a: 0.05, g: 0.1, filter: { type: 'lowpass', f: 500 } });
    return 0.5;
  },
  acid: (s, t, p) => {
    s.noise({ t, dur: 0.55, a: 0.02, g: 0.18, filter: { type: 'highpass', f: 4500 * p }, trem: [28, 0.8] });
    for (let i = 0; i < 3; i++) {
      const f = (300 + R() * 200) * p;
      s.tone({ f, f2: f * 2, t: t + 0.05 + i * 0.12, dur: 0.06, a: 0.004, g: 0.07 });
    }
    return 0.6;
  },
  curse: (s, t, p) => {
    s.tone({ type: 'sawtooth', f: mtof(38) * p, detune: -12, t, dur: 0.9, a: 0.35, g: 0.07, filter: { type: 'lowpass', f: 500 }, rev: 0.5 });
    s.tone({ type: 'sawtooth', f: mtof(39) * p, t, dur: 0.9, a: 0.35, g: 0.06, filter: { type: 'lowpass', f: 500 }, rev: 0.5 });
    s.noise({ t, dur: 0.9, a: 0.3, g: 0.12, filter: { type: 'bandpass', f: 900 * p, f2: 600 * p, q: 6 }, trem: [7, 0.6], rev: 0.5 });
    return 1.0;
  },
  heal: (s, t, p) => {
    [69, 73, 76, 81].forEach((n, i) => s.tone({ f: mtof(n) * p, t: t + i * 0.08, dur: 0.6, a: 0.02, g: 0.07, rev: 0.5 }));
    s.noise({ t, dur: 0.6, a: 0.2, g: 0.035, filter: { type: 'highpass', f: 6000 } });
    return 0.95;
  },
  holy: (s, t, p) => {
    s.choir(t, 1.0, [74, 78, 81].map((n) => mtof(n) * p), 0.16, 0.6, 1.6, 0.15);
    s.fm(mtof(86) * p, t, 1.0, 0.045, 3.5, 1.5, 0.7);
    return 1.1;
  },
  shield: (s, t, p) => {
    s.fm(1250 * p, t, 0.7, 0.07, 1.53, 4, 0.4);
    s.noise({ t, dur: 0.4, a: 0.1, g: 0.045, filter: { type: 'highpass', f: 5000 } });
    s.tone({ f: 2500 * p, t, dur: 0.5, a: 0.05, g: 0.025, vib: [9, 30] });
    return 0.8;
  },
  stealth: (s, t, p) => {
    s.noise({ t, dur: 0.5, a: 0.1, g: 0.14, filter: { type: 'bandpass', f: 1600 * p, f2: 350 * p, q: 1.5 } });
    return 0.55;
  },
  teleport: (s, t, p) => {
    s.tone({ f: 260 * p, f2: 3200 * p, t, dur: 0.16, a: 0.005, g: 0.11 });
    s.noise({ t, dur: 0.12, a: 0.01, g: 0.09, filter: { type: 'highpass', f: 3000 } });
    s.tone({ f: 3200 * p, f2: 800 * p, t: t + 0.16, dur: 0.1, a: 0.002, g: 0.045 });
    return 0.3;
  },
  charge: (s, t, p) => {
    [0, 0.18, 0.32, 0.43].forEach((d, i) => s.thud(t + d, 120 * p, 50, 0.14, 0.35 + i * 0.1));
    s.noise({ t, dur: 0.55, a: 0.2, g: 0.18, filter: { type: 'bandpass', f: 600 * p, f2: 1800 * p, q: 1 } });
    return 0.65;
  },
  howl: (s, t, p) => {
    const pts: [number, number][] = [[0, 300 * p], [0.35, 620 * p], [1.1, 450 * p]];
    s.tone({ type: 'sawtooth', f: 300 * p, fPts: pts, t, dur: 1.2, a: 0.15, hold: 0.6, g: 0.22, vib: [6, 25], filter: { type: 'bandpass', f: 900, q: 4 }, rev: 0.5 });
    s.tone({ f: 300 * p, fPts: pts, t, dur: 1.2, a: 0.15, hold: 0.6, g: 0.05, vib: [6, 25], rev: 0.5 });
    return 1.3;
  },
  breath: (s, t, p) => {
    s.noise({ t, dur: 1.0, a: 0.12, g: 0.35, filter: { type: 'bandpass', f: 500 * p, f2: 1300 * p, q: 0.8 } });
    s.noise({ kind: 'brown', t, dur: 1.0, a: 0.1, g: 0.35, filter: { type: 'lowpass', f: 600 } });
    s.tone({ type: 'sawtooth', f: 75 * p, t, dur: 1.0, a: 0.1, g: 0.06, filter: { type: 'lowpass', f: 400 }, vib: [11, 40] });
    return 1.1;
  },
  death: (s, t, p) => {
    s.tone({ type: 'sawtooth', f: 130 * p, fPts: [[0, 130 * p], [0.15, 150 * p], [0.8, 45 * p]], t, dur: 0.9, a: 0.02, g: 0.14, vib: [8, 30], filter: { type: 'lowpass', f: 900, f2: 250 } });
    s.noise({ kind: 'brown', t, dur: 0.6, a: 0.02, g: 0.22, filter: { type: 'lowpass', f: 500 } });
    return 1.0;
  },
  advDeath: (s, t, p) => {
    s.tone({ type: 'sawtooth', f: 240 * p, f2: 110 * p, t, dur: 0.28, a: 0.01, g: 0.11, filter: { type: 'bandpass', f: 700, q: 2 } });
    s.thud(t + 0.15, 120 * p, 50, 0.15, 0.3);
    return 0.4;
  },
  revive: (s, t, p) => {
    s.noise({ t, dur: 0.8, a: 0.7, g: 0.18, filter: { type: 'bandpass', f: 300 * p, f2: 2000 * p, q: 1 } });
    s.tone({ type: 'triangle', f: mtof(62) * p, f2: mtof(74) * p, t, dur: 0.8, a: 0.7, g: 0.07, rev: 0.5 });
    return 0.9;
  },
  summonMinion: (s, t, p) => {
    s.noise({ t, dur: 0.45, a: 0.15, g: 0.18, filter: { type: 'bandpass', f: 300 * p, f2: 1200 * p, q: 1.5 } });
    s.fm(mtof(50) * p, t + 0.1, 0.7, 0.06, 1.5, 3, 0.5);
    return 0.8;
  },
  stone: (s, t, p) => {
    s.noise({ kind: 'brown', t, dur: 0.65, a: 0.05, g: 0.55, filter: { type: 'bandpass', f: 300 * p, q: 1 }, trem: [18, 0.7] });
    s.thud(t + 0.5, 80 * p, 40, 0.2, 0.35);
    return 0.8;
  },
  gravity: (s, t, p) => {
    s.tone({ f: 220 * p, fPts: [[0, 220 * p], [0.9, 40 * p]], t, dur: 1.0, a: 0.05, g: 0.26, rev: 0.5 });
    s.tone({ type: 'sawtooth', f: 110 * p, f2: 35 * p, t, dur: 1.0, a: 0.05, g: 0.05, filter: { type: 'lowpass', f: 400 }, vib: [4, 80] });
    s.noise({ kind: 'brown', t, dur: 1.0, a: 0.3, g: 0.28, filter: { type: 'lowpass', f: 300 }, rev: 0.5 });
    return 1.1;
  },
  combo: (s, t, p) => {
    s.thud(t, 130 * p, 40, 0.3, 0.7);
    for (const n of [81, 85, 88]) s.tone({ type: 'square', f: mtof(n) * p, t: t + 0.02, dur: 0.25, a: 0.003, g: 0.035, filter: { type: 'lowpass', f: 4000 } });
    s.fm(mtof(93) * p, t + 0.04, 0.6, 0.045, 2, 2, 0.5);
    return 0.7;
  },

  // ---------------- creature voices ----------------
  roar_undead: (s, t, p) => {
    s.noise({ t, dur: 0.6, a: 0.05, g: 0.45, filter: { type: 'bandpass', f: 2600 * p, q: 2 }, trem: [23, 0.7], rev: 0.3 });
    s.tone({ type: 'sawtooth', f: 95 * p, f2: 70 * p, t, dur: 0.6, a: 0.05, g: 0.1, filter: { type: 'lowpass', f: 600 } });
    return 0.7;
  },
  roar_demon: (s, t, p) => {
    s.tone({ type: 'sawtooth', f: 85 * p, fPts: [[0, 85 * p], [0.2, 110 * p], [0.7, 60 * p]], t, dur: 0.75, a: 0.04, g: 0.26, dist: 30, vib: [14, 40], filter: { type: 'lowpass', f: 1000, f2: 500 }, rev: 0.3 });
    s.noise({ kind: 'brown', t, dur: 0.7, a: 0.05, g: 0.4, filter: { type: 'lowpass', f: 500 } });
    return 0.8;
  },
  roar_construct: (s, t, p) => {
    s.noise({ kind: 'brown', t, dur: 0.75, a: 0.05, g: 0.6, filter: { type: 'lowpass', f: 350 * p }, trem: [12, 0.6] });
    s.tone({ type: 'square', f: 46 * p, t, dur: 0.7, a: 0.05, g: 0.06, filter: { type: 'lowpass', f: 250 } });
    s.thud(t, 70 * p, 35, 0.3, 0.35);
    return 0.8;
  },
  roar_slime: (s, t, p) => {
    s.tone({ f: 320 * p, fPts: [[0, 320 * p], [0.08, 130 * p], [0.18, 260 * p], [0.3, 110 * p]], t, dur: 0.36, a: 0.01, g: 0.27 });
    s.noise({ kind: 'brown', t, dur: 0.3, a: 0.02, g: 0.18, filter: { type: 'lowpass', f: 700 }, trem: [30, 0.8] });
    return 0.4;
  },
  roar_beast: (s, t, p) => {
    s.tone({ type: 'sawtooth', f: 170 * p, f2: 140 * p, t, dur: 0.55, a: 0.03, g: 0.4, vib: [26, 60], filter: { type: 'bandpass', f: 900, q: 3 } });
    s.noise({ t, dur: 0.5, a: 0.03, g: 0.28, filter: { type: 'bandpass', f: 1500 * p, q: 2 }, trem: [26, 0.7] });
    s.noise({ kind: 'brown', t, dur: 0.4, a: 0.02, g: 0.25, filter: { type: 'lowpass', f: 400 } });
    return 0.6;
  },
  roar_dragon: (s, t, p) => {
    s.tone({ type: 'sawtooth', f: 65 * p, fPts: [[0, 65 * p], [0.3, 95 * p], [1.2, 50 * p]], t, dur: 1.3, a: 0.1, hold: 0.5, g: 0.19, dist: 40, filter: { type: 'lowpass', f: 1200, f2: 400 }, rev: 0.5 });
    s.noise({ t, dur: 1.3, a: 0.15, hold: 0.4, g: 0.35, filter: { type: 'bandpass', f: 400 * p, f2: 900 * p, q: 1 }, rev: 0.4 });
    s.noise({ kind: 'brown', t, dur: 1.3, a: 0.1, g: 0.45, filter: { type: 'lowpass', f: 300 } });
    return 1.4;
  },

  // ---------------- traps & doors ----------------
  trapSpike: (s, t, p) => {
    s.noise({ t, dur: 0.12, a: 0.002, g: 0.36, filter: { type: 'highpass', f: 4500 * p } });
    s.fm(1500 * p, t, 0.3, 0.09, 2.76, 5, 0.2);
    s.thud(t, 200 * p, 90, 0.08, 0.28);
    return 0.35;
  },
  trapVent: (s, t, p) => {
    s.noise({ t, dur: 0.75, a: 0.08, g: 0.28, filter: { type: 'highpass', f: 2800 * p } });
    s.noise({ t, dur: 0.6, a: 0.05, g: 0.09, filter: { type: 'bandpass', f: 1200 * p, q: 1 } });
    return 0.8;
  },
  trapRune: (s, t, p) => {
    s.tone({ f: 380 * p, f2: 1250 * p, t, dur: 0.35, a: 0.01, g: 0.11 });
    s.fm(mtof(79) * p, t + 0.05, 0.6, 0.055, 3.5, 2.5, 0.6);
    s.noise({ t, dur: 0.3, a: 0.05, g: 0.055, filter: { type: 'highpass', f: 5000 } });
    return 0.7;
  },
  trapTower: (s, t, p) => {
    s.tone({ type: 'sawtooth', f: 120 * p, t, dur: 0.2, a: 0.01, g: 0.09, filter: { type: 'lowpass', f: 1500 }, trem: [60, 0.9] });
    s.noise({ t: t + 0.08, dur: 0.25, a: 0.001, g: 0.42, filter: { type: 'bandpass', f: 4000 * p, f2: 900 * p, q: 1.3 } });
    return 0.4;
  },
  trapTotem: (s, t, p) => {
    s.tone({ f: 82 * p, t, dur: 0.5, a: 0.02, g: 0.32, rev: 0.4 });
    s.tone({ type: 'sawtooth', f: 41 * p, t, dur: 0.5, a: 0.05, g: 0.07, filter: { type: 'lowpass', f: 300 } });
    return 0.6;
  },
  disarm: (s, t, p) => {
    s.tone({ type: 'square', f: 2200 * p, t, dur: 0.02, a: 0.001, g: 0.09 });
    s.noise({ t: t + 0.09, dur: 0.02, a: 0.001, g: 0.14, filter: { type: 'highpass', f: 3000 } });
    s.tone({ type: 'square', f: 1600 * p, t: t + 0.1, dur: 0.02, a: 0.001, g: 0.09 });
    return 0.2;
  },
  doorBash: (s, t, p) => {
    s.thud(t, 150 * p, 70, 0.22, 0.65);
    s.noise({ t, dur: 0.1, a: 0.002, g: 0.32, filter: { type: 'bandpass', f: 600 * p, q: 1.5 } });
    return 0.3;
  },
  doorBreak: (s, t, p) => {
    s.thud(t, 120 * p, 45, 0.45, 0.85);
    s.noise({ t, dur: 0.6, a: 0.005, g: 0.45, filter: { type: 'bandpass', f: 900 * p, q: 0.8 } });
    for (let i = 0; i < 8; i++) tick(s, t + R() * 0.5, (1500 + R() * 2000) * p, 0.18, 0.03);
    s.noise({ kind: 'brown', t, dur: 0.6, a: 0.01, g: 0.38, filter: { type: 'lowpass', f: 400 } });
    return 0.9;
  },
};

/** Stingers that should briefly duck the music. */
export const DUCKING: Partial<Record<SfxName, number>> = {
  waveStart: 0.45, eliteHorn: 0.45, heroHorn: 0.3, victory: 0.25, defeat: 0.25, coreUpgrade: 0.4, evolve: 0.6,
};
