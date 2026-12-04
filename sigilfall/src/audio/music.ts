/**
 * Procedural music engine: compiles the hand-written song data in songs.ts into per-step event
 * lists, then plays them with a lookahead scheduler (one setInterval at ~40 ms that schedules
 * ~0.3 s ahead on the AudioContext clock: no timer per note). Tracks may have an intro that is
 * played once, then the body loops seamlessly; switching tracks crossfades.
 *
 * Every part gets a persistent chain: [shared instrument fx] → level → [stereo widener | pan]
 * → song out, plus hall / room reverb sends, and a shared vibrato LFO for sustained voices.
 */
import type { MusicTrack } from './audio';
import { CHORD_INST, INST_FX, NOTE_INST, PART_FX, sampleKeyFor, type ChordInst, type InstName, type NoteInst } from './instruments';
import type { Mixer } from './mixer';
import { missingCount, prewarm } from './samples';
import { SONGS, type PartDef, type SongDef } from './songs';
import { type Bus, clamp, gainNode } from './synth';

// ---------------------------------------------------------------------------------------------
// Parsing

interface Chord {
  key: string;
  root: number;
  /** chord tones (pitch classes relative to root) in voicing order */
  tones: number[];
  /** sorted, unique relative pitch classes for arpeggio ladders */
  ladder: number[];
  third: number;
  fifth: number;
  seventh: number;
  bass: number;
}

const PC: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const QUAL: Record<string, number[]> = {
  '': [0, 4, 7],
  m: [0, 3, 7],
  '7': [0, 4, 7, 10],
  maj7: [0, 4, 7, 11],
  m7: [0, 3, 7, 10],
  sus2: [0, 2, 7],
  sus4: [0, 5, 7],
  '7sus4': [0, 5, 7, 10],
  add9: [0, 4, 7, 14],
  madd9: [0, 3, 7, 14],
  dim: [0, 3, 6],
  m7b5: [0, 3, 6, 10],
  aug: [0, 4, 8],
  '6': [0, 4, 7, 9],
  m6: [0, 3, 7, 9],
  '5': [0, 7],
  '9': [0, 4, 7, 10, 14],
  maj9: [0, 4, 7, 11, 14],
  m9: [0, 3, 7, 10, 14],
};

const acc = (s: string | undefined): number => (s === '#' ? 1 : s === 'b' ? -1 : 0);
const mod12 = (n: number): number => ((n % 12) + 12) % 12;

export function parsePitch(s: string): number | null {
  const m = /^([A-G])(#|b)?(-?\d)$/.exec(s);
  if (!m) return null;
  return 12 * (parseInt(m[3], 10) + 1) + PC[m[1]] + acc(m[2]);
}

function parseChord(s: string): Chord | null {
  const m = /^([A-G])(#|b)?([^/]*)(?:\/([A-G])(#|b)?)?$/.exec(s);
  if (!m) return null;
  const q = QUAL[m[3]];
  if (!q) return null;
  const root = mod12(PC[m[1]] + acc(m[2]));
  const tones = q.map(mod12);
  const find = (cands: number[], dflt: number): number => cands.find((c) => q.includes(c)) ?? dflt;
  return {
    key: s,
    root,
    tones,
    ladder: [...new Set(tones)].sort((a, b) => a - b),
    third: find([4, 3, 5, 2], 4),
    fifth: find([7, 6, 8], 7),
    seventh: find([10, 11, 9], 10),
    bass: m[4] ? mod12(PC[m[4]] + acc(m[5])) : root,
  };
}

/** midi with pitch class `pc` at or above `o` */
const above = (o: number, pc: number): number => o + mod12(pc - o);
/** midi with pitch class `pc` nearest to `o` */
const near = (o: number, pc: number): number => {
  const m = above(o, pc);
  return m - o > 6 ? m - 12 : m;
};

function voiceChord(c: Chord, lo: number, hi: number, prev: number[] | null, n: number): number[] {
  const pcs = c.tones.map((x) => mod12(x + c.root));
  const count = n || Math.max(3, Math.min(4, pcs.length));
  let best: number[] = [];
  let bestScore = Infinity;
  for (let r = 0; r < pcs.length; r++) {
    const v: number[] = [];
    for (let i = 0; i < count; i++) {
      const pc = pcs[(r + i) % pcs.length];
      v.push(i === 0 ? above(lo, pc) : above(v[i - 1] + 1, pc));
    }
    let score = Math.max(0, v[v.length - 1] - hi) * 4;
    if (prev && prev.length) score += v.reduce((s, x, i) => s + Math.abs(x - prev[Math.min(i, prev.length - 1)]), 0);
    else score += v[0] - lo;
    if (score < bestScore) {
      bestScore = score;
      best = v;
    }
  }
  return best;
}

function bassNote(c: Chord, tk: string, oct: number): number | null {
  const base = above(oct, c.bass);
  const root = above(oct, c.root);
  switch (tk) {
    case 'R':
      return base;
    case 'O':
      return base + 12;
    case 'F': {
      const f = root + c.fifth;
      return f - 12 >= oct ? f - 12 : f;
    }
    case 'T':
      return root + c.third;
    case 'L':
      return root + c.fifth - 12;
    case 'S':
      return root + c.seventh;
    default:
      return null;
  }
}

function gridTokens(s: string): string[] {
  const t = s.trim();
  if (!/\s/.test(t)) return t.split('');
  const out: string[] = [];
  for (const tok of t.split(/\s+/)) {
    const m = /^(.+)\*(\d+)$/.exec(tok);
    if (m) for (let i = 0; i < parseInt(m[2], 10); i++) out.push(m[1]);
    else out.push(tok);
  }
  return out;
}

const DRUM_VEL: Record<string, number> = { x: 0.78, X: 1, o: 0.45 };
const hash = (n: number): number => {
  const x = Math.sin(n * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
};

/** per-bar dynamics digit → velocity scale ('.' = silent) */
const dynScale = (ch: string | undefined): number => {
  if (ch === undefined) return 1;
  if (ch === '.') return 0;
  const d = parseInt(ch, 10);
  return Number.isFinite(d) ? 0.3 + 0.7 * (d / 9) : 1;
};

// ---------------------------------------------------------------------------------------------
// Compilation

export interface Ev {
  p: number;
  ms: number[];
  len: number;
  vel: number;
  dt: number;
}

export interface CompiledSong {
  name: string;
  stepDur: number;
  stepsPerBar: number;
  bars: number;
  totalSteps: number;
  /** step the loop returns to (end of the intro) */
  loopStep: number;
  /** full length (intro + body) in seconds */
  duration: number;
  /** loop body length in seconds */
  loopDuration: number;
  gain: number;
  parts: PartDef[];
  events: Ev[][];
  sampleKeys: string[];
  errors: string[];
}

const isChordInst = (n: string): n is ChordInst => n in CHORD_INST;

export function compileSong(name: string, def: SongDef): CompiledSong {
  const errors: string[] = [];
  const spb = def.beatsPerBar * def.stepsPerBeat;
  const stepDur = 60 / def.bpm / def.stepsPerBeat;
  const barStrs = def.chords
    .split('|')
    .map((s) => s.trim())
    .filter((s, i, a) => s.length > 0 || i < a.length - 1);
  const bars = barStrs.length;
  const total = bars * spb;
  const intro = clamp(Math.round(def.intro ?? 0), 0, Math.max(0, bars - 1));
  const fallback = parseChord('C') as Chord;
  const chordAt: Chord[] = new Array<Chord>(total).fill(fallback);
  barStrs.forEach((bs, bi) => {
    const toks = bs.split(/\s+/).filter(Boolean);
    if (!toks.length) errors.push(`${name}: empty chord bar ${bi + 1}`);
    toks.forEach((tk, k) => {
      const c = parseChord(tk);
      if (!c) errors.push(`${name}: bad chord "${tk}" in bar ${bi + 1}`);
      const s0 = bi * spb + Math.round((k * spb) / toks.length);
      const s1 = bi * spb + Math.round(((k + 1) * spb) / toks.length);
      for (let s = s0; s < s1; s++) chordAt[s] = c ?? fallback;
    });
  });

  const events: Ev[][] = Array.from({ length: total }, () => []);
  const keys = new Set<string>();
  const add = (pos: number, e: Omit<Ev, 'dt'>, human: boolean, dyn: number): Ev | null => {
    const wrapped = ((pos % total) + total) % total;
    const step = Math.floor(wrapped + 1e-6);
    const frac = Math.max(0, wrapped - step);
    const h = human ? hash(step * 31 + e.p * 7) * 0.008 : 0;
    const vel = clamp(e.vel * dyn * (human ? 0.94 + hash(step * 13 + e.p) * 0.1 : 1), 0, 1.1);
    if (vel <= 0) return null;
    const ev: Ev = { ...e, vel, dt: frac * stepDur + h };
    events[step].push(ev);
    return ev;
  };

  def.parts.forEach((p, pi) => {
    const label = `${name}#${pi}(${p.inst})`;
    if (!(p.inst in NOTE_INST) && !isChordInst(p.inst)) errors.push(`${label}: unknown instrument`);
    let mask: boolean[] = new Array<boolean>(bars).fill(true);
    if (p.bars) {
      const s = p.bars.replace(/\s+/g, '');
      if (!s.length || bars % s.length !== 0) errors.push(`${label}: bar mask length ${s.length} does not fit ${bars} bars`);
      mask = mask.map((_, i) => s[i % Math.max(1, s.length)] === 'x');
    }
    // dyn is indexed per bar; for melodies it counts from the part's own start bar (`at`)
    let dyn: string | null = null;
    const dynFrom = p.mode === 'mel' ? (p.at ?? 0) : 0;
    if (p.dyn) {
      dyn = p.dyn.replace(/\s+/g, '');
      if (!dyn.length || (p.mode !== 'mel' && bars % dyn.length !== 0)) errors.push(`${label}: dyn length ${dyn.length} does not fit ${bars} bars`);
      if (/[^0-9.]/.test(dyn)) errors.push(`${label}: dyn may only contain digits and '.'`);
    }
    const dynAt = (pos: number): number => {
      const bar = Math.floor(pos / spb) % bars;
      const k = dyn ? (((bar - dynFrom) % dyn.length) + dyn.length) % dyn.length : 0;
      return (mask[bar] ? 1 : 0) * (dyn ? dynScale(dyn[k]) : 1) * (p.vel ?? 1);
    };
    const tr = p.transpose ?? 0;
    const push = (pos: number, e: Omit<Ev, 'dt'>, human: boolean): Ev | null => {
      for (const m of e.ms) {
        const k = sampleKeyFor(p.inst, m);
        if (k) keys.add(k);
      }
      return add(pos, e, human, dynAt(pos));
    };

    if (p.mode === 'mel') {
      if (!p.notes) return void errors.push(`${label}: missing notes`);
      let pos = (p.at ?? 0) * spb;
      let barStart = pos;
      let last = 4;
      let lastEv: { len: number } | null = null;
      // pitch centre of the line for contour-following dynamics
      const all = [...p.notes.matchAll(/([A-G][#b]?-?\d)/g)].map((x) => parsePitch(x[1]) ?? 60);
      const centre = all.length ? all.reduce((a, b) => a + b, 0) / all.length : 60;
      for (const tok of p.notes.replace(/\|/g, ' | ').trim().split(/\s+/)) {
        if (tok === '|') {
          const n = pos - barStart;
          if (n <= 0 || n % spb !== 0) errors.push(`${label}: bar ending at step ${pos} has ${n} steps (expected ${spb})`);
          barStart = pos;
          continue;
        }
        const m = /^([^:!]+)(?::(\d+(?:\.\d+)?))?(!)?$/.exec(tok);
        if (!m) {
          errors.push(`${label}: bad token "${tok}"`);
          continue;
        }
        const len = m[2] ? parseFloat(m[2]) : last;
        last = len;
        if (m[1] === 'r') {
          lastEv = null;
        } else if (m[1] === '_') {
          if (lastEv) lastEv.len += len;
        } else {
          const ms = m[1].split('+').map(parsePitch);
          if (ms.some((x) => x === null)) errors.push(`${label}: bad pitch "${tok}"`);
          else if (pos < total) {
            const inBar = pos % spb;
            const beat = inBar % def.stepsPerBeat === 0;
            const contour = clamp(((ms[0] as number) - centre) / 12, -1, 1) * 0.08;
            const vel =
              0.76 + (inBar === 0 ? 0.08 : beat ? 0.04 : 0) + (len >= def.stepsPerBeat * 2 ? 0.04 : len < def.stepsPerBeat * 0.5 ? -0.05 : 0) + contour + (m[3] ? 0.12 : 0);
            // ties (`_`) extend the event pushed here
            lastEv = push(pos, { p: pi, ms: (ms as number[]).map((x) => x + tr), len, vel }, true);
          }
        }
        pos += len;
      }
      if (pos > total) errors.push(`${label}: melody runs ${pos - total} steps past the loop end`);
      if (pos !== barStart) errors.push(`${label}: last bar is incomplete`);
      return;
    }

    if (p.mode === 'hold') {
      const [lo, hi] = p.range ?? [52, 72];
      let start = -1;
      let cur: Chord | null = null;
      let prev: number[] | null = null;
      const flush = (end: number): void => {
        if (start >= 0 && cur) {
          prev = voiceChord(cur, lo, hi, prev, p.voices ?? 0);
          push(start, { p: pi, ms: prev.map((x) => x + tr), len: end - start, vel: 0.8 }, false);
        }
        start = -1;
        cur = null;
      };
      for (let s = 0; s < total; s++) {
        if (!mask[Math.floor(s / spb)] || (s === intro * spb && intro > 0)) flush(s);
        if (!mask[Math.floor(s / spb)]) continue;
        const c = chordAt[s];
        if (start < 0 || !cur || c.key !== cur.key) {
          flush(s);
          start = s;
          cur = c;
        }
      }
      flush(total);
      return;
    }

    // grid based modes
    if (!p.grid) return void errors.push(`${label}: missing grid`);
    const rate = p.rate ?? 1;
    const main = gridTokens(p.grid);
    const fill = p.fill ? gridTokens(p.fill) : null;
    for (const [nm, toks] of [
      ['grid', main],
      ['fill', fill],
    ] as const) {
      if (toks && Math.abs(((toks.length * rate) / spb) % 1) > 1e-9) errors.push(`${label}: ${nm} spans ${toks.length * rate} steps, not a whole number of bars`);
    }
    const fillEvery = p.fillEvery ?? 8;
    let prevVoicing: number[] | null = null;
    for (let bar = 0; bar < bars; bar++) {
      if (!mask[bar]) continue;
      const toks = fill && (bar + 1 - (p.fillOffset ?? 0)) % fillEvery === 0 ? fill : main;
      const patBars = Math.max(1, Math.round((toks.length * rate) / spb));
      const offset = (bar % patBars) * spb;
      for (let k = 0; k < toks.length; k++) {
        const rel = k * rate - offset;
        if (rel < -1e-9 || rel >= spb - 1e-9) continue;
        const tk = toks[k];
        if (tk === '.' || tk === '-') continue;
        let n = 1;
        while (k + n < toks.length && toks[k + n] === '-') n++;
        const len = n * rate;
        const pos = bar * spb + rel;
        const chord = chordAt[Math.min(total - 1, Math.floor(pos + 1e-6))];
        let ms: number[] | null = null;
        let vel = 0.8;
        if (p.mode === 'drum') {
          vel = DRUM_VEL[tk] ?? -1;
          ms = [p.pitch ?? 60];
        } else if (p.mode === 'chord') {
          vel = DRUM_VEL[tk] ?? -1;
          const [lo, hi] = p.range ?? [55, 72];
          prevVoicing = voiceChord(chord, lo, hi, prevVoicing, p.voices ?? 0);
          ms = prevVoicing.map((x) => x + tr);
        } else if (p.mode === 'arp') {
          const idx = parseInt(tk, 10);
          if (!isNaN(idx)) {
            const L = chord.ladder;
            const base = near(p.oct ?? 60, chord.root);
            ms = [base + L[idx % L.length] + 12 * Math.floor(idx / L.length) + tr];
            vel = 0.72 + (Math.abs(pos % (spb / 2)) < 1e-6 ? 0.14 : Math.abs(pos % 1) < 1e-6 && pos % 2 === 0 ? 0.06 : 0);
          }
        } else if (p.mode === 'bass') {
          const note = bassNote(chord, tk.toUpperCase(), p.oct ?? 40);
          if (note !== null) {
            ms = [note + tr];
            vel = tk === tk.toUpperCase() ? 0.85 : 0.55;
          }
        }
        if (!ms || vel < 0) {
          errors.push(`${label}: bad grid token "${tk}"`);
          continue;
        }
        push(pos, { p: pi, ms, len, vel }, p.mode !== 'drum');
      }
    }
  });

  const duration = total * stepDur;
  return {
    name,
    stepDur,
    stepsPerBar: spb,
    bars,
    totalSteps: total,
    loopStep: intro * spb,
    duration,
    loopDuration: (total - intro * spb) * stepDur,
    gain: def.gain ?? 1,
    parts: def.parts,
    events,
    sampleKeys: [...keys],
    errors,
  };
}

const compiled = new Map<MusicTrack, CompiledSong>();
export function getSong(name: MusicTrack): CompiledSong {
  let s = compiled.get(name);
  if (!s) {
    s = compileSong(name, SONGS[name]);
    compiled.set(name, s);
  }
  return s;
}

/** Returns notation errors for every song (empty = all good). Used by scripts/audio-check.mjs. */
export function validateSongs(): string[] {
  return (Object.keys(SONGS) as MusicTrack[]).flatMap((n) => getSong(n).errors);
}

// ---------------------------------------------------------------------------------------------
// Playback

/** instruments whose sustained voices tap a shared vibrato LFO */
const VIB = new Set<InstName>(['flute', 'ocarina', 'oboe', 'strings', 'brass', 'horn', 'lowBrass', 'choir', 'choirNote', 'strPad', 'brassChord', 'hornChord', 'lowBrassChord']);

export interface MusicOut {
  dry: AudioNode;
  hall: AudioNode;
  room: AudioNode;
}

export function musicOutOf(m: Mixer): MusicOut {
  return { dry: m.musicDry, hall: m.musicHall, room: m.musicRoom };
}

/** Plays one compiled song into the music buses. */
export class SongPlayer {
  readonly out: GainNode;
  readonly hall: GainNode;
  readonly room: GainNode;
  private readonly buses: Bus[];
  private readonly nodes: AudioNode[] = [];
  private readonly oscs: OscillatorNode[] = [];
  private step: number;
  private t0 = NaN;
  private readonly disabled = new Set<number>();
  private disposed = false;

  constructor(
    private readonly ctx: BaseAudioContext,
    readonly song: CompiledSong,
    dest: MusicOut,
    startStep = 0,
  ) {
    this.out = gainNode(ctx, 1);
    this.hall = gainNode(ctx, 1);
    this.room = gainNode(ctx, 1);
    this.out.connect(dest.dry);
    this.hall.connect(dest.hall);
    this.room.connect(dest.room);
    const now = ctx.currentTime;
    this.buses = song.parts.map((p) => {
      const input = gainNode(ctx, 1);
      this.nodes.push(input);
      let node: AudioNode = input;
      const fxName = INST_FX[p.inst];
      if (fxName) {
        const fx = PART_FX[fxName](ctx);
        input.connect(fx.input);
        node = fx.output;
        this.nodes.push(...fx.nodes);
        this.oscs.push(...fx.oscs);
      }
      const vol = gainNode(ctx, p.vol * song.gain);
      node.connect(vol);
      this.nodes.push(vol);
      let outNode: AudioNode = vol;
      if (p.width && p.width > 0) outNode = this.widener(vol, p.width, p.pan ?? 0);
      else if (p.pan && typeof ctx.createStereoPanner === 'function') {
        const pn = ctx.createStereoPanner();
        pn.pan.value = clamp(p.pan, -1, 1);
        vol.connect(pn);
        outNode = pn;
        this.nodes.push(pn);
      }
      outNode.connect(this.out);
      for (const [amt, dest2] of [
        [p.send ?? 0, this.hall],
        [p.room ?? 0, this.room],
      ] as const) {
        if (amt > 0) {
          const s = gainNode(ctx, amt);
          outNode.connect(s);
          s.connect(dest2);
          this.nodes.push(s);
        }
      }
      let lfoOut: AudioNode | null = null;
      if (VIB.has(p.inst)) {
        const o = ctx.createOscillator();
        o.frequency.value = 5.1 + ((p.inst.length * 37) % 9) * 0.07;
        this.oscs.push(o);
        lfoOut = o;
      }
      return { ctx, out: input, verb: null, room: null, lfo: lfoOut, shared: !!fxName };
    });
    for (const o of this.oscs) o.start(now);
    this.step = startStep;
    prewarm(ctx, song.sampleKeys);
  }

  /** Stereo ensemble chorus: two anti-phase modulated short delays (L/R) around the dry signal. */
  private widener(src: AudioNode, amount: number, pan: number): AudioNode {
    const { ctx } = this;
    const out = gainNode(ctx, 1);
    const dry = gainNode(ctx, 1 / (1 + amount * 0.45));
    src.connect(dry);
    if (pan && typeof ctx.createStereoPanner === 'function') {
      const pn = ctx.createStereoPanner();
      pn.pan.value = clamp(pan, -1, 1);
      dry.connect(pn);
      pn.connect(out);
      this.nodes.push(pn);
    } else dry.connect(out);
    const merger = ctx.createChannelMerger(2);
    const dl = ctx.createDelay(0.05);
    dl.delayTime.value = 0.0105;
    const dr = ctx.createDelay(0.05);
    dr.delayTime.value = 0.0165;
    const o = ctx.createOscillator();
    o.frequency.value = 0.27 + amount * 0.1;
    const ml = gainNode(ctx, 0.0021);
    const mr = gainNode(ctx, -0.0026);
    o.connect(ml);
    o.connect(mr);
    ml.connect(dl.delayTime);
    mr.connect(dr.delayTime);
    src.connect(dl);
    src.connect(dr);
    dl.connect(merger, 0, 0);
    dr.connect(merger, 0, 1);
    const wet = gainNode(ctx, (amount * 0.8) / (1 + amount * 0.45));
    merger.connect(wet);
    wet.connect(out);
    this.oscs.push(o);
    this.nodes.push(out, dry, merger, dl, dr, ml, mr, wet);
    return out;
  }

  /** True once every sample buffer the song uses has been generated (see `prewarm`). */
  get ready(): boolean {
    return missingCount(this.ctx, this.song.sampleKeys) === 0;
  }

  /** Enable / disable a part (disabled parts schedule nothing; used for soloing). */
  setPartEnabled(i: number, on: boolean): void {
    if (on) this.disabled.delete(i);
    else this.disabled.add(i);
  }

  /** Anchor the song so the current step plays at time `t`. */
  start(t: number): void {
    this.t0 = t - this.step * this.song.stepDur;
  }

  /** Map an absolute step to a step in the event table (intro once, then the body loops). */
  private index(step: number): number {
    const { totalSteps: total, loopStep } = this.song;
    if (step < total) return step;
    return loopStep + ((step - loopStep) % (total - loopStep));
  }

  /** Schedule every step whose time is before `until`. Steps that are already late are skipped (no bursts). */
  schedule(until: number, now: number): void {
    if (this.disposed) return;
    const sd = this.song.stepDur;
    if (isNaN(this.t0)) this.start(Math.max(now, 0) + 0.06);
    let t = this.t0 + this.step * sd;
    if (t < now - 0.03) {
      this.step = Math.ceil((now + 0.03 - this.t0) / sd);
      t = this.t0 + this.step * sd;
    }
    let guard = 0;
    while (t < until && guard++ < 50000) {
      const evs = this.song.events[this.index(this.step)];
      for (const e of evs) this.play(e, t);
      this.step++;
      t = this.t0 + this.step * sd;
    }
  }

  private play(e: Ev, t: number): void {
    if (this.disabled.has(e.p)) return;
    const p = this.song.parts[e.p];
    const bus = this.buses[e.p];
    const drum = p.mode === 'drum';
    // live micro-variation on top of the compiled humanisation (keeps loops from sounding frozen)
    const when = t + e.dt + (Math.random() - 0.5) * (drum ? 0.003 : 0.005);
    const vel = e.vel * (1 + (Math.random() - 0.5) * 0.05);
    const dur = e.len * this.song.stepDur;
    try {
      if (isChordInst(p.inst)) CHORD_INST[p.inst](bus, when, e.ms, dur, vel);
      else {
        const fn = NOTE_INST[p.inst as NoteInst];
        const strum = p.strum ?? 0;
        e.ms.forEach((m, i) => fn(bus, when + i * strum, m, dur - i * strum, vel));
      }
    } catch {
      /* a single bad note must never stop the scheduler */
    }
  }

  fade(to: number, dur: number): void {
    const now = this.ctx.currentTime;
    for (const g of [this.out, this.hall, this.room]) {
      const p = g.gain;
      const v = p.value;
      p.cancelScheduledValues(now);
      p.setValueAtTime(v, now);
      p.linearRampToValueAtTime(to, now + Math.max(0.01, dur));
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    const now = this.ctx.currentTime;
    for (const o of this.oscs) {
      try {
        o.stop(now + 0.05);
      } catch {
        /* ignore */
      }
    }
    for (const n of [this.out, this.hall, this.room, ...this.nodes]) {
      try {
        n.disconnect();
      } catch {
        /* ignore */
      }
    }
  }
}

const LOOKAHEAD = 0.3;
const TICK_MS = 40;
const XFADE_OUT = 1.2;
const XFADE_IN = 1.0;
const START_FADE = 0.35;
/** longest wait for a new track's sample buffers (generated in idle chunks) before it starts anyway */
const WARM_WAIT = 1.5;

/** Owns the current track, crossfades and the lookahead timer. */
export class MusicDirector {
  private cur: { name: MusicTrack; p: SongPlayer; fadeIn: number; since: number; started: boolean } | null = null;
  private fading: Array<{ p: SongPlayer; until: number }> = [];
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(
    private readonly ctx: BaseAudioContext,
    private readonly dest: MusicOut,
  ) {}

  get track(): MusicTrack | null {
    return this.cur ? this.cur.name : null;
  }

  play(name: MusicTrack | null): void {
    if (name !== null && !Object.prototype.hasOwnProperty.call(SONGS, name)) return;
    if ((this.cur ? this.cur.name : null) === name) return;
    const now = this.ctx.currentTime;
    const hadPrev = !!this.cur;
    if (this.cur) {
      this.cur.p.fade(0, XFADE_OUT);
      this.fading.push({ p: this.cur.p, until: now + XFADE_OUT + 0.05 });
      this.cur = null;
    }
    if (name) {
      const p = new SongPlayer(this.ctx, getSong(name), this.dest);
      for (const g of [p.out, p.hall, p.room]) g.gain.value = 0;
      // the fade-in starts with the first note (after the sample buffers are warm)
      this.cur = { name, p, fadeIn: hadPrev ? XFADE_IN : START_FADE, since: now, started: false };
    }
    this.ensureTimer();
    this.tick();
  }

  tick(): void {
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const until = now + LOOKAHEAD;
    const cur = this.cur;
    if (cur) {
      if (!cur.started && (cur.p.ready || now - cur.since > WARM_WAIT)) {
        cur.started = true;
        cur.p.fade(1, cur.fadeIn);
      }
      if (cur.started) cur.p.schedule(until, now);
    }
    this.fading = this.fading.filter((f) => {
      if (now >= f.until) {
        f.p.dispose();
        return false;
      }
      f.p.schedule(Math.min(until, f.until), now);
      return true;
    });
    if (!this.cur && !this.fading.length) this.stopTimer();
  }

  private ensureTimer(): void {
    if (this.timer !== null || typeof setInterval !== 'function') return;
    this.timer = setInterval(() => {
      try {
        this.tick();
      } catch {
        /* never let the scheduler throw */
      }
    }, TICK_MS);
  }

  private stopTimer(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
  }
}
