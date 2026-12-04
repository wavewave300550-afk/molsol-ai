/**
 * Procedural keyframe animator. Clips are small functions that write rotation/position
 * offsets (relative to the rest pose) for named bones; the animator cross-fades between
 * clips. Works for all three rig kinds — clips simply skip bones a rig doesn't have.
 */
import * as THREE from 'three';
import type { RigKind } from '../models';

export type ClipName =
  | 'idle' | 'run' | 'slash' | 'thrust' | 'smash' | 'shoot' | 'cast' | 'spin' | 'claw' | 'bite'
  | 'hit' | 'death' | 'victory' | 'charge' | 'stunned' | 'leap';

const BONES = [
  'body', 'hips', 'torso', 'head', 'armR', 'foreR', 'handR', 'armL', 'foreL', 'handL', 'legR', 'shinR', 'legL', 'shinL',
  'cape', 'wingL', 'wingR', 'tail', 'orbit', 'scarf', 'weaponR', 'neck', 'jaw', 'legFR', 'legFL', 'legBR', 'legBL',
  'legFR2', 'legFL2', 'legBR2', 'legBL2', 'tent0', 'tent1', 'tent2', 'tent3', 'tent4', 'tent5', 'shield',
] as const;
type BoneName = (typeof BONES)[number];
const IDX: Record<string, number> = Object.fromEntries(BONES.map((b, i) => [b, i]));
const N = BONES.length;

/** Smooth keyframe sampler: keys = [t0, v0, t1, v1, ...] with t in 0..1 */
export function kf(p: number, keys: number[]): number {
  if (p <= keys[0]) return keys[1];
  for (let i = 2; i < keys.length; i += 2) {
    if (p <= keys[i]) {
      const t0 = keys[i - 2], v0 = keys[i - 1], t1 = keys[i], v1 = keys[i + 1];
      const u = (p - t0) / Math.max(1e-6, t1 - t0);
      const s = u * u * (3 - 2 * u);
      return v0 + (v1 - v0) * s;
    }
  }
  return keys[keys.length - 1];
}

class Writer {
  buf = new Float32Array(N * 6);
  rot(b: BoneName, x: number, y = 0, z = 0) {
    const i = IDX[b] * 6;
    this.buf[i] += x; this.buf[i + 1] += y; this.buf[i + 2] += z;
  }
  pos(b: BoneName, x: number, y = 0, z = 0) {
    const i = IDX[b] * 6;
    this.buf[i + 3] += x; this.buf[i + 4] += y; this.buf[i + 5] += z;
  }
  clear() { this.buf.fill(0); }
}

interface Clip {
  dur: number;
  loop: boolean;
  impact?: number;
  /** p: normalized 0..1, t: seconds, ph: per-unit phase */
  fn: (w: Writer, p: number, t: number, ph: number) => void;
}

const TAU = Math.PI * 2;
const sin = Math.sin;

// ------------------------------------------------------------------ humanoid clips
const ambient = (w: Writer, t: number, ph: number) => {
  w.rot('cape', 0.06 * sin(t * 2.1 + ph), 0, 0.03 * sin(t * 1.3 + ph));
  w.rot('scarf', 0.15 * sin(t * 2.6 + ph), 0.1 * sin(t * 1.7), 0.12 * sin(t * 2.2 + ph));
  w.rot('wingL', 0.05 * sin(t * 1.8 + ph), 0.12 * sin(t * 1.8 + ph), 0);
  w.rot('wingR', 0.05 * sin(t * 1.8 + ph), -0.12 * sin(t * 1.8 + ph), 0);
  w.rot('tail', 0.08 * sin(t * 1.5 + ph), 0.35 * sin(t * 2.0 + ph), 0);
  w.rot('orbit', 0, t * 1.3, 0);
};

const H: Record<ClipName, Clip> = {
  idle: {
    dur: 2.4, loop: true,
    fn: (w, p, t, ph) => {
      const b = sin(p * TAU + ph);
      w.pos('body', 0, 0.018 * b, 0);
      w.rot('torso', 0.035 * b, 0.04 * sin(p * TAU * 0.5 + ph), 0);
      w.rot('head', -0.03 * b, 0.08 * sin(p * TAU * 0.5 + ph + 1), 0);
      w.rot('armR', 0.04 * b, 0, -0.05 * b);
      w.rot('armL', 0.04 * b, 0, 0.05 * b);
      w.rot('foreR', -0.06 * b);
      w.rot('foreL', -0.06 * b);
      w.rot('legR', -0.02 * b);
      w.rot('legL', -0.02 * b);
      ambient(w, t, ph);
    },
  },
  run: {
    dur: 0.5, loop: true,
    fn: (w, p, t, ph) => {
      const s = sin(p * TAU);
      w.pos('body', 0, 0.06 * Math.abs(sin(p * TAU)), 0);
      w.rot('torso', 0.22, 0.12 * s, 0);
      w.rot('legR', 0.75 * s); w.rot('shinR', Math.max(0, -s) * 0.9);
      w.rot('legL', -0.75 * s); w.rot('shinL', Math.max(0, s) * 0.9);
      w.rot('armR', -0.6 * s); w.rot('armL', 0.6 * s);
      w.rot('cape', 0.5); w.rot('scarf', 0.7);
      ambient(w, t * 2, ph);
    },
  },
  slash: {
    dur: 0.8, loop: false, impact: 0.42,
    fn: (w, p, t, ph) => {
      w.rot('armR', kf(p, [0, 0, 0.28, -2.4, 0.42, 0.7, 0.62, 0.5, 1, 0]), 0, kf(p, [0, 0, 0.28, -0.4, 0.42, 0.25, 1, 0]));
      w.rot('foreR', kf(p, [0, 0, 0.28, -0.5, 0.42, 0.6, 1, 0]));
      w.rot('torso', kf(p, [0, 0, 0.28, -0.1, 0.42, 0.25, 1, 0]), kf(p, [0, 0, 0.28, 0.55, 0.42, -0.5, 0.7, -0.3, 1, 0]));
      w.rot('armL', kf(p, [0, 0, 0.28, -0.6, 0.45, 0.3, 1, 0]), 0, kf(p, [0, 0, 0.3, 0.4, 1, 0]));
      w.pos('body', 0, kf(p, [0, 0, 0.3, 0.06, 0.45, 0, 1, 0]), kf(p, [0, 0, 0.28, -0.08, 0.42, 0.28, 0.8, 0.1, 1, 0]));
      w.rot('legR', kf(p, [0, 0, 0.42, -0.5, 1, 0])); w.rot('legL', kf(p, [0, 0, 0.42, 0.4, 1, 0]));
      w.rot('head', kf(p, [0, 0, 0.3, 0.1, 0.45, -0.1, 1, 0]));
      ambient(w, t, ph);
    },
  },
  thrust: {
    dur: 0.75, loop: false, impact: 0.45,
    fn: (w, p, t, ph) => {
      w.rot('armR', kf(p, [0, 0, 0.3, -0.4, 0.45, -1.55, 0.7, -1.3, 1, 0]), 0, kf(p, [0, 0, 0.3, -0.3, 0.45, 0.1, 1, 0]));
      w.rot('foreR', kf(p, [0, 0, 0.3, -1.2, 0.45, 0.75, 0.7, 0.5, 1, 0]));
      w.rot('torso', kf(p, [0, 0, 0.3, -0.1, 0.45, 0.2, 1, 0]), kf(p, [0, 0, 0.3, 0.5, 0.45, -0.35, 1, 0]));
      w.pos('body', 0, 0, kf(p, [0, 0, 0.3, -0.15, 0.45, 0.45, 0.75, 0.3, 1, 0]));
      w.rot('legR', kf(p, [0, 0, 0.45, -0.6, 1, 0])); w.rot('legL', kf(p, [0, 0, 0.45, 0.5, 1, 0])); w.rot('shinL', kf(p, [0, 0, 0.45, 0.4, 1, 0]));
      w.rot('armL', kf(p, [0, 0, 0.45, 0.6, 1, 0]), 0, kf(p, [0, 0, 0.45, 0.6, 1, 0]));
      ambient(w, t, ph);
    },
  },
  smash: {
    dur: 0.9, loop: false, impact: 0.5,
    fn: (w, p, t, ph) => {
      const up = [0, 0, 0.34, -2.9, 0.5, 0.15, 0.75, 0.05, 1, 0];
      w.rot('armR', kf(p, up), 0, kf(p, [0, 0, 0.34, 0.25, 0.5, 0, 1, 0]));
      w.rot('armL', kf(p, up), 0, kf(p, [0, 0, 0.34, -0.25, 0.5, 0, 1, 0]));
      w.rot('foreR', kf(p, [0, 0, 0.34, -0.4, 0.5, 0.4, 1, 0]));
      w.rot('foreL', kf(p, [0, 0, 0.34, -0.4, 0.5, 0.4, 1, 0]));
      w.rot('torso', kf(p, [0, 0, 0.34, -0.35, 0.5, 0.5, 0.8, 0.3, 1, 0]));
      w.pos('body', 0, kf(p, [0, 0, 0.3, 0.28, 0.5, -0.06, 0.7, 0, 1, 0]), kf(p, [0, 0, 0.5, 0.25, 1, 0]));
      w.rot('legR', kf(p, [0, 0, 0.3, -0.3, 0.5, -0.5, 1, 0])); w.rot('shinR', kf(p, [0, 0, 0.3, 0.6, 0.5, 0.4, 1, 0]));
      w.rot('legL', kf(p, [0, 0, 0.3, -0.2, 0.5, 0.4, 1, 0])); w.rot('shinL', kf(p, [0, 0, 0.3, 0.6, 0.5, 0.2, 1, 0]));
      ambient(w, t, ph);
    },
  },
  shoot: {
    dur: 0.85, loop: false, impact: 0.5,
    fn: (w, p, t, ph) => {
      const hold = kf(p, [0, 0, 0.25, 1, 0.8, 1, 1, 0]);
      w.rot('torso', 0, -0.7 * hold, 0);
      w.rot('head', 0, 0.6 * hold, 0);
      w.rot('armL', -1.45 * hold, 0.3 * hold, 0.3 * hold);
      w.rot('foreL', 0.75 * hold);
      w.rot('armR', kf(p, [0, 0, 0.25, -1.3, 0.48, -1.4, 0.55, -0.9, 0.8, -1.0, 1, 0]), 0, kf(p, [0, 0, 0.25, -0.4, 0.5, -0.6, 1, 0]));
      w.rot('foreR', kf(p, [0, 0, 0.25, -1.6, 0.48, -1.9, 0.55, -0.3, 1, 0]));
      w.pos('body', 0, 0, kf(p, [0, 0, 0.5, 0, 0.56, -0.1, 1, 0]));
      ambient(w, t, ph);
    },
  },
  cast: {
    dur: 0.95, loop: false, impact: 0.55,
    fn: (w, p, t, ph) => {
      const raise = kf(p, [0, 0, 0.35, 1, 0.55, 0.6, 0.8, 0.5, 1, 0]);
      const push = kf(p, [0, 0, 0.4, 0, 0.55, 1, 0.8, 0.6, 1, 0]);
      w.rot('armR', -1.9 * raise - 1.3 * push, 0, -0.5 * raise + 0.2 * push);
      w.rot('armL', -1.9 * raise - 1.3 * push, 0, 0.5 * raise - 0.2 * push);
      w.rot('foreR', 0.3 * push - 0.2 * raise);
      w.rot('foreL', 0.3 * push - 0.2 * raise);
      w.rot('torso', -0.25 * raise + 0.2 * push);
      w.rot('head', -0.25 * raise + 0.1 * push);
      w.pos('body', 0, 0.12 * raise, 0.12 * push);
      ambient(w, t * 1.5, ph);
    },
  },
  spin: {
    dur: 0.95, loop: false, impact: 0.5,
    fn: (w, p, t, ph) => {
      const spin = kf(p, [0, 0, 0.2, -0.3, 0.6, TAU, 1, TAU]);
      w.rot('body', 0, spin, 0);
      const out = kf(p, [0, 0, 0.2, 1, 0.65, 1, 1, 0]);
      w.rot('armR', -1.2 * out, 0, -0.9 * out);
      w.rot('armL', -0.6 * out, 0, 1.2 * out);
      w.rot('foreR', 0.6 * out);
      w.pos('body', 0, kf(p, [0, 0, 0.25, 0.05, 0.45, 0.45, 0.7, 0, 1, 0]), 0.2 * out);
      w.rot('legR', -0.4 * out); w.rot('legL', 0.3 * out); w.rot('shinR', 0.5 * out);
      w.rot('cape', 0.9 * out);
      ambient(w, t, ph);
    },
  },
  claw: {
    dur: 0.8, loop: false, impact: 0.45,
    fn: (w, p, t, ph) => {
      w.rot('armR', kf(p, [0, 0, 0.3, -2.3, 0.45, 0.4, 1, 0]), 0, kf(p, [0, 0, 0.3, -0.6, 0.45, 0.4, 1, 0]));
      w.rot('armL', kf(p, [0, 0, 0.3, -2.3, 0.55, 0.4, 1, 0]), 0, kf(p, [0, 0, 0.3, 0.6, 0.55, -0.4, 1, 0]));
      w.rot('torso', kf(p, [0, 0, 0.3, -0.3, 0.45, 0.4, 1, 0]));
      w.pos('body', 0, kf(p, [0, 0, 0.3, 0.15, 0.45, 0, 1, 0]), kf(p, [0, 0, 0.45, 0.3, 1, 0]));
      ambient(w, t, ph);
    },
  },
  bite: { dur: 0.8, loop: false, impact: 0.45, fn: () => {} },
  leap: {
    dur: 1.0, loop: false, impact: 0.85,
    fn: (w, p, t, ph) => {
      w.pos('body', 0, kf(p, [0, 0, 0.15, -0.1, 0.45, 5.5, 0.7, 5.8, 0.85, 0, 1, 0]), 0);
      const tuck = kf(p, [0, 0, 0.15, 1, 0.3, 0.2, 0.7, 0.6, 0.85, 1, 1, 0]);
      w.rot('legR', -0.8 * tuck); w.rot('shinR', 1.2 * tuck); w.rot('legL', -0.5 * tuck); w.rot('shinL', 1.0 * tuck);
      w.rot('armR', kf(p, [0, 0, 0.3, -2.8, 0.8, -2.6, 0.88, -1.0, 1, 0]));
      w.rot('torso', kf(p, [0, 0, 0.8, -0.2, 0.88, 0.5, 1, 0]));
      ambient(w, t, ph);
    },
  },
  hit: {
    dur: 0.45, loop: false,
    fn: (w, p, t, ph) => {
      const k = kf(p, [0, 0, 0.15, 1, 1, 0]);
      w.rot('torso', -0.4 * k, 0.15 * k, 0);
      w.rot('head', -0.35 * k);
      w.pos('body', 0, 0, -0.22 * k);
      w.rot('armR', -0.3 * k, 0, -0.35 * k);
      w.rot('armL', -0.3 * k, 0, 0.35 * k);
      ambient(w, t, ph);
    },
  },
  death: {
    dur: 1.1, loop: false,
    fn: (w, p) => {
      const k = kf(p, [0, 0, 0.25, 0.15, 0.7, 1, 1, 1]);
      w.rot('body', -1.45 * kf(p, [0, 0, 0.25, 0, 0.75, 1, 0.85, 0.94, 1, 1]), 0, 0.1 * k);
      w.pos('body', 0, -0.05 * k, -0.15 * k);
      w.rot('head', -0.4 * k);
      w.rot('armR', -1.0 * k, 0, -0.8 * k);
      w.rot('armL', -1.0 * k, 0, 0.8 * k);
      w.rot('legR', -0.25 * k); w.rot('legL', 0.2 * k);
    },
  },
  victory: {
    dur: 1.2, loop: true,
    fn: (w, p, t, ph) => {
      const hop = Math.abs(sin(p * TAU));
      w.pos('body', 0, 0.16 * hop, 0);
      w.rot('armR', -2.8, 0, -0.2);
      w.rot('foreR', 0.6);
      w.rot('armL', 0.1, 0, 0.5 + 0.2 * hop);
      w.rot('head', -0.2, 0, 0);
      w.rot('torso', -0.1 * hop);
      ambient(w, t, ph);
    },
  },
  charge: {
    dur: 1.0, loop: true,
    fn: (w, p, t, ph) => {
      const s = sin(p * TAU);
      w.pos('body', 0.01 * sin(t * 40), 0.12 + 0.03 * s, 0);
      w.rot('armR', -1.0, 0, -0.9);
      w.rot('armL', -1.0, 0, 0.9);
      w.rot('foreR', 0.5); w.rot('foreL', 0.5);
      w.rot('torso', -0.22 + 0.03 * s);
      w.rot('head', -0.3);
      w.rot('legR', 0.15, 0, -0.1); w.rot('legL', 0.15, 0, 0.1);
      w.rot('cape', 0.6 + 0.2 * s); w.rot('scarf', 0.9 + 0.2 * s);
      w.rot('wingL', -0.2, 0.5, 0); w.rot('wingR', -0.2, -0.5, 0);
      ambient(w, t * 3, ph);
    },
  },
  stunned: {
    dur: 1.6, loop: true,
    fn: (w, p, t, ph) => {
      w.rot('head', 0.25, 0, 0.25 * sin(p * TAU));
      w.rot('torso', 0.25, 0, 0.1 * sin(p * TAU + 1));
      w.rot('armR', 0.2); w.rot('armL', 0.2);
      ambient(w, t, ph);
    },
  },
};
H.bite = H.thrust;

// ------------------------------------------------------------------ quadruped clips
const qLegs = (w: Writer, s: number, amt: number) => {
  w.rot('legFR', amt * s); w.rot('legBL', amt * s);
  w.rot('legFL', -amt * s); w.rot('legBR', -amt * s);
  w.rot('legFR2', -Math.max(0, s) * amt); w.rot('legFL2', -Math.max(0, -s) * amt);
};
const qAmb = (w: Writer, t: number, ph: number) => {
  w.rot('tail', 0.1 * sin(t * 2 + ph), 0.4 * sin(t * 3 + ph), 0);
  w.rot('wingL', 0, 0, 0.15 * sin(t * 1.6 + ph));
  w.rot('wingR', 0, 0, -0.15 * sin(t * 1.6 + ph));
};
const Q: Partial<Record<ClipName, Clip>> = {
  idle: {
    dur: 2.2, loop: true,
    fn: (w, p, t, ph) => {
      const b = sin(p * TAU + ph);
      w.rot('torso', 0.02 * b);
      w.rot('neck', 0.05 * b, 0.1 * sin(p * TAU * 0.5 + ph));
      w.rot('head', -0.04 * b);
      w.rot('jaw', 0.05 + 0.05 * b);
      qAmb(w, t, ph);
    },
  },
  run: { dur: 0.45, loop: true, fn: (w, p, t, ph) => { qLegs(w, sin(p * TAU), 0.7); w.pos('body', 0, 0.06 * Math.abs(sin(p * TAU)), 0); qAmb(w, t * 2, ph); } },
  bite: {
    dur: 0.8, loop: false, impact: 0.45,
    fn: (w, p, t, ph) => {
      w.rot('torso', kf(p, [0, 0, 0.3, -0.25, 0.45, 0.2, 1, 0]));
      w.rot('neck', kf(p, [0, 0, 0.3, -0.5, 0.45, 0.45, 1, 0]));
      w.rot('jaw', kf(p, [0, 0, 0.3, 0.7, 0.42, 0.75, 0.48, 0, 1, 0]));
      w.pos('body', 0, kf(p, [0, 0, 0.3, 0.1, 0.45, 0, 1, 0]), kf(p, [0, 0, 0.3, -0.15, 0.45, 0.55, 0.8, 0.2, 1, 0]));
      qLegs(w, kf(p, [0, 0, 0.3, -1, 0.45, 1, 1, 0]), 0.4);
      qAmb(w, t, ph);
    },
  },
  claw: {
    dur: 0.9, loop: false, impact: 0.5,
    fn: (w, p, t, ph) => {
      const rear = kf(p, [0, 0, 0.35, 1, 0.5, -0.2, 1, 0]);
      w.rot('torso', -0.6 * rear);
      w.rot('legFR', -1.3 * rear); w.rot('legFL', -1.3 * rear);
      w.rot('neck', -0.3 * rear);
      w.pos('body', 0, 0.3 * Math.max(0, rear), kf(p, [0, 0, 0.5, 0.4, 1, 0]));
      w.rot('jaw', 0.5 * Math.max(0, rear));
      qAmb(w, t, ph);
    },
  },
  cast: {
    dur: 1.0, loop: false, impact: 0.55,
    fn: (w, p, t, ph) => {
      const k = kf(p, [0, 0, 0.35, 1, 0.8, 1, 1, 0]);
      w.rot('neck', -0.6 * k, 0, 0.03 * sin(t * 50) * k);
      w.rot('head', -0.4 * k);
      w.rot('jaw', 0.8 * k);
      w.rot('torso', -0.15 * k);
      w.rot('wingL', 0, 0, 0.6 * k); w.rot('wingR', 0, 0, -0.6 * k);
      qAmb(w, t, ph);
    },
  },
  hit: {
    dur: 0.45, loop: false,
    fn: (w, p, t, ph) => {
      const k = kf(p, [0, 0, 0.15, 1, 1, 0]);
      w.rot('torso', -0.2 * k, 0, 0.1 * k); w.rot('neck', -0.4 * k); w.pos('body', 0, 0, -0.25 * k);
      qAmb(w, t, ph);
    },
  },
  death: {
    dur: 1.1, loop: false,
    fn: (w, p) => {
      const k = kf(p, [0, 0, 0.2, 0.1, 0.7, 1, 1, 1]);
      w.rot('body', 0, 0, 1.45 * k);
      w.pos('body', 0, 0.1 * k, 0);
      w.rot('neck', 0.4 * k);
      w.rot('legFR', -0.5 * k); w.rot('legBR', 0.5 * k);
    },
  },
  victory: {
    dur: 1.4, loop: true,
    fn: (w, p, t, ph) => {
      w.rot('neck', -0.7, 0, 0); w.rot('head', -0.5); w.rot('jaw', 0.5 + 0.2 * sin(p * TAU));
      w.pos('body', 0, 0.05 * Math.abs(sin(p * TAU)), 0);
      qAmb(w, t, ph);
    },
  },
};

// ------------------------------------------------------------------ floater clips
const fAmb = (w: Writer, t: number, ph: number) => {
  for (let i = 0; i < 6; i++) w.rot(`tent${i}` as BoneName, 0.25 * sin(t * 2 + i + ph), 0, 0.2 * sin(t * 1.6 + i * 2 + ph));
};
const F: Partial<Record<ClipName, Clip>> = {
  idle: {
    dur: 3, loop: true,
    fn: (w, p, t, ph) => {
      w.pos('body', 0, 0.12 * sin(p * TAU + ph), 0);
      w.rot('torso', 0.05 * sin(t * 1.3 + ph), 0.25 * sin(t * 0.7 + ph), 0);
      fAmb(w, t, ph);
    },
  },
  run: { dur: 0.5, loop: true, fn: (w, p, t, ph) => { w.rot('torso', 0.3); w.pos('body', 0, 0.1 * sin(p * TAU), 0); fAmb(w, t * 2, ph); } },
  cast: {
    dur: 0.9, loop: false, impact: 0.55,
    fn: (w, p, t, ph) => {
      w.pos('body', 0, kf(p, [0, 0, 0.35, 0.35, 0.55, 0.1, 1, 0]), kf(p, [0, 0, 0.35, -0.2, 0.55, 0.35, 1, 0]));
      w.rot('torso', kf(p, [0, 0, 0.35, -0.4, 0.55, 0.3, 1, 0]));
      fAmb(w, t * 2.5, ph);
    },
  },
  bite: {
    dur: 0.8, loop: false, impact: 0.45,
    fn: (w, p, t, ph) => {
      w.pos('body', 0, 0, kf(p, [0, 0, 0.3, -0.2, 0.45, 0.6, 1, 0]));
      w.rot('torso', kf(p, [0, 0, 0.3, -0.3, 0.45, 0.4, 1, 0]));
      fAmb(w, t * 2, ph);
    },
  },
  hit: { dur: 0.45, loop: false, fn: (w, p, t, ph) => { const k = kf(p, [0, 0, 0.15, 1, 1, 0]); w.pos('body', 0, 0.1 * k, -0.3 * k); w.rot('torso', -0.4 * k); fAmb(w, t, ph); } },
  death: { dur: 1.1, loop: false, fn: (w, p) => { const k = kf(p, [0, 0, 1, 1]); w.pos('body', 0, -0.9 * k, 0); w.rot('torso', 0.8 * k, 2 * k, 0); } },
  victory: { dur: 1.2, loop: true, fn: (w, p, t, ph) => { w.pos('body', 0, 0.25 * Math.abs(sin(p * TAU)), 0); w.rot('torso', 0, p * TAU, 0); fAmb(w, t, ph); } },
};

const MAP_Q: Partial<Record<ClipName, ClipName>> = { slash: 'bite', thrust: 'bite', smash: 'claw', shoot: 'bite', spin: 'claw', charge: 'cast', stunned: 'idle', leap: 'claw' };
const MAP_F: Partial<Record<ClipName, ClipName>> = { slash: 'bite', thrust: 'bite', smash: 'bite', shoot: 'cast', spin: 'cast', claw: 'bite', charge: 'cast', stunned: 'idle', leap: 'cast' };

function clipFor(kind: RigKind, name: ClipName): Clip {
  if (kind === 'quadruped') return Q[name] ?? Q[MAP_Q[name] ?? 'idle']!;
  if (kind === 'floater') return F[name] ?? F[MAP_F[name] ?? 'idle']!;
  return H[name];
}

export function clipImpact(kind: RigKind, name: ClipName): number {
  const c = clipFor(kind, name);
  return (c.impact ?? 0.5) * c.dur;
}
export function clipDuration(kind: RigKind, name: ClipName): number {
  return clipFor(kind, name).dur;
}

interface Playing {
  name: ClipName;
  clip: Clip;
  t: number;
  onImpact?: () => void;
  onEnd?: () => void;
  impacted: boolean;
}

export class Animator {
  private bones: (THREE.Object3D | null)[];
  private rest = new Float32Array(N * 6);
  private a = new Writer();
  private b = new Writer();
  private cur: Playing;
  private prev: Playing | null = null;
  private blend = 1;
  private blendDur = 0.15;
  private phase = Math.random() * TAU;
  speed = 1;

  constructor(bones: Record<string, THREE.Object3D>, private kind: RigKind) {
    this.bones = BONES.map((n) => bones[n] ?? null);
    this.bones.forEach((bn, i) => {
      if (!bn) return;
      this.rest.set([bn.rotation.x, bn.rotation.y, bn.rotation.z, bn.position.x, bn.position.y, bn.position.z], i * 6);
    });
    this.cur = { name: 'idle', clip: clipFor(kind, 'idle'), t: Math.random() * 2, impacted: true };
  }

  get current(): ClipName { return this.cur.name; }

  /** Play a clip; returns a promise resolved at the end (non-looping) and calls onImpact at the hit frame. */
  play(name: ClipName, opts: { onImpact?: () => void; fade?: number; restart?: boolean } = {}): Promise<void> {
    if (this.cur.name === name && this.cur.clip.loop && !opts.restart) return Promise.resolve();
    // finish pending callbacks of an interrupted clip
    if (!this.cur.impacted) { this.cur.impacted = true; this.cur.onImpact?.(); }
    this.cur.onEnd?.();
    this.prev = this.cur;
    this.blend = 0;
    this.blendDur = opts.fade ?? 0.12;
    return new Promise((resolve) => {
      this.cur = { name, clip: clipFor(this.kind, name), t: 0, onImpact: opts.onImpact, onEnd: resolve, impacted: !opts.onImpact };
      if (this.cur.clip.loop) {
        this.cur.onEnd = undefined;
        resolve();
      }
    });
  }

  update(dt: number): void {
    dt *= this.speed;
    const c = this.cur;
    c.t += dt;
    const dur = c.clip.dur;
    let p = c.t / dur;
    if (c.clip.loop) p = p % 1;
    else if (p >= 1) p = 1;
    if (!c.impacted && c.clip.impact !== undefined && p >= c.clip.impact) {
      c.impacted = true;
      c.onImpact?.();
    }
    this.a.clear();
    c.clip.fn(this.a, p, c.t, this.phase);
    if (!c.clip.loop && c.t >= dur && c.onEnd) {
      const end = c.onEnd;
      c.onEnd = undefined;
      end();
      if (c.name !== 'death' && this.cur === c) {
        // return to idle automatically
        void this.play('idle', { fade: 0.2 });
      }
    }
    let out = this.a.buf;
    if (this.prev && this.blend < 1) {
      this.blend = Math.min(1, this.blend + dt / this.blendDur);
      const pp = this.prev;
      pp.t += dt;
      let q = pp.t / pp.clip.dur;
      q = pp.clip.loop ? q % 1 : Math.min(1, q);
      this.b.clear();
      pp.clip.fn(this.b, q, pp.t, this.phase);
      const w = this.blend;
      const bb = this.b.buf;
      for (let i = 0; i < out.length; i++) bb[i] = bb[i] * (1 - w) + out[i] * w;
      out = bb;
      if (this.blend >= 1) this.prev = null;
    }
    for (let i = 0; i < N; i++) {
      const bn = this.bones[i];
      if (!bn) continue;
      const o = i * 6;
      bn.rotation.set(this.rest[o] + out[o], this.rest[o + 1] + out[o + 1], this.rest[o + 2] + out[o + 2]);
      bn.position.set(this.rest[o + 3] + out[o + 3], this.rest[o + 4] + out[o + 4], this.rest[o + 5] + out[o + 5]);
    }
  }
}
