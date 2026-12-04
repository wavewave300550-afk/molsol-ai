import assert from "node:assert/strict";
import { test } from "node:test";
import { CHARACTER_SFX, CHARACTER_SFX_GAP, CHARACTER_VARIANTS, lastVariant } from "../src/audio/sfxCharacters.ts";
import { SFX, SFX_GAP } from "../src/audio/sfx.ts";
import type { SfxContext, SfxRecipe } from "../src/audio/synth.ts";

// ------------------------------------------------------------------ fake Web Audio
// Node has no AudioContext, so this records every node, connection, start/stop and
// automation event, and checks the calls a real browser would reject.

interface Event {
  kind: string;
  time: number;
  end: number;
  value?: number;
}

class FakeParam {
  value: number;
  readonly events: Event[] = [];
  readonly owner: FakeNode;

  constructor(owner: FakeNode, value: number) {
    this.owner = owner;
    this.value = value;
  }

  private add(e: Event): this {
    assert.ok(Number.isFinite(e.time) && Number.isFinite(e.end), `${this.owner.kind}: event time must be finite`);
    if (e.value !== undefined) assert.ok(Number.isFinite(e.value), `${this.owner.kind}: event value must be finite`);
    for (const o of this.events) {
      if (o.kind === "curve" && e.time > o.time && e.time < o.end) assert.fail(`${this.owner.kind}: event inside a value curve`);
      if (e.kind === "curve" && o.time > e.time && o.time < e.end) assert.fail(`${this.owner.kind}: value curve over an event`);
    }
    this.events.push(e);
    return this;
  }

  setValueAtTime(value: number, time: number) {
    return this.add({ kind: "set", time, end: time, value });
  }

  linearRampToValueAtTime(value: number, time: number) {
    return this.add({ kind: "linear", time, end: time, value });
  }

  exponentialRampToValueAtTime(value: number, time: number) {
    assert.ok(value > 0, `${this.owner.kind}: exponential ramp to ${value}`);
    return this.add({ kind: "exp", time, end: time, value });
  }

  setTargetAtTime(value: number, time: number, constant: number) {
    assert.ok(constant > 0);
    return this.add({ kind: "target", time, end: time, value });
  }

  setValueCurveAtTime(values: ArrayLike<number>, time: number, duration: number) {
    assert.ok(values.length >= 2, "curve needs two points");
    assert.ok(duration > 0, "curve needs a duration");
    for (let i = 0; i < values.length; i++) assert.ok(Number.isFinite(values[i]), `${this.owner.kind}: curve value ${values[i]}`);
    let peak = 0;
    for (let i = 0; i < values.length; i++) peak = Math.max(peak, Math.abs(values[i]));
    return this.add({ kind: "curve", time, end: time + duration, value: peak });
  }

  cancelScheduledValues() {
    return this;
  }
}

class FakeNode {
  readonly kind: string;
  readonly outputs: (FakeNode | FakeParam)[] = [];
  readonly params: FakeParam[] = [];
  disconnected = false;

  constructor(ctx: FakeContext, kind: string) {
    this.kind = kind;
    ctx.nodes.push(this);
  }

  protected param(value: number): FakeParam {
    const p = new FakeParam(this, value);
    this.params.push(p);
    return p;
  }

  connect<T extends FakeNode | FakeParam>(dest: T): T {
    this.outputs.push(dest);
    return dest;
  }

  disconnect(): void {
    this.disconnected = true;
  }
}

class FakeSource extends FakeNode {
  startAt: number | null = null;
  stopAt: number | null = null;
  onended: (() => void) | null = null;

  start(when = 0): void {
    assert.equal(this.startAt, null, `${this.kind} started twice`);
    this.startAt = when;
  }

  stop(when = 0): void {
    assert.notEqual(this.startAt, null, `${this.kind} stopped before start`);
    this.stopAt = when;
  }
}

class FakeOscillator extends FakeSource {
  type = "sine";
  readonly frequency = this.param(440);
  readonly detune = this.param(0);
  wave: unknown = null;

  setPeriodicWave(w: unknown): void {
    this.wave = w;
  }
}

class FakeBufferSource extends FakeSource {
  buffer: unknown = null;
  loop = false;
  readonly playbackRate = this.param(1);
}

class FakeGain extends FakeNode {
  readonly gain = this.param(1);
}

class FakeBiquad extends FakeNode {
  type = "lowpass";
  readonly frequency = this.param(350);
  readonly Q = this.param(1);
  readonly gain = this.param(0);
  readonly detune = this.param(0);
}

class FakeShaper extends FakeNode {
  curve: Float32Array | null = null;
  oversample = "none";
}

class FakeContext {
  readonly sampleRate = 44100;
  readonly currentTime = 0;
  readonly nodes: FakeNode[] = [];

  createGain() {
    return new FakeGain(this, "gain");
  }

  createBiquadFilter() {
    return new FakeBiquad(this, "biquad");
  }

  createOscillator() {
    return new FakeOscillator(this, "oscillator");
  }

  createBufferSource() {
    return new FakeBufferSource(this, "bufferSource");
  }

  createWaveShaper() {
    return new FakeShaper(this, "waveShaper");
  }

  createPeriodicWave(real: ArrayLike<number>, imag: ArrayLike<number>) {
    assert.equal(real.length, imag.length);
    return { real, imag };
  }
}

/** A small deterministic random source (mulberry32). */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function withRandom<T>(seed: number, fn: () => T): T {
  const original = Math.random;
  Math.random = seeded(seed);
  try {
    return fn();
  } finally {
    Math.random = original;
  }
}

interface Run {
  ctx: FakeContext;
  out: FakeGain;
  at: number;
  duration: number;
}

function run(recipe: SfxRecipe, pitch = 1, at = 3.25): Run {
  const ctx = new FakeContext();
  const out = ctx.createGain();
  ctx.nodes.length = 0; // the output belongs to the engine, not the recipe
  const s = { ctx, out, noise: { duration: 1 }, at, pitch } as unknown as SfxContext;
  const duration = recipe(s);
  return { ctx, out, at, duration };
}

/** Every check a single play must pass. */
function verify(label: string, r: Run, range: readonly [number, number]): void {
  const { ctx, out, at, duration } = r;
  const eps = 1e-9;
  assert.ok(duration >= range[0] && duration <= range[1], `${label}: duration ${duration.toFixed(3)} outside ${range}`);
  assert.ok(ctx.nodes.length <= 40, `${label}: ${ctx.nodes.length} nodes`);
  const sources = ctx.nodes.filter((n): n is FakeSource => n instanceof FakeSource);
  assert.ok(sources.length > 0, `${label}: makes no sound`);
  for (const src of sources) {
    assert.notEqual(src.startAt, null, `${label}: a ${src.kind} never starts`);
    assert.notEqual(src.stopAt, null, `${label}: a ${src.kind} never stops`);
    assert.ok(src.startAt! >= at - eps, `${label}: ${src.kind} starts before s.at`);
    assert.ok(src.stopAt! > src.startAt!, `${label}: ${src.kind} stops before it starts`);
    assert.ok(src.stopAt! <= at + duration + 0.05 + eps, `${label}: ${src.kind} runs until ${(src.stopAt! - at).toFixed(3)} s (length ${duration.toFixed(3)})`);
  }
  for (const node of ctx.nodes) {
    for (const p of node.params) {
      for (const e of p.events) assert.ok(e.time >= at - eps, `${label}: ${node.kind} automation at ${(e.time - at).toFixed(4)} s, before s.at`);
    }
  }
  // Every node must lead to the output (directly, or by modulating a node that does).
  const reaches = new Map<FakeNode, boolean>();
  const leads = (n: FakeNode, seen = new Set<FakeNode>()): boolean => {
    if (n === out) return true;
    if (reaches.has(n)) return reaches.get(n)!;
    if (seen.has(n)) return false;
    seen.add(n);
    const ok = n.outputs.some((d) => leads(d instanceof FakeParam ? d.owner : d, seen));
    reaches.set(n, ok);
    return ok;
  };
  for (const n of ctx.nodes) assert.ok(leads(n), `${label}: a ${n.kind} is not connected to the output`);
}

/** Stated length ranges (seconds) from the sound brief. */
const RANGES: Record<keyof typeof CHARACTER_SFX, readonly [number, number]> = {
  thornPrick: [0.2, 0.3],
  zombieOuch: [0.28, 0.4],
  balsamFuse: [0.89, 0.91],
  balsamBurst: [1.6, 2.0],
  dewShoot: [0.15, 0.25],
  dewSplat: [0.3, 0.4],
  shovelPick: [0.2, 0.3],
  shovelDig: [0.5, 0.7],
  wandererGroan: [0.6, 1.4],
  wandererStep: [0.1, 0.2],
  divaVoice: [0.4, 1.2],
  divaStep: [0.08, 0.16],
  divaScream: [2.0, 2.4],
  divaStomp: [0.2, 0.3],
  divaRage: [0.4, 0.8],
  divaDeath: [1.3, 1.5],
  wigLand: [0.25, 0.35],
  uiOpen: [0.15, 0.3],
  uiClose: [0.15, 0.3],
  uiToggle: [0.05, 0.12],
  uiSlider: [0.03, 0.1],
  unlock: [1.3, 1.7],
};

const NAMES = Object.keys(CHARACTER_SFX) as (keyof typeof CHARACTER_SFX)[];

// ------------------------------------------------------------------ tests

test("every requested sound exists and is merged into the game's sound table", () => {
  assert.deepEqual([...NAMES].sort(), Object.keys(RANGES).sort());
  for (const name of NAMES) assert.equal(SFX[name], CHARACTER_SFX[name]);
});

test("every sound schedules safely: length, start/stop times, automation and node budget", () => {
  for (const name of NAMES) {
    const pitches = name === "zombieOuch" ? [0.8, 1.35] : name === "uiSlider" ? [0.5, 1, 2.2] : [0.93, 1, 1.07];
    for (let seed = 1; seed <= 12; seed++) {
      for (const pitch of pitches) {
        const r = withRandom(seed * 7919 + Math.round(pitch * 100), () => run(CHARACTER_SFX[name], pitch, 1 + seed * 0.37));
        verify(`${name} (seed ${seed}, pitch ${pitch})`, r, RANGES[name]);
      }
    }
  }
});

test("every variant of the varied sounds schedules safely on its own", () => {
  for (const [name, variants] of Object.entries(CHARACTER_VARIANTS)) {
    const range = RANGES[name as keyof typeof RANGES];
    for (const [variant, recipe] of Object.entries(variants as Record<string, SfxRecipe>)) {
      for (let seed = 1; seed <= 8; seed++) {
        const r = withRandom(seed * 104729, () => run(recipe, 0.93 + seed * 0.02, 0.5 + seed * 0.11));
        verify(`${name}.${variant} (seed ${seed})`, r, range);
      }
    }
  }
});

test("varied sounds offer enough variants and really pick different ones, never the same twice in a row", () => {
  const minimum: Record<string, number> = { wandererGroan: 5, divaVoice: 5, divaRage: 4, wandererStep: 2, divaStep: 2 };
  for (const [name, variants] of Object.entries(CHARACTER_VARIANTS)) {
    const keys = Object.keys(variants);
    assert.ok(keys.length >= minimum[name], `${name} has ${keys.length} variants`);
    const picked: string[] = [];
    withRandom(4242 + name.length, () => {
      for (let i = 0; i < 80; i++) {
        run(CHARACTER_SFX[name as keyof typeof CHARACTER_SFX]);
        picked.push(lastVariant[name]);
      }
    });
    assert.deepEqual([...new Set(picked)].sort(), [...keys].sort(), `${name} played ${[...new Set(picked)]}`);
    for (let i = 1; i < picked.length; i++) assert.notEqual(picked[i], picked[i - 1], `${name} repeated ${picked[i]}`);
  }
});

test("variants are genuinely different sounds, not the same recipe re-pitched", () => {
  // Same randomness for each variant: any difference comes from the recipe itself.
  const shape = (recipe: SfxRecipe) =>
    withRandom(99, () => {
      const r = run(recipe, 1, 0);
      const osc = r.ctx.nodes.filter((n): n is FakeOscillator => n instanceof FakeOscillator);
      const curve = osc.flatMap((o) => o.frequency.events.map((e) => `${e.kind}:${e.time.toFixed(2)}-${e.end.toFixed(2)}:${(e.value ?? 0).toFixed(1)}`));
      return `${r.duration.toFixed(2)}|${r.ctx.nodes.length}|${curve.join(",")}`;
    });
  for (const [name, variants] of Object.entries(CHARACTER_VARIANTS)) {
    const shapes = Object.values(variants as Record<string, SfxRecipe>).map(shape);
    assert.equal(new Set(shapes).size, shapes.length, `${name}: two variants schedule identically`);
  }
});

test("repeated sounds vary from call to call", () => {
  for (const name of ["wandererStep", "divaStep", "wandererGroan", "thornPrick", "dewShoot", "dewSplat"] as const) {
    const prints = new Set<string>();
    for (let i = 0; i < 6; i++) {
      const r = run(CHARACTER_SFX[name]);
      const values = r.ctx.nodes.flatMap((n) => n.params.flatMap((p) => p.events.map((e) => (e.value ?? 0).toFixed(4))));
      prints.add(values.join(","));
    }
    assert.ok(prints.size >= 5, `${name} sounded the same ${7 - prints.size} times`);
  }
});

test("zombieOuch follows the caller's pitch: a low Wanderer yelp and a high Diva yelp", () => {
  const meanPitch = (pitch: number) =>
    withRandom(7, () => {
      const r = run(CHARACTER_SFX.zombieOuch, pitch, 0);
      const osc = r.ctx.nodes.find((n): n is FakeOscillator => n instanceof FakeOscillator)!;
      return osc.frequency.events[0].value!;
    });
  const ratio = meanPitch(1.35) / meanPitch(0.8);
  assert.ok(ratio > 1.55 && ratio < 1.85, `pitch ratio ${ratio}`);
});

test("uiSlider's tick follows the pitch, within a comfortable range", () => {
  const tick = (pitch: number) => {
    const r = withRandom(3, () => run(CHARACTER_SFX.uiSlider, pitch, 0));
    const osc = r.ctx.nodes.find((n): n is FakeOscillator => n instanceof FakeOscillator)!;
    return osc.frequency.events[0].value!;
  };
  assert.ok(tick(0.6) < tick(1) && tick(1) < tick(1.6));
  assert.ok(tick(5) <= 2500 && tick(0.1) >= 390, "slider tick clamped");
});

test("balsamFuse lasts exactly the plant's 0.9 s fuse", () => {
  for (let seed = 1; seed < 5; seed++) assert.equal(withRandom(seed, () => run(CHARACTER_SFX.balsamFuse)).duration, 0.9);
});

test("the last source of a voiced sound disconnects the sound's nodes when it ends", () => {
  const r = withRandom(5, () => run(CHARACTER_SFX.divaScream, 1, 0));
  const ended = r.ctx.nodes.filter((n): n is FakeSource => n instanceof FakeSource && n.onended !== null);
  assert.ok(ended.length >= 1);
  for (const src of ended) src.onended!();
  const voiceNodes = r.ctx.nodes.filter((n) => n.kind === "biquad");
  assert.ok(voiceNodes.some((n) => n.disconnected), "filters disconnected after the end");
});

test("gaps: every character sound has a sensible repeat gap and it reaches SFX_GAP", () => {
  for (const name of NAMES) {
    const gap = CHARACTER_SFX_GAP[name];
    assert.ok(gap !== undefined && gap > 0 && gap <= 1.5, `${name}: gap ${gap}`);
    assert.equal(SFX_GAP[name], gap);
  }
  assert.equal(CHARACTER_SFX_GAP.wandererStep, 0.07);
  assert.equal(CHARACTER_SFX_GAP.divaStep, 0.07);
  assert.equal(CHARACTER_SFX_GAP.divaScream, 1);
  assert.ok(CHARACTER_SFX_GAP.wandererGroan! >= 0.5);
});
