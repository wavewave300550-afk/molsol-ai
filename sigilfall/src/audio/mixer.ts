/**
 * Master signal chain:
 *
 *   music parts ─► musicDry ─► duck ──┐
 *               ─► musicHall/Room ─┐  │
 *   sfx voices  ─► sfxDry ─────────┼──┤
 *               ─► sfxHall/Room ───┤  │
 *                                  ▼  ▼
 *        hall (2.8 s) / room (0.9 s) convolvers ─► master ─► 24 Hz highpass ─► glue compressor
 *        ─► air shelf ─► brickwall limiter (fast DynamicsCompressor) ─► soft clipper ─► out
 *
 * Both impulse responses are generated procedurally (stereo decorrelated noise with
 * frequency-dependent decay and early reflections), once per context.
 */
import { clamp, gainNode, softClipCurve } from './synth';

export interface Mixer {
  ctx: BaseAudioContext;
  musicDry: GainNode;
  musicHall: GainNode;
  musicRoom: GainNode;
  sfxDry: GainNode;
  sfxHall: GainNode;
  sfxRoom: GainNode;
  setMusicVolume(v: number): void;
  setSfxVolume(v: number): void;
  /** Duck the music (incl. its reverb sends) to `level` (linear) from `t` for `hold` seconds. */
  duck(level: number, t: number, hold: number): void;
}

/** Internal scaling so that music sits under the SFX at the default volumes. */
export const MUSIC_SCALE = 0.56;
export const SFX_SCALE = 1.0;
const MASTER_GAIN = 0.72;
const HALL_RETURN = 0.42;
const ROOM_RETURN = 0.36;

interface IrSpec {
  seconds: number;
  /** RT60 of the low band / high band (s) */
  rtLow: number;
  rtHigh: number;
  pre: number;
  /** onset build-up time (s) */
  build: number;
  /** early reflections [time s, gain] per channel */
  early: [number, number][][];
  /** crossover of the two decay bands (one-pole coefficient) */
  xover: number;
}

const HALL: IrSpec = {
  seconds: 2.8,
  rtLow: 2.5,
  rtHigh: 1.15,
  pre: 0.021,
  build: 0.045,
  xover: 0.09,
  early: [
    [
      [0.011, 0.5],
      [0.023, -0.38],
      [0.037, 0.3],
      [0.052, -0.24],
      [0.071, 0.18],
    ],
    [
      [0.014, 0.48],
      [0.027, -0.36],
      [0.041, 0.28],
      [0.059, -0.22],
      [0.078, 0.17],
    ],
  ],
};

const ROOM: IrSpec = {
  seconds: 0.9,
  rtLow: 0.62,
  rtHigh: 0.34,
  pre: 0.004,
  build: 0.008,
  xover: 0.16,
  early: [
    [
      [0.0031, 0.7],
      [0.0072, -0.5],
      [0.0113, 0.42],
      [0.0167, -0.33],
      [0.0229, 0.26],
      [0.031, -0.2],
    ],
    [
      [0.0043, 0.66],
      [0.0089, -0.48],
      [0.0131, 0.4],
      [0.0188, -0.3],
      [0.0247, 0.24],
      [0.0335, -0.18],
    ],
  ],
};

/** Generates a stereo impulse response: two-band exponential decay + early reflections, unit energy. */
export function makeImpulse(ctx: BaseAudioContext, spec: IrSpec): AudioBuffer {
  const sr = ctx.sampleRate;
  const len = Math.max(2, Math.floor(sr * spec.seconds));
  const buf = ctx.createBuffer(2, len, sr);
  const pre = Math.floor(sr * spec.pre);
  const kLow = -6.9078 / (spec.rtLow * sr);
  const kHigh = -6.9078 / (spec.rtHigh * sr);
  const build = Math.max(1, Math.floor(sr * spec.build));
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c);
    let lp = 0;
    let air = 0;
    let energy = 0;
    for (let i = pre; i < len; i++) {
      const n = i - pre;
      const w = Math.random() * 2 - 1;
      lp += spec.xover * (w - lp);
      const hi = w - lp;
      let x = lp * 2.2 * Math.exp(kLow * n) + hi * Math.exp(kHigh * n);
      // air absorption: progressively darker late tail
      const frac = n / (len - pre);
      const k = 0.85 - 0.6 * frac;
      air += k * (x - air);
      x = air;
      // smooth density build-up and a fade at the very end
      if (n < build) x *= n / build;
      if (i > len - 256) x *= (len - i) / 256;
      d[i] = x;
    }
    for (const [tt, gv] of spec.early[c]) {
      const i = Math.floor(sr * tt);
      // tiny 3-tap smeared reflection (less clicky than a single impulse)
      if (i + 2 < len) {
        d[i] += gv * 0.5;
        d[i + 1] += gv * 0.3;
        d[i + 2] += gv * 0.15;
      }
    }
    for (let i = 0; i < len; i++) energy += d[i] * d[i];
    const s = energy > 0 ? 1 / Math.sqrt(energy) : 1;
    for (let i = 0; i < len; i++) d[i] *= s;
  }
  return buf;
}

const irCache = new WeakMap<BaseAudioContext, { hall: AudioBuffer; room: AudioBuffer }>();
function impulses(ctx: BaseAudioContext): { hall: AudioBuffer; room: AudioBuffer } {
  let v = irCache.get(ctx);
  if (!v) {
    v = { hall: makeImpulse(ctx, HALL), room: makeImpulse(ctx, ROOM) };
    irCache.set(ctx, v);
  }
  return v;
}

function biquad(ctx: BaseAudioContext, type: BiquadFilterType, f: number, q = 0.7, gain = 0): BiquadFilterNode {
  const b = ctx.createBiquadFilter();
  b.type = type;
  b.frequency.value = f;
  b.Q.value = q;
  b.gain.value = gain;
  return b;
}

function convolver(ctx: BaseAudioContext, ir: AudioBuffer): ConvolverNode {
  const c = ctx.createConvolver();
  c.normalize = false;
  c.buffer = ir;
  return c;
}

export function createMixer(ctx: BaseAudioContext, musicVolume: number, sfxVolume: number, dest?: AudioNode): Mixer {
  // ---- master chain (built back to front)
  const clip = ctx.createWaveShaper();
  clip.curve = softClipCurve();
  clip.connect(dest ?? ctx.destination);

  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -2.5;
  limiter.knee.value = 0;
  limiter.ratio.value = 20;
  limiter.attack.value = 0.001;
  limiter.release.value = 0.1;
  limiter.connect(clip);

  const air = biquad(ctx, 'highshelf', 9500, 0.7, 2.5);
  air.connect(limiter);
  const presence = biquad(ctx, 'peaking', 2800, 0.6, 0.8);
  presence.connect(air);

  const glue = ctx.createDynamicsCompressor();
  glue.threshold.value = -20;
  glue.knee.value = 14;
  glue.ratio.value = 2.2;
  glue.attack.value = 0.015;
  glue.release.value = 0.24;
  glue.connect(presence);

  const hp = biquad(ctx, 'highpass', 24, 0.7);
  hp.connect(glue);

  const master = gainNode(ctx, MASTER_GAIN);
  master.connect(hp);

  // ---- reverbs
  const ir = impulses(ctx);
  const hallIn = biquad(ctx, 'highpass', 220, 0.6);
  const hallDamp = biquad(ctx, 'lowpass', 8500, 0.5);
  const hall = convolver(ctx, ir.hall);
  const hallOut = gainNode(ctx, HALL_RETURN);
  hallIn.connect(hallDamp);
  hallDamp.connect(hall);
  hall.connect(hallOut);
  hallOut.connect(master);

  const roomIn = biquad(ctx, 'highpass', 160, 0.6);
  const room = convolver(ctx, ir.room);
  const roomOut = gainNode(ctx, ROOM_RETURN);
  roomIn.connect(room);
  room.connect(roomOut);
  roomOut.connect(master);

  // ---- music / sfx input buses
  const mv = clamp(musicVolume, 0, 1) * MUSIC_SCALE;
  const sv = clamp(sfxVolume, 0, 1) * SFX_SCALE;
  const musicDry = gainNode(ctx, mv);
  const musicHall = gainNode(ctx, mv);
  const musicRoom = gainNode(ctx, mv);
  const duckDry = gainNode(ctx, 1);
  const duckWet = gainNode(ctx, 1);
  musicDry.connect(duckDry);
  duckDry.connect(master);
  musicHall.connect(duckWet);
  musicRoom.connect(roomIn);
  duckWet.connect(hallIn);

  const sfxDry = gainNode(ctx, sv);
  const sfxHall = gainNode(ctx, sv);
  const sfxRoom = gainNode(ctx, sv);
  sfxDry.connect(master);
  sfxHall.connect(hallIn);
  sfxRoom.connect(roomIn);

  const smooth = (g: GainNode, v: number): void => {
    const now = ctx.currentTime;
    g.gain.cancelScheduledValues(now);
    g.gain.setTargetAtTime(v, now, 0.04);
  };
  let duckUntil = -1;
  let duckLevel = 1;
  return {
    ctx,
    musicDry,
    musicHall,
    musicRoom,
    sfxDry,
    sfxHall,
    sfxRoom,
    setMusicVolume(v) {
      const x = clamp(v, 0, 1) * MUSIC_SCALE;
      for (const g of [musicDry, musicHall, musicRoom]) smooth(g, x);
    },
    setSfxVolume(v) {
      const x = clamp(v, 0, 1) * SFX_SCALE;
      for (const g of [sfxDry, sfxHall, sfxRoom]) smooth(g, x);
    },
    duck(level, t, hold) {
      const lv = clamp(level, 0.05, 1);
      const now = ctx.currentTime;
      const start = Math.max(t, now);
      const ducked = duckUntil > start;
      // a deeper / longer duck wins; never make an active duck shallower
      const target = ducked ? Math.min(lv, duckLevel) : lv;
      const until = Math.max(duckUntil, start + hold);
      duckLevel = target;
      duckUntil = until;
      for (const g of [duckDry, duckWet]) {
        const p = g.gain;
        p.cancelScheduledValues(start);
        p.setTargetAtTime(target, start, 0.025);
        p.setTargetAtTime(1, until, 0.35);
      }
    },
  };
}
