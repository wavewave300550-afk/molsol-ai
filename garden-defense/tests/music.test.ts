import assert from "node:assert/strict";
import { test } from "node:test";
import { Ambience, type AmbienceSound } from "../src/audio/music/Ambience.ts";
import { MusicPlayer, type NoteInfo } from "../src/audio/music/MusicPlayer.ts";
import { GARDEN, GARDEN_INTRO_BARS, GARDEN_LOOP_BARS, gardenForm } from "../src/audio/music/songs/garden.ts";
import { MENU, MENU_LOOP_BARS } from "../src/audio/music/songs/menu.ts";
import { DEFEAT, VICTORY } from "../src/audio/music/songs/stingers.ts";
import { chordAt, mod12, noteToMidi, parseChart, parseChord, parseMelody, voicing } from "../src/audio/music/theory.ts";
import type { Intensity, PieceDef } from "../src/audio/music/types.ts";

// --- A fake BaseAudioContext ----------------------------------------------------
// Records every node, connection, scheduled start/stop and automation event, and
// flags what a real browser would reject or what would glitch (times in the past,
// non-finite values, exponential ramps to zero, starting twice...).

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

class FakeParam {
  readonly ctx: FakeContext;
  readonly name: string;
  value: number;
  readonly events: { kind: string; time: number; value: number }[] = [];

  constructor(ctx: FakeContext, name: string, value: number) {
    this.ctx = ctx;
    this.name = name;
    this.value = value;
  }

  private check(kind: string, value: number, time: number): void {
    if (!Number.isFinite(value) || !Number.isFinite(time)) this.ctx.problem(`${this.name}.${kind}: non-finite (${value} @ ${time})`);
    if (time < this.ctx.currentTime - 1e-9) this.ctx.problem(`${this.name}.${kind} in the past: ${time} < ${this.ctx.currentTime}`);
    this.events.push({ kind, time, value });
    this.ctx.automation++;
  }

  setValueAtTime(v: number, t: number) {
    this.check("set", v, t);
    this.value = v;
    return this;
  }
  linearRampToValueAtTime(v: number, t: number) {
    this.check("linear", v, t);
    this.value = v;
    return this;
  }
  exponentialRampToValueAtTime(v: number, t: number) {
    if (!(v > 0)) this.ctx.problem(`${this.name}: exponential ramp to ${v}`);
    this.check("exp", v, t);
    this.value = v;
    return this;
  }
  setTargetAtTime(v: number, t: number, tc: number) {
    if (!(tc > 0)) this.ctx.problem(`${this.name}: time constant ${tc}`);
    this.check("target", v, t);
    return this;
  }
  setValueCurveAtTime(values: Float32Array, t: number, d: number) {
    this.check("curve", values[0] ?? 0, t);
    void d;
    return this;
  }
  cancelScheduledValues(t: number) {
    this.check("cancel", 0, t);
    return this;
  }
  cancelAndHoldAtTime(t: number) {
    this.check("hold", 0, t);
    return this;
  }
}

class FakeNode {
  readonly ctx: FakeContext;
  readonly kind: string;
  readonly outputs = new Set<FakeNode | FakeParam>();

  constructor(ctx: FakeContext, kind: string) {
    this.ctx = ctx;
    this.kind = kind;
    ctx.nodes.push(this);
    ctx.created.push({ kind, time: ctx.currentTime });
  }

  connect<T extends FakeNode | FakeParam>(dest: T): T {
    this.outputs.add(dest);
    return dest;
  }

  disconnect(dest?: FakeNode | FakeParam): void {
    if (dest === undefined) this.outputs.clear();
    else if (!this.outputs.delete(dest)) throw new Error("InvalidAccessError: not connected");
  }
}

class FakeGain extends FakeNode {
  readonly gain: FakeParam;
  constructor(ctx: FakeContext) {
    super(ctx, "gain");
    this.gain = new FakeParam(ctx, "gain", 1);
  }
}

class FakeFilter extends FakeNode {
  type = "lowpass";
  readonly frequency: FakeParam;
  readonly Q: FakeParam;
  readonly gain: FakeParam;
  readonly detune: FakeParam;
  constructor(ctx: FakeContext) {
    super(ctx, "filter");
    this.frequency = new FakeParam(ctx, "filter.frequency", 350);
    this.Q = new FakeParam(ctx, "Q", 1);
    this.gain = new FakeParam(ctx, "filter.gain", 0);
    this.detune = new FakeParam(ctx, "filter.detune", 0);
  }
}

class FakeSource extends FakeNode {
  started: number | null = null;
  stopped: number | null = null;
  onended: (() => void) | null = null;
  constructor(ctx: FakeContext, kind: string) {
    super(ctx, kind);
    ctx.sources.push(this);
  }
  start(t = 0) {
    if (this.started !== null) this.ctx.problem(`${this.kind} started twice`);
    if (t < this.ctx.currentTime - 1e-9) this.ctx.problem(`${this.kind} started in the past: ${t} < ${this.ctx.currentTime}`);
    this.started = t;
  }
  stop(t = 0) {
    if (this.started === null) throw new Error("InvalidStateError: stop before start");
    this.stopped = t;
  }
}

class FakeOsc extends FakeSource {
  type = "sine";
  readonly frequency: FakeParam;
  readonly detune: FakeParam;
  constructor(ctx: FakeContext) {
    super(ctx, "osc");
    this.frequency = new FakeParam(ctx, "osc.frequency", 440);
    this.detune = new FakeParam(ctx, "detune", 0);
  }
  setPeriodicWave(_wave: object) {
    this.type = "custom";
  }
}

class FakeBuffer {
  readonly length: number;
  readonly sampleRate: number;
  readonly numberOfChannels: number;
  private readonly data: Float32Array[];
  constructor(channels: number, length: number, sampleRate: number) {
    this.length = length;
    this.sampleRate = sampleRate;
    this.numberOfChannels = channels;
    this.data = Array.from({ length: channels }, () => new Float32Array(length));
  }
  get duration() {
    return this.length / this.sampleRate;
  }
  getChannelData(i: number) {
    return this.data[i]!;
  }
}

class FakeBufferSource extends FakeSource {
  buffer: FakeBuffer | null = null;
  loop = false;
  readonly playbackRate: FakeParam;
  readonly detune: FakeParam;
  constructor(ctx: FakeContext) {
    super(ctx, "buffer");
    this.playbackRate = new FakeParam(ctx, "playbackRate", 1);
    this.detune = new FakeParam(ctx, "detune", 0);
  }
}

class FakeContext {
  currentTime = 0;
  readonly sampleRate = 44100;
  state = "running";
  readonly nodes: FakeNode[] = [];
  readonly sources: FakeSource[] = [];
  readonly created: { kind: string; time: number }[] = [];
  readonly problems: string[] = [];
  automation = 0;
  readonly destination = new FakeNode(this, "destination");

  problem(p: string) {
    if (this.problems.length < 20) this.problems.push(p);
  }
  createGain() {
    return new FakeGain(this);
  }
  createBiquadFilter() {
    return new FakeFilter(this);
  }
  createOscillator() {
    return new FakeOsc(this);
  }
  createBufferSource() {
    return new FakeBufferSource(this);
  }
  createDelay() {
    const d = new FakeNode(this, "delay") as FakeNode & { delayTime: FakeParam };
    d.delayTime = new FakeParam(this, "delayTime", 0);
    return d;
  }
  createStereoPanner() {
    const p = new FakeNode(this, "panner") as FakeNode & { pan: FakeParam };
    p.pan = new FakeParam(this, "pan", 0);
    return p;
  }
  createWaveShaper() {
    const w = new FakeNode(this, "shaper") as FakeNode & { curve: Float32Array | null; oversample: string };
    w.curve = null;
    w.oversample = "none";
    return w;
  }
  createPeriodicWave(real: Float32Array, imag: Float32Array) {
    return { real, imag };
  }
  createBuffer(channels: number, length: number, sampleRate: number) {
    return new FakeBuffer(channels, length, sampleRate);
  }
}

const asCtx = (f: FakeContext) => f as unknown as BaseAudioContext;

function setup(seed = 1, onNote?: (n: NoteInfo) => void) {
  const fake = new FakeContext();
  const out = fake.createGain();
  out.connect(fake.destination);
  const player = new MusicPlayer(asCtx(fake), out as unknown as AudioNode, { random: seeded(seed), autoTick: false, onNote });
  return { fake, out, player };
}

/** Advances the fake clock in small steps, calling update() like a frame loop. */
function run(fake: FakeContext, tick: { update(): void }, seconds: number, step = 1 / 60): void {
  const end = fake.currentTime + seconds;
  while (fake.currentTime < end - 1e-9) {
    fake.currentTime = Math.min(end, fake.currentTime + step);
    tick.update();
  }
}

/** Most sources sounding at once (sampled every 10 ms), ignoring LFOs and looping beds. */
function maxVoices(fake: FakeContext, from = 0, to = Infinity): number {
  const spans = fake.sources
    .filter((s) => s.started !== null && !(s instanceof FakeBufferSource && s.loop) && !(s instanceof FakeOsc && s.frequency.value < 20))
    .map((s) => [s.started!, s.stopped ?? Infinity] as const);
  let max = 0;
  const last = Math.min(to, fake.currentTime);
  for (let t = from; t < last; t += 0.01) {
    let n = 0;
    for (const [a, b] of spans) if (a <= t && t < b) n++;
    max = Math.max(max, n);
  }
  return max;
}

function nodesPerSecond(fake: FakeContext, from: number, to: number): number[] {
  const counts = new Map<number, number>();
  for (const c of fake.created) if (c.time >= from && c.time < to) counts.set(Math.floor(c.time), (counts.get(Math.floor(c.time)) ?? 0) + 1);
  return [...counts.values()];
}

// --- Theory and compositions ----------------------------------------------------

test("theory helpers: notes, chords, melodies and voicings", () => {
  assert.equal(noteToMidi("C4"), 60);
  assert.equal(noteToMidi("Bb3"), 58);
  assert.equal(noteToMidi("F#5"), 78);
  assert.deepEqual(parseChord("Gm7").tones, [7, 10, 2, 5]);
  assert.equal(parseChord("F/A").bass, 9);
  const chart = parseChart("F | Gm7 C7 | Dm:1 DmMaj7:1 Dm7:1 Dm6:1", 4);
  assert.equal(chart[1]!.length, 2);
  assert.equal(chordAt(chart[1]!, 3).symbol, "C7");
  assert.equal(chordAt(chart[2]!, 1.5).symbol, "DmMaj7");
  assert.throws(() => parseMelody("C4:1 D4:1 | E4:2", 4), /beats/);
  // Voice leading: F -> Bb -> C7 -> F moves by small steps.
  let prev: number[] | undefined;
  for (const sym of ["F", "Bb", "C7", "F", "Dm", "Gm7", "C7", "F"]) {
    const v = voicing(parseChord(sym), 59, 3, prev);
    assert.equal(v.length, 3);
    assert.ok(v.every((m, i) => i === 0 || m > v[i - 1]!), `${sym} voiced in ascending order`);
    if (prev) assert.ok(v.reduce((s, m, i) => s + Math.abs(m - prev![i]!), 0) <= 7, `${sym} moves smoothly from ${prev} to ${v}`);
    prev = v;
  }
});

const PITCHED = new Set(["lead", "kalimba", "marimba", "glock", "xylo", "bass", "tuba", "pad", "brass", "strings"]);

/** Every pitched note is in the section's key or in the chord sounding (or flagged chromatic). */
function checkKey(piece: PieceDef, bars: number, seed: number, intensity: Intensity) {
  const perf = piece.perform(seeded(seed));
  let notes = 0;
  let chromatic = 0;
  for (let bar = 0; bar < bars; bar++) {
    const plan = perf.plan(bar, intensity);
    for (const ev of plan.events) {
      assert.ok(ev.beat >= 0 && ev.beat < piece.beatsPerBar, `${piece.name} bar ${bar}: beat ${ev.beat} inside the bar`);
      assert.ok(ev.dur > 0 && ev.vel >= 0 && ev.vel <= 1);
      if (!PITCHED.has(ev.inst)) continue;
      assert.ok(ev.notes.length > 0, `${ev.inst} has notes`);
      const chord = chordAt(plan.chords, ev.beat);
      for (const m of ev.notes) {
        assert.ok(m >= 28 && m <= 108, `${piece.name} bar ${bar}: ${ev.inst} note ${m} in range`);
        notes++;
        const pc = mod12(m);
        if (ev.chromatic) {
          chromatic++;
          continue;
        }
        assert.ok(
          plan.scale.includes(pc) || chord.tones.includes(pc),
          `${piece.name} bar ${bar} (${plan.section}, ${chord.symbol}): ${ev.inst}/${ev.layer} pitch class ${pc} outside the key`,
        );
      }
    }
  }
  assert.ok(chromatic / notes < 0.05, `${piece.name}: few chromatic notes (${chromatic}/${notes})`);
}

test("every part of every piece stays in its key, per section", () => {
  for (const intensity of [0, 1, 2] as const) {
    for (const seed of [1, 2, 3]) checkKey(GARDEN, GARDEN_INTRO_BARS + GARDEN_LOOP_BARS * 2, seed, intensity);
  }
  for (const seed of [1, 2]) checkKey(MENU, MENU_LOOP_BARS * 2, seed, 0);
  checkKey(VICTORY, VICTORY.bars!, 1, 0);
  checkKey(DEFEAT, DEFEAT.bars!, 1, 0);
});

test("the garden loop is long, has A/B/C sections and varies on repeats", () => {
  const barSeconds = (60 / GARDEN.bpm) * GARDEN.beatsPerBar;
  assert.ok(GARDEN.bpm >= 108 && GARDEN.bpm <= 120);
  assert.ok(GARDEN_LOOP_BARS * barSeconds >= 60, `loop ${GARDEN_LOOP_BARS * barSeconds} s`);
  const sections = new Set(Array.from({ length: GARDEN_LOOP_BARS }, (_, i) => gardenForm(GARDEN_INTRO_BARS + i).section));
  for (const s of ["A", "B", "C"]) assert.ok(sections.has(s), `section ${s}`);
  // The same bars on the first and second pass are not identical.
  const perf = GARDEN.perform(seeded(9));
  const sig = (bar: number) =>
    perf
      .plan(bar, 0)
      .events.map((e) => `${e.inst}${e.beat.toFixed(2)}:${e.notes.join(".")}`)
      .sort()
      .join(" ");
  const first = Array.from({ length: GARDEN_INTRO_BARS + GARDEN_LOOP_BARS }, (_, i) => sig(i)).slice(GARDEN_INTRO_BARS);
  const second = Array.from({ length: GARDEN_LOOP_BARS }, (_, i) => sig(GARDEN_INTRO_BARS + GARDEN_LOOP_BARS + i));
  const differing = first.filter((s, i) => s !== second[i]).length;
  assert.ok(differing > GARDEN_LOOP_BARS * 0.6, `${differing}/${GARDEN_LOOP_BARS} bars differ between passes`);
  const menuBar = (60 / MENU.bpm) * MENU.beatsPerBar;
  assert.ok(MENU.bpm >= 84 && MENU.bpm <= 100);
  assert.ok(MENU_LOOP_BARS * menuBar >= 40, `menu loop ${MENU_LOOP_BARS * menuBar} s`);
});

test("intensity layers: 1 adds drums, brass and a busier bass; 2 adds frantic line, strings and more", () => {
  const layers = (intensity: Intensity) => {
    const perf = GARDEN.perform(seeded(4));
    const seen = new Map<string, number>();
    for (let bar = 0; bar < GARDEN_INTRO_BARS + GARDEN_LOOP_BARS; bar++)
      for (const e of perf.plan(bar, intensity).events) seen.set(e.layer + ":" + e.inst, (seen.get(e.layer + ":" + e.inst) ?? 0) + 1);
    return seen;
  };
  const [calm, big, final] = [layers(0), layers(1), layers(2)];
  assert.ok(!calm.has("drums:snare") && !calm.has("brass:brass") && !calm.has("frantic:xylo"));
  assert.ok(big.has("drums:snare") && big.has("brass:brass") && big.has("drums:hat"));
  assert.ok((big.get("bass:bass") ?? 0) > (calm.get("bass:bass") ?? 0) * 1.4, "busier bass");
  assert.ok(final.has("frantic:xylo") && final.has("strings:strings"));
  assert.ok((final.get("drums:hat") ?? 0) > (big.get("drums:hat") ?? 0) * 1.5, "faster hats");
});

// --- The player -----------------------------------------------------------------

test("play, crossfade, intensity, muffle, stop and stingers schedule cleanly", () => {
  const { fake, player } = setup(3);
  assert.equal(player.track, null);
  player.play("menu");
  assert.equal(player.track, "menu");
  run(fake, player, 8);
  player.play("menu"); // already playing: nothing happens
  const before = fake.created.length;
  player.update();
  assert.ok(fake.created.length - before < 20);
  player.play("garden", 1.5);
  assert.equal(player.track, "garden");
  run(fake, player, 6);
  player.setIntensity(1);
  assert.equal(player.intensity, 1);
  run(fake, player, 10);
  player.setMuffled(true);
  run(fake, player, 3);
  player.setMuffled(false);
  player.setIntensity(2);
  run(fake, player, 10);
  player.setIntensity(0);
  run(fake, player, 5);
  player.play(null);
  assert.equal(player.track, null);
  run(fake, player, 3);
  player.play("garden");
  run(fake, player, 4);
  const len = player.playStinger("victory");
  assert.equal(player.track, null);
  run(fake, player, len + 1);
  assert.deepEqual(fake.problems, []);
  for (const s of fake.sources) if (s instanceof FakeOsc) assert.ok(s.frequency.value >= 0.5 && s.frequency.value < 12000, `osc at ${s.frequency.value} Hz`);
});

test("nothing is scheduled in the past, even when updates come late", () => {
  const { fake, player } = setup(5);
  player.play("garden");
  player.setIntensity(2);
  // A janky frame loop: occasional half-second stalls.
  for (let i = 0; i < 400; i++) {
    fake.currentTime += i % 50 === 49 ? 0.5 : 0.03;
    player.update();
  }
  assert.deepEqual(fake.problems, []);
});

test("node creation per second and simultaneous voices stay bounded", () => {
  for (const intensity of [0, 2] as const) {
    const { fake, player } = setup(7);
    player.setIntensity(intensity);
    player.play("garden");
    run(fake, player, 150, 1 / 30);
    const rates = nodesPerSecond(fake, 2, 150);
    const max = Math.max(...rates);
    const mean = rates.reduce((a, b) => a + b, 0) / rates.length;
    assert.ok(max <= 150, `intensity ${intensity}: at most ${max} nodes in a second`);
    assert.ok(mean <= (intensity ? 110 : 60), `intensity ${intensity}: ${mean.toFixed(0)} nodes/s on average`);
    const voices = maxVoices(fake, 1, 150);
    assert.ok(voices <= 28, `intensity ${intensity}: ${voices} voices at once`);
    console.log(`  garden @${intensity}: nodes/s mean ${mean.toFixed(0)}, max ${max}; voices max ${voices}`);
  }
});

test("layers change only on bar lines, and the change comes at the next bar", () => {
  const notes: NoteInfo[] = [];
  const { fake, player } = setup(11, (n) => notes.push(n));
  player.play("garden");
  run(fake, player, 7.3);
  player.setIntensity(1);
  const changedAt = fake.currentTime;
  run(fake, player, 12.1);
  player.setIntensity(0);
  const droppedAt = fake.currentTime;
  run(fake, player, 8);
  const barDur = (60 / GARDEN.bpm) * GARDEN.beatsPerBar;
  const start = notes[0]!.barTime;
  const byBar = new Map<number, Set<number>>();
  for (const n of notes) {
    if (n.track !== "garden") continue;
    // Bar times sit on the bar grid.
    assert.ok(Math.abs(n.barTime - (start + n.bar * barDur)) < 1e-6);
    byBar.set(n.bar, (byBar.get(n.bar) ?? new Set()).add(n.intensity));
  }
  for (const [bar, set] of byBar) assert.equal(set.size, 1, `bar ${bar} planned at one intensity`);
  const driving = notes.filter((n) => n.event.layer === "drums" || n.event.layer === "brass");
  assert.ok(driving.length > 0);
  const firstBar = Math.min(...driving.map((n) => n.bar));
  const lastBar = Math.max(...driving.map((n) => n.bar));
  const firstTime = start + firstBar * barDur;
  assert.ok(firstTime >= changedAt - 1e-6, "drums only after the change");
  assert.ok(firstTime - changedAt <= barDur + 0.3, `drums in at the next bar line (${(firstTime - changedAt).toFixed(2)} s later)`);
  assert.ok(start + lastBar * barDur < droppedAt + 0.3, "drums leave at the next bar line");
  assert.ok(driving.every((n) => n.intensity >= 1));
});

test("stingers have the right length, then silence until play()", () => {
  for (const [name, lo, hi] of [
    ["victory", 8, 12],
    ["defeat", 5, 8],
  ] as const) {
    const notes: NoteInfo[] = [];
    const { fake, player } = setup(2, (n) => notes.push(n));
    player.play("garden");
    run(fake, player, 5);
    const t0 = fake.currentTime;
    const len = player.playStinger(name);
    assert.ok(len >= lo && len <= hi, `${name}: ${len.toFixed(2)} s`);
    run(fake, player, len + 0.5);
    const stingerNotes = notes.filter((n) => n.track === name);
    assert.ok(stingerNotes.length > 10);
    assert.ok(stingerNotes.every((n) => n.end <= t0 + len + 1e-6), `${name}: every note ends within the stated length`);
    assert.ok(notes.filter((n) => n.track === "garden").every((n) => n.time < t0 + 0.4), "the loop stops quickly");
    const created = fake.created.length;
    run(fake, player, 5);
    assert.equal(fake.created.length, created, "silence afterwards: no new nodes");
    assert.equal(player.track, null);
    assert.deepEqual(fake.problems, []);
  }
});

test("muffle low-passes to ~600 Hz and drops ~8 dB, then restores", () => {
  const { fake, player } = setup(1);
  player.play("menu");
  run(fake, player, 1);
  const filters = fake.nodes.filter((n): n is FakeFilter => n instanceof FakeFilter);
  const gains = fake.nodes.filter((n): n is FakeGain => n instanceof FakeGain);
  player.setMuffled(true);
  const target = (p: FakeParam) => p.events.filter((e) => e.kind === "target").at(-1)?.value;
  const lp = filters.find((f) => target(f.frequency) === 600);
  assert.ok(lp, "a 600 Hz low-pass target");
  const level = gains.find((g) => target(g.gain) !== undefined)!;
  const muffled = target(level.gain)!;
  player.setMuffled(false);
  const open = target(level.gain)!;
  const db = 20 * Math.log10(muffled / open);
  assert.ok(db < -7 && db > -9, `${db.toFixed(1)} dB`);
  assert.ok(target(lp.frequency)! > 10000);
  run(fake, player, 2);
  assert.deepEqual(fake.problems, []);
});

test("finished notes are disconnected and a silent player does no work", () => {
  const { fake, player, out } = setup(6);
  player.play("garden");
  player.setIntensity(2);
  run(fake, player, 40, 1 / 30);
  player.play(null, 0.5);
  run(fake, player, 2);
  const connected = fake.nodes.filter((n) => n.outputs.size > 0 && n !== out && n.kind !== "destination");
  // Only the player's fixed chain (mix, filters, room) stays connected.
  assert.ok(connected.length <= 20, `${connected.length} nodes still connected`);
  const created = fake.created.length;
  const automation = fake.automation;
  run(fake, player, 5);
  assert.equal(fake.created.length, created);
  assert.equal(fake.automation, automation);
});

test("dispose clears timers and stops everything", async () => {
  const realSet = globalThis.setInterval;
  const realClear = globalThis.clearInterval;
  const live = new Set<unknown>();
  globalThis.setInterval = ((fn: () => void, ms?: number) => {
    const h = realSet(fn, ms);
    live.add(h);
    return h;
  }) as typeof setInterval;
  globalThis.clearInterval = ((h: Parameters<typeof clearInterval>[0]) => {
    live.delete(h);
    realClear(h);
  }) as typeof clearInterval;
  try {
    const fake = new FakeContext();
    const out = fake.createGain();
    const player = new MusicPlayer(asCtx(fake), out as unknown as AudioNode, { random: seeded(1), autoTick: true });
    const amb = new Ambience(asCtx(fake), out as unknown as AudioNode, { random: seeded(2), autoTick: true });
    assert.equal(live.size, 0, "no timer until something plays");
    player.play("garden");
    amb.start();
    assert.equal(live.size, 2);
    fake.currentTime = 1;
    player.dispose();
    amb.dispose();
    assert.equal(live.size, 0, "timers cleared");
    await new Promise((r) => setTimeout(r, 150));
    const playing = fake.sources.filter((s) => s.started !== null && (s.stopped === null || s.stopped > 1.2));
    assert.deepEqual(
      playing.map((s) => s.kind),
      [],
      "every source stopped",
    );
    const created = fake.created.length;
    player.update();
    amb.update();
    player.play("menu");
    amb.start();
    assert.equal(fake.created.length, created, "inert after dispose");
    assert.deepEqual(fake.problems, []);
  } finally {
    globalThis.setInterval = realSet;
    globalThis.clearInterval = realClear;
  }
});

// --- Ambience -------------------------------------------------------------------

test("ambience: wind, gusts, rustles and five kinds of birds at 2–9 s intervals", () => {
  const fake = new FakeContext();
  const out = fake.createGain();
  const sounds: AmbienceSound[] = [];
  const amb = new Ambience(asCtx(fake), out as unknown as AudioNode, { random: seeded(8), autoTick: false, onSound: (s) => sounds.push(s) });
  amb.start(2);
  run(fake, amb, 240, 1 / 20);
  const birds = sounds.filter((s) => s.kind === "bird");
  const species = new Set(birds.map((b) => b.species));
  assert.equal(species.size, 5, `species: ${[...species].join(", ")}`);
  assert.ok(birds.some((b) => b.distant) && birds.some((b) => !b.distant));
  assert.ok(birds.some((b) => b.pan < -0.3) && birds.some((b) => b.pan > 0.3));
  const gaps = birds.slice(1).map((b, i) => b.time - birds[i]!.time);
  assert.ok(Math.min(...gaps) >= 1.9, `shortest gap ${Math.min(...gaps).toFixed(2)} s`);
  assert.ok(Math.max(...gaps) <= 9.5, `longest gap ${Math.max(...gaps).toFixed(2)} s`);
  assert.ok(sounds.filter((s) => s.kind === "gust").length >= 15);
  assert.ok(sounds.filter((s) => s.kind === "rustle").length >= 15);
  // Exactly one looping buffer source pair for the bed, created once.
  assert.equal(fake.sources.filter((s) => s instanceof FakeBufferSource && s.loop).length, 2);
  const rates = nodesPerSecond(fake, 1, 240);
  assert.ok(Math.max(...rates) <= 20, `ambience nodes/s max ${Math.max(...rates)}`);
  assert.ok(maxVoices(fake, 1, 240) <= 6);
  // Bird pitches stay in a natural range.
  for (const s of fake.sources) if (s instanceof FakeOsc) for (const e of s.frequency.events) if (e.kind !== "cancel" && e.kind !== "hold") assert.ok(e.value >= 400 && e.value <= 7000, `bird at ${e.value} Hz`);
  // Liveliness 0: no more birds.
  amb.setLiveliness(0);
  const before = birds.length;
  run(fake, amb, 60, 1 / 20);
  const after = sounds.filter((s) => s.kind === "bird" && s.time > fake.currentTime - 50).length;
  assert.equal(after, 0, `no birds when not lively (had ${before})`);
  amb.setLiveliness(0.3);
  run(fake, amb, 60, 1 / 20);
  amb.setMuffled(true);
  run(fake, amb, 2);
  amb.setMuffled(false);
  amb.stop(1.5);
  run(fake, amb, 3);
  const connected = fake.nodes.filter((n) => n.outputs.size > 0 && n !== out);
  assert.ok(connected.length <= 8, `${connected.length} nodes still connected after stop`);
  const created = fake.created.length;
  run(fake, amb, 5);
  assert.equal(fake.created.length, created, "stopped ambience does no work");
  amb.start(1);
  run(fake, amb, 10);
  amb.dispose();
  assert.deepEqual(fake.problems, []);
});
